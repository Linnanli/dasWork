package org.dromara.web.enterprise.execution;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyDeliveryStore;
import org.junit.jupiter.api.*;
import org.redisson.Redisson;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.redisson.config.Config;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Actual PG guards and isolated Redis. Native ACK/candidate and Main identity are explicit fixtures; no model request. */
@Tag("integration")
@Testcontainers
class NativeDiagnosticKeyDeliveryIT {
    private static final String PASSWORD = UUID.randomUUID().toString();
    private static final String USER = "diagnostic_delivery";
    @Container static final GenericContainer<?> postgres = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", USER).withEnv("POSTGRES_USER", USER).withEnv("POSTGRES_PASSWORD", PASSWORD)
        .withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()), "/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()), "/docker-entrypoint-initdb.d/001-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));
    @Container static final GenericContainer<?> redis = new GenericContainer<>("redis:7.4-alpine").withExposedPorts(6379);
    private JdbcTemplate jdbc;
    private EnterpriseStore store;
    private EnterpriseSessions sessions;
    private NativeDiagnosticKeyDeliveryStore copies;
    private RedissonClient client;
    private NativeDiagnosticKeyDeliveryService service;
    private final String operation = uuid(), check = uuid(), session = uuid(), instance = uuid();
    private final char[] material = "sk-diagnosticabcdefghijklmnopqrstuvwxyz".toCharArray();
    private final String fingerprint = ExecutionProof.hash(new String(material).getBytes(StandardCharsets.US_ASCII));
    private KeyPair pair;

    @BeforeAll static void jsonContext() {
        var beans = new DefaultListableBeanFactory();
        beans.registerSingleton("jsonMapper", JsonMapper.builder().build());
        new SpringUtil().postProcessBeanFactory(beans);
    }

    @BeforeEach void setup() throws Exception {
        var data = new DriverManagerDataSource("jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432)
            + "/" + USER, USER, PASSWORD);
        jdbc = new JdbcTemplate(data);
        jdbc.execute("truncate enterprise_ai_provider,enterprise_ai_operation,enterprise_ai_desktop_session cascade");
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','root','ROOT') on conflict do nothing");
        jdbc.update("update enterprise_instance set state='READY',root_dept_id=100 where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,status,del_flag) values(1,'delivery.admin','Admin','ACTIVE','0','0') on conflict(user_id) do update set account_status='ACTIVE',auth_version=1,status='0',del_flag='0',credential_kind=null");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN' on conflict do nothing");
        pair = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        String publicKey = Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        String command = uuid(), deployment = uuid(), challenge = uuid(), send = uuid();
        // Source records are fixtures only. All publication and claim writes below use the unmodified production guards.
        new org.springframework.transaction.support.TransactionTemplate(new DataSourceTransactionManager(data)).execute(status -> {
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'delivery-fixture',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')");
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'delivery-fixture','Delivery fixture')");
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,repeat('c',64),'{}')");
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(1001,100,1,1,'CNY',now(),'{}','LITELLM_NATIVE')");
            jdbc.update("""
                insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,
                    cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency)
                values(100,1,1,?::uuid,'dw-model-100-r1-p1','fixture','1',repeat('d',64),repeat('e',64),
                    '{"input_cost_per_token":0.000001}','CNY')
                """, deployment);
            jdbc.update("""
                insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,
                    origin_session_ref,kind,target_type,target_id,state,phase,intent,execution_backend)
                values(?::uuid,?,1,'delivery.admin',1,?::uuid,'MODEL_CHECK','MODEL',100,'RUNNING','CHECKING','{}','LITELLM_DB_API')
                """, operation, command, uuid());
            jdbc.update("""
                insert into enterprise_ai_native_model_check_intent(operation_id,check_id,origin_command_id,actor_id,
                    model_id,model_revision,price_revision,expected_model_version,deployment_id,config_digest,
                    effective_cost_digest,suite_id,suite_version,diagnostic_organization_id,diagnostic_user_id,
                    diagnostic_team_id,ancestry_tags,organization_version,policy_epoch,max_calls,max_budget,expires_at,diagnostic_protocol)
                values(?::uuid,?::uuid,?,1,100,1,1,1,?::uuid,repeat('c',64),repeat('e',64),
                    'main-client-appserver','1','dw-org','dw-user','dw-team','["dw-root"]',1,1,7,1.00,
                    now()+interval '3 minutes','RESPONSES')
                """, operation, check, command, deployment);
            jdbc.update("""
                insert into enterprise_ai_native_model_check_key_ack(operation_id,send_claim,fingerprint,native_expires_at)
                values(?::uuid,?::uuid,?,now()+interval '2 minutes')
                """, operation, send, fingerprint);
            jdbc.update("""
                insert into enterprise_ai_native_model_check_key_observation(id,operation_id,visibility,fingerprint,native_expires_at,native_spend)
                select ?::uuid,operation_id,'PRESENT',fingerprint,native_expires_at,0.00
                from enterprise_ai_native_model_check_key_ack where operation_id=?::uuid
                """, uuid(), operation);
            jdbc.update("""
                insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,
                    credential_generation,purpose,issued_at,expires_at)
                values(?::uuid,1,repeat('8',64),1,1,0,'NORMAL',now(),now()+interval '5 minutes')
                """, session);
            jdbc.update("""
                insert into enterprise_ai_execution_challenge(id,session_ref,request_id,execution_instance_id,public_key,
                    key_fingerprint,nonce,issued_at,expires_at,consumed_at)
                values(?::uuid,?::uuid,?::uuid,?::uuid,?,repeat('a',64),repeat('b',64),now(),now()+interval '60 seconds',now())
                """, challenge, session, uuid(), instance, publicKey);
            jdbc.update("""
                insert into enterprise_ai_execution_instance(id,challenge_id,session_ref,public_key,key_fingerprint,registered_at,expires_at)
                values(?::uuid,?::uuid,?::uuid,?,repeat('a',64),now(),now()+interval '5 minutes')
                """, instance, challenge, session, publicKey);
            return null;
        });
        store = new EnterpriseStore(jdbc, new DataSourceTransactionManager(data),
            new CommandDigest(JsonMapper.builder().build(), "fixture", "fixture:" + Base64.getEncoder().encodeToString(new byte[32])));
        sessions = mock(EnterpriseSessions.class);
        var actor = new EnterpriseActor(1, "delivery.admin", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 1, EnterpriseActor.DESKTOP);
        var origin = new EnterpriseSessions.DesktopOrigin(session, uuid(), 1, 1, EnterpriseActor.NORMAL, Instant.now().plusSeconds(300));
        when(sessions.requireDesktop()).thenReturn(actor);
        when(sessions.desktopOriginReference()).thenReturn(session);
        when(sessions.requireDesktopOrigin(1, 1, session)).thenReturn(origin);
        when(sessions.requireDesktopOriginCommit(1, 1, session)).thenReturn(origin);
        var config = new Config(); config.setCodec(StringCodec.INSTANCE);
        config.useSingleServer().setAddress("redis://" + redis.getHost() + ":" + redis.getMappedPort(6379))
            .setConnectionMinimumIdleSize(1).setConnectionPoolSize(2).setRetryAttempts(0);
        client = Redisson.create(config);
        copies = new NativeDiagnosticKeyDeliveryStore(client, new byte[32]);
        service = new NativeDiagnosticKeyDeliveryService(store, sessions, copies);
    }

    @AfterEach void close() {
        Arrays.fill(material, '\0');
        if (client != null) client.shutdown(0, 2, TimeUnit.SECONDS);
    }

    private NativeDiagnosticKeyDeliveryService.Claim signed() throws Exception {
        var source = service.current(operation, instance);
        String nonce = uuid(); var signer = Signature.getInstance("Ed25519"); signer.initSign(pair.getPrivate());
        signer.update(NativeDiagnosticKeyClaimProof.payload(source, instance, session, nonce));
        return new NativeDiagnosticKeyDeliveryService.Claim(1, instance, nonce, Base64.getEncoder().encodeToString(signer.sign()));
    }
    private String state() { return jdbc.queryForObject("select state from enterprise_ai_native_model_check_key_delivery where operation_id=?::uuid", String.class, operation); }
    private static String uuid() { return UUID.randomUUID().toString(); }
    private String redisKey() { return "enterprise:ai-native-diagnostic-delivery:" + operation; }

    @Test void publicationClaimAndLostOutputRetainOneUseHistoryAcrossServiceRestart() throws Exception {
        service.publish(operation, material);
        assertFalse(client.<String>getBucket(redisKey(), StringCodec.INSTANCE).get().contains("sk-"));
        var signed = signed(); AtomicReference<char[]> received = new AtomicReference<>();
        assertThrows(IllegalStateException.class, () -> service.claim(operation, signed, (metadata, key) -> {
            assertEquals("CLAIMED", state()); assertArrayEquals(material, key); received.set(key);
            throw new IllegalStateException("response lost");
        }));
        assertEquals("CLAIMED", state());
        assertArrayEquals(new char[received.get().length], received.get());
        assertFalse(client.getBucket(redisKey()).isExists());
        var restarted = new NativeDiagnosticKeyDeliveryService(store, sessions, copies);
        assertEquals("CLAIMED", restarted.current(operation, instance).state());
        assertThrows(EnterpriseException.class, () -> restarted.claim(operation, signed, (m, k) -> fail()));
        assertThrows(EnterpriseException.class, () -> restarted.publish(operation, material));
        assertThrows(DataAccessException.class, () -> jdbc.update("delete from enterprise_ai_native_model_check_key_delivery where operation_id=?::uuid", operation));
    }

    @Test void twoMainClaimsConsumeOneCopyAndCannotBorrowAnotherInstance() throws Exception {
        service.publish(operation, material);
        assertThrows(EnterpriseException.class, () -> service.current(operation, uuid()));
        var one = signed(); var two = signed(); AtomicInteger outputs = new AtomicInteger();
        try (var workers = Executors.newFixedThreadPool(2)) {
            var tasks = List.of(one, two).stream().map(input -> workers.submit(() -> {
                try { service.claim(operation, input, (m, k) -> outputs.incrementAndGet()); return true; }
                catch (EnterpriseException rejected) { return false; }
            })).toList();
            int accepted = 0; for (var task : tasks) if (task.get(10, TimeUnit.SECONDS)) accepted++;
            assertEquals(1, accepted);
        }
        assertEquals(1, outputs.get()); assertEquals("CLAIMED", state());
    }

    @Test void cancellationBetweenGetDelAndFinalCommitNeverOutputsOrReclaimsMaterial() throws Exception {
        service.publish(operation, material); var signed = signed();
        var intercepted = spy(copies); AtomicReference<char[]> received = new AtomicReference<>();
        doAnswer(call -> {
            char[] key = copies.take(call.getArgument(0), call.getArgument(1)); received.set(key);
            jdbc.update("update enterprise_ai_operation set cancel_requested=true where id=?::uuid", operation);
            return key;
        }).when(intercepted).take(any(), anyString());
        var guarded = new NativeDiagnosticKeyDeliveryService(store, sessions, intercepted);
        assertThrows(DataAccessException.class, () -> guarded.claim(operation, signed, (m, k) -> fail()));
        assertEquals("CLAIMING", state()); assertFalse(client.getBucket(redisKey()).isExists());
        assertArrayEquals(new char[received.get().length], received.get());
        assertThrows(EnterpriseException.class, () -> guarded.claim(operation, signed, (m, k) -> fail()));
    }

    @Test void disabledActorRefusesBeforeRedisWithoutConsumingOriginalCopy() throws Exception {
        service.publish(operation, material); var signed = signed();
        jdbc.update("update sys_user set account_status='DISABLED',status='1' where user_id=1");
        assertThrows(EnterpriseException.class, () -> service.claim(operation, signed, (m, k) -> fail()));
        assertEquals("AVAILABLE", state()); assertTrue(client.getBucket(redisKey()).isExists());
    }

    @Test void corruptRedisCopyCannotBeDeliveredOrRepublished() throws Exception {
        service.publish(operation, material); var signed = signed();
        client.getBucket(redisKey(), StringCodec.INSTANCE).set("corrupt");
        assertThrows(EnterpriseException.class, () -> service.claim(operation, signed, (m, k) -> fail()));
        assertEquals("CLAIMING", state()); assertFalse(client.getBucket(redisKey()).isExists());
        assertThrows(EnterpriseException.class, () -> service.publish(operation, material));
    }

    @Test void interruptedPublicationKeepsPgReservationAndCannotRecreateTheCopy() {
        var interrupted = spy(copies);
        doThrow(new EnterpriseException("REDIS_LOST", 503, "lost"))
            .when(interrupted).publish(any(NativeDiagnosticKeyDeliveryStore.Prepared.class));
        var producer = new NativeDiagnosticKeyDeliveryService(store, sessions, interrupted);
        assertThrows(EnterpriseException.class, () -> producer.publish(operation, material));
        assertEquals("AVAILABLE", state());
        assertFalse(client.getBucket(redisKey()).isExists());
        assertThrows(EnterpriseException.class, () -> service.publish(operation, material));
    }

    @Test void expiredNativeObservationRefusesBeforeTakingRedisCopy() throws Exception {
        service.publish(operation, material); var signed = signed();
        var observed = spy(copies);
        Thread.sleep(10_100);
        var guarded = new NativeDiagnosticKeyDeliveryService(store, sessions, observed);
        assertThrows(DataAccessException.class, () -> guarded.claim(operation, signed, (m, k) -> fail()));
        assertEquals("AVAILABLE", state());
        verify(observed, never()).take(any(), anyString());
    }
}

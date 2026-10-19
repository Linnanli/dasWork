package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.execution.DesktopPreparedCredentialFixture;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import org.redisson.Redisson;
import org.redisson.api.RedissonClient;
import org.redisson.config.Config;
import org.redisson.client.codec.StringCodec;
import tools.jackson.databind.json.JsonMapper;
import com.sun.net.httpserver.*;
import javax.net.ssl.*;
import java.net.*;
import java.net.http.*;
import java.nio.file.*;
import java.security.KeyStore;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter.*;
import static org.junit.jupiter.api.Assertions.*;

/** Actual PG + encrypted temporary Redis + pinned HTTPS LiteLLM; task ownership is an explicit synthetic fixture, with inference closed. */
@Tag("integration") @Testcontainers
class GatewayNativeCredentialIT {
    private static final DeploymentTestTls TLS=new DeploymentTestTls();private static final Network NETWORK=Network.newNetwork();
    private static final String PASSWORD=UUID.randomUUID().toString(),MASTER="sk-"+UUID.randomUUID(),SALT=UUID.randomUUID().toString();
    private static final JsonMapper MAPPER=JsonMapper.builder().build();private static final AiJson JSON=new AiJson(MAPPER);
    @Container static final GenericContainer<?> postgres=local(new GenericContainer<>("postgres:17-alpine"),5432)
        .withNetwork(NETWORK).withNetworkAliases("credential-pg").withEnv("POSTGRES_DB","native_keys").withEnv("POSTGRES_USER","native_keys").withEnv("POSTGRES_PASSWORD",PASSWORD)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @Container static final GenericContainer<?> redis=local(new GenericContainer<>("redis:7.4-alpine"),6379).withNetwork(NETWORK).withCommand("redis-server","--requirepass",PASSWORD);
    @Container static final GenericContainer<?> litellm=local(new GenericContainer<>("ghcr.io/berriai/litellm@sha256:3d88bd757134a00e8c00237b85a021ab1f6d54abb9c1df750f411dbe7256a500"),4000)
        .withNetwork(NETWORK).dependsOn(postgres).withEnv("DATABASE_URL","postgresql://native_keys:"+PASSWORD+"@credential-pg:5432/native_keys")
        .withEnv("LITELLM_MASTER_KEY",MASTER).withEnv("LITELLM_SALT_KEY",SALT).withEnv("LITELLM_LOCAL_MODEL_COST_MAP","True").withEnv("LITELLM_TELEMETRY","False")
        .withCopyToContainer(MountableFile.forHostPath(configuration()),"/tests/config.yaml")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("server.key")),"/tests/server.key")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("server.crt")),"/tests/server.crt")
        .withCommand("--config","/tests/config.yaml","--host","0.0.0.0","--port","4000","--num_workers","1","--ssl_keyfile_path","/tests/server.key","--ssl_certfile_path","/tests/server.crt")
        .waitingFor(Wait.forLogMessage(".*Application startup complete.*\\n",1).withStartupTimeout(Duration.ofMinutes(3)));
    private static JdbcTemplate jdbc;private static EnterpriseStore store;private static RedissonClient cache;private static GatewayCredentialDeliveryStore copies;
    private GatewayBindingLeaseService leases;private GatewayCredentialService credentials;private GatewayBindingLeaseService.Lease lease;private String binding;
    private final List<Specification> owned=new ArrayList<>();
    @BeforeAll static void context() throws Exception {
        assertEquals(0,postgres.execInContainer("createdb","-U","native_keys","credential_owner").getExitCode());var migration=postgres.execInContainer("bash","-c","POSTGRES_DB=credential_owner bash /opt/enterprise-database/bootstrap.sh");assertEquals(0,migration.getExitCode(),migration.getStderr());
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);
        var data=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/credential_owner","native_keys",PASSWORD);jdbc=new JdbcTemplate(data);
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),new CommandDigest(MAPPER,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        var config=new Config();config.setCodec(StringCodec.INSTANCE);config.useSingleServer().setAddress("redis://"+redis.getHost()+":"+redis.getMappedPort(6379)).setPassword(PASSWORD).setConnectionMinimumIdleSize(1).setConnectionPoolSize(4).setRetryAttempts(0).setTimeout(2000);
        cache=Redisson.create(config);byte[] key=new byte[32];new java.security.SecureRandom().nextBytes(key);copies=new GatewayCredentialDeliveryStore(cache,key);Arrays.fill(key,(byte)0);
    }
    @BeforeEach void setup() throws Exception {
        jdbc.execute("truncate enterprise_ai_task,enterprise_ai_desktop_session,enterprise_ai_provider restart identity cascade");cache.getKeys().deleteByPattern("enterprise:ai-native-delivery:*");
        leases=new GatewayBindingLeaseService(store,JSON);binding=GatewayPricingFixture.setup(store,JSON);jdbc.update("update enterprise_ai_binding set state='PENDING' where id=?::uuid",binding);
        lease=leases.issue(binding,uuid());credentials=service(adapter(origin()));
    }
    @AfterEach void removeOwnedKeys() throws Exception {for(var spec:owned){var found=adapter(origin()).lookup(spec);if(found.isPresent())assertTrue(adapter(origin()).delete(spec,found.get().fingerprint()));}}
    @AfterAll static void close() throws Exception {if(cache!=null)cache.shutdown(0,2,TimeUnit.SECONDS);litellm.stop();redis.stop();postgres.stop();TLS.close();NETWORK.close();}
    @Test void retirementCannotTreatRevocationAsActualNativeKeyCleanupOrGenerationClosure() throws Exception {
        var value=prepare();credentials.execute(value.id());assertTrue(adapter(origin()).lookup(spec(value)).isPresent());
        var dependencies=new org.dromara.web.enterprise.model.ModelRetirementDependencies(store,JSON);
        var mapping=jdbc.queryForMap("select model_id,model_revision from enterprise_ai_binding where id=?::uuid",binding);
        long model=EnterpriseStore.number(mapping.get("model_id")),revision=EnterpriseStore.number(mapping.get("model_revision"));
        credentials.revoke(value.id());assertEquals("PENDING",credentials.get(value.id()).cleanupState());
        var pending=dependencies.census(model,revision,null);
        assertTrue(pending.dependencies().stream().anyMatch(d->d.reason().equals("NATIVE_CREDENTIAL_NOT_CLEANED")));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_model_revision set retired_at=now() where model_id=? and revision=?",model,revision));
        assertTrue(adapter(origin()).lookup(spec(value)).isPresent());
        assertEquals("CONFIRMED",credentials.reconcile(value.id()).cleanupState());assertTrue(adapter(origin()).lookup(spec(value)).isEmpty());
        var after=dependencies.census(model,revision,null);
        assertFalse(after.dependencies().stream().anyMatch(d->d.reason().equals("NATIVE_CREDENTIAL_NOT_CLEANED")));
        assertTrue(after.dependencies().stream().anyMatch(d->d.reason().equals("GENERATION_NOT_CLOSED")));
        code("REVISION_REFERENCED",()->dependencies.requireReady(after));
    }
    @Test void pendingIntentCreatesOriginalFiniteKeyAndEncryptedOneUseDeliveryWithoutSecretMetadata() throws Exception {
        var value=prepare();assertEquals("ISSUING",value.state());assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding",String.class));
        assertTrue(adapter(origin()).lookup(spec(value)).isEmpty());assertEquals(value,credentials.prepare(value.id(),value.deliveryId(),binding,lease.id(),Protocol.RESPONSES));
        var active=credentials.execute(value.id());assertEquals("ACTIVE",active.state());assertEquals("ACTIVE",jdbc.queryForObject("select state from enterprise_ai_binding",String.class));
        String encrypted=cache.<String>getBucket(GatewayCredentialDeliveryStore.name(value.deliveryId()),StringCodec.INSTANCE).get();assertNotNull(encrypted);assertFalse(encrypted.contains("sk-"));
        AtomicReference<String> hash=new AtomicReference<>();credentials.claim(value.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->{hash.set(org.dromara.web.enterprise.integration.AiContentHash.sha256(new String(key).getBytes(java.nio.charset.StandardCharsets.US_ASCII)));assertFalse(active.toString().contains(new String(key)));});
        assertEquals(active.fingerprint(),hash.get());assertFalse(cache.getBucket(GatewayCredentialDeliveryStore.name(value.deliveryId())).isExists());assertEquals("CLAIMED",deliveryState(value));
        code("NATIVE_DELIVERY_UNAVAILABLE",()->credentials.claim(value.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->fail()));assertEquals(active,credentials.execute(value.id()));
    }
    @Test void concurrentExecutorsCommitOneSendOpportunityAndActualNativeGenerateOccursOnce() throws Exception {
        AtomicInteger creates=new AtomicInteger();HttpsServer proxy=forwarding(creates,null);try{credentials=service(adapter(proxyOrigin(proxy)));var value=prepare();var gate=new CountDownLatch(1);
            try(var threads=Executors.newFixedThreadPool(2)){var first=threads.submit(()->{gate.await();return credentials.execute(value.id());});var second=threads.submit(()->{gate.await();return credentials.execute(value.id());});gate.countDown();first.get(15,TimeUnit.SECONDS);second.get(15,TimeUnit.SECONDS);}
            assertEquals("ACTIVE",credentials.get(value.id()).state());assertEquals(1,creates.get());assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential where send_started_at is not null",Long.class));
        }finally{proxy.stop(0);}}
    @Test void committedNativeCreateWithLostReplyRemainsOriginalUnknownThenReconcilesWithoutRecreate() throws Exception {
        AtomicInteger creates=new AtomicInteger();HttpsServer proxy=forwarding(creates,"/key/generate");try{credentials=service(adapter(proxyOrigin(proxy)));var value=prepare();assertEquals("ISSUE_UNKNOWN",credentials.execute(value.id()).state());
            assertTrue(adapter(origin()).lookup(spec(value)).isPresent());assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_delivery",Long.class));assertEquals("ISSUE_UNKNOWN",credentials.reconcile(value.id()).state());assertEquals(1,creates.get());
            Instant started=EnterpriseStore.instant(jdbc.queryForObject("select send_started_at from enterprise_ai_native_credential",java.sql.Timestamp.class));waitUntil(started.plusSeconds(31));
            var recovered=credentials.reconcile(value.id());assertEquals("REVOKED",recovered.state());assertEquals("CONFIRMED",recovered.cleanupState());assertTrue(adapter(origin()).lookup(spec(value)).isEmpty());assertEquals(recovered,credentials.execute(value.id()));assertEquals(1,creates.get());
        }finally{proxy.stop(0);}}
    @Test void sendIntentCommitFailureCausesNoNativeRequestAndNoFalseUnknownReceipt() throws Exception {
        var value=prepare();inject("ISSUE_UNKNOWN");try{assertThrows(RuntimeException.class,()->credentials.execute(value.id()));assertEquals(value,credentials.get(value.id()));assertTrue(adapter(origin()).lookup(spec(value)).isEmpty());}finally{removeFailure();}
    }
    @Test void activationCommitFailureLeavesBindingPendingAndOriginalUnknownAndRemovesTemporaryCopy() throws Exception {
        var value=prepare();inject("ACTIVE");try{assertEquals("ISSUE_UNKNOWN",credentials.execute(value.id()).state());assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding",String.class));assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_delivery",Long.class));
            assertFalse(cache.getBucket(GatewayCredentialDeliveryStore.name(value.deliveryId())).isExists());assertTrue(adapter(origin()).lookup(spec(value)).isPresent());
        }finally{removeFailure();}credentials.revoke(value.id());assertEquals("CONFIRMED",credentials.reconcile(value.id()).cleanupState());
    }
    @Test void lostRedisCopyConsumesNoPlaintextAndCommitsRevocationBeforeNativeCleanup() throws Exception {
        var value=prepare();credentials.execute(value.id());cache.getBucket(GatewayCredentialDeliveryStore.name(value.deliveryId())).delete();code("NATIVE_DELIVERY_UNAVAILABLE",()->credentials.claim(value.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->fail()));
        assertEquals("INVALIDATED",deliveryState(value));assertEquals("REVOKED",credentials.get(value.id()).state());assertTrue(adapter(origin()).lookup(spec(value)).isPresent());assertEquals("CONFIRMED",credentials.reconcile(value.id()).cleanupState());assertTrue(adapter(origin()).lookup(spec(value)).isEmpty());
    }
    @Test void wrongRecipientCannotConsumeAndSwappedCiphertextCannotBorrowAnotherCredential() throws Exception {
        var first=prepare();var second=prepare();credentials.execute(first.id());credentials.execute(second.id());code("NATIVE_DELIVERY_UNAVAILABLE",()->credentials.claim(first.deliveryId(),uuid(),lease.executionInstanceId(),(metadata,key)->fail()));assertEquals("AVAILABLE",deliveryState(first));
        String other=cache.<String>getBucket(GatewayCredentialDeliveryStore.name(second.deliveryId()),StringCodec.INSTANCE).get();cache.<String>getBucket(GatewayCredentialDeliveryStore.name(first.deliveryId()),StringCodec.INSTANCE).set(other);
        // Even a substituted database ciphertext digest cannot bypass the authenticated recipient/credential context.
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_delivery set ciphertext_hash=?,version=version+1 where id=?::uuid",org.dromara.web.enterprise.integration.AiContentHash.sha256(other.getBytes(java.nio.charset.StandardCharsets.US_ASCII)),first.deliveryId()));
        code("NATIVE_DELIVERY_UNAVAILABLE",()->credentials.claim(first.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->fail()));assertEquals("REVOKED",credentials.get(first.id()).state());assertEquals("ACTIVE",credentials.get(second.id()).state());
        credentials.claim(second.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->assertEquals(credentials.get(second.id()).fingerprint(),metadata.fingerprint()));
    }
    @Test void responseLossAfterClaimCommitNeverRestoresPlaintextOrReopensDelivery() {
        var value=prepare();credentials.execute(value.id());code("NATIVE_DELIVERY_UNAVAILABLE",()->credentials.claim(value.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->{throw new IllegalStateException("Synthetic reply loss");}));
        assertEquals("REVOKED",credentials.get(value.id()).state());assertEquals("INVALIDATED",deliveryState(value));assertNotNull(jdbc.queryForObject("select claimed_at from enterprise_ai_native_delivery",java.sql.Timestamp.class));
        code("NATIVE_DELIVERY_UNAVAILABLE",()->credentials.claim(value.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->fail()));assertFalse(cache.getBucket(GatewayCredentialDeliveryStore.name(value.deliveryId())).isExists());
    }
    @Test void authenticCiphertextAndHashStillRejectDifferentCredentialAad() {
        var value=prepare();var active=credentials.execute(value.id());var row=jdbc.queryForMap("select * from enterprise_ai_native_delivery where id=?::uuid",value.deliveryId());
        var wrong=new GatewayCredentialDeliveryStore.Context(value.deliveryId(),uuid(),lease.sessionRef(),lease.executionInstanceId(),active.fingerprint(),EnterpriseStore.instant(row.get("expires_at")));
        code("NATIVE_DELIVERY_UNAVAILABLE",()->copies.take(wrong,row.get("ciphertext_hash").toString()));
        code("NATIVE_DELIVERY_UNAVAILABLE",()->credentials.claim(value.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->fail()));assertEquals("REVOKED",credentials.get(value.id()).state());
    }
    @Test void nativeDeleteReplyLossRemainsPendingAndOriginalQueryConfirmsWithoutSecondDelete() throws Exception {
        var value=prepare();credentials.execute(value.id());credentials.revoke(value.id());AtomicInteger calls=new AtomicInteger();HttpsServer proxy=forwarding(calls,"/key/delete");try{credentials=service(adapter(proxyOrigin(proxy)));
            assertEquals("PENDING",credentials.reconcile(value.id()).cleanupState());assertTrue(adapter(origin()).lookup(spec(value)).isEmpty());assertEquals("CONFIRMED",credentials.reconcile(value.id()).cleanupState());assertEquals(1,calls.get());
        }finally{proxy.stop(0);}
    }
    @Test void immutableIntentAndHistoryCannotBeReboundExtendedOrInventedBySqlWriters() {
        var value=prepare();code("NATIVE_CREDENTIAL_INTENT_CONFLICT",()->credentials.prepare(value.id(),uuid(),binding,lease.id(),Protocol.RESPONSES));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_credential set session_ref=gen_random_uuid(),version=version+1 where id=?::uuid",value.id()));
        assertThrows(RuntimeException.class,()->store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",value.id());return null;}));
        assertEquals(value,credentials.get(value.id()));assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("insert into enterprise_ai_native_credential_event(credential_id,version,state,cleanup_state) values(?::uuid,2,'ACTIVE','NOT_REQUESTED')",value.id()));
        var revoked=credentials.revoke(value.id());assertEquals("CONFIRMED",revoked.cleanupState());assertNull(revoked.fingerprint());assertEquals(revoked,credentials.execute(value.id()));
    }
    @Test void unknownNativeAbsenceSurvivesJavaReconstructionAndNeverPermitsRecreate() throws Exception {
        AtomicInteger creates=new AtomicInteger();HttpsServer proxy=forwarding(creates,"/key/generate",true);
        try{credentials=service(adapter(proxyOrigin(proxy)));var value=prepare();var unknown=credentials.execute(value.id());assertEquals("ISSUE_UNKNOWN",unknown.state());assertEquals("PENDING",unknown.cleanupState());assertTrue(adapter(origin()).lookup(spec(value)).isEmpty());
            Instant started=EnterpriseStore.instant(jdbc.queryForObject("select send_started_at from enterprise_ai_native_credential",java.sql.Timestamp.class));waitUntil(started.plusSeconds(31));
            credentials=service(adapter(proxyOrigin(proxy)));assertEquals(unknown,credentials.reconcile(value.id()));assertEquals(unknown,credentials.execute(value.id()));assertEquals(unknown,credentials.reconcile(value.id()));
            assertEquals(1,creates.get());assertNull(unknown.fingerprint());assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding",String.class));assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_delivery",Long.class));
        }finally{proxy.stop(0);}
    }
    @Test void claimConfirmationCommitFailureCannotReturnPlaintextOrReplayConsumedCopy() throws Exception {
        var value=prepare();credentials.execute(value.id());AtomicInteger recipients=new AtomicInteger();
        jdbc.execute("create function delivery_test_failure() returns trigger language plpgsql as $$begin if new.state='CLAIMED' then raise exception 'synthetic commit fault';end if;return new;end$$");
        jdbc.execute("create trigger delivery_test_failure before update on enterprise_ai_native_delivery for each row execute function delivery_test_failure()");
        try{code("NATIVE_DELIVERY_UNAVAILABLE",()->credentials.claim(value.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->recipients.incrementAndGet()));}
        finally{jdbc.execute("drop trigger delivery_test_failure on enterprise_ai_native_delivery");jdbc.execute("drop function delivery_test_failure()");}
        assertEquals(0,recipients.get());assertEquals("REVOKED",credentials.get(value.id()).state());assertEquals("INVALIDATED",deliveryState(value));assertNull(jdbc.queryForObject("select claimed_at from enterprise_ai_native_delivery",java.sql.Timestamp.class));assertFalse(cache.getBucket(GatewayCredentialDeliveryStore.name(value.deliveryId())).isExists());
        code("NATIVE_DELIVERY_UNAVAILABLE",()->credentials.claim(value.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->fail()));assertEquals("CONFIRMED",credentials.reconcile(value.id()).cleanupState());
    }
    @Test void actualDeliveryWindowExpiryRevokesOriginalKeyWithoutExtendingLeaseOrCopy() throws Exception {
        var value=prepare();var active=credentials.execute(value.id());Instant expires=EnterpriseStore.instant(jdbc.queryForObject("select expires_at from enterprise_ai_native_delivery",java.sql.Timestamp.class));
        assertTrue(expires.isBefore(active.nativeExpiresAt()));assertFalse(expires.isAfter(lease.expiresAt()));waitUntil(expires.plusSeconds(1));assertFalse(cache.getBucket(GatewayCredentialDeliveryStore.name(value.deliveryId())).isExists());
        code("NATIVE_DELIVERY_UNAVAILABLE",()->credentials.claim(value.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->fail()));var expired=credentials.reconcile(value.id());
        assertEquals("REVOKED",expired.state());assertEquals("CONFIRMED",expired.cleanupState());assertEquals("INVALIDATED",deliveryState(value));assertEquals(lease.expiresAt(),leases.get(lease.id()).expiresAt());assertTrue(adapter(origin()).lookup(spec(value)).isEmpty());assertEquals(expired,credentials.execute(value.id()));
    }
    @Test void concurrentClaimsDeliverExactlyOnceAfterOriginalPgConsumptionCommit() throws Exception {
        var value=prepare();credentials.execute(value.id());AtomicInteger recipients=new AtomicInteger();var gate=new CountDownLatch(1);
        Callable<Boolean> claim=()->{gate.await();try{credentials.claim(value.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->recipients.incrementAndGet());return true;}
            catch(EnterpriseException rejected){assertEquals("NATIVE_DELIVERY_UNAVAILABLE",rejected.code());return false;}};
        try(var threads=Executors.newFixedThreadPool(2)){var first=threads.submit(claim);var second=threads.submit(claim);gate.countDown();assertEquals(1,(first.get(15,TimeUnit.SECONDS)?1:0)+(second.get(15,TimeUnit.SECONDS)?1:0));}
        assertEquals(1,recipients.get());assertEquals("CLAIMED",deliveryState(value));assertEquals("ACTIVE",credentials.get(value.id()).state());assertFalse(cache.getBucket(GatewayCredentialDeliveryStore.name(value.deliveryId())).isExists());
    }
    @Test void preparedDesktopKeyIsClaimedBeforeTurnWithoutActivatingBindingOrGrantingExecution() throws Exception {
        var owner=prepared(3600);var active=credentials.execute(owner.credential());assertEquals("ACTIVE",active.state());
        assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding where id=?::uuid",String.class,binding));
        assertEquals("PREPARED",jdbc.queryForObject("select state from enterprise_ai_generation where task_id=?::uuid",String.class,owner.task()));
        AtomicReference<char[]> temporary=new AtomicReference<>();
        credentials.claim(owner.delivery(),owner.session(),owner.instance(),(metadata,key)->{
            assertEquals(active.fingerprint(),org.dromara.web.enterprise.integration.AiContentHash.sha256(new String(key).getBytes(java.nio.charset.StandardCharsets.US_ASCII)));temporary.set(key);
        });assertNotNull(temporary.get());for(char value:temporary.get())assertEquals('\0',value);
        assertEquals("CLAIMED",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,owner.delivery()));
        assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding where id=?::uuid",String.class,binding));
        assertEquals(1L,leases.get(lease.id()).sequence());assertEquals(lease.expiresAt(),leases.get(lease.id()).expiresAt());
        code("BINDING_LEASE_UNAVAILABLE",()->store.tx(()->{leases.requireCurrent(lease.id(),binding,owner.session(),owner.instance());return null;}));
        code("BINDING_LEASE_UNAVAILABLE",()->leases.renew(lease.id(),1));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_request where task_id=?::uuid",Long.class,owner.task()));
        code("NATIVE_DELIVERY_UNAVAILABLE",()->credentials.claim(owner.delivery(),owner.session(),owner.instance(),(metadata,key)->fail()));
    }
    @Test void preparedNativeCreateCannotActivateBindingThroughRawSqlBeforeOrAfterKeyCreation() throws Exception {
        var owner=prepared(3600);
        assertTrue(messages(assertThrows(Exception.class,()->jdbc.update("update enterprise_ai_binding set state='ACTIVE' where id=?::uuid",binding))).contains("PREPARED_BINDING_REQUIRES_NATIVE_TURN"));
        credentials.execute(owner.credential());
        assertTrue(messages(assertThrows(Exception.class,()->jdbc.update("update enterprise_ai_binding set state='ACTIVE' where id=?::uuid",binding))).contains("PREPARED_BINDING_REQUIRES_NATIVE_TURN"));
        assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding where id=?::uuid",String.class,binding));
    }
    @Test void preparedWrongRecipientCannotConsumeOriginalDelivery() throws Exception {
        var owner=prepared(3600);credentials.execute(owner.credential());
        code("NATIVE_DELIVERY_UNAVAILABLE",()->credentials.claim(owner.delivery(),uuid(),owner.instance(),(metadata,key)->fail()));
        assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,owner.delivery()));
        credentials.claim(owner.delivery(),owner.session(),owner.instance(),(metadata,key)->assertEquals(credentials.get(owner.credential()).fingerprint(),metadata.fingerprint()));
    }
    @Test void preparedLogoutBeforeIssuePreservesOriginalUnsentIntentAndCreatesNoNativeKey() throws Exception {
        var owner=prepared(3600);jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",owner.session());
        code("BINDING_LEASE_UNAVAILABLE",()->credentials.execute(owner.credential()));
        assertEquals("ISSUING",credentials.get(owner.credential()).state());assertNull(credentials.get(owner.credential()).fingerprint());
        assertTrue(adapter(origin()).lookup(spec(credentials.get(owner.credential()))).isEmpty());
        assertThrows(Exception.class,()->store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",owner.credential());return null;}));
        assertEquals(lease.expiresAt(),leases.get(lease.id()).expiresAt());
    }
    @Test void preparedLogoutBeforeClaimLeavesCopyUnconsumedAndAllowsExplicitRevocation() throws Exception {
        var owner=prepared(3600);credentials.execute(owner.credential());jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",owner.session());
        code("BINDING_LEASE_UNAVAILABLE",()->credentials.claim(owner.delivery(),owner.session(),owner.instance(),(metadata,key)->fail()));
        assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,owner.delivery()));
        assertThrows(Exception.class,()->store.tx(()->{jdbc.update("update enterprise_ai_native_delivery set state='CLAIMING',claim_nonce=gen_random_uuid(),claim_started_at=clock_timestamp(),version=version+1 where id=?::uuid",owner.delivery());return null;}));
        credentials.revoke(owner.credential());assertEquals("CONFIRMED",credentials.reconcile(owner.credential()).cleanupState());
        assertTrue(adapter(origin()).lookup(spec(credentials.get(owner.credential()))).isEmpty());assertFalse(cache.getBucket(GatewayCredentialDeliveryStore.name(owner.delivery())).isExists());
    }
    @Test void preparedOriginalQualificationExpiryCannotRefreshOrSendTheOriginalIntent() throws Exception {
        var owner=prepared(2);waitUntil(EnterpriseStore.instant(jdbc.queryForObject("select runtime_expires_at from enterprise_ai_generation_preparation where task_id=?::uuid",java.sql.Timestamp.class,owner.task())).plusMillis(20));
        code("BINDING_LEASE_UNAVAILABLE",()->credentials.execute(owner.credential()));
        assertEquals("ISSUING",credentials.get(owner.credential()).state());assertTrue(adapter(origin()).lookup(spec(credentials.get(owner.credential()))).isEmpty());
    }
    @Test void preparedCatalogOrAccountChangeCannotContinueKeyDelivery() throws Exception {
        var owner=prepared(3600);credentials.execute(owner.credential());
        jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=42");
        code("BINDING_LEASE_UNAVAILABLE",()->credentials.claim(owner.delivery(),owner.session(),owner.instance(),(metadata,key)->fail()));
        jdbc.update("update sys_user set auth_version=1 where user_id=42");
        jdbc.update("update enterprise_ai_model set active_revision=null,active_price_revision=null,active_release_id=null where id=200");
        code("BINDING_LEASE_UNAVAILABLE",()->credentials.claim(owner.delivery(),owner.session(),owner.instance(),(metadata,key)->fail()));
        assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,owner.delivery()));
    }
    @Test void preparedConcurrentClaimStillDeliversExactlyOnceAndNeverGrantsAnActiveBinding() throws Exception {
        var owner=prepared(3600);credentials.execute(owner.credential());AtomicInteger recipients=new AtomicInteger();var gate=new CountDownLatch(1);
        Callable<Boolean> claim=()->{gate.await();try{credentials.claim(owner.delivery(),owner.session(),owner.instance(),(metadata,key)->recipients.incrementAndGet());return true;}catch(EnterpriseException failure){assertEquals("NATIVE_DELIVERY_UNAVAILABLE",failure.code());return false;}};
        try(var workers=Executors.newFixedThreadPool(2)){var a=workers.submit(claim);var b=workers.submit(claim);gate.countDown();assertEquals(1,(a.get(15,TimeUnit.SECONDS)?1:0)+(b.get(15,TimeUnit.SECONDS)?1:0));}
        assertEquals(1,recipients.get());assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding where id=?::uuid",String.class,binding));
    }
    @Test void preparedOriginalActivityLimitExpiryCannotBeResetByCredentialIssuance() throws Exception {
        var owner=DesktopPreparedCredentialFixture.prepare(store,JSON,3600,"2");binding=owner.binding();lease=leases.get(owner.lease());owned.add(spec(credentials.get(owner.credential())));
        waitUntil(EnterpriseStore.instant(jdbc.queryForObject("select opened_at from enterprise_ai_task_generation_clock where task_id=?::uuid",java.sql.Timestamp.class,owner.task())).plusMillis(2020));
        code("BINDING_LEASE_UNAVAILABLE",()->credentials.execute(owner.credential()));
        assertEquals("ISSUING",credentials.get(owner.credential()).state());assertTrue(adapter(origin()).lookup(spec(credentials.get(owner.credential()))).isEmpty());
        assertEquals(2000L,jdbc.queryForObject("select max_active_millis from enterprise_ai_task_execution_limit where task_id=?::uuid",Long.class,owner.task()));
        assertEquals(lease.expiresAt(),leases.get(lease.id()).expiresAt());
    }
    @Test void preparedLateCommitSourceLossRollsBackBeforeAnyNativeSend() throws Exception {
        var owner=prepared(3600);var before=credentials.get(owner.credential());AtomicInteger creates=new AtomicInteger();
        HttpsServer proxy=forwarding(creates,null);
        try{
            credentials=service(adapter(proxyOrigin(proxy)));
            jdbc.execute("create function prepared_test_late_source() returns trigger language plpgsql as $$begin if old.state='ISSUING' and new.state='ISSUE_UNKNOWN' then update sys_user set auth_version=auth_version+1 where user_id=42;end if;return null;end$$");
            jdbc.execute("create trigger prepared_test_late_source after update on enterprise_ai_native_credential for each row execute function prepared_test_late_source()");
            try{
                assertTrue(messages(assertThrows(Exception.class,()->credentials.execute(owner.credential()))).contains("PREPARED_CREDENTIAL_SOURCE_UNAVAILABLE"));
            }finally{
                jdbc.execute("drop trigger prepared_test_late_source on enterprise_ai_native_credential");jdbc.execute("drop function prepared_test_late_source()");
            }
            assertEquals(0,creates.get());assertEquals(before,credentials.get(owner.credential()));
            assertEquals(1L,jdbc.queryForObject("select auth_version from sys_user where user_id=42",Long.class));
            assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential_event where credential_id=?::uuid",Long.class,owner.credential()));
            assertTrue(adapter(origin()).lookup(spec(before)).isEmpty());
            assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding where id=?::uuid",String.class,binding));
        }finally{proxy.stop(0);}
    }
    @Test void configuredRealRuntimeOwnsIsolatedRedisAndClaimsFiniteKeyWithoutActivatingPreparedBinding() throws Exception {
        var owner=prepared(3600);String pin;
        try(var input=Files.newInputStream(TLS.root.resolve("server.crt"))){pin=GatewayServiceIdentity.fingerprint((java.security.cert.X509Certificate)java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(input));}
        byte[] key=new byte[32];new java.security.SecureRandom().nextBytes(key);String encryption=Base64.getEncoder().encodeToString(key);Arrays.fill(key,(byte)0);
        var runtime=new NativeCredentialConfiguration().nativeCredentialRuntime(store,JSON,new DefaultListableBeanFactory().getBeanProvider(NativeKeyBindingResolver.class),new GatewayCredentialOwnership(store,"",origin().toString(),pin),origin().toString(),pin,TLS.trust.toString(),TLS.password,MASTER,
            "redis://"+redis.getHost()+":"+redis.getMappedPort(6379),PASSWORD,1,encryption);
        try{
            credentials=runtime.coordinator();var active=credentials.execute(owner.credential());assertEquals("ACTIVE",active.state());
            assertFalse(cache.getBucket(GatewayCredentialDeliveryStore.name(owner.delivery())).isExists());
            AtomicReference<char[]> temporary=new AtomicReference<>();
            credentials.claim(owner.delivery(),owner.session(),owner.instance(),(metadata,material)->{
                assertEquals(active.fingerprint(),org.dromara.web.enterprise.integration.AiContentHash.sha256(new String(material).getBytes(java.nio.charset.StandardCharsets.US_ASCII)));temporary.set(material);
            });assertNotNull(temporary.get());for(char value:temporary.get())assertEquals('\0',value);
            assertEquals("CLAIMED",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,owner.delivery()));
            assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding where id=?::uuid",String.class,binding));
            assertEquals("PREPARED",jdbc.queryForObject("select state from enterprise_ai_generation where task_id=?::uuid",String.class,owner.task()));
            assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_request",Long.class));
            code("NATIVE_DELIVERY_UNAVAILABLE",()->credentials.claim(owner.delivery(),owner.session(),owner.instance(),(metadata,material)->fail()));
        }finally{runtime.close();}
        code("NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE",runtime::coordinator);assertFalse(cache.isShutdown());assertNotNull(cache.getKeys().count());
    }
    @Test void independentQualificationRecheckDeniesActualIssueAndClaimBeforeSendOrCopyConsumption() throws Exception {
        AtomicInteger creates=new AtomicInteger();HttpsServer proxy=forwarding(creates,null);
        try{
            credentials=service(adapter(proxyOrigin(proxy)));var owner=prepared(3600);var gate=new org.dromara.web.enterprise.execution.ExecutionRuntimeQualificationGate(List.of());
            var qualified=credentials.withCurrentAuthority(()->{
                var p=jdbc.queryForMap("select * from enterprise_ai_generation_preparation where binding_id=?::uuid",owner.binding());
                gate.require(new org.dromara.web.enterprise.execution.ExecutionRuntimeQualification.Scope(p.get("runtime_enterprise_id").toString(),EnterpriseStore.number(p.get("runtime_actor_id")),
                    EnterpriseStore.number(p.get("runtime_auth_version")),owner.session(),owner.instance(),p.get("runtime_key_fingerprint").toString(),Instant.now()));
            });
            code("RUNTIME_NOT_QUALIFIED",()->qualified.execute(owner.credential()));assertEquals(0,creates.get());
            assertEquals("ISSUING",credentials.get(owner.credential()).state());assertNull(jdbc.queryForObject("select send_started_at from enterprise_ai_native_credential",java.sql.Timestamp.class));
            assertTrue(adapter(origin()).lookup(spec(credentials.get(owner.credential()))).isEmpty());
            credentials.execute(owner.credential());assertEquals(1,creates.get());
            code("RUNTIME_NOT_QUALIFIED",()->qualified.claim(owner.delivery(),owner.session(),owner.instance(),(metadata,material)->fail()));
            assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,owner.delivery()));
            assertTrue(cache.getBucket(GatewayCredentialDeliveryStore.name(owner.delivery())).isExists());
            credentials.revoke(owner.credential());assertEquals("CONFIRMED",credentials.reconcile(owner.credential()).cleanupState());
            assertTrue(adapter(origin()).lookup(spec(credentials.get(owner.credential()))).isEmpty());
        }finally{proxy.stop(0);}
    }
    @Test void pgOnlyRevocationRequiresOwnerTransactionAndConfirmsOnlyAnUnsentIntent() throws Exception {
        var owner=prepared(3600);var service=new GatewayCredentialRevocationService(store);var before=credentials.get(owner.credential());
        assertThrows(IllegalStateException.class,()->service.revokeCommit(owner.credential(),owner.delivery()));assertEquals(before,credentials.get(owner.credential()));
        store.tx(()->{service.revokeCommit(owner.credential(),owner.delivery());return null;});var revoked=credentials.get(owner.credential());
        assertEquals("REVOKED",revoked.state());assertEquals("CONFIRMED",revoked.cleanupState());assertNull(revoked.fingerprint());
        assertTrue(adapter(origin()).lookup(spec(revoked)).isEmpty());assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_delivery",Long.class));
        store.tx(()->{service.revokeCommit(owner.credential(),owner.delivery());return null;});assertEquals(revoked,credentials.get(owner.credential()));
    }
    @Test void pgRevocationAfterSourceLogoutInvalidatesDeliveryBeforeExactNativeCleanupWithoutDeletingAnotherKey() throws Exception {
        var owner=prepared(3600);var active=credentials.execute(owner.credential());var originalSpec=spec(active);
        var other=prepared(3600);var otherActive=credentials.execute(other.credential());var otherSpec=spec(otherActive);
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",owner.session());
        var revocation=new GatewayCredentialRevocationService(store);
        store.tx(()->{revocation.revokeCommit(owner.credential(),owner.delivery());return null;});var pending=credentials.get(owner.credential());
        assertEquals("REVOKED",pending.state());assertEquals("PENDING",pending.cleanupState());assertEquals("INVALIDATED",deliveryState(pending));
        assertTrue(adapter(origin()).lookup(originalSpec).isPresent());assertTrue(cache.getBucket(GatewayCredentialDeliveryStore.name(owner.delivery())).isExists());
        code("NATIVE_DELIVERY_UNAVAILABLE",()->credentials.claim(owner.delivery(),owner.session(),owner.instance(),(metadata,key)->fail("Revoked material reached recipient")));
        assertEquals("CONFIRMED",credentials.reconcile(owner.credential()).cleanupState());assertTrue(adapter(origin()).lookup(originalSpec).isEmpty());assertFalse(cache.getBucket(GatewayCredentialDeliveryStore.name(owner.delivery())).isExists());
        assertTrue(adapter(origin()).lookup(otherSpec).isPresent());assertEquals(otherActive,credentials.get(other.credential()));
        assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding where id=?::uuid",String.class,owner.binding()));assertEquals("PREPARED",jdbc.queryForObject("select state from enterprise_ai_generation where task_id=?::uuid",String.class,owner.task()));
    }
    private DesktopPreparedCredentialFixture.Prepared prepared(long seconds) throws Exception {
        var owner=DesktopPreparedCredentialFixture.prepare(store,JSON,seconds);binding=owner.binding();lease=leases.get(owner.lease());owned.add(spec(credentials.get(owner.credential())));return owner;
    }
    private static String messages(Throwable failure){var text=new StringBuilder();for(Throwable current=failure;current!=null;current=current.getCause())text.append(current.getMessage()).append('\n');return text.toString();}
    private GatewayCredentialService.Metadata prepare(){var value=credentials.prepare(uuid(),uuid(),binding,lease.id(),Protocol.RESPONSES);owned.add(spec(value));return value;}
    private Specification spec(GatewayCredentialService.Metadata value){return new Specification(value.id(),binding,"m-200-r-1",Protocol.RESPONSES);}
    private GatewayCredentialService service(LiteLlmAdminAdapter adapter){return new GatewayCredentialService(store,leases,adapter,copies);}
    private String deliveryState(GatewayCredentialService.Metadata value){return jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,value.deliveryId());}
    private void inject(String state){jdbc.execute("create function credential_test_failure() returns trigger language plpgsql as $$begin if new.state='"+state+"' then raise exception 'synthetic commit fault';end if;return new;end$$");jdbc.execute("create trigger credential_test_failure before update on enterprise_ai_native_credential for each row execute function credential_test_failure()");}
    private void removeFailure(){jdbc.execute("drop trigger credential_test_failure on enterprise_ai_native_credential");jdbc.execute("drop function credential_test_failure()");}
    private static LiteLlmAdminAdapter adapter(URI origin) throws Exception {try(var input=Files.newInputStream(TLS.root.resolve("server.crt"))){var cert=(java.security.cert.X509Certificate)java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(input);return new LiteLlmAdminAdapter(origin,TLS.client(null).sslContext(),GatewayServiceIdentity.fingerprint(cert),MASTER.toCharArray(),JSON);}}
    private static URI origin(){return URI.create("https://localhost:"+litellm.getMappedPort(4000));}
    private static URI proxyOrigin(HttpsServer server){return URI.create("https://localhost:"+server.getAddress().getPort());}
    private static HttpsServer forwarding(AtomicInteger observed,String droppedPath) throws Exception {
        return forwarding(observed,droppedPath,false);
    }
    private static HttpsServer forwarding(AtomicInteger observed,String droppedPath,boolean dropBeforeNative) throws Exception {
        KeyStore keys=KeyStore.getInstance("PKCS12");try(var input=Files.newInputStream(TLS.server)){keys.load(input,TLS.password.toCharArray());}var manager=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());manager.init(keys,TLS.password.toCharArray());var ssl=SSLContext.getInstance("TLS");ssl.init(manager.getKeyManagers(),null,new java.security.SecureRandom());var server=HttpsServer.create(new InetSocketAddress("localhost",0),0);server.setHttpsConfigurator(new HttpsConfigurator(ssl));
        server.createContext("/",exchange->{byte[] request=null,response=null;try{String path=exchange.getRequestURI().getPath();if(path.equals(droppedPath==null?"/key/generate":droppedPath))observed.incrementAndGet();request=exchange.getRequestBody().readAllBytes();
            if(dropBeforeNative && path.equals(droppedPath))return;
            var forwarded=HttpRequest.newBuilder(origin().resolve(exchange.getRequestURI())).header("Authorization","Bearer "+MASTER).header("Content-Type","application/json").timeout(Duration.ofSeconds(10)).method(exchange.getRequestMethod(),HttpRequest.BodyPublishers.ofByteArray(request)).build();var reply=TLS.client(null).send(forwarded,HttpResponse.BodyHandlers.ofByteArray());response=reply.body();
            if(!path.equals(droppedPath)){exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(reply.statusCode(),response.length);exchange.getResponseBody().write(response);}
        }catch(Exception failure){throw new java.io.IOException("Synthetic management boundary failure");}finally{if(request!=null)Arrays.fill(request,(byte)0);if(response!=null)Arrays.fill(response,(byte)0);exchange.close();}});server.start();return server;
    }
    private static GenericContainer<?> local(GenericContainer<?> container,int port){return container.withExposedPorts(port).withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(port))));}
    private static Path configuration(){try{Path path=TLS.root.resolve("credential-config.yaml");Files.writeString(path,"model_list:\n  - model_name: m-200-r-1\n    litellm_params:\n      model: openai/offline-fixture\n      api_base: https://127.0.0.1:1\n      api_key: synthetic-no-inference-key\ngeneral_settings:\n  master_key: os.environ/LITELLM_MASTER_KEY\n  background_health_checks: false\nlitellm_settings:\n  num_retries: 0\n  telemetry: false\n");return path;}catch(Exception failure){throw new IllegalStateException("Cannot prepare isolated native credential configuration");}}
    private static String uuid(){return UUID.randomUUID().toString();}
    private static void code(String expected,Runnable action){assertEquals(expected,assertThrows(EnterpriseException.class,action::run).code());}
    private static void waitUntil(Instant deadline) throws InterruptedException {while(Instant.now().isBefore(deadline))Thread.sleep(Math.min(1000,Math.max(1,Duration.between(Instant.now(),deadline).toMillis())));}
}

package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import org.redisson.Redisson;
import org.redisson.api.RedissonClient;
import org.redisson.config.Config;
import org.redisson.client.codec.StringCodec;
import tools.jackson.databind.json.JsonMapper;
import java.math.BigDecimal;
import java.nio.file.Path;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter.Protocol;

/** Actual PG + encrypted Redis. Native subject/Key observations are explicit mocks; this is not licensed enterprise acceptance or inference. */
@Tag("integration") @Testcontainers
class NativeExecutionCredentialIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    private static final JsonMapper MAPPER=JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build();
    private static final AiJson JSON=new AiJson(MAPPER);
    private static final EnterpriseActor ADMIN=new EnterpriseActor(2,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @Container static final GenericContainer<?> postgres=local(new GenericContainer<>("postgres:17-alpine"),5432)
        .withEnv("POSTGRES_DB","native_execution").withEnv("POSTGRES_USER","native_execution").withEnv("POSTGRES_PASSWORD",PASSWORD)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @Container static final GenericContainer<?> redis=local(new GenericContainer<>("redis:7.4-alpine"),6379).withCommand("redis-server","--requirepass",PASSWORD);
    private static RedissonClient cache;
    private JdbcTemplate jdbc;private EnterpriseStore store;private String database,directory;
    private GatewayBindingLeaseService leases;private GatewayBindingLeaseService.Lease lease;
    private NativeSubjectService subjects;private NativeKeyBindingResolver resolver;
    private NativeV1AdminAdapter api;private LiteLlmAdminAdapter legacy;private GatewayCredentialDeliveryStore copies;
    private GatewayCredentialOwnership ownership;private GatewayCredentialService service;private String binding;private String oldId,oldRow;private boolean rollbackVerified;
    private final Map<String,LiteLlmAdminAdapter.NativeKey> nativeKeys=new ConcurrentHashMap<>();
    private final AtomicInteger sends=new AtomicInteger();private final AtomicReference<KeySpecification> sent=new AtomicReference<>();
    private final AtomicReference<Runnable> duringGenerate=new AtomicReference<>();
    @BeforeAll static void context(){
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);
        var config=new Config();config.setCodec(StringCodec.INSTANCE);config.useSingleServer().setAddress("redis://"+redis.getHost()+":"+redis.getMappedPort(6379)).setPassword(PASSWORD).setConnectionMinimumIdleSize(1).setConnectionPoolSize(4).setRetryAttempts(0).setTimeout(2000);
        cache=Redisson.create(config);
    }
    @AfterAll static void close(){if(cache!=null)cache.shutdown(0,2,TimeUnit.SECONDS);}
    @BeforeEach void setup(TestInfo info) throws Exception {
        database="key_"+uuid().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","native_execution",database).getExitCode());
        var cp=shell("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp /opt/enterprise-database/migrations/V0{01..46}__*.sql "+directory+"/migrations/");
        assertEquals(0,cp.getExitCode(),cp.getStderr());migrate();
        var data=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/"+database,"native_execution",PASSWORD);
        jdbc=new JdbcTemplate(data);store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),new CommandDigest(MAPPER,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','企业','ROOT'),(101,100,'0,100','父部门','PARENT'),(102,101,'0,100,101','当前部门','LEAF')");
        jdbc.update("update enterprise_instance set root_dept_id=100 where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,dept_id) values(2,'fixture.admin','管理员','ACTIVE',100),(1,'fixture.employee','员工','ACTIVE',102)");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 2,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='EMPLOYEE'");
        leases=new GatewayBindingLeaseService(store,JSON);binding=GatewayPricingFixture.setup(store,JSON);
        jdbc.update("update enterprise_ai_binding set state='PENDING' where id=?::uuid",binding);
        lease=leases.issue(binding,uuid());
        api=mock(NativeV1AdminAdapter.class);legacy=mock(LiteLlmAdminAdapter.class);
        when(api.observeBudget(any(),any())).thenAnswer(call->{Subject subject=call.getArgument(0);String id=call.getArgument(1);var row=jdbc.queryForMap("select * from enterprise_ai_native_subject where native_id=?",id);
            return new NativeV1AdminAdapter.BudgetObservation(subject,id,(String)row.get("budget_id"),(BigDecimal)row.get("initial_limit"),EnterpriseStore.instant(row.get("initial_reset_at")),"1mo",null,Presence.SOURCE_UNAVAILABLE,Instant.now());});
        subjects=new NativeSubjectService(store,JSON,api);resolver=new NativeKeyBindingResolver(store,subjects);
        byte[] key=new byte[32];new java.security.SecureRandom().nextBytes(key);copies=spy(new GatewayCredentialDeliveryStore(cache,key));Arrays.fill(key,(byte)0);
        ownership=new GatewayCredentialOwnership(store,"native-fixture","https://native.fixture.invalid","e".repeat(64));
        store.tx(()->{new GatewayServiceIdentity(store).register(new GatewayServiceIdentity.Registration("native-fixture","native-gateway-fixture","f".repeat(64)));return null;});
        service=coordinator();
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());sends.incrementAndGet();KeySpecification spec=call.getArgument(0);sent.set(spec);
            assertEquals("ISSUE_UNKNOWN",service.get(spec.credentialId()).state());
            var observed=new LiteLlmAdminAdapter.NativeKey(org.dromara.web.enterprise.integration.AiContentHash.sha256(("sk-synthetic-temporary-"+spec.credentialId()).getBytes(java.nio.charset.StandardCharsets.US_ASCII)),spec.alias(),Instant.now().plusSeconds(240));
            nativeKeys.put(spec.alias(),observed);var hook=duringGenerate.get();if(hook!=null)hook.run();
            char[] material=("sk-synthetic-temporary-"+spec.credentialId()).toCharArray();
            try{((LiteLlmAdminAdapter.KeyConsumer)call.getArgument(1)).accept(observed,material);}finally{Arrays.fill(material,'\0');}return null;
        }).when(api).generate(any(),any());
        when(api.lookup(any())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());KeySpecification spec=call.getArgument(0);assertEquals(sent.get(),spec);return Optional.ofNullable(nativeKeys.get(spec.alias()));});
        when(api.delete(any(),any())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());KeySpecification spec=call.getArgument(0);assertEquals(sent.get(),spec);assertEquals(nativeKeys.get(spec.alias()).fingerprint(),call.getArgument(1));nativeKeys.remove(spec.alias());return true;});
        if(info.getTestMethod().orElseThrow().getName().startsWith("retainedLegacyIntent") || info.getTestMethod().orElseThrow().getName().equals("retainedUnknownLegacyIntentDoesNotBecomeNativeAfterUpgrade")){
            store.tx(()->{oldId=uuid();jdbc.update("insert into enterprise_ai_native_credential(id,delivery_id,binding_id,lease_id,task_id,generation,session_ref,execution_instance_id,route,protocol,key_alias) values(?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,1,?::uuid,?::uuid,'m-200-r-1','RESPONSES',?)",
                oldId,uuid(),binding,lease.id(),lease.taskId(),lease.sessionRef(),lease.executionInstanceId(),"dw-credential-"+oldId);event(oldId);return null;});
            if(info.getTestMethod().orElseThrow().getName().equals("retainedUnknownLegacyIntentDoesNotBecomeNativeAfterUpgrade"))store.tx(()->{
                jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",oldId);event(oldId);return null;
            });
            oldRow=jdbc.queryForObject("select to_jsonb(c)::text from enterprise_ai_native_credential c",String.class);
        }
        if(info.getTestMethod().orElseThrow().getName().equals("lateDdlFailureRollsBackNewContractAndOriginalGuardBeforeRetry")){
            String history=jdbc.queryForObject("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history",String.class);
            String guard=jdbc.queryForObject("select pg_get_functiondef('enterprise_ai_native_credential_guard()'::regprocedure)",String.class);
            jdbc.execute("create function enterprise_ai_native_execution_key_guard() returns trigger language plpgsql as $$begin return new;end$$");
            assertEquals(0,shell("cp /opt/enterprise-database/migrations/V047__ai_native_execution_key_contract.sql "+directory+"/migrations/").getExitCode());
            var failed=shell("POSTGRES_HOST=/var/run/postgresql POSTGRES_USER=native_execution POSTGRES_DB="+database+" bash "+directory+"/migrate.sh");
            assertNotEquals(0,failed.getExitCode());
            assertEquals(history,jdbc.queryForObject("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history",String.class));
            assertEquals(guard,jdbc.queryForObject("select pg_get_functiondef('enterprise_ai_native_credential_guard()'::regprocedure)",String.class));
            assertEquals(0,jdbc.queryForObject("select count(*) from information_schema.columns where table_name='enterprise_ai_native_credential' and column_name='contract_version'",Integer.class));
            jdbc.execute("drop function enterprise_ai_native_execution_key_guard()");rollbackVerified=true;
        }
        upgrade();
    }
    @AfterEach void cleanCopies(){cache.getKeys().deleteByPattern("enterprise:ai-native-delivery:*");}
    @Test void upgradeAndRepeatPreserveOldChecksumsAndUnsentOwnerWithoutInventingReadiness(){
        assertEquals(54,jdbc.queryForObject("select count(*) from enterprise_schema_history",Integer.class));migrate();
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_delivery",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_subject",Integer.class));
        assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding",String.class));
    }
    @Test void retainedLegacyIntentKeepsOriginalRouteAndAdapterAfterUpgrade(){
        assertEquals(oldRow,jdbc.queryForObject("select (to_jsonb(c)-array['contract_version','native_user_id','native_model_id','native_model_revision','native_price_revision','native_binding'])::text from enterprise_ai_native_credential c",String.class));
        assertEquals(NativeExecutionKeyContext.LEGACY,row(oldId).get("contract_version"));
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());LiteLlmAdminAdapter.Specification spec=call.getArgument(0);
            assertEquals("m-200-r-1",spec.route());char[] material=("sk-legacy-synthetic-"+spec.credentialId()).toCharArray();
            try{((LiteLlmAdminAdapter.KeyConsumer)call.getArgument(1)).accept(new LiteLlmAdminAdapter.NativeKey(org.dromara.web.enterprise.integration.AiContentHash.sha256(new String(material).getBytes(java.nio.charset.StandardCharsets.US_ASCII)),spec.alias(),Instant.now().plusSeconds(240)),material);}
            finally{Arrays.fill(material,'\0');}return null;
        }).when(legacy).generate(any(),any());
        assertEquals("ACTIVE",service.execute(oldId).state());verify(api,never()).generate(any(),any());verify(legacy,times(1)).generate(any(),any());
    }
    @Test void retainedUnknownLegacyIntentDoesNotBecomeNativeAfterUpgrade(){
        assertEquals(oldRow,jdbc.queryForObject("select (to_jsonb(c)-array['contract_version','native_user_id','native_model_id','native_model_revision','native_price_revision','native_binding'])::text from enterprise_ai_native_credential c",String.class));
        assertEquals("ISSUE_UNKNOWN",service.execute(oldId).state());verify(legacy,never()).generate(any(),any());verify(api,never()).generate(any(),any());
        service.revoke(oldId);when(legacy.lookup(any())).thenAnswer(call->{LiteLlmAdminAdapter.Specification spec=call.getArgument(0);assertEquals("m-200-r-1",spec.route());return Optional.empty();});
        assertEquals("PENDING",service.reconcile(oldId).cleanupState());verify(legacy,times(1)).lookup(any());verify(api,never()).lookup(any());
    }
    @Test void lateDdlFailureRollsBackNewContractAndOriginalGuardBeforeRetry(){assertTrue(rollbackVerified);migrate();assertEquals(54,jdbc.queryForObject("select count(*) from enterprise_schema_history",Integer.class));}
    @Test void nativeCandidateDoesNotChangeLegacyActivePriceContract(){
        nativeSources();jdbc.update("update enterprise_ai_model set active_price_revision=1 where id=200");
        var intent=prepare();assertEquals(NativeExecutionKeyContext.LEGACY,row(intent.id()).get("contract_version"));assertEquals("m-200-r-1",row(intent.id()).get("route"));
        assertEquals(0,sends.get());
    }
    @Test void recoveryCredentialCannotBecomeNativeKeyAuthority(){
        nativeSources();readySubjects();jdbc.update("update sys_user set credential_kind='RESET' where user_id=1");
        assertCode("NATIVE_KEY_BINDING_UNAVAILABLE",this::prepare);assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
    }
    @Test void stableIntentFreezesTrustedUserFullAncestryAndNativePriceRoute(){
        nativeSources();readySubjects();var intent=prepare();var row=row(intent.id());
        assertEquals(VERSION,row.get("contract_version"));assertEquals(1L,EnterpriseStore.number(row.get("native_user_id")));
        var expected=resolver.resolve(1);assertEquals(expected,NativeExecutionKeyContext.specification(row).binding());
        assertEquals(expected,NativeProtocolJson.read(jdbc.queryForObject("select enterprise_ai_native_key_binding(1)::text",String.class),KeyBinding.class));
        assertEquals(3,expected.ancestorTags().size());assertEquals("dw-model-200-r1-p2",row.get("route"));
        assertEquals(intent,service.prepare(intent.id(),intent.deliveryId(),binding,lease.id(),Protocol.RESPONSES));
        assertEquals(lease.expiresAt(),leases.get(lease.id()).expiresAt());assertEquals(0,sends.get());
        jdbc.update("update sys_user set dept_id=101 where user_id=1");
        assertEquals(intent,service.prepare(intent.id(),intent.deliveryId(),binding,lease.id(),Protocol.RESPONSES));
        assertEquals(row.get("native_binding").toString(),row(intent.id()).get("native_binding").toString());
        assertCode("NATIVE_CREDENTIAL_INTENT_CONFLICT",()->service.prepare(intent.id(),uuid(),binding,lease.id(),Protocol.RESPONSES));
    }
    @Test void nativeMappingCannotFallBackToLegacyWhenResolverOrSubjectsMissing(){
        nativeSources();var old=new GatewayCredentialService(store,leases,legacy,copies);
        assertCode("NATIVE_KEY_BINDING_UNAVAILABLE",()->old.prepare(uuid(),uuid(),binding,lease.id(),Protocol.RESPONSES));
        assertCode("NATIVE_SUBJECT_NOT_READY",this::prepare);
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));verifyNoInteractions(legacy);
    }
    @Test void unassociatedNativePriceCannotFallBackWhenItsRouteIsMissing(){
        nativeSources();readySubjects();store.tx(()->{
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(13,200,3,1,'CNY',clock_timestamp(),'{}'::jsonb,'LITELLM_NATIVE')");
            jdbc.update("update enterprise_ai_model set active_price_revision=3 where id=200");return null;
        });
        assertCode("NATIVE_KEY_BINDING_UNAVAILABLE",this::prepare);verifyNoInteractions(legacy);
    }
    @Test void immutableSnapshotCannotChangeContractNativeOwnerRouteOrPrice(){
        nativeSources();readySubjects();var intent=prepare();
        for(String field:List.of("contract_version='LEGACY_PACKAGE_V1'","native_user_id=2","native_price_revision=1","route='dw-model-200-r1-p1'","native_binding=native_binding||'{\"extra\":true}'::jsonb")){
            assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_credential set "+field+",version=version+1 where id=?::uuid",intent.id()));
        }
        assertEquals(intent,service.get(intent.id()));
    }
    @Test void sqlCannotInventSnapshotOrUsePartialAncestryOrUnknownExtraField(){
        nativeSources();readySubjects();var correct=resolver.resolve(1);
        var partial=new KeyBinding(correct.organizationId(),correct.userId(),correct.teamId(),correct.ancestorTags().subList(1,3),correct.organizationVersion(),correct.policyEpoch());
        for(String snapshot:List.of(NativeProtocolJson.write(partial),NativeProtocolJson.write(correct).replace("\"teamId\":","\"unknown\":true,\"teamId\":"))){
            assertThrows(Exception.class,()->store.tx(()->{rawIntent(uuid(),snapshot);return null;}));
        }
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
    }
    @Test void sqlCannotIssueLegacyKeyForCurrentNativePrice(){
        nativeSources();readySubjects();
        assertThrows(Exception.class,()->store.tx(()->{
            String id=uuid();jdbc.update("insert into enterprise_ai_native_credential(id,delivery_id,binding_id,lease_id,task_id,generation,session_ref,execution_instance_id,route,protocol,key_alias) values(?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,1,?::uuid,?::uuid,'m-200-r-1','RESPONSES',?)",
                id,uuid(),binding,lease.id(),lease.taskId(),lease.sessionRef(),lease.executionInstanceId(),"dw-credential-"+id);event(id);return null;
        }));
    }
    @Test void concurrentExecuteAndClaimUseNativeAdapterOnceOutsidePgAndClearMaterial() throws Exception {
        nativeSources();readySubjects();var intent=prepare();var gate=new CountDownLatch(1);
        Callable<GatewayCredentialService.Metadata> issue=()->{gate.await();return service.execute(intent.id());};
        try(var pool=Executors.newFixedThreadPool(2)){var a=pool.submit(issue);var b=pool.submit(issue);gate.countDown();a.get(15,TimeUnit.SECONDS);b.get(15,TimeUnit.SECONDS);}
        assertEquals("ACTIVE",service.get(intent.id()).state());assertEquals(1,sends.get());assertEquals("dw-model-200-r1-p2",sent.get().route());
        var references=new CopyOnWriteArrayList<char[]>();AtomicInteger recipients=new AtomicInteger();var claimGate=new CountDownLatch(1);
        Callable<Boolean> claim=()->{claimGate.await();try{service.claim(intent.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());references.add(key);recipients.incrementAndGet();});return true;}catch(EnterpriseException unavailable){return false;}};
        try(var pool=Executors.newFixedThreadPool(2)){var a=pool.submit(claim);var b=pool.submit(claim);claimGate.countDown();assertEquals(1,(a.get(15,TimeUnit.SECONDS)?1:0)+(b.get(15,TimeUnit.SECONDS)?1:0));}
        assertEquals(1,recipients.get());for(char c:references.getFirst())assertEquals('\0',c);
        assertEquals("CLAIMED",jdbc.queryForObject("select state from enterprise_ai_native_delivery",String.class));verifyNoInteractions(legacy);
    }
    @Test void missingNativeAdapterCannotConsumeTheOriginalSendOpportunity(){
        nativeSources();readySubjects();var intent=prepare();var unavailable=new GatewayCredentialService(store,leases,legacy,null,copies,resolver,ownership);
        assertCode("NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE",()->unavailable.execute(intent.id()));
        assertEquals(intent,service.get(intent.id()));assertEquals(0,sends.get());verifyNoInteractions(legacy);
    }
    @Test void cancelledProviderSourceCannotIssueAnotherExecutionKey(){
        nativeSources();readySubjects();var intent=prepare();
        jdbc.update("update enterprise_ai_operation set cancel_requested=true,version=version+1 where kind='CREDENTIAL_REPLACE' and execution_backend='LITELLM_DB_API'");
        assertCode("NATIVE_KEY_BINDING_UNAVAILABLE",()->service.execute(intent.id()));assertEquals(intent,service.get(intent.id()));assertEquals(0,sends.get());
    }
    @Test void movementBeforeSendLeavesOriginalIntentUnsent(){
        nativeSources();readySubjects();var intent=prepare();jdbc.update("update sys_user set dept_id=101 where user_id=1");
        assertCode("NATIVE_KEY_BINDING_UNAVAILABLE",()->service.execute(intent.id()));
        assertEquals(intent,service.get(intent.id()));assertEquals(0,sends.get());verify(api,never()).generate(any(),any());
    }
    @Test void policyEpochChangeBeforeSendLeavesOriginalIntentUnsent(){
        nativeSources();readySubjects();var intent=prepare();jdbc.update("update enterprise_ai_control_state set policy_epoch=policy_epoch+1 where instance_id=1");
        assertCode("NATIVE_KEY_BINDING_UNAVAILABLE",()->service.execute(intent.id()));assertEquals(intent,service.get(intent.id()));assertEquals(0,sends.get());
    }
    @Test void organizationVersionMismatchBeforeSendLeavesOriginalIntentUnsent(){
        nativeSources();readySubjects();var intent=prepare();jdbc.update("update enterprise_instance set organization_version=organization_version+1 where id=1");
        assertCode("NATIVE_KEY_BINDING_UNAVAILABLE",()->service.execute(intent.id()));assertEquals(intent,service.get(intent.id()));assertEquals(0,sends.get());
    }
    @Test void activePriceChangeBeforeSendLeavesOriginalIntentUnsent(){
        nativeSources();readySubjects();var intent=prepare();jdbc.update("update enterprise_ai_model set active_price_revision=1 where id=200");
        assertCode("NATIVE_KEY_BINDING_UNAVAILABLE",()->service.execute(intent.id()));assertEquals(intent,service.get(intent.id()));assertEquals(0,sends.get());
    }
    @Test void movementDuringNativeSendCannotActivateAndCleanupUsesOriginalFrozenBinding(){
        nativeSources();readySubjects();var intent=prepare();duringGenerate.set(()->jdbc.update("update sys_user set dept_id=101 where user_id=1"));
        assertEquals("ISSUE_UNKNOWN",service.execute(intent.id()).state());assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_delivery",Integer.class));
        assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding",String.class));
        service.revoke(intent.id());assertEquals("CONFIRMED",coordinator().reconcile(intent.id()).cleanupState());assertTrue(nativeKeys.isEmpty());assertEquals(1,sends.get());verifyNoInteractions(legacy);
    }
    @Test void movementBeforeClaimDoesNotConsumeOrExposeTemporaryMaterial(){
        nativeSources();readySubjects();var intent=prepare();service.execute(intent.id());jdbc.update("update sys_user set dept_id=101 where user_id=1");
        assertCode("NATIVE_KEY_BINDING_UNAVAILABLE",()->service.claim(intent.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->fail()));
        assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery",String.class));
        service.revoke(intent.id());assertEquals("CONFIRMED",service.reconcile(intent.id()).cleanupState());verifyNoInteractions(legacy);
    }
    @Test void movementAfterGetDelConsumesOnceButNeverCallsRecipient(){
        nativeSources();readySubjects();var intent=prepare();service.execute(intent.id());AtomicReference<char[]> temporary=new AtomicReference<>();
        doAnswer(call->{char[] value=(char[])call.callRealMethod();temporary.set(value);jdbc.update("update sys_user set dept_id=101 where user_id=1");return value;}).when(copies).take(any(),any());
        assertCode("NATIVE_DELIVERY_UNAVAILABLE",()->service.claim(intent.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->fail()));
        for(char c:temporary.get())assertEquals('\0',c);
        assertEquals("REVOKED",service.get(intent.id()).state());assertEquals("INVALIDATED",jdbc.queryForObject("select state from enterprise_ai_native_delivery",String.class));
        assertEquals("CONFIRMED",service.reconcile(intent.id()).cleanupState());assertEquals(1,sends.get());
    }
    @Test void revokedNativeCredentialUsesOriginalAdapterEvenWithNoCurrentResolver(){
        nativeSources();readySubjects();var intent=prepare();service.execute(intent.id());service.revoke(intent.id());jdbc.update("update sys_user set dept_id=101 where user_id=1");
        var cleanup=new GatewayCredentialService(store,leases,legacy,api,copies,null,ownership);
        assertEquals("CONFIRMED",cleanup.reconcile(intent.id()).cleanupState());assertEquals(1,sends.get());verifyNoInteractions(legacy);
    }
    @Test void replyLossAndAbsenceAcrossReconstructionNeverPermitAnotherGenerate() throws Exception {
        nativeSources();readySubjects();var intent=prepare();
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());sends.incrementAndGet();sent.set(call.getArgument(0));throw new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"synthetic response loss before observation");}).when(api).generate(any(),any());
        assertEquals("ISSUE_UNKNOWN",service.execute(intent.id()).state());service=coordinator();assertEquals("ISSUE_UNKNOWN",service.execute(intent.id()).state());
        Instant started=EnterpriseStore.instant(row(intent.id()).get("send_started_at"));long millis=Duration.between(Instant.now(),started.plusSeconds(31)).toMillis();if(millis>0)Thread.sleep(millis);
        assertEquals("ISSUE_UNKNOWN",service.reconcile(intent.id()).state());assertEquals("PENDING",service.get(intent.id()).cleanupState());
        service.execute(intent.id());assertEquals(1,sends.get());verifyNoInteractions(legacy);
    }
    @Test void sqlCommitRecheckRejectsOwnershipChangeAndRetainsUnsentOriginal(){
        nativeSources();readySubjects();var intent=prepare();
        assertThrows(Exception.class,()->store.tx(()->{
            jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",intent.id());event(intent.id());
            jdbc.update("update sys_user set dept_id=101 where user_id=1");return null;
        }));
        assertEquals(intent,service.get(intent.id()));assertEquals(102L,jdbc.queryForObject("select dept_id from sys_user where user_id=1",Long.class));assertEquals(0,sends.get());
    }
    @Test void deliveryConsumptionCommitRechecksFullFrozenOwnership(){
        nativeSources();readySubjects();var intent=prepare();service.execute(intent.id());
        assertThrows(Exception.class,()->store.tx(()->{
            jdbc.update("update enterprise_ai_native_delivery set state='CLAIMING',claim_nonce=gen_random_uuid(),claim_started_at=clock_timestamp(),version=version+1 where id=?::uuid",intent.deliveryId());
            jdbc.update("insert into enterprise_ai_native_delivery_event(delivery_id,version,state) select id,version,state from enterprise_ai_native_delivery where id=?::uuid",intent.deliveryId());
            jdbc.update("update sys_user set dept_id=101 where user_id=1");return null;
        }));
        assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery",String.class));
        assertEquals(102L,jdbc.queryForObject("select dept_id from sys_user where user_id=1",Long.class));
        service.claim(intent.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->assertTrue(key.length>0));
    }
    @Test void changedGatewayRuntimeCannotClaimTheSingleNativeCreate() {
        nativeSources();readySubjects();var intent=prepare();
        var changed=new GatewayCredentialService(store,leases,legacy,api,copies,resolver,new GatewayCredentialOwnership(store,"native-fixture","https://other.invalid","e".repeat(64)));
        assertCode("NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE",()->changed.execute(intent.id()));
        assertEquals("ISSUING",service.get(intent.id()).state());assertEquals(0,sends.get());assertTrue(nativeKeys.isEmpty());
        service.execute(intent.id());assertEquals(1,sends.get());
    }
    @Test void originalNativeKeyCleanupStillRunsAfterGatewayCertificateRevocation() {
        nativeSources();readySubjects();var intent=prepare();service.execute(intent.id());assertEquals("ACTIVE",service.get(intent.id()).state());
        store.tx(()->{new GatewayServiceIdentity(store).revoke("native-fixture");return null;});
        assertCode("NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE",()->service.claim(intent.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->fail()));
        service.revoke(intent.id());assertEquals("CONFIRMED",service.reconcile(intent.id()).cleanupState());assertTrue(nativeKeys.isEmpty());assertEquals(1,sends.get());
    }

    /** Explicit SQL denial fixture; actual mTLS attribution is covered in NativeTurnActivationIT. */
    private void denyOriginalNativeCredential(String credentialId) {
        store.tx(()->{store.lockInstance();jdbc.update("insert into enterprise_ai_native_credential_authentication_failure(task_id,generation,credential_id,service_id,gateway_id) select c.task_id,c.generation,c.id,o.service_id,o.gateway_id from enterprise_ai_native_credential c join enterprise_ai_native_credential_gateway o on o.credential_id=c.id where c.id=?::uuid",credentialId);return null;});
    }
    @Test void credentialAuthenticationDenialCannotConsumeDeliveryAndStillAllowsOriginalCleanup() {
        nativeSources();readySubjects();var intent=prepare();service.execute(intent.id());denyOriginalNativeCredential(intent.id());
        assertCode("NATIVE_AUTHENTICATION_TERMINATED",()->service.claim(intent.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->fail()));
        assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,intent.deliveryId()));assertTrue(cache.getBucket(GatewayCredentialDeliveryStore.name(intent.deliveryId())).isExists());
        service.revoke(intent.id());assertEquals("CONFIRMED",service.reconcile(intent.id()).cleanupState());assertTrue(nativeKeys.isEmpty());assertEquals(1,sends.get());
    }
    @Test void credentialAuthenticationDenialBlocksOtherUnsentIntentsAndNewNativeAliases() {
        nativeSources();readySubjects();var first=prepare();service.execute(first.id());var unsent=prepare();denyOriginalNativeCredential(first.id());
        assertCode("NATIVE_AUTHENTICATION_TERMINATED",()->service.execute(unsent.id()));assertCode("NATIVE_AUTHENTICATION_TERMINATED",()->prepare());
        assertEquals("ISSUING",service.get(unsent.id()).state());assertNull(row(unsent.id()).get("send_started_at"));assertEquals(1,sends.get());
        var failed=assertThrows(org.springframework.dao.DataAccessException.class,()->store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",unsent.id());event(unsent.id());return null;}));
        assertTrue(failed.getMostSpecificCause().getMessage().contains("NATIVE_AUTHENTICATION_TERMINATED"));
        var delivery=assertThrows(org.springframework.dao.DataAccessException.class,()->store.tx(()->{jdbc.update("update enterprise_ai_native_delivery set state='CLAIMING',claim_nonce=?::uuid,claim_started_at=clock_timestamp(),version=version+1 where id=?::uuid",uuid(),first.deliveryId());return null;}));
        assertTrue(delivery.getMostSpecificCause().getMessage().contains("NATIVE_AUTHENTICATION_TERMINATED"));
        service.revoke(first.id());assertEquals("CONFIRMED",service.reconcile(first.id()).cleanupState());
    }
    private GatewayCredentialService coordinator(){return new GatewayCredentialService(store,leases,legacy,api,copies,resolver,ownership);}
    private GatewayCredentialService.Metadata prepare(){return service.prepare(uuid(),uuid(),binding,lease.id(),Protocol.RESPONSES);}
    private void readySubjects(){for(var subject:Subject.values()){
        if(subject==Subject.ORGANIZATION)ready(subject,1,new BigDecimal("100"));
        if(subject==Subject.DEPARTMENT)for(long id:List.of(100L,101L,102L))ready(subject,id,null);
        if(subject==Subject.USER)ready(subject,1,null);
    }}
    private void ready(Subject type,long id,BigDecimal amount){var plan=subjects.plan(ADMIN,uuid(),type,id,amount,"明确的原生主体测试夹具");assertEquals("VERIFIED",subjects.provision(ADMIN,plan.id()).state());}
    private void nativeSources(){var credential=providerCredential();store.tx(()->{
        jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(12,200,2,1,'CNY',clock_timestamp(),'{}'::jsonb,'LITELLM_NATIVE')");
        jdbc.update("insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency) values(200,1,2,?::uuid,'dw-model-200-r1-p2','synthetic','1',repeat('a',64),repeat('b',64),'{\"price\":1}'::jsonb,'CNY')",uuid());
        new NativeModelCredentialReferences(store).bind(200,1,2,credential);
        jdbc.update("update enterprise_ai_model set active_revision=1,active_price_revision=2,active_release_id=?::uuid where id=200",uuid());return null;
    });}
    private NativeCredentialApiAdapter.Reference providerCredential(){
        String origin=uuid(),key=Base64.getEncoder().encodeToString(new byte[32]);
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,repeat('a',64),2,1,now()+interval '1 hour',now())",origin);
        var sessions=spy(new EnterpriseSessions(store));doReturn(ADMIN).when(sessions).requireAiOrigin(2,1,origin);doReturn(origin).when(sessions).aiOriginReference();
        var providerApi=mock(NativeCredentialApiAdapter.class);when(providerApi.createApiKey(any(),any())).thenAnswer(call->new NativeCredentialApiAdapter.WriteAcknowledgement(call.getArgument(0),Instant.now()));
        when(providerApi.lookup(any())).thenAnswer(call->Optional.of(new NativeCredentialApiAdapter.Observation(call.getArgument(0),List.of("api_key"),Instant.now())));
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("nativeCredentialApi",providerApi);
        var intents=new NativeCredentialIntentRepository(store,JSON);
        var operations=new AiOperationService(store,sessions,JSON,List.of(new NativeProviderCredentialHandler(intents,beans.getBeanProvider(NativeCredentialApiAdapter.class))));
        var digest=new CommandDigest(MAPPER,"outer","outer:"+key);var metadata=new CredentialMetadataRepository(jdbc,JSON);
        var impacts=new AiImpactService(store,JSON,digest,List.of(new ProviderCredentialImpactSource(store,JSON,new AiCatalogPolicy("api.deepseek.com","CNY"),metadata)));
        var credentials=new NativeProviderCredentialService(store,JSON,sessions,impacts,operations,new NativeSecretContentHmac("native-fixture","native-fixture:"+key),intents,beans.getBeanProvider(NativeCredentialApiAdapter.class));
        var preview=impacts.preview(ADMIN,JSON.read(JSON.write(Map.of("action","CREDENTIAL_REPLACE","targetId","30","expectedVersion","1","proposed",Map.of("fields",List.of(Map.of("name","apiKey","action","REPLACE"))))),AiContracts.PreviewRequest.class));
        var accepted=credentials.replace(ADMIN,origin,"30",new NativeProviderCredentialContracts.Replace(VERSION,ExecutionBackend.LITELLM_DB_API,uuid(),"建立明确的原生凭据测试来源","1",null,preview.previewId(),
            List.of(new NativeProviderCredentialContracts.Field("apiKey",AiContracts.FieldAction.REPLACE,"synthetic-native-key".toCharArray()))));
        try(var worker=new AiOperationWorker(operations)){for(int i=0;i<16;i++){var work=operations.claim(UUID.randomUUID());if(work.isPresent())worker.process(work.get());}}
        var plan=intents.get(accepted.operationId());assertNotNull(plan.writeAckAt());return plan.reference();
    }
    private Map<String,Object> row(String id){return jdbc.queryForMap("select * from enterprise_ai_native_credential where id=?::uuid",id);}
    private void rawIntent(String id,String snapshot){jdbc.update("insert into enterprise_ai_native_credential(id,delivery_id,binding_id,lease_id,task_id,generation,session_ref,execution_instance_id,route,protocol,key_alias,contract_version,native_user_id,native_model_id,native_model_revision,native_price_revision,native_binding) values(?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,1,?::uuid,?::uuid,'dw-model-200-r1-p2','RESPONSES',?,'LITELLM_NATIVE_V1',1,200,1,2,?::jsonb)",
        id,uuid(),binding,lease.id(),lease.taskId(),lease.sessionRef(),lease.executionInstanceId(),"dw-credential-"+id,snapshot);event(id);}
    private void event(String id){jdbc.update("insert into enterprise_ai_native_credential_event(credential_id,version,state,cleanup_state) select id,version,state,cleanup_state from enterprise_ai_native_credential where id=?::uuid",id);}
    private void upgrade(){String history=jdbc.queryForObject("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history",String.class);
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V047__ai_native_execution_key_contract.sql "+directory+"/migrations/").getExitCode());migrate();
        assertEquals(history,jdbc.queryForObject("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V047'",String.class));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V0{48..54}__*.sql "+directory+"/migrations/").getExitCode());migrate();}
    private void migrate(){var result=shell("POSTGRES_HOST=/var/run/postgresql POSTGRES_USER=native_execution POSTGRES_DB="+database+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new AssertionError(failure);}}
    private static GenericContainer<?> local(GenericContainer<?> value,int port){return value.withExposedPorts(port).withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(port))));}
    private static String uuid(){return UUID.randomUUID().toString();}
    private static void assertCode(String code,Runnable action){assertEquals(code,assertThrows(EnterpriseException.class,action::run).code());}
}

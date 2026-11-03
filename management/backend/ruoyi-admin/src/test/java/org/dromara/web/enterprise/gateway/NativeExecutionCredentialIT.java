package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import org.dromara.web.enterprise.model.AiModelQualification;
import org.dromara.web.enterprise.model.ModelGrantPolicy;
import org.dromara.web.enterprise.model.NativeModelQualificationService;
import org.dromara.web.enterprise.model.NativeModelPermissionRepository;
import org.dromara.web.enterprise.model.NativeModelPermissionService;
import org.dromara.web.enterprise.model.NativeModelPermissionRevocations;
import org.dromara.web.enterprise.model.NativeModelPermissionSyncRepository;
import org.dromara.web.enterprise.model.NativeModelPermissionSyncService;
import org.dromara.web.enterprise.model.NativeModelPermissionSyncWorker;
import org.dromara.web.enterprise.model.NativeModelPermissionReadService;
import org.dromara.web.enterprise.model.AiControlService;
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
    private JdbcTemplate jdbc;private EnterpriseStore store;private String database;
    private HistoricalGatewayBindingLeaseFixture leases;private GatewayBindingLeaseService.Lease lease;
    private NativeSubjectService subjects;private NativeKeyBindingResolver resolver;
    private NativeV1AdminAdapter api;private GatewayCredentialDeliveryStore copies;
    private GatewayCredentialOwnership ownership;private HistoricalGatewayCredentialFixture service;private String binding;
    @org.junit.jupiter.api.io.TempDir Path permissionIngressRoot;
    private final Map<String,LiteLlmAdminAdapter.NativeKey> nativeKeys=new ConcurrentHashMap<>();
    private final AtomicInteger sends=new AtomicInteger();private final AtomicReference<KeySpecification> sent=new AtomicReference<>();
    private final AtomicReference<Runnable> duringGenerate=new AtomicReference<>();
    @BeforeAll static void context(){
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);
        var config=new Config();config.setCodec(StringCodec.INSTANCE);config.useSingleServer().setAddress("redis://"+redis.getHost()+":"+redis.getMappedPort(6379)).setPassword(PASSWORD).setConnectionMinimumIdleSize(1).setConnectionPoolSize(4).setRetryAttempts(0).setTimeout(2000);
        cache=Redisson.create(config);
    }
    @AfterAll static void close(){if(cache!=null)cache.shutdown(0,2,TimeUnit.SECONDS);}
    @BeforeEach void setup() throws Exception {
        database="key_"+uuid().replace("-","");
        assertEquals(0,postgres.execInContainer("createdb","-U","native_execution",database).getExitCode());
        migrate();
        var data=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/"+database,"native_execution",PASSWORD);
        jdbc=new JdbcTemplate(data);store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),new CommandDigest(MAPPER,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','企业','ROOT'),(101,100,'0,100','父部门','PARENT'),(102,101,'0,100,101','当前部门','LEAF')");
        jdbc.update("update enterprise_instance set root_dept_id=100 where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,dept_id) values(2,'fixture.admin','管理员','ACTIVE',100),(1,'fixture.employee','员工','ACTIVE',102)");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 2,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='EMPLOYEE'");
        leases=new HistoricalGatewayBindingLeaseFixture(store);binding=NativeGatewayFixture.setup(store,JSON);
        jdbc.update("update enterprise_ai_binding set state='PENDING' where id=?::uuid",binding);
        lease=leases.issue(binding,uuid());
        api=mock(NativeV1AdminAdapter.class);
        when(api.observeBudget(any(),any())).thenAnswer(call->{Subject subject=call.getArgument(0);String id=call.getArgument(1);var row=jdbc.queryForMap("select * from enterprise_ai_native_subject where native_id=?",id);
            return new NativeV1AdminAdapter.BudgetObservation(subject,id,(String)row.get("budget_id"),(BigDecimal)row.get("initial_limit"),EnterpriseStore.instant(row.get("initial_reset_at")),"1mo",null,Presence.SOURCE_UNAVAILABLE,Instant.now());});
        subjects=new NativeSubjectService(store,JSON,api);resolver=new NativeKeyBindingResolver(store,subjects,mock(org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService.class));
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
    }
    @AfterEach void cleanCopies(){cache.getKeys().deleteByPattern("enterprise:ai-native-delivery:*");}
    @Test void nativeBaselineRepeatPreservesUnsentOwnerWithoutInventingReadiness(){
        var history=jdbc.queryForList("select version,description,checksum,applied_at from enterprise_schema_history order by version");migrate();
        assertEquals(history,jdbc.queryForList("select version,description,checksum,applied_at from enterprise_schema_history order by version"));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_delivery",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_subject",Integer.class));
        assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding",String.class));
    }
    @Test void incompleteActiveNativeTupleIsRejectedAtTheSchemaBoundary(){
        nativeSources();
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_model set active_price_revision=1 where id=200"));
        assertEquals(2L,jdbc.queryForObject("select active_price_revision from enterprise_ai_model where id=200",Long.class));
        assertEquals(0,sends.get());
    }
    @Test void incompleteStoredContractCannotAcquireNativeKeyAuthority(){
        String id=uuid(),delivery=uuid();
        assertThrows(org.springframework.dao.DataAccessException.class,()->store.tx(()->{
            jdbc.update("""
                insert into enterprise_ai_native_credential(id,delivery_id,binding_id,lease_id,task_id,generation,session_ref,execution_instance_id,route,protocol,key_alias)
                values(?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,1,?::uuid,?::uuid,'m-200-r-1','RESPONSES',?)
                """,id,delivery,binding,lease.id(),lease.taskId(),lease.sessionRef(),lease.executionInstanceId(),"dw-credential-"+id);
            event(id);return null;
        }));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
        assertEquals(0,sends.get());verify(api,never()).generate(any(),any());verify(api,never()).lookup(any());verify(api,never()).delete(any(),any());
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
        nativeSources();var old=new HistoricalGatewayCredentialFixture(store,leases,api,copies,null,ownership);
        assertCode("NATIVE_KEY_BINDING_UNAVAILABLE",()->old.prepare(uuid(),uuid(),binding,lease.id(),Protocol.RESPONSES));
        assertCode("NATIVE_SUBJECT_NOT_READY",this::prepare);
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
    }
    @Test void unassociatedNativePriceCannotBecomeTheActiveTuple(){
        nativeSources();readySubjects();
        var failure=assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()->{
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(13,200,3,1,'CNY',clock_timestamp(),'{}'::jsonb,'LITELLM_NATIVE')");
            jdbc.update("update enterprise_ai_model set active_price_revision=3 where id=200");return null;
        }));
        var cause=assertInstanceOf(java.sql.SQLException.class,failure.getMostSpecificCause());
        assertEquals("23503",cause.getSQLState());assertTrue(cause.getMessage().contains("enterprise_ai_model_active_native_mapping"),cause.getMessage());
        assertEquals(2L,jdbc.queryForObject("select active_price_revision from enterprise_ai_model where id=200",Long.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_price_revision where model_id=200 and revision=3",Integer.class));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_revision where model_id=200",Integer.class));
        assertEquals(0,sends.get());verify(api,never()).generate(any(),any());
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
        assertEquals("CLAIMED",jdbc.queryForObject("select state from enterprise_ai_native_delivery",String.class));
    }
    @Test void missingNativeAdapterCannotConsumeTheOriginalSendOpportunity(){
        nativeSources();readySubjects();var intent=prepare();var unavailable=new HistoricalGatewayCredentialFixture(store,leases,null,copies,resolver,ownership);
        assertCode("NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE",()->unavailable.execute(intent.id()));
        assertEquals(intent,service.get(intent.id()));assertEquals(0,sends.get());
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
        nativeSources();readySubjects();var intent=prepare();store.tx(()->{
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(13,200,3,1,'CNY',clock_timestamp(),'{}'::jsonb,'LITELLM_NATIVE')");
            jdbc.update("""
                insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency)
                select model_id,model_revision,3,?::uuid,'dw-model-200-r1-p3',cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency
                from enterprise_ai_native_model_revision where model_id=200 and model_revision=1 and price_revision=2
                """,uuid());
            jdbc.update("""
                insert into enterprise_ai_native_model_credential(model_id,model_revision,price_revision,provider_id,credential_version,credential_operation_id)
                select model_id,model_revision,3,provider_id,credential_version,credential_operation_id
                from enterprise_ai_native_model_credential where model_id=200 and model_revision=1 and price_revision=2
                """);
            jdbc.update("update enterprise_ai_model set active_price_revision=3 where id=200");return null;
        });
        assertEquals(3L,jdbc.queryForObject("select active_price_revision from enterprise_ai_model where id=200",Long.class));
        assertCode("NATIVE_KEY_BINDING_UNAVAILABLE",()->service.execute(intent.id()));assertEquals(intent,service.get(intent.id()));assertEquals(0,sends.get());
        verify(api,never()).generate(any(),any());
    }
    @Test void movementDuringNativeSendCannotActivateAndCleanupUsesOriginalFrozenBinding(){
        nativeSources();readySubjects();var intent=prepare();duringGenerate.set(()->jdbc.update("update sys_user set dept_id=101 where user_id=1"));
        assertEquals("ISSUE_UNKNOWN",service.execute(intent.id()).state());assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_delivery",Integer.class));
        assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding",String.class));
        service.revoke(intent.id());assertEquals("CONFIRMED",coordinator().reconcile(intent.id()).cleanupState());assertTrue(nativeKeys.isEmpty());assertEquals(1,sends.get());
    }
    @Test void movementBeforeClaimDoesNotConsumeOrExposeTemporaryMaterial(){
        nativeSources();readySubjects();var intent=prepare();service.execute(intent.id());jdbc.update("update sys_user set dept_id=101 where user_id=1");
        assertCode("NATIVE_KEY_BINDING_UNAVAILABLE",()->service.claim(intent.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,key)->fail()));
        assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery",String.class));
        service.revoke(intent.id());assertEquals("CONFIRMED",service.reconcile(intent.id()).cleanupState());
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
        var cleanup=new HistoricalGatewayCredentialFixture(store,leases,api,copies,null,ownership);
        assertEquals("CONFIRMED",cleanup.reconcile(intent.id()).cleanupState());assertEquals(1,sends.get());
    }
    @Test void replyLossAndAbsenceAcrossReconstructionNeverPermitAnotherGenerate() throws Exception {
        nativeSources();readySubjects();var intent=prepare();
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());sends.incrementAndGet();sent.set(call.getArgument(0));throw new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"synthetic response loss before observation");}).when(api).generate(any(),any());
        assertEquals("ISSUE_UNKNOWN",service.execute(intent.id()).state());service=coordinator();assertEquals("ISSUE_UNKNOWN",service.execute(intent.id()).state());
        Instant started=EnterpriseStore.instant(row(intent.id()).get("send_started_at"));long millis=Duration.between(Instant.now(),started.plusSeconds(31)).toMillis();if(millis>0)Thread.sleep(millis);
        assertEquals("ISSUE_UNKNOWN",service.reconcile(intent.id()).state());assertEquals("PENDING",service.get(intent.id()).cleanupState());
        service.execute(intent.id());assertEquals(1,sends.get());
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
        var changed=new HistoricalGatewayCredentialFixture(store,leases,api,copies,resolver,new GatewayCredentialOwnership(store,"native-fixture","https://other.invalid","e".repeat(64)));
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
    private HistoricalGatewayCredentialFixture coordinator(){return new HistoricalGatewayCredentialFixture(store,leases,api,copies,resolver,ownership);}
    @Test void webOriginalRequestLogUsesCommittedOwnerOutsidePgAndNeverInfersZeroOrBusinessSuccess() throws Exception {
        // This test dispatches an admission; unlike metadata-only tests it needs a task with limits frozen before its generation.
        binding=store.tx(()->{
            String task=uuid(),limitedBinding=uuid();
            jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER','1',?::uuid,?::uuid)",task,uuid(),uuid());
            new org.dromara.web.enterprise.execution.HistoricalTaskExecutionLimitFixture(store,"100","120","100").freezeConfigured(task);
            jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state,thread_id) values(?::uuid,1,?::uuid,?::uuid,200,1,1,'RUNNING','log-thread-fixture')",task,uuid(),uuid());
            jdbc.update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) values(?::uuid,?::uuid,1,200,1,'BUSINESS','PENDING')",limitedBinding,task);
            return limitedBinding;
        });
        lease=leases.issue(binding,uuid());
        nativeSources();readySubjects();var intent=prepare();service.execute(intent.id());
        var keyPair=java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        String publicKey=Base64.getEncoder().encodeToString(keyPair.getPublic().getEncoded()),logical=uuid();
        var owner=new GatewayRequestHoldStore.Owner(uuid(),intent.id(),logical,lease.taskId(),"1","1","1","1",binding,lease.id(),"1",
            lease.sessionRef(),lease.executionInstanceId(),null,"log-thread-fixture",service.get(intent.id()).fingerprint(),
            org.dromara.web.enterprise.execution.ExecutionProof.fingerprint(publicKey),publicKey,Instant.now().plusSeconds(60).toString());
        // Admission/runtime authority and TLS principal are explicit internal fixtures; storage, signature and send CAS are real.
        var identities=mock(GatewayServiceIdentity.class);var principal=mock(GatewayServiceIdentity.Principal.class);
        when(principal.id()).thenReturn("native-fixture");when(principal.gatewayId()).thenReturn("native-gateway-fixture");
        var authority=mock(GatewayRequestHoldStore.Authority.class);when(authority.currentCommit(any(),any(),any())).thenReturn(owner);
        var holds=new HistoricalGatewayRequestHoldFixture(store,JSON,identities,authority);
        var hold=holds.observe(principal,intent.id(),logical,owner.nativeThreadId(),"log-turn-fixture","d".repeat(64));
        var sessions=mock(EnterpriseSessions.class);String origin=uuid();
        when(sessions.requireAiAdmin()).thenReturn(ADMIN);when(sessions.aiOriginReference()).thenReturn(origin);
        when(sessions.requireAiOrigin(ADMIN.userId(),ADMIN.authVersion(),origin)).thenReturn(ADMIN);
        var beans=new org.springframework.beans.factory.support.StaticListableBeanFactory();beans.addBean("runtime",(HistoricalNativeCredentialRuntimeFixture)()->service);
        var reads=new NativeTaskRequestLogReadService(store,sessions,beans.getBeanProvider(NativeCredentialRuntime.class));
        clearInvocations(api,copies);
        assertEquals("NOT_QUERIED",reads.read(ADMIN,hold.id()).nativeObservation().state());
        verifyNoInteractions(api,copies);assertCode("NOT_FOUND",()->reads.read(ADMIN,logical));
        var signature=java.security.Signature.getInstance("Ed25519");signature.initSign(keyPair.getPrivate());signature.update(GatewayRequestHoldStore.confirmationPayload(hold));
        holds.confirm(principal,hold.id(),Base64.getEncoder().encodeToString(signature.sign()));assertTrue(holds.claim(principal,hold.id()).maySend());
        var claimed=holds.finish(principal,hold.id(),false);
        long keyVersion=service.get(intent.id()).version();int history=jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold_event",Integer.class);
        String deployment=jdbc.queryForObject("select deployment_id from enterprise_ai_native_model_revision",String.class);
        var log=new NativeV1AdminAdapter.SpendLog("native-request-fixture",logical,owner.nativeKeyFingerprint(),deployment,sent.get().route(),
            new BigDecimal("0.000031234567890123"),"UNVERIFIED",Instant.now(),Instant.now(),"success",Instant.now(),1234L);
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            assertEquals(sent.get(),call.getArgument(0));assertEquals(EnterpriseStore.instant(row(intent.id()).get("native_expires_at")),call.getArgument(1));
            assertEquals(owner.nativeKeyFingerprint(),call.getArgument(2));assertEquals(deployment,call.getArgument(3));assertEquals(logical,call.getArgument(4));return Optional.of(log);
        }).when(api).observeExecutionSpendByPolicyCallId(any(),any(),any(),any(),any());
        var present=reads.read(ADMIN,hold.id());assertEquals("PRESENT",present.nativeObservation().state());
        assertEquals("0.000031234567890123",present.nativeObservation().rawAmount());assertEquals("UNVERIFIED",present.nativeObservation().currencyEvidence());
        assertEquals("OBSERVED",present.nativeObservation().duration().state());assertEquals("1234",present.nativeObservation().duration().milliseconds());
        assertEquals("LITELLM_SPEND_LOGS_V2_REQUEST_DURATION_MS",present.nativeObservation().duration().source());assertNull(present.nativeObservation().duration().reasonCode());
        assertEquals("UNKNOWN",present.nativeObservation().timeToFirstToken().state());assertNull(present.nativeObservation().timeToFirstToken().milliseconds());
        assertEquals("STREAMING_MODE_NOT_VERIFIED",present.nativeObservation().timeToFirstToken().reasonCode());
        assertEquals("NOT_INTEGRATED",present.businessResultState());assertEquals(Long.toString(claimed.version()),present.requestVersion());
        String payload=MAPPER.writeValueAsString(present);
        for(String value:List.of(owner.nativeKeyFingerprint(),publicKey,hold.nonce(),hold.ownerHash(),hold.requestDigest(),"fingerprint","proxy_server_request","metadata","adminOrigin","certificate","CNY"))assertFalse(payload.contains(value),value);
        assertEquals(keyVersion,service.get(intent.id()).version());assertEquals(history,jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold_event",Integer.class));
        verify(api,never()).generate(any(),any());verify(api,never()).delete(any(),any());verifyNoInteractions(copies);
        doReturn(Optional.empty()).when(api).observeExecutionSpendByPolicyCallId(any(),any(),any(),any(),any());
        var missing=reads.read(ADMIN,hold.id());assertEquals("MISSING",missing.nativeObservation().state());assertNull(missing.nativeObservation().rawAmount());
        assertEquals("UNKNOWN",missing.nativeObservation().duration().state());assertNull(missing.nativeObservation().duration().milliseconds());
        assertEquals("NATIVE_LOG_NOT_PRESENT",missing.nativeObservation().timeToFirstToken().reasonCode());
        assertTrue(missing.reasonCodes().contains("ABSENCE_IS_NOT_NONEXECUTION_OR_ZERO_COST_PROOF"));
        doThrow(new IllegalStateException("sk-sensitive-source-fixture")).when(api).observeExecutionSpendByPolicyCallId(any(),any(),any(),any(),any());
        var unknown=reads.read(ADMIN,hold.id());assertEquals("UNKNOWN",unknown.nativeObservation().state());assertNull(unknown.nativeObservation().nativeRequestId());
        assertNull(unknown.nativeObservation().duration().milliseconds());assertNull(unknown.nativeObservation().timeToFirstToken().milliseconds());
        assertFalse(MAPPER.writeValueAsString(unknown).contains("sk-sensitive"));
        var drift=new NativeV1AdminAdapter.SpendLog(log.requestId(),uuid(),log.keyFingerprint(),log.deploymentId(),log.route(),log.rawSpend(),"UNVERIFIED",log.startedAt(),log.endedAt(),"success",log.observedAt(),log.requestDurationMs());
        doReturn(Optional.of(drift)).when(api).observeExecutionSpendByPolicyCallId(any(),any(),any(),any(),any());assertEquals("UNKNOWN",reads.read(ADMIN,hold.id()).nativeObservation().state());
        var oddStatus=new NativeV1AdminAdapter.SpendLog(log.requestId(),logical,log.keyFingerprint(),log.deploymentId(),log.route(),log.rawSpend(),"UNVERIFIED",log.startedAt(),log.endedAt(),"sk-sensitive-status-fixture",log.observedAt(),null);
        doReturn(Optional.of(oddStatus)).when(api).observeExecutionSpendByPolicyCallId(any(),any(),any(),any(),any());
        var status=reads.read(ADMIN,hold.id());assertEquals("UNKNOWN",status.nativeObservation().duration().state());assertEquals("NATIVE_DURATION_UNAVAILABLE_OR_INVALID",status.nativeObservation().duration().reasonCode());assertEquals(log.rawSpend().toPlainString(),status.nativeObservation().rawAmount());assertEquals("UNRECOGNIZED",status.nativeObservation().nativeStatus());assertFalse(MAPPER.writeValueAsString(status).contains("sk-sensitive"));
        var other=new HistoricalGatewayCredentialFixture(store,leases,api,copies,resolver,new GatewayCredentialOwnership(store,"native-fixture","https://other.fixture.invalid","e".repeat(64)));
        var wrongBeans=new org.springframework.beans.factory.support.StaticListableBeanFactory();wrongBeans.addBean("runtime",(HistoricalNativeCredentialRuntimeFixture)()->other);
        clearInvocations(api);assertEquals("UNKNOWN",new NativeTaskRequestLogReadService(store,sessions,wrongBeans.getBeanProvider(NativeCredentialRuntime.class)).read(ADMIN,hold.id()).nativeObservation().state());verifyNoInteractions(api);
        doAnswer(call->{holds.finish(principal,hold.id(),true);return Optional.of(log);}).when(api).observeExecutionSpendByPolicyCallId(any(),any(),any(),any(),any());
        assertCode("VERSION_CONFLICT",()->reads.read(ADMIN,hold.id()));
        doAnswer(call->{service.revoke(intent.id());return Optional.of(log);}).when(api).observeExecutionSpendByPolicyCallId(any(),any(),any(),any(),any());
        assertCode("VERSION_CONFLICT",()->reads.read(ADMIN,hold.id()));
        doReturn(Optional.of(log)).when(api).observeExecutionSpendByPolicyCallId(any(),any(),any(),any(),any());
        assertEquals("PRESENT",reads.read(ADMIN,hold.id()).nativeObservation().state());
        doAnswer(call->{when(sessions.requireAiOrigin(ADMIN.userId(),ADMIN.authVersion(),origin)).thenThrow(new EnterpriseException("FORBIDDEN",403,"fixture lost"));return Optional.of(log);})
            .when(api).observeExecutionSpendByPolicyCallId(any(),any(),any(),any(),any());
        assertCode("FORBIDDEN",()->reads.read(ADMIN,hold.id()));
        for(var actor:List.of(new EnterpriseActor(1,"employee",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),new EnterpriseActor(2,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP)))
            assertCode(EnterpriseActor.DESKTOP.equals(actor.audience())?"WEB_SESSION_REQUIRED":"FORBIDDEN",()->reads.read(actor,hold.id()));
        assertEquals(1,sends.get());
    }
    @Test void webTaskKeyDiagnosticsAreReadOnlyRedactedAndRecheckNativeOwnerVersionAndSession() {
        nativeSources();readySubjects();var intent=prepare();service.execute(intent.id());
        var sessions=mock(EnterpriseSessions.class);String origin=uuid();
        when(sessions.requireAiAdmin()).thenReturn(ADMIN);when(sessions.aiOriginReference()).thenReturn(origin);
        when(sessions.requireAiOrigin(ADMIN.userId(),ADMIN.authVersion(),origin)).thenReturn(ADMIN);
        var beans=new org.springframework.beans.factory.support.StaticListableBeanFactory();
        beans.addBean("runtime",(HistoricalNativeCredentialRuntimeFixture)()->service);beans.addBean("bindings",resolver);
        var policy=new ModelGrantPolicy(store,JSON,List.of());
        var reads=new NativeTaskKeyDiagnosticService(store,sessions,beans.getBeanProvider(NativeCredentialRuntime.class),beans.getBeanProvider(NativeKeyBindingResolver.class),policy);
        var page=reads.list(ADMIN,lease.taskId(),null,1,20);
        assertEquals(1L,page.total());assertEquals(intent.id(),page.items().getFirst().businessCredentialId());
        assertEquals("ACTIVE",page.items().getFirst().state());assertNull(page.items().getFirst().businessRevokedAt());
        assertTrue(reads.list(ADMIN,lease.taskId(),"2",1,20).items().isEmpty());
        assertTrue(reads.list(ADMIN,lease.taskId(),null,2,20).items().isEmpty());
        assertCode("VALIDATION_ERROR",()->reads.list(ADMIN,lease.taskId(),"0",1,20));
        assertCode("NOT_FOUND",()->reads.list(ADMIN,uuid(),null,1,20));
        clearInvocations(api,copies);
        var view=reads.read(ADMIN,lease.taskId(),intent.id());
        assertEquals("MATCHED",view.nativeObservation().identityState());assertEquals("PRESENT",view.nativeObservation().visibility());
        assertEquals("1",view.businessUserId());assertEquals(NativeTaskKeyDiagnosticService.Subjects.from(sent.get().binding()),view.issuedSubjects());
        assertEquals(sent.get().endpoints(),view.issuedModel().allowedEndpoints());
        assertEquals("NOT_CHECKED",view.currentAuthorizationState());assertNotNull(view.nativeObservation().observedAt());
        String json=MAPPER.writeValueAsString(view);
        for(String forbidden:List.of(service.get(intent.id()).fingerprint(),intent.deliveryId(),"fingerprint","token","metadata","admin_origin","adminOrigin","certificate","ciphertext"))
            assertFalse(json.contains(forbidden),forbidden);
        assertCode("NOT_FOUND",()->reads.read(ADMIN,uuid(),intent.id()));
        assertCode("NOT_FOUND",()->reads.read(ADMIN,lease.taskId(),uuid()));
        var localVersion=service.get(intent.id()).version();
        doThrow(new IllegalStateException("sk-sensitive-native-error-fixture")).when(api).lookup(any());
        var unknown=reads.read(ADMIN,lease.taskId(),intent.id());
        assertEquals("UNKNOWN",unknown.nativeObservation().visibility());assertNull(unknown.nativeObservation().expiresAt());
        assertFalse(MAPPER.writeValueAsString(unknown).contains("sk-sensitive"));
        doReturn(Optional.empty()).when(api).lookup(any());
        var missing=reads.read(ADMIN,lease.taskId(),intent.id());
        assertEquals("MISSING",missing.nativeObservation().visibility());
        assertTrue(missing.reasonCodes().contains("ABSENCE_IS_NOT_NONEXECUTION_PROOF"));
        assertEquals("ACTIVE",missing.credential().state());assertEquals(localVersion,service.get(intent.id()).version());
        verify(api,never()).generate(any(),any());verify(api,never()).delete(any(),any());verifyNoInteractions(copies);
        doAnswer(call->{service.revoke(intent.id());return Optional.ofNullable(nativeKeys.get(sent.get().alias()));}).when(api).lookup(any());
        assertCode("VERSION_CONFLICT",()->reads.read(ADMIN,lease.taskId(),intent.id()));
        doAnswer(call->Optional.ofNullable(nativeKeys.get(sent.get().alias()))).when(api).lookup(any());
        var revoked=reads.read(ADMIN,lease.taskId(),intent.id());
        assertEquals("REVOKED",revoked.credential().state());assertNotNull(revoked.credential().businessRevokedAt());
        assertEquals("PENDING",revoked.credential().nativeCleanupState());
        assertEquals("PRESENT",revoked.nativeObservation().visibility());
        service.reconcile(intent.id());
        var cleaned=reads.read(ADMIN,lease.taskId(),intent.id());
        assertEquals("CONFIRMED",cleaned.credential().nativeCleanupState());assertEquals("MISSING",cleaned.nativeObservation().visibility());
        assertEquals(revoked.credential().businessRevokedAt(),cleaned.credential().businessRevokedAt());
        var wrongOwner=new GatewayCredentialOwnership(store,"native-fixture","https://different.fixture.invalid","e".repeat(64));
        var other=new HistoricalGatewayCredentialFixture(store,leases,api,copies,resolver,wrongOwner);
        var wrongBeans=new org.springframework.beans.factory.support.StaticListableBeanFactory();wrongBeans.addBean("runtime",(HistoricalNativeCredentialRuntimeFixture)()->other);
        var wrongRuntimeReads=new NativeTaskKeyDiagnosticService(store,sessions,wrongBeans.getBeanProvider(NativeCredentialRuntime.class),beans.getBeanProvider(NativeKeyBindingResolver.class),policy);
        clearInvocations(api);
        assertEquals("UNKNOWN",wrongRuntimeReads.read(ADMIN,lease.taskId(),intent.id()).nativeObservation().visibility());
        verifyNoInteractions(api);
        doAnswer(call->{when(sessions.requireAiOrigin(ADMIN.userId(),ADMIN.authVersion(),origin))
            .thenThrow(new EnterpriseException("FORBIDDEN",403,"lost fixture"));return Optional.empty();}).when(api).lookup(any());
        assertCode("FORBIDDEN",()->reads.read(ADMIN,lease.taskId(),intent.id()));
        for(var actor:List.of(new EnterpriseActor(1,"employee",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),
            new EnterpriseActor(2,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP)))
            assertCode(actor.audience().equals(EnterpriseActor.DESKTOP)?"WEB_SESSION_REQUIRED":"FORBIDDEN",()->reads.list(actor,lease.taskId(),null,1,20));
        assertEquals(1,sends.get());assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
    }
    @Test void webTaskKeyCurrentMappingAndD01RemainSeparateFromHistoricalNativeKeyAndExecutionAuthority() throws Exception {
        nativeSources("{\"missingFields\":[]}");readySubjects();var intent=prepare();service.execute(intent.id());
        store.setOrganizationListeners(List.of(new org.dromara.web.enterprise.model.AiControlService(jdbc)));
        var sessions=mock(EnterpriseSessions.class);String origin=uuid();
        when(sessions.requireAiAdmin()).thenReturn(ADMIN);when(sessions.aiOriginReference()).thenReturn(origin);
        when(sessions.requireAiOrigin(ADMIN.userId(),ADMIN.authVersion(),origin)).thenReturn(ADMIN);
        var beans=new org.springframework.beans.factory.support.StaticListableBeanFactory();
        beans.addBean("runtime",(HistoricalNativeCredentialRuntimeFixture)()->service);beans.addBean("bindings",resolver);
        // Isolated current-policy input only; no fabricated production qualification is installed.
        var qualified=new AtomicReference<List<String>>(List.of());
        AiModelQualification fixture=target->{assertTrue(TransactionSynchronizationManager.isActualTransactionActive());return qualified.get();};
        var policy=new ModelGrantPolicy(store,JSON,List.of(fixture));
        var reads=new NativeTaskKeyDiagnosticService(store,sessions,beans.getBeanProvider(NativeCredentialRuntime.class),beans.getBeanProvider(NativeKeyBindingResolver.class),policy);
        store.tx(()->{store.lockInstance();
            jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=30");
            jdbc.update("update enterprise_ai_model set enabled=true where id=200");
            jdbc.update("insert into enterprise_ai_model_grant(subject_type,subject_id,allow_mode,version) values('ENTERPRISE',1,'EXPLICIT',1)");
            jdbc.update("insert into enterprise_ai_model_grant_item(subject_type,subject_id,model_id,permission) values('ENTERPRISE',1,200,'ALLOW')");return null;});
        clearInvocations(api,copies);long version=service.get(intent.id()).version();
        int events=jdbc.queryForObject("select count(*) from enterprise_ai_native_credential_event",Integer.class);
        var matching=reads.read(ADMIN,lease.taskId(),intent.id());
        assertEquals("MATCHED",matching.currentSubjects().state());assertEquals(matching.issuedSubjects(),matching.currentSubjects().subjects());
        assertEquals("ALLOWED",matching.currentModelAuthorization().state());assertEquals("CURRENT_D01_POLICY",matching.currentModelAuthorization().source());
        assertEquals("MATCHED",matching.currentModelMapping().state());assertEquals("NOT_CHECKED",matching.currentAuthorizationState());
        // Real production qualification has no real activation receipt in this fixture and must deny, never inherit fixture allow.
        var strict=new ModelGrantPolicy(store,JSON,List.of(new NativeModelQualificationService(store,JSON,List.of())));
        var strictReads=new NativeTaskKeyDiagnosticService(store,sessions,beans.getBeanProvider(NativeCredentialRuntime.class),beans.getBeanProvider(NativeKeyBindingResolver.class),strict);
        assertTrue(strictReads.read(ADMIN,lease.taskId(),intent.id()).currentModelAuthorization().reasons().stream()
            .anyMatch(reason->"NATIVE_QUALIFICATION_ACTIVATION_RECEIPT_UNAVAILABLE".equals(reason.code())));
        // A move committed during native I/O is reflected by the final locked read, without relabelling the old Key.
        doAnswer(call->{store.tx(()->{store.lockInstance();jdbc.update("update sys_user set dept_id=101 where user_id=1");store.bumpOrgVersion();return null;});
            return Optional.ofNullable(nativeKeys.get(sent.get().alias()));}).when(api).lookup(any());
        var moved=reads.read(ADMIN,lease.taskId(),intent.id());
        assertEquals("MISMATCH",moved.currentSubjects().state());assertEquals(2,moved.currentSubjects().subjects().ancestorTags().size());
        assertEquals(3,moved.issuedSubjects().ancestorTags().size());assertEquals("MATCHED",moved.nativeObservation().identityState());
        assertTrue(moved.currentSubjects().reasonCodes().contains("CURRENT_SUBJECT_PATH_CHANGED"));
        assertEquals("ALLOWED",moved.currentModelAuthorization().state());assertEquals("NOT_CHECKED",moved.currentAuthorizationState());
        doAnswer(call->Optional.ofNullable(nativeKeys.get(sent.get().alias()))).when(api).lookup(any());
        jdbc.update("delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE'");
        assertEquals("DENIED",reads.read(ADMIN,lease.taskId(),intent.id()).currentModelAuthorization().state());
        qualified.set(null);var unqualified=reads.read(ADMIN,lease.taskId(),intent.id());
        assertEquals("DENIED",unqualified.currentModelAuthorization().state());assertNotNull(unqualified.currentModelAuthorization().policyEpoch());
        assertTrue(unqualified.currentModelAuthorization().reasons().stream().anyMatch(reason->"QUALIFICATION_UNAVAILABLE".equals(reason.code())));
        // Qualification failure is a known denial; an unreadable policy snapshot remains independently unknown.
        var unavailablePolicy=spy(policy);doThrow(new IllegalStateException("explicit current policy source unavailable")).when(unavailablePolicy).snapshot();
        var unavailableReads=new NativeTaskKeyDiagnosticService(store,sessions,beans.getBeanProvider(NativeCredentialRuntime.class),beans.getBeanProvider(NativeKeyBindingResolver.class),unavailablePolicy);
        var unavailable=unavailableReads.read(ADMIN,lease.taskId(),intent.id());
        assertEquals("UNKNOWN",unavailable.currentModelAuthorization().state());assertNull(unavailable.currentModelAuthorization().policyEpoch());
        assertEquals("MISMATCH",unavailable.currentSubjects().state());qualified.set(List.of());
        jdbc.update("update sys_user set credential_kind='RESET' where user_id=1");
        var missing=reads.read(ADMIN,lease.taskId(),intent.id());assertEquals("UNKNOWN",missing.currentSubjects().state());assertNull(missing.currentSubjects().subjects());
        jdbc.update("update sys_user set credential_kind=null where user_id=1");
        var noBindings=new org.springframework.beans.factory.support.StaticListableBeanFactory();
        assertEquals("UNKNOWN",new NativeTaskKeyDiagnosticService(store,sessions,beans.getBeanProvider(NativeCredentialRuntime.class),noBindings.getBeanProvider(NativeKeyBindingResolver.class),policy)
            .read(ADMIN,lease.taskId(),intent.id()).currentSubjects().state());
        store.tx(()->{store.lockInstance();
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(13,200,3,1,'CNY',clock_timestamp(),'{\"missingFields\":[]}'::jsonb,'LITELLM_NATIVE')");
            jdbc.update("""
                insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency)
                select model_id,model_revision,3,?::uuid,'dw-model-200-r1-p3',cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency
                from enterprise_ai_native_model_revision where model_id=200 and price_revision=2
                """,uuid());
            jdbc.update("insert into enterprise_ai_native_model_credential(model_id,model_revision,price_revision,provider_id,credential_version,credential_operation_id) select model_id,model_revision,3,provider_id,credential_version,credential_operation_id from enterprise_ai_native_model_credential where model_id=200 and price_revision=2");
            jdbc.update("update enterprise_ai_model set active_price_revision=3 where id=200");return null;});
        var switched=reads.read(ADMIN,lease.taskId(),intent.id());assertEquals("CHANGED",switched.currentModelMapping().state());
        assertEquals("3",switched.currentModelMapping().priceRevision());assertEquals("2",switched.issuedModel().priceRevision());
        assertEquals("MATCHED",switched.nativeObservation().identityState());
        String payload=MAPPER.writeValueAsString(switched);
        assertTrue(payload.contains("\"organizationVersion\":\""));
        assertFalse(payload.contains(service.get(intent.id()).fingerprint()));
        assertEquals(version,service.get(intent.id()).version());assertEquals(events,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential_event",Integer.class));
        verify(api,never()).generate(any(),any());verify(api,never()).delete(any(),any());verifyNoInteractions(copies);assertEquals(1,sends.get());
    }
    @Test
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.permission-employee-cleanup",matches="true")
    void employeeDenyRevokesWarmClaimedAndPendingNativeKeysWithoutBlockingTheSharedTeam() throws Exception {
        nativeSources("{\"missingFields\":[]}");readySubjects();var permissions=permissionService(true);
        var repository=new NativeModelPermissionRepository(store,JSON);permissions.calculatePending().orElseThrow();
        String route="dw-model-200-r1-p2",other="dw-model-201-r1-p1";var nativeBinding=resolver.resolve(1);
        try(var nativeFixture=new NativePermissionSyncCacheFixture(List.of(route,other))){
            nativeFixture.seedOrganization(nativeBinding.organizationId());
            for(var team:jdbc.queryForList("select team_id,organization_id from enterprise_ai_native_subject where subject_type='DEPARTMENT'"))
                nativeFixture.seedTeam(team.get("team_id").toString(),team.get("organization_id").toString(),List.of(route));
            nativeFixture.seedUser(nativeBinding);
            var observedMaterials=new LinkedHashMap<String,char[]>();api=spy(nativeFixture.adapter());
            doAnswer(call->{
                KeySpecification spec=call.getArgument(0);LiteLlmAdminAdapter.KeyConsumer consumer=call.getArgument(1);
                nativeFixture.adapter().generate(spec,(key,material)->{
                    observedMaterials.put(spec.credentialId(),nativeFixture.retain(key,material));consumer.accept(key,material);
                });return null;
            }).when(api).generate(any(),any());
            ownership=new GatewayCredentialOwnership(store,"native-fixture",nativeFixture.origin().toString(),nativeFixture.certificateFingerprint());
            var ingress=new NativePermissionIngressFixture(store,JSON,permissionIngressRoot,ADMIN);
            ingress.useNativeAuthentication(nativeFixture.adapter(),nativeFixture.processId());
            var gate=new org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService(store,JSON,ingress.channels,ingress.ingress);
            resolver=new NativeKeyBindingResolver(store,subjects,gate);service=coordinator();
            var sync=new NativeModelPermissionSyncService(new NativeModelPermissionSyncRepository(store,JSON),api);
            for(int i=0;i<3;i++){sync.tick();gate.tick();}
            var claimed=prepare();assertEquals("ACTIVE",service.execute(claimed.id()).state());
            service.claim(claimed.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,material)->assertTrue(material.length>0));
            gate.tick();var pending=prepare();assertEquals("ACTIVE",service.execute(pending.id()).state());
            assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,pending.deliveryId()));
            var unaffected=nativeFixture.key(nativeBinding.organizationId(),nativeBinding.teamId(),route);
            for(int i=0;i<2;i++){
                nativeFixture.request(observedMaterials.get(claimed.id()),route,true);
                nativeFixture.request(observedMaterials.get(pending.id()),route,true);nativeFixture.request(unaffected,route,true);
            }
            nativeFixture.request(observedMaterials.get(claimed.id()),other,false);
            var policy=new ModelGrantPolicy(store,JSON,List.of(target->List.of()));var control=new AiControlService(jdbc);
            var dependencies=new org.dromara.web.enterprise.model.ModelControlImpactSource(store,JSON,policy);
            var digest=new CommandDigest(MAPPER,"employee-native","employee-native:"+Base64.getEncoder().encodeToString(new byte[32]));
            var grants=new org.dromara.web.enterprise.model.ModelGrantService(store,JSON,policy,
                new AiImpactService(store,JSON,digest,List.of(dependencies)),control,dependencies);
            saveEmployeeGrant(grants,List.of("200"));var denied=permissions.calculatePending().orElseThrow();
            assertTrue(repository.desired(new org.dromara.web.enterprise.model.AiGrantContracts.Subject(
                org.dromara.web.enterprise.model.AiGrantContracts.SubjectType.USER,"1")).orElseThrow().scope().models().isEmpty());
            assertEquals(List.of(route),repository.desired(new org.dromara.web.enterprise.model.AiGrantContracts.Subject(
                org.dromara.web.enterprise.model.AiGrantContracts.SubjectType.DEPARTMENT,"102")).orElseThrow().scope().routes());
            for(var key:List.of(claimed,pending))assertEquals("REVOKED",service.get(key.id()).state());
            assertEquals("INVALIDATED",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,pending.deliveryId()));
            assertThrows(EnterpriseException.class,()->service.claim(pending.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,material)->fail("Revoked delivery must not publish material")));
            assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",this::prepare);
            var beans=new DefaultListableBeanFactory();beans.registerSingleton("runtime",(HistoricalNativeCredentialRuntimeFixture)()->service);
            try(var cleanup=new NativeCredentialCleanupWorker(new NativeCredentialCleanupStore(store),beans.getBeanProvider(NativeCredentialRuntime.class))){cleanup.tick();cleanup.tick();}
            assertEquals(2,new NativeModelPermissionRevocations(store).status(denied.id()).originalCleanupConfirmed());
            for(var key:List.of(claimed,pending)){
                assertEquals("CONFIRMED",service.get(key.id()).cleanupState());nativeFixture.request(observedMaterials.get(key.id()),route,false);
            }
            nativeFixture.request(unaffected,route,true);
            saveEmployeeGrant(grants,List.of());permissions.calculatePending().orElseThrow();
            for(int i=0;i<3;i++){sync.tick();gate.tick();}
            // Restoration requires a new credential. Original deletion and delivery consumption remain irreversible.
            for(var key:List.of(claimed,pending)){
                assertEquals("REVOKED",service.execute(key.id()).state());nativeFixture.request(observedMaterials.get(key.id()),route,false);
            }
            var replacement=prepare();assertEquals("ACTIVE",service.execute(replacement.id()).state());
            service.claim(replacement.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,material)->assertTrue(material.length>0));
            nativeFixture.request(observedMaterials.get(replacement.id()),route,true);nativeFixture.request(unaffected,route,true);
            assertEquals(0,nativeFixture.writes(),"Employee-only deny/restore must not block the shared department Team");
            verify(api,times(3)).generate(any(),any());service.revoke(replacement.id());
            assertEquals("CONFIRMED",service.reconcile(replacement.id()).cleanupState());nativeFixture.assertNoNativeSpend();
            var artifacts=Path.of("target/native-permission-employee-cleanup");java.nio.file.Files.createDirectories(artifacts);
            java.nio.file.Files.writeString(artifacts.resolve("business.json"),JSON.write(Map.of("authority","PRODUCTION_PERMISSION_CALCULATION_AUTHENTICATION_GATE_AND_CLEANUP_WORKER",
                "collectorMetadata","EXPLICIT_SYNTHETIC_SIGNED_FIXTURE","nativeAuthenticationAndKeyApi","ACTUAL_HTTPS_PINNED_SINGLE_WORKER",
                "credentials",jdbc.queryForList("select id::text,state,cleanup_state from enterprise_ai_native_credential"),
                "revocations",jdbc.queryForList("select credential_id::text,batch_id::text,reason from enterprise_ai_native_permission_key_revocation"),
                "authenticationStates",jdbc.queryForList("select sequence,state from enterprise_ai_native_permission_authentication order by sequence"))));
        }
    }
    private void saveEmployeeGrant(org.dromara.web.enterprise.model.ModelGrantService grants,List<String> denied){
        var before=grants.get(ADMIN,"USER","1");
        var preview=grants.preview(ADMIN,new org.dromara.web.enterprise.model.AiGrantContracts.GrantPreviewRequest(
            org.dromara.web.enterprise.model.AiGrantContracts.SubjectType.USER,"1",before.version(),
            org.dromara.web.enterprise.model.AiGrantContracts.AllowMode.INHERIT,List.of(),denied));
        grants.save(ADMIN,"USER","1",new org.dromara.web.enterprise.model.AiGrantContracts.SaveGrant(uuid(),"员工额外限制原生清理联验",before.version(),preview.previewId(),
            org.dromara.web.enterprise.model.AiGrantContracts.AllowMode.INHERIT,List.of(),denied));
    }
    @Test void permissionCalculationRevokesAllUnsentIntentsAndCannotReviveThemAfterRestore(){
        nativeSources("{\"missingFields\":[]}");readySubjects();var a=prepare();var b=prepare();
        var permissions=permissionService(false);var batch=permissions.calculatePending().orElseThrow();
        var status=new NativeModelPermissionRevocations(store).status(batch.id());assertEquals(2,status.targets());assertEquals(2,status.originalCleanupConfirmed());
        for(var id:List.of(a.id(),b.id())){assertEquals("REVOKED",service.get(id).state());assertEquals("CONFIRMED",service.get(id).cleanupState());service.execute(id);}
        assertEquals(0,sends.get());assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_delivery",Integer.class));
        changePermission(true);permissions.calculatePending().orElseThrow();assertEquals("REVOKED",service.get(a.id()).state());assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_key_revocation",Integer.class));
    }
    @Test void permissionCalculationInvalidatesPendingDeliveryAndCleanupUsesOriginalKey(){
        nativeSources("{\"missingFields\":[]}");readySubjects();var key=prepare();service.execute(key.id());
        assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery",String.class));
        var permissions=permissionService(false);var batch=permissions.calculatePending().orElseThrow();
        assertEquals("REVOKED",service.get(key.id()).state());assertEquals("INVALIDATED",jdbc.queryForObject("select state from enterprise_ai_native_delivery",String.class));
        assertEquals(1,new NativeModelPermissionRevocations(store).status(batch.id()).originalCleanupPending());
        AtomicInteger recipients=new AtomicInteger();assertThrows(EnterpriseException.class,()->service.claim(key.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,material)->recipients.incrementAndGet()));
        assertEquals(0,recipients.get());
        var cleanup=new NativeCredentialCleanupStore(store);var work=cleanup.claim().orElseThrow();
        assertEquals(key.id(),work.credentialId());try{assertEquals("CONFIRMED",coordinator().reconcile(work.credentialId()).cleanupState());}finally{cleanup.release(work);}
        assertEquals(1,new NativeModelPermissionRevocations(store).status(batch.id()).originalCleanupConfirmed());assertTrue(nativeKeys.isEmpty());assertEquals(1,sends.get());
    }
    @Test void permissionQualificationExpiryWithoutAnEventRevokesTheOriginalKeyAndRecoveryNeverRevivesIt(){
        nativeSources("{\"missingFields\":[]}");readySubjects();permissionService(true);
        var deadline=new AtomicReference<>(Instant.now().plusSeconds(3600));
        var policy=new ModelGrantPolicy(store,JSON,List.of(target->Instant.now().isBefore(deadline.get())?List.of():List.of("QUALIFICATION_UNAVAILABLE")));
        var repository=new NativeModelPermissionRepository(store,JSON);var permissions=new NativeModelPermissionService(store,policy,repository);
        var original=permissions.calculatePending().orElseThrow();var key=prepare();service.execute(key.id());
        assertEquals("ACTIVE",service.get(key.id()).state());long events=jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox",Long.class);
        deadline.set(Instant.EPOCH);var expired=permissions.calculatePending().orElseThrow();assertEquals(original.source(),expired.source());
        assertEquals("REVOKED",service.get(key.id()).state());assertEquals("INVALIDATED",jdbc.queryForObject("select state from enterprise_ai_native_delivery",String.class));
        assertEquals(1,new NativeModelPermissionRevocations(store).status(expired.id()).originalCleanupPending());
        assertEquals("CONFIRMED",coordinator().reconcile(key.id()).cleanupState());assertTrue(nativeKeys.isEmpty());
        deadline.set(Instant.now().plusSeconds(3600));
        new NativeModelPermissionService(store,policy,new NativeModelPermissionRepository(store,JSON)).calculatePending().orElseThrow();
        service.execute(key.id());assertEquals("REVOKED",service.get(key.id()).state());assertEquals(1,sends.get());
        assertEquals(events,jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox",Long.class));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_key_revocation",Integer.class));
    }
    @Test void permissionQualificationLossRollsBackWithRevocationFailureThenResumesWithoutAnotherEvent(){
        nativeSources("{\"missingFields\":[]}");readySubjects();permissionService(true);
        var valid=new AtomicBoolean(true);var policy=new ModelGrantPolicy(store,JSON,List.of(target->valid.get()?List.of():List.of("QUALIFICATION_UNAVAILABLE")));
        var repository=new NativeModelPermissionRepository(store,JSON);var permissions=new NativeModelPermissionService(store,policy,repository);
        var before=permissions.calculatePending().orElseThrow();var key=prepare();service.execute(key.id());valid.set(false);
        jdbc.execute("create function fixture_eligibility_revoke_fail() returns trigger language plpgsql as $$ begin raise exception 'synthetic atomic revoke failure'; end $$");
        jdbc.execute("create trigger fixture_eligibility_revoke_fail before insert on enterprise_ai_native_permission_key_revocation for each row execute function fixture_eligibility_revoke_fail()");
        try{
            assertThrows(org.springframework.dao.DataAccessException.class,permissions::calculatePending);
            assertEquals(before.id(),repository.latest().orElseThrow().id());assertEquals("ACTIVE",service.get(key.id()).state());
            assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery",String.class));
            assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_batch",Integer.class));
        }finally{jdbc.execute("drop trigger fixture_eligibility_revoke_fail on enterprise_ai_native_permission_key_revocation");jdbc.execute("drop function fixture_eligibility_revoke_fail()");}
        var restarted=new NativeModelPermissionService(store,policy,new NativeModelPermissionRepository(store,JSON));
        var denied=restarted.calculatePending().orElseThrow();assertEquals(before.source(),denied.source());
        assertEquals("REVOKED",service.get(key.id()).state());assertEquals("CONFIRMED",coordinator().reconcile(key.id()).cleanupState());assertEquals(1,sends.get());
    }
    @Test void permissionCalculationRevokesClaimedKeyWithoutRequiringItsOldSessionForCleanup(){
        nativeSources("{\"missingFields\":[]}");readySubjects();var key=prepare();service.execute(key.id());
        service.claim(key.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,material)->assertTrue(material.length>0));
        var batch=permissionService(false).calculatePending().orElseThrow();
        assertEquals("REVOKED",service.get(key.id()).state());assertEquals("INVALIDATED",jdbc.queryForObject("select state from enterprise_ai_native_delivery",String.class));
        store.tx(()->{new GatewayServiceIdentity(store).revoke("native-fixture");return null;});
        assertEquals("CONFIRMED",coordinator().reconcile(key.id()).cleanupState());assertEquals(1,new NativeModelPermissionRevocations(store).status(batch.id()).originalCleanupConfirmed());assertEquals(1,sends.get());
    }
    @Test void permissionRevocationOfUnknownCreateNeverRegeneratesAndAbsenceRemainsPending(){
        nativeSources("{\"missingFields\":[]}");readySubjects();var key=prepare();
        doAnswer(call->{sends.incrementAndGet();sent.set(call.getArgument(0));throw new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"synthetic unknown create");}).when(api).generate(any(),any());
        assertEquals("ISSUE_UNKNOWN",service.execute(key.id()).state());var batch=permissionService(false).calculatePending().orElseThrow();
        assertEquals("REVOKED",service.get(key.id()).state());assertNull(service.get(key.id()).fingerprint());
        var restart=coordinator();restart.reconcile(key.id());restart.execute(key.id());
        assertEquals("PENDING",restart.get(key.id()).cleanupState());assertEquals(1,new NativeModelPermissionRevocations(store).status(batch.id()).originalCleanupPending());assertEquals(1,sends.get());
    }
    @Test void permissionRevocationDuringCreateRetainsOriginalLateNativeKeyForCleanup(){
        nativeSources("{\"missingFields\":[]}");readySubjects();var permissions=permissionService(true);var key=prepare();
        duringGenerate.set(()->{changePermission(false);permissions.calculatePending().orElseThrow();});
        assertEquals("REVOKED",service.execute(key.id()).state());assertFalse(nativeKeys.isEmpty());
        assertEquals("CONFIRMED",coordinator().reconcile(key.id()).cleanupState());assertTrue(nativeKeys.isEmpty());assertEquals(1,sends.get());
    }
    @Test void permissionRecalculationPreservesAnAllowedKeyAcrossUnrelatedEpochChanges(){
        nativeSources("{\"missingFields\":[]}");readySubjects();var key=prepare();service.execute(key.id());
        long version=service.get(key.id()).version();var permissions=permissionService(true);permissions.calculatePending().orElseThrow();
        assertEquals("ACTIVE",service.get(key.id()).state());assertEquals(version,service.get(key.id()).version());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_key_revocation",Integer.class));
        changePermission(true);permissions.calculatePending().orElseThrow();assertEquals(version,service.get(key.id()).version());assertEquals(1,sends.get());
    }
    @Test void permissionCalculationRevokesAnOldBudgetPathEvenWhenTheModelRemainsAllowed(){
        nativeSources("{\"missingFields\":[]}");readySubjects();var key=prepare();service.execute(key.id());var permissions=permissionService(true);permissions.calculatePending().orElseThrow();
        store.tx(()->{store.lockInstance();jdbc.update("update sys_user set dept_id=101 where user_id=1");store.bumpOrgVersion();return null;});
        var batch=permissions.calculatePending().orElseThrow();assertEquals("REVOKED",service.get(key.id()).state());
        assertEquals("BINDING_CHANGED",jdbc.queryForObject("select reason from enterprise_ai_native_permission_key_revocation",String.class));
        assertEquals(2,jdbc.queryForObject("select jsonb_array_length(expected_binding->'ancestorTags') from enterprise_ai_native_permission_key_revocation",Integer.class));
        assertEquals("CONFIRMED",coordinator().reconcile(key.id()).cleanupState());assertEquals(1,new NativeModelPermissionRevocations(store).status(batch.id()).originalCleanupConfirmed());
    }
    @Test void permissionRevocationFailureRollsBackDesiredBatchReceiptAndAllKeyChanges(){
        nativeSources("{\"missingFields\":[]}");readySubjects();var key=prepare();service.execute(key.id());var permissions=permissionService(false);
        jdbc.execute("create function fixture_permission_revoke_fail() returns trigger language plpgsql as $$ begin raise exception 'synthetic key revoke failure'; end $$");
        jdbc.execute("create trigger fixture_permission_revoke_fail before insert on enterprise_ai_native_permission_key_revocation for each row execute function fixture_permission_revoke_fail()");
        try{
            assertThrows(org.springframework.dao.DataAccessException.class,permissions::calculatePending);
            assertEquals("ACTIVE",service.get(key.id()).state());assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery",String.class));
            for(String table:List.of("enterprise_ai_native_permission_head","enterprise_ai_native_permission_batch","enterprise_ai_native_permission_calculation","enterprise_ai_native_permission_key_revocation"))assertEquals(0,jdbc.queryForObject("select count(*) from "+table,Integer.class));
        }finally{jdbc.execute("drop trigger fixture_permission_revoke_fail on enterprise_ai_native_permission_key_revocation");jdbc.execute("drop function fixture_permission_revoke_fail()");}
        permissions.calculatePending().orElseThrow();assertEquals("REVOKED",service.get(key.id()).state());assertEquals(1,sends.get());
    }
    @Test void permissionRevocationAuditCannotCommitWithoutActualBusinessRevocationOrBeRewritten(){
        nativeSources("{\"missingFields\":[]}");readySubjects();var allowed=prepare();var permissions=permissionService(true);var batch=permissions.calculatePending().orElseThrow();
        assertThrows(org.springframework.dao.DataAccessException.class,()->store.tx(()->{
            jdbc.update("insert into enterprise_ai_native_permission_key_revocation(credential_id,batch_id,delivery_id,credential_version,reason) values(?::uuid,?::uuid,?::uuid,1,'MODEL_NOT_PERMITTED')",allowed.id(),batch.id(),allowed.deliveryId());return null;}));
        changePermission(false);
        assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()->{
            store.lockInstance();String denied=uuid();
            jdbc.update("insert into enterprise_ai_native_permission_batch(id,control_version,policy_epoch,organization_version,digest,scope_count,eligible_routes) select ?::uuid,c.version,c.policy_epoch,c.organization_version,repeat('a',64),b.scope_count,'[]'::jsonb from enterprise_ai_control_state c cross join enterprise_ai_native_permission_batch b where c.instance_id=1 and b.id=?::uuid",denied,batch.id());
            jdbc.update("insert into enterprise_ai_native_permission_scope(batch_id,subject_type,subject_id,removed,models) select ?::uuid,subject_type,subject_id,removed,'[]'::jsonb from enterprise_ai_native_permission_scope where batch_id=?::uuid",denied,batch.id());
            jdbc.update("update enterprise_ai_native_permission_head set batch_id=?::uuid where instance_id=1",denied);
            jdbc.update("insert into enterprise_ai_native_permission_key_revocation(credential_id,batch_id,delivery_id,credential_version,reason) values(?::uuid,?::uuid,?::uuid,1,'MODEL_NOT_PERMITTED')",allowed.id(),denied,allowed.deliveryId());return null;
        }));
        assertEquals("ISSUING",service.get(allowed.id()).state());permissions.calculatePending().orElseThrow();
        for(String sql:List.of("delete from enterprise_ai_native_permission_key_revocation","update enterprise_ai_native_permission_key_revocation set reason='BINDING_CHANGED'"))assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.execute(sql));
        assertEquals("REVOKED",service.get(allowed.id()).state());
    }
    @Test void permissionSyncPlansCurrentMappingsAndWritesOnlyOnceOutsidePg(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();
        assertEquals(3,fixture.journal().plan(PERMISSION_CHANNEL));assertEquals(0,fixture.journal().plan(PERMISSION_CHANNEL));
        for(int i=0;i<3;i++)fixture.sync().tick();
        assertEquals(3,fixture.posts().get());
        for(long department:List.of(100L,101L,102L)){
            var status=fixture.journal().current(department).orElseThrow();assertEquals("ACKNOWLEDGED",status.writeState());assertEquals("MATCHED",status.readState());assertEquals("UNVERIFIED",status.fleetState());
        }
        fixture.sync().tick();assertEquals(3,fixture.posts().get());
    }
    @Test void permissionSyncUnchangedProjectionReadsCurrentNativeStateWithoutAnotherPost(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();for(int i=0;i<3;i++)fixture.sync().tick();
        changePermission(true);fixture.permissions().calculatePending().orElseThrow();for(int i=0;i<3;i++)fixture.sync().tick();
        assertEquals(3,fixture.posts().get());assertEquals("OBSERVED_ONLY",fixture.journal().current(100).orElseThrow().writeState());
    }
    @Test void permissionSyncAcknowledgedWriteRetainsItsReplyWhenReadbackFailsAndOnlyQueriesOnRecovery(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();var reads=new AtomicInteger();
        doAnswer(call->{
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            if(reads.incrementAndGet()==2)throw new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"synthetic readback outage");
            return permissionObservation(fixture.nativeTeams().get(call.getArgument(0)));
        }).when(api).observeTeamModelAccess(anyString(),anyString());
        fixture.sync().tick();var original=fixture.journal().current(100).orElseThrow();
        assertEquals("ACKNOWLEDGED",original.writeState());assertEquals("UNKNOWN",original.readState());assertEquals(1,fixture.posts().get());
        jdbc.update("update enterprise_ai_native_permission_team_write set retry_at=clock_timestamp()-interval '1 second' where id=?::uuid",original.id());
        fixture.sync().tick();assertEquals(1,fixture.posts().get());assertEquals("MATCHED",fixture.journal().current(100).orElseThrow().readState());
        assertEquals("ACKNOWLEDGED",fixture.journal().current(100).orElseThrow().writeState());
    }
    @Test void permissionSyncObsoleteAcknowledgedMismatchDoesNotKeepPollingAheadOfCurrentWork(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();fixture.journal().plan(PERMISSION_CHANNEL);
        var old=fixture.journal().claim(PERMISSION_CHANNEL).orElseThrow();var send=fixture.journal().start(old,PERMISSION_CHANNEL,PERMISSION_PROCESS).orElseThrow();
        assertTrue(fixture.journal().observe(old,permissionObservation(fixture.nativeTeams().get(send.scope().teamId()))));
        fixture.journal().acknowledge(send);fixture.journal().release(old);assertEquals("MISMATCH",fixture.journal().get(old.id()).readState());
        changePermission(false);fixture.permissions().calculatePending().orElseThrow();fixture.journal().plan(PERMISSION_CHANNEL);
        jdbc.update("update enterprise_ai_native_permission_team_write set retry_at=clock_timestamp()-interval '1 second' where id=?::uuid",old.id());
        var next=fixture.journal().claim(PERMISSION_CHANNEL).orElseThrow();assertNotEquals(old.id(),next.id());
        assertEquals("100",fixture.journal().get(next.id()).departmentId());fixture.journal().release(next);assertEquals(0,fixture.posts().get());
    }
    @Test void permissionSyncEmptyAndRemovedDepartmentNeverPublishesUnrestrictedModels(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();for(int i=0;i<3;i++)fixture.sync().tick();
        store.tx(()->{store.lockInstance();jdbc.update("update sys_user set dept_id=101 where dept_id=102");
            jdbc.update("update sys_dept set del_flag='2' where dept_id=102");store.bumpOrgVersion();return null;});
        fixture.permissions().calculatePending().orElseThrow();for(int i=0;i<3;i++)fixture.sync().tick();
        var removed=fixture.journal().get(fixture.journal().current(102).orElseThrow().id());assertTrue(removed.scope().blocked());assertTrue(removed.scope().routes().isEmpty());
        assertEquals(Map.of("team_id",removed.scope().teamId(),"blocked",true),removed.scope().updateBody());
        changePermission(false);fixture.permissions().calculatePending().orElseThrow();for(int i=0;i<3;i++)fixture.sync().tick();
        assertTrue(fixture.nativeTeams().values().stream().allMatch(NativeModelAccessContract.TeamScope::blocked));
    }
    @Test void permissionSyncUnknownOriginalCannotBeRetriedOrSupersededByMatchingReadback(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();fixture.journal().plan(PERMISSION_CHANNEL);
        var work=fixture.journal().claim(PERMISSION_CHANNEL).orElseThrow();var original=fixture.journal().get(work.id());var send=fixture.journal().start(work,PERMISSION_CHANNEL,PERMISSION_PROCESS).orElseThrow();
        fixture.nativeTeams().put(send.scope().teamId(),send.scope());assertTrue(fixture.journal().observe(work,permissionObservation(send.scope())));fixture.journal().release(work);
        changePermission(false);fixture.permissions().calculatePending().orElseThrow();fixture.journal().plan(PERMISSION_CHANNEL);
        for(int i=0;i<3;i++)fixture.sync().tick();
        assertEquals("NOT_STARTED",fixture.journal().get(fixture.journal().current(Long.parseLong(original.departmentId())).orElseThrow().id()).sendState());
        assertNull(fixture.journal().get(work.id()).writeAckAt());assertEquals(2,fixture.posts().get());
        assertTrue(fixture.journal().start(work,PERMISSION_CHANNEL,PERMISSION_PROCESS).isEmpty());
        fixture.journal().acknowledge(send);fixture.sync().tick();assertEquals(3,fixture.posts().get());assertEquals("ACKNOWLEDGED",fixture.journal().current(Long.parseLong(original.departmentId())).orElseThrow().writeState());
    }
    @Test void permissionSyncLateObserverCannotReleaseOrRewriteAnotherWorkersClaim(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();fixture.journal().plan(PERMISSION_CHANNEL);
        var first=fixture.journal().claim(PERMISSION_CHANNEL).orElseThrow();var send=fixture.journal().start(first,PERMISSION_CHANNEL,PERMISSION_PROCESS).orElseThrow();
        jdbc.update("update enterprise_ai_native_permission_team_write set worker_until=clock_timestamp()-interval '1 second',retry_at=clock_timestamp()-interval '1 second' where id=?::uuid",first.id());
        var next=fixture.journal().claim(PERMISSION_CHANNEL).orElseThrow();assertEquals(first.id(),next.id());assertNotEquals(first.token(),next.token());
        fixture.journal().release(first);assertFalse(fixture.journal().observe(first,permissionObservation(send.scope())));assertTrue(fixture.journal().start(next,PERMISSION_CHANNEL,PERMISSION_PROCESS).isEmpty());
        assertTrue(fixture.journal().observe(next,permissionObservation(send.scope())));fixture.journal().acknowledge(send);
        assertNotNull(fixture.journal().get(first.id()).writeAckAt());assertEquals(0,fixture.posts().get());fixture.journal().release(next);
    }
    @Test void permissionSyncObsoleteUnsentPlanAndChangedChannelNeverAcquireWriteAuthority(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();fixture.journal().plan(PERMISSION_CHANNEL);
        var work=fixture.journal().claim(PERMISSION_CHANNEL).orElseThrow();changePermission(false);fixture.permissions().calculatePending().orElseThrow();
        assertTrue(fixture.journal().start(work,PERMISSION_CHANNEL,PERMISSION_PROCESS).isEmpty());fixture.journal().plan(PERMISSION_CHANNEL);
        assertEquals("SUPERSEDED",fixture.journal().get(work.id()).sendState());
        assertTrue(fixture.journal().claim("9".repeat(64)).isEmpty());assertEquals(0,fixture.posts().get());
    }
    @Test void permissionSyncLostWriteReplySurvivesServiceReconstructionWithoutAnotherPost(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());fixture.posts().incrementAndGet();var scope=call.<NativeModelAccessContract.TeamScope>getArgument(3);fixture.nativeTeams().put(scope.teamId(),scope);throw new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"synthetic lost Team reply");}).when(api).sendTrackedTeamModelAccess(anyString(),anyString(),anyString(),any());
        fixture.sync().tick();var original=fixture.journal().current(100).orElseThrow();assertEquals("UNKNOWN",original.writeState());
        jdbc.update("update enterprise_ai_native_permission_team_write set retry_at=clock_timestamp()-interval '1 second' where id=?::uuid",original.id());
        new NativeModelPermissionSyncService(new NativeModelPermissionSyncRepository(store,JSON),api).tick();
        assertEquals(1,fixture.posts().get());assertEquals("MATCHED",fixture.journal().current(100).orElseThrow().readState());assertEquals("UNKNOWN",fixture.journal().current(100).orElseThrow().writeState());
    }
    @Test void permissionSyncDatabaseRejectsRewrittenIntentResendAndFalseMatchedObservation(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();fixture.journal().plan(PERMISSION_CHANNEL);
        var work=fixture.journal().claim(PERMISSION_CHANNEL).orElseThrow();var plan=fixture.journal().get(work.id());fixture.journal().start(work,PERMISSION_CHANNEL,PERMISSION_PROCESS).orElseThrow();
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_permission_team_write set routes='[]'::jsonb where id=?::uuid",work.id()));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_permission_team_write set send_state='NOT_STARTED',send_token=null,claimed_at=null where id=?::uuid",work.id()));
        var falseObservation=permissionObservation(new NativeModelAccessContract.TeamScope(plan.scope().teamId(),plan.scope().organizationId(),List.of()));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_permission_team_write set read_state='MATCHED',last_observation=?::jsonb,checked_at=clock_timestamp() where id=?::uuid",NativeProtocolJson.write(falseObservation),work.id()));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_permission_team_write where id=?::uuid",work.id()));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_permission_team_write set sender_process_id=?::uuid where id=?::uuid",UUID.randomUUID().toString(),work.id()));
    }
    @Test void permissionSyncRecoveredOriginalProcessSuccessAllowsNewVersionWithoutRepeatingOldPost(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();
        doAnswer(call->{fixture.posts().incrementAndGet();var scope=call.<NativeModelAccessContract.TeamScope>getArgument(3);fixture.nativeTeams().put(scope.teamId(),scope);
            throw new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"explicit lost original reply");}).when(api).sendTrackedTeamModelAccess(anyString(),anyString(),anyString(),any());
        fixture.sync().tick();var original=fixture.journal().current(100).orElseThrow();assertEquals("UNKNOWN",original.writeState());
        var retained=fixture.journal().get(original.id());assertEquals(PERMISSION_PROCESS,retained.senderProcessId());
        changePermission(false);fixture.permissions().calculatePending().orElseThrow();fixture.journal().plan(PERMISSION_CHANNEL);
        jdbc.update("update enterprise_ai_native_permission_team_write set retry_at=clock_timestamp()-interval '1 second' where id=?::uuid",original.id());
        doReturn(new NativeV1AdminAdapter.TeamWriteReceipt("SUCCEEDED",200,Instant.now())).when(api)
            .observeTrackedTeamModelAccess(PERMISSION_PROCESS,original.id(),retained.sendToken(),retained.scope());
        new NativeModelPermissionSyncService(new NativeModelPermissionSyncRepository(store,JSON),api).tick();
        assertNotNull(fixture.journal().get(original.id()).writeAckAt());assertEquals(1,fixture.posts().get());
        var next=fixture.journal().claim(PERMISSION_CHANNEL).orElseThrow();assertEquals("100",fixture.journal().get(next.id()).departmentId());assertNotEquals(original.id(),next.id());
        assertEquals("UNVERIFIED",fixture.journal().current(100).orElseThrow().fleetState());fixture.journal().release(next);
    }
    @Test void permissionSyncUnavailableRecoveryCapabilityDoesNotPermanentlyClaimOrUseLegacyWrite(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"explicit old runtime")).when(api).teamPermissionWriterProcess();
        try(var worker=new NativeModelPermissionSyncWorker(fixture.sync())){assertDoesNotThrow(worker::tick);}
        assertEquals(0,fixture.posts().get());assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_team_write where send_token is not null",Long.class));
        verify(api,never()).sendTeamModelAccess(any());
    }
    @Test void permissionSyncUnknownOriginalResultNeverChangesItsPersistedProcessOrAcknowledgesReadback(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();fixture.journal().plan(PERMISSION_CHANNEL);
        var work=fixture.journal().claim(PERMISSION_CHANNEL).orElseThrow();var send=fixture.journal().start(work,PERMISSION_CHANNEL,PERMISSION_PROCESS).orElseThrow();
        fixture.journal().observe(work,permissionObservation(send.scope()));fixture.journal().release(work);
        jdbc.update("update enterprise_ai_native_permission_team_write set retry_at=clock_timestamp()+interval '1 hour' where id<>?::uuid",work.id());
        for(String state:List.of("NOT_FOUND","RUNNING","UNKNOWN")){
            doReturn(new NativeV1AdminAdapter.TeamWriteReceipt(state,null,Instant.now())).when(api).observeTrackedTeamModelAccess(anyString(),anyString(),anyString(),any());
            jdbc.update("update enterprise_ai_native_permission_team_write set retry_at=clock_timestamp()-interval '1 second' where id=?::uuid",work.id());fixture.sync().tick();
            assertNull(fixture.journal().get(work.id()).writeAckAt());assertEquals(PERMISSION_PROCESS,fixture.journal().get(work.id()).senderProcessId());
        }
        assertEquals(0,fixture.posts().get());verify(api,times(3)).teamPermissionWriterProcess();
        verify(api,times(3)).observeTrackedTeamModelAccess(PERMISSION_PROCESS,send.id(),send.token(),send.scope());
        verify(api,never()).sendTrackedTeamModelAccess(anyString(),eq(send.id()),anyString(),any());
    }
    @Test void permissionSyncConcurrentWorkersShareOnePostAndSchedulerFailureDoesNotLoseIntent() throws Exception {
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();fixture.journal().plan(PERMISSION_CHANNEL);
        var work=fixture.journal().claim(PERMISSION_CHANNEL).orElseThrow();var ready=new CountDownLatch(1);
        var a=CompletableFuture.runAsync(()->{try{ready.await();fixture.sync().process(work);}catch(InterruptedException e){throw new RuntimeException(e);}});
        var b=CompletableFuture.runAsync(()->{try{ready.await();fixture.sync().process(work);}catch(InterruptedException e){throw new RuntimeException(e);}});ready.countDown();a.get(20,TimeUnit.SECONDS);b.get(20,TimeUnit.SECONDS);
        assertEquals(1,fixture.posts().get());fixture.journal().release(work);
        when(api.channelDigest()).thenThrow(new IllegalStateException("synthetic management outage"));try(var worker=new NativeModelPermissionSyncWorker(fixture.sync())){assertDoesNotThrow(worker::tick);}
        doReturn(PERMISSION_CHANNEL).when(api).channelDigest();fixture.sync().tick();assertEquals(2,fixture.posts().get());
    }
    @Test void permissionSyncCurrentReaderCannotReplaceUnknownOriginalSenderOrMintAcknowledgement(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();fixture.journal().plan(PERMISSION_CHANNEL);
        var work=fixture.journal().claim(PERMISSION_CHANNEL).orElseThrow();var send=fixture.journal().start(work,PERMISSION_CHANNEL,PERMISSION_PROCESS).orElseThrow();
        fixture.nativeTeams().put(send.scope().teamId(),send.scope());fixture.journal().release(work);
        String replacement=uuid();doReturn(replacement).when(api).teamPermissionWriterProcess();
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"explicit original process has exited"))
            .when(api).observeTrackedTeamModelAccess(anyString(),anyString(),anyString(),any());
        jdbc.update("update enterprise_ai_native_permission_team_write set retry_at=clock_timestamp()-interval '1 second' where id=?::uuid",work.id());
        fixture.sync().tick();var observed=fixture.journal().get(work.id());
        assertEquals(replacement,observed.readerProcessId());assertEquals(PERMISSION_PROCESS,observed.senderProcessId());
        assertNull(observed.writeAckAt());assertEquals("MATCHED",observed.readState());assertEquals(0,fixture.posts().get());
        assertEquals("UNKNOWN",fixture.journal().current(100).orElseThrow().writeState());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_permission_team_write set reader_process_id=?::uuid where id=?::uuid",uuid(),work.id()));
    }
    @Test void permissionSyncFailedProcessReadClearsItsHistoricalReaderWithoutChangingOriginalAck(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();fixture.sync().tick();
        var status=fixture.journal().current(100).orElseThrow();var original=fixture.journal().get(status.id());
        assertEquals(PERMISSION_PROCESS,original.readerProcessId());assertNotNull(original.writeAckAt());
        jdbc.update("update enterprise_ai_native_permission_team_write set worker_token=?::uuid,worker_until=clock_timestamp()+interval '60 seconds' where id=?::uuid",uuid(),status.id());
        var token=jdbc.queryForObject("select worker_token::text from enterprise_ai_native_permission_team_write where id=?::uuid",String.class,status.id());
        var work=new NativeModelPermissionSyncRepository.Work(status.id(),token);
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"explicit read process changed"))
            .when(api).observeProcessTeamModelAccess(anyString(),anyString(),anyString());
        fixture.sync().process(work);fixture.journal().release(work);var failed=fixture.journal().get(status.id());
        assertNull(failed.readerProcessId());assertEquals("UNKNOWN",failed.readState());assertEquals(original.writeAckAt(),failed.writeAckAt());
        assertEquals(PERMISSION_PROCESS,failed.senderProcessId());assertEquals(1,fixture.posts().get());
    }
    private static final String PERMISSION_CHANNEL="8".repeat(64),PERMISSION_PROCESS="a7e40563-8c9a-4c65-a627-a002bc039948";
    private record ChangeFixture(PermissionSyncFixture sync,org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService gate) { }
    private ChangeFixture changeFixture(){
        var sync=permissionSyncFixture();sync.permissions().calculatePending().orElseThrow();
        for(int i=0;i<3;i++)sync.sync().tick();
        when(api.observeProcessTeamAuthentication(anyString(),anyString(),anyString(),any())).thenAnswer(call->{
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            return new NativeV1AdminAdapter.ProcessTeamAuthenticationObservation(call.getArgument(0),permissionObservation(sync.nativeTeams().get(call.getArgument(1))));
        });
        var gate=new org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService(store,JSON,api);
        resolver=new NativeKeyBindingResolver(store,subjects,gate);service=coordinator();
        return new ChangeFixture(sync,gate);
    }
    private void confirmChanges(ChangeFixture fixture){for(int i=0;i<3;i++)fixture.gate().tick();}
    @Test void changeConfirmationPublishesKeyWithoutAnyCollectorAndDoesNotRenewUnchangedEvidence(){
        var f=changeFixture();assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",this::prepare);
        confirmChanges(f);
        for(String table:List.of("enterprise_ai_native_fleet_observation","enterprise_ai_native_direct_ingress"))
            assertEquals(0,jdbc.queryForObject("select count(*) from "+table,Integer.class));
        assertEquals(3,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication where contract_version='NATIVE_PERMISSION_CHANGE_V2' and state='MATCHED' and usable_until is null",Integer.class));
        var original=jdbc.queryForList("select * from enterprise_ai_native_permission_authentication order by sequence");
        for(int i=0;i<64;i++)f.gate().tick();
        assertEquals(original,jdbc.queryForList("select * from enterprise_ai_native_permission_authentication order by sequence"));
        verify(api,times(3)).observeProcessTeamAuthentication(anyString(),anyString(),anyString(),any());
        var key=prepare();service.execute(key.id());assertEquals("ACTIVE",service.get(key.id()).state());assertEquals(1,sends.get());
    }
    @Test void changeConfirmationRejectsChangedChannelAndDoesNotTreatAnAckAsAuthentication(){
        var f=changeFixture();confirmChanges(f);
        when(api.channelDigest()).thenReturn("9".repeat(64));
        assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",this::prepare);assertEquals(0,sends.get());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
    }
    @Test void changeConfirmationNewerUnknownBlocksOldSuccessWithoutRewritingOrResending(){
        var f=changeFixture();confirmChanges(f);
        String write=f.sync().journal().current(102).orElseThrow().id(),id=uuid();
        jdbc.update("insert into enterprise_ai_native_permission_authentication(id,team_write_id,contract_version) values(?::uuid,?::uuid,'NATIVE_PERMISSION_CHANGE_V2')",id,write);
        jdbc.update("update enterprise_ai_native_permission_authentication set state='UNKNOWN' where id=?::uuid",id);
        assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",this::prepare);assertEquals(3,f.sync().posts().get());assertEquals(0,sends.get());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_permission_authentication set contract_version='NATIVE_PERMISSION_OBSERVATION_V1' where id=?::uuid",id));
    }
    @Test void changeConfirmationRechecksPermissionAtCommitAndDoesNotReviveAnOldBatch(){
        var f=changeFixture();confirmChanges(f);var bound=resolver.resolve(1);
        assertThrows(EnterpriseException.class,()->store.tx(()->{
            f.gate().requireCurrentCommit(1,"dw-model-200-r1-p2",bound);changePermission(false);return null;
        }));
        changePermission(false);f.sync().permissions().calculatePending().orElseThrow();
        assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",this::prepare);assertEquals(0,sends.get());
    }
    @Test void changeConfirmationSqlRejectsMismatchedCacheAndCollectorPayload(){
        var f=changeFixture();String write=f.sync().journal().current(102).orElseThrow().id(),id=uuid();
        jdbc.update("insert into enterprise_ai_native_permission_authentication(id,team_write_id,contract_version) values(?::uuid,?::uuid,'NATIVE_PERMISSION_CHANGE_V2')",id,write);
        var scope=f.sync().journal().get(write).scope();
        var wrong=new NativeV1AdminAdapter.ProcessTeamAuthenticationObservation(PERMISSION_PROCESS,
            new NativeV1AdminAdapter.TeamModelAccessObservation(scope.teamId(),scope.organizationId(),List.of("dw-model-999-r1-p1"),false,Instant.now()));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_permission_authentication set state='MATCHED',observation=?::jsonb,source=?::jsonb where id=?::uuid",JSON.write(wrong),JSON.write(Map.of("profile","NATIVE_PERMISSION_CHANGE_V2","channelDigest",PERMISSION_CHANNEL)),id));
        assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",this::prepare);
    }
    private record EffectiveFixture(PermissionSyncFixture sync,NativePermissionIngressFixture ingress,org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService gate) { }
    private static org.springframework.context.annotation.AnnotationConfigApplicationContext permissionWorkerContext(){
        var context=new org.springframework.context.annotation.AnnotationConfigApplicationContext();
        context.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("permission-worker-fixture",
            Map.of("enterprise.enabled","true","enterprise.ai.native-management.enabled","true")));
        return context;
    }
    private EffectiveFixture effectiveFixture() throws Exception {
        var sync=permissionSyncFixture();sync.permissions().calculatePending().orElseThrow();for(int i=0;i<3;i++)sync.sync().tick();
        var ingress=new NativePermissionIngressFixture(store,JSON,permissionIngressRoot,ADMIN);
        var gate=new org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService(store,JSON,ingress.channels,ingress.ingress);
        resolver=new NativeKeyBindingResolver(store,subjects,gate);service=coordinator();return new EffectiveFixture(sync,ingress,gate);
    }
    @org.junit.jupiter.params.ParameterizedTest @org.junit.jupiter.params.provider.ValueSource(strings={"PLAN","CLAIM","AUTHENTICATION"})
    void permissionIdleWorkDoesNotWaitForEnterpriseWriteLock(String stage) throws Exception {
        var f=effectiveFixture();
        // Recent pending observations leave all three selectors with no eligible work for fifteen seconds.
        jdbc.update("insert into enterprise_ai_native_permission_authentication(id,team_write_id) select gen_random_uuid(),id from enterprise_ai_native_permission_team_write");
        var observed=spy(store);var journal=new NativeModelPermissionSyncRepository(observed,JSON);
        var gate=new org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService(observed,JSON,f.ingress().channels,f.ingress().ingress);
        var before=permissionStatusRows();var beforeAuthentication=jdbc.queryForList("select * from enterprise_ai_native_permission_authentication order by sequence");clearInvocations(api,copies,f.ingress().channels);
        var locked=new CountDownLatch(1);var release=new CountDownLatch(1);boolean completedBeforeRelease=false;
        try(var executor=Executors.newFixedThreadPool(2)){
            var owner=executor.submit(()->store.tx(()->{
                store.lockInstance();jdbc.queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");locked.countDown();
                try{if(!release.await(6,TimeUnit.SECONDS))throw new IllegalStateException("explicit enterprise lock holder timed out");}
                catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new IllegalStateException(interrupted);}
                return null;
            }));
            try{
                assertTrue(locked.await(3,TimeUnit.SECONDS));
                var worker=executor.submit(()->{switch(stage){
                    case "PLAN" -> assertEquals(0,journal.plan(PERMISSION_CHANNEL));
                    case "CLAIM" -> assertTrue(journal.claim(PERMISSION_CHANNEL).isEmpty());
                    case "AUTHENTICATION" -> gate.tick();
                    default -> throw new IllegalArgumentException(stage);
                }});
                try{worker.get(1,TimeUnit.SECONDS);completedBeforeRelease=true;}catch(TimeoutException expectedBaselineWait){/* Release the owner before asserting. */}
                finally{release.countDown();}
                worker.get(3,TimeUnit.SECONDS);owner.get(3,TimeUnit.SECONDS);
            }finally{release.countDown();}
        }
        long rootLocks=mockingDetails(observed).getInvocations().stream().filter(call->call.getMethod().getName().equals("lockInstance")).count();
        var result=new LinkedHashMap<String,Object>();result.put("stage",stage);result.put("completedWhileEnterpriseWriteLockHeld",completedBeforeRelease);
        result.put("rootLockInvocations",rootLocks);result.put("actualPostgres",true);result.put("supplierCalls",0);
        java.nio.file.Files.writeString(Path.of("target/native-permission-idle-lock-"+stage.toLowerCase(Locale.ROOT)+".json"),JSON.write(result));
        assertEquals(before,permissionStatusRows());assertEquals(beforeAuthentication,jdbc.queryForList("select * from enterprise_ai_native_permission_authentication order by sequence"));verifyNoInteractions(api,copies,f.ingress().channels);assertEquals(0,sends.get());
        assertTrue(completedBeforeRelease,"An idle "+stage+" must not wait behind an enterprise write");assertEquals(0,rootLocks);
    }

    @org.junit.jupiter.params.ParameterizedTest @org.junit.jupiter.params.provider.ValueSource(strings={"CLAIM","AUTHENTICATION"})
    void permissionIdlePositiveHintIsReselectedAfterConcurrentSourceChange(String stage) throws Exception {
        var f=permissionSyncFixture();f.permissions().calculatePending().orElseThrow();f.journal().plan(PERMISSION_CHANNEL);
        NativePermissionIngressFixture ingress=null;
        if(stage.equals("AUTHENTICATION")){
            for(int i=0;i<3;i++)f.sync().tick();
            ingress=new NativePermissionIngressFixture(store,JSON,permissionIngressRoot,ADMIN);
        }
        var observed=spy(store);var selected=new CountDownLatch(1);var release=new CountDownLatch(1);var first=new AtomicBoolean(true);
        doAnswer(call->{
            if(first.compareAndSet(true,false)){
                selected.countDown();if(!release.await(6,TimeUnit.SECONDS))throw new IllegalStateException("explicit positive hint barrier timed out");
            }
            return call.callRealMethod();
        }).when(observed).lockInstance();
        var journal=new NativeModelPermissionSyncRepository(observed,JSON);
        var gate=ingress==null?null:new org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService(observed,JSON,ingress.channels,ingress.ingress);
        int attempts=jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication",Integer.class);
        int posts=f.posts().get();clearInvocations(api,copies);if(ingress!=null)clearInvocations(ingress.channels);
        try(var executor=Executors.newSingleThreadExecutor()){
            var worker=executor.submit(()->{if(stage.equals("CLAIM"))assertTrue(journal.claim(PERMISSION_CHANNEL).isEmpty());else gate.tick();});
            try{
                assertTrue(selected.await(3,TimeUnit.SECONDS));
                // Commit a business source change after the read hint and before this worker acquires its original lock.
                changePermission(false);
            }finally{release.countDown();}
            worker.get(3,TimeUnit.SECONDS);
        }
        assertFalse(first.get());assertEquals(attempts,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_team_write where worker_token is not null",Integer.class));
        assertEquals(posts,f.posts().get());assertEquals(0,sends.get());verifyNoInteractions(api,copies);if(ingress!=null)verifyNoInteractions(ingress.channels);
    }
    @Test void permissionIdlePlanStillSupersedesObsoleteUnsentWorkWithoutAnyCurrentScope(){
        var f=permissionSyncFixture();f.permissions().calculatePending().orElseThrow();assertEquals(3,f.journal().plan(PERMISSION_CHANNEL));
        changePermission(false);clearInvocations(api,copies);
        assertEquals(0,f.journal().plan(PERMISSION_CHANNEL));
        assertEquals(3,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_team_write where send_state='SUPERSEDED'",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_team_write where send_state='NOT_STARTED'",Integer.class));
        assertEquals(0,f.posts().get());assertEquals(0,sends.get());verifyNoInteractions(api,copies);
    }

    @Test void permissionEffectivenessMissingEvidenceRefusesIssueWithoutNativeCallsButKeepsMappingDiagnostics() throws Exception {
        var f=effectiveFixture();assertNotNull(resolver.resolve(1));clearInvocations(api,copies);
        assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",this::prepare);assertEquals(0,sends.get());verifyNoInteractions(api,copies);
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication",Integer.class));
        for(int i=0;i<3;i++)f.gate().tick();var key=prepare();service.execute(key.id());
        assertEquals("ACTIVE",service.get(key.id()).state());assertEquals(1,sends.get());
        assertEquals(3,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication where state='MATCHED'",Integer.class));
    }
    @Test void permissionRefreshRunsOtherDepartmentsWhileOneObservationIsBlocked() throws Exception {
        var f=effectiveFixture();String blocked=f.sync().journal().get(f.sync().journal().current(100).orElseThrow().id()).scope().teamId();
        var entered=new CountDownLatch(1);var release=new CountDownLatch(1);var exited=new CountDownLatch(1);
        var channels=mock(NativeWorkerChannelService.class);NativePermissionIngressFixture.bindTeamObservations(channels);var calls=new ConcurrentHashMap<String,AtomicInteger>();
        when(channels.observeDeclaredTeamWithin(any(),any())).thenAnswer(call->{
            var scope=call.<NativeModelAccessContract.TeamScope>getArgument(0);calls.computeIfAbsent(scope.teamId(),ignored->new AtomicInteger()).incrementAndGet();
            if(scope.teamId().equals(blocked)){
                entered.countDown();try{if(!release.await(6,TimeUnit.SECONDS))throw new IllegalStateException("explicit slow observation timed out");}
                finally{exited.countDown();}
            }
            return f.ingress().channels.observeDeclaredTeamWithin(scope,call.getArgument(1));
        });
        var gate=new org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService(store,JSON,channels,f.ingress().ingress);
        resolver=new NativeKeyBindingResolver(store,subjects,gate);service=coordinator();
        try(var context=permissionWorkerContext()){
            context.registerBean(NativeModelPermissionSyncWorker.class,()->new NativeModelPermissionSyncWorker(f.sync().sync(),gate,4));context.refresh();
            assertEquals(1,context.getBeansOfType(NativeModelPermissionSyncWorker.class).size());
            try{
                assertTrue(entered.await(8,TimeUnit.SECONDS));long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(4);
                while(jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication where state='MATCHED'",Integer.class)<2&&System.nanoTime()<until)Thread.sleep(20);
                assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication where state='MATCHED'",Integer.class));
                assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication where state='PENDING'",Integer.class));
                assertEquals(3,calls.size());assertTrue(calls.values().stream().allMatch(value->value.get()==1));
                assertNotNull(prepare());assertEquals(0,sends.get());assertEquals(3,f.sync().posts().get());
            }finally{release.countDown();assertTrue(exited.await(3,TimeUnit.SECONDS));}
        }
        verify(api,never()).generate(any(),any());
    }
    @Test void permissionRefreshPublicationWaitersLeaveConnectionsForBusinessReads() throws Exception {
        var f=permissionSyncFixture();
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(103,101,'0,100,101','连接竞争夹具','POOL_103')");
        ready(Subject.DEPARTMENT,103,null);
        var mapped=jdbc.queryForMap("select team_id,organization_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=103");
        String team=mapped.get("team_id").toString();f.nativeTeams().put(team,new NativeModelAccessContract.TeamScope(team,mapped.get("organization_id").toString(),List.of("dw-model-999-r1-p1")));
        store.tx(()->{store.lockInstance();store.bumpOrgVersion();return null;});f.permissions().calculatePending().orElseThrow();
        for(int i=0;i<4;i++)f.sync().tick();assertEquals(4,f.posts().get());
        try(var pool=new com.zaxxer.hikari.HikariDataSource()){
            pool.setJdbcUrl("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/"+database);
            pool.setUsername("native_execution");pool.setPassword(PASSWORD);pool.setMaximumPoolSize(4);pool.setMinimumIdle(1);pool.setConnectionTimeout(5000);
            var pooledJdbc=new JdbcTemplate(pool);var pooledStore=new EnterpriseStore(pooledJdbc,new DataSourceTransactionManager(pool),
                new CommandDigest(MAPPER,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
            var ingress=new NativePermissionIngressFixture(pooledStore,JSON,permissionIngressRoot,ADMIN);
            var channels=mock(NativeWorkerChannelService.class);NativePermissionIngressFixture.bindTeamObservations(channels);var observed=new CountDownLatch(4);var publish=new CountDownLatch(1);
            when(channels.observeDeclaredTeamWithin(any(),any())).thenAnswer(call->{
                var result=ingress.channels.observeDeclaredTeamWithin(call.getArgument(0),call.getArgument(1));observed.countDown();
                if(!publish.await(6,TimeUnit.SECONDS))throw new IllegalStateException("explicit publication barrier timed out");return result;
            });
            var gate=new org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService(pooledStore,JSON,channels,ingress.ingress);
            var locked=new CountDownLatch(1);var release=new CountDownLatch(1);boolean completedBeforeRelease=false;int occupied=0;
            try(var executor=Executors.newFixedThreadPool(6)){
                var workers=new ArrayList<Future<?>>();for(int i=0;i<4;i++)workers.add(executor.submit(gate::tick));
                assertTrue(observed.await(4,TimeUnit.SECONDS),"All four network observations must remain concurrent");
                var owner=executor.submit(()->store.tx(()->{store.lockInstance();locked.countDown();
                    try{if(!release.await(6,TimeUnit.SECONDS))throw new IllegalStateException("explicit publication lock timed out");}
                    catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new IllegalStateException(interrupted);}return null;}));
                try{
                    assertTrue(locked.await(3,TimeUnit.SECONDS));publish.countDown();
                    long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
                    while(jdbc.queryForObject("select count(*) from pg_stat_activity where datname=? and wait_event_type='Lock'",Integer.class,database)==0&&System.nanoTime()<until)Thread.sleep(10);
                    assertTrue(jdbc.queryForObject("select count(*) from pg_stat_activity where datname=? and wait_event_type='Lock'",Integer.class,database)>0);
                    // Four ready observations must not each reserve a connection merely to wait for the same publication lock.
                    Thread.sleep(100);var business=executor.submit(()->pooledJdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication",Integer.class));
                    try{assertEquals(4,business.get(2,TimeUnit.SECONDS));completedBeforeRelease=true;}catch(TimeoutException expectedBaselineWait){/* Keep the original bound and release the writer before asserting. */}
                    finally{occupied=pool.getHikariPoolMXBean().getActiveConnections();release.countDown();}
                    assertEquals(4,business.get(3,TimeUnit.SECONDS));owner.get(3,TimeUnit.SECONDS);
                    for(var worker:workers)worker.get(3,TimeUnit.SECONDS);
                }finally{publish.countDown();release.countDown();}
            }
            java.nio.file.Files.writeString(Path.of("target/native-permission-publication-pool.json"),JSON.write(Map.of(
                "poolMaximum",4,"concurrentNetworkObservations",4,"businessReadCompletedWhileRootLocked",completedBeforeRelease,
                "occupiedConnectionsBeforeRootRelease",occupied,"supplierCalls",sends.get(),"actualPostgres",true)));
            assertTrue(completedBeforeRelease,"Background publication waiters must leave the shared pool available for a business read");
        }
        assertEquals(4,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication where state='MATCHED'",Integer.class));
        assertEquals(0,sends.get());verify(api,never()).generate(any(),any());
    }
    @Test void permissionRefreshConcurrentWorkersDoNotDuplicateAnInFlightTeam() throws Exception {
        var f=effectiveFixture();var entered=new CountDownLatch(3);var release=new CountDownLatch(1);var exited=new CountDownLatch(3);
        var channels=mock(NativeWorkerChannelService.class);NativePermissionIngressFixture.bindTeamObservations(channels);var calls=new ConcurrentHashMap<String,AtomicInteger>();
        when(channels.observeDeclaredTeamWithin(any(),any())).thenAnswer(call->{
            var scope=call.<NativeModelAccessContract.TeamScope>getArgument(0);calls.computeIfAbsent(scope.teamId(),ignored->new AtomicInteger()).incrementAndGet();entered.countDown();
            try{if(!release.await(6,TimeUnit.SECONDS))throw new IllegalStateException("explicit concurrent observation timed out");}
            finally{exited.countDown();}
            return f.ingress().channels.observeDeclaredTeamWithin(scope,call.getArgument(1));
        });
        var gate=new org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService(store,JSON,channels,f.ingress().ingress);
        try(var context=permissionWorkerContext()){
            context.registerBean("first",NativeModelPermissionSyncWorker.class,()->new NativeModelPermissionSyncWorker(f.sync().sync(),gate,4));
            context.registerBean("second",NativeModelPermissionSyncWorker.class,()->new NativeModelPermissionSyncWorker(f.sync().sync(),gate,4));context.refresh();
            assertEquals(2,context.getBeansOfType(NativeModelPermissionSyncWorker.class).size());
            try{
                assertTrue(entered.await(8,TimeUnit.SECONDS));Thread.sleep(600);
                assertEquals(3,calls.size());assertTrue(calls.values().stream().allMatch(value->value.get()==1));
                assertEquals(3,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication where state='PENDING'",Integer.class));
                assertEquals(3,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication",Integer.class));
                assertEquals(3,f.sync().posts().get());assertEquals(0,sends.get());
            }finally{release.countDown();assertTrue(exited.await(3,TimeUnit.SECONDS));}
        }
    }
    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.permission-refresh-capacity",matches="true")
    void permissionRefreshCapacityComparesThirtyDepartmentsWithTheSameBoundedNativeDelay() throws Exception {
        var f=permissionSyncFixture();
        for(long department=103;department<130;department++){
            jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(?,101,'0,100,101',?,?)",department,"容量夹具部门 "+department,"CAPACITY_"+department);
            ready(Subject.DEPARTMENT,department,null);
            var mapped=jdbc.queryForMap("select team_id,organization_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=?",department);
            String team=mapped.get("team_id").toString();f.nativeTeams().put(team,new NativeModelAccessContract.TeamScope(team,mapped.get("organization_id").toString(),List.of("dw-model-999-r1-p1")));
        }
        store.tx(()->{store.lockInstance();store.bumpOrgVersion();return null;});f.permissions().calculatePending().orElseThrow();
        for(int i=0;i<30;i++)f.sync().tick();assertEquals(30,f.posts().get());
        var ingress=new NativePermissionIngressFixture(store,JSON,permissionIngressRoot,ADMIN);var channels=mock(NativeWorkerChannelService.class);NativePermissionIngressFixture.bindTeamObservations(channels);
        var active=new AtomicInteger();var peak=new AtomicInteger();
        when(channels.observeDeclaredTeamWithin(any(),any())).thenAnswer(call->{
            peak.accumulateAndGet(active.incrementAndGet(),Math::max);
            try{Thread.sleep(200);return ingress.channels.observeDeclaredTeamWithin(call.getArgument(0),call.getArgument(1));}
            finally{active.decrementAndGet();}
        });
        var gate=new org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService(store,JSON,channels,ingress.ingress);
        long sequentialStarted=System.nanoTime();for(int i=0;i<30;i++)gate.tick();long sequentialMillis=TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-sequentialStarted);
        assertEquals(30,jdbc.queryForObject("select count(distinct team_write_id) from enterprise_ai_native_permission_authentication where state='MATCHED'",Integer.class));
        long last=jdbc.queryForObject("select max(sequence) from enterprise_ai_native_permission_authentication",Long.class);peak.set(0);long concurrentStarted=System.nanoTime();
        var result=new LinkedHashMap<String,Object>();result.put("departments",30);result.put("observationConcurrency",4);result.put("injectedNativeDelayMillis",200);
        result.put("sequentialCycleMillis",sequentialMillis);result.put("signedIngressAndNativeObservationFixtures",true);result.put("jdbcPool","DriverManagerDataSource: unpooled");
        try(var context=permissionWorkerContext()){
            context.registerBean(NativeModelPermissionSyncWorker.class,()->new NativeModelPermissionSyncWorker(f.sync(),gate,4));context.refresh();
            assertEquals(1,context.getBeansOfType(NativeModelPermissionSyncWorker.class).size());
            long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(15);int completed;
            do{completed=jdbc.queryForObject("select count(distinct team_write_id) from enterprise_ai_native_permission_authentication where sequence>? and state='MATCHED'",Integer.class,last);if(completed==30)break;Thread.sleep(50);}while(System.nanoTime()<until);
            result.put("concurrentCycleMillisIncludingTwoSecondStartup",TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-concurrentStarted));result.put("completedDepartments",completed);result.put("peakNativeObservations",peak.get());
            assertEquals(30,completed);assertTrue(peak.get()>1&&peak.get()<=4);assertEquals(30,f.posts().get());assertEquals(0,sends.get());
        }finally{
            long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);while(active.get()!=0&&System.nanoTime()<until)Thread.sleep(20);
            result.put("activeNativeObservationsAfterStop",active.get());result.put("latestStatesAfterStop",jdbc.queryForList("select state,count(*) attempts from enterprise_ai_native_permission_authentication group by state order by state"));
            result.put("supplierCalls",0);java.nio.file.Files.writeString(Path.of("target/native-permission-refresh-capacity.json"),JSON.write(result));
        }
        assertEquals(0,active.get());verify(api,never()).generate(any(),any());
    }
    @Test void permissionEffectivenessPendingRefreshKeepsOriginalExpiryAndCanDeliverOriginalKey() throws Exception {
        var f=effectiveFixture();for(int i=0;i<3;i++)f.gate().tick();var key=prepare();service.execute(key.id());
        var write=f.sync().journal().current(102).orElseThrow();
        var original=jdbc.queryForList("select id,usable_until from enterprise_ai_native_permission_authentication where team_write_id=?::uuid order by sequence",write.id());
        String pending=uuid();jdbc.update("insert into enterprise_ai_native_permission_authentication(id,team_write_id) values(?::uuid,?::uuid)",pending,write.id());
        var recipients=new AtomicInteger();
        service.claim(key.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,material)->{assertTrue(material.length>0);recipients.incrementAndGet();});
        assertEquals(1,recipients.get());assertEquals("CLAIMED",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,key.deliveryId()));
        assertNotNull(prepare());
        assertEquals(original,jdbc.queryForList("select id,usable_until from enterprise_ai_native_permission_authentication where team_write_id=?::uuid and id<>?::uuid order by sequence",write.id(),pending));
        assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_native_permission_authentication where id=?::uuid",String.class,pending));assertEquals(1,sends.get());
    }
    @Test void permissionEffectivenessInitialPendingWithoutCompletedEvidenceStillRefusesKeyUse() throws Exception {
        var f=effectiveFixture();var write=f.sync().journal().current(102).orElseThrow();
        jdbc.update("insert into enterprise_ai_native_permission_authentication(id,team_write_id) values(?::uuid,?::uuid)",uuid(),write.id());
        assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",this::prepare);assertEquals(0,sends.get());verify(api,never()).generate(any(),any());
    }
    @Test void permissionEffectivenessFailureSupersedesPriorSuccessAndReconstructionCannotReuseIt() throws Exception {
        var f=effectiveFixture();for(int i=0;i<3;i++)f.gate().tick();prepare();
        var write=f.sync().journal().current(102).orElseThrow();String pending=uuid();
        jdbc.update("insert into enterprise_ai_native_permission_authentication(id,team_write_id) values(?::uuid,?::uuid)",pending,write.id());
        assertNotNull(prepare());
        jdbc.update("update enterprise_ai_native_permission_authentication set state='UNKNOWN',completed_at=clock_timestamp() where id=?::uuid",pending);
        var rebuilt=new org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService(store,JSON,f.ingress().channels,f.ingress().ingress);
        resolver=new NativeKeyBindingResolver(store,subjects,rebuilt);service=coordinator();assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",this::prepare);
        assertEquals(3,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication where state='MATCHED'",Integer.class));assertEquals(0,sends.get());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_permission_authentication set state='PENDING',completed_at=null where id=?::uuid",pending));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_permission_authentication where id=?::uuid",pending));
    }
    @Test void permissionEffectivenessLateOlderSuccessAndNewPendingCannotHideNewerFailure() throws Exception {
        var f=effectiveFixture();for(int i=0;i<3;i++)f.gate().tick();var write=f.sync().journal().current(102).orElseThrow();
        String older=uuid(),failed=uuid(),newest=uuid();
        for(String id:List.of(older,failed))jdbc.update("insert into enterprise_ai_native_permission_authentication(id,team_write_id) values(?::uuid,?::uuid)",id,write.id());
        jdbc.update("update enterprise_ai_native_permission_authentication set state='UNKNOWN',completed_at=clock_timestamp() where id=?::uuid",failed);
        jdbc.update("insert into enterprise_ai_native_permission_authentication(id,team_write_id) values(?::uuid,?::uuid)",newest,write.id());
        var observed=f.ingress().channels.observeDeclaredTeamWithin(f.sync().journal().get(write.id()).scope(),Duration.ofSeconds(8));var source=f.ingress().ingress.observe(observed);
        jdbc.update("update enterprise_ai_native_permission_authentication set state='MATCHED',observation=?::jsonb,source=?::jsonb,completed_at=clock_timestamp(),usable_until=clock_timestamp() where id=?::uuid",
            JSON.write(observed.teams().getFirst()),JSON.write(source),older);
        assertEquals("MATCHED",jdbc.queryForObject("select state from enterprise_ai_native_permission_authentication where id=?::uuid",String.class,older));
        assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",this::prepare);assertEquals(0,sends.get());verify(api,never()).generate(any(),any());
    }
    @Test void permissionEffectivenessProbeMismatchIsPersistedUnknownWithoutRewritingTeamOrIssuingKey() throws Exception {
        var f=effectiveFixture();f.ingress().rejectedTeam.set(resolver.resolve(1).teamId());for(int i=0;i<3;i++)f.gate().tick();
        assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",this::prepare);
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication where state='UNKNOWN'",Integer.class));
        assertEquals(3,f.sync().posts().get());assertEquals(0,sends.get());
        assertThrows(IllegalStateException.class,()->store.tx(()->{f.gate().tick();return null;}));
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings={"AUTH_OBJECT_READ","AUTH_OBJECT_MATCH","INGRESS_SOURCE_READ","SOURCE_COMMIT"})
    void permissionEffectivenessFailureHistoryRetainsOriginalPhaseAndTimesWithoutLeakingOrRetrying(String phase) throws Exception {
        var f=effectiveFixture();var failing=new java.util.concurrent.atomic.AtomicBoolean(true);
        var channels=mock(NativeWorkerChannelService.class);NativePermissionIngressFixture.bindTeamObservations(channels);var ingress=spy(f.ingress().ingress);
        var unsafe=new IllegalStateException("sk-never-persist-this-secret https://private-native.invalid");
        when(channels.observeDeclaredTeamWithin(any(),any())).thenAnswer(call->{
            if(failing.get()&&phase.equals("AUTH_OBJECT_READ"))throw unsafe;
            var observed=f.ingress().channels.observeDeclaredTeamWithin(call.getArgument(0),call.getArgument(1));
            if(failing.get()&&phase.equals("AUTH_OBJECT_MATCH")){
                var old=observed.teams().getFirst();var value=old.observation();
                return new NativeWorkerChannelService.TeamObserved(observed.channels(),List.of(new NativeV1AdminAdapter.ProcessTeamAuthenticationObservation(old.processId(),
                    new NativeV1AdminAdapter.TeamModelAccessObservation(value.teamId(),value.organizationId(),List.of("wrong-route"),!value.blocked(),value.observedAt()))));
            }
            return observed;
        });
        doAnswer(call->{if(failing.get()&&phase.equals("INGRESS_SOURCE_READ"))throw unsafe;return call.callRealMethod();}).when(ingress).observe(any(NativeWorkerChannelService.TeamObserved.class));
        doAnswer(call->{if(failing.get()&&phase.equals("SOURCE_COMMIT"))throw unsafe;return call.callRealMethod();}).when(ingress).requireCurrentCommit(any());
        var gate=new org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService(store,JSON,channels,ingress);
        for(int i=0;i<3;i++)gate.tick();
        var reads=new org.dromara.web.enterprise.model.NativeModelPermissionFailureReadService(store);
        var rows=jdbc.queryForList("select * from enterprise_ai_native_permission_authentication_failure order by attempt_id");
        assertEquals(3,rows.size());var first=reads.read(ADMIN,1,20);var second=reads.read(ADMIN,2,20);
        assertEquals(3L,first.failures().total());assertEquals(3,first.failures().items().size());assertTrue(second.failures().items().isEmpty());
        assertEquals(3L,second.failures().total());assertTrue(Long.parseLong(first.failures().items().getFirst().sequence())>Long.parseLong(first.failures().items().getLast().sequence()));
        assertEquals("ENTERPRISE_HISTORY",first.scope());assertEquals("NATIVE_PERMISSION_AUTHENTICATION_FAILURES_V1",first.schemaVersion());
        for(var value:reads.read(ADMIN,1,20).failures().items()){
            assertEquals(phase,value.phase());assertTrue(value.latestAttempt());assertTrue(value.currentBatch());
            assertFalse(value.completedAt().isBefore(value.startedAt()));assertFalse(value.recordedAt().isBefore(value.completedAt()));
            assertEquals(phase.equals("AUTH_OBJECT_READ"),value.nativeObservedAt()==null);
        }
        assertEquals(rows,jdbc.queryForList("select * from enterprise_ai_native_permission_authentication_failure order by attempt_id"));
        assertFalse(JSON.write(first).contains("sk-never"));assertFalse(JSON.write(first).contains("private-native"));
        String attempt=rows.getFirst().get("attempt_id").toString();
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_permission_authentication_failure where attempt_id=?::uuid",attempt));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_permission_authentication_failure set phase='AUTH_OBJECT_READ' where attempt_id=?::uuid",attempt));
        assertCode("VALIDATION_ERROR",()->reads.read(ADMIN,0,20));
        assertCode("FORBIDDEN",()->reads.read(new EnterpriseActor(1,"user",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),1,20));
        // Recovery appends new evidence. It does not rewrite the original failure or report it as the latest attempt.
        failing.set(false);Thread.sleep(2100);for(int i=0;i<3;i++)gate.tick();
        assertEquals(3,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication where state='MATCHED'",Integer.class));
        assertTrue(reads.read(ADMIN,1,20).failures().items().stream().noneMatch(org.dromara.web.enterprise.model.NativeModelPermissionFailureReadService.Failure::latestAttempt));
        assertEquals(rows,jdbc.queryForList("select * from enterprise_ai_native_permission_authentication_failure order by attempt_id"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("insert into enterprise_ai_native_permission_authentication_failure(attempt_id,phase) select id,'AUTH_OBJECT_READ' from enterprise_ai_native_permission_authentication where state='MATCHED' limit 1"));
        assertEquals(0,sends.get());verify(api,never()).generate(any(),any());
    }
    @Test void permissionEffectivenessCurrentBatchAndActualIngressMustStillMatchAtUse() throws Exception {
        var f=effectiveFixture();for(int i=0;i<3;i++)f.gate().tick();prepare();f.ingress().publishParent();
        assertCode("NATIVE_DIRECT_INGRESS_UNAVAILABLE",this::prepare);assertEquals(0,sends.get());
        changePermission(true);f.sync().permissions().calculatePending().orElseThrow();assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",this::prepare);
        assertEquals(3,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication where state='MATCHED'",Integer.class));
    }
    @Test void permissionEffectivenessExpiredAuthenticationCannotBeRenewedByMetadataRead() throws Exception {
        var f=effectiveFixture();for(int i=0;i<3;i++)f.gate().tick();var key=prepare();var issued=prepare();service.execute(issued.id());
        var write=f.sync().journal().current(102).orElseThrow();
        jdbc.update("insert into enterprise_ai_native_permission_authentication(id,team_write_id) values(?::uuid,?::uuid)",uuid(),write.id());
        Thread.sleep(10100);
        assertNotNull(resolver.resolve(1));assertEquals("ISSUING",service.get(key.id()).state());
        assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",this::prepare);
        assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",()->service.execute(key.id()));assertEquals("ISSUING",service.get(key.id()).state());
        assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",()->service.claim(issued.deliveryId(),lease.sessionRef(),lease.executionInstanceId(),(metadata,material)->fail("Expired evidence delivered Key")));
        assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,issued.deliveryId()));assertEquals(1,sends.get());
    }
    @Test void permissionEffectivenessRestoredGrantWaitsForOriginalPermissionKeyCleanup() throws Exception {
        var f=effectiveFixture();for(int i=0;i<3;i++)f.gate().tick();var key=prepare();service.execute(key.id());
        changePermission(false);f.sync().permissions().calculatePending().orElseThrow();assertEquals("REVOKED",service.get(key.id()).state());
        changePermission(true);f.sync().permissions().calculatePending().orElseThrow();for(int i=0;i<3;i++)f.sync().sync().tick();
        for(int i=0;i<3;i++)f.gate().tick();assertCode("NATIVE_PERMISSION_NOT_EFFECTIVE",this::prepare);
        assertEquals("CONFIRMED",service.reconcile(key.id()).cleanupState());assertNotNull(prepare());assertEquals(1,sends.get());
    }
    @Test void permissionEffectivenessBeforeCommitFailureRollsBackIntentAndLeavesOriginalCleanupAvailable() throws Exception {
        var f=effectiveFixture();for(int i=0;i<3;i++)f.gate().tick();var key=prepare();service.execute(key.id());
        var ingress=spy(f.ingress().ingress);var calls=new AtomicInteger();
        doAnswer(call->{if(calls.incrementAndGet()>1)throw new EnterpriseException("NATIVE_DIRECT_INGRESS_UNAVAILABLE",409,"explicit source change before commit");call.callRealMethod();return null;}).when(ingress).requireCurrentCommit(any());
        var gate=new org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService(store,JSON,f.ingress().channels,ingress);
        resolver=new NativeKeyBindingResolver(store,subjects,gate);service=coordinator();
        assertCode("NATIVE_DIRECT_INGRESS_UNAVAILABLE",this::prepare);assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
        assertEquals("REVOKED",service.revoke(key.id()).state());assertEquals("CONFIRMED",service.reconcile(key.id()).cleanupState());assertEquals(1,sends.get());
    }
    @Test void permissionStatusMissingProjectionDoesNotCalculateOrContactNativeServices(){
        var reads=new NativeModelPermissionReadService(store);clearInvocations(api,copies);
        var before=permissionStatusRows();var value=reads.read(ADMIN,"ENTERPRISE","1");
        assertEquals("MISSING",value.projection().sourceState());assertNull(value.projection().batchId());assertNull(value.projection().subjectModelCount());
        assertEquals("UNVERIFIED",value.fleetState());assertNull(value.confirmedVersions());assertNull(value.confirmedDigest());
        assertTrue(value.blockedReasons().contains("PERMISSION_PROJECTION_MISSING"));assertEquals(before,permissionStatusRows());verifyNoInteractions(api,copies);
    }
    @Test void permissionStatusCurrentSourceIsNotNativeWriteOrFleetEffectiveness() throws Exception {
        var fixture=permissionSyncFixture();var batch=fixture.permissions().calculatePending().orElseThrow();
        var reads=new NativeModelPermissionReadService(store);clearInvocations(api,copies);var before=permissionStatusRows();
        var value=reads.read(ADMIN,"USER","1");
        assertEquals("NATIVE_PERMISSION_SYNC_V1",value.schemaVersion());assertEquals("CURRENT",value.projection().sourceState());assertEquals(batch.id(),value.projection().batchId());
        assertEquals(1,value.projection().subjectModelCount());assertEquals(value.source(),value.projection().versions());assertEquals(3,value.enterpriseTeams().total());assertEquals(3,value.enterpriseTeams().unplanned());
        assertEquals(0,value.enterpriseTeams().acknowledged());assertEquals("UNVERIFIED",value.fleetState());assertEquals("UNVERIFIED",value.qualificationState());assertNull(value.confirmedVersions());
        String publicJson=MAPPER.writeValueAsString(value);
        for(String privateField:List.of("team_id","organization_id","channel_digest","send_token","fingerprint","key_alias","sk-","delivery_id","dw-model-"))assertFalse(publicJson.contains(privateField),privateField);
        assertEquals(before,permissionStatusRows());verifyNoInteractions(api,copies);
    }
    @Test void permissionStatusAcknowledgedMatchedReadsStillDoNotConfirmFleetOrRetryWrites(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();for(int i=0;i<3;i++)fixture.sync().tick();
        clearInvocations(api,copies);var before=permissionStatusRows();var reads=new NativeModelPermissionReadService(store);
        for(int i=0;i<2;i++){
            var value=reads.read(ADMIN,"DEPARTMENT","102");assertEquals(3,value.enterpriseTeams().acknowledged());assertEquals(3,value.enterpriseTeams().readMatched());
            assertEquals("UNVERIFIED",value.fleetState());assertNull(value.confirmedVersions());assertNull(value.confirmedDigest());assertTrue(value.blockedReasons().contains("PERMISSION_FLEET_UNVERIFIED"));
        }
        assertEquals(3,fixture.posts().get());assertEquals(before,permissionStatusRows());verifyNoInteractions(api,copies);
    }
    @Test void permissionStatusRetainsOlderUnknownOriginalEvenWhenItsReadbackMatches(){
        var fixture=permissionSyncFixture();fixture.permissions().calculatePending().orElseThrow();fixture.journal().plan(PERMISSION_CHANNEL);
        var work=fixture.journal().claim(PERMISSION_CHANNEL).orElseThrow();var send=fixture.journal().start(work,PERMISSION_CHANNEL,PERMISSION_PROCESS).orElseThrow();
        assertTrue(fixture.journal().observe(work,permissionObservation(send.scope())));fixture.journal().release(work);
        var reads=new NativeModelPermissionReadService(store);var original=reads.read(ADMIN,"ENTERPRISE","1");
        assertEquals(1,original.enterpriseTeams().writeUnknown());assertEquals(1,original.enterpriseTeams().readMatched());assertEquals(0,original.enterpriseTeams().acknowledged());
        changePermission(false);fixture.permissions().calculatePending().orElseThrow();fixture.journal().plan(PERMISSION_CHANNEL);
        clearInvocations(api,copies);var value=reads.read(ADMIN,"ENTERPRISE","1");assertEquals(1,value.enterpriseTeams().previousUnresolvedWrites());assertEquals(1,value.enterpriseTeams().waitingForOriginalAck());
        assertEquals(3,value.enterpriseTeams().notStarted());assertTrue(value.blockedReasons().contains("PERMISSION_TEAM_WRITE_UNKNOWN"));assertEquals(0,fixture.posts().get());verifyNoInteractions(api,copies);
    }
    @Test void permissionStatusStaleProjectionRetainsOriginalVersionUntilNewCalculation(){
        var fixture=permissionSyncFixture();var batch=fixture.permissions().calculatePending().orElseThrow();changePermission(false);
        clearInvocations(api,copies);var before=permissionStatusRows();var value=new NativeModelPermissionReadService(store).read(ADMIN,"USER","1");
        assertEquals("STALE",value.projection().sourceState());assertEquals(batch.id(),value.projection().batchId());assertNotEquals(value.source(),value.projection().versions());
        assertEquals(1,value.projection().subjectModelCount());assertTrue(value.blockedReasons().contains("PERMISSION_PROJECTION_STALE"));assertEquals(before,permissionStatusRows());verifyNoInteractions(api,copies);
    }
    @Test void permissionStatusKeyCleanupKeepsEarlierBatchAndSeparatesUnsentTerminationFromDeletion(){
        var fixture=permissionSyncFixture();var sentKey=prepare();service.execute(sentKey.id());var unsent=prepare();
        changePermission(false);fixture.permissions().calculatePending().orElseThrow();var reads=new NativeModelPermissionReadService(store);
        var original=reads.read(ADMIN,"USER","1");assertEquals(2,original.enterpriseKeys().total());assertEquals(1,original.enterpriseKeys().pending());
        assertEquals(1,original.enterpriseKeys().terminatedBeforeSend());assertEquals(0,original.enterpriseKeys().deletionConfirmed());assertEquals("REVOKED",service.get(unsent.id()).state());
        changePermission(true);fixture.permissions().calculatePending().orElseThrow();clearInvocations(api,copies);
        var pending=reads.read(ADMIN,"DEPARTMENT","101");assertEquals(2,pending.enterpriseKeys().total());assertEquals(1,pending.enterpriseKeys().pending());verifyNoInteractions(api,copies);
        assertEquals("CONFIRMED",coordinator().reconcile(sentKey.id()).cleanupState());clearInvocations(api,copies);
        var cleaned=reads.read(ADMIN,"ENTERPRISE","1");assertEquals(0,cleaned.enterpriseKeys().pending());assertEquals(1,cleaned.enterpriseKeys().terminatedBeforeSend());assertEquals(1,cleaned.enterpriseKeys().deletionConfirmed());
        assertEquals("UNVERIFIED",cleaned.fleetState());verifyNoInteractions(api,copies);assertEquals(1,sends.get());
    }
    @Test void permissionStatusRequiresCurrentWebAdministratorAndStrictExistingSubject(){
        var reads=new NativeModelPermissionReadService(store);
        assertCode("FORBIDDEN",()->reads.read(new EnterpriseActor(1,"employee",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),"ENTERPRISE","1"));
        assertCode("WEB_SESSION_REQUIRED",()->reads.read(new EnterpriseActor(2,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP),"ENTERPRISE","1"));
        assertCode("VALIDATION_ERROR",()->reads.read(ADMIN,"ENTERPRISE","2"));assertCode("VALIDATION_ERROR",()->reads.read(ADMIN,"USER","01"));
        assertCode("NOT_FOUND",()->reads.read(ADMIN,"DEPARTMENT","999"));assertCode("NOT_FOUND",()->reads.read(ADMIN,"USER","999"));
        jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=2");assertCode("AUTH_REVOKED",()->reads.read(ADMIN,"ENTERPRISE","1"));
    }
    /** Exact persisted rows: a status refresh cannot advance calculation, write, revocation, delivery or audit. */
    private Map<String,List<Map<String,Object>>> permissionStatusRows(){
        var rows=new LinkedHashMap<String,List<Map<String,Object>>>();
        for(String table:List.of("enterprise_ai_native_permission_batch","enterprise_ai_native_permission_scope","enterprise_ai_native_permission_head",
            "enterprise_ai_native_permission_team_write","enterprise_ai_native_permission_key_revocation","enterprise_ai_native_credential","enterprise_ai_native_delivery",
            "enterprise_ai_native_credential_event","enterprise_ai_control_outbox","enterprise_audit"))rows.put(table,jdbc.queryForList("select * from "+table));
        return rows;
    }
    private record PermissionSyncFixture(NativeModelPermissionService permissions,NativeModelPermissionSyncRepository journal,NativeModelPermissionSyncService sync,
        Map<String,NativeModelAccessContract.TeamScope> nativeTeams,AtomicInteger posts) { }
    private PermissionSyncFixture permissionSyncFixture(){
        nativeSources("{\"missingFields\":[]}");readySubjects();var permissions=permissionService(true);var journal=new NativeModelPermissionSyncRepository(store,JSON);
        var states=new ConcurrentHashMap<String,NativeModelAccessContract.TeamScope>();var posts=new AtomicInteger();
        when(api.channelDigest()).thenReturn(PERMISSION_CHANNEL);
        when(api.teamPermissionWriterProcess()).thenReturn(PERMISSION_PROCESS);
        when(api.observeTrackedTeamModelAccess(anyString(),anyString(),anyString(),any())).thenReturn(new NativeV1AdminAdapter.TeamWriteReceipt("UNKNOWN",null,Instant.now()));
        jdbc.queryForList("select team_id,organization_id from enterprise_ai_native_subject where subject_type='DEPARTMENT'").forEach(row->{
            String team=row.get("team_id").toString(),org=row.get("organization_id").toString();states.put(team,new NativeModelAccessContract.TeamScope(team,org,List.of("dw-model-999-r1-p1")));});
        when(api.observeTeamModelAccess(anyString(),anyString())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return permissionObservation(states.get(call.getArgument(0)));});
        when(api.observeProcessTeamModelAccess(anyString(),anyString(),anyString())).thenAnswer(call->
            new NativeV1AdminAdapter.ProcessTeamModelAccessObservation(call.getArgument(0),api.observeTeamModelAccess(call.getArgument(1),call.getArgument(2))));
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());posts.incrementAndGet();var scope=call.<NativeModelAccessContract.TeamScope>getArgument(3);states.put(scope.teamId(),scope);return null;}).when(api).sendTrackedTeamModelAccess(anyString(),anyString(),anyString(),any());
        return new PermissionSyncFixture(permissions,journal,new NativeModelPermissionSyncService(journal,api),states,posts);
    }
    private static NativeV1AdminAdapter.TeamModelAccessObservation permissionObservation(NativeModelAccessContract.TeamScope scope){
        return new NativeV1AdminAdapter.TeamModelAccessObservation(scope.teamId(),scope.organizationId(),scope.routes(),scope.blocked(),Instant.now());
    }
    private NativeModelPermissionService permissionService(boolean allow){
        store.setOrganizationListeners(List.of(new AiControlService(jdbc)));changePermission(allow);
        return new NativeModelPermissionService(store,new ModelGrantPolicy(store,JSON,List.of(target->List.of())),new NativeModelPermissionRepository(store,JSON));
    }
    /** Local qualification and explicit grant fixtures; production calculation/revocation/cleanup transactions are exercised. */
    private void changePermission(boolean allow){store.tx(()->{store.lockInstance();
        jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=30");jdbc.update("update enterprise_ai_model set enabled=true where id=200");
        jdbc.update("insert into enterprise_ai_model_grant(subject_type,subject_id,allow_mode,version) values('ENTERPRISE',1,'EXPLICIT',1) on conflict(subject_type,subject_id) do update set version=enterprise_ai_model_grant.version+1");
        jdbc.update("delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE' and subject_id=1");
        if(allow)jdbc.update("insert into enterprise_ai_model_grant_item(subject_type,subject_id,model_id,permission) values('ENTERPRISE',1,200,'ALLOW')");
        new AiControlService(jdbc).change("GRANT_CHANGED","ENTERPRISE",1,jdbc.queryForObject("select version from enterprise_ai_model_grant where subject_type='ENTERPRISE' and subject_id=1",Long.class),true,false);return null;
    });}
    private GatewayCredentialService.Metadata prepare(){return service.prepare(uuid(),uuid(),binding,lease.id(),Protocol.RESPONSES);}
    private void readySubjects(){for(var subject:Subject.values()){
        if(subject==Subject.ORGANIZATION)ready(subject,1,new BigDecimal("100"));
        if(subject==Subject.DEPARTMENT)for(long id:List.of(100L,101L,102L))ready(subject,id,null);
        if(subject==Subject.USER)ready(subject,1,null);
    }}
    private void ready(Subject type,long id,BigDecimal amount){var plan=subjects.plan(ADMIN,uuid(),type,id,amount,"明确的原生主体测试夹具");assertEquals("VERIFIED",subjects.provision(ADMIN,plan.id()).state());}
    private void nativeSources(){nativeSources("{}");}
    private void nativeSources(String priceSnapshot){var credential=providerCredential();store.tx(()->{
        jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(12,200,2,1,'CNY',clock_timestamp(),?::jsonb,'LITELLM_NATIVE')",priceSnapshot);
        jdbc.update("insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency) values(200,1,2,?::uuid,'dw-model-200-r1-p2','synthetic','1',repeat('a',64),repeat('b',64),'{\"price\":1}'::jsonb,'CNY')",uuid());
        new NativeModelCredentialReferences(store).bind(200,1,2,credential);
        jdbc.update("update enterprise_ai_model set active_revision=1,active_price_revision=2 where id=200");return null;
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
        var digest=new CommandDigest(MAPPER,"outer","outer:"+key);var metadata=new NativeProviderCredentialQueryService(store);
        var impacts=new AiImpactService(store,JSON,digest,List.of(new ProviderCredentialImpactSource(store,JSON,new AiCatalogPolicy("api.deepseek.com","CNY"),metadata)));
        var credentials=new HistoricalNativeProviderCredentialServiceFixture(store,JSON,sessions,impacts,operations,new NativeSecretContentHmac("native-fixture","native-fixture:"+key),intents,beans.getBeanProvider(NativeCredentialApiAdapter.class));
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
    private void migrate(){var result=shell("POSTGRES_HOST=/var/run/postgresql POSTGRES_USER=native_execution POSTGRES_DB="+database+" bash /opt/enterprise-database/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new AssertionError(failure);}}
    private static GenericContainer<?> local(GenericContainer<?> value,int port){return value.withExposedPorts(port).withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(port))));}
    private static String uuid(){return UUID.randomUUID().toString();}
    private static void assertCode(String code,Runnable action){assertEquals(code,assertThrows(EnterpriseException.class,action::run).code());}
}

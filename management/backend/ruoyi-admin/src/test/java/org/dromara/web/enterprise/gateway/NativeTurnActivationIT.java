package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.execution.*;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.model.*;
import org.redisson.Redisson;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.redisson.config.Config;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.support.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.math.BigDecimal;
import java.nio.file.Path;
import java.nio.file.Files;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.dromara.web.enterprise.gateway.GatewayRequestHoldStore.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;

/** Actual PG, catalog/grants, preparation, native subject ownership, signatures and TLS pins. Positive runtime/price/native API evidence is an explicit fixture, never enterprise acceptance. */
@Tag("integration") @Testcontainers
class NativeTurnActivationIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    private static final String NATIVE_AUTHENTICATION_FIXTURE_KEY="sk-explicit-prepared-native-authentication-fixture";
    private static final JsonMapper MAPPER=JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build();
    private static final AiJson JSON=new AiJson(MAPPER);
    private static final EnterpriseActor ADMIN=new EnterpriseActor(2,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withCommand(Boolean.getBoolean("daswork.native.postgres-planning-profile")?new String[]{"postgres","-c","shared_preload_libraries=pg_stat_statements","-c","pg_stat_statements.track=all","-c","pg_stat_statements.track_planning=on"}:new String[]{"postgres"})
        .withEnv("POSTGRES_DB","turn_activation").withEnv("POSTGRES_USER","turn_activation").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @Container static final GenericContainer<?> replacementRedis=new GenericContainer<>("redis:7.4-alpine").withExposedPorts(6379).withCommand("redis-server","--requirepass",PASSWORD);
    private static RedissonClient replacementCache;
    private static DeploymentTestTls tls;
    private com.zaxxer.hikari.HikariDataSource data;private EnterpriseStore store;private JdbcTemplate jdbc;private KeyPair signingKey;
    private NativeKeyBindingResolver keyBindings;private GatewayCredentialOwnership gatewayOwner;
    private GatewayServiceIdentity identities;private GatewayServiceIdentity.Principal principal;
    private DesktopPreparedCredentialFixture.Prepared prepared;private HistoricalGatewayRequestHoldFixture holds;
    private HistoricalNativeTurnActivationFixture activation;private DesktopModelCatalogService catalog;private EnterpriseSessions sessions;
    private final Map<String,Owner> owners=new ConcurrentHashMap<>();
    private final AtomicReference<HistoricalNativeTurnActivationFixture.Receipt> receipt=new AtomicReference<>();
    private Runnable afterActivation=()->{};
    private int originalFixtureKeySeconds=240;
    private int firstReplacementFixtureKeySeconds=300;
    private org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService permissionGate;
    @org.junit.jupiter.api.io.TempDir Path permissionIngressRoot;
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);tls=new DeploymentTestTls();
        var config=new Config();config.setCodec(StringCodec.INSTANCE);config.useSingleServer().setAddress("redis://"+replacementRedis.getHost()+":"+replacementRedis.getMappedPort(6379)).setPassword(PASSWORD).setConnectionMinimumIdleSize(1).setConnectionPoolSize(4).setRetryAttempts(0).setTimeout(2000);replacementCache=Redisson.create(config);
    }
    @AfterAll static void cleanup() throws Exception {if(tls!=null)tls.close();if(replacementCache!=null)replacementCache.shutdown(0,2,TimeUnit.SECONDS);}
    @BeforeEach void setup(TestInfo test) throws Exception {
        replacementCache.getKeys().deleteByPattern("enterprise:ai-native-delivery:*");
        boolean business=test.getTestMethod().orElseThrow().getName().startsWith("business");
        if(test.getTestMethod().orElseThrow().getName().contains("AfterOriginalExpiry")||test.getTestMethod().orElseThrow().getName().contains("RegistrationNativeKeyCeiling"))originalFixtureKeySeconds=30;
        if(test.getTestMethod().orElseThrow().getName().contains("AfterParentExpiry"))firstReplacementFixtureKeySeconds=30;
        String database="turn_"+uuid().replace("-","");
        assertEquals(0,postgres.execInContainer("createdb","-U","turn_activation",database).getExitCode());
        var migrated=postgres.execInContainer("bash","-c","POSTGRES_HOST=/var/run/postgresql POSTGRES_USER=turn_activation POSTGRES_DB="+database+" bash /opt/enterprise-database/migrate.sh");assertEquals(0,migrated.getExitCode(),migrated.getStderr());
        // Match the production Hikari lifecycle; opening a cold PG backend for every read discards function plans.
        data=new com.zaxxer.hikari.HikariDataSource();data.setJdbcUrl("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/"+database);
        data.setUsername("turn_activation");data.setPassword(PASSWORD);data.setMinimumIdle(1);data.setMaximumPoolSize(4);data.setConnectionTimeout(5000);
        String testName=test.getTestMethod().orElseThrow().getName();
        javax.sql.DataSource observedData=testName.contains("QueryObservation")?new NativeDiagnosticJdbcObservation(data,true,testName.contains("Buffer")?2:2048):data;
        jdbc=new JdbcTemplate(observedData);store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(observedData),new CommandDigest(MAPPER,"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])));
        if(Boolean.getBoolean("daswork.native.postgres-planning-profile"))jdbc.execute("create extension pg_stat_statements");
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','企业','ROOT'),(101,100,'0,100','父部门','PARENT'),(102,101,'0,100,101','当前部门','LEAF')");
        jdbc.update("update enterprise_instance set root_dept_id=100,state='READY' where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,dept_id) values(2,'fixture.admin','管理员','ACTIVE',100),(42,'prepared.credential.fixture','员工','ACTIVE',102)");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 2,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 42,role_id from sys_role where role_key='EMPLOYEE'");
        NativeGatewayFixture.setup(store,JSON);var nativeCredential=providerCredential();
        var price=new NativeModelCatalogContracts.PriceView(VERSION,ExecutionBackend.LITELLM_DB_API,"12","200","2","1","CNY","explicit-fixture","1","a".repeat(64),"FIXTURE","b".repeat(64),List.of(),List.of(),Instant.now().minusSeconds(1).toString(),"EXPLICIT_TEST_ONLY",List.of(),null);
        store.tx(()->{
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(12,200,2,1,'CNY',clock_timestamp(),?::jsonb,'LITELLM_NATIVE')",JSON.write(price));
            jdbc.update("insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency) values(200,1,2,?::uuid,'dw-model-200-r1-p2','explicit-fixture','1',repeat('a',64),repeat('b',64),'{\"price\":1}'::jsonb,'CNY')",uuid());
            new NativeModelCredentialReferences(store).bind(200,1,2,nativeCredential);
            jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=30");
            jdbc.update("update enterprise_ai_model set enabled=true,active_revision=1,active_price_revision=2 where id=200");return null;
        });
        jdbc.update("insert into enterprise_ai_model_grant(subject_type,subject_id,allow_mode,version) values('ENTERPRISE',1,'EXPLICIT',1)");
        jdbc.update("insert into enterprise_ai_model_grant_item(subject_type,subject_id,model_id,permission) values('ENTERPRISE',1,200,'ALLOW')");
        var api=mock(NativeV1AdminAdapter.class);
        when(api.observeBudget(any(),any())).thenAnswer(call->{Subject subject=call.getArgument(0);String id=call.getArgument(1);var row=jdbc.queryForMap("select * from enterprise_ai_native_subject where native_id=?",id);return new NativeV1AdminAdapter.BudgetObservation(subject,id,(String)row.get("budget_id"),(BigDecimal)row.get("initial_limit"),EnterpriseStore.instant(row.get("initial_reset_at")),"1mo",null,Presence.SOURCE_UNAVAILABLE,Instant.now());});
        var subjects=new NativeSubjectService(store,JSON,api);
        for(var item:List.of(Map.entry(Subject.ORGANIZATION,1L),Map.entry(Subject.DEPARTMENT,100L),Map.entry(Subject.DEPARTMENT,101L),Map.entry(Subject.DEPARTMENT,102L),Map.entry(Subject.USER,42L))){var plan=subjects.plan(ADMIN,uuid(),item.getKey(),item.getValue(),item.getKey()==Subject.ORGANIZATION?new BigDecimal("100"):null,"明确的内部测试来源");assertEquals("VERIFIED",subjects.provision(ADMIN,plan.id()).state());}
        signingKey=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();identities=new GatewayServiceIdentity(store);String pin=ExecutionProof.hash(tls.certificate("worker").getEncoded());store.tx(()->{identities.register(new GatewayServiceIdentity.Registration("hold-fixture","gateway-fixture",pin));return null;});principal=identities.authenticate(tls.certificate("worker"));
        permissionGate=mock(org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService.class);keyBindings=new NativeKeyBindingResolver(store,subjects,permissionGate);gatewayOwner=new GatewayCredentialOwnership(store,"hold-fixture","https://native.fixture.invalid","e".repeat(64));
        String method=test.getTestMethod().orElseThrow().getName();
        prepared=DesktopPreparedCredentialFixture.prepare(store,JSON,method.contains("LeaseCeiling")?900:240,method.contains("V2SentDeadlineActiveTimeExpiry")?"10":method.contains("ContinuationActiveTime")?"30":method.contains("LeaseCeiling")?"600":"120",signingKey,keyBindings,gatewayOwner,
            method.contains("ContinuationCallLimit")||method.contains("AtomicAdmissionLastSlot")?"1":"3",method.contains("ContinuationCallLimit")?"9":method.startsWith("businessSuccessorChain")?"3":"2",method.startsWith("businessGoal")||method.startsWith("businessAtomicAdmissionGoal")||method.startsWith("businessV2SentGoal")?"GOAL":null);
        if(method.startsWith("businessActualAtomicV2Sent"))issueAndClaimMetadata("sk-explicit-unused-prewarm-fixture");
        else if(!method.startsWith("businessRetirementUnsent")&&!method.startsWith("businessRetirementDelivery")&&!test.getTestMethod().orElseThrow().getName().startsWith("businessSignedCredential")&&!test.getTestMethod().orElseThrow().getName().startsWith("businessLifecycleUnsentCredential")&&!test.getTestMethod().orElseThrow().getName().startsWith("businessClosureUnissued"))issueAndClaimMetadata();
        sessions=new EnterpriseSessions(store);catalog=new DesktopModelCatalogService(store,sessions,new ModelGrantPolicy(store,JSON,List.of(binding->List.of())),JSON);
        activation=new HistoricalNativeTurnActivationFixture(store,sessions,new ExecutionInstanceService(store,sessions),new ExecutionAdmissionPolicy("TRUSTED_MAIN_V1"),catalog,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").currentService(),JSON);
        
        if(business)store.tx(()->{catalog.currentCommit(sessions.requireDesktopOriginCommit(42,1,prepared.session()));return null;});
        holds=new HistoricalGatewayRequestHoldFixture(store,JSON,identities,new Authority(){
            @Override public Owner currentCommit(String credentialId,String logicalRequestId,Phase phase){return owners.get(logicalRequestId);}
            @Override public void confirmTurnCommit(Hold confirmed){receipt.set(activation.activateCommit(confirmed));afterActivation.run();}
            @Override public void requireDispatchCommit(Hold confirmed){activation.requireDispatchCommit(confirmed);}
        });
    }
    @AfterEach void closeConnections(){if(data!=null)data.close();}
    /** Login transport is an explicit fixture; the original session, proof, gateway ownership and all reads are real PG. */
    private NativeThreadBootstrapService businessBootstrap(String inference){return businessBootstrap(inference,"NATIVE_REQUEST_HOLD_STORE_V1");}
    private NativeThreadBootstrapService businessBootstrap(String inference,String profile){
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
        return new NativeThreadBootstrapService(store,main,new ExecutionInstanceService(store,main),gatewayOwner,inference,profile);
    }
    private NativeThreadBootstrapService.Input businessBootstrapInput(){return new NativeThreadBootstrapService.Input(1,uuid(),uuid(),prepared.instance());}
    @Test void businessPreparedAuthorizationKeepsCallerPlannerAndRejectsRevokedSession(){
        store.tx(()->{
            jdbc.execute("set local join_collapse_limit=8");
            assertTrue(jdbc.queryForObject("select enterprise_ai_prepared_credential_source_is_current(?::uuid)",Boolean.class,prepared.binding()));
            assertEquals("8",jdbc.queryForObject("show join_collapse_limit",String.class));
            jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
            assertFalse(jdbc.queryForObject("select enterprise_ai_prepared_credential_source_is_current(?::uuid)",Boolean.class,prepared.binding()));
            assertEquals("8",jdbc.queryForObject("show join_collapse_limit",String.class));return null;
        });
    }
    /** Opt-in local planner diagnosis. Retains timings and aggregate plan facts, never SQL or parameters. */
    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.authorization-profile",matches="true")
    void businessAuthorizationPlanObservation() throws Exception {
        String body=jdbc.queryForObject("select prosrc from pg_proc where oid='enterprise_ai_prepared_credential_source_is_current(uuid)'::regprocedure",String.class);
        assertNotNull(body);
        String query=body.replaceAll("\\bbinding\\b","'"+prepared.binding()+"'::uuid");
        var observations=new ArrayList<Map<String,Object>>();
        for(String jit:List.of("on","off"))for(String collapse:List.of("8","1"))store.tx(()->{
            jdbc.execute("set local jit="+jit);jdbc.execute("set local join_collapse_limit="+collapse);
            var plan=JSON.read(jdbc.queryForObject("explain (analyze,format json) "+query,String.class),List.class);
            var summary=JSON.map(plan.getFirst());var record=new LinkedHashMap<String,Object>();
            record.put("jit",jit);record.put("joinCollapseLimit",collapse);
            record.put("planningMillis",summary.get("Planning Time"));record.put("executionMillis",summary.get("Execution Time"));
            record.put("jitSummary",summary.get("JIT"));
            var calls=new ArrayList<Long>();
            for(int i=0;i<5;i++){
                long started=System.nanoTime();
                assertTrue(jdbc.queryForObject("select enterprise_ai_prepared_credential_source_is_current(?::uuid)",Boolean.class,prepared.binding()));
                calls.add(TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-started));
            }
            record.put("functionMillis",calls);observations.add(record);return null;
        });
        java.nio.file.Files.writeString(Path.of("target/native-authorization-plan-observation.json"),JSON.write(Map.of("observations",observations)));
    }
    @Test void businessBootstrapReadsCurrentNonSecretConfigurationWithoutAnyNativeEffect(){
        var source=businessBootstrap("https://inference.fixture.invalid/v1");var input=businessBootstrapInput();
        var tables=List.of("enterprise_ai_task","enterprise_ai_generation","enterprise_ai_generation_preparation","enterprise_ai_native_credential","enterprise_ai_credential_control_receipt","enterprise_ai_native_credential_gateway","enterprise_ai_native_request_hold","enterprise_ai_native_turn_activation","enterprise_ai_execution_instance");
        var before=new LinkedHashMap<String,String>();tables.forEach(table->before.put(table,all(table)));
        var config=source.current(input);
        assertEquals(NativeThreadBootstrapService.PROFILE,config.get("profile"));assertEquals(input.creationOperationId(),config.get("creationOperationId"));assertEquals(input.clientTaskId(),config.get("clientTaskId"));
        assertEquals(prepared.instance(),config.get("executionInstanceId"));assertEquals(prepared.session(),config.get("sessionRef"));assertEquals("42",config.get("subjectId"));assertEquals("1",config.get("authVersion"));
        assertEquals(ExecutionProof.hash(signingKey.getPublic().getEncoded()),config.get("proofKeyFingerprint"));
        assertEquals("hold-fixture",config.get("serviceId"));assertEquals("gateway-fixture",config.get("gatewayId"));assertEquals("https://inference.fixture.invalid/v1",config.get("inferenceBaseUrl"));
        assertEquals("responses",config.get("wireApi"));assertEquals("daswork_enterprise",config.get("providerId"));
        for(String flag:List.of("requiresOpenaiAuth","supportsWebsockets","runtimeQualified","executionAuthorized"))assertEquals(false,config.get(flag));
        assertEquals(true,config.get("requiresExplicitModelAtTurnStart"));assertEquals(0,config.get("requestMaxRetries"));assertEquals(0,config.get("streamMaxRetries"));
        for(String secret:List.of("adminOrigin","adminCertificateFingerprint","key","command","modelId","nativeThreadId","signature"))assertFalse(config.containsKey(secret));
        Instant issued=Instant.parse(config.get("issuedAt").toString()),expires=Instant.parse(config.get("expiresAt").toString());assertEquals(60,Duration.between(issued,expires).toSeconds());
        tables.forEach(table->assertEquals(before.get(table),all(table),table));assertEquals("PREPARED",generation());
    }
    @Test void businessBootstrapV2ExplicitlySelectsTheRequestContractAndRejectsLegacyGuessing(){
        var old=businessBootstrapInput();var input=new NativeThreadBootstrapService.Input(2,old.creationOperationId(),old.clientTaskId(),old.executionInstanceId());
        String task=all("enterprise_ai_task"),keys=all("enterprise_ai_native_credential"),holds=all("enterprise_ai_native_request_hold");
        for(String profile:List.of("NATIVE_REQUEST_HOLD_STORE_V1","NATIVE_REQUEST_ATOMIC_ADMISSION_V2")){
            var service=businessBootstrap("https://inference.fixture.invalid/v1",profile);var result=service.current(input);
            assertEquals(2,result.get("schemaVersion"));assertEquals("NATIVE_THREAD_BOOTSTRAP_CONFIG_V2",result.get("profile"));
            assertEquals(profile,result.get("requestAdmissionProfile"));assertEquals(input.creationOperationId(),result.get("creationOperationId"));
            assertEquals(false,result.get("executionAuthorized"));assertEquals(false,result.get("runtimeQualified"));
            if(profile.endsWith("V2"))assertEquals("NATIVE_BOOTSTRAP_CONFIG_UNAVAILABLE",assertThrows(EnterpriseException.class,()->service.current(old)).code());
            else assertFalse(service.current(old).containsKey("requestAdmissionProfile"));
        }
        assertEquals(task,all("enterprise_ai_task"));assertEquals(keys,all("enterprise_ai_native_credential"));assertEquals(holds,all("enterprise_ai_native_request_hold"));
        assertEquals(0L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void businessBootstrapRejectsUnknownRequestAdmissionProfiles(){
        for(String value:Arrays.asList(null,"","V2"," NATIVE_REQUEST_ATOMIC_ADMISSION_V2","NATIVE_REQUEST_REGISTRATION_V2"))
            assertEquals("NATIVE_BOOTSTRAP_CONFIG_UNAVAILABLE",assertThrows(EnterpriseException.class,()->businessBootstrap("https://inference.fixture.invalid/v1",value)).code());
    }
    @Test void businessBootstrapHasNoTaskOrCredentialCreationPrerequisite(){
        // A fresh Main creation intent has no task yet; existing fixture rows are unrelated to that intent.
        var input=businessBootstrapInput();assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_desktop_task_owner where operation_id=?::uuid",Long.class,input.creationOperationId()));
        var config=businessBootstrap("https://inference.fixture.invalid:9443/v1").current(input);
        assertEquals(input.creationOperationId(),config.get("creationOperationId"));assertEquals("https://inference.fixture.invalid:9443/v1",config.get("inferenceBaseUrl"));
    }
    /** A fresh short-lived origin uses the same actual immutable session/proof insertion contracts. No expiry is rewritten. */
    private void businessBootstrapFreshOrigin(long seconds){
        String session=uuid(),instance=uuid(),challenge=uuid(),key=Base64.getEncoder().encodeToString(signingKey.getPublic().getEncoded());
        store.tx(()->{
            jdbc.update("with moment as materialized(select clock_timestamp() now) insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,credential_generation,purpose,issued_at,expires_at) select ?::uuid,1,?,42,1,0,'NORMAL',now,now+(?*interval '1 second') from moment",session,ExecutionProof.hash(uuid().getBytes(java.nio.charset.StandardCharsets.US_ASCII)),seconds);
            jdbc.update("with moment as materialized(select clock_timestamp() now) insert into enterprise_ai_execution_challenge(id,session_ref,request_id,execution_instance_id,public_key,key_fingerprint,nonce,issued_at,expires_at) select ?::uuid,?::uuid,?::uuid,?::uuid,?,?,?,now,now+interval '1 second' from moment",challenge,session,uuid(),instance,key,ExecutionProof.fingerprint(key),"b".repeat(64));
            jdbc.update("update enterprise_ai_execution_challenge set consumed_at=clock_timestamp() where id=?::uuid",challenge);
            jdbc.update("insert into enterprise_ai_execution_instance(id,challenge_id,session_ref,public_key,key_fingerprint,registered_at,expires_at) select c.execution_instance_id,c.id,c.session_ref,c.public_key,c.key_fingerprint,c.consumed_at,s.expires_at from enterprise_ai_execution_challenge c join enterprise_ai_desktop_session s on s.ref=c.session_ref where c.id=?::uuid",challenge);
            return null;
        });
        prepared=new DesktopPreparedCredentialFixture.Prepared(prepared.task(),session,instance,prepared.binding(),prepared.lease(),prepared.credential(),prepared.delivery());
    }
    @Test void businessBootstrapCapsObservationAtTheOriginalSessionAndProofExpiry(){
        businessBootstrapFreshOrigin(20);
        var proofEnd=jdbc.queryForObject("select expires_at from enterprise_ai_execution_instance where id=?::uuid",Timestamp.class,prepared.instance()).toInstant();
        var config=businessBootstrap("https://inference.fixture.invalid/v1").current(businessBootstrapInput());
        assertEquals(proofEnd,Instant.parse(config.get("expiresAt").toString()));
    }
    @Test void businessBootstrapRejectsAProofBelongingToAnotherActualSession(){
        String foreignInstance=prepared.instance();businessBootstrapFreshOrigin(20);var input=businessBootstrapInput();
        assertThrows(EnterpriseException.class,()->businessBootstrap("https://inference.fixture.invalid/v1").current(new NativeThreadBootstrapService.Input(1,input.creationOperationId(),input.clientTaskId(),foreignInstance)));
    }
    @Test void businessBootstrapRejectsMissingOrUnsafeInferenceConfiguration(){
        for(String target:List.of("","http://inference.fixture.invalid/v1","https://user:secret@inference.fixture.invalid/v1","https://inference.fixture.invalid/v1?x=1","https://inference.fixture.invalid/v1#frag","https://inference.fixture.invalid/","https://inference.fixture.invalid/v1/","https://inference.fixture.invalid:443/v1","https://INFERENCE.fixture.invalid/v1","https://inference.fixture.invalid/%76%31","https://inference.fixture.invalid:0/v1","https://inference.fixture.invalid:65536/v1")){
            var failure=assertThrows(EnterpriseException.class,()->businessBootstrap(target).current(businessBootstrapInput()),target);assertEquals("NATIVE_BOOTSTRAP_CONFIG_UNAVAILABLE",failure.code());
        }
        assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals("PREPARED",generation());
    }
    @Test void businessBootstrapRejectsUnknownOrExpiredMainProof() throws Exception {
        var source=businessBootstrap("https://inference.fixture.invalid/v1");var input=businessBootstrapInput();
        assertThrows(EnterpriseException.class,()->source.current(new NativeThreadBootstrapService.Input(1,input.creationOperationId(),input.clientTaskId(),uuid())));
        businessBootstrapFreshOrigin(2);var expiredSource=businessBootstrap("https://inference.fixture.invalid/v1");
        Thread.sleep(2100);
        assertThrows(EnterpriseException.class,()->expiredSource.current(businessBootstrapInput()));assertEquals(0L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void businessBootstrapRejectsRevokedSession(){
        var source=businessBootstrap("https://inference.fixture.invalid/v1");jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
        assertThrows(EnterpriseException.class,()->source.current(businessBootstrapInput()));assertEquals(0L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void businessBootstrapRejectsChangedAccountAuthenticationVersion(){
        var source=businessBootstrap("https://inference.fixture.invalid/v1");jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=42");
        assertThrows(EnterpriseException.class,()->source.current(businessBootstrapInput()));assertEquals(0L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void businessBootstrapRejectsRevokedGatewayOrMissingOriginalAdminOwner(){
        var source=businessBootstrap("https://inference.fixture.invalid/v1");store.tx(()->{identities.revoke("hold-fixture");return null;});
        assertEquals("NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE",assertThrows(EnterpriseException.class,()->source.current(businessBootstrapInput())).code());
        gatewayOwner=new GatewayCredentialOwnership(store,"hold-fixture","","");
        assertEquals("NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE",assertThrows(EnterpriseException.class,()->businessBootstrap("https://inference.fixture.invalid/v1").current(businessBootstrapInput())).code());
    }
    @Test void businessBootstrapRejectsMalformedCreationIdentity(){
        var source=businessBootstrap("https://inference.fixture.invalid/v1");var input=businessBootstrapInput();
        for(String id:Arrays.asList(null,"","1-1-1-1-1",uuid().toUpperCase(Locale.ROOT))){
            assertEquals("VALIDATION_ERROR",assertThrows(EnterpriseException.class,()->source.current(new NativeThreadBootstrapService.Input(1,id,input.clientTaskId(),input.executionInstanceId()))).code());
        }
        assertThrows(EnterpriseException.class,()->source.current(new NativeThreadBootstrapService.Input(3,input.creationOperationId(),input.clientTaskId(),input.executionInstanceId())));
        assertThrows(EnterpriseException.class,()->source.current(null));
    }
    /** Uses the production authority; native subject/price and external Key provisioning remain explicit fixtures. */
    @Test void businessAuthorityUsesRealPgScopeAndMainConfirmationWithoutIndependentProof(){
        businessAuthority();Hold held=businessObserve(uuid());assertNull(held.owner().processGeneration());
        assertTrue(JSON.write(held.owner()).contains("\"processGeneration\":null"));
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
        var desktop=new HistoricalDesktopRequestHoldServiceFixture(store,main,new ExecutionInstanceService(store,main),holds);
        assertEquals("CONFIRMED",desktop.confirm(held.id(),sign(held,signingKey)).get("state"));
        assertEquals("RUNNING",generation());assertTrue(holds.claim(principal,held.id()).maySend());
        assertFalse(holds.claim(principal,held.id()).maySend());assertEquals(1L,count("enterprise_ai_native_turn_activation"));
        assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_request\')",String.class));assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_attempt\')",String.class));
    }
    @Test void businessAuthorityRetainsFirstSignedVersionAndCountsEachHttpRequestOnce(){
        businessAuthority();String logical=uuid();Hold first=businessObserve(logical);confirm(first);
        assertTrue(holds.claim(principal,first.id()).maySend()); // A consumed send cannot age out of the task counters.
        Hold retained=businessObserve(logical);assertEquals(first.id(),retained.id());assertEquals(first.owner(),retained.owner());
        Hold second=businessObserve(uuid());assertEquals(Long.toString(Long.parseLong(first.owner().taskVersion())+1),second.owner().taskVersion());
        assertEquals(first.id(),businessObserve(logical).id()); // Both slots are occupied; original lookup charges no third slot.
        assertThrows(EnterpriseException.class,()->businessObserve(uuid()));assertEquals(2L,count("enterprise_ai_native_request_hold"));
        assertFalse(holds.claim(principal,first.id()).maySend());
    }
    private HistoricalDesktopTaskServiceFixture deadlineTasks(){var main=continuationMain();return new HistoricalDesktopTaskServiceFixture(store,main,new ExecutionInstanceService(store,main),new HistoricalTaskExecutionLimitFixture(store,"999","999","999"));}
    @Test void businessDeadlineReadIsStableReadOnlyAndNeverAdoptsConfigurationChanges() throws Exception {
        var service=deadlineTasks();String generations=all("enterprise_ai_generation"),pointer=all("enterprise_ai_task_execution_pointer"),policy=all("enterprise_ai_task_execution_limit");
        var first=service.executionDeadline(prepared.task());Thread.sleep(25);var second=deadlineTasks().executionDeadline(prepared.task());
        var opened=jdbc.queryForObject("select opened_at from enterprise_ai_task_generation_clock where task_id=?::uuid",Timestamp.class,prepared.task()).toInstant();
        assertEquals(opened.plusSeconds(120),Instant.parse(first.get("expiresAt").toString()));assertEquals(first.get("expiresAt"),second.get("expiresAt"));
        assertEquals("DESKTOP_TASK_EXECUTION_DEADLINE_V1",first.get("profile"));assertEquals("2",first.get("taskVersion"));assertEquals("1",first.get("generation"));
        assertEquals(prepared.session(),first.get("sessionRef"));assertEquals(prepared.instance(),first.get("executionInstanceId"));assertEquals(false,first.get("executionAuthorized"));assertEquals(false,first.get("runtimeQualified"));
        assertTrue(Instant.parse(second.get("observedAt").toString()).isAfter(Instant.parse(first.get("observedAt").toString())));
        assertEquals(generations,all("enterprise_ai_generation"));assertEquals(pointer,all("enterprise_ai_task_execution_pointer"));assertEquals(policy,all("enterprise_ai_task_execution_limit"));
        assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals(0L,count("enterprise_ai_native_turn_activation"));
        assertEquals("TASK_NOT_FOUND",assertThrows(EnterpriseException.class,()->service.executionDeadline(uuid())).code());
    }
    @Test void businessDeadlineRejectsFreshSessionInsteadOfAdoptingOldGeneration(){
        deadlineTasks().executionDeadline(prepared.task());businessBootstrapFreshOrigin(20);
        assertEquals("TASK_EXECUTION_DEADLINE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->deadlineTasks().executionDeadline(prepared.task())).code());
        assertEquals("PREPARED",generation());assertEquals(0L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void businessDeadlineRejectsUnknownClock(){
        jdbc.update("update enterprise_ai_task_generation_clock set state='UNKNOWN' where task_id=?::uuid",prepared.task());
        assertEquals("TASK_EXECUTION_DEADLINE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->deadlineTasks().executionDeadline(prepared.task())).code());
    }
    @Test void businessDeadlineSubtractsOriginalClosedGenerationTime() throws Exception {
        Thread.sleep(25);closeContinuationOriginal();
        assertEquals("TASK_EXECUTION_DEADLINE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->deadlineTasks().executionDeadline(prepared.task())).code());
        adoptContinuation(prepareContinuation(continuationIntent("1")));
        var clocks=jdbc.queryForList("select opened_at,closed_at from enterprise_ai_task_generation_clock where task_id=?::uuid order by generation",prepared.task());
        var previous=Duration.between(EnterpriseStore.instant(clocks.getFirst().get("opened_at")),EnterpriseStore.instant(clocks.getFirst().get("closed_at")));
        var deadline=deadlineTasks().executionDeadline(prepared.task());assertEquals("2",deadline.get("generation"));
        assertEquals(EnterpriseStore.instant(clocks.getLast().get("opened_at")).plusSeconds(120).minus(previous),Instant.parse(deadline.get("expiresAt").toString()));
    }
    @Test void businessDeadlineElapsedRequiresRealPgTimeWithoutAnyHttpCall() throws Exception {
        signingKey=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        prepared=DesktopPreparedCredentialFixture.prepare(store,JSON,240,"2",signingKey,keyBindings,gatewayOwner,"3","2");
        var service=deadlineTasks();service.executionDeadline(prepared.task());Thread.sleep(2100);
        assertEquals("TASK_ACTIVE_TIME_LIMIT_EXCEEDED",assertThrows(EnterpriseException.class,()->service.executionDeadline(prepared.task())).code());
        assertEquals("PREPARED",generation());assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals(0L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void businessDeadlineHttpRejectsQueriesAndWrites() throws Exception {
        var main=continuationMain();var beans=Map.<String,Object>of("json",JSON,"tasks",deadlineTasks(),"generations",continuationService());String token="explicit-deadline-login-"+uuid();
        withDesktopJavaHttp(beans,token,false,DesktopContinuationHttpConfiguration.class,(base,calls)->{
            var client=java.net.http.HttpClient.newHttpClient();String path=base+"/desktop/ai/tasks/"+prepared.task()+"/execution-deadline";
            var result=JSON.map(continuationHttp(client,path,token,"GET",null,200).get("data"));assertEquals(prepared.task(),result.get("taskId"));assertEquals(false,result.get("executionAuthorized"));
            assertEquals("VALIDATION_ERROR",continuationHttp(client,path+"?extend=1",token,"GET",null,400).get("errorCode"));
            var write=java.net.http.HttpRequest.newBuilder(java.net.URI.create(path)).header("Authorization","Bearer "+token).header("Content-Type","application/json").POST(java.net.http.HttpRequest.BodyPublishers.ofString("{}")).build();
            assertEquals(405,client.send(write,java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            assertEquals(0L,count("enterprise_ai_native_turn_activation"));assertEquals("PREPARED",generation());
        });
    }
    @Test void businessAuthorityActiveDeadlineIsStableAcrossReadsAndJavaObjects() throws Exception {
        businessAuthority();String request=uuid();Hold first=businessObserve(request);
        Instant opened=EnterpriseStore.instant(jdbc.queryForObject("select opened_at from enterprise_ai_task_generation_clock where task_id=?::uuid and generation=1",Timestamp.class,prepared.task()));
        assertEquals(opened.plusSeconds(120),Instant.parse(first.owner().expiresAt()));
        assertFalse(first.expiresAt().isAfter(Instant.parse(first.owner().expiresAt())));
        Thread.sleep(20);businessAuthority();assertEquals(first.owner(),businessObserve(request).owner());
        confirm(first);assertTrue(holds.claim(principal,first.id()).maySend());assertEquals(first.owner(),businessObserve(request).owner());
        assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"999","999","999").snapshot(prepared.task()).consumedCalls());
    }
    @Test void businessAuthorityActiveDeadlinePreservesAnEarlierAuthorityAndRejectsClosedClock(){
        var limits=new HistoricalTaskExecutionLimitFixture(store,"999","999","999");
        Instant earlier=Instant.now().plusSeconds(10);
        assertEquals(earlier,store.tx(()->limits.capActiveDeadlineCommit(prepared.task(),earlier)));
        assertThrows(IllegalStateException.class,()->limits.capActiveDeadlineCommit(prepared.task(),earlier));
        closeContinuationOriginal();
        assertEquals("TASK_COUNTERS_UNAVAILABLE",assertThrows(EnterpriseException.class,()->store.tx(()->limits.capActiveDeadlineCommit(prepared.task(),earlier))).code());
    }
    @Test void businessAuthorityActiveDeadlineSubtractsEveryClosedGeneration() throws Exception {
        Thread.sleep(20);closeContinuationOriginal();adoptContinuation(prepareContinuation(continuationIntent("1")));issueAndClaimMetadata(NATIVE_AUTHENTICATION_FIXTURE_KEY+"-deadline");
        businessAuthority();var second=businessObserve(uuid());
        var clocks=jdbc.queryForList("select opened_at,closed_at from enterprise_ai_task_generation_clock where task_id=?::uuid order by generation",prepared.task());
        var previous=Duration.between(EnterpriseStore.instant(clocks.getFirst().get("opened_at")),EnterpriseStore.instant(clocks.getFirst().get("closed_at")));
        Instant opened=EnterpriseStore.instant(clocks.getLast().get("opened_at"));
        assertTrue(previous.toMillis()>=20);
        assertEquals(opened.plusSeconds(120).minus(previous),Instant.parse(second.owner().expiresAt()));
        assertTrue(Instant.parse(second.owner().expiresAt()).isBefore(opened.plusSeconds(120)));
        assertEquals(second.owner(),businessObserve(second.owner().logicalRequestId()).owner());
        assertEquals(2L,continuationGenerationCount());
    }
    /** Production change-time calculation/revocation connected to an authenticated, pending Main request. */
    @ParameterizedTest @ValueSource(strings={"HELD_GRANT","CONFIRMED_GRANT","HELD_QUALIFICATION","CONFIRMED_QUALIFICATION"})
    void businessPermissionRecalculationRevokesWaitingRequestAndRestoreCannotReviveItsKey(String change){
        catalog=spy(catalog);var authority=businessAuthority();var qualified=new AtomicBoolean(true);
        var policy=new ModelGrantPolicy(store,JSON,List.of(binding->qualified.get()?List.of():List.of("QUALIFICATION_UNAVAILABLE")));
        var repository=new NativeModelPermissionRepository(store,JSON);
        var permissions=new NativeModelPermissionService(store,policy,repository);
        var original=permissions.calculatePending().orElseThrow();
        Hold held=businessObserve(uuid());boolean confirmed=change.startsWith("CONFIRMED");
        if(confirmed)confirm(held);
        long activations=count("enterprise_ai_native_turn_activation");
        String holdState=confirmed?"CONFIRMED":"HELD";
        if(change.endsWith("GRANT"))saveWaitingRequestGrant(policy,false);else qualified.set(false);
        var denied=permissions.calculatePending().orElseThrow();
        assertNotEquals(original.id(),denied.id());
        assertEquals("REVOKED",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));
        assertEquals("INVALIDATED",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,prepared.delivery()));
        assertEquals(1L,new NativeModelPermissionRevocations(store).status(denied.id()).originalCleanupPending());
        if(change.endsWith("GRANT"))saveWaitingRequestGrant(policy,true);else qualified.set(true);
        var restored=permissions.calculatePending().orElseThrow();
        if(change.endsWith("QUALIFICATION"))assertEquals(original.source(),restored.source());
        assertEquals(List.of("200"),policy.snapshot().effective(new AiGrantContracts.Subject(AiGrantContracts.SubjectType.USER,"42")).effective());
        clearInvocations(catalog);
        assertEquals("REQUEST_HOLD_BUSINESS_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,
            ()->store.tx(()->authority.currentCommit(prepared.credential(),held.owner().logicalRequestId(),Phase.CONFIRM))).code());
        verifyNoInteractions(catalog);
        if(confirmed)assertThrows(EnterpriseException.class,()->holds.claim(principal,held.id()));
        else {assertThrows(EnterpriseException.class,()->confirm(held));assertFalse(holds.claim(principal,held.id()).maySend());}
        assertThrows(EnterpriseException.class,()->businessObserve(uuid()));
        assertEquals(holdState,holds.get(principal,held.id()).state());
        assertEquals(activations,count("enterprise_ai_native_turn_activation"));
        assertEquals(1L,count("enterprise_ai_native_request_hold"));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold_event where state='SEND_CLAIMED'",Long.class));
        assertEquals("REVOKED",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));
        assertEquals(1L,count("enterprise_ai_native_permission_key_revocation"));
    }
    private void saveWaitingRequestGrant(ModelGrantPolicy policy,boolean allow){
        var control=new AiControlService(jdbc);var source=new ModelControlImpactSource(store,JSON,policy);
        var digest=new CommandDigest(MAPPER,"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32]));
        var impacts=new AiImpactService(store,JSON,digest,List.of(source));
        var grants=new ModelGrantService(store,JSON,policy,impacts,control,source);
        var before=grants.get(ADMIN,"ENTERPRISE","1");var models=allow?List.of("200"):List.<String>of();
        var preview=grants.preview(ADMIN,new AiGrantContracts.GrantPreviewRequest(AiGrantContracts.SubjectType.ENTERPRISE,"1",before.version(),AiGrantContracts.AllowMode.EXPLICIT,models,List.of()));
        grants.save(ADMIN,"ENTERPRISE","1",new AiGrantContracts.SaveGrant(uuid(),"等待中请求撤权联验",before.version(),preview.previewId(),AiGrantContracts.AllowMode.EXPLICIT,models,List.of()));
    }
    @Test void businessAuthorityRejectsGrantWithdrawalBeforeObservation(){
        businessAuthority();jdbc.update("delete from enterprise_ai_model_grant_item where model_id=200");
        assertThrows(EnterpriseException.class,()->businessObserve(uuid()));assertEquals(0L,count("enterprise_ai_native_request_hold"));
    }
    @Test void businessAuthorityRejectsRevokedSessionAtConfirmation(){
        businessAuthority();Hold held=businessObserve(uuid());jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
        assertThrows(EnterpriseException.class,()->confirm(held));notActivated(held);
    }
    @Test void businessAuthorityRejectsGrantWithdrawalAfterConfirmation(){
        businessAuthority();Hold held=businessObserve(uuid());confirm(held);jdbc.update("delete from enterprise_ai_model_grant_item where model_id=200");
        assertThrows(EnterpriseException.class,()->holds.claim(principal,held.id()));assertEquals("CONFIRMED",holds.get(principal,held.id()).state());
    }
    @Test void businessAuthorityRejectsChangedDepartmentBinding(){
        businessAuthority();Hold held=businessObserve(uuid());jdbc.update("update sys_user set dept_id=101 where user_id=42");
        assertThrows(EnterpriseException.class,()->confirm(held));notActivated(held);
    }
    @Test void businessAuthorityRejectsNativeKeyWithdrawalBeforeClaim(){
        businessAuthority();Hold held=businessObserve(uuid());confirm(held);
        store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='REVOKED',cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;});
        assertThrows(EnterpriseException.class,()->holds.claim(principal,held.id()));assertEquals("CONFIRMED",holds.get(principal,held.id()).state());
    }
    @Test void businessAuthorityCannotUseAnotherNativeTurnOrConfirmWithoutAnOriginal(){
        var authority=businessAuthority();assertThrows(EnterpriseException.class,()->store.tx(()->authority.currentCommit(prepared.credential(),uuid(),Phase.CONFIRM)));
        Hold held=businessObserve(uuid());confirm(held);
        Hold other=holds.observeAuthenticated(principal,held.owner().nativeKeyFingerprint(),uuid(),held.owner().nativeThreadId(),"different-turn","b".repeat(64));
        assertThrows(EnterpriseException.class,()->confirm(other));assertEquals("HELD",holds.get(principal,other.id()).state());
        assertEquals(1L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void businessAuthorityAuthenticationFailureClosesOriginalGeneration(){
        businessAuthority();Hold held=businessObserve(uuid());holds.failCredentialAuthentication(principal,held.owner().nativeKeyFingerprint());
        assertEquals("REJECTED",holds.get(principal,held.id()).state());assertFalse(holds.claim(principal,held.id()).maySend());
        assertThrows(EnterpriseException.class,()->businessObserve(uuid()));assertEquals(1L,count("enterprise_ai_native_request_hold"));
    }
    @Test void businessDiscoveryIsReadOnlyAndEmptyBeforeTheNativeHttpRequest(){
        businessAuthority();assertEquals(List.of(),desktopBusinessControl().discover(discoveryScope("business-turn")).get("holds"));
        assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals("PREPARED",generation());
    }
    @Test void businessHoldPlannerDoesNotLeakAfterCommitOrRollback(){
        businessAuthority();data.setMaximumPoolSize(1);var scope=discoveryScope("business-turn");
        String original=jdbc.queryForObject("show join_collapse_limit",String.class);
        Integer backend=jdbc.queryForObject("select pg_backend_pid()",Integer.class);assertNotEquals("1",original);
        java.util.function.Supplier<Void> discover=()->{
            assertEquals(backend,jdbc.queryForObject("select pg_backend_pid()",Integer.class));
            var origin=sessions.requireDesktopOriginCommit(42,1,prepared.session());
            assertEquals(List.of(),holds.desktopDiscoverCommit(scope,origin));
            assertEquals("1",jdbc.queryForObject("show join_collapse_limit",String.class));return null;
        };
        store.tx(discover);
        assertEquals(backend,jdbc.queryForObject("select pg_backend_pid()",Integer.class));
        assertEquals(original,jdbc.queryForObject("show join_collapse_limit",String.class));
        var rollback=new IllegalStateException("explicit fixture rollback");
        assertSame(rollback,assertThrows(IllegalStateException.class,()->store.tx(()->{discover.get();throw rollback;})));
        assertEquals(backend,jdbc.queryForObject("select pg_backend_pid()",Integer.class));
        assertEquals(original,jdbc.queryForObject("show join_collapse_limit",String.class));
        assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals(0L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void businessDiscoveryFindsOnlyThePendingExactTurnAndCannotGrantSend(){
        businessAuthority();Hold original=businessObserve(uuid());var desktop=desktopBusinessControl();
        var result=desktop.discover(discoveryScope("business-turn"));
        assertEquals(Set.of("schemaVersion","profile","holds"),result.keySet());
        assertEquals("NATIVE_REQUEST_HOLD_DISCOVERY_V1",result.get("profile"));
        var found=(List<?>)result.get("holds");assertEquals(1,found.size());assertEquals(DesktopRequestHoldService.view(original),found.getFirst());
        // Confirm/claim immediately: unrelated status reads must not consume the original ten-second send deadline.
        assertEquals("CONFIRMED",desktop.confirm(original.id(),sign(original,signingKey)).get("state"));
        assertTrue(holds.claim(principal,original.id()).maySend());assertFalse(holds.claim(principal,original.id()).maySend());
        assertEquals(List.of(),desktop.discover(discoveryScope("business-turn")).get("holds"));
    }
    @Test void businessDiscoveryAloneLeavesTheHoldUnconfirmedAndCannotSend(){
        businessAuthority();Hold original=businessObserve(uuid());desktopBusinessControl().discover(discoveryScope("business-turn"));
        assertEquals("HELD",holds.get(principal,original.id()).state());assertEquals(1L,count("enterprise_ai_native_request_hold_event"));
        assertFalse(holds.claim(principal,original.id()).maySend());assertEquals("PREPARED",generation());
        assertEquals(0L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void businessDiscoveryRejectsRetargetedBusinessScopeAndDoesNotChooseAnotherTurn(){
        businessAuthority();Hold original=businessObserve(uuid());var scope=discoveryScope("business-turn");var desktop=desktopBusinessControl();
        assertEquals(List.of(),desktop.discover(discoveryScope("another-turn")).get("holds"));
        var values=new ArrayList<>(List.of(scope.taskId(),scope.generation(),scope.credentialId(),scope.bindingId(),scope.leaseId(),scope.executionInstanceId(),scope.nativeThreadId()));
        for(int index=0;index<values.size();index++){
            var changed=new ArrayList<>(values);changed.set(index,index==1?"2":index==6?"another-thread":uuid());
            var wrong=new DiscoveryScope(changed.get(0),changed.get(1),changed.get(2),changed.get(3),changed.get(4),changed.get(5),changed.get(6),"business-turn");
            assertThrows(EnterpriseException.class,()->desktop.discover(wrong));
        }
        assertEquals("HELD",holds.get(principal,original.id()).state());assertEquals(0L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void businessDiscoveryNeverLeaksAnotherActorEnterpriseSessionOrAuthVersion(){
        businessAuthority();businessObserve(uuid());var scope=discoveryScope("business-turn");
        var origin=store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()));
        for(var wrong:List.of(
            new EnterpriseSessions.DesktopOrigin(origin.reference(),origin.enterpriseId(),2,1,"NORMAL",origin.expiresAt()),
            new EnterpriseSessions.DesktopOrigin(origin.reference(),uuid(),42,1,"NORMAL",origin.expiresAt()),
            new EnterpriseSessions.DesktopOrigin(uuid(),origin.enterpriseId(),42,1,"NORMAL",origin.expiresAt()),
            new EnterpriseSessions.DesktopOrigin(origin.reference(),origin.enterpriseId(),42,2,"NORMAL",origin.expiresAt())))
            assertEquals("NOT_FOUND",assertThrows(EnterpriseException.class,()->store.tx(()->holds.desktopDiscoverCommit(scope,wrong))).code());
    }
    @Test void businessDiscoveryRefusesAmbiguousPendingRequestsWithoutMutatingEither(){
        businessAuthority();Hold first=businessObserve(uuid()),second=businessObserve(uuid());
        assertEquals("REQUEST_HOLD_AMBIGUOUS",assertThrows(EnterpriseException.class,()->desktopBusinessControl().discover(discoveryScope("business-turn"))).code());
        assertEquals("HELD",holds.get(principal,first.id()).state());assertEquals("HELD",holds.get(principal,second.id()).state());
        assertEquals(2L,count("enterprise_ai_native_request_hold_event"));assertEquals(0L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void businessDiscoveryRequiresTheStillCurrentNormalSession(){
        businessAuthority();businessObserve(uuid());var desktop=desktopBusinessControl();
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
        assertThrows(EnterpriseException.class,()->desktop.discover(discoveryScope("business-turn")));
        assertEquals(0L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void businessDiscoveryDoesNotExtendOrReturnExpiredPendingRequests() throws Exception {
        businessAuthority();Hold original=businessObserve(uuid());var desktop=desktopBusinessControl();
        long wait=Duration.between(Instant.now(),original.expiresAt()).toMillis();if(wait>=0)Thread.sleep(wait+30);
        assertEquals(List.of(),desktop.discover(discoveryScope("business-turn")).get("holds"));
        Hold retained=holds.get(principal,original.id());assertEquals(original,retained);assertEquals(1L,count("enterprise_ai_native_request_hold_event"));
    }
    private DiscoveryScope discoveryScope(String turn){
        String thread=jdbc.queryForObject("select thread_id from enterprise_ai_generation where task_id=?::uuid",String.class,prepared.task());
        return new DiscoveryScope(prepared.task(),"1",prepared.credential(),prepared.binding(),prepared.lease(),prepared.instance(),thread,turn);
    }
    private HistoricalDesktopRequestHoldServiceFixture desktopBusinessControl(){
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
        return new HistoricalDesktopRequestHoldServiceFixture(store,main,new ExecutionInstanceService(store,main),holds);
    }
    private HistoricalNativeBusinessRequestAuthorityFixture businessAuthority(){
        var authority=new HistoricalNativeBusinessRequestAuthorityFixture(store,sessions,new ExecutionInstanceService(store,sessions),
            new ExecutionAdmissionPolicy("TRUSTED_MAIN_V1"),catalog,
            new HistoricalTaskExecutionLimitFixture(store,"3","120","2").currentService(),activation,JSON,permissionGate);
        holds=new HistoricalGatewayRequestHoldFixture(store,JSON,identities,authority);return authority;
    }
    private HistoricalNativeCredentialReplacementIntentFixture replacements(){
        return new HistoricalNativeCredentialReplacementIntentFixture(store,businessAuthority().historicalScope(),new HistoricalGatewayBindingLeaseFixture(store),keyBindings,gatewayOwner);
    }
    private Hold replacementRunning(boolean finish){
        businessAuthority();var first=businessObserve(uuid());confirm(first);assertTrue(holds.claim(principal,first.id()).maySend());
        if(finish)holds.finish(principal,first.id(),true);return first;
    }
    private record ReplacementKeys(HistoricalDesktopReplacementKeyServiceFixture service,HistoricalGatewayCredentialFixture coordinator,NativeV1AdminAdapter api,
        AtomicInteger sends,Map<String,LiteLlmAdminAdapter.NativeKey> nativeKeys,AtomicReference<Runnable> duringGenerate){ }
    private ReplacementKeys replacementKeys(){
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
        var api=mock(NativeV1AdminAdapter.class);var sends=new AtomicInteger();var nativeKeys=new ConcurrentHashMap<String,LiteLlmAdminAdapter.NativeKey>();var during=new AtomicReference<Runnable>();
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());KeySpecification spec=call.getArgument(0);sends.incrementAndGet();
            char[] material=("sk-replacement-delivery-fixture-"+spec.credentialId()).toCharArray();
            var key=new LiteLlmAdminAdapter.NativeKey(ExecutionProof.hash(new String(material).getBytes(java.nio.charset.StandardCharsets.US_ASCII)),spec.alias(),Instant.now().plusSeconds(sends.get()==1?firstReplacementFixtureKeySeconds:300));
            nativeKeys.put(spec.credentialId(),key);
            try{var action=during.getAndSet(null);if(action!=null)action.run();((LiteLlmAdminAdapter.KeyConsumer)call.getArgument(1)).accept(key,material);}finally{Arrays.fill(material,'\0');}return null;
        }).when(api).generate(any(),any());
        when(api.lookup(any())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return Optional.ofNullable(nativeKeys.get(((KeySpecification)call.getArgument(0)).credentialId()));});
        when(api.delete(any(),any())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());KeySpecification spec=call.getArgument(0);var key=nativeKeys.get(spec.credentialId());if(key!=null)assertEquals(key.fingerprint(),call.getArgument(1));nativeKeys.remove(spec.credentialId());return true;});
        var coordinator=new HistoricalGatewayCredentialFixture(store,new HistoricalGatewayBindingLeaseFixture(store),api,new GatewayCredentialDeliveryStore(replacementCache,new byte[32]),keyBindings,gatewayOwner);
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("authority",businessAuthority().historicalScope());beans.registerSingleton("runtime",(HistoricalNativeCredentialRuntimeFixture)()->coordinator);
        var service=new HistoricalDesktopReplacementKeyServiceFixture(store,main,new ExecutionInstanceService(store,main),beans.getBeanProvider(HistoricalNativeBusinessRequestScopeFixture.class),beans.getBeanProvider(NativeCredentialRuntime.class));
        return new ReplacementKeys(service,coordinator,api,sends,nativeKeys,during);
    }
    private DesktopReplacementKeyProof.Intent replacementKeyIntent(String replacement,String action){return new DesktopReplacementKeyProof.Intent(1,uuid(),prepared.task(),"1",replacement,prepared.instance(),
        jdbc.queryForObject("select version::text from enterprise_ai_task where id=?::uuid",String.class,prepared.task()),"2",action);}
    private Map<String,Object> replacementKeyChallenge(ReplacementKeys keys,DesktopReplacementKeyProof.Intent intent){return keys.service().challenge(intent);}
    private static String replacementKeySignature(Map<String,Object> c,KeyPair key){try{var signer=Signature.getInstance("Ed25519");signer.initSign(key.getPrivate());signer.update(DesktopReplacementKeyProof.payload(c.get("action").toString(),c.get("taskId").toString(),c.get("generation").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString()));return Base64.getEncoder().encodeToString(signer.sign());}catch(GeneralSecurityException failure){throw new AssertionError(failure);}}
    private String readyReplacement(){replacementRunning(true);var input=replacementIntent();assertEquals("ACCEPTED",prepareReplacement(signedReplacement(),input).get("state"));
        assertEquals(true,jdbc.queryForObject("select enterprise_ai_native_replacement_source_is_current(?::uuid)",Boolean.class,replacementCandidate(input.operationId())));return input.operationId();}
    private String replacementCandidate(String operation){return jdbc.queryForObject("select credential_id::text from enterprise_ai_credential_replacement_receipt where operation_id=?::uuid",String.class,operation);}
    private Map<String,Object> issueReplacement(ReplacementKeys keys,DesktopReplacementKeyProof.Intent intent){var c=replacementKeyChallenge(keys,intent);return keys.service().issue(intent,c.get("challengeId").toString(),replacementKeySignature(c,signingKey));}
    private void claimReplacement(ReplacementKeys keys,DesktopReplacementKeyProof.Intent intent,LiteLlmAdminAdapter.KeyConsumer consumer){var c=replacementKeyChallenge(keys,intent);keys.service().claim(intent,c.get("challengeId").toString(),replacementKeySignature(c,signingKey),consumer);}
    private record ClaimedCandidate(String credential,ReplacementKeys keys) { }
    private ClaimedCandidate claimedCandidate(){return claimedReplacement(readyReplacement());}
    private ClaimedCandidate claimedReplacement(String replacement){
        var keys=replacementKeys();issueReplacement(keys,replacementKeyIntent(replacement,"ISSUE"));
        claimReplacement(keys,replacementKeyIntent(replacement,"CLAIM"),(metadata,key)->assertTrue(key.length>0));
        return new ClaimedCandidate(replacementCandidate(replacement),keys);
    }
    private Hold candidateObserve(String candidate,String logical){
        String fingerprint=jdbc.queryForObject("select native_fingerprint from enterprise_ai_native_credential where id=?::uuid",String.class,candidate);
        String thread=jdbc.queryForObject("select thread_id from enterprise_ai_generation where task_id=?::uuid",String.class,prepared.task());
        return holds.observeAuthenticated(principal,fingerprint,logical,thread,"business-turn","b".repeat(64));
    }
    @Test void businessCandidateObservationRetainsNativeAuthenticationWithoutAdoptionOrDispatch(){
        var candidate=claimedCandidate();String original=all("enterprise_ai_generation_preparation"),activationBefore=all("enterprise_ai_native_turn_activation");
        var h=candidateObserve(candidate.credential(),uuid());var desktop=desktopBusinessControl();
        var scope=new DiscoveryScope(h.owner().taskId(),h.owner().generation(),candidate.credential(),h.owner().bindingId(),h.owner().leaseId(),h.owner().executionInstanceId(),h.owner().nativeThreadId(),h.nativeTurnId());
        assertEquals(List.of(DesktopRequestHoldService.view(h)),desktop.discover(scope).get("holds"));
        assertEquals("HELD",h.state());assertEquals(candidate.credential(),h.owner().credentialId());assertEquals("2",h.owner().leaseSequence());assertNull(h.owner().processGeneration());
        var fact=jdbc.queryForMap("select * from enterprise_ai_native_authenticated_request where hold_id=?::uuid",h.id());
        assertEquals(candidate.credential(),fact.get("credential_id").toString());assertEquals(h.owner().nativeKeyFingerprint(),fact.get("native_key_fingerprint"));
        assertEquals(h.requestDigest(),fact.get("request_digest"));assertEquals(h.ownerHash(),fact.get("owner_hash"));assertEquals(h.serviceId(),fact.get("service_id"));
        assertThrows(EnterpriseException.class,()->desktop.confirm(h.id(),Base64.getEncoder().encodeToString(new byte[64])));assertFalse(holds.claim(principal,h.id()).maySend());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_request_hold set state='CONFIRMED',confirmation_hash=repeat('c',64),version=version+1 where id=?::uuid",h.id()));
        assertEquals("ACTIVE",candidate.keys().coordinator().get(prepared.credential()).state());assertEquals(original,all("enterprise_ai_generation_preparation"));assertEquals(activationBefore,all("enterprise_ai_native_turn_activation"));
        assertEquals(1,candidate.keys().sends().get());assertEquals(0L,replacementCache.getKeys().count());
        assertEquals("CANCELLED",holds.cancel(principal,h.id()).state());assertEquals(2L,count("enterprise_ai_native_authenticated_request"));
    }
    @Test void businessCandidateObservationRequiresCompletedSignedClaim(){
        String replacement=readyReplacement(),candidate=replacementCandidate(replacement);var keys=replacementKeys();
        assertThrows(EnterpriseException.class,()->holds.observe(principal,candidate,uuid(),discoveryScope("business-turn").nativeThreadId(),"business-turn","b".repeat(64)));
        issueReplacement(keys,replacementKeyIntent(replacement,"ISSUE"));assertThrows(EnterpriseException.class,()->candidateObserve(candidate,uuid()));
        assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals(1L,count("enterprise_ai_native_authenticated_request"));assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery where credential_id=?::uuid",String.class,candidate));
        claimReplacement(keys,replacementKeyIntent(replacement,"CLAIM"),(metadata,key)->{});assertEquals("HELD",candidateObserve(candidate,uuid()).state());
    }
    @Test void businessCandidateObservationGenericAuthorityCannotCreateAnUnauthenticatedHold(){
        var candidate=claimedCandidate();var authority=businessAuthority();String logical=uuid();var owner=store.tx(()->authority.authenticatedObserveCommit(candidate.credential(),logical));
        assertThrows(EnterpriseException.class,()->holds.observe(principal,candidate.credential(),logical,owner.nativeThreadId(),"business-turn","b".repeat(64)));
        var untrusted=new HistoricalGatewayRequestHoldFixture(store,JSON,identities,new Authority(){
            @Override public Owner currentCommit(String credential,String request,Phase phase){return owner;}
            @Override public void confirmTurnCommit(Hold h){fail("No confirmation authority");}
            @Override public void requireDispatchCommit(Hold h){fail("No dispatch authority");}
        });
        var denied=assertThrows(RuntimeException.class,()->untrusted.observe(principal,candidate.credential(),logical,owner.nativeThreadId(),"business-turn","b".repeat(64)));
        assertTrue(org.apache.commons.lang3.exception.ExceptionUtils.getRootCauseMessage(denied).contains("NATIVE_CANDIDATE_POST_AUTH_REQUIRED"));
        assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals(1L,count("enterprise_ai_native_authenticated_request"));
        assertEquals("HELD",candidateObserve(candidate.credential(),logical).state());
    }
    @Test void businessCandidateObservationReplayRetainsDeadlineAndCannotChangeContentOrCredential(){
        var candidate=claimedCandidate();String logical=uuid();var h=candidateObserve(candidate.credential(),logical);String facts=all("enterprise_ai_native_authenticated_request");
        assertEquals(h,candidateObserve(candidate.credential(),logical));assertEquals(facts,all("enterprise_ai_native_authenticated_request"));
        for(String field:List.of("THREAD","TURN","DIGEST","FINGERPRINT"))assertThrows(EnterpriseException.class,()->holds.observeAuthenticated(principal,
            field.equals("FINGERPRINT")?"f".repeat(64):h.owner().nativeKeyFingerprint(),logical,
            field.equals("THREAD")?"wrong-thread":h.owner().nativeThreadId(),field.equals("TURN")?"wrong-turn":h.nativeTurnId(),field.equals("DIGEST")?"c".repeat(64):h.requestDigest()));
        assertThrows(EnterpriseException.class,()->businessObserve(logical));
        String oldLogical=jdbc.queryForObject("select logical_request_id::text from enterprise_ai_native_request_hold where credential_id=?::uuid",String.class,prepared.credential());
        assertThrows(EnterpriseException.class,()->candidateObserve(candidate.credential(),oldLogical));
        assertEquals(h,holds.get(principal,h.id()));assertEquals(facts,all("enterprise_ai_native_authenticated_request"));assertFalse(holds.claim(principal,h.id()).maySend());
    }
    @ParameterizedTest @ValueSource(strings={"GRANT","POLICY","SESSION","ORIGINAL_KEY","CANDIDATE_KEY"})
    void businessCandidateObservationCurrentWithdrawalDeniesNewHold(String change){
        var candidate=claimedCandidate();
        switch(change){
            case "GRANT"->jdbc.update("delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE'");
            case "POLICY"->jdbc.update("update enterprise_ai_control_state set policy_epoch=policy_epoch+1 where instance_id=1");
            case "SESSION"->jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
            case "ORIGINAL_KEY"->candidate.keys().coordinator().revoke(prepared.credential());
            case "CANDIDATE_KEY"->candidate.keys().coordinator().revoke(candidate.credential());
            default->throw new AssertionError();
        }
        assertThrows(EnterpriseException.class,()->candidateObserve(candidate.credential(),uuid()));assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals(1L,count("enterprise_ai_native_authenticated_request"));
    }
    @ParameterizedTest @ValueSource(strings={"INSERT_FAILURE","LATE_WITHDRAWAL"})
    void businessCandidateObservationFailureRollsBackHoldAndAuthenticatedSource(String failure){
        var candidate=claimedCandidate();String facts=all("enterprise_ai_native_authenticated_request"),holdsBefore=all("enterprise_ai_native_request_hold");
        String action=failure.equals("INSERT_FAILURE")?"raise exception 'explicit authentication insert failure';":"delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE';";
        jdbc.execute("create function candidate_authentication_failure() returns trigger language plpgsql as $$begin "+action+"return new;end$$");
        jdbc.execute("create trigger candidate_authentication_failure after insert on enterprise_ai_native_authenticated_request for each row execute function candidate_authentication_failure()");
        try{assertThrows(RuntimeException.class,()->candidateObserve(candidate.credential(),uuid()));}finally{jdbc.execute("drop trigger candidate_authentication_failure on enterprise_ai_native_authenticated_request");jdbc.execute("drop function candidate_authentication_failure()");}
        assertEquals(facts,all("enterprise_ai_native_authenticated_request"));assertEquals(holdsBefore,all("enterprise_ai_native_request_hold"));assertEquals(1L,count("enterprise_ai_model_grant_item"));
        assertEquals("HELD",candidateObserve(candidate.credential(),uuid()).state());
    }
    @Test void businessCandidateObservationConcurrentReplayCreatesOneImmutableFact() throws Exception {
        var candidate=claimedCandidate();String logical=uuid();var barrier=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)){
            var one=pool.submit(()->{barrier.await();return candidateObserve(candidate.credential(),logical);});var two=pool.submit(()->{barrier.await();return candidateObserve(candidate.credential(),logical);});barrier.countDown();
            assertEquals(one.get(20,TimeUnit.SECONDS),two.get(20,TimeUnit.SECONDS));
        }
        assertEquals(2L,count("enterprise_ai_native_request_hold"));assertEquals(2L,count("enterprise_ai_native_authenticated_request"));
        var h=candidateObserve(candidate.credential(),logical);String facts=all("enterprise_ai_native_authenticated_request");
        for(String mutation:List.of("update enterprise_ai_native_authenticated_request set observed_at=clock_timestamp() where hold_id=?::uuid","delete from enterprise_ai_native_authenticated_request where hold_id=?::uuid"))
            assertThrows(DataAccessException.class,()->jdbc.update(mutation,h.id()));
        assertEquals(facts,all("enterprise_ai_native_authenticated_request"));assertEquals("HELD",holds.get(principal,h.id()).state());
    }
    @Test void businessCandidateObservationOriginalKeyStillRequiresMainAndOneSend(){
        businessAuthority();String logical=uuid();var h=businessObserve(logical);String facts=all("enterprise_ai_native_authenticated_request");
        assertEquals(h,businessObserve(logical));assertEquals(facts,all("enterprise_ai_native_authenticated_request"));assertFalse(holds.claim(principal,h.id()).maySend());
        confirm(h);assertTrue(holds.claim(principal,h.id()).maySend());assertFalse(holds.claim(principal,h.id()).maySend());holds.finish(principal,h.id(),true);
        assertEquals(facts,all("enterprise_ai_native_authenticated_request"));assertEquals(1L,count("enterprise_ai_native_turn_activation"));assertEquals("UPSTREAM_FINISHED",holds.get(principal,h.id()).state());
    }
    @Test void businessCandidateFirstAuthenticationAfterOriginalExpiryUsesClaimedCurrentCandidate() throws Exception {
        var candidate=claimedCandidate();
        awaitOriginalExpiry();
        assertFalse(jdbc.queryForObject("select enterprise_ai_native_replacement_source_is_current(?::uuid)",Boolean.class,candidate.credential()));
        assertTrue(jdbc.queryForObject("select enterprise_ai_native_claimed_candidate_is_current(?::uuid)",Boolean.class,candidate.credential()));
        assertThrows(EnterpriseException.class,()->holds.observe(principal,candidate.credential(),uuid(),discoveryScope("business-turn").nativeThreadId(),"business-turn","b".repeat(64)));
        assertEquals("ACTIVE",candidate.keys().coordinator().get(prepared.credential()).state());
        var held=candidateObserve(candidate.credential(),uuid());confirm(held);assertTrue(holds.claim(principal,held.id()).maySend());
        assertEquals(1L,count("enterprise_ai_native_credential_adoption"));
        assertThrows(EnterpriseException.class,()->businessObserve(uuid()));
        assertTrue(jdbc.queryForObject("select enterprise_ai_native_adopted_key_is_current(?::uuid)",Boolean.class,candidate.credential()));
    }
    @Test void businessSentExecutionReadsDoNotGrantOrRepeatDispatch(){
        businessAuthority();var h=businessObserve(uuid());
        assertThrows(EnterpriseException.class,()->holds.executionDeadline(principal,h.id()));
        confirm(h);assertThrows(EnterpriseException.class,()->holds.executionDeadline(principal,h.id()));
        assertTrue(holds.claim(principal,h.id()).maySend());String original=all("enterprise_ai_native_request_hold"),claims=all("enterprise_ai_task_execution_pointer");
        var one=holds.executionDeadline(principal,h.id());var two=holds.executionDeadline(principal,h.id());
        assertFalse(one.maySend());assertEquals("1",one.leaseSequence());assertEquals(h.ownerHash(),one.ownerHash());
        assertTrue(Math.abs(Duration.between(one.expiresAt(),two.expiresAt()).toMillis())<5);assertTrue(one.expiresAt().compareTo(one.authorityExpiresAt())<=0);
        assertEquals(original,all("enterprise_ai_native_request_hold"));assertEquals(claims,all("enterprise_ai_task_execution_pointer"));
        assertFalse(holds.claim(principal,h.id()).maySend());holds.finish(principal,h.id(),true);
        assertThrows(EnterpriseException.class,()->holds.executionDeadline(principal,h.id()));
    }
    @Test void businessSentExecutionActivityCeilingMatchesOriginalIndependentCaps(){sentExecutionMatchesIndependentCaps(false);}
    @Test void businessSentExecutionLeaseCeilingMatchesOriginalIndependentCaps(){sentExecutionMatchesIndependentCaps(true);}
    /** Opt-in measurement of the real authority path; SQL text and parameters are never written. */
    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.deadline-query-profile",matches="true")
    void businessSentExecutionDeadlineQueryObservation() throws Exception {
        var original=holdsSentOriginal();String frozen=all("enterprise_ai_native_request_hold");
        var observation=(NativeDiagnosticJdbcObservation)jdbc.getDataSource();var measured=new ArrayList<Map<String,Object>>();
        for(int i=0;i<5;i++){
            int before=((List<?>)observation.snapshot().get("slowQueries")).size();
            var deadline=holds.executionDeadline(principal,original.id());assertFalse(deadline.maySend());assertEquals(original.id(),deadline.holdId());
            var records=(List<?>)observation.snapshot().get("slowQueries");
            var transactions=records.subList(before,records.size()).stream().map(JSON::map).filter(r->"TRANSACTION".equals(r.get("kind"))).toList();
            assertEquals(1,transactions.size());measured.add(transactions.getFirst());
        }
        assertEquals(frozen,all("enterprise_ai_native_request_hold"));
        java.nio.file.Files.writeString(Path.of("target/native-sent-deadline-query-observation.json"),JSON.write(Map.of("observations",measured,"sqlTextOrParametersRecorded",false,"maySend",false)));
    }
    private void sentExecutionMatchesIndependentCaps(boolean leaseEarlier){
        var original=holdsSentOriginal();String frozen=all("enterprise_ai_native_request_hold");
        var source=jdbc.queryForMap("""
            select least(p.runtime_expires_at,s.expires_at,e.expires_at) authority,
                least(p.runtime_expires_at,s.expires_at,e.expires_at,l.expires_at) deadline
            from enterprise_ai_generation_preparation p join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
                join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
                join enterprise_ai_binding_lease l on l.id=p.lease_id where p.task_id=?::uuid
            """,prepared.task());
        var limits=new HistoricalTaskExecutionLimitFixture(store,"3","120","2");
        var expected=store.tx(()->List.of(limits.capActiveDeadlineCommit(prepared.task(),EnterpriseStore.instant(source.get("deadline"))),
            limits.capActiveDeadlineCommit(prepared.task(),EnterpriseStore.instant(source.get("authority")))));
        var actual=holds.executionDeadline(principal,original.id());
        assertEquals(expected.getFirst(),actual.expiresAt());assertEquals(expected.getLast(),actual.authorityExpiresAt());
        assertEquals(leaseEarlier,actual.expiresAt().isBefore(actual.authorityExpiresAt()));
        assertFalse(actual.maySend());assertEquals(frozen,all("enterprise_ai_native_request_hold"));
    }
    private Hold holdsSentOriginal(){var held=replacementRunning(false);return holds.get(principal,held.id());}
    @Test void businessSentExecutionRequiresSignedRenewalRatherThanRawLeaseAdvance(){
        var original=holdsSentOriginal();var input=replacementIntent();
        assertEquals("ACCEPTED",prepareReplacement(signedReplacement(),input).get("state"));
        var receipt=holds.executionDeadline(principal,original.id());assertEquals("2",receipt.leaseSequence());
        assertEquals(original.owner(),holds.get(principal,original.id()).owner());
        assertEquals(original.sendClaimedAt(),holds.get(principal,original.id()).sendClaimedAt());
        new HistoricalGatewayBindingLeaseFixture(store).renew(prepared.lease(),2);
        assertThrows(EnterpriseException.class,()->holds.executionDeadline(principal,original.id()));
    }
    @ParameterizedTest @org.junit.jupiter.params.provider.ValueSource(strings={"SESSION","GRANT","LEASE","KEY","AUTH_FAILURE"})
    void businessSentExecutionRejectsCurrentAuthorityLoss(String source){
        var original=replacementRunning(false);
        switch(source){
            case "SESSION"->jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
            case "GRANT"->jdbc.update("delete from enterprise_ai_model_grant_item where model_id=200");
            case "LEASE"->new HistoricalGatewayBindingLeaseFixture(store).revoke(prepared.lease());
            case "KEY"->store.tx(()->{new GatewayCredentialRevocationService(store).revokeCommit(prepared.credential(),prepared.delivery());return null;});
            case "AUTH_FAILURE"->holds.failCredentialAuthentication(principal,original.owner().nativeKeyFingerprint());
            default->throw new AssertionError(source);
        }
        assertThrows(EnterpriseException.class,()->holds.executionDeadline(principal,original.id()));
        assertFalse(holds.claim(principal,original.id()).maySend());
    }
    @Test void businessSentExecutionDeadlineUsesActualMtlsControllerAndNeverReturnsSendGrant() throws Exception {
        var original=replacementRunning(false);String before=all("enterprise_ai_native_request_hold");
        withHoldHttp((client,base)->{
            var uri=java.net.URI.create(base+"/"+original.id()+"/execution-deadline");
            var response=client.send(java.net.http.HttpRequest.newBuilder(uri).GET().build(),java.net.http.HttpResponse.BodyHandlers.ofString());
            assertEquals(200,response.statusCode());var value=JSON.map(JSON.read(response.body(),Map.class).get("data"));
            assertEquals(original.id(),value.get("holdId"));assertEquals(false,value.get("maySend"));
            var query=client.send(java.net.http.HttpRequest.newBuilder(java.net.URI.create(uri+"?expiresAt=2099")).GET().build(),java.net.http.HttpResponse.BodyHandlers.ofString());
            assertEquals(400,query.statusCode());
        });
        assertEquals(before,all("enterprise_ai_native_request_hold"));assertFalse(holds.claim(principal,original.id()).maySend());
    }
    @Test void businessSentExecutionAfterOriginalExpiryUsesSignedLeaseAndRetainsOldRequest() throws Exception {
        var original=replacementRunning(false);var input=replacementIntent();
        assertEquals("ACCEPTED",prepareReplacement(signedReplacement(),input).get("state"));var candidate=claimedReplacement(input.operationId());
        awaitOriginalExpiry();
        assertThrows(EnterpriseException.class,()->businessObserve(uuid()));
        var before=holds.executionDeadline(principal,original.id());assertEquals("2",before.leaseSequence());
        assertTrue(before.expiresAt().isAfter(Instant.now()));assertFalse(before.maySend());
        var next=candidateObserve(candidate.credential(),uuid());confirm(next);assertTrue(holds.claim(principal,next.id()).maySend());
        assertEquals("REVOKED",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));
        var after=holds.executionDeadline(principal,original.id());assertTrue(Math.abs(Duration.between(before.expiresAt(),after.expiresAt()).toMillis())<5);
        assertEquals(original.owner(),holds.get(principal,original.id()).owner());assertFalse(holds.claim(principal,original.id()).maySend());
        holds.finish(principal,original.id(),true);assertEquals("UPSTREAM_FINISHED",holds.get(principal,original.id()).state());
    }
    private void awaitOriginalExpiry() throws InterruptedException {
        Instant expiry=jdbc.queryForObject("select native_expires_at from enterprise_ai_native_credential where id=?::uuid",Timestamp.class,prepared.credential()).toInstant();
        long remaining=java.time.Duration.between(Instant.now(),expiry).toMillis();assertTrue(remaining>0,"Candidate setup must finish before original expiry");
        Thread.sleep(remaining+150);assertTrue(Instant.now().isAfter(expiry));
    }
    @ParameterizedTest @ValueSource(strings={"ORIGINAL_KEY","SESSION"})
    void businessCandidateFirstAuthenticationAfterOriginalExpiryStillRejectsCurrentWithdrawal(String change) throws Exception {
        var candidate=claimedCandidate();awaitOriginalExpiry();
        if(change.equals("ORIGINAL_KEY"))candidate.keys().coordinator().revoke(prepared.credential());
        else jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
        assertFalse(jdbc.queryForObject("select enterprise_ai_native_claimed_candidate_is_current(?::uuid)",Boolean.class,candidate.credential()));
        assertThrows(EnterpriseException.class,()->candidateObserve(candidate.credential(),uuid()));
        assertEquals(0L,count("enterprise_ai_native_credential_adoption"));assertEquals(1L,count("enterprise_ai_native_request_hold"));
    }
    @Test void businessCandidateFirstAuthenticationAfterOriginalExpiryCannotClaimUndeliveredKey() throws Exception {
        String replacement=readyReplacement(),candidate=replacementCandidate(replacement);var keys=replacementKeys();
        issueReplacement(keys,replacementKeyIntent(replacement,"ISSUE"));awaitOriginalExpiry();
        assertFalse(jdbc.queryForObject("select enterprise_ai_native_claimed_candidate_is_current(?::uuid)",Boolean.class,candidate));
        assertThrows(EnterpriseException.class,()->claimReplacement(keys,replacementKeyIntent(replacement,"CLAIM"),(metadata,key)->fail("Expired source cannot deliver material")));
        assertThrows(EnterpriseException.class,()->candidateObserve(candidate,uuid()));
        assertEquals(0L,count("enterprise_ai_native_credential_adoption"));assertEquals(1L,count("enterprise_ai_native_request_hold"));
    }
    @Test void businessCandidateAdoptionUsesActualMainSignatureAndWithdrawsOldKeyAtomically(){
        var candidate=claimedCandidate();String prep=all("enterprise_ai_generation_preparation"),task=all("enterprise_ai_task"),activationBefore=all("enterprise_ai_native_turn_activation"),limits=all("enterprise_ai_task_execution_limit");
        var h=candidateObserve(candidate.credential(),uuid());var desktop=desktopBusinessControl();clearInvocations(permissionGate);
        assertEquals("CONFIRMED",desktop.confirm(h.id(),sign(h,signingKey)).get("state"));
        verify(permissionGate).requireCurrentCommit(anyLong(),anyString(),any());verify(permissionGate,never()).requireCurrentBeforeCommit(anyLong(),anyString(),any());
        assertTrue(holds.claim(principal,h.id()).maySend());assertFalse(holds.claim(principal,h.id()).maySend());
        var receipt=jdbc.queryForMap("select * from enterprise_ai_native_credential_adoption where credential_id=?::uuid",candidate.credential());
        assertEquals(h.id(),receipt.get("hold_id").toString());assertEquals(prepared.credential(),receipt.get("replaces_credential_id").toString());assertNull(h.confirmationHash());
        assertEquals(holds.get(principal,h.id()).confirmationHash(),receipt.get("confirmation_hash"));assertEquals(h.owner().nativeKeyFingerprint(),receipt.get("native_key_fingerprint"));
        assertEquals("REVOKED",candidate.keys().coordinator().get(prepared.credential()).state());assertEquals("PENDING",candidate.keys().coordinator().get(prepared.credential()).cleanupState());assertEquals("INVALIDATED",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,prepared.delivery()));
        assertEquals("ACTIVE",candidate.keys().coordinator().get(candidate.credential()).state());assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_audit where action='ADOPT_NATIVE_CREDENTIAL'",Long.class));
        assertEquals(prep,all("enterprise_ai_generation_preparation"));assertEquals(task,all("enterprise_ai_task"));assertEquals(activationBefore,all("enterprise_ai_native_turn_activation"));assertEquals(limits,all("enterprise_ai_task_execution_limit"));
        assertThrows(EnterpriseException.class,()->businessObserve(uuid()));assertEquals("UPSTREAM_FINISHED",holds.finish(principal,h.id(),true).state());
    }
    @Test void businessCandidateAdoptionRequiresCurrentPermissionEvidenceAndRollsBackAllChanges(){
        var candidate=claimedCandidate();var h=candidateObserve(candidate.credential(),uuid());
        String keys=all("enterprise_ai_native_credential"),deliveries=all("enterprise_ai_native_delivery"),events=all("enterprise_ai_native_credential_event"),limits=all("enterprise_ai_task_execution_limit");
        doThrow(new EnterpriseException("NATIVE_PERMISSION_NOT_EFFECTIVE",409,"explicit expired native permission evidence"))
            .when(permissionGate).requireCurrentCommit(anyLong(),anyString(),any());
        var failure=assertThrows(EnterpriseException.class,()->desktopBusinessControl().confirm(h.id(),sign(h,signingKey)));
        assertEquals("NATIVE_PERMISSION_NOT_EFFECTIVE",failure.code());assertEquals(h,holds.get(principal,h.id()));
        assertEquals(0L,count("enterprise_ai_native_credential_adoption"));assertEquals(keys,all("enterprise_ai_native_credential"));
        assertEquals(deliveries,all("enterprise_ai_native_delivery"));assertEquals(events,all("enterprise_ai_native_credential_event"));assertEquals(limits,all("enterprise_ai_task_execution_limit"));
        assertFalse(holds.claim(principal,h.id()).maySend());
        doNothing().when(permissionGate).requireCurrentCommit(anyLong(),anyString(),any());confirm(h);
        assertEquals(1L,count("enterprise_ai_native_credential_adoption"));assertTrue(holds.claim(principal,h.id()).maySend());assertFalse(holds.claim(principal,h.id()).maySend());
    }
    @Test void businessCandidateAdoptionSurvivesOriginalNativeCleanupAndAcceptsFurtherAuthenticatedRequests(){
        var candidate=claimedCandidate();var first=candidateObserve(candidate.credential(),uuid());confirm(first);holds.cancel(principal,first.id());
        assertEquals("CONFIRMED",candidate.keys().coordinator().reconcile(prepared.credential()).cleanupState());
        var next=candidateObserve(candidate.credential(),uuid());confirm(next);assertTrue(holds.claim(principal,next.id()).maySend());assertFalse(holds.claim(principal,next.id()).maySend());
        assertEquals(1L,count("enterprise_ai_native_credential_adoption"));assertEquals(3L,count("enterprise_ai_native_authenticated_request"));assertEquals("CANCELLED",holds.get(principal,first.id()).state());assertEquals("REVOKED",candidate.keys().coordinator().get(prepared.credential()).state());
        assertTrue(jdbc.queryForObject("select enterprise_ai_native_adopted_key_is_current(?::uuid)",Boolean.class,candidate.credential()));
        assertFalse(jdbc.queryForObject("select enterprise_ai_native_replacement_source_is_current(?::uuid)",Boolean.class,candidate.credential()));
        verify(candidate.keys().api()).delete(argThat(spec->spec.credentialId().equals(prepared.credential())),any());
    }
    @Test void businessCandidateAdoptionKeepsOldInFlightRequestAndOriginalLostReplyFacts(){
        var old=replacementRunning(false);var input=replacementIntent();prepareReplacement(signedReplacement(),input);var candidate=claimedReplacement(input.operationId());
        var h=candidateObserve(candidate.credential(),uuid());confirm(h);assertTrue(holds.claim(principal,h.id()).maySend());
        assertEquals("SEND_CLAIMED",holds.get(principal,old.id()).state());assertFalse(holds.claim(principal,old.id()).maySend());
        assertEquals("UNKNOWN",holds.cancel(principal,old.id()).state());assertEquals("UPSTREAM_FINISHED",holds.finish(principal,old.id(),true).state());
        String adoption=all("enterprise_ai_native_credential_adoption"),keys=all("enterprise_ai_native_credential");var desktop=desktopBusinessControl();
        assertEquals("SEND_CLAIMED",desktop.get(h.id()).get("state"));assertThrows(EnterpriseException.class,()->desktop.confirm(h.id(),sign(h,signingKey)));
        assertEquals(adoption,all("enterprise_ai_native_credential_adoption"));assertEquals(keys,all("enterprise_ai_native_credential"));assertEquals(1,candidate.keys().sends().get());
    }
    @ParameterizedTest @ValueSource(strings={"GRANT","SESSION","POLICY","ORIGINAL_KEY","CANDIDATE_KEY"})
    void businessCandidateAdoptionCurrentWithdrawalCannotConfirm(String change){
        var candidate=claimedCandidate();var h=candidateObserve(candidate.credential(),uuid());
        switch(change){case "GRANT"->jdbc.update("delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE'");case "SESSION"->jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());case "POLICY"->jdbc.update("update enterprise_ai_control_state set policy_epoch=policy_epoch+1 where instance_id=1");case "ORIGINAL_KEY"->candidate.keys().coordinator().revoke(prepared.credential());case "CANDIDATE_KEY"->candidate.keys().coordinator().revoke(candidate.credential());default->throw new AssertionError();}
        String keys=all("enterprise_ai_native_credential");assertThrows(EnterpriseException.class,()->desktopBusinessControl().confirm(h.id(),sign(h,signingKey)));
        assertEquals(0L,count("enterprise_ai_native_credential_adoption"));assertEquals("HELD",holds.get(principal,h.id()).state());assertEquals(keys,all("enterprise_ai_native_credential"));assertFalse(holds.claim(principal,h.id()).maySend());
    }
    @ParameterizedTest @ValueSource(strings={"AUDIT_FAILURE","LATE_GRANT_WITHDRAWAL"})
    void businessCandidateAdoptionCommitFailureRollsBackSignatureAdoptionAndOldWithdrawal(String failure){
        var candidate=claimedCandidate();var h=candidateObserve(candidate.credential(),uuid());String keys=all("enterprise_ai_native_credential"),deliveries=all("enterprise_ai_native_delivery"),events=all("enterprise_ai_native_credential_event");
        String action=failure.equals("AUDIT_FAILURE")?"raise exception 'explicit adoption audit failure';":"delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE';";
        jdbc.execute("create function adoption_audit_failure() returns trigger language plpgsql as $$begin if new.action='ADOPT_NATIVE_CREDENTIAL' then "+action+"end if;return new;end$$");jdbc.execute("create trigger adoption_audit_failure after insert on enterprise_audit for each row execute function adoption_audit_failure()");
        try{assertThrows(RuntimeException.class,()->desktopBusinessControl().confirm(h.id(),sign(h,signingKey)));}finally{jdbc.execute("drop trigger adoption_audit_failure on enterprise_audit");jdbc.execute("drop function adoption_audit_failure()");}
        assertEquals(h,holds.get(principal,h.id()));assertEquals(0L,count("enterprise_ai_native_credential_adoption"));assertEquals(keys,all("enterprise_ai_native_credential"));assertEquals(deliveries,all("enterprise_ai_native_delivery"));assertEquals(events,all("enterprise_ai_native_credential_event"));assertEquals(1L,count("enterprise_ai_model_grant_item"));
        confirm(h);assertTrue(holds.claim(principal,h.id()).maySend());assertEquals(1L,count("enterprise_ai_native_credential_adoption"));
    }
    @Test void businessCandidateAdoptionConcurrentConfirmationsHaveOneAdoptionAndOldRevocation() throws Exception {
        var candidate=claimedCandidate();var h=candidateObserve(candidate.credential(),uuid());String signature=sign(h,signingKey);var desktop=desktopBusinessControl();var barrier=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)){
            var one=pool.submit(()->{barrier.await();try{desktop.confirm(h.id(),signature);return true;}catch(EnterpriseException conflict){assertEquals("REQUEST_HOLD_CONFIRMATION_REPLAYED",conflict.code());return false;}});
            var two=pool.submit(()->{barrier.await();try{desktop.confirm(h.id(),signature);return true;}catch(EnterpriseException conflict){assertEquals("REQUEST_HOLD_CONFIRMATION_REPLAYED",conflict.code());return false;}});barrier.countDown();assertNotEquals(one.get(20,TimeUnit.SECONDS),two.get(20,TimeUnit.SECONDS));
        }
        assertTrue(holds.claim(principal,h.id()).maySend());assertFalse(holds.claim(principal,h.id()).maySend());assertEquals(1L,count("enterprise_ai_native_credential_adoption"));assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential_event where credential_id=?::uuid and state='REVOKED'",Long.class,prepared.credential()));
    }
    @Test void businessCandidateAdoptionSqlCannotForgeOrRewriteAdoptionOrReviveOriginalKey(){
        var candidate=claimedCandidate();var h=candidateObserve(candidate.credential(),uuid());
        String insert="insert into enterprise_ai_native_credential_adoption(credential_id,replaces_credential_id,hold_id,task_id,generation,binding_id,lease_id,lease_sequence,native_key_fingerprint,confirmation_hash) values(?::uuid,?::uuid,?::uuid,?::uuid,1,?::uuid,?::uuid,2,?,repeat('c',64))";
        assertThrows(DataAccessException.class,()->jdbc.update(insert,candidate.credential(),prepared.credential(),h.id(),prepared.task(),prepared.binding(),prepared.lease(),h.owner().nativeKeyFingerprint()));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_request_hold set state='CONFIRMED',confirmed_at=clock_timestamp(),confirmation_hash=repeat('c',64),version=version+1 where id=?::uuid",h.id()));
        assertEquals("HELD",holds.get(principal,h.id()).state());confirm(h);assertTrue(holds.claim(principal,h.id()).maySend());
        for(String sql:List.of("update enterprise_ai_native_credential_adoption set adopted_at=clock_timestamp() where credential_id=?::uuid","delete from enterprise_ai_native_credential_adoption where credential_id=?::uuid"))assertThrows(DataAccessException.class,()->jdbc.update(sql,candidate.credential()));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_credential set state='ACTIVE',cleanup_state='NOT_REQUESTED',version=version+1 where id=?::uuid",prepared.credential()));
        assertThrows(EnterpriseException.class,()->businessObserve(uuid()));assertEquals(1L,count("enterprise_ai_native_credential_adoption"));
    }
    @Test void businessGoalCandidateAdoptionCanConfirmAnActualSubsequentGoalTurn(){
        var candidate=claimedCandidate();String fingerprint=jdbc.queryForObject("select native_fingerprint from enterprise_ai_native_credential where id=?::uuid",String.class,candidate.credential());String thread=discoveryScope("business-turn").nativeThreadId();
        var h=holds.observeAuthenticated(principal,fingerprint,uuid(),thread,"goal-candidate-next","c".repeat(64));confirm(h);assertTrue(holds.claim(principal,h.id()).maySend());assertFalse(holds.claim(principal,h.id()).maySend());assertFalse(holds.executionDeadline(principal,h.id()).maySend());
        assertEquals(1L,count("enterprise_ai_native_credential_adoption"));assertEquals(1L,count("enterprise_ai_goal_turn_activation"));assertEquals("business-turn",jdbc.queryForObject("select native_turn_id from enterprise_ai_generation where task_id=?::uuid",String.class,prepared.task()));assertEquals("REVOKED",candidate.keys().coordinator().get(prepared.credential()).state());
    }
    private DesktopCredentialReplacementProof.Intent replacementIntentAt(String sequence){
        var original=replacementIntent();return new DesktopCredentialReplacementProof.Intent(1,original.operationId(),original.taskId(),original.generation(),
            original.preparationOperationId(),original.executionInstanceId(),original.expectedVersion(),sequence);
    }
    private DesktopReplacementKeyProof.Intent replacementKeyIntentAt(String replacement,String action,String sequence){
        var original=replacementKeyIntent(replacement,action);return new DesktopReplacementKeyProof.Intent(1,original.operationId(),original.taskId(),original.generation(),
            original.replacementOperationId(),original.executionInstanceId(),original.expectedVersion(),sequence,action);
    }
    private String claimSuccessor(ReplacementKeys keys,String operation,String sequence){
        issueReplacement(keys,replacementKeyIntentAt(operation,"ISSUE",sequence));
        claimReplacement(keys,replacementKeyIntentAt(operation,"CLAIM",sequence),(metadata,key)->assertTrue(key.length>0));
        return replacementCandidate(operation);
    }
    @ParameterizedTest @ValueSource(booleans={false,true})
    void businessSuccessorChainDiscoverySupportsTwoCandidatesWithoutGrantingSend(boolean v2){
        var registrations=registrationStore();var atomic=atomicAdmission();
        Hold root;
        if(v2){var original=provedRegistration(prepared.credential(),"business-turn");root=atomic.store().admit(principal,original.id()).original();}
        else root=replacementRunning(false);
        var keys=replacementKeys();var replacement=signedReplacement();
        String preparation=all("enterprise_ai_generation_preparation"),activation=all("enterprise_ai_native_turn_activation");
        String currentCredential=root.owner().credentialId();
        for(int ordinal=1;ordinal<=2;ordinal++){
            var intent=replacementIntentAt(Integer.toString(ordinal));prepareReplacement(replacement,intent);
            String credential=claimSuccessor(keys,intent.operationId(),Integer.toString(ordinal+1));
            var scope=new DiscoveryScope(root.owner().taskId(),root.owner().generation(),credential,root.owner().bindingId(),
                root.owner().leaseId(),root.owner().executionInstanceId(),root.owner().nativeThreadId(),root.nativeTurnId());
            var origin=store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()));
            // Main starts polling the claimed candidate while its predecessor's SSE is still active.
            // There need not be a pending model HTTP request yet, including for the second successor.
            if(v2){
                assertEquals(List.of(),registrations.desktopDiscover(scope));
                var currentScope=new DiscoveryScope(scope.taskId(),scope.generation(),currentCredential,scope.bindingId(),scope.leaseId(),scope.executionInstanceId(),scope.nativeThreadId(),scope.nativeTurnId());
                assertEquals(List.of(),registrations.desktopDiscover(currentScope,List.of(credential)));
                assertEquals("NOT_FOUND",assertThrows(EnterpriseException.class,()->registrations.desktopDiscover(currentScope,List.of(uuid()))).code());
                assertThrows(EnterpriseException.class,()->registrations.desktopDiscover(scope,List.of(credential)));
            }
            else assertEquals(List.of(),store.tx(()->holds.desktopDiscoverCommit(scope,origin)));
            assertEquals(ordinal,count("enterprise_ai_native_request_hold"));
            assertEquals(ordinal-1,count("enterprise_ai_native_credential_adoption"));
            var values=List.of(scope.taskId(),scope.generation(),scope.credentialId(),scope.bindingId(),scope.leaseId(),scope.executionInstanceId(),scope.nativeThreadId());
            for(int index=0;index<values.size();index++){
                var changed=new ArrayList<>(values);changed.set(index,index==1?"2":index==6?"another-thread":uuid());
                var foreign=new DiscoveryScope(changed.get(0),changed.get(1),changed.get(2),changed.get(3),changed.get(4),changed.get(5),changed.get(6),scope.nativeTurnId());
                assertEquals("NOT_FOUND",assertThrows(EnterpriseException.class,()->store.tx(()->{
                    GatewayRequestHoldStore.desktopDiscoverySourceCommit(store,foreign,origin);return null;
                })).code());
            }
            for(var foreign:List.of(
                new EnterpriseSessions.DesktopOrigin(uuid(),origin.enterpriseId(),42,1,"NORMAL",origin.expiresAt()),
                new EnterpriseSessions.DesktopOrigin(origin.reference(),origin.enterpriseId(),2,1,"NORMAL",origin.expiresAt())))
                assertEquals("NOT_FOUND",assertThrows(EnterpriseException.class,()->store.tx(()->{
                    GatewayRequestHoldStore.desktopDiscoverySourceCommit(store,scope,foreign);return null;
                })).code());
            if(v2){
                var c=jdbc.queryForMap("select native_fingerprint,route from enterprise_ai_native_credential where id=?::uuid",credential);
                var pending=registrations.register(principal,c.get("native_fingerprint").toString(),uuid(),scope.nativeThreadId(),scope.nativeTurnId(),c.get("route").toString(),"b".repeat(64));
                assertEquals(List.of(pending),registrations.desktopDiscover(scope));
                var currentScope=new DiscoveryScope(scope.taskId(),scope.generation(),currentCredential,scope.bindingId(),scope.leaseId(),scope.executionInstanceId(),scope.nativeThreadId(),scope.nativeTurnId());
                assertEquals(List.of(pending),registrations.desktopDiscover(currentScope,List.of(credential)));
                var another=registrations.register(principal,c.get("native_fingerprint").toString(),uuid(),scope.nativeThreadId(),scope.nativeTurnId(),c.get("route").toString(),"b".repeat(64));
                assertEquals("NATIVE_REQUEST_REGISTRATION_AMBIGUOUS",assertThrows(EnterpriseException.class,()->registrations.desktopDiscover(currentScope,List.of(credential))).code());
                registrations.cancel(principal,another.id());
                assertEquals(List.of(pending),registrations.desktopDiscover(currentScope,List.of(credential)));
                assertEquals(ordinal,count("enterprise_ai_native_request_hold"));
                assertEquals(ordinal-1,count("enterprise_ai_native_credential_adoption"));
                registrations.prove(pending.id(),registrationSignature(pending));
                assertTrue(atomic.store().admit(principal,pending.id()).maySend());
            }else{
                var pending=candidateObserve(credential,uuid());
                assertEquals(List.of(pending),store.tx(()->holds.desktopDiscoverCommit(scope,origin)));
                assertEquals(ordinal-1,count("enterprise_ai_native_credential_adoption"));
                confirm(pending);assertTrue(holds.claim(principal,pending.id()).maySend());
            }
            currentCredential=credential;
            assertEquals(ordinal,count("enterprise_ai_native_credential_adoption"));
            assertEquals(ordinal+1,new HistoricalTaskExecutionLimitFixture(store,"3","120","3").snapshot(prepared.task()).consumedCalls());
        }
        assertEquals(preparation,all("enterprise_ai_generation_preparation"));assertEquals(activation,all("enterprise_ai_native_turn_activation"));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_generation where task_id=?::uuid",Long.class,prepared.task()));
        assertEquals(3L,count("enterprise_ai_native_request_hold"));
        if(v2){assertEquals(3L,count("enterprise_ai_native_request_admission"));verify(atomic.catalog(),never()).currentCommit(any());}
    }
    @Test void businessSuccessorChainTwoActualAdoptionsKeepAncestorHoldsAndCumulativeLimits(){
        var root=replacementRunning(false);var service=signedReplacement();var one=replacementIntentAt("1");prepareReplacement(service,one);
        var keys=replacementKeys();String first=claimSuccessor(keys,one.operationId(),"2");var firstHold=candidateObserve(first,uuid());confirm(firstHold);assertTrue(holds.claim(principal,firstHold.id()).maySend());
        var frozen=new LinkedHashMap<String,String>();for(String table:List.of("enterprise_ai_generation_preparation","enterprise_ai_task","enterprise_ai_generation","enterprise_ai_native_turn_activation","enterprise_ai_task_execution_limit","enterprise_ai_task_execution_pointer","enterprise_ai_task_generation_clock"))frozen.put(table,all(table));
        var authority=businessAuthority();assertThrows(EnterpriseException.class,()->store.tx(()->authority.requireReplacementSourceCommit(prepared.credential(),2)));
        var two=replacementIntentAt("2");var accepted=prepareReplacement(service,two);assertEquals(first,((Map<?,?>)accepted.get("credential")).get("replacesCredentialId"));
        assertEquals(3,new HistoricalGatewayBindingLeaseFixture(store).get(prepared.lease()).sequence());
        assertTrue(jdbc.queryForObject("select enterprise_ai_native_adopted_key_is_current(?::uuid)",Boolean.class,first));
        store.tx(()->authority.requireReplacementSourceCommit(first,3));
        String second=claimSuccessor(keys,two.operationId(),"3");var secondHold=candidateObserve(second,uuid());confirm(secondHold);assertTrue(holds.claim(principal,secondHold.id()).maySend());
        assertEquals(2L,count("enterprise_ai_native_credential_adoption"));assertEquals(2L,count("enterprise_ai_native_credential_replacement"));assertEquals(2,keys.sends().get());
        assertFalse(jdbc.queryForObject("select enterprise_ai_native_credential_is_execution_leaf(?::uuid)",Boolean.class,first));
        assertTrue(jdbc.queryForObject("select enterprise_ai_native_adopted_key_is_current(?::uuid)",Boolean.class,second));
        for(Hold old:List.of(root,firstHold)){
            var deadline=holds.executionDeadline(principal,old.id());assertEquals("3",deadline.leaseSequence());assertFalse(deadline.maySend());
            assertEquals(old.owner(),holds.get(principal,old.id()).owner());assertEquals(old.ownerHash(),deadline.ownerHash());assertFalse(holds.claim(principal,old.id()).maySend());
            assertEquals("UPSTREAM_FINISHED",holds.finish(principal,old.id(),true).state());
        }
        assertEquals("UPSTREAM_FINISHED",holds.finish(principal,secondHold.id(),true).state());
        var counters=new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task());assertEquals(3,counters.consumedCalls());assertEquals(3,counters.limits().maxCalls());
        assertThrows(EnterpriseException.class,()->candidateObserve(second,uuid()));
        assertThrows(EnterpriseException.class,()->store.tx(()->authority.requireReplacementSourceCommit(first,3)));
        assertEquals("CONFIRMED",keys.coordinator().reconcile(first).cleanupState());assertEquals("ACTIVE",keys.coordinator().get(second).state());
        frozen.forEach((table,value)->assertEquals(value,all(table),table));
        assertEquals(accepted,service.operation(two.operationId()));assertEquals("1",root.owner().leaseSequence());assertEquals("2",firstHold.owner().leaseSequence());assertEquals("3",secondHold.owner().leaseSequence());
    }
    @Test void businessSuccessorChainAfterParentExpiryKeepsClaimedChildAndAutomaticCleanup() throws Exception {
        var first=claimedCandidate();var held=candidateObserve(first.credential(),uuid());confirm(held);assertTrue(holds.claim(principal,held.id()).maySend());
        assertEquals("CONFIRMED",first.keys().coordinator().reconcile(prepared.credential()).cleanupState());
        var next=replacementIntentAt("2");prepareReplacement(signedReplacement(),next);String child=claimSuccessor(first.keys(),next.operationId(),"3");
        Instant originalExpiry=EnterpriseStore.instant(jdbc.queryForObject("select native_expires_at from enterprise_ai_native_credential where id=?::uuid",Timestamp.class,first.credential()));
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(35);
        while(jdbc.queryForObject("select native_expires_at>clock_timestamp() from enterprise_ai_native_credential where id=?::uuid",Boolean.class,first.credential())&&System.nanoTime()<deadline)Thread.sleep(100);
        assertFalse(jdbc.queryForObject("select enterprise_ai_native_adopted_key_is_current(?::uuid)",Boolean.class,first.credential()));
        assertFalse(jdbc.queryForObject("select enterprise_ai_native_replacement_source_is_current(?::uuid)",Boolean.class,child));
        assertTrue(jdbc.queryForObject("select enterprise_ai_native_claimed_candidate_is_current(?::uuid)",Boolean.class,child));
        try(var worker=cleanupWorker(first.keys().coordinator())){worker.tick();}
        assertEquals("ACTIVE",first.keys().coordinator().get(first.credential()).state());
        var actual=candidateObserve(child,uuid());confirm(actual);assertTrue(holds.claim(principal,actual.id()).maySend());
        assertEquals(originalExpiry,EnterpriseStore.instant(jdbc.queryForObject("select native_expires_at from enterprise_ai_native_credential where id=?::uuid",Timestamp.class,first.credential())));
        cleanupRetryDue(first.credential());try(var worker=cleanupWorker(first.keys().coordinator())){worker.tick();}
        assertEquals("CONFIRMED",first.keys().coordinator().get(first.credential()).cleanupState());assertEquals("ACTIVE",first.keys().coordinator().get(child).state());
        assertEquals(2L,count("enterprise_ai_native_credential_adoption"));assertEquals(3,new HistoricalGatewayBindingLeaseFixture(store).get(prepared.lease()).sequence());
    }
    @Test void businessSuccessorChainClaimedOrObservedCandidateCannotPrepareAnother(){
        var candidate=claimedCandidate();var service=signedReplacement();
        assertFalse(jdbc.queryForObject("select enterprise_ai_native_credential_is_execution_leaf(?::uuid)",Boolean.class,candidate.credential()));
        assertThrows(EnterpriseException.class,()->prepareReplacement(service,replacementIntentAt("2")));
        var held=candidateObserve(candidate.credential(),uuid());
        assertThrows(EnterpriseException.class,()->prepareReplacement(service,replacementIntentAt("2")));
        confirm(held);
        assertEquals("BINDING_LEASE_REQUEST_PENDING",assertThrows(EnterpriseException.class,()->prepareReplacement(service,replacementIntentAt("2"))).code());
        assertEquals(1L,count("enterprise_ai_native_credential_replacement"));assertEquals(2,new HistoricalGatewayBindingLeaseFixture(store).get(prepared.lease()).sequence());
        assertTrue(holds.claim(principal,held.id()).maySend());assertEquals("ACCEPTED",prepareReplacement(service,replacementIntentAt("2")).get("state"));
    }
    @ParameterizedTest @ValueSource(strings={"GRANT","SESSION","POLICY","KEY","LEASE"})
    void businessSuccessorChainCurrentWithdrawalCannotRenewAdoptedLeaf(String change){
        var candidate=claimedCandidate();var held=candidateObserve(candidate.credential(),uuid());confirm(held);assertTrue(holds.claim(principal,held.id()).maySend());
        var service=signedReplacement();var intent=replacementIntentAt("2");var challenge=service.challenge(intent);
        switch(change){case "GRANT"->jdbc.update("delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE'");case "SESSION"->jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());case "POLICY"->jdbc.update("update enterprise_ai_control_state set policy_epoch=policy_epoch+1 where instance_id=1");case "KEY"->candidate.keys().coordinator().revoke(candidate.credential());case "LEASE"->new HistoricalGatewayBindingLeaseFixture(store).revoke(prepared.lease());default->throw new AssertionError();}
        String leases=all("enterprise_ai_binding_lease");assertThrows(EnterpriseException.class,()->service.prepare(intent,challenge.get("challengeId").toString(),replacementSignature(challenge,signingKey)));
        assertEquals(leases,all("enterprise_ai_binding_lease"));assertEquals(1L,count("enterprise_ai_native_credential_replacement"));
    }
    @Test void businessSuccessorChainStaleOrConcurrentIntentsCannotBranch() throws Exception {
        var candidate=claimedCandidate();var held=candidateObserve(candidate.credential(),uuid());confirm(held);assertTrue(holds.claim(principal,held.id()).maySend());
        var service=signedReplacement();assertThrows(EnterpriseException.class,()->prepareReplacement(service,replacementIntentAt("1")));
        var a=replacementIntentAt("2");var b=replacementIntentAt("2");var ca=service.challenge(a);var cb=service.challenge(b);var gate=new CountDownLatch(1);var accepted=new AtomicInteger();
        try(var pool=Executors.newFixedThreadPool(2)){
            var one=pool.submit(()->{gate.await();try{service.prepare(a,ca.get("challengeId").toString(),replacementSignature(ca,signingKey));accepted.incrementAndGet();}catch(EnterpriseException conflict){assertEquals(409,conflict.status());}return null;});
            var two=pool.submit(()->{gate.await();try{service.prepare(b,cb.get("challengeId").toString(),replacementSignature(cb,signingKey));accepted.incrementAndGet();}catch(EnterpriseException conflict){assertEquals(409,conflict.status());}return null;});gate.countDown();one.get(30,TimeUnit.SECONDS);two.get(30,TimeUnit.SECONDS);
        }
        assertEquals(1,accepted.get());assertEquals(2L,count("enterprise_ai_native_credential_replacement"));assertEquals(3,new HistoricalGatewayBindingLeaseFixture(store).get(prepared.lease()).sequence());
    }
    @Test void businessSuccessorChainSecondCandidateCannotRetargetAncestryOrAdoption(){
        var candidate=claimedCandidate();var held=candidateObserve(candidate.credential(),uuid());confirm(held);assertTrue(holds.claim(principal,held.id()).maySend());
        var second=replacementIntentAt("2");prepareReplacement(signedReplacement(),second);String child=claimSuccessor(candidate.keys(),second.operationId(),"3");
        var actual=candidateObserve(child,uuid());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_credential_replacement set replaces_credential_id=?::uuid where credential_id=?::uuid",prepared.credential(),child));
        assertThrows(DataAccessException.class,()->jdbc.update("insert into enterprise_ai_native_credential_adoption(credential_id,replaces_credential_id,hold_id,task_id,generation,binding_id,lease_id,lease_sequence,native_key_fingerprint,confirmation_hash) values(?::uuid,?::uuid,?::uuid,?::uuid,1,?::uuid,?::uuid,3,?,repeat('c',64))",child,prepared.credential(),actual.id(),prepared.task(),prepared.binding(),prepared.lease(),actual.owner().nativeKeyFingerprint()));
        assertEquals(1L,count("enterprise_ai_native_credential_adoption"));assertEquals("HELD",holds.get(principal,actual.id()).state());
        confirm(actual);assertTrue(holds.claim(principal,actual.id()).maySend());assertEquals(2L,count("enterprise_ai_native_credential_adoption"));
    }
    private DesktopCredentialCleanupService replacementCleanup(HistoricalGatewayCredentialFixture coordinator){
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
        var beans=new DefaultListableBeanFactory();if(coordinator!=null)beans.registerSingleton("runtime",(HistoricalNativeCredentialRuntimeFixture)()->coordinator);
        return new DesktopCredentialCleanupService(store,main,new ExecutionInstanceService(store,main),beans.getBeanProvider(NativeCredentialRuntime.class));
    }
    private String replacementAction(String credential,String action){return jdbc.queryForObject("select operation_id::text from enterprise_ai_replacement_key_receipt where credential_id=?::uuid and action=? and state='ACCEPTED'",String.class,credential,action);}
    private DesktopCredentialCleanupProof.Intent replacementCleanupIntent(String operation){return new DesktopCredentialCleanupProof.Intent(1,uuid(),prepared.task(),prepared.instance(),operation);}
    private static String cleanupSignature(Map<String,Object> c,KeyPair key){try{var signer=Signature.getInstance("Ed25519");signer.initSign(key.getPrivate());signer.update(DesktopCredentialCleanupProof.payload(c.get("taskId").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString()));return Base64.getEncoder().encodeToString(signer.sign());}catch(GeneralSecurityException failure){throw new AssertionError(failure);}}
    private Map<String,Object> cleanupCandidate(DesktopCredentialCleanupService service,DesktopCredentialCleanupProof.Intent input){var c=service.challenge(input);return service.revoke(input,c.get("challengeId").toString(),cleanupSignature(c,signingKey));}
    private NativeCredentialCleanupWorker cleanupWorker(HistoricalGatewayCredentialFixture coordinator){
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("runtime",(HistoricalNativeCredentialRuntimeFixture)()->coordinator);
        return new NativeCredentialCleanupWorker(new NativeCredentialCleanupStore(store),beans.getBeanProvider(NativeCredentialRuntime.class));
    }
    private void cleanupRetryDue(String credential){jdbc.update("update enterprise_ai_native_credential_cleanup_retry set retry_at=clock_timestamp()-interval '1 second' where credential_id=?::uuid",credential);}
    @Test void businessCleanupWorkerContinuesCommittedRevocationAfterLogoutAndRuntimeRecreation(){
        var candidate=claimedCandidate();var service=replacementCleanup(null);var input=replacementCleanupIntent(replacementAction(candidate.credential(),"CLAIM"));
        assertEquals("PENDING",((Map<?,?>)cleanupCandidate(service,input).get("credential")).get("cleanupState"));
        String preparation=all("enterprise_ai_generation_preparation"),limits=all("enterprise_ai_task_execution_limit");
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
        store.tx(()->{identities.revoke("hold-fixture");return null;});
        try(var worker=cleanupWorker(candidate.keys().coordinator())){worker.tick();}
        assertEquals("CONFIRMED",candidate.keys().coordinator().get(candidate.credential()).cleanupState());assertFalse(candidate.keys().nativeKeys().containsKey(candidate.credential()));
        assertEquals("ACTIVE",candidate.keys().coordinator().get(prepared.credential()).state());assertEquals(1,candidate.keys().sends().get());
        assertEquals(preparation,all("enterprise_ai_generation_preparation"));assertEquals(limits,all("enterprise_ai_task_execution_limit"));
        assertEquals(1L,jdbc.queryForObject("select attempt_count from enterprise_ai_native_credential_cleanup_retry where credential_id=?::uuid",Long.class,candidate.credential()));
        verify(candidate.keys().api(),times(1)).delete(any(),any());
    }
    @Test void businessCleanupWorkerUnknownDeleteBackoffSurvivesRestart(){
        var candidate=claimedCandidate();cleanupCandidate(replacementCleanup(null),replacementCleanupIntent(replacementAction(candidate.credential(),"ISSUE")));
        doReturn(false).when(candidate.keys().api()).delete(any(),any());
        try(var worker=cleanupWorker(candidate.keys().coordinator())){worker.tick();}
        assertEquals("PENDING",candidate.keys().coordinator().get(candidate.credential()).cleanupState());
        try(var restarted=cleanupWorker(candidate.keys().coordinator())){restarted.tick();}
        verify(candidate.keys().api(),times(1)).delete(any(),any());assertTrue(candidate.keys().nativeKeys().containsKey(candidate.credential()));
        assertEquals(true,jdbc.queryForObject("select retry_at>clock_timestamp() and claim_token is null and claim_expires_at is null from enterprise_ai_native_credential_cleanup_retry where credential_id=?::uuid",Boolean.class,candidate.credential()));
        cleanupRetryDue(candidate.credential());
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());candidate.keys().nativeKeys().remove(((KeySpecification)call.getArgument(0)).credentialId());return true;}).when(candidate.keys().api()).delete(any(),any());
        try(var restarted=cleanupWorker(candidate.keys().coordinator())){restarted.tick();restarted.tick();}
        assertEquals("CONFIRMED",candidate.keys().coordinator().get(candidate.credential()).cleanupState());assertEquals(1,candidate.keys().sends().get());verify(candidate.keys().api(),times(2)).delete(any(),any());
        assertEquals(2L,jdbc.queryForObject("select attempt_count from enterprise_ai_native_credential_cleanup_retry where credential_id=?::uuid",Long.class,candidate.credential()));
    }
    @Test void businessCleanupWorkerExpiredClaimsAreExclusiveAndLateReleaseCannotResetNewOwner() throws Exception {
        var candidate=claimedCandidate();cleanupCandidate(replacementCleanup(null),replacementCleanupIntent(replacementAction(candidate.credential(),"ISSUE")));
        var cleanup=new NativeCredentialCleanupStore(store);var gate=new CountDownLatch(1);var claims=new ConcurrentLinkedQueue<NativeCredentialCleanupStore.Work>();
        try(var pool=Executors.newFixedThreadPool(2)){var tasks=new ArrayList<Future<?>>();for(int i=0;i<2;i++)tasks.add(pool.submit(()->{gate.await();cleanup.claim().ifPresent(claims::add);return null;}));gate.countDown();for(var task:tasks)task.get(30,TimeUnit.SECONDS);}
        assertEquals(1,claims.size());var old=claims.element();assertEquals(candidate.credential(),old.credentialId());
        assertTrue(new NativeCredentialCleanupStore(store).claim().isEmpty());
        jdbc.update("update enterprise_ai_native_credential_cleanup_retry set retry_at=clock_timestamp()-interval '1 second',claim_expires_at=clock_timestamp()-interval '1 second' where credential_id=?::uuid",candidate.credential());
        var current=new NativeCredentialCleanupStore(store).claim().orElseThrow();assertNotEquals(old.claimToken(),current.claimToken());cleanup.release(old);
        assertEquals(current.claimToken(),jdbc.queryForObject("select claim_token::text from enterprise_ai_native_credential_cleanup_retry where credential_id=?::uuid",String.class,candidate.credential()));
        cleanup.release(current);assertEquals("PENDING",candidate.keys().coordinator().get(candidate.credential()).cleanupState());verify(candidate.keys().api(),never()).delete(any(),any());
    }
    @Test void businessCleanupWorkerIgnoresUnissuedAndUsableKeys(){
        String replacement=readyReplacement(),candidate=replacementCandidate(replacement);String before=all("enterprise_ai_native_credential");
        assertEquals("ISSUING",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,candidate));
        assertTrue(new NativeCredentialCleanupStore(store).claim().isEmpty());assertEquals(0L,count("enterprise_ai_native_credential_cleanup_retry"));assertEquals(before,all("enterprise_ai_native_credential"));
    }
    @Test void businessCleanupWorkerAfterOriginalExpiryPreservesClaimedHandoverThenDeletesRevokedParent() throws Exception {
        var candidate=claimedCandidate();var expiry=candidate.keys().coordinator().get(prepared.credential()).nativeExpiresAt();awaitOriginalExpiry();
        try(var worker=cleanupWorker(candidate.keys().coordinator())){worker.tick();}
        assertEquals("ACTIVE",candidate.keys().coordinator().get(prepared.credential()).state());assertEquals(expiry,candidate.keys().coordinator().get(prepared.credential()).nativeExpiresAt());
        verify(candidate.keys().api(),never()).delete(any(),any());
        var h=candidateObserve(candidate.credential(),uuid());confirm(h);holds.cancel(principal,h.id());assertEquals(1L,count("enterprise_ai_native_credential_adoption"));
        assertEquals("REVOKED",candidate.keys().coordinator().get(prepared.credential()).state());cleanupRetryDue(prepared.credential());
        try(var worker=cleanupWorker(candidate.keys().coordinator())){worker.tick();}
        assertEquals("CONFIRMED",candidate.keys().coordinator().get(prepared.credential()).cleanupState());assertEquals("ACTIVE",candidate.keys().coordinator().get(candidate.credential()).state());
        verify(candidate.keys().api()).delete(argThat(spec->spec.credentialId().equals(prepared.credential())),any());assertEquals(1,candidate.keys().sends().get());
    }
    @Test void businessCleanupWorkerAfterOriginalExpiryWithoutCandidateStillDeletesExpiredKey() throws Exception {
        var keys=replacementKeys();var expiry=keys.coordinator().get(prepared.credential()).nativeExpiresAt();awaitOriginalExpiry();
        try(var worker=cleanupWorker(keys.coordinator())){worker.tick();}
        assertEquals("EXPIRED",keys.coordinator().get(prepared.credential()).state());assertEquals("CONFIRMED",keys.coordinator().get(prepared.credential()).cleanupState());
        assertEquals(expiry,keys.coordinator().get(prepared.credential()).nativeExpiresAt());assertEquals(0,keys.sends().get());assertTrue(new NativeCredentialCleanupStore(store).claim().isEmpty());
    }
    @ParameterizedTest @ValueSource(strings={"ORIGIN","CERTIFICATE"})
    void businessCleanupWorkerWrongGatewayCannotDeleteOriginal(String change){
        var candidate=claimedCandidate();cleanupCandidate(replacementCleanup(null),replacementCleanupIntent(replacementAction(candidate.credential(),"ISSUE")));
        var wrong=new GatewayCredentialOwnership(store,"hold-fixture",change.equals("ORIGIN")?"https://other.fixture.invalid":"https://native.fixture.invalid",change.equals("CERTIFICATE")?"f".repeat(64):"e".repeat(64));
        var coordinator=new HistoricalGatewayCredentialFixture(store,new HistoricalGatewayBindingLeaseFixture(store),candidate.keys().api(),new GatewayCredentialDeliveryStore(replacementCache,new byte[32]),keyBindings,wrong);
        try(var worker=cleanupWorker(coordinator)){worker.tick();}
        assertEquals("PENDING",candidate.keys().coordinator().get(candidate.credential()).cleanupState());verify(candidate.keys().api(),never()).lookup(any());verify(candidate.keys().api(),never()).delete(any(),any());
        cleanupRetryDue(candidate.credential());try(var worker=cleanupWorker(candidate.keys().coordinator())){worker.tick();}
        assertEquals("CONFIRMED",candidate.keys().coordinator().get(candidate.credential()).cleanupState());assertEquals(1,candidate.keys().sends().get());
    }
    @Test void businessCleanupWorkerUnknownCreateAbsenceCannotConfirmOrReissue(){
        String replacement=readyReplacement(),candidate=replacementCandidate(replacement);var keys=replacementKeys();keys.duringGenerate().set(()->{throw new IllegalStateException("explicit lost native reply");});
        issueReplacement(keys,replacementKeyIntent(replacement,"ISSUE"));assertEquals("ISSUE_UNKNOWN",keys.coordinator().get(candidate).state());assertTrue(new NativeCredentialCleanupStore(store).claim().isEmpty());
        keys.coordinator().revoke(candidate);doReturn(Optional.empty()).when(keys.api()).lookup(any());
        try(var worker=cleanupWorker(keys.coordinator())){worker.tick();}
        assertEquals("PENDING",keys.coordinator().get(candidate).cleanupState());assertNull(keys.coordinator().get(candidate).fingerprint());assertTrue(keys.nativeKeys().containsKey(candidate));verify(keys.api(),never()).delete(any(),any());
        cleanupRetryDue(candidate);doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return Optional.ofNullable(keys.nativeKeys().get(((KeySpecification)call.getArgument(0)).credentialId()));}).when(keys.api()).lookup(any());
        try(var worker=cleanupWorker(keys.coordinator())){worker.tick();}
        assertEquals("REVOKED",keys.coordinator().get(candidate).state());assertEquals("CONFIRMED",keys.coordinator().get(candidate).cleanupState());assertFalse(keys.nativeKeys().containsKey(candidate));assertEquals(1,keys.sends().get());
    }
    @ParameterizedTest @ValueSource(strings={"ISSUE","CLAIM"})
    void businessReplacementCleanupSignedActionDeletesOnlyAdoptedCandidateAndKeepsInFlight(String action){
        var candidate=claimedCandidate();var h=candidateObserve(candidate.credential(),uuid());confirm(h);assertTrue(holds.claim(principal,h.id()).maySend());
        String adoption=all("enterprise_ai_native_credential_adoption"),prep=all("enterprise_ai_generation_preparation"),limits=all("enterprise_ai_task_execution_limit");
        var service=replacementCleanup(candidate.keys().coordinator());var input=replacementCleanupIntent(replacementAction(candidate.credential(),action));var c=service.challenge(input);String signature=cleanupSignature(c,signingKey);
        var result=service.revoke(input,c.get("challengeId").toString(),signature);assertEquals("ACCEPTED",result.get("state"));assertEquals(false,result.get("executionAuthorized"));
        var key=(Map<?,?>)result.get("credential");assertEquals(candidate.credential(),key.get("id"));assertEquals("REVOKED",key.get("state"));assertEquals("CONFIRMED",key.get("cleanupState"));
        assertFalse(candidate.keys().nativeKeys().containsKey(candidate.credential()));verify(candidate.keys().api()).delete(argThat(spec->spec.credentialId().equals(candidate.credential())),any());assertEquals(1,candidate.keys().sends().get());
        assertEquals("REVOKED",candidate.keys().coordinator().get(prepared.credential()).state());assertEquals("PENDING",candidate.keys().coordinator().get(prepared.credential()).cleanupState());
        assertEquals(result,service.operation(input.operationId()));assertEquals("CREDENTIAL_CLEANUP_SIGNATURE_REPLAYED",assertThrows(EnterpriseException.class,()->service.revoke(input,c.get("challengeId").toString(),signature)).code());
        assertEquals(adoption,all("enterprise_ai_native_credential_adoption"));assertEquals(prep,all("enterprise_ai_generation_preparation"));assertEquals(limits,all("enterprise_ai_task_execution_limit"));
        assertEquals("UPSTREAM_FINISHED",holds.finish(principal,h.id(),true).state());assertFalse(holds.claim(principal,h.id()).maySend());assertFalse(JSON.write(result).contains("sk-"));
    }
    @Test void businessReplacementCleanupDeleteWithoutAcknowledgmentStaysPendingAndGetDoesNotRetry(){
        var candidate=claimedCandidate();doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return false;}).when(candidate.keys().api()).delete(any(),any());
        var service=replacementCleanup(candidate.keys().coordinator());var input=replacementCleanupIntent(replacementAction(candidate.credential(),"ISSUE"));var result=cleanupCandidate(service,input);
        assertEquals("PENDING",((Map<?,?>)result.get("credential")).get("cleanupState"));assertTrue(candidate.keys().nativeKeys().containsKey(candidate.credential()));for(int i=0;i<3;i++)assertEquals(result,service.operation(input.operationId()));verify(candidate.keys().api(),times(1)).delete(any(),any());
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());candidate.keys().nativeKeys().remove(((KeySpecification)call.getArgument(0)).credentialId());return true;}).when(candidate.keys().api()).delete(any(),any());
        var retry=cleanupCandidate(service,replacementCleanupIntent(input.credentialOperationId()));assertEquals("CONFIRMED",((Map<?,?>)retry.get("credential")).get("cleanupState"));assertFalse(candidate.keys().nativeKeys().containsKey(candidate.credential()));verify(candidate.keys().api(),times(2)).delete(any(),any());assertEquals(1,candidate.keys().sends().get());
        assertEquals("ACTIVE",candidate.keys().coordinator().get(prepared.credential()).state());assertEquals("CONFIRMED",((Map<?,?>)service.operation(input.operationId()).get("credential")).get("cleanupState"));
    }
    @Test void businessReplacementCleanupUnavailableNativeRuntimeDoesNotUndoCommittedRevocation(){
        var candidate=claimedCandidate();var service=replacementCleanup(null);var input=replacementCleanupIntent(replacementAction(candidate.credential(),"CLAIM"));var result=cleanupCandidate(service,input);
        assertEquals("REVOKED",((Map<?,?>)result.get("credential")).get("state"));assertEquals("PENDING",((Map<?,?>)result.get("credential")).get("cleanupState"));verify(candidate.keys().api(),never()).delete(any(),any());assertEquals(result,service.operation(input.operationId()));
        var recovered=cleanupCandidate(replacementCleanup(candidate.keys().coordinator()),replacementCleanupIntent(input.credentialOperationId()));assertEquals("CONFIRMED",((Map<?,?>)recovered.get("credential")).get("cleanupState"));assertEquals(1,candidate.keys().sends().get());
    }
    @Test void businessReplacementCleanupWrongSignatureCannotConsumeOrWithdraw(){
        var candidate=claimedCandidate();var service=replacementCleanup(candidate.keys().coordinator());var input=replacementCleanupIntent(replacementAction(candidate.credential(),"ISSUE"));var c=service.challenge(input);String keys=all("enterprise_ai_native_credential");
        assertEquals("INSTANCE_PROOF_INVALID",assertThrows(EnterpriseException.class,()->service.revoke(input,c.get("challengeId").toString(),Base64.getEncoder().encodeToString(new byte[64]))).code());
        assertEquals(keys,all("enterprise_ai_native_credential"));assertEquals(0L,count("enterprise_ai_credential_cleanup_receipt"));assertNull(jdbc.queryForObject("select consumed_at from enterprise_ai_credential_cleanup_challenge where id=?::uuid",Timestamp.class,c.get("challengeId")));verify(candidate.keys().api(),never()).delete(any(),any());
    }
    @ParameterizedTest @ValueSource(strings={"MISSING","PREPARE","REJECTED"})
    void businessReplacementCleanupUnknownOrNonActionSourceRetainsOriginalRefusal(String source){
        var candidate=claimedCandidate();String operation=uuid();
        if(source.equals("PREPARE"))operation=jdbc.queryForObject("select replacement_operation_id::text from enterprise_ai_replacement_key_receipt where credential_id=?::uuid and action='ISSUE'",String.class,candidate.credential());
        if(source.equals("REJECTED")){
            String replacement=jdbc.queryForObject("select replacement_operation_id::text from enterprise_ai_replacement_key_receipt where credential_id=?::uuid and action='ISSUE'",String.class,candidate.credential());var normal=replacementKeyIntent(replacement,"ISSUE");
            var rejected=new DesktopReplacementKeyProof.Intent(1,normal.operationId(),normal.taskId(),normal.generation(),normal.replacementOperationId(),normal.executionInstanceId(),"2",normal.expectedLeaseSequence(),normal.action());assertThrows(EnterpriseException.class,()->issueReplacement(candidate.keys(),rejected));operation=rejected.operationId();
        }
        var service=replacementCleanup(candidate.keys().coordinator());var input=replacementCleanupIntent(operation);var c=service.challenge(input);String keys=all("enterprise_ai_native_credential");
        assertEquals("CREDENTIAL_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->service.revoke(input,c.get("challengeId").toString(),cleanupSignature(c,signingKey))).code());
        var original=service.operation(input.operationId());assertEquals("REJECTED",original.get("state"));assertFalse(original.containsKey("credential"));assertEquals(original,service.operation(input.operationId()));assertEquals(keys,all("enterprise_ai_native_credential"));verify(candidate.keys().api(),never()).delete(any(),any());
    }
    @ParameterizedTest @ValueSource(strings={"AUDIT_FAILURE","LATE_SESSION_WITHDRAWAL"})
    void businessReplacementCleanupCommitFailureRollsBackReceiptRevocationAndSignature(String failure){
        var candidate=claimedCandidate();var service=replacementCleanup(candidate.keys().coordinator());var input=replacementCleanupIntent(replacementAction(candidate.credential(),"CLAIM"));var c=service.challenge(input);String signature=cleanupSignature(c,signingKey);
        String keys=all("enterprise_ai_native_credential"),deliveries=all("enterprise_ai_native_delivery"),events=all("enterprise_ai_native_credential_event");
        String action=failure.equals("AUDIT_FAILURE")?"raise exception 'explicit cleanup audit failure';":"update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref='"+prepared.session()+"'::uuid;";
        jdbc.execute("create function replacement_cleanup_failure() returns trigger language plpgsql as $$begin if new.action='REVOKE_DESKTOP_CREDENTIAL' then "+action+"end if;return new;end$$");jdbc.execute("create trigger replacement_cleanup_failure after insert on enterprise_audit for each row execute function replacement_cleanup_failure()");
        try{assertThrows(RuntimeException.class,()->service.revoke(input,c.get("challengeId").toString(),signature));}finally{jdbc.execute("drop trigger replacement_cleanup_failure on enterprise_audit");jdbc.execute("drop function replacement_cleanup_failure()");}
        assertEquals(keys,all("enterprise_ai_native_credential"));assertEquals(deliveries,all("enterprise_ai_native_delivery"));assertEquals(events,all("enterprise_ai_native_credential_event"));assertEquals(0L,count("enterprise_ai_credential_cleanup_receipt"));assertNull(jdbc.queryForObject("select consumed_at from enterprise_ai_credential_cleanup_challenge where id=?::uuid",Timestamp.class,c.get("challengeId")));assertNull(jdbc.queryForObject("select revoked_at from enterprise_ai_desktop_session where ref=?::uuid",Timestamp.class,prepared.session()));verify(candidate.keys().api(),never()).delete(any(),any());
        assertEquals("CONFIRMED",((Map<?,?>)service.revoke(input,c.get("challengeId").toString(),signature).get("credential")).get("cleanupState"));
    }
    @Test void businessReplacementCleanupConcurrentSameSignatureHasOneCommandAndDelete() throws Exception {
        var candidate=claimedCandidate();var service=replacementCleanup(candidate.keys().coordinator());var input=replacementCleanupIntent(replacementAction(candidate.credential(),"ISSUE"));var c=service.challenge(input);String signature=cleanupSignature(c,signingKey);var gate=new CountDownLatch(1);var states=new ConcurrentLinkedQueue<String>();
        try(var pool=Executors.newFixedThreadPool(2)){var tasks=new ArrayList<Future<?>>();for(int i=0;i<2;i++)tasks.add(pool.submit(()->{gate.await();try{states.add(service.revoke(input,c.get("challengeId").toString(),signature).get("state").toString());}catch(EnterpriseException conflict){states.add(conflict.code());}return null;}));gate.countDown();for(var task:tasks)task.get(30,TimeUnit.SECONDS);}
        assertEquals(Set.of("ACCEPTED","CREDENTIAL_CLEANUP_SIGNATURE_REPLAYED"),new HashSet<>(states));assertEquals(1L,count("enterprise_ai_credential_cleanup_receipt"));verify(candidate.keys().api(),times(1)).delete(any(),any());assertEquals(1,candidate.keys().sends().get());
    }
    @Test void businessReplacementCleanupFreshLegalOwnerCanCleanOldSessionCandidate(){
        var candidate=claimedCandidate();String originalSession=prepared.session();businessBootstrapFreshOrigin(90);jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",originalSession);
        var service=replacementCleanup(candidate.keys().coordinator());var input=replacementCleanupIntent(replacementAction(candidate.credential(),"CLAIM"));var result=cleanupCandidate(service,input);
        assertEquals(prepared.session(),result.get("sessionRef"));assertEquals("CONFIRMED",((Map<?,?>)result.get("credential")).get("cleanupState"));assertEquals("ACTIVE",candidate.keys().coordinator().get(prepared.credential()).state());assertEquals(1,candidate.keys().sends().get());
    }
    @Test void businessReplacementCleanupSqlCannotRetargetCandidateConsentToOriginalKey(){
        var candidate=claimedCandidate();String operation=replacementAction(candidate.credential(),"ISSUE");assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_credential_cleanup_source(?::uuid,?::uuid)",Long.class,operation,prepared.task()));assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_credential_cleanup_source(?::uuid,?::uuid)",Long.class,operation,uuid()));
        var service=replacementCleanup(candidate.keys().coordinator());var input=replacementCleanupIntent(operation);var c=service.challenge(input);String keys=all("enterprise_ai_native_credential");
        assertThrows(DataAccessException.class,()->store.tx(()->{
            jdbc.update("update enterprise_ai_credential_cleanup_challenge set consumed_at=clock_timestamp() where id=?::uuid",c.get("challengeId"));new GatewayCredentialRevocationService(store).revokeCommit(prepared.credential(),prepared.delivery());
            jdbc.update("insert into enterprise_ai_credential_cleanup_receipt(operation_id,task_id,state,http_status,credential_id,delivery_id) values(?::uuid,?::uuid,'ACCEPTED',200,?::uuid,?::uuid)",input.operationId(),prepared.task(),prepared.credential(),prepared.delivery());return null;
        }));assertEquals(keys,all("enterprise_ai_native_credential"));assertEquals(0L,count("enterprise_ai_credential_cleanup_receipt"));verify(candidate.keys().api(),never()).delete(any(),any());
        assertEquals("CONFIRMED",((Map<?,?>)service.revoke(input,c.get("challengeId").toString(),cleanupSignature(c,signingKey)).get("credential")).get("cleanupState"));
    }
    @ParameterizedTest @ValueSource(strings={"GRANT","POLICY","STOP","GATEWAY"})
    void businessReplacementCleanupSurvivesBusinessWithdrawal(String change){
        var candidate=claimedCandidate();var h=candidateObserve(candidate.credential(),uuid());confirm(h);holds.cancel(principal,h.id());
        switch(change){case "GRANT"->jdbc.update("delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE'");case "POLICY"->jdbc.update("update enterprise_ai_control_state set policy_epoch=policy_epoch+1 where instance_id=1");case "STOP"->recordLifecycle(lifecycle(),lifecycleIntent("STOP",null,null));case "GATEWAY"->store.tx(()->{identities.revoke("hold-fixture");return null;});default->throw new AssertionError();}
        var result=cleanupCandidate(replacementCleanup(candidate.keys().coordinator()),replacementCleanupIntent(replacementAction(candidate.credential(),"CLAIM")));
        assertEquals("ACCEPTED",result.get("state"));assertEquals("CONFIRMED",((Map<?,?>)result.get("credential")).get("cleanupState"));assertEquals(1L,count("enterprise_ai_native_credential_adoption"));assertEquals(1,candidate.keys().sends().get());
    }
    @Test void businessSignedCredentialCleanupKeepsOriginalAcceptedActionSource(){
        var coordinator=mock(HistoricalGatewayCredentialFixture.class);var service=businessCredentialService(coordinator);var issue=businessCredentialIntent();var c=service.challenge(issue);service.issue(issue,c.get("challengeId").toString(),credentialSignature(c,signingKey));
        var input=replacementCleanupIntent(issue.operationId());var result=cleanupCandidate(replacementCleanup(null),input);assertEquals("ACCEPTED",result.get("state"));assertEquals(prepared.credential(),((Map<?,?>)result.get("credential")).get("id"));assertEquals("CONFIRMED",((Map<?,?>)result.get("credential")).get("cleanupState"));assertEquals(0L,count("enterprise_ai_replacement_key_receipt"));assertEquals(false,result.get("executionAuthorized"));
    }
    @Test void businessReplacementKeyIssuesAndClaimsOnceWithoutAdoptionOrOldRevocation(){
        String replacement=readyReplacement(),candidate=replacementCandidate(replacement);var keys=replacementKeys();
        String old=jdbc.queryForObject("select row_to_json(c)::text from enterprise_ai_native_credential c where id=?::uuid",String.class,prepared.credential());
        String prep=all("enterprise_ai_generation_preparation"),task=all("enterprise_ai_task"),lease=all("enterprise_ai_binding_lease"),holdsBefore=all("enterprise_ai_native_request_hold");
        var issue=replacementKeyIntent(replacement,"ISSUE");var result=issueReplacement(keys,issue);assertEquals("ACCEPTED",result.get("state"));assertEquals("ACTIVE",((Map<?,?>)result.get("credential")).get("state"));assertEquals(false,result.get("executionAuthorized"));assertEquals("UNCONFIRMED",result.get("adoptionState"));assertEquals(1,keys.sends().get());
        assertEquals(1L,replacementCache.getKeys().count());String encrypted=replacementCache.<String>getBucket(GatewayCredentialDeliveryStore.name(jdbc.queryForObject("select delivery_id::text from enterprise_ai_native_credential where id=?::uuid",String.class,candidate))).get();assertNotNull(encrypted);assertFalse(encrypted.contains("sk-"));
        var material=new AtomicReference<char[]>();var claim=replacementKeyIntent(replacement,"CLAIM");claimReplacement(keys,claim,(metadata,key)->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());assertEquals(keys.nativeKeys().get(candidate),metadata);assertTrue(new String(key).startsWith("sk-replacement-delivery-fixture-"));material.set(key);});
        assertNotNull(material.get());for(char c:material.get())assertEquals('\0',c);assertEquals(0L,replacementCache.getKeys().count());
        assertEquals("CLAIMED",jdbc.queryForObject("select state from enterprise_ai_native_delivery where credential_id=?::uuid",String.class,candidate));
        assertEquals(old,jdbc.queryForObject("select row_to_json(c)::text from enterprise_ai_native_credential c where id=?::uuid",String.class,prepared.credential()));assertEquals(prep,all("enterprise_ai_generation_preparation"));assertEquals(task,all("enterprise_ai_task"));assertEquals(lease,all("enterprise_ai_binding_lease"));assertEquals(holdsBefore,all("enterprise_ai_native_request_hold"));
        assertThrows(EnterpriseException.class,()->store.tx(()->businessAuthority().currentCommit(candidate,uuid(),Phase.OBSERVE)));
        assertFalse(JSON.write(keys.service().operation(claim.operationId())).contains("sk-"));assertEquals(2L,count("enterprise_ai_replacement_key_receipt"));
    }
    @Test void businessReplacementKeyGenericIssueAndSqlRemainClosedWithoutSeparateConsent(){
        String replacement=readyReplacement(),candidate=replacementCandidate(replacement);var keys=replacementKeys();
        assertEquals("NATIVE_CREDENTIAL_REPLACEMENT_NOT_CONNECTED",assertThrows(EnterpriseException.class,()->keys.coordinator().execute(candidate)).code());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",candidate));assertEquals(0,keys.sends().get());
        var issue=replacementKeyIntent(replacement,"ISSUE");issueReplacement(keys,issue);String delivery=jdbc.queryForObject("select delivery_id::text from enterprise_ai_native_credential where id=?::uuid",String.class,candidate);
        assertEquals("NATIVE_CREDENTIAL_REPLACEMENT_NOT_CONNECTED",assertThrows(EnterpriseException.class,()->keys.coordinator().claim(delivery,prepared.session(),prepared.instance(),(metadata,key)->fail())).code());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_delivery set state='CLAIMING',claim_nonce=gen_random_uuid(),claim_started_at=clock_timestamp(),version=version+1 where id=?::uuid",delivery));
        assertEquals("AVAILABLE",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,delivery));
    }
    @Test void businessReplacementKeyReplayAndFreshIntentCannotCreateOrClaimTwice(){
        String replacement=readyReplacement();var keys=replacementKeys();var issue=replacementKeyIntent(replacement,"ISSUE");var c=keys.service().challenge(issue);String signature=replacementKeySignature(c,signingKey);
        keys.service().issue(issue,c.get("challengeId").toString(),signature);assertEquals("REPLACEMENT_KEY_SIGNATURE_REPLAYED",assertThrows(EnterpriseException.class,()->keys.service().issue(issue,c.get("challengeId").toString(),signature)).code());
        assertThrows(EnterpriseException.class,()->issueReplacement(keys,replacementKeyIntent(replacement,"ISSUE")));var claim=replacementKeyIntent(replacement,"CLAIM");var recipients=new AtomicInteger();claimReplacement(keys,claim,(metadata,key)->recipients.incrementAndGet());
        assertThrows(EnterpriseException.class,()->claimReplacement(keys,replacementKeyIntent(replacement,"CLAIM"),(metadata,key)->recipients.incrementAndGet()));for(int i=0;i<3;i++)keys.service().operation(issue.operationId());assertEquals(1,keys.sends().get());assertEquals(1,recipients.get());
    }
    @Test void businessReplacementKeyConcurrentDifferentIssueSignaturesHaveOneNativeSend() throws Exception {
        String replacement=readyReplacement();var keys=replacementKeys();var a=replacementKeyIntent(replacement,"ISSUE");var b=replacementKeyIntent(replacement,"ISSUE");var ca=keys.service().challenge(a);var cb=keys.service().challenge(b);var gate=new CountDownLatch(1);var accepted=new AtomicInteger();
        try(var pool=Executors.newFixedThreadPool(2)){var tasks=List.of(pool.submit(()->{gate.await();try{keys.service().issue(a,ca.get("challengeId").toString(),replacementKeySignature(ca,signingKey));accepted.incrementAndGet();}catch(EnterpriseException denied){ }return null;}),pool.submit(()->{gate.await();try{keys.service().issue(b,cb.get("challengeId").toString(),replacementKeySignature(cb,signingKey));accepted.incrementAndGet();}catch(EnterpriseException denied){ }return null;}));gate.countDown();for(var task:tasks)task.get(20,TimeUnit.SECONDS);}
        assertEquals(1,accepted.get());assertEquals(1,keys.sends().get());assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_replacement_key_receipt where state='ACCEPTED'",Long.class));
    }
    @Test void businessReplacementKeyClaimOutputFailureConsumesAndRevokesOnlyCandidate(){
        String replacement=readyReplacement(),candidate=replacementCandidate(replacement);var keys=replacementKeys();issueReplacement(keys,replacementKeyIntent(replacement,"ISSUE"));
        var material=new AtomicReference<char[]>();assertThrows(EnterpriseException.class,()->claimReplacement(keys,replacementKeyIntent(replacement,"CLAIM"),(metadata,key)->{material.set(key);throw new IllegalStateException("explicit output loss");}));
        for(char c:material.get())assertEquals('\0',c);assertEquals("REVOKED",keys.coordinator().get(candidate).state());assertEquals("ACTIVE",keys.coordinator().get(prepared.credential()).state());assertEquals("INVALIDATED",jdbc.queryForObject("select state from enterprise_ai_native_delivery where credential_id=?::uuid",String.class,candidate));assertEquals(0L,replacementCache.getKeys().count());
        assertEquals("CONFIRMED",keys.coordinator().reconcile(candidate).cleanupState());assertFalse(keys.nativeKeys().containsKey(candidate));assertEquals(1,keys.sends().get());
    }
    @Test void businessReplacementKeyLostCreateReplyNeverResendsOrRecoversMaterial(){
        String replacement=readyReplacement(),candidate=replacementCandidate(replacement);var keys=replacementKeys();keys.duringGenerate().set(()->{throw new IllegalStateException("explicit lost native reply");});var intent=replacementKeyIntent(replacement,"ISSUE");
        issueReplacement(keys,intent);assertEquals("ISSUE_UNKNOWN",keys.coordinator().get(candidate).state());assertEquals(0L,replacementCache.getKeys().count());assertTrue(keys.nativeKeys().containsKey(candidate));
        keys.service().operation(intent.operationId());keys.coordinator().execute(candidate);assertThrows(EnterpriseException.class,()->issueReplacement(keys,replacementKeyIntent(replacement,"ISSUE")));assertThrows(EnterpriseException.class,()->claimReplacement(keys,replacementKeyIntent(replacement,"CLAIM"),(metadata,key)->fail()));assertEquals(1,keys.sends().get());
        keys.coordinator().revoke(candidate);assertEquals("CONFIRMED",keys.coordinator().reconcile(candidate).cleanupState());assertFalse(keys.nativeKeys().containsKey(candidate));assertEquals("ACTIVE",keys.coordinator().get(prepared.credential()).state());
    }
    @ParameterizedTest @ValueSource(strings={"GRANT","POLICY","KEY"})
    void businessReplacementKeyCurrentWithdrawalRejectsWithoutNativeSend(String change){
        String replacement=readyReplacement();var keys=replacementKeys();var intent=replacementKeyIntent(replacement,"ISSUE");var c=keys.service().challenge(intent);
        switch(change){case "GRANT"->jdbc.update("delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE'");case "POLICY"->jdbc.update("update enterprise_ai_control_state set policy_epoch=policy_epoch+1 where instance_id=1");case "KEY"->keys.coordinator().revoke(prepared.credential());default->throw new AssertionError();}
        assertThrows(EnterpriseException.class,()->keys.service().issue(intent,c.get("challengeId").toString(),replacementKeySignature(c,signingKey)));assertEquals("REJECTED",keys.service().operation(intent.operationId()).get("state"));assertEquals(0,keys.sends().get());assertEquals(0L,replacementCache.getKeys().count());
    }
    @ParameterizedTest @ValueSource(strings={"VERSION","SEQUENCE"})
    void businessReplacementKeyStaleVersionOrSequenceCannotAuthorizeNativeSend(String stale){
        String replacement=readyReplacement();var keys=replacementKeys();var current=replacementKeyIntent(replacement,"ISSUE");
        var input=new DesktopReplacementKeyProof.Intent(1,current.operationId(),current.taskId(),current.generation(),replacement,current.executionInstanceId(),
            "VERSION".equals(stale)?"2":current.expectedVersion(),"SEQUENCE".equals(stale)?"1":current.expectedLeaseSequence(),"ISSUE");
        var c=keys.service().challenge(input);var failure=assertThrows(EnterpriseException.class,()->keys.service().issue(input,c.get("challengeId").toString(),replacementKeySignature(c,signingKey)));
        assertEquals("VERSION".equals(stale)?"TASK_VERSION_CONFLICT":"REPLACEMENT_KEY_SOURCE_UNAVAILABLE",failure.code());
        assertEquals("REJECTED",keys.service().operation(input.operationId()).get("state"));assertEquals(0,keys.sends().get());assertEquals(0L,replacementCache.getKeys().count());
    }
    @Test void businessReplacementKeyAuditFailureAndLateWithdrawalRollBackConsent(){
        String replacement=readyReplacement();var keys=replacementKeys();var intent=replacementKeyIntent(replacement,"ISSUE");var c=keys.service().challenge(intent);
        jdbc.execute("create function replacement_key_audit_failure() returns trigger language plpgsql as $$begin if new.action='AUTHORIZE_DESKTOP_REPLACEMENT_KEY' then raise exception 'explicit audit failure';end if;return new;end$$");jdbc.execute("create trigger replacement_key_audit_failure before insert on enterprise_audit for each row execute function replacement_key_audit_failure()");
        try{assertThrows(DataAccessException.class,()->keys.service().issue(intent,c.get("challengeId").toString(),replacementKeySignature(c,signingKey)));}finally{jdbc.execute("drop trigger replacement_key_audit_failure on enterprise_audit");jdbc.execute("drop function replacement_key_audit_failure()");}
        assertEquals(0L,count("enterprise_ai_replacement_key_receipt"));assertNull(jdbc.queryForObject("select consumed_at from enterprise_ai_replacement_key_challenge where id=?::uuid",Timestamp.class,c.get("challengeId")));assertEquals(0,keys.sends().get());
        jdbc.execute("create function replacement_key_late_withdrawal() returns trigger language plpgsql as $$begin if new.action='AUTHORIZE_DESKTOP_REPLACEMENT_KEY' then delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE';end if;return new;end$$");jdbc.execute("create trigger replacement_key_late_withdrawal before insert on enterprise_audit for each row execute function replacement_key_late_withdrawal()");
        try{assertThrows(EnterpriseException.class,()->keys.service().issue(intent,c.get("challengeId").toString(),replacementKeySignature(c,signingKey)));}finally{jdbc.execute("drop trigger replacement_key_late_withdrawal on enterprise_audit");jdbc.execute("drop function replacement_key_late_withdrawal()");}
        assertEquals(0L,count("enterprise_ai_replacement_key_receipt"));assertEquals(1L,count("enterprise_ai_model_grant_item"));assertEquals(0,keys.sends().get());
        keys.service().issue(intent,c.get("challengeId").toString(),replacementKeySignature(c,signingKey));assertEquals(1,keys.sends().get());
    }
    @Test void businessReplacementKeyLateWithdrawalDuringNativeCreateCannotDeliver(){
        String replacement=readyReplacement(),candidate=replacementCandidate(replacement);var keys=replacementKeys();keys.duringGenerate().set(()->jdbc.update("delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE'"));
        issueReplacement(keys,replacementKeyIntent(replacement,"ISSUE"));assertEquals("ISSUE_UNKNOWN",keys.coordinator().get(candidate).state());assertEquals(0L,replacementCache.getKeys().count());assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_delivery where credential_id=?::uuid",Long.class,candidate));
        assertThrows(EnterpriseException.class,()->claimReplacement(keys,replacementKeyIntent(replacement,"CLAIM"),(metadata,key)->fail()));keys.coordinator().revoke(candidate);assertEquals("CONFIRMED",keys.coordinator().reconcile(candidate).cleanupState());assertEquals(1,keys.sends().get());
    }
    @Test void businessReplacementKeySqlCannotForgeReceiptOrReopenConsumedAction(){
        String replacement=readyReplacement(),candidate=replacementCandidate(replacement);var keys=replacementKeys();var intent=replacementKeyIntent(replacement,"ISSUE");var c=keys.service().challenge(intent);
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_replacement_key_challenge set consumed_at=clock_timestamp() where id=?::uuid",c.get("challengeId")));
        assertThrows(DataAccessException.class,()->jdbc.update("insert into enterprise_ai_replacement_key_receipt(operation_id,action,state,http_status,task_version,replacement_operation_id,credential_id,delivery_id) select ?::uuid,'ISSUE','ACCEPTED',200,2,?::uuid,id,delivery_id from enterprise_ai_native_credential where id=?::uuid",intent.operationId(),replacement,candidate));
        keys.service().issue(intent,c.get("challengeId").toString(),replacementKeySignature(c,signingKey));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_replacement_key_receipt where operation_id=?::uuid",intent.operationId()));assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_replacement_key_receipt set task_version=3 where operation_id=?::uuid",intent.operationId()));assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_replacement_key_challenge set consumed_at=null where id=?::uuid",c.get("challengeId")));
    }
    private HistoricalDesktopCredentialReplacementServiceFixture signedReplacement(){
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
        var authority=businessAuthority();var beans=new DefaultListableBeanFactory();beans.registerSingleton("authority",authority.historicalScope());
        beans.registerSingleton("replacements",new HistoricalNativeCredentialReplacementIntentFixture(store,authority.historicalScope(),new HistoricalGatewayBindingLeaseFixture(store),keyBindings,gatewayOwner));
        return new HistoricalDesktopCredentialReplacementServiceFixture(store,main,new ExecutionInstanceService(store,main),beans.getBeanProvider(HistoricalNativeBusinessRequestScopeFixture.class),beans.getBeanProvider(HistoricalNativeCredentialReplacementIntentFixture.class));
    }
    private DesktopCredentialReplacementProof.Intent replacementIntent(){return new DesktopCredentialReplacementProof.Intent(1,uuid(),prepared.task(),"1",
        jdbc.queryForObject("select operation_id::text from enterprise_ai_generation_preparation where task_id=?::uuid",String.class,prepared.task()),prepared.instance(),
        jdbc.queryForObject("select version::text from enterprise_ai_task where id=?::uuid",String.class,prepared.task()),"1");}
    private static String replacementSignature(Map<String,Object> c,KeyPair key){try{var signer=Signature.getInstance("Ed25519");signer.initSign(key.getPrivate());signer.update(DesktopCredentialReplacementProof.payload(c.get("taskId").toString(),c.get("generation").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString()));return Base64.getEncoder().encodeToString(signer.sign());}catch(GeneralSecurityException failure){throw new AssertionError(failure);}}
    private Map<String,Object> prepareReplacement(HistoricalDesktopCredentialReplacementServiceFixture service,DesktopCredentialReplacementProof.Intent input){var c=service.challenge(input);return service.prepare(input,c.get("challengeId").toString(),replacementSignature(c,signingKey));}
    @ParameterizedTest @ValueSource(strings={"GRANT","SESSION","AUTH_VERSION","GATEWAY","POLICY","MODEL"})
    void businessSuccessorChainSendClaimRechecksFinalAuthority(String change){
        var candidate=claimedCandidate();var held=candidateObserve(candidate.credential(),uuid());confirm(held);
        var authority=businessAuthority();var changed=new AtomicBoolean();
        var probe=new HistoricalGatewayRequestHoldFixture(store,JSON,identities,new Authority(){
            @Override public Owner currentCommit(String credentialId,String logicalRequestId,Phase phase){return authority.currentCommit(credentialId,logicalRequestId,phase);}
            @Override public void confirmTurnCommit(Hold confirmed){throw new AssertionError("send-only regression");}
            @Override public void requireDispatchCommit(Hold confirmed){
                authority.requireDispatchCommit(confirmed);
                switch(change){
                    case "GRANT"->jdbc.update("delete from enterprise_ai_model_grant_item where model_id=200");
                    case "SESSION"->jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
                    case "AUTH_VERSION"->jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=42");
                    case "GATEWAY"->identities.revoke("hold-fixture");
                    case "POLICY"->jdbc.update("update enterprise_ai_control_state set policy_epoch=policy_epoch+1 where instance_id=1");
                    case "MODEL"->jdbc.update("update enterprise_ai_model set enabled=false where id=200");
                    default->throw new AssertionError(change);
                }
                changed.set(true);
            }
        });
        var frozen=new LinkedHashMap<String,String>();
        for(String table:List.of("enterprise_ai_native_request_hold","enterprise_ai_model_grant_item","enterprise_ai_desktop_session","sys_user","enterprise_ai_gateway_service_identity","enterprise_ai_control_state","enterprise_ai_model"))frozen.put(table,all(table));
        var failure=assertThrows(RuntimeException.class,()->probe.claim(principal,held.id()));
        assertTrue(failure instanceof EnterpriseException||failure instanceof DataAccessException,"Only the original business authorization or PG guard may deny the send");
        assertTrue(changed.get(),"The late revocation must succeed before the original authorization or PG guard rejects the send");
        frozen.forEach((table,value)->assertEquals(value,all(table),table));
        assertEquals("CONFIRMED",holds.get(principal,held.id()).state());
    }
    /** Opt-in diagnosis includes the original final authorization and deferred PG guards, then rolls back every attempt. */
    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.successor-profile",matches="true")
    void businessSuccessorChainSendClaimPlannerObservation() throws Exception {
        var candidate=claimedCandidate();var held=candidateObserve(candidate.credential(),uuid());confirm(held);
        data.setMaximumPoolSize(1);var authority=businessAuthority();
        var functions=List.of("enterprise_ai_native_credential_is_execution_leaf(uuid)",
            "enterprise_ai_native_replacement_source_is_current(uuid)","enterprise_ai_native_claimed_candidate_is_current(uuid)",
            "enterprise_ai_native_adopted_key_is_current(uuid)","enterprise_ai_native_candidate_source_is_current(uuid)",
            "enterprise_ai_native_turn_hold_source_is_current(uuid,boolean)");
        String originalSettings=jdbc.queryForObject("show join_collapse_limit",String.class);
        var originalFunctions=new LinkedHashMap<String,String>();
        for(String function:functions)originalFunctions.put(function,jdbc.queryForObject("select pg_get_functiondef(?::regprocedure)",String.class,function));
        var frozen=new LinkedHashMap<String,String>();
        for(String table:List.of("enterprise_ai_native_request_hold","enterprise_ai_native_credential_adoption","enterprise_ai_binding_lease","enterprise_ai_task_execution_limit","enterprise_ai_task_generation_clock"))frozen.put(table,all(table));
        var records=new ArrayList<Map<String,Object>>();
        for(String mode:List.of("ORIGINAL","ALL","TURN","SOURCE","BRANCHES","ALL","ORIGINAL","ALL")){
            var rollback=new IllegalStateException("explicit full send-claim observation rollback");
            var phases=new LinkedHashMap<String,Object>();long started=System.nanoTime();
            var probe=new HistoricalGatewayRequestHoldFixture(store,JSON,identities,new Authority(){
                @Override public Owner currentCommit(String credentialId,String logicalRequestId,Phase phase){
                    for(int i=0;i<functions.size();i++)if(mode.equals("ALL")||mode.equals("TURN")&&i==5||mode.equals("SOURCE")&&i==4||mode.equals("BRANCHES")&&i>0&&i<4)
                        jdbc.execute("alter function "+functions.get(i)+" set join_collapse_limit=1");
                    long phaseStarted=System.nanoTime();var owner=authority.currentCommit(credentialId,logicalRequestId,phase);
                    phases.put("currentAuthorityMillis",TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-phaseStarted));return owner;
                }
                @Override public void confirmTurnCommit(Hold confirmed){throw new AssertionError("send-only observation");}
                @Override public void requireDispatchCommit(Hold confirmed){
                    long phaseStarted=System.nanoTime();authority.requireDispatchCommit(confirmed);
                    phases.put("dispatchAuthorityMillis",TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-phaseStarted));
                    TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
                        @Override public void beforeCommit(boolean readOnly){
                            jdbc.execute("set constraints all immediate");
                            assertEquals("SEND_CLAIMED",jdbc.queryForObject("select state from enterprise_ai_native_request_hold where id=?::uuid",String.class,held.id()));
                            phases.put("mode",mode);phases.put("durationMillis",TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-started));records.add(phases);
                            throw rollback;
                        }
                    });
                }
            });
            assertSame(rollback,assertThrows(IllegalStateException.class,()->probe.claim(principal,held.id())));
            assertEquals(originalSettings,jdbc.queryForObject("show join_collapse_limit",String.class));
            originalFunctions.forEach((function,definition)->assertEquals(definition,jdbc.queryForObject("select pg_get_functiondef(?::regprocedure)",String.class,function)));
            frozen.forEach((table,value)->assertEquals(value,all(table),table));
        }
        java.nio.file.Files.writeString(Path.of("target/native-successor-send-claim-plan-observation.json"),JSON.write(Map.of("observations",records,"functionDefinitions",originalFunctions,"rolledBackEveryClaim",true)));
    }
    /** Compare repeated real GOAL candidate claims without changing a function or committing a send. */
    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.claim-cache-profile",matches="true")
    void businessGoalSendClaimPlanCacheObservation() throws Exception {
        var candidate=claimedCandidate();data.setMaximumPoolSize(1);
        assertEquals("GOAL",jdbc.queryForObject("select execution_mode from enterprise_ai_generation_preparation where task_id=?::uuid",String.class,prepared.task()));
        String original=jdbc.queryForObject("show plan_cache_mode",String.class);
        var records=new ArrayList<Map<String,Object>>();
        for(String mode:List.of("auto","auto","auto","auto","auto","force_generic_plan","force_custom_plan","force_generic_plan","force_custom_plan","auto")){
            var held=candidateObserve(candidate.credential(),uuid());confirm(held);var authority=businessAuthority();
            var frozen=new LinkedHashMap<String,String>();
            for(String table:List.of("enterprise_ai_native_request_hold","enterprise_ai_native_credential_adoption","enterprise_ai_binding_lease","enterprise_ai_task_execution_limit","enterprise_ai_task_generation_clock"))frozen.put(table,all(table));
            var rollback=new IllegalStateException("explicit send claim plan-cache observation rollback");
            long started=System.nanoTime();var phases=new LinkedHashMap<String,Object>();
            var probe=new HistoricalGatewayRequestHoldFixture(store,JSON,identities,new Authority(){
                @Override public Owner currentCommit(String credentialId,String logicalRequestId,Phase phase){
                    jdbc.execute("set local plan_cache_mode="+mode);long phaseStarted=System.nanoTime();
                    var result=authority.currentCommit(credentialId,logicalRequestId,phase);
                    phases.put("currentAuthorityMillis",TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-phaseStarted));return result;
                }
                @Override public void confirmTurnCommit(Hold h){throw new AssertionError("send-only observation");}
                @Override public void requireDispatchCommit(Hold h){
                    authority.requireDispatchCommit(h);
                    TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
                        @Override public void beforeCommit(boolean readOnly){
                            jdbc.execute("set constraints all immediate");
                            assertEquals("SEND_CLAIMED",jdbc.queryForObject("select state from enterprise_ai_native_request_hold where id=?::uuid",String.class,h.id()));
                            phases.put("mode",mode);phases.put("durationMillis",TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-started));records.add(phases);throw rollback;
                        }
                    });
                }
            });
            assertSame(rollback,assertThrows(IllegalStateException.class,()->probe.claim(principal,held.id())));
            assertEquals(original,jdbc.queryForObject("show plan_cache_mode",String.class));
            frozen.forEach((table,value)->assertEquals(value,all(table),table));
            assertEquals("CONFIRMED",holds.get(principal,held.id()).state());holds.cancel(principal,held.id());
        }
        java.nio.file.Files.writeString(Path.of("target/native-goal-send-claim-cache-observation.json"),JSON.write(Map.of("observations",records,"rolledBackEveryClaim",true,"productionFunctionDefinitionsChanged",false,"modelQualificationFixture",true)));
    }
    /** Opt-in diagnosis includes the original final authorization and deferred PG guards, then rolls back every attempt. */
    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.renewal-profile",matches="true")
    void businessSignedReplacementPlannerObservation() throws Exception {
        replacementRunning(true);data.setMaximumPoolSize(1);var service=signedReplacement();
        String original=jdbc.queryForObject("show join_collapse_limit",String.class),leases=all("enterprise_ai_binding_lease");
        var records=new ArrayList<Map<String,Object>>();
        for(String collapse:List.of("8","1","8","1")){
            var rollback=new IllegalStateException("explicit planner observation rollback");
            assertSame(rollback,assertThrows(IllegalStateException.class,()->store.tx(()->{
                jdbc.execute("set local join_collapse_limit="+collapse);long started=System.nanoTime();
                assertEquals("ACCEPTED",prepareReplacement(service,replacementIntent()).get("state"));
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
                    @Override public void beforeCommit(boolean readOnly){
                        jdbc.execute("set constraints all immediate");
                        records.add(Map.of("requestedJoinCollapseLimit",collapse,"effectiveJoinCollapseLimit",jdbc.queryForObject("show join_collapse_limit",String.class),
                            "durationMillis",TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-started)));
                        throw rollback;
                    }
                });return null;
            })));
            assertEquals(original,jdbc.queryForObject("show join_collapse_limit",String.class));
            assertEquals(leases,all("enterprise_ai_binding_lease"));assertEquals(0L,count("enterprise_ai_native_credential_replacement"));
            assertEquals(0L,count("enterprise_ai_credential_replacement_receipt"));
        }
        java.nio.file.Files.writeString(Path.of("target/native-renewal-plan-observation.json"),JSON.write(Map.of("observations",records)));
    }
    @Test void businessSignedReplacementPlannerDoesNotLeakAfterCommitOrRollback(){
        replacementRunning(true);data.setMaximumPoolSize(1);var service=signedReplacement();
        String original=jdbc.queryForObject("show join_collapse_limit",String.class),leases=all("enterprise_ai_binding_lease");
        Integer backend=jdbc.queryForObject("select pg_backend_pid()",Integer.class);assertNotEquals("1",original);
        java.util.function.Supplier<Void> prepare=()->{
            assertEquals(backend,jdbc.queryForObject("select pg_backend_pid()",Integer.class));
            assertEquals("ACCEPTED",prepareReplacement(service,replacementIntent()).get("state"));
            assertEquals("1",jdbc.queryForObject("show join_collapse_limit",String.class));return null;
        };
        var rollback=new IllegalStateException("explicit planner rollback");
        assertSame(rollback,assertThrows(IllegalStateException.class,()->store.tx(()->{prepare.get();throw rollback;})));
        assertEquals(backend,jdbc.queryForObject("select pg_backend_pid()",Integer.class));
        assertEquals(original,jdbc.queryForObject("show join_collapse_limit",String.class));
        assertEquals(leases,all("enterprise_ai_binding_lease"));assertEquals(0L,count("enterprise_ai_native_credential_replacement"));
        store.tx(prepare);
        assertEquals(backend,jdbc.queryForObject("select pg_backend_pid()",Integer.class));
        assertEquals(original,jdbc.queryForObject("show join_collapse_limit",String.class));
        assertEquals(1L,count("enterprise_ai_native_credential_replacement"));
    }
    @Test void businessSignedReplacementRenewsAndPreparesAtomicallyWithoutChangingOriginalFacts(){
        var first=replacementRunning(false);var service=signedReplacement();var input=replacementIntent();
        var before=new LinkedHashMap<String,String>();for(String table:List.of("enterprise_ai_generation_preparation","enterprise_ai_task","enterprise_ai_generation","enterprise_ai_task_execution_limit","enterprise_ai_task_generation_clock","enterprise_ai_native_request_hold","enterprise_ai_native_delivery"))before.put(table,all(table));
        String key=jdbc.queryForObject("select row_to_json(c)::text from enterprise_ai_native_credential c where id=?::uuid",String.class,prepared.credential());
        var receipt=prepareReplacement(service,input);assertEquals("ACCEPTED",receipt.get("state"));assertEquals(false,receipt.get("executionAuthorized"));assertEquals("UNCONFIRMED",receipt.get("adoptionState"));
        var lease=(Map<?,?>)receipt.get("lease");assertEquals("1",lease.get("sequenceBefore"));assertEquals("2",lease.get("sequenceAfter"));assertEquals(2,new HistoricalGatewayBindingLeaseFixture(store).get(prepared.lease()).sequence());
        assertEquals(key,jdbc.queryForObject("select row_to_json(c)::text from enterprise_ai_native_credential c where id=?::uuid",String.class,prepared.credential()));before.forEach((table,value)->assertEquals(value,all(table),table));
        assertEquals(receipt,service.operation(input.operationId()));assertEquals(1L,count("enterprise_ai_credential_replacement_receipt"));assertEquals(1L,count("enterprise_ai_native_credential_replacement"));assertEquals(2L,count("enterprise_ai_native_credential"));
        assertEquals("UPSTREAM_FINISHED",holds.finish(principal,first.id(),true).state());assertFalse(holds.claim(principal,first.id()).maySend());
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_audit where action='PREPARE_DESKTOP_KEY_REPLACEMENT'",Long.class));
    }
    @Test void businessSignedReplacementReplayedSignatureAndGetCannotRenewAgain(){
        replacementRunning(true);var service=signedReplacement();var input=replacementIntent();var c=service.challenge(input);String signature=replacementSignature(c,signingKey);
        var receipt=service.prepare(input,c.get("challengeId").toString(),signature);String lease=all("enterprise_ai_binding_lease"),events=all("enterprise_ai_binding_lease_event");
        assertEquals("REPLACEMENT_SIGNATURE_REPLAYED",assertThrows(EnterpriseException.class,()->service.prepare(input,c.get("challengeId").toString(),signature)).code());
        assertEquals(c,service.challenge(input));assertEquals(receipt,service.operation(input.operationId()));assertEquals(receipt,service.operation(input.operationId()));
        assertEquals(lease,all("enterprise_ai_binding_lease"));assertEquals(events,all("enterprise_ai_binding_lease_event"));
        store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='REVOKED',cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;});
        assertEquals(receipt,service.operation(input.operationId()));
    }
    @Test void businessSignedReplacementConcurrentSameSignatureHasOneRenewal() throws Exception {
        replacementRunning(true);var service=signedReplacement();var input=replacementIntent();var c=service.challenge(input);String signature=replacementSignature(c,signingKey);var gate=new CountDownLatch(1);var states=new ConcurrentLinkedQueue<String>();
        try(var pool=Executors.newFixedThreadPool(2)){var jobs=new ArrayList<Future<?>>();for(int i=0;i<2;i++)jobs.add(pool.submit(()->{gate.await();try{states.add(service.prepare(input,c.get("challengeId").toString(),signature).get("state").toString());}catch(EnterpriseException failure){states.add(failure.code());}return null;}));gate.countDown();for(var job:jobs)job.get(30,TimeUnit.SECONDS);}
        assertEquals(Set.of("ACCEPTED","REPLACEMENT_SIGNATURE_REPLAYED"),new HashSet<>(states));assertEquals(1L,count("enterprise_ai_credential_replacement_receipt"));assertEquals(2,new HistoricalGatewayBindingLeaseFixture(store).get(prepared.lease()).sequence());
    }
    @Test void businessSignedReplacementConcurrentDifferentIntentsDoNotRenewTwice() throws Exception {
        replacementRunning(true);var service=signedReplacement();var first=replacementIntent();var second=replacementIntent();var a=service.challenge(first);var b=service.challenge(second);var gate=new CountDownLatch(1);var accepted=new AtomicInteger();
        try(var pool=Executors.newFixedThreadPool(2)){var jobs=new ArrayList<Future<?>>();for(var entry:List.of(Map.entry(first,a),Map.entry(second,b)))jobs.add(pool.submit(()->{gate.await();try{service.prepare(entry.getKey(),entry.getValue().get("challengeId").toString(),replacementSignature(entry.getValue(),signingKey));accepted.incrementAndGet();}catch(EnterpriseException failure){assertEquals("REQUEST_HOLD_BUSINESS_SOURCE_UNAVAILABLE",failure.code());}return null;}));gate.countDown();for(var job:jobs)job.get(30,TimeUnit.SECONDS);}
        assertEquals(1,accepted.get());assertEquals(2L,count("enterprise_ai_credential_replacement_receipt"));assertEquals(1L,count("enterprise_ai_native_credential_replacement"));assertEquals(2,new HistoricalGatewayBindingLeaseFixture(store).get(prepared.lease()).sequence());
    }
    @Test void businessSignedReplacementInvalidSignatureCannotConsumeOrRenew() throws Exception {
        replacementRunning(true);var service=signedReplacement();var input=replacementIntent();var c=service.challenge(input);
        assertEquals("INSTANCE_PROOF_INVALID",assertThrows(EnterpriseException.class,()->service.prepare(input,c.get("challengeId").toString(),replacementSignature(c,KeyPairGenerator.getInstance("Ed25519").generateKeyPair()))).code());
        assertEquals(0L,count("enterprise_ai_credential_replacement_receipt"));assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_credential_replacement_challenge where consumed_at is not null",Long.class));assertEquals(1,new HistoricalGatewayBindingLeaseFixture(store).get(prepared.lease()).sequence());
    }
    @ParameterizedTest @ValueSource(strings={"GRANT","DEPARTMENT","KEY","POLICY","STOP"})
    void businessSignedReplacementWithdrawalBecomesOriginalRefusalWithoutRenewing(String change){
        replacementRunning(true);var service=signedReplacement();var input=replacementIntent();var c=service.challenge(input);String lease=all("enterprise_ai_binding_lease");
        switch(change){case "GRANT"->jdbc.update("delete from enterprise_ai_model_grant_item where model_id=200");case "DEPARTMENT"->jdbc.update("update sys_user set dept_id=101 where user_id=42");case "KEY"->store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='REVOKED',cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;});case "POLICY"->jdbc.update("update enterprise_ai_control_state set policy_epoch=policy_epoch+1 where instance_id=1");case "STOP"->recordLifecycle(lifecycle(),lifecycleIntent("STOP",null,null));default->throw new AssertionError(change);}
        assertThrows(EnterpriseException.class,()->service.prepare(input,c.get("challengeId").toString(),replacementSignature(c,signingKey)));assertEquals("REJECTED",service.operation(input.operationId()).get("state"));
        assertEquals(lease,all("enterprise_ai_binding_lease"));assertEquals(0L,count("enterprise_ai_native_credential_replacement"));assertEquals(1L,count("enterprise_ai_credential_replacement_receipt"));
    }
    @Test void businessSignedReplacementPreparedGenerationCannotRenew(){
        var service=signedReplacement();var input=replacementIntent();assertThrows(EnterpriseException.class,()->prepareReplacement(service,input));
        assertEquals("REJECTED",service.operation(input.operationId()).get("state"));assertEquals(1,new HistoricalGatewayBindingLeaseFixture(store).get(prepared.lease()).sequence());assertEquals("PREPARED",generation());
    }
    @Test void businessSignedReplacementAuditFailureRollsBackLeaseCandidateReceiptAndConsumption(){
        replacementRunning(true);var service=signedReplacement();var input=replacementIntent();var c=service.challenge(input);String leases=all("enterprise_ai_binding_lease"),events=all("enterprise_ai_binding_lease_event");
        jdbc.execute("create function replacement_audit_failure() returns trigger language plpgsql as $$begin if new.action='PREPARE_DESKTOP_KEY_REPLACEMENT' then raise exception 'injected replacement audit failure';end if;return new;end$$");jdbc.execute("create trigger replacement_audit_failure before insert on enterprise_audit for each row execute function replacement_audit_failure()");
        try{assertThrows(DataAccessException.class,()->service.prepare(input,c.get("challengeId").toString(),replacementSignature(c,signingKey)));}finally{jdbc.execute("drop trigger replacement_audit_failure on enterprise_audit");jdbc.execute("drop function replacement_audit_failure()");}
        assertEquals(leases,all("enterprise_ai_binding_lease"));assertEquals(events,all("enterprise_ai_binding_lease_event"));assertEquals(0L,count("enterprise_ai_credential_replacement_receipt"));assertEquals(0L,count("enterprise_ai_native_credential_replacement"));assertEquals(1L,count("enterprise_ai_native_credential"));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_credential_replacement_challenge where consumed_at is not null",Long.class));assertEquals("ACCEPTED",service.prepare(input,c.get("challengeId").toString(),replacementSignature(c,signingKey)).get("state"));
    }
    @ParameterizedTest @ValueSource(strings={"GRANT","SESSION","AUTH"})
    void businessSignedReplacementLateWithdrawalRollsBackAllChanges(String change){
        replacementRunning(true);var service=signedReplacement();var input=replacementIntent();var c=service.challenge(input);String leases=all("enterprise_ai_binding_lease"),events=all("enterprise_ai_binding_lease_event");
        String origins=all("enterprise_ai_desktop_session"),instances=all("enterprise_ai_execution_instance"),users=all("sys_user");
        String withdrawal=switch(change){
            case "GRANT"->"delete from enterprise_ai_model_grant_item where model_id=200;";
            case "SESSION"->"update enterprise_ai_desktop_session set revoked_at=clock_timestamp();";
            case "AUTH"->"update sys_user set auth_version=auth_version+1 where user_id=42;";
            default->throw new AssertionError(change);
        };
        jdbc.execute("create function replacement_late_grant() returns trigger language plpgsql as $$begin if new.action='PREPARE_DESKTOP_KEY_REPLACEMENT' then "+withdrawal+"end if;return new;end$$");jdbc.execute("create trigger replacement_late_grant before insert on enterprise_audit for each row execute function replacement_late_grant()");
        try{assertThrows(EnterpriseException.class,()->service.prepare(input,c.get("challengeId").toString(),replacementSignature(c,signingKey)));}finally{jdbc.execute("drop trigger replacement_late_grant on enterprise_audit");jdbc.execute("drop function replacement_late_grant()");}
        assertEquals(leases,all("enterprise_ai_binding_lease"));assertEquals(events,all("enterprise_ai_binding_lease_event"));assertEquals(0L,count("enterprise_ai_credential_replacement_receipt"));assertEquals(0L,count("enterprise_ai_native_credential_replacement"));assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_model_grant_item where model_id=200",Long.class));
        assertEquals(origins,all("enterprise_ai_desktop_session"));assertEquals(instances,all("enterprise_ai_execution_instance"));assertEquals(users,all("sys_user"));
    }
    @Test void businessSignedReplacementSqlCannotConsumeWithoutReceiptOrRewriteHistory(){
        replacementRunning(true);var service=signedReplacement();var input=replacementIntent();var c=service.challenge(input);
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_credential_replacement_challenge set consumed_at=clock_timestamp() where id=?::uuid",c.get("challengeId")));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_credential_replacement_challenge set expires_at=expires_at+interval '1 second' where id=?::uuid",c.get("challengeId")));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_credential_replacement_challenge where id=?::uuid",c.get("challengeId")));
        assertThrows(DataAccessException.class,()->jdbc.update("insert into enterprise_ai_credential_replacement_receipt(operation_id,state,error_code,http_status) values(?::uuid,'REJECTED','FORGED',409)",input.operationId()));
        var receipt=service.prepare(input,c.get("challengeId").toString(),replacementSignature(c,signingKey));assertEquals(receipt,service.operation(input.operationId()));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_credential_replacement_receipt set lease_expires_at=lease_expires_at+interval '1 second'"));assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_credential_replacement_receipt"));
    }
    @ParameterizedTest @ValueSource(strings={"VERSION","SEQUENCE"})
    void businessSignedReplacementStaleSignedVersionOrSequenceHasNoLeaseEffect(String field){
        replacementRunning(true);var service=signedReplacement();var value=replacementIntent();var input=new DesktopCredentialReplacementProof.Intent(1,value.operationId(),value.taskId(),value.generation(),value.preparationOperationId(),value.executionInstanceId(),field.equals("VERSION")?"1":value.expectedVersion(),field.equals("SEQUENCE")?"2":value.expectedLeaseSequence());
        String leases=all("enterprise_ai_binding_lease"),events=all("enterprise_ai_binding_lease_event");assertThrows(EnterpriseException.class,()->prepareReplacement(service,input));
        assertEquals("REJECTED",service.operation(input.operationId()).get("state"));assertEquals(leases,all("enterprise_ai_binding_lease"));assertEquals(events,all("enterprise_ai_binding_lease_event"));assertEquals(0L,count("enterprise_ai_native_credential_replacement"));
    }
    @ParameterizedTest @ValueSource(strings={"HELD","CONFIRMED"})
    void businessSignedReplacementWaitsForPendingSendAndRetainsOriginalRejection(String state){
        replacementRunning(true);var old=businessObserve(uuid());if(state.equals("CONFIRMED"))confirm(old);
        String facts=all("enterprise_ai_native_request_hold"),leases=all("enterprise_ai_binding_lease"),events=all("enterprise_ai_binding_lease_event");
        var service=signedReplacement();var input=replacementIntent();var challenge=service.challenge(input);String signature=replacementSignature(challenge,signingKey);
        assertEquals("BINDING_LEASE_REQUEST_PENDING",assertThrows(EnterpriseException.class,()->service.prepare(input,challenge.get("challengeId").toString(),signature)).code());
        var receipt=service.operation(input.operationId());assertEquals("REJECTED",receipt.get("state"));assertEquals("BINDING_LEASE_REQUEST_PENDING",receipt.get("errorCode"));
        assertEquals(facts,all("enterprise_ai_native_request_hold"));assertEquals(leases,all("enterprise_ai_binding_lease"));assertEquals(events,all("enterprise_ai_binding_lease_event"));assertEquals(0L,count("enterprise_ai_native_credential_replacement"));
        assertEquals("REPLACEMENT_SIGNATURE_REPLAYED",assertThrows(EnterpriseException.class,()->service.prepare(input,challenge.get("challengeId").toString(),signature)).code());
        if(state.equals("HELD"))confirm(old);assertTrue(holds.claim(principal,old.id()).maySend());
        assertEquals("ACCEPTED",prepareReplacement(service,replacementIntent()).get("state"));assertEquals(receipt,service.operation(input.operationId()));
        assertEquals("UPSTREAM_FINISHED",holds.finish(principal,old.id(),true).state());assertFalse(holds.claim(principal,old.id()).maySend());
    }
    @ParameterizedTest @ValueSource(strings={"HELD","CONFIRMED"})
    void businessDirectSqlRenewalCannotInvalidatePendingSend(String state){
        replacementRunning(true);var old=businessObserve(uuid());if(state.equals("CONFIRMED"))confirm(old);
        String leases=all("enterprise_ai_binding_lease"),events=all("enterprise_ai_binding_lease_event"),facts=all("enterprise_ai_native_request_hold");
        var denied=assertThrows(DataAccessException.class,this::renewLeaseSql);assertTrue(denied.getMessage().contains("BINDING_LEASE_REQUEST_PENDING"));
        assertEquals(leases,all("enterprise_ai_binding_lease"));assertEquals(events,all("enterprise_ai_binding_lease_event"));assertEquals(facts,all("enterprise_ai_native_request_hold"));
        if(state.equals("HELD"))confirm(old);assertTrue(holds.claim(principal,old.id()).maySend());renewLeaseSql();
        assertEquals(2,new HistoricalGatewayBindingLeaseFixture(store).get(prepared.lease()).sequence());assertEquals("UPSTREAM_FINISHED",holds.finish(principal,old.id(),true).state());
    }
    @Test void businessCancelledPendingSendAllowsRenewalWithoutReopeningOldRequest(){
        replacementRunning(true);var old=businessObserve(uuid());assertEquals("CANCELLED",holds.cancel(principal,old.id()).state());
        assertEquals(2,new HistoricalGatewayBindingLeaseFixture(store).renew(prepared.lease(),1).sequence());assertFalse(holds.claim(principal,old.id()).maySend());
        var fresh=businessObserve(uuid());assertEquals("2",fresh.owner().leaseSequence());confirm(fresh);assertTrue(holds.claim(principal,fresh.id()).maySend());
    }
    @Test void businessRevocationNeverWaitsForPendingSend(){
        replacementRunning(true);var old=businessObserve(uuid());var revoked=new HistoricalGatewayBindingLeaseFixture(store).revoke(prepared.lease());
        assertEquals("REVOKED",revoked.state());assertEquals(2,revoked.sequence());assertThrows(EnterpriseException.class,()->confirm(old));
        assertEquals("HELD",holds.get(principal,old.id()).state());assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_binding_lease_event where event_type='RENEWED'",Long.class));
    }
    @Test void businessExpiredPendingSendNoLongerBlocksRenewalAndCannotReopen() throws Exception {
        replacementRunning(true);var old=businessObserve(uuid());String facts=all("enterprise_ai_native_request_hold");
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(12);
        while(System.nanoTime()<deadline&&jdbc.queryForObject("select expires_at>clock_timestamp() from enterprise_ai_native_request_hold where id=?::uuid",Boolean.class,old.id()))Thread.sleep(25);
        assertFalse(jdbc.queryForObject("select expires_at>clock_timestamp() from enterprise_ai_native_request_hold where id=?::uuid",Boolean.class,old.id()),"The actual PG hold deadline must elapse");
        assertEquals(2,new HistoricalGatewayBindingLeaseFixture(store).renew(prepared.lease(),1).sequence());assertEquals(facts,all("enterprise_ai_native_request_hold"));
        assertEquals("EXPIRED",confirm(old).state());assertFalse(holds.claim(principal,old.id()).maySend());
        assertEquals("EXPIRED",holds.get(principal,old.id()).state());
    }
    @ParameterizedTest @ValueSource(strings={"HELD","CONFIRMED"})
    void businessReplacementKeyDeliveryWhileOldSendPendingUsesAcceptedRenewal(String state){
        String replacement=readyReplacement();var keys=replacementKeys();
        var old=businessObserve(uuid());if(state.equals("CONFIRMED"))confirm(old);
        String facts=all("enterprise_ai_native_request_hold"),lease=all("enterprise_ai_binding_lease");
        assertTrue(jdbc.queryForObject("select enterprise_ai_binding_lease_has_pending_request(?::uuid)",Boolean.class,prepared.lease()));
        assertEquals("ACCEPTED",issueReplacement(keys,replacementKeyIntent(replacement,"ISSUE")).get("state"));
        assertEquals(facts,all("enterprise_ai_native_request_hold"));assertEquals(lease,all("enterprise_ai_binding_lease"));
        // Each action starts with its own actually live 10-second pending request.
        // Serial ISSUE+CLAIM does not extend an earlier request's deadline.
        holds.cancel(principal,old.id());var duringClaim=businessObserve(uuid());if(state.equals("CONFIRMED"))confirm(duringClaim);
        String claimFacts=all("enterprise_ai_native_request_hold");
        assertTrue(jdbc.queryForObject("select enterprise_ai_binding_lease_has_pending_request(?::uuid)",Boolean.class,prepared.lease()));
        var claim=replacementKeyIntent(replacement,"CLAIM");claimReplacement(keys,claim,(metadata,key)->assertTrue(key.length>0));
        assertEquals("ACCEPTED",keys.service().operation(claim.operationId()).get("state"));assertEquals(claimFacts,all("enterprise_ai_native_request_hold"));assertEquals(lease,all("enterprise_ai_binding_lease"));
        assertEquals("ACTIVE",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));assertEquals(0L,count("enterprise_ai_native_credential_adoption"));
    }
    @Test void businessConcurrentObservedRequestCommitsBeforeSqlRenewalIsRejected() throws Exception {
        replacementRunning(true);var authority=spy(businessAuthority());var entered=new CountDownLatch(1);var release=new CountDownLatch(1);
        doAnswer(call->{var owner=(Owner)call.callRealMethod();entered.countDown();assertTrue(release.await(10,TimeUnit.SECONDS));return owner;}).when(authority).authenticatedObserveCommit(anyString(),anyString());
        holds=new HistoricalGatewayRequestHoldFixture(store,JSON,identities,authority);
        try(var pool=Executors.newFixedThreadPool(2)){
            var observation=pool.submit(()->businessObserve(uuid()));assertTrue(entered.await(10,TimeUnit.SECONDS));
            var renewal=pool.submit(()->{try{store.tx(()->{jdbc.queryForObject("select set_config('application_name','native-renewal-pending-request',true)",String.class);renewLeaseSql();return null;});return "ACCEPTED";}catch(DataAccessException failure){assertTrue(failure.getMessage().contains("BINDING_LEASE_REQUEST_PENDING"));return "REJECTED";}});
            try{awaitBlockedRenewal();}finally{release.countDown();}
            var old=observation.get(10,TimeUnit.SECONDS);assertEquals("REJECTED",renewal.get(10,TimeUnit.SECONDS));
            assertEquals("1",old.owner().leaseSequence());assertEquals(1,new HistoricalGatewayBindingLeaseFixture(store).get(prepared.lease()).sequence());confirm(old);assertTrue(holds.claim(principal,old.id()).maySend());
        }finally{release.countDown();}
    }
    @Test void businessConcurrentObservationAfterRenewalUsesNewSequence() throws Exception {
        replacementRunning(true);var entered=new CountDownLatch(1);var release=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)){
            var renewal=pool.submit(()->store.tx(()->{renewLeaseSql();entered.countDown();try{assertTrue(release.await(10,TimeUnit.SECONDS));}catch(InterruptedException failure){Thread.currentThread().interrupt();throw new IllegalStateException(failure);}return null;}));
            assertTrue(entered.await(10,TimeUnit.SECONDS));var observation=pool.submit(()->businessObserve(uuid()));
            release.countDown();renewal.get(10,TimeUnit.SECONDS);var fresh=observation.get(10,TimeUnit.SECONDS);
            assertEquals("2",fresh.owner().leaseSequence());confirm(fresh);assertTrue(holds.claim(principal,fresh.id()).maySend());
        }finally{release.countDown();}
    }
    private void renewLeaseSql(){store.tx(()->{
        jdbc.update("with moment as materialized(select clock_timestamp() now) update enterprise_ai_binding_lease set renewed_at=now,expires_at=now+interval '300 seconds',sequence=sequence+1 from moment where id=?::uuid",prepared.lease());
        jdbc.update("insert into enterprise_ai_binding_lease_event(lease_id,sequence,event_type,policy_epoch,expires_at) select id,sequence,'RENEWED',policy_epoch,expires_at from enterprise_ai_binding_lease where id=?::uuid",prepared.lease());return null;
    });}
    private void awaitBlockedRenewal() throws InterruptedException {
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);boolean waiting=false;
        while(System.nanoTime()<deadline){jdbc.execute("select pg_stat_clear_snapshot()");if(jdbc.queryForObject("select count(*) from pg_stat_activity where application_name='native-renewal-pending-request' and wait_event_type='Lock'",Long.class)>0){waiting=true;break;}Thread.sleep(10);}
        assertTrue(waiting,"The concurrent SQL renewal must wait for the authenticated observation transaction");
    }
    @Test void businessSignedReplacementExpiredOriginalChallengeCannotBeRefreshedOrConsumed(){
        replacementRunning(true);var service=signedReplacement();var input=replacementIntent();String challenge=uuid();
        // A retained expired challenge is an explicit timestamp fixture; production clocks and deadlines are unchanged.
        jdbc.update("""
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_credential_replacement_challenge(id,operation_id,task_id,generation,preparation_operation_id,session_ref,execution_instance_id,actor_id,intent,body_hash,nonce,issued_at,expires_at)
            select ?::uuid,?::uuid,?::uuid,1,?::uuid,?::uuid,?::uuid,42,?::jsonb,?,?,now-interval '5 seconds',now-interval '1 second' from moment
            """,challenge,input.operationId(),input.taskId(),input.preparationOperationId(),prepared.session(),prepared.instance(),DesktopCredentialReplacementProof.canonical(input),DesktopCredentialReplacementProof.bodyHash(input),"f".repeat(64));
        var original=service.challenge(input);assertEquals(challenge,original.get("challengeId"));assertEquals(original,service.challenge(input));
        assertEquals("REPLACEMENT_CHALLENGE_EXPIRED",assertThrows(EnterpriseException.class,()->service.prepare(input,challenge,replacementSignature(original,signingKey))).code());
        assertEquals(0L,count("enterprise_ai_credential_replacement_receipt"));assertEquals(1,new HistoricalGatewayBindingLeaseFixture(store).get(prepared.lease()).sequence());
    }
    @Test void businessReplacementPreparationKeepsOriginalKeyLeaseTaskAndRequestFacts(){
        var first=replacementRunning(false);var service=replacements();String id=uuid(),delivery=uuid();
        var before=new LinkedHashMap<String,String>();
        for(String table:List.of("enterprise_ai_generation_preparation","enterprise_ai_binding_lease","enterprise_ai_binding_lease_event",
            "enterprise_ai_generation","enterprise_ai_task","enterprise_ai_task_execution_limit","enterprise_ai_task_generation_clock",
            "enterprise_ai_native_turn_activation","enterprise_ai_native_request_hold","enterprise_ai_native_delivery"))before.put(table,all(table));
        String original=jdbc.queryForObject("select row_to_json(c)::text from enterprise_ai_native_credential c where id=?::uuid",String.class,prepared.credential());
        var result=service.prepare(id,delivery,prepared.credential(),1);
        assertEquals("ISSUING",result.state());assertEquals(prepared.binding(),result.bindingId());assertEquals(prepared.lease(),result.leaseId());
        assertEquals(id,result.id());assertEquals(delivery,result.deliveryId());assertNull(result.fingerprint());assertNull(result.nativeExpiresAt());
        before.forEach((table,value)->assertEquals(value,all(table),table));
        assertEquals(original,jdbc.queryForObject("select row_to_json(c)::text from enterprise_ai_native_credential c where id=?::uuid",String.class,prepared.credential()));
        assertEquals(2L,count("enterprise_ai_native_credential"));assertEquals(1L,count("enterprise_ai_native_credential_replacement"));
        assertEquals(result,replacements().prepare(id,delivery,prepared.credential(),1));
        assertEquals(prepared.credential(),jdbc.queryForObject("select replaces_credential_id::text from enterprise_ai_native_credential_replacement where credential_id=?::uuid",String.class,id));
        assertThrows(EnterpriseException.class,()->store.tx(()->businessAuthority().currentCommit(id,uuid(),Phase.OBSERVE)));
        assertEquals("UPSTREAM_FINISHED",holds.finish(principal,first.id(),true).state());assertFalse(holds.claim(principal,first.id()).maySend());
    }
    @Test void businessReplacementReplayCannotChangeIntentOrCreateAnotherCandidate(){
        replacementRunning(true);String id=uuid(),delivery=uuid();var result=replacements().prepare(id,delivery,prepared.credential(),1);
        for(Runnable changed:List.<Runnable>of(()->replacements().prepare(id,uuid(),prepared.credential(),1),
            ()->replacements().prepare(id,delivery,prepared.credential(),2),()->replacements().prepare(id,delivery,uuid(),1),
            ()->replacements().prepare(uuid(),uuid(),prepared.credential(),1)))assertThrows(EnterpriseException.class,changed::run);
        store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='REVOKED',cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;});
        assertEquals(result,replacements().prepare(id,delivery,prepared.credential(),1));assertEquals(2L,count("enterprise_ai_native_credential"));
        assertEquals(1L,count("enterprise_ai_native_credential_replacement"));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_credential_replacement"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_credential_replacement set lease_sequence=lease_sequence+1"));
    }
    @Test void businessReplacementCannotPrepareBeforeActualTurnActivation(){
        assertThrows(EnterpriseException.class,()->replacements().prepare(uuid(),uuid(),prepared.credential(),1));
        assertEquals("PREPARED",generation());assertEquals(1L,count("enterprise_ai_native_credential"));assertEquals(0L,count("enterprise_ai_native_credential_replacement"));
    }
    @Test void businessReplacementPreparationDoesNotRenewLeaseAndRequiresItsActualSequence(){
        replacementRunning(true);var leases=new HistoricalGatewayBindingLeaseFixture(store);var old=leases.get(prepared.lease());var renewed=leases.renew(prepared.lease(),1);
        assertEquals(2,renewed.sequence());assertTrue(renewed.expiresAt().isAfter(old.expiresAt()));
        String key=jdbc.queryForObject("select row_to_json(c)::text from enterprise_ai_native_credential c where id=?::uuid",String.class,prepared.credential());
        assertThrows(EnterpriseException.class,()->replacements().prepare(uuid(),uuid(),prepared.credential(),1));
        replacements().prepare(uuid(),uuid(),prepared.credential(),2);
        assertEquals(renewed,leases.get(prepared.lease()));
        assertEquals(key,jdbc.queryForObject("select row_to_json(c)::text from enterprise_ai_native_credential c where id=?::uuid",String.class,prepared.credential()));
        assertEquals("2",jdbc.queryForObject("select lease_sequence::text from enterprise_ai_native_credential_replacement",String.class));
    }
    @ParameterizedTest @ValueSource(strings={"GRANT","SESSION","DEPARTMENT","KEY","AUTH_FAILURE","POLICY","STOP"})
    void businessReplacementPreparationRejectsCurrentAuthorityWithdrawal(String changed){
        replacementRunning(true);
        switch(changed){
            case "GRANT"->jdbc.update("delete from enterprise_ai_model_grant_item where model_id=200");
            case "SESSION"->jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
            case "DEPARTMENT"->jdbc.update("update sys_user set dept_id=101 where user_id=42");
            case "KEY"->store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='REVOKED',cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;});
            case "AUTH_FAILURE"->holds.failCredentialAuthentication(principal,jdbc.queryForObject("select native_fingerprint from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));
            case "POLICY"->jdbc.update("update enterprise_ai_control_state set policy_epoch=policy_epoch+1 where instance_id=1");
            case "STOP"->recordLifecycle(lifecycle(),lifecycleIntent("STOP",null,null));
            default->throw new AssertionError(changed);
        }
        assertThrows(EnterpriseException.class,()->replacements().prepare(uuid(),uuid(),prepared.credential(),1));
        assertEquals(1L,count("enterprise_ai_native_credential"));assertEquals(0L,count("enterprise_ai_native_credential_replacement"));
    }
    @Test void businessReplacementPreparationConcurrentIntentsHaveOneDurableCandidate() throws Exception {
        replacementRunning(true);var service=replacements();var gate=new CountDownLatch(1);var winners=new AtomicInteger();
        try(var pool=Executors.newFixedThreadPool(2)){
            var jobs=new ArrayList<Future<?>>();for(int i=0;i<2;i++)jobs.add(pool.submit(()->{gate.await();try{service.prepare(uuid(),uuid(),prepared.credential(),1);winners.incrementAndGet();}
                catch(EnterpriseException failure){assertEquals("NATIVE_CREDENTIAL_REPLACEMENT_CONFLICT",failure.code());}return null;}));
            gate.countDown();for(var job:jobs)job.get(30,TimeUnit.SECONDS);
        }
        assertEquals(1,winners.get());assertEquals(2L,count("enterprise_ai_native_credential"));assertEquals(1L,count("enterprise_ai_native_credential_replacement"));
    }
    @Test void businessReplacementLateWithdrawalRollsBackCandidateOwnershipRelationAndEvent(){
        replacementRunning(true);String old=all("enterprise_ai_native_credential"),gateways=all("enterprise_ai_native_credential_gateway"),events=all("enterprise_ai_native_credential_event");
        var service=replacements();assertThrows(EnterpriseException.class,()->store.tx(()->{
            service.prepare(uuid(),uuid(),prepared.credential(),1);jdbc.update("delete from enterprise_ai_model_grant_item where model_id=200");return null;}));
        assertEquals(old,all("enterprise_ai_native_credential"));assertEquals(gateways,all("enterprise_ai_native_credential_gateway"));assertEquals(events,all("enterprise_ai_native_credential_event"));
        assertEquals(0L,count("enterprise_ai_native_credential_replacement"));assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_model_grant_item where model_id=200",Long.class));
    }
    @Test void businessReplacementGenericIssueAndDirectSqlCannotSendPreparedCandidate(){
        replacementRunning(true);String id=uuid();replacements().prepare(id,uuid(),prepared.credential(),1);
        var nativeApi=mock(NativeV1AdminAdapter.class);var coordinator=new HistoricalGatewayCredentialFixture(store,new HistoricalGatewayBindingLeaseFixture(store),nativeApi,null,keyBindings,gatewayOwner);
        assertEquals("NATIVE_CREDENTIAL_REPLACEMENT_NOT_CONNECTED",assertThrows(EnterpriseException.class,()->coordinator.execute(id)).code());verifyNoInteractions(nativeApi);
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",id));
        assertEquals("ISSUING",coordinator.get(id).state());assertNull(jdbc.queryForObject("select send_started_at from enterprise_ai_native_credential where id=?::uuid",Timestamp.class,id));
        assertEquals("REVOKED",coordinator.revoke(id).state());assertEquals("ACTIVE",coordinator.get(prepared.credential()).state());verifyNoInteractions(nativeApi);
        assertEquals(1L,count("enterprise_ai_native_credential_replacement"));
    }
    @Test void businessReplacementSqlCannotAttachStaleSequenceOrAnAlreadyCommittedCandidate(){
        replacementRunning(true);var intents=new HistoricalGatewayCredentialIntentFixture(store,new HistoricalGatewayBindingLeaseFixture(store),keyBindings,gatewayOwner);
        String id=uuid();intents.prepare(id,uuid(),prepared.binding(),prepared.lease(),LiteLlmAdminAdapter.Protocol.RESPONSES);
        assertThrows(DataAccessException.class,()->jdbc.update("insert into enterprise_ai_native_credential_replacement(credential_id,replaces_credential_id,binding_id,lease_id,lease_sequence) values(?::uuid,?::uuid,?::uuid,?::uuid,1)",id,prepared.credential(),prepared.binding(),prepared.lease()));
        assertThrows(EnterpriseException.class,()->replacements().prepare(id,uuid(),prepared.credential(),1));
        assertThrows(DataAccessException.class,()->store.tx(()->{
            String fresh=uuid();intents.prepare(fresh,uuid(),prepared.binding(),prepared.lease(),LiteLlmAdminAdapter.Protocol.RESPONSES);
            jdbc.update("insert into enterprise_ai_native_credential_replacement(credential_id,replaces_credential_id,binding_id,lease_id,lease_sequence) values(?::uuid,?::uuid,?::uuid,?::uuid,2)",fresh,prepared.credential(),prepared.binding(),prepared.lease());return null;}));
        assertEquals(2L,count("enterprise_ai_native_credential"));assertEquals(0L,count("enterprise_ai_native_credential_replacement"));
    }
    private Hold businessObserve(String logical){
        String fingerprint=jdbc.queryForObject("select native_fingerprint from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential());
        long gen=jdbc.queryForObject("select generation from enterprise_ai_task_execution_pointer where task_id=?::uuid",Long.class,prepared.task());
        String thread=jdbc.queryForObject("select thread_id from enterprise_ai_generation where task_id=?::uuid and generation=?",String.class,prepared.task(),gen);
        return holds.observeAuthenticated(principal,fingerprint,logical,thread,gen==1?"business-turn":"business-turn-"+gen,"b".repeat(64));
    }
    private Hold goalObserve(String turn){
        String fingerprint=jdbc.queryForObject("select native_fingerprint from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential());
        String thread=jdbc.queryForObject("select thread_id from enterprise_ai_generation where task_id=?::uuid and generation=1",String.class,prepared.task());
        return holds.observeAuthenticated(principal,fingerprint,uuid(),thread,turn,"b".repeat(64));
    }
    private Hold goalSent(String turn){var h=goalObserve(turn);confirm(h);assertTrue(holds.claim(principal,h.id()).maySend());holds.finish(principal,h.id(),true);return h;}
    @Test void businessGoalSharesGenerationCredentialAndTaskVersionAcrossTwoActualTurns(){
        businessAuthority();var first=goalSent("goal-1");String activation=all("enterprise_ai_native_turn_activation");
        var second=goalSent("goal-2");assertEquals(first.owner().credentialId(),second.owner().credentialId());
        assertEquals(first.owner().generation(),second.owner().generation());assertEquals("3",second.owner().taskVersion());
        assertEquals(activation,all("enterprise_ai_native_turn_activation"));assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_generation where task_id=?::uuid",Long.class,prepared.task()));
        assertEquals(1L,count("enterprise_ai_native_credential"));assertEquals(1L,count("enterprise_ai_goal_turn_activation"));
        assertEquals("goal-1",jdbc.queryForObject("select native_turn_id from enterprise_ai_generation where task_id=?::uuid",String.class,prepared.task()));
        var terminal=recordLifecycle(lifecycle(),lifecycleIntent("NATIVE_TERMINAL","goal-2","COMPLETED"));
        assertEquals("ACCEPTED",recordClosure(closure(),closureIntent(terminal)).get("state"));assertEquals("CLOSED",generation());
        assertEquals(2,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_goal_turn_activation"));
    }
    @Test void businessGoalSentExecutionDeadlineUsesSubsequentActualTurn(){
        businessAuthority();goalSent("goal-1");var next=goalObserve("goal-2");confirm(next);assertTrue(holds.claim(principal,next.id()).maySend());
        String original=all("enterprise_ai_native_request_hold"),activation=all("enterprise_ai_goal_turn_activation"),limits=all("enterprise_ai_task_execution_pointer");
        var deadline=holds.executionDeadline(principal,next.id());assertFalse(deadline.maySend());assertEquals(next.id(),deadline.holdId());assertTrue(deadline.expiresAt().isAfter(Instant.now()));
        assertEquals(original,all("enterprise_ai_native_request_hold"));assertEquals(activation,all("enterprise_ai_goal_turn_activation"));assertEquals(limits,all("enterprise_ai_task_execution_pointer"));
        assertFalse(holds.claim(principal,next.id()).maySend());
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
        assertThrows(EnterpriseException.class,()->holds.executionDeadline(principal,next.id()));
        assertEquals("UPSTREAM_FINISHED",holds.finish(principal,next.id(),true).state());
    }
    @Test void businessGoalRechecksCurrentPermissionBeforeTheNextTurn(){
        businessAuthority();goalSent("goal-1");var second=goalObserve("goal-2");
        jdbc.update("delete from enterprise_ai_model_grant_item where model_id=200");
        assertThrows(EnterpriseException.class,()->confirm(second));assertEquals(0L,count("enterprise_ai_goal_turn_activation"));
        assertEquals(1L,count("enterprise_ai_native_credential"));assertEquals("RUNNING",generation());
    }
    @Test void businessGoalDoesNotCloseAnEarlierUnknownRequest(){
        businessAuthority();var first=goalObserve("goal-1");confirm(first);assertTrue(holds.claim(principal,first.id()).maySend());
        var second=goalObserve("goal-2");assertThrows(RuntimeException.class,()->confirm(second));
        assertEquals(0L,count("enterprise_ai_goal_turn_activation"));assertEquals(1L,count("enterprise_ai_native_credential"));
        assertEquals("SEND_CLAIMED",holds.get(principal,first.id()).state());
    }
    @Test void businessOrdinaryCannotAdmitAnotherTurnIntoTheSameGeneration(){
        businessAuthority();goalSent("ordinary-1");var second=goalObserve("ordinary-2");
        assertThrows(EnterpriseException.class,()->confirm(second));assertEquals(0L,count("enterprise_ai_goal_turn_activation"));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_generation where task_id=?::uuid",Long.class,prepared.task()));
    }
    /** The external Key coordinator is a mock; signed public authorization, PG source and scoped recheck are real. */
    @Test void businessSignedCredentialIssueAcceptsOriginalScopeWithoutIndependentProof(){
        var coordinator=mock(HistoricalGatewayCredentialFixture.class);var service=businessCredentialService(coordinator);var input=businessCredentialIntent();
        var challenge=service.challenge(input);var result=service.issue(input,challenge.get("challengeId").toString(),credentialSignature(challenge,signingKey));
        assertEquals("ACCEPTED",result.get("state"));assertEquals(false,result.get("executionAuthorized"));assertFalse(result.containsKey("key"));verify(coordinator).execute(prepared.credential());
        assertEquals("CREDENTIAL_SIGNATURE_REPLAYED",assertThrows(EnterpriseException.class,()->service.issue(input,challenge.get("challengeId").toString(),credentialSignature(challenge,signingKey))).code());
    }
    @Test void businessSignedCredentialIssueRejectsInvalidMainSignature() throws Exception {
        var coordinator=mock(HistoricalGatewayCredentialFixture.class);var service=businessCredentialService(coordinator);var input=businessCredentialIntent();var challenge=service.challenge(input);
        assertEquals("INSTANCE_PROOF_INVALID",assertThrows(EnterpriseException.class,()->service.issue(input,challenge.get("challengeId").toString(),credentialSignature(challenge,KeyPairGenerator.getInstance("Ed25519").generateKeyPair()))).code());
        verifyNoInteractions(coordinator);assertEquals(0L,count("enterprise_ai_credential_control_receipt"));
    }
    private DesktopCredentialProof.Intent businessCredentialIntent(){return new DesktopCredentialProof.Intent(1,uuid(),prepared.task(),"2",prepared.instance(),jdbc.queryForObject("select operation_id::text from enterprise_ai_generation_preparation where task_id=?::uuid",String.class,prepared.task()),"ISSUE");}
    private HistoricalDesktopCredentialServiceFixture businessCredentialService(HistoricalGatewayCredentialFixture coordinator){
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
        var callback=new AtomicReference<Runnable>();when(coordinator.withCurrentAuthority(any())).thenAnswer(call->{callback.set(call.getArgument(0));return coordinator;});
        when(coordinator.execute(any())).thenAnswer(call->{store.tx(()->{callback.get().run();return null;});return null;});
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("nativeRuntime",(HistoricalNativeCredentialRuntimeFixture)()->coordinator);
        return new HistoricalDesktopCredentialServiceFixture(store,main,new ExecutionInstanceService(store,main),new ExecutionAdmissionPolicy("TRUSTED_MAIN_V1"),catalog,beans.getBeanProvider(NativeCredentialRuntime.class));
    }
    private static String credentialSignature(Map<String,Object> c,KeyPair key){try{var signature=Signature.getInstance("Ed25519");signature.initSign(key.getPrivate());signature.update(DesktopCredentialProof.payload(c.get("action").toString(),c.get("taskId").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString()));return Base64.getEncoder().encodeToString(signature.sign());}catch(GeneralSecurityException failure){throw new AssertionError(failure);}}
    @Test void businessAdmissionConfirmsRealTurnAndClaimsOnlyOnceWithoutIndependentEvidence(){
        var p=jdbc.queryForMap("select * from enterprise_ai_generation_preparation where task_id=?::uuid",prepared.task());
        assertEquals("TRUSTED_MAIN_V1",p.get("admission_profile"));assertNull(p.get("runtime_reference"));assertNull(p.get("runtime_qualified_at"));assertNotNull(p.get("business_checked_at"));
        Hold held=observe("business-turn");confirm(held);assertEquals("RUNNING",jdbc.queryForObject("select state from enterprise_ai_generation where task_id=?::uuid",String.class,prepared.task()));
        assertTrue(holds.claim(principal,held.id()).maySend());
        assertFalse(holds.claim(principal,held.id()).maySend());
    }
    @Test void businessAdmissionStillRequiresValidMainSignature() throws Exception {
        Hold held=observe("business-turn");assertThrows(EnterpriseException.class,()->holds.confirm(principal,held.id(),sign(held,KeyPairGenerator.getInstance("Ed25519").generateKeyPair())));notActivated(held);
    }
    @Test void businessAdmissionRejectsRevokedSession(){
        Hold held=observe("business-turn");jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
        assertThrows(EnterpriseException.class,()->confirm(held));notActivated(held);
    }
    @Test void businessAdmissionRejectsGrantWithdrawalAtConfirmation(){
        Hold held=observe("business-turn");jdbc.update("delete from enterprise_ai_model_grant_item where model_id=200");
        assertThrows(EnterpriseException.class,()->confirm(held));notActivated(held);
    }
    @Test void businessAdmissionRejectsNativeKeyWithdrawalBeforeClaim(){
        Hold held=observe("business-turn");confirm(held);store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='REVOKED',cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;});
        assertThrows(EnterpriseException.class,()->holds.claim(principal,held.id()));
        assertEquals("CONFIRMED",holds.get(principal,held.id()).state());
    }
    @Test void businessAdmissionAuthenticationFailureTerminatesOriginalCall(){
        Hold held=observe("business-turn");holds.failCredentialAuthentication(principal,held.owner().nativeKeyFingerprint());
        assertThrows(EnterpriseException.class,()->confirm(held));
        assertEquals("REJECTED",holds.get(principal,held.id()).state());assertFalse(holds.claim(principal,held.id()).maySend());
        assertEquals(1L,count("enterprise_ai_native_credential_authentication_failure"));assertThrows(EnterpriseException.class,()->observe("business-turn"));
    }
    @Test void originalGatewayIsFrozenBeforeTheSingleNativeIssue() {
        var row=jdbc.queryForMap("select o.*,o.created_at<=c.send_started_at as before_send from enterprise_ai_native_credential_gateway o join enterprise_ai_native_credential c on c.id=o.credential_id where c.id=?::uuid",prepared.credential());
        assertEquals("hold-fixture",row.get("service_id"));assertEquals("gateway-fixture",row.get("gateway_id"));
        assertEquals("https://native.fixture.invalid",row.get("admin_origin"));assertEquals("e".repeat(64),row.get("admin_certificate_fingerprint"));assertEquals(true,row.get("before_send"));
        store.tx(()->{gatewayOwner.requireRuntimeCommit(prepared.credential());return null;});
        assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_attempt\')",String.class));
    }
    @Test void frozenGatewayCannotBeReparentedOrDeleted() {
        String before=all("enterprise_ai_native_credential_gateway");
        for(String statement:List.of("update enterprise_ai_native_credential_gateway set admin_origin='https://other.invalid'","update enterprise_ai_native_credential_gateway set admin_certificate_fingerprint=repeat('a',64)","delete from enterprise_ai_native_credential_gateway"))
            assertThrows(org.springframework.dao.DataAccessException.class,()->store.tx(()->{jdbc.update(statement);return null;}));
        assertEquals(before,all("enterprise_ai_native_credential_gateway"));
    }
    @Test void changingConfiguredRuntimeNeverChangesTheOriginalOwnerOrAuthorizesNewUse() {
        String before=all("enterprise_ai_native_credential_gateway");
        for(var changed:List.of(new GatewayCredentialOwnership(store,"hold-fixture","https://other.invalid","e".repeat(64)),new GatewayCredentialOwnership(store,"hold-fixture","https://native.fixture.invalid","a".repeat(64)),new GatewayCredentialOwnership(store,"missing","https://native.fixture.invalid","e".repeat(64))))
            assertEquals("NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE",assertThrows(EnterpriseException.class,()->store.tx(()->{changed.requireRuntimeCommit(prepared.credential());return null;})).code());
        assertEquals(before,all("enterprise_ai_native_credential_gateway"));
    }
    @Test void missingPrivateGatewayConfigurationCannotCreateAnIntent() {
        long before=count("enterprise_ai_native_credential");
        var leases=new HistoricalGatewayBindingLeaseFixture(store);
        for(var ownership:List.of(new GatewayCredentialOwnership(store,"","https://native.fixture.invalid","e".repeat(64)),new GatewayCredentialOwnership(store,"missing","https://native.fixture.invalid","e".repeat(64)),new GatewayCredentialOwnership(store,"hold-fixture","http://native.fixture.invalid","e".repeat(64)))) {
            var intents=new HistoricalGatewayCredentialIntentFixture(store,leases,keyBindings,ownership);
            assertEquals("NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE",assertThrows(EnterpriseException.class,()->intents.prepare(uuid(),uuid(),prepared.binding(),prepared.lease(),LiteLlmAdminAdapter.Protocol.RESPONSES)).code());
        }
        assertThrows(NullPointerException.class,()->new HistoricalGatewayCredentialIntentFixture(store,leases,keyBindings,null));
        assertEquals(before,count("enterprise_ai_native_credential"));assertEquals(1L,count("enterprise_ai_native_credential_gateway"));
    }
    @Test void ownershipAndCredentialIntentRollBackTogether() {
        String before=all("enterprise_ai_native_credential");
        assertThrows(IllegalStateException.class,()->store.tx(()->{
            new HistoricalGatewayCredentialIntentFixture(store,new HistoricalGatewayBindingLeaseFixture(store),keyBindings,gatewayOwner).prepare(uuid(),uuid(),prepared.binding(),prepared.lease(),LiteLlmAdminAdapter.Protocol.RESPONSES);
            throw new IllegalStateException("fixture late failure");
        }));
        assertEquals(before,all("enterprise_ai_native_credential"));assertEquals(1L,count("enterprise_ai_native_credential_gateway"));
    }
    @Test void anotherAuthenticatedGatewayCannotAdoptTheOriginalNativeFingerprint() throws Exception {
        String otherPin=GatewayServiceIdentity.fingerprint(tls.certificate("outsider"));
        store.tx(()->{identities.register(new GatewayServiceIdentity.Registration("other-fixture","other-gateway",otherPin));return null;});
        var other=identities.authenticate(tls.certificate("outsider"));Owner owner=owner();owners.put(owner.logicalRequestId(),owner);
        assertEquals("NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE",assertThrows(EnterpriseException.class,()->holds.observeAuthenticated(other,owner.nativeKeyFingerprint(),owner.logicalRequestId(),owner.nativeThreadId(),"turn-fixture","b".repeat(64))).code());
        assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals(0L,count("enterprise_ai_native_authentication_failure"));assertEquals("PREPARED",generation());
    }
    @Test void gatewayRevocationClosesNewUseButKeepsOriginalCleanupOwnership() {
        store.tx(()->{identities.revoke("hold-fixture");return null;});
        assertEquals("NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE",assertThrows(EnterpriseException.class,()->store.tx(()->{gatewayOwner.requireRuntimeCommit(prepared.credential());return null;})).code());
        store.tx(()->{gatewayOwner.requireCleanupRuntimeCommit(prepared.credential());return null;});
        assertEquals(1L,count("enterprise_ai_native_credential_gateway"));
    }
    @Test void sqlCannotCreateANativeHoldForAnotherGateway() throws Exception {
        Hold original=observe("turn-fixture");
        String otherPin=GatewayServiceIdentity.fingerprint(tls.certificate("outsider"));
        store.tx(()->{identities.register(new GatewayServiceIdentity.Registration("other-fixture","other-gateway",otherPin));return null;});
        var other=identities.authenticate(tls.certificate("outsider"));
        assertEquals(404,assertThrows(EnterpriseException.class,()->holds.get(other,original.id())).status());
        assertEquals(original,holds.get(principal,original.id()));
        var failed=assertThrows(org.springframework.dao.DataAccessException.class,()->store.tx(()->{
            jdbc.update("insert into enterprise_ai_native_request_hold(id,service_id,gateway_id,credential_id,logical_request_id,binding_id,lease_id,task_id,generation,native_thread_id,native_turn_id,request_digest,owner,owner_hash,nonce,issued_at,expires_at) select gen_random_uuid(),'other-fixture','other-gateway',credential_id,gen_random_uuid(),binding_id,lease_id,task_id,generation,native_thread_id,native_turn_id,request_digest,owner,owner_hash,replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-',''),clock_timestamp(),clock_timestamp()+interval '8 seconds' from enterprise_ai_native_request_hold where id=?::uuid",original.id());return null;
        }));
        assertTrue(failed.getMostSpecificCause().getMessage().contains("NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE"));assertEquals(1L,count("enterprise_ai_native_request_hold"));
    }

    @Test void anUnownedUnsentNativeIntentCannotBeIssuedOrRetrofittedAfterCommit() {
        String orphan=uuid();
        store.tx(()->{
            jdbc.update("insert into enterprise_ai_native_credential(id,delivery_id,binding_id,lease_id,task_id,generation,session_ref,execution_instance_id,route,protocol,key_alias,contract_version,native_user_id,native_model_id,native_model_revision,native_price_revision,native_binding) select ?::uuid,gen_random_uuid(),binding_id,lease_id,task_id,generation,session_ref,execution_instance_id,route,protocol,?,contract_version,native_user_id,native_model_id,native_model_revision,native_price_revision,native_binding from enterprise_ai_native_credential where id=?::uuid",orphan,"dw-credential-"+orphan,prepared.credential());
            jdbc.update("insert into enterprise_ai_native_credential_event(credential_id,version,state,cleanup_state) select id,version,state,cleanup_state from enterprise_ai_native_credential where id=?::uuid",orphan);return null;
        });
        var failed=assertThrows(org.springframework.dao.DataAccessException.class,()->store.tx(()->{
            jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",orphan);return null;
        }));
        assertTrue(failed.getMostSpecificCause().getMessage().contains("NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE"));
        var retrofit=assertThrows(org.springframework.dao.DataAccessException.class,()->store.tx(()->{gatewayOwner.freezeCommit(orphan);return null;}));
        assertTrue(retrofit.getMostSpecificCause().getMessage().contains("NATIVE_CREDENTIAL_GATEWAY_ORIGIN_INVALID"));
        assertEquals("ISSUING",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,orphan));assertEquals(1L,count("enterprise_ai_native_credential_gateway"));
    }

    @Test void firstCredentialFailureNeedsNoHoldTurnOrRuntimeAuthorityAndReplaysOriginalDenial() {
        var denialOnly=new HistoricalGatewayRequestHoldFixture(store,JSON,identities);String generationBefore=all("enterprise_ai_generation");
        var failed=denialOnly.failCredentialAuthentication(principal,owner().nativeKeyFingerprint());
        assertEquals(prepared.task(),failed.taskId());assertEquals("1",failed.generation());
        assertEquals(failed,new HistoricalGatewayRequestHoldFixture(store,JSON,identities).failCredentialAuthentication(principal,owner().nativeKeyFingerprint()));
        assertEquals(1L,count("enterprise_ai_native_credential_authentication_failure"));assertEquals(0L,count("enterprise_ai_native_authentication_failure"));assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals(0L,count("enterprise_ai_native_turn_activation"));assertEquals(generationBefore,all("enterprise_ai_generation"));
        Owner next=owner();assertEquals("NATIVE_AUTHENTICATION_TERMINATED",assertThrows(EnterpriseException.class,()->denialOnly.observeAuthenticated(principal,next.nativeKeyFingerprint(),next.logicalRequestId(),next.nativeThreadId(),"new-turn","b".repeat(64))).code());
        assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_attempt\')",String.class));assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_request\')",String.class));
    }
    @Test void credentialFailureRejectsUnknownMalformedOtherGatewayAndRevokedCaller() throws Exception {
        String otherPin=GatewayServiceIdentity.fingerprint(tls.certificate("outsider"));
        store.tx(()->{identities.register(new GatewayServiceIdentity.Registration("other-fixture","other-gateway",otherPin));return null;});var other=identities.authenticate(tls.certificate("outsider"));
        for(String value:List.of("sk-forged",prepared.credential(),"F".repeat(64)))assertThrows(EnterpriseException.class,()->holds.failCredentialAuthentication(principal,value));
        assertEquals("REQUEST_HOLD_NATIVE_KEY_UNAVAILABLE",assertThrows(EnterpriseException.class,()->holds.failCredentialAuthentication(principal,"f".repeat(64))).code());
        assertEquals("NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE",assertThrows(EnterpriseException.class,()->holds.failCredentialAuthentication(other,owner().nativeKeyFingerprint())).code());
        store.tx(()->{identities.revoke("hold-fixture");return null;});
        assertEquals("SERVICE_IDENTITY_UNTRUSTED",assertThrows(EnterpriseException.class,()->holds.failCredentialAuthentication(principal,owner().nativeKeyFingerprint())).code());
        assertEquals(0L,count("enterprise_ai_native_credential_authentication_failure"));assertEquals("PREPARED",generation());
    }
    @Test void retainedRevokedKeyCanCloseItsOriginalGenerationWithoutCurrentBusinessOrRuntimeQualification() {
        String fingerprint=owner().nativeKeyFingerprint();
        store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='REVOKED',cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;});
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
        assertEquals(prepared.task(),new HistoricalGatewayRequestHoldFixture(store,JSON,identities).failCredentialAuthentication(principal,fingerprint).taskId());
        assertEquals("PREPARED",generation());assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals(1L,count("enterprise_ai_native_credential_authentication_failure"));
    }
    @ParameterizedTest @ValueSource(booleans={false,true})
    void credentialDenialRejectsAllPendingRequestsAndRetainsAlreadyClaimedSend(boolean confirmPending) {
        Hold sent=observe("turn-fixture");confirm(sent);assertTrue(holds.claim(principal,sent.id()).maySend());
        // Respect the fixture's two unresolved-call limit while covering both pending states.
        Hold pending=observe("turn-fixture");if(confirmPending)confirm(pending);
        holds.failCredentialAuthentication(principal,owner().nativeKeyFingerprint());
        assertEquals("UNKNOWN",holds.get(principal,sent.id()).state());assertEquals("REJECTED",holds.get(principal,pending.id()).state());
        assertFalse(holds.claim(principal,sent.id()).maySend());assertFalse(holds.claim(principal,pending.id()).maySend());assertThrows(EnterpriseException.class,()->confirm(pending));
        assertEquals("UPSTREAM_FINISHED",holds.finish(principal,sent.id(),true).state());assertFalse(holds.claim(principal,sent.id()).maySend());
        assertEquals("NATIVE_AUTHENTICATION_TERMINATED",assertThrows(EnterpriseException.class,()->observe("turn-fixture")).code());assertEquals("RUNNING",generation());assertEquals(1L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void lateHoldFailureRollsBackCredentialDenialAndAllTransitions() {
        Hold pending=observe("turn-fixture");String before=all("enterprise_ai_native_request_hold");
        jdbc.execute("create function credential_denial_fixture_failure() returns trigger language plpgsql as $$begin if new.state='REJECTED' then raise exception 'fixture late denial failure';end if;return new;end$$");
        jdbc.execute("create trigger credential_denial_fixture_failure before update on enterprise_ai_native_request_hold for each row execute function credential_denial_fixture_failure()");
        assertThrows(org.springframework.dao.DataAccessException.class,()->holds.failCredentialAuthentication(principal,owner().nativeKeyFingerprint()));
        assertEquals(0L,count("enterprise_ai_native_credential_authentication_failure"));assertEquals(before,all("enterprise_ai_native_request_hold"));assertEquals("HELD",holds.get(principal,pending.id()).state());
    }
    @Test void databaseRetainsCredentialFailureOriginAndRejectsLaterDispatch() throws Exception {
        Hold pending=observe("turn-fixture");String otherPin=GatewayServiceIdentity.fingerprint(tls.certificate("outsider"));
        store.tx(()->{identities.register(new GatewayServiceIdentity.Registration("other-fixture","other-gateway",otherPin));return null;});
        var invalid=assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("insert into enterprise_ai_native_credential_authentication_failure(task_id,generation,credential_id,service_id,gateway_id) select task_id,generation,id,'other-fixture','other-gateway' from enterprise_ai_native_credential where id=?::uuid",prepared.credential()));
        assertTrue(invalid.getMostSpecificCause().getMessage().contains("NATIVE_CREDENTIAL_AUTHENTICATION_FAILURE_ORIGIN_INVALID"));
        holds.failCredentialAuthentication(principal,owner().nativeKeyFingerprint());String before=all("enterprise_ai_native_credential_authentication_failure");
        for(String sql:List.of("delete from enterprise_ai_native_credential_authentication_failure","update enterprise_ai_native_credential_authentication_failure set detected_at=clock_timestamp()"))assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update(sql));
        var bypass=assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_request_hold set state='CONFIRMED',version=version+1 where id=?::uuid",pending.id()));
        assertTrue(bypass.getMostSpecificCause().getMessage().contains("NATIVE_AUTHENTICATION_TERMINATED"));assertEquals(before,all("enterprise_ai_native_credential_authentication_failure"));
    }
    @Test void concurrentCredentialDenialAndSendClaimCannotReopenAfterDenialCommit() throws Exception {
        Hold pending=observe("turn-fixture");confirm(pending);var barrier=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)){
            var send=pool.submit(()->{barrier.await();return holds.claim(principal,pending.id()).maySend();});
            var fail=pool.submit(()->{barrier.await();return holds.failCredentialAuthentication(principal,owner().nativeKeyFingerprint());});barrier.countDown();
            boolean alreadyClaimed=send.get(15,TimeUnit.SECONDS);fail.get(15,TimeUnit.SECONDS);assertEquals(alreadyClaimed?"UNKNOWN":"REJECTED",holds.get(principal,pending.id()).state());
        }
        assertFalse(holds.claim(principal,pending.id()).maySend());assertEquals("NATIVE_AUTHENTICATION_TERMINATED",assertThrows(EnterpriseException.class,()->observe("turn-fixture")).code());assertEquals(1L,count("enterprise_ai_native_credential_authentication_failure"));
    }
    @Test void signatureAtomicallyActivatesRealTurnAndPreservesOriginalPreparedFacts(){
        String preparation=all("enterprise_ai_generation_preparation"),preparedReceipt=all("enterprise_ai_generation_control_receipt"),credentials=all("enterprise_ai_native_credential"),delivery=all("enterprise_ai_native_delivery"),clock=all("enterprise_ai_task_generation_clock");
        Hold held=observe("turn-fixture");assertEquals("PREPARED",generation());assertFalse(holds.claim(principal,held.id()).maySend());
        assertEquals("CONFIRMED",confirm(held).state());assertEquals("RUNNING",generation());assertEquals("turn-fixture",jdbc.queryForObject("select native_turn_id from enterprise_ai_generation where task_id=?::uuid",String.class,prepared.task()));
        assertEquals("RUNNING",jdbc.queryForObject("select state from enterprise_ai_task where id=?::uuid",String.class,prepared.task()));assertEquals(3L,jdbc.queryForObject("select version from enterprise_ai_task where id=?::uuid",Long.class,prepared.task()));
        assertEquals("ACTIVE",jdbc.queryForObject("select state from enterprise_ai_binding where id=?::uuid",String.class,prepared.binding()));assertEquals(held.id(),receipt.get().holdId());assertEquals(1L,count("enterprise_ai_native_turn_activation"));
        assertEquals(preparation,all("enterprise_ai_generation_preparation"));assertEquals(preparedReceipt,all("enterprise_ai_generation_control_receipt"));assertEquals(credentials,all("enterprise_ai_native_credential"));assertEquals(delivery,all("enterprise_ai_native_delivery"));assertEquals(clock,all("enterprise_ai_task_generation_clock"));
        assertTrue(holds.claim(principal,held.id()).maySend());assertFalse(holds.claim(principal,held.id()).maySend());assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_attempt\')",String.class));assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_request\')",String.class));
    }
    @Test void unclaimedKeyAndRawGenerationWriteCannotActivate(){
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_generation set state='RUNNING',native_turn_id='raw-turn' where task_id=?::uuid",prepared.task()));
        Hold held=observe("turn-fixture");store.tx(()->{jdbc.update("update enterprise_ai_native_delivery set state='INVALIDATED',version=version+1 where id=?::uuid",prepared.delivery());deliveryEvent();return null;});
        assertThrows(EnterpriseException.class,()->confirm(held));notActivated(held);
    }
    @Test void wrongSignatureCannotConsumeHoldOrCreateReceipt() throws Exception {
        Hold held=observe("turn-fixture");assertThrows(EnterpriseException.class,()->holds.confirm(principal,held.id(),sign(held,KeyPairGenerator.getInstance("Ed25519").generateKeyPair())));notActivated(held);
    }
    @Test void currentCatalogGrantWithdrawalDeniesConfirmationEvenWithoutEpochChange(){
        Hold held=observe("turn-fixture");jdbc.update("delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE'");assertThrows(EnterpriseException.class,()->confirm(held));notActivated(held);
    }
    @Test void currentCatalogIsCheckedAgainAtCommitAfterActivationCallback(){
        Hold held=observe("turn-fixture");afterActivation=()->jdbc.update("delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE'");assertThrows(EnterpriseException.class,()->confirm(held));notActivated(held);
        assertEquals(1L,count("enterprise_ai_model_grant_item"));
    }
    @Test void revokedDesktopSessionDeniesSignatureAndRetainsOriginalHold(){
        Hold held=observe("turn-fixture");jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());assertThrows(EnterpriseException.class,()->confirm(held));notActivated(held);
    }
    @Test void sameTurnToolContinuationReusesActivationButNeedsItsOwnSignatureAndSingleClaim(){
        Hold first=observe("turn-fixture");confirm(first);assertTrue(holds.claim(principal,first.id()).maySend());String original=all("enterprise_ai_native_turn_activation");
        Hold next=observe("turn-fixture");assertNotEquals(first.id(),next.id());assertFalse(holds.claim(principal,next.id()).maySend());confirm(next);assertEquals(original,all("enterprise_ai_native_turn_activation"));assertTrue(holds.claim(principal,next.id()).maySend());assertFalse(holds.claim(principal,next.id()).maySend());
        assertEquals(3L,jdbc.queryForObject("select version from enterprise_ai_task where id=?::uuid",Long.class,prepared.task()));
    }
    @Test void differentTurnCannotRebindActivatedGeneration(){
        Hold first=observe("turn-fixture");confirm(first);Hold another=observe("different-turn");assertThrows(EnterpriseException.class,()->confirm(another));assertEquals("HELD",holds.get(principal,another.id()).state());assertEquals(1L,count("enterprise_ai_native_turn_activation"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_generation set native_turn_id='different-turn' where task_id=?::uuid",prepared.task()));
    }
    @Test void withdrawalAfterConfirmationDeniesSendWithoutInventingAnotherKey(){
        Hold held=observe("turn-fixture");confirm(held);jdbc.update("delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE'");assertThrows(EnterpriseException.class,()->holds.claim(principal,held.id()));assertEquals("CONFIRMED",holds.get(principal,held.id()).state());assertEquals(1L,count("enterprise_ai_native_credential"));
    }
    @Test void originalActivationCannotBeDeletedOrReopenedAfterStopping(){
        confirm(observe("turn-fixture"));assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_turn_activation"));assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_turn_activation set native_turn_id='changed'"));
        jdbc.update("update enterprise_ai_generation set state='STOPPING' where task_id=?::uuid",prepared.task());assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_generation set state='RUNNING' where task_id=?::uuid",prepared.task()));
        jdbc.update("update enterprise_ai_generation set state='CLOSED' where task_id=?::uuid",prepared.task());assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_generation set state='STOPPING' where task_id=?::uuid",prepared.task()));
    }
    @Test void concurrentConfirmationHasOneReceiptAndOneVersionIncrement() throws Exception {
        Hold held=observe("turn-fixture");var barrier=new CountDownLatch(1);try(var pool=Executors.newFixedThreadPool(2)){
            var a=pool.submit(()->winner(held,barrier));var b=pool.submit(()->winner(held,barrier));barrier.countDown();assertEquals(1,(a.get(15,TimeUnit.SECONDS)?1:0)+(b.get(15,TimeUnit.SECONDS)?1:0));
        }assertEquals(1L,count("enterprise_ai_native_turn_activation"));assertEquals(3L,jdbc.queryForObject("select version from enterprise_ai_task where id=?::uuid",Long.class,prepared.task()));
    }
    @Test void desktopDirectoryReusesCurrentProjectionAndFailsClosedOnStaleVersionsOrQualification(){
        var policy=spy(new ModelGrantPolicy(store,JSON,List.of(binding->List.of())));
        var repository=new NativeModelPermissionRepository(store,JSON);var permissions=new NativeModelPermissionService(store,policy,repository);
        var projected=new DesktopModelCatalogService(store,sessions,policy,JSON);
        var origin=store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()));
        assertEquals("NATIVE_PERMISSION_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->store.tx(()->projected.currentProjectionCommit(origin))).code());
        permissions.recalculate();var original=store.tx(()->catalog.currentCommit(origin));
        clearInvocations(policy);doThrow(new AssertionError("Directory must not rebuild D01")).when(policy).snapshot();
        var current=store.tx(()->projected.currentProjectionCommit(origin));
        var sessionDirectory=store.tx(()->projected.currentSessionCommit(origin));
        assertEquals(2,sessionDirectory.schemaVersion());assertTrue(sessionDirectory.models().isEmpty());assertNull(sessionDirectory.defaultModelId());
        assertTrue(sessionDirectory.reasonCodes().contains("NATIVE_CURRENT_CONFIGURATION_REQUIRED"));
        assertEquals(original.models(),current.models());assertEquals(original.reasonCodes(),current.reasonCodes());
        assertEquals(original.policyEpoch(),current.policyEpoch());assertEquals(original.organizationVersion(),current.organizationVersion());
        verify(policy,never()).snapshot();
        var unqualified=new DesktopModelCatalogService(store,sessions,new ModelGrantPolicy(store,JSON,List.of()),JSON);
        assertEquals("NATIVE_PERMISSION_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->store.tx(()->unqualified.currentProjectionCommit(origin))).code());
        store.tx(()->{store.lockInstance();new AiControlService(jdbc).change("GRANT_CHANGED","USER",42,2,true,false);return null;});
        assertEquals("NATIVE_PERMISSION_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->store.tx(()->projected.currentProjectionCommit(origin))).code());
        assertEquals(0L,count("enterprise_ai_native_turn_activation"));assertEquals("PREPARED",generation());
    }
    @Test void nativeCatalogUsesOriginalProviderAssociationAndRequiresIndependentQualification(){
        assertEquals(1,store.tx(()->catalog.currentCommit(sessions.requireDesktopOriginCommit(42,1,prepared.session()))).models().size());
        var noEvidence=new DesktopModelCatalogService(store,sessions,new ModelGrantPolicy(store,JSON,List.of()),JSON);
        assertTrue(store.tx(()->noEvidence.currentCommit(sessions.requireDesktopOriginCommit(42,1,prepared.session()))).models().isEmpty());
        // Native preparation does not fabricate a provider package credential or legacy price fields.
        assertEquals(0,jdbc.queryForObject("select count(*) from information_schema.columns where table_name='enterprise_ai_model_revision' and column_name='credential_version'",Integer.class));
        assertEquals("LITELLM_NATIVE",jdbc.queryForObject("select cost_source from enterprise_ai_price_revision where model_id=200 and revision=2",String.class));
    }
    /** Network login is an explicit fixture here; PG session/proof/owner, signature and activation are real. */
    private HistoricalDesktopRequestHoldServiceFixture desktop(HistoricalGatewayRequestHoldFixture storage){
        var current=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(current).requireDesktop();doReturn(prepared.session()).when(current).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(current).requireDesktopOrigin(42,1,prepared.session());
        return new HistoricalDesktopRequestHoldServiceFixture(store,current,new ExecutionInstanceService(store,current),storage);
    }
    @Test void desktopConfirmationUsesLiveOwnerAndSignatureWithoutGatewayImpersonation(){
        // Construct Main dependencies before starting the bounded hold window.
        var main=desktop(holds);Hold held=observe("turn-fixture");assertEquals(held.id(),main.get(held.id()).get("id"));
        var confirmed=main.confirm(held.id(),sign(held,signingKey));assertEquals("CONFIRMED",confirmed.get("state"));assertFalse(confirmed.containsKey("maySend"));
        assertEquals("RUNNING",generation());assertNull(confirmed.get("sendClaimedAt"));assertEquals(1L,count("enterprise_ai_native_turn_activation"));
        assertTrue(holds.claim(principal,held.id()).maySend());assertFalse(holds.claim(principal,held.id()).maySend());
        assertEquals("SEND_CLAIMED",main.get(held.id()).get("state"));
        assertEquals("REQUEST_HOLD_CONFIRMATION_REPLAYED",assertThrows(EnterpriseException.class,()->main.confirm(held.id(),sign(held,signingKey))).code());
    }
    @Test void desktopCannotCreateMissingRuntimeOrLogicalAuthorityFromAValidSignature(){
        Hold held=observe("turn-fixture");var main=desktop(new HistoricalGatewayRequestHoldFixture(store,JSON,identities));
        assertEquals(held.id(),main.get(held.id()).get("id"));assertEquals("REQUEST_HOLD_AUTHORITY_UNAVAILABLE",assertThrows(EnterpriseException.class,()->main.confirm(held.id(),sign(held,signingKey))).code());notActivated(held);
    }
    @Test void revokedGatewayDeniesDesktopConfirmationButOriginalMetadataRemainsReadable(){
        Hold held=observe("turn-fixture");var main=desktop(holds);store.tx(()->{identities.revoke("hold-fixture");return null;});
        assertEquals("SERVICE_IDENTITY_UNTRUSTED",assertThrows(EnterpriseException.class,()->main.confirm(held.id(),sign(held,signingKey))).code());
        assertEquals("SERVICE_IDENTITY_UNTRUSTED",assertThrows(EnterpriseException.class,()->holds.get(principal,held.id())).code());
        assertEquals("HELD",main.get(held.id()).get("state"));assertEquals("PREPARED",generation());assertEquals(0L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void desktopCannotReadForeignOwnersOrConfirmUnderAReplacementSession(){
        Hold held=observe("turn-fixture");var origin=store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()));
        var other=new EnterpriseSessions.DesktopOrigin(origin.reference(),origin.enterpriseId(),2,origin.authVersion(),origin.purpose(),origin.expiresAt());
        assertEquals(404,assertThrows(EnterpriseException.class,()->store.tx(()->holds.desktopGetCommit(held.id(),other))).status());
        var fresh=new EnterpriseSessions.DesktopOrigin(uuid(),origin.enterpriseId(),42,origin.authVersion(),origin.purpose(),origin.expiresAt());
        assertEquals(held,store.tx(()->holds.desktopGetCommit(held.id(),fresh)));
        assertEquals("REQUEST_HOLD_SCOPE_CONFLICT",assertThrows(EnterpriseException.class,()->store.tx(()->holds.desktopConfirmCommit(held.id(),sign(held,signingKey),fresh))).code());notActivated(held);
    }
    @Test void wrongMainSignatureAndRevokedPgSessionCannotChangeTheOriginalHold() throws Exception {
        Hold held=observe("turn-fixture");var main=desktop(holds);String wrong=sign(held,KeyPairGenerator.getInstance("Ed25519").generateKeyPair());
        assertEquals("INSTANCE_PROOF_INVALID",assertThrows(EnterpriseException.class,()->main.confirm(held.id(),wrong)).code());notActivated(held);
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
        assertThrows(EnterpriseException.class,()->main.get(held.id()));assertThrows(EnterpriseException.class,()->main.confirm(held.id(),sign(held,signingKey)));notActivated(held);
    }
    @Test void authenticatedKeyHashSelectsOriginalNativeCredentialAndCannotSendBeforeMainConfirmation(){
        Owner owner=owner();owners.put(owner.logicalRequestId(),owner);
        Hold held=holds.observeAuthenticated(principal,owner.nativeKeyFingerprint(),owner.logicalRequestId(),owner.nativeThreadId(),"turn-fixture","b".repeat(64));
        assertEquals(owner.credentialId(),held.owner().credentialId());assertEquals("PREPARED",generation());assertFalse(holds.claim(principal,held.id()).maySend());
        desktop(holds).confirm(held.id(),sign(held,signingKey));assertTrue(holds.claim(principal,held.id()).maySend());assertFalse(holds.claim(principal,held.id()).maySend());
    }
    @Test void authenticatedObservationRejectsUnknownMalformedAndOwnerMismatchedHashes(){
        Owner owner=owner();owners.put(owner.logicalRequestId(),owner);
        for(String hash:List.of("f".repeat(64),"sk-forged",owner.credentialId()))assertThrows(EnterpriseException.class,()->holds.observeAuthenticated(principal,hash,owner.logicalRequestId(),owner.nativeThreadId(),"turn-fixture","b".repeat(64)));
        var forged=new LinkedHashMap<>(EnterpriseStore.jsonMap(JSON.write(owner)));forged.put("nativeKeyFingerprint","a".repeat(64));owners.put(owner.logicalRequestId(),JSON.read(JSON.write(forged),Owner.class));
        assertEquals("REQUEST_HOLD_SCOPE_CONFLICT",assertThrows(EnterpriseException.class,()->holds.observeAuthenticated(principal,owner.nativeKeyFingerprint(),owner.logicalRequestId(),owner.nativeThreadId(),"turn-fixture","b".repeat(64))).code());assertEquals(0L,count("enterprise_ai_native_request_hold"));
    }
    @Test void authenticatedObservationCannotBypassMissingIndependentAuthorityOrRevokedNativeKey(){
        Owner owner=owner();owners.put(owner.logicalRequestId(),owner);var closed=new HistoricalGatewayRequestHoldFixture(store,JSON,identities);
        assertEquals("REQUEST_HOLD_AUTHORITY_UNAVAILABLE",assertThrows(EnterpriseException.class,()->closed.observeAuthenticated(principal,owner.nativeKeyFingerprint(),owner.logicalRequestId(),owner.nativeThreadId(),"turn-fixture","b".repeat(64))).code());
        store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='REVOKED',cleanup_state='PENDING',version=version+1 where id=?::uuid",owner.credentialId());credentialEvent();return null;});
        assertEquals("REQUEST_HOLD_NATIVE_KEY_UNAVAILABLE",assertThrows(EnterpriseException.class,()->holds.observeAuthenticated(principal,owner.nativeKeyFingerprint(),owner.logicalRequestId(),owner.nativeThreadId(),"turn-fixture","b".repeat(64))).code());assertEquals(0L,count("enterprise_ai_native_request_hold"));
    }
    @Test void authenticatedRetriesRetainOriginalHoldAndNeverRestoreLostClaimReply() throws Exception {
        Owner owner=owner();owners.put(owner.logicalRequestId(),owner);
        Hold held=holds.observeAuthenticated(principal,owner.nativeKeyFingerprint(),owner.logicalRequestId(),owner.nativeThreadId(),"turn-fixture","b".repeat(64));
        assertEquals(held,holds.observeAuthenticated(principal,owner.nativeKeyFingerprint(),owner.logicalRequestId(),owner.nativeThreadId(),"turn-fixture","b".repeat(64)));
        desktop(holds).confirm(held.id(),sign(held,signingKey));var barrier=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)){var one=pool.submit(()->{barrier.await();return holds.claim(principal,held.id()).maySend();});var two=pool.submit(()->{barrier.await();return holds.claim(principal,held.id()).maySend();});barrier.countDown();assertNotEquals(one.get(10,TimeUnit.SECONDS),two.get(10,TimeUnit.SECONDS));}
        assertEquals("SEND_CLAIMED",holds.get(principal,held.id()).state());assertFalse(holds.claim(principal,held.id()).maySend());
        assertEquals("UNKNOWN",holds.cancel(principal,held.id()).state());assertFalse(holds.claim(principal,held.id()).maySend());
    }
    /** Real HTTP/Jetty mTLS plus actual PG/activation. Logical/runtime/native/price authorities remain explicit fixtures. */
    @Test void actualMtlsHttpHoldsForMainAndConcurrentClaimsCannotRecoverLostPermission() throws Exception {
        withHoldHttp((client,base)->{
            Owner owner=owner();owners.put(owner.logicalRequestId(),owner);
            String observation=JSON.write(new GatewayRequestHoldController.Observation(1,owner.nativeKeyFingerprint(),owner.logicalRequestId(),owner.nativeThreadId(),"turn-fixture","b".repeat(64)));
            var observed=holdHttp(client,base,"POST",observation);String id=observed.get("id").toString();Hold held=holds.get(principal,id);
            assertEquals("HELD",observed.get("state"));assertFalse(observed.containsKey("maySend"));assertEquals("PREPARED",generation());
            assertEquals(false,holdHttp(client,base+"/"+id+":claim","POST","{\"schemaVersion\":1}").get("maySend"));
            desktop(holds).confirm(id,sign(held,signingKey));var gate=new CountDownLatch(1);
            try(var pool=Executors.newFixedThreadPool(2)){
                var one=pool.submit(()->{gate.await();return holdHttp(client,base+"/"+id+":claim","POST","{\"schemaVersion\":1}").get("maySend");});
                var two=pool.submit(()->{gate.await();return holdHttp(client,base+"/"+id+":claim","POST","{\"schemaVersion\":1}").get("maySend");});
                gate.countDown();assertNotEquals(one.get(10,TimeUnit.SECONDS),two.get(10,TimeUnit.SECONDS));
            }
            var recovered=holdHttp(client,base+"/"+id,"GET",null);assertEquals("SEND_CLAIMED",recovered.get("state"));assertFalse(recovered.containsKey("maySend"));
            assertEquals(false,holdHttp(client,base+"/"+id+":claim","POST","{\"schemaVersion\":1}").get("maySend"));
            assertEquals("UNKNOWN",holdHttp(client,base+"/"+id+":cancel","POST","{\"schemaVersion\":1}").get("state"));
            assertEquals("UNKNOWN",holdHttp(client,base+"/"+id+":finish","POST","{\"schemaVersion\":1,\"transportFinished\":false}").get("state"));
            assertEquals("UPSTREAM_FINISHED",holdHttp(client,base+"/"+id+":finish","POST","{\"schemaVersion\":1,\"transportFinished\":true}").get("state"));
            assertEquals(false,holdHttp(client,base+"/"+id+":claim","POST","{\"schemaVersion\":1}").get("maySend"));assertEquals("RUNNING",generation());
            var failed=holdHttp(client,base+"/"+id+":authentication-failed","POST","{\"schemaVersion\":1}");assertEquals("NATIVE_AUTHENTICATION_TERMINATED",failed.get("errorCode"));assertFalse(failed.containsKey("maySend"));
            assertEquals(false,holdHttp(client,base+"/"+id+":claim","POST","{\"schemaVersion\":1}").get("maySend"));assertEquals(1L,count("enterprise_ai_native_authentication_failure"));
        });
    }
    @Test void gatewayStatusQueryDoesNotWaitForUncommittedMainConfirmation() throws Exception {
        Hold original=observe("turn-fixture");var confirmed=new CountDownLatch(1);var release=new CountDownLatch(1);
        afterActivation=()->{confirmed.countDown();try{if(!release.await(10,TimeUnit.SECONDS))throw new IllegalStateException("Test confirmation was not released");}catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new IllegalStateException(interrupted);}};
        try(var pool=Executors.newFixedThreadPool(2)){
            var confirmation=pool.submit(()->confirm(original));
            try{
                assertTrue(confirmed.await(10,TimeUnit.SECONDS));
                Hold visible=pool.submit(()->holds.get(principal,original.id())).get(2,TimeUnit.SECONDS);
                assertEquals("HELD",visible.state());assertNull(visible.confirmationHash());assertNull(visible.sendClaimedAt());
                assertEquals(1L,visible.version());
            }finally{release.countDown();}
            assertEquals("CONFIRMED",confirmation.get(10,TimeUnit.SECONDS).state());
        }
        assertEquals("CONFIRMED",holds.get(principal,original.id()).state());assertNull(holds.get(principal,original.id()).sendClaimedAt());
        assertEquals(1L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void actualMtlsHttpFirstInvalidKeyTerminatesWithoutHoldOrSendAuthority() throws Exception {
        holds=new HistoricalGatewayRequestHoldFixture(store,JSON,identities);String fingerprint=owner().nativeKeyFingerprint();
        withHoldHttp((client,base)->{
            String body=JSON.write(new GatewayRequestHoldController.CredentialFailure(1,fingerprint));
            var failed=holdHttp(client,base+"/credential-authentication-failed","POST",body);
            assertEquals(Set.of("taskId","generation","detectedAt","errorCode"),failed.keySet());assertEquals(prepared.task(),failed.get("taskId"));assertEquals("NATIVE_AUTHENTICATION_TERMINATED",failed.get("errorCode"));
            assertEquals(failed,holdHttp(client,base+"/credential-authentication-failed","POST",body));assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals(0L,count("enterprise_ai_native_turn_activation"));assertEquals("PREPARED",generation());
        });
    }
    /** Actual fixed installed LiteLLM, native PG Keys, Python policy and Java mTLS/PG. Business/runtime/price setup remains a fixture. */
    @ParameterizedTest @ValueSource(strings={"deleted","expired","blocked","rollback"})
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.authentication-hook",matches="true")
    void actualNativeAuthenticationFailureCommitsOriginalJavaDenialOverMtls(String mode) throws Exception {
        holds=new HistoricalGatewayRequestHoldFixture(store,JSON,identities);owners.clear();
        withHoldHttp((client,base)->{
            int controlPort=java.net.URI.create(base).getPort();
            org.testcontainers.Testcontainers.exposeHostPorts(controlPort,postgres.getMappedPort(5432));
            String database="native_auth_"+uuid().replace("-","");assertEquals(0,postgres.execInContainer("createdb","-U","turn_activation",database).getExitCode());
            var keyStore=java.security.KeyStore.getInstance("PKCS12");try(var input=java.nio.file.Files.newInputStream(tls.server)){keyStore.load(input,tls.password.toCharArray());}
            String serverPin=ExecutionProof.hash(keyStore.getCertificate("service").getEncoded());
            String image=System.getProperty("daswork.native.authentication-image","daswork/litellm-native-runtime:246c0e12-process-control-v1-development");
            try(var nativeProxy=new GenericContainer<>(image)
                .withImagePullPolicy(imageName->false).withAccessToHost(true).withLabel("daswork.test","native-authentication-mtls-20261016")
                .withEnv("DATABASE_URL","postgresql://turn_activation:"+PASSWORD+"@host.testcontainers.internal:"+postgres.getMappedPort(5432)+"/"+database)
                .withEnv("LITELLM_MASTER_KEY","sk-explicit-native-authentication-master-fixture-0123456789").withEnv("LITELLM_SALT_KEY",uuid())
                .withEnv("LITELLM_TELEMETRY","False").withEnv("CONTROL_HOST_PORT",String.valueOf(controlPort)).withEnv("DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256",serverPin)
                .withEnv("DASWORK_NATIVE_CONTROL_CA_FILE","/tests/ca.crt").withEnv("DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE","/tests/worker.crt").withEnv("DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE","/tests/worker.key")
                .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("ca.crt")),"/tests/ca.crt")
                .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("worker.crt")),"/tests/worker.crt")
                .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("worker.key")),"/tests/worker.key")
                .withCopyToContainer(MountableFile.forClasspathResource("enterprise/litellm-native-authentication-probe.py"),"/tests/probe.py")
                .withCreateContainerCmdModifier(command->command.withEntrypoint("sleep")).withCommand("3600")){
                nativeProxy.start();verifyNativeAuthenticationRuntime(nativeProxy);
                var schema=nativeProxy.execInContainer("prisma","db","push","--schema=/app/schema.prisma","--skip-generate");assertEquals(0,schema.getExitCode(),schema.getStderr());
                if(mode.equals("rollback")){
                    jdbc.execute("create function native_hook_denial_fault() returns trigger language plpgsql as $$begin raise exception 'explicit native hook transaction fault';end$$");
                    jdbc.execute("create trigger native_hook_denial_fault before insert on enterprise_ai_native_credential_authentication_failure for each row execute function native_hook_denial_fault()");
                }
                Map<String,Object> result;
                try{result=nativeAuthenticationProbe(nativeProxy,mode);}
                finally{if(mode.equals("rollback")){jdbc.execute("drop trigger native_hook_denial_fault on enterprise_ai_native_credential_authentication_failure");jdbc.execute("drop function native_hook_denial_fault()");}}
                assertEquals(400,result.get("terminalStatus"));assertEquals("NATIVE_AUTHENTICATION_TERMINATED",result.get("terminalCode"));assertEquals(false,result.get("providerConfigured"));
                assertEquals(true,result.get("nativeAuthenticationAcceptedButAdmissionDenied"));assertEquals(true,result.get("nativeAuthenticationObservedAtControlButDenied"));assertEquals(true,result.get("presentedFingerprintSpoofCannotSelectOriginal"));
                if(mode.equals("rollback")){assertNull(result.get("receipt"));assertEquals(0L,count("enterprise_ai_native_credential_authentication_failure"));var original=result;result=nativeAuthenticationProbe(nativeProxy,"denial-only");result.put("initialRollback",original);}
                var receipt=JSON.map(result.get("receipt"));assertEquals(prepared.task(),receipt.get("task_id"));assertEquals("1",receipt.get("generation"));assertNotNull(receipt.get("detected_at"));
                assertEquals(1L,count("enterprise_ai_native_credential_authentication_failure"));assertEquals(prepared.credential(),jdbc.queryForObject("select credential_id::text from enterprise_ai_native_credential_authentication_failure",String.class));
                assertEquals("hold-fixture",jdbc.queryForObject("select service_id from enterprise_ai_native_credential_authentication_failure",String.class));
                assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals(0L,count("enterprise_ai_native_turn_activation"));assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_attempt\')",String.class));assertEquals("PREPARED",generation());
                assertEquals(true,jdbc.queryForObject("select enterprise_ai_native_authentication_is_terminated(?::uuid,1)",Boolean.class,prepared.task()));
                result.put("scenario",mode);result.put("nativeImage",image);result.put("nativeRuntimeManifestVerified",true);result.put("policyModuleHashesMatched",7);result.put("javaBusinessRuntimePricePreparation","EXPLICIT_INTERNAL_FIXTURE");
                java.nio.file.Path evidence=Path.of("target/native-authentication-hook-"+mode+".json");java.nio.file.Files.writeString(evidence,JSON.write(result));
            }
        });
    }
    /** Real fixed LiteLLM, Router/Provider HTTP and Java mTLS/PG business Authority.
     * Main/Codex, credential issue/delivery metadata and subject/price preparation remain explicit fixtures. */
    @ParameterizedTest @ValueSource(strings={"success","success-stream","lost-claim-ack","grant-withdrawn","provider-401","execution-deadline"})
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.normal-calls",matches="true")
    void businessActualNativeHoldConfirmAndSendOverMtls(String mode) throws Exception {
        actualNativeBusinessRequest(mode);
    }
    /** Actual native authentication/ASGI, policy wait and Java change-time revocation; test process stands in for Main. */
    @ParameterizedTest @ValueSource(strings={"permission-held-grant","permission-confirmed-grant","permission-held-qualification","permission-confirmed-qualification"})
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.permission-wait",matches="true")
    void businessActualNativeWaitingPermissionRecalculationRefusesRevokedKeyOverMtls(String mode) throws Exception {
        actualNativeBusinessRequest(mode);
    }
    /** Fresh ten-second task after native startup; original HTTP timeouts and real Provider cancellation. */
    @ParameterizedTest @ValueSource(strings={"execution-deadline","execution-deadline-stream","stop-after-admit","stop-after-admit-stream"})
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.atomic-normal-calls",matches="true")
    void businessActualAtomicV2SentCancellationAndTaskExpiryCloseOriginalTransport(String mode) throws Exception {
        businessActualAtomicNativeTransportUsesOneFinalAdmissionAndNeverRecoversSend(mode);
    }
    /** Real native HTTPS/Router/Provider HTTP and Java mTLS/PG V2; Main signing and prepared subjects/prices are fixtures. */
    @ParameterizedTest @ValueSource(strings={"success","success-stream","lost-admit-ack","lost-admit-ack-stream",
        "permission-withdrawn","permission-withdrawn-stream","cancel-before-admit","cancel-before-admit-stream",
        "proof-expired","proof-expired-stream","provider-401","provider-401-stream"})
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.atomic-normal-calls",matches="true")
    void businessActualAtomicNativeTransportUsesOneFinalAdmissionAndNeverRecoversSend(String mode) throws Exception {
        businessAuthority();boolean sentControl=mode.startsWith("execution-deadline")||mode.startsWith("stop-after-admit");
        var registrations=registrationStore(sentControl);var fixture=atomicAdmission();
        var markers=java.nio.file.Files.createTempDirectory(Path.of("target"),"native-atomic-markers-").toAbsolutePath();
        var evidence=new LinkedHashMap<String,Object>();evidence.put("case",mode);evidence.put("status","FAIL");
        try {
            withHoldHttp((client,base)->{
                org.testcontainers.Testcontainers.exposeHostPorts(java.net.URI.create(base).getPort(),postgres.getMappedPort(5432));
                String database="native_atomic_"+uuid().replace("-","");
                assertEquals(0,postgres.execInContainer("createdb","-U","turn_activation",database).getExitCode());
                String thread=jdbc.queryForObject("select thread_id from enterprise_ai_generation where task_id=?::uuid",String.class,prepared.task());
                try(var nativeProxy=new GenericContainer<>(NativeDiagnosticWorkbenchRuntime.IMAGE)
                    .withImagePullPolicy(name->false).withAccessToHost(true)
                    .withFileSystemBind(markers.toString(),"/tmp/native-atomic-markers",org.testcontainers.containers.BindMode.READ_WRITE).withLabel("daswork.test","native-atomic-transport-20261026")
                    .withEnv("DATABASE_URL","postgresql://turn_activation:"+PASSWORD+"@host.testcontainers.internal:"+postgres.getMappedPort(5432)+"/"+database)
                    .withEnv("LITELLM_MASTER_KEY","sk-explicit-native-authentication-master-fixture-0123456789").withEnv("LITELLM_SALT_KEY",uuid())
                    .withEnv("LITELLM_TELEMETRY","False").withEnv("CONTROL_HOST_PORT",String.valueOf(java.net.URI.create(base).getPort())).withEnv("NATIVE_THREAD_ID",thread)
                    .withEnv("DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256",NativeDiagnosticWorkbenchRuntime.serverPin(tls))
                    .withEnv("DASWORK_NATIVE_CONTROL_CA_FILE","/tests/ca.crt").withEnv("DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE","/tests/worker.crt")
                    .withEnv("DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE","/tests/worker.key")
                    .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("ca.crt")),"/tests/ca.crt")
                    .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("worker.crt")),"/tests/worker.crt")
                    .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("worker.key")),"/tests/worker.key")
                    .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("server.crt")),"/tests/server.crt")
                    .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("server.key")),"/tests/server.key")
                    .withCopyToContainer(MountableFile.forClasspathResource("enterprise/litellm-native-atomic-call-probe.py"),"/tests/atomic-probe.py")
                    .withCreateContainerCmdModifier(command->command.withEntrypoint("sleep")).withCommand("3600")) {
                    nativeProxy.start();assertEquals(NativeDiagnosticWorkbenchRuntime.IMAGE_ID,nativeProxy.getContainerInfo().getImageId());
                    verifyNativeAuthenticationRuntime(nativeProxy);
                    var schema=nativeProxy.execInContainer("prisma","db","push","--schema=/app/schema.prisma","--skip-generate");
                    assertEquals(0,schema.getExitCode(),schema.getStderr());
                    String registrationBase=base.replace("native-request-holds","native-request-registrations");
                    assertEquals(404,client.send(java.net.http.HttpRequest.newBuilder(java.net.URI.create(registrationBase+"/"+uuid())).GET().build(),java.net.http.HttpResponse.BodyHandlers.discarding()).statusCode());
                    try(var pool=Executors.newSingleThreadExecutor()) {
                        var execution=pool.submit(()->nativeProxy.execInContainer("python","/tests/atomic-probe.py",mode));
                        try {
                            if(sentControl){
                                long readyUntil=System.nanoTime()+TimeUnit.SECONDS.toNanos(90);
                                while(!markerReady(markers.resolve("request-ready.json"))&&!execution.isDone()&&System.nanoTime()<readyUntil)Thread.sleep(20);
                                boolean ready=markerReady(markers.resolve("request-ready.json"));
                                if(!ready&&execution.isDone()){
                                    var early=execution.get();evidence.put("earlyProbeStdout",early.getStdout());evidence.put("earlyProbeStderr",early.getStderr());
                                }
                                assertTrue(ready,JSON.write(evidence));
                                signingKey=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
                                prepared=DesktopPreparedCredentialFixture.prepare(store,JSON,240,"10",signingKey,keyBindings,gatewayOwner,"3","2");
                                issueAndClaimMetadata();
                                String freshThread=jdbc.queryForObject("select thread_id from enterprise_ai_generation where task_id=?::uuid",String.class,prepared.task());
                                java.nio.file.Files.writeString(markers.resolve("fresh-scope.json"),JSON.write(Map.of("nativeThreadId",freshThread)));
                            }
                            long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(90);
                            while(count("enterprise_ai_native_request_registration")==0&&!execution.isDone()&&System.nanoTime()<until)Thread.sleep(20);
                            if(count("enterprise_ai_native_request_registration")==0){var early=execution.get(15,TimeUnit.SECONDS);fail("No V2 registration: "+early.getStdout()+early.getStderr());}
                            assertEquals(1L,count("enterprise_ai_native_request_registration"));
                            String id=jdbc.queryForObject("select id::text from enterprise_ai_native_request_registration",String.class);
                            var original=registrations.get(principal,id);assertEquals("REGISTERED",original.state());
                            assertEquals(List.of(original),registrations.desktopDiscover(registrationDiscovery(original)));
                            assertEquals("PROVED",registrations.prove(id,registrationSignature(original)).state());
                            long barrier=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
                            while(!markerReady(markers.resolve("proved.json"))&&!execution.isDone()&&System.nanoTime()<barrier)Thread.sleep(20);
                            assertTrue(markerReady(markers.resolve("proved.json")));
                            assertEquals(id,JSON.read(java.nio.file.Files.readString(markers.resolve("proved.json")),Map.class).get("registrationId"));
                            assertEquals("PREPARED",generation());assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals(0L,count("enterprise_ai_native_turn_activation"));
                            assertEquals(0,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
                            if(mode.startsWith("permission-withdrawn")) {
                                var policy=new ModelGrantPolicy(store,JSON,List.of(binding->List.of()));
                                var permissions=new NativeModelPermissionService(store,policy,new NativeModelPermissionRepository(store,JSON));
                                permissions.calculatePending().orElseThrow();saveWaitingRequestGrant(policy,false);permissions.calculatePending().orElseThrow();
                                assertEquals("REVOKED",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));
                                saveWaitingRequestGrant(policy,true);permissions.calculatePending().orElseThrow();
                                evidence.put("restoredGrantDoesNotReviveOriginalKey",true);
                            }else if(mode.startsWith("cancel-before-admit")) {
                                assertFalse(fixture.store().cancel(principal,id).maySend());
                            }else if(mode.startsWith("proof-expired")) {
                                while(!Boolean.TRUE.equals(jdbc.queryForObject("select expires_at<=clock_timestamp() from enterprise_ai_native_request_registration where id=?::uuid",Boolean.class,id)))Thread.sleep(20);
                            }
                            java.nio.file.Files.writeString(markers.resolve("release"),"release");
                            if(mode.startsWith("stop-after-admit")){
                                long providerUntil=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
                                while(!markerReady(markers.resolve("upstream-started.json"))&&!execution.isDone()&&System.nanoTime()<providerUntil)Thread.sleep(20);
                                String controlObservation=markerReady(markers.resolve("control-observation.json"))?java.nio.file.Files.readString(markers.resolve("control-observation.json")):"No control observation";
                                assertTrue(markerReady(markers.resolve("upstream-started.json")),controlObservation);
                                var stopped=recordLifecycle(lifecycle(),lifecycleIntent("STOP","business-turn",null));
                                assertEquals("ACCEPTED",stopped.get("state"));evidence.put("stopRecordedAt",stopped.get("createdAt"));
                            }
                            var completed=execution.get(45,TimeUnit.SECONDS);
                            String diagnostic="DASWORK_NATIVE_ATOMIC_CALL_DIAGNOSTIC=";
                            completed.getStdout().lines().filter(line->line.startsWith(diagnostic)).findFirst().ifPresent(line->evidence.put("probeDiagnostic",JSON.read(line.substring(diagnostic.length()),Map.class)));
                            evidence.put("probeExitCode",completed.getExitCode());
                            assertEquals(0,completed.getExitCode(),completed.getStdout()+completed.getStderr());
                            String prefix="DASWORK_NATIVE_ATOMIC_CALL_RESULT=";
                            var result=JSON.read(completed.getStdout().lines().filter(line->line.startsWith(prefix)).findFirst().orElseThrow().substring(prefix.length()),Map.class);
                            evidence.put("probe",result);
                            assertEquals(id,result.get("registrationId"));assertEquals(original.requestDigest(),result.get("requestDigest"));assertEquals(true,result.get("resourcesClosed"));
                            boolean admitted=mode.startsWith("success")||mode.startsWith("lost-admit-ack")||mode.startsWith("provider-401")||mode.startsWith("execution-deadline")||mode.startsWith("stop-after-admit");
                            var recovered=atomicAdmission().store().get(principal,id);assertFalse(recovered.maySend());
                            assertEquals(admitted?1L:0L,count("enterprise_ai_native_request_admission"));assertEquals(admitted?1L:0L,count("enterprise_ai_native_turn_activation"));
                            var counters=new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task());assertEquals(admitted?1:0,counters.consumedCalls());
                            if(mode.startsWith("execution-deadline")||mode.startsWith("stop-after-admit")){
                                assertEquals(true,result.get("providerDisconnected"));
                                assertTrue(((Number)result.get("controlDeadlineReads")).intValue()>=1);
                                if(mode.startsWith("stop-after-admit")){
                                    long elapsed=((Number)result.get("providerDisconnectAtEpochMillis")).longValue()-Instant.parse(evidence.get("stopRecordedAt").toString()).toEpochMilli();
                                    assertTrue(elapsed>=0&&elapsed<5000,"Original Provider socket must stop within existing five-second transport bound");evidence.put("stopToProviderDisconnectMillis",elapsed);
                                }else{
                                    assertTrue(counters.activeTimeUpperBoundMillis()>=counters.limits().maxActiveMillis());
                                }
                            }
                            evidence.put("consumedCalls",counters.consumedCalls());evidence.put("unresolvedConsumedCalls",counters.unresolvedConsumedCalls());
                            if(admitted) {
                                assertEquals(mode.startsWith("success")?"UPSTREAM_FINISHED":"UNKNOWN",recovered.original().state());
                                assertFalse(fixture.store().admit(principal,id).maySend());
                                // Native transport completion does not resolve the business outcome.
                                assertEquals(1,counters.unresolvedConsumedCalls());
                            }else {
                                assertNull(recovered.original());assertThrows(EnterpriseException.class,()->fixture.store().admit(principal,id));
                            }
                            assertEquals(mode.startsWith("provider-401")?1L:0L,count("enterprise_ai_native_credential_authentication_failure"));
                            assertEquals(admitted?"RUNNING":"PREPARED",generation());
                            verify(fixture.policy(),never()).snapshot();verify(fixture.policy(),never()).catalog();verify(fixture.catalog(),never()).currentCommit(any());
                            evidence.put("registrationState",registrations.get(principal,id).state());
                            evidence.put("executionState",recovered.original()==null?"NOT_ADMITTED":recovered.original().state());evidence.put("nativeImageId",nativeProxy.getContainerInfo().getImageId());
                            evidence.put("nativeRuntimeAndAllTenPolicyModulesVerified",true);evidence.put("status","PASS");
                        }finally{java.nio.file.Files.writeString(markers.resolve("release"),"release");}
                    }
                }
            },registrations,fixture.store());
        }finally{
            java.nio.file.Files.writeString(Path.of("target/native-atomic-call-"+mode+".json"),JSON.write(evidence));
            try(var paths=java.nio.file.Files.walk(markers)){for(var path:paths.sorted(Comparator.reverseOrder()).toList())java.nio.file.Files.delete(path);}
        }
    }
    private static boolean markerReady(Path marker) throws java.io.IOException {
        return java.nio.file.Files.isRegularFile(marker)&&java.nio.file.Files.size(marker)>0;
    }
    private void actualNativeBusinessRequest(String mode) throws Exception {
        businessAuthority();
        var main=desktopBusinessControl();
        boolean permissionWait=mode.startsWith("permission-"),confirmedWait=mode.startsWith("permission-confirmed-");
        var qualified=new AtomicBoolean(true);
        var policy=new ModelGrantPolicy(store,JSON,List.of(binding->qualified.get()?List.of():List.of("QUALIFICATION_UNAVAILABLE")));
        var permissions=new NativeModelPermissionService(store,policy,new NativeModelPermissionRepository(store,JSON));
        if(permissionWait)permissions.calculatePending().orElseThrow();
        withHoldHttp((client,base)->{
            int controlPort=java.net.URI.create(base).getPort();
            org.testcontainers.Testcontainers.exposeHostPorts(controlPort,postgres.getMappedPort(5432));
            String database="native_normal_"+uuid().replace("-","");assertEquals(0,postgres.execInContainer("createdb","-U","turn_activation",database).getExitCode());
            var keyStore=java.security.KeyStore.getInstance("PKCS12");try(var input=java.nio.file.Files.newInputStream(tls.server)){keyStore.load(input,tls.password.toCharArray());}
            String serverPin=ExecutionProof.hash(keyStore.getCertificate("service").getEncoded());
            String image=System.getProperty("daswork.native.normal-image","daswork/litellm-native-runtime:246c0e12-process-control-v1-development");
            String thread=jdbc.queryForObject("select thread_id from enterprise_ai_generation where task_id=?::uuid",String.class,prepared.task());
            try(var nativeProxy=new GenericContainer<>(image)
                .withImagePullPolicy(imageName->false).withAccessToHost(true).withLabel("daswork.test","native-positive-mtls-20261017")
                .withEnv("DATABASE_URL","postgresql://turn_activation:"+PASSWORD+"@host.testcontainers.internal:"+postgres.getMappedPort(5432)+"/"+database)
                .withEnv("LITELLM_MASTER_KEY","sk-explicit-native-authentication-master-fixture-0123456789").withEnv("LITELLM_SALT_KEY",uuid())
                .withEnv("LITELLM_TELEMETRY","False").withEnv("CONTROL_HOST_PORT",String.valueOf(controlPort)).withEnv("NATIVE_THREAD_ID",thread)
                .withEnv("DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256",serverPin)
                .withEnv("DASWORK_NATIVE_CONTROL_CA_FILE","/tests/ca.crt").withEnv("DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE","/tests/worker.crt").withEnv("DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE","/tests/worker.key")
                .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("ca.crt")),"/tests/ca.crt")
                .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("worker.crt")),"/tests/worker.crt")
                .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("worker.key")),"/tests/worker.key")
                .withCopyToContainer(MountableFile.forClasspathResource("enterprise/litellm-native-normal-call-probe.py"),"/tests/normal-probe.py")
                .withCreateContainerCmdModifier(command->command.withEntrypoint("sleep")).withCommand("3600")){
                nativeProxy.start();verifyNativeAuthenticationRuntime(nativeProxy);
                String nativeImageId=nativeProxy.getContainerInfo().getImageId();
                String expectedImageId=System.getProperty("daswork.native.normal-image-id");
                if(expectedImageId!=null)assertEquals(expectedImageId,nativeImageId);
                var schema=nativeProxy.execInContainer("prisma","db","push","--schema=/app/schema.prisma","--skip-generate");assertEquals(0,schema.getExitCode(),schema.getStderr());
                // Warm the real HTTP connector/serialization with a read-only missing-ID request before the ten-second hold window.
                var readiness=client.send(java.net.http.HttpRequest.newBuilder(java.net.URI.create(base+"/"+uuid())).timeout(Duration.ofSeconds(10)).GET().build(),java.net.http.HttpResponse.BodyHandlers.ofString());
                assertEquals(404,readiness.statusCode());assertEquals(0L,count("enterprise_ai_native_request_hold"));
                try(var pool=Executors.newSingleThreadExecutor()){
                    var execution=pool.submit(()->nativeProxy.execInContainer("python","/tests/normal-probe.py",mode));
                    long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(90);
                    while(count("enterprise_ai_native_request_hold")==0 && !execution.isDone() && System.nanoTime()<deadline)Thread.sleep(20);
                    if(count("enterprise_ai_native_request_hold")==0){
                        var early=execution.get(15,TimeUnit.SECONDS);fail("No actual native hold: "+early.getStdout()+early.getStderr());
                    }
                    assertEquals(1L,count("enterprise_ai_native_request_hold"));
                    String id=jdbc.queryForObject("select id::text from enterprise_ai_native_request_hold",String.class);
                    Hold original=holds.get(principal,id);assertEquals("HELD",original.state());assertNull(original.sendClaimedAt());assertNull(original.owner().processGeneration());assertEquals("PREPARED",generation());
                    var discovered=main.discover(discoveryScope("business-turn"));assertEquals(1,((List<?>)discovered.get("holds")).size());
                    if(permissionWait){
                        try{
                            if(confirmedWait)assertEquals("CONFIRMED",main.confirm(id,sign(original,signingKey)).get("state"));
                            long barrierDeadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
                            while(nativeProxy.execInContainer("test","-s","/tmp/native-permission-wait.json").getExitCode()!=0 && !execution.isDone() && System.nanoTime()<barrierDeadline)Thread.sleep(20);
                            var barrier=nativeProxy.execInContainer("cat","/tmp/native-permission-wait.json");assertEquals(0,barrier.getExitCode(),barrier.getStderr());
                            var waiting=JSON.read(barrier.getStdout(),Map.class);assertEquals(id,waiting.get("holdId"));
                            assertEquals(confirmedWait?"CONFIRMED":"HELD",waiting.get("state"));
                            if(mode.endsWith("grant"))saveWaitingRequestGrant(policy,false);else qualified.set(false);
                            var denied=permissions.calculatePending().orElseThrow();
                            assertEquals(1L,new NativeModelPermissionRevocations(store).status(denied.id()).originalCleanupPending());
                            assertEquals("REVOKED",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));
                            if(mode.endsWith("grant"))saveWaitingRequestGrant(policy,true);else qualified.set(true);
                            permissions.calculatePending().orElseThrow();
                            assertEquals(List.of("200"),policy.snapshot().effective(new AiGrantContracts.Subject(AiGrantContracts.SubjectType.USER,"42")).effective());
                            if(confirmedWait)assertThrows(EnterpriseException.class,()->holds.claim(principal,id));
                            else assertThrows(EnterpriseException.class,()->main.confirm(id,sign(original,signingKey)));
                            assertEquals(confirmedWait?"CONFIRMED":"HELD",holds.get(principal,id).state());
                            assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold_event where state='SEND_CLAIMED'",Long.class));
                        }finally{assertEquals(0,nativeProxy.execInContainer("touch","/tmp/native-permission-wait-release").getExitCode());}
                    }else if(mode.equals("grant-withdrawn")){
                        jdbc.update("delete from enterprise_ai_model_grant_item where model_id=200");
                        assertThrows(EnterpriseException.class,()->main.confirm(id,sign(original,signingKey)));assertEquals(0L,count("enterprise_ai_native_turn_activation"));
                    }else{
                        assertEquals("CONFIRMED",main.confirm(id,sign(original,signingKey)).get("state"));
                        assertEquals(1L,count("enterprise_ai_native_turn_activation"));
                    }
                    var completed=execution.get(mode.equals("execution-deadline")?145:45,TimeUnit.SECONDS);
                    String diagnosticPrefix="DASWORK_NATIVE_NORMAL_CALL_DIAGNOSTIC=";
                    var diagnostic=completed.getStdout().lines().filter(value->value.startsWith(diagnosticPrefix)).findFirst();
                    if(diagnostic.isPresent())java.nio.file.Files.writeString(Path.of("target/native-normal-call-"+mode+"-diagnostic.json"),diagnostic.get().substring(diagnosticPrefix.length()));
                    assertEquals(0,completed.getExitCode(),completed.getStdout()+completed.getStderr());
                    String prefix="DASWORK_NATIVE_NORMAL_CALL_RESULT=";String line=completed.getStdout().lines().filter(value->value.startsWith(prefix)).findFirst().orElseThrow();
                    Map<String,Object> result=JSON.read(line.substring(prefix.length()),Map.class);
                    assertEquals(id,result.get("holdId"));assertEquals(original.requestDigest(),result.get("requestDigest"));assertEquals(true,result.get("resourcesClosed"));
                    Hold terminal=holds.get(principal,id);
                    if(mode.equals("success")||mode.equals("success-stream"))assertEquals("UPSTREAM_FINISHED",terminal.state());
                    else if(mode.equals("lost-claim-ack"))assertEquals("UNKNOWN",terminal.state());
                    else if(mode.equals("grant-withdrawn")||permissionWait)assertEquals("CANCELLED",terminal.state());
                    else assertEquals("UNKNOWN",terminal.state());
                    if(mode.equals("execution-deadline")){
                        assertEquals(true,result.get("providerDisconnectedAfterDeadline"));
                        assertEquals(original.owner(),terminal.owner());
                        assertFalse(Instant.parse(original.owner().expiresAt()).isAfter(Instant.now()));
                        var counters=new HistoricalTaskExecutionLimitFixture(store,"999","999","999").snapshot(prepared.task());
                        assertEquals(1,counters.consumedCalls());assertEquals(1,counters.unresolvedConsumedCalls());
                        assertTrue(counters.activeTimeUpperBoundMillis()>=counters.limits().maxActiveMillis());
                        result.put("taskActiveTimeDeadline",original.owner().expiresAt());
                        result.put("taskConsumedCalls",counters.consumedCalls());result.put("taskUnresolvedCalls",counters.unresolvedConsumedCalls());
                    }
                    assertFalse(holds.claim(principal,id).maySend());
                    assertEquals(mode.equals("provider-401")?1L:0L,count("enterprise_ai_native_credential_authentication_failure"));
                    assertEquals(mode.equals("grant-withdrawn")||(permissionWait&&!confirmedWait)?"PREPARED":"RUNNING",generation());
                    if(permissionWait){
                        assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals(confirmedWait?1L:0L,count("enterprise_ai_native_turn_activation"));
                        assertEquals("REVOKED",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));
                        assertEquals("INVALIDATED",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,prepared.delivery()));
                        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold_event where state='SEND_CLAIMED'",Long.class));
                        result.put("changeTimeCalculationAndOriginalKeyRevocation",true);result.put("restoredPermissionDoesNotReviveOriginalKey",true);
                        result.put("nativeOriginalKeyCleanup","PENDING_NOT_EXECUTED");result.put("fullServingFleetEffectiveness","NOT_VERIFIED");
                    }
                    result.put("nativeImage",image);result.put("nativeImageId",nativeImageId);result.put("nativeRuntimeManifestVerified",true);result.put("policyModuleHashesMatched",9);
                    result.put("javaBusinessAuthority","ACTUAL_PG_CURRENT_SCOPE_AND_COMMIT_RECHECK");result.put("javaHoldState",terminal.state());
                    result.put("javaTurnActivations",count("enterprise_ai_native_turn_activation"));result.put("javaAuthenticationDenials",count("enterprise_ai_native_credential_authentication_failure"));
                    java.nio.file.Files.writeString(Path.of("target/native-normal-call-"+mode+".json"),JSON.write(result));
                }
            }
        });
    }
    private Map<String,Object> nativeAuthenticationProbe(GenericContainer<?> container,String mode) throws Exception {
        var execution=container.execInContainer("python","/tests/probe.py",mode);assertEquals(0,execution.getExitCode(),execution.getStdout()+execution.getStderr());
        String prefix="DASWORK_NATIVE_AUTHENTICATION_RESULT=";String line=execution.getStdout().lines().filter(value->value.startsWith(prefix)).findFirst().orElseThrow();return JSON.read(line.substring(prefix.length()),Map.class);
    }
    private void verifyNativeAuthenticationRuntime(GenericContainer<?> container) throws Exception {
        var runtime=container.execInContainer("python","/app/daswork/verify-runtime.py");assertEquals(0,runtime.getExitCode(),runtime.getStdout()+runtime.getStderr());
        var expected=new TreeMap<String,String>();try(var files=java.nio.file.Files.list(Path.of("../../litellm-runtime/native-policy-v1/daswork_native_policy"))){
            for(var file:files.filter(path->path.getFileName().toString().endsWith(".py")).toList())expected.put(file.getFileName().toString(),ExecutionProof.hash(java.nio.file.Files.readAllBytes(file)));
        }assertEquals(Set.of("__init__.py","admission.py","app.py","atomic_admission.py","context.py","control.py","credential.py","hooks.py","process.py","team_permission.py"),expected.keySet());
        var policy=container.execInContainer("python","-c","import hashlib,json,sys;from pathlib import Path;import daswork_native_policy;expected=json.loads(sys.argv[1]);root=Path(daswork_native_policy.__file__).parent;assert {p.name for p in root.glob('*.py')}==set(expected);assert all(hashlib.sha256((root/name).read_bytes()).hexdigest()==digest for name,digest in expected.items());print('POLICY_MODULES_MATCH_SOURCE')",JSON.write(expected));
        assertEquals(0,policy.getExitCode(),policy.getStderr());assertEquals("POLICY_MODULES_MATCH_SOURCE",policy.getStdout().trim());
    }
    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.desktop-java",matches="true")
    void businessActualEmployeeSignsJavaPreparationAndRetainsNativeKeyRefusal() throws Exception {
        businessAuthority();
        withHoldHttp((controlClient,controlBase)->{
            int controlPort=java.net.URI.create(controlBase).getPort();
            org.testcontainers.Testcontainers.exposeHostPorts(controlPort,postgres.getMappedPort(5432));
            String database="native_desktop_"+uuid().replace("-","");assertEquals(0,postgres.execInContainer("createdb","-U","turn_activation",database).getExitCode());
            var root=java.nio.file.Files.createTempDirectory(Path.of("target").toAbsolutePath(),"native-desktop-java-");
            String master="sk-explicit-native-desktop-master-fixture-0123456789";
            String image=System.getProperty("daswork.native.desktop-java.image","daswork/litellm-native-runtime@sha256:c6e287d728a74543ca635eff63fe5cdaea89890ec43a72dd02cc6b7b1cfddb7c");
            var config=root.resolve("native.yaml");java.nio.file.Files.writeString(config,JSON.write(Map.of("model_list",List.of(Map.of("model_name","dw-model-200-r1-p2","litellm_params",Map.of("model","openai/explicit-local-fixture","api_base","http://127.0.0.1:1/v1","api_key","sk-explicit-no-provider-fixture"))),"general_settings",Map.of())));
            var keys=java.security.KeyStore.getInstance("PKCS12");try(var input=java.nio.file.Files.newInputStream(tls.server)){keys.load(input,tls.password.toCharArray());}
            String pin=ExecutionProof.hash(keys.getCertificate("service").getEncoded());
            try(var redis=new GenericContainer<>("redis:7.4-alpine").withImagePullPolicy(name->false).withExposedPorts(6379).withCommand("redis-server","--requirepass",PASSWORD);
                var nativeProxy=new GenericContainer<>(image).withImagePullPolicy(name->false).withAccessToHost(true).withExposedPorts(8443)
                    .withLabel("daswork.test","native-desktop-java-20261017")
                    .withEnv("DATABASE_URL","postgresql://turn_activation:"+PASSWORD+"@host.testcontainers.internal:"+postgres.getMappedPort(5432)+"/"+database)
                    .withEnv("LITELLM_MASTER_KEY",master).withEnv("LITELLM_SALT_KEY",uuid()).withEnv("LITELLM_TELEMETRY","False")
                    .withEnv("CONTROL_HOST_PORT",String.valueOf(controlPort)).withEnv("PYTHONPATH","/tests:/opt/daswork-policy").withEnv("CONFIG_FILE_PATH","/tests/native.yaml")
                    .withEnv("DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256",pin).withEnv("DASWORK_NATIVE_CONTROL_CA_FILE","/tests/ca.crt")
                    .withEnv("DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE","/tests/worker.crt").withEnv("DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE","/tests/worker.key")
                    .withCopyToContainer(MountableFile.forHostPath(config),"/tests/native.yaml")
                    .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("ca.crt")),"/tests/ca.crt")
                    .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("worker.crt")),"/tests/worker.crt")
                    .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("worker.key")),"/tests/worker.key")
                    .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("server.crt")),"/tests/server.crt")
                    .withCopyToContainer(MountableFile.forHostPath(tls.root.resolve("server.key")),"/tests/server.key")
                    .withCopyToContainer(MountableFile.forClasspathResource("enterprise/litellm-native-java-server.py"),"/tests/native-java-server.py")
                    .withCreateContainerCmdModifier(command->command.withEntrypoint("python")).withCommand("/tests/native-java-server.py")
                    .waitingFor(Wait.forListeningPort().withStartupTimeout(Duration.ofSeconds(120)))) {
                redis.start();nativeProxy.start();
                String expectedImageId=System.getProperty("daswork.native.desktop-java.image-id");
                if(expectedImageId!=null)assertEquals(expectedImageId,nativeProxy.getContainerInfo().getImageId(),"Native test image changed after offline verification");
                verifyNativeAuthenticationRuntime(nativeProxy);
                var nativeSources=nativeProxy.execInContainer("python","-c","import hashlib,importlib,json,sys;from pathlib import Path;expected=json.loads(sys.argv[1]);assert all(hashlib.sha256(Path(importlib.import_module(name).__file__).read_bytes()).hexdigest()==digest for name,digest in expected.items());print('NATIVE_GUARD_SOURCES_MATCH_FIXED_REFERENCE')",JSON.write(Map.of("litellm.proxy.management_endpoints.key_management_endpoints","97572285edefc650b174576276ae23640f86d8a4086f4ec08dc94f3af855b117","litellm.proxy.management_endpoints.common_utils","8c1dafd249d98ce8374667f034a8f3754587e37354f2728da75072271213232a","litellm.proxy.proxy_server","b9b4340c8714035315145d237162db9edcc580774b422ab94853d4c953e9262d")));
                assertEquals(0,nativeSources.getExitCode(),nativeSources.getStderr());assertEquals("NATIVE_GUARD_SOURCES_MATCH_FIXED_REFERENCE",nativeSources.getStdout().trim());
                String origin="https://localhost:"+nativeProxy.getMappedPort(8443);
                var trust=javax.net.ssl.TrustManagerFactory.getInstance(javax.net.ssl.TrustManagerFactory.getDefaultAlgorithm());
                var trustKeys=java.security.KeyStore.getInstance("PKCS12");try(var input=java.nio.file.Files.newInputStream(tls.trust)){trustKeys.load(input,tls.password.toCharArray());}trust.init(trustKeys);
                var ssl=javax.net.ssl.SSLContext.getInstance("TLS");ssl.init(null,trust.getTrustManagers(),null);
                var binding=keyBindings.resolve(42);
                // Native user/team setup is real. No organization, Tag, budget or license is fabricated in native PG.
                try(var setup=new LiteLlmAdminAdapter(java.net.URI.create(origin),ssl,pin,master.toCharArray(),JSON)){
                    assertEquals(200,setup.exchange("POST","/user/new",JSON.write(Map.of("user_id",binding.userId(),"auto_create_key",false,"send_invite_email",false,"user_role","internal_user"))).status());
                    assertEquals(200,setup.exchange("POST","/team/new",JSON.write(Map.of("team_id",binding.teamId(),"team_alias",binding.teamId()))).status());
                }
                var ownership=new GatewayCredentialOwnership(store,"hold-fixture",origin,pin);
                var providers=new DefaultListableBeanFactory();providers.registerSingleton("bindings",keyBindings);providers.registerSingleton("ownership",ownership);
                byte[] encryption=new byte[32];new SecureRandom().nextBytes(encryption);
                try(var runtime=new NativeCredentialConfiguration().nativeCredentialRuntime(store,JSON,ownership,
                    origin,pin,tls.trust.toString(),tls.password,master,"redis://"+redis.getHost()+":"+redis.getMappedPort(6379),PASSWORD,0,Base64.getEncoder().encodeToString(encryption))){
                    Arrays.fill(encryption,(byte)0);
                    var historicalCoordinator=new HistoricalGatewayCredentialFixture(store,new HistoricalGatewayBindingLeaseFixture(store),(NativeV1AdminAdapter)org.springframework.test.util.ReflectionTestUtils.getField(runtime,"sessionApi"),(GatewayCredentialDeliveryStore)org.springframework.test.util.ReflectionTestUtils.getField(runtime,"delivery"),keyBindings,ownership);
                    providers.registerSingleton("runtime",(HistoricalNativeCredentialRuntimeFixture)()->historicalCoordinator);
                    var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
                    doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
                    doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
                    var instances=new ExecutionInstanceService(store,main);var limits=new HistoricalTaskExecutionLimitFixture(store,"3","120","2");
                    var policy=new ExecutionAdmissionPolicy("TRUSTED_MAIN_V1");
                    var models=new DesktopModelCatalogService(store,main,new ModelGrantPolicy(store,JSON,List.of(value->List.of())),JSON);
                    var tasks=new HistoricalDesktopTaskServiceFixture(store,main,instances,limits);
                    var preparation=new HistoricalDesktopGenerationPreparationFixture(store,limits,JSON,providers.getBeanProvider(NativeKeyBindingResolver.class),providers.getBeanProvider(GatewayCredentialOwnership.class));
                    var generations=new HistoricalDesktopGenerationServiceFixture(store,main,instances,new HistoricalExecutionAdmissionPolicyFixture("TRUSTED_MAIN_V1"),models,JSON,limits,preparation);
                    var credentials=new HistoricalDesktopCredentialServiceFixture(store,main,instances,policy,models,providers.getBeanProvider(NativeCredentialRuntime.class));
                    var beans=Map.<String,Object>of("json",JSON,"instances",instances,"models",models,"tasks",tasks,"generations",generations,"credentials",credentials,
                        "bootstrap",new NativeThreadBootstrapService(store,main,instances,ownership,origin+"/v1"),"requestHolds",new HistoricalDesktopRequestHoldServiceFixture(store,main,instances,holds),
                        "lifecycle",new DesktopGenerationLifecycleService(store,main,instances),
                        "cleanup",new DesktopCredentialCleanupService(store,main,instances,providers.getBeanProvider(NativeCredentialRuntime.class)));
                    String token="fixture-session-"+uuid();
                    withDesktopJavaHttp(beans,token,true,(base,calls)->{
                        var session=store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()));
                        var input=root.resolve("desktop.json");
                        java.nio.file.Files.writeString(input,JSON.write(Map.of("caFile",tls.root.resolve("ca.crt").toString(),"session",Map.of("baseUrl",base,"token",token,"sessionRef",session.reference(),"enterpriseId",session.enterpriseId(),"purpose","NORMAL","expiresAt",session.expiresAt().toString(),"user",Map.of("id","42","login","prepared.credential.fixture","name","隔离员工","role","EMPLOYEE","state","ACTIVE","version",1)))));
                        java.nio.file.Files.setPosixFilePermissions(input,java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"));
                        var nodeReport=Path.of("target/native-desktop-java-node.json").toAbsolutePath();var nodeLog=Path.of("target/native-desktop-java-node.log").toAbsolutePath();
                        var builder=new ProcessBuilder(System.getProperty("daswork.native.desktop-java.node","node"),"scripts/verify-workbench-native-chat.mjs","--java-refusal")
                            .directory(Path.of("../../../desktop-app").toAbsolutePath().normalize().toFile()).redirectErrorStream(true).redirectOutput(nodeLog.toFile());
                        builder.environment().put("DASWORK_NATIVE_JAVA_CONFIG",input.toString());builder.environment().put("DASWORK_NATIVE_CHAT_REPORT",nodeReport.toString());
                        builder.environment().put("DASWORK_NATIVE_CHAT_FAILURE_SCREENSHOT",Path.of("target/native-desktop-java-failure.png").toAbsolutePath().toString());
                        var child=builder.start();
                        try {assertTrue(child.waitFor(180,TimeUnit.SECONDS),"Owned Electron verifier did not finish");assertEquals(0,child.exitValue(),"Read target/native-desktop-java-node.log for isolated diagnostics");}
                        finally{if(child.isAlive()){child.destroy();if(!child.waitFor(5,TimeUnit.SECONDS))child.destroyForcibly();}}
                        var node=JSON.read(java.nio.file.Files.readString(nodeReport),Map.class);assertEquals(List.of(),node.get("failures"));assertEquals(true,node.get("resourcesClosed"));
                        var observed=JSON.map(((List<?>)node.get("scenarios")).getFirst());String task=observed.get("serverTaskId").toString();assertNotEquals(prepared.task(),task);
                        var original=jdbc.queryForMap("select g.thread_id,g.state,p.admission_profile,p.runtime_reference,p.runtime_version,p.runtime_qualified_at,p.runtime_execution_instance_id,p.business_checked_at,p.credential_id from enterprise_ai_generation g join enterprise_ai_generation_preparation p using(task_id,generation) where g.task_id=?::uuid",task);
                        assertEquals(observed.get("nativeThreadId"),original.get("thread_id"));assertEquals("PREPARED",original.get("state"));assertEquals("TRUSTED_MAIN_V1",original.get("admission_profile"));
                        for(String field:List.of("runtime_reference","runtime_version","runtime_qualified_at"))assertNull(original.get(field));
                        assertNotNull(original.get("business_checked_at"));assertEquals(JSON.map(observed.get("proof")).get("executionInstanceId"),original.get("runtime_execution_instance_id").toString());
                        var credential=jdbc.queryForMap("select state,cleanup_state,native_fingerprint,send_started_at from enterprise_ai_native_credential where id=?::uuid",original.get("credential_id").toString());
                        assertEquals("REVOKED",credential.get("state"));assertEquals("PENDING",credential.get("cleanup_state"));assertNull(credential.get("native_fingerprint"));assertNotNull(credential.get("send_started_at"));
                        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_delivery where credential_id=?::uuid",Long.class,original.get("credential_id").toString()));
                        assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals(0L,count("enterprise_ai_native_turn_activation"));
                        for(String path:List.of("/desktop/ai/instances/registrations","/desktop/ai/tasks","/desktop/ai/tasks/"+task+"/generations","/desktop/ai/tasks/"+task+"/credentials:issue"))assertEquals(1,calls.get("POST "+path).get());
                        assertFalse(calls.keySet().stream().anyMatch(path->path.endsWith("credentials:claim")));
                        var stopped=JSON.map(((List<?>)node.get("scenarios")).get(1));
                        var lifecycle=JSON.map(((List<?>)stopped.get("lifecycles")).getFirst());
                        var intent=JSON.map(lifecycle.get("intent"));String lifecycleId=intent.get("operationId").toString();
                        assertEquals(task,intent.get("taskId"));assertEquals("STOP",intent.get("action"));assertNull(intent.get("nativeTurnId"));assertNull(intent.get("nativeResult"));
                        assertEquals(lifecycle.get("receipt"),((DesktopGenerationLifecycleService)beans.get("lifecycle")).operation(lifecycleId));
                        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_generation_lifecycle_receipt r join enterprise_ai_generation_lifecycle_challenge c using(operation_id) where c.task_id=?::uuid and r.state='ACCEPTED' and c.consumed_at is not null",Long.class,task));
                        assertEquals(true,jdbc.queryForObject("select enterprise_ai_native_generation_is_fenced(?::uuid,1)",Boolean.class,task));
                        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_model_grant_item where model_id=200",Long.class));
                        assertEquals(1,calls.get("FIXTURE MODEL_WITHDRAWAL_BEFORE_STOP").get());assertEquals(1,calls.get("FIXTURE LOST_COMMITTED_LIFECYCLE_ACK").get());
                        String lifecyclePath="/desktop/ai/tasks/"+task+"/generations/1/lifecycle";
                        assertEquals(1,calls.get("POST "+lifecyclePath+"/challenges").get());assertEquals(1,calls.get("POST "+lifecyclePath).get());
                        assertTrue(calls.get("GET /desktop/ai/generation-lifecycle-operations/"+lifecycleId).get()>=1);
                        assertEquals(1,calls.get("POST /desktop/ai/tasks/"+task+"/credentials:revoke").get());
                        assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_attempt\')",String.class));
                        var raw=nativeProxy.execInContainer("cat","/tmp/native-java-observations.json");assertEquals(0,raw.getExitCode());
                        java.nio.file.Files.writeString(Path.of("target/native-desktop-java-observations.json"),raw.getStdout());
                        List<?> requests=JSON.read(raw.getStdout(),List.class);var issues=requests.stream().map(JSON::map).filter(value->"/key/generate".equals(value.get("path"))).toList();
                        assertEquals(Set.of("/user/new","/team/new","/key/generate"),requests.stream().map(JSON::map).filter(value->"POST".equals(value.get("method"))).map(value->value.get("path")).collect(java.util.stream.Collectors.toSet()));
                        assertEquals(1,issues.size());var issue=issues.getFirst();assertEquals(403,issue.get("status"));assertEquals(true,issue.get("premiumTagsRejected"));
                        var sent=JSON.map(issue.get("keySpecification"));assertEquals(binding.ancestorTags(),sent.get("tags"));assertEquals(binding.organizationId(),sent.get("organization_id"));assertEquals(binding.userId(),sent.get("user_id"));assertEquals(binding.teamId(),sent.get("team_id"));
                        assertEquals(List.of("dw-model-200-r1-p2"),sent.get("models"));assertEquals("dw-credential-"+original.get("credential_id"),sent.get("key_alias"));
                        assertEquals(0L,requests.stream().map(JSON::map).filter(value->Set.of("/responses","/v1/responses","/chat/completions","/v1/chat/completions").contains(value.get("path"))).count());
                        var result=new LinkedHashMap<String,Object>();result.put("node",node);result.put("nativeRequests",requests);result.put("javaHttpCalls",calls);result.put("nativeKeyStateBeforeStop","ISSUE_UNKNOWN");result.put("nativeKeyStateAfterStop","REVOKED");result.put("cleanupState","PENDING");result.put("generationFenced",true);result.put("generationState","PREPARED");result.put("lifecycleReceipt",lifecycle.get("receipt"));result.put("nativeImage",image);result.put("policyModuleHashesMatched",7);result.put("nativeLicenseGuardSourcesMatched",3);result.put("paidCalls",0);result.put("licenseChecksUnchanged",true);
                        java.nio.file.Files.writeString(Path.of("target/native-desktop-java.json"),JSON.write(result));
                    });
                }
            }finally{try(var files=java.nio.file.Files.walk(root)){for(var file:files.sorted(Comparator.reverseOrder()).toList())java.nio.file.Files.delete(file);}}
        });
    }
    /** Real Main/native terminal and Java/PG lifecycle; credentials, gateway and Provider remain isolated fixtures. */
    @ParameterizedTest @ValueSource(strings={"success","lost-confirm-ack","wrong-turn","authentication-failure","deadline-before-http","deadline-gateway-silent","deadline-pending-hold"})
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.desktop-java-terminal",matches="true")
    void businessActualMainReportsNativeTerminalToJava(String scenario) throws Exception {
        boolean deadlineCase=scenario.startsWith("deadline-");
        long fixtureMaxActiveMillis="deadline-pending-hold".equals(scenario)?8000L:deadlineCase?20000L:120000L;
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
        var instances=new ExecutionInstanceService(store,main);var limits=new HistoricalTaskExecutionLimitFixture(store,"3",Long.toString(fixtureMaxActiveMillis/1000),"2");
        var policy=new ExecutionAdmissionPolicy("TRUSTED_MAIN_V1");
        var models=new DesktopModelCatalogService(store,main,new ModelGrantPolicy(store,JSON,List.of(value->List.of())),JSON);
        var providers=new DefaultListableBeanFactory();providers.registerSingleton("bindings",keyBindings);providers.registerSingleton("ownership",gatewayOwner);
        var preparation=new HistoricalDesktopGenerationPreparationFixture(store,limits,JSON,providers.getBeanProvider(NativeKeyBindingResolver.class),providers.getBeanProvider(GatewayCredentialOwnership.class));
        var lifecycle=new DesktopGenerationLifecycleService(store,main,instances);
        var beans=Map.<String,Object>of("json",JSON,"instances",instances,"models",models,"tasks",new HistoricalDesktopTaskServiceFixture(store,main,instances,limits),
            "generations",new HistoricalDesktopGenerationServiceFixture(store,main,instances,new HistoricalExecutionAdmissionPolicyFixture("TRUSTED_MAIN_V1"),models,JSON,limits,preparation),"lifecycle",lifecycle,
            "closure",new DesktopGenerationClosureService(store,main,instances));
        var root=java.nio.file.Files.createTempDirectory(Path.of("target").toAbsolutePath(),"native-main-java-terminal-");
        try {
            String token="fixture-session-"+uuid();
            withDesktopJavaHttp(beans,token,false,DesktopTerminalJavaHttpConfiguration.class,(base,calls)->{
                var session=store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()));var input=root.resolve("desktop.json");
                java.nio.file.Files.writeString(input,JSON.write(Map.of("scenario",scenario,"modelId","200","modelRoute","dw-model-200-r1-p2","session",Map.of("baseUrl",base,"token",token,"sessionRef",session.reference(),"enterpriseId",session.enterpriseId(),"purpose","NORMAL","expiresAt",session.expiresAt().toString(),"user",Map.of("id","42","login","prepared.credential.fixture","name","隔离员工","role","EMPLOYEE","state","ACTIVE","version",1)))));
                java.nio.file.Files.setPosixFilePermissions(input,java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"));
                var nodeReport=Path.of("target/native-main-java-terminal-"+scenario+"-node.json").toAbsolutePath();
                var builder=new ProcessBuilder(System.getProperty("daswork.native.desktop-java.node","node"),"scripts/verify-workbench-native-chat.mjs","--scenario",scenario)
                    .directory(Path.of("../../../desktop-app").toAbsolutePath().normalize().toFile()).redirectErrorStream(true)
                    .redirectOutput(Path.of("target/native-main-java-terminal-"+scenario+"-node.log").toAbsolutePath().toFile());
                builder.environment().put("DASWORK_NATIVE_CHAT_JAVA_CONFIG",input.toString());builder.environment().put("DASWORK_NATIVE_CHAT_REPORT",nodeReport.toString());
                builder.environment().put("DASWORK_NATIVE_CHAT_FAILURE_SCREENSHOT",Path.of("target/native-main-java-terminal-"+scenario+"-failure.png").toAbsolutePath().toString());
                var child=builder.start();
                try {assertTrue(child.waitFor(180,TimeUnit.SECONDS),"Owned Electron verifier did not finish");assertEquals(0,child.exitValue(),"Read target/native-main-java-terminal-"+scenario+"-node.log for isolated diagnostics");}
                finally {if(child.isAlive()){child.destroy();if(!child.waitFor(5,TimeUnit.SECONDS))child.destroyForcibly();}}
                var node=JSON.read(java.nio.file.Files.readString(nodeReport),Map.class);assertEquals(List.of(),node.get("failures"));assertEquals(true,node.get("resourcesClosed"));assertEquals(1,node.get("executionNativeProcessCount"));assertTrue(((Number)node.get("ownedNativeProcesses")).intValue()>=((Number)node.get("executionNativeProcessCount")).intValue());
                var observed=JSON.map(((List<?>)node.get("scenarios")).getFirst());assertEquals(true,observed.get("javaControl"));
                String task=observed.get("serverTaskId").toString();assertNotEquals(prepared.task(),task);
                var source=jdbc.queryForMap("select g.thread_id,g.native_turn_id,g.state,p.operation_id,p.admission_profile,p.runtime_reference,p.runtime_version,p.runtime_qualified_at,p.runtime_execution_instance_id,p.business_checked_at,p.credential_id from enterprise_ai_generation g join enterprise_ai_generation_preparation p using(task_id,generation) where g.task_id=?::uuid",task);
                assertEquals(observed.get("nativeThreadId"),source.get("thread_id"));assertNull(source.get("native_turn_id"));assertEquals("PREPARED",source.get("state"));assertEquals("TRUSTED_MAIN_V1",source.get("admission_profile"));
                for(String field:List.of("runtime_reference","runtime_version","runtime_qualified_at"))assertNull(source.get(field));assertNotNull(source.get("business_checked_at"));
                assertEquals(JSON.map(observed.get("proof")).get("executionInstanceId"),source.get("runtime_execution_instance_id").toString());
                var credential=jdbc.queryForMap("select state,native_fingerprint,send_started_at from enterprise_ai_native_credential where id=?::uuid",source.get("credential_id").toString());
                assertEquals("ISSUING",credential.get("state"));assertNull(credential.get("native_fingerprint"));assertNull(credential.get("send_started_at"));
                assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_delivery where credential_id=?::uuid",Long.class,source.get("credential_id").toString()));
                assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals(0L,count("enterprise_ai_native_turn_activation"));assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_attempt\')",String.class));
                for(String path:List.of("/desktop/ai/instances/registrations","/desktop/ai/tasks","/desktop/ai/tasks/"+task+"/generations"))assertEquals(1,calls.get("POST "+path).get());
                assertFalse(calls.keySet().stream().anyMatch(path->path.contains("credential")||path.contains("native-request-holds")),"Fixture credentials and holds must not masquerade as Java execution");
                var reports=(List<?>)observed.get("lifecycles");boolean terminal=!deadlineCase && !"wrong-turn".equals(scenario);
                assertEquals(terminal,jdbc.queryForObject("select enterprise_ai_native_generation_is_fenced(?::uuid,1)",Boolean.class,task));
                long acceptedLifecycles=0,rejectedLifecycles=0;
                if(terminal){
                    boolean authenticationFailure="authentication-failure".equals(scenario);
                    int expectedActions=authenticationFailure?2:1;assertEquals(expectedActions,reports.size());
                    var actions=new HashSet<String>();var operationIds=new HashSet<String>();
                    for(var value:reports){
                        var report=JSON.map(value);var intent=JSON.map(report.get("intent"));var result=JSON.map(report.get("receipt"));
                        String action=intent.get("action").toString(),operationId=intent.get("operationId").toString();
                        assertTrue(actions.add(action),"Each lifecycle action must retain its single original operation");assertTrue(operationIds.add(operationId));
                        assertEquals(observed.get("nativeTurnId"),intent.get("nativeTurnId"));assertEquals(source.get("operation_id").toString(),intent.get("preparationOperationId"));
                        assertEquals(operationId,result.get("operationId"));assertEquals(action,result.get("action"));assertEquals(result,lifecycle.operation(operationId));
                        if("STOP".equals(action)){assertTrue(authenticationFailure);assertNull(intent.get("nativeResult"));assertNull(result.get("nativeResult"));assertNull(result.get("nativeResultSource"));}
                        else {assertEquals("NATIVE_TERMINAL",action);assertEquals(observed.get("nativeState"),intent.get("nativeResult"));assertEquals(intent.get("nativeResult"),result.get("nativeResult"));assertEquals("MAIN_REPORT",result.get("nativeResultSource"));}
                        assertEquals("UNCONFIRMED",result.get("taskClosureState"));assertEquals("UNKNOWN",result.get("upstreamStopState"));assertEquals("UNKNOWN",result.get("costSettlementState"));
                        assertEquals(false,result.get("executionAuthorized"));assertEquals(false,result.get("runtimeQualified"));
                        if("ACCEPTED".equals(result.get("state"))){acceptedLifecycles++;assertNull(result.get("errorCode"));assertEquals(true,result.get("fenceRecorded"));}
                        else {assertTrue(authenticationFailure);assertEquals("REJECTED",result.get("state"));assertEquals("LIFECYCLE_ALREADY_RECORDED",result.get("errorCode"));assertEquals(false,result.get("fenceRecorded"));rejectedLifecycles++;}
                        assertTrue(calls.get("GET /desktop/ai/generation-lifecycle-operations/"+operationId).get()>=1);
                    }
                    assertEquals(authenticationFailure?Set.of("NATIVE_TERMINAL","STOP"):Set.of("NATIVE_TERMINAL"),actions);assertTrue(acceptedLifecycles>=1);
                    String path="/desktop/ai/tasks/"+task+"/generations/1/lifecycle";
                    assertEquals(expectedActions,calls.get("POST "+path+"/challenges").get());assertEquals(expectedActions,calls.get("POST "+path).get());
                    assertEquals(acceptedLifecycles,jdbc.queryForObject("select count(*) from enterprise_audit where action='FENCE_DESKTOP_GENERATION' and object_id=?",Long.class,task));
                    assertEquals(rejectedLifecycles,jdbc.queryForObject("select count(*) from enterprise_audit where action='REJECT_GENERATION_LIFECYCLE' and object_id=?",Long.class,task));
                    if(authenticationFailure){
                        var stats=JSON.map(observed.get("stats"));assertEquals(0,stats.get("upstreamCalls"));assertEquals(0,stats.get("confirmationPosts"));assertEquals(1,stats.get("cleanupPosts"));
                        assertNull(observed.get("activityEvidence"));assertNull(observed.get("activitySnapshot"));assertEquals("LOCAL_FIXTURE_ONLY",observed.get("cleanupProjection"));
                        var cleanups=(List<?>)observed.get("credentialCleanups");assertEquals(1,cleanups.size());var cleanup=JSON.map(cleanups.getFirst());
                        assertEquals(JSON.map(observed.get("chatStop")).get("cleanupOperationId"),JSON.map(cleanup.get("intent")).get("operationId"));
                        var cleanupReceipt=JSON.map(cleanup.get("receipt"));assertEquals("ACCEPTED",cleanupReceipt.get("state"));assertEquals(false,cleanupReceipt.get("executionAuthorized"));
                        var localCredential=JSON.map(cleanupReceipt.get("credential"));assertEquals("REVOKED",localCredential.get("state"));assertEquals("PENDING",localCredential.get("cleanupState"));
                    }
                }else {assertEquals("UNKNOWN",observed.get("nativeState"));assertTrue(reports.isEmpty());assertFalse(calls.keySet().stream().anyMatch(path->path.contains("lifecycle")));}
                assertEquals(acceptedLifecycles,jdbc.queryForObject("select count(*) from enterprise_ai_generation_lifecycle_receipt r join enterprise_ai_generation_lifecycle_challenge c using(operation_id) where c.task_id=?::uuid and r.state='ACCEPTED' and c.consumed_at is not null",Long.class,task));
                assertEquals(rejectedLifecycles,jdbc.queryForObject("select count(*) from enterprise_ai_generation_lifecycle_receipt r join enterprise_ai_generation_lifecycle_challenge c using(operation_id) where c.task_id=?::uuid and r.state='REJECTED' and c.consumed_at is not null",Long.class,task));
                var closures=(List<?>)observed.get("closures");boolean completeText=List.of("success","lost-confirm-ack").contains(scenario);
                assertEquals(completeText?1:0,closures.size());
                assertEquals(completeText?1L:0L,jdbc.queryForObject("select count(*) from enterprise_ai_generation_closure_receipt r join enterprise_ai_generation_closure_challenge c using(operation_id) where c.task_id=?::uuid and r.state='REJECTED' and r.error_code='CLOSURE_SOURCE_UNAVAILABLE' and c.consumed_at is not null",Long.class,task));
                if(completeText){
                    var closure=JSON.map(closures.getFirst());var intent=JSON.map(closure.get("intent"));var result=JSON.map(closure.get("receipt"));
                    assertEquals(observed.get("activityEvidence"),intent.get("activityEvidence"));assertEquals(observed.get("nativeTurnId"),intent.get("nativeTurnId"));
                    assertEquals("2",intent.get("expectedVersion"));assertEquals("REJECTED",result.get("state"));assertEquals("CLOSURE_SOURCE_UNAVAILABLE",result.get("errorCode"));
                    assertEquals("UNCONFIRMED",result.get("taskClosureState"));assertNull(result.get("closedAt"));assertEquals("UNKNOWN",result.get("costSettlementState"));
                    String path="/desktop/ai/tasks/"+task+"/generations/1/closure";
                    assertEquals(1,calls.get("POST "+path+"/challenges").get());assertEquals(1,calls.get("POST "+path).get());assertTrue(calls.get("GET /desktop/ai/generation-closure-operations/"+intent.get("operationId")).get()>=1);
                    assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_audit where action='REJECT_GENERATION_CLOSURE' and object_id=?",Long.class,task));
                }else assertFalse(calls.keySet().stream().anyMatch(path->path.contains("closure")));
                assertEquals("OPEN",jdbc.queryForObject("select state from enterprise_ai_task_generation_clock where task_id=?::uuid and generation=1",String.class,task));
                assertEquals(terminal?("authentication-failure".equals(scenario)?"FAILED":"COMPLETED"):"UNKNOWN",observed.get("nativeState"));
                assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_model_grant_item where model_id=200",Long.class));
                assertEquals("READY",jdbc.queryForObject("select state from enterprise_ai_task where id=?::uuid",String.class,task));
                assertEquals(1,calls.get("GET /desktop/ai/tasks/"+task+"/execution-deadline").get());
                var clock=limits.snapshot(task);
                assertEquals(fixtureMaxActiveMillis,clock.limits().maxActiveMillis());
                if(deadlineCase){
                    assertTrue(clock.activeTimeUpperBoundMillis()>=fixtureMaxActiveMillis,"Actual PG clock must have elapsed; no test clock replacement");
                    var stop=JSON.map(observed.get("deadlineStopEvidence"));assertEquals(true,stop.get("beforeFixtureShutdown"));
                    assertEquals(true,stop.get("executionNativeProcessesStopped"));
                    assertEquals(0,JSON.map(observed.get("stats")).get("upstreamCalls"));
                    assertEquals("TASK_ACTIVE_TIME_LIMIT_EXCEEDED",assertThrows(EnterpriseException.class,()->((DesktopTaskService)beans.get("tasks")).executionDeadline(task)).code());
                }
                var result=new LinkedHashMap<String,Object>();result.put("frozenTaskMaxActiveMillis",clock.limits().maxActiveMillis());result.put("actualPgActiveTimeMillis",clock.activeTimeUpperBoundMillis());result.put("clockState","OPEN");result.put("providerStopState","UNKNOWN");result.put("feeSettlementState","UNKNOWN");result.put("node",node);result.put("javaHttpCalls",calls);result.put("javaTaskState","READY");result.put("javaGenerationState","PREPARED");result.put("javaCredentialState","ISSUING");result.put("javaNativeTurnId",null);result.put("generationFenced",terminal);result.put("javaHoldAndActivationCount",0);result.put("paidCalls",0);
                java.nio.file.Files.writeString(Path.of("target/native-main-java-terminal-"+scenario+".json"),JSON.write(result));
            });
        }finally {try(var files=java.nio.file.Files.walk(root)){for(var file:files.sorted(Comparator.reverseOrder()).toList())java.nio.file.Files.delete(file);}}
    }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.web.servlet.config.annotation.EnableWebMvc
    @org.springframework.context.annotation.Import({ExecutionInstanceController.class,DesktopModelCatalogController.class,HistoricalDesktopTaskControllerFixture.class,HistoricalDesktopGenerationControllerFixture.class,DesktopGenerationLifecycleController.class,DesktopGenerationClosureController.class,EnterpriseGateConfig.Errors.class})
    static class DesktopTerminalJavaHttpConfiguration { }
    @FunctionalInterface private interface DesktopJavaAction {void run(String base,Map<String,AtomicInteger> calls) throws Exception;}
    private void withDesktopJavaHttp(Map<String,Object> beans,String token,boolean lifecycleFaults,DesktopJavaAction action) throws Exception {
        withDesktopJavaHttp(beans,token,lifecycleFaults,DesktopJavaHttpConfiguration.class,action);
    }
    private void withDesktopJavaHttp(Map<String,Object> beans,String token,boolean lifecycleFaults,Class<?> configuration,DesktopJavaAction action) throws Exception {
        var application=new org.springframework.web.context.support.AnnotationConfigWebApplicationContext();
        application.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("desktop-java-fixture",Map.of("enterprise.enabled","true","enterprise.ai.gateway.enabled","true")));
        application.addBeanFactoryPostProcessor(factory->beans.forEach(factory::registerSingleton));application.register(configuration);
        var calls=new ConcurrentHashMap<String,AtomicInteger>();var factory=new org.springframework.boot.jetty.servlet.JettyServletWebServerFactory();factory.setPort(0);factory.setAddress(java.net.InetAddress.getLoopbackAddress());
        var server=factory.getWebServer(context->{
            application.setServletContext(context);var servlet=context.addServlet("desktop-java",new org.springframework.web.servlet.DispatcherServlet(application));servlet.setLoadOnStartup(1);servlet.addMapping("/");
            var filter=context.addFilter("explicit-login-fixture",new org.springframework.web.filter.OncePerRequestFilter(){
                @Override protected void doFilterInternal(jakarta.servlet.http.HttpServletRequest request,jakarta.servlet.http.HttpServletResponse response,jakarta.servlet.FilterChain chain) throws jakarta.servlet.ServletException,java.io.IOException {
                    if(!("Bearer "+token).equals(request.getHeader("Authorization"))||!request.getServletPath().startsWith("/desktop/ai/")){response.setStatus(401);return;}
                    String path=request.getServletPath();boolean post="POST".equals(request.getMethod());
                    calls.computeIfAbsent(request.getMethod()+" "+path,ignored->new AtomicInteger()).incrementAndGet();
                    if(lifecycleFaults&&post&&path.endsWith("/lifecycle/challenges")){
                        assertEquals(1,calls.computeIfAbsent("FIXTURE MODEL_WITHDRAWAL_BEFORE_STOP",ignored->new AtomicInteger()).incrementAndGet());
                        assertEquals(1,jdbc.update("delete from enterprise_ai_model_grant_item where model_id=200"));
                    }
                    if(lifecycleFaults&&post&&path.endsWith("/lifecycle")){
                        // Test transport fault only: Java verifies and commits before its successful response is suppressed.
                        var buffered=new org.springframework.web.util.ContentCachingResponseWrapper(response);chain.doFilter(request,buffered);
                        assertEquals(200,buffered.getStatus());assertEquals(1,calls.computeIfAbsent("FIXTURE LOST_COMMITTED_LIFECYCLE_ACK",ignored->new AtomicInteger()).incrementAndGet());
                        response.reset();response.setStatus(503);response.setHeader("Cache-Control","no-store");response.setContentType("application/json");
                        response.getWriter().write("{\"code\":503,\"msg\":\"EXPLICIT_POST_COMMIT_TRANSPORT_FAULT\",\"data\":null}");return;
                    }
                    chain.doFilter(request,response);
                }});filter.addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST),false,"/*");
        });
        try{server.start();action.run("http://127.0.0.1:"+server.getPort(),calls);}finally{server.stop();application.close();}
    }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.web.servlet.config.annotation.EnableWebMvc
    @org.springframework.context.annotation.Import({ExecutionInstanceController.class,DesktopModelCatalogController.class,HistoricalDesktopTaskControllerFixture.class,HistoricalDesktopGenerationControllerFixture.class,HistoricalDesktopCredentialControllerFixture.class,NativeThreadBootstrapController.class,HistoricalDesktopRequestHoldControllerFixture.class,DesktopGenerationLifecycleController.class,DesktopCredentialCleanupController.class,EnterpriseGateConfig.Errors.class})
    static class DesktopJavaHttpConfiguration { }

    @FunctionalInterface private interface HoldHttpAction {void run(java.net.http.HttpClient client,String base) throws Exception;}
    private void withHoldHttp(HoldHttpAction action) throws Exception {
        withHoldHttp(action,registrationStore(),atomicAdmission().store());
    }
    private void withHoldHttp(HoldHttpAction action,HistoricalNativeRequestRegistrationFixture registrations,HistoricalNativeRequestAdmissionFixture admissions) throws Exception {
        var transport=new GatewayTlsTransport("127.0.0.1",0,tls.server.toString(),tls.password,tls.trust.toString(),tls.password);
        var application=new org.springframework.web.context.support.AnnotationConfigWebApplicationContext();
        application.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("hold-http-fixture",Map.of("enterprise.enabled","true","enterprise.ai.gateway.enabled","true")));
        application.addBeanFactoryPostProcessor(beans->{beans.registerSingleton("holdStore",holds);beans.registerSingleton("holdJson",JSON);beans.registerSingleton("registrations",registrations);beans.registerSingleton("admissions",admissions);});
        application.register(HoldHttpConfiguration.class);
        var factory=new org.springframework.boot.jetty.servlet.JettyServletWebServerFactory();factory.setPort(0);factory.setAddress(java.net.InetAddress.getLoopbackAddress());factory.addServerCustomizers(transport::install);
        var server=factory.getWebServer(context->{
            application.setServletContext(context);var servlet=context.addServlet("hold-http",new org.springframework.web.servlet.DispatcherServlet(application));servlet.setLoadOnStartup(1);servlet.addMapping("/");
            var filter=context.addFilter("hold-mtls",new GatewayServiceFilter(transport,identities));filter.setAsyncSupported(true);filter.addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST),false,"/*");
        });
        try{server.start();var client=tls.client("worker");String base="https://localhost:"+transport.localPort()+"/enterprise/internal/ai/native-request-holds";
            action.run(client,base);
        }finally{server.stop();application.close();}
    }
    private Map<String,Object> holdHttp(java.net.http.HttpClient client,String url,String method,String body) throws Exception {
        var request=java.net.http.HttpRequest.newBuilder(java.net.URI.create(url)).timeout(Duration.ofSeconds(10)).header("Content-Type","application/json")
            .method(method,body==null?java.net.http.HttpRequest.BodyPublishers.noBody():java.net.http.HttpRequest.BodyPublishers.ofString(body)).build();
        var response=client.send(request,java.net.http.HttpResponse.BodyHandlers.ofString());assertEquals(200,response.statusCode(),response.body());assertEquals("no-store",response.headers().firstValue("cache-control").orElseThrow());
        return JSON.map(JSON.read(response.body(),Map.class).get("data"));
    }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.web.servlet.config.annotation.EnableWebMvc
    @org.springframework.context.annotation.Import({HistoricalGatewayRequestHoldControllerFixture.class,HistoricalGatewayRequestRegistrationControllerFixture.class,EnterpriseGateConfig.Errors.class})
    static class HoldHttpConfiguration { }
    private DesktopGenerationLifecycleService lifecycle(){
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
        return new DesktopGenerationLifecycleService(store,main,new ExecutionInstanceService(store,main));
    }
    private DesktopGenerationLifecycleProof.Intent lifecycleIntent(String action,String turn,String result){
        String generation=jdbc.queryForObject("select generation::text from enterprise_ai_task_execution_pointer where task_id=?::uuid",String.class,prepared.task());
        return new DesktopGenerationLifecycleProof.Intent(1,uuid(),prepared.task(),generation,
            jdbc.queryForObject("select operation_id::text from enterprise_ai_generation_preparation where task_id=?::uuid and generation=?",String.class,prepared.task(),Long.parseLong(generation)),prepared.instance(),
            jdbc.queryForObject("select native_thread_id from enterprise_ai_task_execution_pointer where task_id=?::uuid",String.class,prepared.task()),turn,action,result);
    }
    private String signLifecycle(Map<String,Object> c,KeyPair key){try{var signer=Signature.getInstance("Ed25519");signer.initSign(key.getPrivate());signer.update(DesktopGenerationLifecycleProof.payload(c.get("taskId").toString(),c.get("generation").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString()));return Base64.getEncoder().encodeToString(signer.sign());}catch(GeneralSecurityException failure){throw new AssertionError(failure);}}
    private Map<String,Object> recordLifecycle(DesktopGenerationLifecycleService service,DesktopGenerationLifecycleProof.Intent input){var c=service.challenge(input);return service.record(input,c.get("challengeId").toString(),signLifecycle(c,signingKey));}
    @Test void businessLifecycleStopBeforeConfirmationCancelsHoldAndRejectsLaterCalls(){
        var held=observe("turn-fixture");var service=lifecycle();var input=lifecycleIntent("STOP",null,null);var original=recordLifecycle(service,input);
        assertEquals("ACCEPTED",original.get("state"));assertEquals(true,original.get("fenceRecorded"));assertEquals("CANCELLED",holds.get(principal,held.id()).state());
        assertThrows(EnterpriseException.class,()->confirm(held));assertEquals("NATIVE_GENERATION_FENCED",assertThrows(EnterpriseException.class,()->observe("turn-fixture")).code());
        assertEquals(original,lifecycle().operation(input.operationId()));
        assertEquals("PREPARED",generation());assertEquals(0L,count("enterprise_ai_native_turn_activation"));assertEquals(1L,count("enterprise_ai_native_request_hold"));
    }
    @Test void businessLifecycleStopAfterClaimKeepsUnknownSendAndConsumedLimit(){
        var held=observe("turn-fixture");confirm(held);assertTrue(holds.claim(principal,held.id()).maySend());var limits=new HistoricalTaskExecutionLimitFixture(store,"3","120","2");var before=limits.snapshot(prepared.task());
        var result=recordLifecycle(lifecycle(),lifecycleIntent("STOP","turn-fixture",null));assertEquals("UNKNOWN",holds.get(principal,held.id()).state());assertFalse(holds.claim(principal,held.id()).maySend());
        assertEquals(before.consumedCalls(),limits.snapshot(prepared.task()).consumedCalls());assertEquals(1,limits.snapshot(prepared.task()).unresolvedConsumedCalls());
        holds.finish(principal,held.id(),true);assertEquals("UPSTREAM_FINISHED",holds.get(principal,held.id()).state());assertEquals(1,limits.snapshot(prepared.task()).unresolvedConsumedCalls());
        assertEquals("UNKNOWN",result.get("upstreamStopState"));assertEquals("UNKNOWN",result.get("costSettlementState"));assertEquals("RUNNING",generation());
        assertEquals("NATIVE_GENERATION_FENCED",assertThrows(EnterpriseException.class,()->observe("turn-fixture")).code());
    }
    @Test void businessLifecycleTerminalRemainsMainReportWithoutTaskClosure(){
        var held=observe("turn-fixture");confirm(held);var result=recordLifecycle(lifecycle(),lifecycleIntent("NATIVE_TERMINAL","turn-fixture","COMPLETED"));
        assertEquals("COMPLETED",result.get("nativeResult"));assertEquals("MAIN_REPORT",result.get("nativeResultSource"));assertEquals(false,result.get("runtimeQualified"));
        assertEquals("UNCONFIRMED",result.get("taskClosureState"));assertEquals("UNKNOWN",result.get("costSettlementState"));assertEquals("RUNNING",generation());assertEquals("CANCELLED",holds.get(principal,held.id()).state());
        assertEquals("RUNNING",jdbc.queryForObject("select state from enterprise_ai_task where id=?::uuid",String.class,prepared.task()));assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_generation where task_id=?::uuid",Long.class,prepared.task()));
    }
    @Test void businessLifecycleUnactivatedNativeFailureCanBeReportedWithoutInventingActivation(){
        var result=recordLifecycle(lifecycle(),lifecycleIntent("NATIVE_TERMINAL","actual-main-reported-failed-turn","FAILED"));
        assertEquals("MAIN_REPORT",result.get("nativeResultSource"));assertEquals("FAILED",result.get("nativeResult"));assertEquals("PREPARED",generation());assertEquals(0L,count("enterprise_ai_native_turn_activation"));assertTrue(jdbc.queryForObject("select native_turn_id is null from enterprise_ai_generation where task_id=?::uuid",Boolean.class,prepared.task()));
    }
    @Test void businessLifecycleWrongTurnAndOriginalSourceHaveImmutableRejection(){
        var held=observe("turn-fixture");confirm(held);var service=lifecycle();var wrong=lifecycleIntent("NATIVE_TERMINAL","wrong-turn","COMPLETED");
        assertEquals("LIFECYCLE_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->recordLifecycle(service,wrong)).code());assertEquals("REJECTED",service.operation(wrong.operationId()).get("state"));assertEquals(false,service.operation(wrong.operationId()).get("fenceRecorded"));assertEquals("CONFIRMED",holds.get(principal,held.id()).state());
        var base=lifecycleIntent("STOP",null,null);var bad=new DesktopGenerationLifecycleProof.Intent(1,base.operationId(),base.taskId(),"2",base.preparationOperationId(),base.executionInstanceId(),base.nativeThreadId(),null,"STOP",null);
        assertEquals("LIFECYCLE_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->recordLifecycle(service,bad)).code());assertEquals(false,jdbc.queryForObject("select enterprise_ai_native_generation_is_fenced(?::uuid,1)",Boolean.class,prepared.task()));
    }
    @Test void businessLifecycleSignatureReplayCannotReplaceNativeResult() throws Exception {
        var service=lifecycle();var input=lifecycleIntent("NATIVE_TERMINAL","turn-fixture","INTERRUPTED");var c=service.challenge(input);String id=c.get("challengeId").toString();
        assertEquals("INSTANCE_PROOF_INVALID",assertThrows(EnterpriseException.class,()->service.record(input,id,signLifecycle(c,KeyPairGenerator.getInstance("Ed25519").generateKeyPair()))).code());assertEquals(0L,count("enterprise_ai_generation_lifecycle_receipt"));
        var result=service.record(input,id,signLifecycle(c,signingKey));assertEquals("LIFECYCLE_SIGNATURE_REPLAYED",assertThrows(EnterpriseException.class,()->service.record(input,id,signLifecycle(c,signingKey))).code());
        var replacement=lifecycleIntent("NATIVE_TERMINAL","turn-fixture","COMPLETED");assertEquals("LIFECYCLE_ALREADY_RECORDED",assertThrows(EnterpriseException.class,()->recordLifecycle(service,replacement)).code());assertEquals(result,service.operation(input.operationId()));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_generation_lifecycle_receipt where operation_id=?::uuid",input.operationId()));
    }
    @Test void businessLifecycleAuditFailureRollsBackReceiptConsumptionFenceAndHolds(){
        var held=observe("turn-fixture");var service=lifecycle();var input=lifecycleIntent("STOP",null,null);var c=service.challenge(input);
        jdbc.execute("create function lifecycle_audit_failure() returns trigger language plpgsql as $$begin raise exception 'injected lifecycle audit failure';end$$");
        jdbc.execute("create trigger lifecycle_audit_failure before insert on enterprise_audit for each row execute function lifecycle_audit_failure()");
        try{assertThrows(DataAccessException.class,()->service.record(input,c.get("challengeId").toString(),signLifecycle(c,signingKey)));}finally{jdbc.execute("drop trigger lifecycle_audit_failure on enterprise_audit");jdbc.execute("drop function lifecycle_audit_failure()");}
        assertEquals(0L,count("enterprise_ai_generation_lifecycle_receipt"));assertTrue(jdbc.queryForObject("select consumed_at is null from enterprise_ai_generation_lifecycle_challenge where operation_id=?::uuid",Boolean.class,input.operationId()));assertEquals("HELD",holds.get(principal,held.id()).state());recordLifecycle(service,input);
    }
    @Test void businessLifecycleStopSurvivesModelRevocationAndStillPermitsCleanup(){
        var held=observe("turn-fixture");jdbc.update("delete from enterprise_ai_model_grant_item where subject_type='ENTERPRISE'");recordLifecycle(lifecycle(),lifecycleIntent("STOP",null,null));assertEquals("CANCELLED",holds.get(principal,held.id()).state());
        assertThrows(DataAccessException.class,()->store.tx(()->{jdbc.update("update enterprise_ai_native_credential set version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;}));
        store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='REVOKED',cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;});
        assertEquals("PENDING",jdbc.queryForObject("select cleanup_state from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));
        assertThrows(DataAccessException.class,()->store.tx(()->{jdbc.update("update enterprise_ai_native_delivery set version=version+1 where id=?::uuid",prepared.delivery());deliveryEvent();return null;}));
    }
    @Test void businessLifecycleConcurrentStopAndClaimCannotReopenSend() throws Exception {
        var held=observe("turn-fixture");confirm(held);var service=lifecycle();var input=lifecycleIntent("STOP",null,null);var c=service.challenge(input);var barrier=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)){
            var stop=pool.submit(()->{barrier.await();return service.record(input,c.get("challengeId").toString(),signLifecycle(c,signingKey));});
            var claim=pool.submit(()->{barrier.await();return holds.claim(principal,held.id());});barrier.countDown();assertEquals("ACCEPTED",stop.get(20,TimeUnit.SECONDS).get("state"));var send=claim.get(20,TimeUnit.SECONDS);
            assertEquals(send.maySend()?"UNKNOWN":"CANCELLED",holds.get(principal,held.id()).state());assertFalse(holds.claim(principal,held.id()).maySend());assertEquals("NATIVE_GENERATION_FENCED",assertThrows(EnterpriseException.class,()->observe("turn-fixture")).code());
        }
    }
    @Test void businessLifecycleHttpBindsPathAndReturnsOnlyOriginalMetadata() throws Exception {
        var service=lifecycle();var controller=new DesktopGenerationLifecycleController(service,JSON);
        var mvc=org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup(controller).setControllerAdvice(new EnterpriseGateConfig.Errors()).build();
        var input=lifecycleIntent("STOP",null,null);String path=DesktopGenerationLifecycleProof.path(input.taskId(),input.generation());
        var challenge=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path+"/challenges").contentType("application/json").content(JSON.write(input))).andReturn().getResponse();assertEquals(200,challenge.getStatus(),challenge.getContentAsString());
        var c=JSON.map(JSON.read(challenge.getContentAsString(),Map.class).get("data"));var signed=new DesktopGenerationLifecycleController.Signed(input,c.get("challengeId").toString(),signLifecycle(c,signingKey));
        var wrong=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path.replace("/1/lifecycle","/2/lifecycle")).contentType("application/json").content(JSON.write(signed))).andReturn().getResponse();assertEquals(400,wrong.getStatus());assertEquals(0L,count("enterprise_ai_generation_lifecycle_receipt"));
        var result=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path).contentType("application/json").content(JSON.write(signed))).andReturn().getResponse();assertEquals(200,result.getStatus(),result.getContentAsString());
        var recovered=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/desktop/ai/generation-lifecycle-operations/"+input.operationId())).andReturn().getResponse();assertEquals(200,recovered.getStatus());assertEquals(result.getContentAsString(),recovered.getContentAsString());assertFalse(recovered.getContentAsString().contains("publicKey"));assertFalse(recovered.getContentAsString().contains("signature"));
    }
    @Test void businessLifecycleLostSessionCannotConsumeOriginalSignature(){
        var service=lifecycle();var input=lifecycleIntent("STOP",null,null);var c=service.challenge(input);jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
        assertThrows(EnterpriseException.class,()->service.record(input,c.get("challengeId").toString(),signLifecycle(c,signingKey)));assertEquals(0L,count("enterprise_ai_generation_lifecycle_receipt"));assertTrue(jdbc.queryForObject("select consumed_at is null from enterprise_ai_generation_lifecycle_challenge where operation_id=?::uuid",Boolean.class,input.operationId()));
    }
    @Test void businessLifecycleConsumedSignatureRequiresReceiptAndCannotReusePreparationOperation(){
        var service=lifecycle();var input=lifecycleIntent("STOP",null,null);service.challenge(input);
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_generation_lifecycle_challenge set consumed_at=clock_timestamp() where operation_id=?::uuid",input.operationId()));assertTrue(jdbc.queryForObject("select consumed_at is null from enterprise_ai_generation_lifecycle_challenge where operation_id=?::uuid",Boolean.class,input.operationId()));
        var collision=new DesktopGenerationLifecycleProof.Intent(1,input.preparationOperationId(),input.taskId(),input.generation(),input.preparationOperationId(),input.executionInstanceId(),input.nativeThreadId(),null,"STOP",null);assertEquals("LIFECYCLE_OPERATION_CONFLICT",assertThrows(EnterpriseException.class,()->service.challenge(collision)).code());
    }
    @Test void businessLifecycleUnsentCredentialCannotStartPhysicalIssueAfterStop(){
        assertEquals("ISSUING",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));recordLifecycle(lifecycle(),lifecycleIntent("STOP",null,null));
        var failure=assertThrows(DataAccessException.class,()->store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;}));assertTrue(failure.getMessage().contains("NATIVE_GENERATION_FENCED"),failure.getMessage());
        assertTrue(jdbc.queryForObject("select state='ISSUING' and send_started_at is null and native_fingerprint is null and version=1 from enterprise_ai_native_credential where id=?::uuid",Boolean.class,prepared.credential()));
        store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='REVOKED',cleanup_state='CONFIRMED',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;});assertEquals("REVOKED",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));
    }
    @Test void businessLifecycleProductionAuthorityRejectsNewAuthenticatedRequestsAfterStop(){
        businessAuthority();var held=businessObserve(uuid());assertNull(held.owner().processGeneration());confirm(held);recordLifecycle(lifecycle(),lifecycleIntent("STOP",null,null));
        assertEquals("CANCELLED",holds.get(principal,held.id()).state());assertFalse(holds.claim(principal,held.id()).maySend());assertEquals("NATIVE_GENERATION_FENCED",assertThrows(EnterpriseException.class,()->businessObserve(uuid())).code());
    }
    /** Original PG sources are real. The Main text-activity digest below is an explicit server-contract fixture. */
    private DesktopGenerationClosureService closure(){
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
        return new DesktopGenerationClosureService(store,main,new ExecutionInstanceService(store,main));
    }
    private DesktopGenerationClosureProof.Intent closureIntent(Map<String,Object> terminal){
        String thread=terminal.get("nativeThreadId").toString(),turn=terminal.get("nativeTurnId").toString(),result=terminal.get("nativeResult").toString();
        return new DesktopGenerationClosureProof.Intent(1,uuid(),prepared.task(),terminal.get("generation").toString(),jdbc.queryForObject("select version::text from enterprise_ai_task where id=?::uuid",String.class,prepared.task()),
            terminal.get("preparationOperationId").toString(),terminal.get("operationId").toString(),prepared.instance(),thread,turn,result,
            new DesktopGenerationClosureProof.Activity(1,"MAIN_NATIVE_TEXT_ACTIVITY_V1",thread,turn,result,2,2,"a".repeat(64)));
    }
    private String signClosure(Map<String,Object> c,KeyPair key){try{var signer=Signature.getInstance("Ed25519");signer.initSign(key.getPrivate());signer.update(DesktopGenerationClosureProof.payload(c.get("taskId").toString(),c.get("generation").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString()));return Base64.getEncoder().encodeToString(signer.sign());}catch(GeneralSecurityException failure){throw new AssertionError(failure);}}
    private Map<String,Object> recordClosure(DesktopGenerationClosureService service,DesktopGenerationClosureProof.Intent input){var c=service.challenge(input);return service.record(input,c.get("challengeId").toString(),signClosure(c,signingKey));}
    private Map<String,Object> closureTerminal(String result,boolean send,boolean finish){
        businessAuthority();var h=businessObserve(uuid());confirm(h);if(send)assertTrue(holds.claim(principal,h.id()).maySend());if(finish)holds.finish(principal,h.id(),true);
        return recordLifecycle(lifecycle(),lifecycleIntent("NATIVE_TERMINAL",h.nativeTurnId(),result));
    }
    @Test void businessClosureFreezesOriginalClockButRetainsEveryCallAndUnknownFee(){
        var terminal=closureTerminal("COMPLETED",true,true);var input=closureIntent(terminal);var limits=new HistoricalTaskExecutionLimitFixture(store,"3","120","2");var before=limits.snapshot(prepared.task());
        var service=closure();var original=recordClosure(service,input);assertEquals("ACCEPTED",original.get("state"));assertEquals("CLOSED",original.get("generationClosureState"));assertEquals("CLOSED",original.get("taskClosureState"));assertEquals("4",original.get("version"));
        assertEquals("CLOSED",generation());assertEquals("CLOSED",jdbc.queryForObject("select state from enterprise_ai_task where id=?::uuid",String.class,prepared.task()));assertEquals(1L,count("enterprise_ai_native_turn_activation"));
        assertEquals(original.get("closedAt"),jdbc.queryForObject("select closed_at from enterprise_ai_task_generation_clock where task_id=?::uuid",Timestamp.class,prepared.task()).toInstant().toString());
        var after=limits.snapshot(prepared.task());jdbc.execute("select pg_sleep(0.025)");assertEquals(after.activeTimeUpperBoundMillis(),limits.snapshot(prepared.task()).activeTimeUpperBoundMillis());assertTrue(after.activeTimeUpperBoundMillis()>=before.activeTimeUpperBoundMillis());
        assertEquals(before.limits(),after.limits());assertEquals(1,after.consumedCalls());assertEquals(1,after.unresolvedConsumedCalls());assertEquals(before.knownFailuresAfterLastSuccess(),after.knownFailuresAfterLastSuccess());
        assertEquals("UNKNOWN",original.get("costSettlementState"));assertEquals("UNKNOWN",original.get("upstreamStopState"));assertEquals(false,original.get("runtimeQualified"));assertEquals(false,original.get("executionAuthorized"));
        assertEquals(original,service.operation(input.operationId()));assertEquals(1L,count("enterprise_ai_generation_closure_receipt"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_task_generation_clock set closed_at=closed_at-interval '1 second'"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_task_generation_clock set state='OPEN',closed_at=null,closure_operation_id=null"));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_generation_closure_receipt"));
        assertThrows(DataAccessException.class,()->jdbc.queryForObject("select enterprise_ai_require_task_call_room(?::uuid,1,0,false)",Object.class,prepared.task()));
    }
    @Test void businessClosureWorkbenchActivityPreservesSourceAndEveryAdmissionGuard(){
        var old=closureIntent(closureTerminal("COMPLETED",true,true));
        var a=old.activityEvidence();
        var input=new DesktopGenerationClosureProof.Intent(1,old.operationId(),old.taskId(),old.generation(),old.expectedVersion(),
            old.preparationOperationId(),old.lifecycleOperationId(),old.executionInstanceId(),old.nativeThreadId(),old.nativeTurnId(),old.nativeResult(),
            new DesktopGenerationClosureProof.Activity(2,"MAIN_NATIVE_WORKBENCH_ACTIVITY_V2",a.nativeThreadId(),a.nativeTurnId(),a.nativeResult(),6,6,a.digest()));
        var service=closure();var original=recordClosure(service,input);
        assertEquals("ACCEPTED",original.get("state"));assertEquals("MAIN_NATIVE_WORKBENCH_ACTIVITY_V2",original.get("activitySource"));
        assertEquals("CLOSED",generation());assertEquals("UNKNOWN",original.get("upstreamStopState"));assertEquals("UNKNOWN",original.get("costSettlementState"));
        assertEquals(original,service.operation(input.operationId()));
        assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_generation_closure_challenge"));
    }

    @Test void businessClosureTerminalV3UsesOriginalPositionAndRetainsSendAndOwnershipGuards(){
        var old=closureIntent(closureTerminal("COMPLETED",true,true));
        var input=new DesktopGenerationClosureProof.Intent(1,old.operationId(),old.taskId(),old.generation(),old.expectedVersion(),
            old.preparationOperationId(),old.lifecycleOperationId(),old.executionInstanceId(),old.nativeThreadId(),old.nativeTurnId(),old.nativeResult(),
            new DesktopGenerationClosureProof.Activity(3,"MAIN_NATIVE_EXECUTION_TERMINAL_V3",old.nativeThreadId(),old.nativeTurnId(),old.nativeResult(),null,null,null));
        var service=closure();var result=recordClosure(service,input);
        assertEquals("ACCEPTED",result.get("state"));assertEquals("MAIN_NATIVE_EXECUTION_TERMINAL_V3",result.get("activitySource"));
        assertEquals(result,service.operation(input.operationId()));assertEquals("CLOSED",generation());
        assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        String stored=jdbc.queryForObject("select intent::text from enterprise_ai_generation_closure_challenge where operation_id=?::uuid",String.class,input.operationId());
        assertFalse(stored.contains("itemCount"));assertFalse(stored.contains("digest"));
        assertEquals(1L,count("enterprise_ai_generation_closure_receipt"));
    }
    @Test void businessClosureUnknownPhysicalSendRejectsDurablyAndLateFinishDoesNotRewriteIt(){
        var input=closureIntent(closureTerminal("COMPLETED",true,false));var service=closure();assertEquals("CLOSURE_OPERATIONS_UNRESOLVED",assertThrows(EnterpriseException.class,()->recordClosure(service,input)).code());
        var original=service.operation(input.operationId());assertEquals("REJECTED",original.get("state"));assertNull(original.get("closedAt"));assertEquals("RUNNING",generation());assertEquals("OPEN",jdbc.queryForObject("select state from enterprise_ai_task_generation_clock",String.class));
        String held=jdbc.queryForObject("select id::text from enterprise_ai_native_request_hold",String.class);holds.finish(principal,held,true);assertEquals(original,service.operation(input.operationId()));
        assertEquals("ACCEPTED",recordClosure(service,closureIntent(lifecycle().operation(input.lifecycleOperationId()))).get("state"));assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).unresolvedConsumedCalls());
    }
    @Test void businessClosureKnownFailureBeforeActivationClosesWithoutInventingASend(){
        var terminal=recordLifecycle(lifecycle(),lifecycleIntent("NATIVE_TERMINAL","failed-original-turn","FAILED"));var result=recordClosure(closure(),closureIntent(terminal));
        assertEquals("ACCEPTED",result.get("state"));assertEquals("3",result.get("version"));assertEquals("CLOSED",generation());assertEquals(0L,count("enterprise_ai_native_turn_activation"));assertEquals(0L,count("enterprise_ai_native_request_hold"));
        assertEquals("failed-original-turn",jdbc.queryForObject("select native_turn_id from enterprise_ai_generation where task_id=?::uuid",String.class,prepared.task()));assertEquals(0,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
    }
    @Test void businessClosureUnissuedMainCompletionCannotFabricateNativeCredentialOrActivation(){
        var terminal=recordLifecycle(lifecycle(),lifecycleIntent("NATIVE_TERMINAL","fixture-only-turn","COMPLETED"));var input=closureIntent(terminal);
        assertEquals("CLOSURE_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->recordClosure(closure(),input)).code());assertEquals("PREPARED",generation());assertEquals("ISSUING",jdbc.queryForObject("select state from enterprise_ai_native_credential",String.class));assertEquals(0L,count("enterprise_ai_native_turn_activation"));assertEquals("OPEN",jdbc.queryForObject("select state from enterprise_ai_task_generation_clock",String.class));
    }
    @Test void businessClosureCompletedWithoutPhysicalSendCannotCloseAConfirmedOnlyTurn(){
        var input=closureIntent(closureTerminal("COMPLETED",false,false));assertEquals("CLOSURE_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->recordClosure(closure(),input)).code());assertEquals("RUNNING",generation());
    }
    @Test void businessClosureUnknownClockCannotBeDiscountedByAReportedTerminal(){
        var terminal=closureTerminal("COMPLETED",true,true);jdbc.update("update enterprise_ai_task_generation_clock set state='UNKNOWN'");var input=closureIntent(terminal);
        assertEquals("CLOSURE_CLOCK_UNAVAILABLE",assertThrows(EnterpriseException.class,()->recordClosure(closure(),input)).code());assertEquals("UNKNOWN",jdbc.queryForObject("select state from enterprise_ai_task_generation_clock",String.class));assertEquals("RUNNING",generation());
    }
    @Test void businessClosureReplayAndDuplicateIntentCannotCloseTwice(){
        var terminal=closureTerminal("COMPLETED",true,true);var input=closureIntent(terminal);var service=closure();var c=service.challenge(input);String id=c.get("challengeId").toString(),signature=signClosure(c,signingKey);
        var result=service.record(input,id,signature);assertEquals("CLOSURE_SIGNATURE_REPLAYED",assertThrows(EnterpriseException.class,()->service.record(input,id,signature)).code());assertEquals(c,service.challenge(input));
        var duplicate=closureIntent(terminal);assertEquals("CLOSURE_ALREADY_RECORDED",assertThrows(EnterpriseException.class,()->recordClosure(service,duplicate)).code());assertEquals("REJECTED",service.operation(duplicate.operationId()).get("state"));assertEquals(result,service.operation(input.operationId()));assertEquals("4",result.get("version"));
    }
    @Test void businessClosureRequiresOriginalResultAndExpectedTaskVersion(){
        var terminal=closureTerminal("COMPLETED",true,true);var i=closureIntent(terminal);var a=i.activityEvidence();
        var wrong=new DesktopGenerationClosureProof.Intent(1,i.operationId(),i.taskId(),i.generation(),i.expectedVersion(),i.preparationOperationId(),i.lifecycleOperationId(),i.executionInstanceId(),i.nativeThreadId(),"foreign-turn",i.nativeResult(),new DesktopGenerationClosureProof.Activity(1,a.profile(),a.nativeThreadId(),"foreign-turn",a.nativeResult(),2,2,a.digest()));
        assertEquals("CLOSURE_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->recordClosure(closure(),wrong)).code());
        var stale=new DesktopGenerationClosureProof.Intent(1,uuid(),i.taskId(),i.generation(),"2",i.preparationOperationId(),i.lifecycleOperationId(),i.executionInstanceId(),i.nativeThreadId(),i.nativeTurnId(),i.nativeResult(),a);
        assertEquals("CLOSURE_TASK_VERSION_CONFLICT",assertThrows(EnterpriseException.class,()->recordClosure(closure(),stale)).code());assertEquals("RUNNING",generation());
    }
    @Test void businessClosureWrongKeyAndLostSessionLeaveChallengeUnconsumed() throws Exception {
        var input=closureIntent(closureTerminal("COMPLETED",true,true));var service=closure();var c=service.challenge(input);
        assertEquals("INSTANCE_PROOF_INVALID",assertThrows(EnterpriseException.class,()->service.record(input,c.get("challengeId").toString(),signClosure(c,KeyPairGenerator.getInstance("Ed25519").generateKeyPair()))).code());
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());assertThrows(EnterpriseException.class,()->service.record(input,c.get("challengeId").toString(),signClosure(c,signingKey)));
        assertEquals(0L,count("enterprise_ai_generation_closure_receipt"));assertTrue(jdbc.queryForObject("select consumed_at is null from enterprise_ai_generation_closure_challenge",Boolean.class));assertEquals("RUNNING",generation());
    }
    @Test void businessClosureAuditFailureRollsBackAllEffectsAndOriginalSignatureConsumption(){
        var input=closureIntent(closureTerminal("COMPLETED",true,true));var service=closure();var c=service.challenge(input);var before=new LinkedHashMap<String,String>();for(String table:List.of("enterprise_ai_generation_closure_challenge","enterprise_ai_task_generation_clock","enterprise_ai_generation","enterprise_ai_task"))before.put(table,all(table));
        jdbc.execute("create function closure_audit_failure() returns trigger language plpgsql as $$begin raise exception 'injected closure audit failure';end$$");jdbc.execute("create trigger closure_audit_failure before insert on enterprise_audit for each row execute function closure_audit_failure()");
        try{assertThrows(DataAccessException.class,()->service.record(input,c.get("challengeId").toString(),signClosure(c,signingKey)));}finally{jdbc.execute("drop trigger closure_audit_failure on enterprise_audit");jdbc.execute("drop function closure_audit_failure()");}
        before.forEach((table,value)->assertEquals(value,all(table),table));assertEquals(0L,count("enterprise_ai_generation_closure_receipt"));assertEquals("ACCEPTED",service.record(input,c.get("challengeId").toString(),signClosure(c,signingKey)).get("state"));
    }
    @Test void businessClosureReceiptCannotCommitWithoutExactClockGenerationAndTaskEffects(){
        var input=closureIntent(closureTerminal("COMPLETED",true,true));var service=closure();service.challenge(input);
        var failure=assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()->{jdbc.update("update enterprise_ai_generation_closure_challenge set consumed_at=clock_timestamp() where operation_id=?::uuid",input.operationId());jdbc.update("insert into enterprise_ai_generation_closure_receipt(operation_id,state) values(?::uuid,'ACCEPTED')",input.operationId());return null;}));assertTrue(failure.getMostSpecificCause().getMessage().contains("CLOSURE_EXACT_EFFECTS_REQUIRED"));
        assertEquals(0L,count("enterprise_ai_generation_closure_receipt"));assertTrue(jdbc.queryForObject("select consumed_at is null from enterprise_ai_generation_closure_challenge",Boolean.class));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_generation_closure_challenge set consumed_at=clock_timestamp()"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_task_generation_clock set state='CLOSED',closed_at=clock_timestamp()"));assertEquals("OPEN",jdbc.queryForObject("select state from enterprise_ai_task_generation_clock",String.class));
    }
    @Test void businessClosureLateAccountRevocationRollsBackAcceptedEffectsAtCommit(){
        var input=closureIntent(closureTerminal("COMPLETED",true,true));var service=closure();var c=service.challenge(input);
        jdbc.execute("create function closure_late_revoke() returns trigger language plpgsql as $$begin update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where actor_id=42;return new;end$$");jdbc.execute("create trigger closure_late_revoke after insert on enterprise_audit for each row execute function closure_late_revoke()");
        try{assertThrows(org.springframework.transaction.TransactionSystemException.class,()->service.record(input,c.get("challengeId").toString(),signClosure(c,signingKey)));}finally{jdbc.execute("drop trigger closure_late_revoke on enterprise_audit");jdbc.execute("drop function closure_late_revoke()");}
        assertEquals("RUNNING",generation());assertEquals("OPEN",jdbc.queryForObject("select state from enterprise_ai_task_generation_clock",String.class));assertEquals(0L,count("enterprise_ai_generation_closure_receipt"));assertTrue(jdbc.queryForObject("select revoked_at is null from enterprise_ai_desktop_session where ref=?::uuid",Boolean.class,prepared.session()));
    }
    @Test void businessClosureConcurrentCandidatesHaveOneAcceptedClosureAndOneClock() throws Exception {
        var terminal=closureTerminal("COMPLETED",true,true);var first=closureIntent(terminal);var second=closureIntent(terminal);var service=closure();var a=service.challenge(first);var b=service.challenge(second);var start=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)){
            var x=pool.submit(()->{start.await();try{return service.record(first,a.get("challengeId").toString(),signClosure(a,signingKey)).get("state");}catch(EnterpriseException rejection){return rejection.code();}});
            var y=pool.submit(()->{start.await();try{return service.record(second,b.get("challengeId").toString(),signClosure(b,signingKey)).get("state");}catch(EnterpriseException rejection){return rejection.code();}});start.countDown();assertEquals(Set.of("ACCEPTED","CLOSURE_ALREADY_RECORDED"),Set.of(x.get(20,TimeUnit.SECONDS),y.get(20,TimeUnit.SECONDS)));
        }assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_generation_closure_receipt where state='ACCEPTED'",Long.class));assertEquals(1L,count("enterprise_ai_task_generation_clock"));assertEquals(4L,jdbc.queryForObject("select version from enterprise_ai_task where id=?::uuid",Long.class,prepared.task()));
    }
    @Test void businessClosureHttpBindsOriginalPathAndGetNeverRepeatsClosure() throws Exception {
        var input=closureIntent(closureTerminal("COMPLETED",true,true));var service=closure();var mvc=org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup(new DesktopGenerationClosureController(service,JSON)).setControllerAdvice(new EnterpriseGateConfig.Errors()).build();String path=DesktopGenerationClosureProof.path(input.taskId(),input.generation());
        var challenge=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path+"/challenges").contentType("application/json").content(JSON.write(input))).andReturn().getResponse();assertEquals(200,challenge.getStatus(),challenge.getContentAsString());var c=JSON.map(JSON.read(challenge.getContentAsString(),Map.class).get("data"));var body=JSON.write(new DesktopGenerationClosureController.Signed(input,c.get("challengeId").toString(),signClosure(c,signingKey)));
        assertEquals(400,mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path.replace("/1/closure","/2/closure")).contentType("application/json").content(body)).andReturn().getResponse().getStatus());assertEquals(0L,count("enterprise_ai_generation_closure_receipt"));
        var result=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path).contentType("application/json").content(body)).andReturn().getResponse();assertEquals(200,result.getStatus(),result.getContentAsString());
        var recovered=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/desktop/ai/generation-closure-operations/"+input.operationId())).andReturn().getResponse();assertEquals(result.getContentAsString(),recovered.getContentAsString());assertFalse(recovered.getContentAsString().contains("signature"));assertEquals(1L,count("enterprise_ai_generation_closure_receipt"));
    }
    @Test void businessClosureOriginalOperationNamespaceAndIntentCannotBeReused(){
        var input=closureIntent(closureTerminal("COMPLETED",true,true));var service=closure();var collision=new DesktopGenerationClosureProof.Intent(1,input.lifecycleOperationId(),input.taskId(),input.generation(),input.expectedVersion(),input.preparationOperationId(),input.lifecycleOperationId(),input.executionInstanceId(),input.nativeThreadId(),input.nativeTurnId(),input.nativeResult(),input.activityEvidence());
        assertEquals("CLOSURE_OPERATION_CONFLICT",assertThrows(EnterpriseException.class,()->service.challenge(collision)).code());service.challenge(input);
        var changed=new DesktopGenerationClosureProof.Intent(1,input.operationId(),input.taskId(),input.generation(),"2",input.preparationOperationId(),input.lifecycleOperationId(),input.executionInstanceId(),input.nativeThreadId(),input.nativeTurnId(),input.nativeResult(),input.activityEvidence());assertEquals("CLOSURE_INTENT_CONFLICT",assertThrows(EnterpriseException.class,()->service.challenge(changed)).code());
    }
    @Test void businessClosureReadByFreshOwnerSessionDoesNotCreateANewExecution(){
        var input=closureIntent(closureTerminal("COMPLETED",true,true));var original=recordClosure(closure(),input);long generations=count("enterprise_ai_generation");businessBootstrapFreshOrigin(20);assertEquals(original,closure().operation(input.operationId()));assertEquals(generations,count("enterprise_ai_generation"));assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_generation where task_id=?::uuid",Long.class,prepared.task()));assertEquals(1L,count("enterprise_ai_native_turn_activation"));assertEquals(1L,count("enterprise_ai_native_request_hold"));
    }
    private EnterpriseSessions continuationMain(){
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());return main;
    }
    private HistoricalDesktopGenerationServiceFixture continuationService(){
        var main=continuationMain();var limits=new HistoricalTaskExecutionLimitFixture(store,"999","999","999");
        var providers=new DefaultListableBeanFactory();providers.registerSingleton("bindings",keyBindings);providers.registerSingleton("ownership",gatewayOwner);
        return new HistoricalDesktopGenerationServiceFixture(store,main,new ExecutionInstanceService(store,main),new HistoricalExecutionAdmissionPolicyFixture("TRUSTED_MAIN_V1"),catalog,JSON,limits,
            new HistoricalDesktopGenerationPreparationFixture(store,limits,JSON,providers.getBeanProvider(NativeKeyBindingResolver.class),providers.getBeanProvider(GatewayCredentialOwnership.class)));
    }
    private DesktopGenerationProof.Intent continuationIntent(String resume){
        var models=store.tx(()->catalog.currentCommit(sessions.requireDesktopOriginCommit(42,1,prepared.session())));var model=models.models().getFirst();
        return new DesktopGenerationProof.Intent(1,uuid(),prepared.task(),jdbc.queryForObject("select version::text from enterprise_ai_task where id=?::uuid",String.class,prepared.task()),prepared.instance(),
            jdbc.queryForObject("select native_thread_id from enterprise_ai_task_execution_pointer where task_id=?::uuid",String.class,prepared.task()),"REUSE",resume,
            new DesktopGenerationProof.Selection(model.id(),model.revision(),model.priceRevision(),models.policyEpoch(),models.catalogVersion(),model.capabilityDigest()));
    }
    private String continuationSignature(Map<String,Object> c,KeyPair key){try{var signer=Signature.getInstance("Ed25519");signer.initSign(key.getPrivate());signer.update(DesktopGenerationProof.payload(c.get("taskId").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString()));return Base64.getEncoder().encodeToString(signer.sign());}catch(GeneralSecurityException failure){throw new AssertionError(failure);}}
    private Map<String,Object> prepareContinuation(DesktopGenerationProof.Intent input){var service=continuationService();var c=service.challenge(input);return service.create(input,c.get("challengeId").toString(),continuationSignature(c,signingKey));}
    private Map<String,Object> closeContinuationOriginal(){return recordClosure(closure(),closureIntent(closureTerminal("COMPLETED",true,true)));}
    private void adoptContinuation(Map<String,Object> result){var p=JSON.map(result.get("preparation"));var l=JSON.map(p.get("lease"));prepared=new DesktopPreparedCredentialFixture.Prepared(prepared.task(),prepared.session(),prepared.instance(),p.get("bindingId").toString(),l.get("id").toString(),p.get("credentialId").toString(),p.get("credentialDeliveryId").toString());}
    @Test void businessContinuationPreparesNextGenerationWithoutResettingOriginalPolicyOrClosedSources(){
        var closed=closeContinuationOriginal();String firstGeneration=all("enterprise_ai_generation"),firstClock=all("enterprise_ai_task_generation_clock"),policy=all("enterprise_ai_task_execution_limit"),firstPreparation=all("enterprise_ai_generation_preparation");
        var old=prepared;var before=new HistoricalTaskExecutionLimitFixture(store,"99","999","99").snapshot(old.task());var input=continuationIntent("1");var result=prepareContinuation(input);var next=JSON.map(result.get("preparation"));
        assertEquals("PREPARED",result.get("state"));assertEquals("5",result.get("version"));assertEquals("2",next.get("generation"));assertEquals(closed.get("operationId"),next.get("predecessorClosureOperationId"));
        assertEquals(false,result.get("runtimeQualified"));assertEquals(false,result.get("executionAuthorized"));
        assertNotEquals(old.binding(),next.get("bindingId"));assertNotEquals(old.credential(),next.get("credentialId"));assertNotEquals(old.delivery(),next.get("credentialDeliveryId"));assertNotEquals(old.lease(),JSON.map(next.get("lease")).get("id"));
        assertEquals(firstGeneration,jdbc.queryForObject("select jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text)::text from enterprise_ai_generation t where generation=1",String.class));
        assertEquals(firstClock,jdbc.queryForObject("select jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text)::text from enterprise_ai_task_generation_clock t where generation=1",String.class));
        assertEquals(firstPreparation,jdbc.queryForObject("select jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text)::text from enterprise_ai_generation_preparation t where generation=1",String.class));assertEquals(policy,all("enterprise_ai_task_execution_limit"));
        var after=new HistoricalTaskExecutionLimitFixture(store,"99","999","99").snapshot(old.task());assertEquals(before.limits(),after.limits());assertEquals(before.consumedCalls(),after.consumedCalls());assertEquals(before.unresolvedConsumedCalls(),after.unresolvedConsumedCalls());assertTrue(after.activeTimeUpperBoundMillis()>=before.activeTimeUpperBoundMillis());assertEquals(2L,after.currentGeneration());assertEquals(3L,after.pointerVersion());
        assertEquals("ISSUING",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,next.get("credentialId")));assertEquals(1L,count("enterprise_ai_native_delivery"));assertEquals(1L,count("enterprise_ai_native_turn_activation"));
        assertEquals(result,continuationService().operation(input.operationId()));assertEquals(2L,continuationGenerationCount());
    }
    @Test void businessContinuationCarriesUnknownCallsAcrossTwoActualActivationsAndRejectsThirdGeneration(){
        closeContinuationOriginal();var result=prepareContinuation(continuationIntent("1"));adoptContinuation(result);issueAndClaimMetadata(NATIVE_AUTHENTICATION_FIXTURE_KEY+"-second");
        assertTrue(jdbc.queryForObject("select enterprise_ai_prepared_credential_source_is_current(?::uuid)",Boolean.class,prepared.binding()));var second=closeContinuationOriginal();assertEquals("2",second.get("generation"));assertEquals("7",second.get("version"));
        var current=new HistoricalTaskExecutionLimitFixture(store,"999","999","999").snapshot(prepared.task());assertEquals(2,current.consumedCalls());assertEquals(2,current.unresolvedConsumedCalls());assertEquals(2L,count("enterprise_ai_native_turn_activation"));
        assertEquals(List.of("business-turn","business-turn-2"),jdbc.queryForList("select native_turn_id from enterprise_ai_generation where task_id=?::uuid order by generation",String.class,prepared.task()));
        var input=continuationIntent("2");assertEquals("TASK_FAILURE_LIMIT_EXCEEDED",assertThrows(EnterpriseException.class,()->prepareContinuation(input)).code());assertEquals("TASK_FAILURE_LIMIT_EXCEEDED",continuationService().operation(input.operationId()).get("errorCode"));assertEquals(2L,continuationGenerationCount());var retained=new HistoricalTaskExecutionLimitFixture(store,"999","999","999").snapshot(prepared.task());assertEquals(current.consumedCalls(),retained.consumedCalls());assertEquals(current.unresolvedConsumedCalls(),retained.unresolvedConsumedCalls());assertEquals(current.activeTimeUpperBoundMillis(),retained.activeTimeUpperBoundMillis());
    }
    @Test void businessContinuationCallLimitPersistsAcrossNewLegalSessionAndConfiguration(){
        var original=closeContinuationOriginal();var before=new HistoricalTaskExecutionLimitFixture(store,"999","999","999").snapshot(prepared.task());businessBootstrapFreshOrigin(20);var input=continuationIntent("1");
        assertEquals("TASK_CALL_LIMIT_EXCEEDED",assertThrows(EnterpriseException.class,()->prepareContinuation(input)).code());assertEquals(original,closure().operation(original.get("operationId").toString()));
        var after=new HistoricalTaskExecutionLimitFixture(store,"999","999","999").snapshot(prepared.task());assertEquals(1,after.limits().maxCalls());assertEquals(before.limits(),after.limits());assertEquals(before.consumedCalls(),after.consumedCalls());assertEquals(before.activeTimeUpperBoundMillis(),after.activeTimeUpperBoundMillis());assertEquals(1L,continuationGenerationCount());
    }
    @Test void businessContinuationActiveTimeIncludesEveryClosedGeneration() throws Exception {
        closeContinuationOriginal();adoptContinuation(prepareContinuation(continuationIntent("1")));issueAndClaimMetadata(NATIVE_AUTHENTICATION_FIXTURE_KEY+"-time");
        var limits=new HistoricalTaskExecutionLimitFixture(store,"999","999","999");var before=limits.snapshot(prepared.task());Thread.sleep(Math.max(1,before.limits().maxActiveMillis()-before.activeTimeUpperBoundMillis()+50));
        var terminal=recordLifecycle(lifecycle(),lifecycleIntent("NATIVE_TERMINAL","failed-later-turn","FAILED"));assertEquals("ACCEPTED",recordClosure(closure(),closureIntent(terminal)).get("state"));
        var closed=limits.snapshot(prepared.task());assertTrue(closed.activeTimeUpperBoundMillis()>=closed.limits().maxActiveMillis());Thread.sleep(20);assertEquals(closed.activeTimeUpperBoundMillis(),limits.snapshot(prepared.task()).activeTimeUpperBoundMillis());
        assertEquals("TASK_ACTIVE_TIME_LIMIT_EXCEEDED",assertThrows(EnterpriseException.class,()->prepareContinuation(continuationIntent("2"))).code());assertEquals(2L,continuationGenerationCount());
    }
    @Test void businessContinuationRejectsUnclosedOrWrongPredecessorWithoutNewKey(){
        var input=continuationIntent("1");assertEquals("TASK_NOT_READY",assertThrows(EnterpriseException.class,()->prepareContinuation(input)).code());closeContinuationOriginal();
        assertEquals("TASK_PRIOR_EXECUTION_UNRESOLVED",assertThrows(EnterpriseException.class,()->prepareContinuation(continuationIntent("2"))).code());assertEquals("TASK_NOT_READY",assertThrows(EnterpriseException.class,()->prepareContinuation(continuationIntent(null))).code());assertEquals(1L,continuationGenerationCount());assertEquals(1L,count("enterprise_ai_native_credential"));
    }
    @Test void businessContinuationRechecksModelGrantAndStoresImmutableOriginalRefusal(){
        closeContinuationOriginal();var input=continuationIntent("1");var service=continuationService();var c=service.challenge(input);jdbc.update("delete from enterprise_ai_model_grant_item where model_id=200");
        assertEquals("MODEL_RESELECT_REQUIRED",assertThrows(EnterpriseException.class,()->service.create(input,c.get("challengeId").toString(),continuationSignature(c,signingKey))).code());var refusal=service.operation(input.operationId());
        jdbc.update("insert into enterprise_ai_model_grant_item(subject_type,subject_id,model_id,permission) values('ENTERPRISE',1,200,'ALLOW')");assertEquals(refusal,service.operation(input.operationId()));assertEquals("GENERATION_SIGNATURE_REPLAYED",assertThrows(EnterpriseException.class,()->service.create(input,c.get("challengeId").toString(),continuationSignature(c,signingKey))).code());assertEquals(1L,continuationGenerationCount());
    }
    @Test void businessContinuationFreshSessionUsesNewScopeAndKeepsOldPreparationUnchanged(){
        var old=prepared;var closed=closeContinuationOriginal();businessBootstrapFreshOrigin(30);var result=prepareContinuation(continuationIntent("1"));var p=JSON.map(result.get("preparation"));
        assertEquals(prepared.session(),result.get("sessionRef"));assertEquals(prepared.instance(),result.get("executionInstanceId"));assertNotEquals(old.session(),result.get("sessionRef"));assertEquals(closed.get("operationId"),p.get("predecessorClosureOperationId"));
        assertEquals(old.session(),jdbc.queryForObject("select runtime_session_ref::text from enterprise_ai_generation_preparation where generation=1",String.class));assertEquals(prepared.session(),jdbc.queryForObject("select runtime_session_ref::text from enterprise_ai_generation_preparation where generation=2",String.class));
    }
    @Test void businessContinuationInvalidSignatureAndRevokedAccountCannotConsumeOriginalChallenge() throws Exception {
        closeContinuationOriginal();var input=continuationIntent("1");var service=continuationService();var c=service.challenge(input);
        assertEquals("INSTANCE_PROOF_INVALID",assertThrows(EnterpriseException.class,()->service.create(input,c.get("challengeId").toString(),continuationSignature(c,KeyPairGenerator.getInstance("Ed25519").generateKeyPair()))).code());
        jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=42");assertThrows(EnterpriseException.class,()->service.create(input,c.get("challengeId").toString(),continuationSignature(c,signingKey)));
        assertTrue(jdbc.queryForObject("select consumed_at is null from enterprise_ai_generation_challenge where operation_id=?::uuid",Boolean.class,input.operationId()));assertEquals(1L,continuationGenerationCount());
    }
    @Test void businessContinuationConcurrentIntentsHaveOneNextGeneration() throws Exception {
        closeContinuationOriginal();var a=continuationIntent("1");var b=continuationIntent("1");var service=continuationService();var ca=service.challenge(a);var cb=service.challenge(b);var barrier=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)){
            var first=pool.submit(()->{barrier.await();try{return service.create(a,ca.get("challengeId").toString(),continuationSignature(ca,signingKey));}catch(EnterpriseException failure){assertEquals("TASK_VERSION_CONFLICT",failure.code());return service.operation(a.operationId());}});
            var second=pool.submit(()->{barrier.await();try{return service.create(b,cb.get("challengeId").toString(),continuationSignature(cb,signingKey));}catch(EnterpriseException failure){assertEquals("TASK_VERSION_CONFLICT",failure.code());return service.operation(b.operationId());}});barrier.countDown();
            assertEquals(1,List.of(first.get(20,TimeUnit.SECONDS),second.get(20,TimeUnit.SECONDS)).stream().filter(x->"PREPARED".equals(x.get("state"))).count());
        }assertEquals(2L,continuationGenerationCount());assertEquals(2L,count("enterprise_ai_task_generation_clock"));assertEquals(2L,count("enterprise_ai_native_credential"));assertEquals("5",jdbc.queryForObject("select version::text from enterprise_ai_task where id=?::uuid",String.class,prepared.task()));
    }
    @Test void businessContinuationRollbackRetainsClosedClockCountersAndUnconsumedSignature(){
        closeContinuationOriginal();var input=continuationIntent("1");var service=continuationService();var c=service.challenge(input);var before=new LinkedHashMap<String,String>();for(String table:List.of("enterprise_ai_generation","enterprise_ai_task_generation_clock","enterprise_ai_task_execution_pointer","enterprise_ai_task","enterprise_ai_native_credential"))before.put(table,all(table));
        jdbc.execute("create function continuation_audit_failure() returns trigger language plpgsql as $$begin raise exception 'injected continuation audit failure';end$$");jdbc.execute("create trigger continuation_audit_failure before insert on enterprise_audit for each row execute function continuation_audit_failure()");
        try{assertThrows(DataAccessException.class,()->service.create(input,c.get("challengeId").toString(),continuationSignature(c,signingKey)));}finally{jdbc.execute("drop trigger continuation_audit_failure on enterprise_audit");jdbc.execute("drop function continuation_audit_failure()");}
        before.forEach((table,value)->assertEquals(value,all(table),table));assertTrue(jdbc.queryForObject("select consumed_at is null from enterprise_ai_generation_challenge where operation_id=?::uuid",Boolean.class,input.operationId()));
    }
    @Test void businessContinuationLateRevocationRollsBackEveryPreparedEffect(){
        closeContinuationOriginal();var input=continuationIntent("1");var service=continuationService();var c=service.challenge(input);
        jdbc.execute("create function continuation_late_revoke() returns trigger language plpgsql as $$begin update sys_user set auth_version=auth_version+1 where user_id=42;return new;end$$");jdbc.execute("create trigger continuation_late_revoke after insert on enterprise_audit for each row execute function continuation_late_revoke()");
        try{assertThrows(org.springframework.transaction.TransactionSystemException.class,()->service.create(input,c.get("challengeId").toString(),continuationSignature(c,signingKey)));}finally{jdbc.execute("drop trigger continuation_late_revoke on enterprise_audit");jdbc.execute("drop function continuation_late_revoke()");}
        assertEquals("CLOSED",generation());assertEquals(1L,continuationGenerationCount());assertEquals(1L,jdbc.queryForObject("select auth_version from sys_user where user_id=42",Long.class));assertEquals(1L,count("enterprise_ai_native_credential"));
    }
    @Test void businessContinuationCannotReuseOldTurnOrCredentialOrReopenClosedHistory(){
        var old=prepared;closeContinuationOriginal();adoptContinuation(prepareContinuation(continuationIntent("1")));issueAndClaimMetadata(NATIVE_AUTHENTICATION_FIXTURE_KEY+"-new");businessAuthority();
        String fingerprint=jdbc.queryForObject("select native_fingerprint from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential());String thread=continuationIntent("1").nativeThreadId();
        var reused=holds.observeAuthenticated(principal,fingerprint,uuid(),thread,"business-turn","c".repeat(64));assertThrows(EnterpriseException.class,()->confirm(reused));assertEquals("HELD",holds.get(principal,reused.id()).state());
        String oldFingerprint=jdbc.queryForObject("select native_fingerprint from enterprise_ai_native_credential where id=?::uuid",String.class,old.credential());assertThrows(EnterpriseException.class,()->holds.observeAuthenticated(principal,oldFingerprint,uuid(),thread,"business-turn-2","c".repeat(64)));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_generation set state='READY' where generation=1"));assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_task_generation_clock set closed_at=clock_timestamp() where generation=1"));assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_task_execution_pointer set generation=1,version=version+1"));assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_task_execution_limit set max_calls=999"));
        assertEquals(1L,count("enterprise_ai_native_turn_activation"));assertEquals("PREPARED",generation());
    }
    private long continuationGenerationCount(){return jdbc.queryForObject("select count(*) from enterprise_ai_generation where task_id=?::uuid",Long.class,prepared.task());}
    @Test void businessContinuationCannotInsertDetachedOrSkippedGenerationDirectly(){
        closeContinuationOriginal();String before=all("enterprise_ai_generation"),clocks=all("enterprise_ai_task_generation_clock"),pointer=all("enterprise_ai_task_execution_pointer");
        String insert="insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,thread_id,model_id,model_revision,policy_epoch,state) select task_id,?,session_ref,execution_instance_id,thread_id,model_id,model_revision,policy_epoch,'PREPARED' from enterprise_ai_generation where task_id=?::uuid and generation=1";
        assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()->{jdbc.update("update enterprise_ai_task set state='READY',version=version+1 where id=?::uuid",prepared.task());jdbc.update(insert,2,prepared.task());return null;}));
        assertThrows(DataAccessException.class,()->store.tx(()->{jdbc.update(insert,3,prepared.task());return null;}));
        assertEquals(before,all("enterprise_ai_generation"));assertEquals(clocks,all("enterprise_ai_task_generation_clock"));assertEquals(pointer,all("enterprise_ai_task_execution_pointer"));assertEquals("CLOSED",generation());
    }
    @Test void businessContinuationBindsContextAndOriginalPredecessorToSignedIntent(){
        closeContinuationOriginal();var input=continuationIntent("1");var service=continuationService();var c=service.challenge(input);
        var clean=new DesktopGenerationProof.Intent(1,input.operationId(),input.taskId(),input.expectedVersion(),input.executionInstanceId(),input.nativeThreadId(),"CLEAN","1",input.selection());
        assertEquals("GENERATION_CREATE_CONFLICT",assertThrows(EnterpriseException.class,()->service.create(clean,c.get("challengeId").toString(),continuationSignature(c,signingKey))).code());
        assertTrue(jdbc.queryForObject("select consumed_at is null from enterprise_ai_generation_challenge where operation_id=?::uuid",Boolean.class,input.operationId()));
        var explicitClean=new DesktopGenerationProof.Intent(1,uuid(),input.taskId(),input.expectedVersion(),input.executionInstanceId(),input.nativeThreadId(),"CLEAN","1",input.selection());
        assertEquals("GENERATION_RECOVERY_UNAVAILABLE",assertThrows(EnterpriseException.class,()->prepareContinuation(explicitClean)).code());assertEquals("REJECTED",service.operation(explicitClean.operationId()).get("state"));
        var result=service.create(input,c.get("challengeId").toString(),continuationSignature(c,signingKey));var next=JSON.map(result.get("preparation"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_generation_preparation set predecessor_closure_operation_id=null where operation_id=?::uuid",input.operationId()));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_generation_preparation set predecessor_closure_operation_id=?::uuid where operation_id=?::uuid",uuid(),input.operationId()));
        assertEquals(next,service.operation(input.operationId()).get("preparation"));assertEquals(2L,continuationGenerationCount());
    }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.web.servlet.config.annotation.EnableWebMvc
    @org.springframework.context.annotation.Import({HistoricalDesktopGenerationControllerFixture.class,HistoricalDesktopTaskControllerFixture.class,EnterpriseGateConfig.Errors.class})
    static class DesktopContinuationHttpConfiguration { }
    @Test void businessContinuationHttpCreatesOneOriginalReceiptAndRejectsWrongTaskAndReplay() throws Exception {
        closeContinuationOriginal();var main=continuationMain();var instances=new ExecutionInstanceService(store,main);var service=continuationService();var input=continuationIntent("1");
        var beans=Map.<String,Object>of("json",JSON,"tasks",new HistoricalDesktopTaskServiceFixture(store,main,instances,new HistoricalTaskExecutionLimitFixture(store,"999","999","999")),"generations",service);
        String token="explicit-continuation-login-"+uuid();
        withDesktopJavaHttp(beans,token,false,DesktopContinuationHttpConfiguration.class,(base,calls)->{
            var client=java.net.http.HttpClient.newHttpClient();String path="/desktop/ai/tasks/"+input.taskId()+"/generations";
            var wrong=continuationHttp(client,base+"/desktop/ai/tasks/"+uuid()+"/generations/challenges",token,"POST",JSON.write(input),400);
            assertEquals("VALIDATION_ERROR",wrong.get("errorCode"));assertEquals(1L,continuationGenerationCount());
            var c=JSON.map(continuationHttp(client,base+path+"/challenges",token,"POST",JSON.write(input),200).get("data"));
            var signed=new LinkedHashMap<>(JSON.map(MAPPER.convertValue(input,Map.class)));signed.put("challengeId",c.get("challengeId"));signed.put("signature",continuationSignature(c,signingKey));
            var created=JSON.map(continuationHttp(client,base+path,token,"POST",JSON.write(signed),200).get("data"));assertEquals("2",JSON.map(created.get("preparation")).get("generation"));
            String operation="/desktop/ai/operations/"+input.operationId();assertEquals(created,continuationHttp(client,base+operation,token,"GET",null,200).get("data"));assertEquals(created,continuationHttp(client,base+operation,token,"GET",null,200).get("data"));
            assertEquals("GENERATION_SIGNATURE_REPLAYED",continuationHttp(client,base+path,token,"POST",JSON.write(signed),409).get("errorCode"));
            assertEquals(2L,continuationGenerationCount());assertEquals(2L,count("enterprise_ai_task_generation_clock"));assertEquals(2L,count("enterprise_ai_native_credential"));assertEquals(1L,count("enterprise_ai_native_turn_activation"));
            assertEquals(2,calls.get("POST "+path).get());assertEquals(2,calls.get("GET "+operation).get());
        });
    }
    private Map<String,Object> continuationHttp(java.net.http.HttpClient client,String url,String token,String method,String body,int status) throws Exception {
        var request=java.net.http.HttpRequest.newBuilder(java.net.URI.create(url)).timeout(Duration.ofSeconds(15)).header("Authorization","Bearer "+token).header("Content-Type","application/json")
            .method(method,body==null?java.net.http.HttpRequest.BodyPublishers.noBody():java.net.http.HttpRequest.BodyPublishers.ofString(body)).build();
        var response=client.send(request,java.net.http.HttpResponse.BodyHandlers.ofString());assertEquals(status,response.statusCode(),response.body());return JSON.read(response.body(),Map.class);
    }
    /** Deliberately incomplete original operation, used only to verify transaction and isolation rejection. */
    private String insertOrphanRetirementOperation(String command){
        String id=uuid();
        jdbc.update("""
            insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,
                kind,target_type,target_id,state,phase,desired_revision,intent,execution_backend)
            select ?::uuid,?,2,'fixture.admin',1,ref,'REVISION_RETIRE','MODEL',200,'ACCEPTED','VALIDATING',1,
                '{"providerId":"30","modelId":"200","modelRevision":"1","providerConfigVersion":"1","baseVersion":"1"}'::jsonb,'LITELLM_DB_API'
            from enterprise_ai_origin_session where actor_id=2 limit 1
            """,id,command);
        return id;
    }
    private void rawRetireMapping(){
        jdbc.update("update enterprise_ai_model set enabled=false,active_revision=null,active_price_revision=null where id=200");
        jdbc.update("update enterprise_ai_model_revision set retired_at=clock_timestamp() where model_id=200 and revision=1");
    }
    private void retirementBlockedByBusinessReferences(){
        String beforeModel=all("enterprise_ai_model"),beforeRevision=all("enterprise_ai_model_revision"),beforeOperations=all("enterprise_ai_operation");
        var source=new ModelRetirementDependencies(store,JSON);var census=source.census(200,1,null);
        assertTrue(census.dependencies().stream().anyMatch(d->Set.of("GENERATION","GENERATION_CLOCK","CREDENTIAL","NATIVE_DELIVERY","NATIVE_HOLD","NATIVE_CALL").contains(d.type())));
        assertEquals("REVISION_REFERENCED",assertThrows(EnterpriseException.class,()->source.requireReady(census)).code());
        var failure=assertThrows(DataAccessException.class,()->store.tx(()->{rawRetireMapping();return null;}));
        assertTrue(failure.getMostSpecificCause().getMessage().contains("authoritative dependency completion"),failure.getMessage());
        assertEquals(beforeModel,all("enterprise_ai_model"));assertEquals(beforeRevision,all("enterprise_ai_model_revision"));assertEquals(beforeOperations,all("enterprise_ai_operation"));
    }
    private List<ModelRetirementDependencies.Dependency> retirementDependencies(){return new ModelRetirementDependencies(store,JSON).census(200,1,null).dependencies();}
    private void retirementDependency(String type,String id,String reason,boolean unknown){
        assertTrue(retirementDependencies().contains(new ModelRetirementDependencies.Dependency(type,id,reason,unknown)),()->retirementDependencies().toString());
    }
    @Test void businessRetirementCensusRetainsHoldDeliveryAndClockWithoutGrantingDelete(){
        businessAuthority();var h=businessObserve(uuid());
        retirementDependency("NATIVE_HOLD",h.id(),"NATIVE_REQUEST_HOLD_PENDING",false);
        retirementDependency("NATIVE_DELIVERY",prepared.delivery(),"NATIVE_KEY_DELIVERY_NOT_CLEANED",false);
        retirementDependency("GENERATION_CLOCK","clock:"+prepared.task()+":1","NATIVE_GENERATION_CLOCK_NOT_CLOSED",false);
        retirementBlockedByBusinessReferences();
    }
    @Test void businessRetirementClosedTurnDoesNotSettleFinishedNativeCall(){
        var terminal=closureTerminal("COMPLETED",true,true);assertEquals("ACCEPTED",recordClosure(closure(),closureIntent(terminal)).get("state"));
        String id=jdbc.queryForObject("select id::text from enterprise_ai_native_request_hold",String.class);
        retirementDependency("NATIVE_CALL",id,"NATIVE_CALL_RESULT_UNRECONCILED",true);
        assertTrue(retirementDependencies().stream().noneMatch(d->Set.of("generation:"+prepared.task()+":1","clock:"+prepared.task()+":1",id).contains(d.id())&&Set.of("GENERATION","GENERATION_CLOCK","NATIVE_HOLD").contains(d.type())),()->retirementDependencies().toString());
        assertEquals(1L,count("enterprise_ai_generation_preparation"));assertEquals(1L,count("enterprise_ai_native_turn_activation"));
        assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).unresolvedConsumedCalls());
        assertNull(jdbc.queryForObject("select retired_at from enterprise_ai_model_revision where model_id=200 and revision=1",Timestamp.class));
        retirementBlockedByBusinessReferences();
    }
    @ParameterizedTest @ValueSource(strings={"OBSERVE","CONFIRM","SEND"})
    void businessRetirementBlockedByLiveOwnershipLeavesNativePermissionAvailable(String step){
        businessAuthority();Hold original=step.equals("OBSERVE")?null:businessObserve(uuid());if(step.equals("SEND"))confirm(original);
        retirementBlockedByBusinessReferences();
        if(step.equals("OBSERVE"))assertEquals("HELD",businessObserve(uuid()).state());
        else if(step.equals("CONFIRM")){confirm(original);assertEquals("RUNNING",generation());}
        else assertTrue(holds.claim(principal,original.id()).maySend());
    }
    @Test void businessRetirementBlockedByClaimedSendRetainsUnknownAndTransportFinish(){
        businessAuthority();var h=businessObserve(uuid());confirm(h);assertTrue(holds.claim(principal,h.id()).maySend());retirementBlockedByBusinessReferences();
        retirementDependency("NATIVE_HOLD",h.id(),"NATIVE_REQUEST_SEND_UNRESOLVED",true);
        holds.finish(principal,h.id(),false);assertEquals("UNKNOWN",holds.get(principal,h.id()).state());
        retirementDependency("NATIVE_HOLD",h.id(),"NATIVE_REQUEST_SEND_UNRESOLVED",true);
        holds.finish(principal,h.id(),true);assertEquals("UPSTREAM_FINISHED",holds.get(principal,h.id()).state());
        retirementDependency("NATIVE_CALL",h.id(),"NATIVE_CALL_RESULT_UNRECONCILED",true);
        assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).unresolvedConsumedCalls());
    }
    @Test void businessRetirementUnsentCredentialBlocksRetirementAndCanBeginOriginalIssue(){
        retirementBlockedByBusinessReferences();
        store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;});
        assertEquals("ISSUE_UNKNOWN",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));
        retirementDependency("CREDENTIAL",prepared.credential(),"NATIVE_CREDENTIAL_NOT_CLEANED",true);
    }
    @Test void businessRetirementUnsentSameTransactionCannotIssueAndMarkMappingRetired(){
        String before=all("enterprise_ai_native_credential"),operations=all("enterprise_ai_operation"),model=all("enterprise_ai_model");
        var failure=assertThrows(DataAccessException.class,()->store.tx(()->{
            jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();rawRetireMapping();return null;
        }));assertTrue(failure.getMostSpecificCause().getMessage().contains("authoritative dependency completion"));assertEquals(before,all("enterprise_ai_native_credential"));assertEquals(operations,all("enterprise_ai_operation"));assertEquals(model,all("enterprise_ai_model"));
    }
    @ParameterizedTest @ValueSource(strings={"AVAILABLE","CLAIMING"})
    void businessRetirementDeliveryBlocksRetirementButKeepsOriginalClaimAndInvalidation(String state){
        issueMetadata(NATIVE_AUTHENTICATION_FIXTURE_KEY);
        if(state.equals("CLAIMING"))store.tx(()->{jdbc.update("update enterprise_ai_native_delivery set state='CLAIMING',claim_nonce=?::uuid,claim_started_at=clock_timestamp(),version=version+1 where id=?::uuid",uuid(),prepared.delivery());deliveryEvent();return null;});
        String before=all("enterprise_ai_native_delivery");retirementBlockedByBusinessReferences();assertEquals(before,all("enterprise_ai_native_delivery"));
        store.tx(()->{
            if(state.equals("AVAILABLE"))jdbc.update("update enterprise_ai_native_delivery set state='CLAIMING',claim_nonce=?::uuid,claim_started_at=clock_timestamp(),version=version+1 where id=?::uuid",uuid(),prepared.delivery());
            else jdbc.update("update enterprise_ai_native_delivery set state='CLAIMED',claimed_at=clock_timestamp(),version=version+1 where id=?::uuid",prepared.delivery());
            deliveryEvent();return null;
        });
        assertEquals(state.equals("AVAILABLE")?"CLAIMING":"CLAIMED",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,prepared.delivery()));
        store.tx(()->{jdbc.update("update enterprise_ai_native_delivery set state='INVALIDATED',version=version+1 where id=?::uuid",prepared.delivery());deliveryEvent();return null;});
        assertEquals("INVALIDATED",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,prepared.delivery()));
        assertTrue(retirementDependencies().stream().noneMatch(d->d.type().equals("NATIVE_DELIVERY")));
        assertTrue(retirementDependencies().stream().anyMatch(d->d.type().equals("CREDENTIAL")));
    }
    @Test void businessRetirementUnsentLateOriginalIssueAckRemainsDeliverableAfterRetirementRejection(){
        store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;});
        retirementBlockedByBusinessReferences();
        store.tx(()->{
            jdbc.update("insert into enterprise_ai_native_delivery(id,credential_id,session_ref,execution_instance_id,ciphertext_hash,expires_at) select c.delivery_id,c.id,c.session_ref,c.execution_instance_id,repeat('e',64),least(clock_timestamp()+interval '30 seconds',l.expires_at) from enterprise_ai_native_credential c join enterprise_ai_binding_lease l on l.id=c.lease_id where c.id=?::uuid",prepared.credential());deliveryEvent();
            jdbc.update("update enterprise_ai_native_credential set state='ACTIVE',native_fingerprint=?,native_expires_at=clock_timestamp()+interval '240 seconds',cleanup_state='NOT_REQUESTED',version=version+1 where id=?::uuid",ExecutionProof.hash(NATIVE_AUTHENTICATION_FIXTURE_KEY.getBytes(java.nio.charset.StandardCharsets.US_ASCII)),prepared.credential());credentialEvent();return null;
        });
        assertNotNull(jdbc.queryForObject("select native_fingerprint from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));
        store.tx(()->{jdbc.update("update enterprise_ai_native_delivery set state='CLAIMING',claim_nonce=?::uuid,claim_started_at=clock_timestamp(),version=version+1 where id=?::uuid",uuid(),prepared.delivery());deliveryEvent();return null;});
        assertEquals("CLAIMING",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,prepared.delivery()));
        retirementDependency("NATIVE_DELIVERY",prepared.delivery(),"NATIVE_KEY_DELIVERY_NOT_CLEANED",true);
        assertEquals("PREPARED",generation());assertEquals(0L,count("enterprise_ai_native_request_hold"));
    }
    @Test void businessRetirementBlockedByClaimedSendDeadlineStillPreservesUnknown() throws Exception {
        businessAuthority();var h=businessObserve(uuid());confirm(h);assertTrue(holds.claim(principal,h.id()).maySend());retirementBlockedByBusinessReferences();
        Thread.sleep(Math.max(1,Duration.between(Instant.now(),h.expiresAt()).toMillis()+100));
        assertEquals("SEND_CLAIMED",holds.get(principal,h.id()).state());retirementDependency("NATIVE_HOLD",h.id(),"NATIVE_REQUEST_SEND_UNRESOLVED",true);
        assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).unresolvedConsumedCalls());
        holds.cancel(principal,h.id());assertEquals("UNKNOWN",holds.get(principal,h.id()).state());retirementDependency("NATIVE_HOLD",h.id(),"NATIVE_REQUEST_SEND_UNRESOLVED",true);
    }
    @ParameterizedTest @ValueSource(ints={org.springframework.transaction.TransactionDefinition.ISOLATION_REPEATABLE_READ,org.springframework.transaction.TransactionDefinition.ISOLATION_SERIALIZABLE})
    void businessRetirementUnsentKeyAdmissionRejectsUnsupportedIsolation(int isolation){
        String before=all("enterprise_ai_native_credential");var tx=new TransactionTemplate(new DataSourceTransactionManager(data));tx.setIsolationLevel(isolation);
        var failure=assertThrows(DataAccessException.class,()->tx.execute(status->{jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;}));
        assertTrue(failure.getMessage().contains("NATIVE_RETIREMENT_ISOLATION_UNSUPPORTED"));assertEquals(before,all("enterprise_ai_native_credential"));
    }
    @ParameterizedTest @ValueSource(ints={org.springframework.transaction.TransactionDefinition.ISOLATION_REPEATABLE_READ,org.springframework.transaction.TransactionDefinition.ISOLATION_SERIALIZABLE})
    void businessRetirementOrphanOperationRejectsUnsupportedIsolation(int isolation){
        String command=uuid();store.command(ADMIN,command,"AI_RETIREMENT_LOCK_FIXTURE","200:1",Map.of(),()->Map.of("fixture",true));String before=all("enterprise_ai_operation");
        var tx=new TransactionTemplate(new DataSourceTransactionManager(data));tx.setIsolationLevel(isolation);
        var failure=assertThrows(DataAccessException.class,()->tx.execute(status->insertOrphanRetirementOperation(command)));
        assertTrue(failure.getMessage().contains("NATIVE_RETIREMENT_ISOLATION_UNSUPPORTED"));assertEquals(before,all("enterprise_ai_operation"));
    }
    @Test void businessRetirementOrphanOperationCannotCommitOrCreateFence(){
        String before=all("enterprise_ai_operation"),command=uuid();
        var failure=assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.command(ADMIN,command,"AI_NATIVE_REVISION_RETIRE","200:1",Map.of(),()->Map.of("operationId",insertOrphanRetirementOperation(command))));
        assertTrue(failure.getMostSpecificCause().getMessage().contains("native operation requires its matching durable intent"));
        assertEquals(before,all("enterprise_ai_operation"));assertEquals(0L,count("enterprise_ai_native_model_retirement_intent"));
        businessAuthority();assertEquals("HELD",businessObserve(uuid()).state());
    }
    @Test void businessRetirementOrphanOperationRollsBackBeforeWaitingHoldCanObserveIt() throws Exception {
        businessAuthority();String command=uuid();store.command(ADMIN,command,"AI_RETIREMENT_LOCK_FIXTURE","200:1",Map.of(),()->Map.of("fixture",true));
        var entered=new CountDownLatch(1);var release=new CountDownLatch(1);var pool=Executors.newFixedThreadPool(2);
        try{
            var retiring=pool.submit(()->assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()->{
                // The real operation trigger acquires the root/control lock; its missing intent must prevent commit.
                insertOrphanRetirementOperation(command);entered.countDown();
                try{assertTrue(release.await(15,TimeUnit.SECONDS));}catch(InterruptedException failure){Thread.currentThread().interrupt();throw new AssertionError(failure);}
                return null;
            })));
            assertTrue(entered.await(15,TimeUnit.SECONDS));var observation=pool.submit(()->businessObserve(uuid()));
            assertThrows(TimeoutException.class,()->observation.get(200,TimeUnit.MILLISECONDS));release.countDown();
            assertTrue(retiring.get(15,TimeUnit.SECONDS).getMostSpecificCause().getMessage().contains("native operation requires its matching durable intent"));
            assertEquals("HELD",observation.get(15,TimeUnit.SECONDS).state());assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals("PREPARED",generation());
            assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_operation where kind='REVISION_RETIRE'",Integer.class));
            assertTrue(jdbc.queryForObject("select enabled and active_revision=1 and active_price_revision=2 from enterprise_ai_model where id=200",Boolean.class));
        }finally{release.countDown();pool.shutdownNow();}
    }
    @Test void businessRegistrationAuthorityFitsTheOriginalTaskActiveTimeDeadline(){
        var source=jdbc.queryForMap("select native_expires_at from enterprise_ai_native_credential where id=?::uuid",prepared.credential());
        Instant keyExpiry=EnterpriseStore.instant(source.get("native_expires_at"));
        var limits=new HistoricalTaskExecutionLimitFixture(store,"3","120","2");
        Instant expected=store.tx(()->limits.capActiveDeadlineCommit(prepared.task(),keyExpiry));
        assertTrue(expected.isBefore(keyExpiry));
        var before=limits.snapshot(prepared.task());String clocks=all("enterprise_ai_task_generation_clock");
        var original=register(registrationStore(),uuid());
        assertEquals(expected,Instant.parse(original.owner().expiresAt()));assertFalse(original.expiresAt().isAfter(expected));
        assertEquals("PROVED",registrationStore().prove(original.id(),registrationSignature(original)).state());
        assertEquals(before.consumedCalls(),limits.snapshot(prepared.task()).consumedCalls());assertEquals(clocks,all("enterprise_ai_task_generation_clock"));
        assertEquals("PREPARED",generation());assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals(0L,count("enterprise_ai_native_turn_activation"));
    }
    @Test void businessRegistrationNativeKeyCeilingRemainsEarlierThanTheTaskBudget(){
        Instant expiry=EnterpriseStore.instant(jdbc.queryForObject("select native_expires_at from enterprise_ai_native_credential where id=?::uuid",Timestamp.class,prepared.credential()));
        var limits=new HistoricalTaskExecutionLimitFixture(store,"3","120","2");assertEquals(expiry,store.tx(()->limits.capActiveDeadlineCommit(prepared.task(),expiry)));
        var original=register(registrationStore(),uuid());assertEquals(expiry,Instant.parse(original.owner().expiresAt()));
        assertFalse(original.expiresAt().isAfter(expiry));assertEquals(0,limits.snapshot(prepared.task()).consumedCalls());
    }
    @Test void businessRegistrationAfterClosedGenerationsSubtractsOriginalElapsedTime() throws Exception {
        Thread.sleep(20);closeContinuationOriginal();adoptContinuation(prepareContinuation(continuationIntent("1")));issueAndClaimMetadata(NATIVE_AUTHENTICATION_FIXTURE_KEY+"-registration-clock");
        var clocks=jdbc.queryForList("select opened_at,closed_at from enterprise_ai_task_generation_clock where task_id=?::uuid order by generation",prepared.task());assertEquals(2,clocks.size());
        Duration prior=Duration.between(EnterpriseStore.instant(clocks.getFirst().get("opened_at")),EnterpriseStore.instant(clocks.getFirst().get("closed_at")));
        Instant opened=EnterpriseStore.instant(clocks.getLast().get("opened_at"));assertTrue(prior.toMillis()>=20);
        var original=register(registrationStore(),uuid());assertEquals(opened.plusSeconds(120).minus(prior),Instant.parse(original.owner().expiresAt()));
        assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());assertEquals("PREPARED",generation());
    }
    @Test void businessRegistrationV2SentDeadlineActiveTimeExpiryRefusesNewMetadata() throws Exception {
        Instant keyExpiry=EnterpriseStore.instant(jdbc.queryForObject("select native_expires_at from enterprise_ai_native_credential where id=?::uuid",Timestamp.class,prepared.credential()));
        var limits=new HistoricalTaskExecutionLimitFixture(store,"3","10","2");Instant deadline=store.tx(()->limits.capActiveDeadlineCommit(prepared.task(),keyExpiry));
        long remaining=Duration.between(Instant.now(),deadline).toMillis();assertTrue(remaining>0&&remaining<=10000);Thread.sleep(remaining+100);
        assertThrows(EnterpriseException.class,()->register(registrationStore(),uuid()));assertEquals(0L,count("enterprise_ai_native_request_registration"));assertEquals(0L,count("enterprise_ai_native_request_admission"));
    }
    @Test void businessRegistrationSourcePreservesCallerPlannerAndExactCredentialScope(){
        assertEquals(Boolean.TRUE,jdbc.queryForObject("select 'join_collapse_limit=1'=any(proconfig) from pg_proc where oid='enterprise_ai_native_registration_source(text,uuid,text,text,text)'::regprocedure",Boolean.class));
        var credential=jdbc.queryForMap("select native_fingerprint,route from enterprise_ai_native_credential where id=?::uuid",prepared.credential());
        store.tx(()->{
            jdbc.execute("set local join_collapse_limit=8");
            String sql="select count(*) from enterprise_ai_native_registration_source(?,?::uuid,?,?,?)";
            assertEquals(1,jdbc.queryForObject(sql,Integer.class,credential.get("native_fingerprint"),uuid(),principal.id(),principal.gatewayId(),credential.get("route")));
            assertEquals("8",jdbc.queryForObject("show join_collapse_limit",String.class));
            assertEquals(0,jdbc.queryForObject(sql,Integer.class,"0".repeat(64),uuid(),principal.id(),principal.gatewayId(),credential.get("route")));
            assertEquals(0,jdbc.queryForObject(sql,Integer.class,credential.get("native_fingerprint"),uuid(),principal.id(),principal.gatewayId(),"foreign-route"));
            assertEquals("8",jdbc.queryForObject("show join_collapse_limit",String.class));return null;
        });
    }
    /** Diagnose only the R8 registration source and its insert guard in this test's disposable database. */
    @Test @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.registration-profile",matches="true")
    void businessRegistrationPlannerObservation() throws Exception {
        data.setMaximumPoolSize(1);
        String body=jdbc.queryForObject("select prosrc from pg_proc where oid='enterprise_ai_native_registration_source(text,uuid,text,text,text)'::regprocedure",String.class);
        String query=body.replaceAll("\\bfingerprint\\b","'"+ExecutionProof.hash(NATIVE_AUTHENTICATION_FIXTURE_KEY.getBytes(StandardCharsets.US_ASCII))+"'")
            .replaceAll("\\blogical\\b","'"+uuid()+"'::uuid").replaceAll("\\bservice\\b","'hold-fixture'")
            .replaceAll("\\bgateway\\b","'gateway-fixture'").replaceAll("\\brequested_route\\b","'dw-model-200-r1-p2'");
        var records=new ArrayList<Map<String,Object>>();
        String original=jdbc.queryForObject("show join_collapse_limit",String.class);
        try {for(String collapse:List.of("8","1","8","1")){
            jdbc.execute("set join_collapse_limit="+collapse);
            jdbc.execute("discard plans");
                var plan=JSON.read(jdbc.queryForObject("explain (analyze,format json) "+query,String.class),List.class);
                var summary=JSON.map(plan.getFirst());var record=new LinkedHashMap<String,Object>();
                record.put("joinCollapseLimit",collapse);record.put("planningMillis",summary.get("Planning Time"));
                record.put("executionMillis",summary.get("Execution Time"));record.put("jitSummary",summary.get("JIT"));
                long started=System.nanoTime();var registration=register(registrationStore(),uuid());assertEquals("REGISTERED",registration.state());
                record.put("registrationMillis",TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-started));records.add(record);
                assertEquals("CANCELLED",registrationStore().cancel(principal,registration.id()).state());
        }} finally {jdbc.execute("set join_collapse_limit="+original);}
        assertEquals(0L,count("enterprise_ai_native_request_admission"));
        Files.writeString(Path.of("target/native-registration-plan-observation.json"),JSON.write(Map.of("observations",records,"cancelledEveryRegistration",true,"noAdmission",true)));
    }
    @Test void businessRegistrationProofDoesNotReserveCallsActivateOrAdopt(){
        var registrations=registrationStore();var limits=new HistoricalTaskExecutionLimitFixture(store,"3","120","2");var before=limits.snapshot(prepared.task());
        var original=register(registrations,uuid());assertEquals("REGISTERED",original.state());
        var proved=registrations.prove(original.id(),registrationSignature(original));assertEquals("PROVED",proved.state());
        assertEquals(proved,registrationStore().prove(original.id(),registrationSignature(original)));
        assertEquals(2,proved.version());assertEquals(2L,count("enterprise_ai_native_registration_event"));
        var after=limits.snapshot(prepared.task());assertEquals(before.consumedCalls(),after.consumedCalls());assertEquals(before.heldCalls(),after.heldCalls());assertEquals(before.releasedCalls(),after.releasedCalls());
        assertEquals("PREPARED",generation());
        for(String table:List.of("enterprise_ai_native_request_hold","enterprise_ai_native_turn_activation","enterprise_ai_goal_turn_activation","enterprise_ai_native_credential_adoption"))assertEquals(0L,count(table),table);
        assertEquals("ACTIVE",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));
    }
    @Test void businessRegistrationConcurrentMetadataAndProofRetainOneOriginal() throws Exception {
        var registrations=registrationStore();String logical=uuid();var gate=new CountDownLatch(1);
        NativeRequestRegistrationStore.Registration original;
        try(var pool=Executors.newFixedThreadPool(2)){
            var first=pool.submit(()->{gate.await();return register(registrations,logical);});var second=pool.submit(()->{gate.await();return register(registrationStore(),logical);});
            gate.countDown();original=first.get(10,TimeUnit.SECONDS);assertEquals(original,second.get(10,TimeUnit.SECONDS));
        }
        var proofGate=new CountDownLatch(1);String signature=registrationSignature(original);String id=original.id();
        try(var pool=Executors.newFixedThreadPool(2)){
            var first=pool.submit(()->{proofGate.await();return registrations.prove(id,signature);});var second=pool.submit(()->{proofGate.await();return registrationStore().prove(id,signature);});
            proofGate.countDown();assertEquals(first.get(10,TimeUnit.SECONDS),second.get(10,TimeUnit.SECONDS));
        }
        assertEquals(1L,count("enterprise_ai_native_request_registration"));assertEquals(2L,count("enterprise_ai_native_registration_event"));assertEquals(0L,count("enterprise_ai_native_request_hold"));
    }
    @Test void businessRegistrationV1SignatureAndTamperedTranscriptCannotBecomeV2Proof() throws Exception {
        var registrations=registrationStore();var original=register(registrations,uuid());
        var legacy=new Hold(original.id(),original.serviceId(),original.gatewayId(),original.owner(),original.nativeTurnId(),original.requestDigest(),original.ownerHash(),original.nonce(),original.issuedAt(),original.expiresAt(),"HELD",1,null,null);
        assertThrows(EnterpriseException.class,()->registrations.prove(original.id(),sign(legacy,signingKey)));
        String transcript=new String(NativeRequestRegistrationStore.proofPayload(original),java.nio.charset.StandardCharsets.UTF_8);
        for(String field:List.of(original.id(),original.serviceId(),original.gatewayId(),original.ownerHash(),original.nativeTurnId(),original.route(),original.requestDigest(),original.nonce(),original.issuedAt().toString(),original.expiresAt().toString())){
            var signature=Signature.getInstance("Ed25519");signature.initSign(signingKey.getPrivate());signature.update(transcript.replace(field,field+"x").getBytes(java.nio.charset.StandardCharsets.UTF_8));
            String invalid=Base64.getEncoder().encodeToString(signature.sign());assertThrows(EnterpriseException.class,()->registrations.prove(original.id(),invalid));
        }
        assertEquals(original,registrations.get(principal,original.id()));assertEquals(1L,count("enterprise_ai_native_registration_event"));
    }
    @Test void businessRegistrationCannotMixWithV1OrChangeActualKeyRouteAndContent(){
        businessAuthority();var registrations=registrationStore();String logical=uuid();var original=register(registrations,logical);
        assertThrows(org.springframework.dao.DataAccessException.class,()->businessObserve(logical));
        String fingerprint=original.owner().nativeKeyFingerprint(),thread=original.owner().nativeThreadId();
        assertThrows(EnterpriseException.class,()->registrations.register(principal,fingerprint,logical,thread,original.nativeTurnId(),original.route(),"f".repeat(64)));
        assertThrows(EnterpriseException.class,()->registrations.register(principal,fingerprint,uuid(),thread,original.nativeTurnId(),"another-route",original.requestDigest()));
        assertThrows(EnterpriseException.class,()->registrations.register(principal,fingerprint,uuid(),thread,original.nativeTurnId(),"route\nforged",original.requestDigest()));
        assertThrows(EnterpriseException.class,()->registrations.register(principal,"e".repeat(64),uuid(),thread,original.nativeTurnId(),original.route(),original.requestDigest()));
        assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals(original,registrations.get(principal,original.id()));
        String legacyLogical=uuid();var legacy=businessObserve(legacyLogical);
        assertThrows(EnterpriseException.class,()->register(registrations,legacyLogical));assertEquals(legacy,holds.get(principal,legacy.id()));
        assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals(1L,count("enterprise_ai_native_request_registration"));
    }
    @Test void businessRegistrationSqlCannotMutateIdentityProofHistoryOrInventAdmission(){
        var registrations=registrationStore();var original=register(registrations,uuid());
        for(String assignment:List.of("expires_at=expires_at+interval '1 second'","owner=owner||'{\"authVersion\":\"2\"}'::jsonb","route='another-route'","nonce=repeat('f',64)","state='SEND_CLAIMED'","state='EXPIRED'"))
            assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_request_registration set "+assignment+",version=version+1 where id=?::uuid",original.id()));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_request_registration where id=?::uuid",original.id()));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_registration_event where registration_id=?::uuid",original.id()));
        var proved=registrations.prove(original.id(),registrationSignature(original));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_request_registration set confirmation_hash=repeat('f',64),version=version+1 where id=?::uuid",original.id()));
        assertEquals("CANCELLED",registrations.cancel(principal,original.id()).state());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_request_registration set state='REGISTERED',version=version+1 where id=?::uuid",original.id()));
        assertEquals(proved.confirmationHash(),registrations.get(principal,original.id()).confirmationHash());assertEquals(3L,count("enterprise_ai_native_registration_event"));
    }
    @Test void businessRegistrationExpiryAndRestartNeverRefreshOriginalIdentity(){
        var registrations=registrationStore();String logical=uuid();var original=register(registrations,logical);
        jdbc.execute("select pg_sleep(10.05)");var expired=registrationStore().prove(original.id(),registrationSignature(original));assertEquals("EXPIRED",expired.state());
        assertEquals(expired,register(registrationStore(),logical));assertEquals(original.expiresAt(),expired.expiresAt());assertEquals(original.nonce(),expired.nonce());
        assertEquals(0L,count("enterprise_ai_native_request_hold"));assertEquals("PREPARED",generation());
    }
    @Test void businessRegistrationPendingProofPreservesLeaseBarrierUntilCancellation(){
        var registrations=registrationStore();var original=register(registrations,uuid());
        assertTrue(jdbc.queryForObject("select enterprise_ai_binding_lease_has_pending_request(?::uuid)",Boolean.class,prepared.lease()));
        registrations.prove(original.id(),registrationSignature(original));
        assertTrue(jdbc.queryForObject("select enterprise_ai_binding_lease_has_pending_request(?::uuid)",Boolean.class,prepared.lease()));
        registrations.cancel(principal,original.id());assertFalse(jdbc.queryForObject("select enterprise_ai_binding_lease_has_pending_request(?::uuid)",Boolean.class,prepared.lease()));
        assertEquals(0L,count("enterprise_ai_native_request_hold"));
    }
    @Test void businessRegistrationProofRequiresCurrentDesktopOriginWithoutModelCatalog(){
        var registrations=registrationStore();var original=register(registrations,uuid());
        jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=42");
        assertThrows(EnterpriseException.class,()->registrations.prove(original.id(),registrationSignature(original)));
        assertEquals(original,registrations.get(principal,original.id()));assertEquals("PREPARED",generation());
        String definition=jdbc.queryForObject("select pg_get_functiondef('enterprise_ai_native_registration_source(text,uuid,text,text,text)'::regprocedure)",String.class);
        for(String forbidden:List.of("enterprise_ai_model_grant","enterprise_ai_task_call_counts","enterprise_ai_native_key_binding(","enterprise_ai_native_execution_key_is_current(","enterprise_ai_prepared_credential_source_is_current("))assertFalse(definition.contains(forbidden),forbidden);
    }
    @Test void businessAtomicAdmissionV1CannotCommitCombinedConfirmationAndSendWithoutV2Proof(){
        Hold original=observe("v1-turn");
        afterActivation=()->jdbc.update("update enterprise_ai_native_request_hold set state='SEND_CLAIMED',send_claimed_at=clock_timestamp(),version=version+1 where id=?::uuid",original.id());
        var rejected=assertThrows(org.springframework.transaction.TransactionSystemException.class,()->confirm(original));
        assertTrue(rejected.getMostSpecificCause().getMessage().contains("NATIVE_TURN_ACTIVATION_INCOMPLETE"));
        notActivated(original);assertEquals(0L,count("enterprise_ai_native_request_admission"));
    }
    @Test void businessAtomicAdmissionCommitsProofCountActivationAndSingleOpportunity(){
        var fixture=atomicAdmission();var original=provedRegistration(prepared.credential(),"atomic-turn");
        var limits=new HistoricalTaskExecutionLimitFixture(store,"3","120","2");assertEquals(0,limits.snapshot(prepared.task()).consumedCalls());
        var result=fixture.store().admit(principal,original.id());assertTrue(result.maySend());assertEquals("SEND_CLAIMED",result.original().state());
        assertEquals(original.confirmationHash(),result.original().confirmationHash());assertEquals(original.owner(),result.original().owner());
        assertEquals("RUNNING",generation());assertEquals(1L,count("enterprise_ai_native_request_admission"));assertEquals(1L,count("enterprise_ai_native_turn_activation"));
        assertEquals(1L,count("enterprise_ai_native_authenticated_request"));assertEquals(3L,count("enterprise_ai_native_request_hold_event"));
        var after=limits.snapshot(prepared.task());assertEquals(1,after.consumedCalls());assertEquals(0,after.heldCalls());assertEquals(0,after.releasedCalls());
        assertFalse(fixture.store().get(principal,original.id()).maySend());assertFalse(fixture.store().admit(principal,original.id()).maySend());
        assertFalse(atomicAdmission().store().admit(principal,original.id()).maySend());assertFalse(holds.claim(principal,original.id()).maySend());
        verify(fixture.policy(),never()).snapshot();verify(fixture.policy(),never()).catalog();verify(fixture.catalog(),never()).currentCommit(any());
        verify(fixture.policy(),atLeastOnce()).selectedCatalog("200");
        assertFalse(jdbc.queryForObject("select enterprise_ai_binding_lease_has_pending_request(?::uuid)",Boolean.class,prepared.lease()));
        assertEquals(original,registrationStore().prove(original.id(),registrationSignature(original)));
    }
    @Test void businessAtomicAdmissionConcurrentSameRequestReturnsOneOpportunity() throws Exception {
        var original=provedRegistration(prepared.credential(),"atomic-turn");var one=atomicAdmission();var two=atomicAdmission();var barrier=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)){
            var first=pool.submit(()->{barrier.await();return one.store().admit(principal,original.id());});
            var second=pool.submit(()->{barrier.await();return two.store().admit(principal,original.id());});barrier.countDown();
            var a=first.get(30,TimeUnit.SECONDS);var b=second.get(30,TimeUnit.SECONDS);assertNotEquals(a.maySend(),b.maySend());assertEquals(a.original(),b.original());
        }
        assertEquals(1L,count("enterprise_ai_native_request_admission"));assertEquals(1L,count("enterprise_ai_native_request_hold"));
        assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
    }
    @Test void businessAtomicAdmissionLastSlotAllowsOnlyOneDistinctRequest() throws Exception {
        var first=provedRegistration(prepared.credential(),"atomic-turn");var second=provedRegistration(prepared.credential(),"atomic-turn");
        var one=atomicAdmission();var two=atomicAdmission();var barrier=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)){
            var a=pool.submit(()->atomicWinner(one.store(),first.id(),barrier));var b=pool.submit(()->atomicWinner(two.store(),second.id(),barrier));
            barrier.countDown();assertNotEquals(a.get(30,TimeUnit.SECONDS),b.get(30,TimeUnit.SECONDS));
        }
        var after=new HistoricalTaskExecutionLimitFixture(store,"1","120","2").snapshot(prepared.task());
        assertEquals(1,after.consumedCalls());assertEquals(0,after.heldCalls());assertEquals(0,after.releasedCalls());
        assertEquals(2L,count("enterprise_ai_native_request_registration"));assertEquals(1L,count("enterprise_ai_native_request_admission"));
    }
    @Test void businessAtomicAdmissionRequiresProofAndCannotAdoptAnOuterTransaction(){
        var fixture=atomicAdmission();var original=register(registrationStore(),uuid());
        assertThrows(EnterpriseException.class,()->fixture.store().admit(principal,original.id()));
        assertThrows(IllegalStateException.class,()->store.tx(()->fixture.store().admit(principal,original.id())));
        assertNull(fixture.store().get(principal,original.id()).original());assertFalse(fixture.store().get(principal,original.id()).maySend());
        assertEquals("PREPARED",generation());assertEquals(0L,count("enterprise_ai_native_request_admission"));assertEquals(0L,count("enterprise_ai_native_request_hold"));
    }
    @ParameterizedTest @ValueSource(strings={"SESSION","AUTH","ACCOUNT","KEY","POLICY","MODEL"})
    void businessAtomicAdmissionCurrentWithdrawalRollsBackEveryNewFact(String change){
        var fixture=atomicAdmission();var original=provedRegistration(prepared.credential(),"atomic-turn");
        switch(change){
            case "SESSION"->jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
            case "AUTH"->jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=42");
            case "ACCOUNT"->jdbc.update("update sys_user set account_status='DISABLED' where user_id=42");
            case "KEY"->store.tx(()->{new GatewayCredentialRevocationService(store).revokeCommit(prepared.credential(),prepared.delivery());return null;});
            case "POLICY"->jdbc.update("update enterprise_ai_control_state set policy_epoch=policy_epoch+1 where instance_id=1");
            case "MODEL"->jdbc.update("update enterprise_ai_model set enabled=false where id=200");
            default->throw new AssertionError();
        }
        assertThrows(RuntimeException.class,()->fixture.store().admit(principal,original.id()));assertEquals("PREPARED",generation());
        for(String table:List.of("enterprise_ai_native_request_admission","enterprise_ai_native_request_hold","enterprise_ai_native_authenticated_request","enterprise_ai_native_turn_activation"))assertEquals(0L,count(table),table);
        assertEquals(original,registrationStore().get(principal,original.id()));
        var after=new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task());assertEquals(0,after.consumedCalls());assertEquals(0,after.heldCalls());assertEquals(0,after.releasedCalls());
    }
    @Test void businessAtomicAdmissionQualificationRunsOnceAfterLocalSendFactsBeforePublication(){
        var checks=new AtomicInteger();var fixture=atomicAdmission(binding->{
            checks.incrementAndGet();
            assertTrue(TransactionSynchronizationManager.isActualTransactionActive());
            assertEquals(1L,count("enterprise_ai_native_turn_activation"));
            assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold where task_id=?::uuid and state='SEND_CLAIMED'",Long.class,prepared.task()));
            return List.of();
        });
        var original=provedRegistration(prepared.credential(),"atomic-final-check-turn");
        var result=fixture.store().admit(principal,original.id());
        assertTrue(result.maySend());assertEquals(1,checks.get());
        assertFalse(fixture.store().get(principal,original.id()).maySend());
        assertFalse(fixture.store().admit(principal,original.id()).maySend());assertEquals(1,checks.get());
        assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
    }
    @Test void businessAtomicAdmissionBeforeCommitQualificationFailureRollsBackCountActivationAndSend(){
        var finalCheck=new AtomicBoolean();var fixture=atomicAdmission(binding->{
            boolean sending=Boolean.TRUE.equals(jdbc.queryForObject("select exists(select 1 from enterprise_ai_native_request_hold where task_id=?::uuid and state='SEND_CLAIMED')",Boolean.class,prepared.task()));
            if(sending)finalCheck.set(true);return sending?List.of("QUALIFICATION_EXPIRED"):List.of();
        });
        var original=provedRegistration(prepared.credential(),"atomic-turn");
        assertThrows(EnterpriseException.class,()->fixture.store().admit(principal,original.id()));assertTrue(finalCheck.get());
        assertEquals("PREPARED",generation());assertEquals(original,registrationStore().get(principal,original.id()));
        for(String table:List.of("enterprise_ai_native_request_admission","enterprise_ai_native_request_hold","enterprise_ai_native_authenticated_request","enterprise_ai_native_turn_activation"))assertEquals(0L,count(table),table);
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_audit where action='ADMIT_NATIVE_REQUEST'",Long.class));
    }
    @ParameterizedTest @ValueSource(strings={"SESSION","AUTH","ACCOUNT","KEY","POLICY","MODEL","GATEWAY"})
    void businessAtomicAdmissionLateWithdrawalAfterActivationRollsBackTheEntireAdmission(String change){
        var fixture=atomicAdmission();var original=provedRegistration(prepared.credential(),"atomic-turn");var changed=new AtomicBoolean();
        doAnswer(call->{
            var result=call.callRealMethod();
            switch(change){
                case "SESSION"->jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
                case "AUTH"->jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=42");
                case "ACCOUNT"->jdbc.update("update sys_user set account_status='DISABLED' where user_id=42");
                case "KEY"->new GatewayCredentialRevocationService(store).revokeCommit(prepared.credential(),prepared.delivery());
                case "POLICY"->jdbc.update("update enterprise_ai_control_state set policy_epoch=policy_epoch+1 where instance_id=1");
                case "MODEL"->jdbc.update("update enterprise_ai_model set enabled=false where id=200");
                case "GATEWAY"->identities.revoke("hold-fixture");
                default->throw new AssertionError(change);
            }
            changed.set(true);return result;
        }).when(fixture.activation()).activateRegisteredCommit(any());
        var frozen=new LinkedHashMap<String,String>();
        for(String table:List.of("enterprise_ai_task","enterprise_ai_generation","enterprise_ai_binding","enterprise_ai_native_credential","enterprise_ai_native_delivery",
            "enterprise_ai_desktop_session","sys_user","enterprise_ai_control_state","enterprise_ai_model","enterprise_ai_gateway_service_identity"))frozen.put(table,all(table));
        var failure=assertThrows(RuntimeException.class,()->fixture.store().admit(principal,original.id()));
        assertTrue(failure instanceof EnterpriseException||failure instanceof DataAccessException);assertTrue(changed.get());
        frozen.forEach((table,value)->assertEquals(value,all(table),table));assertEquals(original,registrationStore().get(principal,original.id()));
        for(String table:List.of("enterprise_ai_native_request_admission","enterprise_ai_native_request_hold","enterprise_ai_native_authenticated_request","enterprise_ai_native_turn_activation"))assertEquals(0L,count(table),table);
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_audit where action='ADMIT_NATIVE_REQUEST'",Long.class));
    }
    /** Count real JDBC executions through the original committing transaction, including beforeCommit and PG guards. */
    @ParameterizedTest @ValueSource(ints={1,2,3})
    void businessAtomicAdmissionQueryObservation(int sample) throws Exception {
        var fixture=atomicAdmission();var original=provedRegistration(prepared.credential(),"atomic-observation-turn");
        var observer=(NativeDiagnosticJdbcObservation)jdbc.getDataSource();int start=((List<?>)observer.snapshot().get("slowQueries")).size();
        var planningBefore=planningObservation();
        var result=fixture.store().admit(principal,original.id());assertTrue(result.maySend());assertEquals("SEND_CLAIMED",result.original().state());
        var planningAfter=planningObservation();
        var records=(List<?>)observer.snapshot().get("slowQueries");var transactions=records.subList(start,records.size()).stream().map(JSON::map).filter(v->"TRANSACTION".equals(v.get("kind"))).toList();
        assertEquals(1,transactions.size());assertEquals("commit",transactions.getFirst().get("outcome"));assertEquals(0,observer.snapshot().get("omitted"));
        assertEquals(1L,count("enterprise_ai_native_request_admission"));assertEquals(1L,count("enterprise_ai_native_turn_activation"));
        var counts=new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task());assertEquals(1,counts.consumedCalls());assertEquals(0,counts.heldCalls());
        assertFalse(fixture.store().admit(principal,original.id()).maySend());verify(fixture.policy(),never()).snapshot();verify(fixture.catalog(),never()).currentCommit(any());
        java.nio.file.Files.writeString(Path.of("target/native-v2-atomic-admission-query-observation-"+sample+".json"),JSON.write(Map.of(
            "sample",sample,"transaction",transactions.getFirst(),"actualSupplierCalls",0,"qualificationFixture",true,"nativePermissionEffectivenessFixture",true,
            "firstActivation",true,"consumedCalls",counts.consumedCalls(),"duplicateMaySend",false,"sqlTextOrParametersRecorded",false,
            "planning",Map.of("before",planningBefore,"after",planningAfter))));
    }
    private List<Map<String,Object>> planningObservation(){
        return Boolean.getBoolean("daswork.native.postgres-planning-profile")?NativeDiagnosticJdbcObservation.planningSnapshot(jdbc):List.of();
    }
    @Test void businessAtomicAdmissionQueryObservationRetainsFinalCommitAfterPollingBufferFills(){
        var fixture=atomicAdmission();var original=provedRegistration(prepared.credential(),"atomic-buffer-turn");
        var observer=(NativeDiagnosticJdbcObservation)jdbc.getDataSource();
        for(int i=0;i<3;i++)assertFalse(fixture.store().get(principal,original.id()).maySend());
        assertEquals(2,((List<?>)observer.snapshot().get("requestTransactions")).size());
        assertTrue(((Number)observer.snapshot().get("omittedRequestTransactions")).intValue()>0);
        assertTrue(fixture.store().admit(principal,original.id()).maySend());
        var admissions=((List<?>)observer.snapshot().get("admissionTransactions")).stream().map(JSON::map).toList();
        assertEquals(1,admissions.size());assertEquals("commit",admissions.getFirst().get("outcome"));
        assertTrue(((Number)admissions.getFirst().get("queryCount")).longValue()>0);
        assertEquals(0,observer.snapshot().get("omittedAdmissionTransactions"));
        assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        assertFalse(fixture.store().admit(principal,original.id()).maySend());
    }
    @Test void businessAtomicAdmissionUnknownAndRestartNeverReturnOrRefundAnotherOpportunity(){
        var original=provedRegistration(prepared.credential(),"atomic-turn");var fixture=atomicAdmission();assertTrue(fixture.store().admit(principal,original.id()).maySend());
        assertEquals("UNKNOWN",fixture.store().cancel(principal,original.id()).original().state());
        var restarted=atomicAdmission();assertFalse(restarted.store().get(principal,original.id()).maySend());assertFalse(restarted.store().admit(principal,original.id()).maySend());
        assertEquals("UNKNOWN",restarted.store().finish(principal,original.id(),false).original().state());
        assertEquals("UPSTREAM_FINISHED",restarted.store().finish(principal,original.id(),true).original().state());
        assertFalse(restarted.store().admit(principal,original.id()).maySend());
        var after=new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task());assertEquals(1,after.consumedCalls());assertEquals(0,after.releasedCalls());assertEquals(1,after.unresolvedConsumedCalls());
    }
    @Test void businessAtomicAdmissionSqlRequiresCompleteSendAndRetainsOriginalProof(){
        var original=provedRegistration(prepared.credential(),"atomic-turn");
        assertThrows(RuntimeException.class,()->store.tx(()->{jdbc.update("insert into enterprise_ai_native_request_admission(registration_id,hold_id,confirmation_hash) values(?::uuid,?::uuid,?)",original.id(),original.id(),original.confirmationHash());return null;}));
        assertEquals(0L,count("enterprise_ai_native_request_admission"));assertEquals(0L,count("enterprise_ai_native_request_hold"));
        var fixture=atomicAdmission();assertTrue(fixture.store().admit(principal,original.id()).maySend());
        for(String sql:List.of("delete from enterprise_ai_native_request_admission where registration_id=?::uuid",
            "update enterprise_ai_native_request_admission set admitted_at=clock_timestamp() where registration_id=?::uuid",
            "update enterprise_ai_native_request_registration set state='CANCELLED',version=version+1 where id=?::uuid"))
            assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update(sql,original.id()));
        assertEquals(original,registrationStore().get(principal,original.id()));assertFalse(fixture.store().get(principal,original.id()).maySend());
    }
    @Test void businessAtomicAdmissionCandidateAdoptsAndWithdrawsOldKeyInOneCommit(){
        var candidate=claimedCandidate();var original=provedRegistration(candidate.credential(),"business-turn");var fixture=atomicAdmission();
        assertEquals("ACTIVE",candidate.keys().coordinator().get(prepared.credential()).state());assertEquals(0L,count("enterprise_ai_native_credential_adoption"));
        clearInvocations(permissionGate);
        var result=fixture.store().admit(principal,original.id());assertTrue(result.maySend());assertEquals("SEND_CLAIMED",result.original().state());
        verify(permissionGate).requireCurrentBeforeCommit(anyLong(),anyString(),any());verify(permissionGate,never()).requireCurrentCommit(anyLong(),anyString(),any());
        assertEquals(1L,count("enterprise_ai_native_credential_adoption"));assertEquals("REVOKED",candidate.keys().coordinator().get(prepared.credential()).state());
        assertEquals("INVALIDATED",jdbc.queryForObject("select state from enterprise_ai_native_delivery where id=?::uuid",String.class,prepared.delivery()));
        assertEquals("ACTIVE",candidate.keys().coordinator().get(candidate.credential()).state());assertFalse(fixture.store().admit(principal,original.id()).maySend());
        assertEquals(2,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        verify(fixture.catalog(),never()).currentCommit(any());
    }
    @Test void businessAtomicAdmissionCandidateFailureRetainsOldKeyAndDoesNotCharge(){
        var candidate=claimedCandidate();var original=provedRegistration(candidate.credential(),"business-turn");var fixture=atomicAdmission();
        String keys=all("enterprise_ai_native_credential"),delivery=all("enterprise_ai_native_delivery"),holdsBefore=all("enterprise_ai_native_request_hold");
        doAnswer(call->{
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
                @Override public void beforeCommit(boolean readOnly){throw new EnterpriseException("NATIVE_PERMISSION_NOT_EFFECTIVE",409,"explicit expired evidence");}
            });return null;
        }).when(permissionGate).requireCurrentBeforeCommit(anyLong(),anyString(),any());
        assertThrows(EnterpriseException.class,()->fixture.store().admit(principal,original.id()));
        assertEquals(keys,all("enterprise_ai_native_credential"));assertEquals(delivery,all("enterprise_ai_native_delivery"));assertEquals(holdsBefore,all("enterprise_ai_native_request_hold"));
        assertEquals(0L,count("enterprise_ai_native_request_admission"));assertEquals(0L,count("enterprise_ai_native_credential_adoption"));assertEquals(original,registrationStore().get(principal,original.id()));
        assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
    }
    /** Production permission calculation, sync journal and ingress checks; native observation and model qualification are explicit fixtures. */
    private NativeDirectIngressService candidatePermissionEvidence() throws Exception {
        new NativeModelPermissionService(store,new ModelGrantPolicy(store,JSON,List.of(binding->List.of())),
            new NativeModelPermissionRepository(store,JSON)).calculatePending().orElseThrow();
        var api=mock(NativeV1AdminAdapter.class);String process=uuid();
        when(api.channelDigest()).thenReturn("8".repeat(64));when(api.teamPermissionWriterProcess()).thenReturn(process);
        when(api.observeProcessTeamModelAccess(anyString(),anyString(),anyString())).thenAnswer(call->{
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            return new NativeV1AdminAdapter.ProcessTeamModelAccessObservation(process,new NativeV1AdminAdapter.TeamModelAccessObservation(
                call.getArgument(1),call.getArgument(2),List.of("dw-model-200-r1-p2"),false,Instant.now()));
        });
        var sync=new NativeModelPermissionSyncService(new NativeModelPermissionSyncRepository(store,JSON),api);
        for(int i=0;i<3;i++)sync.tick();verify(api,never()).sendTrackedTeamModelAccess(anyString(),anyString(),anyString(),any());
        var fixture=new NativePermissionIngressFixture(store,JSON,permissionIngressRoot,ADMIN);var ingress=spy(fixture.ingress);
        permissionGate=new NativeModelPermissionEffectivenessService(store,JSON,fixture.channels,ingress);
        for(int i=0;i<3;i++)permissionGate.tick();
        assertEquals(3L,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_authentication where state='MATCHED' and usable_until>clock_timestamp()",Long.class));
        clearInvocations(ingress);return ingress;
    }
    @ParameterizedTest @ValueSource(ints={1,2,3})
    void businessAtomicAdmissionCandidatePermissionQueryObservation(int sample) throws Exception {
        var candidate=claimedCandidate();var ingress=candidatePermissionEvidence();var fixture=atomicAdmission();
        var original=provedRegistration(candidate.credential(),"business-turn");var observer=(NativeDiagnosticJdbcObservation)jdbc.getDataSource();
        var planningBefore=planningObservation();
        assertTrue(fixture.store().admit(principal,original.id()).maySend());
        var planningAfter=planningObservation();
        var transactions=((List<?>)observer.snapshot().get("admissionTransactions")).stream().map(JSON::map).toList();
        assertEquals(1,transactions.size());assertEquals("commit",transactions.getFirst().get("outcome"));assertEquals(0,observer.snapshot().get("omittedAdmissionTransactions"));
        long checks=mockingDetails(ingress).getInvocations().stream().filter(call->call.getMethod().getName().equals("requireCurrentCommit")).count();assertTrue(checks>0);
        assertEquals(1L,count("enterprise_ai_native_credential_adoption"));assertEquals("REVOKED",candidate.keys().coordinator().get(prepared.credential()).state());
        assertEquals("ACTIVE",candidate.keys().coordinator().get(candidate.credential()).state());
        assertEquals(2,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        assertFalse(fixture.store().admit(principal,original.id()).maySend());
        assertEquals(checks,mockingDetails(ingress).getInvocations().stream().filter(call->call.getMethod().getName().equals("requireCurrentCommit")).count());
        verify(fixture.catalog(),never()).currentCommit(any());
        java.nio.file.Files.writeString(Path.of("target/native-v2-candidate-permission-query-observation-"+sample+".json"),JSON.write(Map.of(
            "sample",sample,"transaction",transactions.getFirst(),"permissionIngressChecks",checks,"actualSupplierCalls",0,
            "qualificationFixture",true,"nativeAuthenticationObservationFixture",true,"permissionGateProduction",true,"duplicateMaySend",false,
            "planning",Map.of("before",planningBefore,"after",planningAfter))));
    }
    @ParameterizedTest @ValueSource(strings={"BATCH","INGRESS","EXPIRY"})
    void businessAtomicAdmissionCandidatePermissionLateFailureRollsBackAllMutations(String failure) throws Exception {
        var candidate=claimedCandidate();var ingress=candidatePermissionEvidence();var fixture=atomicAdmission();
        var original=provedRegistration(candidate.credential(),"business-turn");var changed=new AtomicBoolean();
        doAnswer(call->{
            call.callRealMethod();TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
                @Override public void beforeCommit(boolean readOnly){
                    assertEquals(1L,count("enterprise_ai_native_credential_adoption"));
                    assertEquals("SEND_CLAIMED",jdbc.queryForObject("select state from enterprise_ai_native_request_hold where id=?::uuid",String.class,original.id()));
                    assertEquals("REVOKED",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,prepared.credential()));
                    changed.set(true);
                    if(failure.equals("BATCH"))jdbc.update("update enterprise_ai_control_state set policy_epoch=policy_epoch+1 where instance_id=1");
                    else if(failure.equals("EXPIRY")){
                        var until=jdbc.queryForObject("select max(usable_until) from enterprise_ai_native_permission_authentication",Timestamp.class).toInstant();
                        try{Thread.sleep(Math.max(0,Duration.between(Instant.now(),until).toMillis())+50);}catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new AssertionError(interrupted);}
                    }
                }
            });return null;
        }).when(fixture.activation()).activateRegisteredCommit(any());
        if(failure.equals("INGRESS"))doAnswer(call->{
            if(changed.get())throw new EnterpriseException("NATIVE_DIRECT_INGRESS_UNAVAILABLE",409,"explicit final ingress failure");
            return call.callRealMethod();
        }).when(ingress).requireCurrentCommit(any());
        var frozen=new LinkedHashMap<String,String>();
        for(String table:List.of("enterprise_ai_task","enterprise_ai_generation","enterprise_ai_binding","enterprise_ai_native_credential","enterprise_ai_native_delivery",
            "enterprise_ai_native_credential_event","enterprise_ai_native_delivery_event","enterprise_ai_native_request_hold","enterprise_ai_native_authenticated_request",
            "enterprise_ai_native_turn_activation","enterprise_ai_native_credential_adoption","enterprise_ai_control_state","enterprise_audit"))frozen.put(table,all(table));
        var rejected=assertThrows(EnterpriseException.class,()->fixture.store().admit(principal,original.id()));assertTrue(changed.get());
        assertEquals(failure.equals("INGRESS")?"NATIVE_DIRECT_INGRESS_UNAVAILABLE":"NATIVE_PERMISSION_NOT_EFFECTIVE",rejected.code());
        frozen.forEach((table,value)->assertEquals(value,all(table),table));assertEquals(original,registrationStore().get(principal,original.id()));
        assertEquals(0L,count("enterprise_ai_native_request_admission"));assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
    }
    @Test void businessAtomicAdmissionGoalTurnsKeepOneGenerationAndCountEachActualRequest(){
        var fixture=atomicAdmission();var first=provedRegistration(prepared.credential(),"atomic-turn-1");assertTrue(fixture.store().admit(principal,first.id()).maySend());
        fixture.store().finish(principal,first.id(),true);var second=provedRegistration(prepared.credential(),"atomic-turn-2");assertTrue(fixture.store().admit(principal,second.id()).maySend());
        assertEquals(1L,count("enterprise_ai_native_turn_activation"));assertEquals(1L,count("enterprise_ai_goal_turn_activation"));
        assertEquals(2L,count("enterprise_ai_native_request_admission"));assertEquals(2,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        assertEquals("RUNNING",generation());
    }
    /** Real gateway TLS/HTTP and PG, with Main's HTTP mapping/signature exercised through MockMvc; login/native API/qualification are explicit fixtures. */
    @Test void businessRegistrationHttpFinalAdmissionAndOriginalRecoveryUseOnlyV2WireSemantics() throws Exception {
        var registrations=registrationStore();var fixture=atomicAdmission();
        var mvc=org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup(new HistoricalDesktopRequestRegistrationControllerFixture(registrations,JSON)).setControllerAdvice(new EnterpriseGateConfig.Errors()).build();
        withHoldHttp((client,oldBase)->{
            String base=oldBase.replace("native-request-holds","native-request-registrations");var owner=owner();
            String input=JSON.write(new GatewayRequestRegistrationController.Registration(2,NativeRequestRegistrationStore.PROFILE,owner.nativeKeyFingerprint(),owner.logicalRequestId(),owner.nativeThreadId(),"registration-turn","dw-model-200-r1-p2","b".repeat(64)));
            var registered=holdHttp(client,base,"POST",input);String id=registered.get("id").toString();var original=registrations.get(principal,id);
            assertEquals("REGISTERED",registered.get("state"));assertEquals(2,registered.get("schemaVersion"));assertFalse(registered.containsKey("maySend"));
            var query=org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/desktop/ai/native-request-registrations");
            for(var entry:registrationScope(original).entrySet())query.param(entry.getKey(),entry.getValue());
            var discovered=mvc.perform(query).andReturn().getResponse();assertEquals(200,discovered.getStatus(),discovered.getContentAsString());
            var found=JSON.map(JSON.read(discovered.getContentAsString(),Map.class).get("data"));assertEquals("NATIVE_REQUEST_REGISTRATION_DISCOVERY_V2",found.get("profile"));
            assertEquals(List.of(registered),found.get("registrations"));
            String proof=JSON.write(new DesktopRequestRegistrationController.Proof(2,NativeRequestRegistrationStore.PROFILE,registrationSignature(original)));
            var proved=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/desktop/ai/native-request-registrations/"+id+":prove").contentType("application/json").content(proof)).andReturn().getResponse();
            assertEquals(200,proved.getStatus(),proved.getContentAsString());assertEquals("PROVED",JSON.map(JSON.read(proved.getContentAsString(),Map.class).get("data")).get("state"));
            assertEquals("PREPARED",generation());assertEquals(0,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
            assertNull(holdHttp(client,base+"/"+id,"GET",null).get("execution"));String control=JSON.write(new GatewayRequestRegistrationController.Control(2,NativeRequestAdmissionStore.PROFILE));
            var admitted=holdHttp(client,base+"/"+id+":admit","POST",control);assertEquals(true,admitted.get("maySend"));assertEquals(NativeRequestAdmissionStore.PROFILE,admitted.get("profile"));
            var execution=JSON.map(admitted.get("execution"));assertEquals("NATIVE_REQUEST_EXECUTION_V2",execution.get("profile"));assertEquals("SEND_CLAIMED",execution.get("state"));
            assertEquals(false,holdHttp(client,base+"/"+id+":admit","POST",control).get("maySend"));
            var recovered=holdHttp(client,base+"/"+id,"GET",null);assertEquals("PROVED",JSON.map(recovered.get("registration")).get("state"));assertEquals(execution,recovered.get("execution"));assertFalse(recovered.containsKey("maySend"));
            var mainRead=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/desktop/ai/native-request-registrations/"+id)).andReturn().getResponse();
            assertEquals(200,mainRead.getStatus(),mainRead.getContentAsString());assertEquals(recovered,JSON.map(JSON.read(mainRead.getContentAsString(),Map.class).get("data")));
            var cancelled=holdHttp(client,base+"/"+id+":cancel","POST",control);assertEquals(false,cancelled.get("maySend"));assertEquals("UNKNOWN",JSON.map(cancelled.get("execution")).get("state"));
            String completion=JSON.write(new GatewayRequestRegistrationController.Completion(2,NativeRequestAdmissionStore.PROFILE,true));
            assertEquals("UPSTREAM_FINISHED",JSON.map(holdHttp(client,base+"/"+id+":finish","POST",completion).get("execution")).get("state"));
            assertEquals(false,holdHttp(client,base+"/"+id+":admit","POST",control).get("maySend"));
            assertEquals(1L,count("enterprise_ai_native_request_admission"));assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
            var legacy=java.net.http.HttpRequest.newBuilder(java.net.URI.create(base+"/"+id+":admit")).header("Content-Type","application/json").POST(java.net.http.HttpRequest.BodyPublishers.ofString("{\"schemaVersion\":1}")).build();
            assertEquals(400,client.send(legacy,java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            var oldClaim=java.net.http.HttpRequest.newBuilder(java.net.URI.create(base+"/"+id+":claim")).header("Content-Type","application/json").POST(java.net.http.HttpRequest.BodyPublishers.ofString(control)).build();
            assertEquals(405,client.send(oldClaim,java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            verify(fixture.policy(),never()).snapshot();verify(fixture.policy(),never()).catalog();verify(fixture.catalog(),never()).currentCommit(any());
        },registrations,fixture.store());
    }
    @ParameterizedTest @ValueSource(strings={"REGISTERED","PROVED"})
    void businessRegistrationCancellationBeforeAdmissionNeverChargesOrReopens(String state){
        var registrations=registrationStore();var fixture=atomicAdmission();var original=register(registrations,uuid());
        if(state.equals("PROVED"))registrations.prove(original.id(),registrationSignature(original));
        var cancelled=fixture.store().cancel(principal,original.id());assertFalse(cancelled.maySend());assertNull(cancelled.original());
        assertEquals("CANCELLED",registrations.snapshot(principal,original.id()).registration().state());assertNull(registrations.snapshot(principal,original.id()).execution());
        assertNull(fixture.store().cancel(principal,original.id()).original());assertThrows(EnterpriseException.class,()->fixture.store().admit(principal,original.id()));
        assertThrows(EnterpriseException.class,()->registrations.prove(original.id(),registrationSignature(original)));
        assertEquals("PREPARED",generation());assertEquals(0,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        assertEquals(0L,count("enterprise_ai_native_request_admission"));assertEquals(0L,count("enterprise_ai_native_request_hold"));
    }
    @Test void businessRegistrationCancellationRacesFinalAdmissionWithoutSqlFailureOrRefund() throws Exception {
        var one=atomicAdmission();var two=atomicAdmission();var original=provedRegistration(prepared.credential(),"registration-turn");var gate=new CountDownLatch(1);
        boolean sent;
        try(var pool=Executors.newFixedThreadPool(2)){
            var admit=pool.submit(()->{gate.await();try{return one.store().admit(principal,original.id()).maySend();}catch(EnterpriseException denied){assertEquals("NATIVE_REQUEST_ADMISSION_UNAVAILABLE",denied.code());return false;}});
            var cancel=pool.submit(()->{gate.await();return two.store().cancel(principal,original.id());});gate.countDown();sent=admit.get(30,TimeUnit.SECONDS);
            assertFalse(cancel.get(30,TimeUnit.SECONDS).maySend());
        }
        var snapshot=registrationStore().snapshot(principal,original.id());
        assertEquals(sent?"PROVED":"CANCELLED",snapshot.registration().state());
        if(sent){assertNotNull(snapshot.execution());assertEquals("UNKNOWN",snapshot.execution().state());assertFalse(one.store().admit(principal,original.id()).maySend());}
        else assertNull(snapshot.execution());
        assertEquals(sent?1:0,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        assertEquals(sent?1L:0L,count("enterprise_ai_native_request_admission"));
    }
    @Test void businessRegistrationDiscoveryRejectsAmbiguityAndForeignScopeAndRequiresCurrentSession(){
        var registrations=registrationStore();var first=register(registrations,uuid());var scope=registrationDiscovery(first);
        assertEquals(List.of(first),registrations.desktopDiscover(scope));
        assertEquals(first,registrations.desktopGet(first.id()).registration());assertNull(registrations.desktopGet(first.id()).execution());
        var foreign=new DiscoveryScope(uuid(),scope.generation(),scope.credentialId(),scope.bindingId(),scope.leaseId(),scope.executionInstanceId(),scope.nativeThreadId(),scope.nativeTurnId());
        assertEquals("NOT_FOUND",assertThrows(EnterpriseException.class,()->registrations.desktopDiscover(foreign)).code());
        var second=register(registrations,uuid());assertEquals("NATIVE_REQUEST_REGISTRATION_AMBIGUOUS",assertThrows(EnterpriseException.class,()->registrations.desktopDiscover(scope)).code());
        atomicAdmission().store().cancel(principal,second.id());assertEquals(List.of(first),registrations.desktopDiscover(scope));
        registrations.prove(first.id(),registrationSignature(first));assertEquals(List.of(),registrations.desktopDiscover(scope));
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
        assertThrows(EnterpriseException.class,()->registrations.desktopDiscover(scope));assertThrows(EnterpriseException.class,()->registrations.desktopGet(first.id()));
        assertEquals("PROVED",registrations.snapshot(principal,first.id()).registration().state());assertEquals(0L,count("enterprise_ai_native_request_hold"));
    }
    @Test void businessRegistrationDesktopObservationDoesNotWaitForMutationLocksAndRejectsCommittedRevocation() throws Exception {
        var registrations=registrationStore();var original=register(registrations,uuid());var scope=registrationDiscovery(original);
        var written=new CountDownLatch(1);var release=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)){
            var mutation=pool.submit(()->store.tx(()->{
                store.lockInstance();jdbc.queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");
                jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());written.countDown();
                try{assertTrue(release.await(10,TimeUnit.SECONDS));}catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new AssertionError(interrupted);}return null;
            }));
            try{assertTrue(written.await(10,TimeUnit.SECONDS));pool.submit(()->{
                assertEquals(List.of(original),registrations.desktopDiscover(scope));
                var snapshot=registrations.desktopGet(original.id());assertEquals(original,snapshot.registration());assertNull(snapshot.execution());
                return null;
            }).get(2,TimeUnit.SECONDS);
            }finally{release.countDown();}mutation.get(10,TimeUnit.SECONDS);
        }
        assertThrows(EnterpriseException.class,()->registrations.desktopDiscover(scope));
        assertThrows(EnterpriseException.class,()->registrations.desktopGet(original.id()));
        assertEquals(0L,count("enterprise_ai_native_request_admission"));assertEquals(0L,count("enterprise_ai_native_request_hold"));
    }
    @Test void businessRegistrationSnapshotDoesNotBlockOnUncommittedProofOrInventSendState() throws Exception {
        var registrations=registrationStore();var original=register(registrations,uuid());var written=new CountDownLatch(1);var release=new CountDownLatch(1);
        String hash=ExecutionProof.hash(registrationSignature(original).getBytes(java.nio.charset.StandardCharsets.US_ASCII));
        try(var pool=Executors.newFixedThreadPool(2)){
            var mutation=pool.submit(()->store.tx(()->{
                store.lockInstance();jdbc.queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");
                jdbc.update("update enterprise_ai_native_request_registration set state='PROVED',confirmation_hash=?,version=version+1 where id=?::uuid",hash,original.id());written.countDown();
                try{assertTrue(release.await(10,TimeUnit.SECONDS));}catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new AssertionError(interrupted);}return null;
            }));
            try{assertTrue(written.await(10,TimeUnit.SECONDS));var snapshot=pool.submit(()->registrations.snapshot(principal,original.id())).get(2,TimeUnit.SECONDS);
                assertEquals(original,snapshot.registration());assertNull(snapshot.execution());
            }finally{release.countDown();}
            mutation.get(10,TimeUnit.SECONDS);
        }
        var snapshot=registrations.snapshot(principal,original.id());assertEquals("PROVED",snapshot.registration().state());assertNull(snapshot.execution());
    }
    @Test void businessV2SentDeadlineRequiresCommittedAdmissionAndCannotRecoverUnknownOrCompletedSend(){
        var fixture=atomicAdmission();var registrations=registrationStore();var original=register(registrations,uuid());
        assertThrows(EnterpriseException.class,()->fixture.store().executionDeadline(principal,original.id()));
        registrations.prove(original.id(),registrationSignature(original));assertThrows(EnterpriseException.class,()->fixture.store().executionDeadline(principal,original.id()));
        assertTrue(fixture.store().admit(principal,original.id()).maySend());var observation=fixture.store().executionDeadline(principal,original.id());
        assertEquals(2,observation.schemaVersion());assertEquals("NATIVE_SENT_REQUEST_EXECUTION_DEADLINE_V2",observation.profile());assertEquals(original.id(),observation.registrationId());
        assertEquals(original.ownerHash(),observation.ownerHash());assertFalse(observation.maySend());
        assertThrows(IllegalStateException.class,()->store.tx(()->fixture.store().executionDeadline(principal,original.id())));
        fixture.store().cancel(principal,original.id());assertThrows(EnterpriseException.class,()->fixture.store().executionDeadline(principal,original.id()));
        fixture.store().finish(principal,original.id(),true);assertThrows(EnterpriseException.class,()->fixture.store().executionDeadline(principal,original.id()));
        assertFalse(fixture.store().admit(principal,original.id()).maySend());assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        verify(fixture.catalog(),never()).currentCommit(any());
    }
    @Test void businessV2SentDeadlineActivityCeilingMatchesOriginalIndependentCaps(){v2SentDeadlineMatchesCaps(false);}
    @Test void businessV2SentDeadlineLeaseCeilingMatchesOriginalIndependentCaps(){v2SentDeadlineMatchesCaps(true);}
    private void v2SentDeadlineMatchesCaps(boolean leaseEarlier){
        var fixture=atomicAdmission();var original=provedRegistration(prepared.credential(),"v2-sent-turn");assertTrue(fixture.store().admit(principal,original.id()).maySend());
        var source=jdbc.queryForMap("""
            select least(p.runtime_expires_at,s.expires_at,e.expires_at) authority,
                least(p.runtime_expires_at,s.expires_at,e.expires_at,l.expires_at) deadline
            from enterprise_ai_generation_preparation p join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
                join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
                join enterprise_ai_binding_lease l on l.id=p.lease_id where p.task_id=?::uuid
            """,prepared.task());
        var limits=new HistoricalTaskExecutionLimitFixture(store,"3","120","2");var expected=store.tx(()->List.of(
            limits.capActiveDeadlineCommit(prepared.task(),EnterpriseStore.instant(source.get("deadline"))),
            limits.capActiveDeadlineCommit(prepared.task(),EnterpriseStore.instant(source.get("authority")))));
        String before=all("enterprise_ai_native_request_hold"),clock=all("enterprise_ai_task_generation_clock"),audit=all("enterprise_audit");
        var actual=fixture.store().executionDeadline(principal,original.id());assertEquals(expected.getFirst(),actual.expiresAt());assertEquals(expected.getLast(),actual.authorityExpiresAt());
        assertEquals(leaseEarlier,actual.expiresAt().isBefore(actual.authorityExpiresAt()));assertFalse(actual.maySend());
        assertEquals(before,all("enterprise_ai_native_request_hold"));assertEquals(clock,all("enterprise_ai_task_generation_clock"));assertEquals(audit,all("enterprise_audit"));
        verify(fixture.policy(),never()).snapshot();verify(fixture.policy(),never()).catalog();verify(fixture.catalog(),never()).currentCommit(any());
    }
    @ParameterizedTest @ValueSource(strings={"SESSION","AUTH","ACCOUNT","ROLE","KEY","LEASE","POLICY","CATALOG","AUTH_FAILURE","CLOCK_UNKNOWN","GATEWAY","STOP"})
    void businessV2SentDeadlineRejectsCurrentAuthorityLossWithoutRefund(String source){
        var fixture=atomicAdmission();var original=provedRegistration(prepared.credential(),"v2-sent-turn");assertTrue(fixture.store().admit(principal,original.id()).maySend());
        assertFalse(fixture.store().executionDeadline(principal,original.id()).maySend());
        switch(source){
            case "SESSION"->jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
            case "AUTH"->jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=42");
            case "ACCOUNT"->jdbc.update("update sys_user set account_status='DISABLED' where user_id=42");
            case "ROLE"->jdbc.update("delete from sys_user_role where user_id=42");
            case "KEY"->store.tx(()->{new GatewayCredentialRevocationService(store).revokeCommit(prepared.credential(),prepared.delivery());return null;});
            case "LEASE"->new HistoricalGatewayBindingLeaseFixture(store).revoke(prepared.lease());
            case "POLICY"->jdbc.update("update enterprise_ai_control_state set policy_epoch=policy_epoch+1 where instance_id=1");
            case "CATALOG"->jdbc.update("update enterprise_ai_control_state set catalog_version=catalog_version+1 where instance_id=1");
            case "AUTH_FAILURE"->holds.failCredentialAuthentication(principal,original.owner().nativeKeyFingerprint());
            case "CLOCK_UNKNOWN"->jdbc.update("update enterprise_ai_task_generation_clock set state='UNKNOWN' where task_id=?::uuid",prepared.task());
            case "GATEWAY"->store.tx(()->{identities.revoke(principal.id());return null;});
            case "STOP"->assertEquals("ACCEPTED",recordLifecycle(lifecycle(),lifecycleIntent("STOP",original.nativeTurnId(),null)).get("state"));
            default->throw new AssertionError(source);
        }
        assertThrows(EnterpriseException.class,()->fixture.store().executionDeadline(principal,original.id()));
        assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());assertEquals(1L,count("enterprise_ai_native_request_admission"));
    }
    @Test void businessV2SentDeadlineDoesNotWaitForRootControlRequestOrSessionMutationLocks() throws Exception {
        var fixture=atomicAdmission();var original=provedRegistration(prepared.credential(),"v2-sent-turn");assertTrue(fixture.store().admit(principal,original.id()).maySend());
        var written=new CountDownLatch(1);var release=new CountDownLatch(1);
        try(var pool=Executors.newFixedThreadPool(2)){
            var mutation=pool.submit(()->store.tx(()->{
                store.lockInstance();jdbc.queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");
                jdbc.queryForMap("select id from enterprise_ai_native_request_hold where id=?::uuid for update",original.id());
                jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());written.countDown();
                try{assertTrue(release.await(10,TimeUnit.SECONDS));}catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new AssertionError(interrupted);}return null;
            }));
            try{assertTrue(written.await(10,TimeUnit.SECONDS));var observed=pool.submit(()->fixture.store().executionDeadline(principal,original.id())).get(2,TimeUnit.SECONDS);
                assertFalse(observed.maySend());assertTrue(observed.expiresAt().isAfter(observed.observedAt()));
            }finally{release.countDown();}mutation.get(10,TimeUnit.SECONDS);
        }
        assertThrows(EnterpriseException.class,()->fixture.store().executionDeadline(principal,original.id()));
    }
    @Test void businessV2SentDeadlineRequiresSignedRenewalAndRejectsRawLeaseAdvance(){
        var fixture=atomicAdmission();var original=provedRegistration(prepared.credential(),"v2-sent-turn");assertTrue(fixture.store().admit(principal,original.id()).maySend());
        String frozen=all("enterprise_ai_native_request_hold");var input=replacementIntent();assertEquals("ACCEPTED",prepareReplacement(signedReplacement(),input).get("state"));
        var result=fixture.store().executionDeadline(principal,original.id());assertEquals("2",result.leaseSequence());assertFalse(result.maySend());assertEquals(frozen,all("enterprise_ai_native_request_hold"));
        new HistoricalGatewayBindingLeaseFixture(store).renew(prepared.lease(),2);assertThrows(EnterpriseException.class,()->fixture.store().executionDeadline(principal,original.id()));
    }
    @Test void businessV2SentDeadlineAfterOriginalExpiryAndCandidateAdoptionKeepsOldInflightRequest() throws Exception {
        var fixture=atomicAdmission();var original=provedRegistration(prepared.credential(),"v2-sent-turn");assertTrue(fixture.store().admit(principal,original.id()).maySend());
        var input=replacementIntent();assertEquals("ACCEPTED",prepareReplacement(signedReplacement(),input).get("state"));var candidate=claimedReplacement(input.operationId());
        awaitOriginalExpiry();var before=fixture.store().executionDeadline(principal,original.id());assertEquals("2",before.leaseSequence());
        var next=provedRegistration(candidate.credential(),original.nativeTurnId());assertTrue(fixture.store().admit(principal,next.id()).maySend());
        assertEquals("REVOKED",candidate.keys().coordinator().get(prepared.credential()).state());
        assertEquals(before.expiresAt(),fixture.store().executionDeadline(principal,original.id()).expiresAt());assertFalse(fixture.store().executionDeadline(principal,next.id()).maySend());
        assertFalse(fixture.store().admit(principal,original.id()).maySend());assertEquals(2,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
    }
    @Test void businessV2SentGoalLaterTurnUsesOriginalTaskClock(){
        var fixture=atomicAdmission();var first=provedRegistration(prepared.credential(),"v2-goal-1");assertTrue(fixture.store().admit(principal,first.id()).maySend());
        var before=fixture.store().executionDeadline(principal,first.id());fixture.store().finish(principal,first.id(),true);
        var next=provedRegistration(prepared.credential(),"v2-goal-2");assertTrue(fixture.store().admit(principal,next.id()).maySend());
        assertEquals(before.authorityExpiresAt(),fixture.store().executionDeadline(principal,next.id()).authorityExpiresAt());
        assertEquals(1L,count("enterprise_ai_native_turn_activation"));assertEquals(1L,count("enterprise_ai_goal_turn_activation"));
    }
    @Test void businessV2SentDeadlineActiveTimeExpiryCannotExtendOrRefundOriginalRequest() throws Exception {
        var fixture=atomicAdmission();var original=provedRegistration(prepared.credential(),"v2-sent-turn");assertTrue(fixture.store().admit(principal,original.id()).maySend());
        var before=fixture.store().executionDeadline(principal,original.id());String sent=all("enterprise_ai_native_request_hold"),clocks=all("enterprise_ai_task_generation_clock");
        assertEquals(before.authorityExpiresAt(),before.expiresAt());
        // Wait for the actual PG-derived ceiling; neither the clock nor frozen policy is rewritten for expiry.
        long remaining=Duration.between(Instant.now(),before.expiresAt()).toMillis();assertTrue(remaining>0&&remaining<=10000);Thread.sleep(remaining+100);
        assertEquals("TASK_ACTIVE_TIME_LIMIT_EXCEEDED",assertThrows(EnterpriseException.class,()->fixture.store().executionDeadline(principal,original.id())).code());
        assertEquals(sent,all("enterprise_ai_native_request_hold"));assertEquals(clocks,all("enterprise_ai_task_generation_clock"));
        assertFalse(fixture.store().admit(principal,original.id()).maySend());assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
    }
    @Test void businessV2SentDeadlineAfterClosedGenerationsSubtractsOriginalElapsedTime() throws Exception {
        Thread.sleep(20);closeContinuationOriginal();adoptContinuation(prepareContinuation(continuationIntent("1")));issueAndClaimMetadata(NATIVE_AUTHENTICATION_FIXTURE_KEY+"-v2-deadline");
        var fixture=atomicAdmission();var original=provedRegistration(prepared.credential(),"v2-second-generation");assertTrue(fixture.store().admit(principal,original.id()).maySend());
        var rows=jdbc.queryForList("select opened_at,closed_at from enterprise_ai_task_generation_clock where task_id=?::uuid order by generation",prepared.task());assertEquals(2,rows.size());
        Duration prior=Duration.between(EnterpriseStore.instant(rows.getFirst().get("opened_at")),EnterpriseStore.instant(rows.getFirst().get("closed_at")));
        Instant opened=EnterpriseStore.instant(rows.getLast().get("opened_at")),expected=opened.plusSeconds(120).minus(prior);assertTrue(prior.toMillis()>=20);
        String clocks=all("enterprise_ai_task_generation_clock");var result=fixture.store().executionDeadline(principal,original.id());
        assertEquals(expected,result.authorityExpiresAt());assertEquals(expected,result.expiresAt());assertTrue(result.expiresAt().isBefore(opened.plusSeconds(120)));assertFalse(result.maySend());
        assertEquals(clocks,all("enterprise_ai_task_generation_clock"));assertEquals(2,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        verify(fixture.policy(),never()).snapshot();verify(fixture.catalog(),never()).currentCommit(any());
    }
    @Test void businessV2SentDeadlineHttpUsesActualMtlsAndNeverAcceptsExtensionOrSend() throws Exception {
        var fixture=atomicAdmission();var original=provedRegistration(prepared.credential(),"v2-sent-turn");assertTrue(fixture.store().admit(principal,original.id()).maySend());
        withHoldHttp((client,oldBase)->{
            String path=oldBase.replace("native-request-holds","native-request-registrations")+"/"+original.id()+"/execution-deadline";
            var result=holdHttp(client,path,"GET",null);assertEquals(2,result.get("schemaVersion"));assertEquals("NATIVE_SENT_REQUEST_EXECUTION_DEADLINE_V2",result.get("profile"));
            assertEquals(original.id(),result.get("registrationId"));assertEquals(false,result.get("maySend"));assertFalse(result.containsKey("holdId"));
            for(String suffix:List.of("?expiresAt=2099","?maySend=true"))assertEquals(400,client.send(java.net.http.HttpRequest.newBuilder(java.net.URI.create(path+suffix)).GET().build(),java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            assertEquals(405,client.send(java.net.http.HttpRequest.newBuilder(java.net.URI.create(path)).POST(java.net.http.HttpRequest.BodyPublishers.ofString("{}")).build(),java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
        },registrationStore(),fixture.store());
    }
    /** Paired same-source observations; no SQL text/parameters or supplier traffic. This is not an end-to-end latency claim. */
    @Test void businessV2SentDeadlineQueryObservation() throws Exception {
        var fixture=atomicAdmission();var original=provedRegistration(prepared.credential(),"v2-sent-turn");assertTrue(fixture.store().admit(principal,original.id()).maySend());businessAuthority();
        String before=all("enterprise_ai_native_request_hold");var observer=(NativeDiagnosticJdbcObservation)jdbc.getDataSource();var samples=new ArrayList<Map<String,Object>>();
        for(int i=0;i<5;i++)for(String protocol:List.of("V1","V2")){
            int start=((List<?>)observer.snapshot().get("slowQueries")).size();
            if(protocol.equals("V1"))assertFalse(holds.executionDeadline(principal,original.id()).maySend());else assertFalse(fixture.store().executionDeadline(principal,original.id()).maySend());
            var records=(List<?>)observer.snapshot().get("slowQueries");var transactions=records.subList(start,records.size()).stream().map(JSON::map).filter(v->"TRANSACTION".equals(v.get("kind"))).toList();
            assertEquals(1,transactions.size());var sample=new LinkedHashMap<>(transactions.getFirst());sample.put("protocol",protocol);sample.put("sample",i+1);samples.add(sample);
        }
        long oldMin=samples.stream().filter(v->v.get("protocol").equals("V1")).mapToLong(v->EnterpriseStore.number(v.get("queryCount"))).min().orElseThrow();
        long newMax=samples.stream().filter(v->v.get("protocol").equals("V2")).mapToLong(v->EnterpriseStore.number(v.get("queryCount"))).max().orElseThrow();assertTrue(newMax<oldMin);
        assertEquals(before,all("enterprise_ai_native_request_hold"));verify(fixture.policy(),never()).snapshot();verify(fixture.catalog(),never()).currentCommit(any());
        java.nio.file.Files.writeString(Path.of("target/native-v2-sent-deadline-query-observation.json"),JSON.write(Map.of("samples",samples,"sqlTextOrParametersRecorded",false,"sameRequest",true,"maySend",false)));
    }
    private DiscoveryScope registrationDiscovery(NativeRequestRegistrationStore.Registration original){var o=original.owner();return new DiscoveryScope(o.taskId(),o.generation(),o.credentialId(),o.bindingId(),o.leaseId(),o.executionInstanceId(),o.nativeThreadId(),original.nativeTurnId());}
    private Map<String,String> registrationScope(NativeRequestRegistrationStore.Registration original){
        var scope=registrationDiscovery(original);return Map.of("taskId",scope.taskId(),"generation",scope.generation(),"credentialId",scope.credentialId(),"bindingId",scope.bindingId(),
            "leaseId",scope.leaseId(),"executionInstanceId",scope.executionInstanceId(),"nativeThreadId",scope.nativeThreadId(),"nativeTurnId",scope.nativeTurnId());
    }
    @Test void businessCurrentV2RetirementKeepsOriginalRecoveryAndCleanupOnActualMtls() throws Exception {
        var registrations=registrationStore();var fixture=atomicAdmission();
        var original=provedRegistration(prepared.credential(),"current-retired-v2-turn");
        assertTrue(fixture.store().admit(principal,original.id()).maySend(),"Only the explicit historical fixture seeds a sent request");
        var priorRegistrations=all("enterprise_ai_native_request_registration");var priorAdmissions=all("enterprise_ai_native_request_admission");var priorHolds=all("enterprise_ai_native_request_hold");
        var transport=new GatewayTlsTransport("127.0.0.1",0,tls.server.toString(),tls.password,tls.trust.toString(),tls.password);
        var application=new org.springframework.web.context.support.AnnotationConfigWebApplicationContext();
        application.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("current-v2-retirement",Map.of("enterprise.enabled","true","enterprise.ai.gateway.enabled","true")));
        application.addBeanFactoryPostProcessor(beans->{beans.registerSingleton("currentRegistrations",registrations.currentStore());beans.registerSingleton("currentAdmissions",fixture.store().currentStore());beans.registerSingleton("currentJson",JSON);});
        application.register(CurrentRetiredRequestHttpConfiguration.class);
        var factory=new org.springframework.boot.jetty.servlet.JettyServletWebServerFactory();factory.setAddress(java.net.InetAddress.getLoopbackAddress());factory.setPort(0);factory.addServerCustomizers(transport::install);
        var server=factory.getWebServer(context->{
            application.setServletContext(context);var servlet=context.addServlet("current-v2",new org.springframework.web.servlet.DispatcherServlet(application));servlet.setLoadOnStartup(1);servlet.addMapping("/");
            var physical=context.addFilter("current-mtls",new GatewayServiceFilter(transport,identities));physical.addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST),false,"/*");
            var gate=context.addFilter("current-gate",new EnterpriseGateFilter(mock(EnterpriseAuthService.class),mock(EnterpriseSessions.class)));gate.addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST),true,"/*");
        });
        try{
            server.start();var client=tls.client("worker");String base="https://localhost:"+transport.localPort()+"/enterprise/internal/ai/native-request-registrations";
            for(String path:List.of(base,base+"/"+original.id()+":admit")){
                var request=java.net.http.HttpRequest.newBuilder(java.net.URI.create(path)).timeout(Duration.ofSeconds(10)).header("Content-Type","application/json").POST(java.net.http.HttpRequest.BodyPublishers.ofString("not-json")).build();
                var response=client.send(request,java.net.http.HttpResponse.BodyHandlers.ofString());assertEquals(410,response.statusCode(),response.body());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",JSON.read(response.body(),Map.class).get("errorCode"));assertEquals("no-store",response.headers().firstValue("cache-control").orElseThrow());
            }
            assertEquals(priorRegistrations,all("enterprise_ai_native_request_registration"));assertEquals(priorAdmissions,all("enterprise_ai_native_request_admission"));assertEquals(priorHolds,all("enterprise_ai_native_request_hold"));
            var snapshot=holdHttp(client,base+"/"+original.id(),"GET",null);assertEquals("NATIVE_REQUEST_SNAPSHOT_V2",snapshot.get("profile"));assertFalse(snapshot.containsKey("maySend"));assertEquals("SEND_CLAIMED",JSON.map(snapshot.get("execution")).get("state"));
            String control=JSON.write(new GatewayRequestRegistrationController.Control(2,NativeRequestAdmissionStore.PROFILE));
            var cancelled=holdHttp(client,base+"/"+original.id()+":cancel","POST",control);assertEquals(false,cancelled.get("maySend"));assertEquals("UNKNOWN",JSON.map(cancelled.get("execution")).get("state"));
            for(boolean finished:new boolean[]{false,true}){
                String completion=JSON.write(new GatewayRequestRegistrationController.Completion(2,NativeRequestAdmissionStore.PROFILE,finished));
                var result=holdHttp(client,base+"/"+original.id()+":finish","POST",completion);assertEquals(false,result.get("maySend"));assertEquals(finished?"UPSTREAM_FINISHED":"UNKNOWN",JSON.map(result.get("execution")).get("state"));
            }
            assertEquals("UPSTREAM_FINISHED",JSON.map(holdHttp(client,base+"/"+original.id(),"GET",null).get("execution")).get("state"));
            assertFalse(fixture.store().currentStore().get(principal,original.id()).maySend());assertEquals(1L,count("enterprise_ai_native_request_admission"));assertEquals(1,new HistoricalTaskExecutionLimitFixture(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        }finally{server.stop();application.close();}
    }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.web.servlet.config.annotation.EnableWebMvc
    @org.springframework.context.annotation.Import({GatewayRequestRegistrationController.class,EnterpriseGateConfig.Errors.class})
    static class CurrentRetiredRequestHttpConfiguration { }
    @Test void businessCurrentV1RetirementKeepsOriginalRecoveryAndSecurityCleanupOnActualMtls() throws Exception {
        businessAuthority();var original=businessObserve(uuid());confirm(original);assertTrue(holds.claim(principal,original.id()).maySend(),"Historical fixture seeds the original sent request only");
        var beforeHolds=all("enterprise_ai_native_request_hold");var beforeSources=all("enterprise_ai_native_authenticated_request");
        var beforeActivations=all("enterprise_ai_native_turn_activation");var beforeLimits=all("enterprise_ai_task_execution_limit");
        var transport=new GatewayTlsTransport("127.0.0.1",0,tls.server.toString(),tls.password,tls.trust.toString(),tls.password);
        var application=new org.springframework.web.context.support.AnnotationConfigWebApplicationContext();
        application.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("current-v2-retirement",Map.of("enterprise.enabled","true","enterprise.ai.gateway.enabled","true")));
        application.addBeanFactoryPostProcessor(beans->{beans.registerSingleton("currentHolds",holds.currentStore());beans.registerSingleton("currentJson",JSON);});
        application.register(CurrentRetiredHoldHttpConfiguration.class);
        var factory=new org.springframework.boot.jetty.servlet.JettyServletWebServerFactory();factory.setAddress(java.net.InetAddress.getLoopbackAddress());factory.setPort(0);factory.addServerCustomizers(transport::install);
        var server=factory.getWebServer(context->{
            application.setServletContext(context);var servlet=context.addServlet("current-v1",new org.springframework.web.servlet.DispatcherServlet(application));servlet.setLoadOnStartup(1);servlet.addMapping("/");
            var physical=context.addFilter("current-mtls",new GatewayServiceFilter(transport,identities));physical.addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST),false,"/*");
            var gate=context.addFilter("current-gate",new EnterpriseGateFilter(mock(EnterpriseAuthService.class),mock(EnterpriseSessions.class)));gate.addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST),true,"/*");
        });
        try{
            server.start();var client=tls.client("worker");String base="https://localhost:"+transport.localPort()+"/enterprise/internal/ai/native-request-holds";
            for(String path:List.of(base,base+"/"+original.id()+":claim")){
                var request=java.net.http.HttpRequest.newBuilder(java.net.URI.create(path)).timeout(Duration.ofSeconds(10)).header("Content-Type","application/json").POST(java.net.http.HttpRequest.BodyPublishers.ofString("not-json")).build();
                var response=client.send(request,java.net.http.HttpResponse.BodyHandlers.ofString());assertEquals(410,response.statusCode(),response.body());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",JSON.read(response.body(),Map.class).get("errorCode"));assertEquals("no-store",response.headers().firstValue("cache-control").orElseThrow());
            }
            assertEquals(beforeHolds,all("enterprise_ai_native_request_hold"));assertEquals(beforeSources,all("enterprise_ai_native_authenticated_request"));assertEquals(beforeActivations,all("enterprise_ai_native_turn_activation"));assertEquals(beforeLimits,all("enterprise_ai_task_execution_limit"));
            var snapshot=holdHttp(client,base+"/"+original.id(),"GET",null);assertEquals("SEND_CLAIMED",snapshot.get("state"));assertFalse(snapshot.containsKey("maySend"));assertEquals(original.expiresAt().toString(),snapshot.get("expiresAt"));assertEquals(original.nonce(),snapshot.get("nonce"));
            String control=JSON.write(new GatewayRequestHoldController.Control(1));
            var cancelled=holdHttp(client,base+"/"+original.id()+":cancel","POST",control);assertEquals("UNKNOWN",cancelled.get("state"));assertFalse(cancelled.containsKey("maySend"));
            for(boolean finished:new boolean[]{false,true}){
                var result=holdHttp(client,base+"/"+original.id()+":finish","POST",JSON.write(new GatewayRequestHoldController.Completion(1,finished)));
                assertEquals(finished?"UPSTREAM_FINISHED":"UNKNOWN",result.get("state"));assertFalse(result.containsKey("maySend"));
            }
            var denied=holdHttp(client,base+"/"+original.id()+":authentication-failed","POST",control);assertEquals("NATIVE_AUTHENTICATION_TERMINATED",denied.get("errorCode"));assertEquals(original.id(),denied.get("holdId"));assertFalse(denied.containsKey("maySend"));
            var credentialDenied=holdHttp(client,base+"/credential-authentication-failed","POST",JSON.write(new GatewayRequestHoldController.CredentialFailure(1,original.owner().nativeKeyFingerprint())));assertEquals(original.owner().taskId(),credentialDenied.get("taskId"));assertEquals(original.owner().generation(),credentialDenied.get("generation"));assertEquals("NATIVE_AUTHENTICATION_TERMINATED",credentialDenied.get("errorCode"));assertFalse(credentialDenied.containsKey("maySend"));
            var recovered=holds.currentStore().get(principal,original.id());assertEquals("UPSTREAM_FINISHED",recovered.state());assertEquals(original.expiresAt(),recovered.expiresAt());assertEquals(original.nonce(),recovered.nonce());assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals(1L,count("enterprise_ai_native_authentication_failure"));assertEquals(1L,count("enterprise_ai_native_credential_authentication_failure"));
        }finally{server.stop();application.close();}
    }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.web.servlet.config.annotation.EnableWebMvc
    @org.springframework.context.annotation.Import({GatewayRequestHoldController.class,EnterpriseGateConfig.Errors.class})
    static class CurrentRetiredHoldHttpConfiguration { }
    @Test void businessCurrentTaskHistoryRemainsReadableAfterAllFourCreationWritesRetire() throws Exception {
        var main=continuationMain();var tasks=new DesktopTaskService(store,main,new ExecutionInstanceService(store,main),new TaskExecutionLimitService(store));var generations=new DesktopGenerationService(store,main,JSON);
        doReturn(main.requireDesktop()).when(main).resolve(any());
        var mvc=org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup(new DesktopTaskController(tasks,generations,main),new DesktopGenerationController(main)).setControllerAdvice(new EnterpriseGateConfig.Errors()).addFilters(new EnterpriseGateFilter(mock(EnterpriseAuthService.class),main)).build();
        var tables=List.of("enterprise_ai_task","enterprise_ai_desktop_task_owner","enterprise_ai_task_create_challenge","enterprise_ai_generation","enterprise_ai_generation_challenge","enterprise_ai_generation_control_receipt","enterprise_ai_generation_preparation","enterprise_ai_task_execution_limit","enterprise_ai_task_execution_pointer","enterprise_ai_task_generation_clock");
        var before=new LinkedHashMap<String,String>();for(String table:tables)before.put(table,all(table));
        for(String path:List.of("/desktop/ai/tasks/challenges","/desktop/ai/tasks","/desktop/ai/tasks/"+prepared.task()+"/generations/challenges","/desktop/ai/tasks/"+prepared.task()+"/generations")){
            var response=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path).servletPath(path).contentType("application/json").content("not-json")).andReturn().getResponse();assertEquals(410,response.getStatus(),response.getContentAsString());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",JSON.read(response.getContentAsString(),Map.class).get("errorCode"));assertEquals("no-store",response.getHeader("Cache-Control"));
        }
        String taskPath="/desktop/ai/tasks/"+prepared.task();var read=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(taskPath).servletPath(taskPath)).andReturn().getResponse();assertEquals(200,read.getStatus(),read.getContentAsString());var data=JSON.map(JSON.read(read.getContentAsString(),Map.class).get("data"));assertEquals(prepared.task(),data.get("taskId"));assertEquals(false,data.get("runtimeQualified"));assertFalse(data.containsKey("maySend"));
        var first=tasks.executionDeadline(prepared.task());var second=tasks.executionDeadline(prepared.task());assertEquals(first.get("expiresAt"),second.get("expiresAt"));assertEquals(false,first.get("executionAuthorized"));for(String table:tables)assertEquals(before.get(table),all(table),table);
    }
    @Test void businessCurrentAuthorityRetirementRejectsActivationAndDispatchWithoutChangingOriginalFacts(){
        var history=businessAuthority();var held=businessObserve(uuid());confirm(held);assertTrue(holds.claim(principal,held.id()).maySend());var original=holds.get(principal,held.id());var current=history.currentAuthority();
        var tables=List.of("enterprise_ai_native_turn_activation","enterprise_ai_goal_turn_activation","enterprise_ai_native_credential_adoption","enterprise_ai_native_request_hold","enterprise_ai_native_authenticated_request","enterprise_ai_native_credential","enterprise_ai_generation","enterprise_ai_binding","enterprise_ai_task","enterprise_ai_task_execution_limit","enterprise_ai_task_execution_pointer","enterprise_ai_task_generation_clock");
        var before=new LinkedHashMap<String,String>();for(String table:tables)before.put(table,all(table));
        var deadline=store.tx(()->current.executionDeadlineCommit(original));
        for(boolean dispatch:List.of(false,true)){
            var denied=assertThrows(EnterpriseException.class,()->store.tx(()->{if(dispatch)current.requireDispatchCommit(original);else current.confirmTurnCommit(original);return null;}));assertEquals(410,denied.status());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",denied.code());
        }
        for(Phase phase:Phase.values()){
            var denied=assertThrows(EnterpriseException.class,()->store.tx(()->current.currentCommit(original.owner().credentialId(),uuid(),phase)));assertEquals(410,denied.status());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",denied.code());
        }
        var observationDenied=assertThrows(EnterpriseException.class,()->store.tx(()->current.authenticatedObserveCommit(original.owner().credentialId(),uuid())));assertEquals(410,observationDenied.status());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",observationDenied.code());
        var after=store.tx(()->current.executionDeadlineCommit(original));assertEquals(deadline.expiresAt(),after.expiresAt());assertFalse(after.maySend());for(String table:tables)assertEquals(before.get(table),all(table),table);
    }
    @Test void businessCurrentReplacementRetirementKeepsBothOriginalQueriesWithoutWritesOrNativeSends() throws Exception {
        String replacement=readyReplacement();var historical=replacementKeys();var input=replacementKeyIntent(replacement,"ISSUE");assertNotNull(issueReplacement(historical,input));int nativeSends=historical.sends().get();
        var main=continuationMain();doReturn(main.requireDesktop()).when(main).resolve(any());
        var replacements=new DesktopCredentialReplacementService(store,main);var keys=new DesktopReplacementKeyService(store,main);
        var mvc=org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup(new DesktopCredentialReplacementController(replacements,main),new DesktopReplacementKeyController(keys,main)).setControllerAdvice(new EnterpriseGateConfig.Errors()).addFilters(new EnterpriseGateFilter(mock(EnterpriseAuthService.class),main)).build();
        var tables=List.of("enterprise_ai_credential_replacement_challenge","enterprise_ai_credential_replacement_receipt","enterprise_ai_replacement_key_challenge","enterprise_ai_replacement_key_receipt","enterprise_ai_native_credential_replacement","enterprise_ai_native_credential","enterprise_ai_native_delivery","enterprise_ai_binding_lease","enterprise_ai_native_request_hold","enterprise_ai_task","enterprise_ai_generation","enterprise_ai_native_turn_activation");var before=new LinkedHashMap<String,String>();for(String table:tables)before.put(table,all(table));
        String prefix="/desktop/ai/tasks/"+prepared.task()+"/generations/1/";
        for(String suffix:List.of("credential-replacement/challenges","credential-replacement","replacement-key/challenges","replacement-key:issue","replacement-key:claim")){
            String path=prefix+suffix;var response=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path).servletPath(path).contentType("application/json").content("not-json")).andReturn().getResponse();assertEquals(410,response.getStatus(),response.getContentAsString());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",JSON.read(response.getContentAsString(),Map.class).get("errorCode"));assertEquals("no-store",response.getHeader("Cache-Control"));
        }
        for(var operation:Map.of("/desktop/ai/credential-replacements/",replacement,"/desktop/ai/replacement-key-operations/",input.operationId()).entrySet()){
            String path=operation.getKey()+operation.getValue();String previous=null;
            for(int attempt=0;attempt<2;attempt++){var response=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(path).servletPath(path)).andReturn().getResponse();assertEquals(200,response.getStatus(),response.getContentAsString());var data=JSON.map(JSON.read(response.getContentAsString(),Map.class).get("data"));assertEquals(operation.getValue(),data.get("operationId"));assertFalse(data.containsKey("maySend"));assertFalse(data.containsKey("apiKey"));if(previous!=null)assertEquals(previous,response.getContentAsString());previous=response.getContentAsString();}
        }
        for(String table:tables)assertEquals(before.get(table),all(table),table);assertEquals(nativeSends,historical.sends().get());
    }
    @Test void businessSignedCredentialCurrentRetirementKeepsReceiptWithoutWritesOrNativeSends() throws Exception {
        var producer=mock(HistoricalGatewayCredentialFixture.class);var historical=businessCredentialService(producer);var input=businessCredentialIntent();var challenge=historical.challenge(input);historical.issue(input,challenge.get("challengeId").toString(),credentialSignature(challenge,signingKey));clearInvocations(producer);
        var main=continuationMain();doReturn(main.requireDesktop()).when(main).resolve(any());
        var current=new DesktopCredentialService(store,main);var mvc=org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup(new DesktopCredentialController(current,main)).setControllerAdvice(new EnterpriseGateConfig.Errors()).addFilters(new EnterpriseGateFilter(mock(EnterpriseAuthService.class),main)).build();
        var tables=List.of("enterprise_ai_credential_challenge","enterprise_ai_credential_control_receipt","enterprise_ai_binding_lease","enterprise_ai_binding_lease_event","enterprise_ai_native_credential","enterprise_ai_native_credential_event","enterprise_ai_native_delivery","enterprise_ai_native_delivery_event","enterprise_ai_generation_preparation","enterprise_ai_generation","enterprise_ai_task","enterprise_ai_native_turn_activation");var before=new LinkedHashMap<String,String>();for(String table:tables)before.put(table,all(table));
        for(String suffix:List.of("credential-challenges","credentials:issue","credentials:claim")){String path="/desktop/ai/tasks/"+prepared.task()+"/"+suffix;var response=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path).servletPath(path).contentType("application/json").content("not-json")).andReturn().getResponse();assertEquals(410,response.getStatus(),response.getContentAsString());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",JSON.read(response.getContentAsString(),Map.class).get("errorCode"));assertEquals("no-store",response.getHeader("Cache-Control"));}
        String path="/desktop/ai/credential-operations/"+input.operationId(),previous=null;
        for(int attempt=0;attempt<2;attempt++){var response=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(path).servletPath(path)).andReturn().getResponse();assertEquals(200,response.getStatus(),response.getContentAsString());var data=JSON.map(JSON.read(response.getContentAsString(),Map.class).get("data"));assertEquals(input.operationId(),data.get("operationId"));assertEquals(false,data.get("executionAuthorized"));assertFalse(data.containsKey("maySend"));assertFalse(data.containsKey("key"));if(previous!=null)assertEquals(previous,response.getContentAsString());previous=response.getContentAsString();}
        for(String table:tables)assertEquals(before.get(table),all(table),table);verifyNoInteractions(producer);
    }

    private record AtomicAdmissionFixture(HistoricalNativeRequestAdmissionFixture store,ModelGrantPolicy policy,DesktopModelCatalogService catalog,HistoricalNativeTurnActivationFixture activation) { }
    private AtomicAdmissionFixture atomicAdmission(){return atomicAdmission(binding->List.of());}
    private AtomicAdmissionFixture atomicAdmission(org.dromara.web.enterprise.model.AiModelQualification qualification){
        var policy=spy(new ModelGrantPolicy(store,JSON,List.of(qualification)));
        doThrow(new AssertionError("V2 final admission must not read the organization/grant tree")).when(policy).snapshot();
        doThrow(new AssertionError("V2 final admission must not read the complete catalog")).when(policy).catalog();
        var selected=spy(new DesktopModelCatalogService(store,sessions,policy,JSON));
        doThrow(new AssertionError("V2 final admission must not compute D01")).when(selected).currentCommit(any());
        var limits=new HistoricalTaskExecutionLimitFixture(store,"3","120","2");var instance=new ExecutionInstanceService(store,sessions);var admission=new ExecutionAdmissionPolicy("TRUSTED_MAIN_V1");
        var turn=spy(new HistoricalNativeTurnActivationFixture(store,sessions,instance,admission,selected,limits.currentService(),JSON));
        var authority=new HistoricalNativeBusinessRequestAuthorityFixture(store,sessions,instance,admission,selected,limits.currentService(),turn,JSON,permissionGate);
        return new AtomicAdmissionFixture(new HistoricalNativeRequestAdmissionFixture(store,JSON,identities,limits,authority),policy,selected,turn);
    }
    private NativeRequestRegistrationStore.Registration provedRegistration(String credential,String turn){
        var c=jdbc.queryForMap("select c.native_fingerprint,c.route,g.thread_id from enterprise_ai_native_credential c join enterprise_ai_generation g using(task_id,generation) where c.id=?::uuid",credential);
        var registrations=registrationStore();var original=registrations.register(principal,c.get("native_fingerprint").toString(),uuid(),c.get("thread_id").toString(),turn,c.get("route").toString(),"b".repeat(64));
        return registrations.prove(original.id(),registrationSignature(original));
    }
    private boolean atomicWinner(HistoricalNativeRequestAdmissionFixture admissions,String id,CountDownLatch barrier) throws Exception {
        barrier.await();try{return admissions.admit(principal,id).maySend();}catch(EnterpriseException denied){assertEquals("TASK_CALL_LIMIT_EXCEEDED",denied.code());return false;}
    }
    private HistoricalNativeRequestRegistrationFixture registrationStore(){return registrationStore(false);}
    private HistoricalNativeRequestRegistrationFixture registrationStore(boolean currentPrepared){
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();
        if(currentPrepared){
            doAnswer(call->prepared.session()).when(main).desktopOriginReference();
            doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,call.getArgument(2)))).when(main).requireDesktopOrigin(eq(42L),eq(1L),anyString());
            doAnswer(call->store.tx(()->sessions.readDesktopOriginCommit(42,1,call.getArgument(2)))).when(main).readDesktopOrigin(eq(42L),eq(1L),anyString());
        }else{
            doReturn(prepared.session()).when(main).desktopOriginReference();
            doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
            doAnswer(call->store.tx(()->sessions.readDesktopOriginCommit(42,1,prepared.session()))).when(main).readDesktopOrigin(42,1,prepared.session());
        }
        return new HistoricalNativeRequestRegistrationFixture(store,JSON,identities,main,new ExecutionInstanceService(store,main));
    }
    private NativeRequestRegistrationStore.Registration register(HistoricalNativeRequestRegistrationFixture registrations,String logical){
        var credential=jdbc.queryForMap("select c.native_fingerprint,c.route,g.thread_id from enterprise_ai_native_credential c join enterprise_ai_generation g using(task_id,generation) where c.id=?::uuid",prepared.credential());
        return registrations.register(principal,credential.get("native_fingerprint").toString(),logical,credential.get("thread_id").toString(),"registration-turn",credential.get("route").toString(),"b".repeat(64));
    }
    private String registrationSignature(NativeRequestRegistrationStore.Registration registration){
        try{var signature=Signature.getInstance("Ed25519");signature.initSign(signingKey.getPrivate());signature.update(NativeRequestRegistrationStore.proofPayload(registration));return Base64.getEncoder().encodeToString(signature.sign());}
        catch(GeneralSecurityException failure){throw new AssertionError(failure);}
    }
    private boolean winner(Hold held,CountDownLatch barrier) throws Exception {barrier.await();try{confirm(held);return true;}catch(EnterpriseException conflict){assertEquals("REQUEST_HOLD_CONFIRMATION_REPLAYED",conflict.code());return false;}}
    private Hold observe(String turn){Owner owner=owner();owners.put(owner.logicalRequestId(),owner);return holds.observe(principal,owner.credentialId(),owner.logicalRequestId(),owner.nativeThreadId(),turn,"b".repeat(64));}
    private Owner owner(){var p=jdbc.queryForMap("select p.*,g.thread_id,t.version as current_task_version,c.native_fingerprint,e.public_key,least(c.native_expires_at,l.expires_at,e.expires_at,s.expires_at,p.runtime_expires_at) as deadline from enterprise_ai_generation_preparation p join enterprise_ai_generation g using(task_id,generation) join enterprise_ai_task t on t.id=p.task_id join enterprise_ai_native_credential c on c.id=p.credential_id join enterprise_ai_binding_lease l on l.id=p.lease_id join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref where p.task_id=?::uuid",prepared.task());
        return new Owner(p.get("runtime_enterprise_id").toString(),prepared.credential(),uuid(),prepared.task(),"1",p.get("current_task_version").toString(),"1",p.get("policy_epoch").toString(),prepared.binding(),prepared.lease(),"1",prepared.session(),prepared.instance(),"1",p.get("thread_id").toString(),p.get("native_fingerprint").toString(),p.get("runtime_key_fingerprint").toString(),p.get("public_key").toString(),EnterpriseStore.instant(p.get("deadline")).toString());}
    private Hold confirm(Hold held){return holds.confirm(principal,held.id(),sign(held,signingKey));}
    private String generation(){return jdbc.queryForObject("select g.state from enterprise_ai_generation g join enterprise_ai_task_execution_pointer p using(task_id,generation) where g.task_id=?::uuid",String.class,prepared.task());}
    private void notActivated(Hold held){assertEquals("PREPARED",generation());assertEquals("HELD",holds.get(principal,held.id()).state());assertEquals(0L,count("enterprise_ai_native_turn_activation"));assertEquals(1L,count("enterprise_ai_native_request_hold_event"));}
    private long count(String table){return jdbc.queryForObject("select count(*) from "+table,Long.class);}
    private String all(String table){return jdbc.queryForObject("select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from "+table+" t",String.class);}
    private static String sign(Hold hold,KeyPair key){try{var signer=Signature.getInstance("Ed25519");signer.initSign(key.getPrivate());signer.update(confirmationPayload(hold));return Base64.getEncoder().encodeToString(signer.sign());}catch(GeneralSecurityException failure){throw new AssertionError(failure);}}
    private void issueAndClaimMetadata(){issueAndClaimMetadata(NATIVE_AUTHENTICATION_FIXTURE_KEY);}
    private void issueAndClaimMetadata(String fixtureKey){
        issueMetadata(fixtureKey);
        store.tx(()->{jdbc.update("update enterprise_ai_native_delivery set state='CLAIMING',claim_nonce=?::uuid,claim_started_at=clock_timestamp(),version=version+1 where id=?::uuid",uuid(),prepared.delivery());deliveryEvent();jdbc.update("update enterprise_ai_native_delivery set state='CLAIMED',claimed_at=clock_timestamp(),version=version+1 where id=?::uuid",prepared.delivery());deliveryEvent();return null;});
    }
    private void issueMetadata(String fixtureKey){
        store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;});
        store.tx(()->{jdbc.update("insert into enterprise_ai_native_delivery(id,credential_id,session_ref,execution_instance_id,ciphertext_hash,expires_at) select c.delivery_id,c.id,c.session_ref,c.execution_instance_id,repeat('e',64),least(clock_timestamp()+interval '30 seconds',l.expires_at) from enterprise_ai_native_credential c join enterprise_ai_binding_lease l on l.id=c.lease_id where c.id=?::uuid",prepared.credential());deliveryEvent();
            jdbc.update("update enterprise_ai_native_credential set state='ACTIVE',native_fingerprint=?,native_expires_at=clock_timestamp()+?*interval '1 second',cleanup_state='NOT_REQUESTED',version=version+1 where id=?::uuid",ExecutionProof.hash(fixtureKey.getBytes(java.nio.charset.StandardCharsets.US_ASCII)),originalFixtureKeySeconds,prepared.credential());credentialEvent();return null;});
    }
    private void credentialEvent(){jdbc.update("insert into enterprise_ai_native_credential_event(credential_id,version,state,cleanup_state) select id,version,state,cleanup_state from enterprise_ai_native_credential where id=?::uuid",prepared.credential());}
    private void deliveryEvent(){jdbc.update("insert into enterprise_ai_native_delivery_event(delivery_id,version,state) select id,version,state from enterprise_ai_native_delivery where id=?::uuid",prepared.delivery());}
    private static String uuid(){return UUID.randomUUID().toString();}
    private NativeCredentialApiAdapter.Reference providerCredential(){
        String origin=uuid(),key=Base64.getEncoder().encodeToString(new byte[32]);
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,repeat('a',64),2,1,now()+interval '1 hour',now())",origin);
        var sessions=spy(new EnterpriseSessions(store));doReturn(ADMIN).when(sessions).requireAiOrigin(2,1,origin);doReturn(origin).when(sessions).aiOriginReference();
        var providerApi=mock(NativeCredentialApiAdapter.class);when(providerApi.createApiKey(any(),any())).thenAnswer(call->new NativeCredentialApiAdapter.WriteAcknowledgement(call.getArgument(0),Instant.now()));
        when(providerApi.lookup(any())).thenAnswer(call->Optional.of(new NativeCredentialApiAdapter.Observation(call.getArgument(0),List.of("api_key"),Instant.now())));
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("nativeCredentialApi",providerApi);
        var acknowledgementFailure=new AtomicReference<String>();
        var intents=spy(new NativeCredentialIntentRepository(store,JSON));
        doAnswer(call->{try{return call.callRealMethod();}catch(RuntimeException failure){
            String sqlState=null;for(Throwable cause=failure;cause!=null;cause=cause.getCause())
                if(cause instanceof java.sql.SQLException sql)sqlState=sql.getSQLState();
            acknowledgementFailure.set(failure.getClass().getSimpleName()+":"+Objects.toString(sqlState,"NONE"));throw failure;
        }}).when(intents).acknowledge(any(),any());
        var operations=new AiOperationService(store,sessions,JSON,List.of(new NativeProviderCredentialHandler(intents,beans.getBeanProvider(NativeCredentialApiAdapter.class))));
        var digest=new CommandDigest(MAPPER,"outer","outer:"+key);var metadata=new NativeProviderCredentialQueryService(store);
        var impacts=new AiImpactService(store,JSON,digest,List.of(new ProviderCredentialImpactSource(store,JSON,new AiCatalogPolicy("api.deepseek.com","CNY"),metadata)));
        var credentials=new HistoricalNativeProviderCredentialServiceFixture(store,JSON,sessions,impacts,operations,new NativeSecretContentHmac("native-fixture","native-fixture:"+key),intents,beans.getBeanProvider(NativeCredentialApiAdapter.class));
        var preview=impacts.preview(ADMIN,JSON.read(JSON.write(Map.of("action","CREDENTIAL_REPLACE","targetId","30","expectedVersion","1","proposed",Map.of("fields",List.of(Map.of("name","apiKey","action","REPLACE"))))),AiContracts.PreviewRequest.class));
        var accepted=credentials.replace(ADMIN,origin,"30",new NativeProviderCredentialContracts.Replace(VERSION,ExecutionBackend.LITELLM_DB_API,uuid(),"建立明确的原生凭据测试来源","1",null,preview.previewId(),
            List.of(new NativeProviderCredentialContracts.Field("apiKey",AiContracts.FieldAction.REPLACE,"synthetic-native-key".toCharArray()))));
        try(var worker=new AiOperationWorker(operations)){for(int i=0;i<16;i++){var work=operations.claim(UUID.randomUUID());if(work.isPresent())worker.process(work.get());}}
        var plan=intents.get(accepted.operationId());
        assertNotNull(plan.writeAckAt(),()->"Fixture original write acknowledgement missing; sendState="+plan.sendState()
            +", acknowledgementFailure="+acknowledgementFailure.get());return plan.reference();
    }
}

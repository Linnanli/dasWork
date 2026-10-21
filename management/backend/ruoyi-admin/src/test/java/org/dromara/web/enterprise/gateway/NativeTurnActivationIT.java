package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.execution.*;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.model.*;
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
        .withEnv("POSTGRES_DB","turn_activation").withEnv("POSTGRES_USER","turn_activation").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private static DeploymentTestTls tls;
    private com.zaxxer.hikari.HikariDataSource data;private EnterpriseStore store;private JdbcTemplate jdbc;private KeyPair signingKey;
    private NativeKeyBindingResolver keyBindings;private GatewayCredentialOwnership gatewayOwner;
    private GatewayServiceIdentity identities;private GatewayServiceIdentity.Principal principal;
    private DesktopPreparedCredentialFixture.Prepared prepared;private GatewayRequestHoldStore holds;
    private NativeTurnActivationService activation;private DesktopModelCatalogService catalog;private EnterpriseSessions sessions;
    private final Map<String,Owner> owners=new ConcurrentHashMap<>();
    private final AtomicReference<ExecutionRuntimeQualification.Evidence> qualified=new AtomicReference<>();
    private final AtomicReference<NativeTurnActivationService.Receipt> receipt=new AtomicReference<>();
    private Runnable afterActivation=()->{};
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);tls=new DeploymentTestTls();}
    @AfterAll static void cleanup() throws Exception {if(tls!=null)tls.close();}
    @BeforeEach void setup(TestInfo test) throws Exception {
        boolean business=test.getTestMethod().orElseThrow().getName().startsWith("business");
        String database="turn_"+uuid().replace("-","");
        assertEquals(0,postgres.execInContainer("createdb","-U","turn_activation",database).getExitCode());
        var migrated=postgres.execInContainer("bash","-c","POSTGRES_HOST=/var/run/postgresql POSTGRES_USER=turn_activation POSTGRES_DB="+database+" bash /opt/enterprise-database/migrate.sh");assertEquals(0,migrated.getExitCode(),migrated.getStderr());
        // Match the production Hikari lifecycle; opening a cold PG backend for every read discards function plans.
        data=new com.zaxxer.hikari.HikariDataSource();data.setJdbcUrl("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/"+database);
        data.setUsername("turn_activation");data.setPassword(PASSWORD);data.setMinimumIdle(1);data.setMaximumPoolSize(4);data.setConnectionTimeout(5000);
        jdbc=new JdbcTemplate(data);store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),new CommandDigest(MAPPER,"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])));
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
        keyBindings=new NativeKeyBindingResolver(store,subjects);gatewayOwner=new GatewayCredentialOwnership(store,"hold-fixture","https://native.fixture.invalid","e".repeat(64));
        String method=test.getTestMethod().orElseThrow().getName();
        prepared=DesktopPreparedCredentialFixture.prepare(store,JSON,240,method.contains("ContinuationActiveTime")?"30":"120",signingKey,keyBindings,gatewayOwner,business,
            method.contains("ContinuationCallLimit")?"1":"3",method.contains("ContinuationCallLimit")?"9":"2",method.startsWith("businessGoal")?"GOAL":null);
        if(!method.startsWith("businessRetirementUnsent")&&!method.startsWith("businessRetirementDelivery")&&!test.getTestMethod().orElseThrow().getName().startsWith("businessSignedCredential")&&!test.getTestMethod().orElseThrow().getName().startsWith("businessLifecycleUnsentCredential")&&!test.getTestMethod().orElseThrow().getName().startsWith("businessClosureUnissued"))issueAndClaimMetadata();
        var p=jdbc.queryForMap("select * from enterprise_ai_generation_preparation where task_id=?::uuid",prepared.task());
        if(!business)qualified.set(new ExecutionRuntimeQualification.Evidence(p.get("runtime_reference").toString(),p.get("runtime_version").toString(),p.get("runtime_enterprise_id").toString(),42,1,prepared.session(),prepared.instance(),p.get("runtime_key_fingerprint").toString(),EnterpriseStore.instant(p.get("runtime_qualified_at")),EnterpriseStore.instant(p.get("runtime_expires_at"))));
        sessions=new EnterpriseSessions(store);catalog=new DesktopModelCatalogService(store,sessions,new ModelGrantPolicy(store,JSON,List.of(binding->List.of())),JSON);
        activation=new NativeTurnActivationService(store,sessions,new ExecutionInstanceService(store,sessions),new ExecutionAdmissionPolicy(new ExecutionRuntimeQualificationGate(List.of(scope->Optional.ofNullable(qualified.get()))),business?"TRUSTED_MAIN_V1":"INDEPENDENT_RUNTIME_V1"),catalog,new TaskExecutionLimitService(store,"3","120","2"),JSON);
        
        if(business)store.tx(()->{catalog.currentCommit(sessions.requireDesktopOriginCommit(42,1,prepared.session()));return null;});
        holds=new GatewayRequestHoldStore(store,JSON,identities,new Authority(){
            @Override public Owner currentCommit(String credentialId,String logicalRequestId,Phase phase){return owners.get(logicalRequestId);}
            @Override public void confirmTurnCommit(Hold confirmed){receipt.set(activation.activateCommit(confirmed));afterActivation.run();}
            @Override public void requireDispatchCommit(Hold confirmed){activation.requireDispatchCommit(confirmed);}
        });
    }
    @AfterEach void closeConnections(){if(data!=null)data.close();}
    /** Login transport is an explicit fixture; the original session, proof, gateway ownership and all reads are real PG. */
    private NativeThreadBootstrapService businessBootstrap(String inference){
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
        return new NativeThreadBootstrapService(store,main,new ExecutionInstanceService(store,main),gatewayOwner,inference);
    }
    private NativeThreadBootstrapService.Input businessBootstrapInput(){return new NativeThreadBootstrapService.Input(1,uuid(),uuid(),prepared.instance());}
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
        tables.forEach(table->assertEquals(before.get(table),all(table),table));assertNull(qualified.get());assertEquals("PREPARED",generation());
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
        assertThrows(EnterpriseException.class,()->source.current(new NativeThreadBootstrapService.Input(2,input.creationOperationId(),input.clientTaskId(),input.executionInstanceId())));
        assertThrows(EnterpriseException.class,()->source.current(null));
    }
    /** Uses the production authority; native subject/price and external Key provisioning remain explicit fixtures. */
    @Test void businessAuthorityUsesRealPgScopeAndMainConfirmationWithoutIndependentProof(){
        businessAuthority();Hold held=businessObserve(uuid());assertNull(held.owner().processGeneration());assertNull(qualified.get());
        assertTrue(JSON.write(held.owner()).contains("\"processGeneration\":null"));
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
        var desktop=new DesktopRequestHoldService(store,main,new ExecutionInstanceService(store,main),holds);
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
    private DesktopTaskService deadlineTasks(){var main=continuationMain();return new DesktopTaskService(store,main,new ExecutionInstanceService(store,main),new TaskExecutionLimitService(store,"999","999","999"));}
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
        prepared=DesktopPreparedCredentialFixture.prepare(store,JSON,240,"2",signingKey,keyBindings,gatewayOwner,true,"3","2");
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
        assertEquals(1,new TaskExecutionLimitService(store,"999","999","999").snapshot(prepared.task()).consumedCalls());
    }
    @Test void businessAuthorityActiveDeadlinePreservesAnEarlierAuthorityAndRejectsClosedClock(){
        var limits=new TaskExecutionLimitService(store,"999","999","999");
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
    private DesktopRequestHoldService desktopBusinessControl(){
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
        return new DesktopRequestHoldService(store,main,new ExecutionInstanceService(store,main),holds);
    }
    private NativeBusinessRequestAuthority businessAuthority(){
        var authority=new NativeBusinessRequestAuthority(store,sessions,new ExecutionInstanceService(store,sessions),
            new ExecutionAdmissionPolicy(new ExecutionRuntimeQualificationGate(List.of()),"TRUSTED_MAIN_V1"),catalog,
            new TaskExecutionLimitService(store,"3","120","2"),activation,JSON);
        holds=new GatewayRequestHoldStore(store,JSON,identities,authority);return authority;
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
        assertEquals(2,new TaskExecutionLimitService(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_goal_turn_activation"));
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
        var coordinator=mock(GatewayCredentialService.class);var service=businessCredentialService(coordinator);var input=businessCredentialIntent();
        var challenge=service.challenge(input);var result=service.issue(input,challenge.get("challengeId").toString(),credentialSignature(challenge,signingKey));
        assertEquals("ACCEPTED",result.get("state"));assertEquals(false,result.get("executionAuthorized"));assertFalse(result.containsKey("key"));verify(coordinator).execute(prepared.credential());
        assertEquals("CREDENTIAL_SIGNATURE_REPLAYED",assertThrows(EnterpriseException.class,()->service.issue(input,challenge.get("challengeId").toString(),credentialSignature(challenge,signingKey))).code());
    }
    @Test void businessSignedCredentialIssueRejectsInvalidMainSignature() throws Exception {
        var coordinator=mock(GatewayCredentialService.class);var service=businessCredentialService(coordinator);var input=businessCredentialIntent();var challenge=service.challenge(input);
        assertEquals("INSTANCE_PROOF_INVALID",assertThrows(EnterpriseException.class,()->service.issue(input,challenge.get("challengeId").toString(),credentialSignature(challenge,KeyPairGenerator.getInstance("Ed25519").generateKeyPair()))).code());
        verifyNoInteractions(coordinator);assertEquals(0L,count("enterprise_ai_credential_control_receipt"));
    }
    private DesktopCredentialProof.Intent businessCredentialIntent(){return new DesktopCredentialProof.Intent(1,uuid(),prepared.task(),"2",prepared.instance(),jdbc.queryForObject("select operation_id::text from enterprise_ai_generation_preparation where task_id=?::uuid",String.class,prepared.task()),"ISSUE");}
    private DesktopCredentialService businessCredentialService(GatewayCredentialService coordinator){
        var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
        var callback=new AtomicReference<Runnable>();when(coordinator.withCurrentAuthority(any())).thenAnswer(call->{callback.set(call.getArgument(0));return coordinator;});
        when(coordinator.execute(any())).thenAnswer(call->{store.tx(()->{callback.get().run();return null;});return null;});
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("nativeRuntime",(NativeCredentialRuntime)()->coordinator);
        return new DesktopCredentialService(store,main,new ExecutionInstanceService(store,main),new ExecutionAdmissionPolicy(new ExecutionRuntimeQualificationGate(List.of()),"TRUSTED_MAIN_V1"),catalog,beans.getBeanProvider(NativeCredentialRuntime.class));
    }
    private static String credentialSignature(Map<String,Object> c,KeyPair key){try{var signature=Signature.getInstance("Ed25519");signature.initSign(key.getPrivate());signature.update(DesktopCredentialProof.payload(c.get("action").toString(),c.get("taskId").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString()));return Base64.getEncoder().encodeToString(signature.sign());}catch(GeneralSecurityException failure){throw new AssertionError(failure);}}
    @Test void businessAdmissionConfirmsRealTurnAndClaimsOnlyOnceWithoutIndependentEvidence(){
        assertNull(qualified.get());var p=jdbc.queryForMap("select * from enterprise_ai_generation_preparation where task_id=?::uuid",prepared.task());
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
        var leases=new GatewayBindingLeaseService(store);
        for(var ownership:List.of(new GatewayCredentialOwnership(store,"","https://native.fixture.invalid","e".repeat(64)),new GatewayCredentialOwnership(store,"missing","https://native.fixture.invalid","e".repeat(64)),new GatewayCredentialOwnership(store,"hold-fixture","http://native.fixture.invalid","e".repeat(64)))) {
            var intents=new GatewayCredentialIntentService(store,leases,keyBindings,ownership);
            assertEquals("NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE",assertThrows(EnterpriseException.class,()->intents.prepare(uuid(),uuid(),prepared.binding(),prepared.lease(),LiteLlmAdminAdapter.Protocol.RESPONSES)).code());
        }
        assertThrows(NullPointerException.class,()->new GatewayCredentialIntentService(store,leases,keyBindings,null));
        assertEquals(before,count("enterprise_ai_native_credential"));assertEquals(1L,count("enterprise_ai_native_credential_gateway"));
    }
    @Test void ownershipAndCredentialIntentRollBackTogether() {
        String before=all("enterprise_ai_native_credential");
        assertThrows(IllegalStateException.class,()->store.tx(()->{
            new GatewayCredentialIntentService(store,new GatewayBindingLeaseService(store),keyBindings,gatewayOwner).prepare(uuid(),uuid(),prepared.binding(),prepared.lease(),LiteLlmAdminAdapter.Protocol.RESPONSES);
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
        var denialOnly=new GatewayRequestHoldStore(store,JSON,identities);String generationBefore=all("enterprise_ai_generation");
        var failed=denialOnly.failCredentialAuthentication(principal,owner().nativeKeyFingerprint());
        assertEquals(prepared.task(),failed.taskId());assertEquals("1",failed.generation());
        assertEquals(failed,new GatewayRequestHoldStore(store,JSON,identities).failCredentialAuthentication(principal,owner().nativeKeyFingerprint()));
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
        String fingerprint=owner().nativeKeyFingerprint();qualified.set(null);
        store.tx(()->{jdbc.update("update enterprise_ai_native_credential set state='REVOKED',cleanup_state='PENDING',version=version+1 where id=?::uuid",prepared.credential());credentialEvent();return null;});
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",prepared.session());
        assertEquals(prepared.task(),new GatewayRequestHoldStore(store,JSON,identities).failCredentialAuthentication(principal,fingerprint).taskId());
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
    @Test void independentRuntimeQualificationIsRequiredAndLateWithdrawalRollsBackAllFacts(){
        Hold held=observe("turn-fixture");var evidence=qualified.get();qualified.set(null);assertThrows(EnterpriseException.class,()->confirm(held));notActivated(held);qualified.set(evidence);
        afterActivation=()->qualified.set(null);assertThrows(EnterpriseException.class,()->confirm(held));notActivated(held);
    }
    @Test void changedQualificationReferenceCannotReplaceOriginalFrozenEvidence(){
        Hold held=observe("turn-fixture");var q=qualified.get();qualified.set(new ExecutionRuntimeQualification.Evidence("another-explicit-fixture",q.version(),q.enterpriseId(),q.actorId(),q.authVersion(),q.sessionRef(),q.executionInstanceId(),q.keyFingerprint(),q.qualifiedAt(),q.expiresAt()));
        assertEquals("RUNTIME_QUALIFICATION_UNAVAILABLE",assertThrows(EnterpriseException.class,()->confirm(held)).code());notActivated(held);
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
    @Test void nativeCatalogUsesOriginalProviderAssociationAndRequiresIndependentQualification(){
        assertEquals(1,store.tx(()->catalog.currentCommit(sessions.requireDesktopOriginCommit(42,1,prepared.session()))).models().size());
        var noEvidence=new DesktopModelCatalogService(store,sessions,new ModelGrantPolicy(store,JSON,List.of()),JSON);
        assertTrue(store.tx(()->noEvidence.currentCommit(sessions.requireDesktopOriginCommit(42,1,prepared.session()))).models().isEmpty());
        // Native preparation does not fabricate a provider package credential or legacy price fields.
        assertEquals(0,jdbc.queryForObject("select count(*) from information_schema.columns where table_name='enterprise_ai_model_revision' and column_name='credential_version'",Integer.class));
        assertEquals("LITELLM_NATIVE",jdbc.queryForObject("select cost_source from enterprise_ai_price_revision where model_id=200 and revision=2",String.class));
    }
    /** Network login is an explicit fixture here; PG session/proof/owner, signature and activation are real. */
    private DesktopRequestHoldService desktop(GatewayRequestHoldStore storage){
        var current=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(current).requireDesktop();doReturn(prepared.session()).when(current).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(current).requireDesktopOrigin(42,1,prepared.session());
        return new DesktopRequestHoldService(store,current,new ExecutionInstanceService(store,current),storage);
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
        Hold held=observe("turn-fixture");var main=desktop(new GatewayRequestHoldStore(store,JSON,identities));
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
        Owner owner=owner();owners.put(owner.logicalRequestId(),owner);var closed=new GatewayRequestHoldStore(store,JSON,identities);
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
        holds=new GatewayRequestHoldStore(store,JSON,identities);String fingerprint=owner().nativeKeyFingerprint();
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
        holds=new GatewayRequestHoldStore(store,JSON,identities);qualified.set(null);owners.clear();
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
        businessAuthority();assertNull(qualified.get());
        var main=desktopBusinessControl();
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
                    if(mode.equals("grant-withdrawn")){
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
                    else if(mode.equals("grant-withdrawn"))assertEquals("CANCELLED",terminal.state());
                    else assertEquals("UNKNOWN",terminal.state());
                    if(mode.equals("execution-deadline")){
                        assertEquals(true,result.get("providerDisconnectedAfterDeadline"));
                        assertEquals(original.owner(),terminal.owner());
                        assertFalse(Instant.parse(original.owner().expiresAt()).isAfter(Instant.now()));
                        var counters=new TaskExecutionLimitService(store,"999","999","999").snapshot(prepared.task());
                        assertEquals(1,counters.consumedCalls());assertEquals(1,counters.unresolvedConsumedCalls());
                        assertTrue(counters.activeTimeUpperBoundMillis()>=counters.limits().maxActiveMillis());
                        result.put("taskActiveTimeDeadline",original.owner().expiresAt());
                        result.put("taskConsumedCalls",counters.consumedCalls());result.put("taskUnresolvedCalls",counters.unresolvedConsumedCalls());
                    }
                    assertFalse(holds.claim(principal,id).maySend());
                    assertEquals(mode.equals("provider-401")?1L:0L,count("enterprise_ai_native_credential_authentication_failure"));
                    assertEquals(mode.equals("grant-withdrawn")?"PREPARED":"RUNNING",generation());
                    result.put("nativeImage",image);result.put("nativeRuntimeManifestVerified",true);result.put("policyModuleHashesMatched",7);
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
        }assertEquals(Set.of("__init__.py","admission.py","app.py","context.py","control.py","hooks.py","process.py"),expected.keySet());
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
            var config=root.resolve("native.json");java.nio.file.Files.writeString(config,JSON.write(Map.of("model_list",List.of(Map.of("model_name","dw-model-200-r1-p2","litellm_params",Map.of("model","openai/explicit-local-fixture","api_base","http://127.0.0.1:1/v1","api_key","sk-explicit-no-provider-fixture"))),"general_settings",Map.of())));
            var keys=java.security.KeyStore.getInstance("PKCS12");try(var input=java.nio.file.Files.newInputStream(tls.server)){keys.load(input,tls.password.toCharArray());}
            String pin=ExecutionProof.hash(keys.getCertificate("service").getEncoded());
            try(var redis=new GenericContainer<>("redis:7.4-alpine").withImagePullPolicy(name->false).withExposedPorts(6379).withCommand("redis-server","--requirepass",PASSWORD);
                var nativeProxy=new GenericContainer<>(image).withImagePullPolicy(name->false).withAccessToHost(true).withExposedPorts(8443)
                    .withLabel("daswork.test","native-desktop-java-20261017")
                    .withEnv("DATABASE_URL","postgresql://turn_activation:"+PASSWORD+"@host.testcontainers.internal:"+postgres.getMappedPort(5432)+"/"+database)
                    .withEnv("LITELLM_MASTER_KEY",master).withEnv("LITELLM_SALT_KEY",uuid()).withEnv("LITELLM_TELEMETRY","False")
                    .withEnv("CONTROL_HOST_PORT",String.valueOf(controlPort)).withEnv("PYTHONPATH","/tests:/opt/daswork-policy").withEnv("CONFIG_FILE_PATH","/tests/native.json")
                    .withEnv("DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256",pin).withEnv("DASWORK_NATIVE_CONTROL_CA_FILE","/tests/ca.crt")
                    .withEnv("DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE","/tests/worker.crt").withEnv("DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE","/tests/worker.key")
                    .withCopyToContainer(MountableFile.forHostPath(config),"/tests/native.json")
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
                try(var runtime=new NativeCredentialConfiguration().nativeCredentialRuntime(store,JSON,providers.getBeanProvider(NativeKeyBindingResolver.class),ownership,
                    origin,pin,tls.trust.toString(),tls.password,master,"redis://"+redis.getHost()+":"+redis.getMappedPort(6379),PASSWORD,0,Base64.getEncoder().encodeToString(encryption))){
                    Arrays.fill(encryption,(byte)0);providers.registerSingleton("runtime",runtime);
                    var main=spy(new EnterpriseSessions(store));var actor=new EnterpriseActor(42,"prepared.credential.fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
                    doReturn(actor).when(main).requireDesktop();doReturn(prepared.session()).when(main).desktopOriginReference();
                    doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,prepared.session()))).when(main).requireDesktopOrigin(42,1,prepared.session());
                    var instances=new ExecutionInstanceService(store,main);var limits=new TaskExecutionLimitService(store,"3","120","2");
                    var policy=new ExecutionAdmissionPolicy(new ExecutionRuntimeQualificationGate(List.of()),"TRUSTED_MAIN_V1");
                    var models=new DesktopModelCatalogService(store,main,new ModelGrantPolicy(store,JSON,List.of(value->List.of())),JSON);
                    var tasks=new DesktopTaskService(store,main,instances,limits);
                    var preparation=new DesktopGenerationPreparationService(store,limits,JSON,providers.getBeanProvider(NativeKeyBindingResolver.class),providers.getBeanProvider(GatewayCredentialOwnership.class));
                    var generations=new DesktopGenerationService(store,main,instances,policy,models,JSON,limits,preparation);
                    var credentials=new DesktopCredentialService(store,main,instances,policy,models,providers.getBeanProvider(NativeCredentialRuntime.class));
                    var beans=Map.<String,Object>of("json",JSON,"instances",instances,"models",models,"tasks",tasks,"generations",generations,"credentials",credentials,
                        "bootstrap",new NativeThreadBootstrapService(store,main,instances,ownership,origin+"/v1"),"requestHolds",new DesktopRequestHoldService(store,main,instances,holds),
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
        var instances=new ExecutionInstanceService(store,main);var limits=new TaskExecutionLimitService(store,"3",Long.toString(fixtureMaxActiveMillis/1000),"2");
        var policy=new ExecutionAdmissionPolicy(new ExecutionRuntimeQualificationGate(List.of()),"TRUSTED_MAIN_V1");
        var models=new DesktopModelCatalogService(store,main,new ModelGrantPolicy(store,JSON,List.of(value->List.of())),JSON);
        var providers=new DefaultListableBeanFactory();providers.registerSingleton("bindings",keyBindings);providers.registerSingleton("ownership",gatewayOwner);
        var preparation=new DesktopGenerationPreparationService(store,limits,JSON,providers.getBeanProvider(NativeKeyBindingResolver.class),providers.getBeanProvider(GatewayCredentialOwnership.class));
        var lifecycle=new DesktopGenerationLifecycleService(store,main,instances);
        var beans=Map.<String,Object>of("json",JSON,"instances",instances,"models",models,"tasks",new DesktopTaskService(store,main,instances,limits),
            "generations",new DesktopGenerationService(store,main,instances,policy,models,JSON,limits,preparation),"lifecycle",lifecycle,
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
    @org.springframework.context.annotation.Import({ExecutionInstanceController.class,DesktopModelCatalogController.class,DesktopTaskController.class,DesktopGenerationController.class,DesktopGenerationLifecycleController.class,DesktopGenerationClosureController.class,EnterpriseGateConfig.Errors.class})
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
    @org.springframework.context.annotation.Import({ExecutionInstanceController.class,DesktopModelCatalogController.class,DesktopTaskController.class,DesktopGenerationController.class,DesktopCredentialController.class,NativeThreadBootstrapController.class,DesktopRequestHoldController.class,DesktopGenerationLifecycleController.class,DesktopCredentialCleanupController.class,EnterpriseGateConfig.Errors.class})
    static class DesktopJavaHttpConfiguration { }

    @FunctionalInterface private interface HoldHttpAction {void run(java.net.http.HttpClient client,String base) throws Exception;}
    private void withHoldHttp(HoldHttpAction action) throws Exception {
        var transport=new GatewayTlsTransport("127.0.0.1",0,tls.server.toString(),tls.password,tls.trust.toString(),tls.password);
        var application=new org.springframework.web.context.support.AnnotationConfigWebApplicationContext();
        application.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("hold-http-fixture",Map.of("enterprise.enabled","true","enterprise.ai.gateway.enabled","true")));
        application.addBeanFactoryPostProcessor(beans->{beans.registerSingleton("holdStore",holds);beans.registerSingleton("holdJson",JSON);});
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
    @org.springframework.context.annotation.Import({GatewayRequestHoldController.class,EnterpriseGateConfig.Errors.class})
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
        var held=observe("turn-fixture");confirm(held);assertTrue(holds.claim(principal,held.id()).maySend());var limits=new TaskExecutionLimitService(store,"3","120","2");var before=limits.snapshot(prepared.task());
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
        assertEquals("CANCELLED",holds.get(principal,held.id()).state());assertFalse(holds.claim(principal,held.id()).maySend());assertEquals("NATIVE_GENERATION_FENCED",assertThrows(EnterpriseException.class,()->businessObserve(uuid())).code());assertNull(qualified.get());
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
        var terminal=closureTerminal("COMPLETED",true,true);var input=closureIntent(terminal);var limits=new TaskExecutionLimitService(store,"3","120","2");var before=limits.snapshot(prepared.task());
        var service=closure();var original=recordClosure(service,input);assertEquals("ACCEPTED",original.get("state"));assertEquals("CLOSED",original.get("generationClosureState"));assertEquals("CLOSED",original.get("taskClosureState"));assertEquals("4",original.get("version"));
        assertEquals("CLOSED",generation());assertEquals("CLOSED",jdbc.queryForObject("select state from enterprise_ai_task where id=?::uuid",String.class,prepared.task()));assertEquals(1L,count("enterprise_ai_native_turn_activation"));assertNull(qualified.get());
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
        assertEquals(1,new TaskExecutionLimitService(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_generation_closure_challenge"));
    }
    @Test void businessClosureUnknownPhysicalSendRejectsDurablyAndLateFinishDoesNotRewriteIt(){
        var input=closureIntent(closureTerminal("COMPLETED",true,false));var service=closure();assertEquals("CLOSURE_OPERATIONS_UNRESOLVED",assertThrows(EnterpriseException.class,()->recordClosure(service,input)).code());
        var original=service.operation(input.operationId());assertEquals("REJECTED",original.get("state"));assertNull(original.get("closedAt"));assertEquals("RUNNING",generation());assertEquals("OPEN",jdbc.queryForObject("select state from enterprise_ai_task_generation_clock",String.class));
        String held=jdbc.queryForObject("select id::text from enterprise_ai_native_request_hold",String.class);holds.finish(principal,held,true);assertEquals(original,service.operation(input.operationId()));
        assertEquals("ACCEPTED",recordClosure(service,closureIntent(lifecycle().operation(input.lifecycleOperationId()))).get("state"));assertEquals(1,new TaskExecutionLimitService(store,"3","120","2").snapshot(prepared.task()).unresolvedConsumedCalls());
    }
    @Test void businessClosureKnownFailureBeforeActivationClosesWithoutInventingASend(){
        var terminal=recordLifecycle(lifecycle(),lifecycleIntent("NATIVE_TERMINAL","failed-original-turn","FAILED"));var result=recordClosure(closure(),closureIntent(terminal));
        assertEquals("ACCEPTED",result.get("state"));assertEquals("3",result.get("version"));assertEquals("CLOSED",generation());assertEquals(0L,count("enterprise_ai_native_turn_activation"));assertEquals(0L,count("enterprise_ai_native_request_hold"));
        assertEquals("failed-original-turn",jdbc.queryForObject("select native_turn_id from enterprise_ai_generation where task_id=?::uuid",String.class,prepared.task()));assertEquals(0,new TaskExecutionLimitService(store,"3","120","2").snapshot(prepared.task()).consumedCalls());assertNull(qualified.get());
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
    private DesktopGenerationService continuationService(){
        var main=continuationMain();var limits=new TaskExecutionLimitService(store,"999","999","999");
        var providers=new DefaultListableBeanFactory();providers.registerSingleton("bindings",keyBindings);providers.registerSingleton("ownership",gatewayOwner);
        return new DesktopGenerationService(store,main,new ExecutionInstanceService(store,main),new ExecutionAdmissionPolicy(new ExecutionRuntimeQualificationGate(List.of()),"TRUSTED_MAIN_V1"),catalog,JSON,limits,
            new DesktopGenerationPreparationService(store,limits,JSON,providers.getBeanProvider(NativeKeyBindingResolver.class),providers.getBeanProvider(GatewayCredentialOwnership.class)));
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
        var old=prepared;var before=new TaskExecutionLimitService(store,"99","999","99").snapshot(old.task());var input=continuationIntent("1");var result=prepareContinuation(input);var next=JSON.map(result.get("preparation"));
        assertEquals("PREPARED",result.get("state"));assertEquals("5",result.get("version"));assertEquals("2",next.get("generation"));assertEquals(closed.get("operationId"),next.get("predecessorClosureOperationId"));
        assertEquals(false,result.get("runtimeQualified"));assertEquals(false,result.get("executionAuthorized"));assertNull(qualified.get());
        assertNotEquals(old.binding(),next.get("bindingId"));assertNotEquals(old.credential(),next.get("credentialId"));assertNotEquals(old.delivery(),next.get("credentialDeliveryId"));assertNotEquals(old.lease(),JSON.map(next.get("lease")).get("id"));
        assertEquals(firstGeneration,jdbc.queryForObject("select jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text)::text from enterprise_ai_generation t where generation=1",String.class));
        assertEquals(firstClock,jdbc.queryForObject("select jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text)::text from enterprise_ai_task_generation_clock t where generation=1",String.class));
        assertEquals(firstPreparation,jdbc.queryForObject("select jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text)::text from enterprise_ai_generation_preparation t where generation=1",String.class));assertEquals(policy,all("enterprise_ai_task_execution_limit"));
        var after=new TaskExecutionLimitService(store,"99","999","99").snapshot(old.task());assertEquals(before.limits(),after.limits());assertEquals(before.consumedCalls(),after.consumedCalls());assertEquals(before.unresolvedConsumedCalls(),after.unresolvedConsumedCalls());assertTrue(after.activeTimeUpperBoundMillis()>=before.activeTimeUpperBoundMillis());assertEquals(2L,after.currentGeneration());assertEquals(3L,after.pointerVersion());
        assertEquals("ISSUING",jdbc.queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,next.get("credentialId")));assertEquals(1L,count("enterprise_ai_native_delivery"));assertEquals(1L,count("enterprise_ai_native_turn_activation"));
        assertEquals(result,continuationService().operation(input.operationId()));assertEquals(2L,continuationGenerationCount());
    }
    @Test void businessContinuationCarriesUnknownCallsAcrossTwoActualActivationsAndRejectsThirdGeneration(){
        closeContinuationOriginal();var result=prepareContinuation(continuationIntent("1"));adoptContinuation(result);issueAndClaimMetadata(NATIVE_AUTHENTICATION_FIXTURE_KEY+"-second");
        assertTrue(jdbc.queryForObject("select enterprise_ai_prepared_credential_source_is_current(?::uuid)",Boolean.class,prepared.binding()));var second=closeContinuationOriginal();assertEquals("2",second.get("generation"));assertEquals("7",second.get("version"));
        var current=new TaskExecutionLimitService(store,"999","999","999").snapshot(prepared.task());assertEquals(2,current.consumedCalls());assertEquals(2,current.unresolvedConsumedCalls());assertEquals(2L,count("enterprise_ai_native_turn_activation"));
        assertEquals(List.of("business-turn","business-turn-2"),jdbc.queryForList("select native_turn_id from enterprise_ai_generation where task_id=?::uuid order by generation",String.class,prepared.task()));
        var input=continuationIntent("2");assertEquals("TASK_FAILURE_LIMIT_EXCEEDED",assertThrows(EnterpriseException.class,()->prepareContinuation(input)).code());assertEquals("TASK_FAILURE_LIMIT_EXCEEDED",continuationService().operation(input.operationId()).get("errorCode"));assertEquals(2L,continuationGenerationCount());var retained=new TaskExecutionLimitService(store,"999","999","999").snapshot(prepared.task());assertEquals(current.consumedCalls(),retained.consumedCalls());assertEquals(current.unresolvedConsumedCalls(),retained.unresolvedConsumedCalls());assertEquals(current.activeTimeUpperBoundMillis(),retained.activeTimeUpperBoundMillis());
    }
    @Test void businessContinuationCallLimitPersistsAcrossNewLegalSessionAndConfiguration(){
        var original=closeContinuationOriginal();var before=new TaskExecutionLimitService(store,"999","999","999").snapshot(prepared.task());businessBootstrapFreshOrigin(20);var input=continuationIntent("1");
        assertEquals("TASK_CALL_LIMIT_EXCEEDED",assertThrows(EnterpriseException.class,()->prepareContinuation(input)).code());assertEquals(original,closure().operation(original.get("operationId").toString()));
        var after=new TaskExecutionLimitService(store,"999","999","999").snapshot(prepared.task());assertEquals(1,after.limits().maxCalls());assertEquals(before.limits(),after.limits());assertEquals(before.consumedCalls(),after.consumedCalls());assertEquals(before.activeTimeUpperBoundMillis(),after.activeTimeUpperBoundMillis());assertEquals(1L,continuationGenerationCount());
    }
    @Test void businessContinuationActiveTimeIncludesEveryClosedGeneration() throws Exception {
        closeContinuationOriginal();adoptContinuation(prepareContinuation(continuationIntent("1")));issueAndClaimMetadata(NATIVE_AUTHENTICATION_FIXTURE_KEY+"-time");
        var limits=new TaskExecutionLimitService(store,"999","999","999");var before=limits.snapshot(prepared.task());Thread.sleep(Math.max(1,before.limits().maxActiveMillis()-before.activeTimeUpperBoundMillis()+50));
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
    @org.springframework.context.annotation.Import({DesktopGenerationController.class,DesktopTaskController.class,EnterpriseGateConfig.Errors.class})
    static class DesktopContinuationHttpConfiguration { }
    @Test void businessContinuationHttpCreatesOneOriginalReceiptAndRejectsWrongTaskAndReplay() throws Exception {
        closeContinuationOriginal();var main=continuationMain();var instances=new ExecutionInstanceService(store,main);var service=continuationService();var input=continuationIntent("1");
        var beans=Map.<String,Object>of("json",JSON,"tasks",new DesktopTaskService(store,main,instances,new TaskExecutionLimitService(store,"999","999","999")),"generations",service);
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
        assertEquals(1,new TaskExecutionLimitService(store,"3","120","2").snapshot(prepared.task()).unresolvedConsumedCalls());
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
        assertEquals(1,new TaskExecutionLimitService(store,"3","120","2").snapshot(prepared.task()).unresolvedConsumedCalls());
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
        assertEquals(1,new TaskExecutionLimitService(store,"3","120","2").snapshot(prepared.task()).unresolvedConsumedCalls());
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
            jdbc.update("update enterprise_ai_native_credential set state='ACTIVE',native_fingerprint=?,native_expires_at=clock_timestamp()+interval '240 seconds',cleanup_state='NOT_REQUESTED',version=version+1 where id=?::uuid",ExecutionProof.hash(fixtureKey.getBytes(java.nio.charset.StandardCharsets.US_ASCII)),prepared.credential());credentialEvent();return null;});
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
        var intents=new NativeCredentialIntentRepository(store,JSON);
        var operations=new AiOperationService(store,sessions,JSON,List.of(new NativeProviderCredentialHandler(intents,beans.getBeanProvider(NativeCredentialApiAdapter.class))));
        var digest=new CommandDigest(MAPPER,"outer","outer:"+key);var metadata=new NativeProviderCredentialQueryService(store);
        var impacts=new AiImpactService(store,JSON,digest,List.of(new ProviderCredentialImpactSource(store,JSON,new AiCatalogPolicy("api.deepseek.com","CNY"),metadata)));
        var credentials=new NativeProviderCredentialService(store,JSON,sessions,impacts,operations,new NativeSecretContentHmac("native-fixture","native-fixture:"+key),intents,beans.getBeanProvider(NativeCredentialApiAdapter.class));
        var preview=impacts.preview(ADMIN,JSON.read(JSON.write(Map.of("action","CREDENTIAL_REPLACE","targetId","30","expectedVersion","1","proposed",Map.of("fields",List.of(Map.of("name","apiKey","action","REPLACE"))))),AiContracts.PreviewRequest.class));
        var accepted=credentials.replace(ADMIN,origin,"30",new NativeProviderCredentialContracts.Replace(VERSION,ExecutionBackend.LITELLM_DB_API,uuid(),"建立明确的原生凭据测试来源","1",null,preview.previewId(),
            List.of(new NativeProviderCredentialContracts.Field("apiKey",AiContracts.FieldAction.REPLACE,"synthetic-native-key".toCharArray()))));
        try(var worker=new AiOperationWorker(operations)){for(int i=0;i<16;i++){var work=operations.claim(UUID.randomUUID());if(work.isPresent())worker.process(work.get());}}
        var plan=intents.get(accepted.operationId());assertNotNull(plan.writeAckAt());return plan.reference();
    }
}

package org.dromara.web.enterprise.execution;

import org.junit.jupiter.api.*;
import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import tools.jackson.databind.json.JsonMapper;
import java.time.Instant;
import java.math.BigDecimal;
import java.sql.Timestamp;
import static org.dromara.web.enterprise.execution.DesktopGenerationProof.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.security.*;
import org.dromara.web.enterprise.model.DesktopModelCatalogService;
import static org.mockito.Mockito.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import java.sql.Connection;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

/** Actual PG preparation component transactions. Explicit origin/evidence fixtures are not a trusted qualification issuer or native execution acceptance. */
@Tag("integration") @Testcontainers
class DesktopGenerationPreparationIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","generation_preparation_test").withEnv("POSTGRES_USER","generation_preparation_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private static final JsonMapper JSON=JsonMapper.builder().build();
    private DriverManagerDataSource source;private JdbcTemplate jdbc;private EnterpriseStore store;
    private TaskExecutionLimitService policy;private DesktopGenerationPreparationService preparation;
    @BeforeAll static void beans(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans);}

    private record Owner(String task,String session,String instance,String operation,String client,String thread,KeyPair signingKey) { }
    @BeforeEach void setup() throws Exception {
        source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/generation_preparation_test","generation_preparation_test",PASSWORD);jdbc=new JdbcTemplate(source);
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),new CommandDigest(JSON,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        policy=new TaskExecutionLimitService(store,"3","120","2");preparation=DesktopGenerationPreparationFixture.service(store,policy,new AiJson(JSON));
        jdbc.execute("truncate enterprise_ai_task,enterprise_ai_desktop_session,enterprise_ai_provider,enterprise_ai_gateway_service_identity,enterprise_ai_operation,enterprise_ai_origin_session,enterprise_ai_impact_preview,enterprise_ai_native_subject restart identity cascade");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values(42,'commit.source','Commit Source','ACTIVE') on conflict(user_id) do nothing");
        jdbc.update("insert into enterprise_ai_gateway_service_identity(id,gateway_id,certificate_fingerprint) values('internal-source-fixture','internal-source-fixture',?)","d".repeat(64));
        try(var c=transaction("fixture_model")){var tx=template(c);
            tx.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'fixture',1)");
            tx.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')");
            tx.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'fixture','模型')");
            tx.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,?,'{}')","a".repeat(64));c.commit();
        }
        var nativeCredential=NativeProviderCredentialFixture.acknowledged(store,new AiJson(JSON),20,"provider.test");
        readySubjects();
        store.tx(()->{
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(1,100,1,1,'CNY',clock_timestamp(),'{}'::jsonb,'LITELLM_NATIVE')");
            jdbc.update("insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency) values(100,1,1,?::uuid,'dw-model-100-r1-p1','synthetic','1',repeat('a',64),repeat('b',64),'{\"price\":1}'::jsonb,'CNY')",uuid());
            new NativeModelCredentialReferences(store).bind(100,1,1,nativeCredential);
            jdbc.update("update enterprise_ai_model set active_revision=1,active_price_revision=1 where id=100");return null;
        });
    }
    private void readySubjects(){
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','企业','ROOT') on conflict(dept_id) do nothing");
        jdbc.update("update enterprise_instance set root_dept_id=100,state='READY' where id=1");
        jdbc.update("update sys_user set dept_id=100,account_status='ACTIVE',credential_kind=null,status='0',del_flag='0',auth_version=1 where user_id in(2,42)");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 42,role_id from sys_role where role_key='EMPLOYEE' on conflict do nothing");
        var nativeApi=mock(NativeV1AdminAdapter.class);
        when(nativeApi.observeBudget(any(),any())).thenAnswer(call->{
            Subject type=call.getArgument(0);String id=call.getArgument(1);var row=jdbc.queryForMap("select * from enterprise_ai_native_subject where native_id=?",id);
            return new NativeV1AdminAdapter.BudgetObservation(type,id,(String)row.get("budget_id"),(BigDecimal)row.get("initial_limit"),EnterpriseStore.instant(row.get("initial_reset_at")),"1mo",null,Presence.SOURCE_UNAVAILABLE,Instant.now());
        });
        var subjects=new NativeSubjectService(store,new AiJson(JSON),nativeApi);
        var admin=new EnterpriseActor(2,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        for(var type:Subject.values()){
            long id=type==Subject.ORGANIZATION?1:type==Subject.DEPARTMENT?100:42;
            var plan=subjects.plan(admin,uuid(),type,id,type==Subject.ORGANIZATION?new BigDecimal("100"):null,"明确的原生主体测试夹具");
            assertEquals("VERIFIED",subjects.provision(admin,plan.id()).state());
        }
    }
    /** Token login and catalog are explicit fixtures; original PG proof, Main signatures, preparation and receipts are real. */
    @Test void signedBusinessPreparationSucceedsWithoutIndependentSourceAndKeepsFalseQualification() throws Exception {
        var owner=owned(true);var input=challenge(owner);var service=businessService(owner,input);
        var challenge=service.challenge(input);var result=service.create(input,challenge.get("challengeId").toString(),sign(owner.signingKey(),challenge));
        assertEquals("PREPARED",result.get("state"));assertEquals(false,result.get("runtimeQualified"));assertEquals(false,result.get("executionAuthorized"));
        assertEquals(result,service.operation(input.operationId()));
        assertEquals("GENERATION_SIGNATURE_REPLAYED",assertThrows(EnterpriseException.class,()->service.create(input,challenge.get("challengeId").toString(),sign(owner.signingKey(),challenge))).code());
        assertEquals("TRUSTED_MAIN_V1",jdbc.queryForObject("select admission_profile from enterprise_ai_generation_preparation",String.class));
    }
    @Test void signedBusinessPreparationStillRejectsWrongSignatureWithoutConsumingIntent() throws Exception {
        var owner=owned(true);var input=challenge(owner);var service=businessService(owner,input);var challenge=service.challenge(input);
        assertEquals("INSTANCE_PROOF_INVALID",assertThrows(EnterpriseException.class,()->service.create(input,challenge.get("challengeId").toString(),sign(KeyPairGenerator.getInstance("Ed25519").generateKeyPair(),challenge))).code());emptyPreparation(input);
    }
    private DesktopGenerationService businessService(Owner owner,Intent input){
        var sessions=mock(EnterpriseSessions.class);var actor=new EnterpriseActor(42,"commit.source",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        var origin=new EnterpriseSessions.DesktopOrigin(owner.session(),jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class),42,1,"NORMAL",EnterpriseStore.instant(jdbc.queryForObject("select expires_at from enterprise_ai_desktop_session where ref=?::uuid",Timestamp.class,owner.session())));
        when(sessions.requireDesktop()).thenReturn(actor);when(sessions.desktopOriginReference()).thenReturn(owner.session());when(sessions.requireDesktopOrigin(42,1,owner.session())).thenReturn(origin);when(sessions.requireDesktopOriginCommit(42,1,owner.session())).thenReturn(origin);
        var catalog=mock(DesktopModelCatalogService.class);var choice=input.selection();
        when(catalog.currentCommit(origin)).thenReturn(new DesktopModelCatalogService.Catalog(1,origin.enterpriseId(),choice.policyEpoch(),choice.catalogVersion(),"1",null,List.of(new DesktopModelCatalogService.Model("100","fixture","模型",choice.revision(),choice.priceRevision(),choice.capabilityDigest(),null)),List.of(),java.time.Instant.now().toString(),false));
        return new DesktopGenerationService(store,sessions,new ExecutionInstanceService(store,sessions),new ExecutionAdmissionPolicy(new ExecutionRuntimeQualificationGate(List.of()),"TRUSTED_MAIN_V1"),catalog,new AiJson(JSON),policy,preparation);
    }
    private static String sign(KeyPair key,Map<String,Object> c){try{var signature=Signature.getInstance("Ed25519");signature.initSign(key.getPrivate());signature.update(DesktopGenerationProof.payload(c.get("taskId").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString()));return Base64.getEncoder().encodeToString(signature.sign());}catch(GeneralSecurityException failure){throw new AssertionError(failure);}}
    @Test void trustedMainPreparationRetainsBusinessScopeWithoutIndependentEvidence() throws Exception {
        var owner=owned(true);var input=challenge(owner);var source=evidence(owner,3600);
        var profile=new ExecutionAdmissionPolicy(new ExecutionRuntimeQualificationGate(List.of()),"TRUSTED_MAIN_V1");
        store.tx(()->{consume(input);var now=EnterpriseStore.instant(jdbc.queryForObject("select clock_timestamp()",Timestamp.class));
            var scope=new ExecutionRuntimeQualification.Scope(source.enterpriseId(),source.actorId(),source.authVersion(),source.sessionRef(),source.executionInstanceId(),source.keyFingerprint(),now);
            preparation.prepareCommit(input,profile.prepare(scope,source.expiresAt()));return null;});
        var original=jdbc.queryForMap("select * from enterprise_ai_generation_preparation");
        assertEquals("TRUSTED_MAIN_V1",original.get("admission_profile"));assertNull(original.get("runtime_reference"));assertNull(original.get("runtime_version"));assertNull(original.get("runtime_qualified_at"));assertNotNull(original.get("business_checked_at"));
        assertTrue(jdbc.queryForObject("select enterprise_ai_prepared_credential_source_is_current(?::uuid)",Boolean.class,original.get("binding_id").toString()));
        assertEquals("PREPARED",jdbc.queryForObject("select state from enterprise_ai_generation",String.class));
        assertEquals(0,count("enterprise_ai_native_delivery"));assertEquals(0,count("enterprise_ai_native_request_hold"));
        denied("immutable",()->jdbc.update("update enterprise_ai_generation_preparation set admission_profile='INDEPENDENT_RUNTIME_V1'"));
    }
    @Test void trustedMainScopeCannotOutliveSessionOrCarryFakeIndependentEvidence() throws Exception {
        var owner=owned(true);var input=challenge(owner);var source=evidence(owner,3600);
        var scope=new ExecutionRuntimeQualification.Scope(source.enterpriseId(),42,source.authVersion(),owner.session(),owner.instance(),source.keyFingerprint(),source.qualifiedAt());
        var tooLong=new ExecutionAdmissionPolicy.Admission(ExecutionAdmissionPolicy.Profile.TRUSTED_MAIN_V1,scope,scope.asOf(),scope.asOf().plusSeconds(86400),null);
        denied("GENERATION_PREPARATION_BUSINESS_SCOPE_INVALID",()->store.tx(()->{consume(input);preparation.prepareCommit(input,tooLong);return null;}));emptyPreparation(input);
        var fake=new ExecutionAdmissionPolicy.Admission(ExecutionAdmissionPolicy.Profile.TRUSTED_MAIN_V1,scope,scope.asOf(),source.expiresAt(),source);
        denied("enterprise_ai_generation_admission_profile",()->store.tx(()->{consume(input);preparation.prepareCommit(input,fake);return null;}));emptyPreparation(input);
    }
    @Test void originalPreparationCommitsAllSourcesWithoutKeyTurnOrDispatch() throws Exception {
        var owner=owned(true);var input=challenge(owner);var evidence=evidence(owner,3600);
        execute(input,evidence);
        assertEquals("PREPARED",jdbc.queryForObject("select state from enterprise_ai_generation",String.class));
        assertEquals(2L,jdbc.queryForObject("select version from enterprise_ai_task",Long.class));
        for(String table:List.of("enterprise_ai_generation_preparation","enterprise_ai_binding","enterprise_ai_binding_lease","enterprise_ai_binding_lease_event","enterprise_ai_native_credential","enterprise_ai_native_credential_event","enterprise_ai_native_credential_gateway","enterprise_ai_task_generation_clock"))assertEquals(1,count(table),table);
        assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding",String.class));
        assertEquals("ISSUING",jdbc.queryForObject("select state from enterprise_ai_native_credential",String.class));
        assertTrue(jdbc.queryForObject("select send_started_at is null and native_fingerprint is null from enterprise_ai_native_credential",Boolean.class));
        assertTrue(jdbc.queryForObject("select native_turn_id is null from enterprise_ai_generation",Boolean.class));
        assertTrue(jdbc.queryForObject("select expires_at=issued_at+interval '300 seconds' from enterprise_ai_binding_lease",Boolean.class));
        for(String table:List.of("enterprise_ai_native_delivery","enterprise_ai_native_request_hold"))assertEquals(0,count(table),table);
        var snapshot=policy.snapshot(owner.task());assertEquals(1L,snapshot.currentGeneration());assertEquals(2,snapshot.pointerVersion());assertEquals(0,snapshot.consumedCalls());assertEquals(0,snapshot.heldCalls());
        assertTrue(snapshot.activeTimeUpperBoundMillis()>=0);assertEquals(owner.thread(),snapshot.currentThread());
        String before=retained();var reconstructed=DesktopGenerationPreparationFixture.service(store,new TaskExecutionLimitService(store,"99","999","99"),new AiJson(JSON));
        assertEquals("TASK_PRIOR_EXECUTION_UNRESOLVED",assertThrows(EnterpriseException.class,()->store.tx(()->{reconstructed.prepareCommit(input,evidence);return null;})).code());
        assertEquals(before,retained());
    }
    @Test void qualificationOriginMismatchRollsBackChallengeVersionClockLeaseAndCredential() throws Exception {
        var owner=owned(true);var input=challenge(owner);var e=evidence(owner,3600);
        for(var wrong:List.of(
            new ExecutionRuntimeQualification.Evidence(e.reference(),e.version(),uuid(),e.actorId(),e.authVersion(),e.sessionRef(),e.executionInstanceId(),e.keyFingerprint(),e.qualifiedAt(),e.expiresAt()),
            new ExecutionRuntimeQualification.Evidence(e.reference(),e.version(),e.enterpriseId(),e.actorId(),e.authVersion()+1,e.sessionRef(),e.executionInstanceId(),e.keyFingerprint(),e.qualifiedAt(),e.expiresAt()),
            new ExecutionRuntimeQualification.Evidence(e.reference(),e.version(),e.enterpriseId(),e.actorId(),e.authVersion(),e.sessionRef(),e.executionInstanceId(),"d".repeat(64),e.qualifiedAt(),e.expiresAt()))) {
            denied("GENERATION_PREPARATION_QUALIFICATION_INVALID",()->execute(input,wrong));emptyPreparation(input);
        }
    }
    @Test void originallySignedChoiceCannotBeSubstitutedInsidePreparation() throws Exception {
        var owner=owned(true);var input=challenge(owner);var c=input.selection();
        var wrong=new Intent(input.schemaVersion(),input.operationId(),input.taskId(),input.expectedVersion(),input.executionInstanceId(),input.nativeThreadId(),input.contextMode(),null,
            new Selection(c.modelId(),c.revision(),c.priceRevision(),c.policyEpoch(),c.catalogVersion(),"d".repeat(64)));
        denied("GENERATION_PREPARATION_ORIGIN_INVALID",()->execute(wrong,evidence(owner,3600)));emptyPreparation(input);
    }
    @Test void lateReceiptFailureRollsBackEveryPriorPreparationSource() throws Exception {
        var owner=owned(true);var input=challenge(owner);
        jdbc.execute("create function preparation_receipt_failure() returns trigger language plpgsql as $$begin raise exception 'injected original receipt failure';end$$");
        jdbc.execute("create trigger preparation_receipt_failure before insert on enterprise_ai_generation_control_receipt for each row execute function preparation_receipt_failure()");
        try{denied("injected original receipt failure",()->execute(input,evidence(owner,3600)));emptyPreparation(input);}
        finally{jdbc.execute("drop trigger preparation_receipt_failure on enterprise_ai_generation_control_receipt");jdbc.execute("drop function preparation_receipt_failure()");}
    }
    @Test void preparedGenerationCannotCommitWithoutItsCompleteOriginalOperation() throws Exception {
        var owner=owned(true);
        denied("GENERATION_PREPARATION_INCOMPLETE",()->store.tx(()->{
            jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,thread_id,model_id,model_revision,policy_epoch,state) values(?::uuid,1,?::uuid,?::uuid,?,100,1,1,'PREPARED')",owner.task(),owner.session(),owner.instance(),owner.thread());return null;
        }));assertEquals(0,count("enterprise_ai_generation"));assertEquals(0,count("enterprise_ai_task_generation_clock"));
    }
    @Test void credentialSendCannotBeCommittedInsideTheOriginalPreparationTransaction() throws Exception {
        var owner=owned(true);var input=challenge(owner);
        denied("GENERATION_PREPARATION_INCOMPLETE",()->store.tx(()->{
            consume(input);preparation.prepareCommit(input,evidence(owner,3600));
            jdbc.update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1");
            jdbc.update("insert into enterprise_ai_native_credential_event(credential_id,version,state,cleanup_state) select id,version,state,cleanup_state from enterprise_ai_native_credential");return null;
        }));emptyPreparation(input);
    }
    @Test void preparationDoesNotActivateLeaseRenewalTurnBindingOrDispatch() throws Exception {
        var owner=owned(true);execute(challenge(owner),evidence(owner,3600));var p=jdbc.queryForMap("select * from enterprise_ai_generation_preparation");
        var leases=new GatewayBindingLeaseService(store);String lease=p.get("lease_id").toString(),binding=p.get("binding_id").toString();
        assertEquals("BINDING_LEASE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->store.tx(()->{leases.requireCurrent(lease,binding,owner.session(),owner.instance());return null;})).code());
        assertEquals("BINDING_LEASE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->leases.renew(lease,1)).code());
        denied("GENERATION_ACTIVATION_UNAVAILABLE",()->jdbc.update("update enterprise_ai_generation set state='RUNNING',native_turn_id='invented-turn'"));
        assertEquals("TASK_NATIVE_HOLD_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->store.tx(()->{policy.requireNativeDispatchCommit(uuid());return null;})).code());
        assertEquals(0,count("enterprise_ai_native_request_hold"));
        assertEquals(1L,jdbc.queryForObject("select sequence from enterprise_ai_binding_lease",Long.class));
    }
    @Test void logoutClosesPreparingAccessWithoutResettingOriginalLeaseOrIntent() throws Exception {
        var owner=owned(true);execute(challenge(owner),evidence(owner,3600));var p=jdbc.queryForMap("select * from enterprise_ai_generation_preparation");String before=retained();
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",owner.session());
        var leases=new GatewayBindingLeaseService(store);
        assertEquals("BINDING_LEASE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->store.tx(()->{leases.requirePreparing(p.get("lease_id").toString(),p.get("binding_id").toString(),owner.session(),owner.instance());return null;})).code());
        assertEquals(before,retained());assertEquals(0,count("enterprise_ai_native_delivery"));
    }
    @Test void elapsedOriginalQualificationCannotBeUsedForCredentialPreparation() throws Exception {
        var owner=owned(true);execute(challenge(owner),evidence(owner,2));var p=jdbc.queryForMap("select * from enterprise_ai_generation_preparation");String before=retained();
        long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
        while(Boolean.TRUE.equals(jdbc.queryForObject("select runtime_expires_at>clock_timestamp() from enterprise_ai_generation_preparation",Boolean.class))){assertTrue(System.nanoTime()<end);Thread.sleep(20);}
        var leases=new GatewayBindingLeaseService(store);
        assertEquals("BINDING_LEASE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->store.tx(()->{leases.requirePreparing(p.get("lease_id").toString(),p.get("binding_id").toString(),owner.session(),owner.instance());return null;})).code());
        assertEquals(before,retained());
    }
    @Test void missingOriginalLimitsNeverGetBackfilledByPreparation() throws Exception {
        var owner=owned(false);var input=challenge(owner);
        assertEquals("TASK_LIMITS_NOT_CONFIGURED",assertThrows(EnterpriseException.class,()->execute(input,evidence(owner,3600))).code());
        emptyPreparation(input);assertEquals(0,count("enterprise_ai_task_execution_limit"));
    }
    @Test void originalModelMappingChangeRollsBackSignedPreparation() throws Exception {
        var owner=owned(true);var input=challenge(owner);jdbc.update("update enterprise_ai_model set active_revision=null,active_price_revision=null where id=100");
        denied("GENERATION_PREPARATION_CURRENT_SOURCE_INVALID",()->execute(input,evidence(owner,3600)));emptyPreparation(input);
    }
    @Test void concurrentFirstPreparationsCannotConsumeTwoSignaturesOrCreateTwoGenerations() throws Exception {
        var owner=owned(true);var first=challenge(owner);var second=challenge(owner);var e=evidence(owner,3600);String label="waiting_preparation_"+uuid();var workers=Executors.newSingleThreadExecutor();
        try {
            store.tx(()->{consume(first);preparation.prepareCommit(first,e);
                var future=workers.submit(()->{try{return store.tx(()->{jdbc.queryForObject("select set_config('application_name',?,true)",String.class,label);consume(second);preparation.prepareCommit(second,e);return "COMMITTED";});}catch(EnterpriseException failure){return failure.code();}catch(Exception failure){return messages(failure);}});
                try{awaitLock(label);assertFalse(future.isDone());}catch(Exception failure){throw new IllegalStateException(failure);}pending=future;return null;
            });assertTrue(pending.get(15,TimeUnit.SECONDS).contains("TASK_PRIOR_EXECUTION_UNRESOLVED"));
            assertEquals(1,count("enterprise_ai_generation"));assertEquals(1,count("enterprise_ai_generation_control_receipt"));
            assertTrue(jdbc.queryForObject("select consumed_at is null from enterprise_ai_generation_challenge where operation_id=?::uuid",Boolean.class,second.operationId()));
        }finally{workers.shutdownNow();}
    }
    private Future<String> pending;
    private Owner owned(boolean configured) throws Exception {var owner=prepare(true);store.tx(()->{if(configured)policy.freezeConfigured(owner.task());own(jdbc,owner);return null;});return owner;}
    private Intent challenge(Owner owner) {
        var control=jdbc.queryForMap("select policy_epoch,catalog_version from enterprise_ai_control_state where instance_id=1");
        var input=new Intent(1,uuid(),owner.task(),"1",owner.instance(),owner.thread(),"REUSE",null,
            new Selection("100","1","1",control.get("policy_epoch").toString(),control.get("catalog_version").toString(),"a".repeat(64)));
        jdbc.update("""
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_generation_challenge(id,operation_id,task_id,session_ref,execution_instance_id,actor_id,native_thread_id,expected_version,intent,body_hash,nonce,issued_at,expires_at)
            select ?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,42,?,1,?::jsonb,?,?,now,now+interval '60 seconds' from moment
            """,uuid(),input.operationId(),owner.task(),owner.session(),owner.instance(),owner.thread(),canonical(input),bodyHash(input),"b".repeat(64));return input;
    }
    private ExecutionRuntimeQualification.Evidence evidence(Owner owner,long seconds) {
        var row=jdbc.queryForMap("select s.auth_version,e.key_fingerprint,i.public_id,clock_timestamp() now from enterprise_ai_desktop_session s join enterprise_ai_execution_instance e on e.session_ref=s.ref join enterprise_ai_desktop_identity i on i.instance_id=s.instance_id where e.id=?::uuid",owner.instance());
        Instant now=EnterpriseStore.instant(row.get("now"));return new ExecutionRuntimeQualification.Evidence("pg-component-fixture:no-runtime-attestation","1",row.get("public_id").toString(),42,EnterpriseStore.number(row.get("auth_version")),owner.session(),owner.instance(),row.get("key_fingerprint").toString(),now,now.plusSeconds(seconds));
    }
    private void consume(Intent input){jdbc.update("update enterprise_ai_generation_challenge set consumed_at=clock_timestamp() where operation_id=?::uuid",input.operationId());}
    private void execute(Intent input,ExecutionRuntimeQualification.Evidence evidence){store.tx(()->{consume(input);preparation.prepareCommit(input,evidence);return null;});}
    private void emptyPreparation(Intent input){
        for(String table:List.of("enterprise_ai_generation","enterprise_ai_generation_preparation","enterprise_ai_binding","enterprise_ai_binding_lease","enterprise_ai_native_credential","enterprise_ai_native_credential_gateway","enterprise_ai_native_delivery","enterprise_ai_task_generation_clock","enterprise_ai_generation_control_receipt"))assertEquals(0,count(table),table);
        assertEquals(1L,jdbc.queryForObject("select version from enterprise_ai_task where id=?::uuid",Long.class,input.taskId()));
        assertTrue(jdbc.queryForObject("select consumed_at is null from enterprise_ai_generation_challenge where operation_id=?::uuid",Boolean.class,input.operationId()));
    }
    private String retained(){return jdbc.queryForObject("select json_build_object('owner',p,'generation',g,'lease',l,'credential',c,'receipt',r)::text from enterprise_ai_generation_preparation p join enterprise_ai_generation g using(task_id,generation) join enterprise_ai_binding_lease l on l.id=p.lease_id join enterprise_ai_native_credential c on c.id=p.credential_id join enterprise_ai_generation_control_receipt r on r.operation_id=p.operation_id",String.class);}
    private Owner prepare(boolean existingTask) throws Exception {
        var owner=new Owner(uuid(),uuid(),uuid(),uuid(),uuid(),"native-source-"+uuid(),KeyPairGenerator.getInstance("Ed25519").generateKeyPair());
        String key=Base64.getEncoder().encodeToString(owner.signingKey().getPublic().getEncoded());
        jdbc.update("""
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,credential_generation,purpose,issued_at,expires_at)
            select ?::uuid,1,?,42,1,0,'NORMAL',now,now+interval '8 hours' from moment
            """,owner.session(),ExecutionProof.fingerprint(key));
        String challenge=uuid();jdbc.update("""
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_execution_challenge(id,session_ref,request_id,execution_instance_id,public_key,key_fingerprint,nonce,issued_at,expires_at)
            select ?::uuid,?::uuid,?::uuid,?::uuid,?,?,?,now,now+interval '60 seconds' from moment
            """,challenge,owner.session(),uuid(),owner.instance(),key,ExecutionProof.fingerprint(key),"b".repeat(64));
        jdbc.update("update enterprise_ai_execution_challenge set consumed_at=clock_timestamp() where id=?::uuid",challenge);
        jdbc.update("insert into enterprise_ai_execution_instance(id,challenge_id,session_ref,public_key,key_fingerprint,registered_at,expires_at) select c.execution_instance_id,c.id,c.session_ref,c.public_key,c.key_fingerprint,c.consumed_at,s.expires_at from enterprise_ai_execution_challenge c join enterprise_ai_desktop_session s on s.ref=c.session_ref where c.id=?::uuid",challenge);
        jdbc.update("""
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_task_create_challenge(id,operation_id,task_id,session_ref,execution_instance_id,actor_id,client_task_id,native_thread_id,body_hash,nonce,issued_at,expires_at)
            select ?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,42,?::uuid,?,?,?,now,now+interval '60 seconds' from moment
            """,uuid(),owner.operation(),owner.task(),owner.session(),owner.instance(),owner.client(),owner.thread(),"a".repeat(64),"c".repeat(64));
        jdbc.update("update enterprise_ai_task_create_challenge set consumed_at=clock_timestamp() where operation_id=?::uuid",owner.operation());
        if(existingTask)task(jdbc,owner);return owner;
    }
    private void task(JdbcTemplate tx,Owner owner){tx.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER','42',?::uuid,?::uuid)",owner.task(),owner.session(),owner.instance());}
    private void own(JdbcTemplate tx,Owner owner){
        tx.update("insert into enterprise_ai_desktop_task_owner(task_id,actor_id,operation_id,created_session_ref,created_instance_id,client_task_id) values(?::uuid,42,?::uuid,?::uuid,?::uuid,?::uuid)",owner.task(),owner.operation(),owner.session(),owner.instance(),owner.client());
        tx.update("insert into enterprise_ai_task_thread(instance_id,native_thread_id,task_id,subject_type,subject_id) values(1,?,?::uuid,'USER','42')",owner.thread(),owner.task());
    }
    private Connection transaction(String label) throws Exception {var c=source.getConnection();c.setAutoCommit(false);template(c).queryForObject("select set_config('application_name',?,false)",String.class,label);return c;}
    private JdbcTemplate template(Connection connection){return new JdbcTemplate(new SingleConnectionDataSource(connection,true));}
    private void awaitLock(String label) throws Exception {
        // A separate autocommit connection observes live locks, outside the owner's cached transaction statistics.
        try(var c=source.getConnection()){var observer=template(c);long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(10);
            while(System.nanoTime()<end){
                if(Boolean.TRUE.equals(observer.queryForObject("select exists(select 1 from pg_stat_activity where application_name=? and wait_event_type='Lock')",Boolean.class,label)))return;
                Thread.sleep(20);
            }
        }fail("no actual PG lock wait observed for "+label);
    }
    private long count(String table){return jdbc.queryForObject("select count(*) from "+table,Long.class);}
    private static String uuid(){return UUID.randomUUID().toString();}
    private static String messages(Throwable failure){var result=new StringBuilder();for(Throwable cause=failure;cause!=null;cause=cause.getCause())result.append(cause.getMessage()).append('\n');return result.toString();}
    private interface Action {void run() throws Exception;}
    private static void denied(String expected,Action action){assertTrue(messages(assertThrows(Exception.class,action::run)).contains(expected),expected);}
}

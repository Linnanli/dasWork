package org.dromara.web.enterprise.gateway;

import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.math.BigDecimal;
import java.time.Instant;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import cn.hutool.extra.spring.SpringUtil;
import tools.jackson.databind.json.JsonMapper;
import static org.mockito.Mockito.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import static org.junit.jupiter.api.Assertions.*;

/** Native baseline subject identities, budget bindings and concurrent send claims. No license mock or Provider traffic. */
@Tag("integration") @Testcontainers
class NativeSubjectIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","native_upgrade").withEnv("POSTGRES_USER","native_upgrade").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private static final JsonMapper MAPPER=JsonMapper.builder().build();
    private static final AiJson JSON=new AiJson(MAPPER);
    private static final EnterpriseActor ADMIN=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @BeforeAll static void applicationJson(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);}
    private String database,directory;private JdbcTemplate jdbc;
    @BeforeEach void baseline() throws Exception {
        database="native_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","native_upgrade",database).getExitCode());
        assertEquals(0,shell("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp /opt/enterprise-database/migrations/V*.sql "+directory+"/migrations/").getExitCode());
        migrate();
        jdbc=new JdbcTemplate(new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/"+database,"native_upgrade",PASSWORD));
    }
    @Test void unassociatedNativeModelKeepsUnknownRetirementDependency() throws Exception {
        migrate();
        var store=store();store.tx(()->{
            // Historical unassociated metadata remains unreadied; normal inserts require a credential.
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'old-native-candidate',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v1')");
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(901,'unbound-native','待核对原生来源')");
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(901,1,20,1,repeat('a',64),'{}'::jsonb)");
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(9001,901,1,1,'CNY',clock_timestamp(),'{}'::jsonb,'LITELLM_NATIVE')");
            jdbc.update("""
                insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,cost_catalog_version,
                    cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency)
                values(901,1,1,?::uuid,'dw-model-901-r1-p1','fixture','1',repeat('b',64),repeat('c',64),'{"price":1}'::jsonb,'CNY')
                """,UUID.randomUUID().toString());return null;
        });
        String before=sql("select row_to_json(x)::text from enterprise_ai_native_model_revision x");
        String historyQuery="select jsonb_agg(to_jsonb(h) order by version)::text from enterprise_schema_history h";
        String history=sql(historyQuery);
        migrate();migrate();
        assertEquals(before,sql("select row_to_json(x)::text from enterprise_ai_native_model_revision x"));
        assertEquals(history,sql(historyQuery));
        assertEquals("0",sql("select count(*) from enterprise_ai_native_model_credential"));
        assertEquals("0",sql("select count(*) from enterprise_ai_native_provider_credential"));
        assertEquals("NATIVE_MODEL_SOURCE_UNRECONCILED:true",sql("select reason||':'||unknown from enterprise_ai_revision_retirement_dependency where model_id=901 and revision=1"));
        rejects(()->jdbc.update("update enterprise_ai_model_revision set retired_at=clock_timestamp() where model_id=901 and revision=1"));
    }
    @Test void stableSubjectCannotChangeBudgetIdentityResetCycleOrBecomeReadyWithoutEvidence(){
        migrate();String id=organization();
        rejects(()->jdbc.update("update enterprise_ai_native_subject set budget_id='other',version=version+1 where id=?::uuid",id));
        rejects(()->jdbc.update("update enterprise_ai_native_subject set initial_reset_at=initial_reset_at+interval '1 month',version=version+1 where id=?::uuid",id));
        rejects(()->jdbc.update("update enterprise_ai_native_subject set state='VERIFIED',verified_at=clock_timestamp(),version=version+1 where id=?::uuid",id));
        rejects(()->jdbc.update("delete from enterprise_ai_native_subject where id=?::uuid",id));
        assertEquals("PLANNED",sql("select state from enterprise_ai_native_subject"));
    }
    @Test void concurrentClaimsAllowExactlyOneSendAndUnknownCanOnlyBecomeObserved() throws Exception {
        migrate();String subject=organization(),id=UUID.randomUUID().toString();jdbc.update("insert into enterprise_ai_native_write(id,subject_ref,action) values(?::uuid,?::uuid,'CREATE_BUDGET')",id,subject);
        CountDownLatch start=new CountDownLatch(1);var workers=Executors.newFixedThreadPool(2);
        try {
            Callable<Integer> claim=()->{start.await();return jdbc.update("update enterprise_ai_native_write set state='SEND_CLAIMED',claimed_at=clock_timestamp(),version=version+1 where id=?::uuid and state='NOT_STARTED' and version=1",id);};
            var a=workers.submit(claim);var b=workers.submit(claim);start.countDown();assertEquals(1,a.get(15,TimeUnit.SECONDS)+b.get(15,TimeUnit.SECONDS));
        }finally{workers.shutdownNow();}
        jdbc.update("update enterprise_ai_native_write set state='UNKNOWN',version=version+1 where id=?::uuid",id);
        rejects(()->jdbc.update("update enterprise_ai_native_write set state='NOT_STARTED',claimed_at=null,version=version+1 where id=?::uuid",id));
        rejects(()->jdbc.update("update enterprise_ai_native_write set state='SEND_CLAIMED',version=version+1 where id=?::uuid",id));
        jdbc.update("update enterprise_ai_native_write set state='OBSERVED',observed_at=clock_timestamp(),version=version+1 where id=?::uuid",id);
        rejects(()->jdbc.update("update enterprise_ai_native_write set state='UNKNOWN',observed_at=null,version=version+1 where id=?::uuid",id));
    }
    @Test void coordinatorCommitsBeforeIoAndOnlyOneConcurrentCallerOwnsTheSend() throws Exception {
        migrate();String subject=organization();var store=store();var coordinator=new NativeWriteCoordinator(store);
        store.tx(()->{store.lockInstance();coordinator.plan(subject,NativeWriteCoordinator.Action.CREATE_BUDGET);return null;});
        var sends=new AtomicInteger();var start=new CountDownLatch(1);var workers=Executors.newFixedThreadPool(2);
        Runnable send=()->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());assertEquals("SEND_CLAIMED",sql("select state from enterprise_ai_native_write"));sends.incrementAndGet();};
        try {
            Callable<NativeWriteCoordinator.Outcome> attempt=()->{start.await();return new NativeWriteCoordinator(store).execute(subject,NativeWriteCoordinator.Action.CREATE_BUDGET,send);};
            var a=workers.submit(attempt);var b=workers.submit(attempt);start.countDown();a.get(15,TimeUnit.SECONDS);b.get(15,TimeUnit.SECONDS);
        }finally{workers.shutdownNow();}
        assertEquals(1,sends.get());assertEquals(NativeWriteCoordinator.Outcome.OBSERVED,coordinator.state(subject,NativeWriteCoordinator.Action.CREATE_BUDGET));
        assertEquals(NativeWriteCoordinator.Outcome.OBSERVED,coordinator.execute(subject,NativeWriteCoordinator.Action.CREATE_BUDGET,send));assertEquals(1,sends.get());
        assertThrows(IllegalStateException.class,()->store.tx(()->coordinator.execute(subject,NativeWriteCoordinator.Action.CREATE_BUDGET,send)));assertEquals(1,sends.get());
    }
    @Test void unknownNativeCreateCanOnlyQueryItsOriginalBudgetAfterServiceRestart(){
        migrate();businessIdentity();var store=store();var api=mock(NativeV1AdminAdapter.class);var service=new NativeSubjectService(store,JSON,api);
        var mapping = NativeSubjectFixture.pending(store, service, Subject.ORGANIZATION, 1, null);
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"synthetic response loss")).when(api).createBudget(eq(mapping.budgetId()),any(),eq(Subject.ORGANIZATION),any());
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"synthetic unavailable query")).when(api).verifyBudget(eq(mapping.budgetId()),any(),any());
        assertThrows(EnterpriseException.class, () -> service.synchronize(mapping, ignored -> {}));
        var restarted = new NativeSubjectService(store, JSON, api);
        assertThrows(EnterpriseException.class, () -> restarted.synchronize(mapping, ignored -> {}));
        verify(api,times(1)).createBudget(eq(mapping.budgetId()),any(),eq(Subject.ORGANIZATION),any());
        verify(api,times(1)).verifyBudget(eq(mapping.budgetId()),any(),any());
        verify(api,never()).createOrganization(any(),any());
        assertEquals("UNKNOWN",sql("select state from enterprise_ai_native_write where action='CREATE_BUDGET'"));
        doNothing().when(api).verifyBudget(any(),any(),any());
        restarted.synchronize(mapping, ignored -> {});
        verify(api,times(1)).createOrganization(mapping.nativeId(), mapping.budgetId());
        verify(api,times(1)).createBudget(any(),any(),any(),any());
    }

    @Test void setupRetrySkipsVerifiedStepsAndOnlyReleasesDefinitiveNonDelivery() {
        var store = store();
        var api = mock(NativeV1AdminAdapter.class);
        var service = new NativeSubjectService(store, JSON, api);
        var setup = store.tx(() -> service.reserveSetup("测试", "test.admin", "管理员"));
        var first = setup.enterprise();
        doThrow(new EnterpriseException("NATIVE_REQUEST_NOT_SENT",503,"offline")).doNothing()
            .when(api).createOrganization(first.nativeId(), first.budgetId());
        assertThrows(EnterpriseException.class, () -> service.synchronize(first, ignored -> {}));
        assertThrows(EnterpriseException.class, () -> service.verified(Subject.ORGANIZATION, 1));
        var retry = store.tx(() -> service.reserveSetup("测试", "test.admin", "管理员"));
        assertEquals(setup, retry);
        assertThrows(EnterpriseException.class, () -> store.tx(() -> service.reserveSetup("测试", "other.admin", "管理员")));
        service.synchronize(retry.enterprise(), ignored -> {});
        verify(api,times(1)).createBudget(eq(first.budgetId()),isNull(),eq(Subject.ORGANIZATION),any());
        verify(api,times(2)).createOrganization(first.nativeId(),first.budgetId());
        assertEquals("2",sql("select count(*) from enterprise_ai_native_write where state='OBSERVED'"));
        assertEquals("3",sql("select count(*) from enterprise_ai_native_subject where state='PLANNED' and initial_limit is null"));
    }

    @Test void zeroInitialLimitsAreStoredAndProvisionedWithoutBecomingUnlimited(){
        businessIdentity();var store=store();var api=mock(NativeV1AdminAdapter.class);
        var service=new NativeSubjectService(store,JSON,api);nativeObservations(api);
        var organization=ready(service,Subject.ORGANIZATION,1,BigDecimal.ZERO);
        var department=ready(service,Subject.DEPARTMENT,100,BigDecimal.ZERO);
        var user=ready(service,Subject.USER,2,null);
        for(var mapping:List.of(organization,department))assertEquals(0,mapping.initialLimit().signum());
        assertNull(user.initialLimit());
        verify(api).createBudget(eq(organization.budgetId()),argThat(amount->amount!=null && amount.signum()==0),eq(Subject.ORGANIZATION),any());
        verify(api).createBudget(eq(department.budgetId()),argThat(amount->amount!=null && amount.signum()==0),eq(Subject.DEPARTMENT),any());
        rejects(()->jdbc.update("update enterprise_ai_native_subject set initial_limit=-1 where id=?::uuid",organization.id()));
    }
    @Test void bindingUsesRootAndAllParentsAndRejectsMovementOrMissingAncestor(){
        migrate();businessIdentity();var store=store();var api=mock(NativeV1AdminAdapter.class);var service=new NativeSubjectService(store,JSON,api);nativeObservations(api);
        var org=ready(service,Subject.ORGANIZATION,1,new BigDecimal("100"));var root=ready(service,Subject.DEPARTMENT,100,null);
        var parent=ready(service,Subject.DEPARTMENT,101,null);var leaf=ready(service,Subject.DEPARTMENT,102,null);var user=ready(service,Subject.USER,2,null);
        var resolver=new NativeKeyBindingResolver(store,service);var snapshot=resolver.resolve(2);
        assertEquals(List.of(root.nativeId(),parent.nativeId(),leaf.nativeId()),snapshot.ancestorTags());assertEquals(leaf.teamId(),snapshot.teamId());assertEquals(org.nativeId(),snapshot.organizationId());assertEquals(user.nativeId(),snapshot.userId());
        jdbc.update("update sys_user set dept_id=101 where user_id=2");assertThrows(EnterpriseException.class,()->resolver.requireCurrent(2,snapshot));
        assertEquals(parent.teamId(),resolver.resolve(2).teamId());
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(103,101,'0,100,101','未核验部门','UNVERIFIED')");
        NativeSubjectFixture.pending(store,service,Subject.DEPARTMENT,103,null);jdbc.update("update sys_user set dept_id=103 where user_id=2");
        assertEquals("NATIVE_SUBJECT_NOT_READY",assertThrows(EnterpriseException.class,()->resolver.resolve(2)).code());
        assertEquals("0",sql("select count(*) from enterprise_ai_native_credential"));assertFalse(jdbc.queryForObject("select to_regclass('enterprise_ai_ledger_entry') is not null",Boolean.class));
    }
    @Test void missingRouterFailsBeforeSetupCanSend() {
        var api = mock(NativeV1AdminAdapter.class);
        var service = new NativeSubjectService(store(), JSON, api);
        doThrow(new EnterpriseException("NATIVE_MANAGEMENT_NOT_READY",503,"synthetic missing Router")).when(api).requireDepartmentManagementReady();
        assertThrows(EnterpriseException.class, service::checkDepartmentAccess);
        verify(api, never()).createBudget(any(), any(), any(), any());
    }

    @Test void diagnosticBudgetPathUsesEveryCurrentControlAndRefusesChangesDuringNativeReads() throws Exception {
        businessIdentity();jdbc.update("update enterprise_instance set state='READY' where id=1");
        var store=store();var api=mock(NativeV1AdminAdapter.class);nativeObservations(api);
        var subjects=new NativeSubjectService(store,JSON,api);
        var organization=ready(subjects,Subject.ORGANIZATION,1,new BigDecimal("100"));
        for(long id:List.of(100L,101L,102L))ready(subjects,Subject.DEPARTMENT,id,null);
        var path=java.nio.file.Files.createTempFile("diagnostic-subject-",".json");
        try {
            java.nio.file.Files.writeString(path,JSON.write(Map.of("schemaVersion",1,"kind","DASWORK_LITELLM_DIAGNOSTIC_SUBJECT_V1",
                "departmentId",102,"organizationId",organization.nativeId(),"userId","dw-diagnostic-user-fixed",
                "teamId","dw-diagnostic-team-fixed","maxCheckBudgetCny",new BigDecimal("1.00"))));
            String hash=HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(java.nio.file.Files.readAllBytes(path)));
            var resolver=new NativeDiagnosticSubjectResolver(store,subjects,api,NativeDiagnosticSubjectPin.load(path.toString(),hash,JSON));
            clearInvocations(api);
            var result=resolver.resolve();
            assertTrue(result.budgetPathVerified());assertEquals(4,result.budgetControls().size());
            assertEquals(List.of("1","1","1","1"),result.budgetControls().stream().map(NativeDiagnosticSubjectResolver.BudgetControl::version).toList());
            verify(api,times(4)).observeBudget(any(),any());
            assertDoesNotThrow(()->store.tx(()->{resolver.requireCurrentSnapshot(result);return null;}));
            // Fixture change models an intervening budget control generation, without bumping organization version.
            doAnswer(call->{
                assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
                store.tx(()->{
                    jdbc.execute("set local session_replication_role=replica");
                    jdbc.update("update enterprise_ai_native_budget_control set version=version+1 where subject_ref=?::uuid",organization.id());
                    return null;
                });return null;
            }).when(api).verifyTeam("dw-diagnostic-team-fixed",organization.nativeId());
            assertEquals("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE",assertThrows(EnterpriseException.class,resolver::resolve).code());
            var changed=assertThrows(EnterpriseException.class,()->store.tx(()->{resolver.requireCurrentSnapshot(result);return null;}));
            assertEquals("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE",changed.code());
            assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_intent",Integer.class));
            assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
        } finally {java.nio.file.Files.deleteIfExists(path);}
    }

    private NativeSubjectService.Mapping ready(NativeSubjectService service,Subject subject,long id,BigDecimal limit){
        return NativeSubjectFixture.ready(store(),service,subject,id,limit);
    }
    private void nativeObservations(NativeV1AdminAdapter api){
        when(api.observeBudget(any(),any())).thenAnswer(call->{Subject subject=call.getArgument(0);String id=call.getArgument(1);var row=jdbc.queryForMap("select * from enterprise_ai_native_subject where native_id=?",id);
            return new NativeV1AdminAdapter.BudgetObservation(subject,id,(String)row.get("budget_id"),(BigDecimal)row.get("initial_limit"),EnterpriseStore.instant(row.get("initial_reset_at")),"1mo",null,Presence.SOURCE_UNAVAILABLE,Instant.now());});
    }
    private void businessIdentity(){
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','企业','ROOT'),(101,100,'0,100','父部门','PARENT'),(102,101,'0,100,101','当前部门','LEAF')");
        jdbc.update("update enterprise_instance set root_dept_id=100 where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,dept_id) values(1,'fixture.admin','管理员','ACTIVE',100),(2,'fixture.employee','员工','ACTIVE',102)");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 2,role_id from sys_role where role_key='EMPLOYEE'");
    }
    private EnterpriseStore store(){return new EnterpriseStore(jdbc,new DataSourceTransactionManager(jdbc.getDataSource()),new CommandDigest(MAPPER,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));}
    private String organization(){
        String id=UUID.randomUUID().toString(),nativeId="dw-org-"+id;
        jdbc.update("""
            insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,budget_id,initial_limit,initial_reset_at)
            values(?::uuid,'ORGANIZATION',1,?,?,?,100,(date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai')
            """,id,nativeId,nativeId,"dw-budget-"+id);return id;
    }
    private void rejects(Runnable action){assertThrows(org.springframework.dao.DataAccessException.class,action::run);}
    private String environment(){return "POSTGRES_HOST=127.0.0.1 POSTGRES_DB="+database+" POSTGRES_USER=native_upgrade POSTGRES_PASSWORD="+PASSWORD;}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new AssertionError(failure);}}
    private String sql(String query){var result=shell(environment()+" psql -XAt -h 127.0.0.1 -U native_upgrade -d "+database+" -c "+quote(query));assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private static String quote(String text){return "'"+text.replace("'","'\"'\"'")+"'";}
}

package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.math.BigDecimal;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.dromara.web.enterprise.gateway.NativeBudgetContracts.*;

/** Actual PG scopes/current mappings; explicitly mocked native reads, no licensing or inference claims. */
@Tag("integration") @Testcontainers
class NativeBudgetQueryIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","budget_read").withEnv("POSTGRES_USER","budget_read").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private static final JsonMapper MAPPER=JsonMapper.builder().build();
    private static final AiJson JSON=new AiJson(MAPPER);
    private static final EnterpriseActor ADMIN=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private static final EnterpriseActor MANAGER=new EnterpriseActor(3,"fixture.manager",EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @BeforeAll static void applicationJson(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);}
    private JdbcTemplate jdbc;private EnterpriseStore store;private NativeV1AdminAdapter api;private NativeSubjectService subjects;
    @BeforeEach void fixture(){
        jdbc=new JdbcTemplate(new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/budget_read","budget_read",PASSWORD));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_schema_history where version='V048'",Integer.class));
        jdbc.execute("truncate enterprise_ai_native_subject,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,enterprise_management_scope,sys_user_role,sys_user,sys_dept restart identity cascade");
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','root-company','ROOT'),(101,100,'0,100','hidden-parent','PARENT'),(102,101,'0,100,101','visible-leaf','LEAF'),(103,100,'0,100','outside','OUTSIDE')");
        jdbc.update("update enterprise_instance set state='READY',root_dept_id=100,organization_version=1,version=1 where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,dept_id) values(1,'fixture.admin','Admin','ACTIVE',100),(2,'fixture.employee','Employee','ACTIVE',102),(3,'fixture.manager','Manager','ACTIVE',103)");
        for(var role:Map.of(1,"ENTERPRISE_ADMIN",2,"EMPLOYEE",3,"DEPARTMENT_ADMIN").entrySet())jdbc.update("insert into sys_user_role(user_id,role_id) select ?,role_id from sys_role where role_key=?",role.getKey(),role.getValue());
        jdbc.update("insert into enterprise_management_scope(user_id,dept_id,include_children) values(3,102,false)");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(jdbc.getDataSource()),new CommandDigest(MAPPER,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        api=mock(NativeV1AdminAdapter.class);subjects=new NativeSubjectService(store,JSON,api);
        readAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return initial(call.getArgument(0),call.getArgument(1));});
        ready(Subject.ORGANIZATION,1,new BigDecimal("100"));for(long id:List.of(100L,101L,102L))ready(Subject.DEPARTMENT,id,null);ready(Subject.USER,2,null);
        reset(api);ordinaryReads();
    }
    @Test void orderedLayersUseActualValuesRetainPrecisionAndDoNotWriteMoneyOrCommands(){
        String before=databaseState();var view=query(api).read(ADMIN,SubjectType.USER,2);
        assertEquals(List.of("1","100","101","102","2"),view.layers().stream().map(Layer::subjectId).toList());
        assertEquals(List.of("ENTERPRISE","ANCESTOR_DEPARTMENT","ANCESTOR_DEPARTMENT","DIRECT_DEPARTMENT","USER"),view.layers().stream().map(Layer::relation).toList());
        assertEquals("700.123456789123456789",view.layers().getFirst().nativeValues().maxBudget());assertNull(view.layers().getFirst().maxBudget());
        assertNull(view.layers().getFirst().currency());assertEquals("UNVERIFIED",view.layers().getFirst().nativeValues().currencyEvidence());
        assertEquals("0",view.layers().getFirst().nativeValues().spend());assertEquals("PARTIAL",view.evidenceStatus());assertEquals(5,view.coverage().observedLayers());
        assertEquals("CURRENT",view.cycleMode());assertNull(view.watermark());assertEquals("NOT_INTEGRATED",view.blockingSourcesStatus());
        for(var layer:view.layers()){assertNull(layer.cycle().start());assertNull(layer.availableAmount());assertNull(layer.reservationAmount());assertEquals("UNKNOWN",layer.sync().cacheState());}
        assertEquals(before,databaseState());verify(api,times(5)).observeBudget(any(),any());verify(api).verifyTeam(any(),any());verifyNoMoreInteractions(api);
        assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_ledger_entry\')",String.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
    }
    @Test void departmentManagerGetsNoHiddenAncestorIdentitiesOrGlobalUserSpend(){
        var view=query(api).read(MANAGER,SubjectType.USER,2);
        for(var hidden:view.layers().subList(0,3)){assertEquals("RESTRICTED",hidden.visibility());assertNull(hidden.subjectId());assertNull(hidden.nativeValues());assertNull(hidden.budgetResetAt());}
        var employee=view.layers().getLast();assertEquals("RESTRICTED",employee.spendVisibility());assertNull(employee.nativeSpend());assertNull(employee.nativeValues().spend());
        assertEquals("NOT_AUTHORIZED",employee.nativeValues().spendStatus());String encoded=JSON.write(view);assertFalse(encoded.contains("hidden-parent"));assertFalse(encoded.contains("987.65"));assertFalse(encoded.contains("dw-"));
        verify(api,times(2)).observeBudget(any(),any());verify(api,never()).observeBudget(eq(Subject.ORGANIZATION),any());
    }
    @Test void noScopeOrHomeDepartmentDoesNotGrantBudgetAccess(){
        assertEquals(404,denied(()->query(api).read(MANAGER,SubjectType.DEPARTMENT,103)).status());
        jdbc.update("delete from enterprise_management_scope where user_id=3");assertEquals(404,denied(()->query(api).read(MANAGER,SubjectType.USER,2)).status());verifyNoInteractions(api);
    }
    @Test void directScopeDoesNotIncludeDescendantsWithoutExplicitGrant(){
        jdbc.update("delete from enterprise_management_scope where user_id=3");jdbc.update("insert into enterprise_management_scope values(3,101,false)");
        assertEquals(404,denied(()->query(api).read(MANAGER,SubjectType.USER,2)).status());assertEquals(404,denied(()->query(api).read(MANAGER,SubjectType.DEPARTMENT,102)).status());
        assertEquals(3,query(api).read(MANAGER,SubjectType.DEPARTMENT,101).layers().size());
    }
    @Test void runtimeOffNeverUsesInitialLimitsAsCurrentValues(){
        var view=query(null).read(ADMIN,SubjectType.ENTERPRISE,1);var layer=view.layers().getFirst();assertNull(layer.nativeValues());assertNull(layer.maxBudget());
        assertEquals("UNKNOWN",view.evidenceStatus());assertTrue(layer.reasonCodes().contains("NATIVE_MANAGEMENT_UNAVAILABLE"));verifyNoInteractions(api);
    }
    @Test void plannedAndMissingMappingsRemainUnknownWithoutNativeCalls(){
        var planned=subjects.plan(ADMIN,UUID.randomUUID().toString(),Subject.DEPARTMENT,103,new BigDecimal("123"),"fixture subject plan");assertEquals("PLANNED",planned.state());
        var view=query(api).read(ADMIN,SubjectType.DEPARTMENT,103);var leaf=view.layers().getLast();assertNull(leaf.nativeValues());assertTrue(leaf.reasonCodes().contains("NATIVE_MAPPING_UNVERIFIED"));
        verify(api,never()).observeBudget(eq(Subject.DEPARTMENT),eq(planned.nativeId()));
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(104,100,'0,100','unmapped','UNMAPPED')");
        assertTrue(query(api).read(ADMIN,SubjectType.DEPARTMENT,104).layers().getLast().reasonCodes().contains("NATIVE_MAPPING_MISSING"));
    }
    @Test void nativeFailureIsAnExplicitGapAndDoesNotEchoUpstreamSecrets(){
        doThrow(new EnterpriseException("UPSTREAM_SECRET",503,"synthetic-secret-value")).when(api).observeBudget(any(),any());
        var view=query(api).read(ADMIN,SubjectType.ENTERPRISE,1);assertEquals("UNKNOWN",view.evidenceStatus());assertNull(view.layers().getFirst().nativeValues());assertFalse(JSON.write(view).contains("synthetic-secret-value"));
    }
    @Test void wrongNativeBudgetIdentityIsAConflict(){
        readAnswer(call->{var old=observation(call.getArgument(0),call.getArgument(1));return new NativeV1AdminAdapter.BudgetObservation(old.subject(),old.nativeId(),"wrong-budget",old.limit(),old.resetAt(),old.duration(),old.spend(),old.spendPresence(),old.asOf());});
        var view=query(api).read(ADMIN,SubjectType.ENTERPRISE,1);assertEquals("CONFLICT",view.evidenceStatus());assertNull(view.layers().getFirst().nativeValues());
    }
    @Test void nativeZeroIsAKnownLimitAndNeverRenderedAsUnlimited(){
        readAnswer(call->{var old=observation(call.getArgument(0),call.getArgument(1));return new NativeV1AdminAdapter.BudgetObservation(old.subject(),old.nativeId(),old.budgetId(),BigDecimal.ZERO,old.resetAt(),old.duration(),old.spend(),old.spendPresence(),old.asOf());});
        var view=query(api).read(ADMIN,SubjectType.ENTERPRISE,1);
        assertEquals("PARTIAL",view.evidenceStatus());
        assertEquals("LIMIT",view.layers().getFirst().limitMode());
        assertEquals("0",view.layers().getFirst().nativeValues().maxBudget());
    }
    @ParameterizedTest @ValueSource(strings={"-1","1.0000000000000000001","100000000000000000000"})
    void invalidNativeLimitIsNotUnlimitedOrTrusted(String amount){
        readAnswer(call->{var old=observation(call.getArgument(0),call.getArgument(1));return new NativeV1AdminAdapter.BudgetObservation(old.subject(),old.nativeId(),old.budgetId(),new BigDecimal(amount),old.resetAt(),old.duration(),old.spend(),old.spendPresence(),old.asOf());});
        assertEquals("CONFLICT",query(api).read(ADMIN,SubjectType.ENTERPRISE,1).evidenceStatus());
    }
    @Test void pastCycleDoesNotBecomeCurrentSpendAndDoesNotInventCycleStart(){
        readAnswer(call->{var old=observation(call.getArgument(0),call.getArgument(1));return new NativeV1AdminAdapter.BudgetObservation(old.subject(),old.nativeId(),old.budgetId(),old.limit(),Instant.now().minusSeconds(1),old.duration(),old.spend(),old.spendPresence(),old.asOf());});
        var view=query(api).read(ADMIN,SubjectType.ENTERPRISE,1);var layer=view.layers().getFirst();assertTrue(view.stale());assertEquals("UNVERIFIED",layer.cycle().readiness());assertNull(layer.cycle().start());assertNull(layer.nativeValues().spend());assertEquals("CYCLE_UNVERIFIED",layer.nativeValues().spendStatus());
    }
    @Test void movementDuringNativeReadDiscardsTheOldPath(){
        changeOnFirstRead(()->jdbc.update("update sys_user set dept_id=103 where user_id=2"));
        assertEquals("BUDGET_SCOPE_CHANGED",denied(()->query(api).read(ADMIN,SubjectType.USER,2)).code());
    }
    @Test void reparentDuringNativeReadDiscardsTheOldPathEvenWithoutVersionBump(){
        changeOnFirstRead(()->jdbc.update("update sys_dept set parent_id=100 where dept_id=102"));
        assertEquals("BUDGET_SCOPE_CHANGED",denied(()->query(api).read(ADMIN,SubjectType.USER,2)).code());
    }
    @Test void scopeRemovalDuringNativeReadIsNotAStaleAuthorizedResponse(){
        changeOnFirstRead(()->jdbc.update("delete from enterprise_management_scope where user_id=3"));
        assertEquals(404,denied(()->query(api).read(MANAGER,SubjectType.USER,2)).status());
    }
    @Test void sessionRevocationDuringNativeReadIsRechecked(){
        changeOnFirstRead(()->jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=1"));
        assertEquals(401,denied(()->query(api).read(ADMIN,SubjectType.USER,2)).status());
    }
    @Test void teamDriftDoesNotCreateAnotherAmountLayerOrGrantExecution(){
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"fixture team mismatch")).when(api).verifyTeam(any(),any());
        var view=query(api).read(ADMIN,SubjectType.USER,2);assertEquals(5,view.layers().size());assertEquals("UNVERIFIED",view.layers().get(3).bindingStatus());assertTrue(view.layers().get(3).reasonCodes().contains("DIRECT_TEAM_UNVERIFIED"));
    }
    @Test void disabledObjectsRemainReadableWithoutAcquiringExecutionAuthority(){
        jdbc.update("update sys_dept set status='1' where dept_id=102");jdbc.update("update sys_user set status='1',account_status='DISABLED' where user_id=2");
        assertEquals(5,query(api).read(ADMIN,SubjectType.USER,2).layers().size());
    }
    @Test void actualNullLimitIsUnlimitedButDepartmentSpendRemainsUnavailable(){
        var layer=query(api).read(ADMIN,SubjectType.USER,2).layers().get(3);assertEquals("UNLIMITED",layer.limitMode());assertNull(layer.nativeValues().maxBudget());assertNull(layer.nativeValues().spend());assertEquals("SOURCE_UNAVAILABLE",layer.nativeValues().spendStatus());assertEquals("BOUNDARY_MATCHED",layer.cycle().readiness());
    }
    @Test void employeesDesktopAndUnqualifiedWebIdentitiesCannotReadBudgets(){
        for(var actor:List.of(new EnterpriseActor(2,"fixture.employee",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),
            new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP),new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1)))
            assertEquals(403,denied(()->query(api).read(actor,SubjectType.USER,2)).status());verifyNoInteractions(api);
    }
    private NativeBudgetQueryService query(NativeV1AdminAdapter value){var beans=new DefaultListableBeanFactory();if(value!=null)beans.registerSingleton("nativeApi",value);return new NativeBudgetQueryService(store,new EnterpriseScopeService(store),beans.getBeanProvider(NativeV1AdminAdapter.class));}
    private void ready(Subject subject,long id,BigDecimal limit){var planned=subjects.plan(ADMIN,UUID.randomUUID().toString(),subject,id,limit,"fixture subject initialization");assertEquals("VERIFIED",subjects.provision(ADMIN,planned.id()).state());}
    private NativeV1AdminAdapter.BudgetObservation initial(Subject subject,String id){var row=jdbc.queryForMap("select * from enterprise_ai_native_subject where native_id=?",id);return new NativeV1AdminAdapter.BudgetObservation(subject,id,(String)row.get("budget_id"),(BigDecimal)row.get("initial_limit"),EnterpriseStore.instant(row.get("initial_reset_at")),"1mo",null,Presence.SOURCE_UNAVAILABLE,Instant.now());}
    private NativeV1AdminAdapter.BudgetObservation observation(Subject subject,String id){var old=initial(subject,id);return new NativeV1AdminAdapter.BudgetObservation(subject,id,old.budgetId(),subject==Subject.ORGANIZATION?new BigDecimal("700.123456789123456789"):null,old.resetAt(),"1mo",subject==Subject.ORGANIZATION?BigDecimal.ZERO:new BigDecimal("987.65"),Presence.KNOWN,Instant.now());}
    private void readAnswer(org.mockito.stubbing.Answer<NativeV1AdminAdapter.BudgetObservation> answer){doAnswer(answer).when(api).observeBudget(any(),any());}
    private void ordinaryReads(){readAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return observation(call.getArgument(0),call.getArgument(1));});doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return null;}).when(api).verifyTeam(any(),any());}
    private void changeOnFirstRead(Runnable change){var changed=new AtomicBoolean();readAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());var observed=observation(call.getArgument(0),call.getArgument(1));if(changed.compareAndSet(false,true))change.run();return observed;});}
    private String databaseState(){return jdbc.queryForObject("select (select jsonb_agg(to_jsonb(s) order by id)::text from enterprise_ai_native_subject s)||':'||(select jsonb_agg(to_jsonb(w) order by id)::text from enterprise_ai_native_write w)||':'||(select count(*)::text from enterprise_audit)||':'||(select count(*)::text from enterprise_command)",String.class);}
    private static EnterpriseException denied(Runnable work){return assertThrows(EnterpriseException.class,work::run);}
}

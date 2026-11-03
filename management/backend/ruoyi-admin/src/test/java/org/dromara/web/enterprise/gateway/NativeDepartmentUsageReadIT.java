package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import cn.hutool.extra.spring.SpringUtil;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.context.request.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.math.BigDecimal;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.dromara.web.enterprise.gateway.NativeDepartmentUsageContracts.*;

/** Real PG migrations/current grants/mappings. Native observations and Web-session rechecks are explicit fixtures. */
@Tag("integration") @Testcontainers
class NativeDepartmentUsageReadIT {
    private static final JsonMapper MAPPER=JsonMapper.builder().build();
    @BeforeAll static void json(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);}
    private static final String PASSWORD=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withLabel("com.daswork.test-run","e3091102")
        .withEnv("POSTGRES_DB","tag_read").withEnv("POSTGRES_USER","tag_read").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private static final EnterpriseActor ADMIN=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private static final EnterpriseActor MANAGER=new EnterpriseActor(3,"fixture.manager",EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private static final NativeUsageContracts.Range RANGE=new NativeUsageContracts.Range("2026-10-01","2026-10-22");
    private JdbcTemplate jdbc;private EnterpriseStore store;private EnterpriseSessions sessions;
    private NativeDepartmentUsageApiAdapter api;private NativeDiagnosticSubjectPin pin;private Runnable duringRead;private String parentTag;
    @BeforeEach void fixture(){
        jdbc=new JdbcTemplate(new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/tag_read","tag_read",PASSWORD));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_schema_history where version='V048'",Integer.class));
        jdbc.execute("truncate enterprise_ai_native_subject,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,enterprise_management_scope,sys_user_role,sys_user,sys_dept restart identity cascade");
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','company','ROOT'),(101,100,'0,100','parent','PARENT'),(102,101,'0,100,101','leaf','LEAF'),(103,100,'0,100','outside','OUTSIDE')");
        jdbc.update("update enterprise_instance set state='READY',root_dept_id=100,organization_version=1,version=1 where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,dept_id) values(1,'fixture.admin','Admin','ACTIVE',100),(2,'fixture.employee','Employee','ACTIVE',102),(3,'fixture.manager','Manager','ACTIVE',103)");
        for(var role:Map.of(1,"ENTERPRISE_ADMIN",2,"EMPLOYEE",3,"DEPARTMENT_ADMIN").entrySet())jdbc.update("insert into sys_user_role(user_id,role_id) select ?,role_id from sys_role where role_key=?",role.getKey(),role.getValue());
        jdbc.update("insert into enterprise_management_scope(user_id,dept_id,include_children) values(3,101,false)");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(jdbc.getDataSource()),new CommandDigest(MAPPER,"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])));
        mapping(NativeV1Contracts.Subject.ORGANIZATION,1);parentTag=mapping(NativeV1Contracts.Subject.DEPARTMENT,101);mapping(NativeV1Contracts.Subject.DEPARTMENT,102);
        sessions=mock(EnterpriseSessions.class);when(sessions.resolve(any())).thenReturn(ADMIN);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));
        pin=mock(NativeDiagnosticSubjectPin.class);when(pin.configured()).thenReturn(true);
        when(pin.document()).thenReturn(new NativeDiagnosticSubjectPin.Document(1,"DASWORK_LITELLM_DIAGNOSTIC_SUBJECT_V1",103,"dw-diagnostic","dw-diagnostic-user-fixture","dw-diagnostic-team-fixture",new BigDecimal("1")));
        api=mock(NativeDepartmentUsageApiAdapter.class);duringRead=()->{};
        when(api.observe(any(),any())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());duringRead.run();return observation();});
    }
    @AfterEach void clearRequest(){RequestContextHolder.resetRequestAttributes();}
    @Test void enterpriseAdminReadsExactlyOneTrustedAncestorAndNeverWritesBudgetOrHistory(){
        long writes=countWrites();var view=read(ADMIN,101);assertEquals("OBSERVED",view.state());assertEquals("ENTERPRISE_WIDE",view.historicalScope());
        assertEquals("7",view.nativeReference().totals().cacheReadInputTokens());assertEquals("101",view.scope().departmentId());assertEquals("UNVERIFIED",view.currencyEvidence());
        assertEquals("UNCONFIRMED",view.paginationConsistency());assertEquals(writes,countWrites());verify(api).observe(parentTag,RANGE);verifyNoMoreInteractions(api);
        assertFalse(new org.dromara.web.enterprise.integration.AiJson(JsonMapper.builder().build()).write(view).contains("dw-"));
    }
    @Test void scopedManagerCannotReadWholeAncestorHistoryAndDirectGrantDoesNotIncludeDescendants(){
        when(sessions.resolve(any())).thenReturn(MANAGER);var view=read(MANAGER,101);
        assertEquals("UNSUPPORTED",view.state());assertNull(view.nativeReference());assertTrue(view.reasonCodes().contains("HISTORICAL_SCOPE_SOURCE_UNAVAILABLE"));
        assertEquals(404,assertThrows(EnterpriseException.class,()->read(MANAGER,102)).status());
        assertEquals(404,assertThrows(EnterpriseException.class,()->read(MANAGER,103)).status());verifyNoInteractions(api);
        jdbc.update("update enterprise_management_scope set include_children=true where user_id=3");assertEquals("UNSUPPORTED",read(MANAGER,102).state());verifyNoInteractions(api);
    }
    @Test void missingMappingAndUnprovedDiagnosticIsolationStayUnknownWithoutNativeReads(){
        assertEquals("UNKNOWN",read(ADMIN,103).state());when(pin.configured()).thenReturn(false);
        assertEquals("UNKNOWN",read(ADMIN,101).state());verifyNoInteractions(api);
    }
    @Test void grantRevokedWithoutOrganizationVersionChangeCannotReturnEvenUnsupportedHistory(){
        when(sessions.resolve(any())).thenAnswer(call->{jdbc.update("delete from enterprise_management_scope where user_id=3");return MANAGER;});
        assertEquals(404,assertThrows(EnterpriseException.class,()->read(MANAGER,101)).status());verifyNoInteractions(api);
    }
    @Test void organizationAndDepartmentChangesDuringNativeReadDiscardObservation(){
        duringRead=()->jdbc.update("update enterprise_instance set organization_version=organization_version+1 where id=1");
        assertEquals("USAGE_SCOPE_CHANGED",assertThrows(EnterpriseException.class,()->read(ADMIN,101)).code());
        duringRead=()->jdbc.update("update sys_dept set version=version+1 where dept_id=101");
        assertEquals("USAGE_SCOPE_CHANGED",assertThrows(EnterpriseException.class,()->read(ADMIN,101)).code());
    }
    @Test void logoutAuthChangeAndDepartmentDeletionDuringReadCannotReturnOldValues(){
        duringRead=()->when(sessions.resolve(any())).thenThrow(new EnterpriseException("UNAUTHORIZED",401,"fixture logout"));
        assertEquals(401,assertThrows(EnterpriseException.class,()->read(ADMIN,101)).status());doReturn(ADMIN).when(sessions).resolve(any());
        duringRead=()->jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=1");
        assertEquals(401,assertThrows(EnterpriseException.class,()->read(ADMIN,101)).status());jdbc.update("update sys_user set auth_version=1 where user_id=1");
        duringRead=()->jdbc.update("update sys_dept set del_flag='2' where dept_id=101");
        assertEquals(404,assertThrows(EnterpriseException.class,()->read(ADMIN,101)).status());
    }
    @Test void disabledDepartmentHistoryIsReadableButNativeFailureNeverReturnsPartialOrZero(){
        jdbc.update("update sys_dept set status='1' where dept_id=101");assertEquals("OBSERVED",read(ADMIN,101).state());
        when(api.observe(any(),any())).thenThrow(new EnterpriseException("NATIVE_USAGE_PAGINATION_CHANGED",503,"fixture"));
        var view=read(ADMIN,101);assertEquals("UNKNOWN",view.state());assertNull(view.nativeReference());assertTrue(view.reasonCodes().contains("NATIVE_USAGE_PAGINATION_CHANGED"));
    }
    private View read(EnterpriseActor actor,long id){
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("api",api);beans.registerSingleton("pin",pin);
        return new NativeDepartmentUsageReadService(store,new EnterpriseScopeService(store),sessions,beans.getBeanProvider(NativeDepartmentUsageApiAdapter.class),beans.getBeanProvider(NativeDiagnosticSubjectPin.class)).read(actor,id,RANGE);
    }
    private String mapping(NativeV1Contracts.Subject type,long id){
        var adminApi=mock(NativeV1AdminAdapter.class);var subjects=new NativeSubjectService(store,new AiJson(MAPPER),adminApi);
        when(adminApi.observeBudget(any(),any())).thenAnswer(call->{String nativeId=call.getArgument(1);var row=jdbc.queryForMap("select * from enterprise_ai_native_subject where native_id=?",nativeId);
            return new NativeV1AdminAdapter.BudgetObservation(type,row.get("native_id").toString(),(String)row.get("budget_id"),(BigDecimal)row.get("initial_limit"),EnterpriseStore.instant(row.get("initial_reset_at")),"1mo",null,NativeV1Contracts.Presence.SOURCE_UNAVAILABLE,Instant.now());});
        var planned=subjects.plan(ADMIN,UUID.randomUUID().toString(),type,id,type==NativeV1Contracts.Subject.ORGANIZATION?new BigDecimal("100"):null,"fixture mapping initialization");
        var verified=subjects.provision(ADMIN,planned.id());assertEquals("VERIFIED",verified.state());return verified.nativeId();
    }
    private long countWrites(){return jdbc.queryForObject("select (select count(*) from enterprise_command)+(select count(*) from enterprise_audit)+(select count(*) from enterprise_ai_native_subject)",Long.class);}
    private static Observation observation(){var counters=new Counters("3","2","1","100","20","120","7","2","0.125");return new Observation(counters,List.of(new Day("2026-10-22",counters)),2,Instant.now().toString());}
}

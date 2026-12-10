package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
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
import java.time.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.dromara.web.enterprise.gateway.NativeUsageContracts.*;

/** Real PG/current authority and native mapping; native read and Web-session edges are explicit fixtures. */
@Tag("integration") @Testcontainers
class NativeUsageReadIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withLabel("com.daswork.test-run",System.getProperty("daswork.test.run-id","e4101102"))
        .withEnv("POSTGRES_DB","usage_read").withEnv("POSTGRES_USER","usage_read").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private static final JsonMapper MAPPER=JsonMapper.builder().build();private static final AiJson JSON=new AiJson(MAPPER);
    private static final EnterpriseActor ADMIN=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private JdbcTemplate jdbc;private EnterpriseStore store;private EnterpriseSessions sessions;private NativeUsageApiAdapter api;
    private NativeDiagnosticSubjectPin pin;private NativeSubjectService.Mapping organization;
    private NativeUsageExportService exports;private MutableClock exportClock;
    @BeforeAll static void applicationJson(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void fixture(){
        jdbc=new JdbcTemplate(new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/usage_read","usage_read",PASSWORD));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_schema_history where version='V048'",Integer.class));
        jdbc.execute("truncate enterprise_ai_native_subject,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,enterprise_management_scope,sys_user_role,sys_user,sys_dept restart identity cascade");
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','company','ROOT')");
        jdbc.update("update enterprise_instance set state='READY',root_dept_id=100,organization_version=1,version=1 where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,dept_id) values(1,'fixture.admin','Admin','ACTIVE',100)");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(jdbc.getDataSource()),new CommandDigest(MAPPER,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        var subjectApi=mock(NativeV1AdminAdapter.class);var subjects=new NativeSubjectService(store,JSON,subjectApi);
        doAnswer(call->{String nativeId=call.getArgument(1);var row=jdbc.queryForMap("select * from enterprise_ai_native_subject where native_id=?",nativeId);
            return new NativeV1AdminAdapter.BudgetObservation(Subject.ORGANIZATION,nativeId,(String)row.get("budget_id"),(BigDecimal)row.get("initial_limit"),EnterpriseStore.instant(row.get("initial_reset_at")),"1mo",null,Presence.SOURCE_UNAVAILABLE,Instant.now());}).when(subjectApi).observeBudget(any(),any());
        var planned=subjects.plan(ADMIN,UUID.randomUUID().toString(),Subject.ORGANIZATION,1,new BigDecimal("100"),"fixture organization initialization");
        organization=subjects.provision(ADMIN,planned.id());assertEquals("VERIFIED",organization.state());
        sessions=mock(EnterpriseSessions.class);when(sessions.aiOriginReference()).thenReturn("fixture-origin");when(sessions.requireAiAdmin()).thenReturn(ADMIN);
        when(sessions.requireAiOrigin(1,1,"fixture-origin")).thenReturn(ADMIN);when(sessions.requireManagement()).thenReturn(ADMIN);when(sessions.resolve(any())).thenReturn(ADMIN);
        org.springframework.web.context.request.RequestContextHolder.setRequestAttributes(new org.springframework.web.context.request.ServletRequestAttributes(new org.springframework.mock.web.MockHttpServletRequest()));
        pin=mock(NativeDiagnosticSubjectPin.class);when(pin.configured()).thenReturn(true);
        when(pin.document()).thenReturn(new NativeDiagnosticSubjectPin.Document(1,"DASWORK_LITELLM_DIAGNOSTIC_SUBJECT_V1",100,"dw-diagnostic","dw-diagnostic-user-fixture","dw-diagnostic-team-fixture",new BigDecimal("1.00")));
        api=mock(NativeUsageApiAdapter.class);ordinaryRead(()->{});
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("pin",pin);exportClock=new MutableClock();
        exports=new NativeUsageExportService(store,sessions,JSON,beans.getBeanProvider(NativeDiagnosticSubjectPin.class),exportClock);
    }
    @AfterEach void clearRequest(){org.springframework.web.context.request.RequestContextHolder.resetRequestAttributes();}
    @Test void scopedReadPreservesRawFactsWithoutQualifiedZerosOrWrites(){
        String before=database();var v=read();assertEquals(before,database());assertEquals("PARTIAL",v.evidenceStatus());
        assertEquals("SEPARATE_ORGANIZATION_FILTERED",v.coverage().diagnosticIsolation());
        assertFalse(v.reasonCodes().contains("DIAGNOSTIC_ISOLATION_UNVERIFIED"));
        assertEquals("3",v.nativeReference().totals().nativeCalls());assertEquals("UNVERIFIED",v.nativeReference().dayBoundary());
        assertEquals("7",v.nativeReference().cacheTokens().readInputTokens());assertEquals("fixture-model",v.nativeReference().groupings().getFirst().groups().getFirst().value());
        assertNull(v.nativeCnyCost());assertNull(v.watermark());assertEquals("UNAVAILABLE",v.shanghaiTrendState());assertEquals("NOT_INTEGRATED",v.logicalUsageState());
        verify(api).observe(organization.nativeId(),"dw-diagnostic",range());assertFalse(JSON.write(v).contains(organization.nativeId()));
    }
    @Test void unconfiguredDiagnosticPinKeepsScopedReferenceAndMarksIsolationUnverified(){
        when(pin.configured()).thenReturn(false);
        var v=read();
        assertEquals("PARTIAL",v.evidenceStatus());
        assertEquals("OBSERVED",v.nativeReference().state());
        assertEquals("3",v.nativeReference().totals().nativeCalls());
        assertEquals("UNVERIFIED",v.coverage().diagnosticIsolation());
        assertTrue(v.reasonCodes().contains("DIAGNOSTIC_ISOLATION_UNVERIFIED"));
        assertNull(v.nativeCnyCost());
        verify(api).observe(organization.nativeId(),null,range());
    }
    @Test void diagnosticOrganizationConflictNeverQueriesItAsBusiness(){
        when(pin.document()).thenReturn(new NativeDiagnosticSubjectPin.Document(1,"DASWORK_LITELLM_DIAGNOSTIC_SUBJECT_V1",100,organization.nativeId(),"u","t",BigDecimal.ONE));
        var v=read();assertEquals("UNKNOWN",v.evidenceStatus());assertNull(v.nativeReference().totals());
        assertTrue(v.reasonCodes().contains("DIAGNOSTIC_ORGANIZATION_CONFLICT"));verifyNoInteractions(api);
    }
    @Test void nativeFailureDoesNotDiscloseErrorOrReturnPreviousCounters(){
        read();doThrow(new RuntimeException("synthetic-native-secret")).when(api).observe(any(),any(),any());
        var v=read();assertNull(v.nativeReference().totals());assertTrue(v.nativeReference().days().isEmpty());assertFalse(JSON.write(v).contains("synthetic-native-secret"));
    }
    @Test void organizationChangeDuringNativeIoDiscardsWholeObservation(){
        ordinaryRead(()->jdbc.update("update enterprise_instance set organization_version=2 where id=1"));
        assertEquals("USAGE_SCOPE_CHANGED",assertThrows(EnterpriseException.class,this::read).code());
    }
    @Test void accountRevocationDuringNativeIoIsRechecked(){
        ordinaryRead(()->jdbc.update("update sys_user set auth_version=2 where user_id=1"));
        assertEquals(401,assertThrows(EnterpriseException.class,this::read).status());
    }
    @Test void webOriginLossDiscardsWholeObservation(){
        ordinaryRead(()->when(sessions.requireAiOrigin(1,1,"fixture-origin")).thenThrow(new EnterpriseException("FORBIDDEN",403,"fixture")));
        assertEquals(403,assertThrows(EnterpriseException.class,this::read).status());
    }
    @Test void departmentEmployeeAndDesktopCannotObtainGlobalHistoricalUsage(){
        for(var actor:List.of(new EnterpriseActor(3,"manager",EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),
            new EnterpriseActor(2,"employee",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),
            new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP)))
            assertEquals(403,assertThrows(EnterpriseException.class,()->service().read(actor,range())).status());verifyNoInteractions(api);
    }
    @Test void overviewNoLongerSignsOrPersistsExportsAndOldFilesRemainReadable(){
        var snapshot=read();assertEquals("UNAVAILABLE",snapshot.exportSnapshot().state());
        assertEquals("NATIVE_EXPORT_V2_REQUIRED",snapshot.exportSnapshot().reasonCode());assertNull(snapshot.exportSnapshot().stamp());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_usage_export",Integer.class));
        var csv=legacyFile();assertArrayEquals("legacy fixture\r\n".getBytes(StandardCharsets.UTF_8),exports.download(ADMIN,csv.id()).bytes());
        verify(api).observe(any(),any(),any());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_usage_export set row_count=3 where id=?::uuid",csv.id()));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_usage_export where id=?::uuid",csv.id()));
    }
    @Test void exportAccessRechecksOriginOrganizationPinAndAccount(){
        var file=legacyFile();
        when(pin.configured()).thenReturn(false);
        assertEquals("USAGE_SCOPE_CHANGED",assertThrows(EnterpriseException.class,()->exports.download(ADMIN,file.id())).code());
        when(pin.configured()).thenReturn(true);jdbc.update("update enterprise_instance set organization_version=2 where id=1");
        assertEquals(409,assertThrows(EnterpriseException.class,()->exports.get(ADMIN,file.id())).status());
        jdbc.update("update enterprise_instance set organization_version=1 where id=1");
        when(sessions.aiOriginReference()).thenReturn("new-origin");when(sessions.requireAiOrigin(1,1,"new-origin")).thenReturn(ADMIN);
        assertEquals(404,assertThrows(EnterpriseException.class,()->exports.get(ADMIN,file.id())).status());
        when(sessions.aiOriginReference()).thenReturn("fixture-origin");jdbc.update("update sys_user set auth_version=2 where user_id=1");
        assertEquals(401,assertThrows(EnterpriseException.class,()->exports.download(ADMIN,file.id())).status());
    }
    @Test void expiryCannotBeExtendedByCreatingAgainAndPurgingIsBoundedToExpiredFiles(){
        var file=legacyFile();
        exportClock.at=Instant.parse(file.expiresAt());
        assertEquals(410,assertThrows(EnterpriseException.class,()->exports.get(ADMIN,file.id())).status());
        jdbc.update("""
            insert into enterprise_ai_usage_export(id,actor_id,actor_auth_version,origin_session_ref,organization_version,scope_digest,
                source_as_of,created_at,expires_at,row_count,csv_sha256,csv_content)
            values(?::uuid,1,1,'fixture-origin',1,repeat('a',64),now()-interval '3 hours',now()-interval '2 hours',now()-interval '1 hour',1,repeat('b',64),decode('01','hex'))
            """,UUID.randomUUID().toString());
        exports.purgeExpired();assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_usage_export",Integer.class));
    }
    @Test void nativeCsvIsReadonlyAndRechecksAuthorityAfterIo(){
        var nativeCsv=mock(NativeUsageCsvApiAdapter.class);var beans=new DefaultListableBeanFactory();beans.registerSingleton("csv",nativeCsv);
        var service=new NativeUsageCsvExportService(store,sessions,beans.getBeanProvider(NativeUsageCsvApiAdapter.class));
        var request=new NativeUsageCsvApiAdapter.Request(NativeUsageCsvApiAdapter.VERSION,"2026-10-01","2026-10-22","daily");
        byte[] bytes="native fixture".getBytes(StandardCharsets.UTF_8);
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return new NativeUsageCsvApiAdapter.File(request.filename(),bytes,0);})
            .when(nativeCsv).read(organization.nativeId(),request);
        String before=database();assertSame(bytes,service.read(ADMIN,request).bytes());assertEquals(before,database());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_usage_export",Integer.class));
        doAnswer(call->{jdbc.update("update enterprise_instance set organization_version=2 where id=1");return new NativeUsageCsvApiAdapter.File(request.filename(),bytes,0);})
            .when(nativeCsv).read(any(),any());
        assertEquals("USAGE_SCOPE_CHANGED",assertThrows(EnterpriseException.class,()->service.read(ADMIN,request)).code());
        jdbc.update("update enterprise_instance set organization_version=1 where id=1");
        doAnswer(call->{when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("SESSION_EXPIRED",401,"fixture"));return new NativeUsageCsvApiAdapter.File(request.filename(),bytes,0);})
            .when(nativeCsv).read(any(),any());
        assertEquals(401,assertThrows(EnterpriseException.class,()->service.read(ADMIN,request)).status());
    }
    @Test void nativeCsvRejectsForeignScopeUnverifiedMappingAndNonAdminBeforeIo(){
        var nativeCsv=mock(NativeUsageCsvApiAdapter.class);var beans=new DefaultListableBeanFactory();beans.registerSingleton("csv",nativeCsv);
        var service=new NativeUsageCsvExportService(store,sessions,beans.getBeanProvider(NativeUsageCsvApiAdapter.class));
        var request=new NativeUsageCsvApiAdapter.Request(NativeUsageCsvApiAdapter.VERSION,"2026-10-01","2026-10-22","daily");
        var manager=new EnterpriseActor(2,"manager",EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        assertEquals(403,assertThrows(EnterpriseException.class,()->service.read(manager,request)).status());
        jdbc.execute("truncate enterprise_ai_native_subject cascade");
        assertEquals("NATIVE_ORGANIZATION_UNVERIFIED",assertThrows(EnterpriseException.class,()->service.read(ADMIN,request)).code());verifyNoInteractions(nativeCsv);
    }
    @Test void independentLogsAreReadonlyWithoutTaskOrKeyAndRecheckWebAuthorityAfterIo(){
        var adapter=mock(NativeLogApiAdapter.class);var beans=new DefaultListableBeanFactory();beans.registerSingleton("logs",adapter);
        var service=new NativeLogReadService(store,sessions,new EnterpriseScopeService(store),beans.getBeanProvider(NativeLogApiAdapter.class));
        var query=new NativeLogContracts.Query("2026-10-21","2026-10-22",null,null,null,null,null,1,20);
        var view=new NativeLogContracts.View(NativeLogContracts.VERSION,query,List.of(),0,0,"LITELLM_SPEND_LOGS_V2","Asia/Shanghai","UNCONFIRMED","UNVERIFIED",Instant.now().toString(),List.of(),NativeLogDeploymentSummary.build(List.of()),null);
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            assertEquals(new NativeLogApiAdapter.Scope(organization.nativeId(),null,null,Set.of(),null),call.getArgument(0));return view;}).when(adapter).read(any(),eq(query));
        String before=database();assertSame(view,service.read(ADMIN,query));assertEquals(before,database());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold",Integer.class));
        doAnswer(call->{jdbc.update("update enterprise_instance set organization_version=2 where id=1");return view;}).when(adapter).read(any(),eq(query));
        assertEquals("NATIVE_LOG_SCOPE_CHANGED",assertThrows(EnterpriseException.class,()->service.read(ADMIN,query)).code());
        jdbc.update("update enterprise_instance set organization_version=1 where id=1");
        doAnswer(call->{when(sessions.resolve(any())).thenThrow(new EnterpriseException("SESSION_EXPIRED",401,"fixture"));return view;}).when(adapter).read(any(),eq(query));
        assertEquals(401,assertThrows(EnterpriseException.class,()->service.read(ADMIN,query)).status());
    }
    @Test void independentLogsRejectOtherRolesMissingMappingsAndModelBeforeIo(){
        var adapter=mock(NativeLogApiAdapter.class);var beans=new DefaultListableBeanFactory();beans.registerSingleton("logs",adapter);
        var service=new NativeLogReadService(store,sessions,new EnterpriseScopeService(store),beans.getBeanProvider(NativeLogApiAdapter.class));
        var query=new NativeLogContracts.Query("2026-10-21","2026-10-22",null,null,null,null,null,1,20);
        for(String role:List.of(EnterpriseActor.EMPLOYEE))
            assertEquals(403,assertThrows(EnterpriseException.class,()->service.read(new EnterpriseActor(1,"fixture",role,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),query)).status());
        assertEquals(403,assertThrows(EnterpriseException.class,()->service.read(new EnterpriseActor(1,"fixture",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP),query)).status());
        for(var q:List.of(new NativeLogContracts.Query("2026-10-21","2026-10-22","999",null,null,null,null,1,20),
            new NativeLogContracts.Query("2026-10-21","2026-10-22",null,"999",null,null,null,1,20)))
            assertEquals("NATIVE_LOG_MAPPING_UNVERIFIED",assertThrows(EnterpriseException.class,()->service.read(ADMIN,q)).code());
        assertEquals(404,assertThrows(EnterpriseException.class,()->service.read(ADMIN,new NativeLogContracts.Query("2026-10-21","2026-10-22",null,null,"999",null,null,1,20))).status());
        jdbc.execute("truncate enterprise_ai_native_subject cascade");
        assertEquals(409,assertThrows(EnterpriseException.class,()->service.read(ADMIN,query)).status());verifyNoInteractions(adapter);
    }
    @Test void managerHistoryUsesIndependentCurrentGrantsAndStableTeamsWithoutCurrentEmployeeMembership(){
        var manager=historyManager();var parent=historyMapping(Subject.DEPARTMENT,101);historyMapping(Subject.DEPARTMENT,102);
        var employee=historyMapping(Subject.USER,2);
        jdbc.update("update sys_user set dept_id=103 where user_id=2");
        var adapter=mock(NativeLogApiAdapter.class);var beans=new DefaultListableBeanFactory();beans.registerSingleton("logs",adapter);
        var service=new NativeLogReadService(store,sessions,new EnterpriseScopeService(store),beans.getBeanProvider(NativeLogApiAdapter.class));
        var query=new NativeLogContracts.Query("2026-10-21","2026-10-22","2",null,null,null,null,1,20);
        var view=logView(query);
        when(adapter.read(any(),eq(query))).thenAnswer(call->{
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            assertEquals(new NativeLogApiAdapter.Scope(organization.nativeId(),employee.nativeId(),null,Set.of(),Map.of(parent.teamId(),parent.nativeId())),call.getArgument(0));return view;
        });
        String before=database();assertSame(view,service.read(manager,query));assertEquals(before,database());
        verify(sessions,never()).aiOriginReference();
    }
    @Test void historyGrantExpansionRevocationAndSessionLossDuringIoDiscardTheResult(){
        var manager=historyManager();historyMapping(Subject.DEPARTMENT,101);historyMapping(Subject.DEPARTMENT,102);
        var adapter=mock(NativeLogApiAdapter.class);var beans=new DefaultListableBeanFactory();beans.registerSingleton("logs",adapter);
        var service=new NativeLogReadService(store,sessions,new EnterpriseScopeService(store),beans.getBeanProvider(NativeLogApiAdapter.class));
        var query=new NativeLogContracts.Query("2026-10-21","2026-10-22",null,null,null,null,null,1,20);var view=logView(query);
        when(adapter.read(any(),eq(query))).thenAnswer(call->{jdbc.update("update enterprise_management_scope set include_children=true where user_id=3");return view;});
        assertEquals("NATIVE_LOG_SCOPE_CHANGED",assertThrows(EnterpriseException.class,()->service.read(manager,query)).code());
        when(adapter.read(any(),eq(query))).thenAnswer(call->{jdbc.update("delete from enterprise_management_scope where user_id=3");return view;});
        assertEquals(404,assertThrows(EnterpriseException.class,()->service.read(manager,query)).status());
        jdbc.update("insert into enterprise_management_scope(user_id,dept_id,include_children) values(3,101,false)");
        when(adapter.read(any(),eq(query))).thenAnswer(call->{when(sessions.resolve(any())).thenThrow(new EnterpriseException("AUTH_REVOKED",401,"fixture logout"));return view;});
        assertEquals(401,assertThrows(EnterpriseException.class,()->service.read(manager,query)).status());
    }
    @Test void missingHistoricalMappingsAndOutsideDepartmentNeverQueryNativeHistory(){
        var manager=historyManager();historyMapping(Subject.DEPARTMENT,101);
        var adapter=mock(NativeLogApiAdapter.class);var beans=new DefaultListableBeanFactory();beans.registerSingleton("logs",adapter);
        var service=new NativeLogReadService(store,sessions,new EnterpriseScopeService(store),beans.getBeanProvider(NativeLogApiAdapter.class));
        var outside=new NativeLogContracts.Query("2026-10-21","2026-10-22",null,"103",null,null,null,1,20);
        assertEquals(404,assertThrows(EnterpriseException.class,()->service.read(manager,outside)).status());
        jdbc.update("update enterprise_management_scope set include_children=true where user_id=3");
        var query=new NativeLogContracts.Query("2026-10-21","2026-10-22",null,null,null,null,null,1,20);
        assertEquals("NATIVE_LOG_MAPPING_UNVERIFIED",assertThrows(EnterpriseException.class,()->service.read(manager,query)).code());
        verifyNoInteractions(adapter);
    }
    private EnterpriseActor historyManager(){
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(101,100,'0,100','parent','PARENT'),(102,101,'0,100,101','child','CHILD'),(103,100,'0,100','outside','OUTSIDE')");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,dept_id) values(2,'history.employee','Employee','ACTIVE',102),(3,'history.manager','Manager','ACTIVE',103)");
        for(var role:Map.of(2,"EMPLOYEE",3,"DEPARTMENT_ADMIN").entrySet())jdbc.update("insert into sys_user_role(user_id,role_id) select ?,role_id from sys_role where role_key=?",role.getKey(),role.getValue());
        jdbc.update("insert into enterprise_management_scope(user_id,dept_id,include_children) values(3,101,false)");
        var actor=new EnterpriseActor(3,"history.manager",EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        when(sessions.requireManagement()).thenReturn(actor);when(sessions.resolve(any())).thenReturn(actor);return actor;
    }
    private NativeSubjectService.Mapping historyMapping(Subject type,long id){
        var adminApi=mock(NativeV1AdminAdapter.class);var subjects=new NativeSubjectService(store,JSON,adminApi);
        when(adminApi.observeBudget(any(),any())).thenAnswer(call->{String nativeId=call.getArgument(1);var row=jdbc.queryForMap("select * from enterprise_ai_native_subject where native_id=?",nativeId);
            return new NativeV1AdminAdapter.BudgetObservation(type,nativeId,(String)row.get("budget_id"),(BigDecimal)row.get("initial_limit"),EnterpriseStore.instant(row.get("initial_reset_at")),"1mo",null,Presence.SOURCE_UNAVAILABLE,Instant.now());});
        return subjects.provision(ADMIN,subjects.plan(ADMIN,UUID.randomUUID().toString(),type,id,null,"fixture historical mapping").id());
    }
    private static NativeLogContracts.View logView(NativeLogContracts.Query query){return new NativeLogContracts.View(NativeLogContracts.VERSION,query,List.of(),0,0,
        "LITELLM_SPEND_LOGS_V2","Asia/Shanghai","UNCONFIRMED","UNVERIFIED",Instant.now().toString(),List.of(),NativeLogDeploymentSummary.build(List.of()),null);}
    /** Seed a pre-migration file, not a new production export or a signing fixture. Original authority digest remains unchanged. */
    private NativeUsageExportService.ExportView legacyFile(){
        var authority=Map.of("actorId","1","authVersion","1","origin","fixture-origin","organizationVersion","1",
            "nativeMapping",JSON.write(organization),"diagnosticPin",JSON.write(pin.document()));
        byte[] bytes="legacy fixture\r\n".getBytes(StandardCharsets.UTF_8);String id=UUID.randomUUID().toString();
        jdbc.update("""
            insert into enterprise_ai_usage_export(id,actor_id,actor_auth_version,origin_session_ref,organization_version,scope_digest,
                source_as_of,expires_at,row_count,csv_sha256,csv_content)
            values(?::uuid,1,1,'fixture-origin',1,?,now(),now()+interval '1 hour',1,?,?)
            """,id,org.dromara.web.enterprise.integration.AiContentHash.sha256(JSON.write(new TreeMap<>(authority)).getBytes(StandardCharsets.UTF_8)),
            org.dromara.web.enterprise.integration.AiContentHash.sha256(bytes),bytes);
        return exports.get(ADMIN,id);
    }
    private void ordinaryRead(Runnable change){doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());change.run();
        var c=new Counters("3","2","1","10","2","12","0.125");var timing=new Timing("OBSERVED",Timing.SAMPLE_SCOPE,"1235","2","617.5",null);
        var cache=new CacheTokens("OBSERVED","7","2",null);
        return new Reference("OBSERVED","UNVERIFIED","UNVERIFIED","UNVERIFIED","ALL_NATIVE_RECORDED_KINDS",c,List.of(new Day("2026-10-22",c,timing,cache)),timing,Instant.now().toString(),cache,
            List.of(new Grouping("MODEL","OBSERVED",List.of(new Group("fixture-model",c,cache,List.of(new Day("2026-10-22",c,timing,cache)))),null),Grouping.unknown("MODEL_GROUP"),Grouping.unknown("PROVIDER")));}).when(api).observe(any(),any(),any());}
    private NativeUsageReadService service(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("usage",api);beans.registerSingleton("pin",pin);
        return new NativeUsageReadService(store,sessions,beans.getBeanProvider(NativeUsageApiAdapter.class),beans.getBeanProvider(NativeDiagnosticSubjectPin.class));}
    private View read(){return service().read(ADMIN,range());}
    private static Range range(){return new Range("2026-10-01","2026-10-22");}
    private String database(){return jdbc.queryForObject("select (select jsonb_agg(to_jsonb(s))::text from enterprise_ai_native_subject s)||':'||(select count(*)::text from enterprise_command)||':'||(select count(*)::text from enterprise_audit)||':'||(select count(*)::text from enterprise_ai_native_credential)",String.class);}
    private static final class MutableClock extends Clock {
        Instant at=Instant.now();public ZoneId getZone(){return ZoneOffset.UTC;}public Clock withZone(ZoneId zone){return this;}public Instant instant(){return at;}
    }
}

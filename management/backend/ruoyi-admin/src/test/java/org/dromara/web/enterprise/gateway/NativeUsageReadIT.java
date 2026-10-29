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
        assertEquals(19,jdbc.queryForObject("select count(*) from enterprise_schema_history",Integer.class));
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
        when(sessions.requireAiOrigin(1,1,"fixture-origin")).thenReturn(ADMIN);
        pin=mock(NativeDiagnosticSubjectPin.class);when(pin.configured()).thenReturn(true);
        when(pin.document()).thenReturn(new NativeDiagnosticSubjectPin.Document(1,"DASWORK_LITELLM_DIAGNOSTIC_SUBJECT_V1",100,"dw-diagnostic","dw-diagnostic-user-fixture","dw-diagnostic-team-fixture",new BigDecimal("1.00")));
        api=mock(NativeUsageApiAdapter.class);ordinaryRead(()->{});
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("pin",pin);exportClock=new MutableClock();
        exports=new NativeUsageExportService(store,sessions,JSON,new CommandDigest(MAPPER,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])),beans.getBeanProvider(NativeDiagnosticSubjectPin.class),exportClock);
    }
    @Test void scopedReadPreservesRawFactsWithoutQualifiedZerosOrWrites(){
        String before=database();var v=read();assertEquals(before,database());assertEquals("PARTIAL",v.evidenceStatus());
        assertEquals("3",v.nativeReference().totals().nativeCalls());assertEquals("UNVERIFIED",v.nativeReference().dayBoundary());
        assertNull(v.nativeCnyCost());assertNull(v.watermark());assertEquals("UNAVAILABLE",v.shanghaiTrendState());assertEquals("NOT_INTEGRATED",v.logicalUsageState());
        verify(api).observe(organization.nativeId(),"dw-diagnostic",range());assertFalse(JSON.write(v).contains(organization.nativeId()));
    }
    @Test void unavailableIsolationOrManagementClearsAllNativeValues(){
        when(pin.configured()).thenReturn(false);var v=read();assertEquals("UNKNOWN",v.evidenceStatus());assertNull(v.nativeReference().totals());verifyNoInteractions(api);
        assertTrue(v.reasonCodes().contains("DIAGNOSTIC_ISOLATION_UNVERIFIED"));
    }
    @Test void diagnosticOrganizationConflictNeverQueriesItAsBusiness(){
        when(pin.document()).thenReturn(new NativeDiagnosticSubjectPin.Document(1,"DASWORK_LITELLM_DIAGNOSTIC_SUBJECT_V1",100,organization.nativeId(),"u","t",BigDecimal.ONE));
        assertTrue(read().reasonCodes().contains("DIAGNOSTIC_ORGANIZATION_CONFLICT"));verifyNoInteractions(api);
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
    @Test void signedSnapshotExportsExactOldResponseOnceWithoutNativeReread(){
        var snapshot=read();assertEquals("AVAILABLE",snapshot.exportSnapshot().state());
        var csv=exports.create(ADMIN,new NativeUsageExportService.Create(VERSION,snapshot));
        assertEquals(csv,exports.create(ADMIN,new NativeUsageExportService.Create(VERSION,snapshot)));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_usage_export",Integer.class));
        assertEquals(2,csv.rowCount());assertEquals(snapshot.snapshotId(),csv.snapshotId());
        var second=read();assertNotEquals(snapshot.snapshotId(),second.snapshotId());
        var file=exports.download(ADMIN,csv.id());String text=new String(file.bytes(),StandardCharsets.UTF_8);
        assertEquals("617.5",snapshot.nativeReference().timing().meanResponseTimeMs());
        assertTrue(text.contains("\"617.5\""));assertTrue(text.contains("\"SUCCESSFUL_NON_INTERNAL_RECORDED_CALLS\""));
        assertTrue(text.contains("\"0.125\""));assertTrue(text.contains("\"UNVERIFIED\""));assertTrue(text.contains("\"UNAVAILABLE\""));
        assertTrue(text.contains("\"NOT_INTEGRATED\""));assertTrue(text.contains(snapshot.snapshotId()));assertFalse(text.contains(second.snapshotId()));
        assertFalse(text.contains(organization.nativeId()));assertEquals(3,text.lines().count());
        verify(api,times(2)).observe(any(),any(),any());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_usage_export set row_count=3 where id=?::uuid",csv.id()));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_usage_export where id=?::uuid",csv.id()));
    }
    @Test void modifiedOrForeignSnapshotNeverCreatesExport(){
        var snapshot=read();var raw=new LinkedHashMap<>(JSON.map(snapshot));raw.put("nativeCnyCost","123.00");
        var tampered=JSON.read(JSON.write(raw),View.class);
        assertEquals("USAGE_SNAPSHOT_INVALID",assertThrows(EnterpriseException.class,()->exports.create(ADMIN,new NativeUsageExportService.Create(VERSION,tampered))).code());
        when(sessions.aiOriginReference()).thenReturn("another-origin");when(sessions.requireAiOrigin(1,1,"another-origin")).thenReturn(ADMIN);
        assertEquals(409,assertThrows(EnterpriseException.class,()->exports.create(ADMIN,new NativeUsageExportService.Create(VERSION,snapshot))).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_usage_export",Integer.class));
    }
    @Test void exportAccessRechecksOriginOrganizationPinAndAccount(){
        var snapshot=read();var file=exports.create(ADMIN,new NativeUsageExportService.Create(VERSION,snapshot));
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
        var snapshot=read();var file=exports.create(ADMIN,new NativeUsageExportService.Create(VERSION,snapshot));
        exportClock.at=Instant.parse(snapshot.exportSnapshot().expiresAt());
        assertEquals(410,assertThrows(EnterpriseException.class,()->exports.get(ADMIN,file.id())).status());
        assertEquals(410,assertThrows(EnterpriseException.class,()->exports.create(ADMIN,new NativeUsageExportService.Create(VERSION,snapshot))).status());
        jdbc.update("""
            insert into enterprise_ai_usage_export(id,actor_id,actor_auth_version,origin_session_ref,organization_version,scope_digest,
                source_as_of,created_at,expires_at,row_count,csv_sha256,csv_content)
            values(?::uuid,1,1,'fixture-origin',1,repeat('a',64),now()-interval '3 hours',now()-interval '2 hours',now()-interval '1 hour',1,repeat('b',64),decode('01','hex'))
            """,UUID.randomUUID().toString());
        exports.purgeExpired();assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_usage_export",Integer.class));
    }
    @Test void oldStatisticsCannotAcquireFreshExportLifetimeAndUnknownsRemainBlank(){
        var old=service().read(ADMIN,new Range("2020-01-01","2020-01-01"));
        assertEquals("UNAVAILABLE",old.exportSnapshot().state());assertEquals("STATISTICS_RANGE_EXPIRED",old.exportSnapshot().reasonCode());
        when(pin.configured()).thenReturn(false);var unknown=read();var file=exports.create(ADMIN,new NativeUsageExportService.Create(VERSION,unknown));
        String csv=new String(exports.download(ADMIN,file.id()).bytes(),StandardCharsets.UTF_8);assertEquals(1,file.rowCount());
        assertTrue(csv.contains("\"UNKNOWN\""));assertFalse(csv.contains("\"0.00\""));assertFalse(csv.contains("\"3\""));
    }
    @Test void missingSigningKeyKeepsOverviewAvailableAndNoSnapshotWrite(){
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("pin",pin);
        exports=new NativeUsageExportService(store,sessions,JSON,new CommandDigest(MAPPER,"",""),beans.getBeanProvider(NativeDiagnosticSubjectPin.class),exportClock);
        String before=database();var view=read();assertEquals(before,database());
        assertEquals("PARTIAL",view.evidenceStatus());assertEquals("3",view.nativeReference().totals().nativeCalls());
        assertEquals("UNAVAILABLE",view.exportSnapshot().state());assertEquals("SNAPSHOT_SIGNING_UNAVAILABLE",view.exportSnapshot().reasonCode());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_usage_export",Integer.class));
    }
    private void ordinaryRead(Runnable change){doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());change.run();
        var c=new Counters("3","2","1","10","2","12","0.125");var timing=new Timing("OBSERVED",Timing.SAMPLE_SCOPE,"1235","2","617.5",null);
        return new Reference("OBSERVED","UNVERIFIED","UNVERIFIED","UNVERIFIED","ALL_NATIVE_RECORDED_KINDS",c,List.of(new Day("2026-10-22",c,timing)),timing,Instant.now().toString());}).when(api).observe(any(),any(),any());}
    private NativeUsageReadService service(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("usage",api);beans.registerSingleton("pin",pin);
        return new NativeUsageReadService(store,sessions,beans.getBeanProvider(NativeUsageApiAdapter.class),beans.getBeanProvider(NativeDiagnosticSubjectPin.class),exports);}
    private View read(){return service().read(ADMIN,range());}
    private static Range range(){return new Range("2026-10-01","2026-10-22");}
    private String database(){return jdbc.queryForObject("select (select jsonb_agg(to_jsonb(s))::text from enterprise_ai_native_subject s)||':'||(select count(*)::text from enterprise_command)||':'||(select count(*)::text from enterprise_audit)||':'||(select count(*)::text from enterprise_ai_native_credential)",String.class);}
    private static final class MutableClock extends Clock {
        Instant at=Instant.now();public ZoneId getZone(){return ZoneOffset.UTC;}public Clock withZone(ZoneId zone){return this;}public Instant instant(){return at;}
    }
}

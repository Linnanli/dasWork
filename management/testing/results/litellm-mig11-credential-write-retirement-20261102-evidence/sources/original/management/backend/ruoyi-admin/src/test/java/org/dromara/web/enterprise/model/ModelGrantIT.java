package org.dromara.web.enterprise.model;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeCredentialApiAdapter;
import java.time.Instant;
import static org.mockito.Mockito.*;
import org.dromara.web.enterprise.integration.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;
import static org.dromara.web.enterprise.model.AiCatalogContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Real PG/production grant writes. Qualified bindings below are isolated local arithmetic fixtures, never live gateway evidence. */
@Tag("integration")
@Testcontainers
class ModelGrantIT {
    private static final String PASSWORD=UUID.randomUUID().toString();private static final JsonMapper JSON=JsonMapper.builder().build();
    private final AiJson json=new AiJson(JSON);private final EnterpriseActor actor=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private JdbcTemplate jdbc;private EnterpriseStore store;private AiControlService control;private ModelGrantPolicy policy;private ModelControlImpactSource source;
    private NativeCredentialApiAdapter.Reference fixtureCredential;
    private AiImpactService impacts;private ModelGrantService grants;private ModelControlService disable;private AiOperationService operations;
    private final Subject enterprise=new Subject(SubjectType.ENTERPRISE,"1"),department=new Subject(SubjectType.DEPARTMENT,"10"),child=new Subject(SubjectType.DEPARTMENT,"11"),user=new Subject(SubjectType.USER,"2");
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","grant_test").withEnv("POSTGRES_USER","grant_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeAll static void context() {var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup() {
        var data=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/grant_test","grant_test",PASSWORD);jdbc=new JdbcTemplate(data);
        jdbc.execute("truncate enterprise_ai_native_permission_head,enterprise_ai_native_permission_batch,enterprise_ai_native_subject,enterprise_ai_control_outbox,enterprise_ai_model_grant_item,enterprise_ai_model_grant,enterprise_ai_integration_outbox,enterprise_ai_operation,enterprise_ai_impact_item,enterprise_ai_impact_preview,enterprise_ai_origin_session,enterprise_ai_session_revocation,enterprise_ai_price_revision,enterprise_ai_model_revision,enterprise_ai_model,enterprise_ai_provider_config_revision,enterprise_ai_provider,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user,sys_dept restart identity cascade");
        jdbc.update("update enterprise_instance set state='NOT_INITIALIZED',root_dept_id=null,organization_version=1,version=1 where id=1");
        jdbc.update("update enterprise_ai_control_state set version=1,policy_epoch=1,catalog_version=1,organization_version=1 where instance_id=1");
        jdbc.update("insert into enterprise_ai_model_default(instance_id) values (1)");
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values (9,0,'0','根部门','root'),(10,9,'0,9','父部门','parent'),(11,10,'0,9,10','子部门','child'),(12,9,'0,9','其他部门','other')");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,dept_id,account_status) values (1,'fixture.admin','管理员',9,'ACTIVE'),(2,'fixture.user','用户甲',11,'ACTIVE'),(3,'fixture.other','用户乙',10,'ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        var digest=new CommandDigest(JSON,"key","key:"+Base64.getEncoder().encodeToString(new byte[32]));store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),digest);control=new AiControlService(jdbc);store.setOrganizationListeners(List.of(control));
        policy=new ModelGrantPolicy(store,json,List.of(binding->List.of()));source=new ModelControlImpactSource(store,json,policy);impacts=new AiImpactService(store,json,digest,List.of(source,new ProviderImpactSource(store,json,new AiCatalogPolicy("api.provider.test","CNY"),new NativeProviderCredentialQueryService(store))));
        grants=new ModelGrantService(store,json,policy,impacts,control,source);operations=new AiOperationService(store,new EnterpriseSessions(store),json,List.of());
        var providers=new ProviderConfigurationService(store,json,new AiCatalogPolicy("api.provider.test","CNY"),impacts,new NativeProviderCredentialQueryService(store),control);
        var models=new ModelCatalogService(store,json,List.of(grants),control);
        fixtureCredential=null;
        disable=new ModelControlService(store,json,control,impacts,operations,source,policy,providers,models);
    }
    @Test void personReadUsesCurrentD01AndNeverTreatsMissingQualificationAsAvailable() {
        fixtureBinding(100);fixtureBinding(101);
        save(enterprise,AllowMode.EXPLICIT,List.of("100","101"),List.of());
        save(department,AllowMode.EXPLICIT,List.of("100"),List.of());
        var reads=new PersonModelQueryService(store,new EnterpriseScopeService(store),policy);
        var view=reads.read(actor,"2");
        assertEquals(List.of("100"),view.items().stream().map(PersonModelContracts.Model::id).toList());
        assertEquals(List.of("1","9","10","11","2"),view.authorizationPath().stream().map(PersonModelContracts.Layer::subjectId).toList());
        assertNotNull(view.asOf());assertEquals(control.epoch(),view.policyEpoch());
        long commands=count("enterprise_command"),operations=count("enterprise_ai_operation");
        assertEquals(view.items(),reads.read(actor,"2").items());
        assertEquals(commands,count("enterprise_command"));assertEquals(operations,count("enterprise_ai_operation"));
        var unavailable=new PersonModelQueryService(store,new EnterpriseScopeService(store),new ModelGrantPolicy(store,json,List.of()));
        assertTrue(unavailable.read(actor,"2").items().isEmpty());
        save(child,AllowMode.INHERIT,List.of(),List.of("100"));assertTrue(reads.read(actor,"2").items().isEmpty());
        jdbc.update("update sys_user set dept_id=12 where user_id=2");
        assertEquals(List.of("100","101"),reads.read(actor,"2").items().stream().map(PersonModelContracts.Model::id).toList());
        jdbc.update("update sys_user set account_status='DISABLED' where user_id=2");assertTrue(reads.read(actor,"2").items().isEmpty());
    }
    @Test void scopedPersonReadHidesAncestorsAndRejectsScopeLossAndStaleOrNonWebActors() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        jdbc.update("insert into sys_user_role(user_id,role_id) select 3,role_id from sys_role where role_key='DEPARTMENT_ADMIN'");
        jdbc.update("insert into enterprise_management_scope(user_id,dept_id,include_children) values (3,11,false)");
        var manager=new EnterpriseActor(3,"fixture.other",EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        var reads=new PersonModelQueryService(store,new EnterpriseScopeService(store),policy);
        var view=reads.read(manager,"2");assertEquals(List.of("100"),view.items().stream().map(PersonModelContracts.Model::id).toList());
        assertEquals(3L,view.authorizationPath().stream().filter(layer->layer.visibility().equals("RESTRICTED")).count());
        view.authorizationPath().stream().filter(layer->layer.visibility().equals("RESTRICTED")).forEach(layer->{
            assertNull(layer.subjectId());assertNull(layer.allowMode());assertNull(layer.version());assertEquals("上级授权限制",layer.name());
        });
        assertCode("NOT_FOUND",()->reads.read(manager,"1"));assertCode("NOT_FOUND",()->reads.read(manager,"999"));
        assertCode("WEB_SESSION_REQUIRED",()->reads.read(new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP),"2"));
        assertCode("FORBIDDEN",()->reads.read(new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.CHANGE_PASSWORD,1,EnterpriseActor.WEB),"2"));
        assertCode("AUTH_REVOKED",()->reads.read(new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,2,EnterpriseActor.WEB),"2"));
        jdbc.update("update sys_user set dept_id=12 where user_id=2");assertCode("NOT_FOUND",()->reads.read(manager,"2"));
        assertCode("VALIDATION_ERROR",()->reads.read(actor,"01"));
    }
    @Test void missingGrantsAreExplicitOrInheritedAndUnconnectedQualificationNeverPermitsAccess() {
        fixtureBinding(100);var root=grants.get(actor,"ENTERPRISE","1");assertEquals("0",root.version());assertEquals(AllowMode.EXPLICIT,root.allowMode());assertTrue(root.effectiveModelIds().isEmpty());
        assertEquals(AllowMode.INHERIT,grants.get(actor,"USER","2").allowMode());assertCode("NOT_FOUND",()->grants.get(actor,"USER","999"));
        assertCode("VALIDATION_ERROR",()->grants.get(actor,"ENTERPRISE","2"));
        var failClosed=new ModelGrantPolicy(store,json,List.of());assertTrue(store.tx(()->failClosed.snapshot().universe().get("100").stream().anyMatch(reason->reason.code().equals("QUALIFICATION_NOT_CONNECTED"))));
        assertCode("GRANT_OUTSIDE_PARENT",()->new ModelControlImpactSource(store,json,failClosed).inspect(actor,ModelGrantService.grantPreview(enterprise,"0",ModelGrantPolicy.input(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of(),"0"))));
    }
    @Test void persistedIntersectionDenialAndExplicitEmptyHaveRealOriginReasons() {
        fixtureBinding(100);fixtureBinding(101);save(enterprise,AllowMode.EXPLICIT,List.of("101","100"),List.of());save(department,AllowMode.EXPLICIT,List.of("100"),List.of());
        assertEquals(List.of("100"),grants.get(actor,"USER","2").effectiveModelIds());
        save(child,AllowMode.INHERIT,List.of(),List.of("100"));var denied=grants.get(actor,"USER","2");assertTrue(denied.effectiveModelIds().isEmpty());
        assertTrue(denied.denied().stream().filter(item->item.modelId().equals("100")).findFirst().orElseThrow().reasons().contains(new DenialReason("DENIED_BY_SUBJECT","DEPARTMENT","11")));
        save(child,AllowMode.EXPLICIT,List.of(),List.of());assertTrue(grants.get(actor,"USER","2").effectiveModelIds().isEmpty());
        assertEquals(List.of("0","1","1","2"),grants.get(actor,"USER","2").ancestors().stream().map(AncestorVersion::version).sorted().toList());
    }
    @Test void parentNarrowingPreservesStoredAllowsAndRestorationPreviewShowsGainsAndDefaultLoss() {
        fixtureBinding(100);fixtureBinding(101);save(enterprise,AllowMode.EXPLICIT,List.of("100","101"),List.of());save(department,AllowMode.EXPLICIT,List.of("100"),List.of());
        var preview=impacts.preview(actor,ModelGrantService.defaultPreview("1","100"));grants.saveDefault(actor,new SaveDefault(command(),"设默认","1","100",preview.previewId()));
        var narrowed=preview(enterprise,AllowMode.EXPLICIT,List.of("101"),List.of());assertEquals(3L,narrowed.counts().lostUserCount());assertEquals(3L,narrowed.counts().defaultLostUserCount());
        saveWith(enterprise,narrowed,List.of("101"),List.of(),AllowMode.EXPLICIT,command());
        var retained=save(department,AllowMode.EXPLICIT,List.of("100"),List.of());assertEquals(List.of("100"),retained.allowModelIds());assertTrue(retained.effectiveModelIds().isEmpty());
        assertCode("GRANT_OUTSIDE_PARENT",()->preview(child,AllowMode.EXPLICIT,List.of("100"),List.of()));
        var restored=preview(enterprise,AllowMode.EXPLICIT,List.of("100","101"),List.of());assertEquals(3L,restored.counts().gainedUserCount());
        saveWith(enterprise,restored,List.of("100","101"),List.of(),AllowMode.EXPLICIT,command());assertEquals(List.of("100"),grants.get(actor,"USER","2").effectiveModelIds());
        assertEquals("100",grants.getDefault(actor).modelId());
    }
    @Test void normalizedIdempotenceAndFirstSaveConcurrencyDoNotBumpEpochTwice() {
        fixtureBinding(100);fixtureBinding(101);var preview=preview(enterprise,AllowMode.EXPLICIT,List.of("100","101"),List.of());String command=command();
        var input=new SaveGrant(command,"授权","0",preview.previewId(),AllowMode.EXPLICIT,List.of("101","100","100"),List.of());
        var futures=java.util.stream.IntStream.range(0,5).mapToObj(i->CompletableFuture.supplyAsync(()->grants.save(actor,"ENTERPRISE","1",input))).toList();var result=futures.getFirst().join();futures.forEach(future->assertEquals(result,future.join()));
        assertEquals("2",control.epoch());assertEquals(1L,count("enterprise_ai_control_outbox"));
        assertEquals(result,grants.save(actor,"ENTERPRISE","1",new SaveGrant(command,"授权","0",preview.previewId(),AllowMode.EXPLICIT,List.of("100","101"),List.of())));
        var first=preview(user,AllowMode.INHERIT,List.of(),List.of());
        var writes=List.of(command(),command()).stream().map(id->CompletableFuture.supplyAsync(()->{
            try {grants.save(actor,"USER","2",new SaveGrant(id,"首次","0",first.previewId(),AllowMode.INHERIT,List.of(),List.of()));return "OK";}catch(EnterpriseException failure){return failure.code();}
        })).toList();assertEquals(Set.of("OK","VERSION_CONFLICT"),Set.of(writes.get(0).join(),writes.get(1).join()));
        assertEquals("1",grants.get(actor,"USER","2").version());
    }
    @Test void previewIsBoundToActorContentCurrentControlAndOrganizationAndRollbackIncludesOutbox() {
        fixtureBinding(100);var preview=preview(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        store.tx(()->{store.lockInstance();store.bumpOrgVersion();return null;});assertEquals("2",control.epoch());
        assertCode("PREVIEW_STALE",()->saveWith(enterprise,preview,List.of("100"),List.of(),AllowMode.EXPLICIT,command()));
        assertEquals(1L,count("enterprise_ai_control_outbox"));assertEquals("0",grants.get(actor,"ENTERPRISE","1").version());
        var fresh=preview(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        assertCode("PREVIEW_STALE",()->saveWith(enterprise,fresh,List.of(),List.of(),AllowMode.EXPLICIT,command()));
        jdbc.execute("create function grant_audit_fault() returns trigger language plpgsql as $$ begin raise exception 'injected'; end; $$");jdbc.execute("create trigger grant_audit_fault before insert on enterprise_audit for each row execute function grant_audit_fault()");
        try {assertThrows(org.springframework.dao.DataAccessException.class,()->saveWith(enterprise,fresh,List.of("100"),List.of(),AllowMode.EXPLICIT,command()));}
        finally {jdbc.execute("drop trigger grant_audit_fault on enterprise_audit");jdbc.execute("drop function grant_audit_fault()");}
        assertEquals("0",grants.get(actor,"ENTERPRISE","1").version());assertEquals(1L,count("enterprise_ai_control_outbox"));assertEquals("2",control.epoch());
    }
    @Test void modelDisableClearsDefaultRetainsAuthorizationAndNewRepeatedDisableAdvancesEpoch() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());var defaultPreview=impacts.preview(actor,ModelGrantService.defaultPreview("1","100"));
        var defaultResult=grants.saveDefault(actor,new SaveDefault(command(),"默认","1","100",defaultPreview.previewId()));assertEquals("2",defaultResult.version());
        var preview=impacts.preview(actor,ModelGrantService.disablePreview("MODEL","100","1"));var input=new Disable(command(),"停用","1",preview.previewId());
        var result=disable.model(actor,"100",input);assertFalse(result.model().enabled());assertNull(result.cleanupOperationId());assertEquals(result,disable.model(actor,"100",input));
        assertNull(grants.getDefault(actor).modelId());assertEquals("3",grants.getDefault(actor).version());assertEquals(List.of("100"),grants.get(actor,"ENTERPRISE","1").allowModelIds());
        assertEquals("1",jdbc.queryForObject("select disable_epoch::text from enterprise_ai_model where id=100",String.class));
        var again=impacts.preview(actor,ModelGrantService.disablePreview("MODEL","100","2"));disable.model(actor,"100",new Disable(command(),"再次撤销","2",again.previewId()));
        assertEquals("2",jdbc.queryForObject("select disable_epoch::text from enterprise_ai_model where id=100",String.class));assertEquals("5",control.epoch());
        assertEquals(4L,count("enterprise_ai_control_outbox"));assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox where state<>'PENDING'",Long.class));
    }
    @Test void providerDisableFencesPendingChecksWithoutPretendingTheyAreCancelled() {
        fixtureBinding(100);fixtureBinding(101);
        String origin=command();jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values (?::uuid,?,1,1,now()+interval '8 hours',now())",origin,AiContentHash.sha256(origin.getBytes(StandardCharsets.UTF_8)));
        String check=command(),queued=command();seedOperation(check,origin,100,"MODEL_CHECK","CHECKING");seedOperation(queued,origin,101,"MODEL_CHECK","CHECK_DEPLOYING");
        assertEquals(List.of(100L,101L),jdbc.queryForList("select model_id from enterprise_ai_native_model_check_intent order by model_id",Long.class));
        // A lease-only test worker exercises control fencing without installing a diagnostic executor.
        var leaseOnly=new AiOperationHandler() {
            public NativeV1Contracts.ExecutionBackend executionBackend(){return NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;}
            public Set<Kind> kinds(){return Set.of(Kind.MODEL_CHECK);}
            public Set<String> allowedActions(AiOperationService.Snapshot operation){return Set.of();}
            public Transition perform(AiOperationService.Work work,LeaseControl lease){throw new AssertionError("fixture only grants test leases");}
        };
        var testLeases=new AiOperationService(store,new EnterpriseSessions(store),json,List.of(leaseOnly));
        var lease=testLeases.claim(UUID.randomUUID()).orElseThrow();operations.requireLease(lease);
        var preview=impacts.preview(actor,ModelGrantService.disablePreview("PROVIDER","20","1"));disable.provider(actor,"20",new Disable(command(),"停用","1",preview.previewId()));
        assertEquals(2L,jdbc.queryForObject("select count(*) from enterprise_ai_operation where kind='MODEL_CHECK' and cancel_requested and version>=2 and state='RUNNING'",Long.class));
        assertEquals(lease.operationVersion()+1,jdbc.queryForObject("select version from enterprise_ai_operation where id=?::uuid",Long.class,lease.operation().id()));
        assertEquals(2L,jdbc.queryForObject("select count(*) from enterprise_ai_integration_outbox e join enterprise_ai_operation o on o.id=e.operation_id where e.event_type='CANCEL' and e.aggregate_version=o.version",Long.class));
        assertEquals("DISABLED",jdbc.queryForObject("select state from enterprise_ai_provider where id=20",String.class));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox where event_type='PROVIDER_DISABLED' and state='PENDING'",Long.class));
        assertEquals(0L,count("enterprise_ai_native_model_check_key_claim"));
        assertEquals(0L,count("enterprise_ai_native_model_check_call_claim"));
        assertCode("WORK_LEASE_LOST",()->operations.requireLease(lease));
    }
    @Test void dbRejectsOverlapInheritanceAllowsAndNonexistentSubjectsAndPolicyRecomputesMovedUsers() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());save(department,AllowMode.INHERIT,List.of(),List.of("100"));assertTrue(grants.get(actor,"USER","2").effectiveModelIds().isEmpty());
        store.tx(()->{store.lockInstance();jdbc.update("update sys_user set dept_id=12 where user_id=2");store.bumpOrgVersion();return null;});
        assertEquals(List.of("100"),grants.get(actor,"USER","2").effectiveModelIds());assertEquals("2",grants.get(actor,"USER","2").organizationVersion());
        assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()->{jdbc.update("insert into enterprise_ai_model_grant(subject_type,subject_id,allow_mode,version) values ('USER',999,'INHERIT',1)");return null;}));
        assertThrows(org.springframework.dao.DataAccessException.class,()->store.tx(()->{jdbc.update("insert into enterprise_ai_model_grant_item values ('DEPARTMENT',10,100,'ALLOW')");return null;}));
        assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()->{jdbc.update("insert into enterprise_ai_model_grant(subject_type,subject_id,allow_mode,version) values ('USER',2,'INHERIT',1)");jdbc.update("insert into enterprise_ai_model_grant_item values ('USER',2,100,'ALLOW')");return null;}));
    }
    @Test void permissionProjectionConsumesRealGrantEventsWithoutAcknowledgingNativeEffectiveness() {
        fixtureBinding(100);fixtureBinding(101);save(enterprise,AllowMode.EXPLICIT,List.of("100","101"),List.of());
        save(department,AllowMode.INHERIT,List.of(),List.of("101"));
        var repository=new NativeModelPermissionRepository(store,json);var service=new NativeModelPermissionService(store,policy,repository);
        var calculated=service.calculatePending().orElseThrow();
        assertEquals(List.of("100","101"),repository.desired(enterprise).orElseThrow().scope().modelIds());
        for(var subject:List.of(department,child,user)){
            var desired=repository.desired(subject).orElseThrow();assertEquals(List.of("dw-model-100-r1-p1"),desired.scope().routes());
            assertEquals("PENDING",desired.nativeState());assertFalse(desired.removed());
        }
        assertEquals(count("enterprise_ai_control_outbox"),count("enterprise_ai_native_permission_calculation"));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox where state<>'PENDING'",Long.class));
        assertEquals(8,calculated.entries().size());assertEquals(1L,count("enterprise_ai_native_permission_batch"));
        assertTrue(service.calculatePending().isEmpty());assertEquals(calculated.id(),service.recalculate().id());
        var restarted=new NativeModelPermissionRepository(store,json);
        assertEquals(calculated,restarted.latest().orElseThrow());assertEquals(calculated.id(),restarted.desired(user).orElseThrow().batchId());
    }
    @Test
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.permission-sync-cache",matches="true")
    void productionPermissionSyncUpdatesNativeWarmKeyRestrictionsWithoutWaitingForTtl() throws Exception {
        fixtureBinding(100);fixtureBinding(101);save(enterprise,AllowMode.EXPLICIT,List.of("100","101"),List.of());
        var routes=List.of("dw-model-100-r1-p1","dw-model-101-r1-p1");
        jdbc.update("update enterprise_instance set root_dept_id=9 where id=1");
        // Explicit positive mapping fixtures; this test does not exercise native subject provisioning or budget qualification.
        var mappingApi=mock(org.dromara.web.enterprise.gateway.NativeV1AdminAdapter.class);
        when(mappingApi.observeBudget(any(),any())).thenAnswer(call->{
            var row=jdbc.queryForMap("select * from enterprise_ai_native_subject where native_id=?",call.<String>getArgument(1));
            return new org.dromara.web.enterprise.gateway.NativeV1AdminAdapter.BudgetObservation(call.getArgument(0),call.getArgument(1),
                (String)row.get("budget_id"),(java.math.BigDecimal)row.get("initial_limit"),EnterpriseStore.instant(row.get("initial_reset_at")),
                "1mo",null,NativeV1Contracts.Presence.SOURCE_UNAVAILABLE,Instant.now());
        });
        var subjects=new org.dromara.web.enterprise.gateway.NativeSubjectService(store,json,mappingApi);
        var organization=subjects.plan(actor,command(),NativeV1Contracts.Subject.ORGANIZATION,1,new java.math.BigDecimal("1"),"原生缓存联验映射夹具");
        assertEquals("VERIFIED",subjects.provision(actor,organization.id()).state());
        var teams=new LinkedHashMap<Long,org.dromara.web.enterprise.gateway.NativeSubjectService.Mapping>();
        for(long id:List.of(9L,10L,11L,12L)){
            var mapping=subjects.plan(actor,command(),NativeV1Contracts.Subject.DEPARTMENT,id,null,"原生缓存联验映射夹具");
            assertEquals("VERIFIED",subjects.provision(actor,mapping.id()).state());
            teams.put(id,mapping);
        }
        var repository=new NativeModelPermissionRepository(store,json);var permissions=new NativeModelPermissionService(store,policy,repository);
        var journal=new NativeModelPermissionSyncRepository(store,json);
        try(var nativeFixture=new org.dromara.web.enterprise.gateway.NativePermissionSyncCacheFixture(routes)){
            nativeFixture.seedOrganization(organization.nativeId());
            for(var team:teams.values())nativeFixture.seedTeam(team.teamId(),team.organizationId(),routes);
            permissions.calculatePending().orElseThrow();
            var sync=new NativeModelPermissionSyncService(journal,nativeFixture.adapter());
            for(int i=0;i<4;i++)sync.tick();
            for(long id:teams.keySet()){
                assertEquals("OBSERVED_ONLY",journal.current(id).orElseThrow().writeState());
                assertEquals("MATCHED",journal.current(id).orElseThrow().readState());
            }
            assertEquals(0,nativeFixture.writes());
            var removed=nativeFixture.key(organization.nativeId(),teams.get(11L).teamId(),routes.getFirst());
            var retained=nativeFixture.key(organization.nativeId(),teams.get(11L).teamId(),routes.getLast());
            var unaffected=nativeFixture.key(organization.nativeId(),teams.get(12L).teamId(),routes.getFirst());
            for(int i=0;i<2;i++){
                nativeFixture.request(removed,routes.getFirst(),true);nativeFixture.request(retained,routes.getLast(),true);
                nativeFixture.request(unaffected,routes.getFirst(),true);
            }
            nativeFixture.request(removed,routes.getLast(),false);
            var warm=nativeFixture.authenticationSnapshot(teams.get(11L).teamId(),organization.nativeId());
            assertEquals(routes,warm.observation().routes());assertFalse(warm.observation().blocked());
            // Explicit test-only DB mutation leaves the native authentication cache untouched.
            nativeFixture.changeDatabaseTeamModels(teams.get(11L).teamId(),organization.nativeId(),List.of(routes.getLast()));
            assertEquals(routes,nativeFixture.authenticationSnapshot(teams.get(11L).teamId(),organization.nativeId()).observation().routes(),
                "Cache-first inspection must expose stale permissions instead of force-refreshing them from DB");
            assertEquals(List.of(routes.getLast()),nativeFixture.adapter().observeProcessTeamModelAccess(nativeFixture.processId(),teams.get(11L).teamId(),organization.nativeId()).observation().routes());
            nativeFixture.changeDatabaseTeamModels(teams.get(11L).teamId(),organization.nativeId(),routes);
            // Real preview/save -> event calculation -> production sync consumer -> original native handler/cache.
            save(department,AllowMode.EXPLICIT,List.of("101"),List.of());permissions.calculatePending().orElseThrow();
            assertEquals(List.of("101"),repository.desired(child).orElseThrow().scope().modelIds());
            for(int i=0;i<4;i++)sync.tick();
            for(long id:List.of(10L,11L)){
                var status=journal.current(id).orElseThrow();assertEquals("ACKNOWLEDGED",status.writeState());assertEquals("MATCHED",status.readState());
                assertEquals("UNVERIFIED",status.fleetState());
            }
            assertEquals(2,nativeFixture.writes());
            assertEquals(List.of(routes.getLast()),nativeFixture.authenticationSnapshot(teams.get(11L).teamId(),organization.nativeId()).observation().routes());
            nativeFixture.request(removed,routes.getFirst(),false);nativeFixture.request(retained,routes.getLast(),true);
            nativeFixture.request(unaffected,routes.getFirst(),true);
            save(child,AllowMode.EXPLICIT,List.of(),List.of());permissions.calculatePending().orElseThrow();
            for(int i=0;i<4;i++)sync.tick();
            var blocked=nativeFixture.adapter().observeTeamModelAccess(teams.get(11L).teamId(),organization.nativeId());
            assertTrue(blocked.blocked());assertEquals(List.of(routes.getLast()),blocked.routes(),"Empty D01 blocks without writing unrestricted models=[]");
            assertEquals(3,nativeFixture.writes());
            assertTrue(nativeFixture.authenticationSnapshot(teams.get(11L).teamId(),organization.nativeId()).observation().blocked());
            nativeFixture.request(retained,routes.getLast(),false);nativeFixture.request(unaffected,routes.getFirst(),true);
            String firstProcess=nativeFixture.processId();
            var oldWrite=journal.get(journal.current(11).orElseThrow().id());
            assertEquals(firstProcess,oldWrite.senderProcessId());assertEquals(firstProcess,oldWrite.readerProcessId());
            assertNotNull(oldWrite.writeAckAt());
            nativeFixture.restart();String secondProcess=nativeFixture.processId();
            assertThrows(EnterpriseException.class,()->nativeFixture.adapter().observeProcessTeamAuthentication(firstProcess,oldWrite.scope().teamId(),organization.nativeId(),java.time.Duration.ofSeconds(5)));
            var restartedCache=nativeFixture.authenticationSnapshot(teams.get(11L).teamId(),organization.nativeId());
            assertEquals(secondProcess,restartedCache.processId());assertTrue(restartedCache.observation().blocked());
            assertThrows(EnterpriseException.class,()->nativeFixture.adapter().observeProcessTeamModelAccess(firstProcess,oldWrite.scope().teamId(),organization.nativeId()));
            assertThrows(EnterpriseException.class,()->nativeFixture.adapter().observeTrackedTeamModelAccess(firstProcess,oldWrite.id(),oldWrite.sendToken(),oldWrite.scope()));
            assertEquals(firstProcess,journal.get(oldWrite.id()).readerProcessId(),"Historical readback is retained, never relabeled as the new process");
            nativeFixture.request(removed,routes.getFirst(),false);nativeFixture.request(retained,routes.getLast(),false);
            nativeFixture.request(unaffected,routes.getFirst(),true);
            save(new Subject(SubjectType.DEPARTMENT,"12"),AllowMode.EXPLICIT,List.of(),List.of());permissions.calculatePending().orElseThrow();
            for(int i=0;i<4;i++)sync.tick();
            for(long id:teams.keySet())assertEquals(secondProcess,journal.get(journal.current(id).orElseThrow().id()).readerProcessId());
            assertEquals(secondProcess,journal.get(journal.current(12).orElseThrow().id()).senderProcessId());
            assertEquals(firstProcess,journal.get(oldWrite.id()).senderProcessId());assertEquals(oldWrite.writeAckAt(),journal.get(oldWrite.id()).writeAckAt());
            assertEquals(4,nativeFixture.writes(),"Restart and process reads must not resend the original updates");
            nativeFixture.request(unaffected,routes.getFirst(),false);nativeFixture.request(retained,routes.getLast(),false);
            assertEquals("UNVERIFIED",new NativeModelPermissionReadService(store).read(actor,"ENTERPRISE","1").fleetState());
            nativeFixture.assertNoNativeSpend();
        }
    }
    @Test void stablePermissionCalculationDoesNotWaitForAnUncommittedBusinessWrite() throws Exception {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        var repository=new NativeModelPermissionRepository(store,json);var service=new NativeModelPermissionService(store,policy,repository);
        var original=service.calculatePending().orElseThrow();
        var locked=new java.util.concurrent.CountDownLatch(1);var release=new java.util.concurrent.CountDownLatch(1);
        var writer=CompletableFuture.runAsync(()->store.tx(()->{
            store.lockInstance();locked.countDown();
            try{assertTrue(release.await(10,java.util.concurrent.TimeUnit.SECONDS));}
            catch(InterruptedException failure){Thread.currentThread().interrupt();throw new AssertionError(failure);}
            return null;
        }));
        assertTrue(locked.await(5,java.util.concurrent.TimeUnit.SECONDS));
        var idle=CompletableFuture.supplyAsync(service::calculatePending);
        try{assertTrue(idle.get(2,java.util.concurrent.TimeUnit.SECONDS).isEmpty());}
        finally{release.countDown();writer.get(5,java.util.concurrent.TimeUnit.SECONDS);idle.get(5,java.util.concurrent.TimeUnit.SECONDS);}
        assertEquals(original.id(),repository.latest().orElseThrow().id());
    }
    @Test void qualificationObservationCannotPublishWithoutTheLockedRecheck() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        var checks=new java.util.concurrent.atomic.AtomicInteger();var observations=new java.util.concurrent.atomic.AtomicInteger();
        var qualification=new AiModelQualification(){
            @Override public List<String> blockedReasons(Binding binding){checks.incrementAndGet();return List.of("QUALIFICATION_UNAVAILABLE");}
            @Override public List<String> observeBlockedReasons(Binding binding){observations.incrementAndGet();return List.of();}
        };
        var repository=new NativeModelPermissionRepository(store,json);
        var service=new NativeModelPermissionService(store,new ModelGrantPolicy(store,json,List.of(qualification)),repository);
        var original=service.calculatePending().orElseThrow();assertTrue(repository.desired(user).orElseThrow().scope().models().isEmpty());
        int before=checks.get();assertTrue(service.calculatePending().isEmpty());
        assertEquals(1,observations.get());assertTrue(checks.get()>before);
        assertEquals(original.id(),repository.latest().orElseThrow().id());assertEquals(1L,count("enterprise_ai_native_permission_batch"));
        assertTrue(repository.desired(user).orElseThrow().scope().models().isEmpty());
    }
    @Test void permissionWorkerCoalescesEventsAndResumesAfterDependencyFailureWithoutFullReadsWhenIdle() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        save(department,AllowMode.INHERIT,List.of(),List.of());save(child,AllowMode.INHERIT,List.of(),List.of());
        var repository=new NativeModelPermissionRepository(store,json);var observed=spy(policy);
        var service=new NativeModelPermissionService(store,observed,repository);
        doThrow(new IllegalStateException("synthetic dependency unavailable")).doCallRealMethod().when(observed).snapshot(any(ModelGrantPolicy.Catalog.class));
        try(var worker=new NativeModelPermissionWorker(service)){
            worker.tick();assertTrue(repository.latest().isEmpty());assertEquals(0L,count("enterprise_ai_native_permission_calculation"));
            worker.tick();assertEquals(1L,count("enterprise_ai_native_permission_batch"));worker.tick();
        }
        verify(observed,times(2)).snapshot(any(ModelGrantPolicy.Catalog.class));
        assertEquals(count("enterprise_ai_control_outbox"),count("enterprise_ai_native_permission_calculation"));
        assertTrue(new NativeModelPermissionService(store,policy,new NativeModelPermissionRepository(store,json)).calculatePending().isEmpty());
    }
    @Test void staleCalculatedPermissionsCannotBeReadAsCurrentOrReplayedOverNewerSources() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        var repository=new NativeModelPermissionRepository(store,json);var service=new NativeModelPermissionService(store,policy,repository);
        var before=service.recalculate();save(department,AllowMode.EXPLICIT,List.of(),List.of());
        assertTrue(repository.desired(user).isEmpty());assertEquals(before.id(),repository.latest().orElseThrow().id());
        assertCode("NATIVE_PERMISSION_SOURCE_UNAVAILABLE",()->store.tx(()->{store.lockInstance();
            return repository.publish(new NativeModelPermissionProjection.Batch(before.source(),before.entries().stream().map(NativeModelPermissionRepository.Entry::scope).toList()),Set.of(),List.of());}));
        var after=service.calculatePending().orElseThrow();assertNotEquals(before.id(),after.id());
        assertTrue(repository.desired(user).orElseThrow().scope().models().isEmpty());
        assertTrue(repository.desired(child).orElseThrow().scope().models().isEmpty());
        assertEquals(List.of("100"),repository.desired(enterprise).orElseThrow().scope().modelIds());
    }
    @Test void deletedSubjectsRemainEmptyRevocationTargetsAcrossRestartAndSubsequentChanges() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        var repository=new NativeModelPermissionRepository(store,json);var service=new NativeModelPermissionService(store,policy,repository);service.recalculate();
        // Explicit organization mutation fixture; production root/control locks and organization outbox listener are used.
        store.tx(()->{store.lockInstance();jdbc.update("update sys_user set del_flag='2' where user_id=2");
            jdbc.update("update sys_dept set del_flag='2' where dept_id=11");store.bumpOrgVersion();return null;});
        assertTrue(repository.desired(user).isEmpty());service.calculatePending().orElseThrow();
        for(var subject:List.of(user,child)){
            var desired=repository.desired(subject).orElseThrow();assertTrue(desired.removed());assertTrue(desired.scope().models().isEmpty());
        }
        var restarted=new NativeModelPermissionService(store,policy,new NativeModelPermissionRepository(store,json));
        save(department,AllowMode.INHERIT,List.of(),List.of("100"));restarted.calculatePending().orElseThrow();
        assertTrue(repository.desired(user).orElseThrow().removed());assertTrue(repository.desired(child).orElseThrow().removed());
        assertEquals(3L,count("enterprise_ai_native_permission_batch"));
    }
    @Test void qualificationChangesMayProduceNewDesiredScopesWithoutReusingAnOldEpochAsPermanentAuthority() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        var valid=new java.util.concurrent.atomic.AtomicBoolean(true);
        var currentPolicy=new ModelGrantPolicy(store,json,List.of(binding->valid.get()?List.of():List.of("QUALIFICATION_UNAVAILABLE")));
        var repository=new NativeModelPermissionRepository(store,json);var service=new NativeModelPermissionService(store,currentPolicy,repository);
        var before=service.recalculate();valid.set(false);var after=service.recalculate();
        assertEquals(before.source(),after.source());assertNotEquals(before.id(),after.id());assertNotEquals(before.digest(),after.digest());
        assertTrue(repository.desired(user).orElseThrow().scope().models().isEmpty());
        assertEquals("PENDING",repository.desired(user).orElseThrow().nativeState());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_permission_head set batch_id=?::uuid where instance_id=1",before.id()));
        assertEquals(after.id(),repository.latest().orElseThrow().id());
    }
    @Test void backgroundPollingDetectsQualificationExpiryAndRecoveryWithoutAnOrganizationOrGrantEvent() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        // Explicit time-dependent qualification fixture; no gateway/license evidence is manufactured.
        var deadline=new java.util.concurrent.atomic.AtomicReference<>(Instant.now().plusSeconds(3600));
        var observed=spy(new ModelGrantPolicy(store,json,List.of(binding->Instant.now().isBefore(deadline.get())?List.of():List.of("QUALIFICATION_UNAVAILABLE"))));
        var repository=new NativeModelPermissionRepository(store,json);var service=new NativeModelPermissionService(store,observed,repository);
        var before=service.calculatePending().orElseThrow();long events=count("enterprise_ai_control_outbox");
        clearInvocations(observed);
        assertTrue(service.calculatePending().isEmpty());
        verify(observed,never()).snapshot();verify(observed,never()).snapshot(any(ModelGrantPolicy.Catalog.class));
        assertEquals(1L,count("enterprise_ai_native_permission_batch"));
        deadline.set(Instant.EPOCH);
        try(var worker=new NativeModelPermissionWorker(service)){worker.tick();}
        var expired=repository.latest().orElseThrow();assertNotEquals(before.id(),expired.id());assertEquals(before.source(),expired.source());
        assertTrue(repository.desired(user).orElseThrow().scope().models().isEmpty());
        assertEquals(events,count("enterprise_ai_control_outbox"));assertEquals(events,count("enterprise_ai_native_permission_calculation"));
        assertTrue(service.calculatePending().isEmpty());
        deadline.set(Instant.now().plusSeconds(3600));
        var restarted=new NativeModelPermissionService(store,observed,new NativeModelPermissionRepository(store,json));
        var restored=restarted.calculatePending().orElseThrow();assertEquals(before.source(),restored.source());
        assertEquals(before.digest(),restored.digest());assertNotEquals(before.id(),restored.id());
        assertEquals(List.of("100"),repository.desired(user).orElseThrow().scope().modelIds());
        assertTrue(restarted.calculatePending().isEmpty());assertEquals(3L,count("enterprise_ai_native_permission_batch"));
    }
    @Test void backgroundPollingTreatsNullInvalidAndFailedQualificationSourcesAsDeniedInsteadOfKeepingOldAllows() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        var source=mock(AiModelQualification.class);when(source.blockedReasons(any())).thenReturn(List.of());
        doCallRealMethod().when(source).observeBlockedReasons(any());
        var repository=new NativeModelPermissionRepository(store,json);var service=new NativeModelPermissionService(store,new ModelGrantPolicy(store,json,List.of(source)),repository);
        var initial=service.calculatePending().orElseThrow();
        for(int failure=0;failure<3;failure++){
            if(failure==0)when(source.blockedReasons(any())).thenReturn(null);
            else if(failure==1)when(source.blockedReasons(any())).thenReturn(List.of("invalid-source-code"));
            else doThrow(new IllegalStateException("synthetic authority unavailable")).when(source).blockedReasons(any());
            var denied=service.calculatePending().orElseThrow();assertEquals(initial.source(),denied.source());
            assertTrue(repository.desired(user).orElseThrow().scope().models().isEmpty());assertTrue(service.calculatePending().isEmpty());
            doReturn(List.of()).when(source).blockedReasons(any());
            assertEquals(initial.digest(),service.calculatePending().orElseThrow().digest());
        }
    }
    @Test void eligibilityBaselineTracksUnassignedModelsWithoutRepeatedlyRebuildingTheOrganization() {
        fixtureBinding(100);fixtureBinding(101);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        var valid=new java.util.concurrent.atomic.AtomicBoolean(true);
        var observed=spy(new ModelGrantPolicy(store,json,List.of(binding->!binding.modelId().equals("101") || valid.get()?List.of():List.of("QUALIFICATION_UNAVAILABLE"))));
        var repository=new NativeModelPermissionRepository(store,json);var service=new NativeModelPermissionService(store,observed,repository);
        var initial=service.calculatePending().orElseThrow();valid.set(false);
        var changed=service.calculatePending().orElseThrow();assertNotEquals(initial.id(),changed.id());assertEquals(initial.digest(),changed.digest());
        assertEquals("1",jdbc.queryForObject("select jsonb_array_length(eligible_routes)::text from enterprise_ai_native_permission_batch where id=?::uuid",String.class,changed.id()));
        clearInvocations(observed);
        for(int i=0;i<3;i++)assertTrue(service.calculatePending().isEmpty());
        verify(observed,never()).snapshot();verify(observed,never()).snapshot(any(ModelGrantPolicy.Catalog.class));
        assertEquals(2L,count("enterprise_ai_native_permission_batch"));
    }
    @Test void concurrentBackgroundWorkersPublishOneQualificationLossBatch() throws Exception {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        var valid=new java.util.concurrent.atomic.AtomicBoolean(true);
        var currentPolicy=new ModelGrantPolicy(store,json,List.of(binding->valid.get()?List.of():List.of("QUALIFICATION_UNAVAILABLE")));
        var repository=new NativeModelPermissionRepository(store,json);var service=new NativeModelPermissionService(store,currentPolicy,repository);
        var before=service.calculatePending().orElseThrow();valid.set(false);
        var start=new java.util.concurrent.CountDownLatch(1);
        var attempts=java.util.stream.IntStream.range(0,3).mapToObj(i->CompletableFuture.supplyAsync(()->{
            try{if(!start.await(10,java.util.concurrent.TimeUnit.SECONDS))throw new AssertionError("start timeout");}
            catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new AssertionError(interrupted);}
            return service.calculatePending();
        })).toList();start.countDown();
        int winners=0;for(var attempt:attempts)if(attempt.get(20,java.util.concurrent.TimeUnit.SECONDS).isPresent())winners++;
        assertEquals(1,winners);assertEquals(2L,count("enterprise_ai_native_permission_batch"));
        assertEquals(before.source(),repository.latest().orElseThrow().source());assertTrue(repository.desired(user).orElseThrow().scope().models().isEmpty());
    }
    @Test void eligibilityBaselineAndScopesRejectMutationAndRoutesOutsideTheCalculatedUniverse() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        var service=new NativeModelPermissionService(store,policy,new NativeModelPermissionRepository(store,json));var original=service.calculatePending().orElseThrow();
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_native_permission_batch set eligible_routes='[]'::jsonb where id=?::uuid",original.id()));
        for(String routes:List.of("null","{}","[{}]","[{\"modelId\":\"100\",\"modelRevision\":\"1\",\"priceRevision\":\"2\"}]",
            "[{\"modelId\":\"100\",\"modelRevision\":\"1\",\"priceRevision\":\"1\"},{\"modelId\":\"100\",\"modelRevision\":\"1\",\"priceRevision\":\"1\"}]"))
            assertThrows(org.springframework.dao.DataAccessException.class,()->store.tx(()->{
                jdbc.update("insert into enterprise_ai_native_permission_batch(id,control_version,policy_epoch,organization_version,digest,scope_count,eligible_routes) select ?::uuid,version,policy_epoch,organization_version,repeat('a',64),1,?::jsonb from enterprise_ai_control_state where instance_id=1",command(),routes);return null;
            }));
        assertThrows(org.springframework.dao.DataAccessException.class,()->store.tx(()->{
            String id=command();jdbc.update("insert into enterprise_ai_native_permission_batch(id,control_version,policy_epoch,organization_version,digest,scope_count,eligible_routes) select ?::uuid,version,policy_epoch,organization_version,repeat('a',64),1,'[]'::jsonb from enterprise_ai_control_state where instance_id=1",id);
            jdbc.update("insert into enterprise_ai_native_permission_scope(batch_id,subject_type,subject_id,removed,models) select ?::uuid,'ENTERPRISE',1,false,models from enterprise_ai_native_permission_scope where batch_id=?::uuid and subject_type='ENTERPRISE'",id,original.id());return null;
        }));
        assertEquals(1L,count("enterprise_ai_native_permission_batch"));
    }
    @Test void organizationEventsRecalculateMovedAndDisabledUsers() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());save(department,AllowMode.INHERIT,List.of(),List.of("100"));
        var repository=new NativeModelPermissionRepository(store,json);var service=new NativeModelPermissionService(store,policy,repository);service.recalculate();
        assertTrue(repository.desired(user).orElseThrow().scope().models().isEmpty());
        store.tx(()->{store.lockInstance();jdbc.update("update sys_user set dept_id=12 where user_id=2");store.bumpOrgVersion();return null;});
        service.calculatePending().orElseThrow();assertEquals(List.of("100"),repository.desired(user).orElseThrow().scope().modelIds());
        store.tx(()->{store.lockInstance();jdbc.update("update sys_user set account_status='DISABLED' where user_id=2");store.bumpOrgVersion();return null;});
        service.calculatePending().orElseThrow();assertTrue(repository.desired(user).orElseThrow().scope().models().isEmpty());
        assertFalse(repository.desired(user).orElseThrow().removed());
    }
    @Test void concurrentCalculationWorkersPublishOneCompleteBatch() throws Exception {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        var repository=new NativeModelPermissionRepository(store,json);var observed=spy(policy);
        var service=new NativeModelPermissionService(store,observed,repository);
        var ready=new java.util.concurrent.CountDownLatch(2);var start=new java.util.concurrent.CountDownLatch(1);
        var attempts=new ArrayList<CompletableFuture<Optional<NativeModelPermissionRepository.Projection>>>();
        for(int i=0;i<2;i++)attempts.add(CompletableFuture.supplyAsync(()->{
            ready.countDown();try{if(!start.await(10,java.util.concurrent.TimeUnit.SECONDS))throw new AssertionError("start timeout");}
            catch(InterruptedException failure){Thread.currentThread().interrupt();throw new AssertionError(failure);}
            return service.calculatePending();
        }));
        assertTrue(ready.await(10,java.util.concurrent.TimeUnit.SECONDS));start.countDown();
        int winners=0;for(var attempt:attempts)if(attempt.get(20,java.util.concurrent.TimeUnit.SECONDS).isPresent())winners++;
        assertEquals(1,winners);verify(observed,times(1)).snapshot(any(ModelGrantPolicy.Catalog.class));assertEquals(1L,count("enterprise_ai_native_permission_batch"));
        assertEquals(count("enterprise_ai_control_outbox"),count("enterprise_ai_native_permission_calculation"));
        assertEquals(8,repository.latest().orElseThrow().entries().size());
    }
    @Test void receiptFailureRollsBackHeadAndScopesBeforeRetry() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        var repository=new NativeModelPermissionRepository(store,json);var service=new NativeModelPermissionService(store,policy,repository);
        jdbc.execute("create function fixture_permission_receipt_fail() returns trigger language plpgsql as $$ begin raise exception 'synthetic late receipt failure'; end $$");
        jdbc.execute("create trigger fixture_permission_receipt_fail before insert on enterprise_ai_native_permission_calculation for each row execute function fixture_permission_receipt_fail()");
        try{
            assertThrows(org.springframework.dao.DataAccessException.class,service::calculatePending);
            for(String table:List.of("enterprise_ai_native_permission_batch","enterprise_ai_native_permission_scope","enterprise_ai_native_permission_head","enterprise_ai_native_permission_calculation"))assertEquals(0L,count(table),table);
        }finally{jdbc.execute("drop trigger fixture_permission_receipt_fail on enterprise_ai_native_permission_calculation");jdbc.execute("drop function fixture_permission_receipt_fail()");}
        assertTrue(service.calculatePending().isPresent());assertEquals(1L,count("enterprise_ai_native_permission_batch"));
        assertEquals(count("enterprise_ai_control_outbox"),count("enterprise_ai_native_permission_calculation"));
    }
    @Test void firstCalculationIncludesRetainedNativeSubjectsMissingFromTheCurrentDirectory() {
        // Unverified original mapping fixtures exercise target discovery, not native Key enforcement or provision completion.
        var subjects=new org.dromara.web.enterprise.gateway.NativeSubjectService(store,json,null);
        var organization=subjects.plan(actor,command(),NativeV1Contracts.Subject.ORGANIZATION,1,new java.math.BigDecimal("1"),"映射目标夹具");
        jdbc.update("""
            insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,initial_reset_at)
            values(?::uuid,'USER',777,'dw-removed-user',?,(date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai')
            """,command(),organization.nativeId());
        var repository=new NativeModelPermissionRepository(store,json);new NativeModelPermissionService(store,policy,repository).calculatePending().orElseThrow();
        var missing=repository.desired(new Subject(SubjectType.USER,"777")).orElseThrow();
        assertTrue(missing.removed());assertTrue(missing.scope().models().isEmpty());assertEquals("PENDING",missing.nativeState());
    }
    @Test void projectionDatabaseRejectsMutationAppendAndPartialPublication() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());
        var repository=new NativeModelPermissionRepository(store,json);var service=new NativeModelPermissionService(store,policy,repository);var projected=service.recalculate();
        for(String sql:List.of("update enterprise_ai_native_permission_batch set digest=repeat('b',64)",
            "delete from enterprise_ai_native_permission_scope", "delete from enterprise_ai_native_permission_calculation",
            "delete from enterprise_ai_native_permission_head",
            "insert into enterprise_ai_native_permission_scope(batch_id,subject_type,subject_id,removed,models) values('"+projected.id()+"','USER',999,true,'[]')"))
            assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.execute(sql),sql);
        long batches=count("enterprise_ai_native_permission_batch");
        assertThrows(org.springframework.dao.DataAccessException.class,()->store.tx(()->{
            String id=command();jdbc.update("insert into enterprise_ai_native_permission_batch(id,control_version,policy_epoch,organization_version,digest,scope_count,eligible_routes) select ?::uuid,version,policy_epoch,organization_version,repeat('a',64),1,'[]'::jsonb from enterprise_ai_control_state where instance_id=1",id);
            jdbc.update("update enterprise_ai_native_permission_head set batch_id=?::uuid where instance_id=1",id);return null;
        }));
        assertEquals(batches,count("enterprise_ai_native_permission_batch"));assertEquals(projected,repository.latest().orElseThrow());
    }
    private void seedOperation(String id,String origin,long modelId,String kind,String phase) {
        String target=Long.toString(modelId);
        var intent=new AiOperationService.Intent("20",target,"1","1",null,"1",null,id,"1");
        String command=command();store.command(actor,command,"AI_NATIVE_"+kind,target,json.map(intent),()->{
            jdbc.update("insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,kind,target_type,target_id,state,phase,desired_revision,intent,execution_backend) values (?::uuid,?,1,'fixture.admin',1,?::uuid,?,'MODEL',?,'RUNNING',?,1,?::jsonb,'LITELLM_DB_API')",id,command,origin,kind,modelId,phase,json.write(intent));
            // Persisted unqualified metadata only, matching NativeModelCheckIntentIT's read/control fixture.
            // The local seed bypasses eligibility guards; all tested control/lease operations run with guards restored.
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("""
                insert into enterprise_ai_native_model_check_intent(operation_id,check_id,origin_command_id,actor_id,
                  model_id,model_revision,price_revision,expected_model_version,deployment_id,config_digest,effective_cost_digest,
                  suite_id,suite_version,diagnostic_organization_id,diagnostic_user_id,diagnostic_team_id,ancestry_tags,
                  organization_version,policy_epoch,max_calls,max_budget,expires_at,diagnostic_protocol)
                select ?::uuid,?::uuid,?,1,n.model_id,n.model_revision,n.price_revision,m.version,n.deployment_id,r.config_digest,n.effective_cost_digest,
                  'main-client-appserver','1','fixture-org','fixture-user','fixture-team','["fixture-root"]'::jsonb,
                  1,1,7,1.00,clock_timestamp()+interval '120 seconds','CHAT'
                from enterprise_ai_native_model_revision n join enterprise_ai_model_revision r
                  on (r.model_id,r.revision)=(n.model_id,n.model_revision)
                join enterprise_ai_model m on m.id=n.model_id
                where (n.model_id,n.model_revision,n.price_revision)=(?,1,1)
                """,id,id,command,modelId);
            jdbc.execute("set local session_replication_role=origin");
            jdbc.update("insert into enterprise_ai_integration_outbox(id,operation_id,aggregate_version,event_type) values (?::uuid,?::uuid,1,'EXECUTE')",command(),id);
            return Map.of("operationId",id);
        });
    }
    private void fixtureBinding(long id) {
        if(fixtureCredential==null) fixtureCredential=providerCredential();
        store.tx(()->{
            var mapping=new ModelRevisionSnapshot(String.valueOf(id),"1","20","1",null,"fixture-model","v1",List.of("TEXT"),100L,50L,List.of(),"a".repeat(64),List.of(),null);
            var price=Map.of("missingFields",List.of());
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values (?,?,'model')",id,"model-"+id);
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values (?,1,20,1,?,?::jsonb)",id,"a".repeat(64),json.write(mapping));
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values (?,?,1,1,'CNY','2020-01-01',?::jsonb,'LITELLM_NATIVE')",id+1000,id,json.write(price));
            jdbc.update("insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency) values (?,1,1,?::uuid,?,'synthetic-grant-fixture','1',repeat('c',64),repeat('d',64),'{\"input_cost_per_token\":0.000001}'::jsonb,'CNY')",id,command(),"dw-model-"+id+"-r1-p1");
            new NativeModelCredentialReferences(store).bind(id,1,1,fixtureCredential);
            jdbc.update("update enterprise_ai_model set enabled=true,active_revision=1,active_price_revision=1 where id=?",id);return null;
        });
    }
    /** Local synthetic ACKs support grant arithmetic only; they do not establish online qualification. */
    private NativeCredentialApiAdapter.Reference providerCredential() {
        store.tx(()->{jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'local native binding fixture',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v1')");return null;});
        String origin=command();jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,repeat('a',64),1,1,now()+interval '8 hours',now())",origin);
        var sessions=spy(new EnterpriseSessions(store));doReturn(actor).when(sessions).requireAiOrigin(1,1,origin);
        var nativeApi=mock(NativeCredentialApiAdapter.class);var beans=new DefaultListableBeanFactory();beans.registerSingleton("nativeCredentialApi",nativeApi);
        when(nativeApi.createApiKey(any(),any())).thenAnswer(call->new NativeCredentialApiAdapter.WriteAcknowledgement(call.getArgument(0),Instant.now()));
        var repository=new NativeCredentialIntentRepository(store,json);
        var nativeOperations=new AiOperationService(store,sessions,json,List.of(new NativeProviderCredentialHandler(repository,beans.getBeanProvider(NativeCredentialApiAdapter.class))));
        var digest=new CommandDigest(JSON,"key","key:"+Base64.getEncoder().encodeToString(new byte[32]));
        var credentialImpacts=new AiImpactService(store,json,digest,List.of(new ProviderCredentialImpactSource(store,json,new AiCatalogPolicy("api.provider.test","CNY"),new NativeProviderCredentialQueryService(store))));
        var credentials=new NativeProviderCredentialService(store,json,sessions,credentialImpacts,nativeOperations,new NativeSecretContentHmac("fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])),repository,beans.getBeanProvider(NativeCredentialApiAdapter.class),new org.dromara.web.enterprise.credential.NativeProviderIo(store));
        var preview=credentialImpacts.preview(actor,json.read(json.write(Map.of("action","CREDENTIAL_REPLACE","targetId","20","expectedVersion","1","proposed",Map.of("fields",List.of(Map.of("name","apiKey","action","REPLACE"))))),PreviewRequest.class));
        var receipt=credentials.replace(actor,origin,"20",new NativeProviderCredentialContracts.Replace(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,command(),"合成原生授权算术凭据","1",null,preview.previewId(),List.of(new NativeProviderCredentialContracts.Field("apiKey",FieldAction.REPLACE,"synthetic-grant-key".toCharArray()))));
        try(var worker=new AiOperationWorker(nativeOperations)) {for(int i=0;i<4;i++){var work=nativeOperations.claim(UUID.randomUUID());if(work.isPresent())worker.process(work.get());}}
        assertNotNull(repository.get(receipt.operationId()).writeAckAt());
        jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=20");
        return repository.get(receipt.operationId()).reference();
    }
    private GrantPreview preview(Subject subject,AllowMode mode,List<String> allows,List<String> denies) {return grants.preview(actor,new GrantPreviewRequest(subject.type(),subject.id(),grants.get(actor,subject.type().name(),subject.id()).version(),mode,allows,denies));}
    private GrantView save(Subject subject,AllowMode mode,List<String> allows,List<String> denies) {return saveWith(subject,preview(subject,mode,allows,denies),allows,denies,mode,command());}
    private GrantView saveWith(Subject subject,GrantPreview preview,List<String> allows,List<String> denies,AllowMode mode,String command) {return grants.save(actor,subject.type().name(),subject.id(),new SaveGrant(command,"授权",preview.before().version(),preview.previewId(),mode,allows,denies));}
    private long count(String table) {return jdbc.queryForObject("select count(*) from "+table,Long.class);}
    private static String command() {return UUID.randomUUID().toString();}
    private static void assertCode(String code,org.junit.jupiter.api.function.Executable work) {assertEquals(code,assertThrows(EnterpriseException.class,work).code());}
}

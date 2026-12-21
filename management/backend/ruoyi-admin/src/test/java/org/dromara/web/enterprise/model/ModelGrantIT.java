package org.dromara.web.enterprise.model;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiContracts.FieldAction;
import org.dromara.web.enterprise.integration.AiContracts.PreviewRequest;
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
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;
import static org.dromara.web.enterprise.model.AiCatalogContracts.*;

/** Existing grant records and runtime policy over PostgreSQL. */
@Tag("integration")
@Testcontainers
class ModelGrantIT {
    private static final String PASSWORD=UUID.randomUUID().toString();private static final JsonMapper JSON=JsonMapper.builder().build();
    private final AiJson json=new AiJson(JSON);private final EnterpriseActor actor=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private JdbcTemplate jdbc;private EnterpriseStore store;private AiControlService control;private ModelGrantPolicy policy;private ModelControlImpactSource source;
    private NativeCredentialApiAdapter.Reference fixtureCredential;
    private AiImpactService impacts;private ModelGrantService grants;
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
        jdbc.update("update enterprise_ai_control_state set version=1,policy_epoch=1,catalog_version=1,organization_version=1,catalog_owner='JAVA' where instance_id=1");
        jdbc.update("insert into enterprise_ai_model_default(instance_id) values (1)");
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values (9,0,'0','根部门','root'),(10,9,'0,9','父部门','parent'),(11,10,'0,9,10','子部门','child'),(12,9,'0,9','其他部门','other')");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,dept_id,account_status) values (1,'fixture.admin','管理员',9,'ACTIVE'),(2,'fixture.user','用户甲',11,'ACTIVE'),(3,'fixture.other','用户乙',10,'ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        var digest=new CommandDigest(JSON,"key","key:"+Base64.getEncoder().encodeToString(new byte[32]));store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),digest);control=new AiControlService(jdbc);store.setOrganizationListeners(List.of(control));
        policy=new ModelGrantPolicy(store,json,List.of(binding->List.of()));source=new ModelControlImpactSource(store,json,policy);
        impacts=new AiImpactService(store,json,digest,List.of(source));
        grants=new ModelGrantService(store,json,policy,impacts,control,source);
        fixtureCredential=null;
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
        fixtureBinding(100);var root=grant("ENTERPRISE","1");assertEquals("0",root.version());assertEquals(AllowMode.EXPLICIT,root.allowMode());assertTrue(root.effectiveModelIds().isEmpty());
        assertEquals(AllowMode.INHERIT,grant("USER","2").allowMode());assertCode("NOT_FOUND",()->grant("USER","999"));
        assertCode("VALIDATION_ERROR",()->grant("ENTERPRISE","2"));
        var failClosed=new ModelGrantPolicy(store,json,List.of());assertTrue(store.tx(()->failClosed.snapshot().universe().get("100").stream().anyMatch(reason->reason.code().equals("QUALIFICATION_NOT_CONNECTED"))));
    }
    @Test void persistedIntersectionDenialAndExplicitEmptyHaveRealOriginReasons() {
        fixtureBinding(100);fixtureBinding(101);save(enterprise,AllowMode.EXPLICIT,List.of("101","100"),List.of());save(department,AllowMode.EXPLICIT,List.of("100"),List.of());
        assertEquals(List.of("100"),grant("USER","2").effectiveModelIds());
        save(child,AllowMode.INHERIT,List.of(),List.of("100"));var denied=grant("USER","2");assertTrue(denied.effectiveModelIds().isEmpty());
        assertTrue(denied.denied().stream().filter(item->item.modelId().equals("100")).findFirst().orElseThrow().reasons().contains(new DenialReason("DENIED_BY_SUBJECT","DEPARTMENT","11")));
        save(child,AllowMode.EXPLICIT,List.of(),List.of());assertTrue(grant("USER","2").effectiveModelIds().isEmpty());
        assertEquals(List.of("0","1","1","2"),grant("USER","2").ancestorVersions().stream().sorted().toList());
    }
    @Test void existingChildAllowsBecomeEffectiveAgainWhenParentAuthorityReturns() {
        fixtureBinding(100);fixtureBinding(101);
        save(enterprise,AllowMode.EXPLICIT,List.of("100","101"),List.of());
        save(department,AllowMode.EXPLICIT,List.of("100"),List.of());
        var preview=impacts.preview(actor,ModelGrantService.defaultPreview("1","100"));
        grants.saveDefault(actor,new SaveDefault(command(),"设默认","1","100",preview.previewId()));
        save(enterprise,AllowMode.EXPLICIT,List.of("101"),List.of());
        assertEquals(List.of("100"),grant("DEPARTMENT","10").allowModelIds());
        assertTrue(grant("USER","2").effectiveModelIds().isEmpty());
        save(enterprise,AllowMode.EXPLICIT,List.of("100","101"),List.of());
        assertEquals(List.of("100"),grant("USER","2").effectiveModelIds());
        assertEquals("100",grants.getDefault(actor).modelId());
    }
    @Test void dbRejectsOverlapInheritanceAllowsAndNonexistentSubjectsAndPolicyRecomputesMovedUsers() {
        fixtureBinding(100);save(enterprise,AllowMode.EXPLICIT,List.of("100"),List.of());save(department,AllowMode.INHERIT,List.of(),List.of("100"));assertTrue(grant("USER","2").effectiveModelIds().isEmpty());
        store.tx(()->{store.lockInstance();jdbc.update("update sys_user set dept_id=12 where user_id=2");store.bumpOrgVersion();return null;});
        assertEquals(List.of("100"),grant("USER","2").effectiveModelIds());assertEquals("2",grant("USER","2").organizationVersion());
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
        var organization=org.dromara.web.enterprise.gateway.NativeSubjectFixture.pending(store,subjects,NativeV1Contracts.Subject.ORGANIZATION,1,new java.math.BigDecimal("1"));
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
        var credentialImpacts=new AiImpactService(store,json,digest,List.of(new ProviderCredentialImpactSource(store,json,new AiCatalogPolicy("CNY"),new NativeProviderCredentialQueryService(store))));
        var credentials=new HistoricalNativeProviderCredentialServiceFixture(store,json,sessions,credentialImpacts,nativeOperations,new NativeSecretContentHmac("fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])),repository,beans.getBeanProvider(NativeCredentialApiAdapter.class));
        var preview=credentialImpacts.preview(actor,json.read(json.write(Map.of("action","CREDENTIAL_REPLACE","targetId","20","expectedVersion","1","proposed",Map.of("fields",List.of(Map.of("name","apiKey","action","REPLACE"))))),PreviewRequest.class));
        var receipt=credentials.replace(actor,origin,"20",new NativeProviderCredentialContracts.Replace(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,command(),"合成原生授权算术凭据","1",null,preview.previewId(),List.of(new NativeProviderCredentialContracts.Field("apiKey",FieldAction.REPLACE,"synthetic-grant-key".toCharArray()))));
        try(var worker=new AiOperationWorker(nativeOperations)) {for(int i=0;i<4;i++){var work=nativeOperations.claim(UUID.randomUUID());if(work.isPresent())worker.process(work.get());}}
        assertNotNull(repository.get(receipt.operationId()).writeAckAt());
        jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=20");
        return repository.get(receipt.operationId()).reference();
    }
    private record Grant(AllowMode allowMode, List<String> allowModelIds, String version, List<String> ancestorVersions,
        List<String> effectiveModelIds, List<Denied> denied, String organizationVersion) { }

    private Grant grant(String type,String id) {
        return store.readSnapshot(() -> {
            var subject = ModelGrantPolicy.subject(type,id);
            var snapshot = policy.snapshot();
            var own = snapshot.grant(subject);
            var effective = snapshot.effective(subject);
            var ancestors = snapshot.chain(subject).stream().filter(value -> !subject.equals(value))
                .map(value -> snapshot.grant(value).version()).toList();
            return new Grant(own.mode(), own.allow(), own.version(), ancestors, effective.effective(), effective.denied(),
                snapshot.organizationVersion());
        });
    }

    private void save(Subject subject,AllowMode mode,List<String> allows,List<String> denies) {
        ExistingModelGrantFixture.seed(store,control,subject,mode,allows,denies);
    }
    private long count(String table) {return jdbc.queryForObject("select count(*) from "+table,Long.class);}
    private static String command() {return UUID.randomUUID().toString();}
    private static void assertCode(String code,org.junit.jupiter.api.function.Executable work) {assertEquals(code,assertThrows(EnterpriseException.class,work).code());}
}

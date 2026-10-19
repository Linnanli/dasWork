package org.dromara.web.enterprise.deployment;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.dao.DataAccessException;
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
import java.util.concurrent.*;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.*;
import static org.dromara.web.enterprise.deployment.ResourceReferenceService.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real PG authority tests. Physical deletion and authenticated executor observations are separate T08 deliverables. */
@Tag("integration")
@Testcontainers
class ResourceAuthorityIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    private static final JsonMapper JSON=JsonMapper.builder().build();
    @TempDir Path temporary;
    private JdbcTemplate jdbc;
    private EnterpriseStore store;
    private DeploymentLeaseService leases;
    private ResourceReferenceService resources;
    private CredentialMetadataRepository metadata;
    private String operation;
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","resource_test").withEnv("POSTGRES_USER","resource_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeAll static void context() {
        var beans=new DefaultListableBeanFactory(); beans.registerSingleton("jsonMapper",JSON); new SpringUtil().postProcessBeanFactory(beans);
    }
    @BeforeEach void setup() {
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/resource_test","resource_test",PASSWORD);
        jdbc=new JdbcTemplate(source);
        jdbc.execute("truncate enterprise_ai_deployment_environment,enterprise_ai_provider,enterprise_ai_origin_session,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user restart identity cascade");
        jdbc.update("update enterprise_ai_control_state set catalog_version=1 where instance_id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values (1,'fixture.admin','管理员','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),new CommandDigest(JSON,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        var json=new AiJson(JSON); metadata=new CredentialMetadataRepository(jdbc,json); leases=new DeploymentLeaseService(store,json);
        resources=new ResourceReferenceService(store,leases,metadata); operation=operation("RESOURCE_CLEANUP","CLEANUP");
        store.tx(()-> {leases.register(new Environment("isolated",Purpose.BUSINESS,2,5)); return null;});
    }

    @Test void environmentSerializesWritersAndRenewalUsesOriginalFenceAndSequence() {
        Lease first=claim(operation,"worker-a");
        assertEquals(first,store.tx(()->leases.claim("isolated",operation,"worker-a",first.stepId()).orElseThrow()));
        assertTrue(store.tx(()->leases.claim("isolated",operation,"worker-b",UUID.randomUUID().toString()).isEmpty()));
        Lease renewed=store.tx(()->leases.renew(first)); assertEquals(first.fence(),renewed.fence()); assertEquals(2,renewed.sequence());
        assertCode("DEPLOYMENT_FENCE_STALE",()->store.tx(()->leases.renew(first)));
        store.tx(()-> {leases.release(renewed); return null;});
        Lease next=claim(operation,"worker-b"); assertEquals(first.fence()+1,next.fence());
        assertCode("DEPLOYMENT_FENCE_STALE",()->store.tx(()-> {leases.requireCurrent(first); return null;}));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_deployment_environment set fence=0 where id='isolated'"));
        assertCode("ENVIRONMENT_CONFIGURATION_CONFLICT",()->store.tx(()-> {leases.register(new Environment("isolated",Purpose.DIAGNOSTIC,2,5)); return null;}));
    }
    @Test void expiredLeaseCannotRenewAndRestartGetsHigherFence() {
        Lease expired=claim(operation,"worker-a"); jdbc.execute("select pg_sleep(5.1)");
        assertCode("DEPLOYMENT_FENCE_STALE",()->store.tx(()->leases.renew(expired)));
        var restarted=new DeploymentLeaseService(store,new AiJson(JSON));
        Lease next=store.tx(()->restarted.claim("isolated",operation,"worker-b",UUID.randomUUID().toString()).orElseThrow());
        assertTrue(next.fence()>expired.fence()); assertEquals("EXPIRED",jdbc.queryForObject("select state from enterprise_ai_deployment_claim where id=?::uuid",String.class,expired.id()));
    }

    @ParameterizedTest @EnumSource(OwnerType.class)
    void everyOwnerKindAndUnknownDependencyBlocksDeletionUntilExplicitlyReleased(OwnerType type) {
        Resource resource=resource("route-1"); register(resource); Owner owner=new Owner(type,"owner",operation);
        store.tx(()-> {resources.add(resource,owner,ReferenceState.LIVE); resources.add(resource,owner,ReferenceState.LIVE); return null;});
        Lease lease=claim(operation,"worker");
        assertCode("RESOURCE_REFERENCED",()->store.tx(()->resources.reserve(resource,lease,UUID.randomUUID().toString())));
        store.tx(()-> {resources.change(resource,owner,ReferenceState.UNKNOWN); return null;});
        assertCode("RESOURCE_REFERENCED",()->store.tx(()->resources.reserve(resource,lease,UUID.randomUUID().toString())));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_resource_reference"));
        store.tx(()-> {resources.change(resource,owner,ReferenceState.RELEASED); return null;});
        assertCode("DEPLOYMENT_STEP_CONFLICT",()->store.tx(()-> {resources.add(resource,owner,ReferenceState.LIVE); return null;}));
        DeletePermit reserved=store.tx(()->resources.reserve(resource,lease,UUID.randomUUID().toString())); assertEquals(CleanupState.RESERVED,reserved.state());
    }

    @Test void queuedRollbackTakesOverReservationAndRejectsEveryLateDeletePermit() {
        Resource resource=resource("route-1"); register(resource); Lease lease=claim(operation,"cleanup-worker"); String step=UUID.randomUUID().toString();
        DeletePermit old=store.tx(()->resources.reserve(resource,lease,step)); String takeover=operation("MODEL_CHECK","CHECK_DEPLOYING");
        store.tx(()-> {resources.add(resource,new Owner(OwnerType.QUEUED,"rollback",takeover),ReferenceState.LIVE); return null;});
        DeletePermit skipped=store.tx(()->resources.reserve(resource,lease,step)); assertEquals(CleanupState.SKIPPED_REFERENCED,skipped.state());
        assertEquals(takeover,jdbc.queryForObject("select takeover_operation_id::text from enterprise_ai_resource_cleanup_claim where id=?::uuid",String.class,old.id()));
        assertCode("DEPLOYMENT_FENCE_STALE",()->store.tx(()->resources.begin(old,lease)));
        assertCode("DEPLOYMENT_FENCE_STALE",()->store.tx(()-> {resources.confirmAbsent(old,lease); return null;}));
        assertEquals("PRESENT",state(resource)); assertEquals(1,resources.references(resource).size());
    }

    @Test void executingUnknownDeletionSurvivesSlotReleaseAndRequiresOriginalIntentReconciliation() {
        Resource resource=resource("route-1"); register(resource); Lease first=claim(operation,"worker-a"); String step=UUID.randomUUID().toString();
        DeletePermit reserved=store.tx(()->resources.reserve(resource,first,step)); DeletePermit executing=store.tx(()->resources.begin(reserved,first));
        DeletePermit unknown=store.tx(()->resources.unknown(executing,first)); assertEquals(unknown,store.tx(()->resources.unknown(executing,first)));
        assertCode("RESOURCE_DELETION_IN_PROGRESS",()->store.tx(()-> {resources.add(resource,new Owner(OwnerType.ACTIVE,"new-owner",null),ReferenceState.LIVE); return null;}));
        assertThrows(DataAccessException.class,()->rawReference(resource,"late-raw"));
        store.tx(()-> {leases.release(first); return null;}); Lease successor=claim(operation,"worker-b");
        var restarted=new ResourceReferenceService(store,leases,metadata); DeletePermit rebound=store.tx(()->restarted.reserve(resource,successor,step));
        assertEquals(unknown.id(),rebound.id()); assertEquals(CleanupState.UNKNOWN,rebound.state()); assertTrue(rebound.fence()>unknown.fence());
        assertCode("DEPLOYMENT_FENCE_STALE",()->store.tx(()-> {resources.confirmAbsent(unknown,first); return null;}));
        store.tx(()-> {restarted.confirmAbsent(rebound,successor); restarted.confirmAbsent(rebound,successor); return null;});
        assertEquals("DELETED",state(resource));
        assertCode("RESOURCE_DELETION_IN_PROGRESS",()->store.tx(()-> {resources.add(resource,new Owner(OwnerType.ACTIVE,"new-owner",null),ReferenceState.LIVE); return null;}));
    }

    @Test void sameResourceNameWithNewIncarnationNeverReceivesOldDeletionOrOldOwnership() {
        Resource old=resource("shared-process"),replacement=resource("shared-process"); register(old); register(replacement);
        store.tx(()-> {resources.add(replacement,new Owner(OwnerType.ACTIVE,"model-b",null),ReferenceState.LIVE); return null;});
        Lease lease=claim(operation,"worker"); DeletePermit reserved=store.tx(()->resources.reserve(old,lease,UUID.randomUUID().toString()));
        DeletePermit started=store.tx(()->resources.begin(reserved,lease));
        store.tx(()-> {resources.confirmAbsent(started,lease); return null;});
        assertEquals("DELETED",state(old)); assertEquals("PRESENT",state(replacement)); assertEquals(1,resources.references(replacement).size());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_deployment_resource set incarnation=?::uuid where resource_id='shared-process'",UUID.randomUUID().toString()));
    }

    @Test void reservationAndRacingReferenceUseSameLockBeforeAnyExternalDelete() throws Exception {
        Resource resource=resource("route-1"); register(resource); Lease lease=claim(operation,"worker");
        var held=new CountDownLatch(1); var commit=new CountDownLatch(1);
        try(var executor=Executors.newFixedThreadPool(2)) {
            Future<DeletePermit> deletion=executor.submit(()->store.tx(()-> {
                DeletePermit permit=resources.reserve(resource,lease,UUID.randomUUID().toString()); held.countDown(); await(commit); return permit;
            }));
            assertTrue(held.await(10,TimeUnit.SECONDS));
            Future<?> reference=executor.submit(()->store.tx(()-> {resources.add(resource,new Owner(OwnerType.QUEUED,"new-release",null),ReferenceState.LIVE); return null;}));
            assertThrows(TimeoutException.class,()->reference.get(200,TimeUnit.MILLISECONDS)); commit.countDown();
            DeletePermit old=deletion.get(10,TimeUnit.SECONDS); reference.get(10,TimeUnit.SECONDS);
            assertEquals("SKIPPED_REFERENCED",jdbc.queryForObject("select state from enterprise_ai_resource_cleanup_claim where id=?::uuid",String.class,old.id()));
            assertCode("DEPLOYMENT_FENCE_STALE",()->store.tx(()->resources.begin(old,lease)));
        } finally {commit.countDown();}
    }

    @Test void databaseGuardsRejectRawReferenceAdmissionAndDirectDeletionWithoutPermit() {
        Resource resource=resource("route-1"); register(resource); Lease lease=claim(operation,"worker");
        DeletePermit reserved=store.tx(()->resources.reserve(resource,lease,UUID.randomUUID().toString()));
        assertThrows(DataAccessException.class,()->rawReference(resource,"raw"));
        assertThrows(DataAccessException.class,()->store.tx(()-> {
            jdbc.update("update enterprise_ai_deployment_resource set state='DELETED' where resource_id='route-1'"); return null;
        }));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_resource_cleanup_claim where id=?::uuid",reserved.id()));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_resource_cleanup_claim set incarnation=?::uuid where id=?::uuid",UUID.randomUUID().toString(),reserved.id()));
        assertEquals("PRESENT",state(resource));
    }

    @Test void catalogChangeInvalidatesDeletePermitAndAuditFailureRollsBackReservation() {
        Resource resource=resource("route-1"); register(resource); Lease lease=claim(operation,"worker");
        jdbc.execute("create function reject_deployment_audit() returns trigger language plpgsql as $$ begin raise exception 'injected'; end $$");
        jdbc.execute("create trigger reject_deployment_audit before insert on enterprise_ai_deployment_event for each row execute function reject_deployment_audit()");
        try {assertThrows(DataAccessException.class,()->store.tx(()->resources.reserve(resource,lease,UUID.randomUUID().toString())));}
        finally {jdbc.execute("drop trigger reject_deployment_audit on enterprise_ai_deployment_event"); jdbc.execute("drop function reject_deployment_audit()");}
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_resource_cleanup_claim",Long.class));
        DeletePermit old=store.tx(()->resources.reserve(resource,lease,UUID.randomUUID().toString()));
        jdbc.update("update enterprise_ai_control_state set catalog_version=catalog_version+1 where instance_id=1");
        assertCode("DEPLOYMENT_STEP_CONFLICT",()->store.tx(()->resources.begin(old,lease))); assertEquals("PRESENT",state(resource));
        DeletePermit fresh=store.tx(()->resources.reserve(resource,lease,UUID.randomUUID().toString()));
        assertNotEquals(old.id(),fresh.id()); assertEquals(2,fresh.catalogVersion());
        assertEquals("SUPERSEDED",jdbc.queryForObject("select state from enterprise_ai_resource_cleanup_claim where id=?::uuid",String.class,old.id()));
        assertCode("DEPLOYMENT_FENCE_STALE",()->store.tx(()->resources.begin(old,lease)));
        assertEquals(CleanupState.EXECUTING,store.tx(()->resources.begin(fresh,lease)).state());
    }

    @Test void fixedSecretVersionStaysProtectedUntilExactPhysicalResourceIsConfirmedAbsent() throws Exception {
        var vault=new EncryptedVolumeSecretStore(JSON,temporary.toRealPath().resolve("vault").toString(),"a","a:"+key(1),"f","f:"+key(2));
        store.tx(()-> {jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'fixture',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')"); return null;});
        String command=UUID.randomUUID().toString(),secret="synthetic-resource-secret";
        var staged=vault.stage(new SecretVersionStore.Request(1,1,command,20,null,1,SecretVersionStore.Mutation.REPLACE,
            List.of(new SecretVersionStore.Field("apiKey",SecretVersionStore.Action.REPLACE,secret))));
        store.tx(()-> {metadata.register(staged); metadata.bind(command,operation); metadata.available(staged.secretRef(),operation); return null;});
        Resource resource=resource("route-with-secret");
        store.tx(()-> {resources.register(resource,Kind.ROUTE,List.of(new SecretBinding(20,1))); return null;});
        assertEquals(1,metadata.references(20,1,null).deployments());
        assertCode("REFERENCE_IN_USE",()->store.tx(()->metadata.reserveDestruction(staged.secretRef(),operation)));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_secret_reference set state='RELEASED' where reference_kind='DEPLOYMENT'"));
        Lease lease=claim(operation,"worker"); DeletePermit reserved=store.tx(()->resources.reserve(resource,lease,UUID.randomUUID().toString()));
        DeletePermit started=store.tx(()->resources.begin(reserved,lease));
        assertEquals(1,metadata.references(20,1,null).deployments());
        store.tx(()-> {resources.confirmAbsent(started,lease); return null;}); assertEquals(0,metadata.references(20,1,null).deployments());
        assertFalse(jdbc.queryForObject("select string_agg(details::text,'') from enterprise_ai_deployment_event",String.class).contains(secret));
    }

    @Test void retirementKeepsMappingSecretOwnershipUntilItsExactRegisteredResourceIsDeleted() throws Exception {
        var vault=new EncryptedVolumeSecretStore(JSON,temporary.toRealPath().resolve("retirement-vault").toString(),"a","a:"+key(1),"f","f:"+key(2));
        store.tx(()->{jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'retirement-resource',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')");return null;});
        String command=UUID.randomUUID().toString();
        var staged=vault.stage(new SecretVersionStore.Request(1,1,command,20,null,1,SecretVersionStore.Mutation.REPLACE,
            List.of(new SecretVersionStore.Field("apiKey",SecretVersionStore.Action.REPLACE,"synthetic-retirement-resource-secret"))));
        Resource resource=resource("retirement-route");
        store.tx(()->{metadata.register(staged);metadata.bind(command,operation);metadata.available(staged.secretRef(),operation);
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'retirement-resource','Retirement')");
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,credential_version,config_digest,snapshot) values(100,1,20,1,1,repeat('a',64),'{}')");
            resources.register(resource,Kind.ROUTE,List.of(new SecretBinding(20,1)));
            jdbc.update("insert into enterprise_ai_resource_route(environment_id,resource_id,incarnation,model_id,revision) values(?,?,?::uuid,100,1)",resource.environmentId(),resource.resourceId(),resource.incarnation());return null;});
        var dependencies=new org.dromara.web.enterprise.model.ModelRetirementDependencies(store,new AiJson(JSON));
        assertTrue(dependencies.census(100,1,null).dependencies().stream().anyMatch(d->d.reason().equals("RESOURCE_NOT_DELETED")));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_model_revision set retired_at=now() where model_id=100"));
        assertEquals(1,metadata.references(20,1,null).mappings());assertEquals(1,metadata.references(20,1,null).deployments());
        Lease lease=claim(operation,"retirement-authority-fixture");DeletePermit reserved=store.tx(()->resources.reserve(resource,lease,UUID.randomUUID().toString()));
        DeletePermit started=store.tx(()->resources.begin(reserved,lease));
        // PG owner fixture only; confirmAbsent here is not physical deletion or a T11 business-drain acceptance.
        store.tx(()->{resources.confirmAbsent(started,lease);return null;});dependencies.requireReady(dependencies.census(100,1,null));
        assertEquals(1,metadata.references(20,1,null).mappings());assertEquals(0,metadata.references(20,1,null).deployments());
        jdbc.update("update enterprise_ai_model_revision set retired_at=now() where model_id=100");assertEquals(0,metadata.references(20,1,null).mappings());
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_resource_route where model_id=100",Long.class));
    }
    private Resource resource(String id) {return new Resource("isolated",id,UUID.randomUUID().toString());}
    private void register(Resource resource) {store.tx(()-> {resources.register(resource,Kind.ROUTE,List.of()); return null;});}
    private Lease claim(String operation,String worker) {return store.tx(()->leases.claim("isolated",operation,worker,UUID.randomUUID().toString()).orElseThrow());}
    private String state(Resource resource) {return jdbc.queryForObject("select state from enterprise_ai_deployment_resource where environment_id=? and resource_id=? and incarnation=?::uuid",String.class,resource.environmentId(),resource.resourceId(),resource.incarnation());}
    private void rawReference(Resource resource,String owner) {jdbc.update("insert into enterprise_ai_resource_reference(environment_id,resource_id,incarnation,owner_type,owner_id,catalog_version) values(?,?,?::uuid,'ACTIVE',?,1)",resource.environmentId(),resource.resourceId(),resource.incarnation(),owner);}
    private String operation(String kind,String phase) {
        String operation=UUID.randomUUID().toString(),command=UUID.randomUUID().toString(),session=UUID.randomUUID().toString();
        store.tx(()-> {
            jdbc.update("insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result,command_hash_key_id,hash_algorithm,canonical_version) values(?,1,'AI_FIXTURE','20',repeat('a',64),'{}'::jsonb,'outer','HMAC_SHA256','COMMAND_JSON_V1')",command);
            jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,?,1,1,now()+interval '1 hour',now())",session,UUID.randomUUID().toString().replace("-","")+"a".repeat(32));
            jdbc.update("insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,kind,target_type,target_id,phase,intent) values(?::uuid,?,1,'fixture.admin',1,?::uuid,?,'MODEL',100,?,'{}'::jsonb)",operation,command,session,kind,phase); return null;
        }); return operation;
    }
    private static void await(CountDownLatch latch) {try {assertTrue(latch.await(10,TimeUnit.SECONDS));}catch(InterruptedException failure){throw new IllegalStateException(failure);}}
    private static String key(int value) {byte[] bytes=new byte[32];Arrays.fill(bytes,(byte)value);return Base64.getEncoder().encodeToString(bytes);}
    private static void assertCode(String code,org.junit.jupiter.api.function.Executable action) {assertEquals(code,assertThrows(EnterpriseException.class,action).code());}
}

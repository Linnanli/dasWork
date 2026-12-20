package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.model.*;
import org.dromara.web.enterprise.model.AiGrantContracts.Subject;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.Path;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Historical Java-owned permission snapshots and session commits. The live LiteLLM catalog has a separate HTTP test. */
@Tag("integration") @Testcontainers
class NativeSessionAccessIT {
    private static final String PASSWORD=UUID.randomUUID().toString(),CHANNEL="c".repeat(64);
    private static final JsonMapper MAPPER=JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build();
    private static final AiJson JSON=new AiJson(MAPPER);
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","session_access").withEnv("POSTGRES_USER","session_access").withEnv("POSTGRES_PASSWORD",PASSWORD)
        .withExposedPorts(5432).withLabel("daswork.validation","mig04-session-access-20261031")
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(
            com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private final EnterpriseActor admin=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private final AiGrantContracts.Subject user=ModelGrantPolicy.subject("USER","2");
    private JdbcTemplate jdbc;private EnterpriseStore store;private NativeSessionAccessRepository journal;private NativeSessionKeyRepository keys;
    private NativeV1Contracts.KeyBinding binding;private EnterpriseSessions.DesktopOrigin origin;private LiteLlmAdminAdapter.NativeKey nativeKey;
    private NativeV1AdminAdapter api;private NativeSessionAccessService service;
    private NativeSessionKeyCleanupRepository cleanup;private NativeSessionKeyCleanupService securityCleanup;private GatewayCredentialDeliveryStore copies;
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new cn.hutool.extra.spring.SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void fixture(){
        var data=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/session_access","session_access",PASSWORD);
        jdbc=new JdbcTemplate(data);assertEquals(4,jdbc.queryForObject("select count(*) from enterprise_schema_history where version in ('V051','V052','V053','V054')",Integer.class));
        jdbc.execute("truncate enterprise_ai_mcp_publication,enterprise_ai_session_key,enterprise_ai_desktop_session,enterprise_ai_origin_session,enterprise_ai_native_subject,enterprise_ai_native_permission_batch,enterprise_ai_control_outbox,enterprise_ai_model,enterprise_ai_provider,enterprise_ai_operation,enterprise_ai_impact_preview,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user,sys_dept restart identity cascade");
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','root','ROOT'),(101,100,'0,100','old','OLD'),(102,100,'0,100','new','NEW'),(103,100,'0,100','last','LAST')");
        jdbc.update("update enterprise_instance set state='READY',root_dept_id=100,organization_version=1,version=1 where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,dept_id) values(1,'admin','Admin','ACTIVE',100),(2,'employee','Employee','ACTIVE',101)");
        jdbc.update("insert into sys_user_role select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        jdbc.update("insert into sys_user_role select 2,role_id from sys_role where role_key='EMPLOYEE'");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),new CommandDigest(MAPPER,"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])));
        // A populated pre-cutover catalog retains Java ownership during the database upgrade.
        jdbc.update("update enterprise_ai_control_state set catalog_owner='JAVA' where instance_id=1");
        catalog();
        mapping("ORGANIZATION",1,"dw-org",null);mapping("DEPARTMENT",100,"dw-tag-root","dw-team-root");
        mapping("DEPARTMENT",101,"dw-tag-old","dw-team-old");mapping("DEPARTMENT",102,"dw-tag-new","dw-team-new");mapping("DEPARTMENT",103,"dw-tag-last","dw-team-last");mapping("USER",2,"dw-user",null);
        var resolver=new NativeKeyBindingResolver(store,new NativeSubjectService(store,JSON,mock(NativeV1AdminAdapter.class)));
        binding=resolver.resolve(2);var sessions=new EnterpriseSessions(store);keys=new NativeSessionKeyRepository(store,sessions,JSON);
        String ref=UUID.randomUUID().toString();Instant issued=jdbc.queryForObject("select clock_timestamp()",Timestamp.class).toInstant();
        jdbc.update("insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,credential_generation,purpose,issued_at,expires_at) values(?::uuid,1,?,2,1,0,'NORMAL',?,?)",ref,"b".repeat(64),Timestamp.from(issued),Timestamp.from(issued.plusSeconds(86400)));
        origin=new EnterpriseSessions.DesktopOrigin(ref,jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class),2,1,EnterpriseActor.NORMAL,issued.plusSeconds(86400));
        var original=keys.claim(origin,(o,seconds)->new NativeSessionKeyContract.Specification(o.reference(),seconds,binding,List.of("dw-model-200-r1-p2"))).association().specification();
        nativeKey=new LiteLlmAdminAdapter.NativeKey("a".repeat(64),original.alias(),issued.plusSeconds(86405));keys.observe(ref,nativeKey);
        publish(List.of());journal=new NativeSessionAccessRepository(store,JSON,keys,resolver,new NativeModelPermissionRepository(store,JSON));
        api=mock(NativeV1AdminAdapter.class);
        service=new NativeSessionAccessService(journal,api,true);
        cleanup=new NativeSessionKeyCleanupRepository(store,keys);copies=mock(GatewayCredentialDeliveryStore.class);
        securityCleanup=new NativeSessionKeyCleanupService(cleanup,keys,api,copies, true);
    }
    private void catalog(){
        store.tx(()->{
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(30,'synthetic-session-access',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(30,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.deepseek.com')");
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(200,'synthetic-session-access','会话同步测试模型')");
            var mapping=new AiCatalogContracts.ModelRevisionSnapshot("200","1","30","1",null,"deepseek-flash","fixture-version",List.of("TEXT"),1000L,100L,List.of(),"c".repeat(64),List.of(),null);
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(200,1,30,1,?,?::jsonb)",mapping.configDigest(),JSON.write(mapping));return null;
        });
        var credential=providerCredential();
        var price=new NativeModelCatalogContracts.PriceView(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,"12","200","2","1","CNY","explicit-fixture","1","a".repeat(64),"FIXTURE","b".repeat(64),List.of(),List.of(),Instant.now().minusSeconds(1).toString(),"EXPLICIT_TEST_ONLY",List.of(),null);
        store.tx(()->{
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(12,200,2,1,'CNY',clock_timestamp(),?::jsonb,'LITELLM_NATIVE')",JSON.write(price));
            jdbc.update("insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency) values(200,1,2,?::uuid,'dw-model-200-r1-p2','explicit-fixture','1',repeat('a',64),repeat('b',64),'{\"price\":1}'::jsonb,'CNY')",UUID.randomUUID().toString());
            new NativeModelCredentialReferences(store).bind(200,1,2,credential);
            jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=30");
            jdbc.update("update enterprise_ai_model set enabled=true,active_revision=1,active_price_revision=2 where id=200");return null;
        });
    }
    /** Real credential intent/commit, with an explicitly synthetic original native acknowledgement. */
    private NativeCredentialApiAdapter.Reference providerCredential(){
        String origin=UUID.randomUUID().toString(),key=Base64.getEncoder().encodeToString(new byte[32]);
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,repeat('a',64),1,1,now()+interval '1 hour',now())",origin);
        var sessions=spy(new EnterpriseSessions(store));doReturn(admin).when(sessions).requireAiOrigin(1,1,origin);doReturn(origin).when(sessions).aiOriginReference();
        var providerApi=mock(NativeCredentialApiAdapter.class);when(providerApi.createApiKey(any(),any())).thenAnswer(call->new NativeCredentialApiAdapter.WriteAcknowledgement(call.getArgument(0),Instant.now()));
        when(providerApi.lookup(any())).thenAnswer(call->Optional.of(new NativeCredentialApiAdapter.Observation(call.getArgument(0),List.of("api_key"),Instant.now())));
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("nativeCredentialApi",providerApi);
        var intents=new NativeCredentialIntentRepository(store,JSON);
        var operations=new AiOperationService(store,sessions,JSON,List.of(new NativeProviderCredentialHandler(intents,beans.getBeanProvider(NativeCredentialApiAdapter.class))));
        var digest=new CommandDigest(MAPPER,"outer","outer:"+key);var metadata=new NativeProviderCredentialQueryService(store);
        var impacts=new AiImpactService(store,JSON,digest,List.of(new ProviderCredentialImpactSource(store,JSON,new AiCatalogPolicy("api.deepseek.com","CNY"),metadata)));
        var credentials=new HistoricalNativeProviderCredentialServiceFixture(store,JSON,sessions,impacts,operations,new NativeSecretContentHmac("native-fixture","native-fixture:"+key),intents,beans.getBeanProvider(NativeCredentialApiAdapter.class));
        var preview=impacts.preview(admin,JSON.read(JSON.write(Map.of("action","CREDENTIAL_REPLACE","targetId","30","expectedVersion","1","proposed",Map.of("fields",List.of(Map.of("name","apiKey","action","REPLACE"))))),AiContracts.PreviewRequest.class));
        var accepted=credentials.replace(admin,origin,"30",new NativeProviderCredentialContracts.Replace(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"建立明确的原生凭据测试来源","1",null,preview.previewId(),
            List.of(new NativeProviderCredentialContracts.Field("apiKey",AiContracts.FieldAction.REPLACE,"synthetic-native-key".toCharArray()))));
        try(var worker=new AiOperationWorker(operations)){for(int i=0;i<16;i++){var work=operations.claim(UUID.randomUUID());if(work.isPresent())worker.process(work.get());}}
        var plan=intents.get(accepted.operationId());assertNotNull(plan.writeAckAt(),"Fixture requires the original native write acknowledgement");return plan.reference();
    }
    private void mapping(String type,long subject,String id,String team){
        String ref=UUID.randomUUID().toString();
        jdbc.update("insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,budget_id,team_id,initial_limit,initial_reset_at) values(?::uuid,?,?,?,'dw-org',?,?,?,(date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai')",
            ref,type,subject,id,type.equals("USER")?null:"dw-budget-"+subject,team,type.equals("ORGANIZATION")?100:null);
        var writes=new NativeWriteCoordinator(store);
        var actions=new ArrayList<NativeWriteCoordinator.Action>();if(!type.equals("USER"))actions.add(NativeWriteCoordinator.Action.CREATE_BUDGET);
        actions.add(NativeWriteCoordinator.Action.CREATE_ENTITY);if(type.equals("DEPARTMENT"))actions.add(NativeWriteCoordinator.Action.CREATE_TEAM);
        store.tx(()->{for(var action:actions)writes.plan(ref,action);return null;});
        for(var action:actions)assertEquals(NativeWriteCoordinator.Outcome.OBSERVED,writes.execute(ref,action,()->{}));
        jdbc.update("update enterprise_ai_native_subject set state='VERIFIED',version=version+1,verified_at=clock_timestamp() where id=?::uuid",ref);
    }
    private String publish(List<String> modelIds){
        return publishRoutes(modelIds.stream().map(model->new NativeModelPermissionProjection.Route(model,"1","2")).toList(),
            List.of(new NativeModelPermissionProjection.Route("200","1","2")));
    }
    private String publishRoutes(List<NativeModelPermissionProjection.Route> routes,List<NativeModelPermissionProjection.Route> eligible){
        return publishRoutes(routes, eligible, Map.of());
    }
    private String publishRoutes(List<NativeModelPermissionProjection.Route> routes,List<NativeModelPermissionProjection.Route> eligible,
                                 Map<AiGrantContracts.Subject,List<NativeModelPermissionProjection.Route>> overrides){return store.tx(()->{
        store.lockInstance();String id=UUID.randomUUID().toString();
        var scopes=List.of(ModelGrantPolicy.subject("ENTERPRISE","1"),ModelGrantPolicy.subject("DEPARTMENT","100"),
            ModelGrantPolicy.subject("DEPARTMENT","101"),ModelGrantPolicy.subject("DEPARTMENT","102"),ModelGrantPolicy.subject("DEPARTMENT","103"),user);
        var current=jdbc.queryForMap("select version,policy_epoch,organization_version from enterprise_ai_control_state where instance_id=1");
        jdbc.update("insert into enterprise_ai_native_permission_batch(id,control_version,policy_epoch,organization_version,digest,scope_count,eligible_routes,catalog_digest) values(?::uuid,?,?,?, ?,?,?::jsonb,?)",id,current.get("version"),current.get("policy_epoch"),current.get("organization_version"),"d".repeat(64),scopes.size(),JSON.write(eligible),"e".repeat(64));
        for(var scope:scopes)
            jdbc.update("insert into enterprise_ai_native_permission_scope(batch_id,subject_type,subject_id,removed,models) values(?::uuid,?,?,false,?::jsonb)",id,scope.type().name(),Long.parseLong(scope.id()),JSON.write(overrides.getOrDefault(scope,routes)));
        jdbc.update("insert into enterprise_ai_native_permission_head(instance_id,batch_id) values(1,?::uuid) on conflict(instance_id) do update set batch_id=excluded.batch_id",id);return id;
    });}
    private void mutate(String sql,Object...args){assertThrows(DataAccessException.class,()->jdbc.update(sql,args));}

    /** Explicit legacy-import fixture. Real business receipt guards; native model management is mocked. */
    private NativeModelPermissionProjection.Route currentConfigurationRoute(){
        String name=jdbc.queryForObject("select native_name from enterprise_ai_native_provider_credential where provider_id=30 order by credential_version desc limit 1",String.class);
        jdbc.update("update enterprise_ai_provider set native_credential_name=? where id=30",name);
        String command=UUID.randomUUID().toString();
        store.command(admin,command,"AI_NATIVE_MODEL_MAPPING_SAVE","200",Map.of("fixture","import existing mapping"),()->{
            jdbc.update("insert into enterprise_ai_native_model_mapping(model_id,model_revision,provider_id,native_credential_name,origin_command_id,actor_id) values(200,1,30,?,?,1)",name,command);
            jdbc.update("update enterprise_ai_model set current_native_mapping_revision=1,version=version+1 where id=200");
            new AiControlService(jdbc).catalogChanged();
            return Map.of("contractVersion",NativeV1Contracts.VERSION,"modelVersion",jdbc.queryForObject("select version::text from enterprise_ai_model where id=200",String.class),
                "revision",Map.of("modelId","200","providerId","30","revision","1","nativeCredentialName",name));
        });
        return saveCurrentConfiguration();
    }
    private NativeModelPermissionProjection.Route saveCurrentConfiguration(){
        var nativeModel=mock(NativeModelApiAdapter.class);
        when(nativeModel.updateManaged(any())).thenAnswer(call->{var spec=call.getArgument(0,NativeModelApiAdapter.ManagedSpecification.class);return new NativeModelApiAdapter.ManagedWriteAcknowledgement(spec.identity(),spec.commandId(),Instant.now());});
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("nativeModel",nativeModel);
        var configuration=new NativeModelConfigurationService(store,mock(EnterpriseSessions.class),JSON,new AiCatalogPolicy("api.deepseek.com","CNY"),new AiControlService(jdbc),beans.getBeanProvider(NativeModelApiAdapter.class),null);
        String version=jdbc.queryForObject("select version::text from enterprise_ai_model where id=200",String.class);
        var result=configuration.save(admin,"fixture-origin","200",new NativeModelCatalogContracts.SaveConfiguration(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
            UUID.randomUUID().toString(),"保存导入模型测试配置",version,"1",new NativeModelPricing.Edit("CNY",Map.of()),"明确的合成导入配置"));
        assertEquals("SAVED",result.state());verify(nativeModel).updateManaged(any());verify(nativeModel,never()).createManaged(any());
        return NativeModelPermissionProjection.Route.current("200","1",result.commandId(),"dw-model-200-r1-p2");
    }

    @Test void currentConfigurationRoutesReachSessionAndTeamGuardsWithoutAPriceRevision(){
        String historical=jdbc.queryForObject("select batch_id::text from enterprise_ai_native_permission_head",String.class);
        journal.finishMember(journal.beginMember(2,historical,null).orElseThrow(),"APPLIED",null);
        String oldScopes=jdbc.queryForObject("select jsonb_agg(to_jsonb(s) order by subject_type,subject_id)::text from enterprise_ai_native_permission_scope s where batch_id=?::uuid",String.class,historical);
        var route=currentConfigurationRoute();assertNull(route.priceRevision());
        String batch=publishRoutes(List.of(route),List.of(route));
        assertEquals(List.of(route),new NativeModelPermissionRepository(store,JSON).desired(user).orElseThrow().scope().models());
        var work=journal.beginMember(2,batch,null).orElseThrow();
        assertEquals(batch,work.member().batchId());assertEquals(List.of(route.nativeRoute()),work.member().routes());
        assertEquals(List.of(route.nativeRoute()),work.member().team().routes());
        assertEquals(nativeKey,work.keys().getFirst().update().key());
        var teams=new NativeModelPermissionSyncRepository(store,JSON);assertEquals(4,teams.plan(CHANNEL));
        assertEquals(4,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_team_write where batch_id=?::uuid and routes=?::jsonb",Integer.class,batch,JSON.write(List.of(route.nativeRoute()))));
        assertEquals(oldScopes,jdbc.queryForObject("select jsonb_agg(to_jsonb(s) order by subject_type,subject_id)::text from enterprise_ai_native_permission_scope s where batch_id=?::uuid",String.class,historical));
        mutate("update enterprise_ai_native_permission_scope set models='[]' where batch_id=?::uuid",historical);
        verifyNoInteractions(api);
    }
    @Test void changedOrDisabledCurrentRoutesCannotPublish(){
        var old=currentConfigurationRoute();var current=saveCurrentConfiguration();assertNotEquals(old.configurationCommandId(),current.configurationCommandId());
        assertEquals(old.nativeRoute(),current.nativeRoute());
        assertThrows(DataAccessException.class,()->publishRoutes(List.of(old),List.of(old)));
        assertThrows(DataAccessException.class,()->publishRoutes(List.of(NativeModelPermissionProjection.Route.current("200","1",current.configurationCommandId(),"dw-model-200")),
            List.of(NativeModelPermissionProjection.Route.current("200","1",current.configurationCommandId(),"dw-model-200"))));
        publishRoutes(List.of(current),List.of(current));
        jdbc.update("update enterprise_ai_model set enabled=false where id=200");
        assertThrows(DataAccessException.class,()->publishRoutes(List.of(current),List.of(current)));
        verifyNoInteractions(api);
    }
    @Test void sqlRouteParserAcceptsStableAndLegacyShapesAndRejectsMixedOrMalformedInput(){
        String command=UUID.randomUUID().toString();
        var current=NativeModelPermissionProjection.Route.current("200","1",command,"dw-model-200");
        assertEquals("dw-model-200",jdbc.queryForObject("select enterprise_ai_native_permission_route(?::jsonb)",String.class,JSON.write(current)));
        assertEquals("dw-model-200-r1-p2",jdbc.queryForObject("select enterprise_ai_native_permission_route(?::jsonb)",String.class,JSON.write(new NativeModelPermissionProjection.Route("200","1","2"))));
        for(String malformed:List.of("null","[]","{}",JSON.write(Map.of("modelId","200","modelRevision","1","priceRevision","2","route","dw-model-200")),
            JSON.write(Map.of("modelId","200","modelRevision","1","configurationCommandId",command,"route","dw-model-201")),
            JSON.write(Map.of("modelId","200","modelRevision","1","configurationCommandId",command,"route","dw-model-200","priceRevision","2")),
            JSON.write(Map.of("modelId","9223372036854775808","modelRevision","1","priceRevision","2"))))
            assertThrows(DataAccessException.class,()->jdbc.queryForObject("select enterprise_ai_native_permission_route(?::jsonb)",String.class,malformed));
    }

    private void controlEvent(String type,long id){store.tx(()->{
        store.lockInstance();new AiControlService(jdbc).change("GRANT_CHANGED",type,id,1,true,false);return null;
    });}
    private String calculateEvents(){return calculateEvents(List.of());}
    private String calculateEvents(List<String> models){String batch=publish(models);store.tx(()->{
        store.lockInstance();jdbc.update("insert into enterprise_ai_native_permission_calculation(event_id,batch_id) select id,?::uuid from enterprise_ai_control_outbox e where not exists(select 1 from enterprise_ai_native_permission_calculation c where c.event_id=e.id)",batch);return null;
    });return batch;}
    private EnterpriseSessions.DesktopOrigin addSession(int index){return addSession(index,true);}
    private EnterpriseSessions.DesktopOrigin addSession(int index,boolean observed){
        String ref=UUID.randomUUID().toString();Instant issued=jdbc.queryForObject("select clock_timestamp()",Timestamp.class).toInstant();
        jdbc.update("insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,credential_generation,purpose,issued_at,expires_at) values(?::uuid,1,?,2,1,0,'NORMAL',?,?)",ref,String.format("%064x",index+1000),Timestamp.from(issued),Timestamp.from(issued.plusSeconds(86400)));
        var login=new EnterpriseSessions.DesktopOrigin(ref,origin.enterpriseId(),2,1,EnterpriseActor.NORMAL,issued.plusSeconds(86400));
        var spec=keys.claim(login,(o,seconds)->new NativeSessionKeyContract.Specification(o.reference(),seconds,binding,List.of("dw-model-200-r1-p2"))).association().specification();
        if(observed)keys.observe(ref,new LiteLlmAdminAdapter.NativeKey(String.format("%064x",index+10),spec.alias(),issued.plusSeconds(86405)));
        return login;
    }

    private void revoke(String session){jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",session);}
    private void retryCleanup(String session){jdbc.update("update enterprise_ai_session_key set cleanup_retry_at=clock_timestamp()-interval '1 second' where session_ref=?::uuid",session);}
    private String cleanupState(String session){return jdbc.queryForObject("select cleanup_state from enterprise_ai_session_key where session_ref=?::uuid",String.class,session);}

    @Test void securityCleanupOnlyClaimsInvalidAuthorityAndRetainsOriginalIdentity() throws Exception {
        assertTrue(cleanup.claim().isEmpty());mutate("update enterprise_ai_session_key set cleanup_state='PENDING' where session_ref=?::uuid",origin.reference());
        revoke(origin.reference());var executor=Executors.newFixedThreadPool(6);NativeSessionKeyCleanupRepository.Work owned=null;
        try{
            var tasks=new ArrayList<Callable<Optional<NativeSessionKeyCleanupRepository.Work>>>();for(int i=0;i<12;i++)tasks.add(cleanup::claim);
            int owners=0;for(var future:executor.invokeAll(tasks)){var candidate=future.get();if(candidate.isPresent()){owners++;owned=candidate.get();}}
            assertEquals(1,owners);
        }finally{executor.shutdownNow();}
        assertNotNull(owned);assertEquals(nativeKey,owned.association().nativeKey());assertTrue(cleanup.canDelete(owned));
        cleanup.finish(owned,"PENDING","sk-private-invalid");assertEquals("SESSION_KEY_CLEANUP_INTERNAL_ERROR",jdbc.queryForObject("select cleanup_failure_code from enterprise_ai_session_key where session_ref=?::uuid",String.class,origin.reference()));
        assertTrue(cleanup.claim().isEmpty());retryCleanup(origin.reference());var next=cleanup.claim().orElseThrow();
        assertNotEquals(owned.token(),next.token());assertFalse(cleanup.canDelete(owned));cleanup.finish(owned,"CONFIRMED",null);
        assertEquals("PENDING",cleanupState(origin.reference()));assertTrue(cleanup.canDelete(next));cleanup.finish(next,"CONFIRMED",null);
        assertTrue(cleanup.claim().isEmpty());assertEquals(nativeKey,store.tx(()->keys.associationInTransaction(origin.reference())).nativeKey());
        mutate("update enterprise_ai_session_key set cleanup_state='PENDING' where session_ref=?::uuid",origin.reference());
        assertEquals(2,jdbc.queryForObject("select cleanup_attempts from enterprise_ai_session_key where session_ref=?::uuid",Integer.class,origin.reference()));
    }
    @Test void unknownCreationIsRetainedUntilItsOriginalAliasYieldsNativeFacts(){
        var login=addSession(50,false);var spec=keys.read(login).orElseThrow().specification();revoke(login.reference());
        when(api.lookupSession(spec)).thenReturn(Optional.empty());securityCleanup.tick();assertEquals("PENDING",cleanupState(login.reference()));
        assertNull(store.tx(()->keys.associationInTransaction(login.reference())).nativeKey());
        retryCleanup(login.reference());var late=new LiteLlmAdminAdapter.NativeKey("f".repeat(64),spec.alias(),login.expiresAt().plusSeconds(17));
        when(api.lookupSession(spec)).thenReturn(Optional.of(late));when(api.deleteSession(spec,late)).thenReturn(true);securityCleanup.tick();
        assertEquals("CONFIRMED",cleanupState(login.reference()));assertEquals(late,store.tx(()->keys.associationInTransaction(login.reference())).nativeKey());
        verify(api,never()).generateSession(any(),any());verify(api).deleteSession(spec,late);
    }
    @Test void naturalCleanupUsesTheActualNativeDeadlineAndKeepsEvidence(){
        var login=addSession(51,false);var spec=keys.read(login).orElseThrow().specification();
        var expired=new LiteLlmAdminAdapter.NativeKey("e".repeat(64),spec.alias(),Instant.now().minusSeconds(1).truncatedTo(java.time.temporal.ChronoUnit.MICROS));keys.observe(login.reference(),expired);
        securityCleanup.tick();assertEquals("EXPIRED",cleanupState(login.reference()));verifyNoInteractions(api);
        verify(copies).revokeSession(login.reference(),expired.expiresAt());assertEquals(expired,store.tx(()->keys.associationInTransaction(login.reference())).nativeKey());
        revoke(origin.reference());var futureNative=cleanup.claim().orElseThrow();assertFalse(futureNative.nativeExpired());
        assertThrows(DataAccessException.class,()->cleanup.finish(futureNative,"EXPIRED",null));
    }
    @Test void changedAccountAuthorityIsARevocationTargetWithoutWaitingForJavaExpiry(){
        jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=2");var work=cleanup.claim().orElseThrow();
        assertEquals(origin.reference(),work.sessionRef());assertTrue(work.sessionExpiresAt().isAfter(Instant.now()));assertTrue(cleanup.canDelete(work));
    }
    @Test void crashedCleanupLeaseCanBeReclaimedButCannotConfirmFromTheOldToken(){
        revoke(origin.reference());var crashed=cleanup.claim().orElseThrow();assertTrue(cleanup.claim().isEmpty());
        jdbc.update("update enterprise_ai_session_key set cleanup_claim_until=clock_timestamp()-interval '1 second',cleanup_retry_at=clock_timestamp()-interval '1 second' where session_ref=?::uuid",origin.reference());
        var recovered=cleanup.claim().orElseThrow();assertNotEquals(crashed.token(),recovered.token());assertFalse(cleanup.canDelete(crashed));
        cleanup.finish(crashed,"CONFIRMED",null);assertEquals("PENDING",cleanupState(origin.reference()));cleanup.finish(recovered,"CONFIRMED",null);
        assertEquals("CONFIRMED",cleanupState(origin.reference()));
    }

    @Test void committedCommandReplayAndRollbackDoNotCreateAnotherInitialAttempt(){
        long baseline=jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox",Long.class);
        assertThrows(IllegalStateException.class,()->store.command(admin,UUID.randomUUID().toString(),"AI_SUBJECT_GRANT_SET","USER:2",Map.of(),()->{
            new AiControlService(jdbc).change("GRANT_CHANGED","USER",2,1,true,false);throw new IllegalStateException("rollback");
        }));
        assertEquals(baseline,jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox",Long.class));
        String command=UUID.randomUUID().toString();java.util.function.Supplier<Map<String,Object>> save=()->{
            new AiControlService(jdbc).change("GRANT_CHANGED","USER",2,1,true,false);return Map.of("saved",true);
        };
        store.command(admin,command,"AI_SUBJECT_GRANT_SET","USER:2",Map.of(),save);
        assertTrue(journal.claimFirstAttempt().isEmpty(),"An uncalculated committed event is not yet a send authority");
        String stale=jdbc.queryForObject("select batch_id::text from enterprise_ai_native_permission_head where instance_id=1",String.class);
        mutate("update enterprise_ai_control_outbox set session_sync_batch_id=?::uuid,session_sync_claimed_at=clock_timestamp() where session_sync_batch_id is null",stale);
        calculateEvents();assertTrue(journal.claimFirstAttempt().isPresent());
        store.command(admin,command,"AI_SUBJECT_GRANT_SET","USER:2",Map.of(),save);assertTrue(journal.claimFirstAttempt().isEmpty());
        verifyNoInteractions(api);
    }
    @Test void concurrentInitialConsumersHaveOneDurableClaimAndItCannotBeReset() throws Exception {
        controlEvent("USER",2);String batch=calculateEvents();var executor=Executors.newFixedThreadPool(6);
        try{
            var tasks=new ArrayList<Callable<Optional<NativeSessionAccessRepository.FirstAttempt>>>();for(int i=0;i<12;i++)tasks.add(journal::claimFirstAttempt);
            long count=0;for(var task:executor.invokeAll(tasks))if(task.get().isPresent())count++;assertEquals(1,count);
        }finally{executor.shutdownNow();}
        mutate("update enterprise_ai_control_outbox set session_sync_batch_id=null,session_sync_claimed_at=null where session_sync_batch_id=?::uuid",batch);
        mutate("update enterprise_ai_control_outbox set session_sync_claimed_at=session_sync_claimed_at+interval '1 second' where session_sync_batch_id=?::uuid",batch);
        mutate("delete from enterprise_ai_control_outbox where session_sync_batch_id=?::uuid",batch);
        mutate("update enterprise_ai_control_outbox set target_id=target_id+1 where session_sync_batch_id=?::uuid",batch);
    }
    @Test void calculatedBatchClaimAndPredecessorAreImmutable(){
        String prior=jdbc.queryForObject("select batch_id::text from enterprise_ai_native_permission_head where instance_id=1",String.class);
        String current=publish(List.of("200"));assertEquals(prior,jdbc.queryForObject("select previous_batch_id::text from enterprise_ai_native_permission_batch where id=?::uuid",String.class,current));
        var attempt=journal.claimFirstAttempt().orElseThrow();assertEquals(current,attempt.batchId());
        mutate("update enterprise_ai_native_permission_batch set session_sync_claimed_at=null where id=?::uuid",current);
        mutate("update enterprise_ai_native_permission_batch set previous_batch_id=null where id=?::uuid",current);
        mutate("update enterprise_ai_native_permission_batch set digest=repeat('f',64) where id=?::uuid",current);
        mutate("update enterprise_ai_native_permission_batch set session_sync_claimed_at=clock_timestamp() where id=?::uuid",prior);
        assertTrue(journal.claimFirstAttempt().isEmpty());
    }
    @Test void claimingThenPublishingAnotherHeadCannotReopenHistoricalScopesInTheSameTransaction(){
        String original=jdbc.queryForObject("select batch_id::text from enterprise_ai_native_permission_head where instance_id=1",String.class);
        assertThrows(DataAccessException.class,()->store.tx(()->{
            journal.claimFirstAttempt().orElseThrow();publish(List.of("200"));
            jdbc.update("insert into enterprise_ai_native_permission_scope(batch_id,subject_type,subject_id,removed,models) values(?::uuid,'USER',3,false,'[]'::jsonb)",original);return null;
        }));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_scope where batch_id=?::uuid and subject_type='USER' and subject_id=3",Integer.class,original));
    }
    @Test void claimingThenPublishingAnotherHeadCannotRepublishTheClaimedBatchInTheSameTransaction(){
        String original=jdbc.queryForObject("select batch_id::text from enterprise_ai_native_permission_head where instance_id=1",String.class);
        assertThrows(DataAccessException.class,()->store.tx(()->{
            journal.claimFirstAttempt().orElseThrow();publish(List.of("200"));
            jdbc.update("update enterprise_ai_native_permission_head set batch_id=?::uuid where instance_id=1",original);return null;
        }));
        assertEquals(original,jdbc.queryForObject("select batch_id::text from enterprise_ai_native_permission_head where instance_id=1",String.class));
    }

    @Test void logoutCleanupCanDeleteWhileAuthorizationResultIsPending() {
        journal.beginMember(2,null,null).orElseThrow();
        var spec=keys.read(origin).orElseThrow().specification();
        revoke(origin.reference());
        when(api.deleteSession(spec,nativeKey)).thenReturn(true);
        securityCleanup.tick();
        assertEquals("CONFIRMED",cleanupState(origin.reference()));
        verify(api).deleteSession(spec,nativeKey);
        verifyNoMoreInteractions(api);
    }

    @Test void lateCreationIsPendingUntilTheOriginalKeyReceivesCurrentAuthorization() {
        var login=addSession(71,false);
        controlEvent("USER",2);calculateEvents();
        var first=journal.claimFirstAttempt().orElseThrow();
        assertEquals(List.of(2L),journal.firstUsers(first,0,true));
        assertEquals(1,view(user).keyIdentityUnknown());

        var spec=keys.read(login).orElseThrow().specification();
        var late=new LiteLlmAdminAdapter.NativeKey("d".repeat(64),spec.alias(),login.expiresAt().plusSeconds(5));
        keys.observe(login.reference(),late);
        keys.reserveDelivery(login,late,"f".repeat(64));
        var association=keys.read(login).orElseThrow();
        var permissions=new NativeModelPermissionRepository(store,JSON);
        var bindings=new NativeKeyBindingResolver(store,new NativeSubjectService(store,JSON,api));
        java.util.function.BiFunction<EnterpriseSessions.DesktopOrigin,Long,NativeSessionKeyContract.Specification> planner=(current,duration)->
            new NativeSessionKeyContract.Specification(current.reference(),duration,bindings.observeCurrentInTransaction(current.userId()),
                permissions.desired(user).orElseThrow().scope().routes());
        assertFalse(keys.commitDelivery(login,association,planner));
        service.completeLateCreation(login);
        service.completeLateCreation(login);
        assertTrue(keys.commitDelivery(login,association,planner));
        verify(api,times(1)).sendSessionAccessUpdate(argThat(update->late.equals(update.key()) && update.target().blocked()));
        assertEquals(2,view(user).nativeReadbackMatched());
    }

    @Test void oauthTicketsAreSessionBoundSingleUseAndCannotRaceDisconnect() throws Exception {
        var repo=new ManagedMcpRepository(store);
        String id=UUID.randomUUID().toString();
        repo.saved(id,"sample","Sample",null,true);
        var links=List.of(new ManagedMcpRepository.Binding("market","sample@market","example-app"));
        repo.publish(id,new ManagedMcpRepository.Scope(true,false,List.of(),List.of("2"),links),service);
        verify(api,never()).synchronizeMcpTeam(eq("dw-team-last"),any());

        var sessions=mock(EnterpriseSessions.class);
        when(sessions.requireDesktop()).thenReturn(new EnterpriseActor(2,"employee",EnterpriseActor.EMPLOYEE,
            EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP));
        when(sessions.desktopOriginReference()).thenReturn(origin.reference());
        when(sessions.requireDesktopOrigin(2,1,origin.reference())).thenReturn(origin);
        var runtime=mock(NativeCredentialConfiguration.ConfiguredRuntime.class);
        var http=mock(LiteLlmAdminAdapter.class);
        when(runtime.mcpTransport()).thenReturn(http);
        var serviceKeys=mock(NativeSessionKeyService.class);
        char[] material="fixture".toCharArray();
        when(serviceKeys.useExisting(eq(origin),any())).thenAnswer(call->{
            call.<LiteLlmAdminAdapter.KeyConsumer>getArgument(1).accept(nativeKey,material);
            return new NativeSessionKeyService.Status(NativeSessionKeyContract.VERSION,
                NativeSessionKeyService.State.READY,nativeKey.expiresAt(),null);
        });
        var controller=new DesktopManagedMcpController(sessions,serviceKeys,store,runtime,JSON,
            "https://gateway.example/v1","https://work.example/api");
        var target=JSON.write(Map.of("serverId",id));
        var saved=new java.util.concurrent.atomic.AtomicBoolean();
        when(http.employeeMcp("GET","/v1/mcp/user-credentials",null,material)).thenAnswer(call->{
            String rows=saved.get()?JSON.write(List.of(Map.of("server_id",id,"has_credential",true,"connected_at","now"))):"[]";
            return new LiteLlmAdminAdapter.Response(200,rows.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        });
        when(http.employeeMcp(eq("POST"),eq("/v1/mcp/server/oauth/"+id+"/token"),anyString(),same(material))).thenAnswer(call->{
            assertTrue(call.<String>getArgument(2).contains("code_verifier="));
            assertEquals("MCP_BUSY",assertThrows(EnterpriseException.class,()->controller.disconnect(target)).code());
            saved.set(true);
            return new LiteLlmAdminAdapter.Response(200,new byte[8]);
        });
        for (boolean cancel:List.of(true,false)) {
            String ticket=controller.connect(target).getData().flowId();
            var location=controller.start(ticket).getHeaders().getLocation();
            assertEquals("gateway.example",location.getHost());
            assertEquals("/sample/authorize",location.getPath());
            assertTrue(location.getQuery().contains("code_challenge_method=S256"));
            assertThrows(EnterpriseException.class,()->controller.start(ticket));
            String state=Arrays.stream(location.getQuery().split("&")).filter(v->v.startsWith("state=")).findFirst().orElseThrow().substring(6);
            String poll=JSON.write(Map.of("flowId",ticket));
            assertThrows(EnterpriseException.class,()->controller.finish("wrong","code",null));
            when(sessions.requireDesktopOrigin(2,1,origin.reference())).thenReturn(
                new EnterpriseSessions.DesktopOrigin("other",origin.enterpriseId(),2,1,origin.purpose(),origin.expiresAt()),origin);
            assertThrows(EnterpriseException.class,()->controller.result(poll));
            assertEquals("authorizing",controller.result(poll).getData().status());
            controller.finish(state,cancel?null:"code",cancel?"access_denied":null);
            assertThrows(EnterpriseException.class,()->controller.finish(state,"code",null));
            assertEquals(cancel?"cancelled":"connected",controller.result(poll).getData().status());
            assertThrows(EnterpriseException.class,()->controller.result(poll));
        }
        assertEquals("connected",controller.directory().getData().getFirst().status());
        verify(http,times(1)).employeeMcp(eq("POST"),anyString(),anyString(),same(material));
    }

    @Test void retryAfterFailedTeamRevocationKeepsTheFormerDepartmentInScope() {
        var repo=new ManagedMcpRepository(store);
        var id=UUID.randomUUID().toString();
        repo.saved(id,"example","Example",null,true);
        var bindings=List.of(new ManagedMcpRepository.Binding("market","example@market","example-app"));
        repo.publish(id,new ManagedMcpRepository.Scope(true,false,List.of("101"),List.of(),bindings),service);
        var disabled=new ManagedMcpRepository.Scope(false,false,List.of(),List.of(),bindings);
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",502,"test")).doNothing()
            .when(api).synchronizeMcpTeam("dw-team-old",List.of());
        assertThrows(EnterpriseException.class,()->repo.publish(id,disabled,service));
        assertTrue(repo.require(id,null).syncPending());
        assertTrue(repo.entries(2L).isEmpty());
        verify(api).sendSessionAccessUpdate(argThat(u->u.key().equals(nativeKey) && u.mcpServers().isEmpty()));
        repo.publish(id,disabled,service);
        verify(api,times(2)).synchronizeMcpTeam("dw-team-old",List.of());
        assertFalse(repo.require(id,null).syncPending());
    }

    @Test void gatewayRowsAreEditableBeforePublicationAndMissingConfigurationRemainsVisible() {
        var sessions=mock(EnterpriseSessions.class);
        var runtime=mock(NativeCredentialConfiguration.ConfiguredRuntime.class);
        var http=mock(LiteLlmAdminAdapter.class);
        when(runtime.mcpTransport()).thenReturn(http);
        var controller=new ManagedMcpAdminController(sessions,runtime,store,service,JSON);
        var repo=new ManagedMcpRepository(store);
        var rows=new ArrayList<Object>();
        when(http.exchange("GET","/v1/mcp/server",null)).thenAnswer(c->new LiteLlmAdminAdapter.Response(200,
            JSON.write(rows).getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        when(http.exchange(argThat(m->"POST".equals(m) || "PUT".equals(m)),eq("/v1/mcp/server"),anyString())).thenAnswer(c->{
            byte[] data=c.<String>getArgument(2).getBytes(java.nio.charset.StandardCharsets.UTF_8);
            rows.clear();
            rows.add(NativeProtocolJson.read(data));
            return new LiteLlmAdminAdapter.Response(200,data);
        });
        var draft=new HashMap<String,Object>(Map.of("alias","example","name","示例","transport","http","auth","none","url","https://mcp.example.test/"));
        var id=controller.save(JSON.write(draft)).getData().serverId();
        draft.put("name","更新后");
        draft.put("serverId",id);
        controller.save(JSON.write(draft));
        assertTrue(repo.entries(null).isEmpty());
        var remote=controller.list().getData().getFirst().publication();
        assertFalse(remote.scope().enabled());
        assertEquals("更新后",remote.name());
        controller.publish(id,JSON.write(new ManagedMcpRepository.Scope(true,true,List.of(),List.of(),List.of())));
        assertEquals("更新后",repo.require(id,2L).name());
        rows.clear();
        assertNull(controller.list().getData().getFirst().config());
        controller.publish(id,JSON.write(new ManagedMcpRepository.Scope(false,false,List.of(),List.of(),List.of())));
        assertTrue(repo.entries(2L).isEmpty());
    }

    @Test void failedAdditionDoesNotBlockNewChatAndAnUnrelatedPublicationIgnoresTheUnknownKey() {
        controlEvent("USER",2);calculateEvents(List.of("200"));
        service.firstAttempt();
        var repo=new ManagedMcpRepository(store);
        var id=UUID.randomUUID().toString();
        repo.saved(id,"one","One",null,false);
        var scope=new ManagedMcpRepository.Scope(true,false,List.of(),List.of("2"),List.of());
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",502,"test")).doNothing().when(api).sendSessionAccessUpdate(any());
        assertThrows(EnterpriseException.class,()->repo.publish(id,scope,service));
        assertTrue(ManagedMcpRepository.grants(store,2).isEmpty());
        assertTrue(repo.entries(2L).isEmpty());
        var other=UUID.randomUUID().toString();
        repo.saved(other,"other","Other",null,false);
        repo.publish(other,new ManagedMcpRepository.Scope(true,false,List.of(),List.of("1"),null),service);
        verify(api,never()).readSessionAccess(any());

        // Model changes also advance policyEpoch. A fresh login uses the current binding.
        binding=store.tx(()->journal.memberAccess(2).binding());
        var login=addSession(95);
        var association=keys.read(login).orElseThrow();
        var spec=association.specification();
        service.prepareCreation(login,spec);
        keys.reserveDelivery(login,association.nativeKey(),"f".repeat(64));
        assertTrue(keys.commitDelivery(login,keys.read(login).orElseThrow(),(o,duration)->
            new NativeSessionKeyContract.Specification(o.reference(),duration,binding,spec.routes(),ManagedMcpRepository.grants(store,2))));
        assertFalse(spec.blocked());
        when(api.readSessionAccess(any())).thenReturn(Optional.of(new NativeV1AdminAdapter.SessionAccessObservation(
            nativeKey,binding,false,List.of(id))));
        repo.publish(id,new ManagedMcpRepository.Scope(false,false,List.of(),List.of(),List.of()),service);
        var ordered=inOrder(api);
        ordered.verify(api).readSessionAccess(any());
        ordered.verify(api).sendSessionAccessUpdate(argThat(u->nativeKey.equals(u.key()) && u.mcpServers().isEmpty()));
        assertFalse(repo.require(id,null).syncPending());
    }

    @Test void teamFailureDoesNotGrantTheKeyOrBlockLoginAndCanBeRetried() {
        var repo=new ManagedMcpRepository(store);
        var id=UUID.randomUUID().toString();
        repo.saved(id,"retry","Retry",null,false);
        var scope=new ManagedMcpRepository.Scope(true,false,List.of("101"),List.of(),List.of());
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",502,"test")).doNothing()
            .when(api).synchronizeMcpTeam("dw-team-old",List.of(id));
        assertThrows(EnterpriseException.class,()->repo.publish(id,scope,service));
        verify(api,never()).sendSessionAccessUpdate(any());
        assertTrue(ManagedMcpRepository.grants(store,2).isEmpty());
        repo.publish(id,scope,service);
        assertEquals(List.of(id),ManagedMcpRepository.grants(store,2));
        verify(api).sendSessionAccessUpdate(argThat(u->u.key().equals(nativeKey) && u.mcpServers().equals(List.of(id))));
    }

    @Test void publishAndRevokeManagedConnectorOnAnExistingSession() {
        var repo=new ManagedMcpRepository(store);
        String id=UUID.randomUUID().toString();
        repo.saved(id,"example","Example",null,true);
        var links=List.of(new ManagedMcpRepository.Binding("market","example@market","example-app"));
        assertTrue(repo.entries(2L).isEmpty());
        repo.publish(id,new ManagedMcpRepository.Scope(true,false,List.of("100"),List.of(),links),service);
        verify(api,times(1)).synchronizeMcpTeam("dw-team-old",List.of(id));
        assertEquals(List.of(id),ManagedMcpRepository.grants(store,2));
        assertEquals(List.of(id),ManagedMcpRepository.teamGrants(store,"dw-team-old"));
        assertEquals(links,repo.require(id,2L).scope().bindings());
        verify(api).sendSessionAccessUpdate(argThat(u->u.key().equals(nativeKey) && u.target().blocked()
            && u.mcpServers().equals(List.of(id))));
        controlEvent("USER",2);calculateEvents(List.of("200"));
        service.firstAttempt();
        verify(api).sendSessionAccessUpdate(argThat(u->u.key().equals(nativeKey) && !u.target().blocked()
            && u.mcpServers().equals(List.of(id))));
        repo.publish(id,new ManagedMcpRepository.Scope(true,false,List.of(),List.of("1"),links),service);
        assertTrue(repo.entries(2L).isEmpty());
        assertFalse(repo.entries(1L).isEmpty());
        verify(api).sendSessionAccessUpdate(argThat(u->u.key().equals(nativeKey) && !u.target().blocked()
            && u.mcpServers().isEmpty()));
        verify(api,never()).generateSession(any(),any());
    }

    @Test void zeroBlocksAllExistingKeysAndRestorationWritesMemberBeforeUnblocking() {
        addSession(72);
        controlEvent("USER",2);calculateEvents();
        service.firstAttempt();service.firstAttempt();
        var ordered=inOrder(api);
        ordered.verify(api,times(2)).sendSessionAccessUpdate(argThat(update->update.target().blocked()));
        ordered.verify(api).synchronizeSessionMember(any(),eq("dw-user"),eq(List.of()));
        assertEquals(2,view(user).nativeReadbackMatched());

        controlEvent("USER",2);calculateEvents(List.of("200"));
        service.firstAttempt();
        ordered.verify(api).synchronizeSessionMember(any(),eq("dw-user"),eq(List.of("dw-model-200-r1-p2")));
        ordered.verify(api,times(2)).sendSessionAccessUpdate(argThat(update->!update.target().blocked()));
        verify(api,never()).generateSession(any(),any());
        assertEquals(2,view(user).nativeReadbackMatched());
        assertEquals(1,jdbc.queryForObject("select count(distinct auth_version) from enterprise_ai_desktop_session where revoked_at is null",Integer.class));
    }

    @Test void nativeRejectionLeavesSessionIntactAndIsNotResentWithoutAnEvent() {
        controlEvent("USER",2);calculateEvents();
        doThrow(new EnterpriseException("NATIVE_PERMISSION_WRITE_REJECTED",502,"private"))
            .doNothing().when(api).sendSessionAccessUpdate(any());
        service.firstAttempt();service.firstAttempt();
        verify(api,times(1)).sendSessionAccessUpdate(any());
        verify(api,never()).synchronizeSessionMember(any(),any(),any());
        assertEquals(1,view(user).retryRequired());
        assertNull(jdbc.queryForObject("select revoked_at from enterprise_ai_desktop_session where ref=?::uuid",Timestamp.class,origin.reference()));
    }

    @Test void departmentWithoutSessionsRetainsUnknownTeamWrite() {
        revoke(origin.reference());
        var department = ModelGrantPolicy.subject("DEPARTMENT", "102");
        var team = new NativeModelAccessContract.TeamScope("dw-team-new", "dw-org", List.of());
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"private"))
            .doNothing().when(api).synchronizeDepartmentTeam(team);
        assertTrue(journal.claimFirstAttempt().isPresent());
        service.firstAttempt();
        publish(List.of());
        service.firstAttempt();
        verify(api, times(1)).synchronizeDepartmentTeam(team);
        var view = view(department);
        assertEquals(0, view.sessions());
        assertEquals(new TeamResult(1, 0, 1, 0, 0), view.teams());
        assertEquals(List.of("NATIVE_RESULT_UNKNOWN"), view.failureCodes());
        verify(api, never()).synchronizeSessionMember(any(), any(), any());
        verify(api, never()).sendSessionAccessUpdate(any());
    }

    @Test void departmentRoutesChangeWithoutRewritingUnchangedEmployeeAccess() {
        service.firstAttempt();
        assertEquals(1, view(user).nativeReadbackMatched());
        clearInvocations(api);
        var department = ModelGrantPolicy.subject("DEPARTMENT", "101");
        var route = new NativeModelPermissionProjection.Route("200", "1", "2");
        publishRoutes(List.of(), List.of(route), Map.of(ModelGrantPolicy.subject("ENTERPRISE", "1"), List.of(route),
            ModelGrantPolicy.subject("DEPARTMENT", "100"), List.of(route), department, List.of(route)));
        service.firstAttempt();
        verify(api).synchronizeDepartmentTeam(new NativeModelAccessContract.TeamScope("dw-team-old", "dw-org", List.of(route.nativeRoute())));
        verify(api, never()).synchronizeSessionMember(any(), any(), any());
        verify(api, never()).sendSessionAccessUpdate(any());
        assertEquals(1, view(user).nativeReadbackMatched());
        assertEquals(new TeamResult(1, 1, 0, 0, 0), view(department).teams());
    }

    @Test void departmentCannotRestoreModelsUntilZeroPermissionKeysAreBlocked() {
        var department = ModelGrantPolicy.subject("DEPARTMENT", "101");
        var blockedTeam = new NativeModelAccessContract.TeamScope("dw-team-old", "dw-org", List.of());
        var route = new NativeModelPermissionProjection.Route("200", "1", "2");
        var restoredTeam = new NativeModelAccessContract.TeamScope("dw-team-old", "dw-org", List.of(route.nativeRoute()));
        doThrow(new EnterpriseException("NATIVE_PERMISSION_WRITE_REJECTED", 502, "private"))
            .doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN", 503, "private"))
            .doNothing().when(api).sendSessionAccessUpdate(argThat(update -> update.target().blocked()));

        service.firstAttempt();
        verify(api).synchronizeDepartmentTeam(blockedTeam);
        assertEquals(1, view(department).retryRequired());
        clearInvocations(api);

        publishRoutes(List.of(), List.of(route), Map.of(ModelGrantPolicy.subject("ENTERPRISE", "1"), List.of(route),
            ModelGrantPolicy.subject("DEPARTMENT", "100"), List.of(route), department, List.of(route)));
        service.firstAttempt();
        service.firstAttempt();
        verify(api, never()).synchronizeDepartmentTeam(restoredTeam);
        verify(api, never()).sendSessionAccessUpdate(any());
        assertEquals(1, view(department).retryRequired());

    }

    @Test void transferRemovesDepartmentMcpOnTheOriginalChatKey() {
        controlEvent("USER",2);calculateEvents(List.of("200"));
        service.firstAttempt();
        var repo=new ManagedMcpRepository(store);
        var id=UUID.randomUUID().toString();
        repo.saved(id,"old_dept","Old department",null,false);
        repo.publish(id,new ManagedMcpRepository.Scope(true,false,List.of("101"),List.of(),List.of()),service);
        verify(api).sendSessionAccessUpdate(argThat(u->u.key().equals(nativeKey) && u.mcpServers().equals(List.of(id))));
        clearInvocations(api);
        jdbc.update("update sys_user set dept_id=102 where user_id=2");
        controlEvent("USER",2);calculateEvents(List.of("200"));
        service.firstAttempt();
        assertTrue(repo.entries(2L).isEmpty());
        verify(api).sendSessionAccessUpdate(argThat(u->u.key().equals(nativeKey) && !u.target().blocked()
            && "dw-team-new".equals(u.binding().teamId()) && u.mcpServers().isEmpty()));
        verify(api,never()).generateSession(any(),any());
        assertEquals(1,view(user).nativeReadbackMatched());
    }

    @Test void multiSessionTransferPreservesKeysAndRemovesOldMemberOnlyAfterAllMoves() {
        var second=addSession(73);
        var secondKey=keys.read(second).orElseThrow().nativeKey();
        jdbc.update("update sys_user set dept_id=102 where user_id=2");
        controlEvent("USER",2);calculateEvents(List.of("200"));
        when(api.sessionMemberTeams("dw-user")).thenReturn(List.of("dw-team-old","dw-team-new","external-team"));
        service.firstAttempt();
        var ordered=inOrder(api);
        ordered.verify(api).synchronizeSessionMember(argThat(team->"dw-team-new".equals(team.teamId())),
            eq("dw-user"),eq(List.of("dw-model-200-r1-p2")));
        var sent=org.mockito.ArgumentCaptor.forClass(NativeSessionKeyContract.AccessUpdate.class);
        ordered.verify(api,times(2)).sendSessionAccessUpdate(sent.capture());
        assertEquals(Set.of(nativeKey,secondKey),new HashSet<>(sent.getAllValues().stream().map(NativeSessionKeyContract.AccessUpdate::key).toList()));
        for (var update : sent.getAllValues()) {
            assertEquals(List.of("dw-tag-root","dw-tag-new"),update.binding().ancestorTags());
            assertEquals("dw-team-new",update.updateBody().get("team_id"));
            assertFalse(update.target().blocked());
            assertFalse(update.updateBody().containsKey("duration"));
        }
        ordered.verify(api).teamHasUserKeys("dw-team-old","dw-user");
        ordered.verify(api).deleteSessionMember("dw-team-old","dw-user");
        verify(api,times(1)).deleteSessionMember(any(),any());
        assertEquals(2,view(user).nativeReadbackMatched());
    }

    @Test void partialMoveDoesNotRemoveMembershipOrClaimSuccess() {
        addSession(74);
        jdbc.update("update sys_user set dept_id=102 where user_id=2");
        controlEvent("USER",2);calculateEvents(List.of("200"));
        doNothing().doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",409,"private"))
            .when(api).sendSessionAccessUpdate(any());
        service.firstAttempt();
        verify(api,times(2)).sendSessionAccessUpdate(any());
        verify(api,never()).deleteSessionMember(any(),any());
        var view=view(user);
        assertEquals(0,view.nativeReadbackMatched());
        assertEquals(2,view.writeUnknown());
        assertEquals(List.of("UPDATE_OR_MOVE_KEYS_NATIVE_RESULT_UNKNOWN"),view.failureCodes());
    }

    @Test void moveKeepsOldMemberWhileAnotherCreationHasNoIdentity() {
        var unknown=addSession(75,false);
        jdbc.update("update sys_user set dept_id=102 where user_id=2");
        controlEvent("USER",2);calculateEvents(List.of("200"));
        when(api.sessionMemberTeams("dw-user")).thenReturn(List.of("dw-team-old","dw-team-new"));
        service.firstAttempt();
        verify(api,never()).deleteSessionMember(any(),any());
        var view=view(user);
        assertEquals(1,view.keyIdentityUnknown());
        assertEquals(1,view.writeUnknown());
        assertNull(keys.read(unknown).orElseThrow().nativeKey());
    }

    @Test void changedD01DuringNativeWriteCannotCommitOldAuthorization() {
        controlEvent("USER",2);calculateEvents();
        doAnswer(call->{
            assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
            controlEvent("USER",2);calculateEvents();return null;
        }).when(api).sendSessionAccessUpdate(any());
        service.firstAttempt();
        verify(api,times(1)).sendSessionAccessUpdate(any());
        verify(api,never()).synchronizeSessionMember(any(),any(),any());
        var view=view(user);
        assertEquals(1,view.writeUnknown());
        assertEquals(List.of("SYNC_TEAM_AND_MEMBER_SESSION_ACCESS_SOURCE_CHANGED"),view.failureCodes());
    }

    @Test void staleInitialBatchHasNoDispatchAuthority() {
        controlEvent("USER",2);calculateEvents();
        var first=journal.claimFirstAttempt().orElseThrow();
        controlEvent("USER",2);calculateEvents();
        assertEquals(List.of(),journal.firstUsers(first,0,true));
        assertTrue(journal.beginMember(2,first.batchId(),null).isEmpty());
        verifyNoInteractions(api);
    }

    private record View(long sessions, long keyIdentityUnknown, long nativeReadbackMatched, long writeUnknown,
        long retryRequired, long pending, List<String> failureCodes, TeamResult teams) { }
    private record TeamResult(long total, long applied, long writeUnknown, long retryRequired, long pending) { }
    private View view(Subject subject) {
        String batch = new NativeModelPermissionRepository(store,JSON).desired(subject).orElseThrow().batchId();
        var args=new ArrayList<Object>();args.add(batch);args.addAll(scopeArgs(subject));
        var row=jdbc.queryForMap("""
            select count(*) sessions,count(*) filter(where k.native_fingerprint is null) identity_unknown,
                count(*) filter(where
            """+CONFIRMED+"""
                ) matched,
                count(*) filter(where k.access_state in ('PENDING','UNKNOWN')) unknown,
                count(*) filter(where k.access_state='FAILED') retry,
                coalesce(jsonb_agg(distinct k.access_failure) filter(where k.access_failure is not null),'[]'::jsonb) failure_codes
            """+SESSION_ROWS+USER_SCOPE+" where "+LIVE+" and "+SCOPE,args.toArray());
        long total=EnterpriseStore.number(row.get("sessions")),unknown=EnterpriseStore.number(row.get("identity_unknown")),matched=EnterpriseStore.number(row.get("matched")),writing=EnterpriseStore.number(row.get("unknown")),retry=EnterpriseStore.number(row.get("retry"));
        var teamArgs = new ArrayList<>();
        teamArgs.add(batch);
        teamArgs.addAll(Arrays.asList(teamScopeArgs(subject)));
        var teams = jdbc.queryForMap("""
            select count(*) total,count(*) filter(where state='APPLIED') applied,
                count(*) filter(where state in ('PENDING','UNKNOWN')) unknown,
                count(*) filter(where state='FAILED') failed,count(*) filter(where state is null) pending,
                coalesce(jsonb_agg(distinct failure) filter(where failure is not null),'[]'::jsonb) failure_codes
            from (select case when m.team_access_routes=desired.routes then m.team_access_state end state,
                         case when m.team_access_routes=desired.routes then m.team_access_failure end failure
            """ + TEAM_ROWS + TEAM_SCOPE + ") current_teams", teamArgs.toArray());
        var teamResult = new TeamResult(EnterpriseStore.number(teams.get("total")), EnterpriseStore.number(teams.get("applied")),
            EnterpriseStore.number(teams.get("unknown")), EnterpriseStore.number(teams.get("failed")), EnterpriseStore.number(teams.get("pending")));
        var failures = new TreeSet<>(List.of(JSON.read(row.get("failure_codes").toString(), String[].class)));
        failures.addAll(List.of(JSON.read(teams.get("failure_codes").toString(), String[].class)));
        return new View(total, unknown, matched, writing, retry, Math.max(0,total-unknown-matched-writing-retry), List.copyOf(failures), teamResult);
    }
    private static final String LIVE="""
        s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp()
        and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null
        and s.auth_version=u.auth_version and (k.native_expires_at is null or k.native_expires_at>clock_timestamp())
        """;
    private static final String SCOPE="""
        (?='ENTERPRISE' or ?='USER' and u.user_id=? or ?='DEPARTMENT' and
            (u.dept_id=? or exists(select 1 from sys_dept d where d.dept_id=u.dept_id
                and (','||d.ancestors||',') like '%,'||?::text||',%')
             or exists(select 1 from enterprise_ai_native_subject n where n.subject_type='DEPARTMENT' and n.subject_id=?
                and (jsonb_exists(k.specification->'binding'->'ancestorTags',n.native_id)
                    or jsonb_exists(k.access_applied->'binding'->'ancestorTags',n.native_id))))
        )
        """;
    private static final String SESSION_ROWS = """
        from enterprise_ai_session_key k join enterprise_ai_desktop_session s on s.ref=k.session_ref
        join sys_user u on u.user_id=s.actor_id
        """;
    private static final String USER_SCOPE = """
        left join enterprise_ai_native_permission_scope d on d.batch_id=?::uuid
            and d.subject_type='USER' and d.subject_id=u.user_id and not d.removed
        """;
    private static final String SCOPE_ROUTES = """
        select coalesce(jsonb_agg(distinct r.route collate "C" order by r.route collate "C"),'[]'::jsonb) routes
        from jsonb_array_elements(d.models) model
        cross join lateral enterprise_ai_native_permission_route(model.value) r(route)
        """;
    private static final String CONFIRMED = """
        coalesce(k.native_fingerprint is not null and (k.access_state is null or k.access_state='APPLIED')
            and ((coalesce(k.access_applied,k.specification)->'binding')-'policyEpoch'-'organizationVersion') =
                (enterprise_ai_native_permission_current_binding(u.user_id)-'policyEpoch'-'organizationVersion')
            and d.subject_id is not null
            and coalesce(k.access_applied,k.specification)->'routes' = (
        """ + SCOPE_ROUTES + """
            ), false)
        """;
    private static final String TEAM_ROWS = """
        from enterprise_ai_native_permission_scope d
        join enterprise_ai_native_subject m on m.instance_id=1 and m.subject_type='DEPARTMENT'
            and m.subject_id=d.subject_id and m.state='VERIFIED'
        cross join lateral (
        """ + SCOPE_ROUTES + """
        ) desired
        where d.batch_id=?::uuid and d.subject_type='DEPARTMENT'
        """;
    private static final String TEAM_SCOPE = """
        and (?='ENTERPRISE' or ?='DEPARTMENT' and (d.subject_id=? or exists(select 1 from sys_dept dept
            where dept.dept_id=d.subject_id and (','||dept.ancestors||',') like '%,'||?::text||',%'))
            or ?='USER' and d.subject_id=(select dept_id from sys_user where user_id=?))
        """;
    private static List<Object> scopeArgs(Subject subject){ModelGrantPolicy.subject(subject.type().name(),subject.id());long id=Long.parseLong(subject.id());String type=subject.type().name();return List.of(type,type,id,type,id,id,id);}
    private static Object[] teamScopeArgs(Subject subject){long id=Long.parseLong(subject.id());String type=subject.type().name();return new Object[]{type,type,id,id,type,id};}
}

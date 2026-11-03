package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.model.*;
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

/** Actual PG migrations, D01 head and session commits; native management is an explicit fixture. */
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
        jdbc.execute("truncate enterprise_ai_session_key,enterprise_ai_desktop_session,enterprise_ai_origin_session,enterprise_ai_native_subject,enterprise_ai_native_permission_batch,enterprise_ai_control_outbox,enterprise_ai_model,enterprise_ai_provider,enterprise_ai_operation,enterprise_ai_impact_preview,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user,sys_dept restart identity cascade");
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','root','ROOT'),(101,100,'0,100','old','OLD'),(102,100,'0,100','new','NEW'),(103,100,'0,100','last','LAST')");
        jdbc.update("update enterprise_instance set state='READY',root_dept_id=100,organization_version=1,version=1 where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,dept_id) values(1,'admin','Admin','ACTIVE',100),(2,'employee','Employee','ACTIVE',101)");
        jdbc.update("insert into sys_user_role select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        jdbc.update("insert into sys_user_role select 2,role_id from sys_role where role_key='EMPLOYEE'");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),new CommandDigest(MAPPER,"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])));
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
        api=mock(NativeV1AdminAdapter.class);when(api.channelDigest()).thenReturn(CHANNEL);when(api.sessionAccessWriterProcess()).thenReturn(UUID.randomUUID().toString());
        service=new NativeSessionAccessService(journal,mock(NativeModelPermissionService.class),api,NativeSessionAdmissionService.CONTRACT);
        cleanup=new NativeSessionKeyCleanupRepository(store,keys,journal);copies=mock(GatewayCredentialDeliveryStore.class);
        securityCleanup=new NativeSessionKeyCleanupService(cleanup,keys,journal,api,copies,NativeSessionAdmissionService.CONTRACT);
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
        var credentials=new NativeProviderCredentialService(store,JSON,sessions,impacts,operations,new NativeSecretContentHmac("native-fixture","native-fixture:"+key),intents,beans.getBeanProvider(NativeCredentialApiAdapter.class),new org.dromara.web.enterprise.credential.NativeProviderIo(store));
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
    private String publishRoutes(List<NativeModelPermissionProjection.Route> routes,List<NativeModelPermissionProjection.Route> eligible){return store.tx(()->{
        store.lockInstance();String id=UUID.randomUUID().toString();
        var scopes=List.of(ModelGrantPolicy.subject("ENTERPRISE","1"),ModelGrantPolicy.subject("DEPARTMENT","100"),
            ModelGrantPolicy.subject("DEPARTMENT","101"),ModelGrantPolicy.subject("DEPARTMENT","102"),ModelGrantPolicy.subject("DEPARTMENT","103"),user);
        var current=jdbc.queryForMap("select version,policy_epoch,organization_version from enterprise_ai_control_state where instance_id=1");
        jdbc.update("insert into enterprise_ai_native_permission_batch(id,control_version,policy_epoch,organization_version,digest,scope_count,eligible_routes,catalog_digest) values(?::uuid,?,?,?, ?,?,?::jsonb,?)",id,current.get("version"),current.get("policy_epoch"),current.get("organization_version"),"d".repeat(64),scopes.size(),JSON.write(eligible),"e".repeat(64));
        for(var scope:scopes)
            jdbc.update("insert into enterprise_ai_native_permission_scope(batch_id,subject_type,subject_id,removed,models) values(?::uuid,?,?,false,?::jsonb)",id,scope.type().name(),Long.parseLong(scope.id()),JSON.write(routes));
        jdbc.update("insert into enterprise_ai_native_permission_head(instance_id,batch_id) values(1,?::uuid) on conflict(instance_id) do update set batch_id=excluded.batch_id",id);return id;
    });}
    private NativeSessionAccessRepository.Plan plan(){return journal.plan(admin,origin.reference(),CHANNEL);}
    private NativeSessionAccessRepository.Plan start(NativeSessionAccessRepository.Plan plan){return journal.start(admin,plan,UUID.randomUUID().toString()).orElseThrow();}
    private NativeV1AdminAdapter.SessionAccessWriteReceipt receipt(String state,Integer status){return new NativeV1AdminAdapter.SessionAccessWriteReceipt(state,status,Instant.now());}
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
        when(nativeModel.observeManaged(any())).thenAnswer(call->{var spec=call.getArgument(0,NativeModelApiAdapter.ManagedSpecification.class);return new NativeModelApiAdapter.ManagedObservation(spec.identity(),spec.commandId(),spec.pricing().parameters(),Instant.now());});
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
        String oldScopes=jdbc.queryForObject("select jsonb_agg(to_jsonb(s) order by subject_type,subject_id)::text from enterprise_ai_native_permission_scope s where batch_id=?::uuid",String.class,historical);
        var route=currentConfigurationRoute();assertNull(route.priceRevision());
        String batch=publishRoutes(List.of(route),List.of(route));
        assertEquals(List.of(route),new NativeModelPermissionRepository(store,JSON).desired(user).orElseThrow().scope().models());
        var sent=start(plan());assertEquals(batch,sent.batchId());assertEquals(List.of(route.nativeRoute()),sent.update().routes());
        assertEquals(nativeKey,sent.update().key());assertEquals(keys.read(origin).orElseThrow().specification(),sent.update().original());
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
    private String calculateEvents(){String batch=publish(List.of());store.tx(()->{
        store.lockInstance();jdbc.update("insert into enterprise_ai_native_permission_calculation(event_id,batch_id) select id,?::uuid from enterprise_ai_control_outbox e where not exists(select 1 from enterprise_ai_native_permission_calculation c where c.event_id=e.id)",batch);return null;
    });return batch;}
    private void originalNativeRead(){when(api.observeSessionAccess(any())).thenAnswer(call->{
        assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
        var update=call.getArgument(0,NativeSessionKeyContract.AccessUpdate.class);
        return Optional.of(new NativeV1AdminAdapter.SessionAccessObservation(update.key(),update.original().binding(),update.original().routes(),false,Instant.now()));
    });}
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
    @Test void logoutCleanupCannotOvertakeAnUnknownAuthorizationWriter(){
        var original=start(plan());revoke(origin.reference());
        when(api.observeTrackedSessionAccessUpdate(original.process(),original.id(),original.token(),original.update())).thenAnswer(call->{
            assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());return receipt("NOT_FOUND",null);
        });securityCleanup.tick();assertEquals("PENDING",cleanupState(origin.reference()));
        assertEquals("SEND_CLAIMED",journal.get(original.id()).state());verify(api,never()).deleteSession(any(),any());
        mutate("update enterprise_ai_session_key set cleanup_state='CONFIRMED',cleanup_checked_at=clock_timestamp() where session_ref=?::uuid",origin.reference());
        retryCleanup(origin.reference());when(api.observeTrackedSessionAccessUpdate(original.process(),original.id(),original.token(),original.update())).thenReturn(receipt("REJECTED",403));
        when(api.deleteSession(original.update().original(),nativeKey)).thenAnswer(call->{assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());return true;});
        securityCleanup.tick();assertEquals("CONFIRMED",cleanupState(origin.reference()));assertEquals("REJECTED",journal.get(original.id()).state());
        verify(api,times(2)).observeTrackedSessionAccessUpdate(original.process(),original.id(),original.token(),original.update());
        verify(api).deleteSession(original.update().original(),nativeKey);verify(api,never()).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
        verify(api,never()).generateSession(any(),any());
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

    @Test void initialPassCoversMoreThanOnePageAndDoesNotRetryOnLaterTicks(){
        for(int i=0;i<36;i++)addSession(i);
        controlEvent("USER",2);calculateEvents();var actual=new ConcurrentHashMap<String,NativeSessionKeyContract.AccessUpdate>();
        when(api.observeSessionAccess(any())).thenAnswer(call->{
            assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
            var update=call.getArgument(0,NativeSessionKeyContract.AccessUpdate.class);boolean changed=actual.containsKey(update.original().sessionRef());
            return Optional.of(new NativeV1AdminAdapter.SessionAccessObservation(update.key(),changed?update.binding():update.original().binding(),changed?update.routes():update.original().routes(),changed,Instant.now()));
        });
        when(api.sendTrackedSessionAccessUpdate(any(),any(),any(),any())).thenAnswer(call->{
            assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
            var update=call.getArgument(3,NativeSessionKeyContract.AccessUpdate.class);actual.put(update.original().sessionRef(),update);return receipt("SUCCEEDED",200);
        });
        service.firstAttempt();service.firstAttempt();
        assertEquals(37,journal.view(admin,user).nativeReadbackMatched());assertEquals(37,actual.size());
        verify(api,times(37)).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox where state<>'PENDING'",Integer.class),"Initial-pass markers must not claim native adoption");
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_desktop_session where revoked_at is not null",Integer.class));
    }
    @Test void rejectedInitialAttemptWaitsForAnExplicitAdministratorAction(){
        controlEvent("USER",2);calculateEvents();originalNativeRead();
        when(api.sendTrackedSessionAccessUpdate(any(),any(),any(),any())).thenReturn(receipt("REJECTED",403));
        service.firstAttempt();service.firstAttempt();
        verify(api,times(1)).sendTrackedSessionAccessUpdate(any(),any(),any(),any());assertEquals(1,journal.view(admin,user).retryRequired());
        service.reconcile(admin,"USER","2");verify(api,times(2)).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
        assertNull(jdbc.queryForObject("select revoked_at from enterprise_ai_desktop_session where ref=?::uuid",Timestamp.class,origin.reference()));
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
        verify(api,never()).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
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
    @Test void staleInitialSourceStopsAndNewBusinessChangeNeverRetriesAnUnknownOriginal(){
        controlEvent("USER",2);calculateEvents();var first=journal.claimFirstAttempt().orElseThrow();
        controlEvent("USER",2);calculateEvents();assertEquals(List.of(),journal.firstCandidates(first,"00000000-0000-0000-0000-000000000000"));
        var unknown=start(plan());originalNativeRead();service.firstAttempt();
        verify(api,never()).observeSessionAccess(any());verify(api,never()).observeTrackedSessionAccessUpdate(any(),any(),any(),any());
        verify(api,never()).sendTrackedSessionAccessUpdate(any(),any(),any(),any());assertEquals("SEND_CLAIMED",journal.get(unknown.id()).state());
    }
    @Test void departmentFirstPassFindsEmployeesWhoMovedOutAndExcludesOtherUsers(){
        controlEvent("USER",1);calculateEvents();service.firstAttempt();verify(api,never()).observeSessionAccess(any());
        jdbc.update("update sys_user set dept_id=102 where user_id=2");controlEvent("DEPARTMENT",101);calculateEvents();
        originalNativeRead();when(api.sendTrackedSessionAccessUpdate(any(),any(),any(),any())).thenReturn(receipt("REJECTED",403));
        service.firstAttempt();verify(api,times(1)).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
        var updated=jdbc.queryForObject("select target::text from enterprise_ai_session_key_access_write",String.class);
        var target=JSON.read(updated,NativeSessionKeyContract.AccessUpdate.class);assertEquals("dw-team-new",target.binding().teamId());assertEquals(nativeKey,target.key());
    }
    @Test void qualificationOnlyPublicationGetsOneInitialPassAndUnchangedScopesDoNotRetryFailures(){
        String before=publish(List.of("200"));originalNativeRead();service.firstAttempt();
        verify(api,never()).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
        String expired=publish(List.of());assertEquals(before,jdbc.queryForObject("select previous_batch_id::text from enterprise_ai_native_permission_batch where id=?::uuid",String.class,expired));
        when(api.sendTrackedSessionAccessUpdate(any(),any(),any(),any())).thenReturn(receipt("REJECTED",403));
        service.firstAttempt();service.firstAttempt();verify(api,times(1)).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
        publish(List.of());service.firstAttempt();verify(api,times(1)).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
        String recovered=publish(List.of("200"));service.firstAttempt();
        assertEquals(recovered,journal.get(jdbc.queryForObject("select id::text from enterprise_ai_session_key_access_write order by created_at desc limit 1",String.class)).batchId());
        verify(api,times(1)).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox",Integer.class));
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

    @Test void concurrentAdministratorsShareOneIntentAndOnlyOneFinalSendClaim() throws Exception {
        var executor=Executors.newFixedThreadPool(6);
        try{
            var work=new ArrayList<Callable<Optional<NativeSessionAccessRepository.Plan>>>();
            for(int i=0;i<12;i++)work.add(()->journal.start(admin,plan(),UUID.randomUUID().toString()));
            long owners=0;for(var future:executor.invokeAll(work))if(future.get().isPresent())owners++;
            assertEquals(1,owners);assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_session_key_access_write",Integer.class));
        }finally{executor.shutdownNow();}
    }
    @Test void newHeadWithSameVersionsCannotReuseOrClaimStaleAuthorization(){
        var old=plan();String latest=publish(List.of("200"));
        assertTrue(journal.start(admin,old,UUID.randomUUID().toString()).isEmpty());
        mutate("update enterprise_ai_session_key_access_write set state='SEND_CLAIMED',send_token=?::uuid,sender_process_id=?::uuid where id=?::uuid",UUID.randomUUID().toString(),UUID.randomUUID().toString(),old.id());
        var next=plan();assertEquals(latest,next.batchId());assertEquals(List.of("dw-model-200-r1-p2"),next.update().routes());
        assertEquals("SUPERSEDED",journal.get(old.id()).state());assertNotEquals(old.id(),next.id());
    }
    @Test void unknownOriginalBlocksNewerSourceAndLateReceiptRetainsOriginalIdentity(){
        var old=start(plan());publish(List.of("200"));journal.receipt(old,receipt("NOT_FOUND",null));
        assertEquals(old.id(),plan().id());assertEquals(old.update(),plan().update());
        assertTrue(journal.start(admin,plan(),UUID.randomUUID().toString()).isEmpty());
        assertEquals(1,journal.view(admin,user).writeUnknown());
        var done=journal.receipt(old,receipt("SUCCEEDED",200));assertEquals(old.token(),done.token());assertEquals(old.process(),done.process());
        var latest=plan();assertNotEquals(old.id(),latest.id());assertEquals(List.of("dw-model-200-r1-p2"),latest.update().routes());
        assertEquals(nativeKey,latest.update().key());assertEquals(86400,latest.update().original().durationSeconds());
    }
    @Test void completedRejectionRequiresNextManualActionAndPreservesCompletedKeys(){
        when(api.observeSessionAccess(any())).thenAnswer(call->{var update=call.getArgument(0,NativeSessionKeyContract.AccessUpdate.class);
            return Optional.of(new NativeV1AdminAdapter.SessionAccessObservation(update.key(),update.original().binding(),update.original().routes(),false,Instant.now()));});
        when(api.sendTrackedSessionAccessUpdate(any(),any(),any(),any())).thenReturn(receipt("REJECTED",403));
        var failed=service.reconcile(admin,"USER","2");assertEquals(1,failed.retryRequired());assertEquals(0,failed.nativeReadbackMatched());
        assertEquals(List.of("NATIVE_KEY_UPDATE_REJECTED"),failed.failureCodes());
        verify(api,times(1)).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
        doAnswer(call->{var update=call.getArgument(0,NativeSessionKeyContract.AccessUpdate.class);
            return Optional.of(new NativeV1AdminAdapter.SessionAccessObservation(update.key(),update.binding(),update.routes(),update.routes().isEmpty(),Instant.now()));}).when(api).observeSessionAccess(any());
        var complete=service.reconcile(admin,"USER","2");assertEquals(1,complete.nativeReadbackMatched());assertEquals("UNVERIFIED",complete.effectivenessState());
        assertEquals(List.of(),journal.candidates(admin,user,8));service.reconcile(admin,"USER","2");
        assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_session_key_access_write",Integer.class));
        verify(api,times(1)).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
        assertNull(jdbc.queryForObject("select revoked_at from enterprise_ai_desktop_session where ref=?::uuid",Timestamp.class,origin.reference()));
    }
    @Test void movedEmployeeUpdatesTeamAndAncestorTagsWithoutChangingOriginalKeyOrExpiry(){
        var original=plan();jdbc.update("update sys_user set dept_id=102 where user_id=2");publish(List.of());
        var current=plan();assertEquals("dw-team-new",current.update().binding().teamId());assertEquals(List.of("dw-tag-root","dw-tag-new"),current.update().binding().ancestorTags());
        assertEquals(original.update().key(),current.update().key());assertEquals(original.update().original(),current.update().original());
        assertTrue(current.update().routes().isEmpty());assertTrue(current.update().target().blocked());
        assertEquals(List.of(origin.reference()),journal.candidates(admin,ModelGrantPolicy.subject("DEPARTMENT","101"),8));
        journal.receipt(start(current),receipt("SUCCEEDED",200));
        jdbc.update("update sys_user set dept_id=103 where user_id=2");publish(List.of());plan();
        assertEquals(List.of(origin.reference()),journal.candidates(admin,ModelGrantPolicy.subject("DEPARTMENT","102"),8),
            "A second move must retain the intermediate department's native binding in manual reconciliation");
    }
    @Test void logoutOrAdministratorRevocationBeforeCommitPreventsNewWrite(){
        var unsent=plan();jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",origin.reference());
        assertTrue(journal.start(admin,unsent,UUID.randomUUID().toString()).isEmpty());
        jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=1");
        assertThrows(EnterpriseException.class,()->journal.start(admin,unsent,UUID.randomUUID().toString()));
    }
    @Test void rawSqlCannotReplaceTargetSenderEvidenceOrClaimWithoutCurrentSource(){
        var owned=start(plan());
        mutate("delete from enterprise_ai_session_key_access_write where id=?::uuid",owned.id());
        mutate("update enterprise_ai_session_key_access_write set target=jsonb_set(target,'{key,fingerprint}',to_jsonb(?::text)) where id=?::uuid","f".repeat(64),owned.id());
        mutate("update enterprise_ai_session_key_access_write set send_token=?::uuid where id=?::uuid",UUID.randomUUID().toString(),owned.id());
        mutate("update enterprise_ai_session_key_access_write set state='NOT_STARTED',send_token=null,sender_process_id=null where id=?::uuid",owned.id());
        mutate("update enterprise_ai_session_key_access_write set state='SUCCEEDED' where id=?::uuid",owned.id());
        mutate("insert into enterprise_ai_session_key_access_write(id,session_ref,batch_id,target,channel_digest) values(?::uuid,?::uuid,?::uuid,?::jsonb,?)",UUID.randomUUID().toString(),origin.reference(),owned.batchId(),JSON.write(owned.update()),CHANNEL);
    }
    @Test void rawSqlRejectsForgedRoutesAndOriginalExpiryBeforeAnySend(){
        var expected=plan();jdbc.update("update enterprise_ai_session_key_access_write set state='SUPERSEDED' where id=?::uuid",expected.id());
        var forged=JSON.map(expected.update());forged.put("routes",List.of("dw-model-200-r1-p2"));
        mutate("insert into enterprise_ai_session_key_access_write(id,session_ref,batch_id,target,channel_digest) values(?::uuid,?::uuid,?::uuid,?::jsonb,?)",UUID.randomUUID().toString(),origin.reference(),expected.batchId(),JSON.write(forged),CHANNEL);
        forged=JSON.map(expected.update());forged.put("key",new LiteLlmAdminAdapter.NativeKey(nativeKey.fingerprint(),nativeKey.alias(),nativeKey.expiresAt().plusSeconds(1)));
        mutate("insert into enterprise_ai_session_key_access_write(id,session_ref,batch_id,target,channel_digest) values(?::uuid,?::uuid,?::uuid,?::jsonb,?)",UUID.randomUUID().toString(),origin.reference(),expected.batchId(),JSON.write(forged),CHANNEL);
    }
    @Test void sessionProfileLegacyObserverOnlyTakesOverAlreadyClaimedOriginalWrites(){
        var legacy=new NativeModelPermissionSyncRepository(store,JSON);assertEquals(4,legacy.plan(CHANNEL));
        assertTrue(legacy.claimOriginal(CHANNEL).isEmpty(),"The session profile cannot acquire an unsent Team update");
        var work=legacy.claim(CHANNEL).orElseThrow();String process=UUID.randomUUID().toString();
        var original=legacy.start(work,CHANNEL,process).orElseThrow();
        jdbc.update("update enterprise_ai_native_permission_team_write set worker_until=clock_timestamp()-interval '1 second' where id=?::uuid",work.id());
        var observer=legacy.claimOriginal(CHANNEL).orElseThrow();assertEquals(original.id(),observer.id());
        var retained=legacy.get(original.id());assertEquals(original.token(),retained.sendToken());assertEquals(process,retained.senderProcessId());
        assertTrue(legacy.start(observer,CHANNEL,UUID.randomUUID().toString()).isEmpty(),"Taking over observation never creates another send");
    }
}

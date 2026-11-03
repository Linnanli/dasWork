package org.dromara.web.enterprise.model;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.NativeProviderCredentialQueryService;
import org.dromara.web.enterprise.integration.*;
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
import java.util.*;
import java.util.concurrent.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Real migrations/PG/command/audit. Web-origin is a fixture; no native model save or adoption is claimed. */
@Tag("integration") @Testcontainers
class NativeModelMappingIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    private static final JsonMapper MAPPER=JsonMapper.builder().build();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine").withImagePullPolicy(ignored->false)
        .withEnv("POSTGRES_DB","native_mapping").withEnv("POSTGRES_USER","native_mapping").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private final EnterpriseActor actor=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private JdbcTemplate jdbc;private EnterpriseStore store;private NativeModelCatalogService service;private EnterpriseSessions sessions;
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup(){
        var data=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/native_mapping","native_mapping",PASSWORD);
        jdbc=new JdbcTemplate(data);jdbc.execute("truncate enterprise_ai_model,enterprise_ai_provider,enterprise_command,enterprise_command_claim,sys_user_role,sys_user,enterprise_audit,sys_oper_log restart identity cascade");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values(1,'fixture.admin','管理员','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        var digest=new CommandDigest(MAPPER,"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32]));
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),digest);
        store.tx(()->{jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version,native_credential_name) values(42,'fixture',1,'dw-provider-42-managed')");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(42,1,'OPENAI_CHAT_COMPLETIONS_V1','https://offline.invalid/v1')");
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(90,'fixture-model','模型甲'),(91,'fixture-model-b','模型乙')");return null;});
        sessions=mock(EnterpriseSessions.class);service=new NativeModelCatalogService(store,sessions,new AiJson(MAPPER),new AiCatalogPolicy("offline.invalid","CNY"),digest,new AiControlService(jdbc),null,null,null);
    }
    private SaveMapping input(String version,String upstream){return new SaveMapping("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"保存当前映射",version,null,"42","1",upstream,"stable",List.of("TEXT"),8192L,1024L,List.of());}
    private RevisionResult save(String version,String upstream){return service.saveMapping(actor,"origin","90",input(version,upstream));}
    private long count(String table){return jdbc.queryForObject("select count(*) from "+table,Long.class);}
    private void code(String expected,Runnable call){assertEquals(expected,assertThrows(EnterpriseException.class,call::run).code());}
    @Test void savesAndEditsCurrentBindingWithoutCredentialVersionOperationOrNativeIo(){
        assertNull(service.currentMapping(actor,"90").mapping());var first=save("1","first");
        assertEquals("dw-provider-42-managed",first.revision().nativeCredentialName());assertNull(first.revision().credentialVersion());
        assertEquals("BOUND_CONFIGURATION_UNVERIFIED",first.revision().credentialSourceState());
        assertEquals("2",first.modelVersion());assertEquals(first.revision(),service.currentMapping(actor,"90").mapping());
        var edited=save("2","second");assertEquals("2",edited.revision().revision());assertEquals("second",service.currentMapping(actor,"90").mapping().upstreamModel());
        assertEquals(first.revision(),service.getRevision(actor,"90","1"));assertNotEquals(first.revision().configDigest(),edited.revision().configDigest());
        assertEquals(0,count("enterprise_ai_operation"));assertEquals(0,count("enterprise_ai_native_provider_credential"));assertEquals(0,count("enterprise_ai_native_model_intent"));
        assertEquals(2,count("enterprise_command"));assertEquals(2,count("enterprise_audit"));assertEquals(2,count("sys_oper_log"));
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=90",Boolean.class));
        assertEquals(2,new NativeProviderCredentialQueryService(store).references(42).nativeModelMappings());
    }
    @Test void commandReplayRetainsOriginalReceiptAndDifferentPayloadCannotReuseIt(){
        var input=input("1","first");var first=service.saveMapping(actor,"origin","90",input);save("2","second");
        assertEquals(first,service.saveMapping(actor,"origin","90",input));assertEquals(2,count("enterprise_ai_native_model_mapping"));
        var changed=new SaveMapping(input.contractVersion(),input.executionBackend(),input.commandId(),input.reason(),input.expectedVersion(),null,"42","1","changed","stable",List.of("TEXT"),8192L,1024L,List.of());
        assertThrows(EnterpriseException.class,()->service.saveMapping(actor,"origin","90",changed));
        code("VERSION_CONFLICT",()->save("1","stale"));assertEquals(2,count("enterprise_ai_native_model_mapping"));
    }
    @Test void noAssociationArchivedProviderAndRevokedActorCannotCreateBinding(){
        store.tx(()->{jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(43,'without-credential',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(43,1,'OPENAI_CHAT_COMPLETIONS_V1','https://offline.invalid/v1')");return null;});
        code("NATIVE_CREDENTIAL_SOURCE_UNAVAILABLE",()->service.saveMapping(actor,"origin","90",new SaveMapping("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"无凭据来源","1",null,"43","1","first","stable",List.of("TEXT"),8192L,1024L,List.of())));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_provider set native_credential_name=null where id=42"));
        jdbc.update("update enterprise_ai_provider set state='ARCHIVED' where id=42");code("NATIVE_CREDENTIAL_SOURCE_UNAVAILABLE",()->save("1","first"));
        jdbc.update("update sys_user set account_status='DISABLED' where user_id=1");assertThrows(EnterpriseException.class,()->save("1","first"));assertEquals(0,count("enterprise_ai_native_model_mapping"));
    }
    @Test void failedCommitOriginAndAuditRollBackMappingPointerRevisionAndCommand(){
        doThrow(new EnterpriseException("AUTH_REVOKED",401,"fixture revoked")).when(sessions).requireAiOriginCommit(1,1,"origin");code("AUTH_REVOKED",()->save("1","first"));
        doNothing().when(sessions).requireAiOriginCommit(1,1,"origin");
        jdbc.execute("create function fixture_reject_mapping_audit() returns trigger language plpgsql as $$ begin raise exception 'fixture unavailable'; end $$");
        jdbc.execute("create trigger fixture_mapping_audit before insert on enterprise_audit for each row execute function fixture_reject_mapping_audit()");
        try{assertThrows(DataAccessException.class,()->save("1","first"));assertNull(service.currentMapping(actor,"90").mapping());assertEquals(0,count("enterprise_ai_model_revision"));assertEquals(0,count("enterprise_command"));}
        finally{jdbc.execute("drop trigger fixture_mapping_audit on enterprise_audit");jdbc.execute("drop function fixture_reject_mapping_audit()");}
    }
    @Test void oneNativeNameSupportsMultipleModelsAndImportedLegacyNameWithoutHistoricalOperations(){
        jdbc.update("update enterprise_ai_provider set native_credential_name='dw-provider-42-c7' where id=42");var first=save("1","first");
        var second=service.saveMapping(actor,"origin","91",input("1","second"));assertEquals(first.revision().nativeCredentialName(),second.revision().nativeCredentialName());
        assertEquals("dw-provider-42-c7",service.currentMapping(actor,"90").mapping().nativeCredentialName());assertEquals(0,count("enterprise_ai_operation"));
    }
    @Test void incompleteDraftIsRetainedAndBoundsStillRejectInvalidConfiguration(){
        var value=save("1",null);assertEquals(List.of("upstreamModel"),value.revision().missingFields());assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=90",Boolean.class));
        var invalid=new SaveMapping("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"invalid","2",null,"42","1","first","stable",List.of("TEXT"),100L,101L,List.of());
        code("VALIDATION_ERROR",()->service.saveMapping(actor,"origin","90",invalid));assertEquals(1,count("enterprise_ai_native_model_mapping"));
    }
    @Test void mappingIsImmutableAndCurrentPointerCannotBeRewoundClearedOrForged(){
        save("1","first");save("2","second");
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_model_mapping set native_credential_name='dw-provider-42-c7' where model_id=90"));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_model_mapping where model_id=90"));
        for(String pointer:List.of("1","null","99"))assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_model set current_native_mapping_revision="+pointer+",version=version+1 where id=90"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_model set current_native_mapping_revision=2,version=version+1 where id=91"));
        assertEquals("2",service.currentMapping(actor,"90").mapping().revision());
    }
    @Test void mappingGuardRejectsMissingMixedAndCrossProviderCredentialSources(){
        save("1","first");
        for(String values:List.of("null,null,null","'dw-provider-43-managed',null,null","'dw-provider-42-managed',1,null")){
            String[] source=values.split(",");
            var failure=assertThrows(DataAccessException.class,()->store.tx(()->{
                jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) select model_id,9,provider_id,provider_config_version,config_digest,snapshot from enterprise_ai_model_revision where model_id=90 and revision=1");
                jdbc.update("insert into enterprise_ai_native_model_mapping(model_id,model_revision,provider_id,native_credential_name,credential_version,credential_operation_id,origin_command_id,actor_id) values(90,9,42,"+source[0]+","+source[1]+","+source[2]+",?,1)",UUID.randomUUID().toString());return null;
            }));
            String expected=source[0].equals("null")?"native mapping requires matching original ACK":source[0].contains("43")?
                "current native mapping requires matching provider association":"enterprise_ai_native_mapping_source_kind";
            assertTrue(failure.getMostSpecificCause().getMessage().contains(expected),failure.getMostSpecificCause().getMessage());
        }
        assertEquals(1,count("enterprise_ai_native_model_mapping"));
    }
    @Test void concurrentSavesWithSameVersionHaveOneCommittedCurrentBinding() throws Exception {
        var gate=new CountDownLatch(1);
        try(var executor=Executors.newFixedThreadPool(2)){
            var first=executor.submit(()->{gate.await();try{return save("1","first").revision().upstreamModel();}catch(EnterpriseException failure){return failure.code();}});
            var second=executor.submit(()->{gate.await();try{return save("1","second").revision().upstreamModel();}catch(EnterpriseException failure){return failure.code();}});
            gate.countDown();var results=List.of(first.get(15,TimeUnit.SECONDS),second.get(15,TimeUnit.SECONDS));
            assertEquals(1,results.stream().filter("VERSION_CONFLICT"::equals).count());
            assertTrue(results.contains(service.currentMapping(actor,"90").mapping().upstreamModel()));
        }
        assertEquals(1,count("enterprise_ai_native_model_mapping"));assertEquals(1,count("enterprise_command"));assertEquals(1,count("enterprise_audit"));
    }
    @Test void nativeAssociationAndValidBusinessFieldsStillNeedCommittedReceipt(){
        var failure=assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()->{
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(90,1,42,1,repeat('a',64),'{}')");
            jdbc.update("insert into enterprise_ai_native_model_mapping(model_id,model_revision,provider_id,native_credential_name,origin_command_id,actor_id) values(90,1,42,'dw-provider-42-managed',?,1)",UUID.randomUUID().toString());return null;
        }));
        assertTrue(failure.getMostSpecificCause().getMessage().contains("requires committed business receipt") ||
            failure.getMostSpecificCause().getMessage().contains("enterprise_ai_native_model_mapping_origin_command_id_fkey"));
        assertEquals(0,count("enterprise_ai_model_revision"));assertEquals(0,count("enterprise_ai_native_model_mapping"));
    }
}

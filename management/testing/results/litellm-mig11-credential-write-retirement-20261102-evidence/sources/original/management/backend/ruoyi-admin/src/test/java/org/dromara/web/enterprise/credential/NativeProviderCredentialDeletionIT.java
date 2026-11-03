package org.dromara.web.enterprise.credential;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Real PG/migrations/commands and concurrency; native management and Web origin are explicit fixtures. */
@Tag("integration") @Testcontainers
class NativeProviderCredentialDeletionIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    private static final JsonMapper MAPPER=JsonMapper.builder().build();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine").withImagePullPolicy(ignored->false)
        .withEnv("POSTGRES_DB","credential_delete").withEnv("POSTGRES_USER","credential_delete").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private final EnterpriseActor actor=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private JdbcTemplate jdbc;private EnterpriseStore store;private EnterpriseSessions sessions;private AiJson json;
    private NativeCredentialApiAdapter api;private NativeModelApiAdapter models;private NativeProviderIo io;
    private NativeProviderCredentialDeletionService deletions;private NativeProviderCredentialService saves;
    private NativeModelCatalogService catalog;private NativeModelConfigurationService configurations;private NativeModelDeletionService modelDeletions;
    @BeforeAll static void context(){var beans=new org.springframework.beans.factory.support.DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup(){
        var data=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/credential_delete","credential_delete",PASSWORD);
        jdbc=new JdbcTemplate(data);jdbc.execute("truncate enterprise_ai_model,enterprise_ai_provider,enterprise_command,enterprise_command_claim,sys_user_role,sys_user,enterprise_audit,sys_oper_log restart identity cascade");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values(1,'fixture.admin','管理员','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        var digest=new CommandDigest(MAPPER,"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32]));
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),digest);sessions=mock(EnterpriseSessions.class);json=new AiJson(MAPPER);io=new NativeProviderIo(store);
        store.tx(()->{
            for(long id:List.of(42L,43L,44L)){
                jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version,native_credential_name) values(?,?,1,?)",id,"fixture-"+id,ref(id).name());
                jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(?,1,'OPENAI_CHAT_COMPLETIONS_V1','https://offline.invalid/v1')",id);
            }
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(90,'fixture-model','模型甲'),(91,'fixture-model-b','模型乙')");return null;
        });
        api=mock(NativeCredentialApiAdapter.class);models=mock(NativeModelApiAdapter.class);var beans=new StaticListableBeanFactory();beans.addBean("credential",api);beans.addBean("model",models);
        deletions=new NativeProviderCredentialDeletionService(store,sessions,json,beans.getBeanProvider(NativeCredentialApiAdapter.class),io);
        saves=new NativeProviderCredentialService(store,json,sessions,null,null,null,null,beans.getBeanProvider(NativeCredentialApiAdapter.class),io);
        catalog=new NativeModelCatalogService(store,sessions,json,new AiCatalogPolicy("offline.invalid","CNY"),digest,new AiControlService(jdbc),null,null,null);
        configurations=new NativeModelConfigurationService(store,sessions,json,new AiCatalogPolicy("offline.invalid","CNY"),new AiControlService(jdbc),beans.getBeanProvider(NativeModelApiAdapter.class),catalog);
        modelDeletions=new NativeModelDeletionService(store,sessions,json,new AiControlService(jdbc),beans.getBeanProvider(NativeModelApiAdapter.class));
        doAnswer(call->{outsideTransaction();return new NativeCredentialApiAdapter.ManagedDeleteAcknowledgement(call.getArgument(0),Instant.now());}).when(api).deleteManaged(any());
        doAnswer(call->{outsideTransaction();return new NativeCredentialApiAdapter.ManagedObservation(call.getArgument(0),false,List.of(),Instant.now());}).when(api).inspect(any());
        doAnswer(call->{outsideTransaction();return new NativeCredentialApiAdapter.SaveAcknowledgement(call.getArgument(0),Instant.now());}).when(api).saveApiKey(any(),any());
        nativeSuccess();
        doAnswer(call->new NativeModelApiAdapter.ManagedDeleteAcknowledgement(call.getArgument(0),Instant.now())).when(models).deleteManaged(any());
        doAnswer(call->new NativeModelApiAdapter.ManagedDeletionObservation(call.getArgument(0),"NOT_VISIBLE",Instant.now())).when(models).observeManagedDeletion(any());
    }
    private void nativeSuccess(){
        doAnswer(call->{outsideTransaction();var spec=call.getArgument(0,NativeModelApiAdapter.ManagedSpecification.class);return new NativeModelApiAdapter.ManagedWriteAcknowledgement(spec.identity(),spec.commandId(),Instant.now());}).when(models).createManaged(any());
        doAnswer(call->{outsideTransaction();var spec=call.getArgument(0,NativeModelApiAdapter.ManagedSpecification.class);return new NativeModelApiAdapter.ManagedWriteAcknowledgement(spec.identity(),spec.commandId(),Instant.now());}).when(models).updateManaged(any());
        doAnswer(call->{outsideTransaction();var spec=call.getArgument(0,NativeModelApiAdapter.ManagedSpecification.class);return new NativeModelApiAdapter.ManagedObservation(spec.identity(),spec.commandId(),spec.pricing().parameters(),Instant.now());}).when(models).observeManaged(any());
    }
    private static void outsideTransaction(){assertFalse(TransactionSynchronizationManager.isActualTransactionActive());}
    private static NativeCredentialApiAdapter.ManagedReference ref(long id){return NativeCredentialApiAdapter.ManagedReference.forProvider(id);}
    private String providerVersion(long id){return jdbc.queryForObject("select version::text from enterprise_ai_provider where id=?",String.class,id);}
    private String modelVersion(long id){return jdbc.queryForObject("select version::text from enterprise_ai_model where id=?",String.class,id);}
    private NativeProviderCredentialDeletionService.Delete input(long id){return new NativeProviderCredentialDeletionService.Delete("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"明确手动删除凭据",providerVersion(id),jdbc.queryForObject("select native_credential_generation::text from enterprise_ai_provider where id=?",String.class,id),true);}
    private NativeProviderCredentialContracts.Save secret(){return new NativeProviderCredentialContracts.Save("LITELLM_NATIVE_V1",LITELLM_DB_API,"重新保存凭据","synthetic-only".toCharArray());}
    private void mapping(long model,long provider){catalog.saveMapping(actor,"origin",String.valueOf(model),new SaveMapping("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"明确改绑",modelVersion(model),null,String.valueOf(provider),"1","fixture","stable",List.of("TEXT"),8192L,1024L,List.of()));}
    private ConfigurationView saveModel(long model){return configurations.save(actor,"origin",String.valueOf(model),new SaveConfiguration("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"保存改绑后的配置",modelVersion(model),jdbc.queryForObject("select current_native_mapping_revision::text from enterprise_ai_model where id=?",String.class,model),new NativeModelPricing.Edit("CNY",Map.of()),"测试报价"));}
    private void deleteModel(long model){assertEquals("DELETED",modelDeletions.delete(actor,"origin",String.valueOf(model),new NativeModelDeletionService.Delete("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"手动删除模型",modelVersion(model),true)).state());}
    private List<Long> bindings(long provider){return jdbc.queryForList("select model_id from enterprise_ai_current_native_credential_binding where provider_id=? order by model_id",Long.class,provider);}

    @Test void deletesOnlyUnboundCredentialRetainsOriginalReceiptAndAllowsExplicitNewSave(){
        var request=input(42);var result=deletions.delete(actor,"origin","42",request);
        assertEquals("DELETED",result.state());assertEquals("ABSENT",result.visibility());assertEquals("WORKER_LOCAL",result.scope());assertNotNull(result.acknowledgedAt());
        assertNull(jdbc.queryForObject("select native_credential_name from enterprise_ai_provider where id=42",String.class));
        assertEquals(result,deletions.delete(actor,"origin","42",request));verify(api,times(1)).deleteManaged(ref(42));verify(api,times(1)).inspect(ref(42));
        var original=(Map<?,?>)store.commandResult(actor,request.commandId()).get("result");assertEquals("SENDING",original.get("state"));assertEquals("2",original.get("providerVersion"));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_audit where action='AI_NATIVE_CREDENTIAL_DELETE'",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Integer.class));
        assertTrue(new NativeProviderCredentialQueryService(store).summary(42,null).maskedLabel().contains("已手动删除"));
        assertEquals("SAVED",saves.save(actor,"origin","42",secret()).state());assertEquals(ref(42).name(),jdbc.queryForObject("select native_credential_name from enterprise_ai_provider where id=42",String.class));
        var historical=deletions.current(actor,"42",request.commandId());assertEquals("DELETED",historical.state());assertFalse(historical.currentTarget());
        assertEquals("DELETED",deletions.delete(actor,"origin","42",request).state());verify(api,times(1)).deleteManaged(any());verify(api,times(1)).inspect(any());
    }
    @Test void disabledDraftBindingPreventsDeletionAndDatabaseClaimWithoutAnyNativeCheck(){
        mapping(90,42);assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=90",Boolean.class));
        var failure=assertThrows(EnterpriseException.class,()->deletions.delete(actor,"origin","42",input(42)));
        assertEquals("CREDENTIAL_HAS_CURRENT_BINDINGS",failure.code());assertEquals(List.of("90"),failure.details().get("modelIds"));verifyNoInteractions(api);
        assertThrows(DataAccessException.class,()->jdbc.update("insert into enterprise_ai_native_credential_deletion(command_id,provider_id,actor_id,provider_version,credential_generation,native_credential_name,state) values(?,42,1,2,1,'dw-provider-42-managed','SENDING')",UUID.randomUUID().toString()));
    }
    @Test void rebindDraftWithoutNativeDeploymentReleasesOnlyOldCurrentMapping(){
        mapping(90,42);mapping(90,43);assertTrue(bindings(42).isEmpty());assertEquals(List.of(90L),bindings(43));
        assertEquals("DELETED",deletions.delete(actor,"origin","42",input(42)).state());
        assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_mapping where model_id=90",Integer.class));
    }
    @Test void oldActualBindingSurvivesMappingEditUntilNewNativeSaveIsConfirmed(){
        mapping(90,42);saveModel(90);mapping(90,43);assertEquals(List.of(90L),bindings(42));assertEquals(List.of(90L),bindings(43));
        assertEquals("CREDENTIAL_HAS_CURRENT_BINDINGS",assertThrows(EnterpriseException.class,()->deletions.delete(actor,"origin","42",input(42))).code());
        saveModel(90);assertTrue(bindings(42).isEmpty());assertEquals(List.of(90L),bindings(43));assertEquals("DELETED",deletions.delete(actor,"origin","42",input(42)).state());
    }
    @Test void unresolvedUpdatesRetainPossibleBindingsAndLaterConfirmedSaveSupersedesTheirHistory(){
        mapping(90,42);saveModel(90);mapping(90,43);
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"lost update reply")).when(models).updateManaged(any());
        assertEquals("UNKNOWN",saveModel(90).state());mapping(90,44);assertEquals("UNKNOWN",saveModel(90).state());
        assertEquals(List.of(90L),bindings(42));assertEquals(List.of(90L),bindings(43));assertEquals(List.of(90L),bindings(44));
        assertEquals("CREDENTIAL_HAS_CURRENT_BINDINGS",assertThrows(EnterpriseException.class,()->deletions.delete(actor,"origin","43",input(43))).code());
        nativeSuccess();assertEquals("SAVED",saveModel(90).state());assertTrue(bindings(42).isEmpty());assertTrue(bindings(43).isEmpty());
        assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_configuration where state='UNKNOWN'",Integer.class));
        assertEquals("DELETED",deletions.delete(actor,"origin","43",input(43)).state());
    }
    @Test void deletingModelReleasesItsBindingsAndRetainsMappingAndConfigurationHistory(){
        mapping(90,42);saveModel(90);deleteModel(90);assertTrue(bindings(42).isEmpty());
        assertEquals("DELETED",deletions.delete(actor,"origin","42",input(42)).state());
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_mapping",Integer.class));assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_configuration",Integer.class));
    }
    @Test void postWriteNativeErrorAndHistoricalMisclassifiedRejectionRetainPossibleActualBinding(){
        mapping(90,42);saveModel(90);mapping(90,43);
        doThrow(new EnterpriseException("NATIVE_MODEL_REJECTED",502,"native 400 after write cannot prove rollback")).when(models).updateManaged(any());
        var uncertain=saveModel(90);assertEquals("UNKNOWN",uncertain.state());assertEquals(List.of(90L),bindings(42));assertEquals(List.of(90L),bindings(43));
        // Reproduce the prior Java classifier, without rewriting an original command or terminal record.
        jdbc.update("update enterprise_ai_native_model_configuration set state='REJECTED',error_code='NATIVE_WRITE:NATIVE_MODEL_REJECTED' where command_id=?",uncertain.commandId());mapping(90,44);
        assertEquals("CREDENTIAL_HAS_CURRENT_BINDINGS",assertThrows(EnterpriseException.class,()->deletions.delete(actor,"origin","43",input(43))).code());
        nativeSuccess();saveModel(90);assertTrue(bindings(42).isEmpty());assertTrue(bindings(43).isEmpty());
        assertEquals("DELETED",deletions.delete(actor,"origin","43",input(43)).state());
    }
    @Test void lostAcknowledgementAndLocalAbsenceRemainUnknownWithoutResendOrClearingAssociation(){
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"lost delete reply")).when(api).deleteManaged(any());
        var request=input(42);assertEquals("UNKNOWN",deletions.delete(actor,"origin","42",request).state());
        assertEquals("UNKNOWN",deletions.current(actor,"42",null).state());assertEquals("UNKNOWN",deletions.delete(actor,"origin","42",request).state());verify(api,times(1)).deleteManaged(any());
        assertEquals(ref(42).name(),jdbc.queryForObject("select native_credential_name from enterprise_ai_provider where id=42",String.class));
        assertEquals("CREDENTIAL_DELETE_PENDING",assertThrows(EnterpriseException.class,()->deletions.delete(actor,"origin","42",input(42))).code());
        assertEquals("CREDENTIAL_DELETE_PENDING",assertThrows(EnterpriseException.class,()->saves.save(actor,"origin","42",secret())).code());
        assertEquals("CREDENTIAL_DELETE_PENDING",assertThrows(EnterpriseException.class,()->mapping(91,42)).code());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_provider set native_credential_generation=native_credential_generation+1 where id=42"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_credential_deletion set state='DELETED',visibility='ABSENT',observed_at=now()"));
    }
    @Test void ackWithUnavailableObservationFinishesByReadOnlyQueryAndKeepsOriginalAck(){
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"read unavailable")).when(api).inspect(any());
        var request=input(42);var first=deletions.delete(actor,"origin","42",request);assertEquals("UNKNOWN",first.state());assertNotNull(first.acknowledgedAt());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_credential_deletion set state='DELETED',visibility='ABSENT',observed_at=null"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_credential_deletion set state='DELETED',visibility='ABSENT',observed_at=acknowledged_at-interval '1 second'"));
        doAnswer(call->new NativeCredentialApiAdapter.ManagedObservation(call.getArgument(0),false,List.of(),Instant.now())).when(api).inspect(any());
        var last=deletions.current(actor,"42",null);assertEquals("DELETED",last.state());assertEquals(first.acknowledgedAt(),last.acknowledgedAt());verify(api,times(1)).deleteManaged(any());
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_credential_deletion"));assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_credential_deletion set state='UNKNOWN'"));
    }
    @Test void knownUnsentFailureIsTerminalAndOnlyNewExplicitCommandMayTryAgain(){
        doThrow(new EnterpriseException("NATIVE_CREDENTIAL_DELETE_NOT_SENT",409,"preflight failed")).when(api).deleteManaged(any());
        var request=input(42);assertEquals("FAILED",deletions.delete(actor,"origin","42",request).state());assertEquals("FAILED",deletions.delete(actor,"origin","42",request).state());
        verify(api,times(1)).deleteManaged(any());verify(api,never()).inspect(any());
        doAnswer(call->new NativeCredentialApiAdapter.ManagedDeleteAcknowledgement(call.getArgument(0),Instant.now())).when(api).deleteManaged(any());
        assertEquals("DELETED",deletions.delete(actor,"origin","42",input(42)).state());verify(api,times(2)).deleteManaged(any());
    }
    @Test void nativeIoDoesNotHoldBusinessTransactionAndDeletionFencesCompetingWriters() throws Exception {
        mapping(90,42);saveModel(90);deleteModel(90);
        var entered=new CountDownLatch(1);var release=new CountDownLatch(1);
        doAnswer(call->{outsideTransaction();entered.countDown();assertTrue(release.await(10,TimeUnit.SECONDS));return new NativeCredentialApiAdapter.ManagedDeleteAcknowledgement(call.getArgument(0),Instant.now());}).when(api).deleteManaged(any());
        try(var executor=Executors.newSingleThreadExecutor()){
            var pending=executor.submit(()->deletions.delete(actor,"origin","42",input(42)));assertTrue(entered.await(10,TimeUnit.SECONDS));
            try{
                assertEquals("CREDENTIAL_DELETE_PENDING",assertThrows(EnterpriseException.class,()->mapping(91,42)).code());
                assertEquals("NATIVE_PROVIDER_IO_BUSY",assertThrows(EnterpriseException.class,()->saves.save(actor,"origin","42",secret())).code());
                var mappingFailure=assertThrows(DataAccessException.class,()->jdbc.update("insert into enterprise_ai_native_model_mapping select * from enterprise_ai_native_model_mapping where model_id=90"));
                assertTrue(mappingFailure.getMostSpecificCause().getMessage().contains("credential deletion prevents new model bindings"));
                var configFailure=assertThrows(DataAccessException.class,()->jdbc.update("insert into enterprise_ai_native_model_configuration select * from enterprise_ai_native_model_configuration where model_id=90"));
                assertTrue(configFailure.getMostSpecificCause().getMessage().contains("credential deletion prevents new model bindings"));
                mapping(91,43);assertEquals(List.of(91L),bindings(43));
            }finally{release.countDown();}
            assertEquals("DELETED",pending.get(15,TimeUnit.SECONDS).state());
        }
    }
    @Test void liveCredentialOverwritePreventsDeletionAcceptanceWithoutChangingOrdinarySaveConcurrency(){
        try(var ignored=io.writing(42)){
            assertEquals("NATIVE_PROVIDER_IO_BUSY",assertThrows(EnterpriseException.class,()->deletions.delete(actor,"origin","42",input(42))).code());
            assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential_deletion",Integer.class));verifyNoInteractions(api);
        }
    }
    @Test void explicitConfirmationAndBothObjectAndCredentialVersionsAreCheckedBeforeSend(){
        var old=input(42);var no=new NativeProviderCredentialDeletionService.Delete(old.contractVersion(),old.executionBackend(),old.commandId(),old.reason(),old.expectedVersion(),old.expectedCredentialGeneration(),false);
        assertEquals("CREDENTIAL_DELETE_CONFIRMATION_REQUIRED",assertThrows(EnterpriseException.class,()->deletions.delete(actor,"origin","42",no)).code());
        saves.save(actor,"origin","42",secret());clearInvocations(api);
        assertEquals("CREDENTIAL_CHANGED",assertThrows(EnterpriseException.class,()->deletions.delete(actor,"origin","42",old)).code());
        var stale=input(42);jdbc.update("update enterprise_ai_provider set version=version+1 where id=42");
        assertEquals("VERSION_CONFLICT",assertThrows(EnterpriseException.class,()->deletions.delete(actor,"origin","42",stale)).code());verifyNoInteractions(api);
    }
    @Test void revokeDuringNativeIoRetainsAckButOnlyFreshAuthorizedActorCanFinishQuery(){
        doAnswer(call->{jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=1");return new NativeCredentialApiAdapter.ManagedDeleteAcknowledgement(call.getArgument(0),Instant.now());}).when(api).deleteManaged(any());
        assertEquals("AUTH_REVOKED",assertThrows(EnterpriseException.class,()->deletions.delete(actor,"origin","42",input(42))).code());
        assertNotNull(jdbc.queryForObject("select acknowledged_at from enterprise_ai_native_credential_deletion",Object.class));clearInvocations(api);
        assertEquals("AUTH_REVOKED",assertThrows(EnterpriseException.class,()->deletions.current(actor,"42",null)).code());verifyNoInteractions(api);
        var fresh=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,2,EnterpriseActor.WEB);
        assertEquals("DELETED",deletions.current(fresh,"42",null).state());verify(api,never()).deleteManaged(any());
    }
    @Test void importedCredentialNameIsExactAndCrossTargetCommandsCannotBeReused(){
        jdbc.update("update enterprise_ai_provider set native_credential_name='dw-provider-42-c7' where id=42");var request=input(42);
        assertEquals("DELETED",deletions.delete(actor,"origin","42",request).state());verify(api).deleteManaged(new NativeCredentialApiAdapter.ManagedReference(42,"dw-provider-42-c7"));
        assertThrows(EnterpriseException.class,()->deletions.delete(actor,"origin","43",request));verify(api,times(1)).deleteManaged(any());
        assertEquals("SAVED",saves.save(actor,"origin","42",secret()).state());verify(api).saveApiKey(eq(ref(42)),any());
    }
    @Test void auditFailureRollsBackAcceptanceAndNeverSendsNativeDelete(){
        jdbc.execute("create function fixture_reject_delete_audit() returns trigger language plpgsql as $$ begin raise exception 'fixture audit unavailable'; end $$");
        jdbc.execute("create trigger fixture_reject_delete_audit before insert on enterprise_audit for each row execute function fixture_reject_delete_audit()");
        try{assertThrows(DataAccessException.class,()->deletions.delete(actor,"origin","42",input(42)));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential_deletion",Integer.class));verifyNoInteractions(api);}
        finally{jdbc.execute("drop trigger fixture_reject_delete_audit on enterprise_audit");jdbc.execute("drop function fixture_reject_delete_audit()");}
    }
}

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

/** Real business migrations and command/audit behavior; the native HTTP adapter is a fixture. */
@Tag("integration") @Testcontainers
class NativeModelConfigurationIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    private static final JsonMapper MAPPER=JsonMapper.builder().build();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine").withImagePullPolicy(ignored->false)
        .withEnv("POSTGRES_DB","native_configuration").withEnv("POSTGRES_USER","native_configuration").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private final EnterpriseActor actor=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private JdbcTemplate jdbc;private EnterpriseStore store;private NativeModelCatalogService service;private EnterpriseSessions sessions;private NativeModelConfigurationService configurations;private org.dromara.web.enterprise.gateway.NativeModelApiAdapter nativeApi;
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup(){
        var data=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/native_configuration","native_configuration",PASSWORD);
        jdbc=new JdbcTemplate(data);jdbc.execute("truncate enterprise_ai_model,enterprise_ai_provider,enterprise_command,enterprise_command_claim,sys_user_role,sys_user,enterprise_audit,sys_oper_log restart identity cascade");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values(1,'fixture.admin','管理员','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        var digest=new CommandDigest(MAPPER,"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32]));
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),digest);
        store.tx(()->{jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version,native_credential_name) values(42,'fixture',1,'dw-provider-42-managed')");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(42,1,'OPENAI_CHAT_COMPLETIONS_V1','https://offline.invalid/v1')");
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(90,'fixture-model','模型甲'),(91,'fixture-model-b','模型乙')");return null;});
        sessions=mock(EnterpriseSessions.class);service=new NativeModelCatalogService(store,sessions,new AiJson(MAPPER),new AiCatalogPolicy("offline.invalid","CNY"),digest,new AiControlService(jdbc),null,null,null);
        nativeApi=mock(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.class);
        var provider=new org.springframework.beans.factory.support.StaticListableBeanFactory();provider.addBean("nativeApi",nativeApi);
        configurations=new NativeModelConfigurationService(store,sessions,new AiJson(MAPPER),new AiCatalogPolicy("offline.invalid","CNY"),new AiControlService(jdbc),provider.getBeanProvider(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.class),service);
        service.saveMapping(actor,"origin","90",new SaveMapping("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"映射","1",null,"42","1","fixture","stable",List.of("TEXT"),8192L,1024L,List.of()));
    }

    private SaveConfiguration input(String version,String amount){return new SaveConfiguration("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"保存配置",version,"1",
        new org.dromara.web.enterprise.gateway.NativeModelPricing.Edit("CNY",Map.of("input_cost_per_token",new org.dromara.web.enterprise.gateway.NativeModelPricing.Change(org.dromara.web.enterprise.gateway.NativeModelPricing.Action.SET,org.dromara.web.enterprise.gateway.NativeModelPricing.Unit.CNY_PER_MILLION_TOKENS,amount,null))),"供应商人工报价（测试）");}
    private void nativeSuccess(){
        doAnswer(call->{assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());var spec=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class);return new org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedWriteAcknowledgement(spec.identity(),spec.commandId(),java.time.Instant.now());}).when(nativeApi).createManaged(any());
        doAnswer(call->{assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());var spec=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class);return new org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedWriteAcknowledgement(spec.identity(),spec.commandId(),java.time.Instant.now());}).when(nativeApi).updateManaged(any());
        doAnswer(call->{assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());var spec=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class);return new org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation(spec.identity(),spec.commandId(),spec.pricing().parameters(),java.time.Instant.now());}).when(nativeApi).observeManaged(any());
    }
    @Test void directCreateAndEditKeepNativeIdentityWithoutOldPriceOrOperation(){
        nativeSuccess();var first=configurations.save(actor,"origin","90",input("2","2"));assertEquals("SAVED",first.state());assertEquals("MATCHED",first.readState());assertEquals("0.000002",first.overrides().get("input_cost_per_token"));
        String identity=jdbc.queryForObject("select native_model_id::text from enterprise_ai_model where id=90",String.class);
        var second=configurations.save(actor,"origin","90",input("3","0"));assertEquals("SAVED",second.state());assertEquals("0",second.overrides().get("input_cost_per_token"));
        assertEquals(identity,jdbc.queryForObject("select native_model_id::text from enterprise_ai_model where id=90",String.class));
        verify(nativeApi,times(1)).createManaged(any());verify(nativeApi,times(1)).updateManaged(any());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_price_revision",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Integer.class));
        assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_configuration",Integer.class));assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=90",Boolean.class));
    }
    @Test void commandReplayOnlyReadsAndChangedPayloadOrStaleVersionCannotSend(){
        nativeSuccess();var input=input("2","2");configurations.save(actor,"origin","90",input);configurations.save(actor,"origin","90",input);verify(nativeApi,times(1)).createManaged(any());
        var different=new SaveConfiguration(input.contractVersion(),input.executionBackend(),input.commandId(),input.reason(),input.expectedVersion(),input.mappingRevision(),input("2","3").pricing(),input.priceSource());
        assertThrows(EnterpriseException.class,()->configurations.save(actor,"origin","90",different));
        assertEquals("VERSION_CONFLICT",assertThrows(EnterpriseException.class,()->configurations.save(actor,"origin","90",input("2","3"))).code());verify(nativeApi,never()).updateManaged(any());
    }
    @Test void lostCreateAcknowledgementStaysUnknownAndNeverCreatesAgain(){
        nativeSuccess();doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"fixture unknown")).when(nativeApi).createManaged(any());
        var input=input("2","2");var result=configurations.save(actor,"origin","90",input);assertEquals("UNKNOWN",result.state());assertEquals("MATCHED",result.readState());
        configurations.save(actor,"origin","90",input);verify(nativeApi,times(1)).createManaged(any());
        assertEquals("SAVED",configurations.save(actor,"origin","90",input("3","4")).state());verify(nativeApi,times(1)).updateManaged(any());
    }
    @Test void uncertainAbsentCreateBlocksNewCreateAndGetNeverWrites(){
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"fixture unknown")).when(nativeApi).createManaged(any());when(nativeApi.observeManaged(any())).thenThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"fixture unknown"));
        var first=configurations.save(actor,"origin","90",input("2","2"));assertEquals("UNKNOWN",first.state());
        assertEquals("NATIVE_MODEL_SAVE_PENDING",assertThrows(EnterpriseException.class,()->configurations.save(actor,"origin","90",input("3","3"))).code());
        configurations.current(actor,"90",null);verify(nativeApi,times(1)).createManaged(any());verify(nativeApi,never()).updateManaged(any());
    }
    @Test void nativeErrorAfterWriteIsUncertainAndCorrectionUsesObservedIdentityWithoutAnotherCreate(){
        nativeSuccess();doThrow(new EnterpriseException("NATIVE_MODEL_REJECTED",502,"fixture reject")).when(nativeApi).createManaged(any());
        assertEquals("UNKNOWN",configurations.save(actor,"origin","90",input("2","2")).state());
        nativeSuccess();assertEquals("SAVED",configurations.save(actor,"origin","90",input("3","3")).state());verify(nativeApi,times(1)).createManaged(any());verify(nativeApi,times(1)).updateManaged(any());
    }
    @Test void unavailableDateImplementationIsKnownUnsentAndDoesNotBecomeUncertainCreate(){
        nativeSuccess();doThrow(new EnterpriseException("NATIVE_PRICE_RUNTIME_UNVERIFIED",503,"日期实现待核验")).when(nativeApi).createManaged(any());
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"not present")).when(nativeApi).observeManaged(any());
        var first=configurations.save(actor,"origin","90",input("2","2"));assertEquals("REJECTED",first.state());
        assertEquals("BEFORE_NATIVE_WRITE:NATIVE_PRICE_RUNTIME_UNVERIFIED",first.errorCode());
        // The actual adapter throws before I/O; this fixture supplies no observation for the rejected create.
        nativeSuccess();assertEquals("SAVED",configurations.save(actor,"origin","90",input("3","3")).state());
        verify(nativeApi,times(2)).createManaged(any());verify(nativeApi,never()).updateManaged(any());
    }
    @Test void mappingChangedDuringNativeIoCannotCommitCurrentSuccess(){
        nativeSuccess();doAnswer(call->{
            service.saveMapping(actor,"origin","90",new SaveMapping("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"变更映射","3",null,"42","1","changed","stable",List.of("TEXT"),8192L,1024L,List.of()));
            var spec=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class);return new org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedWriteAcknowledgement(spec.identity(),spec.commandId(),java.time.Instant.now());}).when(nativeApi).createManaged(any());
        var result=configurations.save(actor,"origin","90",input("2","2"));assertEquals("UNKNOWN",result.state());assertFalse(result.current());assertEquals("SUPERSEDED",result.readState());
    }
    @Test void revokedOriginAndInvalidPricingFailBeforeNativeSend(){
        doThrow(new EnterpriseException("AUTH_REVOKED",401,"fixture revoked")).when(sessions).requireAiOriginCommit(1,1,"origin");assertThrows(EnterpriseException.class,()->configurations.save(actor,"origin","90",input("2","2")));verifyNoInteractions(nativeApi);
        doNothing().when(sessions).requireAiOriginCommit(1,1,"origin");assertThrows(EnterpriseException.class,()->configurations.save(actor,"origin","90",input("2","-1")));verifyNoInteractions(nativeApi);
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_configuration",Integer.class));
    }
    @Test void originalIntentAndIdentityRemainImmutableAndNoSecretsReachPublicProjection(){
        nativeSuccess();var input=input("2","2");var result=configurations.save(actor,"origin","90",input);
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_model_configuration set price_source='forged'"));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_model_configuration"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_model set native_model_id=?::uuid where id=90",UUID.randomUUID().toString()));
        String projection=new AiJson(MAPPER).write(result);for(String forbidden:List.of("offline.invalid","api_key","nativeCredentialName","deploymentId","specification"))assertFalse(projection.contains(forbidden));
        assertEquals("SAVED",configurations.current(actor,"90",input.commandId()).state());
    }
    @Test void revokedAfterIntentIsKnownUnsentAndCanBeCorrectedWithoutAnUncertainCreate(){
        doReturn(null).doThrow(new EnterpriseException("AUTH_REVOKED",401,"fixture revoked before send")).when(sessions).requireAiOrigin(1,1,"origin");
        assertEquals("AUTH_REVOKED",assertThrows(EnterpriseException.class,()->configurations.save(actor,"origin","90",input("2","2"))).code());
        verifyNoInteractions(nativeApi);
        assertEquals("REJECTED",jdbc.queryForObject("select state from enterprise_ai_native_model_configuration",String.class));
        assertEquals("BEFORE_NATIVE_WRITE:AUTH_REVOKED",jdbc.queryForObject("select error_code from enterprise_ai_native_model_configuration",String.class));
        doReturn(null).when(sessions).requireAiOrigin(1,1,"origin");nativeSuccess();
        assertEquals("SAVED",configurations.save(actor,"origin","90",input("3","3")).state());verify(nativeApi,times(1)).createManaged(any());
    }
    @Test void combinedMappingAndPricesCommitInOneBusinessCommandBeforeNativeSave(){
        nativeSuccess();var base=input("2","2");var mapping=new MappingFields("42","1","new-model","stable",List.of("TEXT"),8192L,1024L,List.of());
        var combined=new SaveConfiguration(base.contractVersion(),base.executionBackend(),base.commandId(),base.reason(),"2",null,base.pricing(),base.priceSource(),mapping);
        var result=configurations.save(actor,"origin","90",combined);assertEquals("SAVED",result.state());assertEquals("4",result.modelVersion());assertEquals("2",result.mappingRevision());
        assertEquals("new-model",service.currentMapping(actor,"90").mapping().upstreamModel());configurations.save(actor,"origin","90",combined);verify(nativeApi,times(1)).createManaged(any());
    }
    @Test void concurrentVersionedSavesHaveOneSender() throws Exception {
        nativeSuccess();var start=new CountDownLatch(1);
        try(var executor=Executors.newFixedThreadPool(2)){
            Callable<String> save=()->{start.await();try{return configurations.save(actor,"origin","90",input("2","2")).state();}catch(EnterpriseException failure){return failure.code();}};
            var first=executor.submit(save);var second=executor.submit(save);start.countDown();var result=List.of(first.get(15,TimeUnit.SECONDS),second.get(15,TimeUnit.SECONDS));
            assertTrue(result.contains("VERSION_CONFLICT"));assertTrue(result.contains("SAVED"));
        }
        verify(nativeApi,times(1)).createManaged(any());assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_configuration",Integer.class));
    }
    @Test void nativeReadFailureDoesNotRewriteSuccessfulHistoricalSaveAsCurrentHealth(){
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"fixture unreadable")).when(nativeApi).observeManaged(any());
        var result=configurations.current(actor,"90",null);assertEquals("SAVED",result.state());assertEquals("UNAVAILABLE",result.readState());verify(nativeApi,times(1)).createManaged(any());
    }
    private org.dromara.web.enterprise.gateway.NativeModelCostApiAdapter.ManagedSample costSample(){
        return new org.dromara.web.enterprise.gateway.NativeModelCostApiAdapter.ManagedSample(Map.of(
            "input_cost_per_token",new java.math.BigDecimal("0.000002000000000001"),"cache_read_input_token_cost",new java.math.BigDecimal("0.0000001"),
            "output_cost_per_token",java.math.BigDecimal.ZERO),Map.of("input_cost_per_token","EXPLICIT_OVERRIDE","cache_read_input_token_cost","NATIVE_FALLBACK","output_cost_per_token","EXPLICIT_OVERRIDE"),
            new org.dromara.web.enterprise.gateway.NativeModelCostApiAdapter.Catalog(org.dromara.web.enterprise.gateway.NativeCostSchema.CATALOG_VERSION,java.time.Instant.now()),java.time.Instant.now());
    }
    @Test void effectiveCostIsReadOnlyExactAndNeverClaimsFallbackCnyOrQualification(){
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));
        var before=jdbc.queryForMap("select * from enterprise_ai_native_model_configuration");var audits=jdbc.queryForObject("select count(*) from enterprise_audit",Integer.class);
        doAnswer(call->{assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());return costSample();}).when(nativeApi).observeEffectiveCost(any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class),any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation.class));
        var result=configurations.effectiveCost(actor,"90");assertEquals("AVAILABLE",result.state());assertEquals("UNVERIFIED",result.currencyEvidence());assertEquals("MANAGEMENT_CHANNEL_SAMPLE",result.scope());
        assertEquals("0.000002000000000001",result.pricing().get("input_cost_per_token"));assertEquals("0",result.pricing().get("output_cost_per_token"));
        assertEquals("NATIVE_FALLBACK",result.sources().get("cache_read_input_token_cost"));assertFalse(result.pricing().containsKey("input_cost_per_second"));
        assertEquals(before,jdbc.queryForMap("select * from enterprise_ai_native_model_configuration"));assertEquals(audits,jdbc.queryForObject("select count(*) from enterprise_audit",Integer.class));
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=90",Boolean.class));
        var publicJson=new AiJson(MAPPER).write(result);for(String secret:List.of("offline.invalid","credential","deploymentId","api_key","specification","catalogSha"))assertFalse(publicJson.contains(secret));
        verify(nativeApi,times(1)).createManaged(any());verify(nativeApi,never()).updateManaged(any());
    }
    @Test void emptyOrUnknownSaveNeverTriggersCostNativeReadAndCannotBeProvedByIt(){
        assertEquals("NOT_SAVED",configurations.effectiveCost(actor,"90").state());verifyNoInteractions(nativeApi);
        nativeSuccess();doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"fixture unknown")).when(nativeApi).createManaged(any());
        var original=configurations.save(actor,"origin","90",input("2","2"));assertEquals("UNKNOWN",original.state());clearInvocations(nativeApi);
        var read=configurations.effectiveCost(actor,"90");assertEquals("CONFIGURATION_UNCONFIRMED",read.state());assertTrue(read.pricing().isEmpty());verifyNoInteractions(nativeApi);
        assertEquals("UNKNOWN",jdbc.queryForObject("select state from enterprise_ai_native_model_configuration",String.class));
    }
    @Test void nativeCostFailureClearsSampleButLeavesSavedConfigurationUnchanged(){
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));
        doThrow(new EnterpriseException("NATIVE_MODEL_COST_UNVERIFIED",503,"fixture unavailable")).when(nativeApi).observeEffectiveCost(any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class),any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation.class));
        var result=configurations.effectiveCost(actor,"90");assertEquals("UNAVAILABLE",result.state());assertEquals("NATIVE_MODEL_COST_UNVERIFIED",result.errorCode());assertTrue(result.pricing().isEmpty());assertNull(result.observedAt());
        assertEquals("SAVED",jdbc.queryForObject("select state from enterprise_ai_native_model_configuration",String.class));
    }
    @Test void changedConfigurationDuringCostIoCannotReturnOldPrices(){
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));
        doAnswer(call->{configurations.save(actor,"origin","90",input("3","5"));return costSample();}).when(nativeApi).observeEffectiveCost(any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class),any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation.class));
        var result=configurations.effectiveCost(actor,"90");assertEquals("SUPERSEDED",result.state());assertTrue(result.pricing().isEmpty());assertTrue(result.sources().isEmpty());assertNull(result.observedAt());
        clearInvocations(nativeApi);jdbc.update("update enterprise_ai_provider set state='ARCHIVED' where id=42");
        assertEquals("SUPERSEDED",configurations.effectiveCost(actor,"90").state());verifyNoInteractions(nativeApi);
    }
    @Test void revokedAdministratorDuringCostIoReceivesNoPrices(){
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));
        doAnswer(call->{jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=1");return costSample();}).when(nativeApi).observeEffectiveCost(any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class),any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation.class));
        assertEquals("AUTH_REVOKED",assertThrows(EnterpriseException.class,()->configurations.effectiveCost(actor,"90")).code());
    }
    private org.dromara.web.enterprise.gateway.NativeModelHealthApiAdapter healthApi;
    private NativeModelHealthService health(){
        healthApi=mock(org.dromara.web.enterprise.gateway.NativeModelHealthApiAdapter.class);
        var beans=new org.springframework.beans.factory.support.StaticListableBeanFactory();beans.addBean("health",healthApi);
        doAnswer(call->{assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
            var spec=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class);
            return new org.dromara.web.enterprise.gateway.NativeModelHealthApiAdapter.Observation(spec.identity(),spec.commandId(),"PASSED",null,java.time.Instant.now());}).when(healthApi).check(any());
        return new NativeModelHealthService(store,sessions,new AiJson(MAPPER),configurations,beans.getBeanProvider(org.dromara.web.enterprise.gateway.NativeModelHealthApiAdapter.class),new org.dromara.web.enterprise.credential.NativeProviderIo(store));
    }
    private NativeModelHealthService.Check check(String configuration,String version){return new NativeModelHealthService.Check("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"当前配置基础检查",version,configuration);}
    @Test void healthCommandAndGetNeverReplayProbeAndNoFeeOrDiagnosticStateIsRequired(){
        var health=health();assertEquals("NOT_CHECKED",health.current(actor,"90",null).state());verifyNoInteractions(healthApi);
        nativeSuccess();var saved=configurations.save(actor,"origin","90",input("2","2"));clearInvocations(nativeApi);
        var request=check(saved.commandId(),"3");assertEquals("PASSED",health.check(actor,"origin","90",request).state());
        assertEquals("PASSED",health.check(actor,"origin","90",request).state());assertEquals("PASSED",health.current(actor,"90",request.commandId()).state());
        verify(healthApi,times(1)).check(any());verifyNoInteractions(nativeApi);
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_intent",Integer.class));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_health",Integer.class));
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=90",Boolean.class));
        var conflicting=new NativeModelHealthService.Check(request.contractVersion(),request.executionBackend(),request.commandId(),"changed reason",request.expectedVersion(),request.configurationCommandId());
        assertThrows(EnterpriseException.class,()->health.check(actor,"origin","90",conflicting));verify(healthApi,times(1)).check(any());
    }
    @Test void healthUnconfirmedConfigurationStaleVersionAndInvalidInputsAreKnownUnsent(){
        var health=health();assertEquals("NATIVE_CONFIGURATION_UNCONFIRMED",assertThrows(EnterpriseException.class,()->health.check(actor,"origin","90",check(UUID.randomUUID().toString(),"2"))).code());
        nativeSuccess();var saved=configurations.save(actor,"origin","90",input("2","2"));
        assertEquals("VERSION_CONFLICT",assertThrows(EnterpriseException.class,()->health.check(actor,"origin","90",check(saved.commandId(),"2"))).code());
        assertEquals("MODEL_CONFIGURATION_CHANGED",assertThrows(EnterpriseException.class,()->health.check(actor,"origin","90",check(UUID.randomUUID().toString(),"3"))).code());
        verifyNoInteractions(healthApi);assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_health",Integer.class));
    }
    @Test void healthFailedAndLostResponseAreDistinctAndNeitherReadNorReplayResends(){
        nativeSuccess();var saved=configurations.save(actor,"origin","90",input("2","2"));var health=health();
        doAnswer(call->{var spec=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class);
            return new org.dromara.web.enterprise.gateway.NativeModelHealthApiAdapter.Observation(spec.identity(),spec.commandId(),"FAILED","NATIVE_MODEL_ENDPOINT_UNHEALTHY",java.time.Instant.now());}).when(healthApi).check(any());
        assertEquals("FAILED",health.check(actor,"origin","90",check(saved.commandId(),"3")).state());
        doThrow(new EnterpriseException("NATIVE_MODEL_HEALTH_UNVERIFIED",503,"private upstream details")).when(healthApi).check(any());var request=check(saved.commandId(),"3");
        var result=health.check(actor,"origin","90",request);assertEquals("UNVERIFIED",result.state());assertNull(result.observedAt());
        health.current(actor,"90",request.commandId());health.check(actor,"origin","90",request);verify(healthApi,times(2)).check(any());
        assertFalse(new AiJson(MAPPER).write(result).contains("private"));
    }
    @Test void healthResultCannotQualifyConfigurationEditedDuringProbe(){
        nativeSuccess();var saved=configurations.save(actor,"origin","90",input("2","2"));var health=health();
        doAnswer(call->{configurations.save(actor,"origin","90",input("3","5"));var spec=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class);
            return new org.dromara.web.enterprise.gateway.NativeModelHealthApiAdapter.Observation(spec.identity(),spec.commandId(),"PASSED",null,java.time.Instant.now());}).when(healthApi).check(any());
        var request=check(saved.commandId(),"3");assertEquals("SUPERSEDED",health.check(actor,"origin","90",request).state());assertFalse(health.current(actor,"90",request.commandId()).current());
        assertEquals("PASSED",jdbc.queryForObject("select state from enterprise_ai_native_model_health",String.class));verify(healthApi,times(1)).check(any());
    }
    @Test void healthProbeAndCredentialWritesHaveProviderScopedFenceWithoutBlockingUnrelatedBusiness(){
        nativeSuccess();var saved=configurations.save(actor,"origin","90",input("2","2"));var health=health();var io=new org.dromara.web.enterprise.credential.NativeProviderIo(store);
        try(var writer=io.writing(42);var otherWriter=io.writing(42);var unrelated=io.checking(43)){
            var result=health.check(actor,"origin","90",check(saved.commandId(),"3"));assertEquals("REJECTED",result.state());assertEquals("NATIVE_PROVIDER_IO_BUSY",result.errorCode());verifyNoInteractions(healthApi);
            assertDoesNotThrow(()->store.tx(()->{store.lockInstance();return null;}));
        }
        assertEquals("PASSED",health.check(actor,"origin","90",check(saved.commandId(),"3")).state());
        try(var check=io.checking(42)){
            assertEquals("NATIVE_PROVIDER_IO_BUSY",assertThrows(EnterpriseException.class,()->io.writing(42)).code());
            assertEquals("NATIVE_PROVIDER_IO_BUSY",assertThrows(EnterpriseException.class,()->io.checking(42)).code());
        }
        assertDoesNotThrow(()->{try(var writer=io.writing(42)){ }});
    }
    @Test void credentialOverwriteWithLostAckInvalidatesOldHealthBeforeNativeIo(){
        nativeSuccess();var saved=configurations.save(actor,"origin","90",input("2","2"));var health=health();var original=check(saved.commandId(),"3");health.check(actor,"origin","90",original);
        var credentialApi=mock(org.dromara.web.enterprise.gateway.NativeCredentialApiAdapter.class);var beans=new org.springframework.beans.factory.support.StaticListableBeanFactory();beans.addBean("credential",credentialApi);
        var credentials=new org.dromara.web.enterprise.credential.NativeProviderCredentialService(store,new AiJson(MAPPER),sessions,null,null,null,null,
            beans.getBeanProvider(org.dromara.web.enterprise.gateway.NativeCredentialApiAdapter.class),new org.dromara.web.enterprise.credential.NativeProviderIo(store));
        doAnswer(call->{assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
            assertEquals("SUPERSEDED",health.current(actor,"90",original.commandId()).state());throw new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"fixture unknown");}).when(credentialApi).saveApiKey(any(),any());
        assertThrows(EnterpriseException.class,()->credentials.save(actor,"origin","42",new org.dromara.web.enterprise.credential.NativeProviderCredentialContracts.Save("LITELLM_NATIVE_V1",LITELLM_DB_API,"覆盖测试","synthetic".toCharArray())));
        assertEquals("SUPERSEDED",health.current(actor,"90",original.commandId()).state());
        assertEquals(1,jdbc.queryForObject("select native_credential_generation from enterprise_ai_provider where id=42",Integer.class));
        assertEquals("PASSED",health.check(actor,"origin","90",check(saved.commandId(),"3")).state());
        assertNull(jdbc.queryForObject("select native_credential_saved_at from enterprise_ai_provider where id=42",java.sql.Timestamp.class));
    }
    @Test void healthTerminalEvidenceAndOriginalIntentAreImmutableAndPublicProjectionIsNonsecret(){
        nativeSuccess();var saved=configurations.save(actor,"origin","90",input("2","2"));var health=health();var result=health.check(actor,"origin","90",check(saved.commandId(),"3"));
        for(String sql:List.of("update enterprise_ai_native_model_health set credential_generation=credential_generation+1","update enterprise_ai_native_model_health set state='FAILED',error_code='forged'","delete from enterprise_ai_native_model_health"))assertThrows(DataAccessException.class,()->jdbc.update(sql));
        String publicJson=new AiJson(MAPPER).write(result);for(String forbidden:List.of("deploymentId","specification","api_key","offline.invalid","credentialGeneration","provider_id"))assertFalse(publicJson.contains(forbidden));
    }
    @Test void healthRevocationDuringIoSuppressesOutputButPreservesOriginalObservation(){
        nativeSuccess();var saved=configurations.save(actor,"origin","90",input("2","2"));var health=health();
        doAnswer(call->{jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=1");var spec=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class);
            return new org.dromara.web.enterprise.gateway.NativeModelHealthApiAdapter.Observation(spec.identity(),spec.commandId(),"PASSED",null,java.time.Instant.now());}).when(healthApi).check(any());
        assertEquals("AUTH_REVOKED",assertThrows(EnterpriseException.class,()->health.check(actor,"origin","90",check(saved.commandId(),"3"))).code());
        assertEquals("PASSED",jdbc.queryForObject("select state from enterprise_ai_native_model_health",String.class));
    }
    @Test void concurrentIdenticalHealthCommandsOwnOnlyOneNativeSend() throws Exception {
        nativeSuccess();var saved=configurations.save(actor,"origin","90",input("2","2"));var health=health();var request=check(saved.commandId(),"3");var start=new CountDownLatch(1);
        try(var executor=Executors.newFixedThreadPool(2)){
            Callable<String> check=()->{start.await();return health.check(actor,"origin","90",request).state();};
            var first=executor.submit(check);var second=executor.submit(check);start.countDown();var states=List.of(first.get(15,TimeUnit.SECONDS),second.get(15,TimeUnit.SECONDS));
            assertTrue(states.contains("PASSED"));assertTrue(states.stream().allMatch(Set.of("PASSED","SENDING")::contains));
        }
        verify(healthApi,times(1)).check(any());assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_health",Integer.class));
    }
    @org.junit.jupiter.api.io.TempDir Path reviewDirectory;
    private NativeCurrentModelQualificationService qualification(NativeCnyPriceSource source){
        var beans=new org.springframework.beans.factory.support.StaticListableBeanFactory();beans.addBean("native",nativeApi);
        return new NativeCurrentModelQualificationService(store,configurations,health(),source,beans.getBeanProvider(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.class),new AiJson(MAPPER));
    }
    private NativeCnyPriceSource reviewed() throws Exception {
        String enterprise=jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class);
        return NativeCnyPriceSourceTest.load(reviewDirectory,NativeCnyPriceSourceTest.currentDocument(enterprise,"90","42","1","openai/fixture","供应商人工报价（测试）",costSample().pricing(),java.time.Instant.now()));
    }
    private void nativeCost(){doAnswer(call->{assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());return costSample();})
        .when(nativeApi).observeEffectiveCost(any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class),any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation.class));}
    private void passedHealth(){var saved=configurations.current(actor,"90",null);var checker=health();checker.check(actor,"origin","90",check(saved.commandId(),jdbc.queryForObject("select version::text from enterprise_ai_model where id=90",String.class)));}
    @Test void currentQualificationDoesNotRequireDiagnosticPriceFreezeFeeOrActivation() throws Exception {
        nativeSuccess();jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=42");configurations.save(actor,"origin","90",input("2","2"));passedHealth();nativeCost();
        var evaluator=qualification(reviewed());clearInvocations(nativeApi);var before=jdbc.queryForMap("select * from enterprise_ai_model where id=90");
        var audits=jdbc.queryForObject("select count(*) from enterprise_audit",Integer.class);
        var result=evaluator.current(actor,"90");assertEquals("CONFIGURATION_READY",result.state());assertTrue(result.blockedReasons().isEmpty());assertEquals("REVIEWED_CNY",result.priceEvidence());assertNotNull(result.observedAt());
        assertEquals(before,jdbc.queryForMap("select * from enterprise_ai_model where id=90"));assertEquals(audits,jdbc.queryForObject("select count(*) from enterprise_audit",Integer.class));
        for(String table:List.of("enterprise_ai_price_revision","enterprise_ai_operation","enterprise_ai_native_model_check_intent","enterprise_ai_native_model_activation_receipt"))assertEquals(0,jdbc.queryForObject("select count(*) from "+table,Integer.class));
        verify(healthApi,never()).check(any());verify(nativeApi,times(2)).observeManaged(any());verify(nativeApi,times(1)).observeEffectiveCost(any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class),any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation.class));
        verify(nativeApi,never()).createManaged(any());verify(nativeApi,never()).updateManaged(any());
        String output=new AiJson(MAPPER).write(result);for(String secret:List.of("api_key","offline.invalid","deploymentId","sourceDigests","pricingDigest","supplier-ref","dw-provider"))assertFalse(output.contains(secret));
    }
    @Test void cnyLabelAndZeroOrFallbackRatesDoNotReplaceIndependentCurrencyEvidence(){
        nativeSuccess();jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=42");configurations.save(actor,"origin","90",input("2","0"));passedHealth();nativeCost();
        var result=qualification(NativeCnyPriceSource.load("","",new AiJson(MAPPER))).current(actor,"90");
        assertEquals("BLOCKED",result.state());assertEquals(List.of("NATIVE_CNY_SOURCE_UNVERIFIED"),result.blockedReasons());assertEquals("UNVERIFIED",result.priceEvidence());assertNotNull(result.observedAt());
    }
    @Test void notSavedOrUnknownConfigurationReadsNoNativeCostOrHealth(){
        var evaluator=qualification(NativeCnyPriceSource.load("","",new AiJson(MAPPER)));
        assertEquals("BLOCKED",evaluator.current(actor,"90").state());verifyNoInteractions(nativeApi,healthApi);
        nativeSuccess();jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=42");doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"unknown")).when(nativeApi).createManaged(any());configurations.save(actor,"origin","90",input("2","2"));clearInvocations(nativeApi);
        assertEquals(List.of("NATIVE_CONFIGURATION_UNCONFIRMED"),evaluator.current(actor,"90").blockedReasons());verifyNoInteractions(nativeApi,healthApi);
    }
    @Test void currentHealthAndProviderStateRemainIndependentConditions() throws Exception {
        nativeSuccess();jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=42");configurations.save(actor,"origin","90",input("2","2"));nativeCost();var evaluator=qualification(reviewed());
        assertEquals(List.of("NATIVE_CURRENT_HEALTH_NOT_PASSED"),evaluator.current(actor,"90").blockedReasons());
        passedHealth();jdbc.update("update enterprise_ai_provider set state='DISABLED' where id=42");
        assertEquals(List.of("PROVIDER_NOT_ENABLED"),evaluator.current(actor,"90").blockedReasons());
        jdbc.update("update enterprise_ai_provider set state='ENABLED',native_credential_generation=native_credential_generation+1 where id=42");
        assertEquals(List.of("NATIVE_CURRENT_HEALTH_NOT_PASSED"),evaluator.current(actor,"90").blockedReasons());
    }
    @Test void configurationOrCredentialChangeDuringPriceReadCannotReturnOldReadiness() throws Exception {
        nativeSuccess();jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=42");configurations.save(actor,"origin","90",input("2","2"));passedHealth();var evaluator=qualification(reviewed());
        doAnswer(call->{jdbc.update("update enterprise_ai_provider set native_credential_generation=native_credential_generation+1 where id=42");return costSample();})
            .when(nativeApi).observeEffectiveCost(any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class),any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation.class));
        var result=evaluator.current(actor,"90");assertEquals("SUPERSEDED",result.state());assertEquals("UNVERIFIED",result.priceEvidence());assertNull(result.observedAt());
        doAnswer(call->{configurations.save(actor,"origin","90",input("3","7"));return costSample();})
            .when(nativeApi).observeEffectiveCost(any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class),any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation.class));
        assertEquals("SUPERSEDED",evaluator.current(actor,"90").state());
    }
    @Test void laterFailedCheckAndRevokedAdministratorDuringReadCannotUseOldSuccess() throws Exception {
        nativeSuccess();jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=42");var saved=configurations.save(actor,"origin","90",input("2","2"));passedHealth();nativeCost();var evaluator=qualification(reviewed());
        var checker=health();doAnswer(call->{var spec=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class);return new org.dromara.web.enterprise.gateway.NativeModelHealthApiAdapter.Observation(spec.identity(),spec.commandId(),"FAILED","NATIVE_MODEL_ENDPOINT_UNHEALTHY",java.time.Instant.now());}).when(healthApi).check(any());
        checker.check(actor,"origin","90",check(saved.commandId(),"3"));assertEquals(List.of("NATIVE_CURRENT_HEALTH_NOT_PASSED"),evaluator.current(actor,"90").blockedReasons());
        doAnswer(call->{jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=1");return costSample();})
            .when(nativeApi).observeEffectiveCost(any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class),any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation.class));
        assertEquals("AUTH_REVOKED",assertThrows(EnterpriseException.class,()->evaluator.current(actor,"90")).code());
    }
    @Test void nativeCostReadFailureDoesNotEraseHealthOrGrantReadiness() throws Exception {
        nativeSuccess();jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=42");configurations.save(actor,"origin","90",input("2","2"));passedHealth();var evaluator=qualification(reviewed());
        doThrow(new EnterpriseException("NATIVE_MODEL_COST_UNVERIFIED",503,"private native payload"))
            .when(nativeApi).observeEffectiveCost(any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class),any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation.class));
        var result=evaluator.current(actor,"90");assertEquals("BLOCKED",result.state());assertEquals(List.of("NATIVE_MODEL_COST_UNVERIFIED"),result.blockedReasons());assertEquals("PASSED",result.healthState());assertEquals("UNVERIFIED",result.priceEvidence());assertNull(result.observedAt());
        assertFalse(new AiJson(MAPPER).write(result).contains("private"));
    }

    private NativeProviderActivationService providerActivation(NativeCnyPriceSource source){
        return new NativeProviderActivationService(store,sessions,new AiJson(MAPPER),qualification(source),new AiControlService(jdbc));
    }
    private NativeProviderActivationService.Enable providerEnable(String providerVersion,String modelVersion){
        return new NativeProviderActivationService.Enable("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"明确启用 Provider",providerVersion,"90",modelVersion,configurations.current(actor,"90",null).commandId());
    }
    @Test void providerEnableUsesCurrentQualificationAndReplayNeverReactivatesOrRechecks() throws Exception {
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));passedHealth();nativeCost();var source=reviewed();
        var service=providerActivation(source);var input=providerEnable("1","3");var before=jdbc.queryForMap("select * from enterprise_ai_model where id=90");
        assertEquals(List.of("PROVIDER_NOT_ENABLED"),qualification(source).current(actor,"90").blockedReasons());
        var result=service.enable(actor,"origin","42",input);assertEquals("ENABLED",result.state());assertEquals("2",result.providerVersion());
        assertEquals(before,jdbc.queryForMap("select * from enterprise_ai_model where id=90"));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_current_activation",Integer.class));
        assertEquals("CONFIGURATION_READY",qualification(source).current(actor,"90").state());
        jdbc.update("update enterprise_ai_provider set state='DISABLED',disable_epoch=disable_epoch+1,version=version+1 where id=42");clearInvocations(nativeApi);
        assertEquals(result,service.enable(actor,"origin","42",input));verifyNoInteractions(nativeApi);assertEquals("DISABLED",jdbc.queryForObject("select state from enterprise_ai_provider where id=42",String.class));
        var changed=new NativeProviderActivationService.Enable(input.contractVersion(),input.executionBackend(),input.commandId(),"不同理由",input.expectedVersion(),input.modelId(),input.modelExpectedVersion(),input.configurationCommandId());
        assertThrows(EnterpriseException.class,()->service.enable(actor,"origin","42",changed));verifyNoInteractions(nativeApi);
    }
    @Test void restoringProviderLeavesItsPreviouslyEnabledModelIneligibleUntilExplicitModelEnable() throws Exception {
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));passedHealth();nativeCost();var source=reviewed();var service=providerActivation(source);
        service.enable(actor,"origin","42",providerEnable("1","3"));assertEquals("CONFIRMED",activation(source).enable(actor,"origin","90",enable(configurations.current(actor,"90",null).commandId(),"3")).state());
        jdbc.update("update enterprise_ai_provider set state='DISABLED',disable_epoch=disable_epoch+1,version=version+1 where id=42");passedHealth();
        var before=jdbc.queryForMap("select * from enterprise_ai_model where id=90");
        service.enable(actor,"origin","42",providerEnable("3","4"));
        assertEquals(before,jdbc.queryForMap("select * from enterprise_ai_model where id=90"));
        assertTrue(new NativeCurrentModelEligibility(store,new AiJson(MAPPER),qualification(source),source).blockedReasons(90).contains("NATIVE_CURRENT_ENABLE_SOURCE_CHANGED"));
        assertEquals("CONFIRMED",activation(source).enable(actor,"origin","90",enable(configurations.current(actor,"90",null).commandId(),"4")).state());
        assertTrue(new NativeCurrentModelEligibility(store,new AiJson(MAPPER),qualification(source),source).blockedReasons(90).isEmpty());
    }
    @Test void providerEnableRejectsMissingHealthCurrencyAndForeignModelWithoutChangingBusinessState() throws Exception {
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));nativeCost();var source=reviewed();var service=providerActivation(source);
        assertEquals("PROVIDER_ACTIVATION_NOT_READY",assertThrows(EnterpriseException.class,()->service.enable(actor,"origin","42",providerEnable("1","3"))).code());
        passedHealth();
        assertEquals("PROVIDER_ACTIVATION_NOT_READY",assertThrows(EnterpriseException.class,()->providerActivation(NativeCnyPriceSource.load("","",new AiJson(MAPPER))).enable(actor,"origin","42",providerEnable("1","3"))).code());
        store.tx(()->{jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(43,'other',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(43,1,'OPENAI_CHAT_COMPLETIONS_V1','https://offline.invalid/v1')");return null;});var foreign=providerEnable("1","3");clearInvocations(nativeApi);
        assertEquals("MODEL_PROVIDER_MISMATCH",assertThrows(EnterpriseException.class,()->service.enable(actor,"origin","43",foreign)).code());verifyNoInteractions(nativeApi);
        assertEquals("DRAFT",jdbc.queryForObject("select state from enterprise_ai_provider where id=42",String.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_command where command_type='AI_NATIVE_PROVIDER_ENABLE'",Integer.class));
    }
    @Test void providerVersionChangeDuringNativeReadCannotCommitTheOldEnable() throws Exception {
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));passedHealth();var source=reviewed();
        doAnswer(call->{assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());jdbc.update("update enterprise_ai_provider set version=version+1 where id=42");return costSample();})
            .when(nativeApi).observeEffectiveCost(any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class),any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation.class));
        assertEquals("VERSION_CONFLICT",assertThrows(EnterpriseException.class,()->providerActivation(source).enable(actor,"origin","42",providerEnable("1","3"))).code());
        assertEquals("DRAFT",jdbc.queryForObject("select state from enterprise_ai_provider where id=42",String.class));
    }

    private NativeCurrentModelActivationService activation(NativeCnyPriceSource source){
        return new NativeCurrentModelActivationService(store,sessions,new AiJson(MAPPER),qualification(source),new AiControlService(jdbc));
    }
    private NativeCurrentModelActivationService.Enable enable(String configuration,String version){
        return new NativeCurrentModelActivationService.Enable("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"明确启用当前模型",version,configuration);
    }
    private ModelGrantPolicy currentPolicy(NativeCnyPriceSource source){
        return new ModelGrantPolicy(store,new AiJson(MAPPER),List.of(),new NativeCurrentModelEligibility(store,new AiJson(MAPPER),qualification(source),source));
    }
    private ConfigurationView readyCurrent(){
        nativeSuccess();jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=42");
        var saved=configurations.save(actor,"origin","90",input("2","2"));passedHealth();nativeCost();return saved;
    }
    @Test void currentEnableProducesCurrentRouteWithoutLegacyPriceDiagnosticOrFee() throws Exception {
        var saved=readyCurrent();var cny=reviewed();var enable=enable(saved.commandId(),"3");var service=activation(cny);
        clearInvocations(nativeApi,healthApi);var result=service.enable(actor,"origin","90",enable);
        assertEquals("CONFIRMED",result.state());assertEquals("4",result.modelVersion());assertTrue(result.current());
        assertNull(jdbc.queryForObject("select active_price_revision from enterprise_ai_model where id=90",Long.class));
        assertEquals("1",jdbc.queryForObject("select active_revision::text from enterprise_ai_model where id=90",String.class));
        var legacyView=new ModelCatalogService(store,new AiJson(MAPPER),List.of(),new AiControlService(jdbc));
        var detail=store.tx(()->legacyView.view(actor,90,null,null));assertNotNull(detail.active());assertNull(detail.active().priceRevision());
        assertFalse(detail.configuration().blockedReasons().contains("PRICE_MISSING"));
        var catalog=store.tx(()->currentPolicy(cny).catalog());
        assertTrue(catalog.universe().get("90").isEmpty());assertEquals(1,catalog.eligibleRoutes().size());
        var route=catalog.eligibleRoutes().getFirst();assertEquals(saved.commandId(),route.configurationCommandId());assertEquals("dw-model-90",route.nativeRoute());assertNull(route.priceRevision());
        for(String table:List.of("enterprise_ai_price_revision","enterprise_ai_operation","enterprise_ai_native_model_check_intent","enterprise_ai_native_model_activation_receipt"))assertEquals(0,jdbc.queryForObject("select count(*) from "+table,Integer.class));
        verify(nativeApi,times(3)).observeManaged(any());verify(nativeApi,times(1)).observeEffectiveCost(any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class),any(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation.class));
        verify(nativeApi,never()).createManaged(any());verify(nativeApi,never()).updateManaged(any());verifyNoInteractions(healthApi);
        String publicResult=new AiJson(MAPPER).write(store.commandResult(actor,enable.commandId()));
        for(String secret:List.of("cny_proof","sourceDigests","pricingDigest","supplier-ref","offline.invalid","api_key"))assertFalse(publicResult.contains(secret));
    }
    @Test void enableReplayReadsOriginalWithoutNativeIoAndRejectsChangedPayload() throws Exception {
        var saved=readyCurrent();var cny=reviewed();var input=enable(saved.commandId(),"3");var service=activation(cny);
        service.enable(actor,"origin","90",input);jdbc.update("update enterprise_ai_provider set native_credential_generation=native_credential_generation+1 where id=42");
        clearInvocations(nativeApi,healthApi);var original=service.enable(actor,"origin","90",input);assertEquals("CONFIRMED",original.state());assertFalse(original.current());verifyNoInteractions(nativeApi,healthApi);
        var changed=new NativeCurrentModelActivationService.Enable(input.contractVersion(),input.executionBackend(),input.commandId(),"另一个理由",input.expectedVersion(),input.configurationCommandId());
        assertThrows(EnterpriseException.class,()->service.enable(actor,"origin","90",changed));verifyNoInteractions(nativeApi);
        assertFalse(store.tx(()->currentPolicy(cny).catalog()).universe().get("90").isEmpty());
    }
    @Test void noIndependentCnyOrLatestFailedHealthCannotEnable() throws Exception {
        var saved=readyCurrent();var input=enable(saved.commandId(),"3");
        assertEquals("MODEL_ACTIVATION_NOT_READY",assertThrows(EnterpriseException.class,()->activation(NativeCnyPriceSource.load("","",new AiJson(MAPPER))).enable(actor,"origin","90",input)).code());
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=90",Boolean.class));
        jdbc.update("update enterprise_ai_provider set native_credential_generation=native_credential_generation+1 where id=42");
        var cny=reviewed();assertEquals("MODEL_ACTIVATION_NOT_READY",assertThrows(EnterpriseException.class,()->activation(cny).enable(actor,"origin","90",input)).code());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_current_activation",Integer.class));
    }
    @Test void postCasNativeFailureRemainsUnverifiedAndReplayDoesNotRetry() throws Exception {
        var saved=readyCurrent();var cny=reviewed();var service=activation(cny);var input=enable(saved.commandId(),"3");
        var reads=new java.util.concurrent.atomic.AtomicInteger();
        doAnswer(call->{
            assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
            if(reads.incrementAndGet()==3)throw new EnterpriseException("NATIVE_MODEL_NOT_OBSERVED",503,"private supplier output");
            var spec=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class);
            return new org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation(spec.identity(),spec.commandId(),spec.pricing().parameters(),java.time.Instant.now());
        }).when(nativeApi).observeManaged(any());
        var result=service.enable(actor,"origin","90",input);assertEquals("UNVERIFIED",result.state());assertEquals("NATIVE_MODEL_NOT_OBSERVED",result.errorCode());
        assertTrue(store.tx(()->currentPolicy(cny).catalog()).eligibleRoutes().isEmpty());
        clearInvocations(nativeApi);assertEquals(result,service.enable(actor,"origin","90",input));verifyNoInteractions(nativeApi);
        assertEquals("CONFIRMED",service.enable(actor,"origin","90",enable(saved.commandId(),"4")).state());
    }
    @Test void providerOrConfigurationChangeDuringPostCasReadCannotAuthorize() throws Exception {
        var saved=readyCurrent();var cny=reviewed();var service=activation(cny);var input=enable(saved.commandId(),"3");
        var reads=new java.util.concurrent.atomic.AtomicInteger();
        doAnswer(call->{
            if(reads.incrementAndGet()==3)jdbc.update("update enterprise_ai_provider set native_credential_generation=native_credential_generation+1 where id=42");
            var spec=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class);
            return new org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation(spec.identity(),spec.commandId(),spec.pricing().parameters(),java.time.Instant.now());
        }).when(nativeApi).observeManaged(any());
        var result=service.enable(actor,"origin","90",input);assertEquals("UNVERIFIED",result.state());assertEquals("MODEL_QUALIFICATION_SOURCE_CHANGED",result.errorCode());
        assertTrue(store.tx(()->currentPolicy(cny).catalog()).eligibleRoutes().isEmpty());
    }
    @Test void confirmedEnableLosesEligibilityAfterChangesWithoutLegacyFallback() throws Exception {
        var saved=readyCurrent();var cny=reviewed();activation(cny).enable(actor,"origin","90",enable(saved.commandId(),"3"));var policy=currentPolicy(cny);
        assertEquals(1,store.tx(policy::catalog).eligibleRoutes().size());
        jdbc.update("update enterprise_ai_provider set disable_epoch=disable_epoch+1 where id=42");
        assertTrue(store.tx(policy::catalog).eligibleRoutes().isEmpty());
        assertTrue(store.tx(policy::catalog).universe().get("90").stream().anyMatch(r->r.code().equals("NATIVE_CURRENT_ENABLE_SOURCE_CHANGED")));
        var unreviewed=currentPolicy(NativeCnyPriceSource.load("","",new AiJson(MAPPER)));
        assertTrue(store.tx(unreviewed::catalog).universe().get("90").stream().anyMatch(r->r.code().equals("NATIVE_CNY_SOURCE_UNVERIFIED")));
        clearInvocations(nativeApi,healthApi);store.tx(policy::catalog);verifyNoInteractions(nativeApi,healthApi);
    }
    @Test void staleCasAndConcurrentEnableHaveOneWinner() throws Exception {
        var saved=readyCurrent();var cny=reviewed();var service=activation(cny);
        assertEquals("VERSION_CONFLICT",assertThrows(EnterpriseException.class,()->service.enable(actor,"origin","90",enable(saved.commandId(),"2"))).code());
        var start=new CountDownLatch(1);
        try(var executor=Executors.newFixedThreadPool(2)){
            Callable<String> call=()->{start.await();try{return service.enable(actor,"origin","90",enable(saved.commandId(),"3")).state();}catch(EnterpriseException changed){return changed.code();}};
            var first=executor.submit(call);var second=executor.submit(call);start.countDown();var results=List.of(first.get(20,TimeUnit.SECONDS),second.get(20,TimeUnit.SECONDS));
            assertTrue(results.contains("CONFIRMED"));assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_current_activation",Integer.class));
        }
    }
    @Test void currentActivationReceiptHistoryCannotBeForgedOrRewritten() throws Exception {
        var saved=readyCurrent();var cny=reviewed();var input=enable(saved.commandId(),"3");activation(cny).enable(actor,"origin","90",input);
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_current_activation set cny_proof='{}' where command_id=?",input.commandId()));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_current_activation where command_id=?",input.commandId()));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_model set current_native_activation_command_id=? where id=91",input.commandId()));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_model set active_price_revision=1 where id=90"));
        assertThrows(DataAccessException.class,()->jdbc.update("""
            insert into enterprise_ai_native_current_activation(command_id,model_id,actor_id,model_version,configuration_command_id,mapping_revision,
                health_command_id,provider_id,provider_config_version,credential_generation,provider_disable_epoch,model_disable_epoch,cny_proof,sampled_at,state,error_code)
            select ?,model_id,actor_id,model_version+1,configuration_command_id,mapping_revision,health_command_id,provider_id,provider_config_version,
                credential_generation,provider_disable_epoch,model_disable_epoch,cny_proof,sampled_at,'VERIFYING','NATIVE_CURRENT_ENABLE_UNCONFIRMED'
            from enterprise_ai_native_current_activation where command_id=?
            """,UUID.randomUUID().toString(),input.commandId()));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_current_activation",Integer.class));
    }

    @Test void currentD01GrantDefaultDisableAndExplicitRestoreReuseExistingAuthorities() throws Exception {
        jdbc.execute("truncate enterprise_ai_model_grant,enterprise_ai_model_grant_item,enterprise_ai_native_permission_batch cascade");
        jdbc.update("insert into enterprise_ai_model_default(instance_id,model_id,version) values(1,null,1) on conflict(instance_id) do update set model_id=null,version=1");
        jdbc.update("insert into sys_dept(dept_id,parent_id,dept_name,status) values(800,0,'Desktop测试部门','0') on conflict(dept_id) do update set parent_id=0,status='0',del_flag='0'");
        jdbc.update("update sys_user set dept_id=800 where user_id=1");
        var saved=readyCurrent();var cny=reviewed();activation(cny).enable(actor,"origin","90",enable(saved.commandId(),"3"));
        var json=new AiJson(MAPPER);var control=new AiControlService(jdbc);var policy=spy(currentPolicy(cny));
        var digest=new CommandDigest(MAPPER,"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32]));
        var dependency=new ModelControlImpactSource(store,json,policy);var impacts=new AiImpactService(store,json,digest,List.of(dependency));
        var grants=new ModelGrantService(store,json,policy,impacts,control,dependency);
        var enterprise=ModelGrantPolicy.subject("ENTERPRISE","1");
        var layer=ModelGrantPolicy.input(enterprise,AiGrantContracts.AllowMode.EXPLICIT,List.of("90"),List.of(),"0");
        var preview=impacts.preview(actor,ModelGrantService.grantPreview(enterprise,"0",layer));
        grants.save(actor,"ENTERPRISE","1",new AiGrantContracts.SaveGrant(UUID.randomUUID().toString(),"当前配置授权","0",preview.previewId(),AiGrantContracts.AllowMode.EXPLICIT,List.of("90"),List.of()));
        assertEquals(List.of("90"),grants.get(actor,"ENTERPRISE","1").effectiveModelIds());
        var repository=new NativeModelPermissionRepository(store,json);var permissions=new NativeModelPermissionService(store,policy,repository);
        permissions.recalculate();assertEquals(saved.commandId(),repository.desired(enterprise).orElseThrow().scope().models().getFirst().configurationCommandId());
        var origin=new EnterpriseSessions.DesktopOrigin(UUID.randomUUID().toString(),jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class),1,1,"NORMAL",java.time.Instant.now().plusSeconds(86400));
        when(sessions.requireDesktopOriginCommit(1,1,origin.reference())).thenReturn(origin);
        var desktop=new DesktopModelCatalogService(store,sessions,policy,json);
        clearInvocations(policy,nativeApi,healthApi);
        long batches=jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_batch",Long.class);
        var directory=store.tx(()->desktop.currentSessionCommit(origin));
        assertEquals(2,directory.schemaVersion());assertEquals(1,directory.models().size());
        var selected=directory.models().getFirst();assertEquals("90",selected.id());assertEquals(saved.commandId(),selected.configurationCommandId());
        assertEquals("dw-model-90",selected.route());assertEquals(8192,selected.capabilities().contextTokens());
        assertEquals(repository.desired(ModelGrantPolicy.subject("USER","1")).orElseThrow().scope().routes(),store.tx(()->desktop.currentScopeCommit(origin)).routes());
        String publicDirectory=json.write(directory);for(String forbidden:List.of("priceRevision","offline.invalid","nativeCredentialName","nativeModelId","specification"))assertFalse(publicDirectory.contains(forbidden));
        assertEquals(directory.models(),store.tx(()->desktop.currentSessionCommit(origin)).models());
        assertEquals(batches,jdbc.queryForObject("select count(*) from enterprise_ai_native_permission_batch",Long.class));
        verify(policy,never()).snapshot();verifyNoInteractions(nativeApi,healthApi);
        var defaultPreview=impacts.preview(actor,ModelGrantService.defaultPreview("1","90"));
        assertEquals("90",grants.saveDefault(actor,new AiGrantContracts.SaveDefault(UUID.randomUUID().toString(),"设默认","1","90",defaultPreview.previewId())).modelId());
        var disabledPreview=impacts.preview(actor,ModelGrantService.disablePreview("MODEL","90","4"));
        var operations=new AiOperationService(store,sessions,json,List.of());
        var disabled=new ModelControlService(store,json,control,impacts,operations,dependency,policy,null,new ModelCatalogService(store,json,List.of(grants),control));
        disabled.model(actor,"90",new AiGrantContracts.Disable(UUID.randomUUID().toString(),"停用当前模型","4",disabledPreview.previewId()));
        assertNull(grants.getDefault(actor).modelId());assertTrue(grants.get(actor,"ENTERPRISE","1").effectiveModelIds().isEmpty());
        assertEquals("NATIVE_PERMISSION_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->store.tx(()->desktop.currentSessionCommit(origin))).code());
        permissions.recalculate();assertTrue(repository.desired(enterprise).orElseThrow().scope().models().isEmpty());
        var deniedDirectory=store.tx(()->desktop.currentSessionCommit(origin));assertTrue(deniedDirectory.models().isEmpty());assertNull(deniedDirectory.defaultModelId());
        assertEquals("CONFIRMED",activation(cny).enable(actor,"origin","90",enable(saved.commandId(),"5")).state());
        assertEquals(List.of("90"),grants.get(actor,"ENTERPRISE","1").effectiveModelIds());
        permissions.recalculate();assertEquals(selected.configurationCommandId(),store.tx(()->desktop.currentSessionCommit(origin)).models().getFirst().configurationCommandId());
        doThrow(new EnterpriseException("AUTH_REVOKED",401,"fixture revoked")).when(sessions).requireDesktopOriginCommit(1,1,origin.reference());
        assertEquals("AUTH_REVOKED",assertThrows(EnterpriseException.class,()->store.tx(()->desktop.currentSessionCommit(origin))).code());
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=91",Boolean.class));assertNull(grants.getDefault(actor).modelId());
    }
    @Test void laterFailedHealthRevokesCurrentEligibilityAndNewPassReusesSameConfiguration() throws Exception {
        var saved=readyCurrent();var cny=reviewed();activation(cny).enable(actor,"origin","90",enable(saved.commandId(),"3"));var policy=currentPolicy(cny);
        var checker=health();doAnswer(call->{var spec=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class);
            return new org.dromara.web.enterprise.gateway.NativeModelHealthApiAdapter.Observation(spec.identity(),spec.commandId(),"FAILED","NATIVE_MODEL_ENDPOINT_UNHEALTHY",java.time.Instant.now());}).when(healthApi).check(any());
        checker.check(actor,"origin","90",check(saved.commandId(),"4"));assertTrue(store.tx(policy::catalog).eligibleRoutes().isEmpty());
        passedHealth();assertEquals(1,store.tx(policy::catalog).eligibleRoutes().size());
        configurations.save(actor,"origin","90",input("4","5"));assertTrue(store.tx(policy::catalog).eligibleRoutes().isEmpty());
        assertTrue(store.tx(policy::catalog).universe().get("90").stream().anyMatch(r->r.code().equals("NATIVE_CURRENT_ENABLE_SOURCE_CHANGED")));
    }
    @Test void administratorRevokedAfterCasCannotFinishQualificationOrReadReceipt() throws Exception {
        var saved=readyCurrent();var cny=reviewed();var service=activation(cny);var input=enable(saved.commandId(),"3");var reads=new java.util.concurrent.atomic.AtomicInteger();
        doAnswer(call->{if(reads.incrementAndGet()==3)jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=1");
            var spec=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class);
            return new org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedObservation(spec.identity(),spec.commandId(),spec.pricing().parameters(),java.time.Instant.now());}).when(nativeApi).observeManaged(any());
        assertEquals("AUTH_REVOKED",assertThrows(EnterpriseException.class,()->service.enable(actor,"origin","90",input)).code());
        assertEquals("UNVERIFIED",jdbc.queryForObject("select state from enterprise_ai_native_current_activation",String.class));
        assertTrue(store.tx(()->currentPolicy(cny).catalog()).eligibleRoutes().isEmpty());
    }

    private NativeModelDeletionService deletions(){
        var beans=new org.springframework.beans.factory.support.StaticListableBeanFactory();beans.addBean("nativeApi",nativeApi);
        return new NativeModelDeletionService(store,sessions,new AiJson(MAPPER),new AiControlService(jdbc),beans.getBeanProvider(org.dromara.web.enterprise.gateway.NativeModelApiAdapter.class));
    }
    private NativeModelDeletionService.Delete deletion(String version){return new NativeModelDeletionService.Delete("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"明确删除当前配置",version,true);}
    private void deletionSuccess(){
        doAnswer(call->{assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
            var identity=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedIdentity.class);
            return new org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedDeleteAcknowledgement(identity,java.time.Instant.now());}).when(nativeApi).deleteManaged(any());
        doAnswer(call->{assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
            var identity=call.getArgument(0,org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedIdentity.class);
            return new org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedDeletionObservation(identity,"NOT_VISIBLE",java.time.Instant.now());}).when(nativeApi).observeManagedDeletion(any());
    }
    @Test void manualDeletionRetainsHistoryAndSharedCredentialWithoutHealthPriceOrDrainRequirements(){
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));deletionSuccess();clearInvocations(nativeApi);
        var service=deletions();var request=deletion("3");var result=service.delete(actor,"origin","90",request);
        assertEquals("DELETED",result.state());assertEquals("5",result.modelVersion());assertEquals("NOT_VISIBLE",result.visibility());assertNotNull(result.acknowledgedAt());
        assertEquals(result,service.delete(actor,"origin","90",request));assertEquals(result,service.current(actor,"90",null));
        verify(nativeApi,times(1)).deleteManaged(any());verify(nativeApi,times(1)).observeManagedDeletion(any());verifyNoMoreInteractions(nativeApi);
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_configuration",Integer.class));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_mapping",Integer.class));
        assertEquals("dw-provider-42-managed",jdbc.queryForObject("select native_credential_name from enterprise_ai_provider where id=42",String.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_price_revision",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_health",Integer.class));
        assertEquals("MODEL_NATIVE_DELETED",assertThrows(EnterpriseException.class,()->configurations.save(actor,"origin","90",input("5","3"))).code());
        assertEquals("MODEL_NATIVE_DELETED",assertThrows(EnterpriseException.class,()->store.tx(()->configurations.healthSource(90))).code());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_model set next_revision=next_revision+1,version=version+1 where id=90"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_model set next_price_revision=next_price_revision+1,version=version+1 where id=90"));
        var display=new ModelCatalogService(store,new AiJson(MAPPER),List.of(),new AiControlService(jdbc)).get(actor,"90",null,null);assertEquals("DELETED",display.configuration().businessState());
        String publicJson=new AiJson(MAPPER).write(result);for(String forbidden:List.of("deploymentId","native_model_id","api_key","specification","offline.invalid"))assertFalse(publicJson.contains(forbidden));
        var original=(Map<?,?>)store.commandResult(actor,request.commandId()).get("result");assertEquals("SENDING",original.get("state"));assertEquals("4",original.get("modelVersion"));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_audit where action='AI_NATIVE_MODEL_DELETE'",Integer.class));
    }
    @Test void manualDeletionRequiresExplicitConfirmationCurrentVersionAndDisabledTarget() throws Exception {
        var service=deletions();var request=deletion("2");
        var unconfirmed=new NativeModelDeletionService.Delete(request.contractVersion(),request.executionBackend(),request.commandId(),request.reason(),request.expectedVersion(),false);
        assertEquals("MODEL_DELETE_CONFIRMATION_REQUIRED",assertThrows(EnterpriseException.class,()->service.delete(actor,"origin","90",unconfirmed)).code());
        assertEquals("NATIVE_MODEL_IDENTITY_MISSING",assertThrows(EnterpriseException.class,()->service.delete(actor,"origin","90",request)).code());verifyNoInteractions(nativeApi);
        var saved=readyCurrent();activation(reviewed()).enable(actor,"origin","90",enable(saved.commandId(),"3"));clearInvocations(nativeApi);
        assertEquals("VERSION_CONFLICT",assertThrows(EnterpriseException.class,()->service.delete(actor,"origin","90",deletion("3"))).code());
        assertEquals("MODEL_DELETE_REQUIRES_DISABLED",assertThrows(EnterpriseException.class,()->service.delete(actor,"origin","90",deletion("4"))).code());verifyNoInteractions(nativeApi);
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_deletion",Integer.class));
    }
    @Test void lostDeleteReplyAndLocalAbsenceStayUnknownAndNeverReplayDeletion(){
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));deletionSuccess();
        doThrow(new EnterpriseException("NATIVE_MODEL_RESULT_UNKNOWN",503,"fixture reply lost")).when(nativeApi).deleteManaged(any());
        var service=deletions();var request=deletion("3");assertEquals("UNKNOWN",service.delete(actor,"origin","90",request).state());
        assertEquals("UNKNOWN",service.current(actor,"90",null).state());assertEquals("UNKNOWN",service.delete(actor,"origin","90",request).state());
        verify(nativeApi,times(1)).deleteManaged(any());assertNull(jdbc.queryForObject("select native_deleted_at from enterprise_ai_model where id=90",Object.class));
        assertEquals("MODEL_DELETE_PENDING",assertThrows(EnterpriseException.class,()->service.delete(actor,"origin","90",deletion("4"))).code());
        assertEquals("MODEL_DELETE_PENDING",assertThrows(EnterpriseException.class,()->configurations.save(actor,"origin","90",input("4","3"))).code());
        var conflict=new NativeModelDeletionService.Delete(request.contractVersion(),request.executionBackend(),request.commandId(),"another reason","3",true);
        assertThrows(EnterpriseException.class,()->service.delete(actor,"origin","90",conflict));verify(nativeApi,times(1)).deleteManaged(any());
    }
    @Test void acknowledgedDeleteWithUnavailableReadCanFinishByGetWithoutAnotherDelete(){
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));deletionSuccess();
        doThrow(new EnterpriseException("NATIVE_MODEL_RESULT_UNKNOWN",503,"fixture read unavailable")).when(nativeApi).observeManagedDeletion(any());
        var service=deletions();assertEquals("UNKNOWN",service.delete(actor,"origin","90",deletion("3")).state());
        assertNotNull(jdbc.queryForObject("select acknowledged_at from enterprise_ai_native_model_deletion",Object.class));
        deletionSuccess();assertEquals("DELETED",service.current(actor,"90",null).state());verify(nativeApi,times(1)).deleteManaged(any());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_model set native_deleted_at=null where id=90"));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_model_deletion"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_model_deletion set state='UNKNOWN'"));
    }
    @Test void knownUnsentDeletionIsFailedAndOnlyANewExplicitCommandMayRetry(){
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));deletionSuccess();
        doThrow(new EnterpriseException("NATIVE_MODEL_DELETE_NOT_SENT",409,"fixture target unreadable")).when(nativeApi).deleteManaged(any());
        var service=deletions();var request=deletion("3");assertEquals("FAILED",service.delete(actor,"origin","90",request).state());
        assertEquals("FAILED",service.delete(actor,"origin","90",request).state());verify(nativeApi,times(1)).deleteManaged(any());verify(nativeApi,never()).observeManagedDeletion(any());
        deletionSuccess();assertEquals("DELETED",service.delete(actor,"origin","90",deletion("4")).state());verify(nativeApi,times(2)).deleteManaged(any());
    }
    @Test void pendingDeletionFencesMappingConfigurationAndDatabaseEnableWhileNativeIoIsOutsideTransaction() throws Exception {
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));deletionSuccess();var service=deletions();
        var sending=new CountDownLatch(1);var release=new CountDownLatch(1);var pool=Executors.newSingleThreadExecutor();
        doAnswer(call->{assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());sending.countDown();assertTrue(release.await(10,TimeUnit.SECONDS));
            return new org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedDeleteAcknowledgement(call.getArgument(0),java.time.Instant.now());}).when(nativeApi).deleteManaged(any());
        try{
            var first=pool.submit(()->service.delete(actor,"origin","90",deletion("3")));assertTrue(sending.await(10,TimeUnit.SECONDS));
            assertEquals("MODEL_DELETE_PENDING",assertThrows(EnterpriseException.class,()->service.delete(actor,"origin","90",deletion("4"))).code());
            assertEquals("MODEL_DELETE_PENDING",assertThrows(EnterpriseException.class,()->this.service.saveMapping(actor,"origin","90",new SaveMapping("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"改映射","4",null,"42","1","changed","stable",List.of("TEXT"),8192L,1024L,List.of()))).code());
            assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_model set enabled=true where id=90"));
            assertEquals("4",jdbc.queryForObject("select version::text from enterprise_ai_model where id=90",String.class));
            release.countDown();assertEquals("DELETED",first.get(15,TimeUnit.SECONDS).state());verify(nativeApi,times(1)).deleteManaged(any());
        }finally{release.countDown();pool.shutdownNow();}
    }
    @Test void deletionUnknownConfigurationBlocksOnlyCurrentWriteNotUnrelatedHistoricalUnknown(){
        nativeSuccess();doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"lost old create")).when(nativeApi).createManaged(any());
        assertEquals("UNKNOWN",configurations.save(actor,"origin","90",input("2","2")).state());
        var deletion=deletions();assertEquals("NATIVE_MODEL_MUTATION_UNRESOLVED",assertThrows(EnterpriseException.class,()->deletion.delete(actor,"origin","90",deletion("3"))).code());
        nativeSuccess();assertEquals("SAVED",configurations.save(actor,"origin","90",input("3","3")).state());deletionSuccess();
        assertEquals("DELETED",deletion.delete(actor,"origin","90",deletion("4")).state());
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_configuration where state='UNKNOWN'",Integer.class));
    }
    @Test void revokedAdminDuringDeleteCannotReceiveResultButOriginalAcknowledgementIsRetained(){
        nativeSuccess();configurations.save(actor,"origin","90",input("2","2"));deletionSuccess();var service=deletions();
        doAnswer(call->{jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=1");return new org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedDeleteAcknowledgement(call.getArgument(0),java.time.Instant.now());}).when(nativeApi).deleteManaged(any());
        assertEquals("AUTH_REVOKED",assertThrows(EnterpriseException.class,()->service.delete(actor,"origin","90",deletion("3"))).code());
        assertNotNull(jdbc.queryForObject("select acknowledged_at from enterprise_ai_native_model_deletion",Object.class));
        clearInvocations(nativeApi);assertEquals("AUTH_REVOKED",assertThrows(EnterpriseException.class,()->service.current(actor,"90",null)).code());verifyNoInteractions(nativeApi);
        var fresh=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,2,EnterpriseActor.WEB);
        assertEquals("DELETED",service.current(fresh,"90",null).state());verify(nativeApi,never()).deleteManaged(any());
    }
}

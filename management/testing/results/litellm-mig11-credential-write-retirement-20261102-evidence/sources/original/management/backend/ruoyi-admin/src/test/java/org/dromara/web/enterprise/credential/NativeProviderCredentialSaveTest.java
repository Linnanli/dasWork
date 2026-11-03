package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.json.JsonMapper;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Explicit orchestration fixtures; real PG/native checks remain separate. */
class NativeProviderCredentialSaveTest {
    private final EnterpriseStore store=mock(EnterpriseStore.class);
    private final JdbcTemplate jdbc=mock(JdbcTemplate.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final AiImpactService impacts=mock(AiImpactService.class);
    private final AiOperationService operations=mock(AiOperationService.class);
    private final NativeSecretContentHmac hmac=mock(NativeSecretContentHmac.class);
    private final NativeCredentialIntentRepository intents=mock(NativeCredentialIntentRepository.class);
    private final NativeCredentialApiAdapter api=mock(NativeCredentialApiAdapter.class);
    private final EnterpriseActor actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private final NativeCredentialApiAdapter.ManagedReference ref=NativeCredentialApiAdapter.ManagedReference.forProvider(42);
    private NativeProviderCredentialService service;
    private static final Instant NOW=Instant.parse("2026-10-31T00:00:00Z");
    @BeforeEach void setup(){
        var beans=new StaticListableBeanFactory();beans.addBean("native",api);
        service=new NativeProviderCredentialService(store,new AiJson(JsonMapper.builder().build()),sessions,impacts,operations,hmac,intents,beans.getBeanProvider(NativeCredentialApiAdapter.class),mock(NativeProviderIo.class));
        when(store.jdbc()).thenReturn(jdbc);when(store.tx(any())).thenAnswer(call->call.getArgument(0,Supplier.class).get());
        when(jdbc.queryForList(anyString(),eq(42L))).thenReturn(List.of(Map.of("state","DRAFT","protocol_profile_id","OPENAI_CHAT_COMPLETIONS_V1")));
        when(api.saveApiKey(eq(ref),any())).thenReturn(new NativeCredentialApiAdapter.SaveAcknowledgement(ref,NOW));
    }
    private NativeProviderCredentialContracts.Save input(){return new NativeProviderCredentialContracts.Save("LITELLM_NATIVE_V1",LITELLM_DB_API,"替换供应商凭据"," input 中文 ".toCharArray());}
    private static void cleared(char[] material){for(char value:material)assertEquals('\0',value);}
    @Test void savesWithoutOperationRegistrationHmacOrEditConflictAndClearsInput(){
        var input=input();var result=service.save(actor,"origin","42",input);
        assertEquals("SAVED",result.state());assertEquals(ref.name(),result.nativeCredentialName());cleared(input.apiKey());
        verify(api).saveApiKey(ref,input.apiKey());verifyNoInteractions(impacts,operations,hmac,intents);
        verify(store).audit(eq(actor),eq("AI_NATIVE_CREDENTIAL_SAVE"),eq("PROVIDER"),eq(42L),eq(Map.of()),anyMap(),anyString());
    }
    @Test void lostReplyReturnsExactQueryTargetAndNeverRegistersOrReplays(){
        when(api.saveApiKey(eq(ref),any())).thenThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"private"));var input=input();
        var failure=assertThrows(EnterpriseException.class,()->service.save(actor,"origin","42",input));
        assertEquals("NATIVE_CREDENTIAL_SAVE_UNCONFIRMED",failure.code());assertEquals(ref.name(),failure.details().get("nativeCredentialName"));
        assertEquals("NATIVE_WRITE",failure.details().get("checkpoint"));assertEquals("NATIVE_RESULT_UNKNOWN",failure.details().get("causeCode"));cleared(input.apiKey());
        verify(api,times(1)).saveApiKey(eq(ref),any());verify(jdbc).update("update enterprise_ai_provider set native_credential_generation=native_credential_generation+1 where id=?",42L);verifyNoInteractions(impacts,operations,hmac,intents);
    }
    @Test void explicitNewSaveAfterUnknownUsesSameIdentifierAndMayOverwrite(){
        when(api.saveApiKey(eq(ref),any())).thenThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"private"))
            .thenReturn(new NativeCredentialApiAdapter.SaveAcknowledgement(ref,NOW));
        assertThrows(EnterpriseException.class,()->service.save(actor,"origin","42",input()));
        assertEquals("SAVED",service.save(actor,"origin","42",input()).state());verify(api,times(2)).saveApiKey(eq(ref),any());
    }
    @Test void nativeRejectionKeepsSafeClassificationAndDoesNotBecomeUnknown(){
        when(api.saveApiKey(eq(ref),any())).thenThrow(new EnterpriseException("NATIVE_CREDENTIAL_REJECTED",502,"rejected",Map.of("nativeStatus",409)));
        var input=input();var failure=assertThrows(EnterpriseException.class,()->service.save(actor,"origin","42",input));
        assertEquals("NATIVE_CREDENTIAL_REJECTED",failure.code());cleared(input.apiKey());
    }
    @Test void associationCommitFailureCannotReplayOrClaimCompletedBusinessSave(){
        doThrow(new IllegalStateException("private database error")).when(store).audit(any(),anyString(),anyString(),any(),anyMap(),anyMap(),anyString());
        var failure=assertThrows(EnterpriseException.class,()->service.save(actor,"origin","42",input()));
        assertEquals("BUSINESS_ASSOCIATION",failure.details().get("checkpoint"));assertEquals("BUSINESS_COMMIT_FAILED",failure.details().get("causeCode"));
        assertFalse(failure.toString().contains("private"));verify(api,times(1)).saveApiKey(eq(ref),any());
    }
    @Test void staleActorAndArchivedProviderRejectBeforeNativeIoAndClearInput(){
        doThrow(new EnterpriseException("AUTH_REVOKED",403,"revoked")).when(store).requireCurrentActor(actor);
        var input=input();assertThrows(EnterpriseException.class,()->service.save(actor,"origin","42",input));cleared(input.apiKey());verifyNoInteractions(api);
        doNothing().when(store).requireCurrentActor(actor);
        when(jdbc.queryForList(anyString(),eq(42L))).thenReturn(List.of(Map.of("state","ARCHIVED","protocol_profile_id","OPENAI_CHAT_COMPLETIONS_V1")));
        assertEquals("OBJECT_ARCHIVED",assertThrows(EnterpriseException.class,()->service.save(actor,"origin","42",input())).code());verifyNoInteractions(api);
    }
    @Test void queryDoesNotConfirmLatestInputEvenWhenTheObjectExists(){
        when(api.inspect(ref)).thenReturn(new NativeCredentialApiAdapter.ManagedObservation(ref,true,List.of("api_key"),NOW));
        var status=service.current(actor,"42");assertEquals("PRESENT",status.presence());assertFalse(status.submittedValueConfirmed());assertEquals("WORKER_LOCAL",status.scope());
        verify(api,never()).saveApiKey(any(),any());verifyNoInteractions(operations,hmac,intents);
    }
    @Test void separateAdministratorsCanOverwriteWithoutVersionOrCommandFreeze(){
        var other=new EnterpriseActor(3,"other",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        assertEquals("SAVED",service.save(actor,"origin","42",input()).state());assertEquals("SAVED",service.save(other,"other-origin","42",input()).state());
        verify(api,times(2)).saveApiKey(eq(ref),any());verify(store,times(2)).requireCurrentActor(other);verifyNoInteractions(operations,hmac,intents);
    }
}

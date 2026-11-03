from pathlib import Path
import shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');base=root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway';out=root/'management/testing/results/litellm-mig11-replacement-write-retirement-20261103-evidence'
p=base/'LegacyReplacementWriteRetirementTest.java';assert not p.exists();p.write_text('''package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.function.Executable;
import org.springframework.mock.web.*;
import org.springframework.web.context.request.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@Tag("unit")
class LegacyReplacementWriteRetirementTest {
    private final DesktopCredentialReplacementService replacements=mock(DesktopCredentialReplacementService.class);
    private final DesktopReplacementKeyService keys=mock(DesktopReplacementKeyService.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final DesktopCredentialReplacementController replacementController=new DesktopCredentialReplacementController(replacements,sessions);
    private final DesktopReplacementKeyController keyController=new DesktopReplacementKeyController(keys,sessions);
    private final MockHttpServletResponse output=new MockHttpServletResponse();
    @AfterEach void reset(){RequestContextHolder.resetRequestAttributes();}
    private void request(){RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));}
    private List<Executable> writes(String body){String task=UUID.randomUUID().toString();return List.of(()->replacementController.challenge(task,"1",body),()->replacementController.prepare(task,"1",body),()->keyController.challenge(task,"1",body),()->keyController.issue(task,"1",body),()->keyController.claim(task,"1",body,output));}
    @Test void fiveRetiredWritesCheckDesktopThenRejectWithoutParsingOrInvokingAnyProducer(){
        request();for(String body:List.of("not-json","{\\"schemaVersion\\":1,\\"signature\\":\\"forged\\"}","x".repeat(20000)))for(var write:writes(body)){var denied=assertThrows(EnterpriseException.class,write);assertEquals(410,denied.status());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",denied.code());}
        verify(sessions,times(15)).requireDesktop();verifyNoInteractions(replacements,keys);assertEquals(0,output.getContentAsByteArray().length);
    }
    @Test void retiredWritesCannotBorrowAnUnauthenticatedOrRestrictedSession(){request();when(sessions.requireDesktop()).thenThrow(new EnterpriseException("AUTH_REQUIRED",401,"请登录"));for(var write:writes("not-json"))assertEquals("AUTH_REQUIRED",assertThrows(EnterpriseException.class,write).code());verify(sessions,times(5)).requireDesktop();verifyNoInteractions(replacements,keys);assertEquals(0,output.getContentAsByteArray().length);}
    @Test void queryExpansionCannotReachWritesOrHistory(){var request=new MockHttpServletRequest();request.addParameter("retry","true");RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));for(var write:writes("not-json"))assertThrows(EnterpriseException.class,write);String id=UUID.randomUUID().toString();assertThrows(EnterpriseException.class,()->replacementController.operation(id));assertThrows(EnterpriseException.class,()->keyController.operation(id));verifyNoInteractions(sessions,replacements,keys);}
    @Test void originalReadsDelegateWithoutRecoveringSendOrMaterial(){request();String id=UUID.randomUUID().toString();var original=Map.<String,Object>of("state","UNKNOWN","executionAuthorized",false);when(replacements.operation(id)).thenReturn(original);when(keys.operation(id)).thenReturn(original);assertEquals(original,replacementController.operation(id).getData());assertEquals(original,keyController.operation(id).getData());verify(replacements).operation(id);verify(keys).operation(id);verifyNoInteractions(sessions);}
}
''')
p=base/'NativeTurnActivationIT.java';s=p.read_text();anchor='    private record AtomicAdmissionFixture(';assert anchor in s
new='''    @Test void businessCurrentReplacementRetirementKeepsBothOriginalQueriesWithoutWritesOrNativeSends() throws Exception {
        String replacement=readyReplacement();var historical=replacementKeys();var input=replacementKeyIntent(replacement,"ISSUE");assertNotNull(issueReplacement(historical,input));int nativeSends=historical.sends().get();
        var main=continuationMain();doReturn(main.requireDesktop()).when(main).resolve(any());
        var replacements=new DesktopCredentialReplacementService(store,main);var keys=new DesktopReplacementKeyService(store,main);
        var mvc=org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup(new DesktopCredentialReplacementController(replacements,main),new DesktopReplacementKeyController(keys,main)).setControllerAdvice(new EnterpriseGateConfig.Errors()).addFilters(new EnterpriseGateFilter(mock(EnterpriseAuthService.class),main)).build();
        var tables=List.of("enterprise_ai_credential_replacement_challenge","enterprise_ai_credential_replacement_receipt","enterprise_ai_replacement_key_challenge","enterprise_ai_replacement_key_receipt","enterprise_ai_native_credential_replacement","enterprise_ai_native_credential","enterprise_ai_native_delivery","enterprise_ai_binding_lease","enterprise_ai_native_request_hold","enterprise_ai_task","enterprise_ai_generation","enterprise_ai_native_turn_activation");var before=new LinkedHashMap<String,String>();for(String table:tables)before.put(table,all(table));
        String prefix="/desktop/ai/tasks/"+prepared.task()+"/generations/1/";
        for(String suffix:List.of("credential-replacement/challenges","credential-replacement","replacement-key/challenges","replacement-key:issue","replacement-key:claim")){
            String path=prefix+suffix;var response=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path).servletPath(path).contentType("application/json").content("not-json")).andReturn().getResponse();assertEquals(410,response.getStatus(),response.getContentAsString());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",JSON.read(response.getContentAsString(),Map.class).get("errorCode"));assertEquals("no-store",response.getHeader("Cache-Control"));
        }
        for(var operation:Map.of("/desktop/ai/credential-replacements/",replacement,"/desktop/ai/replacement-key-operations/",input.operationId()).entrySet()){
            String path=operation.getKey()+operation.getValue();String previous=null;
            for(int attempt=0;attempt<2;attempt++){var response=mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(path).servletPath(path)).andReturn().getResponse();assertEquals(200,response.getStatus(),response.getContentAsString());var data=JSON.map(JSON.read(response.getContentAsString(),Map.class).get("data"));assertEquals(operation.getValue(),data.get("operationId"));assertFalse(data.containsKey("maySend"));assertFalse(data.containsKey("apiKey"));if(previous!=null)assertEquals(previous,response.getContentAsString());previous=response.getContentAsString();}
        }
        for(String table:tables)assertEquals(before.get(table),all(table),table);assertEquals(nativeSends,historical.sends().get());
    }
''';s=s.replace(anchor,new+anchor,1);p.write_text(s);shutil.copy2(__file__,out/'runners'/Path(__file__).name);print('Added 4 current unit cases and one PG/MockMvc retained-history case')

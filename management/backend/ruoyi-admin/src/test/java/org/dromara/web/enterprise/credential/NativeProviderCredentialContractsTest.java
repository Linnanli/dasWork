package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

class NativeProviderCredentialContractsTest {
    private final AiJson json=new AiJson(JsonMapper.builder().build());
    @Test void strictNativeSecretStringDecodesToClearableBuffer(){
        var request=json.read("{\"contractVersion\":\"LITELLM_NATIVE_V1\",\"executionBackend\":\"LITELLM_DB_API\",\"fields\":[{\"name\":\"apiKey\",\"action\":\"REPLACE\",\"value\":\" exact-value-中文 \"}]}",NativeProviderCredentialContracts.Replace.class);
        assertEquals(" exact-value-中文 ",new String(request.fields().getFirst().value()));assertFalse(request.toString().contains("exact-value"));assertFalse(request.fields().toString().contains("exact-value"));
        try(var secret=NativeProviderCredentialContracts.secrets(request.fields())){secret.useValue("apiKey",value->assertEquals(' ',value[0]));}
        request.close();for(char c:request.fields().getFirst().value())assertEquals('\0',c);
    }
    @Test void legacyAndUnknownSecretFieldsCannotEnterTheNativeContract(){
        assertThrows(EnterpriseException.class,()->json.read("{\"fields\":[{\"field\":\"apiKey\",\"action\":\"REPLACE\",\"value\":\"x\"}]}",NativeProviderCredentialContracts.Replace.class));
        assertThrows(EnterpriseException.class,()->json.read("{\"fields\":[{\"name\":\"apiKey\",\"action\":\"REPLACE\",\"value\":\"x\",\"savedValue\":\"x\"}]}",NativeProviderCredentialContracts.Replace.class));
        assertThrows(EnterpriseException.class,()->json.read("{\"commandId\":\"x\",\"commandId\":\"y\"}",NativeProviderCredentialContracts.Replace.class));
    }
    @Test void secretArraysAndScalarCoercionsCannotBypassTheStringSchema(){
        for(String value:java.util.List.of("[\"a\",\"b\"]","[65,66]","true","123"))
            assertThrows(EnterpriseException.class,()->json.read("{\"fields\":[{\"name\":\"apiKey\",\"action\":\"REPLACE\",\"value\":"+value+"}]}",NativeProviderCredentialContracts.Replace.class));
    }
    @Test void keepAndEmptyReplacementAreExplicitlyRejectedAndInputCanBeCleared(){
        var keep=json.read("{\"fields\":[{\"name\":\"apiKey\",\"action\":\"KEEP\",\"value\":null}]}",NativeProviderCredentialContracts.Replace.class);
        try(keep){assertEquals("REQUIREMENT_GAP",assertThrows(EnterpriseException.class,()->NativeProviderCredentialContracts.secrets(keep.fields())).code());}
        var empty=json.read("{\"fields\":[{\"name\":\"apiKey\",\"action\":\"REPLACE\",\"value\":\"\"}]}",NativeProviderCredentialContracts.Replace.class);
        try(empty){assertEquals("VALIDATION_ERROR",assertThrows(EnterpriseException.class,()->NativeProviderCredentialContracts.secrets(empty.fields())).code());}
    }
}

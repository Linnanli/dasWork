package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.gateway.NativeCredentialApiAdapter;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import java.util.Base64;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeProviderCredentialCapabilitiesTest {
    private static final String KEYS="old:"+Base64.getEncoder().encodeToString(new byte[32]);
    private NativeProviderCredentialCapabilities.View view(String current,String keys,boolean transport){
        var beans=new StaticListableBeanFactory();if(transport)beans.addBean("native",mock(NativeCredentialApiAdapter.class));
        return new NativeProviderCredentialCapabilities(new NativeSecretContentHmac(current,keys),beans.getBeanProvider(NativeCredentialApiAdapter.class)).describe();
    }
    @Test void transportAndCurrentKeyAllowInputButNeverAttestAdoptionOrDeletion(){
        var value=view("old",KEYS,true);assertTrue(value.writeConfigured());assertTrue(value.resubmitConfigured());
        assertFalse(value.adoptionReady());assertFalse(value.deleteReady());assertEquals("LITELLM_NATIVE_V1",value.contractVersion());
        assertEquals(java.util.List.of("apiKey"),value.fieldNames());assertTrue(value.blockedReasons().isEmpty());
        assertFalse(value.toString().contains("old:"));
    }
    @Test void historicalKeysAllowRecoveryWithoutClaimingNewWriteReadiness(){
        var value=view("",KEYS,true);assertFalse(value.writeConfigured());assertTrue(value.resubmitConfigured());
        assertEquals(java.util.List.of("NATIVE_CONTENT_PROOF_UNAVAILABLE"),value.blockedReasons());
    }
    @Test void absentTransportOrMalformedKeyringDisableInput(){
        var absent=view("old",KEYS,false);assertFalse(absent.writeConfigured());assertFalse(absent.resubmitConfigured());
        assertEquals(java.util.List.of("NATIVE_MANAGEMENT_UNAVAILABLE"),absent.blockedReasons());
        var malformed=view("old",KEYS+",broken",true);assertFalse(malformed.writeConfigured());assertFalse(malformed.resubmitConfigured());
    }
}

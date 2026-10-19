package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class NativeProtocolJsonTest {
    @Test void nativeNumbersKeepExactPrecisionAndIntegerTypes(){
        var amount=new BigDecimal("0.123456789123456789");long epoch=9_007_199_254_740_993L;
        var decoded=NativeProtocolJson.read(NativeProtocolJson.write(Map.of("amount",amount,"epoch",epoch)),Map.class);
        assertEquals(amount,decoded.get("amount"));assertEquals(epoch,decoded.get("epoch"));
    }
    @Test void malformedUtf8CannotBecomeReplacementCharacters(){
        byte[] input={'"',(byte)0xc3,(byte)0x28,'"'};
        assertThrows(EnterpriseException.class,()->NativeProtocolJson.read(input));
    }
    @Test void duplicateTrailingAndNullDocumentsAreRejected(){
        for(String input:List.of("{\"amount\":1,\"amount\":2}","{} {}","null"))
            assertThrows(EnterpriseException.class,()->NativeProtocolJson.read(input.getBytes(StandardCharsets.UTF_8)));
    }
    @Test void numericStringsRemainStringsForCallerValidation(){
        var row=NativeProtocolJson.read("{\"amount\":\"100\",\"epoch\":\"9007199254740993\"}",Map.class);
        assertEquals("100",row.get("amount"));assertEquals("9007199254740993",row.get("epoch"));
    }
}

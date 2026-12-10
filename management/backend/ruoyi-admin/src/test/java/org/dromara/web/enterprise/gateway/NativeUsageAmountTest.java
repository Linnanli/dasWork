package org.dromara.web.enterprise.gateway;

import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class NativeUsageAmountTest {
    @Test void nativeJsonTokensNeverPassThroughBinaryFloatingPoint(){
        var values=NativeProtocolJson.read("[6.0599999999999996e-05,9007199254740993,5e-324,1.7976931348623157e308]",List.class);
        assertEquals("0.000060599999999999996",NativeUsageAmount.read(values.get(0)).toPlainString());
        assertEquals("9007199254740993",NativeUsageAmount.read(values.get(1)).toPlainString());
        assertEquals(new BigDecimal("5e-324"),NativeUsageAmount.read(values.get(2)));
        assertEquals(new BigDecimal("1.7976931348623157e308"),NativeUsageAmount.read(values.get(3)));
    }
    @Test void malformedTypesPrecisionAndExponentAreBoundedBeforePlainExpansion(){
        for(Object value:List.of(0.1d,0.1f,"0.1",new BigDecimal("-1"),new BigDecimal("1e-325"),new BigDecimal("1e309"),
            new BigDecimal("123456789012345678901234567890123456789"),new BigDecimal("1e2147483647")))
            assertThrows(NumberFormatException.class,()->NativeUsageAmount.read(value));
        var sum=new BigDecimal("1e308").add(new BigDecimal("5e-324"));
        assertTrue(sum.precision()>38);assertTrue(NativeUsageAmount.boundedSum(sum));
        assertFalse(NativeUsageAmount.boundedSum(new BigDecimal("1e313")));
    }
}

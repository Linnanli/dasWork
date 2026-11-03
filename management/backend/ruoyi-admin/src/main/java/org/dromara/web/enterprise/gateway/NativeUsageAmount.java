package org.dromara.web.enterprise.gateway;

import java.math.BigDecimal;
import java.math.BigInteger;

/** Bounded, read-only native monetary values; never used for budget inputs or writes. */
final class NativeUsageAmount {
    private NativeUsageAmount(){ }

    static BigDecimal read(Object raw){
        // NativeProtocolJson supplies decimal tokens directly as BigDecimal, without a binary float hop.
        if(!(raw instanceof BigDecimal || raw instanceof BigInteger || raw instanceof Integer || raw instanceof Long))
            throw new NumberFormatException("Native amount must be a JSON decimal number");
        String text=raw.toString();
        if(text.length()>128)throw new NumberFormatException("Native amount token too long");
        var value=raw instanceof BigDecimal decimal?decimal:new BigDecimal(text);
        if(value.signum()<0 || value.precision()>38 || value.scale() < -308 || value.scale()>324
            || (long)value.precision()-value.scale()>309)throw new NumberFormatException("Native amount outside read bounds");
        return value;
    }

    static boolean boundedSum(BigDecimal value){
        // Existing reads add at most 10,000 native rows. Unlike a native input, an exact sum can exceed 38 significant digits.
        return value.signum()>=0 && value.scale()>=-308 && value.scale()<=324
            && (long)value.precision()-value.scale()<=313;
    }
}

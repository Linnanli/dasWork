package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import java.util.Map;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;

/** Original native Key identity retained for diagnostics and cleanup. */
public final class NativeExecutionKeyContext {
    private NativeExecutionKeyContext() { }

    public static void requireNative(Map<String,Object> row){
        if(!VERSION.equals(row.get("contract_version")))throw unavailable();
    }
    public static KeySpecification specification(Map<String,Object> row){
        requireNative(row);
        return new KeySpecification(row.get("id").toString(),row.get("binding_id").toString(),row.get("route").toString(),
            LiteLlmAdminAdapter.Protocol.valueOf(row.get("protocol").toString()),binding(row));
    }
    private static KeyBinding binding(Map<String,Object> row){try{return NativeProtocolJson.read(row.get("native_binding").toString(),KeyBinding.class);}catch(RuntimeException invalid){throw unavailable();}}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_KEY_BINDING_UNAVAILABLE",409,"原生 Key 预算归属或模型价格版本无法核验");}
}

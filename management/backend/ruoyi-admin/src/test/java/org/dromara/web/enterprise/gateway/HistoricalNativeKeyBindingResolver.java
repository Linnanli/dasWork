package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService;

import static org.dromara.web.enterprise.gateway.NativeV1Contracts.KeyBinding;

/** Adds the retired permission gate to the shared native identity resolver for historical tests. */
public final class HistoricalNativeKeyBindingResolver {
    private final NativeKeyBindingResolver bindings;
    private final NativeModelPermissionEffectivenessService permissions;

    public HistoricalNativeKeyBindingResolver(EnterpriseStore store, NativeSubjectService subjects,
                                              NativeModelPermissionEffectivenessService permissions) {
        this.bindings = new NativeKeyBindingResolver(store, subjects);
        this.permissions = permissions;
    }

    NativeKeyBindingResolver bindings() {
        return bindings;
    }

    KeyBinding resolve(long userId) {
        return bindings.resolve(userId);
    }

    void requireModelPermissionCommit(long userId, String route, KeyBinding binding) {
        if (permissions == null) {
            throw new EnterpriseException("NATIVE_PERMISSION_NOT_EFFECTIVE", 409, "原生模型权限生效来源尚未配置");
        }
        permissions.requireCurrentCommit(userId, route, binding);
    }
}

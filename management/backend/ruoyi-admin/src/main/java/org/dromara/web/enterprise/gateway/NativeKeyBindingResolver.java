package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;

/** Only Java business identity enters this resolver. Authorization and runtime qualification remain separate admission checks. */
public final class NativeKeyBindingResolver {
    private final EnterpriseStore store;private final NativeSubjectService subjects;
    private final org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService permissions;
    public NativeKeyBindingResolver(EnterpriseStore store,NativeSubjectService subjects){this(store,subjects,null);}
    public NativeKeyBindingResolver(EnterpriseStore store,NativeSubjectService subjects,
        org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService permissions){
        this.store=Objects.requireNonNull(store);this.subjects=Objects.requireNonNull(subjects);this.permissions=permissions;
    }
    public KeyBinding resolve(long userId){
        if(userId<1)throw unavailable();
        return store.tx(()->resolveLocked(userId));
    }
    /** Diagnostic caller owns the read transaction and may report unavailable mapping without a nested rollback marker. */
    KeyBinding observeCurrentInTransaction(long userId){
        if(userId<1 || !org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())throw unavailable();
        return resolveLocked(userId);
    }
    private KeyBinding resolveLocked(long userId){
        store.lockInstance();var control=store.jdbc().queryForMap("select policy_epoch,organization_version from enterprise_ai_control_state where instance_id=1 for update");
            long organizationVersion=store.jdbc().queryForObject("select organization_version from enterprise_instance where id=1",Long.class);
            if(organizationVersion!=EnterpriseStore.number(control.get("organization_version")))throw unavailable();
            var user=store.user(userId);if(!"ACTIVE".equals(user.get("account_status")) || !"0".equals(user.get("status")) || user.get("dept_id")==null || user.get("credential_kind")!=null)throw unavailable();
            var path=NativeSubjectService.departmentPath(store,EnterpriseStore.number(user.get("dept_id")));
            var organization=subjects.verified(Subject.ORGANIZATION,1);var employee=subjects.verified(Subject.USER,userId);
            if(!organization.nativeId().equals(employee.organizationId()))throw unavailable();
            var tags=new ArrayList<String>();String team=null;
            for(long department:path){var mapped=subjects.verified(Subject.DEPARTMENT,department);if(!organization.nativeId().equals(mapped.organizationId()))throw unavailable();tags.add(mapped.nativeId());team=mapped.teamId();}
            return new KeyBinding(organization.nativeId(),employee.nativeId(),team,tags,EnterpriseStore.number(control.get("organization_version")),EnterpriseStore.number(control.get("policy_epoch")));
    }
    /** Recheck before activation/claim/dispatch: a movement invalidates even an unexpired old Key snapshot. */
    public void requireCurrent(long userId,KeyBinding snapshot){if(snapshot==null || !snapshot.equals(resolve(userId)))throw unavailable();}
    /** Ordinary Key publication only. Mapping diagnostics and original cleanup do not acquire execution authority. */
    public void requireModelPermissionCommit(long userId,String route,KeyBinding binding){
        if(permissions==null)throw new EnterpriseException("NATIVE_PERMISSION_NOT_EFFECTIVE",409,"原生模型权限生效来源尚未配置");
        permissions.requireCurrentCommit(userId,route,binding);
    }
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_KEY_BINDING_UNAVAILABLE",409,"原生 Key 预算归属缺失或组织版本已改变");}
}

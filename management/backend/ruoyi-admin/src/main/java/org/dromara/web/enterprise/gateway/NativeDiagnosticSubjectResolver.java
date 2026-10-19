package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.math.BigDecimal;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Objects;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;

/** Read-only, current-source check for a separately provisioned diagnostic principal and its parent budgets. */
public final class NativeDiagnosticSubjectResolver {
    public record Resolution(KeyBinding binding,BigDecimal maxCheckBudgetCny,String sourceSha256,
                             List<NativeSubjectService.Mapping> budgetSubjects) {
        public Resolution {budgetSubjects=List.copyOf(budgetSubjects);}

        /** Stable identity of the business budget path verified before the original check was accepted. */
        public String budgetPathSha256() {
            try {
                MessageDigest digest=MessageDigest.getInstance("SHA-256");
                field(digest,"DASWORK_DIAGNOSTIC_BUDGET_PATH_V1");
                field(digest,Integer.toString(budgetSubjects.size()));
                for(var mapping:budgetSubjects) {
                    field(digest,mapping.contractVersion());field(digest,mapping.id());
                    field(digest,mapping.subject().name());field(digest,mapping.subjectId());
                    field(digest,mapping.nativeId());field(digest,mapping.organizationId());
                    field(digest,mapping.budgetId());field(digest,mapping.teamId());
                    field(digest,mapping.initialLimit()==null?null:mapping.initialLimit().stripTrailingZeros().toPlainString());
                    field(digest,mapping.initialResetAt());field(digest,mapping.createdAt());
                    field(digest,mapping.state());field(digest,mapping.version());
                }
                return HexFormat.of().formatHex(digest.digest());
            }catch(NoSuchAlgorithmException unavailable){throw new IllegalStateException(unavailable);}
        }

        private static void field(MessageDigest digest,String value) {
            byte[] bytes=value==null?null:value.getBytes(StandardCharsets.UTF_8);
            digest.update(ByteBuffer.allocate(Integer.BYTES).putInt(bytes==null?-1:bytes.length).array());
            if(bytes!=null)digest.update(bytes);
        }
    }

    private final EnterpriseStore store;
    private final NativeSubjectService subjects;
    private final NativeV1AdminAdapter nativeApi;
    private final NativeDiagnosticSubjectPin source;

    public NativeDiagnosticSubjectResolver(EnterpriseStore store,NativeSubjectService subjects,
                                           NativeV1AdminAdapter nativeApi,NativeDiagnosticSubjectPin source) {
        this.store=Objects.requireNonNull(store);this.subjects=Objects.requireNonNull(subjects);
        this.nativeApi=Objects.requireNonNull(nativeApi);this.source=Objects.requireNonNull(source);
    }

    public boolean configured(){return source.configured();}

    /** Native reads run outside the business transaction; all business references are then rechecked. */
    public Resolution resolve() {
        if(!configured())throw unavailable();
        Resolution before=store.tx(this::snapshot);
        KeyBinding binding=before.binding();
        nativeApi.verifyDiagnosticUser(binding.userId(),binding.organizationId(),binding.teamId());
        nativeApi.verifyTeam(binding.teamId(),binding.organizationId());
        for(var mapping:before.budgetSubjects()) {
            var observation=nativeApi.observeBudget(mapping.subject(),mapping.nativeId());
            if(!Objects.equals(mapping.budgetId(),observation.budgetId()) || !"1mo".equals(observation.duration())
                || observation.resetAt()==null || !observation.resetAt().isAfter(Instant.now()))throw unavailable();
        }
        Resolution after=store.tx(this::snapshot);
        if(!before.equals(after))throw unavailable();
        return after;
    }

    /** Recheck the prior native readback's business identity in the original command transaction. */
    public void requireCurrentSnapshot(Resolution expected) {
        if(!TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("诊断主体快照必须在原命令事务中核对");
        if(!configured() || expected==null || !expected.equals(snapshot()))throw unavailable();
    }

    private Resolution snapshot() {
        var instance=store.lockInstance();
        if(!"READY".equals(instance.get("state")))throw unavailable();
        var control=store.jdbc().queryForMap("select policy_epoch,organization_version from enterprise_ai_control_state where instance_id=1 for update");
        long organizationVersion=EnterpriseStore.number(instance.get("organization_version"));
        if(organizationVersion!=EnterpriseStore.number(control.get("organization_version")))throw unavailable();
        var configured=source.document();
        var organization=subjects.verified(Subject.ORGANIZATION,1);
        if(!configured.organizationId().equals(organization.nativeId()) || organization.budgetId()==null)throw unavailable();
        var paths=NativeSubjectService.departmentPath(store,configured.departmentId());
        var tags=new ArrayList<String>();var budgets=new ArrayList<NativeSubjectService.Mapping>();
        budgets.add(organization);
        for(long department:paths) {
            var mapping=subjects.verified(Subject.DEPARTMENT,department);
            if(!organization.nativeId().equals(mapping.organizationId()) || mapping.budgetId()==null)throw unavailable();
            tags.add(mapping.nativeId());budgets.add(mapping);
        }
        // Business subject IDs and department teams may never be reused for the independent diagnostic principal.
        Integer collisions=store.jdbc().queryForObject("""
            select count(*) from enterprise_ai_native_subject
            where instance_id=1 and (native_id in (?,?) or team_id in (?,?))
            """,Integer.class,configured.userId(),configured.teamId(),configured.userId(),configured.teamId());
        if(collisions==null || collisions!=0)throw unavailable();
        var binding=new KeyBinding(organization.nativeId(),configured.userId(),configured.teamId(),tags,
            organizationVersion,EnterpriseStore.number(control.get("policy_epoch")));
        return new Resolution(binding,configured.maxCheckBudgetCny(),source.sha256(),budgets);
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE",503,"独立诊断主体及预算路径尚未核验");
    }
}

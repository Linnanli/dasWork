package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeDiagnosticSubjectResolver;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiOperationWorker;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;

/** Read-only inputs for a future restricted diagnostic. This never issues a check or qualifies a model. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelDiagnosticPreflightService {
    private final NativeModelCatalogService catalog;
    private final List<NativeDiagnosticSubjectResolver> diagnosticSubjects;
    private final List<AiOperationWorker> operationWorkers;
    private final List<NativeDiagnosticReadinessService> suiteReadiness;

    /** Immutable inputs retained for the original diagnostic command. */
    public record Inspection(DiagnosticPreflight view,NativeDiagnosticReadinessService.Source suiteSource,
        NativeModelCatalogService.DeploymentReference deployment,String credentialOperation) { }

    public NativeModelDiagnosticPreflightService(NativeModelCatalogService catalog) {
        this(catalog,List.of(),List.of(),List.of());
    }
    @Autowired
    public NativeModelDiagnosticPreflightService(NativeModelCatalogService catalog,
        List<NativeDiagnosticSubjectResolver> diagnosticSubjects,List<AiOperationWorker> operationWorkers,
        List<NativeDiagnosticReadinessService> suiteReadiness) {
        this.catalog=catalog;this.diagnosticSubjects=List.copyOf(diagnosticSubjects);
        this.operationWorkers=List.copyOf(operationWorkers);this.suiteReadiness=List.copyOf(suiteReadiness);
    }

    public DiagnosticPreflight inspect(EnterpriseActor actor,String modelId,String priceRevision) {
        return inspectForCommand(actor,modelId,priceRevision).view();
    }

    public Inspection inspectForCommand(EnterpriseActor actor,String modelId,String priceRevision) {
        var price=catalog.getPrice(actor,modelId,priceRevision);
        var revision=catalog.getRevision(actor,modelId,price.modelRevision());
        var blockers=new LinkedHashSet<String>();
        if(revision.retiredAt()!=null)blockers.add("NATIVE_REVISION_RETIRED");
        if(!revision.missingFields().isEmpty())blockers.add("NATIVE_REVISION_INCOMPLETE");
        if("CLOSED".equals(revision.credentialSourceState()))blockers.add("NATIVE_CREDENTIAL_SOURCE_CLOSED");
        else if(!"ACKNOWLEDGED_ADOPTION_UNVERIFIED".equals(revision.credentialSourceState()))blockers.add("NATIVE_CREDENTIAL_SOURCE_UNRECONCILED");
        if(!price.modelRevision().equals(revision.revision()))blockers.add("NATIVE_PRICE_MAPPING_MISMATCH");
        if(!"CNY".equals(price.currency()))blockers.add("NATIVE_PRICE_CURRENCY_UNVERIFIED");
        if(Instant.parse(price.effectiveAt()).isAfter(Instant.now()))blockers.add("NATIVE_PRICE_NOT_EFFECTIVE");
        if(AiModelQualification.priceIncomplete(price.missingFields()))blockers.add("NATIVE_PRICE_INCOMPLETE");
        var deployment=catalog.findDeployment(actor,modelId,revision.revision(),price.revision());
        if(deployment==null)blockers.add("NATIVE_MODEL_DEPLOYMENT_REFERENCE_UNAVAILABLE");
        else if(!price.effectiveCostDigest().equals(deployment.effectiveCostDigest()))
            blockers.add("NATIVE_MODEL_DEPLOYMENT_REFERENCE_MISMATCH");
        var credential=catalog.diagnosticCredentialOperation(actor,modelId,revision.revision(),price.revision());
        if(credential==null)blockers.add("NATIVE_DIAGNOSTIC_CREDENTIAL_UNAVAILABLE");
        DiagnosticSubjectProjection diagnosticSubject;
        boolean budgetConnected=false;
        String budgetBlocker="NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED";
        if(diagnosticSubjects.size()!=1 || !diagnosticSubjects.getFirst().configured()) {
            blockers.add("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE");
            diagnosticSubject=unavailableSubject();
        } else {
            try {
                var resolved=diagnosticSubjects.getFirst().resolve();
                if(resolved==null || resolved.maxCheckBudgetCny()==null || resolved.maxCheckBudgetCny().signum()<=0
                    || resolved.sourceSha256()==null || !resolved.sourceSha256().matches("[0-9a-f]{64}")
                    || !resolved.budgetPathSha256().matches("[0-9a-f]{64}"))
                    throw new EnterpriseException("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE",409,"诊断主体来源不完整");
                diagnosticSubject=new DiagnosticSubjectProjection("CURRENT_SOURCE",
                    resolved.maxCheckBudgetCny().toPlainString(),resolved.sourceSha256(),resolved.budgetPathSha256());
                budgetConnected=resolved.budgetPathVerified();
            }catch(EnterpriseException unavailable) {
                blockers.add("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE");
                budgetBlocker="NATIVE_DIAGNOSTIC_BUDGET_UNAVAILABLE";
                diagnosticSubject=unavailableSubject();
            }
        }
        if(!budgetConnected)blockers.add(budgetBlocker);
        NativeDiagnosticReadinessService.Source suiteSource=null;
        if(suiteReadiness.size()!=1)blockers.add("NATIVE_DIAGNOSTIC_SUITE_NOT_CONNECTED");
        else {
            try {suiteSource=suiteReadiness.getFirst().observe(actor);}
            catch(EnterpriseException unavailable){blockers.add("NATIVE_DIAGNOSTIC_SUITE_UNAVAILABLE");}
            if(suiteSource==null)blockers.add("NATIVE_DIAGNOSTIC_SUITE_UNAVAILABLE");
        }
        if(operationWorkers.size()!=1 || !operationWorkers.getFirst().canDispatch(AiContracts.Kind.MODEL_CHECK,
            NativeV1Contracts.ExecutionBackend.LITELLM_DB_API)) blockers.add("CHECK_EXECUTOR_NOT_CONNECTED");
        return new Inspection(new DiagnosticPreflight(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
            modelId,revision.revision(),price.revision(),revision.configDigest(),price.effectiveCostDigest(),
            Instant.now().toString(),diagnosticSubject,blockers.isEmpty()?"READY":"BLOCKED",List.copyOf(blockers)),suiteSource,deployment,credential);
    }

    /** Local source recheck under the original command lock; no network reads. */
    public void requireCurrentSourcesCommit(EnterpriseActor actor,Inspection inspection) {
        if(suiteReadiness.size()!=1 || inspection==null || inspection.suiteSource()==null)
            throw new EnterpriseException("NATIVE_DIAGNOSTIC_SUITE_UNAVAILABLE",409,"Main 诊断套件就绪来源不可核对");
        suiteReadiness.getFirst().requireCurrentCommit(actor,inspection.suiteSource());
        var view=inspection.view();
        if(inspection.credentialOperation()==null || !Objects.equals(inspection.credentialOperation(),
                catalog.diagnosticCredentialOperation(actor,view.modelId(),view.modelRevision(),view.priceRevision()))
            || inspection.deployment()==null || !Objects.equals(inspection.deployment(),
                catalog.findDeployment(actor,view.modelId(),view.modelRevision(),view.priceRevision())))
            throw new EnterpriseException("NATIVE_DIAGNOSTIC_SOURCE_CHANGED",409,"原诊断部署或凭据来源已变化");
    }

    private static DiagnosticSubjectProjection unavailableSubject() {
        return new DiagnosticSubjectProjection("UNAVAILABLE",null,null,null);
    }
}

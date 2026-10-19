package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeDiagnosticSubjectResolver;
import org.dromara.web.enterprise.gateway.NativeWorkerChannelService;
import org.dromara.web.enterprise.gateway.NativeWorkerIdentityService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.time.Duration;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;

/** Read-only inputs for a future restricted diagnostic. This never issues a check or qualifies a model. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelDiagnosticPreflightService {
    private final NativeModelCatalogService catalog;
    private final List<NativeWorkerChannelService> workers;
    private final List<NativeDiagnosticSubjectResolver> diagnosticSubjects;

    public NativeModelDiagnosticPreflightService(NativeModelCatalogService catalog,List<NativeWorkerChannelService> workers) {
        this(catalog,workers,List.of());
    }

    @Autowired
    public NativeModelDiagnosticPreflightService(NativeModelCatalogService catalog,List<NativeWorkerChannelService> workers,
                                                  List<NativeDiagnosticSubjectResolver> diagnosticSubjects) {
        this.catalog=catalog;this.workers=List.copyOf(workers);this.diagnosticSubjects=List.copyOf(diagnosticSubjects);
    }

    public DiagnosticPreflight inspect(EnterpriseActor actor,String modelId,String priceRevision) {
        var price=catalog.getPrice(actor,modelId,priceRevision);
        var revision=catalog.getRevision(actor,modelId,price.modelRevision());
        var blockers=new LinkedHashSet<String>();
        if(revision.retiredAt()!=null)blockers.add("NATIVE_REVISION_RETIRED");
        if(!revision.missingFields().isEmpty())blockers.add("NATIVE_REVISION_INCOMPLETE");
        if("CLOSED".equals(revision.credentialSourceState()))blockers.add("NATIVE_CREDENTIAL_SOURCE_CLOSED");
        else if(!"ACKNOWLEDGED_ADOPTION_UNVERIFIED".equals(revision.credentialSourceState()))blockers.add("NATIVE_CREDENTIAL_SOURCE_UNRECONCILED");
        blockers.add("NATIVE_CREDENTIAL_ADOPTION_UNVERIFIED");
        if(!price.modelRevision().equals(revision.revision()))blockers.add("NATIVE_PRICE_MAPPING_MISMATCH");
        if(!"CNY".equals(price.currency()))blockers.add("NATIVE_PRICE_CURRENCY_UNVERIFIED");
        if(!price.missingFields().isEmpty())blockers.add("NATIVE_PRICE_INCOMPLETE");
        if(Instant.parse(price.effectiveAt()).isAfter(Instant.now()))blockers.add("NATIVE_PRICE_NOT_EFFECTIVE");
        if(price.nativeCostObservation()==null)blockers.add("NATIVE_EFFECTIVE_COST_NOT_OBSERVED");
        else {
            var cost=price.nativeCostObservation();
            if(!cost.catalogDeclarationMatches())blockers.add("NATIVE_COST_CATALOG_MISMATCH");
            if(!cost.declaredRatesMatch())blockers.add("NATIVE_COST_RATES_MISMATCH");
            if(!cost.undeclaredFields().isEmpty())blockers.add("NATIVE_COST_EXTRA_FIELDS");
            if(!"VERIFIED_CNY".equals(cost.currencyEvidence()))blockers.add("NATIVE_CNY_SOURCE_UNVERIFIED");
            if(!"VERIFIED".equals(cost.freezeState()))blockers.add("NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED");
        }
        var deployment=catalog.findDeployment(actor,modelId,revision.revision(),price.revision());
        boolean inspectModel=deployment!=null
            && ("dw-model-"+modelId+"-r"+revision.revision()+"-p"+price.revision()).equals(deployment.route())
            && price.effectiveCostDigest().equals(deployment.effectiveCostDigest());
        if(deployment==null)blockers.add("NATIVE_MODEL_DEPLOYMENT_REFERENCE_UNAVAILABLE");
        else if(!inspectModel)blockers.add("NATIVE_MODEL_DEPLOYMENT_REFERENCE_MISMATCH");
        WorkerProjection projection;
        try {
            if(workers.size()!=1)throw new EnterpriseException("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED",503,
                "逐进程管理通道尚未配置");
            if(inspectModel) {
                var observed=workers.getFirst().observeDeclaredModelWithin(deployment.deploymentId(),modelId,
                    revision.revision(),price.revision(),price.effectiveCostDigest(),Duration.ofSeconds(8));
                projection=workerProjection("CURRENT_DECLARED_MODEL_ADOPTED",observed.channels());
            }else {
                var observed=workers.getFirst().observeDeclaredWithin(Duration.ofSeconds(8));
                projection=workerProjection("CURRENT_DECLARED",observed);
            }
        }catch(EnterpriseException unavailable) {
            if(!List.of("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED","NATIVE_WORKER_CHANNELS_UNAVAILABLE").contains(unavailable.code()))throw unavailable;
            projection=unavailableWorkers();
            blockers.add(unavailable.code());
        }
        // A network observation cannot hold the business lock. Recheck both immutable references and current source state.
        var refreshedPrice=catalog.getPrice(actor,modelId,priceRevision);
        var refreshedRevision=catalog.getRevision(actor,modelId,price.modelRevision());
        var refreshedDeployment=catalog.findDeployment(actor,modelId,revision.revision(),price.revision());
        if(!price.equals(refreshedPrice) || !revision.equals(refreshedRevision) || !Objects.equals(deployment,refreshedDeployment)) {
            blockers.add("NATIVE_DIAGNOSTIC_SOURCE_CHANGED");
            projection=unavailableWorkers();
        }
        blockers.add("NATIVE_FLEET_COMPLETENESS_UNVERIFIED");
        blockers.add("NATIVE_MODEL_DEPLOYMENT_ADOPTION_UNVERIFIED");
        DiagnosticSubjectProjection diagnosticSubject;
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
            }catch(EnterpriseException unavailable) {
                blockers.add("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE");
                diagnosticSubject=unavailableSubject();
            }
        }
        blockers.add("NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED");
        blockers.add("NATIVE_DIAGNOSTIC_SUITE_NOT_CONNECTED");
        blockers.add("CHECK_EXECUTOR_NOT_CONNECTED");
        return new DiagnosticPreflight(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
            modelId,revision.revision(),price.revision(),revision.configDigest(),price.effectiveCostDigest(),
            Instant.now().toString(),projection,diagnosticSubject,"BLOCKED",List.copyOf(blockers));
    }

    private static WorkerProjection workerProjection(String state, NativeWorkerChannelService.Observed observed) {
        var workers=observed.workers();
        return new WorkerProjection(state,workers.size(),observed.checkedAt().toString(),
            observed.manifestSha256(),observed.trustSha256(),
            workers.stream().map(NativeWorkerIdentityService.Match::mapCaptureId).distinct().sorted().toList(),
            workers.stream().map(NativeWorkerIdentityService.Match::censusCaptureId).distinct().sorted().toList());
    }

    private static WorkerProjection unavailableWorkers() {
        return new WorkerProjection("UNAVAILABLE",0,null,null,null,List.of(),List.of());
    }

    private static DiagnosticSubjectProjection unavailableSubject() {
        return new DiagnosticSubjectProjection("UNAVAILABLE",null,null,null);
    }
}

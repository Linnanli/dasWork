package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.credential.NativeCredentialIntentRepository;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeDiagnosticSubjectResolver;
import org.dromara.web.enterprise.gateway.NativeWorkerChannelService;
import org.dromara.web.enterprise.gateway.NativeWorkerIdentityService;
import org.dromara.web.enterprise.gateway.NativeDirectIngressService;
import org.dromara.web.enterprise.gateway.NativeManagedConfigurationService;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiOperationWorker;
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
    private final List<AiOperationWorker> operationWorkers;
    private final List<NativeDiagnosticReadinessService> suiteReadiness;
    private final List<NativeCnyPriceSource> cnyPrices;
    private final List<NativeDirectIngressService> ingresses;
    private final List<NativeManagedConfigurationService> managedConfigurations;

    /** Internal commit source; the public preflight projection contains no desktop session or instance identity. */
    public record Inspection(DiagnosticPreflight view,NativeDiagnosticReadinessService.Source suiteSource,
        NativeCredentialIntentRepository.Plan credentialSource,NativeWorkerChannelService.CostExpectation costSource,
        NativeCnyPriceSource.Source currencySource,NativeWorkerChannelService.ModelObserved retentionSource,
        NativeDirectIngressService.Source servingSource,NativeManagedConfigurationService.Observed managedSource) {
        public Inspection(DiagnosticPreflight view,NativeDiagnosticReadinessService.Source suiteSource,
            NativeCredentialIntentRepository.Plan credentialSource,NativeWorkerChannelService.CostExpectation costSource,
            NativeCnyPriceSource.Source currencySource,NativeWorkerChannelService.ModelObserved retentionSource,
            NativeDirectIngressService.Source servingSource){
            this(view,suiteSource,credentialSource,costSource,currencySource,retentionSource,servingSource,null);}
        public Inspection(DiagnosticPreflight view,NativeDiagnosticReadinessService.Source suiteSource,
            NativeCredentialIntentRepository.Plan credentialSource,NativeWorkerChannelService.CostExpectation costSource,
            NativeCnyPriceSource.Source currencySource,NativeWorkerChannelService.ModelObserved retentionSource){
            this(view,suiteSource,credentialSource,costSource,currencySource,retentionSource,null);}
        public Inspection(DiagnosticPreflight view,NativeDiagnosticReadinessService.Source suiteSource,
            NativeCredentialIntentRepository.Plan credentialSource,NativeWorkerChannelService.CostExpectation costSource,
            NativeCnyPriceSource.Source currencySource){this(view,suiteSource,credentialSource,costSource,currencySource,null);}
        public Inspection(DiagnosticPreflight view,NativeDiagnosticReadinessService.Source suiteSource,
            NativeCredentialIntentRepository.Plan credentialSource,NativeWorkerChannelService.CostExpectation costSource){this(view,suiteSource,credentialSource,costSource,null);}
        public Inspection(DiagnosticPreflight view,NativeDiagnosticReadinessService.Source suiteSource){this(view,suiteSource,null);}
        public Inspection(DiagnosticPreflight view,NativeDiagnosticReadinessService.Source suiteSource,
            NativeCredentialIntentRepository.Plan credentialSource){this(view,suiteSource,credentialSource,null);}
    }

    public NativeModelDiagnosticPreflightService(NativeModelCatalogService catalog,List<NativeWorkerChannelService> workers) {
        this(catalog,workers,List.of());
    }

    public NativeModelDiagnosticPreflightService(NativeModelCatalogService catalog,List<NativeWorkerChannelService> workers,
                                                  List<NativeDiagnosticSubjectResolver> diagnosticSubjects) {
        this(catalog,workers,diagnosticSubjects,List.of());
    }

    public NativeModelDiagnosticPreflightService(NativeModelCatalogService catalog,List<NativeWorkerChannelService> workers,
                                                  List<NativeDiagnosticSubjectResolver> diagnosticSubjects,
                                                  List<AiOperationWorker> operationWorkers) {
        this(catalog,workers,diagnosticSubjects,operationWorkers,List.of());
    }

    public NativeModelDiagnosticPreflightService(NativeModelCatalogService catalog,List<NativeWorkerChannelService> workers,
                                                  List<NativeDiagnosticSubjectResolver> diagnosticSubjects,
                                                  List<AiOperationWorker> operationWorkers,
                                                  List<NativeDiagnosticReadinessService> suiteReadiness) {
        this(catalog,workers,diagnosticSubjects,operationWorkers,suiteReadiness,List.of());
    }

    public NativeModelDiagnosticPreflightService(NativeModelCatalogService catalog,List<NativeWorkerChannelService> workers,
                                                  List<NativeDiagnosticSubjectResolver> diagnosticSubjects,
                                                  List<AiOperationWorker> operationWorkers,
                                                  List<NativeDiagnosticReadinessService> suiteReadiness,
                                                  List<NativeCnyPriceSource> cnyPrices) {
        this(catalog,workers,diagnosticSubjects,operationWorkers,suiteReadiness,cnyPrices,List.of());
    }
    public NativeModelDiagnosticPreflightService(NativeModelCatalogService catalog,List<NativeWorkerChannelService> workers,
                                                  List<NativeDiagnosticSubjectResolver> diagnosticSubjects,
                                                  List<AiOperationWorker> operationWorkers,
                                                  List<NativeDiagnosticReadinessService> suiteReadiness,
                                                  List<NativeCnyPriceSource> cnyPrices,List<NativeDirectIngressService> ingresses) {
        this(catalog,workers,diagnosticSubjects,operationWorkers,suiteReadiness,cnyPrices,ingresses,List.of());
    }
    @Autowired
    public NativeModelDiagnosticPreflightService(NativeModelCatalogService catalog,List<NativeWorkerChannelService> workers,
        List<NativeDiagnosticSubjectResolver> diagnosticSubjects,List<AiOperationWorker> operationWorkers,
        List<NativeDiagnosticReadinessService> suiteReadiness,List<NativeCnyPriceSource> cnyPrices,
        List<NativeDirectIngressService> ingresses,List<NativeManagedConfigurationService> managedConfigurations) {
        this.catalog=catalog;this.workers=List.copyOf(workers);this.diagnosticSubjects=List.copyOf(diagnosticSubjects);
        this.operationWorkers=List.copyOf(operationWorkers);
        this.suiteReadiness=List.copyOf(suiteReadiness);
        this.cnyPrices=List.copyOf(cnyPrices);
        this.ingresses=List.copyOf(ingresses);
        this.managedConfigurations=List.copyOf(managedConfigurations);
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
        var credential=catalog.credentialAdoptionPlan(actor,modelId,revision.revision(),price.revision());
        var expectedCost=catalog.costAdoptionExpectation(actor,modelId,revision.revision(),price.revision());
        boolean credentialAdopted=false;
        boolean costAdopted=false;
        NativeWorkerChannelService.ModelObserved configurationObserved=null;
        NativeManagedConfigurationService.Observed managedObserved=null;
        WorkerProjection projection;
        try {
            if(!managedConfigurations.isEmpty()) {
                if(managedConfigurations.size()!=1 || !inspectModel)throw new EnterpriseException("NATIVE_MANAGED_CONFIGURATION_UNAVAILABLE",409,"原生配置管理通道不可核对");
                managedObserved=managedConfigurations.getFirst().observe(deployment.deploymentId(),modelId,revision.revision(),
                    price.revision(),price.effectiveCostDigest(),credential,expectedCost);
                projection=new WorkerProjection("MANAGED_CHANNEL_CONFIGURATION_ADOPTED",0,managedObserved.checkedAt().toString(),null,null,List.of(),List.of());
                costAdopted=true;credentialAdopted=true;
            } else {
            if(workers.size()!=1)throw new EnterpriseException("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED",503,
                "逐进程管理通道尚未配置");
            if(inspectModel) {
                if(expectedCost!=null) {
                    if(!expectedCost.effectiveCostDigest().equals(price.effectiveCostDigest()))
                        throw new EnterpriseException("NATIVE_WORKER_CHANNELS_UNAVAILABLE",409,"价格来源版本不匹配");
                    var observed=workers.getFirst().observeDeclaredConfigurationWithin(deployment.deploymentId(),modelId,
                        revision.revision(),price.revision(),price.effectiveCostDigest(),credential,expectedCost,Duration.ofSeconds(8));
                    projection=workerProjection(credential==null?"CURRENT_DECLARED_PRICING_ADOPTED":"CURRENT_DECLARED_CONFIGURATION_ADOPTED",observed.channels());
                    configurationObserved=observed;
                    costAdopted=true;credentialAdopted=credential!=null;
                }else if(credential==null) {
                    var observed=workers.getFirst().observeDeclaredModelWithin(deployment.deploymentId(),modelId,
                        revision.revision(),price.revision(),price.effectiveCostDigest(),Duration.ofSeconds(8));
                    projection=workerProjection("CURRENT_DECLARED_MODEL_ADOPTED",observed.channels());
                } else {
                    var observed=workers.getFirst().observeDeclaredCredentialWithin(deployment.deploymentId(),modelId,
                        revision.revision(),price.revision(),price.effectiveCostDigest(),credential,Duration.ofSeconds(8));
                    projection=workerProjection("CURRENT_DECLARED_CREDENTIAL_ADOPTED",observed.channels());
                    credentialAdopted=true;
                }
            }else {
                var observed=workers.getFirst().observeDeclaredWithin(Duration.ofSeconds(8));
                projection=workerProjection("CURRENT_DECLARED",observed);
            }
            }
        }catch(EnterpriseException unavailable) {
            if(!List.of("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED","NATIVE_WORKER_CHANNELS_UNAVAILABLE","NATIVE_MANAGED_CONFIGURATION_UNAVAILABLE").contains(unavailable.code()))throw unavailable;
            projection=unavailableWorkers();
            blockers.add(unavailable.code());
        }
        // A network observation cannot hold the business lock. Recheck both immutable references and current source state.
        var refreshedPrice=catalog.getPrice(actor,modelId,priceRevision);
        var refreshedRevision=catalog.getRevision(actor,modelId,price.modelRevision());
        var refreshedDeployment=catalog.findDeployment(actor,modelId,revision.revision(),price.revision());
        var refreshedCredential=catalog.credentialAdoptionPlan(actor,modelId,revision.revision(),price.revision());
        var refreshedCost=catalog.costAdoptionExpectation(actor,modelId,revision.revision(),price.revision());
        if(!price.equals(refreshedPrice) || !revision.equals(refreshedRevision) || !Objects.equals(deployment,refreshedDeployment)
            || !sameCredential(credential,refreshedCredential) || !Objects.equals(expectedCost,refreshedCost)) {
            blockers.add("NATIVE_DIAGNOSTIC_SOURCE_CHANGED");
            projection=unavailableWorkers();
            credentialAdopted=false;
            costAdopted=false;
            managedObserved=null;
        }
        if(costAdopted)blockers.removeAll(List.of("NATIVE_EFFECTIVE_COST_NOT_OBSERVED","NATIVE_COST_CATALOG_MISMATCH",
            "NATIVE_COST_RATES_MISMATCH","NATIVE_COST_EXTRA_FIELDS"));
        NativeCnyPriceSource.Source currencySource=null;
        if(costAdopted && cnyPrices.size()==1) {
            try{currencySource=cnyPrices.getFirst().observe(catalog.enterpriseId(actor),revision,price,expectedCost,Instant.now());}
            catch(EnterpriseException unverified){if(!"NATIVE_CNY_SOURCE_UNVERIFIED".equals(unverified.code()))throw unverified;}
        }
        if(currencySource==null)blockers.add("NATIVE_CNY_SOURCE_UNVERIFIED");
        else blockers.remove("NATIVE_CNY_SOURCE_UNVERIFIED");
        var retentionSource=costAdopted && configurationObserved!=null && configurationObserved.retainedPrices()?configurationObserved:null;
        if(retentionSource==null && managedObserved==null)blockers.add("NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED");
        else blockers.remove("NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED");
        // Stored declarations keep their original unresolved fields. Resolve only independently observed gaps in this current projection.
        var missingPrice=new LinkedHashSet<>(price.missingFields());
        if(currencySource!=null)missingPrice.remove("NATIVE_CNY_SOURCE_UNVERIFIED");
        if(retentionSource!=null || managedObserved!=null)missingPrice.remove("NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED");
        if(!missingPrice.isEmpty())blockers.add("NATIVE_PRICE_INCOMPLETE");
        if(!credentialAdopted)blockers.add("NATIVE_CREDENTIAL_ADOPTION_UNVERIFIED");
        NativeDirectIngressService.Source servingSource=null;
        if(retentionSource!=null && credentialAdopted && ingresses.size()==1) {
            try {servingSource=ingresses.getFirst().observe(retentionSource);}
            catch(EnterpriseException unverified){/* No valid route source: keep both explicit fleet gaps. */}
        }
        if(servingSource==null && managedObserved==null) {
            blockers.add("NATIVE_FLEET_COMPLETENESS_UNVERIFIED");
            blockers.add("NATIVE_MODEL_DEPLOYMENT_ADOPTION_UNVERIFIED");
        }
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
            Instant.now().toString(),projection,diagnosticSubject,blockers.isEmpty()?"READY":"BLOCKED",List.copyOf(blockers)),suiteSource,
            credentialAdopted?credential:null,costAdopted?expectedCost:null,currencySource,retentionSource,servingSource,managedObserved);
    }

    /** Local source recheck under the original command lock; no network reads. */
    public void requireCurrentSourcesCommit(EnterpriseActor actor,Inspection inspection) {
        if(suiteReadiness.size()!=1 || inspection==null || inspection.suiteSource()==null)
            throw new EnterpriseException("NATIVE_DIAGNOSTIC_SUITE_UNAVAILABLE",409,"Main 诊断套件就绪来源不可核对");
        suiteReadiness.getFirst().requireCurrentCommit(actor,inspection.suiteSource());
        var view=inspection.view();
        if(inspection.credentialSource()==null || !sameCredential(inspection.credentialSource(),
            catalog.credentialAdoptionPlan(actor,view.modelId(),view.modelRevision(),view.priceRevision())))
            throw new EnterpriseException("NATIVE_DIAGNOSTIC_SOURCE_CHANGED",409,"原诊断凭据来源已变化");
        if(inspection.costSource()==null || !inspection.costSource().equals(
            catalog.costAdoptionExpectation(actor,view.modelId(),view.modelRevision(),view.priceRevision())))
            throw new EnterpriseException("NATIVE_DIAGNOSTIC_SOURCE_CHANGED",409,"原诊断价格来源已变化");
        if("READY".equals(view.state()) && inspection.currencySource()==null)throw NativeCnyPriceSource.unavailable();
        if(inspection.currencySource()!=null) {
            if(cnyPrices.size()!=1 || !inspection.currencySource().equals(cnyPrices.getFirst().observe(catalog.enterpriseId(actor),
                catalog.getRevision(actor,view.modelId(),view.modelRevision()),catalog.getPrice(actor,view.modelId(),view.priceRevision()),
                inspection.costSource(),Instant.now())))throw NativeCnyPriceSource.unavailable();
        }
        if("READY".equals(view.state()) && inspection.retentionSource()==null && inspection.managedSource()==null)throw retentionUnavailable();
        if(inspection.retentionSource()!=null) {
            var source=inspection.retentionSource();Instant now=Instant.now();
            var deployment=catalog.findDeployment(actor,view.modelId(),view.modelRevision(),view.priceRevision());
            if(!source.retainedPrices() || source.channels().checkedAt()==null || source.channels().checkedAt().isAfter(now)
                || source.channels().checkedAt().isBefore(now.minusSeconds(10))
                || deployment==null || !view.effectiveCostDigest().equals(deployment.effectiveCostDigest())
                || source.adoptions().stream().anyMatch(adopted->!view.modelId().equals(adopted.modelId())
                    || !view.modelRevision().equals(adopted.modelRevision()) || !view.priceRevision().equals(adopted.priceRevision())
                    || !deployment.deploymentId().equals(adopted.deploymentId()) || !deployment.route().equals(adopted.route())
                    || !NativeV1Contracts.VERSION.equals(adopted.contractVersion())
                    || !view.effectiveCostDigest().equals(adopted.effectiveCostDigest())))throw retentionUnavailable();
        }
        if(inspection.managedSource()!=null) {
            var source=inspection.managedSource();
            var deployment=catalog.findDeployment(actor,view.modelId(),view.modelRevision(),view.priceRevision());
            if(managedConfigurations.size()!=1 || deployment==null || !deployment.deploymentId().equals(source.adoption().deploymentId())
                || !view.effectiveCostDigest().equals(source.adoption().effectiveCostDigest())
                || !inspection.credentialSource().stamp().equals(source.credentialProof())
                || !org.dromara.web.enterprise.gateway.NativeCostSchema.pricingDigest(inspection.costSource().pricing()).equals(source.pricingDigest())
                || source.checkedAt().isBefore(Instant.now().minusSeconds(10)))throw retentionUnavailable();
            managedConfigurations.getFirst().requireCurrent(source);
        } else if(inspection.servingSource()!=null) {
            if(ingresses.size()!=1)throw servingUnavailable();
            ingresses.getFirst().requireCurrentCommit(inspection.servingSource());
        }else if("READY".equals(view.state()))throw servingUnavailable();
    }
    private static EnterpriseException servingUnavailable(){return new EnterpriseException("NATIVE_DIRECT_INGRESS_UNAVAILABLE",409,"当前直连入口与完整服务范围无法核对");}

    private static EnterpriseException retentionUnavailable(){return new EnterpriseException("NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED",409,"原价格版本保持来源不可核对");}

    /** Presence readbacks can advance their journal version without changing original content authority. */
    private static boolean sameCredential(NativeCredentialIntentRepository.Plan first,NativeCredentialIntentRepository.Plan second) {
        if(first==null || second==null)return first==second;
        return first.content().equals(second.content()) && first.stamp().equals(second.stamp())
            && first.providerConfigVersion()==second.providerConfigVersion() && Objects.equals(first.sendClaim(),second.sendClaim())
            && first.sendState().equals(second.sendState()) && Objects.equals(first.writeAckAt(),second.writeAckAt());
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

package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.model.*;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

/** Actual qualification/preview/activation/default services, with the same explicitly synthetic creation/CNY prerequisites. */
final class NativeDiagnosticWorkbenchActivation {
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final AiJson json;
    private final NativeModelQualificationService qualification;
    private final NativeModelActivationRepository intents;
    private final AiControlService control;
    private final Map<String,Object> evidence=new LinkedHashMap<>();

    NativeDiagnosticWorkbenchActivation(EnterpriseStore store,EnterpriseSessions sessions,AiJson json,
        NativeModelQualificationCostSource cost,NativeModelQualificationConfigurationSource fleet,NativeModelQualificationFeeSource fees) {
        this.store=store;this.sessions=sessions;this.json=json;
        qualification=new NativeModelQualificationService(store,json,List.of(cost,fleet,fees));
        control=new AiControlService(store.jdbc());
        intents=new NativeModelActivationRepository(store,json,control,List.of(qualification));
        evidence.put("syntheticCnyReview",true);evidence.put("supplierCnyVerified",false);
        evidence.put("activeBindingPreseeded",false);evidence.put("qualificationAuthorityMocked",false);
    }

    AiOperationHandler handler(){return new NativeModelActivationHandler();}
    NativeModelQualificationService qualification(){return qualification;}

    void run(EnterpriseActor actor,String session,AiOperationService operations,NativeModelQualificationEvidence.Check check) throws Exception {
        assertEquals(0,store.jdbc().queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
        assertNull(store.jdbc().queryForObject("select active_revision from enterprise_ai_model where id=100",Long.class));
        var selected=qualification.blockedReasons(check.binding(),check.checkId());evidence.put("selectedReportBlockedReasons",selected);
        assertEquals(List.of(),selected,"The full qualification service must join the actual selected report and sources");
        var policy=new ModelGrantPolicy(store,json,List.of(qualification));
        var dependencies=new ModelControlImpactSource(store,json,policy);
        var digest=new CommandDigest(JsonMapper.builder().build(),"workbench-activation","workbench-activation:"+Base64.getEncoder().encodeToString(new byte[32]));
        var impacts=new AiImpactService(store,json,digest,List.of(new NativeModelActivationImpactSource(intents,json),dependencies));
        var grants=new ModelGrantService(store,json,policy,impacts,control,dependencies);
        var before=grants.getDefault(actor);assertNull(before.modelId());
        var unavailable=assertThrows(EnterpriseException.class,()->impacts.preview(actor,ModelGrantService.defaultPreview(before.version(),"100")));
        assertEquals("MODEL_NOT_ELIGIBLE",unavailable.code());evidence.put("beforeActivationDefaultRejected",unavailable.code());
        String version=store.jdbc().queryForObject("select version::text from enterprise_ai_model where id=100",String.class);
        var preview=impacts.preview(actor,NativeModelActivationImpactSource.request("100",version,"1","1",check.checkId()));
        evidence.put("activationPreview",preview);assertEquals(List.of(),preview.blockedReasons());
        var service=new HistoricalNativeModelActivationServiceFixture(store,sessions,json,impacts,operations,intents);
        var request=new NativeModelActivationService.Request(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
            UUID.randomUUID().toString(),"Explicit local Compose activation",version,"1","1",check.checkId(),preview.previewId());
        var accepted=service.activate(actor,session,"100",request);evidence.put("activationAccepted",accepted);
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(12);
        AiContracts.OperationView operation;
        do {
            operation=operations.get(actor,accepted.operationId());
            if(operation.state()==AiContracts.State.SUCCEEDED||operation.state()==AiContracts.State.RECOVERY_REQUIRED)break;
            Thread.sleep(25);
        }while(System.nanoTime()<until);
        evidence.put("activationOperation",operation);
        assertEquals(AiContracts.State.SUCCEEDED,operation.state(),"Actual scheduled worker must commit the activation");
        assertEquals(accepted,service.activate(actor,session,"100",request));evidence.put("activationReplaySameOperation",true);
        evidence.put("activationReceipt",store.jdbc().queryForMap("select operation_id::text,model_id,applied_model_version,policy_epoch from enterprise_ai_native_model_activation_receipt"));
        evidence.put("activeModel",store.jdbc().queryForMap("select enabled,version,active_revision,active_price_revision,disable_epoch from enterprise_ai_model where id=100"));
        assertEquals(List.of(),qualification.blockedReasons(check.binding()),"Current availability must follow the actual activation receipt");
        evidence.put("activeReceiptBlockedReasons",qualification.blockedReasons(check.binding()));
        var defaultPreview=impacts.preview(actor,ModelGrantService.defaultPreview(before.version(),"100"));
        var set=new AiGrantContracts.SaveDefault(UUID.randomUUID().toString(),"Explicit local Compose default",before.version(),"100",defaultPreview.previewId());
        var saved=grants.saveDefault(actor,set);assertEquals("100",saved.modelId());evidence.put("defaultSet",saved);
        var clearPreview=impacts.preview(actor,ModelGrantService.defaultPreview(saved.version(),null));
        var cleared=grants.saveDefault(actor,new AiGrantContracts.SaveDefault(UUID.randomUUID().toString(),"Clear local Compose default",saved.version(),null,clearPreview.previewId()));
        assertNull(cleared.modelId());evidence.put("defaultCleared",cleared);
        assertEquals(saved,grants.saveDefault(actor,set));assertNull(grants.getDefault(actor).modelId());
        evidence.put("oldDefaultCommandReplayPreservesCurrentClear",true);
        assertEquals(1,store.jdbc().queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
        assertEquals(1,store.jdbc().queryForObject("select count(*) from enterprise_ai_native_model_activation_intent",Integer.class));
        evidence.put("activationCount",1);evidence.put("checkedAt",Instant.now().toString());
    }

    Map<String,Object> evidence(){return evidence;}
}

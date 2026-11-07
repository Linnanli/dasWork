package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.credential.NativeCredentialIntentRepository;
import org.dromara.web.enterprise.execution.ExecutionProof;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.model.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/** Creation/catalog/CNY inputs are explicit fixtures; check preflight, command, outbox and source commits are real. */
final class NativeDiagnosticWorkbenchAdmission {
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final AiJson json;
    private final NativeDiagnosticWorkbenchRuntime runtime;
    private final NativeCnyPriceSource review;
    private final NativeModelCatalogService catalog;
    private NativeModelQualificationCostSource costs;
    private NativeModelQualificationConfigurationSource configurationSource;
    private final Map<String,Object> evidence=new LinkedHashMap<>();

    NativeDiagnosticWorkbenchAdmission(EnterpriseStore store,EnterpriseSessions sessions,AiJson json,
        NativeDiagnosticWorkbenchRuntime runtime,String session,Path root) throws Exception {
        this.store=store;this.sessions=sessions;this.json=json;this.runtime=runtime;
        var configuration=runtime.configuration();var plan=configuration.plan();var content=plan.content();
        var intents=new NativeCredentialIntentRepository(store,json);
        Instant captured=Instant.now().minusSeconds(2),issued=Instant.now();
        String sourceDigest=ExecutionProof.hash("EXPLICIT_LOCAL_SYNTHETIC_CNY_PRICE_SOURCE".getBytes(java.nio.charset.StandardCharsets.UTF_8));
        var source=new AiCatalogContracts.SourceView("1002","Explicit synthetic CNY rates","Local fixture, not supplier pricing",null,captured.toString(),sourceDigest);
        var cost=NativeDiagnosticWorkbenchConfiguration.cost();
        var revision=new AiCatalogContracts.ModelRevisionSnapshot("100","1","20","1",null,"explicit-workbench-fixture","fixture-v1",
            List.of("TEXT"),8192L,1024L,List.of("STREAMING","TOOLS","MULTI_TURN"),"c".repeat(64),List.of(),null);
        var price=new NativeModelCatalogContracts.PriceView(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
            "1001","100","1","1","CNY",cost.catalogId(),cost.catalogVersion(),cost.catalogDigest(),"DECLARED_UNVERIFIED",cost.effectiveDigest(),
            List.of(new NativeModelCatalogContracts.CostFieldView("input_cost_per_token","CNY_PER_TOKEN","0.000001","1002",null),
                new NativeModelCatalogContracts.CostFieldView("output_cost_per_token","CNY_PER_TOKEN","0.000002","1002",null)),
            List.of(source),captured.toString(),"PROVIDED_UNVERIFIED",List.of("NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED","NATIVE_CNY_SOURCE_UNVERIFIED"),null);
        store.tx(()->{
            // Only creation/catalog prerequisites use replication-role fixtures. No check/intent/source/result is preinserted.
            store.jdbc().execute("set local session_replication_role=replica");
            store.jdbc().update("""
                insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,
                    kind,target_type,target_id,desired_revision,state,phase,intent,execution_backend)
                values(?::uuid,?,1,'diagnostic.workbench',1,?::uuid,'CREDENTIAL_REPLACE','PROVIDER',20,1,'SUCCEEDED','APPLYING_NATIVE','{}','LITELLM_DB_API')
                """,content.operationId(),content.originCommandId(),session);
            intents.register(content,plan.stamp(),1);
            store.jdbc().update("""
                update enterprise_ai_native_provider_credential set send_state='SEND_CLAIMED',send_claim=?::uuid,
                    sender_command_id=?,sender_actor_id=1,sender_session_ref=?::uuid,
                    claimed_at=?::timestamptz,write_ack_at=?::timestamptz,observed_presence='PRESENT',observed_at=?::timestamptz
                where operation_id=?::uuid
                """,plan.sendClaim(),content.originCommandId(),session,plan.claimedAt().toString(),plan.writeAckAt().toString(),plan.observedAt().toString(),content.operationId());
            store.jdbc().update("insert into enterprise_ai_native_model_mapping(model_id,model_revision,provider_id,credential_version,credential_operation_id,origin_command_id,actor_id) values(100,1,20,1,?::uuid,?,1)",content.operationId(),content.originCommandId());
            store.jdbc().update("update enterprise_ai_model_revision set snapshot=?::jsonb where model_id=100 and revision=1",json.write(revision));
            store.jdbc().update("update enterprise_ai_price_revision set snapshot=?::jsonb where model_id=100 and revision=1",json.write(price));
            return null;
        });
        catalog=new NativeModelCatalogService(store,sessions,json,new AiCatalogPolicy("provider.invalid","CNY"),null,null,intents);
        String enterprise=store.jdbc().queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class);
        var document=new NativeCnyPriceSource.Document(1,NativeCnyPriceSource.KIND,enterprise,"explicit-synthetic-workbench",
            issued.toString(),issued.plusSeconds(Boolean.getBoolean("daswork.native.desktop-diagnostic-rotation-chain")?1800:600).toString(),List.of(new NativeCnyPriceSource.Entry("100","1","1","c".repeat(64),
                cost.effectiveDigest(),NativeCostSchema.pricingDigest(cost.pricing()),List.of(sourceDigest),"CNY",NativeCnyPriceSource.COVERAGE)));
        Path file=root.resolve("explicit-synthetic-cny-review.json");Files.writeString(file,json.write(document));
        review=NativeCnyPriceSource.load(file.toString(),ExecutionProof.hash(Files.readAllBytes(file)),json);
        costs=new NativeModelQualificationCostSource(store,json,List.of(review),List.of(runtime.managedConfiguration()));
        configurationSource=new NativeModelQualificationConfigurationSource(store,json,List.of(runtime.managedConfiguration()));
        evidence.put("cnyReviewFixture",document);evidence.put("cnyReviewSha256",ExecutionProof.hash(Files.readAllBytes(file)));
        evidence.put("supplierCnyVerified",false);evidence.put("checkPreseeded",false);
        assertEquals(0,store.jdbc().queryForObject("select count(*) from enterprise_ai_native_model_check_intent",Integer.class));
    }

    AiContracts.Accepted start(EnterpriseActor actor,String session,String command,NativeDiagnosticSubjectResolver subject,
        AiOperationService operations,AiOperationWorker worker,NativeDiagnosticReadinessService readiness) throws Exception {
        // Configuration is read through the pinned channel at check acceptance; no collector is required.
        evidence.put("beforeCommandRuntime",runtime.evidence());
        var preflight=new NativeModelDiagnosticPreflightService(catalog,List.of(subject),List.of(worker),
            List.of(readiness),List.of(review),List.of(runtime.managedConfiguration()));
        evidence.put("preflight",preflight.inspect(actor,"100","1"));
        var service=new NativeModelCheckCommandService(store,sessions,json,catalog,preflight,List.of(subject),operations,
            new NativeModelCheckIntentRepository(store,sessions,json,List.of(subject)),costs,configurationSource);
        var request=new NativeModelCheckCommandService.Request(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
            command,"Explicit local Compose admission diagnostic","1","1","1",Instant.now().plusSeconds(240).toString(),"0.10");
        var rejected=new ArrayList<Object>();evidence.put("unacceptedReadinessRejections",rejected);
        AiContracts.Accepted accepted=null;
        for(int attempt=1;attempt<=3;attempt++) {
            try {accepted=service.start(actor,session,"100",request);break;}
            catch(EnterpriseException failure) {
                boolean suiteUnavailable="NATIVE_DIAGNOSTIC_SUITE_UNAVAILABLE".equals(failure.code())
                    || "NATIVE_DIAGNOSTIC_PREFLIGHT_BLOCKED".equals(failure.code())
                        && List.of("NATIVE_DIAGNOSTIC_SUITE_UNAVAILABLE").equals(failure.details().get("blockedReasons"));
                if(!suiteUnavailable)throw failure;
                // A new signed heartbeat may supersede the inspected source. Only an explicit, fully rolled-back rejection is retriable.
                assertEquals(0,store.jdbc().queryForObject("select count(*) from enterprise_command where command_id=?",Integer.class,command));
                assertEquals(0,store.jdbc().queryForObject("select count(*) from enterprise_ai_operation where origin_command_id=?",Integer.class,command));
                assertEquals(0,store.jdbc().queryForObject("select count(*) from enterprise_ai_native_model_check_intent",Integer.class));
                rejected.add(Map.of("attempt",attempt,"code",failure.code(),"causes",failureMetadata(failure),"noCommandOrOperationOrKeyCreated",true));
                if(attempt==3)throw failure;
            }
        }
        assertNotNull(accepted);evidence.put("accepted",accepted);
        assertEquals(accepted,service.start(actor,session,"100",request),"Original command replay must retain the exact operation");
        evidence.put("replaySameOperation",true);
        String operation=accepted.operationId();
        evidence.put("costSource",store.jdbc().queryForMap("select operation_id::text,check_id::text,config_digest,effective_cost_digest,cost_expectation,currency_source,retention_source from enterprise_ai_native_model_check_cost_source where operation_id=?::uuid",operation));
        evidence.put("fleetSource",store.jdbc().queryForMap("select operation_id::text,check_id::text,capture_id::text,serving_source from enterprise_ai_native_model_check_fleet_source where operation_id=?::uuid",operation));
        assertEquals(1,store.jdbc().queryForObject("select count(*) from enterprise_ai_native_model_check_intent",Integer.class));
        assertEquals(1,store.jdbc().queryForObject("select count(*) from enterprise_command where command_type='AI_NATIVE_MODEL_CHECK'",Integer.class));
        evidence.put("checkIntentCount",1);evidence.put("originalCommandCount",1);
        return accepted;
    }
    NativeDiagnosticWorkbenchActivation activation(NativeModelQualificationFeeSource fees) {
        return new NativeDiagnosticWorkbenchActivation(store,sessions,json,costs,configurationSource,fees);
    }

    void evaluate(NativeModelQualificationEvidence.Check check) {
        var cost=costs.evaluate(check);var serving=configurationSource.evaluate(check);
        evidence.put("originalCostQualification",cost);evidence.put("originalFleetQualification",serving);
        assertTrue(cost.verified(),"Original COST binding must match the original report and fixture CNY authority");
        assertTrue(serving.verified(),"Original SERVING_FLEET binding must remain current and match the report");
    }
    Map<String,Object> evidence(){return evidence;}
    void recordFailure(Throwable failure) {
        evidence.put("failureCauses",failureMetadata(failure));
    }
    static List<Map<String,Object>> failureMetadata(Throwable failure) {
        var causes=new ArrayList<Map<String,Object>>();
        for(Throwable current=failure;current!=null&&causes.size()<8;current=current.getCause()) {
            var cause=new LinkedHashMap<String,Object>();cause.put("type",current.getClass().getName());
            if(current instanceof EnterpriseException known){
                cause.put("code",known.code());
                if("NATIVE_DIAGNOSTIC_PREFLIGHT_BLOCKED".equals(known.code())
                    && known.details().get("blockedReasons") instanceof List<?> reasons)
                    cause.put("blockedReasons",reasons.stream().filter(String.class::isInstance).map(String.class::cast)
                        .filter(code->code.matches("[A-Z][A-Z0-9_]{0,95}")).limit(32).toList());
            }
            if(current instanceof java.sql.SQLException sql&&sql.getSQLState()!=null)cause.put("sqlState",sql.getSQLState());
            if(current instanceof org.postgresql.util.PSQLException postgres&&postgres.getServerErrorMessage()!=null){
                String code=postgres.getServerErrorMessage().getMessage();
                if(code!=null&&code.matches("[A-Z][A-Z0-9_]{0,95}"))cause.put("databaseCode",code);
            }
            cause.put("frames",Arrays.stream(current.getStackTrace()).filter(frame->frame.getClassName().startsWith("org.dromara.")).limit(6).map(StackTraceElement::toString).toList());
            causes.add(cause);
        }
        return List.copyOf(causes);
    }
}

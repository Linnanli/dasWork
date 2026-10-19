package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.sql.Timestamp;
import static org.dromara.web.enterprise.execution.ExecutionAdmissionPolicy.*;
import java.util.UUID;
import static org.dromara.web.enterprise.execution.DesktopGenerationProof.*;

/** Original signed preparation under the signed control owner's transaction. No network or native turn is started here. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopGenerationPreparationService {
    private final EnterpriseStore store;private final TaskExecutionLimitService limits;
    private final GatewayBindingLeaseService leases;private final GatewayCredentialIntentService credentials;
    public DesktopGenerationPreparationService(EnterpriseStore store,TaskExecutionLimitService limits,AiJson json){this(store,limits,json,(NativeKeyBindingResolver)null,null);}
    public DesktopGenerationPreparationService(EnterpriseStore store,TaskExecutionLimitService limits,AiJson json,ObjectProvider<NativeKeyBindingResolver> bindings){this(store,limits,json,bindings.getIfUnique(),null);}
    @Autowired
    public DesktopGenerationPreparationService(EnterpriseStore store,TaskExecutionLimitService limits,AiJson json,ObjectProvider<NativeKeyBindingResolver> bindings,ObjectProvider<GatewayCredentialOwnership> ownership){this(store,limits,json,bindings.getIfUnique(),ownership.getIfUnique());}
    private DesktopGenerationPreparationService(EnterpriseStore store,TaskExecutionLimitService limits,AiJson json,NativeKeyBindingResolver resolver,GatewayCredentialOwnership ownership) {
        this.store=store;this.limits=limits;this.leases=new GatewayBindingLeaseService(store,json);
        this.credentials=new GatewayCredentialIntentService(store,leases,resolver,ownership);
    }
    /** Retains the independent profile for internal callers that already checked that evidence. */
    void prepareCommit(Intent input,ExecutionRuntimeQualification.Evidence evidence) {prepareCommit(input,Admission.independent(evidence));}
    /** Only the signed owner supplies the server-selected admission scope and current catalog selection. */
    void prepareCommit(Intent input,Admission admission) {
        if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Preparation requires the control owner's transaction");
        var plan=limits.requirePreparationCommit(input.taskId(),input.resumeFromGeneration(),input.nativeThreadId());var current=plan.snapshot();var choice=input.selection();
        if(choice==null||admission==null)throw AiJson.invalid();
        var scope=admission.scope();var evidence=admission.evidence();
        long expected=AiJson.version(input.expectedVersion(),false);
        if(store.jdbc().update("update enterprise_ai_task set state='READY',version=version+1 where id=?::uuid and version=? and state=?",input.taskId(),expected,input.resumeFromGeneration()==null?"READY":"CLOSED")!=1)
            throw new EnterpriseException("TASK_VERSION_CONFLICT",409,"任务版本已变化");
        String binding=uuid(),lease=uuid(),credential=uuid(),delivery=uuid();
        store.jdbc().update("""
            insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,thread_id,model_id,model_revision,policy_epoch,state)
            values(?::uuid,?,?::uuid,?::uuid,?,?,?,?,'PREPARED')
            """,input.taskId(),plan.generation(),scope.sessionRef(),input.executionInstanceId(),input.nativeThreadId(),AiJson.version(choice.modelId(),false),
            AiJson.version(choice.revision(),false),AiJson.version(choice.policyEpoch(),false));
        store.jdbc().update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) values(?::uuid,?::uuid,?,?,?,'BUSINESS','PENDING')",
            binding,input.taskId(),plan.generation(),AiJson.version(choice.modelId(),false),AiJson.version(choice.revision(),false));
        store.jdbc().update("""
            insert into enterprise_ai_generation_preparation(operation_id,task_id,generation,task_version,binding_id,lease_id,credential_id,delivery_id,
                price_revision,policy_epoch,catalog_version,capability_digest,limit_policy_ref,runtime_reference,runtime_version,runtime_enterprise_id,
                runtime_actor_id,runtime_auth_version,runtime_session_ref,runtime_execution_instance_id,runtime_key_fingerprint,runtime_qualified_at,runtime_expires_at,admission_profile,business_checked_at,predecessor_closure_operation_id)
            values(?::uuid,?::uuid,?,?,?::uuid,?::uuid,?::uuid,?::uuid,?,?,?,?,?,?,?,?::uuid,?,?,?::uuid,?::uuid,?,?,?,?,?,?::uuid)
            """,input.operationId(),input.taskId(),plan.generation(),Math.addExact(expected,1),binding,lease,credential,delivery,AiJson.version(choice.priceRevision(),false),
            AiJson.version(choice.policyEpoch(),false),AiJson.version(choice.catalogVersion(),false),choice.capabilityDigest(),current.limits().policyRef(),
            evidence==null?null:evidence.reference(),evidence==null?null:AiJson.version(evidence.version(),false),scope.enterpriseId(),scope.actorId(),scope.authVersion(),scope.sessionRef(),
            scope.executionInstanceId(),scope.keyFingerprint(),evidence==null?null:Timestamp.from(evidence.qualifiedAt()),Timestamp.from(admission.expiresAt()),
            admission.profile().name(),evidence==null?Timestamp.from(admission.checkedAt()):null,plan.predecessorClosureOperationId());
        leases.issue(binding,lease);
        credentials.prepare(credential,delivery,binding,lease,LiteLlmAdminAdapter.Protocol.RESPONSES);
        store.jdbc().update("insert into enterprise_ai_generation_control_receipt(operation_id,task_id,task_version,state,http_status,generation) values(?::uuid,?::uuid,?,'PREPARED',200,?)",
            input.operationId(),input.taskId(),Math.addExact(expected,1),plan.generation());
    }
    private static String uuid(){return UUID.randomUUID().toString();}
}

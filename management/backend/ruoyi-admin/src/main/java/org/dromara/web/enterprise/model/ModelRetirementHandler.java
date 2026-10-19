package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Fenced retirement of an already drained mapping. This handler never deletes resources or resolves UNKNOWN costs. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class ModelRetirementHandler implements AiOperationHandler {
    private final EnterpriseStore store;private final ModelRetirementDependencies dependencies;private final AiControlService control;
    public ModelRetirementHandler(EnterpriseStore store,ModelRetirementDependencies dependencies,AiControlService control){this.store=store;this.dependencies=dependencies;this.control=control;}
    public Set<Kind> kinds(){return Set.of(Kind.REVISION_RETIRE);}
    public Set<String> allowedActions(AiOperationService.Snapshot operation){return Set.of("RECONCILE","RETRY","CANCEL");}
    @Override public boolean requiresOrigin(AiOperationService.Work work){return !work.operation().cancelRequested() && work.action()!=WorkAction.CANCEL;}
    public Transition perform(AiOperationService.Work work,LeaseControl lease) {
        lease.requireCurrent();var operation=work.operation();
        if(operation.cancelRequested() || work.action()==WorkAction.CANCEL)
            return new Transition(State.CANCELLED,operation.phase(),CleanupState.NOT_REQUIRED,null,null,false);
        String blocked=store.tx(()->{
            store.lockInstance();var census=census(operation);
            if(!operation.intent().baseVersion().equals(census.model().get("version").toString()))return "VERSION_CONFLICT";
            if(census.revision().get("retired_at")!=null)return "REVISION_ALREADY_RETIRED";
            return census.dependencies().isEmpty()?null:"REVISION_REFERENCED";
        });
        lease.requireCurrent();
        if(blocked!=null)return new Transition(State.RECOVERY_REQUIRED,operation.phase(),CleanupState.NOT_REQUIRED,null,blocked,false);
        Phase phase=switch(operation.phase()) {
            case VALIDATING->Phase.DRAINING;case DRAINING->Phase.CLEANUP;case CLEANUP,COMMITTING->Phase.COMMITTING;
            default->throw new IllegalStateException("Unsupported retirement phase");
        };
        boolean commit=operation.phase()==Phase.COMMITTING;
        return new Transition(commit?State.SUCCEEDED:State.RUNNING,phase,CleanupState.NOT_REQUIRED,
            commit?new OperationResult(String.valueOf(AiJson.version(operation.intent().baseVersion(),false)+1),null,Instant.now().toString()):null,null,commit);
    }
    public void commit(AiOperationService.Work work,Transition next) {
        if(!next.appliesBusiness())return;var operation=work.operation();var census=census(operation);
        ModelControlImpactSource.expected(census.model().get("version").toString(),operation.intent().baseVersion(),false);
        dependencies.requireReady(census);
        long model=AiJson.version(operation.targetId(),false),revision=AiJson.version(operation.intent().modelRevision(),false);
        // Clearing the disabled model's last active pointer precedes the irreversible retirement guard in this same transaction.
        int changed=store.jdbc().update("""
            update enterprise_ai_model set active_revision=case when active_revision=? then null else active_revision end,
                active_price_revision=case when active_revision=? then null else active_price_revision end,
                active_release_id=case when active_revision=? then null else active_release_id end,version=version+1,updated_at=now()
            where id=? and version=? and not (enabled and active_revision=?)
            """,revision,revision,revision,model,AiJson.version(operation.intent().baseVersion(),false),revision);
        if(changed!=1)throw new EnterpriseException("VERSION_CONFLICT",409,"模型版本或活动映射已改变");
        store.jdbc().update("update enterprise_ai_model_revision set retired_at=? where model_id=? and revision=? and retired_at is null",
            Timestamp.from(Instant.parse(next.result().appliedAt())),model,revision);
        control.catalogChanged();
        String login=store.jdbc().queryForObject("select user_name from sys_user where user_id=?",String.class,work.authorization().actorId());
        store.audit(new EnterpriseActor(work.authorization().actorId(),login,EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,
            work.authorization().actorAuthVersion(),EnterpriseActor.WEB),"AI_REVISION_RETIRED","AI_MODEL",operation.targetId(),
            Map.of("revision",operation.intent().modelRevision(),"version",operation.intent().baseVersion()),
            Map.of("revision",operation.intent().modelRevision(),"operationId",operation.id(),"version",next.result().appliedVersion()),"依赖核实排空后退役");
    }
    private ModelRetirementDependencies.Census census(AiOperationService.Snapshot operation) {
        return dependencies.census(AiJson.version(operation.targetId(),false),AiJson.version(operation.intent().modelRevision(),false),operation.id());
    }
}

package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.model.AiControlService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;
import static org.dromara.web.enterprise.credential.CredentialMetadataRepository.VersionState;

/** Fixed-version confirmation and fenced local commits; every physical destruction follows a committed PG reservation. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ProviderCredentialHandler implements AiOperationHandler {
    private final EnterpriseStore store;
    private final CredentialMetadataRepository metadata;
    private final SecretVersionStore secrets;
    private final AiControlService control;
    public ProviderCredentialHandler(EnterpriseStore store,CredentialMetadataRepository metadata,SecretVersionStore secrets,AiControlService control) {
        this.store=store;this.metadata=metadata;this.secrets=secrets;this.control=control;
    }
    public Set<Kind> kinds(){return Set.of(Kind.CREDENTIAL_REPLACE,Kind.CREDENTIAL_DELETE);}
    public Set<String> allowedActions(AiOperationService.Snapshot operation) {
        var actions=new HashSet<String>(Set.of("RECONCILE","RETRY"));
        if(operation.state()==State.SUCCEEDED && operation.cleanupState()!=CleanupState.NOT_REQUIRED)actions.add("CLEANUP");
        if(!all(operation) || !reserved(target(operation)))actions.add("CANCEL");
        return Set.copyOf(actions);
    }
    @Override public boolean requiresOrigin(AiOperationService.Work work) {
        if(work.operation().cancelRequested() || work.action()==WorkAction.CANCEL || work.action()==WorkAction.CLEANUP)return false;
        if(all(work.operation()) && reserved(target(work.operation())))return false;
        return AiOperationHandler.super.requiresOrigin(work);
    }
    public Transition perform(AiOperationService.Work work,LeaseControl lease) {
        var operation=work.operation();lease.requireCurrent();
        if(operation.state()==State.SUCCEEDED) {
            var source=source(operation);
            if(!reserved(source))return outcome(State.SUCCEEDED,Phase.CLEANUP,CleanupState.PENDING,false,null);
            destroy(source,operation.id(),lease);
            return outcome(State.SUCCEEDED,Phase.CLEANUP,CleanupState.CONFIRMED,false,null);
        }
        if(operation.cancelRequested() || work.action()==WorkAction.CANCEL) {
            if(all(operation))return outcome(State.CANCELLED,Phase.CLEANUP,CleanupState.NOT_REQUIRED,false,null);
            var target=target(operation);
            if(!reserved(target))return outcome(State.RUNNING,Phase.CLEANUP,CleanupState.PENDING,false,null);
            destroy(target,operation.id(),lease);
            return outcome(State.CANCELLED,Phase.CLEANUP,CleanupState.CONFIRMED,false,null);
        }
        var target=target(operation);
        if(all(operation)) {
            if(!reserved(target)) {
                if(!secrets.confirm(target.secretRef(),target.providerId(),target.credentialVersion()))
                    return outcome(State.RECOVERY_REQUIRED,operation.phase(),CleanupState.NOT_REQUIRED,false,"CREDENTIAL_VERSION_UNAVAILABLE");
                lease.requireCurrent();return outcome(State.RUNNING,Phase.COMMITTING,CleanupState.NOT_REQUIRED,false,null);
            }
            destroy(target,operation.id(),lease);
            return new Transition(State.SUCCEEDED,Phase.CLEANUP,CleanupState.CONFIRMED,
                new OperationResult(operation.intent().credentialVersion(),null,Instant.now().toString()),null,false);
        }
        if(!secrets.confirm(target.secretRef(),target.providerId(),target.credentialVersion()))
            return outcome(State.RECOVERY_REQUIRED,operation.phase(),CleanupState.NOT_REQUIRED,false,"CREDENTIAL_VERSION_UNAVAILABLE");
        lease.requireCurrent();
        return new Transition(State.SUCCEEDED,Phase.COMMITTING,operation.kind()==Kind.CREDENTIAL_DELETE?CleanupState.PENDING:CleanupState.NOT_REQUIRED,
            new OperationResult(operation.intent().credentialVersion(),null,Instant.now().toString()),null,true);
    }
    public void commit(AiOperationService.Work work,Transition transition) {
        var operation=work.operation();var target=target(operation);
        if(operation.state()==State.SUCCEEDED) {
            var source=source(operation);
            if(transition.cleanupState()==CleanupState.CONFIRMED)metadata.destroyed(permit(source,operation.id()));
            else metadata.reserveDestruction(source.secretRef(),operation.id());
            return;
        }
        if(operation.cancelRequested() || work.action()==WorkAction.CANCEL) {
            if(!all(operation)) {
                if(transition.state()==State.CANCELLED)metadata.destroyed(permit(target,operation.id()));
                else metadata.reserveDestruction(target.secretRef(),operation.id());
            }
            return;
        }
        if(all(operation)) {
            if(transition.state()==State.RUNNING)metadata.reserveDestruction(target.secretRef(),operation.id());
            else if(transition.state()==State.SUCCEEDED) {
                metadata.destroyed(permit(target,operation.id()));
                // Destruction already happened; converge even if the original session or an unrelated Provider label changed.
                changed(target.providerId(),target.credentialVersion(),null,false);
            }
            return;
        }
        if(!transition.appliesBusiness())return;
        var provider=store.jdbc().queryForMap("select * from enterprise_ai_provider where id=? for update",target.providerId());
        if(!operation.intent().baseVersion().equals(provider.get("version").toString()) || "ARCHIVED".equals(provider.get("state")))
            throw new EnterpriseException("VERSION_CONFLICT",409,"Provider 版本已改变，请核对原操作");
        Long current=provider.get("current_credential_version")==null?null:EnterpriseStore.number(provider.get("current_credential_version"));
        Long previous=operation.previousRevision()==null?null:AiJson.version(operation.previousRevision(),false);
        if(operation.kind()==Kind.CREDENTIAL_REPLACE && !Objects.equals(current,previous))
            throw new EnterpriseException("VERSION_CONFLICT",409,"当前凭据版本已改变");
        if(operation.kind()==Kind.CREDENTIAL_DELETE)metadata.reserveDestruction(source(operation).secretRef(),operation.id());
        metadata.available(target.secretRef(),operation.id());
        changed(target.providerId(),previous,target.credentialVersion(),operation.kind()==Kind.CREDENTIAL_REPLACE);
    }
    private void changed(long provider,Long previous,Long next,boolean replace) {
        long version=store.jdbc().queryForObject("""
            update enterprise_ai_provider set current_credential_version=case when ? or current_credential_version is not distinct from ? then ? else current_credential_version end,
              version=version+1,updated_at=now() where id=? returning version
            """,Long.class,replace,previous,next,provider);
        control.change("CATALOG_CHANGED","PROVIDER",provider,version,true,true);
    }
    private void destroy(CredentialMetadataRepository.Version version,String operationId,LeaseControl lease) {
        lease.requireCurrent();var result=secrets.destroy(permit(version,operationId));lease.requireCurrent();
        if(result.state()!=SecretVersionStore.State.DESTROYED || !operationId.equals(result.destructionId()))
            throw new EnterpriseException("CREDENTIAL_DESTRUCTION_UNKNOWN",503,"凭据销毁结果尚待核对");
    }
    private static SecretVersionStore.DestroyPermit permit(CredentialMetadataRepository.Version version,String id) {
        if(!reserved(version) || !id.equals(version.destructionId()))throw new EnterpriseException("CREDENTIAL_DESTRUCTION_IN_PROGRESS",409,"该版本已有其他销毁操作");
        return new SecretVersionStore.DestroyPermit(version.secretRef(),version.providerId(),version.credentialVersion(),id);
    }
    private CredentialMetadataRepository.Version target(AiOperationService.Snapshot operation) {
        var version=metadata.version(AiJson.version(operation.targetId(),false),AiJson.version(operation.intent().credentialVersion(),false));
        if(!version.secretRef().equals(operation.intent().secretRef()))throw new EnterpriseException("CREDENTIAL_METADATA_UNAVAILABLE",503,"凭据固定引用无法核对");return version;
    }
    private CredentialMetadataRepository.Version source(AiOperationService.Snapshot operation) {
        return metadata.version(AiJson.version(operation.targetId(),false),AiJson.version(operation.previousRevision(),false));
    }
    private static boolean reserved(CredentialMetadataRepository.Version version){return version.state()==VersionState.DESTROYING || version.state()==VersionState.DESTROYED;}
    private static boolean all(AiOperationService.Snapshot operation){return operation.kind()==Kind.CREDENTIAL_DELETE && operation.intent().secretRef().equals(operation.intent().cleanupOf());}
    private static Transition outcome(State state,Phase phase,CleanupState cleanup,boolean applies,String error) {
        return new Transition(state,phase,cleanup,null,error,applies);
    }
}

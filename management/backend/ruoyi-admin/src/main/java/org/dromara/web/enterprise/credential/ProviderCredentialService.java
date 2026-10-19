package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.model.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import static org.dromara.web.enterprise.credential.SecretVersionStore.*;
import static org.dromara.web.enterprise.credential.ProviderCredentialContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;
import static org.dromara.web.enterprise.model.AiCatalogContracts.ProviderState;

/** P05/P08/P09 orchestration. Secret I/O runs between short authorized PG transactions. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ProviderCredentialService {
    private final EnterpriseStore store;
    private final AiJson json;
    private final AiCatalogPolicy policy;
    private final ProviderConfigurationService providers;
    private final CredentialMetadataRepository metadata;
    private final SecretVersionStore secrets;
    private final AiImpactService impacts;
    private final AiOperationService operations;
    public ProviderCredentialService(EnterpriseStore store,AiJson json,AiCatalogPolicy policy,ProviderConfigurationService providers,
        CredentialMetadataRepository metadata,SecretVersionStore secrets,AiImpactService impacts,AiOperationService operations) {
        this.store=store;this.json=json;this.policy=policy;this.providers=providers;this.metadata=metadata;
        this.secrets=secrets;this.impacts=impacts;this.operations=operations;
    }
    public Page<CredentialMetadataRepository.VersionView> list(EnterpriseActor actor,String id,int page,int pageSize) {
        long provider=AiJson.version(id,false);AiJson.page(page,pageSize);
        return store.tx(()-> {store.lockInstance();authorize(actor);providers.view(provider);return metadata.list(provider,page,pageSize);});
    }
    public ReplaceOutcome replace(EnterpriseActor actor,String origin,String id,Replace input) {
        if(input==null)throw AiJson.invalid();
        String command=validate(input.commandId(),input.reason(),input.expectedVersion(),input.previewId());
        long provider=AiJson.version(id,false);Long base=optional(input.baseCredentialVersion());
        List<Field> fields=replaceFields(input.fields());
        boolean changed=fields.stream().anyMatch(field->field.action()==Action.REPLACE);
        Draft draft=draft(actor,command,provider,input.expectedVersion(),base,false,changed);
        requireFields(draft.provider().protocolProfileId(),fields.stream().map(Field::field).toList());
        if(!changed) {
            if(draft.claim()!=null)throw CommandDigest.conflict();
            var outer=outer(command,input.reason(),input.expectedVersion(),input.previewId(),base,fields,null,null,null);
            Map<String,Object> result=store.command(actor,command,"AI_CREDENTIAL_REPLACE",id,json.map(outer),()-> {
                ProviderConfigurationService.version(providers.view(provider).version(),input.expectedVersion());
                requireCurrentBase(provider,base);return json.map(new Unchanged(false,providers.view(provider)));
            });
            return new ReplaceOutcome(null,json.read(json.write(result),Unchanged.class));
        }
        var request=new Request(1,actor.userId(),command,provider,draft.base(),store.nextId(),Mutation.REPLACE,fields);
        var preview=preview(ImpactAction.CREDENTIAL_REPLACE,id,input.expectedVersion(),base,fields,null,null);
        return new ReplaceOutcome(stageAndAccept(actor,origin,id,input.reason(),input.expectedVersion(),input.previewId(),request,draft,preview,Kind.CREDENTIAL_REPLACE),null);
    }
    public Accepted delete(EnterpriseActor actor,String origin,String id,Delete input) {
        if(input==null)throw AiJson.invalid();
        String command=validate(input.commandId(),input.reason(),input.expectedVersion(),input.previewId());
        long provider=AiJson.version(id,false),version=AiJson.version(input.credentialVersion(),false);
        boolean all="ALL".equals(input.scope());
        if(all?(input.fieldNames()!=null):(input.scope()!=null || input.fieldNames()==null || input.fieldNames().isEmpty()))throw AiJson.invalid();
        Draft draft=draft(actor,command,provider,input.expectedVersion(),version,true,true);
        var names=all?null:fieldNames(input.fieldNames());
        if(names!=null) {
            requireFields(draft.provider().protocolProfileId(),names);
            List<Field> fields=names.stream().map(name->new Field(name,Action.DELETE,null)).toList();
            var request=new Request(1,actor.userId(),command,provider,draft.base(),store.nextId(),Mutation.DELETE_FIELDS,fields);
            return stageAndAccept(actor,origin,id,input.reason(),input.expectedVersion(),input.previewId(),request,draft,
                preview(ImpactAction.CREDENTIAL_DELETE,id,input.expectedVersion(),version,null,names,null),Kind.CREDENTIAL_DELETE);
        }
        // ALL contains no secret input and never creates a replacement snapshot or inner fingerprint.
        if(draft.claim()!=null)throw CommandDigest.conflict();
        var outer=outer(command,input.reason(),input.expectedVersion(),input.previewId(),version,null,null,"ALL",null);
        Map<String,Object> result=store.command(actor,command,"AI_CREDENTIAL_DELETE",id,json.map(outer),()-> {
            ProviderConfigurationService.version(providers.view(provider).version(),input.expectedVersion());
            requireNoPending(provider);available(provider,version);requireUnused(provider,version,command);
            impacts.confirm(actor,input.previewId(),preview(ImpactAction.CREDENTIAL_DELETE,id,input.expectedVersion(),version,null,null,"ALL"));
            var intent=new AiOperationService.Intent(id,null,null,null,String.valueOf(version),draft.provider().providerConfigVersion(),
                draft.base().secretRef(),List.of(),null,input.expectedVersion(),draft.base().secretRef());
            return json.map(operations.accept(actor,origin,command,Kind.CREDENTIAL_DELETE,TargetType.PROVIDER,id,Phase.VERIFYING_SECRET,
                intent,String.valueOf(version),input.reason()));
        });
        return json.read(json.write(result),Accepted.class);
    }

    private Accepted stageAndAccept(EnterpriseActor actor,String origin,String id,String reason,String expected,String previewId,
        Request request,Draft draft,PreviewRequest preview,Kind kind) {
        String type="AI_"+kind.name();Metadata candidate;
        if(draft.claim()!=null) {
            candidate=draft.claim().metadata();secrets.verifyClaim(request,candidate);
        } else candidate=secrets.prepare(request);
        // Fix both verification stamps and version before material staging; a crash leaves a recoverable only-claim state.
        Prepared handoff=store.tx(()-> {
            store.lockInstance();authorize(actor);
            var current=metadata.stagingClaim(request.commandId()).orElse(null);
            Metadata prepared=current==null?candidate:current.metadata();
            // Pure historical HMAC, no volume I/O. Concurrent losers must adopt the immutable winner before outer verification.
            secrets.verifyClaim(request,prepared);
            var outer=outer(request.commandId(),reason,expected,previewId,prepared.baseCredentialVersion(),request.fields(),
                request.mutation()==Mutation.DELETE_FIELDS?request.fields().stream().map(Field::field).toList():null,null,prepared);
            var prior=store.preflightCommand(actor,request.commandId(),type,id,json.map(outer));
            if(prior.isPresent())return new Prepared(prepared,outer,prior.get());
            if(current!=null)current.requireUnbound();
            if(prepared.state()!=SecretVersionStore.State.STAGED)throw new EnterpriseException("CREDENTIAL_STAGING_DESTROYING",409,"原凭据暂存已清理，请核对历史命令");
            ProviderConfigurationService.version(providers.view(request.providerId()).version(),expected);
            requireNoPending(request.providerId());
            if(kind==Kind.CREDENTIAL_REPLACE)requireCurrentBase(request.providerId(),prepared.baseCredentialVersion());
            else {available(request.providerId(),Objects.requireNonNull(prepared.baseCredentialVersion()));requireUnused(request.providerId(),prepared.baseCredentialVersion(),request.commandId());}
            impacts.confirm(actor,previewId,preview);
            metadata.register(prepared);store.reserveCommand(actor,request.commandId(),type,id,json.map(outer));return new Prepared(prepared,outer,null);
        });
        if(handoff.receipt()!=null)return json.read(json.write(handoff.receipt()),Accepted.class);
        Metadata prepared=handoff.metadata();Outer outer=handoff.outer();
        Metadata staged=secrets.stageClaimed(request,new UnboundClaim(prepared));
        if(!prepared.equals(staged) && (!prepared.secretRef().equals(staged.secretRef()) || !prepared.fingerprint().equals(staged.fingerprint())
            || prepared.credentialVersion()!=staged.credentialVersion() || !prepared.fieldNames().equals(staged.fieldNames())))throw CommandDigest.unavailable();
        Map<String,Object> result=store.command(actor,request.commandId(),type,id,json.map(outer),()-> {
            ProviderConfigurationService.version(providers.view(request.providerId()).version(),expected);
            requireNoPending(request.providerId());
            if(kind==Kind.CREDENTIAL_REPLACE)requireCurrentBase(request.providerId(),prepared.baseCredentialVersion());
            else {available(request.providerId(),Objects.requireNonNull(prepared.baseCredentialVersion()));requireUnused(request.providerId(),prepared.baseCredentialVersion(),request.commandId());}
            impacts.confirm(actor,previewId,preview);metadata.register(staged);
            var intent=new AiOperationService.Intent(id,null,null,null,String.valueOf(staged.credentialVersion()),draft.provider().providerConfigVersion(),
                staged.secretRef(),staged.fieldNames(),null,expected,kind==Kind.CREDENTIAL_DELETE?draft.base().secretRef():null);
            Accepted accepted=operations.accept(actor,origin,request.commandId(),kind,TargetType.PROVIDER,id,Phase.VERIFYING_SECRET,intent,
                prepared.baseCredentialVersion()==null?null:String.valueOf(prepared.baseCredentialVersion()),reason);
            metadata.bind(request.commandId(),accepted.operationId());return json.map(accepted);
        });
        return json.read(json.write(result),Accepted.class);
    }
    private Draft draft(EnterpriseActor actor,String command,long provider,String expected,Long base,boolean deletion,boolean changes) {
        return store.tx(()-> {
            store.lockInstance();authorize(actor);boolean history=store.requireCommandVerification(actor,command);
            var claim=metadata.stagingClaim(command).orElse(null);var view=providers.view(provider);
            if(!history && claim==null) {
                if(view.state()==ProviderState.ARCHIVED)throw new EnterpriseException("OBJECT_ARCHIVED",409,"Provider 已归档");
                ProviderConfigurationService.version(view.version(),expected);
                if(changes)requireNoPending(provider);
                if(!deletion)requireCurrentBase(provider,base);
                if(base!=null)available(provider,base);
            }
            Base reference=base==null?null:new Base(metadata.version(provider,base).secretRef(),base);
            return new Draft(view,reference,claim);
        });
    }
    private void available(long provider,long version) {
        if(metadata.version(provider,version).state()!=CredentialMetadataRepository.VersionState.AVAILABLE)
            throw new EnterpriseException("CREDENTIAL_VERSION_UNAVAILABLE",409,"指定凭据版本尚不可使用");
    }
    private void requireUnused(long provider,long version,String command) {
        if(metadata.references(provider,version,null,command).inUse())throw new EnterpriseException("REFERENCE_IN_USE",409,"该凭据版本仍被映射、命令或运行资源引用");
    }
    private void requireNoPending(long provider) {
        var pending=store.jdbc().queryForList("select id from enterprise_ai_operation where target_type='PROVIDER' and target_id=? and kind in ('CREDENTIAL_REPLACE','CREDENTIAL_DELETE') and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED') order by created_at,id limit 1",provider);
        if(!pending.isEmpty())throw new EnterpriseException("OPERATION_IN_PROGRESS",409,"此 Provider 已有未决凭据操作",Map.of("operationId",pending.getFirst().get("id").toString()));
    }
    private void requireCurrentBase(long provider,Long base) {
        Long current=store.jdbc().queryForObject("select current_credential_version from enterprise_ai_provider where id=?",Long.class,provider);
        if(!Objects.equals(current,base))throw new EnterpriseException("VERSION_CONFLICT",409,"当前凭据版本已改变");
    }
    private void requireFields(String profile,List<String> names) {
        var allowed=policy.profile(profile).credentialFields().stream().map(AiCatalogContracts.CredentialField::name).toList();
        if(!allowed.containsAll(names))throw new EnterpriseException("UNSUPPORTED_FIELD",400,"该协议未声明此凭据字段");
    }
    static List<Field> replaceFields(List<Field> input) {
        if(input==null || input.isEmpty() || input.size()>32)throw AiJson.invalid();
        var sorted=new TreeMap<String,Field>();
        for(Field field:input) {
            if(field==null || field.field()==null || field.action()==null || field.action()==Action.DELETE)throw AiJson.invalid();
            Field normalized=field;
            if(field.action()==Action.REPLACE && "apiKey".equals(field.field()) && "".equals(field.value()))normalized=new Field(field.field(),Action.KEEP,null);
            if(normalized.action()==Action.KEEP && normalized.value()!=null)throw AiJson.invalid();
            if(sorted.putIfAbsent(normalized.field(),normalized)!=null)throw AiJson.invalid();
        }
        return List.copyOf(sorted.values());
    }
    static List<String> fieldNames(List<String> input) {
        if(input==null || input.isEmpty() || input.size()>32 || input.stream().anyMatch(Objects::isNull)
            || new HashSet<>(input).size()!=input.size())throw AiJson.invalid();return input.stream().sorted().toList();
    }
    static PreviewRequest preview(ImpactAction action,String id,String version,Long credential,List<Field> fields,List<String> names,String scope) {
        var actions=fields==null?null:fields.stream().map(field->new FieldChange(field.field(),FieldAction.valueOf(field.action().name()))).toList();
        return new PreviewRequest(action,id,version,new Proposed(null,null,credential==null?null:String.valueOf(credential),actions,names,scope,
            null,null,null,null,null,null,null,null,null,null,null,null,null,null,null));
    }
    private static Outer outer(String command,String reason,String expected,String preview,Long base,List<Field> fields,List<String> names,String scope,Metadata metadata) {
        return new Outer(command,reason,expected,preview,base==null?null:String.valueOf(base),
            fields==null?null:fields.stream().map(field->new FieldChange(field.field(),FieldAction.valueOf(field.action().name()))).toList(),names,scope,
            metadata==null?null:metadata.secretRef(),metadata==null?null:String.valueOf(metadata.credentialVersion()),metadata==null?null:metadata.fingerprint());
    }
    private static String validate(String command,String reason,String expected,String preview) {
        String id=AiJson.uuid(command).toString();EnterpriseStore.requireReason(reason);AiJson.version(expected,false);AiJson.uuid(preview);return id;
    }
    private static Long optional(String version){return version==null?null:AiJson.version(version,false);}
    private void authorize(EnterpriseActor actor){actor.requireAiAdmin();store.requireCurrentActor(actor);}
    private record Draft(AiCatalogContracts.ProviderView provider,Base base,CredentialMetadataRepository.StagingClaim claim) { }
    private record Prepared(Metadata metadata,Outer outer,Map<String,Object> receipt) { }
    private record Outer(String commandId,String reason,String expectedVersion,String previewId,String baseCredentialVersion,List<FieldChange> fields,
        List<String> fieldNames,String scope,String secretRef,String credentialVersion,Fingerprint secretFingerprint) { }
}

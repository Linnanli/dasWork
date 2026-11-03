package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;
import static org.dromara.web.enterprise.model.ModelGrantEvaluator.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** One authoritative local snapshot per calculation, built from the current catalog and organization. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ModelGrantPolicy {
    private final EnterpriseStore store;private final AiJson json;private final List<AiModelQualification> qualification;private final NativeCurrentModelEligibility currentEligibility;
    public ModelGrantPolicy(EnterpriseStore store,AiJson json,List<AiModelQualification> qualification) {
        this(store,json,qualification,null);
    }
    @org.springframework.beans.factory.annotation.Autowired
    public ModelGrantPolicy(EnterpriseStore store,AiJson json,List<AiModelQualification> qualification,NativeCurrentModelEligibility currentEligibility) {
        this.store=store;this.json=json;this.qualification=List.copyOf(qualification);this.currentEligibility=currentEligibility;
    }
    public Snapshot snapshot() {
        return snapshot(catalog());
    }
    /** Reuse this transaction's qualification reads when a background eligibility change needs D01 recalculation. */
    public Snapshot snapshot(Catalog catalog) {
        var control=store.jdbc().queryForMap("select c.*,i.organization_version as current_organization_version from enterprise_ai_control_state c join enterprise_instance i on i.id=c.instance_id where c.instance_id=1");
        Map<Long,Department> departments=new HashMap<>();
        store.jdbc().queryForList("select dept_id,parent_id,status from sys_dept where del_flag='0'").forEach(row->{
            long id=number(row.get("dept_id"));departments.put(id,new Department(id,number(row.get("parent_id")),"0".equals(row.get("status"))));
        });
        Map<Long,Person> people=new HashMap<>();
        store.jdbc().queryForList("select user_id,dept_id,nick_name,account_status from sys_user where del_flag='0'").forEach(row->{
            long id=number(row.get("user_id"));people.put(id,new Person(id,row.get("dept_id")==null?0:number(row.get("dept_id")),Objects.toString(row.get("nick_name"),""),"ACTIVE".equals(row.get("account_status"))));
        });
        Map<Subject,List<String>> allows=new HashMap<>(),denies=new HashMap<>();
        store.jdbc().queryForList("select * from enterprise_ai_model_grant_item order by model_id").forEach(row->{
            Subject subject=subject(row.get("subject_type").toString(),row.get("subject_id").toString());
            ("ALLOW".equals(row.get("permission"))?allows:denies).computeIfAbsent(subject,key->new ArrayList<>()).add(row.get("model_id").toString());
        });
        Map<Subject,Layer> grants=new HashMap<>();
        store.jdbc().queryForList("select * from enterprise_ai_model_grant").forEach(row->{
            Subject subject=subject(row.get("subject_type").toString(),row.get("subject_id").toString());
            grants.put(subject,new Layer(subject,AllowMode.valueOf(row.get("allow_mode").toString()),List.copyOf(allows.getOrDefault(subject,List.of())),
                List.copyOf(denies.getOrDefault(subject,List.of())),row.get("version").toString()));
        });
        return new Snapshot(departments,people,grants,catalog.universe(),catalog.names(),catalog.providerIds(),control.get("policy_epoch").toString(),control.get("version").toString(),control.get("current_organization_version").toString());
    }
    /** Background eligibility polling reads current model authorities without loading organization or grant trees. */
    public Catalog catalog() {return catalog(null,false);}
    /** Non-authorizing background observation; changed results are recalculated under the publication lock. */
    public Catalog observationCatalog() {return catalog(null,true);}
    /** Current qualification for one selected model, without reading organization or grant trees. */
    public Catalog selectedCatalog(String modelId) {
        if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Selected qualification requires the admission transaction");
        return catalog(AiJson.version(modelId,false),false);
    }
    private Catalog catalog(Long modelId,boolean observation) {
        Map<String,List<DenialReason>> universe=new LinkedHashMap<>();Map<String,String> names=new HashMap<>();Map<String,String> providerIds=new HashMap<>();
        var eligible=new ArrayList<NativeModelPermissionProjection.Route>();
        store.jdbc().queryForList("""
            select m.*,r.provider_id,r.provider_config_version,r.config_digest,r.retired_at,r.snapshot as mapping,
              p.state as provider_state,p.disable_epoch as provider_disable_epoch,
              pr.snapshot as price,pr.effective_at,native_ref.credential_version as native_credential_version,
              exists(select 1 from enterprise_ai_native_provider_credential source join enterprise_ai_operation operation on operation.id=source.operation_id
                where source.operation_id=native_ref.credential_operation_id and native_ref.provider_id=r.provider_id and source.provider_id=r.provider_id and source.credential_version=native_ref.credential_version and source.send_state='SEND_CLAIMED' and source.write_ack_at is not null
                and not operation.cancel_requested and operation.state not in ('FAILED','CANCELLED')
                and not exists(select 1 from enterprise_ai_native_credential_reference_fence fence where fence.provider_id=source.provider_id and fence.credential_version=source.credential_version)) as native_credential_current
            from enterprise_ai_model m left join enterprise_ai_model_revision r on r.model_id=m.id and r.revision=coalesce(m.current_native_mapping_revision,m.active_revision)
            left join enterprise_ai_provider p on p.id=r.provider_id
            left join enterprise_ai_price_revision pr on pr.model_id=m.id and pr.revision=m.active_price_revision
            left join enterprise_ai_native_model_credential native_ref on native_ref.model_id=m.id and native_ref.model_revision=m.active_revision and native_ref.price_revision=m.active_price_revision
            """+(modelId==null?" order by m.id":" where m.id=? order by m.id"),modelId==null?new Object[0]:new Object[]{modelId}).forEach(row->{
            String id=row.get("id").toString();List<DenialReason> reasons=new ArrayList<>();names.put(id,row.get("display_name").toString());
            if(!(Boolean)row.get("enabled"))reasons.add(reason("MODEL_DISABLED","MODEL",id));
            boolean current=row.get("current_native_mapping_revision")!=null || row.get("native_configuration_command_id")!=null;
            if(current){
                if(row.get("provider_id")!=null)providerIds.put(id,row.get("provider_id").toString());
                var blocked=currentEligibility==null?List.of("QUALIFICATION_NOT_CONNECTED"):currentEligibility.blockedReasons(Long.parseLong(id));
                blocked.forEach(code->reasons.add(reason(code,"MODEL",id)));
            }else if(row.get("active_revision")==null)reasons.add(reason("ACTIVE_BINDING_MISSING","MODEL",id));
            else {
                String provider=row.get("provider_id").toString();providerIds.put(id,provider);
                if(row.get("retired_at")!=null)reasons.add(reason("MAPPING_RETIRED","MODEL",id));
                if(!"ENABLED".equals(row.get("provider_state")))reasons.add(reason("PROVIDER_NOT_ENABLED","PROVIDER",provider));
                Object credential=row.get("native_credential_version");
                if(!Boolean.TRUE.equals(row.get("native_credential_current")))
                    reasons.add(reason("CREDENTIAL_NOT_CURRENT","PROVIDER",provider));
                if(!json.read(row.get("mapping").toString(),AiCatalogContracts.ModelRevisionSnapshot.class).missingFields().isEmpty())reasons.add(reason("MAPPING_INCOMPLETE","MODEL",id));
                Object missing=row.get("price")==null?null:EnterpriseStore.jsonMap(row.get("price").toString()).get("missingFields");
                boolean qualifiedPrice=false;
                if(row.get("effective_at")==null||EnterpriseStore.instant(row.get("effective_at")).isAfter(Instant.now()))reasons.add(reason("PRICE_NOT_EFFECTIVE","MODEL",id));
                if(qualification.size()==1) {
                    var binding=new AiModelQualification.Binding(id,row.get("active_revision").toString(),row.get("active_price_revision").toString(),
                        row.get("config_digest").toString(),provider,row.get("provider_config_version").toString(),text(credential),row.get("provider_disable_epoch").toString(),row.get("disable_epoch").toString());
                    List<String> blocked;
                    try {
                        blocked=observation?qualification.getFirst().observeBlockedReasons(binding):qualification.getFirst().blockedReasons(binding);
                        if(blocked==null || blocked.stream().anyMatch(code->code==null || !code.matches("[A-Z][A-Z0-9_]{0,127}")))
                            blocked=List.of("QUALIFICATION_UNAVAILABLE");
                    }catch(RuntimeException unavailable){blocked=List.of("QUALIFICATION_UNAVAILABLE");}
                    blocked.forEach(code->reasons.add(reason(code,"MODEL",id)));
                    qualifiedPrice=blocked.isEmpty();
                }
                if(AiModelQualification.priceIncomplete(missing,qualifiedPrice))reasons.add(reason("PRICE_INCOMPLETE","MODEL",id));
            }
            if(!current && qualification.size()!=1)reasons.add(reason("QUALIFICATION_NOT_CONNECTED","MODEL",id));
            universe.put(id,List.copyOf(reasons));
            if(reasons.isEmpty())eligible.add(current
                ?NativeModelPermissionProjection.Route.current(id,row.get("active_revision").toString(),row.get("native_configuration_command_id").toString(),row.get("native_model_route").toString())
                :new NativeModelPermissionProjection.Route(id,row.get("active_revision").toString(),row.get("active_price_revision").toString()));
        });
        return new Catalog(Collections.unmodifiableMap(universe),Map.copyOf(names),Map.copyOf(providerIds),List.copyOf(eligible));
    }
    /** Current local eligibility only; no native permission or serving-fleet acknowledgement. */
    public record Catalog(Map<String,List<DenialReason>> universe,Map<String,String> names,Map<String,String> providerIds,
        List<NativeModelPermissionProjection.Route> eligibleRoutes) { }
    public static Subject subject(String type,String id) {
        SubjectType parsed;
        try { parsed=SubjectType.valueOf(type); }catch(RuntimeException ignored){throw AiJson.invalid();}
        AiJson.version(id,false);if(parsed==SubjectType.ENTERPRISE&&!"1".equals(id))throw AiJson.invalid();return new Subject(parsed,id);
    }
    public static List<String> ids(List<String> ids) {
        if(ids==null||ids.size()>10_000)throw AiJson.invalid();
        ids.forEach(id->AiJson.version(id,false));return ids.stream().distinct().sorted(Comparator.comparingLong(Long::parseLong)).toList();
    }
    public static Layer input(Subject subject,AllowMode mode,List<String> allows,List<String> denies,String version) {
        if(mode==null||(subject.type()==SubjectType.ENTERPRISE&&mode!=AllowMode.EXPLICIT))throw AiJson.invalid();
        var allow=ids(allows);var deny=ids(denies);
        if((mode==AllowMode.INHERIT&&!allow.isEmpty())||allow.stream().anyMatch(deny::contains))
            throw new EnterpriseException("VALIDATION_ERROR",400,"允许和拒绝集合重叠，或继承模式携带允许项",Map.of("fields",List.of("allowModelIds","denyModelIds")));
        return new Layer(subject,mode,allow,deny,version);
    }
    public record Department(long id,long parent,boolean active) { }
    public record Person(long id,long department,String name,boolean active) { }
    public record Snapshot(Map<Long,Department> departments,Map<Long,Person> people,Map<Subject,Layer> grants,
        Map<String,List<DenialReason>> universe,Map<String,String> names,Map<String,String> providerIds,String epoch,String controlVersion,String organizationVersion) {
        public Layer grant(Subject subject) {
            return grants.getOrDefault(subject,new Layer(subject,subject.type()==SubjectType.ENTERPRISE?AllowMode.EXPLICIT:AllowMode.INHERIT,List.of(),List.of(),"0"));
        }
        public List<Subject> chain(Subject subject) {
            List<Subject> chain=new ArrayList<>();chain.add(new Subject(SubjectType.ENTERPRISE,"1"));
            if(subject.type()==SubjectType.ENTERPRISE)return List.copyOf(chain);
            long id=Long.parseLong(subject.id());long department;
            if(subject.type()==SubjectType.USER) {var person=people.get(id);if(person==null)throw missing();department=person.department();}
            else department=id;
            LinkedList<Subject> parents=new LinkedList<>();Set<Long> seen=new HashSet<>();
            while(department!=0) {
                if(!seen.add(department))throw new EnterpriseException("ORGANIZATION_INVALID",503,"组织关系需要核对");
                var row=departments.get(department);if(row==null)throw missing();
                parents.addFirst(new Subject(SubjectType.DEPARTMENT,String.valueOf(department)));department=row.parent();
            }
            if(subject.type()==SubjectType.DEPARTMENT&&parents.isEmpty())throw missing();
            chain.addAll(parents);if(subject.type()==SubjectType.USER)chain.add(subject);return List.copyOf(chain);
        }
        public List<DenialReason> subjectReasons(List<Subject> chain) {
            List<DenialReason> reasons=new ArrayList<>();
            for(Subject subject:chain) {
                if(subject.type()==SubjectType.DEPARTMENT&&!departments.get(Long.parseLong(subject.id())).active())reasons.add(reason("DEPARTMENT_DISABLED",subject.type().name(),subject.id()));
                if(subject.type()==SubjectType.USER) {
                    var person=people.get(Long.parseLong(subject.id()));if(!person.active())reasons.add(reason("ACCOUNT_INACTIVE","USER",subject.id()));
                    if(person.department()==0)reasons.add(reason("DEPARTMENT_MISSING","USER",subject.id()));
                }
            }
            return List.copyOf(reasons);
        }
        public Result effective(Subject subject) {var chain=chain(subject);return evaluate(universe,chain.stream().map(this::grant).toList(),subjectReasons(chain));}
        public GrantView view(Subject subject) {
            var chain=chain(subject);var result=effective(subject);var own=grant(subject);
            return new GrantView(subject.type(),subject.id(),own.mode(),own.allow(),own.deny(),own.version(),
                chain.stream().filter(item->!item.equals(subject)).map(item->new AncestorVersion(item.type().name(),item.id(),grant(item).version())).toList(),
                result.effective(),result.denied(),epoch,organizationVersion);
        }
        public void validateNew(Layer proposed) {
            var previous=grant(proposed.subject());var chain=chain(proposed.subject());
            var parents=chain.subList(0,chain.size()-1);
            var upper=evaluate(universe,parents.stream().map(this::grant).toList(),subjectReasons(parents));
            List<Denied> invalid=new ArrayList<>();
            for(String id:proposed.allow())if(!previous.allow().contains(id)&&!upper.effective().contains(id)) {
                var denial=upper.denied().stream().filter(item->item.modelId().equals(id)).findFirst();
                invalid.add(denial.orElse(new Denied(id,List.of(reason("MODEL_NOT_FOUND","MODEL",id)))));
            }
            if(!invalid.isEmpty())throw new EnterpriseException("GRANT_OUTSIDE_PARENT",422,"新增允许项超出当前上层范围",Map.of("items",invalid));
            for(String id:proposed.deny())if(!previous.deny().contains(id)&&!universe.containsKey(id))throw new EnterpriseException("NOT_FOUND",404,"模型不存在",Map.of("modelId",id));
        }
        public Snapshot withGrant(Layer layer) {var next=new HashMap<>(grants);next.put(layer.subject(),layer);return new Snapshot(departments,people,next,universe,names,providerIds,epoch,controlVersion,organizationVersion);}
        public Snapshot disabled(String target,String id) {
            var next=new LinkedHashMap<>(universe);
            next.replaceAll((model,reasons)->{
                if((target.equals("MODEL")&&id.equals(model))||(target.equals("PROVIDER")&&id.equals(providerIds.get(model)))) {
                    var changed=new ArrayList<>(reasons);changed.add(reason(target.equals("MODEL")?"MODEL_DISABLED":"PROVIDER_NOT_ENABLED",target,id));return List.copyOf(changed);
                }return reasons;
            });
            return new Snapshot(departments,people,grants,next,names,providerIds,epoch,controlVersion,organizationVersion);
        }
    }
    private static EnterpriseException missing() {return new EnterpriseException("NOT_FOUND",404,"授权主体或所属部门不存在");}
    private static DenialReason reason(String code,String type,String id) {return new DenialReason(code,type,id);}
    private static long number(Object value) {return EnterpriseStore.number(value);}
    private static String text(Object value) {return value==null?null:value.toString();}
}

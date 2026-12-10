package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeBudgetContracts.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;

/** Scoped read adapter. Native I/O occurs between two short, current-identity/path checks. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeBudgetQueryService {
    private final EnterpriseStore store;private final EnterpriseScopeService scopes;private final ObjectProvider<NativeV1AdminAdapter> nativeApi;
    public NativeBudgetQueryService(EnterpriseStore store,EnterpriseScopeService scopes,ObjectProvider<NativeV1AdminAdapter> nativeApi){this.store=store;this.scopes=scopes;this.nativeApi=nativeApi;}
    private record Resolved(SubjectType type,long id,String name,String relation,boolean visible,boolean spendVisible,
                            String businessState,String businessVersion,NativeSubjectService.Mapping mapping,Sync sync) { }
    private record Context(String organizationVersion,List<Resolved> layers) { }

    /** Rechecks permissions after native reads, including grants changed without an organization-version bump. */
    public View read(EnterpriseActor actor,SubjectType type,long id){
        if(type==null || id<1)throw AiJson.invalid();
        Context before=resolve(actor,type,id);var api=nativeApi.getIfAvailable();var layers=new ArrayList<Layer>();
        for(var layer:before.layers())layers.add(observe(layer,before.organizationVersion(),api));
        Context after=resolve(actor,type,id);
        if(!before.equals(after))throw new EnterpriseException("BUDGET_SCOPE_CHANGED",409,"\u7ec4\u7ec7\u6216\u9884\u7b97\u8303\u56f4\u5df2\u53d8\u5316\uff0c\u8bf7\u91cd\u65b0\u67e5\u8be2");
        String asOf=Instant.now().toString();boolean conflict=layers.stream().anyMatch(l->"CONFLICT".equals(l.evidenceStatus()));
        int visible=(int)layers.stream().filter(l->"FULL".equals(l.visibility())).count();
        int observed=(int)layers.stream().filter(l->l.nativeValues()!=null).count();
        var gaps=List.of(new Gap("watermark","SOURCE_UNAVAILABLE"),new Gap("blockingSources","NOT_INTEGRATED"),
            new Gap("reservationAmount","SOURCE_UNAVAILABLE"),new Gap("availableAmount","SOURCE_UNAVAILABLE"));
        return new View(VERSION,"CURRENT",UUID.randomUUID().toString(),new Scope(type,Long.toString(id),before.organizationVersion()),ZONE.getId(),
            List.copyOf(layers),List.of(),"NOT_INTEGRATED",null,"UNAVAILABLE",null,"LITELLM_NATIVE",
            conflict?"CONFLICT":observed==0?"UNKNOWN":"PARTIAL",asOf,null,layers.stream().anyMatch(Layer::stale),gaps,
            List.of("COMPLETENESS_UNCONFIRMED","BLOCKING_SOURCE_NOT_INTEGRATED","RESERVATION_UNAVAILABLE"),
            new Coverage(layers.size(),visible,observed,"UNCONFIRMED"));
    }
    private Context resolve(EnterpriseActor actor,SubjectType type,long id){
        return store.tx(()->{
            var instance=store.lockInstance();actor.requireAiBudgetRead();store.requireCurrentActor(actor);
            boolean admin=actor.isEnterpriseAdmin();var visible=scopes.visibleDepartmentIds(actor);var result=new ArrayList<Resolved>();Long department=null;
            Map<String,Object> person=null;
            if(type==SubjectType.ENTERPRISE){if(id!=1 || !admin)throw notFound();}
            else if(type==SubjectType.DEPARTMENT){if(!visible.contains(id))throw notFound();department=id;}
            else {scopes.requirePersonRead(actor,id);person=store.user(id);department=person.get("dept_id")==null?null:EnterpriseStore.number(person.get("dept_id"));}
            result.add(new Resolved(SubjectType.ENTERPRISE,1,store.jdbc().queryForObject("select dept_name from sys_dept where dept_id=? and del_flag='0'",String.class,store.rootDepartmentId()),"ENTERPRISE",admin,admin,
                Objects.toString(instance.get("state")),Objects.toString(instance.get("version")),mapping(Subject.ORGANIZATION,1),sync(Subject.ORGANIZATION,1)));
            if(department!=null){
                var path=departmentPath(department);
                for(var row:path){long dept=EnterpriseStore.number(row.get("dept_id"));boolean allowed=admin || visible.contains(dept);
                    result.add(new Resolved(SubjectType.DEPARTMENT,dept,Objects.toString(row.get("dept_name")),dept==department?"DIRECT_DEPARTMENT":"ANCESTOR_DEPARTMENT",
                        allowed,allowed,Objects.toString(row.get("status")),Objects.toString(row.get("version")),mapping(Subject.DEPARTMENT,dept),sync(Subject.DEPARTMENT,dept)));}
            }
            if(person!=null)result.add(new Resolved(SubjectType.USER,id,Objects.toString(person.get("nick_name")),"USER",true,admin,
                Objects.toString(person.get("account_status")),Objects.toString(person.get("version")),mapping(Subject.USER,id),sync(Subject.USER,id)));
            return new Context(Objects.toString(instance.get("organization_version")),List.copyOf(result));
        });
    }
    /** Read-only paths include disabled but nondeleted business objects; no execution authority is inferred. */
    private List<Map<String,Object>> departmentPath(long leaf){
        long root=store.rootDepartmentId(),current=leaf;var path=new ArrayList<Map<String,Object>>();var seen=new HashSet<Long>();
        while(true){
            if(!seen.add(current) || path.size()>=1000)throw pathUnknown();
            var rows=store.jdbc().queryForList("select dept_id,parent_id,dept_name,status,version from sys_dept where dept_id=? and del_flag='0'",current);
            if(rows.size()!=1)throw pathUnknown();var row=rows.getFirst();path.add(row);if(current==root)break;
            current=EnterpriseStore.number(row.get("parent_id"));if(current<1)throw pathUnknown();
        }
        Collections.reverse(path);return path;
    }
    private NativeSubjectService.Mapping mapping(Subject subject,long id){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_subject where instance_id=1 and subject_type=? and subject_id=?",subject.name(),id);
        return rows.isEmpty()?null:NativeSubjectService.mapping(rows.getFirst());
    }
    private Sync sync(Subject subject,long id){
        var mapping=mapping(subject,id);return mapping==null?new Sync("UNVERIFIED","UNKNOWN",null,null,List.of("CURRENT_WRITE_STATUS_UNAVAILABLE","CACHE_ACK_UNAVAILABLE")):NativeBudgetIntentRepository.sync(store,mapping.id());
    }
    private Layer observe(Resolved layer,String orgVersion,NativeV1AdminAdapter api){
        String at=Instant.now().toString(),reason=null,binding="UNVERIFIED",evidence="UNKNOWN",limitMode="UNKNOWN";
        String duration=null,reset=null,cycle="UNVERIFIED",spendStatus="SOURCE_UNAVAILABLE",spendAt=null;NativeValues raw=null;boolean stale=false,cny=false;
        var gaps=new ArrayList<Gap>();var reasons=new LinkedHashSet<String>();
        if(!layer.visible()){
            return new Layer(layer.type(),null,"\u4e0a\u7ea7\u9884\u7b97\u9650\u5236",layer.relation(),"RESTRICTED","RESTRICTED",orgVersion,"RESTRICTED",null,null,
                null,null,null,"RESTRICTED",null,null,null,new Cycle(ZONE.getId(),null,null,"RESTRICTED"),
                new Sync("RESTRICTED","RESTRICTED",null,null,List.of("NOT_AUTHORIZED")),null,"UNAVAILABLE",null,"LITELLM_NATIVE","RESTRICTED",at,null,false,
                List.of(new Gap("budget","NOT_AUTHORIZED")),List.of("NOT_AUTHORIZED"));
        }
        var mapping=layer.mapping();
        if(mapping==null)reason="NATIVE_MAPPING_MISSING";
        else if(!"VERIFIED".equals(mapping.state()))reason="NATIVE_MAPPING_UNVERIFIED";
        else if(api==null)reason="NATIVE_MANAGEMENT_UNAVAILABLE";
        else {
            NativeV1AdminAdapter.BudgetObservation observed=null;
            try {observed=api.observeBudget(mapping.subject(),mapping.nativeId());}
            catch(EnterpriseException unavailable){reason="SOURCE_UNAVAILABLE";}
            if(reason==null){
                if(!matches(mapping,observed,layer.spendVisible())){reason="NATIVE_OBSERVATION_CONFLICT";evidence="CONFLICT";}
                else {
                    at=observed.asOf().toString();duration=observed.duration();reset=observed.resetAt().toString();binding="OBSERVED";
                    boolean current=nextReset(observed.asOf()).equals(observed.resetAt()) && observed.resetAt().isAfter(Instant.now());
                    cycle=current?"BOUNDARY_MATCHED":"UNVERIFIED";stale=!current;
                    limitMode=observed.limit()==null?"UNLIMITED":"LIMIT";
                    BigDecimal spend=null;
                    if(!layer.spendVisible())spendStatus="NOT_AUTHORIZED";
                    else if(layer.type()==SubjectType.DEPARTMENT)spendStatus="SOURCE_UNAVAILABLE";
                    else if(!current)spendStatus="CYCLE_UNVERIFIED";
                    else if(observed.spendPresence()==Presence.KNOWN && observed.spend()!=null){spendStatus="OBSERVED";spend=observed.spend();spendAt=at;}
                    cny = layer.type() == SubjectType.ENTERPRISE && spend != null && spend.signum() > 0
                        && api.verifiesOrganizationSpendCurrency(observed);
                    raw=new NativeValues(amount(observed.limit()),amount(spend),cny ? "CNY" : null,cny ? "CNY" : "UNVERIFIED",spendStatus);evidence="PARTIAL";
                    if("DIRECT_DEPARTMENT".equals(layer.relation())){
                        try {api.verifyTeam(mapping.teamId(),mapping.organizationId());}
                        catch(EnterpriseException unavailable){binding="UNVERIFIED";reasons.add("DIRECT_TEAM_UNVERIFIED");}
                    }
                    if (!cny) {
                        gaps.add(new Gap("currency","CURRENCY_UNVERIFIED"));gaps.add(new Gap("maxBudget","CURRENCY_UNVERIFIED"));
                        gaps.add(new Gap("nativeSpend",spend==null?spendStatus:"CURRENCY_UNVERIFIED"));
                    }
                    if(!current)reasons.add("CYCLE_UNVERIFIED");
                }
            }
        }
        if(reason!=null){reasons.add(reason);gaps.add(new Gap("budget",reason));if(!layer.spendVisible())spendStatus="NOT_AUTHORIZED";}
        gaps.add(new Gap("cycle.start","SOURCE_UNAVAILABLE"));gaps.add(new Gap("watermark","SOURCE_UNAVAILABLE"));
        gaps.add(new Gap("sync.cacheState","SOURCE_UNAVAILABLE"));gaps.add(new Gap("reservationAmount","SOURCE_UNAVAILABLE"));gaps.add(new Gap("availableAmount","SOURCE_UNAVAILABLE"));
        if(!layer.spendVisible() && gaps.stream().noneMatch(g->"nativeSpend".equals(g.field())))gaps.add(new Gap("nativeSpend","NOT_AUTHORIZED"));
        if (!cny) reasons.add("CURRENCY_UNVERIFIED");
        reasons.add("COMPLETENESS_UNCONFIRMED");reasons.add(spendStatus);
        return new Layer(layer.type(),Long.toString(layer.id()),layer.name(),layer.relation(),"FULL",binding,orgVersion,limitMode,
            cny ? raw.maxBudget() : null,cny ? "CNY" : null,cny ? raw.spend() : null,
            spendSource(layer.type()),spendAt,layer.spendVisible()?"FULL":"RESTRICTED",raw,duration,reset,new Cycle(ZONE.getId(),null,reset,cycle),
            layer.sync(),
            null,"UNAVAILABLE",null,"LITELLM_NATIVE",evidence,at,null,stale,List.copyOf(gaps),List.copyOf(reasons));
    }
    private static boolean matches(NativeSubjectService.Mapping mapping,NativeV1AdminAdapter.BudgetObservation observed,boolean spendVisible){
        return observed!=null && mapping.subject()==observed.subject() && mapping.nativeId().equals(observed.nativeId())
            && Objects.equals(mapping.budgetId(),observed.budgetId()) && "1mo".equals(observed.duration()) && observed.resetAt()!=null && observed.asOf()!=null
            && !observed.asOf().isAfter(Instant.now().plusSeconds(5)) && valid(observed.limit(),mapping.subject()==Subject.ORGANIZATION)
            && (!spendVisible || observed.spend()==null || observed.spend().signum()>=0);
    }
    private static boolean valid(BigDecimal value,boolean required){return value==null?!required:value.signum()>=0 && value.scale()<=18 && value.precision()-value.scale()<=20;}
    private static String amount(BigDecimal value){return value==null?null:value.toPlainString();}
    private static String spendSource(SubjectType type){return switch(type){case ENTERPRISE->"ORGANIZATION_COUNTER";case USER->"GLOBAL_USER_COUNTER";case DEPARTMENT->"SOURCE_UNAVAILABLE";};}
    private static EnterpriseException notFound(){return new EnterpriseException("NOT_FOUND",404,"\u5bf9\u8c61\u4e0d\u5b58\u5728\u6216\u4e0d\u5728\u6388\u6743\u8303\u56f4\u5185");}
    private static EnterpriseException pathUnknown(){return new EnterpriseException("BUDGET_PATH_UNAVAILABLE",503,"\u5f53\u524d\u7ec4\u7ec7\u8def\u5f84\u6682\u65f6\u65e0\u6cd5\u6838\u9a8c");}
}

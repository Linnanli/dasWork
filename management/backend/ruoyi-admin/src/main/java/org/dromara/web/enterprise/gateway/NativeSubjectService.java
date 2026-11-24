package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.dromara.web.enterprise.gateway.NativeWriteCoordinator.*;

/** Stable enterprise/department/user mappings. This service neither creates keys nor grants desktop execution authority. */
public final class NativeSubjectService {
    public record Mapping(String contractVersion,String id,Subject subject,String subjectId,String nativeId,String organizationId,
                          String budgetId,String teamId,BigDecimal initialLimit,String initialResetAt,String createdAt,String state,String version) { }
    private final EnterpriseStore store;private final AiJson json;private final NativeV1AdminAdapter nativeApi;
    public NativeSubjectService(EnterpriseStore store,AiJson json,NativeV1AdminAdapter nativeApi){this.store=store;this.json=json;this.nativeApi=nativeApi;}
    /** Audited command records original native references before any I/O. Replay cannot create a new budget or reset spend. */
    public Mapping plan(EnterpriseActor actor,String commandId,Subject subject,long subjectId,BigDecimal limit,String reason){
        AiJson.uuid(commandId);String auditReason=EnterpriseStore.requireReason(reason);if(subject==null || subjectId<1)throw AiJson.invalid();
        if(subject==Subject.USER && limit!=null)throw AiJson.invalid();
        new BudgetChange(subject,limit==null?BudgetAction.REMOVE:BudgetAction.LIMIT,limit);
        var input=new LinkedHashMap<String,Object>();input.put("contractVersion",VERSION);input.put("subject",subject.name());input.put("subjectId",Long.toString(subjectId));input.put("initialLimit",limit);input.put("reason",auditReason);
        var result=store.command(actor,commandId,"AI_NATIVE_SUBJECT_PLAN",subject+":"+subjectId,input,()->{
            requireBusinessSubject(subject,subjectId);
            var old=store.jdbc().queryForList("select * from enterprise_ai_native_subject where instance_id=1 and subject_type=? and subject_id=?",subject.name(),subjectId);
            if(!old.isEmpty()){
                var previous=mapping(old.getFirst());if(!sameAmount(limit,previous.initialLimit()))throw new EnterpriseException("NATIVE_SUBJECT_INTENT_CONFLICT",409,"主体已存在，后续额度必须使用调整动作");return json.map(previous);
            }
            String id=UUID.randomUUID().toString(),nativeId="dw-"+subject.name().toLowerCase(Locale.ROOT)+"-"+id;
            String organization=subject==Subject.ORGANIZATION?nativeId:verified(Subject.ORGANIZATION,1).nativeId();
            String budget=subject==Subject.USER?null:"dw-budget-"+id,team=subject==Subject.DEPARTMENT?"dw-team-"+id:null;
            Instant now=now();store.jdbc().update("""
                insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,budget_id,team_id,initial_limit,initial_reset_at)
                values(?::uuid,?,?,?,?,?,?,?,?)
                """,id,subject.name(),subjectId,nativeId,organization,budget,team,limit,Timestamp.from(nextReset(now)));
            var writes=new NativeWriteCoordinator(store);if(subject!=Subject.USER)writes.plan(id,Action.CREATE_BUDGET);writes.plan(id,Action.CREATE_ENTITY);if(subject==Subject.DEPARTMENT)writes.plan(id,Action.CREATE_TEAM);
            var planned=get(id);store.audit(actor,"NATIVE_SUBJECT_PLAN","NATIVE_SUBJECT",subjectId,Map.of(),json.map(planned),auditReason);
            return json.map(planned);
        });return json.read(json.write(result),Mapping.class);
    }
    /** Explicit current admin call. Every original step has an independent durable send claim and read-only recovery. */
    public Mapping provision(EnterpriseActor actor,String id){return advance(actor,id,true);}
    /** Recovery only observes original claimed writes. It never sends a not-started step, including later dependent steps. */
    public Mapping reconcile(EnterpriseActor actor,String id){return advance(actor,id,false);}
    private Mapping advance(EnterpriseActor actor,String id,boolean maySend){
        var mapping=read(actor,id);
        if ("VERIFIED".equals(mapping.state())) {
            if (maySend && mapping.subject() == Subject.DEPARTMENT
                && !nativeApi.departmentTagBound(mapping.nativeId(), mapping.budgetId(), mapping.organizationId())) {
                store.tx(() -> {
                    store.lockInstance();
                    authorize(actor);
                    requireBusinessSubject(mapping.subject(), Long.parseLong(mapping.subjectId()));
                    return null;
                });
                nativeApi.provisionDepartmentTag(mapping.nativeId(), mapping.budgetId(), mapping.organizationId());
            }
            return mapping;
        }
        var writes=new NativeWriteCoordinator(store,()->{authorize(actor);requireBusinessSubject(mapping.subject(),Long.parseLong(mapping.subjectId()));});
        if(mapping.subject()!=Subject.USER && !step(writes,mapping,Action.CREATE_BUDGET,maySend,
            ()->nativeApi.createBudget(mapping.budgetId(),mapping.initialLimit(),mapping.subject(),Instant.parse(mapping.createdAt())),
            ()->nativeApi.verifyBudget(mapping.budgetId(),mapping.initialLimit(),Instant.parse(mapping.initialResetAt()))))return read(actor,id);
        if(maySend && mapping.subject()==Subject.DEPARTMENT && writes.state(mapping.id(),Action.CREATE_ENTITY)==Outcome.NOT_STARTED)
            nativeApi.requireDepartmentManagementReady();
        if(!step(writes,mapping,Action.CREATE_ENTITY,maySend,()->{
            switch(mapping.subject()){
                case ORGANIZATION -> nativeApi.createOrganization(mapping.nativeId(),mapping.budgetId());
                case DEPARTMENT -> nativeApi.provisionDepartmentTag(mapping.nativeId(), mapping.budgetId(), mapping.organizationId());
                case USER -> nativeApi.createUser(mapping.nativeId());
            }
            verifyEntity(mapping);
        },()->{
            if (mapping.subject() == Subject.DEPARTMENT
                && !nativeApi.departmentTagBound(mapping.nativeId(), mapping.budgetId(), mapping.organizationId()))
                throw new EnterpriseException("NATIVE_RESULT_UNKNOWN", 503, "原生部门 Tag 归属尚未核验");
            verifyEntity(mapping);
        }))return read(actor,id);
        if(mapping.subject()==Subject.DEPARTMENT && !step(writes,mapping,Action.CREATE_TEAM,maySend,
            ()->nativeApi.createTeam(mapping.teamId(),mapping.organizationId()),()->nativeApi.verifyTeam(mapping.teamId(),mapping.organizationId())))return read(actor,id);
        return store.tx(()->{store.lockInstance();authorize(actor);requireBusinessSubject(mapping.subject(),Long.parseLong(mapping.subjectId()));
            store.jdbc().update("update enterprise_ai_native_subject set state='VERIFIED',verified_at=clock_timestamp(),version=version+1 where id=?::uuid and state='PLANNED'",id);return get(id);});
    }
    public Mapping read(EnterpriseActor actor,String id){AiJson.uuid(id);return store.tx(()->{store.lockInstance();authorize(actor);return get(id);});}
    /** Caller already owns enterprise/control serialization; used by trusted Key binding resolution. */
    public Mapping verified(Subject subject,long subjectId){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_subject where instance_id=1 and subject_type=? and subject_id=? and state='VERIFIED'",subject.name(),subjectId);
        if(rows.size()!=1)throw new EnterpriseException("NATIVE_SUBJECT_NOT_READY",503,"原生预算主体尚未核验");return mapping(rows.getFirst());
    }
    private boolean step(NativeWriteCoordinator writes,Mapping mapping,Action action,boolean maySend,Runnable send,Runnable query){
        var before=writes.state(mapping.id(),action);if(before==Outcome.NOT_STARTED)return maySend && writes.execute(mapping.id(),action,send)==Outcome.OBSERVED;
        return writes.reconcile(mapping.id(),action,query)==Outcome.OBSERVED;
    }
    private void verifyEntity(Mapping mapping){
        var observed=nativeApi.observeBudget(mapping.subject(),mapping.nativeId());
        if(!Objects.equals(mapping.budgetId(),observed.budgetId()) || !sameAmount(mapping.initialLimit(),observed.limit())
            || !"1mo".equals(observed.duration()) || !Instant.parse(mapping.initialResetAt()).equals(observed.resetAt()) || !observed.resetAt().isAfter(Instant.now()))
            throw new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"原生主体、金额或周期尚未核验");
    }
    private void authorize(EnterpriseActor actor){actor.requireAiAdmin();store.requireCurrentActor(actor);}
    private void requireBusinessSubject(Subject subject,long id){
        if(subject==Subject.ORGANIZATION){if(id!=1)throw AiJson.invalid();return;}
        if(subject==Subject.USER){var user=store.user(id);if(!"0".equals(user.get("status")))throw AiJson.invalid();return;}
        departmentPath(store,id);
    }
    static List<Long> departmentPath(EnterpriseStore store,long leaf){
        long root=store.rootDepartmentId(),current=leaf;var reversed=new ArrayList<Long>();var seen=new HashSet<Long>();
        while(true){if(!seen.add(current))throw AiJson.invalid();var rows=store.jdbc().queryForList("select parent_id,status,del_flag from sys_dept where dept_id=?",current);
            if(rows.size()!=1 || !"0".equals(rows.getFirst().get("status")) || !"0".equals(rows.getFirst().get("del_flag")))throw AiJson.invalid();
            reversed.add(current);if(current==root)break;current=EnterpriseStore.number(rows.getFirst().get("parent_id"));if(current<=0 || reversed.size()>1000)throw AiJson.invalid();
        }
        Collections.reverse(reversed);return List.copyOf(reversed);
    }
    private Mapping get(String id){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_subject where instance_id=1 and id=?::uuid",id);
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"原生预算主体不存在");return mapping(rows.getFirst());
    }
    static Mapping mapping(Map<String,Object> row){return new Mapping(VERSION,row.get("id").toString(),Subject.valueOf(row.get("subject_type").toString()),row.get("subject_id").toString(),
        row.get("native_id").toString(),row.get("organization_id").toString(),(String)row.get("budget_id"),(String)row.get("team_id"),(BigDecimal)row.get("initial_limit"),
        EnterpriseStore.instant(row.get("initial_reset_at")).toString(),EnterpriseStore.instant(row.get("created_at")).toString(),row.get("state").toString(),row.get("version").toString());}
    private Instant now(){return EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class));}
    private static boolean sameAmount(BigDecimal a,BigDecimal b){return a==null?b==null:b!=null && a.compareTo(b)==0;}
}

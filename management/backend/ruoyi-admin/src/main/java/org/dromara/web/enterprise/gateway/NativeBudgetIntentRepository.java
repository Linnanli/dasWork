package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.dromara.web.enterprise.gateway.NativeBudgetContracts.SubjectType;
import static org.dromara.web.enterprise.integration.AiContracts.AncestorVersion;

/** Adjustment history retains only frozen authority and write invariants; it is not a monetary ledger or budget snapshot API. */
@Component @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeBudgetIntentRepository {
    public record Context(NativeSubjectService.Mapping mapping,long version,String organizationVersion,List<AncestorVersion> ancestors) { }
    public record Baseline(String budgetId,String resetAt,String duration,String minimumSpend,String observedAt) { }
    public record Plan(String operationId,String commandId,long actorId,SubjectType type,String subjectId,String subjectRef,
                       long expectedVersion,String organizationVersion,List<AncestorVersion> ancestors,BudgetAction action,String amount,
                       String sendState,String sendClaim,long version,Baseline baseline,Instant writeAckAt,Instant observedAt,String lastCheckState) { }
    public record Claim(String operationId,String token,String nativeId,BudgetChange change,Baseline baseline) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiJson json;
    public NativeBudgetIntentRepository(EnterpriseStore store,EnterpriseSessions sessions,AiJson json){this.store=store;this.sessions=sessions;this.json=json;}

    /** Caller holds instance serialization. Versions include the actual ordered parent path, even if an external writer omitted a bump. */
    public Context context(SubjectType type,long id){
        transaction();Subject subject=NativeBudgetManagementContracts.subject(type);
        var instance=store.jdbc().queryForMap("select * from enterprise_instance where id=1");
        if(!"READY".equals(instance.get("state")))throw unavailable();
        var ancestors=new ArrayList<AncestorVersion>();
        if(type==SubjectType.ENTERPRISE){if(id!=1)throw AiJson.invalid();}
        else if(type==SubjectType.DEPARTMENT)addPath(ancestors,id);
        else {
            var user=store.user(id);if(!"0".equals(user.get("status")) || !"ACTIVE".equals(user.get("account_status")) || user.get("dept_id")==null)throw unavailable();
            addPath(ancestors,EnterpriseStore.number(user.get("dept_id")));ancestors.add(new AncestorVersion("USER",Long.toString(id),user.get("version").toString()));
        }
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_subject where instance_id=1 and subject_type=? and subject_id=? and state='VERIFIED'",subject.name(),id);
        if(rows.size()!=1)throw unavailable();var mapping=NativeSubjectService.mapping(rows.getFirst());
        if(store.jdbc().queryForObject("select count(*) from enterprise_ai_native_subject where instance_id=1 and subject_type='ORGANIZATION' and subject_id=1 and native_id=? and state='VERIFIED'",Integer.class,mapping.organizationId())!=1)throw unavailable();
        ancestors.add(new AncestorVersion("NATIVE_SUBJECT",mapping.id(),mapping.version()));
        var controls=store.jdbc().queryForList("select version from enterprise_ai_native_budget_control where subject_ref=?::uuid",mapping.id());
        if(controls.size()!=1)throw unavailable();return new Context(mapping,EnterpriseStore.number(controls.getFirst().get("version")),instance.get("organization_version").toString(),List.copyOf(ancestors));
    }
    private void addPath(List<AncestorVersion> versions,long id){
        for(long dept:NativeSubjectService.departmentPath(store,id))versions.add(new AncestorVersion("DEPARTMENT",Long.toString(dept),
            store.jdbc().queryForObject("select version from sys_dept where dept_id=?",Long.class,dept).toString()));
    }
    public Optional<String> active(String subjectRef){
        var rows=store.jdbc().queryForList("select i.operation_id from enterprise_ai_native_budget_intent i join enterprise_ai_operation o on o.id=i.operation_id where i.subject_ref=?::uuid and o.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')",subjectRef);
        return rows.isEmpty()?Optional.empty():Optional.of(rows.getFirst().get("operation_id").toString());
    }
    public void register(String operation,String command,long actor,String preview,Context context,BudgetAction action,String amount){
        transaction();var mapping=context.mapping();
        store.jdbc().update("update enterprise_ai_native_budget_control set version=version+1,operation_id=?::uuid where subject_ref=?::uuid and version=?",operation,mapping.id(),context.version());
        store.jdbc().update("""
            insert into enterprise_ai_native_budget_intent(operation_id,origin_command_id,actor_id,preview_id,subject_ref,expected_version,
              organization_version,business_versions,budget_action,amount)
            values(?::uuid,?,?,?::uuid,?::uuid,?,?,?::jsonb,?,?)
            """,operation,command,actor,preview,mapping.id(),context.version(),Long.parseLong(context.organizationVersion()),json.write(context.ancestors()),action.name(),amount==null?null:new java.math.BigDecimal(amount));
    }
    public Plan get(String operation){
        var rows=store.jdbc().queryForList("select i.*,s.subject_type,s.subject_id from enterprise_ai_native_budget_intent i join enterprise_ai_native_subject s on s.id=i.subject_ref where operation_id=?::uuid",AiJson.uuid(operation).toString());
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"Budget operation does not exist");var row=rows.getFirst();
        SubjectType type=Subject.valueOf(row.get("subject_type").toString())==Subject.ORGANIZATION?SubjectType.ENTERPRISE:SubjectType.valueOf(row.get("subject_type").toString());
        return new Plan(operation,row.get("origin_command_id").toString(),EnterpriseStore.number(row.get("actor_id")),type,row.get("subject_id").toString(),row.get("subject_ref").toString(),
            EnterpriseStore.number(row.get("expected_version")),row.get("organization_version").toString(),List.of(json.read(row.get("business_versions").toString(),AncestorVersion[].class)),
            BudgetAction.valueOf(row.get("budget_action").toString()),row.get("amount")==null?null:((java.math.BigDecimal)row.get("amount")).toPlainString(),
            row.get("send_state").toString(),text(row.get("send_claim")),EnterpriseStore.number(row.get("version")),row.get("baseline")==null?null:json.read(row.get("baseline").toString(),Baseline.class),
            instant(row.get("write_ack_at")),instant(row.get("observed_at")),row.get("last_check_state").toString());
    }
    /** Only the original EXECUTE may acquire a first send. RECONCILE and an expired lease can never do so. */
    public Optional<Claim> claim(AiOperationService.Work work,AiOperationHandler.LeaseControl lease,NativeV1AdminAdapter.BudgetObservation observation){
        if(work.action()!=AiContracts.WorkAction.EXECUTE)throw sendNotAllowed();
        var authority=work.authorization();sessions.requireAiOrigin(authority.actorId(),authority.actorAuthVersion(),authority.sessionRef());
        return store.tx(()->{store.lockInstance();lock(work.operation().id());lease.requireCurrent();
            sessions.requireAiOriginCommit(authority.actorId(),authority.actorAuthVersion(),authority.sessionRef());var plan=get(work.operation().id());
            if(!"NOT_STARTED".equals(plan.sendState()))return Optional.empty();
            var context=context(plan.type(),Long.parseLong(plan.subjectId()));
            if(work.operation().cancelRequested() || context.version()!=plan.expectedVersion()+1 || !context.mapping().id().equals(plan.subjectRef())
                || !context.organizationVersion().equals(plan.organizationVersion()) || !context.ancestors().equals(plan.ancestors()))throw sendNotAllowed();
            var baseline=baseline(context.mapping(),observation);String token=UUID.randomUUID().toString();
            int updated=store.jdbc().update("""
                update enterprise_ai_native_budget_intent set send_state='SEND_CLAIMED',send_claim=?::uuid,version=version+1,
                  sender_event_id=?::uuid,sender_worker_id=?,sender_fence=?,sender_operation_version=?,sender_command_id=?,
                  sender_actor_id=?,sender_auth_version=?,sender_session_ref=?::uuid,baseline=?::jsonb,claimed_at=clock_timestamp()
                where operation_id=?::uuid and version=? and send_state='NOT_STARTED'
                """,token,work.eventId(),work.workerId(),work.fence(),work.operationVersion(),authority.commandId(),authority.actorId(),authority.actorAuthVersion(),authority.sessionRef(),json.write(baseline),plan.operationId(),plan.version());
            if(updated!=1)throw sendNotAllowed();return Optional.of(new Claim(plan.operationId(),token,context.mapping().nativeId(),NativeBudgetManagementContracts.change(plan.type(),plan.action(),plan.amount()),baseline));});
    }
    public void acknowledge(Claim claim){
        store.tx(()->{store.lockInstance();lock(claim.operationId());var plan=get(claim.operationId());
            if(!Objects.equals(claim.token(),plan.sendClaim()) || !claim.baseline().equals(plan.baseline()) || !nativeId(plan).equals(claim.nativeId())
                || !NativeBudgetManagementContracts.change(plan.type(),plan.action(),plan.amount()).equals(claim.change()))throw sendNotAllowed();
            if(plan.writeAckAt()==null){store.jdbc().update("update enterprise_ai_native_budget_intent set write_ack_at=clock_timestamp(),version=version+1 where operation_id=?::uuid and send_claim=?::uuid",claim.operationId(),claim.token());wakeLateSender(claim.operationId());}return null;});
    }
    /** A local matched read is separate from an ACK and from all serving processes adopting the change. */
    public void checked(AiOperationService.Work work,AiOperationHandler.LeaseControl lease,boolean matched){
        String operation=work.operation().id();
        store.tx(()->{store.lockInstance();lock(operation);lease.requireCurrent();var plan=get(operation);if(!"SEND_CLAIMED".equals(plan.sendState()))throw sendNotAllowed();
            store.jdbc().update("update enterprise_ai_native_budget_intent set last_check_state=?,checked_at=clock_timestamp(),observed_at=case when ? then clock_timestamp() else observed_at end,version=version+1 where operation_id=?::uuid",matched?"MATCHED":"UNKNOWN",matched,operation);return null;});
    }
    public String nativeId(Plan plan){return mapping(plan.subjectRef()).nativeId();}
    private NativeSubjectService.Mapping mapping(String id){return NativeSubjectService.mapping(store.jdbc().queryForMap("select * from enterprise_ai_native_subject where id=?::uuid",id));}
    static Baseline baseline(NativeSubjectService.Mapping mapping,NativeV1AdminAdapter.BudgetObservation observed){
        if(observed==null || observed.subject()!=mapping.subject() || !mapping.nativeId().equals(observed.nativeId())
            || !Objects.equals(mapping.budgetId(),observed.budgetId()) || !"1mo".equals(observed.duration()) || observed.asOf()==null
            || observed.asOf().isAfter(Instant.now().plusSeconds(5)) || observed.asOf().isBefore(Instant.now().minusSeconds(30))
            || !nextReset(observed.asOf()).equals(observed.resetAt()) || !observed.resetAt().isAfter(Instant.now())
            || observed.limit()!=null && (observed.limit().signum()<=0 || observed.limit().scale()>18 || observed.limit().precision()-observed.limit().scale()>20)
            || mapping.subject()==Subject.ORGANIZATION && observed.limit()==null || observed.spend()!=null && observed.spend().signum()<0)throw sendNotAllowed();
        return new Baseline(observed.budgetId(),observed.resetAt().toString(),observed.duration(),observed.spend()==null?null:observed.spend().toPlainString(),observed.asOf().toString());
    }
    static boolean matches(Plan plan,String nativeId,NativeV1AdminAdapter.BudgetObservation observed){
        var baseline=plan.baseline();var amount=plan.amount()==null?null:new java.math.BigDecimal(plan.amount());
        return baseline!=null && observed!=null && observed.subject()==NativeBudgetManagementContracts.subject(plan.type()) && nativeId.equals(observed.nativeId())
            && Objects.equals(baseline.budgetId(),observed.budgetId()) && baseline.duration().equals(observed.duration()) && Instant.parse(baseline.resetAt()).equals(observed.resetAt())
            && observed.asOf()!=null && !observed.asOf().isAfter(Instant.now().plusSeconds(5)) && !observed.asOf().isBefore(Instant.now().minusSeconds(30))
            && observed.resetAt().isAfter(Instant.now()) && (amount==null?observed.limit()==null:observed.limit()!=null && amount.compareTo(observed.limit())==0)
            && (baseline.minimumSpend()==null || observed.spend()!=null && observed.spend().compareTo(new java.math.BigDecimal(baseline.minimumSpend()))>=0);
    }
    public NativeBudgetManagementContracts.Control control(SubjectType type,long id){
        var context=context(type,id);var sync=sync(store,context.mapping().id());
        return new NativeBudgetManagementContracts.Control(VERSION,ExecutionBackend.LITELLM_DB_API,type,Long.toString(id),Long.toString(context.version()),context.mapping().id(),context.mapping().version(),sync.operationId(),sync.writeState(),sync.cacheState(),sync.observedAt(),sync.reasonCodes());
    }
    static NativeBudgetContracts.Sync sync(EnterpriseStore store,String subjectRef){
        var rows=store.jdbc().queryForList("select i.* from enterprise_ai_native_budget_control c join enterprise_ai_native_budget_intent i on i.operation_id=c.operation_id where c.subject_ref=?::uuid",subjectRef);
        if(rows.isEmpty())return new NativeBudgetContracts.Sync("UNVERIFIED","UNKNOWN",null,null,List.of("CURRENT_WRITE_STATUS_UNAVAILABLE","CACHE_ACK_UNAVAILABLE"));
        var row=rows.getFirst();String state="NOT_STARTED";
        if("SEND_CLAIMED".equals(row.get("send_state")))state="MATCHED".equals(row.get("last_check_state"))?(row.get("write_ack_at")!=null?"VERIFIED":"OBSERVED_WITHOUT_ACK"):(row.get("write_ack_at")!=null?"ACKNOWLEDGED":"UNKNOWN");
        return new NativeBudgetContracts.Sync(state,"UNKNOWN",row.get("operation_id").toString(),row.get("checked_at")==null?null:EnterpriseStore.instant(row.get("checked_at")).toString(),List.of("CACHE_ACK_UNAVAILABLE","NATIVE_CNY_SOURCE_UNVERIFIED"));
    }
    private void wakeLateSender(String id){
        var changed=store.jdbc().queryForList("""
            update enterprise_ai_operation o set version=version+1,state='RUNNING',updated_at=clock_timestamp()
            where o.id=?::uuid and o.state not in ('SUCCEEDED','FAILED','CANCELLED') and not exists(
              select 1 from enterprise_ai_native_budget_intent i join enterprise_ai_integration_outbox e on e.id=i.sender_event_id
              where i.operation_id=o.id and e.worker_id=i.sender_worker_id and e.fence=i.sender_fence and e.state='CLAIMED'
                and e.claimed_operation_version=i.sender_operation_version and o.version=i.sender_operation_version and e.lease_until>clock_timestamp()) returning version
            """,id);
        if(!changed.isEmpty())store.jdbc().update("insert into enterprise_ai_integration_outbox(id,operation_id,aggregate_version,event_type) values(?::uuid,?::uuid,?,'RECONCILE')",UUID.randomUUID().toString(),id,EnterpriseStore.number(changed.getFirst().get("version")));
    }
    private void lock(String id){transaction();store.jdbc().queryForMap("select id from enterprise_ai_operation where id=?::uuid for update",id);}
    private static String text(Object value){return value==null?null:value.toString();}
    private static Instant instant(Object value){return value==null?null:EnterpriseStore.instant(value);}
    private static void transaction(){if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Budget authority requires a short transaction");}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_SUBJECT_NOT_READY",409,"Current business subject and native association must be verified");}
    private static EnterpriseException sendNotAllowed(){return new EnterpriseException("NATIVE_BUDGET_SEND_NOT_ALLOWED",409,"Original budget send is unavailable or its baseline changed");}
}

package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;

/** Internal C/R accounting census. Diagnostic bindings provide correlation, never executor qualification or a check result. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class GatewayCheckAccountingSnapshotService {
    public record Binding(String id,String taskId,long generation,String state,String taskState,long taskVersion,String generationState) { }
    public record Request(String id,String bindingId,String taskId,long generation,String modelId,long modelRevision) { }
    public record Body(String direction,long nextSequence,long capturedThrough,boolean terminal,String integrity,Instant expiresAt) { }
    public record Ledger(String id,String type,String amount) { }
    public record Budget(String accountId,String scopeType,String scopeId,long accountVersion,String state,String amount,String remaining,List<Ledger> ledger) {
        public Budget {ledger=List.copyOf(ledger);}
    }
    public record Attempt(String id,String requestId,long ordinal,String currency,String upperBound,String confirmedCost,
                          String dispatchState,String accountingState,long version,String providerBillingEvidence,List<Body> bodies,List<Budget> budgets) {
        public Attempt {bodies=List.copyOf(bodies);budgets=List.copyOf(budgets);}
    }
    public record Money(String currency,String confirmedCost,String heldUpperBound) { }
    public record Snapshot(String checkId,String version,long catalogVersion,Instant asOf,List<Binding> bindings,List<Request> requests,List<Attempt> attempts,
                           List<Money> money,long unresolvedExecution,long unresolvedAccounting,long unknownAccounting,long reviewRequired,long incompleteBodies) {
        public Snapshot {bindings=List.copyOf(bindings);requests=List.copyOf(requests);attempts=List.copyOf(attempts);money=List.copyOf(money);}
    }
    private record Watermark(String checkId,long catalogVersion,List<Binding> bindings,List<Request> requests,List<Attempt> attempts) { }
    private static final int LIMIT=4096;
    private final EnterpriseStore store;private final AiJson json;
    public GatewayCheckAccountingSnapshotService(EnterpriseStore store,AiJson json){this.store=store;this.json=json;}

    public Snapshot check(String checkId) {
        AiJson.uuid(checkId);
        try{return store.tx(()->{
            store.lockInstance();var control=store.jdbc().queryForMap("select catalog_version from enterprise_ai_control_state where instance_id=1 for update");
            var source=store.jdbc().queryForList("""
                select b.id,b.task_id,b.generation,b.state,t.subject_type,t.subject_id,t.state task_state,t.version task_version,g.state generation_state
                from enterprise_ai_binding b join enterprise_ai_task t on t.id=b.task_id join enterprise_ai_generation g using(task_id,generation)
                where b.purpose='DIAGNOSTIC' and b.check_id=?::uuid order by b.id limit 4097
                """,checkId);bounded(source);
            // An unknown check cannot be reported as a verified zero-call check. C owns its lifecycle and qualification separately.
            if(source.isEmpty() || source.stream().anyMatch(r->!"SERVICE".equals(r.get("subject_type"))))throw unavailable();
            var bindings=source.stream().map(r->new Binding(r.get("id").toString(),r.get("task_id").toString(),number(r,"generation"),r.get("state").toString(),r.get("task_state").toString(),number(r,"task_version"),r.get("generation_state").toString())).toList();
            var requestRows=store.jdbc().queryForList("""
                select r.id,r.binding_id,r.task_id,r.generation,r.model_id,r.model_revision from enterprise_ai_request r
                join enterprise_ai_binding b on b.id=r.binding_id where b.purpose='DIAGNOSTIC' and b.check_id=?::uuid order by r.id limit 4097
                """,checkId);bounded(requestRows);
            var requests=requestRows.stream().map(r->new Request(r.get("id").toString(),r.get("binding_id").toString(),r.get("task_id").toString(),number(r,"generation"),r.get("model_id").toString(),number(r,"model_revision"))).toList();
            var attemptRows=store.jdbc().queryForList("""
                select a.* from enterprise_ai_attempt a join enterprise_ai_request r on r.id=a.request_id
                join enterprise_ai_binding b on b.id=r.binding_id where b.purpose='DIAGNOSTIC' and b.check_id=?::uuid order by a.request_id,a.ordinal limit 4097
                """,checkId);bounded(attemptRows);
            for(var request:requests)if(attemptRows.stream().noneMatch(a->request.id().equals(a.get("request_id").toString())))throw unavailable();
            Instant asOf=EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class));
            var attempts=new ArrayList<Attempt>();var totals=new TreeMap<String,BigDecimal[]>();long execution=0,accounting=0,unknown=0,review=0,incomplete=0;
            for(var row:attemptRows) {
                String id=row.get("id").toString(),dispatch=row.get("dispatch_state").toString(),state=row.get("accounting_state").toString(),currency=row.get("currency").toString();
                var bodies=bodies(id,asOf);BigDecimal upper=decimal(row,"upper_bound"),confirmed=(BigDecimal)row.get("confirmed_cost");
                var original=requests.stream().filter(r->r.id().equals(row.get("request_id").toString())).findFirst().orElseThrow(GatewayCheckAccountingSnapshotService::unavailable);
                var owner=source.stream().filter(b->original.bindingId().equals(b.get("id").toString())).findFirst().orElseThrow(GatewayCheckAccountingSnapshotService::unavailable);
                var budgets=budgets(row,owner.get("subject_id").toString());
                var amounts=totals.computeIfAbsent(currency,ignored->new BigDecimal[]{BigDecimal.ZERO,BigDecimal.ZERO});
                if("SETTLED".equals(state)){if(confirmed==null)throw unavailable();amounts[0]=amounts[0].add(confirmed);}
                else if(Set.of("RESERVED","UNKNOWN","REVIEW_REQUIRED").contains(state)){accounting++;amounts[1]=amounts[1].add(upper);}
                if(!Set.of("REJECTED","SUCCEEDED","FAILED","CANCELLED").contains(dispatch))execution++;
                if("UNKNOWN".equals(state))unknown++;if("REVIEW_REQUIRED".equals(state))review++;
                incomplete+=bodies.stream().filter(b->!b.terminal() || !"COMPLETE".equals(b.integrity())).count();
                // V026 has no verified Provider final-bill owner. A usage settlement must not be promoted to final-bill verification.
                attempts.add(new Attempt(id,row.get("request_id").toString(),number(row,"ordinal"),currency,upper.toPlainString(),confirmed==null?null:confirmed.toPlainString(),dispatch,state,number(row,"version"),"UNVERIFIED",bodies,budgets));
            }
            long catalog=number(control,"catalog_version");String version=org.dromara.web.enterprise.integration.AiContentHash.sha256(json.write(new Watermark(checkId,catalog,bindings,requests,attempts)).getBytes(StandardCharsets.UTF_8));
            var money=totals.entrySet().stream().map(e->new Money(e.getKey(),e.getValue()[0].toPlainString(),e.getValue()[1].toPlainString())).toList();
            return new Snapshot(checkId,version,catalog,asOf,bindings,requests,attempts,money,execution,accounting,unknown,review,incomplete);
        });}catch(EnterpriseException failure){if(failure.code().equals("CHECK_ACCOUNTING_SNAPSHOT_UNAVAILABLE"))throw failure;throw unavailable();}
        catch(RuntimeException failure){throw unavailable();}
    }
    private List<Budget> budgets(Map<String,Object> attempt,String serviceOwner) {
        String id=attempt.get("id").toString(),state=attempt.get("accounting_state").toString();BigDecimal upper=decimal(attempt,"upper_bound");
        var scopes=store.jdbc().queryForList("""
            select s.scope_type,s.scope_id,b.id account_id,b.version account_version,r.state reservation_state,r.amount,r.remaining
            from enterprise_ai_attempt_scope s left join enterprise_ai_budget_account b on b.scope_type=s.scope_type and b.scope_id=s.scope_id and b.period=? and b.currency=?
            left join enterprise_ai_reservation r on r.account_id=b.id and r.attempt_id=s.attempt_id where s.attempt_id=?::uuid order by s.scope_type,s.scope_id limit 129
            """,attempt.get("period"),attempt.get("currency"),id);
        if(scopes.size()>128 || scopes.stream().filter(s->"ENTERPRISE".equals(s.get("scope_type")) && "1".equals(s.get("scope_id"))).count()!=1
            || scopes.stream().filter(s->"SERVICE".equals(s.get("scope_type")) && serviceOwner.equals(s.get("scope_id"))).count()!=1
            || scopes.stream().filter(s->Set.of("SERVICE","USER").contains(s.get("scope_type"))).count()!=1)throw unavailable();
        var result=new ArrayList<Budget>();
        for(var scope:scopes) {
            String type=scope.get("scope_type").toString();
            if(scope.get("account_id")==null){if(Set.of("ENTERPRISE","SERVICE").contains(type))throw unavailable();continue;}
            String account=scope.get("account_id").toString(),reservation=Objects.toString(scope.get("reservation_state"),null);
            if(reservation==null || decimal(scope,"amount").compareTo(upper)!=0)throw unavailable();
            boolean held=Set.of("RESERVED","UNKNOWN","REVIEW_REQUIRED").contains(state);
            if(held ? decimal(scope,"remaining").compareTo(upper)!=0 : decimal(scope,"remaining").signum()!=0)throw unavailable();
            if("REVIEW_REQUIRED".equals(state) ? !Set.of("RESERVED","UNKNOWN").contains(reservation) : !state.equals(reservation))throw unavailable();
            var entries=store.jdbc().queryForList("select id,event_type,amount from enterprise_ai_ledger_entry where attempt_id=?::uuid and account_id=?::uuid order by id limit 4097",id,account);bounded(entries);
            var reserve=entries.stream().filter(e->"RESERVE".equals(e.get("event_type"))).toList();
            if(reserve.size()!=1 || decimal(reserve.getFirst(),"amount").compareTo(upper)!=0 || entries.size()!=(held?1:2))throw unavailable();
            if(!held) {
                String terminal="SETTLED".equals(state)?"SETTLE":"RELEASE";BigDecimal amount="SETTLED".equals(state)?decimal(attempt,"confirmed_cost"):upper;
                var end=entries.stream().filter(e->terminal.equals(e.get("event_type"))).toList();if(end.size()!=1 || decimal(end.getFirst(),"amount").compareTo(amount)!=0)throw unavailable();
            }
            result.add(new Budget(account,type,scope.get("scope_id").toString(),number(scope,"account_version"),reservation,decimal(scope,"amount").toPlainString(),decimal(scope,"remaining").toPlainString(),entries.stream().map(e->new Ledger(e.get("id").toString(),e.get("event_type").toString(),decimal(e,"amount").toPlainString())).toList()));
        }
        Long retained=store.jdbc().queryForObject("select count(*) from enterprise_ai_reservation where attempt_id=?::uuid",Long.class,id);
        if(retained==null || retained!=result.size())throw unavailable();return result;
    }
    private List<Body> bodies(String attempt,Instant asOf) {
        var manifests=store.jdbc().queryForList("select * from enterprise_ai_body_manifest where attempt_id=?::uuid order by direction",attempt);
        if(manifests.size()!=2 || !Set.of("REQUEST","RESPONSE").equals(new HashSet<>(manifests.stream().map(m->m.get("direction").toString()).toList())))throw unavailable();
        var result=new ArrayList<Body>();
        for(var manifest:manifests) {
            var chunks=store.jdbc().queryForList("""
                select sequence,byte_offset,octet_length(payload) length,terminal,content_hash=encode(sha256(payload),'hex') hash_matches
                from enterprise_ai_body_chunk where manifest_id=?::uuid order by sequence limit 4097
                """,manifest.get("id").toString());bounded(chunks);
            long sequence=0,offset=0;boolean terminal=false;
            for(var chunk:chunks) {
                if(terminal || sequence!=number(chunk,"sequence") || offset!=number(chunk,"byte_offset") || !Boolean.TRUE.equals(chunk.get("hash_matches")))throw unavailable();
                sequence++;offset=Math.addExact(offset,number(chunk,"length"));terminal=Boolean.TRUE.equals(chunk.get("terminal"));
            }
            if(sequence!=number(manifest,"next_sequence") || offset!=number(manifest,"captured_through") || terminal!=Boolean.TRUE.equals(manifest.get("terminal")))throw unavailable();
            String integrity=manifest.get("integrity").toString();if("COMPLETE".equals(integrity)!=terminal && !Set.of("SAVE_FAILED","EXPIRED").contains(integrity))throw unavailable();
            Instant expires=EnterpriseStore.instant(manifest.get("expires_at"));if(!expires.isAfter(asOf))integrity="EXPIRED";
            result.add(new Body(manifest.get("direction").toString(),sequence,offset,terminal,integrity,expires));
        }
        return result;
    }
    private static void bounded(List<?> rows){if(rows.size()>LIMIT)throw unavailable();}
    private static long number(Map<String,Object> row,String field){return EnterpriseStore.number(row.get(field));}
    private static BigDecimal decimal(Map<String,Object> row,String field){return (BigDecimal)row.get(field);}
    private static EnterpriseException unavailable(){return new EnterpriseException("CHECK_ACCOUNTING_SNAPSHOT_UNAVAILABLE",503,"检查账本来源或正文水位无法核对，不能作为零费用或合格证明");}
}

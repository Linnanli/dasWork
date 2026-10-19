package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.execution.TaskExecutionLimitService;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;

/** Shared durable accounting primitives. Callers must establish admission/usage authority first; results never authorize Provider dispatch. */
public final class GatewayAccountingService {
    public enum ScopeType { ENTERPRISE, DEPARTMENT, USER, SERVICE }
    public enum Direction { REQUEST, RESPONSE }
    public record Scope(ScopeType type,String id) { }
    public record Capacity(long limitBytes,long maxRequestBytes,long maxResponseBytes,int maxStreamSeconds,int retentionDays) { }
    public record RecordedRequest(String gatewayId,String exchangeId,String bindingId,long priceRevision,String upperBound,
                                  Instant receivedAt,byte[] body,String payloadHash,long responseBound,long organizationVersion,
                                  Map<String,Object> organizationSnapshot,List<Scope> scopes) {
        public RecordedRequest {body=body==null?null:body.clone();organizationSnapshot=organizationSnapshot==null?null:Map.copyOf(organizationSnapshot);scopes=scopes==null?null:List.copyOf(scopes);}
        @Override public byte[] body(){return body==null?null:body.clone();}
        @Override public String toString(){return "RecordedRequest[exchangeId="+exchangeId+"]";}
    }
    public record Receipt(String requestId,String attemptId,String period,String currency,String upperBound) { }
    public record BodyReceipt(String attemptId,Direction direction,long sequence,long capturedThrough,boolean terminal,String hash) { }
    public record Account(String id,Scope scope,String period,String currency,String limit,String settled,String reserved,long version) { }
    private final EnterpriseStore store;private final AiJson json;private final String currency;private final ZoneId timezone;
    private final GatewayAcceptanceEnvelope acceptance;private final boolean acceptanceRequired;private final GatewayResourceDependencyService resources;private final TaskExecutionLimitService taskLimits;
    public GatewayAccountingService(EnterpriseStore store,AiJson json,String currency,String timezone) {
        this(store,json,currency,timezone,false);
    }
    public GatewayAccountingService(EnterpriseStore store,AiJson json,String currency,String timezone,boolean acceptanceRequired) {
        if(currency==null || !currency.matches("[A-Z]{3}"))throw AiJson.invalid();
        this.store=store;this.json=json;this.currency=currency;this.timezone=ZoneId.of(timezone);
        this.acceptance=new GatewayAcceptanceEnvelope(store,currency);this.acceptanceRequired=acceptanceRequired;this.resources=new GatewayResourceDependencyService(store,json);
        this.taskLimits=new TaskExecutionLimitService(store,"","","");
    }
    /** Trusted deployment policy. No defaults open storage or inference; missing physical/WAL readiness is checked by the admission owner. */
    public void configureCapacity(Capacity input) {
        if(input==null || input.limitBytes()<1 || input.maxRequestBytes()<1 || input.maxResponseBytes()<1 || input.maxStreamSeconds()<1
            || input.maxStreamSeconds()>3600 || input.retentionDays()<1 || input.retentionDays()>365)throw AiJson.invalid();
        store.tx(()-> {control();var rows=store.jdbc().queryForList("select * from enterprise_ai_body_capacity where instance_id=1 for update");
            if(rows.isEmpty())store.jdbc().update("insert into enterprise_ai_body_capacity(instance_id,limit_bytes,max_request_bytes,max_response_bytes,max_stream_seconds,retention_days) values(1,?,?,?,?,?)",
                input.limitBytes(),input.maxRequestBytes(),input.maxResponseBytes(),input.maxStreamSeconds(),input.retentionDays());
            else {var row=rows.getFirst();if(number(row,"occupied_bytes")+number(row,"reserved_bytes")>input.limitBytes())throw denied("BODY_CAPACITY_BELOW_OCCUPIED");
                store.jdbc().update("update enterprise_ai_body_capacity set limit_bytes=?,max_request_bytes=?,max_response_bytes=?,max_stream_seconds=?,retention_days=?,version=version+1 where instance_id=1",
                    input.limitBytes(),input.maxRequestBytes(),input.maxResponseBytes(),input.maxStreamSeconds(),input.retentionDays());}return null;});
    }
    /** Creation backfills frozen scopes for the entire month, including UNKNOWN; all paths share the control lock. */
    public Account configureAccount(Scope scope,String period,String limit,long expectedVersion) {
        scope(scope);period(period);BigDecimal amount=money(limit);if(expectedVersion<0)throw AiJson.invalid();
        return store.tx(()-> {control();var attempts=store.jdbc().queryForList("""
            select a.* from enterprise_ai_attempt a join enterprise_ai_attempt_scope s on s.attempt_id=a.id
            where s.scope_type=? and s.scope_id=? and a.period=? and a.currency=? order by a.id for update of a
            """,scope.type().name(),scope.id(),period,currency);
            var rows=store.jdbc().queryForList("select * from enterprise_ai_budget_account where scope_type=? and scope_id=? and period=? and currency=? for update",scope.type().name(),scope.id(),period,currency);
            if(!rows.isEmpty()) {var row=rows.getFirst();if(number(row,"version")!=expectedVersion)throw denied("BUDGET_VERSION_STALE");
                if(decimal(row,"settled").add(decimal(row,"reserved")).compareTo(amount)>0)throw denied("BUDGET_BELOW_OCCUPIED");
                store.jdbc().update("update enterprise_ai_budget_account set limit_amount=?,version=version+1 where id=?::uuid",amount,row.get("id").toString());return account(row.get("id").toString());}
            if(expectedVersion!=0)throw denied("BUDGET_VERSION_STALE");
            BigDecimal settled=BigDecimal.ZERO,reserved=BigDecimal.ZERO;
            for(var attempt:attempts) {if("SETTLED".equals(attempt.get("accounting_state")))settled=settled.add(decimal(attempt,"confirmed_cost"));else if(held(attempt))reserved=reserved.add(decimal(attempt,"upper_bound"));}
            if(settled.add(reserved).compareTo(amount)>0)throw denied("BUDGET_BELOW_OCCUPIED");String id=uuid();
            store.jdbc().update("insert into enterprise_ai_budget_account(id,scope_type,scope_id,period,currency,limit_amount,settled,reserved) values(?::uuid,?,?,?,?,?,?,?)",
                id,scope.type().name(),scope.id(),period,currency,amount,settled,reserved);
            for(var attempt:attempts) {String attemptId=attempt.get("id").toString();BigDecimal upper=decimal(attempt,"upper_bound");String state=held(attempt)?("UNKNOWN".equals(attempt.get("accounting_state"))?"UNKNOWN":"RESERVED"):attempt.get("accounting_state").toString();
                store.jdbc().update("insert into enterprise_ai_reservation(attempt_id,account_id,amount,remaining,state) values(?::uuid,?::uuid,?,?,?)",attemptId,id,upper,held(attempt)?upper:BigDecimal.ZERO,state);
                ledger(attemptId,id,"RESERVE",upper,"backfill:reserve:"+attemptId,"attempt:"+attemptId);
                if("SETTLED".equals(state))ledger(attemptId,id,"SETTLE",decimal(attempt,"confirmed_cost"),"backfill:settle:"+attemptId,"attempt:"+attemptId);
                else if("RELEASED".equals(state))ledger(attemptId,id,"RELEASE",upper,"backfill:release:"+attemptId,"attempt:"+attemptId);
            }return account(id);});
    }
    /** Used in the already-authorized admission transaction. Requests, scopes, all budgets and request bytes commit together. */
    public Receipt recordReservation(RecordedRequest input) {
        validate(input);BigDecimal upper=money(input.upperBound());String period=YearMonth.from(input.receivedAt().atZone(timezone)).toString();
        String digest=hash(json.write(canonical(Map.ofEntries(Map.entry("gateway",input.gatewayId()),Map.entry("exchange",input.exchangeId()),Map.entry("binding",input.bindingId()),
            Map.entry("price",input.priceRevision()),Map.entry("upper",upper.toPlainString()),Map.entry("received",input.receivedAt().toString()),Map.entry("payload",input.payloadHash()),
            Map.entry("responseBound",input.responseBound()),Map.entry("organizationVersion",input.organizationVersion()),Map.entry("snapshot",input.organizationSnapshot()),Map.entry("scopes",ordered(input.scopes()))))).getBytes(StandardCharsets.UTF_8));
        return store.tx(()-> {control();var previous=store.jdbc().queryForList("select * from enterprise_ai_request where gateway_id=? and exchange_id=?::uuid",input.gatewayId(),input.exchangeId());
            if(!previous.isEmpty()) {if(!digest.equals(previous.getFirst().get("admission_hash")))throw denied("GATEWAY_EXCHANGE_CONFLICT");return receipt(previous.getFirst().get("id").toString());}
            var bindings=store.jdbc().queryForList("""
                select b.*,t.subject_type,t.subject_id from enterprise_ai_binding b join enterprise_ai_generation g using(task_id,generation)
                join enterprise_ai_task t on t.id=b.task_id where b.id=?::uuid and b.state='ACTIVE' and g.state in ('READY','RUNNING') and t.state in ('READY','RUNNING')
                """,input.bindingId());
            if(bindings.size()!=1)throw denied("GATEWAY_BINDING_UNAVAILABLE");var binding=bindings.getFirst();
            taskLimits.requireReservationCommit(binding.get("task_id").toString(),number(binding,"generation"));
            if(!store.jdbc().queryForList("select model_id from enterprise_ai_billing_model_pause where model_id=?",binding.get("model_id")).isEmpty())throw denied("BILLING_MODEL_PAUSED");
            Scope owner=new Scope(ScopeType.valueOf(binding.get("subject_type").toString()),binding.get("subject_id").toString());
            if(!input.scopes().contains(new Scope(ScopeType.ENTERPRISE,"1")) || !input.scopes().contains(owner)
                || input.scopes().stream().filter(s->s.type()==ScopeType.USER || s.type()==ScopeType.SERVICE).count()!=1)throw denied("BILLING_SCOPE_INVALID");
            var prices=store.jdbc().queryForList("select currency from enterprise_ai_price_revision where model_id=? and model_revision=? and revision=?",binding.get("model_id"),binding.get("model_revision"),input.priceRevision());
            if(prices.size()!=1 || !currency.equals(prices.getFirst().get("currency")))throw denied("PRICE_CURRENCY_MISMATCH");
            String envelope=acceptance.reserve(input.gatewayId(),upper,acceptanceRequired);
            var capacity=capacity();long needed=Math.addExact(input.body().length,input.responseBound());
            if(input.body().length>number(capacity,"max_request_bytes") || input.responseBound()>number(capacity,"max_response_bytes")
                || needed>number(capacity,"limit_bytes")-number(capacity,"occupied_bytes")-number(capacity,"reserved_bytes"))throw denied("BODY_CAPACITY_UNAVAILABLE");
            var accounts=new ArrayList<Map<String,Object>>();
            for(var scoped:ordered(input.scopes())) {var rows=store.jdbc().queryForList("select * from enterprise_ai_budget_account where scope_type=? and scope_id=? and period=? and currency=? for update",scoped.type().name(),scoped.id(),period,currency);
                if(rows.isEmpty() && (scoped.type()==ScopeType.ENTERPRISE || scoped.type()==ScopeType.SERVICE))throw denied("BUDGET_NOT_CONFIGURED");
                if(!rows.isEmpty()){var account=rows.getFirst();if(decimal(account,"limit_amount").subtract(decimal(account,"settled")).subtract(decimal(account,"reserved")).compareTo(upper)<0)throw denied("BUDGET_EXCEEDED");accounts.add(account);}}
            String request=uuid(),attempt=uuid();
            store.jdbc().update("insert into enterprise_ai_request(id,gateway_id,exchange_id,task_id,generation,binding_id,purpose,model_id,model_revision,received_at,payload_hash,admission_hash,organization_snapshot) values(?::uuid,?,?::uuid,?::uuid,?,?::uuid,?,?,?,?,?,?,?::jsonb)",
                request,input.gatewayId(),input.exchangeId(),binding.get("task_id").toString(),binding.get("generation"),input.bindingId(),binding.get("purpose"),binding.get("model_id"),binding.get("model_revision"),Timestamp.from(input.receivedAt()),input.payloadHash(),digest,json.write(input.organizationSnapshot()));
            store.jdbc().update("insert into enterprise_ai_attempt(id,request_id,ordinal,model_id,model_revision,price_revision,period,currency,upper_bound) values(?::uuid,?::uuid,1,?,?,?,?,?,?)",attempt,request,binding.get("model_id"),binding.get("model_revision"),input.priceRevision(),period,currency,upper);
            acceptance.record(attempt,input.gatewayId(),envelope);
            for(var scoped:ordered(input.scopes()))store.jdbc().update("insert into enterprise_ai_attempt_scope(attempt_id,scope_type,scope_id,organization_version) values(?::uuid,?,?,?)",attempt,scoped.type().name(),scoped.id(),input.organizationVersion());
            for(var account:accounts) {String accountId=account.get("id").toString();store.jdbc().update("update enterprise_ai_budget_account set reserved=reserved+?,version=version+1 where id=?::uuid",upper,accountId);
                store.jdbc().update("insert into enterprise_ai_reservation(attempt_id,account_id,amount,remaining,state) values(?::uuid,?::uuid,?,?,'RESERVED')",attempt,accountId,upper,upper);ledger(attempt,accountId,"RESERVE",upper,"reserve:"+attempt,"request:"+request);}
            for(Direction direction:Direction.values())store.jdbc().update("insert into enterprise_ai_body_manifest(id,attempt_id,direction,received_at,retention_days,expires_at) values(?::uuid,?::uuid,?,?,?,?)",
                uuid(),attempt,direction.name(),Timestamp.from(input.receivedAt()),number(capacity,"retention_days"),Timestamp.from(input.receivedAt().plusSeconds(number(capacity,"retention_days")*86400)));
            store.jdbc().update("insert into enterprise_ai_capacity_reservation(attempt_id,request_bytes,response_bound,remaining,state) values(?::uuid,?,?,?,'RESERVED')",attempt,input.body().length,input.responseBound(),input.responseBound());
            store.jdbc().update("update enterprise_ai_body_capacity set reserved_bytes=reserved_bytes+?,version=version+1 where instance_id=1",needed);
            append(attempt,Direction.REQUEST,0,0,input.body(),input.payloadHash(),true);resources.reconcileRequest(request);return receipt(request);});
    }
    /** The returned acknowledgement is available only after the transaction has committed. Binary chunks preserve UTF-8 split boundaries. */
    public BodyReceipt append(String attempt,Direction direction,long sequence,long offset,byte[] bytes,String advertisedHash,boolean terminal) {
        AiJson.uuid(attempt);if(direction==null || sequence<0 || offset<0 || bytes==null || bytes.length>4194304 || (bytes.length==0 && !terminal) || !hash(bytes).equals(advertisedHash))throw AiJson.invalid();byte[] payload=bytes.clone();
        return store.tx(()-> {control();attempt(attempt);var rows=store.jdbc().queryForList("select *,expires_at>clock_timestamp() as fresh from enterprise_ai_body_manifest where attempt_id=?::uuid and direction=? for update",attempt,direction.name());
            if(rows.size()!=1)throw denied("BODY_MANIFEST_UNAVAILABLE");var manifest=rows.getFirst();String id=manifest.get("id").toString();
            var prior=store.jdbc().queryForList("select * from enterprise_ai_body_chunk where manifest_id=?::uuid and sequence=?",id,sequence);
            if(!Boolean.TRUE.equals(manifest.get("fresh")))throw denied("BODY_EXPIRED");
            if(!prior.isEmpty()) {var saved=prior.getFirst();if(!advertisedHash.equals(saved.get("content_hash")) || number(saved,"byte_offset")!=offset || !Boolean.valueOf(terminal).equals(saved.get("terminal")) || !MessageDigest.isEqual(payload,(byte[])saved.get("payload")))throw denied("BODY_CHUNK_CONFLICT");
                return new BodyReceipt(attempt,direction,sequence,offset+payload.length,terminal,advertisedHash);}
            if(Boolean.TRUE.equals(manifest.get("terminal")) || !"PARTIAL".equals(manifest.get("integrity")) || sequence!=number(manifest,"next_sequence") || offset!=number(manifest,"captured_through"))throw denied("BODY_SEQUENCE_CONFLICT");
            var reserved=store.jdbc().queryForList("select * from enterprise_ai_capacity_reservation where attempt_id=?::uuid for update",attempt).getFirst();
            long remaining=direction==Direction.REQUEST?number(reserved,"request_bytes"):number(reserved,"remaining");
            if(payload.length>remaining || (direction==Direction.REQUEST && (sequence!=0 || !terminal || payload.length!=remaining)))throw denied("BODY_BOUND_EXCEEDED");
            store.jdbc().update("insert into enterprise_ai_body_chunk(manifest_id,sequence,byte_offset,payload,content_hash,terminal) values(?::uuid,?,?,?,?,?)",id,sequence,offset,payload,advertisedHash,terminal);
            store.jdbc().update("update enterprise_ai_body_manifest set captured_through=captured_through+?,next_sequence=next_sequence+1,terminal=?,integrity=? where id=?::uuid",payload.length,terminal,terminal?"COMPLETE":"PARTIAL",id);
            long release=direction==Direction.RESPONSE && terminal?remaining-payload.length:0;
            store.jdbc().update("update enterprise_ai_body_capacity set reserved_bytes=reserved_bytes-?,occupied_bytes=occupied_bytes+?,version=version+1 where instance_id=1",payload.length+release,payload.length);
            if(direction==Direction.RESPONSE)store.jdbc().update("update enterprise_ai_capacity_reservation set response_saved=response_saved+?,remaining=remaining-?,state=? where attempt_id=?::uuid",payload.length,payload.length+release,terminal?"CAPTURED":"RESERVED",attempt);
            return new BodyReceipt(attempt,direction,sequence,offset+payload.length,terminal,advertisedHash);});
    }
    /** Internal, evidence-verified usage only. This method must never be bound to an HTTP amount field. */
    public String settleVerified(String attempt,String event,String cost,String evidenceRef) {BigDecimal amount=money(cost);return accounting(attempt,event,"SETTLE",amount,evidenceRef);}
    public String markUnknown(String attempt,String event,String evidenceRef) {return accounting(attempt,event,"UNKNOWN",null,evidenceRef);}
    public String rejectBeforeDispatch(String attempt,String event,String evidenceRef) {return accounting(attempt,event,"RELEASE",null,evidenceRef);}
    private String accounting(String attemptId,String event,String action,BigDecimal amount,String evidenceRef) {
        AiJson.uuid(attemptId);AiJson.uuid(event);if(evidenceRef==null || !evidenceRef.matches("[A-Za-z0-9._:/-]{1,128}"))throw AiJson.invalid();
        String digest=hash((action+":"+(amount==null?"":amount.toPlainString())+":"+evidenceRef).getBytes(StandardCharsets.UTF_8));
        return store.tx(()-> {control();var attempt=attempt(attemptId);var prior=store.jdbc().queryForList("select * from enterprise_ai_accounting_event where attempt_id=?::uuid and event_id=?::uuid",attemptId,event);
            if(!prior.isEmpty()){if(!digest.equals(prior.getFirst().get("content_hash")))throw denied("ACCOUNTING_EVENT_CONFLICT");return prior.getFirst().get("result").toString();}
            String result;
            if(action.equals("SETTLE") && "SETTLED".equals(attempt.get("accounting_state")))result=decimal(attempt,"confirmed_cost").compareTo(amount)==0?"SETTLED":"EVIDENCE_CONFLICT";
            else if(action.equals("RELEASE") && "RELEASED".equals(attempt.get("accounting_state")))result="RELEASED";
            else {
                if(!held(attempt) || "REVIEW_REQUIRED".equals(attempt.get("accounting_state")))throw denied("ACCOUNTING_REVIEW_REQUIRED");
                if(action.equals("RELEASE") && !"RESERVED".equals(attempt.get("dispatch_state")))throw denied("DISPATCH_RESULT_UNKNOWN");
                if(!action.equals("RELEASE") && !Set.of("DISPATCHED","UNKNOWN","SUCCEEDED","FAILED","CANCELLED").contains(attempt.get("dispatch_state")))throw denied("ATTEMPT_NOT_DISPATCHED");
                if(action.equals("SETTLE") && amount.compareTo(decimal(attempt,"upper_bound"))>0) {
                    result="REVIEW_REQUIRED";store.jdbc().update("update enterprise_ai_attempt set accounting_state='REVIEW_REQUIRED',version=version+1 where id=?::uuid",attemptId);
                    store.jdbc().update("insert into enterprise_ai_cost_anomaly(attempt_id,event_id,observed_cost,evidence_ref) values(?::uuid,?::uuid,?,?)",attemptId,event,amount,evidenceRef);
                    if(store.jdbc().update("insert into enterprise_ai_billing_model_pause(model_id,first_attempt_id,reason) values(?,?::uuid,'UPPER_BOUND_EXCEEDED') on conflict(model_id) do nothing",attempt.get("model_id"),attemptId)==1)
                        new org.dromara.web.enterprise.model.AiControlService(store.jdbc()).change("BILLING_MODEL_PAUSED","MODEL",number(attempt,"model_id"),number(attempt,"version")+1,true,true);
                }else {
                    result=action.equals("UNKNOWN")?"UNKNOWN":action.equals("SETTLE")?"SETTLED":"RELEASED";
                    var reservations=store.jdbc().queryForList("""
                        select r.*,b.scope_type,b.scope_id from enterprise_ai_reservation r join enterprise_ai_budget_account b on b.id=r.account_id
                        where r.attempt_id=?::uuid order by case b.scope_type when 'ENTERPRISE' then 0 when 'DEPARTMENT' then 1 else 2 end,b.scope_id for update of r,b
                        """,attemptId);
                    for(var reserved:reservations) {String account=reserved.get("account_id").toString();
                        if(action.equals("UNKNOWN"))store.jdbc().update("update enterprise_ai_reservation set state='UNKNOWN' where attempt_id=?::uuid and account_id=?::uuid",attemptId,account);
                        else {store.jdbc().update("update enterprise_ai_budget_account set reserved=reserved-?,settled=settled+?,version=version+1 where id=?::uuid",decimal(reserved,"remaining"),amount==null?BigDecimal.ZERO:amount,account);
                            store.jdbc().update("update enterprise_ai_reservation set remaining=0,state=? where attempt_id=?::uuid and account_id=?::uuid",result,attemptId,account);ledger(attemptId,account,action.equals("SETTLE")?"SETTLE":"RELEASE",action.equals("SETTLE")?amount:decimal(reserved,"remaining"),event,evidenceRef);}}
                    store.jdbc().update("update enterprise_ai_attempt set accounting_state=?,confirmed_cost=?,dispatch_state=case when ?='RELEASED' then 'REJECTED' when ?='UNKNOWN' and dispatch_state not in ('SUCCEEDED','FAILED','CANCELLED') then 'UNKNOWN' else dispatch_state end,version=version+1 where id=?::uuid",result,amount,result,result,attemptId);
                }
            }
            acceptance.reconcile(attemptId);
            resources.reconcileRequest(attempt.get("request_id").toString());
            store.jdbc().update("insert into enterprise_ai_accounting_event(attempt_id,event_id,content_hash,result,evidence_ref) values(?::uuid,?::uuid,?,?,?)",attemptId,event,digest,result,evidenceRef);return result;});
    }
    private void control(){store.lockInstance();if(store.jdbc().queryForList("select instance_id from enterprise_ai_control_state where instance_id=1 for update").size()!=1)throw denied("ACCOUNTING_CONTROL_UNAVAILABLE");}
    private Map<String,Object> capacity(){var rows=store.jdbc().queryForList("select * from enterprise_ai_body_capacity where instance_id=1 for update");if(rows.size()!=1)throw denied("BODY_CAPACITY_NOT_CONFIGURED");return rows.getFirst();}
    private Map<String,Object> attempt(String id){var rows=store.jdbc().queryForList("select * from enterprise_ai_attempt where id=?::uuid for update",id);if(rows.size()!=1)throw denied("ATTEMPT_NOT_FOUND");return rows.getFirst();}
    private Receipt receipt(String request){var row=store.jdbc().queryForList("select * from enterprise_ai_attempt where request_id=?::uuid and ordinal=1",request).getFirst();return new Receipt(request,row.get("id").toString(),row.get("period").toString(),row.get("currency").toString(),decimal(row,"upper_bound").toPlainString());}
    private Account account(String id){var row=store.jdbc().queryForList("select * from enterprise_ai_budget_account where id=?::uuid",id).getFirst();return new Account(id,new Scope(ScopeType.valueOf(row.get("scope_type").toString()),row.get("scope_id").toString()),row.get("period").toString(),row.get("currency").toString(),decimal(row,"limit_amount").toPlainString(),decimal(row,"settled").toPlainString(),decimal(row,"reserved").toPlainString(),number(row,"version"));}
    private void ledger(String attempt,String account,String type,BigDecimal amount,String event,String evidence){store.jdbc().update("insert into enterprise_ai_ledger_entry(id,attempt_id,account_id,event_type,amount,event_id,evidence_ref) values(?::uuid,?::uuid,?::uuid,?,?,?,?)",uuid(),attempt,account,type,amount,event,evidence);}
    private static boolean held(Map<String,Object> row){return Set.of("RESERVED","UNKNOWN","REVIEW_REQUIRED").contains(row.get("accounting_state"));}
    private static long number(Map<String,Object> row,String field){return EnterpriseStore.number(row.get(field));}
    private static BigDecimal decimal(Map<String,Object> row,String field){return (BigDecimal)row.get(field);}
    private static String uuid(){return UUID.randomUUID().toString();}
    public static String hash(byte[] bytes){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));}catch(Exception failure){throw new IllegalStateException(failure);}}
    private static BigDecimal money(String input){return GatewayPricing.money(input);}
    private static void period(String period){try{if(period==null || !period.matches("[0-9]{4}-(0[1-9]|1[0-2])"))throw AiJson.invalid();YearMonth.parse(period);}catch(Exception failure){throw AiJson.invalid();}}
    private static Object canonical(Object value){if(value instanceof Map<?,?> map){var ordered=new TreeMap<String,Object>();map.forEach((key,item)->ordered.put(key.toString(),canonical(item)));return ordered;}if(value instanceof List<?> values)return values.stream().map(GatewayAccountingService::canonical).toList();return value;}
    private static void scope(Scope scope){if(scope==null || scope.type()==null || scope.id()==null || !scope.id().matches("[A-Za-z0-9._:-]{1,64}"))throw AiJson.invalid();}
    private static List<Scope> ordered(List<Scope> scopes){return scopes.stream().sorted(Comparator.comparing(Scope::type).thenComparing(Scope::id)).toList();}
    private static void validate(RecordedRequest input){if(input==null || input.gatewayId()==null || !input.gatewayId().matches("[A-Za-z0-9._-]{1,64}") || input.priceRevision()<1 || input.receivedAt()==null
        || input.body()==null || input.body().length>4194304 || !hash(input.body()).equals(input.payloadHash()) || input.responseBound()<1 || input.organizationVersion()<1 || input.organizationSnapshot()==null
        || input.scopes()==null || input.scopes().isEmpty() || input.scopes().size()>128 || input.scopes().stream().distinct().count()!=input.scopes().size())throw AiJson.invalid();AiJson.uuid(input.exchangeId());AiJson.uuid(input.bindingId());input.scopes().forEach(GatewayAccountingService::scope);}
    private static EnterpriseException denied(String code){return new EnterpriseException(code,409,"费用或正文事实不能按当前条件提交");}
}

package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.math.BigDecimal;
import java.util.*;

/** Host-only cumulative acceptance policy. Its amounts are a projection of the shared attempts, never a separate billing ledger. */
public final class GatewayAcceptanceEnvelope {
    public record Summary(String id,String authorizationScope,String currency,String limit,String settled,String reserved,long version) { }
    private final EnterpriseStore store;private final String currency;
    public GatewayAcceptanceEnvelope(EnterpriseStore store,String currency){this.store=store;this.currency=currency;}

    /** Immutable authorization; replaying startup or changing the month cannot reset it. New gateways backfill all their history. */
    public Summary configure(String id,String authorizationScope,String limit,List<String> gateways) {
        identifier(id);if(authorizationScope==null || !authorizationScope.matches("[A-Za-z0-9._:-]{1,128}") || gateways==null
            || gateways.isEmpty() || gateways.size()>128 || gateways.stream().distinct().count()!=gateways.size())throw AiJson.invalid();
        gateways.forEach(GatewayAcceptanceEnvelope::identifier);BigDecimal amount=GatewayPricing.money(limit);
        return store.tx(()-> {control();var existing=store.jdbc().queryForList("select * from enterprise_ai_acceptance_envelope where id=? for update",id);
            if(existing.isEmpty()) {store.jdbc().update("insert into enterprise_ai_acceptance_envelope(id,authorization_scope,currency,limit_amount) values(?,?,?,?)",id,authorizationScope,currency,amount);
                event(id,"ENVELOPE_CONFIGURED",null);
            }else {var row=existing.getFirst();if(!authorizationScope.equals(row.get("authorization_scope")) || !currency.equals(row.get("currency"))
                || amount.compareTo((BigDecimal)row.get("limit_amount"))!=0)throw denied("ACCEPTANCE_AUTHORIZATION_CONFLICT");}
            for(String gateway:gateways.stream().sorted().toList()) {
                if(store.jdbc().queryForList("select gateway_id from enterprise_ai_gateway_service_identity where gateway_id=? and state='LIVE'",gateway).size()!=1)throw denied("ACCEPTANCE_GATEWAY_UNAVAILABLE");
                var membership=store.jdbc().queryForList("select envelope_id from enterprise_ai_acceptance_gateway where gateway_id=?",gateway);
                if(!membership.isEmpty()) {if(!id.equals(membership.getFirst().get("envelope_id")))throw denied("ACCEPTANCE_GATEWAY_ALREADY_ENROLLED");continue;}
                if(!store.jdbc().queryForList("select a.id from enterprise_ai_attempt a join enterprise_ai_request r on r.id=a.request_id where r.gateway_id=? and a.currency<>?",gateway,currency).isEmpty())throw denied("ACCEPTANCE_CURRENCY_MISMATCH");
                store.jdbc().update("insert into enterprise_ai_acceptance_gateway(gateway_id,envelope_id) values(?,?)",gateway,id);
                store.jdbc().update("insert into enterprise_ai_acceptance_attempt(attempt_id,gateway_id,envelope_id) select a.id,?,? from enterprise_ai_attempt a join enterprise_ai_request r on r.id=a.request_id where r.gateway_id=?",gateway,id,gateway);
                event(id,"GATEWAY_ENROLLED",gateway);
            }
            refresh(id);return summary(id);});
    }
    /** Called under the shared accounting control lock BEFORE any request, budget or body record is inserted. */
    String reserve(String gateway,BigDecimal upper,boolean required) {
        var rows=store.jdbc().queryForList("select e.* from enterprise_ai_acceptance_gateway g join enterprise_ai_acceptance_envelope e on e.id=g.envelope_id where g.gateway_id=? for update of e",gateway);
        if(rows.isEmpty()){if(required)throw denied("ACCEPTANCE_ENVELOPE_NOT_CONFIGURED");return null;}
        var row=rows.getFirst();if(!currency.equals(row.get("currency")))throw denied("ACCEPTANCE_CURRENCY_MISMATCH");
        if(((BigDecimal)row.get("limit_amount")).subtract((BigDecimal)row.get("settled")).subtract((BigDecimal)row.get("reserved")).compareTo(upper)<0)throw denied("ACCEPTANCE_LIMIT_EXCEEDED");
        return row.get("id").toString();
    }
    void record(String attempt,String gateway,String envelope){if(envelope!=null){store.jdbc().update("insert into enterprise_ai_acceptance_attempt(attempt_id,gateway_id,envelope_id) values(?::uuid,?,?)",attempt,gateway,envelope);refresh(envelope);}}
    void reconcile(String attempt){var rows=store.jdbc().queryForList("select envelope_id from enterprise_ai_acceptance_attempt where attempt_id=?::uuid",attempt);if(!rows.isEmpty())refresh(rows.getFirst().get("envelope_id").toString());}
    private void refresh(String id) {
        var totals=store.jdbc().queryForList("""
            select coalesce(sum(a.confirmed_cost) filter(where a.accounting_state='SETTLED'),0) as settled,
                coalesce(sum(a.upper_bound) filter(where a.accounting_state in ('RESERVED','UNKNOWN','REVIEW_REQUIRED')),0) as reserved
            from enterprise_ai_acceptance_attempt x join enterprise_ai_attempt a on a.id=x.attempt_id where x.envelope_id=?
            """,id).getFirst();
        var limit=store.jdbc().queryForObject("select limit_amount from enterprise_ai_acceptance_envelope where id=? for update",BigDecimal.class,id);
        if(((BigDecimal)totals.get("settled")).add((BigDecimal)totals.get("reserved")).compareTo(limit)>0)throw denied("ACCEPTANCE_LIMIT_BELOW_OCCUPIED");
        store.jdbc().update("update enterprise_ai_acceptance_envelope set settled=?,reserved=?,version=version+1 where id=?",totals.get("settled"),totals.get("reserved"),id);
    }
    private Summary summary(String id){var r=store.jdbc().queryForList("select * from enterprise_ai_acceptance_envelope where id=?",id).getFirst();return new Summary(id,r.get("authorization_scope").toString(),r.get("currency").toString(),r.get("limit_amount").toString(),r.get("settled").toString(),r.get("reserved").toString(),EnterpriseStore.number(r.get("version")));}
    private void control(){store.lockInstance();if(store.jdbc().queryForList("select instance_id from enterprise_ai_control_state where instance_id=1 for update").size()!=1)throw denied("ACCOUNTING_CONTROL_UNAVAILABLE");}
    private void event(String id,String type,String gateway){store.jdbc().update("insert into enterprise_ai_acceptance_event(id,envelope_id,event_type,gateway_id) values(?::uuid,?,?,?)",UUID.randomUUID().toString(),id,type,gateway);}
    private static void identifier(String id){if(id==null || !id.matches("[A-Za-z0-9._-]{1,64}"))throw AiJson.invalid();}
    private static EnterpriseException denied(String code){return new EnterpriseException(code,409,"累计验收费用授权不可用或额度不足");}
}

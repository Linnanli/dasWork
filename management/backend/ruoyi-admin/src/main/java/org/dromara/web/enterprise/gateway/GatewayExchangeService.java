package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.util.*;
import static org.dromara.web.enterprise.gateway.GatewayAccountingService.*;

/** Service-scoped durable body and recovery access. Neither operation issues or replays a Provider permission. */
public final class GatewayExchangeService {
    public record BodyStatus(Direction direction,long nextSequence,long capturedThrough,boolean terminal,String integrity,String expiresAt){ }
    public record Recovery(String attemptId,String requestId,String dispatchState,String accountingState,long version,List<BodyStatus> bodies){
        public Recovery{bodies=List.copyOf(bodies);}
    }
    private final EnterpriseStore store;private final GatewayServiceIdentity identities;private final GatewayAccountingService accounting;private final GatewayPricedAccountingService priced;
    public GatewayExchangeService(EnterpriseStore store,GatewayServiceIdentity identities,GatewayAccountingService accounting,GatewayPricedAccountingService priced){this.store=store;this.identities=identities;this.accounting=accounting;this.priced=priced;}
    public GatewayPricedAccountingService.UsageReceipt usage(GatewayServiceIdentity.Principal principal,String attempt,String event,String providerRequestId,GatewayPricedAccountingService.SourceReference source) {
        AiJson.uuid(attempt);return store.tx(()->{control();identities.require(principal);owned(principal,attempt);return priced.usage(attempt,event,providerRequestId,source);});
    }
    public BodyReceipt append(GatewayServiceIdentity.Principal principal,String attempt,Direction direction,long sequence,long offset,byte[] bytes,String hash,boolean terminal) {
        AiJson.uuid(attempt);
        return store.tx(()-> {control();identities.require(principal);owned(principal,attempt);return accounting.append(attempt,direction,sequence,offset,bytes,hash,terminal);});
    }
    public Recovery recovery(GatewayServiceIdentity.Principal principal,String attempt) {
        AiJson.uuid(attempt);
        return store.tx(()-> {control();identities.require(principal);var row=owned(principal,attempt);
            var bodies=store.jdbc().queryForList("select * from enterprise_ai_body_manifest where attempt_id=?::uuid order by direction",attempt).stream().map(body->new BodyStatus(
                Direction.valueOf(body.get("direction").toString()),number(body,"next_sequence"),number(body,"captured_through"),Boolean.TRUE.equals(body.get("terminal")),body.get("integrity").toString(),((java.sql.Timestamp)body.get("expires_at")).toInstant().toString())).toList();
            return new Recovery(attempt,row.get("request_id").toString(),row.get("dispatch_state").toString(),row.get("accounting_state").toString(),number(row,"version"),bodies);});
    }
    private Map<String,Object> owned(GatewayServiceIdentity.Principal principal,String attempt) {
        var rows=store.jdbc().queryForList("select a.* from enterprise_ai_attempt a join enterprise_ai_request r on r.id=a.request_id where a.id=?::uuid and r.gateway_id=? for update of a",attempt,principal.gatewayId());
        if(rows.size()!=1)throw new EnterpriseException("GATEWAY_ATTEMPT_UNAVAILABLE",404,"网关请求记录不存在或不属于此实例");return rows.getFirst();
    }
    private void control(){store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");}
    private static long number(Map<String,Object> row,String key){return ((Number)row.get(key)).longValue();}
}

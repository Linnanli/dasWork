package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogContracts.*;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.GatewayAccountingService.*;

/** Server-owned price selection and evidence accounting. Its caller still owns admission, runtime/bound qualification and actual dispatch. */
public final class GatewayPricedAccountingService {
    public enum WireProfile { CHAT_JSON,CHAT_SSE,RESPONSES_JSON,RESPONSES_SSE }
    public record PricedRequest(String gatewayId,String exchangeId,String bindingId,long priceRevision,WireProfile wireProfile,
        Instant receivedAt,byte[] body,String payloadHash,long responseBound,long organizationVersion,Map<String,Object> organizationSnapshot,List<Scope> scopes) {
        public PricedRequest {body=body==null?null:body.clone();organizationSnapshot=organizationSnapshot==null?null:Map.copyOf(organizationSnapshot);scopes=scopes==null?null:List.copyOf(scopes);}
        @Override public byte[] body(){return body==null?null:body.clone();}
        @Override public String toString(){return "PricedRequest[exchangeId="+exchangeId+"]";}
    }
    public record SourceReference(String responseHash,Long terminalSequence,Long capturedThrough) { }
    public record UsageReceipt(String attemptId,String eventId,String result,String costSource,String observedCost,String currency,String providerBillingEvidence) { }
    private record Price(PriceView value,String hash,RevisionView mapping) { }
    private static final int MAX_RESPONSE_BYTES=16*1024*1024;
    private final EnterpriseStore store;private final AiJson json;private final GatewayAccountingService accounting;private final String currency;
    public GatewayPricedAccountingService(EnterpriseStore store,AiJson json,GatewayAccountingService accounting,String currency){this.store=store;this.json=json;this.accounting=accounting;this.currency=currency;}

    /** Selects the original PG price; callers cannot submit amounts or a smaller prompt-only bound. No dispatch permission is returned. */
    public Receipt record(PricedRequest input) {
        if(input==null || input.wireProfile()==null || input.responseBound()<1 || input.responseBound()>MAX_RESPONSE_BYTES)throw AiJson.invalid();AiJson.uuid(input.bindingId());
        return store.tx(()-> {control();var binding=store.jdbc().queryForList("select model_id,model_revision from enterprise_ai_binding where id=?::uuid",input.bindingId());
            if(binding.size()!=1)throw denied("GATEWAY_BINDING_UNAVAILABLE");var bound=binding.getFirst();Price price=price(number(bound,"model_id"),number(bound,"model_revision"),input.priceRevision());
            var mapping=price.mapping();var endpoint=store.jdbc().queryForList("select endpoint,protocol_profile_id from enterprise_ai_provider_config_revision where provider_id=? and revision=?",Long.valueOf(mapping.providerId()),Long.valueOf(mapping.providerConfigVersion()));
            if(endpoint.size()!=1 || !Set.of("https://api.deepseek.com","https://api.deepseek.com/v1").contains(endpoint.getFirst().get("endpoint"))
                || !"OPENAI_CHAT_COMPLETIONS_V1".equals(endpoint.getFirst().get("protocol_profile_id")) || !"deepseek-flash".equals(mapping.upstreamModel()))throw denied("USAGE_PROFILE_UNSUPPORTED");
            if(mapping.contextTokens()==null || mapping.contextTokens()<1 || mapping.maxOutputTokens()==null || mapping.maxOutputTokens()<1 || mapping.missingFields()==null || !mapping.missingFields().isEmpty())throw denied("PRICE_BOUND_UNAVAILABLE");
            String upper=GatewayPricing.upperBound(price.value(),currency,input.receivedAt(),mapping.contextTokens(),mapping.maxOutputTokens());
            var prior=store.jdbc().queryForList("select p.* from enterprise_ai_request r join enterprise_ai_attempt a on a.request_id=r.id left join enterprise_ai_attempt_pricing p on p.attempt_id=a.id where r.gateway_id=? and r.exchange_id=?::uuid and a.ordinal=1",input.gatewayId(),input.exchangeId());
            if(!prior.isEmpty() && (prior.getFirst().get("attempt_id")==null || !input.wireProfile().name().equals(prior.getFirst().get("wire_profile"))))throw denied("GATEWAY_PRICE_CONTEXT_CONFLICT");
            var receipt=accounting.recordReservation(new RecordedRequest(input.gatewayId(),input.exchangeId(),input.bindingId(),input.priceRevision(),upper,input.receivedAt(),input.body(),input.payloadHash(),input.responseBound(),input.organizationVersion(),input.organizationSnapshot(),input.scopes()));
            if(prior.isEmpty())store.jdbc().update("""
                insert into enterprise_ai_attempt_pricing(attempt_id,price_snapshot_hash,config_digest,wire_profile,usage_profile,upstream_model,input_bound,output_bound,quantity_profile,rounding_profile)
                values(?::uuid,?,?,?,?,?,?,?,'INPUT_EXCLUDES_CACHE_READ_V1','PRICE_V1')
                """,receipt.attemptId(),price.hash(),mapping.configDigest(),input.wireProfile().name(),usageProfile(input.wireProfile()),mapping.upstreamModel(),mapping.contextTokens(),mapping.maxOutputTokens());
            return receipt;});
    }
    /** Requires an authenticated attempt owner outside this internal method; uses only the exact persisted terminal response. */
    UsageReceipt usage(String attemptId,String eventId,String providerRequestId,SourceReference source) {
        AiJson.uuid(attemptId);AiJson.uuid(eventId);if(providerRequestId==null || !providerRequestId.matches("[A-Za-z0-9._:-]{1,128}") || source==null || source.responseHash()==null
            || !source.responseHash().matches("[0-9a-f]{64}") || source.terminalSequence()==null || source.terminalSequence()<0 || source.capturedThrough()==null || source.capturedThrough()<0)throw AiJson.invalid();
        String digest=hash((providerRequestId+":"+source.responseHash()+":"+source.terminalSequence()+":"+source.capturedThrough()).getBytes(StandardCharsets.UTF_8));
        return store.tx(()-> {control();var previous=store.jdbc().queryForList("select * from enterprise_ai_usage_evidence where attempt_id=?::uuid and event_id=?::uuid",attemptId,eventId);
            if(!previous.isEmpty()){if(!digest.equals(previous.getFirst().get("content_hash")))throw denied("USAGE_EVENT_CONFLICT");return receipt(previous.getFirst());}
            var attempts=store.jdbc().queryForList("select a.*,r.received_at from enterprise_ai_attempt a join enterprise_ai_request r on r.id=a.request_id where a.id=?::uuid for update of a",attemptId);
            if(attempts.size()!=1)throw denied("ATTEMPT_NOT_FOUND");var attempt=attempts.getFirst();var contexts=store.jdbc().queryForList("select * from enterprise_ai_attempt_pricing where attempt_id=?::uuid",attemptId);
            if(contexts.size()!=1)throw denied("GATEWAY_PRICE_CONTEXT_UNAVAILABLE");var context=contexts.getFirst();Price price=price(number(attempt,"model_id"),number(attempt,"model_revision"),number(attempt,"price_revision"));
            if(!price.hash().equals(context.get("price_snapshot_hash")) || !price.mapping().configDigest().equals(context.get("config_digest")))throw denied("GATEWAY_PRICE_CONTEXT_CONFLICT");
            var bodies=store.jdbc().queryForList("select *,expires_at>clock_timestamp() as fresh from enterprise_ai_body_manifest where attempt_id=?::uuid and direction='RESPONSE' for update",attemptId);
            if(bodies.size()!=1)throw denied("USAGE_SOURCE_UNAVAILABLE");var body=bodies.getFirst();
            if(!Boolean.TRUE.equals(body.get("fresh")) || !Boolean.TRUE.equals(body.get("terminal")) || !"COMPLETE".equals(body.get("integrity"))
                || number(body,"next_sequence")-1!=source.terminalSequence() || number(body,"captured_through")!=source.capturedThrough() || source.capturedThrough()>MAX_RESPONSE_BYTES)throw denied("USAGE_SOURCE_UNAVAILABLE");
            var chunks=store.jdbc().queryForList("select payload from enterprise_ai_body_chunk where manifest_id=?::uuid order by sequence",byte[].class,body.get("id").toString());
            var bytes=new java.io.ByteArrayOutputStream();for(byte[] chunk:chunks)bytes.writeBytes(chunk);byte[] raw=bytes.toByteArray();
            if(raw.length!=source.capturedThrough() || !hash(raw).equals(source.responseHash()))throw denied("USAGE_SOURCE_MISMATCH");
            String observed=null,normalized=null,reason=null,result;String evidence="response:"+source.responseHash();
            try {var usage=GatewayProviderUsage.read(json,WireProfile.valueOf(context.get("wire_profile").toString()),raw,providerRequestId,context.get("upstream_model").toString());
                observed=GatewayPricing.price(price.value(),currency,EnterpriseStore.instant(attempt.get("received_at")),usage);normalized=json.write(usage);
            }catch(EnterpriseException failure){if(!Set.of("USAGE_INCOMPLETE","PROVIDER_RESPONSE_MISMATCH","PROVIDER_TERMINAL_UNAVAILABLE").contains(failure.code()))throw failure;reason=failure.code();}
            result=observed==null?accounting.markUnknown(attemptId,eventId,evidence):accounting.settleVerified(attemptId,eventId,observed,evidence);
            store.jdbc().update("""
                insert into enterprise_ai_usage_evidence(attempt_id,event_id,content_hash,provider_request_id,response_hash,terminal_sequence,captured_through,normalized_usage,observed_cost,cost_source,result,reason)
                values(?::uuid,?::uuid,?,?,?,?,?,?::jsonb,?,?,?,?)
                """,attemptId,eventId,digest,providerRequestId,source.responseHash(),source.terminalSequence(),source.capturedThrough(),normalized,observed==null?null:new BigDecimal(observed),observed==null?"UNKNOWN":"USAGE_PRICED",result,reason);
            return new UsageReceipt(attemptId,eventId,result,observed==null?"UNKNOWN":"USAGE_PRICED",observed,currency,"UNVERIFIED");});
    }
    private Price price(long model,long revision,long priceRevision) {
        var rows=store.jdbc().queryForList("""
            select p.*,m.snapshot as mapping,m.config_digest from enterprise_ai_price_revision p join enterprise_ai_model_revision m on m.model_id=p.model_id and m.revision=p.model_revision
            where p.model_id=? and p.model_revision=? and p.revision=?
            """,model,revision,priceRevision);if(rows.size()!=1)throw denied("GATEWAY_PRICE_CONTEXT_UNAVAILABLE");var row=rows.getFirst();
        PriceView value;RevisionView mapping;try{value=json.read(row.get("snapshot").toString(),PriceView.class);mapping=json.read(row.get("mapping").toString(),RevisionView.class);}catch(EnterpriseException failure){throw denied("GATEWAY_PRICE_CONTEXT_UNAVAILABLE");}
        if(!String.valueOf(model).equals(mapping.modelId()) || !String.valueOf(revision).equals(mapping.revision()) || !Objects.equals(mapping.configDigest(),row.get("config_digest"))
            || !String.valueOf(priceRevision).equals(value.revision()) || !String.valueOf(revision).equals(value.modelRevision()) || !String.valueOf(row.get("id")).equals(value.id())
            || !currency.equals(row.get("currency")) || !currency.equals(value.currency()) || !Objects.equals(value.effectiveAt(),EnterpriseStore.instant(row.get("effective_at")).toString()))throw denied("GATEWAY_PRICE_CONTEXT_CONFLICT");
        verifyPriceRows(model,priceRevision,value);
        return new Price(value,hash(row.get("snapshot").toString().getBytes(StandardCharsets.UTF_8)),mapping);
    }
    private void verifyPriceRows(long model,long revision,PriceView price){
        var items=store.jdbc().queryForList("select * from enterprise_ai_price_item where model_id=? and price_revision=?",model,revision);
        if(price.items()==null || items.size()!=price.items().size())throw denied("GATEWAY_PRICE_CONTEXT_CONFLICT");
        for(var item:price.items()){
            var rows=items.stream().filter(row->Objects.equals(item.code(),row.get("code"))).toList();if(rows.size()!=1)throw denied("GATEWAY_PRICE_CONTEXT_CONFLICT");var row=rows.getFirst();
            if(item.applicability()==null || !item.applicability().name().equals(row.get("applicability")) || !Objects.equals(item.unit(),row.get("unit"))
                || !Objects.equals(item.unitSize(),row.get("unit_size")) || !Objects.equals(item.notApplicableReason(),row.get("not_applicable_reason")))throw denied("GATEWAY_PRICE_CONTEXT_CONFLICT");
            try{if(item.unitPrice()==null?row.get("unit_price")!=null:row.get("unit_price")==null || new BigDecimal(item.unitPrice()).compareTo((BigDecimal)row.get("unit_price"))!=0)throw denied("GATEWAY_PRICE_CONTEXT_CONFLICT");}
            catch(NumberFormatException failure){throw denied("GATEWAY_PRICE_CONTEXT_CONFLICT");}
        }
        var sources=store.jdbc().queryForList("select s.* from enterprise_ai_price_source_ref r join enterprise_ai_price_source s on s.id=r.source_id and s.model_id=r.model_id where r.model_id=? and r.price_revision=? order by r.ordinal",model,revision);
        if(price.sourceRefs()==null || sources.size()!=price.sourceRefs().size())throw denied("GATEWAY_PRICE_CONTEXT_CONFLICT");
        for(int i=0;i<sources.size();i++){var row=sources.get(i);var source=price.sourceRefs().get(i);
            if(!row.get("id").toString().equals(source.sourceId()) || !Objects.equals(row.get("title"),source.title()) || !Objects.equals(row.get("source_text"),source.text())
                || !Objects.equals(row.get("source_url"),source.sourceUrl()) || !Objects.equals(row.get("digest"),source.digest())
                || !Objects.equals(EnterpriseStore.instant(row.get("captured_at")),Instant.parse(source.capturedAt())))throw denied("GATEWAY_PRICE_CONTEXT_CONFLICT");
        }
    }
    private UsageReceipt receipt(Map<String,Object> row){return new UsageReceipt(row.get("attempt_id").toString(),row.get("event_id").toString(),row.get("result").toString(),row.get("cost_source").toString(),row.get("observed_cost")==null?null:((BigDecimal)row.get("observed_cost")).setScale(12).toPlainString(),currency,row.get("provider_billing_evidence").toString());}
    private void control(){store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");}
    private static String usageProfile(WireProfile wire){return wire==WireProfile.CHAT_JSON || wire==WireProfile.CHAT_SSE?GatewayPricing.CHAT:GatewayPricing.RESPONSES;}
    private static long number(Map<String,Object> row,String key){return EnterpriseStore.number(row.get(key));}
    private static EnterpriseException denied(String code){return new EnterpriseException(code,409,"原请求的冻结价格或可靠费用证据尚不可核对");}
}

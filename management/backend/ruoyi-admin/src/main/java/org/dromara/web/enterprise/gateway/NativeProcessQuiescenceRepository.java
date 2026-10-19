package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.*;

/** Internal control-plane journal for a known process. Its intent consumes one send opportunity and grants no user authority.
 * These records do not enumerate a fleet, authorize model retirement, or prove Provider/accounting completion. */
public final class NativeProcessQuiescenceRepository {
    public record Intent(String id,String channelDigest,String processId,String quiesceId,Instant recordedAt) { }
    public record Reservation(Intent intent,boolean sendOnce) { }
    public record Fact(String kind,NativeProcessApiAdapter.Observation observation,Instant recordedAt) { }
    public record Journal(Intent intent,List<Fact> facts) { }
    private final EnterpriseStore store;
    public NativeProcessQuiescenceRepository(EnterpriseStore store){this.store=Objects.requireNonNull(store);}
    /** Returns a send opportunity only after this independent transaction has committed. Existing records never send again. */
    public Reservation reserve(String channel,NativeProcessApiAdapter.Observation observed){
        independent();digest(channel);validate(observed);
        return store.tx(()->{
            store.lockInstance();
            var rows=store.jdbc().queryForList("select * from enterprise_ai_native_process_quiesce where process_id=?::uuid",observed.processId());
            if(!rows.isEmpty())return new Reservation(intent(rows.getFirst()),false);
            if(!"ACCEPTING".equals(observed.state()) || observed.quiesceId()!=null)throw unavailable();
            String id=UUID.randomUUID().toString(),quiesce=UUID.randomUUID().toString();
            store.jdbc().update("insert into enterprise_ai_native_process_quiesce(id,channel_digest,process_id,quiesce_id) values(?::uuid,?,?::uuid,?::uuid)",id,channel,observed.processId(),quiesce);
            return new Reservation(intent(row(id)),true);
        });
    }
    /** Retains only the matching original write response. Read observations never create or replace this ACK. */
    public void acknowledge(String id,NativeProcessApiAdapter.Observation observation){record(id,"ACK",observation);}
    /** A fresh read may show ACCEPTING, stopped or uncertain; it does not restore a write opportunity. */
    public void observe(String id,NativeProcessApiAdapter.Observation observation){record(id,"OBSERVATION",observation);}
    public void unknown(String id){record(id,"UNKNOWN",null);}
    public Journal get(String id){
        String original=AiJson.uuid(id).toString();
        return store.tx(()->{
            var value=intent(row(original));
            var facts=store.jdbc().queryForList("select * from enterprise_ai_native_process_quiesce_fact where intent_id=?::uuid order by recorded_at,id",original).stream().map(this::fact).toList();
            return new Journal(value,facts);
        });
    }
    private void record(String id,String kind,NativeProcessApiAdapter.Observation observed){
        independent();String original=AiJson.uuid(id).toString();if(observed!=null)validate(observed);
        store.tx(()->{
            store.lockInstance();var source=intent(row(original));
            if(observed!=null && (!source.processId().equals(observed.processId())
                || observed.quiesceId()!=null && !source.quiesceId().equals(observed.quiesceId())
                || "ACK".equals(kind) && !"QUIESCING".equals(observed.state())))throw unavailable();
            String conflict="ACK".equals(kind)?" on conflict(intent_id) where kind='ACK' do nothing":"";
            store.jdbc().update("""
                insert into enterprise_ai_native_process_quiesce_fact(id,intent_id,kind,scope,observed_process_id,observed_quiesce_id,
                    native_state,active_handlers,uncertain_handlers,handler_drained,observed_at)
                values(?::uuid,?::uuid,?,'PROCESS_LOCAL_HANDLERS',?::uuid,?::uuid,?,?,?,?,?)
                """+conflict,UUID.randomUUID().toString(),original,kind,observed==null?null:observed.processId(),observed==null?null:observed.quiesceId(),
                observed==null?null:observed.state(),observed==null?null:observed.activeNativeHandlers(),observed==null?null:observed.uncertainNativeHandlers(),
                observed==null?null:observed.handlerDrained(),observed==null?null:java.sql.Timestamp.from(observed.observedAt()));
            return null;
        });
    }
    private Fact fact(Map<String,Object> row){
        NativeProcessApiAdapter.Observation observed=null;
        if(!"UNKNOWN".equals(row.get("kind")))observed=new NativeProcessApiAdapter.Observation(row.get("observed_process_id").toString(),row.get("native_state").toString(),
            row.get("observed_quiesce_id")==null?null:row.get("observed_quiesce_id").toString(),EnterpriseStore.number(row.get("active_handlers")),EnterpriseStore.number(row.get("uncertain_handlers")),
            (Boolean)row.get("handler_drained"),EnterpriseStore.instant(row.get("observed_at")));
        return new Fact(row.get("kind").toString(),observed,EnterpriseStore.instant(row.get("recorded_at")));
    }
    private Map<String,Object> row(String id){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_process_quiesce where id=?::uuid",id);if(rows.size()!=1)throw unavailable();return rows.getFirst();
    }
    private static Intent intent(Map<String,Object> row){return new Intent(row.get("id").toString(),row.get("channel_digest").toString(),row.get("process_id").toString(),row.get("quiesce_id").toString(),EnterpriseStore.instant(row.get("recorded_at")));}
    private static void validate(NativeProcessApiAdapter.Observation value){
        if(value==null)throw unavailable();AiJson.uuid(value.processId());if(value.quiesceId()!=null)AiJson.uuid(value.quiesceId());
        if(value.observedAt()==null || value.state()==null || value.activeNativeHandlers()<0 || value.uncertainNativeHandlers()<0
            || !Set.of("STARTING","ACCEPTING","QUIESCING","STOPPED","FAILED").contains(value.state())
            || "ACCEPTING".equals(value.state()) && value.quiesceId()!=null || "QUIESCING".equals(value.state()) && value.quiesceId()==null
            || value.handlerDrained()!=("QUIESCING".equals(value.state()) && value.activeNativeHandlers()==0 && value.uncertainNativeHandlers()==0))throw unavailable();
    }
    private static void digest(String value){if(value==null || !value.matches("[0-9a-f]{64}"))throw unavailable();}
    private static void independent(){if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("原生停流发送记录和事实必须独立提交");}
    static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_PROCESS_QUIESCE_UNVERIFIED",503,"原生进程停流意图或结果待核对");}
}

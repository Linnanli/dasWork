package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Repository;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeV1AdminAdapter.TeamModelAccessObservation;

/** Original Team writes retain ownership across observer expiry, source changes and process restarts. */
@Repository @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class NativeModelPermissionSyncRepository {
    public record Work(String id,String token) { }
    public record Plan(String id,String batchId,String departmentId,NativeModelAccessContract.TeamScope scope,String channelDigest,
                       String sendState,String sendToken,Instant writeAckAt,String readState,TeamModelAccessObservation observation,Instant checkedAt,String senderProcessId,String readerProcessId) { }
    public record Send(String id,String token,String channelDigest,NativeModelAccessContract.TeamScope scope,String processId) { }
    public record Status(String id,String batchId,String writeState,String readState,Instant checkedAt,String fleetState) { }
    private static final String UNPLANNED_SCOPES="""
            select p.batch_id,p.subject_id,p.models,s.id subject_ref,s.team_id,s.organization_id
            from enterprise_ai_native_permission_head h join enterprise_ai_native_permission_scope p on p.batch_id=h.batch_id
            join enterprise_ai_native_subject s on s.subject_type='DEPARTMENT' and s.subject_id=p.subject_id and s.state='VERIFIED'
            where p.subject_type='DEPARTMENT' and enterprise_ai_native_permission_batch_current(p.batch_id)
                and not exists(select 1 from enterprise_ai_native_permission_team_write w where w.batch_id=p.batch_id and w.subject_ref=s.id)
            order by p.subject_id
            """;
    private static final String CLAIMABLE_WRITES="""
            select w.id from enterprise_ai_native_permission_team_write w
            where (? or w.send_state='SEND_CLAIMED') and w.channel_digest=? and w.retry_at<=clock_timestamp() and (w.worker_until is null or w.worker_until<=clock_timestamp())
                and (w.send_state='SEND_CLAIMED' and (w.write_ack_at is null
                        or (w.read_state<>'MATCHED' and enterprise_ai_native_permission_batch_current(w.batch_id)))
                    or w.send_state='NOT_STARTED' and enterprise_ai_native_permission_batch_current(w.batch_id)
                        and not exists(select 1 from enterprise_ai_native_permission_team_write other where other.team_id=w.team_id
                            and other.send_state='SEND_CLAIMED' and other.write_ack_at is null))
            order by w.retry_at,w.subject_id,w.id limit 1
            """;
    private final EnterpriseStore store;private final AiJson json;
    public NativeModelPermissionSyncRepository(EnterpriseStore store,AiJson json){this.store=store;this.json=json;}

    /** Repeated planning also discovers newly verified mappings without recomputing D01. */
    public int plan(String channel){digest(channel);
        // Advisory only: new work is discovered on the next poll; writes reselect under the original lock.
        if(!Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_native_permission_team_write where send_state='NOT_STARTED' and not enterprise_ai_native_permission_batch_current(batch_id)) or exists("+UNPLANNED_SCOPES+")",Boolean.class)))return 0;
        return store.tx(()->{store.lockInstance();
        store.jdbc().update("""
            update enterprise_ai_native_permission_team_write set send_state='SUPERSEDED',worker_token=null,worker_until=null
            where send_state='NOT_STARTED' and not enterprise_ai_native_permission_batch_current(batch_id)
            """);
        var rows=store.jdbc().queryForList(UNPLANNED_SCOPES);
        int count=0;
        for(var row:rows){
            var routes=List.of(json.read(row.get("models").toString(),NativeModelPermissionProjection.Route[].class)).stream()
                .map(NativeModelPermissionProjection.Route::nativeRoute).sorted().toList();
            count+=store.jdbc().update("""
                insert into enterprise_ai_native_permission_team_write(id,batch_id,subject_id,subject_ref,team_id,organization_id,channel_digest,routes)
                values(?::uuid,?::uuid,?,?::uuid,?,?,?,?::jsonb) on conflict(batch_id,subject_ref) do nothing
                """,UUID.randomUUID().toString(),row.get("batch_id").toString(),EnterpriseStore.number(row.get("subject_id")),row.get("subject_ref").toString(),
                row.get("team_id"),row.get("organization_id"),channel,json.write(routes));
        }
        return count;
    });}
    /** Observer takeover permits queries only after a committed send; it never creates a new POST opportunity. */
    public Optional<Work> claim(String channel){return claimFrom(channel,true);}
    /** Session profile retains original-result queries, but cannot acquire an unsent legacy Team write. */
    public Optional<Work> claimOriginal(String channel){
        return claimFrom(channel,false);
    }
    private Optional<Work> claimFrom(String channel,boolean includeUnsent){digest(channel);
        if(store.jdbc().queryForList(CLAIMABLE_WRITES,includeUnsent,channel).isEmpty())return Optional.empty();
        return store.tx(()->{store.lockInstance();
        var rows=store.jdbc().queryForList(CLAIMABLE_WRITES+" for update of w skip locked",includeUnsent,channel);
        if(rows.isEmpty())return Optional.empty();String id=rows.getFirst().get("id").toString(),token=UUID.randomUUID().toString();
        store.jdbc().update("update enterprise_ai_native_permission_team_write set worker_token=?::uuid,worker_until=clock_timestamp()+interval '60 seconds' where id=?::uuid",token,id);
        return Optional.of(new Work(id,token));
    });}
    public Plan get(String id){
        AiJson.uuid(id);var row=store.jdbc().queryForMap("select * from enterprise_ai_native_permission_team_write where id=?::uuid",id);
        return plan(row);
    }
    private Plan plan(Map<String,Object> row){
        var scope=new NativeModelAccessContract.TeamScope(row.get("team_id").toString(),row.get("organization_id").toString(),List.of(json.read(row.get("routes").toString(),String[].class)));
        return new Plan(row.get("id").toString(),row.get("batch_id").toString(),row.get("subject_id").toString(),scope,row.get("channel_digest").toString(),row.get("send_state").toString(),
            text(row.get("send_token")),instant(row.get("write_ack_at")),row.get("read_state").toString(),row.get("last_observation")==null?null:json.read(row.get("last_observation").toString(),TeamModelAccessObservation.class),instant(row.get("checked_at")),text(row.get("sender_process_id")),text(row.get("reader_process_id")));
    }
    public Optional<Send> start(Work work,String channel,String process){digest(channel);AiJson.uuid(process);return store.tx(()->{store.lockInstance();
        int changed=store.jdbc().update("""
            update enterprise_ai_native_permission_team_write w set send_state='SEND_CLAIMED',send_token=worker_token,claimed_at=clock_timestamp(),sender_process_id=?::uuid
            where w.id=?::uuid and w.worker_token=?::uuid and w.worker_until>clock_timestamp() and w.channel_digest=? and w.send_state='NOT_STARTED'
                and enterprise_ai_native_permission_batch_current(w.batch_id)
                and not exists(select 1 from enterprise_ai_native_permission_team_write other where other.team_id=w.team_id and other.id<>w.id
                    and other.send_state='SEND_CLAIMED' and other.write_ack_at is null)
            """,process,work.id(),work.token(),channel);
        if(changed!=1)return Optional.empty();var plan=get(work.id());return Optional.of(new Send(plan.id(),work.token(),channel,plan.scope(),process));
    });}
    /** A late original ACK remains valid even after its observer lease or desired batch changes. */
    public void acknowledge(Send send){store.tx(()->{store.lockInstance();var plan=get(send.id());
        if(!send.token().equals(plan.sendToken()) || !send.channelDigest().equals(plan.channelDigest()) || !send.scope().equals(plan.scope())
            || !Objects.equals(send.processId(),plan.senderProcessId()))throw unavailable();
        store.jdbc().update("update enterprise_ai_native_permission_team_write set write_ack_at=clock_timestamp() where id=?::uuid and send_token=?::uuid and write_ack_at is null",send.id(),send.token());return null;
    });}
    public boolean observedWithoutWrite(Work work,TeamModelAccessObservation observed){return observe(work,observed,true,null);}
    public boolean observe(Work work,TeamModelAccessObservation observed){return observe(work,observed,false,null);}
    public boolean observeProcess(Work work,NativeV1AdminAdapter.ProcessTeamModelAccessObservation observed,boolean noWrite){
        if(observed==null || observed.observation()==null)throw unavailable();AiJson.uuid(observed.processId());
        return observe(work,observed.observation(),noWrite,observed.processId());
    }
    private boolean observe(Work work,TeamModelAccessObservation observed,boolean noWrite,String process){return store.tx(()->{store.lockInstance();var plan=get(work.id());
        boolean matched=matches(plan.scope(),observed);if(noWrite&&!matched)throw unavailable();
        return store.jdbc().update("""
            update enterprise_ai_native_permission_team_write set send_state=case when ? then 'OBSERVED_ONLY' else send_state end,
                read_state=?,last_observation=?::jsonb,checked_at=clock_timestamp(),reader_process_id=?::uuid
            where id=?::uuid and worker_token=?::uuid and worker_until>clock_timestamp()
                and (? and send_state='NOT_STARTED' and enterprise_ai_native_permission_batch_current(batch_id)
                    and not exists(select 1 from enterprise_ai_native_permission_team_write other
                        where other.team_id=enterprise_ai_native_permission_team_write.team_id and other.id<>enterprise_ai_native_permission_team_write.id
                            and other.send_state='SEND_CLAIMED' and other.write_ack_at is null)
                    or not ? and send_state='SEND_CLAIMED')
            """,noWrite,observed==null?"UNKNOWN":matched?"MATCHED":"MISMATCH",observed==null?null:json.write(observed),process,work.id(),work.token(),noWrite,noWrite)==1;
    });}
    public void release(Work work){store.tx(()->{store.lockInstance();store.jdbc().update("""
        update enterprise_ai_native_permission_team_write set worker_token=null,worker_until=null,retry_at=clock_timestamp()+interval '30 seconds'
        where id=?::uuid and worker_token=?::uuid
        """,work.id(),work.token());return null;});}
    /** Current desired source only. This private read never reports native/fleet execution readiness. */
    public Optional<Status> current(long department){
        if(department<1)throw AiJson.invalid();var rows=store.jdbc().queryForList("""
            select w.* from enterprise_ai_native_permission_team_write w where w.subject_id=? and enterprise_ai_native_permission_batch_current(w.batch_id)
            """,department);
        if(rows.isEmpty())return Optional.empty();var plan=plan(rows.getFirst());
        String state=plan.sendState();if("SEND_CLAIMED".equals(state))state=plan.writeAckAt()==null?"UNKNOWN": "ACKNOWLEDGED";
        return Optional.of(new Status(plan.id(),plan.batchId(),state,plan.readState(),plan.checkedAt(),"UNVERIFIED"));
    }
    static boolean matches(NativeModelAccessContract.TeamScope scope,TeamModelAccessObservation observed){
        return observed!=null && scope.teamId().equals(observed.teamId()) && scope.organizationId().equals(observed.organizationId())
            && scope.blocked()==observed.blocked() && (scope.blocked()||scope.routes().equals(observed.routes()))
            && observed.observedAt()!=null && !observed.observedAt().isBefore(Instant.now().minusSeconds(30)) && !observed.observedAt().isAfter(Instant.now().plusSeconds(5));
    }
    private static void digest(String channel){if(channel==null||!channel.matches("[a-f0-9]{64}"))throw AiJson.invalid();}
    private static String text(Object value){return value==null?null:value.toString();}
    private static Instant instant(Object value){return value==null?null:EnterpriseStore.instant(value);}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_PERMISSION_TEAM_WRITE_UNAVAILABLE",409,"原 Team 权限写入归属或结果尚未核对");}
}

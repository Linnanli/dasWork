package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.*;

import java.time.Instant;
import java.util.*;

import static org.dromara.web.enterprise.model.AiGrantContracts.*;

/** Per-Key write ownership. D01 and the original session-Key association remain authoritative. */
public final class NativeSessionAccessRepository {
    record FirstAttempt(String batchId,Instant cutoff) { }
    public record Plan(String id,String batchId,String channel,String state,String token,String process,
                       NativeSessionKeyContract.AccessUpdate update,String readState) { }
    public record View(String contractVersion,String schemaVersion,Subject subject,String batchId,
                       long sessions,long keyIdentityUnknown,long nativeReadbackMatched,long writeUnknown,
                       long retryRequired,long pending,String effectivenessState,List<String> failureCodes,Instant asOf) { }
    private static final String LIVE="""
        s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp()
        and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null
        and s.auth_version=u.auth_version and (k.native_expires_at is null or k.native_expires_at>clock_timestamp())
        """;
    private static final String SCOPE="""
        (?='ENTERPRISE' or ?='USER' and u.user_id=? or ?='DEPARTMENT' and
            (u.dept_id=? or exists(select 1 from sys_dept d where d.dept_id=u.dept_id
                and (','||d.ancestors||',') like '%,'||?::text||',%')
             or exists(select 1 from enterprise_ai_native_subject n where n.subject_type='DEPARTMENT' and n.subject_id=?
                and (jsonb_exists(k.specification->'binding'->'ancestorTags',n.native_id)
                    or exists(select 1 from enterprise_ai_session_key_access_write history where history.session_ref=s.ref
                        and jsonb_exists(history.target->'binding'->'ancestorTags',n.native_id))))))
        """;
    private static final String FIRST_SCOPE="""
        (exists(select 1 from enterprise_ai_control_outbox e where e.session_sync_batch_id=?::uuid
            and e.session_sync_claimed_at=? and
            (e.target_type in ('INSTANCE','ENTERPRISE','MODEL','PROVIDER')
             or e.target_type='USER' and u.user_id=e.target_id
             or e.target_type='DEPARTMENT' and
                (u.dept_id=e.target_id or exists(select 1 from sys_dept d where d.dept_id=u.dept_id
                    and (','||d.ancestors||',') like '%,'||e.target_id::text||',%')
                 or exists(select 1 from enterprise_ai_native_subject n where n.subject_type='DEPARTMENT' and n.subject_id=e.target_id
                    and (jsonb_exists(k.specification->'binding'->'ancestorTags',n.native_id)
                        or exists(select 1 from enterprise_ai_session_key_access_write history where history.session_ref=s.ref
                            and jsonb_exists(history.target->'binding'->'ancestorTags',n.native_id)))))))
         or exists(select 1 from enterprise_ai_native_permission_batch b
            join enterprise_ai_native_permission_scope desired on desired.batch_id=b.id
                and desired.subject_type='USER' and desired.subject_id=u.user_id and not desired.removed
            left join enterprise_ai_native_permission_scope prior on prior.batch_id=b.previous_batch_id
                and prior.subject_type='USER' and prior.subject_id=u.user_id
            where b.id=?::uuid and (b.previous_batch_id is null or prior.subject_id is null or prior.models is distinct from desired.models)))
        and k.claimed_at<=? and k.native_fingerprint is not null
        and not exists(select 1 from enterprise_ai_session_key_access_write w where w.session_ref=s.ref
            and (w.batch_id=?::uuid or w.state='SEND_CLAIMED'))
        """;
    private final EnterpriseStore store;private final AiJson json;private final NativeSessionKeyRepository keys;
    private final NativeKeyBindingResolver bindings;private final NativeModelPermissionRepository permissions;
    public NativeSessionAccessRepository(EnterpriseStore store,AiJson json,NativeSessionKeyRepository keys,
                                         NativeKeyBindingResolver bindings,NativeModelPermissionRepository permissions){
        this.store=store;this.json=json;this.keys=keys;this.bindings=bindings;this.permissions=permissions;
    }
    public void requireAdministrator(EnterpriseActor actor){store.tx(()->{authorize(actor);return null;});}

    /** Claim committed/calculated changes once. A crash or failed pass never releases this marker. */
    Optional<FirstAttempt> claimFirstAttempt(){return store.tx(()->{
        store.lockInstance();var heads=store.jdbc().queryForList("select h.batch_id from enterprise_ai_native_permission_head h join enterprise_ai_native_permission_batch b on b.id=h.batch_id where h.instance_id=1 and b.session_sync_claimed_at is null");
        if(heads.isEmpty())return Optional.empty();String batch=heads.getFirst().get("batch_id").toString();
        if(!isCurrent(batch))return Optional.empty();
        Instant cutoff=store.jdbc().queryForObject("select clock_timestamp()",java.sql.Timestamp.class).toInstant();
        store.jdbc().update("update enterprise_ai_native_permission_batch set session_sync_claimed_at=? where id=?::uuid",java.sql.Timestamp.from(cutoff),batch);
        store.jdbc().update("""
            update enterprise_ai_control_outbox e set session_sync_batch_id=?::uuid,session_sync_claimed_at=?
            from enterprise_ai_native_permission_batch b where b.id=?::uuid and e.session_sync_batch_id is null
                and e.control_version<=b.control_version and e.policy_epoch<=b.policy_epoch
                and e.organization_version<=b.organization_version
                and exists(select 1 from enterprise_ai_native_permission_calculation c where c.event_id=e.id)
            """,batch,java.sql.Timestamp.from(cutoff),batch);
        return Optional.of(new FirstAttempt(batch,cutoff));
    });}

    /** Keyset pages avoid an unbounded heap or holding a PG transaction during native I/O. */
    List<String> firstCandidates(FirstAttempt attempt,String after){return store.tx(()->{
        if(!isCurrent(attempt.batchId()))return List.of();
        var args=new ArrayList<Object>(firstArgs(attempt));args.add(after);
        return store.jdbc().queryForList("""
            select s.ref::text from enterprise_ai_session_key k join enterprise_ai_desktop_session s on s.ref=k.session_ref
            join sys_user u on u.user_id=s.actor_id where
            """+LIVE+" and "+FIRST_SCOPE+" and s.ref>?::uuid order by s.ref limit 32",String.class,args.toArray());
    });}

    Optional<Plan> firstPlan(FirstAttempt attempt,String session,String channel){return store.tx(()->{
        store.lockInstance();if(!isCurrent(attempt.batchId()))return Optional.empty();
        var args=new ArrayList<Object>(firstArgs(attempt));args.add(session);
        if(store.jdbc().queryForList("""
            select s.ref from enterprise_ai_session_key k join enterprise_ai_desktop_session s on s.ref=k.session_ref
            join sys_user u on u.user_id=s.actor_id where
            """+LIVE+" and "+FIRST_SCOPE+" and s.ref=?::uuid",args.toArray()).isEmpty())return Optional.empty();
        return Optional.of(planLocked(session,channel));
    });}

    /** Bounded manual work, oldest observation first. No automatic retry worker selects these records. */
    public List<String> candidates(EnterpriseActor actor,Subject subject,int limit){
        if(limit<1||limit>32)throw AiJson.invalid();
        return store.tx(()->{authorize(actor);String batch=currentBatch(subject);
            var args=new ArrayList<Object>(scopeArgs(subject));args.add(batch);args.add(limit);
            return store.jdbc().queryForList("""
                select s.ref from enterprise_ai_session_key k join enterprise_ai_desktop_session s on s.ref=k.session_ref
                join sys_user u on u.user_id=s.actor_id
                left join lateral (select w.* from enterprise_ai_session_key_access_write w where w.session_ref=s.ref
                    order by w.created_at desc,w.id desc limit 1) last_write on true
                where
                """+LIVE+" and "+SCOPE+"""
                and k.native_fingerprint is not null
                and not (coalesce(last_write.batch_id=?::uuid and last_write.state in ('SUCCEEDED','OBSERVED')
                    and last_write.read_state='MATCHED',false))
                order by coalesce(last_write.checked_at,'epoch'::timestamptz),s.ref limit ?
                """,args.toArray()).stream().map(row->row.get("ref").toString()).toList();
        });
    }

    public Plan plan(EnterpriseActor actor,String session,String channel){
        AiJson.uuid(session);if(channel==null||!channel.matches("[a-f0-9]{64}"))throw AiJson.invalid();
        return store.tx(()->{authorize(actor);return planLocked(session,channel);});
    }
    private Plan planLocked(String session,String channel){
        var active=store.jdbc().queryForList("select * from enterprise_ai_session_key_access_write where session_ref=?::uuid and state in ('NOT_STARTED','SEND_CLAIMED') for update",session);
        if(!active.isEmpty()){
            var original=plan(active.getFirst());
            if("SEND_CLAIMED".equals(original.state()))return original;
            if(original.channel().equals(channel)&&isCurrent(original.batchId()))return original;
            store.jdbc().update("update enterprise_ai_session_key_access_write set state='SUPERSEDED' where id=?::uuid",original.id());
        }
        var rows=store.jdbc().queryForList("select s.actor_id from enterprise_ai_session_key k join enterprise_ai_desktop_session s on s.ref=k.session_ref join sys_user u on u.user_id=s.actor_id where s.ref=?::uuid and "+LIVE,session);
        if(rows.size()!=1)throw unavailable("SESSION_ACCESS_SESSION_NOT_LIVE");
        long user=EnterpriseStore.number(rows.getFirst().get("actor_id"));var association=keys.associationInTransaction(session);
        if(association.nativeKey()==null)throw unavailable("SESSION_ACCESS_KEY_IDENTITY_UNKNOWN");
        var desired=permissions.desired(new Subject(SubjectType.USER,String.valueOf(user))).orElseThrow(()->unavailable("SESSION_ACCESS_SOURCE_UNAVAILABLE"));
        if(desired.removed())throw unavailable("SESSION_ACCESS_SOURCE_UNAVAILABLE");
        var update=new NativeSessionKeyContract.AccessUpdate(association.specification(),association.nativeKey(),
            bindings.observeCurrentInTransaction(user),desired.scope().routes());
        String id=UUID.randomUUID().toString();
        store.jdbc().update("insert into enterprise_ai_session_key_access_write(id,session_ref,batch_id,target,channel_digest) values(?::uuid,?::uuid,?::uuid,?::jsonb,?)",
            id,session,desired.batchId(),json.write(update),channel);
        return get(id);
    }

    Optional<Plan> startFirstAttempt(Plan planned,String process){
        AiJson.uuid(process);return store.tx(()->{store.lockInstance();return startLocked(planned,process);});
    }

    /** The final send claim rechecks the latest head and live session under the original control lock. */
    public Optional<Plan> start(EnterpriseActor actor,Plan planned,String process){
        AiJson.uuid(process);return store.tx(()->{authorize(actor);return startLocked(planned,process);});
    }
    private Optional<Plan> startLocked(Plan planned,String process){
        var actual=get(planned.id());
        if(!"NOT_STARTED".equals(actual.state())||!isCurrent(actual.batchId())||!live(actual.update().original().sessionRef()))return Optional.empty();
        String token=UUID.randomUUID().toString();
        int changed=store.jdbc().update("update enterprise_ai_session_key_access_write set state='SEND_CLAIMED',send_token=?::uuid,sender_process_id=?::uuid where id=?::uuid and state='NOT_STARTED'",
            token,process,actual.id());
        return changed==1?Optional.of(get(actual.id())):Optional.empty();
    }

    /** Late original results remain evidence even when the desired source or administrator changes. */
    public Plan receipt(Plan sent,NativeV1AdminAdapter.SessionAccessWriteReceipt receipt){
        return store.tx(()->{store.lockInstance();var actual=get(sent.id());
            if(!Objects.equals(actual.token(),sent.token())||!Objects.equals(actual.process(),sent.process())||!actual.update().equals(sent.update()))throw unavailable("SESSION_ACCESS_SENDER_CONFLICT");
            if(!"SEND_CLAIMED".equals(actual.state()))return actual;
            String state=receipt.succeeded()?"SUCCEEDED":receipt.rejected()?"REJECTED":"SEND_CLAIMED";
            store.jdbc().update("update enterprise_ai_session_key_access_write set state=?,native_status=?,failure_code=?,checked_at=clock_timestamp() where id=?::uuid",
                state,receipt.nativeStatus(),receipt.succeeded()?null:receipt.rejected()?"NATIVE_KEY_UPDATE_REJECTED":"NATIVE_KEY_UPDATE_RESULT_UNKNOWN",actual.id());
            return get(actual.id());
        });
    }

    public void observed(Plan planned,String state,String failure){
        if(!Set.of("MATCHED","MISMATCH","UNKNOWN","ABSENT").contains(state))throw AiJson.invalid();
        if(failure!=null&&!failure.matches("[A-Z][A-Z0-9_]{0,95}"))failure="SESSION_ACCESS_INTERNAL_ERROR";
        String safeFailure=failure;
        store.tx(()->{store.lockInstance();var actual=get(planned.id());String next=actual.state();
            if("NOT_STARTED".equals(next)&&"MATCHED".equals(state)){
                if(!isCurrent(actual.batchId())||!live(actual.update().original().sessionRef()))return null;
                next="OBSERVED";
            }
            store.jdbc().update("update enterprise_ai_session_key_access_write set state=?,read_state=?,failure_code=?,checked_at=clock_timestamp() where id=?::uuid",
                next,state,safeFailure,actual.id());return null;
        });
    }

    public Plan get(String id){AiJson.uuid(id);return plan(store.jdbc().queryForMap("select * from enterprise_ai_session_key_access_write where id=?::uuid",id));}
    private Plan plan(Map<String,Object> row){return new Plan(row.get("id").toString(),row.get("batch_id").toString(),row.get("channel_digest").toString(),row.get("state").toString(),
        row.get("send_token")==null?null:row.get("send_token").toString(),row.get("sender_process_id")==null?null:row.get("sender_process_id").toString(),
        json.read(row.get("target").toString(),NativeSessionKeyContract.AccessUpdate.class),row.get("read_state").toString());}

    public View view(EnterpriseActor actor,Subject subject){return store.tx(()->{authorize(actor);String batch=currentBatch(subject);
        var args=new ArrayList<Object>();args.add(batch);args.addAll(scopeArgs(subject));
        var row=store.jdbc().queryForMap("""
            select count(*) sessions,count(*) filter(where k.native_fingerprint is null) identity_unknown,
                count(*) filter(where w.batch_id=?::uuid and w.state in ('SUCCEEDED','OBSERVED') and w.read_state='MATCHED') matched,
                count(*) filter(where w.state='SEND_CLAIMED') unknown,
                count(*) filter(where w.state='REJECTED' or w.read_state in ('MISMATCH','ABSENT','UNKNOWN') and w.state<>'SEND_CLAIMED') retry,
                coalesce(jsonb_agg(distinct w.failure_code) filter(where w.failure_code is not null),'[]'::jsonb) failure_codes
            from enterprise_ai_session_key k join enterprise_ai_desktop_session s on s.ref=k.session_ref join sys_user u on u.user_id=s.actor_id
            left join lateral (select v.* from enterprise_ai_session_key_access_write v where v.session_ref=s.ref order by v.created_at desc,v.id desc limit 1) w on true
            where
            """+LIVE+" and "+SCOPE,args.toArray());
        long total=EnterpriseStore.number(row.get("sessions")),unknown=EnterpriseStore.number(row.get("identity_unknown")),matched=EnterpriseStore.number(row.get("matched")),writing=EnterpriseStore.number(row.get("unknown")),retry=EnterpriseStore.number(row.get("retry"));
        return new View(NativeSessionKeyContract.VERSION,"NATIVE_SESSION_KEY_SYNC_V1",subject,batch,total,unknown,matched,writing,retry,
            Math.max(0,total-unknown-matched-writing-retry),"UNVERIFIED",List.of(json.read(row.get("failure_codes").toString(),String[].class)),Instant.now());
    });}
    private String currentBatch(Subject subject){return permissions.desired(subject).orElseThrow(()->unavailable("SESSION_ACCESS_SOURCE_UNAVAILABLE")).batchId();}
    private boolean isCurrent(String batch){return Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_native_permission_head where instance_id=1 and batch_id=?::uuid) and enterprise_ai_native_permission_batch_current(?::uuid)",Boolean.class,batch,batch));}
    private boolean live(String session){return !store.jdbc().queryForList("select s.ref from enterprise_ai_session_key k join enterprise_ai_desktop_session s on s.ref=k.session_ref join sys_user u on u.user_id=s.actor_id where s.ref=?::uuid and "+LIVE,session).isEmpty();}
    private void authorize(EnterpriseActor actor){actor.requireAiAdmin();store.lockInstance();store.requireCurrentActor(actor);}
    private static List<Object> scopeArgs(Subject subject){ModelGrantPolicy.subject(subject.type().name(),subject.id());long id=Long.parseLong(subject.id());String type=subject.type().name();return List.of(type,type,id,type,id,id,id);}
    private static List<Object> firstArgs(FirstAttempt attempt){return List.of(attempt.batchId(),java.sql.Timestamp.from(attempt.cutoff()),attempt.batchId(),java.sql.Timestamp.from(attempt.cutoff()),attempt.batchId());}
    private static EnterpriseException unavailable(String code){return new EnterpriseException(code,409,"会话 Key 授权同步尚未完成，请核对后重试");}
}

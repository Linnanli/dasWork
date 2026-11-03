package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseStore;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;

/** Security cleanup of exact original session Keys. Task completion is never a selection criterion. */
public final class NativeSessionKeyCleanupRepository {
    public record Work(String sessionRef,String token,NativeSessionKeyRepository.Association association,
                       Instant sessionExpiresAt,Instant observedAt) {
        public boolean nativeExpired(){return association.nativeKey()!=null&&!association.nativeKey().expiresAt().isAfter(observedAt);}
        public Instant deliveryExpiresAt(){return association.nativeKey()!=null&&association.nativeKey().expiresAt().isBefore(sessionExpiresAt)
            ?association.nativeKey().expiresAt():sessionExpiresAt;}
    }
    private static final String INVALID="""
        (s.revoked_at is not null or s.expires_at<=clock_timestamp() or u.user_id is null
         or u.del_flag<>'0' or u.status<>'0' or u.account_status<>'ACTIVE'
         or u.credential_kind is not null or u.auth_version<>s.auth_version or k.native_expires_at<=clock_timestamp())
        """;
    private static final String ELIGIBLE="""
        k.cleanup_state in ('NOT_REQUESTED','PENDING')
        and (k.cleanup_retry_at is null or k.cleanup_retry_at<=clock_timestamp())
        and (k.cleanup_claim_until is null or k.cleanup_claim_until<=clock_timestamp()) and
        """+INVALID;
    private final EnterpriseStore store;private final NativeSessionKeyRepository keys;private final NativeSessionAccessRepository access;
    public NativeSessionKeyCleanupRepository(EnterpriseStore store,NativeSessionKeyRepository keys,NativeSessionAccessRepository access){
        this.store=store;this.keys=keys;this.access=access;
    }
    /** One bounded lease; only monotonic cleanup can be retried after a lost reply or worker exit. */
    public Optional<Work> claim(){
        // The potentially broad expiry/account scan must not hold the instance write lock.
        var candidates=store.tx(()->store.jdbc().queryForList("""
            select k.session_ref::text from enterprise_ai_session_key k
            join enterprise_ai_desktop_session s on s.ref=k.session_ref left join sys_user u on u.user_id=s.actor_id where
            """+ELIGIBLE+" order by coalesce(k.cleanup_retry_at,k.claimed_at),k.session_ref limit 1",String.class));
        if(candidates.isEmpty())return Optional.empty();
        return store.tx(()->{
            store.lockInstance();var rows=store.jdbc().queryForList("""
                select k.session_ref,s.expires_at from enterprise_ai_session_key k
                join enterprise_ai_desktop_session s on s.ref=k.session_ref left join sys_user u on u.user_id=s.actor_id
                where k.session_ref=?::uuid and
                """+ELIGIBLE+" for update of k skip locked",candidates.getFirst());
            if(rows.isEmpty())return Optional.empty();var row=rows.getFirst();String session=row.get("session_ref").toString(),token=UUID.randomUUID().toString();
            store.jdbc().update("update enterprise_ai_session_key set cleanup_state='PENDING',cleanup_claim_token=?::uuid,cleanup_claim_until=clock_timestamp()+interval '60 seconds',cleanup_retry_at=clock_timestamp()+interval '30 seconds',cleanup_attempts=cleanup_attempts+1 where session_ref=?::uuid",token,session);
            return Optional.of(new Work(session,token,keys.associationInTransaction(session),EnterpriseStore.instant(row.get("expires_at")),
                store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class).toInstant()));
        });
    }
    /** Read the immutable original sender, including after logout; this grants no authorization update. */
    public Optional<NativeSessionAccessRepository.Plan> pendingAccess(Work work){return store.tx(()->{
        var ids=store.jdbc().queryForList("select id from enterprise_ai_session_key_access_write where session_ref=?::uuid and state='SEND_CLAIMED'",work.sessionRef());
        return ids.isEmpty()?Optional.empty():Optional.of(access.get(ids.getFirst().get("id").toString()));
    });}
    public boolean canDelete(Work work){return store.tx(()->{
        store.lockInstance();return Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select exists(select 1 from enterprise_ai_session_key k join enterprise_ai_desktop_session s on s.ref=k.session_ref
                left join sys_user u on u.user_id=s.actor_id where k.session_ref=?::uuid and k.cleanup_claim_token=?::uuid
                    and k.cleanup_state='PENDING' and k.cleanup_claim_until>clock_timestamp() and
            """+INVALID+" and not exists(select 1 from enterprise_ai_session_key_access_write w where w.session_ref=k.session_ref and w.state='SEND_CLAIMED'))",
            Boolean.class,work.sessionRef(),work.token()));
    });}
    public void finish(Work work,String state,String failure){
        if(!Set.of("PENDING","CONFIRMED","EXPIRED").contains(state))throw new IllegalArgumentException("Invalid session cleanup outcome");
        String safe=failure==null?null:failure.matches("[A-Z][A-Z0-9_]{0,95}")?failure:"SESSION_KEY_CLEANUP_INTERNAL_ERROR";
        store.tx(()->{store.lockInstance();store.jdbc().update("""
            update enterprise_ai_session_key set cleanup_state=?,cleanup_claim_token=null,cleanup_claim_until=null,
                cleanup_checked_at=clock_timestamp(),cleanup_failure_code=?,
                cleanup_retry_at=case when ?='PENDING' then clock_timestamp()+interval '30 seconds' else null end
            where session_ref=?::uuid and cleanup_claim_token=?::uuid
            """,state,safe,state,work.sessionRef(),work.token());return null;
        });
    }
}

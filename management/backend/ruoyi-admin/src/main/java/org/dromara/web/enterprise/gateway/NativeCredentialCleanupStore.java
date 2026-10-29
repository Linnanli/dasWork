package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseStore;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.util.Optional;
import java.util.UUID;

/** Durable, bounded cleanup scheduling. Native I/O runs after the claim transaction commits. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeCredentialCleanupStore {
    public record Work(String credentialId,String claimToken) { }
    private final EnterpriseStore store;
    public NativeCredentialCleanupStore(EnterpriseStore store){this.store=store;}

    /** One original credential per tick; expired claims are recoverable after a process exits. */
    public Optional<Work> claim(){return store.tx(()->{
        var rows=store.jdbc().queryForList("""
            with candidate as (
                select c.id from enterprise_ai_native_credential c
                left join enterprise_ai_native_credential_cleanup_retry r on r.credential_id=c.id
                where c.contract_version='LITELLM_NATIVE_V1'
                    and (r.credential_id is null or r.retry_at<=clock_timestamp()
                        and (r.claim_expires_at is null or r.claim_expires_at<=clock_timestamp()))
                    and (
                        c.cleanup_state='PENDING' and (c.state in ('REVOKED','EXPIRED')
                            or c.state='ISSUE_UNKNOWN' and c.send_started_at+interval '30 seconds'<=clock_timestamp())
                        or c.state='ACTIVE' and (c.native_expires_at<=clock_timestamp()
                            or exists(select 1 from enterprise_ai_native_delivery d
                                where d.id=c.delivery_id and d.credential_id=c.id
                                    and d.state in ('AVAILABLE','CLAIMING') and d.expires_at<=clock_timestamp()))
                    )
                order by coalesce(r.retry_at,c.created_at),c.id
                limit 1 for update of c skip locked
            )
            insert into enterprise_ai_native_credential_cleanup_retry as retry
                (credential_id,attempt_count,retry_at,claim_token,claim_expires_at)
            select id,1,clock_timestamp()+interval '30 seconds',?::uuid,clock_timestamp()+interval '30 seconds' from candidate
            on conflict(credential_id) do update
                set attempt_count=retry.attempt_count+1,retry_at=excluded.retry_at,
                    claim_token=excluded.claim_token,claim_expires_at=excluded.claim_expires_at
                where retry.retry_at<=clock_timestamp()
                    and (retry.claim_expires_at is null or retry.claim_expires_at<=clock_timestamp())
            returning credential_id,claim_token
            """,UUID.randomUUID().toString());
        return rows.isEmpty()?Optional.empty():Optional.of(new Work(rows.getFirst().get("credential_id").toString(),rows.getFirst().get("claim_token").toString()));
    });}

    /** A late worker cannot release a newer claim. Only the credential coordinator can confirm deletion. */
    public void release(Work work){store.tx(()->{
        store.jdbc().update("""
            update enterprise_ai_native_credential_cleanup_retry
            set claim_token=null,claim_expires_at=null,retry_at=clock_timestamp()+interval '30 seconds'
            where credential_id=?::uuid and claim_token=?::uuid
            """,work.credentialId(),work.claimToken());
        return null;
    });}
}

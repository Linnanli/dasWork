-- Reuse each immutable session-Key association and the existing credential cleanup worker.
alter table enterprise_ai_session_key
    add column cleanup_state varchar(16) not null default 'NOT_REQUESTED'
        check(cleanup_state in ('NOT_REQUESTED','PENDING','CONFIRMED','EXPIRED')),
    add column cleanup_claim_token uuid,
    add column cleanup_claim_until timestamptz,
    add column cleanup_retry_at timestamptz,
    add column cleanup_attempts bigint not null default 0 check(cleanup_attempts>=0),
    add column cleanup_checked_at timestamptz,
    add column cleanup_failure_code varchar(96) check(cleanup_failure_code ~ '^[A-Z][A-Z0-9_]{0,95}$'),
    add constraint enterprise_ai_session_key_cleanup_claim_pair check((cleanup_claim_token is null)=(cleanup_claim_until is null)),
    add constraint enterprise_ai_session_key_cleanup_terminal check(cleanup_state not in ('CONFIRMED','EXPIRED')
        or native_fingerprint is not null and cleanup_claim_token is null and cleanup_checked_at is not null);
create index enterprise_ai_session_key_cleanup_pending on enterprise_ai_session_key(cleanup_retry_at,session_ref)
    where cleanup_state in ('NOT_REQUESTED','PENDING');

create function enterprise_ai_session_key_cleanup_guard() returns trigger language plpgsql as $function$
begin
    if tg_op='INSERT' then
        if new.cleanup_state<>'NOT_REQUESTED' or new.cleanup_claim_token is not null or new.cleanup_claim_until is not null
            or new.cleanup_retry_at is not null or new.cleanup_attempts<>0 or new.cleanup_checked_at is not null
            or new.cleanup_failure_code is not null then raise exception 'Session Key cleanup must start unclaimed'; end if;
        return new;
    end if;
    if (new.cleanup_state,new.cleanup_claim_token,new.cleanup_claim_until,new.cleanup_retry_at,new.cleanup_attempts,
        new.cleanup_checked_at,new.cleanup_failure_code) is not distinct from
        (old.cleanup_state,old.cleanup_claim_token,old.cleanup_claim_until,old.cleanup_retry_at,old.cleanup_attempts,
        old.cleanup_checked_at,old.cleanup_failure_code) then return new; end if;
    perform id from enterprise_instance where id=1 for update;
    if old.cleanup_state in ('CONFIRMED','EXPIRED') or new.cleanup_state='NOT_REQUESTED'
        or new.cleanup_attempts<old.cleanup_attempts
        or new.cleanup_state in ('CONFIRMED','EXPIRED') and old.cleanup_state<>'PENDING' then
        raise exception 'Session Key security cleanup cannot rewind';
    end if;
    if not exists(select 1 from enterprise_ai_desktop_session s left join sys_user u on u.user_id=s.actor_id
        where s.ref=new.session_ref and (s.revoked_at is not null or s.expires_at<=clock_timestamp()
            or u.user_id is null or u.del_flag<>'0' or u.status<>'0' or u.account_status<>'ACTIVE'
            or u.credential_kind is not null or u.auth_version<>s.auth_version
            or new.native_expires_at<=clock_timestamp())) then
        raise exception 'Live session Key is not a security cleanup target';
    end if;
    if new.cleanup_state='CONFIRMED' and exists(select 1 from enterprise_ai_session_key_access_write
        where session_ref=new.session_ref and state='SEND_CLAIMED') then
        raise exception 'Original authorization writer must finish before native deletion is confirmed';
    end if;
    if new.cleanup_state='EXPIRED' and (new.native_expires_at is null or new.native_expires_at>clock_timestamp()) then
        raise exception 'Natural cleanup requires the actual native deadline';
    end if;
    return new;
end $function$;
create trigger enterprise_ai_session_key_cleanup_guard before insert or update on enterprise_ai_session_key
    for each row execute function enterprise_ai_session_key_cleanup_guard();

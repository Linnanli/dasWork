-- Manual authorization synchronization only. Reuse D01 batches and immutable session-Key identity.
-- An unresolved original sender excludes every newer write for that Key; no observer lease grants a resend.
create table enterprise_ai_session_key_access_write (
    id uuid primary key,
    session_ref uuid not null references enterprise_ai_session_key(session_ref),
    batch_id uuid not null references enterprise_ai_native_permission_batch(id),
    target jsonb not null check (jsonb_typeof(target)='object'),
    channel_digest char(64) not null check (channel_digest ~ '^[a-f0-9]{64}$'),
    state varchar(24) not null default 'NOT_STARTED'
        check (state in ('NOT_STARTED','SEND_CLAIMED','SUCCEEDED','REJECTED','OBSERVED','SUPERSEDED')),
    send_token uuid,
    sender_process_id uuid,
    native_status integer check (native_status between 100 and 599),
    read_state varchar(16) not null default 'UNOBSERVED'
        check (read_state in ('UNOBSERVED','MATCHED','MISMATCH','UNKNOWN','ABSENT')),
    failure_code varchar(96) check (failure_code ~ '^[A-Z][A-Z0-9_]{0,95}$'),
    created_at timestamptz not null default clock_timestamp(),
    checked_at timestamptz,
    check ((state in ('SEND_CLAIMED','SUCCEEDED','REJECTED')) = (send_token is not null and sender_process_id is not null)),
    check ((send_token is null)=(sender_process_id is null)),
    check (state<>'SUCCEEDED' or native_status is not null and native_status=200),
    check (state<>'REJECTED' or native_status is not null and native_status in (400,401,403,404,422,429))
);
create unique index enterprise_ai_session_key_access_active on enterprise_ai_session_key_access_write(session_ref)
    where state in ('NOT_STARTED','SEND_CLAIMED');
create index enterprise_ai_session_key_access_batch on enterprise_ai_session_key_access_write(batch_id,session_ref,created_at);
create index enterprise_ai_session_key_access_history on enterprise_ai_session_key_access_write(session_ref,created_at desc,id desc);

create function enterprise_ai_session_key_access_guard() returns trigger language plpgsql as $function$
declare key_row enterprise_ai_session_key%rowtype;
        origin enterprise_ai_desktop_session%rowtype;
        expected_routes jsonb;
begin
    if tg_op='DELETE' then raise exception 'Session Key authorization write evidence must be retained'; end if;
    perform id from enterprise_instance where id=1 for update;
    if tg_op='UPDATE' then
        if (new.id,new.session_ref,new.batch_id,new.target,new.channel_digest,new.created_at)
            is distinct from (old.id,old.session_ref,old.batch_id,old.target,old.channel_digest,old.created_at)
            or (old.send_token is not null and (new.send_token,new.sender_process_id) is distinct from (old.send_token,old.sender_process_id))
            or not (new.state=old.state or old.state='NOT_STARTED' and new.state in ('SEND_CLAIMED','OBSERVED','SUPERSEDED')
                or old.state='SEND_CLAIMED' and new.state in ('SUCCEEDED','REJECTED')) then
            raise exception 'Session Key authorization sender and target are immutable';
        end if;
    elsif new.state<>'NOT_STARTED' or new.send_token is not null or new.sender_process_id is not null
        or new.native_status is not null or new.read_state<>'UNOBSERVED' or new.checked_at is not null then
        raise exception 'Session Key authorization write must start unclaimed';
    end if;
    if tg_op='INSERT' or (old.state='NOT_STARTED' and new.state in ('SEND_CLAIMED','OBSERVED')) then
        select * into strict key_row from enterprise_ai_session_key where session_ref=new.session_ref for update;
        select * into strict origin from enterprise_ai_desktop_session where ref=new.session_ref for update;
        if not enterprise_ai_native_permission_batch_current(new.batch_id)
            or not exists(select 1 from enterprise_ai_native_permission_head where instance_id=1 and batch_id=new.batch_id)
            or origin.purpose<>'NORMAL' or origin.revoked_at is not null or origin.expires_at<=clock_timestamp()
            or key_row.native_expires_at<=clock_timestamp() or key_row.native_fingerprint is null
            or not exists(select 1 from sys_user where user_id=origin.actor_id and del_flag='0' and status='0'
                and account_status='ACTIVE' and credential_kind is null and auth_version=origin.auth_version)
            or new.target->'original' is distinct from key_row.specification
            or new.target->'key'->>'fingerprint' is distinct from key_row.native_fingerprint::text
            or new.target->'key'->>'alias' is distinct from 'dw-session-'||new.session_ref::text
            or (new.target->'key'->>'expiresAt')::timestamptz is distinct from key_row.native_expires_at
            or new.target->'binding' is distinct from enterprise_ai_native_permission_current_binding(origin.actor_id) then
            raise exception 'Session Key authorization requires the current D01 source, binding and live original Key';
        end if;
        select coalesce(jsonb_agg(to_jsonb('dw-model-'||(route->>'modelId')||'-r'||(route->>'modelRevision')||'-p'||(route->>'priceRevision'))
            order by 'dw-model-'||(route->>'modelId')||'-r'||(route->>'modelRevision')||'-p'||(route->>'priceRevision')),'[]'::jsonb)
            into expected_routes from enterprise_ai_native_permission_scope s cross join lateral jsonb_array_elements(s.models) route
            where s.batch_id=new.batch_id and s.subject_type='USER' and s.subject_id=origin.actor_id and not s.removed;
        if not exists(select 1 from enterprise_ai_native_permission_scope where batch_id=new.batch_id
                and subject_type='USER' and subject_id=origin.actor_id and not removed)
            or new.target->'routes' is distinct from expected_routes then
            raise exception 'Session Key authorization must use the exact current D01 model routes';
        end if;
    end if;
    return new;
end $function$;
create trigger enterprise_ai_session_key_access_guard before insert or update or delete on enterprise_ai_session_key_access_write
    for each row execute function enterprise_ai_session_key_access_guard();

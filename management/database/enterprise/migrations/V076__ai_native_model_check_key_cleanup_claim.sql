-- One durable delete opportunity for the original acknowledged diagnostic Key.
-- A lost native response is reconciled with read-only observations, never a second POST.
create table enterprise_ai_native_model_check_key_cleanup_claim (
    operation_id uuid primary key references enterprise_ai_native_model_check_key_ack(operation_id),
    delete_claim uuid not null unique,
    expected_fingerprint char(64) not null check(expected_fingerprint ~ '^[0-9a-f]{64}$'),
    actor_id bigint not null check(actor_id>0),
    actor_auth_version bigint not null check(actor_auth_version>0),
    actor_session_ref uuid not null references enterprise_ai_origin_session(ref),
    claimed_at timestamptz not null default clock_timestamp()
);

create function enterprise_ai_native_model_check_key_cleanup_claim_guard()
returns trigger language plpgsql as $$
declare o enterprise_ai_operation%rowtype; i enterprise_ai_native_model_check_intent%rowtype;
    fingerprint char(64); latest enterprise_ai_native_model_check_key_observation%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'native diagnostic Key cleanup claim is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native diagnostic Key cleanup claim requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    select * into i from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    select a.fingerprint into fingerprint from enterprise_ai_native_model_check_key_ack a
        where a.operation_id=new.operation_id;
    select * into latest from enterprise_ai_native_model_check_key_observation
        where operation_id=new.operation_id order by recorded_at desc,id desc limit 1;
    if o.id is null or i.operation_id is null or o.kind<>'MODEL_CHECK'
        or o.execution_backend<>'LITELLM_DB_API'
        or o.target_type<>'MODEL' or o.target_id<>i.model_id
        or fingerprint is null or fingerprint<>new.expected_fingerprint
        or latest.id is null or latest.visibility<>'PRESENT'
        or latest.fingerprint<>new.expected_fingerprint
        or not (o.cancel_requested or o.phase='CLEANUP'
            or o.state in ('SUCCEEDED','FAILED','CANCELLED','UNKNOWN','RECOVERY_REQUIRED')
            or i.expires_at<=clock_timestamp())
        or not exists(select 1 from enterprise_ai_origin_session s
            where s.ref=new.actor_session_ref and s.actor_id=new.actor_id
                and s.auth_version=new.actor_auth_version and s.revoked_at is null
                and s.expires_at>clock_timestamp()) then
        raise exception 'native diagnostic Key cleanup requires original fingerprint, current admin origin and closed call authority';
    end if;
    new.claimed_at:=clock_timestamp();
    return new;
end $$;
create trigger enterprise_ai_native_model_check_key_cleanup_claim_guard
    before insert or update or delete on enterprise_ai_native_model_check_key_cleanup_claim
    for each row execute function enterprise_ai_native_model_check_key_cleanup_claim_guard();

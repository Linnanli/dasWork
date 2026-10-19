-- A Desktop Main proof and an authenticated gateway observation must identify the same original case/turn.
-- This record is evidence for a later one-way call claim; it never grants gateway send permission.
create table enterprise_ai_native_model_check_case_confirmation (
    id uuid primary key,
    operation_id uuid not null references enterprise_ai_native_model_check_intent(operation_id),
    case_id varchar(64) not null check (case_id in ('connection','chinese','tools_request','tools_result',
        'multi_turn_first','multi_turn_second','streaming')),
    hold_id uuid not null unique references enterprise_ai_native_model_check_request_hold(id),
    execution_instance_id uuid not null references enterprise_ai_execution_instance(id),
    session_ref uuid not null references enterprise_ai_desktop_session(ref),
    actor_id bigint not null,
    actor_auth_version bigint not null,
    signature_hash char(64) not null check (signature_hash ~ '^[0-9a-f]{64}$'),
    confirmed_at timestamptz not null default clock_timestamp(),
    unique (operation_id,case_id)
);
create index enterprise_ai_native_model_check_case_confirmation_operation
    on enterprise_ai_native_model_check_case_confirmation(operation_id,confirmed_at,id);

create function enterprise_ai_native_model_check_case_confirmation_guard() returns trigger language plpgsql as $$
declare source enterprise_ai_native_model_check_request_hold%rowtype;
        operation enterprise_ai_operation%rowtype;
        intent enterprise_ai_native_model_check_intent%rowtype;
        proof enterprise_ai_execution_instance%rowtype;
        session enterprise_ai_desktop_session%rowtype;
        identity enterprise_ai_gateway_service_identity%rowtype;
        instant timestamptz;
begin
    if tg_op<>'INSERT' then raise exception 'native diagnostic case confirmation is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native diagnostic case confirmation requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into source from enterprise_ai_native_model_check_request_hold where id=new.hold_id;
    select * into operation from enterprise_ai_operation where id=new.operation_id for update;
    select * into intent from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    select * into proof from enterprise_ai_execution_instance where id=new.execution_instance_id;
    select * into session from enterprise_ai_desktop_session where ref=new.session_ref for share;
    select * into identity from enterprise_ai_gateway_service_identity
        where id=source.service_id and gateway_id=source.gateway_id for share;
    instant:=clock_timestamp();
    if source.id is null or operation.id is null or intent.operation_id is null or proof.id is null
        or session.ref is null or identity.id is null or identity.state<>'LIVE'
        or source.operation_id<>new.operation_id or source.observed_at>instant or source.expires_at<=instant
        or operation.kind<>'MODEL_CHECK' or operation.execution_backend<>'LITELLM_DB_API'
        or operation.state<>'RUNNING' or operation.phase<>'CHECKING' or operation.cancel_requested
        or operation.actor_id<>new.actor_id or operation.actor_auth_version<>new.actor_auth_version
        or intent.diagnostic_protocol<>'RESPONSES' or intent.suite_id<>'main-client-appserver'
        or intent.suite_version<>'1' or intent.max_calls<>7 or intent.expires_at<=instant
        or proof.session_ref<>new.session_ref or proof.expires_at<=instant
        or session.actor_id<>new.actor_id or session.auth_version<>new.actor_auth_version
        or session.purpose<>'NORMAL' or session.revoked_at is not null or session.expires_at<=instant
        or not exists(select 1 from enterprise_ai_native_model_check_key_ack k
            where k.operation_id=new.operation_id
                and k.fingerprint=source.authenticated_key_fingerprint and k.native_expires_at>instant)
        or exists(select 1 from enterprise_ai_native_model_check_call_claim c
            where c.logical_request_id=source.logical_request_id)
    then raise exception 'native diagnostic case requires current Main and gateway identities'; end if;
    new.confirmed_at:=instant;
    return new;
end $$;
create trigger enterprise_ai_native_model_check_case_confirmation_guard
    before insert or update or delete on enterprise_ai_native_model_check_case_confirmation
    for each row execute function enterprise_ai_native_model_check_case_confirmation_guard();

-- Even internal Java callers cannot record a paid call slot from a gateway hold alone.
create function enterprise_ai_native_model_check_call_confirmation_guard() returns trigger language plpgsql as $$
declare confirmed uuid;
        instant timestamptz;
begin
    if tg_op<>'INSERT' then return new; end if;
    instant:=clock_timestamp();
    select c.id into confirmed
    from enterprise_ai_native_model_check_case_confirmation c
    join enterprise_ai_native_model_check_request_hold h on h.id=c.hold_id
    join enterprise_ai_execution_instance p on p.id=c.execution_instance_id and p.session_ref=c.session_ref
    join enterprise_ai_desktop_session s on s.ref=c.session_ref
    join enterprise_ai_operation o on o.id=c.operation_id
    where c.operation_id=new.operation_id and c.case_id=new.case_id
        and h.logical_request_id=new.logical_request_id
        and h.native_thread_id=new.native_thread_id and h.native_turn_id=new.native_turn_id
        and h.authenticated_key_fingerprint=new.authenticated_key_fingerprint
        and h.request_digest=new.request_digest
        and c.confirmed_at<=instant and h.expires_at>instant
        and p.expires_at>instant and s.expires_at>instant and s.revoked_at is null
        and s.purpose='NORMAL' and s.actor_id=c.actor_id and s.auth_version=c.actor_auth_version
        and o.actor_id=c.actor_id and o.actor_auth_version=c.actor_auth_version;
    if confirmed is null then
        raise exception 'native diagnostic call requires matching current Main confirmation';
    end if;
    return new;
end $$;
create trigger d_enterprise_ai_native_model_check_call_confirmation_guard
    before insert on enterprise_ai_native_model_check_call_claim
    for each row execute function enterprise_ai_native_model_check_call_confirmation_guard();

-- The encrypted diagnostic Key is published once, then claimed by one original Desktop Main instance.
-- CLAIMING is irreversible even if the external Redis GETDEL or client delivery fails.
create table enterprise_ai_native_model_check_key_delivery (
    operation_id uuid primary key references enterprise_ai_native_model_check_key_ack(operation_id),
    check_id uuid not null,
    fingerprint char(64) not null check (fingerprint ~ '^[0-9a-f]{64}$'),
    ciphertext_hash char(64) not null check (ciphertext_hash ~ '^[0-9a-f]{64}$'),
    expires_at timestamptz not null,
    published_at timestamptz not null default clock_timestamp(),
    state varchar(12) not null check (state in ('AVAILABLE','CLAIMING','CLAIMED')),
    session_ref uuid references enterprise_ai_desktop_session(ref),
    execution_instance_id uuid references enterprise_ai_execution_instance(id),
    claim_nonce uuid unique,
    claim_started_at timestamptz,
    consumed_at timestamptz,
    check (
        (state='AVAILABLE' and session_ref is null and execution_instance_id is null
            and claim_nonce is null and claim_started_at is null and consumed_at is null)
        or (state='CLAIMING' and session_ref is not null and execution_instance_id is not null
            and claim_nonce is not null and claim_started_at is not null and consumed_at is null)
        or (state='CLAIMED' and session_ref is not null and execution_instance_id is not null
            and claim_nonce is not null and claim_started_at is not null and consumed_at is not null)
    ),
    check (expires_at>published_at and expires_at<=published_at+interval '30 seconds')
);

create function enterprise_ai_native_model_check_key_delivery_guard() returns trigger language plpgsql as $$
declare operation enterprise_ai_operation%rowtype;
        intent enterprise_ai_native_model_check_intent%rowtype;
        ack enterprise_ai_native_model_check_key_ack%rowtype;
        latest enterprise_ai_native_model_check_key_observation%rowtype;
        session enterprise_ai_desktop_session%rowtype;
        proof enterprise_ai_execution_instance%rowtype;
        actor sys_user%rowtype;
        instant timestamptz;
begin
    if tg_op='DELETE' then raise exception 'diagnostic Key delivery history cannot be removed'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'diagnostic Key delivery requires READ COMMITTED';
    end if;
    if not exists(select 1 from enterprise_instance where id=1 and state='READY' for update) then
        raise exception 'diagnostic Key delivery requires a ready enterprise';
    end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into operation from enterprise_ai_operation where id=new.operation_id for update;
    select * into intent from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    select * into ack from enterprise_ai_native_model_check_key_ack where operation_id=new.operation_id;
    instant:=clock_timestamp();
    if operation.id is null or intent.operation_id is null or ack.operation_id is null
        or operation.kind<>'MODEL_CHECK' or operation.execution_backend<>'LITELLM_DB_API'
        or operation.state<>'RUNNING' or operation.cancel_requested
        or operation.target_type<>'MODEL' or operation.target_id<>intent.model_id
        or operation.actor_id<>intent.actor_id
        or intent.check_id<>new.check_id or intent.diagnostic_protocol<>'RESPONSES'
        or intent.suite_id<>'main-client-appserver' or intent.suite_version<>'1' or intent.max_calls<>7
        or intent.expires_at<=new.expires_at or ack.native_expires_at<=new.expires_at
        or ack.fingerprint<>new.fingerprint
        or (select count(*) from enterprise_ai_native_model_check_key_ack
            where fingerprint=new.fingerprint)<>1
        or exists(select 1 from enterprise_ai_native_credential
            where native_fingerprint=new.fingerprint)
        or exists(select 1 from enterprise_ai_native_model_check_key_cleanup_claim
            where operation_id=new.operation_id)
        or not exists(select 1 from enterprise_ai_model m
            join enterprise_ai_model_revision r on r.model_id=m.id and r.revision=intent.model_revision
            join enterprise_ai_native_model_revision n
                on (n.model_id,n.model_revision,n.price_revision)=
                    (intent.model_id,intent.model_revision,intent.price_revision)
            where m.id=intent.model_id and m.version=intent.expected_model_version
                and r.retired_at is null and r.config_digest=intent.config_digest
                and n.deployment_id=intent.deployment_id
                and n.effective_cost_digest=intent.effective_cost_digest)
    then raise exception 'diagnostic Key delivery requires its live original check and Key'; end if;

    if tg_op='INSERT' then
        if new.state<>'AVAILABLE' or operation.phase not in ('CHECK_DEPLOYING','CHECK_READY','CHECKING')
            or new.expires_at<=instant+interval '5 seconds'
            or new.expires_at>instant+interval '30 seconds'
        then raise exception 'diagnostic Key may be published only once before its short deadline'; end if;
        new.published_at:=instant;
        return new;
    end if;

    if (to_jsonb(new)-array['state','session_ref','execution_instance_id','claim_nonce','claim_started_at','consumed_at'])
        is distinct from
        (to_jsonb(old)-array['state','session_ref','execution_instance_id','claim_nonce','claim_started_at','consumed_at'])
        or not ((old.state='AVAILABLE' and new.state='CLAIMING')
            or (old.state='CLAIMING' and new.state='CLAIMED'))
        or operation.phase<>'CHECKING' or new.expires_at<=instant+interval '5 seconds'
    then raise exception 'diagnostic Key claim cannot change its source or be replayed'; end if;

    select * into session from enterprise_ai_desktop_session where ref=new.session_ref for share;
    select * into proof from enterprise_ai_execution_instance where id=new.execution_instance_id;
    select * into actor from sys_user where user_id=operation.actor_id for share;
    select * into latest from enterprise_ai_native_model_check_key_observation
        where operation_id=new.operation_id order by recorded_at desc,id desc limit 1;
    if session.ref is null or proof.id is null or actor.user_id is null
        or session.actor_id<>operation.actor_id or session.auth_version<>operation.actor_auth_version
        or session.purpose<>'NORMAL' or session.revoked_at is not null or session.expires_at<=instant
        or proof.session_ref<>session.ref or proof.expires_at<=instant
        or actor.auth_version<>session.auth_version or actor.del_flag<>'0' or actor.status<>'0'
        or actor.account_status<>'ACTIVE' or actor.credential_kind is not null
        or not exists(select 1 from sys_user_role ur join sys_role role on role.role_id=ur.role_id
            where ur.user_id=actor.user_id and role.role_key='ENTERPRISE_ADMIN'
                and role.del_flag='0' and role.status='0' for share of ur,role)
        or latest.id is null or latest.visibility<>'PRESENT' or latest.fingerprint<>ack.fingerprint
        or latest.native_expires_at<>ack.native_expires_at or latest.native_spend is null
        or latest.native_spend>=intent.max_budget
        or latest.recorded_at<instant-interval '10 seconds' or latest.recorded_at>instant
    then raise exception 'diagnostic Key claim requires the current original administrator, instance and observation'; end if;

    if old.state='AVAILABLE' then
        if new.session_ref is null or new.execution_instance_id is null or new.claim_nonce is null
            or new.claim_started_at is not null or new.consumed_at is not null
        then raise exception 'diagnostic Key claim identity is incomplete'; end if;
        new.claim_started_at:=instant;
    else
        if new.session_ref is distinct from old.session_ref
            or new.execution_instance_id is distinct from old.execution_instance_id
            or new.claim_nonce is distinct from old.claim_nonce
            or new.claim_started_at is distinct from old.claim_started_at
            or new.consumed_at is not null
        then raise exception 'diagnostic Key claim owner cannot change'; end if;
        new.consumed_at:=instant;
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_model_check_key_delivery_guard
    before insert or update or delete on enterprise_ai_native_model_check_key_delivery
    for each row execute function enterprise_ai_native_model_check_key_delivery_guard();

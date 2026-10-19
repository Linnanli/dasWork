-- A diagnostic Key has one irreversible native issuance opportunity. No call authority is granted here.
create table enterprise_ai_native_model_check_key_claim (
    operation_id uuid primary key references enterprise_ai_native_model_check_intent(operation_id),
    send_claim uuid not null unique,
    sender_event_id uuid not null references enterprise_ai_integration_outbox(id),
    sender_worker_id uuid not null,
    sender_fence bigint not null check(sender_fence>0),
    sender_operation_version bigint not null check(sender_operation_version>0),
    sender_command_id varchar(128) not null references enterprise_command(command_id),
    sender_actor_id bigint not null check(sender_actor_id>0),
    sender_auth_version bigint not null check(sender_auth_version>0),
    sender_session_ref uuid not null references enterprise_ai_origin_session(ref),
    claimed_at timestamptz not null default clock_timestamp(),
    unique(operation_id,send_claim)
);
create table enterprise_ai_native_model_check_key_ack (
    operation_id uuid primary key,
    send_claim uuid not null,
    fingerprint char(64) not null check(fingerprint ~ '^[0-9a-f]{64}$'),
    native_expires_at timestamptz not null,
    recorded_at timestamptz not null default clock_timestamp(),
    foreign key(operation_id,send_claim)
        references enterprise_ai_native_model_check_key_claim(operation_id,send_claim)
);
create table enterprise_ai_native_model_check_key_observation (
    id uuid primary key,
    operation_id uuid not null references enterprise_ai_native_model_check_key_claim(operation_id),
    visibility varchar(16) not null check(visibility in ('PRESENT','MISSING','UNKNOWN')),
    fingerprint char(64) check(fingerprint ~ '^[0-9a-f]{64}$'),
    native_expires_at timestamptz,
    native_spend numeric check(native_spend>=0),
    recorded_at timestamptz not null default clock_timestamp(),
    check ((visibility='PRESENT' and fingerprint is not null and native_expires_at is not null and native_spend is not null)
        or (visibility<>'PRESENT' and fingerprint is null and native_expires_at is null and native_spend is null))
);
create index enterprise_ai_native_model_check_key_observed_at
    on enterprise_ai_native_model_check_key_observation(operation_id,recorded_at,id);

create function enterprise_ai_native_model_check_key_claim_guard() returns trigger language plpgsql as $$
declare o enterprise_ai_operation%rowtype; i enterprise_ai_native_model_check_intent%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'native diagnostic Key issuance claim is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native diagnostic Key claim requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    select * into i from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    if o.id is null or i.operation_id is null or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'MODEL_CHECK'
        or o.state<>'RUNNING' or o.phase<>'CHECK_DEPLOYING' or o.cancel_requested
        or o.version<>new.sender_operation_version or o.target_type<>'MODEL' or o.target_id<>i.model_id
        or i.expires_at<=clock_timestamp()+interval '12 seconds'
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_model_revision r
            on r.model_id=m.id and r.revision=i.model_revision
            join enterprise_ai_native_model_revision n
            on (n.model_id,n.model_revision,n.price_revision)=(i.model_id,i.model_revision,i.price_revision)
            join enterprise_ai_native_model_intent creator
            on (creator.model_id,creator.model_revision,creator.price_revision)=(n.model_id,n.model_revision,n.price_revision)
            where m.id=i.model_id and m.version=i.expected_model_version and r.retired_at is null
                and r.config_digest=i.config_digest and n.deployment_id=i.deployment_id
                and n.effective_cost_digest=i.effective_cost_digest
                and creator.send_state='SEND_CLAIMED' and creator.write_ack_at is not null and creator.cancelled_at is null)
        or not exists(select 1 from enterprise_ai_integration_outbox e
            where e.id=new.sender_event_id and e.operation_id=o.id and e.worker_id=new.sender_worker_id
                and e.fence=new.sender_fence and e.claimed_operation_version=o.version
                and e.state='CLAIMED' and e.lease_until>clock_timestamp()
                and e.event_type in ('EXECUTE','RECONCILE'))
        or not exists(select 1 from enterprise_ai_origin_session s
            where s.ref=new.sender_session_ref and s.actor_id=new.sender_actor_id
                and s.auth_version=new.sender_auth_version and s.revoked_at is null
                and s.expires_at>clock_timestamp())
        or not ((new.sender_command_id=o.origin_command_id and new.sender_actor_id=o.actor_id
                and new.sender_auth_version=o.actor_auth_version and new.sender_session_ref=o.origin_session_ref
                and not exists(select 1 from enterprise_ai_operation_authorization a
                    where a.operation_id=o.id and a.operation_version<=o.version))
            or exists(select 1 from enterprise_ai_operation_authorization a
                where a.operation_id=o.id and a.operation_version<=o.version
                    and a.command_id=new.sender_command_id and a.actor_id=new.sender_actor_id
                    and a.actor_auth_version=new.sender_auth_version and a.origin_session_ref=new.sender_session_ref
                    and a.action='RECONCILE'
                    and not exists(select 1 from enterprise_ai_operation_authorization later
                        where later.operation_id=o.id and later.operation_version>a.operation_version
                            and later.operation_version<=o.version))) then
        raise exception 'native diagnostic Key claim requires current original candidate and fenced authority';
    end if;
    new.claimed_at:=clock_timestamp();
    return new;
end $$;
create trigger enterprise_ai_native_model_check_key_claim_guard
    before insert or update or delete on enterprise_ai_native_model_check_key_claim
    for each row execute function enterprise_ai_native_model_check_key_claim_guard();

create function enterprise_ai_native_model_check_key_fact_guard() returns trigger language plpgsql as $$
declare deadline timestamptz;
begin
    if tg_op<>'INSERT' then raise exception 'retained native diagnostic Key fact is immutable'; end if;
    perform id from enterprise_instance where id=1 for update;
    select expires_at into deadline from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    if deadline is null or (tg_table_name='enterprise_ai_native_model_check_key_ack'
        and new.native_expires_at>deadline) or (tg_table_name='enterprise_ai_native_model_check_key_observation'
        and new.native_expires_at is not null and new.native_expires_at>deadline) then
        raise exception 'native diagnostic Key fact exceeds original expiry';
    end if;
    new.recorded_at:=clock_timestamp();
    return new;
end $$;
create trigger enterprise_ai_native_model_check_key_ack_guard
    before insert or update or delete on enterprise_ai_native_model_check_key_ack
    for each row execute function enterprise_ai_native_model_check_key_fact_guard();
create trigger enterprise_ai_native_model_check_key_observation_guard
    before insert or update or delete on enterprise_ai_native_model_check_key_observation
    for each row execute function enterprise_ai_native_model_check_key_fact_guard();

-- Per-original-target once-send bookkeeping. These rows do not certify serving-set/drain authority.
-- No public handler, native send phase, dependency removal or retirement-success permission is introduced.
create table enterprise_ai_native_model_delete_claim (
    operation_id uuid not null, price_revision bigint not null,
    send_claim uuid not null unique,
    sender_event_id uuid not null references enterprise_ai_integration_outbox(id),
    sender_worker_id uuid not null, sender_fence bigint not null check(sender_fence>0),
    sender_operation_version bigint not null check(sender_operation_version>0),
    sender_command_id varchar(128) not null references enterprise_command(command_id),
    sender_actor_id bigint not null check(sender_actor_id>0), sender_auth_version bigint not null check(sender_auth_version>0),
    sender_session_ref uuid not null references enterprise_ai_origin_session(ref),
    claimed_at timestamptz not null default clock_timestamp(),
    primary key(operation_id,price_revision), unique(operation_id,price_revision,send_claim),
    foreign key(operation_id,price_revision) references enterprise_ai_native_model_retirement_target(operation_id,price_revision)
);
create table enterprise_ai_native_model_delete_ack (
    operation_id uuid not null, price_revision bigint not null, send_claim uuid not null,
    recorded_at timestamptz not null default clock_timestamp(),
    primary key(operation_id,price_revision),
    foreign key(operation_id,price_revision,send_claim)
        references enterprise_ai_native_model_delete_claim(operation_id,price_revision,send_claim)
);
create table enterprise_ai_native_model_delete_observation (
    id uuid primary key, operation_id uuid not null, price_revision bigint not null,
    scope varchar(16) not null check(scope='PROCESS_LOCAL'),
    visibility varchar(16) not null check(visibility in ('PRESENT','NOT_VISIBLE','UNKNOWN')),
    recorded_at timestamptz not null default clock_timestamp(),
    foreign key(operation_id,price_revision) references enterprise_ai_native_model_delete_claim(operation_id,price_revision)
);

create function enterprise_ai_native_model_delete_claim_guard() returns trigger language plpgsql as $$
declare o enterprise_ai_operation%rowtype; p enterprise_ai_native_model_retirement_intent%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'native model deletion send cannot be reset, replaced or removed'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native model deletion claim requires READ COMMITTED';
    end if;
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    select * into p from enterprise_ai_native_model_retirement_intent where operation_id=new.operation_id;
    if o.id is null or p.operation_id is null or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'REVISION_RETIRE'
        or o.state<>'RUNNING' or o.phase<>'DRAINING' or o.cancel_requested or o.version<>new.sender_operation_version
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_model_revision r on r.model_id=m.id
            where m.id=p.model_id and m.version=p.expected_model_version and r.revision=p.model_revision
                and r.retired_at is null and not (m.enabled and m.active_revision=p.model_revision))
        or not exists(select 1 from enterprise_ai_native_model_retirement_target t
            join enterprise_ai_native_model_intent i on i.operation_id=t.create_operation_id
            where t.operation_id=new.operation_id and t.price_revision=new.price_revision and t.creator_disposition='ACKNOWLEDGED'
                and i.send_state='SEND_CLAIMED' and i.write_ack_at is not null)
        or not exists(select 1 from enterprise_ai_integration_outbox e where e.id=new.sender_event_id and e.operation_id=o.id
            and e.worker_id=new.sender_worker_id and e.fence=new.sender_fence and e.claimed_operation_version=o.version
            and e.state='CLAIMED' and e.lease_until>clock_timestamp() and e.event_type in ('EXECUTE','RECONCILE'))
        or not exists(select 1 from enterprise_ai_origin_session s where s.ref=new.sender_session_ref and s.actor_id=new.sender_actor_id
            and s.auth_version=new.sender_auth_version and s.revoked_at is null and s.expires_at>clock_timestamp())
        or not ((new.sender_command_id=o.origin_command_id and new.sender_actor_id=o.actor_id
                and new.sender_auth_version=o.actor_auth_version and new.sender_session_ref=o.origin_session_ref
                and not exists(select 1 from enterprise_ai_operation_authorization a where a.operation_id=o.id and a.operation_version<=o.version))
            or exists(select 1 from enterprise_ai_operation_authorization a where a.operation_id=o.id and a.operation_version<=o.version
                and a.command_id=new.sender_command_id and a.actor_id=new.sender_actor_id and a.actor_auth_version=new.sender_auth_version
                and a.origin_session_ref=new.sender_session_ref and a.action='RECONCILE'
                and not exists(select 1 from enterprise_ai_operation_authorization later where later.operation_id=o.id
                    and later.operation_version>a.operation_version and later.operation_version<=o.version))) then
        raise exception 'native model deletion claim requires its current original target and fenced authority';
    end if;
    -- Physical original source rows remain blockers. The future sender must independently establish current serving/drain proof.
    if exists(select 1 from enterprise_ai_revision_retirement_dependency where model_id=p.model_id and revision=p.model_revision
        and dependency_type not in ('NATIVE_MODEL','NATIVE_MODEL_INTENT')) then
        raise exception 'native model deletion claim requires authoritative business dependency completion';
    end if;
    new.claimed_at:=clock_timestamp();
    return new;
end $$;
create trigger enterprise_ai_native_model_delete_claim_guard before insert or update or delete on enterprise_ai_native_model_delete_claim
    for each row execute function enterprise_ai_native_model_delete_claim_guard();

create function enterprise_ai_native_model_delete_fact_guard() returns trigger language plpgsql as $$
begin
    if tg_op<>'INSERT' then raise exception 'retained original native deletion fact'; end if;
    perform id from enterprise_instance where id=1 for update;
    new.recorded_at:=clock_timestamp();
    return new;
end $$;
create trigger enterprise_ai_native_model_delete_ack_guard before insert or update or delete on enterprise_ai_native_model_delete_ack
    for each row execute function enterprise_ai_native_model_delete_fact_guard();
create trigger enterprise_ai_native_model_delete_observation_guard before insert or update or delete on enterprise_ai_native_model_delete_observation
    for each row execute function enterprise_ai_native_model_delete_fact_guard();

create index enterprise_ai_native_model_delete_observed_at
    on enterprise_ai_native_model_delete_observation(operation_id,price_revision,recorded_at,id);

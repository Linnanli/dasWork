-- A temporal owner over the existing task/generation/binding chain. This grants no model or dispatch permission.
create table enterprise_ai_binding_lease (
    id uuid primary key,
    binding_id uuid not null unique references enterprise_ai_binding(id),
    task_id uuid not null,
    generation bigint not null,
    session_ref uuid not null,
    execution_instance_id uuid not null,
    policy_epoch bigint not null check(policy_epoch>0),
    sequence bigint not null default 1 check(sequence>0),
    issued_at timestamptz not null,
    renewed_at timestamptz not null,
    expires_at timestamptz not null,
    state varchar(8) not null default 'LIVE' check(state in ('LIVE','REVOKED','EXPIRED')),
    revoked_at timestamptz,
    unique(id,binding_id,task_id,generation),
    foreign key(task_id,generation) references enterprise_ai_generation(task_id,generation),
    check(renewed_at>=issued_at and expires_at=renewed_at+interval '300 seconds'),
    check((state='REVOKED')=(revoked_at is not null))
);
create table enterprise_ai_binding_lease_event (
    lease_id uuid not null references enterprise_ai_binding_lease(id),
    sequence bigint not null check(sequence>0),
    event_type varchar(8) not null check(event_type in ('ISSUED','RENEWED','REVOKED','EXPIRED')),
    policy_epoch bigint not null check(policy_epoch>0),
    expires_at timestamptz not null,
    created_at timestamptz not null default clock_timestamp(),
    primary key(lease_id,sequence)
);
create trigger enterprise_ai_binding_lease_event_immutable before update or delete on enterprise_ai_binding_lease_event
    for each row execute function enterprise_ai_reject_snapshot_mutation();

-- Direct SQL writers obey the same root-before-control order as enterprise commands and Java gateway owners.
create or replace function enterprise_ai_accounting_control_lock() returns trigger language plpgsql as $$
begin
    perform id from enterprise_instance where id=1 for update;
    if not found then raise exception 'enterprise instance is unavailable'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not found then raise exception 'accounting control is unavailable'; end if;
    return new;
end $$;
create trigger enterprise_ai_binding_lease_control before insert or update on enterprise_ai_binding_lease
    for each row execute function enterprise_ai_accounting_control_lock();

create function enterprise_ai_binding_lease_guard() returns trigger language plpgsql as $$
declare context record;
begin
    if tg_op='DELETE' then raise exception 'retained binding lease'; end if;
    if tg_op='INSERT' then
        if new.state<>'LIVE' or new.sequence<>1 or new.renewed_at<>new.issued_at or new.issued_at>clock_timestamp()
            or new.issued_at<clock_timestamp()-interval '10 seconds' then raise exception 'lease must originate from current PG time'; end if;
    else
        if (to_jsonb(new)-array['policy_epoch','sequence','renewed_at','expires_at','state','revoked_at'])<>
            (to_jsonb(old)-array['policy_epoch','sequence','renewed_at','expires_at','state','revoked_at'])
            or new.sequence<>old.sequence+1 or old.state<>'LIVE' then raise exception 'immutable or terminal binding lease'; end if;
        if new.state='LIVE' then
            if old.expires_at<=clock_timestamp() or new.renewed_at<=old.renewed_at
                or new.renewed_at>clock_timestamp() or new.renewed_at<clock_timestamp()-interval '10 seconds'
                or new.expires_at<=old.expires_at then raise exception 'expired lease cannot be revived'; end if;
        elsif new.renewed_at<>old.renewed_at or new.expires_at<>old.expires_at or new.policy_epoch<>old.policy_epoch then
            raise exception 'revocation cannot change original lease interval';
        elsif new.state='EXPIRED' and old.expires_at>clock_timestamp() then raise exception 'live lease cannot be marked expired';
        elsif new.state='REVOKED' and (new.revoked_at>clock_timestamp() or new.revoked_at<clock_timestamp()-interval '10 seconds') then
            raise exception 'revocation must use PG time';
        end if;
    end if;
    if new.state='LIVE' then
        select b.task_id,b.generation,g.session_ref,g.execution_instance_id,b.state binding_state,g.state generation_state,t.state task_state,c.policy_epoch
            into context from enterprise_ai_binding b join enterprise_ai_generation g using(task_id,generation)
            join enterprise_ai_task t on t.id=b.task_id cross join enterprise_ai_control_state c where b.id=new.binding_id and c.instance_id=1;
        if not found or context.task_id<>new.task_id or context.generation<>new.generation or context.session_ref<>new.session_ref
            or context.execution_instance_id<>new.execution_instance_id or context.binding_state<>'ACTIVE'
            or context.generation_state not in ('READY','RUNNING') or context.task_state not in ('READY','RUNNING')
            or context.policy_epoch<>new.policy_epoch then raise exception 'binding lease owner or current context differs'; end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_binding_lease_identity before insert or update or delete on enterprise_ai_binding_lease
    for each row execute function enterprise_ai_binding_lease_guard();

create function enterprise_ai_binding_lease_event_guard() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_ai_binding_lease l where l.id=new.lease_id and l.sequence=new.sequence
        and l.expires_at=new.expires_at and l.policy_epoch=new.policy_epoch
        and new.event_type=case when l.state='REVOKED' then 'REVOKED' when l.state='EXPIRED' then 'EXPIRED'
            when l.sequence=1 then 'ISSUED' else 'RENEWED' end) then raise exception 'lease event differs from current transition'; end if;
    return new;
end $$;
create trigger enterprise_ai_binding_lease_event_guard before insert on enterprise_ai_binding_lease_event
    for each row execute function enterprise_ai_binding_lease_event_guard();
create function enterprise_ai_binding_lease_totals_guard() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_ai_binding_lease_event e where e.lease_id=new.id and e.sequence=new.sequence
        and e.policy_epoch=new.policy_epoch and e.expires_at=new.expires_at
        and e.event_type=case when new.state='REVOKED' then 'REVOKED' when new.state='EXPIRED' then 'EXPIRED'
            when new.sequence=1 then 'ISSUED' else 'RENEWED' end)
        or (select count(*) from enterprise_ai_binding_lease_event e where e.lease_id=new.id and e.sequence<=new.sequence)<>new.sequence then
        raise exception 'lease transition history is incomplete'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_binding_lease_history after insert or update on enterprise_ai_binding_lease
    deferrable initially deferred for each row execute function enterprise_ai_binding_lease_totals_guard();

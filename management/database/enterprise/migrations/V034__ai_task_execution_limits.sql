-- Frozen task-wide limits and exact retained attempt ownership. No runtime, binding or dispatch grant.
create table enterprise_ai_task_execution_limit (
    task_id uuid primary key references enterprise_ai_task(id),
    policy_ref varchar(128) not null check (policy_ref ~ '^TASK_LIMITS_V1:[0-9a-f]{64}$'),
    max_calls bigint not null check (max_calls>0),
    max_active_millis bigint not null check (max_active_millis>0),
    max_consecutive_failures bigint not null check (max_consecutive_failures>0),
    frozen_at timestamptz not null default clock_timestamp()
);
create table enterprise_ai_task_execution_pointer (
    task_id uuid primary key references enterprise_ai_task_execution_limit(task_id),
    generation bigint,
    native_thread_id varchar(128),
    version bigint not null default 1 check (version>0),
    check ((generation is null)=(native_thread_id is null)),
    foreign key(task_id,generation) references enterprise_ai_generation(task_id,generation) deferrable initially deferred
);
create table enterprise_ai_task_generation_clock (
    task_id uuid not null,
    generation bigint not null,
    native_thread_id varchar(128) not null,
    opened_at timestamptz not null default clock_timestamp(),
    state varchar(8) not null default 'OPEN' check (state in ('OPEN','UNKNOWN')),
    primary key(task_id,generation),
    foreign key(task_id,generation) references enterprise_ai_generation(task_id,generation),
    foreign key(task_id) references enterprise_ai_task_execution_limit(task_id)
);
create table enterprise_ai_task_attempt_call (
    attempt_id uuid primary key references enterprise_ai_attempt(id),
    task_id uuid not null,
    generation bigint not null,
    state varchar(8) not null check (state in ('HELD','CONSUMED','RELEASED')),
    consumed_at timestamptz,
    consumed_sequence bigint,
    unique(task_id,consumed_sequence),
    check ((state='CONSUMED' and consumed_at is not null and consumed_sequence is not null)
        or (state<>'CONSUMED' and consumed_at is null and consumed_sequence is null)),
    check (consumed_sequence is null or consumed_sequence>0),
    foreign key(task_id,generation) references enterprise_ai_task_generation_clock(task_id,generation)
);

create function enterprise_ai_task_limit_guard() returns trigger language plpgsql as $$
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    perform id from enterprise_ai_task where id=new.task_id for update;
    if tg_op<>'INSERT' then raise exception 'TASK_EXECUTION_LIMIT_IMMUTABLE'; end if;
    if new.policy_ref<>'TASK_LIMITS_V1:'||encode(sha256(convert_to(format('{"maxCalls":"%s","maxActiveMillis":"%s","maxConsecutiveFailures":"%s"}',
        new.max_calls,new.max_active_millis,new.max_consecutive_failures),'UTF8')),'hex') then raise exception 'TASK_LIMIT_POLICY_DIGEST_INVALID'; end if;
    if exists(select 1 from enterprise_ai_generation where task_id=new.task_id)
        or exists(select 1 from enterprise_ai_request where task_id=new.task_id)
    then raise exception 'TASK_EXECUTION_HISTORY_UNAVAILABLE'; end if;
    new.frozen_at=clock_timestamp();
    return new;
end $$;
create trigger enterprise_ai_task_limit_immutable before insert or update or delete on enterprise_ai_task_execution_limit
    for each row execute function enterprise_ai_task_limit_guard();

create function enterprise_ai_task_execution_lock() returns trigger language plpgsql as $$
declare task uuid;
begin
    if tg_table_name='enterprise_ai_attempt' then select task_id into task from enterprise_ai_request where id=new.request_id;
    else task=new.task_id; end if;
    if exists(select 1 from enterprise_ai_task_execution_limit where task_id=task)
        or exists(select 1 from enterprise_ai_desktop_task_owner where task_id=task) then
        perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
        perform id from enterprise_ai_task where id=task for update;
        if not exists(select 1 from enterprise_ai_task_execution_limit where task_id=task) then raise exception 'TASK_LIMITS_NOT_CONFIGURED'; end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_task_generation_lock before insert or update on enterprise_ai_generation
    for each row execute function enterprise_ai_task_execution_lock();
create trigger enterprise_ai_task_request_lock before insert on enterprise_ai_request
    for each row execute function enterprise_ai_task_execution_lock();
create trigger enterprise_ai_task_attempt_lock before insert or update on enterprise_ai_attempt
    for each row execute function enterprise_ai_task_execution_lock();

-- This clock is a conservative active-time upper bound, including preparation and UNKNOWN.
-- CLOSED metadata, cancelled streams and settled costs do not close it. A future independently
-- verified native-stop owner must add a distinct versioned closure contract, never a fabricated timestamp.
create function enterprise_ai_task_clock_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'TASK_GENERATION_CLOCK_RETAINED'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    perform id from enterprise_ai_task where id=new.task_id for update;
    if tg_op='INSERT' then
        if not exists(select 1 from enterprise_ai_generation g where g.task_id=new.task_id and g.generation=new.generation
            and g.thread_id=new.native_thread_id and g.state in ('READY','RUNNING'))
        then raise exception 'TASK_GENERATION_CLOCK_OWNER_INVALID'; end if;
        new.opened_at=clock_timestamp();new.state='OPEN';
    elsif (to_jsonb(new)-'state')<>(to_jsonb(old)-'state') or old.state='UNKNOWN' or new.state<>'UNKNOWN' then
        raise exception 'TASK_GENERATION_CLOCK_IMMUTABLE';
    end if;
    return new;
end $$;
create trigger enterprise_ai_task_clock_immutable before insert or update or delete on enterprise_ai_task_generation_clock
    for each row execute function enterprise_ai_task_clock_guard();

create function enterprise_ai_task_pointer_guard() returns trigger language plpgsql as $$
declare expected bigint; thread varchar(128);
begin
    if tg_op='DELETE' then raise exception 'TASK_EXECUTION_POINTER_RETAINED'; end if;
    if tg_op='INSERT' then
        if new.generation is not null or new.native_thread_id is not null or new.version<>1 then
            raise exception 'TASK_EXECUTION_POINTER_INITIAL_INVALID'; end if;
    else
        if new.task_id<>old.task_id or new.version<>old.version+1 then raise exception 'TASK_EXECUTION_POINTER_IMMUTABLE'; end if;
        select max(generation) into expected from enterprise_ai_task_generation_clock where task_id=new.task_id;
        select native_thread_id into thread from enterprise_ai_task_generation_clock where task_id=new.task_id and generation=expected;
        if expected is null or new.generation is distinct from expected or new.native_thread_id is distinct from thread
            or old.generation is not null then raise exception 'TASK_EXECUTION_POINTER_SOURCE_UNAVAILABLE'; end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_task_pointer_immutable before insert or update or delete on enterprise_ai_task_execution_pointer
    for each row execute function enterprise_ai_task_pointer_guard();

create function enterprise_ai_task_generation_tracking() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_ai_task_execution_limit where task_id=new.task_id) then return new; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    perform id from enterprise_ai_task where id=new.task_id for update;
    if tg_op='INSERT' then
        if new.generation<>1 or new.thread_id is null or new.state not in ('READY','RUNNING')
            or exists(select 1 from enterprise_ai_task_generation_clock where task_id=new.task_id)
            or not exists(select 1 from enterprise_ai_task_execution_pointer where task_id=new.task_id and generation is null)
        then raise exception 'TASK_PRIOR_EXECUTION_UNRESOLVED'; end if;
        if exists(select 1 from enterprise_ai_desktop_task_owner where task_id=new.task_id)
            and not exists(select 1 from enterprise_ai_task_thread where task_id=new.task_id and native_thread_id=new.thread_id)
        then raise exception 'TASK_THREAD_NOT_OWNED'; end if;
        insert into enterprise_ai_task_generation_clock(task_id,generation,native_thread_id) values(new.task_id,new.generation,new.thread_id);
        update enterprise_ai_task_execution_pointer set generation=new.generation,native_thread_id=new.thread_id,version=version+1 where task_id=new.task_id;
    elsif new.state in ('STOPPING','CLOSED') then
        update enterprise_ai_task_generation_clock set state='UNKNOWN' where task_id=new.task_id and generation=new.generation and state='OPEN';
    end if;
    return new;
end $$;
create trigger enterprise_ai_task_generation_tracked after insert or update on enterprise_ai_generation
    for each row execute function enterprise_ai_task_generation_tracking();

create function enterprise_ai_task_attempt_limit() returns trigger language plpgsql as $$
declare task uuid; gen bigint; limits enterprise_ai_task_execution_limit; used bigint; pending bigint; failures bigint; active_millis numeric; next_sequence bigint; last_success bigint;
begin
    select task_id,generation into task,gen from enterprise_ai_request where id=new.request_id;
    if not exists(select 1 from enterprise_ai_task_execution_limit where task_id=task) then
        if exists(select 1 from enterprise_ai_desktop_task_owner where task_id=task) then raise exception 'TASK_LIMITS_NOT_CONFIGURED'; end if;
        return new; -- Historical internal accounting rows are not upgraded to execution permission.
    end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    perform id from enterprise_ai_task where id=task for update;
    select * into limits from enterprise_ai_task_execution_limit where task_id=task;
    if tg_op='INSERT' or (new.dispatch_state='DISPATCHED' and old.dispatch_state='RESERVED') then
        if not exists(select 1 from enterprise_ai_task_execution_pointer p join enterprise_ai_generation g
            on g.task_id=p.task_id and g.generation=p.generation join enterprise_ai_task_generation_clock c on c.task_id=g.task_id and c.generation=g.generation
            where p.task_id=task and p.generation=gen and c.state='OPEN'
            and p.native_thread_id=g.thread_id and g.state in ('READY','RUNNING'))
            or not exists(select 1 from enterprise_ai_task where id=task and state in ('READY','RUNNING'))
        then raise exception 'TASK_EXECUTION_POINTER_SOURCE_UNAVAILABLE'; end if;
        select count(*) filter(where state='CONSUMED'),count(*) filter(where state='HELD') into used,pending
            from enterprise_ai_task_attempt_call where task_id=task;
        if used+pending+(case when tg_op='INSERT' then 1 else 0 end)>limits.max_calls then raise exception 'TASK_CALL_LIMIT_EXCEEDED'; end if;
        select max(c.consumed_sequence) into last_success from enterprise_ai_task_attempt_call c
            join enterprise_ai_attempt a on a.id=c.attempt_id where c.task_id=task and a.dispatch_state='SUCCEEDED';
        select count(*) into failures from enterprise_ai_task_attempt_call c join enterprise_ai_attempt a on a.id=c.attempt_id
            where c.task_id=task and c.state='CONSUMED' and (a.dispatch_state in ('DISPATCHED','UNKNOWN')
                or (c.consumed_sequence>coalesce(last_success,0) and a.dispatch_state in ('FAILED','CANCELLED')));
        if failures+pending+(case when tg_op='INSERT' then 1 else 0 end)>limits.max_consecutive_failures then raise exception 'TASK_FAILURE_LIMIT_EXCEEDED'; end if;
        select ceil(coalesce(sum(extract(epoch from (clock_timestamp()-opened_at))*1000),0)) into active_millis
            from enterprise_ai_task_generation_clock where task_id=task;
        if active_millis<0 then raise exception 'TASK_COUNTERS_UNAVAILABLE'; end if;
        if active_millis>=limits.max_active_millis then raise exception 'TASK_ACTIVE_TIME_LIMIT_EXCEEDED'; end if;
    end if;
    if tg_op='INSERT' then
        if new.dispatch_state<>'RESERVED' then raise exception 'TASK_ATTEMPT_MUST_RESERVE_FIRST'; end if;
        insert into enterprise_ai_task_attempt_call(attempt_id,task_id,generation,state) values(new.id,task,gen,'HELD');
    elsif old.dispatch_state='RESERVED' and new.dispatch_state='DISPATCHED' then
        select coalesce(max(consumed_sequence),0)+1 into next_sequence from enterprise_ai_task_attempt_call where task_id=task;
        update enterprise_ai_task_attempt_call set state='CONSUMED',consumed_at=clock_timestamp(),consumed_sequence=next_sequence where attempt_id=new.id and state='HELD';
        if not found then raise exception 'TASK_CALL_RESERVATION_UNAVAILABLE'; end if;
    elsif old.dispatch_state='RESERVED' and new.dispatch_state='REJECTED' and new.accounting_state='RELEASED' then
        update enterprise_ai_task_attempt_call set state='RELEASED' where attempt_id=new.id and state='HELD';
        if not found then raise exception 'TASK_CALL_RESERVATION_UNAVAILABLE'; end if;
    elsif new.dispatch_state='DISPATCHED' and old.dispatch_state<>'DISPATCHED' then raise exception 'TASK_ATTEMPT_CANNOT_REDISPATCH';
    elsif old.dispatch_state='RESERVED' and new.dispatch_state<>'RESERVED' then raise exception 'TASK_ATTEMPT_DISPATCH_SOURCE_INVALID';
    elsif old.dispatch_state in ('SUCCEEDED','FAILED','CANCELLED','REJECTED') and new.dispatch_state<>old.dispatch_state then raise exception 'TASK_ATTEMPT_TERMINAL_IMMUTABLE';
    elsif old.dispatch_state<>'RESERVED' and new.dispatch_state='RESERVED' then raise exception 'TASK_ATTEMPT_CANNOT_RESET';
    end if;
    return new;
end $$;
-- AFTER runs with the real attempt FK present; errors roll back request/body/budget and these slots together.
create trigger enterprise_ai_task_attempt_tracked after insert or update on enterprise_ai_attempt
    for each row execute function enterprise_ai_task_attempt_limit();

create function enterprise_ai_task_call_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'TASK_CALL_HISTORY_RETAINED'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    perform id from enterprise_ai_task where id=new.task_id for update;
    if tg_op='INSERT' then
        if new.state<>'HELD' or not exists(select 1 from enterprise_ai_attempt a join enterprise_ai_request r on r.id=a.request_id
            where a.id=new.attempt_id and r.task_id=new.task_id and r.generation=new.generation and a.dispatch_state='RESERVED')
        then raise exception 'TASK_CALL_OWNER_INVALID'; end if;
    else
        if new.attempt_id<>old.attempt_id or new.task_id<>old.task_id or new.generation<>old.generation
            or old.state<>'HELD' or new.state not in ('CONSUMED','RELEASED') then raise exception 'TASK_CALL_IDENTITY_IMMUTABLE'; end if;
        if new.state='CONSUMED' then
            if not exists(select 1 from enterprise_ai_attempt where id=new.attempt_id and dispatch_state='DISPATCHED') then raise exception 'TASK_CALL_DISPATCH_SOURCE_INVALID'; end if;
            new.consumed_at=clock_timestamp();
        elsif not exists(select 1 from enterprise_ai_attempt where id=new.attempt_id and dispatch_state='REJECTED' and accounting_state='RELEASED') then
            raise exception 'TASK_CALL_RELEASE_SOURCE_INVALID';
        end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_task_call_immutable before insert or update or delete on enterprise_ai_task_attempt_call
    for each row execute function enterprise_ai_task_call_guard();

create function enterprise_ai_task_execution_source_guard() returns trigger language plpgsql as $$
declare task uuid;
begin
    if tg_table_name='enterprise_ai_attempt' then select task_id into task from enterprise_ai_request where id=new.request_id;
    else task=new.task_id; end if;
    if not exists(select 1 from enterprise_ai_task_execution_limit where task_id=task) then return new; end if;
    if (select count(*) from enterprise_ai_task_execution_pointer where task_id=task)<>1
        or (select count(*) from enterprise_ai_task_generation_clock where task_id=task)<>(select count(*) from enterprise_ai_generation where task_id=task)
        or exists(select 1 from enterprise_ai_task_execution_pointer p where p.task_id=task and p.generation is distinct from
            (select max(generation) from enterprise_ai_task_generation_clock where task_id=task))
        or exists(select 1 from enterprise_ai_attempt a join enterprise_ai_request r on r.id=a.request_id
            left join enterprise_ai_task_attempt_call c on c.attempt_id=a.id where r.task_id=task and (c.attempt_id is null
                or c.task_id<>task or c.generation<>r.generation
                or (c.state='HELD' and a.dispatch_state<>'RESERVED')
                or (c.state='CONSUMED' and a.dispatch_state not in ('DISPATCHED','UNKNOWN','SUCCEEDED','FAILED','CANCELLED'))
                or (c.state='RELEASED' and (a.dispatch_state<>'REJECTED' or a.accounting_state<>'RELEASED'))))
    then raise exception 'TASK_EXECUTION_SOURCE_INCOMPLETE'; end if;
    return new;
end $$;
create constraint trigger enterprise_ai_task_limit_source after insert on enterprise_ai_task_execution_limit
    deferrable initially deferred for each row execute function enterprise_ai_task_execution_source_guard();
create constraint trigger enterprise_ai_task_pointer_source after insert or update on enterprise_ai_task_execution_pointer
    deferrable initially deferred for each row execute function enterprise_ai_task_execution_source_guard();
create constraint trigger enterprise_ai_task_generation_source after insert or update on enterprise_ai_generation
    deferrable initially deferred for each row execute function enterprise_ai_task_execution_source_guard();
create constraint trigger enterprise_ai_task_attempt_source after insert or update on enterprise_ai_attempt
    deferrable initially deferred for each row execute function enterprise_ai_task_execution_source_guard();
create constraint trigger enterprise_ai_task_call_source after insert or update on enterprise_ai_task_attempt_call
    deferrable initially deferred for each row execute function enterprise_ai_task_execution_source_guard();

-- Original native holds share the task's frozen non-monetary limits with retained legacy calls.
-- No amount ledger, execution grant, runtime qualification, business success or stop proof is introduced.
create function enterprise_ai_task_call_counts(task uuid,as_of timestamptz)
returns table(consumed bigint,held bigint,released bigint,failures bigint,unresolved bigint)
language sql volatile as $$
    with last_success as (
        select coalesce(max(c.consumed_sequence),0) value from enterprise_ai_task_attempt_call c
        join enterprise_ai_attempt a on a.id=c.attempt_id where c.task_id=task and a.dispatch_state='SUCCEEDED'
    ), legacy as (
        select count(*) filter(where c.state='CONSUMED') consumed,count(*) filter(where c.state='HELD') held,
            count(*) filter(where c.state='RELEASED') released,
            count(*) filter(where c.state='CONSUMED' and c.consumed_sequence>s.value and a.dispatch_state in ('FAILED','CANCELLED')) failures,
            count(*) filter(where c.state='CONSUMED' and a.dispatch_state in ('DISPATCHED','UNKNOWN')) unresolved
        from enterprise_ai_task_attempt_call c join enterprise_ai_attempt a on a.id=c.attempt_id
        cross join last_success s where c.task_id=task
    ), native as (
        select count(*) filter(where send_claimed_at is not null) consumed,
            count(*) filter(where send_claimed_at is null and state in ('HELD','CONFIRMED') and expires_at>as_of) held,
            count(*) filter(where send_claimed_at is null and (state not in ('HELD','CONFIRMED') or expires_at<=as_of)) released
        from enterprise_ai_native_request_hold where task_id=task
    )
    select l.consumed+n.consumed,l.held+n.held,l.released+n.released,l.failures,l.unresolved+n.consumed
    from legacy l cross join native n
$$;

-- Called with the original task lock by both writers. PREPARED may hold a slot, but cannot claim a send.
create function enterprise_ai_require_task_call_room(task uuid,gen bigint,extra bigint,allow_prepared boolean)
returns void language plpgsql as $$
declare limits enterprise_ai_task_execution_limit; calls record; active_millis numeric;
begin
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'TASK_EXECUTION_ISOLATION_UNSUPPORTED'; end if;
    if extra not in (0,1) then raise exception 'TASK_COUNTERS_UNAVAILABLE'; end if;
    perform id from enterprise_instance where id=1 for update;
    if not found then raise exception 'enterprise instance is unavailable'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not found then raise exception 'accounting control is unavailable'; end if;
    perform id from enterprise_ai_task where id=task for update;
    select * into limits from enterprise_ai_task_execution_limit where task_id=task;
    if not found then raise exception 'TASK_LIMITS_NOT_CONFIGURED'; end if;
    if not exists(select 1 from enterprise_ai_task_execution_pointer p join enterprise_ai_generation g
        on g.task_id=p.task_id and g.generation=p.generation join enterprise_ai_task_generation_clock c on c.task_id=g.task_id and c.generation=g.generation
        where p.task_id=task and p.generation=gen and c.state='OPEN' and p.native_thread_id=g.thread_id
        and (g.state in ('READY','RUNNING') or (allow_prepared and g.state='PREPARED')))
        or exists(select 1 from enterprise_ai_task_generation_clock where task_id=task and state='UNKNOWN')
        or not exists(select 1 from enterprise_ai_task where id=task and state in ('READY','RUNNING'))
    then raise exception 'TASK_EXECUTION_POINTER_SOURCE_UNAVAILABLE'; end if;
    select * into calls from enterprise_ai_task_call_counts(task,clock_timestamp());
    if calls.consumed+calls.held+extra>limits.max_calls then raise exception 'TASK_CALL_LIMIT_EXCEEDED'; end if;
    -- Transport completion cannot erase a native unresolved call, even after a later legacy success.
    if calls.failures+calls.unresolved+calls.held+extra>limits.max_consecutive_failures then raise exception 'TASK_FAILURE_LIMIT_EXCEEDED'; end if;
    select ceil(coalesce(sum(extract(epoch from (clock_timestamp()-opened_at))*1000),0)) into active_millis
        from enterprise_ai_task_generation_clock where task_id=task;
    if active_millis<0 then raise exception 'TASK_COUNTERS_UNAVAILABLE'; end if;
    if active_millis>=limits.max_active_millis then raise exception 'TASK_ACTIVE_TIME_LIMIT_EXCEEDED'; end if;
end $$;

create or replace function enterprise_ai_task_attempt_limit() returns trigger language plpgsql as $$
declare task uuid; gen bigint; next_sequence bigint;
begin
    select task_id,generation into task,gen from enterprise_ai_request where id=new.request_id;
    if not exists(select 1 from enterprise_ai_task_execution_limit where task_id=task) then
        if exists(select 1 from enterprise_ai_desktop_task_owner where task_id=task) then raise exception 'TASK_LIMITS_NOT_CONFIGURED'; end if;
        return new; -- Historical internal accounting rows are not upgraded to execution permission.
    end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    perform id from enterprise_ai_task where id=task for update;
    if tg_op='INSERT' or (new.dispatch_state='DISPATCHED' and old.dispatch_state='RESERVED') then
        perform enterprise_ai_require_task_call_room(task,gen,case when tg_op='INSERT' then 1 else 0 end,false);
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
create function enterprise_ai_native_hold_limit_guard() returns trigger language plpgsql as $$
begin
    if tg_op='INSERT' or (new.state='SEND_CLAIMED' and old.state='CONFIRMED') then
        perform enterprise_ai_require_task_call_room(new.task_id,new.generation,case when tg_op='INSERT' then 1 else 0 end,tg_op='INSERT');
        if not exists(select 1 from enterprise_ai_generation g where g.task_id=new.task_id and g.generation=new.generation
            and g.thread_id=new.native_thread_id and (tg_op='INSERT' or g.state='RUNNING'))
        then raise exception 'TASK_NATIVE_HOLD_SOURCE_UNAVAILABLE'; end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_hold_limits before insert or update on enterprise_ai_native_request_hold
    for each row execute function enterprise_ai_native_hold_limit_guard();

-- A late source/time change in the same transaction cannot commit a send permission.
-- Historical V049 rows are retained; a missing original policy blocks their first claim rather than creating zero history.
create function enterprise_ai_native_hold_limit_commit_guard() returns trigger language plpgsql as $$
begin
    if new.state='SEND_CLAIMED' then
        perform enterprise_ai_require_task_call_room(new.task_id,new.generation,0,false);
        if new.expires_at<=clock_timestamp() then raise exception 'NATIVE_REQUEST_HOLD_SEND_EXPIRED'; end if;
        if not exists(select 1 from enterprise_ai_generation g where g.task_id=new.task_id and g.generation=new.generation
            and g.thread_id=new.native_thread_id and g.state='RUNNING')
        then raise exception 'TASK_NATIVE_HOLD_SOURCE_UNAVAILABLE'; end if;
    end if;
    return new;
end $$;
create constraint trigger enterprise_ai_native_hold_limits_commit after insert or update on enterprise_ai_native_request_hold
    deferrable initially deferred for each row execute function enterprise_ai_native_hold_limit_commit_guard();

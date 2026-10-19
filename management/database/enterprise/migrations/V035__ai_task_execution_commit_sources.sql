-- V034's pre-insert existence test cannot observe an uncommitted Desktop owner.
-- Preserve that migration and historical internal rows; never manufacture missing limits.
do $$ begin
    if exists(select 1 from enterprise_ai_desktop_task_owner o
        where not exists(select 1 from enterprise_ai_task_execution_limit l where l.task_id=o.task_id)
          and (exists(select 1 from enterprise_ai_generation g where g.task_id=o.task_id)
            or exists(select 1 from enterprise_ai_request r where r.task_id=o.task_id)))
    then raise exception 'TASK_EXECUTION_HISTORY_REQUIRES_RECONCILIATION'; end if;
end $$;

-- Original V034 guards lock control/task; acquire the shared enterprise root first,
-- including direct writers, before they can meet owner/lease/session transactions.
create trigger enterprise_ai_task_limit_control_root before insert or update on enterprise_ai_task_execution_limit
    for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_task_pointer_control_root before insert or update on enterprise_ai_task_execution_pointer
    for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_task_clock_control_root before insert or update on enterprise_ai_task_generation_clock
    for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_task_call_control_root before insert or update on enterprise_ai_task_attempt_call
    for each row execute function enterprise_ai_accounting_control_lock();

create or replace function enterprise_ai_task_execution_lock() returns trigger language plpgsql as $$
declare task uuid;
begin
    -- These short writers rely on fresh statements after waiting for the original control lock.
    -- A repeatable snapshot must not hide a Desktop owner committed by the previous holder.
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'TASK_EXECUTION_ISOLATION_UNSUPPORTED'; end if;
    if tg_table_name='enterprise_ai_attempt' then select task_id into task from enterprise_ai_request where id=new.request_id;
    else task=new.task_id; end if;
    perform id from enterprise_instance where id=1 for update;
    if not found then raise exception 'enterprise instance is unavailable'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not found then raise exception 'accounting control is unavailable'; end if;
    perform id from enterprise_ai_task where id=task for update;
    if tg_table_name<>'enterprise_ai_desktop_task_owner'
        and exists(select 1 from enterprise_ai_desktop_task_owner where task_id=task)
        and not exists(select 1 from enterprise_ai_task_execution_limit where task_id=task)
    then raise exception 'TASK_LIMITS_NOT_CONFIGURED'; end if;
    return new;
end $$;
create trigger enterprise_ai_desktop_task_owner_execution_lock before insert on enterprise_ai_desktop_task_owner
    for each row execute function enterprise_ai_task_execution_lock();

create or replace function enterprise_ai_task_execution_source_guard() returns trigger language plpgsql as $$
declare task uuid;
begin
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'TASK_EXECUTION_ISOLATION_UNSUPPORTED'; end if;
    if tg_table_name='enterprise_ai_attempt' then select task_id into task from enterprise_ai_request where id=new.request_id;
    else task=new.task_id; end if;
    perform id from enterprise_instance where id=1 for update;
    if not found then raise exception 'enterprise instance is unavailable'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not found then raise exception 'accounting control is unavailable'; end if;
    perform id from enterprise_ai_task where id=task for update;
    if not exists(select 1 from enterprise_ai_task_execution_limit where task_id=task) then
        if exists(select 1 from enterprise_ai_desktop_task_owner where task_id=task)
            and (exists(select 1 from enterprise_ai_generation where task_id=task)
                or exists(select 1 from enterprise_ai_request where task_id=task))
        then raise exception 'TASK_LIMITS_NOT_CONFIGURED'; end if;
        return new; -- Metadata-only Desktop owners and original non-Desktop history remain distinguishable.
    end if;
    if exists(select 1 from enterprise_ai_desktop_task_owner where task_id=task)
        and exists(select 1 from enterprise_ai_generation g where g.task_id=task
            and not exists(select 1 from enterprise_ai_task_thread t where t.task_id=task and t.native_thread_id=g.thread_id))
    then raise exception 'TASK_THREAD_NOT_OWNED'; end if;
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
create constraint trigger enterprise_ai_task_request_source after insert on enterprise_ai_request
    deferrable initially deferred for each row execute function enterprise_ai_task_execution_source_guard();
create constraint trigger enterprise_ai_desktop_task_owner_source after insert on enterprise_ai_desktop_task_owner
    deferrable initially deferred for each row execute function enterprise_ai_task_execution_source_guard();

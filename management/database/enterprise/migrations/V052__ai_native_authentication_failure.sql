-- An authentication failure closes dispatch for the retained generation, independent of retry IDs or Key rotation.
create table enterprise_ai_native_authentication_failure (
    task_id uuid not null,
    generation bigint not null,
    hold_id uuid not null unique references enterprise_ai_native_request_hold(id),
    service_id varchar(64) not null references enterprise_ai_gateway_service_identity(id),
    gateway_id varchar(64) not null references enterprise_ai_gateway_service_identity(gateway_id),
    native_thread_id varchar(128) not null,
    native_turn_id varchar(128) not null,
    detected_at timestamptz not null default clock_timestamp(),
    primary key(task_id,generation),
    foreign key(task_id,generation) references enterprise_ai_generation(task_id,generation)
);
create function enterprise_ai_native_authentication_failure_guard() returns trigger language plpgsql as $$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_AUTHENTICATION_FAILURE_RETAINED'; end if;
    if new.detected_at>clock_timestamp() or new.detected_at<clock_timestamp()-interval '10 seconds'
        or not exists(select 1 from enterprise_ai_native_request_hold h
            join enterprise_ai_gateway_service_identity i on i.id=h.service_id and i.gateway_id=h.gateway_id and i.state='LIVE'
            where h.id=new.hold_id and h.task_id=new.task_id and h.generation=new.generation
                and h.service_id=new.service_id and h.gateway_id=new.gateway_id
                and h.native_thread_id=new.native_thread_id and h.native_turn_id=new.native_turn_id)
    then raise exception 'NATIVE_AUTHENTICATION_FAILURE_ORIGIN_INVALID'; end if;
    return new;
end $$;
create trigger enterprise_ai_native_authentication_failure_control before insert on enterprise_ai_native_authentication_failure
    for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_native_authentication_failure_guard before insert or update or delete on enterprise_ai_native_authentication_failure
    for each row execute function enterprise_ai_native_authentication_failure_guard();

create function enterprise_ai_native_authentication_dispatch_guard() returns trigger language plpgsql as $$
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if (tg_op='INSERT' or new.state in ('CONFIRMED','SEND_CLAIMED'))
        and exists(select 1 from enterprise_ai_native_authentication_failure f where f.task_id=new.task_id and f.generation=new.generation)
    then raise exception 'NATIVE_AUTHENTICATION_TERMINATED'; end if;
    return new;
end $$;
create trigger enterprise_ai_native_authentication_dispatch_guard before insert or update on enterprise_ai_native_request_hold
    for each row execute function enterprise_ai_native_authentication_dispatch_guard();

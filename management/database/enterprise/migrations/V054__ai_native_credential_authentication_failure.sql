-- A first invalid Key may have no hold. Retain only its original credential/generation and independently frozen gateway owner.
create table enterprise_ai_native_credential_authentication_failure (
    task_id uuid not null,
    generation bigint not null,
    credential_id uuid not null references enterprise_ai_native_credential(id),
    service_id varchar(64) not null references enterprise_ai_gateway_service_identity(id),
    gateway_id varchar(64) not null references enterprise_ai_gateway_service_identity(gateway_id),
    detected_at timestamptz not null default clock_timestamp(),
    primary key(task_id,generation),
    foreign key(task_id,generation) references enterprise_ai_generation(task_id,generation)
);
create function enterprise_ai_native_credential_authentication_failure_guard() returns trigger language plpgsql as $$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_CREDENTIAL_AUTHENTICATION_FAILURE_RETAINED'; end if;
    if new.detected_at>clock_timestamp() or new.detected_at<clock_timestamp()-interval '10 seconds'
        or not exists(select 1 from enterprise_ai_native_credential c
            join enterprise_ai_native_credential_gateway o on o.credential_id=c.id
            join enterprise_ai_gateway_service_identity i on i.id=o.service_id and i.gateway_id=o.gateway_id and i.state='LIVE'
            where c.id=new.credential_id and c.contract_version='LITELLM_NATIVE_V1' and c.protocol='RESPONSES' and c.native_fingerprint is not null
                and c.task_id=new.task_id and c.generation=new.generation and o.service_id=new.service_id and o.gateway_id=new.gateway_id)
    then raise exception 'NATIVE_CREDENTIAL_AUTHENTICATION_FAILURE_ORIGIN_INVALID'; end if;
    return new;
end $$;
create trigger enterprise_ai_native_credential_authentication_failure_control before insert on enterprise_ai_native_credential_authentication_failure
    for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_native_credential_authentication_failure_guard before insert or update or delete on enterprise_ai_native_credential_authentication_failure
    for each row execute function enterprise_ai_native_credential_authentication_failure_guard();

-- VOLATILE retains a fresh snapshot after the control lock; an earlier concurrent statement snapshot must not hide a committed denial.
create function enterprise_ai_native_authentication_is_terminated(task uuid,generation_number bigint) returns boolean language sql volatile as $$
    select exists(select 1 from enterprise_ai_native_authentication_failure f where f.task_id=task and f.generation=generation_number)
        or exists(select 1 from enterprise_ai_native_credential_authentication_failure f where f.task_id=task and f.generation=generation_number)
$$;
create or replace function enterprise_ai_native_authentication_dispatch_guard() returns trigger language plpgsql as $$
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if (tg_op='INSERT' or new.state in ('CONFIRMED','SEND_CLAIMED')) and enterprise_ai_native_authentication_is_terminated(new.task_id,new.generation)
    then raise exception 'NATIVE_AUTHENTICATION_TERMINATED'; end if;
    return new;
end $$;

create function enterprise_ai_native_authentication_credential_guard() returns trigger language plpgsql as $$
begin
    if new.contract_version='LITELLM_NATIVE_V1' and (tg_op='INSERT' or new.state in ('ISSUE_UNKNOWN','ACTIVE'))
        and enterprise_ai_native_authentication_is_terminated(new.task_id,new.generation)
    then raise exception 'NATIVE_AUTHENTICATION_TERMINATED'; end if;
    return new;
end $$;
-- Existing credential_control sorts before credential_denial_guard.
create trigger enterprise_ai_native_credential_denial_guard before insert or update on enterprise_ai_native_credential
    for each row execute function enterprise_ai_native_authentication_credential_guard();

create function enterprise_ai_native_authentication_delivery_guard() returns trigger language plpgsql as $$
begin
    if new.state in ('AVAILABLE','CLAIMING','CLAIMED') and exists(select 1 from enterprise_ai_native_credential c
        where c.id=new.credential_id and c.contract_version='LITELLM_NATIVE_V1' and enterprise_ai_native_authentication_is_terminated(c.task_id,c.generation))
    then raise exception 'NATIVE_AUTHENTICATION_TERMINATED'; end if;
    return new;
end $$;
-- Existing delivery_control sorts before delivery_denial_guard.
create trigger enterprise_ai_native_delivery_denial_guard before insert or update on enterprise_ai_native_delivery
    for each row execute function enterprise_ai_native_authentication_delivery_guard();

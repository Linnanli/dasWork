-- Explicit recovery authority is separate from the immutable identity of the original acceptance.
create table enterprise_ai_operation_authorization (
    id uuid primary key,
    operation_id uuid not null references enterprise_ai_operation(id),
    operation_version bigint not null check (operation_version > 1),
    command_id varchar(128) not null unique references enterprise_command(command_id) deferrable initially deferred,
    actor_id bigint not null,
    actor_login varchar(64) not null,
    actor_auth_version bigint not null,
    origin_session_ref uuid not null references enterprise_ai_origin_session(ref),
    action varchar(16) not null check (action in ('RECONCILE','RETRY','CLEANUP')),
    created_at timestamptz not null default now(),
    unique(operation_id,operation_version)
);
create function enterprise_ai_authorization_guard() returns trigger language plpgsql as $$
begin
    if tg_op <> 'INSERT' then raise exception 'immutable AI recovery authorization'; end if;
    if not exists(select 1 from enterprise_ai_operation o where o.id=new.operation_id and o.version=new.operation_version)
        or not exists(select 1 from enterprise_ai_origin_session s where s.ref=new.origin_session_ref
            and s.actor_id=new.actor_id and s.auth_version=new.actor_auth_version and s.revoked_at is null)
        then raise exception 'invalid AI recovery authority'; end if;
    return new;
end $$;
create trigger enterprise_ai_authorization_guard before insert or update or delete on enterprise_ai_operation_authorization
    for each row execute function enterprise_ai_authorization_guard();
create function enterprise_ai_authorization_receipt_guard() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_command c where c.command_id=new.command_id and c.actor_id=new.actor_id
        and c.command_type='AI_OPERATION_RECOVER' and c.target=new.operation_id::text
        and c.result->>'operationId'=new.operation_id::text)
        then raise exception 'AI recovery authority requires its matching committed receipt'; end if;
    return new;
end $$;
create constraint trigger enterprise_ai_authorization_receipt_guard after insert on enterprise_ai_operation_authorization
    deferrable initially deferred for each row execute function enterprise_ai_authorization_receipt_guard();
create function enterprise_ai_operation_identity_guard() returns trigger language plpgsql as $$
begin
    if (new.id,new.instance_id,new.origin_command_id,new.actor_id,new.actor_login,new.actor_auth_version,
        new.origin_session_ref,new.kind,new.target_type,new.target_id,new.intent,new.created_at)
       is distinct from
       (old.id,old.instance_id,old.origin_command_id,old.actor_id,old.actor_login,old.actor_auth_version,
        old.origin_session_ref,old.kind,old.target_type,old.target_id,old.intent,old.created_at)
        then raise exception 'immutable AI acceptance identity'; end if;
    return new;
end $$;
create trigger enterprise_ai_operation_identity_guard before update on enterprise_ai_operation
    for each row execute function enterprise_ai_operation_identity_guard();

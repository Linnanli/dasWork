-- Retain model/configuration history. A durable once-send record fences competing model writes,
-- including after a lost response; neither a worker nor reference-drain workflow is introduced.
alter table enterprise_ai_model add column native_deletion_command_id varchar(64);
alter table enterprise_ai_model add column native_deleted_at timestamptz;

create table enterprise_ai_native_model_deletion (
    command_id varchar(64) primary key references enterprise_command(command_id) deferrable initially deferred,
    model_id bigint not null references enterprise_ai_model(id),
    actor_id bigint not null,
    model_version bigint not null check(model_version>0),
    native_model_id uuid not null,
    native_model_route text not null,
    state text not null check(state in ('SENDING','UNKNOWN','FAILED','DELETED')),
    error_code text,
    acknowledged_at timestamptz,
    visibility text not null default 'NOT_CHECKED' check(visibility in ('NOT_CHECKED','PRESENT','NOT_VISIBLE','UNAVAILABLE')),
    observed_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique(model_id,command_id),
    check(native_model_route ~ ('^dw-model-' || model_id || '(-r[1-9][0-9]*-p[1-9][0-9]*)?$')),
    check(state<>'DELETED' or (acknowledged_at is not null and visibility='NOT_VISIBLE' and observed_at>=acknowledged_at)),
    check(state<>'FAILED' or acknowledged_at is null)
);
create unique index enterprise_ai_native_model_deletion_pending on enterprise_ai_native_model_deletion(model_id)
    where state in ('SENDING','UNKNOWN');
alter table enterprise_ai_model add constraint enterprise_ai_model_deletion_fk foreign key(id,native_deletion_command_id)
    references enterprise_ai_native_model_deletion(model_id,command_id) deferrable initially deferred;
alter table enterprise_ai_model add constraint enterprise_ai_model_deleted_disabled check(native_deleted_at is null or not enabled);

create function enterprise_ai_manual_model_deletion_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'manual model deletion history is retained'; end if;
    if tg_op='INSERT' then
        if not exists(select 1 from enterprise_ai_model m where m.id=new.model_id and not m.enabled and m.native_deleted_at is null)
            or new.state<>'SENDING' or new.acknowledged_at is not null or new.observed_at is not null or new.visibility<>'NOT_CHECKED' then
            raise exception 'manual model deletion requires a disabled model and fresh intent';
        end if;
    elsif (new.command_id,new.model_id,new.actor_id,new.model_version,new.native_model_id,new.native_model_route,new.created_at)
        is distinct from (old.command_id,old.model_id,old.actor_id,old.model_version,old.native_model_id,old.native_model_route,old.created_at)
        or old.acknowledged_at is not null and new.acknowledged_at is distinct from old.acknowledged_at
        or old.state in ('FAILED','DELETED') and new.state<>old.state
        or old.state='UNKNOWN' and new.state='SENDING' then
        raise exception 'manual model deletion original intent and outcome are immutable';
    end if;
    return new;
end $$;
create trigger enterprise_ai_manual_model_deletion_guard before insert or update or delete on enterprise_ai_native_model_deletion
    for each row execute function enterprise_ai_manual_model_deletion_guard();

create function enterprise_ai_manual_model_deletion_receipt_guard() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_command c join enterprise_ai_model m on m.id=new.model_id
        where c.command_id=new.command_id and c.actor_id=new.actor_id and c.command_type='AI_NATIVE_MODEL_DELETE'
            and c.target=new.model_id::text and c.result->>'commandId'=new.command_id
            and c.result->>'modelVersion'=new.model_version::text and m.native_deletion_command_id=new.command_id) then
        raise exception 'manual model deletion requires original committed business receipt';
    end if;
    return new;
end $$;
create constraint trigger enterprise_ai_manual_model_deletion_receipt_guard after insert on enterprise_ai_native_model_deletion
    deferrable initially deferred for each row execute function enterprise_ai_manual_model_deletion_receipt_guard();

create function enterprise_ai_manual_model_mutation_guard() returns trigger language plpgsql as $$
begin
    if old.native_deleted_at is not null and new.native_deleted_at is distinct from old.native_deleted_at then
        raise exception 'deleted model identity cannot be resurrected';
    end if;
    if new.native_deleted_at is distinct from old.native_deleted_at then
        if new.native_deleted_at is null or not exists(select 1 from enterprise_ai_native_model_deletion d
            where d.model_id=new.id and d.command_id=new.native_deletion_command_id and d.state='DELETED'
                and d.acknowledged_at=new.native_deleted_at) then
            raise exception 'deleted model requires original native acknowledgement and readback';
        end if;
    end if;
    if new.native_deletion_command_id is distinct from old.native_deletion_command_id then
        if new.version<>old.version+1 or old.native_deleted_at is not null or not exists(select 1 from enterprise_ai_native_model_deletion d
            where d.model_id=new.id and d.command_id=new.native_deletion_command_id and d.model_version=new.version and d.state='SENDING') then
            raise exception 'model deletion pointer requires fresh matching intent';
        end if;
    end if;
    if old.native_deleted_at is not null or exists(select 1 from enterprise_ai_native_model_deletion d
        where d.model_id=new.id and d.state in ('SENDING','UNKNOWN','DELETED')) then
        if new.enabled or (new.current_native_mapping_revision,new.native_configuration_command_id,new.native_model_id,new.native_model_route,
            new.active_revision,new.active_price_revision,new.current_native_activation_command_id,new.next_revision,new.next_price_revision)
            is distinct from (old.current_native_mapping_revision,old.native_configuration_command_id,old.native_model_id,old.native_model_route,
            old.active_revision,old.active_price_revision,old.current_native_activation_command_id,old.next_revision,old.next_price_revision) then
            raise exception 'manual model deletion fences activation and configuration writes';
        end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_manual_model_mutation_guard before update on enterprise_ai_model
    for each row execute function enterprise_ai_manual_model_mutation_guard();
comment on table enterprise_ai_native_model_deletion is
    'Explicit administrator manual deletion, once-send native acknowledgement and process-local readback; no task/key/fee reference drain or automatic retirement.';

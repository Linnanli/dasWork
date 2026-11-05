-- Nonsecret invalidation and once-send receipts. No diagnostic key, suite, fee ledger or polling worker.
alter table enterprise_ai_provider add column native_credential_generation bigint not null default 0 check(native_credential_generation>=0);

create table enterprise_ai_native_model_health (
    sequence_id bigint generated always as identity unique,
    command_id varchar(64) primary key references enterprise_command(command_id) deferrable initially deferred,
    model_id bigint not null,
    configuration_command_id varchar(64) not null,
    provider_id bigint not null references enterprise_ai_provider(id),
    credential_generation bigint not null check(credential_generation>=0),
    actor_id bigint not null,
    state text not null check(state in ('SENDING','PASSED','FAILED','UNVERIFIED','REJECTED')),
    error_code text,
    observed_at timestamptz,
    created_at timestamptz not null default now(),
    finished_at timestamptz,
    foreign key(model_id,configuration_command_id) references enterprise_ai_native_model_configuration(model_id,command_id),
    check((state='SENDING')=(finished_at is null)),
    check((state in ('PASSED','FAILED'))=(observed_at is not null)),
    check((state='PASSED')=(error_code is null))
);
create index enterprise_ai_native_model_health_latest on enterprise_ai_native_model_health(model_id,sequence_id desc);

create function enterprise_ai_native_model_health_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'native health command history is retained'; end if;
    if tg_op='UPDATE' and (
        (new.sequence_id,new.command_id,new.model_id,new.configuration_command_id,new.provider_id,new.credential_generation,new.actor_id,new.created_at)
        is distinct from (old.sequence_id,old.command_id,old.model_id,old.configuration_command_id,old.provider_id,old.credential_generation,old.actor_id,old.created_at)
        or old.state<>'SENDING' or new.state='SENDING') then
        raise exception 'native health original command and terminal result are immutable';
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_model_health_guard before update or delete on enterprise_ai_native_model_health
    for each row execute function enterprise_ai_native_model_health_guard();

create function enterprise_ai_native_model_health_receipt_guard() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_command c where c.command_id=new.command_id and c.actor_id=new.actor_id
        and c.command_type='AI_NATIVE_MODEL_HEALTH_CHECK' and c.target=new.model_id::text
        and c.result->>'commandId'=new.command_id and c.result->>'configurationCommandId'=new.configuration_command_id) then
        raise exception 'native health requires original committed administrator command';
    end if;
    return new;
end $$;
create constraint trigger enterprise_ai_native_model_health_receipt_guard after insert on enterprise_ai_native_model_health
    deferrable initially deferred for each row execute function enterprise_ai_native_model_health_receipt_guard();

comment on table enterprise_ai_native_model_health is 'Targeted native endpoint check receipt only; no fee, employee authorization, budget or activation qualification.';

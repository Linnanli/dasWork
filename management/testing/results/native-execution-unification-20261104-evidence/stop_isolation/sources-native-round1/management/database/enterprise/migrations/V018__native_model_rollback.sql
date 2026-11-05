-- Rollback is an explicit business command using the existing fenced atomic activation commit.
-- Historical activation is provenance only: the selected fresh check and all current guards still apply.
create table enterprise_ai_native_model_rollback_intent (
    operation_id uuid primary key references enterprise_ai_native_model_activation_intent(operation_id),
    historical_operation_id uuid not null references enterprise_ai_native_model_activation_receipt(operation_id),
    created_at timestamptz not null default clock_timestamp(),
    check(operation_id<>historical_operation_id)
);

create function enterprise_ai_native_model_rollback_guard() returns trigger language plpgsql as $function$
declare current_intent enterprise_ai_native_model_activation_intent%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'native rollback identity is immutable'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into current_intent from enterprise_ai_native_model_activation_intent where operation_id=new.operation_id;
    if current_intent.operation_id is null
        or not exists(select 1 from enterprise_ai_operation o where o.id=new.operation_id
            and o.kind='MODEL_ACTIVATE' and o.state='ACCEPTED' and not o.cancel_requested)
        or not exists(select 1 from enterprise_ai_impact_preview p where p.id=current_intent.preview_id
            and p.request->'proposed'->>'rollback'='true')
        or (current_intent.snapshot->>'previousRevision'=current_intent.model_revision::text
            and current_intent.snapshot->>'previousPriceRevision'=current_intent.price_revision::text)
        or not exists(select 1 from enterprise_ai_native_model_activation_receipt r
            join enterprise_ai_native_model_activation_intent i on i.operation_id=r.operation_id
            join enterprise_ai_operation o on o.id=r.operation_id
            where r.operation_id=new.historical_operation_id and r.model_id=current_intent.model_id
                and i.model_revision=current_intent.model_revision and i.price_revision=current_intent.price_revision
                and r.applied_model_version<(current_intent.snapshot->>'modelVersion')::bigint
                and o.state='SUCCEEDED' and not o.cancel_requested)
    then raise exception 'native rollback requires its original qualified candidate and historical atomic receipt'; end if;
    new.created_at:=clock_timestamp();return new;
end $function$;
create trigger native_model_rollback_guard before insert or update or delete on enterprise_ai_native_model_rollback_intent
    for each row execute function enterprise_ai_native_model_rollback_guard();

create or replace function enterprise_ai_native_activation_command_guard() returns trigger language plpgsql as $function$
begin
    if not exists(select 1 from enterprise_ai_operation o join enterprise_command c on c.command_id=o.origin_command_id
        and c.actor_id=o.actor_id join enterprise_ai_impact_preview p on p.id=new.preview_id
        where o.id=new.operation_id and c.target=new.model_id::text and c.result->>'operationId'=o.id::text
        and ((c.command_type='AI_NATIVE_MODEL_ACTIVATE' and p.request->'proposed'->>'rollback' is null
            and not exists(select 1 from enterprise_ai_native_model_rollback_intent b where b.operation_id=o.id))
            or (c.command_type='AI_NATIVE_MODEL_ROLLBACK' and p.request->'proposed'->>'rollback'='true'
                and exists(select 1 from enterprise_ai_native_model_rollback_intent b where b.operation_id=o.id))))
    then raise exception 'native activation or rollback requires its original committed command receipt'; end if;
    return new;
end $function$;

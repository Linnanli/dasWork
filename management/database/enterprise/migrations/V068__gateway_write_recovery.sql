alter table enterprise_ai_operation drop constraint enterprise_ai_operation_kind_check;
alter table enterprise_ai_operation add constraint enterprise_ai_operation_kind_check check (
    kind in ('CREDENTIAL_REPLACE','MODEL_CHECK','REVISION_RETIRE','MODEL_REGISTER','MODEL_ACTIVATE','BUDGET_ADJUST',
             'PERSON_TRANSFER','DEPARTMENT_MOVE','MODEL_GRANT_CHANGE','GATEWAY_COMPENSATION')
);
alter table enterprise_ai_operation drop constraint enterprise_ai_budget_target;
alter table enterprise_ai_operation add constraint enterprise_ai_operation_target check (
    (kind in ('CREDENTIAL_REPLACE','REVISION_RETIRE','MODEL_REGISTER','MODEL_CHECK','MODEL_ACTIVATE') and target_type in ('PROVIDER','MODEL'))
    or (kind='BUDGET_ADJUST' and target_type in ('ENTERPRISE','DEPARTMENT','USER'))
    or (kind='PERSON_TRANSFER' and target_type='USER')
    or (kind='DEPARTMENT_MOVE' and target_type='DEPARTMENT')
    or (kind in ('MODEL_GRANT_CHANGE','GATEWAY_COMPENSATION') and target_type in ('ENTERPRISE','USER','DEPARTMENT'))
);
alter table enterprise_ai_operation drop constraint enterprise_ai_operation_phase;
alter table enterprise_ai_operation add constraint enterprise_ai_operation_phase check (
    (kind='CREDENTIAL_REPLACE' and phase in ('VALIDATING','APPLYING_NATIVE','WAITING_FOR_SECRET','VERIFYING_NATIVE','COMMITTING','CLEANUP'))
    or (kind='MODEL_REGISTER' and phase in ('APPLYING_NATIVE','VERIFYING_NATIVE','CLEANUP'))
    or (kind='BUDGET_ADJUST' and phase in ('APPLYING_NATIVE','VERIFYING_NATIVE'))
    or (kind='REVISION_RETIRE' and phase in ('VALIDATING','DRAINING','CLEANUP'))
    or (kind='MODEL_CHECK' and phase in ('CHECK_DEPLOYING','CHECK_READY','CHECKING','CLEANUP'))
    or (kind='MODEL_ACTIVATE' and phase='COMMITTING')
    or (kind in ('PERSON_TRANSFER','DEPARTMENT_MOVE','MODEL_GRANT_CHANGE') and phase in ('APPLYING_NATIVE','COMPENSATING'))
    or (kind='GATEWAY_COMPENSATION' and phase in ('RESTORING','APPLYING_NATIVE'))
);

alter table enterprise_ai_operation
    add column write_recovery jsonb,
    add column write_steps jsonb,
    add column compensates uuid unique references enterprise_ai_operation(id),
    add constraint enterprise_gateway_write_payload check (
        case when kind in ('PERSON_TRANSFER','DEPARTMENT_MOVE','MODEL_GRANT_CHANGE','GATEWAY_COMPENSATION') then
            write_recovery is not null and jsonb_typeof(write_recovery)='object'
            and write_steps is not null and jsonb_typeof(write_steps)='object'
            and (compensates is not null) = (kind='GATEWAY_COMPENSATION')
        else write_recovery is null and write_steps is null and compensates is null end
    );

create index enterprise_gateway_write_active on enterprise_ai_operation(state)
    where kind in ('PERSON_TRANSFER','DEPARTMENT_MOVE','MODEL_GRANT_CHANGE') and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED');

create or replace function enterprise_ai_native_operation_intent_guard() returns trigger language plpgsql as $function$
begin
    if new.execution_backend='LITELLM_DB_API' and not
        ((new.kind='CREDENTIAL_REPLACE' and exists(select 1 from enterprise_ai_native_provider_credential i where i.operation_id=new.id))
        or (new.kind='MODEL_REGISTER' and exists(select 1 from enterprise_ai_native_model_intent i where i.operation_id=new.id))
        or (new.kind='BUDGET_ADJUST' and exists(select 1 from enterprise_ai_native_budget_intent i where i.operation_id=new.id))
        or (new.kind='REVISION_RETIRE' and exists(select 1 from enterprise_ai_native_model_retirement_intent i where i.operation_id=new.id))
        or (new.kind='MODEL_CHECK' and exists(select 1 from enterprise_ai_native_model_check_intent i where i.operation_id=new.id))
        or (new.kind='MODEL_ACTIVATE' and exists(select 1 from enterprise_ai_native_model_activation_intent i where i.operation_id=new.id))
        or (new.kind in ('PERSON_TRANSFER','DEPARTMENT_MOVE','MODEL_GRANT_CHANGE') and new.write_recovery is not null)
        or (new.kind='GATEWAY_COMPENSATION' and exists (
            select 1 from enterprise_ai_operation parent
            where parent.id=new.compensates and parent.kind=new.write_recovery->>'businessKind'
              and parent.kind in ('PERSON_TRANSFER','DEPARTMENT_MOVE','MODEL_GRANT_CHANGE')
              and (parent.target_type,parent.target_id)=(new.target_type,new.target_id)
              and parent.desired_revision=new.previous_revision)))
    then raise exception 'native operation requires its matching durable intent'; end if;
    return new;
end $function$;

create function enterprise_gateway_write_owns(subject_kind text, subject_id bigint)
returns boolean language sql stable as $$
    select exists (
        select 1 from enterprise_ai_operation o
        where o.kind in ('PERSON_TRANSFER','DEPARTMENT_MOVE','MODEL_GRANT_CHANGE')
          and o.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')
          and o.error_code is distinct from 'GATEWAY_WRITE_SUPERSEDED'
          and jsonb_exists(o.write_recovery->subject_kind,subject_id::text)
    )
$$;

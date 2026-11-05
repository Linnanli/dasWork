-- Cleanup resolves a retained signed action, not a live execution grant or caller-selected Key.
create function enterprise_ai_credential_cleanup_source(source_operation uuid, source_task uuid)
returns table(credential_id uuid, delivery_id uuid) language sql as $function$
    select r.credential_id,r.delivery_id from enterprise_ai_credential_control_receipt r
        where r.operation_id=source_operation and r.task_id=source_task and r.state='ACCEPTED'
    union all
    select r.credential_id,r.delivery_id from enterprise_ai_replacement_key_receipt r
        join enterprise_ai_replacement_key_challenge c using(operation_id)
        join enterprise_ai_native_credential k on k.id=r.credential_id and k.delivery_id=r.delivery_id
        where r.operation_id=source_operation and r.state='ACCEPTED'
            and r.action=c.action and r.action in ('ISSUE','CLAIM') and c.consumed_at is not null
            and r.replacement_operation_id=c.replacement_operation_id
            and c.task_id=source_task and k.task_id=source_task and k.generation=c.generation;
$function$;

create or replace function enterprise_ai_credential_cleanup_receipt_guard() returns trigger language plpgsql as $function$
declare challenge enterprise_ai_credential_cleanup_challenge; source record; source_count integer;
begin
    if tg_op<>'INSERT' then raise exception 'Cleanup receipt is immutable'; end if;
    select * into challenge from enterprise_ai_credential_cleanup_challenge where operation_id=new.operation_id;
    if challenge.id is null or challenge.consumed_at is null or challenge.task_id<>new.task_id
        or not enterprise_ai_credential_cleanup_owner_current(challenge)
    then raise exception 'Cleanup receipt lacks its consumed current owner'; end if;
    new.created_at=clock_timestamp();
    select count(*) into source_count from enterprise_ai_credential_cleanup_source(challenge.credential_operation_id,new.task_id);
    if new.state='REJECTED' then
        if source_count<>0 then raise exception 'Existing original credential cannot become a false missing-source receipt'; end if;
        return new;
    end if;
    if source_count<>1 then raise exception 'Cleanup lacks one exact signed source'; end if;
    select * into source from enterprise_ai_credential_cleanup_source(challenge.credential_operation_id,new.task_id);
    if source.credential_id is distinct from new.credential_id or source.delivery_id is distinct from new.delivery_id
        or not exists(select 1 from enterprise_ai_native_credential where id=new.credential_id and delivery_id=new.delivery_id and state in ('REVOKED','EXPIRED'))
        or exists(select 1 from enterprise_ai_native_delivery where id=new.delivery_id and state<>'INVALIDATED')
    then raise exception 'Cleanup cannot retarget a credential or precede its enterprise revocation'; end if;
    return new;
end $function$;

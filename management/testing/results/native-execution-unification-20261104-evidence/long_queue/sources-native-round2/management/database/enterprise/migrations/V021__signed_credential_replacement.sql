-- Signed renewal/preparation metadata. No native issuance, material delivery or adoption permission.
create table enterprise_ai_credential_replacement_challenge (
    id uuid primary key,
    operation_id uuid not null unique,
    task_id uuid not null references enterprise_ai_task(id),
    generation bigint not null check(generation>0),
    preparation_operation_id uuid not null,
    session_ref uuid not null references enterprise_ai_desktop_session(ref),
    execution_instance_id uuid not null references enterprise_ai_execution_instance(id),
    actor_id bigint not null,
    intent jsonb not null check(jsonb_typeof(intent)='object'),
    body_hash char(64) not null check(body_hash~'^[0-9a-f]{64}$'),
    nonce char(64) not null check(nonce~'^[0-9a-f]{64}$'),
    issued_at timestamptz not null,
    expires_at timestamptz not null,
    consumed_at timestamptz,
    check(expires_at>issued_at and expires_at<=issued_at+interval '60 seconds'),
    check(consumed_at is null or consumed_at>=issued_at and consumed_at<expires_at)
);
create index enterprise_ai_credential_replacement_pending on enterprise_ai_credential_replacement_challenge(session_ref,expires_at) where consumed_at is null;
create table enterprise_ai_credential_replacement_receipt (
    operation_id uuid primary key references enterprise_ai_credential_replacement_challenge(operation_id),
    state varchar(8) not null check(state in ('ACCEPTED','REJECTED')),
    error_code varchar(64),
    http_status integer not null,
    replaces_credential_id uuid references enterprise_ai_native_credential(id),
    credential_id uuid unique references enterprise_ai_native_credential(id),
    delivery_id uuid,
    lease_id uuid references enterprise_ai_binding_lease(id),
    lease_sequence_before bigint,
    lease_sequence_after bigint,
    lease_expires_at timestamptz,
    created_at timestamptz not null default clock_timestamp(),
    check((state='ACCEPTED' and error_code is null and http_status=200 and replaces_credential_id is not null and credential_id is not null
        and delivery_id is not null and lease_id is not null and lease_sequence_before is not null and lease_sequence_after is not null and lease_sequence_before>0 and lease_sequence_after=lease_sequence_before+1 and lease_expires_at is not null)
        or (state='REJECTED' and error_code is not null and http_status between 400 and 599 and replaces_credential_id is null and credential_id is null
            and delivery_id is null and lease_id is null and lease_sequence_before is null and lease_sequence_after is null and lease_expires_at is null))
);

create function enterprise_ai_credential_replacement_challenge_guard() returns trigger language plpgsql as $function$
declare logical text;
begin
    if tg_op='DELETE' then raise exception 'REPLACEMENT_CHALLENGE_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if tg_op='INSERT' and (new.consumed_at is not null or new.issued_at>clock_timestamp() or new.issued_at<clock_timestamp()-interval '10 seconds')
        then raise exception 'REPLACEMENT_CHALLENGE_INVALID'; end if;
    if tg_op='UPDATE' then
        if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at') or old.consumed_at is not null or new.consumed_at is null
            then raise exception 'REPLACEMENT_CHALLENGE_IMMUTABLE'; end if;
        new.consumed_at=clock_timestamp();
        if new.consumed_at>=old.expires_at then raise exception 'REPLACEMENT_CHALLENGE_EXPIRED'; end if;
    end if;
    if not exists(select 1 from enterprise_ai_desktop_session s join enterprise_ai_execution_instance e on e.session_ref=s.ref
        join sys_user u on u.user_id=s.actor_id join enterprise_ai_desktop_task_owner o on o.actor_id=s.actor_id
        where s.ref=new.session_ref and e.id=new.execution_instance_id and s.actor_id=new.actor_id and o.task_id=new.task_id
            and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp() and e.expires_at>clock_timestamp()
            and new.expires_at<=least(s.expires_at,e.expires_at) and u.auth_version=s.auth_version
            and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null)
        then raise exception 'REPLACEMENT_OWNER_UNAVAILABLE'; end if;
    if coalesce(new.intent->>'expectedVersion','') !~ '^[1-9][0-9]{0,18}$'
        or coalesce(new.intent->>'expectedLeaseSequence','') !~ '^[1-9][0-9]{0,18}$'
        or (new.intent->>'expectedVersion')::numeric>9223372036854775807
        or (new.intent->>'expectedLeaseSequence')::numeric>=9223372036854775807
        then raise exception 'REPLACEMENT_INTENT_INVALID'; end if;
    logical=format('{"schemaVersion":1,"operationId":"%s","taskId":"%s","generation":"%s","preparationOperationId":"%s","executionInstanceId":"%s","expectedVersion":"%s","expectedLeaseSequence":"%s"}',
        new.operation_id,new.task_id,new.generation,new.preparation_operation_id,new.execution_instance_id,new.intent->>'expectedVersion',new.intent->>'expectedLeaseSequence');
    if new.intent is distinct from logical::jsonb or new.body_hash<>encode(sha256(convert_to(logical,'UTF8')),'hex') then raise exception 'REPLACEMENT_CANONICAL_INTENT_INVALID'; end if;
    if tg_op='INSERT' and (select count(*) from enterprise_ai_credential_replacement_challenge where session_ref=new.session_ref and consumed_at is null and expires_at>clock_timestamp())>=8
        then raise exception 'REPLACEMENT_CHALLENGE_LIMIT'; end if;
    return new;
end $function$;
create trigger enterprise_ai_credential_replacement_challenge_guard before insert or update or delete on enterprise_ai_credential_replacement_challenge
    for each row execute function enterprise_ai_credential_replacement_challenge_guard();

create function enterprise_ai_credential_replacement_receipt_guard() returns trigger language plpgsql as $function$
declare c enterprise_ai_credential_replacement_challenge;
begin
    if tg_op<>'INSERT' then raise exception 'REPLACEMENT_RECEIPT_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into c from enterprise_ai_credential_replacement_challenge where operation_id=new.operation_id;
    if c.consumed_at is null then raise exception 'REPLACEMENT_CHALLENGE_UNCONSUMED'; end if;
    if new.state='ACCEPTED' and not exists(
        select 1 from enterprise_ai_generation_preparation p join enterprise_ai_task t on t.id=p.task_id
        join enterprise_ai_generation g on (g.task_id,g.generation)=(p.task_id,p.generation)
        join enterprise_ai_native_credential_replacement r on r.replaces_credential_id=p.credential_id
        join enterprise_ai_native_credential candidate on candidate.id=r.credential_id
        join enterprise_ai_binding_lease l on l.id=r.lease_id
        join enterprise_ai_binding_lease_event e on e.lease_id=l.id and e.sequence=l.sequence and e.event_type='RENEWED'
        where p.operation_id=c.preparation_operation_id and p.task_id=c.task_id and p.generation=c.generation
            and p.runtime_session_ref=c.session_ref and p.runtime_execution_instance_id=c.execution_instance_id
            and p.runtime_actor_id=c.actor_id and t.version=(c.intent->>'expectedVersion')::bigint
            and t.state='RUNNING' and g.state='RUNNING' and l.state='LIVE' and l.expires_at>clock_timestamp()
            and new.replaces_credential_id=p.credential_id and new.credential_id=candidate.id and new.delivery_id=candidate.delivery_id
            and new.lease_id=l.id and new.lease_sequence_before=(c.intent->>'expectedLeaseSequence')::bigint
            and new.lease_sequence_after=l.sequence and r.lease_sequence=l.sequence and new.lease_expires_at=l.expires_at
            and candidate.state='ISSUING' and candidate.send_started_at is null
            and r.xmin=pg_current_xact_id()::xid and candidate.xmin=pg_current_xact_id()::xid and e.xmin=pg_current_xact_id()::xid
            and not enterprise_ai_native_generation_is_fenced(p.task_id,p.generation)
            and enterprise_ai_native_execution_key_is_current(p.credential_id)
    ) then raise exception 'REPLACEMENT_RECEIPT_SOURCE_UNAVAILABLE'; end if;
    new.created_at=clock_timestamp();return new;
end $function$;
create trigger enterprise_ai_credential_replacement_receipt_guard before insert or update or delete on enterprise_ai_credential_replacement_receipt
    for each row execute function enterprise_ai_credential_replacement_receipt_guard();
create function enterprise_ai_credential_replacement_consumption_guard() returns trigger language plpgsql as $function$
begin
    if new.consumed_at is not null and not exists(select 1 from enterprise_ai_credential_replacement_receipt where operation_id=new.operation_id)
        then raise exception 'REPLACEMENT_ORIGINAL_RECEIPT_REQUIRED'; end if;
    return null;
end $function$;
create constraint trigger enterprise_ai_credential_replacement_consumption after update on enterprise_ai_credential_replacement_challenge
    deferrable initially deferred for each row execute function enterprise_ai_credential_replacement_consumption_guard();

CREATE OR REPLACE FUNCTION public.enterprise_ai_control_operation_namespace_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare candidate uuid;
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if tg_table_name='enterprise_ai_operation' then candidate=new.id; else candidate=new.operation_id; end if;
    if (tg_table_name<>'enterprise_ai_operation' and exists(select 1 from enterprise_ai_operation where id=candidate))
        or (tg_table_name<>'enterprise_ai_task_create_challenge' and exists(select 1 from enterprise_ai_task_create_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_generation_challenge' and exists(select 1 from enterprise_ai_generation_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_credential_challenge' and exists(select 1 from enterprise_ai_credential_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_credential_cleanup_challenge' and exists(select 1 from enterprise_ai_credential_cleanup_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_generation_lifecycle_challenge' and exists(select 1 from enterprise_ai_generation_lifecycle_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_generation_closure_challenge' and exists(select 1 from enterprise_ai_generation_closure_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_credential_replacement_challenge' and exists(select 1 from enterprise_ai_credential_replacement_challenge where operation_id=candidate))
    then raise exception 'Control operation ID belongs to another immutable intent'; end if;
    return new;
end $function$;
create trigger enterprise_ai_credential_replacement_namespace before insert on enterprise_ai_credential_replacement_challenge
    for each row execute function enterprise_ai_control_operation_namespace_guard();

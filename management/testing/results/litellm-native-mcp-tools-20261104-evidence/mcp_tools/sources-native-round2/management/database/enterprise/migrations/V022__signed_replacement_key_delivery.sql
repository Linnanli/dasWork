-- Candidate issuance and one-use delivery, separately signed. No request adoption or old-Key withdrawal authority.
create table enterprise_ai_replacement_key_challenge (
    id uuid primary key,
    operation_id uuid not null unique,
    task_id uuid not null references enterprise_ai_task(id),
    generation bigint not null check(generation>0),
    replacement_operation_id uuid not null,
    session_ref uuid not null references enterprise_ai_desktop_session(ref),
    execution_instance_id uuid not null references enterprise_ai_execution_instance(id),
    actor_id bigint not null,
    action varchar(5) not null check(action in ('ISSUE','CLAIM')),
    intent jsonb not null check(jsonb_typeof(intent)='object'),
    body_hash char(64) not null check(body_hash~'^[0-9a-f]{64}$'),
    nonce char(64) not null check(nonce~'^[0-9a-f]{64}$'),
    issued_at timestamptz not null,
    expires_at timestamptz not null,
    consumed_at timestamptz,
    check(expires_at>issued_at and expires_at<=issued_at+interval '60 seconds'),
    check(consumed_at is null or consumed_at>=issued_at and consumed_at<expires_at)
);
create index enterprise_ai_replacement_key_pending on enterprise_ai_replacement_key_challenge(session_ref,expires_at) where consumed_at is null;
create table enterprise_ai_replacement_key_receipt (
    operation_id uuid primary key references enterprise_ai_replacement_key_challenge(operation_id),
    action varchar(5) not null check(action in ('ISSUE','CLAIM')),
    state varchar(8) not null check(state in ('ACCEPTED','REJECTED')),
    error_code varchar(64), http_status integer not null,
    task_version bigint not null check(task_version>0),
    replacement_operation_id uuid references enterprise_ai_credential_replacement_receipt(operation_id),
    credential_id uuid references enterprise_ai_native_credential(id), delivery_id uuid,
    created_at timestamptz not null default clock_timestamp(),
    check((state='ACCEPTED' and error_code is null and http_status=200 and replacement_operation_id is not null and credential_id is not null and delivery_id is not null)
        or (state='REJECTED' and error_code is not null and http_status between 400 and 599 and replacement_operation_id is null and credential_id is null and delivery_id is null))
);
create unique index enterprise_ai_replacement_key_one_action on enterprise_ai_replacement_key_receipt(replacement_operation_id,action) where state='ACCEPTED';
create function enterprise_ai_native_replacement_source_is_current(candidate_id uuid) returns boolean language sql as $function$
    select exists(
            select 1 from enterprise_ai_native_credential original_key
            join enterprise_ai_native_credential_replacement replacement on replacement.replaces_credential_id=original_key.id
            join enterprise_ai_native_credential candidate on candidate.id=replacement.credential_id
            join enterprise_ai_credential_replacement_receipt signed_receipt on signed_receipt.credential_id=candidate.id and signed_receipt.state='ACCEPTED'
            join enterprise_ai_generation_preparation p on p.credential_id=original_key.id
            join enterprise_ai_generation g on (g.task_id,g.generation)=(p.task_id,p.generation)
            join enterprise_ai_native_turn_activation a on (a.task_id,a.generation)=(p.task_id,p.generation)
            join enterprise_ai_task t on t.id=p.task_id
            join enterprise_ai_binding b on b.id=p.binding_id
            join enterprise_ai_binding_lease l on l.id=p.lease_id
            join enterprise_ai_native_delivery d on d.id=original_key.delivery_id and d.credential_id=original_key.id
            join enterprise_ai_native_credential_gateway old_gateway on old_gateway.credential_id=original_key.id
            join enterprise_ai_native_credential_gateway new_gateway on new_gateway.credential_id=candidate.id
            join enterprise_ai_gateway_service_identity service on service.id=old_gateway.service_id and service.gateway_id=old_gateway.gateway_id
            join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
            join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
            join sys_user u on u.user_id=p.runtime_actor_id
            join enterprise_ai_task_execution_limit caps on caps.task_id=p.task_id
            join enterprise_ai_task_execution_pointer pointer on pointer.task_id=p.task_id
            join enterprise_ai_task_generation_clock timer on (timer.task_id,timer.generation)=(p.task_id,p.generation)
            cross join enterprise_ai_control_state control
            where candidate.id=candidate_id and control.instance_id=1
            and replacement.binding_id=p.binding_id and replacement.lease_id=p.lease_id and replacement.lease_sequence=l.sequence
            and g.state='RUNNING' and t.state='RUNNING' and b.state='ACTIVE' and t.version=a.task_version_after
            and g.thread_id=a.native_thread_id and g.native_turn_id=a.native_turn_id
            and original_key.state='ACTIVE' and original_key.cleanup_state='NOT_REQUESTED' and original_key.native_expires_at>clock_timestamp()
            and original_key.contract_version='LITELLM_NATIVE_V1' and original_key.protocol='RESPONSES' and d.state='CLAIMED' and d.claimed_at is not null
            and (candidate.state in ('ISSUING','ISSUE_UNKNOWN') or candidate.state='ACTIVE' and candidate.cleanup_state='NOT_REQUESTED')
            and candidate.delivery_id<>original_key.delivery_id and candidate.key_alias<>original_key.key_alias
            and (candidate.binding_id,candidate.lease_id,candidate.task_id,candidate.generation,candidate.session_ref,candidate.execution_instance_id,
                candidate.route,candidate.protocol,candidate.contract_version,candidate.native_user_id,candidate.native_model_id,
                candidate.native_model_revision,candidate.native_price_revision,candidate.native_binding)
                =(original_key.binding_id,original_key.lease_id,original_key.task_id,original_key.generation,original_key.session_ref,original_key.execution_instance_id,
                original_key.route,original_key.protocol,original_key.contract_version,original_key.native_user_id,original_key.native_model_id,
                original_key.native_model_revision,original_key.native_price_revision,original_key.native_binding)
            and (old_gateway.service_id,old_gateway.gateway_id,old_gateway.admin_origin,old_gateway.admin_certificate_fingerprint)
                =(new_gateway.service_id,new_gateway.gateway_id,new_gateway.admin_origin,new_gateway.admin_certificate_fingerprint)
            and signed_receipt.replaces_credential_id=original_key.id and signed_receipt.delivery_id=candidate.delivery_id
            and signed_receipt.lease_id=l.id and signed_receipt.lease_sequence_after=replacement.lease_sequence
            and service.state='LIVE' and l.state='LIVE' and l.expires_at>clock_timestamp()
            and (l.binding_id,l.task_id,l.generation,l.session_ref,l.execution_instance_id,l.policy_epoch)
                =(p.binding_id,p.task_id,p.generation,p.runtime_session_ref,p.runtime_execution_instance_id,p.policy_epoch)
            and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp()
            and (s.actor_id,s.auth_version)=(p.runtime_actor_id,p.runtime_auth_version)
            and e.session_ref=s.ref and e.key_fingerprint=p.runtime_key_fingerprint and e.expires_at>clock_timestamp()
            and p.admission_profile='TRUSTED_MAIN_V1' and p.runtime_expires_at>clock_timestamp()
            and u.auth_version=p.runtime_auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null
            and (p.policy_epoch,p.catalog_version)=(control.policy_epoch,control.catalog_version)
            and enterprise_ai_native_execution_key_is_current(original_key.id)
            and not enterprise_ai_native_generation_is_fenced(p.task_id,p.generation)
            and not exists(select 1 from enterprise_ai_native_authentication_failure f where (f.task_id,f.generation)=(p.task_id,p.generation))
            and not exists(select 1 from enterprise_ai_native_credential_authentication_failure f where (f.task_id,f.generation)=(p.task_id,p.generation))
            and caps.policy_ref=p.limit_policy_ref and pointer.generation=p.generation and pointer.version=p.generation+1
            and pointer.native_thread_id=g.thread_id and timer.state='OPEN' and timer.opened_at<=clock_timestamp()
            and (select ceil(coalesce(sum(extract(epoch from(coalesce(k.closed_at,clock_timestamp())-k.opened_at))*1000),0))
                from enterprise_ai_task_generation_clock k where k.task_id=p.task_id)<caps.max_active_millis
    );
$function$;
create function enterprise_ai_replacement_key_challenge_guard() returns trigger language plpgsql as $function$
declare logical text;
begin
    if tg_op='DELETE' then raise exception 'REPLACEMENT_KEY_CHALLENGE_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if tg_op='INSERT' and (new.consumed_at is not null or new.issued_at>clock_timestamp() or new.issued_at<clock_timestamp()-interval '10 seconds')
        then raise exception 'REPLACEMENT_KEY_CHALLENGE_INVALID'; end if;
    if tg_op='UPDATE' then
        if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at') or old.consumed_at is not null or new.consumed_at is null
            then raise exception 'REPLACEMENT_KEY_CHALLENGE_IMMUTABLE'; end if;
        new.consumed_at=clock_timestamp();
        if new.consumed_at>=old.expires_at then raise exception 'REPLACEMENT_KEY_CHALLENGE_EXPIRED'; end if;
    end if;
    if not exists(select 1 from enterprise_ai_desktop_session s join enterprise_ai_execution_instance e on e.session_ref=s.ref
        join sys_user u on u.user_id=s.actor_id join enterprise_ai_desktop_task_owner o on o.actor_id=s.actor_id
        where s.ref=new.session_ref and e.id=new.execution_instance_id and s.actor_id=new.actor_id and o.task_id=new.task_id
            and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp() and e.expires_at>clock_timestamp()
            and new.expires_at<=least(s.expires_at,e.expires_at) and u.auth_version=s.auth_version
            and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null)
        then raise exception 'REPLACEMENT_KEY_OWNER_UNAVAILABLE'; end if;
    if coalesce(new.intent->>'expectedVersion','') !~ '^[1-9][0-9]{0,18}$'
        or coalesce(new.intent->>'expectedLeaseSequence','') !~ '^[1-9][0-9]{0,18}$'
        or (new.intent->>'expectedVersion')::numeric>9223372036854775807
        or (new.intent->>'expectedLeaseSequence')::numeric>9223372036854775807
        then raise exception 'REPLACEMENT_KEY_INTENT_INVALID'; end if;
    logical=format('{"schemaVersion":1,"operationId":"%s","taskId":"%s","generation":"%s","replacementOperationId":"%s","executionInstanceId":"%s","expectedVersion":"%s","expectedLeaseSequence":"%s","action":"%s"}',
        new.operation_id,new.task_id,new.generation,new.replacement_operation_id,new.execution_instance_id,new.intent->>'expectedVersion',new.intent->>'expectedLeaseSequence',new.action);
    if new.intent is distinct from logical::jsonb or new.body_hash<>encode(sha256(convert_to(logical,'UTF8')),'hex') then raise exception 'REPLACEMENT_KEY_CANONICAL_INTENT_INVALID'; end if;
    if tg_op='INSERT' and (select count(*) from enterprise_ai_replacement_key_challenge where session_ref=new.session_ref and consumed_at is null and expires_at>clock_timestamp())>=8
        then raise exception 'REPLACEMENT_KEY_CHALLENGE_LIMIT'; end if;
    return new;
end $function$;
create trigger enterprise_ai_replacement_key_challenge_guard before insert or update or delete on enterprise_ai_replacement_key_challenge
    for each row execute function enterprise_ai_replacement_key_challenge_guard();

create function enterprise_ai_replacement_key_receipt_guard() returns trigger language plpgsql as $function$
declare c enterprise_ai_replacement_key_challenge;
begin
    if tg_op<>'INSERT' then raise exception 'REPLACEMENT_KEY_RECEIPT_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into c from enterprise_ai_replacement_key_challenge where operation_id=new.operation_id;
    if c.consumed_at is null or c.action<>new.action then raise exception 'REPLACEMENT_KEY_CHALLENGE_UNCONSUMED'; end if;
    if new.state='ACCEPTED' and not exists(
        select 1 from enterprise_ai_credential_replacement_receipt r
        join enterprise_ai_credential_replacement_challenge source using(operation_id)
        join enterprise_ai_task t on t.id=c.task_id
        join enterprise_ai_native_credential candidate on candidate.id=r.credential_id
        where r.operation_id=c.replacement_operation_id and r.state='ACCEPTED'
            and source.task_id=c.task_id and source.generation=c.generation and source.actor_id=c.actor_id
            and source.session_ref=c.session_ref and source.execution_instance_id=c.execution_instance_id
            and new.replacement_operation_id=r.operation_id and new.credential_id=candidate.id and new.delivery_id=candidate.delivery_id
            and new.task_version=t.version and new.task_version=(c.intent->>'expectedVersion')::bigint
            and r.lease_sequence_after=(c.intent->>'expectedLeaseSequence')::bigint
            and enterprise_ai_native_replacement_source_is_current(candidate.id)
            and ((c.action='ISSUE' and candidate.state='ISSUING' and candidate.send_started_at is null)
                or (c.action='CLAIM' and candidate.state='ACTIVE' and candidate.native_expires_at>clock_timestamp()
                    and exists(select 1 from enterprise_ai_native_delivery d where d.id=candidate.delivery_id and d.credential_id=candidate.id
                        and d.state='AVAILABLE' and d.expires_at>clock_timestamp())))
    ) then raise exception 'REPLACEMENT_KEY_RECEIPT_SOURCE_UNAVAILABLE'; end if;
    new.created_at=clock_timestamp();return new;
end $function$;
create trigger enterprise_ai_replacement_key_receipt_guard before insert or update or delete on enterprise_ai_replacement_key_receipt
    for each row execute function enterprise_ai_replacement_key_receipt_guard();
create function enterprise_ai_replacement_key_consumption_guard() returns trigger language plpgsql as $function$
begin
    if new.consumed_at is not null and not exists(select 1 from enterprise_ai_replacement_key_receipt where operation_id=new.operation_id)
        then raise exception 'REPLACEMENT_KEY_ORIGINAL_RECEIPT_REQUIRED'; end if;
    return null;
end $function$;
create constraint trigger enterprise_ai_replacement_key_consumption after update on enterprise_ai_replacement_key_challenge
    deferrable initially deferred for each row execute function enterprise_ai_replacement_key_consumption_guard();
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
        or (tg_table_name<>'enterprise_ai_replacement_key_challenge' and exists(select 1 from enterprise_ai_replacement_key_challenge where operation_id=candidate))
    then raise exception 'Control operation ID belongs to another immutable intent'; end if;
    return new;
end $function$;
create trigger enterprise_ai_replacement_key_namespace before insert on enterprise_ai_replacement_key_challenge
    for each row execute function enterprise_ai_control_operation_namespace_guard();
-- Native creation needs a separate accepted ISSUE signature. Generic preparation is not permission.
create or replace function enterprise_ai_native_credential_replacement_unsent_guard() returns trigger language plpgsql as $function$
begin
    if new.send_started_at is not null and exists(select 1 from enterprise_ai_native_credential_replacement r where r.credential_id=new.id)
        and not exists(select 1 from enterprise_ai_replacement_key_receipt r where r.credential_id=new.id and r.action='ISSUE' and r.state='ACCEPTED')
        then raise exception 'NATIVE_CREDENTIAL_REPLACEMENT_NOT_CONNECTED'; end if;
    return new;
end $function$;
CREATE OR REPLACE FUNCTION public.enterprise_ai_prepared_credential_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare original enterprise_ai_generation_preparation; credential enterprise_ai_native_credential;
begin
    -- Only the signed replacement branch may use the already-running preparation's binding.
    if tg_table_name='enterprise_ai_native_credential' then
        if exists(select 1 from enterprise_ai_native_credential_replacement where credential_id=new.id) then
            if new.state in ('ISSUE_UNKNOWN','ACTIVE') and (not enterprise_ai_native_replacement_source_is_current(new.id)
                or not exists(select 1 from enterprise_ai_replacement_key_receipt where credential_id=new.id and action='ISSUE' and state='ACCEPTED'))
                then raise exception 'REPLACEMENT_KEY_SOURCE_UNAVAILABLE'; end if;
            return new;
        end if;
    elsif tg_table_name='enterprise_ai_native_delivery' then
        if exists(select 1 from enterprise_ai_native_credential_replacement where credential_id=new.credential_id) then
            if new.state='INVALIDATED' then return new; end if;
            if not enterprise_ai_native_replacement_source_is_current(new.credential_id)
                or not exists(select 1 from enterprise_ai_replacement_key_receipt where credential_id=new.credential_id and action='ISSUE' and state='ACCEPTED')
                or (new.state in ('CLAIMING','CLAIMED') and not exists(select 1 from enterprise_ai_replacement_key_receipt where credential_id=new.credential_id and action='CLAIM' and state='ACCEPTED'))
                then raise exception 'REPLACEMENT_KEY_SOURCE_UNAVAILABLE'; end if;
            return new;
        end if;
    end if;
    if tg_table_name='enterprise_ai_binding' then
        if new.state='ACTIVE' and exists(select 1 from enterprise_ai_generation g where g.task_id=new.task_id and g.generation=new.generation and g.state='PREPARED')
        then raise exception 'PREPARED_BINDING_REQUIRES_NATIVE_TURN'; end if;
        return new;
    elsif tg_table_name='enterprise_ai_native_credential' then
        if new.state not in ('ISSUE_UNKNOWN','ACTIVE') then return new; end if;
        select * into original from enterprise_ai_generation_preparation where binding_id=new.binding_id;
        if not found then return new; end if;
        if new.id<>original.credential_id or new.delivery_id<>original.delivery_id or new.lease_id<>original.lease_id
            or new.task_id<>original.task_id or new.generation<>original.generation or new.session_ref<>original.runtime_session_ref
            or new.execution_instance_id<>original.runtime_execution_instance_id or new.protocol<>'RESPONSES'
        then raise exception 'PREPARED_CREDENTIAL_ORIGIN_INVALID'; end if;
    else
        if new.state='INVALIDATED' then return new; end if;
        select * into original from enterprise_ai_generation_preparation where delivery_id=new.id;
        if not found then return new; end if;
        if new.credential_id<>original.credential_id or new.session_ref<>original.runtime_session_ref or new.execution_instance_id<>original.runtime_execution_instance_id
        then raise exception 'PREPARED_CREDENTIAL_ORIGIN_INVALID'; end if;
        select * into credential from enterprise_ai_native_credential where id=original.credential_id;
        if new.state in ('CLAIMING','CLAIMED') and (credential.state<>'ACTIVE' or credential.native_expires_at<=clock_timestamp())
        then raise exception 'PREPARED_CREDENTIAL_SOURCE_UNAVAILABLE'; end if;
    end if;
    if not exists(select 1 from enterprise_ai_binding_lease l where l.id=original.lease_id and l.binding_id=original.binding_id
        and l.task_id=original.task_id and l.generation=original.generation and l.session_ref=original.runtime_session_ref
        and l.execution_instance_id=original.runtime_execution_instance_id and l.policy_epoch=original.policy_epoch
        and l.state='LIVE' and l.sequence=1 and l.expires_at>clock_timestamp())
        or not enterprise_ai_prepared_credential_source_is_current(original.binding_id)
    then raise exception 'PREPARED_CREDENTIAL_SOURCE_UNAVAILABLE'; end if;
    return new;
end $function$
;


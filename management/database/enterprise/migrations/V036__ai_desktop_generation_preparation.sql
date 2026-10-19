-- Atomic first Desktop preparation. Retains original qualification evidence, never grants dispatch.
alter table enterprise_ai_generation drop constraint enterprise_ai_generation_state_check;
alter table enterprise_ai_generation add constraint enterprise_ai_generation_state_check check(state in ('PREPARED','READY','RUNNING','STOPPING','CLOSED'));
drop index enterprise_ai_generation_active;
create unique index enterprise_ai_generation_active on enterprise_ai_generation(task_id) where state in ('PREPARED','READY','RUNNING','STOPPING');
alter table enterprise_ai_generation_control_receipt drop constraint enterprise_ai_generation_control_receipt_state_check;
alter table enterprise_ai_generation_control_receipt drop constraint enterprise_ai_generation_control_receipt_error_code_check;
alter table enterprise_ai_generation_control_receipt drop constraint enterprise_ai_generation_control_receipt_http_status_check;
alter table enterprise_ai_generation_control_receipt alter column error_code drop not null;
alter table enterprise_ai_generation_control_receipt add column generation bigint;
alter table enterprise_ai_generation_control_receipt add constraint enterprise_ai_generation_control_outcome check(
    (state='PREPARED' and error_code is null and http_status=200 and generation is not null and generation=1)
    or (state='REJECTED' and generation is null and http_status in (409,503) and error_code is not null and error_code in
        ('RUNTIME_NOT_QUALIFIED','RUNTIME_QUALIFICATION_UNAVAILABLE','TASK_VERSION_CONFLICT','TASK_NOT_READY','GENERATION_ACTIVE',
         'MODEL_RESELECT_REQUIRED','GENERATION_RECOVERY_UNAVAILABLE','GENERATION_PREPARATION_UNAVAILABLE',
         'TASK_LIMITS_NOT_CONFIGURED','TASK_COUNTERS_UNAVAILABLE','TASK_PRIOR_EXECUTION_UNRESOLVED')));

create table enterprise_ai_generation_preparation (
    operation_id uuid primary key references enterprise_ai_generation_challenge(operation_id),
    task_id uuid not null references enterprise_ai_desktop_task_owner(task_id),
    generation bigint not null check(generation=1),
    task_version bigint not null check(task_version>1),
    binding_id uuid not null unique references enterprise_ai_binding(id),
    lease_id uuid not null unique,
    credential_id uuid not null unique,
    delivery_id uuid not null unique,
    price_revision bigint not null check(price_revision>0),
    policy_epoch bigint not null check(policy_epoch>0),
    catalog_version bigint not null check(catalog_version>0),
    capability_digest char(64) not null check(capability_digest ~ '^[0-9a-f]{64}$'),
    limit_policy_ref varchar(128) not null,
    runtime_reference varchar(256) not null check(length(runtime_reference) between 1 and 256 and runtime_reference ~ '^[A-Za-z0-9._:/-]+$'),
    runtime_version bigint not null check(runtime_version>0),
    runtime_enterprise_id uuid not null,
    runtime_actor_id bigint not null,
    runtime_auth_version bigint not null,
    runtime_session_ref uuid not null,
    runtime_execution_instance_id uuid not null,
    runtime_key_fingerprint char(64) not null check(runtime_key_fingerprint ~ '^[0-9a-f]{64}$'),
    runtime_qualified_at timestamptz not null,
    runtime_expires_at timestamptz not null,
    created_at timestamptz not null default clock_timestamp(),
    unique(task_id,generation),
    foreign key(task_id,generation) references enterprise_ai_generation(task_id,generation),
    foreign key(lease_id,binding_id,task_id,generation) references enterprise_ai_binding_lease(id,binding_id,task_id,generation) deferrable initially deferred,
    foreign key(credential_id,delivery_id,runtime_session_ref,runtime_execution_instance_id)
        references enterprise_ai_native_credential(id,delivery_id,session_ref,execution_instance_id) deferrable initially deferred,
    check(runtime_expires_at>runtime_qualified_at)
);
create trigger enterprise_ai_generation_preparation_control before insert on enterprise_ai_generation_preparation
    for each row execute function enterprise_ai_accounting_control_lock();
create trigger enterprise_ai_generation_preparation_immutable before update or delete on enterprise_ai_generation_preparation
    for each row execute function enterprise_ai_reject_snapshot_mutation();

-- Presence here records evidence checked by the independent production gate. SQL metadata is not a qualification issuer.
create function enterprise_ai_generation_preparation_guard() returns trigger language plpgsql as $$
declare c enterprise_ai_generation_challenge; s enterprise_ai_desktop_session; e enterprise_ai_execution_instance;
    g enterprise_ai_generation; t enterprise_ai_task; b enterprise_ai_binding; control enterprise_ai_control_state;
begin
    select * into c from enterprise_ai_generation_challenge where operation_id=new.operation_id;
    select * into s from enterprise_ai_desktop_session where ref=c.session_ref;
    select * into e from enterprise_ai_execution_instance where id=c.execution_instance_id;
    select * into g from enterprise_ai_generation where task_id=new.task_id and generation=new.generation;
    select * into t from enterprise_ai_task where id=new.task_id for update;
    select * into b from enterprise_ai_binding where id=new.binding_id;
    select * into control from enterprise_ai_control_state where instance_id=1;
    if c.id is null or c.consumed_at is null or c.task_id<>new.task_id or new.task_version<>c.expected_version+1 or t.version<>new.task_version
        or t.state<>'READY' or g.state<>'PREPARED' or g.native_turn_id is not null or g.thread_id<>c.native_thread_id
        or g.session_ref<>c.session_ref or g.execution_instance_id<>c.execution_instance_id
        or b.task_id<>new.task_id or b.generation<>new.generation or b.state<>'PENDING' or b.purpose<>'BUSINESS'
        or new.policy_epoch<>control.policy_epoch or new.catalog_version<>control.catalog_version or g.policy_epoch<>new.policy_epoch
        or (c.intent->>'contextMode') is distinct from 'REUSE' or (c.intent->'resumeFromGeneration') is distinct from 'null'::jsonb
        or (c.intent->'selection'->>'modelId') is distinct from g.model_id::text
        or (c.intent->'selection'->>'revision') is distinct from g.model_revision::text
        or (c.intent->'selection'->>'priceRevision') is distinct from new.price_revision::text
        or (c.intent->'selection'->>'policyEpoch') is distinct from new.policy_epoch::text
        or (c.intent->'selection'->>'catalogVersion') is distinct from new.catalog_version::text
        or (c.intent->'selection'->>'capabilityDigest') is distinct from new.capability_digest
    then raise exception 'GENERATION_PREPARATION_ORIGIN_INVALID'; end if;
    if s.ref is null or e.id is null or s.purpose<>'NORMAL' or s.revoked_at is not null or s.expires_at<=clock_timestamp()
        or e.session_ref<>s.ref or e.expires_at<=clock_timestamp() or new.runtime_actor_id<>c.actor_id or new.runtime_actor_id<>s.actor_id
        or new.runtime_auth_version<>s.auth_version or new.runtime_session_ref<>s.ref or new.runtime_execution_instance_id<>e.id
        or new.runtime_key_fingerprint<>e.key_fingerprint or new.runtime_qualified_at>clock_timestamp() or new.runtime_expires_at<=clock_timestamp()
        or new.runtime_enterprise_id is distinct from (select public_id from enterprise_ai_desktop_identity where instance_id=s.instance_id)
    then raise exception 'GENERATION_PREPARATION_QUALIFICATION_INVALID'; end if;
    if not exists(select 1 from enterprise_ai_task_execution_limit l join enterprise_ai_task_execution_pointer p using(task_id)
        where l.task_id=new.task_id and l.policy_ref=new.limit_policy_ref and p.generation=new.generation and p.native_thread_id=c.native_thread_id and p.version=2)
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_price_revision pr on pr.model_id=m.id and pr.model_revision=m.active_revision and pr.revision=m.active_price_revision
            where m.id=g.model_id and m.active_revision=g.model_revision and m.active_price_revision=new.price_revision)
        or exists(select 1 from enterprise_ai_billing_model_pause where model_id=g.model_id)
    then raise exception 'GENERATION_PREPARATION_CURRENT_SOURCE_INVALID'; end if;
    new.created_at=clock_timestamp();return new;
end $$;
create trigger enterprise_ai_generation_preparation_origin before insert on enterprise_ai_generation_preparation
    for each row execute function enterprise_ai_generation_preparation_guard();

create function enterprise_ai_prepared_generation_guard() returns trigger language plpgsql as $$
begin
    if tg_op='INSERT' and new.state='PREPARED' then
        if new.generation<>1 or new.thread_id is null or new.native_turn_id is not null
            or not exists(select 1 from enterprise_ai_desktop_task_owner where task_id=new.task_id)
            or not exists(select 1 from enterprise_ai_task_execution_limit where task_id=new.task_id)
        then raise exception 'GENERATION_PREPARATION_SOURCE_REQUIRED'; end if;
    elsif tg_op='UPDATE' and (old.state='PREPARED' or new.state='PREPARED') then
        raise exception 'GENERATION_ACTIVATION_UNAVAILABLE'; -- Native adoption/bind-turn/verified stop needs its own versioned owner.
    end if;
    return new;
end $$;
create trigger enterprise_ai_prepared_generation_origin before insert or update on enterprise_ai_generation
    for each row execute function enterprise_ai_prepared_generation_guard();
create or replace function enterprise_ai_task_clock_guard() returns trigger language plpgsql as $$
begin
    if tg_op='DELETE' then raise exception 'TASK_GENERATION_CLOCK_RETAINED'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    perform id from enterprise_ai_task where id=new.task_id for update;
    if tg_op='INSERT' then
        if not exists(select 1 from enterprise_ai_generation g where g.task_id=new.task_id and g.generation=new.generation
            and g.thread_id=new.native_thread_id and g.state in ('PREPARED','READY','RUNNING'))
        then raise exception 'TASK_GENERATION_CLOCK_OWNER_INVALID'; end if;
        new.opened_at=clock_timestamp();new.state='OPEN';
    elsif (to_jsonb(new)-'state')<>(to_jsonb(old)-'state') or old.state='UNKNOWN' or new.state<>'UNKNOWN' then
        raise exception 'TASK_GENERATION_CLOCK_IMMUTABLE';
    end if;
    return new;
end $$;

create or replace function enterprise_ai_task_generation_tracking() returns trigger language plpgsql as $$
begin
    if not exists(select 1 from enterprise_ai_task_execution_limit where task_id=new.task_id) then return new; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    perform id from enterprise_ai_task where id=new.task_id for update;
    if tg_op='INSERT' then
        if new.generation<>1 or new.thread_id is null or new.state not in ('PREPARED','READY','RUNNING')
            or exists(select 1 from enterprise_ai_task_generation_clock where task_id=new.task_id)
            or not exists(select 1 from enterprise_ai_task_execution_pointer where task_id=new.task_id and generation is null)
        then raise exception 'TASK_PRIOR_EXECUTION_UNRESOLVED'; end if;
        if exists(select 1 from enterprise_ai_desktop_task_owner where task_id=new.task_id)
            and not exists(select 1 from enterprise_ai_task_thread where task_id=new.task_id and native_thread_id=new.thread_id)
        then raise exception 'TASK_THREAD_NOT_OWNED'; end if;
        insert into enterprise_ai_task_generation_clock(task_id,generation,native_thread_id) values(new.task_id,new.generation,new.thread_id);
        update enterprise_ai_task_execution_pointer set generation=new.generation,native_thread_id=new.thread_id,version=version+1 where task_id=new.task_id;
    elsif new.state in ('STOPPING','CLOSED') then
        update enterprise_ai_task_generation_clock set state='UNKNOWN' where task_id=new.task_id and generation=new.generation and state='OPEN';
    end if;
    return new;
end $$;

create or replace function enterprise_ai_binding_lease_guard() returns trigger language plpgsql as $$
declare context record;
begin
    if tg_op='DELETE' then raise exception 'retained binding lease'; end if;
    if tg_op='INSERT' then
        if new.state<>'LIVE' or new.sequence<>1 or new.renewed_at<>new.issued_at or new.issued_at>clock_timestamp()
            or new.issued_at<clock_timestamp()-interval '10 seconds' then raise exception 'lease must originate from current PG time'; end if;
    else
        if (to_jsonb(new)-array['policy_epoch','sequence','renewed_at','expires_at','state','revoked_at'])<>
            (to_jsonb(old)-array['policy_epoch','sequence','renewed_at','expires_at','state','revoked_at'])
            or new.sequence<>old.sequence+1 or old.state<>'LIVE' then raise exception 'immutable or terminal binding lease'; end if;
        if new.state='LIVE' then
            if old.expires_at<=clock_timestamp() or new.renewed_at<=old.renewed_at
                or new.renewed_at>clock_timestamp() or new.renewed_at<clock_timestamp()-interval '10 seconds'
                or new.expires_at<=old.expires_at then raise exception 'expired lease cannot be revived'; end if;
        elsif new.renewed_at<>old.renewed_at or new.expires_at<>old.expires_at or new.policy_epoch<>old.policy_epoch then
            raise exception 'revocation cannot change original lease interval';
        elsif new.state='EXPIRED' and old.expires_at>clock_timestamp() then raise exception 'live lease cannot be marked expired';
        elsif new.state='REVOKED' and (new.revoked_at>clock_timestamp() or new.revoked_at<clock_timestamp()-interval '10 seconds') then
            raise exception 'revocation must use PG time';
        end if;
    end if;
    if new.state='LIVE' then
        select b.task_id,b.generation,g.session_ref,g.execution_instance_id,b.state binding_state,g.state generation_state,t.state task_state,c.policy_epoch
            into context from enterprise_ai_binding b join enterprise_ai_generation g using(task_id,generation)
            join enterprise_ai_task t on t.id=b.task_id cross join enterprise_ai_control_state c where b.id=new.binding_id and c.instance_id=1;
        if not found or context.task_id<>new.task_id or context.generation<>new.generation or context.session_ref<>new.session_ref
            or context.execution_instance_id<>new.execution_instance_id or context.binding_state not in ('PENDING','ACTIVE')
            or context.generation_state not in ('PREPARED','READY','RUNNING') or context.task_state not in ('READY','RUNNING')
            or context.policy_epoch<>new.policy_epoch then raise exception 'binding lease owner or current context differs'; end if;
        if context.generation_state='PREPARED' and (tg_op='UPDATE' or not exists(
            select 1 from enterprise_ai_generation_preparation p where p.task_id=new.task_id and p.generation=new.generation
            and p.lease_id=new.id and p.binding_id=new.binding_id and p.runtime_session_ref=new.session_ref
            and p.runtime_execution_instance_id=new.execution_instance_id and p.runtime_expires_at>clock_timestamp()))
        then raise exception 'PREPARED_LEASE_SOURCE_UNAVAILABLE'; end if;
    end if;
    return new;
end $$;
create or replace function enterprise_ai_generation_receipt_guard() returns trigger language plpgsql as $$
declare challenge enterprise_ai_generation_challenge; task enterprise_ai_task;
begin
    if tg_op<>'INSERT' then raise exception 'Generation control receipt is immutable'; end if;
    select * into challenge from enterprise_ai_generation_challenge where operation_id=new.operation_id;
    select * into task from enterprise_ai_task where id=new.task_id;
    if challenge.id is null or task.id is null or challenge.consumed_at is null or challenge.task_id<>new.task_id or task.version<>new.task_version
    then raise exception 'Generation receipt lacks consumed original challenge and observed task version'; end if;
    if new.state='PREPARED' then
        if not exists(select 1 from enterprise_ai_generation_preparation p where p.operation_id=new.operation_id and p.task_id=new.task_id
            and p.generation=new.generation and p.task_version=new.task_version) then raise exception 'GENERATION_PREPARATION_RECEIPT_SOURCE_REQUIRED'; end if;
    elsif exists(select 1 from enterprise_ai_generation_preparation where operation_id=new.operation_id)
        or (new.http_status=503)<>(new.error_code in ('RUNTIME_QUALIFICATION_UNAVAILABLE','GENERATION_PREPARATION_UNAVAILABLE','TASK_LIMITS_NOT_CONFIGURED','TASK_COUNTERS_UNAVAILABLE'))
    then raise exception 'Generation receipt error status is inconsistent'; end if;
    return new;
end $$;

create function enterprise_ai_generation_preparation_complete() returns trigger language plpgsql as $$
declare task uuid; gen bigint; p enterprise_ai_generation_preparation;
begin
    task=new.task_id;gen=new.generation;
    if tg_table_name='enterprise_ai_generation' then
        if new.state<>'PREPARED' then return null; end if;
    end if;
    select * into p from enterprise_ai_generation_preparation where task_id=task and generation=gen;
    if p.operation_id is null or p.runtime_expires_at<=clock_timestamp()
        or not exists(select 1 from enterprise_ai_task where id=task and state='READY' and version=p.task_version)
        or not exists(select 1 from enterprise_ai_desktop_session s join enterprise_ai_execution_instance e on e.session_ref=s.ref
            where s.ref=p.runtime_session_ref and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp()
            and e.id=p.runtime_execution_instance_id and e.expires_at>clock_timestamp())
        or not exists(select 1 from enterprise_ai_generation_control_receipt r where r.operation_id=p.operation_id and r.state='PREPARED'
            and r.generation=gen and r.task_id=task and r.task_version=p.task_version)
        or not exists(select 1 from enterprise_ai_binding_lease l where l.id=p.lease_id and l.binding_id=p.binding_id and l.task_id=task and l.generation=gen
            and l.state='LIVE' and l.sequence=1 and l.expires_at>clock_timestamp() and l.policy_epoch=p.policy_epoch
            and l.session_ref=p.runtime_session_ref and l.execution_instance_id=p.runtime_execution_instance_id)
        or not exists(select 1 from enterprise_ai_native_credential c where c.id=p.credential_id and c.delivery_id=p.delivery_id
            and c.binding_id=p.binding_id and c.lease_id=p.lease_id and c.task_id=task and c.generation=gen
            and c.state='ISSUING' and c.version=1 and c.protocol='RESPONSES' and c.send_started_at is null and c.native_fingerprint is null)
        or exists(select 1 from enterprise_ai_native_delivery where id=p.delivery_id)
    then raise exception 'GENERATION_PREPARATION_INCOMPLETE'; end if;
    return null;
end $$;
create constraint trigger enterprise_ai_prepared_generation_complete after insert on enterprise_ai_generation
    deferrable initially deferred for each row execute function enterprise_ai_generation_preparation_complete();
create constraint trigger enterprise_ai_generation_preparation_complete after insert on enterprise_ai_generation_preparation
    deferrable initially deferred for each row execute function enterprise_ai_generation_preparation_complete();

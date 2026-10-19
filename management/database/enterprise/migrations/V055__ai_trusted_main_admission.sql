-- First-phase business admission is explicitly distinct from independent process qualification.
-- Old records retain INDEPENDENT_RUNTIME_V1; immutable original outcomes are never reclassified.
alter table enterprise_ai_generation_preparation
    add column admission_profile varchar(32) not null default 'INDEPENDENT_RUNTIME_V1',
    add column business_checked_at timestamptz,
    alter column runtime_reference drop not null,
    alter column runtime_version drop not null,
    alter column runtime_qualified_at drop not null;
alter table enterprise_ai_generation_preparation add constraint enterprise_ai_generation_admission_profile check(
    (admission_profile='INDEPENDENT_RUNTIME_V1' and runtime_reference is not null and runtime_version is not null
        and runtime_qualified_at is not null and business_checked_at is null)
    or (admission_profile='TRUSTED_MAIN_V1' and runtime_reference is null and runtime_version is null and runtime_qualified_at is null
        and business_checked_at is not null and runtime_expires_at>business_checked_at));
comment on column enterprise_ai_generation_preparation.runtime_expires_at is
    'Original scope expiry: independent evidence expiry for INDEPENDENT_RUNTIME_V1; session/proof validity bound for TRUSTED_MAIN_V1. Never extended.';
comment on column enterprise_ai_generation_preparation.business_checked_at is
    'Signed Main business scope check; never an independent process attestation.';

create or replace function enterprise_ai_generation_preparation_guard() returns trigger language plpgsql as $$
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
        or new.runtime_key_fingerprint<>e.key_fingerprint or coalesce(new.runtime_qualified_at,new.business_checked_at)>clock_timestamp() or new.runtime_expires_at<=clock_timestamp()
        or new.runtime_enterprise_id is distinct from (select public_id from enterprise_ai_desktop_identity where instance_id=s.instance_id)
    then raise exception 'GENERATION_PREPARATION_QUALIFICATION_INVALID'; end if;
    if new.admission_profile='TRUSTED_MAIN_V1' and (new.runtime_expires_at>least(s.expires_at,e.expires_at)
        or new.business_checked_at<clock_timestamp()-interval '10 seconds')
    then raise exception 'GENERATION_PREPARATION_BUSINESS_SCOPE_INVALID'; end if;
    if not exists(select 1 from enterprise_ai_task_execution_limit l join enterprise_ai_task_execution_pointer p using(task_id)
        where l.task_id=new.task_id and l.policy_ref=new.limit_policy_ref and p.generation=new.generation and p.native_thread_id=c.native_thread_id and p.version=2)
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_price_revision pr on pr.model_id=m.id and pr.model_revision=m.active_revision and pr.revision=m.active_price_revision
            where m.id=g.model_id and m.active_revision=g.model_revision and m.active_price_revision=new.price_revision)
        or exists(select 1 from enterprise_ai_billing_model_pause where model_id=g.model_id)
    then raise exception 'GENERATION_PREPARATION_CURRENT_SOURCE_INVALID'; end if;
    new.created_at=clock_timestamp();return new;
end $$;

create or replace function enterprise_ai_prepared_credential_source_is_current(binding uuid) returns boolean language sql volatile as $$
    with moment as materialized(select clock_timestamp() now)
    select exists(
        select 1 from enterprise_ai_generation_preparation p
        join enterprise_ai_generation g using(task_id,generation)
        join enterprise_ai_task t on t.id=p.task_id
        join enterprise_ai_desktop_task_owner o on o.task_id=p.task_id
        join enterprise_ai_binding b on b.id=p.binding_id
        join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
        join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
        join sys_user u on u.user_id=s.actor_id
        join enterprise_ai_desktop_identity i on i.instance_id=s.instance_id
        join enterprise_ai_model m on m.id=g.model_id
        join enterprise_ai_price_revision pr on pr.model_id=m.id and pr.model_revision=m.active_revision and pr.revision=m.active_price_revision
        join enterprise_ai_task_execution_limit caps on caps.task_id=p.task_id
        join enterprise_ai_task_execution_pointer pointer on pointer.task_id=p.task_id
        join enterprise_ai_task_generation_clock timer on timer.task_id=p.task_id and timer.generation=p.generation
        cross join enterprise_ai_control_state control cross join moment
        where p.binding_id=binding and control.instance_id=1
        and g.state='PREPARED' and g.native_turn_id is null and g.thread_id=pointer.native_thread_id
        and b.task_id=p.task_id and b.generation=p.generation and b.model_id=g.model_id and b.model_revision=g.model_revision and b.state='PENDING' and b.purpose='BUSINESS'
        and t.state='READY' and t.version=p.task_version and o.actor_id=p.runtime_actor_id
        and s.actor_id=p.runtime_actor_id and s.auth_version=p.runtime_auth_version and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>moment.now
        and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null and u.auth_version=s.auth_version
        and e.session_ref=s.ref and e.id=g.execution_instance_id and g.session_ref=s.ref and e.expires_at>moment.now and e.key_fingerprint=p.runtime_key_fingerprint
        and i.public_id=p.runtime_enterprise_id and coalesce(p.runtime_qualified_at,p.business_checked_at)<=moment.now and p.runtime_expires_at>moment.now
        and p.policy_epoch=control.policy_epoch and g.policy_epoch=p.policy_epoch and p.catalog_version=control.catalog_version
        and m.active_revision=g.model_revision and m.active_price_revision=p.price_revision and m.active_release_id is not null
        and caps.policy_ref=p.limit_policy_ref and pointer.generation=p.generation and pointer.version=2
        and timer.state='OPEN' and timer.opened_at<=moment.now and ceil(extract(epoch from(moment.now-timer.opened_at))*1000)<caps.max_active_millis
        and not exists(select 1 from enterprise_ai_billing_model_pause pause where pause.model_id=m.id)
        and not exists(select 1 from enterprise_ai_request r where r.task_id=p.task_id)
    );
$$;

create or replace function enterprise_ai_native_turn_hold_source_is_current(hold uuid,active boolean) returns boolean language sql volatile as $$
    with moment as materialized(select clock_timestamp() now)
    select exists(select 1 from enterprise_ai_native_request_hold h
        join enterprise_ai_generation_preparation p on p.task_id=h.task_id and p.generation=h.generation
        join enterprise_ai_generation g on g.task_id=p.task_id and g.generation=p.generation
        join enterprise_ai_task t on t.id=p.task_id
        join enterprise_ai_native_credential c on c.id=p.credential_id
        join enterprise_ai_native_delivery d on d.id=p.delivery_id
        join enterprise_ai_binding_lease l on l.id=p.lease_id
        join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
        join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
        left join enterprise_ai_native_turn_activation a on a.task_id=p.task_id and a.generation=p.generation
        cross join moment
        where h.id=hold and h.state in ('CONFIRMED','SEND_CLAIMED') and h.expires_at>moment.now
        and h.credential_id=p.credential_id and h.binding_id=p.binding_id and h.lease_id=p.lease_id and h.native_thread_id=g.thread_id
        and c.contract_version='LITELLM_NATIVE_V1' and c.state='ACTIVE' and c.cleanup_state='NOT_REQUESTED'
        and c.native_expires_at>moment.now and c.protocol='RESPONSES' and d.state='CLAIMED' and d.claimed_at is not null
        and d.credential_id=c.id and c.delivery_id=d.id and c.binding_id=p.binding_id and c.lease_id=p.lease_id
        and c.session_ref=p.runtime_session_ref and c.execution_instance_id=p.runtime_execution_instance_id
        and l.binding_id=p.binding_id and l.task_id=p.task_id and l.generation=p.generation and l.state='LIVE'
        and l.policy_epoch=p.policy_epoch and l.expires_at>moment.now and l.session_ref=p.runtime_session_ref and l.execution_instance_id=p.runtime_execution_instance_id
        and e.session_ref=s.ref and e.key_fingerprint=p.runtime_key_fingerprint and e.expires_at>moment.now
        and exists(select 1 from enterprise_instance i join enterprise_ai_desktop_identity di on di.instance_id=i.id where i.id=1 and i.state='READY' and di.public_id=p.runtime_enterprise_id)
        and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>moment.now and s.actor_id=p.runtime_actor_id and s.auth_version=p.runtime_auth_version
        and (h.owner->>'enterpriseId')=p.runtime_enterprise_id::text and (h.owner->>'credentialId')=c.id::text
        and (h.owner->>'logicalRequestId')=h.logical_request_id::text and (h.owner->>'taskId')=p.task_id::text
        and (h.owner->>'generation')=p.generation::text and (h.owner->>'authVersion')=p.runtime_auth_version::text
        and (h.owner->>'policyEpoch')=p.policy_epoch::text and (h.owner->>'bindingId')=p.binding_id::text
        and (h.owner->>'leaseId')=p.lease_id::text and (h.owner->>'leaseSequence')=l.sequence::text
        and (h.owner->>'sessionRef')=p.runtime_session_ref::text and (h.owner->>'executionInstanceId')=p.runtime_execution_instance_id::text
        and (h.owner->>'nativeThreadId')=g.thread_id and (h.owner->>'nativeKeyFingerprint')=c.native_fingerprint
        and (h.owner->>'proofKeyFingerprint')=p.runtime_key_fingerprint and (h.owner->>'publicKey')=e.public_key
        and (h.owner->>'expiresAt')::timestamptz<=least(c.native_expires_at,l.expires_at,e.expires_at,s.expires_at,p.runtime_expires_at)
        and coalesce(p.runtime_qualified_at,p.business_checked_at)<=moment.now and p.runtime_expires_at>moment.now
        and enterprise_ai_native_execution_key_is_current(c.id)
        and ((not active and l.sequence=1 and (h.owner->>'taskVersion')=p.task_version::text
                and enterprise_ai_prepared_credential_source_is_current(p.binding_id))
            or (active and a.hold_id is not null and g.state='RUNNING' and g.native_turn_id=a.native_turn_id
                and h.native_turn_id=a.native_turn_id and g.thread_id=a.native_thread_id
                and t.state='RUNNING' and t.version=a.task_version_after
                and (h.owner->>'taskVersion')=(case when h.id=a.hold_id then a.task_version_before else a.task_version_after end)::text
                and exists(select 1 from enterprise_ai_binding b where b.id=p.binding_id and b.state='ACTIVE')
                and exists(select 1 from enterprise_ai_control_state cs where cs.instance_id=1 and cs.policy_epoch=p.policy_epoch and cs.catalog_version=p.catalog_version)
                and exists(select 1 from sys_user u where u.user_id=p.runtime_actor_id and u.auth_version=p.runtime_auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null)
                and exists(select 1 from enterprise_ai_model m where m.id=g.model_id and m.active_revision=g.model_revision and m.active_price_revision=p.price_revision and m.active_release_id is not null)
                and not exists(select 1 from enterprise_ai_billing_model_pause where model_id=g.model_id)))
    );
$$;

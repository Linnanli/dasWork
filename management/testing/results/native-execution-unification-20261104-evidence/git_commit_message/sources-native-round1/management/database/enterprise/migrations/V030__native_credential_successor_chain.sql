-- Each actually adopted leaf may own one fresh successor within the original preparation.
-- Root/binding/lease identity is immutable; these functions never extend native Key TTL or business authority.
-- Existing immutable replacement/adoption guards prove ancestry by induction: a fresh child may attach
-- only to the root or an adopted leaf. Possession, delivery, pending candidates and stale ancestors do not qualify.
create function enterprise_ai_native_credential_is_execution_leaf(key_id uuid) returns boolean language sql as $function$
    select exists(select 1 from enterprise_ai_native_credential c
        join enterprise_ai_generation_preparation p on p.binding_id=c.binding_id and p.lease_id=c.lease_id
        where c.id=key_id and (c.task_id,c.generation,c.session_ref,c.execution_instance_id)
            =(p.task_id,p.generation,p.runtime_session_ref,p.runtime_execution_instance_id)
        and (c.id=p.credential_id or exists(select 1 from enterprise_ai_native_credential_adoption a
            join enterprise_ai_native_credential_replacement r on r.credential_id=a.credential_id
                and r.replaces_credential_id=a.replaces_credential_id
            where a.credential_id=c.id and (a.task_id,a.generation,a.binding_id,a.lease_id)
                =(p.task_id,p.generation,p.binding_id,p.lease_id)
                and (r.binding_id,r.lease_id,r.lease_sequence)=(a.binding_id,a.lease_id,a.lease_sequence)))
        and not exists(select 1 from enterprise_ai_native_credential_adoption a where a.replaces_credential_id=c.id));
$function$;
comment on function enterprise_ai_native_credential_is_execution_leaf(uuid) is
    'Immutable preparation ancestry and current adopted leaf only; no temporal, issue, claim, renewal or dispatch authority.';


create or replace function enterprise_ai_native_credential_replacement_guard() returns trigger language plpgsql as $function$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_CREDENTIAL_REPLACEMENT_RETAINED'; end if;
    if new.created_at>clock_timestamp() or new.created_at<clock_timestamp()-interval '10 seconds'
        or not exists(
            select 1 from enterprise_ai_native_credential original_key
            join enterprise_ai_native_credential candidate on candidate.id=new.credential_id
            join enterprise_ai_generation_preparation p on p.binding_id=original_key.binding_id and p.lease_id=original_key.lease_id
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
            cross join enterprise_ai_control_state control
            where original_key.id=new.replaces_credential_id and control.instance_id=1
            and enterprise_ai_native_credential_is_execution_leaf(original_key.id)
            and new.binding_id=p.binding_id and new.lease_id=p.lease_id and new.lease_sequence=l.sequence
            and g.state='RUNNING' and t.state='RUNNING' and b.state='ACTIVE' and t.version=a.task_version_after
            and g.thread_id=a.native_thread_id and g.native_turn_id=a.native_turn_id
            and original_key.state='ACTIVE' and original_key.cleanup_state='NOT_REQUESTED' and original_key.native_expires_at>clock_timestamp()
            and original_key.contract_version='LITELLM_NATIVE_V1' and original_key.protocol='RESPONSES' and d.state='CLAIMED' and d.claimed_at is not null
            and candidate.state='ISSUING' and candidate.send_started_at is null and candidate.xmin=pg_current_xact_id()::xid
            and candidate.delivery_id<>original_key.delivery_id and candidate.key_alias<>original_key.key_alias
            and (candidate.binding_id,candidate.lease_id,candidate.task_id,candidate.generation,candidate.session_ref,candidate.execution_instance_id,
                candidate.route,candidate.protocol,candidate.contract_version,candidate.native_user_id,candidate.native_model_id,
                candidate.native_model_revision,candidate.native_price_revision,candidate.native_binding)
                =(original_key.binding_id,original_key.lease_id,original_key.task_id,original_key.generation,original_key.session_ref,original_key.execution_instance_id,
                original_key.route,original_key.protocol,original_key.contract_version,original_key.native_user_id,original_key.native_model_id,
                original_key.native_model_revision,original_key.native_price_revision,original_key.native_binding)
            and (old_gateway.service_id,old_gateway.gateway_id,old_gateway.admin_origin,old_gateway.admin_certificate_fingerprint)
                =(new_gateway.service_id,new_gateway.gateway_id,new_gateway.admin_origin,new_gateway.admin_certificate_fingerprint)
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
        ) then raise exception 'NATIVE_CREDENTIAL_REPLACEMENT_SOURCE_UNAVAILABLE'; end if;
    return new;
end $function$;

create or replace function enterprise_ai_credential_replacement_receipt_guard() returns trigger language plpgsql as $function$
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
        join enterprise_ai_native_credential_replacement r on r.binding_id=p.binding_id and r.lease_id=p.lease_id
        join enterprise_ai_native_credential candidate on candidate.id=r.credential_id
        join enterprise_ai_binding_lease l on l.id=r.lease_id
        join enterprise_ai_binding_lease_event e on e.lease_id=l.id and e.sequence=l.sequence and e.event_type='RENEWED'
        where p.operation_id=c.preparation_operation_id and p.task_id=c.task_id and p.generation=c.generation
            and p.runtime_session_ref=c.session_ref and p.runtime_execution_instance_id=c.execution_instance_id
            and p.runtime_actor_id=c.actor_id and t.version=(c.intent->>'expectedVersion')::bigint
            and t.state='RUNNING' and g.state='RUNNING' and l.state='LIVE' and l.expires_at>clock_timestamp()
            and new.replaces_credential_id=r.replaces_credential_id and new.credential_id=candidate.id and new.delivery_id=candidate.delivery_id
            and new.lease_id=l.id and new.lease_sequence_before=(c.intent->>'expectedLeaseSequence')::bigint
            and new.lease_sequence_after=l.sequence and r.lease_sequence=l.sequence and new.lease_expires_at=l.expires_at
            and candidate.state='ISSUING' and candidate.send_started_at is null
            and r.xmin=pg_current_xact_id()::xid and candidate.xmin=pg_current_xact_id()::xid and e.xmin=pg_current_xact_id()::xid
            and not enterprise_ai_native_generation_is_fenced(p.task_id,p.generation)
            and enterprise_ai_native_execution_key_is_current(r.replaces_credential_id)
            and enterprise_ai_native_credential_is_execution_leaf(r.replaces_credential_id)
    ) then raise exception 'REPLACEMENT_RECEIPT_SOURCE_UNAVAILABLE'; end if;
    new.created_at=clock_timestamp();return new;
end $function$;

create or replace function enterprise_ai_native_replacement_source_is_current(candidate_id uuid) returns boolean language sql as $function$
    select exists(
            select 1 from enterprise_ai_native_credential original_key
            join enterprise_ai_native_credential_replacement replacement on replacement.replaces_credential_id=original_key.id
            join enterprise_ai_native_credential candidate on candidate.id=replacement.credential_id
            join enterprise_ai_credential_replacement_receipt signed_receipt on signed_receipt.credential_id=candidate.id and signed_receipt.state='ACCEPTED'
            join enterprise_ai_generation_preparation p on p.binding_id=original_key.binding_id and p.lease_id=original_key.lease_id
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
            and enterprise_ai_native_credential_is_execution_leaf(original_key.id)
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

create or replace function enterprise_ai_native_claimed_candidate_is_current(candidate_id uuid) returns boolean language sql as $function$
    select exists(
            select 1 from enterprise_ai_native_credential original_key
            join enterprise_ai_native_credential_replacement replacement on replacement.replaces_credential_id=original_key.id
            join enterprise_ai_native_credential candidate on candidate.id=replacement.credential_id
            join enterprise_ai_credential_replacement_receipt signed_receipt on signed_receipt.credential_id=candidate.id and signed_receipt.state='ACCEPTED'
            join enterprise_ai_generation_preparation p on p.binding_id=original_key.binding_id and p.lease_id=original_key.lease_id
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
            and enterprise_ai_native_credential_is_execution_leaf(original_key.id)
            and replacement.binding_id=p.binding_id and replacement.lease_id=p.lease_id and replacement.lease_sequence=l.sequence
            and g.state='RUNNING' and t.state='RUNNING' and b.state='ACTIVE' and t.version=a.task_version_after
            and g.thread_id=a.native_thread_id and g.native_turn_id=a.native_turn_id
            and original_key.state='ACTIVE' and original_key.cleanup_state='NOT_REQUESTED'
            and original_key.contract_version='LITELLM_NATIVE_V1' and original_key.protocol='RESPONSES' and d.state='CLAIMED' and d.claimed_at is not null
            and candidate.state='ACTIVE' and candidate.cleanup_state='NOT_REQUESTED' and candidate.native_expires_at>clock_timestamp()
            and exists(select 1 from enterprise_ai_native_delivery claimed
                join enterprise_ai_replacement_key_receipt receipt on receipt.credential_id=candidate.id and receipt.delivery_id=claimed.id
                where claimed.id=candidate.delivery_id and claimed.credential_id=candidate.id and claimed.state='CLAIMED'
                    and claimed.claimed_at>=receipt.created_at and claimed.claimed_at<original_key.native_expires_at
                    and receipt.action='CLAIM' and receipt.state='ACCEPTED' and receipt.replacement_operation_id=signed_receipt.operation_id
                    and receipt.created_at<original_key.native_expires_at)
            and enterprise_ai_native_execution_key_is_current(candidate.id)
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

create or replace function enterprise_ai_native_adopted_key_is_current(candidate uuid) returns boolean language sql as $function$
    select exists(select 1 from enterprise_ai_native_credential_adoption a
        join enterprise_ai_native_credential_replacement r on r.credential_id=a.credential_id and r.replaces_credential_id=a.replaces_credential_id
        join enterprise_ai_generation_preparation p on p.binding_id=a.binding_id and p.lease_id=a.lease_id
        join enterprise_ai_native_credential c on c.id=a.credential_id
        join enterprise_ai_native_delivery d on d.id=c.delivery_id and d.credential_id=c.id
        join enterprise_ai_native_authenticated_request f on f.hold_id=a.hold_id
        join enterprise_ai_native_request_hold h on h.id=f.hold_id
        join enterprise_ai_generation g on (g.task_id,g.generation)=(p.task_id,p.generation)
        join enterprise_ai_native_turn_activation activation on (activation.task_id,activation.generation)=(g.task_id,g.generation)
        join enterprise_ai_task t on t.id=p.task_id
        join enterprise_ai_binding b on b.id=p.binding_id
        join enterprise_ai_binding_lease l on l.id=p.lease_id
        join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
        join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
        join enterprise_ai_native_credential_gateway o on o.credential_id=c.id
        join enterprise_ai_gateway_service_identity i on i.id=o.service_id and i.gateway_id=o.gateway_id
        join sys_user u on u.user_id=p.runtime_actor_id
        join enterprise_ai_task_execution_limit caps on caps.task_id=p.task_id
        join enterprise_ai_task_execution_pointer pointer on pointer.task_id=p.task_id
        join enterprise_ai_task_generation_clock timer on (timer.task_id,timer.generation)=(p.task_id,p.generation)
        cross join enterprise_ai_control_state control
        where a.credential_id=candidate and control.instance_id=1
        and (a.task_id,a.generation,a.binding_id,a.lease_id)=(p.task_id,p.generation,p.binding_id,p.lease_id)
        and a.lease_sequence<=l.sequence and enterprise_ai_native_credential_is_execution_leaf(c.id)
        and (r.binding_id,r.lease_id,r.lease_sequence)=(a.binding_id,a.lease_id,a.lease_sequence)
        and (c.task_id,c.generation,c.binding_id,c.lease_id,c.session_ref,c.execution_instance_id)
            =(p.task_id,p.generation,p.binding_id,p.lease_id,p.runtime_session_ref,p.runtime_execution_instance_id)
        and c.state='ACTIVE' and c.cleanup_state='NOT_REQUESTED' and c.native_expires_at>clock_timestamp()
        and c.contract_version='LITELLM_NATIVE_V1' and c.protocol='RESPONSES' and c.native_fingerprint=a.native_key_fingerprint
        and d.state='CLAIMED' and d.claimed_at is not null
        and (d.session_ref,d.execution_instance_id)=(p.runtime_session_ref,p.runtime_execution_instance_id)
        and (f.credential_id,f.native_key_fingerprint,f.owner_hash)=(c.id,c.native_fingerprint,h.owner_hash)
        and h.confirmation_hash=a.confirmation_hash and h.confirmed_at is not null
        and (h.task_id,h.generation,h.binding_id,h.lease_id)=(a.task_id,a.generation,a.binding_id,a.lease_id)
        and i.state='LIVE' and (h.service_id,h.gateway_id)=(o.service_id,o.gateway_id)
        and g.state='RUNNING' and t.state='RUNNING' and t.version=activation.task_version_after and b.state='ACTIVE'
        and g.thread_id=activation.native_thread_id and g.native_turn_id=activation.native_turn_id
        and l.state='LIVE' and l.expires_at>clock_timestamp() and l.policy_epoch=p.policy_epoch
        and (l.binding_id,l.task_id,l.generation,l.session_ref,l.execution_instance_id)=(p.binding_id,p.task_id,p.generation,p.runtime_session_ref,p.runtime_execution_instance_id)
        and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp()
        and (s.actor_id,s.auth_version)=(p.runtime_actor_id,p.runtime_auth_version)
        and e.session_ref=s.ref and e.key_fingerprint=p.runtime_key_fingerprint and e.expires_at>clock_timestamp()
        and exists(select 1 from enterprise_instance root join enterprise_ai_desktop_identity identity on identity.instance_id=root.id
            where root.id=1 and root.state='READY' and identity.public_id=p.runtime_enterprise_id)
        and p.admission_profile='TRUSTED_MAIN_V1' and p.runtime_expires_at>clock_timestamp()
        and u.auth_version=p.runtime_auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null
        and (p.policy_epoch,p.catalog_version)=(control.policy_epoch,control.catalog_version)
        and enterprise_ai_native_execution_key_is_current(c.id)
        and not enterprise_ai_native_generation_is_fenced(p.task_id,p.generation)
        and not exists(select 1 from enterprise_ai_native_authentication_failure f where (f.task_id,f.generation)=(p.task_id,p.generation))
        and not exists(select 1 from enterprise_ai_native_credential_authentication_failure f where (f.task_id,f.generation)=(p.task_id,p.generation))
        and caps.policy_ref=p.limit_policy_ref and pointer.generation=p.generation and pointer.version=p.generation+1
        and pointer.native_thread_id=g.thread_id and timer.state='OPEN' and timer.opened_at<=clock_timestamp()
        and (select ceil(coalesce(sum(extract(epoch from(coalesce(k.closed_at,clock_timestamp())-k.opened_at))*1000),0))
            from enterprise_ai_task_generation_clock k where k.task_id=p.task_id)<caps.max_active_millis
    );
$function$;

create or replace function public.enterprise_ai_native_turn_hold_source_is_current(hold uuid, active boolean)
 RETURNS boolean
 LANGUAGE sql
AS $function$
    with moment as materialized(select clock_timestamp() now)
    select exists(select 1 from enterprise_ai_native_request_hold h
        join enterprise_ai_generation_preparation p on p.task_id=h.task_id and p.generation=h.generation
        join enterprise_ai_generation g on g.task_id=p.task_id and g.generation=p.generation
        join enterprise_ai_task t on t.id=p.task_id
        join enterprise_ai_native_credential c on c.id=h.credential_id
        join enterprise_ai_native_delivery d on d.id=c.delivery_id
        join enterprise_ai_binding_lease l on l.id=p.lease_id
        join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
        join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
        left join enterprise_ai_native_turn_activation a on a.task_id=p.task_id and a.generation=p.generation
        cross join moment
        where h.id=hold and h.state in ('CONFIRMED','SEND_CLAIMED') and h.expires_at>moment.now
        and ((h.credential_id=p.credential_id and not exists(select 1 from enterprise_ai_native_credential_adoption x where x.replaces_credential_id=c.id))
            or (exists(select 1 from enterprise_ai_native_credential_replacement r where r.credential_id=c.id and r.binding_id=p.binding_id and r.lease_id=p.lease_id)
                and exists(select 1 from enterprise_ai_native_authenticated_request f where f.hold_id=h.id)
                and enterprise_ai_native_candidate_source_is_current(c.id)))
        and h.binding_id=p.binding_id and h.lease_id=p.lease_id and h.native_thread_id=g.thread_id
        and not exists(select 1 from enterprise_ai_generation old where old.task_id=g.task_id and old.generation<>g.generation
            and old.thread_id=h.native_thread_id and old.native_turn_id=h.native_turn_id)
        and not exists(select 1 from enterprise_ai_goal_turn_activation old where old.task_id=g.task_id and old.generation<>g.generation
            and old.native_thread_id=h.native_thread_id and old.native_turn_id=h.native_turn_id)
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
            or ((active or p.execution_mode='GOAL') and a.hold_id is not null and g.state='RUNNING' and g.native_turn_id=a.native_turn_id
                and (h.native_turn_id=a.native_turn_id or (p.execution_mode='GOAL' and (not active or exists(
                    select 1 from enterprise_ai_goal_turn_activation ga where ga.task_id=p.task_id and ga.generation=p.generation
                        and ga.native_thread_id=h.native_thread_id and ga.native_turn_id=h.native_turn_id))))
                and g.thread_id=a.native_thread_id
                and t.state='RUNNING' and t.version=a.task_version_after
                and (h.owner->>'taskVersion')=(case when h.id=a.hold_id then a.task_version_before else a.task_version_after end)::text
                and exists(select 1 from enterprise_ai_binding b where b.id=p.binding_id and b.state='ACTIVE')
                and exists(select 1 from enterprise_ai_control_state cs where cs.instance_id=1 and cs.policy_epoch=p.policy_epoch and cs.catalog_version=p.catalog_version)
                and exists(select 1 from sys_user u where u.user_id=p.runtime_actor_id and u.auth_version=p.runtime_auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null)
                and exists(select 1 from enterprise_ai_model m where m.id=g.model_id and m.active_revision=g.model_revision and m.active_price_revision=p.price_revision)))
    );
$function$
;

create or replace function enterprise_ai_native_authenticated_request_guard() returns trigger language plpgsql as $function$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_AUTHENTICATED_REQUEST_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not exists(select 1 from enterprise_ai_native_request_hold h
        join enterprise_ai_native_credential c on c.id=h.credential_id
        join enterprise_ai_native_credential_gateway o on o.credential_id=c.id
        join enterprise_ai_gateway_service_identity i on i.id=o.service_id and i.gateway_id=o.gateway_id
        where h.id=new.hold_id and h.state='HELD' and h.expires_at>clock_timestamp()
            and c.state='ACTIVE' and c.cleanup_state='NOT_REQUESTED' and c.native_expires_at>clock_timestamp()
            and c.contract_version='LITELLM_NATIVE_V1' and c.protocol='RESPONSES' and i.state='LIVE'
            and (new.service_id,new.gateway_id,new.credential_id,new.logical_request_id,new.native_thread_id,new.native_turn_id,new.request_digest,new.owner_hash)
                =(h.service_id,h.gateway_id,h.credential_id,h.logical_request_id,h.native_thread_id,h.native_turn_id,h.request_digest,h.owner_hash)
            and (h.service_id,h.gateway_id)=(o.service_id,o.gateway_id)
            and new.native_key_fingerprint=c.native_fingerprint and h.owner->>'nativeKeyFingerprint'=c.native_fingerprint
            and enterprise_ai_native_execution_key_is_current(c.id))
    then raise exception 'NATIVE_AUTHENTICATED_REQUEST_SOURCE_UNAVAILABLE'; end if;
    if exists(select 1 from enterprise_ai_native_credential_replacement where credential_id=new.credential_id)
        and not exists(select 1 from enterprise_ai_native_credential_replacement r
            join enterprise_ai_generation_preparation p on p.binding_id=r.binding_id and p.lease_id=r.lease_id
            join enterprise_ai_native_credential c on c.id=r.credential_id
            join enterprise_ai_native_delivery d on d.id=c.delivery_id and d.credential_id=c.id
            join enterprise_ai_native_request_hold h on h.id=new.hold_id
            join enterprise_ai_task t on t.id=p.task_id
            join enterprise_ai_binding_lease l on l.id=p.lease_id
            join enterprise_ai_generation g on (g.task_id,g.generation)=(p.task_id,p.generation)
            join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
            where r.credential_id=new.credential_id and d.state='CLAIMED' and d.claimed_at is not null
                and enterprise_ai_native_candidate_source_is_current(c.id)
                and exists(select 1 from enterprise_ai_replacement_key_receipt a where a.credential_id=c.id and a.action='CLAIM' and a.state='ACCEPTED')
                and (h.task_id,h.generation,h.binding_id,h.lease_id,h.native_thread_id)=(p.task_id,p.generation,p.binding_id,p.lease_id,g.thread_id)
                and h.owner->>'enterpriseId'=p.runtime_enterprise_id::text and h.owner->>'credentialId'=c.id::text
                and h.owner->>'logicalRequestId'=h.logical_request_id::text and h.owner->>'taskId'=p.task_id::text
                and h.owner->>'generation'=p.generation::text and h.owner->>'taskVersion'=t.version::text
                and h.owner->>'authVersion'=p.runtime_auth_version::text and h.owner->>'policyEpoch'=p.policy_epoch::text
                and h.owner->>'bindingId'=p.binding_id::text and h.owner->>'leaseId'=p.lease_id::text
                and h.owner->>'leaseSequence'=l.sequence::text and h.owner->>'sessionRef'=p.runtime_session_ref::text
                and h.owner->>'executionInstanceId'=p.runtime_execution_instance_id::text and h.owner->>'nativeThreadId'=g.thread_id
                and h.owner->>'proofKeyFingerprint'=p.runtime_key_fingerprint and h.owner->>'publicKey'=e.public_key
                and h.owner->'processGeneration'='null'::jsonb
                and (h.owner->>'expiresAt')::timestamptz<=least(c.native_expires_at,l.expires_at,e.expires_at,p.runtime_expires_at,
                    (select expires_at from enterprise_ai_desktop_session where ref=p.runtime_session_ref)))
    then raise exception 'NATIVE_CANDIDATE_AUTHENTICATION_SOURCE_UNAVAILABLE'; end if;
    new.observed_at=clock_timestamp();return new;
end $function$;

-- A candidate already claimed before the original Key expired may authenticate under its own lifetime.
-- Keep the V022 source function strict: expiry still denies new ISSUE/CLAIM, and explicit revocation denies first adoption.
create function enterprise_ai_native_claimed_candidate_is_current(candidate_id uuid) returns boolean language sql as $function$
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

create or replace function enterprise_ai_native_candidate_source_is_current(candidate uuid) returns boolean language sql as $function$
    select enterprise_ai_native_replacement_source_is_current(candidate)
        or enterprise_ai_native_claimed_candidate_is_current(candidate)
        or enterprise_ai_native_adopted_key_is_current(candidate);
$function$;

create or replace function enterprise_ai_native_credential_adoption_guard() returns trigger language plpgsql as $function$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_CREDENTIAL_ADOPTION_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not enterprise_ai_native_claimed_candidate_is_current(new.credential_id)
        or not enterprise_ai_native_turn_hold_source_is_current(new.hold_id,true)
        or not exists(select 1 from enterprise_ai_native_credential_replacement r
            join enterprise_ai_native_authenticated_request f on f.hold_id=new.hold_id
            join enterprise_ai_native_request_hold h on h.id=f.hold_id
            join enterprise_ai_native_credential c on c.id=r.credential_id
            join enterprise_ai_native_delivery d on d.id=c.delivery_id and d.credential_id=c.id
            where (r.credential_id,r.replaces_credential_id,r.binding_id,r.lease_id,r.lease_sequence)
                =(new.credential_id,new.replaces_credential_id,new.binding_id,new.lease_id,new.lease_sequence)
            and (h.task_id,h.generation,h.credential_id,h.binding_id,h.lease_id,h.owner->>'leaseSequence')
                =(new.task_id,new.generation,new.credential_id,new.binding_id,new.lease_id,new.lease_sequence::text)
            and h.state='CONFIRMED' and h.expires_at>clock_timestamp() and h.confirmation_hash=new.confirmation_hash
            and f.credential_id=c.id and f.native_key_fingerprint=new.native_key_fingerprint and c.native_fingerprint=new.native_key_fingerprint
            and d.state='CLAIMED' and d.claimed_at is not null
            and exists(select 1 from enterprise_ai_replacement_key_receipt x where x.credential_id=c.id and x.action='CLAIM' and x.state='ACCEPTED'))
    then raise exception 'NATIVE_CREDENTIAL_ADOPTION_SOURCE_UNAVAILABLE'; end if;
    new.adopted_at=clock_timestamp();return new;
end $function$;

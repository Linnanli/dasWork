-- First replacement preparation only. This relation grants no Key issuance, adoption or dispatch authority.
create table enterprise_ai_native_credential_replacement (
    credential_id uuid primary key references enterprise_ai_native_credential(id),
    replaces_credential_id uuid not null unique references enterprise_ai_native_credential(id),
    binding_id uuid not null references enterprise_ai_binding(id),
    lease_id uuid not null references enterprise_ai_binding_lease(id),
    lease_sequence bigint not null check(lease_sequence>0),
    created_at timestamptz not null default clock_timestamp(),
    check(credential_id<>replaces_credential_id)
);

create function enterprise_ai_native_credential_replacement_guard() returns trigger language plpgsql as $function$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_CREDENTIAL_REPLACEMENT_RETAINED'; end if;
    if new.created_at>clock_timestamp() or new.created_at<clock_timestamp()-interval '10 seconds'
        or not exists(
            select 1 from enterprise_ai_native_credential original_key
            join enterprise_ai_native_credential candidate on candidate.id=new.credential_id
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
            cross join enterprise_ai_control_state control
            where original_key.id=new.replaces_credential_id and control.instance_id=1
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
create trigger enterprise_ai_native_credential_replacement_control before insert on enterprise_ai_native_credential_replacement
    for each row execute function enterprise_ai_control_lock();
create trigger enterprise_ai_native_credential_replacement_guard before insert or update or delete on enterprise_ai_native_credential_replacement
    for each row execute function enterprise_ai_native_credential_replacement_guard();

-- The future signed issue/claim/adoption workflow must replace this explicit barrier before sending any candidate.
create function enterprise_ai_native_credential_replacement_unsent_guard() returns trigger language plpgsql as $function$
begin
    if new.send_started_at is not null and exists(select 1 from enterprise_ai_native_credential_replacement r where r.credential_id=new.id)
        then raise exception 'NATIVE_CREDENTIAL_REPLACEMENT_NOT_CONNECTED'; end if;
    return new;
end $function$;
create trigger enterprise_ai_native_credential_replacement_unsent_guard before update on enterprise_ai_native_credential
    for each row execute function enterprise_ai_native_credential_replacement_unsent_guard();

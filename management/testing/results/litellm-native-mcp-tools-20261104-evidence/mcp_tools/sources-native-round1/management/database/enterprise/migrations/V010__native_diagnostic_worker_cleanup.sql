-- Preserve the original Web-admin cleanup path, and add a fenced worker path for
-- already closed call authority. No live admin session is needed to revoke its Key.
alter table enterprise_ai_native_model_check_key_cleanup_claim
    add column sender_event_id uuid references enterprise_ai_integration_outbox(id),
    add column sender_worker_id uuid,
    add column sender_fence bigint,
    add column sender_operation_version bigint,
    add constraint native_check_cleanup_sender_complete check (
        (sender_event_id is null and sender_worker_id is null and sender_fence is null and sender_operation_version is null)
        or (sender_event_id is not null and sender_worker_id is not null
            and sender_fence is not null and sender_fence > 0
            and sender_operation_version is not null and sender_operation_version > 0));

create or replace function enterprise_ai_native_model_check_key_cleanup_claim_guard()
returns trigger language plpgsql as $function$
declare o enterprise_ai_operation%rowtype; i enterprise_ai_native_model_check_intent%rowtype;
    fingerprint char(64); native_expiry timestamptz; latest enterprise_ai_native_model_check_key_observation%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'native diagnostic Key cleanup claim is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native diagnostic Key cleanup claim requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    select * into i from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    select a.fingerprint,a.native_expires_at into fingerprint,native_expiry from enterprise_ai_native_model_check_key_ack a
        where a.operation_id=new.operation_id;
    select * into latest from enterprise_ai_native_model_check_key_observation
        where operation_id=new.operation_id order by recorded_at desc,id desc limit 1;
    if o.id is null or i.operation_id is null or o.kind<>'MODEL_CHECK'
        or o.execution_backend<>'LITELLM_DB_API'
        or o.target_type<>'MODEL' or o.target_id<>i.model_id
        or fingerprint is null or fingerprint<>new.expected_fingerprint
        or latest.id is null or latest.visibility<>'PRESENT'
        or latest.fingerprint<>new.expected_fingerprint
        or not (o.cancel_requested or o.phase='CLEANUP'
            or o.state in ('SUCCEEDED','FAILED','CANCELLED','UNKNOWN','RECOVERY_REQUIRED')
            or i.expires_at<=clock_timestamp()) then
        raise exception 'native diagnostic Key cleanup requires original fingerprint and closed call authority';
    end if;
    if new.sender_event_id is null then
        if not exists(select 1 from enterprise_ai_origin_session s
            where s.ref=new.actor_session_ref and s.actor_id=new.actor_id
                and s.auth_version=new.actor_auth_version and s.revoked_at is null
                and s.expires_at>clock_timestamp()) then
            raise exception 'native diagnostic Key cleanup requires current admin origin';
        end if;
    else
        if new.actor_id<>o.actor_id or new.actor_auth_version<>o.actor_auth_version
            or new.actor_session_ref<>o.origin_session_ref
            or o.state<>'RUNNING' or o.version<>new.sender_operation_version
            or latest.native_expires_at is distinct from native_expiry
            or latest.recorded_at<clock_timestamp()-interval '10 seconds'
            or latest.recorded_at>clock_timestamp()
            or not exists(select 1 from enterprise_command c where c.command_id=o.origin_command_id
                and c.actor_id=o.actor_id and c.command_type='AI_NATIVE_MODEL_CHECK'
                and c.result->>'operationId'=o.id::text)
            or not exists(select 1 from enterprise_ai_integration_outbox e
                where e.id=new.sender_event_id and e.operation_id=o.id
                    and e.worker_id=new.sender_worker_id and e.fence=new.sender_fence
                    and e.claimed_operation_version=o.version and e.state='CLAIMED'
                    and e.lease_until>clock_timestamp()
                    and e.event_type in ('EXECUTE','RECONCILE','CANCEL','CLEANUP')) then
            raise exception 'native diagnostic Key cleanup requires current original worker lease';
        end if;
    end if;
    new.claimed_at:=clock_timestamp();
    return new;
end $function$;

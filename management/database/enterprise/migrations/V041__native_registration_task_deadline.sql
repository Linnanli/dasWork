-- PF04: metadata authority must fit the original task clock retained by Main.
-- Read only this task's frozen time limit and original generation clocks. Do not
-- load D01, the model catalog, call ledger or activate/adopt/reserve anything.
-- Existing registrations and their signed transcripts remain immutable.
create or replace function enterprise_ai_native_registration_source(fingerprint text,logical uuid,service text,gateway text,requested_route text)
returns table(owner jsonb,source_expires_at timestamptz) language sql as $function$
    select jsonb_build_object(
        'enterpriseId',p.runtime_enterprise_id::text,'credentialId',c.id::text,'logicalRequestId',logical::text,
        'taskId',c.task_id::text,'generation',c.generation::text,'taskVersion',t.version::text,
        'authVersion',p.runtime_auth_version::text,'policyEpoch',p.policy_epoch::text,
        'bindingId',c.binding_id::text,'leaseId',c.lease_id::text,'leaseSequence',l.sequence::text,
        'sessionRef',p.runtime_session_ref::text,'executionInstanceId',p.runtime_execution_instance_id::text,
        'processGeneration',null,'nativeThreadId',g.thread_id,'nativeKeyFingerprint',c.native_fingerprint,
        'proofKeyFingerprint',p.runtime_key_fingerprint,'publicKey',e.public_key),
        task_deadline.expires_at
    from enterprise_ai_native_credential c
    join enterprise_ai_native_credential_gateway w on w.credential_id=c.id
    join enterprise_ai_gateway_service_identity i on i.id=w.service_id and i.gateway_id=w.gateway_id
    join enterprise_ai_generation_preparation p on p.binding_id=c.binding_id and p.lease_id=c.lease_id
        and p.task_id=c.task_id and p.generation=c.generation
    join enterprise_ai_generation g on g.task_id=c.task_id and g.generation=c.generation
    join enterprise_ai_task t on t.id=c.task_id
    join enterprise_ai_binding b on b.id=c.binding_id and b.task_id=c.task_id and b.generation=c.generation
    join enterprise_ai_binding_lease l on l.id=c.lease_id and l.binding_id=c.binding_id
    join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
    join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
    join enterprise_ai_native_delivery d on d.id=c.delivery_id and d.credential_id=c.id
    join enterprise_ai_task_execution_limit caps on caps.task_id=c.task_id
    join enterprise_ai_task_execution_pointer pointer on pointer.task_id=c.task_id
        and pointer.generation=c.generation and pointer.native_thread_id=g.thread_id
    join enterprise_ai_task_generation_clock timer on timer.task_id=c.task_id
        and timer.generation=c.generation and timer.native_thread_id=g.thread_id and timer.state='OPEN'
    cross join lateral (
        select count(*) clocks,max(h.generation) last_generation,
            coalesce(bool_or(h.generation<>c.generation and h.state<>'CLOSED'),false) prior_unresolved,
            coalesce(sum(extract(epoch from (h.closed_at-h.opened_at))*1000000)
                filter(where h.generation<>c.generation),0) prior_micros
        from enterprise_ai_task_generation_clock h where h.task_id=c.task_id
    ) history
    cross join lateral (
        select least(c.native_expires_at,l.expires_at,e.expires_at,s.expires_at,p.runtime_expires_at) ceiling
    ) authority
    cross join lateral (
        select case when caps.max_active_millis::numeric*1000-history.prior_micros
                >=extract(epoch from (authority.ceiling-timer.opened_at))*1000000
            then authority.ceiling
            else timer.opened_at+((greatest(caps.max_active_millis::numeric*1000-history.prior_micros,0))::text||' microseconds')::interval
        end expires_at
    ) task_deadline
    where history.clocks=(select count(*) from enterprise_ai_generation previous where previous.task_id=c.task_id)
        and history.last_generation=c.generation and not history.prior_unresolved
        and caps.max_active_millis::numeric*1000>history.prior_micros
        and task_deadline.expires_at>clock_timestamp()
        and c.native_fingerprint=fingerprint and c.route=requested_route
        and c.contract_version='LITELLM_NATIVE_V1' and c.protocol='RESPONSES'
        and c.state='ACTIVE' and c.cleanup_state='NOT_REQUESTED' and c.native_expires_at>clock_timestamp()
        and w.service_id=service and w.gateway_id=gateway and i.state='LIVE'
        and b.purpose='BUSINESS' and l.state='LIVE'
        and c.session_ref=p.runtime_session_ref and c.execution_instance_id=p.runtime_execution_instance_id
        and d.session_ref=p.runtime_session_ref and d.execution_instance_id=p.runtime_execution_instance_id
        and d.state='CLAIMED' and d.claimed_at is not null
        and l.session_ref=p.runtime_session_ref and l.execution_instance_id=p.runtime_execution_instance_id
        and e.session_ref=p.runtime_session_ref and e.key_fingerprint=p.runtime_key_fingerprint
        and s.actor_id=p.runtime_actor_id and s.auth_version=p.runtime_auth_version
        and (c.id=p.credential_id or exists(select 1 from enterprise_ai_native_credential_replacement r
            where r.credential_id=c.id and r.binding_id=p.binding_id and r.lease_id=p.lease_id))
$function$;

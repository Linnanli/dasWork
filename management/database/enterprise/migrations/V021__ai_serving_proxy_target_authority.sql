-- Advancing the Java registry requires the latest actual proxy's complete fixed target set.
-- The proxy fact can be unqualified against the old registry before a switch; its actual
-- targets, identity, package, fence, epoch and validity must nevertheless match exactly.
create function enterprise_ai_serving_proxy_target_guard() returns trigger language plpgsql as $$
begin
    if old.state='QUARANTINED' and new.state='SERVING' then
        perform instance_id from enterprise_ai_control_state where instance_id=1 for share;
        perform id from enterprise_ai_deployment_environment where id=new.environment_id for update;
        perform environment_id from enterprise_ai_serving_set where environment_id=new.environment_id for update;
        if not exists (
            select 1 from enterprise_ai_serving_set s
            join enterprise_ai_deployment_environment e on e.id=s.environment_id
            join enterprise_ai_deployment_claim c on c.id=e.current_claim_id and c.environment_id=e.id and c.fence=e.fence
            join enterprise_ai_deployment_release r on r.id=new.release_id and r.environment_id=e.id
                and r.operation_id=c.operation_id and r.step_id=c.step_id and r.state='REGISTERED'
            join enterprise_ai_deployment_desired d on d.environment_id=e.id and d.release_id=r.id
            join enterprise_ai_deployment_target_plan p on p.release_id=r.id
            join enterprise_ai_operation a on a.id=c.operation_id and not a.cancel_requested
                and a.state not in ('SUCCEEDED','FAILED','CANCELLED')
            join enterprise_ai_deployment_observation o on o.event_id=s.latest_observation_id
            where s.environment_id=new.environment_id and c.state='LIVE' and c.lease_until>clock_timestamp()
                and o.applied and o.source_kind='PROXY' and o.environment_id=e.id and o.release_id=r.id
                and o.incarnation=s.proxy_incarnation and o.key_id=s.proxy_key_id and o.key_fingerprint=s.proxy_key_fingerprint
                and o.step_id=c.step_id and o.worker_id=c.worker_id and o.fence=c.fence and o.serving_set_epoch=s.epoch
                and o.observed_at<=clock_timestamp()+interval '2 seconds' and o.expires_at>clock_timestamp()
                and o.payload->>'state'='READY' and o.payload->>'manifestDigest'=r.manifest_digest
                and o.payload->>'proxyIncarnation'=s.proxy_incarnation::text
                and jsonb_array_length(p.targets)=e.serving_members
                and o.payload->'receivers'=(select jsonb_agg(jsonb_build_object('nodeId',t->>'nodeId','incarnation',t->>'incarnation')
                    order by (t->>'nodeId') collate "C",(t->>'incarnation') collate "C") from jsonb_array_elements(p.targets) t)
        ) then
            raise exception 'latest actual proxy requires every exact fixed target with current identity, fence, epoch and package';
        end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_serving_proxy_target_guard before update on enterprise_ai_serving_member
    for each row execute function enterprise_ai_serving_proxy_target_guard();

-- A single SQL writer cannot admit only part of the fixed plan or leave old receivers
-- alongside the replacement. Isolation/draining in a later transaction remains allowed.
create function enterprise_ai_serving_complete_target_guard() returns trigger language plpgsql as $$
begin
    if old.state='QUARANTINED' and new.state='SERVING' and not exists (
        select 1 from enterprise_ai_deployment_target_plan p where p.release_id=new.release_id
            and (select jsonb_agg(jsonb_build_object('nodeId',t->>'nodeId','incarnation',t->>'incarnation')
                order by (t->>'nodeId') collate "C",(t->>'incarnation') collate "C") from jsonb_array_elements(p.targets) t)
            =(select jsonb_agg(jsonb_build_object('nodeId',m.node_id,'incarnation',m.incarnation::text)
                order by m.node_id collate "C",m.incarnation::text collate "C") from enterprise_ai_serving_member m
                where m.environment_id=new.environment_id and m.state='SERVING')
    ) then
        raise exception 'receiving registry admission requires the complete fixed target set';
    end if;
    return null;
end $$;
create constraint trigger enterprise_ai_serving_complete_target_guard after update on enterprise_ai_serving_member
    deferrable initially deferred for each row execute function enterprise_ai_serving_complete_target_guard();

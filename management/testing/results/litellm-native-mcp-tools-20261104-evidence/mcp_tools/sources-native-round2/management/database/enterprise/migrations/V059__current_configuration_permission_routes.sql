-- Current D01 routes bind the saved configuration command and exact stable native route.
-- Historical three-field routes and immutable batches remain unchanged. No price revision is fabricated.
create function enterprise_ai_native_permission_route(item jsonb) returns text language plpgsql immutable as $function$
declare field text;
begin
    if jsonb_typeof(item) is distinct from 'object' then raise exception 'NATIVE_PERMISSION_ROUTE_INVALID'; end if;
    foreach field in array array['modelId','modelRevision'] loop
        if jsonb_typeof(item->field) is distinct from 'string' or (item->>field) !~ '^[1-9][0-9]{0,18}$' then
            raise exception 'NATIVE_PERMISSION_ROUTE_INVALID';
        end if;
        if (item->>field)::numeric>9223372036854775807 then raise exception 'NATIVE_PERMISSION_ROUTE_INVALID'; end if;
    end loop;
    if item ? 'priceRevision' then
        if item-array['modelId','modelRevision','priceRevision']<>'{}'::jsonb
            or jsonb_typeof(item->'priceRevision') is distinct from 'string'
            or (item->>'priceRevision') !~ '^[1-9][0-9]{0,18}$' then raise exception 'NATIVE_PERMISSION_ROUTE_INVALID'; end if;
        if (item->>'priceRevision')::numeric>9223372036854775807 then raise exception 'NATIVE_PERMISSION_ROUTE_INVALID'; end if;
        return 'dw-model-'||(item->>'modelId')||'-r'||(item->>'modelRevision')||'-p'||(item->>'priceRevision');
    end if;
    if item-array['modelId','modelRevision','configurationCommandId','route']<>'{}'::jsonb
        or jsonb_typeof(item->'configurationCommandId') is distinct from 'string'
        or (item->>'configurationCommandId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or jsonb_typeof(item->'route') is distinct from 'string'
        or (item->>'route') !~ ('^dw-model-'||(item->>'modelId')||'(-r[1-9][0-9]*-p[1-9][0-9]*)?$') then
        raise exception 'NATIVE_PERMISSION_ROUTE_INVALID';
    end if;
    return item->>'route';
end $function$;

create or replace function enterprise_ai_native_permission_eligibility_guard() returns trigger language plpgsql as $function$
declare item jsonb; route text;
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_PERMISSION_CALCULATION_RETAINED'; end if;
    if new.eligible_routes is null or jsonb_typeof(new.eligible_routes)<>'array'
    then raise exception 'NATIVE_PERMISSION_ELIGIBILITY_REQUIRED'; end if;
    for item in select value from jsonb_array_elements(new.eligible_routes) loop
        route:=enterprise_ai_native_permission_route(item);
        if item ? 'priceRevision' then
            if not exists(select 1 from enterprise_ai_model m where m.id=(item->>'modelId')::bigint and m.enabled
                and m.active_revision=(item->>'modelRevision')::bigint and m.active_price_revision=(item->>'priceRevision')::bigint)
            then raise exception 'NATIVE_PERMISSION_ELIGIBILITY_ROUTE_CHANGED'; end if;
        elsif not exists(select 1 from enterprise_ai_model m join enterprise_ai_native_model_configuration c
            on c.model_id=m.id and c.command_id=m.native_configuration_command_id
            where m.id=(item->>'modelId')::bigint and m.enabled and m.active_revision=(item->>'modelRevision')::bigint
                and m.current_native_mapping_revision=c.mapping_revision and m.active_revision=c.mapping_revision
                and c.command_id=item->>'configurationCommandId' and c.state='SAVED'
                and m.native_model_route=route and c.specification#>>'{identity,route}'=route
                and c.specification#>>'{identity,deploymentId}'=m.native_model_id::text) then
            raise exception 'NATIVE_PERMISSION_ELIGIBILITY_ROUTE_CHANGED';
        end if;
    end loop;
    if (select count(*)<>count(distinct value->>'modelId') from jsonb_array_elements(new.eligible_routes))
    then raise exception 'NATIVE_PERMISSION_ELIGIBILITY_ROUTE_DUPLICATE'; end if;
    return new;
end $function$;

create or replace function enterprise_ai_native_permission_scope_guard() returns trigger language plpgsql as $function$
declare item jsonb;
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_PERMISSION_CALCULATION_RETAINED'; end if;
    if not exists(select 1 from enterprise_ai_native_permission_batch where id=new.batch_id and xmin=pg_current_xact_id()::xid)
        or exists(select 1 from enterprise_ai_native_permission_head where batch_id=new.batch_id)
    then raise exception 'NATIVE_PERMISSION_BATCH_SEALED'; end if;
    for item in select value from jsonb_array_elements(new.models) loop
        perform enterprise_ai_native_permission_route(item);
    end loop;
    if (select count(*)<>count(distinct value->>'modelId') from jsonb_array_elements(new.models))
    then raise exception 'NATIVE_PERMISSION_ROUTE_DUPLICATE'; end if;
    return new;
end $function$;

-- Only the route projection changes below; sender ownership, observation and original-result guards remain.
create or replace function enterprise_ai_native_permission_team_guard() returns trigger language plpgsql as $function$
declare expected jsonb; matched boolean;
begin
    if tg_op='DELETE' then raise exception 'NATIVE_PERMISSION_TEAM_WRITE_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if tg_op='INSERT' then
        select coalesce(jsonb_agg(to_jsonb(enterprise_ai_native_permission_route(item.value))
            order by enterprise_ai_native_permission_route(item.value)),'[]'::jsonb)
            into expected from enterprise_ai_native_permission_scope s cross join lateral jsonb_array_elements(s.models) item(value)
            where s.batch_id=new.batch_id and s.subject_type='DEPARTMENT' and s.subject_id=new.subject_id;
        if not enterprise_ai_native_permission_batch_current(new.batch_id) or new.routes<>expected
            or not exists(select 1 from enterprise_ai_native_subject s join enterprise_ai_native_subject o
                on o.subject_type='ORGANIZATION' and o.subject_id=1 and o.native_id=s.organization_id and o.state='VERIFIED'
                where s.id=new.subject_ref and s.subject_type='DEPARTMENT' and s.subject_id=new.subject_id and s.state='VERIFIED'
                    and s.team_id=new.team_id and s.organization_id=new.organization_id)
            or new.send_state<>'NOT_STARTED' or new.read_state<>'UNOBSERVED' or new.worker_token is not null or new.version<>1
        then raise exception 'NATIVE_PERMISSION_TEAM_SOURCE_UNAVAILABLE'; end if;
        new.created_at=clock_timestamp();new.retry_at=new.created_at;return new;
    end if;
    if (new.id,new.batch_id,new.subject_type,new.subject_id,new.subject_ref,new.team_id,new.organization_id,new.channel_digest,new.routes,new.created_at)
        is distinct from (old.id,old.batch_id,old.subject_type,old.subject_id,old.subject_ref,old.team_id,old.organization_id,old.channel_digest,old.routes,old.created_at)
        or old.send_token is not null and (new.send_token,new.claimed_at) is distinct from (old.send_token,old.claimed_at)
        or old.write_ack_at is not null and new.write_ack_at is distinct from old.write_ack_at
        or old.send_state<>'NOT_STARTED' and new.send_state<>old.send_state
    then raise exception 'NATIVE_PERMISSION_TEAM_WRITE_RETAINED'; end if;
    if new.send_state<>old.send_state then
        if new.send_state='SUPERSEDED' then
            if enterprise_ai_native_permission_batch_current(old.batch_id) then raise exception 'NATIVE_PERMISSION_TEAM_STILL_CURRENT'; end if;
        elsif new.send_state in ('SEND_CLAIMED','OBSERVED_ONLY') then
            if old.worker_token is null or old.worker_until<=clock_timestamp()
                or not enterprise_ai_native_permission_batch_current(old.batch_id)
                or not exists(select 1 from enterprise_ai_native_subject s where s.id=old.subject_ref and s.state='VERIFIED'
                    and s.subject_type='DEPARTMENT' and s.subject_id=old.subject_id and s.team_id=old.team_id and s.organization_id=old.organization_id)
                or exists(select 1 from enterprise_ai_native_permission_team_write w where w.team_id=old.team_id and w.id<>old.id
                    and w.send_state='SEND_CLAIMED' and w.write_ack_at is null)
                or new.send_state='SEND_CLAIMED' and new.send_token is distinct from old.worker_token
            then raise exception 'NATIVE_PERMISSION_TEAM_SEND_NOT_ALLOWED'; end if;
            if new.send_state='SEND_CLAIMED' then new.claimed_at=clock_timestamp(); end if;
        else raise exception 'NATIVE_PERMISSION_TEAM_SEND_NOT_ALLOWED'; end if;
    end if;
    if new.write_ack_at is not null and old.write_ack_at is null then
        if old.send_state<>'SEND_CLAIMED' then raise exception 'NATIVE_PERMISSION_TEAM_ACK_NOT_ALLOWED'; end if;
        new.write_ack_at=clock_timestamp();
    end if;
    if (new.read_state,new.last_observation,new.checked_at) is distinct from (old.read_state,old.last_observation,old.checked_at) then
        if old.worker_token is null or old.worker_until<=clock_timestamp() or old.send_state in ('OBSERVED_ONLY','SUPERSEDED')
            or new.read_state='UNOBSERVED' then raise exception 'NATIVE_PERMISSION_TEAM_OBSERVATION_NOT_ALLOWED'; end if;
        if new.last_observation is not null then
            if jsonb_typeof(new.last_observation)<>'object'
                or not new.last_observation ?& array['teamId','organizationId','routes','blocked','observedAt']
                or new.last_observation-array['teamId','organizationId','routes','blocked','observedAt']<>'{}'::jsonb
                or new.last_observation->>'teamId' is distinct from old.team_id or new.last_observation->>'organizationId' is distinct from old.organization_id
                or jsonb_typeof(new.last_observation->'blocked')<>'boolean' or jsonb_typeof(new.last_observation->'routes')<>'array'
                or jsonb_typeof(new.last_observation->'observedAt')<>'string'
                or (new.last_observation->>'observedAt')::timestamptz not between clock_timestamp()-interval '30 seconds' and clock_timestamp()+interval '5 seconds'
            then raise exception 'NATIVE_PERMISSION_TEAM_OBSERVATION_INVALID'; end if;
            matched=(new.last_observation->>'blocked')::boolean=(old.routes='[]'::jsonb)
                and (old.routes='[]'::jsonb or new.last_observation->'routes'=old.routes);
            if (new.read_state='MATCHED')<>matched then raise exception 'NATIVE_PERMISSION_TEAM_OBSERVATION_INVALID'; end if;
        end if;
        new.checked_at=clock_timestamp();
    end if;
    new.version=old.version+1;return new;
end $function$;

create or replace function enterprise_ai_session_key_access_guard() returns trigger language plpgsql as $function$
declare key_row enterprise_ai_session_key%rowtype;
        origin enterprise_ai_desktop_session%rowtype;
        expected_routes jsonb;
begin
    if tg_op='DELETE' then raise exception 'Session Key authorization write evidence must be retained'; end if;
    perform id from enterprise_instance where id=1 for update;
    if tg_op='UPDATE' then
        if (new.id,new.session_ref,new.batch_id,new.target,new.channel_digest,new.created_at)
            is distinct from (old.id,old.session_ref,old.batch_id,old.target,old.channel_digest,old.created_at)
            or (old.send_token is not null and (new.send_token,new.sender_process_id) is distinct from (old.send_token,old.sender_process_id))
            or not (new.state=old.state or old.state='NOT_STARTED' and new.state in ('SEND_CLAIMED','OBSERVED','SUPERSEDED')
                or old.state='SEND_CLAIMED' and new.state in ('SUCCEEDED','REJECTED')) then
            raise exception 'Session Key authorization sender and target are immutable';
        end if;
    elsif new.state<>'NOT_STARTED' or new.send_token is not null or new.sender_process_id is not null
        or new.native_status is not null or new.read_state<>'UNOBSERVED' or new.checked_at is not null then
        raise exception 'Session Key authorization write must start unclaimed';
    end if;
    if tg_op='INSERT' or (old.state='NOT_STARTED' and new.state in ('SEND_CLAIMED','OBSERVED')) then
        select * into strict key_row from enterprise_ai_session_key where session_ref=new.session_ref for update;
        select * into strict origin from enterprise_ai_desktop_session where ref=new.session_ref for update;
        if not enterprise_ai_native_permission_batch_current(new.batch_id)
            or not exists(select 1 from enterprise_ai_native_permission_head where instance_id=1 and batch_id=new.batch_id)
            or origin.purpose<>'NORMAL' or origin.revoked_at is not null or origin.expires_at<=clock_timestamp()
            or key_row.native_expires_at<=clock_timestamp() or key_row.native_fingerprint is null
            or not exists(select 1 from sys_user where user_id=origin.actor_id and del_flag='0' and status='0'
                and account_status='ACTIVE' and credential_kind is null and auth_version=origin.auth_version)
            or new.target->'original' is distinct from key_row.specification
            or new.target->'key'->>'fingerprint' is distinct from key_row.native_fingerprint::text
            or new.target->'key'->>'alias' is distinct from 'dw-session-'||new.session_ref::text
            or (new.target->'key'->>'expiresAt')::timestamptz is distinct from key_row.native_expires_at
            or new.target->'binding' is distinct from enterprise_ai_native_permission_current_binding(origin.actor_id) then
            raise exception 'Session Key authorization requires the current D01 source, binding and live original Key';
        end if;
        select coalesce(jsonb_agg(to_jsonb(enterprise_ai_native_permission_route(route))
            order by enterprise_ai_native_permission_route(route)),'[]'::jsonb)
            into expected_routes from enterprise_ai_native_permission_scope s cross join lateral jsonb_array_elements(s.models) route
            where s.batch_id=new.batch_id and s.subject_type='USER' and s.subject_id=origin.actor_id and not s.removed;
        if not exists(select 1 from enterprise_ai_native_permission_scope where batch_id=new.batch_id
                and subject_type='USER' and subject_id=origin.actor_id and not removed)
            or new.target->'routes' is distinct from expected_routes then
            raise exception 'Session Key authorization must use the exact current D01 model routes';
        end if;
    end if;
    return new;
end $function$;

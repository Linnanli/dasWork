-- Bounded authentication-cache observations, separate from management ACK/readback.
-- A newer unfinished/failed attempt invalidates an older success; no ready bit is backfilled.
create table enterprise_ai_native_permission_authentication (
    id uuid primary key,
    sequence bigint generated always as identity unique,
    team_write_id uuid not null references enterprise_ai_native_permission_team_write(id),
    state varchar(16) not null default 'PENDING' check(state in ('PENDING','MATCHED','UNKNOWN')),
    observation jsonb,
    source jsonb,
    created_at timestamptz not null default clock_timestamp(),
    completed_at timestamptz,
    usable_until timestamptz,
    check((state='PENDING')=(completed_at is null)),
    check((state='MATCHED')=(observation is not null and source is not null and usable_until is not null)),
    check(state='MATCHED' or observation is null and source is null and usable_until is null)
);
create index enterprise_ai_native_permission_authentication_latest
    on enterprise_ai_native_permission_authentication(team_write_id,sequence desc);

create function enterprise_ai_native_permission_authentication_guard() returns trigger language plpgsql as $function$
declare w enterprise_ai_native_permission_team_write; ingress enterprise_ai_native_direct_ingress; at timestamptz;
begin
    if tg_op='DELETE' then raise exception 'NATIVE_PERMISSION_AUTHENTICATION_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if tg_op='INSERT' then
        if new.state<>'PENDING' or new.observation is not null or new.source is not null
            or new.completed_at is not null or new.usable_until is not null
        then raise exception 'NATIVE_PERMISSION_AUTHENTICATION_START_REQUIRED'; end if;
        select * into strict w from enterprise_ai_native_permission_team_write where id=new.team_write_id;
        if not enterprise_ai_native_permission_batch_current(w.batch_id) or w.read_state<>'MATCHED' or w.reader_process_id is null
            or not (w.send_state='OBSERVED_ONLY' or w.send_state='SEND_CLAIMED' and w.write_ack_at is not null)
            or exists(select 1 from enterprise_ai_native_permission_team_write x where x.team_id=w.team_id
                and x.send_state='SEND_CLAIMED' and x.write_ack_at is null)
        then raise exception 'NATIVE_PERMISSION_AUTHENTICATION_SOURCE_UNAVAILABLE'; end if;
        new.created_at=clock_timestamp();return new;
    end if;
    if (new.id,new.sequence,new.team_write_id,new.created_at) is distinct from (old.id,old.sequence,old.team_write_id,old.created_at)
        or old.state<>'PENDING' or new.state not in ('MATCHED','UNKNOWN')
    then raise exception 'NATIVE_PERMISSION_AUTHENTICATION_RETAINED'; end if;
    new.completed_at=clock_timestamp();
    if new.state='UNKNOWN' then return new; end if;
    select * into strict w from enterprise_ai_native_permission_team_write where id=old.team_write_id;
    if not enterprise_ai_native_permission_batch_current(w.batch_id) or w.read_state<>'MATCHED'
        or not exists(select 1 from enterprise_ai_native_subject s where s.id=w.subject_ref and s.state='VERIFIED'
            and s.team_id=w.team_id and s.organization_id=w.organization_id)
        or exists(select 1 from enterprise_ai_native_permission_team_write x where x.team_id=w.team_id
            and x.send_state='SEND_CLAIMED' and x.write_ack_at is null)
        or jsonb_typeof(new.observation)<>'object'
        or not new.observation ?& array['processId','observation'] or new.observation-array['processId','observation']<>'{}'::jsonb
        or jsonb_typeof(new.observation->'observation')<>'object'
        or not (new.observation->'observation') ?& array['teamId','organizationId','routes','blocked','observedAt']
        or (new.observation->'observation')-array['teamId','organizationId','routes','blocked','observedAt']<>'{}'::jsonb
        or new.observation#>>'{observation,teamId}' is distinct from w.team_id
        or new.observation#>>'{observation,organizationId}' is distinct from w.organization_id
        or new.observation#>'{observation,blocked}' is distinct from to_jsonb(w.routes='[]'::jsonb)
        or w.routes<>'[]'::jsonb and new.observation#>'{observation,routes}' is distinct from w.routes
        or jsonb_typeof(new.source)<>'object'
        or not new.source ?& array['captureId','ingressSha256','routeSha256','worker','observedAt','usableUntil']
        or new.source-array['captureId','ingressSha256','routeSha256','worker','observedAt','usableUntil']<>'{}'::jsonb
        or new.source#>>'{worker,processId}' is distinct from new.observation->>'processId'
        or (new.observation->>'processId') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
    then raise exception 'NATIVE_PERMISSION_AUTHENTICATION_INVALID'; end if;
    at=(new.observation#>>'{observation,observedAt}')::timestamptz;
    select * into strict ingress from enterprise_ai_native_direct_ingress where capture_id=(new.source->>'captureId')::uuid;
    if at<old.created_at or at>clock_timestamp() or at<clock_timestamp()-interval '10 seconds'
        or (new.source->>'observedAt')::timestamptz is distinct from at
        or new.source->>'ingressSha256' is distinct from ingress.ingress_sha256::text
        or new.source->>'routeSha256' is distinct from ingress.route_sha256::text
        or (new.source->>'usableUntil')::timestamptz is distinct from ingress.usable_until
    then raise exception 'NATIVE_PERMISSION_AUTHENTICATION_INVALID'; end if;
    new.usable_until=least(at+interval '10 seconds',ingress.usable_until);
    if new.usable_until<=clock_timestamp() then raise exception 'NATIVE_PERMISSION_AUTHENTICATION_EXPIRED'; end if;
    return new;
end $function$;
create trigger enterprise_ai_native_permission_authentication_guard before insert or update or delete
    on enterprise_ai_native_permission_authentication for each row execute function enterprise_ai_native_permission_authentication_guard();
comment on table enterprise_ai_native_permission_authentication is
    'Current-batch bounded Team authentication cache/actual ingress observation. Historical MATCHED is not permanent fleet readiness, Key cleanup or model qualification.';

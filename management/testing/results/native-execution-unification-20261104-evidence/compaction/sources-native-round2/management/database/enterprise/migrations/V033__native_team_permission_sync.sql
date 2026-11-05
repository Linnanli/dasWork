-- Ordered original Team writes. Local readback is never a serving-fleet/cache acknowledgement.
create table enterprise_ai_native_permission_team_write (
    id uuid primary key,
    batch_id uuid not null,
    subject_type varchar(16) not null default 'DEPARTMENT' check(subject_type='DEPARTMENT'),
    subject_id bigint not null,
    subject_ref uuid not null references enterprise_ai_native_subject(id),
    team_id varchar(128) not null,
    organization_id varchar(128) not null,
    channel_digest char(64) not null check(channel_digest ~ '^[a-f0-9]{64}$'),
    routes jsonb not null check(jsonb_typeof(routes)='array'),
    send_state varchar(24) not null default 'NOT_STARTED' check(send_state in ('NOT_STARTED','SEND_CLAIMED','OBSERVED_ONLY','SUPERSEDED')),
    send_token uuid,
    claimed_at timestamptz,
    write_ack_at timestamptz,
    read_state varchar(16) not null default 'UNOBSERVED' check(read_state in ('UNOBSERVED','MATCHED','MISMATCH','UNKNOWN')),
    last_observation jsonb,
    checked_at timestamptz,
    worker_token uuid,
    worker_until timestamptz,
    retry_at timestamptz not null default clock_timestamp(),
    created_at timestamptz not null default clock_timestamp(),
    version bigint not null default 1 check(version>0),
    foreign key(batch_id,subject_type,subject_id) references enterprise_ai_native_permission_scope(batch_id,subject_type,subject_id),
    unique(batch_id,subject_ref),
    check((send_state='SEND_CLAIMED')=(send_token is not null)),
    check((send_token is null)=(claimed_at is null)),
    check(write_ack_at is null or send_state='SEND_CLAIMED'),
    check((worker_token is null)=(worker_until is null)),
    check((read_state in ('MATCHED','MISMATCH'))=(last_observation is not null)),
    check((read_state='UNOBSERVED')=(checked_at is null)),
    check(send_state<>'OBSERVED_ONLY' or read_state='MATCHED')
);
-- A timed-out sender remains the owner even after its observer lease expires or the desired batch changes.
create unique index enterprise_ai_native_permission_team_unresolved on enterprise_ai_native_permission_team_write(team_id)
    where send_state='SEND_CLAIMED' and write_ack_at is null;

create function enterprise_ai_native_permission_batch_current(batch uuid) returns boolean language sql stable as $function$
    select exists(select 1 from enterprise_ai_native_permission_head h join enterprise_ai_native_permission_batch b on b.id=h.batch_id
        join enterprise_ai_control_state c on c.instance_id=h.instance_id join enterprise_instance i on i.id=c.instance_id
        where b.id=batch and (b.control_version,b.policy_epoch,b.organization_version)=(c.version,c.policy_epoch,c.organization_version)
            and c.organization_version=i.organization_version);
$function$;

create function enterprise_ai_native_permission_team_guard() returns trigger language plpgsql as $function$
declare expected jsonb; matched boolean;
begin
    if tg_op='DELETE' then raise exception 'NATIVE_PERMISSION_TEAM_WRITE_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if tg_op='INSERT' then
        select coalesce(jsonb_agg(to_jsonb('dw-model-'||(item.value->>'modelId')||'-r'||(item.value->>'modelRevision')||'-p'||(item.value->>'priceRevision'))
            order by 'dw-model-'||(item.value->>'modelId')||'-r'||(item.value->>'modelRevision')||'-p'||(item.value->>'priceRevision')),'[]'::jsonb)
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
create trigger enterprise_ai_native_permission_team_guard before insert or update or delete
    on enterprise_ai_native_permission_team_write for each row execute function enterprise_ai_native_permission_team_guard();
comment on table enterprise_ai_native_permission_team_write is
    'Original single-send Team projection; ACK and local observation are separate. Unknown original sends block successors; no cache/fleet effectiveness is implied.';

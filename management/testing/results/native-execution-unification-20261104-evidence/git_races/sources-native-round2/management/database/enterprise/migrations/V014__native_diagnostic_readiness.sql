-- Short-lived signed Main observations; neither a functional result nor independent runtime proof.
create table enterprise_ai_native_diagnostic_readiness (
    id uuid primary key,
    execution_instance_id uuid not null references enterprise_ai_execution_instance(id),
    session_ref uuid not null references enterprise_ai_desktop_session(ref),
    actor_id bigint not null references sys_user(user_id),
    actor_auth_version bigint not null check(actor_auth_version>0),
    sequence bigint not null check(sequence>0),
    state varchar(16) not null check(state in ('READY','UNAVAILABLE')),
    observed_at timestamptz not null,
    expires_at timestamptz not null,
    payload_sha256 varchar(64) not null check(payload_sha256 ~ '^[0-9a-f]{64}$'),
    signature_hash varchar(64) not null check(signature_hash ~ '^[0-9a-f]{64}$'),
    observation jsonb not null check(jsonb_typeof(observation)='object'),
    recorded_at timestamptz not null default clock_timestamp(),
    unique(execution_instance_id,sequence),
    check(expires_at>observed_at and expires_at<=observed_at+interval '60 seconds')
);
create index native_diagnostic_readiness_actor on enterprise_ai_native_diagnostic_readiness(actor_id,actor_auth_version,recorded_at desc);

create function enterprise_ai_native_diagnostic_readiness_guard()
returns trigger language plpgsql as $function$
begin
    perform id from enterprise_instance where id=1 for update;
    if tg_op<>'INSERT' then raise exception 'native diagnostic readiness observations are immutable'; end if;
    if new.observed_at<clock_timestamp()-interval '10 seconds' or new.observed_at>clock_timestamp()+interval '5 seconds'
        or new.expires_at<=clock_timestamp()
        or exists(select 1 from enterprise_ai_native_diagnostic_readiness r
            where r.execution_instance_id=new.execution_instance_id and r.sequence>=new.sequence)
        or not exists(select 1 from enterprise_ai_execution_instance e
            join enterprise_ai_desktop_session s on s.ref=e.session_ref
            where e.id=new.execution_instance_id and e.session_ref=new.session_ref
                and s.actor_id=new.actor_id and s.auth_version=new.actor_auth_version and s.purpose='NORMAL'
                and s.revoked_at is null and e.expires_at>=new.expires_at and s.expires_at>=new.expires_at)
        or new.observation->>'schemaVersion' is distinct from '1'
        or new.observation->>'profile' is distinct from 'NATIVE_DIAGNOSTIC_READINESS_V1'
        or new.observation->>'id' is distinct from new.id::text
        or new.observation->>'suiteId' is distinct from 'main-client-appserver'
        or new.observation->>'suiteVersion' is distinct from '1'
        or new.observation->>'executionInstanceId' is distinct from new.execution_instance_id::text
        or new.observation->>'sessionRef' is distinct from new.session_ref::text
        or new.observation->>'sequence' is distinct from new.sequence::text
        or new.observation->>'state' is distinct from new.state
        or (new.observation->>'observedAt')::timestamptz is distinct from new.observed_at
        or (new.observation->>'expiresAt')::timestamptz is distinct from new.expires_at
    then raise exception 'native diagnostic readiness requires a fresh original Main observation'; end if;
    return new;
end $function$;
create trigger native_diagnostic_readiness_guard before insert or update or delete
    on enterprise_ai_native_diagnostic_readiness for each row
    execute function enterprise_ai_native_diagnostic_readiness_guard();

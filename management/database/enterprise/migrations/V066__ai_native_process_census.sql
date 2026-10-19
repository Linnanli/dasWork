-- Original signed host process samples. These rows are evidence metadata, not worker closure or retirement permission.
create table enterprise_ai_native_process_census (
    capture_id uuid primary key,
    source_capture_id uuid not null references enterprise_ai_native_fleet_observation(capture_id),
    enterprise_id uuid not null,
    environment varchar(128) not null,
    manifest_sha256 varchar(64) not null check(manifest_sha256 ~ '^[a-f0-9]{64}$'),
    trust_sha256 varchar(64) not null check(trust_sha256 ~ '^[a-f0-9]{64}$'),
    collector_id varchar(64) not null check(collector_id ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'),
    public_key_sha256 varchar(64) not null check(public_key_sha256 ~ '^[a-f0-9]{64}$'),
    host_id uuid not null,
    source_snapshot_sha256 varchar(64) not null check(source_snapshot_sha256 ~ '^[a-f0-9]{64}$'),
    census_sha256 varchar(64) not null check(census_sha256 ~ '^[a-f0-9]{64}$'),
    signature bytea not null check(octet_length(signature)=64),
    census_bytes bytea not null check(octet_length(census_bytes) between 1 and 16777216),
    scope varchar(32) not null check(scope='HOST_PROCESS_METADATA_ONLY'),
    observation_complete boolean not null,
    started_at timestamptz not null,
    finished_at timestamptz not null,
    recorded_at timestamptz not null default clock_timestamp(),
    usable_until timestamptz not null,
    check(started_at<=finished_at and finished_at<usable_until and usable_until<=finished_at+interval '300 seconds')
);
create function enterprise_ai_native_process_census_guard() returns trigger language plpgsql as $$
declare source_row enterprise_ai_native_fleet_observation%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'original signed process census is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'process census requires READ COMMITTED'; end if;
    perform id from enterprise_instance where id=1 for update;
    new.recorded_at:=clock_timestamp();
    select * into source_row from enterprise_ai_native_fleet_observation where capture_id=new.source_capture_id;
    if not found or new.enterprise_id is distinct from (select public_id from enterprise_ai_desktop_identity where instance_id=1)
        or new.enterprise_id is distinct from source_row.enterprise_id
        or new.environment is distinct from source_row.environment
        or new.manifest_sha256 is distinct from source_row.manifest_sha256
        or new.trust_sha256 is distinct from source_row.trust_sha256
        or new.collector_id is distinct from source_row.collector_id
        or new.public_key_sha256 is distinct from source_row.public_key_sha256
        or new.source_snapshot_sha256 is distinct from source_row.snapshot_sha256
        or source_row.scope<>'HOST_CONTAINER_METADATA_ONLY'
        or not source_row.observation_complete
        or cardinality(source_row.host_ids)<>1 or source_row.host_ids[1] is distinct from new.host_id
        or new.started_at<source_row.finished_at or new.finished_at>source_row.usable_until
        or new.finished_at>new.recorded_at or new.usable_until<=new.recorded_at
        or exists(select 1 from enterprise_ai_native_process_census c
            where c.collector_id=new.collector_id and c.manifest_sha256=new.manifest_sha256
            and c.host_id=new.host_id and c.finished_at>=new.started_at)
        then raise exception 'process census scope, source, time or ordering mismatch'; end if;
    return new;
end $$;
create trigger enterprise_ai_native_process_census_guard before insert or update or delete on enterprise_ai_native_process_census
    for each row execute function enterprise_ai_native_process_census_guard();
create index enterprise_ai_native_process_census_current
    on enterprise_ai_native_process_census(manifest_sha256,trust_sha256,collector_id,host_id,finished_at desc);

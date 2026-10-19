-- Signed operator-origin container metadata. Does not remove any retirement dependency or grant process/fee closure.
create table enterprise_ai_native_fleet_observation (
    capture_id uuid primary key, enterprise_id uuid not null, environment varchar(128) not null,
    manifest_revision bigint not null check(manifest_revision>0),
    manifest_sha256 varchar(64) not null check(manifest_sha256 ~ '^[a-f0-9]{64}$'),
    trust_sha256 varchar(64) not null check(trust_sha256 ~ '^[a-f0-9]{64}$'),
    collector_id varchar(64) not null check(collector_id ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'),
    public_key_sha256 varchar(64) not null check(public_key_sha256 ~ '^[a-f0-9]{64}$'),
    snapshot_sha256 varchar(64) not null check(snapshot_sha256 ~ '^[a-f0-9]{64}$'),
    signature bytea not null check(octet_length(signature)=64),
    snapshot_bytes bytea not null check(octet_length(snapshot_bytes) between 1 and 16777216),
    scope varchar(32) not null check(scope in ('CONTAINER_METADATA_ONLY','HOST_CONTAINER_METADATA_ONLY')),
    observation_complete boolean not null,
    started_at timestamptz not null, finished_at timestamptz not null,
    recorded_at timestamptz not null default clock_timestamp(), usable_until timestamptz not null,
    host_ids uuid[] not null check(cardinality(host_ids) between 1 and 64 and array_position(host_ids,null) is null),
    check(started_at<=finished_at and finished_at<usable_until and usable_until<=finished_at+interval '300 seconds')
);
create function enterprise_ai_native_fleet_observation_guard() returns trigger language plpgsql as $$
begin
    if tg_op<>'INSERT' then raise exception 'original signed fleet observation is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'fleet observation requires READ COMMITTED'; end if;
    perform id from enterprise_instance where id=1 for update;
    new.recorded_at:=clock_timestamp();
    if new.enterprise_id is distinct from (select public_id from enterprise_ai_desktop_identity where instance_id=1)
        or new.finished_at>new.recorded_at or new.usable_until<=new.recorded_at
        or cardinality(new.host_ids)<>(select count(distinct h) from unnest(new.host_ids) h)
        or exists(select 1 from enterprise_ai_native_fleet_observation o where o.collector_id=new.collector_id
            and o.manifest_sha256=new.manifest_sha256 and o.finished_at>=new.started_at)
        then raise exception 'fleet observation scope, time or source ordering mismatch'; end if;
    return new;
end $$;
create trigger enterprise_ai_native_fleet_observation_guard before insert or update or delete on enterprise_ai_native_fleet_observation
    for each row execute function enterprise_ai_native_fleet_observation_guard();
create index enterprise_ai_native_fleet_current on enterprise_ai_native_fleet_observation(manifest_sha256,trust_sha256,collector_id,finished_at desc);

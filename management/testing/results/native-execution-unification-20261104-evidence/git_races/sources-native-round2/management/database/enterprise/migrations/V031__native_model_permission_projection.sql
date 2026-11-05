-- Desired model access only. Calculation receipts are NOT native adoption/fleet acknowledgements.
create table enterprise_ai_native_permission_batch (
    id uuid primary key,
    control_version bigint not null check(control_version>0),
    policy_epoch bigint not null check(policy_epoch>0),
    organization_version bigint not null check(organization_version>0),
    digest char(64) not null check(digest ~ '^[a-f0-9]{64}$'),
    scope_count integer not null check(scope_count>0),
    calculated_at timestamptz not null default clock_timestamp()
);
create table enterprise_ai_native_permission_scope (
    batch_id uuid not null references enterprise_ai_native_permission_batch(id),
    subject_type varchar(16) not null check(subject_type in ('ENTERPRISE','DEPARTMENT','USER')),
    subject_id bigint not null check(subject_id>0),
    removed boolean not null,
    models jsonb not null check(jsonb_typeof(models)='array'),
    primary key(batch_id,subject_type,subject_id),
    check(subject_type<>'ENTERPRISE' or (subject_id=1 and not removed)),
    check(not removed or models='[]'::jsonb)
);
create table enterprise_ai_native_permission_head (
    instance_id smallint primary key references enterprise_instance(id) check(instance_id=1),
    batch_id uuid not null unique references enterprise_ai_native_permission_batch(id)
);
create table enterprise_ai_native_permission_calculation (
    event_id uuid primary key references enterprise_ai_control_outbox(id),
    batch_id uuid not null references enterprise_ai_native_permission_batch(id),
    calculated_at timestamptz not null default clock_timestamp()
);
create index enterprise_ai_native_permission_calculation_batch on enterprise_ai_native_permission_calculation(batch_id);

create function enterprise_ai_native_permission_batch_guard() returns trigger language plpgsql as $function$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_PERMISSION_CALCULATION_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not exists(select 1 from enterprise_ai_control_state c join enterprise_instance i on i.id=c.instance_id
        where c.instance_id=1 and (new.control_version,new.policy_epoch,new.organization_version)
            =(c.version,c.policy_epoch,c.organization_version) and c.organization_version=i.organization_version)
    then raise exception 'NATIVE_PERMISSION_SOURCE_STALE'; end if;
    new.calculated_at=clock_timestamp();return new;
end $function$;
create trigger enterprise_ai_native_permission_batch_guard before insert or update or delete
    on enterprise_ai_native_permission_batch for each row execute function enterprise_ai_native_permission_batch_guard();

create function enterprise_ai_native_permission_scope_guard() returns trigger language plpgsql as $function$
declare item jsonb;
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_PERMISSION_CALCULATION_RETAINED'; end if;
    if not exists(select 1 from enterprise_ai_native_permission_batch where id=new.batch_id and xmin=pg_current_xact_id()::xid)
        or exists(select 1 from enterprise_ai_native_permission_head where batch_id=new.batch_id)
    then raise exception 'NATIVE_PERMISSION_BATCH_SEALED'; end if;
    for item in select value from jsonb_array_elements(new.models) loop
        if jsonb_typeof(item)<>'object' or not item ?& array['modelId','modelRevision','priceRevision']
            or item-array['modelId','modelRevision','priceRevision']<>'{}'::jsonb
            or jsonb_typeof(item->'modelId')<>'string' or jsonb_typeof(item->'modelRevision')<>'string'
            or jsonb_typeof(item->'priceRevision')<>'string'
            or (item->>'modelId') !~ '^[1-9][0-9]{0,18}$'
            or (item->>'modelRevision') !~ '^[1-9][0-9]{0,18}$'
            or (item->>'priceRevision') !~ '^[1-9][0-9]{0,18}$'
            or (item->>'modelId')::numeric>9223372036854775807
            or (item->>'modelRevision')::numeric>9223372036854775807
            or (item->>'priceRevision')::numeric>9223372036854775807
        then raise exception 'NATIVE_PERMISSION_ROUTE_INVALID'; end if;
    end loop;
    if (select count(*)<>count(distinct value->>'modelId') from jsonb_array_elements(new.models))
    then raise exception 'NATIVE_PERMISSION_ROUTE_DUPLICATE'; end if;
    return new;
end $function$;
create trigger enterprise_ai_native_permission_scope_guard before insert or update or delete
    on enterprise_ai_native_permission_scope for each row execute function enterprise_ai_native_permission_scope_guard();

create function enterprise_ai_native_permission_head_guard() returns trigger language plpgsql as $function$
begin
    if tg_op='DELETE' then raise exception 'NATIVE_PERMISSION_HEAD_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not exists(select 1 from enterprise_ai_native_permission_batch b
        join enterprise_ai_control_state c on c.instance_id=new.instance_id join enterprise_instance i on i.id=c.instance_id
        where b.id=new.batch_id and b.xmin=pg_current_xact_id()::xid
            and (b.control_version,b.policy_epoch,b.organization_version)=(c.version,c.policy_epoch,c.organization_version)
            and c.organization_version=i.organization_version
            and b.scope_count=(select count(*) from enterprise_ai_native_permission_scope where batch_id=b.id)
            and exists(select 1 from enterprise_ai_native_permission_scope where batch_id=b.id and subject_type='ENTERPRISE' and subject_id=1))
    then raise exception 'NATIVE_PERMISSION_HEAD_SOURCE_UNAVAILABLE'; end if;
    return new;
end $function$;
create trigger enterprise_ai_native_permission_head_guard before insert or update or delete
    on enterprise_ai_native_permission_head for each row execute function enterprise_ai_native_permission_head_guard();

create function enterprise_ai_native_permission_calculation_guard() returns trigger language plpgsql as $function$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_PERMISSION_CALCULATION_RETAINED'; end if;
    if not exists(select 1 from enterprise_ai_native_permission_head h
        join enterprise_ai_native_permission_batch b on b.id=h.batch_id
        join enterprise_ai_control_state c on c.instance_id=h.instance_id join enterprise_instance i on i.id=c.instance_id
        join enterprise_ai_control_outbox e on e.id=new.event_id
        where b.id=new.batch_id and (b.control_version,b.policy_epoch,b.organization_version)=(c.version,c.policy_epoch,c.organization_version)
            and c.organization_version=i.organization_version and e.control_version<=b.control_version
            and e.policy_epoch<=b.policy_epoch and e.organization_version<=b.organization_version)
    then raise exception 'NATIVE_PERMISSION_CALCULATION_SOURCE_UNAVAILABLE'; end if;
    new.calculated_at=clock_timestamp();return new;
end $function$;
create trigger enterprise_ai_native_permission_calculation_guard before insert or update or delete
    on enterprise_ai_native_permission_calculation for each row execute function enterprise_ai_native_permission_calculation_guard();

comment on table enterprise_ai_native_permission_head is 'Latest calculated desired scope; never native effective authority or a permanent model qualification.';
comment on table enterprise_ai_native_permission_calculation is 'Local outbox calculation only; original outbox remains pending until native synchronization is proven.';

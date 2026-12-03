alter table enterprise_ai_control_state add column catalog_owner text not null default 'JAVA'
    check (catalog_owner in ('JAVA','FREEZING','LITELLM'));
alter table enterprise_ai_control_state add column catalog_migration jsonb;

-- Stable references for Java authorization. The deployment set is evidence of group continuity, not a router inventory.
create table enterprise_ai_model_group_ref (
    id bigint generated always as identity primary key,
    reference uuid not null default gen_random_uuid() unique,
    revision bigint not null default 1 check (revision > 0),
    name text not null check (name ~ '^[A-Za-z0-9][A-Za-z0-9._/:-]{0,127}$'
        and name not in ('all-team-models','all-proxy-models','no-default-models')),
    deployment_ids text[] not null check (cardinality(deployment_ids)>0),
    state text not null default 'ACTIVE' check (state in ('ACTIVE','DRAINING','RETIRED')),
    pending_deployment text,
    pending_name text,
    pending_sent_at timestamptz,
    check ((state='DRAINING')=(pending_deployment is not null)),
    check (state='DRAINING' or (pending_name is null and pending_sent_at is null))
);
create unique index enterprise_ai_current_group_name on enterprise_ai_model_group_ref(name) where state<>'RETIRED';

alter table enterprise_ai_model_default add column native_group_id bigint references enterprise_ai_model_group_ref(id);
alter table enterprise_ai_model_grant_item drop constraint enterprise_ai_model_grant_item_pkey;
alter table enterprise_ai_model_grant_item alter column model_id drop not null;
alter table enterprise_ai_model_grant_item add column native_group_id bigint references enterprise_ai_model_group_ref(id);
alter table enterprise_ai_model_grant_item add check (num_nonnulls(model_id,native_group_id)=1);
create unique index enterprise_ai_legacy_grant_item on enterprise_ai_model_grant_item(subject_type,subject_id,model_id)
    where model_id is not null;
create unique index enterprise_ai_native_grant_item on enterprise_ai_model_grant_item(subject_type,subject_id,native_group_id)
    where native_group_id is not null;

create or replace function enterprise_ai_validate_grant() returns trigger language plpgsql as $function$
declare g enterprise_ai_model_grant; owner text;
begin
    select * into g from enterprise_ai_model_grant where subject_type=new.subject_type and subject_id=new.subject_id;
    if not found then return new; end if;
    if (g.subject_type='DEPARTMENT' and not exists (select 1 from sys_dept where dept_id=g.subject_id and del_flag='0')) or
       (g.subject_type='USER' and not exists (select 1 from sys_user where user_id=g.subject_id and del_flag='0')) then
        raise exception 'AI grant subject does not exist';
    end if;
    select catalog_owner into owner from enterprise_ai_control_state where instance_id=1;
    if g.allow_mode='INHERIT' and exists (
        select 1 from enterprise_ai_model_grant_item where subject_type=g.subject_type and subject_id=g.subject_id
            and permission='ALLOW' and (native_group_id is not null)=coalesce(owner='LITELLM',false)
    ) then raise exception 'INHERIT cannot contain ALLOW'; end if;
    return new;
end $function$;

alter function enterprise_ai_native_permission_route(jsonb) rename to enterprise_ai_legacy_permission_route;

create function enterprise_ai_native_permission_route(item jsonb) returns text language plpgsql immutable as $function$
begin
    if not item ? 'nativeGroup' then return enterprise_ai_legacy_permission_route(item); end if;
    if item->'nativeGroup' is distinct from 'true'::jsonb or item ? 'priceRevision'
        or jsonb_typeof(item->'route') is distinct from 'string'
        or (item->>'route') !~ '^[A-Za-z0-9][A-Za-z0-9._/:-]{0,127}$'
        or (item->>'route') in ('all-team-models','all-proxy-models','no-default-models') then
        raise exception 'NATIVE_PERMISSION_ROUTE_INVALID';
    end if;
    -- Both authorities use the same numeric identity and immutable UUID envelope.
    perform enterprise_ai_legacy_permission_route((item-'nativeGroup') || jsonb_build_object('route','route'));
    return item->>'route';
end $function$;

create or replace function enterprise_ai_native_permission_eligibility_guard() returns trigger language plpgsql as $function$
declare item jsonb; route text; owner text;
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_PERMISSION_CALCULATION_RETAINED'; end if;
    if new.eligible_routes is null or jsonb_typeof(new.eligible_routes)<>'array'
    then raise exception 'NATIVE_PERMISSION_ELIGIBILITY_REQUIRED'; end if;
    select catalog_owner into strict owner from enterprise_ai_control_state where instance_id=1;
    for item in select value from jsonb_array_elements(new.eligible_routes) loop
        route:=enterprise_ai_native_permission_route(item);
        if owner='LITELLM' then
            if not item ? 'nativeGroup' or not exists(select 1 from enterprise_ai_model_group_ref r
                where r.id=(item->>'modelId')::bigint and r.state='ACTIVE' and r.name=route
                    and r.revision=(item->>'modelRevision')::bigint and r.reference=(item->>'configurationCommandId')::uuid)
            then raise exception 'NATIVE_PERMISSION_ELIGIBILITY_ROUTE_CHANGED'; end if;
        elsif item ? 'nativeGroup' then raise exception 'NATIVE_PERMISSION_ELIGIBILITY_ROUTE_CHANGED';
        elsif item ? 'priceRevision' then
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

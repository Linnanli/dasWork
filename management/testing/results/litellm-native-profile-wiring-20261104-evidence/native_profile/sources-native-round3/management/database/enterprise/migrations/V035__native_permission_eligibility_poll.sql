-- An immutable local eligibility baseline, not a native enforcement or qualification lease.
-- Historical batches remain NULL and require a fresh calculation; never infer old qualification.
alter table enterprise_ai_native_permission_batch add column eligible_routes jsonb;

create function enterprise_ai_native_permission_eligibility_guard() returns trigger language plpgsql as $function$
declare item jsonb;
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_PERMISSION_CALCULATION_RETAINED'; end if;
    if new.eligible_routes is null or jsonb_typeof(new.eligible_routes)<>'array'
    then raise exception 'NATIVE_PERMISSION_ELIGIBILITY_REQUIRED'; end if;
    for item in select value from jsonb_array_elements(new.eligible_routes) loop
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
        then raise exception 'NATIVE_PERMISSION_ELIGIBILITY_ROUTE_INVALID'; end if;
        if not exists(select 1 from enterprise_ai_model m where m.id=(item->>'modelId')::bigint and m.enabled
            and m.active_revision=(item->>'modelRevision')::bigint and m.active_price_revision=(item->>'priceRevision')::bigint)
        then raise exception 'NATIVE_PERMISSION_ELIGIBILITY_ROUTE_CHANGED'; end if;
    end loop;
    if (select count(*)<>count(distinct value->>'modelId') from jsonb_array_elements(new.eligible_routes))
    then raise exception 'NATIVE_PERMISSION_ELIGIBILITY_ROUTE_DUPLICATE'; end if;
    return new;
end $function$;
create trigger enterprise_ai_native_permission_eligibility_guard before insert or update or delete
    on enterprise_ai_native_permission_batch for each row execute function enterprise_ai_native_permission_eligibility_guard();

create function enterprise_ai_native_permission_scope_eligibility_guard() returns trigger language plpgsql as $function$
begin
    if not exists(select 1 from enterprise_ai_native_permission_batch b where b.id=new.batch_id
        and b.eligible_routes is not null and b.eligible_routes @> new.models)
    then raise exception 'NATIVE_PERMISSION_SCOPE_NOT_ELIGIBLE'; end if;
    return new;
end $function$;
create trigger enterprise_ai_native_permission_scope_eligibility_guard before insert
    on enterprise_ai_native_permission_scope for each row execute function enterprise_ai_native_permission_scope_eligibility_guard();

comment on column enterprise_ai_native_permission_batch.eligible_routes is
    'Last calculated qualified model/price routes before D01 grants. Background polling compares current authorities; never a permanent qualification or native enforcement ACK.';

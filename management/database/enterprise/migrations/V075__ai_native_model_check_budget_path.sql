-- New diagnostic checks retain the exact verified parent budget mapping used at acceptance.
-- Earlier intents remain readable, but cannot acquire a new Key claim without that original path.
alter table enterprise_ai_native_model_check_intent
    add column diagnostic_budget_path_sha256 char(64)
    check (diagnostic_budget_path_sha256 ~ '^[0-9a-f]{64}$');

create function enterprise_ai_native_model_check_budget_path_intent_guard()
returns trigger language plpgsql as $$
begin
    if new.diagnostic_budget_path_sha256 is null then
        raise exception 'new native check requires a pinned diagnostic budget path';
    end if;
    return new;
end $$;
create trigger z_enterprise_ai_native_model_check_budget_path_intent_guard
    before insert on enterprise_ai_native_model_check_intent
    for each row execute function enterprise_ai_native_model_check_budget_path_intent_guard();

create function enterprise_ai_native_model_check_budget_path_key_guard()
returns trigger language plpgsql as $$
begin
    if not exists (
        select 1 from enterprise_ai_native_model_check_intent i
        where i.operation_id=new.operation_id and i.diagnostic_budget_path_sha256 is not null
    ) then
        raise exception 'native diagnostic Key requires pinned budget path provenance';
    end if;
    return new;
end $$;
create trigger c_enterprise_ai_native_model_check_budget_path_key_guard
    before insert on enterprise_ai_native_model_check_key_claim
    for each row execute function enterprise_ai_native_model_check_budget_path_key_guard();

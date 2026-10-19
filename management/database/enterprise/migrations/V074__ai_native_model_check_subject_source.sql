-- A newly accepted native check must retain the exact deployment-owned diagnostic subject source.
-- Historical rows remain readable; they cannot acquire a new Key claim without this provenance.
alter table enterprise_ai_native_model_check_intent
    add column diagnostic_source_sha256 char(64)
    check (diagnostic_source_sha256 ~ '^[0-9a-f]{64}$');

create function enterprise_ai_native_model_check_subject_source_guard()
returns trigger language plpgsql as $$
begin
    if new.diagnostic_source_sha256 is null then
        raise exception 'new native check requires a pinned diagnostic subject source';
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_model_check_subject_source_guard
    before insert on enterprise_ai_native_model_check_intent
    for each row execute function enterprise_ai_native_model_check_subject_source_guard();

create function enterprise_ai_native_model_check_key_source_guard()
returns trigger language plpgsql as $$
begin
    if not exists (
        select 1 from enterprise_ai_native_model_check_intent i
        where i.operation_id=new.operation_id and i.diagnostic_source_sha256 is not null
    ) then
        raise exception 'native diagnostic Key requires pinned subject provenance';
    end if;
    return new;
end $$;
create trigger a_enterprise_ai_native_model_check_key_source_guard
    before insert on enterprise_ai_native_model_check_key_claim
    for each row execute function enterprise_ai_native_model_check_key_source_guard();

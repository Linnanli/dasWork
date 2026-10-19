-- Keep the server-owned suite and its paid call cases authoritative at the database boundary.
-- Existing intents remain byte-for-byte readable; only new intents and sends are restricted.
create function enterprise_ai_native_model_check_suite_intent_guard() returns trigger language plpgsql as $$
begin
    if new.suite_id is distinct from 'main-client-appserver'
        or new.suite_version is distinct from '1'
        or new.max_calls is distinct from 7 then
        raise exception 'new native diagnostic intent requires pinned suite';
    end if;
    return new;
end $$;

create trigger b_enterprise_ai_native_model_check_suite_intent_guard
    before insert on enterprise_ai_native_model_check_intent
    for each row execute function enterprise_ai_native_model_check_suite_intent_guard();

create function enterprise_ai_native_model_check_suite_send_guard() returns trigger language plpgsql as $$
declare saved_suite_id text;
        saved_suite_version text;
        saved_max_calls integer;
begin
    select suite_id,suite_version,max_calls into saved_suite_id,saved_suite_version,saved_max_calls
        from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    if not found or saved_suite_id is distinct from 'main-client-appserver'
        or saved_suite_version is distinct from '1' or saved_max_calls is distinct from 7 then
        raise exception 'native diagnostic sends require pinned suite';
    end if;
    if tg_table_name='enterprise_ai_native_model_check_call_claim' then
        if new.case_id not in ('connection','chinese','tools_request','tools_result',
            'multi_turn_first','multi_turn_second','streaming') then
            raise exception 'native diagnostic call case is not in pinned suite';
        end if;
    end if;
    return new;
end $$;

-- The V072 Responses guard runs first, then this guard, then the prior authority/spend guards.
create trigger b_enterprise_ai_native_model_check_suite_key_claim_guard
    before insert on enterprise_ai_native_model_check_key_claim
    for each row execute function enterprise_ai_native_model_check_suite_send_guard();
create trigger b_enterprise_ai_native_model_check_suite_call_claim_guard
    before insert on enterprise_ai_native_model_check_call_claim
    for each row execute function enterprise_ai_native_model_check_suite_send_guard();

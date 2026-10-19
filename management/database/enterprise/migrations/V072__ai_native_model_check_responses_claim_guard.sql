-- Historical CHAT diagnostic intents remain readable, but may not acquire any new send claim.
-- Keep this independent of the original Key/call guards so direct database writers obey it too.
create function enterprise_ai_native_model_check_responses_claim_guard() returns trigger language plpgsql as $$
begin
    if not exists (
        select 1 from enterprise_ai_native_model_check_intent
        where operation_id=new.operation_id and diagnostic_protocol='RESPONSES'
    ) then
        raise exception 'native diagnostic sends require the Responses route';
    end if;
    return new;
end $$;

-- PostgreSQL fires same-event triggers in name order; these run before the prior guards.
create trigger a_enterprise_ai_native_model_check_responses_key_claim_guard
    before insert on enterprise_ai_native_model_check_key_claim
    for each row execute function enterprise_ai_native_model_check_responses_claim_guard();
create trigger a_enterprise_ai_native_model_check_responses_call_claim_guard
    before insert on enterprise_ai_native_model_check_call_claim
    for each row execute function enterprise_ai_native_model_check_responses_claim_guard();

-- LIMIT 0 is an explicit native budget. Preserve all existing values, cycle and spend.
alter table enterprise_ai_native_subject
    drop constraint enterprise_ai_native_subject_initial_limit_check,
    add constraint enterprise_ai_native_subject_initial_limit_check
        check (initial_limit >= 0 and initial_limit <> 'NaN'::numeric);

alter table enterprise_ai_native_budget_intent
    drop constraint enterprise_ai_native_budget_intent_check,
    add constraint enterprise_ai_native_budget_intent_check check (
        (budget_action = 'LIMIT' and amount is not null and amount >= 0 and amount <> 'NaN'::numeric)
        or (budget_action = 'REMOVE' and amount is null)
    );

-- This exact-ID authorization query joins more than a dozen relations. Planning
-- permutations dominate its short, lock-owning calls on a fresh PostgreSQL DB.
-- Keep every predicate and clock check; scope the planner setting to this function.
ALTER FUNCTION public.enterprise_ai_prepared_credential_source_is_current(uuid)
    SET join_collapse_limit = 1;

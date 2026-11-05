-- R8 exceeded the existing control-channel deadline while planning this exact
-- credential source twice (the Java read and the registration insert guard).
-- Preserve every source/clock predicate and scope join planning to this function.
ALTER FUNCTION public.enterprise_ai_native_registration_source(text, uuid, text, text, text)
    SET join_collapse_limit = 1;

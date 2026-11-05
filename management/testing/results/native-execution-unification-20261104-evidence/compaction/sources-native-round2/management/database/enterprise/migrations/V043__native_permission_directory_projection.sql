-- Versioned display and incremental D01 results; never a native enforcement acknowledgement.
-- NULL historical metadata is deliberately not backfilled. The worker recalculates under current locks.
alter table enterprise_ai_native_permission_batch add column catalog_digest char(64)
    check(catalog_digest is null or catalog_digest ~ '^[a-f0-9]{64}$');
alter table enterprise_ai_native_permission_scope add column reason_codes jsonb
    check(reason_codes is null or (jsonb_typeof(reason_codes)='array' and not jsonb_path_exists(reason_codes,'$[*] ? (@.type() != "string" || !(@ like_regex "^[A-Z][A-Z0-9_]{0,127}$"))')));
alter table enterprise_ai_native_permission_scope add column evaluation_digest char(64)
    check(evaluation_digest is null or evaluation_digest ~ '^[a-f0-9]{64}$');
-- Existing immutable batch/scope guards also prohibit metadata updates and historical backfills.

-- Preserve the original Key and legacy write history. Store only the current Java synchronization result.
alter table enterprise_ai_session_key
    add column access_batch_id uuid references enterprise_ai_native_permission_batch(id),
    add column access_applied jsonb check (jsonb_typeof(access_applied) = 'object'),
    add column access_state varchar(16) check (access_state in ('PENDING','APPLIED','UNKNOWN','FAILED')),
    add column access_failure varchar(96) check (access_failure ~ '^[A-Z][A-Z0-9_]{0,95}$'),
    add column access_checked_at timestamptz,
    add check ((access_state is null) = (access_batch_id is null)),
    add check (access_state <> 'APPLIED' or (access_applied is not null and access_failure is null)),
    add check (access_state not in ('UNKNOWN','FAILED') or access_failure is not null);

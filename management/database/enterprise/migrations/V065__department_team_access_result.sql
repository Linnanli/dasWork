-- Retain only the latest Java write outcome on the existing verified department mapping.
alter table enterprise_ai_native_subject
    add column team_access_routes jsonb,
    add column team_access_state varchar(16),
    add column team_access_failure varchar(96),
    add column team_access_checked_at timestamptz,
    add check ((team_access_routes is null) = (team_access_state is null)),
    add check ((team_access_checked_at is null) = (team_access_state is null)),
    add check (team_access_state is null or (subject_type='DEPARTMENT' and state='VERIFIED'
        and jsonb_typeof(team_access_routes)='array' and team_access_state in ('PENDING','APPLIED','UNKNOWN','FAILED'))),
    add check ((team_access_failure is not null) = coalesce(team_access_state in ('UNKNOWN','FAILED'),false)),
    add check (team_access_failure ~ '^[A-Z][A-Z0-9_]{0,95}$');

-- Metadata-only updates preserve every original mapping field and provisioning rule.
drop trigger enterprise_ai_native_subject_guard on enterprise_ai_native_subject;
create trigger enterprise_ai_native_subject_guard before insert or delete on enterprise_ai_native_subject
    for each row execute function enterprise_ai_native_subject_guard();
create trigger enterprise_ai_native_subject_identity_guard before update on enterprise_ai_native_subject
    for each row when (
        (to_jsonb(old)-array['team_access_routes','team_access_state','team_access_failure','team_access_checked_at'])
            is distinct from
        (to_jsonb(new)-array['team_access_routes','team_access_state','team_access_failure','team_access_checked_at'])
        or (old.team_access_routes,old.team_access_state,old.team_access_failure,old.team_access_checked_at)
            is not distinct from (new.team_access_routes,new.team_access_state,new.team_access_failure,new.team_access_checked_at)
    ) execute function enterprise_ai_native_subject_guard();

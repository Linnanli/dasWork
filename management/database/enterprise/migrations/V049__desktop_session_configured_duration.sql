-- Normal Desktop duration is selected by trusted server configuration at issuance (default 24 hours).
-- Keep the positive-expiry constraint and immutable-session trigger. Existing deadlines are never updated.
alter table enterprise_ai_desktop_session
    drop constraint enterprise_ai_desktop_session_check1;

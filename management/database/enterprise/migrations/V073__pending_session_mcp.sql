-- A timed-out grant may be live but absent from access_applied. Track only affected
-- server IDs until the original Key is verified, even if a later publication narrows scope.
alter table enterprise_ai_session_key add column pending_mcp_servers jsonb
    check (jsonb_typeof(pending_mcp_servers)='array');

-- Only enterprise publication and plugin associations. LiteLLM owns configuration and employee credentials.
create table enterprise_ai_mcp_publication (
    server_id uuid primary key,
    alias varchar(64) not null unique,
    display_name varchar(128) not null,
    icon text,
    oauth boolean not null,
    enabled boolean not null default false,
    enterprise_wide boolean not null default false,
    departments jsonb not null default '[]',
    employees jsonb not null default '[]',
    bindings jsonb not null default '[]',
    -- A narrower publication can no longer reconstruct the old Team IDs after a failed native write.
    -- NULL after confirmation. No session secret, employee credential or connection status is stored.
    pending_teams jsonb check (jsonb_typeof(pending_teams)='array'),
    check (jsonb_typeof(departments)='array' and jsonb_typeof(employees)='array' and jsonb_typeof(bindings)='array')
);

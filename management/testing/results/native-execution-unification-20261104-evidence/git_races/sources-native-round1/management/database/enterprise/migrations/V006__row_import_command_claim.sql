-- Reserve the public command before independently committing rows. A reused ID with
-- different content must be rejected before any row can change business data.
create table enterprise_command_claim (
    command_id varchar(128) primary key,
    actor_id bigint not null,
    request_hash varchar(64) not null,
    created_at timestamptz not null default now()
);

-- A04 acceptance, durable work and impact snapshots. No provider secrets are stored here.
create table enterprise_ai_origin_session (
    ref uuid primary key,
    token_fingerprint char(64) not null unique,
    actor_id bigint not null,
    auth_version bigint not null,
    expires_at timestamptz not null,
    last_activity timestamptz not null,
    revoked_at timestamptz
);
create index enterprise_ai_origin_actor on enterprise_ai_origin_session(actor_id);
create table enterprise_ai_session_revocation (
    token_fingerprint char(64) primary key,
    revoked_at timestamptz not null default now()
);
create table enterprise_ai_operation (
    id uuid primary key,
    instance_id smallint not null default 1 references enterprise_instance(id),
    origin_command_id varchar(128) not null unique,
    actor_id bigint not null,
    actor_login varchar(64) not null,
    actor_auth_version bigint not null,
    origin_session_ref uuid not null references enterprise_ai_origin_session(ref),
    kind varchar(32) not null check (kind in ('CREDENTIAL_REPLACE','CREDENTIAL_DELETE','MODEL_CHECK','MODEL_ACTIVATE','REVISION_RETIRE','RESOURCE_CLEANUP')),
    target_type varchar(16) not null check (target_type in ('PROVIDER','MODEL')),
    target_id bigint not null check (target_id > 0),
    version bigint not null default 1 check (version > 0),
    state varchar(24) not null default 'ACCEPTED' check (state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED','SUCCEEDED','FAILED','CANCELLED')),
    phase varchar(32) not null,
    desired_revision bigint,
    previous_revision bigint,
    release_id uuid,
    intent jsonb not null check (jsonb_typeof(intent)='object'),
    result jsonb check (result is null or jsonb_typeof(result)='object'),
    error_code varchar(64),
    cleanup_state varchar(16) not null default 'NOT_REQUIRED' check (cleanup_state in ('NOT_REQUIRED','PENDING','RUNNING','CONFIRMED','UNKNOWN','FAILED')),
    cancel_requested boolean not null default false,
    recovery_count integer not null default 0 check (recovery_count >= 0),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint enterprise_ai_operation_command foreign key (origin_command_id) references enterprise_command(command_id) deferrable initially deferred,
    constraint enterprise_ai_operation_phase check (
      (kind in ('CREDENTIAL_REPLACE','CREDENTIAL_DELETE') and phase in ('STAGING_SECRET','VERIFYING_SECRET','COMMITTING','CLEANUP')) or
      (kind='MODEL_CHECK' and phase in ('CHECK_DEPLOYING','CHECK_READY','CHECKING','CLEANUP')) or
      (kind='MODEL_ACTIVATE' and phase in ('VALIDATING','BUILDING','STAGING','VERIFYING','COMMITTING','DRAINING','CLEANUP')) or
      (kind='REVISION_RETIRE' and phase in ('VALIDATING','DRAINING','CLEANUP','COMMITTING')) or
      (kind='RESOURCE_CLEANUP' and phase='CLEANUP'))
);
create index enterprise_ai_operation_target on enterprise_ai_operation(target_type,target_id,created_at desc,id);
create index enterprise_ai_operation_state on enterprise_ai_operation(state,updated_at);
create unique index enterprise_ai_operation_one_activation on enterprise_ai_operation(target_id)
    where kind='MODEL_ACTIVATE' and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED');
create unique index enterprise_ai_operation_one_credential_change on enterprise_ai_operation(target_id)
    where kind in ('CREDENTIAL_REPLACE','CREDENTIAL_DELETE') and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED');

create table enterprise_ai_integration_outbox (
    id uuid primary key,
    operation_id uuid not null references enterprise_ai_operation(id),
    aggregate_version bigint not null check (aggregate_version > 0),
    claimed_operation_version bigint,
    event_type varchar(16) not null check (event_type in ('EXECUTE','RECONCILE','RETRY','CLEANUP','CANCEL')),
    state varchar(16) not null default 'PENDING' check (state in ('PENDING','CLAIMED','DONE')),
    next_attempt_at timestamptz not null default now(),
    lease_until timestamptz,
    worker_id uuid,
    fence bigint not null default 0 check (fence >= 0),
    attempts integer not null default 0 check (attempts >= 0),
    created_at timestamptz not null default now(),
    completed_at timestamptz,
    unique (operation_id,aggregate_version,event_type),
    check ((state='CLAIMED' and worker_id is not null and lease_until is not null) or state<>'CLAIMED')
);
create index enterprise_ai_outbox_pending on enterprise_ai_integration_outbox(next_attempt_at,created_at) where state<>'DONE';

create table enterprise_ai_impact_preview (
    id uuid primary key,
    actor_id bigint not null,
    action varchar(32) not null,
    target_id varchar(128) not null,
    action_digest char(64) not null,
    request jsonb not null check (jsonb_typeof(request)='object'),
    versions jsonb not null check (jsonb_typeof(versions)='object'),
    snapshot jsonb not null check (jsonb_typeof(snapshot)='object'),
    expires_at timestamptz not null,
    created_at timestamptz not null default now(),
    check (expires_at > created_at)
);
create index enterprise_ai_preview_actor_target on enterprise_ai_impact_preview(actor_id,target_id,expires_at);
create table enterprise_ai_impact_item (
    preview_id uuid not null references enterprise_ai_impact_preview(id),
    ordinal integer not null check (ordinal >= 0),
    item_type varchar(24) not null,
    item jsonb not null check (jsonb_typeof(item)='object'),
    primary key (preview_id,ordinal)
);

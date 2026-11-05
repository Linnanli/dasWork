-- LiteLLM native-only installation baseline. V001–V008 remain unchanged.
-- This file is not an upgrade of the retired AI schema. migrate.sh rejects old histories before DDL.
-- Native request holds retain send uncertainty; transport completion is not business success or cost settlement.
SET check_function_bodies = false;

-- enterprise_ai_credential_cleanup_challenge

CREATE TABLE public.enterprise_ai_credential_cleanup_challenge (
    id uuid NOT NULL,
    operation_id uuid NOT NULL,
    task_id uuid NOT NULL,
    session_ref uuid NOT NULL,
    execution_instance_id uuid NOT NULL,
    actor_id bigint NOT NULL,
    credential_operation_id uuid NOT NULL,
    intent jsonb NOT NULL,
    body_hash character(64) NOT NULL,
    nonce character(64) NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    CONSTRAINT enterprise_ai_credential_cleanup_challenge_body_hash_check CHECK ((body_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_credential_cleanup_challenge_check CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + '00:01:00'::interval)))),
    CONSTRAINT enterprise_ai_credential_cleanup_challenge_check1 CHECK (((consumed_at IS NULL) OR ((consumed_at >= issued_at) AND (consumed_at < expires_at)))),
    CONSTRAINT enterprise_ai_credential_cleanup_challenge_intent_check CHECK ((jsonb_typeof(intent) = 'object'::text)),
    CONSTRAINT enterprise_ai_credential_cleanup_challenge_nonce_check CHECK ((nonce ~ '^[0-9a-f]{64}$'::text))
);


-- enterprise_ai_generation_closure_challenge

CREATE TABLE public.enterprise_ai_generation_closure_challenge (
    id uuid NOT NULL,
    operation_id uuid NOT NULL,
    task_id uuid NOT NULL,
    generation bigint NOT NULL,
    expected_version bigint NOT NULL,
    preparation_operation_id uuid NOT NULL,
    lifecycle_operation_id uuid NOT NULL,
    session_ref uuid NOT NULL,
    execution_instance_id uuid NOT NULL,
    actor_id bigint NOT NULL,
    intent jsonb NOT NULL,
    body_hash character(64) NOT NULL,
    nonce character(64) NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    CONSTRAINT enterprise_ai_generation_closure_challen_expected_version_check CHECK (((expected_version > 0) AND (expected_version < '9223372036854775807'::bigint))),
    CONSTRAINT enterprise_ai_generation_closure_challenge_body_hash_check CHECK ((body_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_generation_closure_challenge_check CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + '00:01:00'::interval)))),
    CONSTRAINT enterprise_ai_generation_closure_challenge_check1 CHECK (((consumed_at IS NULL) OR ((consumed_at >= issued_at) AND (consumed_at < expires_at)))),
    CONSTRAINT enterprise_ai_generation_closure_challenge_generation_check CHECK ((generation > 0)),
    CONSTRAINT enterprise_ai_generation_closure_challenge_intent_check CHECK ((jsonb_typeof(intent) = 'object'::text)),
    CONSTRAINT enterprise_ai_generation_closure_challenge_nonce_check CHECK ((nonce ~ '^[0-9a-f]{64}$'::text))
);


-- enterprise_ai_generation_lifecycle_challenge

CREATE TABLE public.enterprise_ai_generation_lifecycle_challenge (
    id uuid NOT NULL,
    operation_id uuid NOT NULL,
    task_id uuid NOT NULL,
    generation bigint NOT NULL,
    preparation_operation_id uuid NOT NULL,
    session_ref uuid NOT NULL,
    execution_instance_id uuid NOT NULL,
    actor_id bigint NOT NULL,
    intent jsonb NOT NULL,
    body_hash character(64) NOT NULL,
    nonce character(64) NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    CONSTRAINT enterprise_ai_generation_lifecycle_challenge_body_hash_check CHECK ((body_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_generation_lifecycle_challenge_check CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + '00:01:00'::interval)))),
    CONSTRAINT enterprise_ai_generation_lifecycle_challenge_check1 CHECK (((consumed_at IS NULL) OR ((consumed_at >= issued_at) AND (consumed_at < expires_at)))),
    CONSTRAINT enterprise_ai_generation_lifecycle_challenge_generation_check CHECK ((generation > 0)),
    CONSTRAINT enterprise_ai_generation_lifecycle_challenge_intent_check CHECK ((jsonb_typeof(intent) = 'object'::text)),
    CONSTRAINT enterprise_ai_generation_lifecycle_challenge_nonce_check CHECK ((nonce ~ '^[0-9a-f]{64}$'::text))
);


-- enterprise_ai_binding

CREATE TABLE public.enterprise_ai_binding (
    id uuid NOT NULL,
    task_id uuid NOT NULL,
    generation bigint NOT NULL,
    model_id bigint NOT NULL,
    model_revision bigint NOT NULL,
    purpose character varying(16) NOT NULL,
    check_id uuid,
    state character varying(16) NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_binding_check CHECK ((((purpose)::text = 'DIAGNOSTIC'::text) = (check_id IS NOT NULL))),
    CONSTRAINT enterprise_ai_binding_purpose_check CHECK (((purpose)::text = ANY ((ARRAY['BUSINESS'::character varying, 'DIAGNOSTIC'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_binding_state_check CHECK (((state)::text = ANY ((ARRAY['PENDING'::character varying, 'ACTIVE'::character varying, 'REVOKED'::character varying, 'EXPIRED'::character varying])::text[])))
);


-- enterprise_ai_binding_lease

CREATE TABLE public.enterprise_ai_binding_lease (
    id uuid NOT NULL,
    binding_id uuid NOT NULL,
    task_id uuid NOT NULL,
    generation bigint NOT NULL,
    session_ref uuid NOT NULL,
    execution_instance_id uuid NOT NULL,
    policy_epoch bigint NOT NULL,
    sequence bigint DEFAULT 1 NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    renewed_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    state character varying(8) DEFAULT 'LIVE'::character varying NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT enterprise_ai_binding_lease_check CHECK (((renewed_at >= issued_at) AND (expires_at = (renewed_at + '00:05:00'::interval)))),
    CONSTRAINT enterprise_ai_binding_lease_check1 CHECK ((((state)::text = 'REVOKED'::text) = (revoked_at IS NOT NULL))),
    CONSTRAINT enterprise_ai_binding_lease_policy_epoch_check CHECK ((policy_epoch > 0)),
    CONSTRAINT enterprise_ai_binding_lease_sequence_check CHECK ((sequence > 0)),
    CONSTRAINT enterprise_ai_binding_lease_state_check CHECK (((state)::text = ANY ((ARRAY['LIVE'::character varying, 'REVOKED'::character varying, 'EXPIRED'::character varying])::text[])))
);


-- enterprise_ai_binding_lease_event

CREATE TABLE public.enterprise_ai_binding_lease_event (
    lease_id uuid NOT NULL,
    sequence bigint NOT NULL,
    event_type character varying(8) NOT NULL,
    policy_epoch bigint NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_binding_lease_event_event_type_check CHECK (((event_type)::text = ANY ((ARRAY['ISSUED'::character varying, 'RENEWED'::character varying, 'REVOKED'::character varying, 'EXPIRED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_binding_lease_event_policy_epoch_check CHECK ((policy_epoch > 0)),
    CONSTRAINT enterprise_ai_binding_lease_event_sequence_check CHECK ((sequence > 0))
);


-- enterprise_ai_control_outbox

CREATE TABLE public.enterprise_ai_control_outbox (
    id uuid NOT NULL,
    event_type character varying(32) NOT NULL,
    target_type character varying(16) NOT NULL,
    target_id bigint NOT NULL,
    aggregate_version bigint NOT NULL,
    control_version bigint NOT NULL,
    policy_epoch bigint NOT NULL,
    organization_version bigint NOT NULL,
    state character varying(16) DEFAULT 'PENDING'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT enterprise_ai_control_outbox_aggregate_version_check CHECK ((aggregate_version > 0)),
    CONSTRAINT enterprise_ai_control_outbox_control_version_check CHECK ((control_version > 0)),
    CONSTRAINT enterprise_ai_control_outbox_event_type_check CHECK (((event_type)::text = ANY ((ARRAY['GRANT_CHANGED'::character varying, 'DEFAULT_CHANGED'::character varying, 'MODEL_DISABLED'::character varying, 'PROVIDER_DISABLED'::character varying, 'ORGANIZATION_CHANGED'::character varying, 'CATALOG_CHANGED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_control_outbox_organization_version_check CHECK ((organization_version > 0)),
    CONSTRAINT enterprise_ai_control_outbox_policy_epoch_check CHECK ((policy_epoch > 0)),
    CONSTRAINT enterprise_ai_control_outbox_state_check CHECK (((state)::text = ANY ((ARRAY['PENDING'::character varying, 'RUNNING'::character varying, 'DONE'::character varying, 'UNKNOWN'::character varying, 'FAILED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_control_outbox_target_id_check CHECK ((target_id > 0)),
    CONSTRAINT enterprise_ai_control_outbox_target_type_check CHECK (((target_type)::text = ANY ((ARRAY['INSTANCE'::character varying, 'ENTERPRISE'::character varying, 'DEPARTMENT'::character varying, 'USER'::character varying, 'MODEL'::character varying, 'PROVIDER'::character varying])::text[])))
);


-- enterprise_ai_control_state

CREATE TABLE public.enterprise_ai_control_state (
    instance_id smallint NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    policy_epoch bigint DEFAULT 1 NOT NULL,
    catalog_version bigint DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    organization_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT enterprise_ai_control_state_catalog_version_check CHECK ((catalog_version > 0)),
    CONSTRAINT enterprise_ai_control_state_organization_version_check CHECK ((organization_version > 0)),
    CONSTRAINT enterprise_ai_control_state_policy_epoch_check CHECK ((policy_epoch > 0)),
    CONSTRAINT enterprise_ai_control_state_version_check CHECK ((version > 0))
);


-- enterprise_ai_credential_challenge

CREATE TABLE public.enterprise_ai_credential_challenge (
    id uuid NOT NULL,
    operation_id uuid NOT NULL,
    task_id uuid NOT NULL,
    session_ref uuid NOT NULL,
    execution_instance_id uuid NOT NULL,
    actor_id bigint NOT NULL,
    preparation_operation_id uuid NOT NULL,
    expected_version bigint NOT NULL,
    action character varying(8) NOT NULL,
    intent jsonb NOT NULL,
    body_hash character(64) NOT NULL,
    nonce character(64) NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    CONSTRAINT enterprise_ai_credential_challenge_action_check CHECK (((action)::text = ANY ((ARRAY['ISSUE'::character varying, 'CLAIM'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_credential_challenge_body_hash_check CHECK ((body_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_credential_challenge_check CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + '00:01:00'::interval)))),
    CONSTRAINT enterprise_ai_credential_challenge_check1 CHECK (((consumed_at IS NULL) OR ((consumed_at >= issued_at) AND (consumed_at < expires_at)))),
    CONSTRAINT enterprise_ai_credential_challenge_expected_version_check CHECK ((expected_version > 0)),
    CONSTRAINT enterprise_ai_credential_challenge_intent_check CHECK ((jsonb_typeof(intent) = 'object'::text)),
    CONSTRAINT enterprise_ai_credential_challenge_nonce_check CHECK ((nonce ~ '^[0-9a-f]{64}$'::text))
);


-- enterprise_ai_credential_cleanup_receipt

CREATE TABLE public.enterprise_ai_credential_cleanup_receipt (
    operation_id uuid NOT NULL,
    task_id uuid NOT NULL,
    state character varying(8) NOT NULL,
    error_code character varying(64),
    http_status integer NOT NULL,
    credential_id uuid,
    delivery_id uuid,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_credential_cleanup_receipt_check CHECK (((((state)::text = 'ACCEPTED'::text) AND (error_code IS NULL) AND (http_status = 200) AND (credential_id IS NOT NULL) AND (delivery_id IS NOT NULL)) OR (((state)::text = 'REJECTED'::text) AND ((error_code)::text = 'CREDENTIAL_SOURCE_UNAVAILABLE'::text) AND (http_status = 410) AND (credential_id IS NULL) AND (delivery_id IS NULL)))),
    CONSTRAINT enterprise_ai_credential_cleanup_receipt_state_check CHECK (((state)::text = ANY ((ARRAY['ACCEPTED'::character varying, 'REJECTED'::character varying])::text[])))
);


-- enterprise_ai_credential_control_receipt

CREATE TABLE public.enterprise_ai_credential_control_receipt (
    operation_id uuid NOT NULL,
    task_id uuid NOT NULL,
    task_version bigint NOT NULL,
    action character varying(8) NOT NULL,
    state character varying(16) NOT NULL,
    error_code character varying(64),
    http_status integer NOT NULL,
    preparation_operation_id uuid,
    credential_id uuid,
    delivery_id uuid,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_credential_control_receipt_action_check CHECK (((action)::text = ANY ((ARRAY['ISSUE'::character varying, 'CLAIM'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_credential_control_receipt_check CHECK (((((state)::text = 'ACCEPTED'::text) AND (error_code IS NULL) AND (http_status = 200) AND (preparation_operation_id IS NOT NULL) AND (credential_id IS NOT NULL) AND (delivery_id IS NOT NULL)) OR (((state)::text = 'REJECTED'::text) AND (error_code IS NOT NULL) AND (preparation_operation_id IS NULL) AND (credential_id IS NULL) AND (delivery_id IS NULL) AND (http_status = ANY (ARRAY[409, 410, 503])) AND ((error_code)::text = ANY ((ARRAY['RUNTIME_NOT_QUALIFIED'::character varying, 'RUNTIME_QUALIFICATION_UNAVAILABLE'::character varying, 'TASK_VERSION_CONFLICT'::character varying, 'TASK_NOT_READY'::character varying, 'CREDENTIAL_PREPARATION_UNAVAILABLE'::character varying, 'CREDENTIAL_SOURCE_UNAVAILABLE'::character varying, 'CREDENTIAL_OPERATION_EXISTS'::character varying, 'MODEL_RESELECT_REQUIRED'::character varying, 'MODEL_CATALOG_UNAVAILABLE'::character varying, 'NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE'::character varying])::text[]))))),
    CONSTRAINT enterprise_ai_credential_control_receipt_task_version_check CHECK ((task_version > 0))
);


-- enterprise_ai_desktop_identity

CREATE TABLE public.enterprise_ai_desktop_identity (
    instance_id integer NOT NULL,
    public_id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


-- enterprise_ai_desktop_session

CREATE TABLE public.enterprise_ai_desktop_session (
    ref uuid NOT NULL,
    instance_id integer NOT NULL,
    token_fingerprint character(64) NOT NULL,
    actor_id bigint NOT NULL,
    auth_version bigint NOT NULL,
    credential_generation bigint NOT NULL,
    purpose character varying(24) NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT enterprise_ai_desktop_session_actor_id_check CHECK ((actor_id > 0)),
    CONSTRAINT enterprise_ai_desktop_session_auth_version_check CHECK ((auth_version > 0)),
    CONSTRAINT enterprise_ai_desktop_session_check CHECK ((expires_at > issued_at)),
    CONSTRAINT enterprise_ai_desktop_session_check1 CHECK ((((purpose)::text <> 'NORMAL'::text) OR (expires_at <= (issued_at + '08:00:00'::interval)))),
    CONSTRAINT enterprise_ai_desktop_session_credential_generation_check CHECK ((credential_generation >= 0)),
    CONSTRAINT enterprise_ai_desktop_session_purpose_check CHECK (((purpose)::text = ANY ((ARRAY['NORMAL'::character varying, 'PASSWORD_CHANGE'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_desktop_session_token_fingerprint_check CHECK ((token_fingerprint ~ '^[0-9a-f]{64}$'::text))
);


-- enterprise_ai_desktop_task_owner

CREATE TABLE public.enterprise_ai_desktop_task_owner (
    task_id uuid NOT NULL,
    actor_id bigint NOT NULL,
    operation_id uuid NOT NULL,
    created_session_ref uuid NOT NULL,
    created_instance_id uuid NOT NULL,
    client_task_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


-- enterprise_ai_execution_challenge

CREATE TABLE public.enterprise_ai_execution_challenge (
    id uuid NOT NULL,
    session_ref uuid NOT NULL,
    request_id uuid NOT NULL,
    execution_instance_id uuid NOT NULL,
    public_key text NOT NULL,
    key_fingerprint character varying(64) NOT NULL,
    nonce character varying(64) NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    CONSTRAINT enterprise_ai_execution_challenge_check CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + '00:01:00'::interval)))),
    CONSTRAINT enterprise_ai_execution_challenge_check1 CHECK (((consumed_at IS NULL) OR ((consumed_at >= issued_at) AND (consumed_at < expires_at)))),
    CONSTRAINT enterprise_ai_execution_challenge_key_fingerprint_check CHECK (((key_fingerprint)::text ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_execution_challenge_nonce_check CHECK (((nonce)::text ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_execution_challenge_public_key_check CHECK ((length(public_key) = 60))
);


-- enterprise_ai_execution_instance

CREATE TABLE public.enterprise_ai_execution_instance (
    id uuid NOT NULL,
    challenge_id uuid NOT NULL,
    session_ref uuid NOT NULL,
    public_key text NOT NULL,
    key_fingerprint character varying(64) NOT NULL,
    registered_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    CONSTRAINT enterprise_ai_execution_instance_check CHECK ((expires_at > registered_at))
);


-- enterprise_ai_generation

CREATE TABLE public.enterprise_ai_generation (
    task_id uuid NOT NULL,
    generation bigint NOT NULL,
    session_ref uuid NOT NULL,
    execution_instance_id uuid NOT NULL,
    thread_id character varying(128),
    native_turn_id character varying(128),
    model_id bigint NOT NULL,
    model_revision bigint NOT NULL,
    policy_epoch bigint NOT NULL,
    state character varying(16) NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_generation_generation_check CHECK ((generation > 0)),
    CONSTRAINT enterprise_ai_generation_policy_epoch_check CHECK ((policy_epoch > 0)),
    CONSTRAINT enterprise_ai_generation_state_check CHECK (((state)::text = ANY ((ARRAY['PREPARED'::character varying, 'READY'::character varying, 'RUNNING'::character varying, 'STOPPING'::character varying, 'CLOSED'::character varying])::text[])))
);


-- enterprise_ai_gateway_service_event

CREATE TABLE public.enterprise_ai_gateway_service_event (
    id uuid NOT NULL,
    identity_id character varying(64) NOT NULL,
    event_type character varying(24) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT enterprise_ai_gateway_service_event_event_type_check CHECK (((event_type)::text = ANY ((ARRAY['IDENTITY_REGISTERED'::character varying, 'IDENTITY_REVOKED'::character varying])::text[])))
);


-- enterprise_ai_gateway_service_identity

CREATE TABLE public.enterprise_ai_gateway_service_identity (
    id character varying(64) NOT NULL,
    gateway_id character varying(64) NOT NULL,
    certificate_fingerprint character(64) NOT NULL,
    state character varying(16) DEFAULT 'LIVE'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT enterprise_ai_gateway_service_ide_certificate_fingerprint_check CHECK ((certificate_fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_gateway_service_identity_check CHECK (((((state)::text = 'LIVE'::text) AND (revoked_at IS NULL)) OR (((state)::text = 'REVOKED'::text) AND (revoked_at IS NOT NULL)))),
    CONSTRAINT enterprise_ai_gateway_service_identity_gateway_id_check CHECK (((gateway_id)::text ~ '^[A-Za-z0-9._-]{1,64}$'::text)),
    CONSTRAINT enterprise_ai_gateway_service_identity_id_check CHECK (((id)::text ~ '^[A-Za-z0-9._-]{1,64}$'::text)),
    CONSTRAINT enterprise_ai_gateway_service_identity_state_check CHECK (((state)::text = ANY ((ARRAY['LIVE'::character varying, 'REVOKED'::character varying])::text[])))
);


-- enterprise_ai_generation_challenge

CREATE TABLE public.enterprise_ai_generation_challenge (
    id uuid NOT NULL,
    operation_id uuid NOT NULL,
    task_id uuid NOT NULL,
    session_ref uuid NOT NULL,
    execution_instance_id uuid NOT NULL,
    actor_id bigint NOT NULL,
    native_thread_id character varying(128) NOT NULL,
    expected_version bigint NOT NULL,
    intent jsonb NOT NULL,
    body_hash character varying(64) NOT NULL,
    nonce character varying(64) NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    CONSTRAINT enterprise_ai_generation_challenge_body_hash_check CHECK (((body_hash)::text ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_generation_challenge_check CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + '00:01:00'::interval)))),
    CONSTRAINT enterprise_ai_generation_challenge_check1 CHECK (((consumed_at IS NULL) OR ((consumed_at >= issued_at) AND (consumed_at < expires_at)))),
    CONSTRAINT enterprise_ai_generation_challenge_expected_version_check CHECK ((expected_version > 0)),
    CONSTRAINT enterprise_ai_generation_challenge_intent_check CHECK ((jsonb_typeof(intent) = 'object'::text)),
    CONSTRAINT enterprise_ai_generation_challenge_nonce_check CHECK (((nonce)::text ~ '^[0-9a-f]{64}$'::text))
);


-- enterprise_ai_generation_closure_receipt

CREATE TABLE public.enterprise_ai_generation_closure_receipt (
    operation_id uuid NOT NULL,
    task_id uuid NOT NULL,
    generation bigint NOT NULL,
    state character varying(8) NOT NULL,
    error_code character varying(64),
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_generation_closure_receipt_check CHECK (((((state)::text = 'ACCEPTED'::text) AND (error_code IS NULL)) OR (((state)::text = 'REJECTED'::text) AND (error_code IS NOT NULL) AND ((error_code)::text = ANY ((ARRAY['CLOSURE_ALREADY_RECORDED'::character varying, 'CLOSURE_TASK_VERSION_CONFLICT'::character varying, 'CLOSURE_SOURCE_UNAVAILABLE'::character varying, 'CLOSURE_OPERATIONS_UNRESOLVED'::character varying, 'CLOSURE_CLOCK_UNAVAILABLE'::character varying])::text[]))))),
    CONSTRAINT enterprise_ai_generation_closure_receipt_state_check CHECK (((state)::text = ANY ((ARRAY['ACCEPTED'::character varying, 'REJECTED'::character varying])::text[])))
);


-- enterprise_ai_generation_control_receipt

CREATE TABLE public.enterprise_ai_generation_control_receipt (
    operation_id uuid NOT NULL,
    task_id uuid NOT NULL,
    task_version bigint NOT NULL,
    state character varying(16) NOT NULL,
    error_code character varying(64),
    http_status integer NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    generation bigint,
    CONSTRAINT enterprise_ai_generation_control_outcome CHECK (((((state)::text = 'PREPARED'::text) AND (error_code IS NULL) AND (http_status = 200) AND (generation IS NOT NULL) AND (generation > 0) AND (generation < '9223372036854775807'::bigint)) OR (((state)::text = 'REJECTED'::text) AND (generation IS NULL) AND (http_status = ANY (ARRAY[409, 503])) AND (error_code IS NOT NULL) AND ((error_code)::text = ANY ((ARRAY['RUNTIME_NOT_QUALIFIED'::character varying, 'RUNTIME_QUALIFICATION_UNAVAILABLE'::character varying, 'TASK_VERSION_CONFLICT'::character varying, 'TASK_NOT_READY'::character varying, 'GENERATION_ACTIVE'::character varying, 'MODEL_RESELECT_REQUIRED'::character varying, 'GENERATION_RECOVERY_UNAVAILABLE'::character varying, 'GENERATION_PREPARATION_UNAVAILABLE'::character varying, 'TASK_LIMITS_NOT_CONFIGURED'::character varying, 'TASK_COUNTERS_UNAVAILABLE'::character varying, 'TASK_PRIOR_EXECUTION_UNRESOLVED'::character varying, 'TASK_CALL_LIMIT_EXCEEDED'::character varying, 'TASK_FAILURE_LIMIT_EXCEEDED'::character varying, 'TASK_ACTIVE_TIME_LIMIT_EXCEEDED'::character varying])::text[]))))),
    CONSTRAINT enterprise_ai_generation_control_receipt_task_version_check CHECK ((task_version > 0))
);


-- enterprise_ai_generation_lifecycle_receipt

CREATE TABLE public.enterprise_ai_generation_lifecycle_receipt (
    operation_id uuid NOT NULL,
    state character varying(8) NOT NULL,
    error_code character varying(64),
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_generation_lifecycle_receipt_check CHECK (((((state)::text = 'ACCEPTED'::text) AND (error_code IS NULL)) OR (((state)::text = 'REJECTED'::text) AND (error_code IS NOT NULL) AND ((error_code)::text = ANY ((ARRAY['LIFECYCLE_SOURCE_UNAVAILABLE'::character varying, 'LIFECYCLE_ALREADY_RECORDED'::character varying])::text[]))))),
    CONSTRAINT enterprise_ai_generation_lifecycle_receipt_state_check CHECK (((state)::text = ANY ((ARRAY['ACCEPTED'::character varying, 'REJECTED'::character varying])::text[])))
);


-- enterprise_ai_generation_preparation

CREATE TABLE public.enterprise_ai_generation_preparation (
    operation_id uuid NOT NULL,
    task_id uuid NOT NULL,
    generation bigint NOT NULL,
    task_version bigint NOT NULL,
    binding_id uuid NOT NULL,
    lease_id uuid NOT NULL,
    credential_id uuid NOT NULL,
    delivery_id uuid NOT NULL,
    price_revision bigint NOT NULL,
    policy_epoch bigint NOT NULL,
    catalog_version bigint NOT NULL,
    capability_digest character(64) NOT NULL,
    limit_policy_ref character varying(128) NOT NULL,
    runtime_reference character varying(256),
    runtime_version bigint,
    runtime_enterprise_id uuid NOT NULL,
    runtime_actor_id bigint NOT NULL,
    runtime_auth_version bigint NOT NULL,
    runtime_session_ref uuid NOT NULL,
    runtime_execution_instance_id uuid NOT NULL,
    runtime_key_fingerprint character(64) NOT NULL,
    runtime_qualified_at timestamp with time zone,
    runtime_expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    admission_profile character varying(32) DEFAULT 'INDEPENDENT_RUNTIME_V1'::character varying NOT NULL,
    business_checked_at timestamp with time zone,
    predecessor_closure_operation_id uuid,
    execution_mode character varying(8) DEFAULT 'TURN'::character varying NOT NULL,
    CONSTRAINT enterprise_ai_generation_admission_profile CHECK (((((admission_profile)::text = 'INDEPENDENT_RUNTIME_V1'::text) AND (runtime_reference IS NOT NULL) AND (runtime_version IS NOT NULL) AND (runtime_qualified_at IS NOT NULL) AND (business_checked_at IS NULL)) OR (((admission_profile)::text = 'TRUSTED_MAIN_V1'::text) AND (runtime_reference IS NULL) AND (runtime_version IS NULL) AND (runtime_qualified_at IS NULL) AND (business_checked_at IS NOT NULL) AND (runtime_expires_at > business_checked_at)))),
    CONSTRAINT enterprise_ai_generation_predecessor CHECK ((((generation = 1) AND (predecessor_closure_operation_id IS NULL)) OR ((generation > 1) AND (predecessor_closure_operation_id IS NOT NULL)))),
    CONSTRAINT enterprise_ai_generation_preparat_runtime_key_fingerprint_check CHECK ((runtime_key_fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_generation_preparation_capability_digest_check CHECK ((capability_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_generation_preparation_catalog_version_check CHECK ((catalog_version > 0)),
    CONSTRAINT enterprise_ai_generation_preparation_check CHECK ((runtime_expires_at > runtime_qualified_at)),
    CONSTRAINT enterprise_ai_generation_preparation_execution_mode_check CHECK (((execution_mode)::text = ANY ((ARRAY['TURN'::character varying, 'GOAL'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_generation_preparation_generation_check CHECK (((generation > 0) AND (generation < '9223372036854775807'::bigint))),
    CONSTRAINT enterprise_ai_generation_preparation_policy_epoch_check CHECK ((policy_epoch > 0)),
    CONSTRAINT enterprise_ai_generation_preparation_price_revision_check CHECK ((price_revision > 0)),
    CONSTRAINT enterprise_ai_generation_preparation_runtime_reference_check CHECK ((((length((runtime_reference)::text) >= 1) AND (length((runtime_reference)::text) <= 256)) AND ((runtime_reference)::text ~ '^[A-Za-z0-9._:/-]+$'::text))),
    CONSTRAINT enterprise_ai_generation_preparation_runtime_version_check CHECK ((runtime_version > 0)),
    CONSTRAINT enterprise_ai_generation_preparation_task_version_check CHECK ((task_version > 1))
);


-- enterprise_ai_goal_turn_activation

CREATE TABLE public.enterprise_ai_goal_turn_activation (
    task_id uuid NOT NULL,
    generation bigint NOT NULL,
    native_thread_id character varying(128) NOT NULL,
    native_turn_id character varying(128) NOT NULL,
    hold_id uuid NOT NULL,
    confirmation_hash character varying(64) NOT NULL,
    activated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_goal_turn_activation_confirmation_hash_check CHECK (((confirmation_hash)::text ~ '^[0-9a-f]{64}$'::text))
);


-- enterprise_ai_impact_item

CREATE TABLE public.enterprise_ai_impact_item (
    preview_id uuid NOT NULL,
    ordinal integer NOT NULL,
    item_type character varying(24) NOT NULL,
    item jsonb NOT NULL,
    CONSTRAINT enterprise_ai_impact_item_item_check CHECK ((jsonb_typeof(item) = 'object'::text)),
    CONSTRAINT enterprise_ai_impact_item_ordinal_check CHECK ((ordinal >= 0))
);


-- enterprise_ai_impact_preview

CREATE TABLE public.enterprise_ai_impact_preview (
    id uuid NOT NULL,
    actor_id bigint NOT NULL,
    action character varying(32) NOT NULL,
    target_id character varying(128) NOT NULL,
    action_digest character(64) NOT NULL,
    request jsonb NOT NULL,
    versions jsonb NOT NULL,
    snapshot jsonb NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT enterprise_ai_impact_preview_check CHECK ((expires_at > created_at)),
    CONSTRAINT enterprise_ai_impact_preview_request_check CHECK ((jsonb_typeof(request) = 'object'::text)),
    CONSTRAINT enterprise_ai_impact_preview_snapshot_check CHECK ((jsonb_typeof(snapshot) = 'object'::text)),
    CONSTRAINT enterprise_ai_impact_preview_versions_check CHECK ((jsonb_typeof(versions) = 'object'::text))
);


-- enterprise_ai_integration_outbox

CREATE TABLE public.enterprise_ai_integration_outbox (
    id uuid NOT NULL,
    operation_id uuid NOT NULL,
    aggregate_version bigint NOT NULL,
    claimed_operation_version bigint,
    event_type character varying(16) NOT NULL,
    state character varying(16) DEFAULT 'PENDING'::character varying NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    lease_until timestamp with time zone,
    worker_id uuid,
    fence bigint DEFAULT 0 NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    CONSTRAINT enterprise_ai_integration_outbox_aggregate_version_check CHECK ((aggregate_version > 0)),
    CONSTRAINT enterprise_ai_integration_outbox_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT enterprise_ai_integration_outbox_check CHECK (((((state)::text = 'CLAIMED'::text) AND (worker_id IS NOT NULL) AND (lease_until IS NOT NULL)) OR ((state)::text <> 'CLAIMED'::text))),
    CONSTRAINT enterprise_ai_integration_outbox_event_type_check CHECK (((event_type)::text = ANY ((ARRAY['EXECUTE'::character varying, 'RECONCILE'::character varying, 'RETRY'::character varying, 'CLEANUP'::character varying, 'CANCEL'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_integration_outbox_fence_check CHECK ((fence >= 0)),
    CONSTRAINT enterprise_ai_integration_outbox_state_check CHECK (((state)::text = ANY ((ARRAY['PENDING'::character varying, 'CLAIMED'::character varying, 'DONE'::character varying])::text[])))
);


-- enterprise_ai_model

CREATE TABLE public.enterprise_ai_model (
    id bigint NOT NULL,
    alias character varying(64) NOT NULL,
    display_name character varying(80) NOT NULL,
    description character varying(500) DEFAULT ''::character varying NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    disable_epoch bigint DEFAULT 0 NOT NULL,
    next_revision bigint DEFAULT 1 NOT NULL,
    next_price_revision bigint DEFAULT 1 NOT NULL,
    active_revision bigint,
    active_price_revision bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT enterprise_ai_model_alias_check CHECK (((alias)::text ~ '^[a-z][a-z0-9-]{0,63}$'::text)),
    CONSTRAINT enterprise_ai_model_check CHECK ((((active_revision IS NULL) AND (active_price_revision IS NULL)) OR ((active_revision IS NOT NULL) AND (active_price_revision IS NOT NULL)))),
    CONSTRAINT enterprise_ai_model_check1 CHECK (((NOT enabled) OR (active_revision IS NOT NULL))),
    CONSTRAINT enterprise_ai_model_disable_epoch_check CHECK ((disable_epoch >= 0)),
    CONSTRAINT enterprise_ai_model_display_name_check CHECK ((length((display_name)::text) > 0)),
    CONSTRAINT enterprise_ai_model_id_check CHECK ((id > 0)),
    CONSTRAINT enterprise_ai_model_next_price_revision_check CHECK ((next_price_revision > 0)),
    CONSTRAINT enterprise_ai_model_next_revision_check CHECK ((next_revision > 0)),
    CONSTRAINT enterprise_ai_model_version_check CHECK ((version > 0))
);


-- enterprise_ai_model_default

CREATE TABLE public.enterprise_ai_model_default (
    instance_id smallint NOT NULL,
    model_id bigint,
    version bigint DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT enterprise_ai_model_default_version_check CHECK ((version > 0))
);


-- enterprise_ai_model_grant

CREATE TABLE public.enterprise_ai_model_grant (
    subject_type character varying(16) NOT NULL,
    subject_id bigint NOT NULL,
    allow_mode character varying(16) NOT NULL,
    version bigint NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT enterprise_ai_model_grant_allow_mode_check CHECK (((allow_mode)::text = ANY ((ARRAY['EXPLICIT'::character varying, 'INHERIT'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_model_grant_check CHECK ((((subject_type)::text <> 'ENTERPRISE'::text) OR ((subject_id = 1) AND ((allow_mode)::text = 'EXPLICIT'::text)))),
    CONSTRAINT enterprise_ai_model_grant_subject_id_check CHECK ((subject_id > 0)),
    CONSTRAINT enterprise_ai_model_grant_subject_type_check CHECK (((subject_type)::text = ANY ((ARRAY['ENTERPRISE'::character varying, 'DEPARTMENT'::character varying, 'USER'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_model_grant_version_check CHECK ((version > 0))
);


-- enterprise_ai_model_grant_item

CREATE TABLE public.enterprise_ai_model_grant_item (
    subject_type character varying(16) NOT NULL,
    subject_id bigint NOT NULL,
    model_id bigint NOT NULL,
    permission character varying(8) NOT NULL,
    CONSTRAINT enterprise_ai_model_grant_item_permission_check CHECK (((permission)::text = ANY ((ARRAY['ALLOW'::character varying, 'DENY'::character varying])::text[])))
);


-- enterprise_ai_model_revision

CREATE TABLE public.enterprise_ai_model_revision (
    model_id bigint NOT NULL,
    revision bigint NOT NULL,
    provider_id bigint NOT NULL,
    provider_config_version bigint NOT NULL,
    config_digest character(64) NOT NULL,
    snapshot jsonb NOT NULL,
    retired_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT enterprise_ai_model_revision_revision_check CHECK ((revision > 0)),
    CONSTRAINT enterprise_ai_model_revision_snapshot_check CHECK ((jsonb_typeof(snapshot) = 'object'::text))
);


-- enterprise_ai_native_authentication_failure

CREATE TABLE public.enterprise_ai_native_authentication_failure (
    task_id uuid NOT NULL,
    generation bigint NOT NULL,
    hold_id uuid NOT NULL,
    service_id character varying(64) NOT NULL,
    gateway_id character varying(64) NOT NULL,
    native_thread_id character varying(128) NOT NULL,
    native_turn_id character varying(128) NOT NULL,
    detected_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


-- enterprise_ai_native_budget_control

CREATE TABLE public.enterprise_ai_native_budget_control (
    subject_ref uuid NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    operation_id uuid,
    CONSTRAINT enterprise_ai_native_budget_control_version_check CHECK ((version > 0))
);


-- enterprise_ai_native_budget_intent

CREATE TABLE public.enterprise_ai_native_budget_intent (
    operation_id uuid NOT NULL,
    origin_command_id character varying(128) NOT NULL,
    actor_id bigint NOT NULL,
    preview_id uuid NOT NULL,
    subject_ref uuid NOT NULL,
    expected_version bigint NOT NULL,
    organization_version bigint NOT NULL,
    business_versions jsonb NOT NULL,
    budget_action character varying(8) NOT NULL,
    amount numeric(38,18),
    version bigint DEFAULT 1 NOT NULL,
    send_state character varying(16) DEFAULT 'NOT_STARTED'::character varying NOT NULL,
    send_claim uuid,
    sender_event_id uuid,
    sender_worker_id uuid,
    sender_fence bigint,
    sender_operation_version bigint,
    sender_command_id character varying(128),
    sender_actor_id bigint,
    sender_auth_version bigint,
    sender_session_ref uuid,
    baseline jsonb,
    claimed_at timestamp with time zone,
    write_ack_at timestamp with time zone,
    observed_at timestamp with time zone,
    checked_at timestamp with time zone,
    last_check_state character varying(8) DEFAULT 'UNKNOWN'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_budget_intent_actor_id_check CHECK ((actor_id > 0)),
    CONSTRAINT enterprise_ai_native_budget_intent_budget_action_check CHECK (((budget_action)::text = ANY ((ARRAY['LIMIT'::character varying, 'REMOVE'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_budget_intent_business_versions_check CHECK ((jsonb_typeof(business_versions) = 'array'::text)),
    CONSTRAINT enterprise_ai_native_budget_intent_check CHECK (((((budget_action)::text = 'LIMIT'::text) AND (amount IS NOT NULL) AND (amount > (0)::numeric)) OR (((budget_action)::text = 'REMOVE'::text) AND (amount IS NULL)))),
    CONSTRAINT enterprise_ai_native_budget_intent_check1 CHECK (((((send_state)::text = 'NOT_STARTED'::text) AND (send_claim IS NULL) AND (sender_event_id IS NULL) AND (sender_worker_id IS NULL) AND (sender_fence IS NULL) AND (sender_operation_version IS NULL) AND (sender_command_id IS NULL) AND (sender_actor_id IS NULL) AND (sender_auth_version IS NULL) AND (sender_session_ref IS NULL) AND (baseline IS NULL) AND (claimed_at IS NULL) AND (write_ack_at IS NULL) AND (observed_at IS NULL) AND (checked_at IS NULL) AND ((last_check_state)::text = 'UNKNOWN'::text)) OR (((send_state)::text = 'SEND_CLAIMED'::text) AND (send_claim IS NOT NULL) AND (sender_event_id IS NOT NULL) AND (sender_worker_id IS NOT NULL) AND (sender_fence > 0) AND (sender_operation_version > 0) AND (sender_command_id IS NOT NULL) AND (sender_actor_id > 0) AND (sender_auth_version > 0) AND (sender_session_ref IS NOT NULL) AND (claimed_at IS NOT NULL) AND (jsonb_typeof(baseline) = 'object'::text)))),
    CONSTRAINT enterprise_ai_native_budget_intent_check2 CHECK (((write_ack_at IS NULL) OR (write_ack_at >= claimed_at))),
    CONSTRAINT enterprise_ai_native_budget_intent_check3 CHECK (((observed_at IS NULL) OR (observed_at >= claimed_at))),
    CONSTRAINT enterprise_ai_native_budget_intent_check4 CHECK (((checked_at IS NULL) OR (checked_at >= claimed_at))),
    CONSTRAINT enterprise_ai_native_budget_intent_check5 CHECK ((((last_check_state)::text <> 'MATCHED'::text) OR (observed_at IS NOT NULL))),
    CONSTRAINT enterprise_ai_native_budget_intent_expected_version_check CHECK ((expected_version > 0)),
    CONSTRAINT enterprise_ai_native_budget_intent_last_check_state_check CHECK (((last_check_state)::text = ANY ((ARRAY['UNKNOWN'::character varying, 'MATCHED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_budget_intent_organization_version_check CHECK ((organization_version > 0)),
    CONSTRAINT enterprise_ai_native_budget_intent_send_state_check CHECK (((send_state)::text = ANY ((ARRAY['NOT_STARTED'::character varying, 'SEND_CLAIMED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_budget_intent_version_check CHECK ((version > 0))
);


-- enterprise_ai_native_credential

CREATE TABLE public.enterprise_ai_native_credential (
    id uuid NOT NULL,
    binding_id uuid NOT NULL,
    lease_id uuid NOT NULL,
    task_id uuid NOT NULL,
    generation bigint NOT NULL,
    session_ref uuid NOT NULL,
    execution_instance_id uuid NOT NULL,
    route character varying(80) NOT NULL,
    protocol character varying(16) NOT NULL,
    key_alias character varying(64) NOT NULL,
    delivery_id uuid NOT NULL,
    state character varying(16) DEFAULT 'ISSUING'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    send_started_at timestamp with time zone,
    native_fingerprint character(64),
    native_expires_at timestamp with time zone,
    cleanup_state character varying(16) DEFAULT 'NOT_REQUESTED'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    contract_version character varying(32) DEFAULT 'LITELLM_NATIVE_V1'::character varying NOT NULL,
    native_user_id bigint,
    native_model_id bigint,
    native_model_revision bigint,
    native_price_revision bigint,
    native_binding jsonb,
    CONSTRAINT enterprise_ai_execution_key_contract CHECK (native_user_id>0 and native_model_id>0 and native_model_revision>0 and native_price_revision>0 and native_user_id is not null and native_model_id is not null and native_model_revision is not null and native_price_revision is not null and native_binding is not null and jsonb_typeof(native_binding)='object' and route='dw-model-'||native_model_id||'-r'||native_model_revision||'-p'||native_price_revision),
    CONSTRAINT enterprise_ai_native_credential_check CHECK (((key_alias)::text = ('dw-credential-'::text || (id)::text))),
    CONSTRAINT enterprise_ai_native_credential_check1 CHECK (((native_fingerprint IS NULL) = (native_expires_at IS NULL))),
    CONSTRAINT enterprise_ai_native_credential_check2 CHECK ((((state)::text <> 'ACTIVE'::text) OR ((send_started_at IS NOT NULL) AND (native_expires_at <= (send_started_at + '00:05:10'::interval))))),
    CONSTRAINT enterprise_ai_native_credential_check3 CHECK ((((state)::text <> 'ISSUING'::text) OR ((send_started_at IS NULL) AND (native_fingerprint IS NULL) AND ((cleanup_state)::text = 'NOT_REQUESTED'::text)))),
    CONSTRAINT enterprise_ai_native_credential_check4 CHECK ((((state)::text <> 'ISSUE_UNKNOWN'::text) OR (send_started_at IS NOT NULL))),
    CONSTRAINT enterprise_ai_native_credential_check5 CHECK ((((state)::text <> 'ACTIVE'::text) OR ((native_fingerprint IS NOT NULL) AND ((cleanup_state)::text = 'NOT_REQUESTED'::text)))),
    CONSTRAINT enterprise_ai_native_credential_check6 CHECK ((((state)::text <> ALL ((ARRAY['REVOKED'::character varying, 'EXPIRED'::character varying])::text[])) OR ((cleanup_state)::text = ANY ((ARRAY['PENDING'::character varying, 'CONFIRMED'::character varying])::text[])))),
    CONSTRAINT enterprise_ai_native_credential_cleanup_state_check CHECK (((cleanup_state)::text = ANY ((ARRAY['NOT_REQUESTED'::character varying, 'PENDING'::character varying, 'CONFIRMED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_credential_contract_version_check CHECK (contract_version='LITELLM_NATIVE_V1'),
    CONSTRAINT enterprise_ai_native_credential_native_fingerprint_check CHECK ((native_fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_credential_protocol_check CHECK (((protocol)::text = ANY ((ARRAY['RESPONSES'::character varying, 'CHAT'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_credential_state_check CHECK (((state)::text = ANY ((ARRAY['ISSUING'::character varying, 'ISSUE_UNKNOWN'::character varying, 'ACTIVE'::character varying, 'REVOKED'::character varying, 'EXPIRED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_credential_version_check CHECK ((version > 0))
);


-- enterprise_ai_native_credential_authentication_failure

CREATE TABLE public.enterprise_ai_native_credential_authentication_failure (
    task_id uuid NOT NULL,
    generation bigint NOT NULL,
    credential_id uuid NOT NULL,
    service_id character varying(64) NOT NULL,
    gateway_id character varying(64) NOT NULL,
    detected_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


-- enterprise_ai_native_credential_event

CREATE TABLE public.enterprise_ai_native_credential_event (
    credential_id uuid NOT NULL,
    version bigint NOT NULL,
    state character varying(16) NOT NULL,
    cleanup_state character varying(16) NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


-- enterprise_ai_native_credential_gateway

CREATE TABLE public.enterprise_ai_native_credential_gateway (
    credential_id uuid NOT NULL,
    service_id character varying(64) NOT NULL,
    gateway_id character varying(64) NOT NULL,
    admin_origin character varying(2048) NOT NULL,
    admin_certificate_fingerprint character(64) NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_credent_admin_certificate_fingerprin_check CHECK ((admin_certificate_fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_credential_gateway_admin_origin_check CHECK (((admin_origin)::text ~ '^https://'::text))
);


-- enterprise_ai_native_credential_reference_fence

CREATE TABLE public.enterprise_ai_native_credential_reference_fence (
    provider_id bigint NOT NULL,
    credential_version bigint NOT NULL,
    operation_id uuid NOT NULL,
    reason character varying(32) NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_credential_reference_fence_reason_check CHECK (((reason)::text = 'CANCELLED_ORIGIN'::text))
);


-- enterprise_ai_native_delivery

CREATE TABLE public.enterprise_ai_native_delivery (
    id uuid NOT NULL,
    credential_id uuid NOT NULL,
    session_ref uuid NOT NULL,
    execution_instance_id uuid NOT NULL,
    ciphertext_hash character(64) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    state character varying(16) DEFAULT 'AVAILABLE'::character varying NOT NULL,
    claim_nonce uuid,
    claim_started_at timestamp with time zone,
    claimed_at timestamp with time zone,
    version bigint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_delivery_check CHECK (((expires_at > created_at) AND (expires_at <= (created_at + '00:00:30'::interval)))),
    CONSTRAINT enterprise_ai_native_delivery_check1 CHECK (((claim_nonce IS NULL) = (claim_started_at IS NULL))),
    CONSTRAINT enterprise_ai_native_delivery_check2 CHECK ((((state)::text <> ALL ((ARRAY['CLAIMING'::character varying, 'CLAIMED'::character varying])::text[])) OR (claim_nonce IS NOT NULL))),
    CONSTRAINT enterprise_ai_native_delivery_check3 CHECK ((((state)::text <> 'CLAIMED'::text) OR (claimed_at IS NOT NULL))),
    CONSTRAINT enterprise_ai_native_delivery_check4 CHECK (((claimed_at IS NULL) OR ((state)::text = ANY ((ARRAY['CLAIMED'::character varying, 'INVALIDATED'::character varying])::text[])))),
    CONSTRAINT enterprise_ai_native_delivery_ciphertext_hash_check CHECK ((ciphertext_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_delivery_state_check CHECK (((state)::text = ANY ((ARRAY['AVAILABLE'::character varying, 'CLAIMING'::character varying, 'CLAIMED'::character varying, 'INVALIDATED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_delivery_version_check CHECK ((version > 0))
);


-- enterprise_ai_native_delivery_event

CREATE TABLE public.enterprise_ai_native_delivery_event (
    delivery_id uuid NOT NULL,
    version bigint NOT NULL,
    state character varying(16) NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


-- enterprise_ai_native_fleet_observation

CREATE TABLE public.enterprise_ai_native_fleet_observation (
    capture_id uuid NOT NULL,
    enterprise_id uuid NOT NULL,
    environment character varying(128) NOT NULL,
    manifest_revision bigint NOT NULL,
    manifest_sha256 character varying(64) NOT NULL,
    trust_sha256 character varying(64) NOT NULL,
    collector_id character varying(64) NOT NULL,
    public_key_sha256 character varying(64) NOT NULL,
    snapshot_sha256 character varying(64) NOT NULL,
    signature bytea NOT NULL,
    snapshot_bytes bytea NOT NULL,
    scope character varying(32) NOT NULL,
    observation_complete boolean NOT NULL,
    started_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone NOT NULL,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    usable_until timestamp with time zone NOT NULL,
    host_ids uuid[] NOT NULL,
    CONSTRAINT enterprise_ai_native_fleet_observation_check CHECK (((started_at <= finished_at) AND (finished_at < usable_until) AND (usable_until <= (finished_at + '00:05:00'::interval)))),
    CONSTRAINT enterprise_ai_native_fleet_observation_collector_id_check CHECK (((collector_id)::text ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'::text)),
    CONSTRAINT enterprise_ai_native_fleet_observation_host_ids_check CHECK ((((cardinality(host_ids) >= 1) AND (cardinality(host_ids) <= 64)) AND (array_position(host_ids, NULL::uuid) IS NULL))),
    CONSTRAINT enterprise_ai_native_fleet_observation_manifest_revision_check CHECK ((manifest_revision > 0)),
    CONSTRAINT enterprise_ai_native_fleet_observation_manifest_sha256_check CHECK (((manifest_sha256)::text ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_fleet_observation_public_key_sha256_check CHECK (((public_key_sha256)::text ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_fleet_observation_scope_check CHECK (((scope)::text = ANY ((ARRAY['CONTAINER_METADATA_ONLY'::character varying, 'HOST_CONTAINER_METADATA_ONLY'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_fleet_observation_signature_check CHECK ((octet_length(signature) = 64)),
    CONSTRAINT enterprise_ai_native_fleet_observation_snapshot_bytes_check CHECK (((octet_length(snapshot_bytes) >= 1) AND (octet_length(snapshot_bytes) <= 16777216))),
    CONSTRAINT enterprise_ai_native_fleet_observation_snapshot_sha256_check CHECK (((snapshot_sha256)::text ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_fleet_observation_trust_sha256_check CHECK (((trust_sha256)::text ~ '^[a-f0-9]{64}$'::text))
);


-- enterprise_ai_native_host_pid_map

CREATE TABLE public.enterprise_ai_native_host_pid_map (
    capture_id uuid NOT NULL,
    source_census_id uuid NOT NULL,
    enterprise_id uuid NOT NULL,
    environment character varying(128) NOT NULL,
    manifest_sha256 character varying(64) NOT NULL,
    trust_sha256 character varying(64) NOT NULL,
    collector_id character varying(64) NOT NULL,
    public_key_sha256 character varying(64) NOT NULL,
    host_id uuid NOT NULL,
    source_snapshot_sha256 character varying(64) NOT NULL,
    source_census_sha256 character varying(64) NOT NULL,
    pid_map_sha256 character varying(64) NOT NULL,
    signature bytea NOT NULL,
    pid_map_bytes bytea NOT NULL,
    scope character varying(48) NOT NULL,
    started_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone NOT NULL,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    usable_until timestamp with time zone NOT NULL,
    CONSTRAINT enterprise_ai_native_host_pid_map_check CHECK (((started_at <= finished_at) AND (finished_at < usable_until) AND (usable_until <= (finished_at + '00:05:00'::interval)))),
    CONSTRAINT enterprise_ai_native_host_pid_map_collector_id_check CHECK (((collector_id)::text ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'::text)),
    CONSTRAINT enterprise_ai_native_host_pid_map_manifest_sha256_check CHECK (((manifest_sha256)::text ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_host_pid_map_pid_map_bytes_check CHECK (((octet_length(pid_map_bytes) >= 1) AND (octet_length(pid_map_bytes) <= 16777216))),
    CONSTRAINT enterprise_ai_native_host_pid_map_pid_map_sha256_check CHECK (((pid_map_sha256)::text ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_host_pid_map_public_key_sha256_check CHECK (((public_key_sha256)::text ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_host_pid_map_scope_check CHECK (((scope)::text = 'HOST_LOCAL_PROCFS_METADATA_ONLY'::text)),
    CONSTRAINT enterprise_ai_native_host_pid_map_signature_check CHECK ((octet_length(signature) = 64)),
    CONSTRAINT enterprise_ai_native_host_pid_map_source_census_sha256_check CHECK (((source_census_sha256)::text ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_host_pid_map_source_snapshot_sha256_check CHECK (((source_snapshot_sha256)::text ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_host_pid_map_trust_sha256_check CHECK (((trust_sha256)::text ~ '^[a-f0-9]{64}$'::text))
);


-- enterprise_ai_native_model_check_call_claim

CREATE TABLE public.enterprise_ai_native_model_check_call_claim (
    id uuid NOT NULL,
    operation_id uuid NOT NULL,
    case_id character varying(64) NOT NULL,
    logical_request_id uuid NOT NULL,
    native_thread_id character varying(128) NOT NULL,
    native_turn_id character varying(128) NOT NULL,
    authenticated_key_fingerprint character(64) NOT NULL,
    request_digest character(64) NOT NULL,
    ordinal integer NOT NULL,
    claimed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_c_authenticated_key_fingerprin_check CHECK ((authenticated_key_fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_call_cl_native_thread_id_check CHECK (((native_thread_id)::text ~ '^[A-Za-z0-9._:-]{1,128}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_call_clai_native_turn_id_check CHECK (((native_turn_id)::text ~ '^[A-Za-z0-9._:-]{1,128}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_call_clai_request_digest_check CHECK ((request_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_call_claim_case_id_check CHECK (((case_id)::text ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_call_claim_ordinal_check CHECK (((ordinal >= 1) AND (ordinal <= 32)))
);


-- enterprise_ai_native_model_check_case_confirmation

CREATE TABLE public.enterprise_ai_native_model_check_case_confirmation (
    id uuid NOT NULL,
    operation_id uuid NOT NULL,
    case_id character varying(64) NOT NULL,
    hold_id uuid NOT NULL,
    execution_instance_id uuid NOT NULL,
    session_ref uuid NOT NULL,
    actor_id bigint NOT NULL,
    actor_auth_version bigint NOT NULL,
    signature_hash character(64) NOT NULL,
    confirmed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_check_case_conf_signature_hash_check CHECK ((signature_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_case_confirmatio_case_id_check CHECK (((case_id)::text = ANY ((ARRAY['connection'::character varying, 'chinese'::character varying, 'tools_request'::character varying, 'tools_result'::character varying, 'multi_turn_first'::character varying, 'multi_turn_second'::character varying, 'streaming'::character varying])::text[])))
);


-- enterprise_ai_native_model_check_intent

CREATE TABLE public.enterprise_ai_native_model_check_intent (
    operation_id uuid NOT NULL,
    check_id uuid NOT NULL,
    origin_command_id character varying(128) NOT NULL,
    actor_id bigint NOT NULL,
    model_id bigint NOT NULL,
    model_revision bigint NOT NULL,
    price_revision bigint NOT NULL,
    expected_model_version bigint NOT NULL,
    deployment_id uuid NOT NULL,
    config_digest character(64) NOT NULL,
    effective_cost_digest character(64) NOT NULL,
    suite_id character varying(64) NOT NULL,
    suite_version character varying(64) NOT NULL,
    diagnostic_organization_id character varying(128) NOT NULL,
    diagnostic_user_id character varying(128) NOT NULL,
    diagnostic_team_id character varying(128) NOT NULL,
    ancestry_tags jsonb NOT NULL,
    organization_version bigint NOT NULL,
    policy_epoch bigint NOT NULL,
    max_calls integer NOT NULL,
    max_budget numeric NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    diagnostic_protocol character varying(16) NOT NULL,
    diagnostic_source_sha256 character(64),
    diagnostic_budget_path_sha256 character(64),
    CONSTRAINT enterprise_ai_native_model_c_diagnostic_budget_path_sha25_check CHECK ((diagnostic_budget_path_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_che_diagnostic_organization_id_check CHECK (((diagnostic_organization_id)::text ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_diagnostic_source_sha256_check CHECK ((diagnostic_source_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_i_expected_model_version_check CHECK ((expected_model_version > 0)),
    CONSTRAINT enterprise_ai_native_model_check_in_effective_cost_digest_check CHECK ((effective_cost_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_int_organization_version_check CHECK ((organization_version > 0)),
    CONSTRAINT enterprise_ai_native_model_check_inten_diagnostic_team_id_check CHECK (((diagnostic_team_id)::text ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_inten_diagnostic_user_id_check CHECK (((diagnostic_user_id)::text ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_intent_actor_id_check CHECK ((actor_id > 0)),
    CONSTRAINT enterprise_ai_native_model_check_intent_ancestry_tags_check CHECK (((jsonb_typeof(ancestry_tags) = 'array'::text) AND ((jsonb_array_length(ancestry_tags) >= 1) AND (jsonb_array_length(ancestry_tags) <= 64)))),
    CONSTRAINT enterprise_ai_native_model_check_intent_config_digest_check CHECK ((config_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_intent_max_budget_check CHECK (((max_budget > (0)::numeric) AND (max_budget < (1000000)::numeric) AND ((scale(max_budget) >= 0) AND (scale(max_budget) <= 2)))),
    CONSTRAINT enterprise_ai_native_model_check_intent_max_calls_check CHECK (((max_calls >= 1) AND (max_calls <= 32))),
    CONSTRAINT enterprise_ai_native_model_check_intent_policy_epoch_check CHECK ((policy_epoch > 0)),
    CONSTRAINT enterprise_ai_native_model_check_intent_suite_id_check CHECK (((suite_id)::text ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_intent_suite_version_check CHECK (((suite_version)::text ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_protocol CHECK (((diagnostic_protocol)::text = ANY ((ARRAY['CHAT'::character varying, 'RESPONSES'::character varying])::text[])))
);


-- enterprise_ai_native_model_check_key_ack

CREATE TABLE public.enterprise_ai_native_model_check_key_ack (
    operation_id uuid NOT NULL,
    send_claim uuid NOT NULL,
    fingerprint character(64) NOT NULL,
    native_expires_at timestamp with time zone NOT NULL,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_check_key_ack_fingerprint_check CHECK ((fingerprint ~ '^[0-9a-f]{64}$'::text))
);


-- enterprise_ai_native_model_check_key_claim

CREATE TABLE public.enterprise_ai_native_model_check_key_claim (
    operation_id uuid NOT NULL,
    send_claim uuid NOT NULL,
    sender_event_id uuid NOT NULL,
    sender_worker_id uuid NOT NULL,
    sender_fence bigint NOT NULL,
    sender_operation_version bigint NOT NULL,
    sender_command_id character varying(128) NOT NULL,
    sender_actor_id bigint NOT NULL,
    sender_auth_version bigint NOT NULL,
    sender_session_ref uuid NOT NULL,
    claimed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_check_key__sender_auth_version_check CHECK ((sender_auth_version > 0)),
    CONSTRAINT enterprise_ai_native_model_check_key_clai_sender_actor_id_check CHECK ((sender_actor_id > 0)),
    CONSTRAINT enterprise_ai_native_model_check_key_claim_sender_fence_check CHECK ((sender_fence > 0)),
    CONSTRAINT enterprise_ai_native_model_check_sender_operation_version_check CHECK ((sender_operation_version > 0))
);


-- enterprise_ai_native_model_check_key_cleanup_claim

CREATE TABLE public.enterprise_ai_native_model_check_key_cleanup_claim (
    operation_id uuid NOT NULL,
    delete_claim uuid NOT NULL,
    expected_fingerprint character(64) NOT NULL,
    actor_id bigint NOT NULL,
    actor_auth_version bigint NOT NULL,
    actor_session_ref uuid NOT NULL,
    claimed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_check_key_c_actor_auth_version_check CHECK ((actor_auth_version > 0)),
    CONSTRAINT enterprise_ai_native_model_check_key_cleanup_cla_actor_id_check CHECK ((actor_id > 0)),
    CONSTRAINT enterprise_ai_native_model_check_key_expected_fingerprint_check CHECK ((expected_fingerprint ~ '^[0-9a-f]{64}$'::text))
);


-- enterprise_ai_native_model_check_key_delivery

CREATE TABLE public.enterprise_ai_native_model_check_key_delivery (
    operation_id uuid NOT NULL,
    check_id uuid NOT NULL,
    fingerprint character(64) NOT NULL,
    ciphertext_hash character(64) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    published_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    state character varying(12) NOT NULL,
    session_ref uuid,
    execution_instance_id uuid,
    claim_nonce uuid,
    claim_started_at timestamp with time zone,
    consumed_at timestamp with time zone,
    CONSTRAINT enterprise_ai_native_model_check_key_deli_ciphertext_hash_check CHECK ((ciphertext_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_key_delivery_check CHECK (((((state)::text = 'AVAILABLE'::text) AND (session_ref IS NULL) AND (execution_instance_id IS NULL) AND (claim_nonce IS NULL) AND (claim_started_at IS NULL) AND (consumed_at IS NULL)) OR (((state)::text = 'CLAIMING'::text) AND (session_ref IS NOT NULL) AND (execution_instance_id IS NOT NULL) AND (claim_nonce IS NOT NULL) AND (claim_started_at IS NOT NULL) AND (consumed_at IS NULL)) OR (((state)::text = 'CLAIMED'::text) AND (session_ref IS NOT NULL) AND (execution_instance_id IS NOT NULL) AND (claim_nonce IS NOT NULL) AND (claim_started_at IS NOT NULL) AND (consumed_at IS NOT NULL)))),
    CONSTRAINT enterprise_ai_native_model_check_key_delivery_check1 CHECK (((expires_at > published_at) AND (expires_at <= (published_at + '00:00:30'::interval)))),
    CONSTRAINT enterprise_ai_native_model_check_key_delivery_fingerprint_check CHECK ((fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_key_delivery_state_check CHECK (((state)::text = ANY ((ARRAY['AVAILABLE'::character varying, 'CLAIMING'::character varying, 'CLAIMED'::character varying])::text[])))
);


-- enterprise_ai_native_model_check_key_observation

CREATE TABLE public.enterprise_ai_native_model_check_key_observation (
    id uuid NOT NULL,
    operation_id uuid NOT NULL,
    visibility character varying(16) NOT NULL,
    fingerprint character(64),
    native_expires_at timestamp with time zone,
    native_spend numeric,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_check_key_observa_native_spend_check CHECK ((native_spend >= (0)::numeric)),
    CONSTRAINT enterprise_ai_native_model_check_key_observat_fingerprint_check CHECK ((fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_key_observati_visibility_check CHECK (((visibility)::text = ANY ((ARRAY['PRESENT'::character varying, 'MISSING'::character varying, 'UNKNOWN'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_model_check_key_observation_check CHECK (((((visibility)::text = 'PRESENT'::text) AND (fingerprint IS NOT NULL) AND (native_expires_at IS NOT NULL) AND (native_spend IS NOT NULL)) OR (((visibility)::text <> 'PRESENT'::text) AND (fingerprint IS NULL) AND (native_expires_at IS NULL) AND (native_spend IS NULL))))
);


-- enterprise_ai_native_model_check_request_hold

CREATE TABLE public.enterprise_ai_native_model_check_request_hold (
    id uuid NOT NULL,
    operation_id uuid NOT NULL,
    service_id character varying(64) NOT NULL,
    gateway_id character varying(64) NOT NULL,
    logical_request_id uuid NOT NULL,
    authenticated_key_fingerprint character(64) NOT NULL,
    native_thread_id character varying(128) NOT NULL,
    native_turn_id character varying(128) NOT NULL,
    request_digest character(64) NOT NULL,
    observed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    expires_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_c_authenticated_key_fingerpri_check1 CHECK ((authenticated_key_fingerprint ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_request_h_native_turn_id_check CHECK (((native_turn_id)::text ~ '^[A-Za-z0-9._:-]{1,128}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_request_h_request_digest_check CHECK ((request_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_check_request_hold_check CHECK (((expires_at > observed_at) AND (expires_at <= (observed_at + '00:00:10'::interval)))),
    CONSTRAINT enterprise_ai_native_model_check_request_native_thread_id_check CHECK (((native_thread_id)::text ~ '^[A-Za-z0-9._:-]{1,128}$'::text))
);


-- enterprise_ai_native_model_cost_sample

CREATE TABLE public.enterprise_ai_native_model_cost_sample (
    id uuid NOT NULL,
    operation_id uuid NOT NULL,
    model_id bigint NOT NULL,
    model_revision bigint NOT NULL,
    price_revision bigint NOT NULL,
    deployment_id uuid NOT NULL,
    catalog_revision character(40) NOT NULL,
    catalog_sha256 character(64) NOT NULL,
    catalog_loaded_at timestamp with time zone NOT NULL,
    declared_cost_digest character(64) NOT NULL,
    pricing_digest character(64) NOT NULL,
    snapshot jsonb NOT NULL,
    observed_at timestamp with time zone NOT NULL,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_cost_samp_declared_cost_digest_check CHECK ((declared_cost_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_cost_sample_catalog_revision_check CHECK ((catalog_revision = 'bf7f1db7a318fcb4199629d56af05e35f913af3d'::bpchar)),
    CONSTRAINT enterprise_ai_native_model_cost_sample_catalog_sha256_check CHECK ((catalog_sha256 = '9142d8a7a80cfd3f32aa797286157ca9ac81addabbca40ff043051052a2d4482'::bpchar)),
    CONSTRAINT enterprise_ai_native_model_cost_sample_pricing_digest_check CHECK ((pricing_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_cost_sample_snapshot_check CHECK ((jsonb_typeof(snapshot) = 'object'::text))
);


-- enterprise_ai_native_model_credential

CREATE TABLE public.enterprise_ai_native_model_credential (
    model_id bigint NOT NULL,
    model_revision bigint NOT NULL,
    price_revision bigint NOT NULL,
    provider_id bigint NOT NULL,
    credential_version bigint NOT NULL,
    credential_operation_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


-- enterprise_ai_native_model_delete_ack

CREATE TABLE public.enterprise_ai_native_model_delete_ack (
    operation_id uuid NOT NULL,
    price_revision bigint NOT NULL,
    send_claim uuid NOT NULL,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


-- enterprise_ai_native_model_delete_claim

CREATE TABLE public.enterprise_ai_native_model_delete_claim (
    operation_id uuid NOT NULL,
    price_revision bigint NOT NULL,
    send_claim uuid NOT NULL,
    sender_event_id uuid NOT NULL,
    sender_worker_id uuid NOT NULL,
    sender_fence bigint NOT NULL,
    sender_operation_version bigint NOT NULL,
    sender_command_id character varying(128) NOT NULL,
    sender_actor_id bigint NOT NULL,
    sender_auth_version bigint NOT NULL,
    sender_session_ref uuid NOT NULL,
    claimed_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_delet_sender_operation_version_check CHECK ((sender_operation_version > 0)),
    CONSTRAINT enterprise_ai_native_model_delete_cla_sender_auth_version_check CHECK ((sender_auth_version > 0)),
    CONSTRAINT enterprise_ai_native_model_delete_claim_sender_actor_id_check CHECK ((sender_actor_id > 0)),
    CONSTRAINT enterprise_ai_native_model_delete_claim_sender_fence_check CHECK ((sender_fence > 0))
);


-- enterprise_ai_native_model_delete_observation

CREATE TABLE public.enterprise_ai_native_model_delete_observation (
    id uuid NOT NULL,
    operation_id uuid NOT NULL,
    price_revision bigint NOT NULL,
    scope character varying(16) NOT NULL,
    visibility character varying(16) NOT NULL,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_delete_observation_scope_check CHECK (((scope)::text = 'PROCESS_LOCAL'::text)),
    CONSTRAINT enterprise_ai_native_model_delete_observation_visibility_check CHECK (((visibility)::text = ANY ((ARRAY['PRESENT'::character varying, 'NOT_VISIBLE'::character varying, 'UNKNOWN'::character varying])::text[])))
);


-- enterprise_ai_native_model_intent

CREATE TABLE public.enterprise_ai_native_model_intent (
    operation_id uuid NOT NULL,
    origin_command_id character varying(128) NOT NULL,
    actor_id bigint NOT NULL,
    model_id bigint NOT NULL,
    model_revision bigint NOT NULL,
    price_revision bigint NOT NULL,
    expected_model_version bigint NOT NULL,
    specification_version character varying(32) NOT NULL,
    specification_digest character(64) NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    send_state character varying(16) DEFAULT 'NOT_STARTED'::character varying NOT NULL,
    send_claim uuid,
    sender_event_id uuid,
    sender_worker_id uuid,
    sender_fence bigint,
    sender_operation_version bigint,
    sender_command_id character varying(128),
    sender_actor_id bigint,
    sender_auth_version bigint,
    sender_session_ref uuid,
    claimed_at timestamp with time zone,
    write_ack_at timestamp with time zone,
    observed_at timestamp with time zone,
    cancelled_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_intent_actor_id_check CHECK ((actor_id > 0)),
    CONSTRAINT enterprise_ai_native_model_intent_check CHECK (((((send_state)::text = 'NOT_STARTED'::text) AND (send_claim IS NULL) AND (sender_event_id IS NULL) AND (sender_worker_id IS NULL) AND (sender_fence IS NULL) AND (sender_operation_version IS NULL) AND (sender_command_id IS NULL) AND (sender_actor_id IS NULL) AND (sender_auth_version IS NULL) AND (sender_session_ref IS NULL) AND (claimed_at IS NULL) AND (write_ack_at IS NULL) AND (observed_at IS NULL)) OR (((send_state)::text = 'SEND_CLAIMED'::text) AND (send_claim IS NOT NULL) AND (sender_event_id IS NOT NULL) AND (sender_worker_id IS NOT NULL) AND (sender_fence > 0) AND (sender_operation_version > 0) AND (sender_command_id IS NOT NULL) AND (sender_actor_id > 0) AND (sender_auth_version > 0) AND (sender_session_ref IS NOT NULL) AND (claimed_at IS NOT NULL)))),
    CONSTRAINT enterprise_ai_native_model_intent_check1 CHECK (((write_ack_at IS NULL) OR (write_ack_at >= claimed_at))),
    CONSTRAINT enterprise_ai_native_model_intent_check2 CHECK (((observed_at IS NULL) OR (observed_at >= claimed_at))),
    CONSTRAINT enterprise_ai_native_model_intent_expected_model_version_check CHECK ((expected_model_version > 0)),
    CONSTRAINT enterprise_ai_native_model_intent_send_state_check CHECK (((send_state)::text = ANY ((ARRAY['NOT_STARTED'::character varying, 'SEND_CLAIMED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_model_intent_specification_digest_check CHECK ((specification_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_intent_specification_version_check CHECK (((specification_version)::text = 'NATIVE_MODEL_SPEC_V1'::text)),
    CONSTRAINT enterprise_ai_native_model_intent_version_check CHECK ((version > 0))
);


-- enterprise_ai_native_model_mapping

CREATE TABLE public.enterprise_ai_native_model_mapping (
    model_id bigint NOT NULL,
    model_revision bigint NOT NULL,
    provider_id bigint NOT NULL,
    credential_version bigint NOT NULL,
    credential_operation_id uuid NOT NULL,
    origin_command_id character varying(128) NOT NULL,
    actor_id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_mapping_actor_id_check CHECK ((actor_id > 0))
);


-- enterprise_ai_native_model_retirement_intent

CREATE TABLE public.enterprise_ai_native_model_retirement_intent (
    operation_id uuid NOT NULL,
    origin_command_id character varying(128) NOT NULL,
    actor_id bigint NOT NULL,
    model_id bigint NOT NULL,
    model_revision bigint NOT NULL,
    expected_model_version bigint NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_retirem_expected_model_version_check CHECK ((expected_model_version > 0)),
    CONSTRAINT enterprise_ai_native_model_retirement_intent_actor_id_check CHECK ((actor_id > 0))
);


-- enterprise_ai_native_model_retirement_target

CREATE TABLE public.enterprise_ai_native_model_retirement_target (
    operation_id uuid NOT NULL,
    model_id bigint NOT NULL,
    model_revision bigint NOT NULL,
    price_revision bigint NOT NULL,
    deployment_id uuid NOT NULL,
    create_operation_id uuid NOT NULL,
    create_command_id character varying(128) NOT NULL,
    specification_version character varying(32) NOT NULL,
    specification_digest character(64) NOT NULL,
    effective_cost_digest character(64) NOT NULL,
    creator_disposition character varying(24) NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_retireme_effective_cost_digest_check CHECK ((effective_cost_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_retireme_specification_version_check CHECK (((specification_version)::text = 'NATIVE_MODEL_SPEC_V1'::text)),
    CONSTRAINT enterprise_ai_native_model_retiremen_specification_digest_check CHECK ((specification_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_retirement_creator_disposition_check CHECK (((creator_disposition)::text = ANY ((ARRAY['ACKNOWLEDGED'::character varying, 'CANCELLED_NOT_SENT'::character varying])::text[])))
);


-- enterprise_ai_native_model_revision

CREATE TABLE public.enterprise_ai_native_model_revision (
    model_id bigint NOT NULL,
    model_revision bigint NOT NULL,
    price_revision bigint NOT NULL,
    deployment_id uuid NOT NULL,
    route character varying(128) NOT NULL,
    cost_catalog_id character varying(200) NOT NULL,
    cost_catalog_version character varying(128) NOT NULL,
    cost_catalog_digest character(64) NOT NULL,
    effective_cost_digest character(64) NOT NULL,
    effective_cost_snapshot jsonb NOT NULL,
    currency character(3) NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_model_revisi_effective_cost_snapshot_check CHECK (((jsonb_typeof(effective_cost_snapshot) = 'object'::text) AND (effective_cost_snapshot <> '{}'::jsonb))),
    CONSTRAINT enterprise_ai_native_model_revision_check CHECK (((route)::text = ((((('dw-model-'::text || model_id) || '-r'::text) || model_revision) || '-p'::text) || price_revision))),
    CONSTRAINT enterprise_ai_native_model_revision_cost_catalog_digest_check CHECK ((cost_catalog_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_model_revision_currency_check CHECK ((currency = 'CNY'::bpchar)),
    CONSTRAINT enterprise_ai_native_model_revision_effective_cost_digest_check CHECK ((effective_cost_digest ~ '^[0-9a-f]{64}$'::text))
);


-- enterprise_ai_native_process_census

CREATE TABLE public.enterprise_ai_native_process_census (
    capture_id uuid NOT NULL,
    source_capture_id uuid NOT NULL,
    enterprise_id uuid NOT NULL,
    environment character varying(128) NOT NULL,
    manifest_sha256 character varying(64) NOT NULL,
    trust_sha256 character varying(64) NOT NULL,
    collector_id character varying(64) NOT NULL,
    public_key_sha256 character varying(64) NOT NULL,
    host_id uuid NOT NULL,
    source_snapshot_sha256 character varying(64) NOT NULL,
    census_sha256 character varying(64) NOT NULL,
    signature bytea NOT NULL,
    census_bytes bytea NOT NULL,
    scope character varying(32) NOT NULL,
    observation_complete boolean NOT NULL,
    started_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone NOT NULL,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    usable_until timestamp with time zone NOT NULL,
    CONSTRAINT enterprise_ai_native_process_censu_source_snapshot_sha256_check CHECK (((source_snapshot_sha256)::text ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_process_census_census_bytes_check CHECK (((octet_length(census_bytes) >= 1) AND (octet_length(census_bytes) <= 16777216))),
    CONSTRAINT enterprise_ai_native_process_census_census_sha256_check CHECK (((census_sha256)::text ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_process_census_check CHECK (((started_at <= finished_at) AND (finished_at < usable_until) AND (usable_until <= (finished_at + '00:05:00'::interval)))),
    CONSTRAINT enterprise_ai_native_process_census_collector_id_check CHECK (((collector_id)::text ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'::text)),
    CONSTRAINT enterprise_ai_native_process_census_manifest_sha256_check CHECK (((manifest_sha256)::text ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_process_census_public_key_sha256_check CHECK (((public_key_sha256)::text ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_process_census_scope_check CHECK (((scope)::text = 'HOST_PROCESS_METADATA_ONLY'::text)),
    CONSTRAINT enterprise_ai_native_process_census_signature_check CHECK ((octet_length(signature) = 64)),
    CONSTRAINT enterprise_ai_native_process_census_trust_sha256_check CHECK (((trust_sha256)::text ~ '^[a-f0-9]{64}$'::text))
);


-- enterprise_ai_native_process_quiesce

CREATE TABLE public.enterprise_ai_native_process_quiesce (
    id uuid NOT NULL,
    channel_digest character varying(64) NOT NULL,
    process_id uuid NOT NULL,
    quiesce_id uuid NOT NULL,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_process_quiesce_channel_digest_check CHECK (((channel_digest)::text ~ '^[0-9a-f]{64}$'::text))
);


-- enterprise_ai_native_process_quiesce_fact

CREATE TABLE public.enterprise_ai_native_process_quiesce_fact (
    id uuid NOT NULL,
    intent_id uuid NOT NULL,
    kind character varying(16) NOT NULL,
    scope character varying(32) NOT NULL,
    observed_process_id uuid,
    observed_quiesce_id uuid,
    native_state character varying(16),
    active_handlers bigint,
    uncertain_handlers bigint,
    handler_drained boolean,
    observed_at timestamp with time zone,
    recorded_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_process_quiesce_fact_check CHECK (((((kind)::text = 'UNKNOWN'::text) AND (observed_process_id IS NULL) AND (observed_quiesce_id IS NULL) AND (native_state IS NULL) AND (active_handlers IS NULL) AND (uncertain_handlers IS NULL) AND (handler_drained IS NULL) AND (observed_at IS NULL)) OR (((kind)::text = ANY ((ARRAY['ACK'::character varying, 'OBSERVATION'::character varying])::text[])) AND (observed_process_id IS NOT NULL) AND (native_state IS NOT NULL) AND ((native_state)::text = ANY ((ARRAY['STARTING'::character varying, 'ACCEPTING'::character varying, 'QUIESCING'::character varying, 'STOPPED'::character varying, 'FAILED'::character varying])::text[])) AND (active_handlers IS NOT NULL) AND (active_handlers >= 0) AND (uncertain_handlers IS NOT NULL) AND (uncertain_handlers >= 0) AND (handler_drained IS NOT NULL) AND (observed_at IS NOT NULL) AND (((native_state)::text <> 'QUIESCING'::text) OR (observed_quiesce_id IS NOT NULL)) AND (((native_state)::text <> 'ACCEPTING'::text) OR (observed_quiesce_id IS NULL)) AND (handler_drained = (((native_state)::text = 'QUIESCING'::text) AND (active_handlers = 0) AND (uncertain_handlers = 0))) AND (((kind)::text <> 'ACK'::text) OR ((native_state)::text = 'QUIESCING'::text))))),
    CONSTRAINT enterprise_ai_native_process_quiesce_fact_kind_check CHECK (((kind)::text = ANY ((ARRAY['ACK'::character varying, 'OBSERVATION'::character varying, 'UNKNOWN'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_process_quiesce_fact_scope_check CHECK (((scope)::text = 'PROCESS_LOCAL_HANDLERS'::text))
);


-- enterprise_ai_native_provider_credential

CREATE TABLE public.enterprise_ai_native_provider_credential (
    operation_id uuid NOT NULL,
    enterprise_id smallint DEFAULT 1 NOT NULL,
    origin_command_id character varying(128) NOT NULL,
    actor_id bigint NOT NULL,
    provider_id bigint NOT NULL,
    credential_version bigint NOT NULL,
    base_credential_version bigint,
    provider_config_version bigint NOT NULL,
    expected_provider_version bigint NOT NULL,
    preview_id uuid NOT NULL,
    field_plan jsonb NOT NULL,
    content_hmac character(64) NOT NULL,
    content_key_id character varying(64) NOT NULL,
    content_algorithm character varying(32) NOT NULL,
    content_canonical_version character varying(64) NOT NULL,
    native_name text GENERATED ALWAYS AS (((('dw-provider-'::text || provider_id) || '-c'::text) || credential_version)) STORED,
    version bigint DEFAULT 1 NOT NULL,
    send_state character varying(16) DEFAULT 'NOT_STARTED'::character varying NOT NULL,
    send_claim uuid,
    sender_command_id character varying(128),
    sender_actor_id bigint,
    sender_session_ref uuid,
    claimed_at timestamp with time zone,
    write_ack_at timestamp with time zone,
    observed_presence character varying(16) DEFAULT 'UNKNOWN'::character varying NOT NULL,
    observed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT enterprise_ai_native_provider_c_content_canonical_version_check CHECK (((content_canonical_version)::text = 'NATIVE_SECRET_CONTENT_V1'::text)),
    CONSTRAINT enterprise_ai_native_provider_c_expected_provider_version_check CHECK ((expected_provider_version > 0)),
    CONSTRAINT enterprise_ai_native_provider_cre_base_credential_version_check CHECK ((base_credential_version > 0)),
    CONSTRAINT enterprise_ai_native_provider_cre_provider_config_version_check CHECK ((provider_config_version > 0)),
    CONSTRAINT enterprise_ai_native_provider_credenti_credential_version_check CHECK ((credential_version > 0)),
    CONSTRAINT enterprise_ai_native_provider_credentia_content_algorithm_check CHECK (((content_algorithm)::text = 'HMAC_SHA256'::text)),
    CONSTRAINT enterprise_ai_native_provider_credentia_observed_presence_check CHECK (((observed_presence)::text = ANY ((ARRAY['UNKNOWN'::character varying, 'PRESENT'::character varying, 'ABSENT'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_provider_credential_actor_id_check CHECK ((actor_id > 0)),
    CONSTRAINT enterprise_ai_native_provider_credential_check CHECK (((((send_state)::text = 'NOT_STARTED'::text) AND (send_claim IS NULL) AND (sender_command_id IS NULL) AND (sender_actor_id IS NULL) AND (sender_session_ref IS NULL) AND (claimed_at IS NULL) AND (write_ack_at IS NULL) AND (observed_at IS NULL) AND ((observed_presence)::text = 'UNKNOWN'::text)) OR (((send_state)::text = 'SEND_CLAIMED'::text) AND (send_claim IS NOT NULL) AND (sender_command_id IS NOT NULL) AND (sender_actor_id IS NOT NULL) AND (sender_session_ref IS NOT NULL) AND (claimed_at IS NOT NULL)))),
    CONSTRAINT enterprise_ai_native_provider_credential_check1 CHECK ((((observed_at IS NULL) AND ((observed_presence)::text = 'UNKNOWN'::text)) OR ((observed_at IS NOT NULL) AND ((observed_presence)::text = ANY ((ARRAY['PRESENT'::character varying, 'ABSENT'::character varying])::text[]))))),
    CONSTRAINT enterprise_ai_native_provider_credential_check2 CHECK (((write_ack_at IS NULL) OR (write_ack_at >= claimed_at))),
    CONSTRAINT enterprise_ai_native_provider_credential_check3 CHECK (((observed_at IS NULL) OR (observed_at >= claimed_at))),
    CONSTRAINT enterprise_ai_native_provider_credential_content_hmac_check CHECK ((content_hmac ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_provider_credential_enterprise_id_check CHECK ((enterprise_id = 1)),
    CONSTRAINT enterprise_ai_native_provider_credential_field_plan_check CHECK ((field_plan = '[{"name": "apiKey", "action": "REPLACE"}]'::jsonb)),
    CONSTRAINT enterprise_ai_native_provider_credential_send_state_check CHECK (((send_state)::text = ANY ((ARRAY['NOT_STARTED'::character varying, 'SEND_CLAIMED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_provider_credential_version_check CHECK ((version > 0))
);


-- enterprise_ai_native_request_hold

CREATE TABLE public.enterprise_ai_native_request_hold (
    id uuid NOT NULL,
    service_id character varying(64) NOT NULL,
    gateway_id character varying(64) NOT NULL,
    credential_id uuid NOT NULL,
    logical_request_id uuid NOT NULL,
    binding_id uuid NOT NULL,
    lease_id uuid NOT NULL,
    task_id uuid NOT NULL,
    generation bigint NOT NULL,
    native_thread_id character varying(128) NOT NULL,
    native_turn_id character varying(128) NOT NULL,
    request_digest character(64) NOT NULL,
    owner jsonb NOT NULL,
    owner_hash character(64) NOT NULL,
    nonce character(64) NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    state character varying(24) DEFAULT 'HELD'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    confirmation_hash character(64),
    confirmed_at timestamp with time zone,
    send_claimed_at timestamp with time zone,
    CONSTRAINT enterprise_ai_native_request_hold_check CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + '00:00:10'::interval)))),
    CONSTRAINT enterprise_ai_native_request_hold_check1 CHECK (((confirmation_hash IS NULL) = (confirmed_at IS NULL))),
    CONSTRAINT enterprise_ai_native_request_hold_check2 CHECK ((((state)::text <> ALL ((ARRAY['CONFIRMED'::character varying, 'SEND_CLAIMED'::character varying, 'UNKNOWN'::character varying, 'UPSTREAM_FINISHED'::character varying])::text[])) OR (confirmed_at IS NOT NULL))),
    CONSTRAINT enterprise_ai_native_request_hold_check3 CHECK (((send_claimed_at IS NOT NULL) = ((state)::text = ANY ((ARRAY['SEND_CLAIMED'::character varying, 'UNKNOWN'::character varying, 'UPSTREAM_FINISHED'::character varying])::text[])))),
    CONSTRAINT enterprise_ai_native_request_hold_check4 CHECK (((confirmed_at IS NULL) OR ((confirmed_at >= issued_at) AND (confirmed_at < expires_at)))),
    CONSTRAINT enterprise_ai_native_request_hold_check5 CHECK (((send_claimed_at IS NULL) OR ((send_claimed_at >= confirmed_at) AND (send_claimed_at < expires_at)))),
    CONSTRAINT enterprise_ai_native_request_hold_confirmation_hash_check CHECK ((confirmation_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_request_hold_generation_check CHECK ((generation > 0)),
    CONSTRAINT enterprise_ai_native_request_hold_native_thread_id_check CHECK (((native_thread_id)::text ~ '^[A-Za-z0-9._:-]{1,128}$'::text)),
    CONSTRAINT enterprise_ai_native_request_hold_native_turn_id_check CHECK (((native_turn_id)::text ~ '^[A-Za-z0-9._:-]{1,128}$'::text)),
    CONSTRAINT enterprise_ai_native_request_hold_nonce_check CHECK ((nonce ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_request_hold_owner_check CHECK ((jsonb_typeof(owner) = 'object'::text)),
    CONSTRAINT enterprise_ai_native_request_hold_owner_hash_check CHECK ((owner_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_request_hold_request_digest_check CHECK ((request_digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_request_hold_state_check CHECK (((state)::text = ANY ((ARRAY['HELD'::character varying, 'CONFIRMED'::character varying, 'SEND_CLAIMED'::character varying, 'UNKNOWN'::character varying, 'UPSTREAM_FINISHED'::character varying, 'EXPIRED'::character varying, 'CANCELLED'::character varying, 'REJECTED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_request_hold_version_check CHECK ((version > 0))
);


-- enterprise_ai_native_request_hold_event

CREATE TABLE public.enterprise_ai_native_request_hold_event (
    hold_id uuid NOT NULL,
    version bigint NOT NULL,
    state character varying(24) NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);


-- enterprise_ai_native_subject

CREATE TABLE public.enterprise_ai_native_subject (
    id uuid NOT NULL,
    instance_id smallint DEFAULT 1 NOT NULL,
    subject_type character varying(16) NOT NULL,
    subject_id bigint NOT NULL,
    native_id character varying(128) NOT NULL,
    organization_id character varying(128) NOT NULL,
    budget_id character varying(128),
    team_id character varying(128),
    initial_limit numeric(38,18),
    initial_reset_at timestamp with time zone NOT NULL,
    state character varying(16) DEFAULT 'PLANNED'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    verified_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_subject_budget_id_check CHECK (((budget_id)::text ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'::text)),
    CONSTRAINT enterprise_ai_native_subject_check CHECK ((((subject_type)::text = 'USER'::text) = (budget_id IS NULL))),
    CONSTRAINT enterprise_ai_native_subject_check1 CHECK ((((subject_type)::text = 'DEPARTMENT'::text) = (team_id IS NOT NULL))),
    CONSTRAINT enterprise_ai_native_subject_check2 CHECK ((((subject_type)::text <> 'ORGANIZATION'::text) OR ((subject_id = 1) AND ((native_id)::text = (organization_id)::text) AND (initial_limit IS NOT NULL)))),
    CONSTRAINT enterprise_ai_native_subject_check3 CHECK ((((subject_type)::text <> 'USER'::text) OR (initial_limit IS NULL))),
    CONSTRAINT enterprise_ai_native_subject_check4 CHECK ((((state)::text = 'VERIFIED'::text) = (verified_at IS NOT NULL))),
    CONSTRAINT enterprise_ai_native_subject_check5 CHECK ((initial_reset_at > created_at)),
    CONSTRAINT enterprise_ai_native_subject_check6 CHECK ((initial_reset_at = ((date_trunc('month'::text, (created_at AT TIME ZONE 'Asia/Shanghai'::text)) + '1 mon'::interval) AT TIME ZONE 'Asia/Shanghai'::text))),
    CONSTRAINT enterprise_ai_native_subject_initial_limit_check CHECK ((initial_limit > (0)::numeric)),
    CONSTRAINT enterprise_ai_native_subject_native_id_check CHECK (((native_id)::text ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'::text)),
    CONSTRAINT enterprise_ai_native_subject_state_check CHECK (((state)::text = ANY ((ARRAY['PLANNED'::character varying, 'VERIFIED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_subject_subject_id_check CHECK ((subject_id > 0)),
    CONSTRAINT enterprise_ai_native_subject_subject_type_check CHECK (((subject_type)::text = ANY ((ARRAY['ORGANIZATION'::character varying, 'DEPARTMENT'::character varying, 'USER'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_subject_team_id_check CHECK (((team_id)::text ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'::text)),
    CONSTRAINT enterprise_ai_native_subject_version_check CHECK ((version > 0))
);


-- enterprise_ai_native_turn_activation

CREATE TABLE public.enterprise_ai_native_turn_activation (
    task_id uuid NOT NULL,
    generation bigint NOT NULL,
    preparation_operation_id uuid NOT NULL,
    hold_id uuid NOT NULL,
    task_version_before bigint NOT NULL,
    task_version_after bigint NOT NULL,
    native_thread_id character varying(128) NOT NULL,
    native_turn_id character varying(128) NOT NULL,
    confirmation_hash character(64) NOT NULL,
    activated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_native_turn_activation_check CHECK ((task_version_after = (task_version_before + 1))),
    CONSTRAINT enterprise_ai_native_turn_activation_confirmation_hash_check CHECK ((confirmation_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_native_turn_activation_task_version_before_check CHECK ((task_version_before > 1))
);


-- enterprise_ai_native_write

CREATE TABLE public.enterprise_ai_native_write (
    id uuid NOT NULL,
    subject_ref uuid NOT NULL,
    action character varying(24) NOT NULL,
    state character varying(16) DEFAULT 'NOT_STARTED'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    claimed_at timestamp with time zone,
    observed_at timestamp with time zone,
    CONSTRAINT enterprise_ai_native_write_action_check CHECK (((action)::text = ANY ((ARRAY['CREATE_BUDGET'::character varying, 'CREATE_ENTITY'::character varying, 'CREATE_TEAM'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_write_check CHECK ((((state)::text = 'NOT_STARTED'::text) = (claimed_at IS NULL))),
    CONSTRAINT enterprise_ai_native_write_check1 CHECK ((((state)::text = 'OBSERVED'::text) = (observed_at IS NOT NULL))),
    CONSTRAINT enterprise_ai_native_write_state_check CHECK (((state)::text = ANY ((ARRAY['NOT_STARTED'::character varying, 'SEND_CLAIMED'::character varying, 'OBSERVED'::character varying, 'UNKNOWN'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_native_write_version_check CHECK ((version > 0))
);


-- enterprise_ai_operation

CREATE TABLE public.enterprise_ai_operation (
    id uuid NOT NULL,
    instance_id smallint DEFAULT 1 NOT NULL,
    origin_command_id character varying(128) NOT NULL,
    actor_id bigint NOT NULL,
    actor_login character varying(64) NOT NULL,
    actor_auth_version bigint NOT NULL,
    origin_session_ref uuid NOT NULL,
    kind character varying(32) NOT NULL,
    target_type character varying(16) NOT NULL,
    target_id bigint NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    state character varying(24) DEFAULT 'ACCEPTED'::character varying NOT NULL,
    phase character varying(32) NOT NULL,
    desired_revision bigint,
    previous_revision bigint,
    intent jsonb NOT NULL,
    result jsonb,
    error_code character varying(64),
    cleanup_state character varying(16) DEFAULT 'NOT_REQUIRED'::character varying NOT NULL,
    cancel_requested boolean DEFAULT false NOT NULL,
    recovery_count integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    execution_backend character varying(24) DEFAULT 'LITELLM_DB_API'::character varying NOT NULL,
    CONSTRAINT enterprise_ai_budget_target CHECK ((((kind)::text = 'BUDGET_ADJUST'::text) = ((target_type)::text = ANY ((ARRAY['ENTERPRISE'::character varying, 'DEPARTMENT'::character varying, 'USER'::character varying])::text[])))),
    CONSTRAINT enterprise_ai_operation_cleanup_state_check CHECK (((cleanup_state)::text = ANY ((ARRAY['NOT_REQUIRED'::character varying, 'PENDING'::character varying, 'RUNNING'::character varying, 'CONFIRMED'::character varying, 'UNKNOWN'::character varying, 'FAILED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_operation_execution_backend_check CHECK (execution_backend='LITELLM_DB_API'),
    CONSTRAINT enterprise_ai_operation_intent_check CHECK ((jsonb_typeof(intent) = 'object'::text)),
    CONSTRAINT enterprise_ai_operation_kind_check CHECK (kind in ('CREDENTIAL_REPLACE','MODEL_CHECK','REVISION_RETIRE','MODEL_REGISTER','BUDGET_ADJUST')),
    CONSTRAINT enterprise_ai_operation_phase CHECK ((kind='CREDENTIAL_REPLACE' and phase in ('VALIDATING','APPLYING_NATIVE','WAITING_FOR_SECRET','VERIFYING_NATIVE','COMMITTING','CLEANUP')) or (kind='MODEL_REGISTER' and phase in ('APPLYING_NATIVE','VERIFYING_NATIVE','CLEANUP')) or (kind='BUDGET_ADJUST' and phase in ('APPLYING_NATIVE','VERIFYING_NATIVE')) or (kind='REVISION_RETIRE' and phase in ('VALIDATING','DRAINING','CLEANUP')) or (kind='MODEL_CHECK' and phase in ('CHECK_DEPLOYING','CHECK_READY','CHECKING','CLEANUP'))),
    CONSTRAINT enterprise_ai_operation_recovery_count_check CHECK ((recovery_count >= 0)),
    CONSTRAINT enterprise_ai_operation_result_check CHECK (((result IS NULL) OR (jsonb_typeof(result) = 'object'::text))),
    CONSTRAINT enterprise_ai_operation_state_check CHECK (((state)::text = ANY ((ARRAY['ACCEPTED'::character varying, 'RUNNING'::character varying, 'UNKNOWN'::character varying, 'RECOVERY_REQUIRED'::character varying, 'SUCCEEDED'::character varying, 'FAILED'::character varying, 'CANCELLED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_operation_target_id_check CHECK ((target_id > 0)),
    CONSTRAINT enterprise_ai_operation_target_type_check CHECK (((target_type)::text = ANY ((ARRAY['PROVIDER'::character varying, 'MODEL'::character varying, 'ENTERPRISE'::character varying, 'DEPARTMENT'::character varying, 'USER'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_operation_version_check CHECK ((version > 0))
);


-- enterprise_ai_operation_authorization

CREATE TABLE public.enterprise_ai_operation_authorization (
    id uuid NOT NULL,
    operation_id uuid NOT NULL,
    operation_version bigint NOT NULL,
    command_id character varying(128) NOT NULL,
    actor_id bigint NOT NULL,
    actor_login character varying(64) NOT NULL,
    actor_auth_version bigint NOT NULL,
    origin_session_ref uuid NOT NULL,
    action character varying(16) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT enterprise_ai_operation_authorization_action_check CHECK (((action)::text = ANY ((ARRAY['RECONCILE'::character varying, 'RETRY'::character varying, 'CLEANUP'::character varying, 'RESUBMIT_SECRET'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_operation_authorization_operation_version_check CHECK ((operation_version > 1))
);


-- enterprise_ai_origin_session

CREATE TABLE public.enterprise_ai_origin_session (
    ref uuid NOT NULL,
    token_fingerprint character(64) NOT NULL,
    actor_id bigint NOT NULL,
    auth_version bigint NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    last_activity timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone
);


-- enterprise_ai_price_revision

CREATE TABLE public.enterprise_ai_price_revision (
    id bigint NOT NULL,
    model_id bigint NOT NULL,
    revision bigint NOT NULL,
    model_revision bigint NOT NULL,
    currency character(3) NOT NULL,
    effective_at timestamp with time zone NOT NULL,
    snapshot jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    cost_source character varying(24) DEFAULT 'LITELLM_NATIVE'::character varying NOT NULL,
    CONSTRAINT enterprise_ai_native_price_currency CHECK (currency='CNY'),
    CONSTRAINT enterprise_ai_price_revision_cost_source_check CHECK (cost_source='LITELLM_NATIVE'),
    CONSTRAINT enterprise_ai_price_revision_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT enterprise_ai_price_revision_id_check CHECK ((id > 0)),
    CONSTRAINT enterprise_ai_price_revision_revision_check CHECK ((revision > 0)),
    CONSTRAINT enterprise_ai_price_revision_snapshot_check CHECK ((jsonb_typeof(snapshot) = 'object'::text))
);


-- enterprise_ai_price_source

CREATE TABLE public.enterprise_ai_price_source (
    id bigint NOT NULL,
    model_id bigint NOT NULL,
    title character varying(80) NOT NULL,
    source_text character varying(8000) NOT NULL,
    source_url character varying(2048),
    captured_at timestamp with time zone NOT NULL,
    digest character(64) NOT NULL,
    CONSTRAINT enterprise_ai_price_source_id_check CHECK ((id > 0)),
    CONSTRAINT enterprise_ai_price_source_source_text_check CHECK ((length((source_text)::text) > 0)),
    CONSTRAINT enterprise_ai_price_source_title_check CHECK ((length((title)::text) > 0))
);


-- enterprise_ai_price_source_ref

CREATE TABLE public.enterprise_ai_price_source_ref (
    model_id bigint NOT NULL,
    price_revision bigint NOT NULL,
    source_id bigint NOT NULL,
    ordinal integer NOT NULL,
    CONSTRAINT enterprise_ai_price_source_ref_ordinal_check CHECK ((ordinal >= 0))
);


-- enterprise_ai_provider

CREATE TABLE public.enterprise_ai_provider (
    id bigint NOT NULL,
    name character varying(80) NOT NULL,
    description character varying(500) DEFAULT ''::character varying NOT NULL,
    current_config_version bigint NOT NULL,
    current_credential_version bigint,
    state character varying(16) DEFAULT 'DRAFT'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    disable_epoch bigint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT enterprise_ai_provider_current_config_version_check CHECK ((current_config_version > 0)),
    CONSTRAINT enterprise_ai_provider_current_credential_version_check CHECK ((current_credential_version > 0)),
    CONSTRAINT enterprise_ai_provider_disable_epoch_check CHECK ((disable_epoch >= 0)),
    CONSTRAINT enterprise_ai_provider_id_check CHECK ((id > 0)),
    CONSTRAINT enterprise_ai_provider_name_check CHECK ((length((name)::text) > 0)),
    CONSTRAINT enterprise_ai_provider_state_check CHECK (((state)::text = ANY ((ARRAY['DRAFT'::character varying, 'ENABLED'::character varying, 'DISABLED'::character varying, 'ARCHIVED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_provider_version_check CHECK ((version > 0))
);


-- enterprise_ai_provider_config_revision

CREATE TABLE public.enterprise_ai_provider_config_revision (
    provider_id bigint NOT NULL,
    revision bigint NOT NULL,
    protocol_profile_id character varying(64) NOT NULL,
    endpoint character varying(2048) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT enterprise_ai_provider_config_revision_revision_check CHECK ((revision > 0))
);


-- enterprise_ai_task_generation_clock

CREATE TABLE public.enterprise_ai_task_generation_clock (
    task_id uuid NOT NULL,
    generation bigint NOT NULL,
    native_thread_id character varying(128) NOT NULL,
    opened_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    state character varying(8) DEFAULT 'OPEN'::character varying NOT NULL,
    closed_at timestamp with time zone,
    closure_operation_id uuid,
    CONSTRAINT enterprise_ai_task_generation_clock_closure_check CHECK (((((state)::text = 'CLOSED'::text) AND (closed_at IS NOT NULL) AND (closed_at >= opened_at) AND (closure_operation_id IS NOT NULL)) OR (((state)::text = ANY ((ARRAY['OPEN'::character varying, 'UNKNOWN'::character varying])::text[])) AND (closed_at IS NULL) AND (closure_operation_id IS NULL)))),
    CONSTRAINT enterprise_ai_task_generation_clock_state_check CHECK (((state)::text = ANY ((ARRAY['OPEN'::character varying, 'UNKNOWN'::character varying, 'CLOSED'::character varying])::text[])))
);


-- enterprise_ai_session_revocation

CREATE TABLE public.enterprise_ai_session_revocation (
    token_fingerprint character(64) NOT NULL,
    revoked_at timestamp with time zone DEFAULT now() NOT NULL
);


-- enterprise_ai_task

CREATE TABLE public.enterprise_ai_task (
    id uuid NOT NULL,
    instance_id smallint NOT NULL,
    subject_type character varying(8) NOT NULL,
    subject_id character varying(64) NOT NULL,
    created_session_ref uuid NOT NULL,
    created_instance_id uuid NOT NULL,
    state character varying(16) DEFAULT 'READY'::character varying NOT NULL,
    version bigint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_task_state_check CHECK (((state)::text = ANY ((ARRAY['READY'::character varying, 'RUNNING'::character varying, 'STOPPING'::character varying, 'CLOSED'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_task_subject_type_check CHECK (((subject_type)::text = ANY ((ARRAY['USER'::character varying, 'SERVICE'::character varying])::text[]))),
    CONSTRAINT enterprise_ai_task_version_check CHECK ((version > 0))
);


-- enterprise_ai_task_create_challenge

CREATE TABLE public.enterprise_ai_task_create_challenge (
    id uuid NOT NULL,
    operation_id uuid NOT NULL,
    task_id uuid NOT NULL,
    session_ref uuid NOT NULL,
    execution_instance_id uuid NOT NULL,
    actor_id bigint NOT NULL,
    client_task_id uuid NOT NULL,
    native_thread_id character varying(128) NOT NULL,
    body_hash character varying(64) NOT NULL,
    nonce character varying(64) NOT NULL,
    issued_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    CONSTRAINT enterprise_ai_task_create_challenge_body_hash_check CHECK (((body_hash)::text ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT enterprise_ai_task_create_challenge_check CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + '00:01:00'::interval)))),
    CONSTRAINT enterprise_ai_task_create_challenge_check1 CHECK (((consumed_at IS NULL) OR ((consumed_at >= issued_at) AND (consumed_at < expires_at)))),
    CONSTRAINT enterprise_ai_task_create_challenge_native_thread_id_check CHECK (((native_thread_id)::text ~ '^[A-Za-z0-9._:-]{1,128}$'::text)),
    CONSTRAINT enterprise_ai_task_create_challenge_nonce_check CHECK (((nonce)::text ~ '^[0-9a-f]{64}$'::text))
);


-- enterprise_ai_task_create_receipt

CREATE TABLE public.enterprise_ai_task_create_receipt (
    operation_id uuid NOT NULL,
    task_id uuid NOT NULL,
    task_version bigint NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_task_create_receipt_task_version_check CHECK ((task_version = 1))
);


-- enterprise_ai_task_execution_limit

CREATE TABLE public.enterprise_ai_task_execution_limit (
    task_id uuid NOT NULL,
    policy_ref character varying(128) NOT NULL,
    max_calls bigint NOT NULL,
    max_active_millis bigint NOT NULL,
    max_consecutive_failures bigint NOT NULL,
    frozen_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_task_execution_lim_max_consecutive_failures_check CHECK ((max_consecutive_failures > 0)),
    CONSTRAINT enterprise_ai_task_execution_limit_max_active_millis_check CHECK ((max_active_millis > 0)),
    CONSTRAINT enterprise_ai_task_execution_limit_max_calls_check CHECK ((max_calls > 0)),
    CONSTRAINT enterprise_ai_task_execution_limit_policy_ref_check CHECK (((policy_ref)::text ~ '^TASK_LIMITS_V1:[0-9a-f]{64}$'::text))
);


-- enterprise_ai_task_execution_pointer

CREATE TABLE public.enterprise_ai_task_execution_pointer (
    task_id uuid NOT NULL,
    generation bigint,
    native_thread_id character varying(128),
    version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT enterprise_ai_task_execution_pointer_check CHECK (((generation IS NULL) = (native_thread_id IS NULL))),
    CONSTRAINT enterprise_ai_task_execution_pointer_version_check CHECK ((version > 0))
);


-- enterprise_ai_task_thread

CREATE TABLE public.enterprise_ai_task_thread (
    instance_id smallint NOT NULL,
    native_thread_id character varying(128) NOT NULL,
    task_id uuid NOT NULL,
    subject_type character varying(8) NOT NULL,
    subject_id character varying(64) NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT enterprise_ai_task_thread_native_thread_id_check CHECK (((native_thread_id)::text ~ '^[A-Za-z0-9._:-]{1,128}$'::text)),
    CONSTRAINT enterprise_ai_task_thread_subject_type_check CHECK (((subject_type)::text = 'USER'::text))
);


-- Native revision retirement dependencies

CREATE VIEW public.enterprise_ai_revision_retirement_dependency AS
select g.model_id,g.model_revision revision,'GENERATION'::varchar dependency_type,
    'generation:'||g.task_id||':'||g.generation dependency_id,'GENERATION_NOT_CLOSED'::varchar reason,false unknown
from enterprise_ai_generation g where g.state<>'CLOSED'
union all
select b.model_id,b.model_revision,'BINDING',b.id::text,'BINDING_NOT_REVOKED',false
from enterprise_ai_binding b where b.state in ('PENDING','ACTIVE')
union all
select b.model_id,b.model_revision,'LEASE',l.id::text,'LEASE_NOT_REVOKED',false
from enterprise_ai_binding_lease l join enterprise_ai_binding b on b.id=l.binding_id where l.state='LIVE'
union all
select b.model_id,b.model_revision,'CREDENTIAL',c.id::text,'NATIVE_CREDENTIAL_NOT_CLEANED',c.state='ISSUE_UNKNOWN'
from enterprise_ai_native_credential c join enterprise_ai_binding b on b.id=c.binding_id
where c.cleanup_state<>'CONFIRMED'
union all
select o.target_id,v.revision,'OPERATION',o.id::text,'CHECK_OR_ACTIVATION_PENDING',o.state='UNKNOWN' or o.cleanup_state in ('UNKNOWN','FAILED')
from enterprise_ai_operation o cross join lateral (values(o.desired_revision),(o.previous_revision)) v(revision)
where o.target_type='MODEL' and o.kind='MODEL_CHECK' and v.revision is not null
    and (o.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED') or o.cleanup_state in ('PENDING','RUNNING','UNKNOWN','FAILED'))
union all
select n.model_id,n.model_revision,'NATIVE_MODEL',n.deployment_id::text,
    case when c.model_id is null then 'NATIVE_MODEL_SOURCE_UNRECONCILED' else 'NATIVE_MODEL_RETIREMENT_UNVERIFIED' end::varchar,true
from enterprise_ai_native_model_revision n left join enterprise_ai_native_model_credential c
    using(model_id,model_revision,price_revision)
union all
select i.model_id,i.model_revision,'NATIVE_MODEL_INTENT',i.operation_id::text,
    case when i.send_state='NOT_STARTED' then 'NATIVE_MODEL_CREATE_PENDING'
        when i.write_ack_at is null then 'NATIVE_MODEL_CREATE_SEND_UNCONFIRMED'
        else 'NATIVE_MODEL_CREATE_ACK_RETAINED' end::varchar,
    i.send_state='SEND_CLAIMED' and i.write_ack_at is null
from enterprise_ai_native_model_intent i join enterprise_ai_operation o on o.id=i.operation_id
where i.send_state='SEND_CLAIMED' or (i.cancelled_at is null
    and o.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED'))
union all
select b.model_id,b.model_revision,'NATIVE_HOLD',h.id::text,
    case when h.state in ('HELD','CONFIRMED') then 'NATIVE_REQUEST_HOLD_PENDING'
        else 'NATIVE_REQUEST_SEND_UNRESOLVED' end::varchar,h.send_claimed_at is not null
from enterprise_ai_native_request_hold h join enterprise_ai_binding b on b.id=h.binding_id
where h.state in ('HELD','CONFIRMED','SEND_CLAIMED','UNKNOWN')
union all
select b.model_id,b.model_revision,'NATIVE_CALL',h.id::text,'NATIVE_CALL_RESULT_UNRECONCILED',true
from enterprise_ai_native_request_hold h join enterprise_ai_binding b on b.id=h.binding_id
where h.state='UPSTREAM_FINISHED'
union all
select c.native_model_id,c.native_model_revision,'NATIVE_DELIVERY',d.id::text,'NATIVE_KEY_DELIVERY_NOT_CLEANED',d.state='CLAIMING'
from enterprise_ai_native_delivery d join enterprise_ai_native_credential c on c.id=d.credential_id
where c.contract_version='LITELLM_NATIVE_V1' and c.cleanup_state<>'CONFIRMED' and d.state<>'INVALIDATED'
union all
select g.model_id,g.model_revision,'GENERATION_CLOCK','clock:'||k.task_id||':'||k.generation,'NATIVE_GENERATION_CLOCK_NOT_CLOSED',k.state='UNKNOWN'
from enterprise_ai_task_generation_clock k join enterprise_ai_generation g using(task_id,generation)
where k.state<>'CLOSED' and exists(select 1 from enterprise_ai_native_model_revision n
    where n.model_id=g.model_id and n.model_revision=g.model_revision);

-- enterprise_ai_authorization_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_authorization_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op <> 'INSERT' then raise exception 'immutable AI recovery authorization'; end if;
    if not exists(select 1 from enterprise_ai_operation o where o.id=new.operation_id and o.version=new.operation_version)
        or not exists(select 1 from enterprise_ai_origin_session s where s.ref=new.origin_session_ref
            and s.actor_id=new.actor_id and s.auth_version=new.actor_auth_version and s.revoked_at is null)
        then raise exception 'invalid AI recovery authority'; end if;
    return new;
end $function$
;

-- enterprise_ai_authorization_receipt_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_authorization_receipt_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if not exists(select 1 from enterprise_command c where c.command_id=new.command_id and c.actor_id=new.actor_id
  and c.target=new.operation_id::text and c.result->>'operationId'=new.operation_id::text and
  ((new.action in ('RECONCILE','RETRY','CLEANUP') and c.command_type='AI_OPERATION_RECOVER') or
   (new.action='RESUBMIT_SECRET' and c.command_type='AI_NATIVE_CREDENTIAL_RESUBMIT' and exists(
    select 1 from enterprise_ai_operation o where o.id=new.operation_id and o.execution_backend='LITELLM_DB_API'
     and o.kind='CREDENTIAL_REPLACE')))) then raise exception 'AI recovery authority requires its matching committed receipt'; end if;
 return new;
end $function$
;

-- enterprise_ai_binding_lease_event_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_binding_lease_event_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if not exists(select 1 from enterprise_ai_binding_lease l where l.id=new.lease_id and l.sequence=new.sequence
        and l.expires_at=new.expires_at and l.policy_epoch=new.policy_epoch
        and new.event_type=case when l.state='REVOKED' then 'REVOKED' when l.state='EXPIRED' then 'EXPIRED'
            when l.sequence=1 then 'ISSUED' else 'RENEWED' end) then raise exception 'lease event differs from current transition'; end if;
    return new;
end $function$
;

-- enterprise_ai_binding_lease_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_binding_lease_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare context record;
begin
    if tg_op='DELETE' then raise exception 'retained binding lease'; end if;
    if tg_op='INSERT' then
        if new.state<>'LIVE' or new.sequence<>1 or new.renewed_at<>new.issued_at or new.issued_at>clock_timestamp()
            or new.issued_at<clock_timestamp()-interval '10 seconds' then raise exception 'lease must originate from current PG time'; end if;
    else
        if (to_jsonb(new)-array['policy_epoch','sequence','renewed_at','expires_at','state','revoked_at'])<>
            (to_jsonb(old)-array['policy_epoch','sequence','renewed_at','expires_at','state','revoked_at'])
            or new.sequence<>old.sequence+1 or old.state<>'LIVE' then raise exception 'immutable or terminal binding lease'; end if;
        if new.state='LIVE' then
            if old.expires_at<=clock_timestamp() or new.renewed_at<=old.renewed_at
                or new.renewed_at>clock_timestamp() or new.renewed_at<clock_timestamp()-interval '10 seconds'
                or new.expires_at<=old.expires_at then raise exception 'expired lease cannot be revived'; end if;
        elsif new.renewed_at<>old.renewed_at or new.expires_at<>old.expires_at or new.policy_epoch<>old.policy_epoch then
            raise exception 'revocation cannot change original lease interval';
        elsif new.state='EXPIRED' and old.expires_at>clock_timestamp() then raise exception 'live lease cannot be marked expired';
        elsif new.state='REVOKED' and (new.revoked_at>clock_timestamp() or new.revoked_at<clock_timestamp()-interval '10 seconds') then
            raise exception 'revocation must use PG time';
        end if;
    end if;
    if new.state='LIVE' then
        select b.task_id,b.generation,g.session_ref,g.execution_instance_id,b.state binding_state,g.state generation_state,t.state task_state,c.policy_epoch
            into context from enterprise_ai_binding b join enterprise_ai_generation g using(task_id,generation)
            join enterprise_ai_task t on t.id=b.task_id cross join enterprise_ai_control_state c where b.id=new.binding_id and c.instance_id=1;
        if not found or context.task_id<>new.task_id or context.generation<>new.generation or context.session_ref<>new.session_ref
            or context.execution_instance_id<>new.execution_instance_id or context.binding_state not in ('PENDING','ACTIVE')
            or context.generation_state not in ('PREPARED','READY','RUNNING') or context.task_state not in ('READY','RUNNING')
            or context.policy_epoch<>new.policy_epoch then raise exception 'binding lease owner or current context differs'; end if;
        if context.generation_state='PREPARED' and (tg_op='UPDATE' or not exists(
            select 1 from enterprise_ai_generation_preparation p where p.task_id=new.task_id and p.generation=new.generation
            and p.lease_id=new.id and p.binding_id=new.binding_id and p.runtime_session_ref=new.session_ref
            and p.runtime_execution_instance_id=new.execution_instance_id and p.runtime_expires_at>clock_timestamp()))
        then raise exception 'PREPARED_LEASE_SOURCE_UNAVAILABLE'; end if;
    end if;
    return new;
end $function$
;

-- enterprise_ai_binding_lease_totals_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_binding_lease_totals_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if not exists(select 1 from enterprise_ai_binding_lease_event e where e.lease_id=new.id and e.sequence=new.sequence
        and e.policy_epoch=new.policy_epoch and e.expires_at=new.expires_at
        and e.event_type=case when new.state='REVOKED' then 'REVOKED' when new.state='EXPIRED' then 'EXPIRED'
            when new.sequence=1 then 'ISSUED' else 'RENEWED' end)
        or (select count(*) from enterprise_ai_binding_lease_event e where e.lease_id=new.id and e.sequence<=new.sequence)<>new.sequence then
        raise exception 'lease transition history is incomplete'; end if;
    return null;
end $function$
;

-- enterprise_ai_control_lock

CREATE OR REPLACE FUNCTION public.enterprise_ai_control_lock()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    perform id from enterprise_instance where id=1 for update;
    if not found then raise exception 'enterprise instance is unavailable'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not found then raise exception 'AI control is unavailable'; end if;
    return new;
end $function$
;

-- enterprise_ai_control_operation_namespace_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_control_operation_namespace_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare candidate uuid;
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if tg_table_name='enterprise_ai_operation' then candidate=new.id; else candidate=new.operation_id; end if;
    if (tg_table_name<>'enterprise_ai_operation' and exists(select 1 from enterprise_ai_operation where id=candidate))
        or (tg_table_name<>'enterprise_ai_task_create_challenge' and exists(select 1 from enterprise_ai_task_create_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_generation_challenge' and exists(select 1 from enterprise_ai_generation_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_credential_challenge' and exists(select 1 from enterprise_ai_credential_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_credential_cleanup_challenge' and exists(select 1 from enterprise_ai_credential_cleanup_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_generation_lifecycle_challenge' and exists(select 1 from enterprise_ai_generation_lifecycle_challenge where operation_id=candidate))
        or (tg_table_name<>'enterprise_ai_generation_closure_challenge' and exists(select 1 from enterprise_ai_generation_closure_challenge where operation_id=candidate))
    then raise exception 'Control operation ID belongs to another immutable intent'; end if;
    return new;
end $function$
;

-- enterprise_ai_credential_challenge_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_credential_challenge_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare origin enterprise_ai_desktop_session; proof enterprise_ai_execution_instance; logical text;
begin
    if tg_op='DELETE' then raise exception 'Credential challenge history is retained'; end if;
    if tg_op='INSERT' and new.consumed_at is not null then raise exception 'Credential challenge cannot be pre-consumed'; end if;
    if tg_op='UPDATE' then
        if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at') or old.consumed_at is not null or new.consumed_at is null
        then raise exception 'Credential challenge identity and consumption are immutable'; end if;
        new.consumed_at=clock_timestamp();
        if new.consumed_at>=old.expires_at then raise exception 'Credential challenge expired'; end if;
    end if;
    select * into origin from enterprise_ai_desktop_session where ref=new.session_ref;
    select * into proof from enterprise_ai_execution_instance where id=new.execution_instance_id;
    if origin.ref is null or proof.id is null or origin.actor_id<>new.actor_id or origin.purpose<>'NORMAL'
        or origin.revoked_at is not null or origin.expires_at<=clock_timestamp() or proof.session_ref<>origin.ref or proof.expires_at<=clock_timestamp()
        or new.expires_at>least(origin.expires_at,proof.expires_at)
        or not exists(select 1 from enterprise_ai_desktop_task_owner where task_id=new.task_id and actor_id=new.actor_id)
        or not exists(select 1 from sys_user where user_id=new.actor_id and del_flag='0' and status='0' and account_status='ACTIVE'
            and credential_kind is null and auth_version=origin.auth_version)
    then raise exception 'Credential challenge lacks original current Desktop owner'; end if;
    logical=format('{"schemaVersion":1,"operationId":"%s","taskId":"%s","expectedVersion":"%s","executionInstanceId":"%s","preparationOperationId":"%s","action":"%s"}',
        new.operation_id,new.task_id,new.expected_version,new.execution_instance_id,new.preparation_operation_id,new.action);
    if new.intent is distinct from logical::jsonb or new.body_hash<>encode(sha256(convert_to(logical,'UTF8')),'hex')
    then raise exception 'Credential challenge differs from its original canonical intent'; end if;
    return new;
end $function$
;

-- enterprise_ai_credential_cleanup_challenge_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_credential_cleanup_challenge_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare logical text;
begin
    if tg_op='DELETE' then raise exception 'Cleanup challenge history cannot be deleted'; end if;
    if tg_op='INSERT' and new.consumed_at is not null then raise exception 'Cleanup challenge cannot be pre-consumed'; end if;
    if tg_op='UPDATE' then
        if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at') or old.consumed_at is not null or new.consumed_at is null
        then raise exception 'Cleanup challenge identity and consumption are immutable'; end if;
        new.consumed_at=clock_timestamp();
        if new.consumed_at>=old.expires_at then raise exception 'Cleanup challenge expired'; end if;
    end if;
    if not enterprise_ai_credential_cleanup_owner_current(new)
        or new.expires_at>(select least(s.expires_at,p.expires_at) from enterprise_ai_desktop_session s
            join enterprise_ai_execution_instance p on p.session_ref=s.ref where s.ref=new.session_ref and p.id=new.execution_instance_id)
    then raise exception 'Cleanup challenge lacks a current Desktop owner'; end if;
    logical=format('{"schemaVersion":1,"operationId":"%s","taskId":"%s","executionInstanceId":"%s","credentialOperationId":"%s"}',
        new.operation_id,new.task_id,new.execution_instance_id,new.credential_operation_id);
    if new.intent is distinct from logical::jsonb or new.body_hash<>encode(sha256(convert_to(logical,'UTF8')),'hex')
    then raise exception 'Cleanup challenge differs from its original canonical intent'; end if;
    return new;
end $function$
;

-- enterprise_ai_credential_cleanup_commit_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_credential_cleanup_commit_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare challenge enterprise_ai_credential_cleanup_challenge;
begin
    select * into challenge from enterprise_ai_credential_cleanup_challenge where operation_id=new.operation_id;
    if not enterprise_ai_credential_cleanup_owner_current(challenge)
        or (tg_table_name='enterprise_ai_credential_cleanup_challenge' and challenge.consumed_at is not null
            and not exists(select 1 from enterprise_ai_credential_cleanup_receipt where operation_id=challenge.operation_id))
    then raise exception 'Cleanup lacks its original committed current owner and receipt'; end if;
    return null;
end $function$
;

-- enterprise_ai_credential_cleanup_owner_current

CREATE OR REPLACE FUNCTION public.enterprise_ai_credential_cleanup_owner_current(c enterprise_ai_credential_cleanup_challenge)
 RETURNS boolean
 LANGUAGE sql
AS $function$
    select exists(select 1 from enterprise_ai_desktop_session s
        join enterprise_ai_execution_instance p on p.session_ref=s.ref
        join sys_user u on u.user_id=s.actor_id
        join enterprise_ai_desktop_task_owner o on o.actor_id=s.actor_id
        where s.ref=c.session_ref and p.id=c.execution_instance_id and s.actor_id=c.actor_id and o.task_id=c.task_id
            and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp() and p.expires_at>clock_timestamp()
            and u.auth_version=s.auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null);
$function$
;

-- enterprise_ai_credential_cleanup_receipt_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_credential_cleanup_receipt_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare challenge enterprise_ai_credential_cleanup_challenge; source enterprise_ai_credential_control_receipt;
begin
    if tg_op<>'INSERT' then raise exception 'Cleanup receipt is immutable'; end if;
    select * into challenge from enterprise_ai_credential_cleanup_challenge where operation_id=new.operation_id;
    if challenge.id is null or challenge.consumed_at is null or challenge.task_id<>new.task_id
        or not enterprise_ai_credential_cleanup_owner_current(challenge)
    then raise exception 'Cleanup receipt lacks its consumed current owner'; end if;
    new.created_at=clock_timestamp();
    select * into source from enterprise_ai_credential_control_receipt where operation_id=challenge.credential_operation_id;
    if new.state='REJECTED' then
        if source.state='ACCEPTED' and source.task_id=new.task_id then raise exception 'Existing original credential cannot become a false missing-source receipt'; end if;
        return new;
    end if;
    if source.operation_id is null or source.state<>'ACCEPTED' or source.task_id<>new.task_id
        or source.credential_id is distinct from new.credential_id or source.delivery_id is distinct from new.delivery_id
        or not exists(select 1 from enterprise_ai_native_credential where id=new.credential_id and delivery_id=new.delivery_id and state in ('REVOKED','EXPIRED'))
        or exists(select 1 from enterprise_ai_native_delivery where id=new.delivery_id and state<>'INVALIDATED')
    then raise exception 'Cleanup cannot retarget a credential or precede its enterprise revocation'; end if;
    return new;
end $function$
;

-- enterprise_ai_credential_consumption_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_credential_consumption_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.consumed_at is not null and not exists(select 1 from enterprise_ai_credential_control_receipt where operation_id=new.operation_id)
    then raise exception 'Consumed credential challenge requires its original receipt'; end if;
    return null;
end $function$
;

-- enterprise_ai_credential_receipt_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_credential_receipt_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare challenge enterprise_ai_credential_challenge; original enterprise_ai_generation_preparation;
begin
    if tg_op<>'INSERT' then raise exception 'Credential control receipt is immutable'; end if;
    select * into challenge from enterprise_ai_credential_challenge where operation_id=new.operation_id;
    if challenge.id is null or challenge.consumed_at is null or challenge.task_id<>new.task_id or challenge.action<>new.action
        or new.task_version is distinct from (select version from enterprise_ai_task where id=new.task_id)
    then raise exception 'Credential receipt lacks consumed original challenge and task version'; end if;
    if new.state='REJECTED' then
        if (new.http_status=503)<>(new.error_code in ('RUNTIME_QUALIFICATION_UNAVAILABLE','MODEL_CATALOG_UNAVAILABLE','NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE'))
            or (new.http_status=410)<>(new.error_code='CREDENTIAL_SOURCE_UNAVAILABLE')
        then raise exception 'Credential refusal status is inconsistent'; end if;
        return new;
    end if;
    select * into original from enterprise_ai_generation_preparation where operation_id=challenge.preparation_operation_id;
    if original.operation_id is null or new.preparation_operation_id<>original.operation_id or original.task_id<>new.task_id
        or original.task_version<>challenge.expected_version or original.task_version<>new.task_version
        or original.runtime_actor_id<>challenge.actor_id or original.runtime_session_ref<>challenge.session_ref
        or original.runtime_execution_instance_id<>challenge.execution_instance_id or new.credential_id<>original.credential_id or new.delivery_id<>original.delivery_id
        or not enterprise_ai_prepared_credential_source_is_current(original.binding_id)
        or not exists(select 1 from enterprise_ai_binding_lease where id=original.lease_id and state='LIVE' and sequence=1 and expires_at>clock_timestamp())
        or (new.action='ISSUE' and not exists(select 1 from enterprise_ai_native_credential where id=original.credential_id and state='ISSUING'))
        or (new.action='CLAIM' and not exists(select 1 from enterprise_ai_native_credential c join enterprise_ai_native_delivery d on d.id=c.delivery_id
            where c.id=original.credential_id and c.state='ACTIVE' and c.native_expires_at>clock_timestamp() and d.state='AVAILABLE' and d.expires_at>clock_timestamp()))
    then raise exception 'Credential acceptance lacks its original current prepared source'; end if;
    return new;
end $function$
;

-- enterprise_ai_desktop_identity_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_desktop_identity_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    raise exception 'Desktop enterprise identity is immutable';
end;
$function$
;

-- enterprise_ai_desktop_session_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_desktop_session_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op='DELETE' then raise exception 'Desktop session authority history cannot be removed'; end if;
    if row(new.ref,new.instance_id,new.token_fingerprint,new.actor_id,new.auth_version,new.credential_generation,new.purpose,new.issued_at,new.expires_at)
       is distinct from row(old.ref,old.instance_id,old.token_fingerprint,old.actor_id,old.auth_version,old.credential_generation,old.purpose,old.issued_at,old.expires_at)
    then raise exception 'Desktop session origin and original expiry are immutable'; end if;
    if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at
    then raise exception 'Desktop session revocation cannot be changed'; end if;
    if old.revoked_at is null and new.revoked_at is not null then new.revoked_at=clock_timestamp(); end if;
    return new;
end;
$function$
;

-- enterprise_ai_desktop_task_owner_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_desktop_task_owner_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare c enterprise_ai_task_create_challenge; t enterprise_ai_task; origin enterprise_ai_desktop_session; proof enterprise_ai_execution_instance;
begin
    if tg_op<>'INSERT' then raise exception 'Permanent Desktop task owner is immutable'; end if;
    select * into c from enterprise_ai_task_create_challenge where operation_id=new.operation_id;
    select * into t from enterprise_ai_task where id=new.task_id;
    select * into origin from enterprise_ai_desktop_session where ref=c.session_ref;
    select * into proof from enterprise_ai_execution_instance where id=c.execution_instance_id;
    if c.id is null or t.id is null or origin.ref is null or proof.id is null or c.consumed_at is null
       or c.task_id<>new.task_id or c.actor_id<>new.actor_id or c.client_task_id<>new.client_task_id
       or new.created_session_ref<>c.session_ref or new.created_instance_id<>c.execution_instance_id
       or proof.session_ref<>c.session_ref or origin.actor_id<>c.actor_id
       or origin.revoked_at is not null or origin.purpose<>'NORMAL' or origin.expires_at<=clock_timestamp()
       or proof.expires_at<=clock_timestamp() or t.subject_type<>'USER' or t.subject_id<>c.actor_id::text
       or t.instance_id<>origin.instance_id or t.created_session_ref<>c.session_ref or t.created_instance_id<>c.execution_instance_id
    then raise exception 'Task owner does not match its consumed current Desktop proof'; end if;
    return new;
end;
$function$
;

-- enterprise_ai_execution_challenge_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_execution_challenge_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op='DELETE' then raise exception 'Execution challenge history cannot be removed'; end if;
    if row(new.id,new.session_ref,new.request_id,new.execution_instance_id,new.public_key,new.key_fingerprint,new.nonce,new.issued_at,new.expires_at)
       is distinct from row(old.id,old.session_ref,old.request_id,old.execution_instance_id,old.public_key,old.key_fingerprint,old.nonce,old.issued_at,old.expires_at)
    then raise exception 'Execution challenge identity and original deadline are immutable'; end if;
    if old.consumed_at is not null or new.consumed_at is null then raise exception 'Execution challenge consumption is irreversible'; end if;
    new.consumed_at=clock_timestamp();
    if new.consumed_at>=old.expires_at then raise exception 'Execution challenge expired before consumption'; end if;
    return new;
end;
$function$
;

-- enterprise_ai_execution_identity_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_execution_identity_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare allowed text[];
begin
    if tg_op='DELETE' then raise exception 'retained execution identity'; end if;
    allowed=case tg_table_name
        when 'enterprise_ai_task' then array['state','version']
        when 'enterprise_ai_generation' then array['state','thread_id','native_turn_id']
        when 'enterprise_ai_binding' then array['state'] end;
    if (to_jsonb(new)-allowed)<>(to_jsonb(old)-allowed) then raise exception 'immutable execution snapshot'; end if;
    if tg_table_name='enterprise_ai_generation' then
        if (old.thread_id is not null and new.thread_id is distinct from old.thread_id)
            or (old.native_turn_id is not null and new.native_turn_id is distinct from old.native_turn_id) then
            raise exception 'native context cannot be rebound'; end if;
    end if;
    return new;
end $function$
;

-- enterprise_ai_execution_instance_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_execution_instance_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare source enterprise_ai_execution_challenge; origin enterprise_ai_desktop_session;
begin
    if tg_op<>'INSERT' then raise exception 'Execution instance proof history is immutable'; end if;
    select * into source from enterprise_ai_execution_challenge where id=new.challenge_id;
    select * into origin from enterprise_ai_desktop_session where ref=source.session_ref;
    if source.consumed_at is null or new.id<>source.execution_instance_id or new.session_ref<>source.session_ref
       or new.public_key<>source.public_key or new.key_fingerprint<>source.key_fingerprint
       or new.registered_at<>source.consumed_at or new.expires_at<>origin.expires_at
       or origin.revoked_at is not null or origin.purpose<>'NORMAL' or origin.expires_at<=clock_timestamp()
    then raise exception 'Execution instance does not match its consumed Desktop challenge'; end if;
    return new;
end;
$function$
;

-- enterprise_ai_gateway_service_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_gateway_service_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op='DELETE' or old.state<>'LIVE' or new.state<>'REVOKED'
        or (to_jsonb(new)-array['state','revoked_at'])<>(to_jsonb(old)-array['state','revoked_at']) then
        raise exception 'immutable gateway identity; revocation is permanent'; end if;
    return new;
end $function$
;

-- enterprise_ai_generation_challenge_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_challenge_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare owner enterprise_ai_desktop_task_owner; origin enterprise_ai_desktop_session; proof enterprise_ai_execution_instance;
begin
    if tg_op='DELETE' then raise exception 'Generation challenge history is retained'; end if;
    if tg_op='INSERT' and new.consumed_at is not null then raise exception 'New generation challenge cannot be pre-consumed'; end if;
    if tg_op='UPDATE' then
        if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at') or old.consumed_at is not null or new.consumed_at is null
        then raise exception 'Generation challenge identity and consumption are immutable'; end if;
        new.consumed_at=clock_timestamp();
        if new.consumed_at>=old.expires_at then raise exception 'Generation challenge expired'; end if;
    end if;
    select * into owner from enterprise_ai_desktop_task_owner where task_id=new.task_id;
    select * into origin from enterprise_ai_desktop_session where ref=new.session_ref;
    select * into proof from enterprise_ai_execution_instance where id=new.execution_instance_id;
    if owner.task_id is null or origin.ref is null or proof.id is null or owner.actor_id<>new.actor_id or origin.actor_id<>new.actor_id
       or origin.purpose<>'NORMAL' or origin.revoked_at is not null or origin.expires_at<=clock_timestamp()
       or proof.session_ref<>new.session_ref or proof.expires_at<=clock_timestamp()
       or new.expires_at>origin.expires_at or new.expires_at>proof.expires_at
    then raise exception 'Generation challenge lacks current original Desktop proof and permanent owner'; end if;
    if (new.intent->>'schemaVersion') is distinct from '1' or (new.intent->>'operationId') is distinct from new.operation_id::text
       or (new.intent->>'taskId') is distinct from new.task_id::text or (new.intent->>'executionInstanceId') is distinct from new.execution_instance_id::text
       or (new.intent->>'expectedVersion') is distinct from new.expected_version::text or (new.intent->>'nativeThreadId') is distinct from new.native_thread_id
    then raise exception 'Generation challenge columns differ from original logical intent'; end if;
    return new;
end $function$
;

-- enterprise_ai_generation_closure_challenge_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_closure_challenge_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare logical text; a jsonb;
begin
    if tg_op='DELETE' then raise exception 'CLOSURE_CHALLENGE_RETAINED'; end if;
    if tg_op='INSERT' and new.consumed_at is not null then raise exception 'CLOSURE_CHALLENGE_PRECONSUMED'; end if;
    if tg_op='UPDATE' then
        if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at') or old.consumed_at is not null or new.consumed_at is null
        then raise exception 'CLOSURE_CHALLENGE_IMMUTABLE'; end if;
        new.consumed_at=clock_timestamp();if new.consumed_at>=old.expires_at then raise exception 'CLOSURE_CHALLENGE_EXPIRED'; end if;
    end if;
    if not enterprise_ai_generation_closure_owner_current(new) then raise exception 'CLOSURE_OWNER_UNAVAILABLE'; end if;
    a=new.intent->'activityEvidence';
    if new.intent->>'schemaVersion' is distinct from '1' or new.intent->>'operationId' is distinct from new.operation_id::text
        or new.intent->>'taskId' is distinct from new.task_id::text or new.intent->>'generation' is distinct from new.generation::text
        or new.intent->>'expectedVersion' is distinct from new.expected_version::text
        or new.intent->>'preparationOperationId' is distinct from new.preparation_operation_id::text
        or new.intent->>'lifecycleOperationId' is distinct from new.lifecycle_operation_id::text
        or new.intent->>'executionInstanceId' is distinct from new.execution_instance_id::text
        or coalesce(new.intent->>'nativeThreadId','') !~ '^[A-Za-z0-9._:-]{1,128}$'
        or coalesce(new.intent->>'nativeTurnId','') !~ '^[A-Za-z0-9._:-]{1,128}$'
        or coalesce(new.intent->>'nativeResult','') not in ('COMPLETED','FAILED','INTERRUPTED')
        or not ((a->>'schemaVersion'='1' and a->>'profile'='MAIN_NATIVE_TEXT_ACTIVITY_V1')
            or (a->>'schemaVersion'='2' and a->>'profile'='MAIN_NATIVE_WORKBENCH_ACTIVITY_V2'))
        or a->>'schemaVersion' is null or a->>'profile' is null
        or a->>'nativeThreadId' is distinct from new.intent->>'nativeThreadId'
        or a->>'nativeTurnId' is distinct from new.intent->>'nativeTurnId' or a->>'nativeResult' is distinct from new.intent->>'nativeResult'
        or coalesce(a->>'digest','') !~ '^[0-9a-f]{64}$'
        or coalesce(a->>'itemCount','') !~ '^[1-9][0-9]{0,3}$' or (a->>'itemCount')::integer>4096
        or coalesce(a->>'observedItemCount','') !~ '^(0|[1-9][0-9]{0,3})$' or (a->>'observedItemCount')::integer>(a->>'itemCount')::integer
    then raise exception 'CLOSURE_INTENT_INVALID'; end if;
    logical=format('{"schemaVersion":1,"operationId":"%s","taskId":"%s","generation":"%s","expectedVersion":"%s","preparationOperationId":"%s","lifecycleOperationId":"%s","executionInstanceId":"%s","nativeThreadId":"%s","nativeTurnId":"%s","nativeResult":"%s","activityEvidence":{"schemaVersion":%s,"profile":"%s","nativeThreadId":"%s","nativeTurnId":"%s","nativeResult":"%s","itemCount":%s,"observedItemCount":%s,"digest":"%s"}}',
        new.operation_id,new.task_id,new.generation,new.expected_version,new.preparation_operation_id,new.lifecycle_operation_id,new.execution_instance_id,
        new.intent->>'nativeThreadId',new.intent->>'nativeTurnId',new.intent->>'nativeResult',a->>'schemaVersion',a->>'profile',a->>'nativeThreadId',a->>'nativeTurnId',a->>'nativeResult',a->>'itemCount',a->>'observedItemCount',a->>'digest');
    if new.intent is distinct from logical::jsonb or new.body_hash<>encode(sha256(convert_to(logical,'UTF8')),'hex') then raise exception 'CLOSURE_CANONICAL_INTENT_INVALID'; end if;
    return new;
end $function$
;

-- enterprise_ai_generation_closure_complete

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_closure_complete()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare c enterprise_ai_generation_closure_challenge;
begin
    select * into c from enterprise_ai_generation_closure_challenge where operation_id=new.operation_id;
    if new.state='ACCEPTED' and (not enterprise_ai_generation_closure_source_valid(new.operation_id) or not enterprise_ai_generation_closure_operations_clear(new.operation_id)
        or not exists(select 1 from enterprise_ai_generation g join enterprise_ai_task t on t.id=g.task_id
            join enterprise_ai_task_generation_clock k on k.task_id=g.task_id and k.generation=g.generation
            where g.task_id=c.task_id and g.generation=c.generation and g.state='CLOSED' and (g.native_turn_id=c.intent->>'nativeTurnId' or exists(select 1 from enterprise_ai_generation_preparation p
                join enterprise_ai_goal_turn_activation ga using(task_id,generation) where p.task_id=g.task_id and p.generation=g.generation
                    and p.execution_mode='GOAL' and ga.native_thread_id=g.thread_id and ga.native_turn_id=c.intent->>'nativeTurnId'))
            and g.thread_id=c.intent->>'nativeThreadId' and t.state='CLOSED' and t.version=c.expected_version+1
            and k.state='CLOSED' and k.closure_operation_id=new.operation_id and k.closed_at=new.created_at))
    then raise exception 'CLOSURE_EXACT_EFFECTS_REQUIRED'; end if;
    return null;
end $function$
;

-- enterprise_ai_generation_closure_consumption_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_closure_consumption_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.consumed_at is not null and not exists(select 1 from enterprise_ai_generation_closure_receipt where operation_id=new.operation_id) then raise exception 'CLOSURE_ORIGINAL_RECEIPT_REQUIRED'; end if;
    return null;
end $function$
;

-- enterprise_ai_generation_closure_error

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_closure_error(operation uuid)
 RETURNS character varying
 LANGUAGE plpgsql
AS $function$
declare c enterprise_ai_generation_closure_challenge;
begin
    select * into c from enterprise_ai_generation_closure_challenge where operation_id=operation;
    if c.id is null then return 'CLOSURE_SOURCE_UNAVAILABLE'; end if;
    if exists(select 1 from enterprise_ai_generation_closure_receipt where task_id=c.task_id and generation=c.generation and state='ACCEPTED') then return 'CLOSURE_ALREADY_RECORDED'; end if;
    if not exists(select 1 from enterprise_ai_task where id=c.task_id and version=c.expected_version) then return 'CLOSURE_TASK_VERSION_CONFLICT'; end if;
    if not enterprise_ai_generation_closure_source_valid(operation)
        or not exists(select 1 from enterprise_ai_generation g join enterprise_ai_task t on t.id=g.task_id where g.task_id=c.task_id and g.generation=c.generation
            and ((g.state='RUNNING' and t.state='RUNNING') or (g.state='PREPARED' and g.native_turn_id is null and t.state='READY')))
    then return 'CLOSURE_SOURCE_UNAVAILABLE'; end if;
    if not enterprise_ai_generation_closure_operations_clear(operation) then return 'CLOSURE_OPERATIONS_UNRESOLVED'; end if;
    if not exists(select 1 from enterprise_ai_task_generation_clock k join enterprise_ai_task_execution_pointer p using(task_id)
        where k.task_id=c.task_id and k.generation=c.generation and k.state='OPEN' and k.opened_at<=clock_timestamp()
        and k.native_thread_id=c.intent->>'nativeThreadId' and p.generation=k.generation and p.native_thread_id=k.native_thread_id)
    then return 'CLOSURE_CLOCK_UNAVAILABLE'; end if;
    return null;
end $function$
;

-- enterprise_ai_generation_closure_operations_clear

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_closure_operations_clear(operation uuid)
 RETURNS boolean
 LANGUAGE sql
AS $function$
    select exists(select 1 from enterprise_ai_generation_closure_challenge c where c.operation_id=operation
        and not exists(select 1 from enterprise_ai_native_request_hold h where h.task_id=c.task_id and
            (h.state in ('HELD','CONFIRMED','SEND_CLAIMED','UNKNOWN') or (h.generation=c.generation and h.send_claimed_at is not null
                and (h.native_thread_id<>c.intent->>'nativeThreadId' or (h.native_turn_id<>c.intent->>'nativeTurnId' and not exists(
                    select 1 from enterprise_ai_generation_preparation p join enterprise_ai_native_turn_activation a using(task_id,generation)
                    where p.task_id=c.task_id and p.generation=c.generation and p.execution_mode='GOAL'
                        and (h.native_turn_id=a.native_turn_id or exists(select 1 from enterprise_ai_goal_turn_activation ga
                            where ga.task_id=p.task_id and ga.generation=p.generation and ga.native_turn_id=h.native_turn_id))))))))
        and not exists(select 1 from enterprise_ai_task_generation_clock k where k.task_id=c.task_id and k.generation<>c.generation and k.state<>'CLOSED'))
$function$
;

-- enterprise_ai_generation_closure_owner_current

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_closure_owner_current(c enterprise_ai_generation_closure_challenge)
 RETURNS boolean
 LANGUAGE sql
AS $function$
    select exists(select 1 from enterprise_ai_desktop_session s join enterprise_ai_execution_instance e on e.session_ref=s.ref
        join sys_user u on u.user_id=s.actor_id join enterprise_ai_desktop_task_owner o on o.actor_id=s.actor_id
        where s.ref=c.session_ref and e.id=c.execution_instance_id and s.actor_id=c.actor_id and o.task_id=c.task_id
            and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp() and e.expires_at>clock_timestamp()
            and c.expires_at<=least(s.expires_at,e.expires_at)
            and u.auth_version=s.auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null);
$function$
;

-- enterprise_ai_generation_closure_receipt_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_closure_receipt_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare c enterprise_ai_generation_closure_challenge; problem varchar;
begin
    if tg_op<>'INSERT' then raise exception 'CLOSURE_RECEIPT_IMMUTABLE'; end if;
    perform id from enterprise_instance where id=1 for update;perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into c from enterprise_ai_generation_closure_challenge where operation_id=new.operation_id;
    if c.consumed_at is null then raise exception 'CLOSURE_CHALLENGE_UNCONSUMED'; end if;
    perform id from enterprise_ai_task where id=c.task_id for update;
    problem=enterprise_ai_generation_closure_error(new.operation_id);
    if (new.state='ACCEPTED' and problem is not null) or (new.state='REJECTED' and new.error_code is distinct from problem)
    then raise exception 'CLOSURE_RECEIPT_SOURCE_INVALID'; end if;
    if (new.task_id is not null and new.task_id<>c.task_id) or (new.generation is not null and new.generation<>c.generation) then raise exception 'CLOSURE_RECEIPT_OWNER_INVALID'; end if;
    new.task_id=c.task_id;new.generation=c.generation;new.created_at=clock_timestamp();return new;
end $function$
;

-- enterprise_ai_generation_closure_source_valid

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_closure_source_valid(operation uuid)
 RETURNS boolean
 LANGUAGE sql
AS $function$
    select exists(select 1 from enterprise_ai_generation_closure_challenge c
        join enterprise_ai_generation_preparation p on p.operation_id=c.preparation_operation_id and p.task_id=c.task_id and p.generation=c.generation
        join enterprise_ai_generation g on g.task_id=p.task_id and g.generation=p.generation
        join enterprise_ai_native_credential k on k.id=p.credential_id
        join enterprise_ai_native_delivery d on d.id=p.delivery_id
        join enterprise_ai_generation_lifecycle_challenge lc on lc.operation_id=c.lifecycle_operation_id
        join enterprise_ai_generation_lifecycle_receipt lr on lr.operation_id=lc.operation_id
        left join enterprise_ai_native_turn_activation a on a.task_id=p.task_id and a.generation=p.generation
        where c.operation_id=operation and c.consumed_at is not null and c.expires_at>clock_timestamp()
        and enterprise_ai_generation_closure_owner_current(c) and p.runtime_actor_id=c.actor_id
        and p.runtime_session_ref=c.session_ref and p.runtime_execution_instance_id=c.execution_instance_id
        and p.runtime_key_fingerprint=(select key_fingerprint from enterprise_ai_execution_instance where id=c.execution_instance_id)
        and lc.task_id=c.task_id and lc.generation=c.generation and lc.preparation_operation_id=p.operation_id
        and lc.session_ref=c.session_ref and lc.execution_instance_id=c.execution_instance_id and lc.actor_id=c.actor_id
        and lc.consumed_at is not null and lr.state='ACCEPTED' and lc.intent->>'action'='NATIVE_TERMINAL'
        and lc.intent->>'nativeThreadId'=c.intent->>'nativeThreadId' and lc.intent->>'nativeTurnId'=c.intent->>'nativeTurnId'
        and lc.intent->>'nativeResult'=c.intent->>'nativeResult' and g.thread_id=c.intent->>'nativeThreadId'
        and k.contract_version='LITELLM_NATIVE_V1' and k.send_started_at is not null and k.native_fingerprint is not null
        and k.binding_id=p.binding_id and k.lease_id=p.lease_id and k.task_id=p.task_id and k.generation=p.generation
        and k.delivery_id=d.id and d.credential_id=k.id and d.claimed_at is not null
        and k.session_ref=p.runtime_session_ref and k.execution_instance_id=p.runtime_execution_instance_id
        and ((a.task_id is not null and a.preparation_operation_id=p.operation_id and a.native_thread_id=g.thread_id
                and g.native_turn_id=a.native_turn_id and (a.native_turn_id=c.intent->>'nativeTurnId' or
                    (p.execution_mode='GOAL' and exists(select 1 from enterprise_ai_goal_turn_activation ga
                        join enterprise_ai_native_request_hold gh on gh.id=ga.hold_id
                        where ga.task_id=p.task_id and ga.generation=p.generation and ga.native_thread_id=g.thread_id
                            and ga.native_turn_id=c.intent->>'nativeTurnId' and gh.confirmation_hash=ga.confirmation_hash and gh.send_claimed_at is not null)))
                and a.task_version_before=p.task_version and a.task_version_after=c.expected_version
                and exists(select 1 from enterprise_ai_native_request_hold h where h.id=a.hold_id and h.task_id=c.task_id and h.generation=c.generation
                    and h.credential_id=k.id and h.binding_id=p.binding_id and h.lease_id=p.lease_id and h.confirmation_hash=a.confirmation_hash
                    and h.native_thread_id=g.thread_id and h.native_turn_id=a.native_turn_id)
                and (c.intent->>'nativeResult'<>'COMPLETED' or exists(select 1 from enterprise_ai_native_request_hold h where h.id=a.hold_id and h.send_claimed_at is not null)))
            or (a.task_id is null and c.intent->>'nativeResult' in ('FAILED','INTERRUPTED') and c.expected_version=p.task_version
                and (g.native_turn_id is null or g.native_turn_id=c.intent->>'nativeTurnId')
                and not exists(select 1 from enterprise_ai_native_request_hold h where h.task_id=c.task_id and h.generation=c.generation and h.send_claimed_at is not null))))
$function$
;

-- enterprise_ai_generation_consumption_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_consumption_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.consumed_at is not null and not exists(select 1 from enterprise_ai_generation_control_receipt where operation_id=new.operation_id)
    then raise exception 'Consumed generation challenge requires its original receipt'; end if;
    return null;
end $function$
;

-- enterprise_ai_generation_continuation_complete

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_continuation_complete()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.generation>1 and (not enterprise_ai_generation_prior_closed(new.task_id,new.generation,
            (select native_thread_id from enterprise_ai_generation_challenge where operation_id=new.operation_id))
        or not enterprise_ai_prepared_credential_source_is_current(new.binding_id))
    then raise exception 'GENERATION_CONTINUATION_SOURCE_UNAVAILABLE'; end if;
    return null;
end $function$
;

-- enterprise_ai_generation_execution_mode_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_execution_mode_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.execution_mode is distinct from coalesce((select intent->>'executionMode' from enterprise_ai_generation_challenge where operation_id=new.operation_id),'TURN')
    then raise exception 'GENERATION_EXECUTION_MODE_SOURCE_INVALID'; end if;
    return new;
end $function$
;

-- enterprise_ai_generation_lifecycle_challenge_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_lifecycle_challenge_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare logical text;
begin
    if tg_op='DELETE' then raise exception 'LIFECYCLE_CHALLENGE_RETAINED'; end if;
    if tg_op='INSERT' and new.consumed_at is not null then raise exception 'LIFECYCLE_CHALLENGE_PRECONSUMED'; end if;
    if tg_op='UPDATE' then
        if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at') or old.consumed_at is not null or new.consumed_at is null
        then raise exception 'LIFECYCLE_CHALLENGE_IMMUTABLE'; end if;
        new.consumed_at=clock_timestamp();
        if new.consumed_at>=old.expires_at then raise exception 'LIFECYCLE_CHALLENGE_EXPIRED'; end if;
    end if;
    if not enterprise_ai_generation_lifecycle_owner_current(new) then raise exception 'LIFECYCLE_OWNER_UNAVAILABLE'; end if;
    if (new.intent->>'schemaVersion') is distinct from '1' or (new.intent->>'operationId') is distinct from new.operation_id::text
        or (new.intent->>'taskId') is distinct from new.task_id::text or (new.intent->>'generation') is distinct from new.generation::text
        or (new.intent->>'preparationOperationId') is distinct from new.preparation_operation_id::text
        or (new.intent->>'executionInstanceId') is distinct from new.execution_instance_id::text
        or coalesce(new.intent->>'nativeThreadId','') !~ '^[A-Za-z0-9._:-]{1,128}$'
        or (new.intent->>'nativeTurnId' is not null and (new.intent->>'nativeTurnId') !~ '^[A-Za-z0-9._:-]{1,128}$')
        or coalesce(new.intent->>'action','') not in ('STOP','NATIVE_TERMINAL')
        or (new.intent->>'action'='STOP' and new.intent->'nativeResult' is distinct from 'null'::jsonb)
        or (new.intent->>'action'='NATIVE_TERMINAL' and (new.intent->>'nativeTurnId' is null or coalesce(new.intent->>'nativeResult','') not in ('COMPLETED','FAILED','INTERRUPTED')))
    then raise exception 'LIFECYCLE_INTENT_INVALID'; end if;
    logical=format('{"schemaVersion":1,"operationId":"%s","taskId":"%s","generation":"%s","preparationOperationId":"%s","executionInstanceId":"%s","nativeThreadId":"%s","nativeTurnId":%s,"action":"%s","nativeResult":%s}',
        new.operation_id,new.task_id,new.generation,new.preparation_operation_id,new.execution_instance_id,new.intent->>'nativeThreadId',coalesce((new.intent->'nativeTurnId')::text,'null'),new.intent->>'action',coalesce((new.intent->'nativeResult')::text,'null'));
    if new.intent is distinct from logical::jsonb or new.body_hash<>encode(sha256(convert_to(logical,'UTF8')),'hex') then raise exception 'LIFECYCLE_CANONICAL_INTENT_INVALID'; end if;
    return new;
end $function$
;

-- enterprise_ai_generation_lifecycle_consumption_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_lifecycle_consumption_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.consumed_at is not null and not exists(select 1 from enterprise_ai_generation_lifecycle_receipt where operation_id=new.operation_id)
    then raise exception 'LIFECYCLE_ORIGINAL_RECEIPT_REQUIRED'; end if;
    return null;
end $function$
;

-- enterprise_ai_generation_lifecycle_owner_current

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_lifecycle_owner_current(c enterprise_ai_generation_lifecycle_challenge)
 RETURNS boolean
 LANGUAGE sql
AS $function$
    select exists(select 1 from enterprise_ai_desktop_session s join enterprise_ai_execution_instance e on e.session_ref=s.ref
        join sys_user u on u.user_id=s.actor_id join enterprise_ai_desktop_task_owner o on o.actor_id=s.actor_id
        where s.ref=c.session_ref and e.id=c.execution_instance_id and s.actor_id=c.actor_id and o.task_id=c.task_id
            and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp() and e.expires_at>clock_timestamp()
            and c.expires_at<=least(s.expires_at,e.expires_at)
            and u.auth_version=s.auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null);
$function$
;

-- enterprise_ai_generation_lifecycle_receipt_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_lifecycle_receipt_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare c enterprise_ai_generation_lifecycle_challenge;
begin
    if tg_op<>'INSERT' then raise exception 'LIFECYCLE_RECEIPT_IMMUTABLE'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into c from enterprise_ai_generation_lifecycle_challenge where operation_id=new.operation_id;
    if c.consumed_at is null then raise exception 'LIFECYCLE_CHALLENGE_UNCONSUMED'; end if;
    if new.state='ACCEPTED' then
        if not enterprise_ai_generation_lifecycle_source_is_owned(new.operation_id) then raise exception 'LIFECYCLE_SOURCE_UNAVAILABLE'; end if;
        if exists(select 1 from enterprise_ai_generation_lifecycle_challenge prior_c join enterprise_ai_generation_lifecycle_receipt r using(operation_id)
            where prior_c.task_id=c.task_id and prior_c.generation=c.generation and prior_c.intent->>'action'=c.intent->>'action' and r.state='ACCEPTED')
        then raise exception 'LIFECYCLE_ALREADY_RECORDED'; end if;
    end if;
    new.created_at=clock_timestamp();return new;
end $function$
;

-- enterprise_ai_generation_lifecycle_source_is_owned

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_lifecycle_source_is_owned(operation uuid)
 RETURNS boolean
 LANGUAGE sql
AS $function$
    select exists(select 1 from enterprise_ai_generation_lifecycle_challenge c
        join enterprise_ai_generation_preparation p on p.operation_id=c.preparation_operation_id and p.task_id=c.task_id and p.generation=c.generation
        join enterprise_ai_generation g on g.task_id=p.task_id and g.generation=p.generation
        join enterprise_ai_desktop_session s on s.ref=c.session_ref
        where c.operation_id=operation and enterprise_ai_generation_lifecycle_owner_current(c) and p.runtime_actor_id=c.actor_id
            and g.thread_id=c.intent->>'nativeThreadId'
            and (c.intent->>'nativeTurnId' is null or g.native_turn_id is null or g.native_turn_id=c.intent->>'nativeTurnId'
                or (p.execution_mode='GOAL' and exists(select 1 from enterprise_ai_goal_turn_activation ga where ga.task_id=p.task_id and ga.generation=p.generation
                    and ga.native_thread_id=g.thread_id and ga.native_turn_id=c.intent->>'nativeTurnId')))
            and (c.intent->>'action'='STOP' or (p.runtime_session_ref=c.session_ref and p.runtime_execution_instance_id=c.execution_instance_id and p.runtime_auth_version=s.auth_version)));
$function$
;

-- enterprise_ai_generation_preparation_complete

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_preparation_complete()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare task uuid; gen bigint; p enterprise_ai_generation_preparation;
begin
    task=new.task_id;gen=new.generation;
    if tg_table_name='enterprise_ai_generation' then
        if new.state<>'PREPARED' then return null; end if;
    end if;
    select * into p from enterprise_ai_generation_preparation where task_id=task and generation=gen;
    if p.operation_id is null or p.runtime_expires_at<=clock_timestamp()
        or not exists(select 1 from enterprise_ai_task where id=task and state='READY' and version=p.task_version)
        or not exists(select 1 from enterprise_ai_desktop_session s join enterprise_ai_execution_instance e on e.session_ref=s.ref
            where s.ref=p.runtime_session_ref and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp()
            and e.id=p.runtime_execution_instance_id and e.expires_at>clock_timestamp())
        or not exists(select 1 from enterprise_ai_generation_control_receipt r where r.operation_id=p.operation_id and r.state='PREPARED'
            and r.generation=gen and r.task_id=task and r.task_version=p.task_version)
        or not exists(select 1 from enterprise_ai_binding_lease l where l.id=p.lease_id and l.binding_id=p.binding_id and l.task_id=task and l.generation=gen
            and l.state='LIVE' and l.sequence=1 and l.expires_at>clock_timestamp() and l.policy_epoch=p.policy_epoch
            and l.session_ref=p.runtime_session_ref and l.execution_instance_id=p.runtime_execution_instance_id)
        or not exists(select 1 from enterprise_ai_native_credential c where c.id=p.credential_id and c.delivery_id=p.delivery_id
            and c.binding_id=p.binding_id and c.lease_id=p.lease_id and c.task_id=task and c.generation=gen
            and c.state='ISSUING' and c.version=1 and c.protocol='RESPONSES' and c.send_started_at is null and c.native_fingerprint is null)
        or exists(select 1 from enterprise_ai_native_delivery where id=p.delivery_id)
    then raise exception 'GENERATION_PREPARATION_INCOMPLETE'; end if;
    return null;
end $function$
;

-- enterprise_ai_generation_preparation_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_preparation_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare c enterprise_ai_generation_challenge; s enterprise_ai_desktop_session; e enterprise_ai_execution_instance;
    g enterprise_ai_generation; t enterprise_ai_task; b enterprise_ai_binding; control enterprise_ai_control_state;
begin
    select * into c from enterprise_ai_generation_challenge where operation_id=new.operation_id;
    select * into s from enterprise_ai_desktop_session where ref=c.session_ref;
    select * into e from enterprise_ai_execution_instance where id=c.execution_instance_id;
    select * into g from enterprise_ai_generation where task_id=new.task_id and generation=new.generation;
    select * into t from enterprise_ai_task where id=new.task_id for update;
    select * into b from enterprise_ai_binding where id=new.binding_id;
    select * into control from enterprise_ai_control_state where instance_id=1;
    if c.id is null or c.consumed_at is null or c.task_id<>new.task_id or new.task_version<>c.expected_version+1 or t.version<>new.task_version
        or t.state<>'READY' or g.state<>'PREPARED' or g.native_turn_id is not null or g.thread_id<>c.native_thread_id
        or g.session_ref<>c.session_ref or g.execution_instance_id<>c.execution_instance_id
        or b.task_id<>new.task_id or b.generation<>new.generation or b.state<>'PENDING' or b.purpose<>'BUSINESS'
        or new.policy_epoch<>control.policy_epoch or new.catalog_version<>control.catalog_version or g.policy_epoch<>new.policy_epoch
        or (c.intent->>'contextMode') is distinct from 'REUSE'
        or (new.generation=1 and (c.intent->'resumeFromGeneration') is distinct from 'null'::jsonb)
        or (new.generation>1 and ((c.intent->>'resumeFromGeneration') is distinct from (new.generation-1)::text
            or not enterprise_ai_generation_prior_closed(new.task_id,new.generation,c.native_thread_id)
            or not exists(select 1 from enterprise_ai_generation_closure_receipt r join enterprise_ai_generation_closure_challenge previous using(operation_id)
                join enterprise_ai_task_generation_clock k on k.closure_operation_id=r.operation_id
                where r.operation_id=new.predecessor_closure_operation_id and r.state='ACCEPTED' and r.task_id=new.task_id
                and r.generation=new.generation-1 and k.task_id=new.task_id and k.generation=r.generation and k.state='CLOSED'
                and previous.expected_version+1=c.expected_version)))
        or (c.intent->'selection'->>'modelId') is distinct from g.model_id::text
        or (c.intent->'selection'->>'revision') is distinct from g.model_revision::text
        or (c.intent->'selection'->>'priceRevision') is distinct from new.price_revision::text
        or (c.intent->'selection'->>'policyEpoch') is distinct from new.policy_epoch::text
        or (c.intent->'selection'->>'catalogVersion') is distinct from new.catalog_version::text
        or (c.intent->'selection'->>'capabilityDigest') is distinct from new.capability_digest
    then raise exception 'GENERATION_PREPARATION_ORIGIN_INVALID'; end if;
    if s.ref is null or e.id is null or s.purpose<>'NORMAL' or s.revoked_at is not null or s.expires_at<=clock_timestamp()
        or e.session_ref<>s.ref or e.expires_at<=clock_timestamp() or new.runtime_actor_id<>c.actor_id or new.runtime_actor_id<>s.actor_id
        or new.runtime_auth_version<>s.auth_version or new.runtime_session_ref<>s.ref or new.runtime_execution_instance_id<>e.id
        or new.runtime_key_fingerprint<>e.key_fingerprint or coalesce(new.runtime_qualified_at,new.business_checked_at)>clock_timestamp() or new.runtime_expires_at<=clock_timestamp()
        or new.runtime_enterprise_id is distinct from (select public_id from enterprise_ai_desktop_identity where instance_id=s.instance_id)
    then raise exception 'GENERATION_PREPARATION_QUALIFICATION_INVALID'; end if;
    if new.admission_profile='TRUSTED_MAIN_V1' and (new.runtime_expires_at>least(s.expires_at,e.expires_at)
        or new.business_checked_at<clock_timestamp()-interval '10 seconds')
    then raise exception 'GENERATION_PREPARATION_BUSINESS_SCOPE_INVALID'; end if;
    if not exists(select 1 from enterprise_ai_task_execution_limit l join enterprise_ai_task_execution_pointer p using(task_id)
        where l.task_id=new.task_id and l.policy_ref=new.limit_policy_ref and p.generation=new.generation and p.native_thread_id=c.native_thread_id and p.version=new.generation+1)
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_price_revision pr on pr.model_id=m.id and pr.model_revision=m.active_revision and pr.revision=m.active_price_revision
            where m.id=g.model_id and m.active_revision=g.model_revision and m.active_price_revision=new.price_revision)
    then raise exception 'GENERATION_PREPARATION_CURRENT_SOURCE_INVALID'; end if;
    new.created_at=clock_timestamp();return new;
end $function$
;

-- enterprise_ai_generation_prior_closed

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_prior_closed(task uuid, next_generation bigint, native_thread text)
 RETURNS boolean
 LANGUAGE sql
AS $function$
    select next_generation>1 and next_generation<9223372036854775807
        and (select count(*) from enterprise_ai_generation where task_id=task and generation<next_generation)=next_generation-1
        and not exists(select 1 from enterprise_ai_generation where task_id=task and generation>next_generation)
        and not exists(select 1 from enterprise_ai_task_generation_clock where task_id=task and generation>next_generation)
        and not exists(select 1 from enterprise_ai_generation g
            left join enterprise_ai_task_generation_clock k on k.task_id=g.task_id and k.generation=g.generation
            left join enterprise_ai_generation_closure_receipt r on r.operation_id=k.closure_operation_id
            where g.task_id=task and g.generation<next_generation and (g.state<>'CLOSED' or g.thread_id is distinct from native_thread
                or k.state is distinct from 'CLOSED' or k.native_thread_id is distinct from g.thread_id
                or r.state is distinct from 'ACCEPTED' or r.task_id is distinct from g.task_id or r.generation is distinct from g.generation
                or k.closed_at is distinct from r.created_at))
        and not exists(select 1 from enterprise_ai_native_request_hold h where h.task_id=task and h.generation<next_generation
            and h.state in ('HELD','CONFIRMED','SEND_CLAIMED','UNKNOWN'))
$function$
;

-- enterprise_ai_generation_receipt_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_receipt_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare challenge enterprise_ai_generation_challenge; task enterprise_ai_task;
begin
    if tg_op<>'INSERT' then raise exception 'Generation control receipt is immutable'; end if;
    select * into challenge from enterprise_ai_generation_challenge where operation_id=new.operation_id;
    select * into task from enterprise_ai_task where id=new.task_id;
    if challenge.id is null or task.id is null or challenge.consumed_at is null or challenge.task_id<>new.task_id or task.version<>new.task_version
    then raise exception 'Generation receipt lacks consumed original challenge and observed task version'; end if;
    if new.state='PREPARED' then
        if not exists(select 1 from enterprise_ai_generation_preparation p where p.operation_id=new.operation_id and p.task_id=new.task_id
            and p.generation=new.generation and p.task_version=new.task_version) then raise exception 'GENERATION_PREPARATION_RECEIPT_SOURCE_REQUIRED'; end if;
    elsif exists(select 1 from enterprise_ai_generation_preparation where operation_id=new.operation_id)
        or (new.http_status=503)<>(new.error_code in ('RUNTIME_QUALIFICATION_UNAVAILABLE','GENERATION_PREPARATION_UNAVAILABLE','TASK_LIMITS_NOT_CONFIGURED','TASK_COUNTERS_UNAVAILABLE'))
    then raise exception 'Generation receipt error status is inconsistent'; end if;
    return new;
end $function$
;

-- enterprise_ai_goal_turn_activation_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_goal_turn_activation_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if not exists(select 1 from enterprise_ai_native_request_hold h
        join enterprise_ai_generation_preparation p on p.task_id=h.task_id and p.generation=h.generation
        join enterprise_ai_native_turn_activation a on a.task_id=p.task_id and a.generation=p.generation
        where h.id=new.hold_id and h.state='CONFIRMED' and h.confirmation_hash=new.confirmation_hash
            and p.execution_mode='GOAL' and h.task_id=new.task_id and h.generation=new.generation
            and h.native_thread_id=new.native_thread_id and h.native_turn_id=new.native_turn_id
            and a.native_thread_id=h.native_thread_id and a.native_turn_id<>h.native_turn_id
            and enterprise_ai_native_turn_hold_source_is_current(h.id,false))
        or exists(select 1 from enterprise_ai_generation g where g.task_id=new.task_id and g.thread_id=new.native_thread_id and g.native_turn_id=new.native_turn_id)
        or exists(select 1 from enterprise_ai_native_request_hold h where h.task_id=new.task_id and h.generation=new.generation
            and h.native_turn_id<>new.native_turn_id and h.state in ('HELD','CONFIRMED','SEND_CLAIMED','UNKNOWN'))
    then raise exception 'GOAL_TURN_ACTIVATION_SOURCE_INVALID'; end if;
    new.activated_at=clock_timestamp();return new;
end $function$
;

-- enterprise_ai_native_authentication_credential_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_authentication_credential_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.contract_version='LITELLM_NATIVE_V1' and (tg_op='INSERT' or new.state in ('ISSUE_UNKNOWN','ACTIVE'))
        and enterprise_ai_native_authentication_is_terminated(new.task_id,new.generation)
    then raise exception 'NATIVE_AUTHENTICATION_TERMINATED'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_authentication_delivery_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_authentication_delivery_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.state in ('AVAILABLE','CLAIMING','CLAIMED') and exists(select 1 from enterprise_ai_native_credential c
        where c.id=new.credential_id and c.contract_version='LITELLM_NATIVE_V1' and enterprise_ai_native_authentication_is_terminated(c.task_id,c.generation))
    then raise exception 'NATIVE_AUTHENTICATION_TERMINATED'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_authentication_dispatch_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_authentication_dispatch_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if (tg_op='INSERT' or new.state in ('CONFIRMED','SEND_CLAIMED')) and enterprise_ai_native_authentication_is_terminated(new.task_id,new.generation)
    then raise exception 'NATIVE_AUTHENTICATION_TERMINATED'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_authentication_failure_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_authentication_failure_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_AUTHENTICATION_FAILURE_RETAINED'; end if;
    if new.detected_at>clock_timestamp() or new.detected_at<clock_timestamp()-interval '10 seconds'
        or not exists(select 1 from enterprise_ai_native_request_hold h
            join enterprise_ai_gateway_service_identity i on i.id=h.service_id and i.gateway_id=h.gateway_id and i.state='LIVE'
            where h.id=new.hold_id and h.task_id=new.task_id and h.generation=new.generation
                and h.service_id=new.service_id and h.gateway_id=new.gateway_id
                and h.native_thread_id=new.native_thread_id and h.native_turn_id=new.native_turn_id)
    then raise exception 'NATIVE_AUTHENTICATION_FAILURE_ORIGIN_INVALID'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_authentication_is_terminated

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_authentication_is_terminated(task uuid, generation_number bigint)
 RETURNS boolean
 LANGUAGE sql
AS $function$
    select exists(select 1 from enterprise_ai_native_authentication_failure f where f.task_id=task and f.generation=generation_number)
        or exists(select 1 from enterprise_ai_native_credential_authentication_failure f where f.task_id=task and f.generation=generation_number)
$function$
;

-- enterprise_ai_native_budget_control_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_budget_control_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 perform id from enterprise_instance where id=1 for update;
 if tg_op='DELETE' then raise exception 'retained budget control'; end if;
 if tg_op='INSERT' then
  if new.version<>1 or new.operation_id is not null or not exists(select 1 from enterprise_ai_native_subject s where s.id=new.subject_ref and s.state='VERIFIED')
   then raise exception 'budget control starts with a verified subject'; end if;
 else
  if new.subject_ref<>old.subject_ref or new.version<>old.version+1 or new.operation_id is null or new.operation_id is not distinct from old.operation_id
   or exists(select 1 from enterprise_ai_operation o where o.id=old.operation_id and o.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED'))
   or not exists(select 1 from enterprise_ai_operation o join enterprise_ai_native_subject s on s.id=new.subject_ref
    where o.id=new.operation_id and o.kind='BUDGET_ADJUST' and o.execution_backend='LITELLM_DB_API' and o.state='ACCEPTED'
      and o.target_type=(case when s.subject_type='ORGANIZATION' then 'ENTERPRISE' else s.subject_type end) and o.target_id=s.subject_id
      and o.intent->>'baseVersion'=old.version::text)
   then raise exception 'budget control requires its next original operation'; end if;
 end if;
 return new;
end $function$
;

-- enterprise_ai_native_budget_intent_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_budget_intent_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare o enterprise_ai_operation%rowtype; s enterprise_ai_native_subject%rowtype;
begin
 if tg_op='DELETE' then raise exception 'retained native budget intent'; end if;
 perform id from enterprise_instance where id=1 for update;
 select * into o from enterprise_ai_operation where id=new.operation_id for update;
 select * into s from enterprise_ai_native_subject where id=new.subject_ref;
 if o.id is null or s.id is null or s.state<>'VERIFIED' or o.kind<>'BUDGET_ADJUST' or o.execution_backend<>'LITELLM_DB_API'
  or o.target_type<>(case when s.subject_type='ORGANIZATION' then 'ENTERPRISE' else s.subject_type end) or o.target_id<>s.subject_id
  or o.origin_command_id<>new.origin_command_id or o.actor_id<>new.actor_id or o.intent->>'baseVersion' is distinct from new.expected_version::text
  or (s.subject_type='ORGANIZATION' and new.budget_action<>'LIMIT')
 then raise exception 'budget intent requires its immutable operation and subject'; end if;
 if tg_op='INSERT' then
  if new.send_state<>'NOT_STARTED' or new.version<>1 or not exists(select 1 from enterprise_ai_native_budget_control c
   where c.subject_ref=s.id and c.operation_id=o.id and c.version=new.expected_version+1)
   or not exists(select 1 from enterprise_ai_impact_preview p where p.id=new.preview_id and p.actor_id=new.actor_id
     and p.action='BUDGET_ADJUST' and p.target_id=o.target_type||':'||o.target_id and p.expires_at>clock_timestamp()
     and p.request->>'expectedVersion'=new.expected_version::text
     and p.request->'proposed'->>'budgetAction'=new.budget_action
     and (p.request->'proposed'->>'budgetAmount')::numeric is not distinct from new.amount)
   then raise exception 'budget intent starts unsent with its reserved version'; end if;
  return new;
 end if;
 if (to_jsonb(new)-array['version','send_state','send_claim','sender_event_id','sender_worker_id','sender_fence','sender_operation_version',
      'sender_command_id','sender_actor_id','sender_auth_version','sender_session_ref','baseline','claimed_at','write_ack_at','observed_at','checked_at','last_check_state'])
   is distinct from
    (to_jsonb(old)-array['version','send_state','send_claim','sender_event_id','sender_worker_id','sender_fence','sender_operation_version',
      'sender_command_id','sender_actor_id','sender_auth_version','sender_session_ref','baseline','claimed_at','write_ack_at','observed_at','checked_at','last_check_state'])
  or new.version<>old.version+1 then raise exception 'immutable budget adjustment identity'; end if;
 if old.send_state='SEND_CLAIMED' and
  (new.send_state,new.send_claim,new.sender_event_id,new.sender_worker_id,new.sender_fence,new.sender_operation_version,
   new.sender_command_id,new.sender_actor_id,new.sender_auth_version,new.sender_session_ref,new.baseline,new.claimed_at) is distinct from
  (old.send_state,old.send_claim,old.sender_event_id,old.sender_worker_id,old.sender_fence,old.sender_operation_version,
   old.sender_command_id,old.sender_actor_id,old.sender_auth_version,old.sender_session_ref,old.baseline,old.claimed_at)
  then raise exception 'budget send claim cannot be released, rebound or replayed'; end if;
 if old.write_ack_at is not null and new.write_ack_at is distinct from old.write_ack_at then raise exception 'immutable budget ACK'; end if;
 if old.observed_at is not null and (new.observed_at is null or new.observed_at<old.observed_at) then raise exception 'budget observation cannot regress'; end if;
 if old.checked_at is not null and (new.checked_at is null or new.checked_at<old.checked_at) then raise exception 'budget check cannot regress'; end if;
 if old.send_state='NOT_STARTED' and new.send_state='SEND_CLAIMED' then
  if o.cancel_requested or o.state<>'RUNNING' or o.phase<>'APPLYING_NATIVE' or o.version<>new.sender_operation_version
   or new.sender_command_id<>o.origin_command_id or new.sender_actor_id<>o.actor_id or new.sender_auth_version<>o.actor_auth_version
   or new.sender_session_ref<>o.origin_session_ref
   or not exists(select 1 from enterprise_ai_integration_outbox e where e.id=new.sender_event_id and e.operation_id=o.id
    and e.event_type='EXECUTE' and e.worker_id=new.sender_worker_id and e.fence=new.sender_fence
    and e.claimed_operation_version=o.version and e.state='CLAIMED' and e.lease_until>clock_timestamp())
   or not exists(select 1 from enterprise_ai_origin_session a where a.ref=new.sender_session_ref and a.actor_id=new.sender_actor_id
    and a.auth_version=new.sender_auth_version and a.revoked_at is null and a.expires_at>clock_timestamp())
   or not exists(select 1 from enterprise_ai_native_budget_control c where c.subject_ref=s.id and c.operation_id=o.id and c.version=new.expected_version+1)
   or not (new.baseline ?& array['budgetId','resetAt','duration','minimumSpend','observedAt'])
   or new.baseline->>'resetAt' is null or new.baseline->>'observedAt' is null
   or new.baseline->>'budgetId' is distinct from s.budget_id or new.baseline->>'duration' is distinct from '1mo'
   or (new.baseline->>'resetAt')::timestamptz<=clock_timestamp()
   or (new.baseline->>'resetAt')::timestamptz is distinct from (date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai'
   or (new.baseline->>'observedAt')::timestamptz<clock_timestamp()-interval '30 seconds'
   or (new.baseline->>'observedAt')::timestamptz>clock_timestamp()+interval '5 seconds'
   or (new.baseline->>'minimumSpend')::numeric<0
   or new.baseline-array['budgetId','resetAt','duration','minimumSpend','observedAt']<>'{}'::jsonb
   then raise exception 'budget first send requires current fenced authority and unchanged future cycle'; end if;
 end if;
 return new;
end $function$
;

-- enterprise_ai_native_budget_receipt_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_budget_receipt_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if not exists(select 1 from enterprise_command c join enterprise_ai_native_subject s on s.id=new.subject_ref
  where c.command_id=new.origin_command_id and c.actor_id=new.actor_id and c.command_type='AI_NATIVE_BUDGET_ADJUST'
   and c.target=(case when s.subject_type='ORGANIZATION' then 'ENTERPRISE' else s.subject_type end)||':'||s.subject_id
   and c.result->>'operationId'=new.operation_id::text)
 then raise exception 'budget intent requires its matching committed receipt'; end if;
 return new;
end $function$
;

-- enterprise_ai_native_budget_subject_ready

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_budget_subject_ready()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if new.state='VERIFIED' then insert into enterprise_ai_native_budget_control(subject_ref) values(new.id) on conflict do nothing; end if;
 return new;
end $function$
;

-- enterprise_ai_native_credential_authentication_failure_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_credential_authentication_failure_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_CREDENTIAL_AUTHENTICATION_FAILURE_RETAINED'; end if;
    if new.detected_at>clock_timestamp() or new.detected_at<clock_timestamp()-interval '10 seconds'
        or not exists(select 1 from enterprise_ai_native_credential c
            join enterprise_ai_native_credential_gateway o on o.credential_id=c.id
            join enterprise_ai_gateway_service_identity i on i.id=o.service_id and i.gateway_id=o.gateway_id and i.state='LIVE'
            where c.id=new.credential_id and c.contract_version='LITELLM_NATIVE_V1' and c.protocol='RESPONSES' and c.native_fingerprint is not null
                and c.task_id=new.task_id and c.generation=new.generation and o.service_id=new.service_id and o.gateway_id=new.gateway_id)
    then raise exception 'NATIVE_CREDENTIAL_AUTHENTICATION_FAILURE_ORIGIN_INVALID'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_credential_cancel_fence

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_credential_cancel_fence()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    perform id from enterprise_instance where id=1 for update;
    insert into enterprise_ai_native_credential_reference_fence(provider_id,credential_version,operation_id,reason)
        select c.provider_id,c.credential_version,c.operation_id,'CANCELLED_ORIGIN'
        from enterprise_ai_native_provider_credential c where c.operation_id=new.id
        on conflict(provider_id,credential_version) do nothing;
    return new;
end $function$
;

-- enterprise_ai_native_credential_fence_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_credential_fence_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    perform id from enterprise_instance where id=1 for update;
    if tg_op<>'INSERT' then raise exception 'native credential admission closure is retained'; end if;
    if not exists(select 1 from enterprise_ai_operation o where o.id=new.operation_id and o.cancel_requested
        and o.kind='CREDENTIAL_REPLACE' and o.execution_backend='LITELLM_DB_API') then
        raise exception 'native credential admission closure requires original cancellation';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_credential_fenced_send_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_credential_fenced_send_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    perform id from enterprise_instance where id=1 for update;
    if old.send_state='NOT_STARTED' and new.send_state='SEND_CLAIMED'
        and exists(select 1 from enterprise_ai_native_credential_reference_fence f
            where f.provider_id=new.provider_id and f.credential_version=new.credential_version) then
        raise exception 'native credential admission is permanently closed';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_credential_gateway_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_credential_gateway_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_CREDENTIAL_GATEWAY_RETAINED'; end if;
    if new.created_at>clock_timestamp() or new.created_at<clock_timestamp()-interval '10 seconds'
        or not exists(select 1 from enterprise_ai_native_credential c where c.id=new.credential_id
            and c.contract_version='LITELLM_NATIVE_V1' and c.state='ISSUING' and c.send_started_at is null
            and c.xmin=pg_current_xact_id()::xid)
        or not exists(select 1 from enterprise_ai_gateway_service_identity i where i.id=new.service_id and i.gateway_id=new.gateway_id and i.state='LIVE')
    then raise exception 'NATIVE_CREDENTIAL_GATEWAY_ORIGIN_INVALID'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_credential_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_credential_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare owner record;
begin
 if tg_op='DELETE' then raise exception 'retained native credential'; end if;
 if tg_op='INSERT' then
  if new.state<>'ISSUING' or new.version<>1 or new.created_at>clock_timestamp() or new.created_at<clock_timestamp()-interval '10 seconds' then raise exception 'invalid initial credential intent'; end if;
 else
  if (to_jsonb(new)-array['state','version','send_started_at','native_fingerprint','native_expires_at','cleanup_state'])<>(to_jsonb(old)-array['state','version','send_started_at','native_fingerprint','native_expires_at','cleanup_state'])
   or new.version<>old.version+1 or (old.send_started_at is not null and new.send_started_at is distinct from old.send_started_at)
   or (old.native_fingerprint is not null and (new.native_fingerprint is distinct from old.native_fingerprint or new.native_expires_at is distinct from old.native_expires_at)) then raise exception 'immutable credential owner or native evidence'; end if;
  if not ((old.state='ISSUING' and new.state in ('ISSUE_UNKNOWN','REVOKED')) or (old.state='ISSUE_UNKNOWN' and new.state in ('ACTIVE','REVOKED'))
   or (old.state='ACTIVE' and new.state in ('REVOKED','EXPIRED')) or (old.state in ('REVOKED','EXPIRED') and new.state=old.state and old.cleanup_state='PENDING')) then raise exception 'credential transition cannot revive or repeat create'; end if;
  if old.send_started_at is null and new.send_started_at is not null and (new.state<>'ISSUE_UNKNOWN' or new.send_started_at>clock_timestamp() or new.send_started_at<clock_timestamp()-interval '10 seconds') then raise exception 'send intent must precede the single side effect'; end if;
  if new.cleanup_state='CONFIRMED' and new.native_fingerprint is null and new.send_started_at is not null then raise exception 'unknown send cannot be declared absent'; end if;
 end if;
 if tg_op='INSERT' or new.state='ACTIVE' then
  select l.*,b.state binding_state,b.model_id,b.model_revision from enterprise_ai_binding_lease l join enterprise_ai_binding b on b.id=l.binding_id where l.id=new.lease_id into owner;
  if not found or owner.binding_id<>new.binding_id or owner.task_id<>new.task_id or owner.generation<>new.generation or owner.session_ref<>new.session_ref
   or owner.execution_instance_id<>new.execution_instance_id or owner.state<>'LIVE' or owner.expires_at<=clock_timestamp()
   or owner.binding_state not in ('PENDING','ACTIVE') or new.route<>('dw-model-'||owner.model_id||'-r'||owner.model_revision||'-p'||new.native_price_revision) then raise exception 'credential differs from original temporal owner'; end if;
  if new.state='ACTIVE' and ((owner.binding_state<>'ACTIVE' and not (owner.binding_state='PENDING' and enterprise_ai_prepared_credential_source_is_current(new.binding_id))) or new.native_expires_at<=clock_timestamp() or not exists(select 1 from enterprise_ai_native_delivery d where d.id=new.delivery_id and d.credential_id=new.id and d.state='AVAILABLE' and d.expires_at>clock_timestamp() and d.expires_at<=least(new.native_expires_at,owner.expires_at))) then raise exception 'credential activation needs original bounded delivery'; end if;
 end if;
 return new;
end $function$
;

-- enterprise_ai_native_credential_initial_fence

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_credential_initial_fence()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if exists(select 1 from enterprise_ai_operation o where o.id=new.operation_id and o.cancel_requested) then
        insert into enterprise_ai_native_credential_reference_fence(provider_id,credential_version,operation_id,reason)
            values(new.provider_id,new.credential_version,new.operation_id,'CANCELLED_ORIGIN');
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_delivery_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_delivery_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if tg_op='DELETE' then raise exception 'retained native delivery'; end if;
 if tg_op='INSERT' then
  if new.state<>'AVAILABLE' or new.version<>1 or new.claim_nonce is not null or new.claimed_at is not null or new.created_at>clock_timestamp() or new.created_at<clock_timestamp()-interval '10 seconds' then raise exception 'invalid original delivery'; end if;
 else
  if (to_jsonb(new)-array['state','version','claim_nonce','claim_started_at','claimed_at'])<>(to_jsonb(old)-array['state','version','claim_nonce','claim_started_at','claimed_at']) or new.version<>old.version+1
   or (old.claim_nonce is not null and (new.claim_nonce is distinct from old.claim_nonce or new.claim_started_at is distinct from old.claim_started_at))
   or (old.claimed_at is not null and new.claimed_at is distinct from old.claimed_at) then raise exception 'immutable delivery owner or original expiry'; end if;
  if not ((old.state='AVAILABLE' and new.state in ('CLAIMING','INVALIDATED')) or (old.state='CLAIMING' and new.state in ('CLAIMED','INVALIDATED')) or (old.state='CLAIMED' and new.state='INVALIDATED')) then raise exception 'one-time delivery cannot reopen'; end if;
  if new.state='CLAIMING' and (old.expires_at<=clock_timestamp() or new.claim_started_at>clock_timestamp() or new.claim_started_at<clock_timestamp()-interval '10 seconds') then raise exception 'invalid or expired claim'; end if;
  if new.state='CLAIMED' and (new.claimed_at>clock_timestamp() or new.claimed_at<clock_timestamp()-interval '10 seconds' or new.expires_at<=clock_timestamp()) then raise exception 'invalid or expired confirmation'; end if;
 end if;
 return new;
end $function$
;

-- enterprise_ai_native_event_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_event_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if tg_table_name='enterprise_ai_native_credential_event' then
  if not exists(select 1 from enterprise_ai_native_credential c where c.id=new.credential_id and c.version=new.version and c.state=new.state and c.cleanup_state=new.cleanup_state) then raise exception 'credential event differs from current transition'; end if;
 else
  if not exists(select 1 from enterprise_ai_native_delivery d where d.id=new.delivery_id and d.version=new.version and d.state=new.state) then raise exception 'delivery event differs from current transition'; end if;
 end if;
 return new;
end $function$
;

-- enterprise_ai_native_execution_key_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_execution_key_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare credential uuid;
begin
 if tg_table_name='enterprise_ai_native_credential' then
    if tg_op='UPDATE' and new.state not in ('ISSUE_UNKNOWN','ACTIVE') then return null; end if;
    credential=new.id;
 else
    if new.state='INVALIDATED' then return null; end if;
    credential=new.credential_id;
    if not exists(select 1 from enterprise_ai_native_credential c where c.id=credential and c.contract_version='LITELLM_NATIVE_V1') then return null; end if;
 end if;
 if not enterprise_ai_native_execution_key_is_current(credential) then raise exception 'native Key subject or price snapshot is no longer current'; end if;
 return null;
end $function$
;

-- enterprise_ai_native_execution_key_is_current

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_execution_key_is_current(credential uuid)
 RETURNS boolean
 LANGUAGE sql
AS $function$
 select exists(select 1 from enterprise_ai_native_credential c join enterprise_ai_binding b on b.id=c.binding_id
    join enterprise_ai_task t on t.id=b.task_id join enterprise_ai_model m on m.id=b.model_id
    join enterprise_ai_price_revision p on (p.model_id,p.model_revision,p.revision)=(c.native_model_id,c.native_model_revision,c.native_price_revision)
    join enterprise_ai_native_model_revision n on (n.model_id,n.model_revision,n.price_revision)=(p.model_id,p.model_revision,p.revision)
    where c.id=credential and c.contract_version='LITELLM_NATIVE_V1' and t.subject_type='USER' and t.subject_id=c.native_user_id::text and b.purpose='BUSINESS'
    and b.model_id=c.native_model_id and b.model_revision=c.native_model_revision and c.route=n.route
    and m.active_revision=c.native_model_revision and m.active_price_revision=c.native_price_revision and p.cost_source='LITELLM_NATIVE' and p.currency='CNY'
    and exists(select 1 from enterprise_ai_native_model_credential mc join enterprise_ai_native_provider_credential source on source.operation_id=mc.credential_operation_id
        join enterprise_ai_operation o on o.id=source.operation_id join enterprise_ai_provider provider on provider.id=source.provider_id
        where (mc.model_id,mc.model_revision,mc.price_revision)=(n.model_id,n.model_revision,n.price_revision)
        and source.send_state='SEND_CLAIMED' and source.write_ack_at is not null and not o.cancel_requested and o.state not in ('FAILED','CANCELLED')
        and provider.state<>'ARCHIVED' and not exists(select 1 from enterprise_ai_native_credential_reference_fence f
            where f.provider_id=source.provider_id and f.credential_version=source.credential_version))
    and c.native_binding=enterprise_ai_native_key_binding(c.native_user_id));
$function$
;

-- enterprise_ai_native_fleet_observation_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_fleet_observation_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op<>'INSERT' then raise exception 'original signed fleet observation is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'fleet observation requires READ COMMITTED'; end if;
    perform id from enterprise_instance where id=1 for update;
    new.recorded_at:=clock_timestamp();
    if new.enterprise_id is distinct from (select public_id from enterprise_ai_desktop_identity where instance_id=1)
        or new.finished_at>new.recorded_at or new.usable_until<=new.recorded_at
        or cardinality(new.host_ids)<>(select count(distinct h) from unnest(new.host_ids) h)
        or exists(select 1 from enterprise_ai_native_fleet_observation o where o.collector_id=new.collector_id
            and o.manifest_sha256=new.manifest_sha256 and o.finished_at>=new.started_at)
        then raise exception 'fleet observation scope, time or source ordering mismatch'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_gateway_failure_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_gateway_failure_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if exists(select 1 from enterprise_ai_native_request_hold h join enterprise_ai_native_credential c on c.id=h.credential_id
            where h.id=new.hold_id and c.contract_version='LITELLM_NATIVE_V1')
        and not exists(select 1 from enterprise_ai_native_request_hold h join enterprise_ai_native_credential_gateway o on o.credential_id=h.credential_id
            join enterprise_ai_gateway_service_identity i on i.id=o.service_id and i.gateway_id=o.gateway_id and i.state='LIVE'
            where h.id=new.hold_id and o.service_id=new.service_id and o.gateway_id=new.gateway_id)
    then raise exception 'NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_gateway_hold_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_gateway_hold_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if (tg_op='INSERT' or new.state in ('CONFIRMED','SEND_CLAIMED'))
        and exists(select 1 from enterprise_ai_native_credential c where c.id=new.credential_id and c.contract_version='LITELLM_NATIVE_V1')
        and not exists(select 1 from enterprise_ai_native_credential_gateway o join enterprise_ai_gateway_service_identity i
            on i.id=o.service_id and i.gateway_id=o.gateway_id and i.state='LIVE'
            where o.credential_id=new.credential_id and o.service_id=new.service_id and o.gateway_id=new.gateway_id)
    then raise exception 'NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_gateway_issue_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_gateway_issue_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.contract_version='LITELLM_NATIVE_V1' and old.send_started_at is null and new.send_started_at is not null
        and not exists(select 1 from enterprise_ai_native_credential_gateway o join enterprise_ai_gateway_service_identity i
            on i.id=o.service_id and i.gateway_id=o.gateway_id and i.state='LIVE' where o.credential_id=new.id)
    then raise exception 'NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_generation_is_fenced

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_generation_is_fenced(task uuid, gen bigint)
 RETURNS boolean
 LANGUAGE sql
AS $function$
    select exists(select 1 from enterprise_ai_generation_lifecycle_challenge c join enterprise_ai_generation_lifecycle_receipt r using(operation_id)
        where c.task_id=task and c.generation=gen and r.state='ACCEPTED');
$function$
;

-- enterprise_ai_native_history_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_history_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if tg_table_name='enterprise_ai_native_credential' then
  if not exists(select 1 from enterprise_ai_native_credential_event e where e.credential_id=new.id and e.version=new.version and e.state=new.state and e.cleanup_state=new.cleanup_state)
   or (select count(*) from enterprise_ai_native_credential_event e where e.credential_id=new.id and e.version<=new.version)<>new.version then raise exception 'incomplete native credential history'; end if;
 else
  if not exists(select 1 from enterprise_ai_native_delivery_event e where e.delivery_id=new.id and e.version=new.version and e.state=new.state)
   or (select count(*) from enterprise_ai_native_delivery_event e where e.delivery_id=new.id and e.version<=new.version)<>new.version then raise exception 'incomplete native delivery history'; end if;
 end if;
 return null;
end $function$
;

-- enterprise_ai_native_hold_limit_commit_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_hold_limit_commit_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.state='SEND_CLAIMED' then
        perform enterprise_ai_require_task_call_room(new.task_id,new.generation,0,false);
        if new.expires_at<=clock_timestamp() then raise exception 'NATIVE_REQUEST_HOLD_SEND_EXPIRED'; end if;
        if not exists(select 1 from enterprise_ai_generation g where g.task_id=new.task_id and g.generation=new.generation
            and g.thread_id=new.native_thread_id and g.state='RUNNING')
        then raise exception 'TASK_NATIVE_HOLD_SOURCE_UNAVAILABLE'; end if;
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_hold_limit_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_hold_limit_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op='INSERT' or (new.state='SEND_CLAIMED' and old.state='CONFIRMED') then
        perform enterprise_ai_require_task_call_room(new.task_id,new.generation,case when tg_op='INSERT' then 1 else 0 end,tg_op='INSERT');
        if not exists(select 1 from enterprise_ai_generation g where g.task_id=new.task_id and g.generation=new.generation
            and g.thread_id=new.native_thread_id and (tg_op='INSERT' or g.state='RUNNING'))
        then raise exception 'TASK_NATIVE_HOLD_SOURCE_UNAVAILABLE'; end if;
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_host_pid_map_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_host_pid_map_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare source_row enterprise_ai_native_process_census%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'original signed host PID map is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'host PID map requires READ COMMITTED'; end if;
    perform id from enterprise_instance where id=1 for update;
    new.recorded_at:=clock_timestamp();
    select * into source_row from enterprise_ai_native_process_census where capture_id=new.source_census_id;
    if not found or new.enterprise_id is distinct from (select public_id from enterprise_ai_desktop_identity where instance_id=1)
        or new.enterprise_id is distinct from source_row.enterprise_id
        or new.environment is distinct from source_row.environment
        or new.manifest_sha256 is distinct from source_row.manifest_sha256
        or new.trust_sha256 is distinct from source_row.trust_sha256
        or new.collector_id is distinct from source_row.collector_id
        or new.public_key_sha256 is distinct from source_row.public_key_sha256
        or new.host_id is distinct from source_row.host_id
        or new.source_snapshot_sha256 is distinct from source_row.source_snapshot_sha256
        or new.source_census_sha256 is distinct from source_row.census_sha256
        or source_row.scope<>'HOST_PROCESS_METADATA_ONLY' or not source_row.observation_complete
        or new.started_at<source_row.finished_at or new.finished_at>source_row.usable_until
        or new.finished_at>new.recorded_at or new.usable_until<=new.recorded_at
        or exists(select 1 from enterprise_ai_native_host_pid_map m
            where m.collector_id=new.collector_id and m.manifest_sha256=new.manifest_sha256
            and m.host_id=new.host_id and m.finished_at>=new.started_at)
        then raise exception 'host PID map scope, source, time or ordering mismatch'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_key_binding

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_key_binding(actor bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
declare enterprise enterprise_instance; control enterprise_ai_control_state; organization text; employee text;
    current_dept bigint; parent bigint; seen bigint[]='{}'; tags jsonb='[]'; tag text; team text; direct_team text;
begin
 select * into enterprise from enterprise_instance where id=1;
 select * into control from enterprise_ai_control_state where instance_id=1;
 if enterprise.root_dept_id is null or enterprise.organization_version<>control.organization_version then return null; end if;
 select dept_id into current_dept from sys_user where user_id=actor and del_flag='0' and status='0' and account_status='ACTIVE' and credential_kind is null;
 if current_dept is null then return null; end if;
 select native_id into organization from enterprise_ai_native_subject where subject_type='ORGANIZATION' and subject_id=1 and instance_id=1 and state='VERIFIED';
 select native_id into employee from enterprise_ai_native_subject where subject_type='USER' and subject_id=actor and instance_id=1 and state='VERIFIED' and organization_id=organization;
 if organization is null or employee is null then return null; end if;
 loop
    if current_dept=any(seen) or cardinality(seen)>1000 then return null; end if;
    seen=array_append(seen,current_dept);
    select parent_id into parent from sys_dept where dept_id=current_dept and status='0' and del_flag='0';
    if not found then return null; end if;
    select native_id,team_id into tag,team from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=current_dept
        and instance_id=1 and state='VERIFIED' and organization_id=organization;
    if tag is null or team is null then return null; end if;
    if direct_team is null then direct_team=team; end if;
    tags=jsonb_build_array(tag)||tags;
    exit when current_dept=enterprise.root_dept_id;
    if parent<=0 or parent is null then return null; end if;
    current_dept=parent;
 end loop;
 return jsonb_build_object('organizationId',organization,'userId',employee,'teamId',direct_team,'ancestorTags',tags,
    'organizationVersion',control.organization_version,'policyEpoch',control.policy_epoch);
end $function$
;

-- enterprise_ai_native_lifecycle_credential_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_lifecycle_credential_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.contract_version='LITELLM_NATIVE_V1' and (tg_op='INSERT' or new.state in ('ISSUE_UNKNOWN','ACTIVE'))
        and enterprise_ai_native_generation_is_fenced(new.task_id,new.generation)
    then raise exception 'NATIVE_GENERATION_FENCED'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_lifecycle_delivery_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_lifecycle_delivery_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.state in ('AVAILABLE','CLAIMING','CLAIMED') and exists(select 1 from enterprise_ai_native_credential c where c.id=new.credential_id
        and c.contract_version='LITELLM_NATIVE_V1' and enterprise_ai_native_generation_is_fenced(c.task_id,c.generation))
    then raise exception 'NATIVE_GENERATION_FENCED'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_lifecycle_dispatch_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_lifecycle_dispatch_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if (tg_op='INSERT' or new.state in ('CONFIRMED','SEND_CLAIMED')) and enterprise_ai_native_generation_is_fenced(new.task_id,new.generation)
    then raise exception 'NATIVE_GENERATION_FENCED'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_bound_source_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_bound_source_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if exists(select 1 from enterprise_ai_native_model_mapping m where m.model_id=new.model_id and m.model_revision=new.model_revision
  and (m.provider_id,m.credential_version,m.credential_operation_id) is distinct from (new.provider_id,new.credential_version,new.credential_operation_id))
 then raise exception 'native deployment cannot replace the mapping source'; end if;
 return new;
end $function$
;

-- enterprise_ai_native_model_cancellation_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_cancellation_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if new.kind='MODEL_REGISTER' and new.execution_backend='LITELLM_DB_API' and new.cancel_requested then
  update enterprise_ai_native_model_intent set cancelled_at=clock_timestamp(),version=version+1,updated_at=clock_timestamp()
   where operation_id=new.id and cancelled_at is null;
 end if;
 return new;
end $function$
;

-- enterprise_ai_native_model_check_budget_path_intent_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_budget_path_intent_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.diagnostic_budget_path_sha256 is null then
        raise exception 'new native check requires a pinned diagnostic budget path';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_check_budget_path_key_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_budget_path_key_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if not exists (
        select 1 from enterprise_ai_native_model_check_intent i
        where i.operation_id=new.operation_id and i.diagnostic_budget_path_sha256 is not null
    ) then
        raise exception 'native diagnostic Key requires pinned budget path provenance';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_check_call_claim_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_call_claim_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare o enterprise_ai_operation%rowtype;
        i enterprise_ai_native_model_check_intent%rowtype;
        k enterprise_ai_native_model_check_key_ack%rowtype;
        latest enterprise_ai_native_model_check_key_observation%rowtype;
        prior_count integer;
begin
    if tg_op<>'INSERT' then raise exception 'native diagnostic call claim is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native diagnostic call claim requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    select * into i from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    select * into k from enterprise_ai_native_model_check_key_ack where operation_id=new.operation_id;
    select * into latest from enterprise_ai_native_model_check_key_observation
        where operation_id=new.operation_id order by recorded_at desc,id desc limit 1;
    if o.id is null or i.operation_id is null or k.operation_id is null
        or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'MODEL_CHECK'
        or o.state<>'RUNNING' or o.phase<>'CHECKING' or o.cancel_requested
        or o.target_type<>'MODEL' or o.target_id<>i.model_id
        or i.expires_at<=clock_timestamp()+interval '5 seconds'
        or k.native_expires_at<=clock_timestamp()+interval '5 seconds'
        or new.authenticated_key_fingerprint<>k.fingerprint
        or latest.id is null or latest.visibility<>'PRESENT'
        or latest.fingerprint<>k.fingerprint or latest.native_expires_at<>k.native_expires_at
        or latest.native_spend is null or latest.native_spend>=i.max_budget
        or latest.recorded_at<clock_timestamp()-interval '10 seconds'
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_model_revision r
            on r.model_id=m.id and r.revision=i.model_revision
            join enterprise_ai_native_model_revision n
            on (n.model_id,n.model_revision,n.price_revision)=(i.model_id,i.model_revision,i.price_revision)
            where m.id=i.model_id and m.version=i.expected_model_version and r.retired_at is null
                and r.config_digest=i.config_digest and n.deployment_id=i.deployment_id
                and n.effective_cost_digest=i.effective_cost_digest) then
        raise exception 'native diagnostic call requires current candidate, Key and spend observation';
    end if;
    select count(*) into prior_count from enterprise_ai_native_model_check_call_claim
        where operation_id=new.operation_id;
    if prior_count>=i.max_calls then raise exception 'native diagnostic call limit exhausted'; end if;
    if new.ordinal<>prior_count+1 then raise exception 'native diagnostic call ordinal mismatch'; end if;
    new.claimed_at:=clock_timestamp();
    return new;
end $function$
;

-- enterprise_ai_native_model_check_call_confirmation_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_call_confirmation_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare confirmed uuid;
        instant timestamptz;
begin
    if tg_op<>'INSERT' then return new; end if;
    instant:=clock_timestamp();
    select c.id into confirmed
    from enterprise_ai_native_model_check_case_confirmation c
    join enterprise_ai_native_model_check_request_hold h on h.id=c.hold_id
    join enterprise_ai_execution_instance p on p.id=c.execution_instance_id and p.session_ref=c.session_ref
    join enterprise_ai_desktop_session s on s.ref=c.session_ref
    join enterprise_ai_operation o on o.id=c.operation_id
    where c.operation_id=new.operation_id and c.case_id=new.case_id
        and h.logical_request_id=new.logical_request_id
        and h.native_thread_id=new.native_thread_id and h.native_turn_id=new.native_turn_id
        and h.authenticated_key_fingerprint=new.authenticated_key_fingerprint
        and h.request_digest=new.request_digest
        and c.confirmed_at<=instant and h.expires_at>instant
        and p.expires_at>instant and s.expires_at>instant and s.revoked_at is null
        and s.purpose='NORMAL' and s.actor_id=c.actor_id and s.auth_version=c.actor_auth_version
        and o.actor_id=c.actor_id and o.actor_auth_version=c.actor_auth_version;
    if confirmed is null then
        raise exception 'native diagnostic call requires matching current Main confirmation';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_check_call_hold_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_call_hold_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare observed uuid;
        instant timestamptz;
begin
    if tg_op<>'INSERT' then return new; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native diagnostic call requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    instant:=clock_timestamp();
    select h.id into observed
    from enterprise_ai_native_model_check_request_hold h
    join enterprise_ai_gateway_service_identity g
        on g.id=h.service_id and g.gateway_id=h.gateway_id
    where h.logical_request_id=new.logical_request_id
        and h.operation_id=new.operation_id
        and h.authenticated_key_fingerprint=new.authenticated_key_fingerprint
        and h.native_thread_id=new.native_thread_id
        and h.native_turn_id=new.native_turn_id
        and h.request_digest=new.request_digest
        and h.observed_at<=instant and h.expires_at>instant
        and g.state='LIVE'
    for share of g;
    if observed is null then
        raise exception 'native diagnostic call requires matching live gateway observation';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_check_case_confirmation_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_case_confirmation_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare source enterprise_ai_native_model_check_request_hold%rowtype;
        operation enterprise_ai_operation%rowtype;
        intent enterprise_ai_native_model_check_intent%rowtype;
        proof enterprise_ai_execution_instance%rowtype;
        session enterprise_ai_desktop_session%rowtype;
        identity enterprise_ai_gateway_service_identity%rowtype;
        instant timestamptz;
begin
    if tg_op<>'INSERT' then raise exception 'native diagnostic case confirmation is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native diagnostic case confirmation requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into source from enterprise_ai_native_model_check_request_hold where id=new.hold_id;
    select * into operation from enterprise_ai_operation where id=new.operation_id for update;
    select * into intent from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    select * into proof from enterprise_ai_execution_instance where id=new.execution_instance_id;
    select * into session from enterprise_ai_desktop_session where ref=new.session_ref for share;
    select * into identity from enterprise_ai_gateway_service_identity
        where id=source.service_id and gateway_id=source.gateway_id for share;
    instant:=clock_timestamp();
    if source.id is null or operation.id is null or intent.operation_id is null or proof.id is null
        or session.ref is null or identity.id is null or identity.state<>'LIVE'
        or source.operation_id<>new.operation_id or source.observed_at>instant or source.expires_at<=instant
        or operation.kind<>'MODEL_CHECK' or operation.execution_backend<>'LITELLM_DB_API'
        or operation.state<>'RUNNING' or operation.phase<>'CHECKING' or operation.cancel_requested
        or operation.actor_id<>new.actor_id or operation.actor_auth_version<>new.actor_auth_version
        or intent.diagnostic_protocol<>'RESPONSES' or intent.suite_id<>'main-client-appserver'
        or intent.suite_version<>'1' or intent.max_calls<>7 or intent.expires_at<=instant
        or proof.session_ref<>new.session_ref or proof.expires_at<=instant
        or session.actor_id<>new.actor_id or session.auth_version<>new.actor_auth_version
        or session.purpose<>'NORMAL' or session.revoked_at is not null or session.expires_at<=instant
        or not exists(select 1 from enterprise_ai_native_model_check_key_ack k
            where k.operation_id=new.operation_id
                and k.fingerprint=source.authenticated_key_fingerprint and k.native_expires_at>instant)
        or exists(select 1 from enterprise_ai_native_model_check_call_claim c
            where c.logical_request_id=source.logical_request_id)
    then raise exception 'native diagnostic case requires current Main and gateway identities'; end if;
    new.confirmed_at:=instant;
    return new;
end $function$
;

-- enterprise_ai_native_model_check_intent_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_intent_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare o enterprise_ai_operation%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'original native check intent is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native check reservation requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    perform enterprise_ai_revision_require_available(new.model_id,new.model_revision);
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    if o.id is null or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'MODEL_CHECK'
        or o.target_type<>'MODEL' or o.target_id<>new.model_id or o.origin_command_id<>new.origin_command_id
        or o.actor_id<>new.actor_id or o.cancel_requested or o.state<>'ACCEPTED' or o.phase<>'CHECK_DEPLOYING'
        or o.desired_revision is distinct from new.model_revision
        or o.intent->>'modelId' is distinct from new.model_id::text
        or o.intent->>'modelRevision' is distinct from new.model_revision::text
        or o.intent->>'priceRevision' is distinct from new.price_revision::text
        or o.intent->>'checkId' is distinct from new.check_id::text
        or o.intent->>'baseVersion' is distinct from new.expected_model_version::text
        
        or not exists(select 1 from enterprise_ai_origin_session s where s.ref=o.origin_session_ref
            and s.actor_id=o.actor_id and s.auth_version=o.actor_auth_version
            and s.revoked_at is null and s.expires_at>clock_timestamp())
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_model_revision r
            on r.model_id=m.id and r.revision=new.model_revision
            join enterprise_ai_native_model_revision n
            on (n.model_id,n.model_revision,n.price_revision)=(m.id,r.revision,new.price_revision)
            join enterprise_ai_native_model_intent i
            on (i.model_id,i.model_revision,i.price_revision)=(n.model_id,n.model_revision,n.price_revision)
            where m.id=new.model_id and m.version=new.expected_model_version
                and r.config_digest=new.config_digest and r.retired_at is null
                and n.deployment_id=new.deployment_id and n.effective_cost_digest=new.effective_cost_digest
                and i.send_state='SEND_CLAIMED' and i.write_ack_at is not null and i.cancelled_at is null)
        or new.created_at>clock_timestamp()
        or new.expires_at<=clock_timestamp()+interval '11 seconds'
        or new.expires_at>new.created_at+interval '300 seconds'
        or exists(select 1 from jsonb_array_elements(new.ancestry_tags) tag
            where jsonb_typeof(tag)<>'string' or length(tag #>> '{}') not between 1 and 128
                or (tag #>> '{}') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$')
        or (select count(*) from jsonb_array_elements_text(new.ancestry_tags) tag)
            <> (select count(distinct tag) from jsonb_array_elements_text(new.ancestry_tags) tag)
    then raise exception 'native check requires a current original candidate, actor and bounded diagnostic specification'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_check_key_claim_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_key_claim_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare o enterprise_ai_operation%rowtype; i enterprise_ai_native_model_check_intent%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'native diagnostic Key issuance claim is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native diagnostic Key claim requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    select * into i from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    if o.id is null or i.operation_id is null or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'MODEL_CHECK'
        or o.state<>'RUNNING' or o.phase<>'CHECK_DEPLOYING' or o.cancel_requested
        or o.version<>new.sender_operation_version or o.target_type<>'MODEL' or o.target_id<>i.model_id
        or i.expires_at<=clock_timestamp()+interval '12 seconds'
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_model_revision r
            on r.model_id=m.id and r.revision=i.model_revision
            join enterprise_ai_native_model_revision n
            on (n.model_id,n.model_revision,n.price_revision)=(i.model_id,i.model_revision,i.price_revision)
            join enterprise_ai_native_model_intent creator
            on (creator.model_id,creator.model_revision,creator.price_revision)=(n.model_id,n.model_revision,n.price_revision)
            where m.id=i.model_id and m.version=i.expected_model_version and r.retired_at is null
                and r.config_digest=i.config_digest and n.deployment_id=i.deployment_id
                and n.effective_cost_digest=i.effective_cost_digest
                and creator.send_state='SEND_CLAIMED' and creator.write_ack_at is not null and creator.cancelled_at is null)
        or not exists(select 1 from enterprise_ai_integration_outbox e
            where e.id=new.sender_event_id and e.operation_id=o.id and e.worker_id=new.sender_worker_id
                and e.fence=new.sender_fence and e.claimed_operation_version=o.version
                and e.state='CLAIMED' and e.lease_until>clock_timestamp()
                and e.event_type in ('EXECUTE','RECONCILE'))
        or not exists(select 1 from enterprise_ai_origin_session s
            where s.ref=new.sender_session_ref and s.actor_id=new.sender_actor_id
                and s.auth_version=new.sender_auth_version and s.revoked_at is null
                and s.expires_at>clock_timestamp())
        or not ((new.sender_command_id=o.origin_command_id and new.sender_actor_id=o.actor_id
                and new.sender_auth_version=o.actor_auth_version and new.sender_session_ref=o.origin_session_ref
                and not exists(select 1 from enterprise_ai_operation_authorization a
                    where a.operation_id=o.id and a.operation_version<=o.version))
            or exists(select 1 from enterprise_ai_operation_authorization a
                where a.operation_id=o.id and a.operation_version<=o.version
                    and a.command_id=new.sender_command_id and a.actor_id=new.sender_actor_id
                    and a.actor_auth_version=new.sender_auth_version and a.origin_session_ref=new.sender_session_ref
                    and a.action='RECONCILE'
                    and not exists(select 1 from enterprise_ai_operation_authorization later
                        where later.operation_id=o.id and later.operation_version>a.operation_version
                            and later.operation_version<=o.version))) then
        raise exception 'native diagnostic Key claim requires current original candidate and fenced authority';
    end if;
    new.claimed_at:=clock_timestamp();
    return new;
end $function$
;

-- enterprise_ai_native_model_check_key_cleanup_claim_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_key_cleanup_claim_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare o enterprise_ai_operation%rowtype; i enterprise_ai_native_model_check_intent%rowtype;
    fingerprint char(64); latest enterprise_ai_native_model_check_key_observation%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'native diagnostic Key cleanup claim is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native diagnostic Key cleanup claim requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    select * into i from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    select a.fingerprint into fingerprint from enterprise_ai_native_model_check_key_ack a
        where a.operation_id=new.operation_id;
    select * into latest from enterprise_ai_native_model_check_key_observation
        where operation_id=new.operation_id order by recorded_at desc,id desc limit 1;
    if o.id is null or i.operation_id is null or o.kind<>'MODEL_CHECK'
        or o.execution_backend<>'LITELLM_DB_API'
        or o.target_type<>'MODEL' or o.target_id<>i.model_id
        or fingerprint is null or fingerprint<>new.expected_fingerprint
        or latest.id is null or latest.visibility<>'PRESENT'
        or latest.fingerprint<>new.expected_fingerprint
        or not (o.cancel_requested or o.phase='CLEANUP'
            or o.state in ('SUCCEEDED','FAILED','CANCELLED','UNKNOWN','RECOVERY_REQUIRED')
            or i.expires_at<=clock_timestamp())
        or not exists(select 1 from enterprise_ai_origin_session s
            where s.ref=new.actor_session_ref and s.actor_id=new.actor_id
                and s.auth_version=new.actor_auth_version and s.revoked_at is null
                and s.expires_at>clock_timestamp()) then
        raise exception 'native diagnostic Key cleanup requires original fingerprint, current admin origin and closed call authority';
    end if;
    new.claimed_at:=clock_timestamp();
    return new;
end $function$
;

-- enterprise_ai_native_model_check_key_delivery_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_key_delivery_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare operation enterprise_ai_operation%rowtype;
        intent enterprise_ai_native_model_check_intent%rowtype;
        ack enterprise_ai_native_model_check_key_ack%rowtype;
        latest enterprise_ai_native_model_check_key_observation%rowtype;
        session enterprise_ai_desktop_session%rowtype;
        proof enterprise_ai_execution_instance%rowtype;
        actor sys_user%rowtype;
        instant timestamptz;
begin
    if tg_op='DELETE' then raise exception 'diagnostic Key delivery history cannot be removed'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'diagnostic Key delivery requires READ COMMITTED';
    end if;
    if not exists(select 1 from enterprise_instance where id=1 and state='READY' for update) then
        raise exception 'diagnostic Key delivery requires a ready enterprise';
    end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into operation from enterprise_ai_operation where id=new.operation_id for update;
    select * into intent from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    select * into ack from enterprise_ai_native_model_check_key_ack where operation_id=new.operation_id;
    instant:=clock_timestamp();
    if operation.id is null or intent.operation_id is null or ack.operation_id is null
        or operation.kind<>'MODEL_CHECK' or operation.execution_backend<>'LITELLM_DB_API'
        or operation.state<>'RUNNING' or operation.cancel_requested
        or operation.target_type<>'MODEL' or operation.target_id<>intent.model_id
        or operation.actor_id<>intent.actor_id
        or intent.check_id<>new.check_id or intent.diagnostic_protocol<>'RESPONSES'
        or intent.suite_id<>'main-client-appserver' or intent.suite_version<>'1' or intent.max_calls<>7
        or intent.expires_at<=new.expires_at or ack.native_expires_at<=new.expires_at
        or ack.fingerprint<>new.fingerprint
        or (select count(*) from enterprise_ai_native_model_check_key_ack
            where fingerprint=new.fingerprint)<>1
        or exists(select 1 from enterprise_ai_native_credential
            where native_fingerprint=new.fingerprint)
        or exists(select 1 from enterprise_ai_native_model_check_key_cleanup_claim
            where operation_id=new.operation_id)
        or not exists(select 1 from enterprise_ai_model m
            join enterprise_ai_model_revision r on r.model_id=m.id and r.revision=intent.model_revision
            join enterprise_ai_native_model_revision n
                on (n.model_id,n.model_revision,n.price_revision)=
                    (intent.model_id,intent.model_revision,intent.price_revision)
            where m.id=intent.model_id and m.version=intent.expected_model_version
                and r.retired_at is null and r.config_digest=intent.config_digest
                and n.deployment_id=intent.deployment_id
                and n.effective_cost_digest=intent.effective_cost_digest)
    then raise exception 'diagnostic Key delivery requires its live original check and Key'; end if;

    if tg_op='INSERT' then
        if new.state<>'AVAILABLE' or operation.phase not in ('CHECK_DEPLOYING','CHECK_READY','CHECKING')
            or new.expires_at<=instant+interval '5 seconds'
            or new.expires_at>instant+interval '30 seconds'
        then raise exception 'diagnostic Key may be published only once before its short deadline'; end if;
        new.published_at:=instant;
        return new;
    end if;

    if (to_jsonb(new)-array['state','session_ref','execution_instance_id','claim_nonce','claim_started_at','consumed_at'])
        is distinct from
        (to_jsonb(old)-array['state','session_ref','execution_instance_id','claim_nonce','claim_started_at','consumed_at'])
        or not ((old.state='AVAILABLE' and new.state='CLAIMING')
            or (old.state='CLAIMING' and new.state='CLAIMED'))
        or operation.phase<>'CHECKING' or new.expires_at<=instant+interval '5 seconds'
    then raise exception 'diagnostic Key claim cannot change its source or be replayed'; end if;

    select * into session from enterprise_ai_desktop_session where ref=new.session_ref for share;
    select * into proof from enterprise_ai_execution_instance where id=new.execution_instance_id;
    select * into actor from sys_user where user_id=operation.actor_id for share;
    select * into latest from enterprise_ai_native_model_check_key_observation
        where operation_id=new.operation_id order by recorded_at desc,id desc limit 1;
    if session.ref is null or proof.id is null or actor.user_id is null
        or session.actor_id<>operation.actor_id or session.auth_version<>operation.actor_auth_version
        or session.purpose<>'NORMAL' or session.revoked_at is not null or session.expires_at<=instant
        or proof.session_ref<>session.ref or proof.expires_at<=instant
        or actor.auth_version<>session.auth_version or actor.del_flag<>'0' or actor.status<>'0'
        or actor.account_status<>'ACTIVE' or actor.credential_kind is not null
        or not exists(select 1 from sys_user_role ur join sys_role role on role.role_id=ur.role_id
            where ur.user_id=actor.user_id and role.role_key='ENTERPRISE_ADMIN'
                and role.del_flag='0' and role.status='0' for share of ur,role)
        or latest.id is null or latest.visibility<>'PRESENT' or latest.fingerprint<>ack.fingerprint
        or latest.native_expires_at<>ack.native_expires_at or latest.native_spend is null
        or latest.native_spend>=intent.max_budget
        or latest.recorded_at<instant-interval '10 seconds' or latest.recorded_at>instant
    then raise exception 'diagnostic Key claim requires the current original administrator, instance and observation'; end if;

    if old.state='AVAILABLE' then
        if new.session_ref is null or new.execution_instance_id is null or new.claim_nonce is null
            or new.claim_started_at is not null or new.consumed_at is not null
        then raise exception 'diagnostic Key claim identity is incomplete'; end if;
        new.claim_started_at:=instant;
    else
        if new.session_ref is distinct from old.session_ref
            or new.execution_instance_id is distinct from old.execution_instance_id
            or new.claim_nonce is distinct from old.claim_nonce
            or new.claim_started_at is distinct from old.claim_started_at
            or new.consumed_at is not null
        then raise exception 'diagnostic Key claim owner cannot change'; end if;
        new.consumed_at:=instant;
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_check_key_fact_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_key_fact_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare deadline timestamptz;
begin
    if tg_op<>'INSERT' then raise exception 'retained native diagnostic Key fact is immutable'; end if;
    perform id from enterprise_instance where id=1 for update;
    select expires_at into deadline from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    if deadline is null or (tg_table_name='enterprise_ai_native_model_check_key_ack'
        and new.native_expires_at>deadline) or (tg_table_name='enterprise_ai_native_model_check_key_observation'
        and new.native_expires_at is not null and new.native_expires_at>deadline) then
        raise exception 'native diagnostic Key fact exceeds original expiry';
    end if;
    new.recorded_at:=clock_timestamp();
    return new;
end $function$
;

-- enterprise_ai_native_model_check_key_source_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_key_source_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if not exists (
        select 1 from enterprise_ai_native_model_check_intent i
        where i.operation_id=new.operation_id and i.diagnostic_source_sha256 is not null
    ) then
        raise exception 'native diagnostic Key requires pinned subject provenance';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_check_operation_identity_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_operation_identity_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if (old.kind='MODEL_CHECK' and old.execution_backend='LITELLM_DB_API')
        or (new.kind='MODEL_CHECK' and new.execution_backend='LITELLM_DB_API') then
        if (new.id,new.instance_id,new.origin_command_id,new.actor_id,new.actor_login,new.actor_auth_version,new.origin_session_ref,
            new.kind,new.target_type,new.target_id,new.desired_revision,new.previous_revision,new.intent,new.execution_backend,new.created_at)
            is distinct from
           (old.id,old.instance_id,old.origin_command_id,old.actor_id,old.actor_login,old.actor_auth_version,old.origin_session_ref,
            old.kind,old.target_type,old.target_id,old.desired_revision,old.previous_revision,old.intent,old.execution_backend,old.created_at)
        then raise exception 'immutable native check operation identity'; end if;
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_check_protocol_insert_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_protocol_insert_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.diagnostic_protocol<>'RESPONSES' then
        raise exception 'new native diagnostic checks require the Responses route';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_check_receipt_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_receipt_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if not exists(select 1 from enterprise_command c where c.command_id=new.origin_command_id
        and c.actor_id=new.actor_id and c.command_type='AI_NATIVE_MODEL_CHECK'
        and c.target=new.model_id::text and c.result->>'operationId'=new.operation_id::text)
    then raise exception 'native check requires its matching committed command receipt'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_check_request_hold_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_request_hold_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare o enterprise_ai_operation%rowtype;
        i enterprise_ai_native_model_check_intent%rowtype;
        k enterprise_ai_native_model_check_key_ack%rowtype;
        latest enterprise_ai_native_model_check_key_observation%rowtype;
        instant timestamptz;
begin
    if tg_op<>'INSERT' then raise exception 'native diagnostic request hold is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native diagnostic request hold requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    select * into i from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    select * into k from enterprise_ai_native_model_check_key_ack where operation_id=new.operation_id;
    select * into latest from enterprise_ai_native_model_check_key_observation
        where operation_id=new.operation_id order by recorded_at desc,id desc limit 1;
    instant:=clock_timestamp();
    if o.id is null or i.operation_id is null or k.operation_id is null
        or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'MODEL_CHECK'
        or o.state<>'RUNNING' or o.phase<>'CHECKING' or o.cancel_requested
        or o.target_type<>'MODEL' or o.target_id<>i.model_id
        or i.diagnostic_protocol<>'RESPONSES' or i.suite_id<>'main-client-appserver'
        or i.suite_version<>'1' or i.max_calls<>7
        or i.expires_at<=instant+interval '5 seconds'
        or k.native_expires_at<=instant+interval '5 seconds'
        or new.authenticated_key_fingerprint<>k.fingerprint
        or (select count(*) from enterprise_ai_native_model_check_key_ack
            where fingerprint=new.authenticated_key_fingerprint)<>1
        or exists(select 1 from enterprise_ai_native_credential
            where native_fingerprint=new.authenticated_key_fingerprint)
        or latest.id is null or latest.visibility<>'PRESENT'
        or latest.fingerprint<>k.fingerprint or latest.native_expires_at<>k.native_expires_at
        or latest.native_spend is null or latest.native_spend>=i.max_budget
        or latest.recorded_at<instant-interval '10 seconds'
        or not exists(select 1 from enterprise_ai_gateway_service_identity g
            where g.id=new.service_id and g.gateway_id=new.gateway_id and g.state='LIVE')
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_model_revision r
            on r.model_id=m.id and r.revision=i.model_revision
            join enterprise_ai_native_model_revision n
            on (n.model_id,n.model_revision,n.price_revision)=(i.model_id,i.model_revision,i.price_revision)
            where m.id=i.model_id and m.version=i.expected_model_version and r.retired_at is null
                and r.config_digest=i.config_digest and n.deployment_id=i.deployment_id
                and n.effective_cost_digest=i.effective_cost_digest)
        or exists(select 1 from enterprise_ai_native_model_check_call_claim
            where logical_request_id=new.logical_request_id)
    then raise exception 'native diagnostic request hold requires current original Key and candidate'; end if;
    new.observed_at:=instant;
    new.expires_at:=least(instant+interval '10 seconds',i.expires_at,k.native_expires_at);
    return new;
end $function$
;

-- enterprise_ai_native_model_check_responses_claim_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_responses_claim_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if not exists (
        select 1 from enterprise_ai_native_model_check_intent
        where operation_id=new.operation_id and diagnostic_protocol='RESPONSES'
    ) then
        raise exception 'native diagnostic sends require the Responses route';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_check_subject_source_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_subject_source_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.diagnostic_source_sha256 is null then
        raise exception 'new native check requires a pinned diagnostic subject source';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_check_suite_intent_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_suite_intent_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.suite_id is distinct from 'main-client-appserver'
        or new.suite_version is distinct from '1'
        or new.max_calls is distinct from 7 then
        raise exception 'new native diagnostic intent requires pinned suite';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_check_suite_send_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_check_suite_send_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare saved_suite_id text;
        saved_suite_version text;
        saved_max_calls integer;
begin
    select suite_id,suite_version,max_calls into saved_suite_id,saved_suite_version,saved_max_calls
        from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    if not found or saved_suite_id is distinct from 'main-client-appserver'
        or saved_suite_version is distinct from '1' or saved_max_calls is distinct from 7 then
        raise exception 'native diagnostic sends require pinned suite';
    end if;
    if tg_table_name='enterprise_ai_native_model_check_call_claim' then
        if new.case_id not in ('connection','chinese','tools_request','tools_result',
            'multi_turn_first','multi_turn_second','streaming') then
            raise exception 'native diagnostic call case is not in pinned suite';
        end if;
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_cost_sample_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_cost_sample_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 perform id from enterprise_instance where id=1 for update;
 if not exists(select 1 from enterprise_ai_native_model_intent i join enterprise_ai_native_model_revision n
   on (n.model_id,n.model_revision,n.price_revision)=(i.model_id,i.model_revision,i.price_revision)
  where i.operation_id=new.operation_id and i.send_state='SEND_CLAIMED'
   and (i.model_id,i.model_revision,i.price_revision)=(new.model_id,new.model_revision,new.price_revision)
   and n.deployment_id=new.deployment_id and n.effective_cost_digest=new.declared_cost_digest)
 then raise exception 'native cost sample requires matching original claimed model intent'; end if;
 if new.snapshot->>'schemaVersion' is distinct from 'LITELLM_NATIVE_COST_SAMPLE_V1'
  or new.snapshot->>'scope' is distinct from 'MANAGEMENT_CHANNEL_SAMPLE'
  or new.snapshot->>'catalogId' is distinct from 'litellm-local-cost-map'
  or new.snapshot->>'catalogVersion' is distinct from new.catalog_revision::text
  or new.snapshot->>'catalogSha256' is distinct from new.catalog_sha256::text
  or new.snapshot->>'pricingDigest' is distinct from new.pricing_digest::text
  or (new.snapshot->>'catalogLoadedAt')::timestamptz is distinct from new.catalog_loaded_at
  or new.snapshot->>'currencyEvidence' is distinct from 'UNVERIFIED' or new.snapshot->>'freezeState' is distinct from 'UNVERIFIED'
  or jsonb_typeof(new.snapshot->'pricing') is distinct from 'object'
  or jsonb_typeof(new.snapshot->'undeclaredFields') is distinct from 'array'
  or jsonb_typeof(new.snapshot->'catalogDeclarationMatches') is distinct from 'boolean'
  or jsonb_typeof(new.snapshot->'declaredRatesMatch') is distinct from 'boolean'
 then raise exception 'native cost sample cannot grant qualification or replace its evidence'; end if;
 return new;
end $function$
;

-- enterprise_ai_native_model_credential_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_credential_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    perform enterprise_ai_revision_require_available(new.model_id,new.model_revision);
    if not exists(select 1 from enterprise_ai_model_revision m
        join enterprise_ai_native_provider_credential c on c.provider_id=m.provider_id and c.provider_config_version=m.provider_config_version
        join enterprise_ai_operation o on o.id=c.operation_id
        join enterprise_ai_provider p on p.id=m.provider_id and p.state<>'ARCHIVED'
        where m.model_id=new.model_id and m.revision=new.model_revision
          and c.provider_id=new.provider_id and c.credential_version=new.credential_version and c.operation_id=new.credential_operation_id
          and c.send_state='SEND_CLAIMED' and c.write_ack_at is not null
          and not o.cancel_requested and o.state not in ('FAILED','CANCELLED')
          and not exists(select 1 from enterprise_ai_native_credential_reference_fence f
              where f.provider_id=c.provider_id and f.credential_version=c.credential_version)) then
        raise exception 'native model requires matching original ACK and open native credential admission';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_delete_claim_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_delete_claim_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare o enterprise_ai_operation%rowtype; p enterprise_ai_native_model_retirement_intent%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'native model deletion send cannot be reset, replaced or removed'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native model deletion claim requires READ COMMITTED';
    end if;
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    select * into p from enterprise_ai_native_model_retirement_intent where operation_id=new.operation_id;
    if o.id is null or p.operation_id is null or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'REVISION_RETIRE'
        or o.state<>'RUNNING' or o.phase<>'DRAINING' or o.cancel_requested or o.version<>new.sender_operation_version
        or not exists(select 1 from enterprise_ai_model m join enterprise_ai_model_revision r on r.model_id=m.id
            where m.id=p.model_id and m.version=p.expected_model_version and r.revision=p.model_revision
                and r.retired_at is null and not (m.enabled and m.active_revision=p.model_revision))
        or not exists(select 1 from enterprise_ai_native_model_retirement_target t
            join enterprise_ai_native_model_intent i on i.operation_id=t.create_operation_id
            where t.operation_id=new.operation_id and t.price_revision=new.price_revision and t.creator_disposition='ACKNOWLEDGED'
                and i.send_state='SEND_CLAIMED' and i.write_ack_at is not null)
        or not exists(select 1 from enterprise_ai_integration_outbox e where e.id=new.sender_event_id and e.operation_id=o.id
            and e.worker_id=new.sender_worker_id and e.fence=new.sender_fence and e.claimed_operation_version=o.version
            and e.state='CLAIMED' and e.lease_until>clock_timestamp() and e.event_type in ('EXECUTE','RECONCILE'))
        or not exists(select 1 from enterprise_ai_origin_session s where s.ref=new.sender_session_ref and s.actor_id=new.sender_actor_id
            and s.auth_version=new.sender_auth_version and s.revoked_at is null and s.expires_at>clock_timestamp())
        or not ((new.sender_command_id=o.origin_command_id and new.sender_actor_id=o.actor_id
                and new.sender_auth_version=o.actor_auth_version and new.sender_session_ref=o.origin_session_ref
                and not exists(select 1 from enterprise_ai_operation_authorization a where a.operation_id=o.id and a.operation_version<=o.version))
            or exists(select 1 from enterprise_ai_operation_authorization a where a.operation_id=o.id and a.operation_version<=o.version
                and a.command_id=new.sender_command_id and a.actor_id=new.sender_actor_id and a.actor_auth_version=new.sender_auth_version
                and a.origin_session_ref=new.sender_session_ref and a.action='RECONCILE'
                and not exists(select 1 from enterprise_ai_operation_authorization later where later.operation_id=o.id
                    and later.operation_version>a.operation_version and later.operation_version<=o.version))) then
        raise exception 'native model deletion claim requires its current original target and fenced authority';
    end if;
    -- Physical original source rows remain blockers. The future sender must independently establish current serving/drain proof.
    if exists(select 1 from enterprise_ai_revision_retirement_dependency where model_id=p.model_id and revision=p.model_revision
        and dependency_type not in ('NATIVE_MODEL','NATIVE_MODEL_INTENT')) then
        raise exception 'native model deletion claim requires authoritative business dependency completion';
    end if;
    new.claimed_at:=clock_timestamp();
    return new;
end $function$
;

-- enterprise_ai_native_model_delete_fact_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_delete_fact_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op<>'INSERT' then raise exception 'retained original native deletion fact'; end if;
    perform id from enterprise_instance where id=1 for update;
    new.recorded_at:=clock_timestamp();
    return new;
end $function$
;

-- enterprise_ai_native_model_intent_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_intent_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare o enterprise_ai_operation%rowtype;
begin
 if tg_op='DELETE' then raise exception 'retained native model intent'; end if;
 perform id from enterprise_instance where id=1 for update;
 select * into o from enterprise_ai_operation where id=new.operation_id for update;
 if not found or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'MODEL_REGISTER' or o.target_type<>'MODEL'
  or o.target_id<>new.model_id or o.origin_command_id<>new.origin_command_id or o.actor_id<>new.actor_id
  or o.intent->>'modelId' is distinct from new.model_id::text or o.intent->>'modelRevision' is distinct from new.model_revision::text
  or o.intent->>'priceRevision' is distinct from new.price_revision::text or o.intent->>'baseVersion' is distinct from new.expected_model_version::text
  or o.intent->>'checkId' is not null 
  or o.desired_revision is distinct from new.model_revision
  or not exists(select 1 from enterprise_ai_model_revision r join enterprise_ai_native_model_credential c
    on c.model_id=r.model_id and c.model_revision=r.revision where r.model_id=new.model_id and r.revision=new.model_revision
     and c.price_revision=new.price_revision and o.intent->>'providerId'=r.provider_id::text
     and o.intent->>'providerConfigVersion'=r.provider_config_version::text and o.intent->>'credentialVersion'=c.credential_version::text)
 then raise exception 'native model requires matching immutable operation'; end if;
 if tg_op='INSERT' then
  if new.send_state<>'NOT_STARTED' or new.version<>1 or new.write_ack_at is not null or new.observed_at is not null
   or new.cancelled_at is not null then raise exception 'native model starts unsent'; end if;
  perform enterprise_ai_native_model_require_sendable(new.model_id,new.model_revision,new.price_revision,new.expected_model_version);
  if o.cancel_requested then new.cancelled_at:=clock_timestamp(); end if;
  return new;
 end if;
 if (new.operation_id,new.origin_command_id,new.actor_id,new.model_id,new.model_revision,new.price_revision,new.expected_model_version,
    new.specification_version,new.specification_digest,new.created_at) is distinct from
   (old.operation_id,old.origin_command_id,old.actor_id,old.model_id,old.model_revision,old.price_revision,old.expected_model_version,
    old.specification_version,old.specification_digest,old.created_at) or new.version<>old.version+1
 then raise exception 'immutable native model identity'; end if;
 if old.send_state='SEND_CLAIMED' and
  (new.send_state,new.send_claim,new.sender_event_id,new.sender_worker_id,new.sender_fence,new.sender_operation_version,
   new.sender_command_id,new.sender_actor_id,new.sender_auth_version,new.sender_session_ref,new.claimed_at) is distinct from
  (old.send_state,old.send_claim,old.sender_event_id,old.sender_worker_id,old.sender_fence,old.sender_operation_version,
   old.sender_command_id,old.sender_actor_id,old.sender_auth_version,old.sender_session_ref,old.claimed_at)
 then raise exception 'native model send cannot be reclaimed or reset'; end if;
 if old.write_ack_at is not null and new.write_ack_at is distinct from old.write_ack_at then raise exception 'immutable native model ACK'; end if;
 if old.observed_at is not null and (new.observed_at is null or new.observed_at<old.observed_at) then raise exception 'native observation cannot regress'; end if;
 if (old.cancelled_at is not null and new.cancelled_at is distinct from old.cancelled_at)
  or (old.cancelled_at is null and new.cancelled_at is not null and not o.cancel_requested)
 then raise exception 'native model cancellation is irreversible'; end if;
 if old.send_state='NOT_STARTED' and new.send_state='SEND_CLAIMED' then
  if o.cancel_requested or new.cancelled_at is not null or o.state<>'RUNNING' or o.phase<>'APPLYING_NATIVE'
   or o.version<>new.sender_operation_version
   or not exists(select 1 from enterprise_ai_integration_outbox e where e.id=new.sender_event_id and e.operation_id=o.id
     and e.worker_id=new.sender_worker_id and e.fence=new.sender_fence and e.claimed_operation_version=o.version
     and e.state='CLAIMED' and e.lease_until>clock_timestamp())
   or not exists(select 1 from enterprise_ai_origin_session s where s.ref=new.sender_session_ref and s.actor_id=new.sender_actor_id
     and s.auth_version=new.sender_auth_version and s.revoked_at is null and s.expires_at>clock_timestamp())
   or not ((new.sender_command_id=o.origin_command_id and new.sender_actor_id=o.actor_id and new.sender_auth_version=o.actor_auth_version and new.sender_session_ref=o.origin_session_ref
      and not exists(select 1 from enterprise_ai_operation_authorization a where a.operation_id=o.id and a.operation_version<=o.version))
    or exists(select 1 from enterprise_ai_operation_authorization a where a.operation_id=o.id and a.operation_version<=o.version
     and a.command_id=new.sender_command_id and a.actor_id=new.sender_actor_id and a.actor_auth_version=new.sender_auth_version
     and a.origin_session_ref=new.sender_session_ref and a.action='RECONCILE'
     and not exists(select 1 from enterprise_ai_operation_authorization later where later.operation_id=o.id and later.operation_version>a.operation_version and later.operation_version<=o.version)))
  then raise exception 'native model send requires current fenced authority'; end if;
  perform enterprise_ai_native_model_require_sendable(new.model_id,new.model_revision,new.price_revision,new.expected_model_version);
 end if;
 return new;
end $function$
;

-- enterprise_ai_native_model_mapping_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_mapping_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 perform enterprise_ai_revision_require_available(new.model_id,new.model_revision);
 if not exists(select 1 from enterprise_ai_model_revision r
  join enterprise_ai_native_provider_credential c on c.provider_id=r.provider_id and c.provider_config_version=r.provider_config_version
  join enterprise_ai_operation o on o.id=c.operation_id join enterprise_ai_provider p on p.id=r.provider_id
  where r.model_id=new.model_id and r.revision=new.model_revision
   and c.provider_id=new.provider_id and c.credential_version=new.credential_version and c.operation_id=new.credential_operation_id
   and c.write_ack_at is not null and c.send_state='SEND_CLAIMED' and p.state<>'ARCHIVED'
   and not o.cancel_requested and o.state not in ('FAILED','CANCELLED')
   and not exists(select 1 from enterprise_ai_native_credential_reference_fence f where f.provider_id=c.provider_id and f.credential_version=c.credential_version))
 then raise exception 'native mapping requires matching original ACK and open credential source'; end if;
 return new;
end $function$
;

-- enterprise_ai_native_model_mapping_receipt_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_mapping_receipt_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if not exists(select 1 from enterprise_command c where c.command_id=new.origin_command_id and c.actor_id=new.actor_id
  and c.command_type='AI_NATIVE_MODEL_REVISION_CREATE' and c.target=new.model_id::text
  and c.result->>'contractVersion'='LITELLM_NATIVE_V1'
  and c.result->'revision'->>'modelId'=new.model_id::text
  and c.result->'revision'->>'providerId'=new.provider_id::text
  and c.result->'revision'->>'revision'=new.model_revision::text
  and c.result->'revision'->>'credentialVersion'=new.credential_version::text)
 then raise exception 'native mapping requires its original committed receipt'; end if;
 return new;
end $function$
;

-- enterprise_ai_native_model_operation_identity_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_operation_identity_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if old.kind='MODEL_REGISTER' or new.kind='MODEL_REGISTER' then
  if (new.id,new.instance_id,new.origin_command_id,new.actor_id,new.actor_login,new.actor_auth_version,new.origin_session_ref,
      new.kind,new.target_type,new.target_id,new.desired_revision,new.previous_revision,new.intent,new.execution_backend,new.created_at)
    is distinct from
     (old.id,old.instance_id,old.origin_command_id,old.actor_id,old.actor_login,old.actor_auth_version,old.origin_session_ref,
      old.kind,old.target_type,old.target_id,old.desired_revision,old.previous_revision,old.intent,old.execution_backend,old.created_at)
   then raise exception 'immutable native model operation identity'; end if;
 end if;
 return new;
end $function$
;

-- enterprise_ai_native_model_receipt_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_receipt_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if not exists(select 1 from enterprise_command c where c.command_id=new.origin_command_id and c.actor_id=new.actor_id
  and c.command_type in ('AI_NATIVE_MODEL_REGISTER','AI_NATIVE_MODEL_PRICE_CREATE') and c.target=new.model_id::text
  and c.result->>'operationId'=new.operation_id::text)
 then raise exception 'native model requires its matching committed receipt'; end if;
 return new;
end $function$
;

-- enterprise_ai_native_model_require_sendable

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_require_sendable(model bigint, mapping bigint, price bigint, expected_version bigint)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
begin
 perform enterprise_ai_revision_require_available(model,mapping);
 if not exists(select 1 from enterprise_ai_native_model_revision n
  join enterprise_ai_model m on m.id=n.model_id
  join enterprise_ai_model_revision r on r.model_id=n.model_id and r.revision=n.model_revision
  join enterprise_ai_provider p on p.id=r.provider_id
  join enterprise_ai_native_model_credential c on (c.model_id,c.model_revision,c.price_revision)=(n.model_id,n.model_revision,n.price_revision)
  join enterprise_ai_native_provider_credential i on i.operation_id=c.credential_operation_id
  join enterprise_ai_operation o on o.id=i.operation_id
  where (n.model_id,n.model_revision,n.price_revision)=(model,mapping,price) and m.version=expected_version and r.provider_id=c.provider_id and r.provider_config_version=i.provider_config_version
   and i.provider_id=c.provider_id and i.credential_version=c.credential_version and i.write_ack_at is not null
   and i.send_state='SEND_CLAIMED' and p.state<>'ARCHIVED' and not o.cancel_requested and o.state not in ('FAILED','CANCELLED')
   and not exists(select 1 from enterprise_ai_native_credential_reference_fence f
     where (f.provider_id,f.credential_version)=(c.provider_id,c.credential_version)))
 then raise exception 'native model source or current admission is unavailable'; end if;
end $function$
;

-- enterprise_ai_native_model_requires_credential

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_requires_credential()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if not exists(select 1 from enterprise_ai_native_model_credential c
        where c.model_id=new.model_id and c.model_revision=new.model_revision and c.price_revision=new.price_revision) then
        raise exception 'native model requires an explicit native credential association';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_model_revision_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_model_revision_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    perform enterprise_ai_revision_require_available(new.model_id,new.model_revision);
    if not exists(select 1 from enterprise_ai_price_revision p where p.model_id=new.model_id and p.model_revision=new.model_revision
        and p.revision=new.price_revision and p.currency='CNY' and p.cost_source='LITELLM_NATIVE') then
        raise exception 'native deployment requires an explicit native CNY price revision';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_operation_intent_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_operation_intent_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if new.execution_backend='LITELLM_DB_API' and not
  ((new.kind='CREDENTIAL_REPLACE' and exists(select 1 from enterprise_ai_native_provider_credential i where i.operation_id=new.id))
   or (new.kind='MODEL_REGISTER' and exists(select 1 from enterprise_ai_native_model_intent i where i.operation_id=new.id))
   or (new.kind='BUDGET_ADJUST' and exists(select 1 from enterprise_ai_native_budget_intent i where i.operation_id=new.id))
   or (new.kind='REVISION_RETIRE' and exists(select 1 from enterprise_ai_native_model_retirement_intent i where i.operation_id=new.id))
   or (new.kind='MODEL_CHECK' and exists(select 1 from enterprise_ai_native_model_check_intent i where i.operation_id=new.id)))
 then raise exception 'native operation requires its matching durable intent'; end if;
 return new;
end $function$
;

-- enterprise_ai_native_price_operation_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_price_operation_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if new.cost_source='LITELLM_NATIVE' and exists(select 1 from enterprise_ai_native_model_mapping m where m.model_id=new.model_id and m.model_revision=new.model_revision)
  and not exists(select 1 from enterprise_ai_native_model_intent i where i.model_id=new.model_id and i.model_revision=new.model_revision and i.price_revision=new.revision)
 then raise exception 'native price requires original model registration intent'; end if;
 return new;
end $function$
;

-- enterprise_ai_native_process_census_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_process_census_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare source_row enterprise_ai_native_fleet_observation%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'original signed process census is immutable'; end if;
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'process census requires READ COMMITTED'; end if;
    perform id from enterprise_instance where id=1 for update;
    new.recorded_at:=clock_timestamp();
    select * into source_row from enterprise_ai_native_fleet_observation where capture_id=new.source_capture_id;
    if not found or new.enterprise_id is distinct from (select public_id from enterprise_ai_desktop_identity where instance_id=1)
        or new.enterprise_id is distinct from source_row.enterprise_id
        or new.environment is distinct from source_row.environment
        or new.manifest_sha256 is distinct from source_row.manifest_sha256
        or new.trust_sha256 is distinct from source_row.trust_sha256
        or new.collector_id is distinct from source_row.collector_id
        or new.public_key_sha256 is distinct from source_row.public_key_sha256
        or new.source_snapshot_sha256 is distinct from source_row.snapshot_sha256
        or source_row.scope<>'HOST_CONTAINER_METADATA_ONLY'
        or not source_row.observation_complete
        or cardinality(source_row.host_ids)<>1 or source_row.host_ids[1] is distinct from new.host_id
        or new.started_at<source_row.finished_at or new.finished_at>source_row.usable_until
        or new.finished_at>new.recorded_at or new.usable_until<=new.recorded_at
        or exists(select 1 from enterprise_ai_native_process_census c
            where c.collector_id=new.collector_id and c.manifest_sha256=new.manifest_sha256
            and c.host_id=new.host_id and c.finished_at>=new.started_at)
        then raise exception 'process census scope, source, time or ordering mismatch'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_process_quiesce_fact_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_process_quiesce_fact_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare original enterprise_ai_native_process_quiesce%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'retained original native process fact'; end if;
    perform id from enterprise_instance where id=1 for update;
    select * into original from enterprise_ai_native_process_quiesce where id=new.intent_id for share;
    if original.id is null or (new.observed_quiesce_id is not null and new.observed_quiesce_id<>original.quiesce_id) then
        raise exception 'native process fact differs from original stop intent';
    end if;
    new.recorded_at:=clock_timestamp();
    return new;
end $function$
;

-- enterprise_ai_native_process_quiesce_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_process_quiesce_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op<>'INSERT' then raise exception 'original native process quiesce cannot be reset, replaced or removed'; end if;
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'native process quiesce requires READ COMMITTED'; end if;
    perform id from enterprise_instance where id=1 for update;
    new.recorded_at:=clock_timestamp();
    return new;
end $function$
;

-- enterprise_ai_native_provider_credential_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_provider_credential_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare o enterprise_ai_operation%rowtype;
begin
 if tg_op='DELETE' then raise exception 'retained native credential intent'; end if;
 select * into o from enterprise_ai_operation where id=new.operation_id for update;
 if not found or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'CREDENTIAL_REPLACE' or o.target_type<>'PROVIDER'
  or o.target_id<>new.provider_id or o.origin_command_id<>new.origin_command_id or o.actor_id<>new.actor_id
  or o.instance_id<>new.enterprise_id or o.intent->>'providerId' is distinct from new.provider_id::text
  or o.intent->>'credentialVersion' is distinct from new.credential_version::text
  or o.intent->>'providerConfigVersion' is distinct from new.provider_config_version::text
  or o.intent->>'baseVersion' is distinct from new.expected_provider_version::text
  
  then raise exception 'native credential requires matching immutable native operation'; end if;
 if tg_op='INSERT' then
  if new.send_state<>'NOT_STARTED' or new.version<>1 then raise exception 'native credential starts unsent'; end if;
  return new;
 end if;
 if (new.operation_id,new.enterprise_id,new.origin_command_id,new.actor_id,new.provider_id,new.credential_version,
     new.base_credential_version,new.provider_config_version,new.expected_provider_version,new.preview_id,new.field_plan,
     new.content_hmac,new.content_key_id,new.content_algorithm,new.content_canonical_version,new.created_at)
  is distinct from
    (old.operation_id,old.enterprise_id,old.origin_command_id,old.actor_id,old.provider_id,old.credential_version,
     old.base_credential_version,old.provider_config_version,old.expected_provider_version,old.preview_id,old.field_plan,
     old.content_hmac,old.content_key_id,old.content_algorithm,old.content_canonical_version,old.created_at)
  or new.version<>old.version+1 then raise exception 'immutable native credential identity'; end if;
 if old.send_state='SEND_CLAIMED' and (new.send_state,new.send_claim,new.sender_command_id,new.sender_actor_id,new.sender_session_ref,new.claimed_at)
  is distinct from (old.send_state,old.send_claim,old.sender_command_id,old.sender_actor_id,old.sender_session_ref,old.claimed_at)
  then raise exception 'native send cannot be reclaimed or reset'; end if;
 if old.write_ack_at is not null and new.write_ack_at is distinct from old.write_ack_at then raise exception 'immutable native write ACK'; end if;
 if old.observed_at is not null and (new.observed_at is null or new.observed_at<old.observed_at) then raise exception 'native observation cannot regress'; end if;
 if old.send_state='NOT_STARTED' and new.send_state='SEND_CLAIMED' then
  if o.cancel_requested or o.state not in ('ACCEPTED','RUNNING') or o.phase<>'APPLYING_NATIVE'
   or not exists(select 1 from enterprise_ai_origin_session s where s.ref=new.sender_session_ref and s.actor_id=new.sender_actor_id
     and s.revoked_at is null and s.expires_at>clock_timestamp())
   or not ((new.sender_command_id=o.origin_command_id and new.sender_actor_id=o.actor_id and new.sender_session_ref=o.origin_session_ref)
    or exists(select 1 from enterprise_ai_operation_authorization a where a.operation_id=o.id and a.operation_version=o.version
     and a.action='RESUBMIT_SECRET' and a.command_id=new.sender_command_id and a.actor_id=new.sender_actor_id and a.origin_session_ref=new.sender_session_ref))
   then raise exception 'native send requires current, uncancelled authority'; end if;
 end if;
 return new;
end $function$
;

-- enterprise_ai_native_provider_credential_receipt_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_provider_credential_receipt_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if not exists(select 1 from enterprise_command c where c.command_id=new.origin_command_id and c.actor_id=new.actor_id
  and c.command_type='AI_NATIVE_CREDENTIAL_REPLACE' and c.target=new.provider_id::text and c.result->>'operationId'=new.operation_id::text)
  then raise exception 'native credential requires matching committed receipt'; end if;
 return new;
end $function$
;

-- enterprise_ai_native_request_hold_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_request_hold_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op='DELETE' then raise exception 'NATIVE_REQUEST_HOLD_RETAINED'; end if;
    if tg_op='INSERT' then
        if new.state<>'HELD' or new.version<>1 or new.confirmed_at is not null or new.send_claimed_at is not null
            or new.issued_at>clock_timestamp() or new.issued_at<clock_timestamp()-interval '10 seconds'
            or not exists(select 1 from enterprise_ai_gateway_service_identity i where i.id=new.service_id and i.gateway_id=new.gateway_id and i.state='LIVE')
            or not exists(select 1 from enterprise_ai_native_credential c where c.id=new.credential_id and c.binding_id=new.binding_id and c.lease_id=new.lease_id and c.task_id=new.task_id and c.generation=new.generation)
        then raise exception 'NATIVE_REQUEST_HOLD_ORIGIN_INVALID'; end if;
    else
        if (to_jsonb(new)-array['state','version','confirmation_hash','confirmed_at','send_claimed_at'])
            <>(to_jsonb(old)-array['state','version','confirmation_hash','confirmed_at','send_claimed_at']) or new.version<>old.version+1
            or (old.confirmed_at is not null and (new.confirmed_at is distinct from old.confirmed_at or new.confirmation_hash is distinct from old.confirmation_hash))
            or (old.send_claimed_at is not null and new.send_claimed_at is distinct from old.send_claimed_at)
        then raise exception 'NATIVE_REQUEST_HOLD_IMMUTABLE'; end if;
        if not ((old.state='HELD' and new.state in ('CONFIRMED','EXPIRED','CANCELLED','REJECTED'))
            or (old.state='CONFIRMED' and new.state in ('SEND_CLAIMED','EXPIRED','CANCELLED','REJECTED'))
            or (old.state='SEND_CLAIMED' and new.state in ('UNKNOWN','UPSTREAM_FINISHED'))
            or (old.state='UNKNOWN' and new.state='UPSTREAM_FINISHED'))
        then raise exception 'NATIVE_REQUEST_HOLD_CANNOT_REOPEN'; end if;
        if old.confirmed_at is null and new.confirmed_at is not null and (new.state<>'CONFIRMED' or new.confirmed_at>clock_timestamp() or new.confirmed_at<clock_timestamp()-interval '10 seconds' or new.expires_at<=clock_timestamp())
        then raise exception 'NATIVE_REQUEST_HOLD_CONFIRMATION_EXPIRED'; end if;
        if old.send_claimed_at is null and new.send_claimed_at is not null and (new.state<>'SEND_CLAIMED' or new.send_claimed_at>clock_timestamp() or new.send_claimed_at<clock_timestamp()-interval '10 seconds' or new.expires_at<=clock_timestamp())
        then raise exception 'NATIVE_REQUEST_HOLD_SEND_EXPIRED'; end if;
        if new.state='EXPIRED' and new.expires_at>clock_timestamp() then raise exception 'NATIVE_REQUEST_HOLD_STILL_LIVE'; end if;
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_request_hold_history

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_request_hold_history()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    insert into enterprise_ai_native_request_hold_event(hold_id,version,state) values(new.id,new.version,new.state);
    return null;
end $function$
;

-- enterprise_ai_native_retirement_complete_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_retirement_complete_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if not exists(select 1 from enterprise_command c where c.command_id=new.origin_command_id and c.actor_id=new.actor_id
        and c.command_type='AI_NATIVE_REVISION_RETIRE' and c.target=(new.model_id::text||':'||new.model_revision::text)
        and c.result->>'operationId'=new.operation_id::text) then
        raise exception 'native retirement requires its matching committed receipt';
    end if;
    if exists(select 1 from enterprise_ai_native_model_revision n where n.model_id=new.model_id and n.model_revision=new.model_revision
        and not exists(select 1 from enterprise_ai_native_model_retirement_target t where t.operation_id=new.operation_id
            and (t.model_id,t.model_revision,t.price_revision,t.deployment_id)=(n.model_id,n.model_revision,n.price_revision,n.deployment_id))) then
        raise exception 'native retirement must freeze every original deployment';
    end if;
    return null;
end $function$
;

-- enterprise_ai_native_retirement_intent_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_retirement_intent_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare o enterprise_ai_operation%rowtype;
begin
    if tg_op<>'INSERT' then raise exception 'retained native retirement reservation'; end if;
    perform enterprise_ai_native_retirement_require_reservable(new.model_id,new.model_revision,new.expected_model_version,new.operation_id);
    select * into o from enterprise_ai_operation where id=new.operation_id for update;
    if o.id is null or o.execution_backend<>'LITELLM_DB_API' or o.kind<>'REVISION_RETIRE' or o.target_type<>'MODEL'
        or o.target_id<>new.model_id or o.desired_revision is distinct from new.model_revision
        or o.origin_command_id<>new.origin_command_id or o.actor_id<>new.actor_id or o.cancel_requested
        or o.state not in ('ACCEPTED','RUNNING') or o.phase not in ('VALIDATING','DRAINING')
        or o.intent->>'modelId' is distinct from new.model_id::text
        or o.intent->>'modelRevision' is distinct from new.model_revision::text
        or o.intent->>'baseVersion' is distinct from new.expected_model_version::text
        or o.intent->>'priceRevision' is not null or o.intent->>'credentialVersion' is not null
        or o.intent->>'checkId' is not null 
        or not exists(select 1 from enterprise_ai_model_revision r where r.model_id=new.model_id and r.revision=new.model_revision
            and o.intent->>'providerId'=r.provider_id::text and o.intent->>'providerConfigVersion'=r.provider_config_version::text)
        or not exists(select 1 from enterprise_ai_origin_session s where s.ref=o.origin_session_ref and s.actor_id=o.actor_id
            and s.auth_version=o.actor_auth_version and s.revoked_at is null and s.expires_at>clock_timestamp()) then
        raise exception 'native retirement requires its live immutable original operation';
    end if;
    -- Force older RR/serializable root snapshots to abort, even if they predate this mapping's native classification.
    update enterprise_ai_control_state set version=version+1,updated_at=clock_timestamp() where instance_id=1;
    return new;
end $function$
;

-- enterprise_ai_native_retirement_operation_identity_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_retirement_operation_identity_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if (old.kind='REVISION_RETIRE' and old.execution_backend='LITELLM_DB_API')
        or (new.kind='REVISION_RETIRE' and new.execution_backend='LITELLM_DB_API') then
        if (new.id,new.instance_id,new.origin_command_id,new.actor_id,new.actor_login,new.actor_auth_version,new.origin_session_ref,
            new.kind,new.target_type,new.target_id,new.desired_revision,new.previous_revision,new.intent,new.execution_backend,new.created_at)
            is distinct from
            (old.id,old.instance_id,old.origin_command_id,old.actor_id,old.actor_login,old.actor_auth_version,old.origin_session_ref,
            old.kind,old.target_type,old.target_id,old.desired_revision,old.previous_revision,old.intent,old.execution_backend,old.created_at) then
            raise exception 'immutable native retirement operation identity';
        end if;
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_retirement_operation_lock

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_retirement_operation_lock()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if new.kind='REVISION_RETIRE' or (tg_op='UPDATE' and old.kind='REVISION_RETIRE') then
        if new.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')
            and current_setting('transaction_isolation')<>'read committed' then
            raise exception 'NATIVE_RETIREMENT_ISOLATION_UNSUPPORTED';
        end if;
        perform id from enterprise_instance where id=1 for update;
        perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_retirement_require_reservable

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_retirement_require_reservable(model bigint, mapping bigint, expected_version bigint, own_operation uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native retirement reservation requires READ COMMITTED';
    end if;
    if not exists(select 1 from enterprise_ai_model m join enterprise_ai_model_revision r on r.model_id=m.id
        where m.id=model and r.revision=mapping and m.version=expected_version and r.retired_at is null
            and not (m.enabled and m.active_revision=mapping))
        or exists(select 1 from enterprise_ai_native_model_retirement_intent where model_id=model and model_revision=mapping)
        or exists(select 1 from enterprise_ai_operation where kind='REVISION_RETIRE' and target_id=model and desired_revision=mapping
            and id<>own_operation and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')) then
        raise exception 'native retirement requires an unreserved current disabled mapping';
    end if;
    if (select count(*) from enterprise_ai_native_model_revision where model_id=model and model_revision=mapping) not between 1 and 4096
        or exists(select 1 from enterprise_ai_native_model_revision n
            left join enterprise_ai_native_model_credential c using(model_id,model_revision,price_revision)
            left join enterprise_ai_native_model_intent i on (i.model_id,i.model_revision,i.price_revision)=(n.model_id,n.model_revision,n.price_revision)
            where n.model_id=model and n.model_revision=mapping and (c.model_id is null or i.operation_id is null
                or not ((i.send_state='SEND_CLAIMED' and i.write_ack_at is not null)
                    or (i.send_state='NOT_STARTED' and i.cancelled_at is not null)))) then
        raise exception 'native retirement requires every original creator to be resolved';
    end if;
    -- The two physical-source entries are exactly the original deployments frozen below. Every native execution owner remains a retirement blocker.
    if exists(select 1 from enterprise_ai_revision_retirement_dependency where model_id=model and revision=mapping
        and dependency_type not in ('NATIVE_MODEL','NATIVE_MODEL_INTENT')) then
        raise exception 'native retirement requires authoritative business dependency completion';
    end if;
end $function$
;

-- enterprise_ai_native_retirement_target_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_retirement_target_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op<>'INSERT' then raise exception 'retained original native retirement target'; end if;
    perform id from enterprise_instance where id=1 for update;
    if not exists(select 1 from enterprise_ai_native_model_retirement_intent p
        join enterprise_ai_operation o on o.id=p.operation_id
        join enterprise_ai_native_model_revision n on (n.model_id,n.model_revision)=(p.model_id,p.model_revision)
        join enterprise_ai_native_model_intent i on (i.model_id,i.model_revision,i.price_revision)=(n.model_id,n.model_revision,n.price_revision)
        where p.operation_id=new.operation_id and (n.model_id,n.model_revision,n.price_revision)=(new.model_id,new.model_revision,new.price_revision)
            and n.deployment_id=new.deployment_id and n.effective_cost_digest=new.effective_cost_digest
            and i.operation_id=new.create_operation_id and i.origin_command_id=new.create_command_id
            and i.specification_version=new.specification_version and i.specification_digest=new.specification_digest
            and ((new.creator_disposition='ACKNOWLEDGED' and i.send_state='SEND_CLAIMED' and i.write_ack_at is not null)
                or (new.creator_disposition='CANCELLED_NOT_SENT' and i.send_state='NOT_STARTED' and i.cancelled_at is not null))
            and o.state in ('ACCEPTED','RUNNING') and not o.cancel_requested) then
        raise exception 'native retirement target must match its original immutable creator';
    end if;
    return new;
end $function$
;

-- enterprise_ai_native_revision_admission_commit_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_revision_admission_commit_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare model bigint; mapping bigint;
begin
    if tg_table_name='enterprise_ai_native_credential' then
        if new.contract_version<>'LITELLM_NATIVE_V1' or (tg_op='UPDATE'
            and not (old.send_started_at is null and new.send_started_at is not null)) then return null; end if;
        select native_model_id,native_model_revision into model,mapping from enterprise_ai_native_credential
            where id=new.id and state in ('ISSUING','ISSUE_UNKNOWN','ACTIVE');
    elsif tg_table_name='enterprise_ai_native_delivery' then
        if new.state not in ('CLAIMING','CLAIMED') then return null; end if;
        select c.native_model_id,c.native_model_revision into model,mapping from enterprise_ai_native_delivery d
            join enterprise_ai_native_credential c on c.id=d.credential_id where d.id=new.id
            and d.state in ('CLAIMING','CLAIMED') and c.contract_version='LITELLM_NATIVE_V1' and c.cleanup_state<>'CONFIRMED';
    elsif tg_table_name='enterprise_ai_native_request_hold' then
        if new.state not in ('HELD','CONFIRMED','SEND_CLAIMED') then return null; end if;
        select b.model_id,b.model_revision into model,mapping from enterprise_ai_native_request_hold h
            join enterprise_ai_binding b on b.id=h.binding_id where h.id=new.id and h.state in ('HELD','CONFIRMED','SEND_CLAIMED');
    else
        select model_id,model_revision into model,mapping from enterprise_ai_generation
            where task_id=new.task_id and generation=new.generation and state<>'CLOSED';
    end if;
    if found then perform enterprise_ai_revision_require_available(model,mapping); end if;
    return null;
end $function$
;

-- enterprise_ai_native_revision_admission_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_revision_admission_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare model bigint; mapping bigint;
begin
    if tg_table_name='enterprise_ai_native_credential' then
        -- A late original native ACK may still be retained. Only insertion and the first issue send acquire permission.
        if new.contract_version<>'LITELLM_NATIVE_V1'
            or (tg_op='UPDATE' and not (old.send_started_at is null and new.send_started_at is not null)) then return new; end if;
        model:=new.native_model_id; mapping:=new.native_model_revision;
    elsif tg_table_name='enterprise_ai_native_delivery' then
        if new.state not in ('CLAIMING','CLAIMED') then return new; end if;
        select native_model_id,native_model_revision into model,mapping from enterprise_ai_native_credential
            where id=new.credential_id and contract_version='LITELLM_NATIVE_V1';
        if not found then return new; end if;
    elsif tg_table_name='enterprise_ai_native_request_hold' then
        if new.state not in ('HELD','CONFIRMED','SEND_CLAIMED') then return new; end if;
        select model_id,model_revision into model,mapping from enterprise_ai_binding where id=new.binding_id;
    else
        select model_id,model_revision into model,mapping from enterprise_ai_generation
            where task_id=new.task_id and generation=new.generation;
    end if;
    -- Root locks alone cannot refresh a repeatable-read snapshot after a competing retirement commits.
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'NATIVE_RETIREMENT_ISOLATION_UNSUPPORTED'; end if;
    perform enterprise_ai_revision_require_available(model,mapping);
    return new;
end $function$
;

-- enterprise_ai_native_subject_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_subject_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    perform id from enterprise_instance where id=1 for update;
    if tg_op='DELETE' then raise exception 'retained native subject'; end if;
    if tg_op='INSERT' then
        if new.state<>'PLANNED' or new.version<>1 then raise exception 'native mapping must start unverified'; end if;
    elsif (to_jsonb(new)-array['state','version','verified_at'])<>(to_jsonb(old)-array['state','version','verified_at'])
        or old.state<>'PLANNED' or new.state<>'VERIFIED' or new.version<>old.version+1 then
        raise exception 'stable native subject identity cannot be replaced';
    end if;
    if new.subject_type<>'ORGANIZATION' and not exists(select 1 from enterprise_ai_native_subject s
        where s.native_id=new.organization_id and s.subject_type='ORGANIZATION' and s.instance_id=new.instance_id) then
        raise exception 'native subject requires same enterprise organization';
    end if;
    if new.state='VERIFIED' and (new.verified_at>clock_timestamp() or new.verified_at<clock_timestamp()-interval '10 seconds') then raise exception 'verification must use current database time'; end if;
    if new.state='VERIFIED' and (not exists(select 1 from enterprise_ai_native_write where subject_ref=new.id and action='CREATE_ENTITY' and state='OBSERVED')
        or (new.subject_type<>'USER' and not exists(select 1 from enterprise_ai_native_write where subject_ref=new.id and action='CREATE_BUDGET' and state='OBSERVED'))
        or (new.subject_type='DEPARTMENT' and not exists(select 1 from enterprise_ai_native_write where subject_ref=new.id and action='CREATE_TEAM' and state='OBSERVED')))
        then raise exception 'native subject needs every original step observed'; end if;
    return new;
end $function$
;

-- enterprise_ai_native_turn_activation_complete

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_turn_activation_complete()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if not enterprise_ai_native_turn_hold_source_is_current(new.hold_id,true)
        or not exists(select 1 from enterprise_ai_native_request_hold h where h.id=new.hold_id and h.state='CONFIRMED'
            and h.confirmation_hash=new.confirmation_hash)
    then raise exception 'NATIVE_TURN_ACTIVATION_INCOMPLETE'; end if;
    perform enterprise_ai_require_task_call_room(new.task_id,new.generation,0,false);
    return null;
end $function$
;

-- enterprise_ai_native_turn_activation_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_turn_activation_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if not exists(select 1 from enterprise_ai_native_request_hold h join enterprise_ai_generation_preparation p on p.task_id=h.task_id and p.generation=h.generation
        where h.id=new.hold_id and h.state='CONFIRMED' and h.task_id=new.task_id and h.generation=new.generation
        and p.operation_id=new.preparation_operation_id and p.task_version=new.task_version_before
        and h.native_thread_id=new.native_thread_id and h.native_turn_id=new.native_turn_id and h.confirmation_hash=new.confirmation_hash)
        or not enterprise_ai_native_turn_hold_source_is_current(new.hold_id,false)
    then raise exception 'NATIVE_TURN_ACTIVATION_SOURCE_UNAVAILABLE'; end if;
    new.activated_at=clock_timestamp();return new;
end $function$
;

-- enterprise_ai_native_turn_hold_source_is_current

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_turn_hold_source_is_current(hold uuid, active boolean)
 RETURNS boolean
 LANGUAGE sql
AS $function$
    with moment as materialized(select clock_timestamp() now)
    select exists(select 1 from enterprise_ai_native_request_hold h
        join enterprise_ai_generation_preparation p on p.task_id=h.task_id and p.generation=h.generation
        join enterprise_ai_generation g on g.task_id=p.task_id and g.generation=p.generation
        join enterprise_ai_task t on t.id=p.task_id
        join enterprise_ai_native_credential c on c.id=p.credential_id
        join enterprise_ai_native_delivery d on d.id=p.delivery_id
        join enterprise_ai_binding_lease l on l.id=p.lease_id
        join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
        join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
        left join enterprise_ai_native_turn_activation a on a.task_id=p.task_id and a.generation=p.generation
        cross join moment
        where h.id=hold and h.state in ('CONFIRMED','SEND_CLAIMED') and h.expires_at>moment.now
        and h.credential_id=p.credential_id and h.binding_id=p.binding_id and h.lease_id=p.lease_id and h.native_thread_id=g.thread_id
        and not exists(select 1 from enterprise_ai_generation old where old.task_id=g.task_id and old.generation<>g.generation
            and old.thread_id=h.native_thread_id and old.native_turn_id=h.native_turn_id)
        and not exists(select 1 from enterprise_ai_goal_turn_activation old where old.task_id=g.task_id and old.generation<>g.generation
            and old.native_thread_id=h.native_thread_id and old.native_turn_id=h.native_turn_id)
        and c.contract_version='LITELLM_NATIVE_V1' and c.state='ACTIVE' and c.cleanup_state='NOT_REQUESTED'
        and c.native_expires_at>moment.now and c.protocol='RESPONSES' and d.state='CLAIMED' and d.claimed_at is not null
        and d.credential_id=c.id and c.delivery_id=d.id and c.binding_id=p.binding_id and c.lease_id=p.lease_id
        and c.session_ref=p.runtime_session_ref and c.execution_instance_id=p.runtime_execution_instance_id
        and l.binding_id=p.binding_id and l.task_id=p.task_id and l.generation=p.generation and l.state='LIVE'
        and l.policy_epoch=p.policy_epoch and l.expires_at>moment.now and l.session_ref=p.runtime_session_ref and l.execution_instance_id=p.runtime_execution_instance_id
        and e.session_ref=s.ref and e.key_fingerprint=p.runtime_key_fingerprint and e.expires_at>moment.now
        and exists(select 1 from enterprise_instance i join enterprise_ai_desktop_identity di on di.instance_id=i.id where i.id=1 and i.state='READY' and di.public_id=p.runtime_enterprise_id)
        and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>moment.now and s.actor_id=p.runtime_actor_id and s.auth_version=p.runtime_auth_version
        and (h.owner->>'enterpriseId')=p.runtime_enterprise_id::text and (h.owner->>'credentialId')=c.id::text
        and (h.owner->>'logicalRequestId')=h.logical_request_id::text and (h.owner->>'taskId')=p.task_id::text
        and (h.owner->>'generation')=p.generation::text and (h.owner->>'authVersion')=p.runtime_auth_version::text
        and (h.owner->>'policyEpoch')=p.policy_epoch::text and (h.owner->>'bindingId')=p.binding_id::text
        and (h.owner->>'leaseId')=p.lease_id::text and (h.owner->>'leaseSequence')=l.sequence::text
        and (h.owner->>'sessionRef')=p.runtime_session_ref::text and (h.owner->>'executionInstanceId')=p.runtime_execution_instance_id::text
        and (h.owner->>'nativeThreadId')=g.thread_id and (h.owner->>'nativeKeyFingerprint')=c.native_fingerprint
        and (h.owner->>'proofKeyFingerprint')=p.runtime_key_fingerprint and (h.owner->>'publicKey')=e.public_key
        and (h.owner->>'expiresAt')::timestamptz<=least(c.native_expires_at,l.expires_at,e.expires_at,s.expires_at,p.runtime_expires_at)
        and coalesce(p.runtime_qualified_at,p.business_checked_at)<=moment.now and p.runtime_expires_at>moment.now
        and enterprise_ai_native_execution_key_is_current(c.id)
        and ((not active and l.sequence=1 and (h.owner->>'taskVersion')=p.task_version::text
                and enterprise_ai_prepared_credential_source_is_current(p.binding_id))
            or ((active or p.execution_mode='GOAL') and a.hold_id is not null and g.state='RUNNING' and g.native_turn_id=a.native_turn_id
                and (h.native_turn_id=a.native_turn_id or (p.execution_mode='GOAL' and (not active or exists(
                    select 1 from enterprise_ai_goal_turn_activation ga where ga.task_id=p.task_id and ga.generation=p.generation
                        and ga.native_thread_id=h.native_thread_id and ga.native_turn_id=h.native_turn_id))))
                and g.thread_id=a.native_thread_id
                and t.state='RUNNING' and t.version=a.task_version_after
                and (h.owner->>'taskVersion')=(case when h.id=a.hold_id then a.task_version_before else a.task_version_after end)::text
                and exists(select 1 from enterprise_ai_binding b where b.id=p.binding_id and b.state='ACTIVE')
                and exists(select 1 from enterprise_ai_control_state cs where cs.instance_id=1 and cs.policy_epoch=p.policy_epoch and cs.catalog_version=p.catalog_version)
                and exists(select 1 from sys_user u where u.user_id=p.runtime_actor_id and u.auth_version=p.runtime_auth_version and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null)
                and exists(select 1 from enterprise_ai_model m where m.id=g.model_id and m.active_revision=g.model_revision and m.active_price_revision=p.price_revision)))
    );
$function$
;

-- enterprise_ai_native_write_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_native_write_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    perform id from enterprise_instance where id=1 for update;
    if tg_op='DELETE' then raise exception 'retained native write'; end if;
    if tg_op='INSERT' then
        if new.state<>'NOT_STARTED' or new.version<>1 then raise exception 'native write requires original unsent intent'; end if;
        if not exists(select 1 from enterprise_ai_native_subject s where s.id=new.subject_ref and s.state='PLANNED'
            and (new.action='CREATE_ENTITY' or (new.action='CREATE_BUDGET' and s.subject_type<>'USER') or (new.action='CREATE_TEAM' and s.subject_type='DEPARTMENT'))) then
            raise exception 'native write action differs from original subject';
        end if;
    else
        if (to_jsonb(new)-array['state','version','claimed_at','observed_at'])<>(to_jsonb(old)-array['state','version','claimed_at','observed_at'])
            or new.version<>old.version+1 or old.state='OBSERVED'
            or not ((old.state='NOT_STARTED' and new.state='SEND_CLAIMED') or
                    (old.state='SEND_CLAIMED' and new.state in ('OBSERVED','UNKNOWN')) or (old.state='UNKNOWN' and new.state='OBSERVED'))
            or (old.claimed_at is not null and new.claimed_at is distinct from old.claimed_at) then
            raise exception 'native send claim cannot repeat or change original intent';
        end if;
        if new.state='OBSERVED' and (new.observed_at>clock_timestamp() or new.observed_at<clock_timestamp()-interval '10 seconds') then raise exception 'observation must use current database time'; end if;
        if new.state='SEND_CLAIMED' and (new.claimed_at>clock_timestamp() or new.claimed_at<clock_timestamp()-interval '10 seconds') then
            raise exception 'native send claim must use current database time';
        end if;
    end if;
    return new;
end $function$
;

-- enterprise_ai_operation_backend_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_operation_backend_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
 if new.execution_backend is distinct from old.execution_backend then raise exception 'immutable AI execution backend'; end if;
 return new;
end $function$
;

-- enterprise_ai_operation_identity_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_operation_identity_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if (new.id,new.instance_id,new.origin_command_id,new.actor_id,new.actor_login,new.actor_auth_version,
        new.origin_session_ref,new.kind,new.target_type,new.target_id,new.intent,new.created_at)
       is distinct from
       (old.id,old.instance_id,old.origin_command_id,old.actor_id,old.actor_login,old.actor_auth_version,
        old.origin_session_ref,old.kind,old.target_type,old.target_id,old.intent,old.created_at)
        then raise exception 'immutable AI acceptance identity'; end if;
    return new;
end $function$
;

-- enterprise_ai_prepared_credential_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_prepared_credential_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare original enterprise_ai_generation_preparation; credential enterprise_ai_native_credential;
begin
    if tg_table_name='enterprise_ai_binding' then
        if new.state='ACTIVE' and exists(select 1 from enterprise_ai_generation g where g.task_id=new.task_id and g.generation=new.generation and g.state='PREPARED')
        then raise exception 'PREPARED_BINDING_REQUIRES_NATIVE_TURN'; end if;
        return new;
    elsif tg_table_name='enterprise_ai_native_credential' then
        if new.state not in ('ISSUE_UNKNOWN','ACTIVE') then return new; end if;
        select * into original from enterprise_ai_generation_preparation where binding_id=new.binding_id;
        if not found then return new; end if;
        if new.id<>original.credential_id or new.delivery_id<>original.delivery_id or new.lease_id<>original.lease_id
            or new.task_id<>original.task_id or new.generation<>original.generation or new.session_ref<>original.runtime_session_ref
            or new.execution_instance_id<>original.runtime_execution_instance_id or new.protocol<>'RESPONSES'
        then raise exception 'PREPARED_CREDENTIAL_ORIGIN_INVALID'; end if;
    else
        if new.state='INVALIDATED' then return new; end if;
        select * into original from enterprise_ai_generation_preparation where delivery_id=new.id;
        if not found then return new; end if;
        if new.credential_id<>original.credential_id or new.session_ref<>original.runtime_session_ref or new.execution_instance_id<>original.runtime_execution_instance_id
        then raise exception 'PREPARED_CREDENTIAL_ORIGIN_INVALID'; end if;
        select * into credential from enterprise_ai_native_credential where id=original.credential_id;
        if new.state in ('CLAIMING','CLAIMED') and (credential.state<>'ACTIVE' or credential.native_expires_at<=clock_timestamp())
        then raise exception 'PREPARED_CREDENTIAL_SOURCE_UNAVAILABLE'; end if;
    end if;
    if not exists(select 1 from enterprise_ai_binding_lease l where l.id=original.lease_id and l.binding_id=original.binding_id
        and l.task_id=original.task_id and l.generation=original.generation and l.session_ref=original.runtime_session_ref
        and l.execution_instance_id=original.runtime_execution_instance_id and l.policy_epoch=original.policy_epoch
        and l.state='LIVE' and l.sequence=1 and l.expires_at>clock_timestamp())
        or not enterprise_ai_prepared_credential_source_is_current(original.binding_id)
    then raise exception 'PREPARED_CREDENTIAL_SOURCE_UNAVAILABLE'; end if;
    return new;
end $function$
;

-- enterprise_ai_prepared_credential_source_is_current

CREATE OR REPLACE FUNCTION public.enterprise_ai_prepared_credential_source_is_current(binding uuid)
 RETURNS boolean
 LANGUAGE sql
AS $function$
    with moment as materialized(select clock_timestamp() now)
    select exists(
        select 1 from enterprise_ai_generation_preparation p
        join enterprise_ai_generation g using(task_id,generation)
        join enterprise_ai_task t on t.id=p.task_id
        join enterprise_ai_desktop_task_owner o on o.task_id=p.task_id
        join enterprise_ai_binding b on b.id=p.binding_id
        join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
        join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
        join sys_user u on u.user_id=s.actor_id
        join enterprise_ai_desktop_identity i on i.instance_id=s.instance_id
        join enterprise_ai_model m on m.id=g.model_id
        join enterprise_ai_price_revision pr on pr.model_id=m.id and pr.model_revision=m.active_revision and pr.revision=m.active_price_revision
        join enterprise_ai_task_execution_limit caps on caps.task_id=p.task_id
        join enterprise_ai_task_execution_pointer pointer on pointer.task_id=p.task_id
        join enterprise_ai_task_generation_clock timer on timer.task_id=p.task_id and timer.generation=p.generation
        cross join enterprise_ai_control_state control cross join moment
        where p.binding_id=binding and control.instance_id=1
        and g.state='PREPARED' and g.native_turn_id is null and g.thread_id=pointer.native_thread_id
        and b.task_id=p.task_id and b.generation=p.generation and b.model_id=g.model_id and b.model_revision=g.model_revision and b.state='PENDING' and b.purpose='BUSINESS'
        and t.state='READY' and t.version=p.task_version and o.actor_id=p.runtime_actor_id
        and s.actor_id=p.runtime_actor_id and s.auth_version=p.runtime_auth_version and s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>moment.now
        and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null and u.auth_version=s.auth_version
        and e.session_ref=s.ref and e.id=g.execution_instance_id and g.session_ref=s.ref and e.expires_at>moment.now and e.key_fingerprint=p.runtime_key_fingerprint
        and i.public_id=p.runtime_enterprise_id and coalesce(p.runtime_qualified_at,p.business_checked_at)<=moment.now and p.runtime_expires_at>moment.now
        and p.policy_epoch=control.policy_epoch and g.policy_epoch=p.policy_epoch and p.catalog_version=control.catalog_version
        and m.active_revision=g.model_revision and m.active_price_revision=p.price_revision
        and caps.policy_ref=p.limit_policy_ref and pointer.generation=p.generation and pointer.version=p.generation+1
        and timer.state='OPEN' and timer.opened_at<=moment.now
        and (p.generation=1 or enterprise_ai_generation_prior_closed(p.task_id,p.generation,g.thread_id))
        and (select ceil(coalesce(sum(extract(epoch from(coalesce(k.closed_at,moment.now)-k.opened_at))*1000),0))
            from enterprise_ai_task_generation_clock k where k.task_id=p.task_id)<caps.max_active_millis
    );
$function$
;

-- enterprise_ai_prepared_generation_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_prepared_generation_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op='UPDATE' and old.state='CLOSED' and to_jsonb(new)<>to_jsonb(old) then raise exception 'NATIVE_TURN_CANNOT_REOPEN'; end if;
    if tg_op='INSERT' and new.state='PREPARED' then
        if new.generation<1 or new.thread_id is null or new.native_turn_id is not null
            or (new.generation>1 and not enterprise_ai_generation_prior_closed(new.task_id,new.generation,new.thread_id))
            or not exists(select 1 from enterprise_ai_desktop_task_owner where task_id=new.task_id)
            or not exists(select 1 from enterprise_ai_task_execution_limit where task_id=new.task_id)
        then raise exception 'GENERATION_PREPARATION_SOURCE_REQUIRED'; end if;
    elsif tg_op='UPDATE' and old.state='PREPARED' and new.state='CLOSED' then
        if (to_jsonb(new)-array['state','native_turn_id'])<>(to_jsonb(old)-array['state','native_turn_id']) or old.native_turn_id is not null
            or not exists(select 1 from enterprise_ai_generation_closure_receipt r join enterprise_ai_generation_closure_challenge c using(operation_id)
                join enterprise_ai_task_generation_clock k on k.task_id=c.task_id and k.generation=c.generation
                where r.state='ACCEPTED' and c.task_id=new.task_id and c.generation=new.generation and c.intent->>'nativeThreadId'=new.thread_id
                and c.intent->>'nativeTurnId'=new.native_turn_id and c.intent->>'nativeResult' in ('FAILED','INTERRUPTED')
                and k.state='CLOSED' and k.closure_operation_id=r.operation_id)
        then raise exception 'GENERATION_CLOSURE_SOURCE_REQUIRED'; end if;
    elsif tg_op='UPDATE' and (old.state='PREPARED' or new.state='PREPARED') then
        if (to_jsonb(new)-array['state','native_turn_id'])<>(to_jsonb(old)-array['state','native_turn_id']) or old.state<>'PREPARED' or new.state<>'RUNNING' or old.native_turn_id is not null or new.native_turn_id is null
            or not exists(select 1 from enterprise_ai_native_turn_activation a where a.task_id=new.task_id and a.generation=new.generation
                and a.native_thread_id=new.thread_id and a.native_turn_id=new.native_turn_id
                and enterprise_ai_native_turn_hold_source_is_current(a.hold_id,false))
        then raise exception 'GENERATION_ACTIVATION_UNAVAILABLE'; end if;
    elsif tg_op='UPDATE' and exists(select 1 from enterprise_ai_native_turn_activation a where a.task_id=new.task_id and a.generation=new.generation) then
        if (to_jsonb(new)-'state')<>(to_jsonb(old)-'state') or new.state not in ('RUNNING','STOPPING','CLOSED') or (old.state='STOPPING' and new.state not in ('STOPPING','CLOSED')) or (old.state='CLOSED' and new.state<>'CLOSED')
        then raise exception 'NATIVE_TURN_CANNOT_REOPEN'; end if;
    end if;
    return new;
end $function$
;

-- enterprise_ai_reject_snapshot_mutation

CREATE OR REPLACE FUNCTION public.enterprise_ai_reject_snapshot_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_table_name='enterprise_ai_model_revision' and tg_op='UPDATE' then
        if old.retired_at is null and new.retired_at is not null and (to_jsonb(new)-'retired_at')=(to_jsonb(old)-'retired_at') then return new; end if;
    end if;
    raise exception 'immutable AI configuration snapshot';
end;
$function$
;

-- enterprise_ai_require_task_call_room

CREATE OR REPLACE FUNCTION public.enterprise_ai_require_task_call_room(task uuid, gen bigint, extra bigint, allow_prepared boolean)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
declare limits enterprise_ai_task_execution_limit; calls record; active_millis numeric;
begin
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'TASK_EXECUTION_ISOLATION_UNSUPPORTED'; end if;
    if extra not in (0,1) then raise exception 'TASK_COUNTERS_UNAVAILABLE'; end if;
    perform id from enterprise_instance where id=1 for update;
    if not found then raise exception 'enterprise instance is unavailable'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not found then raise exception 'AI control is unavailable'; end if;
    perform id from enterprise_ai_task where id=task for update;
    select * into limits from enterprise_ai_task_execution_limit where task_id=task;
    if not found then raise exception 'TASK_LIMITS_NOT_CONFIGURED'; end if;
    if not exists(select 1 from enterprise_ai_task_execution_pointer p join enterprise_ai_generation g
        on g.task_id=p.task_id and g.generation=p.generation join enterprise_ai_task_generation_clock c on c.task_id=g.task_id and c.generation=g.generation
        where p.task_id=task and p.generation=gen and c.state='OPEN' and p.native_thread_id=g.thread_id
        and (g.state in ('READY','RUNNING') or (allow_prepared and g.state='PREPARED')))
        or exists(select 1 from enterprise_ai_task_generation_clock where task_id=task and state='UNKNOWN')
        or not exists(select 1 from enterprise_ai_task where id=task and state in ('READY','RUNNING'))
    then raise exception 'TASK_EXECUTION_POINTER_SOURCE_UNAVAILABLE'; end if;
    select * into calls from enterprise_ai_task_call_counts(task,clock_timestamp());
    if calls.consumed+calls.held+extra>limits.max_calls then raise exception 'TASK_CALL_LIMIT_EXCEEDED'; end if;
    -- Transport completion cannot erase a native unresolved call.
    if calls.failures+calls.unresolved+calls.held+extra>limits.max_consecutive_failures then raise exception 'TASK_FAILURE_LIMIT_EXCEEDED'; end if;
    select ceil(coalesce(sum(extract(epoch from (coalesce(closed_at,clock_timestamp())-opened_at))*1000),0)) into active_millis
        from enterprise_ai_task_generation_clock where task_id=task;
    if active_millis<0 then raise exception 'TASK_COUNTERS_UNAVAILABLE'; end if;
    if active_millis>=limits.max_active_millis then raise exception 'TASK_ACTIVE_TIME_LIMIT_EXCEEDED'; end if;
end $function$
;

-- enterprise_ai_revision_admission_guard

CREATE FUNCTION public.enterprise_ai_revision_admission_guard() RETURNS trigger LANGUAGE plpgsql AS $function$
declare model bigint; mapping bigint;
begin
    if tg_table_name='enterprise_ai_model' then
        if new.active_revision is null or (tg_op='UPDATE' and new.active_revision is not distinct from old.active_revision
            and not (new.enabled and not old.enabled)) then return new; end if;
        model:=new.id; mapping:=new.active_revision;
    elsif tg_table_name='enterprise_ai_generation' then
        if new.state='CLOSED' then return new; end if;
        model:=new.model_id; mapping:=new.model_revision;
    elsif tg_table_name='enterprise_ai_binding' then
        if new.state not in ('PENDING','ACTIVE') then return new; end if;
        model:=new.model_id; mapping:=new.model_revision;
    elsif tg_table_name='enterprise_ai_operation' then
        if new.target_type<>'MODEL' or new.kind<>'MODEL_CHECK'
            or (new.state not in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')
                and new.cleanup_state not in ('PENDING','RUNNING','UNKNOWN','FAILED')) then return new; end if;
        if new.desired_revision is not null then perform enterprise_ai_revision_require_available(new.target_id,new.desired_revision); end if;
        if new.previous_revision is not null and new.previous_revision is distinct from new.desired_revision then
            perform enterprise_ai_revision_require_available(new.target_id,new.previous_revision); end if;
        return new;
    else raise exception 'unsupported native revision admission source';
    end if;
    perform enterprise_ai_revision_require_available(model,mapping); return new;
end $function$;

-- enterprise_ai_revision_require_available

CREATE OR REPLACE FUNCTION public.enterprise_ai_revision_require_available(model bigint, mapping bigint)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if model is null or mapping is null then raise exception 'mapping identity is unavailable'; end if;
    if current_setting('transaction_isolation')<>'read committed'
        and exists(select 1 from enterprise_ai_native_model_revision where model_id=model and model_revision=mapping) then
        raise exception 'native mapping admission requires READ COMMITTED';
    end if;
    if not exists(select 1 from enterprise_ai_model_revision where model_id=model and revision=mapping and retired_at is null)
        or exists(select 1 from enterprise_ai_operation where kind='REVISION_RETIRE' and target_id=model and desired_revision=mapping
            and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED'))
        or exists(select 1 from enterprise_ai_native_model_retirement_intent where model_id=model and model_revision=mapping) then
        raise exception 'retired or retiring mapping cannot receive new ownership';
    end if;
end $function$
;

-- enterprise_ai_revision_retirement_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_revision_retirement_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if old.retired_at is not null or new.retired_at is null then return new; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if exists(select 1 from enterprise_ai_model where id=new.model_id and active_revision=new.revision)
        or exists(select 1 from enterprise_ai_revision_retirement_dependency where model_id=new.model_id and revision=new.revision) then
        raise exception 'mapping retirement requires cleared active pointer and authoritative dependency completion';
    end if;
    return new;
end $function$
;

-- enterprise_ai_task_call_counts

CREATE FUNCTION public.enterprise_ai_task_call_counts(task uuid, as_of timestamptz)
RETURNS TABLE(consumed bigint,held bigint,released bigint,failures bigint,unresolved bigint)
LANGUAGE sql VOLATILE AS $function$
    select count(*) filter(where send_claimed_at is not null),
        count(*) filter(where send_claimed_at is null and state in ('HELD','CONFIRMED') and expires_at>as_of),
        count(*) filter(where send_claimed_at is null and (state not in ('HELD','CONFIRMED') or expires_at<=as_of)),
        0::bigint,
        count(*) filter(where send_claimed_at is not null)
    from enterprise_ai_native_request_hold where task_id=task
$function$;

-- enterprise_ai_task_clock_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_task_clock_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op='DELETE' then raise exception 'TASK_GENERATION_CLOCK_RETAINED'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;perform id from enterprise_ai_task where id=new.task_id for update;
    if tg_op='INSERT' then
        if new.closed_at is not null or new.closure_operation_id is not null or not exists(select 1 from enterprise_ai_generation g where g.task_id=new.task_id and g.generation=new.generation
            and g.thread_id=new.native_thread_id and g.state in ('PREPARED','READY','RUNNING')) then raise exception 'TASK_GENERATION_CLOCK_OWNER_INVALID'; end if;
        new.opened_at=clock_timestamp();new.state='OPEN';
    elsif new.state='CLOSED' then
        if old.state<>'OPEN' or (to_jsonb(new)-array['state','closed_at','closure_operation_id'])<>(to_jsonb(old)-array['state','closed_at','closure_operation_id'])
            or not exists(select 1 from enterprise_ai_generation_closure_receipt r join enterprise_ai_generation_closure_challenge c using(operation_id)
                where r.operation_id=new.closure_operation_id and r.state='ACCEPTED' and r.task_id=new.task_id and r.generation=new.generation
                and c.intent->>'nativeThreadId'=new.native_thread_id and new.closed_at=r.created_at and new.closed_at>=old.opened_at)
        then raise exception 'TASK_GENERATION_CLOCK_CLOSURE_REQUIRED'; end if;
    elsif (to_jsonb(new)-'state')<>(to_jsonb(old)-'state') or old.state<>'OPEN' or new.state<>'UNKNOWN' then raise exception 'TASK_GENERATION_CLOCK_IMMUTABLE';
    end if;
    return new;
end $function$
;

-- enterprise_ai_task_create_challenge_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_task_create_challenge_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if tg_op='DELETE' then raise exception 'Task creation challenge history is retained'; end if;
    if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at')
        or old.consumed_at is not null or new.consumed_at is null
    then raise exception 'Task creation challenge identity and consumption are immutable'; end if;
    new.consumed_at=clock_timestamp();
    if new.consumed_at>=old.expires_at then raise exception 'Task creation challenge expired'; end if;
    return new;
end;
$function$
;

-- enterprise_ai_task_create_history_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_task_create_history_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare c enterprise_ai_task_create_challenge;
begin
    if tg_op<>'INSERT' then raise exception 'Task creation history is immutable'; end if;
    select challenge.* into c from enterprise_ai_task_create_challenge challenge
        join enterprise_ai_desktop_task_owner owner on owner.operation_id=challenge.operation_id
        where owner.task_id=new.task_id;
    if c.id is null or c.consumed_at is null then raise exception 'Task creation authority is missing'; end if;
    if tg_table_name='enterprise_ai_task_thread' then
        if new.instance_id<>1 or new.native_thread_id<>c.native_thread_id or new.subject_type<>'USER' or new.subject_id<>c.actor_id::text
        then raise exception 'Native thread cannot be transferred to another task or owner'; end if;
    elsif new.operation_id<>c.operation_id or new.task_version<>1 then raise exception 'Task receipt changed original operation'; end if;
    return new;
end;
$function$
;

-- enterprise_ai_task_execution_lock

CREATE OR REPLACE FUNCTION public.enterprise_ai_task_execution_lock()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare task uuid;
begin
    -- These short writers rely on fresh statements after waiting for the original control lock.
    -- A repeatable snapshot must not hide a Desktop owner committed by the previous holder.
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'TASK_EXECUTION_ISOLATION_UNSUPPORTED'; end if;
    task=new.task_id;
    perform id from enterprise_instance where id=1 for update;
    if not found then raise exception 'enterprise instance is unavailable'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not found then raise exception 'AI control is unavailable'; end if;
    perform id from enterprise_ai_task where id=task for update;
    if tg_table_name<>'enterprise_ai_desktop_task_owner'
        and exists(select 1 from enterprise_ai_desktop_task_owner where task_id=task)
        and not exists(select 1 from enterprise_ai_task_execution_limit where task_id=task)
    then raise exception 'TASK_LIMITS_NOT_CONFIGURED'; end if;
    return new;
end $function$
;

-- enterprise_ai_task_execution_source_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_task_execution_source_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare task uuid;
begin
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'TASK_EXECUTION_ISOLATION_UNSUPPORTED'; end if;
    task=new.task_id;
    perform id from enterprise_instance where id=1 for update;
    if not found then raise exception 'enterprise instance is unavailable'; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if not found then raise exception 'AI control is unavailable'; end if;
    perform id from enterprise_ai_task where id=task for update;
    if not exists(select 1 from enterprise_ai_task_execution_limit where task_id=task) then
        if exists(select 1 from enterprise_ai_desktop_task_owner where task_id=task)
            and exists(select 1 from enterprise_ai_generation where task_id=task)
        then raise exception 'TASK_LIMITS_NOT_CONFIGURED'; end if;
        return new; -- Metadata-only Desktop owners do not acquire execution authority.
    end if;
    if exists(select 1 from enterprise_ai_desktop_task_owner where task_id=task)
        and exists(select 1 from enterprise_ai_generation g where g.task_id=task
            and not exists(select 1 from enterprise_ai_task_thread t where t.task_id=task and t.native_thread_id=g.thread_id))
    then raise exception 'TASK_THREAD_NOT_OWNED'; end if;
    if (select count(*) from enterprise_ai_task_execution_pointer where task_id=task)<>1
        or (select count(*) from enterprise_ai_task_generation_clock where task_id=task)<>(select count(*) from enterprise_ai_generation where task_id=task)
        or exists(select 1 from enterprise_ai_task_execution_pointer p where p.task_id=task and p.generation is distinct from
            (select max(generation) from enterprise_ai_task_generation_clock where task_id=task))
    then raise exception 'TASK_EXECUTION_SOURCE_INCOMPLETE'; end if;
    return new;
end $function$
;

-- enterprise_ai_task_generation_tracking

CREATE OR REPLACE FUNCTION public.enterprise_ai_task_generation_tracking()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    if not exists(select 1 from enterprise_ai_task_execution_limit where task_id=new.task_id) then return new; end if;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;perform id from enterprise_ai_task where id=new.task_id for update;
    if tg_op='INSERT' then
        if new.thread_id is null or new.state not in ('PREPARED','READY','RUNNING')
            or (new.generation=1 and (exists(select 1 from enterprise_ai_task_generation_clock where task_id=new.task_id)
                or not exists(select 1 from enterprise_ai_task_execution_pointer where task_id=new.task_id and generation is null and version=1)))
            or (new.generation>1 and (new.state<>'PREPARED' or not enterprise_ai_generation_prior_closed(new.task_id,new.generation,new.thread_id)
                or not exists(select 1 from enterprise_ai_task_execution_pointer where task_id=new.task_id and generation=new.generation-1 and version=new.generation)))
        then raise exception 'TASK_PRIOR_EXECUTION_UNRESOLVED'; end if;
        if exists(select 1 from enterprise_ai_desktop_task_owner where task_id=new.task_id)
            and not exists(select 1 from enterprise_ai_task_thread where task_id=new.task_id and native_thread_id=new.thread_id)
        then raise exception 'TASK_THREAD_NOT_OWNED'; end if;
        insert into enterprise_ai_task_generation_clock(task_id,generation,native_thread_id) values(new.task_id,new.generation,new.thread_id);
        update enterprise_ai_task_execution_pointer set generation=new.generation,native_thread_id=new.thread_id,version=version+1 where task_id=new.task_id;
    elsif new.state in ('STOPPING','CLOSED') then
        update enterprise_ai_task_generation_clock set state='UNKNOWN' where task_id=new.task_id and generation=new.generation and state='OPEN';
    end if;
    return new;
end $function$
;

-- enterprise_ai_task_limit_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_task_limit_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    perform id from enterprise_ai_task where id=new.task_id for update;
    if tg_op<>'INSERT' then raise exception 'TASK_EXECUTION_LIMIT_IMMUTABLE'; end if;
    if new.policy_ref<>'TASK_LIMITS_V1:'||encode(sha256(convert_to(format('{"maxCalls":"%s","maxActiveMillis":"%s","maxConsecutiveFailures":"%s"}',
        new.max_calls,new.max_active_millis,new.max_consecutive_failures),'UTF8')),'hex') then raise exception 'TASK_LIMIT_POLICY_DIGEST_INVALID'; end if;
    if exists(select 1 from enterprise_ai_generation where task_id=new.task_id)
    then raise exception 'TASK_EXECUTION_HISTORY_UNAVAILABLE'; end if;
    new.frozen_at=clock_timestamp();
    return new;
end $function$
;

-- enterprise_ai_task_pointer_guard

CREATE OR REPLACE FUNCTION public.enterprise_ai_task_pointer_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare expected bigint; thread varchar(128);
begin
    if tg_op='DELETE' then raise exception 'TASK_EXECUTION_POINTER_RETAINED'; end if;
    if tg_op='INSERT' then
        if new.generation is not null or new.native_thread_id is not null or new.version<>1 then raise exception 'TASK_EXECUTION_POINTER_INITIAL_INVALID'; end if;
    else
        if new.task_id<>old.task_id or new.version<>old.version+1 then raise exception 'TASK_EXECUTION_POINTER_IMMUTABLE'; end if;
        select max(generation) into expected from enterprise_ai_task_generation_clock where task_id=new.task_id;
        select native_thread_id into thread from enterprise_ai_task_generation_clock where task_id=new.task_id and generation=expected;
        if expected is null or new.generation is distinct from expected or new.native_thread_id is distinct from thread
            or (old.generation is null and (expected<>1 or old.version<>1))
            or (old.generation is not null and (expected<>old.generation+1 or old.version<>old.generation+1
                or not enterprise_ai_generation_prior_closed(new.task_id,expected,thread)))
            or new.version<>new.generation+1 then raise exception 'TASK_EXECUTION_POINTER_SOURCE_UNAVAILABLE'; end if;
    end if;
    return new;
end $function$
;

-- enterprise_ai_validate_grant

CREATE OR REPLACE FUNCTION public.enterprise_ai_validate_grant()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare g enterprise_ai_model_grant;
begin
    select * into g from enterprise_ai_model_grant where subject_type=new.subject_type and subject_id=new.subject_id;
    if not found then return new; end if;
    if (g.subject_type='DEPARTMENT' and not exists (select 1 from sys_dept where dept_id=g.subject_id and del_flag='0')) or
       (g.subject_type='USER' and not exists (select 1 from sys_user where user_id=g.subject_id and del_flag='0')) then
        raise exception 'AI grant subject does not exist';
    end if;
    if g.allow_mode='INHERIT' and exists (select 1 from enterprise_ai_model_grant_item where subject_type=g.subject_type and subject_id=g.subject_id and permission='ALLOW') then
        raise exception 'INHERIT cannot contain ALLOW';
    end if;
    return new;
end;
$function$
;

ALTER TABLE ONLY public.enterprise_ai_binding
    ADD CONSTRAINT enterprise_ai_binding_id_task_id_generation_model_id_model__key UNIQUE (id, task_id, generation, model_id, model_revision, purpose);


ALTER TABLE ONLY public.enterprise_ai_binding_lease
    ADD CONSTRAINT enterprise_ai_binding_lease_binding_id_key UNIQUE (binding_id);


ALTER TABLE ONLY public.enterprise_ai_binding_lease_event
    ADD CONSTRAINT enterprise_ai_binding_lease_event_pkey PRIMARY KEY (lease_id, sequence);


ALTER TABLE ONLY public.enterprise_ai_binding_lease
    ADD CONSTRAINT enterprise_ai_binding_lease_id_binding_id_task_id_generatio_key UNIQUE (id, binding_id, task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_binding_lease
    ADD CONSTRAINT enterprise_ai_binding_lease_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_binding
    ADD CONSTRAINT enterprise_ai_binding_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_control_outbox
    ADD CONSTRAINT enterprise_ai_control_outbox_control_version_event_type_tar_key UNIQUE (control_version, event_type, target_type, target_id);


ALTER TABLE ONLY public.enterprise_ai_control_outbox
    ADD CONSTRAINT enterprise_ai_control_outbox_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_control_state
    ADD CONSTRAINT enterprise_ai_control_state_pkey PRIMARY KEY (instance_id);


ALTER TABLE ONLY public.enterprise_ai_credential_challenge
    ADD CONSTRAINT enterprise_ai_credential_challenge_operation_id_key UNIQUE (operation_id);


ALTER TABLE ONLY public.enterprise_ai_credential_challenge
    ADD CONSTRAINT enterprise_ai_credential_challenge_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_credential_cleanup_challenge
    ADD CONSTRAINT enterprise_ai_credential_cleanup_challenge_operation_id_key UNIQUE (operation_id);


ALTER TABLE ONLY public.enterprise_ai_credential_cleanup_challenge
    ADD CONSTRAINT enterprise_ai_credential_cleanup_challenge_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_credential_cleanup_receipt
    ADD CONSTRAINT enterprise_ai_credential_cleanup_receipt_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_credential_control_receipt
    ADD CONSTRAINT enterprise_ai_credential_control_receipt_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_desktop_identity
    ADD CONSTRAINT enterprise_ai_desktop_identity_pkey PRIMARY KEY (instance_id);


ALTER TABLE ONLY public.enterprise_ai_desktop_identity
    ADD CONSTRAINT enterprise_ai_desktop_identity_public_id_key UNIQUE (public_id);


ALTER TABLE ONLY public.enterprise_ai_desktop_session
    ADD CONSTRAINT enterprise_ai_desktop_session_pkey PRIMARY KEY (ref);


ALTER TABLE ONLY public.enterprise_ai_desktop_session
    ADD CONSTRAINT enterprise_ai_desktop_session_token_fingerprint_key UNIQUE (token_fingerprint);


ALTER TABLE ONLY public.enterprise_ai_desktop_task_owner
    ADD CONSTRAINT enterprise_ai_desktop_task_owner_actor_id_client_task_id_key UNIQUE (actor_id, client_task_id);


ALTER TABLE ONLY public.enterprise_ai_desktop_task_owner
    ADD CONSTRAINT enterprise_ai_desktop_task_owner_operation_id_key UNIQUE (operation_id);


ALTER TABLE ONLY public.enterprise_ai_desktop_task_owner
    ADD CONSTRAINT enterprise_ai_desktop_task_owner_pkey PRIMARY KEY (task_id);


ALTER TABLE ONLY public.enterprise_ai_execution_challenge
    ADD CONSTRAINT enterprise_ai_execution_challenge_execution_instance_id_key UNIQUE (execution_instance_id);


ALTER TABLE ONLY public.enterprise_ai_execution_challenge
    ADD CONSTRAINT enterprise_ai_execution_challenge_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_execution_challenge
    ADD CONSTRAINT enterprise_ai_execution_challenge_session_ref_request_id_key UNIQUE (session_ref, request_id);


ALTER TABLE ONLY public.enterprise_ai_execution_instance
    ADD CONSTRAINT enterprise_ai_execution_instance_challenge_id_key UNIQUE (challenge_id);


ALTER TABLE ONLY public.enterprise_ai_execution_instance
    ADD CONSTRAINT enterprise_ai_execution_instance_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_gateway_service_event
    ADD CONSTRAINT enterprise_ai_gateway_service_event_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_gateway_service_identity
    ADD CONSTRAINT enterprise_ai_gateway_service_ident_certificate_fingerprint_key UNIQUE (certificate_fingerprint);


ALTER TABLE ONLY public.enterprise_ai_gateway_service_identity
    ADD CONSTRAINT enterprise_ai_gateway_service_identity_gateway_id_key UNIQUE (gateway_id);


ALTER TABLE ONLY public.enterprise_ai_gateway_service_identity
    ADD CONSTRAINT enterprise_ai_gateway_service_identity_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_generation_challenge
    ADD CONSTRAINT enterprise_ai_generation_challenge_operation_id_key UNIQUE (operation_id);


ALTER TABLE ONLY public.enterprise_ai_generation_challenge
    ADD CONSTRAINT enterprise_ai_generation_challenge_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_generation_closure_challenge
    ADD CONSTRAINT enterprise_ai_generation_closure_challenge_operation_id_key UNIQUE (operation_id);


ALTER TABLE ONLY public.enterprise_ai_generation_closure_challenge
    ADD CONSTRAINT enterprise_ai_generation_closure_challenge_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_generation_closure_receipt
    ADD CONSTRAINT enterprise_ai_generation_closure_receipt_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_generation_control_receipt
    ADD CONSTRAINT enterprise_ai_generation_control_receipt_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_generation_lifecycle_challenge
    ADD CONSTRAINT enterprise_ai_generation_lifecycle_challenge_operation_id_key UNIQUE (operation_id);


ALTER TABLE ONLY public.enterprise_ai_generation_lifecycle_challenge
    ADD CONSTRAINT enterprise_ai_generation_lifecycle_challenge_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_generation_lifecycle_receipt
    ADD CONSTRAINT enterprise_ai_generation_lifecycle_receipt_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_generation
    ADD CONSTRAINT enterprise_ai_generation_pkey PRIMARY KEY (task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_generation_preparation
    ADD CONSTRAINT enterprise_ai_generation_preparation_binding_id_key UNIQUE (binding_id);


ALTER TABLE ONLY public.enterprise_ai_generation_preparation
    ADD CONSTRAINT enterprise_ai_generation_preparation_credential_id_key UNIQUE (credential_id);


ALTER TABLE ONLY public.enterprise_ai_generation_preparation
    ADD CONSTRAINT enterprise_ai_generation_preparation_delivery_id_key UNIQUE (delivery_id);


ALTER TABLE ONLY public.enterprise_ai_generation_preparation
    ADD CONSTRAINT enterprise_ai_generation_preparation_lease_id_key UNIQUE (lease_id);


ALTER TABLE ONLY public.enterprise_ai_generation_preparation
    ADD CONSTRAINT enterprise_ai_generation_preparation_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_generation_preparation
    ADD CONSTRAINT enterprise_ai_generation_preparation_task_id_generation_key UNIQUE (task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_generation
    ADD CONSTRAINT enterprise_ai_generation_task_id_generation_model_id_model__key UNIQUE (task_id, generation, model_id, model_revision);


ALTER TABLE ONLY public.enterprise_ai_goal_turn_activation
    ADD CONSTRAINT enterprise_ai_goal_turn_activ_task_id_native_thread_id_nati_key UNIQUE (task_id, native_thread_id, native_turn_id);


ALTER TABLE ONLY public.enterprise_ai_goal_turn_activation
    ADD CONSTRAINT enterprise_ai_goal_turn_activation_hold_id_key UNIQUE (hold_id);


ALTER TABLE ONLY public.enterprise_ai_goal_turn_activation
    ADD CONSTRAINT enterprise_ai_goal_turn_activation_pkey PRIMARY KEY (task_id, generation, native_turn_id);


ALTER TABLE ONLY public.enterprise_ai_impact_item
    ADD CONSTRAINT enterprise_ai_impact_item_pkey PRIMARY KEY (preview_id, ordinal);


ALTER TABLE ONLY public.enterprise_ai_impact_preview
    ADD CONSTRAINT enterprise_ai_impact_preview_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_integration_outbox
    ADD CONSTRAINT enterprise_ai_integration_out_operation_id_aggregate_versio_key UNIQUE (operation_id, aggregate_version, event_type);


ALTER TABLE ONLY public.enterprise_ai_integration_outbox
    ADD CONSTRAINT enterprise_ai_integration_outbox_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_model
    ADD CONSTRAINT enterprise_ai_model_alias_key UNIQUE (alias);


ALTER TABLE ONLY public.enterprise_ai_model_default
    ADD CONSTRAINT enterprise_ai_model_default_pkey PRIMARY KEY (instance_id);


ALTER TABLE ONLY public.enterprise_ai_model_grant_item
    ADD CONSTRAINT enterprise_ai_model_grant_item_pkey PRIMARY KEY (subject_type, subject_id, model_id);


ALTER TABLE ONLY public.enterprise_ai_model_grant
    ADD CONSTRAINT enterprise_ai_model_grant_pkey PRIMARY KEY (subject_type, subject_id);


ALTER TABLE ONLY public.enterprise_ai_model
    ADD CONSTRAINT enterprise_ai_model_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_model_revision
    ADD CONSTRAINT enterprise_ai_model_revision_pkey PRIMARY KEY (model_id, revision);


ALTER TABLE ONLY public.enterprise_ai_native_authentication_failure
    ADD CONSTRAINT enterprise_ai_native_authentication_failure_hold_id_key UNIQUE (hold_id);


ALTER TABLE ONLY public.enterprise_ai_native_authentication_failure
    ADD CONSTRAINT enterprise_ai_native_authentication_failure_pkey PRIMARY KEY (task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_native_budget_control
    ADD CONSTRAINT enterprise_ai_native_budget_control_operation_id_key UNIQUE (operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_budget_control
    ADD CONSTRAINT enterprise_ai_native_budget_control_pkey PRIMARY KEY (subject_ref);


ALTER TABLE ONLY public.enterprise_ai_native_budget_intent
    ADD CONSTRAINT enterprise_ai_native_budget_intent_origin_command_id_key UNIQUE (origin_command_id);


ALTER TABLE ONLY public.enterprise_ai_native_budget_intent
    ADD CONSTRAINT enterprise_ai_native_budget_intent_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_budget_intent
    ADD CONSTRAINT enterprise_ai_native_budget_intent_send_claim_key UNIQUE (send_claim);


ALTER TABLE ONLY public.enterprise_ai_native_credential
    ADD CONSTRAINT enterprise_ai_native_credenti_id_delivery_id_session_ref_ex_key UNIQUE (id, delivery_id, session_ref, execution_instance_id);


ALTER TABLE ONLY public.enterprise_ai_native_credential_authentication_failure
    ADD CONSTRAINT enterprise_ai_native_credential_authentication_failure_pkey PRIMARY KEY (task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_native_credential
    ADD CONSTRAINT enterprise_ai_native_credential_delivery_id_key UNIQUE (delivery_id);


ALTER TABLE ONLY public.enterprise_ai_native_credential_event
    ADD CONSTRAINT enterprise_ai_native_credential_event_pkey PRIMARY KEY (credential_id, version);


ALTER TABLE ONLY public.enterprise_ai_native_credential_gateway
    ADD CONSTRAINT enterprise_ai_native_credential_gateway_pkey PRIMARY KEY (credential_id);


ALTER TABLE ONLY public.enterprise_ai_native_credential
    ADD CONSTRAINT enterprise_ai_native_credential_key_alias_key UNIQUE (key_alias);


ALTER TABLE ONLY public.enterprise_ai_native_credential
    ADD CONSTRAINT enterprise_ai_native_credential_native_fingerprint_key UNIQUE (native_fingerprint);


ALTER TABLE ONLY public.enterprise_ai_native_credential
    ADD CONSTRAINT enterprise_ai_native_credential_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_native_credential_reference_fence
    ADD CONSTRAINT enterprise_ai_native_credential_reference_fence_pkey PRIMARY KEY (provider_id, credential_version);


ALTER TABLE ONLY public.enterprise_ai_native_provider_credential
    ADD CONSTRAINT enterprise_ai_native_credential_source_identity UNIQUE (provider_id, credential_version, operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_delivery
    ADD CONSTRAINT enterprise_ai_native_delivery_credential_id_key UNIQUE (credential_id);


ALTER TABLE ONLY public.enterprise_ai_native_delivery_event
    ADD CONSTRAINT enterprise_ai_native_delivery_event_pkey PRIMARY KEY (delivery_id, version);


ALTER TABLE ONLY public.enterprise_ai_native_delivery
    ADD CONSTRAINT enterprise_ai_native_delivery_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_native_fleet_observation
    ADD CONSTRAINT enterprise_ai_native_fleet_observation_pkey PRIMARY KEY (capture_id);


ALTER TABLE ONLY public.enterprise_ai_native_host_pid_map
    ADD CONSTRAINT enterprise_ai_native_host_pid_map_pkey PRIMARY KEY (capture_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_intent
    ADD CONSTRAINT enterprise_ai_native_model_ch_operation_id_model_id_model_r_key UNIQUE (operation_id, model_id, model_revision, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_call_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_call__operation_id_case_id_key UNIQUE (operation_id, case_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_call_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_call__operation_id_ordinal_key UNIQUE (operation_id, ordinal);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_call_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_call_cl_logical_request_id_key UNIQUE (logical_request_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_call_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_call_claim_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_case_confirmation
    ADD CONSTRAINT enterprise_ai_native_model_check_case__operation_id_case_id_key UNIQUE (operation_id, case_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_case_confirmation
    ADD CONSTRAINT enterprise_ai_native_model_check_case_confirmation_hold_id_key UNIQUE (hold_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_case_confirmation
    ADD CONSTRAINT enterprise_ai_native_model_check_case_confirmation_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_intent
    ADD CONSTRAINT enterprise_ai_native_model_check_intent_check_id_key UNIQUE (check_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_intent
    ADD CONSTRAINT enterprise_ai_native_model_check_intent_origin_command_id_key UNIQUE (origin_command_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_intent
    ADD CONSTRAINT enterprise_ai_native_model_check_intent_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_ke_operation_id_send_claim_key UNIQUE (operation_id, send_claim);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_ack
    ADD CONSTRAINT enterprise_ai_native_model_check_key_ack_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_key_claim_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_key_claim_send_claim_key UNIQUE (send_claim);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_cleanup_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_key_cleanup_c_delete_claim_key UNIQUE (delete_claim);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_cleanup_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_key_cleanup_claim_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_delivery
    ADD CONSTRAINT enterprise_ai_native_model_check_key_delivery_claim_nonce_key UNIQUE (claim_nonce);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_delivery
    ADD CONSTRAINT enterprise_ai_native_model_check_key_delivery_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_observation
    ADD CONSTRAINT enterprise_ai_native_model_check_key_observation_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_request_hold
    ADD CONSTRAINT enterprise_ai_native_model_check_request_hold_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_request_hold
    ADD CONSTRAINT enterprise_ai_native_model_check_request_logical_request_id_key UNIQUE (logical_request_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_cost_sample
    ADD CONSTRAINT enterprise_ai_native_model_co_operation_id_catalog_revision_key UNIQUE (operation_id, catalog_revision, catalog_loaded_at, pricing_digest);


ALTER TABLE ONLY public.enterprise_ai_native_model_cost_sample
    ADD CONSTRAINT enterprise_ai_native_model_cost_sample_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_native_model_credential
    ADD CONSTRAINT enterprise_ai_native_model_credential_pkey PRIMARY KEY (model_id, model_revision, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_delete_claim
    ADD CONSTRAINT enterprise_ai_native_model_de_operation_id_price_revision_s_key UNIQUE (operation_id, price_revision, send_claim);


ALTER TABLE ONLY public.enterprise_ai_native_model_delete_ack
    ADD CONSTRAINT enterprise_ai_native_model_delete_ack_pkey PRIMARY KEY (operation_id, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_delete_claim
    ADD CONSTRAINT enterprise_ai_native_model_delete_claim_pkey PRIMARY KEY (operation_id, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_delete_claim
    ADD CONSTRAINT enterprise_ai_native_model_delete_claim_send_claim_key UNIQUE (send_claim);


ALTER TABLE ONLY public.enterprise_ai_native_model_delete_observation
    ADD CONSTRAINT enterprise_ai_native_model_delete_observation_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_native_model_intent
    ADD CONSTRAINT enterprise_ai_native_model_in_model_id_model_revision_price_key UNIQUE (model_id, model_revision, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_intent
    ADD CONSTRAINT enterprise_ai_native_model_intent_origin_command_id_key UNIQUE (origin_command_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_intent
    ADD CONSTRAINT enterprise_ai_native_model_intent_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_intent
    ADD CONSTRAINT enterprise_ai_native_model_intent_send_claim_key UNIQUE (send_claim);


ALTER TABLE ONLY public.enterprise_ai_native_model_mapping
    ADD CONSTRAINT enterprise_ai_native_model_mapping_origin_command_id_key UNIQUE (origin_command_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_mapping
    ADD CONSTRAINT enterprise_ai_native_model_mapping_pkey PRIMARY KEY (model_id, model_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_retirement_intent
    ADD CONSTRAINT enterprise_ai_native_model_re_operation_id_model_id_model_r_key UNIQUE (operation_id, model_id, model_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_retirement_intent
    ADD CONSTRAINT enterprise_ai_native_model_retireme_model_id_model_revision_key UNIQUE (model_id, model_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_retirement_intent
    ADD CONSTRAINT enterprise_ai_native_model_retirement_int_origin_command_id_key UNIQUE (origin_command_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_retirement_intent
    ADD CONSTRAINT enterprise_ai_native_model_retirement_intent_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_retirement_target
    ADD CONSTRAINT enterprise_ai_native_model_retirement_t_create_operation_id_key UNIQUE (create_operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_retirement_target
    ADD CONSTRAINT enterprise_ai_native_model_retirement_target_deployment_id_key UNIQUE (deployment_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_retirement_target
    ADD CONSTRAINT enterprise_ai_native_model_retirement_target_pkey PRIMARY KEY (operation_id, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_revision
    ADD CONSTRAINT enterprise_ai_native_model_revision_deployment_id_key UNIQUE (deployment_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_revision
    ADD CONSTRAINT enterprise_ai_native_model_revision_pkey PRIMARY KEY (model_id, model_revision, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_revision
    ADD CONSTRAINT enterprise_ai_native_model_revision_route_key UNIQUE (route);


ALTER TABLE ONLY public.enterprise_ai_native_process_census
    ADD CONSTRAINT enterprise_ai_native_process_census_pkey PRIMARY KEY (capture_id);


ALTER TABLE ONLY public.enterprise_ai_native_process_quiesce
    ADD CONSTRAINT enterprise_ai_native_process_quie_channel_digest_process_id_key UNIQUE (channel_digest, process_id);


ALTER TABLE ONLY public.enterprise_ai_native_process_quiesce_fact
    ADD CONSTRAINT enterprise_ai_native_process_quiesce_fact_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_native_process_quiesce
    ADD CONSTRAINT enterprise_ai_native_process_quiesce_id_process_id_key UNIQUE (id, process_id);


ALTER TABLE ONLY public.enterprise_ai_native_process_quiesce
    ADD CONSTRAINT enterprise_ai_native_process_quiesce_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_native_process_quiesce
    ADD CONSTRAINT enterprise_ai_native_process_quiesce_process_id_key UNIQUE (process_id);


ALTER TABLE ONLY public.enterprise_ai_native_process_quiesce
    ADD CONSTRAINT enterprise_ai_native_process_quiesce_quiesce_id_key UNIQUE (quiesce_id);


ALTER TABLE ONLY public.enterprise_ai_native_provider_credential
    ADD CONSTRAINT enterprise_ai_native_provider_credential_native_name_key UNIQUE (native_name);


ALTER TABLE ONLY public.enterprise_ai_native_provider_credential
    ADD CONSTRAINT enterprise_ai_native_provider_credential_origin_command_id_key UNIQUE (origin_command_id);


ALTER TABLE ONLY public.enterprise_ai_native_provider_credential
    ADD CONSTRAINT enterprise_ai_native_provider_credential_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_provider_credential
    ADD CONSTRAINT enterprise_ai_native_provider_credential_send_claim_key UNIQUE (send_claim);


ALTER TABLE ONLY public.enterprise_ai_native_provider_credential
    ADD CONSTRAINT enterprise_ai_native_provider_provider_id_credential_versio_key UNIQUE (provider_id, credential_version);


ALTER TABLE ONLY public.enterprise_ai_native_request_hold
    ADD CONSTRAINT enterprise_ai_native_request__binding_id_logical_request_id_key UNIQUE (binding_id, logical_request_id);


ALTER TABLE ONLY public.enterprise_ai_native_request_hold_event
    ADD CONSTRAINT enterprise_ai_native_request_hold_event_pkey PRIMARY KEY (hold_id, version);


ALTER TABLE ONLY public.enterprise_ai_native_request_hold
    ADD CONSTRAINT enterprise_ai_native_request_hold_nonce_key UNIQUE (nonce);


ALTER TABLE ONLY public.enterprise_ai_native_request_hold
    ADD CONSTRAINT enterprise_ai_native_request_hold_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_native_subject
    ADD CONSTRAINT enterprise_ai_native_subject_budget_id_key UNIQUE (budget_id);


ALTER TABLE ONLY public.enterprise_ai_native_subject
    ADD CONSTRAINT enterprise_ai_native_subject_instance_id_subject_type_subje_key UNIQUE (instance_id, subject_type, subject_id);


ALTER TABLE ONLY public.enterprise_ai_native_subject
    ADD CONSTRAINT enterprise_ai_native_subject_native_id_key UNIQUE (native_id);


ALTER TABLE ONLY public.enterprise_ai_native_subject
    ADD CONSTRAINT enterprise_ai_native_subject_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_native_subject
    ADD CONSTRAINT enterprise_ai_native_subject_team_id_key UNIQUE (team_id);


ALTER TABLE ONLY public.enterprise_ai_native_turn_activation
    ADD CONSTRAINT enterprise_ai_native_turn_activati_preparation_operation_id_key UNIQUE (preparation_operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_turn_activation
    ADD CONSTRAINT enterprise_ai_native_turn_activation_hold_id_key UNIQUE (hold_id);


ALTER TABLE ONLY public.enterprise_ai_native_turn_activation
    ADD CONSTRAINT enterprise_ai_native_turn_activation_pkey PRIMARY KEY (task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_native_write
    ADD CONSTRAINT enterprise_ai_native_write_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_native_write
    ADD CONSTRAINT enterprise_ai_native_write_subject_ref_action_key UNIQUE (subject_ref, action);


ALTER TABLE ONLY public.enterprise_ai_operation_authorization
    ADD CONSTRAINT enterprise_ai_operation_autho_operation_id_operation_versio_key UNIQUE (operation_id, operation_version);


ALTER TABLE ONLY public.enterprise_ai_operation_authorization
    ADD CONSTRAINT enterprise_ai_operation_authorization_command_id_key UNIQUE (command_id);


ALTER TABLE ONLY public.enterprise_ai_operation_authorization
    ADD CONSTRAINT enterprise_ai_operation_authorization_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_operation
    ADD CONSTRAINT enterprise_ai_operation_origin_command_id_key UNIQUE (origin_command_id);


ALTER TABLE ONLY public.enterprise_ai_operation
    ADD CONSTRAINT enterprise_ai_operation_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_origin_session
    ADD CONSTRAINT enterprise_ai_origin_session_pkey PRIMARY KEY (ref);


ALTER TABLE ONLY public.enterprise_ai_origin_session
    ADD CONSTRAINT enterprise_ai_origin_session_token_fingerprint_key UNIQUE (token_fingerprint);


ALTER TABLE ONLY public.enterprise_ai_price_revision
    ADD CONSTRAINT enterprise_ai_price_revision_id_key UNIQUE (id);


ALTER TABLE ONLY public.enterprise_ai_price_revision
    ADD CONSTRAINT enterprise_ai_price_revision_model_id_model_revision_revisi_key UNIQUE (model_id, model_revision, revision);


ALTER TABLE ONLY public.enterprise_ai_price_revision
    ADD CONSTRAINT enterprise_ai_price_revision_pkey PRIMARY KEY (model_id, revision);


ALTER TABLE ONLY public.enterprise_ai_price_source
    ADD CONSTRAINT enterprise_ai_price_source_model_id_id_key UNIQUE (model_id, id);


ALTER TABLE ONLY public.enterprise_ai_price_source
    ADD CONSTRAINT enterprise_ai_price_source_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_price_source_ref
    ADD CONSTRAINT enterprise_ai_price_source_re_model_id_price_revision_ordin_key UNIQUE (model_id, price_revision, ordinal);


ALTER TABLE ONLY public.enterprise_ai_price_source_ref
    ADD CONSTRAINT enterprise_ai_price_source_ref_pkey PRIMARY KEY (model_id, price_revision, source_id);


ALTER TABLE ONLY public.enterprise_ai_provider_config_revision
    ADD CONSTRAINT enterprise_ai_provider_config_revision_pkey PRIMARY KEY (provider_id, revision);


ALTER TABLE ONLY public.enterprise_ai_provider
    ADD CONSTRAINT enterprise_ai_provider_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_session_revocation
    ADD CONSTRAINT enterprise_ai_session_revocation_pkey PRIMARY KEY (token_fingerprint);


ALTER TABLE ONLY public.enterprise_ai_task_create_challenge
    ADD CONSTRAINT enterprise_ai_task_create_challenge_operation_id_key UNIQUE (operation_id);


ALTER TABLE ONLY public.enterprise_ai_task_create_challenge
    ADD CONSTRAINT enterprise_ai_task_create_challenge_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_task_create_challenge
    ADD CONSTRAINT enterprise_ai_task_create_challenge_task_id_key UNIQUE (task_id);


ALTER TABLE ONLY public.enterprise_ai_task_create_receipt
    ADD CONSTRAINT enterprise_ai_task_create_receipt_pkey PRIMARY KEY (operation_id);


ALTER TABLE ONLY public.enterprise_ai_task_create_receipt
    ADD CONSTRAINT enterprise_ai_task_create_receipt_task_id_key UNIQUE (task_id);


ALTER TABLE ONLY public.enterprise_ai_task_execution_limit
    ADD CONSTRAINT enterprise_ai_task_execution_limit_pkey PRIMARY KEY (task_id);


ALTER TABLE ONLY public.enterprise_ai_task_execution_pointer
    ADD CONSTRAINT enterprise_ai_task_execution_pointer_pkey PRIMARY KEY (task_id);


ALTER TABLE ONLY public.enterprise_ai_task_generation_clock
    ADD CONSTRAINT enterprise_ai_task_generation_clock_pkey PRIMARY KEY (task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_task
    ADD CONSTRAINT enterprise_ai_task_id_subject_type_subject_id_key UNIQUE (id, subject_type, subject_id);


ALTER TABLE ONLY public.enterprise_ai_task
    ADD CONSTRAINT enterprise_ai_task_pkey PRIMARY KEY (id);


ALTER TABLE ONLY public.enterprise_ai_task_thread
    ADD CONSTRAINT enterprise_ai_task_thread_pkey PRIMARY KEY (instance_id, native_thread_id);


ALTER TABLE ONLY public.enterprise_ai_task_thread
    ADD CONSTRAINT enterprise_ai_task_thread_task_id_native_thread_id_key UNIQUE (task_id, native_thread_id);


CREATE UNIQUE INDEX enterprise_ai_budget_one_active ON public.enterprise_ai_operation USING btree (target_type, target_id) WHERE (((kind)::text = 'BUDGET_ADJUST'::text) AND ((state)::text = ANY ((ARRAY['ACCEPTED'::character varying, 'RUNNING'::character varying, 'UNKNOWN'::character varying, 'RECOVERY_REQUIRED'::character varying])::text[])));


CREATE INDEX enterprise_ai_control_pending ON public.enterprise_ai_control_outbox USING btree (state, created_at, id);


CREATE INDEX enterprise_ai_credential_challenge_pending ON public.enterprise_ai_credential_challenge USING btree (session_ref, expires_at) WHERE (consumed_at IS NULL);


CREATE UNIQUE INDEX enterprise_ai_credential_one_action ON public.enterprise_ai_credential_control_receipt USING btree (preparation_operation_id, action) WHERE ((state)::text = 'ACCEPTED'::text);


CREATE INDEX enterprise_ai_desktop_session_actor ON public.enterprise_ai_desktop_session USING btree (actor_id, auth_version);


CREATE INDEX enterprise_ai_execution_challenge_pending ON public.enterprise_ai_execution_challenge USING btree (session_ref, expires_at) WHERE (consumed_at IS NULL);


CREATE UNIQUE INDEX enterprise_ai_generation_active ON public.enterprise_ai_generation USING btree (task_id) WHERE ((state)::text = ANY ((ARRAY['PREPARED'::character varying, 'READY'::character varying, 'RUNNING'::character varying, 'STOPPING'::character varying])::text[]));


CREATE INDEX enterprise_ai_generation_challenge_pending ON public.enterprise_ai_generation_challenge USING btree (session_ref, expires_at) WHERE (consumed_at IS NULL);


CREATE UNIQUE INDEX enterprise_ai_generation_closure_accepted ON public.enterprise_ai_generation_closure_receipt USING btree (task_id, generation) WHERE ((state)::text = 'ACCEPTED'::text);


CREATE INDEX enterprise_ai_generation_closure_pending ON public.enterprise_ai_generation_closure_challenge USING btree (session_ref, expires_at) WHERE (consumed_at IS NULL);


CREATE UNIQUE INDEX enterprise_ai_generation_distinct_native_turn ON public.enterprise_ai_generation USING btree (task_id, thread_id, native_turn_id) WHERE (native_turn_id IS NOT NULL);


CREATE INDEX enterprise_ai_generation_lifecycle_pending ON public.enterprise_ai_generation_lifecycle_challenge USING btree (session_ref, expires_at) WHERE (consumed_at IS NULL);


CREATE INDEX enterprise_ai_generation_lifecycle_scope ON public.enterprise_ai_generation_lifecycle_challenge USING btree (task_id, generation);


CREATE INDEX enterprise_ai_generation_resource_mapping ON public.enterprise_ai_generation USING btree (model_id, model_revision) WHERE ((state)::text <> 'CLOSED'::text);


CREATE INDEX enterprise_ai_grant_model ON public.enterprise_ai_model_grant_item USING btree (model_id, subject_type, subject_id);


CREATE INDEX enterprise_ai_model_name ON public.enterprise_ai_model USING btree (display_name, id);


CREATE INDEX enterprise_ai_native_fleet_current ON public.enterprise_ai_native_fleet_observation USING btree (manifest_sha256, trust_sha256, collector_id, finished_at DESC);


CREATE INDEX enterprise_ai_native_host_pid_map_current ON public.enterprise_ai_native_host_pid_map USING btree (manifest_sha256, trust_sha256, collector_id, host_id, finished_at DESC);


CREATE INDEX enterprise_ai_native_model_check_call_history ON public.enterprise_ai_native_model_check_call_claim USING btree (operation_id, claimed_at, id);


CREATE INDEX enterprise_ai_native_model_check_case_confirmation_operation ON public.enterprise_ai_native_model_check_case_confirmation USING btree (operation_id, confirmed_at, id);


CREATE INDEX enterprise_ai_native_model_check_history ON public.enterprise_ai_native_model_check_intent USING btree (model_id, created_at DESC, check_id);


CREATE INDEX enterprise_ai_native_model_check_key_observed_at ON public.enterprise_ai_native_model_check_key_observation USING btree (operation_id, recorded_at, id);


CREATE INDEX enterprise_ai_native_model_check_request_hold_operation ON public.enterprise_ai_native_model_check_request_hold USING btree (operation_id, observed_at, id);


CREATE INDEX enterprise_ai_native_model_cost_sample_price ON public.enterprise_ai_native_model_cost_sample USING btree (model_id, model_revision, price_revision, recorded_at DESC, id);


CREATE INDEX enterprise_ai_native_model_credential_provider ON public.enterprise_ai_native_model_credential USING btree (provider_id, credential_version);


CREATE INDEX enterprise_ai_native_model_delete_observed_at ON public.enterprise_ai_native_model_delete_observation USING btree (operation_id, price_revision, recorded_at, id);


CREATE UNIQUE INDEX enterprise_ai_native_model_one_active_check ON public.enterprise_ai_operation USING btree (target_id) WHERE (((execution_backend)::text = 'LITELLM_DB_API'::text) AND ((kind)::text = 'MODEL_CHECK'::text) AND ((state)::text = ANY ((ARRAY['ACCEPTED'::character varying, 'RUNNING'::character varying, 'UNKNOWN'::character varying, 'RECOVERY_REQUIRED'::character varying])::text[])));


CREATE INDEX enterprise_ai_native_process_census_current ON public.enterprise_ai_native_process_census USING btree (manifest_sha256, trust_sha256, collector_id, host_id, finished_at DESC);


CREATE INDEX enterprise_ai_native_process_quiesce_fact_order ON public.enterprise_ai_native_process_quiesce_fact USING btree (intent_id, recorded_at, id);


CREATE UNIQUE INDEX enterprise_ai_native_process_quiesce_original_ack ON public.enterprise_ai_native_process_quiesce_fact USING btree (intent_id) WHERE ((kind)::text = 'ACK'::text);


CREATE INDEX enterprise_ai_native_request_hold_task ON public.enterprise_ai_native_request_hold USING btree (task_id, generation, state);


CREATE INDEX enterprise_ai_native_retirement_reserved_at ON public.enterprise_ai_native_model_retirement_intent USING btree (created_at, operation_id);


CREATE UNIQUE INDEX enterprise_ai_operation_one_credential_change ON public.enterprise_ai_operation USING btree (target_id) WHERE (((kind)::text = 'CREDENTIAL_REPLACE'::text) AND ((state)::text = ANY ((ARRAY['ACCEPTED'::character varying, 'RUNNING'::character varying, 'UNKNOWN'::character varying, 'RECOVERY_REQUIRED'::character varying])::text[])));


CREATE UNIQUE INDEX enterprise_ai_operation_one_revision_retirement ON public.enterprise_ai_operation USING btree (target_id, desired_revision) WHERE (((kind)::text = 'REVISION_RETIRE'::text) AND ((state)::text = ANY ((ARRAY['ACCEPTED'::character varying, 'RUNNING'::character varying, 'UNKNOWN'::character varying, 'RECOVERY_REQUIRED'::character varying])::text[])));


CREATE INDEX enterprise_ai_operation_state ON public.enterprise_ai_operation USING btree (state, updated_at);


CREATE INDEX enterprise_ai_operation_target ON public.enterprise_ai_operation USING btree (target_type, target_id, created_at DESC, id);


CREATE INDEX enterprise_ai_origin_actor ON public.enterprise_ai_origin_session USING btree (actor_id);


CREATE INDEX enterprise_ai_outbox_pending ON public.enterprise_ai_integration_outbox USING btree (next_attempt_at, created_at) WHERE ((state)::text <> 'DONE'::text);


CREATE INDEX enterprise_ai_preview_actor_target ON public.enterprise_ai_impact_preview USING btree (actor_id, target_id, expires_at);


CREATE INDEX enterprise_ai_provider_name ON public.enterprise_ai_provider USING btree (name, id);


CREATE INDEX enterprise_ai_revision_provider ON public.enterprise_ai_model_revision USING btree (provider_id, model_id);


CREATE INDEX enterprise_ai_task_create_pending ON public.enterprise_ai_task_create_challenge USING btree (session_ref, expires_at) WHERE (consumed_at IS NULL);


ALTER TABLE ONLY public.enterprise_ai_binding_lease
    ADD CONSTRAINT enterprise_ai_binding_lease_binding_id_fkey FOREIGN KEY (binding_id) REFERENCES public.enterprise_ai_binding(id);


ALTER TABLE ONLY public.enterprise_ai_binding_lease_event
    ADD CONSTRAINT enterprise_ai_binding_lease_event_lease_id_fkey FOREIGN KEY (lease_id) REFERENCES public.enterprise_ai_binding_lease(id);


ALTER TABLE ONLY public.enterprise_ai_binding_lease
    ADD CONSTRAINT enterprise_ai_binding_lease_task_id_generation_fkey FOREIGN KEY (task_id, generation) REFERENCES public.enterprise_ai_generation(task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_binding
    ADD CONSTRAINT enterprise_ai_binding_task_id_generation_model_id_model_re_fkey FOREIGN KEY (task_id, generation, model_id, model_revision) REFERENCES public.enterprise_ai_generation(task_id, generation, model_id, model_revision);


ALTER TABLE ONLY public.enterprise_ai_control_state
    ADD CONSTRAINT enterprise_ai_control_state_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES public.enterprise_instance(id);


ALTER TABLE ONLY public.enterprise_ai_credential_challenge
    ADD CONSTRAINT enterprise_ai_credential_challenge_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.sys_user(user_id);


ALTER TABLE ONLY public.enterprise_ai_credential_challenge
    ADD CONSTRAINT enterprise_ai_credential_challenge_execution_instance_id_fkey FOREIGN KEY (execution_instance_id) REFERENCES public.enterprise_ai_execution_instance(id);


ALTER TABLE ONLY public.enterprise_ai_credential_challenge
    ADD CONSTRAINT enterprise_ai_credential_challenge_session_ref_fkey FOREIGN KEY (session_ref) REFERENCES public.enterprise_ai_desktop_session(ref);


ALTER TABLE ONLY public.enterprise_ai_credential_challenge
    ADD CONSTRAINT enterprise_ai_credential_challenge_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_desktop_task_owner(task_id);


ALTER TABLE ONLY public.enterprise_ai_credential_cleanup_challenge
    ADD CONSTRAINT enterprise_ai_credential_cleanup_cha_execution_instance_id_fkey FOREIGN KEY (execution_instance_id) REFERENCES public.enterprise_ai_execution_instance(id);


ALTER TABLE ONLY public.enterprise_ai_credential_cleanup_challenge
    ADD CONSTRAINT enterprise_ai_credential_cleanup_challenge_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.sys_user(user_id);


ALTER TABLE ONLY public.enterprise_ai_credential_cleanup_challenge
    ADD CONSTRAINT enterprise_ai_credential_cleanup_challenge_session_ref_fkey FOREIGN KEY (session_ref) REFERENCES public.enterprise_ai_desktop_session(ref);


ALTER TABLE ONLY public.enterprise_ai_credential_cleanup_challenge
    ADD CONSTRAINT enterprise_ai_credential_cleanup_challenge_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_desktop_task_owner(task_id);


ALTER TABLE ONLY public.enterprise_ai_credential_cleanup_receipt
    ADD CONSTRAINT enterprise_ai_credential_cleanup_receipt_credential_id_fkey FOREIGN KEY (credential_id) REFERENCES public.enterprise_ai_native_credential(id);


ALTER TABLE ONLY public.enterprise_ai_credential_cleanup_receipt
    ADD CONSTRAINT enterprise_ai_credential_cleanup_receipt_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_credential_cleanup_challenge(operation_id);


ALTER TABLE ONLY public.enterprise_ai_credential_cleanup_receipt
    ADD CONSTRAINT enterprise_ai_credential_cleanup_receipt_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_desktop_task_owner(task_id);


ALTER TABLE ONLY public.enterprise_ai_credential_control_receipt
    ADD CONSTRAINT enterprise_ai_credential_control__preparation_operation_id_fkey FOREIGN KEY (preparation_operation_id) REFERENCES public.enterprise_ai_generation_preparation(operation_id);


ALTER TABLE ONLY public.enterprise_ai_credential_control_receipt
    ADD CONSTRAINT enterprise_ai_credential_control_receipt_credential_id_fkey FOREIGN KEY (credential_id) REFERENCES public.enterprise_ai_native_credential(id);


ALTER TABLE ONLY public.enterprise_ai_credential_control_receipt
    ADD CONSTRAINT enterprise_ai_credential_control_receipt_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_credential_challenge(operation_id);


ALTER TABLE ONLY public.enterprise_ai_credential_control_receipt
    ADD CONSTRAINT enterprise_ai_credential_control_receipt_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_desktop_task_owner(task_id);


ALTER TABLE ONLY public.enterprise_ai_desktop_identity
    ADD CONSTRAINT enterprise_ai_desktop_identity_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES public.enterprise_instance(id);


ALTER TABLE ONLY public.enterprise_ai_desktop_session
    ADD CONSTRAINT enterprise_ai_desktop_session_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.sys_user(user_id);


ALTER TABLE ONLY public.enterprise_ai_desktop_session
    ADD CONSTRAINT enterprise_ai_desktop_session_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES public.enterprise_ai_desktop_identity(instance_id);


ALTER TABLE ONLY public.enterprise_ai_desktop_task_owner
    ADD CONSTRAINT enterprise_ai_desktop_task_owner_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.sys_user(user_id);


ALTER TABLE ONLY public.enterprise_ai_desktop_task_owner
    ADD CONSTRAINT enterprise_ai_desktop_task_owner_created_instance_id_fkey FOREIGN KEY (created_instance_id) REFERENCES public.enterprise_ai_execution_instance(id);


ALTER TABLE ONLY public.enterprise_ai_desktop_task_owner
    ADD CONSTRAINT enterprise_ai_desktop_task_owner_created_session_ref_fkey FOREIGN KEY (created_session_ref) REFERENCES public.enterprise_ai_desktop_session(ref);


ALTER TABLE ONLY public.enterprise_ai_desktop_task_owner
    ADD CONSTRAINT enterprise_ai_desktop_task_owner_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_task_create_challenge(operation_id);


ALTER TABLE ONLY public.enterprise_ai_desktop_task_owner
    ADD CONSTRAINT enterprise_ai_desktop_task_owner_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_task(id);


ALTER TABLE ONLY public.enterprise_ai_execution_challenge
    ADD CONSTRAINT enterprise_ai_execution_challenge_session_ref_fkey FOREIGN KEY (session_ref) REFERENCES public.enterprise_ai_desktop_session(ref);


ALTER TABLE ONLY public.enterprise_ai_execution_instance
    ADD CONSTRAINT enterprise_ai_execution_instance_challenge_id_fkey FOREIGN KEY (challenge_id) REFERENCES public.enterprise_ai_execution_challenge(id);


ALTER TABLE ONLY public.enterprise_ai_execution_instance
    ADD CONSTRAINT enterprise_ai_execution_instance_id_fkey FOREIGN KEY (id) REFERENCES public.enterprise_ai_execution_challenge(execution_instance_id);


ALTER TABLE ONLY public.enterprise_ai_execution_instance
    ADD CONSTRAINT enterprise_ai_execution_instance_session_ref_fkey FOREIGN KEY (session_ref) REFERENCES public.enterprise_ai_desktop_session(ref);


ALTER TABLE ONLY public.enterprise_ai_gateway_service_event
    ADD CONSTRAINT enterprise_ai_gateway_service_event_identity_id_fkey FOREIGN KEY (identity_id) REFERENCES public.enterprise_ai_gateway_service_identity(id);


ALTER TABLE ONLY public.enterprise_ai_generation_challenge
    ADD CONSTRAINT enterprise_ai_generation_challeng_task_id_native_thread_id_fkey FOREIGN KEY (task_id, native_thread_id) REFERENCES public.enterprise_ai_task_thread(task_id, native_thread_id);


ALTER TABLE ONLY public.enterprise_ai_generation_challenge
    ADD CONSTRAINT enterprise_ai_generation_challenge_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.sys_user(user_id);


ALTER TABLE ONLY public.enterprise_ai_generation_challenge
    ADD CONSTRAINT enterprise_ai_generation_challenge_execution_instance_id_fkey FOREIGN KEY (execution_instance_id) REFERENCES public.enterprise_ai_execution_instance(id);


ALTER TABLE ONLY public.enterprise_ai_generation_challenge
    ADD CONSTRAINT enterprise_ai_generation_challenge_session_ref_fkey FOREIGN KEY (session_ref) REFERENCES public.enterprise_ai_desktop_session(ref);


ALTER TABLE ONLY public.enterprise_ai_generation_challenge
    ADD CONSTRAINT enterprise_ai_generation_challenge_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_desktop_task_owner(task_id);


ALTER TABLE ONLY public.enterprise_ai_generation_closure_challenge
    ADD CONSTRAINT enterprise_ai_generation_closure_cha_execution_instance_id_fkey FOREIGN KEY (execution_instance_id) REFERENCES public.enterprise_ai_execution_instance(id);


ALTER TABLE ONLY public.enterprise_ai_generation_closure_challenge
    ADD CONSTRAINT enterprise_ai_generation_closure_challenge_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.sys_user(user_id);


ALTER TABLE ONLY public.enterprise_ai_generation_closure_challenge
    ADD CONSTRAINT enterprise_ai_generation_closure_challenge_session_ref_fkey FOREIGN KEY (session_ref) REFERENCES public.enterprise_ai_desktop_session(ref);


ALTER TABLE ONLY public.enterprise_ai_generation_closure_challenge
    ADD CONSTRAINT enterprise_ai_generation_closure_challenge_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_desktop_task_owner(task_id);


ALTER TABLE ONLY public.enterprise_ai_generation_closure_receipt
    ADD CONSTRAINT enterprise_ai_generation_closure_receipt_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_generation_closure_challenge(operation_id);


ALTER TABLE ONLY public.enterprise_ai_generation_control_receipt
    ADD CONSTRAINT enterprise_ai_generation_control_receipt_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_generation_challenge(operation_id);


ALTER TABLE ONLY public.enterprise_ai_generation_control_receipt
    ADD CONSTRAINT enterprise_ai_generation_control_receipt_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_desktop_task_owner(task_id);


ALTER TABLE ONLY public.enterprise_ai_generation_lifecycle_challenge
    ADD CONSTRAINT enterprise_ai_generation_lifecycle_c_execution_instance_id_fkey FOREIGN KEY (execution_instance_id) REFERENCES public.enterprise_ai_execution_instance(id);


ALTER TABLE ONLY public.enterprise_ai_generation_lifecycle_challenge
    ADD CONSTRAINT enterprise_ai_generation_lifecycle_challenge_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.sys_user(user_id);


ALTER TABLE ONLY public.enterprise_ai_generation_lifecycle_challenge
    ADD CONSTRAINT enterprise_ai_generation_lifecycle_challenge_session_ref_fkey FOREIGN KEY (session_ref) REFERENCES public.enterprise_ai_desktop_session(ref);


ALTER TABLE ONLY public.enterprise_ai_generation_lifecycle_challenge
    ADD CONSTRAINT enterprise_ai_generation_lifecycle_challenge_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_desktop_task_owner(task_id);


ALTER TABLE ONLY public.enterprise_ai_generation_lifecycle_receipt
    ADD CONSTRAINT enterprise_ai_generation_lifecycle_receipt_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_generation_lifecycle_challenge(operation_id);


ALTER TABLE ONLY public.enterprise_ai_generation
    ADD CONSTRAINT enterprise_ai_generation_model_id_model_revision_fkey FOREIGN KEY (model_id, model_revision) REFERENCES public.enterprise_ai_model_revision(model_id, revision);


ALTER TABLE ONLY public.enterprise_ai_generation_preparation
    ADD CONSTRAINT enterprise_ai_generation_prep_credential_id_delivery_id_ru_fkey FOREIGN KEY (credential_id, delivery_id, runtime_session_ref, runtime_execution_instance_id) REFERENCES public.enterprise_ai_native_credential(id, delivery_id, session_ref, execution_instance_id) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_generation_preparation
    ADD CONSTRAINT enterprise_ai_generation_prep_lease_id_binding_id_task_id__fkey FOREIGN KEY (lease_id, binding_id, task_id, generation) REFERENCES public.enterprise_ai_binding_lease(id, binding_id, task_id, generation) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_generation_preparation
    ADD CONSTRAINT enterprise_ai_generation_prep_predecessor_closure_operatio_fkey FOREIGN KEY (predecessor_closure_operation_id) REFERENCES public.enterprise_ai_generation_closure_receipt(operation_id);


ALTER TABLE ONLY public.enterprise_ai_generation_preparation
    ADD CONSTRAINT enterprise_ai_generation_preparation_binding_id_fkey FOREIGN KEY (binding_id) REFERENCES public.enterprise_ai_binding(id);


ALTER TABLE ONLY public.enterprise_ai_generation_preparation
    ADD CONSTRAINT enterprise_ai_generation_preparation_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_generation_challenge(operation_id);


ALTER TABLE ONLY public.enterprise_ai_generation_preparation
    ADD CONSTRAINT enterprise_ai_generation_preparation_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_desktop_task_owner(task_id);


ALTER TABLE ONLY public.enterprise_ai_generation_preparation
    ADD CONSTRAINT enterprise_ai_generation_preparation_task_id_generation_fkey FOREIGN KEY (task_id, generation) REFERENCES public.enterprise_ai_generation(task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_generation
    ADD CONSTRAINT enterprise_ai_generation_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_task(id);


ALTER TABLE ONLY public.enterprise_ai_goal_turn_activation
    ADD CONSTRAINT enterprise_ai_goal_turn_activation_hold_id_fkey FOREIGN KEY (hold_id) REFERENCES public.enterprise_ai_native_request_hold(id);


ALTER TABLE ONLY public.enterprise_ai_goal_turn_activation
    ADD CONSTRAINT enterprise_ai_goal_turn_activation_task_id_generation_fkey FOREIGN KEY (task_id, generation) REFERENCES public.enterprise_ai_native_turn_activation(task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_impact_item
    ADD CONSTRAINT enterprise_ai_impact_item_preview_id_fkey FOREIGN KEY (preview_id) REFERENCES public.enterprise_ai_impact_preview(id);


ALTER TABLE ONLY public.enterprise_ai_integration_outbox
    ADD CONSTRAINT enterprise_ai_integration_outbox_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_operation(id);


ALTER TABLE ONLY public.enterprise_ai_model_default
    ADD CONSTRAINT enterprise_ai_model_default_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES public.enterprise_instance(id);


ALTER TABLE ONLY public.enterprise_ai_model_default
    ADD CONSTRAINT enterprise_ai_model_default_model_id_fkey FOREIGN KEY (model_id) REFERENCES public.enterprise_ai_model(id);


ALTER TABLE ONLY public.enterprise_ai_model_grant_item
    ADD CONSTRAINT enterprise_ai_model_grant_item_model_id_fkey FOREIGN KEY (model_id) REFERENCES public.enterprise_ai_model(id);


ALTER TABLE ONLY public.enterprise_ai_model_grant_item
    ADD CONSTRAINT enterprise_ai_model_grant_item_subject_type_subject_id_fkey FOREIGN KEY (subject_type, subject_id) REFERENCES public.enterprise_ai_model_grant(subject_type, subject_id);


ALTER TABLE ONLY public.enterprise_ai_model_revision
    ADD CONSTRAINT enterprise_ai_model_revision_model_id_fkey FOREIGN KEY (model_id) REFERENCES public.enterprise_ai_model(id);


ALTER TABLE ONLY public.enterprise_ai_model_revision
    ADD CONSTRAINT enterprise_ai_model_revision_provider_id_provider_config_v_fkey FOREIGN KEY (provider_id, provider_config_version) REFERENCES public.enterprise_ai_provider_config_revision(provider_id, revision);


ALTER TABLE ONLY public.enterprise_ai_native_authentication_failure
    ADD CONSTRAINT enterprise_ai_native_authentication_fai_task_id_generation_fkey FOREIGN KEY (task_id, generation) REFERENCES public.enterprise_ai_generation(task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_native_authentication_failure
    ADD CONSTRAINT enterprise_ai_native_authentication_failure_gateway_id_fkey FOREIGN KEY (gateway_id) REFERENCES public.enterprise_ai_gateway_service_identity(gateway_id);


ALTER TABLE ONLY public.enterprise_ai_native_authentication_failure
    ADD CONSTRAINT enterprise_ai_native_authentication_failure_hold_id_fkey FOREIGN KEY (hold_id) REFERENCES public.enterprise_ai_native_request_hold(id);


ALTER TABLE ONLY public.enterprise_ai_native_authentication_failure
    ADD CONSTRAINT enterprise_ai_native_authentication_failure_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.enterprise_ai_gateway_service_identity(id);


ALTER TABLE ONLY public.enterprise_ai_native_budget_control
    ADD CONSTRAINT enterprise_ai_native_budget_control_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_operation(id);


ALTER TABLE ONLY public.enterprise_ai_native_budget_control
    ADD CONSTRAINT enterprise_ai_native_budget_control_subject_ref_fkey FOREIGN KEY (subject_ref) REFERENCES public.enterprise_ai_native_subject(id);


ALTER TABLE ONLY public.enterprise_ai_native_budget_intent
    ADD CONSTRAINT enterprise_ai_native_budget_intent_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_operation(id);


ALTER TABLE ONLY public.enterprise_ai_native_budget_intent
    ADD CONSTRAINT enterprise_ai_native_budget_intent_origin_command_id_fkey FOREIGN KEY (origin_command_id) REFERENCES public.enterprise_command(command_id) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_native_budget_intent
    ADD CONSTRAINT enterprise_ai_native_budget_intent_preview_id_fkey FOREIGN KEY (preview_id) REFERENCES public.enterprise_ai_impact_preview(id);


ALTER TABLE ONLY public.enterprise_ai_native_budget_intent
    ADD CONSTRAINT enterprise_ai_native_budget_intent_sender_command_id_fkey FOREIGN KEY (sender_command_id) REFERENCES public.enterprise_command(command_id) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_native_budget_intent
    ADD CONSTRAINT enterprise_ai_native_budget_intent_sender_event_id_fkey FOREIGN KEY (sender_event_id) REFERENCES public.enterprise_ai_integration_outbox(id);


ALTER TABLE ONLY public.enterprise_ai_native_budget_intent
    ADD CONSTRAINT enterprise_ai_native_budget_intent_sender_session_ref_fkey FOREIGN KEY (sender_session_ref) REFERENCES public.enterprise_ai_origin_session(ref);


ALTER TABLE ONLY public.enterprise_ai_native_budget_intent
    ADD CONSTRAINT enterprise_ai_native_budget_intent_subject_ref_fkey FOREIGN KEY (subject_ref) REFERENCES public.enterprise_ai_native_subject(id);


ALTER TABLE ONLY public.enterprise_ai_native_credential
    ADD CONSTRAINT enterprise_ai_native_credenti_lease_id_binding_id_task_id__fkey FOREIGN KEY (lease_id, binding_id, task_id, generation) REFERENCES public.enterprise_ai_binding_lease(id, binding_id, task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_native_credential
    ADD CONSTRAINT enterprise_ai_native_credenti_native_model_id_native_model_fkey FOREIGN KEY (native_model_id, native_model_revision, native_price_revision) REFERENCES public.enterprise_ai_native_model_revision(model_id, model_revision, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_credential_reference_fence
    ADD CONSTRAINT enterprise_ai_native_credenti_provider_id_credential_versi_fkey FOREIGN KEY (provider_id, credential_version, operation_id) REFERENCES public.enterprise_ai_native_provider_credential(provider_id, credential_version, operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_credential_authentication_failure
    ADD CONSTRAINT enterprise_ai_native_credential_authent_task_id_generation_fkey FOREIGN KEY (task_id, generation) REFERENCES public.enterprise_ai_generation(task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_native_credential_authentication_failure
    ADD CONSTRAINT enterprise_ai_native_credential_authenticati_credential_id_fkey FOREIGN KEY (credential_id) REFERENCES public.enterprise_ai_native_credential(id);


ALTER TABLE ONLY public.enterprise_ai_native_credential_authentication_failure
    ADD CONSTRAINT enterprise_ai_native_credential_authentication__gateway_id_fkey FOREIGN KEY (gateway_id) REFERENCES public.enterprise_ai_gateway_service_identity(gateway_id);


ALTER TABLE ONLY public.enterprise_ai_native_credential_authentication_failure
    ADD CONSTRAINT enterprise_ai_native_credential_authentication__service_id_fkey FOREIGN KEY (service_id) REFERENCES public.enterprise_ai_gateway_service_identity(id);


ALTER TABLE ONLY public.enterprise_ai_native_credential_event
    ADD CONSTRAINT enterprise_ai_native_credential_event_credential_id_fkey FOREIGN KEY (credential_id) REFERENCES public.enterprise_ai_native_credential(id);


ALTER TABLE ONLY public.enterprise_ai_native_credential_gateway
    ADD CONSTRAINT enterprise_ai_native_credential_gateway_credential_id_fkey FOREIGN KEY (credential_id) REFERENCES public.enterprise_ai_native_credential(id);


ALTER TABLE ONLY public.enterprise_ai_native_credential_gateway
    ADD CONSTRAINT enterprise_ai_native_credential_gateway_gateway_id_fkey FOREIGN KEY (gateway_id) REFERENCES public.enterprise_ai_gateway_service_identity(gateway_id);


ALTER TABLE ONLY public.enterprise_ai_native_credential_gateway
    ADD CONSTRAINT enterprise_ai_native_credential_gateway_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.enterprise_ai_gateway_service_identity(id);


ALTER TABLE ONLY public.enterprise_ai_native_credential
    ADD CONSTRAINT enterprise_ai_native_credential_native_user_id_fkey FOREIGN KEY (native_user_id) REFERENCES public.sys_user(user_id);


ALTER TABLE ONLY public.enterprise_ai_native_delivery
    ADD CONSTRAINT enterprise_ai_native_delivery_credential_id_id_session_ref_fkey FOREIGN KEY (credential_id, id, session_ref, execution_instance_id) REFERENCES public.enterprise_ai_native_credential(id, delivery_id, session_ref, execution_instance_id);


ALTER TABLE ONLY public.enterprise_ai_native_delivery_event
    ADD CONSTRAINT enterprise_ai_native_delivery_event_delivery_id_fkey FOREIGN KEY (delivery_id) REFERENCES public.enterprise_ai_native_delivery(id);


ALTER TABLE ONLY public.enterprise_ai_native_host_pid_map
    ADD CONSTRAINT enterprise_ai_native_host_pid_map_source_census_id_fkey FOREIGN KEY (source_census_id) REFERENCES public.enterprise_ai_native_process_census(capture_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_intent
    ADD CONSTRAINT enterprise_ai_native_model_ch_model_id_model_revision_pric_fkey FOREIGN KEY (model_id, model_revision, price_revision) REFERENCES public.enterprise_ai_native_model_revision(model_id, model_revision, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_call_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_call_claim_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_native_model_check_intent(operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_case_confirmation
    ADD CONSTRAINT enterprise_ai_native_model_check_cas_execution_instance_id_fkey FOREIGN KEY (execution_instance_id) REFERENCES public.enterprise_ai_execution_instance(id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_case_confirmation
    ADD CONSTRAINT enterprise_ai_native_model_check_case_confirm_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_native_model_check_intent(operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_case_confirmation
    ADD CONSTRAINT enterprise_ai_native_model_check_case_confirma_session_ref_fkey FOREIGN KEY (session_ref) REFERENCES public.enterprise_ai_desktop_session(ref);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_case_confirmation
    ADD CONSTRAINT enterprise_ai_native_model_check_case_confirmation_hold_id_fkey FOREIGN KEY (hold_id) REFERENCES public.enterprise_ai_native_model_check_request_hold(id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_intent
    ADD CONSTRAINT enterprise_ai_native_model_check_intent_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_operation(id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_intent
    ADD CONSTRAINT enterprise_ai_native_model_check_intent_origin_command_id_fkey FOREIGN KEY (origin_command_id) REFERENCES public.enterprise_command(command_id) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_ack
    ADD CONSTRAINT enterprise_ai_native_model_check_k_operation_id_send_claim_fkey FOREIGN KEY (operation_id, send_claim) REFERENCES public.enterprise_ai_native_model_check_key_claim(operation_id, send_claim);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_key_cl_sender_session_ref_fkey FOREIGN KEY (sender_session_ref) REFERENCES public.enterprise_ai_origin_session(ref);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_key_cla_sender_command_id_fkey FOREIGN KEY (sender_command_id) REFERENCES public.enterprise_command(command_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_key_claim_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_native_model_check_intent(operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_key_claim_sender_event_id_fkey FOREIGN KEY (sender_event_id) REFERENCES public.enterprise_ai_integration_outbox(id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_cleanup_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_key_cle_actor_session_ref_fkey FOREIGN KEY (actor_session_ref) REFERENCES public.enterprise_ai_origin_session(ref);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_cleanup_claim
    ADD CONSTRAINT enterprise_ai_native_model_check_key_cleanup__operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_native_model_check_key_ack(operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_delivery
    ADD CONSTRAINT enterprise_ai_native_model_check_key_delivery_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_native_model_check_key_ack(operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_delivery
    ADD CONSTRAINT enterprise_ai_native_model_check_key_delivery_session_ref_fkey FOREIGN KEY (session_ref) REFERENCES public.enterprise_ai_desktop_session(ref);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_delivery
    ADD CONSTRAINT enterprise_ai_native_model_check_key_execution_instance_id_fkey FOREIGN KEY (execution_instance_id) REFERENCES public.enterprise_ai_execution_instance(id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_key_observation
    ADD CONSTRAINT enterprise_ai_native_model_check_key_observat_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_native_model_check_key_claim(operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_request_hold
    ADD CONSTRAINT enterprise_ai_native_model_check_request_hold_gateway_id_fkey FOREIGN KEY (gateway_id) REFERENCES public.enterprise_ai_gateway_service_identity(gateway_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_request_hold
    ADD CONSTRAINT enterprise_ai_native_model_check_request_hold_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_native_model_check_intent(operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_check_request_hold
    ADD CONSTRAINT enterprise_ai_native_model_check_request_hold_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.enterprise_ai_gateway_service_identity(id);


ALTER TABLE ONLY public.enterprise_ai_native_model_cost_sample
    ADD CONSTRAINT enterprise_ai_native_model_co_model_id_model_revision_pric_fkey FOREIGN KEY (model_id, model_revision, price_revision) REFERENCES public.enterprise_ai_native_model_revision(model_id, model_revision, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_cost_sample
    ADD CONSTRAINT enterprise_ai_native_model_cost_sample_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_native_model_intent(operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_credential
    ADD CONSTRAINT enterprise_ai_native_model_cr_model_id_model_revision_pric_fkey FOREIGN KEY (model_id, model_revision, price_revision) REFERENCES public.enterprise_ai_native_model_revision(model_id, model_revision, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_credential
    ADD CONSTRAINT enterprise_ai_native_model_cr_provider_id_credential_versi_fkey FOREIGN KEY (provider_id, credential_version, credential_operation_id) REFERENCES public.enterprise_ai_native_provider_credential(provider_id, credential_version, operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_delete_ack
    ADD CONSTRAINT enterprise_ai_native_model_de_operation_id_price_revision__fkey FOREIGN KEY (operation_id, price_revision, send_claim) REFERENCES public.enterprise_ai_native_model_delete_claim(operation_id, price_revision, send_claim);


ALTER TABLE ONLY public.enterprise_ai_native_model_delete_observation
    ADD CONSTRAINT enterprise_ai_native_model_de_operation_id_price_revision_fkey1 FOREIGN KEY (operation_id, price_revision) REFERENCES public.enterprise_ai_native_model_delete_claim(operation_id, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_delete_claim
    ADD CONSTRAINT enterprise_ai_native_model_del_operation_id_price_revision_fkey FOREIGN KEY (operation_id, price_revision) REFERENCES public.enterprise_ai_native_model_retirement_target(operation_id, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_delete_claim
    ADD CONSTRAINT enterprise_ai_native_model_delete_claim_sender_command_id_fkey FOREIGN KEY (sender_command_id) REFERENCES public.enterprise_command(command_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_delete_claim
    ADD CONSTRAINT enterprise_ai_native_model_delete_claim_sender_event_id_fkey FOREIGN KEY (sender_event_id) REFERENCES public.enterprise_ai_integration_outbox(id);


ALTER TABLE ONLY public.enterprise_ai_native_model_delete_claim
    ADD CONSTRAINT enterprise_ai_native_model_delete_claim_sender_session_ref_fkey FOREIGN KEY (sender_session_ref) REFERENCES public.enterprise_ai_origin_session(ref);


ALTER TABLE ONLY public.enterprise_ai_native_model_intent
    ADD CONSTRAINT enterprise_ai_native_model_in_model_id_model_revision_pric_fkey FOREIGN KEY (model_id, model_revision, price_revision) REFERENCES public.enterprise_ai_native_model_revision(model_id, model_revision, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_intent
    ADD CONSTRAINT enterprise_ai_native_model_intent_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_operation(id);


ALTER TABLE ONLY public.enterprise_ai_native_model_intent
    ADD CONSTRAINT enterprise_ai_native_model_intent_origin_command_id_fkey FOREIGN KEY (origin_command_id) REFERENCES public.enterprise_command(command_id) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_native_model_intent
    ADD CONSTRAINT enterprise_ai_native_model_intent_sender_command_id_fkey FOREIGN KEY (sender_command_id) REFERENCES public.enterprise_command(command_id) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_native_model_intent
    ADD CONSTRAINT enterprise_ai_native_model_intent_sender_event_id_fkey FOREIGN KEY (sender_event_id) REFERENCES public.enterprise_ai_integration_outbox(id);


ALTER TABLE ONLY public.enterprise_ai_native_model_intent
    ADD CONSTRAINT enterprise_ai_native_model_intent_sender_session_ref_fkey FOREIGN KEY (sender_session_ref) REFERENCES public.enterprise_ai_origin_session(ref);


ALTER TABLE ONLY public.enterprise_ai_native_model_mapping
    ADD CONSTRAINT enterprise_ai_native_model_ma_provider_id_credential_versi_fkey FOREIGN KEY (provider_id, credential_version, credential_operation_id) REFERENCES public.enterprise_ai_native_provider_credential(provider_id, credential_version, operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_mapping
    ADD CONSTRAINT enterprise_ai_native_model_mapping_model_id_model_revision_fkey FOREIGN KEY (model_id, model_revision) REFERENCES public.enterprise_ai_model_revision(model_id, revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_mapping
    ADD CONSTRAINT enterprise_ai_native_model_mapping_origin_command_id_fkey FOREIGN KEY (origin_command_id) REFERENCES public.enterprise_command(command_id) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_native_model_retirement_target
    ADD CONSTRAINT enterprise_ai_native_model_r_model_id_model_revision_pric_fkey1 FOREIGN KEY (model_id, model_revision, price_revision) REFERENCES public.enterprise_ai_native_model_revision(model_id, model_revision, price_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_revision
    ADD CONSTRAINT enterprise_ai_native_model_re_model_id_model_revision_pric_fkey FOREIGN KEY (model_id, model_revision, price_revision) REFERENCES public.enterprise_ai_price_revision(model_id, model_revision, revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_retirement_target
    ADD CONSTRAINT enterprise_ai_native_model_re_operation_id_model_id_model__fkey FOREIGN KEY (operation_id, model_id, model_revision) REFERENCES public.enterprise_ai_native_model_retirement_intent(operation_id, model_id, model_revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_retirement_intent
    ADD CONSTRAINT enterprise_ai_native_model_retirem_model_id_model_revision_fkey FOREIGN KEY (model_id, model_revision) REFERENCES public.enterprise_ai_model_revision(model_id, revision);


ALTER TABLE ONLY public.enterprise_ai_native_model_retirement_target
    ADD CONSTRAINT enterprise_ai_native_model_retirement__create_operation_id_fkey FOREIGN KEY (create_operation_id) REFERENCES public.enterprise_ai_native_model_intent(operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_model_retirement_intent
    ADD CONSTRAINT enterprise_ai_native_model_retirement_in_origin_command_id_fkey FOREIGN KEY (origin_command_id) REFERENCES public.enterprise_command(command_id) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_native_model_retirement_intent
    ADD CONSTRAINT enterprise_ai_native_model_retirement_intent_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_operation(id);


ALTER TABLE ONLY public.enterprise_ai_native_model_retirement_target
    ADD CONSTRAINT enterprise_ai_native_model_retirement_ta_create_command_id_fkey FOREIGN KEY (create_command_id) REFERENCES public.enterprise_command(command_id);


ALTER TABLE ONLY public.enterprise_ai_native_process_quiesce_fact
    ADD CONSTRAINT enterprise_ai_native_process__intent_id_observed_process_i_fkey FOREIGN KEY (intent_id, observed_process_id) REFERENCES public.enterprise_ai_native_process_quiesce(id, process_id);


ALTER TABLE ONLY public.enterprise_ai_native_process_census
    ADD CONSTRAINT enterprise_ai_native_process_census_source_capture_id_fkey FOREIGN KEY (source_capture_id) REFERENCES public.enterprise_ai_native_fleet_observation(capture_id);


ALTER TABLE ONLY public.enterprise_ai_native_process_quiesce_fact
    ADD CONSTRAINT enterprise_ai_native_process_quiesce_fact_intent_id_fkey FOREIGN KEY (intent_id) REFERENCES public.enterprise_ai_native_process_quiesce(id);


ALTER TABLE ONLY public.enterprise_ai_native_provider_credential
    ADD CONSTRAINT enterprise_ai_native_provider_credentia_sender_session_ref_fkey FOREIGN KEY (sender_session_ref) REFERENCES public.enterprise_ai_origin_session(ref);


ALTER TABLE ONLY public.enterprise_ai_native_provider_credential
    ADD CONSTRAINT enterprise_ai_native_provider_credential_enterprise_id_fkey FOREIGN KEY (enterprise_id) REFERENCES public.enterprise_instance(id);


ALTER TABLE ONLY public.enterprise_ai_native_provider_credential
    ADD CONSTRAINT enterprise_ai_native_provider_credential_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_operation(id);


ALTER TABLE ONLY public.enterprise_ai_native_provider_credential
    ADD CONSTRAINT enterprise_ai_native_provider_credential_origin_command_id_fkey FOREIGN KEY (origin_command_id) REFERENCES public.enterprise_command(command_id) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_native_provider_credential
    ADD CONSTRAINT enterprise_ai_native_provider_credential_preview_id_fkey FOREIGN KEY (preview_id) REFERENCES public.enterprise_ai_impact_preview(id);


ALTER TABLE ONLY public.enterprise_ai_native_provider_credential
    ADD CONSTRAINT enterprise_ai_native_provider_credential_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.enterprise_ai_provider(id);


ALTER TABLE ONLY public.enterprise_ai_native_provider_credential
    ADD CONSTRAINT enterprise_ai_native_provider_credential_sender_command_id_fkey FOREIGN KEY (sender_command_id) REFERENCES public.enterprise_command(command_id) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_native_provider_credential
    ADD CONSTRAINT enterprise_ai_native_provider_provider_id_provider_config__fkey FOREIGN KEY (provider_id, provider_config_version) REFERENCES public.enterprise_ai_provider_config_revision(provider_id, revision);


ALTER TABLE ONLY public.enterprise_ai_native_request_hold
    ADD CONSTRAINT enterprise_ai_native_request__lease_id_binding_id_task_id__fkey FOREIGN KEY (lease_id, binding_id, task_id, generation) REFERENCES public.enterprise_ai_binding_lease(id, binding_id, task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_native_request_hold
    ADD CONSTRAINT enterprise_ai_native_request_hold_credential_id_fkey FOREIGN KEY (credential_id) REFERENCES public.enterprise_ai_native_credential(id);


ALTER TABLE ONLY public.enterprise_ai_native_request_hold_event
    ADD CONSTRAINT enterprise_ai_native_request_hold_event_hold_id_fkey FOREIGN KEY (hold_id) REFERENCES public.enterprise_ai_native_request_hold(id);


ALTER TABLE ONLY public.enterprise_ai_native_request_hold
    ADD CONSTRAINT enterprise_ai_native_request_hold_gateway_id_fkey FOREIGN KEY (gateway_id) REFERENCES public.enterprise_ai_gateway_service_identity(gateway_id);


ALTER TABLE ONLY public.enterprise_ai_native_request_hold
    ADD CONSTRAINT enterprise_ai_native_request_hold_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.enterprise_ai_gateway_service_identity(id);


ALTER TABLE ONLY public.enterprise_ai_native_subject
    ADD CONSTRAINT enterprise_ai_native_subject_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES public.enterprise_instance(id);


ALTER TABLE ONLY public.enterprise_ai_native_subject
    ADD CONSTRAINT enterprise_ai_native_subject_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.enterprise_ai_native_subject(native_id) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_native_turn_activation
    ADD CONSTRAINT enterprise_ai_native_turn_activat_preparation_operation_id_fkey FOREIGN KEY (preparation_operation_id) REFERENCES public.enterprise_ai_generation_preparation(operation_id);


ALTER TABLE ONLY public.enterprise_ai_native_turn_activation
    ADD CONSTRAINT enterprise_ai_native_turn_activation_hold_id_fkey FOREIGN KEY (hold_id) REFERENCES public.enterprise_ai_native_request_hold(id);


ALTER TABLE ONLY public.enterprise_ai_native_turn_activation
    ADD CONSTRAINT enterprise_ai_native_turn_activation_task_id_generation_fkey FOREIGN KEY (task_id, generation) REFERENCES public.enterprise_ai_generation(task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_native_write
    ADD CONSTRAINT enterprise_ai_native_write_subject_ref_fkey FOREIGN KEY (subject_ref) REFERENCES public.enterprise_ai_native_subject(id);


ALTER TABLE ONLY public.enterprise_ai_operation_authorization
    ADD CONSTRAINT enterprise_ai_operation_authorization_command_id_fkey FOREIGN KEY (command_id) REFERENCES public.enterprise_command(command_id) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_operation_authorization
    ADD CONSTRAINT enterprise_ai_operation_authorization_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_operation(id);


ALTER TABLE ONLY public.enterprise_ai_operation_authorization
    ADD CONSTRAINT enterprise_ai_operation_authorization_origin_session_ref_fkey FOREIGN KEY (origin_session_ref) REFERENCES public.enterprise_ai_origin_session(ref);


ALTER TABLE ONLY public.enterprise_ai_operation
    ADD CONSTRAINT enterprise_ai_operation_command FOREIGN KEY (origin_command_id) REFERENCES public.enterprise_command(command_id) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_operation
    ADD CONSTRAINT enterprise_ai_operation_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES public.enterprise_instance(id);


ALTER TABLE ONLY public.enterprise_ai_operation
    ADD CONSTRAINT enterprise_ai_operation_origin_session_ref_fkey FOREIGN KEY (origin_session_ref) REFERENCES public.enterprise_ai_origin_session(ref);


ALTER TABLE ONLY public.enterprise_ai_price_revision
    ADD CONSTRAINT enterprise_ai_price_revision_model_id_model_revision_fkey FOREIGN KEY (model_id, model_revision) REFERENCES public.enterprise_ai_model_revision(model_id, revision);


ALTER TABLE ONLY public.enterprise_ai_price_source
    ADD CONSTRAINT enterprise_ai_price_source_model_id_fkey FOREIGN KEY (model_id) REFERENCES public.enterprise_ai_model(id);


ALTER TABLE ONLY public.enterprise_ai_price_source_ref
    ADD CONSTRAINT enterprise_ai_price_source_ref_model_id_price_revision_fkey FOREIGN KEY (model_id, price_revision) REFERENCES public.enterprise_ai_price_revision(model_id, revision);


ALTER TABLE ONLY public.enterprise_ai_price_source_ref
    ADD CONSTRAINT enterprise_ai_price_source_ref_model_id_source_id_fkey FOREIGN KEY (model_id, source_id) REFERENCES public.enterprise_ai_price_source(model_id, id);


ALTER TABLE ONLY public.enterprise_ai_provider
    ADD CONSTRAINT enterprise_ai_provider_config_pointer FOREIGN KEY (id, current_config_version) REFERENCES public.enterprise_ai_provider_config_revision(provider_id, revision) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_provider_config_revision
    ADD CONSTRAINT enterprise_ai_provider_config_revision_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.enterprise_ai_provider(id);


ALTER TABLE ONLY public.enterprise_ai_task_create_challenge
    ADD CONSTRAINT enterprise_ai_task_create_challenge_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.sys_user(user_id);


ALTER TABLE ONLY public.enterprise_ai_task_create_challenge
    ADD CONSTRAINT enterprise_ai_task_create_challenge_execution_instance_id_fkey FOREIGN KEY (execution_instance_id) REFERENCES public.enterprise_ai_execution_instance(id);


ALTER TABLE ONLY public.enterprise_ai_task_create_challenge
    ADD CONSTRAINT enterprise_ai_task_create_challenge_session_ref_fkey FOREIGN KEY (session_ref) REFERENCES public.enterprise_ai_desktop_session(ref);


ALTER TABLE ONLY public.enterprise_ai_task_create_receipt
    ADD CONSTRAINT enterprise_ai_task_create_receipt_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.enterprise_ai_task_create_challenge(operation_id);


ALTER TABLE ONLY public.enterprise_ai_task_create_receipt
    ADD CONSTRAINT enterprise_ai_task_create_receipt_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_desktop_task_owner(task_id);


ALTER TABLE ONLY public.enterprise_ai_task_execution_limit
    ADD CONSTRAINT enterprise_ai_task_execution_limit_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_task(id);


ALTER TABLE ONLY public.enterprise_ai_task_execution_pointer
    ADD CONSTRAINT enterprise_ai_task_execution_pointer_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_task_execution_limit(task_id);


ALTER TABLE ONLY public.enterprise_ai_task_execution_pointer
    ADD CONSTRAINT enterprise_ai_task_execution_pointer_task_id_generation_fkey FOREIGN KEY (task_id, generation) REFERENCES public.enterprise_ai_generation(task_id, generation) DEFERRABLE INITIALLY DEFERRED;


ALTER TABLE ONLY public.enterprise_ai_task_generation_clock
    ADD CONSTRAINT enterprise_ai_task_generation_clock_closure_operation_id_fkey FOREIGN KEY (closure_operation_id) REFERENCES public.enterprise_ai_generation_closure_receipt(operation_id);


ALTER TABLE ONLY public.enterprise_ai_task_generation_clock
    ADD CONSTRAINT enterprise_ai_task_generation_clock_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_task_execution_limit(task_id);


ALTER TABLE ONLY public.enterprise_ai_task_generation_clock
    ADD CONSTRAINT enterprise_ai_task_generation_clock_task_id_generation_fkey FOREIGN KEY (task_id, generation) REFERENCES public.enterprise_ai_generation(task_id, generation);


ALTER TABLE ONLY public.enterprise_ai_task
    ADD CONSTRAINT enterprise_ai_task_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES public.enterprise_instance(id);


ALTER TABLE ONLY public.enterprise_ai_task_thread
    ADD CONSTRAINT enterprise_ai_task_thread_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES public.enterprise_instance(id);


ALTER TABLE ONLY public.enterprise_ai_task_thread
    ADD CONSTRAINT enterprise_ai_task_thread_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.enterprise_ai_desktop_task_owner(task_id);


ALTER TABLE ONLY public.enterprise_ai_task_thread
    ADD CONSTRAINT enterprise_ai_task_thread_task_id_subject_type_subject_id_fkey FOREIGN KEY (task_id, subject_type, subject_id) REFERENCES public.enterprise_ai_task(id, subject_type, subject_id);


ALTER TABLE ONLY public.enterprise_ai_model ADD CONSTRAINT enterprise_ai_model_active_native_mapping
    FOREIGN KEY (id,active_revision,active_price_revision) REFERENCES public.enterprise_ai_native_model_revision(model_id,model_revision,price_revision)
    DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE ONLY public.enterprise_ai_provider ADD CONSTRAINT enterprise_ai_provider_credential_pointer
    FOREIGN KEY (id,current_credential_version) REFERENCES public.enterprise_ai_native_provider_credential(provider_id,credential_version)
    DEFERRABLE INITIALLY DEFERRED;

CREATE TRIGGER a_enterprise_ai_native_model_check_key_source_guard BEFORE INSERT ON public.enterprise_ai_native_model_check_key_claim FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_key_source_guard();


CREATE TRIGGER a_enterprise_ai_native_model_check_responses_call_claim_guard BEFORE INSERT ON public.enterprise_ai_native_model_check_call_claim FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_responses_claim_guard();


CREATE TRIGGER a_enterprise_ai_native_model_check_responses_key_claim_guard BEFORE INSERT ON public.enterprise_ai_native_model_check_key_claim FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_responses_claim_guard();


CREATE TRIGGER b_enterprise_ai_native_model_check_suite_call_claim_guard BEFORE INSERT ON public.enterprise_ai_native_model_check_call_claim FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_suite_send_guard();


CREATE TRIGGER b_enterprise_ai_native_model_check_suite_intent_guard BEFORE INSERT ON public.enterprise_ai_native_model_check_intent FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_suite_intent_guard();


CREATE TRIGGER b_enterprise_ai_native_model_check_suite_key_claim_guard BEFORE INSERT ON public.enterprise_ai_native_model_check_key_claim FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_suite_send_guard();


CREATE TRIGGER c_enterprise_ai_native_model_check_budget_path_key_guard BEFORE INSERT ON public.enterprise_ai_native_model_check_key_claim FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_budget_path_key_guard();


CREATE TRIGGER c_enterprise_ai_native_model_check_call_hold_guard BEFORE INSERT ON public.enterprise_ai_native_model_check_call_claim FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_call_hold_guard();


CREATE TRIGGER d_enterprise_ai_native_model_check_call_confirmation_guard BEFORE INSERT ON public.enterprise_ai_native_model_check_call_claim FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_call_confirmation_guard();


CREATE TRIGGER enterprise_ai_00_native_retirement_lock BEFORE INSERT OR UPDATE ON public.enterprise_ai_operation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_retirement_operation_lock();


CREATE TRIGGER enterprise_ai_00_native_revision_admission BEFORE INSERT ON public.enterprise_ai_generation_preparation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_revision_admission_guard();


CREATE TRIGGER enterprise_ai_00_native_revision_admission BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_credential FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_revision_admission_guard();


CREATE TRIGGER enterprise_ai_00_native_revision_admission BEFORE UPDATE ON public.enterprise_ai_native_delivery FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_revision_admission_guard();


CREATE TRIGGER enterprise_ai_00_native_revision_admission BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_request_hold FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_revision_admission_guard();


CREATE TRIGGER enterprise_ai_00_native_revision_admission BEFORE INSERT ON public.enterprise_ai_native_turn_activation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_revision_admission_guard();


CREATE TRIGGER enterprise_ai_00_revision_admission BEFORE INSERT OR UPDATE ON public.enterprise_ai_binding FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_revision_admission_guard();


CREATE TRIGGER enterprise_ai_00_revision_admission BEFORE INSERT OR UPDATE ON public.enterprise_ai_generation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_revision_admission_guard();


CREATE TRIGGER enterprise_ai_00_revision_admission BEFORE INSERT OR UPDATE ON public.enterprise_ai_model FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_revision_admission_guard();


CREATE TRIGGER enterprise_ai_00_revision_admission BEFORE INSERT OR UPDATE ON public.enterprise_ai_operation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_revision_admission_guard();


CREATE TRIGGER enterprise_ai_00_revision_retirement BEFORE UPDATE ON public.enterprise_ai_model_revision FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_revision_retirement_guard();


CREATE TRIGGER enterprise_ai_alias_immutable BEFORE UPDATE ON public.enterprise_ai_model FOR EACH ROW WHEN (((old.alias)::text <> (new.alias)::text)) EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE TRIGGER enterprise_ai_authorization_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_operation_authorization FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_authorization_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_authorization_receipt_guard AFTER INSERT ON public.enterprise_ai_operation_authorization DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_authorization_receipt_guard();


CREATE TRIGGER enterprise_ai_binding_identity BEFORE DELETE OR UPDATE ON public.enterprise_ai_binding FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_execution_identity_guard();


CREATE TRIGGER enterprise_ai_binding_lease_control BEFORE INSERT OR UPDATE ON public.enterprise_ai_binding_lease FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_lock();


CREATE TRIGGER enterprise_ai_binding_lease_event_guard BEFORE INSERT ON public.enterprise_ai_binding_lease_event FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_binding_lease_event_guard();


CREATE TRIGGER enterprise_ai_binding_lease_event_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_binding_lease_event FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE CONSTRAINT TRIGGER enterprise_ai_binding_lease_history AFTER INSERT OR UPDATE ON public.enterprise_ai_binding_lease DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_binding_lease_totals_guard();


CREATE TRIGGER enterprise_ai_binding_lease_identity BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_binding_lease FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_binding_lease_guard();


CREATE TRIGGER enterprise_ai_config_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_provider_config_revision FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE TRIGGER enterprise_ai_credential_challenge_immutable BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_credential_challenge FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_credential_challenge_guard();


CREATE TRIGGER enterprise_ai_credential_cleanup_challenge_immutable BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_credential_cleanup_challenge FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_credential_cleanup_challenge_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_credential_cleanup_consumption_receipt AFTER UPDATE ON public.enterprise_ai_credential_cleanup_challenge DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_credential_cleanup_commit_guard();


CREATE TRIGGER enterprise_ai_credential_cleanup_namespace BEFORE INSERT ON public.enterprise_ai_credential_cleanup_challenge FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_operation_namespace_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_credential_cleanup_receipt_commit AFTER INSERT ON public.enterprise_ai_credential_cleanup_receipt DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_credential_cleanup_commit_guard();


CREATE TRIGGER enterprise_ai_credential_cleanup_receipt_immutable BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_credential_cleanup_receipt FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_credential_cleanup_receipt_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_credential_consumption_receipt AFTER UPDATE ON public.enterprise_ai_credential_challenge DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_credential_consumption_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_credential_control_receipt_commit AFTER INSERT ON public.enterprise_ai_credential_control_receipt DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_credential_receipt_guard();


CREATE TRIGGER enterprise_ai_credential_control_receipt_immutable BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_credential_control_receipt FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_credential_receipt_guard();


CREATE TRIGGER enterprise_ai_credential_namespace BEFORE INSERT ON public.enterprise_ai_credential_challenge FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_operation_namespace_guard();


CREATE TRIGGER enterprise_ai_desktop_identity_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_desktop_identity FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_desktop_identity_guard();


CREATE TRIGGER enterprise_ai_desktop_session_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_desktop_session FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_desktop_session_guard();


CREATE TRIGGER enterprise_ai_desktop_task_owner_execution_lock BEFORE INSERT ON public.enterprise_ai_desktop_task_owner FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_task_execution_lock();


CREATE TRIGGER enterprise_ai_desktop_task_owner_immutable BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_desktop_task_owner FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_desktop_task_owner_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_desktop_task_owner_source AFTER INSERT ON public.enterprise_ai_desktop_task_owner DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_task_execution_source_guard();


CREATE TRIGGER enterprise_ai_execution_challenge_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_execution_challenge FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_execution_challenge_guard();


CREATE TRIGGER enterprise_ai_execution_instance_immutable BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_execution_instance FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_execution_instance_guard();


CREATE TRIGGER enterprise_ai_gateway_service_event_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_gateway_service_event FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE TRIGGER enterprise_ai_gateway_service_identity_guard BEFORE DELETE OR UPDATE ON public.enterprise_ai_gateway_service_identity FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_gateway_service_guard();


CREATE TRIGGER enterprise_ai_generation_challenge_immutable BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_generation_challenge FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_challenge_guard();


CREATE TRIGGER enterprise_ai_generation_closure_challenge_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_generation_closure_challenge FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_closure_challenge_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_generation_closure_complete AFTER INSERT ON public.enterprise_ai_generation_closure_receipt DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_closure_complete();


CREATE CONSTRAINT TRIGGER enterprise_ai_generation_closure_consumption AFTER UPDATE ON public.enterprise_ai_generation_closure_challenge DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_closure_consumption_guard();


CREATE TRIGGER enterprise_ai_generation_closure_namespace BEFORE INSERT ON public.enterprise_ai_generation_closure_challenge FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_operation_namespace_guard();


CREATE TRIGGER enterprise_ai_generation_closure_receipt_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_generation_closure_receipt FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_closure_receipt_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_generation_consumption_receipt AFTER UPDATE ON public.enterprise_ai_generation_challenge DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_consumption_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_generation_continuation_complete AFTER INSERT ON public.enterprise_ai_generation_preparation DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_continuation_complete();


CREATE TRIGGER enterprise_ai_generation_control_receipt_immutable BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_generation_control_receipt FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_receipt_guard();


CREATE TRIGGER enterprise_ai_generation_execution_mode_origin BEFORE INSERT ON public.enterprise_ai_generation_preparation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_execution_mode_guard();


CREATE TRIGGER enterprise_ai_generation_identity BEFORE DELETE OR UPDATE ON public.enterprise_ai_generation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_execution_identity_guard();


CREATE TRIGGER enterprise_ai_generation_lifecycle_challenge_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_generation_lifecycle_challenge FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_lifecycle_challenge_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_generation_lifecycle_consumption AFTER UPDATE ON public.enterprise_ai_generation_lifecycle_challenge DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_lifecycle_consumption_guard();


CREATE TRIGGER enterprise_ai_generation_lifecycle_namespace BEFORE INSERT ON public.enterprise_ai_generation_lifecycle_challenge FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_operation_namespace_guard();


CREATE TRIGGER enterprise_ai_generation_lifecycle_receipt_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_generation_lifecycle_receipt FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_lifecycle_receipt_guard();


CREATE TRIGGER enterprise_ai_generation_namespace BEFORE INSERT ON public.enterprise_ai_generation_challenge FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_operation_namespace_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_generation_preparation_complete AFTER INSERT ON public.enterprise_ai_generation_preparation DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_preparation_complete();


CREATE TRIGGER enterprise_ai_generation_preparation_control BEFORE INSERT ON public.enterprise_ai_generation_preparation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_lock();


CREATE TRIGGER enterprise_ai_generation_preparation_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_generation_preparation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE TRIGGER enterprise_ai_generation_preparation_origin BEFORE INSERT ON public.enterprise_ai_generation_preparation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_preparation_guard();


CREATE TRIGGER enterprise_ai_goal_turn_activation_control BEFORE INSERT ON public.enterprise_ai_goal_turn_activation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_lock();


CREATE TRIGGER enterprise_ai_goal_turn_activation_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_goal_turn_activation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE TRIGGER enterprise_ai_goal_turn_activation_origin BEFORE INSERT ON public.enterprise_ai_goal_turn_activation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_goal_turn_activation_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_grant_item_valid AFTER INSERT OR UPDATE ON public.enterprise_ai_model_grant_item DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_validate_grant();


CREATE CONSTRAINT TRIGGER enterprise_ai_grant_valid AFTER INSERT OR UPDATE ON public.enterprise_ai_model_grant DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_validate_grant();


CREATE TRIGGER enterprise_ai_native_authentication_dispatch_guard BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_request_hold FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_authentication_dispatch_guard();


CREATE TRIGGER enterprise_ai_native_authentication_failure_control BEFORE INSERT ON public.enterprise_ai_native_authentication_failure FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_lock();


CREATE TRIGGER enterprise_ai_native_authentication_failure_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_authentication_failure FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_authentication_failure_guard();


CREATE TRIGGER enterprise_ai_native_budget_control_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_budget_control FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_budget_control_guard();


CREATE TRIGGER enterprise_ai_native_budget_intent_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_budget_intent FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_budget_intent_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_budget_receipt_guard AFTER INSERT ON public.enterprise_ai_native_budget_intent DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_budget_receipt_guard();


CREATE TRIGGER enterprise_ai_native_budget_subject_ready AFTER UPDATE OF state ON public.enterprise_ai_native_subject FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_budget_subject_ready();


CREATE TRIGGER enterprise_ai_native_credential_authentication_failure_control BEFORE INSERT ON public.enterprise_ai_native_credential_authentication_failure FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_lock();


CREATE TRIGGER enterprise_ai_native_credential_authentication_failure_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_credential_authentication_failure FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_credential_authentication_failure_guard();


CREATE TRIGGER enterprise_ai_native_credential_cancel_fence AFTER INSERT OR UPDATE OF cancel_requested ON public.enterprise_ai_operation FOR EACH ROW WHEN ((((new.execution_backend)::text = 'LITELLM_DB_API'::text) AND ((new.kind)::text = 'CREDENTIAL_REPLACE'::text) AND new.cancel_requested)) EXECUTE FUNCTION public.enterprise_ai_native_credential_cancel_fence();


CREATE TRIGGER enterprise_ai_native_credential_control BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_credential FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_lock();


CREATE TRIGGER enterprise_ai_native_credential_denial_guard BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_credential FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_authentication_credential_guard();


CREATE TRIGGER enterprise_ai_native_credential_event_guard BEFORE INSERT ON public.enterprise_ai_native_credential_event FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_event_guard();


CREATE TRIGGER enterprise_ai_native_credential_event_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_native_credential_event FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE TRIGGER enterprise_ai_native_credential_fence_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_credential_reference_fence FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_credential_fence_guard();


CREATE TRIGGER enterprise_ai_native_credential_fenced_send_guard BEFORE UPDATE OF send_state ON public.enterprise_ai_native_provider_credential FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_credential_fenced_send_guard();


CREATE TRIGGER enterprise_ai_native_credential_gateway_control BEFORE INSERT ON public.enterprise_ai_native_credential_gateway FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_lock();


CREATE TRIGGER enterprise_ai_native_credential_gateway_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_credential_gateway FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_credential_gateway_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_credential_history AFTER INSERT OR UPDATE ON public.enterprise_ai_native_credential DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_history_guard();


CREATE TRIGGER enterprise_ai_native_credential_identity BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_credential FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_credential_guard();


CREATE TRIGGER enterprise_ai_native_credential_initial_fence AFTER INSERT ON public.enterprise_ai_native_provider_credential FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_credential_initial_fence();


CREATE TRIGGER enterprise_ai_native_credential_lifecycle_guard BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_credential FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_lifecycle_credential_guard();


CREATE TRIGGER enterprise_ai_native_delivery_control BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_delivery FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_lock();


CREATE TRIGGER enterprise_ai_native_delivery_denial_guard BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_delivery FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_authentication_delivery_guard();


CREATE TRIGGER enterprise_ai_native_delivery_event_guard BEFORE INSERT ON public.enterprise_ai_native_delivery_event FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_event_guard();


CREATE TRIGGER enterprise_ai_native_delivery_event_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_native_delivery_event FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_delivery_history AFTER INSERT OR UPDATE ON public.enterprise_ai_native_delivery DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_history_guard();


CREATE TRIGGER enterprise_ai_native_delivery_identity BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_delivery FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_delivery_guard();


CREATE TRIGGER enterprise_ai_native_delivery_lifecycle_guard BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_delivery FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_lifecycle_delivery_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_execution_delivery_commit AFTER INSERT OR UPDATE ON public.enterprise_ai_native_delivery DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_execution_key_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_execution_key_commit AFTER INSERT OR UPDATE ON public.enterprise_ai_native_credential DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_execution_key_guard();


CREATE TRIGGER enterprise_ai_native_fleet_observation_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_fleet_observation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_fleet_observation_guard();


CREATE TRIGGER enterprise_ai_native_gateway_failure_guard BEFORE INSERT ON public.enterprise_ai_native_authentication_failure FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_gateway_failure_guard();


CREATE TRIGGER enterprise_ai_native_gateway_hold_guard BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_request_hold FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_gateway_hold_guard();


CREATE TRIGGER enterprise_ai_native_gateway_issue_guard BEFORE UPDATE ON public.enterprise_ai_native_credential FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_gateway_issue_guard();


CREATE TRIGGER enterprise_ai_native_hold_lifecycle_guard BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_request_hold FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_lifecycle_dispatch_guard();


CREATE TRIGGER enterprise_ai_native_hold_limits BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_request_hold FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_hold_limit_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_hold_limits_commit AFTER INSERT OR UPDATE ON public.enterprise_ai_native_request_hold DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_hold_limit_commit_guard();


CREATE TRIGGER enterprise_ai_native_host_pid_map_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_host_pid_map FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_host_pid_map_guard();


CREATE TRIGGER enterprise_ai_native_model_bound_source_guard BEFORE INSERT ON public.enterprise_ai_native_model_credential FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_bound_source_guard();


CREATE TRIGGER enterprise_ai_native_model_cancellation_guard AFTER UPDATE OF cancel_requested ON public.enterprise_ai_operation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_cancellation_guard();


CREATE TRIGGER enterprise_ai_native_model_check_call_claim_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_check_call_claim FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_call_claim_guard();


CREATE TRIGGER enterprise_ai_native_model_check_case_confirmation_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_check_case_confirmation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_case_confirmation_guard();


CREATE TRIGGER enterprise_ai_native_model_check_intent_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_check_intent FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_intent_guard();


CREATE TRIGGER enterprise_ai_native_model_check_key_ack_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_check_key_ack FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_key_fact_guard();


CREATE TRIGGER enterprise_ai_native_model_check_key_claim_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_check_key_claim FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_key_claim_guard();


CREATE TRIGGER enterprise_ai_native_model_check_key_cleanup_claim_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_check_key_cleanup_claim FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_key_cleanup_claim_guard();


CREATE TRIGGER enterprise_ai_native_model_check_key_delivery_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_check_key_delivery FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_key_delivery_guard();


CREATE TRIGGER enterprise_ai_native_model_check_key_observation_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_check_key_observation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_key_fact_guard();


CREATE TRIGGER enterprise_ai_native_model_check_operation_identity_guard BEFORE UPDATE ON public.enterprise_ai_operation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_operation_identity_guard();


CREATE TRIGGER enterprise_ai_native_model_check_protocol_insert_guard BEFORE INSERT ON public.enterprise_ai_native_model_check_intent FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_protocol_insert_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_model_check_receipt_guard AFTER INSERT ON public.enterprise_ai_native_model_check_intent DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_receipt_guard();


CREATE TRIGGER enterprise_ai_native_model_check_request_hold_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_check_request_hold FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_request_hold_guard();


CREATE TRIGGER enterprise_ai_native_model_check_subject_source_guard BEFORE INSERT ON public.enterprise_ai_native_model_check_intent FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_subject_source_guard();


CREATE TRIGGER enterprise_ai_native_model_cost_sample_guard BEFORE INSERT ON public.enterprise_ai_native_model_cost_sample FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_cost_sample_guard();


CREATE TRIGGER enterprise_ai_native_model_cost_sample_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_native_model_cost_sample FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE TRIGGER enterprise_ai_native_model_credential_guard BEFORE INSERT ON public.enterprise_ai_native_model_credential FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_credential_guard();


CREATE TRIGGER enterprise_ai_native_model_credential_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_native_model_credential FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE TRIGGER enterprise_ai_native_model_delete_ack_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_delete_ack FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_delete_fact_guard();


CREATE TRIGGER enterprise_ai_native_model_delete_claim_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_delete_claim FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_delete_claim_guard();


CREATE TRIGGER enterprise_ai_native_model_delete_observation_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_delete_observation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_delete_fact_guard();


CREATE TRIGGER enterprise_ai_native_model_intent_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_intent FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_intent_guard();


CREATE TRIGGER enterprise_ai_native_model_mapping_guard BEFORE INSERT ON public.enterprise_ai_native_model_mapping FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_mapping_guard();


CREATE TRIGGER enterprise_ai_native_model_mapping_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_native_model_mapping FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_model_mapping_receipt_guard AFTER INSERT ON public.enterprise_ai_native_model_mapping DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_mapping_receipt_guard();


CREATE TRIGGER enterprise_ai_native_model_operation_identity_guard BEFORE UPDATE ON public.enterprise_ai_operation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_operation_identity_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_model_receipt_guard AFTER INSERT ON public.enterprise_ai_native_model_intent DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_receipt_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_model_requires_credential AFTER INSERT ON public.enterprise_ai_native_model_revision DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_requires_credential();


CREATE TRIGGER enterprise_ai_native_model_revision_guard BEFORE INSERT ON public.enterprise_ai_native_model_revision FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_revision_guard();


CREATE TRIGGER enterprise_ai_native_model_revision_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_native_model_revision FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_operation_intent_guard AFTER INSERT ON public.enterprise_ai_operation DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_operation_intent_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_price_operation_guard AFTER INSERT ON public.enterprise_ai_price_revision DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_price_operation_guard();


CREATE TRIGGER enterprise_ai_native_process_census_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_process_census FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_process_census_guard();


CREATE TRIGGER enterprise_ai_native_process_quiesce_fact_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_process_quiesce_fact FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_process_quiesce_fact_guard();


CREATE TRIGGER enterprise_ai_native_process_quiesce_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_process_quiesce FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_process_quiesce_guard();


CREATE TRIGGER enterprise_ai_native_provider_credential_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_provider_credential FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_provider_credential_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_provider_credential_receipt_guard AFTER INSERT ON public.enterprise_ai_native_provider_credential DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_provider_credential_receipt_guard();


CREATE TRIGGER enterprise_ai_native_request_hold_control BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_request_hold FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_lock();


CREATE TRIGGER enterprise_ai_native_request_hold_event_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_native_request_hold_event FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE TRIGGER enterprise_ai_native_request_hold_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_request_hold FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_request_hold_guard();


CREATE TRIGGER enterprise_ai_native_request_hold_history AFTER INSERT OR UPDATE ON public.enterprise_ai_native_request_hold FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_request_hold_history();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_retirement_complete_guard AFTER INSERT ON public.enterprise_ai_native_model_retirement_intent DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_retirement_complete_guard();


CREATE TRIGGER enterprise_ai_native_retirement_intent_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_retirement_intent FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_retirement_intent_guard();


CREATE TRIGGER enterprise_ai_native_retirement_operation_identity_guard BEFORE UPDATE ON public.enterprise_ai_operation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_retirement_operation_identity_guard();


CREATE TRIGGER enterprise_ai_native_retirement_target_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_model_retirement_target FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_retirement_target_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_revision_admission_commit AFTER INSERT ON public.enterprise_ai_generation_preparation DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_revision_admission_commit_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_revision_admission_commit AFTER INSERT OR UPDATE ON public.enterprise_ai_native_credential DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_revision_admission_commit_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_revision_admission_commit AFTER UPDATE ON public.enterprise_ai_native_delivery DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_revision_admission_commit_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_revision_admission_commit AFTER INSERT OR UPDATE ON public.enterprise_ai_native_request_hold DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_revision_admission_commit_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_revision_admission_commit AFTER INSERT ON public.enterprise_ai_native_turn_activation DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_revision_admission_commit_guard();


CREATE TRIGGER enterprise_ai_native_subject_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_subject FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_subject_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_native_turn_activation_complete AFTER INSERT ON public.enterprise_ai_native_turn_activation DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_turn_activation_complete();


CREATE TRIGGER enterprise_ai_native_turn_activation_control BEFORE INSERT ON public.enterprise_ai_native_turn_activation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_lock();


CREATE TRIGGER enterprise_ai_native_turn_activation_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_native_turn_activation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE TRIGGER enterprise_ai_native_turn_activation_origin BEFORE INSERT ON public.enterprise_ai_native_turn_activation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_turn_activation_guard();


CREATE TRIGGER enterprise_ai_native_write_guard BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_native_write FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_write_guard();


CREATE TRIGGER enterprise_ai_operation_backend_guard BEFORE UPDATE ON public.enterprise_ai_operation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_operation_backend_guard();


CREATE TRIGGER enterprise_ai_operation_identity_guard BEFORE UPDATE ON public.enterprise_ai_operation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_operation_identity_guard();


CREATE TRIGGER enterprise_ai_operation_namespace BEFORE INSERT ON public.enterprise_ai_operation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_operation_namespace_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_prepared_binding_commit AFTER INSERT OR UPDATE ON public.enterprise_ai_binding DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_prepared_credential_guard();


CREATE TRIGGER enterprise_ai_prepared_binding_guard BEFORE INSERT OR UPDATE ON public.enterprise_ai_binding FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_prepared_credential_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_prepared_generation_complete AFTER INSERT ON public.enterprise_ai_generation DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_generation_preparation_complete();


CREATE TRIGGER enterprise_ai_prepared_generation_origin BEFORE INSERT OR UPDATE ON public.enterprise_ai_generation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_prepared_generation_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_prepared_native_credential_commit AFTER INSERT OR UPDATE ON public.enterprise_ai_native_credential DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_prepared_credential_guard();


CREATE TRIGGER enterprise_ai_prepared_native_credential_guard BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_credential FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_prepared_credential_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_prepared_native_delivery_commit AFTER INSERT OR UPDATE ON public.enterprise_ai_native_delivery DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_prepared_credential_guard();


CREATE TRIGGER enterprise_ai_prepared_native_delivery_guard BEFORE INSERT OR UPDATE ON public.enterprise_ai_native_delivery FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_prepared_credential_guard();


CREATE TRIGGER enterprise_ai_price_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_price_revision FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE TRIGGER enterprise_ai_price_source_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_price_source FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE TRIGGER enterprise_ai_revision_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_model_revision FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE TRIGGER enterprise_ai_source_ref_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_price_source_ref FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_reject_snapshot_mutation();


CREATE TRIGGER enterprise_ai_task_clock_control_root BEFORE INSERT OR UPDATE ON public.enterprise_ai_task_generation_clock FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_lock();


CREATE TRIGGER enterprise_ai_task_clock_immutable BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_task_generation_clock FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_task_clock_guard();


CREATE TRIGGER enterprise_ai_task_create_challenge_immutable BEFORE DELETE OR UPDATE ON public.enterprise_ai_task_create_challenge FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_task_create_challenge_guard();


CREATE TRIGGER enterprise_ai_task_create_namespace BEFORE INSERT ON public.enterprise_ai_task_create_challenge FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_operation_namespace_guard();


CREATE TRIGGER enterprise_ai_task_create_receipt_immutable BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_task_create_receipt FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_task_create_history_guard();


CREATE TRIGGER enterprise_ai_task_generation_lock BEFORE INSERT OR UPDATE ON public.enterprise_ai_generation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_task_execution_lock();


CREATE CONSTRAINT TRIGGER enterprise_ai_task_generation_source AFTER INSERT OR UPDATE ON public.enterprise_ai_generation DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_task_execution_source_guard();


CREATE TRIGGER enterprise_ai_task_generation_tracked AFTER INSERT OR UPDATE ON public.enterprise_ai_generation FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_task_generation_tracking();


CREATE TRIGGER enterprise_ai_task_identity BEFORE DELETE OR UPDATE ON public.enterprise_ai_task FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_execution_identity_guard();


CREATE TRIGGER enterprise_ai_task_limit_control_root BEFORE INSERT OR UPDATE ON public.enterprise_ai_task_execution_limit FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_lock();


CREATE TRIGGER enterprise_ai_task_limit_immutable BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_task_execution_limit FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_task_limit_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_task_limit_source AFTER INSERT ON public.enterprise_ai_task_execution_limit DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_task_execution_source_guard();


CREATE TRIGGER enterprise_ai_task_pointer_control_root BEFORE INSERT OR UPDATE ON public.enterprise_ai_task_execution_pointer FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_control_lock();


CREATE TRIGGER enterprise_ai_task_pointer_immutable BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_task_execution_pointer FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_task_pointer_guard();


CREATE CONSTRAINT TRIGGER enterprise_ai_task_pointer_source AFTER INSERT OR UPDATE ON public.enterprise_ai_task_execution_pointer DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_task_execution_source_guard();


CREATE TRIGGER enterprise_ai_task_thread_immutable BEFORE INSERT OR DELETE OR UPDATE ON public.enterprise_ai_task_thread FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_task_create_history_guard();


CREATE TRIGGER z_enterprise_ai_native_model_check_budget_path_intent_guard BEFORE INSERT ON public.enterprise_ai_native_model_check_intent FOR EACH ROW EXECUTE FUNCTION public.enterprise_ai_native_model_check_budget_path_intent_guard();


INSERT INTO public.enterprise_ai_control_state(instance_id) VALUES (1);
INSERT INTO public.enterprise_ai_model_default(instance_id) VALUES (1);
INSERT INTO public.enterprise_ai_desktop_identity(instance_id) VALUES (1);
SET check_function_bodies = true;

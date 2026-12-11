CREATE TABLE enterprise_desktop_release (
    version varchar(29) PRIMARY KEY,
    description text NOT NULL,
    source_repository text NOT NULL,
    source_branch text NOT NULL,
    source_sha varchar(40) NOT NULL,
    build_run_id bigint NOT NULL,
    publish_run_id bigint NOT NULL,
    published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    assets jsonb NOT NULL CHECK (jsonb_typeof(assets) = 'array' AND jsonb_array_length(assets) = 6)
);

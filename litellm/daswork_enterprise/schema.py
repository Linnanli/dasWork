from importlib.resources import files
from os import environ
from pathlib import Path
from typing import Final

from psycopg import Connection
from psycopg.sql import SQL

_EXPECTED: Final = """
WITH daily_tables(name, entity_id, extra_columns) AS (VALUES
    ('LiteLLM_DailyUserSpend', 'user_id', ARRAY[]::text[]),
    ('LiteLLM_DailyTeamSpend', 'team_id', ARRAY[]::text[]),
    ('LiteLLM_DailyOrganizationSpend', 'organization_id', ARRAY[]::text[]),
    ('LiteLLM_DailyTagSpend', 'tag', ARRAY['request_id'])
), daily_columns(conflict_columns, counters) AS (VALUES (
    ARRAY['date','api_key','model','custom_llm_provider','mcp_namespaced_tool_name','endpoint'],
    ARRAY['prompt_tokens','completion_tokens','cache_read_input_tokens','cache_creation_input_tokens',
        'api_requests','successful_requests','failed_requests','total_response_time_ms','timed_requests']
)), expected(name, fields) AS (VALUES
    ('LiteLLM_BudgetTable', ARRAY['budget_id','max_budget','budget_reset_at','allowed_models']),
    ('LiteLLM_OrganizationTable', ARRAY['organization_id','budget_id']),
    ('LiteLLM_UserTable', ARRAY['user_id','organization_id','max_budget','rpm_limit','tpm_limit']),
    ('LiteLLM_TeamTable', ARRAY['team_id','organization_id','blocked','models','rpm_limit','tpm_limit','updated_at']),
    ('LiteLLM_TagTable', ARRAY['tag_name','budget_id','daswork_organization_id']),
    ('LiteLLM_TeamMembership', ARRAY['user_id','team_id','budget_id','daswork_allowed_models']),
    ('LiteLLM_VerificationToken',
       ARRAY['token','key_alias','organization_id','metadata','rpm_limit','tpm_limit','max_parallel_requests']),
    ('LiteLLM_ProxyModelTable', ARRAY['model_id','litellm_params','model_info']),
    ('LiteLLM_CredentialsTable', ARRAY['credential_name','credential_values']),
    ('LiteLLM_SpendLogs',
       ARRAY['request_id','litellm_call_id','startTime','endTime','request_tags','organization_id','cache_hit','cache_key']),
    ('LiteLLM_BudgetWindowSpend', ARRAY['entity_type','entity_id','window_duration','window_start','spend'])
), required AS (
    SELECT name, fields FROM expected
    UNION ALL
    SELECT name, ARRAY[entity_id,'id','model_group','spend','updated_at'] || conflict_columns || counters || extra_columns
    FROM daily_tables CROSS JOIN daily_columns
)
SELECT name, field FROM required CROSS JOIN LATERAL unnest(fields) AS field
WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema=current_schema() AND table_name=name AND column_name=field
    AND ((name, field) <> ('LiteLLM_BudgetWindowSpend', 'spend')
         OR (data_type='double precision' AND domain_name IS NULL))
)
UNION ALL
SELECT name, field
FROM daily_tables CROSS JOIN daily_columns
CROSS JOIN LATERAL unnest(counters || ARRAY['spend','date']) AS field
JOIN information_schema.columns ON table_schema=current_schema() AND table_name=name AND column_name=field
WHERE domain_name IS NOT NULL OR data_type <> CASE field
    WHEN 'spend' THEN 'double precision' WHEN 'date' THEN 'text' ELSE 'bigint' END
UNION ALL
SELECT name, 'daily_bucket_unique_index'
FROM daily_tables CROSS JOIN daily_columns
WHERE NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_index AS idx
    JOIN pg_catalog.pg_class AS relation ON relation.oid=idx.indrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid=relation.relnamespace
    WHERE namespace.nspname=current_schema() AND relation.relname=name AND relation.relpersistence='p'
    AND idx.indisunique AND idx.indimmediate AND idx.indisvalid AND idx.indisready AND idx.indislive
    AND idx.indpred IS NULL AND idx.indexprs IS NULL AND idx.indnkeyatts=cardinality(conflict_columns) + 1
    AND ARRAY(
        SELECT column_info.attname::text FROM unnest(idx.indkey) WITH ORDINALITY AS key_columns(attnum, position)
        JOIN pg_catalog.pg_attribute AS column_info ON column_info.attrelid=relation.oid
             AND column_info.attnum=key_columns.attnum
        WHERE key_columns.position <= idx.indnkeyatts
    ) @> (ARRAY[entity_id] || conflict_columns)
)
UNION ALL SELECT 'LiteLLM_VerificationToken','daswork_session_alias'
WHERE NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_index AS idx
    JOIN pg_catalog.pg_class AS index_relation ON index_relation.oid=idx.indexrelid
    JOIN pg_catalog.pg_am AS method ON method.oid=index_relation.relam
    JOIN pg_catalog.pg_class AS token_table ON token_table.oid=idx.indrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid=token_table.relnamespace
    JOIN pg_catalog.pg_attribute AS alias_column
        ON alias_column.attrelid=token_table.oid AND alias_column.attnum=idx.indkey[0]
    WHERE namespace.nspname=current_schema() AND token_table.relname='LiteLLM_VerificationToken'
    AND index_relation.relname='daswork_session_alias' AND method.amname='btree'
    AND idx.indisunique AND idx.indisvalid AND idx.indisready AND idx.indislive
    AND idx.indnatts=1 AND alias_column.attname='key_alias'
    AND pg_catalog.pg_get_expr(idx.indpred, idx.indrelid) = '(key_alias ~~ ''dw-session-%''::text)'
)
UNION ALL SELECT 'Daswork_SettlementReceipt','call_id'
WHERE NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint AS pk
    JOIN pg_catalog.pg_class AS receipt ON receipt.oid=pk.conrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid=receipt.relnamespace
    JOIN pg_catalog.pg_attribute AS id ON id.attrelid=receipt.oid AND pk.conkey=ARRAY[id.attnum]
    WHERE namespace.nspname=current_schema() AND receipt.relname='Daswork_SettlementReceipt' AND receipt.relpersistence='p'
    AND pk.contype='p' AND NOT pk.condeferrable AND id.attname='call_id' AND id.atttypid='text'::regtype
)
"""


def check_schema(connection: Connection[tuple[object, ...]]) -> None:
    missing: Final = connection.execute(_EXPECTED).fetchall()
    if missing:
        fields: Final = ", ".join(f"{table}.{column}" for table, column in missing)
        raise ValueError(f"Daswork schema is incomplete ({fields})")


def run_schema(initialize: bool) -> None:
    with Connection.connect(environ["DATABASE_URL"], connect_timeout=5) as connection:
        if not initialize:
            connection.execute("SET TRANSACTION READ ONLY")
            check_schema(connection)
            return
        connection.execute("SELECT pg_advisory_xact_lock(4187726262002637646)")
        if connection.execute(
            "SELECT 1 FROM information_schema.tables WHERE table_schema=current_schema() LIMIT 1"
        ).fetchone():
            raise ValueError("schema initialization requires an empty database")
        ddl: Final = Path("/app/schema.generated.sql").read_text(encoding="utf-8")
        extension: Final = files("daswork_enterprise").joinpath("schema.sql").read_text(encoding="utf-8")
        connection.execute(SQL(ddl), prepare=False)  # pyright: ignore[reportArgumentType]  # image-owned generated schema
        connection.execute(SQL(extension), prepare=False)  # pyright: ignore[reportArgumentType]  # package-owned static migration
        check_schema(connection)

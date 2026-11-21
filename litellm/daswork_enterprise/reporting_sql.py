from typing import Final, Literal

from litellm.proxy.db.daily_spend_bulk_upsert import DAILY_SPEND_TABLES
from litellm.proxy.route_llm_request import ROUTE_ENDPOINT_MAPPING
from litellm.repositories.daily_activity_sql import SqlQuery, build_aggregated_sql
from litellm.types.repositories.daily_activity import DailyActivityScope, DailyActivityTable

_DISPLAY_METRICS: Final = (
    "spend",
    "prompt_tokens",
    "completion_tokens",
    "cache_read_input_tokens",
    "cache_creation_input_tokens",
    "api_requests",
    "successful_requests",
    "failed_requests",
)
_STORED_METRICS: Final = (*_DISPLAY_METRICS, "total_response_time_ms", "timed_requests")
_RECORD_KEY: Final = "date, api_key, model, custom_llm_provider, mcp_namespaced_tool_name, endpoint"


def _cache_count(explicit: str, *details: str) -> str:
    paths: Final = (
        f"usage -> '{explicit}'",
        *(f"usage #> '{{prompt_tokens_details,{detail}}}'" for detail in details),
    )
    counts: Final = tuple(
        f"CASE WHEN jsonb_typeof({path}) = 'number' THEN NULLIF(({path})::numeric, 0) END" for path in paths
    )
    return f"TRUNC(COALESCE({', '.join(counts)}, 0))::bigint"


_CACHE_READ: Final = _cache_count("cache_read_input_tokens", "cached_tokens")
_CACHE_CREATION: Final = _cache_count("cache_creation_input_tokens", "cache_write_tokens", "cache_creation_tokens")
_RESPONSES_ENDPOINT: Final = ROUTE_ENDPOINT_MAPPING["aresponses"]


def _sum_metrics(columns: tuple[str, ...]) -> str:
    return ",\n".join(
        f"COALESCE(SUM({column}), 0)::{('double precision' if column == 'spend' else 'bigint')} AS {column}"
        for column in columns
    )


def _upsert(entity: Literal["org", "tag", "team", "user"], source: str) -> str:
    table: Final = DAILY_SPEND_TABLES[entity]
    key: Final = f"{table.entity_id_column}, {_RECORD_KEY}"
    metrics: Final = ", ".join(_STORED_METRICS)
    increments: Final = ",\n".join(f"{column} = daily.{column} + EXCLUDED.{column}" for column in _STORED_METRICS)
    request_column: Final = ", request_id" if table.carries_request_id else ""
    request_value: Final = ", MIN(request_id)" if table.carries_request_id else ""
    request_update: Final = ", request_id = COALESCE(EXCLUDED.request_id, daily.request_id)" if request_column else ""
    return f"""
        INSERT INTO "{table.name}" AS daily (
            id, {key}, model_group, {metrics}, updated_at{request_column}
        )
        SELECT gen_random_uuid()::text, {key}, (ARRAY_AGG(model_group ORDER BY request_id))[1],
            {_sum_metrics(_STORED_METRICS)}, NOW() AT TIME ZONE 'UTC'{request_value}
        FROM {source}
        WHERE NULLIF({table.entity_id_column}, '') IS NOT NULL
        GROUP BY {key}
        ORDER BY {key}
        ON CONFLICT ({key}) DO UPDATE SET
            {increments},
            updated_at = EXCLUDED.updated_at{request_update}
    """


# The aggregate dependencies serialize budget, user, team, organization and Tag row locks
# even when a write returns zero rows.
DAILY_REPORT_WRITES: Final = f"""
    , report_usage AS (
        SELECT call_id AS request_id, organization_id, user_id, team_id, tags AS request_tags,
            TO_CHAR(started AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date,
            token AS api_key, COALESCE(logged_model, '') AS model, model AS model_group,
            COALESCE(provider, '') AS custom_llm_provider,
            '' AS mcp_namespaced_tool_name, '{_RESPONSES_ENDPOINT}' AS endpoint,
            amount AS spend, prompt AS prompt_tokens, completion AS completion_tokens, duration_ms AS request_duration_ms,
            usage_details AS usage, status IS NOT DISTINCT FROM 'failure' AS failed,
            billed_retry_attempt IS NOT TRUE AS caller_request
        FROM new_fee
        WHERE count_only IS NOT TRUE
        AND NULLIF(organization_id, '') IS NOT NULL
        AND (SELECT COUNT(*) FROM budget_write) >= 0
    ), report_events AS (
        SELECT report_usage.*, {_CACHE_READ} AS cache_read_input_tokens,
            {_CACHE_CREATION} AS cache_creation_input_tokens,
            caller_request::integer AS api_requests,
            (caller_request AND NOT failed)::integer AS successful_requests,
            (caller_request AND failed)::integer AS failed_requests,
            CASE WHEN caller_request AND NOT failed AND request_duration_ms >= 0 THEN request_duration_ms ELSE 0 END
                AS total_response_time_ms,
            (caller_request AND NOT failed AND COALESCE(request_duration_ms >= 0, FALSE))::integer AS timed_requests
        FROM report_usage
    ), user_daily_write AS (
        {_upsert("user", "report_events")}
        RETURNING 1
    ), team_events AS (
        SELECT * FROM report_events WHERE (SELECT COUNT(*) FROM user_daily_write) >= 0
    ), team_daily_write AS (
        {_upsert("team", "team_events")}
        RETURNING 1
    ), organization_events AS (
        SELECT * FROM report_events WHERE (SELECT COUNT(*) FROM team_daily_write) >= 0
    ), organization_daily_write AS (
        {_upsert("org", "organization_events")}
        RETURNING 1
    ), tag_events AS (
        SELECT report_events.*, scope.tag
        FROM report_events
        CROSS JOIN LATERAL (SELECT DISTINCT jsonb_array_elements_text(request_tags) AS tag) AS scope
        WHERE (SELECT COUNT(*) FROM organization_daily_write) >= 0
    ), tag_daily_write AS (
        {_upsert("tag", "tag_events")}
    )
"""


def organization_activity_query(
    start_date: str, end_date: str, organization_id: str, excluded_id: str | None, api_key_limit: int
) -> SqlQuery:
    scope: Final = DailyActivityScope(
        table=DailyActivityTable.ORGANIZATION,
        entity_id_field="organization_id",
        entity_ids=(organization_id,),
        exclude_entity_ids=(excluded_id,) if excluded_id else (),
        api_keys=None,
        start_date=start_date,
        end_date=end_date,
        model=None,
        timezone_offset_minutes=None,
    )
    rollups: Final = build_aggregated_sql(scope, api_key_limit=api_key_limit)
    sql: Final = f"""
        SELECT activity.*, (
            SELECT jsonb_build_object('organization_alias', organization_alias)
            FROM "LiteLLM_OrganizationTable" WHERE organization_id = ${len(rollups.params) + 1}::text
        ) AS organization_metadata
        FROM ({rollups.sql}) AS activity
    """
    return SqlQuery(sql=sql, params=(*rollups.params, organization_id))


_TAG_TABLE: Final = DAILY_SPEND_TABLES["tag"]
TAG_ACTIVITY: Final = f"""
    WITH matched AS NOT MATERIALIZED (
        SELECT daily.*
        FROM "{_TAG_TABLE.name}" AS daily
        WHERE date BETWEEN $1::text AND $2::text
            AND ($3::text[] IS NULL OR tag = ANY($3::text[]))
            AND ($4::text IS NULL OR model = $4::text
                OR ($4::text = $5::text AND (model IS NULL OR model = '')))
            AND ($6::text IS NULL OR api_key = $6::text)
    ), page AS (
        SELECT *
        FROM matched
        ORDER BY date DESC, id
        LIMIT $7::bigint OFFSET $8::bigint
    )
    SELECT (SELECT COUNT(*) FROM matched) AS row_count,
        COALESCE(jsonb_agg(to_jsonb(page) ORDER BY date DESC, id), '[]'::jsonb) AS records
    FROM page
"""

ORGANIZATION_EXPORT: Final = f"""
    WITH usage_rows AS (
        SELECT date AS day, model, {", ".join(_DISPLAY_METRICS)}
        FROM "{DAILY_SPEND_TABLES["org"].name}"
        WHERE organization_id = $3::text AND organization_id IS DISTINCT FROM $4::text
            AND date BETWEEN TO_CHAR($1::text::date, 'YYYY-MM-DD') AND TO_CHAR($2::text::date, 'YYYY-MM-DD')
    )
    SELECT day AS date, $3::text AS entity_id,
        (SELECT organization_alias FROM "LiteLLM_OrganizationTable" WHERE organization_id = $3::text)
            AS entity_alias,
        NULL::text AS api_key, NULL::text AS key_alias, NULL::text AS user_id, NULL::text AS user_email,
        CASE WHEN $5::boolean THEN NULLIF(model, '') END AS model, 0.0::double precision AS flat_cost,
        {_sum_metrics(_DISPLAY_METRICS)}
    FROM usage_rows
    GROUP BY day, CASE WHEN $5::boolean THEN NULLIF(model, '') END
    ORDER BY day, CASE WHEN $5::boolean THEN NULLIF(model, '') END
"""

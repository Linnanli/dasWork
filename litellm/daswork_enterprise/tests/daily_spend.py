from typing import Final, LiteralString


def daily_tables(storage: LiteralString) -> LiteralString:
    return (
        _daily_table(storage, "LiteLLM_DailyUserSpend", "user_id")
        + _daily_table(storage, "LiteLLM_DailyTeamSpend", "team_id")
        + _daily_table(storage, "LiteLLM_DailyOrganizationSpend", "organization_id")
        + _daily_table(storage, "LiteLLM_DailyTagSpend", "tag", "request_id TEXT,")
    )


def _daily_table(
    storage: LiteralString, table: LiteralString, entity: LiteralString, extra_columns: LiteralString = ""
) -> LiteralString:
    return f"""
        CREATE {storage} TABLE "{table}" (
            id TEXT PRIMARY KEY, {entity} TEXT, date TEXT NOT NULL, api_key TEXT NOT NULL, model TEXT,
            model_group TEXT, custom_llm_provider TEXT, mcp_namespaced_tool_name TEXT, endpoint TEXT,
            spend DOUBLE PRECISION NOT NULL DEFAULT 0, prompt_tokens BIGINT NOT NULL DEFAULT 0,
            completion_tokens BIGINT NOT NULL DEFAULT 0, api_requests BIGINT NOT NULL DEFAULT 0,
            successful_requests BIGINT NOT NULL DEFAULT 0, failed_requests BIGINT NOT NULL DEFAULT 0,
            cache_read_input_tokens BIGINT NOT NULL DEFAULT 0, cache_creation_input_tokens BIGINT NOT NULL DEFAULT 0,
            total_response_time_ms BIGINT NOT NULL DEFAULT 0, timed_requests BIGINT NOT NULL DEFAULT 0,
            compression_saved_tokens BIGINT NOT NULL DEFAULT 0,
            compression_savings_spend DOUBLE PRECISION NOT NULL DEFAULT 0,
            prompt_caching_savings_spend DOUBLE PRECISION NOT NULL DEFAULT 0,
            gateway_injected_caching_savings_spend DOUBLE PRECISION NOT NULL DEFAULT 0,
            autorouter_savings_spend DOUBLE PRECISION NOT NULL DEFAULT 0,
            updated_at TIMESTAMP NOT NULL, {extra_columns}
            CONSTRAINT "{table}_daily_bucket"
                UNIQUE ({entity}, date, api_key, model, custom_llm_provider, mcp_namespaced_tool_name, endpoint)
        );
    """


DAILY_TABLES: Final = daily_tables("TEMP")

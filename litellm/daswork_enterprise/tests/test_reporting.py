import csv
import io
import os
from collections.abc import Callable, Iterator, Mapping, Sequence
from decimal import Decimal
from typing import Annotated, Final, TypeAlias

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient
from pydantic import TypeAdapter

from daswork_enterprise.reporting import ReportingReader, build_reporting_router
from daswork_enterprise.tests.daily_spend import DAILY_TABLES
from litellm.types.repositories.daily_activity import KeyMetadataRow, SpendLogsWindow

_ORG: Final = "/organization/daily/activity/aggregated"
_TAG: Final = "/tag/daily/activity"
_EXPORT: Final = "/organization/daily/activity/export"
_AUTH: Final = {"Authorization": "Bearer synthetic-master"}
_DATES: Final = {"start_date": "2026-11-13", "end_date": "2026-11-14"}

_JsonObject: TypeAlias = Mapping[str, object]
_OBJECT: Final = TypeAdapter(Mapping[str, object])
_OBJECTS: Final = TypeAdapter(tuple[Mapping[str, object], ...])


async def _master_key(authorization: Annotated[str | None, Header()] = None) -> None:
    if authorization is None:
        raise HTTPException(status_code=401)
    if authorization != _AUTH["Authorization"]:
        raise HTTPException(status_code=403)


def _client(get_reader: Callable[[], ReportingReader]) -> TestClient:
    app: Final = FastAPI()
    app.include_router(build_reporting_router(require_master_key=_master_key, get_reader=get_reader))
    return TestClient(app)


def _unexpected_query() -> ReportingReader:
    pytest.fail("A denied request acquired the report reader")


@pytest.mark.parametrize(
    ("path", "selector"),
    ((_ORG, {"organization_ids": "org"}), (_TAG, {"tags": "parent"}), (_EXPORT, {"organization_ids": "org"})),
)
def test_report_requires_master_key(path: str, selector: Mapping[str, str]) -> None:
    with _client(_unexpected_query) as client:
        assert client.get(path, params={**_DATES, **selector}).status_code == 401
        assert (
            client.get(
                path, params={**_DATES, **selector}, headers={"Authorization": "Bearer synthetic-session"}
            ).status_code
            == 403
        )


async def _no_query(sql: str, *params: object) -> Sequence[_JsonObject] | None:
    pytest.fail(f"Invalid input ran query with {len(sql)} characters and {len(params)} parameters")


async def _absent_key_metadata(keys: frozenset[str], window: SpendLogsWindow | None) -> Mapping[str, KeyMetadataRow]:
    assert keys and window is not None
    return {}


def _get_no_query() -> ReportingReader:
    return ReportingReader(_no_query, _absent_key_metadata)


@pytest.mark.parametrize(
    ("path", "params", "status"),
    (
        (_ORG, {"organization_ids": "org", "start_date": "2026-11-15"}, 400),
        (_ORG, {"organization_ids": "org", "api_key_limit": "2"}, 422),
        (_TAG, {"tags": "parent", "page": "0"}, 400),
        (_TAG, {"tags": "parent", "end_date": "20261114"}, 400),
        (_EXPORT, {"organization_ids": "org", "export_type": "daily_with_keys"}, 422),
        (_EXPORT, {"organization_ids": "org", "format": "json"}, 422),
    ),
)
def test_rejects_invalid_input(path: str, params: Mapping[str, str], status: int) -> None:
    with _client(_get_no_query) as client:
        assert client.get(path, params={**_DATES, **params}, headers=_AUTH).status_code == status


_INSERT: Final = """
    WITH fixture AS (
        SELECT %(start)s::text AS date, %(key)s::text AS api_key, %(model)s::text AS model,
            %(group)s::text AS model_group, %(provider)s::text AS custom_llm_provider,
            %(tool)s::text AS mcp_namespaced_tool_name, %(endpoint)s::text AS endpoint, %(spend)s::float8 AS spend,
            %(prompt)s::bigint AS prompt_tokens, %(completion)s::bigint AS completion_tokens,
            %(requests)s::bigint AS api_requests,
            %(successful)s::bigint AS successful_requests, %(failed)s::bigint AS failed_requests,
            %(cached)s::bigint AS cache_read_input_tokens, %(created)s::bigint AS cache_creation_input_tokens,
            %(duration)s::bigint AS total_response_time_ms, %(timed)s::bigint AS timed_requests, NOW() AS updated_at
    ), organization_write AS (
        INSERT INTO "LiteLLM_DailyOrganizationSpend" (
            id, organization_id, date, api_key, model, model_group, custom_llm_provider, mcp_namespaced_tool_name,
            endpoint, spend, prompt_tokens, completion_tokens, api_requests, successful_requests, failed_requests,
            cache_read_input_tokens, cache_creation_input_tokens, total_response_time_ms, timed_requests, updated_at
        )
        SELECT gen_random_uuid()::text, %(org)s, fixture.* FROM fixture
    )
    INSERT INTO "LiteLLM_DailyTagSpend" (
        id, tag, date, api_key, model, model_group, custom_llm_provider, mcp_namespaced_tool_name,
        endpoint, spend, prompt_tokens, completion_tokens, api_requests, successful_requests, failed_requests,
        cache_read_input_tokens, cache_creation_input_tokens, total_response_time_ms, timed_requests, updated_at,
        request_id
    )
    SELECT %(id)s || ':' || tag, tag, fixture.*, %(id)s
    FROM fixture CROSS JOIN unnest(%(tags)s::text[]) AS tag
"""
_TABLES: Final = (
    DAILY_TABLES
    + """
    CREATE TEMP TABLE "LiteLLM_OrganizationTable" (organization_id TEXT PRIMARY KEY, organization_alias TEXT NOT NULL);
    INSERT INTO "LiteLLM_OrganizationTable" VALUES ('org', E'测试, "引用"\\n下一行');
"""
)
_DAY_FIRST: Final = "2026-11-13"
_DAY_SECOND: Final = "2026-11-14"


def _numbered_query(sql: str, params: Sequence[object]) -> tuple[str, Mapping[str, object]]:
    from re import sub

    return (
        sub(r"\$(\d+)", r"%(parameter_\1)s", sql.replace("%", "%%")),
        {f"parameter_{index}": value for index, value in enumerate(params, start=1)},
    )


@pytest.fixture
def reports() -> Iterator[TestClient]:
    dsn: Final = os.environ.get("DASWORK_REPORTING_TEST_DSN")
    if not dsn:
        pytest.skip("DASWORK_REPORTING_TEST_DSN is required for PostgreSQL reporting tests")

    from psycopg import Connection, sql
    from psycopg.rows import DictRow, dict_row

    ordinary: Final = {
        "start": _DAY_FIRST,
        "key": "key-old",
        "org": "org",
        "model": 'native,"model"',
        "group": "public",
        "provider": "unknown",
        "endpoint": "/responses",
        "tool": None,
        "spend": Decimal("0.026"),
        "prompt": 20,
        "completion": 3,
        "duration": 23,
        "requests": 1,
        "successful": 1,
        "failed": 0,
        "cached": 9,
        "created": 0,
        "timed": 1,
        "tags": ["parent", "old", "leaf"],
    }
    second: Final = {
        **ordinary,
        "id": "second",
        "model": "=公式",
        "group": None,
        "provider": None,
        "key": "key-new",
        "successful": 0,
        "failed": 1,
        "cached": 0,
        "created": 7,
        "duration": 0,
        "timed": 0,
        "tags": ["parent", "new", "leaf"],
    }
    third: Final = {
        **ordinary,
        "id": "third",
        "start": _DAY_SECOND,
        "prompt": 1_500_000_000,
        "tags": ["parent", "new"],
    }
    two_keys: Final = {**ordinary, "org": "pagination", "tags": ["two-keys"]}
    dimensions: Final = {**ordinary, "org": "pagination", "tags": ["dimensions"]}
    bulk: Final = """
        INSERT INTO "LiteLLM_DailyTagSpend" (
            id, date, api_key, tag, model, prompt_tokens, api_requests, successful_requests, updated_at
        )
        VALUES ('bulk', '2026-11-14', 'key-bulk', 'bulk-tag', 'bulk', 52, 52, 52, NOW())
    """
    with Connection[DictRow].connect(dsn, autocommit=True, row_factory=dict_row) as connection:
        connection.execute(sql.SQL(_TABLES))
        connection.execute(sql.SQL("SET TIME ZONE 'Asia/Shanghai'"))
        with connection.cursor() as cursor:
            cursor.executemany(
                sql.SQL(_INSERT),
                (
                    {**ordinary, "id": "first"},
                    second,
                    third,
                    {**third, "id": "large", "spend": Decimal("0"), "tags": ["large-tag"]},
                    {**ordinary, "id": "diagnostic", "org": "diagnostic", "tags": ["diagnostic-tag"]},
                    {**ordinary, "id": "other", "org": "org-sibling", "tags": ["parent-sibling"]},
                    {**ordinary, "id": "outside", "start": "2026-11-15"},
                    {
                        **two_keys,
                        "id": "bucket-2",
                        "key": "key-a",
                        "tool": "",
                        "spend": Decimal("0.052"),
                        "prompt": 40,
                        "completion": 6,
                        "requests": 2,
                        "successful": 2,
                        "cached": 18,
                        "duration": 46,
                        "timed": 2,
                    },
                    {**two_keys, "id": "bucket-1", "key": "key-b", "tool": ""},
                    {**dimensions, "id": "dimension-base"},
                    {
                        **dimensions,
                        "id": "dimension-retry",
                        "group": "historical-public",
                        "tool": "",
                        "duration": 7,
                        "requests": 0,
                        "successful": 0,
                    },
                    {
                        **dimensions,
                        "id": "dimension-internal",
                        "requests": 0,
                        "successful": 0,
                        "duration": 0,
                        "timed": 0,
                    },
                    {**dimensions, "id": "dimension-model", "model": "second-model"},
                    {**dimensions, "id": "dimension-provider", "provider": "second-provider"},
                    {**dimensions, "id": "dimension-tool", "tool": "server-tool"},
                    {**dimensions, "id": "dimension-endpoint", "endpoint": "/chat/completions"},
                    {**dimensions, "id": "dimension-unknown-endpoint", "endpoint": None},
                    {**dimensions, "id": "dimension-empty-endpoint", "endpoint": ""},
                ),
            )
        connection.execute(
            sql.SQL("""
            UPDATE "LiteLLM_DailyOrganizationSpend"
            SET compression_saved_tokens=2, compression_savings_spend=0.125, prompt_caching_savings_spend=0.25,
                gateway_injected_caching_savings_spend=0.5, autorouter_savings_spend=1.0
            WHERE organization_id='org' AND date='2026-11-13' AND api_key='key-old'
        """)
        )
        connection.execute(sql.SQL(bulk))
        connection.execute(sql.SQL(_BULK_EXPORT_ROWS))

        async def query(statement: str, *params: object) -> Sequence[_JsonObject]:
            rewritten, parameters = _numbered_query(statement, params)
            cursor: Final = connection.execute(
                sql.SQL(rewritten),  # pyright: ignore[reportArgumentType]  # The statement only comes from static report SQL.
                parameters,
            )
            return _OBJECTS.validate_python(cursor.fetchall())

        def get_reader() -> ReportingReader:
            return ReportingReader(query, _absent_key_metadata)

        with _client(get_reader) as client:
            yield client


def _read_report(
    client: TestClient,
    path: str,
    **params: str,  # kwargs-ok: optional HTTP query strings are forwarded unchanged
) -> tuple[_JsonObject, tuple[_JsonObject, ...]]:
    response: Final = client.get(path, headers=_AUTH, params={**_DATES, **params})
    assert response.status_code == 200, response.text
    payload: Final = _OBJECT.validate_json(response.content)
    return _OBJECT.validate_python(payload["metadata"]), _OBJECTS.validate_python(payload["results"])


def test_organization_uses_recorded_ownership_and_utc_dates(reports: TestClient) -> None:
    metadata, days = _read_report(
        reports, _ORG, organization_ids="org", exclude_organization_ids="diagnostic", api_key_limit="1"
    )
    assert (metadata["page"], metadata["total_pages"], metadata["has_more"], metadata["api_key_limit"]) == (
        1,
        1,
        False,
        1,
    )
    assert metadata["total_api_requests"] == 4
    assert metadata["total_api_keys"] == 2
    assert metadata["entity_total_api_keys"] == {"org": 2}
    assert metadata["total_compression_saved_tokens"] == 2
    assert metadata["total_compression_savings_spend"] == 0.125
    assert metadata["total_prompt_caching_savings_spend"] == 0.25
    assert metadata["total_gateway_injected_caching_savings_spend"] == 0.5
    assert metadata["total_autorouter_savings_spend"] == 1.0
    assert metadata["total_prompt_tokens"] == 3_000_000_040
    assert isinstance(metadata["total_prompt_tokens"], int)
    assert metadata["total_spend"] == pytest.approx(0.078)  # pyright: ignore[reportUnknownMemberType]  # pytest accepts numeric values
    assert metadata["total_response_time_ms"] == 69
    assert metadata["total_timed_requests"] == 3
    assert [day["date"] for day in days] == ["2026-11-14", "2026-11-13"]

    breakdown: Final = _OBJECT.validate_python(days[1]["breakdown"])
    day: Final = _OBJECT.validate_python(days[1]["metrics"])
    assert day["spend"] == pytest.approx(0.052)  # pyright: ignore[reportUnknownMemberType]  # pytest accepts numeric values
    assert day["api_requests"] == 2
    assert day["successful_requests"] == day["failed_requests"] == 1
    assert day["prompt_tokens"] == 40
    assert day["completion_tokens"] == 6
    assert day["total_tokens"] == 46
    assert day["cache_read_input_tokens"] == 9
    assert day["cache_creation_input_tokens"] == 7
    entities: Final = _OBJECT.validate_python(breakdown["entities"])
    assert tuple(entities) == ("org",)
    assert _OBJECT.validate_python(entities["org"])["metadata"] == {"organization_alias": '测试, "引用"\n下一行'}
    assert set(_OBJECT.validate_python(breakdown["model_groups"])) == {"public", "=公式"}
    assert tuple(_OBJECT.validate_python(breakdown["providers"])) == ("unknown",)
    assert tuple(_OBJECT.validate_python(breakdown["endpoints"])) == ("/responses",)
    keys: Final = _OBJECT.validate_python(breakdown["api_keys"])
    assert tuple(keys) == ("key-old",)
    assert _OBJECT.validate_python(_OBJECT.validate_python(keys["key-old"])["metadata"])["key_exists"] is False
    assert set(_OBJECT.validate_python(breakdown["models"])) == {'native,"model"', "=公式"}


def test_tag_preserves_old_department_and_uses_utc_dates(reports: TestClient) -> None:
    old, old_days = _read_report(reports, _TAG, tags="old")
    new, new_days = _read_report(reports, _TAG, tags="new")
    parent, parent_days = _read_report(reports, _TAG, tags="parent")
    assert (old["total_api_requests"], new["total_api_requests"], parent["total_api_requests"]) == (1, 2, 3)
    assert old["total_spend"] == pytest.approx(0.026)  # pyright: ignore[reportUnknownMemberType]  # pytest accepts numeric values
    assert new["total_spend"] == pytest.approx(0.052)  # pyright: ignore[reportUnknownMemberType]  # pytest accepts numeric values
    assert parent["total_spend"] == pytest.approx(0.078)  # pyright: ignore[reportUnknownMemberType]  # pytest accepts numeric values
    for tag, days in (("old", old_days), ("new", new_days), ("parent", parent_days)):
        for day in days:
            breakdown = _OBJECT.validate_python(day["breakdown"])
            assert tuple(_OBJECT.validate_python(breakdown["entities"])) == (tag,)

    assert [day["date"] for day in parent_days] == ["2026-11-14", "2026-11-13"]
    newest, newest_days = _read_report(reports, _TAG, tags="parent", page="1", page_size="1")
    assert newest["total_pages"] == 3
    assert [day["date"] for day in newest_days] == ["2026-11-14"]


def test_tag_filters_rows_before_pagination(reports: TestClient) -> None:
    filters: Final = {"tags": "old,parent,old", "model": 'native,"model"', "api_key": "key-old", "end_date": _DAY_FIRST}
    first, first_days = _read_report(reports, _TAG, **filters, page="1", page_size="1")
    second, second_days = _read_report(reports, _TAG, **filters, page="2", page_size="1")
    combined, combined_days = _read_report(reports, _TAG, **filters, page_size="2")
    assert first["total_pages"] == second["total_pages"] == 2
    assert first["total_api_requests"] == second["total_api_requests"] == 1
    assert combined["total_api_requests"] == 2
    assert len(first_days) == len(second_days) == len(combined_days) == 1
    breakdown: Final = _OBJECT.validate_python(combined_days[0]["breakdown"])
    assert set(_OBJECT.validate_python(breakdown["entities"])) == {"old", "parent"}
    assert tuple(_OBJECT.validate_python(breakdown["api_keys"])) == ("key-old",)


def test_tag_keeps_all_52_requests_in_one_daily_record(reports: TestClient) -> None:
    # The dual-environment check observed one daily record for all 52 requests.
    first, first_days = _read_report(reports, _TAG, tags="bulk-tag", page="1", page_size="50")
    second, second_days = _read_report(reports, _TAG, tags="bulk-tag", page="2", page_size="50")
    empty, empty_days = _read_report(reports, _TAG, tags="unmatched", page="1", page_size="50")
    assert (first["page"], second["page"], empty["page"]) == (1, 2, 1)
    assert (first["total_pages"], second["total_pages"], empty["total_pages"]) == (1, 1, 0)
    assert first["has_more"] is second["has_more"] is empty["has_more"] is False
    assert first["total_api_keys"] is second["total_api_keys"] is empty["total_api_keys"] is None
    assert (first["total_api_requests"], second["total_api_requests"], empty["total_api_requests"]) == (52, 0, 0)
    assert [day["date"] for day in first_days] == ["2026-11-14"]
    assert _OBJECT.validate_python(first_days[0]["metrics"])["successful_requests"] == 52
    assert second_days == empty_days == ()


def test_tag_paginates_same_day_by_key_and_combines_the_page_by_date(reports: TestClient) -> None:
    first, first_days = _read_report(reports, _TAG, tags="two-keys", page="1", page_size="1")
    second, second_days = _read_report(reports, _TAG, tags="two-keys", page="2", page_size="1")
    beyond, beyond_days = _read_report(reports, _TAG, tags="two-keys", page="3", page_size="1")
    assert (first["total_pages"], second["total_pages"], beyond["total_pages"]) == (2, 2, 2)
    assert first["has_more"] is True and second["has_more"] is beyond["has_more"] is False
    assert first["total_api_keys"] is second["total_api_keys"] is beyond["total_api_keys"] is None
    assert beyond["total_api_requests"] == beyond["total_spend"] == 0
    assert beyond_days == ()
    assert _read_report(reports, _TAG, tags="two-keys", page="1", page_size="1") == (first, first_days)
    for metadata, days, key, expected_requests in ((first, first_days, "key-b", 1), (second, second_days, "key-a", 2)):
        assert [day["date"] for day in days] == ["2026-11-13"]
        breakdown = _OBJECT.validate_python(days[0]["breakdown"])
        key_metrics = _OBJECT.validate_python(breakdown["api_keys"])
        assert tuple(key_metrics) == (key,)
        day = _OBJECT.validate_python(days[0]["metrics"])
        assert day["spend"] == metadata["total_spend"]
        assert day["spend"] == pytest.approx(0.026 * expected_requests)  # pyright: ignore[reportUnknownMemberType]  # pytest accepts numeric values
        assert day["api_requests"] == day["successful_requests"] == metadata["total_api_requests"] == expected_requests
        assert day["total_tokens"] == metadata["total_tokens"] == 23 * expected_requests
        assert day["cache_read_input_tokens"] == metadata["total_cache_read_input_tokens"] == 9 * expected_requests
        assert day["total_response_time_ms"] == metadata["total_response_time_ms"] == 23 * expected_requests
        key_metric = _OBJECT.validate_python(key_metrics[key])
        assert key_metric["metrics"] == day
        assert _OBJECT.validate_python(key_metric["metadata"])["key_exists"] is False
        for dimension, label in (
            ("entities", "two-keys"),
            ("models", 'native,"model"'),
            ("model_groups", "public"),
            ("providers", "unknown"),
            ("endpoints", "/responses"),
        ):
            buckets = _OBJECT.validate_python(breakdown[dimension])
            assert tuple(buckets) == (label,)
            bucket = _OBJECT.validate_python(buckets[label])
            assert bucket["metrics"] == day
            assert bucket["api_key_breakdown"] == key_metrics
    combined, combined_days = _read_report(reports, _TAG, tags="two-keys", page_size="2")
    assert combined["total_api_requests"] == 3
    assert combined["total_spend"] == pytest.approx(0.078)  # pyright: ignore[reportUnknownMemberType]  # pytest accepts numeric values
    assert [day["date"] for day in combined_days] == ["2026-11-13"]


def test_tag_daily_record_dimensions_preserve_retry_and_internal_charges(reports: TestClient) -> None:
    pages: Final = tuple(
        _read_report(reports, _TAG, tags="dimensions", page=str(page), page_size="1") for page in range(1, 10)
    )
    assert all(metadata["total_pages"] == 9 for metadata, _ in pages)
    assert tuple(metadata["total_api_requests"] for metadata, _ in pages).count(1) == 7
    assert tuple(metadata["total_api_requests"] for metadata, _ in pages).count(0) == 2
    combined, days = _read_report(reports, _TAG, tags="dimensions", page_size="9")
    assert combined["total_api_requests"] == combined["total_successful_requests"] == 7
    assert combined["total_spend"] == pytest.approx(0.234)  # pyright: ignore[reportUnknownMemberType]  # pytest accepts numeric values
    assert combined["total_timed_requests"] == 8
    assert combined["total_response_time_ms"] == 7 * 23 + 7
    breakdown: Final = _OBJECT.validate_python(days[0]["breakdown"])
    assert set(_OBJECT.validate_python(breakdown["endpoints"])) == {"/responses", "/chat/completions"}
    assert tuple(_OBJECT.validate_python(breakdown["mcp_servers"])) == ("server-tool",)
    groups: Final = _OBJECT.validate_python(breakdown["model_groups"])
    assert set(groups) == {"public", "historical-public"}
    historical: Final = _OBJECT.validate_python(_OBJECT.validate_python(groups["historical-public"])["metrics"])
    assert historical["api_requests"] == 0
    assert historical["spend"] == pytest.approx(0.026)  # pyright: ignore[reportUnknownMemberType]  # pytest accepts numeric values


_HEADER: Final = (
    "date,entity_id,entity_alias,api_key,key_alias,user_id,user_email,model,spend,flat_cost,prompt_tokens,"
    "completion_tokens,api_requests,successful_requests,failed_requests,cache_read_input_tokens,"
    "cache_creation_input_tokens\r\n"
)


def test_export_formats_grouping_and_spreadsheet_safety(reports: TestClient) -> None:
    daily: Final = reports.get(_EXPORT, headers=_AUTH, params={**_DATES, "organization_ids": "org", "format": "csv"})
    models: Final = reports.get(
        _EXPORT,
        headers=_AUTH,
        params={**_DATES, "organization_ids": "org", "export_type": "daily_with_models", "format": "csv"},
    )
    empty: Final = reports.get(_EXPORT, headers=_AUTH, params={**_DATES, "organization_ids": "absent"})
    assert daily.status_code == models.status_code == empty.status_code == 200
    assert daily.headers["content-type"] == "text/csv; charset=utf-8"
    assert daily.content.startswith(_HEADER.encode())
    assert models.content.count(b"\r\n") == 4
    assert b'""' in models.content and '引用""\n下一行'.encode() in models.content
    assert empty.content == _HEADER.encode()
    daily_rows: Final = tuple(csv.DictReader(io.StringIO(daily.text, newline="")))
    model_rows: Final = tuple(csv.DictReader(io.StringIO(models.text, newline="")))
    assert [row["date"] for row in daily_rows] == ["2026-11-13", "2026-11-14"]
    assert tuple(row["model"] for row in daily_rows) == ("", "")
    assert {row["model"] for row in model_rows} == {'native,"model"', "'=公式"}
    for rows in (daily_rows, model_rows):
        assert all(row["entity_id"] == "org" and row["entity_alias"] == '测试, "引用"\n下一行' for row in rows)
        assert all(
            (row["api_key"], row["key_alias"], row["user_id"], row["user_email"]) == ("", "", "", "") for row in rows
        )
        assert sum(Decimal(row["spend"]) for row in rows) == Decimal("0.078")
        assert sum(int(row["api_requests"]) for row in rows) == 4


_BULK_EXPORT_ROWS: Final = """
    INSERT INTO "LiteLLM_DailyOrganizationSpend" (
        id, date, api_key, organization_id, model, spend, prompt_tokens, api_requests, successful_requests, updated_at
    )
    SELECT org || '-' || day || '-' || n, day, 'bulk-key', org, org || '-' || n || tail, 0.026, 1, 1, 1, NOW()
    FROM (
        VALUES
            ('row-limit', 10000, '2026-11-13', ''),
            ('row-limit', 1, '2026-11-14', ''),
            ('byte-limit', 1000, '2026-11-13', repeat('测', 1500))
    ) AS fixture(org, num_rows, day, tail)
    CROSS JOIN LATERAL generate_series(1, num_rows) AS n
"""


def test_export_preserves_payload_for_java_limits(reports: TestClient) -> None:
    for org, end_date, expected_rows, exceeds_bytes in (
        ("row-limit", "2026-11-13", 10_000, False),
        ("row-limit", "2026-11-14", 10_001, False),
        ("byte-limit", "2026-11-14", 1_000, True),
    ):
        response = reports.get(
            _EXPORT,
            headers=_AUTH,
            params={
                **_DATES,
                "organization_ids": org,
                "end_date": end_date,
                "export_type": "daily_with_models",
            },
        )
        assert response.status_code == 200, response.text
        assert (len(response.content) > 4 * 1024 * 1024) is exceeds_bytes
        rows = tuple(csv.DictReader(io.StringIO(response.text, newline="")))
        assert len(rows) == expected_rows
        assert all(row["entity_id"] == org for row in rows)

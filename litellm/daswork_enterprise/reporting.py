import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from hmac import compare_digest
from math import isfinite
from types import MappingProxyType
from typing import Annotated, Final, Literal, Protocol, TypeAlias, TypeVar

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from prisma.errors import PrismaError
from pydantic import ConfigDict, TypeAdapter, ValidationError

from litellm._logging import verbose_proxy_logger
from litellm.constants import PTU_SENTINEL_API_KEY, UNKNOWN_MODEL_SPEND_LOG_MODEL
from litellm.proxy._types import LitellmUserRoles, ProxyException, UserAPIKeyAuth
from litellm.proxy.auth.user_api_key_auth import get_bearer_token, user_api_key_auth
from litellm.proxy.deps.database import DatabaseDep
from litellm.proxy.management_endpoints.common_daily_activity import (
    InvalidDateRange,
    _aggregate_grouping_sets_records_sync,  # pyright: ignore[reportPrivateUsage]  # reuse native SQL rollup folding
    _aggregate_spend_records_sync,  # pyright: ignore[reportPrivateUsage]  # reuse native daily breakdowns
    daily_activity_repository,
    parse_canonical_date_range,
    raise_public,
    spend_logs_window,
)
from litellm.proxy.management_endpoints.daily_activity_routes import (
    _content_disposition,  # pyright: ignore[reportPrivateUsage]  # Reuse the native filename convention.
    _stream_export_rows,  # pyright: ignore[reportPrivateUsage]  # Reuse the native CSV format and formula protection.
)
from litellm.proxy.management_endpoints.team_endpoints import aggregated_date_range_error
from litellm.proxy.utils import PrismaClient
from litellm.repositories.daily_activity_buckets import api_key_from_bucket
from litellm.types.proxy.auth.special_headers import SpecialHeaders
from litellm.types.proxy.management_endpoints.common_daily_activity import (
    DailySpendMetadata,
    MetricWithMetadata,
    SpendAnalyticsPaginatedResponse,
    SpendMetrics,
)
from litellm.types.repositories.daily_activity import (
    ExportRow,
    ExportType,
    GroupingSetsRow,
    KeyMetadataRow,
    SpendLogsWindow,
)

from .contracts import JsonObject, PublicError
from .reporting_sql import ORGANIZATION_EXPORT, TAG_ACTIVITY, organization_activity_query
from .security import bearer, has_auth_header
from .storage import Database

ORGANIZATION_ACTIVITY_ROUTE: Final = "/organization/daily/activity/aggregated"
TAG_ACTIVITY_ROUTE: Final = "/tag/daily/activity"

ExportGroup: TypeAlias = Literal["daily", "daily_with_models"]


class ReportingQuery(Protocol):
    async def __call__(self, query: str, /, *values: object) -> Sequence[Mapping[str, object]] | None: ...


@dataclass(frozen=True, slots=True)
class ReportingReader:
    query: ReportingQuery
    key_metadata: Callable[[frozenset[str], SpendLogsWindow | None], Awaitable[Mapping[str, KeyMetadataRow]]]


@dataclass(frozen=True, slots=True)
class _OrganizationRollup(GroupingSetsRow):
    __pydantic_config__ = ConfigDict(allow_inf_nan=False)

    organization_metadata: Mapping[str, str | None] | None


class _TagSpendRow(SpendMetrics):
    model_config = ConfigDict(frozen=True, allow_inf_nan=False)
    date: str
    api_key: str
    tag: str | None
    model: str | None
    model_group: str | None
    custom_llm_provider: str | None
    mcp_namespaced_tool_name: str | None
    endpoint: str | None


@dataclass(frozen=True, slots=True)
class _TagPage:
    row_count: int
    records: tuple[_TagSpendRow, ...]


_TAG_PAGES: Final = TypeAdapter(tuple[_TagPage, ...])
_ROLLUPS: Final = TypeAdapter(tuple[_OrganizationRollup, ...])
_EXPORT_ROWS: Final = TypeAdapter(tuple[ExportRow, ...])
_T: Final = TypeVar("_T")


async def _read(
    query: ReportingQuery, operation: str, adapter: TypeAdapter[tuple[_T, ...]], sql: str, *params: object
) -> tuple[_T, ...]:
    try:
        raw: Final = await query(sql, *params)
    except (PrismaError, ConnectionError, TimeoutError) as exc:
        raise _unavailable(operation, exc) from None
    try:
        return adapter.validate_python(raw or ())
    except ValidationError as exc:
        verbose_proxy_logger.error("Reporting result invalid operation=%s errors=%s", operation, exc.error_count())
        raise HTTPException(status_code=500, detail="Reporting result invalid") from None


def _unavailable(operation: str, exc: Exception) -> HTTPException:
    verbose_proxy_logger.error("Reporting read failed operation=%s category=%s", operation, type(exc).__name__)
    return HTTPException(status_code=503, detail="Reporting database unavailable")


async def _report_key_metadata(
    reader: ReportingReader, operation: str, records: Sequence[_TagSpendRow | _OrganizationRollup]
) -> Mapping[str, KeyMetadataRow]:
    keys: Final = frozenset(row.api_key for row in records if row.api_key and row.api_key != PTU_SENTINEL_API_KEY)
    if not keys:
        return MappingProxyType({})
    try:
        return await reader.key_metadata(keys, spend_logs_window(frozenset(row.date for row in records)))
    except (PrismaError, ConnectionError, TimeoutError) as exc:
        raise _unavailable(operation, exc) from None


async def _tag_page(
    reader: ReportingReader, page_data: _TagPage, page: int, page_size: int
) -> SpendAnalyticsPaginatedResponse:
    records: Final = page_data.records
    metadata: Final = await _report_key_metadata(reader, "tag_key_metadata", records)
    aggregated: Final = await asyncio.to_thread(
        _aggregate_spend_records_sync,
        records=records,
        api_key_metadata=metadata,
        entity_id_field="tag",
        entity_metadata_field=None,
    )
    return SpendAnalyticsPaginatedResponse(
        results=aggregated["results"],
        metadata=_page_metadata(
            aggregated["totals"], page=page, total_pages=(page_data.row_count + page_size - 1) // page_size
        ),
    )


def _validate_organization_dates(start_date: str, end_date: str) -> None:
    range_error: Final = aggregated_date_range_error(start_date, end_date)
    if range_error:
        raise_public(InvalidDateRange(reason=range_error))


def _page_metadata(
    totals: SpendMetrics,
    *,
    page: int,
    total_pages: int,
    api_key_limit: int | None = None,
    total_api_keys: int | None = None,
    entity_total_api_keys: Mapping[str, int] | None = None,
) -> DailySpendMetadata:
    return DailySpendMetadata(
        total_spend=totals.spend,
        total_flat_cost=totals.flat_cost,
        total_prompt_tokens=totals.prompt_tokens,
        total_completion_tokens=totals.completion_tokens,
        total_tokens=totals.total_tokens,
        total_cache_read_input_tokens=totals.cache_read_input_tokens,
        total_cache_creation_input_tokens=totals.cache_creation_input_tokens,
        total_compression_saved_tokens=totals.compression_saved_tokens,
        total_compression_savings_spend=totals.compression_savings_spend,
        total_prompt_caching_savings_spend=totals.prompt_caching_savings_spend,
        total_gateway_injected_caching_savings_spend=totals.gateway_injected_caching_savings_spend,
        total_autorouter_savings_spend=totals.autorouter_savings_spend,
        total_api_requests=totals.api_requests,
        total_successful_requests=totals.successful_requests,
        total_failed_requests=totals.failed_requests,
        total_response_time_ms=totals.total_response_time_ms,
        total_timed_requests=totals.timed_requests,
        page=page,
        total_pages=total_pages,
        has_more=page < total_pages,
        api_key_limit=api_key_limit,
        total_api_keys=total_api_keys,
        entity_total_api_keys=dict(entity_total_api_keys) if entity_total_api_keys is not None else None,
    )


async def _organization_activity(
    reader: ReportingReader, rows: Sequence[_OrganizationRollup], entity_id: str, api_key_limit: int
) -> SpendAnalyticsPaginatedResponse:
    if not rows:
        raise HTTPException(status_code=500, detail="Reporting result invalid")
    key_metadata: Final = await _report_key_metadata(reader, "organization_key_metadata", rows)
    aggregated: Final = await asyncio.to_thread(
        _aggregate_grouping_sets_records_sync, records=rows, api_key_metadata=key_metadata
    )
    results: Final = aggregated["results"]
    organization_metadata: Final = rows[0].organization_metadata
    for day in results:
        day.breakdown.entities[entity_id] = MetricWithMetadata(
            metrics=day.metrics,
            api_key_breakdown=day.breakdown.api_keys,
            metadata=dict(organization_metadata or {}),
        )
    total_keys: Final = next((row.distinct_api_keys for row in rows if row.distinct_api_keys is not None), 0)
    return SpendAnalyticsPaginatedResponse(
        results=results,
        metadata=_page_metadata(
            aggregated["totals"],
            page=1,
            total_pages=1,
            api_key_limit=api_key_limit,
            total_api_keys=total_keys,
            entity_total_api_keys={entity_id: total_keys} if results else {},
        ),
    )


@dataclass(frozen=True, slots=True)
class ReportingHandlers:
    organization_activity: Callable[..., Awaitable[SpendAnalyticsPaginatedResponse]]
    tag_activity: Callable[..., Awaitable[SpendAnalyticsPaginatedResponse]]
    organization_export: Callable[..., Awaitable[StreamingResponse]]


def _is_reporting_master(key: str) -> bool:
    from litellm.proxy.proxy_server import master_key

    return master_key is not None and compare_digest(key.encode(), master_key.encode())


async def require_native_reporting_master(
    request: Request,
    auth: Annotated[UserAPIKeyAuth, Depends(user_api_key_auth)],
) -> None:
    try:
        key: Final = bearer(tuple(request.headers.items()))
    except PublicError as error:
        raise ProxyException(str(error), error.category, None, code=error.status) from None
    _require_reporting_master(auth, _is_reporting_master(key))


def _require_reporting_master(auth: UserAPIKeyAuth, presented_master: bool) -> None:
    if auth.user_role != LitellmUserRoles.PROXY_ADMIN or not presented_master:
        raise ProxyException("master_key_required", "master_key_required", None, code=403)


def _invalid_spend_logs_authorization() -> ProxyException:
    return ProxyException("invalid_authorization", "invalid_authorization", None, code=401)


async def _spend_logs_master_header(request: Request) -> bool:
    authorization: Final = request.headers.getlist("authorization")
    legacy: Final = request.headers.getlist("x-api-key")
    other: Final = tuple(
        (name, value) for name, value in request.headers.items() if name not in {"authorization", "x-api-key"}
    )
    native_headers: Final = SpecialHeaders.litellm_credential_header_names()
    if (
        len(authorization) > 1
        or len(legacy) > 1
        or has_auth_header(other)
        or any(name in native_headers for name, _ in other)
    ):
        raise _invalid_spend_logs_authorization()
    if not authorization:
        if legacy and _is_reporting_master(legacy[0]):
            raise _invalid_spend_logs_authorization()
        return False
    try:
        key: Final = bearer((("authorization", authorization[0]),))
    except PublicError:
        # Leave missing and malformed virtual-key error formatting to native auth.
        parsed: Final = get_bearer_token(authorization[0])
        if legacy or parsed.startswith("sk-") or _is_reporting_master(parsed):
            raise _invalid_spend_logs_authorization() from None
        return False
    canonical_master: Final = _is_reporting_master(key)
    if legacy and not canonical_master:
        raise _invalid_spend_logs_authorization()
    return canonical_master


async def require_native_spend_logs_master(
    presented_master: Annotated[bool, Depends(_spend_logs_master_header)],
    auth: Annotated[UserAPIKeyAuth, Depends(user_api_key_auth)],
) -> None:
    _require_reporting_master(auth, presented_master)


async def report_reader(database: DatabaseDep) -> ReportingReader:
    if database is None:
        raise ProxyException("database_unavailable", "database_unavailable", None, code=503)
    return reporting_reader(database.prisma)


def reporting_reader(prisma: PrismaClient) -> ReportingReader:
    reader: Final = Database(prisma.writer_db)

    async def query(statement: str, *values: object) -> tuple[JsonObject, ...]:
        return await reader.rows(statement, values)

    return ReportingReader(query, daily_activity_repository(prisma).key_metadata)


def reporting_handlers(
    require_master_key: Callable[..., Awaitable[None]],
    get_reader: Callable[..., ReportingReader | Awaitable[ReportingReader]],
) -> ReportingHandlers:
    async def organization_activity(
        _master: Annotated[None, Depends(require_master_key)],
        reader: Annotated[ReportingReader, Depends(get_reader)],
        organization_ids: Annotated[str, Query(min_length=1)],
        start_date: str,
        end_date: str,
        api_key_limit: Annotated[int, Query(ge=1, le=1)] = 1,
        exclude_organization_ids: str | None = None,
    ) -> SpendAnalyticsPaginatedResponse:
        _validate_organization_dates(start_date, end_date)
        query: Final = organization_activity_query(
            start_date, end_date, organization_ids, exclude_organization_ids, api_key_limit
        )
        rows: Final = await _read(reader.query, "organization_activity", _ROLLUPS, query.sql, *query.params)
        return await _organization_activity(reader, rows, organization_ids, api_key_limit)

    async def tag_activity(
        _master: Annotated[None, Depends(require_master_key)],
        reader: Annotated[ReportingReader, Depends(get_reader)],
        tags: str | None = None,
        start_date: str | None = None,
        end_date: str | None = None,
        model: str | None = None,
        api_key: str | None = None,
        page: int = 1,
        page_size: int = 10,
    ) -> SpendAnalyticsPaginatedResponse:
        window: Final = parse_canonical_date_range(start_date, end_date)
        if isinstance(window, InvalidDateRange):
            raise_public(window)
        if page < 1 or page_size < 1:
            raise HTTPException(
                status_code=400, detail=f"page and page_size must be >= 1, got page={page}, page_size={page_size}"
            )
        pages: Final = await _read(
            reader.query,
            "tag_activity",
            _TAG_PAGES,
            TAG_ACTIVITY,
            window.start.isoformat(),
            window.end.isoformat(),
            tags.split(",") if tags else None,
            model or None,
            UNKNOWN_MODEL_SPEND_LOG_MODEL,
            api_key_from_bucket(api_key) if api_key else None,
            page_size,
            (page - 1) * page_size,
        )
        if len(pages) != 1:
            raise HTTPException(status_code=500, detail="Reporting result invalid")
        return await _tag_page(reader, pages[0], page, page_size)

    async def organization_export(
        _master: Annotated[None, Depends(require_master_key)],
        reader: Annotated[ReportingReader, Depends(get_reader)],
        organization_ids: Annotated[str, Query(min_length=1)],
        start_date: str,
        end_date: str,
        export_type: Annotated[ExportGroup, Query()] = "daily",
        file_format: Annotated[Literal["csv"], Query(alias="format")] = "csv",
    ) -> StreamingResponse:
        _validate_organization_dates(start_date, end_date)
        rows: Final = await _read(
            reader.query,
            "organization_export",
            _EXPORT_ROWS,
            ORGANIZATION_EXPORT,
            start_date,
            end_date,
            organization_ids,
            None,
            export_type == "daily_with_models",
        )

        if any(not isfinite(row.spend) for row in rows):
            verbose_proxy_logger.error(
                "Reporting result invalid operation=organization_export category=nonfinite_spend"
            )
            raise HTTPException(status_code=500, detail="Reporting result invalid")

        async def stream_rows() -> AsyncIterator[ExportRow]:
            for row in rows:
                yield row

        return StreamingResponse(
            _stream_export_rows(None, stream_rows(), file_format),
            media_type="text/csv",
            headers={
                "Cache-Control": "no-store",
                "Content-Disposition": _content_disposition(
                    "organization",
                    date.fromisoformat(start_date),
                    date.fromisoformat(end_date),
                    ExportType(export_type),
                    file_format,
                ),
            },
        )

    return ReportingHandlers(organization_activity, tag_activity, organization_export)


def build_reporting_router(
    *,
    require_master_key: Callable[..., Awaitable[None]],
    get_reader: Callable[..., ReportingReader | Awaitable[ReportingReader]],
) -> APIRouter:
    handlers: Final = reporting_handlers(require_master_key, get_reader)
    router: Final = APIRouter()
    router.get(ORGANIZATION_ACTIVITY_ROUTE)(handlers.organization_activity)
    router.get(TAG_ACTIVITY_ROUTE)(handlers.tag_activity)
    router.get("/organization/daily/activity/export", response_class=StreamingResponse)(handlers.organization_export)
    return router

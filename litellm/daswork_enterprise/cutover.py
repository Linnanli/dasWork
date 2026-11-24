"""Transfer the current Shanghai month with both gateway writers stopped."""

from collections.abc import Mapping
from datetime import UTC, datetime
from hashlib import sha256
from math import isfinite
from typing import Final, Literal, NamedTuple, TypeAlias

from psycopg import Connection
from psycopg.rows import class_row
from psycopg.sql import SQL, Composed, Identifier
from pydantic import BaseModel, ConfigDict, TypeAdapter
from redis import Redis

from litellm.constants import (
    REDIS_DAILY_AGENT_SPEND_UPDATE_BUFFER_KEY,
    REDIS_DAILY_END_USER_SPEND_UPDATE_BUFFER_KEY,
    REDIS_DAILY_ORG_SPEND_UPDATE_BUFFER_KEY,
    REDIS_DAILY_SPEND_UPDATE_BUFFER_KEY,
    REDIS_DAILY_TAG_SPEND_UPDATE_BUFFER_KEY,
    REDIS_DAILY_TEAM_SPEND_UPDATE_BUFFER_KEY,
    REDIS_SPEND_LOGS_BUFFER_KEY,
    REDIS_UPDATE_BUFFER_KEY,
    REDIS_WINDOW_SPEND_UPDATE_BUFFER_KEY,
)
from litellm.secret_managers.main import get_secret_str

from .contracts import month_start, next_month
from .schema import check_schema
from .settings import Settings

Direction: TypeAlias = Literal["upgrade", "rollback"]
_PENDING: Final = (
    "daswork:session:uncommitted-fees:v1",
    REDIS_SPEND_LOGS_BUFFER_KEY,
    REDIS_UPDATE_BUFFER_KEY,
    REDIS_DAILY_SPEND_UPDATE_BUFFER_KEY,
    REDIS_DAILY_TEAM_SPEND_UPDATE_BUFFER_KEY,
    REDIS_DAILY_ORG_SPEND_UPDATE_BUFFER_KEY,
    REDIS_DAILY_TAG_SPEND_UPDATE_BUFFER_KEY,
    REDIS_DAILY_END_USER_SPEND_UPDATE_BUFFER_KEY,
    REDIS_DAILY_AGENT_SPEND_UPDATE_BUFFER_KEY,
    REDIS_WINDOW_SPEND_UPDATE_BUFFER_KEY,
)
_PERSISTENCE: Final = TypeAdapter(dict[str, object])
_WAIT_AOF: Final = TypeAdapter(tuple[int, int])

_SUBJECTS: Final = {
    "organization": ("LiteLLM_OrganizationTable", "organization_id"),
    "user": ("LiteLLM_UserTable", "user_id"),
    "tag": ("LiteLLM_TagTable", "tag_name"),
}
_MONTHLY: Final = """
WITH subjects AS (
    SELECT 'organization' AS kind, entity.organization_id AS identity, budget.budget_id,
           budget.budget_duration, budget.budget_reset_at, budget.max_budget, entity.spend
    FROM "LiteLLM_OrganizationTable" entity JOIN "LiteLLM_BudgetTable" budget USING (budget_id)
    WHERE starts_with(entity.organization_id, 'dw-organization-')
    UNION ALL
    SELECT 'user', user_id, NULL, budget_duration, budget_reset_at, max_budget, spend
    FROM "LiteLLM_UserTable" WHERE starts_with(user_id, 'dw-user-')
    UNION ALL
    SELECT 'tag', entity.tag_name, budget.budget_id, budget.budget_duration,
           budget.budget_reset_at, budget.max_budget, entity.spend
    FROM "LiteLLM_TagTable" entity JOIN "LiteLLM_BudgetTable" budget USING (budget_id)
    WHERE starts_with(entity.tag_name, 'dw-department-')
)
SELECT kind, identity, budget_id, budget_duration, budget_reset_at, max_budget,
       subjects.spend AS native_spend, balance.window_start, COALESCE(balance.spend, 0) AS window_spend
FROM subjects LEFT JOIN "LiteLLM_BudgetWindowSpend" AS balance
ON (balance.entity_type, balance.entity_id, balance.window_duration) = (kind, identity, '1mo')
ORDER BY kind, identity
"""
_HISTORY: Final = (
    ("Daswork_SettlementReceipt", "call_id"),
    ("LiteLLM_SpendLogs", "request_id"),
    ("LiteLLM_DailyOrganizationSpend", "id"),
    ("LiteLLM_DailyTagSpend", "id"),
    ("LiteLLM_DailyTeamSpend", "id"),
    ("LiteLLM_DailyUserSpend", "id"),
)


class CutoverError(ValueError):
    """Maintenance preconditions with operator-safe messages."""


class _Subject(NamedTuple):
    kind: str
    identity: str
    budget_id: str | None
    budget_duration: str | None
    budget_reset_at: datetime | None
    max_budget: float | None
    native_spend: float
    window_start: datetime | None
    window_spend: float

    def spend(self, direction: Direction, first: datetime) -> float:
        if direction == "rollback":
            return self.native_spend or 0.0
        return (self.window_spend or 0.0) if self.window_start == first else 0.0

    def monthly_record(self, direction: Direction, first: datetime) -> bytes:
        return (
            repr((self.kind, self.identity, self.budget_id, self.max_budget, self.spend(direction, first))) + "\n"
        ).encode()


class _Inventory(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    rows: int
    sha256: str


class Snapshot(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    direction: Direction
    window_start: datetime
    history: Mapping[str, _Inventory]
    monthly_spend: _Inventory


def _require_drained(redis: "Redis[str]") -> None:
    if redis.exists(*_PENDING):
        raise CutoverError("费用队列未排空")
    status: Final = _PERSISTENCE.validate_python(redis.info("persistence"))
    if (
        status.get("aof_enabled") != 1
        or status.get("aof_last_write_status") != "ok"
        or status.get("aof_buffer_length") != 0
        or status.get("aof_pending_bio_fsync") != 0
    ):
        raise CutoverError("Redis AOF 尚未确认排空")


def _month(
    connection: Connection[tuple[object, ...]], first: datetime, reset_at: datetime, direction: Direction
) -> tuple[_Subject, ...]:
    with connection.cursor(row_factory=class_row(_Subject)) as cursor:
        rows: Final = tuple(cursor.execute(_MONTHLY).fetchall())
    if any(
        row.budget_duration != "1mo"
        or row.budget_reset_at is None
        or row.budget_reset_at > reset_at
        or month_start(row.budget_reset_at.replace(tzinfo=UTC)).replace(tzinfo=None) != row.budget_reset_at
        or (direction == "rollback" and row.budget_reset_at != reset_at)
        or (row.window_start is not None and row.window_start > first)
        or not isfinite(row.native_spend)
        or not isfinite(row.window_spend)
        for row in rows
    ):
        raise CutoverError("当前预算周期或累计消费不符合上海月度合同")
    return rows


def _table_inventory(connection: Connection[tuple[object, ...]], query: SQL | Composed) -> _Inventory:
    digest: Final = sha256()
    with connection.cursor(name="cutover_inventory") as cursor:
        cursor.execute(query)
        for (row,) in cursor:
            digest.update((str(row) + "\n").encode())
        return _Inventory(rows=cursor.rownumber or 0, sha256=digest.hexdigest())


def _history(connection: Connection[tuple[object, ...]]) -> Mapping[str, _Inventory]:
    queries: Final = {
        **{
            table: SQL("SELECT to_jsonb(entry)::text FROM {} entry ORDER BY {}").format(
                Identifier(table), Identifier(identity)
            )
            for table, identity in _HISTORY
        },
        "LiteLLM_VerificationToken": SQL(
            """SELECT jsonb_build_array(key_alias, spend, total_spend)::text FROM "LiteLLM_VerificationToken"
            WHERE starts_with(key_alias, 'dw-session-') ORDER BY key_alias, token"""
        ),
    }
    return {table: _table_inventory(connection, query) for table, query in queries.items()}


def _monthly_inventory(rows: tuple[_Subject, ...], direction: Direction, first: datetime) -> _Inventory:
    digest: Final = sha256()
    for row in rows:
        digest.update(row.monthly_record(direction, first))
    return _Inventory(rows=len(rows), sha256=digest.hexdigest())


def _advance_legacy_reset(
    connection: Connection[tuple[object, ...]], rows: tuple[_Subject, ...], reset_at: datetime
) -> None:
    linked_budgets: Final = sorted(
        {row.budget_id for row in rows if row.budget_id is not None and row.budget_reset_at != reset_at}
    )
    users: Final = [row.identity for row in rows if row.kind == "user" and row.budget_reset_at != reset_at]
    if linked_budgets:
        connection.execute(
            'UPDATE "LiteLLM_BudgetTable" SET budget_reset_at=%s WHERE budget_id=ANY(%s)', (reset_at, linked_budgets)
        )
    if users:
        connection.execute('UPDATE "LiteLLM_UserTable" SET budget_reset_at=%s WHERE user_id=ANY(%s)', (reset_at, users))


def _transfer_scope(
    connection: Connection[tuple[object, ...]],
    rows: tuple[_Subject, ...],
    direction: Direction,
    first: datetime,
    kind: str,
) -> None:
    changes: Final = tuple(row for row in rows if row.kind == kind and row.spend("upgrade", first) != row.native_spend)
    if not changes:
        return
    identities: Final = [row.identity for row in changes]
    amounts: Final = [row.spend(direction, first) for row in changes]
    if direction == "upgrade":
        table, identity = _SUBJECTS[kind]
        connection.execute(
            SQL(
                "UPDATE {} AS entity SET spend=incoming.spend "
                "FROM unnest(%s::text[], %s::float8[]) AS incoming(identity, spend) "
                "WHERE entity.{}=incoming.identity"
            ).format(Identifier(table), Identifier(identity)),
            (identities, amounts),
        )
        return
    connection.execute(
        """
        INSERT INTO "LiteLLM_BudgetWindowSpend"
            (entity_type, entity_id, window_duration, window_start, spend, updated_at)
        SELECT %s, identity, '1mo', %s, spend, now()
        FROM unnest(%s::text[], %s::float8[]) AS incoming(identity, spend)
        ON CONFLICT (entity_type, entity_id, window_duration) DO UPDATE SET
            window_start=EXCLUDED.window_start, spend=EXCLUDED.spend, updated_at=EXCLUDED.updated_at
        """,
        (kind, first, identities, amounts),
    )


def _clear_cached_month(redis: "Redis[str]", months: tuple[_Subject, ...], first: datetime) -> None:
    timestamp: Final = first.replace(tzinfo=UTC).isoformat()
    scopes: Final = {"organization": "org", "user": "user", "tag": "tag"}
    with redis.pipeline(transaction=False) as pipeline:
        for row in months:
            pipeline.delete(f"spend:{scopes[row.kind]}:{row.identity}")
            if row.kind == "tag":
                pipeline.delete(f"daswork:budget:tag-reseed:{timestamp}:{row.identity}")
        pipeline.execute_command("WAITAOF", 1, 0, 2000)  # pyright: ignore[reportUnknownMemberType]  # Redis 5.3 has no typed method for WAITAOF.
        replies: Final = tuple(pipeline.execute())
    if _WAIT_AOF.validate_python(replies[-1])[0] != 1:
        raise CutoverError("Redis 未确认失效操作已写入 AOF，保持入口关闭并重试")


def run_cutover(direction: Direction, expected: Snapshot | None) -> Snapshot:
    settings: Final = Settings.load()
    coordination: Final = settings.config.general_settings.coordination_redis
    configured_password: Final = None if coordination.password is None else coordination.password.get_secret_value()
    password: Final = (
        get_secret_str(configured_password)
        if configured_password and configured_password.startswith("os.environ/")
        else configured_password
    )
    redis: Final[Redis[str]] = Redis(
        host=coordination.host,
        port=coordination.port,
        db=coordination.db,
        password=password,
        decode_responses=True,
        socket_timeout=5,
    )
    with (
        redis,
        Connection.connect(settings.database_url.get_secret_value(), connect_timeout=5) as connection,
    ):
        _require_drained(redis)
        with connection.transaction():
            connection.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            if expected is None:
                connection.execute("SET TRANSACTION READ ONLY")
            connection.execute("SELECT pg_advisory_xact_lock(4187726262002637646)")
            connection.execute("SET LOCAL TIME ZONE 'UTC'")
            check_schema(connection)
            override: Final = connection.execute(
                "SELECT 1 FROM \"LiteLLM_Config\" WHERE param_name='general_settings' "
                "AND jsonb_typeof(param_value->'coordination_redis')='object'"
            ).fetchone()
            if override is not None:
                raise CutoverError("账务交接要求使用部署文件中的协调 Redis 配置")
            now: Final = datetime.now(UTC)
            first: Final = month_start(now).replace(tzinfo=None)
            reset_at: Final = next_month(now).replace(tzinfo=None)
            rows: Final = _month(connection, first, reset_at, direction)
            current: Final = Snapshot(
                direction=direction,
                window_start=first.replace(tzinfo=UTC),
                history=_history(connection),
                monthly_spend=_monthly_inventory(rows, direction, first),
            )
            if expected is None:
                return current
            if current != expected:
                raise CutoverError("排空快照已变动，重新对账后运行交接")
            if direction == "upgrade":
                _advance_legacy_reset(connection, rows, reset_at)
            for kind in _SUBJECTS:
                _transfer_scope(connection, rows, direction, first, kind)
            target: Final[Direction] = "rollback" if direction == "upgrade" else "upgrade"
            if (
                _monthly_inventory(_month(connection, first, reset_at, "rollback"), target, first)
                != current.monthly_spend
            ):
                raise CutoverError("账务交接后预算累计不一致")
            _require_drained(redis)
            if month_start(datetime.now(UTC)) != current.window_start:
                raise CutoverError("账务交接跨越上海月界，请使用新周期重新对账")
        _clear_cached_month(redis, rows, first)
        _require_drained(redis)
        return current

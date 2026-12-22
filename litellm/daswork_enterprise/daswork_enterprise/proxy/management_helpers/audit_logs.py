import asyncio
from collections.abc import Sequence
from typing import TYPE_CHECKING

from litellm._logging import verbose_proxy_logger
from litellm.proxy._types import LiteLLM_AuditLogs
from litellm.repositories.table_repositories import AuditLogRepository

if TYPE_CHECKING:
    from litellm.proxy.utils import PrismaClient


async def write_management_audit(prisma: "PrismaClient | None", rows: Sequence[LiteLLM_AuditLogs]) -> None:
    from litellm.proxy.management_helpers.audit_logs import track_audit_task

    if prisma is None:
        verbose_proxy_logger.error("Cannot write management audit rows without a database connection")
        return
    async def insert() -> None:
        try:
            await AuditLogRepository(prisma).table.create_many(
                data=tuple(row.model_dump(exclude_none=True) for row in rows)
            )
        except Exception as exc:
            verbose_proxy_logger.error("Management audit insert failed (%s, %d rows)", type(exc).__name__, len(rows))

    await track_audit_task(asyncio.create_task(insert(), name=f"{len(rows)} management audit rows to the database"))

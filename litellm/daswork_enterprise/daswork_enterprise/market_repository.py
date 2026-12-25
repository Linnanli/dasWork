"""Enterprise publication state. The native plugin row serializes changes to the same item."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING, Final

from pydantic import TypeAdapter

if TYPE_CHECKING:
    from litellm.proxy.db.prisma_client import PrismaTransaction, PrismaWrapper


@dataclass(frozen=True, slots=True)
class PluginPolicy:
    item_id: str
    name: str
    version: str | None
    updated_at: datetime | None
    source_sha256: str | None
    revocation_revision: str
    operation_id: str | None
    force_disabled: bool
    can_install: bool


_POLICIES: Final = TypeAdapter(tuple[PluginPolicy, ...])
_POLICY_QUERY: Final = """
    SELECT p.id AS item_id, p.name, p.version, p.updated_at,
           COALESCE(r.revocation_revision, 0)::text AS revocation_revision,
           r.last_revocation_id AS operation_id, COALESCE(r.force_disabled, false) AS force_disabled,
           p.manifest_json::jsonb #>> '{source,sha256}' AS source_sha256,
           p.enabled AND NOT COALESCE(r.force_disabled, false) AND COALESCE(
               p.manifest_json::jsonb #> '{_litellm_review,security_scan_passed}' = 'true'::jsonb
               AND p.manifest_json::jsonb #>> '{source,source}' = 'archive'
               AND p.manifest_json::jsonb #>> '{source,sha256}' ~ '^[a-f0-9]{64}$', false
           ) AS can_install
      FROM "LiteLLM_ClaudeCodePluginTable" p
      LEFT JOIN "DasWork_MarketRevocation" r ON r.item_id = p.id
     WHERE p.id = ANY($1::text[])
"""
_ICON_QUERY: Final = """
    SELECT id FROM "LiteLLM_ClaudeCodePluginTable"
     WHERE id = ANY($1::text[]) AND manifest_json::jsonb #> '{daswork_codex,display,icon}' = 'true'::jsonb
"""
# Native timestamps have millisecond precision. Even a revoke of an already
# unlisted item must invalidate a relist prepared against the previous timestamp.
_UPDATE_TARGET: Final = """
    UPDATE "LiteLLM_ClaudeCodePluginTable"
       SET enabled = $4,
           updated_at = GREATEST(updated_at + interval '1 millisecond',
                                 date_trunc('milliseconds', timezone('UTC', clock_timestamp())))
     WHERE id = $1 AND name = $2 AND updated_at = ($3::timestamptz AT TIME ZONE 'UTC')
"""
_SET_VISIBILITY: Final = _UPDATE_TARGET + " AND enabled <> $4"
_REVOKE: Final = (
    _UPDATE_TARGET
    + """
       AND NOT EXISTS (
           SELECT 1 FROM "DasWork_MarketRevocation"
            WHERE item_id = $1 AND (force_disabled OR last_revocation_id = $5)
       )
"""
)
_RECORD_REVOCATION: Final = """
    INSERT INTO "DasWork_MarketRevocation" AS r (item_id, revocation_revision, force_disabled, last_revocation_id)
    VALUES ($1, 1, true, $2)
    ON CONFLICT (item_id) DO UPDATE SET revocation_revision = r.revocation_revision + 1,
        force_disabled = true, last_revocation_id = EXCLUDED.last_revocation_id
"""


async def policies(db: PrismaWrapper | PrismaTransaction, item_ids: tuple[str, ...]) -> tuple[PluginPolicy, ...]:
    return _POLICIES.validate_python(await db.query_raw(_POLICY_QUERY, list(item_ids)))


async def icon_ids(db: PrismaWrapper, item_ids: tuple[str, ...]) -> frozenset[str]:
    if not item_ids:
        return frozenset()
    return frozenset(str(row["id"]) for row in await db.query_raw(_ICON_QUERY, list(item_ids)))


async def set_visibility(
    db: PrismaWrapper, item_id: str, name: str, expected_updated_at: datetime, enabled: bool
) -> bool:
    async with db.tx() as tx:
        changed: Final = await tx.execute_raw(_SET_VISIBILITY, item_id, name, expected_updated_at.isoformat(), enabled)
        if changed and enabled:
            await tx.execute_raw(
                'UPDATE "DasWork_MarketRevocation" SET force_disabled = false WHERE item_id = $1 AND force_disabled',
                item_id,
            )
        return changed == 1


async def revoke(
    db: PrismaWrapper, item_id: str, name: str, expected_updated_at: datetime, operation_id: str
) -> PluginPolicy | None:
    async with db.tx() as tx:
        if await tx.execute_raw(_REVOKE, item_id, name, expected_updated_at.isoformat(), False, operation_id):
            await tx.execute_raw(_RECORD_REVOCATION, item_id, operation_id)
        # A retry is successful only while this operation is still in effect.
        rows: Final = await policies(tx, (item_id,))
        if not rows or rows[0].name != name or rows[0].operation_id != operation_id or not rows[0].force_disabled:
            return None
        return rows[0]

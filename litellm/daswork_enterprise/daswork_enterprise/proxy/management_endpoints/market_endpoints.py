import asyncio
from datetime import datetime
from typing import Annotated, Final, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from daswork_enterprise import market_repository
from daswork_enterprise.proxy.codex_archive import PLUGIN_TAG, MediaSlot, plugin_image
from litellm.proxy._types import UserAPIKeyAuth
from litellm.proxy.anthropic_endpoints.claude_code_endpoints.claude_code_marketplace import list_visible_plugins
from litellm.proxy.auth.user_api_key_auth import user_api_key_auth
from litellm.proxy.db.prisma_client import PrismaWrapper
from litellm.proxy.deps.database import DatabaseDep
from litellm.proxy.deps.repositories import PluginUploadRepositoryDep
from litellm.proxy.discovery_endpoints.skill_hub_endpoints import (
    _require_admin,
    _require_store,
    _skill_response,
    _skill_sort_key,
)
from litellm.repositories.plugin_publication import verified_archive
from litellm.types.proxy.claude_code_endpoints import PluginListItem
from litellm.types.proxy.skill_hub import SkillSortField

router: Final = APIRouter(prefix="/skill-hub/daswork", tags=["Skills Hub"])
ItemId = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,128}$")]
PathId = Annotated[str, Path(pattern=r"^[a-zA-Z0-9_-]{1,128}$")]
Caller = Annotated[UserAPIKeyAuth, Depends(user_api_key_auth)]
Visibility = Literal["public", "private"]
Kind = Literal["PLUGIN", "SKILL"]


async def _market_db(caller: Caller, database: DatabaseDep) -> PrismaWrapper:
    _require_admin(caller)
    if database is None:
        raise HTTPException(503, "Skills Hub database unavailable")
    return database.prisma.writer_db


MarketDb = Annotated[PrismaWrapper, Depends(_market_db)]


class PolicyQuery(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    item_ids: tuple[ItemId, ...] = Field(min_length=1, max_length=256)


class PublicationTarget(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    name: str = Field(pattern=r"^[a-zA-Z0-9_.-]{1,128}$")
    expected_updated_at: datetime

    def model_post_init(self, context: object) -> None:
        if self.expected_updated_at.tzinfo is None:
            raise HTTPException(400, "Expected timezone")


class Revocation(PublicationTarget):
    operation_id: str = Field(pattern=r"^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$")


class VisibilityChange(PublicationTarget):
    visibility: Visibility


def _matches(plugin: PluginListItem, kind: Kind | None, needle: str, tag: str) -> bool:
    keywords: Final = plugin.keywords or ()
    if kind is not None and (PLUGIN_TAG in keywords) != (kind == "PLUGIN"):
        return False
    if tag and not any(tag == word.casefold() for word in keywords):
        return False
    if not needle:
        return True
    return (
        needle
        in " ".join(
            (
                plugin.name,
                plugin.description or "",
                plugin.domain or "",
                plugin.namespace or "",
                plugin.created_by or "",
                plugin.approved_by or "",
                plugin.published_by or "",
                *keywords,
            )
        ).casefold()
    )


@router.get("/catalog")
async def catalog(
    request: Request,
    visibility: Visibility,
    db: MarketDb,
    uploads: PluginUploadRepositoryDep,
    caller: Caller,
    kind: Annotated[Kind | None, Query(alias="type")] = None,
    query: str = "",
    tag: str = "",
    sort_by: SkillSortField = "name",
    sort_order: Literal["asc", "desc"] = "asc",
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, object]:
    public: Final = visibility == "public"
    visible: Final = await list_visible_plugins(enabled_only=public, user_api_key_dict=caller)
    needle: Final = query.strip().casefold()
    selected_tag: Final = tag.strip().casefold()
    matched: Final = [
        item
        for item in visible.plugins
        if item.enabled == public and item.security_scan_passed and _matches(item, kind, needle, selected_tag)
    ]
    store: Final = _require_store(uploads)
    counts: Final = (
        await store.download_counts(tuple(item.id for item in matched)) if sort_by == "download_count" else {}
    )
    matched.sort(key=lambda item: item.name)
    matched.sort(key=lambda item: _skill_sort_key(item, sort_by, counts), reverse=sort_order == "desc")
    page: Final = matched[offset : offset + limit]
    page_counts: Final = (
        counts if sort_by == "download_count" else await store.download_counts(tuple(item.id for item in page))
    )
    plugin_ids: Final = tuple(item.id for item in page if PLUGIN_TAG in (item.keywords or ()))
    icons: Final = await market_repository.icon_ids(db, plugin_ids)
    return {
        "skills": tuple(
            {**_skill_response(request, item, page_counts.get(item.id)).model_dump(), "has_icon": item.id in icons}
            for item in page
        ),
        "count": len(matched),
        "next_offset": offset + limit if offset + limit < len(matched) else None,
    }


def _decision(policy: market_repository.PluginPolicy) -> dict[str, object]:
    return {
        "item_id": policy.item_id,
        "revocation_revision": policy.revocation_revision,
        "operation_id": policy.operation_id,
        "can_use": not policy.force_disabled,
        "can_install": policy.can_install,
        **(
            {
                "version": policy.version,
                "source_sha256": policy.source_sha256,
                "updated_at": policy.updated_at,
            }
            if policy.can_install
            else {}
        ),
    }


@router.post("/policies/check")
async def policies(body: PolicyQuery, db: MarketDb) -> dict[str, tuple[dict[str, object], ...]]:
    rows: Final = await market_repository.policies(db, tuple(dict.fromkeys(body.item_ids)))
    return {"items": tuple(map(_decision, rows))}


@router.post("/items/{item_id}/visibility")
async def change_visibility(item_id: PathId, body: VisibilityChange, db: MarketDb) -> dict[str, str]:
    if not await market_repository.set_visibility(
        db, item_id, body.name, body.expected_updated_at, body.visibility == "public"
    ):
        raise HTTPException(409, "Publication target changed")
    return {"visibility": body.visibility}


@router.post("/items/{item_id}/revoke")
async def revoke(item_id: PathId, body: Revocation, db: MarketDb) -> dict[str, object]:
    row: Final = await market_repository.revoke(db, item_id, body.name, body.expected_updated_at, body.operation_id)
    if row is None:
        raise HTTPException(409, "Revocation target changed")
    return _decision(row)


@router.get("/items/{item_id}/media/{slot}")
async def media(
    item_id: PathId,
    slot: MediaSlot,
    sha256: Annotated[str, Query(pattern=r"^[0-9a-f]{64}$")],
    db: MarketDb,
    uploads: PluginUploadRepositoryDep,
) -> Response:
    store: Final = _require_store(uploads)
    rows: Final = await market_repository.policies(db, (item_id,))
    if not rows or not rows[0].can_install or rows[0].source_sha256 != sha256:
        raise HTTPException(404, "Image not available")
    row: Final = rows[0]
    metadata: Final = await store.get_metadata(row.name)
    if metadata is None or metadata.id != row.item_id or not metadata.enabled or metadata.updated_at != row.updated_at:
        raise HTTPException(404, "Image not available")
    archive: Final = verified_archive(await store.get_content(metadata), metadata.manifest_json)
    if archive is None or metadata.source.get("sha256") != sha256:
        raise HTTPException(404, "Image not available")
    image: Final = await asyncio.to_thread(plugin_image, archive, slot)
    if image is None:
        raise HTTPException(404, "Image not available")
    headers: Final = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
    return Response(image, media_type="image/png", headers=headers)

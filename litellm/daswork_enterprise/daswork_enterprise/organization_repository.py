from __future__ import annotations

import json
from typing import TYPE_CHECKING, Protocol

from litellm.proxy._types import LiteLLM_OrganizationTableWithMembers, NewOrganizationResponse
from litellm.repositories.organization_repository import OrganizationRepository

if TYPE_CHECKING:
    from litellm.proxy.utils import PrismaClient


class OrganizationStore(Protocol):
    async def create(
        self,
        organization_id: str | None,
        alias: str,
        budget_id: str,
        models: list[str],
        metadata: dict[str, object] | None,
        actor_id: str,
    ) -> NewOrganizationResponse: ...

    async def find(self, organization_id: str) -> LiteLLM_OrganizationTableWithMembers | None: ...

    async def set_limit(
        self, organization_id: str, max_budget: float | None, actor_id: str
    ) -> LiteLLM_OrganizationTableWithMembers | None: ...


class DasWorkOrganizationRepository:
    def __init__(self, prisma: PrismaClient) -> None:
        self._table = OrganizationRepository(prisma).table

    async def create(
        self,
        organization_id: str | None,
        alias: str,
        budget_id: str,
        models: list[str],
        metadata: dict[str, object] | None,
        actor_id: str,
    ) -> NewOrganizationResponse:
        data: dict[str, object] = {
            "organization_alias": alias,
            "budget_id": budget_id,
            "models": models,
            "created_by": actor_id,
            "updated_by": actor_id,
        }
        if organization_id is not None:
            data["organization_id"] = organization_id
        if metadata is not None:
            data["metadata"] = json.dumps(metadata)
        row = await self._table.create(data=data, include={"litellm_budget_table": True})
        return NewOrganizationResponse.model_validate(row.model_dump())

    async def find(self, organization_id: str) -> LiteLLM_OrganizationTableWithMembers | None:
        row = await self._table.find_unique(
            where={"organization_id": organization_id},
            include={
                "litellm_budget_table": True,
                "members": {"include": {"user": True}},
                "teams": True,
                "object_permission": True,
            },
        )
        return None if row is None else LiteLLM_OrganizationTableWithMembers.model_validate(row.model_dump())

    async def set_limit(
        self, organization_id: str, max_budget: float | None, actor_id: str
    ) -> LiteLLM_OrganizationTableWithMembers | None:
        # A nested write resolves and updates the current budget in the same transaction as the organization.
        row = await self._table.update(
            where={"organization_id": organization_id},
            data={
                "updated_by": actor_id,
                "litellm_budget_table": {"update": {"max_budget": max_budget, "updated_by": actor_id}},
            },
            include={"litellm_budget_table": True, "members": True, "teams": True},
        )
        return None if row is None else LiteLLM_OrganizationTableWithMembers.model_validate(row.model_dump())

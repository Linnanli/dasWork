import math
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from daswork_enterprise.organization_repository import DasWorkOrganizationRepository, OrganizationStore
from litellm.proxy._types import (
    CommonProxyErrors,
    LitellmUserRoles,
    LiteLLM_OrganizationTableUpdate,
    LiteLLM_OrganizationTableWithMembers,
    NewOrganizationRequest,
    NewOrganizationResponse,
    UserAPIKeyAuth,
)
from litellm.proxy.auth.auth_checks import can_user_call_model
from litellm.proxy.auth.user_api_key_auth import user_api_key_auth
from litellm.proxy.common_utils.cache_invalidation_pubsub import evict_and_broadcast
from litellm.proxy.deps.database import DatabaseDep
from litellm.proxy.management_endpoints.organization_endpoints import verify_org_access
from litellm.redis.stores.auth_cache import AuthObject
from litellm.repositories.user_repository import UserRepository


router = APIRouter(tags=["organization management"])
Actor = Annotated[UserAPIKeyAuth, Depends(user_api_key_auth)]


async def get_organization_store(database: DatabaseDep) -> OrganizationStore | None:
    return None if database is None else DasWorkOrganizationRepository(database.prisma)


OrganizationStoreDep = Annotated[OrganizationStore | None, Depends(get_organization_store)]


@router.post("/organization/new", response_model=NewOrganizationResponse)
async def new_organization(
    data: NewOrganizationRequest, actor: Actor, store: OrganizationStoreDep, database: DatabaseDep
) -> NewOrganizationResponse:
    from litellm.proxy.proxy_server import litellm_proxy_admin_name, llm_router

    if store is None or database is None:
        raise HTTPException(500, {"error": CommonProxyErrors.db_not_connected_error.value})
    if actor.user_role != LitellmUserRoles.PROXY_ADMIN:
        raise HTTPException(401, {"error": f"Only admins can create orgs. Your role is = {actor.user_role}"})
    if llm_router is None:
        raise HTTPException(500, {"error": CommonProxyErrors.no_llm_router.value})
    if not data.budget_id:
        raise HTTPException(400, {"error": "An existing budget_id is required"})
    if data.model_fields_set - {"organization_id", "organization_alias", "budget_id", "models", "metadata"}:
        raise HTTPException(400, {"error": "Organization creation accepts an existing budget and organization attributes only"})
    if actor.models:
        if not data.models:
            raise HTTPException(400, {"error": "User not allowed to give access to all models. Select models you want org to have access to."})
        user = await UserRepository(database.prisma).find_by_id(actor.user_id) if actor.user_id is not None else None
        for model in data.models:
            await can_user_call_model(model, llm_router=llm_router, user_object=user)
    return await store.create(
        data.organization_id, data.organization_alias, data.budget_id, data.models, data.metadata,
        actor.user_id or litellm_proxy_admin_name,
    )


@router.get("/organization/info", response_model=LiteLLM_OrganizationTableWithMembers)
async def info_organization(
    organization_id: str, actor: Actor, store: OrganizationStoreDep, database: DatabaseDep
) -> LiteLLM_OrganizationTableWithMembers:
    if store is None or database is None:
        raise HTTPException(500, {"error": "No db connected"})
    await verify_org_access(organization_id, actor, database.prisma)
    row = await store.find(organization_id)
    if row is None:
        raise HTTPException(404, {"error": "Organization not found"})
    return row


@router.patch("/organization/update", response_model=LiteLLM_OrganizationTableWithMembers)
async def update_organization(
    data: LiteLLM_OrganizationTableUpdate, actor: Actor, store: OrganizationStoreDep, database: DatabaseDep
) -> LiteLLM_OrganizationTableWithMembers:
    from litellm.proxy.proxy_server import user_api_key_cache

    if store is None or database is None:
        raise HTTPException(500, {"error": CommonProxyErrors.db_not_connected_error.value})
    if actor.user_id is None:
        raise HTTPException(400, {"error": "Cannot associate a user_id to this action. Check `/key/info` to validate if 'user_id' is set."})
    if "max_budget" not in data.model_fields_set:
        raise HTTPException(400, {"error": "max_budget is required"})
    if data.max_budget is not None and (not math.isfinite(data.max_budget) or data.max_budget < 0):
        raise HTTPException(400, {"error": "max_budget must be null or a non-negative finite number"})
    if data.organization_id is None:
        raise HTTPException(400, {"error": "organization_id is required"})
    await verify_org_access(data.organization_id, actor, database.prisma)
    if data.model_fields_set - {"organization_id", "max_budget"}:
        raise HTTPException(400, {"error": "Organization budget adjustment accepts organization_id and max_budget only"})

    row = await store.set_limit(data.organization_id, data.max_budget, actor.user_id)
    if row is None:
        raise ValueError("The authorized organization no longer exists")

    org_id = row.organization_id
    await evict_and_broadcast(
        (AuthObject.org(org_id).key, AuthObject.org_with_budget(org_id).key, AuthObject.org_with_budget_last_known(org_id).key),
        user_api_key_cache,
    )
    return row

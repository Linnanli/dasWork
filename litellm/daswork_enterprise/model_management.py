import re
from collections.abc import Mapping, Sequence
from datetime import date
from typing import Annotated, Final, TypeVar

from fastapi import Depends, FastAPI
from pydantic import AfterValidator, BaseModel, ConfigDict, field_validator
from typing_extensions import ReadOnly

from litellm.proxy._types import UserAPIKeyAuth
from litellm.proxy.auth.user_api_key_auth import user_api_key_auth
from litellm.proxy.management_endpoints import model_management_endpoints as native_models
from litellm.types.proxy.management_endpoints.model_management_endpoints import PatchModelRequest
from litellm.types.router import Deployment, ModelInfo, updateDeployment
from litellm.types.utils import OffPeakPricing


class _ManagedOffPeakPricing(OffPeakPricing, total=False):
    off_peak_dates: ReadOnly[Sequence[str]]


class ManagedModelInfo(BaseModel):
    model_config = ConfigDict(extra="allow", frozen=True)
    off_peak_pricing: _ManagedOffPeakPricing | None = None
    organization_id: str | None = None

    @field_validator("off_peak_pricing")
    @classmethod
    def _validate_dates(cls, pricing: _ManagedOffPeakPricing | None) -> _ManagedOffPeakPricing | None:
        if pricing is None or "off_peak_dates" not in pricing:
            return pricing
        dates: Final = pricing["off_peak_dates"]
        if pricing.get("weekday_timezone") not in {"UTC", "Asia/Shanghai"}:
            raise ValueError("off_peak_dates requires weekday_timezone UTC or Asia/Shanghai")
        if not 1 <= len(dates) <= 366 or len(set(dates)) != len(dates):
            raise ValueError("off_peak_dates requires 1 to 366 unique dates")
        for day in dates:
            if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", day) is None:
                raise ValueError("off_peak_dates requires YYYY-MM-DD")
            date.fromisoformat(day)
        return pricing


class _ManagedUpdateInfo(BaseModel):
    model_config = ConfigDict(frozen=True)
    model_info: ManagedModelInfo


def _managed_fields(info: ModelInfo) -> Mapping[str, object]:
    extras: Final[Mapping[str, object]] = info.model_extra or {}
    return {field: extras[field] for field in ManagedModelInfo.model_fields if field in extras}


def _validate_create(model: Deployment) -> Deployment:
    fields: Final = _managed_fields(model.model_info)
    if not fields:
        return model
    validated: Final = ManagedModelInfo.model_validate(fields)
    return model.model_copy(
        update={"model_info": model.model_info.model_copy(update=validated.model_dump(exclude_unset=True))}
    )


_ModelUpdate = TypeVar("_ModelUpdate", bound=updateDeployment)  # rebind-ok: TypeVar declarations cannot be annotated.


def _validate_update(model: _ModelUpdate) -> _ModelUpdate:
    if model.model_info is None:
        return model
    fields: Final = _managed_fields(model.model_info)
    if not fields:
        return model
    validated: Final = _ManagedUpdateInfo.model_validate({"model_info": fields}).model_info
    return model.model_copy(
        update={"model_info": model.model_info.model_copy(update=validated.model_dump(exclude_unset=True))}
    )


def create_model_write_app(native: FastAPI) -> FastAPI:
    """Validate product configuration at the write boundary and reuse native model operations."""
    app: Final = FastAPI(openapi_url=None, middleware=native.user_middleware, root_path=native.root_path)
    app.exception_handlers.update(native.exception_handlers)
    app.state = native.state
    app.dependency_overrides = native.dependency_overrides

    async def create(
        deployment: Annotated[Deployment, AfterValidator(_validate_create)],
        identity: Annotated[UserAPIKeyAuth, Depends(user_api_key_auth)],
    ) -> object:
        return await native_models.add_new_model(deployment, identity)

    async def patch(
        model_id: str,
        deployment: Annotated[PatchModelRequest, AfterValidator(_validate_update)],
        identity: Annotated[UserAPIKeyAuth, Depends(user_api_key_auth)],
    ) -> object:
        return await native_models.patch_model(model_id, deployment, identity)

    async def update(
        deployment: Annotated[updateDeployment, AfterValidator(_validate_update)],
        identity: Annotated[UserAPIKeyAuth, Depends(user_api_key_auth)],
    ) -> object:
        return await native_models.update_model(deployment, identity)

    app.add_api_route("/model/new", create, methods=["POST"], response_model=None)
    app.add_api_route("/model/{model_id}/update", patch, methods=["PATCH"], response_model=None)
    app.add_api_route("/model/update", update, methods=["POST"], response_model=None)
    return app

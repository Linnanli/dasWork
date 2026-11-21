from collections.abc import Iterator, Mapping, Sequence
from copy import deepcopy
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from decimal import Decimal
from itertools import groupby, islice
from typing import Final

from pydantic import BaseModel, ConfigDict, TypeAdapter, ValidationError

from litellm import Router
from litellm.cost_calculator import (
    _apply_cost_discount,  # pyright: ignore[reportPrivateUsage]  # use the same configured discount as native billing
    _apply_cost_margin,  # pyright: ignore[reportPrivateUsage]  # use the same configured margin as native billing
)
from litellm.exceptions import BadRequestError
from litellm.litellm_core_utils.core_helpers import as_str_mapping
from litellm.litellm_core_utils.get_llm_provider_logic import declared_authenticating_provider, get_llm_provider
from litellm.litellm_core_utils.llm_cost_calc.utils import generic_cost_per_token
from litellm.litellm_core_utils.routing_common_utils import provider_for_generic_call
from litellm.router_api import RouterRegistry
from litellm.types.responses.main import DecodedResponseId
from litellm.types.router import Deployment as RouterDeployment
from litellm.types.router import DeploymentTypedDict
from litellm.types.utils import LlmProviders, ModelInfo, Usage
from litellm.utils import (
    get_deployment_order,
    token_counter,  # pyright: ignore[reportUnknownVariableType]  # only the typed text/count interface is used
)

from .contracts import SHANGHAI, PublicError


class CandidateIdentity(BaseModel):
    model_config = ConfigDict(frozen=True)
    id: str | None = None


class DeploymentNotFound(PublicError):
    def __init__(self) -> None:
        super().__init__(404, "model_not_found")


_CANDIDATE: Final[TypeAdapter[CandidateIdentity | None]] = TypeAdapter(CandidateIdentity | None)
_DEPLOYMENT_GUARDRAILS: Final = TypeAdapter(tuple[object, ...])


@dataclass(frozen=True, slots=True)
class ResponseUsage:
    usage: Usage
    service_tier: str | None = None
    billable: bool = True
    web_search_cost: Decimal = Decimal(0)


@dataclass(frozen=True, slots=True)
class ResponseCacheRecord:
    key: str | None
    hit: bool


@dataclass(frozen=True, slots=True)
class Deployment:
    router: Router
    model_id: str
    model_name: str
    provider_model: str
    provider: str
    pricing: ModelInfo
    configured_model: str | None = None
    order: int | None = None
    post_call_guardrails: tuple[object, ...] = ()

    def for_settlement(self) -> "Deployment":
        from litellm.proxy import proxy_server

        router: Final = proxy_server.llm_router
        if router is None or self.configured_model is None:
            return self
        registry: Final = router.registry()
        version: Final = registry.version
        try:
            current: Final = registry.deployment(self.model_id)
        except ValidationError:
            return self
        if current is None or current.litellm_params.model != self.configured_model:
            return self
        params: Final = current.litellm_params
        authenticating_provider: Final = declared_authenticating_provider(params.model, params.custom_llm_provider)
        try:
            model, provider = (
                get_llm_provider(params.model, litellm_params=params)[:2]
                if authenticating_provider is None
                else (params.model.removeprefix(f"{authenticating_provider}/"), authenticating_provider)
            )
        except BadRequestError:
            return self
        if (model, provider) != (self.provider_model, self.provider):
            return self
        pricing: Final = registry.deployment_model_info(self.model_id, params.model)
        if pricing is None or registry.version != version:
            return self
        return replace(self, pricing=pricing)

    def _pricing_at(self, instant: datetime) -> ModelInfo:
        schedule: Final = self.pricing.get("off_peak_pricing")
        if schedule is None:
            return self.pricing
        managed_schedule: Final[Mapping[str, object]] = schedule
        dates: Final = managed_schedule.get("off_peak_dates")
        if not isinstance(dates, Sequence) or isinstance(dates, (str, bytes)):
            return self.pricing
        zone: Final = schedule.get("weekday_timezone")
        if zone not in ("UTC", "Asia/Shanghai"):
            return self.pricing
        calendar: Final = SHANGHAI if zone == "Asia/Shanghai" else UTC
        reference: Final = instant if instant.tzinfo is not None else instant.replace(tzinfo=UTC)
        if reference.astimezone(calendar).date().isoformat() not in dates:
            return self.pricing
        # The native calculator already treats equal endpoints as a full-day window.
        return {**self.pricing, "off_peak_pricing": {**schedule, "hours_utc": "00:00-00:00"}}

    def cost(self, usage: Usage, instant: datetime, *, service_tier: str | None = None) -> Decimal:
        inputs, outputs = generic_cost_per_token(
            self.provider_model,
            usage,
            self.provider,
            service_tier=service_tier,
            model_info=self._pricing_at(instant),
            current_time=instant,
        )
        return Decimal(format(inputs + outputs, ".15g"))

    def settlement_cost(self, measured: ResponseUsage, instant: datetime) -> Decimal:
        initial: Final = (
            self.cost(measured.usage, instant, service_tier=measured.service_tier) + measured.web_search_cost
        )
        if not initial.is_finite():
            return initial
        original: Final = float(initial)
        discounted, _, _ = _apply_cost_discount(original, self.provider, self.provider_model)
        adjusted, _, _, _ = _apply_cost_margin(discounted, self.provider)
        return initial if adjusted == original else Decimal(format(adjusted, ".15g"))

    def estimate(self, request: str, completion: int | None, instant: datetime) -> Decimal:
        prompt: Final = token_counter(model=self.provider_model, text=request)
        output: Final = completion if completion is not None else self.pricing.get("max_output_tokens") or 4096
        usage: Final = Usage(prompt_tokens=prompt, completion_tokens=output, total_tokens=prompt + output)
        return self.cost(usage, instant)


@dataclass(frozen=True, slots=True)
class DeploymentPlan:
    primary: Deployment
    candidates: tuple[Deployment, ...]
    registry_version: int

    def tiers(self) -> Iterator[tuple[Deployment, ...]]:
        if self.primary.order is None:
            yield (self.primary,)
            return

        def order(candidate: Deployment) -> int:
            return candidate.order or 0

        ordered: Final = sorted((candidate for candidate in self.candidates if candidate.order is not None), key=order)
        for _, candidates in groupby(ordered, key=order):
            yield tuple(candidates)


def active_router() -> Router:
    from litellm.proxy import proxy_server

    router: Final = proxy_server.llm_router
    if router is None:
        raise PublicError(503, "model_router_unavailable")
    return router


@dataclass(frozen=True, slots=True)
class AuditModel:
    model: str
    configured_model: str
    model_id: str
    provider: str


def shared_count_audit_model() -> AuditModel | None:
    from litellm.proxy import proxy_server

    router: Final = proxy_server.llm_router
    if router is None:
        return None
    rows: Final = tuple(islice(router.registry().deployments(source="config"), 2))
    if len(rows) != 1:
        return None
    row: Final = rows[0]
    model: Final = row.get("model_name")
    if not isinstance(model, str):
        return None
    attribution: Final = _audit_deployment(row, model, None, None)
    return attribution if attribution is not None and attribution.provider == LlmProviders.OPENAI.value else None


def responses_audit_model(model: str | None, organization_id: str | None, team_id: str | None) -> AuditModel | None:
    from litellm.proxy import proxy_server

    router: Final = proxy_server.llm_router
    if not model or "*" in model or router is None:
        return None
    deployments: Final = router.registry().deployments(model, source="all", team_id=team_id)
    if len(deployments) != 1:
        return None
    return _audit_deployment(deployments[0], model, organization_id, team_id)


def _audit_deployment(
    row: Mapping[str, object], model: str, organization_id: str | None, team_id: str | None
) -> AuditModel | None:
    info: Final = as_str_mapping(row.get("model_info"))
    params: Final = as_str_mapping(row.get("litellm_params"))
    if not model or "*" in model or info is None or params is None or row.get("blocked"):
        return None
    if (
        info.get("blocked")
        or info.get("discoverable") is False
        or info.get("team_id") not in (None, team_id)
        or info.get("organization_id") not in (None, organization_id)
        or info.get("access_groups")
        or info.get("access_windows")
    ):
        return None
    model_id: Final = info.get("id")
    configured_model: Final = params.get("model")
    if not isinstance(model_id, str) or not model_id or not isinstance(configured_model, str) or not configured_model:
        return None
    return AuditModel(model, configured_model, model_id, provider_for_generic_call(params) or "")


@dataclass(frozen=True, slots=True)
class AuthorizedDeployment:
    model_id: str
    deployment: RouterDeployment
    provider_model: str
    provider: str
    order: int | None


def resolve_deployments(
    organization_id: str, team_id: str, model: str, origin: DecodedResponseId | None = None, *, ordered: bool = False
) -> DeploymentPlan:
    return resolve_deployment_plan(active_router(), organization_id, team_id, model, origin, ordered=ordered)


def resolve_deployment_plan(
    router: Router,
    organization_id: str,
    team_id: str,
    model: str,
    origin: DecodedResponseId | None = None,
    *,
    ordered: bool = False,
) -> DeploymentPlan:
    registry: Final = router.registry()
    version: Final = registry.version
    admitted: Final = matching_deployments(registry, organization_id, team_id, model, origin)
    if ordered and origin is None:
        deployments: Final = tuple(priced_deployment(registry, router, candidate, model) for candidate in admitted)
        primary: Final = min(deployments, key=lambda candidate: (candidate.order is None, candidate.order or 0))
        return DeploymentPlan(primary, deployments, version)
    pinned: Final = priced_deployment(registry, router, next(admitted), model)
    return DeploymentPlan(pinned, (pinned,), version)


def matching_deployments(
    registry: RouterRegistry,
    organization_id: str | None,
    team_id: str | None,
    model: str,
    origin: DecodedResponseId | None,
) -> Iterator[AuthorizedDeployment]:
    candidates: Final = registry.deployments(model, source="all", team_id=team_id)
    origin_model: Final = origin.get("model_id") if origin is not None else None
    origin_provider: Final = origin.get("custom_llm_provider") if origin is not None else None
    matched: Final = (
        resolve_candidate(registry, candidate, organization_id, team_id, origin_model, origin_provider)
        for candidate in candidates
    )
    admitted: Final = (candidate for candidate in matched if candidate is not None)
    first: Final = next(admitted, None)
    if first is not None:
        yield first
        yield from admitted
        return
    if origin_model not in {None, "", "None"} or origin_provider not in {None, "", "None"}:
        raise PublicError(403, "previous_response_deployment_not_allowed", "permission_error")
    if candidates or registry.deployments(model, source="named"):
        raise PublicError(403, "model_not_allowed")
    raise DeploymentNotFound


def resolve_candidate(
    registry: RouterRegistry,
    candidate: DeploymentTypedDict,
    organization_id: str | None,
    team_id: str | None,
    origin_model: str | None,
    origin_provider: str | None,
) -> AuthorizedDeployment | None:
    identity: Final = _CANDIDATE.validate_python(candidate.get("model_info"))  # pyright: ignore[reportUnknownMemberType]  # legacy router dictionary is validated here
    if identity is None or identity.id is None or origin_model not in {None, "", "None", identity.id}:
        return None
    deployment: Final = registry.deployment(identity.id)
    if deployment is None or deployment.blocked or deployment.model_info.blocked:
        return None
    info: Final = deployment.model_info
    assigned_organization: Final[object] = (info.model_extra or {}).get("organization_id")
    if team_id is not None and (
        assigned_organization not in (None, organization_id) or info.team_id not in {None, team_id}
    ):
        return None
    provider_model, provider, _, _ = get_llm_provider(
        deployment.litellm_params.model, litellm_params=deployment.litellm_params
    )
    if origin_provider not in {None, "", "None", provider} and origin_provider != provider_for_generic_call(
        {
            "model": deployment.litellm_params.model,
            "custom_llm_provider": deployment.litellm_params.custom_llm_provider,
        }
    ):
        return None
    return AuthorizedDeployment(identity.id, deployment, provider_model, provider, get_deployment_order(candidate))


def priced_deployment(
    registry: RouterRegistry, router: Router, candidate: AuthorizedDeployment, model: str
) -> Deployment:
    configured_model: Final = candidate.deployment.litellm_params.model
    price: Final = registry.deployment_model_info(candidate.model_id, configured_model)
    if price is None:
        raise PublicError(503, "model_pricing_unavailable")
    configured_guardrails: Final[object] = (candidate.deployment.litellm_params.model_extra or {}).get("guardrails")
    guardrails: Final = (
        _DEPLOYMENT_GUARDRAILS.validate_python(configured_guardrails)
        if isinstance(configured_guardrails, list)
        else (configured_guardrails,)
        if configured_guardrails
        else ()
    )
    return Deployment(
        router,
        candidate.model_id,
        model,
        candidate.provider_model,
        candidate.provider,
        price,
        configured_model,
        candidate.order,
        deepcopy(guardrails),
    )

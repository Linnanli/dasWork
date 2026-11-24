from collections.abc import Mapping
from datetime import UTC, datetime
from decimal import Decimal
from re import compile as compile_regex
from typing import Annotated, Final, Literal, TypeAlias
from zoneinfo import ZoneInfo

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    StringConstraints,
    field_validator,
    model_validator,
)

RESPONSES_PATHS: Final = frozenset({"/responses", "/v1/responses"})
SESSION_CONTRACT: Final = "LITELLM_SESSION_V1"
ADMISSION_CONTRACT: Final = "LITELLM_SESSION_ADMISSION_V1"
_ADMISSION_TIMESTAMP: Final = compile_regex(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,9})?Z")
SHANGHAI: Final = ZoneInfo("Asia/Shanghai")
Money: TypeAlias = Annotated[Decimal, Field(ge=0, max_digits=30, decimal_places=18, allow_inf_nan=False)]
Identifier: TypeAlias = Annotated[str, StringConstraints(min_length=1, max_length=256)]
Fingerprint: TypeAlias = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
KeyRPM: TypeAlias = Annotated[int, Field(ge=0, le=2**63 - 1)]
KeyTPM: TypeAlias = Annotated[int, Field(ge=0, le=2**63 - 1)]
KeyParallelLimit: TypeAlias = Annotated[int, Field(ge=-(2**31), le=2**31 - 1)]
KEY_RATE_LIMIT_FIELDS: Final = ("rpm_limit", "tpm_limit", "max_parallel_requests")
TEAM_RATE_LIMIT_FIELDS: Final = ("rpm_limit", "tpm_limit")
JsonObject: TypeAlias = Mapping[str, JsonValue]


class Contract(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class PublicError(Exception):
    def __init__(self, status: int, message: str, category: str | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.category = category or message


class BudgetExceededError(PublicError):
    def __init__(self, message: str = "budget_exceeded") -> None:
        super().__init__(422, message, "budget_exceeded")


class BudgetNew(Contract):
    budget_id: Identifier
    max_budget: Money | None
    budget_duration: Literal["1mo"]
    budget_reset_at: AwareDatetime


class BudgetLookup(Contract):
    budgets: Annotated[tuple[Identifier, ...], Field(min_length=1, max_length=100)]


class OrganizationNew(Contract):
    organization_id: Identifier
    organization_alias: Identifier
    budget_id: Identifier


class OrganizationUpdate(Contract):
    organization_id: Identifier
    max_budget: Money


class TagNew(Contract):
    name: Identifier
    budget_id: Identifier


class DepartmentTag(TagNew):
    organization_id: Identifier


class TagLookup(Contract):
    names: Annotated[tuple[Identifier, ...], Field(min_length=1, max_length=100)]


class TagUpdate(Contract):
    name: Identifier
    max_budget: Money | None


class UserNew(Contract):
    user_id: Identifier
    max_budget: Money | None
    budget_duration: Literal["1mo"]
    user_role: Literal["internal_user"]
    auto_create_key: Literal[False] = False
    send_invite_email: Literal[False] = False


class UserUpdate(Contract):
    user_id: Identifier
    max_budget: Money | None


class TeamNew(Contract):
    team_id: Identifier
    team_alias: Identifier
    organization_id: Identifier
    models: tuple[Identifier, ...] = ()
    blocked: bool = False


class TeamUpdate(Contract):
    team_id: Identifier
    blocked: bool | None = None
    models: tuple[Identifier, ...] | None = None
    rpm_limit: KeyRPM | None = None
    tpm_limit: KeyTPM | None = None


class Member(Contract):
    user_id: Identifier
    role: Literal["user"]


class MemberAdd(Contract):
    team_id: Identifier
    member: Member
    allowed_models: tuple[Identifier, ...] = ()


class MemberIdentity(Contract):
    team_id: Identifier
    user_id: Identifier


class MemberDeleteNotFound(PublicError):
    def __init__(self, message: str) -> None:
        super().__init__(400, message)


class MemberUpdate(MemberIdentity):
    allowed_models: tuple[Identifier, ...] = ()


class SessionMetadata(Contract):
    dw_contract: Literal["LITELLM_SESSION_V1"]
    dw_session_ref: Identifier
    dw_organization_version: int
    dw_policy_epoch: int
    tags: Annotated[tuple[Identifier, ...], Field(min_length=1, max_length=128)]


class KeyLimits(Contract):
    rpm_limit: KeyRPM | None = None
    tpm_limit: KeyTPM | None = None
    max_parallel_requests: KeyParallelLimit | None = None


class KeyPolicy(KeyLimits):
    team_id: Identifier
    organization_id: Identifier
    models: tuple[Literal["all-team-models"]]
    allowed_routes: tuple[str, str]
    blocked: bool
    tags: tuple[Identifier, ...]
    metadata: SessionMetadata

    @model_validator(mode="after")
    def check_policy(self) -> "KeyPolicy":
        if (
            self.tags != self.metadata.tags
            or len(set(self.tags)) != len(self.tags)
            or frozenset(self.allowed_routes) != RESPONSES_PATHS
            or self.models != ("all-team-models",)
        ):
            raise ValueError("invalid session policy")
        return self


class KeyNew(KeyPolicy):
    key_alias: Annotated[str, StringConstraints(pattern=r"^dw-session-[A-Za-z0-9_-]{1,160}$")]
    user_id: Identifier
    duration: Annotated[str, StringConstraints(pattern=r"^[1-9]\d{0,8}s$")] = "86400s"
    auto_rotate: Literal[False] = False
    send_invite_email: Literal[False] = False


class KeyUpdate(KeyPolicy):
    key: Fingerprint


class KeyLimitUpdate(KeyLimits):
    key: Fingerprint

    @model_validator(mode="after")
    def require_limit(self) -> "KeyLimitUpdate":
        if self.model_fields_set.isdisjoint(KEY_RATE_LIMIT_FIELDS):
            raise ValueError("at least one key limit is required")
        return self


class KeyAliasConflict(PublicError):
    def __init__(self) -> None:
        super().__init__(400, "key_alias_already_exists", "bad_request_error")


class KeyUpdateNotFound(PublicError):
    def __init__(self) -> None:
        super().__init__(404, "record_not_found", "not_found_error")


class AdmissionData(Contract):
    contract: Literal["LITELLM_SESSION_ADMISSION_V1"]
    requestId: str
    checkedAt: AwareDatetime

    @field_validator("checkedAt", mode="before")
    @classmethod
    def require_utc_z(cls, value: object) -> str:
        if not isinstance(value, str) or _ADMISSION_TIMESTAMP.fullmatch(value) is None:
            raise ValueError("invalid hook timestamp")
        return value


class AdmissionReply(Contract):
    code: Literal[200]
    msg: str
    data: AdmissionData


def month_start(when: datetime) -> datetime:
    return when.astimezone(SHANGHAI).replace(day=1, hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)


def next_month(when: datetime) -> datetime:
    first: Final = month_start(when).astimezone(SHANGHAI)
    return first.replace(year=first.year + first.month // 12, month=first.month % 12 + 1).astimezone(UTC)

from collections.abc import AsyncGenerator, Mapping, Sequence
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from typing import TYPE_CHECKING, Final, NoReturn

from prisma.engine import utils as prisma_engine_utils
from prisma.errors import PrismaError, UniqueViolationError
from prisma.http_abstract import AbstractResponse
from pydantic import JsonValue, TypeAdapter, ValidationError

from litellm.proxy.management_helpers.key_settings_audit import with_settings_updated_at
from litellm.repositories.budget_repository import BudgetRepository
from litellm.repositories.organization_repository import OrganizationRepository
from litellm.repositories.table_repositories import TagRepository
from litellm.repositories.team_repository import TeamRepository
from litellm.repositories.user_repository import UserRepository
from litellm.repositories.verification_token_repository import VerificationTokenRepository

from .contracts import JsonObject, KeyAliasConflict, KeyUpdateNotFound, PublicError

_JSON_OBJECT: Final = TypeAdapter(dict[str, JsonValue])
_JSON_OBJECTS: Final = TypeAdapter(tuple[dict[str, JsonValue], ...])


if TYPE_CHECKING:
    from prisma import Prisma
    from prisma.models import (
        LiteLLM_BudgetTable,
        LiteLLM_OrganizationTable,
        LiteLLM_TagTable,
        LiteLLM_TeamTable,
        LiteLLM_UserTable,
    )
    from prisma.types import (
        LiteLLM_BudgetTableCreateInput,
        LiteLLM_OrganizationTableCreateInput,
        LiteLLM_TeamTableCreateInput,
        LiteLLM_UserTableCreateInput,
        LiteLLM_VerificationTokenCreateInput,
    )

    from litellm.proxy.db.prisma_client import PrismaWrapper


_NATIVE_ERROR_PARSER: Final = prisma_engine_utils.handle_response_errors


def _normalize_disconnect_error(error: JsonObject) -> JsonObject:
    detail: Final = error.get("user_facing_error")
    if isinstance(detail, dict) and detail.get("error_code") == "P1017" and "meta" in detail and detail["meta"] is None:
        return {**error, "user_facing_error": {**detail, "meta": {}}}
    return error


def _parse_prisma_errors(response: AbstractResponse[object], data: object) -> NoReturn:
    try:
        errors: Final = _JSON_OBJECTS.validate_python(data)
    except ValidationError:
        _NATIVE_ERROR_PARSER(response, data)
    _NATIVE_ERROR_PARSER(response, tuple(_normalize_disconnect_error(error) for error in errors))


def install_prisma_error_parser() -> None:
    # Prisma Client Python 0.11.0 dereferences null metadata on PostgreSQL disconnects.
    # Keep the native parser and remove this adapter once the locked client handles P1017 with null metadata.
    prisma_engine_utils.handle_response_errors = _parse_prisma_errors


def _unique_violation_target(error: UniqueViolationError) -> JsonValue | None:
    try:
        return _JSON_OBJECT.validate_python(error.meta).get("target")  # pyright: ignore[reportAny]  # Prisma exposes untyped constraint metadata
    except ValidationError:
        return None


class Database:
    def __init__(self, writer: "PrismaWrapper | Prisma") -> None:
        self.db = writer

    @asynccontextmanager
    async def transaction(self) -> AsyncGenerator["Database"]:
        manager: Final[AbstractAsyncContextManager[Prisma]] = self.db.tx()  # pyright: ignore[reportAny]  # the writer forwards tx through __getattr__
        async with manager as tx:
            await tx.execute_raw("SET TRANSACTION ISOLATION LEVEL READ COMMITTED")
            yield Database(tx)

    async def create_verification_token(self, data: "LiteLLM_VerificationTokenCreateInput") -> None:
        try:
            await VerificationTokenRepository(self).table.create(data=data)
        except UniqueViolationError as error:
            if _unique_violation_target(error) in ("(key_alias)", ["key_alias"], "daswork_session_alias"):
                raise KeyAliasConflict() from error
            raise

    async def create_budget(self, data: "LiteLLM_BudgetTableCreateInput") -> "LiteLLM_BudgetTable":
        try:
            return await BudgetRepository(self).table.create(data=data)
        except UniqueViolationError as error:
            if _unique_violation_target(error) in ("(budget_id)", ["budget_id"]):
                raise PublicError(400, "budget_already_exists") from error
            raise PrismaError("budget creation constraint failed") from error

    async def find_budgets(self, budget_ids: Sequence[str]) -> Sequence["LiteLLM_BudgetTable"]:
        return await BudgetRepository(self).table.find_many(where={"budget_id": {"in": list(budget_ids)}})

    async def create_organization(self, data: "LiteLLM_OrganizationTableCreateInput") -> "LiteLLM_OrganizationTable":
        try:
            return await OrganizationRepository(self).table.create(data=data)
        except UniqueViolationError as error:
            raise PrismaError("organization creation constraint failed") from error

    async def create_tag(self, name: str, budget_id: str) -> "LiteLLM_TagTable":
        try:
            return await TagRepository(self).table.create(data={"tag_name": name, "budget_id": budget_id, "models": []})
        except UniqueViolationError as error:
            raise PrismaError("tag creation constraint failed") from error

    async def create_user(self, data: "LiteLLM_UserTableCreateInput") -> "LiteLLM_UserTable":
        try:
            return await UserRepository(self).table.create(data=data)
        except UniqueViolationError as error:
            raise PrismaError("user creation constraint failed") from error

    async def update_user_limit(self, user_id: str, amount: float | None) -> "LiteLLM_UserTable":
        try:
            row: Final = await UserRepository(self).table.update(
                where={"user_id": user_id}, data={"max_budget": amount}
            )
        except UniqueViolationError as error:
            raise PrismaError("user limit constraint failed") from error
        if row is None:
            raise PublicError(404, "record_not_found")
        return row

    async def create_team(self, data: "LiteLLM_TeamTableCreateInput") -> "LiteLLM_TeamTable":
        try:
            return await TeamRepository(self).table.create(data=data)
        except UniqueViolationError as error:
            raise PrismaError("team creation constraint failed") from error

    async def update_organization_limit(self, organization_id: str, amount: float) -> "LiteLLM_BudgetTable":
        async with self.transaction() as db:
            # Hold the budget link stable while the repository updates its target.
            organization: Final = await db.one(
                'SELECT budget_id FROM "LiteLLM_OrganizationTable" WHERE organization_id=$1 FOR SHARE',
                (organization_id,),
            )
            return await db._update_bound_budget_limit(organization, amount)

    async def update_tag_limit(self, name: str, amount: float | None) -> "LiteLLM_BudgetTable":
        async with self.transaction() as db:
            tag: Final = await db.one(
                'SELECT budget_id FROM "LiteLLM_TagTable" WHERE tag_name=$1 AND budget_id IS NOT NULL FOR SHARE',
                (name,),
            )
            return await db._update_bound_budget_limit(tag, amount)

    async def _update_bound_budget_limit(self, binding: JsonObject, amount: float | None) -> "LiteLLM_BudgetTable":
        budget_id: Final = binding["budget_id"]
        if not isinstance(budget_id, str):
            raise PublicError(503, "invalid_stored_record")
        try:
            record: Final = await BudgetRepository(self).table.update(
                where={"budget_id": budget_id}, data={"max_budget": amount}
            )
        except UniqueViolationError as error:
            raise PrismaError("budget limit constraint failed") from error
        if record is None:
            raise PublicError(404, "record_not_found")
        return record

    async def update_verification_token(self, token: str, data: Mapping[str, object]) -> JsonObject:
        updated: Final = await VerificationTokenRepository(self).table.update(
            where={"token": token}, data=with_settings_updated_at(data)
        )
        if updated is None:
            raise KeyUpdateNotFound()
        return {
            "key": updated.token,
            "rpm_limit": updated.rpm_limit,
            "tpm_limit": updated.tpm_limit,
            "max_parallel_requests": updated.max_parallel_requests,
        }

    async def rows(self, statement: str, parameters: Sequence[object] = ()) -> tuple[JsonObject, ...]:
        raw: Final[object] = await self.db.query_raw(statement, *parameters)  # pyright: ignore[reportAny, reportArgumentType]  # internal SQL is trusted and Prisma forwards raw responses dynamically
        return _JSON_OBJECTS.validate_python(raw)

    async def one(self, statement: str, parameters: Sequence[object] = ()) -> JsonObject:
        records: Final = await self.rows(statement, parameters)
        if not records:
            raise PublicError(404, "record_not_found")
        return records[0]

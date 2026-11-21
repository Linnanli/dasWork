from collections.abc import AsyncGenerator, Callable, Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Final

from prisma import Json
from prisma.types import (
    LiteLLM_BudgetTableCreateInput,
    LiteLLM_OrganizationTableCreateInput,
    LiteLLM_TeamTableCreateInput,
    LiteLLM_UserTableCreateInput,
    LiteLLM_VerificationTokenCreateInput,
)
from pydantic import JsonValue, TypeAdapter

from litellm.constants import LITELLM_PROXY_ADMIN_NAME, LITELLM_PROXY_MASTER_KEY_ALIAS
from litellm.models.verification_token import LiteLLM_VerificationToken
from litellm.proxy._types import LiteLLM_Reserved_Metadata_Fields
from litellm.proxy.management_helpers.access_group_team_sync import TEAM_ADVISORY_LOCK_SQL

from .contracts import (
    SESSION_CONTRACT,
    BudgetLookup,
    BudgetNew,
    JsonObject,
    KeyNew,
    KeyUpdate,
    KeyUpdateNotFound,
    MemberAdd,
    MemberDeleteNotFound,
    MemberIdentity,
    MemberUpdate,
    OrganizationNew,
    OrganizationUpdate,
    PublicError,
    TagLookup,
    TagNew,
    TagUpdate,
    TeamNew,
    TeamUpdate,
    UserNew,
    UserUpdate,
    next_month,
)
from .storage import Database

if TYPE_CHECKING:
    from prisma.models import LiteLLM_BudgetTable

    from litellm.proxy.management_endpoints.key_management_endpoints import KeyCreateWriter, KeyUpdateResult

# Prisma stores these timestamps as UTC. Match its public JSON precision when projecting in SQL.
_BUDGET_RESET_AT: Final = """
CASE WHEN {column} = date_trunc('second', {column})
 THEN to_char({column}, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
 ELSE to_char({column}, 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
END
"""
_BUDGET: Final = f"""
jsonb_build_object('budget_id', b.budget_id, 'max_budget', b.max_budget,
'budget_duration', b.budget_duration, 'budget_reset_at', {_BUDGET_RESET_AT.format(column="b.budget_reset_at")})
"""
# Validate the row versions returned by the ordered locks, including ownership committed while waiting.
_VALID_BINDING: Final = """
eligible AS (
 SELECT r.* FROM requested r
 JOIN "LiteLLM_TeamTable" t ON t.team_id=r.team_id AND t.organization_id=r.organization_id
 JOIN "LiteLLM_TeamMembership" m ON m.team_id=r.team_id AND m.user_id=r.user_id
 JOIN "LiteLLM_UserTable" u ON u.user_id=r.user_id AND u.organization_id=r.organization_id
),
locked_tags AS MATERIALIZED (
 SELECT a.tag_name,a.daswork_organization_id FROM eligible r
 JOIN "LiteLLM_TagTable" a ON a.tag_name=ANY(r.tags)
 ORDER BY a.tag_name COLLATE "C" FOR NO KEY UPDATE OF a
),
valid AS (
 SELECT r.* FROM eligible r
 WHERE cardinality(r.tags) = (SELECT count(*) FROM locked_tags a
   WHERE a.daswork_organization_id IS NULL OR a.daswork_organization_id=r.organization_id)
)
"""
_CLAIM_TAGS: Final = """
, claim_tags AS (
 UPDATE "LiteLLM_TagTable" a SET daswork_organization_id=w.organization_id
 FROM accepted w CROSS JOIN locked_tags t
 WHERE a.tag_name=t.tag_name AND t.daswork_organization_id IS NULL
)
"""

_NEW_BINDING: Final = (
    "WITH requested AS (SELECT $1::text AS organization_id, $2::text AS team_id, $3::text AS user_id,"
    " $4::text[] AS tags)," + _VALID_BINDING
)

_UPDATE_BINDING: Final = (
    "WITH requested AS (SELECT $2::text AS organization_id, $3::text AS team_id,"
    ' (SELECT user_id FROM "LiteLLM_VerificationToken" WHERE token=$1 AND organization_id=$2'
    " AND metadata->>'dw_session_ref'=$4 AND metadata->>'dw_contract'=$6) AS user_id,$5::text[] AS tags),"
    + _VALID_BINDING
)

_CLAIM_NEW_KEY_TAGS: Final = (
    _NEW_BINDING
    + ", accepted AS (SELECT organization_id FROM valid)"
    + _CLAIM_TAGS
    + " SELECT true AS bound FROM valid"
)

_LOCK_SESSION_KEY: Final = (
    "SELECT token FROM \"LiteLLM_VerificationToken\" WHERE token=$1 AND metadata->>'dw_contract'=$2 FOR NO KEY UPDATE"
)
_CLAIM_BOUND_KEY_TAGS: Final = (
    _UPDATE_BINDING
    + ', accepted AS (SELECT k.organization_id,k.metadata FROM "LiteLLM_VerificationToken" k JOIN valid v'
    " ON k.organization_id=v.organization_id AND k.user_id=v.user_id"
    " WHERE k.token=$1 AND k.metadata->>'dw_session_ref'=$4 AND k.metadata->>'dw_contract'=$6 FOR NO KEY UPDATE OF k)"
    + _CLAIM_TAGS
    + " SELECT metadata FROM accepted"
)


_REMOVE_MEMBER: Final = """
WITH target AS (
 SELECT t.team_id,t.team_alias,t.members,t.admins,
   CASE WHEN jsonb_typeof(t.members_with_roles)='string'
     THEN (t.members_with_roles #>> '{}')::jsonb ELSE t.members_with_roles END AS roster
 FROM "LiteLLM_TeamTable" t WHERE t.team_id=$1
), roster AS (
 SELECT entry, position
 FROM target t CROSS JOIN LATERAL
 jsonb_array_elements(CASE WHEN jsonb_typeof(t.roster)='array' THEN t.roster ELSE '[]' END)
 WITH ORDINALITY AS r(entry,position)
), known AS (
 SELECT t.team_id FROM target t
 WHERE $2=ANY(t.members) OR $2=ANY(t.admins)
 OR EXISTS (SELECT 1 FROM roster WHERE entry->>'user_id'=$2)
 OR EXISTS (SELECT 1 FROM "LiteLLM_TeamMembership" WHERE team_id=$1 AND user_id=$2)
 OR EXISTS (SELECT 1 FROM "LiteLLM_UserTable" WHERE user_id=$2 AND $1=ANY(teams))
), clear_roster AS (
 UPDATE "LiteLLM_TeamTable" t
 SET members=array_remove(t.members,$2), admins=array_remove(t.admins,$2),
     members_with_roles=CASE WHEN EXISTS (SELECT 1 FROM roster WHERE entry->>'user_id'=$2)
       THEN COALESCE((SELECT jsonb_agg(entry ORDER BY position) FROM roster
                      WHERE entry->>'user_id' IS DISTINCT FROM $2),'[]')
       ELSE t.members_with_roles END
 FROM known k WHERE t.team_id=k.team_id AND
 ($2=ANY(t.members) OR $2=ANY(t.admins) OR EXISTS (SELECT 1 FROM roster WHERE entry->>'user_id'=$2))
), clear_user AS (
 UPDATE "LiteLLM_UserTable" SET teams=array_remove(teams,$1)
 WHERE user_id=$2 AND $1=ANY(teams) AND EXISTS (SELECT 1 FROM known)
), clear_membership AS (
 DELETE FROM "LiteLLM_TeamMembership"
 WHERE team_id=$1 AND user_id=$2 AND EXISTS (SELECT 1 FROM known)
)
SELECT team_alias, EXISTS (SELECT 1 FROM known) AS removed FROM target
"""

_REVOKE_MEMBER_KEYS: Final = """
WITH removed AS (
 DELETE FROM "LiteLLM_VerificationToken" k WHERE k.team_id=$1 AND k.user_id=$2 RETURNING k.*
), archived AS (
 INSERT INTO "LiteLLM_DeletedVerificationToken"
 SELECT record.* FROM removed k
 CROSS JOIN LATERAL jsonb_populate_record(
   NULL::"LiteLLM_DeletedVerificationToken",
   to_jsonb(k) || jsonb_build_object(
    'id', gen_random_uuid()::text, 'deleted_at', CURRENT_TIMESTAMP AT TIME ZONE 'UTC',
    'deleted_by', $3::text, 'deleted_by_api_key', $4::text)
 ) AS record
 RETURNING token
)
SELECT
 ARRAY(SELECT token FROM archived) AS tokens,
 COALESCE((SELECT jsonb_agg(jsonb_build_array(m.jwt_claim_name,m.jwt_claim_value,m.jwt_issuer))
   FROM "LiteLLM_JWTKeyMapping" m JOIN archived a USING (token)),'[]') AS mappings
"""

_REMOVED_KEYS: Final = TypeAdapter(tuple[str, ...])
_REMOVED_MAPPINGS: Final = TypeAdapter(tuple[tuple[str, str, str], ...])


@dataclass(frozen=True, slots=True)
class MemberRemoval:
    team_alias: str | None
    tokens: tuple[str, ...]
    mappings: tuple[tuple[str, str, str], ...]


def _iso(when: datetime) -> str:
    return when.astimezone(UTC).isoformat()


def _public_budget(row: "LiteLLM_BudgetTable") -> JsonObject:
    reset: Final = row.budget_reset_at
    return {
        "budget_id": row.budget_id,
        "max_budget": row.max_budget,
        "budget_duration": row.budget_duration,
        "budget_reset_at": _iso(reset).removesuffix("+00:00") + "Z" if reset is not None else None,
    }


class Subjects:
    def __init__(self, db: Database, clock: Callable[[], datetime]) -> None:
        self.db = db
        self.clock = clock

    @asynccontextmanager
    async def _team_binding(self, team_id: str) -> AsyncGenerator[Database]:
        async with self.db.transaction() as db:
            # Take the lock in its own statement so the writes see commits made while it waited.
            await db.rows(TEAM_ADVISORY_LOCK_SQL, (team_id,))
            yield db

    @staticmethod
    def _nested(record: JsonObject, field: str) -> JsonObject:
        value: Final = record.get(field)
        if not isinstance(value, dict):
            raise PublicError(503, "invalid_stored_record")
        return value

    async def budget_new(self, data: BudgetNew) -> JsonObject:
        budget: Final = await self.db.create_budget(
            LiteLLM_BudgetTableCreateInput(
                budget_id=data.budget_id,
                max_budget=None if data.max_budget is None else float(data.max_budget),
                budget_duration=data.budget_duration,
                budget_reset_at=data.budget_reset_at,
                created_by="daswork",
                updated_by="daswork",
            )
        )
        return {"budget": dict(_public_budget(budget))}

    async def budget_info(self, data: BudgetLookup) -> tuple[JsonObject, ...]:
        records: Final = await self.db.find_budgets(data.budgets)
        return tuple(map(_public_budget, records))

    async def organization_new(self, data: OrganizationNew) -> JsonObject:
        row: Final = await self.db.create_organization(
            LiteLLM_OrganizationTableCreateInput(
                organization_id=data.organization_id,
                organization_alias=data.organization_alias,
                budget_id=data.budget_id,
                models=[],
                created_by="daswork",
                updated_by="daswork",
            )
        )
        return {
            "organization_id": row.organization_id,
            "organization_alias": row.organization_alias,
            "budget_id": row.budget_id,
        }

    async def organization_info(self, identity: str) -> JsonObject:
        return await self.db.one(
            "SELECT o.organization_id,o.organization_alias,o.budget_id,COALESCE(w.spend,0)::float8 AS spend,"
            f'{_BUDGET} AS litellm_budget_table FROM "LiteLLM_OrganizationTable" o'
            ' JOIN "LiteLLM_BudgetTable" b USING (budget_id)'
            " LEFT JOIN \"LiteLLM_BudgetWindowSpend\" w ON w.entity_type='organization'"
            " AND w.entity_id=o.organization_id AND w.window_duration='1mo' AND w.window_start=($1::text::timestamptz AT TIME ZONE 'UTC')"
            " WHERE o.organization_id=$2",
            (_iso(self._window()), identity),
        )

    async def organization_update(self, data: OrganizationUpdate) -> JsonObject:
        budget: Final = await self.db.update_organization_limit(data.organization_id, float(data.max_budget))
        return {"organization_id": data.organization_id, "budget_id": budget.budget_id, "max_budget": budget.max_budget}

    async def tag_new(self, data: TagNew) -> JsonObject:
        row: Final = await self.db.create_tag(data.name, data.budget_id)
        return {"name": row.tag_name, "budget_id": row.budget_id}

    async def tag_info(self, data: TagLookup) -> JsonObject:
        record: Final = await self.db.one(
            f"SELECT COALESCE(jsonb_object_agg(t.tag_name,jsonb_build_object('name',t.tag_name,"
            f"'litellm_budget_table',{_BUDGET})), '{{}}') AS tags"
            ' FROM "LiteLLM_TagTable" t JOIN "LiteLLM_BudgetTable" b USING (budget_id) WHERE t.tag_name=ANY($1)',
            (list(data.names),),
        )
        return self._nested(record, "tags")

    async def tag_update(self, data: TagUpdate) -> JsonObject:
        budget: Final = await self.db.update_tag_limit(
            data.name, None if data.max_budget is None else float(data.max_budget)
        )
        return {"name": data.name, "budget_id": budget.budget_id, "max_budget": budget.max_budget}

    async def user_new(self, data: UserNew) -> JsonObject:
        row: Final = await self.db.create_user(
            LiteLLM_UserTableCreateInput(
                user_id=data.user_id,
                max_budget=None if data.max_budget is None else float(data.max_budget),
                budget_duration=data.budget_duration,
                budget_reset_at=next_month(self.clock()),
                user_role=data.user_role,
                models=[],
            )
        )
        return {"user_id": row.user_id}

    async def user_info(self, identity: str) -> JsonObject:
        return await self.db.one(
            "SELECT jsonb_build_object('user_id', u.user_id, 'spend', COALESCE(w.spend,0),"
            " 'max_budget', u.max_budget, 'budget_duration', u.budget_duration,"
            f" 'budget_reset_at', {_BUDGET_RESET_AT.format(column='u.budget_reset_at')},"
            " 'teams', u.teams) AS user_info"
            ' FROM "LiteLLM_UserTable" u LEFT JOIN "LiteLLM_BudgetWindowSpend" w ON w.entity_type=\'user\''
            " AND w.entity_id=u.user_id AND w.window_duration='1mo' AND w.window_start=($1::text::timestamptz AT TIME ZONE 'UTC') WHERE u.user_id=$2",
            (_iso(self._window()), identity),
        )

    def _window(self) -> datetime:
        from .contracts import month_start

        return month_start(self.clock())

    async def user_update(self, data: UserUpdate) -> JsonObject:
        row: Final = await self.db.update_user_limit(
            data.user_id, None if data.max_budget is None else float(data.max_budget)
        )
        return {"user_id": row.user_id, "max_budget": row.max_budget}

    async def team_new(self, data: TeamNew) -> JsonObject:
        row: Final = await self.db.create_team(
            LiteLLM_TeamTableCreateInput(
                team_id=data.team_id,
                team_alias=data.team_alias,
                organization_id=data.organization_id,
                models=list(data.models),
                blocked=data.blocked,
                members=[],
                admins=[],
            )
        )
        return {
            "team_id": row.team_id,
            "team_alias": row.team_alias,
            "organization_id": row.organization_id,
            "models": list[JsonValue](row.models),
            "blocked": row.blocked,
        }

    async def team_info(self, identity: str) -> JsonObject:
        return await self.db.one(
            "SELECT jsonb_build_object('team_id',t.team_id,'team_alias',t.team_alias,'organization_id',t.organization_id,"
            " 'models',t.models,'blocked',t.blocked,'max_budget',t.max_budget,'model_aliases',null,"
            " 'rpm_limit',t.rpm_limit,'tpm_limit',t.tpm_limit,"
            " 'access_group_ids',t.access_group_ids,'members_with_roles',COALESCE((SELECT jsonb_agg("
            " jsonb_build_object('user_id',m.user_id,'role','user'))"
            " FROM \"LiteLLM_TeamMembership\" m WHERE m.team_id=t.team_id),'[]')) AS team_info"
            ' FROM "LiteLLM_TeamTable" t WHERE t.team_id=$1',
            (identity,),
        )

    async def team_update(self, data: TeamUpdate) -> JsonObject:
        team: Final = await self.db.one(
            'UPDATE "LiteLLM_TeamTable" SET models=COALESCE($1,models),blocked=COALESCE($2,blocked)'
            ", rpm_limit=CASE WHEN $3::boolean THEN $4::bigint ELSE rpm_limit END"
            ", tpm_limit=CASE WHEN $5::boolean THEN $6::bigint ELSE tpm_limit END"
            ", updated_at=GREATEST(updated_at+interval '1 millisecond',clock_timestamp() AT TIME ZONE 'UTC')"
            " WHERE team_id=$7 RETURNING team_id,models,blocked,rpm_limit,tpm_limit",
            (
                None if data.models is None else list(data.models),
                data.blocked,
                "rpm_limit" in data.model_fields_set,
                data.rpm_limit,
                "tpm_limit" in data.model_fields_set,
                data.tpm_limit,
                data.team_id,
            ),
        )
        return {"team_id": team["team_id"], "models": team["models"], "blocked": team["blocked"], "data": dict(team)}

    async def member_add(self, data: MemberAdd) -> JsonObject:
        async with self._team_binding(data.team_id) as db:
            return await db.one(
                'WITH claimed AS (UPDATE "LiteLLM_UserTable" u SET organization_id=t.organization_id,'
                " teams=CASE WHEN t.team_id=ANY(u.teams) THEN u.teams ELSE array_append(u.teams,t.team_id) END"
                ' FROM "LiteLLM_TeamTable" t WHERE t.team_id=$1 AND u.user_id=$2'
                " AND (u.organization_id IS NULL OR u.organization_id=t.organization_id) RETURNING u.user_id,t.team_id)"
                ' INSERT INTO "LiteLLM_TeamMembership" (user_id,team_id,daswork_allowed_models)'
                " SELECT user_id,team_id,$3 FROM claimed RETURNING user_id,team_id,daswork_allowed_models AS allowed_models",
                (data.team_id, data.member.user_id, list(data.allowed_models)),
            )

    async def member_update(self, data: MemberUpdate) -> JsonObject:
        return await self.db.one(
            'UPDATE "LiteLLM_TeamMembership" SET daswork_allowed_models=$1 WHERE team_id=$2 AND user_id=$3'
            " RETURNING team_id,user_id,daswork_allowed_models AS allowed_models",
            (list(data.allowed_models), data.team_id, data.user_id),
        )

    async def member_delete(self, data: MemberIdentity) -> MemberRemoval:
        identity: Final = (data.team_id, data.user_id)
        async with self._team_binding(data.team_id) as db:
            teams: Final = await db.rows(_REMOVE_MEMBER, identity)
            if not teams:
                raise MemberDeleteNotFound(f"Team id={data.team_id} does not exist in db")
            if teams[0]["removed"] is not True:
                raise MemberDeleteNotFound("User not found in team")
            revoked: Final = await db.one(
                _REVOKE_MEMBER_KEYS, (*identity, LITELLM_PROXY_ADMIN_NAME, LITELLM_PROXY_MASTER_KEY_ALIAS)
            )
            alias: Final = teams[0]["team_alias"]
            return MemberRemoval(
                alias if isinstance(alias, str) else None,
                _REMOVED_KEYS.validate_python(revoked["tokens"]),
                _REMOVED_MAPPINGS.validate_python(revoked["mappings"]),
            )

    @asynccontextmanager
    async def issue_key(self, data: KeyNew) -> AsyncGenerator[tuple[datetime, "KeyCreateWriter"]]:
        async with self._team_binding(data.team_id) as db:
            issued_at: Final = self.clock().astimezone(UTC)
            await db.one(_CLAIM_NEW_KEY_TAGS, (data.organization_id, data.team_id, data.user_id, list(data.tags)))

            async def insert_key(token: str, draft: LiteLLM_VerificationToken) -> None:
                await db.create_verification_token(
                    LiteLLM_VerificationTokenCreateInput(
                        token=token,
                        key_alias=draft.key_alias,
                        user_id=draft.user_id,
                        team_id=draft.team_id,
                        organization_id=draft.org_id,
                        expires=draft.expires,
                        models=list(data.models),
                        blocked=draft.blocked,
                        allowed_routes=list(data.allowed_routes),
                        metadata=Json(data.metadata.model_dump(mode="json")),
                        rpm_limit=draft.rpm_limit,
                        tpm_limit=draft.tpm_limit,
                        max_parallel_requests=draft.max_parallel_requests,
                    )
                )

            yield issued_at, insert_key

    async def write_key_limits(self, key: str, values: Mapping[str, object]) -> "KeyUpdateResult":
        async with self.db.transaction() as db:
            if not await db.rows(_LOCK_SESSION_KEY, (key, SESSION_CONTRACT)):
                raise KeyUpdateNotFound()
            return {"token": key, "data": await db.update_verification_token(key, values)}

    async def write_key_binding(self, data: KeyUpdate, key: str, values: Mapping[str, object]) -> "KeyUpdateResult":
        async with self._team_binding(data.team_id) as db:
            accepted: Final = await db.rows(
                _CLAIM_BOUND_KEY_TAGS,
                (
                    key,
                    data.organization_id,
                    data.team_id,
                    data.metadata.dw_session_ref,
                    list(data.tags),
                    SESSION_CONTRACT,
                ),
            )
            if not accepted:
                raise KeyUpdateNotFound()
            current_metadata: Final = accepted[0]["metadata"]
            assert isinstance(current_metadata, dict)  # The locked row has the session contract marker.
            reserved: Final = {
                field: current_metadata[field]
                for field in LiteLLM_Reserved_Metadata_Fields
                if field in current_metadata
            }
            updates: Final = {
                **values,
                "allowed_routes": list(data.allowed_routes),
                "metadata": Json({**data.metadata.model_dump(mode="json"), **reserved}),
            }
            return {"token": key, "data": await db.update_verification_token(key, updates)}

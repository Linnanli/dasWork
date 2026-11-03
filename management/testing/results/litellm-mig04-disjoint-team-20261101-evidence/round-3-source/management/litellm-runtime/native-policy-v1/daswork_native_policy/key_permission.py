"""Original session Key authorization operations through native authentication and /key/update."""
import re

from .team_permission import TeamPermissionWrites, _uuid
from .control import DenialUnavailable

PREFIX = "/daswork/native-session-key-permission"
PROFILE = "DASWORK_NATIVE_SESSION_KEY_WRITE_V1"
KEY_SOURCE_SHA256 = "97572285edefc650b174576276ae23640f86d8a4086f4ec08dc94f3af855b117"


class SessionKeyPermissionWrites(TeamPermissionWrites):
    prefix = PREFIX
    profile = PROFILE
    error_code = "NATIVE_SESSION_KEY_WRITE_UNKNOWN"
    actions = (":ready", ":write", ":observe")

    def _validate_target(self, target):
        if type(target) is not dict or set(target) != {"key", "models", "blocked", "team_id", "organization_id", "tags", "metadata"}:
            raise ValueError()
        if type(target["key"]) is not str or re.fullmatch(r"[0-9a-f]{64}", target["key"]) is None:
            raise ValueError()
        super()._validate_target({"teamId": target["team_id"], "organizationId": target["organization_id"], "routes": target["models"]})
        if type(target["blocked"]) is not bool or target["blocked"] != (not target["models"]):
            raise ValueError()
        tags = target["tags"]
        if type(tags) is not list or not 1 <= len(tags) <= 256 or len(set(tags)) != len(tags) \
                or any(type(tag) is not str or re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,127}", tag) is None for tag in tags):
            raise ValueError()
        metadata = target["metadata"]
        if type(metadata) is not dict or set(metadata) != {"dw_contract", "dw_session_ref", "dw_organization_version", "dw_policy_epoch", "tags"} \
                or metadata["dw_contract"] != "LITELLM_SESSION_V1" or metadata["tags"] != tags \
                or any(type(metadata[k]) is not int or metadata[k] < 1 for k in ("dw_organization_version", "dw_policy_epoch")):
            raise ValueError()
        _uuid(metadata["dw_session_ref"])

    def _native_request(self, target):
        return "/key/update", target

    async def _native_response(self, original, target, record):
        record["checkpoint"] = "READ_SESSION_KEY"
        alias = "dw-session-" + target["metadata"]["dw_session_ref"]
        result = await self._call_native(original, "GET", "/key/list?key_alias=" + alias
                                         + "&substring_matching=false&return_full_object=true&page=1&size=2")
        status, finished, value = result
        if not finished or status != 200:
            return result
        record["checkpoint"] = "CHECK_SESSION_KEY_IDENTITY"
        if type(value) is not dict or value.get("total_count") != 1 or value.get("current_page") != 1 \
                or type(value.get("keys")) is not list or len(value["keys"]) != 1:
            raise DenialUnavailable()
        info = value["keys"][0]
        if type(info) is not dict or info.get("token") != target["key"] \
                or info.get("org_id") != target["organization_id"] \
                or info.get("key_alias") != alias \
                or type(info.get("models")) is not list \
                or type(info.get("user_id")) is not str \
                or re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,127}", info["user_id"]) is None:
            raise DenialUnavailable()
        if info.get("team_id") != target["team_id"]:
            record["checkpoint"] = "READ_TARGET_TEAM"
            result, member = await self._team_member(original, target, info["user_id"])
            if not member:
                if result[0] != 200 or not result[1]:
                    return result
                record["checkpoint"] = "ADD_TARGET_TEAM_MEMBER"
                result = await self._call_native(original, "POST", "/team/member_add", {
                    "team_id": target["team_id"], "member": {"role": "user", "user_id": info["user_id"]}})
                if result[0] != 200 or not result[1]:
                    return result
                record["checkpoint"] = "VERIFY_TARGET_TEAM_MEMBER"
                result, member = await self._team_member(original, target, info["user_id"])
                if not member:
                    if result[0] != 200 or not result[1]:
                        return result
                    raise DenialUnavailable()
            if info["models"]:
                # Fixed native Team-change validation reads the stored old model
                # list. Keep the same Key blocked while clearing that list, then
                # apply the complete target within this tracked original operation.
                record["checkpoint"] = "RESTRICT_SESSION_KEY"
                result = await self._call_native(original, "POST", "/key/update", {
                    "key": target["key"], "models": [], "blocked": True})
                if self._native_state(*result) != "SUCCEEDED":
                    return result
        return await super()._native_response(original, target, record)

    async def _team_member(self, original, target, user_id):
        result = await self._call_native(original, "GET", "/team/info?team_id=" + target["team_id"])
        status, finished, value = result
        if not finished or status != 200:
            return result, False
        team = value.get("team_info") if type(value) is dict else None
        if type(team) is not dict or team.get("team_id") != target["team_id"] \
                or team.get("organization_id") != target["organization_id"] \
                or type(team.get("members_with_roles")) is not list:
            raise DenialUnavailable()
        return result, any(type(member) is dict and member.get("user_id") == user_id
                           and member.get("role") in ("user", "admin") for member in team["members_with_roles"])

    def _native_state(self, status, finished, value):
        # A complete 4xx response ends this original handler, so a later manual
        # attempt may read actual state and reconcile the latest source. Do not
        # infer that a rejected request could not have partially changed state.
        # A 5xx, malformed response or cancellation remains UNKNOWN and never authorizes a retry.
        if finished and type(status) is int and type(value) is dict and status in (400, 401, 403, 404, 422, 429):
            return "REJECTED"
        return super()._native_state(status, finished, value)

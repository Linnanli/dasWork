from dataclasses import dataclass
from re import compile as compile_pattern
from typing import Final

from pydantic import SecretStr

from litellm.proxy.common_utils.encrypt_decrypt_utils import (
    V2_GCM_PREFIX,
    decrypt_if_encrypted_with,
    encrypt_value_helper,
)
from litellm.types.utils import SpecialEnums

from .contracts import PublicError

_PREFIX: Final = "resp_"
_MANAGED_PREFIX: Final = "litellm_proxy:responses_api:response_id:"
_CIPHERTEXT: Final = compile_pattern(r"[A-Za-z0-9_+/\-]+={0,2}")
_UNMANAGED: Final = (
    "Forbidden. This response ID was not issued by this proxy. "
    "To accept unmanaged IDs, set general_settings.allow_unmanaged_response_ids to true."
)
_DISABLE_HELP: Final = "To disable ownership checks, set general_settings.disable_responses_id_security to true."


class ResponseIDPermissionError(PublicError):
    def __init__(self, message: str) -> None:
        super().__init__(403, message, "permission_error")


@dataclass(frozen=True, slots=True)
class ResponseIDSecurity:
    signing_key: SecretStr | None
    disabled: bool | None = None
    allow_unmanaged: bool | None = None

    @property
    def enabled(self) -> bool:
        return not self.disabled and self.signing_key is not None

    def authorize(self, response_id: str | None, user_id: str, team_id: str) -> str | None:
        if response_id is None:
            return None
        encoded: Final = response_id.removeprefix(_PREFIX)
        plaintext: Final = (
            decrypt_if_encrypted_with(encoded, self.signing_key.get_secret_value())
            if self.signing_key is not None
            and encoded != response_id
            and _CIPHERTEXT.fullmatch(encoded.removeprefix(V2_GCM_PREFIX))
            else None
        )
        if plaintext is None or not plaintext.startswith(_MANAGED_PREFIX):
            if not self.enabled or self.allow_unmanaged:
                return response_id
            raise ResponseIDPermissionError(_UNMANAGED)

        match plaintext.removeprefix(_MANAGED_PREFIX).split(";"):
            case [routing_id, owner_user, owner_team] if (
                routing_id and owner_user.startswith("user_id:") and owner_team.startswith("team_id:")
            ):
                if not self.disabled and owner_user != f"user_id:{user_id}":
                    raise ResponseIDPermissionError(
                        f"Forbidden. This response ID does not belong to the user who owns this key. {_DISABLE_HELP}"
                    )
                if not self.disabled and owner_team != f"team_id:{team_id}":
                    raise ResponseIDPermissionError(
                        f"Forbidden. This response ID does not belong to the team associated with this key. {_DISABLE_HELP}"
                    )
                return routing_id
            case _:
                raise ResponseIDPermissionError(_UNMANAGED)

    def seal(self, response_id: str, user_id: str, team_id: str) -> str:
        if not self.enabled or self.signing_key is None:
            return response_id
        if any(";" in field for field in (response_id, user_id, team_id)):
            raise PublicError(502, "invalid_response_id_scope")
        managed_id: Final = SpecialEnums.LITELLM_MANAGED_RESPONSE_API_RESPONSE_ID_COMPLETE_STR.value.format(
            response_id, user_id, team_id
        )
        encrypted_id: Final = encrypt_value_helper(
            value=managed_id, new_encryption_key=self.signing_key.get_secret_value()
        )
        return f"{_PREFIX}{encrypted_id}"

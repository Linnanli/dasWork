from collections.abc import Mapping
from typing import TypeVar

from litellm.proxy._types import GenerateKeyRequest, LitellmUserRoles, UpdateKeyRequest, UserAPIKeyAuth


KeyRequest = TypeVar("KeyRequest", bound=GenerateKeyRequest | UpdateKeyRequest)


def prepare_department_tags(
    data: KeyRequest,
    actor: UserAPIKeyAuth,
    existing_metadata: Mapping[str, object] | None = None,
) -> KeyRequest:
    """Pass explicit administrator tags through the native metadata write."""
    if not data.tags or actor.user_role != LitellmUserRoles.PROXY_ADMIN:
        return data
    metadata = data.metadata if "metadata" in data.model_fields_set else existing_metadata
    if isinstance(data, UpdateKeyRequest):
        # The native update hook audits the submitted metadata; the database also keeps omitted metadata.
        data.metadata = {**(data.metadata or {}), "tags": data.tags}
    return data.model_copy(update={"tags": None, "metadata": {**(metadata or {}), "tags": data.tags}})

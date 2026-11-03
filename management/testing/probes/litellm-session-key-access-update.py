#!/usr/bin/env python3
"""Pinned native request/preparation probe, without HTTP, DB, license override or Provider calls.

Run inside the reviewed native runtime. This is capability evidence only, not L07
cache, budget ownership or end-to-end acceptance. No production module is patched.
"""
import asyncio
import hashlib
import importlib.metadata
import json
import os
from datetime import datetime, timezone
from pathlib import Path

os.environ["LITELLM_LOCAL_MODEL_COST_MAP"] = "True"

import litellm
from fastapi import HTTPException
from litellm.proxy._types import LiteLLM_VerificationToken, UpdateKeyRequest
from litellm.proxy.management_endpoints.key_management_endpoints import prepare_key_update_data


EXPECTED = {
    "proxy/management_endpoints/key_management_endpoints.py":
        "97572285edefc650b174576276ae23640f86d8a4086f4ec08dc94f3af855b117",
    "types/proxy/management_endpoints/key_requests.py":
        "97290d9b6ee277ce15046b2672220419b0834fc7d24c183a7a4757f6836fa13e",
    "types/proxy/management_endpoints/request_base.py":
        "ccb4e449c54840938395fa80782703d12ea04b05366fcfd813ec0f6549a95dfc",
}


async def main():
    versions = {name: importlib.metadata.version(name)
                for name in ("litellm", "litellm-enterprise")}
    if versions != {"litellm": "1.106.0", "litellm-enterprise": "0.1.76"}:
        raise RuntimeError("Access update probe requires the reviewed fixed runtime")
    root = Path(litellm.__file__).resolve().parent
    sources = {name: hashlib.sha256((root / name).read_bytes()).hexdigest() for name in EXPECTED}
    if sources != EXPECTED:
        raise RuntimeError("Native access update sources differ from the reviewed runtime")

    fingerprint = "a" * 64  # Explicit non-secret fixture, never an actual native Key.
    expiry = datetime(2026, 11, 1, 0, 0, 5, tzinfo=timezone.utc)
    original = LiteLLM_VerificationToken(
        token=fingerprint, expires=expiry, key_alias="dw-session-explicit-fixture",
        models=["dw-model-1-r1-p1", "dw-model-2-r1-p1"], blocked=False,
        user_id="dw-user", team_id="dw-old-team", org_id="dw-org",
        metadata={"dw_contract": "LITELLM_SESSION_V1", "dw_session_ref": "explicit-fixture",
                  "dw_organization_version": 1, "dw_policy_epoch": 1, "tags": ["dw-root", "dw-old-leaf"]},
    )
    metadata = {**original.metadata, "dw_organization_version": 2, "dw_policy_epoch": 2,
                "tags": ["dw-root", "dw-new-leaf"]}
    body = {"key": fingerprint, "models": ["dw-model-2-r1-p1"], "blocked": False,
            "team_id": "dw-new-team", "organization_id": "dw-org",
            "tags": metadata["tags"], "metadata": metadata}
    request = UpdateKeyRequest.model_validate(body)
    if request.model_dump(exclude_unset=True) != body:
        raise RuntimeError("Native request parser dropped or changed an access update field")
    full_preparation = {"state": "PREPARED", "enterpriseLicenseAvailable": True}
    try:
        prepared = await prepare_key_update_data(request, original)
    except HTTPException as failure:
        if failure.status_code != 403 or "Enterprise" not in str(failure.detail) or "tags" not in str(failure.detail):
            raise
        full_preparation = {"state": "BLOCKED", "reasonCode": "NATIVE_ENTERPRISE_LICENSE_REQUIRED", "field": "tags"}
        prepared = None
    # Exercise a separate, explicitly narrower native payload when the full one needs a license.
    # This is not a fallback for production authorization updates, and does not test Tag adoption.
    plain_body = {k: v for k, v in body.items() if k not in ("tags", "metadata")}
    plain = await prepare_key_update_data(UpdateKeyRequest.model_validate(plain_body), original)
    for field in ("duration", "expires", "token", "key", "new_key", "spend", "max_budget"):
        if field in plain or prepared is not None and field in prepared:
            raise RuntimeError("Native authorization preparation changed identity, expiry or money")
    for field in ("models", "blocked", "team_id", "organization_id"):
        if plain.get(field) != body[field] or prepared is not None and prepared.get(field) != body[field]:
            raise RuntimeError("Native update preparation differs from the intended authorization")
    if prepared is not None and prepared.get("metadata") != metadata:
        raise RuntimeError("Native full update preparation differs from the intended metadata")
    if plain.get("metadata") != original.metadata:
        raise RuntimeError("Native partial preparation changed omitted metadata")
    if original.token != fingerprint or original.expires != expiry or original.team_id != "dw-old-team":
        raise RuntimeError("Native preparation mutated the original creation facts")

    zero = UpdateKeyRequest.model_validate({**plain_body, "models": [], "blocked": True})
    zero_prepared = await prepare_key_update_data(zero, original)
    if zero_prepared.get("models") != [] or zero_prepared.get("blocked") is not True:
        raise RuntimeError("Native zero-authorization preparation is not blocked")

    # A regression guard for the native merge patch distinction: explicit null means never expire.
    clear = await prepare_key_update_data(UpdateKeyRequest(key=fingerprint, duration=None), original)
    if "expires" not in clear or clear["expires"] is not None:
        raise RuntimeError("Pinned duration-null semantics have changed")
    print(json.dumps({
        "schemaVersion": 1, "profile": "MIG04_NATIVE_SESSION_ACCESS_PREPARATION_V1",
        "status": "CAPABILITY_ONLY" if prepared is not None else "PARTIAL_CAPABILITY_LICENSE_BLOCKED",
        "versions": versions, "sources": sources, "fullPayloadPreparation": full_preparation,
        "checks": {"parserRetainsAllFields": True, "omittedDurationRetainsExpiryColumn": True,
                   "explicitNullDurationWouldClearExpiry": True, "keyIdentityNotInUpdateValues": True,
                   "teamAndOrganizationPrepared": True, "fullTagsPrepared": prepared is not None,
                   "modelRemovalPrepared": True,
                   "zeroAuthorizationBlockedPrepared": True},
        "scope": "Installed native request parser and preparation function only",
        "notVerified": ["HTTP authorization", "native DB commit", "enterprise license capability",
                        "authentication cache adoption", "budget ownership", "Main/helper same-Key use"],
        "providerRequests": 0,
    }, indent=2, sort_keys=True))


if __name__ == "__main__":
    asyncio.run(main())

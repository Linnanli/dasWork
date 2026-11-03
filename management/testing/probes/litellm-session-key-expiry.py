#!/usr/bin/env python3
"""Read-only MIG-01 capability probe inside the pinned LiteLLM runtime.

Exercises installed request types and duration parsing only. No API, database,
model request, license override, or credential generation is performed.
"""
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path

os.environ["LITELLM_LOCAL_MODEL_COST_MAP"] = "True"

from litellm.proxy._types import GenerateKeyRequest, UpdateKeyRequest
from litellm.litellm_core_utils.duration_parser import duration_in_seconds
import litellm


EXPECTED = {
    "proxy/management_endpoints/key_management_endpoints.py":
        "97572285edefc650b174576276ae23640f86d8a4086f4ec08dc94f3af855b117",
    "types/proxy/management_endpoints/key_requests.py":
        "97290d9b6ee277ce15046b2672220419b0834fc7d24c183a7a4757f6836fa13e",
    "types/proxy/management_endpoints/request_base.py":
        "ccb4e449c54840938395fa80782703d12ea04b05366fcfd813ec0f6549a95dfc",
    "litellm_core_utils/duration_parser.py":
        "9303d357f50155deab6a1aafd6ad83e503b0cb8233b421fed69826bca8f124b8",
}


def main():
    versions = {name: importlib.metadata.version(name)
                for name in ("litellm", "litellm-enterprise")}
    if versions != {"litellm": "1.106.0", "litellm-enterprise": "0.1.76"}:
        raise RuntimeError("Probe requires the reviewed fixed runtime")
    root = Path(litellm.__file__).resolve().parent
    sources = {path: hashlib.sha256((root / path).read_bytes()).hexdigest()
               for path in EXPECTED}
    if sources != EXPECTED:
        raise RuntimeError("Native expiry sources differ from the reviewed runtime")

    expires = "2026-11-01T00:00:00Z"
    generate = GenerateKeyRequest.model_validate({"duration": "60s", "expires": expires})
    update = UpdateKeyRequest.model_validate({"key_alias": "dw-session-probe", "expires": expires})
    generate_fields = generate.model_dump(exclude_unset=True)
    update_fields = update.model_dump(exclude_unset=True)
    try:
        duration_in_seconds("59.5s")
        fractional = {"accepted": True}
    except ValueError:
        fractional = {"accepted": False, "errorType": "ValueError"}

    supported = (generate_fields.get("expires") == expires
                 and update_fields.get("expires") == expires)
    print(json.dumps({
        "schemaVersion": 1,
        "profile": "MIG01_NATIVE_SESSION_EXPIRY_CAPABILITY_V1",
        "status": "SUPPORTED" if supported else "CAPABILITY_GAP",
        "versions": versions,
        "sources": sources,
        "generateRetainsAbsoluteExpiry": "expires" in generate_fields,
        "updateRetainsAbsoluteExpiry": "expires" in update_fields,
        "integerDurationSeconds": duration_in_seconds("59s"),
        "fractionalDuration": fractional,
        "scope": "Installed request types and parser; no HTTP or database acceptance",
        "providerRequests": 0,
    }, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()

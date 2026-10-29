"""Private content comparison against the original Java intent; never returns a credential."""
import base64
import hashlib
import hmac
import json
import os
import re
import stat
import struct
from uuid import UUID

from .control import DenialUnavailable, _strict_object, _invalid_constant

CANONICAL = "NATIVE_SECRET_CONTENT_V1"
INTENT_FIELDS = frozenset(("enterpriseId", "actorId", "originCommandId", "operationId", "providerId",
                           "credentialVersion", "baseCredentialVersion", "expectedVersion", "previewId", "fields"))


def _positive(value):
    if type(value) is not int or not 1 <= value <= 2**63 - 1:
        raise DenialUnavailable()
    return str(value)


def _uuid(value):
    if type(value) is not str or str(UUID(value)) != value:
        raise DenialUnavailable()
    return value


def validate_intent(intent):
    if type(intent) is not dict or set(intent) != INTENT_FIELDS or intent["enterpriseId"] != 1:
        raise DenialUnavailable()
    for field in ("enterpriseId", "actorId", "providerId", "credentialVersion"):
        _positive(intent[field])
    if intent["baseCredentialVersion"] is not None:
        _positive(intent["baseCredentialVersion"])
    for field in ("originCommandId", "operationId", "previewId"):
        _uuid(intent[field])
    version = intent["expectedVersion"]
    if type(version) is not str or re.fullmatch(r"[1-9][0-9]{0,18}", version) is None or int(version) > 2**63 - 1:
        raise DenialUnavailable()
    if intent["fields"] != [{"name": "apiKey", "action": "REPLACE"}]:
        raise DenialUnavailable()


class CredentialContentProof:
    """The dedicated verification ring is optional and read once, separately from native Provider secrets."""
    def __init__(self, keys):
        self._keys = keys

    @classmethod
    def load(cls, path):
        if not path:
            return cls({})
        try:
            if not os.path.isabs(path):
                raise ValueError()
            fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            with os.fdopen(fd, "rb") as stream:
                info = os.fstat(stream.fileno())
                if not stat.S_ISREG(info.st_mode) or info.st_mode & 0o077 or info.st_uid not in (0, os.geteuid()):
                    raise ValueError()
                raw = stream.read(65_537)
            if len(raw) > 65_536:
                raise ValueError()
            value = json.loads(raw.decode("utf-8", errors="strict"), object_pairs_hook=_strict_object,
                               parse_constant=_invalid_constant)
            if type(value) is not dict or set(value) != {"schemaVersion", "kind", "keys"} \
                    or type(value["schemaVersion"]) is not int or value["schemaVersion"] != 1 \
                    or value["kind"] != "DASWORK_NATIVE_CONTENT_PROOF_KEYS_V1" \
                    or type(value["keys"]) is not dict or not 1 <= len(value["keys"]) <= 32:
                raise ValueError()
            keys = {}
            for name, encoded in value["keys"].items():
                if re.fullmatch(r"[A-Za-z0-9._-]{1,64}", name) is None or type(encoded) is not str:
                    raise ValueError()
                key = base64.b64decode(encoded, validate=True)
                if not 32 <= len(key) <= 4096 or base64.b64encode(key).decode("ascii") != encoded:
                    raise ValueError()
                keys[name] = key
            return cls(keys)
        except (OSError, ValueError, UnicodeError, TypeError):
            raise DenialUnavailable() from None

    def create(self, intent, key_id, api_key):
        validate_intent(intent)
        if type(key_id) is not str or key_id not in self._keys or type(api_key) is not str \
                or not 1 <= len(api_key.encode("utf-16-be")) // 2 <= 8192:
            raise DenialUnavailable()
        mac = hmac.new(self._keys[key_id], digestmod=hashlib.sha256)

        def part(value):
            data = value.encode("utf-8", errors="strict") if value is not None else None
            mac.update(struct.pack(">i", len(data) if data is not None else -1))
            if data is not None:
                mac.update(data)

        for value in ("DASWORK_NATIVE_SECRET_CONTENT", CANONICAL, "LITELLM_NATIVE_V1",
                      str(intent["enterpriseId"]), str(intent["actorId"]), intent["originCommandId"],
                      intent["operationId"], str(intent["providerId"]), str(intent["credentialVersion"]),
                      None if intent["baseCredentialVersion"] is None else str(intent["baseCredentialVersion"]),
                      intent["expectedVersion"], intent["previewId"]):
            part(value)
        mac.update(struct.pack(">i", 1))
        part("apiKey")
        part("REPLACE")
        part(api_key)
        return {"keyId": key_id, "algorithm": "HMAC_SHA256", "canonicalVersion": CANONICAL,
                "hash": mac.hexdigest()}

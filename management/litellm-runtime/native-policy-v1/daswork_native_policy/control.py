"""Bounded HTTPS transport for session admission."""
import asyncio
from dataclasses import dataclass, field
import math
from pathlib import Path
import ssl
from urllib.parse import urlsplit

import httpx


class DenialUnavailable(Exception):
    def __init__(self):
        super().__init__("Native authentication denial unavailable")


def _strict_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise DenialUnavailable()
        result[key] = value
    return result


def _invalid_constant(value):
    raise DenialUnavailable()


@dataclass(frozen=True)
class DenialConfiguration:
    origin: str
    ca_file: str = field(repr=False)
    timeout_seconds: float = 2.0

    def __post_init__(self):
        try:
            url = urlsplit(self.origin)
            if (url.scheme != "https" or not url.hostname or url.username is not None or url.password is not None
                    or url.path or url.query or url.fragment or url.port == 0 or url.netloc != self.origin[len("https://"):]):
                raise ValueError()
            if isinstance(self.timeout_seconds, bool) or not math.isfinite(self.timeout_seconds) or not 0 < self.timeout_seconds <= 5:
                raise ValueError()
            ca_file = Path(self.ca_file)
            if not ca_file.is_absolute() or not ca_file.is_file():
                raise ValueError()
        except (TypeError, ValueError, OSError):
            raise DenialUnavailable() from None


class HttpsControlClient:
    def __init__(self, configuration):
        self._timeout = configuration.timeout_seconds
        try:
            context = ssl.create_default_context(cafile=configuration.ca_file)
            context.minimum_version = ssl.TLSVersion.TLSv1_2
            context.hostname_checks_common_name = False
        except (OSError, ValueError):
            raise DenialUnavailable() from None
        self._client = httpx.AsyncClient(
            base_url=configuration.origin, verify=context, trust_env=False, follow_redirects=False,
            timeout=self._timeout, limits=httpx.Limits(max_connections=100, max_keepalive_connections=4),
            headers={"Accept": "application/json", "Accept-Encoding": "identity"},
        )

    async def aclose(self):
        await self._client.aclose()

    async def exchange(self, method, path, payload, maximum):
        if method != "POST" or path != "/enterprise/internal/ai/session-admission":
            raise DenialUnavailable()
        try:
            async with asyncio.timeout(self._timeout):
                async with self._client.stream(method, path, json=payload) as response:
                    content_type = response.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
                    if (response.status_code != 200 or content_type != "application/json"
                            or response.headers.get("Content-Encoding", "identity").lower() != "identity"):
                        raise DenialUnavailable()
                    body = bytearray()
                    async for chunk in response.aiter_raw():
                        if len(body) + len(chunk) > maximum:
                            raise DenialUnavailable()
                        body.extend(chunk)
                    return bytes(body)
        except (httpx.HTTPError, TimeoutError, ValueError):
            raise DenialUnavailable() from None

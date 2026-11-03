"""Bounded, non-redirecting physical-mTLS control transport. No model client."""
import asyncio
from dataclasses import dataclass, field
from datetime import datetime
import hashlib
import hmac
import http.client
import json
import math
from pathlib import Path
import re
import ssl
import socket
import threading
import time
from urllib.parse import urlsplit
from uuid import UUID

FAILURE_PATH = "/enterprise/internal/ai/native-request-holds/credential-authentication-failed"
CONNECTION_LIFETIME_SECONDS = 30
MAX_IDLE_CONNECTIONS = 4


class DenialUnavailable(Exception):
    def __init__(self):
        super().__init__("Native authentication denial unavailable")


@dataclass(frozen=True)
class DenialReceipt:
    task_id: str
    generation: str
    detected_at: str


def _strict_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise DenialUnavailable()
        result[key] = value
    return result


def _invalid_constant(value):
    raise DenialUnavailable()


def _receipt(body):
    try:
        root = json.loads(body.decode("utf-8", errors="strict"), object_pairs_hook=_strict_object, parse_constant=_invalid_constant)
        if type(root) is not dict or set(root) != {"code", "msg", "data"} or type(root["code"]) is not int or root["code"] != 200:
            raise DenialUnavailable()
        data = root["data"]
        if type(data) is not dict or set(data) != {"taskId", "generation", "detectedAt", "errorCode"} or data["errorCode"] != "NATIVE_AUTHENTICATION_TERMINATED":
            raise DenialUnavailable()
        task, generation, detected = data["taskId"], data["generation"], data["detectedAt"]
        if type(task) is not str or str(UUID(task)) != task or type(generation) is not str or not re.fullmatch(r"[1-9][0-9]{0,18}", generation) or int(generation) > 9223372036854775807:
            raise DenialUnavailable()
        if type(detected) is not str or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,9})?Z", detected):
            raise DenialUnavailable()
        datetime.fromisoformat(detected.replace("Z", "+00:00"))
        return DenialReceipt(task, generation, detected)
    except (ValueError, TypeError, KeyError, UnicodeError):
        raise DenialUnavailable() from None


@dataclass(frozen=True)
class DenialConfiguration:
    origin: str
    certificate_sha256: str
    ca_file: str = field(repr=False)
    certificate_file: str = field(repr=False)
    private_key_file: str = field(repr=False)
    timeout_seconds: float = 2.0

    def __post_init__(self):
        try:
            url = urlsplit(self.origin)
            if url.scheme != "https" or not url.hostname or url.username is not None or url.password is not None or url.path or url.query or url.fragment or url.port == 0 or url.netloc != self.origin[len("https://"):]:
                raise ValueError()
            if not re.fullmatch(r"[0-9a-f]{64}", self.certificate_sha256) or isinstance(self.timeout_seconds, bool) or not math.isfinite(self.timeout_seconds) or not 0 < self.timeout_seconds <= 5:
                raise ValueError()
            for name in (self.ca_file, self.certificate_file, self.private_key_file):
                if not Path(name).is_absolute() or not Path(name).is_file():
                    raise ValueError()
        except (TypeError, ValueError, OSError):
            raise DenialUnavailable() from None


class MtlsControlClient:
    def __init__(self, configuration):
        self._configuration = configuration
        self._idle = []
        self._idle_lock = threading.Lock()
        try:
            context = ssl.create_default_context(cafile=configuration.ca_file)
            context.minimum_version = ssl.TLSVersion.TLSv1_2
            context.load_cert_chain(configuration.certificate_file, configuration.private_key_file, password="")
            self._tls = context
        except (OSError, ValueError, ssl.SSLError):
            raise DenialUnavailable() from None

    def close(self):
        with self._idle_lock:
            idle, self._idle = self._idle, []
        for connection, _ in idle:
            connection.close()

    def _take_connection(self):
        with self._idle_lock:
            while self._idle:
                connection, created = self._idle.pop()
                if connection.sock is not None and time.monotonic() - created < CONNECTION_LIFETIME_SECONDS:
                    return connection, created
                connection.close()
        config = self._configuration
        target = urlsplit(config.origin)
        return http.client.HTTPSConnection(target.hostname, target.port or 443,
            timeout=config.timeout_seconds, context=self._tls), time.monotonic()

    async def exchange(self, method, path, payload=None, maximum=8192):
        # Paths are constructed by the owned clients, never from a response URL.
        business = method in ("GET", "POST") and re.fullmatch(
            r"/enterprise/internal/ai/native-request-holds(?:/[0-9a-f-]{36}(?::(?:claim|cancel|finish))?)?", path)
        diagnostic = (method == "POST" and path == "/enterprise/internal/ai/native-diagnostic-holds") or (
            method == "GET" and re.fullmatch(
                r"/enterprise/internal/ai/native-diagnostic-holds/[0-9a-f-]{36}/confirmation", path)) or (
            method == "POST" and re.fullmatch(
                r"/enterprise/internal/ai/native-diagnostic-holds/[0-9a-f-]{36}:claim", path))
        continuation = method == "GET" and re.fullmatch(
            r"/enterprise/internal/ai/native-request-holds/[0-9a-f-]{36}/execution-deadline", path)
        registration = (method == "POST" and path == "/enterprise/internal/ai/native-request-registrations") or (
            method == "GET" and re.fullmatch(
                r"/enterprise/internal/ai/native-request-registrations/[0-9a-f-]{36}(?:/execution-deadline)?", path)) or (
            method == "POST" and re.fullmatch(
                r"/enterprise/internal/ai/native-request-registrations/[0-9a-f-]{36}:(?:admit|cancel|finish)", path))
        session = method == "POST" and path == "/enterprise/internal/ai/session-admission"
        if not business and not diagnostic and not continuation and not registration and not session:
            raise DenialUnavailable()
        try:
            return await asyncio.wait_for(asyncio.to_thread(self._exchange, method, path, payload, maximum), self._configuration.timeout_seconds + 0.5)
        except TimeoutError:
            raise DenialUnavailable() from None

    def _exchange(self, method, path, payload, maximum):
        config = self._configuration
        connection, created = self._take_connection()
        expired = threading.Event()
        peer_socket = None
        reusable = False

        def expire():
            expired.set()
            if peer_socket is not None:
                try:
                    peer_socket.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass

        # A socket inactivity timeout alone permits indefinitely trickled headers.
        # Interrupt the original TLS socket even after getresponse detaches it.
        timer = threading.Timer(config.timeout_seconds, expire)
        timer.daemon = True
        timer.start()
        try:
            if connection.sock is None:
                connection.connect()
            peer_socket = connection.sock
            if expired.is_set():
                raise DenialUnavailable()
            peer = peer_socket.getpeercert(binary_form=True)
            if not peer or not hmac.compare_digest(hashlib.sha256(peer).hexdigest(), config.certificate_sha256):
                raise DenialUnavailable()
            body = None if payload is None else json.dumps(payload, separators=(",", ":"), allow_nan=False).encode()
            connection.request(method, path, body=body, headers={"Content-Type": "application/json", "Accept": "application/json"})
            response = connection.getresponse()
            if response.status != 200 or response.getheader("Content-Type", "").split(";", 1)[0].strip().lower() != "application/json" or response.getheader("Content-Encoding", "identity").lower() != "identity":
                raise DenialUnavailable()
            payload = response.read(maximum + 1)
            if len(payload) > maximum or expired.is_set():
                raise DenialUnavailable()
            reusable = not response.will_close and connection.sock is peer_socket
            return payload
        except (OSError, ValueError, http.client.HTTPException, ssl.SSLError):
            raise DenialUnavailable() from None
        finally:
            timer.cancel()
            # The old timer must finish before another request owns this socket.
            timer.join()
            with self._idle_lock:
                if reusable and not expired.is_set() and time.monotonic() - created < CONNECTION_LIFETIME_SECONDS and len(self._idle) < MAX_IDLE_CONNECTIONS:
                    self._idle.append((connection, created))
                else:
                    connection.close()


class DenialClient(MtlsControlClient):
    async def deny(self, fingerprint):
        if type(fingerprint) is not str or not re.fullmatch(r"[0-9a-f]{64}", fingerprint):
            raise DenialUnavailable()
        try:
            raw = await asyncio.wait_for(asyncio.to_thread(self._exchange, "POST", FAILURE_PATH,
                {"schemaVersion": 1, "presentedKeyFingerprint": fingerprint}, 4096), self._configuration.timeout_seconds + 0.5)
            return _receipt(raw)
        except TimeoutError:
            raise DenialUnavailable() from None

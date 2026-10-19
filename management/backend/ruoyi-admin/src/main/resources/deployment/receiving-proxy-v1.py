"""Fixed host-owned receiving profile. Business dispatch is closed until X01 admission is connected."""

import datetime
import hashlib
import hmac
import http.client
import ipaddress
import json
import os
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PROFILE = "DASWORK_RECEIVING_PROXY_V1"
CONFIG = "/dw-live/receivers.json"
SCRIPT_DIGEST = hashlib.sha256(open(__file__, "rb").read()).hexdigest()
MASTER = os.environ["DW_PROXY_MASTER_KEY"]
if not re.fullmatch(r"sk-[0-9a-f]{64}", MASTER):
    raise ValueError("Controlled proxy configuration unavailable")
LOCK = threading.Lock()
CURSOR = 0


def snapshot():
    with open(CONFIG, "rb") as source:
        raw = source.read(131073)
    if len(raw) > 131072:
        raise ValueError("Configuration limit")
    wrapped = json.loads(raw)
    if set(wrapped) != {"payload", "digest"}:
        raise ValueError("Configuration envelope")
    value = wrapped["payload"]
    encoded = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()
    if not hmac.compare_digest(hashlib.sha256(encoded).hexdigest(), wrapped["digest"]):
        raise ValueError("Configuration digest")
    if set(value) != {"schemaVersion", "profile", "environmentId", "proxyIncarnation", "releaseId", "manifestDigest", "fence", "epoch", "expiresAt", "receivers"}:
        raise ValueError("Configuration fields")
    if value["schemaVersion"] != 1 or value["profile"] != PROFILE:
        raise ValueError("Configuration profile")
    if not re.fullmatch(r"[a-z][a-z0-9-]{0,63}", value["environmentId"]) or not re.fullmatch(r"[0-9a-f]{64}", value["manifestDigest"]):
        raise ValueError("Configuration identity")
    if type(value["fence"]) is not int or type(value["epoch"]) is not int or value["fence"] < 1 or value["epoch"] < 1:
        raise ValueError("Configuration version")
    receivers = value["receivers"]
    if not isinstance(receivers, list) or not 1 <= len(receivers) <= 64:
        raise ValueError("Complete receiving set required")
    identities = []
    for node in receivers:
        if set(node) != {"nodeId", "incarnation", "containerId", "address", "port"} or node["port"] != 4000:
            raise ValueError("Fixed node profile")
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,64}", node["nodeId"]) or not re.fullmatch(r"[0-9a-f]{64}", node["containerId"]):
            raise ValueError("Fixed node identity")
        address = ipaddress.ip_address(node["address"])
        if address.version != 4 or not address.is_private or address.is_loopback or address.is_unspecified or address.is_link_local or address.is_multicast:
            raise ValueError("Fixed isolated node address required")
        identities.append((node["nodeId"], node["incarnation"]))
    if identities != sorted(set(identities)) or len({node[0] for node in identities}) != len(identities):
        raise ValueError("Fixed identity order")
    expiry = datetime.datetime.fromisoformat(value["expiresAt"].replace("Z", "+00:00"))
    if expiry.tzinfo is None:
        raise ValueError("Configuration clock")
    return wrapped, expiry > datetime.datetime.now(datetime.timezone.utc)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def setup(self):
        super().setup()
        self.connection.settimeout(5)

    def log_message(self, *args):
        pass

    def respond(self, status, value):
        body = json.dumps(value, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)
        self.close_connection = True

    def authorized(self):
        values = self.headers.get_all("Authorization", [])
        return len(values) == 1 and hmac.compare_digest(values[0], "Bearer " + MASTER)

    def do_GET(self):
        if self.path == "/health/liveliness":
            self.respond(200, {"profile": PROFILE})
            return
        if self.path not in {"/__dw/state", "/__dw/route-health"}:
            self.respond(404, {"errorCode": "NOT_FOUND"})
            return
        if not self.authorized():
            self.respond(401, {"errorCode": "PROXY_CONTROL_DENIED"})
            return
        try:
            wrapped, ready = snapshot()
            if self.path == "/__dw/state":
                self.respond(200, {"profile": PROFILE, "scriptDigest": SCRIPT_DIGEST, "configuration": wrapped, "ready": ready})
                return
            if not ready:
                self.respond(503, {"errorCode": "RECEIVING_EVIDENCE_EXPIRED"})
                return
            # Capture one immutable set for the request. A replacement affects new dispatch only.
            global CURSOR
            with LOCK:
                node = wrapped["payload"]["receivers"][CURSOR % len(wrapped["payload"]["receivers"])]
                CURSOR += 1
            connection = http.client.HTTPConnection(node["address"], 4000, timeout=2)
            try:
                connection.request("GET", "/health/liveliness")
                response = connection.getresponse()
                body = response.read(16385)
                if response.status != 200 or len(body) > 16384:
                    raise ValueError("Fixed node health unavailable")
            finally:
                connection.close()
            self.respond(200, {"nodeId": node["nodeId"], "incarnation": node["incarnation"], "containerId": node["containerId"], "manifestDigest": wrapped["payload"]["manifestDigest"]})
        except Exception:
            self.respond(503, {"errorCode": "RECEIVING_STATE_UNKNOWN"})

    def do_POST(self):
        # X01 must authorize/record/reserve each attempt before inference becomes reachable.
        self.respond(503, {"errorCode": "GATEWAY_ADMISSION_UNAVAILABLE"})


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", 4001), Handler)
    server.daemon_threads = True
    server.serve_forever()

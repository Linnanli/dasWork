"""Local HTTPS usage fixture. It never calls an external provider or computes a price."""
import json
import os
import ssl
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class UsageFixture(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_POST(self):
        if self.path != "/v1/chat/completions" or self.headers.get("Authorization") != "Bearer native-price-fixture":
            self.send_error(400)
            return
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= 16384:
            self.send_error(400)
            return
        body = json.loads(self.rfile.read(size))
        print("DASWORK_SYNTHETIC_USAGE_MODEL " + json.dumps(body["model"]), flush=True)
        case = body["messages"][0]["content"]
        if case == "retry-503":
            self.respond(503, {"error": {"message": "synthetic service unavailable", "type": "service_unavailable"}})
            return
        if body["model"] == "health-reject":
            self.respond(401, {"error": {"message": "synthetic credential rejection", "type": "authentication_error"}})
            return
        prompt = {"long": 150000, "threshold-edge": 128000, "threshold-crossed": 128001}.get(case, 1000)
        prompt_details = {"cached_tokens": 200, "cache_creation_tokens": 100}
        completion_details = {"reasoning_tokens": 20}
        if case == "seconds":
            time.sleep(0.05)
        elif case == "audio-tokens":
            prompt_details = {"text_tokens": 900, "audio_tokens": 100}
            completion_details = {"audio_tokens": 20}
        elif case == "modalities":
            prompt_details = {
                "text_tokens": 725, "audio_tokens": 100, "image_tokens": 50, "video_tokens": 25,
                "cached_tokens": 200, "cached_tokens_details": {"text_tokens": 150, "audio_tokens": 50},
                "cache_creation_tokens": 100, "audio_length_seconds": 2, "video_length_seconds": 3,
                "image_count": 2, "query_count": 3, "character_count": 10,
            }
            completion_details = {"audio_tokens": 20, "image_tokens": 10, "video_tokens": 5, "reasoning_tokens": 20}
        response = {
            "id": "chatcmpl-fixture-" + str(uuid.uuid4()),
            "object": "chat.completion", "created": int(time.time()), "model": body["model"],
            "choices": [{"index": 0, "message": {"role": "assistant", "content": "synthetic usage"},
                         "finish_reason": "stop"}],
            "usage": {"prompt_tokens": prompt, "completion_tokens": 100, "total_tokens": prompt + 100,
                      "prompt_tokens_details": prompt_details,
                      "completion_tokens_details": completion_details},
        }
        self.respond(200, response)

    def respond(self, status, response):
        encoded = json.dumps(response).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)


server = ThreadingHTTPServer((os.environ.get("TEST_SYNTHETIC_PROVIDER_BIND", "127.0.0.1"), 443), UsageFixture)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain("/tests/upstream.crt", "/tests/upstream.key")
server.socket = context.wrap_socket(server.socket, server_side=True)
print("DASWORK_SYNTHETIC_USAGE_HTTPS_READY", flush=True)
server.serve_forever()

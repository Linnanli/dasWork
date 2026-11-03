"""Local synthetic OpenAI Chat stream. No external network or price calculation."""
import json
import ssl
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class SessionFixture(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_POST(self):
        if self.path != "/v1/chat/completions" or self.headers.get("Authorization") != "Bearer native-price-fixture":
            self.send_error(400)
            return
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= 1048576:
            self.send_error(400)
            return
        body = json.loads(self.rfile.read(size))
        # Only the public model name and stream flag are retained; no prompt, headers or credentials.
        print("DASWORK_SESSION_SYNTHETIC_CALL " + json.dumps({"model": body["model"], "stream": body.get("stream", False)}), flush=True)
        identity = {"id": "chatcmpl-session-" + str(uuid.uuid4()), "created": int(time.time()), "model": body["model"]}
        usage = {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}
        self.send_response(200)
        if body.get("stream"):
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            for delta, finish in [({"role": "assistant", "content": "session-chain-ok"}, None), ({}, "stop")]:
                chunk = {**identity, "object": "chat.completion.chunk", "choices": [{"index": 0, "delta": delta, "finish_reason": finish}]}
                self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode())
            self.wfile.write(("data: " + json.dumps({**identity, "object": "chat.completion.chunk", "choices": [], "usage": usage}) + "\n\ndata: [DONE]\n\n").encode())
            self.wfile.flush()
        else:
            raw = json.dumps({**identity, "object": "chat.completion", "choices": [{"index": 0, "message": {"role": "assistant", "content": "session-chain-ok"}, "finish_reason": "stop"}], "usage": usage}).encode()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)


server = ThreadingHTTPServer(("127.0.0.1", 443), SessionFixture)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain("/tests/upstream.crt", "/tests/upstream.key")
server.socket = context.wrap_socket(server.socket, server_side=True)
print("DASWORK_SESSION_SYNTHETIC_READY", flush=True)
server.serve_forever()

"""Owned strict-TLS relay: preserve the existing Main/app-server path and select one real Native per request."""
from datetime import datetime, timezone
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import socket
import ssl
from uuid import UUID

if os.environ.get('DASWORK_NATIVE_MULTI_TEST') != 'true':
    raise SystemExit('Explicit owned Native multi fixture required')

root = Path('/test-native-faults')
context = ssl.create_default_context(cafile='/test-native/ca.crt')
hop = {'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade'}


class NativeConnection(http.client.HTTPSConnection):
    def __init__(self, target):
        super().__init__('native-management', 4000, timeout=90, context=context)
        self.target = target

    def connect(self):
        # Both owned nodes use the same qualified certificate. Verify that identity on both connections.
        self.sock = context.wrap_socket(socket.create_connection((self.target, 4000), timeout=90),
                                        server_hostname='native-management')


class Relay(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *_):
        pass  # Never retain request headers, URL text or model content.

    def do_POST(self):
        if self.path not in ('/v1/responses', '/responses') or self.headers.get('Transfer-Encoding'):
            self.send_error(404)
            return
        size = int(self.headers.get('Content-Length', '-1'))
        if size < 0 or size > 8 * 1024 * 1024:
            self.send_error(413)
            return
        plan = json.loads((root/'native-multi-route.json').read_text())
        assert set(plan) == {'id', 'node'} and str(UUID(plan['id'])) == plan['id']
        assert plan['node'] in ('primary', 'peer')
        target = 'native-management' if plan['node'] == 'primary' else 'native-peer'
        event = {'id': plan['id'], 'node': plan['node'], 'startedAt': datetime.now(timezone.utc).isoformat(),
                 'status': None, 'budgetMarker': False, 'responseBytes': 0}
        conn = NativeConnection(target)
        body = self.rfile.read(size)
        try:
            headers = {key: value for key, value in self.headers.items() if key.lower() not in hop | {'host'}}
            conn.request('POST', self.path, body=body, headers=headers)
            response = conn.getresponse()
            event['status'] = response.status
            self.send_response(response.status)
            for name, value in response.getheaders():
                if name.lower() not in hop:
                    self.send_header(name, value)
            self.send_header('Connection', 'close')
            self.end_headers()
            tail = b''
            while True:
                part = response.read1(65536)
                if not part:
                    break
                event['responseBytes'] += len(part)
                if response.status >= 400:
                    event['budgetMarker'] |= b'budget' in (tail+part).lower()
                    tail = part[-16:]
                self.wfile.write(part)
                self.wfile.flush()
            event['completed'] = True
        except Exception as error:
            event['failureClass'] = type(error).__name__
            raise
        finally:
            body = None
            conn.close()
            self.close_connection = True
            event['finishedAt'] = datetime.now(timezone.utc).isoformat()
            with (root/'native-multi-gateway-events.jsonl').open('a') as output:
                output.write(json.dumps(event)+'\n')


server = ThreadingHTTPServer(('0.0.0.0', 4000), Relay)
tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
tls.load_cert_chain('/test-native/server.crt', '/test-native/server.key')
server.socket = tls.wrap_socket(server.socket, server_side=True)
server.serve_forever()

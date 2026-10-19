"""Owned native TLS fixture. Observes sanitized routes; forwards native auth/license behavior unchanged."""
import json
import os
from pathlib import Path
import selectors
import socket
import socketserver
import subprocess
import threading


class Relay(socketserver.BaseRequestHandler):
    def handle(self):
        with socket.create_connection(('host.testcontainers.internal', int(os.environ['CONTROL_HOST_PORT'])), timeout=5) as remote:
            with selectors.DefaultSelector() as selector:
                selector.register(self.request, selectors.EVENT_READ, remote)
                selector.register(remote, selectors.EVENT_READ, self.request)
                while True:
                    for event, _ in selector.select(timeout=5):
                        data = event.fileobj.recv(65536)
                        if not data:
                            return
                        event.data.sendall(data)


class RelayServer(socketserver.ThreadingTCPServer):
    daemon_threads = True


class Observed:
    def __init__(self, app):
        self.app = app
        self.records = []

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            return await self.app(scope, receive, send)
        record = {'method': scope['method'], 'path': scope['path']}
        request = bytearray()
        response = bytearray()

        async def incoming():
            message = await receive()
            if scope['path'] == '/key/generate' and message['type'] == 'http.request':
                request.extend(message.get('body', b''))
            return message

        async def outgoing(message):
            if message['type'] == 'http.response.start':
                record['status'] = message['status']
            elif message['type'] == 'http.response.body' and record.get('status', 0) >= 400:
                response.extend(message.get('body', b'')[:65536 - len(response)])
            await send(message)

        try:
            await self.app(scope, incoming, outgoing)
        finally:
            if request:
                body = json.loads(request)
                fields = ('key_alias', 'models', 'allowed_routes', 'user_id', 'team_id', 'organization_id', 'tags', 'metadata')
                record['keySpecification'] = {key: body.get(key) for key in fields}
                record['premiumTagsRejected'] = (record.get('status') == 403 and b'This feature is only available for LiteLLM Enterprise users: tags.' in response)
            self.records.append(record)
            target = Path('/tmp/native-java-observations.json')
            pending = target.with_suffix('.pending')
            pending.write_text(json.dumps(self.records, separators=(',', ':')))
            pending.replace(target)


if __name__ == '__main__':
    import uvicorn
    from daswork_native_policy.app import create_app
    subprocess.run(['prisma', 'db', 'push', '--schema=/app/schema.prisma', '--skip-generate'], check=True)
    relay = RelayServer(('127.0.0.1', 0), Relay)
    thread = threading.Thread(target=relay.serve_forever, daemon=True)
    thread.start()
    os.environ['DASWORK_NATIVE_CONTROL_ORIGIN'] = 'https://localhost:' + str(relay.server_address[1])
    try:
        uvicorn.run(Observed(create_app()), host='0.0.0.0', port=8443, ssl_keyfile='/tests/server.key', ssl_certfile='/tests/server.crt', lifespan='on', log_level='warning')
    finally:
        relay.shutdown()
        relay.server_close()
        thread.join(5)

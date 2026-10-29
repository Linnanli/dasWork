"""Owned native TLS fixture. Observes sanitized routes; forwards native auth/license behavior unchanged."""
import json
import hashlib
import os
from datetime import datetime, timezone
from pathlib import Path
import selectors
import socket
import socketserver
import subprocess
import threading
import time


ERROR_CODES = ('NATIVE_AUTHENTICATION_TERMINATED', 'NATIVE_REQUEST_HOLD_AUTHORITY_UNAVAILABLE',
               'NATIVE_BACKGROUND_NOT_SUPPORTED', 'NATIVE_EXECUTION_DEADLINE_EXCEEDED')


def observed_at():
    return datetime.now(timezone.utc).isoformat()


def install_control_observation():
    """Test-only timing around unchanged native transport, including pre-server failures."""
    from contextvars import ContextVar
    from functools import wraps
    from daswork_native_policy import control
    local = threading.local()
    correlation = ContextVar('test_control_observation', default=None)
    lock = threading.Lock()
    records = []
    sequence = 0
    target = Path('/tmp/native-control-client-observations.json')
    target.write_text('[]')

    def begin(method, path, kind):
        nonlocal sequence
        with lock:
            sequence += 1
            identity = sequence
        route = ('EXECUTION_DEADLINE' if path.endswith('/execution-deadline') else
                 'ADMIT' if path.endswith(':admit') else
                 'REGISTER' if path == '/enterprise/internal/ai/native-request-registrations' else
                 'CLAIM' if path.endswith(':claim') else
                 'FINISH' if path.endswith(':finish') else 'OTHER')
        return {'id': identity, 'parentId': correlation.get(), 'kind': kind,
                'method': method if method in ('GET', 'POST') else 'OTHER',
                'route': route, 'startedAt': observed_at(), 'outcome': 'SUCCESS'}

    def finish(record, started):
        record.update(finishedAt=observed_at(), durationMs=round((time.monotonic() - started) * 1000))
        with lock:
            if len(records) < 5000:
                records.append(record)
            pending = target.with_suffix('.pending')
            pending.write_text(json.dumps(records, separators=(',', ':')))
            pending.replace(target)

    def failure(record, error):
        # Exception text can contain URLs or secrets. Retain only fixed class names.
        allowed = {'DenialUnavailable', 'TimeoutError', 'CancelledError', 'SSLError',
                   'ConnectionResetError', 'ConnectionRefusedError', 'RemoteDisconnected',
                   'IncompleteRead', 'OSError', 'ValueError'}
        name = type(error).__name__
        record.update(outcome='CANCELLED' if name == 'CancelledError' else 'FAILED',
                      exception=name if name in allowed else 'OTHER')

    def phase(owner, method, name):
        original = getattr(owner, method)

        @wraps(original)
        def observed(*args, **kwargs):
            record = getattr(local, 'record', None)
            if record is None:
                return original(*args, **kwargs)
            started = time.monotonic()
            record['phase'] = name
            timing = {'phase': name}
            try:
                result = original(*args, **kwargs)
                if name == 'HEADERS':
                    record['status'] = result.status
                return result
            except BaseException as error:
                failure(timing, error)
                raise
            finally:
                timing['durationMs'] = round((time.monotonic() - started) * 1000)
                record.setdefault('phases', []).append(timing)
        setattr(owner, method, observed)

    phase(control.http.client.HTTPSConnection, 'connect', 'CONNECT')
    phase(control.http.client.HTTPSConnection, 'request', 'REQUEST')
    phase(control.http.client.HTTPSConnection, 'getresponse', 'HEADERS')
    phase(control.http.client.HTTPResponse, 'read', 'BODY')
    original_sync = control.MtlsControlClient._exchange
    original_async = control.MtlsControlClient.exchange

    @wraps(original_sync)
    def exchange_sync(self, method, path, payload, maximum):
        record = begin(method, path, 'TRANSPORT')
        started = time.monotonic()
        local.record = record
        try:
            return original_sync(self, method, path, payload, maximum)
        except BaseException as error:
            failure(record, error)
            raise
        finally:
            local.record = None
            finish(record, started)

    @wraps(original_async)
    async def exchange_async(self, method, path, payload=None, maximum=8192):
        record = begin(method, path, 'ASYNC')
        started = time.monotonic()
        token = correlation.set(record['id'])
        try:
            return await original_async(self, method, path, payload, maximum)
        except BaseException as error:
            failure(record, error)
            raise
        finally:
            correlation.reset(token)
            finish(record, started)

    control.MtlsControlClient._exchange = exchange_sync
    control.MtlsControlClient.exchange = exchange_async


class StreamErrors:
    """Bounded parser: store fixed error categories, never model or arbitrary error text."""
    def __init__(self):
        self.pending = bytearray()
        self.discarding = False
        self.records = []

    def accept(self, body):
        self.pending.extend(body)
        while b'\n\n' in self.pending:
            frame, _, rest = self.pending.partition(b'\n\n')
            self.pending = bytearray(rest)
            if not self.discarding and len(frame) <= 65536:
                self.frame(frame)
            self.discarding = False
        if len(self.pending) > 65536:
            self.pending.clear()
            self.discarding = True

    def frame(self, frame):
        lines = frame.splitlines()
        event = next((line[6:].strip() for line in lines if line.startswith(b'event:')), b'')
        data = b'\n'.join(line[5:].strip() for line in lines if line.startswith(b'data:'))
        try:
            payload = json.loads(data)
        except (ValueError, UnicodeError):
            return
        known = ('error', 'response.failed', 'response.incomplete')
        kind = payload.get('type') if isinstance(payload, dict) else None
        event_name = event.decode('ascii', errors='ignore')
        if kind not in known and event_name not in known:
            return
        if len(self.records) < 16:
            self.records.append({'event': kind if kind in known else event_name,
                                 'observedAt': observed_at(),
                                 'categories': [code for code in ERROR_CODES if code.encode() in data]})


class Relay(socketserver.BaseRequestHandler):
    def handle(self):
        with socket.create_connection((os.environ.get('CONTROL_HOST', 'host.testcontainers.internal'), int(os.environ['CONTROL_HOST_PORT'])), timeout=5) as remote:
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
        record = {'method': scope['method'], 'path': scope['path'], 'startedAt': observed_at()}
        started = time.monotonic()
        request = bytearray()
        response = bytearray()
        stream = StreamErrors()

        async def incoming():
            message = await receive()
            if scope['path'] == '/key/generate' and message['type'] == 'http.request':
                request.extend(message.get('body', b''))
            return message

        async def outgoing(message):
            from daswork_native_policy.context import current_request
            captured = current_request()
            if captured is not None:
                fields = ('send_claimed', 'admission_closed', 'authentication_failed', 'execution_expired',
                          'execution_lease_sequence')
                record['policyState'] = {name: getattr(captured, name) for name in fields}
                code = captured.execution_failure_code
                record['policyState']['execution_failure_code'] = code if code in ERROR_CODES else None
            if message['type'] == 'http.response.start':
                record['status'] = message['status']
                record['stream'] = any(name.lower() == b'content-type' and b'text/event-stream' in value.lower()
                                       for name, value in message.get('headers', ()))
            elif message['type'] == 'http.response.body':
                if record.get('status', 0) >= 400:
                    response.extend(message.get('body', b'')[:65536 - len(response)])
                if record.get('stream'):
                    stream.accept(message.get('body', b''))
            await send(message)

        try:
            await self.app(scope, incoming, outgoing)
        finally:
            record['durationMs'] = round((time.monotonic() - started) * 1000)
            record['finishedAt'] = observed_at()
            if stream.records:
                record['streamErrors'] = stream.records
            if response:
                # Fixed public categories only: never retain arbitrary error text, model input or credentials.
                record['errorBodySha256'] = hashlib.sha256(response).hexdigest()
                categories = (*ERROR_CODES, 'budget', 'timeout', 'context',
                              'previous_response_id', 'team', 'organization', 'rate_limit', 'max_tokens')
                record['errorCategories'] = [value for value in categories if value.lower().encode() in response.lower()]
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

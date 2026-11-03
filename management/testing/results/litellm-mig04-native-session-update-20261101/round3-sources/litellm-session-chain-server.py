"""Isolated session-chain licence fixture. All authentication, budgets and Hook code are production code."""
import asyncio
import json
import os
from pathlib import Path
from uuid import UUID
from urllib.parse import urlsplit
from unittest.mock import patch

import uvicorn

database = urlsplit(os.environ.get("DATABASE_URL", ""))
if (os.environ.get("DASWORK_NATIVE_SESSION_CHAIN_TEST") != "1"
        or os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") != "1"
        or database.hostname != "native-postgres" or database.path != "/native_keys"):
    raise SystemExit("Mock licence requires the owned session-chain test database")

from litellm.proxy.auth.litellm_license import LicenseCheck
from daswork_native_policy.app import create_app


class SessionFaultBoundary:
    """Test-only transport barriers. Native authentication and the session Hook still run unchanged."""
    def __init__(self, app):
        self.app = app
        self.root = Path('/test-native-faults')

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or scope['method'] != 'POST':
            return await self.app(scope, receive, send)
        path = scope['path']
        if path == '/key/generate' and os.environ.get('DASWORK_NATIVE_SESSION_FAULTS_TEST') == 'true':
            # Both original durations stay equal. Actual native issuance happens later than Java issuance.
            await asyncio.sleep(8)
        if path == '/key/delete' and (self.root / 'delete-unavailable').exists():
            await send({'type': 'http.response.start', 'status': 503,
                        'headers': [(b'content-type', b'application/json')]})
            await send({'type': 'http.response.body', 'body': b'{"error":{"message":"Test transport unavailable"}}'})
            print('DASWORK_TEST_SESSION_DELETE_UNAVAILABLE', flush=True)
            return
        if path not in ('/responses', '/v1/responses'):
            return await self.app(scope, receive, send)
        try:
            marker = self.root / 'arm.json'
            identity = json.loads(marker.read_text())['id']
            if str(UUID(identity)) != identity:
                raise ValueError('Invalid owned gate identity')
            marker.unlink()
        except FileNotFoundError:
            return await self.app(scope, receive, send)
        # Model an already-received request waiting in the gateway. Main may close its
        # connection at Java expiry; the original body must still reach native parsing.
        buffered = []
        size = 0
        while True:
            message = await receive()
            if message['type'] != 'http.request':
                raise RuntimeError('Owned inference body was not received')
            buffered.append(message)
            size += len(message.get('body', b''))
            if size > 2 * 1024 * 1024:
                raise RuntimeError('Owned inference body exceeded fixture limit')
            if not message.get('more_body', False):
                break

        async def replay_receive():
            if buffered:
                return buffered.pop(0)
            return await receive()

        result = {'status': None, 'sessionCheckRejected': False, 'nativeAuthenticationRejected': False,
                  'nativeModelAuthorizationRejected': False}
        (self.root / (identity + '.arrived')).write_text('{}')
        deadline = asyncio.get_running_loop().time() + 110
        while not (self.root / (identity + '.release')).exists():
            if asyncio.get_running_loop().time() >= deadline:
                raise RuntimeError('Owned inference gate release timed out')
            await asyncio.sleep(0.025)

        async def observed(message):
            if message['type'] == 'http.response.start':
                result['status'] = message['status']
            elif message['type'] == 'http.response.body':
                # Retain only known public reason classes, never response text or request material.
                body = message.get('body', b'')
                result['sessionCheckRejected'] |= b'NATIVE_SESSION_CHECK_UNAVAILABLE' in body
                # Production deliberately replaces native authentication details with this public reason.
                result['nativeAuthenticationRejected'] |= b'NATIVE_AUTHENTICATION_TERMINATED' in body
                result['nativeModelAuthorizationRejected'] |= b'not available for this API key, or the model name is invalid' in body
            await send(message)

        try:
            await self.app(scope, replay_receive, observed)
        finally:
            (self.root / (identity + '.done')).write_text(json.dumps(result))


print("DASWORK TEST ONLY: MOCK ENTERPRISE LICENSE; NOT FORMAL ACCEPTANCE", flush=True)
with patch.object(LicenseCheck, "is_premium", return_value=True):
    app = create_app()
    if (os.environ.get('DASWORK_NATIVE_SESSION_FAULTS_TEST') == 'true'
            or os.environ.get('DASWORK_NATIVE_SESSION_ACCESS_TEST') == 'true'):
        app = SessionFaultBoundary(app)
    uvicorn.run(app, host="0.0.0.0", port=4000, lifespan="on",
                ssl_keyfile="/test-native/server.key", ssl_certfile="/test-native/server.crt")

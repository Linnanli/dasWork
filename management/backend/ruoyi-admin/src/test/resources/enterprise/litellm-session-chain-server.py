"""Isolated session-chain licence fixture. All authentication, budgets and Hook code are production code."""
import asyncio
from contextvars import ContextVar
import faulthandler
import json
import os
import re
from pathlib import Path
from uuid import UUID
from urllib.parse import urlsplit
from unittest.mock import patch

import uvicorn

database = urlsplit(os.environ.get("DATABASE_URL", ""))
if (os.environ.get("DASWORK_NATIVE_SESSION_CHAIN_TEST") != "1"
        or os.environ.get("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE") != "1"
        or database.hostname != "litellm-postgres" or database.path != "/native_keys"):
    raise SystemExit("Mock licence requires the owned session-chain test database")

_profile_startup_trace = os.environ.get('DASWORK_NATIVE_SESSION_SCENARIO') == 'NATIVE_PROFILE'
if _profile_startup_trace:
    # Stack names only, before heavyweight imports; never locals, credentials or request data.
    faulthandler.dump_traceback_later(75, repeat=False)
    print('DASWORK_PROFILE_STARTUP LICENSE_IMPORT', flush=True)
from litellm.proxy.auth.litellm_license import LicenseCheck
if _profile_startup_trace:
    print('DASWORK_PROFILE_STARTUP APP_IMPORT', flush=True)
from daswork_native_policy.app import create_app
if _profile_startup_trace:
    print('DASWORK_PROFILE_STARTUP APP_IMPORTED', flush=True)


_write_session = ContextVar("owned_write_session", default=None)


class SessionKeyWriteFaultBoundary:
    """Owned transport rejection before one native write; production result tracking remains in charge."""
    def __init__(self, app):
        self.app = app
        self.root = Path('/test-native-faults')

    async def __call__(self, scope, receive, send):
        if scope.get('type') != 'http' or scope.get('method') != 'POST' or scope.get('path') != '/key/update':
            return await self.app(scope, receive, send)
        buffered = []
        size = 0
        while True:
            message = await receive()
            if message['type'] != 'http.request':
                raise RuntimeError('Owned Key update body unavailable')
            buffered.append(message)
            size += len(message.get('body', b''))
            if size > 2 * 1024 * 1024:
                raise RuntimeError('Owned Key update exceeded fixture limit')
            if not message.get('more_body', False):
                break
        payload = json.loads(b''.join(message.get('body', b'') for message in buffered))
        restriction = set(payload) == {'key', 'models', 'blocked'}
        if restriction and (payload['models'] != [] or payload['blocked'] is not True):
            raise ValueError('Invalid owned Key restriction')
        session = _write_session.get() if restriction else payload['metadata']['dw_session_ref']
        if str(UUID(session)) != session:
            raise ValueError('Invalid owned Key update session')
        try:
            fault = json.loads((self.root / 'key-update-reject.json').read_text())
            step = fault.get('step', 'ALL')
            if step not in ('ALL', 'RESTRICT', 'FINAL'):
                raise ValueError('Invalid owned Key update rejection step')
            rejected = (fault['sessionRef'] == session
                        and step in ('ALL', 'RESTRICT' if restriction else 'FINAL'))
        except FileNotFoundError:
            rejected = False

        async def replay_receive():
            if buffered:
                return buffered.pop(0)
            return await receive()

        status = None

        async def observed(message):
            nonlocal status
            if message['type'] == 'http.response.start':
                status = message['status']
            await send(message)

        try:
            if rejected:
                await observed({'type': 'http.response.start', 'status': 403,
                                'headers': [(b'content-type', b'application/json')]})
                await observed({'type': 'http.response.body',
                                'body': b'{"error":{"message":"Owned test transport rejection"}}'})
            else:
                await self.app(scope, replay_receive, observed)
        finally:
            # No key, model request or response body enters this observation.
            with (self.root / 'key-update-observations.jsonl').open('a') as output:
                event = {'sessionRef': session, 'status': status, 'injected': rejected}
                if restriction:
                    event['step'] = 'RESTRICT'
                output.write(json.dumps(event) + '\n')


class SessionKeyResultFaultBoundary:
    """Lose a completed write receipt only at the owned Java/native transport boundary."""
    def __init__(self, app):
        self.app = app
        self.root = Path('/test-native-faults')

    async def __call__(self, scope, receive, send):
        prefix = '/daswork/native-session-key-permission'
        if (scope.get('type') != 'http' or scope.get('method') != 'POST'
                or scope.get('path') not in (prefix + ':write', prefix + ':observe')):
            return await self.app(scope, receive, send)
        buffered = []
        size = 0
        while True:
            message = await receive()
            if message['type'] != 'http.request':
                raise RuntimeError('Owned original result request unavailable')
            buffered.append(message)
            size += len(message.get('body', b''))
            if size > 2 * 1024 * 1024:
                raise RuntimeError('Owned original result request exceeded fixture limit')
            if not message.get('more_body', False):
                break
        payload = json.loads(b''.join(message.get('body', b'') for message in buffered))

        async def replay_receive():
            if buffered:
                return buffered.pop(0)
            return await receive()

        responses = []
        response_size = 0

        async def capture(message):
            nonlocal response_size
            response_size += len(message.get('body', b''))
            if response_size > 2 * 1024 * 1024:
                raise RuntimeError('Owned original result response exceeded fixture limit')
            responses.append(message)

        # The production handler authenticates, executes or observes the exact
        # original operation and records its result before this fixture can mask it.
        session = payload['scope']['metadata']['dw_session_ref']
        if str(UUID(session)) != session:
            raise ValueError('Invalid owned original result session')
        context = _write_session.set(session)
        try:
            await self.app(scope, replay_receive, capture)
        finally:
            _write_session.reset(context)
        status = next(message['status'] for message in responses if message['type'] == 'http.response.start')
        if status != 200:
            for message in responses:
                await send(message)
            return
        result = json.loads(b''.join(message.get('body', b'') for message in responses))
        try:
            masked = json.loads((self.root / 'key-result-unavailable.json').read_text())['sessionRef'] == session
        except FileNotFoundError:
            masked = False
        masked = masked and result['state'] == 'SUCCEEDED'
        event = {'sessionRef': session, 'intentId': result['intentId'], 'processId': result['processId'],
                 'action': scope['path'].removeprefix(prefix), 'originalState': result['state'],
                 'nativeStatus': result['nativeStatus'], 'deliveredStatus': 503 if masked else status}
        with (self.root / 'key-result-observations.jsonl').open('a') as output:
            output.write(json.dumps(event) + '\n')
        if masked:
            await send({'type': 'http.response.start', 'status': 503,
                        'headers': [(b'content-type', b'application/json')]})
            await send({'type': 'http.response.body',
                        'body': b'{"error":{"message":"Owned original result transport unavailable"}}'})
        else:
            for message in responses:
                await send(message)


class SessionFaultBoundary:
    """Test-only transport barriers. Native authentication and the session Hook still run unchanged."""
    def __init__(self, app):
        self.app = app
        self.root = Path('/test-native-faults')

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or scope['method'] != 'POST':
            return await self.app(scope, receive, send)
        path = scope['path']
        if os.environ.get('DASWORK_NATIVE_SESSION_SCENARIO') == 'SECURITY_REVOCATION':
            print('DASWORK_TEST_SESSION_GATE ' + json.dumps({
                'phase': 'REQUEST',
                'observedAt': int(__import__('time').time() * 1000),
                'route': 'responses' if path in ('/responses', '/v1/responses') else 'other',
                'armed': (self.root / 'arm.json').exists()
            }), flush=True)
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
        if os.environ.get('DASWORK_NATIVE_SESSION_BUDGET_TEST') == 'true':
            result['nativeBudgetRejected'] = False
        arrival = self.root / (identity + '.arrived')
        pending_arrival = self.root / (identity + '.arrived.tmp')
        pending_arrival.write_text("{}")
        pending_arrival.replace(arrival)
        if os.environ.get('DASWORK_NATIVE_SESSION_SCENARIO') == 'SECURITY_REVOCATION':
            print('DASWORK_TEST_SESSION_GATE ' + json.dumps({
                'phase': 'ARRIVED', 'gateId': identity,
                'observedAt': int(__import__('time').time() * 1000)
            }), flush=True)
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
                if 'nativeBudgetRejected' in result:
                    result['nativeBudgetRejected'] |= b'budget_exceeded' in body or b'Budget has been exceeded' in body
            await send(message)

        try:
            await self.app(scope, replay_receive, observed)
        finally:
            # Publish complete observations; a polling reader must never see a partially written JSON file.
            pending_result = self.root / (identity + '.done.tmp')
            pending_result.write_text(json.dumps(result))
            pending_result.replace(self.root / (identity + '.done'))


class SessionInferenceObservation:
    """Observe header presence and fixed public failure classes, never values or bodies."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get('type') != 'http' or scope.get('path') not in ('/v1/responses', '/responses'):
            return await self.app(scope, receive, send)
        headers = dict(scope.get('headers', []))
        authorization = headers.get(b'authorization', b'')
        result = {'authorizationPresent': bool(authorization),
                  'bearerPresent': authorization.lower().startswith(b'bearer '),
                  'status': None, 'failureClasses': []}
        markers = {b'No api key passed in.': 'MISSING_API_KEY',
                   b'Malformed API Key passed in.': 'MALFORMED_API_KEY',
                   b'NATIVE_AUTHENTICATION_TERMINATED': 'NATIVE_AUTHENTICATION_TERMINATED',
                   b'NATIVE_SESSION_CHECK_UNAVAILABLE': 'NATIVE_SESSION_CHECK_UNAVAILABLE',
                   b'budget_exceeded': 'NATIVE_BUDGET_EXCEEDED',
                   b'Budget has been exceeded': 'NATIVE_BUDGET_EXCEEDED'}

        async def observed(message):
            if message['type'] == 'http.response.start':
                result['status'] = message['status']
            elif message['type'] == 'http.response.body':
                body = message.get('body', b'')
                for marker, name in markers.items():
                    if marker in body and name not in result['failureClasses']:
                        result['failureClasses'].append(name)
            await send(message)

        try:
            await self.app(scope, receive, observed)
        finally:
            print('DASWORK_SESSION_INFERENCE_AUTH ' + json.dumps(result), flush=True)


print("DASWORK TEST ONLY: MOCK ENTERPRISE LICENSE; NOT FORMAL ACCEPTANCE", flush=True)
if os.environ.get('DASWORK_NATIVE_SESSION_SCENARIO') == 'COMPACTION':
    # One stack-only diagnostic for the owned startup gap; no locals, bodies or credentials.
    faulthandler.dump_traceback_later(75, repeat=False)
with patch.object(LicenseCheck, "is_premium", return_value=True):
    app = create_app()
    if _profile_startup_trace:
        faulthandler.cancel_dump_traceback_later()
        print('DASWORK_PROFILE_STARTUP APP_CREATED', flush=True)
    if os.environ.get('DASWORK_NATIVE_SESSION_ACCESS_TEST') == 'true':
        writer = app._ingress._key_permission
        if writer is None:
            raise RuntimeError('Owned session Key writer unavailable')
        writer._app = SessionKeyWriteFaultBoundary(writer._app)
        app = SessionKeyResultFaultBoundary(app)
    if (os.environ.get('DASWORK_NATIVE_SESSION_FAULTS_TEST') == 'true'
            or os.environ.get('DASWORK_NATIVE_SESSION_ACCESS_TEST') == 'true'
            or (os.environ.get('DASWORK_NATIVE_SESSION_SCENARIO') == 'NATIVE_PROFILE'
                and os.environ.get('DASWORK_NATIVE_PROFILE_SCENARIO') in ('SESSION_CHECK_RECOVERY', 'LOGOUT_RECOVERY', 'LOGOUT_REJECTION'))
            or os.environ.get('DASWORK_NATIVE_SESSION_SCENARIO') in ('SECURITY_REVOCATION', 'PROVIDER_RECOVERY')):
        app = SessionFaultBoundary(app)
    if os.environ.get('DASWORK_NATIVE_SESSION_SCENARIO') == 'SECURITY_REVOCATION':
        print('DASWORK_TEST_SESSION_GATE ' + json.dumps({
            'phase': 'SETUP', 'enabled': isinstance(app, SessionFaultBoundary)
        }), flush=True)
    if os.environ.get('DASWORK_NATIVE_SESSION_SCENARIO') == 'PROVIDER_RECOVERY':
        from provider_recovery_faults import ProviderRecoveryFaultBoundary
        app = ProviderRecoveryFaultBoundary(app)
    if os.environ.get('DASWORK_NATIVE_BUDGET_RECOVERY_TEST') == 'true':
        from budget_recovery_faults import BudgetRecoveryFaultBoundary
        app = BudgetRecoveryFaultBoundary(app)
    if os.environ.get('DASWORK_NATIVE_BUDGET_CYCLE_TEST') == 'true':
        from budget_cycle_clock import BudgetCycleClockBoundary
        app = BudgetCycleClockBoundary(app)
    app = SessionInferenceObservation(app)
    uvicorn.run(app, host="0.0.0.0", port=4000, lifespan="on",
                ssl_keyfile="/test-native/server.key", ssl_certfile="/test-native/server.crt")
if os.environ.get('DASWORK_NATIVE_SESSION_SCENARIO') == 'COMPACTION':
    faulthandler.cancel_dump_traceback_later()

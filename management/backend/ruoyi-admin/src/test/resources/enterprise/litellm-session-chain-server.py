"""Isolated session-chain licence fixture. All authentication, budgets and Hook code are production code."""
import asyncio
import faulthandler
import json
import os
import re
import subprocess
import sys
from contextvars import ContextVar
from hashlib import sha256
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

bundled_tag_budget = Path("/app/daswork/tag-budget-manifest.json").is_file()
temporary_tag_budget = os.environ.get("DASWORK_NATIVE_TAG_BUDGET_PENDING_SCHEMA_TEST") == "true"
if bundled_tag_budget:
    if (temporary_tag_budget or os.environ.get("DASWORK_NATIVE_SESSION_SCENARIO") != "NATIVE_PROFILE"
            or not os.environ.get("DASWORK_NATIVE_PROFILE_SCENARIO", "").startswith("BUDGET_")):
        raise SystemExit("Bundled Tag budget requires the owned native budget profile and product maintenance command")
    # Prisma has initialized the owned database. There are no existing Tag periods to reconcile.
    subprocess.run([
        sys.executable, "-m", "daswork_native_policy.tag_budget", "upgrade",
    ], input="{}", text=True, check=True)
elif temporary_tag_budget:
    if os.environ.get("DASWORK_NATIVE_CALENDAR_SCENARIO") != "SCHEDULED_BUDGET_CYCLE":
        raise SystemExit("Tag budget candidate schema requires the isolated scheduled calendar")
    subprocess.run([
        "prisma", "db", "execute", "--schema=/app/schema.prisma",
        "--file=/app/daswork-a04-test/tag-budget-pending.sql",
    ], check=True)

_profile_startup_trace = os.environ.get('DASWORK_NATIVE_SESSION_SCENARIO') == 'NATIVE_PROFILE'
_hook_load = _profile_startup_trace and os.environ.get('DASWORK_NATIVE_PROFILE_SCENARIO') == 'HOOK_LOAD'
_observe_stop_budget = _profile_startup_trace and os.environ.get('DASWORK_NATIVE_PROFILE_SCENARIO') == 'BUDGET_CANCELLATION'
_stop_budget_trace = ContextVar('stop_budget_trace', default=None)
if _profile_startup_trace:
    # Stack names only, before heavyweight imports; never locals, credentials or request data.
    faulthandler.dump_traceback_later(75, repeat=False)
    print('DASWORK_PROFILE_STARTUP LICENSE_IMPORT', flush=True)
from litellm.proxy.auth.litellm_license import LicenseCheck
if _profile_startup_trace:
    print('DASWORK_PROFILE_STARTUP APP_IMPORT', flush=True)
from daswork_native_policy.app import create_app
if _hook_load:
    import time
    from contextvars import ContextVar
    from daswork_native_policy.control import HttpsControlClient
    from daswork_native_policy.session import SessionPolicy

    phase = ContextVar('hook_load_phase', default=None)
    deployment_hook = SessionPolicy.async_pre_call_deployment_hook
    exchange = HttpsControlClient.exchange

    async def timed_deployment_hook(self, kwargs, call_type):
        reset = phase.set(getattr(call_type, 'value', call_type))
        try:
            return await deployment_hook(self, kwargs, call_type)
        finally:
            phase.reset(reset)

    async def timed_exchange(self, *args, **kwargs):
        start = time.perf_counter()
        try:
            return await exchange(self, *args, **kwargs)
        finally:
            sample = {'phase': phase.get(), 'totalMs': (time.perf_counter() - start) * 1000}
            print('DASWORK_TEST_HOOK_LOAD ' + json.dumps(sample), flush=True)

    SessionPolicy.async_pre_call_deployment_hook = timed_deployment_hook
    HttpsControlClient.exchange = timed_exchange
    print('DASWORK_TEST_HOOK_SOURCE ' + sys.modules[HttpsControlClient.__module__].__file__, flush=True)
if _profile_startup_trace:
    print('DASWORK_PROFILE_STARTUP APP_IMPORTED', flush=True)


class SessionKeyWriteFaultBoundary:
    """Inject a rejection or lose a successful native Key update response in the isolated fixture."""
    def __init__(self, app):
        self.app = app
        self.root = Path('/test-native-faults')

    def matches(self, name, session):
        try:
            return json.loads((self.root / name).read_text())['sessionRef'] == session
        except FileNotFoundError:
            return False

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
        session = payload.get('metadata', {}).get('dw_session_ref')
        async def replay_receive():
            return buffered.pop(0) if buffered else await receive()
        if session is None:
            return await self.app(scope, replay_receive, send)
        if str(UUID(session)) != session:
            raise ValueError('Invalid owned Key update session')
        rejected = self.matches('key-update-reject.json', session)
        mask = self.matches('key-result-unavailable.json', session)
        status = None
        delivered = None

        async def observed(message):
            nonlocal status, delivered
            if message['type'] == 'http.response.start':
                status = message['status']
                delivered = 503 if status == 200 and mask else status
                if delivered != status:
                    message = {'type': 'http.response.start', 'status': delivered,
                               'headers': [(b'content-type', b'application/json')]}
            elif delivered != status:
                if message.get('more_body', False):
                    return
                message = {'type': 'http.response.body', 'body': b'{"error":{"message":"Owned response unavailable"}}'}
            await send(message)

        try:
            if rejected:
                await observed({'type': 'http.response.start', 'status': 403,
                                'headers': [(b'content-type', b'application/json')]})
                await observed({'type': 'http.response.body', 'body': b'{"error":{"message":"Owned rejection"}}'})
            else:
                await self.app(scope, replay_receive, observed)
        finally:
            with (self.root / 'key-update-observations.jsonl').open('a') as output:
                output.write(json.dumps({'sessionRef': session, 'status': status, 'injected': rejected,
                                         'deliveredStatus': delivered}) + '\n')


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

        hook_authentication_rejected = False

        async def observed(message):
            nonlocal hook_authentication_rejected
            if message['type'] == 'http.response.start':
                result['status'] = message['status']
            elif message['type'] == 'http.response.body':
                # Retain only known public reason classes, never response text or request material.
                body = message.get('body', b'')
                result['sessionCheckRejected'] |= b'NATIVE_SESSION_CHECK_UNAVAILABLE' in body
                hook_authentication_rejected |= b'NATIVE_SESSION_AUTHENTICATION_REQUIRED' in body
                result['nativeAuthenticationRejected'] |= b'Key is blocked.' in body
                result['nativeModelAuthorizationRejected'] |= (
                    b'not available for this API key, or the model name is invalid' in body
                    or b'Team member not allowed to access model.' in body
                )
                if 'nativeBudgetRejected' in result:
                    result['nativeBudgetRejected'] |= b'budget_exceeded' in body or b'Budget has been exceeded' in body
            await send(message)

        try:
            await self.app(scope, replay_receive, observed)
        finally:
            result['nativeAuthenticationRejected'] |= (
                result['status'] == 401 and not hook_authentication_rejected and not result['sessionCheckRejected']
            )
            # Publish complete observations; a polling reader must never see a partially written JSON file.
            pending_result = self.root / (identity + '.done.tmp')
            pending_result.write_text(json.dumps(result))
            pending_result.replace(self.root / (identity + '.done'))


class SessionKeyCreationBoundary:
    """Hold the real native response after the Key is created and before Java sees its identity."""
    def __init__(self, app):
        self.app = app
        self.root = Path('/test-native-faults')

    async def __call__(self, scope, receive, send):
        if (scope.get('type'), scope.get('method'), scope.get('path')) != ('http', 'POST', '/key/generate'):
            return await self.app(scope, receive, send)
        print('DASWORK_TEST_SESSION_KEY_GENERATE', flush=True)
        try:
            arm = self.root / 'creation-arm'
            identity = arm.read_text()
            if str(UUID(identity)) != identity:
                raise ValueError('Invalid owned Key creation gate')
            arm.unlink()
        except FileNotFoundError:
            return await self.app(scope, receive, send)

        async def hold(message):
            if message['type'] == 'http.response.start':
                (self.root / (identity + '.arrived')).write_text(str(message['status']))
                deadline = asyncio.get_running_loop().time() + 20
                while not (self.root / (identity + '.release')).exists():
                    if asyncio.get_running_loop().time() >= deadline:
                        raise RuntimeError('Owned Key creation gate expired')
                    await asyncio.sleep(0.02)
            await send(message)

        await self.app(scope, receive, hold)


class TeamWriteTransportBoundary:
    """Break the HTTP transport only after the native Team write returns success."""
    def __init__(self, app):
        self.app = app
        self.arm = Path('/test-native-faults/team-transport-arm')

    async def __call__(self, scope, receive, send):
        if (scope.get('type'), scope.get('method'), scope.get('path')) != ('http', 'POST', '/team/update'):
            return await self.app(scope, receive, send)
        try:
            mode = self.arm.read_text()
            self.arm.unlink()
        except FileNotFoundError:
            mode = 'NORMAL'
        if mode not in ('NORMAL', 'TIMEOUT', 'DISCONNECT'):
            raise ValueError('Invalid owned Team transport fault')
        print('DASWORK_TEST_TEAM_TRANSPORT ' + json.dumps({'phase': 'request', 'mode': mode}), flush=True)

        async def observed(message):
            if message['type'] == 'http.response.start':
                status = message['status']
                print('DASWORK_TEST_TEAM_TRANSPORT ' + json.dumps(
                    {'phase': 'response', 'mode': mode, 'status': status}), flush=True)
                if status == 200 and mode == 'TIMEOUT':
                    await asyncio.sleep(13)
                if status == 200 and mode == 'DISCONNECT':
                    await send(message)
                    await send({'type': 'http.response.body', 'body': b'{', 'more_body': True})
                    raise ConnectionAbortedError('Owned Team response interrupted after native success')
            await send(message)

        await self.app(scope, receive, observed)


def reservation_snapshot(reservation):
    if not isinstance(reservation, dict):
        return None
    return {'callbackBound': reservation.get('callback_bound') is True,
            'finalized': reservation.get('finalized') is True,
            'reservedCost': reservation.get('reserved_cost'), 'inputCost': reservation.get('input_cost'),
            'entryCount': len(reservation.get('entries') or [])}


def observe_stop_budget_cleanup():
    from litellm.proxy import common_request_processing as processing

    cleanup = processing.ProxyBaseLLMRequestProcessing.finalize_streaming_generator_cleanup
    partial_billing = processing._bill_partial_streamed_spend_on_disconnect

    async def observed_partial_billing(request_data, response):
        outcome = await partial_billing(request_data, response)
        trace = _stop_budget_trace.get()
        if trace is not None:
            trace['partialBillingDispatchedSuccess'] = outcome
        return outcome

    async def observed_cleanup(request, request_data, response, stream_completed=False, client_disconnected=False,
                               user_api_key_dict=None, proxy_logging_obj=None):
        trace = _stop_budget_trace.get()
        if trace is None:
            return await cleanup(request, request_data, response, stream_completed, client_disconnected,
                                 user_api_key_dict, proxy_logging_obj)
        chunks = getattr(response, 'chunks', None)
        call_id = request_data.get('litellm_call_id')
        reservation = getattr(user_api_key_dict, 'budget_reservation', None)
        stream = {'responseType': type(response).__name__, 'streamCompleted': stream_completed,
                  'clientDisconnected': client_disconnected,
                  'chunkListLength': len(chunks) if isinstance(chunks, list) else None,
                  'providerCompletedResponse': getattr(response, 'completed_response', None) is not None,
                  'callIdSha256': sha256(call_id.encode()).hexdigest() if isinstance(call_id, str) else None,
                  'before': reservation_snapshot(reservation)}
        trace['streamCleanup'] = stream
        try:
            return await cleanup(request, request_data, response, stream_completed, client_disconnected,
                                 user_api_key_dict, proxy_logging_obj)
        finally:
            stream['after'] = reservation_snapshot(reservation)

    processing._bill_partial_streamed_spend_on_disconnect = observed_partial_billing
    processing.ProxyBaseLLMRequestProcessing.finalize_streaming_generator_cleanup = staticmethod(observed_cleanup)


class SessionInferenceObservation:
    """Observe header presence and fixed public failure classes, without retaining bodies."""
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
        observe_disconnect = _observe_stop_budget
        observe_scheduled_budget = (_profile_startup_trace
                                    and os.environ.get('DASWORK_NATIVE_PROFILE_SCENARIO') == 'BUDGET_SCHEDULE')
        if observe_disconnect:
            result['clientDisconnected'] = False
            result['responseEnded'] = False
        markers = {b'No api key passed in.': 'MISSING_API_KEY',
                   b'Malformed API Key passed in.': 'MALFORMED_API_KEY',
                   b'NATIVE_SESSION_AUTHENTICATION_REQUIRED': 'NATIVE_SESSION_AUTHENTICATION_REQUIRED',
                   b'NATIVE_SESSION_CHECK_UNAVAILABLE': 'NATIVE_SESSION_CHECK_UNAVAILABLE',
                   b'budget_exceeded': 'NATIVE_BUDGET_EXCEEDED',
                   b'Budget has been exceeded': 'NATIVE_BUDGET_EXCEEDED',
                   b'Budget enforcement unavailable: the budget reservation could not': 'NATIVE_BUDGET_BACKEND_UNAVAILABLE',
                   b'Budget enforcement unavailable: current spend could not be verified': 'NATIVE_BUDGET_BACKEND_UNAVAILABLE'}
        if (os.environ.get('DASWORK_NATIVE_SESSION_SCENARIO') == 'NATIVE_PROFILE'
                and os.environ.get('DASWORK_NATIVE_PROFILE_SCENARIO') == 'AUTH_RECOVERY'):
            markers[b'response.failed'] = 'SSE_RESPONSE_FAILED'
            markers[b'all_deployments_in_cooldown'] = 'NATIVE_DEPLOYMENT_COOLDOWN'
            markers[b'All deployments for selected model are in cooldown'] = 'NATIVE_DEPLOYMENT_COOLDOWN'
            try:
                fault = Path('/test-native-faults/authentication-fault').read_text()
            except FileNotFoundError:
                fault = ''
            if fault == 'GATEWAY_401':
                # Let the native authenticator reject a syntactically valid, unissued Key.
                scope = {**scope, 'headers': [(name, value) for name, value in scope['headers'] if name != b'authorization']
                         + [(b'authorization', b'Bearer sk-owned-unissued-session-fixture')]}

        async def observed_receive():
            message = await receive()
            if message['type'] == 'http.disconnect':
                result['clientDisconnected'] = True
            return message

        async def observed(message):
            if message['type'] == 'http.response.start':
                result['status'] = message['status']
            elif message['type'] == 'http.response.body':
                body = message.get('body', b'')
                for marker, name in markers.items():
                    if marker in body and name not in result['failureClasses']:
                        result['failureClasses'].append(name)
                if observe_scheduled_budget and result['status'] == 422:
                    budget = re.search(rb'Budget has been exceeded! [Tt][Aa][Gg]=[^ ,]+ '
                                       rb'Current cost: ([0-9.eE+\-]+), '
                                       rb'(?:Estimated request cost: ([0-9.eE+\-]+), )?'
                                       rb'Max budget: ([0-9.eE+\-]+)', body)
                    if budget:
                        cost, estimate, maximum = budget.groups()
                        result['tagBudget'] = {'currentCost': float(cost), 'maximum': float(maximum),
                                               'estimatedCost': float(estimate) if estimate else None}
            await send(message)
            if observe_disconnect and message['type'] == 'http.response.body' and not message.get('more_body'):
                result['responseEnded'] = True

        trace_token = _stop_budget_trace.set(result) if observe_disconnect else None
        try:
            await self.app(scope, observed_receive if observe_disconnect else receive, observed)
        finally:
            if trace_token is not None:
                _stop_budget_trace.reset(trace_token)
                result['reservationAtRequestEnd'] = reservation_snapshot(scope.get('state', {}).get('budget_reservation'))
            print('DASWORK_SESSION_INFERENCE_AUTH ' + json.dumps(result), flush=True)


print("DASWORK TEST ONLY: MOCK ENTERPRISE LICENSE; NOT FORMAL ACCEPTANCE", flush=True)
if os.environ.get('DASWORK_NATIVE_SESSION_SCENARIO') == 'COMPACTION':
    # One stack-only diagnostic for the owned startup gap; no locals, bodies or credentials.
    faulthandler.dump_traceback_later(75, repeat=False)
with patch.object(LicenseCheck, "is_premium", return_value=True):
    app = create_app()
    if _observe_stop_budget:
        observe_stop_budget_cleanup()
    if _profile_startup_trace:
        faulthandler.cancel_dump_traceback_later()
        print('DASWORK_PROFILE_STARTUP APP_CREATED', flush=True)
    profile = os.environ.get('DASWORK_NATIVE_SESSION_SCENARIO') == 'NATIVE_PROFILE'
    profile_scenario = os.environ.get('DASWORK_NATIVE_PROFILE_SCENARIO')
    key_delivery = profile and profile_scenario in ('KEY_DELIVERY_RACE', 'KEY_DELIVERY_CRASH')
    if os.environ.get('DASWORK_NATIVE_SESSION_ACCESS_TEST') == 'true' or key_delivery:
        app = SessionKeyWriteFaultBoundary(app)
    if key_delivery:
        app = SessionKeyCreationBoundary(app)
    if (os.environ.get('DASWORK_NATIVE_SESSION_SCENARIO') == 'NATIVE_PROFILE'
            and os.environ.get('DASWORK_NATIVE_PROFILE_SCENARIO') == 'TEAM_TRANSPORT'):
        app = TeamWriteTransportBoundary(app)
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

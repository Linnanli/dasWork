"""Owned transport faults around real native Tag budget handlers; never fake a write ACK."""
import json
import os
import re
from pathlib import Path


class BudgetRecoveryFaultBoundary:
    def __init__(self, app):
        if os.environ.get('DASWORK_NATIVE_BUDGET_RECOVERY_TEST') != 'true':
            raise RuntimeError('Explicit owned budget recovery opt-in required')
        self.app = app
        self.root = Path('/test-native-faults')

    async def __call__(self, scope, receive, send):
        if (scope.get('type') != 'http' or scope.get('method') != 'POST'
                or scope.get('path') not in ('/tag/update', '/tag/info')):
            return await self.app(scope, receive, send)
        buffered = []
        size = 0
        while True:
            message = await receive()
            if message['type'] != 'http.request':
                raise RuntimeError('Owned budget request unavailable')
            buffered.append(message)
            size += len(message.get('body', b''))
            if size > 256 * 1024:
                raise RuntimeError('Owned budget request exceeds fixture limit')
            if not message.get('more_body', False):
                break
        payload = json.loads(b''.join(message.get('body', b'') for message in buffered))

        async def replay_receive():
            return buffered.pop(0) if buffered else await receive()

        writing = scope['path'] == '/tag/update' and set(payload) == {'name', 'max_budget'}
        native_id = payload.get('name') if writing else None
        if scope['path'] == '/tag/info' and len(payload.get('names', [])) == 1:
            native_id = payload['names'][0]
        if not isinstance(native_id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', native_id):
            return await self.app(scope, replay_receive, send)
        try:
            fault = json.loads((self.root / 'budget-recovery-fault.json').read_text())
        except FileNotFoundError:
            fault = {}
        mode = fault.get('mode') if fault.get('nativeId') == native_id else None
        written = self.root / ('budget-recovery-written-' + native_id)
        reading_failed = not writing and mode == 'READ_AFTER_WRITE' and written.exists()
        responses = []
        response_size = 0

        async def capture(message):
            nonlocal response_size
            response_size += len(message.get('body', b''))
            if response_size > 256 * 1024:
                raise RuntimeError('Owned budget response exceeds fixture limit')
            responses.append(message)

        native_status = None
        if not reading_failed:
            # The unchanged native handler authenticates and commits before any ACK can be hidden.
            await self.app(scope, replay_receive, capture)
            native_status = next(m['status'] for m in responses if m['type'] == 'http.response.start')
            if writing and native_status == 200:
                written.write_text('{}')
        masked = writing and mode == 'MASK_ACK' and native_status == 200
        delivered_status = 503 if masked or reading_failed else native_status
        event = {'nativeId': native_id, 'action': 'WRITE' if writing else 'READ',
                 'nativeStatus': native_status, 'deliveredStatus': delivered_status,
                 'injected': masked or reading_failed}
        # No bearer, credentials, arbitrary body, response content or Key enters this observation.
        with (self.root / 'budget-recovery-observations.jsonl').open('a') as output:
            output.write(json.dumps(event) + '\n')
        if masked or reading_failed:
            await send({'type': 'http.response.start', 'status': 503,
                        'headers': [(b'content-type', b'application/json')]})
            await send({'type': 'http.response.body',
                        'body': b'{"error":{"message":"Owned budget transport unavailable"}}'})
        else:
            for message in responses:
                await send(message)

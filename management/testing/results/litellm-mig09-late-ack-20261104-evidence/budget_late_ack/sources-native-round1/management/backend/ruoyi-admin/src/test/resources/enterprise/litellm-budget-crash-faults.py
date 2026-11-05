"""Owned real native budget crash barriers. No native or business success response is synthesized."""
import asyncio
import json
import os
import re
from pathlib import Path


class BudgetRecoveryFaultBoundary:
    # The dedicated Compose override loads this through the existing test-only wrapper slot.
    def __init__(self, app):
        if os.environ.get('DASWORK_NATIVE_BUDGET_CRASH_TEST') != 'true':
            raise RuntimeError('Explicit owned native budget crash fixture required')
        self.app = app
        self.root = Path('/test-native-faults')

    def record(self, value):
        descriptor = os.open(self.root / 'budget-crash-events.jsonl', os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(descriptor, 'a') as output:
            output.write(json.dumps(value) + '\n')
            output.flush()
            os.fsync(output.fileno())

    async def __call__(self, scope, receive, send):
        if scope.get('type') != 'http':
            return await self.app(scope, receive, send)
        if scope.get('method') != 'POST' or scope.get('path') != '/tag/update':
            if scope.get('path') in ('/responses', '/v1/responses', '/chat/completions', '/v1/chat/completions'):
                self.record({'stage': 'INFERENCE_ENTERED'})
            return await self.app(scope, receive, send)
        messages = []
        size = 0
        while True:
            message = await receive()
            if message['type'] != 'http.request':
                raise RuntimeError('Owned budget body unavailable')
            messages.append(message)
            size += len(message.get('body', b''))
            if size > 256 * 1024:
                raise RuntimeError('Owned budget body exceeds limit')
            if not message.get('more_body', False):
                break
        payload = json.loads(b''.join(message.get('body', b'') for message in messages))

        async def replay():
            return messages.pop(0) if messages else await receive()

        native_id = payload.get('name') if set(payload) == {'name', 'max_budget'} else None
        if not isinstance(native_id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', native_id):
            return await self.app(scope, replay, send)
        self.record({'stage': 'WRITE_ENTERED', 'nativeId': native_id})
        marker = self.root / 'budget-crash-plan.json'
        plan = json.loads(marker.read_text()) if marker.exists() else None
        if plan is None or plan.get('nativeId') != native_id:
            return await self.app(scope, replay, send)
        if plan.get('phase') not in ('BEFORE_NATIVE', 'AFTER_NATIVE') or not re.fullmatch(r'[a-f0-9-]{36}', plan.get('id', '')):
            raise RuntimeError('Invalid owned budget crash plan')
        marker.unlink()
        base = {'id': plan['id'], 'nativeId': native_id, 'phase': plan['phase']}
        captured = []
        response_size = 0

        async def capture(message):
            nonlocal response_size
            response_size += len(message.get('body', b''))
            if response_size > 256 * 1024:
                raise RuntimeError('Owned budget response exceeds limit')
            captured.append(message)

        if plan['phase'] == 'AFTER_NATIVE':
            await self.app(scope, replay, capture)
            status = next(message['status'] for message in captured if message['type'] == 'http.response.start')
            self.record({**base, 'stage': 'NATIVE_COMPLETED', 'nativeStatus': status})
            if status != 200:
                for message in captured:
                    await send(message)
                return
        self.record({**base, 'stage': 'HELD'})
        # The test kills this exact container. A missing kill fails closed and cannot fabricate an ACK.
        try:
            async with asyncio.timeout(20):
                while not (self.root / (plan['id'] + '-release')).exists():
                    await asyncio.sleep(0.02)
        except TimeoutError:
            self.record({**base, 'stage': 'HOLD_EXPIRED'})
        else:
            self.record({**base, 'stage': 'RELEASED_WITHOUT_ACK'})
        await send({'type': 'http.response.start', 'status': 503, 'headers': [(b'content-type', b'application/json')]})
        await send({'type': 'http.response.body', 'body': b'{"error":"Owned native crash barrier ended without acknowledgement"}'})

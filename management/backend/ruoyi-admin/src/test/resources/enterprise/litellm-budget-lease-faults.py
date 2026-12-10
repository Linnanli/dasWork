"""Owned native write barriers for real Java worker lease handoff. No budget data is fabricated."""
import asyncio
import json
import os
import re
import time
from pathlib import Path


class BudgetRecoveryFaultBoundary:
    def __init__(self, app):
        if os.environ.get('DASWORK_NATIVE_BUDGET_LEASE_TEST') != 'true':
            raise RuntimeError('Explicit owned budget worker lease fixture required')
        self.app = app
        self.root = Path('/test-native-faults')

    def record(self, value):
        descriptor = os.open(self.root / 'budget-lease-events.jsonl', os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(descriptor, 'a') as output:
            output.write(json.dumps({**value, 'atMillis': int(time.time() * 1000)}) + '\n')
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
                raise RuntimeError('Owned budget request unavailable')
            messages.append(message)
            size += len(message.get('body', b''))
            if size > 256 * 1024:
                raise RuntimeError('Owned budget request exceeds limit')
            if not message.get('more_body', False):
                break
        payload = json.loads(b''.join(message.get('body', b'') for message in messages))

        async def replay():
            return messages.pop(0) if messages else await receive()

        native_id = payload.get('name') if set(payload) == {'name', 'max_budget'} else None
        if not isinstance(native_id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', native_id):
            return await self.app(scope, replay, send)
        self.record({'stage': 'WRITE_ENTERED', 'nativeId': native_id})
        marker = self.root / 'budget-lease-plan.json'
        plan = json.loads(marker.read_text()) if marker.exists() else None
        if plan is None or plan.get('nativeId') != native_id:
            return await self.app(scope, replay, send)
        if plan.get('phase') not in ('BEFORE_COMMIT', 'AFTER_COMMIT') or not re.fullmatch(r'[a-f0-9-]{36}', plan.get('id', '')):
            raise RuntimeError('Invalid owned budget lease plan')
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

        async def actual_write():
            await self.app(scope, replay, capture)
            status = next(m['status'] for m in captured if m['type'] == 'http.response.start')
            self.record({**base, 'stage': 'NATIVE_COMPLETED', 'nativeStatus': status})
            return status

        if plan['phase'] == 'AFTER_COMMIT' and await actual_write() != 200:
            for message in captured:
                await send(message)
            return
        self.record({**base, 'stage': 'HELD'})
        try:
            async with asyncio.timeout(120):
                while not (self.root / (plan['id'] + '-release')).exists():
                    await asyncio.sleep(0.02)
        except TimeoutError:
            self.record({**base, 'stage': 'HOLD_EXPIRED'})
            await self.failure(send)
            return
        self.record({**base, 'stage': 'RELEASED'})
        if plan['phase'] == 'BEFORE_COMMIT':
            await actual_write()
            for message in captured:
                await send(message)
            self.record({**base, 'stage': 'RESPONSE_FORWARDED'})
        else:
            # The old Java process resumes with a missing ACK; native write/authentication already ran.
            self.record({**base, 'stage': 'ACK_MASKED', 'deliveredStatus': 503})
            await self.failure(send)

    @staticmethod
    async def failure(send):
        await send({'type': 'http.response.start', 'status': 503, 'headers': [(b'content-type', b'application/json')]})
        await send({'type': 'http.response.body', 'body': b'{"error":"Owned budget worker lease transport fault"}'})

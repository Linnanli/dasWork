"""Read-only snapshots of actual worker-local cache objects; no cache reads, writes or invalidation calls."""
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path


class NativeMultiObservation:
    def __init__(self, app):
        if os.environ.get('DASWORK_NATIVE_MULTI_TEST') != 'true':
            raise RuntimeError('Explicit owned Native multi observer required')
        self.app = app
        self.node = os.environ['DASWORK_NATIVE_MULTI_NODE']
        if self.node not in ('primary', 'peer'):
            raise RuntimeError('Owned Native node required')
        self.root = Path('/test-native-faults')

    def snapshot(self, fingerprint=None):
        from litellm.proxy import proxy_server
        auth = proxy_server.user_api_key_cache
        local = auth.key_object_cache.in_memory_cache.cache_dict
        return {'node': self.node, 'pid': os.getpid(), 'observedAt': datetime.now(timezone.utc).isoformat(),
                'coordinationRedisAttached': proxy_server.redis_usage_cache is not None,
                'authRedisAttached': auth.redis_cache is not None and auth.key_object_cache.redis_cache is not None,
                'spendRedisAttached': proxy_server.spend_counter_cache.redis_cache is not None,
                'localAuthObjectCount': len(local),
                'requestKeyPresentInLocalCache': fingerprint in local if fingerprint else None,
                'modelCount': len(proxy_server.llm_model_list or [])}

    async def __call__(self, scope, receive, send):
        if scope.get('type') != 'http':
            return await self.app(scope, receive, send)
        inference = scope.get('path') in ('/responses', '/v1/responses')
        health = scope.get('path') == '/health/liveliness'
        fingerprint = None
        if inference:
            for key, value in scope.get('headers', []):
                if key.lower() == b'authorization' and value.startswith(b'Bearer '):
                    fingerprint = sha256(value[7:]).hexdigest()
        status = None

        async def observed(message):
            nonlocal status
            if message['type'] == 'http.response.start':
                status = message['status']
            await send(message)

        try:
            await self.app(scope, receive, observed)
        finally:
            if inference or health:
                state = self.snapshot(fingerprint)
                state['status'] = status
                temporary = self.root/(self.node+'-cache-state.tmp')
                temporary.write_text(json.dumps(state)+'\n')
                temporary.replace(self.root/(self.node+'-cache-state.json'))
                if inference:
                    with (self.root/(self.node+'-cache-events.jsonl')).open('a') as output:
                        output.write(json.dumps(state)+'\n')

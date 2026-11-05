"""Read-only isolated ProcessIngress route probe; downstream is a reachability marker, not native deletion."""
from pathlib import Path
import sys, asyncio, json, hashlib
sys.dont_write_bytecode = True
root = Path(__file__).resolve().parents[5]
sys.path.insert(0, str(root/'management/litellm-runtime/native-policy-v1'))
from daswork_native_policy.process import ProcessControl, ProcessIngress

async def main():
    control = ProcessControl()
    control.start('synthetic-owned-route-probe-no-network')
    entered = []
    async def downstream(scope, receive, send):
        entered.append((scope['method'], scope['path']))
        await send({'type':'http.response.start','status':204,'headers':[]})
        await send({'type':'http.response.body','body':b''})
    app = ProcessIngress(downstream, control)
    result = []
    for method, path, expected in [('GET','/credentials/by_name/dw-provider-42-managed',204),
                                   ('PATCH','/credentials/dw-provider-42-managed',204),
                                   ('DELETE','/credentials/dw-provider-42-managed',404),
                                   ('DELETE','/credentials/dw-provider-42-c8',204)]:
        messages = []
        async def receive(): return {'type':'http.request','body':b'{}','more_body':False}
        async def send(message): messages.append(message)
        previous = len(entered)
        await app({'type':'http','method':method,'path':path,'headers':[]}, receive, send)
        status = messages[0]['status']
        body = b''.join(message.get('body',b'') for message in messages)
        assert status == expected
        result.append({'method':method,'nameKind':'LEGACY_REVISION' if path.endswith('-c8') else 'CURRENT_MANAGED',
                       'status':status,'delegated':len(entered)>previous,
                       'errorCode':json.loads(body).get('error') if body else None})
    return {'scope':'Isolated source ProcessIngress route reachability; no native handlers, HTTP server, credentials or inference',
            'sourceSha256':hashlib.sha256((root/'management/litellm-runtime/native-policy-v1/daswork_native_policy/process.py').read_bytes()).hexdigest(),
            'checks':result,'nativeDeletePerformed':False,'productionModified':False}
value = asyncio.run(main())
target = root/'management/testing/results/litellm-mig08-deletion-concurrency-20261104-evidence/managed-credential-ingress-probe.json'
assert not target.exists()
target.write_text(json.dumps(value,indent=2)+'\n')
print(json.dumps(value))

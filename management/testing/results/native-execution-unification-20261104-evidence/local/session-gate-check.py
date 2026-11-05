import ast, asyncio, contextlib, io, json, os, tempfile
from pathlib import Path
from uuid import UUID, uuid4
root=Path('/Users/nallylin/Documents/code/dasCowork')
source=root/'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-session-chain-server.py'
prior=root/'management/testing/results/native-execution-unification-20261104-evidence/security_revocation/sources-native-round1/management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-session-chain-server.py'
class RemoveAddedObservation(ast.NodeTransformer):
 def visit_If(self,node):
  if any(isinstance(x,ast.Constant) and isinstance(x.value,str) and x.value.startswith('DASWORK_TEST_SESSION_GATE ') for x in ast.walk(node)) and len(node.body)==1 and isinstance(node.body[0],ast.Expr):
   return None
  return self.generic_visit(node)
new=ast.parse(source.read_text())
assert ast.dump(RemoveAddedObservation().visit(new),include_attributes=False)==ast.dump(ast.parse(prior.read_text()),include_attributes=False)
node=next(n for n in ast.parse(source.read_text()).body if isinstance(n,ast.ClassDef) and n.name=='SessionFaultBoundary')
namespace={'asyncio':asyncio,'json':json,'os':os,'Path':Path,'UUID':UUID}
exec(compile(ast.Module(body=[node],type_ignores=[]),str(source),'exec'),namespace)
Boundary=namespace['SessionFaultBoundary']
async def run():
 os.environ['DASWORK_NATIVE_SESSION_SCENARIO']='SECURITY_REVOCATION'
 count=0
 with tempfile.TemporaryDirectory(prefix='daswork-gate-observer-') as folder:
  directory=Path(folder)
  async def downstream(scope,receive,send):
   nonlocal count
   count+=1
   request=await receive()
   assert request['body']==b'credential-probe-sentinel'
   await send({'type':'http.response.start','status':401,'headers':[]})
   await send({'type':'http.response.body','body':b'NATIVE_SESSION_CHECK_UNAVAILABLE'})
  boundary=Boundary(downstream);boundary.root=directory
  async def receive():return {'type':'http.request','body':b'credential-probe-sentinel','more_body':False}
  for path in ['/responses','/v1/responses']:
   identity=str(uuid4());(directory/'arm.json').write_text(json.dumps({'id':identity}))
   received=[]
   async def send(event):received.append(event)
   task=asyncio.create_task(boundary({'type':'http','method':'POST','path':path},receive,send))
   for _ in range(100):
    if (directory/(identity+'.arrived')).exists():break
    await asyncio.sleep(.005)
   assert (directory/(identity+'.arrived')).exists()
   assert not task.done() and not received
   old=count
   (directory/(identity+'.release')).write_text('')
   await asyncio.wait_for(task,2)
   assert count==old+1 and received[0]['status']==401
   result=json.loads((directory/(identity+'.done')).read_text())
   assert result['sessionCheckRejected'] is True
  received=[]
  async def send(event):received.append(event)
  await boundary({'type':'http','method':'POST','path':'/v1/responses'},receive,send)
  assert received[0]['status']==401 and count==3
  (directory/'delete-unavailable').write_text('')
  received=[]
  await boundary({'type':'http','method':'POST','path':'/key/delete'},receive,send)
  assert received[0]['status']==503 and count==3
captured=io.StringIO()
with contextlib.redirect_stdout(captured):asyncio.run(run())
assert 'credential-probe-sentinel' not in captured.getvalue()
events=[json.loads(line.split('DASWORK_TEST_SESSION_GATE ',1)[1]) for line in captured.getvalue().splitlines() if line.startswith('DASWORK_TEST_SESSION_GATE ')]
assert [event['phase'] for event in events].count('ARRIVED')==2
print(json.dumps({'ok':True,'gatedOriginalPaths':2,'ungatedPassThrough':True,'originalDeleteFault':True,'originalBehaviorAstUnchangedAfterRemovingOnlyNewPrintStatements':True,'credentialBodyLogged':False,'observations':events}))

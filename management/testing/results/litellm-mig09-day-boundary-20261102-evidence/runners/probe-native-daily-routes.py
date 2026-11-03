from pathlib import Path
import hashlib,json,subprocess,time
r=Path('/Users/nallylin/Documents/code/dasCowork')
o=r/'management/testing/results/litellm-mig09-day-boundary-20261102-evidence'
image='sha256:73cabae0c6144b2fef98302977d56464721ab8568e4a8225cc6c203ef9c8328b'
def docker(args):return subprocess.check_output(['docker',*args],text=True)
before=docker(['ps','-a','--format','{{json .}}'])
(o/'route-probe-docker-before.jsonl').write_text(before)
script='''
import hashlib,json
from importlib.metadata import distribution
from litellm.proxy import proxy_server
root=distribution('litellm').locate_file('litellm')
names=['proxy/proxy_server.py','proxy/management_endpoints/daily_activity_routes.py','proxy/management_endpoints/daily_activity_scopes.py','proxy/management_endpoints/common_daily_activity.py']
print('DAILY_ROUTE_PROBE '+json.dumps({'routes':[{'path':r.path,'methods':sorted(r.methods)} for r in proxy_server.app.routes if hasattr(r,'path') and '/daily/activity' in r.path and any(x in r.path for x in ['organization','tag'])], 'sources':{n:hashlib.sha256((root/n).read_bytes()).hexdigest() for n in names}}))
'''
args=['run','--rm','--network','none','--label','com.daswork.test-run=9da41102','--env','LITELLM_LOCAL_MODEL_COST_MAP=True','--entrypoint','/app/.venv/bin/python',image,'-c',script]
started=time.monotonic();p=subprocess.run(['docker',*args],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=90)
(o/'native-daily-route-probe.log').write_text(p.stdout)
proof={'exitCode':p.returncode,'elapsedSeconds':round(time.monotonic()-started,2),'imageId':image,'command':['docker',*args]}
if p.returncode==0:
 line=next(x for x in p.stdout.splitlines() if x.startswith('DAILY_ROUTE_PROBE '));proof['observation']=json.loads(line[len('DAILY_ROUTE_PROBE '):])
 proof['sourceMatchesCheckout']={n:hashlib.sha256((r/'reference-projects/litellm/litellm'/n).read_bytes()).hexdigest()==h for n,h in proof['observation']['sources'].items()}
after=docker(['ps','-a','--format','{{json .}}']);(o/'route-probe-docker-after.jsonl').write_text(after)
def states(raw):return {x['ID']:{k:x[k] for k in ['Names','Image','State']} for x in map(json.loads,raw.splitlines())}
proof['dockerPreserved']=states(before)==states(after);proof['remainingContainers']=docker(['ps','-a','--filter','label=com.daswork.test-run=9da41102','--format','{{.ID}}']).splitlines()
(o/'native-daily-route-probe.json').write_text(json.dumps(proof,indent=2)+'\n')
print(json.dumps(proof))

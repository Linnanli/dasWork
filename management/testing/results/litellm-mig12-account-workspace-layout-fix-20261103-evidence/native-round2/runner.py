from pathlib import Path
import subprocess,os,json,time,uuid,hashlib
root=Path('/Users/nallylin/Documents/code/dasCowork'); tmp=Path('/private/tmp/dascowork-account-layout-fix-20261103'); out=root/'management/testing/results/litellm-mig12-account-workspace-layout-fix-20261103-evidence/native-round2'
assert not (out/'run-meta.json').exists()
label=uuid.uuid4().hex[:8]
def docker(*args): return subprocess.check_output(['/usr/local/bin/docker',*args],text=True)
def snap():
 ids=docker('ps','-aq').split()
 if not ids:return {}
 rows=json.loads(docker('inspect',*ids))
 return {r['Id']:{'name':r['Name'],'image':r['Image'],'state':r['State']['Status'],'running':r['State']['Running'],'ports':r['HostConfig']['PortBindings']} for r in rows}
before=snap();(out/'docker-before.json').write_text(json.dumps(before,indent=2)+'\n')
settings={'MANAGEMENT_NATIVE_BROWSER':'true','MANAGEMENT_NATIVE_HEALTH':'true','MANAGEMENT_NATIVE_SESSION':'true','MANAGEMENT_NATIVE_SESSION_SCENARIO':'DEFAULT','MANAGEMENT_TEST_RUN_ID':label,'MANAGEMENT_NATIVE_IMAGE':'daswork/litellm-native-policy:mig09-private-statistics-20261102','MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID':'sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53'}
for k in ['MANAGEMENT_NATIVE_CALENDAR','MANAGEMENT_NATIVE_LOG_WRITER','MANAGEMENT_NATIVE_BUDGET_RECOVERY','MANAGEMENT_NATIVE_BUDGET_CYCLE','MANAGEMENT_NATIVE_SESSION_ACCESS','MANAGEMENT_NATIVE_SESSION_BUDGET','MANAGEMENT_NATIVE_SESSION_FAULTS','MANAGEMENT_NATIVE_TAG_USAGE']:settings[k]='false'
settings['MANAGEMENT_NATIVE_CALENDAR_SCENARIO']='BUDGET_CYCLE'
env={**os.environ,**settings};env['PATH']='/usr/local/opt/openssl@3/bin:'+env.get('PATH','')+':/usr/local/bin'
command=[str(root/'management/frontend/node_modules/.bin/playwright'),'test','--config',str(tmp/'playwright-round2.config.ts'),'--project=chromium','--workers=1','--retries=0']
meta={'state':'RUNNING','label':label,'command':command,'settings':settings,'scope':'Actual complete Electron existing conversation normal mouse click; account layout CSS fix; no paid supplier calls'}
(out/'run-meta.json').write_text(json.dumps(meta,indent=2)+'\n')
print(json.dumps({'state':'RUNNING','label':label}),flush=True); started=time.monotonic()
with (out/'actual.log').open('wb') as log:
 child=subprocess.Popen(command,cwd=root/'management/frontend',env=env,stdout=log,stderr=subprocess.STDOUT)
 observed=set();last_state=None
 while child.poll() is None:
  try:
   ids=docker('ps','-a','--filter','label=com.daswork.test-run='+label,'--filter','label=com.docker.compose.service=native-management','--format','{{.ID}}').split()
   if ids:
    state=json.loads(docker('inspect','--format','{{json .State}}',ids[0]));health=state.get('Health',{})
    public={'elapsedSeconds':round(time.monotonic()-started,2),'status':state.get('Status'),'healthStatus':health.get('Status'),'failingStreak':health.get('FailingStreak'),'healthProbes':health.get('Log',[])}
    signature=(public['status'],public['healthStatus'],public['failingStreak'])
    if signature!=last_state:
     with (out/'native-health-observations.jsonl').open('a') as h:h.write(json.dumps(public)+'\n')
     last_state=signature
    elapsed=time.monotonic()-started
    stage=next((s for s in [210,180,120,60] if elapsed>=s and s not in observed),None)
    if stage is not None:
     observed.add(stage)
     rows=json.loads(docker('inspect','--format','{{json .Config.Env}}',ids[0]));secrets=[v.split('=',1)[1] for v in rows if '=' in v and any(k in v.split('=',1)[0].upper() for k in ['PASSWORD','KEY','SECRET','DATABASE_URL'])]
     raw=subprocess.check_output(['/usr/local/bin/docker','logs','--tail','160',ids[0]],text=True,stderr=subprocess.STDOUT)
     for value in sorted(secrets,key=len,reverse=True):
      if len(value)>5:raw=raw.replace(value,'<redacted>')
     raw=__import__('re').sub(r'sk-[A-Za-z0-9_-]+','<redacted>',raw)
     (out/f'native-startup-{stage}s-sanitized.log').write_text(raw)
  except Exception as error:
   with (out/'observation-errors.jsonl').open('a') as e:e.write(json.dumps({'type':type(error).__name__})+'\n')
  time.sleep(3)
 code=child.wait()
 class Completed: returncode=code
 run=Completed()
meta.update(state='FINISHED',exitCode=run.returncode,elapsedSeconds=round(time.monotonic()-started,2));(out/'run-meta.json').write_text(json.dumps(meta,indent=2)+'\n')
after=snap();(out/'docker-after.json').write_text(json.dumps(after,indent=2)+'\n')
remaining={kind:docker(*args,'--filter','label=com.daswork.test-run='+label,'--format','{{.Name}}' if kind=='volumes' else '{{.ID}}').split() for kind,args in [('containers',['ps','-a']),('networks',['network','ls']),('volumes',['volume','ls'])]}
seal=json.loads((out/'source-and-build-seal.json').read_text()); mismatch=[rel for rel,h in seal.items() if hashlib.sha256((root/rel).read_bytes()).hexdigest()!=h]
closure={'originalDockerResourcesUnchanged':before==after,'beforeCount':len(before),'afterCount':len(after),'ownedResourcesRemaining':remaining,'sourceOrBuildDifferences':mismatch}
(out/'closure.json').write_text(json.dumps(closure,indent=2)+'\n')
print(json.dumps({'run':meta,'closure':closure},ensure_ascii=False),flush=True)
assert before==after and all(not v for v in remaining.values()) and not mismatch
raise SystemExit(run.returncode)

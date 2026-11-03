from pathlib import Path
import subprocess,os,json,time,uuid,hashlib
root=Path('/Users/nallylin/Documents/code/dasCowork'); tmp=Path('/private/tmp/dascowork-account-pointer-live-20261103'); out=root/'management/testing/results/litellm-mig12-account-workspace-pointer-20261103-evidence/round2'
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
env={**os.environ,**settings};env['PATH']=env.get('PATH','')+':/usr/local/bin'
command=[str(root/'management/frontend/node_modules/.bin/playwright'),'test','--config',str(tmp/'playwright-round2.config.ts'),'--project=chromium','--workers=1','--retries=0']
meta={'state':'RUNNING','label':label,'command':command,'settings':settings,'scope':'Actual complete Electron existing conversation normal mouse click; no production changes or paid supplier calls'}
(out/'run-meta.json').write_text(json.dumps(meta,indent=2)+'\n')
print(json.dumps({'state':'RUNNING','label':label}),flush=True); started=time.monotonic()
with (out/'actual.log').open('wb') as log:
 run=subprocess.run(command,cwd=root/'management/frontend',env=env,stdout=log,stderr=subprocess.STDOUT)
meta.update(state='FINISHED',exitCode=run.returncode,elapsedSeconds=round(time.monotonic()-started,2));(out/'run-meta.json').write_text(json.dumps(meta,indent=2)+'\n')
after=snap();(out/'docker-after.json').write_text(json.dumps(after,indent=2)+'\n')
remaining={kind:docker(*args,'--filter','label=com.daswork.test-run='+label,'--format','{{.Name}}' if kind=='volumes' else '{{.ID}}').split() for kind,args in [('containers',['ps','-a']),('networks',['network','ls']),('volumes',['volume','ls'])]}
seal=json.loads((out/'source-and-build-seal.json').read_text()); mismatch=[rel for rel,h in seal.items() if hashlib.sha256((root/rel).read_bytes()).hexdigest()!=h]
closure={'originalDockerResourcesUnchanged':before==after,'beforeCount':len(before),'afterCount':len(after),'ownedResourcesRemaining':remaining,'sourceOrBuildDifferences':mismatch}
(out/'closure.json').write_text(json.dumps(closure,indent=2)+'\n')
print(json.dumps({'run':meta,'closure':closure},ensure_ascii=False),flush=True)
assert before==after and all(not v for v in remaining.values()) and not mismatch
raise SystemExit(run.returncode)

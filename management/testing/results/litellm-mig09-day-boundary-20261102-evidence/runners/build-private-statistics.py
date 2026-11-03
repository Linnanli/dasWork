from pathlib import Path
import json,subprocess,time,hashlib
r=Path('/Users/nallylin/Documents/code/dasCowork');o=r/'management/testing/results/litellm-mig09-day-boundary-20261102-evidence'
old='daswork/litellm-native-policy:mig04-disjoint-team-20261101-cqv54187'
new='daswork/litellm-native-policy:mig09-private-statistics-20261102'
def output(args):return subprocess.check_output(args,text=True)
assert output(['docker','image','inspect','--format','{{.Id}}',old]).strip()=='sha256:73cabae0c6144b2fef98302977d56464721ab8568e4a8225cc6c203ef9c8328b'
before=output(['docker','ps','-a','--format','{{json .}}']);(o/'private-statistics-docker-before.jsonl').write_text(before)
commands=[]
def run(name,args):
 started=time.monotonic()
 with (o/(name+'.log')).open('wb') as f:p=subprocess.run(args,stdout=f,stderr=subprocess.STDOUT,cwd=r)
 v={'name':name,'command':args,'exitCode':p.returncode,'elapsedSeconds':round(time.monotonic()-started,2)};commands.append(v);(o/'private-statistics-commands.json').write_text(json.dumps(commands,indent=2)+'\n');print(json.dumps(v),flush=True);return p.returncode
tests=str(r/'management/litellm-runtime/native-policy-v1/tests')+':/tests:ro'
common=['docker','run','--rm','--network','none','--label','com.daswork.test-run=bda41102','--env','LITELLM_LOCAL_MODEL_COST_MAP=True','--env','PYTHONPATH=/tests:/opt/daswork-policy','--volume',tests,'--entrypoint','/app/.venv/bin/python']
assert run('private-statistics-original-regression',common+[old,'-m','unittest','test_process.ProcessTests.test_daily_statistics_and_csv_require_master_preserve_query_and_native_denial','-v'])==1
assert run('private-statistics-image-build',['docker','build','--network=none','--pull=false','--build-arg','NATIVE_RUNTIME='+old,'-t',new,'management/litellm-runtime/native-policy-v1'])==0
image=output(['docker','image','inspect','--format','{{.Id}}',new]).strip();(o/'private-statistics-image.json').write_text(json.dumps({'tag':new,'imageId':image,'baseTag':old,'baseImageId':'sha256:73cabae0c6144b2fef98302977d56464721ab8568e4a8225cc6c203ef9c8328b','productionProcessSha256':hashlib.sha256((r/'management/litellm-runtime/native-policy-v1/daswork_native_policy/process.py').read_bytes()).hexdigest()},indent=2)+'\n')
assert run('private-statistics-process-tests',common+[new,'-m','unittest','discover','-s','/tests','-p','test_process.py','-v'])==0
after=output(['docker','ps','-a','--format','{{json .}}']);(o/'private-statistics-docker-after.jsonl').write_text(after)
def states(raw):return {x['ID']:{k:x[k] for k in ['Names','Image','State']} for x in map(json.loads,raw.splitlines())}
left=output(['docker','ps','-a','--filter','label=com.daswork.test-run=bda41102','--format','{{.ID}}']).splitlines()
assert states(before)==states(after) and not left
(o/'private-statistics-docker-preservation.json').write_text(json.dumps({'originalIdentityImageStateUnchanged':True,'originalCount':len(states(before)),'remainingContainers':left},indent=2)+'\n')

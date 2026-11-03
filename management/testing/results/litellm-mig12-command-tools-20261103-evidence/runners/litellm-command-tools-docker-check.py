from pathlib import Path
import json,subprocess,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork')
out=root/'management/testing/results/litellm-mig12-command-tools-20261103-evidence'
def docker(*args):return subprocess.check_output(['docker',*args],text=True)
def snapshot():
 rows=json.loads(docker('inspect',*docker('ps','-aq').split()))
 return {r['Id']:{'name':r['Name'],'image':r['Image'],'state':r['State']['Status'],'running':r['State']['Running'],'ports':r['HostConfig']['PortBindings']} for r in rows}
before=json.loads((out/'native-round1-docker-original.json').read_text());after=snapshot()
assert before==after
resources={}
for p in sorted(out.glob('native-round*-meta.json')):
 run=json.loads(p.read_text())
 if 'environment' not in run:continue
 assert run['state']=='FINISHED'
 label='com.daswork.test-run='+run['environment']['MANAGEMENT_TEST_RUN_ID']
 remaining={'containers':docker('ps','-aq','--filter','label='+label).split(),
            'networks':docker('network','ls','-q','--filter','label='+label).split(),
            'volumes':docker('volume','ls','-q','--filter','label='+label).split()}
 assert not any(remaining.values()),label
 resources[label]=remaining
 assert json.loads((out/(p.name.replace('-meta.json','-docker-original.json'))).read_text())==before
result={'status':'PASSED','originalContainers':len(before),'originalRunning':sum(r['running'] for r in before.values()),
 'allOriginalIdentitiesImagesStatesAndPortsUnchanged':True,'allRoundOpeningSnapshotsEqual':True,'newContainersRemaining':[],
 'finalLabelResourceQueries':resources}
(out/'docker-final.json').write_text(json.dumps(after,indent=2)+'\n')
(out/'docker-preservation-check.json').write_text(json.dumps(result,indent=2)+'\n')
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps(result))

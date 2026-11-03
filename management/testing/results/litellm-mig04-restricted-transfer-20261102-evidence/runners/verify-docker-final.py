from pathlib import Path
import json,subprocess
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig04-restricted-transfer-20261102-evidence'
metas=[json.loads(p.read_text()) for p in sorted(out.glob('browser-round*-meta.json'))];assert metas and all(m['state']=='FINISHED' for m in metas)
def docker(*args):return subprocess.check_output(['docker',*args],text=True)
raw=docker('ps','-a','--format','{{json .}}');(out/'docker-after-final.jsonl').write_text(raw)
before=[json.loads(l) for l in (out/'round1-docker-before.jsonl').read_text().splitlines()];after=[json.loads(l) for l in raw.splitlines()]
def minimal(items):return {v['ID']:{k:v[k] for k in ['ID','Image','State','Names']} for v in items}
assert minimal(before)==minimal(after)
resources={}
for label in [m['environment']['MANAGEMENT_TEST_RUN_ID'] for m in metas]:
 owned={}
 for kind,args,fmt in [('containers',['ps','-a'],'{{.ID}}'),('networks',['network','ls'],'{{.ID}}'),('volumes',['volume','ls'],'{{.Name}}')]:
  owned[kind]=docker(*args,'--filter',f'label=com.daswork.test-run={label}','--format',fmt).splitlines();assert not owned[kind],(label,kind,owned[kind])
 resources[label]=owned
report={'beforeCount':len(before),'afterCount':len(after),'runningBefore':sum(v['State']=='running' for v in before),'runningAfter':sum(v['State']=='running' for v in after),'baselineIdentityImageAndStateUnchanged':True,'ownedResourcesRemaining':resources};assert report['beforeCount']==28 and report['runningAfter']==8
(out/'docker-preservation-check-final.json').write_text(json.dumps(report,indent=2)+'\n');print(report)

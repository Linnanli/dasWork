from pathlib import Path
import json,subprocess,shutil,sys
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-admission-preparation-retirement-20261103-evidence'
ids=subprocess.check_output(['/usr/local/bin/docker','ps','-aq']).decode().split();rows=json.loads(subprocess.check_output(['/usr/local/bin/docker','inspect',*ids])) if ids else []
current={r['Id']:{'name':r['Name'],'image':r['Image'],'status':r['State']['Status'],'running':r['State']['Running'],'ports':r['HostConfig']['PortBindings']} for r in rows}
if sys.argv[1]=='before':
 assert len(current)==28 and sum(x['running'] for x in current.values())==8
 p=out/'docker-before.json';assert not p.exists();p.write_text(json.dumps(current,indent=2)+'\n');print(json.dumps({'containers':28,'running':8}))
else:
 before=json.loads((out/'docker-before.json').read_text());missing=sorted(set(before)-set(current));changed=[n for n in before if n in current and before[n]!=current[n]];new=sorted(set(current)-set(before));result={'originalContainers':len(before),'originalRunning':sum(x['running'] for x in before.values()),'missingOriginalContainers':missing,'changedOriginalContainers':changed,'newRemainingContainers':new,'preserved':not missing and not changed}
 (out/'docker-after.json').write_text(json.dumps(current,indent=2)+'\n');(out/'docker-preservation-check.json').write_text(json.dumps(result,indent=2)+'\n');assert result['preserved'] and not new,result;print(json.dumps(result))
shutil.copy2(__file__,out/'runners'/Path(__file__).name)

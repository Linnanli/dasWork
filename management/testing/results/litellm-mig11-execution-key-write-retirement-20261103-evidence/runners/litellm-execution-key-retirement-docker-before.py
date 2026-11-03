from pathlib import Path
import json,subprocess,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-execution-key-write-retirement-20261103-evidence'
def docker(*args):return subprocess.check_output(['/usr/local/bin/docker',*args])
ids=docker('ps','-aq').decode().split();rows=json.loads(docker('inspect',*ids)) if ids else []
current={r['Id']:{'name':r['Name'],'image':r['Image'],'status':r['State']['Status'],'running':r['State']['Running'],'ports':r['HostConfig']['PortBindings']} for r in rows};assert len(current)==28 and sum(x['running'] for x in current.values())==8
(out/'docker-before.json').write_text(json.dumps(current,indent=2)+'\n')
tag='daswork/litellm-native-policy:mig09-private-statistics-20261102';r=json.loads(docker('image','inspect',tag))[0];assert r['Id']=='sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53'
pin={'tag':tag,'id':r['Id'],'created':r['Created'],'platform':r['Os']+'/'+r['Architecture']};(out/'native-image-before-http.json').write_text(json.dumps(pin,indent=2)+'\n')
shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps({'containers':len(current),'running':8,'image':pin}))

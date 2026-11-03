from pathlib import Path
import json,subprocess,sys,datetime,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-execution-key-write-retirement-20261103-evidence'
def docker(*args):return subprocess.check_output(['/usr/local/bin/docker',*args])
before=json.loads((out/'docker-before.json').read_text());pin=json.loads((out/'native-image-before-http.json').read_text())
ids=docker('ps','-aq').decode().split();rows=json.loads(docker('inspect',*ids)) if ids else []
if sys.argv[1]=='live':
    native=[r for r in rows if r['Id'] not in before and r['Config']['Image']==pin['tag']]
    if not native:
        print(json.dumps({'nativePublicHttpContainerPresent':False}));sys.exit(0)
    assert len(native)==1
    r=native[0];assert r['Image']==pin['id']
    data={'observedAtUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'imageMatchesPinnedId':True,'native':{'id':r['Id'],'name':r['Name'],'image':r['Image'],'imageTag':r['Config']['Image'],'status':r['State']['Status'],'running':r['State']['Running'],'ports':r['NetworkSettings']['Ports'],'testcontainersLabels':{k:v for k,v in (r['Config']['Labels'] or {}).items() if k.startswith('org.testcontainers')}},'scope':'Actual public HTTP test native container; environment values excluded'}
    runtime=out/'native-public-http-runtime-round2.json'
    if runtime.exists():
        prior=json.loads(runtime.read_text());assert prior['native']['id']==data['native']['id'];print(json.dumps({'alreadyCaptured':True,'imageMatchesPinnedId':True}))
    else:
        runtime.write_text(json.dumps(data,indent=2)+'\n');print(json.dumps(data))
else:
    current={r['Id']:{'name':r['Name'],'image':r['Image'],'status':r['State']['Status'],'running':r['State']['Running'],'ports':r['HostConfig']['PortBindings']} for r in rows}
    (out/'docker-after.json').write_text(json.dumps(current,indent=2)+'\n')
    missing=sorted(set(before)-set(current));changed=[i for i in before if i in current and current[i]!=before[i]];new=sorted(set(current)-set(before))
    result={'originalContainers':len(before),'originalRunning':sum(x['running'] for x in before.values()),'missingOriginalContainers':missing,'changedOriginalContainers':changed,'newRemainingContainers':new,'preserved':not missing and not changed}
    (out/'docker-preservation-check.json').write_text(json.dumps(result,indent=2)+'\n');assert result['preserved'] and not new,result;print(json.dumps(result))
    image=json.loads(docker('image','inspect',pin['tag']))[0];assert image['Id']==pin['id'];(out/'native-image-after-http.json').write_text(json.dumps({'tag':pin['tag'],'id':image['Id'],'unchanged':True},indent=2)+'\n')
(out/'runners').mkdir(exist_ok=True);shutil.copy2(__file__,out/'runners'/Path(__file__).name)

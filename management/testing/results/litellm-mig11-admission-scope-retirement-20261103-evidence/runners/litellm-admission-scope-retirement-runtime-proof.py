from pathlib import Path
import json,re,hashlib,shutil,xml.etree.ElementTree as E
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-admission-scope-retirement-20261103-evidence'
log=out/'backend-round1.log';text=log.read_text();pin=json.loads((out/'native-image-before-http.json').read_text())
pattern=r'Container '+re.escape(pin['tag'])+r' is starting: ([0-9a-f]{64})'
ids=re.findall(pattern,text);assert len(ids)==1
suite=next((out/'backend-round1').rglob('TEST-*NativeManagementPublicHttpIT.xml'));x=E.parse(suite).getroot();assert x.get('tests')=='1' and all(x.get(k)=='0' for k in ['errors','failures','skipped'])
meta=json.loads((out/'backend-round1-meta.json').read_text());assert '-Ddaswork.native.expected-image-id='+pin['id'] in meta['command'] and '-Ddaswork.native.public-http.image='+pin['tag'] in meta['command']
name='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeManagementPublicHttpIT.java';p=root/name;s=p.read_text();assert 'assertEquals(expectedImage,inspection.getImageId());' in s
q=out/'sources/verification-inputs'/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,q)
r={'evidenceSource':'SAME_RUN_TESTCONTAINERS_LOG_AND_PASSED_IN_TEST_INSPECT_ASSERTIONS','containerId':ids[0],'imageTag':pin['tag'],'imageIdRequiredAndAsserted':pin['id'],'inTestImagePinAssertionPassed':True,'independentLiveInspectCaptured':False,'independentLiveInspectLimitation':'Test containers had already been stopped and removed when outside sampling ran; do not infer runtime ports or status.','source':name,'sourceSha256':hashlib.sha256(p.read_bytes()).hexdigest(),'logSha256':hashlib.sha256(log.read_bytes()).hexdigest(),'suite':str(suite.relative_to(out)),'noModelOrPaidCalls':True}
(out/'native-public-http-runtime-round1.json').write_text(json.dumps(r,indent=2)+'\n');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps(r))

from pathlib import Path
import json,hashlib,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-execution-key-write-retirement-20261103-evidence'
meta=json.loads((out/'backend-round2-meta.json').read_text());assert meta['state']=='FINISHED' and meta['exitCode']==1
p=root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeTurnActivationIT.java';old='businessCurrentOriginalCredentialRetirementKeepsReceiptWithoutWritesOrNativeSends';new='businessSignedCredentialCurrentRetirementKeepsReceiptWithoutWritesOrNativeSends'
s=p.read_text();assert s.count(old)==1 and new not in s
seal=json.loads((out/'backend-round2-source-seal.json').read_text());assert hashlib.sha256(p.read_bytes()).hexdigest()==seal[str(p.relative_to(root))]
assert '!test.getTestMethod().orElseThrow().getName().startsWith("businessSignedCredential")' in s
p.write_text(s.replace(old,new))
result={'round':2,'failedCase':old,'failureStage':'Historical accepted receipt setup before current HTTP assertions','cause':'Default setup issued the original Key because new test name was outside the existing businessSignedCredential unissued fixture group. Explicit second ISSUE correctly failed the legacy contract.','repair':'Rename only the new test to use the existing unissued fixture group.','newCase':new,'productionChanges':False,'businessRuleChanges':False,'targetedRerunOnly':True,'failedSourcesPreserved':'sources/failed-backend-round2/'}
(out/'round2-test-fixture-failure-explanation.json').write_text(json.dumps(result,indent=2)+'\n');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps(result))

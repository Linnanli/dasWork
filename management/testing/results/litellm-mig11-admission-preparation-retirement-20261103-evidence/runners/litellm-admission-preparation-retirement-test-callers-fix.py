from pathlib import Path
import json,hashlib,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-admission-preparation-retirement-20261103-evidence';audit=Path(Path('/tmp/litellm-admission-preparation-retirement-active').read_text());name='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/execution/DesktopPreparedCredentialFixture.java';p=root/name
baseline=json.loads((audit/'baseline.json').read_text());assert hashlib.sha256(p.read_bytes()).hexdigest()==baseline[name]
oldallowed=json.loads((audit/'allowed.json').read_text());assert name not in oldallowed;shutil.copy2(out/'allowed.json',out/'allowed-before-round2.json');allowed=oldallowed+[name]
for q in [audit/'allowed.json',out/'allowed.json']:q.write_text(json.dumps(allowed,indent=2)+'\n')
q=out/'sources/original'/name;q.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,q)
s=p.read_text();a='new ExecutionAdmissionPolicy("TRUSTED_MAIN_V1").prepare(';assert s.count(a)==1;p.write_text(s.replace(a,'new HistoricalExecutionAdmissionPolicyFixture("TRUSTED_MAIN_V1").prepare('))
p=root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/execution/DesktopGenerationPreparationIT.java';s=p.read_text();a='var profile=new ExecutionAdmissionPolicy("TRUSTED_MAIN_V1");';assert s.count(a)==1;p.write_text(s.replace(a,'var profile=new HistoricalExecutionAdmissionPolicyFixture("TRUSTED_MAIN_V1");'))
r={'reason':'Round1 test compilation revealed two missed historical preparation callers; both now use explicit historical fixture','addedExistingFile':name,'originalMatchedPreBatchHashBeforeEdit':True,'round1ApplicationTestsExecuted':False,'productionCodeChangedAfterRound1':False,'sameOriginalBaselinePreserved':True}
(out/'test-callers-round2-repair.json').write_text(json.dumps(r,indent=2)+'\n');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps(r))

from pathlib import Path
import json,hashlib,subprocess,sys,shutil,re
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-execution-key-write-retirement-20261103-evidence';roundname='backend-round3'
prior=json.loads((out/'backend-round2-meta.json').read_text());assert prior['state']=='FINISHED' and prior['exitCode']==1
method='businessSignedCredentialCurrentRetirementKeepsReceiptWithoutWritesOrNativeSends'
s=(root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeTurnActivationIT.java').read_text();assert len(re.findall(r'void '+method+r'\(',s))==1
files=json.loads((out/'backend-round2-source-seal.json').read_text())
seal={p:hashlib.sha256((root/p).read_bytes()).hexdigest() if (root/p).exists() else None for p in files};assert len(seal)==27
(out/(roundname+'-source-seal.json')).write_text(json.dumps(seal,indent=2)+'\n');(out/(roundname+'-selected-methods.json')).write_text(json.dumps([method],indent=2)+'\n')
cmd=['./mvnw','-o','-B','-ntp','-Pdev,gen,integration-tests','-pl','ruoyi-admin','-am','-Dtest=NoUnitTestsForTargetedRepair','-Dsurefire.failIfNoSpecifiedTests=false','-Dit.test=NativeTurnActivationIT#'+method,'-Dfailsafe.failIfNoSpecifiedTests=false','verify']
shutil.copy2(__file__,out/'runners'/Path(__file__).name);sys.exit(subprocess.call([sys.executable,'/tmp/litellm-execution-key-retirement-check.py',roundname,*cmd]))

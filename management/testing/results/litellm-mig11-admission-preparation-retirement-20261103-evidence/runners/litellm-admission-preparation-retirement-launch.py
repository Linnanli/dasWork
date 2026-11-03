from pathlib import Path
import json,hashlib,subprocess,sys,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-admission-preparation-retirement-20261103-evidence';roundname='backend-round1'
files=[p for p in json.loads((out/'allowed.json').read_text()) if p.endswith('.java')];files+=['management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/execution/HistoricalExecutionAdmissionPolicyFixture.java'];assert len(files)==8
seal={p:hashlib.sha256((root/p).read_bytes()).hexdigest() for p in files};(out/(roundname+'-source-seal.json')).write_text(json.dumps(seal,indent=2)+'\n')
method='businessCurrentAuthorityRetirementRejectsActivationAndDispatchWithoutChangingOriginalFacts';(out/'backend-round1-selected-methods.json').write_text(json.dumps({'fullSuites':['ExecutionAdmissionPolicyTest','DesktopGenerationPreparationIT'],'selectedNativeTurnMethod':method},indent=2)+'\n')
cmd=['./mvnw','-o','-B','-ntp','-Pdev,gen,integration-tests','-pl','ruoyi-admin','-am','-Dtest=ExecutionAdmissionPolicyTest','-Dsurefire.failIfNoSpecifiedTests=false','-Dit.test=DesktopGenerationPreparationIT,NativeTurnActivationIT#'+method,'-Dfailsafe.failIfNoSpecifiedTests=false','verify']
shutil.copy2(__file__,out/'runners'/Path(__file__).name);sys.exit(subprocess.call([sys.executable,'/tmp/litellm-admission-preparation-retirement-check.py',roundname,*cmd]))

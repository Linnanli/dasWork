from pathlib import Path
import json,subprocess,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-task-write-retirement-20261103-evidence'
previous=json.loads((out/'backend-round4-meta.json').read_text());assert previous['state']=='FINISHED' and previous['exitCode']==1
cmd=['./mvnw','-o','-B','-ntp','-Pdev,gen,integration-tests','-pl','ruoyi-admin','-am','-Dtest=__NoUnitTestSelectedForTargetedPgRetest__','-Dsurefire.failIfNoSpecifiedTests=false','-Dit.test=NativeTurnActivationIT#businessCurrentTaskHistoryRemainsReadableAfterAllFourCreationWritesRetire','-Dfailsafe.failIfNoSpecifiedTests=false','verify']
shutil.copy2(__file__,out/'runners'/Path(__file__).name);raise SystemExit(subprocess.call(['python3','/tmp/litellm-task-retirement-check.py','backend-round5',*cmd]))

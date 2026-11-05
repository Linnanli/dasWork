from pathlib import Path
import sys, hashlib, json, subprocess, shutil
root=Path(__file__).resolve().parents[5]
out=root/'management/testing/results/litellm-mig09-late-ack-20261104-evidence'/sys.argv[1].lower()
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
files=[p for folder in ['desktop-app/src','desktop-app/vendors/codex-app-server-client/src','desktop-app/resources/enterprise-native','management/frontend/tests/fixtures','management/frontend/tests/e2e'] for p in (root/folder).rglob('*') if p.is_file()]
files.extend((root/'management/backend/ruoyi-admin/src/test/resources/enterprise').glob('litellm-session-chain-*.py'))
files.append(root/'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-provider-recovery-faults.py')
files.append(root/'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-budget-crash-faults.py')
files.append(root/'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-budget-lease-faults.py')
files.extend((root/'management/testing').glob('compose*.yml'))
for name in ['gateway/NativeBudgetAdjustmentHandler.java','gateway/NativeBudgetIntentRepository.java','gateway/LiteLlmAdminAdapter.java','integration/AiOperationWorker.java','integration/AiOperationService.java']:
    files.append(root/'management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise'/name)
artifacts=[root/'management/backend/ruoyi-admin/target/ruoyi-admin.jar',*[p for folder in ['desktop-app/out','management/frontend/dist'] for p in (root/folder).rglob('*') if p.is_file() and p.name!='.DS_Store']]
seal={'sources':{str(p.relative_to(root)):sha(p) for p in files},'artifacts':{str(p.relative_to(root)):sha(p) for p in artifacts},'stagedEntriesSha256':hashlib.sha256(subprocess.check_output(['git','ls-files','--stage','-z'],cwd=root)).hexdigest()}
p=out/('seal-before-native-round'+sys.argv[2]+'.json'); assert not p.exists(); p.write_text(json.dumps(seal,indent=2)+'\n')
snapshot=out/('sources-native-round'+sys.argv[2]); snapshot.mkdir()
for p in files:
    key=str(p.relative_to(root))
    if key.startswith('management/frontend/tests/') or 'litellm-session-chain-' in key or key.endswith(('litellm-provider-recovery-faults.py','litellm-budget-crash-faults.py','litellm-budget-lease-faults.py')) or key.startswith('management/testing/compose'):
        target=snapshot/key; target.parent.mkdir(parents=True,exist_ok=True); shutil.copy2(p,target)
for p in (out.parent/'runners').glob('*.py'):
    target=snapshot/'runners'/p.name; target.parent.mkdir(exist_ok=True); shutil.copy2(p,target)
print('sealed',len(files),'sources',len(artifacts),'artifacts')

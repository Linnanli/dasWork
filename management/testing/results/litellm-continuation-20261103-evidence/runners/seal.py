from pathlib import Path
import sys, hashlib, json, subprocess
root=Path(__file__).resolve().parents[5]
out=root/'management/testing/results/litellm-continuation-20261103-evidence'/sys.argv[1].lower()
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
files=[p for folder in ['desktop-app/src','desktop-app/vendors/codex-app-server-client/src','desktop-app/resources/enterprise-native','management/frontend/tests/fixtures','management/frontend/tests/e2e'] for p in (root/folder).rglob('*') if p.is_file()]
files.extend((root/'management/backend/ruoyi-admin/src/test/resources/enterprise').glob('litellm-session-chain-*.py'))
artifacts=[root/'management/backend/ruoyi-admin/target/ruoyi-admin.jar',*[p for folder in ['desktop-app/out','management/frontend/dist'] for p in (root/folder).rglob('*') if p.is_file() and p.name!='.DS_Store']]
seal={'sources':{str(p.relative_to(root)):sha(p) for p in files},'artifacts':{str(p.relative_to(root)):sha(p) for p in artifacts},'stagedEntriesSha256':hashlib.sha256(subprocess.check_output(['git','ls-files','--stage','-z'],cwd=root)).hexdigest()}
p=out/('seal-before-native-round'+sys.argv[2]+'.json'); assert not p.exists(); p.write_text(json.dumps(seal,indent=2)+'\n')
print('sealed',len(files),'sources',len(artifacts),'artifacts')

from pathlib import Path
import sys, hashlib, json, subprocess, shutil
root=Path(__file__).resolve().parents[5]
out=root/'management/testing/results/litellm-native-profile-wiring-20261104-evidence'/sys.argv[1].lower()
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
files=[p for folder in ['desktop-app/src','desktop-app/vendors/codex-app-server-client/src','desktop-app/resources/enterprise-native','management/frontend/tests/fixtures','management/frontend/tests/e2e'] for p in (root/folder).rglob('*') if p.is_file()]
files.extend((root/'management/backend/ruoyi-admin/src/test/resources/enterprise').glob('litellm-session-chain-*.py'))
files.append(root/'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-provider-recovery-faults.py')
files.append(root/'management/testing/compose.native-session.yml')
files.append(root/'management/testing/compose.native-multi.yml')
files.extend(root/name for name in ['management/compose.enterprise.yml','management/compose.enterprise-native.yml','management/backend/ruoyi-admin/src/main/resources/application-enterprise-native.yml','management/testing/compose.native-profile-session.yml'])
files.extend((root/'management/backend/ruoyi-admin/src/test/resources/enterprise').glob('litellm-native-multi-*.py'))
assemblyNames = ['management/testing/compose.native-management.yml','management/testing/compose.native-health.yml',
 'management/testing/Dockerfile.backend','management/testing/Dockerfile.frontend','management/frontend/nginx.conf',
 'management/database/enterprise/bootstrap.sh','management/database/enterprise/migrate.sh']
files.extend(root/name for name in assemblyNames)
files.extend((root/'management/database/enterprise/migrations').glob('*.sql'))

artifacts=[root/'management/backend/ruoyi-admin/target/ruoyi-admin.jar',*[p for folder in ['desktop-app/out','management/frontend/dist'] for p in (root/folder).rglob('*') if p.is_file() and p.name!='.DS_Store']]
files.extend(root/name for name in ['management/.env.enterprise-native.example','management/docs/enterprise-native-deployment.md','management/testing/native-deployment-smoke.py','management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/EnterpriseNativeProfileTest.java'])
artifacts.extend(root/'desktop-app/vendors/codex-app-server-client'/name for name in ['dist/index.cjs','dist/index.js','package.json','protocol-manifest.json'])
seal={'sources':{str(p.relative_to(root)):sha(p) for p in files},'artifacts':{str(p.relative_to(root)):sha(p) for p in artifacts},'stagedEntriesSha256':hashlib.sha256(subprocess.check_output(['git','ls-files','--stage','-z'],cwd=root)).hexdigest()}
p=out/('seal-before-native-round'+sys.argv[2]+'.json'); assert not p.exists(); p.write_text(json.dumps(seal,indent=2)+'\n')
snapshot=out/('sources-native-round'+sys.argv[2]); snapshot.mkdir()
for p in files:
    key=str(p.relative_to(root))
    if key.startswith('management/frontend/tests/') or 'litellm-session-chain-' in key or key.endswith(('litellm-provider-recovery-faults.py','compose.native-session.yml','compose.native-multi.yml')) or 'litellm-native-multi-' in key or key in assemblyNames or key.startswith('management/database/enterprise/migrations/') or key.endswith(('compose.enterprise.yml','compose.enterprise-native.yml','application-enterprise-native.yml','compose.native-profile-session.yml','.env.enterprise-native.example','enterprise-native-deployment.md','native-deployment-smoke.py','EnterpriseNativeProfileTest.java')):
        target=snapshot/key; target.parent.mkdir(parents=True,exist_ok=True); shutil.copy2(p,target)
for p in (out.parent/'runners').glob('*.py'):
    target=snapshot/'runners'/p.name; target.parent.mkdir(exist_ok=True); shutil.copy2(p,target)
print('sealed',len(files),'sources',len(artifacts),'artifacts')

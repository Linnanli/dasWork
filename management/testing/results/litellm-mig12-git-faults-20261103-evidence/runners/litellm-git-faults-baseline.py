from pathlib import Path
import hashlib,json,shutil,subprocess,tempfile
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig12-git-faults-20261103'
out=root/'management/testing/results'/(stem+'-evidence');assert not out.exists()
def git(*args):return subprocess.check_output(['git',*args],cwd=root)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
paths=[p.decode() for p in git('ls-files','--cached','--others','--exclude-standard','-z').split(b'\0') if p and (root/p.decode()).is_file() and not (root/p.decode()).is_symlink()]
baseline={name:sha(root/name) for name in paths}
audit=Path(tempfile.mkdtemp(prefix=stem+'-'));out.mkdir();(out/'runners').mkdir()
Path('/tmp/litellm-git-faults-active').write_text(str(audit))
allowed=['management/frontend/tests/fixtures/native-git-session.ts','management/frontend/tests/fixtures/native-session.ts','management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-session-chain-upstream.py','management/frontend/tests/e2e/desktop-native-session.spec.ts','docs/specs/litellm-a04-implementation-plan.md','docs/specs/litellm-native-current-scope.md','management/testing/README.md']
for name,data in [('baseline.json',baseline),('allowed.json',allowed)]:
 raw=json.dumps(data,indent=2)+'\n';(audit/name).write_text(raw);(out/name).write_text(raw)
for name,args in [('status-before.bin',['status','--porcelain=v1','-z']),('index.bin',['ls-files','--stage','-z']),('staged.patch',['diff','--cached','--binary']),('head',['rev-parse','HEAD'])]:
 raw=git(*args);(audit/name).write_bytes(raw);(out/name).write_bytes(raw)
for name in allowed:
 dest=out/'sources/opening'/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/name,dest)
previous=root/'management/testing/results/litellm-mig12-git-session-20261103-evidence'
assert sha(previous/'SHA256SUMS.json')=='e486832f5dd53affeca65b872c361cfa030e57b947c1ce75ff912e03bff0efa9'
manifest=json.loads((previous/'SHA256SUMS.json').read_text())
for group,base in [('evidence',previous),('external',root)]:
 for name,digest in manifest[group].items():assert sha(base/name)==digest,name
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps({'baselineFiles':len(baseline),'head':git('rev-parse','HEAD').decode().strip(),'allowedExistingFiles':len(allowed),'priorEvidenceFilesVerified':len(manifest['evidence']),'priorExternalFilesVerified':len(manifest['external'])}))

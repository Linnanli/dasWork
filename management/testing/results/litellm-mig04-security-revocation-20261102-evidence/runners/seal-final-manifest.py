from pathlib import Path
import hashlib,json,subprocess,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig04-security-revocation-20261102-evidence';audit=Path(Path('/tmp/litellm-security-revocation-active').read_text().strip())
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
for name in ['document-and-diff-verification.json','protected-files-check-final.json','docker-preservation-check-final.json']:assert (out/name).exists()
report=root/'management/testing/results/litellm-mig04-security-revocation-20261102.json';r=json.loads(report.read_text());assert r['development']=='TEST_INCREMENT_IMPLEMENTED_ACCEPTANCE_OPEN' and r['formalAcceptance']=='NOT_EXECUTED' and not r['wholePackageComplete']
for item in r['nativeRounds']:
 for name in ['metadata','junit']:assert (root/'management/testing/results'/item[name]).exists()
for p in out.rglob('*.json'):json.loads(p.read_text())
(out/'workspace-after-status.bin').write_bytes(subprocess.check_output(['/usr/bin/git','status','--porcelain=v1','-z','--untracked-files=all'],cwd=root))
runner=out/'runners';runner.mkdir(exist_ok=True)
for name in ['manifest','finalize-failure']:shutil.copy2('/tmp/litellm-security-revocation-'+name+'.py',runner/('seal-final-manifest.py' if name=='manifest' else 'collect-terminal-failures.py'))
names=set(json.loads((audit/'allowed-existing.json').read_text()))|{'management/frontend/tests/fixtures/native-security-revocation.ts','docs/specs/litellm-mig04-security-revocation-development-20261102.md',str(report.relative_to(root))}
names.update(json.loads((out/'intervening-document-update.json').read_text())['files'])
manifest=out/'final-manifest.json';assert not manifest.exists()
evidence={str(p.relative_to(root)):sha(p) for p in sorted(out.rglob('*')) if p.is_file() and p!=manifest}
external={n:sha(root/n) for n in sorted(names)}
manifest.write_text(json.dumps({'evidenceFiles':evidence,'externalFiles':external},ensure_ascii=False,indent=2)+'\n')
for n,h in {**evidence,**external}.items():assert sha(root/n)==h,n
assert subprocess.check_output(['/usr/bin/git','ls-files','--stage','-z'],cwd=root)==(audit/'staged-entries.bin').read_bytes()
print(json.dumps({'evidenceFiles':len(evidence),'externalFiles':len(external),'manifestSha256':sha(manifest),'allHashesVerified':True,'stagedEntriesUnchanged':True}))

from pathlib import Path
import hashlib,json,subprocess,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig09-history-entry-20261102-evidence';audit=Path(Path('/tmp/litellm-history-entry-active').read_text().strip())
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
for n in ['document-and-diff-verification.json','protected-files-check-final.json','docker-preservation-check-final.json']:
 assert (out/n).exists()
report=root/'management/testing/results/litellm-mig09-history-entry-20261102.json';r=json.loads(report.read_text());assert r['development']=='DELIVERED' and r['formalAcceptance']=='NOT_EXECUTED'
for round in r['browserRounds']:
 assert (root/'management/testing/results'/round['metadata']).exists() and (root/'management/testing/results'/round['junit']).exists()
for p in out.rglob('*.json'):json.loads(p.read_text())
(out/'workspace-after-status.bin').write_bytes(subprocess.check_output(['git','status','--porcelain=v1','-z','--untracked-files=all'],cwd=root))
shutil.copy2('/tmp/litellm-history-entry-manifest.py',out/'runners/seal-final-manifest.py')
names=json.loads((audit/'allowed-existing.json').read_text())+['management/frontend/src/pages/admin/native-logs/index.tsx','management/frontend/tests/e2e/native-log-history-entry.spec.ts','docs/specs/litellm-mig09-history-entry-development-20261102.md',str(report.relative_to(root))]
manifest=out/'final-manifest.json';assert not manifest.exists()
evidence={str(p.relative_to(root)):sha(p) for p in sorted(out.rglob('*')) if p.is_file() and p!=manifest}
external={n:sha(root/n) for n in sorted(names)}
manifest.write_text(json.dumps({'evidenceFiles':evidence,'externalFiles':external},ensure_ascii=False,indent=2)+'\n')
for n,h in {**evidence,**external}.items():assert sha(root/n)==h,n
assert subprocess.check_output(['git','ls-files','--stage','-z'],cwd=root)==(audit/'staged-entries.bin').read_bytes()
print(json.dumps({'evidenceFiles':len(evidence),'externalFiles':len(external),'manifestSha256':sha(manifest),'allHashesVerified':True,'stagedEntriesUnchanged':True}))

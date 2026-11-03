from pathlib import Path
import json,hashlib,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');a=Path(Path('/tmp/litellm-scoped-history-active').read_text().strip());prefix='management/testing/results/litellm-mig09-scoped-history-20261102';o=root/(prefix+'-evidence')
for src,name in [('baseline.json','workspace-baseline.json'),('index.bin','staged-entries-before.bin'),('status.bin','workspace-status-before.bin')]:shutil.copy2(a/src,o/name)
shutil.copy2('/tmp/litellm-scoped-history-seal-final.py',o/'runners/seal-final.py')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
manifest=o/'SHA256SUMS-final.json';assert not manifest.exists()
files={str(p.relative_to(o)):sha(p) for p in sorted(o.rglob('*')) if p.is_file() and p!=manifest};docs=json.loads((o/'document-and-diff-verification.json').read_text())['documents'];external={n:sha(root/n) for n in docs+[prefix+'.json']}
v={'date':'2026-11-02','files':files,'externalDocumentsAndReport':external,'manifestExcludesItself':True,'selectedBrowserRoundsFinished':[1,2,3,4]};manifest.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n')
assert all(sha(o/n)==h for n,h in files.items());assert all(sha(root/n)==h for n,h in external.items())
print({'sealedEvidenceFiles':len(files),'externalDocumentsAndReport':len(external),'manifestSha256':sha(manifest),'allHashesMatch':True})

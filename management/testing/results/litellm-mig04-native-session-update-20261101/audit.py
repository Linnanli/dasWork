from pathlib import Path
import hashlib,json,subprocess
root=Path('/Users/nallylin/Documents/code/dasCowork');raw=Path('/tmp/litellm-mig04-native-session-update-20261101')
before=json.loads((raw/'workspace-before.json').read_text());digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
changed=[p for p,h in before.items() if not (root/p).is_file() or digest(root/p)!=h]
evidence=[p for p in before if p.startswith('management/testing/results/')]
migrations=[p for p in before if p.startswith('management/database/enterprise/migrations/') and p.endswith('.sql')]
result={'baselineFiles':len(before),'changedBaselineFiles':changed,'priorEvidenceFiles':len(evidence),'priorEvidenceUnchanged':not any(p in changed for p in evidence),'appliedMigrationFiles':len(migrations),'appliedMigrationsUnchanged':not any(p in changed for p in migrations),'headUnchanged':subprocess.check_output(['git','rev-parse','HEAD'],cwd=root)==(raw/'head-before.txt').read_bytes(),'stagedUnchanged':subprocess.check_output(['git','diff','--cached','--binary'],cwd=root)==(raw/'staged-before.patch').read_bytes(),'protectedAppServerStatus':subprocess.check_output(['git','status','--short','--','codex/codex-rs/app-server/'],cwd=root).decode()}
(raw/'preservation.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,ensure_ascii=False))

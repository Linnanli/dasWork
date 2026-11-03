from pathlib import Path
import json,hashlib,subprocess
root=Path('/Users/nallylin/Documents/code/dasCowork');audit=Path('/tmp/litellm-amount-20261102-523m3cuy');out=root/'management/testing/results/litellm-mig09-amount-compatibility-20261102-evidence';before=json.loads((audit/'baseline.json').read_text())
changed=[];missing=[]
for name,sha in before.items():
 p=root/name
 if not p.is_file():missing.append(name)
 elif hashlib.sha256(p.read_bytes()).hexdigest()!=sha:changed.append(name)
index=subprocess.check_output(['git','ls-files','--stage','-z'],cwd=root);staged=hashlib.sha256(subprocess.check_output(['git','diff','--cached','--binary'],cwd=root)).hexdigest()
protected={}
for label,predicate in [('sql',lambda s:s.endswith('.sql')),('priorResults',lambda s:s.startswith('management/testing/results/')),('desktop',lambda s:s.startswith('desktop-app/')),('budgetAndGlobalJson',lambda s:s.endswith('/AiJson.java') or 'NativeV1AdminAdapter.java' in s or 'NativeBudget' in s or 'BudgetAdjustment' in s)]:
 files=[name for name in before if predicate(name)];protected[label]={'count':len(files),'changedOrMissing':[x for x in files if x in changed or x in missing]}
r={'baselineRegularFiles':len(before),'changedFiles':sorted(changed),'missingFiles':missing,'indexEntriesUnchanged':index==(audit/'index.bin').read_bytes(),'stagedDiffUnchanged':staged==(audit/'staged.sha256').read_text().strip(),'stagedDiffSha256':staged,'protected':protected,'appServerCoverage':'codex is a Git submodule; not included in parent regular-file inventory, and no app-server edits were made by this batch'}
(out/'workspace-preservation-check.json').write_text(json.dumps(r,indent=2)+'\n');print({'baseline':len(before),'changed':len(changed),'missing':len(missing),'indexUnchanged':r['indexEntriesUnchanged'],'stagedUnchanged':r['stagedDiffUnchanged'],'protected':protected})
assert not missing and r['indexEntriesUnchanged'] and r['stagedDiffUnchanged'] and all(not v['changedOrMissing'] for v in protected.values())

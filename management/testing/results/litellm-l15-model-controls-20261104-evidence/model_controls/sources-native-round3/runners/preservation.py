from pathlib import Path
import json,hashlib,subprocess,sys
root=Path(__file__).resolve().parents[5]
out=root/'management/testing/results/litellm-l15-model-controls-20261104-evidence'
name=sys.argv[1]
assert name in ['preseal','final']
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
initial=json.loads((out/'initial-worktree.json').read_text())
allowed={'management/frontend/tests/e2e/desktop-native-session.spec.ts','docs/specs/litellm-a04-implementation-plan.md','docs/specs/litellm-native-current-scope.md','management/testing/README.md'}
changed=[];missing=[]
for key,digest in initial['files'].items():
    path=root/key
    if not path.is_file():missing.append(key)
    elif sha(path)!=digest:changed.append(key)
seal=json.loads(sorted((out/'model_controls').glob('seal-before-native-round*.json'))[-1].read_text())
source_changed=[key for key,digest in seal['sources'].items() if not (root/key).is_file() or sha(root/key)!=digest]
artifact_changed=[key for key,digest in seal['artifacts'].items() if not (root/key).is_file() or sha(root/key)!=digest]
report={'initialFiles':len(initial['files']),'initialFilesRemoved':missing,'initialFilesChanged':changed,
        'unexpectedInitialChanges':sorted(set(changed)-allowed),
        'headUnchanged':subprocess.check_output(['git','rev-parse','HEAD'],cwd=root).decode().strip()==initial['head'],
        'stagedEntriesUnchanged':hashlib.sha256(subprocess.check_output(['git','ls-files','--stage','-z'],cwd=root)).hexdigest()==initial['stagedEntriesSha256'],
        'sealedSourceFiles':len(seal['sources']),'sealedSourceChangesAfterLastActualRun':source_changed,
        'sealedArtifactFiles':len(seal['artifacts']),'sealedArtifactChangesAfterLastActualRun':artifact_changed}
target=out/(name+'-preservation.json');assert not target.exists();target.write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report))
assert not missing and not report['unexpectedInitialChanges'] and report['headUnchanged'] and report['stagedEntriesUnchanged'] and not source_changed and not artifact_changed

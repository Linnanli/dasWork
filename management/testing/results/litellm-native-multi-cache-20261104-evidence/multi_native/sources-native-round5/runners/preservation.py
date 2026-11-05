from pathlib import Path
import hashlib, json, subprocess

root = Path(__file__).resolve().parents[5]
out = root/'management/testing/results/litellm-native-multi-cache-20261104-evidence'
initial = json.loads((out/'initial-worktree.json').read_text())
allowed = {
    'docs/specs/litellm-a04-implementation-plan.md', 'docs/specs/litellm-native-current-scope.md', 'management/testing/README.md',
    'management/frontend/tests/e2e/desktop-native-session.spec.ts',
    'management/frontend/tests/fixtures/native-session.ts',
    'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-session-chain-server.py'
}
def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
missing = [name for name in initial['files'] if not (root/name).is_file()]
changed = [name for name, digest in initial['files'].items() if (root/name).is_file() and sha(root/name) != digest]
seal = json.loads((out/'multi_native/seal-before-native-round4.json').read_text())
source_changes = [name for name, digest in seal['sources'].items() if not (root/name).is_file() or sha(root/name) != digest]
artifact_changes = [name for name, digest in seal['artifacts'].items() if not (root/name).is_file() or sha(root/name) != digest]
current = subprocess.check_output(['git','ls-files','--modified','--others','--exclude-standard','-z'],cwd=root).split(b'\0')
new_files = sorted({value.decode() for value in current if value and value.decode() not in initial['files'] and (root/value.decode()).is_file()})
allowed_new = {
    'management/testing/compose.native-multi.yml',
    'management/frontend/tests/fixtures/native-multi-cache.ts',
    'management/frontend/tests/fixtures/native-multi-deployment.ts',
    'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-native-multi-gateway.py',
    'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-native-multi-observer.py',
    'docs/specs/litellm-native-multi-cache-development-20261104.md',
    'management/testing/results/litellm-native-multi-cache-20261104.json'
}
unexpected_new = [name for name in new_files if name not in allowed_new and not name.startswith(str(out.relative_to(root))+'/')]
report = {'initialFiles':len(initial['files']),'initialFilesRemoved':missing,'initialFilesChanged':changed,
    'unexpectedInitialChanges':sorted(set(changed)-allowed),'unexpectedNewDirtyFiles':unexpected_new,
    'headUnchanged':subprocess.check_output(['git','rev-parse','HEAD'],cwd=root).decode().strip()==initial['head'],
    'stagedEntriesUnchanged':hashlib.sha256(subprocess.check_output(['git','ls-files','--stage','-z'],cwd=root)).hexdigest()==initial['stagedEntriesSha256'],
    'sealedSourceFiles':len(seal['sources']),'sealedSourceChangesAfterActualRun':source_changes,
    'sealedArtifactFiles':len(seal['artifacts']),'sealedArtifactChangesAfterActualRun':artifact_changes}
target = out/'final-preservation.json'
assert not target.exists()
target.write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report))
assert not missing and not report['unexpectedInitialChanges'] and not unexpected_new and report['headUnchanged'] and report['stagedEntriesUnchanged'] and not source_changes and not artifact_changes

from pathlib import Path
import hashlib
import json

root = Path(__file__).resolve().parents[5]
out = Path(__file__).resolve().parent.parent
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
prior = json.loads((out / 'evidence-sha256.json').read_text())
changed = [name for name, entry in prior['files'].items() if sha(root / name) != entry['sha256']]
assert changed == [str((out / 'final-seal-check.log').relative_to(root))], changed
note = {
    'authoritativeManifest': 'evidence-sha256-final.json',
    'priorManifest': 'evidence-sha256.json',
    'priorMismatch': changed,
    'reason': 'First seal included its own still-open stdout log; printing the summary changed that log after hashing.',
    'originalCodeOrBusinessEvidenceChanged': False,
    'priorManifestAndOutputPreserved': True,
    'finalSealOutputWrittenOutsideEvidenceFiles': True
}
(out / 'seal-validation.json').write_text(json.dumps(note, indent=2) + '\n')
target = out / 'evidence-sha256-final.json'
assert not target.exists()
paths = {path for path in out.rglob('*') if path.is_file()}
paths.update(root / name for name in prior['files'])
entries = {str(path.relative_to(root)): {'sha256': sha(path), 'bytes': path.stat().st_size}
    for path in paths}
target.write_text(json.dumps({'files': dict(sorted(entries.items()))}, indent=2) + '\n')
assert all(sha(root / name) == entry['sha256'] for name, entry in entries.items())
print(json.dumps({'manifest': str(target.relative_to(root)), 'files': len(entries),
    'allHashesVerified': True, 'manifestSha256': sha(target)}))

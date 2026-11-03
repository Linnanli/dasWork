from pathlib import Path
import subprocess, hashlib, json, os

root = Path('/Users/nallylin/Documents/code/dasCowork')
audit = Path(Path('/tmp/litellm-grant-refresh-active').read_text().strip())
out = root / 'management/testing/results/litellm-mig04-grant-refresh-20261102-evidence'
env = dict(os.environ, GIT_OPTIONAL_LOCKS='0', GIT_INDEX_FILE=str(audit/'reconstructed-original-index'))
entries = (audit/'staged-entries.bin').read_bytes()
if not Path(env['GIT_INDEX_FILE']).exists():
    subprocess.run(['git', 'update-index', '-z', '--index-info'], input=entries,
                   cwd=root, env=env, check=True, capture_output=True)
assert subprocess.check_output(['git', 'ls-files', '--stage', '-z'], cwd=root, env=env) == entries
original_render = subprocess.check_output(['git', 'diff', '--cached', '--binary'], cwd=root, env=env)
current_env = dict(os.environ, GIT_OPTIONAL_LOCKS='0')
current_render = subprocess.check_output(['git', 'diff', '--cached', '--binary'], cwd=root, env=current_env)
assert original_render == current_render
assert subprocess.check_output(['git', 'ls-files', '--stage', '-z'], cwd=root, env=current_env) == entries
installed_renderings = []
for binary in ['/usr/local/bin/git', '/usr/bin/git']:
    assert subprocess.check_output([binary, 'ls-files', '--stage', '-z'], cwd=root, env=current_env) == entries
    rendered = subprocess.check_output([binary, 'diff', '--cached', '--binary'], cwd=root, env=current_env)
    reconstructed = subprocess.check_output([binary, 'diff', '--cached', '--binary'], cwd=root, env=env)
    assert rendered == reconstructed
    installed_renderings.append({'binary':binary,
        'version':subprocess.check_output([binary,'--version'],text=True).strip(),
        'sha256':hashlib.sha256(rendered).hexdigest(),
        'currentAndReconstructedDiffBytesIdentical':True})
assert (audit/'staged.sha256').read_text().strip() in [item['sha256'] for item in installed_renderings]
result = {
    'originalIndexEntriesSha256': hashlib.sha256(entries).hexdigest(),
    'currentIndexEntriesByteIdentical': True,
    'reconstructedOriginalIndexEntriesByteIdentical': True,
    'reconstructedOriginalAndCurrentDiffBytesIdentical': True,
    'currentAndReconstructedDiffSha256': hashlib.sha256(current_render).hexdigest(),
    'historicalRenderingSha256': (audit/'staged.sha256').read_text().strip(),
    'historicalRenderingMismatchReason': 'DIFFERENT_INSTALLED_GIT_RENDERINGS_REPRODUCED_ON_IDENTICAL_INDEX',
    'installedGitRenderings': installed_renderings,
    'originalIndexDataModified': False, 'repositoryIndexReplaced': False,
    'head': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
}
assert not (out/'staged-index-reconstruction-check.json').exists()
(out/'staged-index-reconstruction-check.json').write_text(json.dumps(result, indent=2)+'\n')
print(json.dumps(result))

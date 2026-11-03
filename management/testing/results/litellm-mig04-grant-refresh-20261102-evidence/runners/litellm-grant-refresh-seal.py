from pathlib import Path
import hashlib, json, subprocess, sys, shutil
root = Path('/Users/nallylin/Documents/code/dasCowork')
out = root/'management/testing/results/litellm-mig04-grant-refresh-20261102-evidence'
kind, number = sys.argv[1:]
previous = root/'management/testing/results/litellm-mig04-restricted-transfer-20261102-evidence/seal-before-browser-round1.json'
old = json.loads(previous.read_text())
names = set(old['sources'])
for folder in ['management/backend/ruoyi-admin/src','management/frontend/src','management/frontend/tests','management/frontend/config']:
    for p in (root/folder).rglob('*'):
        if p.is_file() and '/.umi/' not in str(p) and '/.umi-production/' not in str(p):
            names.add(str(p.relative_to(root)))
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
sources = {name: sha(root/name) for name in sorted(names)}
jar = 'management/backend/ruoyi-admin/target/ruoyi-admin.jar'
artifacts = {jar: sha(root/jar)}
assert artifacts[jar] == '0711845d3bef53a500af59c6b6ba163df565b010bb885cdff38e36448b2d62aa'
for p in sorted((root/'management/frontend/dist').rglob('*')):
    if p.is_file(): artifacts[str(p.relative_to(root))] = sha(p)
changed = [n for n in old['sources'] if sources[n]!=old['sources'][n]]
assert set(changed) == {'management/frontend/src/pages/admin/ai-catalog/index.tsx',
                       'management/frontend/src/pages/admin/ai-catalog/SessionKeySyncStatus.tsx',
                       'management/frontend/tests/e2e/session-key-sync.spec.ts',
                       'management/frontend/tests/e2e/desktop-native-session.spec.ts'}
seal = {'sources': sources, 'artifacts': artifacts,
        'stagedEntriesSha256': hashlib.sha256(subprocess.check_output(['git','ls-files','--stage','-z'],cwd=root)).hexdigest(),
        'head': subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()}
p = out/f'seal-before-{kind}-round{number}.json'
assert not p.exists()
p.write_text(json.dumps(seal,indent=2)+'\n')
for name in changed:
    target = out/'sources'/f'{kind}-round{number}'/name
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(root/name, target)
(out/f'source-change-scope-before-{kind}-round{number}.json').write_text(json.dumps({'changedSourcesFromPreviousIncrement':changed,'backendJarUnchanged':True,'newFrontendBuildSealed':True},indent=2)+'\n')
print(json.dumps({'kind':kind,'round':number,'sources':len(sources),'artifacts':len(artifacts),'changedSources':changed}))

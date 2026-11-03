from pathlib import Path
import hashlib,json,subprocess,zipfile,sys
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig04-restricted-transfer-20261102-evidence'
round=sys.argv[1];previous=root/'management/testing/results/litellm-mig10-writer-csv-20261102-evidence/seal-before-browser-round3.json'
old=json.loads(previous.read_text());names=set(old['sources'])
for folder in ['management/backend/ruoyi-admin/src','management/frontend/src','management/frontend/tests','management/frontend/config']:
 for p in (root/folder).rglob('*'):
  if p.is_file() and '/.umi/' not in str(p) and '/.umi-production/' not in str(p):names.add(str(p.relative_to(root)))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
sources={name:sha(root/name) for name in sorted(names)}
jar='management/backend/ruoyi-admin/target/ruoyi-admin.jar';artifacts={jar:sha(root/jar)}
assert artifacts[jar]=='0711845d3bef53a500af59c6b6ba163df565b010bb885cdff38e36448b2d62aa'
for p in sorted((root/'management/frontend/dist').rglob('*')):
 if p.is_file():artifacts[str(p.relative_to(root))]=sha(p)
seal={'sources':sources,'artifacts':artifacts,'stagedDiffSha256':hashlib.sha256(subprocess.check_output(['git','diff','--cached','--binary'],cwd=root)).hexdigest()}
p=out/f'seal-before-browser-round{round}.json';assert not p.exists();p.write_text(json.dumps(seal,indent=2)+'\n')
print(json.dumps({'round':round,'sources':len(sources),'artifacts':len(artifacts),'jarSha256':artifacts[jar]}))

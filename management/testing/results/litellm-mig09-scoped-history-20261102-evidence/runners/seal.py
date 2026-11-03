from pathlib import Path
import json,hashlib,subprocess,zipfile
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig09-scoped-history-20261102-evidence'
old=json.loads((root/'management/testing/results/litellm-mig09-day-boundary-20261102-evidence/seal-before-browser-round8.json').read_text());files=set(old['sources'])
for folder in ['management/backend/ruoyi-admin/src','management/frontend/src','management/frontend/tests']:
 for p in (root/folder).rglob('*'):
  if p.is_file() and '/.umi/' not in str(p) and '/.umi-production/' not in str(p):files.add(str(p.relative_to(root)))
files.add('management/frontend/tests/unit/nativeAmountModule.ts')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
sources={name:sha(root/name) for name in sorted(files)}
artifacts={'management/backend/ruoyi-admin/target/ruoyi-admin.jar':sha(root/'management/backend/ruoyi-admin/target/ruoyi-admin.jar')}
for p in sorted((root/'management/frontend/dist').rglob('*')):
 if p.is_file():artifacts[str(p.relative_to(root))]=sha(p)
seal={'sources':sources,'artifacts':artifacts,'stagedDiffSha256':hashlib.sha256(subprocess.check_output(['git','diff','--cached','--binary'],cwd=root)).hexdigest()}
p=out/'seal-before-browser-round1.json';assert not p.exists();p.write_text(json.dumps(seal,indent=2)+'\n')
classes={}
with zipfile.ZipFile(root/'management/backend/ruoyi-admin/target/ruoyi-admin.jar') as jar:
 for name in ['NativeLogApiAdapter','NativeLogApiAdapter$Scope','NativeLogReadService','NativeLogReadService$Context','NativeLogReadController']:
  path='org/dromara/web/enterprise/gateway/'+name+'.class';packaged=hashlib.sha256(jar.read('BOOT-INF/classes/'+path)).hexdigest();compiled=sha(root/'management/backend/ruoyi-admin/target/classes'/path);assert packaged==compiled
  classes[name]={'packagedSha256':packaged,'compiledSha256':compiled,'match':True}
(out/'jar-class-verification-round1.json').write_text(json.dumps(classes,indent=2)+'\n');print({'sources':len(sources),'artifacts':len(artifacts),'jarClasses':len(classes)})

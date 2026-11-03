from pathlib import Path
import ast, re, urllib.parse, json, subprocess, hashlib, difflib
root=Path('/Users/nallylin/Documents/code/dasCowork');audit=Path('/tmp/litellm-amount-20261102-523m3cuy');out=root/'management/testing/results/litellm-mig09-amount-compatibility-20261102-evidence'
legacy=Path('/tmp/litellm-precision-docs-20261102-owiinagq/verify-docs.py').read_text();tree=ast.parse(legacy)
for node in tree.body:
 if isinstance(node,ast.FunctionDef) and node.name in ['destinations','slugs']:exec(compile(ast.Module(body=[node],type_ignores=[]),'reused-link-check','exec'))
names=set(Path('/tmp/litellm-precision-docs-20261102-owiinagq/allowed-files.txt').read_text().splitlines());names.add('docs/specs/litellm-mig09-day-boundary-development-20261102.md');names.add('docs/specs/litellm-mig09-amount-compatibility-development-20261102.md')
anchors={};checked=0;failures=[]
for name in sorted(names):
 text=(root/name).read_text()
 assert text.endswith('\n') and all(line.rstrip()==line for line in text.splitlines()),name
 assert not re.search(r'^(?:<<<<<<< |=======\s*$|>>>>>>> )',text,re.M),name
 for target in destinations(text):
  if re.match(r'^(?:https?|mailto|data|app|plugin|codex):',target):continue
  checked+=1;path_part,_,fragment=target.partition('#');path_part=urllib.parse.unquote(path_part);fragment=urllib.parse.unquote(fragment);path_part=re.sub(r':\d+(?::\d+)?$','',path_part)
  path=((root/name).parent/path_part if path_part else root/name).resolve();error=None
  if not path.exists():error='MISSING_PATH'
  elif fragment and path.suffix.lower()=='.md':
   key=str(path)
   if key not in anchors:anchors[key]=slugs(path.read_text())
   if fragment not in anchors[key]:error='MISSING_ANCHOR'
  if error:failures.append({'source':name,'target':target,'error':error})
assert not failures,failures
baseline=json.loads((audit/'baseline.json').read_text());changed=[n for n,sha in baseline.items() if (root/n).is_file() and hashlib.sha256((root/n).read_bytes()).hexdigest()!=sha]
baseCode=set(json.loads((audit/'changed-files.json').read_text()));baseCode.add('management/frontend/tests/fixtures/native-session.ts')
allowed=baseCode|(names-{'docs/specs/litellm-mig09-amount-compatibility-development-20261102.md'})
assert set(changed)==allowed,{'unexpected':sorted(set(changed)-allowed),'expectedUnchanged':sorted(allowed-set(changed))}
newCode=['management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageAmount.java','management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeUsageAmountTest.java','management/frontend/src/pages/admin/ai-overview/NativeAmount.tsx','management/frontend/src/utils/nativeAmount.ts','management/frontend/tests/unit/native-amount.spec.ts','management/frontend/tests/unit/nativeAmountModule.ts']
patch=[]
for name in sorted(allowed|set(newCode)|{'docs/specs/litellm-mig09-amount-compatibility-development-20261102.md'}):
 before=(audit/'before'/name).read_text() if (audit/'before'/name).exists() else ''
 assert (name in baseline)==bool((audit/'before'/name).exists()),name
 after=(root/name).read_text();assert all(line.rstrip()==line for line in after.splitlines()),name
 patch.extend(difflib.unified_diff(before.splitlines(keepends=True),after.splitlines(keepends=True),fromfile='before/'+name,tofile='after/'+name,n=3))
(out/'increment-code-and-docs.patch').write_text(''.join(patch))
cmd=['git','diff','--check','--',*sorted(allowed)];result=subprocess.run(cmd,cwd=root,capture_output=True,text=True);(out/'scoped-diff-check-final.log').write_text(result.stdout+result.stderr);assert result.returncode==0,result.stdout+result.stderr
report={'documents':sorted(names),'localLinksChecked':checked,'linkFailures':failures,'baselineChangedFiles':sorted(changed),'allowedExistingChangesMatch':True,'newCodeFiles':newCode,'scopedDiffCheckExitCode':result.returncode,'incrementPatchSha256':hashlib.sha256((out/'increment-code-and-docs.patch').read_bytes()).hexdigest(),'applicationTestsRepeatedForDocumentation':False}
trackedOrUntracked={v.decode() for v in subprocess.check_output(['git','ls-files','--cached','--others','--exclude-standard','-z'],cwd=root).split(b'\0') if v}
new=sorted(n for n in trackedOrUntracked if n not in baseline and (root/n).is_file() and not (root/n).is_symlink())
allowedNew=set(newCode)|{'docs/specs/litellm-mig09-amount-compatibility-development-20261102.md','management/testing/results/litellm-mig09-amount-compatibility-20261102.json'}
unexpected=[n for n in new if n not in allowedNew and not n.startswith('management/testing/results/litellm-mig09-amount-compatibility-20261102-evidence/')]
assert not unexpected,unexpected
report.update(newRegularFilesAtCheck=len(new),unexpectedNewFiles=unexpected)
(out/'document-and-diff-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print({'documents':len(names),'localLinksChecked':checked,'linkFailures':len(failures),'existingChangedFiles':len(changed),'newCodeFiles':len(newCode),'diffCheck':result.returncode})

from pathlib import Path
import ast,re,urllib.parse,json,subprocess,hashlib,difflib,shutil,os,sys
os.environ["GIT_OPTIONAL_LOCKS"]="0"
root=Path('/Users/nallylin/Documents/code/dasCowork');audit=Path(Path('/tmp/litellm-writer-csv-active').read_text().strip());prefix='management/testing/results/litellm-mig10-writer-csv-20261102';out=root/(prefix+'-evidence')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
baseline=json.loads((audit/'baseline.json').read_text());backups={str(p.relative_to(audit/'before')) for p in (audit/'before').rglob('*') if p.is_file()};docs={n for n in backups if n.startswith('docs/')};docs.add('docs/specs/litellm-mig10-writer-csv-development-20261102.md')
# Verify the existing amount/export/history contracts as well, without modifying their sealed evidence.
docs.update(['docs/specs/litellm-integration-business-logic-review-20261028.md','docs/specs/litellm-integration-architecture.md','docs/specs/litellm-a04-t01-contract-checklist.md','docs/specs/litellm-enterprise-budget-design.md','docs/specs/litellm-a04-detailed-design.md','docs/specs/litellm-legacy-exit-plan-20261030.md','docs/specs/litellm-mig09-amount-compatibility-development-20261102.md'])
for n in list(docs):
 if not (root/n).exists():docs.remove(n)
legacy=ast.parse(Path('/tmp/litellm-precision-docs-20261102-owiinagq/verify-docs.py').read_text())
for node in legacy.body:
 if isinstance(node,ast.FunctionDef) and node.name in ['destinations','slugs']:exec(compile(ast.Module(body=[node],type_ignores=[]),'reused-links','exec'))
anchors={};checked=0;failures=[]
for name in sorted(docs):
 text=(root/name).read_text();assert text.endswith('\n') and all(l.rstrip()==l for l in text.splitlines()),name;assert not re.search(r'^(?:<<<<<<< |=======\s*$|>>>>>>> )',text,re.M),name
 for target in destinations(text):
  if re.match(r'^(?:https?|mailto|data|app|plugin|codex):',target):continue
  checked+=1;path_part,_,fragment=target.partition('#');path_part=urllib.parse.unquote(path_part);fragment=urllib.parse.unquote(fragment);path_part=re.sub(r':\d+(?::\d+)?$','',path_part);path=((root/name).parent/path_part if path_part else root/name).resolve();error=None
  if not path.exists():error='MISSING_PATH'
  elif fragment and path.suffix.lower()=='.md':
   key=str(path)
   if key not in anchors:anchors[key]=slugs(path.read_text())
   if fragment not in anchors[key]:error='MISSING_ANCHOR'
  if error:failures.append({'source':name,'target':target,'error':error})
assert not failures,failures
changed=[];missing=[]
for n,h in baseline.items():
 if not (root/n).is_file():missing.append(n)
 elif sha(root/n)!=h:changed.append(n)
assert not missing,missing
assert set(changed)==backups,{'unexpected':sorted(set(changed)-backups),'expectedUnchanged':sorted(backups-set(changed))}
newCode={'management/frontend/tests/fixtures/native-writer-csv.ts'}
newDoc='docs/specs/litellm-mig10-writer-csv-development-20261102.md'
patch=[]
for name in sorted(backups|newCode|{newDoc}):
 before=(audit/'before'/name).read_text() if name in backups else '';after=(root/name).read_text();assert all(l.rstrip()==l for l in after.splitlines()),name
 patch.extend(difflib.unified_diff(before.splitlines(keepends=True),after.splitlines(keepends=True),fromfile='before/'+name,tofile='after/'+name,n=3))
(out/'increment-code-and-docs.patch').write_text(''.join(patch))
result=subprocess.run(['git','diff','--check','--',*sorted(backups)],cwd=root,capture_output=True,text=True);(out/'scoped-diff-check-final.log').write_text(result.stdout+result.stderr);assert result.returncode==0,result.stdout+result.stderr
indexEntries=subprocess.check_output(['git','ls-files','--stage','-z'],cwd=root);assert indexEntries==(audit/'staged-entries.bin').read_bytes()
staged=hashlib.sha256(subprocess.check_output(['git','diff','--cached','--binary'],cwd=root)).hexdigest();assert staged==(audit/'staged.sha256').read_text().strip()
paths={v.decode() for v in subprocess.check_output(['git','ls-files','--cached','--others','--exclude-standard','-z'],cwd=root).split(b'\0') if v};new=sorted(n for n in paths if n not in baseline and (root/n).is_file() and not (root/n).is_symlink());allowedNew=newCode|{newDoc,prefix+'.json'};unexpected=[n for n in new if n not in allowedNew and not n.startswith(prefix+'-evidence/')];assert not unexpected,unexpected
protected={
 'appliedSql':lambda n:n.startswith('management/') and n.endswith('.sql'),
 'backend':lambda n:n.startswith('management/backend/'),
 'frontendApplication':lambda n:n.startswith(('management/frontend/src/','management/frontend/config/')),
 'nativePolicy':lambda n:n.startswith('management/litellm-runtime/'),
 'previousResults':lambda n:n.startswith('management/testing/results/') and not n.startswith(prefix),
 'desktop':lambda n:n.startswith('desktop-app/'),
 'budgetAndJsonGuards':lambda n:n.startswith('management/backend/') and any(v in n for v in ['Budget','AiJson','EnterpriseScopes','EnterpriseScopeService','EnterpriseActor','EnterpriseSessions']),
 'datedPriorRecords':lambda n:n.startswith('docs/specs/litellm-') and re.search(r'2026\d{4}\.md$',n) and n not in backups,
}
counts={}
for group,predicate in protected.items():
 names=[n for n in baseline if predicate(n)];assert not(set(names)&set(changed)),group;counts[group]={'files':len(names),'unchanged':True}
submodule={'indexEntry':subprocess.check_output(['git','ls-files','--stage','--','codex'],cwd=root,text=True).strip(),'head':subprocess.check_output(['git','rev-parse','HEAD'],cwd=root/'codex',text=True).strip(),'appServerStatus':subprocess.check_output(['git','status','--porcelain=v1','--untracked-files=all','--','codex-rs/app-server'],cwd=root/'codex',text=True).strip()};assert not submodule['appServerStatus']
for n,h in json.loads((out/f'seal-before-browser-round{sys.argv[1]}.json').read_text())['sources'].items():assert sha(root/n)==h,n
for n,h in json.loads((out/f'seal-before-browser-round{sys.argv[1]}.json').read_text())['artifacts'].items():assert sha(root/n)==h,n
report={'documents':sorted(docs),'localLinksChecked':checked,'linkFailures':failures,'baselineFiles':len(baseline),'missingBaselineFiles':missing,'baselineChangedFiles':sorted(changed),'allowedExistingChangesMatch':True,'newCodeFiles':sorted(newCode),'unexpectedNewFiles':unexpected,'scopedDiffCheckExitCode':result.returncode,'incrementPatchSha256':sha(out/'increment-code-and-docs.patch')}
(out/'document-and-diff-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
(out/'protected-files-check-final.json').write_text(json.dumps({'baselineFiles':len(baseline),'missingFiles':0,'stagedEntriesByteIdentical':True,'stagedDiffSha256':staged,'protectedGroups':counts,'codex':submodule,'finalSourcesAndArtifactsMatchLastBrowserSeal':True},indent=2)+'\n')
for name in sorted(backups|newCode|{newDoc}):
 target=out/'sources/current'/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/name,target)
 if name in backups:
  target=out/'sources/before'/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(audit/'before'/name,target)
runner=out/'runners';runner.mkdir(exist_ok=True)
for p in audit.glob('*.py'):shutil.copy2(p,runner/p.name)
shutil.copy2('/tmp/litellm-writer-csv-closure.py',runner/'verify-closure.py')
print({'documents':len(docs),'links':checked,'badLinks':len(failures),'baselineFiles':len(baseline),'changedAllowed':len(changed),'protected':counts,'newCode':len(newCode),'stagedUnchanged':True})

from pathlib import Path
import json,hashlib,subprocess,difflib,re,ast,urllib.parse,shutil,os
os.environ['GIT_OPTIONAL_LOCKS']='0'
root=Path('/Users/nallylin/Documents/code/dasCowork');audit=Path(Path('/tmp/litellm-model-catalog-refresh-active').read_text().strip());prefix='management/testing/results/litellm-mig04-model-catalog-refresh-20261102';out=root/(prefix+'-evidence')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
b=json.loads((audit/'baseline.json').read_text());allowed=set(json.loads((audit/'allowed-existing.json').read_text()));changed=[];missing=[]
for n,h in b.items():
 p=root/n
 if not p.is_file():missing.append(n)
 elif sha(p)!=h:changed.append(n)
assert not missing,missing
assert set(changed)==allowed,{'unexpected':sorted(set(changed)-allowed),'expectedUnchanged':sorted(allowed-set(changed))}
index=subprocess.check_output(['/usr/bin/git','ls-files','--stage','-z'],cwd=root);assert index==(audit/'staged-entries.bin').read_bytes()
assert subprocess.check_output(['/usr/bin/git','rev-parse','HEAD'],cwd=root)==(audit/'head').read_bytes()
for n in ['docs/specs/litellm-integration-business-logic-review-20261028.md','docs/specs/litellm-integration-architecture.md','docs/specs/litellm-a04-detailed-design.md']:assert sha(root/n)==b[n],n
subhead=subprocess.check_output(['/usr/bin/git','rev-parse','HEAD'],cwd=root/'codex',text=True).strip();assert subhead=='451c0a437f2434a95c5e3893613f8afb192f4781'
substatus=subprocess.check_output(['/usr/bin/git','status','--porcelain=v1','--untracked-files=all','--','codex-rs/app-server'],cwd=root/'codex',text=True);assert not substatus
seal=json.loads((out/'seal-before-native-round1.json').read_text())
for group in ['sources','artifacts']:
 for n,h in seal[group].items():assert sha(root/n)==h,n
newDoc='docs/specs/litellm-mig04-model-catalog-refresh-development-20261102.md';docs=[newDoc,'docs/specs/litellm-a04-implementation-plan.md','docs/specs/litellm-native-current-scope.md']
# Reuse the already-reviewed balanced Markdown link and heading parsers only.
source=Path('/tmp/litellm-security-revocation-closure.py').read_text();tree=ast.parse(source)
for node in tree.body:
 if isinstance(node,ast.FunctionDef) and node.name in ['destinations','slugs']:exec(compile(ast.Module(body=[node],type_ignores=[]),'<existing-link-parser>','exec'))
checked=0;bad=[];anchors={}
for n in docs:
 text=(root/n).read_text();assert text.endswith('\n') and all(l.rstrip()==l for l in text.splitlines());assert not re.search(r'^(?:<<<<<<< |=======\s*$|>>>>>>> )',text,re.M)
 for target in destinations(text):
  if re.match(r'^(?:https?|mailto|data|app|plugin|codex):',target):continue
  checked+=1;pathpart,_,fragment=target.partition('#');pathpart=urllib.parse.unquote(pathpart);fragment=urllib.parse.unquote(fragment);path=((root/n).parent/pathpart if pathpart else root/n).resolve()
  if not path.exists():bad.append({'source':n,'target':target,'error':'MISSING_PATH'})
  elif fragment and path.suffix.lower()=='.md':
   if str(path) not in anchors:anchors[str(path)]=slugs(path.read_text())
   if fragment not in anchors[str(path)]:bad.append({'source':n,'target':target,'error':'MISSING_ANCHOR'})
assert not bad,bad
p=subprocess.run(['/usr/bin/git','diff','--check','--',*sorted(allowed)],cwd=root,capture_output=True,text=True);(out/'scoped-diff-check-final.log').write_text(p.stdout+p.stderr);assert p.returncode==0,p.stdout
patch=[]
for n in sorted(allowed|{newDoc}):
 before=(out/'original'/n).read_text() if n in allowed else '';after=(root/n).read_text();patch.extend(difflib.unified_diff(before.splitlines(keepends=True),after.splitlines(keepends=True),fromfile='before/'+n,tofile='after/'+n,n=3));target=out/'sources/current'/n;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/n,target)
(out/'increment-code-and-docs.patch').write_text(''.join(patch))
paths={v.decode() for v in subprocess.check_output(['/usr/bin/git','ls-files','--cached','--others','--exclude-standard','-z'],cwd=root).split(b'\0') if v}
new=[n for n in paths if n not in b and (root/n).is_file() and not (root/n).is_symlink()];unexpected=[n for n in new if n not in {newDoc,prefix+'.json'} and not n.startswith(prefix+'-evidence/')];assert not unexpected,unexpected
protected={name:{'files':len([n for n in b if predicate(n) and n not in allowed]),'unchanged':True} for name,predicate in {
 'appliedSql':lambda n:n.startswith('management/') and n.endswith('.sql'),
 'backend':lambda n:n.startswith('management/backend/'),
 'managementApplication':lambda n:n.startswith(('management/frontend/src/','management/frontend/config/')),
 'nativePolicy':lambda n:n.startswith('management/litellm-runtime/'),
 'priorEvidence':lambda n:n.startswith('management/testing/results/'),
 'desktopOther':lambda n:n.startswith('desktop-app/'),
 'priorDatedRecords':lambda n:n.startswith('docs/specs/') and bool(re.search(r'2026\d{4}\.md$',n))
 }.items()}
report={'baselineFiles':len(b),'missingBaselineFiles':missing,'changedExistingFiles':sorted(changed),'onlyAllowedExistingFilesChanged':True,'stagedEntriesByteIdentical':True,'stagedEntriesSha256':hashlib.sha256(index).hexdigest(),'stagedDiffSha256':hashlib.sha256(subprocess.check_output(['/usr/bin/git','diff','--cached','--binary'],cwd=root)).hexdigest(),'headUnchanged':True,'codexHead':subhead,'appServerUnchanged':True,'protected':protected,'finalSourceAndBuildMatchNativeRound1Seal':True,'sources':len(seal['sources']),'artifacts':len(seal['artifacts']),'documents':docs,'linksChecked':checked,'badLinks':bad,'unexpectedNewFiles':unexpected,'diffCheckExitCode':p.returncode}
(out/'final-closure-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
runner=out/'runners';runner.mkdir(exist_ok=True)
for p in Path('/tmp').glob('litellm-model-catalog-refresh-*.py'):shutil.copy2(p,runner/p.name)
print(json.dumps(report,ensure_ascii=False))

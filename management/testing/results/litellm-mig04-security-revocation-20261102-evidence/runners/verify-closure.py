from pathlib import Path
import ast,re,urllib.parse,json,subprocess,hashlib,difflib,shutil,os,sys
os.environ["GIT_OPTIONAL_LOCKS"]="0"
root=Path('/Users/nallylin/Documents/code/dasCowork');audit=Path(Path('/tmp/litellm-security-revocation-active').read_text().strip());prefix='management/testing/results/litellm-mig04-security-revocation-20261102';out=root/(prefix+'-evidence')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
baseline=json.loads((audit/'baseline.json').read_text());backups={str(p.relative_to(audit/'before')) for p in (audit/'before').rglob('*') if p.is_file()};docs={n for n in backups if n.startswith('docs/')};docs.add('docs/specs/litellm-mig04-security-revocation-development-20261102.md')
intervening=json.loads((out/'intervening-document-update.json').read_text())['files']
for n,h in intervening.items():assert sha(root/n)==h,n
docs.update(intervening)
# Verify the existing amount/export/history contracts as well, without modifying their sealed evidence.
docs.update(['docs/specs/litellm-integration-business-logic-review-20261028.md','docs/specs/litellm-a04-t01-contract-checklist.md','docs/specs/litellm-management-frontend-design.md','docs/specs/litellm-execution-proof-v1.md','docs/specs/litellm-legacy-exit-plan-20261030.md'])
for n in list(docs):
 if not (root/n).exists():docs.remove(n)
def destinations(text):
    at = 0
    while True:
        pos = text.find('](', at)
        if pos < 0:
            break
        start = pos + 2
        if text[start:start + 1] == '<':
            end = text.find('>', start + 1)
            if end < 0:
                break
            yield text[start + 1:end]
            at = end + 1
        else:
            depth = 1
            end = start
            while end < len(text) and depth:
                if text[end] == '\\':
                    end += 2
                    continue
                if text[end] == '(':
                    depth += 1
                elif text[end] == ')':
                    depth -= 1
                if depth:
                    end += 1
            if depth:
                break
            yield text[start:end].split(' "', 1)[0]
            at = end + 1

def slugs(text):
    result = set(re.findall('<a\\s+(?:[^>]*?\\s)?id=[\\"\\\']([^\\"\\\']+)[\\"\\\']', text))
    seen = {}
    for line in text.splitlines():
        if not line.startswith('#'):
            continue
        label = re.sub('^#+\\s+', '', line).strip().strip('#').strip().lower()
        label = re.sub('[^\\w\\- ]', '', label).replace(' ', '-')
        number = seen.get(label, 0)
        seen[label] = number + 1
        result.add(label if not number else label + '-' + str(number))
    return result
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
assert set(changed)==backups|set(intervening),{'unexpected':sorted(set(changed)-backups-set(intervening)),'expectedUnchanged':sorted(backups-set(changed))}
newCode={'management/frontend/tests/fixtures/native-security-revocation.ts'}
newDoc='docs/specs/litellm-mig04-security-revocation-development-20261102.md'
patch=[]
for name in sorted(backups|newCode|{newDoc}):
 before=(audit/'before'/name).read_text() if name in backups else '';after=(root/name).read_text();assert all(l.rstrip()==l for l in after.splitlines()),name
 patch.extend(difflib.unified_diff(before.splitlines(keepends=True),after.splitlines(keepends=True),fromfile='before/'+name,tofile='after/'+name,n=3))
(out/'increment-code-and-docs.patch').write_text(''.join(patch))
result=subprocess.run(['/usr/bin/git','diff','--check','--',*sorted(backups)],cwd=root,capture_output=True,text=True);(out/'scoped-diff-check-final.log').write_text(result.stdout+result.stderr);assert result.returncode==0,result.stdout+result.stderr
assert subprocess.check_output(['/usr/bin/git','rev-parse','HEAD'],cwd=root,text=True)==(audit/'head').read_text()
indexEntries=subprocess.check_output(['/usr/bin/git','ls-files','--stage','-z'],cwd=root);assert indexEntries==(audit/'staged-entries.bin').read_bytes()
staged=hashlib.sha256(subprocess.check_output(['/usr/bin/git','diff','--cached','--binary'],cwd=root)).hexdigest();historicalStaged=(audit/'staged.sha256').read_text().strip()
if staged!=historicalStaged:
 reconstruction=json.loads((out/'staged-index-reconstruction-check.json').read_text());assert reconstruction['currentIndexEntriesByteIdentical'] and reconstruction['reconstructedOriginalIndexEntriesByteIdentical'] and reconstruction['reconstructedOriginalAndCurrentDiffBytesIdentical'];assert reconstruction['currentAndReconstructedDiffSha256']==staged
 env=dict(os.environ,GIT_INDEX_FILE=str(audit/'reconstructed-original-index'));assert subprocess.check_output(['/usr/bin/git','ls-files','--stage','-z'],cwd=root,env=env)==indexEntries;assert hashlib.sha256(subprocess.check_output(['/usr/bin/git','diff','--cached','--binary'],cwd=root,env=env)).hexdigest()==staged
paths={v.decode() for v in subprocess.check_output(['/usr/bin/git','ls-files','--cached','--others','--exclude-standard','-z'],cwd=root).split(b'\0') if v};new=sorted(n for n in paths if n not in baseline and (root/n).is_file() and not (root/n).is_symlink());allowedNew=newCode|{newDoc,prefix+'.json'};unexpected=[n for n in new if n not in allowedNew and not n.startswith(prefix+'-evidence/')];assert not unexpected,unexpected
protected={
 'appliedSql':lambda n:n.startswith('management/') and n.endswith('.sql'),
 'backendOtherFiles':lambda n:n.startswith('management/backend/') and n not in backups,
 'frontendApplicationOutsideThisIncrement':lambda n:n.startswith(('management/frontend/src/','management/frontend/config/')) and n not in backups,
 'nativePolicy':lambda n:n.startswith('management/litellm-runtime/'),
 'previousResults':lambda n:n.startswith('management/testing/results/') and not n.startswith(prefix),
 'desktop':lambda n:n.startswith('desktop-app/'),
 'budgetAndJsonGuards':lambda n:n.startswith('management/backend/') and any(v in n for v in ['Budget','AiJson','EnterpriseScopes','EnterpriseScopeService','EnterpriseActor','EnterpriseSessions']),
 'datedPriorRecords':lambda n:n.startswith('docs/specs/litellm-') and re.search(r'2026\d{4}\.md$',n) and n not in backups,
}
counts={}
for group,predicate in protected.items():
 names=[n for n in baseline if predicate(n) and n not in intervening];assert not(set(names)&set(changed)),group;counts[group]={'files':len(names),'unchanged':True}
submodule={'indexEntry':subprocess.check_output(['/usr/bin/git','ls-files','--stage','--','codex'],cwd=root,text=True).strip(),'head':subprocess.check_output(['/usr/bin/git','rev-parse','HEAD'],cwd=root/'codex',text=True).strip(),'appServerStatus':subprocess.check_output(['/usr/bin/git','status','--porcelain=v1','--untracked-files=all','--','codex-rs/app-server'],cwd=root/'codex',text=True).strip()};assert not submodule['appServerStatus'];assert submodule['head']=='451c0a437f2434a95c5e3893613f8afb192f4781';assert submodule['head'] in submodule['indexEntry']
for n,h in json.loads((out/f'seal-before-native-round{sys.argv[1]}.json').read_text())['sources'].items():assert sha(root/n)==h,n
for n,h in json.loads((out/f'seal-before-native-round{sys.argv[1]}.json').read_text())['artifacts'].items():assert sha(root/n)==h,n
report={'documents':sorted(docs),'localLinksChecked':checked,'linkFailures':failures,'baselineFiles':len(baseline),'missingBaselineFiles':missing,'baselineChangedFiles':sorted(changed),'separatelyAuthorizedDocumentChanges':intervening,'allowedExistingChangesMatch':True,'newCodeFiles':sorted(newCode),'unexpectedNewFiles':unexpected,'scopedDiffCheckExitCode':result.returncode,'incrementPatchSha256':sha(out/'increment-code-and-docs.patch')}
(out/'document-and-diff-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
(out/'protected-files-check-final.json').write_text(json.dumps({'baselineFiles':len(baseline),'missingFiles':0,'stagedEntriesByteIdentical':True,'stagedDiffSha256':staged,'historicalStagedDiffSha256':historicalStaged,'historicalDiffRenderingMatched':staged==historicalStaged,'indexReconstructionCheck':'staged-index-reconstruction-check.json' if staged!=historicalStaged else None,'protectedGroups':counts,'codex':submodule,'finalSourcesAndArtifactsMatchLastBrowserSeal':True},indent=2)+'\n')
for name in sorted(backups|newCode|{newDoc}):
 target=out/'sources/current'/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/name,target)
 if name in backups:
  target=out/'sources/before'/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(audit/'before'/name,target)
runner=out/'runners';runner.mkdir(exist_ok=True)
for p in [Path('/tmp/litellm-security-revocation-browser.py'),Path('/tmp/litellm-security-revocation-runtime.py'),Path('/tmp/litellm-security-revocation-seal.py')]:shutil.copy2(p,runner/p.name)
shutil.copy2('/tmp/litellm-security-revocation-closure.py',runner/'verify-closure.py')
print({'documents':len(docs),'links':checked,'badLinks':len(failures),'baselineFiles':len(baseline),'changedAllowed':len(changed),'protected':counts,'newCode':len(newCode),'stagedUnchanged':True})

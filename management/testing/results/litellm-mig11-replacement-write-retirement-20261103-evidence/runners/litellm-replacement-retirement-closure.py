from pathlib import Path
import subprocess,json,hashlib,shutil,re,urllib.parse,difflib
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-replacement-write-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence');audit=Path(Path('/tmp/litellm-replacement-retirement-active').read_text())
baseline=json.loads((audit/'baseline.json').read_text());allowed=set(json.loads((audit/'allowed.json').read_text()))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def git(*args):return subprocess.check_output(['/usr/bin/git',*args],cwd=root)
deleted='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeCredentialReplacementIntentService.java'
missing=[n for n in baseline if not (root/n).is_file()];changed=[n for n,h in baseline.items() if (root/n).is_file() and sha(root/n)!=h];assert set(missing)=={deleted},missing;assert set(changed)|set(missing)<=allowed,(set(changed)|set(missing))-allowed
assert sha(out/'sources/original'/deleted)==baseline[deleted]
index=git('ls-files','--stage','-z');assert index==(audit/'staged-entries.bin').read_bytes();staged=git('diff','--cached','--binary');assert staged==(audit/'staged.patch').read_bytes();assert git('rev-parse','HEAD')==(audit/'head').read_bytes()
assert subprocess.check_output(['/usr/bin/git','rev-parse','HEAD'],cwd=root/'codex')==(audit/'codex-head').read_bytes();assert not subprocess.check_output(['/usr/bin/git','status','--porcelain=v1','--','codex-rs/app-server/'],cwd=root/'codex')
current_paths={x.decode() for x in git('ls-files','--cached','--others','--exclude-standard','-z').split(b'\0') if x};new_paths=current_paths-set(baseline)
test='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/'
new_file_names={test+n+'.java' for n in ['gateway/HistoricalNativeCredentialReplacementIntentFixture','gateway/HistoricalDesktopCredentialReplacementServiceFixture','gateway/HistoricalDesktopReplacementKeyServiceFixture','execution/HistoricalDesktopCredentialReplacementControllerFixture','execution/HistoricalDesktopReplacementKeyControllerFixture','gateway/LegacyReplacementWriteRetirementTest']}
new_file_names|={'management/testing/results/'+stem+'.json','docs/specs/litellm-mig11-replacement-write-retirement-development-20261103.md'}
unexpected=[n for n in new_paths if n not in new_file_names and not n.startswith(str(out.relative_to(root))+'/') and (root/n).is_file() and not (root/n).is_symlink()];assert not unexpected,unexpected
rules={'sql':lambda n:n.endswith('.sql'),'desktop':lambda n:n.startswith('desktop-app/'),'managementApplication':lambda n:n.startswith('management/frontend/src/'),'nativePolicy':lambda n:n.startswith('management/litellm-runtime/native-policy-v1/'),'priorEvidence':lambda n:n.startswith('management/testing/results/'),'otherBackend':lambda n:n.startswith('management/backend/') and n not in allowed,'priorDevelopmentRecords':lambda n:n.startswith('docs/specs/litellm-') and '-development-' in n}
protected={}
for category,predicate in rules.items():
 paths=[n for n in baseline if predicate(n)];assert paths,category;assert not set(paths)&(set(changed)|set(missing)),category;protected[category]={'files':len(paths),'unchanged':True}
docs=['docs/specs/litellm-mig11-replacement-write-retirement-development-20261103.md','docs/specs/litellm-a04-implementation-plan.md','docs/specs/litellm-native-current-scope.md','docs/specs/litellm-legacy-exit-plan-20261030.md'];links=0;bad=[]
for name in docs:
 p=root/name
 for target in re.findall(r'(?<!!)\[[^\]]*\]\(([^)]+)\)',p.read_text()):
  target=target.strip().split(' "')[0].strip('<>');plain=target.split('#')[0]
  if not plain or urllib.parse.urlparse(plain).scheme or plain.startswith('//'):continue
  links+=1;q=Path(urllib.parse.unquote(plain));q=q if q.is_absolute() else p.parent/q
  if not q.exists():bad.append({'file':name,'target':target})
assert not bad,bad
diff=subprocess.run(['/usr/bin/git','diff','--check','--',*sorted(set(changed)|set(missing))],cwd=root,text=True,capture_output=True);(out/'diff-check.txt').write_text(diff.stdout+diff.stderr);assert diff.returncode==0
patch=[]
for name in sorted(set(changed)|set(missing)|new_file_names):
 p=root/name
 if p.exists():
  dest=out/'sources/current'/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,dest)
 orig=out/'sources/original'/name;before=orig.read_text().splitlines(keepends=True) if orig.exists() else [];after=p.read_text().splitlines(keepends=True) if p.exists() else []
 if p.suffix in {'.java','.md'}:patch.extend(difflib.unified_diff(before,after,fromfile='original/'+name,tofile=name))
patch_text=''.join(patch);whitespace=[i for i,line in enumerate(patch_text.splitlines(),1) if line.startswith('+') and not line.startswith('+++') and line.rstrip()!=line];assert not whitespace,whitespace
(out/'increment-code-and-docs.patch').write_text(patch_text)
proof=json.loads((out/'source-and-jar-proof.json').read_text());assert sha(root/'management/backend/ruoyi-admin/target/ruoyi-admin.jar')==proof['jarSha256']
seal={'sources':{n:sha(root/n) if (root/n).exists() else None for n in sorted(set(changed)|set(missing)|new_file_names)},'deletedOriginalSources':{deleted:baseline[deleted]},'javaJar':{'path':'management/backend/ruoyi-admin/target/ruoyi-admin.jar','sha256':proof['jarSha256']},'compiledGatewayClasses':proof['compiledClassHashesMatchJar']};(out/'source-build-seal.json').write_text(json.dumps(seal,indent=2)+'\n')
result={'baselineFiles':len(baseline),'intentionallyDeletedBaselineFiles':missing,'deletedOriginalsPreservedByteIdentical':True,'changedExistingFiles':sorted(changed),'onlyAllowedExistingFilesChanged':True,'stagedEntriesByteIdentical':True,'stagedEntriesSha256':hashlib.sha256(index).hexdigest(),'stagedDiffSha256':hashlib.sha256(staged).hexdigest(),'headUnchanged':True,'head':(audit/'head').read_text().strip(),'codexHeadUnchanged':True,'appServerUnchanged':True,'protected':protected,'unexpectedNewFiles':unexpected,'newExternalFiles':sorted(new_file_names),'documents':docs,'linksChecked':links,'badLinks':bad,'diffCheckExitCode':diff.returncode,'ownIncrementAddedLinesHaveNoTrailingWhitespace':True,'sourceAndBuildSealed':True,'formalAcceptance':False}
(out/'final-closure-verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps({k:v for k,v in result.items() if k not in ['changedExistingFiles','newExternalFiles','documents']},ensure_ascii=False))

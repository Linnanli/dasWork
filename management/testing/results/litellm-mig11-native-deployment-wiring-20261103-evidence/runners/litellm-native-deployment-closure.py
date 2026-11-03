from pathlib import Path
import json,hashlib,subprocess,re,urllib.parse,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-native-deployment-wiring-20261103';out=root/'management/testing/results'/(stem+'-evidence');audit=Path(Path('/tmp/litellm-native-deployment-active').read_text())
def git(*args):return subprocess.check_output(['git',*args],cwd=root)
def sha(raw):return hashlib.sha256(raw).hexdigest()
baseline=json.loads((out/'baseline.json').read_text());allowed=json.loads((out/'allowed.json').read_text());changed=[];missing=[]
for n,h in baseline.items():
 if not (root/n).is_file():missing.append(n)
 elif sha((root/n).read_bytes())!=h:changed.append(n)
assert not missing and set(changed)==set(allowed),(missing,changed)
for n,args in [('index.bin',['ls-files','--stage','-z']),('staged.patch',['diff','--cached','--binary']),('head',['rev-parse','HEAD'])]:assert git(*args)==(audit/n).read_bytes(),n
codex=root/'codex';codex_head=subprocess.check_output(['git','rev-parse','HEAD'],cwd=codex);prior=root/'management/testing/results/litellm-mig11-admission-preparation-retirement-20261103-evidence';assert codex_head==(prior/'codex-head').read_bytes();assert not subprocess.check_output(['git','status','--porcelain=v1','--','codex-rs/app-server/'],cwd=codex)
new_external=['management/compose.enterprise-native.yml','management/scripts/enterprise-native-compose.sh','management/.env.enterprise-native.example','management/backend/ruoyi-admin/src/main/resources/application-enterprise-native.yml','management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/EnterpriseNativeProfileTest.java','management/docs/enterprise-native-deployment.md','docs/specs/litellm-mig11-native-deployment-wiring-development-20261103.md','management/testing/results/'+stem+'.json'];assert all(n not in baseline and (root/n).is_file() for n in new_external)
current=[p.decode() for p in git('ls-files','--cached','--others','--exclude-standard','-z').split(b'\0') if p and (root/p.decode()).is_file() and not (root/p.decode()).is_symlink()];new=[n for n in current if n not in baseline];unexpected=[n for n in new if n not in new_external and not n.startswith(str(out.relative_to(root))+'/')];assert not unexpected,unexpected
rc=subprocess.run(['git','diff','--check'],cwd=root,capture_output=True,text=True);(out/'diff-check.txt').write_text(rc.stdout+rc.stderr);assert rc.returncode==0
for n in new_external:
 if n.endswith(('.md','.sh','.yml','.java','.example')):
  check=subprocess.run(['git','diff','--no-index','--check','/dev/null',n],cwd=root,capture_output=True,text=True);assert check.returncode in (0,1) and not check.stdout and not check.stderr,(n,check.returncode,check.stdout,check.stderr)
assert subprocess.run(['git','check-ignore','--quiet','management/.env.enterprise-native'],cwd=root).returncode==0
assert subprocess.run(['git','check-ignore','--quiet','management/.env.enterprise-native.example'],cwd=root).returncode==1
assert (root/'management/scripts/enterprise-native-compose.sh').stat().st_mode&0o111
links=[]
docs=[n for n in allowed+new_external if n.endswith('.md')]
for n in docs:
 for raw in re.findall(r'(?<!!)\[[^\]]*\]\(([^)]+)\)',(root/n).read_text()):
  target=raw.split('#',1)[0].split(' "',1)[0].strip('<>')
  if not target or re.match(r'^[a-z][a-z0-9+.-]*:',target,re.I):continue
  resolved=(root/n).parent/urllib.parse.unquote(target);assert resolved.exists(),(n,raw);links.append({'file':n,'target':raw})
groups={}
for label,predicate in [('appliedSql',lambda n:n.endswith('.sql')),('desktop',lambda n:n.startswith('desktop-app/')),('frontend',lambda n:n.startswith('management/frontend/')),('nativeRuntime',lambda n:n.startswith('management/litellm-runtime/')),('previousEvidence',lambda n:n.startswith('management/testing/results/')),('existingBackend',lambda n:n.startswith('management/backend/'))]:
 entries=[n for n in baseline if predicate(n)];assert not set(entries)&set(changed);groups[label]={'files':len(entries),'unchanged':True}
result={'baselineFiles':len(baseline),'changedExistingFiles':changed,'newExternalFiles':new_external,'missingOriginalFiles':missing,'unexpectedNewFiles':unexpected,'indexSha256':sha((audit/'index.bin').read_bytes()),'stagedDiffSha256':sha((audit/'staged.patch').read_bytes()),'head':git('rev-parse','HEAD').decode().strip(),'indexStagedAndHeadUnchanged':True,'codexHead':codex_head.decode().strip(),'appServerClean':True,'protectedGroups':groups,'markdownLinksChecked':len(links),'diffCheckPassed':True,'newFileWhitespacePassed':True,'realNativeEnvIgnoredAndExampleVisible':True,'originalEntryPointUnchanged':sha((root/'management/scripts/enterprise-compose.sh').read_bytes())==baseline['management/scripts/enterprise-compose.sh']}
assert result['originalEntryPointUnchanged'];(out/'workspace-preservation-check.json').write_text(json.dumps(result,indent=2)+'\n');(out/'links-check.json').write_text(json.dumps(links,ensure_ascii=False,indent=2)+'\n');(out/'status-after.bin').write_bytes(git('status','--porcelain=v1','-z'))
report=root/'management/testing/results'/(stem+'.json');v=json.loads(report.read_text());v['closure']={'status':'PASSED','workspace':result,'evidenceManifest':'SHA256SUMS.json'};report.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n')
for n in allowed+new_external:
 if n==str(report.relative_to(root)):continue
 dest=out/'sources/current'/n;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/n,dest)
(out/'increment.patch').write_bytes(git('diff','--',*allowed));shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps({'baselineFiles':len(baseline),'changedExistingFiles':len(changed),'newExternalFiles':len(new_external),'linksChecked':len(links),'protectedGroups':groups,'indexStagedAndHeadUnchanged':True}))

from pathlib import Path
import json,hashlib,xml.etree.ElementTree as ET,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');audit=Path('/tmp/litellm-amount-20261102-523m3cuy');out=root/'management/testing/results/litellm-mig09-amount-compatibility-20261102-evidence';reportPath=root/'management/testing/results/litellm-mig09-amount-compatibility-20261102.json';r=json.loads(reportPath.read_text())
v=json.loads((out/'document-and-diff-verification.json').read_text());w=json.loads((out/'workspace-preservation-check.json').read_text());assert not v['linkFailures'] and not v['unexpectedNewFiles'] and v['allowedExistingChangesMatch'] and w['indexEntriesUnchanged'] and w['stagedDiffUnchanged'] and not w['missingFiles']
assert len(w['changedFiles'])==35 and all(not x['changedOrMissing'] for x in w['protected'].values())
seal=json.loads((out/'seal-before-browser-round3.json').read_text());changed={k:[n for n,s in seal[k].items() if hashlib.sha256((root/n).read_bytes()).hexdigest()!=s] for k in ['sources','artifacts']};assert not any(changed.values())
final={'against':'seal-before-browser-round3.json','sourceFiles':len(seal['sources']),'artifacts':len(seal['artifacts']),'changedOrMissing':changed,'match':True};(out/'seal-final-verification.json').write_text(json.dumps(final,indent=2)+'\n')
for n in range(1,4):
 xml=ET.parse(out/f'browser-round{n}-junit.xml').getroot();suites=list(xml.iter('testsuite'));totals={k:sum(int(s.get(k,'0')) for s in suites) for k in ['tests','failures','errors','skipped']}
 assert totals['tests']==1 and totals['skipped']==0 and totals['failures']+totals['errors']==(0 if n==3 else 1),totals
 r['checks']['browserRounds'][n-1]['junitCounts']=totals
r['pathBase']='management/testing, relative to repository root'
r['preservation'].update(appServerFinalCheck='results/'+out.name+'/app-server-final-check.json',indexEntriesUnchanged=True,stagedDiffUnchanged=True,stagedDiffSha256=w['stagedDiffSha256'],protectedRegularFiles=w['protected'],missingBaselineFiles=0)
r['closure']={'documents':len(v['documents']),'localLinksChecked':v['localLinksChecked'],'linkFailures':v['linkFailures'],'scopedDiffCheckExitCode':v['scopedDiffCheckExitCode'],'incrementPatchSha256':v['incrementPatchSha256'],'verification':'results/'+out.name+'/document-and-diff-verification.json','screenshotManuallyViewed':'results/'+out.name+'/browser-round3/e2e-desktop-native-session-511da-els-from-Shanghai-log-dates-chromium/actual-native-daily-and-Shanghai-log-dates.png','applicationChecksNotRepeatedForDocuments':True}
reportPath.write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n')
for src,dest in [('verify-closure.py','verify-closure-final.py'),('finalize-evidence.py','finalize-evidence.py')]:shutil.copy2(audit/src,out/'runners'/dest)
# Exclude this manifest from itself; preserve the failed rounds along with current sources and outputs.
items={}
for p in sorted(out.rglob('*')):
 if p.is_file() and p.name!='SHA256SUMS-final.json':items[str(p.relative_to(out))]=hashlib.sha256(p.read_bytes()).hexdigest()
manifest={'scope':'All batch evidence files except this manifest; current report and development record separately sealed below','files':items,'reportSha256':hashlib.sha256(reportPath.read_bytes()).hexdigest(),'developmentRecordSha256':hashlib.sha256((root/'docs/specs/litellm-mig09-amount-compatibility-development-20261102.md').read_bytes()).hexdigest()}
(out/'SHA256SUMS-final.json').write_text(json.dumps(manifest,indent=2)+'\n')
print({'development':r['stages']['development'],'localAcceptance':r['stages']['localAcceptance'],'formalAcceptance':r['stages']['formalAcceptance'],'links':v['localLinksChecked'],'sourceAndArtifactMatch':not any(changed.values()),'evidenceFilesSealed':len(items),'indexPreserved':w['indexEntriesUnchanged']})

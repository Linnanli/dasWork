from pathlib import Path
import hashlib,json,zipfile,shutil,xml.etree.ElementTree as ET
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-native-deployment-wiring-20261103-evidence'
def sha(raw):return hashlib.sha256(raw).hexdigest()
seal=json.loads((out/'backend-round1-source-seal.json').read_text())
for p,h in seal.items():
 assert sha((root/p).read_bytes())==h,p
 dest=out/'sources/current'/p;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/p,dest)
jar=root/'management/backend/ruoyi-admin/target/ruoyi-admin.jar';resource='application-enterprise-native.yml';source=root/'management/backend/ruoyi-admin/src/main/resources'/resource
previous=json.loads((root/'management/testing/results/litellm-mig11-admission-preparation-retirement-20261103-evidence/source-and-jar-proof.json').read_text())
with zipfile.ZipFile(jar) as z:
 assert z.read('BOOT-INF/classes/'+resource)==source.read_bytes()
 assert not any('EnterpriseNativeProfileTest' in n or 'HistoricalExecutionAdmissionPolicyFixture' in n for n in z.namelist())
 class_hashes={n:sha(z.read('BOOT-INF/classes/'+n)) for n in previous['compiledClassHashesMatchJar']}
 assert class_hashes==previous['compiledClassHashesMatchJar']
 for n,h in class_hashes.items():assert sha((root/'management/backend/ruoyi-admin/target/classes'/n).read_bytes())==h
xmls=list((out/'backend-round1/surefire-reports').glob('TEST-*.xml'));assert len(xmls)==1
suite=ET.parse(xmls[0]).getroot();assert tuple(int(suite.get(n)) for n in ['tests','failures','errors','skipped'])==(4,0,0,0)
compose=json.loads((out/'compose-config-check.json').read_text());assert compose['state']=='PASSED' and len(compose['checks'])==19 and len(compose['springPlaceholdersPresentInBackendEnvironment'])==14
result={'frozenSourceEntries':len(seal),'allFrozenSourcesMatch':True,'jarSha256':sha(jar.read_bytes()),'nativeProfileResourceSha256':sha(source.read_bytes()),'jarNativeProfileByteMatchesSource':True,'previousProductionClassHashesUnchanged':class_hashes,'testOnlyClassesAbsentFromJar':True,'unitTests':4,'failures':0,'errors':0,'skipped':0,'composeChecksFinalRound':19,'composeSpringVariables':14,'javaApplicationBootedSeparately':False,'nativeRuntimeStarted':False,'providerCalls':0,'formalAcceptance':'NOT_RUN'}
(out/'source-and-jar-proof.json').write_text(json.dumps(result,indent=2)+'\n');(out/'runners').mkdir(exist_ok=True);shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps({k:v for k,v in result.items() if k!='previousProductionClassHashesUnchanged'}))

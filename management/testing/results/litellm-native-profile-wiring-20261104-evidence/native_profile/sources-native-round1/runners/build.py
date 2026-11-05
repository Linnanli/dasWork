from pathlib import Path
import subprocess,json,time,hashlib,zipfile,shutil
root=Path(__file__).resolve().parents[5]
out=root/'management/testing/results/litellm-native-profile-wiring-20261104-evidence'
command=['./mvnw','-o','-B','-ntp','-Pdev,gen','-pl','ruoyi-admin','-am','-Dtest=EnterpriseNativeProfileTest','-Dsurefire.failIfNoSpecifiedTests=false','-DskipITs','package']
start=time.monotonic()
with (out/'backend-package-round1.log').open('wb') as f:
 result=subprocess.run(command,cwd=root/'management/backend',stdout=f,stderr=subprocess.STDOUT)
(out/'backend-package-round1-meta.json').write_text(json.dumps({'command':command,'exitCode':result.returncode,'seconds':round(time.monotonic()-start,2)},indent=2)+'\n')
if result.returncode:raise SystemExit(result.returncode)
xml=root/'management/backend/ruoyi-admin/target/surefire-reports/TEST-org.dromara.web.enterprise.gateway.EnterpriseNativeProfileTest.xml'
shutil.copy2(xml,out/'EnterpriseNativeProfileTest-round1.xml')
old=json.loads((out/'original-build.json').read_text());jar=root/'management/backend/ruoyi-admin/target/ruoyi-admin.jar'
with zipfile.ZipFile(jar) as z:
 actual={n:hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist() if n.startswith('BOOT-INF/classes/') and n.endswith('.class')}
 assert actual==old['productionClasses'],'Unexpected production bytecode change'
 raw=z.read('BOOT-INF/classes/application-enterprise-native.yml')
 source=(root/'management/backend/ruoyi-admin/src/main/resources/application-enterprise-native.yml').read_bytes()
 assert raw==source
 report={'jarSha256':hashlib.sha256(jar.read_bytes()).hexdigest(),'nativeProfileSha256':hashlib.sha256(raw).hexdigest(),'packagedProfileMatchesSource':True,'productionClassesByteIdentical':len(actual),'oldJarSha256':old['jarSha256']}
(out/'packaged-profile-check.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report))

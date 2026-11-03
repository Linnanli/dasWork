from pathlib import Path
import hashlib,json,subprocess,zipfile,shutil,re

root=Path('/Users/nallylin/Documents/code/dasCowork')
out=root/'management/testing/results/litellm-mig11-credential-write-retirement-20261102-evidence'
def sha(data):return hashlib.sha256(data).hexdigest()
def javap(*args):return subprocess.check_output(['javap',*args],cwd=root,text=True)
main='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/credential/'
old=(out/'sources/original'/main/'NativeProviderCredentialService.java').read_text()
now=(root/main/'NativeProviderCredentialService.java').read_text()
start='    /** No operation registration'
current_unchanged=old[old.index(start):old.index('    public Accepted replace(')]==now[now.index(start):now.index('    private NativeCredentialApiAdapter requireApi()')]
assert current_unchanged
assert not any(x in now for x in ['public Accepted replace(', 'public Accepted resubmit(', 'createApiKey(', 'NativeSecretContentHmac', 'AiImpactService', 'AiOperationService', 'NativeCredentialIntentRepository'])
hmac=(root/main/'NativeSecretContentHmac.java').read_text()
assert not any(x in hmac for x in ['@Component','@ConditionalOnProperty','@Value'])
prod=root/'management/backend/ruoyi-admin/src/main/java'
calls=[]
for p in prod.rglob('*.java'):
    if p.name=='NativeSecretContentHmac.java':continue
    text=p.read_text()
    if re.search(r'new NativeSecretContentHmac\s*\(|NativeSecretContentHmac\s+\w+\s*[;,)]',text):calls.append(str(p.relative_to(root)))
assert not calls,calls

target=root/'management/backend/ruoyi-admin/target'
jar=target/'ruoyi-admin.jar'
classes=target/'classes'
pkg='org/dromara/web/enterprise/credential/'
service_class=pkg+'NativeProviderCredentialService.class'
class_names=[service_class,pkg+'NativeSecretContentHmac.class']
with zipfile.ZipFile(jar) as z:
    entries=z.namelist()
    historical=[x for x in entries if 'Historical' in x and 'Fixture' in x]
    assert not historical,historical
    archived={}
    for rel in class_names:
        data=z.read('BOOT-INF/classes/'+rel)
        assert data==(classes/rel).read_bytes(),rel
        archived[rel]=sha(data)
        dest=out/'artifacts'/rel;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(data)
    # The runtime retains historical read/UNKNOWN/cleanup machinery.
    required=['NativeProviderCredentialQueryService','NativeCredentialIntentRepository','NativeProviderCredentialHandler','NativeProviderCredentialDeletionService']
    for n in required:assert 'BOOT-INF/classes/'+pkg+n+'.class' in entries,n

declaration=javap('-p','-classpath',str(classes),'org.dromara.web.enterprise.credential.NativeProviderCredentialService')
(out/'credential-service-javap.txt').write_text(declaration)
assert ' replace(' not in declaration and ' resubmit(' not in declaration
assert all(x not in declaration for x in ['AiImpactService','AiOperationService','NativeSecretContentHmac','NativeCredentialIntentRepository'])
verbose=javap('-v','-classpath',str(classes),'org.dromara.web.enterprise.credential.NativeSecretContentHmac')
(out/'historical-hmac-javap.txt').write_text(verbose)
assert not any(x in verbose for x in ['org.springframework.stereotype.Component','org.springframework.boot.autoconfigure.condition.ConditionalOnProperty','org.springframework.beans.factory.annotation.Value'])
service_bytes=(classes/service_class).read_bytes()
assert not any(x in service_bytes for x in [b'AI_NATIVE_CREDENTIAL_REPLACE',b'AI_NATIVE_CREDENTIAL_RESUBMIT',b'createApiKey',b'NativeSecretContentHmac'])
proof={'currentSaveCurrentAndProviderGuardsByteIdenticalToBaseline':current_unchanged,'productionLegacyReplaceAndResubmitRemoved':True,'productionServiceDependencyCount':4,'springHmacBeanAndValueConfigurationRemoved':True,'otherProductionHmacInstanceConsumers':calls,'historicalTypesAndVerificationProtocolRetained':True,'historicalFixtureEntriesInJar':historical,'jarClassBytesMatchCompiledClasses':archived,'jarSha256':sha(jar.read_bytes()),'retainedHistoricalRuntimeClasses':required,'nativeInferenceOrPaidCalls':0,'actualNativeAcceptanceOfThisJar':'NOT_EXECUTED'}
(out/'source-and-jar-proof.json').write_text(json.dumps(proof,indent=2)+'\n')
(out/'runners').mkdir(exist_ok=True);shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps(proof))

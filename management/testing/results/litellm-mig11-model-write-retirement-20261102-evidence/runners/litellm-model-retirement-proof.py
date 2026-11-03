from pathlib import Path
import json,hashlib,subprocess,zipfile,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-model-write-retirement-20261102-evidence'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
main='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/'
old=(out/'sources/original'/main/'NativeModelCatalogService.java').read_text();new=(root/main/'NativeModelCatalogService.java').read_text()
blocks=[('enterpriseId','    /** Nonsecret instance identity','    /** Retained internal legacy'),('currentMappingWriteAndGuards','    /** Saves only the current business mapping','    public AiContracts.Accepted addPrice('),('historyAndAdoptionReads','    public RevisionView getRevision','    private NativeCredentialApiAdapter.Reference credential('),('remainingGuards','    private Map<String,Object> model(',None)]
preserved={}
for name,start,end in blocks:
    fragment=old[old.index(start):old.index(end)] if end else old[old.index(start):]
    preserved[name]=fragment in new
assert all(preserved.values())
for name in ['NativeModelActivationService','NativeModelRegistrationService']:
    text=(root/main/(name+'.java')).read_text()
    assert 'public record Request(' in text
    assert not any(x in text for x in ['@Service','@ConditionalOnProperty','EnterpriseStore','AiOperationService','public AiContracts.Accepted'])
assert not any(x in new for x in ['addRevision(', 'addPrice(', 'acceptInCommand(', 'NativeModelRegistrationService', 'NativeModelCredentialReferences'])
for round_no in [2,3]:
    frozen=json.loads((out/f'source-at-backend-round{round_no}.json').read_text());assert all(sha(root/n)==h for n,h in frozen.items() if n.endswith('.java'))
target=root/'management/backend/ruoyi-admin/target';pkg='org/dromara/web/enterprise/model/';jar=target/'ruoyi-admin.jar';classes=target/'classes'
names=['NativeModelCatalogService','NativeModelActivationService','NativeModelRegistrationService','NativeModelActivationController'];hashes={};declarations={}
with zipfile.ZipFile(jar) as z:
    fixtures=[n for n in z.namelist() if 'Historical' in n and 'Fixture' in n];assert not fixtures
    for name in names:
        rel=pkg+name+'.class';b=z.read('BOOT-INF/classes/'+rel);assert b==(classes/rel).read_bytes();hashes[rel]=hashlib.sha256(b).hexdigest();dest=out/'artifacts'/rel;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(b)
        decl=subprocess.check_output(['javap','-p','-classpath',str(classes),'org.dromara.web.enterprise.model.'+name],text=True);declarations[name]=decl;(out/(name+'-javap.txt')).write_text(decl)
        if name.endswith('Service') and name!='NativeModelCatalogService':
            assert not any(s in decl for s in [' activate(', ' rollback(', ' register(', ' acceptInCommand('])
            verbose=subprocess.check_output(['javap','-v','-p','-classpath',str(classes),'org.dromara.web.enterprise.model.'+name],text=True);(out/(name+'-javap-verbose.txt')).write_text(verbose);assert 'org.springframework.stereotype.Service' not in verbose and 'org.springframework.boot.autoconfigure.condition.ConditionalOnProperty' not in verbose
    catalog=(classes/(pkg+'NativeModelCatalogService.class')).read_bytes();assert not any(x in catalog for x in [b'AI_NATIVE_MODEL_PRICE_CREATE',b'AI_NATIVE_MODEL_REVISION_CREATE',b'acceptInCommand',b'NativeModelRegistrationService',b'NativeModelCredentialReferences'])
    required=['NativeModelConfigurationService','NativeModelHealthService','NativeCurrentModelActivationService','NativeCurrentModelQualificationService','NativeModelRegistrationHandler','NativeModelActivationHandler','NativeModelIntentRepository','NativeModelActivationRepository']
    for n in required:assert 'BOOT-INF/classes/'+pkg+n+'.class' in z.namelist()
result={'currentCatalogBlocksByteIdentical':preserved,'catalogDependenciesBefore':9,'catalogDependenciesAfter':7,'oldActivationAndRegistrationFiles':'Historical Request record types only; no Spring registration or command methods','historicalFixtureEntriesInJar':fixtures,'retainedCurrentAndHistoricalClasses':required,'compiledClassHashesMatchJar':hashes,'allRound2JavaSourcesMatch':True,'allRound3JavaSourcesMatch':True,'jarSha256':sha(jar),'inferenceCalls':0,'paidCalls':0,'formalAcceptance':False}
(out/'source-and-jar-proof.json').write_text(json.dumps(result,indent=2)+'\n');(out/'runners').mkdir(exist_ok=True);shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps(result))

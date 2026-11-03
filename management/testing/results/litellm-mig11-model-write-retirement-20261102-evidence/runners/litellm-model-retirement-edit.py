from pathlib import Path
import re
root=Path('/Users/nallylin/Documents/code/dasCowork')
main=root/'management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model'
test=root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise'

def remove_spring(s):
    for text in ['import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;\n','import org.springframework.stereotype.Service;\n','@Service\n','@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")\n']:
        assert text in s;s=s.replace(text,'')
    return s

for simple in ['NativeModelActivationService','NativeModelRegistrationService']:
    p=main/(simple+'.java');old=p.read_text();historical='Historical'+simple+'Fixture'
    start=old.index('    public record Request(');end=old.index('}',start)+1;record=old[start:end]
    fixture=remove_spring(old).replace(record+'\n','')
    fixture=fixture.replace('public final class '+simple,'public final class '+historical).replace('public '+simple+'(','public '+historical+'(')
    fixture=fixture.replace('package org.dromara.web.enterprise.model;','package org.dromara.web.enterprise.model;\n\nimport org.dromara.web.enterprise.model.'+simple+'.Request;')
    fixture=re.sub(r'/\*\*[^*]*(?:\*(?!/)[^*]*)*\*/\npublic final class', '/** Test-only historical command construction; never registered with Spring or packaged as runtime behavior. */\npublic final class',fixture,count=1)
    q=test/'model'/(historical+'.java');assert not q.exists();q.write_text(fixture)
    imports='\nimport org.dromara.web.enterprise.gateway.NativeV1Contracts;\n' if simple=='NativeModelActivationService' else ''
    p.write_text('package org.dromara.web.enterprise.model;\n'+imports+'\n/** Historical request payload only. New commands use current configuration; legacy producers have exited. */\npublic final class '+simple+' {\n'+record+'\n    private '+simple+'() { }\n}\n')

p=main/'NativeModelCatalogService.java';old=p.read_text()
# Extract only historical writes and the helpers they originally used.
fixture=old[:old.index('    /** Nonsecret instance identity')]+old[old.index('    /** Retained internal legacy'):old.index('    /** Saves only the current business mapping')]+old[old.index('    private record MappingDraft'):old.index('    public RevisionView getRevision')]+old[old.index('    private RevisionView revision('):old.index('    private PriceView price(')]+old[old.index('    private NativeCredentialApiAdapter.Reference credential('):]
fixture=remove_spring(fixture).replace('NativeModelCatalogService','HistoricalNativeModelCatalogFixture').replace('NativeModelRegistrationService','HistoricalNativeModelRegistrationServiceFixture')
fixture=fixture.replace('    private final NativeCredentialIntentRepository credentialIntents;\n','').replace(',\n        NativeCredentialIntentRepository credentialIntents)',')').replace(';this.credentialIntents=credentialIntents;',';')
fixture=fixture.replace('    /** Internal mapping identity used only to challenge the deployed Router; no provider material leaves the store. */\n    public record DeploymentReference(String deploymentId,String route,String effectiveCostDigest) { }\n','')
fixture='\n'.join(line for line in fixture.split('\n') if not line.startswith('    private <T>T read('))
fixture=fixture.replace('/** Native metadata and candidate commands. Declared evidence is never promoted to verified runtime pricing or adoption. */','/** Test-only historical mapping/price construction. Current mapping and historical reads use the production catalog. */')
q=test/'model/HistoricalNativeModelCatalogFixture.java';assert not q.exists();q.write_text(fixture)

current=old[:old.index('    /** Retained internal legacy')]+old[old.index('    /** Saves only the current business mapping'):old.index('    public AiContracts.Accepted addPrice(')]+old[old.index('    public RevisionView getRevision'):old.index('    private NativeCredentialApiAdapter.Reference credential(')]+old[old.index('    private Map<String,Object> model('):]
current=current.replace('import org.dromara.web.enterprise.credential.NativeModelCredentialReferences;\n','').replace('import java.math.BigDecimal;\n','').replace('import java.time.Instant;\n','')
current=current.replace(';private final NativeModelRegistrationService registration;',';').replace('    private final NativeModelCredentialReferences references;\n','')
current=current.replace('AiControlService control,NativeModelRegistrationService registration,NativeModelCredentialReferences references,\n        NativeCredentialIntentRepository credentialIntents)','AiControlService control,NativeCredentialIntentRepository credentialIntents)')
current=current.replace(';this.registration=registration;this.references=references;',';')
current=current.replace('/** Native metadata and candidate commands. Declared evidence is never promoted to verified runtime pricing or adoption. */','/** Current business mapping and retained native history reads; historical candidate/price producers have exited. */')
assert 'addPrice(' not in current and 'addRevision(' not in current and 'registration' not in current
p.write_text(current)

# Update constructors without changing current reads or historical SQL expectations.
def constructor(s,start):
    pos=s.index('(',start)+1;level=0;quote=None;escape=False;args=[];part=pos
    for i in range(pos,len(s)):
        c=s[i]
        if quote:
            if escape:escape=False
            elif c=='\\':escape=True
            elif c==quote:quote=None
            continue
        if c in ['"',"'"]:quote=c
        elif c in '([{':level+=1
        elif c in ')]}':
            if c==')' and level==0:args.append(s[part:i].strip());return i,args
            level-=1
        elif c==',' and level==0:args.append(s[part:i].strip());part=i+1
    raise AssertionError('unclosed constructor')

for p in test.rglob('*.java'):
    if p.name.startswith('HistoricalNativeModel'):continue
    s=p.read_text();before=s
    for simple in ['NativeModelActivationService','NativeModelRegistrationService']:
        s=re.sub(r'\b'+simple+r'\b(?!\.Request)', 'Historical'+simple+'Fixture', s)
    needle='new NativeModelCatalogService('
    cursor=0
    while (start:=s.find(needle,cursor))>=0:
        end,args=constructor(s,start);assert len(args)==9,(p,args)
        replacement=needle+','.join(args[:6]+args[8:])+')';extra=''
        if p.name in ['NativeModelRegistrationIT.java','NativeV1SourceContractIT.java']:
            init='new HistoricalNativeModelCatalogFixture('+','.join(args[:8])+')'
            extra=';\n'+('        historicalCatalog=' if p.name=='NativeModelRegistrationIT.java' else '            var historicalCatalog=')+init
        s=s[:start]+replacement+extra+s[end+1:];cursor=start+len(replacement)+len(extra)
    if p.name in ['NativeModelRegistrationIT.java','NativeV1SourceContractIT.java']:
        s=s.replace('catalog.addRevision(','historicalCatalog.addRevision(').replace('catalog.addPrice(','historicalCatalog.addPrice(')
        if p.name=='NativeModelRegistrationIT.java':
            old_field='private NativeModelCatalogService catalog;';assert old_field in s;s=s.replace(old_field,old_field+'private HistoricalNativeModelCatalogFixture historicalCatalog;')
    if s!=before:p.write_text(s)

controller=main/'NativeModelActivationController.java';s=controller.read_text();s=s.replace('import org.dromara.web.enterprise.EnterpriseSessions;','import org.dromara.web.enterprise.EnterpriseSessions;\nimport org.dromara.web.enterprise.EnterpriseException;')
start=s.index('    private final EnterpriseSessions sessions;');end=s.index('    @PostMapping',start)
s=s[:start]+'''    private final EnterpriseSessions sessions;
    public NativeModelActivationController(EnterpriseSessions sessions) { this.sessions=sessions; }
'''+s[end:]
for method in ['activate','rollback']:
    old_start='        return ResponseEntity.accepted().body(R.ok(activations.'+method+'('
    a=s.index(old_start);b=s.index('));',a)+3
    s=s[:a]+'        sessions.requireAiAdmin();throw legacyWriteClosed();'+s[b:]
s=s[:-2]+'''    private static EnterpriseException legacyWriteClosed() {
        return new EnterpriseException("LEGACY_MODEL_ACTIVATION_RETIRED",410,"历史报告激活与回退已停止，请使用当前配置启用入口");
    }
}
'''
assert 'activations.' not in s;controller.write_text(s)
print('retired catalog legacy writes and activation/registration producers; current catalog dependencies 9 -> 7')

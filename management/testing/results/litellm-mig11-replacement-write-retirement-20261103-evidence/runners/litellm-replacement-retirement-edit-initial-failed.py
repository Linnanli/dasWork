from pathlib import Path
import re,shutil,importlib.util
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-replacement-write-retirement-20261103-evidence';main=root/'management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise';test=root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise'
spec=importlib.util.spec_from_file_location('methods','/tmp/litellm-task-retirement-methods.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
renames={'DesktopCredentialReplacementService':'HistoricalDesktopCredentialReplacementServiceFixture','DesktopReplacementKeyService':'HistoricalDesktopReplacementKeyServiceFixture','NativeCredentialReplacementIntentService':'HistoricalNativeCredentialReplacementIntentFixture','DesktopCredentialReplacementController':'HistoricalDesktopCredentialReplacementControllerFixture','DesktopReplacementKeyController':'HistoricalDesktopReplacementKeyControllerFixture'}
for owner in ['NativeCredentialReplacementIntentService','DesktopCredentialReplacementService','DesktopReplacementKeyService']:
 original=(main/'gateway'/(owner+'.java')).read_text();s=original
 for before,after in renames.items():s=re.sub(r'\b'+before+r'\b',after,s)
 s=s.replace('@Service\n','').replace('@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")\n','').replace('import org.springframework.stereotype.Service;\n','').replace('import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;\n','')
 if owner!='NativeCredentialReplacementIntentService':
  s=s.replace('    private final EnterpriseStore store;',f'    private final {owner} current;\n    private final EnterpriseStore store;',1)
  start=s.index('public '+renames[owner]+'(');brace=s.index('{',start);s=s[:brace+1]+f'\n        this.current=new {owner}(store,sessions);'+s[brace+1:]
  a,b=m.span(s,'operation');s=s[:a]+'    public Map<String,Object> operation(String operation){return current.operation(operation);}\n'+s[b:]
 p=test/'gateway'/(renames[owner]+'.java');assert not p.exists();p.write_text(s)
 if owner!='NativeCredentialReplacementIntentService':
  imports='''package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
'''
  proof='DesktopCredentialReplacementProof' if owner=='DesktopCredentialReplacementService' else 'DesktopReplacementKeyProof'
  source=imports+'import static org.dromara.web.enterprise.execution.'+proof+'.*;\n\n/** Original operation metadata only; replacement preparation, issue and claim producers have exited. */\n@Service\n@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")\npublic final class '+owner+' {\n    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin){ }\n    private final EnterpriseStore store;private final EnterpriseSessions sessions;\n    public '+owner+'(EnterpriseStore store,EnterpriseSessions sessions){this.store=store;this.sessions=sessions;}\n'
  for name in ['operation','receipt','live','commit','missing']:source+=m.method(original,name)
  source+='}\n';(main/'gateway'/(owner+'.java')).write_text(source)
for owner in ['DesktopCredentialReplacementController','DesktopReplacementKeyController']:
 original=(main/'execution'/(owner+'.java')).read_text();s=original
 for before,after in renames.items():s=re.sub(r'\b'+before+r'\b',after,s)
 s=s.replace('@RestController\n','@org.springframework.boot.test.context.TestComponent\n@RestController\n',1);p=test/'execution'/(renames[owner]+'.java');assert not p.exists();p.write_text(s)
 proof='DesktopCredentialReplacementProof' if owner=='DesktopCredentialReplacementController' else 'DesktopReplacementKeyProof'
 service='DesktopCredentialReplacementService' if owner=='DesktopCredentialReplacementController' else 'DesktopReplacementKeyService';field='replacement' if owner=='DesktopCredentialReplacementController' else 'keys'
 source='''package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletResponse;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.'''+service+''';
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.execution.'''+proof+'''.*;

/** Original replacement operation reads; legacy writes remain closed after Desktop authentication. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class '''+owner+''' {
    private final '''+service+' '+field+''';private final EnterpriseSessions sessions;
    public '''+owner+'('+service+' '+field+',EnterpriseSessions sessions){this.'+field+'='+field+''';this.sessions=sessions;}
'''
 paths=[('challenge','/tasks/{taskId}/generations/{generation}/credential-replacement/challenges'),('prepare','/tasks/{taskId}/generations/{generation}/credential-replacement')] if owner=='DesktopCredentialReplacementController' else [('challenge','/tasks/{taskId}/generations/{generation}/replacement-key/challenges'),('issue','/tasks/{taskId}/generations/{generation}/replacement-key:issue'),('claim','/tasks/{taskId}/generations/{generation}/replacement-key:claim')]
 for method,path in paths:
  result='void' if method=='claim' else 'R<?>';extra=',HttpServletResponse response' if method=='claim' else ''
  source+=f'    @PostMapping("{path}") public {result} {method}(@PathVariable String taskId,@PathVariable String generation,@RequestBody String body{extra})'+'{AiJson.query(Set.of());sessions.requireDesktop();throw retired();}\n'
 source+=m.method(original,'operation')+'    public record Signed(Intent intent,String challengeId,String signature){ }\n    private static EnterpriseException retired(){return new EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED",410,"旧执行写入口已退出，请使用当前会话 Key");}\n}\n';(main/'execution'/(owner+'.java')).write_text(source)
p=main/'gateway/GatewayServiceConfiguration.java';s=p.read_text();a,b=m.span(s,'nativeCredentialReplacementIntents');assert s[:a].endswith('    @Bean ');a-=len('    @Bean ');s=s[:a]+s[b:];p.write_text(s)
(main/'gateway/NativeCredentialReplacementIntentService.java').unlink()
for filename in ['NativeTurnActivationIT.java','NativeDiagnosticWorkbenchEmployee.java']:
 p=test/'gateway'/filename;s=p.read_text()
 for before,after in renames.items():s=re.sub(r'\b'+before+r'\b',after,s)
 p.write_text(s)
p=test/'gateway/NativeRequestFixtureIsolationTest.java';s=p.read_text();anchor='    }\n    @TestComponent';assert anchor in s
extra=''
for owner in ['DesktopCredentialReplacementController','DesktopReplacementKeyController']:extra+='        assertTrue(application.getBeansOfType(org.dromara.web.enterprise.execution.'+renames[owner]+'.class).isEmpty());\n'
s=s.replace(anchor,extra+anchor,1);anchor='org.dromara.web.enterprise.execution.HistoricalDesktopGenerationControllerFixture.class})';assert anchor in s;s=s.replace(anchor,'org.dromara.web.enterprise.execution.HistoricalDesktopGenerationControllerFixture.class,'+','.join('org.dromara.web.enterprise.execution.'+renames[n]+'.class' for n in ['DesktopCredentialReplacementController','DesktopReplacementKeyController'])+'})',1);p.write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name);shutil.copy2('/tmp/litellm-task-retirement-methods.py',out/'runners/method-helper.py');print('Retired replacement writers; preserved original reads and added explicit historical fixtures')

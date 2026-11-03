from pathlib import Path
import re,json,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-task-write-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence');main=Path('management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution');test=Path('management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/execution')
def original(n):return (out/'sources/original'/main/(n+'.java')).read_text()
def span(s,n):
 lines=s.splitlines(keepends=True);i=next(i for i,l in enumerate(lines) if re.match(r'^    (?:@.*? )?(?:public |private |static |Map<).*\b'+re.escape(n)+r'\(',l));j=i+1
 if not lines[i].rstrip().endswith('}'):
  while j<len(lines) and not re.match(r'^    [^ \n}]',lines[j]):j+=1
 return sum(map(len,lines[:i])),sum(map(len,lines[:j]))
def method(s,n):a,b=span(s,n);return s[a:b]
def remove(s,n):
 a,b=span(s,n);prefix=s[:a];match=re.search(r'    /\*\*[^\n]*\*/\n$',prefix)
 if match:a=match.start()
 return s[:a]+s[b:]
def fixture(s,old,new):return s.replace(old,new).replace('@Service\n','').replace('@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")\n','').replace('@Autowired\n','')
def put(n,s,where=main):p=root/where/(n+'.java');p.write_text(s)
# Task history and deadlines stay in production; the explicit fixture delegates those reads.
s=original('DesktopTaskService');f=fixture(s,'DesktopTaskService','HistoricalDesktopTaskServiceFixture').replace('TaskExecutionLimitService limits','HistoricalTaskExecutionLimitFixture limits');f=f.replace('private final SecureRandom random=new SecureRandom();','private final SecureRandom random=new SecureRandom();private final DesktopTaskService current;');f=f.replace('this.limits=limits;}','this.limits=limits;this.current=new DesktopTaskService(store,sessions,instances,limits.currentService());}')
for m,args in [('task','String id'),('operation','String id'),('executionDeadline','String id')]:
 a,b=span(f,m);f=f[:a]+f'    public Map<String,Object> {m}({args}){{return current.{m}(id);}}\n'+f[b:]
f=f.replace('    /** Permanent task/thread ownership from a current real Desktop session. Creation never grants execution. */','    /** Explicit historical task writers; current history and deadlines delegate to production. */');put('HistoricalDesktopTaskServiceFixture',f,test)
for m in ['challenge','create','challengeRow','matches','requireUnownedThread','challengeView','payload','conflict']:s=remove(s,m)
s=s.replace('import java.security.SecureRandom;\n','').replace('    private final SecureRandom random=new SecureRandom();\n','').replace('/** Permanent task/thread ownership from a current real Desktop session. Creation never grants execution. */','/** Permanent original task/thread history and deadlines; task challenge/create producers have exited. */');put('DesktopTaskService',s)
# Entire preparation class only produced cancelled per-task authorization; retain it explicitly in tests.
f=fixture(original('DesktopGenerationPreparationService'),'DesktopGenerationPreparationService','HistoricalDesktopGenerationPreparationFixture').replace('TaskExecutionLimitService limits','HistoricalTaskExecutionLimitFixture limits');put('HistoricalDesktopGenerationPreparationFixture',f,test);(root/main/'DesktopGenerationPreparationService.java').unlink()
s=original('DesktopGenerationService');f=fixture(s,'DesktopGenerationService','HistoricalDesktopGenerationServiceFixture').replace('TaskExecutionLimitService limits','HistoricalTaskExecutionLimitFixture limits').replace('DesktopGenerationPreparationService','HistoricalDesktopGenerationPreparationFixture');f=f.replace('private final SecureRandom random=new SecureRandom();','private final SecureRandom random=new SecureRandom();private final DesktopGenerationService current;').replace('this.limits=limits;this.preparation=preparation;','this.limits=limits;this.preparation=preparation;this.current=new DesktopGenerationService(store,sessions,json);');a,b=span(f,'operation');f=f[:a]+'    public Map<String,Object> operation(String id){return current.operation(id);}\n'+f[b:];put('HistoricalDesktopGenerationServiceFixture',f,test)
head=s[:s.index('/** Signed generation')].replace('import org.dromara.web.enterprise.model.DesktopModelCatalogService;\n','').replace('import java.security.SecureRandom;\n','').replace('import java.sql.Timestamp;\n','')
s=head+'''/** Current owner reads of original generation receipts; challenge/create and preparation producers have exited. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopGenerationService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiJson json;
    public DesktopGenerationService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json){this.store=store;this.sessions=sessions;this.json=json;}
'''+''.join(method(s,m) for m in ['operation','receipt','live','commit','missing'])+'}\n';put('DesktopGenerationService',s)
# Freeze/configuration are test-only; production reconstructs only the original stored policy.
s=original('TaskExecutionLimitService');names=['freezeConfigured','parse','positive','task','control','transaction','unavailable'];body=''.join(method(s,m) for m in names);imports=s[:s.index('/** Task-wide')].replace('import org.springframework.beans.factory.annotation.Value;\n','').replace('import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;\n','').replace('import org.springframework.stereotype.Service;\n','');delegates=''
for declaration,call in [('Snapshot snapshot(String id)','snapshot(id)'),('Snapshot snapshotCommit(String id)','snapshotCommit(id)'),('Snapshot requirePreparationCommit(String id)','requirePreparationCommit(id)'),('Preparation requirePreparationCommit(String id,String resume,String thread)','requirePreparationCommit(id,resume,thread)'),('Instant capActiveDeadlineCommit(String id,Instant deadline)','capActiveDeadlineCommit(id,deadline)'),('Instant readActiveDeadlineCommit(String id,long generation,String thread,String policy,Instant deadline)','readActiveDeadlineCommit(id,generation,thread,policy,deadline)'),('void requireNativeHoldCommit(String id,long generation)','requireNativeHoldCommit(id,generation)'),('void requireNativeDispatchCommit(String id)','requireNativeDispatchCommit(id)')]:delegates+='    public '+declaration+'{'+('' if declaration.startswith('void ') else 'return ')+'current.'+call+';}\n'
f=imports+'''import static org.dromara.web.enterprise.execution.TaskExecutionLimitService.*;

/** Explicit old limit initialization only; all original observations and guards delegate to production. */
public final class HistoricalTaskExecutionLimitFixture {
    private final EnterpriseStore store;private final Optional<Limits> configured;private final TaskExecutionLimitService current;
    public HistoricalTaskExecutionLimitFixture(EnterpriseStore store,String calls,String seconds,String failures){this.store=store;this.configured=parse(calls,seconds,failures);this.current=new TaskExecutionLimitService(store);}
    public TaskExecutionLimitService currentService(){return current;}
'''+body+delegates+'}\n';put('HistoricalTaskExecutionLimitFixture',f,test)
for m in ['freezeConfigured','parse','positive']:s=remove(s,m)
a,b=span(s,'TaskExecutionLimitService');s=s[:a]+'    public TaskExecutionLimitService(EnterpriseStore store){this.store=store;}\n'+s[b:];s=s.replace(';private final Optional<Limits> configured;',';')
for imp in ['org.springframework.beans.factory.annotation.Value','java.nio.charset.StandardCharsets','java.security.MessageDigest']:s=s.replace('import '+imp+';\n','')
s=s.replace('/** Task-wide frozen limits. Counters come from native holds and generation clocks, never Main self-report or a new login. */','/** Original task limit history, deadlines and legacy guards only; no new policy configuration or initialization. */');put('TaskExecutionLimitService',s)
# Explicit historical HTTP fixtures never enter default Boot test scanning.
for old,new,services in [('DesktopTaskController','HistoricalDesktopTaskControllerFixture',[('DesktopTaskService','HistoricalDesktopTaskServiceFixture'),('DesktopGenerationService','HistoricalDesktopGenerationServiceFixture')]),('DesktopGenerationController','HistoricalDesktopGenerationControllerFixture',[('DesktopGenerationService','HistoricalDesktopGenerationServiceFixture')])]:
 f=original(old).replace(old,new)
 for a,b in services:f=f.replace(a,b)
 f=f.replace('@RestController','@org.springframework.boot.test.context.TestComponent\n@RestController');put(new,f,test)
# Keep exact read routes and operation fallback; close writes before command parsing.
s=original('DesktopTaskController').replace('private final AiJson json;','private final org.dromara.web.enterprise.EnterpriseSessions sessions;').replace('DesktopGenerationService generations,AiJson json){this.tasks=tasks;this.generations=generations;this.json=json;}','DesktopGenerationService generations,org.dromara.web.enterprise.EnterpriseSessions sessions){this.tasks=tasks;this.generations=generations;this.sessions=sessions;}')
for m in ['challenge','create']:
 a,b=span(s,m);line=method(s,m);signature=line[:line.index('{')+1];s=s[:a]+signature+'AiJson.query(Set.of());sessions.requireDesktop();throw retired();}\n'+s[b:]
s=remove(s,'read').replace('import java.nio.charset.StandardCharsets;\n','');s=s[:s.rindex('}')]+'''    private static org.dromara.web.enterprise.EnterpriseException retired(){return new org.dromara.web.enterprise.EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED",410,"旧任务凭据与请求准入已停止写入，请更新客户端使用当前会话链路");}
}
''';s=s.replace('/** Main-only signed task metadata. The gate does not open generation, binding or model endpoints. */','/** Original Desktop task reads; cancelled signed task creation stays closed. */');put('DesktopTaskController',s)
s=original('DesktopGenerationController');a=s.index('    private final ');b=s.index('    public record Create',a);s=s[:a]+'''    private final org.dromara.web.enterprise.EnterpriseSessions sessions;
    public DesktopGenerationController(org.dromara.web.enterprise.EnterpriseSessions sessions){this.sessions=sessions;}
    @PostMapping("/challenges") public R<Map<String,Object>> challenge(@PathVariable String taskId,@RequestBody String body){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}
    @PostMapping public R<Map<String,Object>> create(@PathVariable String taskId,@RequestBody String body){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}
    private static org.dromara.web.enterprise.EnterpriseException retired(){return new org.dromara.web.enterprise.EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED",410,"旧任务凭据与请求准入已停止写入，请更新客户端使用当前会话链路");}
'''+s[b:];s=s.replace('import java.nio.charset.StandardCharsets;\n','').replace("/** Main's current signed intent only. This entry cannot create credentials or dispatch a model request. */",'/** Cancelled signed generation creation stays closed after Desktop identity verification. */');put('DesktopGenerationController',s)
# Adapt only explicit historical harnesses, preserving production record owners.
allowed=json.loads((out/'allowed.json').read_text());mapping={'DesktopTaskService':'HistoricalDesktopTaskServiceFixture','DesktopGenerationService':'HistoricalDesktopGenerationServiceFixture','DesktopGenerationPreparationService':'HistoricalDesktopGenerationPreparationFixture','TaskExecutionLimitService':'HistoricalTaskExecutionLimitFixture'}
for n in allowed:
 if '/src/test/' not in n:continue
 p=root/n;s=p.read_text()
 for old,new in mapping.items():
  s=re.sub(r'\b'+old+r'(?=\s+|\()',new,s);s=s.replace('.'+old+';','.'+new+';')
 if p.name=='TaskExecutionLimitServiceTest.java':s=s.replace('TaskExecutionLimitService.parse','HistoricalTaskExecutionLimitFixture.parse')
 for old,new in [('DesktopTaskController','HistoricalDesktopTaskControllerFixture'),('DesktopGenerationController','HistoricalDesktopGenerationControllerFixture')]:s=s.replace(old+'.class',new+'.class').replace('new '+old+'(','new '+new+'(')
 p.write_text(s)
# Only the two retained production authorities need the real read/legacy-guard service.
def close_paren(s,start):
 depth=1;i=start;quote=None;escape=False
 while depth:
  c=s[i]
  if quote:
   if escape:escape=False
   elif c=='\\':escape=True
   elif c==quote:quote=None
  elif c in '\"\'':quote=c
  elif c=='(':depth+=1
  elif c==')':depth-=1
  i+=1
 return i-1
for n in allowed:
 if '/src/test/' not in n:continue
 p=root/n;s=p.read_text();matches=list(re.finditer(r'new (?:NativeTurnActivationService|NativeBusinessRequestAuthority)\(',s))
 for match in reversed(matches):
  a=match.end();b=close_paren(s,a);args=s[a:b];cuts=[];depth=0;quote=None;escape=False
  for i,c in enumerate(args):
   if quote:
    if escape:escape=False
    elif c=='\\':escape=True
    elif c==quote:quote=None
   elif c in '\"\'':quote=c
   elif c in '([{':depth+=1
   elif c in ')]}':depth-=1
   elif c==',' and depth==0:cuts.append(i)
  pieces=[];last=0
  for cut in cuts+[len(args)]:pieces.append(args[last:cut]);last=cut+1
  assert len(pieces)>=7,(n,pieces);pieces[5]=pieces[5].rstrip()+'.currentService()';s=s[:a]+','.join(pieces)+s[b:]
 p.write_text(s)
# Extend the actual Boot test scan exclusion to the two new historical controllers.
p=root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeRequestFixtureIsolationTest.java';s=p.read_text();anchor='        assertTrue(application.getBeansOfType(HistoricalDesktopRequestHoldControllerFixture.class).isEmpty());';s=s.replace(anchor,anchor+'\n'+''.join('        assertTrue(application.getBeansOfType(org.dromara.web.enterprise.execution.'+n+'.class).isEmpty());\n' for n in ['HistoricalDesktopTaskControllerFixture','HistoricalDesktopGenerationControllerFixture']).rstrip());s=s.replace('HistoricalDesktopRequestHoldControllerFixture.class}),','HistoricalDesktopRequestHoldControllerFixture.class,org.dromara.web.enterprise.execution.HistoricalDesktopTaskControllerFixture.class,org.dromara.web.enterprise.execution.HistoricalDesktopGenerationControllerFixture.class}),');p.write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name);(out/'previous-goal-progress-check.json').write_text(json.dumps({'classification':'PROGRESS','previousIncrement':'V1 hold write retirement','verifiedPreviousManifestSha256':'fc9aa3815e6a1f837442455b67bbe32fc60b5c3327a1a4775803a2d98a33ee9f','all22ExternalFilesMatchedBeforeCurrentEdits':True,'baselineRunnerProgressLabelCopiedFromOlderV2Batch':True,'overallGoalComplete':False},indent=2)+'\n');print('retired six production paths; added six explicit historical fixtures; adapted existing historical callers')

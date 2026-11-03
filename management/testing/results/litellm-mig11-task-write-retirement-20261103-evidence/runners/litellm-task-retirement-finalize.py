from pathlib import Path
import json,xml.etree.ElementTree as E,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-task-write-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence');record='litellm-mig11-task-write-retirement-development-20261103.md'
meta=json.loads((out/'backend-round4-meta.json').read_text());assert meta['state']=='FINISHED' and meta['exitCode']==1
last=json.loads((out/'backend-round5-meta.json').read_text());assert last['state']=='FINISHED' and last['exitCode']==0
proof=json.loads((out/'source-and-jar-proof.json').read_text());prior_proof=json.loads((out/'source-and-jar-proof-round4.json').read_text());assert proof['compiledClassHashesMatchJar']==prior_proof['compiledClassHashesMatchJar'];docker=json.loads((out/'docker-preservation-check.json').read_text());assert docker['preserved'] and not docker['newRemainingContainers']
runtime=json.loads((out/'native-public-http-runtime-round4.json').read_text());assert runtime['imageMatchesPinnedId']
suites=[];skipped=[];failed=[]
for p in sorted((out/'backend-round4').rglob('TEST-*.xml')):
 r=E.parse(p).getroot();s={k:int(r.get(k,0)) for k in ['tests','errors','failures','skipped']};s.update(name=r.get('name'),report=str(p.relative_to(out)),seconds=float(r.get('time',0)),cases=[t.get('name') for t in r.findall('testcase')]);s['passed']=s['tests']-s['skipped']-s['failures']-s['errors'];suites.append(s)
 for c in r.findall('testcase'):
  for e in c:
   if e.tag in ('failure','error'):failed.append({'suite':s['name'],'case':c.get('name'),'message':e.get('message')})
 for t in r.findall('testcase'):
  if t.find('skipped') is not None:skipped.append({'suite':s['name'],'name':t.get('name'),'reason':t.find('skipped').get('message')})
def totals(items):return {k:sum(s[k] for s in items) for k in ['tests','passed','errors','failures','skipped']}
unit=totals([s for s in suites if 'surefire-reports/' in s['report']]);pg=totals([s for s in suites if 'failsafe-reports/' in s['report'] and not s['name'].endswith('NativeManagementPublicHttpIT')]);http=totals([s for s in suites if s['name'].endswith('NativeManagementPublicHttpIT')]);assert unit['passed']==17 and http['passed']==1 and not skipped
assert len(failed)==1 and failed[0]['case']=='businessCurrentTaskHistoryRemainsReadableAfterAllFourCreationWritesRetire' and failed[0]['message']=='expected: <no-store> but was: <null>'
last_suites=[]
for p in sorted((out/'backend-round5').rglob('TEST-*.xml')):
 r=E.parse(p).getroot();d={k:int(r.get(k,0)) for k in ['tests','errors','failures','skipped']};d.update(name=r.get('name'),report=str(p.relative_to(out)),cases=[t.get('name') for t in r.findall('testcase')]);assert not d['errors'] and not d['failures'] and not d['skipped'];d['passed']=d['tests'];last_suites.append(d)
last_total=totals(last_suites);assert last_total['passed']==1 and last_suites[0]['cases']==['businessCurrentTaskHistoryRemainsReadableAfterAllFourCreationWritesRetire']
import importlib.util
helper_spec=importlib.util.spec_from_file_location('methods','/tmp/litellm-task-retirement-methods.py');methods=importlib.util.module_from_spec(helper_spec);helper_spec.loader.exec_module(methods)
changed='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeTurnActivationIT.java';before=(out/'sources/backend-round4'/changed).read_text();after=(root/changed).read_text();methodname='businessCurrentTaskHistoryRemainsReadableAfterAllFourCreationWritesRetire';assert before.replace(methods.method(before,methodname),'')==after.replace(methods.method(after,methodname),'')
freeze4=json.loads((out/'source-at-backend-round4.json').read_text());freeze5=json.loads((out/'source-at-backend-round5.json').read_text());assert [n for n in freeze5 if freeze4[n]!=freeze5[n]]==[changed]
(out/'targeted-round5-scope-proof.json').write_text(json.dumps({'onlyJavaFileChangedAfterRound4':changed,'onlyMethodChanged':methodname,'allOtherJavaAndProductionSourcesByteIdentical':True,'round4FailedCases':failed,'round5OnlyCase':last_suites[0]['cases']},ensure_ascii=False,indent=2)+'\n')
cases=[n for s in suites for n in s['cases']];required=['businessCurrentTaskHistoryRemainsReadableAfterAllFourCreationWritesRetire','businessDeadlineReadIsStableReadOnlyAndNeverAdoptsConfigurationChanges','businessContinuationPreparesNextGenerationWithoutResettingOriginalPolicyOrClosedSources','businessContinuationHttpCreatesOneOriginalReceiptAndRejectsWrongTaskAndReplay','businessCurrentV1RetirementKeepsOriginalRecoveryAndSecurityCleanupOnActualMtls','businessCurrentV2RetirementKeepsOriginalRecoveryAndCleanupOnActualMtls'];assert all(n in cases for n in required)
rounds=[]
causes=['生产编译失败：方法抽取误把 challengeRow 当作 missing，两个读取方法缺少原错误辅助方法；无应用测试执行。','测试编译失败：历史限额夹具辅助方法抽取错误及两处 parse 静态引用未迁移；无应用测试执行。','单元 17 项中 1 项失败：新增上下文测试没有提供 EnterpriseStore 的组织监听器和缓存管理器依赖；16 项通过，集成未执行。','17 单元通过；PG 1 项失败，其余通过；公共 HTTP 通过，无跳过。新增 MockMvc 用例未加载生产 no-store 过滤器。','仅修复该 PG 用例的过滤器/servletPath 设置后，定向重跑 1 项通过；不重跑其他已通过用例。']
for i,cause in enumerate(causes,1):
 m=json.loads((out/f'backend-round{i}-meta.json').read_text());rounds.append({'round':i,'state':m['state'],'exitCode':m['exitCode'],'seconds':m['seconds'],'scopeAndResult':cause,'meta':f'backend-round{i}-meta.json','log':f'backend-round{i}.log','sourceSeal':f'source-at-backend-round{i}.json'})
report={'package':'MIG-11','increment':'Retire legacy Desktop task/generation producers and extra task-limit initialization','evidenceDate':'20261103','development':'DELIVERED_FOR_INCREMENT','localAcceptance':'ROUND4_ONE_TEST_SETUP_FAILURE_THEN_TARGETED_ROUND5_PASSED','formalAcceptance':'NOT_EXECUTED','overallMig11Complete':False,'goalComplete':False,'testRounds':rounds,'round4':{'unit':unit,'postgresql':pg,'publicHttp':http,'skippedCases':skipped,'failedCases':failed,'suites':suites,'sameMavenCommand':True},'round5':{'targetedPostgresql':last_total,'suites':last_suites,'onlyChangedTestMethodRetested':True},'sameRunAllPassClaim':False,'sourceAndJarProof':'source-and-jar-proof.json','retainedMethods':len(proof['retainedProductionMethodsByteIdentical']),'historicalWriteBodies':len(proof['historicalWriteBodiesMatchOriginal']),'actualCurrentHistoryMockMvc':required[0],'actualCurrentMtlsCases':required[-2:],'historicalContinuationFixturesOnly':required[2:4],'nativeRuntimeEvidence':'native-public-http-runtime-round4.json','dockerPreservation':'docker-preservation-check.json','modelOrPaidCalls':False,'actualDesktopSameRun':False,'actualJarBooted':False,'productionPreparationDeletedWithOriginalArchived':True,'newApiTablesSqlWorkersClients':False,'remaining':['其他旧组件、部署配置及 SQL 依赖尚未退出；旧限额读取和 guard 仅为历史事实及必要清理保留','实际部署旧任务/Key/UNKNOWN/清理存量未核实','完整 Desktop 同次推理、有效企业许可、真实 CNY writer/日界、多实例及正式表单闭环待验'],'record':'docs/specs/'+record}
(root/'management/testing/results'/(stem+'.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
text=f'''# MIG-11 旧任务/代际写生产者与额外限额初始化退出（2026-11-03）

当前结论：**本批旧 Desktop task/generation challenge/create、generation preparation 和额外任务限额配置解析/初始化已从生产源码移除；第四轮新增 PG 夹具断言失败，其余选定检查通过；修正后第五轮仅重跑该用例通过，全部失败保留，正式验收未执行，MIG-11 整包仍未完成。** 接续[V1 旧请求写退出](litellm-mig11-hold-write-retirement-development-20261103.md)。[机器报告](../../management/testing/results/{stem}.json)与[原始证据](../../management/testing/results/{stem}-evidence/)记录本批范围，整包状态见[实施计划](litellm-a04-implementation-plan.md)。

## 开发交付

现行认证过滤器此前已关闭四个旧 POST，但内部服务仍可创建旧任务、代际、签名挑战和额外任务限额。本批移除 DesktopTaskService 的 challenge/create，DesktopGenerationService 的 challenge/create/assess，删除只用于旧创建的 DesktopGenerationPreparationService；TaskExecutionLimitService 移除 freezeConfigured 和配置解析/注入。四个当前 Controller 写入口在 Desktop 会话及空查询参数校验后明确返回既有 `410 / LEGACY_EXECUTION_WRITE_RETIRED`，不解析旧写信封或签发许可。

{len(proof['retainedProductionMethodsByteIdentical'])} 个保留方法与独立基线逐字一致，包含两种 requirePreparationCommit 重载，以及 task/thread 原归属、原操作回执、原期限读取和旧事实 guard。TaskExecutionLimitService 的历史读取、累计来源解释及必要安全保护本批保留，未把取消额外限制解释为可以改写旧任务事实。当前会话 Key、原生认证/授权/预算、Hook 会话检查、撤销/清理继续由既有实现负责。已应用 SQL 未修改，也没有新增 API、表、持久化状态、后台任务或模型客户端。

六份新增 Historical*Fixture 仅在测试中预置和解释旧事实，原历史读取委托当前生产服务；其中两个 HTTP Controller 带 TestComponent，默认 Boot 测试扫描排除。{len(proof['historicalWriteBodiesMatchOriginal'])} 个历史写方法/解析方法体与本批原实现一致。旧签名、代际继续和任务限额断言仅验证历史合同，不是现行新会话准入验收。诊断测试工作台已显式改用历史夹具，完整交互本批未重跑；所有测试源码已编译。删除服务的原源码及唯一旧 target class 先归档，再精确移除已失效的构建类；未清理其他工作区成果。

## 本机验收

| 轮次/检查 | 实际结果及边界 |
| --- | --- |
| 第一轮 | 生产编译失败，读取方法缺少原 missing 辅助方法；修复抽取范围，无应用测试执行。 |
| 第二轮 | 生产编译通过，测试编译失败：历史夹具辅助方法及两处静态解析引用未完整迁移；无应用测试执行。 |
| 第三轮 | 17 项单元中 16 项通过、1 项失败；新增 Spring 上下文夹具缺少 Store 的依赖，不是业务断言失败；集成未执行。 |
| 第四轮单元 | {unit['passed']} 项通过：当前四入口身份/410、查询收缩、原读取及错误传播、无效已取消配置不阻塞历史服务启动、历史解析断言和六个历史 HTTP 夹具默认扫描隔离。 |
| 第四轮 PG | {pg['passed']} 项通过、1 项失败、无跳过：旧任务累计来源/原期限/历史准备与继续、当前原任务和期限只读、原生会话 Key/授权，以及当前 V1/V2 实际 mTLS 原记录恢复/安全收尾。旧创建/继续由显式历史夹具预置；新增当前原任务用例在未加载过滤器时失败于 no-store 响应头断言，其后续读取断言未执行；并非实际 Desktop。 |
| 第五轮定向 PG | 1 项通过：仅给新增用例加载实际 EnterpriseGateFilter 并设置 servletPath，认证后的四入口均 410/no-store、原任务与两次期限读取保持、十张表不变。身份由测试会话提供，原归属核对读取 PG；该用例通过实际过滤器/服务与 MockMvc 运行，不是实际网络或 Desktop。 |
| 第四轮公共 HTTP | {http['passed']} 项通过：完整 Spring 测试应用、PG/Redis 与固定 LiteLLM HTTPS，实际容器镜像 ID 已核对。证明公开认证、关闭旧入口及受权原结果恢复；没有有效企业许可/模型推理成功结论。 |
| 源码与产物 | {len(proof['retainedProductionMethodsByteIdentical'])} 个保留方法和 {len(proof['historicalWriteBodiesMatchOriginal'])} 个历史方法体核对一致；五个相关生产类与 JAR 字节一致。删除服务不在源码/target/JAR，所有历史夹具不进 JAR。第五轮源码与最终一致，第四轮后仅改新增 PG 用例的方法体；生产源码自第二轮编译通过后未再改变。完整 Spring 从编译类启动，没有另启封装 JAR。 |
| 工作区及资源 | 独立基线核对暂存区、HEAD、既有修改和历史证据；仅精确删除已归档旧生产服务。SQL、Desktop、管理前端、Hook 与 app-server 保持。原有 {docker['originalContainers']} 个容器、{docker['originalRunning']} 个运行实例身份/镜像/状态/配置端口保持，本批无资源残留。最终链接、增量差异、封存摘要见证据。 |

第四轮同一 Maven 命令耗时 {meta['seconds']} 秒，{unit['passed']} 单元、{pg['passed']} PG、{http['passed']} 公共 HTTP 通过，另 1 项 PG 失败，无跳过。第五轮 {last['seconds']} 秒，仅重跑修复后的 1 项 PG 并通过；定向范围逐方法核对，其他 Java 和生产源码均未改变。各轮原始失败日志、源码快照及报告分别保留，没有一轮全部检查均通过的结论，不拼接为同次整链。原基线脚本显示的上一增量名称来自旧标签，已在 previous-goal-progress-check.json 单独澄清并验证真正上一批 V1 封存；没有改写执行过的原脚本。没有模型或付费调用，未改 Desktop/前端，不重复其无关基线。这些结果不是完整新链正式验收。

## 正式验收、用户操作与下一步

正式未执行。旧客户端不能通过旧 challenge/create 创建任务或代际；有权限的用户仍可查询原 task、原 operation 和期限，查询不会续期或恢复 maySend。新客户端继续使用当前会话 Key。本批没有新增用户表单。

旧 task/thread 原归属、未知结果查询、累计历史来源与必要安全清理仍在；没有实际部署存量已清空的证据，不删除旧表或 SQL guard。其他旧组件和部署配置继续按退出条件审计。完整 Desktop 同次推理、有效正式许可、真实人民币 writer/日界、多实例和其余正式表单闭环仍待验；本批不以历史夹具、未授权许可检查或文档代替这些证据。未发现需改变已确认业务规则的冲突。
'''
(root/'docs/specs'/record).write_text(text)
p=root/'docs/specs/litellm-a04-implementation-plan.md';s=p.read_text();anchor='其他旧组件、部署配置和 SQL 依赖尚未全部退出';assert anchor in s;s=s.replace(anchor,f'[旧任务/代际写与额外限额初始化]({record})已裁除，原归属/回执/期限及历史 guard 保留；'+anchor,1);s+=f'\n2026-11-03 MIG-11 旧任务写增量：四个 task/generation challenge/create 停写、删除旧 preparation，移除额外任务限额配置解析和初始化；原归属、操作、期限及历史 guard 保持。各轮失败保留；第四轮 {unit["passed"]} 单元、{pg["passed"]} PG、{http["passed"]} 公共 HTTP 通过、另 1 PG 夹具失败；第五轮仅重跑该用例通过，无跳过或模型发送。其他旧组件、部署配置/SQL 依赖及正式验收仍开放，见[本批记录]({record})。\n';p.write_text(s)
p=root/'docs/specs/litellm-native-current-scope.md';s=p.read_text();s+=f'\n2026-11-03 MIG-11 旧任务写增量：task/generation challenge/create、旧 preparation 和额外任务限额配置初始化已裁除，原归属/回执/期限/UNKNOWN 与必要历史 guard 保留。各轮失败分别保留；第四轮 {unit["passed"]} 单元、{pg["passed"]} PG、{http["passed"]} 公共 HTTP 通过、另 1 PG 夹具失败；第五轮该用例定向通过，无跳过及模型调用。部署存量、其他旧组件/SQL 退出和正式验收继续开放，见[本批记录]({record})。\n';p.write_text(s)
p=root/'docs/specs/litellm-legacy-exit-plan-20261030.md';rows=p.read_text().splitlines();i=next(i for i,l in enumerate(rows) if l.startswith('| [TaskExecutionLimitService]'));rows[i]=f'| [TaskExecutionLimitService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/TaskExecutionLimitService.java) | TASK_LIMITS_V1 配置/初始化、旧累计/期限与 SQL guard | 2026-11-03 [配置与初始化退出]({record})：生产不再解析配置或 freezeConfigured；历史读取、原期限及 guard 保留，待实际调用方/存量/SQL 依赖逐一核对后退出 | task/thread 永久归属、真实执行/未知事实与必要安全清理；不删除 app-server 原有执行管理 |';rows.insert(i,f'| [DesktopTaskService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/DesktopTaskService.java)、[DesktopGenerationService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/DesktopGenerationService.java) | 旧 task/generation challenge/create 与 preparation | 2026-11-03 [写生产者退出]({record})：四入口认证后 410，旧 preparation 生产类已删除并归档；本机第四轮其余检查通过、第五轮失败用例定向通过，部署实际存量及正式验收待核对 | 原 task/thread 归属、operation 回执、期限与受权历史读取；历史写只在显式测试夹具中保留 |');p.write_text('\n'.join(rows)+'\n')
shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps({'unit':unit,'pg':pg,'http':http,'round4Seconds':meta['seconds'],'round5':last_total,'round5Seconds':last['seconds'],'record':record}))

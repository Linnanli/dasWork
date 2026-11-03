from pathlib import Path
import json,xml.etree.ElementTree as E,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-activation-write-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence');record='litellm-mig11-activation-write-retirement-development-20261103.md'
first=json.loads((out/'backend-round1-meta.json').read_text());assert first['state']=='FINISHED' and first['exitCode']==1
meta=json.loads((out/'backend-round2-meta.json').read_text());assert meta['state']=='FINISHED' and meta['exitCode']==0
proof=json.loads((out/'source-and-jar-proof.json').read_text());docker=json.loads((out/'docker-preservation-check.json').read_text());assert docker['preserved'] and not docker['newRemainingContainers'];runtime=json.loads((out/'native-public-http-runtime-round2.json').read_text());assert runtime['imageMatchesPinnedId']
suites=[]
for p in sorted((out/'backend-round2').rglob('TEST-*.xml')):
 r=E.parse(p).getroot();s={k:int(r.get(k,0)) for k in ['tests','errors','failures','skipped']};s.update(name=r.get('name'),report=str(p.relative_to(out)),seconds=float(r.get('time',0)),cases=[t.get('name') for t in r.findall('testcase')]);assert not s['errors'] and not s['failures'] and not s['skipped'];s['passed']=s['tests'];suites.append(s)
def totals(items):return {k:sum(s[k] for s in items) for k in ['tests','passed','errors','failures','skipped']}
unit=totals([s for s in suites if 'surefire-reports/' in s['report']]);pg=totals([s for s in suites if s['name'].endswith('NativeTurnActivationIT')]);http=totals([s for s in suites if s['name'].endswith('NativeManagementPublicHttpIT')]);assert unit['passed']==1 and http['passed']==1
names=json.loads((out/'selected-integration-case-names.json').read_text());actual=[c for s in suites if s['name'].endswith('NativeTurnActivationIT') for c in s['cases']];assert all(any(c==n or c.startswith(n+'(') for c in actual) for n in names),(names,actual)
freeze1=json.loads((out/'source-at-backend-round1.json').read_text());freeze2=json.loads((out/'source-at-backend-round2.json').read_text());changes=[n for n in freeze2 if freeze1[n]!=freeze2[n]];assert changes==['management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeTurnActivationIT.java'];(out/'round-source-differences.json').write_text(json.dumps({'betweenRounds1And2':changes,'productionUnchangedAfterRound1Compilation':True},indent=2)+'\n')
rounds=[{'round':1,'exitCode':first['exitCode'],'seconds':first['seconds'],'result':'TEST_COMPILE_FAILED_NO_APPLICATION_TESTS','reason':'一处旧 replacement 测试向生产构造器传入历史授权夹具，已改为其 currentAuthority；生产编译通过','log':'backend-round1.log','sourceSeal':'source-at-backend-round1.json'},{'round':2,'exitCode':0,'seconds':meta['seconds'],'result':'PASSED_SELECTED_SCOPE_SAME_MAVEN_RUN','unit':unit,'postgresql':pg,'publicHttp':http,'log':'backend-round2.log','sourceSeal':'source-at-backend-round2.json'}]
report={'package':'MIG-11','increment':'Retire legacy turn activation and candidate adoption producers','evidenceDate':'20261103','development':'DELIVERED_FOR_INCREMENT','localAcceptance':'PASSED_SELECTED_SCOPE_ROUND2','formalAcceptance':'NOT_EXECUTED','overallMig11Complete':False,'goalComplete':False,'testRounds':rounds,'suites':suites,'selectedPgMethods':names,'actualCases':actual,'sourceAndJarProof':'source-and-jar-proof.json','retainedMethods':len(proof['retainedProductionScopeDeadlineMethodsByteIdentical']),'historicalCallbackBodies':len(proof['historicalCallbackBodiesMatchOriginal']),'originalActivationImplementationPreservedInExplicitTestFixture':True,'deletedProducerOriginalsArchived':True,'nativeRuntimeEvidence':'native-public-http-runtime-round2.json','dockerPreservation':'docker-preservation-check.json','finalClosureEvidence':'final-closure-verification.json','modelOrPaidCalls':False,'actualDesktopSameRun':False,'actualJarBooted':False,'newApiTablesSqlWorkersClients':False,'remaining':['旧 replacement preparation、其他旧组件及部署配置/SQL 依赖继续审计','实际部署旧任务/Key/UNKNOWN/清理存量未核实','有效正式许可、完整 Desktop 同次推理、真实 CNY writer/日界、多实例与剩余正式表单闭环待验'],'record':'docs/specs/'+record};(root/'management/testing/results'/(stem+'.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
text=f'''# MIG-11 旧 turn 激活与候选凭据接纳写生产者退出（2026-11-03）

当前结论：**本批旧 turn/goal-turn 激活及候选凭据 adoption 写生产者已从生产源码移除；第二轮选定本机检查同次通过，首轮测试编译失败保留；正式验收未执行，MIG-11 整包仍未完成。** 接续[旧任务/代际写退出](litellm-mig11-task-write-retirement-development-20261103.md)。[机器报告](../../management/testing/results/{stem}.json)、[原始证据](../../management/testing/results/{stem}-evidence/)记录本批范围，整包状态见[实施计划](litellm-a04-implementation-plan.md)。

## 开发交付

确认 NativeTurnActivationService 只由旧 V1/V2 确认生产者调用，当前会话 Key 链路不依赖它。本批删除该生产服务及其 Spring 注册，移除 NativeBusinessRequestAuthority 的 confirmRegisteredTurnCommit 和 adoptCommit；原 Authority 协议保留的 confirmTurnCommit/requireDispatchCommit 直接返回既有 `410 / LEGACY_EXECUTION_WRITE_RETIRED`，不访问来源、写入激活或候选接纳，也不注册发送检查。没有改变原公开认证和四类旧入口的关闭规则。

生产授权实例和工厂各收缩为 7 个参数，不再注入旧激活服务及仅为 adoption 所需的权限依赖。{len(proof['retainedProductionScopeDeadlineMethodsByteIdentical'])} 个保留的当前来源/原期限方法（含三种 currentSource 重载）与基线逐字一致，保持原会话归属、授权、已发送请求期限和原结果解释；没有续期或恢复发送机会。旧 replacement preparation 的只读来源校验仍为历史与必要清理保留，其余生产者及 SQL 依赖后续逐一退出。

新增两个显式历史夹具：HistoricalNativeTurnActivationFixture 保留原完整实现，仅改类身份并移除 Spring 注解；HistoricalNativeBusinessRequestAuthorityFixture 保留 {len(proof['historicalCallbackBodiesMatchOriginal'])} 个确认/接纳/错误方法体，其当前来源和期限读取委托实际生产授权实例。它们只供旧合同及历史事实测试，不注册为生产组件或进入 JAR。诊断测试工作台已改为显式历史引用，本批未重跑其完整交互，全部测试源码已编译。删除服务的原源码与三个旧构建类均先归档，再精确移除失效 class，没有清理其他工作区成果。

本批退出的是旧执行凭据候选接纳。L07 原地更新现有会话 Key 的规则、当前会话 Key/原生认证授权预算、Hook 检查、安全撤销及清理保持。没有新增 API、表、SQL 迁移、持久化状态、后台任务或模型客户端，已应用 SQL 不改写。

## 本机验收

| 轮次/检查 | 实际结果及边界 |
| --- | --- |
| 第一轮 | 生产编译通过，测试编译失败：一处旧 replacement 夹具把历史授权对象传给生产构造器；无应用测试执行。原日志和源码保留。 |
| 第二轮单元 | {unit['passed']} 项通过：通过实际生产工厂构造授权对象，两个旧回调对空值/伪造来源均 410，七个依赖无任何交互。 |
| 第二轮 PG | {pg['passed']} 项通过、无跳过，来自 {len(names)} 个选定方法。历史夹具验证原激活/候选接纳、权限及晚期失败回滚、并发与 UNKNOWN；当前生产服务验证实际 mTLS 的 V1/V2 原结果恢复/安全收尾、原任务只读和已发送期限。新增当前回调用例在原发送事实上直接调用生产授权，确认两种旧写均拒绝、期限不变且十二张表不变。 |
| 第二轮公共 HTTP | {http['passed']} 项通过：完整 Spring 测试应用、PG/Redis 与固定 LiteLLM HTTPS；实际原生容器镜像 ID 核对一致。证明移除 Bean 后公开认证、关闭旧写和受权原结果恢复仍工作；只验证未授权许可拒绝，没有有效正式许可或模型发送结论。 |
| 源码与产物 | {len(proof['retainedProductionScopeDeadlineMethodsByteIdentical'])} 个保留方法、{len(proof['historicalCallbackBodiesMatchOriginal'])} 个历史方法体及旧激活夹具完整实现核对一致；{len(proof['compiledClassHashesMatchJar'])} 个相关生产 class 与 JAR 字节一致。旧激活类及内层类不在源码/target/JAR，所有历史夹具不进 JAR；生产授权没有 adoption 写入/旧撤销服务依赖。第二轮源码与最终一致，生产源码自首轮编译通过后未改变。完整 Spring 从编译类启动，没有单独启动封装 JAR。 |
| 工作区及资源 | 独立基线核对暂存区、HEAD、其他既有修改和历史证据，原删除源码逐字归档；SQL、Desktop、管理前端、Hook、app-server 保持。原有 {docker['originalContainers']} 个容器、{docker['originalRunning']} 个运行实例的身份/镜像/状态/配置端口保持，本批无资源残留；最终链接、差异及摘要见证据。 |

第二轮同一 Maven 命令耗时 {meta['seconds']} 秒，{unit['passed']} 单元、{pg['passed']} PG、{http['passed']} 公共 HTTP 通过，无失败或跳过。只修复一处测试参数后开始第二轮，首轮结果独立保留。历史激活/候选接纳断言不代表恢复已取消的逐请求准入或允许替换会话 Key；没有模型/付费调用，也不是完整新链正式验收。Desktop、前端、Hook 与会话 Key 实现未变，未重复其无关基线。

## 正式验收、用户操作与下一步

正式未执行。旧确认与 dispatch 回调不能再新增激活、接纳候选或撤销旧 Key；用户仍可在当前权限下查询原任务、原操作及期限，并执行既有必要安全收尾。本批没有新增用户表单，新客户端继续使用当前会话 Key。

实际部署的旧任务、Key、UNKNOWN 和待清理存量未核实，不删除旧表或 SQL guard。下一步核对旧 replacement preparation、其他内部生产者及部署配置的实际调用/退出条件，保留历史证据与清理。有效企业许可、完整 Desktop 同次推理、真实人民币 writer/日界、多实例及剩余正式表单闭环仍待验；本批未发现需改变已确认业务规则的冲突。
''';(root/'docs/specs'/record).write_text(text)
p=root/'docs/specs/litellm-a04-implementation-plan.md';s=p.read_text();anchor='其他旧组件、部署配置和 SQL 依赖尚未全部退出';assert anchor in s;s=s.replace(anchor,f'[旧 turn 激活/候选接纳写]({record})已裁除，原授权/期限/安全收尾保持；'+anchor,1);s+=f'\n2026-11-03 MIG-11 旧激活写增量：删除旧 turn/goal-turn 激活服务、候选接纳写及其依赖，历史来源/期限方法保持。首轮测试参数编译失败保留；第二轮同次 {unit["passed"]} 单元、{pg["passed"]} PG、{http["passed"]} 公共 HTTP 通过，无跳过及模型发送。其他旧组件、部署/SQL 与正式验收仍开放，见[本批记录]({record})。\n';p.write_text(s)
p=root/'docs/specs/litellm-native-current-scope.md';s=p.read_text();s+=f'\n2026-11-03 MIG-11 旧激活写增量：旧 turn 激活/候选接纳生产者已移除，原来源授权/期限与必要安全收尾保持，L07 原地会话 Key 更新不变。首轮测试编译失败保留；第二轮同次 {unit["passed"]} 单元、{pg["passed"]} PG、{http["passed"]} 公共 HTTP 通过，无跳过或模型调用。其他旧组件、实际部署/SQL 退出与正式验收继续开放，见[本批记录]({record})。\n';p.write_text(s)
p=root/'docs/specs/litellm-legacy-exit-plan-20261030.md';rows=p.read_text().splitlines();i=next(i for i,l in enumerate(rows) if l.startswith('| [TaskExecutionLimitService]'));rows.insert(i,f'| [NativeBusinessRequestAuthority](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBusinessRequestAuthority.java) | 旧 turn/goal-turn 激活、候选 adoption 与 dispatch 回调 | 2026-11-03 [旧激活写退出]({record})：删除激活生产类、确认/接纳写，保留协议回调明确 410；第二轮本机选定验证通过，实际部署/存量及正式验收待核对 | 原当前来源、归属/授权、已发送期限和历史解释；L07 原地会话 Key 更新及安全清理保持 |');p.write_text('\n'.join(rows)+'\n')
shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps({'unit':unit,'pg':pg,'http':http,'seconds':meta['seconds'],'record':record}))

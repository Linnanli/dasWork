from pathlib import Path
import json,shutil,xml.etree.ElementTree as ET
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig12-git-faults-20261103';out=root/'management/testing/results'/(stem+'-evidence');record_name='litellm-mig12-git-faults-development-20261103.md'
rounds=[]
metas=sorted((p for p in out.glob('native-round*-meta.json') if 'environment' in json.loads(p.read_text())),key=lambda p:int(p.name.split('round')[1].split('-')[0]))
for path in metas:
 meta=json.loads(path.read_text());number=int(path.name.split('round')[1].split('-')[0]);code=meta['exitCode'];assert meta['state']=='FINISHED'
 proofs=list((out/f'native-round{number}').rglob('native-session-chain-proof.json'));assert len(proofs)==1;proof=json.loads(proofs[0].read_text())
 cases=ET.parse(out/f'native-round{number}-junit.xml').getroot().findall('.//testcase');assert len(cases)==1
 assert any(cases[0].find(tag) is not None for tag in ['failure','error'])==bool(code)
 assert proof['desktopClientsClosed'] and proof['appServerProcessesExited'] and not proof['appServerProcessesRemaining']
 preserve=json.loads((out/f'native-round{number}-docker-preservation-check.json').read_text());assert preserve['originalIdsImagesStatesAndPortsUnchanged'] and not any(preserve['ownedResourcesRemaining'].values())
 assert json.loads((out/f'native-round{number}-runtime-verification-meta.json').read_text())['exitCode']==0
 rounds.append({'round':number,'terminalExitCodeObserved':code,'elapsedSeconds':meta['elapsedSeconds'],'tests':1,'failures':sum(c.find('failure') is not None for c in cases),'errors':sum(c.find('error') is not None for c in cases),
  'proof':str(proofs[0].relative_to(out)),'checkpoints':proof['checkpoints'],'gitFaults':proof.get('gitFaults'),
  'primaryFailure':proof.get('primaryFailure'),'dockerPreservation':preserve})
assert rounds and rounds[-1]['terminalExitCodeObserved']==0
final=rounds[-1]['gitFaults'];assert final['accepted'] and final['ownedAppServerInterrupted']
assert final['originalQueryStages']==['live','renderer-reload','cold-main-restart']
assert [(x['mode'],x['status']) for x in final['originals']]==[('cancel-partial','cancel-requested'),('crash-partial','unknown')]
assert final['originalSessionKeyAndBothDeadlinesPreserved'] and final['legacyExecutionWrites']==0
checks={}
for name in ['test-typecheck','test-lint']:
 values=[json.loads(p.read_text()) for p in sorted(out.glob(name+'-round*-meta.json'))];assert values and values[-1]['exitCode']==0;checks[name]=values
syntax=json.loads(max(out.glob('python-syntax-round*.json')).read_text());assert syntax['status']=='PASSED'
docker=json.loads((out/'docker-preservation-check.json').read_text());assert docker['status']=='PASSED'
report={'date':'2026-11-03','package':'MIG-12 / L11 current native session','increment':'Git partial-stream cancellation and actual owned app-server interruption',
 'development':{'status':'DELIVERED_SELECTED_TEST_INFRASTRUCTURE','productionSourceChanges':False,
  'implementation':['existing native session scenario GIT_FAULTS','owned synthetic partial SSE barrier','existing redacted app-server delta count only',
   'actual Git UI cancellation and own child process SIGKILL','same original IDs read live, after renderer reload and cold Main restart'],
  'newProductionApiTablesJobsOrModelClients':0},
 'localAcceptance':{'status':'PASSED_SELECTED_CURRENT_CHAIN','rounds':rounds,'testChecks':checks,'pythonSyntax':syntax,
  'dockerFinalIndependentCheck':docker,'unaffectedTestsNotRerun':['previous Git positive scenario','backend and frontend application tests/build','full Desktop baseline/build']},
 'formalAcceptance':{'status':'NOT_RUN','reasons':['explicit mock enterprise licence','local synthetic upstream and price','real supplier CNY and shared or multi-instance topology not verified']},
 'summaryHelperRepair':'docs-helper-repair.json',
 'failureHistory':{'round1':'The test used an unresolved macOS temporary directory alias; trusted repository validation rejected the original query before cancellation assertions. Corrected only the test realpath and waited for UI query completion; raw failure and per-round sources retained.'},
 'currentAcceptedFacts':final,'paidSupplierCalls':0,'paidSupplierCostCny':'0.00',
 'limitations':['An already received partial request may remain billable; upstream cancellation and settlement are UNKNOWN',
  'Selected cancel and process interruption do not cover the entire Git fault matrix or full migration',
  'No production feature or business rule changed; old per-task Key evidence is not substituted',
  'Formal licence, real CNY, full inference entry matrix and shared deployment acceptance remain open']}
report_path=root/'management/testing/results'/(stem+'.json');assert not report_path.exists();report_path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
rows='\n'.join(f"| {r['round']} | {r['terminalExitCodeObserved']} | {len(r['checkpoints'])} | {r['elapsedSeconds']} |" for r in rounds)
failed=[r['round'] for r in rounds if r['terminalExitCodeObserved']]
failure_note=('本批无失败轮次。' if not failed else '本批失败轮次 '+str(failed)+' 完整保留，见逐轮报告；仅最后一轮作为本组选定同次通过证据。')
record=f'''# MIG-12 当前会话 Git 流式取消与进程中断增量

日期：2026-11-03。现行合同见[业务审查 L11](litellm-integration-business-logic-review-20261028.md)及[实施计划](litellm-a04-implementation-plan.md)。接续[当前会话 Git 正向批次](litellm-mig12-git-session-development-20261103.md)，原证据保持，未重跑其未受影响的正向场景。

## 三阶段结论

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 已交付独立 `GIT_FAULTS` 实际联验场景、受控合成 SSE 暂停点及必要脱敏观测，复用生产取消、原结果查询和共享会话 Key；无生产功能修改。 |
| 本机验收 | 第 {rounds[-1]['round']} 轮真实 Java/LiteLLM/Hook/Electron/Main/preload/Renderer/固定 app-server，1 项、{len(rounds[-1]['checkpoints'])} 检查点同次通过本组选定场景。 |
| 正式验收 | 未执行。模拟企业许可与合成上游/价格；不证明真实供应商 CNY、完整 Git 故障矩阵、共享部署、多实例或完整新链。 |

## 实现和核对范围

- 复用既有原生会话测试及隔离 TLS/数据库/资源清理。`GIT_FAULTS` 下，合成上游在第一段内容写入并 flush 后等待本轮随机编号释放；只在显式测试及模拟许可开关下启用。其他模式保持原响应时序。生产未新增接口、表、后台任务、金额重算或模型客户端。
- 复用 Main 既有脱敏 packet 日志，只累计 `item/agentMessage/delta` 数量；屏障到达后继续等待真实 app-server 文本增量，核对任务仍生成中，再取消或中断，避免把上游写出当成 Main 已收取。
- 第一笔通过原提交弹窗点击“取消生成”，实际变为 `cancel-requested`、本机凭据缓存清理至 `CLEARED`；第二笔只对私有 launcher 记录且命令匹配固定二进制的本测试 app-server 子进程发 SIGKILL，生产原记录实际变为 `unknown`。没有编辑或伪造 workflow/journal 状态。
- 两笔都不暴露半截提交主题，表单保持空白，不提供“填入提交信息”。临时仓库 HEAD 保持初始提交、暂存区为空，原文件改动保留。以上业务断言只依据最终通过轮次；所有 Git 写操作局限本批新建临时仓库，未写源码仓库。
- 按两笔各自原编号在实时、Renderer 刷新和 Main 冷重启后查询；记录数量/编号/取消或未知状态保持，零额外模型调用、暂存或提交。页面查询复用现有 preload 白名单。冷启动显式打开已保存聊天，遵循现有会话选择行为。
- 内存中对比业务会话签发/到期/撤销、原生 Key 身份/指纹/授权及原期限，没有写入证据；共享 Key 未替换、未撤销、未续期。重启后通过实际原生链继续聊天成功，六张旧执行链表仍零写入。

取消和进程退出仅证明本机停止及原结果保留。已经收到部分内容的原调用可能计费；测试只排除新增/重放调用，不声明上游停止、费用结算或释放已确认。未改默认 24 小时、A09 延期范围、已应用 SQL 或受保护 app-server。

## 分轮证据与验证

| 轮次 | 终端退出码 | 已记录检查点 | 耗时（秒） |
| --- | --- | --- | --- |
{rows}

{failure_note} 第一轮测试未将 macOS 临时目录别名转为真实路径，原查询被现有仓库信任校验拒绝，取消/中断断言未完成；只修正测试 realpath，并等待页面原查询结束，生产校验不变。第一轮不能记为取消或零提交通过。

测试 TypeScript、选定四个测试文件 lint、合成上游 Python 语法最终通过；汇总脚本首轮只识别 JUnit failure，遇到实际 error 停止，已修正分类并保留该脚本失败及原 JUnit，不需重跑应用测试；逐轮原输出均保存。生产代码和产物未改，不重跑无关应用单测、构建或完整 Desktop 基线。

[机器结果](../../management/testing/results/{stem}.json)、[原始证据](../../management/testing/results/{stem}-evidence/)、最终证据清单 `SHA256SUMS.json`（位于上述证据目录）。实际运行容器核对 JAR、管理端 dist、固定原生镜像、原生 key/team/策略代码及挂载的 server/upstream 测试脚本 SHA；封存检查同时覆盖桌面源码和既有构建产物。最终工作区保留、链接及差异检查写入本批结果；全部暂存、未暂存、未跟踪成果保留，无提交或重置。

原有 {docker['originalContainers']} 个容器、{docker['originalRunning']} 个运行的身份、镜像、状态和端口保持；每轮及最终本批标签容器/网络/卷无残留。各轮 Desktop 已关闭，所记录 app-server 进程均退出。

## 用户仍不能完成的操作和下一步

本批未新增用户操作，也不把选定取消/未知场景记成整包完成。完整 Git 故障组（发送前取消、终态竞争和其他清理失败等）、其他推理入口及完整授权/预算/重启矩阵继续按实施计划推进；正式许可、真实供应商 CNY、共享部署和多实例验收仍需对应环境及凭据。本批模拟许可/合成上游不能替代这些条件，原未知调用也不会由查询自动重发。
'''
record_path=root/'docs/specs'/record_name;assert not record_path.exists();record_path.write_text(record)
summary=f"2026-11-03 MIG-12 Git 取消/未知增量：独立 `GIT_FAULTS` 在实际部分文本到达后验证页面取消及本测试 app-server 进程中断，分别保留取消/UNKNOWN 原编号；第 {rounds[-1]['round']} 轮 1 项、{len(rounds[-1]['checkpoints'])} 检查点同次验证两笔均未暂存、提交或展示半截主题，原结果查询/刷新/Main 冷重启零重发、原 Key 与各自期限保持及随后聊天。只补测试，无生产改动；模拟许可/合成上游，完整 Git 故障、CNY、多实例及正式验收仍开放。见[本批记录]({record_name})。"
p=root/'docs/specs/litellm-a04-implementation-plan.md';s=p.read_text();s=s.replace('前两轮失败保留，完整 Git 故障仍待验',f'正向批次前两轮失败保留；[流式取消/实际进程中断]({record_name})第 {rounds[-1]["round"]} 轮同次补齐两笔原查询/刷新/重启零重发及原 Key 保持，完整 Git 故障仍待验',1);needle='前两轮失败保留；完整新链、更多故障和正式验收继续开放';assert needle in s;s=s.replace(needle,f'前两轮失败保留；[Git 取消/未知]({record_name})第 {rounds[-1]["round"]} 轮补齐选定部分流式取消及实际 app-server 中断、原查询/刷新/冷重启零重发；完整新链、更多故障和正式验收继续开放',1);s+='\n'+summary+'\n';p.write_text(s)
p=root/'docs/specs/litellm-native-current-scope.md';s=p.read_text();s=s.replace('含 MIG-12 当前会话 Git 选定联验','含 MIG-12 当前会话 Git 选定正向及流式取消/进程中断联验',1);marker='最新 [MIG-12 当前会话 Git]';idx=s.index(marker);s=s[:idx]+summary+'\n\n'+s[idx:];s=s.replace('最新 [MIG-12 当前会话 Git]', '前批 [MIG-12 当前会话 Git]',1);p.write_text(s)
p=root/'management/testing/README.md';s=p.read_text();idx=s.index('\n')+1;entry=summary.replace(f']({record_name})',f'](../../docs/specs/{record_name})')+f' [逐轮结果](results/{stem}.json)。运行环境同既有 `GIT_COMMIT_MESSAGE` 独立场景，改用 `MANAGEMENT_NATIVE_SESSION_SCENARIO=GIT_FAULTS`，其余故障/访问/预算/日历/writer 模式关闭；使用固定镜像及已封存构建。\n';s=s[:idx]+'\n'+entry+s[idx:];p.write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps({'rounds':len(rounds),'finalCheckpoints':len(rounds[-1]['checkpoints']),'formalAcceptance':'NOT_RUN'}))

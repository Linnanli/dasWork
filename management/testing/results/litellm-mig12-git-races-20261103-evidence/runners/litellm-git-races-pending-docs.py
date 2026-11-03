from pathlib import Path
import hashlib,json,shutil,xml.etree.ElementTree as ET
root=Path.cwd();stem='litellm-mig12-git-races-20261103';out=root/'management/testing/results'/(stem+'-evidence');record_name='litellm-mig12-git-races-development-20261103.md'
rounds=[]
for number in [1,2]:
 meta=json.loads((out/f'native-round{number}-meta.json').read_text());assert meta['state']=='FINISHED' and meta['exitCode']==1
 proof_path=next((out/f'native-round{number}').rglob('native-session-chain-proof.json'));proof=json.loads(proof_path.read_text());cases=ET.parse(out/f'native-round{number}-junit.xml').getroot().findall('.//testcase');assert len(cases)==1
 assert any(cases[0].find(t) is not None for t in ['error','failure'])
 assert proof['desktopClientsClosed'] and proof['appServerProcessesExited'] and not proof['appServerProcessesRemaining']
 assert json.loads((out/f'native-round{number}-runtime-verification-meta.json').read_text())['exitCode']==0
 seal=json.loads((out/f'seal-before-native-round{number}.json').read_text());assert proof['gitRpcGateScriptSha256']==seal['sources']['management/frontend/tests/fixtures/native-git-rpc-gate.mjs']
 preserved=json.loads((out/f'native-round{number}-docker-preservation-check.json').read_text());assert preserved['originalIdsImagesStatesAndPortsUnchanged'] and not any(preserved['ownedResourcesRemaining'].values())
 rounds.append({'round':number,'terminalExitCodeObserved':1,'elapsedSeconds':meta['elapsedSeconds'],'tests':1,'failures':sum(c.find('failure') is not None for c in cases),'errors':sum(c.find('error') is not None for c in cases),'proof':str(proof_path.relative_to(out)),'checkpoints':proof['checkpoints'],'positiveInferenceAccepted':proof['positiveInferenceAccepted'],'gitRaces':proof.get('gitRaces'),'primaryFailure':proof.get('primaryFailure'),'runtimeHashCheckExitCode':0,'dockerPreservation':preserved})
assert not rounds[0]['positiveInferenceAccepted'] and rounds[1]['positiveInferenceAccepted']
barriers=rounds[1]['gitRaces']['rpcBarriers'];assert len(barriers)==1 and barriers[0]['arrived']['method']=='turn/start' and barriers[0]['settled']['reason']=='TRANSPORT_CLOSED_WITHOUT_FORWARDING'
assert not rounds[1]['gitRaces']['accepted'] and len(rounds[1]['checkpoints'])==7
checks={}
for name in ['test-typecheck','test-lint','node-syntax']:
 values=[json.loads((out/f'{name}-round{n}-meta.json').read_text()) for n in [1,2]];assert all(v['exitCode']==0 for v in values);checks[name]=values
docker=json.loads((out/'docker-preservation-check.json').read_text());assert docker['status']=='PASSED'
report={'date':'2026-11-03','package':'MIG-12 / current L11','increment':'actual Git cancellation protocol boundaries',
 'development':{'status':'SELECTED_TEST_INFRASTRUCTURE_DELIVERED_BUSINESS_FIX_PENDING','productionSourceChanges':False,'newProductionApisTablesJobsOrModelClients':0,'businessFix':'AWAITING_USER_CONFIRMATION'},
 'localAcceptance':{'status':'FAILED_CURRENT_QUERY_GAP','rounds':rounds,'testChecks':checks,'dockerFinalIndependentCheck':docker,'fixtureDiagnosis':json.loads((out/'native-round1-fixture-diagnosis.json').read_text()),'businessGap':json.loads((out/'native-round2-business-gap.json').read_text())},
 'formalAcceptance':{'status':'NOT_RUN','reasons':['explicit mock enterprise licence','synthetic local upstream and price','real CNY, shared deployment and multi-instance not verified']},
 'unverifiedInThisBatch':['terminal notification cancellation boundary','post-cancel original reads, renderer refresh and cold restart','final post-cancel Git HEAD/index and Key/deadline assertions'],
 'paidSupplierCalls':0,'paidSupplierCostCny':'0.00','nextStep':'Wait for human confirmation of the recorded minimal metadata-only query repair, then implement and verify; no production change applied.'}
report_path=root/'management/testing/results'/(stem+'.json');assert not report_path.exists();report_path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
rows='\n'.join(f"| {r['round']} | 1 | {r['failures']} / {r['errors']} | {len(r['checkpoints'])} | {r['elapsedSeconds']} |" for r in rounds)
record=f'''# MIG-12 当前会话 Git 取消边界：原结果查询缺口待确认

日期：2026-11-03。接续[流式取消及实际进程中断批次](litellm-mig12-git-faults-development-20261103.md)，按[业务审查 L11](litellm-integration-business-logic-review-20261028.md)及[实施计划](litellm-a04-implementation-plan.md)补选定实际边界。前批结论保持，本批没有通过的实际整组结果。

## 三阶段结论

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 新增独立 `GIT_RACES` 和测试专用真实 stdio 暂停转发器；首轮测试启动器问题已修正。未改生产源码或 app-server。原结果查询业务修复待用户确认。 |
| 本机验收 | 第 1、2 轮各 1 项均失败。第 2 轮初始实际聊天及旧链零写入通过，在发送前取消后的原结果查询报 `thread not loaded`；仅 7 个前置检查点，不能算整组通过。 |
| 正式验收 | 未执行。模拟企业许可、合成上游和价格，真实 CNY、共享部署、多实例及完整入口仍未验。 |

## 实际缺口与影响

第二轮暂停 Main 原始 `turn/start`、尚未交给真实 app-server，确认有原生成编号且显示生成中，合成模型新增调用数为 0。通过现有弹窗取消后，Main 实际关闭连接，转发器保存公开结论 `TRANSPORT_CLOSED_WITHOUT_FORWARDING`；本地缓存 `CLEARED` 断言通过。随后同一编号的 `git:read-commit-message` 抛出 `JsonRpcError: thread not loaded`。

位置是 `desktop-app/src/main/taskExecution/TaskService.ts` 的 `readGitCommitMessage`，约 1007–1013 行：只要有 thread/layout 就读原生历史，直到读后才核对已确认的 `nativeTurnId`。因此尚无确认 turn 的取消记录虽然有本地持久状态，用户仍无法按原编号读取它。未确认 turn ID 也不足以关联可信完整主题。

待确认的最小方案：完成既有认证、归属和仓库绑定校验后，无已确认 turn ID 时直接返回已有持久状态，保持取消/未知、无正文及 `archived=null`；已有确认 ID 时继续原生历史核验。不得改成成功、自动重发、暂存/提交或吞掉其他读取错误，权限、共享 Key 及两个原期限保持。详见[具体方案](../../management/testing/results/{stem}-evidence/proposed-business-query-fix.md)和[故障证据](../../management/testing/results/{stem}-evidence/native-round2-business-gap.json)。

依用户“若发现业务逻辑错误……停止相关部分等待我确认”要求，已停止相关生产开发并发起确认，尚未实施方案。该待确认方案不是已生效的业务规则。

## 测试增量及范围

旧发送前取消夹具暂停的是已退出的 Main 签名确认；前批合成 SSE 暂停发生在上游收到请求后，均不能覆盖本批边界。因此复用私有 launcher 启动同一固定原生二进制，仅暂停真实 `turn/start` 或 `turn/completed` 包，其他包逐行原样转发，不合成响应或改变协议，不增加生产钩子、API、表、后台任务或模型客户端。只记录方法名、公开状态、屏障编号及测试进程号，不保存协议正文、提示词或凭据；wrapper 与真实子进程都纳入清理。

本批已写终态通知取消、实时/刷新/冷重启原查询、零补发及原 Key/期限断言，但第二轮在此前失败，后续没有执行。取消后的 Git HEAD/index、Key/期限最终断言也未到达，不宣称其实际通过。没有重跑未受影响的前批已通过测试，也不拿前批结果补齐本轮。

## 分轮与封存

| 轮次 | 实际终端退出码 | JUnit failure / error | 已完成检查点 | 耗时（秒） |
| --- | --- | --- | --- | --- |
{rows}

第一轮在初始聊天失败，尚未到 Git 场景。生产 `NativeCreation` 按既有环境白名单启动，测试转发器所需两个测试标志未继承，触发其自身保护。仅在私有 `GIT_RACES` launcher 显式设置标志，以新编号重跑；未放宽生产白名单。第二轮初始聊天实际通过，随后暴露上述业务查询缺口。两轮失败原输出、JUnit、当轮源码、运行镜像/产物核对、进程清理和 Docker 记录均保留。

两轮测试类型、选定测试 lint 和 Node 语法检查均通过；它们不代表业务验收通过。生产源码及构建未改，复用已验证 JAR、67 个管理端 dist、桌面源码/产物及固定原生镜像。没有真实供应商或付费调用。

[逐轮机器结果](../../management/testing/results/{stem}.json)、[原始证据](../../management/testing/results/{stem}-evidence/)。最终清单为目录内 `SHA256SUMS.json`，源码/产物按轮封存；报告内 `closure` 只表示链接、差异和工作区保留核对，不表示业务通过。

原有 {docker['originalContainers']} 个容器、其中 {docker['originalRunning']} 个运行的身份、镜像、状态、端口保持；两轮标签容器、网络和卷均无残留，Desktop、wrapper 及已记录原生子进程退出。原有暂存、未暂存和未跟踪成果、历史证据和已应用 SQL 保留，无提交、重置或清理源码工作区。

## 下一步

收到本方案确认后，补无确认 turn 的取消/未知读取、归属拒绝及已确认完整历史的必要单测，再重跑本组实际协议边界与原查询/刷新/冷重启。未确认前不实施生产修复。完整 Git 故障、其他会话入口、正式许可、真实 CNY、共享部署和多实例验收仍开放。
'''
p=root/'docs/specs'/record_name;assert not p.exists();p.write_text(record)
summary=f'2026-11-03 MIG-12 Git 边界增量待确认：第 1 轮测试启动环境标志丢失已修正；第 2 轮初始实际聊天通过，发送前取消后原查询报 `thread not loaded`，整组失败，终态边界/刷新/重启及最终 Git/Key 断言未执行。只新增测试，生产修复已按用户要求停止待确认，具体最小方案见[本批记录]({record_name})。前批通过结论保持，本批未通过，正式验收未执行。'
p=root/'docs/specs/litellm-a04-implementation-plan.md';s=p.read_text();needle='原 Key 保持，完整 Git 故障仍待验';assert needle in s;s=s.replace(needle,f'原 Key 保持；[本批发送前取消]({record_name})第 2 轮在原查询报 thread not loaded，生产修复待确认，完整 Git 故障仍待验',1);needle='；完整新链、更多故障和正式验收继续开放';assert needle in s;s=s.replace(needle,f'；[Git 取消边界]({record_name})新增测试，第 2 轮发送前取消原查询失败，最小修复待确认；完整新链、更多故障和正式验收继续开放',1);p.write_text(s+'\n'+summary+'\n')
p=root/'docs/specs/litellm-native-current-scope.md';s=p.read_text();s=s.replace('含 MIG-12 当前会话 Git 选定正向及流式取消/进程中断联验','含 MIG-12 Git 发送前取消原查询缺口待确认、当前会话 Git 选定正向及流式取消/进程中断联验',1);needle='2026-11-03 MIG-12 Git 取消/未知增量：';assert needle in s;s=s.replace(needle,summary+'\n\n前批 '+needle,1);p.write_text(s)
p=root/'management/testing/README.md';s=p.read_text();idx=s.index('\n')+1;entry=summary.replace(f']({record_name})',f'](../../docs/specs/{record_name})')+f' [逐轮结果](results/{stem}.json)。独立模式为 `MANAGEMENT_NATIVE_SESSION_SCENARIO=GIT_RACES`，启用既有 Native Browser/Health/Session，其余故障/预算/访问/日历/writer 模式关闭。';p.write_text(s[:idx]+'\n'+entry+'\n'+s[idx:])
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps({'rounds':2,'localAcceptance':'FAILED_CURRENT_QUERY_GAP','businessFix':'AWAITING_USER_CONFIRMATION','formalAcceptance':'NOT_RUN'}))

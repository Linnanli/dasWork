from pathlib import Path
import json
import shutil
import xml.etree.ElementTree as ET

root = Path('/Users/nallylin/Documents/code/dasCowork')
stem = 'litellm-mig12-host-tools-20261103'
out = root / 'management/testing/results' / (stem + '-evidence')
record_name = 'litellm-mig12-host-tools-development-20261103.md'
rounds = []
metas = sorted((p for p in out.glob('native-round*-meta.json') if 'environment' in json.loads(p.read_text())),
               key=lambda p: int(p.name.split('round')[1].split('-')[0]))
for path in metas:
    meta = json.loads(path.read_text())
    number = int(path.name.split('round')[1].split('-')[0])
    assert meta['state'] == 'FINISHED'
    proofs = list((out / f'native-round{number}').rglob('native-session-chain-proof.json'))
    assert len(proofs) == 1
    proof = json.loads(proofs[0].read_text())
    cases = ET.parse(out / f'native-round{number}-junit.xml').getroot().findall('.//testcase')
    assert len(cases) == 1
    assert any(cases[0].find(tag) is not None for tag in ['failure', 'error']) == bool(meta['exitCode'])
    assert proof['desktopClientsClosed'] and proof['appServerProcessesExited'] and not proof['appServerProcessesRemaining']
    preserve = json.loads((out / f'native-round{number}-docker-preservation-check.json').read_text())
    assert preserve['originalIdsImagesStatesAndPortsUnchanged'] and not any(preserve['ownedResourcesRemaining'].values())
    assert json.loads((out / f'native-round{number}-runtime-verification-meta.json').read_text())['exitCode'] == 0
    rounds.append({'round': number, 'terminalExitCodeObserved': meta['exitCode'], 'elapsedSeconds': meta['elapsedSeconds'],
                   'tests': 1, 'failures': sum(c.find('failure') is not None for c in cases),
                   'errors': sum(c.find('error') is not None for c in cases),
                   'proof': str(proofs[0].relative_to(out)), 'checkpoints': proof['checkpoints'],
                   'positiveInferenceAccepted': proof['positiveInferenceAccepted'],
                   'hostTools': proof.get('hostTools'), 'primaryFailure': proof.get('primaryFailure'),
                   'configuredDurationSeconds': proof['configuredDurationSeconds'],
                   'dockerPreservation': preserve})
assert len(rounds) == 3 and all(r['terminalExitCodeObserved'] == 1 for r in rounds)
final = rounds[-1]['hostTools']
assert not final['accepted']
assert all(final['normalTerminalUi'][k] for k in ['openedByWorkspaceButton','nativeThreadMatches','conversationIdentityMatchesNativeThread','localBackend','cwdMatches'])
assert final['attachedResult']['schemaValid'] and final['attachedResult']['toolResultCount'] == 1
assert final['attachedResult']['terminalAttached'] is False and final['attachedResult']['detachedHasNoExtraFields']
assert final['originalKeysPreservedAfterAttachedRead'] and final['actionExecutedOnceAfterAttachedRead']
proof = json.loads((out / rounds[-1]['proof']).read_text())
diags = proof['nativeDesktopDiagnostics']
assert sum(d['hostApprovalRequests'] for d in diags) == 0
requests = [e for d in diags for e in d['hostToolEvents'] if e['method'] == 'item/tool/call']
assert len(requests) == 1 and requests[0]['namespace'] == 'daswork_app' and requests[0]['tool'] == 'read_thread_terminal'
assert any(e['method'] == 'item/completed' and e['success'] is True for d in diags for e in d['hostToolEvents'])
checks = {}
for name in ['test-typecheck','test-lint','python-syntax']:
    values = [json.loads(p.read_text()) for p in sorted(out.glob(name + '-round*-meta.json'))]
    assert values and values[-1]['exitCode'] == 0
    checks[name] = values
docker = json.loads((out/'docker-preservation-check.json').read_text())
assert docker['status'] == 'PASSED'
sources = [
 ('desktop-app/src/renderer/src/App.tsx', [756,866,1333]),
 ('desktop-app/src/renderer/src/auth/LoginGate.tsx', [181]),
 ('desktop-app/src/renderer/src/runtime/ConversationChatRegistry.ts', [335,353]),
 ('desktop-app/src/renderer/src/runtime/ConversationTranscriptController.ts', [110,564]),
 ('desktop-app/src/main/index.ts', [629,1649]),
 ('desktop-app/src/main/codexChatRuntimeService.ts', [687,914]),
 ('desktop-app/src/main/terminal/TerminalSessionManager.ts', [343,379,387,641])]
import hashlib
source_evidence=[]
for name, positions in sources:
    raw=(root/name).read_bytes();lines=raw.decode().splitlines()
    source_evidence.append({'file':name,'sha256':hashlib.sha256(raw).hexdigest(),
                            'boundedExcerpts':[{'line':n,'text':'\n'.join(lines[max(0,n-2):n+3])} for n in positions]})
gap={'date':'2026-11-03','classification':'CONFIRMED_PRODUCTION_TERMINAL_IDENTITY_ASSOCIATION_GAP',
     'round':rounds[-1]['round'],'proof':rounds[-1]['proof'],'normalTerminalUi':final['normalTerminalUi'],
     'actualNativeToolResult':final['attachedResult'],'nativeItemToolCallObserved':True,
     'nativeDynamicToolCompletedSuccess':True,'toolApprovalRequests':0,
     'originalKeysAndDeadlinesPreservedThroughObservedFailure':final['originalKeysPreservedAfterAttachedRead'],
     'ownedActionExecutedOnce':final['actionExecutedOnceAfterAttachedRead'],
     'explanation':'UI metadata adopts the native thread identity while the live transcript controller sends its original chat id; Main binds the running owner/thread mapping to that original chat id, but the normal UI terminal is recorded under the native thread id. The current reader looks up only one conversation group and reports no terminal.',
     'scope':'Actual normal workspace UI creation and existing native dynamic tool in one Java/LiteLLM/Electron/app-server round; subsequent reload/restart/detached/ordinary-continuation assertions not executed.',
     'sources':source_evidence,'productionFixImplemented':False,'awaitingUserConfirmation':True}
gap_path=out/'native-round3-business-gap.json';assert not gap_path.exists();gap_path.write_text(json.dumps(gap,ensure_ascii=False,indent=2)+'\n')
proposal='''# 宿主终端归属解析修复提案（待确认，未实施）

2026-11-03，MIG-03/12 HOST_TOOLS 第三轮。实际证据见同目录 `native-round3-business-gap.json`、第三轮 proof/JUnit/运行元数据；第一轮失败完整保留。

## 问题和影响

正常工作区按钮创建的终端使用原生 thread 作为会话标识，工作区正确，action 实际执行一次并以 0 退出。模型经实际 app-server 发出 `daswork_app.read_thread_terminal`，Main 成功处理，但结果精确为 `{"terminalAttached":false}`，没有返回当前任务输出。新聊天的界面元数据使用原生 thread，而活跃发送控制器仍使用初始会话编号；Main 的 thread 映射和 owner 绑定落在初始编号，读取只查该分组，漏掉已记录于原生编号下的同任务终端。三轮均失败；第一轮由测试直接创建，第二轮鼠标打开按钮被账户入口遮挡，第三轮通过正常按钮的键盘激活创建终端，排除了仅由测试指定编号造成的影响。遮挡另见 `native-round2-ui-pointer-gap.json`，未修复。

## 最小修复边界

在 Main 现有 `TerminalSessionManager` 统一同一受信原生 thread 的原始会话编号和原生编号的终端归属解析，复用既有映射、会话记录及运行 owner；读取、活动终端选择与已有 attach/关闭行为保持一致。候选终端必须属于当前原生 thread 且窗口 owner 匹配；不能改成全局“最近终端”，不能仅凭 Renderer 自报 thread 编号放宽权限。没有匹配终端仍返回精确的无终端结果。

不增加跨层接口、持久化状态、表、后台任务或模型客户端，不修改 app-server，不自动创建终端、重跑 action、发送推理、替换 Key 或延长期限。实现前需确认；具体局部实现由现有数据结构和回归验证约束。

## 验收

补原始/原生两种标识及相反先后顺序的同 owner 回归，同时验证其他 thread、其他窗口、无运行 owner、owner 关闭及无终端不能读取。确认后重建 Desktop，完整 lint/typecheck/test；重新封存源码和运行构建，再独立实际 HOST_TOOLS 联验。要求读取当前输出、ANSI 清理、无审批误入、刷新/冷重启零重放、恢复后无终端及显式普通续聊、原 Key/各自期限保持。原失败不覆盖，新轮不得拼接为旧轮通过。
'''
p=out/'proposed-terminal-identity-fix.md';assert not p.exists();p.write_text(proposal)
report={'date':'2026-11-03','package':'MIG-03 / MIG-12 / L09 selected AC-05',
 'increment':'actual native read_thread_terminal and normal UI terminal identity investigation',
 'development':{'status':'DELIVERED_SELECTED_TEST_INFRASTRUCTURE_PRODUCTION_FIX_AWAITS_CONFIRMATION',
                'productionSourceChanges':False,'newProductionApisTablesJobsOrModelClients':0,
                'implementation':['independent HOST_TOOLS actual native session scenario','actual advertised Main dynamic tool and fixed public result facts','round 3 uses normal workspace terminal UI keyboard activation; pointer overlap in round 2 retained, expectations unchanged']},
 'localAcceptance':{'status':'FAILED_CONFIRMED_BUSINESS_GAP','rounds':rounds,'testChecks':checks,
                    'fixtureInvestigation':[json.loads(p.read_text()) for p in sorted(out.glob('fixture-investigation-*.json'))],
                    'dockerFinalIndependentCheck':docker,
                    'unaffectedTestsNotRerun':['earlier command/Git/Goal/long-queue scenarios','production tests and builds']},
 'formalAcceptance':{'status':'NOT_RUN','reasons':['explicit mock enterprise licence','synthetic upstream, usage and price','real supplier CNY, shared deployment and multi-instance not verified','selected local host-tool group failed']},
 'currentObservedFacts':final,'businessGap':str(gap_path.relative_to(out)),
 'secondaryUiGap':'native-round2-ui-pointer-gap.json','secondaryProposedFix':'proposed-account-workspace-layout-fix.md',
 'proposedFix':'proposed-terminal-identity-fix.md','awaitingUserConfirmation':True,
 'paidSupplierCalls':0,'paidSupplierCostCny':'0.00',
 'limitations':['No successful attached terminal read established; ANSI, reload, cold restart, detached result and final ordinary continuation not accepted',
                'Final Key/legacy-table assertions after all proposed scenarios not reached; only actual observed initial zero legacy writes and round-2 Key/deadline preservation through failure',
                'Primary Runtime, MCP/Native Pipe, skills/plugins, compaction and complete AC-05 remain open',
                'Goal optional capability read and Git pre-send cancellation original-query fixes still await confirmation',
                'No clock changes; duration remains 86400 seconds']}
report_path=root/'management/testing/results'/(stem+'.json');assert not report_path.exists();report_path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
rows='\n'.join(f"| {r['round']} | {r['terminalExitCodeObserved']} | {r['failures']} / {r['errors']} | {len(r['checkpoints'])} | {r['elapsedSeconds']} |" for r in rounds)
record=f'''# MIG-03/12 宿主终端读取联验及归属缺口

日期：2026-11-03。按[实施计划 AC-05](litellm-a04-implementation-plan.md)接续[原生命令审批](litellm-mig12-command-tools-development-20261103.md)。本批当前唯一结论：**三轮宿主工具整组均失败，发现终端归属缺口，生产修复待用户确认。** 前批命令通过结论保持。

## 三阶段结论

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 新增独立 `HOST_TOOLS` 实际测试及合成工具响应，复用 Main 注册表和终端 API；第三轮用正常按钮键盘激活创建终端。无生产源码修改。 |
| 本机验收 | 三轮均 exit 1。第二轮点击被账户入口遮挡；第三轮同次初始聊天和终端 action 成功，实际原生动态工具调用由 Main 成功处理，却返回无终端，附着读取断言失败。没有宿主工具整组通过结论。 |
| 正式验收 | 未执行。模拟企业许可、合成上游/价格/用量；真实供应商 CNY、共享部署、多实例及完整新链仍待验。 |

## 实际结果与证据边界

- 生产工具由 Main 既有注册表提供，新建 thread 发布 `dynamicTools`；合成上游只从实际公布的工具中选择 `daswork_app__read_thread_terminal`，经固定 LiteLLM、真实 app-server、AI-free client 和 Main handler 执行。没有替换 handler、直接调用模型接口或新增生产工具。原生 `item/tool/call` 和成功完成事件可见，工具结果回到后续模型请求。
- 第一轮由测试经现有 preload 创建终端；action 输出带 ANSI 的随机标记、向本轮工作区文件追加一行并退出 0，工具实际返回精确的 `{{"terminalAttached":false}}`，读取断言失败。原观察、JUnit、日志和当轮源码保留。
- 第二轮正常点击“打开底部工作区”被固定右上角账户按钮遮挡，30000 ms 超时，未创建终端或调用工具；原界面错误和单独布局提案保留，尚未修复。
- 第三轮仅更改测试准备，通过正常“打开底部工作区”按钮的键盘激活，通过现有只读列表取得 UI 创建的本机 PTY。其原生 thread、工作区均匹配，终端所归属的会话编号与原生 thread 相同；同样 action 成功，实际原生工具仍返回无终端。断言未放宽，已排除仅测试自行指定编号的解释。原工具结果、UI 固定布尔事实及失败位置在断言前保存，不保存终端正文、Key 秘密或凭据。
- 第三轮在失败检查点核对 action 文件始终一行，原业务会话/原生 Key 身份、秘密指纹、绑定和各自原期限保持；这些原值只在内存比对。初始聊天的六张旧执行链表零写入已验，后续最终零写入断言未执行，不据此推导完整流程。配置时长保持 86400 秒，没有改时钟、换 Key 或续期。
- 后续附着读取成功、ANSI 清理、Renderer 刷新、Main 冷重启、恢复后无终端、普通续聊及最终 Key/旧表断言均未验到。不得将前批结果或不同轮次拼接为本批通过。

## 已定位问题和待确认方案

界面元数据将目标切换为原生 thread（`App.tsx:756`、`ConversationChatRegistry.ts:353`），原活跃发送控制器仍持有初始会话编号（`ConversationTranscriptController.ts:110,564`）。Main 用发送编号绑定 owner 及 thread（`index.ts:629,1649`、`codexChatRuntimeService.ts:687,914`）；终端记录使用 UI 目标，而 `TerminalSessionManager.ts:343` 只读取单个会话分组，导致同任务终端漏读。位置及当时源码摘要见原始证据中的 `native-round3-business-gap.json`。

建议在 Main 现有终端管理器统一受信原始/原生标识的归属解析，严格保留原生 thread 和窗口 owner 隔离，复用既有映射和记录；无匹配仍返回无终端。不得用全局最近终端兜底、自动创建/重跑终端或放宽 Renderer 自报标识。详细提案为原始证据中的 `proposed-terminal-identity-fix.md`，**尚未实施**。用户已要求发现业务逻辑错误后停相关开发等待确认；本批按此停止生产修改。账户入口遮挡工作区按钮另需布局修复确认，提案为 `proposed-account-workspace-layout-fix.md`；键盘可激活不等于鼠标路径通过。

## 分轮及验证

| 轮次 | 终端退出码 | JUnit failure / error | 检查点 | 耗时（秒） |
| --- | --- | --- | --- | --- |
{rows}

三轮失败分别封存。测试 TypeScript 和选定 lint 三轮通过，Python AST 第一轮通过，第二轮未改 Python 不重复；不重复无关生产测试和构建。各轮实际运行的 JAR、前端 dist、固定镜像、原生补丁及挂载夹具摘要与各自封存一致。第二轮后未改 Python，第三轮同样不重跑。源码/构建最终复核、工作区保留、链接及差异检查见机器结果 closure。

[机器结果](../../management/testing/results/{stem}.json)、[原始证据](../../management/testing/results/{stem}-evidence/)，最终清单为证据目录 `SHA256SUMS.json`。原有暂存、未暂存、未跟踪成果、SQL 和历史证据保持；没有提交、重置或清理工作区，受保护 app-server 无修改。原有 {docker['originalContainers']} 个容器、{docker['originalRunning']} 个运行的身份/镜像/状态/端口保持，三轮标签资源无残留，Desktop 及已记录原生进程退出，无付费供应商调用。

## 用户仍不能完成的操作和下一步

新聊天当前终端无法由宿主读取工具正确返回；确认上述 Main 归属修复后，补隔离回归、重建 Desktop 并运行完整基线，再独立实际联验。此前[Goal 读取](litellm-mig12-goal-steer-development-20261103.md)、[Git 发送前取消原查询](litellm-mig12-git-races-development-20261103.md)两项修复也仍待确认，不能用旧模型目录确认授权代替。压缩/辅助、其他工具和完整 AC-05 按依赖继续；正式许可、真实人民币来源、共享部署和多实例需要对应条件。
'''
record_path=root/'docs/specs'/record_name;assert not record_path.exists();record_path.write_text(record)
summary=f'2026-11-03 MIG-03/12 宿主工具增量待确认：独立 `HOST_TOOLS` 三轮整组失败，第三轮正常按钮键盘激活创建终端、action 成功且原生 `read_thread_terminal` 成功执行，却返回无终端；已定位原始会话/原生 thread 的终端归属不一致，Main 最小修复待用户确认；第二轮鼠标入口被账户按钮遮挡，布局修复也待确认。无生产改动；附着读取成功、刷新/重启和后续场景未验，前批通过结论保持，Goal/Git 继续待确认，完整 AC-05/CNY/多实例/正式验收仍开放，见[本批记录]({record_name})。'
plan_path=root/'docs/specs/litellm-a04-implementation-plan.md';lines=plan_path.read_text().splitlines(keepends=True)
for prefix,needle in [('| L09 |','全部入口及完整故障矩阵未验'),('| MIG-03 ','完整入口及故障仍待验'),('| MIG-12 ','完整新链、更多故障和正式验收继续开放')]:
 indexes=[i for i,line in enumerate(lines) if line.startswith(prefix)];assert len(indexes)==1;i=indexes[0];assert needle in lines[i] and record_name not in lines[i]
 lines[i]=lines[i].replace(needle,f'[宿主终端读取]({record_name})三轮整组失败、归属/遮挡修复待确认；'+needle,1)
plan_path.write_text(''.join(lines)+'\n'+summary+'\n')
scope_path=root/'docs/specs/litellm-native-current-scope.md';s=scope_path.read_text();assert '含 MIG-03/12 原生命令审批/拒绝选定联验' in s
s=s.replace('含 MIG-03/12 原生命令审批/拒绝选定联验','含 MIG-03/12 宿主终端归属缺口待确认、原生命令审批/拒绝选定联验',1)
marker='2026-11-03 MIG-03/12 原生命令工具增量：';assert marker in s;scope_path.write_text(s.replace(marker,summary+'\n\n'+marker,1))
p=root/'management/testing/README.md';s=p.read_text();entry=summary.replace(f']({record_name})',f'](../../docs/specs/{record_name})')
entry+=f' [逐轮结果](results/{stem}.json)。独立 `MANAGEMENT_NATIVE_SESSION_SCENARIO=HOST_TOOLS` 配合 Native Browser/Health/Session 开关，关闭其他场景；单项 900 秒，仅本轮临时工作区终端 action，固定镜像和完整命令见逐轮元数据。\n'
i=s.index('\n')+1;p.write_text(s[:i]+'\n'+entry+s[i:])
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps({'rounds':len(rounds),'localAcceptance':report['localAcceptance']['status'],'productionFixImplemented':False,'formalAcceptance':'NOT_RUN'}))

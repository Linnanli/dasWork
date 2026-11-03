from pathlib import Path
import json
import shutil
import xml.etree.ElementTree as ET

root = Path('/Users/nallylin/Documents/code/dasCowork')
stem = 'litellm-mig12-long-queue-20261103'
out = root / 'management/testing/results' / (stem + '-evidence')
record_name = 'litellm-mig12-long-queue-development-20261103.md'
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
                   'longQueue': proof.get('longQueue'), 'primaryFailure': proof.get('primaryFailure'),
                   'dockerPreservation': preserve})
assert rounds and rounds[-1]['terminalExitCodeObserved'] == 0
final = rounds[-1]['longQueue']
assert final['accepted'] and final['clientActiveElapsedSeconds'] >= 306
assert final['streamSettled']['elapsedSeconds'] >= 305 and final['streamSettled']['contentBeats'] >= 20
assert len(final['activeChecks']) == 5 and final['readStages'] == ['renderer-reload', 'cold-main-restart']
assert final['actualSyntheticModelCallIncrement'] == 4 and final['originalSessionKeyAndBothDeadlinesPreserved']
assert final['originalNativeThreadPreserved'] and final['legacyExecutionWrites'] == 0
checks = {}
for name in ['test-typecheck', 'test-lint', 'python-syntax']:
    values = [json.loads(p.read_text()) for p in sorted(out.glob(name + '-round*-meta.json'))]
    assert values and values[-1]['exitCode'] == 0
    checks[name] = values
docker = json.loads((out / 'docker-preservation-check.json').read_text())
assert docker['status'] == 'PASSED'
report = {'date': '2026-11-03', 'package': 'MIG-03 / MIG-12 / L09 selected AC-05',
          'increment': 'actual active execution beyond 300 seconds and same-Key queued continuation',
          'development': {'status': 'DELIVERED_SELECTED_TEST_INFRASTRUCTURE', 'productionSourceChanges': False,
                          'newProductionApisTablesJobsOrModelClients': 0,
                          'implementation': ['independent existing native session LONG_QUEUE mode',
                                             'owned synthetic SSE content every 15 seconds with real monotonic elapsed time',
                                             'existing UI queue and read-only preload state',
                                             'ordinary continuation, renderer reload and cold Main restart']},
          'localAcceptance': {'status': 'PASSED_SELECTED_CURRENT_CHAIN', 'rounds': rounds, 'testChecks': checks,
                              'dockerFinalIndependentCheck': docker,
                              'unaffectedTestsNotRerun': ['previous Git positive/fault/races tests',
                                                        'backend/frontend application tests and builds',
                                                        'full Desktop baseline/build']},
          'formalAcceptance': {'status': 'NOT_RUN', 'reasons': ['explicit mock enterprise licence',
                                                              'synthetic upstream, usage and price',
                                                              'real supplier CNY, shared deployment and multi-instance not verified']},
          'currentAcceptedFacts': final, 'paidSupplierCalls': 0, 'paidSupplierCostCny': '0.00',
          'limitations': ['One active turn and queued continuation selected; complete AC-05 entrance/fault matrix remains open',
                          'Unconfirmed Git turn original-query business gap still awaits user confirmation; no production fix in this batch',
                          'Synthetic usage does not prove complete token/fee accounting or supplier currency',
                          'No native, business, host or browser clock changed; production default duration remains 86400 seconds']}
report_path = root / 'management/testing/results' / (stem + '.json')
assert not report_path.exists()
report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
rows = '\n'.join(f"| {r['round']} | {r['terminalExitCodeObserved']} | {r['failures']} / {r['errors']} | {len(r['checkpoints'])} | {r['elapsedSeconds']} |" for r in rounds)
failed = [r['round'] for r in rounds if r['terminalExitCodeObserved']]
failure_note = '本批无失败轮次。' if not failed else '本批失败轮次 ' + str(failed) + ' 原输出、JUnit 和当轮源码完整保留；只使用最后一轮作为本组选定同次通过证据。'
elapsed = final['streamSettled']['elapsedSeconds']
record = f'''# MIG-03/12 超过 300 秒的实际执行及排队续聊

日期：2026-11-03。按[实施计划 AC-05](litellm-a04-implementation-plan.md)补现有普通发送及排队入口的选定实际证据。接续现有新会话链，独立于[Git 发送前取消查询缺口](litellm-mig12-git-races-development-20261103.md)；该业务修复仍待用户确认，未由本批修改或覆盖。

## 三阶段结论

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 新增独立 `LONG_QUEUE` 实际测试及本轮受控合成长流，复用现有普通聊天、排队、历史读取和共享会话 Key，无生产源码修改。 |
| 本机验收 | 第 {rounds[-1]['round']} 轮 1 项、{len(rounds[-1]['checkpoints'])} 个检查点同次通过选定 Java/LiteLLM/Hook/Electron/Main/preload/Renderer/固定 app-server 场景。单次实际活跃流 {elapsed} 秒，排队后续及普通续聊保持原 Key、原 thread 和各自原期限。 |
| 正式验收 | 未执行。模拟企业许可、合成上游/用量/价格；真实供应商 CNY、共享部署、多实例及完整入口/故障矩阵未验。 |

## 实现及证据边界

- 固定实际 Codex app-server 处理推理，复用既有生产普通发送与排队接口，不使用 Git stdio 暂停转发器、不伪造原生协议。唯一新增是测试模式、合成上游的本轮随机编号流释放点及只读断言；没有新增生产 API、表、后台任务、模型客户端或会话机制。
- 合成上游只在显式 `LONG_QUEUE`、隔离会话测试和模拟许可开关同时启用时接收测试标记，写出初始内容后每 15 秒发送并 flush 文本增量，以真实单调时钟运行。没有修改 Java、原生服务、Key、宿主或浏览器时钟，也没有将空闲连接等待冒充持续执行；超时上限和 finally 释放只服务本轮清理。
- 实际页面点击“将追问加入队列”，既有 preload 只读状态核对其仍为 queued；每 30 秒核对运行中与队列条目，每 60 秒核对上游调用仅增加 1、原业务会话和原生 Key 身份/秘密/权限/期限保持。客户端观察至少 306 秒后释放；原生上游记录 {elapsed} 秒、{final['streamSettled']['contentBeats']} 次内容增量，然后由真实终态触发现有队列续聊，只增加该笔明确排队调用。
- 同一 thread 再明确发送普通续聊。Renderer 刷新和 Main 冷重启后显式打开原聊天读取完整已完成记录，均不增加模型调用、排队或重放；冷重启后用户明确选择模型再发送成功。长流、排队和两次普通续聊合计新增 4 次合成上游调用，不含前置基础检查和初始聊天。
- 原业务会话签发/到期/撤销及原生 Key 身份、秘密、模型范围和原期限只在内存比较，不写入证据。六张旧执行链状态表仍零写入；保持默认 86400 秒，不替换、撤销或续期共享 Key。

合成用量和价格不能证明费用完整性、真实 token 计量或币种。本轮通过不覆盖 Goal/steer、工具、压缩/辅助、全部拒绝/未知和多实例；AC-05 及 MIG-03/12 整包不能据此关闭。待确认 Git 查询缺口继续阻碍该原编号取消状态读取。

## 分轮与封存

| 轮次 | 终端退出码 | JUnit failure / error | 检查点 | 耗时（秒） |
| --- | --- | --- | --- | --- |
{rows}

{failure_note} 各轮状态来自实际进程终端退出码和 JUnit，未拼接不同轮次为同次通过。测试 TypeScript、选定测试文件 lint、上游 Python 语法最终通过；只改测试资源，生产源码及构建与前批封存一致，不重复无关应用单测、构建或完整 Desktop 基线。

[机器结果](../../management/testing/results/{stem}.json)、[原始证据](../../management/testing/results/{stem}-evidence/)，最终证据清单位于该目录的 `SHA256SUMS.json`。逐轮源码、实际 JAR/67 个管理前端 dist、固定镜像及挂载测试文件摘要和完整工作区保留核对分别保存。原有暂存、未暂存及未跟踪成果、已应用 SQL 和历史证据保留，无提交、重置或工作区清理；受保护 app-server 无改动。

原有 {docker['originalContainers']} 个容器、{docker['originalRunning']} 个运行的身份、镜像、状态和端口保持；所有本批标签容器、网络和卷无残留。各轮 Desktop 及已记录原生进程均退出，无付费供应商调用。

## 用户仍不能完成的操作和下一步

本批补验现有长执行与排队能力，不新增用户功能。无已确认 turn 的 Git 发送前取消原查询修复继续等待用户确认；其终态边界和恢复矩阵仍未通过。继续按依赖推进 Goal/steer、工具/辅助入口及完整新链；正式许可、真实人民币来源与共享部署/多实例条件仍需对应环境，不能用本轮模拟许可及合成上游替代。
'''
record_path = root / 'docs/specs' / record_name
assert not record_path.exists()
record_path.write_text(record)
summary = f'2026-11-03 MIG-03/12 长执行及排队增量：独立 `LONG_QUEUE` 第 {rounds[-1]["round"]} 轮 1 项、{len(rounds[-1]["checkpoints"])} 检查点同次通过单次活跃流 {elapsed} 秒、实际页面排队续聊、普通续聊和 Renderer 刷新/Main 冷重启读取零补发，原 Key、原 thread 及各自原期限保持，六张旧执行链表零写入。只补测试，无生产改动；模拟许可及合成上游/用量/价格，完整 AC-05、CNY、多实例及正式验收仍开放。Git 查询缺口仍待确认，见[本批记录]({record_name})。'
plan_path = root / 'docs/specs/litellm-a04-implementation-plan.md'
s = plan_path.read_text()
needle = '| L09 |'
lines = s.splitlines(keepends=True)
for i, line in enumerate(lines):
    if line.startswith(needle):
        assert '全部入口及完整故障矩阵未验' in line
        lines[i] = line.replace('全部入口及完整故障矩阵未验', f'[超过 300 秒及排队]({record_name})选定实际同次通过；全部入口及完整故障矩阵未验', 1)
        break
else:
    raise AssertionError('Missing L09 row')
s = ''.join(lines)
needle = '跨对话跨模型复用，长于旧 300 秒不换 Key，单对话 Stop 不影响其他对话，未知恢复零补发'
assert needle in s
s = s.replace(needle, needle + f'；[长执行及排队选定实际联验]({record_name})通过，完整入口及故障仍待验', 1)
needle = '最小修复待确认；完整新链、更多故障和正式验收继续开放'
assert needle in s
s = s.replace(needle, f'最小修复待确认；[长执行及排队]({record_name})第 {rounds[-1]["round"]} 轮补齐选定实际同次场景；完整新链、更多故障和正式验收继续开放', 1)
assert summary not in s
plan_path.write_text(s + '\n' + summary + '\n')
scope_path = root / 'docs/specs/litellm-native-current-scope.md'
s = scope_path.read_text()
marker = '2026-11-03 MIG-12 Git 边界增量待确认：'
assert marker in s
s = s.replace('含 MIG-12 Git 发送前取消原查询缺口待确认', '含 MIG-03/12 长执行及排队选定联验、MIG-12 Git 发送前取消原查询缺口待确认', 1)
s = s.replace(marker, summary + '\n\n' + marker, 1)
scope_path.write_text(s)
readme_path = root / 'management/testing/README.md'
s = readme_path.read_text()
entry = summary.replace(f']({record_name})', f'](../../docs/specs/{record_name})')
entry += f' [逐轮结果](results/{stem}.json)。独立设置 `MANAGEMENT_NATIVE_SESSION_SCENARIO=LONG_QUEUE`，启用既有 Native Browser/Health/Session，其余故障/预算/访问/日历/writer 模式关闭；运行同一 `desktop-native-session.spec.ts`，单项超时 900 秒。固定镜像/完整 ID 和执行命令见逐轮结果，真实活跃流约 306 秒，禁止以时钟跳转替代。\n'
idx = s.index('\n') + 1
readme_path.write_text(s[:idx] + '\n' + entry + s[idx:])
shutil.copy2(__file__, out / 'runners' / Path(__file__).name)
print(json.dumps({'rounds': len(rounds), 'finalCheckpoints': len(rounds[-1]['checkpoints']),
                  'activeStreamSeconds': elapsed, 'formalAcceptance': 'NOT_RUN'}))

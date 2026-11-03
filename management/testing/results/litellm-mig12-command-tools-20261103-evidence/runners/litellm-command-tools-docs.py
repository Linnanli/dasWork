from pathlib import Path
import json
import shutil
import xml.etree.ElementTree as ET

root = Path('/Users/nallylin/Documents/code/dasCowork')
stem = 'litellm-mig12-command-tools-20261103'
out = root / 'management/testing/results' / (stem + '-evidence')
record_name = 'litellm-mig12-command-tools-development-20261103.md'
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
                   'commandTools': proof.get('commandTools'), 'primaryFailure': proof.get('primaryFailure'),
                   'configuredDurationSeconds': proof['configuredDurationSeconds'],
                   'dockerPreservation': preserve})
assert len(rounds) == 2 and rounds[0]['terminalExitCodeObserved'] == 1 and rounds[1]['terminalExitCodeObserved'] == 0
final = rounds[-1]['commandTools']
assert final['accepted'] and final['approvedExecutionCount'] == 1 and final['deniedExecutionCount'] == 0
assert final['approvedCall']['toolName'] == 'exec_command' and final['approvedResult']['toolResultCount'] == 1
assert final['approvedResult']['markerPresent'] and final['approvedResult']['cwdMatches']
assert final['readStages'] == ['renderer-reload', 'cold-main-restart']
assert final['actualSyntheticModelCallIncrement'] == 4 and final['originalSessionKeyAndBothDeadlinesPreserved']
assert final['originalNativeThreadAndWorkspacePreserved'] and final['legacyExecutionWrites'] == 0
assert all(r['configuredDurationSeconds'] == 86400 for r in rounds)
checks = {}
for name in ['test-typecheck', 'test-lint', 'python-syntax']:
    values = [json.loads(p.read_text()) for p in sorted(out.glob(name + '-round*-meta.json'))]
    assert values and values[-1]['exitCode'] == 0
    checks[name] = values
docker = json.loads((out / 'docker-preservation-check.json').read_text())
assert docker['status'] == 'PASSED'
repair = json.loads((out / 'fixture-repair-round1.json').read_text())
report = {'date': '2026-11-03', 'package': 'MIG-03 / MIG-12 / L09 selected AC-05',
          'increment': 'actual native command approval/refusal and zero-replay history on original session Key',
          'development': {'status': 'DELIVERED_SELECTED_TEST_INFRASTRUCTURE', 'productionSourceChanges': False,
                          'newProductionApisTablesJobsOrModelClients': 0,
                          'implementation': ['independent COMMAND_TOOLS mode in existing actual native session fixture',
                                             'synthetic upstream selects advertised native command tool and records public result facts',
                                             'existing user approval UI executes/refuses in owned workspace',
                                             'pending approval reload, completed history reload/cold restart and explicit ordinary continuation']},
          'localAcceptance': {'status': 'PASSED_SELECTED_CURRENT_CHAIN', 'rounds': rounds, 'testChecks': checks,
                              'fixtureRepair': repair, 'dockerFinalIndependentCheck': docker,
                              'unaffectedTestsNotRerun': ['earlier Git/Goal/long-queue scenarios',
                                                        'backend/frontend application tests and builds',
                                                        'full Desktop baseline/build',
                                                        'unchanged test TypeScript/lint after Python-only repair']},
          'formalAcceptance': {'status': 'NOT_RUN', 'reasons': ['explicit mock enterprise licence',
                                                              'synthetic upstream, usage and price',
                                                              'real supplier CNY, shared deployment and multi-instance not verified']},
          'currentAcceptedFacts': final, 'paidSupplierCalls': 0, 'paidSupplierCostCny': '0.00',
          'limitations': ['Selected native exec_command approval/refusal only; host dynamicTools, Primary Runtime, MCP, compaction and complete AC-05 remain open',
                          'Goal optional capability read and Git pre-send cancellation original-query fixes still await user confirmation; no production fix in this batch',
                          'A declined tool result may be retained in later explicitly sent conversation history; this does not mean the command was executed or replayed',
                          'Synthetic usage does not prove complete token/fee accounting or supplier currency',
                          'No native, business, host or browser clock changed; production default duration remains 86400 seconds']}
report_path = root / 'management/testing/results' / (stem + '.json')
assert not report_path.exists()
report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
rows = '\n'.join(f"| {r['round']} | {r['terminalExitCodeObserved']} | {r['failures']} / {r['errors']} | {len(r['checkpoints'])} | {r['elapsedSeconds']} |" for r in rounds)
record = f'''# MIG-03/12 原生命令审批、拒绝及恢复联验

日期：2026-11-03。按[实施计划 AC-05](litellm-a04-implementation-plan.md)补选定工具入口的实际证据。接续现有新会话链，保留[Goal 读取](litellm-mig12-goal-steer-development-20261103.md)和[Git 发送前取消原查询](litellm-mig12-git-races-development-20261103.md)两项待确认缺口，未修改对应生产逻辑。

## 三阶段结论

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 新增独立 `COMMAND_TOOLS` 实际测试及受控合成工具响应，复用既有原生命令、审批、历史读取和共享会话 Key，无生产源码修改。 |
| 本机验收 | 第 2 轮 1 项、{len(rounds[-1]['checkpoints'])} 个检查点在同次 Java/LiteLLM/Hook/Electron/Main/preload/Renderer/固定 app-server 场景通过：允许命令实际执行一次，拒绝命令零执行；审批中刷新、结束后刷新及 Main 冷重启不重放；随后明确续聊成功，原 Key、thread、工作区及各自原期限保持。 |
| 正式验收 | 未执行。模拟企业许可、合成上游/用量/价格；真实供应商 CNY、共享部署、多实例及完整入口/故障矩阵未验。 |

## 实现及证据边界

- 合成上游只在独立 `COMMAND_TOOLS`、隔离会话测试和模拟许可同时开启时读取本轮随机编号标记；从实际请求公布的工具及 schema 选择命令工具，两轮实际均为 `exec_command`。模型响应经固定 LiteLLM 转换和真实 app-server 调用工具，测试未直接替代执行、伪造原生协议或使用独立模型客户端。
- 命令执行 `pwd` 并向本轮独占临时工作区的固定文件追加一行标记，路径受限定。通过原生 `require_escalated` 请求触发现有审批；页面在审批前和待审批刷新后核对文件不存在、只保留一个审批且模型/turn 不增加。明确点击“允许一次”后，文件恰好一行、工作区匹配，实际命令完成 `exitCode=0`，工具结果经原生续请求到达 LiteLLM，再显示合成确认文字。
- 第二条命令明确点击“拒绝并停止”，实际 turn 为 `interrupted`，拒绝文件不存在，允许文件仍只有一行，拒绝当时没有额外模型请求。拒绝结果可以作为之后明确发送请求的历史内容保留，这不表示命令执行或自动重放。
- Renderer 刷新和 Main 冷重启后显式打开原聊天，读取历史和工作区，审批已消失、文件效果不变且模型调用不增加。重启后用户明确重新选择模型并发送普通续聊成功。工具请求、允许后的工具结果续请求、拒绝命令请求及最后明确续聊合计新增 4 次合成上游调用，不含前置健康检查和初始聊天。
- 原业务会话签发/到期/撤销及原生 Key 身份、秘密、模型范围和原期限只在内存比较，不写入证据。六张旧执行链表仍零写入，时长配置保持 86400 秒，不替换或延长共享 Key，没有新增生产 API、表或后台任务。

这里只验证选定原生命令及审批，不覆盖宿主 `dynamicTools`、Primary Runtime、MCP、skills/plugins 完整矩阵、压缩/辅助或全部故障。合成价格/用量不证明真实费用、token 或币种；AC-05 和 MIG-03/12 整包保持开放。

## 分轮与封存

| 轮次 | 终端退出码 | JUnit failure / error | 检查点 | 耗时（秒） |
| --- | --- | --- | --- | --- |
{rows}

第 1 轮最后普通续聊期望两个 `session-chain-ok`，实际只有一个，整组失败。此前允许/拒绝、审批刷新和冷重启的局部证据保留，但不拼为通过。实际容器的脱敏观察显示：拒绝当时已停止，后来明确续聊携带历史拒绝结果，被合成上游误认成尚待处理的工具结果。只修测试夹具，将确认结果的消费限制为“允许”模式，保留原断言和拒绝历史；第 2 轮独立重跑整组通过。详见证据目录的 `fixture-repair-round1.json` 和 `native-round1-tool-observations.json`。

第二轮首次启动尝试在任何测试或资源创建前因沙箱无 Docker socket 权限退出，未计作浏览器轮次；经授权的 Docker 访问后运行同一隔离 runner，前置失败也保留于上述修复记录。测试 TypeScript 和选定文件 lint 第 1 轮通过；Python 语法两轮通过。后续只改 Python 测试资源，未重复未受影响的 TypeScript/lint、应用单测/构建或完整 Desktop 基线。每轮均保存当轮源码、运行 JAR/管理前端 dist/固定镜像及挂载测试文件摘要。

[机器结果](../../management/testing/results/{stem}.json)、[原始证据](../../management/testing/results/{stem}-evidence/)，最终证据清单位于该目录的 `SHA256SUMS.json`。最终核对原有暂存、未暂存和未跟踪成果、已应用 SQL 与历史证据保持；没有提交、重置或工作区清理，受保护 app-server 无改动。原有 {docker['originalContainers']} 个容器、{docker['originalRunning']} 个运行的身份、镜像、状态和端口保持；两轮标签资源均无残留，各轮 Desktop 和已记录原生进程已退出，无付费供应商调用。

## 用户仍不能完成的操作和下一步

本批补验既有工具能力，不新增生产功能。Goal 设置后读取误报 `unsupported`、Git 发送前取消原查询报 `thread not loaded` 两项业务缺口仍待用户确认最小修复，相关后续场景未验。其余独立宿主工具、压缩/辅助及完整新链按依赖继续推进；正式许可、真实人民币来源、共享部署和多实例需对应环境，不能用本批替代。
'''
record_path = root / 'docs/specs' / record_name
assert not record_path.exists()
record_path.write_text(record)
summary = f'2026-11-03 MIG-03/12 原生命令工具增量：独立 `COMMAND_TOOLS` 第 2 轮 1 项、{len(rounds[-1]["checkpoints"])} 检查点同次通过实际命令允许一次/拒绝零执行、审批中刷新及结束后刷新/Main 冷重启零重放、随后明确续聊，原 Key、thread、工作区和各自原期限保持，六张旧执行链表零写入。第 1 轮最后普通续聊因合成夹具误消费历史拒绝结果失败，原失败及仅夹具修复保留；无生产改动。Goal/Git 缺口继续待确认，宿主工具/压缩、完整 AC-05、CNY、多实例及正式验收仍开放，见[本批记录]({record_name})。'
plan_path = root / 'docs/specs/litellm-a04-implementation-plan.md'
lines = plan_path.read_text().splitlines(keepends=True)
for prefix, needle in [('| L09 |', '全部入口及完整故障矩阵未验'),
                       ('| MIG-03 ', '完整入口及故障仍待验'),
                       ('| MIG-12 ', '完整新链、更多故障和正式验收继续开放')]:
    indexes = [i for i, line in enumerate(lines) if line.startswith(prefix)]
    assert len(indexes) == 1
    i = indexes[0]
    assert needle in lines[i] and record_name not in lines[i]
    lines[i] = lines[i].replace(needle, f'[原生命令审批/拒绝]({record_name})第二轮选定整组同次通过；' + needle, 1)
plan_path.write_text(''.join(lines) + '\n' + summary + '\n')
scope_path = root / 'docs/specs/litellm-native-current-scope.md'
s = scope_path.read_text()
assert '含 MIG-03/12 Goal 读取缺口待确认' in s
s = s.replace('含 MIG-03/12 Goal 读取缺口待确认', '含 MIG-03/12 原生命令审批/拒绝选定联验、Goal 读取缺口待确认', 1)
marker = '2026-11-03 MIG-03/12 Goal/steer 增量待确认：'
assert marker in s
scope_path.write_text(s.replace(marker, summary + '\n\n' + marker, 1))
readme_path = root / 'management/testing/README.md'
s = readme_path.read_text()
entry = summary.replace(f']({record_name})', f'](../../docs/specs/{record_name})')
entry += f' [逐轮结果](results/{stem}.json)。独立 `MANAGEMENT_NATIVE_SESSION_SCENARIO=COMMAND_TOOLS` 配合 Native Browser/Health/Session 开关，关闭其余故障/预算/访问/日历/writer；同一 `desktop-native-session.spec.ts` 单项上限 900 秒，实际命令只作用于本轮临时工作区，完整命令及固定镜像见逐轮元数据。\n'
idx = s.index('\n') + 1
readme_path.write_text(s[:idx] + '\n' + entry + s[idx:])
shutil.copy2(__file__, out / 'runners' / Path(__file__).name)
print(json.dumps({'rounds': len(rounds), 'finalCheckpoints': len(rounds[-1]['checkpoints']),
                  'formalAcceptance': 'NOT_RUN', 'productionChanges': False}))

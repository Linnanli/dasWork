from pathlib import Path
import difflib
import hashlib
import json
import re
import shutil
import subprocess

out = Path(__file__).resolve().parent
root = out.parents[3]
assert not (out.parent / 'litellm-mig12-goal-read-fix-20261103.json').exists(), 'Closeout already archived'

def read(name):
    return json.loads((out / name).read_text())

rounds = []
for number in [1, 2, 3]:
    meta = read(f'native-round{number}-meta.json')
    assert meta['state'] == 'FINISHED'
    proofs = list((out / f'native-round{number}').rglob('native-session-chain-proof.json'))
    proof = json.loads(proofs[0].read_text()) if proofs else {}
    preservation = read(f'native-round{number}-docker-preservation-check.json')
    assert preservation['originalIdsImagesStatesAndPortsUnchanged']
    assert not any(preservation['ownedResourcesRemaining'].values())
    rounds.append({
        'round': number, 'exitCode': meta['exitCode'], 'elapsedSeconds': meta['elapsedSeconds'],
        'checkpoints': proof.get('checkpoints', []),
        'goalSteer': proof.get('goalSteer', {}),
        'appServerProcessesExited': proof.get('appServerProcessesExited'),
        'nativeHttpStatuses': proof.get('nativeHttpStatuses', []),
        'dockerPreservation': preservation
    })

passed = rounds[-1]['exitCode'] == 0
if passed:
    assert rounds[-1]['goalSteer'].get('accepted') is True
    assert rounds[-1]['appServerProcessesExited'] is True
    native_summary = f"第 3 轮实际 GOAL_STEER 1 项、{len(rounds[-1]['checkpoints'])} 个检查点同次通过；第 1 轮初始聊天 HTTP 400、第 2 轮隔离服务启动失败分别保留。"
else:
    native_summary = f"实际 GOAL_STEER 第 1 轮初始聊天 HTTP 400，第 2、3 轮隔离服务启动健康检查失败；三轮均未进入 Goal 场景，未标为实际 Goal 整组通过（第 3 轮 {len(rounds[-1]['checkpoints'])} 个检查点）。"

engineering = '定向 4 文件、122 项通过；lint、类型、构建、原生边界和协议检查通过，真实 app-server 合约单独复测通过。完整 Vitest 为 3808 通过、4 个 Git 超时、3 个既有跳过；两个失败 Git 文件独立复测各 11 项全通过，未宣称一次完整基线全绿。后续发布/参考分析/Codex 验证器合约分别 44/10/35 项通过。'
state = 'Goal 读取已解除功能清单依赖，定向回归及相关工程检查通过；' + ('选定实际 Goal/steer 整组通过，完整基线仍保留 Git 超时记录。' if passed else '实际 Goal/steer 整组仍未验收通过。')

doc = root / 'docs/specs/litellm-mig12-goal-steer-development-20261103.md'
text = doc.read_text()
text = re.sub(r'\*\*当前结论：.*?\*\*', '**当前结论：' + state + '**', text, count=1)
text = re.sub(r'\| 本机验收 \|[^\n]+', '| 本机验收 | ' + engineering + ' ' + native_summary + ' |', text, count=1)
text = text.replace('本次独立证据保存在 `management/testing/results/litellm-mig12-goal-read-fix-20261103-evidence/`。新的实际联验和完整基线尚待结果；', '本次[机器结果](../../management/testing/results/litellm-mig12-goal-read-fix-20261103.json)和[独立证据](../../management/testing/results/litellm-mig12-goal-read-fix-20261103-evidence/README.md)保留源码、构建摘要、全部失败与复测、实际进程和容器清理记录。')
text += '\n## 本次验证边界（2026-11-03）\n\n' + engineering + '\n\n' + native_summary + '\n\n三轮产品源码和构建摘要完全一致；未放宽断言或增加超时。完整基线沙箱轮因 `listen EPERM` 停止，首个宿主轮在高负载（1 分钟约 124）下出现多文件超时后停止，随后用两个 worker 完成全量；各原始日志均保留。真实 app-server 合约首轮失败、构建结束后单独复测成功，不以复测改写原失败。\n\n'
text += ('实际刷新和冷重启在 Goal 已清除后执行，证明空 Goal/历史恢复零重放；未另行验证非空 Goal 的冷重启恢复。' if passed else '实际 Goal 编辑、连续执行、清除、刷新和冷重启未取得整组通过证据；非空 Goal 的两个读取入口由适配器组合回归覆盖。')
text += '原有 28 个容器（8 个运行）的身份、镜像、状态和端口三轮保持，本轮标签资源全部清零；未改 Git 查询、HTTP 400、启动健康检查或发布门禁。模拟许可/合成上游，不计正式 CNY、多实例或完整 AC-05 验收。\n'
doc.write_text(text)

doc = root / 'docs/specs/litellm-a04-implementation-plan.md'
text = doc.read_text().replace('定向回归通过，完整基线及实际联验验证中', '定向回归通过，工程检查已完成，实际联验' + ('第 3 轮选定整组通过' if passed else '仍未通过'))
text = text.replace('MIG-03/12 Goal/steer 增量待确认：', 'MIG-03/12 Goal/steer 增量（修复前历史，当前状态见本批记录）：')
text += '\n2026-11-03 MIG-03/12 Goal 读取修复：' + state + ' ' + engineering + ' ' + native_summary + ' 原功能清单有条件门控提案由用户确认的原生直接读取方案替代，原失败与提案保留。Git 原查询、HTTP 400 根因、完整 AC-05 及正式验收保持开放，见[当前开发记录](litellm-mig12-goal-steer-development-20261103.md)。\n'
doc.write_text(text)

checks = {name: read(name + '-meta.json') for name in [
    'targeted', 'lint', 'typecheck', 'build', 'native-boundaries', 'protocol-contract',
    'real-app-server', 'real-app-server-recheck', 'test', 'test-host', 'test-limited',
    'git-isolated', 'git-push-isolated', 'release-contract', 'reference-analysis', 'codex-verifiers'
]}
report = {
    'date': '2026-11-03', 'currentConclusion': state,
    'goalReadImplementationAccepted': True, 'nativeGoalSteerAccepted': passed,
    'formalAcceptance': False, 'paidSupplierCalls': 0, 'costCny': '0.00',
    'fullBaselineSingleRunPassed': False,
    'fullVitest': {'passed': 3808, 'failed': 4, 'skipped': 3, 'isolatedFailedFileRetestsPassed': 22},
    'checks': checks, 'nativeRounds': rounds,
    'remaining': ['初始聊天 HTTP 400 根因未解决', '隔离服务启动健康问题未定位', 'Git 发送前取消原查询待确认', '完整基线未取得单次全绿', '非空 Goal 冷重启恢复未另测', '完整 AC-05 与正式验收未完成']
}
seal = read('seal-before-native-round3.json')
report['sealedProductSourcesAndArtifactsUnchanged'] = all(
    (root / name).is_file() and hashlib.sha256((root / name).read_bytes()).hexdigest() == digest
    for name, digest in {**seal['sources'], **seal['artifacts']}.items())
assert report['sealedProductSourcesAndArtifactsUnchanged']
report['stagedEntriesUnchanged'] = hashlib.sha256(subprocess.check_output(['git', 'ls-files', '--stage', '-z'], cwd=root)).hexdigest() == seal['stagedEntriesSha256']
assert report['stagedEntriesUnchanged']
result_path = out.parent / 'litellm-mig12-goal-read-fix-20261103.json'
result_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')

(out / 'README.md').write_text('# Goal 读取解除功能清单依赖（2026-11-03）\n\n' + state + '\n\n## 修改\n\nMain 直接调用受权 `thread/goal/get`；删除 Goal 链路的目录转发、接口声明和类型导入。原生明确禁用、不支持与普通读取失败按既有返回结构区分，普通会话可继续打开。其他业务功能清单、认证/线程归属/会话有效性检查保持；无公共接口、持久化状态或模型客户端变化。\n\n## 工程检查\n\n' + engineering + '\n\n沙箱与高负载轮中止日志、完整低并发失败以及独立复测均保留，详见各 `*-meta.json` 和 `.log`。没有用复测覆盖失败或放宽超时。\n\n## 实际联验\n\n' + native_summary + '\n\n三轮封存的 2402 个产品来源和 565 个构建产物摘要一致；第 1 轮已核对实际容器 JAR、前端与原生来源；第 2、3 轮未到达运行产物核验阶段，不计为该项通过。原有 28 个容器及 8 个运行状态保持，本轮标签资源三轮均清零。\n\n' + ('通过范围包括 Goal 设置/直接读取/编辑、同一 thread 连续 turn、清除收尾、清除后刷新/冷重启零重放及普通续聊；原 Key 和各自原期限保持，六张旧执行表零写入。非空 Goal 冷重启恢复未另测。' if passed else '当前没有实际 Goal 整组通过证据。目录缺失/空/禁用/抛错、非空/空值及安全边界由 122 项定向回归覆盖；实际模型前置失败不能替代 Goal 验收。') + '\n\n模拟许可/合成上游，零付费调用；Git 原查询、HTTP 400、启动健康问题和正式发布范围未改。\n\n[机器结果](../litellm-mig12-goal-read-fix-20261103.json) · [开发记录](../../../../docs/specs/litellm-mig12-goal-steer-development-20261103.md)\n')

patch = ''
for name in read('before.json'):
    old = out / 'before' / name
    new = root / name
    patch += ''.join(difflib.unified_diff(old.read_text().splitlines(keepends=True), new.read_text().splitlines(keepends=True), fromfile='a/' + name, tofile='b/' + name))
    dest = out / 'final-sources' / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(new, dest)
(out / 'changes.patch').write_text(patch)
print(json.dumps({'result': str(result_path.relative_to(root)), 'nativeGoalSteerAccepted': passed, 'stagedEntriesUnchanged': True, 'sourcesAndArtifactsUnchanged': True}))

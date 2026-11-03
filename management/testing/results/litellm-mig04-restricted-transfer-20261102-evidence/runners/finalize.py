from pathlib import Path
import json, xml.etree.ElementTree as ET

root = Path('/Users/nallylin/Documents/code/dasCowork')
out = root / 'management/testing/results/litellm-mig04-restricted-transfer-20261102-evidence'
rounds = []
for path in sorted(out.glob('browser-round*-meta.json')):
    meta = json.loads(path.read_text())
    assert meta['state'] == 'FINISHED'
    number = int(path.name.split('-')[1].removeprefix('round'))
    junit = out / f'browser-round{number}-junit.xml'
    cases = ET.parse(junit).findall('.//testcase')
    failed = sum(case.find('failure') is not None or case.find('error') is not None for case in cases)
    skipped = sum(case.find('skipped') is not None for case in cases)
    rounds.append({'round': number, 'metadata': f'{out.name}/{path.name}',
                   'junit': f'{out.name}/{junit.name}', 'tests': len(cases),
                   'passed': len(cases)-failed-skipped, 'failed': failed, 'skipped': skipped,
                   'exitCode': meta['exitCode'], 'elapsedSeconds': meta['elapsedSeconds']})
selected = rounds[-1]
assert selected['exitCode'] == 0 and selected['passed'] == 1 and selected['failed'] == 0
number = selected['round']
proof_path = next((out/f'browser-round{number}').rglob('native-session-chain-proof.json'))
chain = json.loads(proof_path.read_text())
assert chain['positiveInferenceAccepted'] and chain['accessUpdatesAccepted']
proof = chain['restrictedFinalFailure']
assert proof['accepted'] and proof['blockedRequestUpstreamCalls'] == 0
assert proof['restrictionSucceededBeforeFinalRejection']
assert proof['bothOriginalSessionsKeysSecretsAndExpiriesPreserved']
assert proof['administratorAppliedLatestThroughActualPage'] and proof['alreadyMatchedKeyNotRewritten']
assert proof['bothActualAppServersAccepted'] and chain['desktopClientsClosed'] and chain['appServerProcessesExited']
assert chain['formalAcceptance'] is False and chain['paidSupplierCalls'] == 0
checks = [{'metadata': f'{out.name}/{p.name}', **json.loads(p.read_text())}
          for p in sorted(out.glob('test-*-meta.json'))]
assert checks and all(check['exitCode'] == 0 for check in checks)
assert json.loads((out/f'runtime-build-verification-round{number}.json').read_text())['jarMatchesSeal']
assert json.loads((out/'docker-preservation-check-final.json').read_text())['baselineIdentityImageAndStateUnchanged']
report = {
    'date': '2026-11-02', 'package': 'MIG-04',
    'increment': 'restricted-key-final-transfer-rejection-and-latest-recovery',
    'development': 'VERIFICATION_INCREMENT_DELIVERED',
    'localAcceptance': 'SELECTED_DUAL_CLIENT_FINAL_REJECTION_AND_LATEST_RECOVERY_PASSED_SAME_ROUND',
    'formalAcceptance': 'NOT_EXECUTED', 'wholePackageComplete': False,
    'productionChanges': False, 'testOnlyChanges': True,
    'frontendStaticChecks': checks,
    'pythonSyntax': f'{out.name}/python-syntax-round1.json',
    'applicationBackendAndDesktopTestsRerun': False,
    'reusedArtifacts': {'files': 68,
        'jarSha256': '0711845d3bef53a500af59c6b6ba163df565b010bb885cdff38e36448b2d62aa',
        'runtimeVerification': f'{out.name}/runtime-build-verification-round{number}.json'},
    'browserRounds': rounds, 'selectedProof': str(proof_path.relative_to(root/'management/testing/results')),
    'restrictedFinalFailure': proof,
    'sameRoundRegressions': {key: chain.get(key) for key in [
        'realDesktopClients', 'sameKeyTwoModels', 'retainedModelAfterRevocation',
        'partialDepartmentUpdate', 'departmentUpdate', 'importDepartmentUpdate',
        'unknownResultReconciliation', 'authorizationRestoredSameKey',
        'disjointDepartmentUpdate', 'zeroLegacyWritesAfterAccessUpdates']},
    'callEvidence': {'paidSupplierCalls': 0, 'syntheticCallsAtInitialCheckpointOnly': chain['syntheticCalls'],
                     'wholeRunSyntheticCallTotalAsserted': False,
                     'blockedFinalFailureRequestUpstreamCalls': 0,
                     'syntheticUpstreamAndPrices': True, 'mockEnterpriseLicense': True},
    'cleanup': {'desktopClientsClosed': chain['desktopClientsClosed'],
                'appServerProcessesExited': chain['appServerProcessesExited']},
    'failureHistory': [{'round': item['round'], 'metadata': item['metadata'], 'junit': item['junit'],
                        'preserved': True} for item in rounds if item['failed']],
    'protection': {'historicalResultsModified': False, 'appliedSqlModified': False,
        'desktopOrAppServerModified': False, 'stagedEntriesModified': False,
        'workspaceCheck': f'{out.name}/protected-files-check-final.json',
        'documentsAndDiff': f'{out.name}/document-and-diff-verification.json',
        'dockerCheck': f'{out.name}/docker-preservation-check-final.json',
        'manifest': f'{out.name}/final-manifest.json'},
    'limitations': [
        'Controlled final-write 403 after a real native restriction; not evidence that LiteLLM spontaneously emits this failure.',
        'Two existing Team memberships retained during failure/recovery; no member_delete flow implemented or accepted.',
        'One selected same-round integration group, not complete MIG-04/new-chain or formal acceptance.',
        'Synthetic provider/prices and mock enterprise license; no real CNY or formal entitlement.',
        'Real timeout/process restart/multi-instance and complete security revocation remain open.'
    ]
}
(root/'management/testing/results/litellm-mig04-restricted-transfer-20261102.json').write_text(
    json.dumps(report, ensure_ascii=False, indent=2)+'\n')
p = root/'docs/specs/litellm-mig04-restricted-transfer-development-20261102.md'
s = p.read_text()
old = '验证代码已交付，测试类型/lint 与 Python 语法检查通过；实际双客户端整组执行中，正式验收未执行。'
assert old in s
s = s.replace(old, f'验证增量已交付；本机第 {number} 轮 1 项双客户端选定整组同次通过，正式验收未执行。')
old = '静态检查已通过，实际轮执行中；'
assert old in s
s = s.replace(old, f'测试类型及 lint 两轮均通过，Python AST 通过；本机第 {number} 轮 1 项通过（{selected["elapsedSeconds"]} 秒）：第二把 Key 的收窄为真实原生 200，最终更新受控 403；页面显示 2 会话/1 匹配/1 待重试，阻断请求原生认证拒绝且零上游，登录保持。刷新并观察 6.5 秒不重发；最新调岗再次失败后，经实际页面只为剩余 Key 新增一次 200，旧失败编号不变，两个 app-server 继续成功；')
s += '\n同次还回归原有普通/导入调岗、模型撤权、零授权与恢复、未知回执原结果查回和不相交模型迁移，不引用旧轮次拼接通过。1105 个源码与 68 个构建文件前后保持；实际运行 Jar、Key/Team 固定源码、策略和挂载故障夹具摘要均匹配封存。原有 28 个容器（8 个运行）的身份/镜像/状态保持，本批标签容器、网络及卷无残留；原暂存、未暂存、未跟踪修改和前批证据保留。\n'
p.write_text(s)
for name in ['docs/specs/litellm-native-current-scope.md','docs/specs/litellm-a04-implementation-plan.md']:
    p = root/name
    s = p.read_text()
    if name.endswith('litellm-native-current-scope.md'):
        old = '已补双客户端故障和实际页面恢复验证代码；本机实际轮执行中，正式未验。'
        new = f'验证增量已交付；本机第 {number} 轮双客户端选定整组同次通过，正式未验。'
        assert s.count(old) == 1
        s = s.replace(old, new)
    else:
        old = '测试类型/lint及语法检查通过，实际轮执行中，正式未验。'
        new = f'测试类型/lint及语法检查通过，本机第 {number} 轮 1 项双客户端同次通过，正式未验。'
        assert s.count(old) == 1
        s = s.replace(old, new)
        s = s.replace('| 最新第六轮两真实客户端', '| 2026-11-01 第六轮两真实客户端')
        old = '安全及收窄后最终失败整链待验；'
        new = '安全整链待验；2026-11-02 收窄后最终失败及最新来源人工恢复选定同次通过，见[本批](litellm-mig04-restricted-transfer-development-20261102.md)；'
        assert s.count(old) == 1
        s = s.replace(old, new)
    p.write_text(s)
print({'selectedRound': number, 'passed': 1, 'failedRoundsPreserved': sum(bool(x['failed']) for x in rounds),
       'clients': chain['realDesktopClients'], 'paidSupplierCalls': 0, 'reportAndDocumentsFinalized': True})

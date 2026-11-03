from pathlib import Path
import json, xml.etree.ElementTree as ET, hashlib, re

root = Path('/Users/nallylin/Documents/code/dasCowork')
out = root/'management/testing/results/litellm-mig04-grant-refresh-20261102-evidence'
rounds = {}
for kind in ['fixtures', 'native']:
    rounds[kind] = []
    for path in sorted(out.glob(f'{kind}-round*-meta.json')):
        if not re.fullmatch(rf'{kind}-round[0-9]+-meta\.json', path.name): continue
        meta = json.loads(path.read_text())
        assert meta['state'] == 'FINISHED'
        number = int(path.name.split('-')[1].removeprefix('round'))
        cases = ET.parse(out/f'{kind}-round{number}-junit.xml').findall('.//testcase')
        failed = sum(case.find('failure') is not None or case.find('error') is not None for case in cases)
        skipped = sum(case.find('skipped') is not None for case in cases)
        rounds[kind].append({'round':number,'tests':len(cases),'passed':len(cases)-failed-skipped,
                             'failed':failed,'skipped':skipped,'exitCode':meta['exitCode'],
                             'elapsedSeconds':meta['elapsedSeconds'],
                             'metadata':f'{out.name}/{path.name}',
                             'junit':f'{out.name}/{kind}-round{number}-junit.xml'})
    selected = rounds[kind][-1]
    assert selected['exitCode']==0 and selected['failed']==0
    assert selected['passed'] == (7 if kind=='fixtures' else 1)
    runtime = json.loads((out/f'runtime-build-verification-{kind}-round{selected["round"]}.json').read_text())
    assert runtime['jarMatchesSeal'] and runtime['frontendFilesMatchSeal'] and runtime['frontendFiles']==67
native = rounds['native'][-1]
fixture = rounds['fixtures'][-1]
proof_path = next((out/f'native-round{native["round"]}').rglob('native-session-chain-proof.json'))
proof = json.loads(proof_path.read_text())
restricted = proof['restrictedFinalFailure']
refresh = restricted['currentGrantRefresh']
assert refresh['accepted'] and restricted['accepted']
assert refresh['beforeLatestTransfer']['effectiveModelIds'] != refresh['afterPageRefresh']['effectiveModelIds']
assert refresh['afterPageRefresh'] == refresh['afterSyncRefresh'] == refresh['afterManualRecovery']
assert restricted['bothOriginalSessionsKeysSecretsAndExpiriesPreserved']
assert restricted['alreadyMatchedKeyNotRewritten'] and restricted['bothActualAppServersAccepted']
assert proof['desktopClientsClosed'] and proof['appServerProcessesExited']
assert not proof.get('primaryFailure') and not proof.get('appServerProcessesRemaining')
assert proof['paidSupplierCalls']==0 and proof['formalAcceptance'] is False
assert restricted['blockedRequestUpstreamCalls']==0
static = {path.name:json.loads(path.read_text()) for path in sorted(out.glob('*-round*-meta.json'))
          if not path.name.startswith(('fixtures-', 'native-'))}
assert all(value['exitCode']==0 for name,value in static.items() if '-round2-' in name)
assert all(value['exitCode']==0 for name,value in static.items() if '-round3-' in name)
assert static['test-types-round8-meta.json']['exitCode']==0 and static['test-lint-round8-meta.json']['exitCode']==0
assert static['unit-round1-meta.json']['exitCode']==0
assert '18 passed' in (out/'unit-round1.log').read_text()
def states(path):
    return {row['ID']:{k:row[k] for k in ['Names','Image','State']}
            for row in (json.loads(line) for line in path.read_text().splitlines() if line)}
baseline = states(out/'fixtures-round1-docker-before.jsonl')
labels = {}
for kind, items in rounds.items():
    for item in items:
        name=f'{kind}-round{item["round"]}'
        assert states(out/f'{name}-docker-before.jsonl')==baseline
        assert states(out/f'{name}-docker-after.jsonl')==baseline
        check=json.loads((out/f'{name}-docker-preservation-check.json').read_text())
        assert check['baselineIdentityImageAndStateUnchanged']
        assert all(not value for value in check['ownedResourcesRemaining'].values())
        meta=json.loads((out/f'{name}-meta.json').read_text())
        labels[meta['environment']['MANAGEMENT_TEST_RUN_ID']]=check['ownedResourcesRemaining']
docker={'beforeCount':len(baseline),'afterCount':len(baseline),
        'runningBefore':sum(row['State']=='running' for row in baseline.values()),
        'runningAfter':sum(row['State']=='running' for row in baseline.values()),
        'baselineIdentityImageAndStateUnchanged':True,'ownedResourcesRemaining':labels,
        'scope':'Latest terminal native round and all fixture/native round snapshots agree with initial baseline.'}
(out/'docker-preservation-check-final.json').write_text(json.dumps(docker,indent=2)+'\n')
report={
    'date':'2026-11-02','package':'MIG-04','increment':'grant-panel-and-session-sync-current-read-refresh',
    'development':'IMPLEMENTATION_INCREMENT_DELIVERED',
    'localAcceptance':'FIXTURES_PASSED_AND_SELECTED_NATIVE_DUAL_CLIENT_REFRESH_PASSED_SEPARATELY',
    'formalAcceptance':'NOT_EXECUTED','wholePackageComplete':False,
    'unresolvedObservedFailures':[{'nativeRound':1,'classification':'NATIVE_STARTUP_UNHEALTHY','rootCause':'NOT_DETERMINED'},{'nativeRound':3,'classification':'NEW_MODEL_INFERENCE_INCOMPLETE_AFTER_DISJOINT_TRANSFER','rootCause':'NOT_DETERMINED','causalAttributionToThisIncrement':'NOT_ESTABLISHED'},{'nativeRound':4,'classification':'TEARDOWN_MASKED_ORIGINAL_FAILURE','rootCause':'NOT_DETERMINED','subsequentRecordedProcessesExited':True}],
    'productionChanges':['management/frontend/src/pages/admin/ai-catalog/index.tsx',
                         'management/frontend/src/pages/admin/ai-catalog/SessionKeySyncStatus.tsx'],
    'newApiOrTableOrTask':False,'backendSqlNativePolicyDesktopChanged':False,
    'staticChecks':static,'existingObserverAndSessionApiUnitTests':18,
    'browserRounds':rounds,'selectedNativeProof':str(proof_path.relative_to(root/'management/testing/results')),
    'currentGrantRefresh':refresh,'restrictedFinalFailure':restricted,
    'paidSupplierCalls':0,'syntheticCallsAtInitialCheckpointOnly':proof['syntheticCalls'],
    'wholeRunSyntheticCallTotalAsserted':False,'syntheticUpstreamPricesAndMockEnterpriseLicense':True,
    'cleanup':{'desktopClientsClosed':True,'appServerProcessesExited':True,
               'dockerCheck':f'{out.name}/docker-preservation-check-final.json'},
    'failureHistory':{'browser':[item for items in rounds.values() for item in items if item['failed']],
                      'static':[{'metadata':name,**value} for name,value in static.items() if value['exitCode']!=0],
                      'toolingInvocation':f'{out.name}/tooling-first-invocation.json',
                      'beforeBrowserBootstrap':f'{out.name}/fixtures-launch1-error.json',
                      'earlyRuntimeObservation':f'{out.name}/runtime-verification-early-observation.json'},
    'protection':{'historicalEvidenceModified':False,'stagedEntriesModified':False,
                  'workspaceCheck':f'{out.name}/protected-files-check-final.json',
                  'documentsAndDiff':f'{out.name}/document-and-diff-verification.json',
                  'manifest':f'{out.name}/final-manifest.json'},
    'limitations':['Two current read APIs, not a cross-system atomic snapshot.',
                   'Response fixtures and actual native execution have separate evidence; no stitched full-chain claim.',
                   'Synthetic provider/prices and mock enterprise license; real CNY and formal entitlement not accepted.',
                   'Complete security revocation, timeout/restart/multi-instance, member cleanup and whole new-chain/formal acceptance remain open.']
}
(root/'management/testing/results/litellm-mig04-grant-refresh-20261102.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
replacements={
 'docs/specs/litellm-mig04-grant-refresh-development-20261102.md':[
  ('第 1 轮 7 项响应夹具通过，实际双客户端前四轮失败，第 5 轮诊断执行中，正式验收未执行。',
   f'第 {fixture["round"]} 轮 7 项响应夹具通过，实际双客户端第 {native["round"]} 轮 1 项选定整组同次通过，前四轮失败保留、启动及调用未完成原因待核实，正式验收未执行。'),
  ('实际双客户端前四轮失败，第 5 轮诊断执行中，待据原始材料收口。',
   f'实际第 1 轮在原生容器健康检查阶段失败，Java 和前端未启动、页面场景未执行，未采集到原健康探针日志，根因尚未确定；原失败及完整清理结果保留。第 2 轮在前置不相交模型调岗分支耗尽整组 600 秒测试时限，未到本批刷新分支，具体在途操作未采集；原失败、阶段证据与清理保留。仅将授权场景测试总时限调整为 900 秒并增加阶段计时，单请求、轮询和业务时限不变；复跑受影响测试类型与 lint，其他通过检查不重复。第 3 轮在不相交调岗后的首次新模型调用等待 30 秒无响应，具体 turn 终态原因未保留，目标刷新分支未执行；原失败保留，不据此认定原地更新不足。复用现有 Main 脱敏协议日志，仅采集终态分类和工作流检查点，不改 Main 或 app-server。第 4 轮在导入调岗检查点后失败，进程退出断言与 worker 清理超时遮住原始失败，未生成最终证据；事后记录 PID 均已退出，原轮根因未确定。第 5 轮前改为先保存原始失败，再逐段保存清理证据；不放宽业务断言或期限。补采健康探针及脱敏启动诊断后，第 {native["round"]} 轮 1 项选定整组同次通过（{native["elapsedSeconds"]} 秒）：调岗前后模型集合不同，顶部重新读取、会话同步刷新及人工恢复后页面模型、policyEpoch 和组织版本均匹配当前业务读取；同次完成收窄 200 后最终受控 403、登录/原 Key/秘密/期限保持、失败请求零上游及仅剩余 Key 恢复，两个实际 app-server 继续成功。新前端容器全部 67 个文件、Java Jar、固定原生源码/策略/挂载夹具摘要已匹配封存；两客户端及 app-server 进程已退出，原有 28 个容器（8 个运行）保持，本批容器、网络及卷无残留。')],
 'docs/specs/litellm-native-current-scope.md':[
  ('第 1 轮 7 项响应夹具通过，实际双客户端前四轮失败，第 5 轮诊断执行中，正式未验。',
   f'第 {fixture["round"]} 轮 7 项响应夹具通过，实际双客户端第 {native["round"]} 轮 1 项选定整组同次通过，前四轮失败保留、启动及调用未完成原因待核实，正式未验。')],
 'docs/specs/litellm-a04-implementation-plan.md':[
  ('第 1 轮 7 项响应夹具通过，实际双客户端前四轮失败，第 5 轮诊断执行中，正式未验。',
   f'第 {fixture["round"]} 轮 7 项响应夹具通过，实际双客户端第 {native["round"]} 轮 1 项选定整组同次通过，前四轮失败保留、启动及调用未完成原因待核实，正式未验。')]
}
for name, items in replacements.items():
    p=root/name;text=p.read_text()
    for before, after in items:
        assert text.count(before)==1,(name,before)
        text=text.replace(before,after)
    p.write_text(text)
print(json.dumps({'fixtures':fixture,'native':native,'currentGrantRefresh':refresh,'docker':docker},ensure_ascii=False))

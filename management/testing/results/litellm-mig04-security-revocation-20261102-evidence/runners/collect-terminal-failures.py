from pathlib import Path
import json,xml.etree.ElementTree as ET,re,subprocess
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig04-security-revocation-20261102-evidence'
rounds=[]
for number in [1,2,3]:
 stem=f'native-round{number}';meta=json.loads((out/f'{stem}-meta.json').read_text());assert meta['state']=='FINISHED'
 cases=ET.parse(out/f'{stem}-junit.xml').findall('.//testcase');failed=sum(c.find('failure') is not None or c.find('error') is not None for c in cases)
 assert len(cases)==1 and failed==1 and meta['exitCode']==1
 p=next((out/stem).rglob('native-session-chain-proof.json'));proof=json.loads(p.read_text())
 assert proof['desktopClientsClosed'] and proof['appServerProcessesExited'] and not proof['appServerProcessesRemaining']
 assert not proof['securityRevocation']['accepted'] and proof['primaryFailure']
 rounds.append({'round':number,'state':'FINISHED','tests':1,'passed':0,'failed':1,'exitCode':1,'elapsedSeconds':meta['elapsedSeconds'],'metadata':f'{out.name}/{stem}-meta.json','junit':f'{out.name}/{stem}-junit.xml','proof':str(p.relative_to(root/'management/testing/results')),'partialPhases':[s['action'] for s in proof['securityRevocation']['phases']],'allClientsAndAppServersExited':True})
last=rounds[-1];proofPath=root/'management/testing/results'/last['proof'];proof=json.loads(proofPath.read_text());security=proof['securityRevocation']
assert last['partialPhases']==['LOGOUT_CURRENT','DISABLE_ALL_AND_ENABLE','PASSWORD_RESET_ALL']
assert 'security-reset-code-login-restricted-without-native-key' in proof['checkpoints']
assert any('native-security-revocation.ts:341' in s for s in proof['primaryFailure']['sourceFrames'])
assert '模型目录暂时无法核验，请刷新账户后重试。' in proof['desktopFailureText']
for phase,count in zip(security['phases'],[1,2,2]):
 assert phase['rejected']['sessionCheckRejected'] and not phase['rejected']['nativeAuthenticationRejected'] and phase['rejected']['status']>=400
 assert len(phase['pending'])==count and all(s['invalid'] and s['cleanupState']=='PENDING' and s['cleanupCode'] for s in phase['pending'])
 assert phase['cleanupConfirmed'] and phase['independentEmployeeUnaffected']
assert proof['paidSupplierCalls']==0 and proof['formalAcceptance'] is False and proof['configuredDurationSeconds']==86400
runtime=json.loads((out/'runtime-build-verification-native-round3.json').read_text());assert runtime['jarMatchesSeal'] and runtime['frontendFilesMatchSeal'] and runtime['frontendFiles']==67 and runtime['nativeInstalledSourcesAndMountedFixtureMatch']
static={p.name:json.loads(p.read_text()) for p in sorted(out.glob('test-*-meta.json'))};assert all(v['exitCode']==0 for v in static.values())
assert json.loads((out/'python-syntax-check.json').read_text())['passed']
def states(raw):return {r['ID']:{k:r[k] for k in ['Names','Image','State']} for r in (json.loads(s) for s in raw.splitlines() if s)}
baseline=states((out/'native-round1-docker-before.jsonl').read_text());labels={}
for item in rounds:
 stem=f'native-round{item["round"]}';assert states((out/f'{stem}-docker-before.jsonl').read_text())==baseline and states((out/f'{stem}-docker-after.jsonl').read_text())==baseline
 check=json.loads((out/f'{stem}-docker-preservation-check.json').read_text());assert check['baselineIdentityImageAndStateUnchanged'] and all(not v for v in check['ownedResourcesRemaining'].values())
 meta=json.loads((out/f'{stem}-meta.json').read_text());labels[meta['environment']['MANAGEMENT_TEST_RUN_ID']]=check['ownedResourcesRemaining']
live=subprocess.check_output(['/usr/local/bin/docker','ps','-a','--format','{{json .}}'],text=True);assert states(live)==baseline;(out/'final-docker-snapshot.jsonl').write_text(live)
for label in labels:
 for args in [['ps','-a'],['network','ls'],['volume','ls']]:assert not subprocess.check_output(['/usr/local/bin/docker',*args,'--filter','label=com.daswork.test-run='+label,'-q'],text=True).strip()
docker={'beforeCount':len(baseline),'afterCount':len(baseline),'runningBefore':sum(r['State']=='running' for r in baseline.values()),'runningAfter':sum(r['State']=='running' for r in baseline.values()),'baselineIdentityImageAndStateUnchanged':True,'ownedResourcesRemaining':labels,'finalLiveDockerSnapshotMatches':True}
(out/'docker-preservation-check-final.json').write_text(json.dumps(docker,indent=2)+'\n')
classifications=[{'round':1,'classification':'STALE_CATALOG_SELECTION_AFTER_PERSON_SETUP','correction':'Refresh existing business catalog before explicit selection; no inference replay or version-check relaxation'},{'round':2,'classification':'ANTD_BUTTON_ACCESSIBLE_NAME_WHITESPACE_LOCATOR','correction':'Anchored whitespace-tolerant save-button name and bounded preparation/click/original-response waits'},{'round':3,'classification':'POST_PASSWORD_CHANGE_MODEL_CATALOG_UNAVAILABLE_IN_WORKBENCH','observed':'Password-change completion reached normal-session readiness checks; subsequent expected model option absent. UI reports catalog temporarily unverifiable.','unresolved':'Initial catalog read failure cause was not captured; do not infer the backend or Main failure class.','staticRecoveryGap':'Workbench reads model list on registry mount or rejected selection. Account refresh checks identity but supplies no model-list refresh event. An empty selector cannot reach rejected-selection recovery.','productionChange':'NONE; paused this part pending user confirmation as requested'}]
proposal={'status':'PROPOSED_AWAITING_USER_CONFIRMATION','change':'Add explicit model-catalog refresh to the existing selector, using existing read-only codex.listModels','rules':['Clear old choices on failure and discard late responses across refresh/account changes.','Keep Main session and catalog authorization checks.','Require explicit user selection after refresh.','Never automatically send or replay inference.'],'newApiOrTableOrTaskOrModelClient':False,'initialCatalogFailureCause':'UNRESOLVED','sourceReferences':['desktop-app/src/main/models/ModelCatalogService.ts:128','desktop-app/src/renderer/src/hooks/useCodexIpcAssistantRuntime.ts:137','desktop-app/src/renderer/src/hooks/useCodexIpcAssistantRuntime.ts:253','desktop-app/src/renderer/src/auth/LoginGate.tsx:88','desktop-app/src/renderer/src/auth/LoginGate.tsx:396']}
(out/'post-password-catalog-recovery-finding.json').write_text(json.dumps({'actualRound':3,'actualProof':last['proof'],'classification':classifications[-1],'proposal':proposal},ensure_ascii=False,indent=2)+'\n')
report={'date':'2026-11-02','package':'MIG-04','increment':'existing-security-revocation-and-reset-password-form-loop','development':'TEST_INCREMENT_IMPLEMENTED_ACCEPTANCE_OPEN','localAcceptance':'THREE_NATIVE_ROUNDS_FAILED_LATEST_AT_POST_PASSWORD_MODEL_SELECTION','formalAcceptance':'NOT_EXECUTED','wholePackageComplete':False,'productionChanges':[],'newApiOrTableOrTaskOrModelClient':False,'normalDurationSeconds':86400,'staticChecks':static,'nativeRounds':rounds,'latestNativeProof':last['proof'],'latestPartialSecurityPhases':security,'selectedSameRunAccepted':False,'observedFailureClassifications':classifications,'recoveryProposal':proposal,'appServerBinarySha256':proof['appServerBinarySha256'],'appServerVersion':proof['appServerVersion'],'paidSupplierCalls':0,'syntheticUpstreamPricesAndMockEnterpriseLicense':True,'cleanup':{'allThreeRoundsClientsAndAppServersExited':True,'dockerCheck':f'{out.name}/docker-preservation-check-final.json'},'protection':{'historicalEvidenceModified':False,'stagedEntriesModified':False,'workspaceCheck':f'{out.name}/protected-files-check-final.json','documentsAndDiff':f'{out.name}/document-and-diff-verification.json','manifest':f'{out.name}/final-manifest.json'},'limitations':['All three actual rounds failed; partial assertions cannot establish whole selected-case acceptance.','Post-password-change inference through the expected model was not completed.','Cause of first catalog read failure remains unresolved; production recovery change awaits user confirmation.','Synthetic upstream/prices and mock license; no real CNY, formal entitlement, multi-instance or full-new-chain acceptance.']}
(root/'management/testing/results/litellm-mig04-security-revocation-20261102.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
text='''# MIG-04 安全撤销与重置密码页面闭环（2026-11-02）

当前结论：**测试接线已实现，适用静态检查通过；实际原生三轮均失败，最新在改密后模型选择处失败；本机整组选定场景和正式验收均未通过。** 本批未改生产逻辑，发现的页面恢复缺口按用户约束暂停相关生产修改、等待确认。不能将第三轮的局部阶段记为 MIG-04 整包或新链通过。结果见[机器报告](../../management/testing/results/litellm-mig04-security-revocation-20261102.json)、[原始证据](../../management/testing/results/litellm-mig04-security-revocation-20261102-evidence/)及[实施计划](litellm-a04-implementation-plan.md)。

## 交付和职责

接续前批授权页面刷新，复用现有 `EnterpriseSessions`、人员禁用/启用、恢复凭据及原生 Key 清理服务；新增一个场景测试辅助文件，扩展既有场景选择与测试侧 HTTP 边界。以默认 24 小时会话复用现有推理闸门和原生删除故障，不新增生产 API、表、持久化状态、后台任务、模型客户端或 Key 替换流程，不改 app-server。普通组织授权同步失败不强退的规则保持。

生产 Java Jar 与前批 67 个前端构建文件保持；实际容器 Jar、全部前端文件、固定 LiteLLM 源码/策略及挂载夹具匹配第三轮运行前封存。测试中的目录准备复用既有只读业务 API；实际管理操作、登录和改密通过表单，推理均经实际 Desktop Main 与固定 Codex app-server。

## 分轮结果

| 实际轮次 | 已结束结果 | 同轮范围与失败点 |
| --- | --- | --- |
| 1 | 1 项失败，355.38 秒 | 三客户端正常调用完成；独立员工设置推进组织版本，原客户端旧目录选择被版本保护拒绝，首次撤销闸门未到达。修正测试准备时刷新已有业务目录，不放宽校验或重试推理。 |
| 2 | 1 项失败，1032.89 秒 | 退出、禁用/启用两个局部阶段完成；实际“保 存”按钮未被精确“保存”定位匹配，重置表单未提交，整项 900 秒超时。只读诊断未发现数据库阻塞。修正空白兼容并限制按钮准备、点击与原响应等待时限。 |
| 3 | 1 项失败，535.87 秒 | 三客户端正常调用、退出当前会话、禁用/启用、重置全部旧会话及受限登录无 Key 的局部检查完成。保存新密码后的正常会话就绪检查后，预期模型选项始终不存在，30 秒定位超时；未完成改密后实际推理，整组不通过。 |

三轮原始失败、错误上下文、同次证明、源码封存和运行身份均保留；不拼接局部结果。

第三轮已执行的三个撤销阶段分别核对 1、2、2 个原 Key：故障期间原 Key 仍存在且未到期，Hook 拒绝进入上游且合成上游计数不增加，清理状态为 PENDING；解除删除故障后对应 Key 确认清理，原关联保留，独立员工原身份及双方期限保持并能继续调用。退出没有撤销另一个同员工会话，重新启用没有恢复旧会话。这些局部断言不替代未完成的改密后调用和完整验收。

重置码只在测试内存和密码型受控输入中使用，一次性交付显示在后续断言前关闭；没有 trace、截图或视频。测试使用合成上游/价格与模拟企业许可，付费供应商调用为 0。

## 页面恢复缺口与待确认方案

第三轮 Desktop 错误正文为“模型目录暂时无法核验，请刷新账户后重试。”；没有预期模型选项。具体首次目录读取为何失败尚未采集到，不能推断为 LiteLLM、Java 或 Main 的某一类故障。

静态核对发现恢复入口不足：`useCodexIpcAssistantRuntime` 在工作台注册表挂载时读取模型列表，或在已有模型选择被拒绝后重读；空列表无法进入后一条路径。`LoginGate` 的“刷新账户”只核验账户，不触发工作台重读模型目录。因此现有提示给出的操作不能保证刷新列表。实际失败与源码位置见[问题证据](../../management/testing/results/litellm-mig04-security-revocation-20261102-evidence/post-password-catalog-recovery-finding.json)。

建议在现有模型选择器增加显式“刷新模型目录”，复用已有只读 `codex.listModels`；失败清除旧值，丢弃跨账户/迟到响应，保留 Main 身份与权限核验。刷新后仍由用户明确选择，不自动选择、发送或重放推理，不新建 IPC/API/表/任务/模型客户端。该方案**尚待用户确认，未实施**；按用户“发现业务逻辑错误时停止相关部分等待确认”的约束暂停此处生产修改。确认后先补覆盖恢复和迟到响应的检查，再重跑受影响实际场景，不重记旧失败。

## 检查、保留及当前不能完成的操作

测试类型与 lint 第 1–5 轮均通过，Python 语法检查通过；没有改生产代码，复用且独立核对原构建，不重复应用全量检查。三轮客户端及观察到的 app-server 进程均退出；原有 28 个容器（8 个运行）的身份、镜像与状态保持，本批三组标签容器/网络/卷无残留，最终再次核对实时 Docker。

本批尚不能证明用户在重置改密后从原页面直接选择模型继续推理，也不证明完整故障矩阵、本机账号恢复、全部角色/权限、多实例、正式许可、真实人民币费用或完整新链。下一步先确认上述恢复方案并定位首次目录失败；其他包的实际开发和正式条件继续按实施计划记录。工作区保留核对、文档链接/差异与最终源码/构建散列封存随证据归档。
'''
(root/'docs/specs/litellm-mig04-security-revocation-development-20261102.md').write_text(text)
summary='最新 [MIG-04 安全撤销及重置改密](litellm-mig04-security-revocation-development-20261102.md)测试接线和适用静态检查完成，生产源码及构建保持；实际三轮均失败，最新第三轮完成退出、禁用/启用、重置撤销及受限登录无 Key 的局部检查后，在改密后模型目录为空处失败，整组与正式验收均未通过。页面目录恢复缺口的修复方案待用户确认，相关生产修改暂停；首次目录读取失败原因仍待定位，不能拼接各轮局部结果。'
p=root/'docs/specs/litellm-native-current-scope.md';s=p.read_text();marker='最新 [MIG-04 授权页面刷新]';assert s.count(marker)==1;s=s.replace(marker,summary+'\n\n前批 [MIG-04 授权页面刷新]',1);p.write_text(s)
p=root/'docs/specs/litellm-a04-implementation-plan.md';s=p.read_text();marker='2026-11-02 MIG-04 授权页面刷新增量：';assert s.count(marker)==1;s=s.replace(marker,'2026-11-02 MIG-04 安全撤销增量：'+summary.removeprefix('最新 ')+'\n\n'+marker,1);pending='禁用/重置/恢复及完整故障整链待验';assert s.count(pending)==1;s=s.replace(pending,'最新[安全撤销及重置改密](litellm-mig04-security-revocation-development-20261102.md)第三轮完成禁用/启用、重置撤销和受限登录无 Key 的局部检查，但改密后模型目录为空，整组失败；目录恢复修复待用户确认，本机恢复和完整故障整链待验',1);p.write_text(s)
print(json.dumps({'rounds':rounds,'overallAccepted':False,'productionChanges':[],'docker':docker},ensure_ascii=False))

from pathlib import Path
import json,re
root=Path('/Users/nallylin/Documents/code/dasCowork');prefix='management/testing/results/litellm-mig04-model-catalog-refresh-20261102';out=root/(prefix+'-evidence')
checks={p.name.removesuffix('-meta.json'):json.loads(p.read_text()) for p in sorted(out.glob('*-meta.json'))}
for name in ['desktop-lint-round2','desktop-typecheck-round2','management-test-typecheck-round1','management-test-lint-round1','native-runtime-boundaries-round1','app-server-protocol-round1','desktop-build-round1','git-failure-recheck-round1','desktop-release-contract-round1','desktop-reference-analysis-round1','desktop-codex-verifiers-round1','native-round1']:
 assert checks[name]['state']=='FINISHED' and checks[name]['exitCode']==0,(name,checks[name])
assert checks['desktop-full-test-round2']['exitCode']==1
broad=(out/'desktop-full-test-round2.log').read_text();assert '5 failed | 3757 passed | 3 skipped (3765)' in broad
retry=(out/'git-failure-recheck-round1.log').read_text();assert '7 passed | 21 skipped (28)' in retry
proofPath=list((out/'native-round1').rglob('native-session-chain-proof.json'));assert len(proofPath)==1;proof=json.loads(proofPath[0].read_text())
assert proof['securityRevocation']['accepted'] and proof['desktopClientsClosed'] and proof['appServerProcessesExited'] and not proof['appServerProcessesRemaining']
assert proof['paidSupplierCalls']==0 and not proof['formalAcceptance']
docker=json.loads((out/'native-round1-docker-preservation-check.json').read_text());assert docker['baselineIdentityImageAndStateUnchanged'] and all(not a for a in docker['ownedResourcesRemaining'].values())
old='[MIG-04 安全撤销及重置改密](litellm-mig04-security-revocation-development-20261102.md)'
link='[MIG-04 Desktop 模型目录刷新](litellm-mig04-model-catalog-refresh-development-20261102.md)'
current=link+'已按用户确认实现，手动刷新复用现有只读接口、失败清旧值并丢弃迟到响应，由用户明确重新选择。第 1 轮实际三客户端安全撤销及重置改密选定整组同次通过，包括改密后页面刷新目录和 app-server 推理；正式未执行。Desktop 全量第二轮 3757 通过、5 项 Git 超时、3 跳过，7 项定向复核（覆盖这 5 项）及剩余基线脚本另轮通过，不记为全量同次通过。前批三轮失败保持，首次目录读取故障的根因仍待定位。'
for n in ['docs/specs/litellm-native-current-scope.md','docs/specs/litellm-a04-implementation-plan.md']:
 p=root/n;s=p.read_text();lines=s.splitlines()
 for i,line in enumerate(lines):
  if old in line and ('最新 '+old in line or line.startswith('2026-11-02 MIG-04 安全撤销增量：')):
   lines[i]=('最新 ' if n.endswith('current-scope.md') else '2026-11-02 MIG-04 Desktop 目录恢复增量：')+current+'\n\n前批 '+old+'的测试接线和静态检查完成；当批实际三轮失败，第三轮在改密后目录为空处中断，本批独立修复及复验，不改写旧结果。'
  elif line.startswith('| L10 |') and old in line:
   lines[i]=line.replace('最新'+old+'第三轮完成禁用/启用、重置撤销和受限登录无 Key 的局部检查，但改密后模型目录为空，整组失败；目录恢复修复待用户确认，本机恢复和完整故障整链待验','前批'+old+'三轮失败保持；后续'+link+'已实现并在独立实际第 1 轮同次通过退出、禁用/启用、重置及改密后明确刷新/选择和推理，正式及完整故障矩阵仍待验')
 s='\n'.join(lines)+'\n';assert '页面目录恢复缺口的修复方案待用户确认' not in s;p.write_text(s)
p=root/'docs/specs/litellm-mig04-model-catalog-refresh-development-20261102.md';s=p.read_text();start=s.index('当前结论：');end=s.index('\n\n## 开发交付',start);s=s[:start]+'''当前结论：**生产修复已交付，本批第 1 轮实际三客户端安全撤销、重置改密及目录恢复选定整组同次通过；必要静态检查和构建通过。Desktop 全量第二轮有 5 项 Git 超时，定向复核及剩余基线脚本另轮通过，未获得一次全量同次通过；正式验收未执行。** 本批接续[安全撤销前批](litellm-mig04-security-revocation-development-20261102.md)第三轮改密后目录为空的恢复缺口，前批三轮失败及原始材料保持。当前结果见[机器报告](../../management/testing/results/litellm-mig04-model-catalog-refresh-20261102.json)、[证据目录](../../management/testing/results/litellm-mig04-model-catalog-refresh-20261102-evidence/)；整包状态统一见[实施计划](litellm-a04-implementation-plan.md)。'''+s[end:]
s=s.replace('待本批必要检查及独立实际场景结束后填写。所有失败轮次单独保留；不会将前批局部结果拼接为本轮通过。','''| 检查 | 本轮结果及范围 |
| --- | --- |
| 定向单元第一轮 | 160 项中 159 通过、1 项新增页面断言因测试对象路径错误失败；修正测试路径后，相关测试均包含于下述全量第二轮的通过范围，不重复整组定向检查。 |
| Desktop lint | 第一轮新增 effect 同步更新错误，改为受请求序号保护的异步初读后第二轮退出 0，0 错误、586 警告。保留现有组件格式；清理时读取最新请求计数的 ref 警告不涉及 DOM 引用或陈旧节点。 |
| Desktop 类型/构建 | 类型第一轮测试模型缺少 `inputModalities`，补齐后第二轮通过；随后生产构建通过。 |
| 管理端测试/协议 | 测试类型、辅助文件 lint、原生运行边界及固定 app-server 协议合同通过；未改 AI-free client 或 app-server。 |
| Desktop 全量第一轮 | 受限环境中出现多项本地通道失败及超时；该轮中断，退出 130，373.02 秒，不计通过或完整执行。 |
| Desktop 全量第二轮 | 放开测试所需本地 socket，限制 4 个工作进程：3757 通过、5 项 Git 超时、3 跳过，退出 1，648.92 秒。此时观测到本机高负载，不能据此认定每项超时的根因。 |
| 超时复核/后续基线 | 实际场景结束后，限制 1 个工作进程，按原失败用例族定向执行：7 通过、21 因筛选跳过，覆盖全部 5 项原超时（含同族 2 项先前通过），7.59 秒。未改 Git 实现或延长用例时限。发布合同 44、参考索引 10、Codex 校验器 35 项各自通过。此为分轮补齐，不冒充一次 `npm test` 全绿。 |
| 实际场景第 1 轮 | 固定 LiteLLM/Hook/Java/Electron/三个 app-server 的同次 1 项通过，执行器 817.03 秒。通过公共页面明确刷新目录，再明确选择并发送；每次刷新前后核对无额外合成上游调用，改密后新正常会话也完成实际推理。 |

本次实际整组同次覆盖退出当前会话而另一客户端可用、人员禁用撤销双客户端且启用不恢复旧会话、重置撤销全部旧会话及原生删除 503 后必要原目标清理、受限重置码登录不生成原生 Key、明确保存新密码后仅新正常会话/Key 与默认 24 小时时长、原旧会话持续无效和独立员工不受影响。各阶段均保持零旧执行写入。仅显式登录或完成改密产生新会话 Key，没有实现替换既有 Key。

三客户端已关闭，app-server 进程退出，原有 28 个容器、8 个运行实例的身份/镜像/状态保持；本批标签容器、网络、卷无残留。旧源码/构建与本批源码/构建分别封存；Java JAR 和管理端 67 个构建文件复用未变，Desktop 498 个构建文件纳入本轮封存。最终链接、差异、索引及全部基线文件保留核对随证据归档。''')
s=s.replace('此前首次目录读取失败的原因尚未定位；增加显式恢复入口不等于确定该首次故障的根因。','此前首次目录读取失败的原因尚未定位；增加显式恢复入口不等于确定该首次故障的根因。完整故障矩阵、本机账户恢复、全部角色/权限及整包验收仍开放。后续按实施计划推进独立剩余项，不修改本批及前批结果。');p.write_text(s)
report={'package':'MIG-04','increment':'Desktop explicit model catalog refresh and security revocation recovery','date':'2026-11-02','development':'IMPLEMENTED','localAcceptance':'SELECTED_NATIVE_SCENARIO_PASSED_BASELINE_COMPLETED_ACROSS_ROUNDS','singleFullDesktopBaselinePassed':False,'formalAcceptance':'NOT_EXECUTED','wholeIntegrationAccepted':False,'paidSupplierCalls':0,'productionChanges':['desktop-app/src/main/models/ModelCatalogService.ts','desktop-app/src/renderer/src/hooks/useCodexIpcAssistantRuntime.ts','desktop-app/src/renderer/src/App.tsx','desktop-app/src/renderer/src/components/assistant-ui/model-selector.tsx'],'newApiOrIpcOrTableOrTask':False,'appServerModified':False,'checks':checks,'broadRound2':{'passed':3757,'failed':5,'skipped':3,'failures':'Git timeouts','rootCause':'UNRESOLVED_HOST_LOAD_OBSERVED'},'failureRecheck':{'passed':7,'skippedByNameFilter':21,'originalFailuresCovered':5,'sameFamilyPreviouslyPassedAlsoExecuted':2,'codeOrTimeoutChanged':False},'nativeProof':str(proofPath[0].relative_to(root)),'nativeSecurityAccepted':True,'nativePhases':[p['action'] for p in proof['securityRevocation']['phases']],'desktopClientsClosed':True,'appServerProcessesExited':True,'dockerPreservation':docker,'priorFailuresPreserved':True,'priorRecord':'docs/specs/litellm-mig04-security-revocation-development-20261102.md','initialCatalogFailureRootCause':'UNRESOLVED','scopeLimits':['mock enterprise licence','synthetic provider and prices','single deployment','formal CNY not verified','complete integration and fault matrix open'],'closureEvidence':str((out/'final-closure-verification.json').relative_to(root)),'manifest':str((out/'SHA256SUMS.json').relative_to(root))}
p=root/(prefix+'.json');assert not p.exists();p.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'updatedDocs':3,'nativeAccepted':True,'singleFullBaselinePassed':False,'checks':len(checks)}))

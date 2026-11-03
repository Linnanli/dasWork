from pathlib import Path
import json,xml.etree.ElementTree as ET,hashlib
root=Path('/Users/nallylin/Documents/code/dasCowork');prefix='management/testing/results/litellm-mig09-scoped-history-20261102';out=root/(prefix+'-evidence')
rounds=[]
for n in range(1,5):
 v=json.loads((out/f'browser-round{n}-meta.json').read_text());assert v['state']=='FINISHED'
 tree=ET.parse(out/f'browser-round{n}-junit.xml');cases=list(tree.iter('testcase'));counts={'passed':sum(c.find('failure') is None and c.find('error') is None and c.find('skipped') is None for c in cases),'failed':sum(c.find('failure') is not None or c.find('error') is not None for c in cases),'skipped':sum(c.find('skipped') is not None for c in cases)}
 v.update(round=n,counts=counts,rawEvidence=f'{prefix}-evidence/browser-round{n}',classification='ACTUAL_WRITER_WITH_SYNTHETIC_UPSTREAM_AND_PRICE' if n==4 else 'NATIVE_READS_WITH_SYNTHETIC_LOGS_OR_PUBLIC_RESPONSE_FIXTURES')
 if n>=3:assert v['exitCode']==0 and not counts['failed'] and not counts['skipped']
 rounds.append(v)
proofs=list((out/'browser-round4').rglob('actual-native-log-writer-proof.json'));assert len(proofs)==1
proof=json.loads(proofs[0].read_text());assert proof['accepted'] and proof['scopedManager']['directTeamMatched']
scoped=list((out/'browser-round3').rglob('scoped-history-proof.json'));assert len(scoped)==1;sp=json.loads(scoped[0].read_text());assert sp['accepted'] and sp['scopeRevocationClearsBrowser']
frontend=[]
for n in [1,3]:
 for p in sorted(out.glob(f'frontend-*-round{n}-meta.json')):
  v=json.loads(p.read_text());assert v['exitCode']==0;v.update(evidence=str(p.relative_to(root)),round=n);frontend.append(v)
report={'date':'2026-11-02','package':'MIG-09','increment':'scoped-direct-department-history','development':'DELIVERED_SELECTED_SCOPE','localAcceptance':'PASSED_SELECTED_SCENARIOS','formalAcceptance':'NOT_EXECUTED','backend':json.loads((out/'backend-round1-meta.json').read_text()),'backendCounts':json.loads((out/'backend-report-counts.json').read_text()),'frontendChecks':frontend,'frontendDiagnosticRound2':'Test types/lint passed after response capture only; raw logs preserved','browserRounds':rounds,'sourceAndArtifactComparison':f'{prefix}-evidence/round-source-artifact-comparison.json','selectedProofs':[{'path':str(p.relative_to(root)),'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in [*scoped,*proofs]],'actualWriterRows':len(proof['writerRows']),'explicitSyntheticLogScenario':{'rowsSeeded':35,'rowsVisible':sp['authorizedRows'],'businessTransfers':2,'pages':sp['pages'],'nativeWriterEvidence':False},'writerScenario':{'spendRowsInsertedByTest':proof['spendRowsInsertedByTest'],'currencyEvidence':proof['currencyEvidence'],'syntheticUpstream':proof['syntheticUpstream'],'syntheticPrice':proof['syntheticPrice'],'mockEnterpriseLicense':proof['mockEnterpriseLicense'],'scopedManager':proof['scopedManager']},'failureHistory':{'round1':'One new UI scenario failed; four existing cases passed. Later diagnosis: enterprise-admin-only response acceptance discarded valid department-admin response','round2':'HTTP 200 in 406ms with 22 authorized rows; UI still failed. Only fixture diagnostics changed before this round','repair':'Log component alone accepts current active NORMAL department-admin sessions in fixed personnel context; preserved generation, sequence, unload and edit guards; rebuilt frontend','closureHelper':'A verification helper initially mistook staged-entry output for physical index bytes. Corrected without restoring index; staged entries and diff identical. Evidence retained'},'protection':{'check':f'{prefix}-evidence/protected-files-check-final.json','docker':f'{prefix}-evidence/docker-preservation-check-final.json','documents':f'{prefix}-evidence/document-and-diff-verification.json','seal':f'{prefix}-evidence/seal-before-browser-round4.json'},'limitations':['Selected synthetic-log and actual-writer scenarios are separate rounds and do not establish a complete integration acceptance','Moved-out personnel history has an authorized API but no dedicated management page entry','Full personnel and historical-tree aggregation remains unavailable; unknown ownership excluded and empty results are not zero-use proof','Actual writer transfer/organization-tree changes, all writer branches and completeness remain open','No real CNY, natural calendar boundaries, multi-instance or formal license acceptance']}
(root/(prefix+'.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
p=root/'docs/specs/litellm-mig09-scoped-history-development-20261102.md';s=p.read_text();start=s.index('当前结论：');end=s.index('\n\n## 1',start)
s=s[:start]+'当前结论：**开发已交付选定受权日志范围；本机定向后端、前端静态/构建、第三轮 5 项浏览器回归及第四轮实际 writer 正向场景分别通过；正式验收未执行。** 前两轮失败独立保留；第三、四轮源码与构建一致，但不是同轮完整新链验收。总状态由[实施计划](litellm-a04-implementation-plan.md)维护。[分轮报告](../../management/testing/results/litellm-mig09-scoped-history-20261102.json)及[证据目录](../../management/testing/results/litellm-mig09-scoped-history-20261102-evidence/)保留各轮。'+s[end:]
s=s.replace('第四轮实际 app-server writer → 原生 Team → Java 及部门管理员人员页面正在运行；与第三轮源码 1101 个、构建 66 个摘要完全一致，不能提前记通过。',f"第四轮实际 Desktop/app-server → 固定 LiteLLM writer → Java → 企业及部门管理员人员页面，同次选定 1 项通过。实际 writer 写入 {len(proof['writerRows'])} 条日志，未插入 SpendLogs；原直属 Team、企业、员工、Tag、部署、token/金额参考及管理范围匹配，管理员自身主部门不授予该员工权限，仅显式独立授权放行。与第三轮源码 1101 个、构建 66 个摘要完全一致，实际运行 JAR 也匹配封存；合成上游/价格和模拟许可不证明真实 CNY 或正式授权。")
s=s[:s.index('## 3 尚未验收及下一步')]+'''## 3 尚未验收及下一步

移出员工的专门历史页面入口、完整人员聚合及全部真实历史仍未完成。本批两次业务调岗/祖先 Tag 排除来自明确合成日志场景；实际 writer 场景另轮核对当前原直属 Team 与当前授权，不能拼接为真实调岗历史 writer 已全部通过。完整性、真实 CNY、自然日界、多实例和正式许可均未验收，MIG-09 整包和完整新链保持开放。

下一步先补移出员工的受权历史查询页面入口，复用本批独立 API 和现有授权服务；再按可靠来源补实际调岗/组织树历史场景及完整人员聚合，来源不足继续明确缺失，不另建账本或采集链。

## 4 差异、封存与工作区

最终核对原有 9677 个文件无缺失，本批仅修改 17 个已有源码/测试/现行文档并新增 2 个测试、记录和证据；原暂存条目及暂存差异保持一致，无提交、重置或清理。已应用 SQL、历史证据、Desktop、预算/JSON 相关保护及禁改 app-server 保持；构建、源码、增量前后副本和差异单独封存。索引核对助手初次误把暂存条目输出当作物理索引，断言失败已记录，修正比较方式后通过，未恢复或改写索引。

四轮资源清理各自记录，最终 Docker 原有 28 个容器及其中 8 个运行的身份/镜像/状态保持，本批标签无残留。文档及本地链接/锚点、差异、暂存、源码/构建和资源保护检查见证据目录；分轮测试结果不合并冒充正式验收。
'''
p.write_text(s)
p=root/'docs/specs/litellm-native-current-scope.md';s=p.read_text().replace('受权直属部门历史日志增量接线及验证','受权直属部门历史日志选定增量交付及本机分轮通过',1).replace('本机验证正在按轮完成，正式验收未执行；完整状态以实施计划为准。','本机后端/前端检查、第三轮 5 项页面回归及第四轮实际 writer/受权查询分别通过，正式验收未执行；完整状态以实施计划为准。',1);p.write_text(s)
p=root/'docs/specs/litellm-a04-implementation-plan.md';s=p.read_text();s=s.replace('当前结论：代码已分批接通，新链整体及正式验收未完成。前批[金额兼容增量]','当前结论：代码已分批接通，新链整体及正式验收未完成。最新[受权历史增量](litellm-mig09-scoped-history-development-20261102.md)已交付直属部门日志子集，第三轮 5 项浏览器回归及第四轮实际 writer/受权查询分别通过；完整人员聚合、移出员工页面和全部历史仍开放。前批[金额兼容增量]',1)
old='**开发已接线；本机分轮验收进行中；正式未验。** 第一轮新增场景失败、四项既有回归通过；第二轮确认 HTTP 200/22 条，但页面仍丢弃部门管理员响应，现已修正日志组件的角色检查并重新构建。全部失败保留，最终结论见'
new='**开发已交付选定范围；本机 17 项单元、25 项 PG、应用/测试类型及 lint/生产构建通过，第三轮 5 项浏览器回归、第四轮实际 app-server writer → 原生 API → Java → 部门管理员人员页面分别同次通过；正式未验。** 前两轮失败保留；第二轮 HTTP 200/22 条仍被页面角色检查丢弃，修正日志组件并重建后复验。第三轮为明确合成日志/映射，第四轮为实际 writer 与合成上游/价格和模拟许可，二者不拼成完整历史验收。全部分轮结果见'
assert old in s;s=s.replace(old,new);p.write_text(s)
print({'rounds':[{'round':v['round'],**v['counts']} for v in rounds],'writerRows':len(proof['writerRows']),'frontendChecks':len(frontend)})

from pathlib import Path
import json,xml.etree.ElementTree as ET
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig10-writer-csv-20261102-evidence'
rounds=[]
for p in sorted(out.glob('browser-round*-meta.json')):
 meta=json.loads(p.read_text());assert meta['state']=='FINISHED'
 number=int(p.name.split('-')[1].removeprefix('round'));junit=out/f'browser-round{number}-junit.xml';cases=ET.parse(junit).findall('.//testcase');failed=sum(c.find('failure') is not None or c.find('error') is not None for c in cases);skipped=sum(c.find('skipped') is not None for c in cases)
 rounds.append({'round':number,'metadata':f'{out.name}/{p.name}','junit':f'{out.name}/{junit.name}','tests':len(cases),'passed':len(cases)-failed-skipped,'failed':failed,'skipped':skipped,'exitCode':meta['exitCode'],'elapsedSeconds':meta['elapsedSeconds']})
assert len(rounds)==3 and all(r['exitCode']==1 and r['failed']==1 for r in rounds[:2]) and rounds[2]['exitCode']==0 and rounds[2]['passed']==1 and not rounds[2]['failed']
proofPath=next((out/'browser-round3').rglob('native-session-chain-proof.json'));chain=json.loads(proofPath.read_text());writer=chain['logWriter'];csv=writer['csv'];assert chain['positiveInferenceAccepted'] and writer['accepted'] and csv['accepted'] and csv['departmentManagerExportDenied']
assert len(csv['groups'])==2
for g in csv['groups']:assert g['nativeSha256']==g['javaSha256']==g['browserSha256'] and g['byteIdentical']
checks=[{'metadata':f'{out.name}/{p.name}',**json.loads(p.read_text())} for p in sorted(out.glob('test-*-meta.json'))]
assert all(c['exitCode']==0 for c in checks)
report={'date':'2026-11-02','package':'MIG-10','increment':'actual-writer-native-csv-download','development':'VERIFICATION_INCREMENT_DELIVERED','localAcceptance':'SELECTED_ACTUAL_WRITER_CSV_CHAIN_PASSED_SAME_ROUND','formalAcceptance':'NOT_EXECUTED','productionChanges':False,'testOnlyChanges':True,'frontendStaticChecks':checks,'applicationAndBackendTestsRerun':False,'reusedArtifacts':{'files':68,'jarSha256':'0711845d3bef53a500af59c6b6ba163df565b010bb885cdff38e36448b2d62aa','runtimeVerification':f'{out.name}/runtime-build-verification-round3.json'},'browserRounds':rounds,'selectedProof':str(proofPath.relative_to(root/'management/testing/results')),'actualWriter':{'writerRows':len(writer['writerRows']),'spendRowsInsertedByTest':writer['spendRowsInsertedByTest'],'csv':csv,'paidSupplierCalls':chain['paidSupplierCalls'],'syntheticCalls':chain['syntheticCalls'],'syntheticUpstream':writer['syntheticUpstream'],'syntheticPrice':writer['syntheticPrice'],'mockEnterpriseLicense':writer['mockEnterpriseLicense'],'desktopClientsClosed':chain['desktopClientsClosed'],'appServerProcessesExited':chain['appServerProcessesExited']},'preflightCorrection':{'browserExecuted':False,'reason':'Fixed export SQL groups native provider model, not model_group; test corrected before first actual round. Earlier seal retained.','evidence':f'{out.name}/preflight-source-review.json'},'personHistorySourceInspection':f'{out.name}/person-history-source-inspection.json','protection':{'historicalResultsModified':False,'appliedSqlModified':False,'desktopOrAppServerModified':False,'stagedEntriesModified':False,'workspaceCheck':f'{out.name}/protected-files-check-final.json','documentsAndDiff':f'{out.name}/document-and-diff-verification.json','dockerCheck':f'{out.name}/docker-preservation-check-final.json','manifest':f'{out.name}/final-manifest.json'},'limitations':['This is one selected positive actual writer/CSV path, not full implementation-package or full-chain acceptance.','Synthetic upstream/prices and mock enterprise license; no real-supplier CNY or currency reconciliation.','Native daily labels retained; no Shanghai daily boundary, natural-month or completeness claim.','Existing seeded CSV unsafe/capacity/stale-response checks remain separate previous evidence; no new claim for all native writer/error branches.','Complete personnel aggregation/historical attribution, multiple instances and formal license remain open.','Reused transfer snapshots do not accept all-session L07 synchronization, old-Team cleanup or post-transfer inference.']}
report['failureHistory']=[{'round':i,'analysis':f'{out.name}/browser-round{i}-failure-analysis.json','preserved':True} for i in [1,2]]
(root/'management/testing/results/litellm-mig10-writer-csv-20261102.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
p=root/'docs/specs/litellm-mig10-writer-csv-development-20261102.md'
s=p.read_text();old='验证代码已接入既有真实 Desktop/app-server 场景；前两轮浏览器失败、第三轮复验中，正式验收未执行。';assert old in s
s=s.replace(old,'验证增量已交付；前两轮浏览器失败保留，第三轮 1 项实际 writer/原生 CSV/Java/浏览器下载同次通过，正式验收未执行。')
old='第三轮复验中。';assert old in s
s=s.replace(old,f"第三轮 1 项通过（{rounds[2]['elapsedSeconds']} 秒）：{len(writer['writerRows'])} 条实际 writer 日志对应原生日聚合；daily、daily_with_models 两种分组的原生、Java、浏览器文件各自完整字节相同，次数及输入/输出 token 相符，部门管理员企业级导出 HTTP 403，无新持久导出/请求登记。合成请求 {chain['syntheticCalls']} 次、付费供应商调用 {chain['paidSupplierCalls']}。")
s+='\n最终核对 1105 个源码及 68 个构建文件与第三轮封存一致；原有 28 个容器（8 个运行）的身份、镜像和状态保持，三轮标签资源无残留。第三轮实际运行 Jar、固定镜像 ID 及已安装 CSV/writer 源码摘要均与封存和固定 checkout 一致。工作区保留、链接及差异检查见机器报告，不覆盖前批封存。\n';p.write_text(s)
replacements={
'docs/specs/litellm-native-current-scope.md': [('正在补齐原生日聚合经私有 HTTPS 入口、Java 公共接口及两种浏览器下载的同次字节核对；验证代码已接入，实际轮执行中，正式未验。','已完成选定实际 writer 日聚合经私有 HTTPS 入口、Java 公共接口及两种浏览器下载的同次字节核对；前两轮失败保留，第三轮 1 项通过，正式未验。')],
'docs/specs/litellm-a04-implementation-plan.md': [('实际 writer 后原生/Java/浏览器两种 CSV 同次核对正在执行','实际 writer 后原生/Java/浏览器两种 CSV 选定同次核对已通过'),('测试类型/lint通过，实际轮执行中；原生日标签、金额和完整性仍保持未核验','测试类型/lint通过，前两轮失败保留，第三轮 1 项实际 writer/CSV/Java/浏览器两种下载同次通过；原生日标签、金额和完整性仍保持未核验')],
'docs/specs/litellm-management-frontend-design.md': [('已补验证代码，当前实际轮执行中；','验证增量已交付，前两轮失败保留，第三轮 1 项实际 writer/CSV/Java/两种浏览器下载同次通过；')]
}
for name,changes in replacements.items():
 p=root/name;s=p.read_text()
 for old,new in changes:assert s.count(old)==1,(name,old);s=s.replace(old,new)
 p.write_text(s)
print({'browserPassed':1,'browserFailedRounds':2,'csvGroups':len(csv['groups']),'actualWriterRows':len(writer['writerRows']),'paidCalls':chain['paidSupplierCalls'],'reportAndCurrentDocumentsFinalized':True})

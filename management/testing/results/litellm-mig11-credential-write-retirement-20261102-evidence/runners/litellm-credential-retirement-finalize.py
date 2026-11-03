from pathlib import Path
import json,hashlib,shutil,xml.etree.ElementTree as ET

root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-credential-write-retirement-20261102'
out=root/'management/testing/results'/(stem+'-evidence');report=root/'management/testing/results'/(stem+'.json')
meta=json.loads((out/'backend-round1-meta.json').read_text());assert meta['state']=='FINISHED' and meta['exitCode']==0
proof=json.loads((out/'source-and-jar-proof.json').read_text());docker=json.loads((out/'docker-preservation-check.json').read_text());assert docker['preserved'] and not docker['newRemainingContainers']
checks={};cases={}
for kind in ['surefire-reports','failsafe-reports']:
    rows=[]
    for p in sorted((out/'backend-round1'/kind).glob('TEST-*.xml')):
        x=ET.parse(p).getroot();row={'name':x.get('name'),**{k:int(x.get(k,'0')) for k in ['tests','failures','errors','skipped']}}
        assert row['failures']==row['errors']==row['skipped']==0,row
        rows.append(row);cases[row['name']]=[c.get('name') for c in x.findall('testcase')]
    checks[kind]={'suites':rows,'tests':sum(x['tests'] for x in rows)}
assert checks['surefire-reports']['tests']==47 and checks['failsafe-reports']['tests']==54
(out/'executed-case-index.json').write_text(json.dumps(cases,ensure_ascii=False,indent=2)+'\n')
data={'scope':'MIG-11 production legacy credential replace/resubmit retirement; current direct native saves retained',
      'evidenceDate':'20261102','phases':{'development':'DELIVERED_FOR_LISTED_PRODUCTION_SERVICE_PATHS','localAcceptance':'SELECTED_UNIT_AND_POSTGRES_CHECKS_PASSED_IN_ONE_MAVEN_ROUND','formalAcceptance':'NOT_EXECUTED','overallMig11':'INCOMPLETE','overallIntegration':'INCOMPLETE'},
      'implementation':{'removedProductionLegacyMethods':['replace','resubmit','send','currentProvider','preview','validate','optional'],'productionDependencyCountBefore':9,'productionDependencyCountAfter':4,'currentSaveCurrentAndProviderGuardsUnchanged':True,'legacyPublicRoutes':'Previously closed after existing authentication; still 410','springHmacBeanAndPropertyInjectionRemoved':True,'historicalProofTypesAndProtocolRetained':True,'historicalSetupFixture':'src/test/java/org/dromara/web/enterprise/credential/HistoricalNativeProviderCredentialServiceFixture.java','unknownOriginalResultQueriesAndNecessaryCleanupRetained':True,'newApis':0,'newTables':0,'newMigrations':0,'newWorkers':0,'newModelClients':0,'desktopEdited':False,'protectedAppServerEdited':False},
      'checks':checks,'mavenRound1':meta,'sourceAndJarProof':proof,'dockerPreservation':docker,
      'limits':{'nativeApi':'Explicit synthetic HTTP/ACK/fault fixtures in selected Java checks','historicalCredentialIt':'32 historical SQL/protocol cases, including 1 explicitly named current production worker retirement case; no current secret-recovery claim','testCompilation':'All 212 test source files compiled; other historical suites not rerun','actualNativeAcceptanceOfNewJar':'NOT_EXECUTED','inferenceCalls':0,'paidCalls':0,'formalLicense':'NOT_VERIFIED','cny':'NOT_VERIFIED','multiInstance':'NOT_VERIFIED','deploymentCutover':'NOT_EXECUTED','actualOldWorkloadInventory':'NOT_VERIFIED','appliedSqlRewrite':False},
      'closure':'See final-closure-verification.json and SHA256SUMS.json under evidence directory'}
assert not report.exists();report.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
doc=root/'docs/specs/litellm-mig11-credential-write-retirement-development-20261102.md';assert not doc.exists()
doc.write_text('''# MIG-11 凭据旧写编排退出（2026-11-02）

当前结论：**本批生产凭据旧写编排已裁除，选定 47 项单元、54 项 PostgreSQL 检查及 JAR 核对在本批第 1 轮通过；正式验收未执行，MIG-11 整包仍未完成。** 接续 [MIG-05 直接保存](litellm-mig05-development-20261031.md)及[旧消费者退出](litellm-mig11-legacy-consumers-development-20261101.md)。[机器报告](../../management/testing/results/litellm-mig11-credential-write-retirement-20261102.json)与[原始证据](../../management/testing/results/litellm-mig11-credential-write-retirement-20261102-evidence/)记录本批边界，整包结论统一见[实施计划](litellm-a04-implementation-plan.md)。

## 开发交付

实际调用核对确认，公开凭据入口只使用 `save/current`；`replace/resubmit` 早已在原认证之后返回 410，生产中没有其他调用方。本批从 `NativeProviderCredentialService` 删除不可达的预登记、HMAC、影响预览、发送 claim 和同值重输编排，以及仅服务这些路径的辅助方法。构造依赖由 9 项收至 4 项，直接保存、查询、Provider 校验代码与本批基线逐字相同，继续使用既有权限、会话提交复核、短事务、Provider 并发锁、原生 API 和审计。

专用 `NativeSecretContentHmac` 不再作为 Spring 组件注册或注入配置。历史 Intent/Stamp/Input 类型、原生观察协议和测试所需 proof 工具仍保留；不能把这次去除配置依赖写成整类或所有历史证明已经删除。原命令和未知结果查询、已发送事实、必要原目标清理及当前手动删除保持。未新增接口、表、迁移、持久化状态、后台任务或模型客户端，未改 Desktop、原生策略、app-server 或已应用 SQL。

## 历史测试隔离

将旧新写/同值恢复构造移到明确命名的 `HistoricalNativeProviderCredentialServiceFixture`，仅位于 `src/test`，没有 Spring 注册，不进入应用 JAR。8 处历史 SQL/协议夹具调用改用它，4 处当前直接保存测试只调整构造依赖；移除单元中对已不再注入的空 mock 的无交互断言。历史测试继续核对原回执、权限、版本、秘密清理、并发和数据库约束，不表示当前生产还能发起秘密恢复。`currentWorkerTerminatesUnsentOriginalIntentWithoutSecretWaitOrNativeIo` 仍明确调用实际生产退出工作者。

## 本机验收

| 检查 | 本批事实 |
| --- | --- |
| 第 1 轮 Maven | 退出 0；编译 328 个生产、212 个测试源码，完成选定测试和生产打包。精确命令、耗时、原日志及本轮 XML 归档，未重复此前无关链路。 |
| 单元 47 项 | 直接保存 8、Controller 3、能力 3、历史 HMAC 工具 6、原生适配器 18、实际旧工作者退出 9；全部通过。适配器使用明确 HTTP/故障夹具。 |
| PostgreSQL 54 项 | 当前直接保存 6、当前手动删除/并发 16、历史凭据 SQL/协议 32；全部通过。后 32 项中包含上述 1 项实际退出工作者检查，不能把整组算作新链验收。 |
| 生产 JAR | 当前服务字节与编译类一致；没有 replace/resubmit 或 createApiKey/HMAC 编排依赖；历史测试夹具不在 JAR，查询/原意图仓库/退出工作者/手动删除类仍存在。HMAC 类无 Spring 组件和配置注入注解。 |
| 保全 | 源码、构建、暂存区、全部基线文件、历史证据及文档链接/差异核对随最终证据封存。原有 28 个容器、其中 8 个运行实例身份、镜像、状态及端口保持，本批无新增容器残留。 |

本批没有失败测试轮次，没有推理或付费调用；旧批次的失败和通过范围不改写。没有修改桌面或前端应用，因此未重复对应基线。新 JAR 未重新执行实际 LiteLLM/Java/Desktop 同次场景，不把此前 JAR 的通过结果借给本批。

## 正式验收、阻碍与下一步

正式未执行。当前直接保存、明确覆盖及现状查询继续可用，旧登记/同值恢复继续关闭；本批没有新增用户操作。实际部署切换、旧任务/Key/清理存量、其他旧内部消费者和 SQL 依赖退出仍待核对。正式许可、真实 CNY、多实例和完整新链仍未验证。后续按依赖推进这些剩余项；没有发现需要改变已确认业务规则的阻碍。
''')

plan=root/'docs/specs/litellm-a04-implementation-plan.md';text=plan.read_text();old='旧 HMAC/配置消费者尚未全退出';new='凭据旧新写编排及 Spring HMAC 依赖已裁除，见[退出增量](litellm-mig11-credential-write-retirement-development-20261102.md)；其他旧配置消费者仍待退出';assert text.count(old)==1;text=text.replace(old,new)
lines=text.splitlines();line=next(x for x in lines if x.startswith('| MIG-11 '));old='其他旧组件';assert old in line;line2=line.replace(old,'[凭据旧写编排](litellm-mig11-credential-write-retirement-development-20261102.md)及专用 HMAC 注入已裁除，历史查询/UNKNOWN/清理保留；'+old,1);text=text.replace(line,line2)
text+='\n2026-11-02 MIG-11 凭据旧写增量：生产 `NativeProviderCredentialService` 删除不可达 replace/resubmit/发送编排，构造依赖 9→4；当前直接保存/查询及保护逐字保持，专用 HMAC 不再注册为 Spring 组件。历史构造仅留在测试夹具，JAR 不含夹具；第 1 轮选定 47 单元、54 PG 通过。实际新 JAR 原生整链、部署切换、存量及其他依赖仍待验，正式未执行，见[本批记录](litellm-mig11-credential-write-retirement-development-20261102.md)。\n';plan.write_text(text)
scope=root/'docs/specs/litellm-native-current-scope.md';text=scope.read_text();text+='\n2026-11-02 MIG-11 凭据旧写退出：已裁除生产预登记/同值恢复发送编排及 Spring HMAC 配置依赖，当前直接保存/现状查询不变；历史类型、原未知结果核对和必要清理保留。旧构造移至不打包的明确测试夹具，第 1 轮选定 47 单元、54 PG 通过；新 JAR 实际原生整链和正式未验，部署/存量及其他旧依赖仍开放，见[本批三阶段记录](litellm-mig11-credential-write-retirement-development-20261102.md)。\n';scope.write_text(text)
exit_plan=root/'docs/specs/litellm-legacy-exit-plan-20261030.md';text=exit_plan.read_text();old='MIG-05 直接保存/覆盖，退出专用恢复/API/UI/后台分支及无其他用途 HMAC；更新能力展示；MIG-08 的 deleteReady 已接本机适配配置，不作为删除成功证明';new='MIG-05 已接直接保存/覆盖及旧公开写入口关闭；2026-11-02 [生产旧写编排](litellm-mig11-credential-write-retirement-development-20261102.md)及专用 Spring HMAC 配置依赖已裁除，历史构造仅在测试中；历史类型/观察协议仍保留。能力展示不再依赖 HMAC；MIG-08 的 deleteReady 仅表示适配配置，不证明删除成功';assert text.count(old)==1;exit_plan.write_text(text.replace(old,new))
(out/'runners').mkdir(exist_ok=True);shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps({'unit':47,'postgres':54,'docsCreatedAndUpdated':4,'formalAcceptance':False}))

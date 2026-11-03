from pathlib import Path
import json,xml.etree.ElementTree as ET,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-model-write-retirement-20261102';out=root/'management/testing/results'/(stem+'-evidence')
metas={str(i):json.loads((out/f'backend-round{i}-meta.json').read_text()) for i in [1,2,3]}
assert all(m['state']=='FINISHED' for m in metas.values());assert [metas[str(i)]['exitCode'] for i in [1,2,3]]==[1,1,0]
proof=json.loads((out/'source-and-jar-proof.json').read_text());docker=json.loads((out/'docker-preservation-check.json').read_text());assert docker['preserved'] and not docker['newRemainingContainers']
checks={};index={}
for round_no,kinds in [(2,['surefire-reports','failsafe-reports']),(3,['failsafe-reports'])]:
    checks[str(round_no)]={};index[str(round_no)]={}
    for kind in kinds:
        rows=[]
        for p in sorted((out/f'backend-round{round_no}'/kind).glob('TEST-*.xml')):
            x=ET.parse(p).getroot();row={'name':x.get('name'),**{k:int(x.get(k,'0')) for k in ['tests','failures','errors','skipped']}};rows.append(row);index[str(round_no)][row['name']]=[c.get('name') for c in x.findall('testcase')]
        checks[str(round_no)][kind]={'suites':rows,**{k:sum(x[k] for x in rows) for k in ['tests','failures','errors','skipped']}}
units=checks['2']['surefire-reports'];assert units['tests']==26 and units['failures']==units['errors']==units['skipped']==0
rows=checks['2']['failsafe-reports']['suites'];counts={x['name'].rsplit('.',1)[-1]:x['tests'] for x in rows};assert set(counts)=={'NativeModelMappingIT','NativeModelConfigurationIT','NativeModelRegistrationIT','NativeModelActivationIT','NativeManagementPublicHttpIT'}
pg=0
for r in rows:
    if r['name'].endswith('.NativeManagementPublicHttpIT'):assert r['tests']==r['failures']==1 and r['errors']==r['skipped']==0
    else:assert r['failures']==r['errors']==r['skipped']==0;pg+=r['tests']
http=checks['3']['failsafe-reports'];assert len(http['suites'])==http['tests']==1 and http['suites'][0]['name'].endswith('.NativeManagementPublicHttpIT') and http['failures']==http['errors']==http['skipped']==0
worker=[{'suite':s,'case':n} for s,names in index['2'].items() for n in names if n.startswith('currentWorker')];assert worker
(out/'executed-case-index.json').write_text(json.dumps(index,ensure_ascii=False,indent=2)+'\n')
plan=root/'docs/specs/litellm-a04-implementation-plan.md';scope=root/'docs/specs/litellm-native-current-scope.md';exit_plan=root/'docs/specs/litellm-legacy-exit-plan-20261030.md'
plan_text=plan.read_text();exit_text=exit_plan.read_text();anchor='其他旧组件、部署配置和 SQL 依赖尚未全部退出';assert plan_text.count(anchor)==1
old1='MIG-05/06 关联改原生凭据 ID；价格更新不强制新 deployment；解除只服务冻结/采用证明的门禁';assert exit_text.count(old1)==1
old2='MIG-07 接当前部署基础 /health，拆延期报告和秘密采用证明强依赖；费用独立';assert exit_text.count(old2)==1
doc=root/'docs/specs/litellm-mig11-model-write-retirement-development-20261102.md';report=root/'management/testing/results'/(stem+'.json');assert not doc.exists() and not report.exists()
data={'scope':'MIG-11 native historical mapping/price/register/report-activation producer retirement; current mapping/configuration/control and historical results retained','evidenceDate':'20261102','phases':{'development':'DELIVERED_FOR_LISTED_MODEL_PRODUCERS','localAcceptance':'ROUND_2_UNIT_POSTGRES_PASSED; PUBLIC_HTTP_FAILED_PARAMETER_GATE; ROUND_3_ONLY_PUBLIC_HTTP_PASSED','formalAcceptance':'NOT_EXECUTED','overallMig11':'INCOMPLETE','overallIntegration':'INCOMPLETE'},'implementation':{'catalogDependenciesBefore':9,'catalogDependenciesAfter':7,'removedProductionCatalogMethods':['addRevision','addPrice','costFields','credential','sources'],'historicalActivationAndRegistrationServices':'Request record types retained at original paths; no Spring registration, dependencies or producer methods','historicalActivationController':'Existing administrator checks then 410 LEGACY_MODEL_ACTIVATION_RETIRED; does not decode into commands','historicalFixtures':['HistoricalNativeModelCatalogFixture','HistoricalNativeModelRegistrationServiceFixture','HistoricalNativeModelActivationServiceFixture'],'retained':'Current mapping/configuration/health/qualification/explicit activation, historical reads and original UNKNOWN/cleanup','newApis':0,'newTables':0,'newMigrations':0,'newWorkers':0,'newModelClients':0},'checksByRound':checks,'rounds':metas,'failures':{'1':'Production compile failed after mistakenly removing Instant import still used by history reads; no selected tests executed','2':'26 unit and 207 PG passed; public HTTP failed missing explicit expected-image-id argument before business assertions; failure retained','3':'Only public HTTP retried with fixed expected image ID, no source or assertion change'},'currentWorkerCases':worker,'sourceAndJarProof':proof,'nativeImage':json.loads((out/'native-image-before-http.json').read_text()),'nativePublicHttpRuntimeByRound':{str(i):json.loads((out/f'native-public-http-runtime-round{i}.json').read_text()) for i in [2,3]},'dockerPreservation':docker,'dockerCheckCorrection':json.loads((out/'docker-comparison-correction.json').read_text()),'limits':{'historicalSuites':'Registration/activation suites use explicit historical construction and HTTP fixtures; currentWorker cases explicitly use actual production retirement handlers','publicHttp':'Actual Spring test application from compiled classes, fixed LiteLLM HTTPS, PG/Redis; no license mock, inference or supplier calls','newJarBooted':False,'jarRelation':'Relevant compiled production class bytes match packaged JAR','formalLicense':'Unlicensed rejection only; valid formal license not verified','cny':'NOT_VERIFIED','multiInstance':'NOT_VERIFIED','desktopSameRun':'NOT_EXECUTED','deploymentCutover':'NOT_EXECUTED','actualOldWorkloadInventory':'NOT_VERIFIED','paidCalls':0,'appliedSqlRewrite':False},'closure':'final-closure-verification.json and SHA256SUMS.json under evidence directory'}
report.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
current=counts['NativeModelMappingIT']+counts['NativeModelConfigurationIT'];historical=counts['NativeModelRegistrationIT']+counts['NativeModelActivationIT']
doc.write_text(f'''# MIG-11 模型旧写生产者退出（2026-11-02）

当前结论：**本批旧候选/价格登记、模型注册和历史报告激活/回退编排已退出生产；本机检查分轮通过，正式验收未执行，MIG-11 整包仍未完成。** 第一轮编译失败、第二轮公共 HTTP 参数门禁失败均保留；不存在一次选定全链全绿结论。接续[旧消费者退出](litellm-mig11-legacy-consumers-development-20261101.md)和[凭据旧写退出](litellm-mig11-credential-write-retirement-development-20261102.md)。[机器报告](../../management/testing/results/litellm-mig11-model-write-retirement-20261102.json)、[原始证据](../../management/testing/results/litellm-mig11-model-write-retirement-20261102-evidence/)记录本批范围，整包状态统一见[实施计划](litellm-a04-implementation-plan.md)。

## 开发交付

调用核对确认，旧映射/价格公开 POST 已关闭，报告激活/回退由现有认证过滤器关闭；剩余旧生产调用链来自目录中的旧 addPrice 到注册服务，及已被门禁拦截的报告 Controller 到旧激活服务。本批从 `NativeModelCatalogService` 裁除旧 addRevision/addPrice 及仅用于旧写的价格依据、凭据来源和字段辅助逻辑，解除注册和凭据引用写入依赖，构造参数由 9 项减至 7 项。当前映射保存/查询、历史版本/价格及原采用事实读取、权限和并发校验块与本批基线逐字保持。

原 `NativeModelActivationService`、`NativeModelRegistrationService` 文件仅保留历史 Request 结构和私有构造器，不再注册为 Spring 服务，没有依赖或激活/回退/注册/接受命令方法。保留原合同位置便于解释旧载荷及历史引用，不代表仍有生产写能力。报告 Controller 在原管理员身份校验后明确返回既有 `410 / LEGACY_MODEL_ACTIVATION_RETIRED`，不解析请求为旧命令、不获取原生发送身份；缺少合同、无效查询和未授权仍受原边界约束。

未改当前原生模型/价格配置、基础检查、资格或明确启停规则，没有新增接口、持久化状态、表、迁移、任务或模型客户端。原成功回执、已发送 UNKNOWN 核对、不可变来源与必要清理组件保留，Desktop、Hook 和已应用 SQL 不变。

## 历史构造隔离

旧写事实改由三个 `HistoricalNativeModel*Fixture` 在测试中构造，没有 Spring 注册，不进入应用 JAR。历史目录夹具只包含旧写及其原辅助逻辑；当前保存和正式历史读取仍使用实际目录服务。旧注册/激活测试继续核对原 SQL、回执、权限、版本和并发；其中 {len(worker)} 项 `currentWorker*` 用例显式调用实际生产退出工作者，不能把历史夹具的恢复/创建行为计作当前新链通过。原 Controller 的旧 202 断言改为当前明确关闭和身份/查询边界检查，没有删除历史 SQL 覆盖。

## 本机验收

| 轮次/检查 | 实际结果及限制 |
| --- | --- |
| 第一轮 | 退出 1，生产编译发现误删历史读取所需 `Instant` 导入；保存失败源码和日志，未进入选定测试。只恢复导入，没有更改历史读取规则。 |
| 第二轮单元 | 26 项通过，包含报告 Controller 关闭/身份检查、现行配置/资格/启用 Controller、原认证过滤器及实际旧工作者退出检查。 |
| 第二轮当前 PG | 映射 {counts['NativeModelMappingIT']}、配置 {counts['NativeModelConfigurationIT']}，共 {current} 项通过；原生 HTTP 使用明确响应/故障夹具。 |
| 第二轮历史 PG | 注册 {counts['NativeModelRegistrationIT']}、报告激活 {counts['NativeModelActivationIT']}，共 {historical} 项通过；主要证明历史 SQL/协议保留，不作为新链许可或完整推理验收。 |
| 第二轮公共 HTTP | 1 项失败，遗漏测试强制要求的显式预期镜像 ID，在业务断言前停止；已只读捕获实际镜像 ID 与固定值一致，仍保留失败，不改为通过。 |
| 第三轮公共 HTTP | 只补测试启动参数，1 项通过，不重复无关单元/PG，也未修改源码或断言。实际 Spring 全应用、PG/Redis、固定 LiteLLM HTTPS 核对凭据直接覆盖、当前映射、主体原结果恢复和公开认证/旧入口边界；许可只验证未授权拒绝，没有获得有效企业许可通过结论。 |
| JAR/源码 | 相关生产类字节与 JAR 一致；目录不含旧登记方法或注册依赖，两个旧服务仅有历史载荷类型，无 Spring 注册；三个历史夹具未打包，当前配置/启用、历史仓库和退出工作者仍在。第二、三轮 Java 源码摘要与最终源码一致。Spring 测试从编译类启动，没有单独启动封装 JAR。 |
| 保全 | 原有 28 个容器、其中 8 个运行实例保持身份/镜像/状态/配置端口，无本批新增容器残留。首次检查误比配置端口和运行时端口造成失败，原输出及修正保留，最终按相同字段核对。全部基线文件、暂存区、历史证据、SQL、Desktop/Hook 及文档链接/差异随最终证据封存。 |

第二轮单元及 {pg} 项 PG 在同一次 Maven 执行通过，公共 HTTP 在第三轮单独通过；不拼成一次整链成功。没有供应商或付费调用。未改前端或 Desktop，因此未重复其无关基线；前批各轮失败和通过范围保持。

## 正式验收与剩余

正式未执行，本批未切换部署或核实真实旧任务/Key/清理存量。管理员继续使用当前映射、配置、基础检查及显式启用，旧候选登记和报告激活继续关闭；没有新增用户操作。完整 Desktop 同次链、真实人民币收费、有效企业许可和多实例仍未由本批证明。其他旧内部生产者、部署配置与 SQL 依赖退出条件继续按实施计划核对，本批不宣告全部旧链退出。没有发现需要改变已确认业务规则的冲突。
''')
plan_text=plan_text.replace(anchor,'[模型旧写生产者](litellm-mig11-model-write-retirement-development-20261102.md)已裁除，当前配置/控制及历史读取保留；'+anchor)
plan_text+='\n2026-11-02 MIG-11 模型旧写增量：旧候选/价格、注册及报告激活编排退出生产，目录构造依赖 9→7，原服务仅留历史请求结构；Controller 保留认证后明确 410。首轮误删导入编译失败，第二轮 26 单元、207 PG 通过但公共 HTTP 因缺预期镜像 ID 参数失败；补参数后第三轮仅公共 HTTP 1 项通过，源码/断言未变，不合并为一次全绿。正式、部署存量及其他旧依赖仍待验，见[本批三阶段记录](litellm-mig11-model-write-retirement-development-20261102.md)。\n';plan.write_text(plan_text)
scope.write_text(scope.read_text()+'\n2026-11-02 MIG-11 模型旧写增量：已裁除旧候选/价格登记、模型注册及报告激活/回退生产编排，当前映射/配置/启停和历史原结果保持，旧构造仅在不打包的测试夹具。第一轮编译失败、第二轮公共 HTTP 参数门禁失败保留；第二轮 26 单元、207 PG 通过，第三轮仅公共 HTTP 1 项通过。不能据此确认 Desktop 整链、正式许可、真实 CNY、多实例或部署存量退出。详见[本批记录](litellm-mig11-model-write-retirement-development-20261102.md)，整包继续开放。\n')
exit_text=exit_text.replace(old1,old1+'；2026-11-02 [旧候选/价格及注册生产者](litellm-mig11-model-write-retirement-development-20261102.md)已裁除，当前映射和历史读取保持')
exit_text=exit_text.replace(old2,old2+'；2026-11-02 [报告激活/回退旧编排](litellm-mig11-model-write-retirement-development-20261102.md)已裁除，仅留历史请求结构，当前配置启用独立保留');exit_plan.write_text(exit_text)
(out/'runners').mkdir(exist_ok=True);shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps({'round2UnitPassed':26,'round2PgPassed':pg,'round2PublicHttpFailed':1,'round3PublicHttpPassed':1,'currentWorkerCases':len(worker),'formalAcceptance':False}))

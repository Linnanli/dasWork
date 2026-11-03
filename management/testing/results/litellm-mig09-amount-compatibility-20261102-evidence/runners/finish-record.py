from pathlib import Path
import json, hashlib, subprocess, shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');audit=Path('/tmp/litellm-amount-20261102-523m3cuy');e='litellm-mig09-amount-compatibility-20261102-evidence';out=root/'management/testing/results'/e
meta=json.loads((out/'browser-round3-meta.json').read_text());assert meta['state']=='FINISHED' and meta['exitCode']==0
files=list((out/'browser-round3').rglob('actual-native-daily-writer-proof.json'));assert len(files)==1
proof=json.loads(files[0].read_text());assert proof['accepted'] and proof['amountDisplay']['tooltipVerified']
assert proof['amountDisplay']=={'displayed':'0.0000606','original':'0.000060599999999999996','tooltipVerified':True}
assert proof['overview']['nativeReference']['state']=='OBSERVED'
assert proof['department']['state']=='OBSERVED'
assert [proof['logs'][k]['total'] for k in ['before','after','all']]==[2,1,3]
assert proof['spendRowsInsertedByTest']==0 and proof['dailyRowsInsertedByTest']==0 and proof['countersWrittenByTest']==0 and proof['paidSupplierCalls']==0
assert proof['fixedNativeSourceHashes']
seal=json.loads((out/'seal-before-browser-round3.json').read_text());changed={}
for scope in ['sources','artifacts']:
 changed[scope]=[n for n,v in seal[scope].items() if not (root/n).is_file() or hashlib.sha256((root/n).read_bytes()).hexdigest()!=v]
assert not any(changed.values()),changed
(out/'seal-final-verification.json').write_text(json.dumps({'against':'seal-before-browser-round3.json','sourceFiles':len(seal['sources']),'artifacts':len(seal['artifacts']),'changedOrMissing':changed,'match':True},indent=2)+'\n')
for n in range(1,4):
 baseline=[json.loads(line) for line in (out/f'round{n}-docker-before.jsonl').read_text().splitlines() if line];assert sum(row['State']=='running' for row in baseline)==8
 p=json.loads((out/f'round{n}-docker-preservation-check.json').read_text());assert p['baselineIdentityImageAndStateUnchanged'] and p['beforeCount']==p['afterCount']==28 and not any(p['ownedResourcesRemaining'].values())
counts=json.loads((out/'backend-report-counts.json').read_text())
def totals(name):
 rows=counts[name]['selectedReports'];return {k:sum(int(r[k]) for r in rows) for k in ['tests','failures','errors','skipped']}
assert totals('backend-round2/surefire-reports')==dict(tests=37,failures=0,errors=0,skipped=0)
assert totals('backend-round2/failsafe-reports')==dict(tests=22,failures=0,errors=0,skipped=0)
for name in ['backend-round2','frontend-unit-round3','frontend-test-types-round4','frontend-test-lint-round4','frontend-app-types-round4','frontend-app-lint-round4','frontend-build-round4','fixture-types-round3','fixture-lint-round3']:
 assert json.loads((out/(name+'-meta.json')).read_text())['exitCode']==0
rel=lambda p:str(p.relative_to(root/'management/testing'))
report={'date':'2026-11-02','package':'MIG-09','scope':'Native read-only monetary decimal compatibility and uniform display','stages':{'development':'DELIVERED','localAcceptance':'SELECTED_SAME_BUILD_ROUND3_PASS','formalAcceptance':'NOT_RUN'},'businessContract':{'nativeInputSignificantDigits':38,'nativeScaleMin':-308,'nativeScaleMax':324,'nativeIntegerDigitsMax':309,'sumIntegerDigitsMax':313,'frontendFractionalPlaces':8,'rounding':'HALF_UP','positiveBelowDisplayUnit':'<0.00000001','budgetWritesChanged':False,'newPersistence':False,'nativeCsvChanged':False},'checks':{'backendRound1':{**totals('backend-unit-round1'),'result':'FAIL_SANDBOX','metadata':rel(out/'backend-unit-round1-meta.json')},'backendRound2':{'unit':totals('backend-round2/surefire-reports'),'postgresql':totals('backend-round2/failsafe-reports'),'metadata':rel(out/'backend-round2-meta.json'),'countScope':'Only selected 5 unit and 2 integration classes; stale archived XML is explicitly excluded in backend-report-counts.json'},'frontendLatest':{'unitTests':33,'unitMetadata':rel(out/'frontend-unit-round3-meta.json'),'checksRound4':['test types','test lint','app types','app lint','production build'],'latestFixtureChecks':'round3','earlierFailuresRetained':['pnpm test:typecheck hung and was terminated','NodeNext test type import TS2835','application build unresolved runtime .js import']},'browserRounds':[]},'actualRound3':{'proof':rel(files[0]),'checkpoints':proof['checkpoints'],'original':proof['amountDisplay']['original'],'displayed':proof['amountDisplay']['displayed'],'tooltipVerified':True,'nativeOrganizationRaw':proof['nativeApi']['organization']['metadata']['total_spend_decimal'],'nativeDepartmentRaw':proof['nativeApi']['department']['metadata']['total_spend_decimal'],'javaOrganizationRaw':proof['overview']['nativeReference']['totals']['rawSpend'],'javaDepartmentRaw':proof['department']['nativeReference']['totals']['rawSpend'],'nativeOrganizationDateLabels':[d['nativeDate'] for d in proof['overview']['nativeReference']['days']],'shanghaiLogRows':[2,1],'paidSupplierCalls':0,'insertedSpendRows':0,'insertedDailyRows':0,'testWrittenCounters':0,'syntheticUpstream':True,'syntheticPrice':True,'mockEnterpriseLicense':True,'naturalCalendarWait':False,'fixedNativeSourceHashes':proof['fixedNativeSourceHashes']},'preservation':{'sourceSeal':rel(out/'seal-before-browser-round3.json'),'finalSealVerification':rel(out/'seal-final-verification.json'),'sourceFiles':1099,'artifacts':66,'jarClassComparisons':5,'containersEachRound':28,'runningBaselineContainers':8,'ownedResourcesRemaining':[],'workspaceCheck':rel(out/'workspace-preservation-check.json'),'appServerCheck':rel(out/'app-server-gitlink-check.json')},'notValidated':['Formal license and production deployment','Real currency/CNY and exact upstream monetary accounting','Shanghai organization daily aggregation','Full writer branches, all entry points and complete historical authorization','Natural month rollover, automatic scheduling and multiple instances','New actual native CSV export end-to-end; existing raw Blob unit regression only'],'priorFailures':'All 8 prior daily-writer rounds and current failed rounds remain unchanged; no cross-round whole-chain claim'}
reasons={1:'Isolated environment operation timeout before scenario checkpoints; exact operation/root cause not proven',2:'Date-detail locator repeated region scoping; native raw amount, display and tooltip passed before later failure',3:'Selected actual same-build scenario passed after fixture-only reset ordering and locator correction'}
for n in range(1,4):
 m=json.loads((out/f'browser-round{n}-meta.json').read_text());assert m['state']=='FINISHED'
 report['checks']['browserRounds'].append({'round':n,'exitCode':m['exitCode'],'elapsedSeconds':m['elapsedSeconds'],'outcome':reasons[n],'metadata':rel(out/f'browser-round{n}-meta.json'),'log':rel(out/f'browser-round{n}.log'),'junit':rel(out/f'browser-round{n}-junit.xml'),'dockerPreservation':rel(out/f'round{n}-docker-preservation-check.json')})
reportPath=root/'management/testing/results/litellm-mig09-amount-compatibility-20261102.json';assert not reportPath.exists();reportPath.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
doc=root/'docs/specs/litellm-mig09-amount-compatibility-development-20261102.md';assert not doc.exists()
text='''# MIG-09 原生金额兼容与统一展示开发记录

日期：2026-11-02。接续已确认的金额设计及前批每日 writer 停点，不重跑 MIG-01，不改写历史轮次。

当前结论：**开发已交付；选定本机实际链路第三轮通过；正式验收未执行。** 新链整体及 MIG-09 整包未完成。总状态由[实施计划](litellm-a04-implementation-plan.md)维护；[分轮报告](../../management/testing/results/litellm-mig09-amount-compatibility-20261102.json)与[原始证据目录](../../management/testing/results/litellm-mig09-amount-compatibility-20261102-evidence/)保留成功、失败和封存结果。

## 1 交付及验收范围

按[T01 只读金额合同](litellm-a04-t01-contract-checklist.md#native-statistics-amount)及[管理端展示合同](litellm-management-frontend-design.md#native-statistics-amount-display)，修正合法原生金额被固定 18 位小数校验拒绝、概览退为 UNKNOWN 的问题。验收要求 Java 保留原生十进制值，前端统一展示，排序、合计及均值使用未舍入值；预算写入、权限和版本保护保持。

前批[每日 writer/私有统计入口](litellm-mig09-day-boundary-development-20261102.md)的八轮失败继续有效。本批使用原固定镜像及三个既有 GET 入口，没有新增 API、数据库表、后台任务、模型客户端或统计金额落库。统计展示与预算写入仍由各自既有权威层负责，不建第二套计费账本。

## 2 实现

- Java 组织、部门和日志读取复用 `NativeProtocolJson` 的直接 `BigDecimal` 解析，不经 double/float 中转。金额展开为未舍入十进制字符串，既有必要加总使用 BigDecimal；不重算原生费用、不换币、不把浮点尾数视为精确结算证明。
- 新增局部 `NativeUsageAmount`：只接收 JSON 数字，拒绝负数及无效类型；原生输入最多 38 位有效数字、解析后数字文本 128 字符、scale -308 至 324、整数位 309，检查后再展开。最多 10000 条记录的既有精确合计允许超过输入 38 位有效数字，上界为 313 位整数及 324 位小数。整数、范围、实体、分页和权限检查保留；不新增原生浮点总计与分项的金额精确相等要求。
- 前端共用金额工具和原值提示组件，覆盖概览、部门、日志、原生分组与部署分组及图表提示。最多 8 位小数 HALF_UP，去掉无意义尾零；0 显示 0，`0 < x < 0.00000001` 优先显示 `<0.00000001`，未知保持未知。均值从未舍入总额和次数计算后只在最后展示时舍入；次数零仍不适用。
- 金额排序及已有加总核对使用有界 BigInt 十进制尺度；图形几何近似 Number 保留。原生金额原值通过“原生返回值”提示查看；不把前端显示字符串用于下一次合计、比较、预算或导出。
- 原生 CSV 生产代码及原文透传保持；复用已有 Blob 原文回归，本批未增加实际 CSV 导出联验。预算输入精度、调额回执/回读/并发保护、全局 JSON、原生价格和镜像版本保持。既有预算写入基线/回执和诊断必要持久化不受本批影响。

新增复杂度限于一个局部 Java 数值边界工具、一个前端金额工具及共享显示组件；复用已有 JSON 解析、GET、聚合及组件，替换各处固定小数限制和分散展示，没有新增跨层合同或持久化状态。

## 3 本机验证与失败保留

| 范围 | 本批结果 | 证据及解释 |
| --- | --- | --- |
| 后端首轮 | 37 项中 6 通过、31 ERROR；失败保留 | 套接字/Mockito 沙箱限制；[日志](../../management/testing/results/litellm-mig09-amount-compatibility-20261102-evidence/backend-unit-round1.log) |
| 后端第二轮 | 37 项单元及 22 项 PostgreSQL 集成通过 | 有限 JSON、科学计数/21 位尾数、最小/最大原生浮点、越界、不同尺度精确合计、日志字段局部未知及既有查询保护；[日志](../../management/testing/results/litellm-mig09-amount-compatibility-20261102-evidence/backend-round2.log)、[精确选类计数](../../management/testing/results/litellm-mig09-amount-compatibility-20261102-evidence/backend-report-counts.json) |
| 前端最终单元 | 33 项通过，重复轮次不累加 | [第三轮日志](../../management/testing/results/litellm-mig09-amount-compatibility-20261102-evidence/frontend-unit-round3.log)；涵盖金额、派生指标、部门/分组/日志及已有 CSV 原文保持 |
| 前端静态/构建 | 最终测试类型/lint、应用类型/lint、生产构建通过 | 第四轮日志及元数据；先前 pnpm 卡住被终止、NodeNext 测试类型问题及 `.js` 运行时导入导致构建失败均保留。改为直接本地二进制执行等效检查，运行时导入遵循项目惯例 |
| 实际浏览器第一轮 | 失败，未进入本场景检查点 | 独占环境操作超时；原工具未记录具体操作，根因未证明。仅调整日历测试夹具在清种子前停止自有 backend，之后启动并等待，不改变生产超时或实现 |
| 实际浏览器第二轮 | 失败，金额原值/显示/提示已通过，但后续日期行定位失败 | 错误快照已有上海 2/1 数据；定位器在行的相对 `has` 查询里重复带上明细区域。此轮整体仍记失败 |
| 实际浏览器第三轮 | 同一构建的选定 1 项通过 | 仅修正定位器；最新夹具类型/lint 通过。原始日志/JUnit、JSON、截图和封存见本批证据，未把第二轮局部通过拼接成第三轮 |

后端计数只含本次命令选择的 5 个单元类和 2 个集成类。归档时复制到的旧 target XML 明确列为排除项，不据其扩大本次通过数量。

## 4 第三轮实际观察与边界

同次执行真实 Electron/固定 Codex app-server、Java、固定 LiteLLM 镜像和 PostgreSQL/Redis；模型响应、价格及企业许可为隔离夹具，时钟为受控运行偏移。三次原生请求由 app-server 发出并由实际 writer 写入，测试未直接插入 SpendLogs、日统计或消费计数，付费供应商调用为 0。

实际组织 API 和 Java 同为 `0.000060599999999999996`；部门 API 和 Java 同为 `0.0000606`。两条原生查询可出现不同浮点尾数，逐条保留各自返回值，不强求跨查询金额精确相等。页面组织日行显示 `0.0000606`，悬浮显示完整原生值；单元另覆盖 HALF_UP 临界值和小额非零。

原生日表三次请求仍标记 `2026-11-30`；独立日志按开始时间换算上海日期为 11 月 30 日 2 条、12 月 1 日 1 条，Java 过滤与页面部署日期明细同次匹配。未改写原生日表日期，人民币费用保持未知、上海日趋势保持不可用。原 Key 身份/期限保持及预算月界/迟到 writer/调额的本轮选定检查见同轮预算 proof；不扩大为自然月、自动调度或全预算故障验收。

固定镜像 ID 为 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`。第三轮核对 5 个原生 writer/统计文件摘要与固定源码一致；1099 个源码文件和 66 个生产构建文件前后封存，5 个 Java 类与 Jar 包内逐字节匹配。三轮仅夹具调整，生产构建摘要一致。

## 5 工作区保留、未完成与下一步

本批开始的 9122 个常规文件及 Git index/暂存差异按摘要核对；原 SQL 78 个、旧结果 4043 个、Desktop 1968 个、预算/全局 JSON 67 个保持。`codex` 为子模块，另核对 Gitlink、HEAD 及受保护 app-server 路径状态，不将父仓文件计数当作子模块内容封存。无重置、清理、暂存或提交。

三轮结束后原有 28 个容器（原 8 个运行）的身份、镜像及状态保持，各轮自有标签的容器、网络、卷无残留。完整明细及最终链接/差异检查见分轮报告指向的保留核对。

用户现可查看本批已读取的合法原生尾数和统一展示；仍不能据这些参考值得到真实 CNY、上海组织日聚合或完整受权人员历史。正式许可、真实币种/计价来源、完整 writer 分支、自然月自动调度、多实例与整包验收继续开放。下一步先检查现有可靠历史权限来源及相关剩余合同，或在可用环境补独立未验路径，不用合成或文档更新替代正式条件。
'''
doc.write_text(text)
print(json.dumps({'record':str(doc.relative_to(root)),'report':str(reportPath.relative_to(root)),'actualElapsedSeconds':meta['elapsedSeconds'],'proof':str(files[0].relative_to(root))},ensure_ascii=False))

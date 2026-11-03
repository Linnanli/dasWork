from pathlib import Path
import json,xml.etree.ElementTree as ET,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-request-write-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence')
metas={str(i):json.loads((out/f'backend-round{i}-meta.json').read_text()) for i in [1,2,3]}
assert all(m['state']=='FINISHED' for m in metas.values());assert [metas[str(i)]['exitCode'] for i in [1,2,3]]==[1,0,0]
proof=json.loads((out/'source-and-jar-proof.json').read_text());docker=json.loads((out/'docker-preservation-check.json').read_text());assert docker['preserved'] and not docker['newRemainingContainers']
checks={};index={}
for round_no,kinds in [(2,['surefire-reports','failsafe-reports']),(3,['failsafe-reports'])]:
 checks[str(round_no)]={};index[str(round_no)]={}
 for kind in kinds:
  rows=[]
  for p in sorted((out/f'backend-round{round_no}'/kind).glob('TEST-*.xml')):
   x=ET.parse(p).getroot();row={'name':x.get('name'),**{k:int(x.get(k,'0')) for k in ['tests','failures','errors','skipped']}};row['passed']=row['tests']-row['failures']-row['errors']-row['skipped'];row['skippedCases']=[{'name':c.get('name'),'reason':c.find('skipped').get('message')} for c in x.findall('testcase') if c.find('skipped') is not None];rows.append(row);index[str(round_no)][row['name']]=[c.get('name') for c in x.findall('testcase')]
  assert rows
  checks[str(round_no)][kind]={'suites':rows,**{k:sum(x[k] for x in rows) for k in ['tests','passed','failures','errors','skipped']}}
  assert all(checks[str(round_no)][kind][k]==0 for k in ['failures','errors'])
units=checks['2']['surefire-reports'];assert units['tests']==33 and units['skipped']==0
rows=checks['2']['failsafe-reports']['suites'];counts={x['name'].rsplit('.',1)[-1]:x['tests'] for x in rows};assert set(counts)=={'NativeTurnActivationIT','NativeSessionKeyIT','NativeSessionAccessIT','NativeManagementPublicHttpIT'};assert counts['NativeManagementPublicHttpIT']==1
pg=sum(r['passed'] for r in rows if not r['name'].endswith('.NativeManagementPublicHttpIT'))
assert checks['2']['failsafe-reports']['skipped']==1
skipped=[v for r in rows for v in r['skippedCases']];assert len(skipped)==1 and skipped[0]['name']=='businessRegistrationPlannerObservation'
turn_passed=next(r['passed'] for r in rows if r['name'].endswith('.NativeTurnActivationIT'))
current=checks['3']['failsafe-reports'];assert len(current['suites'])==current['tests']==1 and current['skipped']==0
current_names=[n for names in index['3'].values() for n in names];assert current_names==['businessCurrentV2RetirementKeepsOriginalRecoveryAndCleanupOnActualMtls']
(out/'executed-case-index.json').write_text(json.dumps(index,ensure_ascii=False,indent=2)+'\n')
plan=root/'docs/specs/litellm-a04-implementation-plan.md';scope=root/'docs/specs/litellm-native-current-scope.md';exit_plan=root/'docs/specs/litellm-legacy-exit-plan-20261030.md'
plan_text=plan.read_text();exit_text=exit_plan.read_text();anchor='其他旧组件、部署配置和 SQL 依赖尚未全部退出';assert plan_text.count(anchor)==1
exit_anchor='MIG-02 退出登记/确认/计次/发送许可写入和专用 HTTP；Hook 改用户会话归属检查';assert exit_text.count(exit_anchor)==1
record='litellm-mig11-request-write-retirement-development-20261103.md';doc=root/'docs/specs'/record;report=root/'management/testing/results'/(stem+'.json');assert not doc.exists() and not report.exists()
runtime_path=out/'native-public-http-runtime-round2.json'
data={'scope':'MIG-11 V2 native request registration/proof/final-admission producer retirement; original history and cleanup retained','evidenceDate':'20261103','phases':{'development':'DELIVERED_FOR_LISTED_V2_REQUEST_PRODUCERS','localAcceptance':'ROUND_2_UNIT_REQUIRED_POSTGRES_PUBLIC_HTTP_PASSED_WITH_ONE_OPTIONAL_PLANNER_SKIP; ROUND_3_SEPARATE_CURRENT_MTLS_CASE_PASSED','formalAcceptance':'NOT_EXECUTED','overallMig11':'INCOMPLETE','overallIntegration':'INCOMPLETE'},'implementation':{'removedProductionMethods':{'NativeRequestRegistrationStore':['register','prove'],'NativeRequestAdmissionStore':['admit']},'admissionDependenciesBefore':5,'admissionDependenciesAfter':4,'removedAdmissionDependency':'TaskExecutionLimitService','retiredControllerPosts':['gateway registration','gateway id:admit','desktop id:prove'],'closedWriteBehavior':'Existing authenticated 410 LEGACY_EXECUTION_WRITE_RETIRED; no old command decoded or producer called','retained':'Original get/snapshot/discovery/execution-deadline/cancel/finish, current identity/ownership/auth checks and independent session Key admission/access/cleanup','historicalFixtures':['HistoricalNativeRequestRegistrationFixture','HistoricalNativeRequestAdmissionFixture','HistoricalGatewayRequestRegistrationControllerFixture','HistoricalDesktopRequestRegistrationControllerFixture'],'newApis':0,'newTables':0,'newMigrations':0,'newWorkers':0,'newModelClients':0},'checksByRound':checks,'rounds':metas,'failures':{'1':'Test compilation failed on ambiguous ExecutionDeadline imported from two retained record owners; selected tests did not execute. Repaired only explicit imports in historical admission test fixture.'},'optionalSkippedCases':skipped,'sourceAndJarProof':proof,'nativeImage':json.loads((out/'native-image-before-http.json').read_text()),'nativePublicHttpRuntimeRound2':json.loads(runtime_path.read_text()) if runtime_path.exists() else None,'dockerPreservation':docker,'limits':{'round2HistoricalRequestCases':'Old SQL writers and HTTP paths are explicitly historical test-only fixtures, not current new-chain acceptance. Production reads and cleanup are delegated, not duplicated. Old call limits/signatures remain solely historical evidence.','round3CurrentMtls':'Historical fixture seeds one old committed record; actual current Controller, mTLS service identity filter, enterprise gate and production read/cancel/finish are exercised over local HTTPS. No upstream/model send occurs.','sessionKeyAndAccess':'PostgreSQL integration with explicit native API responses, not real licensed inference.','publicHttp':'Actual full Spring test application from compiled classes with PG/Redis and fixed LiteLLM HTTPS; no license mock, model inference or supplier calls.','newJarBooted':False,'jarRelation':'Relevant compiled production class bytes match packaged JAR','formalLicense':'Unlicensed rejection only; valid formal license not verified','cny':'NOT_VERIFIED','multiInstance':'NOT_VERIFIED','desktopSameRun':'NOT_EXECUTED','deploymentCutover':'NOT_EXECUTED','actualOldWorkloadInventory':'NOT_VERIFIED','paidCalls':0,'appliedSqlRewrite':False},'remaining':'V1 hold/confirm/claim and other producers, deployment and SQL dependencies require separate exit audit; retained old workload and Key cleanup inventory has not been proved empty.','closure':'final-closure-verification.json and SHA256SUMS.json under evidence directory'}
report.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
doc.write_text(f'''# MIG-11 V2 旧请求写生产者退出（2026-11-03）

当前结论：**本批 V2 请求登记、Main 逐请求证明和最终准入写生产者已退出生产；必需本机检查分两轮通过，1 项可选规划观测跳过，正式验收未执行，MIG-11 整包仍未完成。** 第一轮测试编译失败保留，不把后续轮次拼成一次整链验收。接续[旧模型写退出](litellm-mig11-model-write-retirement-development-20261102.md)和[旧凭据写退出](litellm-mig11-credential-write-retirement-development-20261102.md)。[机器报告](../../management/testing/results/{stem}.json)、[原始证据](../../management/testing/results/{stem}-evidence/)记录本批范围，整包状态统一见[实施计划](litellm-a04-implementation-plan.md)。

## 开发交付

核对生产调用后，三个旧写 POST 已被现行认证过滤器关闭，但 Controller 和 Store 仍留有实际登记、证明和最终计次/准入实现。本批从 `NativeRequestRegistrationStore` 删除 register/prove 及仅用于写入的随机数和冲突辅助逻辑，从 `NativeRequestAdmissionStore` 删除 admit，解除额外任务限额依赖，构造参数由 5 项减至 4 项。原子写入 SQL 只留在明确命名的测试夹具，不再存在于这两个生产 Store。

现行 gateway 登记、gateway admit 和 Desktop prove Controller 在原服务身份/桌面会话校验后返回既有 `410 / LEGACY_EXECUTION_WRITE_RETIRED`，不解析旧写命令，不调用生产者。认证过滤器仍是公开 HTTP 关闭边界，Controller 自身也明确关闭，避免将来内部复用误恢复写入；没有新增另一套业务准入。查询、snapshot、Desktop 发现、原执行期限、取消和完成代码块与本批基线逐字一致，继续校验当前身份和原归属；取消及完成沿原状态恢复，不重新计次、退款或获得发送机会。

没有新增 API、持久化状态、表、SQL 迁移、后台任务或模型客户端，没有改 Desktop、Hook、已应用 SQL 或 app-server。现行会话 Key、Hook 会话检查、原生认证/授权/预算及安全撤销清理独立保留。保留的历史 Request/Proof/Result 结构用于解释旧记录，不代表当前仍能登记或签发发送许可。

## 历史构造与兼容

四个 `Historical*Request*Fixture` 只在测试目录构造旧事实及旧 HTTP 场景，不注册进完整应用，不进入生产 JAR。两个 Store 夹具只保留原写方法和必要辅助逻辑；历史查询、发现、取消、完成和期限读取委托实际生产 Store。旧 SQL、签名、调用次数和并发断言保持原业务含义，没有为新目标改写已应用 SQL。诊断工作台测试显式引用历史夹具，不据此宣称 A09 重新接入或验收。

## 本机验收

| 轮次/检查 | 实际结果及限制 |
| --- | --- |
| 第一轮 | 退出 1：生产编译完成，测试夹具同时星号导入两个 ExecutionDeadline 导致测试编译失败，选定测试未执行。原日志和源码保留，仅将夹具导入改为明确记录类型。 |
| 第二轮单元 | 33 项通过，包括现行 Controller 关闭、服务/桌面身份、原结果不授予发送及独立会话 Key/准入检查。 |
| 第二轮历史请求 PG | NativeTurnActivationIT 选定 {counts['NativeTurnActivationIT']} 项，{turn_passed} 项通过；另 1 项 businessRegistrationPlannerObservation 因未启用 daswork.native.registration-profile 跳过，未证明该可选规划观测。通过范围覆盖原登记/证明/原子准入/UNKNOWN、归属/发现、并发和原期限；旧写及旧 HTTP 场景使用历史夹具，不能当作当前新链验收。 |
| 第二轮会话 PG | NativeSessionKeyIT {counts['NativeSessionKeyIT']} 项、NativeSessionAccessIT {counts['NativeSessionAccessIT']} 项通过，使用明确原生 API 响应/故障夹具，证明独立的现行会话能力没有依赖被移除生产者。 |
| 第二轮公共 HTTP | 1 项通过：实际完整 Spring 测试应用、PG/Redis 和固定 LiteLLM HTTPS。核对公开认证/已关闭入口、当前配置和原结果恢复；许可只证明未授权拒绝，没有有效正式许可或推理成功结论。 |
| 第三轮现行 mTLS | 新增且单独执行 1 项通过。由历史夹具预置原已提交记录，实际现行 Controller、物理 mTLS 认证过滤器、企业门禁及生产 Store 同次运行：旧登记/admit 即使非法 JSON 仍认证后 410 且原表不变；GET 恢复原 SEND_CLAIMED，取消为 UNKNOWN，发送未结束仍 UNKNOWN，确认结束转 UPSTREAM_FINISHED；始终无新 maySend，原调用计数保持 1。没有发送模型请求。 |
| 源码/JAR | 五个相关生产类字节与 JAR 一致；被移除方法和额外任务限额依赖不在原生产类，四个历史夹具未打包；现行会话、历史协议/仓库及必要清理类仍在。第二轮生产源码与最终一致，第三轮只增加当前接口测试和两个测试访问方法，没有修改既有断言或生产源码。Spring 从编译类启动，没有单独启动封装 JAR。 |
| 工作区/容器保全 | 最终逐项核对本批基线、暂存区、HEAD、历史证据、SQL、Desktop、管理前端和 Hook；原有 28 个容器、其中 8 个运行实例保持身份/镜像/状态/配置端口，本批无新增容器残留。最终链接、差异、源码和摘要结果见原始证据。 |

第二轮同次 Maven 中 33 单元、{pg} 项 PG 和 1 项公共 HTTP 通过，另 1 项可选规划观测跳过；第三轮仅补当前 mTLS 场景，不重复不受影响的已通过检查。第一轮失败继续保留。没有模型或付费调用，未改前端和 Desktop，因此未重复其无关基线。以上测试范围不能合并为 Desktop/Java/LiteLLM 同次完整推理通过。

## 正式验收与剩余

正式未执行。旧客户端不能再通过 V2 登记、逐请求证明或最终准入启动发送，仍可在现有权限下查询原记录并完成必要取消/收尾；新客户端继续使用当前会话 Key 链路，本批没有新增用户操作。未核实实际部署的旧任务、Key 和清理存量，也未删除旧表或历史恢复能力。

V1 hold/confirm/claim 及其他内部生产者、部署配置和 SQL 依赖需继续逐项审计退出，不能根据本批声明全部旧链已退。完整 Desktop 同次链、有效企业许可、真实人民币收费、多实例及剩余正式表单闭环仍待验。当前没有发现需要更改已确认业务规则的冲突；后续按现有依赖推进剩余生产者，外部许可和真实收费条件不足时保持具体未验结论。
''')
plan_text=plan_text.replace('更新：2026-11-02。','更新：2026-11-03。',1)
plan_text=plan_text.replace(anchor,f'[V2 旧请求写生产者]({record})已裁除，原查询/UNKNOWN/取消/完成保留；'+anchor)
plan_text+=f'\n2026-11-03 MIG-11 V2 旧请求写增量：登记/prove/admit 生产方法裁除，最终准入构造依赖 5→4，现行身份校验后明确 410；原读和清理代码块逐字保持。首轮测试导入编译失败保留；第二轮 33 单元、{pg} PG、1 公共 HTTP 同次通过，另 1 项可选规划观测未启用而跳过，第三轮仅补当前 mTLS 接口 1 项通过，不拼为完整推理整链。V1/其他旧生产者、SQL/部署存量及正式验收仍开放，见[本批三阶段记录]({record})。\n';plan.write_text(plan_text)
scope.write_text(scope.read_text().replace('更新：2026-11-02（','更新：2026-11-03（含 MIG-11 V2 旧请求写退出增量；',1)+f'\n2026-11-03 MIG-11 V2 请求旧写增量：已裁除原登记、Main 逐请求证明及最终准入生产者，现行 Controller 认证后明确关闭；历史查询、发现、UNKNOWN、取消/完成和独立会话链保持。第一轮测试编译失败保留；第二轮 33 单元、{pg} PG、1 公共 HTTP 通过、1 项可选规划观测跳过，第三轮单独当前 mTLS 1 项通过。未证明完整 Desktop 推理、有效正式许可、真实 CNY、多实例或部署存量退出；V1/其他生产者和整包继续开放，见[本批记录]({record})。\n')
exit_text=exit_text.replace(exit_anchor,exit_anchor+f'；2026-11-03 [V2 登记/prove/admit 生产者]({record})已裁除，原查询与必要清理保持，V1/其他生产者及部署/SQL 退出仍待核对');exit_plan.write_text(exit_text)
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps({'round2UnitPassed':33,'round2PgPassed':pg,'round2PublicHttpPassed':1,'round3CurrentMtlsPassed':1,'formalAcceptance':False}))

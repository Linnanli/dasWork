from pathlib import Path
import json,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-admission-preparation-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence');report=json.loads((root/'management/testing/results'/(stem+'.json')).read_text());r=report['testRounds'][1];unit=r['unit']['passed'];pg=r['postgresql']['passed'];record='litellm-mig11-admission-preparation-retirement-development-20261103.md'
p=root/'docs/specs'/record;assert not p.exists()
text=f'''# MIG-11 旧准入准备退出（2026-11-03）

当前结论：**ExecutionAdmissionPolicy 不再提供旧任务准入准备或 Admission 结果类型，原已发送请求的范围核对保留。开发及本机选定范围已交付；应用首轮测试编译失败、第二轮同次通过，两个预检失败分别保留。MIG-11 整包和正式验收仍未完成。** 接续[旧来源回调退出](litellm-mig11-admission-scope-retirement-development-20261103.md)。[机器报告](../../management/testing/results/{stem}.json)与[原始证据](../../management/testing/results/{stem}-evidence/)保存本批范围；整包结论统一见[实施计划](litellm-a04-implementation-plan.md)。

## 开发交付

前批已移除正常旧任务/代际写、激活、候选 Key 和请求来源构造。本次调用核对确认 ExecutionAdmissionPolicy.prepare 仅剩历史测试使用，生产中的 Admission 结果类型只服务这一准备方法；原 NativeBusinessRequestAuthority 仍通过 requireCurrent 检查原已发送请求的冻结范围。本批移除 prepare 及专用结果类型，保留原 requireCurrent、事务/错误辅助和带配置校验的构造，共 4 个方法逐字不变；Profile、Scope、配置名及默认值不变。

正常请求继续使用既有会话 Key 和 Hook 会话合同，不使用该旧准备合同。本批保留此类装配，只承接仍存在的原范围读取责任，不将 TRUSTED_MAIN_V1 重新列为正常准入要求；未删除共用实例身份、历史 guard、SQL 或原期限。不新增 HTTP/API、跨层接口、表、持久化状态、后台任务、模型客户端或新的准备平台。

新增 HistoricalExecutionAdmissionPolicyFixture，只在测试目录保留原 prepare、Admission 记录、事务/错误辅助及原 Profile 校验。Scope/Profile 继续复用生产中保留的原类型；历史方法体逐字保留，不伪造运行时已实现的新合同。历史代际服务和准备组件只调整类型身份，五处历史服务装配、两处漏迁移的准备调用及相关测试 DTO 明确改用历史实现。原准备事务、签名、并发、回执和失败回滚逻辑不改写。旧工作台全部源码完成编译，本批不启动其可选整链。

旧 Admission.class 在重新构建前归档并精确移除，最终编译目录/JAR 只保留 ExecutionAdmissionPolicy 主类及 Profile、Scope；历史夹具均不进入 JAR。上批已发送期限 authority 的 class 与本批产物逐字一致，当前会话 Key/Hook、历史原结果接收和安全清理 class 继续保留。未更改 Desktop、前端、Hook 或已应用迁移。

## 本机验收

| 轮次/检查 | 实际结果和边界 |
| --- | --- |
| 源码预检 1 | 历史夹具在复制方法后多加一空行，严格方法片段核对失败；保存失败夹具、脚本及输出，移除这一空行。应用测试尚未启动。 |
| 源码预检 2 | 删除脚本多要求一个原文中不存在的换行，准备方法未删除而结果类型已删；核对发现后保存不完整源码及输出，按原方法精确片段删除。应用测试尚未启动。修正后的第三次预检通过。 |
| 应用第 1 轮 | 生产编译通过；测试编译因局部 profile 变量和共用 DesktopPreparedCredentialFixture 的两处 prepare 调用漏迁移而失败，未执行应用用例。保存原日志/元数据/源码摘要；共用夹具在修改前与本批初始基线哈希一致，原文另存。只修正这两处测试调用，没有恢复生产 prepare。耗时 {report['testRounds'][0]['seconds']} 秒。 |
| 应用第 2 轮 | 全部生产与测试源码编译，{unit} 项单元及 {pg} 项真实 PostgreSQL 同一 Maven 命令通过，无跳过；耗时 {r['seconds']} 秒。单元检查原范围及配置/事务保护，历史准备只通过显式夹具构造。PG 包含完整 DesktopGenerationPreparationIT 的原签名/期限/回滚/并发组件，以及当前 authority 原已发送期限与十二表不变检查。 |
| 源码和 JAR | 4 个保留方法/构造、Profile/Scope 及历史准备原实现核对通过；最终 9 个冻结 Java 文件一致，准备方法和旧 Admission class 在产物中不存在，保留类与 JAR 字节一致；原期限 authority 与上批 class 一致。Spring 公共 HTTP、mTLS 或封装 JAR 未在本轮另行启动。 |
| 工作区/资源 | 保留全部暂存、其他已有修改、既有证据和迁移，未提交。原 28 个容器、8 个运行实例的身份、镜像、状态及端口保持；测试容器无残留。最终链接、差异、源码/构建摘要及保护核对见本批证据。 |

PG 用例通过历史生产者及原假适配器建立原准备/Key 事实，不能证明真实 LiteLLM Key 签发、完整新链或正式许可。本批未启动 LiteLLM 容器，没有模型或付费调用。首轮编译失败及两个预检失败不被第二轮覆盖，不把前批公共 HTTP 或其他分轮证据拼成同次整链；未改的 Desktop/前端/Hook 及全部旧专项基线不重复运行。

## 正式验收、用户操作和下一步

正式未执行，MIG-11 仍开放。本批没有新增用户表单或发送动作；用户不能重新开启旧任务准备、逐请求登记、轮换或发送许可。原权限下的历史回执、原已发送期限、UNKNOWN 查询、撤销和必要安全清理继续保留，延期诊断的原结果接收也保持。

下一步继续核对剩余内部旧生产消费者和部署装配，逐一确认实际存量/SQL 责任，再退出共用 guard、查询或清理。当前构建的完整 Desktop/Java/LiteLLM 同次推理、有效企业许可下的正式验收、可靠完整历史、真实 CNY/上海日界、多实例及其他表单闭环仍缺本批证据。本批未发现需要改变已确认业务规则的冲突。
'''
plan=root/'docs/specs/litellm-a04-implementation-plan.md';ps=plan.read_text();anchor='其他旧组件、部署配置和 SQL 依赖尚未全部退出';assert ps.count(anchor)==1
scope=root/'docs/specs/litellm-native-current-scope.md';ss=scope.read_text();old='含 MIG-11 旧逐请求来源回调退出增量';assert ss.count(old)==1
exit=root/'docs/specs/litellm-legacy-exit-plan-20261030.md';es=exit.read_text();anchor2='| [TaskExecutionLimitService]';assert es.count(anchor2)==1 and '| [ExecutionAdmissionPolicy]' not in es
p.write_text(text)
ps=ps.replace(anchor,'[旧准入准备]('+record+')及专用结果类型已退出，原已发送范围核对保持；'+anchor);ps+=f'\n2026-11-03 MIG-11 旧准入准备增量：移除生产 prepare/Admission，保留原范围核对及装配。两个源码预检失败修正并保留；应用首轮测试编译失败，修正两处历史调用后第二轮同次 {unit} 单元、{pg} PG 通过，无跳过或模型调用。实际部署/SQL 存量和正式验收仍开放，见[本批记录]({record})。\n';plan.write_text(ps)
ss=ss.replace(old,'含 MIG-11 旧准入准备退出增量',1);ss+=f'\n2026-11-03 MIG-11 旧准入准备增量：生产不再构造旧任务准入准备，原期限范围及安全清理保持。两个预检失败及首轮测试编译失败分别保留，第二轮同次 {unit} 单元、{pg} PG 通过；无跳过、原生容器或模型调用。其他内部消费者、实际部署/SQL 存量和正式验收继续开放，见[本批记录]({record})。\n';scope.write_text(ss)
row='| [ExecutionAdmissionPolicy](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/ExecutionAdmissionPolicy.java) | 旧任务准备及 Admission 结果类型 | 2026-11-03 [准备退出]('+record+')：prepare/专用结果类型退出生产，原准备仅在显式历史测试夹具；应用首轮编译失败后第二轮选定本机检查通过，实际部署/SQL 存量及正式未验 | 原 requireCurrent、Scope/Profile、配置/事务及错误保护；只核对原已发送范围，不成为正常 Hook 准入合同 |\n';exit.write_text(es.replace(anchor2,row+anchor2,1))
shutil.copy2(__file__,out/'runners'/Path(__file__).name);print('Created development record and updated three current entries from actual round2 report')

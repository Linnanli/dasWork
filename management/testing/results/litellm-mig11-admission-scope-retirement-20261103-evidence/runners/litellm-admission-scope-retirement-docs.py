from pathlib import Path
import json,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-admission-scope-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence');report=json.loads((root/'management/testing/results'/(stem+'.json')).read_text());r=report['testRounds'][0];pg=r['postgresql']['passed'];seconds=r['seconds'];record='litellm-mig11-admission-scope-retirement-development-20261103.md'
text=f'''# MIG-11 旧逐请求来源回调退出（2026-11-03）

当前结论：**NativeBusinessRequestAuthority 的旧来源构造与认证观察回调已关闭，旧候选准备来源及专用范围记录退出生产；原已发送请求的期限查询与安全清理保留。本机应用第一轮同次通过，两个独立核对脚本的初检失败均已修正并保留；正式验收未执行，MIG-11 整包仍未完成。** 接续[原任务 Key/租约写退出](litellm-mig11-execution-key-write-retirement-development-20261103.md)。[机器报告](../../management/testing/results/{stem}.json)与[原始证据](../../management/testing/results/{stem}-evidence/)保留本批范围，整包状态统一见[实施计划](litellm-a04-implementation-plan.md)。

## 开发交付

原 GatewayRequestHoldStore 与 V2 登记/准入写入口已退出，但 NativeBusinessRequestAuthority 仍实现旧 currentCommit、authenticatedObserveCommit，后者还能登记写前认证来源回调；候选准备专用 requireReplacementSourceCommit 也仅剩历史测试调用。它们不能作为本期正常请求依赖。本批把两个公开协议回调改为立即抛出 `410 / LEGACY_EXECUTION_WRITE_RETIRED`，所有旧 phase、有效外观及缺失输入均不能读来源、构造 Owner 或注册 commit hook。已有 confirmTurnCommit、requireDispatchCommit 继续按原合同拒绝。

移除生产中的候选来源方法、ReplacementScope 记录、私有 current/authenticatedSource 和仅服务旧构造的两个 currentSource 重载。保留第三个原来源方法、V1/V2 已发送期限读取、签名租约证据与错误/事务辅助，共 9 个方法逐字保持，原 7 参构造及字段不变。读取仍需要现有账户/会话、实例来源、目录及原任务时钟核对；本批没有另建跨层查询接口来掩盖这些存量责任。原 get、UNKNOWN、cancel/finish、认证失败和 Key 撤销/清理继续保留，不授予新发送机会，不更新原 Key 或租约期限。

新增一个明确的 HistoricalNativeBusinessRequestScopeFixture，仅在测试目录保留 10 个旧来源/辅助方法、原构造/字段和范围记录；除不再实现生产接口而去除的 Override，方法体与原源码一致。已有历史 authority 的范围构造及候选准备改为调用此夹具，期限读取继续委托实际生产对象；原激活、候选接纳及期限委托的 8 个方法逐字保持。三个原候选历史生产者只替换类型身份，选定历史事实仍使用原假适配器。可选旧工作台的 provider 接线改为显式历史范围，全部源码完成编译，本批不执行该可选整链。

新增来源夹具没有 Controller/组件注解，不新增 HTTP 扫描或生产接口；所有 Historical 夹具均不进 JAR。旧 ReplacementScope 构建 class 先逐字归档再精确移除，最终旧范围和匿名回调 class 在编译目录/JAR 均不存在。本批不新增生产 API、表、SQL 迁移、持久化状态、后台任务或模型客户端；当前正常 Hook factory 已只接受会话合同，历史工作台 Compose 未改成现行验收入口。会话 Key、L07 原地更新、原生权限/预算及 Hook 会话检查保持，已应用 SQL 不改写。

## 本机验收

| 检查 | 实际结果及范围 |
| --- | --- |
| 来源预检初次 | 旧方法辅助脚本把行内 retired() 调用误认成方法声明；属于比对脚本错误，尚未运行应用测试。保留旧辅助脚本、失败输出与说明；新脚本先分离注解和声明名、排除正文，再重新核对通过。 |
| 产物初检 | 前缀检查误纳入正常生成的 __Javadoc.json；保留失败版本和输出，收紧为 class 后通过，仍包含所有潜在旧内部 class，并额外核对编译目录及字节码。没有修改应用源码或跳过旧 class。 |
| 应用第 1 轮单元 | 4 项通过：三个旧 Phase 与认证观察，分别使用有效外观/缺失输入均 410；7 个依赖均零交互，不要求数据库事务才拒绝。 |
| 应用第 1 轮 PG | {pg} 项通过，另 1 项可选观察跳过：23 个选定方法名中有 1 个可选观察方法因未开 profile 跳过，其余参数化展开。当前生产回调在真实 PG 事务中对三个 Phase、认证观察、激活与 dispatch 全部拒绝，十二张表及原期限保持；原 V1/V2 期限、UNKNOWN、安全收尾及当前 mTLS 原结果查询保留。历史来源/候选构造、回滚和租约签名通过测试夹具建立原事实，读取执行当前生产方法，假原生 Key 不能算真实 LiteLLM 签发。 |
| 应用第 1 轮公共 HTTP | 1 项通过：完整 Spring 测试应用、PG/Redis 与固定 LiteLLM HTTPS，容器编号来自同轮日志，固定镜像身份由测试内实际 inspect 断言核对通过；测试结束前未另取外部现场 inspect 快照。覆盖现行公开边界及未授权许可拒绝；没有有效企业许可、实际 Desktop 网络登录或模型发送结论。 |
| 源码与 JAR | 9 个保留生产方法、10 个历史来源方法、原构造/字段/范围记录、8 个历史激活/接纳/读取委托及三份仅类型调整的旧生产者核对通过。9 个冻结 Java 文件与最终一致，当前 class 与 JAR 字节一致，旧内部 class 与所有历史夹具均不在 JAR。Spring 测试从编译类启动，未另行启动封装 JAR。 |
| 工作区与资源 | 全部暂存、其他既有修改和历史证据保留，未提交；SQL、Desktop、前端、Hook 与 app-server 保持。原 28 个容器、8 个运行实例的身份/镜像/状态/配置端口保持，本批无残留；最终链接、差异、保护核对与摘要见证据。 |

应用同一 Maven 命令耗时 {seconds} 秒，4 单元、{pg} PG、1 公共 HTTP 同次通过；另 1 项可选 deadline-query-profile 观察跳过，没有模型/付费调用。两个独立核对的失败与修正分别保留，不将它们记为一次初检通过，也不将历史夹具、组件及公共 HTTP 拼为完整 Desktop 新链。未修改的完整 Key/租约、Desktop、前端和 Hook 基线不重复运行。

## 正式验收、用户操作与下一步

正式未执行。本批进一步移除内部构造旧逐请求来源/候选准备范围的能力；旧公开写入口继续拒绝，用户在原权限下仍可查询原结果、UNKNOWN 和原已发送期限，并由既有安全撤销/清理处理存量。没有新增用户表单或发送路径。

实际部署中的旧 Key、租约、UNKNOWN、来源依赖和 SQL 退出条件尚未逐一核实。下一步继续核对剩余旧准备/诊断内部消费者、Hook/部署装配与实际存量责任；不提前删除原期限或安全 guard。有效企业许可、该构建完整 Desktop 同次推理、真实 CNY writer/上海日界、多实例和其余正式表单闭环仍待验。本批未发现需要修改已确认业务规则的冲突。
'''
p=root/'docs/specs'/record;assert not p.exists();p.write_text(text)
p=root/'docs/specs/litellm-a04-implementation-plan.md';s=p.read_text();anchor='其他旧组件、部署配置和 SQL 依赖尚未全部退出';assert s.count(anchor)==1;s=s.replace(anchor,'[旧逐请求来源回调]('+record+')已关闭，旧候选来源构造退出，原已发送期限读取保持；'+anchor);s+=f'\n2026-11-03 MIG-11 旧来源回调增量：关闭生产 currentCommit/authenticatedObserveCommit，候选准备来源及范围记录退出，原 V1/V2 已发送期限和安全清理保留。两个独立核对脚本初检失败修正并保留；应用第一轮同次 4 单元、{pg} PG、1 公共 HTTP 通过，另 1 项可选观察跳过，没有模型调用。部署实际存量/SQL 退出、其他组件和正式验收仍开放，见[本批记录]({record})。\n';p.write_text(s)
p=root/'docs/specs/litellm-native-current-scope.md';s=p.read_text();old='含 MIG-11 原任务 Key 与租约旧写退出增量';assert s.count(old)==1;s=s.replace(old,'含 MIG-11 旧逐请求来源回调退出增量',1);s+=f'\n2026-11-03 MIG-11 旧来源回调增量：旧逐请求来源/认证观察回调及候选准备来源退出生产，原已发送期限、UNKNOWN 和安全清理保持。两个独立核对初检失败均修正并保留；应用第一轮同次 4 单元、{pg} PG、1 公共 HTTP 通过，另 1 项可选观察跳过，没有模型调用。旧准备/诊断内部消费者、实际部署/SQL 存量及正式验收继续开放，见[本批记录]({record})。\n';p.write_text(s)
p=root/'docs/specs/litellm-legacy-exit-plan-20261030.md';s=p.read_text();anchor='| [TaskExecutionLimitService]';assert s.count(anchor)==1;row='| [NativeBusinessRequestAuthority](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBusinessRequestAuthority.java) | 旧逐请求来源、认证观察与候选准备来源回调 | 2026-11-03 [来源退出]('+record+')：currentCommit/authenticatedObserveCommit 明确 410，旧范围构造及候选来源仅在显式历史测试中；应用本机选定范围通过，部署实际存量和正式未验 | 原 V1/V2 已发送期限、签名/归属/时钟和必要安全清理；不创建新来源或许可 |\n';s=s.replace(anchor,row+anchor,1);p.write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name);print('Created scoped development record and updated three current entries from actual round1 evidence')

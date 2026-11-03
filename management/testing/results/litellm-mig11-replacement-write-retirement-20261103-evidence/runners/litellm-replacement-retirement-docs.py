from pathlib import Path
import json,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-replacement-write-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence');report=json.loads((root/'management/testing/results'/(stem+'.json')).read_text());r=report['testRounds'][0];pg=r['postgresql']['tests'];seconds=r['seconds'];classes=len(report['sourceAndBuild']['compiledClassHashesMatchJar']);record='litellm-mig11-replacement-write-retirement-development-20261103.md'
text=f'''# MIG-11 旧凭据续期准备与候选 Key 写生产者退出（2026-11-03）

当前结论：**本批旧凭据续期/准备、候选 Key 挑战/签发/领取生产者已从生产源码移除；第一轮选定本机检查同次通过；正式验收未执行，MIG-11 整包仍未完成。** 接续[旧激活写退出](litellm-mig11-activation-write-retirement-development-20261103.md)。[机器报告](../../management/testing/results/{stem}.json)和[原始证据](../../management/testing/results/{stem}-evidence/)保留本批结果，整包状态统一见[实施计划](litellm-a04-implementation-plan.md)。

## 开发交付

核对发现五个旧公开写入口已由既有认证过滤器关闭，但两个 Desktop 服务的挑战/准备/签发/领取编排，以及仅为其服务的 NativeCredentialReplacementIntentService 仍在生产中。本批将两个 Desktop 服务收缩为原操作读取，各仅保留 EnterpriseStore/EnterpriseSessions 两项依赖；删除专用续期准备类及工厂注册。五个 Controller POST 保留协议，在 query 与 Desktop 身份校验后明确返回 `410 / LEGACY_EXECUTION_WRITE_RETIRED`，不解析正文、不签发、不领取、不交付秘密。两个原 GET 保留，不能凭查询重新获得发送机会。

两个服务的 operation/receipt/live/commit/missing 共 10 个方法和两个 Controller GET 与原源码逐字一致，原归属、会话提交检查、回执及 UNKNOWN 语义保持。保留 NativeBusinessRequestAuthority 的来源检查以及既有候选清理服务；本批没有删除原记录、UNKNOWN 查询、撤销或必要清理。原已发送事实、原期限和原 Key 不改写。

五个新显式历史夹具只用于旧合同测试：一个保留原完整续期准备实现（仅改类身份），两个服务保留原历史写入及 33 个方法体、3 个 record 和 2 个随机源字段（仅相应类型名调整），公开 operation 委托实际生产读取；两个 Controller 保留原实现并加 TestComponent，仅由历史测试显式加载。它们不进入生产 JAR。诊断工作台测试源码已改为显式历史引用并完成编译，本批未运行其完整交互。

历史 HTTP 隔离检查本批改为扫描共同父包 `org.dromara.web.enterprise`，覆盖 gateway/execution 共八个历史 HTTP 夹具。此前扫描仅 gateway，虽声明 execution 夹具却未实际扫描该包；先前不可变记录仍按当时范围保留，本批补齐该覆盖缺口，没有将旧结论改写为通过。

本批退出的是旧执行候选流程。L07 原地更新现有会话 Key、会话期限、原生认证授权预算、Hook 检查、退出/禁用/改密等独立撤销保持。没有新增 API、表、SQL 迁移、持久化状态、后台任务或模型客户端；已应用 SQL 不改写。删除源码及三个失效构建类均先逐字归档，再精确移除，没有清理其他工作区成果。

## 本机验收

| 轮次/检查 | 实际结果及边界 |
| --- | --- |
| 编辑阶段 | 初始编辑脚本在处理工厂内联 Bean 注解时断言失败，部分编辑保留，后续单独完成剩余修改；当时未运行应用检查。失败脚本与阶段说明保留，不记为应用测试轮次。 |
| 第一轮单元 | 5 项通过：4 项验证五个旧 POST 不解析伪造/无效/过长正文，不调用服务、不输出 Key，保持身份及 query 拒绝、原 GET 委托；1 项验证八个历史 HTTP 夹具被实际共同包扫描排除。 |
| 第一轮 PG | {pg} 项通过、无跳过，来自 33 个选定方法。历史夹具验证原签名、续期准备、并发、权限/审计/晚期失败回滚、丢失原生回执不重发及安全清理。当前生产读取用于原操作核对；当前 V1/V2 实际 mTLS 原结果恢复/安全收尾保持。新增用例经实际当前过滤器/Controller/服务和 PG 验证五个 POST 均 410/no-store、两个 GET 各重复两次且内容一致、十二张表及原生发送计数不变；该用例使用测试 Desktop 身份和假原生签发适配器建立历史，属于 MockMvc，未进行真实 LiteLLM 候选签发。 |
| 第一轮公共 HTTP | 1 项通过：完整 Spring 测试应用、PG/Redis 与固定 LiteLLM HTTPS，实际运行镜像 ID 与固定值一致。证明移除 Bean 后公开认证、旧写关闭及原结果恢复仍工作；只验证未授权许可拒绝，没有有效正式许可或模型发送结论。 |
| 源码与产物 | 12 个保留读取方法、33 个历史服务方法、3 个 record 和 2 个字段和完整历史续期准备/Controller 实现核对一致；{classes} 个相关生产 class 与 JAR 字节一致。已删除生产类及内层类不在源码/target/JAR，历史夹具不进 JAR；只读服务无旧生产依赖，Controller 不解析正文或交付秘密。第一轮冻结的 15 个源码条目与最终一致（含一个删除项）。完整 Spring 从编译类启动，未另行启动封装 JAR。 |
| 工作区与资源 | 独立基线检查暂存区、HEAD、其他既有修改及历史证据，删除原源码逐字保留；SQL、Desktop、管理前端、Hook、app-server 保持。原 28 个容器、8 个运行实例的身份/镜像/状态/配置端口保持，本批无资源残留；链接、差异、源码/构建摘要在证据中封存。 |

第一轮同一 Maven 命令耗时 {seconds} 秒，5 单元、{pg} PG、1 公共 HTTP 通过，无失败或跳过。历史候选签发断言不代表恢复已退出能力或批准替换会话 Key；本批没有模型/付费调用，未将历史模拟、MockMvc 与公共 HTTP 拼成 Desktop 新链整体验收。Desktop、前端、Hook 和现行会话 Key 实现未变，未重复其无关基线。

## 正式验收、用户操作与下一步

正式未执行。当前用户不能再通过这五个旧入口准备、签发或领取执行候选 Key；仍可按当前权限查询原操作并执行既有必要安全清理。没有新增用户表单，新客户端继续使用当前会话 Key。

实际部署的旧 Key、UNKNOWN 及待清理存量尚未核实，不删除旧表或 SQL guard。下一步核对剩余内部生产者及部署配置的实际调用/退出条件，保留历史与清理。有效企业许可、完整 Desktop 同次推理、真实人民币 writer/上海日界、多实例和其余正式表单闭环仍待验；本批未发现需要改变已确认规则的冲突。
'''
p=root/'docs/specs'/record;assert not p.exists();p.write_text(text)
p=root/'docs/specs/litellm-a04-implementation-plan.md';s=p.read_text();anchor='其他旧组件、部署配置和 SQL 依赖尚未全部退出';assert s.count(anchor)==1;s=s.replace(anchor,'[旧凭据续期准备/候选 Key 写]('+record+')已裁除，原回执/UNKNOWN/必要清理保持；'+anchor);s+=f'\n2026-11-03 MIG-11 旧候选写增量：两项续期/准备及三项候选挑战/签发/领取生产者退出，专用续期准备类删除，两个原操作查询逐字保持。第一轮同次 5 单元、{pg} PG、1 公共 HTTP 通过，无跳过或模型调用；八个历史 HTTP 夹具扫描覆盖本批补齐，编辑脚本失败单独保留。其他组件、实际部署/SQL 退出与正式验收继续开放，见[本批记录]({record})。\n';p.write_text(s)
p=root/'docs/specs/litellm-native-current-scope.md';s=p.read_text().replace('含 MIG-11 V2 旧请求写退出增量','含 MIG-11 旧凭据续期准备/候选 Key 写退出增量',1);s+=f'\n2026-11-03 MIG-11 旧候选写增量：旧凭据续期/准备及候选 Key 挑战/签发/领取编排已裁除，原回执查询、UNKNOWN 与必要清理保持，L07 原地会话 Key 更新不变。第一轮同次 5 单元、{pg} PG、1 公共 HTTP 通过，无跳过及模型调用；历史 HTTP 扫描隔离补齐共同父包覆盖。其他旧组件、实际部署/SQL 退出和正式验收仍开放，见[本批记录]({record})。\n';p.write_text(s)
p=root/'docs/specs/litellm-legacy-exit-plan-20261030.md';s=p.read_text();anchor='| [TaskExecutionLimitService]';i=s.index(anchor);row='| [DesktopCredentialReplacementService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/DesktopCredentialReplacementService.java)、[DesktopReplacementKeyService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/DesktopReplacementKeyService.java) | 旧凭据续期/准备与候选 Key 挑战/签发/领取 | 2026-11-03 [旧候选写退出]('+record+')：五入口认证后 410，专用续期准备类和工厂删除，第一轮本机选定检查同次通过；部署实际存量及正式验收仍待核对 | 原操作回执/UNKNOWN 查询、原归属/期限及必要安全清理；历史写只在显式测试夹具保留，L07 原地更新不变 |\n';s=s[:i]+row+s[i:];p.write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name);print('Created development record and updated three current entries from actual report')

from pathlib import Path
import json,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-execution-key-write-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence');report=json.loads((root/'management/testing/results'/(stem+'.json')).read_text());r=report['testRounds'][1];pg=r['postgresql'];seconds=r['seconds'];repair=report['testRounds'][2];record='litellm-mig11-execution-key-write-retirement-development-20261103.md';skips=pg['skipped'];skiptext=(f"另 {skips} 项可选权限观测因未启用参数跳过" if skips else '无跳过')
suites={x['name'].rsplit('.',1)[-1]:x for x in report['suites']}
text=f'''# MIG-11 原任务 Key 与租约写生产者退出（2026-11-03）

当前结论：**本批旧任务凭据挑战/签发/领取、网关 Key 创建/交付、持久签发意图及租约签发/续期生产者已退出生产；本机所需检查分轮通过，首轮生产编译失败及第二轮新增用例准备数据失败保留，第三轮只修复并重跑该用例；正式验收未执行，MIG-11 整包仍未完成。** 接续[旧候选写退出](litellm-mig11-replacement-write-retirement-development-20261103.md)。[机器报告](../../management/testing/results/{stem}.json)与[原始证据](../../management/testing/results/{stem}-evidence/)记录本批事实，整包状态见[实施计划](litellm-a04-implementation-plan.md)。

## 开发交付

旧原任务 Key 的三个公开写入口此前已由认证过滤器关闭，但 DesktopCredentialService 内部挑战、签名授权及签发/领取仍依赖 GatewayCredentialService；旧租约的 issue/renew 也仍在生产中。本批一并移除这些生产者及其专用依赖，删除 GatewayCredentialIntentService。DesktopCredentialService 仅保留原操作查询，构造依赖 6→2；GatewayCredentialService 保留原对象查询、原 Key/日志观察、UNKNOWN 查回、撤销和清理，构造依赖 6→4，不再持有租约、绑定解析、执行来源、逐次写授权或候选操作状态。NativeCredentialConfiguration 工厂不再为该协调器获取旧绑定解析依赖。

DesktopCredentialController 的三个 POST 在 query 与 Desktop 身份校验后明确 `410 / LEGACY_EXECUTION_WRITE_RETIRED`，不解析正文或调用生产者；原 GET 保留。GatewayBindingLeaseService 不再提供 issue/renew/续期窗口写前检查，保留原 get、revoke、expire、归属与原期限校验。42 个保留方法与基线逐字一致，包含两种原 recordRevoked、原诊断交付共用的 writeClaim 格式化函数及 Controller GET。该格式化函数仍由原诊断 Key 交付复用；任务 POST 不调用它，不因它保留而恢复签发或领取。

新增五个显式历史类，分别保留原网关写协调、租约写、持久意图、Desktop 写服务和 Controller；另有一个测试专用运行时接口。44 个原历史写/辅助方法体按必要类型和显式测试运行时访问调整核对一致，完整意图类和 Controller 仅改类型身份/测试组件标记。历史 get/revoke/reconcile/观察及租约读/清理均委托实际生产对象；测试运行时继承现有只读/清理运行时接口，生产接口不变。共九个历史 HTTP 夹具由共同父包扫描实际排除，全部历史夹具不进 JAR。

原可选诊断工作台源码已改为显式历史引用并完成编译，完整旧交互本批未运行。其可选旧 HTTP 夹具在测试内通过反射复用当前配置对象的私有适配器和交付仓库，没有新增生产 getter 或模型客户端；该夹具不代表当前链路。移除类的原源码和三个失效 class 已逐字归档后精确删除，其余工作区成果不清理。

本批保留原操作、UNKNOWN、归属、期限、安全撤销、原诊断交付与必要清理；L07 原地会话 Key 更新、原生认证/授权/预算及 Hook 检查保持。没有新增 API、表、SQL 迁移、持久化状态、后台任务或模型客户端，已应用 SQL 不改写。

## 本机验收

| 轮次/检查 | 实际结果及边界 |
| --- | --- |
| 第一轮 | 生产编译失败：误删的共用 writeClaim 仍由 DesktopNativeDiagnosticKeyController 引用。没有应用测试执行；原源码快照、日志及失败说明独立保留。恢复原函数，未改变诊断业务规则或重新打开任务入口。 |
| 第二轮单元 | 16 项通过：三个旧 POST 的无效/伪造/过长正文、未登录及 query 拒绝、原 GET 委托 4 项；原响应格式 2 项、清理工作者 9 项、九个历史 HTTP 夹具扫描隔离 1 项。 |
| 第二轮 PG | {pg['passed']} 项通过，{skiptext}；新增当前回执用例 1 项准备数据错误，本轮未全过。原准备合同 {suites['DesktopGenerationPreparationIT']['passed']} 项、租约合同 {suites['GatewayBindingLeaseIT']['passed']} 项、原 Key/权限/清理 {suites['NativeExecutionCredentialIT']['passed']} 项、选定原 turn/操作 {suites['NativeTurnActivationIT']['passed']} 项通过。历史写通过明确夹具建立事实；查询、UNKNOWN、撤销清理与租约读取实际执行保留的生产实现，原生 Key 创建使用既有假适配器，不是实际 LiteLLM 签发。 |
| 当前 HTTP 边界 | 第二轮 PG 含当前 V1/V2 实际 mTLS 原结果恢复/安全收尾；第三轮定向 1 项通过当前原任务凭据 MockMvc 检查：实际过滤器/Controller/服务+PG，三个 POST 均 410/no-store、原 GET 重复两次一致、十二张表及原生产者交互不变。MockMvc 使用测试 Desktop 身份及假历史生产者建回执，不等同真实 Desktop 网络登录或推理。当前候选写退出用例亦保留。 |
| 第三轮定向修复 | 新用例原名称触发通用夹具先签发原 Key，再次 ISSUE 被旧合同正确拒绝，尚未进入当前 HTTP 断言。仅改名使用既有 businessSignedCredential 未签发夹具，不改生产代码或业务校验；1 项 PG 用例通过，未重复其他已通过检查。 |
| 第二轮公共 HTTP | 1 项通过：完整 Spring 测试应用、PG/Redis 与固定 LiteLLM HTTPS，实际容器镜像 ID 核对一致。证明工厂依赖收缩后公开认证、旧写关闭和原结果恢复仍工作；只验证未授权许可拒绝，无有效正式许可或模型发送结论。 |
| 源码/产物 | 42 个保留方法、44 个历史写/辅助方法及完整历史意图/Controller 核对一致；15 个相关 class 与 JAR 字节一致。旧意图类、已移除的 Gateway Claim/Desktop Accepted 不在 target/JAR，历史夹具不进 JAR。第三轮 27 个冻结源码条目与最终一致（含一个删除项）；相比第二轮仅新用例改名，生产源码和 15 个相关 class 字节一致。完整 Spring 从编译类启动，未另行启动封装 JAR。 |
| 工作区/资源 | 暂存区、HEAD、其他既有修改及历史证据保留，删除原源码已归档；SQL、Desktop、管理前端、Hook 和 app-server 保持。原 28 个容器、8 个运行实例的身份/镜像/状态/配置端口保持，本批无残留。最终链接、差异、源码/构建与摘要见证据。 |

第二轮 Maven 命令耗时 {seconds} 秒，16 单元、{pg['passed']} PG、1 公共 HTTP 通过，{skiptext}，另有 1 项用例准备数据错误，整轮退出 1。第三轮仅定向重跑修复后的 1 项 PG，耗时 {repair['seconds']} 秒，退出 0。三轮原日志、XML 和源码快照分别保留，不拼为同次全部通过；原可选权限观测的名称/跳过原因保留在 XML 和机器报告中。本批无模型或付费调用，没有把旧模拟、分层组件与当前 HTTP 拼成完整新链；Desktop、前端、Hook 和现行会话 Key 实现未变，未重复其无关基线。

## 正式验收、用户操作与下一步

正式未执行。当前用户不能通过旧任务入口挑战、签发或领取执行 Key，内部也不再创建该类 Key 或签发/续期旧任务租约；现有权限下仍可读原操作、原 Key/日志状态，并由既有撤销与清理处理存量。原诊断 Key 的既有交付边界保持，没有新增用户表单。

部署中的旧 Key、UNKNOWN、原租约及待清理存量尚未逐一核实，不删除旧表或 SQL guard。下一步核对尚存旧消费者、Hook/部署默认配置及实际存量/SQL 退出条件。有效企业许可、该批构建上的完整 Desktop 同次推理、真实人民币 writer/上海日界、多实例和其余正式表单闭环仍待验；本批未发现需改变已确认规则的冲突。
'''
p=root/'docs/specs'/record;assert not p.exists();p.write_text(text)
p=root/'docs/specs/litellm-a04-implementation-plan.md';s=p.read_text();anchor='其他旧组件、部署配置和 SQL 依赖尚未全部退出';assert s.count(anchor)==1;s=s.replace(anchor,'[原任务 Key 与租约旧写]('+record+')已裁除，原回执/UNKNOWN/租约期限/安全清理及共用诊断格式保持；'+anchor);s+=f'\n2026-11-03 MIG-11 原任务 Key/租约旧写增量：Desktop 挑战/签发/领取、网关创建/交付和租约签发/续期生产者退出，专用意图类删除；42 个原读/清理/格式方法逐字保持。首轮共用格式函数编译失败保留；第二轮 16 单元、{pg["passed"]} PG、1 公共 HTTP 通过，{skiptext}，另 1 项新用例准备数据错误；第三轮仅定向修复该 1 项通过，无模型调用，不合并为同次全过。其他组件、部署实际存量/SQL 退出和正式验收仍开放，见[本批记录]({record})。\n';p.write_text(s)
p=root/'docs/specs/litellm-native-current-scope.md';s=p.read_text().replace('含 MIG-11 旧凭据续期准备/候选 Key 写退出增量','含 MIG-11 原任务 Key 与租约旧写退出增量',1);s+=f'\n2026-11-03 MIG-11 原任务 Key/租约旧写增量：原任务凭据挑战/签发/领取、网关创建/交付及租约签发/续期已退出，原查询/UNKNOWN/安全清理、租约原期限和共用诊断格式保持，当前会话 Key 链路不变。首轮编译失败保留；第二轮 16 单元、{pg["passed"]} PG、1 公共 HTTP 通过，{skiptext}，另 1 项用例准备数据错误；第三轮仅定向修复该 1 项通过，无模型调用，不合并为同次全过。其余旧组件、部署/SQL 存量及正式验收继续开放，见[本批记录]({record})。\n';p.write_text(s)
p=root/'docs/specs/litellm-legacy-exit-plan-20261030.md';s=p.read_text();anchor='| [TaskExecutionLimitService]';i=s.index(anchor)
rows='| [DesktopCredentialService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/DesktopCredentialService.java)、[GatewayCredentialService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayCredentialService.java) | 原任务 Key 挑战/签发/领取、网关创建/交付与持久意图 | 2026-11-03 [旧 Key 写退出]('+record+')：三个任务入口认证后 410，内部生产者及专用意图类移除，构造依赖收缩；本机分轮结果保留，实际部署与正式验收待核对 | 原操作/Key/日志查询、UNKNOWN、撤销清理及共用原诊断格式；当前会话 Key 不变 |\n| [GatewayBindingLeaseService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayBindingLeaseService.java) | 旧任务租约 issue/renew 与续期窗口 | 2026-11-03 [旧租约写退出]('+record+')：生产不再签发或续期；历史写仅供显式测试，实际存量/SQL 依赖待核实 | 原 get、revoke、expire、归属/原期限和安全清理，不重开或延长旧租约 |\n';s=s[:i]+rows+s[i:];p.write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name);print('Created development record and updated three current entries from three actual rounds')

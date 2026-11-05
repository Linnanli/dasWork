# LiteLLM 生产 profile 正常会话联验

本页保留 2026-11-04 授权接线前的三轮实际结果及当时待确认事项。网关身份接线现已获准，后续状态见[配置接线开发记录](litellm-mig11-profile-wiring-development-20261104.md)；原失败及证据保持。

日期：2026-11-04。接续[前批部署启动与拒绝场景](litellm-mig11-native-deployment-start-development-20261103.md)，本批新增生产 Compose/profile 的正常员工桌面链路测试。实际第 3 轮整组失败，完成前 5 个检查点；正常聊天、注销及整包未通过。新发现的生产配置遗漏暂停修复，等待用户确认。前批通过和失败各保留原日期及范围。

## 开发交付

新增独立 `NATIVE_PROFILE` 场景和测试覆盖文件，复用实际 `compose.enterprise.yml`、`compose.enterprise-native.yml`、打包 JAR、管理前端、固定原生服务/Hook、Electron/Main/preload/Renderer、私有认证助手与固定 app-server。测试从生产 profile 读取 native/gateway/fleet 配置，不用 `SPRING_APPLICATION_JSON` 覆盖这些配置；JSON 仅保留既有秘密加密配置及明确的合成价格来源。运行中临时重启后端以加载合成价格，沿用现有测试能力。

测试覆盖文件只增加自有标签、随机本机端口、自有卷、测试资源绝对路径，并复用现有测试 Dockerfile 封装当前 JAR/前端；没有构建生产 Dockerfile，没有替换共享部署。部署声明、采集公钥和证书均为本轮自有测试输入，没有导入签名 host/PID/直属入口当前事实，不能作为正式部署证明。原生企业许可及供应商是明确合成，付费调用为零。

隔离证书继续固定 OpenSSL 3.6.2，保留 AKI、严格服务端/客户端校验，增加本机直连 `127.0.0.1` 的 IP SAN。生产直属入口合同使用字面 IPv4，因此本场景使用该 IP；没有关闭 TLS 校验。PostgreSQL 夹具等待正式 TCP 服务及既有迁移完成后才读取企业身份，避免官方临时引导服务的健康检查提前放行。没有新增生产接口、表、状态或模型客户端，也没有修改受保护 app-server、业务规则或归属校验。

计划的本轮验收为：真实员工及预算主体 → Provider/模型配置、资格及授权 → 正常 Desktop 登录发一个原生 Key → 首笔聊天 → 旧执行表零写入 → 页面注销、原 Key 清理确认且不增加推理。当前只完成下面明确列出的步骤。

## 本机实际结果

原始材料见[机器记录](../../management/testing/results/litellm-native-profile-session-20261104.json)及[证据索引](../../management/testing/results/litellm-native-profile-session-20261104-evidence/README.md)。三轮各自独立执行，零自动重试，不拼接通过。

| 轮次 | 实际结果 | 边界 |
| --- | --- | --- |
| 第 1 轮 | 失败，32.57 秒 | PostgreSQL 健康检查先就绪，身份表尚未迁移完成；业务测试尚未执行 |
| 第 2 轮 | 失败，31.64 秒 | 查询恰逢临时引导服务关闭，返回数据库正在关闭；业务测试尚未执行 |
| 第 3 轮 | 失败，319.82 秒，5 检查点 | 实际员工、原生预算主体、Provider 启用、当前模型资格/启用/授权及 Desktop 登录 Key 就绪通过；首笔聊天在 Bootstrap 配置读取阶段失败 |

第三轮只读核对：运行容器内 JAR、前端和固定原生源码/挂载夹具与该轮封存一致；JAR 内生产 profile 与当前源码 SHA256 相同。封存含 1909 个源码/装配文件及 565 个构建产物，实际运行后未修改本轮测试源码或构建。当前生产 Main/后端/前端构建未变。

Main 报 `BOOTSTRAP_READ / SESSION_BOOTSTRAP_UNAVAILABLE / CONFIGURATION_READ`。本轮 app-server 的 initialize 约 361 毫秒成功，未进入 thread/start；认证失败观测为零、无观测丢行，未捕获到推理入口认证记录。未捕获 Bootstrap HTTP 状态/错误码，不将静态推导称作实际 HTTP 409，也不将本轮失败归因于 TLS 或历史首聊天 HTTP 400。注销及六张旧表零写入的后置断言没有执行。

三轮各自核对原 28 个容器、8 个运行实例的身份、镜像、状态及端口保持，本轮容器、网络和卷均零残留。第三轮 Desktop 及其自有 app-server 已退出。

适用测试类型检查、定向 lint 通过，当前构建及差异/链接核对见证据。未重复未受影响的完整 Desktop 基线；前批完整基线原失败、定向复测通过仍保持独立结论。

## 新发现的配置阻碍与待确认修复

[静态合同核对](../../management/testing/results/litellm-native-profile-session-20261104-evidence/production-profile-contract-audit.json)确认：生产 profile 没有 `enterprise.ai.native-credential.gateway-service-id`，Compose 和环境示例也没有对应输入。`GatewayCredentialOwnership` 的现有构造注入缺省为空，`configured(true)` 必须拒绝空 serviceId；`NativeThreadBootstrapService.currentSession` 必须经过该校验。这是独立于签名进程采集的确定配置缺口。实际失败阶段与其一致，但原轮次没有保留该次 HTTP 状态或后端具体抛出点。

[最小补丁提案，未应用](../../management/testing/results/litellm-native-profile-session-20261104-evidence/proposed-gateway-service-id-wiring.patch)：将既有 `gateway-service-id` 接到必填 `ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID`，补 Compose/profile/环境示例，再补既有 Spring/Compose 配置断言和本场景输入，重新打包后在新轮次验证完整正常链及注销。`SERVICE_IDENTITIES` 是可含多个身份的注册列表，不能隐式选择第一项作为 Bootstrap 归属；单独传入已有选择配置不新增持久化状态或权威层。相关生产改动暂停，等待用户确认，未绕过现有归属校验。

## 正式验收及剩余阻碍

正式验收未执行。正常生产 profile 桌面整组仍失败，未证明正式许可、真实供应商 CNY、生产 Dockerfile 构建、当前 host/PID/入口完整证明、共享部署切换、旧存量/SQL 依赖退出或完整新链。当前新增配置遗漏及此前预算 failed/systemError 收口、managed 凭据 DELETE、企业 web_search 范围分别等待确认；没有因其中一项暂停而重做旧实施包。

前批 Goal/steer、压缩、一次性 Git、终端归属/竞态和布局修复的通过范围保持。历史首聊天 400 的原始具体触发仍缺证，本轮没有推理入口记录，不能补写为 400 已复现或已修复。完整 AC-05、EB/MF、多实例/共享 Redis 故障矩阵、发布门禁及其他实施包仍按现行计划开放。

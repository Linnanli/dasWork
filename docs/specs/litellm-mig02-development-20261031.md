# MIG-02 新会话 Hook 开发记录

日期：2026-10-31。当前状态统一见[实施计划](litellm-a04-implementation-plan.md#3-ls-当前任务总表)，结构化证据见[本轮结果](../../management/testing/results/litellm-mig02-session-hook-20261031.json)。已交付 Java 检查入口、新 Hook 及开发镜像；Main 推理、助手和部署尚未协调切换，MIG-02 新链本机及正式验收仍未完成。

## 已接通的组件

- [NativeSessionAdmissionController](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionAdmissionController.java) 提供独立 mTLS POST `/enterprise/internal/ai/session-admission`。复用原服务证书、connector、身份撤销和严格 JSON 读取；不接受 Web/Desktop Token、转发头、自报用户/会话/模型/任务或签名。字段、大小及响应见[T01](litellm-a04-t01-contract-checklist.md#2-desktop-与-hook-目标合同)。
- [NativeSessionAdmissionService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionAdmissionService.java) 按 V050 不可变 Key 指纹关联取得用户/会话，复用真实 Sa-Token/Redis 和 PG 会话检查。外部会话读取不持 PG 锁；返回前重核服务身份、账户、原期限及撤销状态。只返回同次观察，没有请求新写、计数或持久许可，也不重新计算 D01 模型授权或预算。
- [SessionPolicy](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/daswork_native_policy/session.py) 比对 HTTP Key 指纹与 LiteLLM 原生认证结果。每次 Router deployment 发送前经物理 mTLS 查询 Java，原生认证、权限、预算和限流继续由 LiteLLM 执行。上游重试重新检查；检查失败后同次请求不继续尝试。原生认证失败终止请求，不调用旧任务认证失败/替换命令。
- [factory](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/daswork_native_policy/app.py) 默认且仅接受 `LITELLM_SESSION_ADMISSION_V1`，拒绝旧 hold/V2 profile。新路径不读取旧 turn 证明/正文摘要，不安装任务 deadline、watcher 或 finish 命令。旧模块、历史回执及必要存量责任按[退出方案](litellm-legacy-exit-plan-20261030.md)保留；这不表示旧 Java 写入口及 Main 依赖已全部退出。

新增的薄接口是因为旧登记/证明/最终发送 API 的语义已取消，不能用旧回执改义。它复用现有 mTLS、V050 关联、会话存储和校验，没有新增表、持久请求状态、后台任务或模型客户端；仅在外部读取后重核可变权威，不重复检查已冻结的 Key 关联或模型权限。检查只描述当时事实，不保证后续会话不会失效。

## 开发、本机与正式阶段

| 阶段 | 结论及边界 |
| --- | --- |
| 开发交付 | Java API、默认 Hook 和构建产物已接。MIG-01/02/03 须协调发布，不能单独上线新 factory 后继续使用旧 Main 链 |
| 本机组件 | 7 项新 Java 单元通过；5 个不同 Java HTTP 场景分轮通过；固定版与新镜像各跑同一组 179 项策略回归通过，不能累计为两倍用例 |
| 新链本机 | 未完成。Java HTTP 测试的 native API/D01 为夹具；Router/mTLS 测试的 Java 回执、原生认证主体及上游为夹具，两组不能拼接成同次真实 Java/LiteLLM/桌面链 |
| 正式验收 | 未运行。有效企业许可、真实供应商 CNY/预算、实际部署拓扑与适用 Desktop 发布门禁仍待验证 |

Java 组件使用隔离 PostgreSQL 17（V001–V050）、认证 Redis 7.4、独立密文交付 Redis、真实短期证书和实际 HTTP 登录。覆盖正常/改密交付回归，以及 mTLS 缺失/未注册、普通端口伪造、未知 Key、退出、认证版本改变、账户禁用、真实会话关联丢失。短到期场景通过现有 Sa-Token 测试上下文和真实签发方法创建四秒会话，没有改写旧期限；原生 Key 元数据故意使用仍有效的夹具，验证 Java 到期拒绝，不代表真实原生计时验收。服务单元另覆盖 PG/Redis 不可用和外部读取后撤销。

Python 回归使用实际安装的 core `1.106.0` / enterprise `0.1.76`，断网、只读策略或只读测试挂载，仅回环服务。新增 7 个测试方法涵盖 JSON/SSE、严格回执、无旧请求状态、Java 拒绝/不可用、错 pin、畸形回包、重试时会话失效及 Provider 401 终止；四类 Hook 拒绝场景均断言零本地上游，重试失效场景断言仅第一次发送。其余 172 项保留组件回归不转记为新链验收。

基础镜像为 `sha256:582b432ef8efe12537e037d051817ecf0db359c641d9456557cdeba541133026`。新开发镜像 `daswork/litellm-native-policy:mig02-session-20261031` 的准确 ID 为 `sha256:619a4ec6e0498cedd422b335c07495e60f0280edbcdf2d8124244c9ec097fbc5`；断网构建通过原生 runtime manifest 校验，11 个嵌入策略文件摘要与工作区一致。第二轮测试只挂载 tests，使用镜像内实际策略代码。尚未部署此镜像。

## 失败修复与复现

新增 Provider 401 场景发现策略使用了错误的 deployment failure 回调名，导致未设置认证终止状态；已改为固定版本的 `async_post_call_failure_deployment_hook` 及兼容签名，并在最终源码和嵌入镜像上复验。普通单元首次运行受本机沙箱 JVM attach 限制；后续本机测试权限正常。新增 Java 测试还修正了 Mockito 设置时触发断言、重复 gateway/token 身份，以及短签发夹具缺少 User-Agent/Sa-Token 上下文的问题。没有为夹具放宽业务约束或期限。

Java 最近一次完整 5 场景运行有 4 项通过、1 项短签发夹具错误；仅修该夹具后定向复验到期场景通过，同轮 7 项单元通过。记录保留各轮原始结果，不声称存在一次全绿的 5 场景运行。详细命令、逐例状态和日志摘要在结构化结果中；完整日志留在本机 `/tmp` / `target`，可能含临时夹具凭据，没有复制入仓库。

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeSessionAdmissionControllerTest,NativeSessionAdmissionServiceTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=DesktopSessionLoginIT#javaSessionCanExpireWhileItsOriginalNativeKeyIsStillValid' \
  -Dfailsafe.failIfNoSpecifiedTests=false verify
```

去掉 `#...` 运行该类全部 5 场景。镜像测试命令见结构化结果；需要本机隔离 Docker/JVM/回环网络能力，不拉取或调用供应商。

## 剩余工作

下一包 MIG-03 接通所有 Main/助手/辅助及 Git 入口，删除新路径的旧请求签名、任务 Key 和限额计时；MIG-04 接会话 Key 原地更新和失效清理。随后在同一当前构建联验真实 Java、LiteLLM 原生认证/越权模型/预算和实际桌面，包含 Key 先到期、会话先到期、零授权、所有入口和未知零补发。当前没有业务规则冲突或待批准的替换 Key 设计。

本包未修改 Desktop、AI-free client、Codex app-server、已应用 SQL 或历史报告。既有暂存文档和 70 个受保护文件摘要保持不变。未新增供应商请求或费用，原累计 CNY 1.00 上限不重置。MIG-01 已记录的 Desktop 全基线超时失败结论仍保留，本包没有 Desktop 改动，不将本次组件通过转记为其全基线通过。

收口检查通过 `git diff --check`、128 个本地文件链接及源码/迁移摘要核对。本包标签和对应 Java 集成测试标签下没有遗留容器；开发镜像保留，其他容器未操作。

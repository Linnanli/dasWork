# 原生认证与请求阶段关联增量

日期：2026-11-04。接续[认证诊断增量](litellm-native-auth-diagnostics-development-20261104.md)，只推进初始 HTTP 400 的证据缺口，不重跑已通过的 Goal/steer、压缩或预算组。**当前结论：测试阶段观测已交付；实际最小桌面第 1 轮及受控安装时序第 2 轮分别同次通过。历史事故的具体助手触发仍缺证，没有宣称根因修复。**

## 开发交付

现有 stderr 分类能区分助手退出、启动失败和原生外层超时，但成功聊天也有退出日志，无法据此认定请求因果。本轮复用现有测试启动包装器，增加显式 `MANAGEMENT_NATIVE_AUTH_CORRELATION=true` 开关，旁观原样转发的 `thread/start`、`thread/resume`、`turn/start` 请求/响应及 `turn/completed`；把既有认证错误分类记录到当时的协议阶段。普通测试默认不启用，Git 包装器没有改变。

记录仅保留固定方法、阶段、终态、布尔成功标记、数字退出码、进程号、顺序号和观测时间。不保存 RPC 编号、参数、结果、命令路径、原生文本、Key 或认证头；请求编号只在有界内存中关联响应。每行最多 2 MiB，最多 32 笔待关联请求、256 个观测及一条关闭记录；丢行/丢事件计数显式输出。文件只落到自有临时目录，权限 0600，进程退出后并入证据再清理目录。

新增的是测试观测文件，弥补原分类器缺少请求阶段的不足；没有新增业务状态、数据库表、后台任务、模型客户端或凭据交付链。Main、AI-free client、打包助手、受保护 app-server、认证超时、刷新周期、重试及 TLS 均未修改。阶段记录不是每次助手执行的唯一编号或内部失败检查点，时间也不是助手执行耗时。

## 本机实际验收

### 实际桌面第 1 轮

单 worker、零重试，`DEFAULT` 所选 1 项/6 检查点同次通过，256.22 秒。真实 Java/LiteLLM/Hook/Electron/Main/AI-free client/app-server 完成员工启用、模型资格/授权、桌面登录、原生 24 小时 Key、聊天及六张旧表零写入。唯一聊天推理实际携带 Bearer、HTTP 200；两笔合成上游调用包含前置资格检查，不计为两笔聊天或付费调用。

13 条阶段观测中，实际工作线程进程有 4 次 `COMMAND_EXITED`、退出码 1，**全部位于 `THREAD_START_PENDING`，并且早于 `thread/start` 响应和后续 `turn/start` 请求**。聊天阶段没有认证错误，turn 完成。另一个原生进程只观察到打开/关闭。两个观察器均零丢行/事件、关闭时零待关联请求，两个原生进程均退出。

这消除了本轮“成功请求同时出现的 4 次退出属于聊天认证失败”的疑点。当前 Main 创建线程后再安装会话 Key，通道未安装时的 GET 返回 `EMPTY`，与该阶段一致；但本轮没有窥探助手内部执行，不能仅凭阶段给每次退出指定内部原因，更不能追认旧事故。实现位置是 [NativeCreation](../../desktop-app/src/main/taskExecution/NativeCreation.ts) 与 [NativeCredentialChannel](../../desktop-app/src/main/taskExecution/NativeCredentialChannel.ts)。

### 受控安装时序第 2 轮

使用从当前源码构建的生产 `NativeCredentialChannel`、实际打包助手/Electron、同一固定 app-server 和严格本地 HTTPS。该组刻意在未安装 Key 时直接调用原生 turn，**没有经过 Main 的正常发送流程，也没有经过 Java/LiteLLM**：

1. 创建空通道、真实助手 PROBE 成功，创建并绑定真实 thread；未安装 Key 时发起首个 turn。
2. 观察 6 次 `COMMAND_EXITED`、退出码 1，均在该 turn 的 `TURN_ACTIVE`；只发生一笔无认证头 HTTP 400，终态 failed、原生错误分类 `other`。6 次认证解析不算 6 笔模型重试。
3. 在同一通道安装原会话 Key；同一原生进程/原 thread 的下一 turn 携带该 Key，只有一笔 HTTP 200，终态 completed；此 turn 没有认证错误。没有更换 Key、延长原期限、增加重试或更改超时。

这是一组当前可复现机制的受控对照，不能当作正常 Main 会发送未安装凭据的证明，也不能当作企业故障整链或历史事故根因。原生子进程退出、自有临时目录清理均通过。

第 1 轮完整保留为失败：已观察到 400 后安装 Key 再 200，但脚本错误地额外要求最小配置也在建线程时调用助手；该轮实际全部认证错误发生在首个 turn 内，因断言失败而 exit 1。原脚本、日志及机器报告单独保存；第 2 轮只改此阶段断言和结果防覆盖参数，未改生产或桌面夹具，不拼接两轮通过。

## 验证与边界

- 最终版本 6 项观测器测试通过，覆盖真实错误格式、脱敏、原样字节转发、分块/末尾无换行、阶段关联、显式开关、权限及行长/数量边界。管理测试类型检查、相关测试文件 lint 和四个观测器文件格式检查通过。
- 实际轮固定 OpenSSL 3.6.2，严格证书校验；固定 app-server `0.158.0-alpha.2.1`，SHA-256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`；助手 SHA-256 `2208f32eb23c789ae958b324f25b338f0ae22c9246e403a7d4dc0a4c0ef8955a`。认证命令仍 3000ms、刷新 1000ms、请求/流重试 0。
- 桌面联验固定 Native 镜像 `8ee75635…`，容器实际 JAR、管理前端 67 份文件、安装原生源码及挂载夹具均匹配本轮封存。1829 份覆盖范围内源码和 565 份构建产物在实际轮后保持；没有重新构建生产包，也没有重跑未受影响的 Desktop 完整基线。完整基线的既有失败/跳过仍按[接续记录](litellm-mig12-runtime-validation-development-20261103.md)解释。
- 原有 28 个容器（8 个运行）的身份、镜像、状态和端口保持；本轮标签容器/网络/卷清零。工作区原修改、索引和全部旧证据保留，具体摘要与内容/链接检查见证据入口。

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 测试阶段关联已交付；生产零改动 |
| 本机验收 | 实际最小桌面第 1 轮、受控安装时序第 2 轮分别同次通过；受控第 1 轮失败保留 |
| 正式验收 | 未执行；模拟许可/合成上游，零付费调用，不证明正式许可、真实 CNY 或共享部署 |
| 剩余阻碍 | 原 HTTP 400 已证无 Key，但原助手具体退出/启动/内外期限触发仍缺证；不据新成功反推修复。managed 凭据 DELETE 修复与企业网页搜索边界仍等原问题确认；Native 共享缓存/多实例、完整 EB/MF/AC-05 和正式 R01–R06 继续开放 |

入口：[本轮证据](../../management/testing/results/litellm-native-auth-correlation-20261104-evidence/README.md)、[机器结论](../../management/testing/results/litellm-native-auth-correlation-20261104.json)、[实施计划](litellm-a04-implementation-plan.md)。

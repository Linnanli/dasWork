# 原生终态收口与 LiteLLM 遗留清理

日期：2026-11-05。范围：Desktop 当前聊天、既有加密 journal 兼容、旧写入口和诊断启动入口。当前结论：本次范围内验收通过；不代表真实 LiteLLM 计费或生产发布验收。

## 三个审查组

1. **聊天与历史兼容**：`TaskService`、`NativeSessionWorkflow`、`LegacySessionWorkflow`、`NativeTurnPosition`、`ThreadOwnerStore`、`WorkbenchActivity`、`NativeRunContext`、原生 driver/host/creation，以及恢复提示、追问协调器和 registry 的相关测试。
   - 当前流程删除 `idle → 终态证明 → CLOSED`、证明缓存和收尾回调。普通回合以原生 `completed / failed / interrupted` 收尾；在途请求、Stop 竞态和 Goal 控制继续约束收尾。
   - 新记录 V3 只保存执行尝试、确切 turn、真实结果和 Stop；V2 严格解码后在内存转换，不因读取重写旧页。首次正常更新才写新版，仍复用同一索引、队列、保留页和原子提交。
   - 恢复与发送前复用一个原生末回合读取器。只接受确切原 turn；活动、查询失败、陌生 turn、没有可信 ID 都继续阻止发送。确认原终态只允许新的明确输入，不重放旧输入。并发续聊仍只保留一个后继。
   - 新记录保留创建时的 cwd/roots，供冷恢复校对；这是原执行环境事实，没有新增账本或后台迁移。原生未加载 thread 的 environments 为 null，查询核对其持久化 cwd；实际 resume 后仍核对本地环境、配置、审批和 sandbox，再提交新输入。
   - 当前恢复视图不含业务闭合和结算占位；确认终态后删除恢复视图，普通发送和排队追问恢复。历史任务继续保留旧清理信息和既有权限边界。
2. **旧写流程删除**：删除 `CredentialRotationRunner`、`CredentialReplacementDelivery`，以及 ExecutionIdentity 中旧任务创建、代次准备、任务 Key 签发/领取、逐请求证明、闭合提交和 readiness 发布方法。删除对应 Store 预约/追加入口、旧 owner 创建方法、RAM 候选替换及专用测试/无调用方校验。保留历史 GET、原回执更新、凭据清理、必要 Stop 上报和严格关系校验。
3. **诊断入口收起**：删除 UI 启动按钮、preload start、IPC start、Main SuiteRunner 实例和 Service 新任务调度。原编号深链接、历史查询和 cancel 白名单保留；没有当前进程的历史 RUNNING 继续显示 UNKNOWN，cancel 不伪造已取消。延期诊断执行库仍未接入生产入口；查询不建立身份注册、领取 Key 或调用模型。

## 定向验证

命令均在 `desktop-app/` 执行。以下测试组有重复文件，计数不能相加当作独立用例数。耗时分别取 Vitest 的 Duration 或 `/usr/bin/time` 的 real；并行命令也不能相加当作总历时。

| 检查                                                                                                                                                                                                                                                                                            | 结果与实际耗时                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx vitest run` 指定 SessionTaskService、NativeSessionWorkflow、WorkbenchActivity、NativeCreation、TaskService、ExecutionIdentity、NativeRequestHoldProof、NativeRequestRegistration、NativeExecution、NativeDiagnosticService、registerNativeDiagnosticIpc（另有已删除的旧 DesktopTaskProof） | 209 项行为测试通过，57.62 秒；当时 4 个文件另报空 suite，删除被退役写测试留下的空 suite 后，仅重跑对应文件                                                                                      |
| `npx vitest run` 指定 ExecutionIdentity、NativeRequestHoldProof、NativeRequestRegistration、WorkbenchActivity、useConversationFollowUpCoordinator                                                                                                                                               | 94 项通过，9.41 秒；覆盖上述空 suite 修正和队列恢复夹具修正                                                                                                                                     |
| `npx vitest run` 指定 SessionTaskService、NativeSessionWorkflow、WorkbenchActivity、TaskService                                                                                                                                                                                                 | 112 项通过，56.86 秒；含在途审批、Goal 中间回合、无可信 ID、环境变化和移除旧 Store 创建方法后的直接关联检查                                                                                     |
| `npx vitest run` 指定 NativeSessionWorkflow、WorkbenchActivity、NativeCodexRunDriver                                                                                                                                                                                                            | 87 项通过，32.74 秒；在严格 V2 解码及去除活动对象闲置参数后重跑直接关联部分                                                                                                                     |
| 指定 modelDiagnosticBridge、NativeDiagnosticPanel、WorkbenchRecoveryNotice、useConversationFollowUpCoordinator                                                                                                                                                                                  | 首轮 26 通过、1 个队列夹具失败，6.59 秒；该失败项在上面的 94 项组中修复并通过，其他 3 文件不重复运行                                                                                            |
| `npx vitest run src/renderer/src/runtime/ConversationChatRegistry.test.ts --maxWorkers=2`                                                                                                                                                                                                       | 43 项通过，3.78 秒；历史视图、当前 UNKNOWN 刷新及确认结束后的禁发清除                                                                                                                           |
| `npx vitest run src/main/taskExecution/NativeCredentialChannel.test.ts -t 'delivers exactly\|closes.*cache owner\|requires the actual attached' --maxWorkers=2`                                                                                                                                 | 4 项通过、34 项未选，4.35 秒                                                                                                                                                                    |
| `npx vitest run src/main/taskExecution/NativeSessionCredentialChannel.test.ts --maxWorkers=2`                                                                                                                                                                                                   | 18 项通过，12.15 秒                                                                                                                                                                             |
| 改动文件 ESLint                                                                                                                                                                                                                                                                                 | 41 个现存代码文件均覆盖。初次 35 文件 16.60 秒；只对报告的未使用代码及随后直接关联文件补查，分别 9.84 / 4.95 / 5.47 / 7.46 秒，最终通过                                                         |
| `npm run typecheck:node`                                                                                                                                                                                                                                                                        | 最终通过，22.71 秒。前次检查发现删除代码遗留的未使用声明、live 可空、活动对象闲置参数及旧 replace 测试断言；只修复这些直接关联问题。此前已计时的检查为 28.46 / 24.36 / 22.22 秒，首次未单独计时 |
| `npm run typecheck:web`                                                                                                                                                                                                                                                                         | 最终通过，26.43 秒。首轮仅发现历史 recovery 测试没有区分新版联合类型，修正该测试并定向验证 registry；首轮未单独计时                                                                             |
| 当前生产入口引用核查、改动文件 `git diff --check`                                                                                                                                                                                                                                               | 通过；app-server 和 vendor 无修改。全工作区差异另有原已修改 management 日志尾空格，本次没有处理                                                                                                 |

命令中的指定文件均使用完整的 `src/.../*.test.ts(x)` 路径，`--maxWorkers=2`，没有目录递归选取。早期首轮 5 文件测试为 112 通过、14 失败，38.59 秒：其中 12 项无法在沙箱监听 loopback（EPERM），改在允许本地监听的环境运行指定 NativeCreation 文件；其余为退役状态断言，已在上表关联组修正。测试需要的权限只用于本地临时 socket/helper。

## 一次选定的本地原生场景

```sh
node scripts/verify-enterprise-session-task-service.mjs --case terminal-recovery
```

执行一次选定场景，首次 5.33 秒因真实协议的 unloaded thread 不提供环境列表而失败；修复共享读取器后，只重跑同一失败场景一次，9.11 秒通过。没有运行默认全套 probe。

[联验摘要](local-fixture.json)记录了实际 thread/turn、二进制版本/hash、2 次夹具模型请求、2 次 turn/start、0 次旧控制调用、0 次付费调用，以及临时进程全部退出、临时目录已清理。

夹具先返回 HTTP 422，真实 app-server 产生 FAILED；冷读模拟原加密页 V2 UNKNOWN，核对确切原 turn 后解禁；服务恢复接收后，新输入使用同 Key、同 thread 成功，原输入没有自动重发。AES journal、登录/模型目录和模型响应均为本地夹具。成功执行后还修正了脚本的两个报告占位字段并增加耗时字段；这些报告文字调整未再次启动原生联验，摘要保留了执行版本 hash。

未运行：顶层 npm test、完整 E2E、打包/发布、Primary Runtime、参考项目检查、vendor QA、真实 LiteLLM/计费/生产环境验证。工作区原有的 docs 和 management 修改均保留。

## 2026-11-05 补充子 agent 审查

按用户要求，由一个独立子 agent 静态核对计划、生产调用链和工作区差异；没有另跑测试或修改文件。父 agent 修复后，同一子 agent 再次复核补丁。当前结论：已确认缺口均已修复，补丁复核及直接关联验证通过；未发现其他确定的运行 bug。

- **历史 V2 原环境约束缺口**：V2 没有持久化 `environment`，原流程可能用新的 cwd/roots 执行 resume 后才检查覆盖后的环境。该行为在本次清理前已存在，但未满足本计划的原环境约束。发送前现复用 `readWorkbenchExecution → observe → readNativeTurnPosition`，把本次期望的 cwd/roots 与覆盖前的原生 metadata 比对；发现差异即拒绝，不预约后继或创建新连接。V3 持久化原事实和最终活动检查继续保留。
- **旧写机制清理缺漏**：删除 `ExecutionIdentity.requestControl` 中没有调用方的旧创建、签发、轮换、逐请求证明、闭合 POST 白名单，以及旧 bootstrap/discovery/deadline GET 分支及专用 imports；删除全仓无调用的 `ThreadOwnerStore.recordCredentialReplacementReceipt`。历史 GET、凭据清理、Stop lifecycle 和未接通的诊断库所需路由仍保留。

兼容限度：V2 unloaded thread 的原生 metadata 只提供 persisted cwd，无法独立证明历史 roots；该分支比较原 cwd，真正提交前仍要求 resume 后的 live environment 与请求 scope 一致，不把请求值当成已证明的历史 roots。

本轮命令在 `desktop-app/` 执行，仅覆盖直接关联部分：

| 命令 | 结果与实际耗时 |
| --- | --- |
| `npx vitest run src/main/taskExecution/ExecutionIdentity.test.ts src/main/taskExecution/NativeRequestHoldProof.test.ts src/main/taskExecution/NativeRequestRegistration.test.ts --maxWorkers=2` | 63 项通过，real 6.28 秒；历史读取、清理、Stop 和保留路由 |
| `npx vitest run src/main/taskExecution/SessionTaskService.test.ts --maxWorkers=2` | 29 项通过，real 37.16 秒；含新增 V2 归一化 owner 的 loaded cwd、loaded roots、unloaded cwd 三个拒绝案例 |
| `npx eslint src/main/taskExecution/ExecutionIdentity.ts` | 通过，real 9.42 秒 |
| `npx eslint src/main/taskExecution/TaskService.ts src/main/taskExecution/ThreadOwnerStore.ts src/main/taskExecution/SessionTaskService.test.ts` | 通过，real 10.25 秒 |
| `npm run typecheck:node` | 补丁完成后通过，real 22.94 秒；此前旧路由删除后一次检查亦通过，22.51 秒 |
| 改动文件 `git diff --check`、退役路由及 Store 写方法引用核查 | 通过 |

本轮未修改 Renderer/preload，未重跑其类型检查或本地原生联验，未扩大到全量测试。前述原生夹具结论及其执行版本范围保持不变。

# LiteLLM 双员工上游失败与预算恢复验收（2026-11-06）

当前结论：本批仅测试及文档，第 1 轮 `ef9382ac` 同次完整退出 0（562.36 秒），专项独立复核通过。两名员工各持原 Key/thread，经两个 Native worker 和共享 Redis，在 A 在途预留时 B 实际预算 422，A 上游受控失败后原预留 finalized 并释放，A、B 均在同一额度下恢复 200/completed。没有实施生产业务修复；正式及 LiteLLM 全包未完成。

## 交付与独立范围

复用 `native-multi-two-user-budget.ts`，新增显式场景 `TWO_USERS_FAILURE`。原 `TWO_USERS_SUCCESS` 和默认 `TERMINALS` 分支保持各自语义；两个双员工分支复用已有 360 秒启动等待，其余分支仍为 240 秒。故障复用既有合成上游响应门，释放后返回实际 HTTP 500；预算判断、预留和释放由固定 Native 执行，没有清 Redis 计数或注入 Java/Main 结果。

新增记录各阶段上游调用数、peer 拒绝时原回合终态快照，以及失败员工 A 自己的原线程显式恢复。没有增加生产接口、表、后台任务、估价器或模型客户端。仅改三个既有测试文件，沿用当前统一驱动，不重开用户已解决的 failed/systemError 关闭问题。

本批是独立的上游失败路径；[前批双员工正常结算](litellm-multi-two-user-budget-development-20261106.md)第二轮 444.46 秒及其首轮启动失败均保持原证据，不能拼成同一次全链。更早[同员工双线程的复合轮次](litellm-shared-quota-concurrency-development-20261105.md)包含取消泄漏失败，本批通过不覆盖或消除它。

## 同轮原始证据与实际通过

[元数据](../../management/testing/results/litellm-multi-two-user-failure-20261106-evidence/multi_native/native-round1-meta.json)、[原日志](../../management/testing/results/litellm-multi-two-user-failure-20261106-evidence/multi_native/native-round1.log)、[原始 JUnit](../../management/testing/results/litellm-multi-two-user-failure-20261106-evidence/multi_native/native-round1-junit.xml)、[原始 proof](../../management/testing/results/litellm-multi-two-user-failure-20261106-evidence/multi_native/native-round1/e2e-desktop-native-session-6eef7-over-after-upstream-failure-chromium/native-session-chain-proof.json)、[来源及产物复核](../../management/testing/results/litellm-multi-two-user-failure-20261106-evidence/round1-review.json)、[专项业务复核](../../management/testing/results/litellm-multi-two-user-failure-20261106-evidence/round1-budget-acceptance.json)。最终结果和完整文件哈希见 [final-acceptance.json](../../management/testing/results/litellm-multi-two-user-failure-20261106-evidence/final-acceptance.json)。

| 阶段 | 实际结果 |
| --- | --- |
| 两名员工准备 | 两个独立 Java 会话/Native User/Key 指纹，各自原线程；相同直属 Team、完整祖先 Tags 和原模型权限。 |
| A 在途预留 | primary 合成上游门已到达；原生预留 `0.03612669`，共享部门计数从 `0.00004039999999999` 增至 `0.03616708999999999`。 |
| B 另一节点拒绝 | 既有预算 API 明确限额 `0.04519877` 后，peer 实际 422/预算标记、原回合 failed；A 尚无终态，原 reservation ID/共享计数保持。 |
| A 上游失败 | 释放门后 primary 实际 500、A 原回合 failed，分类 `internalServerError`；原生 reservation 直接观察为 finalized=true，两级 Tag 与 Organization 三条 `applied_adjustment` 均为各自负预留，部门计数回到基线。 |
| 双方恢复 | 在恢复预算前，先 B 经 peer、再 A 经 primary，各自原 Key/thread 实际 200/completed。相同限额、Budget ID、周期和重置点保持。 |
| 预算收尾 | 既有 control/preview/adjust API 恢复原额度 `1`，两次调整均 SUCCEEDED；最终原生 Budget 完整快照与原值相同。 |

各阶段实际合成上游计数是 `3 → 4 → 4 → 4 → 5 → 6`，依次为门控前、A 已到达、B 拒绝、A 失败释放、B 恢复及 A 恢复。拒绝与失败释放均无额外上游；两次显式恢复各增加一次。这包含该轮原有资格/预热准备，不能当真实供应商账单；顶层旧 `syntheticCalls=2` 字段仍是专项前快照，不是最终总数。

两个客户端均保持登录、各自只有原线程；两份原生 Key 和 Java 会话快照（认证版本、身份、归属、模型、Tags、原期限、清理状态）前后一致。两个 Native、共享 Redis、中继的容器身份、镜像、PID 保持。两个 Desktop 及其 app-server 子进程均已退出，原 28/8 容器含 PID 保持，专属容器/网络/卷清空。未执行注销或原 Key 删除验收。

通用复核器的 `denialAccepted=false` 是未填写旧字段的默认值，专项预算拒绝及双方恢复以 `round1-budget-acceptance.json` 的实际检查为准。本批直接观察到失败预留 finalized；前批正常响应的旧 observer 快照仍按原限制解释，不能用本批补认。

## 输入、产物与检查

执行前封存 1913 份源码、569 份构建输入/产物，完成后未漂移。运行中实测 jar SHA-256 `93c734289a7b83feed18accee74c0df3f5d8a9ad41ed5d6c1579f4f256e66615`、67 份前端文件和两个 Native 的安装源码/挂载探针均匹配；五份预算/释放相关原生源码另保留快照和哈希。实际 Native 镜像 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`；app-server `codex-cli 0.158.0-alpha.2.1`，二进制 SHA-256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`。

OpenSSL 3.6.2、严格 TLS，测试 JAR/前端产物、模拟企业许可及合成上游/价格，零付费；不是生产镜像双节点验收。`npm run test:typecheck`、相关三份测试文件 oxlint、Python AST、差异及文档链接检查通过，未重复未受影响的 Desktop 完整基线。原始 JUnit 为本轮唯一实际用例通过。第 556.27 秒有一次辅助观察 `CalledProcessError`，驱动只保存类型/时点，未保存具体命令及退出码，原因未证；原轮次未中断或重启，业务 proof/JUnit 及后续独立资源核对分别通过。见[观察限制](../../management/testing/results/litellm-multi-two-user-failure-20261106-evidence/observation-review.json)，不把辅助观察写成全无失败。启动阶段高负载和对专属 JVM 的 QUIT 栈诊断按原日志保留；该信号不终止、重启进程或改变就绪判断。

Git HEAD、暂存区字节和本轮范围外的原文件保持；完整核对见 [workspace-audit.json](../../management/testing/results/litellm-multi-two-user-failure-20261106-evidence/workspace-audit.json)。文件保留核对限于 Git 可见常规文件及暂存区，不冒充完整 ignored 文件或卷内容哈希。证据封存后仅作只读哈希/链接复核。

## 剩余边界

通过范围仅为上述受控上游 HTTP 500、部门共享预算释放与双方恢复，不代表全部供应商故障、取消或并发矩阵。取消预留泄漏、writer 排空后崩溃/冷 Redis 连接丢增量、managed 凭据 DELETE 白名单仍待明确授权，未实施修复。生产多 worker 可信入口/正式拓扑、完整人员可信来源、真实许可、国内供应商 CNY/适用费项、存量排空及发布门禁仍开放；不付费、不正式共享切换或发布。

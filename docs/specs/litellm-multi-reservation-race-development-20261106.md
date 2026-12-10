# LiteLLM 双节点预算预留竞争验收（2026-11-06）

当前结论：独立第 1 轮 `a9d30e71` 同次完整退出 0（406.14 秒），专项复核通过。两名员工各持原 Key/thread，经两个实际 Native worker 和共享 Redis，均在原生预留提交前到达测试门。两份实际估值各自可用、合计超限；共同释放后 peer 放行，primary 实际 422/failed，只有一条请求进入合成上游。正常结算后双方均在同一限额下原 Key/thread 恢复 200/completed。仅测试和文档交付，正式及 LiteLLM 全包未完成。

## 交付范围与必要性

既有双员工正常结算、上游失败轮次是在 A 已预留后再发送 B。本批补充两台 Native 都进入“已读取预算与估值、尚未提交原生计数”的竞争窗口，不能用旧串行拒绝证据代替。

新增显式 `TWO_USERS_RACE` 场景及两个测试辅助文件：`native-multi-reservation-race.ts` 编排双方竞争与恢复；`litellm-native-multi-reservation-race.py` 仅在专属测试环境的多重显式开关下，暂停原生 `_reserve_counters` 调度。它记录实际参数和原函数返回，原函数按原参数执行一次，不改估值、限额、原生计数实现或返回值。安装时记录实际原函数文件哈希，两个容器均与封存的固定 Native 源码一致。未改 Native/reference 源文件或 app-server。

已有上游响应门只能暂停推理响应，不能把两台 Native 同时停在预留提交前，所以复用其持有放行请求，并新增上述专属调度门。中继新增仅测试可用的原 Key 指纹到节点映射，避免两个 UI 并发发送争用旧单路由文件；仍使用既有中继和模型请求链。门和观测文件均在本轮专属临时挂载目录，随本轮清理，没有新增生产接口、表、后台任务、采集链、估价器或模型客户端。

六份既有测试文件包含 Compose、测试启动器、中继及双员工用例接线。新增开关默认关闭，原成功、上游失败与默认场景各保留原选择语义；只有双员工分支沿用已有 360 秒 Native 启动等待。本轮未实施生产业务修复，用户已解决的 failed/systemError 关闭问题未重开。

## 同轮原始证据

[元数据](../../management/testing/results/litellm-multi-reservation-race-20261106-evidence/multi_native/native-round1-meta.json)、[原日志](../../management/testing/results/litellm-multi-reservation-race-20261106-evidence/multi_native/native-round1.log)、[原始 JUnit](../../management/testing/results/litellm-multi-reservation-race-20261106-evidence/multi_native/native-round1-junit.xml)、[原始 proof](../../management/testing/results/litellm-multi-reservation-race-20261106-evidence/multi_native/native-round1/e2e-desktop-native-session-164e2-al-employee-threads-recover-chromium/native-session-chain-proof.json)、[同轮来源及产物复核](../../management/testing/results/litellm-multi-reservation-race-20261106-evidence/round1-review.json)、[专项业务复核](../../management/testing/results/litellm-multi-reservation-race-20261106-evidence/round1-race-acceptance.json)。完整哈希与结论见 [final-acceptance.json](../../management/testing/results/litellm-multi-reservation-race-20261106-evidence/final-acceptance.json)。

| 阶段 | 实际结果 |
| --- | --- |
| 竞争前 | 共享部门计数 `0.0000404`；既有 control/preview/adjust API 将限额设为 `0.04508641`。 |
| 两侧进入提交门 | primary 原生估值 `0.03614891`，peer `0.03616507`；每份单独可用，两份合计超限。两侧实际计数参数均含相同部门限额；门内共享计数仍为基线。 |
| 共同释放 | 两侧到达时点均早于释放命令；各自随后执行原函数。peer 实际 pipeline 部门返回 `0.03620547`，primary 返回 `0.07235438`。 |
| 原生准入与回滚 | peer 放行，primary 原生 422/预算标记、原回合 failed。超限的原生增量回滚后共享计数为 `0.03620547`，仅含 peer 正预留；上游总数从 3 增至 4。 |
| 正常结算 | peer 原回合 200/completed，共享计数降至 `0.0000606`，原生估值替换为实际消费。 |
| 双方恢复 | 先 primary、后 peer，各自原 Key/thread 原节点 200/completed，上游总数依次为 5、6；均在恢复额度前、同一限额下。 |
| 收尾 | 既有预算 API 恢复原额度 `1`，两次操作均 SUCCEEDED；原 Budget ID、周期、重置点及最终完整快照保持。 |

原生 pipeline 计数确实短暂超过限额，随后拒绝和回滚；本批证明这一受控竞争下仅一条请求进入上游，不能写成“计数从不超限”。也不声称纳秒级同时执行或覆盖所有调度。正常预留结算以共享计数和请求完成验证，未直接断言本批正常 reservation 的 finalized 标志。顶层旧 `syntheticCalls=2` 是专项前快照，最终专项调用数以 `race.upstreamCounts` 的 `3 → 4 → 5 → 6` 为准，含原有资格/预热，不是供应商账单。

两份原生 Key 与 Java 会话快照（认证版本、身份、归属、模型、完整 Tags、原期限、清理状态）前后一致；两个实际 Desktop 客户端各保持原线程与登录。两个 Native、共享 Redis、中继的容器身份、镜像及 PID 在业务前后保持。两个 Desktop 及其 app-server 子进程均已关闭。通用复核器 `denialAccepted=false` 是未填写旧字段的默认值，实际拒绝以专项复核为准。

## 构建、环境与验证边界

本轮执行前封存 1915 份源码与 569 份产物/输入，同轮结束后的首次来源复核未漂移。随后文档收尾检查发现并清除测试辅助文件一行空行上的两个空格；原运行输入和首次检查失败均保留，[源码收尾核对](../../management/testing/results/litellm-multi-reservation-race-20261106-evidence/post-round-source-qualification.json)确认仅此空白差异，未重跑 Native 业务轮次。实际测试 JAR SHA-256 `93c734289a7b83feed18accee74c0df3f5d8a9ad41ed5d6c1579f4f256e66615`、前端 67 份文件和两侧 Native 已安装源码/挂载探针均匹配；另保留五份原生预留/释放源码快照及哈希。Native 镜像 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`；实际 app-server `codex-cli 0.158.0-alpha.2.1`，二进制 SHA-256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`。

采用 OpenSSL 3.6.2、严格 TLS、模拟许可、合成上游与价格，零付费；这是测试 JAR 双 worker 拓扑，不代表生产镜像多节点或正式共享切换。执行前测试类型检查与四份相关 TypeScript 文件 oxlint 通过；空白清理后受影响文件 lint、Python AST、差异与本地链接检查通过，未重复未受影响的 Desktop 完整基线。原始 JUnit 仅本轮一个实际用例通过。

第 395.95、400.07 秒有两次辅助观察 `CalledProcessError`，驱动仅保存类型和时点，具体命令/退出码及原因未证，原轮次未中断或重启。见[观察限制](../../management/testing/results/litellm-multi-reservation-race-20261106-evidence/observation-review.json)。原业务 proof/JUnit、来源及产物复核分别通过，不能把辅助观察写成全无失败。

收尾首次独立资源核对器误将 `NetworkSettings.Ports` 与基线 `HostConfig.PortBindings` 比较，[失败记录](../../management/testing/results/litellm-multi-reservation-race-20261106-evidence/final-resource-check.json)保留。按原基线同字段[重新只读核对](../../management/testing/results/litellm-multi-reservation-race-20261106-evidence/final-resource-check-corrected.json)通过，亦复现差异仅来自该端口字段形式；原 28 个容器、其中 8 个运行中，身份/状态/镜像/PID/绑定端口均保持，专属容器、网络与卷清空。观察到 48 个卷，未对卷内容作完整哈希。

[最终工作区核对](../../management/testing/results/litellm-multi-reservation-race-20261106-evidence/workspace-audit-final.json)覆盖本批开始时 35834 个 Git 可见常规文件、HEAD 及暂存区字节；既有改动和旧证据保持，不冒充所有 ignored 文件完整保留证明。[首次核对](../../management/testing/results/litellm-multi-reservation-race-20261106-evidence/workspace-audit.json)仅因上述空行空格失败，原记录保留。封存后只读复核哈希与链接。

## 未闭合事项

本批仅闭合上述单次受控双节点准入竞争和双方恢复，不覆盖取消或全部故障/并发矩阵。前批[正常结算](litellm-multi-two-user-budget-development-20261106.md)、[上游失败](litellm-multi-two-user-failure-development-20261106.md)均保留各自独立轮次，不能合并成一次全链通过。取消预留泄漏、writer 排空后崩溃/冷 Redis 丢增量及 managed 凭据 DELETE 白名单仍仅留证、待明确修复授权。生产多 worker 可信入口/正式拓扑、完整人员可信来源、真实企业许可、国内供应商 CNY/适用费项、存量排空与发布门禁继续开放；没有付费调用、发布或共享部署切换。

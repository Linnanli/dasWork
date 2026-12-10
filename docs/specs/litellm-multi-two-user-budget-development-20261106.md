# LiteLLM 双员工共享部门预算验收（2026-11-06）

当前结论：本批仅补测试及文档。第 2 轮 `b1352f69` 在同次完整执行中退出 0（444.46 秒），两名不同员工、两份原 Key、两个真实 Desktop 客户端、两个 Native worker 共享部门预算，完成在途预留、另一节点预算拒绝、正常结算及原 Key/thread 恢复。独立只读业务复核通过。第 1 轮启动超时，未执行预算步骤，原证据保留。正式验收及 LiteLLM 全包未完成。

## 交付与证据范围

新增 `native-multi-two-user-budget.ts`，由现有 `MULTI_NATIVE` 用例显式选择 `MANAGEMENT_NATIVE_MULTI_RESERVATION_SCENARIO=TWO_USERS_SUCCESS`。默认 `TERMINALS` 分支仍保留既有成功、失败、取消场景。本批在两个员工之间验部门祖先 Tag 的共享计数；[前批共享预算](litellm-shared-quota-concurrency-development-20261105.md)和[前批双 Key 权限](litellm-multi-two-key-permissions-development-20261106.md)分别是同一员工的多个客户端，不能替代本批，也不能拼为一次全链。

第 1 轮已结束、清理、核对输入后，才为新分支把两个 Native 依赖顺序启动的合并等待窗口由 240 秒改为 360 秒；其他分支仍为 240 秒。严格 TLS、健康检查、业务超时及业务规则未放宽。没有修改生产 Main、AI-free client、Java、Native 或模型客户端。

| 独立轮次 | 实际结果 | 范围 |
| --- | --- | --- |
| 1 / `63c4ad87` | Playwright/驱动退出 1，274.04 秒 | 隔离 Docker 启动超时；主 Native 后来健康、peer 尚在启动。无业务 proof、无运行中产物复核，不认作预算失败或通过。 |
| 2 / `b1352f69` | Playwright/驱动退出 0，444.46 秒 | 同次完整执行通过；原始 JUnit 一项通过；来源/产物和专项业务复核通过。 |

原始入口：[首轮日志](../../management/testing/results/litellm-multi-two-user-budget-20261106-evidence/multi_native/native-round1.log)、[首轮只读复核](../../management/testing/results/litellm-multi-two-user-budget-20261106-evidence/round1-review.json)、[第二轮日志](../../management/testing/results/litellm-multi-two-user-budget-20261106-evidence/multi_native/native-round2.log)、[第二轮元数据](../../management/testing/results/litellm-multi-two-user-budget-20261106-evidence/multi_native/native-round2-meta.json)、[第二轮原始 JUnit](../../management/testing/results/litellm-multi-two-user-budget-20261106-evidence/multi_native/native-round2-junit.xml)、[同轮原始 proof](../../management/testing/results/litellm-multi-two-user-budget-20261106-evidence/multi_native/native-round2/e2e-desktop-native-session-c0bad-ver-after-normal-settlement-chromium/native-session-chain-proof.json)、[专项独立复核](../../management/testing/results/litellm-multi-two-user-budget-20261106-evidence/round2-budget-acceptance.json)。最终证据清单见 [final-acceptance.json](../../management/testing/results/litellm-multi-two-user-budget-20261106-evidence/final-acceptance.json)。

## 第二轮实际通过

- 两名员工各有独立 Java 会话及 Native Key 指纹，归属不同原生 User；直属 Team、完整祖先 Tags 和原模型权限一致。两份 Key、认证版本、归属、模型权限、原期限及各自原线程在预算段保持。
- A 经 primary 的真实请求在合成上游响应门处等待。实际原生预留为 `0.036147900000000004`，共享计数从 `0.00004039999999999` 增至 `0.03618829999999999`。
- 经既有预算 control/preview/adjust 明确把部门额度调为 `0.04522528`。B 使用自己的原 Key/thread 经 peer 实际返回 422、预算标记及原回合 failed；执行断言确认零新增上游，A 仍在途，原 reservation ID 和计数不变。
- 释放 A 后实际 200/completed，原共享计数结算至 `0.00006059999999998`。B 在尚未恢复额度时，通过同一 peer、原 Key/thread 实际 200/completed；限额、Budget ID、周期及重置点保持。最后通过既有预算 API 恢复原额度 `1`，操作 SUCCEEDED。
- 四个拓扑服务（两个 Native、共享 Redis、中继）的容器身份、镜像及 PID 保持。两个 Desktop 客户端及其 app-server 子进程均已退出；两个独立轮次的原 28/8 容器身份、状态、端口及 PID 保持，专属容器、网络、卷均清空。未重启用户应用，未清理其他测试资源。

HTTP 开始时 observer 留存的 reservation 快照仍为 `finalized=false`；正常结算结论来自 completed 终态及原共享计数下降，不把该快照写成直接观察到 finalized。顶层 `syntheticCalls=2` 是进入专项前的快照，不是全轮最终调用总数；零额外上游由实际执行的专项断言及检查点证明。通用 `round2-review.json` 的旧 `denialAccepted=false` 是该字段未填写的默认值，专项 422 结论以 `round2-budget-acceptance.json` 为准。

## 源码、构建与环境

两轮分别封存 1913 份源码、569 份构建输入/产物；同轮前后均无漂移。第二轮在运行中核对实际测试 jar SHA-256 `93c734289a7b83feed18accee74c0df3f5d8a9ad41ed5d6c1579f4f256e66615`、67 份前端文件和两个 Native 的实际安装源码/挂载探针。Native 固定为 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`；实际 app-server 为 `codex-cli 0.158.0-alpha.2.1`，二进制 SHA-256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`。OpenSSL 3.6.2，严格 TLS；模拟企业许可、合成响应/价格，零付费。

本批是既有测试 JAR/前端构建及双 worker 隔离拓扑，未使用生产前后端镜像替代测试产物，不能写成生产双节点整链。生产单 worker 合同及[前批生产镜像结果](litellm-production-native-images-development-20261105.md)各自保持。没有新增估价器，预留值来自实际 Native。

`npm run test:typecheck` 及三份相关测试文件 oxlint 通过；六个 Python 复核/封存脚本 AST 检查及相关差异检查通过。未重复未受影响的 Desktop 完整基线。第一次复查误传不存在的 `tsconfig.test.json`，TS5058 原日志保留，随后使用项目 `test:typecheck` 命令退出 0；最初复制路径/输出句柄缺失的工具问题见 [setup-observation.txt](../../management/testing/results/litellm-multi-two-user-budget-20261106-evidence/setup-observation.txt)，未冒充成功。第二轮启动中对本轮已核验标签的 JVM 执行过 QUIT 栈诊断，不终止进程、不重启或改变就绪判断；原脱敏栈与信号记录保留。

## 仍未完成

本批只闭合不同员工共享部门预算的正常结算/拒绝恢复路径；未重验失败/取消矩阵、故障或注销删除。用户已解决的 failed/systemError 关闭问题不重开。

[取消预留泄漏](litellm-shared-quota-concurrency-development-20261105.md)、[writer 排空后崩溃](litellm-writer-crash-development-20261106.md)、[Redis 冷连接 Tag 增量丢失](litellm-writer-redis-recovery-development-20261106.md)以及 managed 凭据 DELETE 白名单修复仍待明确授权，本批没有实施。完整人员可信来源、正式多节点入口/切换、真实企业许可、国内供应商 CNY/费项、存量退出责任及发布门禁继续开放；缺少来源仍为未知/未接入，未付费、未共享切换或发布。

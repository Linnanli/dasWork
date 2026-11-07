# LiteLLM 兄弟部门共享祖先预算竞争接线（2026-11-06）

当前结论：本批仅测试接线和文档交付，类型检查、相关 lint、用例发现及差异检查通过；实际 Native 竞争、叶子隔离、回滚和恢复均未验。第 1 轮 `d86c31b0` 驱动退出 2，停在 Docker 只读预检 30 秒超时，Playwright 和任何 Docker 变更均未开始；后续服务端 version、容器列表各 30 秒超时，另一次服务端只读等待 90 秒仍超时。这是当前环境响应阻碍，不是应用业务失败或通过，也不否定前批完整构建结果。正式及 LiteLLM 全包未完成。

## 交付与验收目标

现行[预算设计 EB02/EB03](litellm-enterprise-budget-design.md)要求全祖先约束、兄弟部门不串叶子以及实际拓扑并发。前批[同部门竞争](litellm-multi-reservation-race-development-20261106.md)只覆盖相同直属部门路径，本批补充显式 `TWO_USERS_ANCESTOR_RACE`：两名员工分别在兄弟部门，各有独立直属 Team、叶子 Tag/Budget，完整路径为根部门 → 共同父部门 → 各自叶子。仅调共同父部门额度，保持两个叶子预算身份、限额、周期与重置点。

复用已有 `native-multi-two-user-budget.ts`、`native-multi-reservation-race.ts`、原生提交调度门、上游响应门和按 Key 指纹选节点的中继；未新增生产接口、持久化状态、表、后台任务、采集链、估价器或模型客户端。四份既有测试文件修改为新场景接线和分支核对，Compose、原生调度门及生产代码未改。新增的是同一测试编排的部门路径与预算目标输入，不增加另一套执行或计价实现。旧同部门成功、失败和竞争场景保留原选择语义，其未受影响检查未重跑。

待实际执行的验收条件如下，当前均只代表用例断言，不能写成已观察结果：

| 项目 | 实际执行必须证明 |
| --- | --- |
| 可信路径 | 两个实际 Desktop 客户端、原 Key/thread、不同直属 Team、三级完整 Tags；原权限、认证版本及各自原期限保持。 |
| 共同祖先准入 | 两个 Native 都在原生提交前到达门；实际估值各自可用、合计超限；共同释放后仅一条进入上游，另一条实际预算拒绝并有可信终态。 |
| 叶子隔离 | 拒绝回滚后仅胜出员工自己的叶子保留预留，另一叶子回到各自基线；正常结算只增加胜出叶子的实际消费。 |
| 双方恢复 | 不先恢复额度，双方各自原 Key/thread 续聊成功；共同祖先计数与两个叶子计数之和一致，两个叶子独立预算快照保持。 |
| 收尾 | 既有 control/preview/adjust API 恢复原祖先额度，身份/周期/消费不被清零；核对 worker、Redis、中继及原资源，清理本轮专属资源。 |

原生计数可能先增至超限后拒绝回滚，验收以准入和实际回滚结果为准，不承诺计数从不瞬时超限。用户已解决的 failed/systemError 关闭问题未重开。

## 本轮实际证据

第 1 轮没有 runtime seal、运行元数据、业务 proof 或 JUnit；[原预检状态](../../management/testing/results/litellm-multi-ancestor-race-20261106-evidence/multi_native/native-round1-preflight-blocked.json)和[同轮终止核对](../../management/testing/results/litellm-multi-ancestor-race-20261106-evidence/round1-preflight-review.json)保留驱动退出 2、未启动用例/变更的范围。预检仅记录 30 秒超时，未记录其三个只读命令中哪一个超时，不能倒推唯一命令。原驱动日志为空，保持原样。

[后续只读诊断](../../management/testing/results/litellm-multi-ancestor-race-20261106-evidence/docker-preflight-diagnostic.json)实际记录：`docker context show` 退出 0、`desktop-linux`；`docker version` 服务端和 `docker ps` 分别 30 秒超时。[本机进程及 socket](../../management/testing/results/litellm-multi-ancestor-race-20261106-evidence/docker-local-state.json)可见，不证明服务端健康；[一次有界等待](../../management/testing/results/litellm-multi-ancestor-race-20261106-evidence/docker-server-bounded-wait.json)记录服务端版本查询 90 秒超时。没有重启 Docker、VM、用户应用或现有容器，没有进行镜像下载、正式共享切换或付费调用。由于无法读取服务端，本轮没有重新证明原容器当前 PID/状态；不拿前批 28/8 容器保持结果补认当前环境。

[本机版本探针](../../management/testing/results/litellm-multi-ancestor-race-20261106-evidence/local-runtime-preflight.json)核对 workspace 内 manifest 与实际 `codex-cli 0.158.0-alpha.2.1`，二进制 SHA-256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`，OpenSSL 3.6.2。版本命令退出 0，有一条沙箱拒绝创建 PATH 别名的警告，原文保留；没有推理或 thread 启动。当前场景仍配置严格 TLS、固定 Native 镜像和模拟企业许可/合成上游，但本轮未启动服务、未实测安装镜像、TLS 握手或运行产物，不能将预期配置写成实际验证。

[静态检查](../../management/testing/results/litellm-multi-ancestor-race-20261106-evidence/static-before-run.json)记录测试类型检查、四份测试文件 oxlint、差异均退出 0；[用例发现](../../management/testing/results/litellm-multi-ancestor-race-20261106-evidence/test-discovery.json)实际选择一个兄弟部门祖先预算用例，显式 `--list --reporter=list`，未执行用例且没有覆盖 JUnit。首次提取运行环境时的[准备脚本断言失败](../../management/testing/results/litellm-multi-ancestor-race-20261106-evidence/test-discovery-preparation-failure.json)保留，原因是解析器仅接纳 label 变量、漏接 scenario；当时尚未调用 Playwright。修正准备脚本后发现通过，未改业务或测试输入。Python AST、最终差异和链接核对见[工作区核对](../../management/testing/results/litellm-multi-ancestor-race-20261106-evidence/workspace-audit.json)。没有重建未改动的 Desktop/Java，也未重复完整 Desktop 基线。

一次文档批量更新脚本在解析期出现 Non-UTF-8 SyntaxError，未修改入口文档或测试输入；[原准备失败](../../management/testing/results/litellm-multi-ancestor-race-20261106-evidence/documentation-preparation-failure.json)保留，具体编码原因未证，随后以直接差异更新完成，不归为应用失败。

本批开始时封存 36082 个 Git 可见常规文件的内容哈希，最终核对 HEAD、暂存区、范围外原文件和前批证据保持；这不是所有 ignored 文件或卷内容完整哈希。原始改动及本批失败均保留，无暂存、提交、清理或重置。最终范围与全部文件哈希见 [final-acceptance.json](../../management/testing/results/litellm-multi-ancestor-race-20261106-evidence/final-acceptance.json)，封存后仅作只读复核。

## 下一步与剩余边界

Docker 服务端恢复后，新建证据目录和专属 run ID，运行当前显式场景；先看原生实际结果，再独立核对源码/产物、业务事实和资源收尾，不改写本批失败或封存目录。当前阻碍是本机 Docker 服务端响应，未将其归因于应用、证书或业务预算，也不自行重启受保护环境。

前批同部门竞争、正常结算及上游失败仍按各自独立轮次成立，本批静态通过不扩大其范围。取消预留泄漏、writer 排空后崩溃/冷 Redis 丢增量和 managed 凭据 DELETE 缺口继续待明确修复授权；完整人员可信来源、正式多 worker 可信入口/拓扑、真实许可、国内供应商 CNY/适用费项、旧存量排空与发布门禁仍开放，当前完整目标保持未完成。

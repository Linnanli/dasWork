# LiteLLM 兄弟部门祖先预算恢复环境后联验（2026-11-06）

当前结论：用户重启 Docker 后服务端恢复响应，本批独立执行两轮，均未通过，预算竞争、叶子隔离及双方原 Key/thread 恢复仍未验。第 1 轮停在 Desktop 登录处理中，第 2 轮在部署夹具准备阶段超时；不将前批同部门通过或本批产物核对通过补认为祖先预算通过。另完成隔离核对器的局部简化及实际无网络源码读取验证。正式和 LiteLLM 全包仍未完成。

## 交付范围与环境

复用[前批已接好的场景](litellm-multi-ancestor-race-development-20261106.md) `TWO_USERS_ANCESTOR_RACE`，两名员工分别属于兄弟部门，保留不同直属 Team/叶子 Tag，竞争共同祖先预算；目标仍是实际竞争拒绝、叶子隔离、回滚、原 Key/thread 恢复及资源收尾。本批四份测试输入哈希与前批静态通过版本相同，没有改断言、期限、重试或跳过，没有生产、Native、Compose、模型客户端或统计口径改动。

Docker 29.2.1 在[只读恢复预检](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/docker-recovery-preflight.json)中响应。重新采集用户重启后的 28 个原容器、8 个运行中容器、48 个卷；不拿重启前 PID 作为本批基线。实际固定 Native 镜像 ID 为 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`。使用隔离测试 JAR、模拟企业许可及合成上游，严格 TLS、OpenSSL 3.6.2，零付费调用；未构建新镜像、重启用户应用或切换共享部署。

[启动前二进制检查](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/local-runtime-preflight.json)确认 workspace 实际 `codex-cli 0.158.0-alpha.2.1` 与 manifest 一致，SHA-256 为 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`。版本探针退出 0，保留沙箱拒绝 PATH 别名创建的警告；该警告不是模型推理失败。

## 两轮独立结果

| 轮次 | 原始结果与通过范围 | 未验范围 |
| --- | --- | --- |
| 第 1 轮 `b65f93d2` | 驱动及用例退出 1，408.94 秒。真实员工、预算主体、Provider 启用及模型授权准备通过；同轮测试 JAR、前端、双 Native 固定镜像/源码和提交门安装核对退出 0。Desktop 登录页面处于处理中，原 15000ms 账户按钮断言失败；未观察到登录 HTTP 失败码。 | 未到原生推理、第二员工及预算竞争；不能将登录等待视为已修复账户按钮问题复发，也不能追认旧初始 HTTP 400 根因。 |
| 第 2 轮 `c81e2ad4` | 前轮结束并完成只读复核、资源清理后，以新 run ID、相同输入及期限独立执行。驱动退出 1，517.19 秒；deployment 夹具在 480000ms 准备期限内未完成，业务用例未进入，没有业务 proof。 | 同轮运行产物核对退出 1，不能复用第 1 轮产物核对作为本轮完整核对；祖先预算整组仍未验。 |

原始日志、JUnit、封存输入及[第 1 轮复核](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/round1-review.json)、[第 2 轮复核](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/round2-review.json)保留。两轮复核分别退出 0，只表示接受失败证据及源码/产物未改、资源收尾；`businessAccepted=false`。第 1 轮缺失未启动 app-server 的关联关闭文件所导致的两条 soft 断言失败保留，没有删除断言。两轮各自的辅助观察异常也保留；其仅有类别的记录不推断唯一命令或原因。

## 环境诊断与核对器修正

第 1 轮的 8 核宿主一分钟负载最高约 217.814，结束后回落至约 12.219 才提交第 2 轮；第 2 轮再次最高约 389.702。[第 1 轮定位](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/round1-failure-analysis.json)、[只读内存与容器状态](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/round2-load-diagnostic.json)和[只读 Docker 诊断](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/round2-docker-capacity-diagnostic.json)保留：Docker info 查询 15 秒超时，peer 状态仍记录为 healthy 但末次健康探针未成功，stats 查询可响应。这些是环境不稳定的观测，登录/启动失败的唯一原因尚未证明，不能统称 Docker 全局不可用、TLS 错误或业务预算错误。

第 2 轮运行产物核对器在额外启动 Python 并 `import litellm` 读取 `proxy_server.py` 哈希时退出 137；没有足够证据将其判定为 OOM。两轮完全终止并完成同轮复核后，仅修改本批证据目录中的 `runtime-check.py`：把该文件纳入原有 `importlib.metadata.distribution().locate_file()` 源码快照，复用各节点已读哈希，删除两个额外完整包导入进程。比较目标和期望哈希保留；无新业务层、状态、接口或降级。原核对器和两轮运行时快照保持，见[变更资格说明](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/verifier-qualification.json)。这不是已证明的登录/启动根因修复。

[独立镜像读取验证](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/verifier-image-probe.json)使用同一固定镜像、专属单进程、无网络和只读文件系统，退出 0，1.404 秒；实际哈希与仓库期望及第 1 轮两个节点的原始读取值相同。仅证明新的分发路径读取正确，不代表简化后的整套产物核对或预算整链已通过。本轮没有启动第三轮整链。

## 保留、验证与下一步

两轮分别封存 1915 份源文件和 569 份产物，各自复核均无哈希变化。未重复前批未受影响的 Desktop 全量基线、测试类型检查和 lint；本批核对器 Python AST 通过，文档差异/链接与工作区核对见[首次严格审计](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/workspace-audit.json)及[最终严格审计](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/workspace-audit-final.json)。开始时保留 36125 个 Git 可见常规文件哈希，HEAD 和范围外工作树内容保持；不宣称所有 ignored 文件或卷内容已哈希。

初始索引保持项没有通过，不能写成整轮暂存区不变。两轮封存的完整暂存条目摘要不同，当前暂存条目与第 2 轮开始时相同，表明变化已发生在两轮封存之间；原因未证。本批没有执行暂存、提交、重置或回写索引。原严格审计失败、观察到的索引副本和完整暂存条目另存，见[索引核对](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/index-content-qualification.json)；不撤销中途新增的暂存，也不借后续一致性追认初始索引不变。最终范围解释见[审计说明](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/workspace-audit-qualification.json)。

每轮专属资源均已清空；单进程镜像读取探针也自动删除。[最终资源核对](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/final-resource-check.json)以用户重启后的基线核对原容器身份/镜像/状态/PID/端口和各专属 run ID，不删除其他资源。全部证据以 [final-acceptance.json](../../management/testing/results/litellm-multi-ancestor-race-resumed-20261106-evidence/final-acceptance.json)封存；前批超时、两轮失败及原证据日期保持，不拼成整链通过。

下一步先确认环境负载和服务响应适合执行，再在新的独立轮次使用简化核对器运行原场景；实际结果未证明前，祖先预算竞争、隔离和双方恢复保持未验。用户已再次明确 Tag writer 继续仅保留证据和方案 C 提案，不实施持久在途记录或去重回执；取消预留及 managed 凭据 DELETE 等原授权边界也未改变。可信人员/历史来源、真实许可、CNY 费用、正式拓扑、旧存量责任与发布门禁仍开放。

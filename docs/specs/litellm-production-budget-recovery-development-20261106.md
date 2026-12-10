# LiteLLM 生产镜像预算拒绝与原会话恢复（2026-11-06）

当前结论：只补隔离测试及文档；两份实际生产镜像的单 Native 预算调零、原生拒绝、明确恢复原额度、原 Key/thread 续聊与注销清理，在第 2 轮同次完整通过。第 1 轮因额外错误测试前提失败，原证据单独保留。本批不修改生产业务规则，不重开已解决的 failed/systemError 关闭问题，正式验收及 LiteLLM 全包仍未完成。

## 开发交付

独立 `NATIVE_PROFILE` 新增显式 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=BUDGET_RECOVERY`，仅允许固定生产镜像模式；默认仍为 `NORMAL`。新夹具复用现有预算 control/preview/adjust/operation API，读取 Native Budget 核对实际结果；不直接写预算数据库。桌面推理继续经过实际 Renderer/Main/锁定 Codex app-server，Native 测试观察器仅新增固定预算失败分类，不记录 Key 值或请求正文。

验收围绕原 Key、认证版本、各自原期限、User/Organization/Team/完整 Tags、模型权限、原 thread，以及 backend/frontend/Native 三个服务的身份和 PID。每次新回合核对实际 `thread/resume`、对应 thread/turn 的原生终态、Native HTTP 状态和上游调用数。不新增业务 API、持久化状态、模型客户端或采集链，也不改 TLS、预算及权限规则。

两版测试类型检查、定向 oxlint 和 Python 语法检查退出 0，差异检查通过。没有 Desktop 生产代码或协议改动，不重复未受影响的完整 Desktop 基线。

## 构建与环境

| 输入 | 实际值 |
| --- | --- |
| 后端生产镜像 | `sha256:04eef48257d443c17a452ecbdae880f375e67302da8e7af43406caa2a0cddc6c` |
| 前端生产镜像 | `sha256:809ca757b0eafe22efc8aac180fb1801e7c68b5f420fc73ba1cb94d4551cd4fc` |
| 镜像内 jar SHA256 | `cd08794cee96c88535ec6febf702394a89b3514239389b2e1dba46de2988848c` |
| 固定 Native 镜像 | `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53` |
| app-server | `codex-cli 0.158.0-alpha.2.1`；二进制 SHA256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e` 与 manifest 核对 |
| 安全及费用 | OpenSSL 3.6.2 严格 TLS、独占临时证书/数据库/数据卷；模拟企业许可、本地合成上游，零付费 |

本轮复用[前批完整构建及普通 profile 证据](litellm-shared-quota-concurrency-development-20261105.md)的实际镜像，启动禁止重建及拉取；没有重新构建，也不拼接前批正常聊天结果作为本轮通过。初次启动及既有合成价格步骤重启后，实际镜像、生产 jar、68 个前端文件、Native 安装/挂载源码均核对。Spring profiles 为 `management,enterprise,enterprise-native`；网关配置来自实际生产 profile，未由 `SPRING_APPLICATION_JSON` 注入替代；合成价格配置仍限于测试。

## 本机验收

第 2 轮标签 `6e7bc2a1`，单 worker、零重试，实际进程 281.28 秒退出 0，原始 JUnit 一项通过。1909 份源码、569 份宿主构建/测试缓存产物保持；实际生产预期取自镜像封存记录，不用宿主测试 jar/dist 替代。独立只读验收退出 0，本轮未记录辅助观察错误。

| 同次步骤 | 实际结果 |
| --- | --- |
| 正常员工登录、模型选择及首次聊天 | 原生 Key READY，配置时长 86400 秒，聊天 completed，六张旧执行表均零行 |
| 明确部门额度由原值 1 调零 | preview 无阻碍，adjust operation SUCCEEDED，Native Budget 实值 0，原 Budget ID、月周期和重置点保持 |
| 原 thread 请求 | Native 带 Bearer、HTTP 422、`NATIVE_BUDGET_EXCEEDED`；对应 turn failed，8729 毫秒，新增上游 0 |
| 明确恢复原额度 1 | 另一个 operation SUCCEEDED；原 Budget ID、周期、重置点保持 |
| 原 Key/thread 再请求 | 实际 thread/resume；Native 200，对应新 turn completed，7658 毫秒，新增合成上游 1 |
| 正常账户菜单注销 | 原 Key 清理 CONFIRMED、Native Key 数 0、原 Java 会话撤销；注销新增推理 0 |

两次预算请求均保留同一原 Key、认证版本、各自原期限、归属、完整 Tags、模型权限和原 thread；三个服务身份/PID 在预算段保持。global initialize 包含普通连接与探测，不将其次数当成会话替换判据；本批没有宣称全部 app-server 连接/子进程在各回合间相同，也不主张全节点即时传播。

Desktop 与本轮 app-server 进程均退出。原 28 个容器、8 个运行容器的身份、镜像、状态、PID、端口保持，专属容器/网络/卷为空，已观测的两个数据卷均不存在。HEAD、暂存区及本批以外的原证据字节保持；保护审计和最终清单见[证据入口](../../management/testing/results/litellm-production-budget-recovery-20261106-evidence/README.md)。

## 保留的失败与证据边界

第 1 轮 `73f12c90`，243.38 秒退出 1。调零、Native 422/failed/零上游和身份检查已到达，但测试额外要求全局 initialize 包数不变，实测 10→11，恢复和注销未执行。`NativeCodexRunDriver` 在独立 run 获取 client，并在 finally disconnect；该计数不是 Key/thread 或服务进程身份。只修测试前提，记录计数并核对实际 resume。两轮来源、日志、proof 和原始 JUnit 分开保存；不把第 1 轮局部通过拼入第 2 轮。第 1 轮另有一次仅记录 CalledProcessError 的辅助观察错误，缺具体检查点、原因未证；记录保留，第 2 轮已增加观察阶段分类。

本批原始入口：[第 2 轮元数据](../../management/testing/results/litellm-production-budget-recovery-20261106-evidence/native_profile/native-round2-meta.json)、[原始业务 JUnit](../../management/testing/results/litellm-production-budget-recovery-20261106-evidence/native_profile/native-round2/junit.xml)、[独立验收](../../management/testing/results/litellm-production-budget-recovery-20261106-evidence/round2-independent-acceptance.json)、[第 1 轮失败复核](../../management/testing/results/litellm-production-budget-recovery-20261106-evidence/round1-failure-review.json)。

## 正式验收及剩余阻碍

本机仅闭合实际生产镜像的所选单节点预算拒绝/恢复/注销，不覆盖完整生产故障/并发矩阵或正式拓扑。前批双 Native/共享 Redis、权限及统计证据保持各自独立日期与范围。

Responses 取消预占、writer 排空后崩溃恢复、managed 凭据 DELETE 的待授权修复仍未实施。完整人员/可信历史来源、组织上海自然日聚合及 writer 完整性、正式 host/入口清单及存量 Key/UNKNOWN/CSV 排空、原助手首聊天 HTTP 400 的具体触发仍开放。真实企业许可、国内供应商 CNY/适用费项及发布门禁未验。没有提交、共享切换、发布安装、付费调用或重启用户应用。

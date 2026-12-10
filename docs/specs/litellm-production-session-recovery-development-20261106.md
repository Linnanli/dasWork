# LiteLLM 生产镜像会话检查故障与原会话恢复（2026-11-06）

当前结论：本批只补隔离测试及文档。实际生产前后端镜像、单 Native 的真实 Java 会话检查故障拒绝、原 Key/thread 恢复和注销清理，在第 2 轮同次完整退出 0；独立只读复核 v3 通过并保留一次辅助健康探针失败限制。第 1 轮及前两版复核器的失败分别保留。不修改生产业务规则，不重开用户已解决的 failed/systemError 关闭问题；正式及 LiteLLM 全包仍未完成。

## 开发交付

独立 `NATIVE_PROFILE` 新增显式 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=SESSION_CHECK_RECOVERY`，仅允许固定生产镜像模式；默认仍为 `NORMAL`。复用现有原生请求闸门：实际 Renderer/Main/锁定 Codex app-server 的原线程请求先到 Native，才暂停有本轮归属标签的原 Java 容器；释放请求后由实际 Native 策略执行会话检查。未伪造 Hook 响应或更改策略，未新增模型客户端、业务接口、持久状态或采集链。

暂停期间只读实际数据库、容器和已捕获协议事件；恢复后重新核对受账户校验保护的聊天列表。五个阶段核对原 Key、认证版本、各自原期限、User/Organization/Team/完整 Tags、模型权限及三个服务的身份/PID；每次请求核对原 thread/resume、对应 thread/turn 的原生终态、Native 分类和合成上游增量。不要求不同独立 run 的全局 initialize 数或全部 app-server 子进程相同。

两版测试类型检查、定向 oxlint、Python 语法检查均退出 0；差异检查通过。没有 Desktop 生产源码、AI-free client 或协议改动，不重复未受影响的完整基线。

## 构建与环境

| 输入 | 实际值 |
| --- | --- |
| 后端生产镜像 | `sha256:04eef48257d443c17a452ecbdae880f375e67302da8e7af43406caa2a0cddc6c` |
| 前端生产镜像 | `sha256:809ca757b0eafe22efc8aac180fb1801e7c68b5f420fc73ba1cb94d4551cd4fc` |
| 镜像内 jar SHA256 | `cd08794cee96c88535ec6febf702394a89b3514239389b2e1dba46de2988848c` |
| 固定 Native 镜像 | `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53` |
| app-server | `codex-cli 0.158.0-alpha.2.1`；二进制 SHA256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e` 与 manifest 核对 |
| 安全及费用 | OpenSSL 3.6.2 严格 TLS、临时证书/数据库/数据卷；模拟企业许可、本地合成上游，零付费 |

复用[前批完整生产构建](litellm-shared-quota-concurrency-development-20261105.md)的封存镜像，启动禁止重建/拉取；本批没有重新构建。实际生产 Compose 及 enterprise-native overlay，Spring profiles 为 `management,enterprise,enterprise-native`，网关配置来自生产 profile，未通过 `SPRING_APPLICATION_JSON` 替换。初次和既有合成价格步骤重启后均核对镜像、生产 jar、68 个前端文件及 Native 安装/挂载源码；宿主测试 jar/dist 不作为预期。另只读实际运行的 `session.py`/`control.py`，哈希与当前源码匹配。本批不把前批正常/预算/双节点结果拼入同次通过。

## 本机验收

第 2 轮标签 `7fa2c9d1`，单 worker、零重试，实际进程 273.09 秒退出 0，原始 JUnit 一项通过。1910 份源码和 569 份宿主构建/缓存产物保持；独立 v3 只读核对同一轮原始证据通过。

| 同次步骤 | 实际结果 |
| --- | --- |
| 正常登录、选模、首次聊天 | 原生 Key READY、时长 86400 秒、completed，六张旧执行表零行 |
| 原线程请求到 Native 后暂停原 Java | 实际 thread/resume、turn/started；请求先到 Native 闸门，再暂停原容器 |
| Java 暂停中释放实际请求 | 带 Bearer，Native 400/`NATIVE_SESSION_CHECK_UNAVAILABLE`，对应 turn failed；新增上游 0，无成功答复 |
| 恢复原 Java 容器并明确重试 | 同一 Key/thread，实际 thread/resume；新 turn 200/completed，新增合成上游 1 |
| 正常账户菜单注销 | 原 Key 清理 CONFIRMED、Native Key 数 0、原 Java 会话撤销；注销新增推理 0 |

五阶段原 Key/认证版本/期限/归属/Tags/模型权限保持。故障与恢复段 backend/frontend/Native 的原容器和 PID 分别保持为 `abc182a40839`/95742、`54081f3fe9b8`/91500、`529f8deab81d`/87833；Java 仅 paused 标记发生预期变化。暂停期间不请求聊天列表，协议中实际 turn 所属 thread 保持，恢复后列表仍只有原 thread。故障请求记录的 18445 毫秒包含测试闸门等待和观察，不作为网关时延指标。

Desktop 与本轮 app-server 进程均退出。原 28 个容器、8 个运行容器的身份、镜像、状态、PID、端口保持；专属容器/网络/卷为空，两个已观测数据卷均不存在。HEAD、暂存区和本批以外的原证据保持，见[证据入口及保护审计](../../management/testing/results/litellm-production-session-recovery-20261106-evidence/README.md)。

## 保留的失败及限制

第 1 轮 `5c8de7b4`，259.25 秒退出 1。请求已到 Native 原线程闸门；暂停 Java 后，测试额外读取聊天列表，经过 `workbenchHistory`/`TaskService.authenticated()` 调用原账户核验，失败后工作台不可用，IPC 返回“请重新登录后使用工作台”。尚未释放 Native 闸门，未完成故障拒绝、恢复及注销；退出过程中观察到 Native 499。只修观察方式，不修改账户安全规则。首轮 203 个文件及其原始 JUnit/日志/proof 封存保持；另一次 `OWNED_BACKEND_LOGS` 辅助采样退出 1 的具体原因未证。

第 2 轮另有 270.08 秒时 `OWNED_NATIVE_HEALTH` 辅助探针 CalledProcessError/退出 1，具体原因未证，不能写成全部辅助观察通过。业务 JUnit、Native 原始分类/终态/上游差值、五阶段事实与最终资源清理独立核对均通过。初版复核器 v1 因本机 Python 不兼容 PostgreSQL 五位小数时间戳失败；v2 修正解析后所有业务及源码事实通过，但额外要求零辅助采样失败，因该保留记录失败。v3 明确保留限制并只读复核原始数据通过；三版源码/失败报告均保留，未重跑或改写业务证据。

原始入口：[第 2 轮元数据](../../management/testing/results/litellm-production-session-recovery-20261106-evidence/native_profile/native-round2-meta.json)、[原始业务 JUnit](../../management/testing/results/litellm-production-session-recovery-20261106-evidence/native_profile/native-round2/junit.xml)、[v3 独立复核](../../management/testing/results/litellm-production-session-recovery-20261106-evidence/round2-independent-acceptance-v3.json)、[第 1 轮失败复核](../../management/testing/results/litellm-production-session-recovery-20261106-evidence/round1-review.json)。

## 正式验收及剩余阻碍

本机仅闭合实际生产镜像的所选单 Native 会话检查故障/原会话恢复/注销；不覆盖全部账户刷新、完整生产故障/并发矩阵、正式部署或辅助健康探针可靠性。前批预算、双 Native/共享 Redis、权限及统计结果保留各自日期和范围。

Responses 取消预占、writer 排空后崩溃恢复、managed 凭据 DELETE 三项待授权修复仍未实施。完整人员/可信历史来源、组织上海自然日聚合及 writer 完整性，正式 host/入口/责任人和存量 Key/UNKNOWN/CSV 排空，原助手首聊天 HTTP 400 的具体触发仍开放。真实企业许可、国内供应商 CNY/适用费项及发布门禁未验。未提交、共享切换、发布安装、付费调用或重启用户应用。

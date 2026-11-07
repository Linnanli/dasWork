# 生产镜像注销后的实际会话拒绝（2026-11-06）

当前结论：本批仅补测试及文档。独立第 1 轮 `c2e7a916` 同次完整退出 0（271.55 秒），同轮只读复核通过：真实 Desktop/app-server 原线程请求已到网关，正常注销后原 Key 仍在且未到期，释放该请求得到原生 HTTP 400／`NATIVE_SESSION_CHECK_UNAVAILABLE`，零上游；恢复删除入口后同一 Key 清理 CONFIRMED。客户端发出原回合 `turn/interrupt`，未观察到该回合终态，不写成 failed。正式、完整生产故障矩阵及 LiteLLM 全包仍未完成。

## 开发交付与边界

新增显式 `LOGOUT_REJECTION` 生产镜像场景。复用已有网关接收等待、正常账户注销、删除入口 503 和清理恢复测试；在 PENDING 观察后增加可选测试回调，释放原始收到的请求，再继续既有清理流程。旧场景不传回调，执行路径保持。

真实模型请求仍由 Renderer→preload/Main→锁定 Codex app-server→Native 发出。测试不提取 Key 明文、不新增模型客户端，不在注销后伪造请求；只保留原先已经收到的同一请求体供原生解析，随后原生认证及 Session Hook 按原代码执行。既有等待上限、请求体大小限制、归属/TLS 目录校验保持。

Main 负责签出及取消本机执行；Java 负责正常会话的撤销和当前归属检查；Native 负责 Key 认证、上游前 Hook 与 Key 删除。此批没有修改生产接口、业务规则或状态表，没有新建服务、后台任务或采集链。Session Key 清理与待授权的 managed 凭据 DELETE 白名单问题保持独立；用户已解决的 failed/systemError 关闭问题不重开。

## 源码、构建与环境

| 项目 | 本轮条件 |
| --- | --- |
| 生产后端 | `sha256:04eef48257d443c17a452ecbdae880f375e67302da8e7af43406caa2a0cddc6c` |
| 生产前端 | `sha256:809ca757b0eafe22efc8aac180fb1801e7c68b5f420fc73ba1cb94d4551cd4fc` |
| 镜像内 jar | `cd08794cee96c88535ec6febf702394a89b3514239389b2e1dba46de2988848c` |
| Native 镜像 | `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53` |
| app-server | 实际二进制/manifest 核对 `codex-cli 0.158.0-alpha.2.1`；SHA256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e` |
| 隔离环境 | 实际生产 Compose/profile、单 Native、OpenSSL 3.6.2 严格 TLS、模拟许可/本机合成上游与价格，零付费调用 |

复用[原 Dockerfile 完整构建](litellm-shared-quota-concurrency-development-20261105.md)的固定本机镜像，启动禁止重建或拉取，本批没有重新构建。初次及既有价格步骤重启后，镜像内 jar、68 个前端文件、实际 Native 安装源码及挂载测试输入核对匹配。1913 份源码、569 份宿主构建/缓存产物运行期间保持哈希不变。

覆盖所改测试的 TypeScript 类型检查、oxlint、Python AST 及差异检查通过。仅测试/文档改动，不重复未受影响的完整 Desktop 基线。

## 本机同轮验收

第 1 轮单 worker、零重试，原始业务 JUnit 一项通过，原件及同字节备份均保留；原始日志、proof、源码快照、进程/产物与清理记录分别保留。

| 阶段 | 实际结果 |
| --- | --- |
| 真实正常聊天 | 原线程 `01a1add4-4df1-7120-8749-bcfa0a420686` 的首回合 completed，Native 合成上游正常返回。 |
| 同一原线程续发 | 回合 `01a1add4-8ec1-7bf1-bbc9-571afe32a5fe` 实际 `thread/resume`、`turn/started`；请求在注销前到网关，尚未进入原生检查及上游。 |
| 删除故障下正常注销 | 删除入口实际 503 一次，Main signed-out、user/expiresAt 清空；Java 原会话 revoked_at 非空，原关联 PENDING／`NATIVE_RESULT_UNKNOWN`，尝试次数 1，Native 原 Key 全部所选字段及原期限保持。 |
| 注销后释放已收到请求 | 释放时晚于实际 Java 撤销时间；原生 HTTP 400，公开分类只有 `NATIVE_SESSION_CHECK_UNAVAILABLE`，Authorization/Bearer 存在；无 Key 原生认证失败标记、无模型授权失败标记，上游增量 0。 |
| 拒绝后的原 Key | Native 原 Key 仍有 1 条，尚余约 86364 秒，物理到期字段与故障前相同；拒绝不能归因于 Key 已删除或自然到期。 |
| 客户端终态范围 | 观察到原 thread/turn 对应 outbound `turn/interrupt`；注销后该回合 terminalEvents 为空。网关拒绝由实际响应及服务日志证明，不以本机取消代替，也不把缺失终态推定为 failed。 |
| 删除入口恢复 | 既有 worker 约 28.798 秒后将同一关联清理 CONFIRMED，Native 原 Key 为 0；尝试次数 0→1→2，原 revoked_at 保持，失败码和重试时间清空；零额外推理。 |
| 原期限及进程 | Java 原 ref/认证版本/issued_at/24 小时 expires_at、Native 指纹/原期限保持；故障前、PENDING、CONFIRMED 三阶段模型调用数相同，三个服务身份/镜像/PID 保持。Java 与 Native 不要求精确同刻到期。 |
| 独立资源清理 | 本轮容器/网络/卷清空，两份观察到的专属命名卷消失；原 28 个容器、其中 8 个运行容器的身份/镜像/状态/PID/端口保持。测试客户端与 app-server 已退出。 |

这里的公开 `NATIVE_SESSION_CHECK_UNAVAILABLE` 同时涵盖检查不可用或未能证明会话有效，不能改写成已观察到 Java 某个精确 HTTP 状态；本轮证明已撤销原会话的收到请求被实际拒绝且零上游，不追认原现场助手 HTTP 400 的具体触发。

两次辅助观察失败保留：139.40 秒 `OWNED_BACKEND_LOGS`、268.54 秒 `OWNED_NATIVE_HEALTH`，均为 CalledProcessError／退出 1。未证实各次具体原因，不宣称所有观察成功；两次产物核对、业务 proof/JUnit、最终资源清理分别通过。

前批[纯清理故障恢复](litellm-production-logout-recovery-development-20261106.md)的清单 SHA256 `8eace78dc641d1fde8221621ee483507b5d273ec3908b96e4c3c682a89361c17` 与 654 份文件保持一致；其前两轮失败及“未执行注销后请求拒绝”的原范围保持，不用本批通过追认旧轮次。

## 正式验收与剩余阻碍

本批闭合单 Native 生产镜像下上述收到请求的注销拒绝及原 Key 清理联验，不能外推全部请求竞态、更多故障/并发或正式多节点。当前生产直接入口仍要求单 host/service/replica，未伪登记双 worker；真实拓扑、route→worker 可信归属及入口合同变更另需明确授权。存量 host/PID/入口、旧 Key、UNKNOWN、CSV 与必要清理责任未全量证明，保留旧读取及清理。

完整人员聚合、可信历史来源、组织上海日界及完整 writer 矩阵仍有缺项；取消预占、writer after-drain 崩溃恢复、managed 凭据 DELETE 未授权修复保持暂停。真实企业许可、国内供应商 CNY/适用费项与发布门禁未完成。未提交、共享切换、付费调用、发布安装或重启用户应用。

## 证据

- [本批入口](../../management/testing/results/litellm-production-logout-rejection-20261106-evidence/README.md)
- [第 1 轮原始日志](../../management/testing/results/litellm-production-logout-rejection-20261106-evidence/native_profile/native-round1.log)、[原始 JUnit](../../management/testing/results/litellm-production-logout-rejection-20261106-evidence/native_profile/native-round1/junit.xml)及[只读复核](../../management/testing/results/litellm-production-logout-rejection-20261106-evidence/round1-readonly-verification.json)
- [前批完整性](../../management/testing/results/litellm-production-logout-rejection-20261106-evidence/prior-logout-recovery-integrity.json)、[最终验收](../../management/testing/results/litellm-production-logout-rejection-20261106-evidence/final-acceptance.json)及[清单](../../management/testing/results/litellm-production-logout-rejection-20261106-evidence/evidence-manifest.json)

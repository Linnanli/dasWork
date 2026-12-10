# 双 Native、双客户端调岗部分失败及人工恢复（2026-11-06）

当前结论：第 1 轮 `d9a47b60` 同次完整退出 0（490.64 秒），两个实际 Desktop 客户端、两把有效原 Key、两个原 thread，在双 Native/共享 Redis 下完成普通调岗部分失败、最新来源再次变更及页面明确重试恢复。两笔已发送旧模型请求在各自原缓存截止前原生拒绝且零上游；成功 Key 可继续使用，失败 Key 保持阻断，登录和各自原期限保持。独立严格复核退出 0，仅本机选定范围闭合，正式验收与全包未完成。本批只补测试和观测，未修改生产业务代码或规则。

最终入口：[最终结论](../../management/testing/results/litellm-multi-transfer-partial-20261106-evidence/final-acceptance.json)、[独立严格复核](../../management/testing/results/litellm-multi-transfer-partial-20261106-evidence/partial-round1-acceptance.json)、[原始证据入口](../../management/testing/results/litellm-multi-transfer-partial-20261106-evidence/README.md)。

## 交付与责任边界

复用[业务审查 5.8/5.8.1](litellm-integration-business-logic-review-20261028.md#58-组织授权变更及同步失败重试2026-10-30-已确认)、现有普通人员编辑、D01、逐 Key 写入和页面人工重试。Java 负责最新业务授权及写入归属；原生负责 Key/模型鉴权与原地更新；Desktop 继续经 Codex app-server 推理。部分失败不强退，已完成项不重复写入，旧失败记录保留，下一次明确重试使用最新来源。

测试沿用[前批双客户端正常调岗](litellm-multi-transfer-development-20261106.md)的共同准备：原部门 A 的完整路径为根、叶两项 Tag，目标部门 B 为根、父、叶三项 Tag；直接部门 Team 的模型集合分别只含 A、B。部门授权不会自动同步原生 Team 模型字段，因此仍通过已有受控 `restrictTeamModels` 设置隔离前提，不新增生产同步职责。默认 86400 秒会话和 Key 各自计时，核对原期限不延长；不是实等 24 小时，也不要求 Java 与 Native 精确同刻到期。

## 实际场景与结果

1. 两客户端分别实际登录，取得不同 Key，在原 thread 上分别经 primary/peer 预热模型 A。两笔下一请求已从原 thread 发出，停在既有原生认证前测试闸门；到达时两份缓存都存在且有效。
2. 普通人员编辑调往 B。客户端 0 的 Key 成功迁往 B，完整三层 Tags、模型 B、未阻断；客户端 1 的 Key 实际收窄成功（200、`RESTRICT`），随后仅该 Key 的最终迁移在测试传输边界受控拒绝（403）。失败 Key 保留原 Team/两层 Tags，模型空集、`blocked=true`。原 Key 身份/其他不可变 metadata、独立期限和 Java 登录记录保持。
3. 放行两笔旧 A 请求。成功 Key 在 primary 收到原生模型权限 403/failed；失败 Key 在 peer 收到原生 Key 认证 400/failed。两笔均零上游、非 Hook 会话拒绝。实际认证前距各自原缓存截止分别尚有 **10.338685 秒、20.625136 秒**，原条目均已不存在，不能用自然到期解释所选拒绝；未手工清缓存或延长 TTL。客户端 0 随后用原 Key/thread 调用 B，200/completed。
4. 会话同步为 2 个有效会话、1 个读回匹配、1 个需重试、0 个 UNKNOWN；页面实际显示“撤销未完成，请重试”。点击“刷新会话同步状态”，随后连续观察 **6528 毫秒**，所有 Key 写入观测保持完全不变。当前业务模型集合、policyEpoch、组织版本与业务读取一致。
5. 保持故障，再次普通编辑调回 A，生成不同最新批次；成功 Key 已回到 A 并在 peer 续聊成功，失败 Key 仍阻断，本次只尝试最终写入并受控 403。原第一批 `REJECTED/403` 行字段保持不变，不以新批次覆盖。页面重新读取后显示最新 A 授权和版本，仍如实提示未完成。
6. 移除本轮故障后，实际点击“核对并重试会话授权”，仅新增失败会话的一次最终 200 写入，成功 Key 零重写；最新批次变为 2/2 匹配、0 重试、0 UNKNOWN，新写入为 `SUCCEEDED/MATCHED/200`，第一批拒绝行保持。两客户端显式选 A，在交换 worker 后分别通过原 thread 完成 200/completed。

本场景八笔请求状态依次为 `200,200,403,400,200,200,200,200`，上游增量为 `1,1,0,0,1,1,1,1`。它们不包括场景准备中的首笔聊天，不能当作整轮调用总数。共八个唯一 turn，客户端 0 的五笔与客户端 1 的三笔分别始终属于各自原 thread，每把原 Key 都在两侧调用。两个 Team 既有成员保留，迁移目标有原生 employee User 成员；未调用旧成员删除。

页面恢复截图仍显示“原生配置回读匹配；网关执行生效尚未验证”，回执 `effectivenessState=UNVERIFIED`。本轮另有两 worker 的选定实际请求证据，不将它回填为整个网关拓扑全部生效，也不把旧 Team/任务 Key 区域的历史状态冒充新会话同步结论。两张实际截图和 API/SQL/网关/终态证据均保留。

## 测试实现及复杂度

新增显式、默认关闭的 `MANAGEMENT_NATIVE_MULTI_ACCESS_SCENARIO=DEPARTMENT_TRANSFER_PARTIAL`；默认仍为 `MODEL_REVOCATION`，原 `ZERO_GRANTS`、`DEPARTMENT_TRANSFER` 保持。复用[现有调岗辅助文件](../../management/frontend/tests/fixtures/native-multi-transfer.ts)、双 Native 部署、两个实际客户端与原生前置闸门。两个 Compose 测试服务仅透传场景选择，已有 Key 写入故障边界仅在本场景和既有单 Native ACCESS 测试下激活，继续要求测试开关、模拟许可和隔离数据库条件。

没有新增跨层生产接口、表、持久化状态、后台任务或模型客户端。共用准备、原 Key 不变检查和实际请求收尾；新增的测试分支只表达本轮部分失败顺序，不复制业务授权计算或模拟原生执行语义。关键 Key 快照/Java 记录在放行前核对，页面、成员和完整客户端状态检查在拒绝后进行，原缓存截止断言保持严格。

## 源码、产物、环境与验证

- 同轮封存 1906 份执行源码、569 份构建产物，结束后逐项 SHA256 零不匹配；运行时检查退出 0，核对实际 JAR、67 个前端文件、Native 安装源码和双侧挂载。
- 使用既有测试 Dockerfile/本地构建产物，JAR SHA256 为 `93c734289a7b83feed18accee74c0df3f5d8a9ad41ed5d6c1579f4f256e66615`。与前批生产镜像 `cd087…` JAR/68 个前端文件不是同一输入，不冒充生产镜像整链。
- 双 Native 固定镜像 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`；primary 容器 `f937efe47548…`、host PID 61815，peer `d5e5f21b4ae2…`、host PID 64585，业务前后身份、镜像、运行状态及 PID 完全一致。同轮现有观测文件确认两侧 coordination/auth/spend Redis 均已接入。
- 实际 app-server 同时核对 manifest 和二进制，为 `codex-cli 0.158.0-alpha.2.1`，SHA256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`，不使用 PATH 中全局版本。
- OpenSSL 3.6.2、严格 TLS；模拟企业许可、本地合成上游/价格/usage，零真实供应商付费调用。准备合成价格时 Java 服务按既有夹具重启，不声称 Java PID 全轮不变。
- 首次运行前测试类型检查、三份相关 TypeScript 的定向 lint、测试 server/runner Python AST 均退出 0。独立验收器另补 AST 检查后才启动；运行后源码 SHA 相同，复用本次静态结果。未修改 Desktop 生产代码，不重复未受影响的完整基线。
- 单 worker、零重试，第 1 轮整轮及独立复核均退出 0。客户端关闭、所属 app-server 全部退出；原 28 个容器/8 个运行容器的身份、镜像、状态、host PID、端口保持，专属容器/网络/卷均清空。

本批起点 31474 个原常规文件逐项保护；五份测试输入及四份入口文档的本次增量独立列出。旧暂存/未暂存/未跟踪修改、所有前批封存证据和测试资源保留，HEAD/index 不变，未执行暂存、提交、重置或清理旧资源。最终工作区核对、链接检查、差异和证据哈希清单见证据入口。

## 三阶段与剩余范围

开发交付仅限测试与观测；本机所选双 Key 调岗部分失败、页面只读刷新、最新来源人工重试和原 Key/thread 恢复同次闭合。正式验收未完成，双 Key 纯撤权/零授权、UNKNOWN 原结果核对、更多并发/故障与节点/Java 组合仍须独立证据。本轮没有未知写入，不能据此宣布 UNKNOWN 矩阵通过，也不与前批正常编辑/导入、单 Key 撤权/零授权、预算或 Redis 故障轮次拼成整链。

真实企业许可、国内供应商 CNY/适用费项、可信历史统计来源、上海日界、正式拓扑、存量排空及发布门禁继续开放。Native Responses 取消预占、Tag writer 排空后崩溃恢复与 managed 凭据 DELETE 的修复仍无新增授权，未实施；用户已解决的旧预算关闭问题不再待确认。未执行共享切换、发布、安装或重启用户应用。

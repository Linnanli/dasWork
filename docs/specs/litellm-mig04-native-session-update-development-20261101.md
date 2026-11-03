# MIG-04 同会话 Key 授权更新实测与调岗冲突

日期：2026-11-01。本文为四条调整确认前实测及其后文档确认阶段的历史记录，保留当批四轮失败及原机器证据，不代表当前代码状态。后续已修复普通调岗认证版本冲突、补齐新 Team 成员准备，并通过实际单客户端选定整组，当前交付及未验范围见[后续开发记录](litellm-mig04-transfer-membership-development-20261101.md)和[实施计划](litellm-a04-implementation-plan.md)。MIG-04 全包及正式验收仍未完成，未实施替换 Key。

当批实测结论（四条方案确认前）：已修复模型撤权后 Desktop 模型目录无法恢复的问题；第四轮实际链路通过同 Key 双模型、撤权原生拒绝及保留模型重选后继续调用，但整组在员工调岗后原 Key 消失。发现调岗代码与 L07 目标冲突后曾停止相关修复，等待用户确认。下文保留当批失败过程及其范围。

本批仍采用正常 Desktop 默认 86400 秒；Java 会话和原生 Key 采用同一配置时长、分别计算到期，不续期。没有绝对到期补丁，也没有修改 app-server。

[分轮结果和证据入口](../../management/testing/results/litellm-mig04-native-session-update-20261101.json)。历史批次按各自日期、环境和范围保留，不能与本轮片段拼接为整组通过。

## 开发交付

[Desktop 选择处理](../../desktop-app/src/renderer/src/hooks/useCodexIpcAssistantRuntime.ts)在 Main 拒绝过期目录中的模型选择后，通过已有 `listModels` 白名单重新取得脱敏目录，供用户下一次明确选择。原错误仍显示在发起操作的对话；目录刷新失败则清空可选项并显示原因。不会自动重选、发送或重试推理。历史对话的模型记录继续保留，显式重选后才更新。

该改动复用现有查询、Main 选择校验和对话注册表，没有新增 IPC、模型客户端、表、后台任务或权限计算器。额外目录查询发生在选择失败时：原选择接口只返回错误，Main 已使旧目录失效，Renderer 继续使用旧目录会令保留模型也无法重选。两项新增单测分别覆盖目录恢复及刷新失败，并与既有跨对话导航用例一起验证错误归属。

[整链用例](../../management/frontend/tests/e2e/desktop-native-session.spec.ts)、[夹具](../../management/frontend/tests/fixtures/native-session.ts)、[测试 ASGI 边界](../../management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-session-chain-server.py)和 [Compose 覆盖](../../management/testing/compose.native-session.yml)增加显式 `MANAGEMENT_NATIVE_SESSION_ACCESS=true` 模式，与到期故障模式互斥。通过公共管理接口创建两个当前模型、修改授权和员工部门；通过实际 Renderer/Main/固定 app-server 发送请求。已有测试传输屏障只控制请求进入原生认证前的时点，原正文继续交给实际原生认证、模型授权及会话 Hook，不用直接模型客户端替代 Desktop。

此模式保持默认 24 小时，不注入创建延迟或改写任一侧期限。原生库只读取 Key 哈希、身份、期限及限制，不记录原始秘密；拒绝原因仅保存状态和公开错误分类。完整 Team/Tags、零授权和恢复断言已经写入，但第四轮在其前置调岗步骤失败，不能据用例存在认定这些步骤已验收。

## 本机结果

四轮都使用真实 Java/PG/Redis、固定 LiteLLM、会话 Hook、Electron 和固定 Codex app-server；企业许可明确模拟，上游及价格为本机合成夹具。

| 轮次 | 实际结果与整组结论 |
| --- | --- |
| 1 | 正向推理通过；测试错误假设历史路由后缀，在授权更新前失败 |
| 2 | 原生更新 `SUCCEEDED / MATCHED / 200`，撤销模型实际返回 403；测试错误将模型授权拒绝归类为 Key 认证拒绝，整组失败 |
| 3 | 撤权拒绝分类修正；保留模型重选被过期目录阻断，未发出上游请求，整组失败，由此修复 Desktop |
| 4 | 同一原 Key 两个获授权模型实际推理；撤销一个模型后原生返回模型授权 403、非 Hook 拒绝、上游不增加；保留模型经明确重选实际返回 200，身份及原期限仍不变。随后公共员工调岗接口执行后，查询原生原 Key 无记录，轮询解析空结果失败；整组失败 |

第四轮 `accessUpdatesAccepted=false`，只有一条授权写入回执，不能将 Team/Tags、全部授权撤销、恢复、失败重试、多实例或预算归属记为通过。该轮实际 app-server 进程退出已确认。各轮源码快照及最终六个源码摘要全部匹配第四轮输入；旧失败和首次单测错误断言也独立保留。

Desktop 定向 16 项通过。完整基线 lint、类型检查、测试均以退出码 0 完成；lint 有 579 条警告、0 错误。Vitest 为 326 个文件、3754 项通过，另 3 个文件/3 项跳过，后续三组 Node 检查分别 44、10、35 项通过。当前完整基线通过；前批 `TaskService` 冷工作流回执失败本次未复现，没有修改该路径，也未认定旧失败根因已修复。管理端改动测试类型检查、lint、Python 语法及 Desktop 构建通过。

关闭授权和到期故障模式后的默认 24 小时独立正向复验通过：Java 配置 86400 秒，原生回读剩余 86398.298654 秒；实际 Renderer 收到回答、Key 数不增加，六张旧链表仍为零，实际 app-server 进程退出。该轮不代替上述失败的 L07 整组，也不证明真实等待 24 小时的长期运行边界。

## 当批提请确认的具体冲突（历史过程）

1. [已确认 L07](litellm-integration-business-logic-review-20261028.md:45)要求企业、部门、Team、祖先 Tags 等组织变化按原 Key 更新，不再一律删除旧 Key；[第 5.8 节](litellm-integration-business-logic-review-20261028.md:275)要求保持同一会话、Key 身份和原期限。安全退出、禁用、密码重置等仍由 L10 撤销。
2. [员工更新实现](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseOrganizationService.java:339)将普通换部门识别为 `transferred`，在第 345–346 行递增员工 `auth_version`。[导入更新](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseImportService.java:193)复用此路径，影响不限于单行编辑。
3. [Java 会话检查](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseSessions.java:155)遇到版本不符即拒绝；[安全清理选择条件](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyCleanupRepository.java:16)同样将版本不符列为无效，再由[清理服务](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyCleanupService.java:47)删除原 Key。第四轮实际观察到的原 Key 消失与该路径一致，但没有单独保存删除时刻的清理回执，不据此伪报该回执已验。
4. [部门树移动](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseOrganizationService.java:638)另有针对变化的管理范围持有者递增版本的逻辑。本轮没有实际执行该场景；它涉及管理授权收窄，不能为通过员工调岗测试一并删除。

建议的修正边界：普通员工主部门调整按 L07 重算授权、Team 和 Tags，保持该员工现有 Desktop 会话和同一 Key；管理权限或账户安全变更仍保留各自安全撤销。确认后才修改调岗代码及适用合同/测试，再重跑本组。此处是已确认目标与既有实现发生冲突，不是 LiteLLM 原地更新能力不足，也不请求批准替换 Key。

依据用户原指令“如果发现业务逻辑错误、文档冲突，或实现必须改变已确认规则……停下来等我确认”，本批未修改调岗或安全失效规则。24 小时默认及独立到期方案不受此冲突影响。

## 前批三阶段与剩余工作（历史）

2026-11-01 当时的文档确认阶段：普通调岗不递增 `auth_version`，保留数据/组织版本并复用现有 D01/会话 Key 更新链；确认相关 Key 已迁出或完成安全清理后才按需清理旧 Team 成员；授权同步失败人工核对重试，安全撤销独立保留。该阶段尚未修改调岗运行时代码或重跑本组，下表仅记其当时状态；后续修复及复验以本文开头所链记录为准，不再将该四条设计列为等待用户决定。

| 阶段 | 前批结论 |
| --- | --- |
| 开发交付 | Desktop 目录恢复修复及授权整链测试设施已交付，适用检查通过；四条调整已确认并同步文档，调岗代码修复及复验待完成，MIG-04 未完成 |
| 本机验收 | 第四轮选定的多模型/撤权/保留模型步骤有实际证据，整组失败；组织/Team/Tags、零授权、恢复及完整故障矩阵未通过 |
| 正式验收 | 未执行；不以模拟许可、合成上游价格或旧证据代替正式许可、供应商 CNY、预算和部署验收 |

本批付费供应商调用 0、实际支出 CNY0.00，原累计 CNY1.00 上限不变。开始时记录的 1991 份既有证据和 62 个已应用迁移字节保持，HEAD 和暂存内容不变，受保护 app-server 目录无改动。原 28 个容器、8 个运行中，结束时 ID、镜像展示值、状态、端口一致，没有本轮测试网络或卷残留。最终核对见机器结果及摘要清单。

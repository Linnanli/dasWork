# MIG-04 普通调岗与新 Team 成员准备开发记录

日期：2026-11-01。历史批次范围：本文件保留单客户端交付及当批验收，后续双客户端/部分失败/人工重试见[新批记录](litellm-mig04-multiclient-reconciliation-development-20261101.md)，当前状态统一见[实施计划](litellm-a04-implementation-plan.md)。本批结论：已按用户确认的四条规则修复普通调岗的认证版本冲突，补齐原生新 Team 成员准备。本批第三轮实际单客户端同 Key 授权变更、调岗及恢复整组通过；MIG-04 全包、新链整体和正式验收仍未完成。[机器结果及分轮证据](../../management/testing/results/litellm-mig04-transfer-membership-20261101.json)是本批唯一结果入口。前批四轮失败见[历史记录](litellm-mig04-native-session-update-development-20261101.md)，不改写原结论。

## 开发交付

[员工编辑服务](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseOrganizationService.java)的普通更新只递增数据版本，保留组织版本更新及 D01 来源，不再因主部门变化递增 `auth_version`；[导入服务](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseImportService.java)继续复用该路径。管理角色/管理范围收窄、退出、禁用、密码变更及重置等独立安全规则未删除，也未重写旧会话的认证版本。

[会话 Key 原生写入封装](../../management/litellm-runtime/native-policy-v1/daswork_native_policy/key_permission.py)复用既有管理原操作跟踪：精确查询 `dw-session-<ref>` 对应的原 Key，核对哈希、别名、企业及原生用户；Team 改变时查询目标 Team/企业及成员，必要时调用原生 `/team/member_add` 并读回确认，再调用原生 `/key/update`。Java 继续负责最新授权来源和逐 Key 结果读回；Key 更新仍省略 `duration`，不改秘密、身份或双方原期限，Main/助手继续使用原 Key。

新增查询和成员准备是固定版原生 Key 跨 Team 更新的前置条件：[原生校验](../../reference-projects/litellm/litellm/proxy/management_endpoints/key_management_endpoints.py)的 `validate_key_team_change` 要求用户已是目标 Team 成员。原有 Key 更新封装没有准备该成员关系。本次复用[原生 ASGI 调用与结果跟踪](../../management/litellm-runtime/native-policy-v1/daswork_native_policy/team_permission.py)，不增加跨层请求字段、接口、表或后台任务；同一原操作内的成员准备及 Key 写入共同受结果跟踪约束，未知不重放。必要的原 Key/Team 查询围绕信任边界及原生写入前置条件安排，不缓存可能并发变化的成员事实。

原生响应未知时保留原操作，记录脱敏检查点、意图 ID、异常分类及状态；不记录 Key、认证头或正文。[启动检查](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/daswork_native_policy/app.py)同时校验固定原生 Key 和 Team 源码摘要。没有修改 LiteLLM 固定源码、SQL 迁移或受保护 app-server，没有新增模型客户端或绝对到期补丁。

本次未新增 `/team/member_delete` 调用。旧 Team 成员只有在全部相关 Key 已迁出或完成必要安全清理后才可按需删除；当前保留旧成员，不把删除成员作为调岗前置。未建设或使用替换 Key 流程。

## 本机验证

| 检查 | 实际结果及证据边界 |
| --- | --- |
| Java/PG 选定集成检查，首轮 | 35 项中 33 项通过，新增编辑/导入两项因测试将数值版本误当字符串而失败；生产调岗逻辑不因该断言修改。5 项既有安全/期限回归及 28 项 `NativeSessionAccessIT` 通过。后者使用实际隔离 PG、模拟原生适配，不等于实际 LiteLLM 多客户端验收 |
| Java/PG 编辑及导入复验 | 修正版本数值断言后 2 项通过、无跳过：各保留一个 Web 和两个 Desktop 会话，认证版本不变、数据/组织版本及 D01 更新、Java 会话行和期限不变、新部门授权来源生效，随后禁用使原会话失效 |
| 固定镜像策略检查 | 第一版和修正版各 202 项通过；最终源码覆盖新成员准备/确认及重复准备避免、已备成员和明确失败后的再次操作、成员添加 503/取消保持未知且不更新 Key，以及固定 Team 摘要门禁；这是组件证据 |
| 前端整链测试代码检查 | 测试 TypeScript 类型、所改文件 lint、格式检查退出码均为 0；未改 Desktop 运行时代码，前批 Desktop 全量结果保留原范围 |
| 实际 Java/LiteLLM/Hook/Electron/固定 app-server | 本批第三轮一个客户端的选定整组通过，无跳过；企业许可明确模拟，上游及价格是本机合成夹具，详见下表 |

[整链测试](../../management/frontend/tests/e2e/desktop-native-session.spec.ts)通过实际公共管理接口编辑授权及员工部门，通过 Renderer/Main/固定 app-server 推理，直接读取原生和 Java 数据库核对最终身份、期限及成员事实。最终原生镜像 ID 为 `sha256:e300ab14e34ed2132c4f902069d20387ef499d641d680041af72dde2b0fdc7df`，app-server 文件 SHA256 为 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`；夹具核对实际镜像及已安装策略源码/依赖版本，源文件摘要单独归档。

| 本批实际轮次 | 同次结果 |
| --- | --- |
| 1，仅 Java 调岗修正 | 原 Key 双模型、撤权 403 零上游及保留模型可用；调岗后原 Key 留存但 Team 未更新，原生写入为 `REJECTED / 403`，整组失败。固定源码证实目标 Team 成员是更新前置；原生详细错误未成功采集，不将推断记为捕获的错误正文 |
| 2，首次成员准备封装 | 首次授权更新在新增原 Key 读取阶段结果未知，整组失败，尚未到调岗。最终改为复用现有 `/key/list` 精确查询并修正空体 GET 请求头，增加脱敏检查点；两个修改未作单变量原生实验，不声称已孤立证明各自影响 |
| 3，最终修正版 | 同一原 Key 实际调用两个模型；撤销一个模型后原生模型授权 403、Hook 会话检查未拒绝且零上游；保留模型经明确重选仍成功。调岗后新 Team、完整祖先 Tags 和目标成员关系生效，Java 会话行、Key 身份及原期限保持，原 Key 继续推理。零授权后原生拒绝而登录保持，恢复授权后仍用原 Key 成功；四次授权写入均为 `SUCCEEDED / MATCHED / 200`，无旧链新写 |

第三轮的零授权拒绝为固定版本实际 Key 认证 400，不伪记为模型授权 403；两者均由原生拒绝，不增加 Java/Hook 模型补检。默认配置仍为 86400 秒，Java/原生分别计时，本轮未等待真实 24 小时经过。

## 本批三阶段状态与后续交接（历史记录）

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 普通编辑/导入调岗认证版本修正、新 Team 成员准备和同原操作跟踪已交付；安全撤销独立保留，MIG-04 全包未完成 |
| 本机验收 | 上述分层检查及第三轮单客户端实际选定整组通过；前两轮失败保留。实际多客户端 Key、导入原生整链、完整失败/未知/部分成功及管理员重试、旧来源不覆盖新授权、预算及历史归属、适用缓存/多实例和完整安全撤销仍待验 |
| 正式验收 | 未执行；模拟企业许可及合成上游/价格不代表正式许可、人民币来源、预算、正式部署和发布门禁通过 |

下一步优先补 MIG-04 实际多客户端及失败/部分成功后的人工核对重试；继续核对目标 Team 模型限制与旧 Key 模型集合不同的迁移场景、预算归属及历史用量不迁移。没有证明原地更新不足的场景时不建设替换链。随后按[实施计划](litellm-a04-implementation-plan.md)完成对应 MIG-11 旧依赖退出和 MIG-12 联验，不把当前一个整组通过记为全包完成。

本批付费供应商调用 0、实际支出 CNY0.00，原累计 CNY1.00 上限不重置。开始时 2081 份既有结果文件、62 个已应用 SQL 文件以及受保护 app-server 字节保持；HEAD 和暂存内容保持，未提交、未部署。原 28 个容器、其中 8 个运行中，结束时 ID、镜像显示值、名称、端口和状态一致；本批三个独占项目的容器、网络及卷均无残留，新测试镜像保留以便复现。最终保护核对、源摘要、命令及证据清单见机器结果。

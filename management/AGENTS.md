# 管理项目边界

- `frontend/` 为官方 RuoYi React 管理端；`backend/` 为 RuoYi-Vue-Plus Java 后端，主数据库只使用 PostgreSQL。
- 上游来源与固定提交记录在 `upstream.json`。保留开源许可，升级时记录提交和本地改动。
- 当前分支范围以[现行 LiteLLM 范围](../docs/specs/litellm-native-current-scope.md)为准；企业业务规则参考 `../docs/product/v1.0/prd.md` 及附件，历史 AGT/治理规划不是本期开发要求；上游演示账号、角色和部门不代表 PRD 已实现。
- AI 网关以 LiteLLM 1.109.1 原生能力为界，新部署使用社区 Proxy 和 `litellm/daswork_enterprise`，固定版本的官方授权镜像用于行为对照。旧 1.106.0 与企业包 0.1.76 的策略镜像仅用于存量维护和回切。范围和验收见[执行计划](../docs/specs/litellm-enterprise-license-free-execution-plan-20261127.md)。企业为 Organization + Budget，部门及全部祖先为稳定 Tag + 独立 Budget，员工为 User，Team 仅表示直接部门并归属企业；执行 Key 绑定受信完整路径。首期仅人民币结算国内模型，价格/预算/消费统一 CNY，须核对原生实际定价。模型/Provider 凭据、Virtual Key、费用、预算执行及估算/释放使用原生能力；Java 保留企业身份/组织映射、模型授权、周期初始化、Key 绑定/撤权、必要同步及薄 API 适配，不再自研通用计价/金额账本或按模型配置包/容器发布。边界见[接入架构](../docs/specs/litellm-integration-architecture.md)、[企业预算设计](../docs/specs/litellm-enterprise-budget-design.md)及[管理前端字段合同](../docs/specs/litellm-management-frontend-design.md)；旧[原生能力 ADR](../docs/adr/2026-10-14-litellm-oss-native-capabilities.md)保留其历史 OSS 范围。不得把 Snail-AI、Spring AI 或新 LLM client 接入现有桌面推理链。
- 桌面推理仍经 Codex app server；任何桌面能力遵守根目录 AGENTS.md 的 Main/preload/client 边界。
- 用户已确定 PostgreSQL；不得恢复 MySQL 默认驱动或引入双主数据库。
- 不将模拟授权、预算、扫描或治理结果作为生产接口。新增真实业务模块后补充相应验证。

## 本期 LiteLLM 范围

2026-11-07 已确认：LiteLLM 多实例部署、相关实现和专项排障／验收本期延期，统一留在 [Issue #8](https://github.com/Linnanli/dasWork/issues/8) 与[后期计划](../docs/specs/litellm-multi-instance-deferred-plan-20261107.md)。当前按单个 LiteLLM 服务实例推进；部门及全部祖先 Tag＋Budget、多个员工／客户端及单实例预算并发规则继续执行。已按用户确认删除双 Native 设施、fleet/主机 PID/逐 worker 采集与管理入口及专项测试；单实例复用现有管理通道核对模型、凭据和价格，不依赖部署证明 JSON。历史设计、数据库迁移及分轮证据保留，未验不记为通过。多实例专项不再作为本期门禁，其余许可／CNY／单实例预算及适用桌面门禁保持。

A09 任务追踪本期延期，不继续开发、产品化或专项验收，保留组件、历史记录及必要存量清理；L22 独立原生日志查询和原生统计 CSV 导出继续交付，不依赖 A09 时间线。A11 可靠正文链和模型调用跨系统可信事件采集保留设计、延后开发，本期不做，不计本期验收/发布门禁。本期 A01/A03/A05 及 L22 只使用已核验原生统计/日志和现有受信业务来源；完整 Provider 尝试/重试、业务端到端百分位、逻辑结果全量分布及采集水位无来源时显示未接入/未知，不新建采集链填齐。可核验原生网关耗时/TTFT 仍可展示，原生调用成功率不能改名为业务完成成功率。预算/Key 受信绑定、授权/撤权及 UNKNOWN 原结果查回继续执行，未知执行不自动补发，不恢复已取消的请求登记或发送许可。AGT 引擎及治理产品移出本期，必要授权与执行安全控制继续保留。本期不开放 A11 正文/下载 API，也不因新正文容量链未建设阻断普通请求；历史预算快照和人工费用核对工单继续删除。完整设计及分期以[管理前端合同](../docs/specs/litellm-management-frontend-design.md)为准。

本期保留完整企业桌面及既有 skills/plugins/MCP/审批能力，不新建 AGT 引擎、八阶段治理、治理控制台、制品扫描批准平台或 SLO 产品。独立设备/OS/进程证明延期。LiteLLM 原生校验 Key、模型权限、预算及限流；Hook 在发送上游前经受认证通道向 Java 核对账户、登录会话及 Key 归属，失败或不可用拒绝。取消逐请求 Main 签名、请求登记、多阶段发送许可及任务额外限额，不再以 TRUSTED_MAIN_V1 作为目标准入合同；服务间及本机助手认证、Main/preload/AI-free client/app-server 边界和适用发布门禁继续保留。旧代码与历史证据按原范围解释，文档更新不代表新链已实现或验收。

L07 组织、Team、Tags 和授权变更按原地更新现有会话 Key 实施，失败报错并由管理员核对重试，不因同步失败强退会话。若实际核实发现原地更新不能满足具体场景，停止相关开发，带上证据和替换 Key 的设计通知用户，待确认后再实施；不得直接开发替换流程或将其列为本期默认验收项。详见[业务审查第 5.8 节](../docs/specs/litellm-integration-business-logic-review-20261028.md#58-组织授权变更及同步失败重试2026-10-30-已确认)。

2026-11-01 已确认：普通编辑/导入调岗不递增 `auth_version`，保留数据/组织版本，复用现有 D01 与会话 Key 服务更新全部相关有效会话；Key 身份、秘密及各自原期限保持。需要清理旧 Team 成员时，先确认相关 Key 已迁出或完成必要安全清理，再按需调用会删除旧 Team Key 的 `/team/member_delete`；失败/未知/部分成功不得提前删成员。退出/禁用/重置等安全撤销、认证版本校验和必要清理独立保留，管理角色/范围收窄等既有安全规则不变。实际开发、本机及正式阶段状态统一见[实施计划](../docs/specs/litellm-a04-implementation-plan.md)。

正常 Desktop 会话与会话 Key 使用同一服务端时长配置，默认 24 小时，Java 与 LiteLLM 各自计算到期；不要求精确同刻到期，不增加绝对到期兼容补丁。状态核对、交付重试、组织授权更新均不延长既有会话或 Key，配置变化只影响新会话；原生 Key 认证和 Hook 会话检查任一失效均拒绝请求。Web/受限会话仍按原合同执行。合同详见[T01 会话合同](../docs/specs/litellm-a04-t01-contract-checklist.md#2-desktop-与-hook-目标合同)，实际交付和未验范围统一见实施计划。

## 开发技能

- 修改管理端后端 CRUD、查询、权限、公共模块或配套 React 页面、API、类型时，先读取项目内的 [ruoyi-plus-ai-coding 技能](../.agents/skills/ruoyi-plus-ai-coding/SKILL.md)。技能来自官方 RuoYi-Vue-Plus `6.X` 分支，使用时以 `upstream.json` 固定版本和本项目真实代码为准。
- 按任务读取对应参考：后端用 [backend.md](../.agents/skills/ruoyi-plus-ai-coding/references/backend.md)，前端用 [frontend.md](../.agents/skills/ruoyi-plus-ai-coding/references/frontend.md)；需要调用示例时再读 [examples.md](../.agents/skills/ruoyi-plus-ai-coding/references/examples.md)。
- 技能中的 `ruoyi-admin/`、`ruoyi-common/`、`ruoyi-modules/` 等后端路径相对本目录的 `backend/`；前端 `src/` 路径相对 `frontend/`。生成器模板位于 `backend/ruoyi-modules/ruoyi-gen/src/main/resources/fm/`，当前前端使用 React 模板和已有 React 页面约定。
- 技能用于管理端开发，执行时同时遵守本文件的 PostgreSQL、PRD 和桌面推理边界。

## 自动化测试

- 业务用例使用 JUnit 5/Mockito、Testcontainers 集成测试及项目内 Playwright Test；命令和隔离环境见 [测试说明](testing/README.md)。不要新增依赖 Codex 缓存路径、固定共享数据库或私有登录交接文件的测试脚本。
- 后端单元测试默认启用；真实服务集成验证运行 `./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify`。前端运行 `pnpm test:typecheck`、`pnpm test`，同时保留原 `pnpm lint` 和生产构建检查。
- 部署、迁移和恢复操作留在 `scripts/`；不要为测试改变生产业务规则、生产迁移或恢复包发布指纹。

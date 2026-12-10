# ADR：采用 LiteLLM 开源版原生管理、计费和预算能力

> 2026-10-30 当前适用范围：原生能力归属继续适用；目标企业版、预算/价格与管理流程以现行设计为准，本文 OSS 范围和旧实施状态保留。 详见[统一 ADR](2026-10-30-litellm-confirmed-business-alignment.md)及[现行计划](../specs/litellm-a04-implementation-plan.md)。以下原状态/结果保留其日期和环境，不代表新目标完成。

状态：已接受，实施与真实验收待完成。日期：2026-10-14。决策者：用户。

## 背景

现有设计把 LiteLLM 主要用于模型协议与路由，Java 另外实现 Provider 用量解析、计价、预算预留与账本，并用不可变配置包、秘密卷和替代容器完成模型变更。仓库已积累这些实现和隔离证据，但完整桌面推理、诊断、激活链尚未验收。

用户已明确要求使用 LiteLLM 开源版已有能力，不由 Java 重写。基线继续为 LiteLLM `1.104.2`，源码提交 `fc3920bf403124ad075bc04990f999f7e0612e12`；本决策不升级现有部署。

## 决策

| 能力 | 唯一执行与持久化所有者 | Java 保留的职责 |
| --- | --- | --- |
| Provider 协议、用量归一化、费用计算、spend tracking | LiteLLM 原生 Provider 实现、成本计算及回调 | 验证事件来源，关联业务任务，保存原金额/币种/来源的只读投影；不解析 Provider SSE 计费，不再次按 token 计价 |
| 基础预算、请求前预算预占、完成后费用更新、限流 | LiteLLM 原生 Key/User/Team 预算与缓存/数据库机制 | 把业务主体映射到原生对象、创建时配置月度周期、校验预算配置命令权限、部门额度写入后补发 Redis 失效通知、展示原生执行结果；不维护第二套余额、reservation、回填或扣费账本 |
| 模型及 Provider 凭据管理 | LiteLLM DB 模型管理 API、原生凭据加密存储 | 稳定业务模型 ID、展示字段、不可变业务版本及原生资源关联；受控 API 适配和脱敏，不再维护 Provider 凭据副本或按模型变更创建容器 |
| Virtual Key | LiteLLM 原生创建、查询、删除、期限及模型限制 | 业务授权、五分钟 Key 的申请/撤销编排、Main 一次性交付、结果不明核对；不重写 Key 认证引擎 |

新模型定义使用 `STORE_MODEL_IN_DB=True` 和原生管理 API；`config.yaml` 仅配置启动、数据库、Redis、官方 hooks 等基础设施。一个模型定义只有一个写入来源，不能同时由文件包和 DB API 发布。运维镜像部署与日常模型 CRUD 分开。

Java 继续拥有 RuoYi 身份与部门、D01 模型授权交集、企业默认、业务命令/版本/审计、task/generation/binding/lease、一次性业务 dispatch 许可及组织历史。Main 继续拥有本机 thread 归属、私有会话、受控凭据采用与停止/恢复；推理始终经 Codex app-server。正文可靠保存属于项目审查合同，可保留受控交付边界，不能借此重新实现 Provider 协议、用量或预算。

Java 审计是项目业务审计，不使用 LiteLLM 企业版 Audit Logs。任意深度部门模型授权仍由已有 Java 业务规则计算，不借用企业版 Team 模型委派管理。

## 开源版范围与依据

官方将 Virtual Key、预算、费用追踪列为[开源 Gateway 能力](https://docs.litellm.ai/docs/enterprise)。管理员模型 CRUD 与凭据 DB 加密见[模型管理说明](https://docs.litellm.ai/docs/proxy/model_management)。固定版本的[预算预占](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/proxy/spend_tracking/budget_reservation.py)、[成本回调](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/proxy/hooks/proxy_track_cost_callback.py)和[凭据管理](https://github.com/BerriAI/litellm/blob/fc3920bf403124ad075bc04990f999f7e0612e12/litellm/proxy/credential_endpoints/endpoints.py)位于普通源码路径。文件许可与运行时 license gate 都要核对，不能仅看函数存在。

不依赖 Enterprise license、试用 license 或绕过 `premium_user`：Team 自主管理模型、Key 标签、标签预算、自动 Key 轮换、外部秘密管理器等不作为基础前提。资源关联采用经固定版本验证的普通 `metadata`/稳定 ID，不使用付费 `tags` 字段。自动轮换功能不等同 Main 申请新的五分钟 Key，后者仍通过原生 Key API 编排。

## 产品差异与资格边界

2026-10-14 用户已确认五项产品边界调整，以下规则立即成为接入设计的实施依据，替代旧 D02 对应要求，不再作为待审批的选择：

| 调整项 | 已接受决策 | Java 保留职责 |
| --- | --- | --- |
| 人民币与冻结汇率 | 首期只接人民币结算的国内模型；价格、消费、预算和展示统一 CNY，不做多币种/汇率换算或冻结汇率，金额计算精度随原生能力 | 配置并核对人民币原生成本字段及价格来源/版本；不能仅改 USD 标签；历史来源不改币种 |
| 跨周期迟到消费 | 采用 LiteLLM 原生周期计数，接受旧周期迟到费用可能占用新周期预算；后续跟随官方修复复测 | 请求时业务归属与费用来源投影，不重分摊历史预算周期 |
| UNKNOWN 永久占用 | 采用原生失败、取消/断流及预占 TTL 处理，不保留永久 UNKNOWN 金额占用要求 | 业务执行/费用来源 UNKNOWN 及资源未决继续核对；不建第二套 reservation，释放不等于 Provider 未收费 |
| 保守费用上界 | 采用原生请求前估算/预占和完成费用更新，接受估算可能偏低，不承诺所有请求绝不超额 | 收费模型准入时核对价格完整性，不开发第二套估算器；保留非金额任务限额与独立付费验收费用门禁 |
| 首次预算回填 | User/Team 创建时 `max_budget=null`、`budget_duration="1mo"`，以后仅改额度，消费及周期持续由原生维护 | 稳定对象映射及额度更新适配；Team 更新后补发原生 Redis 失效通知，不自行汇总历史回填 |

User/Team 的周期创建、消费保留、额度更新/恢复 null 与重置已隔离验证，见[周期报告](/Users/nallylin/Documents/Codex/2026-10-14/she/outputs/litellm-monthly-cycle-validation-20261014/REPORT.md)；Java 可复用原生 Redis 通道的缓存失效补测及前端源码检查见[缓存报告](/Users/nallylin/Documents/Codex/2026-10-14/she/outputs/litellm-auth-cache-refresh-validation-20261014/REPORT.md)。通知异步且无全部 worker ACK，内部协议需固定版本/升级复测，Java 适配仍待开发；模拟费用不证明人民币真实定价或 Provider 最终收费，已有无周期对象迁移另验。

企业及任意深度祖先部门硬额度仍未关闭；完整有效成本版本/目录身份与历史价格冻结仍单独验收。详见[架构 12.3](../specs/litellm-integration-architecture-history-20261030.md#123-开源版与产品规则差异)。不得把五项产品取舍写成原 D02 全部被满足，也不新增 Java 通用引擎补齐剩余差距。

`fail_closed_budget_enforcement` 不证明未知价格或非正估计一定被拒绝；收费模型须核对有效价格。产品侧采用原生估算不解除真实在线验收的原累计上限 CNY 1.00；已调用 0 次/已费用 CNY 0.00 保留，不重置，独立运行资格与付费验收控制仍适用。

## 审查后的实施边界

依据旧方案验证记录（已随旧实现删除，可从 Git 历史恢复），采用原生能力的决策保留，补充以下目标合同；代码与运行证据仍待完成。

1. 在创建 native thread 前建立可信非秘密网关/Provider 配置和受认证取密通道；真实 owner/task/资格绑定后再领取并证明 Key 采用。auth.command 需验证进程来源、任务隔离、缓存/轮换及 401 认证恢复仍单次上游；不以占位 Provider 后续切换绕过协议缺口。见[架构 5.2](../specs/litellm-integration-architecture-history-20261030.md#52-桌面登录与任务)。
2. 新秘密仅持久化于 LiteLLM；Java 保存隔离用途内容 HMAC/原意图和唯一发送占用。NOT_STARTED 丢内存可等待 O08 同值重输，SEND_CLAIMED 后未知只核对，不持秘密 outbox、不重发。见[详细设计 3.2.1](../specs/litellm-a04-detailed-design-history-20261030.md#321-原生凭据意图与同值重输)。
3. 价格冻结须覆盖完整有效原生成本和固定目录身份；验证并存价版本、刷新/重启及迟到事件，不能仅凭 deployment 不变认定冻结。无法满足保留 D02-GAP-03。见[详细设计 2.3](../specs/litellm-a04-detailed-design-history-20261030.md#23-模型成本配置与默认)。
4. 企业预算必填；User/Team 创建时同时建立月度周期并暂不限额，后续 LIMIT/REMOVE 仅修改 max_budget，保留主体/spend/周期；null 必须来自明确的创建或 REMOVE 动作，数值零产品含义未决时不透传原生配置。见[特殊值合同](../specs/litellm-a04-detailed-design-history-20261030.md#241-预算特殊值与原生映射)，不增加 Java 预算引擎。
5. TASK_LIMITS_V1 的 maxCalls/maxActiveMillis/maxConsecutiveFailures 是非金额业务限额，保留签名与累计语义；旧 Gateway 金额/预留合同按独立来源迁移。

## 方案比较

| 方案 | 结果与代价 |
| --- | --- |
| LiteLLM 开源原生能力 + 薄业务适配（采用） | 减少两套模型、秘密、预算和计费实现；需要重新验证 API 恢复、预算语义及原生接入，并明确产品差异 |
| 继续 Java 通用计费/预算与配置包发布 | 已有部分隔离证据，但重复能力多、维护两套语义，且不符合用户本次决定；停止新增这部分实现 |
| 依赖 LiteLLM 企业版高级治理 | 超出当前开源依赖范围；不采用，也不以试用版完成开源验收 |

## 后果与迁移事项

1. 重写 T08–T13/X01 的交付范围，先验原生 API 和预算/费用，再接真实 Main/app-server 正向链；旧配置包协调器不再是新模型发布前置。
2. `GatewayProviderUsage`、`GatewayPricing`、`GatewayPricedAccountingService` 和 `GatewayAccountingService` 的金额/预算分支转为待迁移；正文、任务关联按职责拆分后复用，不能整包删除。
3. Provider 秘密卷及模型配置包/逐副本容器发布链转为旧方案兼容与迁移来源。新 Provider 秘密最终只在 LiteLLM 加密存储；旧副本在引用核清、备份恢复与迁移验收通过后安全退役。
4. 保留全部历史迁移、已暂存/未暂存代码、原报告及命令回执。迁移使用新增版本与显式来源标记；不把旧 Java 金额写成原生 spend，不从旧失败结果推导新方案通过。
5. 重验无 Enterprise license 的固定镜像、实际 DB/Redis、管理 API、故障恢复与真实 Electron/native thread。源码审查或历史结果不能替代本轮验收。

本次仅改文档，五项调整已接受并记录周期/缓存的有界证据；代码尚未按此迁移，T08–T13/X01–X03 全链仍未完成。历史事实见旧方案验证记录（已随旧实现删除，可从 Git 历史恢复），新任务与退出条件见[实施计划](../specs/litellm-a04-implementation-plan.md)。

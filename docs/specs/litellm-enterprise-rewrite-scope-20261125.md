# LiteLLM 企业能力重写方案与盘点清单

2026-11-25 建立候选能力表。2026-11-29 起，开发部署使用 1.109.1 社区 Proxy 和项目自研包，同版本官方授权镜像用于行为对照。旧 1.106.0 网关在发布前退役，本机开发部署使用新项目和空数据卷。当前验收和缓存例外见[免许可接入执行计划](litellm-enterprise-license-free-execution-plan-20261127.md)。

## 2026-11-27 授权版对照范围

当时的本地 Docker 开发基线采用固定摘要的官方 LiteLLM 1.109.1 企业授权镜像。企业能力由镜像内的官方包提供，DasWork 通过原生 Proxy 契约接入。镜像构建只添加部署标识。项目撤下 W5 的会话准入扩展，LiteLLM 源码恢复至 `8b304fa46` 上游基线。

| 范围 | 当时的决定 |
| --- | --- |
| 上游 `enterprise` 包提供的能力 | 使用官方镜像内的 `litellm-enterprise`，在启动时配置有效企业许可。 |
| 核心 Proxy 与其他包提供的能力 | 使用同版本原生接口、许可检查、路由、预算、计费和日志。 |
| 员工会话与推理 | Java 通过原生 Virtual Key API 签发和撤销会话 Key。请求鉴权、已受理请求、重试和缓存交付遵循 LiteLLM 原生行为。退出对在途请求的影响见 [Issue #19](https://github.com/Linnanli/dasWork/issues/19)。 |

本轮验收限定本地 Docker 镜像。核对官方基础镜像摘要、实际运行镜像、企业许可、七个服务健康状态和对外入口。此前组织、预算、带标签会话 Key、推理与费用的业务行为证据按各轮使用的镜像和配置保留。W5 自定义的发送前、重试和缓存交付前二次准入已退出当前验收范围。生产验收与商业账单验收单独跟踪。

## 第二部分候选能力表

下表保留基于 v1.109.1 的静态梳理，范围排除 `enterprise`、`daswork_enterprise` 及指向上游 `enterprise` 的 Proxy 符号链接。表中位置包括授权入口、实现和共用支撑逻辑。项目依赖与许可条件需要沿具体接口、字段、配置和执行分支确认。例如，基础预算和消费追踪有共用路径，Organization 管理路由和 Router 的 `tag_budget_config` 有明确的授权检查。

### 授权、身份与访问控制

| 能力 | 目录外的实现与盘点入口 |
| --- | --- |
| 企业许可证 | [`litellm_license.py`](../../litellm/litellm/proxy/auth/litellm_license.py) 处理验签、有效期、席位、团队数量和部分配额。[`proxy_server.py`](../../litellm/litellm/proxy/proxy_server.py) 初始化授权状态，并提供 `/health/license`。[`utils.py`](../../litellm/litellm/proxy/utils.py) 提供通用检查。 |
| SSO 和 SAML | [`ui_sso.py`](../../litellm/litellm/proxy/management_endpoints/ui_sso.py) 处理登录、回调与用户接入。[`saml_sso.py`](../../litellm/litellm/proxy/management_endpoints/sso/saml_sso.py) 处理跳转、元数据和断言。[自定义 SSO Hook](../../litellm/litellm/proxy/custom_hooks/custom_ui_sso_hook.py) 提供调用入口。 |
| SCIM 用户与组同步 | [`scim_v2.py`](../../litellm/litellm/proxy/management_endpoints/scim/scim_v2.py) 处理 `/scim/v2` 的用户、组和成员同步，以及授权和席位检查。 |
| JWT 和 OAuth2 认证 | [`user_api_key_auth.py`](../../litellm/litellm/proxy/auth/user_api_key_auth.py) 处理认证分流和许可条件。[`handle_jwt.py`](../../litellm/litellm/proxy/auth/handle_jwt.py) 与 [`oauth2_check.py`](../../litellm/litellm/proxy/auth/oauth2_check.py) 处理 JWT 验证、身份映射与 OAuth2 token 校验。 |
| IP 与路由访问控制 | [`proxy_server.py`](../../litellm/litellm/proxy/proxy_server.py) 校验 `allowed_ips`。[`auth_utils.py`](../../litellm/litellm/proxy/auth/auth_utils.py) 处理 IP 与公开路由。[`route_checks.py`](../../litellm/litellm/proxy/auth/route_checks.py) 处理管理员专用路由及 Key、Team 的透传路由权限。 |
| 外部密钥管理 | [密钥管理模块](../../litellm/litellm/secret_managers) 有 AWS、Google、HashiCorp Vault、CyberArk 和自定义连接器。[`proxy_server.py`](../../litellm/litellm/proxy/proxy_server.py) 加载 Azure Key Vault。许可条件按连接器核查。 |
| 企业 MCP 扩展 | [`admin_mcp.py`](../../litellm/litellm/proxy/admin_mcp.py) 检查 Hosted Admin MCP 的许可。核心 Proxy 也有 [IdP token exchange](../../litellm/litellm/proxy/mcp_server/idp_token_exchange.py) 和[跨网关身份链路](../../litellm/litellm/proxy/mcp_server)。 |

### 组织、模型与预算

| 能力 | 目录外的实现与盘点入口 |
| --- | --- |
| Organization | [`organization_endpoints.py`](../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py) 实现创建、更新、删除、成员管理和日用量查询，并声明企业授权依赖。[`auth_checks_organization.py`](../../litellm/litellm/proxy/auth/auth_checks_organization.py) 实现组织角色与权限检查。 |
| Team 管理员与团队自管模型 | [`team_endpoints.py`](../../litellm/litellm/proxy/management_endpoints/team_endpoints.py) 处理团队管理员委派。[可修改字段](../../litellm/litellm/proxy/management_endpoints/team_admin_field_permissions.py)、[团队模型授权](../../litellm/litellm/proxy/management_endpoints/model_management_endpoints.py)及[团队元数据校验](../../litellm/litellm/proxy/management_helpers/team_metadata_validation.py)各有独立入口。 |
| Project 请求执行 | [Key 管理入口](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py) 绑定 Project。[请求鉴权检查](../../litellm/litellm/proxy/auth/auth_checks.py)、[预算预占](../../litellm/litellm/proxy/spend_tracking/budget_reservation.py)和[消费写入](../../litellm/litellm/proxy/db/db_spend_update_writer.py)承接模型权限、硬预算和软预算等逻辑。Project 管理路由由上游企业包挂接。 |
| Tag + Budget 数据库链路 | [Tag 管理入口](../../litellm/litellm/proxy/management_endpoints/tag_management_endpoints.py) 写入 Tag 与预算关联。沿[上限检查](../../litellm/litellm/proxy/auth/auth_checks.py)、[预占](../../litellm/litellm/proxy/spend_tracking/budget_reservation.py)、[消费入库](../../litellm/litellm/proxy/db/db_spend_update_writer.py)和[周期重置](../../litellm/litellm/proxy/common_utils/reset_budget_job.py)核查。 |
| Router 的 Tag 预算 | [`router_strategy/budget_limiter.py`](../../litellm/litellm/router_strategy/budget_limiter.py) 处理 `tag_budget_config`，初始化时检查企业授权。它与管理 API 写入的 Tag + Budget 是不同的执行路径。 |
| 按模型预算与临时额度 | [Key 管理](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py)和 [Team 管理](../../litellm/litellm/proxy/management_endpoints/team_endpoints.py)有 `model_max_budget` 写入校验。[模型预算 Hook](../../litellm/litellm/proxy/hooks/model_max_budget_limiter.py) 检查用量，[请求鉴权](../../litellm/litellm/proxy/auth/auth_checks.py)处理临时额度生效与过期。 |
| Virtual Key 轮换 | [Key 管理入口](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py) 检查重发授权。[`key_rotation_manager.py`](../../litellm/litellm/proxy/common_utils/key_rotation_manager.py) 处理计划轮换、旧 Key 过渡和清理。 |
| Auto Router 与优先级限流 | [Auto Router 权限](../../litellm/litellm/proxy/management_helpers/auto_router_permissions.py)和[配额检查](../../litellm/litellm/proxy/auth/auto_router_checks.py)处理团队访问及许可证配额。[限流 Hook](../../litellm/litellm/proxy/hooks/dynamic_rate_limiter_v3.py) 与[限流工具](../../litellm/litellm/proxy/hooks/rate_limiter_utils.py)是 RPM、TPM 与优先级预留的核查入口。 |

### 日志、治理与运维

| 能力 | 目录外的实现与盘点入口 |
| --- | --- |
| 审计日志 | [`audit_logs.py`](../../litellm/litellm/proxy/management_helpers/audit_logs.py) 处理开关、变更记录、入库和回调分发。核心管理接口调用该模块，审计查询 API 由上游企业包提供。 |
| 消费报表与团队日志 | [消费管理接口](../../litellm/litellm/proxy/spend_tracking/spend_management_endpoints.py) 提供 `/spend/report` 等范围报表。[团队日志设置](../../litellm/litellm/proxy/management_endpoints/team_callback_endpoints.py) 配置回调，[请求处理](../../litellm/litellm/proxy/litellm_pre_call_utils.py) 应用 Key、Team 回调。 |
| 日志导出与告警 | [GCS Bucket](../../litellm/litellm/integrations/gcs_bucket/gcs_bucket.py)、[GCS Pub/Sub](../../litellm/litellm/integrations/gcs_pubsub/pub_sub.py) 和 [Azure Blob](../../litellm/litellm/integrations/azure_storage/azure_storage.py) 有独立集成。团队预算邮件、邮件品牌配置、企业邮件和 PagerDuty 回调注册也有目录外代码，从[邮件告警](../../litellm/litellm/integrations/email_alerting.py)和[回调加载](../../litellm/litellm/proxy/common_utils/callback_utils.py)追踪。 |
| Guardrails 与 Policy | [请求处理](../../litellm/litellm/proxy/common_request_processing.py)根据 Key、Team、Project 等上下文应用规则。[策略引擎](../../litellm/litellm/proxy/policy_engine)维护策略与绑定，[回调加载](../../litellm/litellm/proxy/common_utils/callback_utils.py)接入带许可条件的回调。部分检测器由上游企业包提供。 |
| 请求约束 | [`proxy_server.py`](../../litellm/litellm/proxy/proxy_server.py) 校验全局 `enforced_params`，[请求处理层](../../litellm/litellm/proxy/common_request_processing.py)执行参数规则。请求、响应及音频文件大小限制也有各自的核心实现。 |
| AI Hub、品牌与多区域配置 | [公开接口](../../litellm/litellm/proxy/public_endpoints/public_endpoints.py)提供模型、Agent、MCP 和 Skill 列表。[`proxy_server.py`](../../litellm/litellm/proxy/proxy_server.py) 处理文档品牌与 `worker_registry`，[UI discovery](../../litellm/litellm/proxy/discovery_endpoints/ui_discovery_endpoints.py)返回已配置的 Worker。 |
| 企业请求计量、微调与托管对象 | [企业计量模块](../../litellm/litellm/proxy/enterprise_billing/billing_metrics.py)处理按请求的 OTLP 计量。[微调接口](../../litellm/litellm/proxy/fine_tuning_endpoints/endpoints.py)处理许可条件。托管 Batch 和 Responses 的费用轮询由 [Proxy](../../litellm/litellm/proxy/proxy_server.py) 注册，再调用上游企业包。 |

### 前端、数据库、Rust 与打包

| 能力或支撑面 | 目录外的实现与盘点入口 |
| --- | --- |
| Dashboard | [Dashboard 源码](../../litellm/ui/litellm-dashboard/src)包含 Organization、Project、Tag、审计、SSO 和 SCIM 界面。前端许可证状态用于展示和查询开关，对应后端 API 执行实际授权。 |
| 数据库 | [Prisma 模型](../../litellm/litellm/proxy/schema.prisma)定义 Organization、Project、Tag、预算、SSO、审计和消费等数据结构。[Proxy Extras](../../litellm/litellm-proxy-extras)保存相应 SQL 迁移。 |
| Rust | [原生密钥组件](../../litellm/litellm-rust/crates/gateway/src/secrets.rs)和[日消费持久化](../../litellm/litellm-rust/crates/db/src/daily_spend.rs)是 Rust 核查入口。上表的 JWT、OAuth2 与 SSO 从 Python 入口追踪。 |
| 包与镜像 | [根依赖声明](../../litellm/pyproject.toml)的 Proxy 依赖包含 `litellm-enterprise` 和 `litellm-proxy-extras`。[Dockerfile](../../litellm/Dockerfile)复制上游 `enterprise` 源码，核心 Proxy 负责挂接上游企业包路由及 Hook。 |

## 原始盘点与估算口径

以下是 2026-11-25 的盘点任务和估算条件，见[实际依赖、迁移取舍与人日](litellm-enterprise-rewrite-inventory-20261125.md)。当前实施以本文件的目标与边界为准。

1. **核实实际依赖。** 从 [Java 管理端](../../management/backend)、[桌面端](../../desktop-app)和[部署配置](../../deployments/daswork)追到 LiteLLM 接口、配置和执行分支。逐项记录调用方、端点或字段、原生许可检查、生效条件及证据。区分实际启用、仅有调用或配置入口、证据待补的情况。补查表外能力，划定第二部分确需重写的范围。
2. **逐项评估最小接入点。** 说明原生能力或扩展点能覆盖到哪一步、剩余差异出现在哪个执行阶段、是否需要核心接线，以及接线影响哪些原生流程。用同一套原生行为验收条件比较各候选路径。
3. **对比两个旧分支。** 分别核查 `codex/litellm-daswork-checkpoint-20261124` 和 `codex/litellm-clean-room` 的提交、实现和验证证据。单独判断哪个覆盖更完整、哪个更适合迁入。按能力记录可直接复用、修正后复用或独立重写的结论，同时核算移入新子目录、切回原生入口和纠正行为差异的工作。
4. **给出人日和取舍清单。** 按能力估算从头重写与按功能复用两套分项及总人日，均计入实现或迁移、最小接线和对照验证。记录估算假设和证据缺口。Java 和客户端单列不适配项与适配成本，由用户决定功能保留或删除。

可用的历史线索包括[核心差异与产品调用清单](litellm-enterprise-core-wiring-inventory.md)和[行为对照执行记录](litellm-enterprise-behavior-parity-execution-plan.md)。

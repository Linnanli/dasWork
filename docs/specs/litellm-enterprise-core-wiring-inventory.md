# LiteLLM 核心差异与产品调用清单

> 本表记录旧候选相对当时开源根的差异。查相对路径见[迁移前提交中的本表](https://github.com/Linnanli/dasWork/blob/751b04f2e2af8d3f0ebe9b14187a9acc4571a43b/docs/specs/litellm-enterprise-core-wiring-inventory.md)；现行原生 Proxy 和项目扩展的接入点见[社区版执行计划](litellm-enterprise-license-free-execution-plan-20261127.md)。

2026-11-20。对照批准开源根 `b2bae43fdefdeab4ac7aae08dba402dbd9dddff7` 与本次启动时的工作树；范围为 `litellm/litellm/` 核心的 29 个差异文件。下表是归属与处置清单，不表示已迁移或通过验收。入口清单、历史实测与最终门禁以[执行计划](litellm-enterprise-behavior-parity-execution-plan.md)为准。重算时，将开源根的 `litellm/` 与工作树的 `litellm/litellm/` 按包内相对路径比较，纳入暂存和未暂存改动。

## 实际调用与首批边界

| 调用方 | 使用的网关能力 | 目标归属与首批验证 |
| --- | --- | --- |
| [`NativeV1AdminAdapter`](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java)、[`NativeSessionKeyContract`](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyContract.java) | `POST /key/generate`、`GET /key/list` 的精确别名与完整对象、`POST /key/update`、`POST /key/delete` | 写入进入原生流程，DasWork 拥有会话别名及 Tag 归属；Tag 认领与 Key 写入仍必须在同一事务。验收创建、重复别名、按指纹回读与更新、期限不延长、写入失败原子回滚、撤销后不能发送。 |
| [`NativeModelCheckHandler`](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelCheckHandler.java)、[`NativeModelCheckKeyCleanupWorker`](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelCheckKeyCleanupWorker.java) | 诊断执行已停用；存量诊断 Key 只做清理 | 不能把停用的诊断签发当成新增需求；继续验证存量隔离、精确回读与撤销。 |
| [`NativeCodexRunDriver`](../../desktop-app/src/main/codexRun/NativeCodexRunDriver.ts)、[推理入口配置](../../deployments/daswork/inference.nginx.conf) | Codex app server 调用 `/v1/responses` 和 `/responses`，以及同组诊断、计数或响应操作中实际放行的入口 | 先验 `/v1/responses` 普通 SSE。从原生 HTTP 路由到发送和流结束，DasWork 只提供可信部署范围、实际发送／缓存交付前的会话复核和结算归属。日志、重试、缓存、SSE、两条入口和 Desktop 回归不得以直接调用内部函数替代。 |
| [`NativeV1AdminAdapter`](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java)、[`NativeLogApiAdapter`](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeLogApiAdapter.java) | 管理对象、组织与 Tag 日报、费用日志回读 | 在前两条纵切面成立后迁移。原生负责资源权限及查询；产品负责组织、部门和可信祖先 Tag 的投影。两处 Java 日志调用已发送原生 UTC 秒级格式，不能据此断言非 Java 客户端的日期合同可删除。 |

**Key 签发接点。** 两侧共用原生 `apply_key_generate` 的校验和策略判断。产品 HTTP 适配的 Tag 只通过校验过的会话 Metadata 和事务认领传递，普通 `/key/generate` 仍执行原生顶层 `tags` 许可校验。原生策略 Hook 无法将产品关系校验和 Tag 提交包在同一事务内，因此会话签发在原生生成阶段接入 [`Subjects`](../../litellm/daswork_enterprise/subjects.py) 的 Prisma 事务。

签发与更新应分开接线。[原生 Key 路由](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py) 的普通签发最终走 `generate_key_helper_fn` 和 `PrismaClient.insert_data`；普通更新走 `_update_key_row` 和 `PrismaClient.update_data`，涉及项目和软预算时另有原生事务分支。首批会话合同不接受这些字段，不需要修改那些分支。产品策略应参与原生写入事务，而不是接管原生生成或更新逻辑；在事务内使用同一连接完成成员确认、Tag 认领和 Key 写入。响应仍由产品合同限定字段，不能把原生完整行当作 Java 的响应，也不能把未提交的密钥材料交给 Java。

会话签发复用原生策略草稿、Secret 生成和指纹算法，保留产品 32 字节随机量。会话到期时间以持有团队锁后的时钟计算。作用域只接受约定字段并检查配置的上限，通用签发默认值和企业参数应用不参与该提交。Key 明文在提交成功后随产品响应返回一次。普通签发的审计、邀请邮件和 Secret Manager 写入链仍按原生路径执行。

会话 Key 签发和更新现已共用 `VerificationTokenRepository`，审计时间复用 `with_settings_updated_at`；`PrismaClient.update_data` 的 Key 更新片段与批准根逐字一致。签发仍是严格插入，不能用普通原生 upsert 的同指纹无操作语义认领新会话。

`/key/update` 的产品 HTTP 适配执行 Master 鉴权和严格入参校验，保留 Java 响应和错误合同。两侧共用原生 `apply_key_update` 的校验、策略决策和缓存失效。产品事务写入只接收允许字段，策略 Hook 接收请求副本。限额更新加锁复核会话标记，只写显式提交的限额，避免覆盖并发改绑的 Metadata。完整改绑以提交事务内的成员表和可信 Tag 为准，替换原生调岗分支按团队名单、旧 Key 模型及 Router 做的预检。事务校验指纹、组织、会话标记与会话 ID，并原子写入 Tag 和 Key。写入保留锁定行上的原生保留 Metadata 字段，完整更新已约定的会话字段和允许路径。未安装写入函数的原生入口沿用原有校验、更新及错误映射。

**Responses 接线。** `/responses` 和 `/v1/responses` 由[原生路由](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py)统一注册、解析正文并映射错误。[`app.py`](../../litellm/daswork_enterprise/app.py)只为产品应用绑定会话策略，两条入口继续由[`inference.py`](../../litellm/daswork_enterprise/inference.py)组织会话校验、部署范围、预占和结算。配置回调、Router 调度、等待、断连处理及 SSE 复用原生接点。`/openai/v1/responses` 仅向原生 Proxy 开放。后续合并请求编排须保留重试和回退后每次实际发送前的授权，以及缓存命中后的交付授权。每笔结算仍由产品账务提交。

三条 Responses 输入计数别名共用[原生端点](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py)。[计数策略](../../litellm/daswork_enterprise/input_tokens.py)按会话授权选定部署，实际发送前复核 Java 会话和数据库绑定。原生端点返回计数和来源，计数流程只记录供应商调用或鉴权审计，不产生推理预占、费用或日报增量。

产品 JSON 和 SSE 共用[原生响应 ID 签发](../../litellm/litellm/proxy/hooks/responses_id_security.py)。产品使用自身配置的签名密钥，并按可信会话检查用户、团队和既有开关。两边生成的 ID 可互读，历史加密格式继续可读。同一流的创建帧和完成帧使用相同公开 ID。

**预算管理。** `/budget/new` 和 `/budget/info` 使用同一[原生预算仓储](../../litellm/litellm/repositories/budget_repository.py)。产品适配保留 Master 鉴权、月度周期校验和 Java 回读字段。预算 ID 冲突映射到既有 400，其他数据库约束按既有 503 处理。对照同一个 PostgreSQL 中的产品和原生查询核对预算 ID、额度、周期和 UTC 重置时间。[实库合同](../../litellm/daswork_enterprise/tests/test_contracts.py)

**组织管理。** 创建、查询和调额共用同一组原生路由定义，注册时绑定各自的 FastAPI 请求合同和动作。产品应用为这三个动作使用 Master 鉴权，关闭接入时原生组织路由沿用既有许可和 Key 鉴权。创建复用原生组织仓储，调额复用原生预算仓储。产品在事务中共享锁定组织行，待已开始的改绑提交后读取实际预算 ID，再写入额度。组织和预算窗口没有可由原生仓储联查的外键，产品查询在同一个 PostgreSQL 语句中读取组织、预算与当月消费。[原生路由](../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py) · [原生组织仓储](../../litellm/litellm/repositories/organization_repository.py) · [原生预算仓储](../../litellm/litellm/repositories/budget_repository.py) · [产品存储接点](../../litellm/daswork_enterprise/storage.py) · [关闭态用例](../../litellm/daswork_enterprise/tests/test_native_key_disabled.py)

**Tag 管理。** 创建走原生 Tag 仓储。调额与组织共用原生预算写入，事务内锁定 Tag 的预算绑定，保留 Java 回读所需的预算 ID。查询在同一个 PostgreSQL 语句中投影 Tag 名称和预算字段，过滤未绑定预算的记录。并发实库用例核对改绑后仅更新当前预算，并回读另一部门仍使用的旧预算。[产品存储接点](../../litellm/daswork_enterprise/storage.py) · [实库合同](../../litellm/daswork_enterprise/tests/test_contracts.py)

**用户与团队管理。** 用户创建和调额使用原生用户仓储，设置额度后执行原生用户缓存失效。团队创建使用原生团队仓储，由数据库外键核对组织。产品读回沿用 Java 所需字段，用户消费取上海时间的月度窗口。团队更新在同一条语句中只更新明确提供的字段，并递增原有的 `updated_at`，以保持限流版本判断。[产品存储接点](../../litellm/daswork_enterprise/storage.py) · [产品路由](../../litellm/daswork_enterprise/app.py) · [实库合同](../../litellm/daswork_enterprise/tests/test_contracts.py)

## 核心差异与处置

路径均相对于 `litellm/litellm/`。「候选接点」须有启用／关闭证据后才确认为长期保留；「恢复」须先验证产品侧不再依赖该行为。

2026-11-21，按批准基线 `b2bae43fdefdeab4ac7aae08dba402dbd9dddff7` 逐文件核对核心 Python Git blob。测试和企业实现目录以外，费用日志入口、通用计价文件、通用价格类型、路由配置类型和通用回调日志类已恢复到基线。表中保留恢复记录，其余核心差异按各行继续核对。

第 299 轮的核心补丁与第 296 轮审计结果逐字节一致。下表覆盖全部 27 个核心差异文件和 315 处 Git 差异块，另 5 个已恢复文件与批准根逐字节相同。共用消费头构造方法的 AST 与批准根一致。第 299 轮冻结镜像关联的 4,720 个跟踪文件均与工作区匹配。第 299 轮关闭接入与批准根实库配对通过 9 项原生 Key 和 Responses 检查，其他接点仍按各行补开关实测。[第 299 轮源码复算](../../management/testing/results/litellm-parity-20261114/round-299/core-wiring-audit/verified.json) · [第 299 轮关态复算](../../management/testing/results/litellm-parity-20261114/round-299/close-state/verified.json)

第 300 轮对照批准根，主仓已提交版本有 5 个核心 Python 文件不同，暂存树有 27 个差异文件。暂存树的核心 Python 文件与冻结源码逐一匹配。5 个已恢复文件均匹配批准根，其中 `custom_logger.py` 的恢复来自独立候选历史。[暂存树和冻结源码复算](../../management/testing/results/litellm-parity-20261114/round-300/core-wiring-audit/staged-core-comparison.json)

| 核心文件 | 现有差异及处置 | 必查分支 |
| --- | --- | --- |
| `_internal_context.py` | Responses 发送、完成、失败、日志和护栏上下文：候选接点；优先删除只用于旧并行请求链的上下文 | 普通调用无回调；嵌套调用不继承宿主授权 |
| `caching/redis_cache.py` | `ping_for_admission`、`read_key_for_admission` 与熔断探针取消。只检查有效预算键的 Redis 可用性，额度和结算以 PostgreSQL 为准 | Redis 断网／暂停／恢复、指定键 ACL、取消、无额度对照 |
| `integrations/custom_logger.py` | 已恢复到批准开源根的 Git blob `0579eb15baf5cdfe95357952147dcf76719305bc`。配置来源由 Proxy 配置加载器按实例记录 | 配置钩子、非配置回调、重复注册 |
| `litellm_core_utils/llm_cost_calc/tool_call_cost_tracking.py` | `price_web_search_calls` 复用供应商用量和单次搜索计价。开源入口仍解析原生模型价，DasWork 传入结算采用的部署价格及已完成搜索。若直接使用开源入口，它会重新解析模型价，无法沿用该请求的部署价 | 第 296 轮产品侧 11 项实库用例覆盖搜索完成状态、供应商报告次数、普通工具调用、SSE 和在途改价。关闭态与批准开源根的 7 项定向配对结果一致，覆盖实际输出、供应商报告数及 Gemini 按查询与按提示计费。[产品用例](../../litellm/daswork_enterprise/tests/test_ledger.py#L1663) · [原生定向配对](../../management/testing/results/litellm-parity-20261114/round-296/native-search-pricing/verified.json) |
| `litellm_core_utils/llm_cost_calc/utils.py` | 已恢复到批准开源基线的 Git blob。DasWork 在费用预估和结算入口把命中的日期投影为当前请求的原生整日窗口，共享费率不变 | UTC／上海日界、每日及每周窗口、在途改价、关闭态 |
| `llms/custom_httpx/aiohttp_transport.py` | 请求已上传及读超时观测：只保留传输层可提供的事实，其余策略迁回产品 | aiohttp/HTTPX 上传和超时、普通非 Responses 客户端 |
| `llms/custom_httpx/http_handler.py` | 实际发送前授权和上传观测：候选接点，不能只保留入口预检 | 重试、回退、非流式、拦截时零发送和零费用 |
| `llms/openai/common_utils.py` | OpenAI SDK 的异步 HTTP 请求钩子：候选接点，补齐 SDK 直用客户端的实际发送复核 | 普通 SDK 调用、已注入客户端、重试与重定向、关闭时原生行为 |
| `llms/openai/responses/count_tokens/handler.py` | 输入计数日志脱敏：同上，不把产品计数规则留在通用传输中 | HTTP／传输错误、请求内容不入日志 |
| `llms/openai/responses/count_tokens/token_counter.py` | 输入计数失败日志脱敏：同上 | 鉴权、HTTP／处理错误及客户端错误形状 |
| `proxy/auth/auth_checks.py` | Key 缓存失效通知：候选接点，复用原生单笔、批量及跨进程失效 | 用指纹／别名撤销，热冷缓存，原生无监听者 |
| `proxy/common_request_processing.py` | 复用原生模型类型检查、供应商完成等待、断连和任务清理；原生 SSE 根据首帧刷新成功响应头，DasWork 提供部署与价格字段 | 模型校验顺序，并发钩子拒绝后清理，回退前后的部署和费用头，关闭态原生首帧错误刷新 |
| `proxy/common_utils/callback_utils.py` | 原生回调列表保留加载后的实例及顺序。显式 `litellm_settings.callbacks` 成功应用后同步来源，清除已被替换的实例。已核对同进程替换、失败、追加及 SDK 重新注册 | 固定参考及第 7 节同镜像复验 |
| `proxy/common_utils/responses_stream_errors.py` | `format_failure` 可选脱敏函数：保留单一 SSE 失败格式化，验证无函数时原样 | 流前和流内错误、原生 envelope、敏感内容 |
| `proxy/hooks/parallel_request_limiter_v3.py` | 外部 TPM 结算、原生 Lua 响应检查、并发槽和失败头有混合差异；按计数、恢复和文案拆开，避免替换整个 limiter | Key／团队／组织范围，拒绝零费用，解绑释放、重复结算、Redis 故障及无外部结算 |
| `proxy/management_endpoints/key_management_endpoints.py` | `/key/generate` 和 `/key/update` 共用原生校验和策略。DasWork 模型限制会话 Key 可更新字段，改绑事务校验新归属并完整写回路由。原生更新保留策略、回读、更新事件和缓存失效。`/key/delete` 保留原生业务及凭据脱敏 | 签发回滚、策略拒绝、并发改绑和撤销、关闭态许可、缓存广播、管理告警。第 293 轮实库已核对改绑期间的路由写入及关闭态原生合同，仍须在正式候选复验 |
| `proxy/management_endpoints/organization_endpoints.py` | 创建、查询、调额共用原生路由定义，注册时绑定各自的动作和鉴权。关闭态三条原生入口的 OpenAPI 和 403 拒绝与批准基线一致 | 产品真实 Java 回读、并发改绑、关闭态许可 |
| `proxy/management_helpers/utils.py` | 删除告警只传计数。单独核准通用安全差异，并验证普通告警不受影响 | 明文、指纹和别名不出现在告警负载 |
| `proxy/proxy_server.py` | 启动时抑制原生费用回调、原生 SSE 辅助函数、配置回调来源：拆开接线，账务最后切换 | 两种启动、单 writer、关闭时原生回调、正常／失败 SSE |
| `proxy/response_api_endpoints/endpoints.py` | 两条 Responses 创建入口复用原生 HTTP 注册、正文解析和错误映射。三条输入计数别名复用原生路由和结果格式。产品应用注入会话策略，承担会话准入、审计和账务归属 | 创建启用态保留两个别名，关闭态保留三个。计数验证各别名的 Key 范围、发送前撤权、供应商结果及零费用 |
| `proxy/hooks/responses_id_security.py` | 提取原生 ID 签发函数，在产品侧显式传入密钥。原生 Hook 的权限检查、密钥来源和流内缓存沿用批准开源根 | 两种加密格式的历史 ID 和新 ID、跨用户及跨团队拒绝、SSE ID 一致和路由亲和 |
| `proxy/route_llm_request.py` | 为类型化授权范围强制使用原生 Router，禁止直发绕开范围：候选接点 | 伪造输入不是授权、作用域／Router 不匹配、无范围的原生分支 |
| `proxy/spend_tracking/budget_reservation.py` | 复用预占失败文案和指定部署价格估算；账务最后验证，去掉不再被消费的接点 | 预占拒绝、价格快照、存量预算与数据库暂停 |
| `proxy/spend_tracking/spend_management_endpoints.py` | 已恢复到批准开源基线的 Git blob。两处 Java 调用均发送 UTC 秒级时间。产品和原生入口均通过真实 PostgreSQL 的跨日边界、分页、诊断过滤和格式拒绝用例 | 同一正式候选复验 REP-05 全量查询与鉴权 |
| `proxy/utils.py` | Key 更新保留原生片段，产品复用原生时间戳函数；`ProxyLogging` 共用配置回调调用和返回值处理，DasWork 提供回调筛选和可改写字段范围 | 原生配置审计时间、回调顺序、唯一执行、错误脱敏、禁用时原生行为 |
| `responses/streaming_iterator.py` | 保存已缓冲的流终态、流错误和取消清理；保留通用可观测事实，费用决策留在产品 | 终态已收缓冲、文本后中断、无终态、正常关闭 |
| `router_api.py` | `ResponsesDeploymentScope` 及请求类型：候选接点，只接收经宿主构造的可信范围 | 无作用域原生请求、越界部署不发送 |
| `router_python_core.py` | Router 范围、重试／回退的条件、流结束清理：最小范围接点，其余按原生分支逐处恢复 | 核对每次选路与发送，关闭时原生回退、流中失败 |
| `router_utils/fallback_event_handlers.py` | 原生流回退接续授权和终态：候选接点，不新增平行回退 | 首部署失败、回退换部署、取消及唯一结算 |
| `types/router.py` | 已恢复到批准开源根的 Git blob `41a986837da2dd960cd347769f6bc966abfaa849`。DasWork 在模型写入边界校验日期和组织归属，复用原生鉴权、CRUD 处理器、中间件和错误序列化。开发镜像已实库核对跨组织拒绝、配置重载、冷启动、归属转移和逐笔结算。关闭态原生写入与批准根均保留任意对象类型的组织元数据，未知 Key 均为 401，删除后无模型残留 | 存量配置、固定参考配对和第 7 节正式候选复验 |
| `types/utils.py` | 通用价格类型的 Git blob 已恢复到批准开源基线。DasWork 读取托管部署上的日期元数据，原生计价仍使用原有窗口 | 第 7 节正式候选复验价格重载、冷启动及固定参考配对 |
| `utils.py` | SDK Responses 日志对象观察、原生护栏所有权：候选接点；原生接线后复核是否还需跳过护栏 | 普通 SDK 不变，配置护栏执行一次，日志归属和失败类别 |

第 300 轮复核限流异常时，发现原生 Redis 限流失败的诊断文案被改写。DasWork 显式要求 Redis 的分支提前抛出同类异常并保留原因链。定向复算执行批准根、正式候选和恢复片段的函数体，确认恢复原生诊断文案能消除差异，且产品分支结果一致。补丁已应用到工作区，定向函数对照及 Ruff 检查通过，正式镜像复验待下一次冻结。[函数对照](../../management/testing/results/litellm-parity-20261114/round-300/core-wiring-audit/native-limiter-warning-development.json) · [恢复片段](../../management/testing/results/litellm-parity-20261114/round-300/core-wiring-audit/native-limiter-warning.patch)

同轮复核发现普通 Responses SSE 也经过产品用于断连结算的字节包装。工作区修订复用已有的供应商发送准入上下文，普通请求回到原生解码路径。用锁定的 OpenAI SSE 解码器和可观测合成上游对照，批准根和修订后的普通路径均在构造时取得字节迭代器，三种实现输出相同事件。已缓冲终态、需再读上游和历史回放三种产品路径与第 300 轮结果一致，取缓冲时没有额外上游读取。定向对照及 Ruff 检查通过，仍需运行产品断连实库验证并随正式候选复验。[字节解码对照](../../management/testing/results/litellm-parity-20261114/round-300/core-wiring-audit/native-stream-buffer-development.json)

第 301 轮冻结镜像 `06b1db80` 完成两处修订的安装包探针。原生 SSE 迭代器的初始化时序和 Redis 限流失败告警匹配批准根，产品限流拒绝及异常原因链一致。同镜像通过 668 项 PostgreSQL／Redis AOF 实库回归和六项真实产品联验，其中十个流断连用例通过。[安装包对照](../../management/testing/results/litellm-parity-20261114/round-301/runtime-core-scopes/verified.json) · [实库回归](../../management/testing/results/litellm-parity-20261114/round-301/storage/verified.json) · [产品联验](../../management/testing/results/litellm-parity-20261114/round-301/product/verified.json)

## 配对的运行边界

- 启用：候选镜像按产品方式启动 `daswork_enterprise.app:create_app`，使用真实 Java／Desktop 调用与合成供应商；沿用 PostgreSQL 和 Redis 的隔离环境。
- 关闭：从同一候选镜像直接启动 `litellm.proxy.proxy_server:app`，不授予许可证、不导入产品入口、不注册产品策略；与批准开源根的原生入口同条件对照。该入口只用于验证，不是产品启动失败时的回退路径。
- 固定参考：独立于批准开源根；按执行计划保留启用态黑盒配对、真实故障、独立核账和镜像摘要。仅运行上面两种候选启动方式不能替代第 7 节的固定参考实验。

## 首批开发对照（2026-11-20）

| 路径 | 已核对的行为 | 范围限制 |
| --- | --- | --- |
| 关闭态：原生 Key | 工作树和批准开源根均通过同一[实库用例](../../litellm/daswork_enterprise/tests/test_native_key_disabled.py)。普通 Key 可签发、按指纹更新和读取；显式 `rpm_limit: null` 清除 RPM，省略 TPM 则保留其值。配置审计时间、期限、JSON 对象 Metadata 和撤销归档均按预期。带 Tag 的签发保留原生 403，Key 和 Tag 均未落库。 | 两侧直接调用原生 ASGI，实库只安装原生表；未覆盖完整进程启动或多实例缓存。 |
| 关闭态：原生 Key → Responses | 工作树和批准开源根均通过同一[流式用例](../../litellm/daswork_enterprise/tests/test_native_responses_disabled.py)。缺凭据返回 401 且零发送；原生签发的 Key 通过真实 Router 发送一次，原生 SSE 正常结束并返回相同用量和费用。 | 供应商传输是合成夹具；流中费用不是持久化费用，不证明账务可切换。 |
| 启用态：已有产品入口回归 | 复用原生指纹后的 47 个定向用例通过。历史 13 项验证了限额省略与清除、Tag 和审计时间一同回滚、限额更新在两条 Responses 入口生效；未复用审计函数的反例因 `settings_updated_at` 未写入而失败。恢复核心更新片段后，7 项定向复验通过；[实库用例](../../litellm/daswork_enterprise/tests/test_ledger.py)强制制造同指纹、不同别名的签发冲突，返回 409，原 Key 不变且新 Tag 未认领。 | 签发、完整改绑和 Responses 尚未迁入原生处理。 |
| 启用态：原生限额处理 | 接入 `apply_key_update` 后通过 8 项定向实库回归；同一 [Java HTTP 合同用例](../../litellm/daswork_enterprise/tests/test_ledger.py)确认原生策略拒绝不写入或失效缓存，响应不含策略内部原因；策略不能扩展为软预算更新，原生预读后的 Metadata 并发变更也未被覆盖。普通 Key 和不存在的指纹仍返回产品 404。未接线快照以同一用例复跑，在策略应拒绝时错误返回 200。 | 通过产品 HTTP 入口验证合同，未重跑 Java 到网关或 Desktop 联验，未冻结正式候选。 |
| Java：Key 适配合同 | `NativeV1AdminAdapterTest` 和 `NativeSessionKeyContractTest` 共 65 项通过。 | 使用本机 HTTP 测试替身验证 Java 边界，不是 Java 到候选网关的联验。 |

对照使用隔离 PostgreSQL／Redis。本地运行时来自同一个缓存镜像 `sha256:f7bb717131a451bbd15370d0a9735790574489901f98fb1619d2904e31df1e9a`；关闭态分别加载工作树和批准开源根的 Python 核心，两边使用同版本的原生扩展及 Prisma 数据库结构。无网络的镜像探针确认 `premium_user` 未启用、`enterprise` 和 `litellm_enterprise` 均不可导入，原生与 DasWork 入口可导入。该探针不是网关启动测试，也不替代最终镜像的依赖及产物审计。`make check-daswork` 通过，核心未新增类型错误。这是开发回归，不是同一正式候选的完整启动、联验或第 7 节证据。

## 第 294 轮正式候选的接点复核

以下结论对应镜像 `8961c405`。所核对的 11 个运行文件与冻结提交的 Git blob 逐一匹配。普通原生 Key 的 74 项预算规则、预算管理的 23 项测试，在关闭接入、禁网并使用测试替身的条件下，候选和批准开源根逐项通过。独立空库运行的原生 Key 与 Responses 对照覆盖了真实持久化、路由和 HTTP 合同行为。[核心差异](../../management/testing/results/litellm-parity-20261114/round-294/oss-core-diff-locations.json) · [预算用例](../../management/testing/results/litellm-parity-20261114/round-294/native-budget-policy/verified.json) · [空库配对](../../management/testing/results/litellm-parity-20261114/round-294/close-state/verified.json)

| 差异块 | 保留依据和复核结果 |
| --- | --- |
| Key 签发和改绑的写入接点 | 保留 `apply_key_generate` 和 `apply_key_update` 的可选写入接点。Java 的签发和改绑需要在同一事务完成新成员关系核对、可信 Tag 认领和 Key 写入。原生默认写入无法加入该事务，事后 Hook 无法在 Key 冲突时撤销 Tag。候选实库用例强制同指纹冲突，原 Key 保留且新 Tag 回滚。限额更新保持省略与清除语义，普通原生入口和预算规则已有关闭态配对。[原生 Key](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py) · [事务写入](../../litellm/daswork_enterprise/subjects.py) · [签发回滚与限额用例](../../litellm/daswork_enterprise/tests/test_ledger.py) · [同镜像实库记录](../../management/testing/results/litellm-parity-20261114/round-294/storage/driver-60189.log) |
| 原生 Key 删除及管理告警 | 删除沿用原生撤销、归档和缓存失效。保留删除观测脱敏作为产品合同例外，避免管理请求的完整缓存和撤销列表进入日志或告警。候选实库验证了按明文、指纹及别名撤销后的归档、缓存、费用和访问组结果，告警请求字段只传数量。通用告警未修改的分支保留后续配对。[原生删除和告警](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py) · [告警脱敏](../../litellm/litellm/proxy/management_helpers/utils.py) · [撤销实库用例](../../litellm/daswork_enterprise/tests/test_contracts.py) |
| Responses 路由策略与发送前复核 | 保留原生创建和计数路由上的可选认证策略，以及 Router 绑定范围和物理发送前的授权接点。产品应用才注入策略。入口认证处理不了后续重试、回退或计数等待期间的撤权。真实 Java 撤权后，重试保留首次发送并阻止第二次，两条计数入口零发送且无费用或日报增量。候选和开源根原生模式都验证了三个创建和计数别名的无凭据 401、有凭据响应及发送次数。回退的更多权限分支已有候选实库证据，待与固定参考完成配对。[原生路由](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py) · [路由范围](../../litellm/litellm/proxy/route_llm_request.py) · [物理发送](../../litellm/litellm/llms/custom_httpx/http_handler.py) · [Java 联验](../../management/testing/results/litellm-parity-20261114/round-294/product/writer-tree-verified.json) |
| Responses ID 签发 | 保留共用的 `seal_managed_response_id`。产品使用自身配置的签名密钥，原生 Hook 仍使用原生密钥来源。两侧原生流式用例核对创建和完成事件 ID 一致，且能解回原始供应商 ID。候选实库另验证了产品两条入口的历史 ID、跨主体拒绝和路由亲和。[共用签发](../../litellm/litellm/proxy/hooks/responses_id_security.py) · [产品签发](../../litellm/daswork_enterprise/response_ids.py) · [范围及亲和实库用例](../../litellm/daswork_enterprise/tests/test_ledger.py) |

此处结论覆盖表内差异块。HTTP 传输的上传超时边界、日志脱敏其他分支及报表接点继续逐处核对。

## Redis 熔断的取消恢复

第 294 轮在共享 Redis 熔断器遇到半开探测取消时恢复到开放状态，原生部署也会触发。修订将取消恢复限定到 DasWork 网关生命周期持有的协调缓存。预算准入、原生费用计数和限流继续共用原客户端和熔断器，原生部署沿用批准开源根的取消行为。任务结束后恢复缓存原设置。[熔断接点](../../litellm/litellm/caching/redis_cache.py) · [产品生命周期](../../litellm/daswork_enterprise/app.py)

独立对照使用合成 Redis 命令和真实任务取消。批准开源根与修订镜像的关闭态均在取消后保持半开，后续调用快速失败。启用 DasWork 对应的恢复范围时，下一次探测成功并关闭熔断器，退出该范围后恢复原生行为。第 295 轮的类型检查发现上下文管理器返回标注已弃用，改用 `AsyncGenerator` 后在第 296 轮重新验证了取消对照。[第 295 轮静态记录](../../management/testing/results/litellm-parity-20261114/round-295/static.log) · [第 296 轮复验](../../management/testing/results/litellm-parity-20261114/round-296/redis-scope/verified.json)

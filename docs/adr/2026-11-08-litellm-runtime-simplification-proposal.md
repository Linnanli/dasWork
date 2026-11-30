# LiteLLM Runtime 裁剪与职责调整方案

**状态：1.106.0 实施记录；其镜像、逐请求 Hook 和日期补丁决定已被替代。** 当前部署使用 1.109.1，保留原生时段/星期定价，不再接受指定日期。见[现行执行计划与退役证据](../specs/litellm-enterprise-license-free-execution-plan-20261127.md#2026-11-29-开发环境清理与复测)。

**当时的决定：** 1.106.0 保留 `off_peak_dates` 和费率重载补丁，由镜像构建校验。升级及替换当时由 [Issue #10](https://github.com/Linnanli/dasWork/issues/10) 跟踪。以下原文保留决策理由，不是当前部署步骤。

**2026-11-08 提出，2026-11-11 更新。**

**决策人：项目负责人。**

目标是让 LiteLLM 承担原生网关职责，Java 承担企业业务规则，Python 只补原生能力的具体缺口。优先删除已退出的旧链、重复入口规则和额外配置核对，再评估采用固定版本的官方镜像；通过功能回归验证正常业务。

### 2026-11-11 日期探测裁剪

- Python 移除日期能力私有接口及专用进程控制，Java 移除启动探测。产品派生镜像验证所选基础 Runtime 的安装清单和补丁；原生管理继续按产品镜像合同提供日期输入，并通过原生模型接口保存。
- Builder 只核对构建输入和依赖一致性，最终 Runtime 层核对实际安装内容并生成 `runtime-manifest.json`。派生构建复用该清单，并要求存在已校验的产品补丁。
- 定向验收覆盖 36 项 Java 单测、3 项 Java 与 LiteLLM 的 HTTPS/PostgreSQL 集成测试、11 项 Python 启动及会话 Hook 测试和 6 项补丁测试。Java 启动对旧路径零调用，带管理 Key 直连返回 404。已验证日期费率保存及回读、空目录启动后新增模型的费率重载与重启。合成费率验证覆盖 19 个计价场景和 10 个非法日期规则。派生构建拒绝无补丁和计价模块被修改的父镜像。
- 隔离构建复用同一固定版本的本地 Prisma 引擎并离线重新生成客户端。带补丁基础镜像 `c9d08aec3c69`、无补丁基础镜像 `1dc0d0a7033f` 和产品派生镜像 `e703d553bc68` 均构建完成。已运行新版 Builder 和 Runtime 校验，基础镜像均只保存一份安装清单。全新 Prisma 网络下载未完成，现有部署未升级。

### 2026-11-09 实施进展

- 固定版 LiteLLM 1.106.0 的通用 Guardrail 只实现 `apply_guardrail`，缺少逐次部署发送前的检查入口及现有 mTLS 客户端接线。保留会话发送前 Hook，已用隔离夹具验证重试前重新检查、拒绝及原生 401。
- 原生异步 Responses 在原生 HTTP 发送前检查，转换路径由 `acompletion` 部署回调检查。两条路径复用原有 mTLS 会话检查。候选镜像 `90a108f42795` 的 19 项定向测试通过，覆盖带本地函数工具的 JSON/SSE、Java 拒绝、不可用及错误回包。原生直发和协议转换均验证了成功重试与回退，每次新发送前重新检查，首次发送后撤权时均无第二次上游发送。LiteLLM 回退失败时仍返回首次上游的错误。
- Hook 同负载对照按候选、裁剪前、候选执行。每轮 4 路并发、24 次上游发送，使用同一 LiteLLM、Java、PostgreSQL、Redis、会话 Key 和合成上游，只切换 Python 策略包。三轮成功 mTLS 检查依次为 24、48、24 次，相关 PostgreSQL 查询为 72、144、72 次。裁剪前在 `aresponses` 和 `acompletion` 各检查一次，候选仅在 `acompletion` 检查。三轮均新建 3 次 TLS 连接，其余复用。首 token P50/P95 依次为 184.8/258.2、220.2/378.5、159.5/371.9 ms，单次 Hook 为 44.8/97.8、40.8/72.5、35.9/128.7 ms，Java 接口为 24.7/34.2、23.3/41.9、21.2/41.4 ms。连接池取连接 P95 依次为 0.041、0.062、0.215 ms，PostgreSQL 查询总执行耗时为 12.1、32.2、14.0 ms，Redis `EXISTS` 与 `GET` 合计 52、96、48 次，服务端执行耗时为 0.282、0.560、0.265 ms。[定向验收入口](../../deployments/daswork/README.md#验证)
- 模型配置保存依据原生写入回执和 Java 本地提交，定向健康检查读取原生响应，当前模型及 Provider 启用使用已保存配置与健康结果。固定镜像对同一部署的三次合成探测依次成功、失败、恢复，未调用其他模型。已移除当前生效价采样卡片、停用的 Python Hold/V2 链和自写停流入口。旧诊断已改为检查本地模型和凭据记录、声明的 CNY 价格及独立诊断预算和套件。
- 定向健康检查已移除 Python 对 master Key 的额外限制。候选镜像 `da7f3fbdfddb` 中，master Key 和原生 `proxy_admin` 对同一部署均返回 200，各调用合成上游一次。员工会话 Key 返回 403，无凭据和错误凭据返回 401，均未调用上游。原生内部健康探测无需员工会话 RPC，日期能力私有接口仍只接受配置的管理 Key。候选镜像的 19 项定向 Runtime 检查通过。
- 固定镜像 `a60a24fe05992` 已通过隔离容器停止验收。使用部署配置的 30 秒 Uvicorn 等待和 40 秒容器等待，空闲退出约 3.6 秒，活动流收到停止信号后继续发送直到原生 `response.completed`，约 4.0 秒退出。上游持续挂起时，约 34.0 秒退出，客户端只收到已发送的 SSE 事件。两次流式请求各检查一次会话、发送一次上游请求，容器均退出 0。会话服务和上游使用合成夹具，原生认证、TLS、PostgreSQL、Redis、Responses 和容器停止均实际执行。
- 指定的本机 Compose 已用现有 Nginx 发布两条 HTTPS Responses 路由。两条路由均要求认证，管理和私有路径从外部返回 404，错误方法返回 405。Java 到 LiteLLM 的管理连接和会话 Hook 使用内部 TLS，Hook 的 mTLS 拒绝探测通过。
- 实际 Electron 和固定 app-server 已在隔离环境通过认证错误和流失败回归。网关原生认证拒绝时收到两次 401，上游发送 0 次。合成上游返回 401 时收到一次 401 和一次原生冷却 429，上游发送 1 次。上游中途断开时收到一次 HTTP 200 及原生 `response.failed`，上游发送 1 次。三次失败均显示错误并保留企业登录、原对话和原 Key 期限。解除故障及适用的冷却后，每次显式续发仅请求网关和上游各一次，原对话均正常结束。隔离场景使用模拟企业许可和合成上游。[定向验收入口](../../deployments/daswork/README.md#验证)
- 部署探测已使用 Desktop 配置的 HTTPS 地址，支持系统 CA 和单独配置的入口 CA。旧部署先按说明准备证书并执行所需迁移。13 项部署定向检查通过。实际 Nginx 与合成 TLS 上游的隔离联验中，8 项外部探测通过，仅两条 Responses 请求到达上游，错误域名或 CA 均被拒绝。
- 本机常驻项目 `daswork` 更新前备份了三个数据卷和部署配置，沿用原 CA 签发新的内部 TLS 与 HTTPS 入口证书。业务库从 V062 迁移至 V065，七个服务健康。迁移后只读复核确认旧停流、Hold/V2、旧 Team 写入、凭据和权限认证失败以及会话 Key 表均为零行；原生 Key、凭据及模型表也均为零行，常驻项目无旧 Key 或日期配置需要迁移。
- 本机独立项目 `daswork-adr-dev` 使用独立数据卷和开发测试许可，管理入口 `http://127.0.0.1:8802`，推理入口 `https://127.0.0.1:8400/v1`。通过 Java 管理接口完成真实 DeepSeek Flash 的配置、定向健康、启用和授权。员工会话 Key 在 `/responses`、`/v1/responses` 均收到流式内容与 `response.completed`，原生库各记录 37 输入 token、12 输出 token 和 0.000085 元低峰消费，各关联 3 个部门归属 Tag。退出后原生 Key 已删除。计价以本地配置和原生日志验收，企业正式许可与供应商账单另属生产验收。[DeepSeek 官方价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)
- 完成 Hook 去重后，镜像 `90a108f42795` 已部署到 `daswork-adr-dev`，七个服务均健康。两条 HTTPS 路由各完成一次真实 DeepSeek Flash 流式推理，原生库最新两条消费记录分别为 37/13、37/11 输入/输出 token，费用为 0.000089 元和 0.000081 元。退出后立即用原 Key 请求返回 400，随后只读核对活动 Key 为零。固定负载的发送与检查次数由上方隔离对照验收。
- 同一开发项目以实际 Electron 和固定 app-server `0.158.0-alpha.2.1` 验证了员工登录、Key 签发、选模、单轮真实回复及退出。临时 app-server 启动器显式信任本机开发 CA。原生库新增一条成功消费记录，8,905 输入 token、29 输出 token、0.009021 元低峰费用；退出后原生 Key 数为零。
- 固定 Runtime 的隔离 HTTP 验收已通过原生成员新增、更新和删除。无凭据及错误凭据返回 401，继承型员工 Key 调用三个成员接口返回 403。
- 固定 Runtime 的内部 TLS 凭据验收通过。以管理 Key 分别对 `managed` 和旧 `c7` 凭据执行创建、查询、更新和删除，删除后查询返回 404，查询只返回遮盖值。以原生管理员 Key 对普通名称重复同样操作，确认原生权限可用。无凭据和错误凭据调用凭据接口均返回 401，受限员工 Key 返回 403。保留的日期能力私有接口仍只接受配置的管理 Key。18 项 Java 凭据适配器定向测试通过。
- Java 已接入原生 Team、成员和 Key 更新。签发前准备 Team 与成员授权，Key 继承 Team。首次、重复和恢复交付均在提交时检查 D01 当前授权，晚到 Key 走同一授权同步。已移除 Python 会话 Key 私有写入、回执查询和撤销清理中的旧回执等待。隔离 PostgreSQL／Redis 的 42 项定向集成测试通过，覆盖权限归零与恢复、调岗、部分成功、原 Key 清理和晚到创建。该组测试使用原生管理响应夹具。
- 两个实际桌面客户端已在固定本地镜像和合成上游中通过授权联验。预热缓存后撤掉的模型被原生拒绝，未调用上游，也未逐把更新 Key。零权限封禁和恢复通过。两个模型范围不相交的部门间发生部分迁移时，旧成员及两把未封禁的原 Key 保留。管理员显式重试后才清理旧成员，两把 Key 的身份和期限不变，均可继续推理。用 503 模拟原生 Key 更新成功但结果未送达，刷新没有重发写入。
- 候选镜像 `da7f3fbdfddb` 和两个实际桌面客户端已通过跨祖先部门预算验收。调岗前发出、调岗后结算的请求按原部门和原祖先 Tag 计费，之后的请求按新部门和新祖先 Tag 计费，共同祖先累计两边的费用。原祖先预算超限时新请求仍正常，新祖先预算超限时原生返回 422，上游调用和消费记录均未增加。恢复预算后两把原 Key 和各自期限保持，历史消费行未变，两个客户端退出后原 Key 均清理。隔离场景使用模拟许可和合成上游。[定向验收入口](../../deployments/daswork/README.md#验证)
- 固定镜像已通过晚到 Key 和签发回包超时联验。通过 Java 桌面登录及交付 API 暂停原生签发成功回包，撤权先纳入已交付及身份待回填的两个会话。回包释放后，晚到的原 Key 经封禁再交付。两把 Key 的 TLS Responses 请求均收到原生 401，均未调用合成上游。同部门另一名员工仍成功推理且只调用一次上游。恢复授权后，两把 Key 的秘密、期限和登录会话保持，均可正常推理。另一笔原生签发成功但回包超过 Java 的十秒等待，Java 找回原 Key 身份，重复交付仍为秘密不可用且没有重复签发。退出后四把原 Key 均已清理。[定向验收入口](../../deployments/daswork/README.md#验证)
- 候选镜像 `da7f3fbdfddb` 已通过连续授权变更验收。旧撤权在原生端成功封禁两把 Key 后暂停 Java 提交，先提交新授权。等待期间两次重复交付均返回待处理且未返回秘密，原 Key 推理返回 401，同部门另一名员工仍正常推理。Java 释放提交后识别并丢弃过期撤权结果。新授权各原地更新一次，两把 Key 的秘密和期限保持，均可正常推理。[定向验收入口](../../deployments/daswork/README.md#验证)
- 候选镜像 `da7f3fbdfddb` 已通过 Key 交付的三次 Java 进程中断验收。分别在原 Key 身份已提交、密文摘要已提交、Redis 密文已保存且尚未判定交付时执行 `SIGKILL`。重启后原登录、Key 身份和期限保持，每个会话只发送一次原生签发。前两个场景的状态查询和重复交付均返回不可用。第三个场景在中断前发生撤权且原生成功回包被替换为 503，重启后保留密文但查询及重复交付均返回待处理，未补发授权写入。管理员显式核对后原 Key 的 TLS Responses 返回 401，上游调用为零。恢复授权后同一秘密可正常推理。三把 Key 均在退出后清理。隔离场景使用实际 Java、PostgreSQL、Redis 和 LiteLLM，企业许可及上游为夹具。[定向验收入口](../../deployments/daswork/README.md#验证)
- 已接通部门 Team 独立同步。无有效会话或员工权限未变化时，部门仍可更新模型范围。部门扩大权限前，须确认相关零权限员工的有效 Key 已封禁。隔离 PostgreSQL 集成测试覆盖无会话、员工权限不变、封禁被拒绝或结果未知、管理员重试后恢复。Team 的写入状态由现有部门映射保存，复用权限任务和管理员核对入口。
- 固定 Runtime 和实际桌面已通过 Team 写入的两种传输故障验收。原生 Team 写入成功后，测试分别延迟回包超过 Java 的十秒等待，并在回包只发送部分内容时中断连接。两次均只发送一次写入，管理页显示授权同步未完成，刷新没有补发。已有成员、会话、Key 和期限保持，原对话各续发成功一次，各只请求上游一次。管理员显式重试各发送一次 Team 写入并确认同步，随后退出清理原 Key。隔离场景使用模拟许可和合成上游。[定向验收入口](../../deployments/daswork/README.md#验证)
- Java 生产源码和打包产物已退出旧 Team 写入、回执、生效观察及执行 Key 证据门禁。旧协议仅保留为历史测试夹具，历史状态查询和原 Key 清理继续使用原有记录。69 项定向单测及 10 项集成测试通过，覆盖现行 Team 授权、调岗、原 Key 清理及历史未决记录。Python 已删除相应私有接口，固定镜像的 20 项定向启动与入口测试通过。
- Java 已关闭旧 Hold 及凭据认证失败写入口。通过服务身份校验的旧 POST 返回 410，生产代码已移除两种拒绝记录的写入。原记录查询、原 Hold 收尾和历史拒绝判定继续保留。20 项定向单测及 6 项隔离集成测试通过，实际 mTLS 验证旧请求未新增两类拒绝记录，并覆盖现行会话检查及历史回归。
- 诊断私有模型、凭据、价格证明及旧 `:ready` 已下线。固定镜像的 19 项定向测试通过，覆盖旧路由拒绝、日期能力和会话 Hook。管理端 75 项定向单元测试及 12 项定向集成测试通过，覆盖模型保存、诊断绑定、资格判断、日期价格写入和原生价格重载及重启。独立诊断仍按现行范围延期，本期验证新建请求返回 410、历史查询及必要清理。
- 指定日期扩展及价格重载补丁继续由固定版本承载。2026-11-09 复核时，上游日期计价 PR 仍为开放草稿。最新正式发行版 LTS 1.108.3 的计价实现中未找到本项目的 `off_peak_dates` 或上游草稿的 `override_dates`。官方 DeepSeek 文档仍说明公共假期未纳入低峰计价。[上游 PR](https://github.com/BerriAI/litellm/pull/42880) · [LTS 计价源码](https://github.com/BerriAI/litellm/blob/v1.108.3/litellm/litellm_core_utils/llm_cost_calc/utils.py) · [官方分时计价文档](https://docs.litellm.ai/docs/providers/deepseek#off-peak-pricing)
- 阶段 5 迁移盘点以只读事务核对了本机常驻和开发两个 Compose 项目。常驻项目的当前 Java 配置和 LiteLLM 部署均为零条；开发项目各一条，均未设置指定日期。两套 Java 配置历史也未发现日期字段，两套部署共用的静态模型列表为空。当前本机环境没有待转换的日期记录。正式升级仍需复查目标数据，并用含指定日期的独立夹具验证迁移和回滚。
- 阶段 5 的数据库恢复演练已通过。将常驻项目升级前的 Java 和 LiteLLM PostgreSQL 备份分别恢复到无网络的临时容器，两个 PostgreSQL 17 实例均能启动并以只读事务查询。Java 迁移记录恢复到 V062，当前配置表可读；LiteLLM 原生模型和 Key 表可读。临时容器和数据卷已清理。候选镜像选定后仍需验证对应迁移和回滚，并在正式切换前制作新的备份。

2026-11-08 已确认：权限同步由 Java 直接调用 LiteLLM 原生管理 API，同步等待并设置合理超时；删除该链路的自写 Python 编排、原写入结果记录及查询，不再以原生提供等价操作查询、幂等或版本条件能力作为删除前提。同日补充确认：取消“当前 Router 的模型、凭据和价格读取/核对”整项功能，Java 和自写 Python 均删除额外配置读回比对及内容证明，不转移到 Java，也不以原生查询重建等价核对；删除 HTTP 401 转 400 的自写转换，恢复原生认证错误语义，不以客户端认证恢复验证作为保留转换的条件。

2026-11-10 范围调整：本期沿用已验收的固定 LiteLLM 镜像及 `off_peak_dates` 扩展。原计划阶段 5 的官方镜像升级、日期配置迁移及补丁退出，移至 [Issue #10](https://github.com/Linnanli/dasWork/issues/10) 单独交付。上游正式发布是后续升级的前置条件。

2026-11-09 补充确认：由 Java 在会话 Key 交付提交处协调并发权限变更，晚到的创建结果按当前授权处理，覆盖首次、重复及恢复交付。复用现有权限版本、会话 Key 关联、加密交付存储和短事务锁，不恢复 Python 写入追踪。具体见[Key 交付与权限变更协调](#key-交付与权限变更协调已确认)，验收范围见[实施进展](#2026-11-09-实施进展)。

**2026-11-09 实施前提确认：系统仍处于开发阶段，目前不存在需要保留或迁移的旧会话 Key。** 本期直接按目标合同实现签发、解析、查找和删除，不建设新旧 Key 并存兼容、旧 Key 批量迁移或部分迁移失败处理；此前“部分旧 Key 未迁移成功时，只改成员权限还不够”的风险不适用于当前实施前提。方案运行后已签发 Key 的权限更新、零权限封禁及恢复、多客户端调岗，以及新建 Key 与撤权的并发协调仍须实现和验收。下文调岗中的 Key 迁移指部门归属变化，不是旧格式 Key 向新格式迁移。

## 一 约束与职责

沿用[现行范围](../specs/litellm-native-current-scope.md)和[管理项目边界](../../management/AGENTS.md)：本期为单个 LiteLLM 服务实例；多实例、fleet 和逐 worker 采集继续延期。保留多个员工和客户端、部门及祖先 Tag＋Budget、单实例预算并发、组织授权和必要清理。

| 负责层 | 唯一负责的规则 |
| --- | --- |
| LiteLLM | Key 认证、接口权限、模型权限、原生预算和限流、计价及原生日志统计 |
| Java | 企业账户和登录会话、组织映射、业务授权计算、会话 Key 绑定及原地更新、Key 交付与权限变更的提交协调；直接同步调用原生管理 API、超时和错误反馈、管理员核对 |
| Python 扩展 | 原生 HTTP 集成无法满足要求时的最小会话 Hook；必要且有退出条件的价格补丁及能力适配。权限同步、原写入结果追踪及已取消的 Router 配置核对/内容证明均不保留自写 Python |
| 部署入口 | TLS、外部路径发布范围、内部管理连接；复用现有反向代理和 Docker 部署，不新增网关服务 |
| Desktop | Main 管理凭据和受控配置，Codex app server 发起推理；遵守 Main、preload、Renderer 边界 |

普通调岗和授权更新保留原会话、Key 秘密及各自原期限，不因同步失败强退会话。退出、禁用、重置等安全撤销独立保留。权限同步失败或超时向管理端报错并显示待核对，不标记同步成功，不在当前调用内自动补发写入。本文不增加替换 Key、逐请求 Main 签名、请求登记、发送许可、任务额度或 Java 计价。

## 二 逐项处理决定

| 能力 | 建议 | 调整内容和退出条件 |
| --- | --- | --- |
| 自行编译固定 LiteLLM 源码及 Rust 依赖 | 目标改为官方镜像基础上的薄扩展 | 固定发行版和镜像 digest；先验证企业功能、扩展加载和必要补丁，再退出项目自建整套依赖的生产构建链。仍需源码补丁时保留现有构建作为过渡，不先删再补 |
| 镜像和源码校验 | 缩减并集中 | 保留镜像来源、实际包版本、扩展版本及必要补丁身份；依赖原处理器行为的扩展保留针对性兼容核对。删除重复的全目录指纹及无消费者的证明字段；不能把 digest 当作业务验收 |
| 价格重载后的部署成本回放补丁 | 暂留 | 选定目标镜像实际通过 DB-only 部署的价格重载测试后删除；不能只因上游 PR 已合并就删除 |
| 原生小时和星期分时价格 | 保留原生能力 | 继续通过管理表单及原生配置/API 填写数据，不在 Python 中硬编码供应商价格 |
| 指定日期全天分时价扩展 | 本期保留，镜像构建校验 | 后续由 [Issue #10](https://github.com/Linnanli/dasWork/issues/10) 跟踪；官方镜像通过日期计价及迁移回归后，删除对应补丁和旧字段 |
| 当前会话 Hook | 保留检查，优先验证原生 HTTP 集成 | 先验证 `generic_guardrail_api` 调用 Java 的方案；满足原生认证并存、可信 Key 归属、强制执行、失败拒绝、每次 deployment 发送前检查及现有服务间认证要求后，删除对应自定义 Python Hook。不能满足时只保留具体缺口的薄适配；普通单次发送只增加一次 Java RPC。<br>**Java 联动。** 替代条件通过后调整 `NativeSessionAdmissionController` 的协议和服务间认证接入，复用 `NativeSessionAdmissionService` |
| 旧 Hold、V2 登记、Main 确认、deadline/续租 watcher、旧 finish/cancel 及认证失败任务命令 | 删除停用实现 | 先分离仍被 SessionPolicy 引用的异常分类、常量和上下文工具，再删旧实现、不可达分支及仅服务旧链的测试。历史数据、报告和必要存量清理保留。<br>**Java 联动。** 核对 `GatewayRequestHoldController`、`GatewayRequestRegistrationController`、诊断 Hold 入口及对应 Store，只清理服务于已退出调用的路径 |
| Python 全局管理接口白名单 | 在部署边界接替后删除 | 对外发布实际使用的推理路径，管理和私有接口走内部连接；身份和权限继续由原生认证及私有接口认证执行，不在 Python 再维护第二套完整原生路由表。<br>**Java 联动。** 权限同步切换前，先在内部管理连接上打通 `/team/member_add`、`/team/member_update`、`/team/member_delete`。当前入口会拦截这三个路径 |
| 凭据名后缀和模型 ID 的入口正则 | 删除项目特有约束 | 名称约定由 Java 创建逻辑维护，原生接口负责原生格式校验。DELETE 不再因 `managed` 与 `c数字` 的入口规则不同被挡住；合法 HTTP 路径和请求边界检查仍按框架处理 |
| 员工会话 Key 的 `allowed_routes` | 由 Java 设置、LiteLLM 原生执行，无需自写 Python | Java 创建会话 Key 时通过原生管理 API 传入 `allowed_routes`，LiteLLM 自己保存并执行限制。当前桌面只使用 Responses，目标合同的会话 Key 路由范围为 `/responses`、`/v1/responses`，退出未使用的 Chat Completions 路径。<br>**Java 联动。** 阶段 3 先完成并验证 `NativeV1AdminAdapter` 对目标路由集合的解析及其查找、同步、删除调用链，再启用 `NativeSessionKeyContract` 的对应签发及更新请求；两部分同批发布，解析适配不能推迟到阶段 4 |
| Java 管理身份与员工会话身份分离 | 保留原生机制，无需自写 Python | Java 使用管理凭据调用 LiteLLM 原生管理 API，由 LiteLLM 自己认证和授权；员工使用受限的会话 Key。管理凭据的使用本身不构成保留自写 Python 的理由 |
| 原生管理接口前额外的 master-only 限制 | 原则上退出 | 这是比原生角色权限更严格的项目策略，要求必须使用配置中的那一把 master Key，并非同一认证的等价重复。当前未提出禁止其他原生管理员凭据的独立业务要求，优先复用原生权限；确需保留个别限制时，记录具体业务规则及原生能力不足，不继续维护通用 Python 管理接口清单 |
| 仍保留的自定义私有接口认证 | 随接口保留或退出 | 项目自建接口若由 Python 直接处理、未经过 LiteLLM 原生认证，则必须验证调用方的管理身份；当前复用同一个管理密钥。删除接口时一并删除其认证代码，改用原生接口时复用原生认证；删除全局路由白名单不能让仍保留的私有接口失去认证 |
| 权限同步的业务编排 | Java 同步调用原生 API，采用 Key 继承 Team 与成员级模型权限，已确认 | Java 将部门最终允许名单写入 Team，将员工最终允许名单写入成员。会话 Key 继承 Team，零权限用原生 `blocked`。直接等待原生接口响应并设置合理超时，删除 Python 中转、编排和原结果查询。<br>**Java 联动。** `NativeV1AdminAdapter` 接通原生成员操作，`NativeSessionAccessService` 改接原生写入。`NativeSessionKeyService`、`NativeSessionKeyRepository`、`NativeSessionAccessRepository` 按下文协调交付与权限变更；`NativeCredentialConfiguration` 与 Key 合同一起调整签发及后续原地更新 |
| 当前会话 Key 原写入结果查询 | 删除自写 Python，实现决策已确认 | 删除 `:ready`、`:write`、`:observe`、进程内写入记录及对应 Java 调用、状态解析和门禁，改为直接等待原生管理 API 响应。不建设替代操作查询、幂等服务、版本条件写入或结果轮询。<br>**Java 联动。** 清理 `NativeV1AdminAdapter`、`NativeSessionAccessService` 和 `NativeSessionAccessRepository` 的旧回执链，以及 `NativeSessionKeyCleanupService` 和 `NativeSessionKeyCleanupRepository` 中等待旧回执才能删 Key 的条件 |
| 旧 Team 写入回执与恢复 | 删除自写 Python 扩展 | 退出旧 Team 写入追踪及原结果查询，不继续将其作为新权限同步的前置。历史记录保留，切换前核对存量实际状态；不伪造旧成功回执，也不把长期保留查询扩展作为删除前提。<br>**Java 联动。** 清理 `NativeModelPermissionSyncService`、`NativeModelPermissionSyncRepository`、`NativeModelPermissionSyncWorker` 的旧发送与查回路径，以及 `NativeManagedConfigurationService` 对旧 Team `:ready` 的调用 |
| 认证缓存 `:auth-object`、旧 Team 读回和生效观察后台任务 | 建议删除整组自写观察链 | 当前目标下属于额外的生效证明机制，主要服务旧执行 Key 门禁。LiteLLM 原生认证缓存和 `/team/info` 继续使用，撤权效果通过实际请求回归验证。<br>**Java 联动。** 建议采纳后清理 `NativeV1AdminAdapter` 的私有读取、`NativeModelPermissionEffectivenessService` 和 `NativeModelPermissionSyncWorker` 的观察任务与结果写入，以及 `NativeKeyBindingResolver`、`NativeExecutionKeyContext` 中依赖观察结果的旧门禁 |
| 进程观察 | 随已取消的读取和证明链退出 | Router 配置读取、权限写入追踪和日期探测退出。日期计价的安装验证集中到镜像构建 |
| quiesce/drain 停流与排空 | 建议删除自写控制链 | 当前没有生产停流调用方，本期单实例也没有交付进程退役编排的要求。删除私有停流接口、逐请求计数及停流证据条件，保留历史日志。正常服务关闭复用服务器优雅退出和容器停止等待，并验证流式请求的退出行为。<br>**Java 联动。** 建议采纳后清理 `NativeProcessQuiescenceService`、`NativeProcessQuiescenceRepository`、`NativeProcessApiAdapter` 的专用方法和 `NativeManagementConfiguration` 的接线 |
| 当前 Router 的模型、凭据和价格读取/核对 | 整项删除，已确认；Java 不接替核对 | 删除私有读取、额外原生读回比对、内容证明及其门禁。正常管理 API 同步等待响应，业务校验和 CRUD 必要读取继续由各自流程负责。<br>**Java 联动。** 清理 `NativeManagedConfigurationService` 及旧诊断证据消费者，调整保存、启用和模型可授权判断中依赖读回或证明的部分，并退出专用生效价采样接口。具体代码见[额外核对条目](#模型凭据和价格额外核对整项删除已确认) |
| 定向健康检查 | Java 直接调用原生接口，建议删除专用 Python 包装 | Java 调用原生 `GET /health?model_id=...`，LiteLLM 执行供应商测试。若暂留自写会话 Hook，只处理原生管理健康调用的必要兼容。<br>**Java 联动。** 建议采纳后由 `NativeModelHealthApiAdapter` 直接解析原生结果，再退出 Python 的 `LIVE_TARGETED_V1` 标记及专用包装。健康检查前后的配置比对随上项已确认的读回裁剪退出 |
| SSE 认证失败终止包装 | 优先复用原生，建议删除重复包装 | 固定版本的原生 Responses 链已有开流前认证拒绝、流内异常终止及清理；不以“原生不会结束 SSE”为保留理由。结合会话 Hook 替代和实际客户端验证后退出自写错误帧及输出截断，失败后不再发送的业务要求单独验证 |
| 回调必须位于第一位的逐请求检查 | 建议删除 | 这是项目附加约束，并非 LiteLLM 对所有认证 Hook 的要求。当前没有必须占据数组首位的独立依赖；正常注册并验证发送前检查生效，不因其他合法回调排在前面就拒绝整次推理 |
| HTTP 401 转 400 | 删除，已确认 | 删除 Python 将原生认证失败或上游认证异常统一改写为 HTTP 400 `NATIVE_AUTHENTICATION_TERMINATED` 的处理，沿 LiteLLM 原生错误语义返回；开流后沿原生流错误协议处理。清理客户端和测试中只服务该转换的依赖，推理认证失败不触发企业账号退出。认证恢复沿原生客户端机制执行，验证实际行为但不以验证结果为保留转换的条件，不另建等价改写链。<br>**Java 联动。** `GatewayAuthenticationTermination` 和 `GatewayRequestHoldController` 的同名错误用于旧任务控制，按旧 Hold 条目处理 |

后台 Responses、其他推理协议和原生管理 UI 不在本次新增范围。删除入口白名单前必须确认没有额外推理路径被意外开放，所有已发布的推理路径均受同一会话检查约束。

## 三 会话检查、权限同步与旧观察退出

### 会话检查先验证原生 HTTP 集成

会话有效性和业务归属校验已经由 Java 接口实现，不要求把业务规则写在 Python。LiteLLM 的自定义 `callbacks` 配置加载 Python 实例；但原生 `generic_guardrail_api` 可以配置 HTTP 服务地址，由 Java 按官方 Guardrail 协议实现接口，返回 `NONE` 或 `BLOCKED`。固定参考源码也包含此集成，所以“会话检查必须自写 Python”不能作为本方案的既定结论。

该方案不是把现有 session-admission URL 直接填进 `callbacks`。原生集成使用自己的路径和请求/响应合同，还会传递提取后的正文及身份元数据；应复用 Java 现有会话服务作薄协议适配，不复制业务规则或增加状态表。需要核对额外正文传输是否可避免，以及 Key 摘要是否确实来自原生认证结果而不是调用方可改的字段。

原生 `pre_call` 检查与每次 deployment 的发送前检查不是同一执行点，不能假定自动重试和 fallback 都会重新检查。替代验证还包括：客户端不能关闭检查、Responses 流式及纯工具请求都不跳过、超时和非法回包拒绝、现有 mTLS/证书信任可配置。仅满足“能访问 Java URL”不表示替代验收完成；这些验证不新增业务规则，也不预先扩大本期推理协议。

桌面客户端通过 Codex app server 发起 Responses 推理时使用 `stream: true`，请求体不会发送 `background: true`。本次 Hook 替换以现有桌面调用为范围，服务端对 `background: true` 的拦截不列入替换验收。[客户端请求构造](../../codex/codex-rs/core/src/client.rs#L875) · [请求体定义](../../codex/codex-rs/codex-api/src/common.rs#L209)

优先使用[原生 HTTP Guardrail](https://docs.litellm.ai/docs/adding_provider/generic_guardrail_api)；具体执行时机对照[每次 deployment 回调](https://docs.litellm.ai/docs/observability/custom_callback#per-attempt-deployment-hooks)。只有确认存在不能复用原生能力解决的缺口，才保留相应自定义 Python 适配。

### SSE 结束、回调位置和 401 转换分别处理

2026-11-09 当前实现。Python 使用原生 401 和 SSE 收尾，启动时注册会话 Hook，已删除固定回调位置检查。Desktop 已删除专用 401 转换标记处理。实际桌面的认证恢复和流内失败已在固定镜像及合成上游中验收，发送次数见文首进展。下方为 2026-11-08 的决策记录。

2026-11-08 源码核对：当前锁定 LiteLLM 1.106.0、commit `246c0e126b6ef09654af058a9f0cb966ad78c18d` 的 Responses 入口先执行原生认证；认证拒绝时不会进入正常推理流。流已开始后，原生生成器捕获异常，输出 `response.failed`、结束迭代并执行清理；若配置首字节前 keepalive，晚到的失败也有原生 SSE 错误帧和返回路径。因此“认证异常导致本次流结束”已有原生实现，无需仅为这一行为再写 Python。此结论不表示流中持续轮询登录状态，也不表示 Router 的重试/fallback 或客户端重发自动被禁止。建议在会话检查替代验证中覆盖失败流的实际解析，再删除重复包装；尚未实施。

现有 `app.py` 在启动后把自写策略插到 `callbacks[0]`，并在每次推理前检查它仍为首项；即使策略仍存在，只要其他回调排在前面，也会拒绝请求。原生回调机制会遍历已注册回调，位置可能影响具体回调的数据处理先后，但不存在所有会话 Hook 必须占据第一位的统一规则。当前检查没有独立业务依据，有过度设计成分，建议删除固定下标门禁，使用正常注册和必要的启动校验，并通过行为回归确认会话检查在发送前执行；不另建逐请求回调完整性巡检。

当前 Desktop 的推理错误路径只终止本次调用并显示错误；`NATIVE_AUTHENTICATION_TERMINATED` 另有清晰提示和禁止传输恢复的分类，没有接到 `AuthService` 的退出登录操作。`AuthService` 的 HTTP 401 判断仅用于其固定 Java 账号接口（如 `/desktop/auth/me`、`/desktop/ai/session-key:deliver`）；这些接口返回会话撤销才会清除本地登录状态。因此不能以“推理收到 401 会自动退出企业登录”为当前转换的依据，上游供应商凭据失败也不等于员工登录已失效。

**2026-11-08 已确认：删除 HTTP 401 转 400。** 此决定替代此前“结合认证重试验证后再决定”的建议，尚未实施。删除 Python 将原生 HTTP 401 或上游认证异常统一转换为 HTTP 400 `NATIVE_AUTHENTICATION_TERMINATED` 的响应改写，按 LiteLLM 原生状态码及错误结构返回；HTTP 头已发出时使用原生 SSE 错误协议收尾，不试图把已开始的 HTTP 200 流改成 401。同步清理只服务该转换的客户端标记识别、特殊恢复分类和测试断言，保留正常错误展示、脱敏及本次调用结束处理。会话业务检查自身的拒绝行为、SSE 包装和回调位置检查仍按各自条目处理，不因共享错误常量而扩大删除范围。

认证恢复沿原生客户端机制执行：企业 provider 配置使用本地 `auth.command` 读取会话 Key，本仓库 app-server 源码对 HTTP 401 存在独立于普通请求重试次数的恢复分支，命令式凭据源可被再次调用后重发推理；这不会执行企业账号退出。以实际打包二进制验证原生认证失败、上游 401 和流内失败的错误展示、恢复及发送行为，作为实施回归记录，不再作为保留状态码转换的前提，也不新增等价改写、请求登记或后台任务。本次只完成源码核对和方案更新，未运行实际二进制联验。

证据：[锁定版本](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/runtime-lock.json)、[原生 Responses 入口](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/response_api_endpoints/endpoints.py#L198)、[原生流错误收尾](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/proxy_server.py#L10275)、[原生回调遍历](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/utils.py#L2558)、[项目入口包装](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/daswork_native_policy/app.py)、[桌面推理错误处理](../../desktop-app/src/main/codexChatRuntimeService.ts)、[账号接口处理](../../desktop-app/src/main/auth/AuthService.ts)、[企业 provider 配置](../../desktop-app/src/main/taskExecution/NativeCreation.ts)、[app-server 的 HTTP 401 恢复分支](../../codex/codex-rs/core/src/client.rs)、[命令式凭据恢复](../../codex/codex-rs/login/src/auth/manager.rs)。

### 认证缓存、旧 Team 读回和生效观察：建议删除

2026-11-08 评审判断：按当前已确认的 Java 直接同步调用原生 API、合理超时方案，这组常驻观察和旧生效门禁有过度设计成分，建议整体退出自写实现，不再为权限同步提供额外前置条件；该建议仍属于待采纳条目。

裁剪前，为区分管理接口中的 Team 配置与认证缓存对象，Runtime 提供本进程 `/team/info` 读回包装和 `:auth-object` 缓存优先读取，Java 后台定期比较、保存结果并校验证据。这些检查主要服务旧执行 Key 门禁。2026-11-09，生产装配和源码已退出该协议。

额外复杂度包括定时数据库查询、内部 HTTP 调用、观察状态记录、源码摘要适配和旧业务阻断条件；其结果仍不能刷新旧缓存，也不能证明一次完整请求的模型授权与预算检查必然通过。旧测试通过“只改数据库”观察到旧缓存，不能据此断言正常原生更新接口存在已确认的缓存失效问题，也不足以支撑长期运行这套生效证明机制。

建议删除 Python `:auth-object`、`:read` 包装，Java `NativeModelPermissionEffectivenessService` 及专用观察调度、结果写入和旧执行 Key 证据门禁，清理其配置及调用方，保留历史审计记录。LiteLLM 自身的认证缓存、原生 `/team/info` 和实际请求权限检查继续使用；不新增另一套缓存刷新、TTL 等待或观察平台。排障按需使用原生管理 API 和日志。

验收覆盖预热缓存后的真实授权收窄、禁用和恢复，以及其他员工不受误伤。若实际请求暴露原生问题，再围绕复现结果处理具体缺陷；不以长期后台观察代替功能验收，也不通过删除观察把旧权限继续可用改记为成功。

证据：[历史缓存核对记录](../specs/litellm-native-permission-cache-audit-20261025.md)、[旧后台测试夹具](../../management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/model/NativeModelPermissionSyncWorker.java)、[现行会话授权同步](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionAccessService.java)。

### 进程观察缩减，quiesce/drain 建议删除

2026-11-09 当前实现。已删除自写停流入口和 Java 协调，正常停止由 Uvicorn 和容器接管。空闲、活动流收尾和等待超时已在固定镜像中验收。历史停流记录仍需在目标环境核对。下方为此前的方案和取舍。

2026-11-08 评审判断：这组功能原为进程停流、替换和退役准备，不是 Java 接入 LiteLLM 或普通会话认证的必要条件。按当前单实例范围，自写停流与排空协调属于过度设计，建议删除，此建议仍待采纳；配置读取/核对及专用证明链已另行确认删除，进程观察随其消费者退出。尚未修改运行代码。

旧进程观察通过 `/daswork/native-process:observe` 返回本次到达进程的 UUID、Linux PID/namespace/启动 ticks、生命周期状态、活动及未明确完成的 HTTP 处理器数量。原 `NativeManagedConfigurationService` 曾用同进程读取核对模型、凭据和价格。后续的独立日期探测也已退出，日期补丁由镜像构建核验。

2026-11-08 调用方核对（现有代码，尚未裁剪）：`NativeManagedConfigurationService` 的主要消费者是旧诊断预检、检查提交及其报告资格证据；当前普通模型启用由 `NativeCurrentModelQualificationService` 使用原生管理 API 读取配置和价格，并未调用该私有内容证明服务。`model-adoption` 的独立 Java 方法未找到生产调用方，模型身份实际作为凭据、价格读取的公共部分返回。本次已确认的删除同时覆盖私有证明链和 Java 原生读回比对，不能仅删 Python 后继续在 Java 保留等价核对。当前没有发现每次普通聊天必经这组私有读取的接线。

`quiesce` 是通过私有接口把指定原进程单向切到 QUIESCING：阻止新推理及创建/更新，允许既有请求继续处理并保留部分管理读取和清理操作，没有恢复接流接口。`drain` 在这里不是另一个执行任务的接口，而是依据计数报告 `handlerDrained`：已停流、活动处理器为零且未明确完成的处理器为零。取消或传输异常会累加未明确完成数量，后续正常请求不会自动清零；即使报告已排空，也不证明供应商执行、脱离 HTTP 的后台计费或费用结算已经完成。

现有 Java `NativeProcessQuiescenceService` 保存原进程和停流意图，只发送一次停流请求，丢失回包后只读回状态；但生产源码中只有 Bean 接线，没有公开命令、定时调用或实际退役消费者。这为尚未交付的流程保留了私有协议、数据库日志、状态解析及正常请求的计数和锁，当前收益不足。

删除自写 `:quiesce`、Java 停流服务和专用接线、active/uncertain/handlerDrained 计数与合同，以及依赖其日志的旧停流证据条件。保留历史表、记录、报告和旧 UNKNOWN 状态。清理进程 UUID、PID/namespace、启动 ticks 及就绪证明合同。指定日期计价改由构建检查，随之移除旧探测的专用认证和 Java 解析。

正常服务关闭优先复用 [Uvicorn 优雅退出](https://uvicorn.dev/server-behavior/)及 [Docker Compose 停止等待](https://docs.docker.com/reference/compose-file/services/#stop_grace_period)，无需 Java 另建停流协调。实施时核对实际镜像启动方式、停止信号传递及两层等待时间，验证空闲关闭和活动流式请求关闭；单实例停机期间不承诺持续可用。模型、凭据和价格的正常管理操作及仍需日期扩展能力保持，不恢复已取消的配置核对，也不另建 PID/fleet 采集或退役平台。

相关历史实现为 Python `process.py`、Java `NativeProcessQuiescenceService` 和 `NativeManagedConfigurationService`，均已移除。[当前模型启用实现](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeCurrentModelQualificationService.java)

### 模型、凭据和价格额外核对：整项删除，已确认

**2026-11-08 已确认：Java 也不需要核对，取消整项功能。** 删除自写 Python 私有读取、内容证明，以及 Java 通过私有接口或原生 API 执行的额外配置读回比对；不把功能从 Python 转移到 Java，不以“改用原生查询”保留等价核对。当前配置保存、健康、启用和旧诊断路径均已退出额外读回。

Java 正常调用 LiteLLM 管理 API，同步等待响应并处理成功、明确失败和超时。LiteLLM 负责凭据解析、Router 加载和价格执行，不再额外证明模型映射、密钥内容或运行价格已与 Java 快照一致；不在保存、启用、诊断或聊天路径中为此追加读回、轮询、摘要或资格门禁。

删除 Python `:model-adoption`、`:credential-adoption`、`:cost-adoption` 及其读取和摘要函数。下线前先处理对应的 Java 调用、证据和门禁。

- **私有证明。** 清理 `NativeManagedConfigurationService`、`NativeProcessApiAdapter` 的专用方法及 `NativeManagementConfiguration` 接线。同步移除 `NativeModelDiagnosticPreflightService`、`NativeModelCheckCommandService`、`NativeModelQualificationConfigurationSource`、`NativeModelQualificationCostSource` 和 `NativeModelQualificationService` 中依赖这组证明的读写及门禁。历史记录保留原结果，专用 HMAC 和源码摘要随各自消费者退出。`NativeManagedConfigurationService`（已移除）、[诊断预检](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelDiagnosticPreflightService.java)
- **保存与生效价读取。** `NativeModelConfigurationService` 依据原生写入响应和本地提交处理保存状态，退出 `observeManaged` 读回比对及派生状态。`NativeModelConfigurationController` 的 `/effective-cost` 及对应管理页采样卡片随当前生效价读取退出。`NativeModelApiAdapter`、`NativeModelCostApiAdapter` 清理专用比对方法，`NativeModelHealthApiAdapter` 去掉健康测试前后的同类读回。常规配置展示、价格编辑、凭据 CRUD 必要读取、输入和币种校验继续由各自流程负责。[配置保存与读取](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelConfigurationService.java)、[生效价接口](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelConfigurationController.java)、原生效价卡片 `NativeEffectiveCostCard`
- **模型与 Provider 启用。** `NativeCurrentModelQualificationService` 去掉原生配置、价格读回和价格内容证明。`NativeCurrentModelActivationService` 与 `NativeProviderActivationService` 调整资格调用和结果处理，启用流程负责已有的 Provider 状态、健康结果及提交时本地状态检查。`NativeCurrentModelEligibility` 和授权目录清理依赖 `cny_proof`、读回确认结果的门禁，避免旧证明缺失阻断模型授权。`NativeCnyPriceSource` 与 `NativeCnyPriceConfiguration` 的内容证明路径随消费者退出。[启用资格](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeCurrentModelQualificationService.java)、[启用提交](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeCurrentModelActivationService.java)、[授权门禁](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeCurrentModelEligibility.java)

定向健康检查、会话检查、日期扩展能力和价格重载补丁按各自条目处理，不为替代本项新增强制检查。原生价格和费用计算、日志统计继续使用；本项取消的是自写的配置一致性核对，不要求删除 LiteLLM 原生功能。

验收验证模型、凭据和价格的正常保存/修改、当前模型启用/停用及普通流式调用正常；这些操作不再依赖私有证明接口，也不追加 Java 配置读回比对。原生 API 的明确错误及超时仍正常反馈。通过必要行为回归验证改动，不建立常驻配置核对任务，也不以测试名义把已取消的核对重新放回产品流程。

### 定向健康检查由 Java 调用原生接口，专用 Python 包装建议删除

2026-11-08 评审判断：健康测试本身已由 LiteLLM 原生 `GET /health?model_id=...` 实现，Java 指定部署 ID 并解析原生返回即可，无需项目自写 Python 再实现测试。当前仓库已配置 `general_settings.background_health_checks: false`；根据[官方健康检查说明](https://docs.litellm.ai/docs/proxy/health)，关闭后台检查时调用 `/health` 会执行真实测试，指定 `model_id` 可定向选择部署。因此不以“需要证明实时且定向”作为保留专用 Python 包装的理由。此项已采用，实施结果见文首进展。

原 Python 包装曾在原生接口外要求 master Key、限制查询格式、校验两个健康模块的文件摘要，并在响应中加入 `x-daswork-native-health-mode: LIVE_TARGETED_V1`；Java 又要求该标记存在才接受结果。这些属于项目附加协议，建议随健康包装删除，Java 复用原生认证后的状态码、目标 ID 和健康/失败结果进行正常解析。实时模式由部署配置及目标版本回归确认，不逐次核对源码摘要或另建能力证明。

另有一处必须按职责处理的兼容关系：当前自写会话 Hook 会拦截原生健康测试内部发出的模型请求；Python 入口用请求上下文标记这次管理检查，Hook 再识别原生内部健康身份，使其无需员工登录会话也能执行。若会话检查已替换为原生 HTTP 集成，应验证其对管理健康调用的执行范围；若暂留自写 Hook，则仅保留必要的原生健康调用识别适配，员工推理仍执行原会话检查。不能把这一 Hook 兼容需求解释成健康检测必须自写 Python，也不能只删上下文却留下必然拒绝健康请求的 Hook。

删除 `NativeModelHealthApiAdapter` 对项目标记的依赖；其调用前后 `observeManaged` 配置比对已由上一节确认删除。健康检查的管理员操作、原生调用结果和必要本地记录由 Java 管理；查询记录和页面刷新不重发测试。基础检查是否作为启用条件沿现行独立业务规则处理，本节不新增条件或改变该规则。

验收覆盖指定模型的原生健康成功/失败及管理通道错误、无项目标记仍可解析、查询结果不触发供应商调用，以及管理健康请求能正常执行、员工请求仍受会话检查约束。测试范围和可能产生费用的授权沿现有测试/供应商规则执行，不因文档更新直接发起真实供应商调用。

### 权限同步采用同步 HTTP，删除原写入结果扩展

**2026-11-08 确认由 Java 同步等待并设置合理超时，删除权限同步相关的自写 Python。** Java 计算期望权限并调用 LiteLLM 原生管理接口，由 LiteLLM 保存并执行模型权限、预算和限流。部门、成员和会话 Key 的同步顺序见下一节。

正常调用等待明确响应后再确认该调用成功。连接和请求超时依据接口实际耗时配置；明确失败、超时或连接中断均向管理端反馈，不显示同步成功，也不在当前调用内自动重发。沿用现有管理员核对入口，不增加每次调用前检查、后台结果轮询或新的恢复流程。多步更新中途失败时应保留脱敏失败检查点和待核对状态，不将整组更新报告为成功。

会话 Key 和旧 Team 的 Java 调用方完成改接后，删除自写 Python 写入编排、原结果记录及 `:ready`、`:write`、`:observe` 接口。只服务旧链的发送 token、回执状态、容量限制和处理器源码摘要检查随之退出。先分离仍有消费者的共享功能，切换前核对存量实际状态，历史数据和报告保留原结果。

退出或禁用后的清理已移除 `:observe` 调用及旧 `SEND_CLAIMED` 阻断，继续核对失效会话并原生删除 Key。旧 Team 的 `:ready` 已随配置证明退出。[撤销清理](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyCleanupService.java)、[删除条件](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyCleanupRepository.java)、`NativeManagedConfigurationService`（已移除）

同步等待和超时不提供远端自动取消或严格写入版本顺序保证；本次取舍不再以“证明旧超时操作已结束、旧写绝不覆盖新写”为保留 Python 的条件，也不另建幂等服务、版本条件写入、执行账本或补偿平台。

[原结果查询设计](2026-10-25-litellm-original-team-response-recovery.md)和[成功回执不可用的故障测试](../specs/litellm-mig04-unknown-result-development-20261101.md)保留为历史依据。其中依赖 Python 原结果恢复和严格排序的要求由本节已确认取舍替代。[当前会话更新](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionAccessService.java)

### 会话 Key 继承 Team，员工模型权限写入成员

2026-11-09 确认采用这一同步方式。Java 继续用 D01 计算最终允许名单，对企业、所有祖先部门、直属部门和员工的显式允许范围取交集，扣除各层拒绝项，并处理模型启停及组织状态。上层规则变化后重算受影响部门和员工，包括继承上层权限的员工。[D01 授权计算](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/ModelGrantEvaluator.java)、[授权继承链](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/ModelGrantPolicy.java)

| 对象 | 写入 LiteLLM 的内容 |
| --- | --- |
| 部门 Team | 通过 `/team/update` 将部门最终允许的具体模型路由写入 `models`。部门零权限时设置 `blocked=true` |
| Team 成员 | `allowed_models` 保存员工在该 Team 下最终允许的具体模型路由。同一员工在该 Team 下的多个会话共享这份模型权限 |
| 会话 Key | `models=["all-team-models"]` 继承 Team，LiteLLM 再执行成员范围。员工零权限时对其全部相关有效 Key 设置 `blocked=true`，登录会话仍有效 |

固定版 LiteLLM 1.106.0 在成员记录或关联预算缺失、`allowed_models` 未设置或为空时沿用 Team 权限。员工权限归零时先封禁相关 Key，再按需清空成员名单；正在创建且身份尚未返回的 Key 按下文交付协调处理，不能从处理范围中遗漏后报告整组同步完成。恢复时先写入非空成员名单，再解封仍有效的 Key。成员权限更新只发送成员定位字段及 `allowed_models`，省略预算金额、周期和消费字段。LiteLLM 使用成员关联的 Budget 记录保存名单，部门与祖先预算、员工预算继续使用现有绑定。[成员认证规则](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/auth/auth_checks.py#L6406)、[成员字段更新规则](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/management_endpoints/common_utils.py#L602)

1. **新发 Key。** 先同步 Team 和员工成员权限。新成员通过 `/team/member_add` 随成员关系提交允许名单，已有成员通过 `/team/member_update` 更新。成功后直接签发继承 Team 的 Key，员工零权限时设置 `blocked=true`；交付前按下文协调规则核对当前授权。
2. **同一部门内更新。** 同步有变化的 Team 和成员名单。在员工权限变更前后均非零且 Key 绑定不变时，用一次成员权限更新替代逐 Key 写模型名单。封禁状态改变时更新所有相关有效 Key。LiteLLM 原生执行模型权限，Java 会话检查继续负责账户、会话与 Key 归属。
3. **普通调岗。** 先准备目标 Team 的模型范围和目标成员权限，再原地更新全部相关有效 Key 的 Team、Organization 和完整祖先 Tags。固定版 `/key/update` 在迁移时检查调岗前 Key 的模型列表，但会跳过 `all-team-models`，因此按本方案签发且调岗前后均有模型权限的 Key 可以直接迁移，省去临时封禁和清空原模型列表的步骤。目标权限为零时，在同一次归属更新中设置 `blocked=true`。成员身份和限额仍由 LiteLLM 校验。保持原会话、Key、秘密、有效期和 `auth_version`，请求省略 `duration`。[原生迁移校验](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/management_endpoints/key_management_endpoints.py#L4235)
4. **失败和旧成员清理。** 前置写入失败或超时，停止后续依赖操作并沿用上一节的错误反馈。多次原生调用可能部分成功，迁移失败、部分成功或结果未知时保留旧成员关系。确认相关 Key 全部迁出或完成必要安全清理后，才按需调用 `/team/member_delete`，该接口会删除仍绑定旧 Team 的员工 Key。[原生成员删除行为](https://github.com/BerriAI/litellm/blob/246c0e126b6ef09654af058a9f0cb966ad78c18d/litellm/proxy/management_endpoints/team_endpoints.py#L3807)

部门模型范围独立同步。Team 恢复或增加模型前，Java 检查当前零权限员工可能仍绑定该 Team 的有效 Key。封禁尚未确认时，Team 保持待处理，管理员可在同一入口核对重试。部门封禁和已确认范围内的收窄可以继续执行。

当前代码已按继承型合同签发和解析 Key，并在签发、查找、同步与删除时使用同一组 Responses 路由。代码直接采用目标合同。发布顺序及目标环境验证仍以第六节为准。[当前会话 Key 合同](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyContract.java)、[Key 解析与删除](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java)

### Key 交付与权限变更协调，已确认

**2026-11-09 确认由 Java 修复签发与撤权之间的交付竞态。** 当前 `NativeSessionAccessRepository` 的首次同步候选排除尚无 `native_fingerprint` 的记录，`NativeSessionKeyService` 在创建返回和交付前只核对登录会话有效性。若创建请求先发出，零权限同步随后处理已知 Key，创建结果最后才返回，就可能交付未封禁的继承型 Key；空成员名单又会使其沿用 Team 权限。这是根据现有调用链识别的方案缺口，尚未通过实际 HTTP 并发复现为上游缺陷；本项不修改 LiteLLM 空名单语义，也不要求增加 Runtime 源码补丁。

Java 负责 Key 交付是否可以提交，LiteLLM 继续负责原生模型权限和 `blocked` 执行。复用现有 D01、权限版本和会话 Key 关联，按以下顺序处理：

1. **登记创建。** 创建前在现有关联记录中保留本次采用的授权版本及归属。权限变更必须将相关的创建中记录纳入处理范围；没有 Key 身份时显示待处理，不能因暂时无法调用封禁接口就算作完成。
2. **接收结果。** 创建返回后先记录原 Key 身份，并复用现有加密交付存储保存秘密。保存供后续处理的密文不代表可以向客户端交付；待处理状态下不得绕过交付判定。保留原 Key、秘密、会话及各自原期限，不因等待或恢复延长密文可用期。
3. **处理当前授权。** 交付前检查当前有效的 D01 结果和归属；投影尚未跟上业务变更时保持待处理。若创建期间授权发生变化，暂停交付，由现有同步流程按当前授权处理这把原 Key。员工零权限时设置 `blocked=true`；成功后可交付被封禁的 Key，登录会话仍保留。不得使用冻结的创建快照覆盖当前共享成员权限。
4. **提交交付判定。** 原生调用明确成功后，在与权限变更使用同一协调规则的短事务中，确认本次采用的授权版本仍有效、Key 身份已登记且已纳入后续同步范围，再允许交付。复用现有控制锁；HTTP 和密文存储 I/O 均在事务外执行。若授权再次变化或调用失败、超时，保留待处理和失败检查点，不在当前调用中循环补发；后续沿现有管理员核对入口处理。
5. **统一所有交付入口。** 首次交付、重复获取及恢复交付共享同一判定。进程恢复后不得只凭已有密文跳过授权状态；创建结果未知或秘密已不可恢复时，沿现有待处理／不可用语义反馈，不重新创建 Key，也不伪造交付成功。

并发提交必须满足两个方向：撤权先提交时，晚到的创建结果在交付处按最新授权处理；交付判定先提交时，已登记的 Key 必须被后续撤权处理。实现需同时核对候选查询的批次、时间截点及身份过滤，不能只在交付前加一次无事务协调的查询，或只删除 `native_fingerprint is not null` 条件。身份登记、交付判定和权限变更间的关系由 Java 短事务保证，不把数据库锁持有到远端调用完成。

代码落点为 `NativeSessionKeyService` 的创建返回及所有交付入口、`NativeSessionKeyRepository` 的关联和交付提交、`NativeSessionAccessRepository`／`NativeSessionAccessService` 的候选及晚到结果处理。复用现有加密交付存储，不另建秘密副本。新增的本地提交校验用于接住跨 HTTP 返回的创建结果；现有“会话仍有效”检查不能代替它。无需新增服务、数据库表、后台任务或执行账本，不在会话 Hook 中增加模型权限计算 RPC。本项也不恢复 Python `:ready`／`:write`／`:observe`，不改变前文对远端超时及严格写入排序的取舍，不宣称本地事务能取消远端请求或阻止旧远端写入晚到。

代码依据：[签发与交付](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyService.java)、[关联及交付提交](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyRepository.java)、[权限同步候选](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionAccessRepository.java)、[权限同步流程](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionAccessService.java)。

## 四 部署与入口调整

2026-11-12 现行部署使用 Java `9444` 单向 HTTPS 处理精确的会话检查 POST，监听地址限于边缘网卡。LiteLLM 校验服务端 CA 和主机名。旧 `9443` 双向 TLS 继续处理历史网关查询和清理。两个宿主入口均拒绝转发会话 Hook。[部署说明](../../deployments/daswork/README.md#网络与升级)、[本机隔离验收](../../management/testing/results/litellm-a04-single-instance-20261111/deployment-network/a04110f7/result.json)

目标调用关系：

```text
桌面 Codex app server ── 会话 Key / HTTPS ── 对外 Responses 路由 ── LiteLLM
Java 管理服务       ── 管理凭据 / 内部 TLS ──────────────────── LiteLLM
LiteLLM 会话 Hook   ── 现有 mTLS ───────────────────────────── Java 会话检查
```

复用现有反向代理发布 `/v1/responses`；仅当现有客户端确实使用时保留 `/responses` 别名。管理 API 和 `/daswork/*` 不由外部代理转发。Docker 内部连接继续供 Java 使用，宿主端口根据反向代理位置选择保留回环绑定或取消发布，不绑定公网地址。

`127.0.0.1` 只限制宿主发布端口的网络范围，不识别 Java 身份；同机进程和同一 Docker 网络中的容器仍可能连接。原生认证必须保留。`allowed_routes` 约束员工 Key，与 Java 使用管理凭据的权限独立，不禁止 Java 在获授权场景调用推理接口。

**Java 创建会话 Key 时传入 `allowed_routes`，LiteLLM 自己保存并执行限制。接口权限限制这项功能完全不需要保留自写 Python。** 当前项目通过[会话 Key 创建合同](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyContract.java)显式传入每把 Key 的允许路径；本方案继续复用这一机制，在目标合同中直接设置 Responses 路由范围，不增加 Python 路由权限校验或旧 Key 路由迁移流程。

会话有效性检查和 Python 私有接口认证分别承担另外的职责，其保留或替代按对应条目判断，不能因 `allowed_routes` 已由原生执行而一并取消。

目标是删除 Python 的完整原生路由清单，不是把这些路径逐项复制到另一份管理白名单。对外代理只维护产品实际发布的少量推理路径。

当前依据是[仓库部署配置](../../deployments/daswork/compose.yaml)和[单机部署说明](../../deployments/daswork/README.md)。2026-11-08 核对时，本机 Docker 无运行容器；目标服务器的实际反向代理、端口及环境覆盖需在实施前核实。

### 管理凭据和私有接口认证的讨论结论

管理凭据是 Java 调用 LiteLLM 原生管理 API 时使用的身份，当前为 master Key；它与员工会话 Key、LiteLLM 调用上游所用的供应商凭据分别承担不同职责。Java 持有并发送管理凭据，LiteLLM 原生负责认证和授权，项目不需要为此另写 Python 认证实现。

现有 Python 还在部分原生管理接口前额外要求 master Key。[Runtime 说明](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/README.md)记录的目的包括：日志、统计及导出由 Java 限定业务范围，Team 权限修改经过 Java 同步流程。该策略把“符合原生角色和权限即可调用”收紧为“必须持有配置中的那一把 master Key”，会拒绝其他原本具有相应管理权限的凭据。因此它是额外授权限制，不能简单解释成同一认证重复两次，也不能据此认定 LiteLLM 原生认证存在已确认缺陷。

按当前“Java 管理业务权限、员工使用受限会话 Key”的目标，这层额外限制有过度设计成分，建议原则上退出。员工的接口范围通过 Java 显式设置的 `allowed_routes` 交给 LiteLLM 执行；原生管理 API 继续按原生规则认证授权。实施时验证所选固定版本、现有角色及按目标合同签发的会话 Key 的实际拒绝行为；如发现确有“禁止其他原生管理员凭据”的业务要求，再只保留无法由原生机制表达的具体限制。检查同一把 master Key 只能证明持有密钥，不能证明调用程序一定是 Java；内部连接和对外发布范围仍由部署边界负责。

项目自建的私有接口另行处理：仍需保留的必要进程内状态读取由 Python 直接响应时可能不经过 LiteLLM 原生认证，因此仍须验证调用方的管理身份，当前复用同一个管理密钥。权限同步的写入和原结果查询私有接口已决定删除，其专用认证代码随接口一起退出；其他接口保留则保留必要认证，改用原生接口则复用原生认证。此结论不要求永久保留现有 Python 包装，也不新增账号体系、密钥类型、认证服务或另一套路由权限表。

验收包括：内部 Java 管理操作正常；无凭据、错误凭据和员工会话 Key 无法调用受保护的原生管理接口及仍保留的私有接口；外部代理不转发管理和私有路径。目标是移除项目额外限制及其维护负担，原生认证和仍保留的私有接口认证继续有效。

## 五 镜像与价格调整

推荐终态为“固定 digest 的官方 LiteLLM 镜像＋项目薄扩展”。需要添加包时仍会产生项目派生镜像，但不再自行维护 Python、Rust、Prisma 和整套上游依赖编译流程。保留必要 ASGI 包装不等于保留当前所有入口功能；也不强求所有能力都能仅靠官方 CLI 加载。

价格重载问题的上游修复 [PR 48486](https://github.com/BerriAI/litellm/pull/48486) 已于 2026-10-27 合并，但这不保证任意发行镜像都包含修复。候选镜像必须核对实际内容，并复测空 YAML `model_list`、DB 动态部署、成本表重载及后续用量计价，再决定删除本地补丁。

原生分时价格优先使用 `model_info.off_peak_pricing`，小时、星期和费率均作为配置数据。费用继续由 LiteLLM 计算，Java 不新增日期计价器或汇率转换。

### 指定日期计价

2026-11-08 上游核对：[LiteLLM DeepSeek 官方文档](https://docs.litellm.ai/docs/providers/deepseek#off-peak-pricing)明确说明尚未处理中国公共假期，假期中原本属于工作日高峰的时段仍按高峰价统计，造成 LiteLLM 费用统计高估；供应商实际扣费仍按其自身规则执行。[PR #41960](https://github.com/BerriAI/litellm/pull/41960) 已补齐小时和星期分时价格，但没有实现日期例外。每个部署的价格覆盖只能调整现有时段规则，不能自动表达具体假期。

2026-11-10 复核时，[上游 PR #42880](https://github.com/BerriAI/litellm/pull/42880) 仍是开放草稿。它提议在窗口规则中增加 `override_dates` 并配置 DeepSeek 日期列表。字段和匹配规则以最终发行版为准，日期列表仍可能需要按年维护。

本期保留[现有日期扩展](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/off-peak-dates-v1/README.md)。固定补丁同时承载 Router 费率重载修复。镜像构建核对三个实际安装的补丁文件，并以一份安装清单作为派生构建校验的依据。`off_peak_pricing.off_peak_dates` 表示指定日期全天采用低峰费率，其他日期沿用小时和星期规则。此前固定镜像已用合成费率验证日期命中、UTC 与上海时区日界、非法日期拒绝，以及配置重载和重启后计价。[2026-10-22 日期计价验收记录](../../management/testing/results/litellm-native-off-peak-dates-20261022.json)

后续按 [Issue #10](https://github.com/Linnanli/dasWork/issues/10) 在原生日期能力正式发布后，锁定发行版和官方镜像 digest，清点存量日期配置，按最终语义验证迁移及回滚。候选镜像定向验证指定日期全天低峰、普通日期时段、时区和午夜边界、无日期配置及非法日期处理，并核对日期覆盖年份。切换前还须验证企业功能、CNY 计价、预算、价格重载、TLS、会话 Hook 和保留的扩展。迁移和计价回归通过后，再移除日期补丁、旧字段及已被替代的自建环节，更新构建及部署文档。补丁中的 Router 成本回放修复按价格重载结果独立判断是否可移除。

升级不能只改镜像标签。当前启动版本检查、原生处理器摘要、字段合同、企业包、错误行为和数据库迁移均须跟随候选版本验证。发布前保留旧镜像和配置；数据库升级的备份、兼容性和恢复路径单独核对，不能承诺只切回旧镜像即可回滚。

## 六 2026-11-08 实施顺序与验收

### 接口切换与下线顺序

各条目按依赖安排发布。先打通新的内部管理路径，再切换 Java 调用和状态判定，最后下线已无调用方的 Python 接口。原 Python 白名单曾拦截三条原生成员接口。仓库版本已移除该白名单，阶段 3 仍需确认目标环境对外路径隔离和内部成员接口可达。员工会话 Key 继续受原生路由权限限制。[当前入口规则](../../deployments/daswork/inference.nginx.conf)

旧接口下线前，在联调环境用发布版本验证业务入口、后台任务、异常反馈和撤销清理，并确认这些流程已退出旧接口及对应门禁。分批发布时保留旧接口供尚未切换的 Java 使用。同一批发布时验证 Java 与 Runtime 的版本组合，并在该组合就绪后切换流量。

**2026-11-09 确认 Key 路由切换顺序：先让 Java 正确读取目标路由集合，再启用相应写入。** 以下步骤均在阶段 3 完成，不把解析和删除适配留到阶段 4：

1. **先完成读取适配。** 更新 `NativeV1AdminAdapter.readSessionAccess()` 及其查找、权限同步和撤销清理调用链，使其正确处理仅含 `/responses`、`/v1/responses` 的 `allowed_routes`。先验证目标集合可解析、合同外的路由集合仍被拒绝，保持严格集合校验。
2. **再启用签发和更新。** `NativeSessionKeyContract` 的签发、更新请求与上述读取适配同批发布；确认相应 Java 版本就绪后，才开始按两条 Responses 路由签发 Key。发布组合中不能出现旧 Java 处理新路由 Key 的窗口。当前没有待迁移旧 Key，直接采用目标合同，无需先兼容两套路由、批量迁移再退出兼容。
3. **验证完整调用链后进入下一阶段。** 用按目标合同签发的 Key 验证创建回包解析、查找、权限同步、原地更新，以及退出或禁用后的删除清理；确认各入口使用一致的路由合同，再进入阶段 4 的成员权限和继承型模型合同调整。

| 阶段 | 交付 | 必须满足的验收条件 |
| --- | --- | --- |
| 1 清点依赖和存量 | 列出现行 Session 调用链、旧链消费者、旧写入扩展及历史未决记录、日期配置和服务器发布路径；记录 Hook 基线耗时；验证原生 HTTP 会话检查的替代条件 | 每个拟删除功能有调用方结论；历史未决状态已按实际情况核对，现行价格数据有去向；明确会话检查可采用原生 HTTP 还是仍需薄 Python 适配；不把历史报告当当前运行状态 |
| 2 删除旧链及已取消的配置核对 | 分离共享工具，清理已退出的 Hold/V2/watcher 等路径。先移除 Java 配置读回、证明及门禁依赖，调整保存和启用状态，再下线对应 Python 接口及专用进程观察。按建议清理停流调用方与 quiesce/drain，历史存量仅保留必要清理 | 登录发 Key、建线程、普通流式聊天、刷新/恢复和明确续聊正常；旧请求登记与发送许可不新增写入；刷新/恢复不发起新推理；模型、凭据、价格管理和启用正常，保存和启用不依赖额外配置读回比对或证明；独立诊断仍返回 410，历史查询及必要清理保留；活动流式请求关闭和仍需日期扩展探测已验证 |
| 3 调整入口和协议范围 | 先落实外部 Responses 发布范围，按上述顺序先完成 Java 路由读取适配，再启用对应签发和更新，两部分同批发布并验证完整调用链；随后退出 Python 全局白名单、名称正则及无独立业务要求的原生接口 master-only 限制。打通 Java 到原生成员接口的内部路径，保留仍在用的私有接口及认证。按已确认决定删除 HTTP 401 转 400 及专用客户端依赖 | 外部管理/私有路径不可达；无凭据、错误凭据和员工会话 Key 无法调用受保护的原生管理及私有接口；两条 Responses 路由的 Key 在签发回包、查找、权限同步、原地更新及退出/禁用后的删除中均可正确解析，合同外路由集合仍被拒绝；没有旧 Java 处理新路由 Key 的发布窗口；内部 Java 管理正常，三个原生成员接口可通过内部连接调用；managed 和旧 c数字凭据的创建、查询、更新、删除正常；不误开放其他推理接口；认证错误保留原生语义、流失败正常结束，推理 401 不退出企业登录，实际客户端恢复和发送行为有回归记录 |
| 4 简化权限同步并删除相关 Python | Java 改接原生 Team 和成员模型权限，在启用继承型 Key 签发前完成交付与权限变更协调，按目标合同直接签发继承型会话 Key，并同步调整解析和清理。清理 Java 旧回执链及撤销清理中的等待条件，经联调确认后下线 Python 写入与原结果接口。按建议移除旧 Team 观察链和证据门禁。会话检查按阶段 1 结果替代或保留最小适配 | 预热缓存后验证新发 Key 及其后续权限更新，包括上层及员工权限收窄、零权限和恢复，确认其他员工授权正常；通过下文 Key 交付并发验收。以两部门允许模型无交集的场景验证多客户端调岗，保留原 Key、秘密和期限，使用目标部门及其祖先的预算归属，普通调岗无临时封禁。拒绝、超时、断链及部分成功均报告未完成，保留会话及待清理的旧成员，不自动补发。权限同步及失效 Key 撤销清理无旧 Python 私有接口调用。会话检查通过替代验收后删除原 Hook |
| 5 保留日期补丁并完成本期验收 | 继续使用现有固定镜像及 `off_peak_dates` 补丁，复用已通过的定向验收 | 指定日期全天低峰、普通日期按小时和星期计价、时区日界及重载和重启后计价正确；本机 Compose 开发环境主链及会话 Hook 通过 |

阶段 4 复用现有 Java 业务服务和原生管理 API。阶段 5 以现有固定镜像的定向证据完成本期验收。后续镜像切换的条件见[指定日期计价](#指定日期计价)。

会话 Hook 的验证覆盖：过期/禁用/退出、Key 归属错误、Java/Redis 不可用、超时和错误回包均在上游发送前拒绝；正常单次发送只增加一次会话检查；重试或 fallback 的每次新尝试重新检查。复用现有连接，不增加权限计算 RPC、额外许可或缓存有效期。固定负载下记录检查次数、连接等待、Java/PG/Redis 耗时和首 token 等待，与裁剪前比较，不预先承诺毫秒级性能收益。

原生权限与预算另覆盖：预热认证缓存后的授权收窄和禁用真实拒绝，其他员工不受误伤；部门及祖先预算、单实例并发和原生费用语义保持。正式企业许可、实际 CNY 价格及供应商验证沿用现行门禁，不因裁剪方案自动记为通过。

Key 交付并发验收使用可控制的创建回包和提交时序，覆盖以下场景；以实际交付及原生请求结果判定，不能只检查状态字段：

| 场景 | 验收条件 |
| --- | --- |
| 创建已发出，权限归零后创建结果才返回 | 创建中记录不被遗漏；晚到 Key 按当前授权封禁后才可交付，真实推理被拒绝，登录会话保留 |
| 交付判定先提交，随后权限归零 | 已登记 Key 被后续撤权纳入；撤权明确完成后真实推理被拒绝，其他员工不受影响 |
| 处理当前授权期间再次变更权限，或原生调用拒绝、超时、断链 | 不使用过期版本提交交付，不在当前调用中循环补发；显示待处理及脱敏失败检查点，未完成的同步不记为成功 |
| 撤权后重复获取 Key，或记录身份／保存密文／交付判定之间进程中断后恢复 | 所有入口使用同一判定；已有密文不绕过当前授权。秘密丢失或创建结果未知时保持不可用／待处理，不重新创建 Key |
| 多客户端并发登录与撤权，随后恢复授权 | 覆盖所有相关会话及晚到 Key；沿用原 Key、秘密和各自期限，恢复后可正常使用，无新增权限计算 RPC |

## 七 方案取舍

| 选项 | 新增和保留的复杂度 | 结论 |
| --- | --- | --- |
| 原样保留现有 Runtime | 继续维护旧链、重复路由、源码构建及大量版本耦合 | 不推荐作为终态 |
| 完全删除所有自写 Python | 固定版本的通用 Guardrail 缺少逐次部署发送前检查及现有 mTLS 接线，价格重载补丁待候选版本回归，指定日期扩展暂留至原生发布和迁移完成 | 本轮保留会话 Hook 和必要价格补丁；权限同步相关 Python、Router 配置核对和内容证明已删除 |
| Java 直接同步管理调用，取消额外配置核对，其他 Python 按具体缺口裁剪，逐步采用官方镜像 | 删除权限写入追踪、Java/Python 配置核对与证明、HTTP 401 转 400、旧链和重复规则，仅为其他已确认缺口保留扩展和升级适配 | 权限同步简化、取消额外配置核对、删除 HTTP 401 转 400 及暂留日期扩展等待上游发布后升级已确认；其他条目按各自条件推进 |

本方案不新增服务、数据库表、后台任务、执行账本或第二套权限计算。权限同步不再作为保留自写 Python 的理由；模型、凭据、价格的额外核对和内容证明在 Java 与自写 Python 两侧均取消，不建设替代核对链。其他保留复杂度须对应具体缺口：自定义会话 Hook 仅对应原生 HTTP 集成不能满足的会话检查要求，日期扩展暂时补齐原生具体日期计价缺口并在发行版支持、迁移完成后退出，价格重载补丁对应尚未通过目标发行版复测的计价缺口。

## 八 2026-11-10 执行清单与文档收口

- [x] 完成现行消费者和指定本机 Compose 的清点；旧链、历史未决操作和现有日期配置见实施进展。
- [x] 核对固定版本原生 HTTP Guardrail 的执行点和连接能力，按逐次发送检查及 mTLS 缺口保留薄 Python Hook。
- [x] 固定负载下，两轮候选均为 24 次上游发送和 24 次会话检查，裁剪前同为 24 次发送但检查 48 次。原生直发和协议转换的重试与回退均在新发送前复查，撤权后均阻断后续上游发送。
- [x] 停用旧链已退出写入。隔离 mTLS 联验确认旧写入返回 410，历史查询、收尾及共享会话检查继续工作。
- [x] 落实外部 Responses 与内部管理访问边界。指定本机 HTTPS 入口和隔离原生成员新增、更新、删除均已验收。
- [x] 阶段 3 的 Java 读取适配与签发及更新已随同一候选镜像部署。隔离联验覆盖创建回包、查找、权限同步、原地更新及退出和禁用后的清理。指定本机开发部署以真实模型验证两条路由并确认退出清理。
- [x] 删除重复原生路由表及项目命名入口正则。固定 Runtime 已验证 `managed`、旧 `c7` 及普通名称凭据的创建、查询、更新和删除。
- [x] 退出原生管理接口额外的 master-only 限制。隔离环境已验证原生管理员的凭据操作及定向健康检查，保留的日期能力私有接口仍仅接受配置的管理 Key。
- [x] Java 已直接同步调用原生权限接口。隔离环境已验证正常同步、注入拒绝及回包丢失、Team 写入超时及断链、失效 Key 清理。旧回执、撤销等待及相关 Python 私有接口和专用认证已退出。
- [x] 接通 Team 和成员模型权限同步，先设置成员名单再直接签发继承 Team 的会话 Key。隔离联验已覆盖零权限封禁及恢复、多客户端原 Key 调岗、祖先 Tags 和预算归属，以及调岗时先将 Key 迁出原部门再清理原部门成员的顺序。
- [x] Java 已完成继承型 Key 交付与权限变更协调。隔离联验覆盖首次／重复／恢复交付、创建中撤权、连续授权提交交错、回包超时和三个进程中断点。
- [x] 自写 `:auth-object`、旧 Team `:read`、生效观察任务及旧证据门禁已退出。隔离联验确认预热后撤权、零权限和恢复，保留原生缓存及历史记录。
- [x] 模型、凭据和价格的额外读回、采样、证明门禁及对应私有接口已退出。隔离验收覆盖保存、启用、授权、日期价格和历史诊断读取。
- [x] Java 直接调用原生定向健康接口。固定版本已验证同一部署的探测成功、失败和恢复，候选镜像已验证原生管理员探测和保留的员工会话 Hook。
- [x] 删除 HTTP 401 转 400 及专用客户端依赖。实际桌面已验证网关 401、上游 401、SSE 失败、企业登录保留及原对话续发，并记录了网关与上游发送次数。
- [x] 删除自写 quiesce/drain 及专用协调，缩减进程观察和严格解析合同；固定镜像已验证正常关闭、活动流收尾、等待超时及保留的日期能力读取。
- [x] 在指定本机常驻项目迁移后以只读事务核对历史停流及相关未决记录，均为零行。
- [x] 本期保留 `off_peak_dates` 补丁。固定镜像已通过指定日期和普通日期计价、时区边界、价格重载及重启的定向验证。[验收记录](../../management/testing/results/litellm-native-off-peak-dates-20261022.json)
- [x] 已同步 Runtime README、部署说明、现行范围和实施计划。各阶段证据及待验项统一记录在本文。

后续官方镜像升级和日期补丁替换由 [Issue #10](https://github.com/Linnanli/dasWork/issues/10) 跟踪。正式企业许可和供应商账单另属生产验收。预算取消/释放沿现有独立事项处理。

官方能力依据：[回调扩展](https://docs.litellm.ai/docs/proxy/call_hooks)、[Virtual Keys 与接口权限](https://docs.litellm.ai/docs/proxy/virtual_keys)、[原生分时价格](https://docs.litellm.ai/docs/proxy/off_peak_pricing)、[官方部署](https://docs.litellm.ai/docs/proxy/deploy)。官方能力的存在不替代所选固定镜像的实际验证。

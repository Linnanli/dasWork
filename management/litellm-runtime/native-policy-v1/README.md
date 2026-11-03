# 原生请求控制、认证终止与进程停流入口（开发组件）

## 当前会话 Hook（2026-10-31，MIG-02）

`create_app` 默认且仅接受 `DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE=LITELLM_SESSION_ADMISSION_V1`；旧 hold/V2 profile 显式拒绝启动，不自动降级。此代码变更须与 MIG-01/03 协调发布，尚未切换桌面推理、助手和实际 Compose，不能单独部署后宣称新链可用。

LiteLLM 继续负责原生 Key 认证、模型权限、预算及限流。`SessionPolicy` 比较实际 HTTP Key 的 SHA-256 与原生认证结果；每次 Router deployment 发送前，通过既有物理 mTLS 通道 POST `/enterprise/internal/ai/session-admission`。唯一请求字段为 `contract`、`presentedKeyFingerprint`、`requestId`，合同固定为 `LITELLM_SESSION_ADMISSION_V1`。Java 从 V050 不可变关联读取用户与会话，核对真实 Sa-Token/Redis、当前账户及 PG 撤销状态；外部会话读取不持 PG 锁，返回前重核可变 PG 状态和服务身份。没有新增请求表、任务计数、Main 签名、轮询、持久许可或执行期限 watcher；同一请求的上游重试也必须重新检查，检查失败后不继续尝试。

成功信封 data 仅含 `{contract,requestId,checkedAt}`，描述同次观察，不授予后续可复用许可。失败、非 200、身份或回包错误和依赖不可用均拒绝。正常模型路径不发送旧认证失败任务命令；原生认证失败终止该 HTTP 请求。后台 Responses 仍未开放。服务间认证、进程停流、原生配置读取及现有必要清理继续保留。

开发及本机组件证据见[本轮记录](../../../docs/specs/litellm-mig02-development-20261031.md)；真实许可、原生权限/预算与 Java/桌面同次整链须另行验收。

## 凭据直接保存入口（2026-10-31，MIG-05）

精确放行 `GET /credentials/by_name/dw-provider-{id}-(managed|c{version})` 与 `PATCH /credentials/dw-provider-{id}-(managed|c{version})`，ID/旧版本均为无前导零正整数。PATCH 仍由固定 LiteLLM 原生认证、写库和内存同步处理；停止接收新写时拒绝更新，GET 仍可用于观察。错误方法、路径别名和任意名称继续拒绝；没有提前开放 managed 凭据删除。

Java 只有收到原生 PATCH 的明确数据库缺失回执才可在同名下发送一次 POST。入口 404、原写未知或 GET 未发现均不授予创建/重发机会；管理读回不证明输入值或所有 worker 采用。实现及本机/正式边界见[MIG-05 记录](../../../docs/specs/litellm-mig05-development-20261031.md)。

## 原生基础检查入口（2026-10-31，MIG-07 部分交付）

`GET /health` 仅接受当前管理密钥和唯一规范 UUID 参数 `model_id`。实际接收 worker 必须关闭后台健康检查，并核对所加载原生健康模块的固定源码摘要；否则返回 409 `NATIVE_MODEL_HEALTH_LIVE_UNAVAILABLE`，不认证旧缓存为当前结果。原生响应添加 `x-daswork-native-health-mode: LIVE_TARGETED_V1` 和 `cache-control: no-store`，仍保留原生认证、许可、状态和结果。

原生健康探测也会进入发送前 Hook。只有已通过上述入口的请求私有上下文及原生内部健康账号对象可执行管理探测，普通模型请求仍须 Java 会话检查；复制 metadata、后台调用或上下文失效后均拒绝。不创建诊断 Key，不修改参考源码，不启用模型。Java 内部适配的当前配置核对、实际合成联验和未完成的公开管理接线见[MIG-07 基础记录](../../../docs/specs/litellm-mig07-health-foundation-development-20261031.md)。

## 历史实现与证据范围

下方至文末保留原环境的实现说明、命令和证据；其旧默认 profile、TRUSTED_MAIN、hold/registration、任务期限及诊断专项描述不再是当前目标准入。旧模块暂为迁移期兼容、历史验证及必要存量责任保留，当前 factory 不选择它们；不将旧通过结果转记为新 Hook 通过。

## 显式 V2 业务准入增量（2026-10-26）

配置 `DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE=NATIVE_REQUEST_ATOMIC_ADMISSION_V2` 时使用独立 `AtomicAdmission`：最小登记 → 等待原 Main 证明 → 实际 Router deployment 核对 → 一次最终 `:admit`。新业务链没有独立 `:claim`；PROVED 不计次/激活/采用，状态 GET 和丢回执不能重新授予发送。固定 Responses Router 的业务路由来自其覆写的 `litellm_metadata.model_group/deployment_model_name`，不能与 Provider 的 `kwargs.model` 混淆。原 ID 的 V2 `execution-deadline`、`:cancel` 和 `:finish` 维护原 ASGI 时钟及 UNKNOWN，诊断仍保留下述独立 V1 合同。

缺省仍为 `NATIVE_REQUEST_HOLD_STORE_V1`；显式空值或未知值拒绝启动，不自动降级。共享 Compose 尚未切换，Java/Main/网关须显式协调版本。最终同镜像 172 项策略回归全部通过，28 项为新增 V2 行为；真实安装 Router、JSON/SSE 和物理 mTLS 参与，Java/Main、原生认证主体及供应商响应仍为明确夹具。首轮旧期限测试一项失败及仅修夹具后的整套通过分别保留，生产期限未放宽。详见[报告](../../testing/results/litellm-native-hook-request-admission-20261026.json)、[ADR](../../../docs/adr/2026-10-26-litellm-gateway-atomic-admission-v2.md)。这不关闭实际员工整链、原生预算及全阶段性能验收。

诊断 Key 路由增量：固定 LiteLLM 原生认证成功后，策略只从服务端认证结果的 `via_virtual_key`、`key_alias` 和 Key `metadata` 识别 `MODEL_DIAGNOSTIC`。别名、检查 UUID、合同版本、套件和七次上限必须逐项一致；请求正文或调用方 metadata 不能选择该路由。网关将同一 ASGI 请求实际 Key 指纹、自己生成的逻辑请求 UUID、原 thread/turn 和正文摘要，通过原物理 mTLS 控制通道提交到 `POST /enterprise/internal/ai/native-diagnostic-holds`，并严格核对返回的原观察身份、字段及十秒有效期。观察只保存请求元数据。网关只读轮询同一原 hold 的 Main 签名 case 确认；确认存在后，每次原 HTTP 请求最多发出一次 `/{id}:claim`。Java 在独立事务里重新核对当前网关、原观察与 Main 确认，并通过 V070/V078/V079 数据库约束占用原调用编号；只有已提交占用的回执携带 `maySend=true`，策略才放行本次 Provider 发送。回执丢失、超时、字段变化、再次领取均失败关闭。缺省/显式 V1 的业务 Key 继续使用原业务 hold 路径。

隔离固定开发镜像以 `--network none`、只读挂载运行 91 项原生策略测试通过，其中包含诊断路由、Main 确认缺失时拒绝、一次占用、身份不符及物理 mTLS 控制。尚未配置有效企业授权、付费 Provider 或生产诊断 Key；这些测试不能作为七次模型调用或费用验收。

本目录提供项目自有 ASGI 包及显式启动入口，适配固定 LiteLLM core `1.106.0` / enterprise `0.1.76`，来源提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d`。不改 Codex core/app-server、LiteLLM 参考源码或企业授权校验；也不自动替换现有部署。

用户已确认首期按可信 Main 和现有业务控制调用，独立设备/进程证明延期；业务模式不记为独立证明通过。Java 服务端 `TRUSTED_MAIN_V1` 策略已实现，合同见[架构 5.2.2](../../../docs/specs/litellm-integration-architecture.md#522-首期业务控制与独立证明延期)。

本入口已接入生产控制协议的 `HoldAdmission`：已认证请求 observe → 有界等待 Main 确认 → 逐 deployment 一次 claim。Java 已提供首期生产业务归属 `NativeBusinessRequestAuthority`；Main 真实 turn 的自动发现/确认已通过真实桌面/原生的本地 TLS 夹具验证；完整 Java/native 采用链仍待同次联验，现有部署不会因此取得正常调用权限。无当前业务来源或确认时持续拒绝；`NativePolicy` 的无依赖构造仍使用 `MissingAdmission`，不得用测试回执替代。Dockerfile 是可选开发构建入口，没有自动部署或替换现有运行环境。

## 默认及显式 V1 处理顺序

1. 在原生认证之前，从 POST `/responses`、`/v1/responses` 的实际单个 Bearer 值计算 SHA-256，保存在私有请求上下文。重复/混合 Key 头、非法传输直接终止。实际 ASGI 正文分块进入同一摘要，不额外保存正文。网关为每个实际 HTTP 请求生成 UUID；它不来自正文、metadata 或调用方 header，也不宣称跨 401 的稳定逻辑编号。
2. 原生启动、配置、认证、预算和企业授权检查继续运行。ASGI lifespan 在原生配置加载完成后将项目回调放在第一位，请求前检查位置；自定义认证配置使入口启动失败。原生认证结果须与实际 Key 摘要一致，管理 Key 或 metadata 不能选择业务凭据。
3. 从当前 Codex 原有 `x-codex-turn-metadata` 兼容头读取 thread/turn 提示，缺失、重复或无效时拒绝。这些是等待 Main 比对的提示，不是进程证明。post-auth hook 通过物理 mTLS 向 Java 提交摘要、网关请求 UUID、thread/turn 提示和实际正文摘要。Java 必须按已冻结的 Key/网关及当前业务来源决定归属，不能将 caller metadata 作为授权。
4. 同一请求的并发观察只发一次 observe POST。校验完整原回执、owner 规范 JSON 摘要、公钥指纹、请求归属和期限；随后只 GET 同一原 hold，最多等待原 `expiresAt` 且不超过 10 秒。GET 状态不能授予发送；只有 `CONFIRMED` 才能进入 claim。原归属、请求摘要、turn、nonce、期限或签名变化，以及过期/拒绝/取消/已发送状态均中断。
5. 每次 deployment 发送前只向原 hold 发一次 claim POST，只有该次调用取得严格布尔 `maySend=true` 且原记录为 `SEND_CLAIMED` 才可返回。领取开始前即置请求内不可重试标记，网络超时、回执丢失及 Router 的后续 retry/fallback 不再领取或发送。该范围是一个实际 HTTP 请求的一次发送，不提供跨 HTTP 的去重承诺。
6. 请求结束时关闭本地 admission；未获发送许可则 cancel 原 hold，领取结果不确定时由 Java 保持 UNKNOWN。已领取时报告 HTTP transport 是否结束；认证失败或中断报告 false。此结果不表示业务 turn 完成、费用结算或可重新发送。清理响应失败不能重新开放本次请求。
7. 原生认证或 Provider 返回认证异常时，先设置请求内永久失败标记，再通过同一物理 mTLS 通道提交实际 Key 摘要。Java 按保留映射决定原任务/generation；并发失败回调共享一次有界拒绝 POST，不重试、不跟随重定向。Router 后续尝试在发送前拒绝。响应转换为 HTTP 400 `NATIVE_AUTHENTICATION_TERMINATED`；已开始的 SSE 以终止 error 事件结束。管理接口保留原认证行为，企业授权检查不变。
8. 控制结果不确定时，本次调用中断且不伪造持久回执。请求内标记不证明跨 worker/generation 的持久阻断；Java 的当前业务核验和持久拒绝记录仍须参与每次准入。独立设备/OS/进程证明后续补，不是首期前置。

## 已发送请求的当前期限

业务请求取得一次发送权后，使用原物理 mTLS 通道 GET `/enterprise/internal/ai/native-request-holds/{id}/execution-deadline`，随后每两秒重核。该精确路径只允许 GET，不允许查询参数或外部 URL；返回原 hold/owner/confirmation 身份、租约序列和当前截止，固定 `maySend=false`。只维护当前 ASGI 请求的取消时钟，不改写原 hold，不重取发送权。

Java 仅以已接受的原 Main 签名续租延长当前租约；当前任务、会话、执行证明及授权仍须有效。网关同序列读取不得延长，原业务上限不得延长，来源缺失/陈旧/不符则取消原请求。候选采用撤销旧 Key 后，旧在途请求保留原归属；新的旧 Key 请求仍拒绝。

固定 core/enterprise 镜像断网完整回归 118 项通过，含真实 ASGI 跨旧期限、失权取消及物理 mTLS 拒绝用例；8 个生产模块与派生镜像逐字节一致。Java/PG 独立 50 项集成通过。桌面实际候选采用仍待整链复验，详见[本轮记录](../../../docs/specs/litellm-a04-development-20261023.md)。

## 显式配置与启动

使用现有原生 YAML 配置的绝对路径 `CONFIG_FILE_PATH`，扩展名必须为 `.yaml` 或 `.yml`。固定原生启动器会忽略 `.json` 等扩展名，即使内容可解析也不会加载；自有入口提前拒绝这类路径，避免预算、时区等设置静默退回默认值。正常原生环境变量继续生效。以下配置只由受控网关主机提供，不能从模型请求或 Main 声明取得：

| 环境变量 | 含义 |
| --- | --- |
| `DASWORK_NATIVE_CONTROL_ORIGIN` | Java 控制服务的精确 HTTPS origin，无路径、查询或 userinfo |
| `DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256` | 原服务叶证书 DER 的小写 SHA-256 |
| `DASWORK_NATIVE_CONTROL_CA_FILE` | 受信 CA 文件绝对路径 |
| `DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE` | 已独立登记的网关客户端证书文件绝对路径 |
| `DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE` | 对应私钥文件绝对路径；不接受交互式密码提示 |
| `DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE` | 缺省 `NATIVE_REQUEST_HOLD_STORE_V1`；显式 `NATIVE_REQUEST_ATOMIC_ADMISSION_V2` 选择新业务链；未知/空值拒绝 |

运行命令为 `python -m uvicorn daswork_native_policy.app:create_app --factory --host 0.0.0.0 --port 4000 --lifespan on`，包通过 `PYTHONPATH` 加载。不要将证书/私钥放入构建上下文或仓库。沿用原 native runtime 的固定输入校验后，可从本目录构建可选派生镜像；发布时还须冻结并核验实际基础镜像 digest，不能只依赖默认开发 tag。

每次控制请求默认最多等待 2.5 秒；活动 TLS socket 另有 2 秒总期限及 socket 超时，拒绝回执最多 4096 字节、hold 控制回执最多 8192 字节。DNS/线程取消不等于远端回滚，任何超时均视为无可用回执。控制服务的事务幂等与不可变拒绝记录由上一阶段 Java 组件负责。

## 验证边界

在实际固定目标镜像中，使用只读挂载本目录和 `--network none` 运行 `python -m unittest discover -s /opt/daswork-policy/tests -v`。仅回环服务可达：mTLS 控制服务回执和 Router 上游 401 为明确合成夹具；原生启动、回调和 Router 为实际安装版本。没有替换企业许可检查，也没有付费 Provider 请求。

固定目标镜像中的实际原生 Key 通过 `/key/generate` 创建后，删除、过期和封禁的认证失败已与 Python 回调、Java 物理 mTLS 入口及实际 PostgreSQL 联验。Java 按保留摘要映射返回原任务/generation 的不可变拒绝回执；数据库事务被明确注入回滚时，本次调用仍终止，但没有持久回执或拒绝记录。移除故障后的显式新请求才取得持久回执。业务、运行端、价格准备及 Java 侧 Key 映射仍为内部测试夹具，不能视为真实 Java Key 签发/交付或企业预算验收。首期生产业务 Authority 已单独验证真实 PG 来源；Main 首请求自动签名确认及完整 native 链、全部流式失败时序及跨 worker 控制异常尚须联合验证。现有 ASGI 入口已按下述固定清单关闭其他推理/异步/WS 路由；生产部署仍须验证全部流量确实只能到达该入口，没有额外原生端口或未登记进程，不能将本进程测试当作完整服务集合或生产安全验收。企业授权、CNY 定价/预算验收继续独立开放。

Java/PG 联验作为显式可选集成项运行。先按本目录 Dockerfile 构建目标镜像，再从 `management/backend` 执行以下命令；`daswork.native.authentication-image` 可指定已冻结并核验的镜像 digest，默认值只用于开发。测试会校验镜像的原生构建清单及全部七个实际加载的策略模块源码摘要，缺少镜像或摘要不符均失败。

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Ddaswork.native.authentication-hook=true \
  -Ddaswork.native.authentication-image=daswork/litellm-native-runtime:246c0e12-native-hold-v1-development \
  -Dit.test=NativeTurnActivationIT -Dfailsafe.failIfNoSpecifiedTests=false verify
```

未显式设置 `daswork.native.authentication-hook=true` 时，四个原生镜像联验用例会跳过，不能据此报告联验通过。用例使用隔离 PostgreSQL 数据库和临时证书；TLS 字节转发不终止 TLS，不放宽 CA、主机名或服务证书固定。未配置模型或付费 Provider。结果与边界见[联合验证报告](../../testing/results/litellm-native-authentication-mtls-20261016.json)。

## 本轮控制桥验证

打包镜像 `daswork/litellm-native-runtime@sha256:bd526bfe0fbf3f7d7a7778909f788cf06ccffd11d0442f8b0c053e5f89e78038` 的 52 项不同 Python 测试通过。包含物理 mTLS observe/GET/claim/finish、服务证书固定、无重定向/重复领取、原回执冲突、过期/取消/认证中断和实际 Router 的一次本机合成 401。运行使用 `--network none`；正常确认、Main/业务归属和上游响应明确为夹具，不能作为正式正常调用或企业授权/CNY 预算验收。源码与限制见[本轮报告](../../testing/results/litellm-native-normal-admission-20261016.json)。

本轮另有 6 项 Java 策略单元及 4 项真实 Virtual Key → Java 物理 mTLS/PostgreSQL 联验通过；原生有效 Key 实际发出业务观察，缺少生产 Authority 时拒绝，删除/过期/封禁及事务回滚的认证终止保持。Java 主体/Key 映射与价格准备仍为内部夹具，不代表 Main 正常正向链或正式企业预算验收。

## 首期 Java 业务归属核验

当前仅支持 `TRUSTED_MAIN_V1`，网关装配 `NativeBusinessRequestAuthority`。它从原准备、已领取凭据、冻结网关和当前 PG 来源核对 NORMAL 会话、Main 持有证明、任务/generation、完整组织路径、Key 绑定、模型/价格/能力与授权版本、租约及累计限额，不读取请求正文中的业务归属。确认和发送还经过已有的真实 turn 激活事务及最终数据库约束。`enterprise.ai.execution.admission-profile` 只保留过时配置检测用途：缺省或明确为 `TRUSTED_MAIN_V1` 可启动，`INDEPENDENT_RUNTIME_V1` 等其他值使启动失败；独立证明接口及 Gate 已删除，后续方案不由本期补做。当前范围见[第二版分支范围](../../../docs/specs/litellm-native-current-scope.md)。

业务模式的 `processGeneration` 明确序列化为 `null`，参与原 owner 规范 JSON 摘要和 Main 签名；Java、Python、Main 三端均保留该值，不能省略或填造编号。历史非空合法值仍可解析，但非空本身不代表独立证明通过。首个 hold 保留激活前的任务版本和原有效期；激活后的新 HTTP 请求使用当前任务版本，同一原请求的查询不另占调用次数。认证异常仍永久关闭原 generation 的新调用。

9 项生产 Authority 的真实 PG 集成场景、6 项 Java 策略单元、54 项固定打包镜像 Python 检查通过；Main 定向 11 项包含在 2,934 项 Desktop 通过用例内。Desktop 另有 89 项组合约通过，3 项既有真实 Runtime 检查按配置跳过。新的开发镜像为 `daswork/litellm-native-runtime@sha256:c6e287d728a74543ca635eff63fe5cdaea89890ec43a72dd02cc6b7b1cfddb7c`；六个打包模块摘要均核验。Java 的主体/价格和外部 Key 签发、Main bearer 前置仍是明确测试夹具，不代表 Electron/native 完整正常调用或企业授权/CNY 预算验收。详细边界、早期失败及清理见[本轮报告](../../testing/results/litellm-native-business-authority-20261016.json)。


### 真实 LiteLLM 正常准入与 Java/mTLS/PG 联验（2026-10-17）

固定 core 1.106.0 / enterprise 0.1.76 镜像中的真实原生 Key、认证、策略入口和 Router，现与实际 Java 业务 Authority、物理 mTLS、PG hold/激活事务和独立本地模拟 Provider 联验。普通及流式成功在原 hold 取得 Main 证明私钥签名后仅发送一次；确认前撤销授权不产生成功激活或上游发送；发送占用已提交但回执丢失时保持 UNKNOWN、零上游，不补领发送许可；Provider 401 仅发送一次，写入原 generation 的持久拒绝并阻断 Router 重试/fallback。UPSTREAM_FINISHED 只表示传输结束，不表示业务完成或费用结算。

状态 GET 改为核验当前网关身份并读取已提交的原 hold 快照，不再等待 Main 确认事务的全局/行排他锁。确认尚未提交时只返回原 HELD；GET 始终不授发送权限，CONFIRM/SEND 的原锁、当前业务重验、两秒控制期限和十秒 hold 期限保持。暂扣事务内使用事务级 `join_collapse_limit=1`，使按唯一编号核对的多表查询按 SQL 连接顺序规划；不改变任何权限条件，提交或回滚后恢复连接原设置，不修改全局数据库配置。并发确认、跨网关读取及撤销网关回归共同验证此边界。 集成夹具改用与应用一致的 Hikari 连接池，逐例关闭；避免每次数据库读取都创建冷 PG 后端而反复规划权限函数。

本轮请求通过实际原生 ASGI 路由发起，控制与 Provider 使用真实网络；准备身份、主体/价格及已领取凭据元数据仍为显式内部夹具，Key 由真实原生管理 API 创建，但它是独立测试 Key；实际受限 Key 的业务签发/领取与原生属性绑定仍待同次联验。签名由测试进程按预置 turn 给出，没有连接真实 Main/Codex，不代表实际 Key 签发/交付或员工桌面至 Java/LiteLLM 的同次完整链。独立设备/进程证明与系统服务继续延期，首期 TRUSTED_MAIN_V1、runtimeQualified=false、processGeneration=null；Codex core/app-server/rollout-trace、固定参考源码及企业授权校验未改。正式企业授权/CNY 预算、任务终态与跨代次续聊仍待验收；付费调用累计 0 / CNY0.00，原 CNY1.00 上限保持。结果、早期夹具失败与清理证据见[真实网关与 Java 联验记录](../../testing/results/litellm-native-positive-mtls-20261017.json)。


## 服务端原生进程停流（PROCESS_LOCAL_HANDLERS）

此能力属于服务端网关，和延期的客户端独立证明服务无关。create_app 总是安装入口清单：只允许 Responses POST、固定薄适配器的原生管理路由、Key 撤销/到期管理和 liveliness GET；其余路径/方法、路径编码别名、额外挂载前缀和 WS 均拒绝。管理路由继续执行原生认证和许可检查。Responses background 调用没有首期生命周期来源，直接拒绝，不排后台任务。

自有控制路由使用原生启动后的实际 master Key 私有摘要；未配置或无效 master Key 不启动。使用与既有管理通道相同的私有 HTTPS origin、原证书 pin 和 master Key，不能把该能力直接开放给 Main/Renderer。控制请求只支持以下严格 JSON 合同，不接收凭据明文、期望内容摘要或调用者授予的权限：

- POST `/daswork/native-process:observe`：schemaVersion=1、新 requestId（UUID）。仅观察，不停流或授权。
- POST `/daswork/native-process:quiesce`：schemaVersion=1、新 requestId、原 expectedProcessId 和持久保存的原 quiesceId（均 UUID）。单向停流，没有 resume；另一进程/另一意图拒绝。
- POST `/daswork/native-process:model-adoption`：schemaVersion=1、新 requestId、原 expectedProcessId 和精确 deploymentId。仅核对当前进程中唯一、未 block 的 DB Router 行；回执中的成本摘要是该行元数据，不证明原生实际费用。
- POST `/daswork/native-process:credential-adoption`：在 model-adoption 身份上增加 `contentProof={keyId,intent}`。intent 必须是 Java 已保存的原凭据写入意图（含原管理员、命令、操作、Provider/凭据版本、基准版本、预览及 apiKey/REPLACE），不能附期望 hash。核对 Router 凭据引用后调用固定 LiteLLM 的 `load_credentials_from_list`，为当前进程加载的 api_key 生成原规范的 HMAC；直接 api_key 覆盖、缺失凭据/原密钥、原引用不匹配或停流均不通过。响应只增加内部 credentialProof，不返回 api_key、litellm_params 或私钥。
- POST `/daswork/native-process:cost-adoption`：请求同 model-adoption，不接收期望价格。在模型 reconcile 锁内读取当前进程的 `litellm.model_cost[deploymentId]`，核对全部原模型/凭据引用和成本元数据，并要求固定强制本地目录在前后保持一致。内部 `costObservation` 包含目录来源、实际价格字段及声明币种；价格包含 `off_peak_dates` 时，还必须具有精确的 `pricingExtensions.offPeakDatesV1` 原生计价模块内容证明。策略读取实际安装文件生成该证明，进程入口和 Java 均严格核对；旧规则不增加此字段。未知费用字段仍转给 Java 固定 schema 拒绝，不能过滤后宣称完整。Java 将完整实际价格与不可变版本快照逐项比较，保留数值精度。日期 profile 见 [off-peak-dates-v1](../off-peak-dates-v1/README.md)。

2026-10-31 当前配置补充：现有私有 `POST /daswork/native-process:observe` 仅在明确提交 `includePricingExtensions:true` 时增加 `pricingExtensions`。保持原新鲜 `requestId`、管理认证及 ACCEPTING 状态核对；空对象表示未安装固定日期扩展，唯一允许的非空值是 `offPeakDatesV1` 的已导入文件摘要。旧 observe 的请求/响应不变。该信息只描述所达进程，不证明币种或整个服务集合。

当前模型新建与严格 UUID PATCH 在管理认证后，限时、有界读取并原样重放原请求；若 `model_info` 或 `litellm_params` 的分时配置包含 `off_peak_dates`，实际接收进程必须具有上述已安装实现，否则返回 422 `NATIVE_PRICE_RUNTIME_UNSUPPORTED`，不进入原生写入。Java 的发送前能力查询改善错误反馈，接收进程的检查才是实际写入边界，避免两次请求到达不同 worker 时误放行。普通价格仍由原生接口处理，原生拒绝不会被转换为成功；未增加持久化状态、后台任务或计价公式。

成本观察另可返回 `priceRetention`：仅在当前实际导入的 Router、日志费用模块和费用计算模块均位于固定虚拟环境、内容摘要匹配已验证实现时提供，profile 为 `ROUTER_DEPLOYMENT_PRICING_V1`。缺少此字段仍可读取价格；错误或额外字段由进程合同及 Java 拒绝。全部声明进程的完整价格和该能力均匹配后，诊断前置才移除价格版本保持阻断；原检查提交还要求观察不超过 10 秒、同一 deployment/路由及成本摘要。历史快照不重写，当前缺口按有效来源重新判断。此能力复用已有成本回放补丁，不增加 Java 计价；它与独立人民币审核经 V016 保存到原检查并用于原报告的 COST 判定，完整服务范围、真实迟到费用落库和供应商结算仍另行核对。真实镜像重载、重启及拒绝用例见[保持能力报告](../../testing/results/litellm-native-price-retention-20261022.json)，业务接线见[成本资格报告](../../testing/results/litellm-native-cost-qualification-20261022.json)。

返回 profile=DASWORK_NATIVE_PROCESS_V1、scope=PROCESS_LOCAL_HANDLERS、原 challenge、processId、namespacePid、pidNamespaceInode、hostStartTicks、state、quiesceId、activeNativeHandlers、uncertainNativeHandlers、handlerDrained、observedAt。namespacePid 是进程所在 PID namespace 内的正整数 PID，不能直接与 Docker 的宿主机 State.Pid 相等比较；pidNamespaceInode 和 hostStartTicks 分别来自该进程的 `/proc/self/ns/pid` 与 `/proc/self/stat`。任一身份字段不可用时原生入口启动失败，不伪造身份。信封有 1024 字节/32 分块/2 秒正文期限，回执不缓存，不返回 master Key 或其摘要。Java NativeProcessApiAdapter 使用已验证的 HTTPS 通道严格校验三个进程字段；内部 NativeWorkerIdentityService 在新鲜 challenge 前后重验完整宿主 PID 对照，仅对该通道本次到达的一个进程匹配 namespace PID、inode 和启动 ticks。现有停流日志只保留过程状态，尚未持久关联容器；该只读匹配不授予停流或退役。必须在业务事务外调用；原写请求丢回执后仅 observe 原 processId，不自动重发或重建意图。

凭据内容核对是可选配置：每个声明 worker 使用 `DASWORK_NATIVE_CONTENT_PROOF_FILE` 指向私有绝对路径 JSON 文件。文件格式为 `schemaVersion=1`、`kind=DASWORK_NATIVE_CONTENT_PROOF_KEYS_V1`、`keys={原keyId:原Base64验证密钥}`；使用 Java 专用 `enterprise.native-secret-content.keys` 中与原意图匹配的密钥，不能复用 JWT、master Key 或旧秘密卷密钥。允许保留轮换前的验证密钥；缺少历史密钥时保持未核验，不重新签原意图。文件须为 root/当前用户所有、无组/其他用户权限的普通文件，不接受符号链接，最大 64 KiB、1–32 个密钥。运维负责可信父目录、只读挂载和密钥轮换；文件启动时读取，不通过 Renderer 或 API 分发。未配置时普通网关能力继续工作，凭据核对拒绝；配置文件存在但非法时启动失败。

这条读通道仅证明本次到达的声明进程加载了与原意图相同的命名凭据内容，不证明供应商接受它、后续永不变化或服务清单完整。Java 对全部声明通道比较原 HMAC，在网络观察后和原检查提交事务内重新读取相同凭据权威；公开预检只显示 `CURRENT_DECLARED_CREDENTIAL_ADOPTED`，不暴露意图、HMAC 或密钥标识。完整服务范围、实际 CNY/成本冻结、诊断结果和生产资格仍分别核对。

停流和新处理器入场在同一进程锁内决定。停流阻止新推理/创建/更新；固定读取、Key 封禁/删除及原模型/凭据删除维护仍走原生认证。非健康原生 HTTP 处理器直到 ASGI 返回才减计数，被等待的响应后台清理也计入；异常、取消、未完整传输保留 uncertainNativeHandlers，不能被后续请求或观察清零。预 fork 继承的状态拒绝使用，新进程 UUID 独立，旧停流回执不能证明新实例已停流。

诊断费用核对使用固定 `GET /spend/logs/v2`，作为精确列出的管理读取路由在停流后仍可到达。入口先核对当前进程的私有管理主 Key，再交由 LiteLLM 做原生认证；普通业务 Key 在进入原生处理器前拒绝。`/spend/logs`、`/spend/logs/ui`、写方法及路径别名不开放。入口只转发请求，不计算费用或更改原生授权。调用方须按原诊断 Key、请求 ID、部署和路由复核返回行，币种未经核验不得显示为人民币。

固定 `POST /reload/model_cost_map` 允许私有管理主 Key 调用原生价格目录重载，随后仍执行 LiteLLM 的认证与管理员角色检查。该写入只在进程接受新请求时开放，停流后拒绝；其他方法、尾斜杠和子路径不开放。重载成功只证明该进程执行了原生操作，调用方还须逐版本重新核对实际价格；它不授予价格保持、完整服务范围或 CNY 来源资格。

权限投影增加精确的 `POST /team/update`：先核对当前进程私有管理主 Key，再执行 LiteLLM 原生认证。只有进程接受请求时允许更新，停流后拒绝，因为更新可能恢复或扩大模型范围。Java 适配器只写 `team_id`、`blocked` 及非空 `models`；D01 空权限写 `blocked=true` 并省略 `models`，避免原生空数组表示不限模型。指定任务 Key 使用已有 `/key/block` 封禁，封禁后仍可按原绑定清理；不开放 `/key/unblock`。管理读回不是多 worker 的生效回执，调用前的持久写入归属、乱序保护和实际请求拒绝核对仍需同步工作流负责，见[本轮开发记录](../../../docs/specs/litellm-a04-development-20261025.md)。

handlerDrained 只证明该进程此刻没有未决 ASGI 处理器且已关闭新创建/推理。它不证明 Provider 取消/完成、脱离 HTTP 的原生后台/缓存/计费任务结束、全实例采用、数据库删除或费用结清；运维必须提供完整实例清单、直接逐成员通道/流量隔离和替换/失联实例处置，退役工作流还须先持久保存逐成员原意图。不能把负载均衡一次返回、单个进程状态或活跃数 0 作为物理 DELETE 许可，现有退役门禁继续拒绝。

显式真实镜像联验（从 management/backend 执行，必须提供已冻结的本地镜像 ID；未启用时该项跳过，不计通过）：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dit.test=NativeProcessControlIT -Dfailsafe.failIfNoSpecifiedTests=false \
  -Ddaswork.native.process=true -Ddaswork.native.process-image="$NATIVE_PROCESS_IMAGE" verify
```

该用例使用实际固定 native 镜像、实际 Java HTTPS/pin、原生 master 认证和独立控制端 PG，运行持久停流协调服务；原生空模型配置仍不接原生 DB/Provider。实际进程在同一证书地址重启，核验旧意图只记 UNKNOWN、不停新进程，以及 runtime 清单和七个模块。它不验证出站业务 hold、完整实例清单或企业预算。持久记录与本轮验证见 [报告](../../testing/results/litellm-native-process-journal-20261017.json)；原策略组件的 Python/认证/首请求回归见 [先前报告](../../testing/results/litellm-native-process-quiescence-20261017.json)。


内部可选 NativeProcessQuiescenceService 使用 V062 日志：先 observe 预期原进程，独立提交原 processId/quiesceId/HTTPS-pin 通道后只发一次。原进程全局唯一，换通道不能再分配意图；ACK、OBSERVATION、UNKNOWN 分别保留。丢回执、后端重启、提交后未发送均不重发；reconcile 只读原通道/原进程，不能自动针对替换实例。当前无公开命令、计划任务或生产退役调用方，现有最终退役门禁保持；调用方未来仍须先核验完整服务集合和影响权限。


## 原生请求的任务累计时长截止

TRUSTED_MAIN_V1 的原 hold owner.expiresAt 现在同时受任务创建时冻结的 maxActiveMillis 限制。Java 在原业务短事务和锁内，以当前 OPEN 代次 opened_at 加上“原任务限额减全部已闭合代次时长”，按 PG 微秒精度计算稳定截止；与原凭据、租约、会话等权限截止取较早值。未知或不完整计时拒绝准入。相同原请求、激活版本变化及新 Java 对象均保留原 owner，不重置计数或延长时间。这是既有任务非金额限额，未把 D06 策略发布范围变成工具执行许可。

实际 ASGI 请求拥有唯一可取消的 asyncio timeout；首次真实认证/观察后按原 owner 截止绑定，发送许可领取后只能缩短，不能延长。十秒暂扣确认期限仍独立存在，确认后使用 owner 截止。纯回调、缺少自有请求生命周期时不得领取发送许可。到期取消等待中的 Router/Provider HTTP，关闭后续输出；尚未发头时返回 NATIVE_EXECUTION_DEADLINE_EXCEEDED，已开始 SSE 时只发送一次终止错误，已开始普通正文时结束传输。正常原生 TimeoutError 保持原处理，不能冒称任务截止。

本地取消不证明 Provider 停止计算或费用结清。原请求通过既有 finish(false)/cancel 保留 UNKNOWN 或未决发送，不重试、不归还调用占用、不自动闭合任务。该限制依赖 Java/网关的现有时钟同步前提，绑定后用单调时钟；它不核验独立客户端进程，也未新增无 HTTP 请求期间的主动任务终止器，企业路径仍为 text-only。真实工具/附件执行与完整 A08 治理另行完成。版本、测试和实际本地 Provider 断连范围见 [本轮记录](../../testing/results/litellm-native-active-deadline-20261017.json)。

## 进程内模型采用核对

`POST /daswork/native-process:model-adoption` 是受 master 认证的进程内只读控制请求。调用方必须给出新 requestId、原 processId 和 deploymentId。固定 core 的 Router 在模型 reconcile 锁下返回唯一、未暂停的 DB 模型路由条目；结果仅含模型映射身份及成本摘要。Java 再与逐容器证书通道和签名 PID 来源核对，不能以此证明正式服务全集、实际 CNY 成本、凭据采用或诊断资格。

### 控制连接复用（2026-10-23）

同一固定来源/证书身份的客户端可独占复用 HTTP/1.1 连接，每次检查服务证书 pin。最多保留四条空闲连接，建立后最长 30 秒；旧计时线程退出后才归还连接。响应要求、字节上限、两秒总期限和 2.5 秒异步上限不变；失效、超时、错误及要求关闭的连接均丢弃，不自动重发原请求。断网完整策略回归 123 项通过，含真实 TLS 顺序复用、并发隔离、存活期限、断线不重发和复用后的总期限；实际连续轮换待新镜像联验。见[报告](../../testing/results/litellm-native-control-connection-reuse-20261023.json)。

### 原 Team 更新回执查回（2026-10-25）

新增私有 `/daswork/native-team-permission:ready`、`:write`、`:observe`，沿现有 master 认证和固定证书通道使用。Java 先核对可用原进程，再持久保存该 UUID、原意图、发送 token 和精确 Team/Organization/路由范围；原进程调用固定 `/team/update` 一次并保存完整处理器结果，Java 丢回执后只查询原身份。普通 Team 原生认证、数据更新和缓存处理仍由 LiteLLM 执行，不修改上游源码。

能力仅在实际加载的固定 Team 处理器文件摘要匹配时启用；不支持时拒绝新写，不降级旧 POST。原生 200 完整返回只证明原写入处理器成功，不能冒充所有服务实例及认证缓存生效。RUNNING、NOT_FOUND、UNKNOWN、原进程退出或重启均不产生再次写入机会；历史无进程 UUID 的发送记录不由新进程接管。进程内意图不按 TTL 淘汰，上限 4096，耗尽后仅保留查询。详细合同与当前验证边界见 [T01 4.5.2](../../../docs/specs/litellm-a04-t01-contract-checklist.md#452-原进程-team-权限写入回执合同)和[ADR](../../../docs/adr/2026-10-25-litellm-original-team-response-recovery.md)。

### 进程绑定的 Team 管理读回与认证对象

同一私有 master/固定证书通道另提供 `:read` 和 `:auth-object`，均只接受 schemaVersion、新 UUID requestId、expectedProcessId、teamId、organizationId，前后核对同一 ACCEPTING 进程，不分配写入意图或模型发送机会。

`:read` 运行原生认证及 `/team/info` 处理器，返回白名单管理字段，不返回 Key/成员。它证明管理读回，不能证明认证缓存。`:auth-object` 核对四份固定原生认证/缓存文件摘要并拒绝 custom_auth，使用实际认证的缓存优先 `get_team_object`；旧缓存原样返回，缓存未命中可由原生 getter 加载，不强制刷新，也不重新执行完整认证/预算。读取最长两秒，响应额外包含 nativeSources，Java 单独核对认证对象、期望限制及进程时效。

逐声明进程观察与实际接流量范围仍须分别核对；当前仅沿已实现的直连单 worker 入口来源关联，不把单进程成功记为完整权限生效或签发/采用资格。完整字段、失败语义及组件边界见 [T01 4.5.5–4.5.6](../../../docs/specs/litellm-a04-t01-contract-checklist.md#455-绑定原生进程的-team-管理读回)。

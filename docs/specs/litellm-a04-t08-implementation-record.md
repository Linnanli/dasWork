# T08 配置包协调与资源引用：实施与验收记录

> 2026-10-14 方案更新：本文保留旧配置包/容器协调实现及真实验收、失败和恢复记录。新 T08 改为 LiteLLM OSS 原生 DB 模型/凭据管理 API 与资源关联，停止扩大按模型配置包/容器发布；旧实现仅作历史兼容和受控退役来源。本文历史“当前”与“下一步”仅对应当时范围，新目标以 [ADR](../adr/2026-10-14-litellm-oss-native-capabilities.md)及 [实施计划](litellm-a04-implementation-plan.md)为准，未把旧结果改记原生方案通过。

日期：2026-10-12。状态：实施中，T08 尚未验收。完整目标继续覆盖 T08–T13/X01–X03，不以本批本地权威实现替代配置包与真实执行器验收。

行为依据：[详细设计第 6 节](litellm-a04-detailed-design.md#6-原生-api-发布与失败恢复)；工程约束：[T01 交接合同](litellm-a04-t01-contract-checklist.md#4-跨模块交接合同)；依赖与验收归属：[实施计划](litellm-a04-implementation-plan.md)。保留全部既有已暂存/未暂存工作，未修改历史迁移或 M1 交付指纹；未升级现有部署。

## 当前实现

| 落点 | 行为与边界 |
| --- | --- |
| `management/database/enterprise/migrations/V016__ai_deployment_resource_authority.sql` | 环境槽位/租约历史、资源 incarnation、固定秘密绑定、引用与删除占用、不可变事件；数据库锁及约束拒绝直写绕过和旧实例删除 |
| `management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/deployment/DeploymentLeaseService.java` | 受控环境登记、用途隔离、容量/租约配置；当前槽位、单调 fence、续租序号、过期不可复活；短事务外执行网络动作 |
| `management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/deployment/ResourceReferenceService.java` | ACTIVE/CANDIDATE/QUEUED/CHECK/GENERATION/REQUEST/ATTEMPT/UNKNOWN 登记；未执行删除可由新引用撤销并记录接管，已执行/UNKNOWN 不允许抢占；原操作重领更高 fence 后核对；物理资源删除核实前保留秘密引用 |
| `management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/deployment/DeploymentManifest.java`、`SignedArtifactStore.java` | 固定 1.104.2 的类型化清单、固定 secretRef、部署端 endpoint 白名单；Ed25519 签名、内容摘要、不可覆盖文件、历史验签密钥与真实文件权限；Docker 加载器从登记制品读取完整固定包 |
| `management/database/enterprise/migrations/V017__ai_immutable_deployment_packages.sql`、`DeploymentPackageService.java` | 服务端排队映射、运行资源到固定映射的关联、不可变完整包计划和注册制品；构包读取最新目录/排队/保留引用，目录或引用变化要求新 release attempt；登记不切活动指针 |
| `management/database/enterprise/migrations/V018__ai_serving_set_evidence.sql`、`ServingSetService.java` | 固定目标副本清单、隔离/接收/排空/已移除实例、单调 epoch 与不可改写集合历史；逐副本与代理的当前证据；完整候选与旧排空进程须能并存，容量不足拒绝替换；不提交模型活动指针 |
| `DeploymentEvidenceVerifier.java` | 独立 NODE/PROXY 签名域、Ed25519 验签及公钥指纹固定到实例；完整路由摘要、最多 120 秒证据窗口、事件幂等/冲突与迟到回报审计；新失败/摘要冲突使旧 READY 失效，密码学验签在 PG 锁外完成 |
| `DeploymentArtifactConfiguration.java` | 独立制品/节点/代理验签配置、受控制品根目录和出口 origin；部署能力需显式启用并配置，缺依赖拒绝启用 |
| `V019__ai_deployment_service_identity.sql`、`DeploymentTlsTransport.java`、`DeploymentServiceIdentity.java`、`DeploymentServiceFilter.java` | 专用 Jetty mTLS 连接、真实对端证书、PG 固定证书指纹/worker/环境范围；身份与范围永久撤销，普通 Web、代理 header 和证书 CN 不授予权限 |
| `V020__ai_deployment_desired_intent.sql`、`DeploymentCoordinatorService.java`、`DeploymentCoordinatorController.java` | D01–D05 的领取/续租/固定制品读取/签名观察/集合核对；新 REGISTERED 包推进当前部署意图，旧制品重试不恢复旧意图；租约绑定固定服务身份 |
| `V021__ai_serving_proxy_target_authority.sql`、`ServingSetService.java` | D05 推进同时要求全部当前节点证据和最新实际代理完整目标；SQL 重验代理身份/包/租约/fence/epoch/期限，提交时拒绝部分目标准入及旧接收成员未摘除 |
| `V022__ai_current_proxy_resource_ownership.sql`、`DeploymentDeletionAuthority.java` | 首次主机副作用前固定资源的执行器 UUID；当前代理始终保留精确资源/LIVE 引用且不能进入删除。D10 的私有许可绑定服务身份、具体排空节点、删除占用及当前 fence，不能借另一主机的缺失释放资源 |
| `DeploymentServiceConfiguration.java` | 服务端登记环境用途/容量/副本数/租约与证书 pin；部署能力启用后必须具备独立 TLS、制品和证据配置，不退回普通 HTTP |
| `DeploymentLoadAuthority.java`、`credential/DeploymentSecretSource.java`、`EncryptedVolumeSecretStore.java` | 私有类型加载许可绑定当前 service claim/desired、完整固定副本与秘密版本；每步重验，长期持有的服务许可同样受证书到期/撤销约束。仅主机消费端暂借字符副本，回调在数据库/卷锁外运行，正常和异常退出均清零 |
| `DockerPackageLoader.java`、`DeploymentExecutorConfiguration.java` | 可选单主机固定 Docker profile，自有 D06 schemaVersion=1；环境文件互斥和持久最高 fence、规范化不可覆盖配置、固定镜像/命令、具体实例恢复查询；实际镜像/依赖版本、秘密绑定、只读挂载及完整路由读回。已退出容器保留，不盲目重建或重启 |
| `DeploymentNodeObserver.java` | 自有 D07 schemaVersion=1；主机只签发自身实际 Docker 只读观察，独立 NODE 私钥与受信公钥匹配且由规范化 0600 PKCS8 文件提供。PG 时钟、fence/epoch 与节点公钥指纹前后核对，原观察事件不可覆盖且持久后返回；调用方不能提供 READY/摘要/时钟/探测 URL |
| `DeploymentProxyAuthority.java`、`DockerPackageLoader.java`、`deployment/receiving-proxy-v1.py` | 自有 D08：代理具体资源先登记 LIVE 引用；完整目标仅来自固定计划和所属节点实际容器完整读回。固定镜像、脚本/命令/权限/挂载/网络，主机环境互斥内原子替换完整接收配置；配置期限不超过最早节点证据/租约，不接收任意地址或配置。当前仅受控状态/健康路由，模型 POST 等待 X01 准入/预算/正文链接入 |
| `DeploymentProxyObserver.java` | 自有 D09：独立 PROXY 私钥只签发主机实际代理完整配置和所属节点读回的事实；前后核对固定身份、fence/epoch/desired，证据期限不超过实际配置。先持久后返回，原事件重放不刷新期限，部分/退出/失效为 UNKNOWN，不能证明删除 |
| `DeploymentCoordinatorWorker.java`、`management/scripts/deployment-coordinator` | 外部 JVM 通过受控 mTLS 执行持久节点阶段，并支持私有配置 `phase=RECEIVING_SET` 接入 D08/D09/D05。原节点配置默认 `phase=NODES`；首次接收改变 epoch 后重新观察全部节点与实际代理。领取/续租、固定请求/签名/回执落盘，进程退出后重用未确认事件；不提交业务活动指针 |
| `management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/deployment/` | 真实隔离 PostgreSQL/mTLS/HTTP 的并发、租约到期/重启、排队接管、同名新 incarnation、目录变化、审计回滚、秘密保护和逐项 V015–V020 升级/失败回滚 |

当前内部 HTTP 只在专用 mTLS 连接上授权 D01–D09，没有新增浏览器写入口。D06/D08 返回实际节点/接收配置事实，D07/D09 由主机独立只读取证并签名，随后交 D04/D05 登记；Java 接收集合及模型活动仍分别由权威事务决定。`confirmAbsent` 的调用者必须提供已认证的具体资源缺失事实，不能从健康检查或未回报推导删除成功；具体执行端的条件删除仍需后续接入。

V015 专项迁移测试的目标已固定为 V015，防止新迁移使历史升级证据范围漂移；新增迁移测试逐项固定 V015→V016 至 V020→V021，全量安装包含 V016–V021。V018 为既有环境增加默认 1 个接收副本；新迁移不自动登记服务集合、节点、服务身份、当前部署意图或就绪证据。尚未对现有企业数据库执行这些迁移。

未执行的删除计划若目录/引用版本变动，原操作可作废为 `SUPERSEDED` 并建立新 step：旧凭证不再有效。`EXECUTING/UNKNOWN` 仍须核对，不能用此分支撤销物理删除或释放未知依赖。

### 服务集合与证据边界

受控环境登记分别固定 `maxMembers` 总容量和 `servingMembers` 目标接收副本数。一个 release 的全部目标在部署前一次登记，不能为通过检查缩减清单或复用另一 release 的进程 incarnation。新实例先隔离；完整目标的当前证据齐备后，接收集合切换并递增 epoch，旧实例转入排空。切换后的全部新实例及代理必须按新 epoch 再次取证。失联/隔离不释放进程容量，只有资源删除权威核实具体实例已缺失后才可移除登记。

`requireReady` 在调用者的短事务中锁环境、当前 fence/epoch，核对目标数、逐副本的固定包/完整路由摘要与期限、代理实际接收实例清单以及独立公钥指纹。旧 fence/epoch/实例、缺副本、摘要不符、失败、乱序或过期证据均不能授权推进。同事件原内容重传返回历史接收事实，不能充当当前执行许可。取消或终态操作禁止新增副本/代理登记、推进接收集合和取得就绪证明；隔离与缺失核对仍可用于清理。真正启用仍须 T10 的资格、价格、当前授权与活动绑定 CAS。

Java/PG 权威测试用临时密钥生成合成回报，验证真实签名、数据库、mTLS/HTTP 及并发行为；新增物理加载测试另从真实 LiteLLM 进程完整读回。两类证据分别记录，物理代理与全链协调仍未完成，不能据此宣称 T08 全链验收。

### 服务入口与当前部署意图

`DeploymentTlsTransport` 直接从其持有的 Jetty 连接实例读取真实 TLS 对端证书，强制客户端认证；普通 Web 端口、代理 header、Web token、证书 CN 与自报端口都不能生成服务身份。专用连接仅允许部署路径。证书必须具备有效 clientAuth 用途，且叶证书 SHA-256 匹配 PG 的 LIVE 服务身份；每个请求的短事务再次锁定并核对身份与环境范围，撤销对既有 TLS 会话同样生效。

D01 只领取当前登记意图及完整固定副本计划，不接管仍有效的 Java 构包租约。租约与服务身份绑定持久化，D02 对期望序号 CAS 续租。D03 在 PG 锁外读取已登记签名制品，返回固定步骤及历史观察，不返回秘密材料、宿主路径或任意下载地址。D04 在 PG 锁外验签；迟到证据可留审计，篡改及同事件异内容被拒绝。D05 先记录代理实际核对，再由 Java 判断集合是否可推进；集合 epoch 变化后继续要求节点和代理重新取证，接口不提交模型活动指针。

D06 只接受固定协议版本、leaseId/fence 和已登记 target，不能提供路径、镜像、命令、任意 YAML 或秘密。`DeploymentLoadAuthority.Grant` 的构造器私有，序列化租约字段不能直接授权读秘密；实际加载前及新物理动作前重新检查当前 desired、服务身份/环境、租约、原 release/step 和具体 incarnation。单主机执行器所有 writer 必须共享同一个专属根目录与环境锁；最高 fence 持久化，不能将该 profile 称作多主机分布式 fence。

配置文件只包含环境变量引用和固定清单投影，秘密另存 0600 env 文件，经 Docker env-file 交付而不进入命令参数。执行器核对实际容器的镜像 ID/固定命令、秘密变量绑定、受控只读挂载及网络；随后在容器内调用 `/health/liveliness` 和 `/v1/model/info`，读回完整路由、协议输入、输出约束和清单摘要。主密钥从容器环境读取，读回输出剔除秘密字段。规范化文件键序，防止 Java 进程之间的 map 顺序差异破坏同一步幂等。

每次 create/start 先持久登记 intent，再调用固定命令；只在命令成功或实际精确容器查询核实后登记 confirmed。回执丢失从原容器查询收敛，不能因第一次查不到就重新创建。该环境仍有无法核实的 intent 时阻止新增物理动作，保留实例和秘密依赖。测试可注入命令边界失败，但正常分支仍执行实际 Docker/LiteLLM；这不替代真实 Docker daemon 长时间未决写入及多主机条件变更的后续验收。

D07 需额外配置 `enterprise.ai.deployment.node-observer.enabled=true`、`root`、`key-id`、`key-file`。`root` 是独立 0700 持久目录，`key-file` 为当前主机服务账号拥有、0600、无符号链接/硬链接别名的 Ed25519 PKCS8 DER 文件；私钥必须匹配独立 NODE 验签配置，不能复用协调器证书、制品或代理身份。观察器在事件及环境文件互斥内固定 PG 时钟/当前 epoch，调用 Docker 加载器的只读 `inspect`，再检查当前许可及 epoch；最长 60 秒且不晚于原租约期限。它不接收调用方的 READY、摘要、时钟或探测命令，缺实例/失败读回只签 UNKNOWN，不签发删除证明。原事件请求和签名结果先同步落盘再返回；重试不能刷新时间，同事件异内容冲突，过期或未完成事件须用新事件重新取证。

外部节点阶段工作者通过 `management/scripts/deployment-coordinator --config /absolute/private/worker.json [--jar /absolute/admin.jar]` 启动。默认沿部署目录的 JAR，再回退到构建输出；测试显式指定本次构建 JAR，避免选中旧部署产物，未覆盖旧文件。该命令只执行当前固定意图的一次节点协调批次，返回 `NO_CURRENT_DESIRED`、`NODES_UNREADY` 或 `NODES_OBSERVED`；后者表示 D04 的节点事件已确认，不是当前整体就绪、资格通过或模型启用。

工作者私有 JSON 固定 `schemaVersion:1`、`baseUri`（HTTPS 服务地址加 `/internal/ai/deployment`）、`workerId`、`environmentId`、`journalRoot`、`keyStore`、`trustStore`、`keyStorePassword`、`trustStorePassword`。这些 mTLS 文件和配置由主机受控提供，配置/密钥库为当前账号的规范化 0600 文件，工作目录为 0700；不包含 Provider API Key。启动器按白名单保留必要环境，丢弃 Java 选项注入和无关凭据。工作者领取后按 CAS 序号续租，失败阻止后续步骤；固定事件请求、签名及 D04 回执分别持久化，进程重启首先重传未确认事件，已确认事件的后续观察使用新事件。所有同一工作目录的进程共用 OS 文件互斥。物理加载仍由独立执行端的当前 Grant/fence 检查保护，工作者不能靠本地事件日志赋予加载权限。

固定环境开启 `LITELLM_LOCAL_MODEL_COST_MAP=True`，使用镜像内随版本固定的模型价格表，关闭启动时的远程动态价格表拉取；依据为 [官方配置说明](https://github.com/BerriAI/litellm-docs/blob/main/docs/proxy/config_settings.md)，并核对实际镜像安装的加载模块。企业计价与 CNY 1.00 累计预算仍由 X01/PG 的受控账本承担，该开关不构成预算验收。

新制品登记在同一短事务中推进该环境的 `desired` 版本。历史 REGISTERED 制品仍可读取/核对，重复发布它不会覆盖更新的意图。旧 release 不能继续新增副本或取得发布就绪证明；其原接收进程仍保留，实际业务 dispatch 的活动绑定和证据门禁将在 X01/T10 接入。当前 D05 只推进 Java 的接收集合登记，物理代理变更必须由后续执行端以当前 fence/租约和具体 incarnation 条件执行。

### 制品配置

以下为服务端配置，不能由浏览器提交或回读。部署能力默认关闭；配置齐备后由部署配置显式启用。本地测试使用临时独立密钥，不复用 Web、命令 HMAC 或凭据卷密钥。

| 配置项（`enterprise.ai.deployment.` 前缀） | 输入 |
| --- | --- |
| `enabled` | `true` 才安装制品、专用 mTLS 连接与 D01–D05；配置不完整时拒绝启用 |
| `artifact-root` | 专用持久目录的绝对、规范路径；目录 0700，文件 0600，拒绝符号链接 |
| `signing-key-id` / `signing-key` | 当前独立 Ed25519 keyId / 部署秘密提供的 Base64 PKCS#8 私钥 |
| `verification-keys` | `keyId:Base64-X509公钥`，逗号分隔；历史制品的原 keyId 必须保留 |
| `node-verification-keys` | 独立节点 Ed25519 公钥环，同上编码；注册进程固定 keyId 与公钥指纹，改钥需要新实例/发布尝试 |
| `proxy-verification-keys` | 独立代理 Ed25519 公钥环；更换代理身份或公钥必须重新登记、递增 epoch 并重新取证 |
| `endpoint-origins` | 部署方固定的 `https://host[:port]` origin 列表，逗号分隔；不是完整下载 URL |
| `tls.host` / `tls.port` | 专用连接监听地址/端口；缺省地址为 `127.0.0.1`，端口必须显式配置，`0` 仅供隔离测试获取空闲端口 |
| `tls.key-store` / `tls.key-store-password` | 专用 PKCS12 服务端私钥和密码；文件为绝对规范路径、0600、非符号链接，证书必须具备 serverAuth |
| `tls.trust-store` / `tls.trust-store-password` | PKCS12 独立 CA 信任库；只允许有效 CA 证书条目，文件要求同上，不接受客户端私钥库代替 |
| `environments` | 逗号分隔 `environmentId:BUSINESS或DIAGNOSTIC:maxMembers:servingMembers:leaseSeconds`；服务端固定配置，不允许覆盖已有环境 |
| `service-identities` | 逗号分隔 `identityId:workerId:客户端叶证书SHA256:environmentId[+environmentId]`；仅部署端提供，身份/worker/pin/范围不可改写或撤销后复活 |
| `executor.enabled` | 可选主机加载器，默认关闭；启用时必须具备其余 executor 配置及受控秘密消费实现 |
| `executor.root` | 单主机全部 writer 共用的专属绝对规范持久目录，0700、当前 OS 用户拥有、非符号链接；注册/config/秘密/master/fence 文件 0600。保留原目录和 Docker 实例用于恢复，不随进程重启重建 |
| `executor.docker` | 主机配置的 Docker CLI 可执行文件绝对路径；浏览器不能提交或回读 |
| `executor.image` | 固定 `ghcr.io/berriai/litellm@sha256:3d88bd757134a00e8c00237b85a021ab1f6d54abb9c1df750f411dbe7256a500`；仍在运行时检查实际依赖版本 1.104.2 |
| `executor.network` | 部署端固定 Docker 网络名；测试新建带独立 UUID 标签的 internal 网络，无外部上游访问。正式出口及业务请求仍需 X01/物理代理验收 |

镜像依据为 [LiteLLM 1.104.2 官方发布说明](https://litellm.vercel.app/release_notes/v1.104.2/v1-104-2)。本机实际拉取 OCI index 摘要如上，运行架构为 amd64，子镜像摘要为 `sha256:ff11074add7b1cee63759b90eb2a9e4072763e520297761ea05a911b4a5b251d`；未用 `latest` 或历史原型镜像替代。只读探测按 [官方健康检查说明](https://docs.litellm.ai/docs/proxy/health)使用 liveliness，避免会调用模型的 `/health` 和背景检查。本次实测 Docker internal 网络没有发布主机端口，改为容器内固定 HTTP 查询，保留出口隔离。

## 环境与在线输入

- Docker Desktop 已确认可用，Java 21 可用；每个集成类采用 Testcontainers 专属 PostgreSQL，不使用现有企业数据库。
- 用户指定测试配置相对路径 `deployments/ai-gateway-validation/.env.local`。主工作区不存在此文件，实际已找到先前隔离工作区 `/private/tmp/dascowork-ai-gateway-prototype-20261010/deployments/ai-gateway-validation/.env.local`；未复制秘密或原型代码。
- 已配置上游 `https://api.deepseek.com`、`deepseek-flash`（LiteLLM 映射为 `openai/deepseek-flash`）。秘密不进入文档、日志、命令结果或普通 PG 表。
- 用户将本次新增在线验收累计费用上限调整为 **CNY 1.00**（替代此前 CNY 2.00），计价依据按已配置模型查官方价格。后续每次 attempt 必须在同一预算中预留保守上界，未知费用仍占用；取消、重试与重启不能重置总额度。
- 已读到 [DeepSeek 官方人民币价格页](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)：每百万 token，缓存未命中输入峰/谷为 CNY 2/1、缓存命中输入 0.04/0.02、输出 8/4。峰值可用于保守预留，实际结算须冻结适用时段及官方用量证据，不把预留当实际收费。合成配置见 `management/testing/profiles/deepseek-flash-20261012.json`；协议、输出上限、取消收费和正文证据仍待 X01/X02/T09 核实，尚未发生本次真实付费调用。

## 验证记录

第一轮已执行：126 项单元通过（另有 1 项原有跳过）；21 项集成中 20 通过、1 项新测试的异常类别断言失败。数据库正确即时拒绝无凭证删除，测试误期待提交时的异常；已修正为数据库异常断言，未放宽删除规则。

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dit.test=ResourceAuthorityIT,AiDeploymentResourceMigrationIT,AiSecretOrphanMigrationIT verify
```

日志：`/private/tmp/dascowork-a04-t08-authority-20261012.log`。第二轮追加 `CredentialMetadataIT,ProviderCredentialIT,SecretVolumeIT,SecretOrphanIT,AiOperationIT,EnterpriseContractIT` 回归，日志为 `/private/tmp/dascowork-a04-t08-authority-regression-20261012.log`：**99 项真实 PG/HTTP 集成全部通过，无跳过**，构建成功。该轮未覆盖随后新增的签名制品代码，其文件/密码学验证单独执行并记录。

签名制品专项：`SignedArtifactStoreTest` 的 7 项真实文件/密码学检查通过，日志 `/private/tmp/dascowork-a04-t08-artifacts-20261012.log`。随后扩充 manifest 固定映射字段，并再次通过这 7 项。

完整包首轮日志 `/private/tmp/dascowork-a04-t08-packages-20261012.log`：133 项单元通过（1 项原有跳过），包含新签名制品 7 项；删除互斥 17 项、迁移 4 项、HTTP 合同 25 项通过。新包集成夹具将 `RESOURCE_CLEANUP` 错配为 `BUILDING`，被既有数据库阶段约束拒绝，8 项未进入业务验证；已修正夹具为 `CLEANUP`，未修改生产阶段约束。重跑日志 `/private/tmp/dascowork-a04-t08-packages-retry-20261012.log`：完整包 8 项及签名制品 7 项全部通过，构建成功。

之后增加 V017 的延迟约束，防止直接 SQL 排队遗漏资源引用或在请求结束前释放 QUEUED 引用；增加独立签名配置的真实公私钥匹配验证。日志 `/private/tmp/dascowork-a04-t08-package-guards-20261012.log`：新增/签名单元 9 项、迁移 4 项、HTTP 合同 25 项及既有包用例 8 项通过；新延迟约束正确在提交时拒绝，测试错误期待即时数据库异常，已改为校验提交异常和 PG 的具体约束错误。另一次 ResourceAuthorityIT 的容器回收器连接失败，未进入 17 项业务用例，不能记通过。没有关闭容器回收器或跳过用例。

最后复验 `/private/tmp/dascowork-a04-t08-package-guards-retry-20261012.log`：**独立签名配置/制品 9 项、资源协调 17 项、完整包 9 项全部通过，无跳过，构建成功**。结合上一轮同一生产代码/迁移上的 4 项升级回滚与 25 项 HTTP 合同，本批验证覆盖 9 项单元、55 项真实 PG/HTTP；之前完整单元为 133 项通过及 1 项原有演示跳过。当前没有应用代码失败或测试跳过代替验收；这些结果仍不代表真实协调器/LiteLLM 全链验收。

可核对的局部证据见 [T08 本地权威与配置包报告](../../management/testing/results/a04-t08-package-authority-20261012.json)，含本批源文件 SHA-256、逐类检查结果、已解决失败、未验证项和在线费用状态；该报告明确 `t08AcceptanceComplete=false`。文档本地链接、预算 JSON、T08 文件空白和工作区差异检查通过。尚未变更 Desktop/client 代码，因此本批未运行其测试。

V018 首轮发现目标清单空值检查不兼容不可变列表；已改为逐项检查，未放宽清单规则。新增测试另有两处 Java `var` 复合声明编译错误，已拆开。之后日志 `/private/tmp/dascowork-a04-t08-serving-guards-20261012.log`：14 项签名/配置单元、11 项服务集合和 6 项真实迁移检查通过，构建成功。

公钥指纹和 epoch 历史补齐后，日志 `/private/tmp/dascowork-a04-t08-serving-final-20261012.log`：**14 项单元及 71 项真实 PG/HTTP 全部通过，无跳过，构建成功**（资源引用 17、配置包 9、集合证据 14、迁移 6、HTTP 25）。随后增加取消保护及统一锁顺序，最终定向复验日志 `/private/tmp/dascowork-a04-t08-serving-cancel-20261012.log`：**14 项单元、15 项集合和 6 项迁移检查全部通过，无跳过，构建成功**。最后改动仅影响集合/取消及相应迁移，其他 PG/HTTP 调用路径未变；两轮分别记录，不相加宣称整轮结果。

V018 局部证据见 [T08 服务集合权威报告](../../management/testing/results/a04-t08-serving-authority-20261012.json)，包含该批源码/迁移/测试及费用配置的 SHA-256、分轮结果与范围。该报告及前一份配置包报告均保留为历史源码快照，不能证明随后 V019/V020 与协调接口的行为。报告继续明确 `t08AcceptanceComplete=false`。累计新增付费调用/费用仍为 0/CNY 0.00，最新授权上限为 CNY 1.00，尚未就绪的持续预算控制阻止真实付费验收。

收尾核对：20 个记录文件的 SHA-256、27 个本地文档链接、3 份预算/报告 JSON 及本批源文件空白均通过；当前未暂存差异的 `git diff --check` 通过。全暂存检查发现既有 `litellm-a04-detailed-design.md:445` 的文件尾空行，未改写原暂存基线，不能称全暂存差异检查通过。Testcontainers 已回收本批实例；现有企业与旧网关验证容器保留，未升级或停用。

V019/V020 与 D01–D05 首轮日志 `/private/tmp/dascowork-a04-t08-mtls-first-20261012.log`：**14 项签名/配置单元、4 项真实 mTLS/HTTP、9 项配置包、15 项集合检查全部通过，无跳过，构建成功**。连接验证使用真实短期 CA、serverAuth/clientAuth 证书及 PKCS12；没有安装宽松信任管理器或关闭主机名校验。普通 Web 伪造 header、无客户端证书、过期证书、同 CA 未登记身份、专用连接访问 Web 页面及错误主机名均被拒绝。

扩展回归日志 `/private/tmp/dascowork-a04-t08-mtls-regression-20261012.log`：**14 项单元及 84 项真实 PG/HTTP 全部通过，无跳过，构建成功**（资源引用 17、mTLS 协调 7、配置包 10、集合 15、逐项升级/失败回滚 10、Web HTTP 合同 25）。覆盖旧制品重试不能恢复旧意图、租约更高 fence 的迟到审计、永久撤销对既有 TLS 会话生效、证据篡改和事件冲突、取消后不推进接收集合。随后审查修正 D05 与 D04 的事件/环境锁顺序，并拒绝使用另一环境的租约；最终定向复验另记，不能用本轮结果替代该修正验证。

最终定向日志 `/private/tmp/dascowork-a04-t08-mtls-final-20261012.log`：**17 项真实签名/配置单元、8 项真实 mTLS/PG/HTTP 协调检查全部通过，无跳过，构建成功**。新增 PKCS12 检查拒绝密钥/信任库角色互换、过期证书、错误密码、非 0600 文件、相对或符号链接路径及缺失端口；新增并发 NODE/PROXY 同事件冲突检查确认仅一份事实提交。该轮覆盖协调服务的最终锁顺序修正；其余权威服务/迁移保持上一轮源码，结果分别记录。

此前局部证据见 [T08 mTLS 与协调接口报告](../../management/testing/results/a04-t08-mtls-coordinator-20261012.json)，记录 32 个源码/迁移/测试/费用配置的 SHA-256、两轮验证及未验证项，现作为历史源码快照保留。它明确 `t08AcceptanceComplete=false`：该批节点载荷为合成夹具，不能证明后续实际 LiteLLM 加载器。专属测试容器已回收，既有企业及旧网关验证容器保留；Desktop/client 本批没有改动，未重复其检查。最新费用授权为 **CNY 1.00**，实际新增调用为 0、费用为 CNY 0.00。

本批收尾核对通过 32 个源码哈希、28 个本地文档链接、4 份预算/报告 JSON 和未暂存差异空白检查。既有暂存详细设计末尾空行警告仍保留，未重新暂存、提交或改写原工作。

受控许可及秘密消费初轮 `/private/tmp/dascowork-a04-loader-authority-20261012.log`：**17 项单元、26 项真实 PG/HTTP 全部通过，无跳过**（秘密卷 9、秘密元数据 8、协调 9）。验证受限回调、不可改写字段集合、正常/异常副本清零及取消后拒绝消费；D06 后续加强为在执行器缺配置之前也核对当前许可，最终协调 9 项复验覆盖该改动。

物理加载首轮 `/private/tmp/dascowork-a04-physical-loader-20261012.log` 的 17 项单元通过，实际节点端口查询失败；独立无凭据 HTTP 容器确认 internal 网络未发布端口。改为容器内只读查询后，`/private/tmp/dascowork-a04-physical-loader-retry-20261012.log` 仍有 1 项读回断言失败。完整投影改按规范化摘要比较，避免 Long/Integer 类型差异误拒绝，并固定文件键序。随后 `/private/tmp/dascowork-a04-physical-loader-readback-20261012.log` **17 项单元及 1 项实际节点检查通过，无跳过**，包含实际依赖 1.104.2、完整路由、原容器复用、较高 fence、旧 fence 拒绝及取消。

双副本扩展 `/private/tmp/dascowork-a04-loader-final-20261012.log`：31 项单元及 26 项 PG/mTLS 通过，物理 2 项中 1 项通过、1 项因第二进程未在期限内监听而失败，不能记整轮成功。集合保持隔离，活动指针未提交。补齐固定镜像/依赖、本地价格表及 create/start intent/confirmed 持久日志后，复验最终代码。

最终日志 `/private/tmp/dascowork-a04-loader-durable-20261012.log`：**31 项单元与 13 项真实集成全部通过，无跳过，构建成功**。单元为加密卷 14、制品 7、制品配置 3、证据 4、TLS 配置 3；集成为 mTLS/PG/HTTP 协调 9、实际 LiteLLM/PG 4。实际测试覆盖完整节点与依赖读回、加载器对象重建复用原容器、较高 fence 接续/旧 fence/取消拒绝、双副本之一退出时撤销旧 READY 并拒绝集合推进、实际 create/start 成功但丢回执时按原实例收敛，以及无可见容器的 UNKNOWN 阻止原步骤和另一副本新增动作。故障由专属命令边界脚本注入，不冒充真实 daemon 迟到写入；对象重建不冒充 OS 进程崩溃恢复。

前批局部证据见 [T08 实际节点加载报告](../../management/testing/results/a04-t08-physical-loader-20261012.json)，保存源码哈希、逐轮结果、用例摘要、镜像事实及未验证项。仍为 `t08AcceptanceComplete=false`：物理代理、独立实际节点签名观察、完整工作者崩溃/daemon 未决动作、条件删除与 T09/T10 实际阶段尚需实现及验收。测试使用隔离 internal 网络和合成秘密，未读取用户真实 API Key。最新累计费用授权 **CNY 1.00**，新增付费调用 **0**、费用 **CNY 0.00**；X01 持续预算/预留权威未就绪前不进行付费验收。

本批收尾核对通过 **45 个源码/合同/配置哈希、11 个本地文档链接、5 份预算/报告 JSON** 和未暂存差异空白检查。只读确认本次 LiteLLM、Testcontainers 及 UUID internal 网络均已回收，既有企业和旧网关验证实例保留。暂存详细设计末尾原有空行警告仍在，未改写暂存基线、提交或升级现有环境；Desktop/client 无改动，未重复其检查。

## 本批实际节点观察与持久工作者验证

初轮 `/private/tmp/dascowork-a04-node-observer-http-20261012.log`：10 项单元及 11 项实际 PG/mTLS/HTTP 集成通过，无跳过。随后加入环境观察互斥和同事件并发，`/private/tmp/dascowork-a04-node-observer-final-20261012.log` 的 **31 项单元、15 项实际集成全部通过**（节点 HTTP 2、协调 9、物理加载 4）。该轮早于外部工作者代码，不当作其验证。

`/private/tmp/dascowork-a04-worker-process-recovery-20261012.log`：7 项单元及 2 项实际集成通过，独立 JVM 在签名落盘/D04 前被实际终止，通过测试 classpath 重启后原事件被确认且原容器未重启。打包首轮 `/private/tmp/dascowork-a04-worker-packaged-final-20261012.log` 的 31 项单元通过，集成 11 项中 1 项失败：启动器选中已有部署 JAR，该旧产物不包含新类。保留旧 JAR，增加显式 `--jar` 选择本次构建产物，未覆盖旧部署文件。

最终 `/private/tmp/dascowork-a04-worker-packaged-recovery-20261012.log`：**31 项单元、11 项真实集成全部通过，无跳过，构建成功**。真实启用 D06/D07/D04、主机实际完整读回与独立签名、同事件并发重放、缺结果 UNKNOWN、实际退出撤销旧 READY、签名篡改/身份范围/旧 fence/新 epoch/取消拒绝均通过；工作者在实际 JVM 被终止后从原目录恢复，打包启动器确认原签名事件且 PG 仅新增一次，下一次进程调用创建新观察事件。私有配置/密钥库与 HTTPS 限制通过。物理加载器源码未在后续工作者批次改变，其四项真实回归保留前述成功日志，不重复计入最终这 11 项。

前批局部证据为 [T08 实际节点观察与工作者报告](../../management/testing/results/a04-t08-node-observer-worker-20261012.json)，包含 **50 个当批源码/合同/配置哈希**、分轮结果、实际 JVM 边界与未验证项；前批加载报告已标为历史快照。当前已验证的是外部节点协调阶段的进程终止恢复，主机执行端/观察器崩溃、真实 daemon 未决写入、工作者长期过期/续租丢回执、多副本工作者恢复、物理代理、条件删除与业务发布全链仍未验收，`t08AcceptanceComplete=false`。新增付费调用 **0**，费用 **CNY 0.00**，授权累计上限 **CNY 1.00**；X01 预算权威仍待完成。

本批未暂存差异及启动器 Python 语法检查通过；本次 LiteLLM、Testcontainers 与 UUID internal 网络已回收，既有企业/旧网关实例及旧部署 JAR 保留。原暂存详细设计末尾空行警告仍保留，未重新暂存或提交；Desktop/client 无代码改动，未重复其检查。

### 最新代理完整目标与 V021

此前 D05 在记录代理证据后只凭节点 READY 就会推进 Java 接收集合；空清单或失败的实际代理证据也可能导致登记状态提前。已改为显式传递经独立 PROXY 密钥验证的能力，并同时要求全部当前节点证据与最新已应用代理证据。代理实际清单须精确等于固定全部目标，绑定具体 incarnation、发布包、当前信任指纹、服务租约、fence、epoch 和期限；未登记、已过期或被新失败取代的旧 READY 不允许推进。

初次切换前，真实代理已经接收新目标而 Java 仍登记旧集合，该事实可记为 `applied=true/qualified=false/RECEIVER_SET_MISMATCH`。只有事实中的全部实际目标精确匹配当前固定计划时，才允许 Java 切换；随后 epoch 递增，全部节点和代理必须重新取证才能取得 `ReadyProof`。原事件重放仅返回原审计回执，不恢复当前指针或刷新期限；模型活动仍由后续 T10 CAS 决定。

V021 在状态写入时核验当前 PG 代理事实，提交时确认全部接收成员与固定目标一致，防止只准入部分目标或保留额外旧成员。证据与目标使用固定 ASCII 排序，避免数据库 locale 与 Java 规范顺序不同；部分 SQL 写入失败会连同 epoch/history 一起回滚，后续独立排空事务仍允许摘除成员。迁移仅新增约束，不重置旧元数据或制造部署成功。

首轮 `/private/tmp/dascowork-a04-proxy-target-gate-20261012.log`：4 项签名单元、27 项真实 PG/mTLS 集成通过，无跳过；该轮早于 V021。中间版本 `/private/tmp/dascowork-a04-proxy-target-authority-20261012.log`：31 项单元、45 项集成通过，无跳过；该轮早于最终的完整准入约束、排序与补充回归源码。

前批冻结源码 `/private/tmp/dascowork-a04-proxy-target-authority-final-20261012.log`：**31 项单元、47 项集成全部通过，无跳过，构建成功**；包括 18 项集合、10 项 mTLS 协调、13 项迁移，以及 4 项实际节点加载和 2 项实际执行/观察/工作者恢复。历史证据见 [T08 代理目标权威报告](../../management/testing/results/a04-t08-proxy-target-authority-20261012.json)，包含 52 个当批源码/合同/配置哈希及逐类结果。该批代理载荷仍是合成签名夹具，不能作为实际物理代理查询/切换证据；实际节点与工作者回归使用固定 LiteLLM 镜像、独立 internal 网络和合成秘密。新增付费调用 0、费用 CNY 0.00，累计授权上限 CNY 1.00。

## 本批实际代理与接收阶段工作者

单主机接收 profile 已接入 D08/D09：完整目标从固定 PG 计划和每个所属实际 LiteLLM 节点的完整读回取得，目的地址只由同一受控 Docker 网络查询。代理具体 incarnation 先登记资源引用，原子配置包含固定包/完整目标、当前 fence/epoch 和最早证据/租约期限；镜像、脚本、命令、控制密钥、只读挂载和受控网络均实际核对。主机 PROXY 观察器独立签名且先持久后返回；调用者不能提供就绪标志、目标地址或时钟。控制密钥不会随 HTTP 结果返回。

`/private/tmp/dascowork-a04-physical-proxy-first-20261012.log`：**7 项单元、13 项实际集成全部通过，无跳过，构建成功**。新增用例实际启动两个固定 LiteLLM 节点和接收代理，核对完整接收配置、两副本健康路由、初次 D05 后新 epoch 全部重新取证、原容器不重启、独立 PROXY 密钥匹配及部分配置/节点退出覆盖旧 READY。此轮早于工作者接收阶段扩展，不作为该扩展证据。

工作者配置可选择 `phase=RECEIVING_SET`，在每轮全部当前节点证据后执行 D08→D09→D05；首次准入改变 epoch 后重新观察全部节点和代理。模型 POST 保持 `GATEWAY_ADMISSION_UNAVAILABLE`，健康路由仅用于目标核对；尚不能替代流式/工具推理、预算或正文链验收。代理资源的业务退役/条件删除和引用最终释放仍待接入。

接收阶段首轮回归 `/private/tmp/dascowork-a04-physical-proxy-worker-final-20261012.log`：31 项单元通过，49 项集成中 45 项通过、4 项集合构包用例错误，构建失败。实际代理及两副本工作者的 JVM 恢复用例通过；失败来自新增无秘密代理资源被统一映射依赖检查视为未核实进程。修复仅识别精确 `resourceId=proxy/kind=PROCESS`、无秘密绑定且具有同环境/具体 incarnation 不可变代理登记历史的资源；模型/秘密仍由所属节点固定绑定和引用保留，当前/旧代理本身继续持有 LIVE 引用，未知普通进程不会被当空依赖。补充已登记/轮换代理可构包、不能撤销仍有引用的资源及伪装同名未知进程仍拒绝的真实 PG 回归。

修复定位轮 `/private/tmp/dascowork-a04-proxy-resource-package-recovery-20261012.log`：4 项单元通过，30 项集成中 29 项通过、1 项新构包夹具配置错误；原 18 项集合回归全部通过。新夹具的 NODE 信任环为空，已改为同时提供独立 NODE/PROXY 测试公钥；本轮仍记构建失败，最终结果以修复后完整回归为准。

最终冻结源码 `/private/tmp/dascowork-a04-physical-proxy-recovery-final-20261012.log`：**31 项单元、61 项集成全部通过，无失败、错误或跳过，构建成功**。包括 4 项实际执行/节点及双副本代理/工作者恢复、10 项 mTLS 协调、4 项实际节点加载、12 项构包、18 项集合、13 项迁移。实际工作者在 PROXY 证据落盘/D05 前被终止，重启后原签名事件仅登记一次，初次准入后两个节点及代理在新 epoch 全部重新观察；原容器保持，退出的代理不盲目重启。模型仍未启用或切活动版本。

当批证据见 [T08 实际代理与接收阶段工作者报告](../../management/testing/results/a04-t08-physical-proxy-worker-20261012.json)，保存 **56 个源码/合同/配置哈希**、11 类脱敏 JUnit 用例及四轮成功/失败记录。前批目标权威报告及该批源码现已保留为历史快照。仅本批 UUID 测试容器和 internal 网络已回收，既有部署容器及旧部署 JAR 保持；未读取用户真实 API Key，新增付费调用 **0**、费用 **CNY 0.00**，累计授权上限 **CNY 1.00**。`t08AcceptanceComplete=false`：主机执行端/daemon 未决动作、条件删除/引用最终释放、连续协调、推理/在途链以及 T09–T13/X01–X03 仍需完成；普通桌面/client 未改动，本批未运行其检查。

## 本批具体节点条件删除

V022 追加不可变的资源执行器归属及当前代理的延迟提交约束：首次实际节点/代理加载前登记归属，不能迁移到另一执行器；当前代理必须保持具体 PROCESS/PRESENT、无秘密绑定及至少一条固定 CANDIDATE 引用，其他 SQL writer 不能释放或替换成未登记实例。升级遇到未登记既有代理时整项回滚，保留旧数据并要求先核对，不自动生成归属或就绪事实。

D10 `/resources/actions/delete` 已接专用 mTLS。主机环境同一文件/进程互斥内核对不可变包及注册、执行器归属、实际完整容器 ID/标签/image/config/env/mount/network，先解决全部同环境 create/start 未决动作，再提交 PG EXECUTING 占用。当前 profile 只移除已停止的精确容器 ID，不 stop/kill/force；运行中的进程保留，RESERVED 仍可被新引用接管。删除意图含原 claim/fence 并先持久；原删除已开始或回执未知时不能盲重发。真实 ID 缺失和无未决创建的事实先落盘，按文件身份及权限核对后删除已消费的 `secrets.env` 和 `master.key`、同步目录，再同事务确认删除、释放该物理实例的秘密引用并移除 DRAINING 成员。UNKNOWN 保留材料和引用；身份、配置及证据文件保留供核对。旧代理退役与实际业务排空仍未实现。

首轮 `/private/tmp/dascowork-a04-conditional-deletion-first-20261012.log` 因新增测试辅助方法漏声明受检异常而在 testCompile 失败，未执行新增集成验收；已修正。定位轮 `/private/tmp/dascowork-a04-conditional-deletion-recovery-20261012.log`：4 项单元通过，46 项真实集成中 45 项通过；一项测试期待 UNAVAILABLE 而既有执行端实际返回 UNKNOWN，已修正预期。该轮包括 5 项实际 HTTP、7 项物理加载、19 项集合、15 项迁移，早于新增回执丢失/排队接管和材料清理用例，不能证明后者。

完整回归 `/private/tmp/dascowork-a04-conditional-deletion-final-20261012.log`：31 项单元通过，88 项真实集成出现 6 项失败、7 项错误，构建失败。新增 EXECUTOR_BOUND 审计事件未在既有事件枚举内，归属事务回滚导致实际加载失败；已去掉这条不必要的事件写入，归属登记仍由带创建时间的不可变表保留。

最终修复后冻结回归 `/private/tmp/dascowork-a04-conditional-deletion-repaired-final-20261012.log` 于 2026-10-12 17:28:55 +08:00 完成：**31 项单元、88 项集成全部通过，无失败、错误或跳过，构建成功**。集成包括资源权威 17 项、构包 12 项、集合 19 项、协调 10 项、实际节点 9 项、实际 mTLS HTTP 5 项、迁移 16 项。物理/HTTP 用例执行真实 Docker rm，覆盖运行节点保留、执行器归属、未决创建阻止缺失证明、目录变化、排队复用接管、真实删除成功后丢回执、原意图在高 fence 下核对、同逻辑节点新 incarnation 保留，以及同 step 重传。集合/协调中的状态用例使用合成签名事实配合真实 PG，不能当成物理进程或业务在途证据；物理及 HTTP 用例另从实际进程取证。测试先停止节点并结清夹具引用，是本批条件删除的前置条件，尚未证明 T11 真实业务排空。

当前证据见 [T08 具体节点条件删除报告](../../management/testing/results/a04-t08-conditional-deletion-20261012.json)，保存 **61 个源码/合同/配置哈希**、46 个冻结代码哈希、12 类脱敏 JUnit 用例及四轮成功/失败记录。已核对本轮测试容器及 internal 网络回收，既有部署容器未升级，旧部署 JAR SHA-256 仍为 `4fb891895831245c6e14bbfa223a05578048c7a9c0cf49c661ec17df6a8fb25a`。未读取用户真实 API Key，新增付费调用 **0**、费用 **CNY 0.00**，累计授权上限 **CNY 1.00**；累计预算预留尚未实现，真实模型调用仍关闭。`t08AcceptanceComplete=false`，剩余项见下方；普通桌面/client 未改动，本批未运行其检查。

## 旧方案下一步（历史计划，已被替代）

1. 主机执行端 create/start 回执边界的真实 JVM 终止与原实例恢复已通过本轮验证；继续补齐观察器崩溃、真实 daemon 内部未决写入及工作者续租失败/长期过期，将 T09/T10 的真实操作阶段和资格/当前授权检查接入发布处理器。CLI 尚未转发的迟到命令不作为 daemon 已受理未决证据。
2. 具体已停止节点 D10 的真实条件删除验证已通过；继续补齐旧代理业务退役、请求/代次/UNKNOWN 排空后释放及清理接管。当前代理 PG 保护已实现；受控代理还需接入 X01 的准入、预算和正文链后核对推理/在途排空。测试 teardown 不能当业务删除验收，这些齐备后再判断 T08 完成条件。
3. 按依赖推进 X01/X02、T09/T12 检查部分，再推进 T10/T11/T12 发布恢复、X03 和 T13。[X01 账本/正文基础](litellm-x01-implementation-record.md)已开始，月预算/字节事务与相关回归通过；当前不授准入或 dispatch，持续累计预算/预留权威就绪前不发起真实付费调用。生产部署与现有实例升级仍需另行授权。

## 2026-10-14：T08 实际宿主执行端崩溃恢复（当前范围已验证）

新增仅测试用的子 JVM，运行生产 DockerPackageLoader、真实 PG 权威及 Docker。实际 create/start 已成功但 CLI 回执被扣留时终止宿主 JVM；较高 fence 从原容器收敛，原 start 时间保持，实际动作各只有一次。另一场景在 CLI 尚未转发 create 时终止宿主，等待真实 PG 时钟使租约过期；原未决意图拒绝缺失证明和另一副本新增动作，保留资源及引用，迟到的原 CLI 实际创建后按原 ID 收敛。该场景不证明 daemon 内部已受理但未决的写入。

当前冻结代码定向验证 4 项单元、3 项真实集成通过；随后完整相关回归 10 项单元、17 项真实集成全部通过，无失败、错误或跳过，保留原九项物理加载断言。14 个当批测试容器及两类测试网络均已确认无遗留。仅两份 Java 测试源码新增/修改，生产源码、当前构建 JAR 和旧部署 JAR 哈希未变，测试子 JVM 类不进入生产 JAR。报告见 [T08 宿主执行端崩溃恢复](../../management/testing/results/a04-t08-host-executor-crash-20261014.json)。

完整 T08 仍未验收：观察器崩溃、daemon 内部未决写入、工作者续租/长期过期、旧代理业务退役、实际在途排空及最终引用释放仍待补齐。内部测试证书不代替独立可信运行资格；该来源仍暂无，原 native 创建前的可信 bootstrap、采用与一次性 dispatch 及 T09–T13/X01–X03 全链仍未完成。累计付费调用 0、费用 CNY 0.00、原上限 CNY 1.00 不重置；完整在线费用上界尚未合格，本轮未读取 Provider 配置。未升级部署、未暂存或提交，Goal 保持 active。

## 2026-10-14：T08 历史旧代理条件删除（当前范围已验证）

D10 现支持有不可变历史登记及执行器归属的非当前、无模型秘密绑定代理。授权和副作用前重验当前租约、原资源与非当前身份；全部 LIVE/UNKNOWN 引用须由所属权威另行结清，删除入口不自动释放候选引用。当前代理继续受 V022 PG 约束保护。主机沿用同环境互斥与 create/start 未决核对，核对精确原 containerId、固定脚本/image/env/mount/network 后仅删除已停止的容器，不 stop/kill/force。原删除意图和缺失事实持久化后才清理该代理控制材料并确认资源；回执未知时保留材料和原步骤，较高 fence 只核对原 ID。节点删除行为保留。

首轮 4 项单元、2 项真实集成中 1 项失败，修复新增用例对 Spring 延迟提交异常的错误预期；第二轮 4 项单元、1 项集成失败，修复新增用例对现有执行器冲突错误码的错误预期，补充原容器仍已停止的断言。第三轮完整相关回归的 HTTP 套件发现跨用例 PG reset 与宿主目录不一致：前一用例已将宿主 fence 提高，后一用例重置 PG 却复用该目录，生产按较低 fence 正确拒绝。修复只同步重置测试所属目录，并先确认无所属容器残留，用例内 fence 及生产规则不改。三轮失败日志/XML/冻结源码保留；随后第四轮全部 7 项 HTTP 用例通过。最终当前代码相关验证为 10 项单元、55 项真实集成无失败、错误或跳过：单元、物理加载、资源权威及接收集合取本轮第三轮的通过结果，HTTP 取第四轮完整复跑；对应未修改代码哈希重新核对，不以第三轮失败构建冒充通过。实际旧代理 rm、回执丢失/原步骤高 fence 恢复、当前代理保护、UNKNOWN 引用阻断、错误执行器、未登记历史和脚本篡改拒绝、运行中替代代理保留均已核对。证据见 [T08 历史旧代理条件删除报告](../../management/testing/results/a04-t08-retired-proxy-delete-20261014.json)。

候选引用由明确标注的内部夹具结清，停止旧代理也是本轮物理删除前置条件；这不证明 T11 真实请求/代次/UNKNOWN 业务排空或旧代理完整退役。测试资源逐项确认已回收，旧部署 JAR 未改，未升级部署、未暂存或提交；Desktop/client 无代码改动，本轮未重复其检查。独立可信资格仍暂无，原 native bootstrap/采用、一次性 dispatch、诊断/激活/恢复/页面及 T08–T13/X01–X03 全链仍未完成。新增付费调用 0，累计 0、CNY 0.00，原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格，Goal 保持 active。

## 原生方案后续实施

先验证固定无 license 的 LiteLLM DB model/credential API、回执丢失核对及实际加载，再接 T10 业务提交、T11 原生资源退役；不新增模型配置包/容器协议。旧待确认 operation 保留原身份/协议，迁移后才逐项收敛，历史 readiness 失败仍保留。实际未决项与新验收条件见 [实施计划](litellm-a04-implementation-plan.md)。

# 管理端自动化测试

测试由 JUnit 5、Maven Surefire/Failsafe、Testcontainers 和 Playwright Test 管理。`verification/` 保存验收说明及 PRD I02 取证兼容入口；`scripts/` 继续负责部署、迁移、导出和管理员恢复操作。

2026-10-14 LiteLLM 接入目标已调整为开源原生模型/凭据、费用与预算，见 [ADR](../../docs/adr/2026-10-14-litellm-oss-native-capabilities.md)、[新任务顺序](../../docs/specs/litellm-a04-implementation-plan.md)和 [合同夹具](../../docs/specs/litellm-a04-t01-contract-checklist.md#7-验收夹具和交付核对)。下方现有测试命令与批次结果保留原实现含义，旧 Java 账本/秘密卷/配置包通过不能代替新原生方案验收。新证据必须覆盖无 Enterprise license 的固定镜像、真实 DB/Redis/API、预算/费用故障与当前真实 Electron/app-server；产品差异逐项记录。仅本次文档更新不运行应用测试、不调用 Provider，不重置累计 CNY 1.00 上限。

## 运行

准备 Java 21、Node.js 22、pnpm 10.34.5、Python 3 和正在运行的 Docker。Python 只提供恢复 CLI 的 PTY 终端传输，不执行断言或生成报告。

以下命令均从仓库根目录执行：

```sh
# 单元测试、真实 PostgreSQL/Redis 集成测试，并生成验收所用 JAR
(cd management/backend && ./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify)

# 使用项目锁文件安装框架和依赖
(cd management/frontend && pnpm install --frozen-lockfile)
(cd management/frontend && pnpm lint && pnpm test:typecheck && pnpm exec oxlint tests playwright.config.ts)
(cd management/frontend && pnpm test:unit)
(cd management/frontend && pnpm build:prod && pnpm exec playwright install chromium)

# 真实接口、恢复终端及 Chromium 页面用例
(cd management/frontend && pnpm test)
```

只运行单元测试：

```sh
(cd management/backend && ./mvnw -B -ntp -Pdev,gen -pl ruoyi-admin -am test)
```

单独执行验收层或某个用例：

```sh
(cd management/frontend && pnpm test:api)
(cd management/frontend && pnpm test:e2e)
(cd management/frontend && pnpm exec playwright test --project=api import-fixtures.spec.ts)
(cd management/frontend && pnpm exec playwright test --project=chromium --grep '版本过期')
```

验收仍需要已构建的 JAR 和 `frontend/dist/`。`gen` 必须显式启用：Maven 启用同级 `integration-tests` profile 后，原 `activeByDefault` 的代码生成模块不会自动启用。

## 用例与环境

| 层级 | 位置 | 验证内容 |
| --- | --- | --- |
| 单元 | `backend/ruoyi-admin/src/test/java/` 下 `*Test` | 密码及账号规则、独立范围、导航门禁、导入校验、缓存和事务回调；隔离的 Mockito 依赖 |
| 前端单元 | `frontend/tests/unit/` | 生产请求客户端的会话代次、白名单错误详情和 200/202，以及生产轮询器的隐藏暂停、网络退避、失权停止和迟到响应；无需 Docker 或浏览器 |
| 企业集成 | `EnterpriseContractIT` | 真实 HTTP、V001–V032 迁移、逐行事务、并发初始化、并发最后管理员保护、Redis 会话撤销与 A04 草稿/授权/凭据接口；凭据受理到 worker 完成、实际应用日志/PG/响应脱敏，以及真实 Web 会话撤销后的显式恢复 |
| Desktop 会话与迁移 | `EnterpriseContractIT`、`DesktopSessionMigrationIT` | 独立真实 Desktop issuer、固定 audience/路由、临时凭据消费后保留 Desktop、当前版本/退出撤销、硬期限、token 指纹与 PG 提交故障；固定 V028→V029 原 Web 历史/checksum 保留、无自动 Desktop 授权、重复升级及晚期 DDL 整体回滚。会话原语不代表任务、Key 或 dispatch 已接入 |
| 实例持有证明 | `execution/ExecutionProofTest`、`ExecutionInstanceMigrationIT`、`EnterpriseContractIT`、Main 定向单元及真实企业 Electron 用例 | Ed25519 签名、防重放、原来源/期限、并发消费、提交故障回滚、实际等待 60 秒到期；V029→V030 保留原会话、重复升级和晚期 DDL 整体回滚。Main→真实 Java 登记及重启新进程密钥联调已通过，见 [验收报告](results/x03-execution-instance-proof-20261013.json)，不以单元测试替代。证明固定不授予运行资格，见 [协议](../../docs/specs/litellm-execution-proof-v1.md) |
| Main 企业会话 | `desktop-app/src/main/enterprise/`、preload/Renderer 定向单元及 `enterprise-auth.e2e.ts` | Main 私有加密、原来源恢复、用途与取消、待确认退出和入口白名单；真实 Electron safeStorage、Java/PG/Redis 登录/改密/重启/失权/取消/退出，以及同目录竞争进程退出、实际拒写＋远端退出故障＋SIGKILL 后禁止旧会话复用。使用 `npm --prefix desktop-app run test:e2e:enterprise-auth`，需已构建的管理端测试 JAR、Docker 和实际系统安全存储，通用合成 E2E 不运行此项；见 [原 Main 会话报告](results/x03-main-private-session-20261013.json)和 [崩溃恢复报告](results/x03-main-session-crash-20261013.json)。不代表受管模型链已完成；实例持有证明另见 [最新报告](results/x03-execution-instance-proof-20261013.json) |
| Desktop 当前主体目录 | `EnterpriseContractIT`、Main/preload/Renderer 定向单元与 `enterprise-catalog.e2e.ts` | 固定只读目录、当前来源提交核对、脱敏、无自动选择、过期选择重选和退出丢弃迟到响应。实际命令从 desktop-app 目录执行 `DASWORK_ENTERPRISE_CATALOG_REAL_E2E=1 npx playwright test tests/e2e/enterprise-catalog.e2e.ts --workers=1`；需当前测试 JAR、Docker、已构建桌面与实际系统 safeStorage，通用合成 E2E 排除此项。见 [阶段报告](results/x03-desktop-model-catalog-20261013.json)；活动合格模型正向投影、原生采用和受管推理仍未验收 |
| Desktop 原生任务归属 | `enterprise-native-task.e2e.ts` | 当前真实 Electron、安全存储、Java/PG/Redis 与锁定 native binary。从 desktop-app 目录执行 `DASWORK_ENTERPRISE_NATIVE_TASK_REAL_E2E=1 DASWORK_E2E_NATIVE_CODEX_BIN=/absolute/pinned/codex npx playwright test tests/e2e/enterprise-native-task.e2e.ts --workers=1`；Docker 不在 PATH 时另传 DASWORK_E2E_DOCKER_BIN。校验 binary 摘要、永久 owner、同操作查回/外来隔离/迟到回执；零 turn 原生重启恢复仍为 UNAVAILABLE。见 [原归属报告](results/x03-native-thread-owner-20261013.json)和 [V032 接续报告](results/x01-resource-dependency-20261013.json) |
| 根部门迁移集成 | `EnterpriseRootMigrationIT` | 真实迁移器、旧库补齐、归属和授权保留、重复执行、错误回滚及数据库根部门保护 |
| 命令及摘要集成 | `EnterpriseCommandIT`、`EnterpriseCommandMigrationIT` | 跨连接/实例去重、claim 继承、轮换/缺历史密钥、历史登记、V007→V008 原值保留与失败恢复；根部门测试继续固定其 V007 目标 |
| A04 操作/预览集成 | `integration/AiOperationIT` | 真实 PG 受理/outbox/回执/审计同事务；租约过期核对、迟到提交拒绝、取消竞态、清理失败保留生效结果；局部外部传输夹具不等于领域驱动已交付 |
| A04 恢复授权迁移 | `integration/AiRecoveryMigrationIT` | 固定 V012→V013 的真实 runner；原用户/命令/操作/会话/checksum 保留、重复执行、失败 DDL 整体回滚及恢复 |
| A04 配置草稿集成 | `model/AiCatalogIT` | 真实 PG 草稿去重、固定配置引用、完整新快照、预览失效、价格精度/来源/归属、不可变历史、权限变化和故障回滚；不调用真实 Provider |
| A04 草稿迁移集成 | `model/AiCatalogMigrationIT` | 固定 V009→V010 的真实 runner、原用户/命令/摘要/checksum 保留、重复执行、失败文件整体回滚及恢复 |
| 持久秘密单元 | `credential/EncryptedVolumeSecretStoreTest`、`SecretFingerprintTest` | 真实文件/AEAD、独立历史密钥、固定规范化向量、JVM 强制终止及多 JVM 并发、字段保留/销毁、备份及本地/PG tombstone 合并；不使用生产秘密 |
| 持久秘密元数据集成 | `credential/CredentialMetadataIT`、`AiSecretMigrationIT` | 真实 PG 与加密文件、暂存后 PG 回滚、无明文元数据、引用/销毁互斥、UNKNOWN 和仅 claim 保护、丢销毁回执核对、固定 V011→V012 升级恢复 |
| 持久秘密领域集成 | `credential/ProviderCredentialIT` | 真实加密卷和 PG，P05/P08/P09 受理、固定版本确认、并发同号回执、仅暂存/仅占用恢复、两层密钥独立/同时轮换、缺历史密钥无新暂存、空输入保持、事务回滚、未决操作冲突、取消清理和销毁丢回执、新管理员恢复/重启及提交前撤销；仅活会话传输使用夹具，PG 授权仍真实 |
| 凭据卷维护集成 | `credential/SecretVolumeIT`、`AiSecretVolumeMigrationIT` | 真实 PG 与加密文件：卷/身份标记丢失、旧备份缺版本不开放、PG tombstone 防复活、另一 writer 及直写 PG 阻断、维护完成/归属不可绕过、审计失败回滚和备份 ID 查回、V013→V014 重复升级与整体失败回滚 |
| 凭据孤儿核对集成 | `credential/SecretOrphanIT`、`AiSecretOrphanMigrationIT` | 真实 PG/认证加密文件：材料孤儿及未受理元数据、版本槽冲突、公共占用/已受理/UNKNOWN 保护、双向受理竞态、审计回滚、销毁回执丢失和旧备份原编号恢复；V014→V015 保留原数据/checksum，失败整体回滚后重试 |
| 凭据卷 CLI | `EnterpriseSecretCliTest`、`frontend/tests/api/secret-maintenance.spec.ts` | 严格参数隔离；真实 HTTP 凭据与另一 root + PTY 进程停写/备份、丢卷/重启/恢复、原回执、OS 审计与无监听端口；容器身份验证不代替生产宿主 sudo 验收 |
| 两层 HTTP 轮换 | `frontend/tests/api/credential-rotation.spec.ts` | 已受理、仅公共占用、暂存后回滚的外层/内层/两层分别轮换，历史密钥缺失拒绝、并发原编号恢复、固定秘密引用/元数据/操作不变 |
| 命令恢复补证 | `frontend/tests/api/command-backup.spec.ts`、`frontend/tests/e2e/ai-command-recovery.spec.ts` | 真实 pg_dump/pg_restore 原值恢复；提交前强制终止 Java、PG 不可用时页面保持待确认，恢复后先查回再显式原编号重试 |
| 宿主启动接线 | `frontend/tests/api/host-startup.spec.ts` | 使用合成 0600 配置、真实 Java 21 启动器和隔离 PG/Redis，验证独立命令/秘密密钥、实际加密凭据、原回执及应用日志无材料；不读取部署私密配置 |
| A04 配置页面 | `frontend/tests/e2e/ai-models.spec.ts` | 三页签真实读写、版本和价格精度、单层放弃确认、KEEP/独立删除、202 及丢回执、冲突、权限、导航清除、分页筛选和窄屏键盘；账号读取明确拒绝后，后续 503 不重新开放页面 |
| 普通模板集成 | `TemplateContractIT` | 原初始化 SQL、用户/部门/角色/菜单 CRUD、原数据范围、真实 SSE 通知、退出撤销 |
| API 验收 | `frontend/tests/api/` | 组织、人员、原模块、导入、认证、代理限流及恢复 CLI；通过实际 Nginx/后端调用并核对数据库 |
| 页面验收 | `frontend/tests/e2e/` | 企业名称初始化和根部门保护、唯一用户入口、原菜单与工具栏、只读范围、详情返回、旧路径 404、窄窗口和编辑冲突 |

JUnit 单元测试默认执行，不再靠临时 `-Dmaven.test.skip=false` 开启。Failsafe 在 `integration-tests` profile 中执行带 `integration` 标签的 `*IT`；各类使用独立 JVM，避免上游静态 Spring bean 缓存跨模式串用。Docker 不可用时集成测试失败，不将其算成通过。

T08 的 `deployment/DeploymentPhysicalLoaderIT` 另外运行实际固定 LiteLLM 1.104.2 镜像，OCI 摘要为 `ghcr.io/berriai/litellm@sha256:3d88bd757134a00e8c00237b85a021ab1f6d54abb9c1df750f411dbe7256a500`。Docker CLI 从 PATH 查找，可用 JVM 属性 `deployment.test.docker` 指定受控路径；需要 Java 21、OpenSSL 和 Docker。测试生成独立加密卷、签名制品、mTLS 身份及带 UUID 标签的 internal 网络，实际完整读回、实例复用、较高 fence 接续、取消、双副本失效和命令回执丢失均在该范围核对；合成 Provider 凭据不来自开发或生产环境，也不进行模型推理调用。失败时只输出脱敏投影；清理仅按本次执行器 UUID 验证并删除所属容器/网络。该测试不能替代物理代理、真实进程崩溃/daemon 未决写入、条件删除或后续在线资格验收，连续证据见 [T08 实施记录](../../docs/specs/litellm-a04-t08-implementation-record.md)。

`deployment/DeploymentExecutionHttpIT` 使用相同实际镜像以及独立 PG/Redis/Jetty mTLS，启用主机加载器、NODE/PROXY 观察器，验证 D06→D07→D04 和 D08→D09→D05。观察器从实际容器只读取证，不签发调用方自报的事实；验证固定私钥权限/独立公钥匹配、同事件持久重放、原期限、取消/旧 fence/epoch 拒绝，以及节点退出或部分配置后的新 UNKNOWN 覆盖旧 READY。双副本接收 profile 从所属容器取得固定目标，实际状态和两副本健康路由均核对；初次准入改变 epoch 后全部重新取证，原容器不重启。独立 JVM 工作者分别在 NODE/PROXY 签名落盘、D04/D05 之前被实际终止，再以原目录启动并核对原事件确认；该协调工作者边界不能替代主机执行端崩溃、daemon 未决动作、条件删除或业务活动 CAS。固定代理的模型 POST 在 X01 准入/预算/正文链就绪前拒绝，健康路由不证明真实推理。Docker CLI 约定与上述测试相同，私钥/凭据均为临时合成数据；不进行模型调用。

主机接收能力与节点加载器共用 `enterprise.ai.deployment.executor.*` 受控配置。PROXY 观察器另需显式启用 `enterprise.ai.deployment.proxy-observer.enabled=true`，配置独立 `root`（0700）、`key-id` 及 `key-file`（规范化 0600 PKCS8 DER），其公钥必须在 `proxy-verification-keys` 中且与 PG 固定代理身份匹配。外部工作者私有配置可使用 `phase="RECEIVING_SET"` 执行节点和代理接收阶段；省略该字段保留 `NODES` 节点阶段行为。两个状态都只表示当次证据，后续需继续续租和刷新，不能替代 T10 的业务发布资格/CAS。测试使用显式 `--jar` 指向本次构建产物，保留已有部署 JAR。

`deployment/ServingSetIT` 和 `deployment/DeploymentCoordinatorIT` 使用真实 PG/签名及 mTLS，但代理查询载荷仍为合成夹具。D05 同时要求最新代理实际完整目标和全部节点当前证据；空/部分/错误 incarnation、错误包/代理身份/epoch、失败、过期和旧 READY 重放均不能推进。V021 在 SQL 状态写入时重复约束，防止其他写入路径只凭节点 READY 推进；`AiDeploymentResourceMigrationIT` 验证逐项升级至 V022、重复升级及失败文件整体回滚。V022 固定执行器归属并阻止当前代理失去资源保护；缺少既有代理登记时升级拒绝，保持原数据。此范围证明接收集合权威，不替代真实物理代理查询/切换。

D10 `/resources/actions/delete` 在相同专用 mTLS 入口执行。`DeploymentPhysicalLoaderIT` 与 `DeploymentExecutionHttpIT` 核对真实已停止 LiteLLM 容器的业务删除、完整 ID 缺失后释放秘密及节点容量、原步骤重复/新 fence、错误主机、目录变化、未决 create/start 和真实 rm 回执丢失恢复。测试中的 stop 仅准备已停止前置状态；业务删除本身不 stop/kill/force，运行中资源保持。当前/旧代理退役、请求/代次/UNKNOWN 的真实业务排空及清理接管仍待 T11/X01 接入，不能由测试 teardown 或上述节点删除范围替代。

X01 的 `gateway/GatewayAccountingIT` 使用独立真实 PostgreSQL 验证共用 task/generation/binding/request/attempt 的账本和字节保存原语：并发 1 元月预算、整月可选层回填、UNKNOWN、迟到结算、重复/冲突、冻结范围、跨月缺配置、容量、UTF-8 分片与 SQL 明细/汇总约束；新增累计 1 元并发、跨月/对象重建、历史回填、授权重放/不可重置、UNKNOWN/结算投影及 SQL 防遗漏/超精度验证。`GatewayAccountingMigrationIT` 验证 V022→V023；`GatewayAcceptanceMigrationIT` 验证 V024→V025 的无损金额转换、超精度旧金额拒绝、晚期 DDL 冲突整体回滚及重复升级。`GatewayPricingTest` 验证 PRICE_V1 精确求和与舍入、完整 token 边界、缓存/推理子集、严格用量字段、未来/不完整价格拒绝。元数据/费用由显式可信夹具准备，未完成正式价格/用量拥有者、一次性 dispatch 或 ASGI 保存后交付，不是完整 X01 验收。入口保持关闭，详见 [X01 实施记录](../../docs/specs/litellm-x01-implementation-record.md)。

V032 的已知映射资源保护由 `DeploymentPackageIT` 的真实 PG/加密卷用例与 `GatewayResourceMigrationIT` 的 V031 固定升级覆盖：同事务 generation/request/attempt 引用、新物理实例继承 UNKNOWN、保留执行终态、费用/执行分别收敛、清理占用接管/执行拒绝、审计失败整体回滚、裸 SQL 防遗漏/提前释放/降级，以及升级缺 owner 拒绝和晚期 DDL 回滚。显式测试代次/执行/费用数据不代表原生权威停止或真实 Provider 已验收；原接收代理及完整业务退役仍待接入，见 [资源阶段报告](results/x01-resource-dependency-20261013.json)。

内部 C/R 快照由 `DeploymentPackageIT` 的 6 项新增来源/并发用例和 `GatewayAccountingIT` 的 8 项新增检查关联/账本/正文用例覆盖，使用实际 PG 和原生产约束。最终 28 项资源、30 项账本、19 项真实 HTTP 和 15 项相关单元均通过；不将原检查数据夹具当作真实执行器资格，未知 check 或缺 SERVICE/DIAGNOSTIC binding 返回不可核对。此轮不改 Desktop 生产代码，未重复 Electron/native 验收；C/R 完整采用和真正模型链仍待接入。首轮失败及最终源码、JAR、容器清理见 [内部快照端口报告](results/x01-dependency-snapshot-ports-20261013.json)。

V026 的 `GatewayProviderUsageTest` 验证 DeepSeek JSON/SSE 终态、原 response id/model、唯一最终用量、Responses 递增序号及严格 UTF-8/JSON；`GatewayPricedAccountingIT` 用真实 PG 验证原价格冻结、新价不追改、证据不可改写、SQL 终态摘要核对、UNKNOWN 与永久模型暂停。`GatewayPricingMigrationIT` 使用实际 V025→V026 迁移，保留旧 REVIEW_REQUIRED/占用/checksum，不补历史用量；晚期 DDL 冲突整体回滚后重试。`GatewayServiceHttpIT` 使用真实 mTLS/PG/Redis 验证 XAPI04 所属终态引用、并发重放、原服务撤销、严格 8 KiB 信封、提交故障无确认及超界暂停。响应和准入/派发状态由明确合成夹具准备，不代表实际 Provider、原生链、取消收费或最终账单验收。

V027 的 `GatewayBindingLeaseIT` 验证 PG 时钟 300 秒、原归属和期限重放、CAS 单赢家、停用/过期/撤销拒绝、SQL 防换主体/延长/倒填及事件不可缺失；`GatewayBindingLeaseMigrationIT` 验证 V026→V027 历史保留和晚期失败整份回滚，包括恢复原共同锁函数。测试绑定由显式合成夹具准备，不证明真实会话、执行实例、当前权限或运行资格。

`gateway/LiteLlmNativeKeyIT` 使用固定 1.104.2 镜像、独立 PG 和实际 HTTPS，全部发布端口仅绑定 127.0.0.1。只执行原生 Key 管理，不调用 Provider 或模型。验证有限模型/端点、无管理权限、精确 alias/哈希删除、错误证书 pin、实际 create 后响应丢失不重试、重定向拒绝；真实等待原五分钟期限，核验原生认证失效及 PG 租约不可复活。慢速 HTTPS 响应持续逐字节发送，验证管理请求绝对期限，不重置每次读取超时或重发 create。TLS 启动选项为镜像实际支持的 `--ssl_keyfile_path` / `--ssl_certfile_path`。临时密钥仅供测试；适配器不等同于持久签发意图、Main 采用或加密可靠交付。每次运行以实施记录和终态报告为准，容器启动失败不计作上述用例执行。

V028 的 `gateway/GatewayNativeCredentialIT` 使用独立真实 PG、隔离加密 Redis 和同一固定 LiteLLM HTTPS。验证持久原签发意图、PENDING 准备阶段、单次发送机会、密文与并发一次性消费、错误领取者/AAD/摘要拒绝、实际 create/delete 成功后响应丢失核对、Redis 丢失、发送/激活/领取确认提交故障和领取响应丢失；真实等待原交付窗口到期，并核实重建 Java 对象后未知且原生查无仍不能重发。原生 Key 操作真实执行，故障代理仅在指定边界丢弃请求或响应，模型入口不调用。`GatewayNativeCredentialMigrationIT` 验证 V027→V028 原 checksum/binding 保留、无自动凭据，以及晚期 DDL 冲突整体回滚并恢复原 lease guard 后重试。任务/会话/执行实例仍来自明确合成夹具；这些测试不证明真实人或实例认证、Main 采用、运行资格或 dispatch。

`gateway/GatewayServiceHttpIT` 使用独立真实 PG/Redis、Spring/Jetty 及短期 CA/证书，验证独立网关与部署 connector 的物理隔离、证书 pin、撤销后的旧连接/Principal 拒绝、其他合法网关拒绝、XAPI03 的字节确认/重传/并发/回滚/长度限制，以及 XAPI06 仅返回所属请求水位且无重发许可。复用 `DeploymentTestTls` 的证书夹具，各身份使用不同 leaf pin；所有业务/task/费用和 DISPATCHED 前置状态仍由显式可信夹具准备，不证明真实准入、计价或一次性发送。`GatewayServiceMigrationIT` 验证真实 V023→V024、未登记旧请求保留、新未知网关写入拒绝、晚期 DDL 冲突整份回滚及重复迁移；不自动授权历史 gatewayId。代理模型入口继续关闭，测试不读取用户 `.env.local`，不产生 Provider 费用。

网关 HTTP 夹具显式要求累计验收策略，以真实 Spring 启动 runner 验证宿主身份/额度登记、同配置重放保留历史及缺少必需配置拒绝；金额仍为合成夹具，不据此声明已接实际收费出口。

Playwright worker fixture 为每次运行生成独立 Compose 项目、随机本机端口和测试专用凭据。PostgreSQL、两套 Redis 和独立 Provider 凭据卷均由框架创建；加密/指纹/命令密钥独立随机生成。业务测试前重置这些专属服务；Compose 显式使用空环境文件，不读取开发/生产 `.env`，不使用固定 8003 端口或 `/private/tmp` 登录交接文件。测试退出时删除容器、数据卷和临时镜像，额外的全局 teardown 按本次运行标签清理中断 worker 的资源。

后端重建后在原 frontend 容器内重载 Nginx 上游地址，保持浏览器随机端口不变。PG 中断用例恢复原数据库和连接，不额外重建 Java；浏览器真实 503 或客户端连接超时均属于待确认。全局 teardown 复用夹具完整的 Compose 解析配置，仅按本次标签清理中断 worker 遗留的项目，不启动服务。宿主启动用例另外暴露隔离服务随机端口，只终止自己启动的 Java PID，并删除自己生成的临时配置和凭据目录；目录解析为真实绝对路径，保留拒绝符号链接的生产边界。

XLSX 用例通过 ExcelJS 创建真实文件，同时直接读取 `docs/product/v1.0/validation/fixtures/` 的五份产品输入。失败行审计通过专属 PostgreSQL trigger 注入故障，并在 `finally` 中清理。恢复 CLI 在同一测试网络的临时容器中以 root + PTY 运行，使用只读 JAR 和 tmpfs；验证容器内身份，不代表生产宿主机 sudo 验收。

`command-rotation.spec.ts` 在专属部署中制造部分行已提交而后续 claim 的验证密钥缺失，停止原 writer，分发历史/新密钥并轮换 JWT 后用原编号恢复；断言公共 claim 元数据不变、已提交行不重复、缺历史密钥仍可查授权回执。所有摘要密钥仅由夹具随机生成，与 JWT/交付密钥独立；测试日志错误和恢复终端传输同步脱敏。

## 报告与 CI

M1 最新结果和构建摘要见 [交付记录](../releases/enterprise-ai-m1-20261012.json)：126 项单元通过（另有 1 项原有跳过）、122 项真实集成、24 项前端单元，以及分批去重后的 65 项 API/浏览器用例。中途失败和定向复验分别记录；CI 配置已覆盖 Java 21 宿主用例，但远程任务尚未执行。

T05 的 `ModelGrantIT` 在真实 PostgreSQL 上验证授权交集/拒绝、保留失效配置、恢复影响、默认清除、命令/版本并发、审计回滚和停用意图对旧租约的阻断。正向权限使用隔离的本地活动绑定和测试资格端口，仅验证业务计算，不代表 T10/网关准入已经通过；生产仍无资格放行。`AiGrantMigrationIT` 固定 V010→V011，核对旧数据/checksum 原值、重复执行及失败文件整体回滚后恢复。现有 HTTP/导入用例同时核对组织控制版本与事件，控制事件保持真实的 `PENDING`。

- 后端：`backend/**/target/surefire-reports/`、`backend/ruoyi-admin/target/failsafe-reports/`，含标准 JUnit XML。
- 验收：`frontend/playwright-report/index.html`、`frontend/test-results/playwright.xml`。运行 `pnpm exec playwright show-report` 查看 HTML。
- 登录及一次性凭据只在夹具内存中使用。关闭 trace、录像和自动截图，仅为只读详情、密码已遮蔽的隔离初始化表单及普通部门页面显式附加截图；断言失败不打印认证响应或完整终端输出。
- [GitHub Actions](../../.github/workflows/management-tests.yml) 对管理端变更执行后端验证、前端检查与构建、全部验收并上传报告。验收下载后端任务实际测试过的 JAR。

上游 `DemoUnitTest` 中明确 `@Disabled` 的演示用例仍跳过，`TagUnitTest` 的 `exclude` 演示标签继续排除；业务和新增集成/验收用例不主动跳过。CI 配置提交后才会在 GitHub 触发，本地验证结果与远程运行记录分别报告。

## 旧脚本迁移

| 原入口 | 当前框架用例 |
| --- | --- |
| `user-entry-smoke.py`、`organization-base-smoke.py` | `organization.spec.ts` |
| `template-parity-smoke.py` | `template-parity.spec.ts` |
| `template-menu-smoke.py` | `template-modules.spec.ts`、`template-parity.spec.ts`、`organization.spec.ts` |
| `enterprise-departments.mjs` | `departments.spec.ts` |
| `enterprise-compose-proxy.mjs` | `proxy.spec.ts` |
| `user-entry-browser.mjs`、`enterprise-browser-conflict.mjs` | `user-management.spec.ts` |
| `template-smoke.py` | `TemplateContractIT` |
| `recovery-cli-smoke.py` | `recovery.spec.ts`、`fixtures/recovery.ts`、`fixtures/console.py` |
| 旧 `enterprise-smoke.mjs` 的有效账号用例 | `EnterpriseContractIT`、`authentication.spec.ts`、`template-parity.spec.ts`；与当前规则冲突的整批回滚用例废弃 |
| PRD I02 专用 adapter | 保留 `verification/enterprise-i02-adapter.mjs` 和 `i02-support.mjs`，供既有产品取证协议兼容；日常回归与 CI 使用上述框架 |

历史结果仍在 [验收说明](../verification/README.md) 标明原时间和范围。用例迁移不会把旧报告重新标成当前执行结果，也不改变生产迁移器或恢复工具。

## 2026-10-13 Desktop 签名代次拒绝验证

本批 V033 的 9 项相关 Java 单元、139 项真实 PG/HTTP/迁移检查通过；最终桌面完整 2834 项通过、3 项原跳过，发布合同 44/参考分析 10/原生 verifier 23 项通过。真实 Electron/native 使用生产 Main/preload、系统 safeStorage、固定 Codex binary 和隔离 Java/PG/Redis，验证未合格请求的持久拒绝、原操作查回、迟到结果隔离及缺原生历史时禁止新准备。完整成功、首次失败、冻结源码/构建、XML/日志及独立容器清理见 [本轮报告](results/x03-signed-generation-control-20261013.json)。此结果不代表正向运行资格、凭据采用、dispatch 或全部 T13 已通过。

Desktop 的 `npm test` 串联 Vitest、发布合同、参考分析及原生 verifier。需要定向 Vitest 时使用 `npm --prefix desktop-app run test:unit -- <文件或目录>`，不要把 Vitest 过滤参数传给完整 `npm test`；完整回归单独运行 `npm --prefix desktop-app test`，避免同时执行生产构建或 Electron 重型检查。需要本机 Pipe/HTTPS 的用例须在允许该隔离本机监听的环境执行，保留原失败，不改断言或超时绕过。

真实 native 用例为 `desktop-app/tests/e2e/enterprise-native-task.e2e.ts`，显式开启 `DASWORK_ENTERPRISE_NATIVE_TASK_REAL_E2E=1`，并提供本机 Docker 路径和经 SHA 核对的 `DASWORK_E2E_NATIVE_CODEX_BIN`，生产构建完成后用 Playwright 单 worker 运行。本批 binary 版本与 SHA、实际测试 JAR、每次隔离项目及记录目录均在报告内；后台和桌面 fixture 不读取真实 Provider 凭据。预算沿原累计 CNY 1.00，付费调用/费用均为 0，不因新测试重置。

### 2026-10-13 任务冻结限额与调用占用证据

[本批报告](results/x01-task-execution-limits-20261013.json) 对应 V034、TaskExecutionLimitService 及真实 metadata 冻结接线。最终 11 项相关单元，分批去重 152 项真实 PG/HTTP/迁移检查通过；末轮受影响的限额/迁移/记账 43 项单独复跑。当前 JAR/V034 的真实 Electron/native/系统 safeStorage 用例和生产 Main/真实后台 Node 用例各 1 项通过，后者不能替代 native 验收。严格 E2E 类型及 lint 通过，29 个 Java 容器与两个隔离项目的容器/卷/网络独立确认无残留。

活动计时仍是包含准备/等待/UNKNOWN 的保守上界；缺权威关闭证据时不授权下一代次。PG 内部 generation/binding 夹具不授运行资格；真实端到端只验收新任务冻结限额、原拒绝、退出及重启保留。正向 PREPARED/native turn/binding、凭据采用、一次性 Provider 派发和全链仍未完成。未重复本批无生产代码改动的 Desktop 全量单元/构建，现有部署不升级；累计付费调用 0、费用 CNY 0.00，上限 CNY 1.00 不重置。

### 2026-10-13 提交时任务来源与并发证据

[本轮报告](results/x01-task-execution-commit-sources-20261013.json) 对应 V035、10 项真实 PG 来源/并发组件用例与 3 项真实迁移用例。最终 11 项相关 Java 单元，两批 167 项不同真实集成及当前 V035 的 Electron/native、生产 Main/真实后台两项端到端通过，无跳过。锁等待由 pg_stat_activity 的实际 Lock 状态核对，分别验证两种提交顺序；原限额、记账、HTTP、部署协调和旧迁移回归保留。第一轮 Provider/revision 夹具拆事务、第二轮请求夹具缺网关身份的原日志/XML/JAR 均保留，生产约束未降低。

严格 E2E 类型及修改 fixture scoped lint 通过；290 项源码/构建一致，33 个明确 Java 容器和两个端到端项目的容器/卷/网络独立确认无残留。Java 和 Desktop 生产代码未改，未重复 Desktop 全量单元/构建，数据库在隔离环境加载新增迁移。正向资格、PREPARED、原生 turn/binding、Key 采用、一次性 dispatch 和全链仍未验收；付费调用/费用为 0，原 CNY 1.00 上限不重置，现有部署未升级。

### 2026-10-14 首次准备事务与原回执证据

[本轮报告](results/x03-generation-preparation-20261014.json) 对应 V036、生产 DesktopGenerationPreparationService、无外部副作用的 GatewayCredentialIntentService 及 Main 私有 PREPARED 回执合同。13 项不同 Java 单元和 176 项不同真实集成全部通过，无跳过；新增 12 项实际 PG 组件和 2 项迁移用例覆盖原子完整来源、错资格作用域/选择拒绝、晚期回执回滚、实际并发 Lock、期限/退出、不得续租/激活/预留、升级保持和晚期 DDL 回滚。组件使用明确 `pg-component-fixture:no-runtime-attestation` 标记，不注册测试资格 bean，不计为可信正向运行资格。

当前完整 Desktop 2836 项通过、3 项原有跳过，发布合同 44、参考分析 10、原生 verifier 23 项通过；类型和严格 E2E 类型、构建通过，lint 0 错误/584 项既有警告。最初 sandbox Pipe/并行构建负载运行已按明确进程归属停止，exit 143 和原日志保留，不计通过；随后完整回归独立运行通过，断言和超时未降低。首三轮 PG 及新增单元夹具的失败 XML/源码/JAR/日志均保留，修复后复跑。

当前 V036/JAR 的真实 Electron/native/系统 safeStorage 用例和生产 Main/真实后台 Node 用例各 1 项通过；前者验证生产默认资格拒绝、原 owner/限额、退出与重启，后者不能替代原生验收。295 项源码/构建与快照哈希一致，33 个明确 Java 容器和两个实际项目的容器/卷/网络独立确认无残留。未升级现有部署、未自动提交或暂存。PREPARED 仅为准备结果，实际资格、凭据采用、turn/binding、一次性派发、权威关闭/恢复和全链仍未验收；付费调用/费用为 0，原 CNY 1.00 上限不重置，Goal 保持 active。

### 2026-10-14 准备阶段凭据交付证据

[本批报告](results/x01-prepared-credential-delivery-20261014.json) 对应 V037、原内部 GatewayCredentialService/GatewayBindingLeaseService 的准备阶段发行/领取接线及来源约束。13 项不同 Java 单元、三批去重 216 项真实集成全部通过，无跳过：定向 38、扩大回归 177、新增晚期来源 1。固定 LiteLLM 镜像上实际管理 Key，真实 PG 和加密 Redis 领取前后保持 PENDING binding/PREPARED 代次；原 15 项凭据回归保留，准备凭据 10 项、迁移 2 项新增。24 项凭据用例通过后仅追加并单独运行晚期来源用例，不宣称一次最终 25 项全量运行。账号版本在写入后变化使整个事务回滚，真实 Key create 请求计数为 0。首轮失败的日志/XML/源码/JAR 保留，修复后原断言及 V036 完整来源约束不降低。

严格 E2E 类型和修改 fixture lint 通过；Desktop 生产源码/构建未变，上一批全量单元、类型、lint、构建仅作历史覆盖，不计本批新执行。当前 V037/JAR 的真实 Electron/native/系统 safeStorage 和生产 Main/真实后台 Node 用例各 1 项通过，分别取证默认资格拒绝、owner/限额、退出隔离与重启查回；Node 不替代 native，内部 fixture 不签可信资格，也不替代真实凭据采用/turn/binding/dispatch 验收。298 项源码/构建与快照哈希一致；49 个明确 Java 容器、两个实际项目的容器/卷/网络独立确认无残留，无全局 prune。现有部署不升级、不自动暂存提交。未完成任务及 Goal 保持开放；付费调用 0、费用 CNY 0.00，原 CNY 1.00 累计上限不重置。

### 2026-10-14 签名准备凭据控制证据

[本批报告](results/x03-signed-native-credential-control-20261014.json) 对应 V038 固定 Desktop 签名 ISSUE/CLAIM、原结果/审计、资格与当前权限重验及可选实际 Key 管理/独立 Redis 工厂。本批 17 项不同 Java 单元、227 项不同真实集成通过，无跳过；严格 E2E 类型和修改夹具 lint 通过。当前 V038/JAR 的真实 Electron/native/系统 safeStorage 与生产 Main/真实后台 Node 各 1 项通过，仅验收默认资格拒绝、原 owner/限额及退出和重启，Node 不替代 native。307 项源码/构建哈希一致，53 个明确 Java 测试容器及两个实际项目独立确认无残留。 实际 HTTP 验证拒绝持久化、原挑战不可变、签名与 action/来源隔离、并发单次消费、审计回滚、注销、原 60 秒到期和配额；实际迁移验证升级/重复及晚期 DDL 完整回滚。普通结果不包含 Key，响应序列化单元验证有界一次性格式，不计作有资格公开领取验收。

真实 LiteLLM 只管理有限 Key，隔离模型指向不可用地址，未调用 Provider；实际配置组件不签发可信资格，也不替代 Main/native 采用。Desktop 生产源码/构建未变，上一批全量单元、类型、lint 和构建仅作历史覆盖。独立可信资格来源仍暂无，生产保持默认拒绝；原生 Main 凭据采用、可信 turn/binding、一次性 dispatch、权威关闭/恢复，以及诊断、激活、退役、页面和全链仍按完成条件开放。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整费用上界未合格；现有部署不升级、不自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

### 2026-10-14 Main 原凭据 ISSUE 接续

新增 [Main ISSUE 控制阶段报告](results/x03-main-credential-issue-control-20261014.json)，原始证据目录 `/private/tmp/dascowork-main-credential-control-20261014`。本轮定向单元 69 项通过；桌面全量 2849 项通过、3 项既有跳过，release/reference/native verifier 原检查均通过。Main/Renderer 类型、严格 E2E 类型、lint 和桌面构建通过；当前构建的真实 Electron/native/系统 safeStorage 与生产 Main/真实 Java/PG/Redis 各 1 项通过，两个实际 Compose 项目独立确认无残留。309 项源码/构建哈希一致。 首轮单元夹具、类型、socket 权限和并行检查下的既有超时日志保留，修复与复跑未改原断言或放宽生产约束。后台 Java 源码/JAR 沿已验证 V038 未改，本轮真实 E2E 重新运行当前桌面构建与实际后台；此前 227 项真实 Java 集成不是本轮新运行计数。独立可信资格来源仍暂无，生产保持默认拒绝；本轮未发送 CLAIM、未领取或采用 Key、未创建 turn 或授 dispatch。原生采用、可信 turn/binding、一次性派发、原授权与发送间崩溃恢复、权威关闭及下一代次恢复，诊断、激活、退役、页面和完整正向验收仍开放。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级现有部署、未自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

### 2026-10-14 Main 原 CLAIM 私有接收与零 turn 采用边界

Main 新增原 CLAIM 的私有签名发送和一次性 byte 接收层。原意图先交给保存回调，调用者仍须接入原持久拥有者，挑战沿 V038 固定 profile/action/path/source/hash/期限核对；一次签名 POST 之后，拒绝、丢响应、解析或本地消费失败只 GET 原 metadata，不重发签名或材料回调。当前尚未把 CLAIM 接入 owner 持久记录或 Renderer 入口，回调消费只说明本地 byte 消费，不证明 app-server 采用、资格、turn 或 dispatch；后续仍须连接原持久恢复及明确撤销/清理拥有者。

材料最多使用 4 KiB 缓冲；只有通过字段白名单和字节语法的非秘密 prefix 才进入 JSON.parse。原 operation、固定 no-store/no-cache/nosniff、严格 schema、UUID、19–259 字节 ASCII sk-、SHA-256 指纹和原生 300 秒期限逐项检查，未知/重复/转义字段拒绝。原准备/session/proof 权限期限单独控制接收和回调，Key 自身较晚的到期时间不能延长原权限。每个 stream chunk、完整材料缓冲及回调视图随后清零；退出、阻塞 stream、材料或权限过期、回调失败不能返回成功，不能把临时材料加入普通结果、日志或 Renderer。

当前生产 Main `EnterpriseNativeThreadHost` 与锁定 binary 的真实零 turn 探测确认：原 thread 在同一物理 host generation 中可 read，但普通 resume、更换 Provider 的 resume、unsubscribe 后的 resume 均返回 -32600/no rollout found；settings/update 返回成功响应，其生成协议仅支持模型等设置，不含 Provider/config 切换。不能通过假历史、额外 turn、重建原 thread 或改 app-server 掩盖这一边界。后续受控网关与凭据命令必须在创建 thread 前配置；现有目录/host 尚无可信配置和可认证的凭据通道，暂不消费真实 Key。该探测只观察锁定版本协议，不证明任何 Provider HTTP 或正向采用。

定向单元 97 项、Main/Renderer 类型、严格 E2E 与探测类型、完整 lint（0 error、584 项既有 warning）、桌面构建通过。当前构建的真实 Electron/native/系统 safeStorage 与 Main/真实 Java/PG/Redis 两项 E2E 通过；新增实际 CLAIM 签名默认资格拒绝、持久原结果、丢回应 GET-only、退出丢弃和本人新会话只读 metadata，材料回调为 0。两个实际 Compose 项目和临时探测 profile 已独立确认无残留。材料正向 byte 测试仅为单元中的合成材料，不替代可信资格、公开正向领取或 native 验收。原失败、冻结源码及完整回归结果见 [本轮 CLAIM 接收与协议边界报告](results/x03-main-credential-claim-receiver-20261014.json)。

本轮完整桌面回归随后通过 2882 项测试，保留 3 项既有跳过；原 release/reference/native verifier 分别通过 44/10/23 项。官方生成协议一致性、生产 runtime 边界扫描与锁定 app-server 的无凭据真实合同检查通过。311 项源码/构建哈希及 18 项源码快照一致，其中本轮保存 6 项变动快照；Java V038 测试 JAR、已部署 JAR 和锁定 native 均未改。此前 227 项真实 Java 集成仅为历史覆盖，不计作本轮新运行。

独立可信资格来源仍暂无，生产默认拒绝；Main 原领取的持久恢复、可信 bootstrap/原生采用、turn/binding、一次性派发、原授权与发送间恢复、权威关闭/下一代次、诊断/激活/退役/页面及全链仍开放。累计付费调用 0、费用 CNY 0.00，原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级现有部署、未自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

### 2026-10-14 Main 原 CLAIM 持久记录与只读状态恢复

Main 原 CLAIM 现已接入加密 thread owner：发送前保存 UNCONFIRMED 原意图，材料交付前保存原 ACCEPTED 回执和 CONSUMING，回调完成后保存 CONSUMED；消费状态单向推进，原意图/回执不可替换，Key 不持久化。CONSUMED 只表示 Main 私有接收回调完成，不授运行资格、采用或 dispatch。落盘失败、失去回应、退出、原租约到期和崩溃遗留均保留 CLEANUP_REQUIRED，尚未实现真实网关撤销确认。私有 recipient 必须先确认受控 native 通道就绪，当前 Main 尚无生产 adapter，因此不会消费真实 Key。

新增受控 credentialStatus 只接受原 requestId/clientTaskId；本人当前正常会话只 GET 原 ISSUE/CLAIM 元数据，未知/外人操作拒绝，原 native history 缺失也不能重建 thread 或重复材料。领取保持 Main 私有，preload/IPC 无 CLAIM 入口。新会话可查询原结果，不能迁移原 session/instance 领取权。回执比较规范化字段顺序；新 CLAIM 必须先保存无回执的原意图，状态不可回退。

本轮针对性单元 122 项、桌面全量 2902 项通过，保留 3 项既有跳过。Main/Renderer 类型、严格 E2E 类型、lint（0 error、584 项既有 warning）、构建、协议与 runtime 边界检查通过。当前构建的真实 Electron/native/系统 safeStorage 与生产 Main/真实 Java/PG/Redis 两项 E2E 通过；两个项目独立确认无资源残留。新 journal 正向消费与故障恢复测试使用明确的组件夹具，不替代独立资格、真实 gateway/native 正向验收。原失败、修复、冻结源码和验收边界见 [本轮 CLAIM 持久恢复报告](results/x03-main-credential-claim-journal-20261014.json)。

独立可信资格来源仍暂无，生产默认拒绝；原 native 创建前的可信网关/凭据命令、实际采用与撤销/清理确认、turn/binding、一次性 dispatch、关闭及下一代恢复、诊断/激活/退役/页面及全链仍待完成。Java 源码和 V038/已部署 JAR 未改，此前 227 项 Java 集成仅为历史结果。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级部署、未自动暂存/提交，T08–T13、X01–X03 和 Goal 未完成。

### 原生模型与凭据引用保护（V043）

`credential/NativeProviderCredentialIT` 使用真实 PG 验证显式原生来源关联、原 ACK 门槛、提交时的完整关联约束、取消与新增引用的并发互斥、晚到 ACK、不可逆引用封锁、未知原生退役依赖和 P05 只读登记数量。`gateway/NativeV1MigrationIT` 保留 V040→V041→V042 的历史检查，并验证 V042→V043 可重复升级、旧 operation/checksum 不变，以及既存原生 deployment 缺少来源关联时保留原记录、来源未知且退役受阻。浏览器 `ai-native-credential-read.spec.ts` 包含真实只读 HTTP 和明确标注的响应展示夹具；“已登记原生模型”数量不代表原生全量或运行引用覆盖。

这些检查不执行 Provider 推理或物理 credential DELETE；引用封锁不证明已占用的原 POST 不会迟到，直接 ACK 不证明所有服务进程采用。原生模型公共入口、完整引用/发送者静止证明、一次删除、实际退役/采用和有效企业授权验收仍需后续完成；内部注册进展见下节。


### 原生模型注册与一次发送（公共入口和采用尚未完成）

`gateway/NativeModelApiAdapterTest` 验证真实 TLS 单次发送、直接数据库 ACK 与 PROCESS_LOCAL 观察分离，以及模型/凭据/成本漂移、查询缺失/重复、丢失回包、事务和出口白名单边界。`gateway/NativeV1SourceContractIT` 用固定源码真实管理 API 验证不同价格部署并存及 input/output/cache-read 字段严格回读，同时保留无企业授权 Organization 403。运行方式与镜像限制见 [固定源码合同夹具](native-source-contract/README.md)。`model/NativeModelRegistrationIT` 使用真实 PG、公共命令/回执/outbox/worker 和注入 HTTP 故障，验证 V044 的唯一候选/规格、原发送占用、会话及恢复授权、丢回包、并发接管、取消/凭据封锁与晚到 ACK；占用后不提供重新发送，查回不能补 ACK 或启用模型。固定源码测试同时将该内部注册服务接到独立 LiteLLM DB/真实 HTTPS API。合成价格不算实际人民币扣费；M07/M11 公共来源入口、完整成本和实际采用仍未完成。

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NativeModelApiAdapterTest,NativeCredentialApiAdapterTest,NativeV1ContractsTest -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeModelRegistrationIT,AiOperationIT,NativeProviderCredentialIT,NativeV1MigrationIT,ModelRetirementMigrationIT,NativeV1SourceContractIT -Ddaswork.native.source=true verify
```

这条命令保留默认授权检查，不启用模拟企业授权，不调用 Provider。精确目标依赖/Rust 与有效授权 EB01–EB06 仍需另验。


### 原生模型目录公共合同（V045，部分完成）

M05/M06/M07/M09/M10/M11 需显式原生版本头。`NativeModelCatalogContractsTest` 检查独立 DTO 的严格字段/类型和旧 PRICE_V1 隔离；`NativeModelRegistrationIT` 增加 M07 原凭据映射、M11 价格/证据/操作同事务、回放、改价、丢回包、来源取消、提交撤权、审计失败回滚和数据库不可变约束。`AiCatalogIT`/迁移测试保留旧合同回归。固定源码双数据库服务用例现经过 M07/M11，再进入真实管理 API；`EnterpriseContractIT.aiNativeModelCatalog*` 另验证真实 HTTP 的严格版本/读取/权限及无来源拒绝。

前端 API/types 已提供六个原生方法；模型/价格产品页仍待接入。当前仅三类平坦 CNY 每 token 声明，目录与来源明确未核验，零值说明也不算实际免费证据；不代表完整成本冻结、实际采用、启用或企业预算验收。测试不推理、不修改企业授权检查。完整本轮结果见 `results/litellm-native-v1-model-catalog-20261016.json`。


### 原生管理公共 HTTP 正向合同

`gateway/NativeManagementPublicHttpIT` 独立启动真实 Spring 服务、业务/原生两个 PG 数据库、会话/交付两个 Redis，以及已构建的精确目标 LiteLLM 镜像。它经过真实 setup/login 和 P05→M07→M11 公共 HTTP，再经固定证书 HTTPS 写入原生 DB；不注入业务 mock 或授权 mock，不调用 Provider。传入的不可变镜像身份必须与实际容器一致，且容器内安装清单须严格通过。

```sh
cd management/backend
native_http_image_id=$(docker image inspect daswork/litellm-native-runtime:246c0e12-cost-replay-v1 --format '{{.Id}}')
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeManagementPublicHttpIT -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeManagementPublicHttpIT -Ddaswork.native.public-http=true \
  -Ddaswork.native.expected-image-id="$native_http_image_id" verify
```

可用 `-Ddaswork.native.public-http.image=<本地精确目标镜像>` 指定已构建镜像，仍须传入并核对对应 image ID。构建方式见 [目标运行时](../litellm-runtime/README.md)。默认普通测试不启动此 opt-in 集成；上述显式命令运行 1 项完整链。测试断言原 202 回执、协议分流、ACK 与采用分离、三项价格合成证据未核验、无旧 Java secret/价格项写入、无敏感值落入业务表/返回体/应用日志、未启用/未激活，以及无授权 Organization 403。本项不能替代浏览器正向链、实际人民币扣费、完整费用冻结、全服务采用或有效授权 EB01–EB06。结果见 [公共 HTTP 报告](results/litellm-native-v1-public-http-20261016.json)。


### 真实浏览器原生管理正向链

`ai-native-management-positive.spec.ts` 需要已构建的前端、Java 包、Docker、OpenSSL、Java keytool 和 [精确目标运行时镜像](../litellm-runtime/README.md)。独立 Compose override 仅在该 opt-in 用例使用，保留普通测试默认配置。原生 PG 使用 tmpfs，不增加持久卷；原生服务仅暴露内部网络，Java 通过固定证书 HTTPS 连接。真实表单完成 P05→M07→M11，实际模型调用次数为零。

```sh
cd management/frontend
native_browser_image_id=$(docker image inspect daswork/litellm-native-runtime:246c0e12-cost-replay-v1 --format '{{.Id}}')
MANAGEMENT_NATIVE_BROWSER=true \
MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID="$native_browser_image_id" \
pnpm exec playwright test tests/e2e/ai-native-management-positive.spec.ts --project=chromium
```

可另设 `MANAGEMENT_NATIVE_IMAGE` 指向按上述配方构建的镜像，仍须显式提供实际不可变 image ID；测试在启动前、容器启动后核对该身份，并严格核对容器安装清单。默认测试跳过该文件。每次使用全新原生数据库；若复用 worker 已有原生记录则明确拒绝，不清空或重用旧记录。报告只保留 list/JUnit 和独立的无秘密 `native-runtime-proof.json`，不生成会记录表单填充值的 HTML，trace/截图/video 关闭。夹具退出清理本次项目的容器、卷、网络和临时 CA/证书，第二清理边界仅处理该次运行的标签。

测试核对一次发送、合同头、原操作待核验状态、原生凭据加密、三项成本样本和未启用。Provider/模型初始草稿由真实 API 准备，其余三次提交来自浏览器。合成 CNY 输入不证明真实人民币计价；此用例不替代有效授权企业预算、全成本冻结、全部服务采用或真实 Desktop/app-server 验收。阶段证据见 [报告](results/litellm-native-v1-positive-browser-20261016.json)。


### 原生主体装配与无授权恢复

`NativeManagementConfigurationTest` 检查 CNY 下主体服务/绑定解析器装配、禁用时无需 TLS、不依赖执行 Key 交付运行时，以及缺失币种或 USD 时拒绝启动；`NativeProtocolJsonTest` 与 `NativeV1AdminAdapterTest` 检查实际公共序列化模块下的原生数字类型、18 位小数、大整数和严格解析。`NativeV1MigrationIT` 使用真实业务 PG 与明确的原生 API mock，覆盖一次发送、服务重建后的 UNKNOWN 查询、稳定身份、全部祖先及组织移动拒绝；不作为有效企业授权证据。

`NativeManagementPublicHttpIT` 的主体子项使用实际 Spring 生产 bean 和固定精确安装镜像的 HTTPS：Budget 真创建并核对周期，Organization 无授权仍 403，UNKNOWN 恢复只查询原结果；通过原生访问日志、原生/业务独立 PG 验证仅一次创建、原金额/重置/发送版本保持、无执行 Key。此子项是内部服务验证；公共管理 HTTP 仍覆盖 P05→M07→M11，不宣称主体公共 API 或 Key 生命周期已迁移。

```sh
cd management/backend
native_subject_image_id=$(docker image inspect daswork/litellm-native-runtime:246c0e12-cost-replay-v1 --format '{{.Id}}')
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeV1AdminAdapterTest,NativeProtocolJsonTest,NativeManagementConfigurationTest,NativeModelApiAdapterTest,NativeModelCatalogContractsTest,AiJsonTest,NativeV1ContractsTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeManagementPublicHttpIT,NativeV1MigrationIT,NativeModelRegistrationIT,EnterpriseContractIT \
  -Ddaswork.native.public-http=true -Ddaswork.native.expected-image-id="$native_subject_image_id" verify
```

主体装配复用 `enterprise.ai.native-management.*`，同时必须显式配置 `enterprise.ai.settlement-currency=CNY`；这些装配开关不表示已具备有效企业授权、已采用模型或可以签发执行 Key。阶段结果见 [报告](results/litellm-native-v1-subject-assembly-20261016.json)。


### 执行 Key 原生合同回归

`NativeExecutionCredentialIT` 为每例创建实际隔离业务 PG，先迁移 V001–V046，再以真实迁移器应用 V047 并升级至 V054，并使用实际加密 Redis 交付副本。原生主体、Provider 凭据和执行 Key API 明确注入 mock；原生活动模型/价格来自合成夹具，不代表模型可用、成本完整或有效企业授权。覆盖原合同保留、晚期 DDL 回滚、完整祖先与来源快照、一次发送、一次领取、组织/价格/来源变化拒绝，以及原快照撤销和 UNKNOWN 不重发。

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeV1AdminAdapterTest,NativeProtocolJsonTest,NativeManagementConfigurationTest,NativeModelApiAdapterTest,NativeModelCatalogContractsTest,AiJsonTest,NativeV1ContractsTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeExecutionCredentialIT,GatewayNativeCredentialIT,GatewayNativeCredentialMigrationIT,DesktopGenerationPreparationIT,DesktopPreparedCredentialMigrationIT,DesktopCredentialMigrationIT,NativeV1MigrationIT,EnterpriseContractIT#signedGenerationDenialIsDurableImmutableOwnerScopedAndGrantsNothing+generationAuditFailureRollsBackRefusalAndConsumptionTogether+signedCredentialIssueAndClaimRefusalsAreDurableOwnerScopedAndNeverContainMaterial+credentialAuditFailureRollsBackOriginalRefusalAndSignatureTogether+credentialInvalidSignatureChangedPreparationActionAndExtraFieldsCannotConsume+concurrentCredentialSignatureCreatesOneOriginalRefusalOnly+credentialOriginalSessionRevocationCannotIssueOrConsumeItsChallenge' \
  -Dfailsafe.failIfNoSpecifiedTests=false verify
```

`GatewayNativeCredentialIT` 的既有 LiteLLM 1.104.2/enterprise 0.1.71 只验证历史路径兼容；它不提供固定目标 1.106.0/0.1.76 的验收证据。原生 Key 运行时仍使用 `enterprise.ai.native-credential.*` 的固定证书管理通道与隔离交付 Redis，并按记录合同分流；新原生 Key 还需 `enterprise.ai.native-management.*` 所装配的受信解析器。缺失解析器时拒绝新原生使用，历史合同和原快照清理不重新绑定。此阶段不证明真实 Main/client/app-server、全服务采用、完整 CNY 费用或 EB01–EB06。结果见 [报告](results/litellm-native-v1-execution-key-contract-20261016.json)。


### 原生主体公共工作流

`NativeSubjectManagementContractsTest` 验证明确动作、精确金额字符串、零值差异、严格原生版本及禁止客户端注入预算身份/消费/周期。`NativeV1MigrationIT` 新增公共业务服务的实际 PG 用例，使用明确原生 API mock 验证原受理回放无 I/O（包括后续关闭管理通道）、查询恢复不发送后续步骤、通道禁用后只读、失权/业务账号停用、并发单次发送和审计原子回滚。mock 不作为企业许可或正式预算验收。`EnterpriseContractIT#aiNativeSubjectHttpKeepsReadOnlyRecoverySeparateFromManagementAndWebAuthority` 使用真实 HTTP/PG/Redis 验证版本头、严格参数、通道未配置、Web/Desktop 互斥、员工/部门管理员拒绝及失效会话。

`NativeManagementPublicHttpIT` 的主体子项已从内部调用改为真实公共 HTTP：通过版本头和管理员 Web 会话计划/初始化/核对同一主体，实际固定 LiteLLM 创建一个 Budget，Organization 原授权检查仍拒绝。只读核对及命令回放不再创建 Organization；原访问日志、独立业务/原生 PG、原发送版本及无执行 Key 逐项验证。它不替代企业预算正向验收或浏览器页面。

复跑采用前述精确镜像与 `daswork.native.expected-image-id`，单元选择增加 `NativeSubjectManagementContractsTest`，集成选择 `NativeV1MigrationIT,NativeManagementPublicHttpIT`。原始 XML/日志、失败与修复、最终独立计数和实际资源核对见 [阶段报告](results/litellm-native-v1-subject-public-workflow-20261016.json)。

本轮 81 项不同场景全部通过：28 项单元、18 项主体/迁移 PG、26 项执行 Key、8 项真实公共 HTTP 权限及 1 条固定目标运行时 HTTP 链，含 13 项新增用例。两轮测试创建的 16 个容器、10 个卷和 1 个网络均逐一核对回收。后续影响回归包含 `NativeExecutionCredentialIT` 及上述 `EnterpriseContractIT` 新增权限场景和既有原生目录/凭据、会话隔离用例；这些开发验证不替代有效企业授权验收。


### 当前原生预算只读合同

`NativeBudgetQueryIT` 使用实际 PostgreSQL 和全部生产迁移；原生 API 明确 Mockito 模拟，用于隔离验证权限、完整祖先、原始金额精度、无来源不回退、无 Java 金额写入、周期/币种缺口和读期间调岗/部门移动/失权/撤销。它不证明授权企业预算执行。`EnterpriseContractIT#nativeBudget*` 通过真实 Spring HTTP/PG/Redis 验证精确版本头/方法/路径、部门范围、员工/桌面拒绝及历史/重复/未知参数拒绝。`NativeManagementPublicHttpIT` 在原固定安装镜像的公共写入链后读取当前企业预算，实际 Organization 因无授权仍未就绪，查询保持 UNKNOWN，不回退已初始化的 100.01，也不新建或重发任何原生资源。

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeV1ContractsTest,NativeV1AdminAdapterTest,NativeSubjectManagementContractsTest,NativeManagementConfigurationTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeBudgetQueryIT,EnterpriseContractIT#nativeBudget*+aiReceiptsRequireServerWebAudienceAndPreserveLegacyWebSessions+aiReadPreviewAndRecoveryRejectOtherRolesAndInternalRoutesNeverUseWebFallback+aiNativeSubjectHttpKeepsReadOnlyRecoverySeparateFromManagementAndWebAuthority,NativeManagementPublicHttpIT' \
  -Ddaswork.native.public-http=true \
  -Ddaswork.native.expected-image-id=sha256:d28bef044eefe86d97ea3ffa3669e62ca15e2dd063ad63497864b4a10195ef12 verify
```

需先按前述说明构建并核验精确目标镜像。生产响应无权数据和未核验币种的处理见 [T01 只读合同](../../docs/specs/litellm-a04-t01-contract-checklist.md#26-当前原生预算只读查询)。本轮范围、实际 XML 测试数、资源回收与剩余工作见 [阶段报告](results/litellm-native-v1-budget-read-20261016.json)。


## 当前预算只读页面

`/admin/budgets` 使用当前原生预算合同；不提供写入、历史月份或原生 ID 输入。浏览器用例的前两项直接查询真实 Java/PG 后端，原生管理通道关闭时保持 UNKNOWN；其余预算用例明确为页面响应夹具，验证精度、零/不限额/未知、移动宽度、503 保留、409 清除重查、404/403/401 停止和对象迟到响应。它们不验证有效授权企业预算执行。复现需先按前述说明构建后端 JAR，随后：

```sh
cd management/frontend
pnpm test:typecheck
pnpm test:unit
pnpm lint
pnpm build:prod
MANAGEMENT_NATIVE_BROWSER=true pnpm exec playwright test tests/e2e/ai-native-budget-read.spec.ts tests/e2e/ai-native-model-read.spec.ts --project=chromium
```

Playwright 使用随机项目/测试标签和临时服务凭据，清理仅限自身标签；关闭 HTML、trace、视频和自动截图，避免记录登录凭据。真实预算权限/未知层与合成页面状态分开报告，既有模型原生只读页同时回归。当前结果见 [页面阶段报告](results/litellm-native-v1-budget-ui-20261016.json)；此前后端 51 项证据仍在 [API 阶段报告](results/litellm-native-v1-budget-read-20261016.json)，不冒充本轮重跑。


## 原生主体初始化页面

`/admin/native-subjects` 仅供当前正常、已激活的企业管理员使用。原生关联只读；计划、明确初始化、只读核对及当前预算分别展示。控制器不保留 POST 回调，结果不明只查原编号；404 不开启重发。真实管理通道关闭及部门管理员权限用例直连隔离后端；已知金额、步骤变更、未知回执、详情 404/403 使用显式页面响应夹具。固定原生运行时单独一条浏览器链，不替换 HTTP 响应或授权校验，明确保留 Organization 403，不当作企业预算执行验收。

在前述独立后端 JAR、固定镜像与已构建前端准备好之后执行：

```sh
cd management/frontend
pnpm test:typecheck
pnpm test:unit
pnpm lint
pnpm build:prod
MANAGEMENT_NATIVE_BROWSER=true pnpm exec playwright test tests/e2e/ai-native-subjects.spec.ts tests/e2e/ai-native-budget-read.spec.ts tests/e2e/ai-native-model-read.spec.ts --project=chromium --max-failures=1
MANAGEMENT_NATIVE_BROWSER=true MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID=sha256:d28bef044eefe86d97ea3ffa3669e62ca15e2dd063ad63497864b4a10195ef12 pnpm exec playwright test tests/e2e/ai-native-subject-positive.spec.ts --project=chromium --max-failures=1
```

原生链需要 JDK21 `keytool` 和 OpenSSL。两个命令分别归档报告，避免后者覆盖前者；使用随机、带本轮标签的 Compose 项目和 TLS 临时目录，仅清理自身资源。保持关闭 HTML、trace、视频和自动截图。镜像包含已披露的成本重放补丁，安装清单仍核验固定 core 1.106.0、enterprise 0.1.76、200 项发行包及提交；运行时证明和原步骤事实见 [主体页面报告](results/litellm-native-v1-subject-ui-20261016.json)。原有后端阶段报告只作历史证据，不计作本轮重跑。


## 当前原生预算调整后端

`NativeBudgetManagementContractsTest` 验证严格版本/金额/动作，`NativeV1AdminAdapterTest` 验证单次实体更新只含 ID+max_budget、精度和已过周期拒绝。`NativeBudgetAdjustmentIT` 使用实际 PostgreSQL/全部迁移/命令/审计/outbox，明确模拟原生 API 与在线会话查询；PG 中的会话/权限、原意图、租约和发送占用是真实约束。覆盖直接 ACK 与观察分离、丢回执/404/租约过期不重发、取消未发送后新命令、并发、组织及实际路径变化、失权、周期/消费保留、数据库绕过拒绝、审计回滚、重复迁移和版本化 HTTP。HTTP 为 standalone MockMvc，不能代替真实服务认证全链；不是 EB04 有效授权验收。

```bash
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  '-Dtest=NativeBudgetManagementContractsTest,NativeV1AdminAdapterTest,NativeV1ContractsTest,NativeProtocolJsonTest,NativeManagementConfigurationTest' \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeBudgetAdjustmentIT,NativeBudgetQueryIT,AiOperationIT,NativeModelRegistrationIT,NativeV1MigrationIT,NativeProviderCredentialIT' verify
```

当前全服务缓存采用与人民币依据未知，操作保持 RECOVERY_REQUIRED，不对开发测试贴正式企业预算通过标签。阶段结果、首轮失败及修复见 [调整后端报告](results/litellm-native-v1-budget-adjustment-20261016.json)。


`EnterpriseContractIT#nativeBudgetAdjustment*` 另经真实 Spring HTTP/PostgreSQL/Redis 验证当前企业管理员 Web、员工/部门管理员/Desktop/旧会话拒绝、严格 DTO 和无映射拒绝；未连接原生企业网关，也未通过真实 HTTP 成功调额。本轮共 195 项不同用例通过：45 项单元、143 项 PG 集成及 7 项真实 HTTP，含 53 项新增；重复单元运行不重复计数。首轮 SQL 失败、测试预期修正和 HTTP 旧迁移断言均保留原记录。


## 当前原生预算调额页面

正常企业管理员通过当前业务对象读取控制版本、预览并明确确认调额。部门管理员仍只读。浏览器正向写入/未知/404/409/恢复使用明确响应夹具，不能当作正式企业预算通过；真实隔离服务同时回归未就绪、身份/组织范围与原查询链。原有后端测试不计为本轮重跑。

```sh
cd management/frontend
pnpm test:typecheck
pnpm test:unit
pnpm lint
pnpm build:prod
MANAGEMENT_NATIVE_BROWSER=true pnpm exec playwright test tests/e2e/ai-native-budget-adjustment.spec.ts tests/e2e/ai-native-budget-read.spec.ts tests/e2e/ai-native-subjects.spec.ts tests/e2e/ai-native-model-read.spec.ts --project=chromium --max-failures=1
```

保持 HTML/trace/视频/自动截图关闭，使用独立随机 Compose 项目和本轮标签清理。本轮 77 项单元与 20 项浏览器测试均通过，含 20 项新增用例；lint、应用/测试类型和生产构建通过。金额字符串、错误合同/回执、404 不重发、版本变化重新确认、来源 503 保留原编号及顶部原进度导航见 [调额页面报告](results/litellm-native-v1-budget-adjustment-ui-20261016.json)。当前企业授权、CNY 全费用与全部执行缓存采用尚未验收。


## 真实原生首请求签名确认协议夹具

`desktop-app/scripts/verify-native-provider-request-hold.mjs` 仅通过 AI-free client 驱动锁定 app-server；`scripts/fixtures/native-request-hold-fixture.mjs` 是内存测试状态机，不允许作为生产网关、权限来源或持久 once-send 实现。签名、Key、撤权、网关和上游均为明确夹具；初始 Key 已可由夹具命令取得，不证明生产创建前可信 bootstrap。所有 HTTP 绑定随机本机端口，env 使用隔离白名单，不读取 Provider 凭据，不进行付费推理。

```sh
cd desktop-app
npm run test:codex-verifiers
node scripts/verify-native-provider-request-hold.mjs /absolute/path/to/request-hold-report.json
node scripts/verify-native-provider-auth-cache.mjs /absolute/path/to/auth-cache-report.json
```

新脚本验证确认前零上游、签名/原 turn/原 attempt 绑定、超时/撤权/重放、401 刷新到不同 Key 仍最多一次上游、UNKNOWN、工具续接独立确认和并发隔离。原 auth/cache 脚本新增 JSON 解析内容摘要断言，区分对象字段顺序变化与请求内容变化。该摘要只是相关性候选；生产不得据此跳过签名、当前权限和持久原发送占用，也须冻结数字/重复键/编码并验证多 worker。当前 33 项验证器单元、11 项原生流程检查、10 项 auth/cache 回归通过；运行结果、版本/源摘要和清理见 [阶段报告](results/litellm-native-request-hold-20261016.json)。

没有实现或验证生产 OS 进程来源、Electron Main/公开签名 API、LiteLLM hook、PG 持久发送占用或生产可信资格，不能把本机协议通过报告改名为 G01/G02/G03、X03/E11 或企业预算验收。没有新增 A11 正文采集，生产默认拒绝及原企业授权检查保持。


## 原请求暂扣 PG 存储组件

`GatewayRequestHoldIT` 使用真实 PostgreSQL、全部 V049 迁移、真实证书指纹 principal 和 Ed25519 签名，验证原 owner/逻辑请求 ID、固定 PG 期限、并发单次确认和占用、同内容不同逻辑请求、原 ID 换内容拒绝、换 Key 不重开、UNKNOWN/重启/丢回应、晚期提交失败及原元数据。`GatewayRequestHoldMigrationIT` 验证 V048→V049 升级/重复和晚期函数冲突的完整 DDL 回滚，原 PREPARED 激活保护保留。

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=DesktopCredentialProofTest,ExecutionRuntimeQualificationGateTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=GatewayRequestHoldIT,GatewayRequestHoldMigrationIT,GatewayBindingLeaseIT,TaskExecutionLimitIT verify
```

该组件未注册 Spring bean/HTTP；测试 Authority、逻辑请求分配、业务资格和真实 turn 激活均为显式内部夹具。证书 principal 校验不等于实际网关 mTLS HTTP 链验收，测试不启动真实 LiteLLM/付费推理。默认缺少 Authority 时拒绝观察/确认/发送。尚未实现 Main 公共签名 API、生产当前权限/激活 Authority、可信 ID 关联和 OS/进程来源、LiteLLM hook/实际上游至多一次，不能关闭相应发布门禁。报告及最终精确计数见 [PG 暂扣报告](results/litellm-native-request-hold-store-20261016.json)。


### 2026-10-16：原生暂扣纳入任务累计限额（开发验证）

V050 将原生暂扣与旧调用合并计入同一份任务冻结策略，Java 快照和 PG 写入使用统一计数来源。HELD/CONFIRMED 在原截止时间内占名额；未发送超时、取消或拒绝释放名额，原 ID 仍不可重开。SEND_CLAIMED/UNKNOWN/UPSTREAM_FINISHED 始终计入累计调用及未决失败空间；传输完成和后来旧调用成功均不能抹去原生未决结果。没有权威原生结果来源时保持保守计数，不将其标为业务成功。

原生发送要求原 generation 已 RUNNING，且原任务、指针、时钟、冻结限额和期限仍有效；提交前再次检查，晚期任务关闭、时间超限或暂扣到期会整笔回滚。PREPARED 只能暂扣，V036 真实 turn 激活保护保留。新原生暂扣缺少原冻结限额即拒绝，历史记录不补造零计数；本轮不新增金额账本、正文链或资格发行源。

当前源码通过 8 项单元、61 项真实 PG 集成，共 69 项不同测试，其中 15 项新增；覆盖最后名额并发、单 SQL 多行、原生/旧调用交叉、UNKNOWN、期限及晚期回滚、V049→V050 升级重复与 DDL 回滚。生产 Authority、真实 turn 激活、Main 签名 API、可信逻辑请求/OS 来源和 LiteLLM hook 尚未接通，正式企业授权/CNY/预算验收及完整 Goal 继续开放。付费推理仍 0 / CNY0.00，原累计上限 CNY1.00 不重置；未新增暂存/提交/部署。证据见 [原生累计限额报告](results/litellm-native-request-hold-limits-20261016.json)。

定向复验：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=TaskExecutionLimitServiceTest,DesktopCredentialProofTest,ExecutionRuntimeQualificationGateTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=GatewayRequestHoldIT,GatewayNativeHoldLimitMigrationIT,GatewayRequestHoldMigrationIT,GatewayBindingLeaseIT,TaskExecutionLimitIT verify
```

从 `management/backend/` 执行，使用 Java 21 和可访问的 Docker。测试正向运行端/业务/激活 Authority 仍是明确的内部夹具，原生和旧调用交叉测试也只验证非金额限额相互约束，不重新开放旧 Java 计费或 A11。


### 2026-10-16：签名确认与真实 turn 激活事务（开发验证）

V051 新增不可变激活回执，保留原 PREPARED 回执、Key 领取、租约和任务计时原事实。暂扣服务验签后，在同一短事务中写入 CONFIRMED、绑定原生 turn，并将原 generation / binding / task 转为 RUNNING / ACTIVE / RUNNING，任务版本仅递增一次；提交前来源失效则全部回滚。后续工具续接只复用同一 turn 的激活关系，每个逻辑请求仍独立签名、受累计限额约束并只能领取一次发送许可；不同 turn、终止后重开和改写激活记录均拒绝。

NativeTurnActivationService 是内部激活 owner，未注册请求 Authority 或 HTTP 入口。它每次确认/发送及提交前核对当前会话、证明公钥、独立运行端资格、原生 Key、完整组织归属、模型授权和原价格版本；ModelGrantPolicy 增加原生价格快照及原生凭据原始关联的读取，旧资格门禁保留。独立资格发行源、受信 process generation / logical request ID、Main 签名 API / 真实 turn 入口与 LiteLLM hook 仍未接通，生产默认拒绝；不将正文 metadata、线程 ID 或签名持有本身视为完整授权。

本轮 135 项不同测试通过，含 16 项新增真实 PG 测试；覆盖首次激活、并发、错签、撤权、提交前撤回、续接、不可变性和 V050→V051 重复迁移及晚期 DDL 回滚。激活正向运行端资格、价格和 Native API 是明确内部夹具；另有原生 Key / Redis 兼容回归使用仓库既有镜像（实测 core 1.104.2 / enterprise 0.1.71），未执行推理，两者均不代表目标 1.106.0 / 0.1.76 的正式企业授权、CNY 或预算验收。企业授权校验保持原样，付费推理 0 / CNY0.00，原累计上限 CNY1.00 未重置。完整 Goal 继续开放，未暂存、提交或部署。证据见 [真实 turn 激活报告](results/litellm-native-turn-activation-20261016.json)。

定向验证从 `management/backend/` 执行，使用 Java 21 和可访问的 Docker：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=TaskExecutionLimitServiceTest,DesktopCredentialProofTest,ExecutionRuntimeQualificationGateTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeTurnActivationIT,NativeTurnActivationMigrationIT,GatewayRequestHoldIT,GatewayNativeHoldLimitMigrationIT,GatewayRequestHoldMigrationIT,GatewayBindingLeaseIT,TaskExecutionLimitIT,ModelGrantIT,DesktopGenerationPreparationIT,GatewayNativeCredentialIT verify
```


### 2026-10-16 Main 原暂扣请求签名控制落地

已接入原 hold 的 Desktop GET/签名 confirm：Main 私钥核对冻结完整归属和真实 turn；回包丢失后只查原结果，当前合法登录可查本人历史元数据，不能继承旧会话确认权。提交复核当前 Desktop 会话/实例及永久任务归属；确认不携带发送权，实际网关仍须通过 mTLS 与一次发送 CAS。未向 Renderer/preload 暴露控制接口，原 10 秒期限及 UNKNOWN 语义保留。

最终后端 69 项、桌面全量 2,925 项通过，3 项既有跳过；新增 19 个测试方法，typecheck/lint 和发布/原生合约检查通过。早期隔离环境缺失、socket 限制、并发渲染超时及提交来源失效均另行保留，不计通过证据。

生产 Authority、独立运行端/逻辑请求来源、可信真实 turn 调用方、bootstrap/采用链和 LiteLLM 认证 hook 仍待接通；默认缺源拒绝放行。本轮不代表固定企业版本/CNY 正式验收或 T08–T13 全部完成；授权校验、app-server 和暂存区保留，付费推理 0 次，A11 继续延后。详见 [本轮验证记录](results/litellm-native-request-hold-control-20261016.json)。


### 原生凭据网关归属

新 `LITELLM_NATIVE_V1` 凭据在创建意图前需要受控主机配置 `enterprise.ai.native-credential.gateway-service-id`。该服务必须已通过主机运维入口登记为 LIVE 的独立 mTLS 网关身份；不提供面向员工、Main 或模型请求的登记/指定归属接口。运行时复用 `enterprise.ai.native-credential.admin-origin` 和 `enterprise.ai.native-credential.admin-certificate-sha256`，将精确值与原服务/网关一同冻结。更换任一值后不能继续使用原凭据，历史缺失归属的凭据也不会从首次请求或当前配置自动补写；只读历史元数据不因此获得调用权限。

`NativeExecutionCredentialIT` 与 `NativeTurnActivationIT` 使用实际隔离 PG，覆盖同事务冻结/回滚、签发与领取、原证书撤销后的精确清理、历史无归属拒绝及跨网关暂扣拒绝；原生 API、价格和运行资格仍是明确夹具。`GatewayRequestHoldIT` 保留原认证异常阻断回归。该配置不发行独立运行端资格、不证明原生进程来源，也不接通首次无效 Key 的失败路由。完整命令、结果及 V052→V053 迁移证据见[阶段报告](results/litellm-native-credential-gateway-owner-20261016.json)。


### 2026-10-16 首次已知 Key 认证失败、无 hold 的持久拒绝

`GatewayRequestHoldControllerTest` 验证凭据级拒绝路由的严格有界 schema、认证入口和脱敏；`NativeTurnActivationIT` 使用实际 PG 及物理 mTLS 验证无 Authority/无 hold 时原网关拒绝、未知/跨网关拒绝、已撤销 Key 仍可拒绝、重复回执、并发占用及晚期事务回滚。`NativeExecutionCredentialIT` 使用实际 PG/加密 Redis 验证同 generation 新意图/签发/领取阻断和原 Key 精确清理；`GatewayServiceHttpIT` 核对真实 Web、部署与网关连接器隔离。

V054 只追加拒绝记录和发送/交付保护，不提供认证成功、turn 归属或独立运行资格；原生 API、价格和资格仍是明确夹具。独立 PG 另验证 V053→V054、重复迁移及晚期 DDL 完整回滚。生产 LiteLLM hook、真实员工全链及正式企业授权不在本轮通过范围。命令、结果、原始日志和逐资源清理证据见[阶段报告](results/litellm-native-credential-authentication-failure-20261016.json)；付费推理 0 / CNY0.00，原 CNY1.00 上限保持。


### 2026-10-16：固定 LiteLLM 原生认证异常 hook（开发组件）

新增项目自有 ASGI 包与可选派生镜像入口：保留原生启动/认证/预算/企业授权检查，在原生配置加载后注册首位回调。只从实际单个 Bearer Authorization 值计算摘要；正文、metadata 或原生归一化 `api_key` 不能替代实际 Key。实际请求内的认证异常先关闭后续发送，再通过物理 mTLS、CA/主机名及原服务证书固定提交凭据级拒绝；只发送 schemaVersion 和摘要，原 task/generation 由 Java 保留映射决定。同一请求并发失败回调共用原控制请求；HTTP 400 `NATIVE_AUTHENTICATION_TERMINATED` 终止原生 401 刷新重放，SSE 终止事件后不转发后续数据。

固定目标 core 1.106.0 / enterprise 0.1.76 中的原生启动、HTTP 认证、回调及 Router 本地合成 401 已验证；配置重试和 fallback 后仅发送一次本地 Provider 请求。mTLS 回执和正向 admission 仍为明确测试夹具，不能视为真实 Java/PG 或生产运行资格。控制端不可用时中断本次调用，但不伪造持久拒绝；跨 worker/generation 的不确定结果仍须与生产 admission 联验。

本组件的生产 admission 默认拒绝。独立运行端来源、正常首请求确认/发送、已知 Key 的实际签发/过期/撤销、全部流式时序、其他模型入口限制及 Main/native 完整链尚未接通；正式企业授权、CNY 定价/预算验收仍开放。没有部署、暂存或提交，没有改 Codex core/app-server、固定参考源码或授权检查；付费推理仍为 0 / CNY0.00，原累计上限 CNY1.00 不重置。使用及边界见[组件说明](../litellm-runtime/native-policy-v1/README.md)，命令、失败记录与最终结果见[阶段报告](results/litellm-native-authentication-hook-20261016.json)。


### 2026-10-16 原生认证终止至 Java/PG 联合验证

固定 core 1.106.0 / enterprise 0.1.76 镜像中的实际原生 Key，已覆盖删除、过期、封禁后的 Responses 认证失败，并通过项目 Python 回调、物理 mTLS、Java 入口和实际 PostgreSQL 取得原任务/generation 的不可变拒绝回执。数据库拒绝写入回滚时，调用仍中断且没有持久回执；移除注入故障后的显式新请求才写入成功。调用者直接提交已知 Key 摘要无法选中原任务。实际镜像清单及五个策略模块摘要逐例核验。

业务、运行端、价格准备和 Java 侧 Key 映射仍为明确内部夹具；原生 Key 由实际原生管理 API 创建。该结果不代表 Java 真实 Key 签发/交付、独立运行端资格、正常首请求确认/发送、Main/native 完整链或正式企业 CNY 预算验收。生产正常推理继续默认拒绝。Codex core/app-server、参考源码与企业授权检查未改；付费推理累计仍为 0 / CNY0.00，原上限 CNY1.00 不重置。命令、回归结果、失败记录与清理结果见[联合验证报告](results/litellm-native-authentication-mtls-20261016.json)。

## 首期可信 Main 业务准入（V055）

用户已确认首期按现有业务控制调用，独立客户端系统服务与设备/OS/进程证明延期。服务端 `enterprise.ai.execution.admission-profile` 默认为 `TRUSTED_MAIN_V1`；客户端无模式选择入口。原 preparation 冻结准入模式和范围，首期独立证明字段为空，`runtimeQualified` 继续为 false；原独立模式记录保留且不重分类，配置切换不会升级旧意图。

针对性检查包括 `ExecutionAdmissionPolicyTest`、`ExecutionRuntimeQualificationGateTest`、`DesktopGenerationPreparationIT`、`TrustedMainAdmissionMigrationIT`、`NativeTurnActivationIT` 的 `business*` 与独立模式/撤权/提交前复核用例，以及 `EnterpriseContractIT` 的原签名准备/凭据拒绝合同。按既有 integration-tests profile 在独立 PG/Redis 中运行；`EnterpriseContractIT` 显式配置独立模式，以保留原严格来源拒绝的回归。V054→V055 验证真实迁移、重复执行和晚期 DDL 失败回滚，不改历史 SQL。

签名准备的 token 登录和目录、签名凭据的外部 Key coordinator、原生 Key/价格及独立模式正向证据均有明确测试夹具；PG 所有权/约束、签名、防重放、当前授权、turn 激活与一次占用是真实组件。测试不表示实际 Key 签发/领取、生产正常 hook/Main 接线或正式企业 CNY 预算验收完成。命令、精确去重计数、失败与修复记录见[本轮记录](results/litellm-trusted-main-admission-20261016.json)。付费推理累计仍为 0 / CNY0.00，原 CNY1.00 累计上限保留。


## 员工界面至真实 Codex 的隔离 TLS 联调

先在 `desktop-app` 目录完成 `npm run build`，再运行：

```bash
DASWORK_NATIVE_CHAT_REPORT=/absolute/path/to/native-chat-report.json \
  node scripts/verify-enterprise-native-chat.mjs
```

需要 OpenSSL、真实 Electron/safeStorage 及项目锁定的 Codex 平台包。验证器从仓库依赖定位原生二进制，由生产 Main 继续执行版本门禁；不依赖全局 Codex 或 Codex 缓存路径。每个场景使用独立临时目录、随机本机端口与短期 CA，真实原生子进程只信任该测试 CA，不关闭 TLS 校验。结束后回收自身 Electron/native、HTTP/TLS 服务及临时材料；可用 `DASWORK_NATIVE_CHAT_FAILURE_SCREENSHOT` 指定失败截图位置。

四个场景覆盖正常调用、确认回执丢失、turn 不匹配、终止型认证失败。前两项通过生产员工 UI/preload/Main/CatalogService/TaskService/ExecutionIdentity/owner/journal/NativeThreadHost/取密 helper 和真实 app server，核对原提问、Key 实际采用、真实 turn 签名、确认前零上游、向独立本地模拟 Provider 至多一次发送及窗口重载不重发；后两项核对中断且零确认/发送。Main 控制组件不被替换或 spy，持久 owner 采用实际 Electron safeStorage。测试账户/会话核验、Java 服务端准备与凭据/租约、价格和网关 hold 权威为显式夹具，终止认证响应也是夹具；不连接实际 LiteLLM/Java/PG，不证明生产拒绝持久化或正式企业 CNY 预算。原生只读模型探测返回 404，不改变 Main 目录选择。

首期业务准入与独立证明延期保持：`runtimeQualified=false`、`processGeneration=null`；不改 Codex core/app-server 或授权校验。结果见[联调报告](results/litellm-native-chat-integration-20261017.json)，原 CNY1.00 累计上限保持，本测试付费调用为 0。


## 真实网关正常准入与 Java/mTLS/PG 联验

在 `management/backend` 目录运行，镜像须事先构建且与六个当前策略模块摘要一致：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=ExecutionAdmissionPolicyTest,ExecutionRuntimeQualificationGateTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Ddaswork.native.normal-calls=true \
  -Ddaswork.native.normal-image=daswork/litellm-native-runtime@sha256:c6e287d728a74543ca635eff63fe5cdaea89890ec43a72dd02cc6b7b1cfddb7c \
  -Ddaswork.native.authentication-hook=true \
  -Ddaswork.native.authentication-image=daswork/litellm-native-runtime@sha256:c6e287d728a74543ca635eff63fe5cdaea89890ec43a72dd02cc6b7b1cfddb7c \
  -Dit.test=NativeTurnActivationIT -Dfailsafe.failIfNoSpecifiedTests=false verify
```

`businessActualNativeHoldConfirmAndSendOverMtls` 的六项检查只有显式设置 `daswork.native.normal-calls=true` 才执行；默认跳过不能算作通过。覆盖普通成功、流式成功、发送许可已提交但回执丢失、确认前撤权、Provider 401 和任务累计时长到期取消。实际固定原生认证/路由、生产 Java 业务 Authority、mTLS/PG、签名和一次发送占用均参与；Provider 为独立本地 HTTP 服务，只读模型探测明确 404，不提供目录来源。网关 GET 在确认事务尚未提交时返回原已提交快照，不获取确认的全局/行排他锁；仍检查当前身份和原网关归属，不能据此发送。CONFIRM/SEND 的原锁与当前权限重验保持。控制入口先用缺失编号的只读请求检查就绪，不产生 hold 或放宽两秒生产控制期限；网络夹具独立运行，避免原生同步模型探测阻塞自身响应。 业务数据库夹具使用 Hikari 连接池并在每项检查后关闭，与应用的数据源生命周期一致。暂扣事务使用 `SET LOCAL join_collapse_limit=1` 限制按唯一编号查询的连接规划开销；专门的真实 PG 回归核验同一池连接在提交和回滚后均恢复原设置。权限条件及原控制、hold 期限保持。

原生 Key 由实际 `/key/generate` 创建；Java 侧准备身份、主体/价格、签发/已领取元数据仍为明确内部夹具。测试进程签名预置 turn，未接真实 Main/Codex；原生入站使用实际 ASGI 路由，控制端与 Provider 为实际网络。原生 Key 为独立测试 Key，未验收真实业务受限 Key 的签发/交付及原生属性绑定。该结果不代替桌面至 Java/LiteLLM 的同次全链、真实业务 Key 签发/领取、生产 TLS 分发或正式企业 CNY 预算验收。UPSTREAM_FINISHED 仅为传输结果，UNKNOWN 不释放原发送占用。详细结果和失败修复记录见[联验报告](results/litellm-native-positive-mtls-20261017.json)。付费推理累计 0 / CNY0.00，原 CNY1.00 上限保留。


### 实际员工桌面、Java 签名服务与原生 Key 拒绝联验（2026-10-17）

真实员工 React/Lexical、preload/Main、ExecutionIdentity、TaskService、加密 owner、NativeThreadHost 和锁定 Codex 进程现与生产 Java HTTP 控制器及实际 PostgreSQL 串联。Main 用真实私钥登记实例、创建任务、绑定真实原生 thread、签名准备并发起一次 ISSUE；Java 使用生产签发协调器，经证书校验的 TLS 请求固定 core 1.106.0 / enterprise 0.1.76 的真实 `/key/generate`。账户登录传输、主体/组织和模型/CNY 价格观测仍是明确夹具；没有用夹具替代 Main 控制组件、Java 签名/事务/凭据服务或原生管理 API。

受限执行 Key 的真实请求保留员工、直属 Team、Organization、完整祖先 Tags、模型、路由和原绑定 metadata。当前无企业授权，原生在 Tags 授权检查处拒绝。Java 保留原 `ISSUE_UNKNOWN / cleanup=PENDING` 和原签发占用，Main 不进行 CLAIM 或创建 turn，网关不产生 hold/激活，模型推理请求数为零。员工显式核对原调用及窗口刷新后仍保留同一任务、thread、准备和凭据操作；Java 签发 POST 与原生 Key 生成请求均只有一次。未知结果不自动重发、不释放旧执行占用，也不把拒绝显示为成功或零费用。

这是无授权时的真实签发拒绝链，**尚未完成受限业务 Key 的成功签发/交付、实际 Main 至 Java/LiteLLM 的正常推理全链或企业预算验收**。原生 User/Team 只经真实 API 建立基础测试记录，没有伪造 Organization、Tag、预算或企业资格，也没有为该调用另发无限制测试 Key。前一阶段的独立 Key/预置身份正向联验仍按其原夹具范围解读，不能与本次拒绝链拼接为同一次正向验收。

首期继续采用用户确认的 `TRUSTED_MAIN_V1`，按现有会话、任务归属、组织/模型权限、凭据/租约、限额及原生预算控制调用；独立设备/进程证明及客户端系统服务后补，`runtimeQualified=false`、`processGeneration=null`。签名核验只证明当前 Main 业务实例持有登记私钥，不证明独立进程来源。认证异常中断，不修改 Codex core/app-server/rollout-trace、参考源码或企业授权检查。任务终态/停止、工作区/审批、跨代次续聊及正式授权/CNY 预算仍开放；A11 延期，AT-PIPE/AT-BUNDLE 发布门禁保持，付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。结果与具体夹具边界见[本次联验记录](results/litellm-native-desktop-java-20261017.json)。


从 `desktop-app` 完成 `npm run build` 后，在 `management/backend` 执行下列显式联验。需要 Java 21、Node、Docker、OpenSSL、真实 Electron/safeStorage、已安装的项目 Codex 平台包，以及预先构建且六个策略模块摘要匹配的固定镜像。测试自动启动独立 PG/Redis/原生 TLS 服务、短期测试 CA 和随机回环 Java 端口，账户 token 为本次隔离夹具；不使用共享数据库、私有交接文件或关闭 TLS 校验。

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NoUnitTestsForNativeDesktopJava -Dsurefire.failIfNoSpecifiedTests=false \
  -Ddaswork.native.desktop-java=true \
  -Ddaswork.native.desktop-java.node=node \
  -Ddaswork.native.desktop-java.image=daswork/litellm-native-runtime@sha256:c6e287d728a74543ca635eff63fe5cdaea89890ec43a72dd02cc6b7b1cfddb7c \
  -Dit.test=NativeTurnActivationIT#businessActualEmployeeSignsJavaPreparationAndRetainsNativeKeyRefusal \
  -Dfailsafe.failIfNoSpecifiedTests=false verify
```

默认未开启此用例时的跳过不计通过。本用例明确验证无企业授权的拒绝结果；具备授权的目标环境应另执行成功签发/领取与企业预算验收，不应修改该拒绝用例让失败冒充通过。独立 Node 验证器 `scripts/verify-enterprise-native-java.mjs` 由 Java 夹具自动调用；含临时账号 token 的输入文件仅在所属测试目录内按 0600 创建，结束后删除。持久报告只保留路由计数、业务元数据、摘要和脱敏的 Key 约束，不记录 token、私钥、Key 材料或请求/响应正文。验证结束后关闭所属 Electron/native、Jetty、PG/Redis 与短期 TLS 材料。


### 签名代次封禁与 Main 原生结果回执（2026-10-17，后端阶段）

首期仍按用户确认的 `TRUSTED_MAIN_V1` 执行业务控制，独立设备/进程证明与客户端系统服务延期；`runtimeQualified=false`、`processGeneration=null`，Main 签名只证明当前登记业务实例持有私钥。会话、永久任务归属、组织/模型权限、凭据/租约、非金额限额及原生预算检查继续保留。

新增 Java 签名生命周期合同 `DESKTOP_GENERATION_LIFECYCLE_V1`：`STOP` 记录原任务/代次的单向封禁，`NATIVE_TERMINAL` 保存 Main 报告的原 native thread/turn 与 COMPLETED/FAILED/INTERRUPTED。操作绑定原准备编号、完整原意图、当前会话及登记实例，挑战限时 60 秒且每会话最多 8 个待签名请求；签名只消费一次，重复或丢失响应后 GET 原操作，不更换意图或另建执行。停止允许当前永久所有者在模型授权撤回后收紧旧权限；原生结果必须来自原准备会话/实例。尚未激活的失败 turn 可记录为 MAIN_REPORT，不能补造网关激活或独立证明。

V056 将封禁回执与原签名消费、未发送 hold 的 CANCELLED、已领取发送权的 UNKNOWN 及审计写在同一事务中。网关新观察/确认/发送领取和原生凭据 ISSUE/交付写入均拒绝该代次；凭据撤销与原元数据查询继续可用。停止与领取并发时，以原领取事务的先后为准：先领取的请求保留一次发送占用及 UNKNOWN，不能从停止回执推导上游未发送。UPSTREAM_FINISHED 仍不能清除累计/未决占用。

回执 `fenceRecorded` 仅表示该原操作的封禁已记录；原生结果来源明确为 MAIN_REPORT，任务闭合 UNCONFIRMED、上游停止 UNKNOWN、费用结算 UNKNOWN。此阶段保留 task/generation 原状态与累计时间/次数，不自动 CLOSED、不释放未决调用、不开放新代次。**当前 Main/员工停止流程尚未自动调用本合同，后续须接线与同次联合验证；不能据此宣称桌面停止全链或任务终态已完成。** 没有新增 A11、正文归档或金额账本，没有修改 Codex core/app-server/rollout-trace、固定参考或企业授权校验；有效企业授权、受限业务 Key 正向全链、正式 CNY/预算与发布门禁继续开放。

验证命令、夹具边界、早期失败及回收记录见[后端生命周期报告](results/litellm-native-generation-lifecycle-20261017.json)。付费推理累计 0 / CNY0.00，原累计上限 CNY1.00 不重置；没有部署、暂存或提交。


### Main 停止与真实原生终态签名上报（2026-10-17）

本节更新前节“Main 尚未自动调用生命周期合同”的实现状态。生产 TaskService 现在将员工停止与实际原生终态接入 `DESKTOP_GENERATION_LIFECYCLE_V1`；Main 私有 owner 文件先原子保存完整意图、原准备/任务/代次/thread/turn、会话及实例，再获取挑战与签名。同一代次同一动作只能保留一个原操作，所有控制编号共享本地唯一命名空间。原回执不可替换；较早的准备/清理快照不能擦除并发保存的生命周期记录。

员工停止在原停止意图保存后立即撤销本地确认和凭据使用能力，不等待远程上报或原生进程退出。已知准备且当前登记业务实例可用时立即尝试 STOP；签名、网络或来源不可用时保留未确认，不能宣称服务器封禁成功。停止时仍在返回的原准备回执也会保留，原工作流结束后对它封禁，不能继续 ISSUE/CLAIM 或启动新 turn。上报失败不阻止原清理操作；重复停止、窗口刷新或登录恢复均不重新签名，也不换号补执行。

只有生产原生执行路径已经保存实际 `COMPLETED/FAILED/INTERRUPTED` 及实际 turn ID，原会话/实例仍有效时才创建 `NATIVE_TERMINAL`；本地中断、进程丢失或缺少结果仍为 UNKNOWN，不补造终态。当前合法永久所有者可以 GET 已保存的原操作，核对未收到的回执；丢失签名 POST 响应后也只 GET 原操作，没有自动重签或正文重发。所有生命周期 API 与持久元数据均属于 Main，不新增 Renderer 原始控制/签名入口或私钥出口。

首期继续按用户确认的 `TRUSTED_MAIN_V1` 和现有账号、会话、永久任务归属、组织/模型权限、凭据/租约、限额及原生预算控制调用。独立设备/进程证明与客户端系统服务延期，`runtimeQualified=false`、`processGeneration=null`；Main 签名不能视为独立进程证明。回执的代次封禁和 MAIN_REPORT 结果不能证明任务闭合、Provider 停止或费用结算；相关状态仍为 UNCONFIRMED/UNKNOWN，不释放未决占用或开放新代次。

本轮桌面原生验证使用明确的本地业务权威和 TLS 网关/Provider 夹具，不能等同于生产 Java/PG、LiteLLM 企业授权或受限业务 Key 同次正向全链验收。Java 后端逻辑与 V056 未在本轮改动，先前真实 PG 结果保留各自范围；任务权威闭合、跨代次续聊、工作区/审批、正式企业 CNY/预算及 AT-PIPE/AT-BUNDLE 发布验收仍开放。A11 继续延期；认证异常中断，不修改 Codex core/app-server/rollout-trace、固定 LiteLLM 参考或企业授权校验。付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置，无部署、暂存或提交。

命令、具体验证结果、失败修复与证据边界见[Main 生命周期接线报告](results/litellm-native-main-lifecycle-20261017.json)。

桌面候选代码验证使用：

```bash
npm --prefix desktop-app run lint
npm --prefix desktop-app run typecheck
npm --prefix desktop-app test
npm --prefix desktop-app run build
node desktop-app/scripts/verify-enterprise-native-chat.mjs
```

最后一项要求本机允许启动 Electron、锁定 app-server 与本地 HTTP/TLS socket，并提供真实 OS safeStorage。验证器故意丢弃已提交的生命周期 POST 响应，检查 Main 仅 GET 同一操作、原生终态与原 turn 一致、重载不重签；该权威服务是显式夹具。定向单元覆盖停止/终态并发、晚到准备回执、原子持久化、错误挑战/回执、存储失败及注销。请保留失败记录，不能通过降低生产校验来适配受限运行环境。

本轮完整单元检查使用 `npm --prefix desktop-app run test:unit -- --maxWorkers=2`，随后分别完整运行 `test:release-contract`、`test:reference-analysis`、`test:codex-verifiers`；只限制测试并发，不修改生产/测试超时，不筛除用例。最初沙箱运行记录 socket/进程权限失败；允许本机能力后的默认并行运行出现两项既有超时并中断退出，均保留日志。最终以完整低并发结果和单独真实原生联验为准。


### 真实 Main/Java 停止及丢失回执联验（2026-10-17）

生产员工界面在真实受限 Key 签发被固定 LiteLLM 企业 Tags 授权检查拒绝后，请求停止同一原调用。Main 使用真实登记私钥与加密 owner 中的原准备/任务/代次/thread，经过生产 Java 生命周期控制器、签名核验与实际 PostgreSQL 事务保存 STOP 封禁。测试在获取停止挑战前撤回模型授权，确认当前合法永久所有者仍可收紧旧执行权限，并继续原凭据撤销。

本轮测试传输层故意隐藏一次已提交的成功回执；Main 只 GET 同一生命周期操作。员工核对及窗口重载后，原任务、thread、准备、停止、生命周期和清理编号/意图不替换；签名 POST、Key 签发和凭据撤销各一次，没有 CLAIM、新 turn、hold 激活或模型推理。原 ISSUE_UNKNOWN 证据保留，凭据业务撤销为 REVOKED，原生清理仍为 PENDING；原 generation 保持 PREPARED，封禁不能视作任务 CLOSED、Provider 已停或费用结算完成。

首期继续采用 TRUSTED_MAIN_V1，独立设备/进程证明及客户端系统服务延期，runtimeQualified=false、processGeneration=null。账户登录传输、主体/模型价格观测及故障注入为明确夹具；Main、Java 控制器/签名/事务、PG/Redis 和固定 LiteLLM 管理 API/企业授权拒绝为真实组件。本轮不证明成功受限 Key 的交付/采用、真实 Main 成功 turn 终态至 Java 的同次链路、正常推理与企业 CNY 预算验收。任务权威闭合、跨代次续聊、工作区/审批及 AT-PIPE/AT-BUNDLE 发布门禁继续开放；A11 延期，不改 Codex core/app-server/rollout-trace、参考源码或授权检查。付费调用累计 0 / CNY0.00，原 CNY1.00 上限不重置。

具体命令、结果、源码及清理证据见[真实停止联验报告](results/litellm-native-desktop-java-stop-20261017.json)。

```bash
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=DesktopGenerationLifecycleProofTest -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessActualEmployeeSignsJavaPreparationAndRetainsNativeKeyRefusal+businessLifecycle*' \
  -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.desktop-java=true \
  -Ddaswork.native.desktop-java.node=node verify
```

先按前节构建桌面 renderer/preload，确保 Node 22、Java 21、Docker、本机 Electron/safeStorage 和锁定原生包可用。该检查使用固定镜像及独立 PG/Redis，不配置外部付费 Provider；故意丢失回执和撤回模型权限只存在于测试 HTTP filter。生产业务校验、超时与企业授权检查不变。当前仅测试代码及验证文档变更，前轮 3325 项桌面单测与 89 项合同检查保留各自源码范围，本轮不重复计数。


### 2026-10-17：真实 Main 原生终态至 Java/PG 联验

本节更新“Main 实际 turn 终态尚未接到 Java/PG”的验证状态。新增显式启用的集成用例：真实员工 UI/preload/Main、OS safeStorage 与固定 Codex 原生进程，使用当前 PG 桌面会话，经真实 Java HTTP 控制器完成公钥注册、任务创建、模型授权查询和代次准备；原生实际终态由 Main 持久保存意图后签名，Java 核验并事务写入挑战消费、原回执、代次封禁与审计。

完成和确认响应丢失场景各产生一次本地 Provider 响应，认证终止场景产生真实 FAILED、无上游发送；错误 turn 场景保持 UNKNOWN，不生成生命周期签名或回执。代理故意丢弃 Java 已提交的生命周期成功响应，Main 仅 GET 原 operation 查回；员工核对与窗口重载不重复挑战、签名或原生请求。

**这仍是限定范围的终态上报联验。** 登录身份/传输、主体与价格观测、bootstrap、凭据签发/交付、TLS 网关 hold/确认/发送及本地 Provider 是明确夹具。真实 Java 原准备凭据保持 ISSUING，无原生指纹、交付记录或物理签发时间；PG 无 hold/activation/attempt，未补造 native turn 激活绑定。已接受结果只记 MAIN_REPORT：代次封禁已记录，task 仍 READY、generation 仍 PREPARED，任务闭合 UNCONFIRMED、Provider 停止与费用结算 UNKNOWN。不能用此结果替代成功受限业务 Key、Main/Java/LiteLLM 同次正常调用或正式企业 CNY 预算验收。

首期继续 TRUSTED_MAIN_V1：依当前账号、会话、永久任务归属、组织/模型权限、凭据/租约、限额及原生预算控制调用；独立设备/进程证明和客户端系统服务延期，runtimeQualified=false、processGeneration=null。认证异常中断，不改 Codex core/app-server/rollout-trace、固定 LiteLLM 参考或企业授权校验；A11 延期、AT-PIPE/AT-BUNDLE 门禁保持。任务权威闭合、后续代次、工作区/审批及具备有效企业授权的受限 Key/CNY 预算验收继续开放。付费调用累计 0 / CNY0.00，原 CNY1.00 上限不重置。

本轮不修改生产实现或迁移；具体测试、命令、资源回收和来源限制见[真实终态联验报告](results/litellm-native-main-java-terminal-20261017.json)。


### 2026-10-17：Main 原连接的纯文本活动核对

首期继续采用 TRUSTED_MAIN_V1，独立设备/进程证明与客户端系统服务延期；Main 签名仅证明已注册业务私钥持有，runtimeQualified=false、processGeneration=null。认证异常中断，Codex core/app-server/rollout-trace 与 LiteLLM 企业授权校验保持。

Main 在原生已知终态返回前，使用原活动连接只读核对原 thread 元数据、完整 turn 分页、后台终端及再次元数据。原生 turn/start 的设置通知仅在模型、Provider、隔离目录、审批 never 与只读/无网络沙箱逐项匹配 Main 本次指定值时接纳，其他设置变化保持未知。当前只接纳原隔离 thread 的唯一 turn、完整纯文本 item、idle 且无选中环境/父线程/分叉的记录；订阅中观察到的 item 必须全部出现在同一完整记录里。工具/命令/MCP/协作者、压缩/回退、额外 turn、缺页、重复/缺失 item、后台终端、失去当前业务资格或核对期间活动变化，均保留活动证据缺失，不生成“空列表即闭合”的结论。

通过核对后，Main 将 `MAIN_NATIVE_TEXT_ACTIVITY_V1` 的原 thread/turn、已知终态、item 计数及仅含 ID/类型的 SHA-256 摘要，与原终态一起原子写入加密 owner journal；不保存原生正文、工具参数/输出或 API Key，也不增加 Renderer 原始 RPC 或模型请求采集链。已存证据不可改写或移除，错误 turn/UNKNOWN 不可晋升；读取失败不重开 turn、不重试推理，原终态仍按实际结果记录。

**此记录仅是后续业务闭合的前置材料。** 目前未提交新的服务端闭合签名/回执，未关闭 PG 代次/计时，未释放未知发送、失败或金额占用，也未开放后续代次。还需将原生命周期回执、实际激活/凭据交付、未决调用与工具冲突一起在服务端核对，再实现明确用户输入触发的下一代次和跨代次累计限额。后台列表为空本身不能证明远端/脱离进程的副作用已停止，Provider 停止及费用结算继续 UNKNOWN。成功受限业务 Key、Main/Java/LiteLLM 同次正常调用、有效企业授权下 CNY 预算，以及工作区/附件/审批和发布门禁仍未验收；A11 延期、AT-PIPE/AT-BUNDLE 门禁保持。

本轮测试、真实原生验证的夹具范围、清理及累计 0 次付费调用 / CNY0.00（原 CNY1.00 上限未重置）见[Main 活动核对报告](results/litellm-native-main-activity-20261017.json)。


### 2026-10-17：纯文本代次闭合集成检查

新增 `DesktopGenerationClosureProofTest`、`DesktopGenerationClosureMigrationIT` 和 `NativeTurnActivationIT#businessClosure*`。使用真实隔离 PostgreSQL 检查 V056→V057 升级/重复/DDL 回滚、规范签名、原凭据领取/激活/发送来源、计时冻结、累计占用保留、并发/重放、不可变拒绝、原回执 GET，以及审计/提交前撤权时全事务回滚。活动摘要是明确的 Main 元数据夹具，未调用真实 Main 闭合或企业 LiteLLM，不代表生产授权或预算验收。

在 `management/backend` 运行：

```sh
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=DesktopGenerationClosureProofTest,DesktopGenerationLifecycleProofTest,TaskExecutionLimitServiceTest -Dsurefire.failIfNoSpecifiedTests=false '-Dit.test=DesktopGenerationClosureMigrationIT,NativeTurnActivationIT#businessClosure*' -Dfailsafe.failIfNoSpecifiedTests=false verify
```

同时按改动影响回归 TaskExecutionLimitIT、DesktopGenerationPreparationIT 和原生命周期/业务准入/激活场景。命令、来源哈希、失败修复和资源回收见 [服务端闭合报告](results/litellm-native-generation-closure-20261017.json)。累计付费调用保持 0 / CNY0.00，原 CNY1.00 累计上限未重置。


### 2026-10-17：Main 闭合接入验证

`EnterpriseGenerationClosure.test.ts`、Main identity/TaskService/owner journal、shared/UI 用例覆盖规范签名、原终态与活动绑定、先落盘再挑战、一次提交、丢回执/重启 GET、不可变拒绝、旧更新保护、全局操作编号碰撞及脱敏状态。桌面基线包括完整 unit、串行真实 Git、release/reference/verifier 合同、lint、类型检查与构建。

`node desktop-app/scripts/verify-enterprise-native-chat.mjs` 在构建后运行真实 Electron/Main/固定原生进程，闭合回执使用明确本地权威夹具，成功场景故意丢回执后只 GET。`NativeTurnActivationIT#businessActualMainReportsNativeTerminalToJava` 开启既有 `daswork.native.desktop-java-terminal=true` 后使用实际 Java HTTP/PG；成功文本的原推理凭据仍是夹具，实际闭合必须得到不可变 SOURCE_UNAVAILABLE 拒绝并保持 OPEN/READY/PREPARED，认证错误/错 turn 无闭合意图。与原服务端 businessClosure 场景回归核对，不计 LiteLLM/企业授权/CNY 验收。

具体命令、来源摘要、测试结果、夹具范围、资源清理及累计付费 CNY0.00 / 原累计上限 CNY1.00 见 [Main 闭合验证报告](results/litellm-native-main-closure-20261017.json)。

### 2026-10-17 后续代次准备回归

`NativeTurnActivationIT` 的 `businessContinuation*` 用例覆盖同一任务两代准备/真实 PG 激活/闭合、原冻结累计限制、当前会话/模型撤权、并发、失败回滚、原 HTTP 回执与重放、跳代和旧 turn/凭据拒绝。`DesktopGenerationContinuationMigrationIT` 验证 V057 到 V058、重复迁移和失败时所有函数/约束/索引/迁移记录的原子回滚。测试使用隔离 PostgreSQL/Testcontainers；原生 Key、价格和活动来源是明确夹具，不启动付费推理、不替代正式企业验收。

在 `management/backend` 可运行：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=DesktopGenerationProofTest,TaskExecutionLimitServiceTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessContinuation*,DesktopGenerationContinuationMigrationIT' \
  -Dfailsafe.failIfNoSpecifiedTests=false verify
```

Desktop 的 Main 合同测试覆盖后续回执必须匹配签名上一代及原版本、缺前代闭合字段拒绝、POST 丢回执后只查原 GET；完整 lint/typecheck/test/build 仍按仓库基线执行。本阶段未接入员工后续输入与原生多代执行，不能凭服务端/合同测试关闭该验收项。真实受限 Key、企业授权/CNY、工作区/审批及发布门禁继续开放。[本轮验证报告](results/litellm-native-generation-continuation-20261017.json) 区分已验证组件、夹具与未完成项。

### 2026-10-17 Main 多轮 owner 校验

`EnterpriseTaskService.test.ts` 的新增用例通过原单轮工作流夹具形成闭合来源，再验证追问原子追加、同编号回放与异内容拒绝、并发唯一追加、全 owner 编号预留、旧快照保留、配置先意图后回执、所有权/网关范围、第二/第三轮连续闭合记录和本轮 authVersion 选择。新记录不触发第二次签名、Key 发放、原生 thread 或 turn。旧桌面/原生兼容回归与新增多轮单元测试分别记录。

这是 Main 持久化前置验证，不证明实际第二轮原生执行或真实受限业务 Key/CNY 企业预算；生产续聊编排、独立通道/进程缓存、原 thread 恢复及员工入口继续开发。测试失败、修复和最终来源摘要见 [验证记录](results/litellm-native-chat-continuation-owner-20261017.json)。

### 2026-10-17 原生纯文本历史快照

新增 Main 私有快照的 digest/计数/编号/类型/排序/观察子集校验与原子终态保存测试。原闭合快照用于完整升序历史核对；覆盖原轮篡改、工具/额外轮次/分页、上下文失效、读失败不重试，以及当前终态加原历史的纯文本活动采集。快照仅保存元数据，不含原提问/回答正文，不能当作正文完整性或独立进程证明。

真实 Electron/固定原生的现有单轮场景增加加密 owner 中快照持久化、原 V1 摘要复算和只读回放不变断言。两轮匹配仅是单元夹具；生产 resume、员工第二轮、真实受限业务 Key 和企业授权预算尚未验收。初次本地编辑/沙箱失败、修复与最终验证范围见 [报告](results/litellm-native-text-history-20261017.json)。

### 2026-10-17 原 thread 的新进程/凭据缓存恢复

新增 `node desktop-app/scripts/verify-enterprise-native-resume.mjs`（从仓库根目录执行；需 desktop 依赖、固定原生包、POSIX 和 openssl）。独立本地 TLS fixture 使用临时 CA 签发服务器证书并保留认证，直接运行生产 Main native host/helper 和固定原生进程。同 thread 三轮断言包含：完整前文、三枚不同测试 Key/cache、每缓存一次 turn、恢复不发推理、原配置不变/不创建新 home、旧进程回收，以及 registry 重启后的冷读连接先关闭再恢复；最终全部进程和监听回收。

恢复单元测试覆盖输入范围、并发唯一胜出、失效上下文、已知旧快照、未知回执 tombstone、禁止原缓存第二次 turn、读取串行以及固定原目录 local 环境的 ID/cwd/root/额外字段核对。实际闭合链选择与业务授权仍是夹具；TaskService/员工续聊、真实 Java/LiteLLM 业务 Key、CNY 预算、工作区工具和发布门禁未验收。各次早期失败、临时元数据诊断与最终无诊断包装验证见 [报告](results/litellm-native-thread-resume-20261017.json)。

### 2026-10-17 Main 同任务三轮编排

新增 `node desktop-app/scripts/verify-enterprise-native-chat-continuation.mjs`（仓库根目录执行；需 desktop 依赖、固定原生包、POSIX 与 openssl）。它直接运行生产 TaskService/identity/catalog/owner journal/native host/helper 与固定原生进程，经过真实本地 HTTP/TLS 夹具完成三次签名准备、领取、首请求确认和原闭合回执恢复。断言同任务/thread、每轮不同 Key、全部前文、旧进程退出、原请求重放零副作用和旧前驱拒绝。

业务账号/权限/任务/Key/预算及 Provider 响应为明确网络夹具；codec 只编码，不代替独立真实 Electron safeStorage/单轮界面回归。脚本不接员工追问 IPC/UI，不证明 Java/PG/LiteLLM 业务 Key 或正式企业预算。Main 单元覆盖三轮操作映射、只读重放/重启、并发、未知配置/恢复、旧记录缺快照、任务版本变化、会话失效、当前轮停止及各数组容量边界。首次真实联验漏做显式模型选择而拒绝，补齐后通过；早期回归失败与修复也保留。详见 [阶段报告](results/litellm-native-chat-taskservice-20261017.json)。

### 2026-10-17 员工多轮真实原生联验

在仓库根目录执行 `node desktop-app/scripts/verify-enterprise-native-chat-followup.mjs`；先安装 desktop 依赖并构建，需固定原生包、真实 Electron safeStorage、POSIX 与 openssl。脚本运行实际员工 Renderer、preload、白名单 IPC、生产 TaskService/identity/catalog/journal/host/helper 和固定原生进程；每个场景显式选择模型后从界面连续输入三轮。新增 `success`、`lost-admission-ack`：后一场景仅在隔离 Electron 测试注册器中丢弃一次实际持久受理回包，不替换生产服务或增加生产测试模式。验证同任务/thread、每轮不同夹具 Key/签名首请求确认、原终态/闭合、前文、全部轮次显示、刷新/列表/恢复零新副作用与进程回收。

业务会话/权限/任务/凭据/闭合权威及 TLS 网关/Provider 响应均为明确本地网络夹具，不证明真实 Java/PG/LiteLLM 业务 Key、有效企业授权或实际 CNY 结算。正文只回放原 RAM journal，Main 重启/保留容量导致缺失时如实显示不可用；不扩展 A11 正文链。现有单轮拒绝/认证异常/丢确认回包和独立 Main/原生三轮脚本继续回归。检查结果及失败修复如实记录在 [阶段报告](results/litellm-native-chat-followup-20261017.json)。

## 原生模型精确删除接口合同

2026-10-17 新增原 deployment 精确删除及回执丢失只读恢复；这只是底层接口合同，持久删除占用/引用排空/原生退役 worker 与公开退役入口仍待完成。目标测试使用固定 core 1.106.0 / enterprise 0.1.76 安装镜像及已披露成本重放补丁，保留企业授权检查，使用隔离 PG/TLS、合成凭据与价格，无 Provider 推理。

从 `management/backend/` 执行，需 Java 21、Docker 和已按 `management/litellm-runtime/` 构建的固定镜像：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NativeModelApiAdapterTest,NativeCredentialApiAdapterTest,NativeModelCostApiAdapterTest -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeV1SourceContractIT,NativeModelRegistrationIT,ModelRetirementMigrationIT -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.source=true -Ddaswork.native.target-runtime=true -Ddaswork.native.cost-replay-patch=true verify
```

`NativeModelApiAdapterTest` 注入真实 TLS 下的错 ID/配置漂移、回执丢失、认证错误和规范/非规范不可见结果。`NativeV1SourceContractIT` 的同路由双部署用例核对原 ID 删除、后继 ID 及实际有效成本保留、原生数据库行与本进程可见性；GET 的 `NOT_VISIBLE` 不作为数据库删除/全 worker 静止证明。完整结果见 [验证报告](results/litellm-native-model-delete-20261017.json)。

## 原生模型退役引用与并发保护

2026-10-17：V059 扩展当前原生引用 census 和 READ COMMITTED 根锁/提交门禁；不新增 DELETE 权限或原生退役 worker。使用 Java 21、Docker 与隔离 PostgreSQL，无 LiteLLM/Provider 调用。外部原生元数据与 ACK 为明确夹具，公开服务仍拒绝未核验原生退役；不算企业预算或真实业务 Key 全链验收。

从 `management/backend/` 执行：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeRetirementReferencesMigrationIT,NativeModelRegistrationIT,ModelRetirementMigrationIT,NativeTurnActivationIT#businessRetirement*+businessAuthorityUsesRealPgScopeAndMainConfirmationWithoutIndependentProof+businessClosureFreezesOriginalClockButRetainsEveryCallAndUnknownFee+businessContinuationCarriesUnknownCallsAcrossTwoActualActivationsAndRejectsThirdGeneration -Dfailsafe.failIfNoSpecifiedTests=false verify
```

覆盖原模型未知发送/迟到 ACK、hold/Key 交付/代次计时依赖、HTTP 结束与闭合后的未知占用、直接 SQL 并发、提交回滚、不支持的快照隔离级别、历史排空退役与 V058→V059 升级/回滚。当前 70 项通过；测试容器核对回收。详见 [验证报告](results/litellm-native-retirement-references-20261017.json)。

## 原生退役原始目标与持久删除占用

2026-10-17：V060 与内部 NativeModelRetirementIntentRepository 核对全部原创建来源，冻结原目标并持久封闭新引用；未接公开 handler/页面，不授物理 DELETE。真实 PostgreSQL、显式 native API mock 与退役 operation SQL 夹具；无 Provider 调用。

从 `management/backend/` 执行：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeRetirementIntentMigrationIT,NativeRetirementReferencesMigrationIT,NativeModelRegistrationIT,ModelRetirementMigrationIT,NativeTurnActivationIT#businessRetirement*+businessAuthorityUsesRealPgScopeAndMainConfirmationWithoutIndependentProof+businessClosureFreezesOriginalClockButRetainsEveryCallAndUnknownFee+businessContinuationCarriesUnknownCallsAcrossTwoActualActivationsAndRejectsThirdGeneration -Dfailsafe.failIfNoSpecifiedTests=false verify
```

当前 93 项通过，包括多部署、迟到 ACK、创建未知、未发送取消、遗漏目标整体回滚、实际根锁竞争、永久封锁、隔离级别、历史旧退役和 V059→V060 升级/回滚。测试资源核对回收；[验证报告](results/litellm-native-retirement-intent-20261017.json)保留每轮来源、结果和故障修正。

## 原生逐目标一次删除记录与只读恢复

2026-10-17：V061/NativeModelDeletionRepository 保留原目标唯一发送记录、原 ACK 与独立本机观察。内部元数据组件不授实际 DELETE；可信服务集合/排空来源和公开 worker 仍待接入，既有最终退役阻断不变。

从 `management/backend/` 执行：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeModelDeletionMigrationIT,NativeRetirementIntentMigrationIT,NativeRetirementReferencesMigrationIT,NativeModelRegistrationIT,ModelRetirementMigrationIT -Dfailsafe.failIfNoSpecifiedTests=false verify
```

本轮 99 项通过：真实隔离 PostgreSQL，原生 API/删除 ACK/观察为明确合成夹具，退役 operation 为显式 SQL 夹具。没有实际 DELETE、Provider 调用或企业授权绕过。并发/不可变性/租约回收/迟到 ACK/观察语义及 V060→V061 升级回滚见 [验证报告](results/litellm-native-delete-claim-20261017.json)。测试资源核对回收。

## 原生进程停流与处理器来源

2026-10-17：可选 ASGI 入口提供 PROCESS_LOCAL_HANDLERS；只保留已接业务控制的 Responses 推理及固定原生管理合同，关闭其他推理/异步/WS 路由并拒绝 background。进程停流单向绑定原身份，异常/取消留未知，不授全实例/费用/退役成功。

68 项最终镜像 Python 检查、60 项 Java TLS 适配器回归及 10 项实际 native 联验通过。新 NativeProcessControlIT 从 management/backend 使用 -Pdev,gen,integration-tests、-Dit.test=NativeProcessControlIT、-Ddaswork.native.process=true 和显式 -Ddaswork.native.process-image=<已固定本地镜像ID> 运行；默认跳过不算通过。新用例无 DB/Provider；既有原生 Key/mTLS/PG 正常/异常路径仍包含明确业务夹具及合成本地上游，不能替代真实业务 Key 同次成功或企业预算验收。来源边界、早期失败修复、镜像和回收见 [报告](results/litellm-native-process-quiescence-20261017.json)。

### 2026-10-17 原进程停流的持久记录与重启恢复

V062 与 NativeProcessQuiescenceRepository 在独立事务提交后才返回一次发送机会，永久绑定原进程、原 HTTPS/pin 通道和原停流意图；同进程不能通过换地址/证书另建意图。ACK、后续观察和 UNKNOWN 分别追加且不可改写，直接 SQL 同样核验原进程/原意图、非负计数及本进程排空算式。业务外层事务、提交失败都不能取得发送机会。

内部 NativeProcessQuiescenceService 先核对预期原进程，再保存意图，只发送一次。回执丢失、后端重启或“已提交但尚未发送”恢复后均只读原进程；即使仍为 ACCEPTING 也不重发。原证书通道改变仅保留 UNKNOWN，同地址重启的新进程也不能被旧意图重新定位或停流。现有可选管理配置只装配内部 bean，构造时不查库或发网络请求；没有公开停流命令、定时调用或退役 worker。

本轮 65 项 Java 单元/TLS/装配检查、16 项真实 PostgreSQL 日志与并发/提交/恢复检查、3 项 V061→V062 重复升级及末尾 DDL 失败回滚、1 项真实固定 LiteLLM HTTPS/PG 停流重启联验通过，共 85 项。实际运行时在同一证书地址启停两次，并核验固定版本、运行清单和七个策略模块；只增加控制端 PG，原生仍为空模型配置、无原生 DB/Provider/业务 Key。丢回执等数据库场景使用明确原生响应 mock；不能据此关闭真实受限 Key 同次正向调用或企业预算验收。初次新测试变量重名的编译失败已保留并修正，最终结果和资源回收见 [验证报告](results/litellm-native-process-journal-20261017.json)。

该服务在服务端管理网关使用，与已延期的客户端独立证明服务不同。来源仍只覆盖 PROCESS_LOCAL_HANDLERS，不证明完整实例清单、替换实例处置、原创建发送者静止、Provider 结束或费用结清；既有 NATIVE_MODEL_*UNVERIFIED/UNRECONCILED 退役门禁不变。下一步接可信运维实例来源和原创建/执行/费用排空，再接生产退役命令、worker 和管理页面；四组剩余目标继续开放。首期 TRUSTED_MAIN_V1、独立证明/A11 延期及认证异常中断保持，不改 Codex core/app-server/rollout-trace 或企业授权校验；无部署、生产迁移、模型 DELETE、暂存或提交，累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。


### 2026-10-17：Main 工作区选择与永久任务绑定

员工首轮可选择本机目录及只读/可写模式，或显式取消。Renderer 只提交 Main 返回的原选择 ID，不能提交目录或在后续轮次换工作区。Main 在选择前后核验当前会话，绑定真实规范目录、device/inode、企业/主体/会话及期限；选择一次消费，取消、重选和会话变更使原编号失效。本地取消不依赖远端可用性。原同 ID 重放必须匹配原选择，先保存加密永久 owner 再产生原生/控制副作用，工作区之后不可追加、删除或改绑。历史/列表只向原归属界面展示目录和模式。

这是工作区接线的首个实现阶段：**当前仍仅支持文本聊天，未开放文件、命令、附件、MCP 或工具审批。** 原生保留私有 cwd、空 environments/dynamicTools 与既有沙箱；目录选择不是执行许可。后续受控工具仍须核验当前业务授权、原目录身份、执行前后治理、单次操作确认及 OS 沙箱，不能直接将目录选择当成全部治理通过。

桌面 lint、类型检查与构建通过。完整单测首轮 3,609 项通过、3 项既有跳过，唯一失败为未改动 Git 文件读取用例超过原 5 秒期限；保留失败日志，随后整个原文件 3 项隔离复验通过，未提高期限。npm test 因首段非零退出未继续的发布合同、参考分析、Codex verifier 三组已分别补跑通过；不将原 npm test 退出码改写为成功。实际联验还发现并修复了企业长页面垂直居中导致顶部按钮进入窗口拖动区的问题；仅已登录工作区改为顶端对齐，最终布局另经 Entry/ChatPanel 测试、lint/types/build 和真实点击验证。完整单测记录对应布局修正前的同一业务源码，未以窄复验改写该首轮失败。真实 Electron/OS safeStorage/固定原生进程分别验证只读、可写绑定下三轮显式文本对话及 reload/只读恢复；OS 目录选择结果、账号和业务权威/HTTPS 网关/Provider/闭合回执是明确夹具，不是实际 Java/LiteLLM 企业正向验收。目录替换、会话切换、取消/一次消费及永久 owner 不可改绑另有当前源码回归。详见 [阶段验证报告](results/litellm-native-workspace-binding-20261017.json)。

四组剩余目标保持：真实受限 Key 同次成功与权威结果/费用、诊断/激活/退役/管理页面、工作区文件与附件/工具审批/活动核对及 AT-PIPE/AT-BUNDLE、有效企业授权下 CNY 预算/缓存/撤权/清理。独立客户端证明服务与 A11 延期；认证异常中断，不改 Codex core/app-server/rollout-trace、固定参考或授权校验。本轮无部署/生产迁移、暂存或提交；累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。


### 2026-10-17：固定 AGT 策略适配与当前权威绑定加载基础

W04-1 新增 Main 策略合同、真实固定 AGT 源码逐规则适配、样例校验和加载器。官方提交 5233029078c6d90ed2d9e4bc6875e87e504291dd 的三个源码模块与 MIT 许可原样锁定；选定源码子集并非完整 SDK 安装。严格标量条件和阶段/动作白名单，不开放 YAML、任意表达式、SDK 默认优先级或内存限流准入。产品明确合并 DENY > CONFIRM > WARN > ALLOW，全部命中保留，同级理由稳定排序，确认 TTL 取最短；秘密、未知外发和撤回/未知制品先拒绝。限额只验证形状，部署阈值、累计执行与熔断仍待接入，不使用样例数值当生产配置。

加载器依赖可信业务所有者另行给出的当前身份/会话、授权版本、策略原 ID/版本/摘要/期限；文档自己报摘要不能建立权威。刷新先撤下旧策略，源故障、样例不符、摘要/身份漂移、超时/取消、迟到及同已加载版本改写均失败关闭。计算前后分别核对当前授权，过期不能返回可消费的允许；没有旧策略兜底。内存版本防改写不代表服务端持久不可变发布或跨重启防回滚。

桌面 lint、类型检查、46 项治理检查、完整 npm test、构建及单独打包的真实 Node/Electron 合成策略运行检查通过，初次失败/中断与资源清理均保留在[验证报告](results/litellm-governance-policy-adapter-20261017.json)。这次 Electron 运行只加载单独打包的实际适配源码，策略/当前权威/部署限额是明确夹具，不是生产主入口、A08 或实际工具联验；完整单测结果按报告列出的真实摘要解释。当前尚未连接 A08 不可变发布/读取/加载反馈、正式页面或 Registry/八阶段执行点；没有开放文件、命令、附件、MCP 或单操作确认票据。详见 [策略合同](../../docs/specs/enterprise-governance-policy-contract.md)。下一步接真实 A08 当前版本权威和发布校验，再连受控工具及参数绑定确认，必需入口缺口仍阻断生产发布。

四组剩余目标继续保留：受限 Key 同次成功/权威结果和费用、原生诊断/激活/退役及管理页、治理/工作区工具/附件/确认与活动核对和发布门禁、有效企业授权下 CNY 预算/缓存/撤权/清理。TRUSTED_MAIN_V1，独立客户端证明和 A11 延期；认证异常中断，不改 Codex core/app-server/rollout-trace、固定参考或授权校验。本轮无部署、生产迁移、暂存或提交；累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。


### 2026-10-17：治理草稿、不可变发布与 Desktop 当前目标

W04-1 / A08 后端新增当前 Web 管理员草稿编辑、规则字段校验/实际样例、不可变验证/预览/发布历史和历史复制；复用业务根锁、原命令收据、当前授权、版本、审计及 policyEpoch/outbox 事务。草稿编辑不改动已发布文档和范围，旧版本复制后须重新验证发布。Desktop 当前读取只返回当前会话适用的原策略目标；空集合和资格撤回明确阻断，读取不是执行许可。

完整后端单元测试与选定真实 PostgreSQL/Redis/HTTP 集成检查通过；另运行真实固定 Main/AGT 源码与 Java 产品求值器的 12 文档/108 次结果和摘要一致性检查。详情和夹具边界见 [验证报告](results/litellm-governance-authoring-20261017.json) 与 [后端合同](../../docs/specs/enterprise-governance-authoring-contract.md)。分类、目的地、限额、制品、熔断、入口、SDK/打包、客户端盘点八类生产资格投影尚未连接，公开 API 因此真实阻断发布；正向测试使用显式测试投影，没有生产默认通过或浏览器证明字段。员工数与客户端数分开返回，缺真实客户端盘点时后者为 null。

该增量未完成正式 A08 模板族/页面、Main 所有目标加载与生效反馈、实际文件/命令/附件/Registry 八阶段、操作/参数/授权绑定一次确认、累计限制、OS 隔离及 AT-PIPE/AT-BUNDLE。下一步连接真实 D04/D06 等投影和 Main 当前目标加载/反馈，再完成管理页面和受控工具执行。原四组目标保留：受限 Key 同次成功/权威费用，诊断/激活/退役管理闭环，治理与工具/确认/活动及发布门禁，有效企业授权下固定版本 CNY 预算/缓存/撤权/清理。独立客户端服务与独立证明继续延期，首期 TRUSTED_MAIN_V1；认证异常中断、不改 Codex core。无部署、生产迁移、暂存或提交，无授权绕过；累计付费 0 次/CNY0.00，原 CNY1.00 上限不变。


### 2026-10-17：Main 完整当前策略集合加载

Main 主入口已接已认证的固定当前目标接口、真实会话生命周期和退出清理；全部适用目标须经固定 AGT 加载器成功后整体可用，按原策略身份稳定合并裁决。刷新先撤下旧集合，失败/取消/过期/会话切换/迟到均关闭可用状态。15 秒轮询与最多 30 秒权威只支持读取，操作时的当前业务授权仍需执行所有者核验。

桌面 lint/typecheck、构建、隔离实际 Node/Electron 和本地真实 HTTP 验证通过。默认 npm test 出现两个未改动用例失败后主动中断、退出 143；随后按仓库现有 worker 方案将全部单元项目、本地 Git 集成文件及原 test 后续检查分进程补验通过，未修改测试期限、断言、重试或跳过。完整记录见 [验证报告](results/litellm-governance-current-loading-20261017.json) 和 [合同增量](../../docs/specs/enterprise-governance-policy-contract.md)，首轮非零不改写为成功。运行检查的账号/策略/限额/资格与服务端权威为明确夹具；未启动完整生产 UI/Java。八类资格生产来源仍为 0/8，发布保持真实阻断。

下一步完成服务端实际加载反馈，再接真实资格投影、A08 页面与实际工具/附件、操作确认、累计限制、OS 隔离和活动核对。原四组目标及 AT-PIPE/AT-BUNDLE 保留；受限 Key 同次权威成功/费用、原生管理闭环和有效授权下固定版本 CNY 预算验收均未完成。TRUSTED_MAIN_V1，独立客户端证明及 A11 延期，认证异常中断且不改 Codex core/app-server/rollout-trace。无部署、生产迁移、暂存、提交或授权绕过；累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。


## 2026-10-17 Main 加载反馈验证

实际 Main 状态→专用实例签名→Java 当前 Desktop 来源→PG 最新状态→Web AI 管理员查询已接通，详见 [合同](../../docs/specs/enterprise-governance-load-feedback-contract.md)及[验证记录](results/litellm-governance-load-feedback-20261017.json)。不代表完整客户端覆盖、进程存活、真实工具执行或生产发布验收。

后端 integration-tests 可定向选择 GovernanceLoadIT、GovernanceLoadMigrationIT、GovernanceLoadConformanceIT 与 EnterpriseContractIT#governance*；后者启动真实 HTTP/PG/Redis，并从测试 Node 进程调用实际 Main 代码。management/testing/governance-load-main.mjs 只供测试构建/调用，不安装生产签名入口，不读取用户真实凭据。桌面 EnterpriseExecutionIdentity 与 governance 单元测试覆盖实际专用签名、取消和加载状态观察者。

macOS 无图形测试可在测试运行环境设置 JAVA_TOOL_OPTIONS=-Djava.awt.headless=true，并确保 PATH 使用 OpenSSL 3；Mockito 需要允许 JVM agent attach。不得为环境问题改断言、跳过用例或放宽 TLS。数据库/缓存只使用隔离测试容器，正式迁移和部署另行执行。


### A08 治理管理页面

合同：[治理管理页面接入](../../docs/specs/enterprise-governance-management-ui-contract.md)；证据：[2026-10-17 报告](results/litellm-governance-management-ui-20261017.json)。前端运行 `pnpm test:typecheck`、`pnpm test:unit`、`pnpm lint`、`pnpm build:prod`，新浏览器用例为 `pnpm exec playwright test --project=chromium tests/e2e/governance.spec.ts`。浏览器继续使用真实隔离 PostgreSQL/Redis/Java/静态前端，显式标注的历史/加载渲染夹具只验证页面合同，不计入企业资格、真实发布或原生进程证明。当前无生产资格来源时必须保持发布阻断。


## D04 冻结目录输入与选择

输入、发布投影、只读 HTTP 和管理端选择遵守 [D04 合同](../../docs/specs/enterprise-governance-data-catalog-contract.md)。GovernanceDataCatalogTest 检查真实文件字节、摘要、封闭 JSON 和目录评估；GovernancePolicyIT 以真实 PG 核对企业/时钟/事务及目录变更，正向发布另六类资格仍为显式夹具。EnterpriseContractIT 和专项浏览器核对真实缺配置阻断；目录选择为明确渲染夹具时不能声称生产目录可用。最终命令、结果及资源回收见 [本阶段报告](results/litellm-governance-d04-catalog-20261017.json)。可选 compose.governance-catalog.yml 不启用合成目录，也不自动建立宿主文件。


## Compose fleet 只读采集器

独立 Python 标准库 CLI 和测试入口补充上文 Python 仅用于 PTY 的历史范围；不改变 Java/React 的验证命令。本模块不依赖 Codex 缓存、共享数据库、私有凭据或真实服务器清单。合同见 [实例盘点采集合同](../../docs/specs/litellm-compose-fleet-inventory-contract.md)。

从仓库根目录运行单元检查，无需 Docker：

```sh
python3 -m unittest discover -s management/testing/fleet -p 'test_*.py' -v
```

真实 Docker 联验必须显式启用，只接受本机 Unix socket context，要求事先已有 digest 可核对的 postgres:17-alpine 缓存镜像。它只运行 sleep 入口，不启动 PostgreSQL 或 LiteLLM，不拉镜像。创建容器有本次随机独有标签；重启、替换和清理只操作本次创建返回的完整 ID，不 prune 或操作其他容器：

```sh
DASWORK_FLEET_DOCKER_IT=1 python3 management/testing/fleet/docker_fleet_it.py
```

可选将 DASWORK_FLEET_IT_ARTIFACTS 设为预先存在的绝对目录，测试在其下建立随机运行子目录，保留公开夹具清单、快照、比较、摘要和清理结果。它们只证明本机 Docker 元数据行为，不能作为生产 fleet、固定 LiteLLM 版本、企业授权或预算验收证据。14 项单元检查及本轮真实 Docker 测试结果见 [报告](results/litellm-native-compose-fleet-20261017.json)；首次失败及修复按报告保留，不改写为一次全通过。


## 2026-10-17：A08 全局策略目录查询

已接完整集合分页前的名称字面/版本精确查询、原适用范围及草稿/当前发布/已替代状态筛选，发布行按原名称/范围返回，直接读取选定历史版本；关闭编辑或历史后保留条件。目录状态不等于实际加载或执行资格。模板筛选仍待完整模板字段接入，不把受限规则条件推测为模板。接口及行为见 [查询合同](../../docs/specs/enterprise-governance-catalog-query-contract.md)，实际验证及夹具范围见 [报告](results/litellm-governance-catalog-query-20261017.json)。

完整四组目标继续推进，生产资格仍为 0/8；五类模板、真实资格/运行事实、所有入口工具附件与单操作确认、累计限制、撤权/活动和发布门禁仍需完成。无正式部署、迁移、付费调用或 Git 暂存/提交，TRUSTED_MAIN_V1、独立证明/A11 延期、认证异常中断及不改 Codex core 的边界保持。


## 2026-10-17：D06 实测执行范围来源

新增固定摘要、企业/期限绑定的服务端 D06 文件入口、只读当前范围 API，以及实际动作覆盖/六项范围/并发关系的发布校验。验证、预览、发布和当前文档读取重查来源，配置变化使旧验证失效，到期/收紧不再返回可用文档，历史保持原样。管理端显示测量元数据和适用范围，读取失败/到期保留草稿值并移除旧范围。详见 [D06 合同](../../docs/specs/enterprise-governance-execution-limits-contract.md) 和 [验证记录](results/litellm-governance-execution-limits-20261017.json)。

测量引用与摘要的形状合法不证明测量实际执行；未提供生产 D06 文件及原始证据，生产资格仍 0/8。D04 两类、D06 一类已具备来源实现，其余五类缺失；五类完整模板/模板筛选及真实工具、跨代次累计、依赖熔断、一次确认、即时撤权/活动和发布门禁仍未完成。完整四组目标保持，不将本次配置校验当成运行时执行验收。没有部署、生产迁移、付费调用或 Git 暂存/提交，TRUSTED_MAIN_V1、独立证明/A11 延期及认证异常中断、不改 Codex core 的边界不变。


## 任务累计时长的在途请求验证

本轮在既有任务计数/跨代次回归上增加稳定 PG 截止、较早权限截止、关闭计时拒绝和跨代次已耗时扣减；固定版本打包策略测试覆盖发头前取消、SSE/普通正文终止、吞取消后的迟到输出、暂扣与执行截止区分和真实 Router 对本地 Provider 的一次发送取消。报告见 [本轮结果](results/litellm-native-active-deadline-20261017.json)。

显式原生联验的 execution-deadline 第六场景使用任务原有冻结 120 秒限额，不缩短生产规则或改写计时表。实际 Java/PG、mTLS、原生 Key/路由/Router 和本地 Provider 共同运行；Provider 不响应，待原 owner 截止取消真实连接，断言 UNKNOWN、原调用占用不释放且不能二次发送。该场景等待上限单独为 145 秒，其他五项保持 45 秒，暂扣确认和两秒控制时限不变。启用方式仍为 daswork.native.normal-calls=true，须按当前源码构建并冻结 daswork.native.normal-image；未启用的跳过不计通过。真实 Main/Codex、受限业务 Key、正式授权、CNY 预算及上游计算/费用终态均不在这个本地夹具的证明范围。


## 2026-10-18：Compose 节点绑定与只读采集

已接固定位置的 `host.json` 严格加载，节点身份与企业/环境/清单修订及字节摘要绑定；`validate-host` 不访问 Docker，`observe-host` 仅采集选定节点并核对实际 Engine ID。单节点快照保留完整清单和独立 kind/scope，与完整清单快照或其他主机混比时拒绝；重启/替换保留原身份，不继承原 ACK。另修复 Python 3.9 的 Docker 纳秒时间戳解析，原证据字符串保留。字段、运行命令见 [合同](../../docs/specs/litellm-compose-fleet-inventory-contract.md#节点配置与单节点采集)，实际检查及夹具边界见 [本轮记录](results/litellm-native-compose-host-20261018.json)。

完整四组目标和生产资格 0/8 继续保留。正式主机清单、可信采集/后端来源、全部原生 worker、连续事件及原进程/原通道停流，原模型创建、执行、Provider 与费用未决项仍未闭环；五类 A08 完整模板、真实工具/附件/单操作确认/累计限制/撤权活动及 AT-PIPE/AT-BUNDLE、有效授权下受限 Key/CNY 验收继续推进。首期 TRUSTED_MAIN_V1、独立客户端证明和 A11 延期、认证异常中断且不改 Codex core 的边界不变。本轮无正式部署、生产迁移、Git 暂存/提交或付费调用，累计 0 次/CNY0.00，原 CNY1.00 上限不变。


### 原任务截止：真实 Main/Java/PG/原生进程及控制请求取消（2026-10-18）

先构建桌面 renderer/preload，并提供本机 Node 22、Java 21、Docker、POSIX、Electron safeStorage 与固定原生包。在 backend 目录运行：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeTurnActivationIT#businessActualMainReportsNativeTerminalToJava \
  -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.desktop-java-terminal=true verify
```

该原同次链现覆盖原四项成功/丢回执/错 turn/认证终止及三项 deadline 故障。新增任务由实际 Java 服务在创建时冻结独立测试配置的 6 秒限额；实际 PG 开放计时，Main 从实际只读 deadline 接口取得剩余时间，不缩短某个现存任务或改写时钟。分别等待 TCP/TLS（HTTP 尚未产生）、已认证的沉默网关、挂起的 hold discovery。须在执行 fixture shutdown 前核对原生 PID 已退出、原连接已关闭、Main UNKNOWN、无暂扣补签/Provider 发送/生命周期或闭合造假，界面核对原状态不重试，未闭合时继续按钮不可用。Java 仍为 READY/PREPARED、计时 OPEN，原期限已到，新 deadline 查询拒绝。控制请求 cancellation 单测另覆盖原 GET/签名 POST 挂起，已提交后取消仍通过原 metadata 明确核对，不自动补发。

报告位于 [本轮记录](results/litellm-native-deadline-cancel-20261018.json)。账户传输、Key/交付、hold/Provider 及故障注入仍是显式夹具；不证明正式受限 Key/授权/CNY 预算，不把进程/连接退出当作 Provider 停算或费用结清。原 dynamicTools=[]、只读工作区及 AT 门禁保持。

## Compose 采集来源签名与原观察接纳（2026-10-18）

合同见 `docs/specs/litellm-compose-fleet-inventory-contract.md` 的采集器签名小节。Python 标准库测试使用临时 Ed25519/EC 测试密钥和本机 OpenSSL，核对签名格式、精确摘要、非 Ed25519/链接/宽权限拒绝、输出不可覆盖及秘密错误不外泄。Java 定向单测另启动 Python sign，实际跨语言验证；所有密钥仅为临时夹具。

```sh
python3 -m unittest discover -s management/testing/fleet -p test_litellm_fleet.py -v
```

在 `management/backend` 使用 Java 21、Python 3.9+ 和支持 Ed25519 的 OpenSSL 执行：

```sh
./mvnw -B -ntp -Pdev,gen -pl ruoyi-admin -am -Dtest=NativeFleetTrustTest -Dsurefire.failIfNoSpecifiedTests=false test
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeFleetObservationIT,NativeFleetMigrationIT -Dfailsafe.failIfNoSpecifiedTests=false verify
```

集成测试启动隔离 PostgreSQL 17，运行真实签名/数据库短事务/并发唯一回执/失败提交回滚/不可变约束、双采集器全部主机覆盖、原始过期不续期、配置轮换历史及 V064→V065 升级/重复/末尾 DDL 故障回滚。实际回环 Jetty HTTP 使用真实 EnterpriseGateFilter、controller、签名和 PG；仅登录 token 到 actor 的传输是明确夹具，不计完整管理登录验收。合成 Docker 元数据不算实际正式 fleet；未启动或调用 LiteLLM/Provider，未连接正式服务器，不修改旧退役依赖视图。测试资源逐项核对回收后才记本轮验证完成。

## 签名主机进程盘点接纳（2026-10-18）

`census-host` 生成的原制品用 `sign-census` 的独立 Ed25519 消息域签名；Python 单测核对跨域签名不可复用、严格式样及文件权限。后端 V066 将进程盘点原字节与其 V065 签名单节点来源绑定，实际 PostgreSQL 约束、幂等回执、Jetty Web AI 管理员边界及 V065→V066 迁移由以下定向命令验证：

```sh
python3 -m unittest discover -s management/testing/fleet -p test_litellm_fleet.py -q
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeFleetObservationIT,NativeFleetMigrationIT -Dfailsafe.failIfNoSpecifiedTests=false verify
```

本地结果为 Python 29 项、PostgreSQL/HTTP/迁移 19 项通过。测试仅用临时签名密钥、合成单主机容器元数据和隔离 PostgreSQL；真实 Docker 双次采样另有独立测试。尚未完成正式主机签名来源、全部原生 worker 同进程映射、连续事件、原通道停流、Provider/费用及有效授权下 CNY 验收。V066 没有修改退役依赖视图或删除门禁。

## Linux 本机 PID 对照签名与 V067 接纳（2026-10-18）

`litellm_local_pid_map.py` 在正式 Linux Engine 主机读取宿主 `/proc`；macOS 开发机的 Python 测试使用隔离 procfs 夹具，覆盖远程 Docker context、PID namespace 不匹配、进程替换、来源变化、原字节 SHA-256 与独立 Ed25519 消息域。V067 后端只保存原证据和脱敏回执；内部读取逐主机重验 V067→V066→V065 签名链。定向检查：

```sh
python3 -m unittest discover -s management/testing/fleet -p 'test_litellm_*.py' -q
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeFleetObservationIT,NativeFleetMigrationIT -Dfailsafe.failIfNoSpecifiedTests=false verify
```

本地结果为 Python 36 项、真实 PostgreSQL/HTTP/迁移 25 项通过。后端检查原字节、签名域、不可变记录、精确重放、来源更新、多主机缺失、管理员权限与退役门禁不变。正式 Linux 主机本机采样、独立物理主机证明、完整原生 worker 直连身份、连续事件和费用排空仍未验收；本地样本不能成为退役许可。

## 逐容器原生管理通道观察（2026-10-18）

`NativeWorkerChannelServiceTest` 核对严格文件字段、部署清单摘要、重复 origin/容器、缺通道、进程重启、额外进程与来源更新的失败关闭；`NativeManagementConfigurationTest` 核对原管理服务在未配置逐容器文件时仍可装配。使用 `-Pdev,gen -pl ruoyi-admin -am -Dtest=NativeWorkerChannelServiceTest,NativeManagementConfigurationTest -Dsurefire.failIfNoSpecifiedTests=false test`。配置文件没有真实服务器来源时保持未配置；单元假通道只证明合同，不算正式多 worker 直连或退役验收。

## 逐容器通道最终定向验证（2026-10-18）

`NativeWorkerChannelConfigurationTest` 另检查部署端原字节摘要、相对路径、末级链接和空配置；`NativeWorkerChannelTlsTest` 用两个真实固定证书 HTTPS 端点验证每通道两次 challenge 与不同容器身份的关联。定向单测使用 `-Dtest=NativeWorkerChannelConfigurationTest,NativeWorkerChannelServiceTest,NativeWorkerChannelTlsTest,NativeManagementConfigurationTest`，共 9 项通过。完整 Spring/Jetty、PostgreSQL、Redis、固定 LiteLLM 镜像的 `NativeManagementPublicHttpIT` 另有 1 项通过；该测试必须显式设置 `-Ddaswork.native.public-http=true`、不可变 `-Ddaswork.native.public-http.image=sha256:...` 和同一 `-Ddaswork.native.expected-image-id=sha256:...`，未提供镜像 ID 的运行主动失败，不计通过。此联验只证原管理路径与新可选配置共同装配；未提供正式逐 worker 通道文件、直连网络证明或授权验收。

## 原生诊断前置只读核对（2026-10-18）

`NativeModelDiagnosticPreflightServiceTest` 与 `NativeWorkerChannelServiceTest` 验证限时后整组失败关闭、缺失逐容器通道、原生费用未核验、已匹配的声明通道仍不能取得在线资格，以及网络观察期间来源变化时的阻断。接口由原生价格详情显式点击读取，不自动轮询逐容器通道，通道组同步挑战受 8 秒预算约束；超时保留阻断；显示当前前置事实，不触发诊断 Key、推理或激活。

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen -pl ruoyi-admin -am -Dtest=NativeModelDiagnosticPreflightServiceTest,NativeWorkerChannelServiceTest,NativeWorkerChannelTlsTest -Dsurefire.failIfNoSpecifiedTests=false test
cd ../frontend
pnpm test:typecheck
```

## 诊断 Key 一次删除占用（2026-10-18）

`POST /enterprise/ai/native-model-checks/{operationId}/key:cleanup` 仅供当前 Web AI 管理员显式调用。原 Key 已登记、原生精确查回匹配、检查已取消/关闭调用权限或原期限届满后，V076 先不可变占用唯一删除机会，再执行一次原生删除。回执丢失后重复请求只读查回，不重复 `/key/delete`；同别名其他指纹及未登记原 Key 不会被删除。最近查回缺失不是最终费用或资格回执。

```sh
cd management/backend
./mvnw -B -ntp -pl ruoyi-admin -am -Dtest=NativeModelCheckKeyCleanupServiceTest -Dsurefire.failIfNoSpecifiedTests=false test
./mvnw -B -ntp -pl ruoyi-admin -am -Pintegration-tests -Dtest=NativeModelCheckKeyCleanupServiceTest -Dit.test=NativeModelCheckIntentMigrationIT -Dsurefire.failIfNoSpecifiedTests=false verify
cd ../frontend
pnpm test:typecheck
```

本轮定向单测 6 项、隔离 PostgreSQL 迁移集成 1 项通过；前端 lint 通过。集成测试需要可访问的 Docker socket。仍未产生实际诊断推理、最终费用或合格报告。

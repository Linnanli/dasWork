# Primary Runtime 改造执行计划

- **状态**　W2 发布凭据、导入和静态分发已在工作树接通，待新版 `final` 与四平台测试 HTTPS 验收（2026-12-08）
- **日期**　2026-12-04
- **需求依据**　[Primary Runtime 改造产品需求文档](<Primary Runtime 改造产品需求文档.md>)

## 1. 目标架构与实施决定

`primary-runtime/` 的 JS 在 CI 从锁定来源构建并验证四平台 ZIP。部署侧复用 `services/primary-runtime-feed/` 的 JS，从指定 GitHub Actions 运行下载已验收的原包，校验并签发清单。自有 HTTPS 由 Nginx 提供静态清单和 ZIP。管理后端的打包产物是 Java JAR 和镜像。打包的 Main 持有 URL、渠道和公钥，负责下载、校验、原子切换 `active.json` 及读回。文件激活成功后，现有插件目录协调器同步当前版本的 Skill。注册表通过本机工具将调用时验证过的路径提供给模型。 [部署边界](../../../deployments/daswork/README.md#构建与配置)

| 决定 | 实施口径 |
| --- | --- |
| 载荷 | 一套新 Runtime 格式，包含 Node.js、Python、文档库、OfficeCLI、LibreOffice、Poppler、字体和受管 Skill。独立的 Office 转 PDF 路径使用 `soffice`，macOS 优先验证现有 headless 补丁。 |
| 平台与首次获取 | Windows 桌面 NSIS，四个平台的 Runtime 均用 ZIP。桌面安装和打开登录界面可离线。工作台首次获取 Runtime 需要连通已配置信任的发布源。 |
| 激活与同步 | 按 Codex 普通归档的顺序切换、读回，失败自动回退。文件激活后再同步 Skill，同步失败保留健康的新包并用当前包重试。 |
| 工具发布 | 按本机和功能开关发布 loader。Runtime 健康与 Skill 就绪分别用于路径查询和 Skill 能力判断。 |
| 旧工程包 | 新建 Runtime 缓存命名空间，开发环境从空缓存安装。现行构建与安装代码收敛到新格式。 |

桌面端在 Main、共享合约和既有 preload 白名单内改造，通过现有 AI-free client 调用 Codex app server。技术评审按仓库职责边界检查变更。 [项目职责约定](../../../AGENTS.md) · [开发链路与验证参考](../../agent-development-guide.md)

### Codex 参考实现与 REA 核验

实施时可以用 `ccodex` 的 `.agents/skills/reverse-engineer-anything/SKILL.md` 复核 Codex Electron 的实现。参考基线为 `ccodex` 冻结的 Codex `26.1007.30912`（build `20156`）。在 `analysis/codex-26.1007.30912-c5b273322a83/` 用 `baseline.json` 核对发行包版本和 ASAR 摘要，先读 `primary-runtime-architecture-v1.md`，再按 `primary-runtime-architecture-v1-evidence.json` 中的 PR 编号定位原始文件和字节范围。

| 实施项 | Codex 源码核对范围 | dasCowork 实施落点 |
| --- | --- | --- |
| W1　载荷 | PR-05、PR-06。核对 `runtime.json` 的字段和布局，以及 Node.js、Python 和库路径如何被发现和诊断。 | 在本仓库来源锁中确定实际依赖、版本和四平台制品，沿 W1 验证 LibreOffice 构建和转换。 |
| W2　交付与平台 | PR-01 至 PR-04。Main 后台安装时按渠道和目标选归档描述，缺少描述时读取 `LATEST.json`，并核对归档摘要。 | Main 复用现有后台调度，直接读取签名 `stable/LATEST.json`，用一份信任状态接受清单。四个平台统一交付 ZIP。 |
| W3　激活与回退 | PR-04、PR-08。普通归档替换活动目录后读回，失败时恢复旧目录。marketplace 和 Skill 同步在此之后，目录刷新失败另行记录。 | 用 `active.json` 原子切换并读回，失败自动切回。文件激活后复用现有协调器，同步失败时保留新版 Runtime。 |
| W4　工具发布 | PR-09 至 PR-13。追踪宿主与功能开关怎样决定 `thread/start` 的工具清单，再跟踪 `load_workspace_dependencies` 如何到 Main 校验参数、重新诊断并返回路径。 | Main 发布新线程快照，恢复沿用既有快照。现有注册表统一分发，调用时核对 Runtime 健康，Skill 就绪由同步结果决定。 |

已有结论优先复用已保存的 REA Evidence。需要补查时，按 `ccodex/docs/reverse-engineering/tooling-readiness.md` 使用对应版本的工具，从冻结 ASAR 或同源解包目录做 `analyze_javascript_application`，用 `inspect_analysis_view` 定位模块，必要时用 `trace_application_feature` 查具体调用。以原始文件中相连的调用点与处理分支核实结论，引用基线版本、PR 编号或 Evidence ID、文件路径及范围。REA 的部分结果保留原有覆盖说明。

静态证据用于核对客户端行为。单签名清单、原子活动记录和基于当前包的 Skill 修复是 dasCowork 的实施决定。Codex 的 `skills/list` 刷新失败单独记日志，dasCowork 用当前 app-server 实例的发现结果确认 Skill 就绪。四平台真实运行结果按第 3 节验收。

## 2. 实施顺序

| 阶段 | 对应需求 | 完成条件 |
| --- | --- | --- |
| W1　载荷与单一清单 | RT-01、RT-06 | 各原生目标可重复打包并验证完整依赖，Desktop 可以解析新包。 |
| W2　签名发布与首次获取 | RT-02 | 从一次新版 GitHub `final` 运行发布四个平台的原 ZIP 到自有 HTTPS，四平台桌面安装包按平台冷装。用 A/B 合成包验证签名清单触发更新，更新后的激活、读回和本地回退复用 W3 验收。按第 3 节验证发布中断、重试、服务端回退和镜像重建。 |
| W3　激活与目录修复 | RT-03、RT-04 | 切换或读回失败自动回退，重启按活动记录恢复，Skill 可独立重试。 |
| W4　宿主工具与业务验收 | RT-05 | 从真实 app server 的正常入口验证工具快照、调用、文档输出和聊天降级。 |
| W5　旧链路与四平台收口 | RT-01 至 RT-06 | 核对旧入口及专用 CI 已退出，并汇总新格式和四平台实包的验收结果。 |

W1 先确定包内清单，再将现有工程合成包更新为同格式 A/B 两版。W2–W4 使用这些包联调签名 Feed、故障恢复和工具入口，与四平台原生构建并行。替代路径和对应检查接通时，同步撤除所替换的旧代码和 CI。四平台真实制品齐备后，从桌面和 app server 的正式入口完成第 3 节验收。 [合成包构建入口](../../../primary-runtime/scripts/build-synthetic-runtime.mjs) · [签名 Feed 联调入口](../../../desktop-app/scripts/run-primary-runtime-synthetic-feed-e2e.mjs)

### W1　恢复依赖并统一包内清单

1. 从现有来源锁和工具链锁补齐四目标的 Node.js、Python、npm 依赖与 Python wheels，给每个输入固定版本、来源、摘要和许可证。复用离线装配脚本。有条件复用历史锁中的依赖闭包及测试样本，并重新核验当前版本和目标覆盖。 [来源锁](../../../primary-runtime/runtime-sources.lock.json) · [工具链锁](../../../primary-runtime/runtime-toolchains.lock.json) · [离线装配](../../../primary-runtime/scripts/materialize-runtime-inputs.mjs)
2. 锁定可再分发的 LibreOffice 来源。复用原生提取和依赖收集，核对 Linux DEB 预构建的目标参数传递，以及 macOS 和 Windows 的归档闭包。随包声明 `soffice` 路径。OfficeCLI 预览和编辑使用各自的原生入口。 [物料装配](../../../primary-runtime/scripts/materialize-runtime-inputs.mjs) · [当前预览调用方](../../../desktop-app/src/main/artifacts/PresentationArtifactPreviewService.ts)
   - 项目自建 LibreOffice 的历史验证中，Intel 的 DMG 打包在加入 `--without-dotnet` 后通过。本轮工程 `final` 的两种 Mac 均使用锁定的 Codex `25.2-headless-codex.1`，Linux x64 使用 `26.8.0.0.alpha0-codex.1`，Windows x64 使用上游 `26.2.6.3`。 [项目构建记录](https://github.com/Linnanli/dasWork/actions/runs/47508481542) · [工程 final 构建](https://github.com/Linnanli/dasWork/actions/runs/47680256867)
   - 需要定位沙箱 IPC 问题时，使用同环境的有无 `-env:DASWORK_HEADLESS_NO_IPC=1` 对照、AF_UNIX 探针和独立的临时目录。`switch-only` 留作排障用例。正式转换验收在 W4 使用产品实际调用参数。 [补丁与对照口径](../../verification/libreoffice-macos-sandbox.md#project-patch)
3. 一次性更新构建器、包内 schema、归档校验和 Desktop 解析。新契约声明版本、目标、Node.js/Python 路径、受管库、原生工具、字体、Skill 文件及摘要。包内格式版本与远程清单的 schema 版本独立演进。把当前禁止语言依赖及 `soffice` 的断言改为验证正式声明和实际文件。统一重复的契约定义，保留构建与安装各自的输入校验。同时移除 v1/v2 和扁平格式入口，用同格式 A/B 包替换专用迁移测试与 CI。格式错误用例验证通用恢复提示。 [构建器](../../../primary-runtime/scripts/build-runtime.mjs) · [包内 schema](../../../primary-runtime/bundle-manifest.schema.json) · [归档验证](../../../primary-runtime/scripts/verify-runtime.mjs) · [桌面解析器](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeManifest.ts)
4. 每个平台产出实包、输入文件清单、SBOM、第三方声明、SHA-256 和构建冒烟报告。用匹配的原生执行器验证版本、库导入、Office 文件生成和 LibreOffice 转换。复用构建报告中的归档大小和实际解包大小核对现有上限。更新构建说明和 CI，再将同一制品交给 W4 验证实际 app-server 沙箱。 [输入验证](../../../primary-runtime/scripts/verify-runtime-inputs.mjs) · [平台验证](../../../primary-runtime/scripts/verify-runtime-platform.mjs) · [构建工作流](../../../.github/workflows/primary-runtime-build.yml) · [构建说明](../../../primary-runtime/README.md)

### W2　接入单签名清单和四平台静态分发

#### 目标交付流程

```mermaid
flowchart LR
    Build["GitHub Actions · primary-runtime/<br/>四个平台各构建一份 ZIP"] --> Check["四平台原生验收 + Linux R07"]
    Check --> Receipt["CI 发布凭据<br/>关联 run ID、提交与四个原 ZIP"]
    Receipt --> Download["部署机 · daswork publish-runtime<br/>按 final run ID 从 GitHub 下载缺失的原 ZIP"]
    Download --> Archives["宿主机持久目录 · 四个原 ZIP"]
    Archives --> Serve["自有 HTTPS · Nginx 静态分发"]
    Archives -->|四条 HTTPS ZIP 路由就绪| Manifest["原子切换签名 LATEST.json"]
    Manifest --> Serve
    Serve --> Desktop["Electron Main<br/>按平台下载一份 ZIP"]
    Images["构建管理端镜像"] --> Recreate["重建容器 · 复用宿主机目录"]
    Recreate -.-> Serve
```

1. **CI 构建与验收。** 每个平台以 `*-build-artifacts` 上传一份原 ZIP，附构建凭据、SBOM 和第三方声明。CI 负责包内完整校验与原生验收。现有 `linux-r07` 作业用同次运行的 `linux-x64` 原 ZIP，在临时签名 HTTPS 下运行开发版和打包版。两者的报告记录 ZIP 和实际供包清单的摘要。四平台验收和 R07 通过后，CI 从已有构建凭据和已审查的安装预算汇总一份小型发布凭据，记录仓库、run ID、提交和四个目标的版本、大小、SHA-256 及安装预算。平台和 R07 报告继续随运行留存。 [构建工作流](../../../.github/workflows/primary-runtime-build.yml)
2. **部署机导入与发布。** 维护者显式执行 `daswork publish-runtime --source-run-id <id>`。首次导入时，发布器确认指定仓库和工作流的运行成功，读取该次 `final` 的发布凭据，核对 run ID、提交和四个平台。按凭据校验 ZIP 大小和 SHA-256，复用宿主持久目录中已匹配的 ZIP，只从 GitHub 下载缺失包。四个 ZIP 就绪后，通过 HTTPS `HEAD` 核对可达性和大小。用一把短锁核对当前清单并原子切换 `stable/LATEST.json`。并发切换到不同内容时，本次发布退出，由维护者重新选择批次。私有发布记录关联运行 ID、提交、归档和清单摘要，供重试及回退使用。 [部署说明](../../../deployments/daswork/README.md#发布-primary-runtime) · [发布实现](../../../services/primary-runtime-feed/scripts/final-release.mjs) · [清单提交](../../../services/primary-runtime-feed/src/repository.mjs)
3. **Nginx 静态分发。** 从 `DASWORK_RUNTIME_FEED_ROOT` 的只读挂载提供 `stable/LATEST.json` 和 `archives/<version>/<platform>-<arch>/primary-runtime.zip`。外层 HTTPS 代理转发 `/v1/runtime/`，缺失文件返回 `404`。版本 URL 保留原字节并允许长缓存，清单使用 `Cache-Control: no-store`。签名私钥保存在分发目录外。 [静态路由](../../../management/frontend/nginx.conf) · [Feed 协议](../../specs/primary-runtime-feed-v1.md)
4. **桌面按平台取包。** 桌面安装包提供自有 HTTPS 清单 URL、允许来源、`stable` 和公钥。企业工作台初始化后，Main 在后台校验 HTTPS 来源、签名和序号。需要安装或更新时，按本机平台和架构下载一份 ZIP，再校验大小和 SHA-256。`stable/LATEST.json` 无有效期，作为唯一生效清单使用至下一次发布。 [桌面打包](../../../.github/workflows/desktop-release.yml#L191) · [主进程校验](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeReleaseProvider.ts)

| 运维场景 | 操作 |
| --- | --- |
| 只更新 Java 或前端镜像 | 执行 `daswork build backend` 或 `daswork build frontend`，再执行 `daswork up`。Nginx 继续挂载同一个宿主机目录，提供原有清单和 ZIP。 |
| 首次发布或升级 Runtime | 指定已验收的 `final` run ID，执行 `daswork publish-runtime --source-run-id <id>`。 |
| 重试或回退 Runtime | 重试使用同一 run ID，复用已匹配的 ZIP，已上线的相同清单沿用原序号。回退选择先前发布的 run ID，复用已保留的发布记录及归档，并以更高序号切换清单。 |

#### 收口顺序

1. 接通 CI 发布凭据与部署导入，沿用单签名清单和持久目录。对照发布职责删除部署侧对具体平台测试、校准及 R07 报告结构的依赖，复用现有下载、校验和发布入口。
2. 在仓库的正常入口验证改动，复用适用的镜像重建、发布恢复和 A/B 证据。发现缺陷时先修复对应实现，再用原有产品入口验证。Linux R07 结果由新 `final` 的现有作业产出。
3. 将同一次新版 `final` 的原 ZIP 由部署机发布到测试 HTTPS，完成第 3 节的四平台冷装。依赖旧签名格式的客户端先完成升级，再切换相应环境的分发入口。 [部署配置](../../../deployments/daswork/README.md#发布-primary-runtime)

### W3　拆开文件激活和受管 Skill 同步

1. 校验 ZIP 大小和 SHA-256，复用有界解包。在下载、解包开始前各做一次空间预检，按尚待写入的归档、展开文件和暂存开销估算。解包时检查路径、条目数和实际展开字节上限。空间不足或出现 `ENOSPC` 时清理本次暂存，保持已有健康包可用。 [磁盘预检与解包](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeInstaller.ts)
2. 在最终不可变版本目录对候选做一次完整诊断，并在本次安装中复用结果。沿用串行安装入口，一次原子替换 `active.json`，同时记录候选版和可验证的上一健康版本。 [指针实现](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeActivePointer.ts) · [安装器](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeInstaller.ts)
   - 切换后从活动记录解析目标目录，将目录、版本和归档摘要与已验证的候选身份比对。切换或读回失败时自动恢复旧指针，首装失败时撤销活动记录。
   - 启动时按落盘记录核验当前包，当前包不健康时尝试记录中的上一版。清理时保护活动版、回退版和运行中任务引用的目录。用这条路径替换独立的激活事务日志及旧目录迁移，并更新激活规范。 [活动包定位与恢复](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeLocator.ts) · [激活规范](../../specs/primary-runtime-activation-transaction.md)
3. 把目录协调从激活事务 finalizer 移到文件回读成功之后。复用现有串行协调器，按 marketplace、受管 Skill、一次 `skills/list { forceReload: true }` 的顺序运行。只写入已校验归属的目录。Main 在活跃包变化时清除旧 Skill 就绪结果，发布新结果前核对活跃版本、摘要、app-server 实例和实际发现的 Skill。同步或刷新失败时保留当前 Runtime，在现有能力状态标记 Skill 待修复。安装后、修复、启动或现有连接恢复共用同一协调入口，用当前已验证的包重试，并移除旧 `presentation-skill` 迁移分支。 [Main 接线](../../../desktop-app/src/main/index.ts) · [目录协调器](../../../desktop-app/src/main/bundledPlugins/BundledPluginReconcileCoordinator.ts) · [受管 Skill 同步](../../../desktop-app/src/main/bundledPlugins/RuntimeOwnedSkillManager.ts) · [目录刷新](../../../desktop-app/src/main/bundledPlugins/BundledPluginManager.ts)
4. 用同格式 A/B 包覆盖下载中断、解包失败、已有文件落盘后空间仍足以完成解包、写入遇到 `ENOSPC`、活动记录写入或读回失败、切换前后进程中断、Skill 写入或刷新失败。核对实际文件、指针、能力状态和目录，验证首装失败、旧任务继续使用原路径，以及重启或修复时按当前包重试。

### W4　按宿主资格发布 loader，调用时验证

1. 在 Main 能力策略中统一 `load_workspace_dependencies` 的发布条件。本机、产品和 app server 功能开关决定新线程工具快照。调用结果报告 Runtime 缺失、安装中或可用的路径，能力状态独立报告 Skill 就绪。Native 和 MCP/Pipe 由现有注册表按上下文生成。 [能力策略](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeCapabilityPolicy.ts) · [工具定义](../../../desktop-app/src/main/appTools/desktopToolDefinitions.ts) · [本地 IPC 边界](../../specs/daswork-app-tools-bridge-protocol.md)
2. 每次调用对当前活跃包做一次健康检查，返回清单核验过的工具与库路径，或复用当次诊断生成脱敏失败结果。受管 Skill 提示按当前就绪状态发布，插件中心用现有白名单表达安装进度、Runtime 已启用和 Skill 待修复。`thread/resume` 使用既有快照。新版预览入口接通时撤掉旧包预览回退，并更新能力发布和预览说明。 [线程发布和恢复](../../../desktop-app/src/main/codexRun/NativeCodexRunDriver.ts) · [工具定义](../../../desktop-app/src/main/appTools/desktopToolDefinitions.ts) · [工具路径说明](../../../desktop-app/src/main/primaryRuntime/workspaceDependencyInstructions.ts) · [现有能力说明](../../specs/primary-runtime-capability-generation.md)
3. 在真实的桌面和 app server 入口发起新线程和恢复线程。以同一已发布的 loader 验证缺包时的可恢复失败、安装后的路径及 Skill 待修复期间的独立预览。运行 Node.js、Python、OfficeCLI、LibreOffice 与 Poppler 用例，并核对文件结果。两种 Mac 都通过实际沙箱回合调用已安装的 `soffice`，用默认 headless 参数和独立用户配置转换 DOCX、XLSX、PPTX。 [沙箱验收结果](../../verification/libreoffice-macos-sandbox.md#current-status) · [每次转换的记录要求](../../verification/libreoffice-macos-sandbox.md#required-per-run-report)

### W5　核对旧链路退出并汇总验收

通过代码、CI 和规范的调用关系确认 W1–W4 已移除旧格式与迁移、双元数据与独立序号、激活事务日志、旧预览，以及已由正式入口覆盖的 LibreOffice 实验路径。核对字体锁、包内 schema 和输入契约中各字段的维护来源。使用第 3 节的现有结果汇总交付记录，补齐实际缺失的场景和受后续改动影响的用例。

## 3. 验收与交付证据

| 场景 | 必须取得的结果 |
| --- | --- |
| 四平台原生载荷 | 归档、锁、SBOM、组件版本及四平台结果可对应。在各目标的干净执行环境中从已安装包调用所有正式工具，OfficeCLI 预览及 LibreOffice PDF 转换均通过。 |
| macOS LibreOffice | 两种原生产物均有来源和构建报告，实际 app server 沙箱中的三种转换均通过页数、文本和渲染检查。本机 Codex 工具沙箱实测作为对照记录。 [当前验证状态](../../verification/libreoffice-macos-sandbox.md#current-status) |
| 冷安装与已有健康缓存 | 空缓存离线可打开应用。联网进入工作台后自动或手动取得 Runtime。工作台离线时继续使用已安装的工具。已有缓存用户能看到下载或清单错误而继续使用活动版本。 |
| 分发信任与更新触发 | 验证 Main 按 HTTPS 来源、签名、序号、目标、大小和摘要接受制品。用可控时钟跨过原 24 小时窗口，验证同一签名清单仍可用于冷装和更新。用同格式 A/B 合成包验证新清单触发更新，并核对防降级与同序号内容校验。激活、读回和本地回退结果复用 W3 的 A/B 验收。 |
| 制品交接与冷装 | 从空分发目录导入一次新版成功的 `final`，确认四平台各一份原 ZIP，且四条 HTTPS ZIP 路由先就绪、清单随后切换。用四平台桌面安装包经该 HTTPS 入口冷装，将请求记录及 Main 实收 ZIP 的 SHA-256 与清单和 CI 发布凭据核对。同次检查缺失文件返回 `404`。 [冷装命令](../../../deployments/daswork/README.md#安装器冷装验收) |
| 发布异常与回退 | 用小型夹具覆盖凭据与运行不符、缺平台、下载中断、摘要不符、不可变路径冲突、并发提交、提交中断遗留锁和同批次重试。核对失败时沿用原清单，清理遗留锁后重试复用已落盘的 ZIP，重复发布沿用现有序号，服务端回退使用新序号，旧 URL 返回原字节。 [故障恢复](../../../deployments/daswork/README.md#发布-primary-runtime) |
| 测试镜像重建 | 执行 `daswork build frontend` 和 `daswork up`，确认前端容器已替换并继续挂载同一宿主机目录。有当前源码的本机产物时可用 `daswork build --artifacts frontend`。对比重建前后的 HTTPS 清单摘要，对四个 ZIP URL 用 `HEAD` 核对可达性与大小。构建和启动时的 Runtime 发布调用及 GitHub Runtime 制品下载均为零。 |
| Linux R07 | 新版 `final` 的现有作业用同一份 `linux-x64` 原 ZIP 运行签名 HTTPS 的开发版和打包版 R07，报告记录实际供包清单和 ZIP 的摘要，两项结果通过后本次运行才可发布。 |
| 激活和 Skill | 同格式 A/B 验证切换后读回、读回失败自动回退，以及切换前后中断的恢复结果。目录同步失败保留 B 版，Skill 待修复，再次协调使用当前包。 |
| 线程和宿主工具 | 记录新线程快照、恢复旧线程时的快照、本机调用结果和远端拒绝。用实际 app server 证明缺包、下载和 Skill 同步失败时仍能提交普通聊天。 |
| 构建和清理 | 汇总四平台的归档大小、实际解包大小和签名冷装结果，核对现行 CI 使用新格式和单签名清单，旧链路退出范围可从代码和测试差异追踪。 |

构建冒烟和已安装包的实际沙箱验证分别产出结果，最终验收按目标平台、归档 SHA-256 和执行环境复用记录。相关实现、制品或验证环境改变时，重跑受影响的用例。

安装按 W3 校验归档和实际解包字节数，并按剩余写入量预检磁盘。冷安装耗时随签名冷装用例记录，供后续对照。包体明显增大或接近上限、安装流程改变、冷装变慢或界面卡顿时，才在受影响的目标上补测相关的耗时、安装内存或 Main 事件循环延迟。

先运行覆盖改动的定向检查。仅改 Runtime 构建脚本或工程夹具时，运行受影响的契约和端到端用例。Desktop 跨模块、协议或发布相关代码改动按仓库约定补齐 Desktop 基线。测试入口随单清单链路切换同步更新。 [仓库验证要求](../../../AGENTS.md)

```sh
npm --prefix primary-runtime test
npm --prefix services/primary-runtime-feed test
npm --prefix desktop-app run lint
npm --prefix desktop-app run typecheck
npm --prefix desktop-app test
```

AI-free client 如有改动，运行其 `npm run qa`。历史 v2/v3 报告仅用于对照。 [历史 v3 验收](../../verification/officecli-runtime-migration/2026-09-29/final-36518852520/README.md)

## 4. 交付判定

工程交付以四个平台的签名安装包冷装、新格式两版本的升级与恢复、同版本 Skill 修复、真实工具调用和旧链路清理为准。W2 使用一次新版成功的 `final` 运行及其发布凭据，将同批四个原 ZIP 发布到测试 HTTPS，再取得四平台冷装、更新触发、镜像复用和发布恢复结果。已通过的用例按第 3 节的口径复用证据。发布记录包含 run ID、源码提交、归档和清单摘要、四平台结果及公开发布门禁。首次公开发布使用正式域名、持久目录和签名密钥，履行现有门禁及随包 LibreOffice 的对应源码要求。

### 验证记录

- **2026-12-07 工程验收。** 四平台原 ZIP 和带时间窗口的工程签名 Feed 通过验证。四平台签名桌面冷装、同格式 A→B→A 和真实工具调用已有实包记录，其中三平台替换 LibreOffice 后已复验。两种 Mac 对该次 `final` 原包分别通过三种文档的实际沙箱转换。 [工程 final](https://github.com/Linnanli/dasWork/actions/runs/47680256867) · [四平台签名桌面 A/B](https://github.com/Linnanli/dasWork/actions/runs/47620315719) · [三平台 LibreOffice 复验](https://github.com/Linnanli/dasWork/actions/runs/47628378269) · [Mac final 沙箱验收](../../verification/libreoffice-macos-sandbox.md#current-status)
- **2026-12-08 W2 工作树联调。** 四个测试 ZIP 验证了发布顺序、缓存、Nginx 容器重建及同批重试和回退。清单提交中断后旧清单仍可读，清理遗留锁并重试时复用了四个 ZIP。最小部署副本用已保留的测试 ZIP 和签名批次记录完成重试及回退，GitHub 请求为零。 [单机交付说明](../../../deployments/daswork/README.md#单机服务器)
- **2026-12-08 W2 镜像重建实测。** 在独立 Docker Compose 项目中，用当前源码的管理前端产物执行 `daswork build --artifacts frontend` 和 `daswork up`。前端镜像和容器均已替换，继续只读挂载同一宿主机目录。回环 HTTPS 的清单摘要保持一致，四个测试 ZIP 的 `HEAD` 均返回 `200` 且大小一致，缺失文件返回 `404`。构建与启动期间的发布调用及 GitHub Runtime 制品下载均为零，同批重试沿用原序号。 [发布部署说明](../../../deployments/daswork/README.md#发布-primary-runtime)
- **2026-12-08 桌面与历史原包联调。** macOS x64 桌面端用合成包通过冷装、升级和回退。发布器从 GitHub 下载一份历史 macOS Intel 原 ZIP，大小和 SHA-256 与 CI 凭据一致。本机临时签名 DMG 已打开，测试会话因系统安全存储不可用停在登录。 [历史制品](https://github.com/Linnanli/dasWork/actions/runs/47508481542/artifacts/15928347146)
- **2026-12-08 Linux x64 AppImage 冷装。** 将历史校准运行的 Linux 原 ZIP 导入本地 Nginx HTTPS，在隔离 Ubuntu 中用真实 AppImage 冷装。客户端只请求 Linux ZIP，完整收到 843,233,794 字节。Main 记录的 ZIP SHA-256 与历史 CI 凭据和发布记录一致，清单摘要与发布记录一致，清单序号和激活代数均为 1。AppImage 使用 Linux 编译的 Main 和 preload，以及同一工作树已有的渲染构建产物。 [历史制品](https://github.com/Linnanli/dasWork/actions/runs/47508481542/artifacts/15928595545) · [冷装用例](../../../desktop-app/tests/e2e/primary-runtime-feed.e2e.ts)
- **2026-12-08 W2 四平台原包静态分发与 Intel Mac 冷装。** 从空目录导入同一历史 `final` 批次留存的四个原 ZIP，四条 Nginx HTTPS 路由就绪后切换签名清单。逐个通过 HTTPS 读取完整 ZIP，SHA-256 与 CI 凭据一致，缺失路由返回 `404`。同批重试复用四个 ZIP 并保持清单序号。用 W2 候选提交构建的 Intel Mac 测试 DMG 完成冷装，只请求对应平台的 ZIP，完整收到 474,049,234 字节。Main 记录的 ZIP 和清单摘要与发布记录一致，激活代数为 1。 [历史 final](https://github.com/Linnanli/dasWork/actions/runs/47680256867) · [冷装用例](../../../desktop-app/tests/e2e/primary-runtime-feed.e2e.ts)
- **2026-12-08 `final` 构建准备。** 四平台校准报告已复核并通过当前锁的发布预算检查。新版 `final` 使用 `calibration_run_id=47671779315`，按现有门禁校验四平台性能报告。专项性能测量沿用第 3 节的触发条件。 [校准运行](https://github.com/Linnanli/dasWork/actions/runs/47671779315) · [发布预算](../../../primary-runtime/runtime-budgets.json) · [发布构建工作流](../../../.github/workflows/primary-runtime-build.yml)
- **2026-12-08 W2 发布凭据联调。** 发布器按一份 CI 凭据选择四个原 ZIP。发布契约覆盖拒绝批次不匹配、缺平台、归档导入中断、同批重试和服务端回退。用历史 `final` 的原始平台凭据在本机运行新生成器，得到的四个大小和 SHA-256 与前述 HTTPS 下载记录一致。新版 CI 和测试 HTTPS 的验收按本节交付条件执行。 [凭据生成入口](../../../services/primary-runtime-feed/scripts/final-release-receipt.mjs) · [发布契约](../../../services/primary-runtime-feed/tests/final-release.node-test.mjs)

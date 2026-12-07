# Primary Runtime 改造执行计划

- **状态**　W1–W5 工程验收完成（2026-12-07）
- **日期**　2026-12-04
- **需求依据**　[Primary Runtime 改造产品需求文档](<Primary Runtime 改造产品需求文档.md>)

## 1. 目标架构与实施决定

`primary-runtime/` 从锁定来源构建并验证四平台 ZIP。发布流程把归档及一份签名的 `stable/LATEST.json` 放到静态 HTTPS 来源。打包的 Main 持有 URL、渠道和公钥，负责下载、校验、原子切换 `active.json` 及读回。文件激活成功后，现有插件目录协调器同步当前版本的 Skill。注册表通过本机工具将调用时验证过的路径提供给模型。

| 决定 | 实施口径 |
| --- | --- |
| 载荷 | 一套新 Runtime 格式，包含 Node.js、Python、文档库、OfficeCLI、LibreOffice、Poppler、字体和受管 Skill。独立的 Office 转 PDF 路径使用 `soffice`，macOS 优先验证现有 headless 补丁。 |
| 平台与首次获取 | Windows 桌面 NSIS，四个平台的 Runtime 均用 ZIP。桌面安装与启动可离线。冷机第一次取得 Runtime 需要连通已配置信任的发布源。 |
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
| W2　签名发布与首次获取 | RT-02 | 工程安装包从静态 HTTPS 发布源完成冷安装和更新。 |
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

1. 调整打包配置，让 Main 从桌面安装包的可信资源读取渠道、清单 URL、允许来源和清单公钥。复用 `SignedPrimaryRuntimeReleaseProvider` 的清单验签、有效期与序号校验，把序号、内容摘要和签名密钥统一写入 `trustState.manifest`。串行接受清单并删除独立的 `sequenceStore`。沿用生产 HTTPS 策略，通过现有工程入口注入测试签名和发布源。 [打包配置读取](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimePackagedProductConfig.ts) · [直接清单 Provider](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeReleaseProvider.ts) · [信任状态](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeTrustStateStore.ts)
2. 复用发布暂存、逐目标摘要和制品来源验证。发布端先上传并核对四个不可变 ZIP，再更新一份签名 `stable/LATEST.json`。清单使用可重新验证的缓存策略，版本化 ZIP 使用不可变缓存。拒绝复用既有 URL 发布不同字节。需要通过发布修正时，使用更高序号的签名清单。本地回退只切换安装指针，已接受的发布序号继续沿用。 [现有签名与发布脚本](../../../services/primary-runtime-feed/package.json) · [工程发布工作流](../../../.github/workflows/primary-runtime-publish.yml)
3. 复用现有安装、更新、修复状态及 Main 后台调度，用工程合成包覆盖冷安装、离线重试、源不可达、清单或归档校验失败、已有健康缓存。按第 3 节用真实桌面安装包及原生 ZIP 完成冷装验收，在插件中心观察状态。工程签名与正式环境隔离，公开发布前确定正式域名和签名密钥归属。 [桌面发布工作流](../../../.github/workflows/desktop-release.yml) · [后台调度](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeUpdateCoordinator.ts)
4. 静态分发路径通过工程联调后，同批删除远程 `config.json` 请求、两份元数据配对、config 签名角色及专用装配代码。工程自测和 CI 切换到单签名清单，退役只服务旧协议的程序与步骤，并更新 Feed 规范。 [当前双元数据装配](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeProductReleaseProvider.ts) · [现有 Feed 协议](../../specs/primary-runtime-feed-v1.md)

### W3　拆开文件激活和受管 Skill 同步

1. 校验 ZIP 大小和 SHA-256，复用有界解包。在下载、解包开始前各做一次空间预检，按尚待写入的归档、展开文件和暂存开销估算。解包时检查路径、条目数和实际展开字节上限。空间不足或出现 `ENOSPC` 时清理本次暂存，保持已有健康包可用。 [磁盘预检与解包](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeInstaller.ts)
2. 在最终不可变版本目录对候选做一次完整诊断，并在本次安装中复用结果。沿用串行安装入口，一次原子替换 `active.json`，同时记录候选版和可验证的上一健康版本。 [指针实现](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeActivePointer.ts) · [安装器](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeInstaller.ts)
   - 切换后从活动记录解析目标目录，将目录、版本和归档摘要与已验证的候选身份比对。切换或读回失败时自动恢复旧指针，首装失败时撤销活动记录。
   - 启动时按落盘记录核验当前包，当前包不健康时尝试记录中的上一版。清理时保护活动版、回退版和运行中任务引用的目录。用这条路径替换独立的激活事务日志及旧目录迁移，并更新激活规范。 [现有激活事务](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeActivationTransaction.ts) · [现有激活规范](../../specs/primary-runtime-activation-transaction.md)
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
| 冷安装与已有健康缓存 | 空缓存离线可打开应用，联网后自动或手动取得 Runtime。回到离线状态仍能使用已安装的工具。已有缓存用户能看到下载或清单错误而继续使用活动版本。 |
| 分发信任 | 只有签名、来源、有效期、序号、目标、大小和摘要均通过才激活。四个 ZIP 均可核对后才切换发布清单。用本地回退前后的接受结果验证防降级与同序号内容校验。 |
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

完成以四个平台的工程签名安装包冷装、新格式两版本的升级与恢复、同版本 Skill 修复、真实工具调用和旧链路清理为准。交付记录列出验证通过的源码提交、归档及清单摘要、四平台结果和仍需满足的公开发布门禁。正式域名、签名运维和发布权限在对外发布阶段落实。

2026-12-07 已完成工程验收。四平台原生 `final` ZIP 及工程签名 Feed 通过验证。签名桌面冷装、同格式 A→B→A 和真实工具调用沿用四平台实包记录，其中三平台替换 LibreOffice 后已复验。两种 Mac 对本次 `final` 的精确归档各通过三种文档的实际沙箱转换。对外发布仍需落实正式发布配置及随包 LibreOffice 的对应源码获取方式。 [工程 final](https://github.com/Linnanli/dasWork/actions/runs/47680256867) · [四平台签名桌面 A/B](https://github.com/Linnanli/dasWork/actions/runs/47620315719) · [三平台 LibreOffice 复验](https://github.com/Linnanli/dasWork/actions/runs/47628378269) · [Mac final 沙箱验收](../../verification/libreoffice-macos-sandbox.md#current-status)

发布工作流对齐本计划时，复用第 3 节的包大小和签名冷装证据，专项性能测量按同一条件触发。现行 `final` 构建仍要求四平台性能报告和与锁文件匹配的发布预算，工作流调整前按现行门禁执行。 [发布构建工作流](../../../.github/workflows/primary-runtime-build.yml)

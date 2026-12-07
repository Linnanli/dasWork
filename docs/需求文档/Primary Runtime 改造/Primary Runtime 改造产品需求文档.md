# Primary Runtime 改造产品需求文档

- **状态**　待实施
- **日期**　2026-12-04
- **关联文档**　[Primary Runtime 改造执行计划](<Primary Runtime 改造执行计划.md>)

## 1. 产品目标与成功标准

当前 dasCowork 的 Primary Runtime 交付 OfficeCLI、Poppler、字体和配套 Skill。Node.js、Python 和 LibreOffice 未进入当前归档，标准工程安装包也关闭了远程发布入口。新环境无法通过标准安装包取得这套工具。现有发布流程要求两份签名元数据配对，Skill 同步失败会触发整个 Runtime 回退。 [当前构建说明](../../../primary-runtime/README.md) · [桌面安装包工作流](../../../.github/workflows/desktop-release.yml) · [当前激活事务](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeActivationTransaction.ts)

本期把 Primary Runtime 建成独立交付的工作区工具包。四个平台使用统一的 ZIP 和单份签名发布清单。桌面应用可离线安装和打开，Runtime 缺失时在后台联网获取。Main 验证候选包，切换后读回，文件激活成功后再同步受管 Skill。模型可以在符合条件的新线程里调用依赖加载工具，由调用时的检查决定能否取得路径。

| 成功标准 | 验收口径 |
| --- | --- |
| 四个平台有可用载荷 | `darwin-x64`、`darwin-arm64`、`win32-x64`、`linux-x64` 各用对应 ZIP 完成 Node.js、Python、OfficeCLI、LibreOffice 和 Poppler 的实际调用。LibreOffice 将 DOCX、XLSX、PPTX 样本转换为可读取的 PDF。 |
| 冷安装和离线恢复可用 | 从空 Runtime 缓存安装并打开桌面应用。联网后根据签名清单安装正确的 ZIP。断网后继续使用已验证的本地版本和独立预览。 |
| 文件回退与 Skill 修复可独立验证 | 从同一新格式的 A 版升级到 B 版。下载或候选校验失败时继续使用 A 版，切换或读回失败时自动恢复 A 版。B 版激活后 Skill 同步失败时继续使用 B 版，并用当前包就地重试。 |
| 工具入口和实际可用性可独立验证 | 有资格的本机新线程在 Runtime 缺失时也能看见 loader。调用给出可恢复的失败原因。安装后，同一有工具快照的线程再次调用能取得已验证路径。普通聊天的启动和提交独立于下载安装。 |
| 交付和构建各有一个现行入口 | 桌面客户端直接消费单签名清单，正式构建只生成一种包内清单。同格式升级与恢复成为现行 CI 的基线，包格式校验失败时提示安装新版。 |

## 2. 用户体验与功能要求

面向需要处理 Office、PDF 或运行本地文档脚本的桌面用户，以及负责构建和分发 Runtime 的维护者。

### RT-01　可复现的工作区工具包

作为桌面用户，我希望不同平台都能用应用提供的工具完成 Office 操作和脚本任务。

- 每个目标归档包含 Node.js、Python、经过锁定的常用文档库、OfficeCLI、LibreOffice、Poppler、Noto Sans CJK SC 和与工具版本配套的受管 Skill。首批库以项目已有依赖为起点，Node.js 验证 `pptxgenjs`，Python 验证 `python-pptx`、`Pillow`、`XlsxWriter` 与所需依赖。准确版本和四平台来源以构建锁为准。
- Word、Excel、PPT 编辑和桌面 PPTX 预览使用 OfficeCLI。LibreOffice 作为新版正式提供的 `soffice`，首批支持 DOCX、XLSX、PPTX 的无界面 PDF 转换。Poppler 用于验证及处理转换结果。工具通过已验证的绝对路径运行，测试在项目支持的实际应用执行环境中完成。
- **验收**　四个目标均从清单解析出已安装的工具和库。OfficeCLI 的文档与预览用例通过。已交付的 `soffice` 在 dasCowork 的实际 app server 沙箱中将 DOCX、XLSX、PPTX 转为 PDF，核对页数、代表性文本和页面渲染。macOS 分别在 Intel 和 Apple Silicon 原生环境验收。 [LibreOffice 验证记录](../../verification/libreoffice-macos-sandbox.md)

### RT-02　首次获取和独立更新

作为第一次启动应用的用户，我希望先进入应用，并能看到 Office 工具的安装进度和恢复方式。

- 用户已有桌面安装介质时，安装和打开应用可离线进行。标准桌面安装包采用独立下载的 Runtime 方案。Main 在具备有效发布配置且本地缺包时后台获取，用户也可在现有插件中心触发安装、更新或修复。
- 缺包且断网时显示 Runtime 待安装与可重试原因。网络恢复后可继续获取。已有健康版本时，本地工具可以独立使用，网络错误或发布清单过期只影响获取和更新。模型请求的网络要求由现有聊天链路决定。
- Main 从可信发布配置读取 `stable/LATEST.json` 签名清单，按渠道与本机目标选择不可变 ZIP 并核对归档 SHA-256。四平台走同一 ZIP 交付路径，Windows 桌面使用 NSIS。
- **验收**　覆盖空缓存离线打开、联网首次获取、下载失败重试、已有缓存离线使用和更新到新版本。文件激活失败时，按 RT-03 恢复受信任的本地上一版。

### RT-03　Runtime 激活与文件回退

作为已有健康 Runtime 的用户，我希望下载中断或候选包损坏时仍能使用原有工具。

- 发布清单和归档通过校验后，Main 有界解包，在最终版本目录完成一次候选诊断。磁盘预检按当前阶段尚待写入的空间计算。空间不足时报告安装失败并清理本次暂存，保留原有健康版本。
- `active.json` 是唯一的活动版本记录。一次原子替换同时写入当前版本和可恢复的上一健康版本。切换后通过活动记录读回目标目录，核对已验证的版本身份。切换或读回失败时自动恢复上一版，首次安装失败时回到待安装。读回成功后开始 Skill 同步。
- 进程中断后，Main 从落盘的活动记录恢复。切换前仍使用 A 版，切换后 B 版健康时使用 B 版，B 版校验失败时恢复记录中的健康上一版。首装没有可用版本时显示待安装。
- **验收**　用同格式 A/B 包模拟下载中断、磁盘不足、指针写入或读回失败，以及原子切换前后进程中断。核对重启后选中的版本及其实际文件。覆盖首装失败和有足够剩余写入空间时可正常完成安装的场景。

### RT-04　Skill 同步、降级与修复

作为使用 Office Skill 的用户，我希望能区分工具包已安装和 Skill 已可用，并能在同步失败时继续使用健康的工具。

- Runtime 切换和回读成功后，由 Main 的现有协调器同步受管 marketplace 和 Skill，并请求 app server 刷新目录。活跃包和当前 app-server 实例都匹配的结果才能用于报告 Skill 已就绪。Runtime 已安装状态由文件激活结果决定。
- Skill 复制、目录同步或刷新失败时，保留已激活的 Runtime。依赖查询和独立预览继续使用健康包，依赖受管 Skill 的入口或提示显示待修复。插件中心的「修复」、启动和现有连接恢复入口共用目录协调逻辑，使用当前已验证的包在本地重试。
- **验收**　B 版激活后让 Skill 同步失败，模型查询和独立预览使用 B 版。此时产品入口不把 A 版或部分完成的 B 版 Skill 当作已就绪。再次同步成功后，B 版 Skill 可用且当前 Runtime 无须重新下载安装。重启后能继续修复。

### RT-05　模型工具的发布与调用

作为发起本机任务的用户，我希望模型可以查询工作区工具，并在缺失时说明怎样恢复。

- 本机宿主及产品、app server 功能开关决定 `load_workspace_dependencies` 是否进入新线程快照。Main 在调用时检查宿主、空参数和当前活跃包的健康情况。成功时返回清单允许的路径及库目录，缺包或包损坏时复用当次诊断，返回脱敏状态和对应的恢复入口。
- `thread/start` 固定工具快照，`thread/resume` 使用既有快照。Native 和受支持的 MCP/Pipe 投影来自同一注册表。实际脚本和文档命令通过既有 app server 执行链运行。
- **验收**　覆盖本机缺包、正在安装、包损坏、Skill 待修复、完全就绪、远端宿主和功能开关关闭。同一已发布 loader 的线程能在安装前后分别取得缺包结果和健康路径。历史快照的恢复行为可重复验证。

### RT-06　开发阶段收拢旧链路

- 新版采用一套正式 `runtime.json` 契约和干净的缓存命名空间，开发机从空缓存获取新版。替换入口时一并删除对应的 v1/v2 发布面、迁移代码、旧包预览分支和专用 CI，将升级、回退、预览与来源验证迁到新格式和新载荷。
- **验收**　装配、校验、下载和加载都使用新版契约。用同格式 A/B 包验证升级、回退和 Skill 失败，合成包仅用于工程测试。用一个格式校验失败用例验证恢复提示。LibreOffice 按 RT-01 的正式转换场景验收。

## 3. AI 工具与验证

模型通过 `load_workspace_dependencies` 取得已验证的依赖路径。用真实 app server 校验工具快照、调用与正常的命令执行链，可以使用确定性的模型替身控制请求。文档任务验收既检查模型得到的工具结果，也检查输出文件、PDF 页数或目标文本。对无需 Office 工具的普通聊天，依赖初次下载、取消和 Skill 同步失败时均应能提交任务。 [工具定义](../../../desktop-app/src/main/appTools/desktopToolDefinitions.ts) · [线程驱动](../../../desktop-app/src/main/codexRun/NativeCodexRunDriver.ts)

## 4. 架构与信任边界

| 责任方 | 权威职责 |
| --- | --- |
| `primary-runtime/` | 锁定可再分发来源及目标映射，生成单一包内清单、四平台 ZIP、SBOM、第三方声明及验证产物。 |
| 静态发布源 | 提供已签名的渠道清单及不可变 ZIP。先上传归档并核对，再发布清单。 |
| Electron Main | 持有桌面包提供的信任配置，校验签名、有效期、发布序号、来源和归档字节，管理安装与活跃指针。 |
| Main 的插件目录与宿主工具 | 协调活跃版本的 Skill，按宿主和功能开关发布动态工具，调用时诊断本地包。 |
| Renderer 和 app server | Renderer 通过 preload 白名单读取状态及触发操作。app server 负责线程、工具调用、命令执行、sandbox 和审批。 |

签名清单包含渠道、序号、有效期、目标平台、ZIP 地址、大小和 SHA-256。Main 以一份清单信任状态记录已接受的序号、内容摘要和签名密钥，拒绝更低序号及同序号的内容或密钥变更。本地 Runtime 回退只操作活动记录。工程签名和发布来源使用单独的测试配置。客户端打包时固定信任根，私钥由发布方保管。产品同步通过目录归属校验，只处理本产品声明的受管 Skill。 [发行清单实现](../../../desktop-app/src/main/primaryRuntime/PrimaryRuntimeReleaseManifest.ts) · [受管 Skill 实现](../../../desktop-app/src/main/bundledPlugins/RuntimeOwnedSkillManager.ts) · [项目职责约定](../../../AGENTS.md)

## 5. 实施阶段与风险

包内清单确定后，使用现有合成 A/B 包联调签名分发、激活和工具入口，与含 LibreOffice 的四平台实包构建并行。替代入口接通时同步清理旧代码与 CI。最终以四平台真实制品和正式桌面入口验收，复用同一目标、归档摘要和验证环境的结果。正式发布时确定域名、签名密钥归属与上线操作人。 [实施顺序](<Primary Runtime 改造执行计划.md>)

| 风险 | 验证和处理 |
| --- | --- |
| 新载荷变大，所需空间增加或安装变慢 | 按目标核对归档和解包大小上限，安装按剩余写入量预检磁盘。随签名冷装记录耗时，按执行计划对有风险的目标补做性能验证。 [验收口径](<Primary Runtime 改造执行计划.md#3-验收与交付证据>) |
| macOS 沙箱限制 LibreOffice 的实例间通信 | 本机 Intel 的 Codex 工具沙箱已完成三种格式的对照转换。dasCowork 首先验证项目自有的 headless 补丁，按 RT-01 验收两种 macOS 架构的实际产物。 [本机对照与待验证项](../../verification/libreoffice-macos-sandbox.md#current-status) |
| Runtime 已切换，Skill 同步失败或发生迟到结果 | Skill 就绪与活跃版本及 app-server 实例绑定，按当前版本重新协调。故障用例覆盖安装后、重复修复和重启。 |

本需求参考 `ccodex` 中 Codex `26.1007.30912` 的 REA 静态分析。采用普通归档「切换后读回、失败恢复旧版、文件激活后再同步 Skill」的行为（PR-04、PR-08），以及按本机资格发布工具、调用时校验可用性的边界（PR-09 至 PR-13）。dasCowork 使用单签名清单、原子活动记录和当前版本就地修复实现这些行为。 [REA 核验与实施落点](<Primary Runtime 改造执行计划.md#codex-参考实现与-rea-核验>) · [既有交付 ADR](../../adr/2026-09-09-primary-runtime-reference-delivery.md)

# 客户端 Office 方案替换需求与实施计划

用户可以在 dasCowork 对话里生成或按要求修改可编辑的 Word、Excel 和 PowerPoint 文件，点击成品直接预览。客户端用毕昇的生成和预览方案接替 OfficeCLI，团队只维护毕昇这一套 Office Skills。

## 已明确的需求

- 首版覆盖 `.docx`、`.xlsx`、`.pptx`。工作区文件、聊天生成的文件卡、已授权的本地附件和历史会话应能从原入口打开。
- **Excel 附件采用毕昇的只读工作表。** 用户可以切换工作表、横向和纵向滚动、选中单元格、查看公式并复制内容。交付的原始工作簿仍可在 Excel 中编辑。
- 按当前任务加载毕昇的格式指南。生成后按指南复查内容，渲染和重算按下文各格式的条件触发。
- 复用项目已有的受控 LibreOffice。macOS 与 Linux 使用锁定的 Codex 定制构建，Windows 使用项目锁定的上游 MSI。渲染和重算用对应平台的发行包验收。[运行时版本与分发方式](../../primary-runtime/README.md)

## Excel 预览如何工作

例如，用户打开一份预算表，切换到「汇总」，选中合计单元格 B4。公式栏应显示 `=SUM(B2:B3)`。如果生成流程已经把 10 和 15 的合计写入公式缓存，网格应显示 25。

| 场景 | 首版行为与验收 |
| --- | --- |
| 打开附件 | Main 用已有的文件授权服务读取字节。Renderer 的 Web Worker 用 ExcelJS 解析 XLSX，FortuneSheet 展示只读网格、工作表标签和公式栏。切换工作表时复用当前文件版本已解析的数据。 |
| 公式值缺失或过期 | 预览显示文件中已保存的值，有公式时提示结果可能缺失或过期。无缓存的合计保留公式和空结果，避免误显示为零。需要刷新的计算结果由生成或编辑流程处理。 |
| 图表、图片、形状、条件格式 | 网格显示可读取的内容，并提示检测到的未展示项目。需要查看完整效果时，提供系统应用打开原文件的入口。 |
| 文件超限、解析超时或失败 | Main 沿用通用文件读取上限。Excel 预览沿用毕昇的限制，输入最多 16 MiB，各表矩形区域合计最多 25 万格，解析超时为 15 秒。失败时提示原因并可用系统应用打开。关闭预览或切换文件时取消旧解析。 |
| AI 核对表格外观 | 用户要求检查某张表的某一区域时，生成流程按工作表名和 A1 范围请求渲染图。平时点击附件直接打开上述网格。 |

对照版本为毕昇 `61df98a` 锁定的预览包 `0.2.2-rc.5`。源码中 `src/client/excel/index.ts:18` 注册 XLSX，`src/client/excel/excel.tsx:64` 启用工作表标签和公式栏、关闭编辑和重算，第 65 行保留复制。另一个包 `dsh-tool-office` 的 `src/index.ts:94` 定义了 AI 渲染使用的工作表参数。[毕昇预览包版本与来源](https://github.com/dataelement/bisheng-desktop/blob/61df98a63c88ab2cc8befb1afcbd9f1de7b0dbce/package-lock.json#L2694-L2701)

## 三种格式的生成与校验

| 格式 | 毕昇的生成与编辑方式 | 交付前如何复查 |
| --- | --- | --- |
| Word | 用 `python-docx` 新建或局部修改文档。使用输入模板时保留样式、页眉页脚、节和表格。 | 保存后重新打开，核对所改内容及需要保留的格式。任务要求真实修订时，验证相应修订记录。用户要求看效果或改动涉及版式时，渲染改动页，检查中文字体、换行和分页。 |
| Excel | 用 `openpyxl` 编辑现有工作簿。需要分析数据时用 `pandas`，再把结果写回指定区域。新建工作簿也可用 XlsxWriter。 | 需要刷新计算结果时，先重算副本并回填公式缓存，保留交付文件中的样式和图表。随后统一检查成品的工作表、数值、公式、格式及关键合计。重算后的公式与缓存值分别读取。重算失败时保留工作簿和公式，并说明结果未刷新。 |
| PowerPoint | 通用会话用 `python-pptx`，保留模板母版、可编辑文本和原生图表。 | 重开核对页数、文本、图表数据和备注。有可见改动时，将新建或修改的页面渲染一次，检查遮挡、溢出和对比度。只改讲者备注或文档属性时，重开核对即可。 |

毕昇桌面锁定了 DeepSeek 的 `@deepseek-ai/dsh-skill-office@0.2.2-rc.5`。这套 Skills 包含 `office` 通用入口，以及 `office-docx`、`office-xlsx`、`office-pptx` 三份格式指南。通用入口说明何时渲染、转换或重算，具体格式的生成和编辑按需加载。随包保留基础 Skills 的 MIT 声明，以及所选模板和字体各自的许可声明。[毕昇基础 Skills](https://github.com/dataelement/bisheng-desktop/blob/61df98a63c88ab2cc8befb1afcbd9f1de7b0dbce/package-lock.json#L5865-L5871) · [毕昇运行时说明](https://github.com/dataelement/bisheng-desktop/blob/61df98a63c88ab2cc8befb1afcbd9f1de7b0dbce/docs/office-runtime.md)

## 实施与验收

### 1. 接入生成与预览

用毕昇的四份指南接入生成、编辑和复查。Primary Runtime 补齐 `python-docx`、`openpyxl`、`pandas` 及其依赖，复用已有的 `python-pptx`、lxml、XlsxWriter 和 LibreOffice。Excel 数据分析时才加载 pandas。模型通过现有 `load_workspace_dependencies` 获取受控路径，用这些工具完成渲染、转换和重算。[运行时依赖锁](../../primary-runtime/runtime-toolchains.lock.json) · [模型依赖指引](../../desktop-app/src/main/primaryRuntime/workspaceDependencyInstructions.ts)

附件、文件卡和文件树复用 Main 的 `sourceId` 与授权读取，历史本地授权过期时提示重新选择。XLSX 直接用已有的字节读取接口。DOCX 和 PPTX 共用受控的 PDF 转换与显示，原 PPT 预览合约返回 HTML 与页数，需要同步调整 shared schema、preload 和消费端。PPT 保留按页和选区批注，以及回到聊天的操作。用户模板按普通文件授权，随产品内置的资源才进入运行时清单。Office 工具故障时普通聊天可继续。[文件授权服务](../../desktop-app/src/main/artifacts/ArtifactPreviewSourceService.ts) · [预览合约](../../desktop-app/src/shared/artifactPreviewApi.ts) · [PDF 组件](../../desktop-app/src/renderer/src/components/right-workspace/review/ReviewPdfPreview.tsx)

### 2. 在一个候选版本中替换 OfficeCLI

在同一候选版本切换客户端预览、模型指引和 Runtime。构建器与客户端共用的清单收录毕昇的四份指南、电子表格脚本及依赖。移除 OfficeCLI 的 Skill、二进制及专用的驻留、自更新和子进程检查。沿用现有安装器的逐文件校验、升级及回退，按配套的客户端和 Runtime 验收。[构建器](../../primary-runtime/scripts/build-runtime.mjs) · [共享清单](../../primary-runtime/bundle-manifest.mjs) · [Skill 安装器](../../desktop-app/src/main/bundledPlugins/RuntimeOwnedSkillManager.ts) · [发布校验](../../desktop-app/scripts/verify-app-tools-release-gates.mjs)

### 3. 复用现有用例，验证后发布

| 验证位置 | 验收依据 |
| --- | --- |
| 生成与文件内容 | 每个目标平台用同一份脚本对解包后的实际 Runtime 跑一轮，覆盖生成、修改、公式缓存、图表和转换。实际聊天抽验覆盖模型加载指南、按要求生成或修改，以及在聊天中打开成品。[Office 样本验收](../../primary-runtime/scripts/smoke-office.py) · [PPT 样本](../../desktop-app/tests/e2e/fixtures/artifact-presentation.pptx) |
| 客户端打开和操作 | 从聊天打开 XLSX，核对工作表切换与公式栏。用既有 XLSX 样本验证带命名空间前缀的工作簿能显示缓存合计 25、提示内含图表，并确认原件字节一致。文件树打开 PPT 后验证选区批注回到聊天，六页翻页与版面在发行包端到端用例中覆盖。用 DOCX 覆盖授权附件、历史重开和中文分页。预览和生成流程复用 Runtime 的字体配置。[历史工作簿](../../primary-runtime/fixtures/officecli/complex-existing.xlsx) · [工作区端到端用例](../../desktop-app/tests/e2e/right-workspace.e2e.ts) · [授权与读取测试](../../desktop-app/src/main/artifacts/ArtifactPreviewSourceService.test.ts) |
| 候选发行包 | 按仓库要求运行 Desktop 和 Primary Runtime 的基线检查。打包前核对锁定的输入和依赖，`verify` 核对归档清单与来源，`verify:platform` 执行上面的 Office 样本验收。四平台安装、升级及回退沿用现有流程和发行回执。失败或产物变化后重跑受影响的检查。[归档核验](../../primary-runtime/scripts/verify-runtime.mjs) · [目标平台核验](../../primary-runtime/scripts/verify-runtime-platform.mjs) · [发布流程](../../primary-runtime/README.md) |

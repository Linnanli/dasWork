# Primary Runtime v4 工程验收

新版 W2 静态分发的进度与验收入口见 [改造执行计划](../需求文档/Primary%20Runtime%20改造/Primary%20Runtime%20改造执行计划.md)。

## 历史工程验收（2026-12-07）

W1–W5 工程验收完成。工程分支已生成四平台 v4 `final` ZIP 和签名 Feed，并通过目标原生工具验证与实际安装器检查。四平台工程签名桌面冷装、同格式 A→B→A 与真实工具调用使用已验证的工程 A/B 包，三平台采用锁定的 Codex LibreOffice 后另有复验。对外发布仍需落实正式发布配置和 LibreOffice 对应源码获取方式。[四平台工程 A/B](https://github.com/Linnanli/dasWork/actions/runs/47620315719) · [采用 Codex LibreOffice 的三平台复验](https://github.com/Linnanli/dasWork/actions/runs/47628378269)

| 项目 | 当时的验收证据 |
| --- | --- |
| W1 包内契约 | 构建器、ZIP 校验、Desktop 解析器和两个工程合成包均使用 v4。正式归档检查要求声明 Node.js、Python、OfficeCLI、LibreOffice、Poppler、字体和 Runtime Skill。Desktop 对未知包内版本返回可修复错误。 |
| W2 发布信任 | Feed 先校验各目标的版本化 ZIP，再原子切换签名 `LATEST.json`。Desktop 在单份信任状态中接受清单序号、摘要和密钥。测试覆盖签名、有效期、允许来源、同序号换内容、旧序号和错误归档。 |
| W3 激活与恢复 | 安装器用同格式 A/B 验证磁盘预检、`ENOSPC`、原子指针回读、失败回退及切换后进程中断恢复。真实 app-server 工程测试使 B 的 Skill 同步失败并保持 B 活动，再确认工程 Feed 的清单和归档均返回 HTTP 404，用已安装的 B 修复 Skill 后签名回退到 A。 |
| W4 工具 | 工程测试通过真实 app-server 在缺包、安装和 Skill 待修复时使用同一 loader 和普通聊天。Linux、Windows 和 Apple Silicon 的已安装 Runtime 已由真实 app-server 加载 Skill，通过一次性审批执行命令，生成六页 PPTX 并完成 LibreOffice PDF 转换及桌面预览。macOS 限制回合单独验收。 |
| W5 收口 | 旧包格式、迁移入口、多份签名配置、旧激活日志、PNG 预览切换和 LibreOffice 专用构建工作流已退出。当时的构建和发布流程使用相同 ZIP 与单签名清单。 |

## 工程 final 制品与补充验收（2026-12-07）

构建使用提交 `e7f4c4d234b852efe0e00f23937d2e00380deaac`。工程签名 `LATEST.json` 的 SHA-256 为 `554c824ea0d56337a563463fab5e5af20d1002a83cb15b1a87ffa3ef7e2ab4d7`。四平台发布预算、原生验证和安装器检查通过。Linux 开发版与打包版 R07 工具链均使用该次工程 Feed 通过验证。[工程 final 构建](https://github.com/Linnanli/dasWork/actions/runs/47680256867)

| 平台 | final ZIP SHA-256 | ZIP 字节数 | 实际解包字节数 |
| --- | --- | ---: | ---: |
| macOS Apple Silicon | `12d517bc3b57af95c9adc82786a48f8fb06ff909bbb721bae7052a76f7b1c81c` | 463,410,753 | 1,235,608,476 |
| macOS Intel | `f9fe85bb996965320416075ef8733bca6c50bad906365c66b5b0dd9dc1571bbe` | 474,049,234 | 1,242,381,417 |
| Linux x64 | `13f44a392e11ce8e584696d09b562ac7567411e9bd33e927ef84045f8ec28d8e` | 713,372,677 | 1,986,600,670 |
| Windows x64 | `0f26f49a6a3490ab7d2e638b065f4b499fecb310e8e5c3b5748be18969a44f9c` | 761,322,041 | 2,119,642,832 |

Mac 验收从该次签名 Feed 冷安装，核对活动归档及包内来源凭据。Intel 和 Apple Silicon 在 macOS 15 原生运行器均通过真实受限 app-server 转换。Intel 同一归档还在本机 macOS 26.5.2 复验通过。DOCX、XLSX、PPTX 均产生一页 PDF，含预期文字且渲染非空白。六次转换均确认 AF_UNIX 绑定被拒、未提权，LibreOffice 进程和独立用户配置已清理。[Mac 验收运行](https://github.com/Linnanli/dasWork/actions/runs/47730921212) · [Intel 原始凭据](https://github.com/Linnanli/dasWork/actions/runs/47730921212/artifacts/16022601154) · [Apple Silicon 原始凭据](https://github.com/Linnanli/dasWork/actions/runs/47730921212/artifacts/16020964347)

## 分发链路切换前的本地验证

| 范围 | 结果 |
| --- | --- |
| Desktop 跨模块基线 | lint 通过（0 错误、498 警告），Node 和 Web 类型检查通过。Vitest 3392 项通过、2 项跳过，发布、参考实现和协议的脚本检查共 77 项通过。 |
| Runtime 和 Feed | Runtime 76 项通过、3 项跳过，Feed 的 18 项服务契约及 15 项发布检查通过。合成 A/B 的两个签名 Feed 端到端用例通过。 |
| 真实 app-server | 锁定 CLI 契约通过，宿主工具端到端 2 项通过，R07 端到端 3 项通过。 |
| 后续构建与夹具修订 | 定向检查通过，涵盖 41 项 Runtime 构建和输入契约、9 项 Desktop 工作流契约，以及 10 项 Desktop 校准与发布契约。 |

## 正式构建的 Codex LibreOffice（2026-12-06）

标准构建从 Codex Runtime `26.1205.10035` 的目标归档按 SHA-256 提取 LibreOffice，ZIP 保留发行方清单及许可文件。输入和归档复验均检查发行方清单、原生构建标识及 DOCX、XLSX、PPTX 转换。三平台的 `soffice --version` 都报告 `26.8.0.0.alpha0`，归档内的发行标记见表。[三平台正式构建验收](https://github.com/Linnanli/dasWork/actions/runs/47628378269)

| 目标 | LibreOffice 发行标记 | A 归档 SHA-256 | B 归档 SHA-256 | 验收凭据 |
| --- | --- | --- | --- | --- |
| macOS Intel | `25.2-headless-codex.1` | `54fe9d858da3437ae25d0fb9bd77048ae5ed8e443957034e01dede6465c18fb5` | `23837113bf45f02a9e385179f7faa5a3748104d392a414bdc886f2f16b488a60` | [安装与归档报告](https://github.com/Linnanli/dasWork/actions/runs/47628378269/artifacts/15979421867) |
| macOS Apple Silicon | `25.2-headless-codex.1` | `c0041d23659d90e4daf67fb7f60c6d5c9df12b3c163317f464d75d8a9a1485a9` | `cd4b90df1378be15fd5d5577e5141b3b8b8fc1422fdc3a31a4147b15aff73be9` | [安装与归档报告](https://github.com/Linnanli/dasWork/actions/runs/47628378269/artifacts/15978728195) |
| Linux x64 | `26.8.0.0.alpha0-codex.1` | `986468d5723673ab3dfd664e090b44146098a54c19d77ce5b29bdedbe17e4137` | `9d5aaff8f6e02bf7c0e5d85c510e22c9dd4e4a6570fa2b98c1ce83ee577564a4` | [安装与归档报告](https://github.com/Linnanli/dasWork/actions/runs/47628378269/artifacts/15979137560) |

CI 提交 `6f66c773aa71cbdf3ce51d09f74be4aa37720978` 使用打包的 Desktop 通过签名 Feed 从空缓存安装 A、升级到 B、回退到同一摘要的 A。回退后的真实 app-server 成功加载、调用工具并预览六页文档。Mac 两个 A 归档均使用默认 headless 参数在真实受限回合将三种文档各转换为一页 PDF。每次转换都确认 AF_UNIX 绑定被拒，核对预期文本和非空白渲染，并将报告绑定到已安装归档的 SHA-256。

公开分发需要为这三份二进制提供可获取的对应源码，包括 Codex 的修改。当前工程 CI 保留归档摘要、验收凭据和公开夹具输出。[MPL-2.0 第 3.2 节](https://www.mozilla.org/en-US/MPL/2.0/#distribution-of-executable-form)

## 项目来源及 Desktop 历史验证（切换前）

| 目标 | 项目原生 ZIP | 已验证的 Desktop 与 app-server |
| --- | --- | --- |
| Linux x64 | 校准归档、真实安装、性能和开发版 R07 通过。[校准作业](https://github.com/Linnanli/dasWork/actions/runs/47508481542/job/145650043687) | AppImage 通过工程签名冷装、A→B→A 及真实 loader、命令和六页预览。[安装与工具记录](https://github.com/Linnanli/dasWork/actions/runs/47442286404/artifacts/15896859736) |
| Windows x64 | 校准归档、真实安装、性能和开发版 R07 通过。上游 LibreOffice `26.2.6.3` 通过三种转换。[校准作业](https://github.com/Linnanli/dasWork/actions/runs/47508481542/job/145650043650) | NSIS 通过工程签名冷装、A→B→A 及真实 loader、命令和六页预览。[安装与工具记录](https://github.com/Linnanli/dasWork/actions/runs/47444231800/artifacts/15901570033) |
| macOS Intel | `--disable-odk --without-dotnet` 通过上游 DMG 打包。项目 ZIP 和包内平台转换通过。[原生归档](https://github.com/Linnanli/dasWork/actions/runs/47508481542/artifacts/15928347146) | 真实限制回合确认 AF_UNIX 被拒，三种转换均在拼写服务初始化时中止。源码修订后的签名安装和沙箱转换待复验。[实际回合记录](https://github.com/Linnanli/dasWork/actions/runs/47508481542/artifacts/15929588336) |
| macOS Apple Silicon | 项目 ZIP 和包内平台转换通过。[原生归档](https://github.com/Linnanli/dasWork/actions/runs/47508481542/artifacts/15928129302) | 历史项目归档已通过签名 DMG 冷装、A→B→A 和审批后的六页预览。实际限制回合同样在拼写服务初始化时中止。[限制回合记录](https://github.com/Linnanli/dasWork/actions/runs/47508481542/artifacts/15929771684) · [历史安装与工具记录](https://github.com/Linnanli/dasWork/actions/runs/47496190474/artifacts/15923330829) |

两份失败归档分别是 Intel `3257f263726b452a2b423aff16764a04d688a4af16fa6ec1d4b340fbcd2a0d35` 和 Apple Silicon `6a66fa40e82190a470013ce9c0f56fb54380d02c95993aa4fe20d4152f59efde`。已在原有显式 headless 开关下跳过无界面后端中会触发窗口注册的启动探针。补丁可应用到锁定源码，28 项输入契约和 10 项 Desktop 校准与发布契约通过。[项目来源重建](https://github.com/Linnanli/dasWork/actions/runs/47619384757)

## Codex LibreOffice 工程对照（切换前）

工程 CI 校验 Codex Runtime `26.1205.10035` 三个平台归档的 SHA-256，再只取 LibreOffice 组件。macOS Intel、Apple Silicon 及 Linux x64 分别用同一份校验通过的 v4 原生载荷组成两个包版本。该批次 Windows x64 的 Codex Runtime 清单没有 LibreOffice 声明，因此沿用已验证的 LibreOffice 上游 A/B 包。测试使用当次临时工程签名，只保存摘要、验收记录和公开测试文档的渲染结果。[四平台工程对照](https://github.com/Linnanli/dasWork/actions/runs/47620315719)

CI 提交 `2a20d62e6a0986c96c7617de13d25a5f4165c98c` 的四个平台全部通过。流程从 DMG、AppImage 或 NSIS 安装包启动，空缓存经签名 Feed 安装 A，更新到 B，再回到同一摘要的 A。指针代数和接受的签名清单序号均为 1→2→3。回退后通过真实 app-server 执行 loader、OfficeCLI 命令及六页预览。验收记录同时包含两版包内清单、三份已接受的签名清单和 Desktop 安装介质摘要。

| 目标 | A 归档 SHA-256 | B 归档 SHA-256 | 凭据 |
| --- | --- | --- | --- |
| macOS Intel | `d333ead8f84088711064d84f06c019fd7bbe1351581c20bb9eb5441d1731ee9f` | `7e8b3d53f3687fa3ae82438974ac921ca23bd4714de7943c5f56f49d85d7cce9` | [安装、工具及归档记录](https://github.com/Linnanli/dasWork/actions/runs/47620315719/artifacts/15975811517) |
| macOS Apple Silicon | `4c5a49af47499a62ea82b4a43810ca8970e859d4f55caf0a86642460569f9a31` | `c05b87e273dd18c4507cf7aeb7928355fc157c30ab9e8108e7c1eb2599ca84e9` | [安装、工具及归档记录](https://github.com/Linnanli/dasWork/actions/runs/47620315719/artifacts/15975891206) |
| Linux x64 | `85130fc939910f66981f6287a1f89734ddacd476d3136a629857c0109b716de1` | `85b69a2f07322a2610743b7c99d1b9f56e2ecaf20e63cf35fb017434aaa6de57` | [安装、工具及归档记录](https://github.com/Linnanli/dasWork/actions/runs/47620315719/artifacts/15974844005) |
| Windows x64 | `857678c79c28de9cf819e85d04731c49d6f276b7c1258f1a47c8fb6ee3159bd9` | `b6b1f8a6f8691fe50caf518be357199c71fdb3b9fdc25ac31fc86829ced51e77` | [安装、工具及归档记录](https://github.com/Linnanli/dasWork/actions/runs/47620315719/artifacts/15976031026) |

两种 Mac 分别对各自的 A 归档验证 DOCX、XLSX 和 PPTX。真实 app-server 的受限命令均确认 AF_UNIX 绑定被拒，每个 PDF 恰有一页、包含预期文本，并通过非空白渲染检查。省略项目开关的默认 headless 对照也通过。已核对 PDF、渲染图、输入来源报告、已安装 `soffice` 与对应归档摘要。

## 历史验收与故障记录

Linux x64 历史验收（源码 `88886951f700eac59eb66770819fe97b76bd64fb`）的 A 归档为 `37b503f7f9e403bc7bb1a6b75b4a93a8118c7101d26b00e43defa36371cdb328`（843233690 字节），包内 `runtime.json` 为 `c1c2ee439c9f7687789d137756d540c5ce0416c2a1c92f2c78755e4742191a15`。B 归档为 `44cc842ae2361bbaab54a107d0040388832d0fe9bda84c8d6217f4ac76925e2e`（843233693 字节）。验收用 AppImage SHA-256 为 `5b0404542aa72361571ce51411451d5dc7c20912d7c1423911a9580fd549e445`。A 归档在已验证的 P3a 压力测试中主进程 RSS 增量为 149131264 字节，上限为 402653184 字节。

Linux x64 的校准候选 ZIP SHA-256 为 `be1801807226e28b40c50e93ae1ccb3c51035f3907f83fa7966dfdc725aa588b`，对应源码和安装器提交 `f5386b057180a6c3c567031dbbf1aa85cb5dfb29`。五次 P1a 的归档为 843233740–843233741 字节，解包为 2179366069 字节。十次 P3b 冷安装为 51.414–57.057 秒，Main 事件循环延迟 p99 均为 3 毫秒，单次最大值为 42 毫秒。[Linux P1a/P3b 测量报告](https://github.com/Linnanli/dasWork/actions/runs/47415927990/artifacts/15885536205)

同一校准批次的 Linux B 归档摘要为 `e1a7d4e44bab7ece979a1da6e9502bc9cbe0caf8972e7e250829adde390336ba`。签名验收的 Desktop 提交为 `338ed35c0efef8f508cf79b5cf791e6759305ba4`，AppImage SHA-256 为 `5b2d2f4d5f1050b6e70a28ec9cb6a54b74690ac98976ebb293b3367ed5e8dbc1`。`live-tools.json` 把回退操作编号 `2ea77281-fe85-4898-a716-4122674303fe`、序号 3、真实 loader 和命令绑定到同一次安装及六页预览。[完整安装和工具凭据](https://github.com/Linnanli/dasWork/actions/runs/47442286404/artifacts/15896859736)

Linux 同批次复验（Desktop `0e123df952f69ed8e5b6bba74c9a70edc9b88520`）的十次冷安装为 35.139–39.646 秒，Main 延迟最高 p99 为 3 毫秒，最大值为 25 毫秒。[最新 Linux 测量报告](https://github.com/Linnanli/dasWork/actions/runs/47444237050/artifacts/15899449412)

Linux 同批次历史校准（Desktop `b4d7b047fc1f4562f7e4d1b7daef607c67d1b787`）的十次冷安装耗时 36.370–37.234 秒，Main 延迟最高 p99 为 4 毫秒，最大值为 24 毫秒。[测量报告](https://github.com/Linnanli/dasWork/actions/runs/47439453487/artifacts/15898119574)

Windows x64 的 A 归档为 `a0ce39247a4049900a48c8c77e1edcef611fa0fac354892bd43e335c97839900`（761321782 字节），包内 `runtime.json` 为 `94e234d26f2af60f823916c316e184625d7b873041a7ac0d8e48983f72029784`。B 归档为 `ec0746916c2deec0efa63138b34fb10ec2bd1e264eefbe06c40e2d6fec2d7d20`（761321786 字节），包内清单为 `901d79a816914d374d79389df5a7807c741fc6f18f9a1dc3cc4634fec8d24152`。两者对应源码提交 `f5386b057180a6c3c567031dbbf1aa85cb5dfb29`。升级验收所用 NSIS 安装介质 SHA-256 为 `a66c21eba3b23c6ed98d895bd0f32330fd3ce3758a11e9256023a49be72f3ad8`，Desktop 提交为 `e12c0b820a17e971e508a8c1d51ead23d555af6a`。清单序号 1、2、3 的摘要依次为 `40f6b3d1a5e5242db1a79acef46d4c767fe51875dfc1b3fe8654e44638461812`、`9f398827747b4494b1e63bfeda82cad2c22d0cb7149235cb932852e6d4fa7a40` 和 `46b982a5b6b81d21bf044f5785f7cabf62a685f1c4e1cc4bd0d5626ca1e34efe`。[归档、SBOM 和来源记录](https://github.com/Linnanli/dasWork/actions/runs/47411319696/artifacts/15884793752)

Windows 同归档完整验收的 Desktop 提交为 `0e123df952f69ed8e5b6bba74c9a70edc9b88520`，NSIS 安装介质 SHA-256 为 `b222db7f3326cc8fb540f50c44b0eeb226f4169efe4e4840a81ae85ecc58bccb`。清单序号 1、2、3 的摘要依次为 `182c879de1932434337f665e8dde5c4a65181276d59674386dc745dd359f9dc4`、`64910474ec967085fa4b3a93902d7fda89fce942659df35d0645a88080471fec` 和 `870d2644ea52344c150b7d7fbdcc8bfcfa1f025b2834f6ab7ee08f5122b6434c`。回退操作 `360fe272-686b-4087-a93c-9265c0b6540b` 与真实 loader、命令和可见预览绑定。复核生成的 PPTX 确认六页、表格、图表、图片及中文字体，其 SHA-256 `c2850fa7618a57bb261fdeba5ce4e4bad18ed85fbdae0ed12e034716723268b8` 与工具及预览凭据一致。[NSIS、升级及工具凭据](https://github.com/Linnanli/dasWork/actions/runs/47444231800/artifacts/15901570033)

Windows 排查固定了打包后凭据 helper 的 LF 字节和测试进程清理。回环证书导入 runner 信任存储超时，工程启动器改为仅给锁定 CLI 子进程传入该次回环证书。首版启动器停在 `initialize`，调整标准输入输出继承后，独立探针已验证直接启动和经工程启动器都能互通。[helper 核对](https://github.com/Linnanli/dasWork/actions/runs/47416987719/job/145335222692) · [证书导入超时](https://github.com/Linnanli/dasWork/actions/runs/47421547966/job/145351099959) · [真实 RPC 探针](https://github.com/Linnanli/dasWork/actions/runs/47430667411/job/145382806790)

Windows 复验在切换到 B 时捕获工程 Feed 目录链接替换的 `EPERM`。随后的一轮工程复验通过普通文件 `current.json` 原子选择快照，同一 A/B 归档通过升级和回退。该轮 R07 超时前仅观察到普通聊天的模型请求，未取得 loader 或命令调用凭据。 [旧快照指针失败](https://github.com/Linnanli/dasWork/actions/runs/47433524480/job/145392710827) · [同归档复验](https://github.com/Linnanli/dasWork/actions/runs/47436307604/job/145402239497)

Windows 新线程复验确认真实 loader、一次性审批和 `exec_command` 都在正常桌面路径运行。OfficeCLI 生成六页 PPTX，LibreOffice 与 Poppler 生成并读取一页 PDF，十次冷装重叠用例也分别通过。R07 夹具在第一个 30 秒输出区间返回进程会话时提前检查结束标记，已用真实 `write_stdin` 读取同一会话至完成。[实际命令输出及测量日志](https://github.com/Linnanli/dasWork/actions/runs/47439455399/job/145413099033) · [同归档复验](https://github.com/Linnanli/dasWork/actions/runs/47444231800)

Windows 的开发版 R07 已在相同 A 归档上独立通过。此前两轮均通过了十次冷装，随后 R07 收到缺少 OfficeCLI 路径的结果，汇总分别因写入顺序及临时准备步骤失败而缺失。标准校准夹具现先用一个独立的 Playwright 进程执行 R07，再运行十次冷装，测量全部完成即保存，任一检查失败仍会使 CI 失败。[首轮检查](https://github.com/Linnanli/dasWork/actions/runs/47444231800/job/145429510296) · [第二轮检查](https://github.com/Linnanli/dasWork/actions/runs/47449648689/job/145447952558) · [同归档开发版复验及测量](https://github.com/Linnanli/dasWork/actions/runs/47455154548/job/145466658189)

Windows 同归档复验已通过开发版 R07 和 P3b。五次 P1a 归档大小为 761321781–761321782 字节，解包为 2119640936 字节。十次冷安装耗时 81.962–84.101 秒，Main 事件循环延迟 p99 均为 2 毫秒，最高单次延迟为 25 毫秒，普通聊天均在安装完成前返回。测量绑定本节 Windows A 的 ZIP 摘要，归档源码为 `f5386b057180a6c3c567031dbbf1aa85cb5dfb29`，复验工作流为 `6e2bddf8ca5f3164ff301eb0ebda2f33b6de1a45`，检出的 Desktop 源码为 `89b9b9792436efaf406ea201eb6693cfe02eacd4`。[Windows P1a/P3b 报告](https://github.com/Linnanli/dasWork/actions/runs/47455154548/artifacts/15905696271)

来源报告修订后的标准工程 CI 使用提交 `1d4b97c3d726c51e44e84f11e5eabc193f9cb674`。Runtime、Feed、Desktop 发布契约和来源检查通过。[标准 CI](https://github.com/Linnanli/dasWork/actions/runs/47477615873)

Apple Silicon 来源报告 SHA-256 为 `50760c3ee1070d13b7919a28700c309b5ffd3d1cb526ae1b6b7c9250a783f51d`，`soffice` SHA-256 为 `aee61b28927a1f9f8daca65628f3fe3d85fe05b127294e0694dcba4c294c67ef`。原 ZIP 通过包结构和组件核验。平台复验把 `provenance/libreoffice-source-build.json` 的路径归类为无效权限模式。已统一构建和复验对该输入的识别、模式恢复与错误分类，并在原生 Intel 上用最小 ZIP 确认来源路径通过后会继续校验输入元数据。[Apple Silicon 来源报告](https://github.com/Linnanli/dasWork/actions/runs/47411319696/artifacts/15900042730)

仅修复包内来源报告路径的批次已通过 Linux 和 Windows 的 A/B 归档构建及平台复验。Apple Silicon 原生依赖物化和 DMG 打包于 UTC 02:21 完成，组件核验在返回来源报告路径时遇到未定义变量。该批次保留了来源报告，未取得 Runtime ZIP。来源报告摘要为 `61d925c5d32d5fd295e06297711c205a93a68fb64219659a27a60b831e4feead`，它记录的 `soffice` 摘要与原批次一致。[来源路径修订批次](https://github.com/Linnanli/dasWork/actions/runs/47448205656) · [Linux A/B](https://github.com/Linnanli/dasWork/actions/runs/47448205656/artifacts/15900463800) · [Windows A/B](https://github.com/Linnanli/dasWork/actions/runs/47448205656/artifacts/15904063365)

原生 Intel 批次于 UTC 2026-12-05 00:47 开始生成 DMG，00:51 触发 300 分钟构建时限。子进程继续运行至 01:13，清理中的源码目录已缺少 `ooinstall`，因此未取得原生来源报告或 ZIP。修订后 Intel 上限为 345 分钟，Apple Silicon 保持 300 分钟。超时会终止构建进程组，待输出流关闭再清理。真实 Darwin 进程组探针确认正常命令仍成功，超时后子进程停止写入；40 项定向契约通过。[原生 Intel 失败日志](https://github.com/Linnanli/dasWork/actions/runs/47411319696/job/145315285791)

Intel 来源路径修订批次在约 294 分钟内完成原生物化，`make test-install` 已安装 `LibreOfficeDev.app`。来源报告 SHA-256 为 `8654907ea4496d53098828bc34729145e152c9d1625f1faa7e7d4283e9bdec69`，`soffice` SHA-256 为 `98beaef691ed3a4e243d518c3b3fc240e25a3af48808c9a10232bcd959733442`。组件命令在 UTC 04:33 遇到来源报告路径的 `ReferenceError`，因此该轮也未取得 Runtime ZIP。[Intel 构建日志](https://github.com/Linnanli/dasWork/actions/runs/47448205656/job/145442974226) · [Intel 来源凭据](https://github.com/Linnanli/dasWork/actions/runs/47448205656/artifacts/15914483947)

组件核验现在返回包内来源报告的相对路径和已核验的 `soffice` 摘要。两个 macOS 目标的定向测试覆盖正常报告与摘要不一致。原生输入完成物化并写入清单后保存构建缓存，后续检查失败可以复用输入。缓存键绑定目标、runner 镜像、来源和工具链，恢复后重新校验完整输入和组件。[Apple Silicon 失败日志](https://github.com/Linnanli/dasWork/actions/runs/47448205656/job/145442974208) · [该轮来源报告](https://github.com/Linnanli/dasWork/actions/runs/47448205656/artifacts/15909968396)

提交 `ff2e0b89eb80ad7a80bdf12302e32330e185ff67` 的[校准批次](https://github.com/Linnanli/dasWork/actions/runs/47477531624)包含 macOS 来源报告修复、原生输入检查点和 Intel 时限调整。该批次的同归档验收结果继续可用。四平台同批校准和预算审核跟进标准工程提交 `2f40a08f74f256f11fdb4dc5132e84d9383fd27c`。[标准四平台校准](https://github.com/Linnanli/dasWork/actions/runs/47508481542)

该轮通过了 Linux x64 和 Windows x64 的五次 P1a、原生归档复验和 B 包构建。Apple Silicon 于 UTC 07:30 完成原生物化，保存输入后于 07:31 通过了此前失败的组件核验，随后进入五次 P1a 测量。Windows 与 Apple Silicon 均留下可按目标和工具链恢复的输入缓存。Apple Silicon 已通过原生 ZIP 复验并生成同格式 B 包。Intel 于 UTC 09:57 完成物化和缓存保存，09:59 通过组件核验，10:14 在五次 P1a 测量中达到作业总时限。复跑从已核验的原生输入缓存开始。[Apple Silicon 原生任务](https://github.com/Linnanli/dasWork/actions/runs/47477531624/job/145540457618)。[Linux A/B](https://github.com/Linnanli/dasWork/actions/runs/47477531624/artifacts/15914866798) · [Windows A/B](https://github.com/Linnanli/dasWork/actions/runs/47477531624/artifacts/15915862685)

Apple Silicon 当前原生批次的来源报告 SHA-256 为 `a68dcb47f338ea45aaec5894a819ab9b2899d5e202d93b37a0fb65fba85c5772`，与该批次 A/B 归档一同保存。报告确认 `--without-dotnet` 及原生 `soffice` SHA-256 `aee61b28927a1f9f8daca65628f3fe3d85fe05b127294e0694dcba4c294c67ef`。[来源报告](https://github.com/Linnanli/dasWork/actions/runs/47477531624/artifacts/15922221621) · [Apple Silicon A/B](https://github.com/Linnanli/dasWork/actions/runs/47477531624/artifacts/15923126067)

Apple Silicon 的 A 归档摘要为 `5c462dad41d9238ece77ec23608a3aac6dc1b9b8b8e4acc985dc88f5002d1693`，包内清单为 `ad22088e6b181bb1d5cc2ac97d09192e752a16e5c534a4bb4b8ebd728422a091`。B 归档摘要为 `0fdd11a75a80c6a57a1d6728f4cda037016a0520a053cc6b545f957b62689cf4`，包内清单为 `30b0c670b31e7e71e5a0904879a000616a9daa1f121f4f693d3483093b78439f`。用于此轮的 DMG SHA-256 为 `103718a1bd90ac1b9fb096c0a7c435b1bbc5cd814e01c8caec4f99e3c34b67f4`。签名清单序号和指针代数均为 1→2→3，真实 app-server 命令及可见六页预览绑定回退操作 `57367b91-a8f8-4fa6-b5f6-777070e8b10a`。第一轮限制回合停在 Runtime Node 路径断言，尚未执行转换。复验夹具在活动归档与 Skill 就绪后显式新开会话，并沿用原生命令会话直到退出。定向 Feed 契约 5 项通过。[原始安装与工具凭据](https://github.com/Linnanli/dasWork/actions/runs/47496190474/artifacts/15923330829) · [同归档复验](https://github.com/Linnanli/dasWork/actions/runs/47508174124)

## macOS 实际限制回合

每份结果保存在 `target/<ZIP SHA-256>/` 下。复用前同时核对来源报告及其摘要、ZIP 摘要、Desktop 提交、架构、执行环境和验证脚本摘要。`docx.json`、`xlsx.json` 和 `pptx.json` 记录真实 app-server 限制模式、AF_UNIX 探针、页数和文本、非空白渲染、文件摘要及进程清理。相应的 `*-without-switch.json` 记录同一受限环境下省略开关的结果。每次转换使用独立的用户配置、字体缓存和输出目录。

本机 Intel 对照使用 Codex Runtime 自带的 `soffice`（入口 SHA-256 `81c7db1c6dbcdd606d95abef337b4529aeda6a4fa1cf23a5a567f9c5655c8b66`）。同一验收脚本确认 AF_UNIX 返回 `EPERM`，DOCX、XLSX 和 PPTX 各生成一页 PDF，文本与 Poppler 页面渲染检查均通过，转换进程组退出，临时用户配置已清理。DOCX 断言采用源文件中的 `中文段落`，允许 Poppler 在中英文边界插入空格。两项项目来源复验使用各自的签名 ZIP 及其来源报告。[历史 macOS Sandbox 记录](libreoffice-macos-sandbox.md)

# LiteLLM 企业能力洁净室重写执行计划（历史）

> 下文是旧候选的实施与验收记录，不是现行待办。1.109.1 使用原生 Proxy 加项目扩展，构建与对照结果见[社区版执行计划](litellm-enterprise-license-free-execution-plan-20261127.md)。追溯当时的源码和轮次请使用[迁移前快照](https://github.com/Linnanli/dasWork/blob/751b04f2e2af8d3f0ebe9b14187a9acc4571a43b/docs/specs/litellm-enterprise-clean-room-implementation-plan.md)。

截至 2026-11-16，当时的候选**尚未达到行为一致性验收条件**。逐项审查文档统一维护首轮 7 项发现和后续 85 项检查。第 7 节记录第 142 轮正式镜像 `5c7a4a30` 的实库回归、产品联验、性能、逐场景配对和剩余差异。第 143 轮开发镜像修复预算重置时间回读，第 144 轮补齐 Team RPM、TPM 管理写入，热缓存准入仍有差异。第 145 轮补验两组织的跨版本恢复，并在开发镜像修复跨企业、跨员工响应缓存复用。回切第 144 轮仍会命中未到期的共享缓存。第 133 轮已结算费用的 Key 累计仍缺，生产存量原地替换尚未验收。早期镜像和结果按版本保留。[第 145 轮](litellm-enterprise-behavior-parity-execution-plan.md#第-145-轮跨版本账务与响应缓存隔离) · [第 144 轮定向验证](litellm-enterprise-behavior-parity-execution-plan.md#第-144-轮-team-限额管理与热更新)[第 143 轮定向验证](litellm-enterprise-behavior-parity-execution-plan.md#第-143-轮限额热更新与月度预算时间戳) · [该期检查清单](litellm-enterprise-behavior-parity-execution-plan.md) · [第 142 轮结果](litellm-enterprise-behavior-parity-execution-plan.md#第-142-轮正式候选-5c7a4a30) · [配对验证记录](litellm-enterprise-behavior-parity-execution-20261114.md)

历史记录：2026-11-13，候选 `a530cd8b` 在当时列明的场景下通过重写交付验收，包括行为对照、配对性能、现有 Java/Desktop 联验、去企业依赖检查及隔离空库部署。此记录不代表当前候选及所有原生分支已完整等价；正式上线及存量切换另行执行。[调研及历史证据记录](litellm-enterprise-clean-room-discovery-20261112.md#候选验收记录-2026-11-13) · [首批行为规格](litellm-enterprise-clean-room-batch-01-contract.md) · [第二批行为规格](litellm-enterprise-clean-room-batch-02-contract.md)

## 目标与交付边界

在 LiteLLM fork 中独立重写 dasWork 实际使用的企业能力，交付现有 Java 和 Desktop 可直接使用的替代运行时。重写的 Python 代码和对应测试集中在 fork 根目录的 `daswork_enterprise/`。复用许可和依赖均已核实的开源能力，LiteLLM 核心只承载必要的依赖配置、路由注册和运行时接线。验收以项目调用方观察到的行为为准，包括 API、鉴权、错误、状态变化和费用归属。最终镜像使用真实的替代实现，运行不需要上游企业源码、企业包或真实或模拟的 LiteLLM 企业许可。

Python Runtime 负责兼容现有网关接口和执行预算。Java 继续承担项目的身份、组织、授权和会话编排，用当前 Java 镜像直接联验。任何网关接口或行为差异在 Python 侧处理。Desktop 通过现有 Codex app server 入口验证。本期按单个 LiteLLM 实例、多员工和多客户端并发验收。[管理端职责](../../management/AGENTS.md) · [现行预算设计](litellm-enterprise-budget-design.md)

## 上游基线与 Git subtree 接入

在 `Linnanli/litellm` fork 中从上游稳定版 `v1.109.1` 的提交 `6c4ead4fc064d14e36b0c69d6795acc130c866bf` 建 dasWork 专用分支。fork 是 LiteLLM 修改的源仓库。dasCowork 用 Git subtree 将选定提交的源码导入根目录 `litellm/`，普通克隆即可取得 LiteLLM 的构建源码。重写代码在主仓中对应 `litellm/daswork_enterprise/`，`management/litellm-runtime` 负责镜像构建、源码版本核验和验收接线。[LiteLLM fork](https://github.com/Linnanli/litellm) · [上游发布](https://github.com/BerriAI/litellm/releases/tag/v1.109.1) · [Git subtree 文档](https://docs.github.com/en/get-started/using-git/about-git-subtree-merges)

1. 在 fork 准备可导入的项目提交。该提交的文件树包含经核查允许纳入的开源源码和 dasWork 自研包，并排除上游 `enterprise/`、其源码副本和企业包构件。独立实现方使用审查过的开源快照和行为规格，原企业实现及可还原其内容的 Git 历史留在调研环境。
2. 在干净的 dasCowork 分支或 worktree 获取并核对指定 fork 提交，首次用 `git subtree add --prefix=litellm --squash <fork-commit>` 导入。后续源码改动先提交到 fork，再用 `git subtree merge --prefix=litellm --squash <fork-commit>` 同步已取得的提交。使用 `--squash` 导入该提交的文件树，避免把 fork 的上游历史带入主仓。导入和构建接线验证后，按常规流程将工作分支合回 dasCowork 的目标分支。
3. 记录上游基线 SHA、导入的 fork SHA 和对应的镜像摘要，核对主仓 `litellm/` 的已提交文件树与 fork 选定提交一致。后续升级先在 fork 更新上游版本，复核必要接线、依赖和受影响的行为，再同步通过验证的提交。

现有运行时的参考提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d` 和对应镜像用于对照当前行为、价格及预算补丁。现有参考目录 `/Users/nallylin/Documents/code/dasCowork/reference-projects/litellm` 对应该旧基线。另在调研环境准备 `v1.109.1` 的独立检出，用于新版依赖核对和行为采集。调研范围覆盖 `enterprise/` 及其他目录中与目标能力有关的代码。[现有运行时构建](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/README.md#固定参考运行时) · [本机验收记录](litellm-a04-l23-s05-followup-20261112.md)

## 第一阶段 盘点依赖并采集原有行为

先从项目接口映射、现有 Java 调用和网关实际入口盘点 `v1.109.1` 的依赖，核对上游入口、文件许可、运行时授权条件和传递依赖。构建方面检查启动导入、依赖组、后台任务和镜像内容。先用现有 Java 镜像验证新版参考网关的 Key、祖先预算、记账和超额拒绝，记录相对于现行合同的差异。逐项核对日期计价、Tag 预算和费用恢复补丁中哪些行为已由新版覆盖、哪些需要移植，再确定替代范围。下表路径和通配符用于定位代码。[接口映射](litellm-a04-feature-api-mapping.md)

| 核查范围 | 用于定位的入口和行为 |
| --- | --- |
| 企业、员工和部门主体 | `/organization/*`、`/budget/*`、`/tag/*` 以及相关 User、Team 管理调用。核对企业隔离、稳定标识、主体绑定、调额读回和月度周期。 |
| 会话 Key 和可信 Tags | `/key/generate`、`/key/update`、查询及撤销。核对 Team、模型限制、全部祖先 Tags 的服务端绑定，原地更新后的 Key 身份、秘密和期限。 |
| 请求准入与费用 | 产品实际使用的推理入口。核对账户与 Key 归属、模型权限、各层额度、费用估算、并发预占、结算与释放。 |
| 用量、日志和导出 | `/organization/daily/activity/aggregated`、`/tag/daily/activity`、`/spend/logs/v2`、`/organization/daily/activity/export`。核对分页、时间边界、调用时归属及两种 CSV。 |
| 开源能力和构建依赖 | 核对路由、供应商适配、基础 Key／User／Team、计价和预算中可直接复用的部分。模型、凭据、价格和已有 Hook 也纳入接口回归。 |

重写和验收共用一张能力清单，只列项目实际用到且需要替换的接口和行为。每项写明调用方、确切的 HTTP 方法和路径或触发条件、待替换依赖及一个或多个对照用例。待核实项随各批次补齐。经核实可复用的开源能力沿用受影响范围内的现有回归用例。

按批次采集参考行为。已有记录的参考版本、补丁、相关配置、授权模式和场景相符，且能还原输入及预期结果时，直接复用。缺项在有权使用的参考环境中用脱敏数据和合成上游采集一次，涉及月界或到期时固定时钟。将输入、预期输出和可观察副作用保存为可重放用例，覆盖该项实际需要的成功、拒绝、错误和状态变化。候选迭代直接对照保存的结果。参考条件变化或结果有争议时，才重跑原镜像的相关用例。现行业务合同和实测有差异时，记录并厘清该场景的验收预期。[会话与管理合同](litellm-a04-t01-contract-checklist.md) · [预算验收矩阵](litellm-enterprise-budget-design.md#7-eb-验收)

## 第二阶段 分批交接洁净室规格

按依赖关系划分可单独验收的批次。先准备会话 Key、可信祖先 Tags 和预算主链，再补齐其他能力，例如统计和 CSV。每批依次完成调研、规格、独立实现和对照验证。某批规格交接后即可开始该批实现，其他批次继续整理各自规格。调研及交接流程参考固定版本的技能，实施输入的隔离按本节执行。[固定版本的 sc-clean-room 技能](https://github.com/kylesnowschwartz/SimpleClaude/blob/f514fdc07c33c56b7e30abb2d5d92ec0ec268052/plugins/sc-extras/skills/sc-clean-room/SKILL.md)

- 调研方可以访问指定的 LiteLLM 参考目录。交接的行为规格只写产品要求、公开接口和可观察结果，包括状态变化及必要的失败、并发和恢复行为。
- **实施交接标准：子 agent 不继承对话，只按提示词使用指定材料。** 每次启动实现子 agent 都设置 `fork_turns: "none"`，无需另开 Codex CLI 会话。提示词必须写明工作目录，并逐项列出允许读取、搜索和使用的材料路径，例如经审查的行为规格、开源源码快照和必要的项目接口材料。
- 即使工具能访问清单外的文件，子 agent 也不得读取、搜索或使用。需要补充材料时，由验证方先审查，再通过后续提示词明确加入清单。原企业实现、可还原原实现的 Git 历史、内部调研记录和原始夹具由调研方和验证方保管，不向实现子 agent 交接。完成的独立实现归入 fork 的 `daswork_enterprise/`。
- 验证方持有原始黑盒用例，回放候选并向实现子 agent 提供脱敏的输入、预期和实际行为差异。复用现有测试或补丁前核对其来源，尤其是提取过上游函数体的探针。把技能版本、允许使用的材料清单和版本、实施提示词及验证结果关联到对应批次。

## 重写代码质量与上游规范

质量要求随每批实现执行，并在 fork 的 CI 中阻止未通过的提交合入。首批实现前，为 `daswork_enterprise/` 建立局部 `AGENTS.md`，固定职责、检查命令和通过条件；规则来自审查过的项目合同及上游规范，不能把原企业实现或内部设计带入实现环境。代码审查和行为验证分别检查实现与规格，不能只凭模型自评、测试数量或覆盖率判定通过。

2026-11-12 核对的上游基线 `6c4ead4fc064d14e36b0c69d6795acc130c866bf` 包含以下资料。它们需经输入审查后按适用范围使用，不整体照搬上游的路径、部署和贡献流程。

| 资料 | 本项目用途 |
| --- | --- |
| [database-access skill](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/.agents/skills/database-access/SKILL.md) | 参考数据库操作封装、依赖注入、连接所有权和事务边界。重写代码仍归入 `daswork_enterprise/`，复用现有连接，不为每个请求建连接池，也不因此引入 Rust/SQLx 迁移。 |
| [litellm-setup skill](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/skills/litellm-setup/SKILL.md) | 用于理解通用部署配置，不替代本项目的 `./daswork` 部署入口和验收流程，也不作为代码质量检查。 |
| [上游 AGENTS.md](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/AGENTS.md)、[Makefile](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/Makefile) | 复用类型、格式、导入安全和有效测试要求及适用工具，补齐本项目包的扫描范围。 |

上游 `make check` 的 Python 路径筛选主要针对 `litellm/`，`pyrightconfig.json` 默认只包含 `litellm` 和 `litellm_cli`，测试质量检查和单元测试入口使用 `tests/`。所以原样运行成功不能证明新包已检查。首批必须扩展 fork 的检查目标、测试收集和 CI 触发路径，显式覆盖 `daswork_enterprise/` 及其中的测试，并记录实际扫描文件和收集用例。依赖安装使用去企业包后的锁文件；需要 Git 比较基线的检查只能使用实现环境允许访问的审查后基线，不能由检查脚本重新获取原企业历史。[路径筛选](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/scripts/pre_commit_lint.sh) · [类型检查范围](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/pyrightconfig.json)

| 检查层 | 每批通过条件 |
| --- | --- |
| 静态检查 | 新包及必要接线通过 Ruff 格式和规则检查、basedpyright 类型检查、导入安全和测试质量检查。外部数据在边界解析为明确类型；新增代码不靠扩大忽略范围或放宽阈值通过，必要的逐项例外注明原因并审查。 |
| 行为与回归 | 从规格建立成功、拒绝和边界用例，缺陷修复有能复现原问题的回归。预算比较、可信归属及重复结算等关键规则用定向变异或反例确认测试确实能发现错误，不只断言 mock 被调用或代码结构未变。 |
| 数据与故障 | 预算、费用和状态提交使用隔离的真实 PostgreSQL/Redis 验证并发、事务失败、取消和重启恢复。模拟上游可以替代供应商，不能用内存替身代替需要验证的存储原子性。 |
| 性能与资源 | 在相同单实例配置和合成负载下，对照请求延迟、吞吐、数据库查询次数、连接数及任务排空；批次规格提前明确可接受范围。检查重复查询、逐请求建连接、锁内网络等待和异步路径阻塞，不能用降低并发掩盖退化。 |
| 代码审查 | 逐批审查正确性、权限边界、性能和可维护性。规则有唯一负责层，路由、业务规则与存储操作按需要分离；不新增重复账本、通用框架或自动回退。异常保留脱敏分类、失败检查点和关联信息，未解决的实质问题不能标为通过。 |

上游另有手动执行的[变异测试工作流](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/.github/workflows/mutation-test.yml)，其默认范围是既有管理端点，失败不阻止合入。若复用，需显式选中重写部分的关键规则，并按上述要求处理有效的存活变异；不把该工作流存在等同于本项目已建立检查。

## 第三阶段 构建候选镜像并跑通一条主链

1. 在 fork 内更新包配置、依赖锁和启动接线，使 `daswork_enterprise` 接入所需路由及运行时流程，并移除候选对上游企业包的依赖。在 `management/litellm-runtime` 建立候选构建入口，以 subtree 的已提交源码为构建输入，更新 Dockerfile 和运行时清单，检查启动导入、可选依赖及后台任务。用单独的镜像标签和摘要区分候选与参考镜像。[候选构建入口](https://github.com/Linnanli/dasWork/blob/76d9cad140be08879017038afbe0eab77799cf62/management/litellm-runtime/build-clean-room-image.sh) · [现行参考构建及校验](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/README.md#固定参考运行时)
2. 同步适配产品 policy 启动层和部署接线。现有 `create_app` 固定校验 core 1.106.0 与 enterprise 0.1.76，候选应改为核验真实候选清单，不能伪造旧包版本。保留 Master Key、会话 Hook、TLS 和失败拒绝边界；核对 Compose 的 Uvicorn 参数、配置路径及生命周期，并适配 `deploy.py` 对 policy 模块的冒烟导入、预算 schema 初始化及适用维护命令。只保留必要的宿主接线，替代业务实现仍集中在 `daswork_enterprise/`。[policy 入口](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/daswork_native_policy/app.py) · [产品 Compose](../../deployments/daswork/compose.yaml) · [部署脚本](../../deployments/daswork/scripts/deploy.py)
3. 在 `daswork_enterprise/` 先补齐主链所需接口和行为。优先复用同一套经核实的开源计价、预算和费用写入机制。企业、员工和完整部门路径使用服务端可信绑定，预算判断、预占、结算和释放由网关统一执行。新增持久化或后台任务仅在现有机制无法满足已证实的恢复场景时引入，并记录所解决的故障点和复用评估。
4. 建立独立的候选验收配置，显式指定镜像及摘要，校验实际容器镜像和安装清单，不回退旧镜像。候选在无企业包、无真实或模拟许可的条件下，通过实际 `./daswork up` 和 `./daswork smoke` 在隔离项目及空白 PostgreSQL/Redis 上启动；不覆盖产品入口来绕过 policy。用现有接口准备测试主体并创建会话 Key，验证服务端绑定的祖先 Tags 生效。执行一笔调用并核对记账，再让一个祖先部门额度耗尽，验证下一次请求被拒绝且没有新增上游调用。其他额度层级、并发、取消和重启恢复统一在完整行为验收中覆盖。

原型记录候选镜像摘要、启动结果、实际 HTTP 响应、费用归属和上游调用次数。日常修改先跑受影响的网关用例。构建入口、依赖锁或打包内容变化时，再做受影响的镜像检查。

## 第四阶段 补齐行为并用现有客户端联验

| 验收项 | 通过条件 |
| --- | --- |
| API 与权限 | 保持项目使用的路径、方法、字段类型、HTTP 状态、业务错误和分页。缺失、零值、`null` 与未知状态按现有合同区分。校验管理员入口、企业隔离和跨范围拒绝。 |
| 登录、调岗和撤销 | 核对普通调岗原地更新 Key，保持身份、秘密与期限。在途请求及迟到费用保留发出时归属，新请求使用新路径。过期 Key、失效会话、伪造 Tags 和越权模型均拒绝，核对上游零发送。 |
| 预算、计价与恢复 | 覆盖企业、员工、至少三级部门的额度约束及兄弟部门隔离。核对并发争抢、下调拒绝、上调恢复、零值及允许的移除、取消、重复回调、数据库或 Redis 故障、重启、上海月界和迟到费用。用合成上游和合成价核对用量、费用及同一请求只落账一次。 |
| 日志、统计及 CSV | 核对调用 ID、金额、时间窗、分页、历史归属和查询权限。验证按日及按日和模型两种 CSV 的字段、行内容与汇总。保留既有日期语义和未知状态。 |
| 兼容与镜像 | 核对 subtree 文件树、fork 提交和构建清单的对应关系。使用同一镜像摘要完成候选行为对照、企业依赖检查和现有 Java 联验。检查候选构建输入、最终镜像各层、安装包及运行导入，确认未打包上游企业源码或企业包，运行时无对上游企业组件的传递依赖，也无需注入真实或模拟许可。 |
| 产品部署入口 | 最终交付镜像通过隔离空库上的实际 `./daswork up` 和 `./daswork smoke`，核对七服务健康、TLS、Hook 会话拒绝、预算 schema 和实际镜像摘要。此项是重写交付条件，不因存量迁移或正式上线延期而省略。 |

额度为零、Key 过期、分页、CSV 和故障边界直接请求网关，回放能力清单上的用例并对照保存的参考结果。只对随机 ID、时间戳等非确定值做归一化，保留关联和期限断言。现有 Java 和 Desktop 只跑代表性的业务流程，例如登录、模型调用、调岗后续聊、一次预算拒绝和注销，以验证实际调用方兼容。复用现有合同用例及客户端联验时，区分参考与候选的启动配置和断言，测试结果按实际镜像摘要关联。[原生合同测试入口](../../management/testing/native-source-contract/README.md)

现有 `NativeV1SourceContractIT` 固定旧镜像，并要求无许可的 `/organization/new` 返回 403；`NativeV1EnterpriseDevelopmentIT` 会注入模拟许可。这些版本与授权断言仅供参考环境使用。候选配置禁用许可模拟开关及其测试启动器，不设置真实许可，也不通过 monkeypatch 改写许可判断。对已替换的企业接口，候选须验证管理员成功调用，以及缺少认证、普通会话 Key 和越权范围仍按权限合同拒绝。共用业务用例保留原断言，版本及许可差异显式分开；候选缺镜像、身份不符或无用例执行均视为未通过。测试配置调整不改变现有 Java 产品镜像和业务合同。

重写交付包括 fork 的实现提交及其 subtree 导入提交、候选镜像与可复现构建入口、能力清单及依赖和许可记录、洁净室交接记录、代码质量检查及审查结果和行为验收结果。代码质量检查、行为对照、现有客户端联验、去企业依赖检查及同一最终镜像的隔离部署入口验收均通过后完成重写交付。

## 采用候选镜像时的上线准备

若交付要求在既有 PostgreSQL 和 Redis 上原地替换，在隔离副本上先演练切换和回滚。通过现有 `DASWORK_NATIVE_IMAGE` 配置选择候选镜像，核对有效 Key、在途费用、周期消费和历史查询，再演练恢复参考镜像并核对切换期间的新增费用与待写状态。若存在存储结构变化，一并验证迁移和回滚。[现行部署与回滚说明](../../deployments/daswork/README.md)

正式采用时按现行合同核对实际供应商的人民币费项，按最终交付物核对商用许可，并同步更新部署和架构说明。

# LiteLLM 企业能力行为一致性逐项审查（历史）

> 下文的“当前阶段”、独立 FastAPI 应用和候选轮次均指迁移前环境。查旧实现请从[带当时源码的审查文档](https://github.com/Linnanli/dasWork/blob/751b04f2e2af8d3f0ebe9b14187a9acc4571a43b/docs/specs/litellm-enterprise-behavior-parity-execution-plan.md)进入；现行 1.109.1 的原生 Proxy、项目扩展、授权版对照和验收边界以[社区版执行计划](litellm-enterprise-license-free-execution-plan-20261127.md)为准。旧差异不自动转成新版本缺陷或通过项。

2026-11-21 的阶段安排为**架构收口**。先把生产入口从 `daswork_enterprise` 的独立 FastAPI 应用移回原生 LiteLLM Proxy，再按批准开源快照逐块收口 27 个核心差异文件。每批验证接入开启与关闭的受影响路径。满足第 6 节的架构退出条件后，才启动第 7 节同镜像全量验收。第 3、4 节保留原发现与审查记录。[目标归属](#23-目标代码归属与迁移顺序) · [当时的执行顺序](#6-执行顺序与检查命令)

该期清单含 60 项差异已确认、18 项待验证、5 项合同差异和 2 项一致已验证。已修复或与原生一致的子分支随各行记录，整项适用分支验完后才更新为一致。

架构切换前的最新构建为第 301 轮 `06b1db80`。该镜像通过洁净室审计、668 项 PostgreSQL／Redis AOF 实库回归、七服务空库部署及六项产品联验，实库零跳过。第 300 轮 `acb030dd` 的内部 Key 封禁和解封由原生管理角色授权，启用与关闭接入各 16 项实库结果均与批准开源根一致。该轮另通过独占性能检查和开发旧库双向写入交接。这些结果作为迁移前对照。第 7 节整体验收仍开放。[第 301 轮核心修订](#第-301-轮原生限流诊断与-sse-解码) · [第 300 轮 Key 状态授权](#第-300-轮-key-状态授权)

第 285 轮镜像 `f7bb7171` 通过洁净室审计及 632 项 PostgreSQL／Redis 实库回归。Redis 常规故障和 PostgreSQL 暂停的恢复采样均与固定参考匹配，可信 Tag 指定键 ACL 和真实 Java 双入口热缓存撤销均复验通过。PostgreSQL 内部错误分类仍有差异，第 7 节整体验收仍开放。[本轮报告](../../management/testing/results/litellm-parity-20261114/round-285/report.md) · [第 7 节分项](#第-285-轮-redis-准入回归复验)

第 294 轮在正式候选上复验了仅组织限额的物理断网。候选按第 1.3 节合同返回 503，零发送、零费用和零 token。固定参考返回 200、多发送一次并记 `0.026`。重连约 65 秒后，两侧原 Key 均恢复发送。[第 294 轮独立复算](../../management/testing/results/litellm-parity-20261114/round-294/redis-organization/verified.json)

第 276 轮正式候选 `84c95a35` 把 Key 列表交给批准的开源入口。固定参考的 41 组严格配对中，匹配数从 21 增到 38，新增 15 组全对象及 2 组鉴权。剩余三处都来自重复签发同一别名，候选按 Java 会话回读约束只落一条。冻结源码、运行层审计、静态检查及 628 项实库回归均已通过。真实 Java 登出后，两条仍有热缓存的 Responses 入口均返回 400，零上游发送、零费用和零 token。Redis 指定键的正常和读取受限配对各通过 11 组。[本轮记录](../../management/testing/results/litellm-parity-20261114/round-276/report.md) · [配对复算](../../management/testing/results/litellm-parity-20261114/round-276/key-list/independent-change.log)

第 272 轮的验收因宿主机磁盘空间耗尽而中断。第 274 轮从相同冻结源码与 Prisma 归档恢复了 Linux amd64 候选 `02dbc601`。同一镜像通过 628 项实库回归、Redis 指定键正常和读取受限配对。真实 Java 登出后，两条仍有热缓存的 Responses 入口均返回 400，零上游发送、零费用和零 token。Key 查询保留 20 处严格差异，Redis 刚重连时有一笔额外发送和结算。[第 274 轮记录](../../management/testing/results/litellm-parity-20261114/round-274/report.md) · [第 7 节分项](#第-274-轮正式候选-02dbc601-分项结果)

第 268 轮历史候选镜像 `db4c6d1b` 通过真实 Java 两入口热缓存撤销、Key 查询、SSE 读超时及主动断开、628 项实库回归和六项产品联验。Redis 断网缺输入的充足、耗尽两组因参考侧未到断网步骤而缺证，严格差异继续开放。[第 268 轮记录](../../management/testing/results/litellm-parity-20261114/round-268/report.md) · [第 7 节分项](#第-268-轮正式候选-db4c6d1b-分项结果)

第 261 轮为上一轮完成矩阵采集的正式候选，镜像 `5e483317`。冻结源码、构建及安装内容已核验。628 项 PostgreSQL／Redis 实库回归、六项真实产品联验及七服务空库部署通过。13 组 Key 列表的组织筛选、排序与分页同固定参考匹配。真实 Java 撤销后，两个仍有热缓存的入口均为 400、零发送、零费用和零 token。同镜像矩阵证据已封存，严格差异仍开放，第 7 节整体尚未验收。[第 261 轮报告](../../management/testing/results/litellm-parity-20261114/round-261/report.md) · [第 7 节分项](#第-261-轮正式候选-5e483317-分项结果) · [319 个证据文件](../../management/testing/results/litellm-parity-20261114/round-261/section7-evidence.sha256)

第 172 轮历史候选 `3819f9b0` 合批修复流内失败审计和顶层缓存 TTL。585 项 PostgreSQL／Redis 回归、两条入口的流内失败审计、48 组 TTL 配对、六项产品联验、空库部署及三组独占性能通过。[第 172 轮](#第-172-轮流内失败审计与缓存-ttl) · [同镜像报告](../../management/testing/results/litellm-parity-20261114/round-172/report.md)

第 216 轮历史候选镜像为 `e839768f`。同镜像矩阵已完成。606 项 PostgreSQL／Redis 实库回归、两条入口的真实 Java 热缓存撤销、六项产品联验及七服务空库部署通过。费用日志和两个日报的查询配对通过。多模型首次性能超限，第 219 轮同镜像独占复跑通过。严格配对仍有 Redis 和 PostgreSQL 恢复、消费头、预算回读及断连费用差异。第 7 节整体尚未验收。[第 216 轮分项](#第-216-轮正式候选) · [报告](../../management/testing/results/litellm-parity-20261114/round-216/report.md) · [多模型复跑](#第-219-轮多模型负载独占复跑)

第 221 轮在开发配对修复带斜杠的凭据名称。创建、读取、更新、删除、错误方法及尾斜杠的对照字段全部匹配。候选的 Master 鉴权、相邻路径白名单和实库删除也已验证。第 231 轮以正式镜像复验这一分支。[第 221 轮报告](../../management/testing/results/litellm-parity-20261114/round-221/report.md)

第 209 轮历史候选镜像为 `1b189acb`。603 项实库回归、六项产品联验、七服务空库部署及三组独占推理性能通过。PostgreSQL 提交回执丢失和 Redis AOF 积压恢复通过。该轮还记录了 PostgreSQL 定时恢复、Redis 熔断、响应头和预算窗口差异。[第 209 轮分项](#第-209-轮正式候选) · [第 209 轮报告](../../management/testing/results/litellm-parity-20261114/round-209/report.md)

第 213 轮的 PostgreSQL 准入重连修复已纳入第 216 轮镜像。开发配对在恢复首组采样成功，查询引擎单独中断也确认预算读取触发原生重连。第 216 轮正式停库配对中，候选在恢复后 12 秒采样首次通过热入口、20 秒首次通过冷入口。固定参考双入口在 12 秒采样通过，Master 就绪详情、失败分类也有差异。候选七次拒绝均零发送、零费用、零 token，各写一条回执。[开发停库配对](../../management/testing/results/litellm-parity-20261114/round-213/report.md) · [引擎中断](../../management/testing/results/litellm-parity-20261114/round-215/report.md) · [正式停库配对](../../management/testing/results/litellm-parity-20261114/round-216/formal/postgres-timed-recovery/comparison.json)

第 199 轮历史候选镜像为 `038b097a`。镜像审计、600 项 PostgreSQL／Redis 实库回归、六项产品联验和七服务空库部署通过。同镜像的 34 种费用日志查询字段一致，13 种鉴权中 12 种一致。Tag 日报的 35 项对照中 34 项完整匹配。第 7 节整体尚未验收。[第 199 轮报告](../../management/testing/results/litellm-parity-20261114/round-199/report.md)

第 194 轮历史候选为 `4668691e`。真实 Java 双入口热缓存撤销、镜像审计及 599 项 PostgreSQL／Redis 回归通过。34 种费用查询对照字段匹配。PostgreSQL 写入前断连和提交后回执丢失通过同镜像复验。第 7 节整体验收仍开放。[第 194 轮](#第-194-轮离线-prisma-与正式候选) · [同镜像报告](../../management/testing/results/litellm-parity-20261114/round-194/report.md)

第 194 轮同一正式镜像通过六项真实产品联验、七服务空库部署和三组独占性能门槛。月度预算最终回读匹配，组织和 User 首次回读仍不同。Key 消费头在 TTL 内匹配，过期后仍有一个浮点步长的差异。[产品与账务证据](../../management/testing/results/litellm-parity-20261114/round-194/formal/readback-and-product.sha256) · [部署与故障证据](../../management/testing/results/litellm-parity-20261114/round-194/formal/recovery-redis-deployment.sha256) · [性能证据](../../management/testing/results/litellm-parity-20261114/round-194/performance/verified-observations.sha256)

第 205 轮合并日报错误正文和单组织聚合修复并同步到工作区。沿用第 199 轮镜像和只读挂载的双侧对照中，组织日报 11 项、Tag 日报 35 项的完整状态和正文全部匹配。第 208 轮同步费用日志鉴权修复，沿用同镜像的开发配对中 13 种鉴权和 34 种查询全部匹配。第 209 轮正式镜像已确认这三组对照。[合并日报证据](../../management/testing/results/litellm-parity-20261114/round-205/report.md) · [费用鉴权证据](../../management/testing/results/litellm-parity-20261114/round-208/report.md)

第 200 轮用最新正式候选复验 Redis 硬断连。只有组织正额度时，固定参考在断线中成功、重连后拒绝。三个 Tag 正额度同时生效时，参考断线中也拒绝。候选始终断线中拒绝、重连后放行。所有故障拒绝均零发送、零费用和零 token。[正额度配对](../../management/testing/results/litellm-parity-20261114/round-200/report.md) · [原生指标](#第-180-轮断线请求的-redis-原生指标)

第 181 轮复用正式镜像 `3819f9b0` 做 PostgreSQL 故障配对。暂停时两侧两条推理入口均为 503、零发送。恢复后的第一组请求分别为候选 200 和参考 503，到约 20 秒两侧均可用。公开就绪的短缓存窗口一致，刚恢复后的状态、鉴权详情和失败审计仍有差异。[PostgreSQL 配对](../../management/testing/results/litellm-parity-20261114/round-181/report.md)

第 182 轮在开发源码接通 Master 就绪诊断，库正常和暂停时分别返回 200 和 503，无凭据及普通会话 Key 均无法读取详情。已用只读挂载配对，修复待后续批量冻结和正式验收。刚恢复后的数据库状态仍有差异。[诊断修复](../../management/testing/results/litellm-parity-20261114/round-182/report.md)

PostgreSQL 准入拒绝已在开发源码接通零费用审计及 Prisma 断开后的自动回放。第 189 轮两条入口实测的有效热 Key 保留组织、员工、Team 和 Key 别名，冷 Key 及预热后撤销的 Key 只保留指纹，符合第 186 轮固定参考的归属。六次停库拒绝均零发送，合计十笔故障审计各入库一次且用量对象为空。网关无需重启，约 45 秒采样两条推理入口及就绪探针均为 200。开发修复待合批冻结和正式验收。[自动回放](../../management/testing/results/litellm-parity-20261114/round-188/report.md) · [热 Key 归属](../../management/testing/results/litellm-parity-20261114/round-189/report.md)

第 190 轮双侧各暂停 PostgreSQL 约 45 秒，解除暂停的首组独立 SQL 成功，推理两入口均 503、零发送。候选首组就绪为 200，5 秒采样两入口均为 200。固定参考 12 秒采样冷 Key 入口与就绪首次为 200，20 秒采样热 Key 入口首次为 200。候选四笔、参考七笔零费用审计的归属和空用量对象匹配，异常分类有差异。候选四条回执各对应一笔审计，Redis 待写归零。[配对报告](../../management/testing/results/litellm-parity-20261114/round-190/report.md) · [逐项校验](../../management/testing/results/litellm-parity-20261114/round-190/verified-observations.json)

第 192 轮在正常启动路径接通 Prisma P1017 空元数据兼容处理。开发候选实测提交回执丢失及费用写入前断开均恢复为 200。前者保留原已提交费用，后者在 2 秒采样时已补记。四个请求各发一次上游，四笔费用及回执各记一次，Redis 待写归零。该修复已在第 194 轮正式候选完成同镜像复验。[修复前配对](../../management/testing/results/litellm-parity-20261114/round-191/report.md) · [正常启动路径复验](../../management/testing/results/litellm-parity-20261114/round-192/report.md)

历史记录，2026-11-18，仅限第 168 轮镜像和所测分支。第 168 轮正式镜像 `e5f51ef4` 将所测两入口、两种 ID 配置中的 8 项提前结束流错误消息差异降为零，完整 SSE 帧和 JSON 正文匹配。579 项实库回归、真实 Java 撤销和 Desktop 停止续聊通过。严格比较仍退出 1，历史差异与缺证继续开放，第 7 节整体未验收。[第 168 轮](#第-168-轮提前结束流的原生错误说明) · [同镜像证据](../../management/testing/results/litellm-parity-20261114/round-168/evidence.json)

历史记录，2026-11-18，仅限第 167 轮镜像和所测分支。第 167 轮正式镜像 `07c53930` 将所测两入口、两种 ID 配置中的 32 项 SSE 模型名差异及 16 个 JSON 正文差异降为零，完整 SSE 帧仍有 8 项提前结束流的错误消息差异。579 项实库回归、真实 Java 撤销和 Desktop 停止续聊通过。严格比较仍退出 1，历史差异与缺证继续开放，第 7 节整体未验收。[第 167 轮](#第-167-轮公开模型名与完整响应) · [同镜像证据](../../management/testing/results/litellm-parity-20261114/round-167/evidence.json)

历史记录，2026-11-18，仅限第 166 轮镜像和所测分支。第 166 轮正式镜像 `519eb1f1` 将两条入口、两种 ID 配置中的 8 个流内错误对象差异降为零。577 项实库回归、真实 Java 撤销及 Desktop 停止续聊通过。完整 SSE 帧仍有模型字段差异，严格比较退出 1，第 7 节整体未验收。[第 166 轮](#第-166-轮流内原生错误消息) · [同镜像证据](../../management/testing/results/litellm-parity-20261114/round-166/evidence.json)

第 165 轮历史结果，正式镜像 `43ee91e3` 接通开流前已识别原生异常的脱敏消息。两侧各 20 个请求、68 次实际发送和 44 笔费用匹配。8 组错误的 JSON 字段和非耗时文字差异归零，实测耗时及原始正文保留。567 项实库回归、真实 Java 撤销和 Desktop 停止联验通过。仍有 20 个头部字段及持久账务差异，严格配对退出 1，第 7 节整体未验收。[第 165 轮](#第-165-轮开流前的原生错误消息) · [正式配对](../../management/testing/results/litellm-parity-20261114/round-165/comparison.json)

第 164 轮历史结果，正式镜像 `0586d639` 补齐成功响应的四类供应商内容头和三项原生耗时，12 个成功响应中的 84 处字段缺失归零。修正上游夹具的 Python 版本差异后，两侧各 20 个请求、68 次实际发送、44 笔费用匹配。548 项实库回归、真实 Java 撤销和 Desktop 停止联验通过。仍有 20 个其他头部字段差异、8 组公开错误正文及持久账务差异，严格配对退出 1，第 7 节整体未验收。[第 164 轮](#第-164-轮成功响应的内容头与耗时) · [正式配对](../../management/testing/results/litellm-parity-20261114/round-164/comparison.json)

第 163 轮历史结果，正式镜像 `af68f03d` 补齐原生重试次数、回退次数、最大重试数和最终模型组。60 秒采集窗口下，两侧各 20 个请求、68 次实际发送和 44 笔费用完成对照，40 个路由头字段差异归零。548 项实库回归、真实 Java 撤销及 Desktop 停止联验通过。104 个其他头部差异、8 组公开错误正文和持久账务差异仍在，严格配对退出 1，第 7 节整体未验收；原 12 秒采集失败另行保留。[第 163 轮](#第-163-轮原生路由响应头) · [正式配对](../../management/testing/results/litellm-parity-20261114/round-163/comparison.json)

第 162 轮沿用正式镜像 `cb8a0ae8`，每侧补采 28 个请求。原 20 个超时输入本次均在 12 秒内完成，44 笔费用的金额、用量和归属匹配。另四个固定 12 秒断连场景补齐发送与逐笔费用。两条首帧前 SSE 断连后的再次准入仍不同，参考保留预占并返回 422，候选释放后返回 200。扩大响应头和原始错误信息采集后还见既有对照未包含的字段差异，严格配对退出 1，第 7 节整体未验收。[第 162 轮](#第-162-轮重试期间的-12-秒断连) · [配对结果](../../management/testing/results/litellm-parity-20261114/round-162/comparison.json)

第 161 轮正式镜像 `cb8a0ae8` 完成旧 Key 空路由列表的双入口复验。80 个 Responses 和 16 个计数样本的已测 HTTP、实际发送及账务字段与固定参考一致，修正 28 个 HTTP 样本。536 项 PostgreSQL／Redis 回归、真实 Java 撤销及 Desktop 停止联验通过。六组拓扑仍有 10 个 Key 消费头、8 个 Cookie 头和持久预算窗口差异，第 7 节整体未验收。[第 161 轮](#第-161-轮-responses-与计数的空路由准入) · [同镜像证据索引](../../management/testing/results/litellm-parity-20261114/round-161/formal-final/same-image-evidence.json)

第 160 轮正式镜像 `c110d99a` 通过 532 项 PostgreSQL／Redis 实库回归及真实 Java 撤销后的双入口热缓存复验。两条 Responses 入口配对复验 28 个预算拒绝文案及 `0.035` 纯文本额度边界。Desktop 选中流停止后 `2475 ms` 释放预算预占。六组拓扑的 120 个样本和每侧 200 笔费用匹配，严格配对仍有 19 个 Key 消费头、8 个 Cookie 头和持久预算窗口差异。第 7 节整体未验收。[第 160 轮](#第-160-轮-responses-预算拒绝与纯文本估算) · [同镜像证据索引](../../management/testing/results/litellm-parity-20261114/round-160/formal-final/reconciled-evidence.json)

第 159 轮正式镜像 `04964645` 通过 532 项 PostgreSQL／Redis 实库回归，并复验真实 Java 撤销后的两入口热缓存拒绝。固定参考和候选各完成 40 个 Responses 传输配对请求，40 笔失败记录补齐异常类别，22 笔补齐诊断 Tags。第 7 节整体未验收。[第 159 轮](#第-159-轮-responses-传输失败审计) · [同镜像证据索引](../../management/testing/results/litellm-parity-20261114/round-159/formal-final/reconciled-evidence.json)

第 158 轮正式镜像 `228e793e` 在固定参考的 60 个配对请求中补齐两入口数字 `input: 12` 的 500 回包和零费用失败审计。空输入的读超时估算出现实际费用差异，仍待决定。[第 158 轮](#第-158-轮-数字-input-发送前错误) · [同镜像证据索引](../../management/testing/results/litellm-parity-20261114/round-158/formal-final/reconciled-evidence.json)

第 157 轮正式镜像 `bff3b906` 通过 530 项实库回归、真实 Java 撤销后的两入口热缓存对照、六项产品联验、110 个 Team 限额样本及三组独占性能门槛。已复验请求期间接回 Redis、持续断线、连接保持的暂停、并发槽自然到期和三种费用回执故障。返回后才接回 Redis 的熔断行为、月度首次回读、Key 消费头和 8 个供应商 Cookie 响应头仍有差异。[第 157 轮](#第-157-轮-redis-读超时后确认新连接) · [同镜像证据索引](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/reconciled-evidence.json)

此前第 142 轮正式镜像 `5c7a4a30` 已通过 517 项 PostgreSQL／Redis 实库回归、真实 Java 撤权与恢复、Desktop 普通流式、停止、工具续聊及 CSV，单模型、多模型和混合负载性能均通过。六组 Router 拓扑的 120 个样本已核对实际发送、HTTP 状态、SSE 终态、每侧 200 笔费用和可信日报。已激活的组织、User 和 Tag 月度预算准入配对，直接上游 HTTP 失败日志标签修复已在正式镜像确认。同版补齐跨月故障的逐笔费用、预算窗口及可信日报；Key 到期等号和模型范围均空的差异按 §1.3 的已有合同处理。第 143 轮开发镜像已修复月度预算重置时间的 21 处回读差异，待正式镜像复验。Key RPM 热更新和隔离的 10 个样本配对。第 144 轮开发镜像补齐 Team RPM、TPM 管理写入，24 个样本的状态及限额回读配对。第 148 轮按确认的参考行为复现热 Key 在下调后的首笔可用原限额发送，随后按当前限额拒绝；调高、省略和清空的原六处准入差异已在隔离实库复验消除。第 145 轮实测两个组织的跨版本恢复及回切，第 134 轮与第 144 轮在所测组合的 Key 累计保持一致，第 133 轮已结算费用的 Key 累计仍有缺口。第 145 轮开发镜像通过 JSON 和 SSE 的跨企业、跨员工响应缓存隔离定向回归。回切第 144 轮会重新命中其尚未过期的共享缓存。第 146 轮开发镜像通过 518 项实库回归和会话校验拒绝时的 JSON、SSE 热缓存反例。真实 Java 已复现修复前两条入口泄出热缓存内容，并在第 146 轮开发镜像验证原生 Responses 的 JSON、SSE 均拒绝。Chat 转换 SSE 正常完成但未写入可观察的缓存键。第 147 轮另复现并修复流中回退到热缓存的准入缺口，企业包确定请求护栏列表。两项定向回归通过，第 146 轮镜像挂载改动后 520 项 PostgreSQL／Redis 回归通过，第 149 轮正式镜像的实库复跑也通过。第 147 轮实库配对确认组织月预算稳定回读及 422 准入一致，首次批写前仍有短时回读差异；在途 Redis 断线的流终态与成功费用一致，重连窗口的状态码和失败日报仍不同。Key 消费头、供应商 Cookie、授权和账务恢复仍有开放分支。共享供应商账号的旧响应 ID 远程续接待可验证的用户资源隔离，存量原地替换待匹配备份或独立账务证明。[开放分支](#61-已复现的待处理分支) · [第 148 轮](#第-148-轮-team-限额缓存窗口) · [第 147 轮](#第-147-轮流中缓存回退和护栏选择) · [第 146 轮](#第-146-轮会话撤销后的响应缓存) · [第 145 轮](#第-145-轮跨版本账务与响应缓存隔离) · [第 144 轮](#第-144-轮-team-限额管理与热更新) · [第 143 轮](#第-143-轮限额热更新与月度预算时间戳) · [第 142 轮](#第-142-轮正式候选-5c7a4a30) · [第 141 轮](#第-141-轮跨模型读超时附属费用) · [第 140 轮](#第-140-轮计数凭据等待期间撤权) · [第 138 轮](#第-138-轮正式候选-3853e891) · [第 137 轮](#第-137-轮正式候选-7058c9d8) · [第 136 轮](#第-136-轮正式候选-9461969f) · [第 135 轮](#第-135-轮正式候选-adc14d1c) · [第 134 轮](#64-第-134-轮接续验证) · [第 133 轮](#63-第-133-轮核心改动复核)

[2026-11-14 执行记录](litellm-enterprise-behavior-parity-execution-20261114.md)保存新版参考与当前候选的双环境结果、证据摘要和复跑方法。[原重写计划](litellm-enterprise-clean-room-implementation-plan.md)和[2026-11-13 记录](litellm-enterprise-clean-room-discovery-20261112.md)保留其当时版本、范围和结果，不能作为当前代码已完整等价的结论。

## 1 目标与范围

`daswork_enterprise` 独立实现当前 dasWork 产品实际依赖、且由上游 `enterprise/` 提供的企业级能力。以固定版 `v1.109.1` 的企业目录、核心调用点及实际产品调用为依据，登记每项能力的调用方、上游实现归属、许可和运行时门槛、替代接点及验收用例。产品未使用且接线未影响的企业能力列为不适用，记录依据。 [固定版企业目录](https://github.com/BerriAI/litellm/tree/6c4ead4fc064d14e36b0c69d6795acc130c866bf/enterprise) · [原洁净室实施计划](litellm-enterprise-clean-room-implementation-plan.md#目标与交付边界)

以原生 LiteLLM Proxy 为主入口。将开发 `daswork_enterprise` 后改动的 MIT 核心行为逐处恢复到批准的开源基线，保留接通产品能力所必需的最小补丁。`daswork_enterprise` 提供自研企业实现，通过原生配置、Hook、注册机制或已有企业调用点接入。原生路由、通用业务逻辑和原有权限检查仍由 LiteLLM 核心负责。上游企业许可状态保持关闭，正式镜像独立于上游企业源码、包及许可证运行。 [核心恢复与接线规则](#23-目标代码归属与迁移顺序)

**保留范围内的全量黑盒验证。** 覆盖实际替代的企业能力、受接线影响的原生入口、当前仍被接管、拦截、关闭或绕过的可观察分支，以及 Java 和 Desktop 的现行产品合同。同名接口的其他合法参数和异常分支按入口的实际开放范围核对。固定相同输入、配置、状态和故障条件，比对 HTTP、响应头、流事件、实际发送、持久化副作用、费用归属、并发和恢复。已有合同差异按 §1.3 验证。

保留洁净室分工。本文件属于调研和验证材料，独立实现方的输入沿用原计划的审核和隔离要求。同一场景两次有效配对仍有同一差异时，调研或验证方可按 [第 5.6 节](#56-两次不一致后的源码调研)直接查阅固定版本的企业源码定位原因。实现方接收审核后的公开行为规格、合成输入、预期结果及副作用。

### 1.1 固定比较基线

| 对象 | 本轮起点 | 使用方式 |
| --- | --- | --- |
| 第 168 轮正式候选 | `b41d3167ae4d7e3aacfee08c94c59149899a14e7` | 文件树 `100695cba0cc019f8d341df00065a73e1ba20d79`，正式镜像 `sha256:e5f51ef4105b2fd7fe7d8b9818b12fe8624191fe1a33bc40ffd9e95bcd68ddd1`。本轮完整响应对照见第 168 轮，第 7 节整体未验收 |
| 第 167 轮正式候选 | `d197d526cd36103bedd74d4e9f460a329001b498` | 文件树 `8b0c0e6fbaac762b1e7569b044faf2cd835c2186`，正式镜像 `sha256:07c53930304e42bb9f1e4cac647f9bee58814ab2fa72c0c3c3621606e6496a50`。本轮模型名和完整响应对照见第 167 轮，第 7 节整体未验收 |
| 第 166 轮正式候选 | `fe790e97459135bcd344e78194cd699baf5f62e9` | 文件树 `5546a20be7731ad3a364e019d4331d085271bac5`，正式镜像 `sha256:519eb1f1dd046167fa31dea22cc92e551ee3168b781affa4f698b45a522cd30c`。本轮流内消息和同镜像回归见第 166 轮，第 7 节整体未验收 |
| 第 165 轮正式候选 | `b771fe5aae28844e5e6727c6364ad1a4f3c950e7` | 文件树 `999a95edf8661268ff8dea0c1490ef90fbee33aa`，正式镜像 `sha256:43ee91e356e18acac733a0dbff2e8d99e34fa53da0edaa410b028ad21d6af6cc`。本轮原生错误消息及实库结果见第 165 轮，第 7 节整体未验收 |
| 第 164 轮正式候选 | `38e88fbca7235ce57e3794d0fefdcc2761794c8f` | 文件树 `a5d8545d3c5403278c8e0a4cc022750abc7dbfb3`，正式镜像 `sha256:0586d639d8dbca216f058a86662de21615624b1be9c6c133bb72035cff18c97d`。本轮成功响应头及实库结果见第 164 轮，第 7 节整体未验收 |
| 第 163 轮正式候选 | `5d14637ec5cf1d329c124e1dee860cf29e24d987` | 文件树 `70621973f756cafe1cc6a3b947845241f61aa988`，正式镜像 `sha256:af68f03dafaa945b35438a496ca448a45133c91bbe7be49af23864d07f0bb286`。本轮路由头及实库结果见第 163 轮，第 7 节整体未验收 |
| 当前主仓 | `d77de4fcabcab4ba3e8b02486402e75e904f4434` | 所有本轮源码判断的起点；文档提交本身不改变运行时 |
| 审查起点候选 fork | `41440d5a504399f3ca8e08288448f30ee91454b8` | 已导入 subtree 的来源。`litellm/` 文件树为 `eaa3c4961a5835a9f3559eef448fade93f712bcc` |
| 本轮合并修复快照 | `f90b4896df8dfef944189bd665913b4f7d8a2ce4` | 隔离构建的文件树为 `e1189d8b4a66bad9a5bd6ab592082c5e3c3a92a8`，修复已同步至工作区 |
| 本轮第二次合并修复快照 | `e98ffb83ae36b63e43fa6e4fced649b75cb27660` | 文件树 `bb3f942194c707dc3ff17a45e45a2d303ee93785`，包含供应商错误、公开探针和 schema 自检修复，工作区已同步 |
| 隔离正式构建 | `7d3fe74de36da51bc7c9c6904aae8fbee2824027` | 文件树 `218ecb1d3b1aa8e98e495c67523d6e7b489a9f64`，已在临时主仓通过 subtree 构建与镜像审计，实库回归 124 项通过 |
| 模型启停修复正式构建 | `efbb8dcf06b9ee011a53ccd02970d01296504654` | 文件树 `87ea0a2450cb14cb014b9099920b095f508a39fb`，已通过定向前后回归、subtree 构建、镜像审计及真实网关双环境复验，测试镜像实库回归 125 项通过，工作区已同步 |
| 失败用量及计费修复正式构建 | `b78d0cf2b6af84d9d3597a6d5ca1aff2ac0d133d` | 文件树 `a89239baf258d2168016893d2eaa952b1e7a2d70`；正式镜像审计、默认传输的八个配对样本通过，实库回归 134 项通过，工作区已同步 |
| RPM、撤销与 HTTPX 修复正式构建 | `6be5973944a056122c99f00036fcdaacc4ea59d5` | 文件树 `54777a16b49df84668e5496d44c63f321741e577`。正式镜像离线审计通过，实库回归 151 项通过，工作区已同步 |
| TPM 与并发修复正式构建 | `a0540144e1f25fe00986db118ab388f1bc575af1` | 文件树 `44cc9ac9ac85792a46a4788e5c03cc5772700ef1`。正式镜像离线审计通过，实库回归 162 项通过，工作区已同步 |
| 请求前 Hook、TPM 窗口和 Key 调额修复正式构建 | `bb3e0a658e947212c6f305bbb1c329e0e09e9b29` | 文件树 `a92971bbdefd44e5b731f0f6171d13c7759bb38b`。离线镜像审计、实库回归 171 项及同镜像隔离七服务部署通过，工作区已同步 |
| 存量 Team/User RPM 和账本就绪修复正式构建 | `eb35913607b5e6bce5d7239a1b1eb2efd7c48390` | 文件树 `bfd9429e2198e005aa60853f07588c5861d3ae82`。镜像离线审计、实库回归 183 项及合成账本故障复验通过，工作区已同步。配对校验见第 56 轮 |
| 同名部署重试、请求前 guardrail、输入计数和 Team/User 限额正式构建 | `cc39c3ec618a890cd05c6a7b74ade0e18e8202a2` | 文件树 `b3fa10a91c7b9ccd6bd8dac3f68aafe63fa37458`。镜像离线审计、实库回归 222 项、同镜像的隔离七服务部署通过，工作区已同步。具体配对差异见执行记录 |
| 会话重试检查及可信 Key 别名正式构建 | `f94f4af398a3354e46c09e16c0c33b44e29b3899` | 文件树 `bef9344398eca3690bb29eabeabab76f5f4ffc38`。镜像离线审计、302 项实库回归、第 62 至 63 轮定向复测和隔离七服务部署通过。工作区已同步 |
| Tag 并发归属和别名冲突正式构建 | `4423ac1869c35c4466d3d5bf693a7db7fe56da3f` | 文件树 `7fc6863dc127b3930619497d1ecebef776e19959`，307 项实库回归、镜像审计及第 65、66 轮定向复测通过。相同运行源码及测试适配器修复已同步 |
| 推理会话、搜索工具费、Responses 参数及溢出处理正式构建 | `c627d5248a1eecd96fd8e4fc3e40b0e07d7df469` | 文件树 `4fb38bc35906ffe84791f9255639004650d35b62`。镜像审计通过，339 项实库回归及隔离七服务部署通过，工作区已同步。见第 63、67 至 70 轮复验及第 72、73 轮 |
| 计数会话准入与非流式重试正式构建 | `74947b6293af6a34cbab08bed9c8dc7c90341855` | 文件树 `8d82d4b1bdbe9fa6950125b85f06ce2f27bdafda`。镜像审计、351 项实库回归、第 72、73 轮定向复跑与隔离七服务部署通过，工作区已同步 |
| 在途改价、流式切换与预算拒绝审计正式构建 | `5a34ef66caeb2d6bf079a29c8da2028dd956391e` | 文件树 `41952a8ffc4244055ec46b1bc583cd18152dcc4b`。103 项定向实库回归中旧源码 32 项失败，合并后全部通过。合并源码完整实库回归 385 项通过，正式镜像审计、第 75 至 78 轮定向复跑和隔离七服务部署通过，工作区已同步 |
| Desktop 元数据、开流重试和失败输入用量正式构建 | `a5b89a9c0fe5540b4bbd385816d0bff0fd5d4f39` | 文件树 `c0babe69836da4a5a909d2a3e53b34ce63e4aa72`，已同步工作区。完整实库回归 425 项通过，正式镜像审计、六轮定向复跑、真实 Desktop 普通聊天及注销、隔离七服务部署通过 |
| 在途改绑追加预占修复源码 | `f2b537821c580111788a07ab043ff16a41d7a461` | 文件树 `7c90c57eefb816b10c776907b7b4531b47f2fb6a`。静态检查及 427 项回归通过，修复账本挂载复验见第 98 轮。Docker 存储错误阻断正式构建和产品复验 |
| 合批取消修复源码 | `0fb8f2277db71a58952da8234a40a7afb11054d1` | 文件树 `0a6a4dfd6cc2ca78b8483b7dcd3337bec80e55dc`，叠加在途改绑修复。第 99 轮的合批定向回归和改动范围静态检查通过，待正式构建和实库回归 |
| 逐请求费用日志开关修复源码 | `a2741b664663a91ed209d352d1db85ff789ac91d` | 文件树 `9b23ab8b3a30c1ab945f217c28a9288a311e2d78`。第 100 轮在 PostgreSQL 验证关闭日志后预算、日报和重放，定向静态检查通过。Redis 使用合成边界，待正式构建及双环境复验 |
| 旧输入计数审计记录恢复修复源码 | `f31d7a3e262b59a30a179d76b7c253f4e04f594c` | 文件树 `1e222dc1c8dc64d33e634b95b60813302e9a2bea`。第 101 轮用真实 Redis AOF 强停重启及 PostgreSQL 复验旧记录恢复、关闭日志及重复回放。正式构建、HTTP 和 Desktop 待验 |
| 费用更新开关修复源码 | `7eaa8ad4cb15bbec1ba3f7dc6c36cb2c357d7ea9` | 文件树 `8e8a40494a0f254067068c1ca9fba4c77fa61770`。第 102 轮验证旧产品回调及候选在 PostgreSQL、Redis AOF 上的新增费用和历史回放行为。正式构建、HTTP 和 Desktop 待验 |
| 失败费用开关修复源码 | `ece6a7428a5c87af9d63daaef7a53d03655fc404` | 文件树 `f4b45bc58ab5ded0030b9d93b9d562cf867cd112`。第 103 轮执行 `v1.109.1` 和旧产品失败回调，并在 PostgreSQL、Redis 上验证结算。正式构建、HTTP 和 Desktop 待验 |
| 路由前失败日志开关修复源码 | `c7211036d47140fb307ac27753a95581e6718b91` | 文件树 `996c5080f1c68b96c67ed2d5261faf476fc95b87`。第 104 轮验证固定版本的路由前标记和异常分类，以及候选已有失败行在 PostgreSQL、Redis 上的开关行为。正式构建、HTTP 和 Desktop 待验 |
| 缺失模型的错误和落账修复源码 | `bfe3f15e7a56c6b1393e0242fc641bd320a35d58` | 文件树 `e26a59c48d358b8ce04ec8dd9bfe51d5d9e1119e`。第 105 轮用第 75 轮正式原生结果定义响应和账务预期，再以候选 HTTP 处理函数及实际 PostgreSQL、Redis 验证。完整网关、正式镜像与 Desktop 待验 |
| 普通 Responses 鉴权错误及审计修复源码 | `5f2f731b350c6fb9de4960af0ef95c7d24f6040f` | 文件树 `438186b67edf3fc73b948752eb92299b2332aea1`。第 106、107 轮在两条 HTTP 入口及实际 PostgreSQL、Redis 上验证缺凭据、未知 Key 和过期 Key 的公开错误、失败审计和日志开关。禁用状态和正式镜像待验 |
| 普通 Responses 禁用鉴权复验 | `sha256:390ae21f78ff55f857fb21d0a191e3717c171bbd200e462b423e9c3172a9d73b` | 第 108 轮覆盖构建在 `a5b89a9c` 基础镜像上，运行完整网关，在两条 HTTP 入口及真实 PostgreSQL、Redis 配对鉴权和审计。源码摘要和范围见[第 108 轮证据](../../management/testing/results/litellm-parity-20261114/round-108/summary.json) |
| 普通 Responses 正文解析复验 | `sha256:9e452b7bfbac536747b8bcf11291879b30ad25e5cca840407e580d1f40a03464` | 第 109 轮覆盖第 108 轮候选运行时的三个 Python 文件。两条 HTTP 路由配对 46 个输入，候选包完整实库回归 441 项通过。[第 109 轮证据](../../management/testing/results/litellm-parity-20261114/round-109/summary.json) |
| 普通 Responses 必填检查与失败审计复验 | `sha256:b9bb75392ccb5ffe108a6316cf87947f27178688d20120578b84d02566b19766` | 第 110 轮在第 109 轮候选上覆盖三个 Python 文件。两条 HTTP 路由的 58 个样本中，48 个 HTTP 投影和 42 条原生失败行投影匹配，完整候选包实库回归 443 项通过。[第 110 轮证据](../../management/testing/results/litellm-parity-20261114/round-110/summary.json) |
| Responses 缺失输入的请求 Hook 前预算估算 | `sha256:df983aea37c37290de0254bdacee176fa53d83707604da936b7a8af0db7c41a0` | 第 111 轮在第 110 轮候选上覆盖四个 Python 文件。两条路由共 52 个样本，46 个 HTTP 投影和 38 条原版失败行投影匹配。完整候选包实库回归 443 项通过。[第 111 轮证据](../../management/testing/results/litellm-parity-20261114/round-111/summary.json) |
| Responses 模型校验、默认模型与请求 Hook | `sha256:1296a0619f115a9af63686fb9cd9e0ae4eb82721743662af8c0eb754e54497b6` | 第 113 轮在第 111 轮镜像上覆盖三个 Python 文件，固定参考同配置配对共 100 个请求。连接失败的两个样本保留差异。此行是隔离覆盖镜像身份，正式构建继续追踪。[第 113 轮证据](../../management/testing/results/litellm-parity-20261114/round-113/summary.json) |
| Responses 默认模型优先级与在途请求归属 | `sha256:9b2ed00f369ec8b197b78b7d0bc69208e5855f9bcf484dd05c69e226d19bec42` | 第 114 轮在第 113 轮隔离镜像上覆盖推理及账本两个文件。两条入口配对同配置样本，另分别验证直接写库和真实管理接口改绑。[第 114 轮证据](../../management/testing/results/litellm-parity-20261114/round-114/summary.json) |
| Responses 配置请求 Hook 拒绝 | `sha256:a02fc386b79044d4966cd31d60f332ca03f251260aa1e023a9d2fb4e5cc543a9` | 第 115 轮在第 114 轮镜像上覆盖推理和账本两个文件。两条入口配对 116 个样本，覆盖默认模型、Hook 抛异常、返回拒绝和 RPM 组合。[第 115 轮证据](../../management/testing/results/litellm-parity-20261114/round-115/summary.json) |
| Responses Key RPM、请求 Hook 和必填校验 | `sha256:ff9d423bd7021a6cd6cf12783b3528a20be3a9c304deabb2988d1d33c4ba6e97` | 第 116 轮在第 115 轮镜像上覆盖推理和账本两个文件。三种配置配对 204 个请求及 72 组跨入口 Redis 计数。[第 116 轮证据](../../management/testing/results/litellm-parity-20261114/round-116/summary.json) |
| Responses 成功费用标签和 Java 部门日志 | `sha256:dabf65e3445ee2e5af75721e39a3b4421f1da2d2c8a0cebfb05c66e62c3cd574` | 第 117 轮覆盖推理和账本，三种配置配对 96 个成功请求。Java 部门日志读取单独执行新旧代码回归。[第 117 轮证据](../../management/testing/results/litellm-parity-20261114/round-117/summary.json) |
| 诊断标签费用恢复与回切 | 第 117 轮写入镜像、第 116 轮旧镜像 | 第 118 轮在同一 PostgreSQL 和协调 Redis 上验证直接回切拒绝、恢复、重复回放、排空后回切及原 Key 准入。部署就绪探针在两种实库状态下复验。[第 118 轮证据](../../management/testing/results/litellm-parity-20261114/round-118/summary.json) |
| Responses 费用日志请求 ID | 固定原版 `v1.109.1`、第 117 轮候选 | 第 119 轮配对 24 个请求。默认及关闭响应 ID 保护分别比较两种协议、两条入口和复用 ID。管理列表读取修复另外运行前后端回归。[第 119 轮证据](../../management/testing/results/litellm-parity-20261114/round-119/summary.json) |
| Responses 成功费用日志写入、诊断读取与回放 | `sha256:16ecc00a5db21a3ff820dc2874b78ba7e8806bd1df08c1121ff496df6f02bb0c` | 第 120 轮在第 117 轮隔离镜像上覆盖推理与账本，复跑第 119 轮两组共 24 个成功请求。Java 诊断、V065 至 V066 迁移与候选回切独立验证。[第 120 轮证据](../../management/testing/results/litellm-parity-20261114/round-120/summary.json) |
| Responses 终态和部分流费用日志 ID | `sha256:3f6e1369789f24753f5409bc333fb8ee64f1351b954566267562c869bcb8e131` | 第 121 轮基于第 120 轮镜像覆盖推理文件。两种配置、两条入口、14 类场景三侧对照，修复 20 个费用 ID 样本。[第 121 轮证据](../../management/testing/results/litellm-parity-20261114/round-121/summary.json) |
| 新版原生目标 | `v1.109.1`，`6c4ead4fc064d14e36b0c69d6795acc130c866bf` | 在验证环境取得原始版本及可用授权条件，记录全部附加配置和补丁；当前候选中的开源源码用于定位，不能冒充完整原版环境 |
| 批准的开源基线 | `b2bae43fdefdeab4ac7aae08dba402dbd9dddff7` | 用于恢复核心、审查补丁及核对 DasWork 接入关闭时的原生行为。比较时将快照根目录下的 `litellm/` 对应到主仓 `litellm/litellm/`。[基线约定](../../litellm/daswork_enterprise/AGENTS.md) |
| 旧产品基线 | `246c0e126b6ef09654af058a9f0cb966ad78c18d` | 本地 `reference-projects/litellm` 对照，以及原产品日期计价、预算及恢复补丁的行为来源；不得与新版结果混用 |
| 历史候选验收 | fork `a530cd8b8747e1dcfe15b8153d1e3c60de3bffe9`，镜像 `sha256:95ad3aed7e262e9aead3d3e2e5a1cfda5876ae059f48abf40acd22b0f976c333` | [历史证据清单](litellm-enterprise-clean-room-evidence-20261113.json)只绑定此版本，当前候选后来改动了异常与恢复逻辑 |

每个用例写明以新版原生还是旧产品合同为预期。两者不同必须明确列出，不能在不同用例中挑选更容易通过的结果。参考环境的企业许可或既有测试授权夹具只用于参考侧；候选不引入真实或模拟许可。

已从本地其他 worktree 恢复历史证据清单引用的 60 个工件，并逐个核验哈希。旧证据按对应候选版本解释，新增复测范围见[执行记录](litellm-enterprise-behavior-parity-execution-20261114.md)。

### 1.2 状态与证据标准

| 状态 | 含义 | 能否通过一致性验收 |
| --- | --- | --- |
| 待验证 | 已列检查点，尚无足够配对证据；可以已有候选测试或历史记录 | 否 |
| 差异已确认 | 源码或定向探针确认差异；具体端到端影响仍按该项限定 | 否，修复并重验或进入差异决定 |
| 风险待复现 | 发现缺失路径或可疑分支，尚未证明完整运行结果 | 否，不写成已发生事故或已证实漏洞 |
| 合同差异 | 现有产品合同已明确改变原生行为；需独立记录来源、适用范围和验证 | 不能标为原生一致；可作为有依据的验收例外 |
| 一致已验证 | 固定两侧身份，同一输入及故障调度的响应和副作用符合预期 | 仅对证据覆盖的版本、配置与分支有效 |

优先级 P1 用于权限、费用和可恢复性风险，P2 用于其余兼容与可用性差异。优先级不等于漏洞定级。只有当该项所有列出的分支通过，才标为“一致已验证”。历史证据先确认版本和可重放性。

### 1.3 差异决定

| 差异 | 现有依据 | 本轮处理 |
| --- | --- | --- |
| 候选无需企业许可 | 原重写计划目标 | 保留；仍核对身份、企业范围及未认证拒绝，不以去许可取消业务权限 |
| 最终实际发送的 Responses 模型必须获授权 | [第一批规格](litellm-enterprise-clean-room-batch-01-contract.md#L26) | 第 114 轮中，Key 仅授权备选模型时，原版可将该显式模型或缺失模型改为默认模型并返回 200。候选拒绝未授权的最终模型，返回 403、零上游、零正费用。第 142 轮补验 Team、成员模型范围均空且未显式禁用的存量组合，两条入口的原版均 200、各发一次，候选均 403、零发送，各保留一笔零费用失败；有明确授权来源时两侧继承并发送。 |
| Key 到期时停止上游调用 | [第一批规格的 Key 到期要求](litellm-enterprise-clean-room-batch-01-contract.md#L27) · [Java 到期判定](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyService.java#L115) | 第 142 轮固定时钟在存储的精确到期时刻检查两条入口和两种调用历史。原版四个请求均 200、各发一次并计 `0.026`。候选均 401、零发送，每次保留零费用失败，和 Java 的到期边界一致。到期前两侧成功，到期后一秒两侧均 401、零发送。 |
| 服务端可信 Tags，拒绝外部覆盖 | [第一批规格](litellm-enterprise-clean-room-batch-01-contract.md)及[预算设计](litellm-enterprise-budget-design.md) | 第 117 轮在原始日志恢复诊断 Tags。原版为这些 Tags 单独生成日报条目，候选的成功调用只按三层可信部门 Tags 写入部门日报及预算。Java 历史部门筛选仍要求原有可信归属 |
| 供应商复用响应 ID 时每笔成功调用仍可独立回读 | [第一批规格的费用关联](litellm-enterprise-clean-room-batch-01-contract.md#L32)及[每次调用回读检查](litellm-enterprise-clean-room-batch-01-contract.md#L79) | 第 120 轮原版两种配置各缺 1、3 条原始费用行，日报仍分别为 12 笔。候选为这 4 笔使用独立调用 ID，按 `litellm_call_id` 可逐笔查询，并保留两组相同的可信部门日报金额和笔数。原生 ID 对已占用该 ID 的费用行仍有效 |
| Java 会话 Hook 与 `client_metadata` 的处理 | 第一批规格 | 按产品合同验证，同时检查它是否遗漏原生其他权限与状态检查 |
| 单实例、上海月度预算、禁止后台执行等产品约束 | 原计划及第一批规格 | 逐项记录适用范围；同名原生能力的其他模式不能写成已兼容 |
| 对外只发布 `POST /responses`、`POST /v1/responses` | [现行部署规则](../../deployments/daswork/inference.nginx.conf#L9)及[运行时裁剪决定](../adr/2026-11-08-litellm-runtime-simplification-proposal.md#2026-11-09-实施进展) | 外部保持错误方法 405、其他路径 404。内部网关的已有响应操作在 INF-08、AUTH-06 单独追踪 |
| 取消流后的预算收尾在 30 秒内完成 | [第一批并发取消规格](litellm-enterprise-clean-room-batch-01-contract.md#L47) | 保持已发出流的产品要求。第 89 至 91 轮原生无文本流的计数与准入差异保留在 LED-05；一条流已产生文本的 Desktop 用例复验通过，双 Key 等其他组合继续核对 |
| 组织零额度拒绝后续推理，组织额度不能清空为 null | [第一批规格](litellm-enterprise-clean-room-batch-01-contract.md) | 第 55 轮测得原生接受零和 null，并在这两种状态下放行。候选保留零额度拒绝和非负数字校验。省略字段、找不到主体与错误信封按 ADM-04 独立追踪 |
| 实际将发送的请求必须有足够预算 | [第一批规格的预算和调岗规则](litellm-enterprise-clean-room-batch-01-contract.md#L35) | 第 135 轮确认六个输入修复和一个旧部门额度降零场景。原版各发送一次、费用 `0.026`。候选均 422、零发送和零费用，原始失败行保留组织、员工、Team，叶 Tag 无新增行。第 137 轮复核原版实际拒绝的四个对照，零费用失败行和可信 Tag 计数规则与候选一致。按合同保留拒绝，具体错误文案仍有差异。 |
| 仅组织限额的计费请求在预算协调失效时拒绝 | [第一批规格的故障拒绝要求](litellm-enterprise-clean-room-batch-01-contract.md#L48)及[预算设计的失败拒绝配置](litellm-enterprise-budget-design.md#L88) | 两侧启用 `fail_closed_budget_enforcement`。仅组织限额 200、已入账 `0.026`、无在途请求时，物理断开 Redis 后，固定参考放行合法 `/responses` 并多记 `0.026`。正式候选返回 503，零发送、零费用、零 token，保留原组织、Team 和用户的失败审计。同一原 Key 在重连约 65 秒后恢复。此观测分支符合既有合同，其他预算分支及实际积压回放按各自用例验收。[第 292 轮中继复算](../../management/testing/results/litellm-parity-20261114/round-292/independent-verification.json) · [第 294 轮物理断网复算](../../management/testing/results/litellm-parity-20261114/round-294/redis-organization/verified.json) |
| 报表仅支持指定组织、分组与 `api_key_limit=1` | [第二批规格](litellm-enterprise-clean-room-batch-02-contract.md) | 登记为接口范围限制；确认本次要求是否需要扩展时列具体差异，不默默扩展或忽略 |
| 关闭重试、改分页单位、裁剪计费用量、统一错误等 | 不能仅凭当前实现或测试推定已获认可 | 默认作为待修复或待明确的差异，不新增验收例外 |

新增例外必须有具体输入、原生行为、候选行为、理由、影响及决定来源。不能为让测试通过而补写例外。若原生本身存在缺陷，先记录并评估，不自动复制其安全或数据错误。

## 2 入口与函数盘点

审查起点的 AST 盘点得到 `daswork_enterprise/` 顶层 15 个 Python 文件、146 个函数或方法定义（包含嵌套函数及协议声明）、28 个直接注册的 HTTP 方法与路径。另有 12 个固定原生转发入口和 4 个按路径参数匹配的转发操作。模型启停修复新增两个固定转发入口，Master Key 详情新增一个固定转发入口。该盘点尚需展开原生传递调用的全部分支。

### 2.1 HTTP 入口覆盖

| 入口 | 候选负责位置 | 执行项 |
| --- | --- | --- |
| `POST /budget/new`、`POST /budget/info` | `app.management`、`Subjects.budget_*`、原生 `BudgetRepository` | ADM-01、ADM-02 |
| `POST /organization/new`、`GET /organization/info`、`PATCH /organization/update` | 原生 `build_organization_actions_router`、`Subjects.organization_*`、原生 `OrganizationRepository` 和 `BudgetRepository` | ADM-03、ADM-04 |
| `POST /tag/new`、`POST /tag/info`、`POST /tag/update` | `Subjects.tag_*`、原生 `TagRepository` 和 `BudgetRepository` | ADM-05、ADM-06 |
| `POST /user/new`、`GET /user/info`、`POST /user/update` | `Subjects.user_*`、原生 `UserRepository` 和用户缓存失效 | ADM-07、ADM-08 |
| `POST /team/new`、`GET /team/info`、`POST /team/update` | `Subjects.team_*`、创建使用原生 `TeamRepository` | ADM-09、ADM-10 |
| `POST /team/member_add`、`POST /team/member_update`、`POST /team/member_delete` | `Subjects.member_*` | ADM-11、ADM-12 |
| `POST /key/generate`、`POST /key/update` | 签发走原生 `apply_key_generate`，限额更新和完整改绑走原生 `apply_key_update`。`Subjects` 在提交事务中复核会话，签发和改绑同时认领 Tag | KEY-01 至 KEY-04、KEY-07、KEY-08 |
| `GET /key/list` | `NativeManagement` 校验 Master，原生开源 `list_keys` 查询、投影及分页 | KEY-05、AUTH-01 |
| `GET /key/info` | Master 与单个 Key 指纹校验后由原生开源路由回读现存及归档记录 | KEY-05、AUTH-01 |
| `POST /key/delete` | 产品 Master 校验后由原生开源路由执行 | KEY-06 至 KEY-08、AUTH-01 |
| `POST /key/block`、`POST /key/unblock` | 原生 Key 管理路由负责鉴权及状态写入。Master、原生代理管理员、目标 Team 和目标 Org 管理员按原生权限处理。外部推理入口只接收 Responses | BASE-02、AUTH-08。第 296 轮启用时 404 已在第 299 轮修复。第 300 轮修复启用时六项原生角色 403。批准根、关闭态和启用态各 16 项实库结果一致，普通员工和跨范围管理员被拒绝，无凭据返回 401，拒绝时目标状态不变。固定参考的完整实际 HTTP 配对仍开放。[角色复算](../../management/testing/results/litellm-parity-20261114/round-300/key-role-pair/verified.json) |
| `POST /responses`、`POST /v1/responses` | `app.respond`、`inference.responses`、`dispatch`、`events` | AUTH、INF、ROUTE、COST、LED |
| `POST /responses/input_tokens`、`POST /v1/responses/input_tokens`、`POST /openai/v1/responses/input_tokens` | 原生 `responses_input_tokens`、`input_tokens.prepare_count_response`、`Ledger.count_session` | INF-08、AUTH-01、AUTH-06 |
| `GET /organization/daily/activity/aggregated`、`GET /tag/daily/activity`、`GET /organization/daily/activity/export` | `build_reporting_router` | REP-01 至 REP-08 |
| `GET /health/liveliness`、`GET /health/readiness` | `create_app.gateway_readiness`、原生公开探针 | OPS-04、LED-11 |
| `GET /health/readiness/details` | `NativeManagement`、原生 `health_readiness_details` | OPS-04、AUTH-02 |
| `GET /model/info`、`GET /v1/model/info`、`GET /utils/model_info`、`GET /model/cost_map/source`、`POST /reload/model_cost_map` | `NativeManagement` 转发 | ROUTE-04、COST-06、OPS-03 |
| `GET /health`、`POST /model/new`、`POST /model/delete`、`POST /model/update`、`PATCH /model/{id}/update`、`POST /model/block`、`POST /model/unblock` | `NativeManagement` 转发 | ROUTE-04、ROUTE-05、OPS-03 |
| `GET /credentials`、`POST /credentials`、`PATCH /credentials/{name}`、`DELETE /credentials/{name}`、`GET /credentials/by_name/{name}` | `NativeManagement` 转发 | ROUTE-05、OPS-03 |
| `GET /spend/logs/v2` | `NativeManagement` 转发 | REP-05、AUTH-01 |
| 未列出的路径、错误方法、尾斜杠、WebSocket | `NativeManagement.__call__`、FastAPI | BASE-02、INF-08、OPS-03 |

反查 Java 生产调用时，`blockKeyModelAccess` 只有适配器声明，直接调用方位于单测和单独的原生开发镜像集成测试。第 296 轮 Java 与 Desktop 的账号撤权专项覆盖登出、禁用和改密，并核对 Key 删除后的在途行为。[Java 适配器](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java#L291) · [开发集成测试](../../management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeV1EnterpriseDevelopmentIT.java#L85) · [原生封禁及解封](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L8158) · [候选白名单](../../litellm/daswork_enterprise/app.py#L714) · [产品账号撤权](../../management/testing/results/litellm-parity-20261114/round-296/product-account-security/verified.json)

从原生 Responses 模块反查的入口按下表登记。三个前缀分别为 `/responses`、`/v1/responses` 和 `/openai/v1/responses`。每个别名分别记录已测的认证身份和 HTTP 结果。

| 原生入口 | 候选当前处理 | 行为和证据范围 |
| --- | --- | --- |
| 三个前缀的 `POST` 创建 | 前两个进入会话推理，第三个落到白名单拒绝 | 第 12 轮第三个前缀，Master 原生 200、候选 404，会话原生 403、候选 404。候选均零上游 |
| 三个前缀的 `POST .../input_tokens` | 三者有处理器；会话 Key 仍按路由授权 | 第 52、53、61、73 轮，覆盖三个前缀的 Master 和会话、缺参、计数错误、校验次数及零费用记录。外部资源和计数来源待补 |
| 三个前缀的 `GET .../{response_id}` | 均落白名单拒绝 | 第 80 轮原版允许原 Key、同用户同 Team 新 Key 和 Master；同 Team 另一用户 403、无认证 401，均零上游。候选所测组合均 404、零上游 |
| 三个前缀的 `DELETE .../{response_id}`、`POST .../{response_id}/cancel`、`GET .../{response_id}/input_items` | 均落白名单拒绝 | 第 80 轮核对 `/v1` 的同主体与异主体、分页参数、重复取消、重复删除及原始零费用记录。其他别名仍需逐路配对 |
| 三个前缀的 `POST .../compact` | 均落白名单拒绝 | 第 12 轮验证 `/v1` 的 Master。常规非 Azure 托管 Desktop 走本地压缩，外部客户端仍有接口差异 |
| 前两个前缀的 WebSocket | 网关发送关闭策略码 `1008` | 托管 Desktop 显式关闭 WebSocket，旧产品网关也约束入口。外部客户端的实际握手、鉴权与关闭待配对 |
| `GET /cursor/models`、`GET /cursor/v1/models`、`POST /cursor/chat/completions` | 均落白名单拒绝 | 原生同模块中有专用 Cursor 路径。现有托管 Desktop 使用上述标准 Responses 路径。作为原生表面差异登记，尚未做 Cursor 客户端或网关请求配对 |

### 2.2 源码与函数归属

下列路径用于当前快照定位。执行时仍需固定原版源码身份，展开对应调用者、被调用者及异常分支。原生侧不能只阅读 `enterprise/`。

| 模块 | 候选文件及主要函数 | 原生对照入口 | 执行项 |
| --- | --- | --- | --- |
| 路由与生命周期 | [app.py](../../litellm/daswork_enterprise/app.py) 的 `create_app`、`gateway_lifespan`、依赖函数、异常处理器、`management`、`NativeManagement` | [proxy_server.py](../../litellm/litellm/proxy/proxy_server.py)、原生路由组装与鉴权 | BASE、AUTH、OPS |
| DTO 与周期 | [contracts.py](../../litellm/daswork_enterprise/contracts.py) 的全部模型、`KeyPolicy.check_policy`、`month_start`、`next_month` | [原生共享类型](../../litellm/litellm/proxy/_types.py)、各管理端点输入类型、预算周期工具 | ADM、KEY、LED-02 |
| 主体 CRUD | [subjects.py](../../litellm/daswork_enterprise/subjects.py) 的全部公开操作、`_nested`、`_window`、`_iso`、绑定 SQL | [Budget](../../litellm/litellm/proxy/management_endpoints/budget_management_endpoints.py)、[Organization](../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py)、[Tag](../../litellm/litellm/proxy/management_endpoints/tag_management_endpoints.py)、[User](../../litellm/litellm/proxy/management_endpoints/internal_user_endpoints.py)、[Team](../../litellm/litellm/proxy/management_endpoints/team_endpoints.py)、[Key](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py) | ADM、KEY |
| 身份与会话 | [security.py](../../litellm/daswork_enterprise/security.py) 全部函数及 `Admission` | [user_api_key_auth.py](../../litellm/litellm/proxy/auth/user_api_key_auth.py)、[Responses ID Hook](../../litellm/litellm/proxy/hooks/responses_id_security.py)、[产品会话 policy](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/daswork_native_policy/session.py) | AUTH、OPS-06 |
| Responses | [inference.py](../../litellm/daswork_enterprise/inference.py) 全部函数及用量、事件、异常模型 | [Responses 端点](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py)、[公共请求链](../../litellm/litellm/proxy/common_request_processing.py)、[流迭代器](../../litellm/litellm/responses/streaming_iterator.py) | INF、AUTH-06、COST |
| 输入 token 计数 | [input_tokens.py](../../litellm/daswork_enterprise/input_tokens.py)、`Ledger.count_session`、`Ledger.record_count_auth_failure` | [Responses 输入计数](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py)、提供方计数、历史 ID、文件归属与计数日志 | INF-08、AUTH-01、AUTH-06、COST-08 |
| 部署与计价 | [models.py](../../litellm/daswork_enterprise/models.py) 的 `resolve_deployments`、`Deployment.cost/estimate` | Router registry、路由选择、[原生用量转换](../../litellm/litellm/responses/utils.py)、[成本工具](../../litellm/litellm/litellm_core_utils/llm_cost_calc/utils.py)及完整费用回调 | ROUTE、COST |
| 预占与结算 | [ledger.py](../../litellm/daswork_enterprise/ledger.py) 全部方法、`_FIND`、`_SETTLE`、状态模型 | [原生预算预占](../../litellm/litellm/proxy/spend_tracking/budget_reservation.py)、[spend_tracking](../../litellm/litellm/proxy/spend_tracking/)、费用 writer 与预算 reset、旧产品恢复补丁 | LED、COST |
| 合批与 DB | [batching.py](../../litellm/daswork_enterprise/batching.py) 全部方法、[storage.py](../../litellm/daswork_enterprise/storage.py) 的 `rows/one` | 原生 Prisma 错误、事务和队列生命周期 | ADM-01、LED-06 至 LED-12 |
| 报表与 CSV | [reporting.py](../../litellm/daswork_enterprise/reporting.py)、[reporting_sql.py](../../litellm/daswork_enterprise/reporting_sql.py) 全部函数及 SQL | [common_daily_activity.py](../../litellm/litellm/proxy/management_endpoints/common_daily_activity.py)、[daily_activity_repository.py](../../litellm/litellm/repositories/daily_activity_repository.py)、[daily_activity_routes.py](../../litellm/litellm/proxy/management_endpoints/daily_activity_routes.py) | REP |
| 配置与启动检查 | [settings.py](../../litellm/daswork_enterprise/settings.py)、[schema.py](../../litellm/daswork_enterprise/schema.py)、[schema.sql](../../litellm/daswork_enterprise/schema.sql)、[__main__.py](../../litellm/daswork_enterprise/__main__.py)、`__init__.py` | 原生配置解析、schema、产品入口与迁移脚本 | OPS |

[候选函数与 SQL 索引](litellm-enterprise-behavior-parity-function-inventory.md)已将审查起点的 146 个定义和当前工作区新增或替换的 146 个定义映射到执行项，当前工作区共有 282 个定义。BASE-02 继续从原生入口反查候选未走的校验、Hook、缓存和错误转换，补齐未转发入口的实际覆盖与范围决定。

### 2.3 目标代码归属与迁移顺序

第 2.1、2.2 节记录现有实现和对照入口。首批先改变生产启动归属。部署命令和镜像启动链由原生 LiteLLM Proxy 建立主 ASGI 应用并负责启动、通用路由、资源生命周期与关闭。`daswork_enterprise` 只实现实际调用的企业能力，由原生应用装配。生产启动验收要追踪到实际服务请求的 ASGI 应用，确认 `daswork_enterprise.create_app` 和 `NativeManagement` 已退出生产根应用及其转发链。保留部署入口原有的访问范围、就绪检查与上游许可关闭状态。[当前应用组装](../../litellm/daswork_enterprise/app.py) · [生产部署定义](../../deployments/daswork/compose.yaml)

原生生产入口接通后，以批准快照的 27 个核心差异文件为起点逐块收口。先用原生 Key 写入和一条原生 Responses 路径验证接线，再分批迁移管理、推理和报表，最后切换账务写入。期间只运行当前批次所需的定向验证。

每项产品能力按以下顺序选择接入方式。

1. **复用原生接点。** 优先使用已有配置、Hook 和注册机制。已有企业包调用点且无法通过配置或注册选择实现时，只在原调用点绑定 `daswork_enterprise`，沿用原生路由和调用流程。
2. **按能力处理 MIT 核心内的许可门槛。** 例如 Organization 的路由与业务逻辑已在核心。仅在对应本地能力明确启用且已接通时开放该入口，保留原路由的鉴权、角色、租户及资源范围检查。上游许可判断继续按原许可状态工作，关闭本地能力时恢复原生行为。
3. **在原生接点不足时补最小接线。** 以第 2.1、2.2 节的实际产品调用和回归证据确认缺口。以 Responses 为例，若前置 Hook 无法覆盖重试或回退后的实际发送，在发送边界接入会话复核。缓存交付前单独验证授权，路由、重试、SSE 和缓存仍走原生流程。

| 现有代码 | 目标归属与验收重点 |
| --- | --- |
| `app.py` 的路由和生命周期 | 原生 Proxy 负责启动、通用路由和资源生命周期。通过原有接点注册本地企业能力，保留产品入口限制及就绪检查。 |
| `subjects.py`、`contracts.py`、`security.py` 的主体管理与鉴权 | 基础 Budget、Tag、User、Team、成员及 Key 管理走原生流程。Organization 保留核心路由与业务逻辑，按对应本地能力接入。Key 的企业参数接回原生扩展点，产品策略继续保证可信 Tags、会话别名唯一、原地更新及不延长有效期。 |
| `inference.py`、`input_tokens.py`、`models.py`、`response_ids.py` | 原生路径负责标准 Responses、SSE、缓存、输入计数、响应 ID、Router 和基础计价。按现有接点接回产品会话撤销、实际发送前的授权复核和可信资源归属。后台 Responses 或 Batch 企业计费仅核对并实现产品实际依赖的部分。 |
| `reporting.py`、`reporting_sql.py` | 复用原生日报查询、分页和聚合。按产品合同验证组织与部门的可信归属、Java 读取的字段和 CSV 导出，保留原生无法承担的适配。 |
| `ledger.py`、`batching.py`、`storage.py`、`schema.py`、`schema.sql` | 先验证原生预占、费用写入和恢复，再接上可信祖先 Tag、上海月度周期及在途归属。核对存量预算、待回放费用和幂等回执后切换，确保每笔费用只有一个权威写入方。 |

核心补丁逐项记录对应产品能力、文件和函数、复用或新增接点的依据、受影响的原生分支及对应回归用例。每批分别验证启用与关闭 DasWork 接入两种配置。启用时走真实产品入口，按第 5 节核对产品合同及受影响的原生路径。关闭时走候选原生入口，按 §1.1 的批准开源基线核对受影响入口、许可拒绝、权限结果及副作用。接点和账务切换完成后，再移除重复处理路径。

#### 按差异块恢复核心

1. **先分清来源，再决定去留。** 每次只选一个产品调用链。将批准开源根 `b2bae43fdefdeab4ac7aae08dba402dbd9dddff7` 的 `litellm/` 映射到主仓的 `litellm/litellm/`，分别看「批准根 → `HEAD`」「`HEAD` → 暂存区」「暂存区 → 工作树」。先按相关路径列出改动文件和差异统计，再读取目标函数的差异块。Git 历史只用于解释同一差异的来源，不能用 subtree 导入点、最近提交或未批准的企业源码取代批准根。
2. **逐块记录处置。** 以文件、函数和差异块标识在核心清单登记「恢复批准根」「产品逻辑迁入企业包」「保留最小接线」或「待证实」。每处保留项记录实际产品调用方、应保留的行为、已核对的原生配置或扩展点及其缺口、补丁影响和负责层。归属或影响不明时先补最小对照。按相关差异块合并已有改动，保留无关工作树改动，并在批次前后校验暂存补丁摘要。
3. **每批做开关定向验证。** 启用时从原生生产入口核对当前场景的产品合同、权限和副作用。关闭时由同一个原生入口启动，与批准开源根对照受影响分支的鉴权、响应和持久化副作用。保留项逐块关联两种配置的用例与结果。一条用例可同时证明多个差异块，记录覆盖关系。只有本批需要解释的差异才做固定参考定向配对，重复差异继续按第 5.6 节独立调研。退出前复算完整核心差异，补记本轮新增差异块，清除「待证实」。

#### 首批调用方与接点

[核心差异与产品调用清单](litellm-enterprise-core-wiring-inventory.md)记录历史起点的 29 个差异文件及此前证据。本次以当前工作树对批准开源根复算出的 27 个核心 Python 差异文件为逐块收口起点，按文件和函数在该清单更新处置与验证。

| 产品场景 | 当前调用和代码归属 | 首批核对 |
| --- | --- | --- |
| 员工会话 Key | Java 通过 `/key/generate` 签发，经 `/key/list` 按精确别名回读，再以指纹原地更新或删除。列表和删除走原生入口。签发、限额更新与完整改绑复用原生校验和策略，产品适配保留入参与响应合同。签发和改绑在同一事务核对成员关系与可信 Tag 并写入 Key。 | 用原生写入验证 Java 回读字段、唯一别名、已有 Key 的期限和指纹、组织成员与可信 Tag 归属。签发或改绑失败后核对 Key 和 Tag 均无部分提交。[Java Key 合同](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyContract.java) · [原生写入和接点](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py) |
| 模型检查的诊断 Key | 当前 Java 工作者以 `NATIVE_DIAGNOSTIC_EXECUTION_RETIRED` 关闭执行，只协调或清理已存在的检查。独立签发服务还有 `/key/generate` 适配，当前工作者无调用接线 | 新诊断 Key 签发及推理在当前产品范围不适用。存量清理仍按原用途、别名、指纹和到期时间验收 `/key/list` 和 `/key/delete`。重新开放诊断执行时，将签发和调用重新纳入能力清单。[当前工作者](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelCheckHandler.java) · [存量清理](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelCheckKeyCleanupWorker.java) |
| 托管 Desktop 对话 | Codex app server 使用 Responses，产品入口放行 `/responses` 与 `/v1/responses`。MIT 核心提供同步请求、流式事件和 Router 调度。候选另外执行 Java 会话复核和归属结算 | 先选 `/v1/responses` 的普通流，使用原生请求链验证发送前撤权、成功时的归属及唯一结算。两条入口及其余开放分支随最终候选完整配对。[Desktop 接线](../../desktop-app/src/main/codexRun/NativeCodexRunDriver.ts) · [产品入口](../../deployments/daswork/inference.nginx.conf) · [原生 Responses](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py) |

后续管理与报表批次已有两个明确的核心接点。Organization 的许可判断在 MIT 路由组依赖上，该组已有管理和日报处理器。Tag 日报从独立的 MIT 路由读取。Java 分别调用组织聚合、Tag 日报和组织 CSV。迁移时按三个合同分别验证，包含权限范围和费用归属。[Organization 路由](../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py) · [Tag 路由](../../litellm/litellm/proxy/management_endpoints/tag_management_endpoints.py) · [组织日报](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageApiAdapter.java) · [部门日报](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeDepartmentUsageApiAdapter.java) · [CSV 适配](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageCsvApiAdapter.java)

## 3 首轮发现及复核

本节描述审查起点及其对照结果。已复验修复和剩余分支见[执行记录](litellm-enterprise-behavior-parity-execution-20261114.md)。

### F01 输出后取消未接入部分用量结算

状态为差异已确认，优先级 P1。`inference.events` 在生成器退出时执行 `finish(entry, None)`；原生公共请求链在断连清理中会尝试构造部分响应并结算。首轮对候选源码函数的隔离探针在输出一帧后调用 `aclose()`，观察到部分用量读取未发生且结算参数为 `None`。当前镜像的双环境 HTTP 试验中，两侧都在文本增量后断连，原生记账 0.021，候选没有对应账务行。执行 INF-05、COST-05、LED-05，分别验证尚无输出、已有文本、已有工具参数、终态已结算四种取消时点，确认费用、预占和连接各收尾一次。

### F02 用量明细及服务等级没有进入完整计价链

状态为差异已确认，优先级 P1。`inference.Usage.counts` 只传递输入、输出和缓存读取三项；`Deployment.cost` 重建简化的 Usage，未传 `service_tier`。原生转换保留缓存写入、输出明细等信息，原生成本工具支持按服务等级选价。首轮探针确认带缓存写入、音频、推理及费用信息的用量被裁剪。双环境用同样的 20 个输入和 3 个输出 token 测得普通等级均记 0.026，Priority 等级原生记 0.098、候选记 0.026。执行 COST-01 至 COST-08，比较最终应记账金额、完整用量和预算，不只比较辅助公式；不是所有模型都按这些字段收费，应按对应能力构造合成价。

### F03 历史响应 ID 保护链未接入

状态为差异已确认，优先级 P1。两套网关均允许同一把合成 Key 引用代理签发的响应 ID。跨用户、Team 与组织的 Key 引用该 ID，以及原始、伪造未签发 ID，原生均返回 403 且不触达上游，当前候选均返回 200 并转发。执行 AUTH-06，补齐逐个身份维度、流式及配置分支，独立实现修复后验证零上游副作用。

### F04 Tag 分页单位不一致

状态为差异已确认，优先级 P2。原生读取 `LiteLLM_DailyTagSpend` 日聚合行并分页；候选对 `LiteLLM_SpendLogs` 请求行先分页再聚合。相同日、Tag、Key、模型、供应商、工具及 endpoint 维度下重复调用会合为同一原生日记录，候选则增加分页记录数。候选 `test_tag_pages_by_requests_and_preserves_old_department` 固定逐请求分页预期。两把 Key、三笔共同 Tag 请求、每页 1 行时，原生 2 页、候选 3 页；第三页原生为空，候选仍有一条请求。执行 REP-02，使用相同维度的 52 次请求和 `page_size=50`，待原生日表排空后比较两侧页数、页内指标及遍历总计；再加入跨日、双 Key 和模型变化，不能只验证合计可相加。

### F05 固定部署并覆盖恢复参数

状态为差异已确认，优先级 P2。`resolve_deployment` 先选一个符合静态条件的部署，`dispatch` 按部署 ID 发送，并强制禁用 fallback、零重试及 120 秒超时。分别确认两侧都能直接调用备用模型后，令主部署返回 503。原生按配置转备用模型并返回 200，候选只请求主部署并返回 503。执行 ROUTE-01 至 ROUTE-03，继续核对同模型多部署、429、连接失败、配置超时及尝试费用。

### F06 请求参数白名单收窄，需要逐参数确认

状态为差异已确认，优先级 P2。在合成 OpenAI-compatible 模型上，带 `conversation` 的请求原生返回 200 并调用上游，候选返回 400 且未调用。每个其他字段仍需原版对照。

更正首轮口头审查中的一项推断：**“仅带 `previous_response_id` 而没有 `input` 被拒绝”不能直接证明差异**。原生 [route_llm_request.py](../../litellm/litellm/proxy/route_llm_request.py) 的 `REQUIRED_BODY_PARAMS_BY_ROUTE` 同样为 `aresponses` 要求 `input`；配对实测两侧均拒绝并返回 400，原生额外返回 `param=input`，错误类型也不同。执行 INF-01、INF-02，按具体入口继续展开。

### F07 异常语义及响应头改变

首轮实测八种供应商 HTTP 错误。审查起点候选将 401 和 403 改为 502，将供应商 429 改为 `rate_limit_error`，缺少冷却提示和错误字段。独立修复后的完整镜像已复验两种请求模式下的 HTTP 状态、`error.type/code/param`、冷却 429 及空 SSE 终态。连接超时和失败用量仍有待核对，详情见 INF-04、INF-06、INF-07 和 COST-05。

## 4 逐项执行清单

按本节编号查看各项的状态、已验证行为和剩余分支，并按 §1 复核适用性。函数定位见[候选函数与 SQL 索引](litellm-enterprise-behavior-parity-function-inventory.md)，首轮差异用 F 编号关联。以 [REP-05 的费用日志分支](litellm-enterprise-behavior-parity-execution-20261114.md#第-119-轮--responses-日志的请求-id-与管理端回读)为例，同一接口须分别比较 JSON、SSE、配置开关和重复输入的结果。继续按第 5 节记录两侧证据、测试映射和每个分支的结论。

### 4.1 基线及覆盖完整性

| 编号 | 检查对象与初步分析 | 状态 | 验证与通过条件 |
| --- | --- | --- | --- |
| BASE-01 | 固定参考、正式候选、第 300 轮产品补丁与安装清单 | 待验证 | 镜像身份与安装已核对，适用配置随各配对登记。核对源码树、镜像及依赖摘要、配置、许可方式、Python/Rust 版本，同轮验收统一使用最终候选。第 300 轮冻结树登记的 4,720 个文件与本轮核对时的 LiteLLM 工作区逐字节一致。[冻结源码复算](../../management/testing/results/litellm-parity-20261114/round-300/core-wiring-audit/current-source.json) · [镜像审计](../../management/testing/results/litellm-parity-20261114/round-300/clean-room-audit.json) · [固定参考](../../management/testing/results/litellm-parity-20261114/round-296/independent-reference-findings.md) · [批准根角色配对](../../management/testing/results/litellm-parity-20261114/round-300/key-role-pair/verified.json) |
| BASE-02 | 路由和双向函数盘点；候选存在白名单截断 | 待验证 | 逐个映射本地入口、原生入口、传递依赖、返回与异常分支。Master `/key/info` 与模型 block/unblock 已转发原生。第 299 轮接回 Key 封禁与解封，第 300 轮复验原生权限角色。其他原生权限角色、方法及 daily 接口继续按 §2.1 核对。范围内 27 个核心 Python 差异文件已有归属登记，5 个已恢复文件与批准根一致。[源码复算](../../management/testing/results/litellm-parity-20261114/round-300/core-wiring-audit/verified.json) |
| BASE-03 | 合同中的已知限制与未登记差异 | 待验证 | 每个排除项有产品决定来源；输入域收窄、返回字段减少、错误改写均单列，不从候选测试反推授权 |
| BASE-04 | 历史工件及用例来源 | 待验证 | 历史 60 个工件已验哈希；继续核对用例覆盖和可重放性；原企业源码、原始夹具不进入实现方 |

### 4.2 主体与预算管理

以下管理操作的公共输入矩阵见第 5 节，尤其核对 `null`、缺字段、零值及数据库错误的分类，不仅验证当前 Java 的一个请求体。

| 编号 | 检查对象与初步分析 | 状态 | 验证与通过条件 |
| --- | --- | --- | --- |
| ADM-01 | `/budget/new` 已使用原生仓储，产品校验月度周期及明确的重置时间 | 差异已确认 | 实库复验重复及并发重复 ID 返回 400，且只写入一行。错误信封仍不同，省略额度和 `7d` 周期差异已复现，待测非有限值、精度和时间边界 |
| ADM-02 | `/budget/info` 已使用原生仓储，产品投影保留 Java 字段 | 差异已确认 | 实库验证命中与缺失 ID 混合查询、额度和带毫秒的月度重置时间。继续比较全量输入中的顺序、金额类型、空数组错误及越界数量 |
| ADM-03 | 创建和查询共用原生路由，创建复用原生组织仓储，产品读取按上海月窗口回读消费 | 差异已确认 | 实库验证已有或缺失预算、重复组织、本月与过期消费、独立预算回读。继续核对固定参考侧的嵌套预算、原生可观察字段及合同差异 |
| ADM-04 | 调额共用原生路由和预算写入，在事务内锁定组织预算绑定 | 差异已确认 | 实库核对调零和恢复、null 拒绝、未知组织、并发改绑、月度消费与重置时间。第 55 轮的省略字段及未知组织响应差异仍待按最终候选核对。提交成功后响应丢失纳入同镜像验收 |
| ADM-05 | Tag 创建复用原生仓储，查询保留 Java 按名称读取的预算字典 | 差异已确认 | 实库覆盖重复 Tag、缺失 Budget、部分命中与未绑定预算。继续核对空列表、原生错误信封、模型关联和预算字段；部门消费未知不能填零冒充已知 |
| ADM-06 | Tag 调额复用原生预算写入，在事务内锁定预算绑定 | 差异已确认 | 第 55 轮零额度均拒绝推理，清空和恢复均放行。省略金额为原生 200、候选 400；未知和负值原生 500、候选分别 404、400。第 254 轮同版真实 Java 改名保留原 Tag、Budget、额度、可信历史与后续结算。实库已覆盖共享预算时并发改绑，继续核对跨组织引用和缓存生效 |
| ADM-07 | 用户创建复用原生仓储，查询保留 Java 所需 Teams 和预算字段 | 差异已确认 | 实库覆盖固定角色、禁止自动 Key、重复用户、空 Teams 和上海月界。继续核对固定参考响应和存量成员回读 |
| ADM-08 | 调额复用原生用户更新及缓存失效 | 差异已确认 | 实库覆盖清零、恢复、清空、缓存失效和保留本月消费。第 55 轮省略金额为原生 200、候选 400；原生负值写入并拒绝原 Key，候选保留旧额度。第 57 轮原生更新未知用户时创建用户，候选返回 404。继续核对组织绑定和调岗并发 |
| ADM-09 | Team 创建复用原生仓储，查询按 Java 合同投影 | 差异已确认 | 实库覆盖不存在组织、重复 Team、空模型及默认无预算。继续比较固定参考的成员角色和可选字段 |
| ADM-10 | Team 更新与权限生效 | 差异已确认 | 第 34 轮 Team 禁用立即阻止同一把 Key，原生 401、候选 403；清空 Team 模型时原生允许、候选拒绝。第 144 轮开发镜像补齐 RPM、TPM 写入与回读，24 个样本的状态、限额持久值及管理回读配对。完整响应信封、模型字段的缺省、null、重复值及已准入和合批请求继续核对 |
| ADM-11 | 成员新增和更新；候选另存 `daswork_allowed_models` | 差异已确认 | 第 34 轮明确的成员模型限制均拒绝，错误类型和 `param` 不同；清空成员限制后两侧均继承 Team。第 57 轮候选删除失败后，对仍在 Team 的成员再次发出新增请求，返回 503。继续核对两侧同起点的重复新增、缺失成员、省略限制、跨组织和并发 |
| ADM-12 | 成员删除、会话撤销及重新加入 | 差异已确认 | 第 57 轮首次候选删除为 404，旧 Key 持续可用。合并镜像复跑与原生一致，删除为 200、旧 Key 此后持续 401、重复删除 400、重新加入为 200 且旧 Key 仍为 401。保留了其他 Key、审计回滚、并发与存量成员格式实库回归。继续对照完整删除结构及失败账务；Java 先迁出 Key 再清理成员 |

### 4.3 会话 Key 全生命周期

| 编号 | 检查对象与初步分析 | 状态 | 验证与通过条件 |
| --- | --- | --- | --- |
| KEY-01 | 签发及返回 | 差异已确认 | 修复镜像复验第 37、40 轮的 TPM 和并发签发、回读及输入边界。原生成功响应仍有其他字段未覆盖。对照字段位置、明文格式、指纹算法、org_id、别名、模型、routes、metadata 及秘密仅签发时出现的行为 |
| KEY-02 | 签发前主体绑定与 Tags | 差异已确认 | 第 65 轮正式复跑重复别名已与原生同为 400 `bad_request_error`，原 Key 唯一。第 66 轮复跑两个真实事务同时等待同一 Tag，现仅获胜方签发 200、推理 200，另一方 404 且无 Key 落库。实库回归也覆盖签发与改绑交错和部分 Tag 回滚。原生仍接受十类产品合同拒绝的绑定，孤儿 Budget 和其他事务错误仍待查 |
| KEY-03 | duration 与过期边界 | 差异已确认 | 第 60 轮确认省略时原生无期限、候选按产品合同为 86400 秒。零、null、小时格式及十位秒数均为原生 200、候选 400。两侧正整数秒数实测到期后均 401、零上游，错误类型和失败记录有差异。继续核对刚好到期、UTC 偏移、时钟变化及存量无期限 Key |
| KEY-04 | 原地更新与调岗 | 差异已确认 | 禁用时原生 401、候选 403，均无上游。已实库复验只提交指纹和新限额、显式 null、未提交字段保留及完整会话更新。已比对 17 个成功回包的顶层指纹类型、TPM 和并发字段及回读。只传指纹、非指纹和未知字段的状态仍不同。第 114 轮在 Hook 中经真实管理接口改绑并读回，补测缺模型与显式模型的在途和后续归属。继续核对秘密、别名、员工、期限和 Java 发起跨企业调岗 |
| KEY-05 | 查询与分页 | 差异已确认 | 第 257 轮实库确认精确别名、team 与 user 交集及分页成员集合一致。旧候选忽略组织过滤，缺少 `total_pages`，排序也有差异。第 259 轮修复并通过开发实库回归。第 261 轮同版 13 组公开查询复验筛选、排序及页数均匹配。重复别名竞态参考落两条，候选按 Java 会话回读约束保持一条。第 263 轮开发验证默认及显式缩减投影，四组按组织或分页返回 Key 指纹，与固定参考一致，待正式镜像复验。第 266 轮开发版 13 组别名、用户和 Key 指纹搜索与固定参考一致，待正式镜像复验。第 267 轮开发配对确认 Master 详情的现存、缺失与未知指纹，以及两种越界和非法页参数的原生脱敏 422。实库回归另覆盖归档回读、重复或明文指纹和非 Master 调用。第 268 轮同一正式镜像通过 13 组筛选分页、四组缩减投影、13 组搜索及六组详情和页参数错误。全对象字段及部分鉴权错误继续开放。第 274 轮正式镜像的 41 组严格配对仍有 20 处差异。第 273 轮开发草稿在第 274 轮的隔离验证中对齐 15 组。第 276 轮正式镜像增加缺凭据 401 及普通会话 403 的原生拒绝正文，严格配对匹配 38/41。剩余为一个重复别名竞态的创建、列表和持久化观察。[第 276 轮配对](../../management/testing/results/litellm-parity-20261114/round-276/key-list/independent-change.log) · [详情和页参数](../../management/testing/results/litellm-parity-20261114/round-267/report.md) · [搜索配对](../../management/testing/results/litellm-parity-20261114/round-266/report.md) · [配对报告](../../management/testing/results/litellm-parity-20261114/round-257/report.md) · [缩减投影](../../management/testing/results/litellm-parity-20261114/round-263/report.md) · [第 274 轮严格配对](../../management/testing/results/litellm-parity-20261114/round-274/key-list/comparison.json) · [开发复验](../../management/testing/results/litellm-parity-20261114/round-274/key-development/difference-summary.json) |
| KEY-06 | 删除及幂等性 | 差异已确认 | 复验第 32、36 轮的删除输入、成功回显、重试 404。第 43 轮原版和候选在活跃行删除失败时均保留原 Key 与首条审计，重试成功各留两条审计。真实注销、禁用及重置中，候选确认删除故障期间保持原 Key，恢复后清理精确生效。第 106、107 轮在等价未知指纹下核对普通 Responses 的 401 回包与零费用审计，清理后的完整管理链路待重测。待核对普通会话 403、批量和并发 |
| KEY-07 | 更新、删除、签发的未知结果 | 待验证 | 真实 Desktop 和 Java 通过原 Key 撤销审计写入失败后重试。继续配对提交前后断链、响应丢失、原意图回读，检查唯一别名和原期限 |
| KEY-08 | 撤销与并发访问 | 差异已确认 | 第 94 轮回调挂起或已送出上游时禁用或删除 Key，原请求两侧均结算。第 95 轮扩大输入，原生仍发送，候选分别 403、401 且零上游。第 96 轮禁用期间缩短输入，两侧均发送并计费，候选 Java Hook 持续批准。第 97 轮直接改绑 Team 或 Tags 后，两侧均以原 Key 完成在途和新请求。候选真实安全撤销拦下已预占请求，普通变更保留原 Key，见 AUTH-08。继续查过期、真实跨直接 Team 调岗、合批和旧产品同阶段撤销 第 296 轮账号专项证明重新启用未恢复任何旧会话，受限登录未签发 Key，完成改密才签发一把新 Key。[账号专项](../../management/testing/results/litellm-parity-20261114/round-296/product-account-security/verified.json) |

### 4.4 鉴权与隔离

| 编号 | 检查对象与初步分析 | 状态 | 验证与通过条件 |
| --- | --- | --- | --- |
| AUTH-01 | Master Key、管理入口与普通 Responses 鉴权 | 差异已确认 | 管理路由未知 Key 曾观察到原生 401、候选 403。第 106 至 110 轮对齐已测缺凭据、未知、过期、禁用、截断 JSON 和非对象正文的 HTTP 与失败审计，缺 `input` 仍先鉴权。第 113 轮在两条路径对齐未知 Key 与缺失、null、数组、数字模型组合的 401，两个配置各有 8 条匿名零费用行同字段匹配。第 122 轮成功禁用 Key 后，已测 JSON／SSE 热缓存和冷请求均为 401，零上游、零费用。到期等号、其他无效凭据与异常模型的组合待验。第 161 轮正式复验旧 Key 空路由列表，80 个推理样本的状态、错误字段、发送及 70 笔审计与固定参考匹配。第 208 轮费用日志的 13 种鉴权完成开发配对，七个附加的无权或冲突请求均拒绝，第 209 轮正式镜像 13 项标准鉴权全部匹配 |
| AUTH-02 | Bearer 解析 | 合同差异 | 重复头、大小写、空白、逗号、替代头与代理转发；按产品唯一认证规则拒绝，保存原生差异及零上游证据 |
| AUTH-03 | 会话 Hook 成功与拒绝 | 差异已确认 | 第 63、69 轮正式复验标准 HTTPX 首次或第二次发送前撤销。第 73 轮计数撤销修复已在隔离源码与实库复验，正文未到齐不检查，撤销后发送前一次检查、零上游，响应及拒绝日志关联号一致。继续验证正式计数镜像、其他客户端、流式重连及 TLS 断链 第 122 轮 TLS 夹具单独拒绝时，四个热缓存请求零 Hook、返回 200，两个冷请求一次 Hook、400、零上游。第 146 轮以同一旧 Key 验证合成会话拒绝，开发镜像修复两条入口的缓存内容返回。真实 Java 登出且原 Key 仍有效时，第 145 轮的 JSON 与 SSE 热缓存均泄出内容，第 146 轮修复后均拒绝。第 231 和 243 轮正式镜像复验真实 Java 撤销后两条热缓存入口均为 400，零发送、零 token、零费用，六个篡改反例均被拒绝。第 243 轮两条入口的缓存均仍有 273 秒以上有效时间。流中回退到缓存已有第 147 轮修复和冻结源码回归，独立实测分支见 §6.1。第 133 轮最终候选通过真实 Java 模型撤权及恢复，已测当前流仍按预占归属结算。 |
| AUTH-04 | 可信归属字段防护 | 合同差异 | 顶层、三种 metadata、请求头、规范化名称和合法无关字段；伪造归属拒绝且不影响外企业预算，正常关联字段不泄露给上游 |
| AUTH-05 | 模型及多主体权限 | 差异已确认 | 第 108、110 轮对齐已测禁用和成员模型拒绝。第 113 轮对齐已测 Team 白名单下数字等异常模型的 403、名单内数组的类型 400，以及 Hook 改写到不存在的模型时的原生 400。候选定向回归验证配置的 Hook 改到已部署但未授权的模型时零上游，改到已授权的备选模型时由最终模型结算。第 114 轮验证原始显式模型先鉴权。原版会调用 Key 未授权的默认模型，候选保留最终模型授权。Team 空模型列表曾为原生 200、候选 403。各主体冲突优先级、存量空列表、跨组织改写、缺失成员及合批隔离待验 |
| AUTH-06 | 历史响应 ID | 差异已确认 | 对应 F03。合并修复已复验默认归属隔离和两条 SSE 路径。同盐可使用原生 ID，换盐后旧 ID 被拒绝。第 80 轮确认读取、取消和删除入口的用户归属与候选 404 差异。关闭校验时的篡改样本和迁移存量继续跟踪 |
| AUTH-07 | 原生其他 Hook、guardrail 和限制 | 差异已确认 | 正式镜像复验 Key、Team、User RPM/TPM 及组合 RPM 限额头，默认和显式请求前 guardrail 拒绝已复验。合并镜像第 59 轮四个响应后样本对齐拒绝、改写、流式行为和费用。按实际备用部署查护栏已过实库回归。第 115 轮复验配置请求 Hook 的六种拒绝。第 116 轮修复两条入口的 Key RPM 顺序。Hook 拒绝时不扣 RPM，Hook 放行后先限流再校验缺模型或输入。三种配置的 72 组 Redis 计数匹配。第 143 轮 Key RPM 热更新及同 Team／独立 Team 对照配对。第 157 轮已复验 Team RPM、TPM 管理写入后的 110 个样本，包括第 144 轮六个曾有准入差异的热 Key 请求。RPM、TPM 各通过一组真实 Redis 窗口到期配对。继续核对其他组合限额、Redis 故障、其他主体或模型限额、地区和工具限制 |
| AUTH-08 | 权限变更与错误可观察性 | 待验证 | 历史真实 Desktop 联验覆盖注销、禁用账号、密码重置、部门换父级、清空及恢复模型授权。第 108 轮以管理 API 直接禁用 Key，确认新请求改为 401 `auth_error`，零上游并写入带可信身份的零费用失败行。已更新 Desktop 回归预期，待用更新后的网关复跑真实 Java 清空授权及恢复。预占后撤权和普通变更仍待与旧产品同阶段配对 第 296 轮账号专项中独立员工保持可用，三个在途请求均返回 400，零发送且各有一条归属原 Key 的零额失败费。[账号专项](../../management/testing/results/litellm-parity-20261114/round-296/product-account-security/verified.json) |

### 4.5 推理请求与异常协议

| 编号 | 检查对象与初步分析 | 状态 | 验证与通过条件 |
| --- | --- | --- | --- |
| INF-01 | 请求基础类型、必填与默认值 | 差异已确认 | 第 109 至 111 轮对齐已测正文错误、缺失或显式 null 的 `input` 及 Hook 前预算估算。空字符串输入两侧发送并返回 200。第 158 轮双入口对照补齐数字 `input: 12` 的 500 回包和零费用失败审计。空数组输入的 500 回包与失败用量仍不同。第 113 轮对齐缺失、null、空字符串、数字、布尔、对象和数组模型的已测分支，以及 Hook 补齐、保留、移除和找不到改写目标的行为。第 113、114 轮验证配置默认模型补齐缺失、null 和空字符串，并在原始模型通过鉴权后覆盖显式模型，再允许 Hook 改写。第 116 轮对齐 Key RPM 耗尽时缺失、null 或空模型和缺失或 null 输入的 429。限流前预算与并发组合、命令行优先级、字符串布尔及重复 JSON 键待验。第 161 轮对齐空路由列表与缺失、null 输入的准入顺序，封禁、到期和成员模型拒绝的已测组合保持匹配 |
| INF-02 | 参数透传及合法输入域 | 差异已确认 | 第 68 轮正式复验透传 `stream_options`、`top_logprobs`、`context_management`。第 84 轮正式复验接受合法字符串 `client_metadata.session_id`，该值不进入供应商、Java 授权和账务。第 88 轮确认 `prompt` 合法引用、空值、供应商拒绝、模板资源归属和账务差异。第 111 轮验证缺少 `input` 时显式输出上限 16 和原生默认输出上限对预估的影响。第 124 轮修复第 122 轮的正文缓存选项拒绝，在内存和 Redis 验证原生类型、读写、过期、命名空间和非法对象错误。第 126 轮对齐显式 `stream`、字段顺序及 `input` 位置对缓存键的影响。第 127 轮对照全局关闭、排除 Responses 调用类型、按请求启用或关闭、Cache-Control 与非法列表。继续核对顶层 `ttl`、其他指令、`conversation`、未知字段、输出上限零或 false 和流式资源。 第 165 轮缓存开启组发现 46 笔费用的 cache_key 带现有隔离前缀，且六个 Redis 键不同，保持未验收，未改判为例外。[缓存配对](../../management/testing/results/litellm-parity-20261114/round-165/direct-http/comparison.json) |
| INF-03 | 非流式正常与特殊终态 | 差异已确认 | 10 个样本已配对。已修复空字段、缺失/null 用量的零费用请求记录和 HTTP 200、终态 failed 的账务分类。非 JSON 上游响应仍为原生 500、候选 502。异常用量和更多供应商待核对 第 167 轮复用原生模型名规则后，两入口、两种 ID 配置的 16 个完整 JSON 响应正文对齐，原始正文保留。其他分支继续核对。 |
| INF-04 | SSE 正常与异常事件序列 | 差异已确认 | 正式镜像复验第 76、83 轮 18 组，所测 HTTP、上游顺序、SSE 事件、`[DONE]` 及用量对齐。第 79 轮确认工具参数后 EOF 和主动断开。第 121 轮两条入口配对已测正常、未完成、显式失败、错误事件、EOF 和供应商取消事件。事件序列与终止标记已对齐，第 166 轮正式镜像对齐所测两入口、两种 ID 配置的 8 个流内错误对象。第 167 轮将所测 32 项 SSE 模型名差异降为零，第 168 轮进一步对齐两入口、两种 ID 配置的 8 项 stream-eof、stream-cancelled 错误消息，所测完整 SSE 帧匹配。第 234 轮开发配对中，已接受流的真实读超时在两条入口完整帧匹配，待正式镜像复验。重复终态、其他供应商、历史断连费用与 ID 连贯性继续核对 |
| INF-05 | 取消与断连 | 差异已确认 | 对应 F01。合并修复已复验文本增量后断连部分费用一致且只结算一次。第 79 轮五项在正式镜像复验一致。工具参数增量后两种中断分别对齐，只有工具输出项就断流时，两侧均记 11 个输入 token、零费用。第 89 轮无文本客户端断连确认同 Key 后续准入差异，见 LED-05。第 121 轮已对齐客户端在收到文本后断连的日志 ID、用量和原始日志回读。只收到创建事件即断连时，原版四次均生成完整费用，候选在重复运行有时计部分费用。先用可控信号分别固定客户端断连被处理、下一帧和供应商终态的时序，再检查连接清理与同 Key 再准入。第 235 轮真实读超时后只收到创建帧即断连，候选两入口各多记一笔 0.013，后续帧断连与读到 EOF 的六笔配对一致。第 242 轮两条入口的真实配对开发样本中，四条仅创建帧断连均无失败帧发送和费用，其他八笔匹配。第 243 轮正式镜像在两条入口各复验一条创建帧后立即断开且无费用，其他六笔逐笔匹配。第 162 轮固定首帧前 12 秒断连，两侧均零费用并继续第三次实际发送，但参考仍以残留预占拒绝同 Key 后续请求，候选准入，继续未验收，见第 162 轮。 |
| INF-06 | 上游错误分类 | 差异已确认 | 对应 F07。已复验八种直接 HTTP 错误、空 SSE、常规读超时和端口拒绝。无效超时值和上游非 JSON 的错误状态仍不同。第 121 轮确认两种 SSE 包装错误丢失上游脱敏后的消息，EOF 和供应商取消流的审计分类也仍不同。第 128 轮在两套缓存配置中，72 个供应商 HTTP 失败的已测状态和类型、代码、参数与原版相同，候选仍用通用消息替代供应商错误详情。第 129 轮修复开流前供应商 HTTP 的最终异常选择。跨模型回退耗尽保留主异常，同模型顺序部署和混合拓扑的所测失败使用最后一次异常。继续分别对照公开异常和原始审计，覆盖连接超时、上下文超长和脱敏字段 第 165 轮接通开流前已识别原生异常的脱敏消息，所测 8 组重试／回退错误的 JSON 字段和非耗时文本匹配，另复验缓存开、关两配置的 72 个直接 HTTP 错误字段。第 234 轮开发对照将两条入口已接受 SSE 的失败终态和八条账务的 `Timeout` 分类对齐。其他错误分支、流内文本和诊断仍开放。[配对](../../management/testing/results/litellm-parity-20261114/round-165/comparison.json) |
| INF-07 | 请求和响应头 | 差异已确认 | 对应 F07。修复后已复验自发冷却的 `Retry-After`、直接供应商错误不返回该头、JSON/SSE Content-Type。第 113 轮已对齐所测缺失、null、空字符串及数组模型错误的调用 ID 有无和日志关联。第 115 轮对齐已测配置请求 Hook 拒绝的自定义公开响应头、调用 ID 和错误字段。定向测试验证过滤 Set-Cookie 和脱敏错误正文。第 116 轮复验 Key RPM 的 Retry-After、rate_limit_type、UTC 重置时间与调用 ID。候选 429 公开回包沿用 Key 指纹脱敏，原版回显指纹。第 123 至 124 轮补齐已测命中键和零费用头。第 125 轮对齐两条路径 40 个 HTTP 200 JSON 的总费用头。84 个 HTTP 200 样本缺原版分项头，20 个启用加价的冷 SSE 和 8 个供应商 HTTP 429 缺总费用头。第 126 轮对齐两条路径 64 个样本的缓存键和命中，重启后 30 次热请求全部命中。第 128 轮在缓存开启与关闭时复验 72 个供应商 HTTP 失败，补齐总费用零、模型与超时信息、版本、已存 Key 消费、剩余请求数、`request-id` 和已测安全前缀头共 12 个。现有过滤保留带前缀的 Cookie 差异。第 129 轮对齐已测回退失败的公开结果，供应商和超时头随所选异常，模型 ID 头随最后尝试的部署。此前普通成功及 HTTP 200 失败终态仍缺费用分项、模型、版本和 Key 消费头。第 132 轮已对齐所测终态 408 的超时、零费用及最后实际部署 ID。默认七配置仍有 7 个 408 的 Key 消费头差异、8 个 400 的供应商前缀 Cookie 过滤差异。继续核对默认超时、费用分项、Key 消费刷新及其他 `Cache-Control` 指令。第 133 轮最终候选修复已测 JSON／SSE 费用分项、模型和版本。最终拓扑组仍有 19 个 Key 消费头及 8 个带前缀 Cookie 差异。 第 162 轮追加采集原探针未列入的成功响应头，复现重试与回退次数、模型组、API base、耗时及供应商内容类型等字段差异。动态时间值保留原始记录，字段缺失与已有 Key 消费差异均继续开放。 第 163 轮正式候选在 60 秒采集窗口补齐 12 个成功响应中的 40 个路由头字段，复用 Router 已有结果。104 个其他响应头差异继续开放，原 12 秒采集不完整也未改判通过。 第 164 轮补齐所测 12 个成功响应的 84 处内容头与耗时字段缺失。两侧上游统一为同一固定镜像后复验，仍有 20 个其他头部字段差异。动态耗时与 Date 保留原值，未据此验收绝对耗时及原 12 秒截止行为。 第 165 轮保持此前已接通的响应头，仍有 20 处头部字段差异。[配对](../../management/testing/results/litellm-parity-20261114/round-165/comparison.json) |
| INF-08 | 未支持模式与路由，background 已有产品限制 | 差异已确认 | 三条 input token 路径已处理所测成功、缺参和提供方错误。第 61 轮的两类鉴权失败各 3 条零费用行，与原版相同。第 73 轮正式修复复验确认两个会话入口撤销后 400、零发送，第三个前缀按 Key 范围拒绝。第 161 轮复验旧 Key 空路由列表、两种明确允许路由和路由拒绝的 16 个计数样本，状态、错误字段、计数值、实发及无费用记录均匹配。其余 403 信封、外部资源和其他计数来源仍有差异。第三个创建别名、获取、删除、取消、输入项列表和压缩仍有候选 404 的证据。托管 Desktop 的 WebSocket 和远程压缩触达已核对，见执行记录 |

### 4.6 路由和模型配置

| 编号 | 检查对象与初步分析 | 状态 | 验证与通过条件 |
| --- | --- | --- | --- |
| ROUTE-01 | 多部署选择与模型名 | 差异已确认 | 对应 F05。第 26 轮普通请求按配置重试同名部署，持续 HTTP 503 后切换到下一顺序。正式修复镜像复验第 77 轮反序配置，健康 SSE 与原生均只访问主且结算 0.026。继续核对别名、团队/组织范围、blocked、cooldown 及其他选择策略 |
| ROUTE-02 | 重试及 fallback | 差异已确认 | 第 72 轮复验非流式 429 和连接拒绝按配置切换备用。正式镜像已对齐第 76、77 轮空流、生命周期帧、开流前 400/429/503，以及第 82、85、87 轮 401/403/408/499/500 的四种拓扑和错误体变体。源码回归覆盖重试前撤销。第 128 轮新增两类差异。流内限流时原版切换备用，候选只调用主部署。第 129 轮修复开流前所测供应商 HTTP 回退及首末异常选择。跨模型、同模型顺序、混合拓扑和一次重试共 128 个配对样本，已测公开字段、调用顺序和逐笔费用一致。第 132 轮对齐所测开流前读超时的发送顺序和最终错误，覆盖单部署、同模型顺序部署和跨模型重试。继续核对已开流限流、混合故障、冷却及历史 ID。第 133 轮最终候选对齐四个流内限流样本及六组拓扑。原生 Router 试接的顺序、费用和错误归属仍不足，企业调度保留。 |
| ROUTE-03 | 超时及等待取消 | 差异已确认 | 已复验默认及十个显式变体中的九个，无效字符串仍为原生 500、候选 502。已复验八种流式首包和帧间超时的 HTTP/SSE。默认传输和 HTTPX 的第 29 轮首包费用均已复验。第 128 轮两条路由的显式 0.25 秒双部署超时均返回 408，原版发送两次并有额外超时费用行，候选发送一次。第 130 轮以两种请求级超时字段配对 24 个样本，20 次实际超时中原版 8 次回退成功，候选均 408，原版另有 12 条独立费用行。第 131 轮原版单部署、同模型有序部署及跨模型配置确认同部署重试耗尽再回退，并区分备用 400 后有序部署返回 400、跨模型返回 408。第 132 轮修复该单次发送差异。默认传输 144 组和 HTTPX 的 24 组覆盖所测显式 `timeout` 与 `request_timeout`、零至两次重试及备用返回 400。继续核对默认超时、开流后超时、上传未完成、混合故障、冷却及等待取消。第 133 轮最终候选对齐两条入口有无输出的四个真实开流后读超时样本。 |
| ROUTE-04 | 模型 CRUD、启停、价格重载与健康检查 | 差异已确认 | 第 27 轮原生启停为 200、旧候选 404。正式修复镜像启停均返回 200，停用后推理均为 403、零上游，重启用后同 Key 恢复。403 类型及部分鉴权信封仍不同。继续核对空模型、价格、精确健康和在途调用 |
| ROUTE-05 | 凭据 CRUD 与部署绑定 | 差异已确认 | 第 27 轮复验普通名称创建、冲突、脱敏读取和轮换。第 221 轮修复带斜杠名称的读改删。第 231 轮正式镜像的八项共享 HTTP 样本完全匹配，候选另通过 Master 鉴权、脱敏、相邻路径白名单及实库删除检查。第 236 轮两入口原生删除后仍各发送一次，同名重建后用新凭据和原模型 ID，十项公开及八笔逐笔费用匹配。第 249 轮以第 243 轮正式镜像复验该子分支，公开十项、每侧八次实际发送及八笔费用匹配，实库加密字段逐字节仍不同。Java 管理端仍按 MIG-08 阻止删除处于持续绑定的凭据 |

### 4.7 估算与实际计费

| 编号 | 检查对象与初步分析 | 状态 | 验证与通过条件 |
| --- | --- | --- | --- |
| COST-01 | 普通 token 及缓存读取/写入 | 差异已确认 | 对应 F02；检查供应商 prompt caching 读取与写入、不同 TTL、无明细和零用量。核对用量转换、费率、费用、日志和报表。第 122 轮发现的代理整条 Responses 响应缓存重复收费另见 COST-08 |
| COST-02 | service_tier 和推理计价 | 差异已确认 | 独立修复已复验普通与 Priority 落库金额。第 125 轮补测 Priority 降为 Default、供应商 prompt cache 读取及两种计费配置，已测总费用和账本对齐。继续核查 flex 和 provider 专项推理费用。 |
| COST-03 | 多模态和工具费用 | 差异已确认 | 第 67 轮正式复验 11 例全部对齐，涵盖多模态明细、普通函数及费率优先级。搜索一次、两次、流式一次和不同价格的实际备用部署分别结算 0.043、0.060、0.043、0.057，每例一笔费用。继续核对其他内置工具、不同供应商及按时收费 |
| COST-04 | 预占估算与实际费用关系 | 差异已确认 | 第 74 轮配对，500 输出上限的预估越限、备用实际超额及下一次请求拒绝、调额后恢复都一致。两侧三笔成功费共 0.312，三个祖先 Tag 均各记一次。第 78 轮确认预算 422 的错误字段、原始失败记录与组织日报差异。第 111 轮复用原生计价函数，独立配对缺失与 null 的 `input` 及显式或默认输出上限引起的前置估算。异费率部署、预占开关、长输入、tools/instructions、图片/文件及续接待验 |
| COST-05 | 失败、取消和无 usage | 差异已确认 | 第 79 轮正式镜像对齐工具流正常完成、工具项后断流、工具参数增量后断流和主动断开，以及文本断流控制的用量与费用。第 83 轮正式镜像已对齐无输出文本零费用估量、结构化输入零及已有部分用量。两种传输的首包超时各记输入 11、费用 0.011；显式 408/499 和端口拒绝各记输入 12、费用零。第 121 轮除创建后立即断连的时序场景外，52 个样本的费用、用量及可信部门日报一致，包含首包 HTTP 429、供应商显式失败和流 EOF。继续核对确定性断连时序、异常缓存及连接超时 |
| COST-06 | 分时、日期与在途改价 | 差异已确认 | 第 75 轮正式复跑，普通和 SSE 在途改价分别按新费率 0.072、0.118 结算，发送后删除部署的请求仍按 0.118 结算。第 105 轮修复删除后新请求的 400 错误信封及零费用失败行，已通过定向 HTTP 处理函数和实库验证。第 71 轮旧产品日期分时与候选一致。第 218 轮正式镜像对齐所测小时、跨午夜及上海星期切换的 14 笔费用，继续核对窗口精确等号、重载和故障边界 |
| COST-07 | 精度与非法金额 | 差异已确认 | 第 70 轮正式复验极小费用、负费用、显式零价回落与原生相同。实际等级费率溢出时，普通和 SSE 均已恢复 200 及一笔保留用量的零费用。大金额预估两侧均 422、零上游，只有原生记录零费用失败。继续查更多 NaN 来源、舍入和报表累计 |
| COST-08 | 唯一计费负责层及账务开关 | 差异已确认 | 第 100 至 104 轮核对逐笔日志、费用更新、失败阶段、预占释放及历史回放。第 105、107 至 111 轮将已测部署不存在、鉴权、正文解析和缺 `input` 失败写入统一账本。第 113 轮扩展矩阵中两条连接失败的用量和异常分类仍不同。第 115、116 轮分别对齐 72 条请求 Hook 拒绝、110 条 Key RPM 拒绝的已测费用与错误字段。第 117 轮对齐 96 条成功行的费用字段和诊断 Tags。第 120 轮对齐 20 条成功行的原生 ID 规则，另 4 笔按首批合同保留独立行，预算与日报没有因重复 ID 或回放而重复增加。第 121 轮复验 56 个样本，修复 JSON 三种终态、SSE 未完成和文本后断连的费用 ID。第 123 轮修复缓存重复计费并复验可信 Tag 日报和预算窗口。第 124 轮对齐请求体控制的 164 条成功费用行。第 125 轮将已测供应商折扣和加价接入统一结算，复验费用行、日报和预算窗口。第 126 轮消除重启后热请求重复上游费用。第 127 轮补齐冷请求费用行的缓存键及非命中标记，在三套配置的 172 条费用行和 64 条进程替换费用行中均与原版一致。真实 Redis 到 PostgreSQL 回放验证旧记录、带键冷请求及命中行。第 128 轮复验两套缓存配置下 8 次单部署 `response.failed`，对齐异常码、费用缓存字段、金额及实际用量。另测双部署，流内限流单次调用的原版及候选分别结算 0.088 和 0.026。两条路径显式超时的公开调用 ID 费用也不同，原版另有两笔无法按公开 ID 匹配的 408 行。第 129 轮对齐 92 笔开流前供应商 HTTP 失败的逐笔账务，失败行归首个已发送部署，36 笔成功行归实际成功部署。第 131 轮将第 130 轮 12 条额外行逐笔关联为公开 ID 加 `-attempt-0`。配置重试后可能少于真实超时发送次数，终态 408 的主行部署归属与计价部署也可能不同。第 132 轮默认七配置对齐 236 条主行和附属行，其中附属行 92 条，合计 7.224。主行和附属行统一结算，实库验证提交前失败及提交后回执丢失的去重恢复。第 243 轮正式镜像复验第 234 轮的两条入口读超时及成功对照，双方各十笔 `0.170`，费用、用量和可信日报与固定参考匹配。继续核对已激活预算窗口、附属行开关、混合失败、按模型或区域折扣、配置更新、准入估算、失败和中断缓存及 Redis 状态。 |

### 4.8 预算 结算 并发及恢复

| 编号 | 检查对象与初步分析 | 状态 | 验证与通过条件 |
| --- | --- | --- | --- |
| LED-01 | 五层预算及边界比较 | 差异已确认 | 第 78 轮正式复跑中四种共同拒绝均为 422、零上游且写零费用失败行。组织零额度按产品合同在候选拒绝并入账。第 110 轮对齐已有 Tag 消费超限且缺 `input` 的回包和失败行。第 111 轮两条路径对齐已测正额度下发单前的估算拒绝，配置 Hook 时也零回调和零发送。第 160 轮已配对带纯文本正文的员工与 Tag 预算拒绝文案，修复两个入口在 `0.035` 额度边界的估算拒绝。冷 Tag 的零额度首笔、复杂正文估算和 Hook 改写后的文案仍有差异或待配对。第 123 轮修复缓存命中导致的预算增长。命中前预算恰好用尽、额度调整及命中后的预占释放仍待配对。 |
| LED-02 | 月界与预算窗口 | 合同差异 | 第 299 轮在两条 Responses 入口复验组织、用户和 Tag 的上海月度预算。各侧 18 次调用、12 次实际发送、总费用 0.312，六次超额请求均为 422、零发送、零费用。最终消费和可信日报对齐，保留组织／用户首次回读与持久窗口差异。上海月初、闰年／跨年、长流跨月及前月迟到费用继续按实际发生时点核对。[月度预算配对](../../management/testing/results/litellm-parity-20261114/round-299/monthly-readback/verified.json) |
| LED-03 | 调额及权限变更的提交边界 | 差异已确认 | 第 94 至 96 轮原生在叶额度降至零或维持 0.120 时仍发送扩大后的请求，候选返回 422。请求体不变或缩短时，两侧均完成。第 97 轮固定请求体改绑后，两侧在途请求按原 Team 和 Tags 结算，新请求按新归属。第 98 轮追加预占修复后，允许在额度充足时按原归属发送扩大后的请求，新叶为零仅挡住同 Key 的新请求。原叶为零时仍有原生 200、候选 422 差异。第 111 轮确认 null 输入的前置预估通过后，Hook 补齐输入导致候选追加预算复核并返回 422，原版发送。第 114 轮复现缺模型请求在 Hook 改绑后仍返回 200 却记到新归属，修复后按原 Team 与 Tags 结算，新请求按新归属。实库验证原、新预算相反的两组预占结果。继续查预占持平、真实 Java 调岗、跨月与合批等待时变更。第 133 轮最终候选复验旧叶降零一项和带输入修复 Hook 六项差异，候选均零发送。 |
| LED-04 | 共享额度争抢及读取修订 | 待验证 | 第 92 轮用两个兄弟部门的不同 Key 依次持有共同祖先预算。两侧均拒绝另一部门、允许独立路径，调额后两把原 Key 恢复。第 93 轮四组同时发起均恰好一次上游、一笔正费用。继续核对同叶 Key、结算并发和批中不同组织 |
| LED-05 | 预占释放与终态幂等 | 差异已确认 | 第 89、90 轮同一 Key 双流并发、额度相同。无文本流断开后首次探针候选 200、原生 24 秒内持续 422。另一路完成且各计一笔后，连续探针的原生观测仍拒绝至 61.5 秒，候选首次探针 200。第 91 轮停止发送探针并观察 Redis，原生约 60 秒过期后同额度恢复。第 115 轮已测 Hook 拒绝各写一条零费用失败行，定向验证显式及缺模型拒绝后无活动预占。第 116 轮验证 Key RPM 拒绝后清理预算预占，实库复验零费用及后续请求。继续核对其他取消分支、其他错误和 Hook 拒绝、重复终态和重复 finish。第 235 轮确认无文本流真实超时后仅收到创建帧即断连时的两笔费用差异。第 242 轮取得服务端发送和断开证据，开发候选在账本接受前取消该笔费用，保持其他费用独立提交。两侧共 12 组开发挂载逐笔一致。第 243 轮正式镜像对照各发八次，创建帧后断开的两组零费用，其余六笔各结算 0.014，合计各 0.084。第 162 轮在同一正式镜像复验首帧前重试中的断连，两条 SSE 入口的参考预占 0.139 和候选释放行为仍不同。首条参考预占在断连后 78.464 秒仍可见，90.943 秒时首次观测到消失，不推定精确回收时刻。 |
| LED-06 | 合批读写与取消 | 待验证 | 第 99 轮复现直接取消带头任务造成同批挂住或收到内部错误。修复后收集期和执行期各覆盖查询成功与失败，跟随请求收到实际结果或数据库异常，下一批正常。现有 AnyIO 范围取消用例复验通过。继续做实库合批等待期间变更、跟随者取消及进程停止对照 |
| LED-07 | SQL 原子性与重复结算 | 待验证 | 开发旧库回放只重建两条旧费回执。再次回放前后的费用、回执、窗口与日报逐字节一致。[账务复算](../../management/testing/results/litellm-parity-20261114/round-296/legacy-ledger-cutover/verified-observations.json) 历史验证。原候选删除原始日志后重放，消费从 2 变 4。独立修复通过日志删除、回执丢失、同批重复和事务失败复测。生产合并镜像已复跑真实日志删除及跨月重放。第 120 轮验证响应 ID 同批和后批复用、原始行与回执关联，以及新旧结构混合回放。第 132 轮在真实 PostgreSQL、Redis AOF 验证主行及附属行同批结算，两种提交故障重放后各保留一行且预算累计一次。旧库切换、实际清理任务及其他故障窗口待核对 |
| LED-08 | PostgreSQL 故障及未知提交结果 | 差异已确认 | 第 183 至 185 轮开发挂载确认两入口停库时返回原生 503、零发送，零费用审计经 Redis 回放后保留空用量对象。第 184 轮等时暂停 45 秒后，独立 SQL 恢复，两侧首组仍为 503、零发送，候选约 8 秒首次双入口成功，参考约 10.5 秒。第 187 轮复现 Prisma 断开使后台回放任务退出，重启隔离网关后 11 笔待写各结算一次。第 188 轮修复退出问题。第 189 轮候选两入口保留有效热 Key 的审计归属，冷 Key 及撤销 Key 只保留指纹，与第 186 轮参考归属匹配。十笔故障审计各入库一次，Redis 待写归零。第 190 轮固定同一停库时长及采样点，首个独立 SQL 成功时两侧两入口均 503 且零发送。候选 5 秒采样两入口恢复，参考 12 秒冷 Key、20 秒热 Key 恢复。两侧零费用及用量对象匹配，异常分类有差异。第 191 轮区分真实写入前断连与提交后回执丢失。参考均 200 且各记一次，候选均 500 且写入前断连漏记。第 192 轮正常启动路径兼容 Prisma P1017 的空错误元数据，保持已有暂存和回放。只读源码实测两种故障均恢复 200，每笔费用和回执各一条。修复已入工作区。第 194 轮同镜像复验中，两侧各四笔费用共 `0.104`，候选四条回执、Redis 待写归零。停库恢复时间和异常分类仍有差异。第 255 轮固定入口和提交顺序交换组织与员工预算，热冷 Key 两侧到第 12 秒恢复。一组公开就绪候选晚一个采样点，失败分类及一条冷 Key 归属仍有差异。第 264 轮以第 261 轮正式镜像重放同两种配置，实际首次恢复采样、逐笔费用和失败分类仍有差异。两组拒绝均零费用和空用量。[正式镜像交叉复验](../../management/testing/results/litellm-parity-20261114/round-264/report.md)[正式断连复验](../../management/testing/results/litellm-parity-20261114/round-194/formal/jobs/postgres-commit-ack.6PNJ1g/comparison.json) · [提交回执修复](../../management/testing/results/litellm-parity-20261114/round-192/report.md) · [等时并行采样](../../management/testing/results/litellm-parity-20261114/round-190/report.md) · [等时停库](../../management/testing/results/litellm-parity-20261114/round-184/report.md) · [自动回放](../../management/testing/results/litellm-parity-20261114/round-188/report.md) · [热 Key 归属](../../management/testing/results/litellm-parity-20261114/round-189/report.md) |
| LED-09 | Redis 与 AOF 故障 | 待验证 | 第 157 轮正式镜像已配对连接保持的短暂停、持续断线、响应前接回 Redis 和并发槽自然到期的准入与账务。HSET 和 WAITAOF 分别拒绝及 AOF 卷写满后，候选原费用各只补记一次。持续断线的 SSE 终态、实际发送和账务一致，两个 429 的文案仍有差异。第 177 轮连续六次断线预算请求后的熔断窗口、实际发送及账务一致。单次断线请求或持续暂停至读取超时后，候选均提前放行两次，第 243 轮同镜像继续复现。第 245 轮实际控制仍可读取所选 Redis 键，未进入网关故障阶段。第 252、253 轮以文档规则验证了连接上的实际拒绝。参考网关有 88 次消费键拒绝，候选未触发该类读拒绝。九次公开准入及逐笔账务一致，严格故障触达仍不同。第 262 轮在第 261 轮正式镜像验证门槛 `0.085`。Redis 正常时 11 组状态、费用和公开错误字段匹配，每侧七笔 `0.182`。权限受限时参考有 46 次消费键读拒绝，两条入口各提前拒绝一次，参考结算五笔 `0.130`，候选与正常组相同。第 265 轮独立确认固定参考两条有额度入口的零发送拒绝均令 Redis 计数每次增加 `0.026`，PostgreSQL Key 累计保持 `0.026`，恢复读取后缓存仍为 `0.078`。第 269 轮写入追踪确认四次拒绝均额外累加约 `0.026`，后续预占和回退相抵。恢复读取后两次拒绝只预占和回退，余额差额仍在。用户确认该指定读取权限窗口应对齐固定参考的提前拒绝，拒绝保持零上游发送、零实库费用及零 token。第 271 轮开发挂载的正常、受限及恢复读取配对、实库逐笔复算和六个反例均通过，正式镜像复验待完成。[开发记录](../../management/testing/results/litellm-parity-20261114/round-271/report.md) · [写入追踪](../../management/testing/results/litellm-parity-20261114/round-269/report.md) · [额度计数实测](../../management/testing/results/litellm-parity-20261114/round-265/report.md) · [正常与受限对照](../../management/testing/results/litellm-parity-20261114/round-262/report.md) · [读取超时对照](#第-179-轮-redis-暂停至请求超时) |
| LED-10 | 崩溃窗口与重启回放 | 待验证 | 第 299 轮在开发旧库恢复 1,031 条 AOF 记录。1,028 笔新增费各结算一次，两笔历史费仅补回执，坏记录使就绪和推理返回 503，零发送。两次重放的费用、预算、回执及四类日报一致。两次写入交接后原 Key 均继续调用。[回放与交接复算](../../management/testing/results/litellm-parity-20261114/round-299/legacy-ledger-rollback/finalized.json) 历史验证。已完成产品合同的上海月界、SQL 提交前强停与再次重放，原 Key 恢复且只计一次。第 120 轮验证带原生日志 ID 的记录在 Redis AOF 持久后强停恢复，重复回放时费用、回执、预算和日报投影逐字节相同。继续验证 SQL 提交后、Redis 持久前和清理阶段的强停 |
| LED-11 | 恢复队列异常与资源上界 | 差异已确认 | 第 33 轮的旧候选在坏记录时实际推理持续 503、公开就绪仍 200。修复正式镜像已复验故障时就绪与推理均为 503、存活为 200。第 101 轮在真实 Redis 强停重启后恢复由旧程序写下的零费用输入计数审计记录，两次回放只落一笔，普通缺归属、金额为正或部分归属异常的样本仍被拒绝。清理失败和 SQL 回执丢失在真实存储复验通过。第 118 轮旧镜像拒绝新版记录并保留原队列，写入镜像恢复后继续准入。第 299 轮用真实 Redis AOF 复验 1,031 条积压、坏记录拒绝和排空恢复。固定参考的 HTTP 就绪配对、其他旧版格式及超过已测批量的资源上界仍待验证。[同镜像恢复证据](../../management/testing/results/litellm-parity-20261114/round-299/legacy-ledger-rollback/finalized.json) |
| LED-12 | 关闭流程与费用构造异常 | 差异已确认 | 第 70 轮普通与流式非有限金额修复后均保留 20 输入、3 输出、一笔成功零费用及脱敏检查点。还需查正常停机排空、恢复任务取消、其他序列化异常和意外数据库异常；逐项记录失败检查点和调用 ID |

### 4.9 日统计 日志与导出

| 编号 | 检查对象与初步分析 | 状态 | 验证与通过条件 |
| --- | --- | --- | --- |
| REP-01 | 组织聚合与分组 | 差异已确认 | 第 78 轮正式复跑，候选的四次共同预算拒绝和一次产品约定拒绝计入组织日报失败数，均不计入祖先 Tag 日报。第 205 轮只读开发覆盖复验单组织与 Top 1 Key 的 11 项，完整状态和正文全部匹配。第 207 轮确认固定参考的护栏费用在相同 Key 和日期下混入其他组织。按既有历史归属要求保留该未验差异。第 209 轮正式镜像同一矩阵 11 项完整匹配，12,000 条记录的 120 项读负载完整正文匹配，两侧分别执行 120 和 240 条组织日表查询。[护栏配对](../../management/testing/results/litellm-parity-20261114/round-207/report.md) · [基线](../../management/testing/results/litellm-parity-20261114/round-201/report.md) · [正式读负载](../../management/testing/results/litellm-parity-20261114/round-209/organization-performance/comparison.json) |
| REP-02 | Tag 分页单位、顺序与总计 | 差异已确认 | 对应 F04。此前已复验 52 笔同维度和两把 Key 分页。第 196 轮改为按持久日记录日期降序、同日 ID 升序分页。第 197 轮复用原生 Key 元数据，补齐现存、最近删除及无签发记录三种状态，23 个所测成功回包完整匹配。第 198 轮将 Tag、模型和 Key 筛选移到分页前，并对齐默认及零值分页参数。扩展对照 34／35 项完整匹配，第 199 轮同镜像复验 34／35，剩余无凭据 401 正文。第 202 轮修复 401 正文，第 205 轮合并开发覆盖和第 209 轮正式镜像复验均为 35／35 项完整匹配。12,000 日记录的 120 个性能样本正文匹配，Tag 日表 SQL 从 240 次降到 120 次 |
| REP-03 | 状态与计数来源 | 待验证 | 第 81 轮供应商 HTTP 200 的六种状态及无 usage 均计为成功，HTTP 503 计为失败。所测组织和可信 Tag 的成功失败数、计时样本数及 token 一致。第 121 轮中，JSON 失败与取消终态仍记一次 HTTP 成功，SSE 失败或 EOF 均记失败，文本后断连结算记成功。继续核对存量元数据与顶层状态冲突、未知状态、内部调用、收费重试及缓存计数。第 132 轮复验第 131 轮的四调用差异，两侧均产生八条费用，组织日报各计四次调用、两次成功、两次失败，汇总 0.269 和 113 个输入 token。候选实库重放实测组织和两个可信 Tag 各记一次失败。第 123 轮所测缓存命中保留成功及 10 输入、8 输出 token，补齐缓存标识、费用归零，可信 Tag 日报计数保持一致。按状态和来源的统计仍需补验。第 133 轮最终候选复验两套超时、计数组和六组拓扑的组织、Team 和 User 日报。六组拓扑及计数组的逐可信 Tag 金额一致，原版多两条诊断 Tag。 |
| REP-04 | 日期、时区与历史归属 | 待验证 | 产品联验已验证部门树调整前后保留两条调用时的祖先路径，撤权后管理端两条历史均不可见。第 133 轮最终候选复验真实 Java 部门树调整后的已结算历史、在途归属及撤权。第 247 轮使用第 243 轮正式候选跨 UTC 和上海日界，六类可信主体按 UTC 开始日归档，公开区间和单日查询与固定参考一致。第 248 轮同一镜像复验闰日，2 月 28、29 日各六次，3 月 1 日公开单日查询均为空。第 254 轮同版真实 Java 改名保持同一可信 Tag 和 Budget、原两笔历史和 Desktop 原会话。下一次推理在原 Tag 新增一笔，完整产品联验通过。 |
| REP-05 | 原生 `/spend/logs/v2` 与候选写入兼容 | 差异已确认 | 第 62 轮 34 个查询的状态相同，供应商错误文案仍有一行差异。第 78、80 轮分别记录拒绝日志修复与已有响应操作的日志缺口。第 117 至 118 轮验证日志 Tags、Java 部门回读及恢复后回读。第 119 至 120 轮对齐两种配置下成功 JSON 和 SSE 的原生 ID 规则，验证管理列表、诊断费用匹配及存量表迁移。供应商复用 ID 的保留规则见 §1.3。第 121 轮另对齐 20 个 JSON 终态、SSE 未完成和文本后断连的日志 ID 与回读。第 123 轮在已测缓存命中费用行补齐缓存标识与缓存键。第 139 轮开发镜像消除直接上游 HTTP 失败日志的诊断标签差异。第 172 轮正式复验 16 笔流内失败的类别及诊断标签，其中 8 笔异常码与固定参考一致。第 199 轮正式候选的 34 种查询对照字段匹配，13 种鉴权控制中 12 种匹配。第 208 轮开发配对修复规范 Master 与单个备用头并存的差异，第 209 轮正式镜像复验 13 种鉴权和 34 种查询全部匹配。其他失败分支、原生日志 ID 后缀、缓存费用行按 ID 回读、排序、封顶及存量隔离仍待验证 |
| REP-06 | CSV 字节及分组 | 差异已确认 | 基线按模型导出将公开别名写作实际模型。合并候选已复验两侧同为 `openai/gpt-4o-mini`，17 列表头、金额和所测用量相同。继续核对模式、编码、特殊字符、公式防护和字节级对照 |
| REP-07 | 原生日表与原始日志的数据生命周期 | 差异已确认 | 合并生产镜像复验清理后保留 1 笔、0.026。第 44、64 轮为来源已确认的遗漏历史及回滚旧账去重回填。第 86 轮证明部分已清理历史需要额外来源。模型维度、实际清理策略、权限和负载仍待验 |
| REP-08 | 下载限制、查询故障及隔离 | 差异已确认 | 真实 Java 与候选已验证 10,000/10,001 行、超过 4 MiB、查询中注销/组织范围变化。继续对照原生查询故障和权限错误，核对坏数据与跨企业隔离 |

### 4.10 配置 启动与部署

| 编号 | 检查对象与初步分析 | 状态 | 验证与通过条件 |
| --- | --- | --- | --- |
| OPS-01 | 配置解析和未知配置 | 合同差异 | 缺环境变量、错类型、空/非法 YAML、相对路径、无 CA、HTTP origin、互斥配置；原生支持但候选忽略/禁止项逐条列出，不能启动后静默无效 |
| OPS-02 | schema 初始化与核验 | 差异已确认 | 修复前错误索引谓词和消费列设为 text 时误报通过。生产修复镜像已验证两者均退出 1，正常 schema 退出 0，并发仅一次初始化成功。继续验证完整约束、迁移和失败原子性 |
| OPS-03 | 转发白名单与原生状态共享 | 差异已确认 | 第 221 轮修复斜杠凭据路由。第 231 轮正式镜像复验错误方法及尾斜杠的原生 405、Master 鉴权和相邻路径隔离。模型启停已恢复到两个现有原生端点，普通会话的管理请求仍为 403 |
| OPS-04 | 就绪与存活 | 差异已确认 | 第 14 轮 PostgreSQL、Redis 暂停与恢复已在修复版复验公开探针。带坏待结算记录的正式镜像已复验存活 200、就绪 503、推理 503。未确认费用耐久性的分支已有实库回归。第 118 轮部署入口新增内部 TLS 就绪检查，复验带积压的旧镜像就绪 503、排空后恢复 200。第 181 轮两侧暂停后约 17 秒均就绪 503，刚解除暂停时参考为 503、候选为 200。第 182 轮开发修复接通鉴权详情，正常与故障、无凭据和普通 Key 已配对，恢复首个探针的 `db` 状态不同。第 188 轮候选账务已排空且两条推理入口恢复，末次采样的公开及鉴权就绪仍为 503。第 190 轮双侧约 45 秒停库后，候选在解除暂停首组的公开和鉴权就绪即可返回 200，同时两条推理入口均为 503。参考两种就绪首组仍为 503，到 12 秒采样为 200。两侧存活一直是 200。恢复时序差异、大量积压、无模型、停机中及正式验收仍开放。[等时并行采样](../../management/testing/results/litellm-parity-20261114/round-190/verified-observations.json) · [恢复采样](../../management/testing/results/litellm-parity-20261114/round-189/verified-observations.json) · [诊断修复](../../management/testing/results/litellm-parity-20261114/round-182/report.md) · [探针配对](../../management/testing/results/litellm-parity-20261114/round-181/report.md) |
| OPS-05 | worker 数量与状态所有权 | 合同差异 | 验证单实例约束由入口执行；误开多进程能否被阻止或明确拒绝；不能在无验证时声称内存预占跨进程有效 |
| OPS-06 | TLS、Hook 冒烟及退出码 | 一致已验证 | 按部署合同在第 299 轮复验。同一启动器对可信 TLS 通过 9 个入口检查，拒绝错误 CA、错误域名、预期外状态与不可达入口。正式镜像的 Hook 对照仅在收到约定的会话未激活拒绝时输出 `DENIED`。错误证书、不可达、意外准入、错误拒绝码和无关 404 均退出 1。额外的部署参数退出 1，缺失、未知或互斥的模块参数退出 2。实际 Java Hook 的拒绝另有空库部署证据。[同镜像冒烟复算](../../management/testing/results/litellm-parity-20261114/round-299/ops-smoke-tls/verified.json) |
| OPS-07 | 镜像、依赖与后台任务 | 待验证 | 合并修复已查 12 个运行层、wheel、离线导入和企业包剔除。临时主仓正式 subtree 构建通过，两个生产镜像的 12 个运行层一致。第 299 轮运行层、依赖包和许可证状态已复核。排空交接的两次启动均未增加费用、预算或回执。继续核对日表复用、reset 及日志任务的启动和停机副作用。[同镜像洁净室复核](../../management/testing/results/litellm-parity-20261114/round-299/clean-room-audit.json) |
| OPS-08 | 存量 schema 与切换回滚 | 一致已验证 | 第 299 轮通过开发范围的旧库切换、AOF 重复回放和排空后回切。在同一 PostgreSQL 和 Redis 上从正式候选切回合成旧写入方，再切回正式候选。两边接手时排空且未改历史账，每次交接后原 Key 各新增一笔费用及回执，预算和四类日报逐项一致。实际存量按 §7 处理。[双向交接复算](../../management/testing/results/litellm-parity-20261114/round-299/legacy-ledger-rollback/finalized.json) 历史验证。第 28、44 轮复现旧账和回滚新增账漏报。第 64 轮凭独立来源回填恢复日报 3 笔、0.078，重复执行不累加。第 86 轮证明已清理原始日志的混合历史需要独立账务或备份。第 118、120 轮分别复现旧镜像遇到新版诊断标签或原生日志 ID 的待结算记录时拒绝推理，写入镜像结清后原 Key 可在所测旧版继续调用。管理库 V065 至 V066 的存量行保留已验。第 123 轮验证旧待结算格式可读，旧镜像拒绝新缓存字段。第 145 轮在两个组织中实测第 144 轮积压回切第 134 轮及返回，两个 PostgreSQL 提交时点均保留逐笔账务及 Key 累计。第 133 轮当时观察到已结算和回切后费用缺 Key 累计，未覆盖其他旧版本和预算窗口组合。第 133 轮最终候选在真实 Redis AOF、PostgreSQL 和固定旧版下复验重复回放、积压拒绝和排空回切，原地替换所需历史证据仍不齐。 |

### 4.11 测试可信度与产品联验

| 编号 | 检查对象与初步分析 | 状态 | 验证与通过条件 |
| --- | --- | --- | --- |
| ACC-01 | 测试是否运行在真实产品入口 | 待验证 | 同镜像通过 35 项 Tag 查询、11 项组织查询和 6 项实际产品联验。原 Tag `page=0` 错误信封差异已在同镜像复验，两侧 400 的完整响应体相同。其他适用入口仍逐项关联本轮的真实网关证据。[双侧报表复算](../../management/testing/results/litellm-parity-20261114/round-296/report-queries/verified.json) · [实际产品联验](../../management/testing/results/litellm-parity-20261114/round-296/product/verified.json) |
| ACC-02 | 预期是否独立于候选实现 | 待验证 | Tag 与组织请求使用固定参考实际响应为预期。推理逐笔费用和窗口金额用固定参考费用行独立复算。其余关键规则仍需证明缺少归属、计费明细、原子提交或错误头时用例会失败。[双侧报表复算](../../management/testing/results/litellm-parity-20261114/round-296/report-queries/verified.json) · [逐笔账务](../../management/testing/results/litellm-parity-20261114/round-296/topologies/independent-accounting.json) |
| ACC-03 | 现有 Java 与 Desktop | 待验证 | 同镜像通过注销撤权与清理、部门树归属、普通对话、预算取消、命令续聊及 CSV。双流停止只发出一次原生中断，原 Key 保留，旧执行链零写入。实际账号禁用、启用、密码重置和改密恢复已补本轮专项。其余中止分支仍按适用场景核对。[账号专项](../../management/testing/results/litellm-parity-20261114/round-296/product-account-security/verified.json) · [产品复算](../../management/testing/results/litellm-parity-20261114/round-296/product/verified.json) · [双流停止复算](../../management/testing/results/litellm-parity-20261114/round-296/product/desktop-stop-verified.json) |
| ACC-04 | 最终镜像、性能与退出条件 | 待验证 | 同镜像 667 项实库回归零跳过，七服务空库部署健康。Tag 与组织日报各侧 120 个请求通过，推理三组均通过并发 2、4、8 的门槛，每组每侧 448 笔均结算一次。[实库回归](../../management/testing/results/litellm-parity-20261114/round-296/storage/verified.json) · [部署复算](../../management/testing/results/litellm-parity-20261114/round-296/deployment/verified.json) · [同镜像性能与其他结果](#第-296-轮-redis-取消恢复修订) |

第 134 轮补证索引：AUTH-03 的两条计数路径已有正文与准备凭据期间撤权的定向探针（见 §6.4，真实 Java 配对仍开放）；KEY-04、AUTH-08、REP-04 已用正式镜像复验真实 Java 调岗、模型撤权、恢复和历史权限（见 §7）；INF-04、LED-05 的 Desktop 双流停止已有同版结果，其他输出阶段见 §6.1。INF-07、REP-03、LED-11 和 OPS-08 的本轮差异及故障结果在 §6.4 和 §7 分别登记。

## 5 每项如何执行

### 5.1 先建立可核对的分支记录

每个执行项下记录原生和候选的实际函数符号、文件版本及调用链。沿原生成功返回、拒绝、捕获/传播异常、finally、回调和事务逐分支拆出用例。查明配置开关、角色与数据状态决定的分支，连同被候选 bypass 的路径一起登记。一个业务分支可以由多项用例验证，同一个不可变事实在同次操作内复用，不人为增加重复校验层。

公共输入矩阵至少包括缺字段、显式 null、零、空字符串/数组/对象、合法最小/最大值、错误类型、重复值、未知字段和不存在的引用。状态矩阵包括存在/不存在、启用/禁用、未过期/刚好过期、首次/重复调用、写前/写后/响应丢失。按实际接口适用性裁剪，并记录不适用理由；不用无穷组合掩盖关键分支缺失。

### 5.2 相同场景驱动两侧

参考与候选使用独立 PostgreSQL、Redis 和合成上游，固定版本、配置、时钟和初始数据。每个合成上游脚本明确返回用量、费率、事件、错误及等待屏障。原生依赖日表时等待其真实后台写入排空，不能向候选写入方便的夹具、向原生使用不同数据粒度。

先保存参考实际结果，再回放候选。只归一化确实不可预测的 ID、秘密和时间；ID 必须通过一一映射保留请求、响应、日志与主体关系，期限和时间边界仍断言。不能删除原生多出的字段、错误码、响应头、null 或分页信息来取得“相等”。数组仅在接口明确无序时排序。金额按原生计价和项目金额合同比较，任何容差必须有来源。

同时观测 HTTP/JSON/SSE、上游调用次数与目标、SQL 提交后的行、各层预算、Redis 待提交记录、后台任务及资源释放。仅测试 mock 调用次数或只比较一份 JSON 不能关闭涉及存储、权限或费用的执行项。

### 5.3 故障与并发

用明确屏障控制预算读取后、预占后、Hook 后、上游接收后、首个输出后、终态到达、SQL 提交前后、Redis 持久前后和清理前后的交错，不依赖随机 sleep 碰运气。

真实 PostgreSQL/Redis 用于证明事务、未知提交、AOF、并发和恢复。内存替身可定位函数问题，但不能证明存储原子性。单存储故障、双存储故障、进程强停和优雅停止分别记录。明确什么时点的费用已进入耐久承诺，未承诺窗口也与原生行为对照，不能用“成功请求最终有账单”覆盖所有崩溃窗口。

### 5.4 单项结果记录格式

沿用现有 testing 结果机制。首批工件索引及各分支结果见[2026-11-14 执行记录](litellm-enterprise-behavior-parity-execution-20261114.md)。

| 字段 | 必填内容 |
| --- | --- |
| 编号与分支 | 如 `COST-02/service-tier-priority`；关联原生函数分支与候选位置 |
| 两侧身份 | SHA、源码文件哈希、镜像摘要、配置和初始数据指纹；参考授权模式单列 |
| 前置与输入 | 合成主体、模型、价格、请求、时钟、故障调度及实际命令 |
| 原生预期 | 实际 HTTP/SSE、日志、预算、持久状态和上游记录的工件路径及哈希 |
| 候选实际 | 同种证据，记录错误检查点和关联号，不保存凭据明文 |
| 比较规则 | 允许归一化、金额/时间容差、合同例外编号及理由 |
| 结论 | 一致、差异、阻碍或不适用；不能只写 passed |
| 后续闭环 | 修复提交、失败前与修复后结果、测试文件/用例名及有效反例；最终复验镜像 |

完整证据留在验证侧。给实现方的脱敏差异规格不包含原函数体、可还原实现的历史或原始夹具。

### 5.5 局部验证、批量冻结与镜像复用

**恢复已有改动时先按路径查 Git。** 从主仓查看 `litellm/` 下目标文件的提交记录、暂存差异和工作树差异，先读文件清单和统计，再读取选定的差异块。通用逻辑以 §1.1 批准的开源基线为准。已验证的产品接线优先复用有报告和 Git blob 可核对的冻结补丁。应用前核对原文件并执行 `git apply --check`。存在重叠改动时逐块合并，保留现有改动和暂存状态。每批记录保留补丁的依据、修复前后的定向结果及关闭态对照。续接时直接使用这些记录和有界查询。

1. **局部验证**。先用最小用例证明修复前失败、修复后通过，再覆盖受影响入口。需要验证真实 HTTP、PostgreSQL 或 Redis 时，优先复用开发容器并只读挂载候选源码。记录源码版本、用例和结果。触及共享鉴权、结算或恢复逻辑时，按影响扩展定向用例。整套实库回归随第 7 节启动。
2. **批量冻结**。将已通过定向验证且需要一起交付的修改合为一批，在独立实现环境冻结源码树、依赖锁文件、构建脚本和参数、基础镜像摘要及目标平台。先查找匹配同一构建输入的正式镜像，缺少匹配时再构建一个候选。记录冻结身份、构建结果和不可变的镜像 ID。保留失败或取消的构建记录。
3. **同镜像验收**。满足第 6 节架构退出条件后，按镜像 ID 运行第 7 节适用的全量回归、原版配对和产品联验，直接使用镜像内的运行代码。每项检查沿用现有脚本，独立记录镜像 ID、输入摘要、原始输出和退出码。镜像与该项输入均未变且结果可核对时，沿用同镜像已通过结果。夹具或环境故障只补跑受影响项。比较器修复后，先核对原始工件摘要，再从原始输出重算。隔离资源充足时，可限并发运行独立、低负载的检查。性能验收使用独占环境，涉及实际等待的探针按验证协议调度。构建输入变化时重新冻结，新候选使用自己的验收结果。
4. **复用稳定参考证据**。参考镜像、请求、配置、夹具、依赖镜像和初始状态相同，且既有采集已验证稳定时，可复用参考侧的原始工件。记录原采集位置、输入及工件摘要，当前候选仍须实际运行。Redis 断线、TTL 和首次账务回读等时序敏感场景继续在同批双侧采样。
5. **串行调度共享验证环境**。共享 Docker 环境的阶段由同一个入口按顺序启动。每一步以已写入的退出状态和核验报告作为下一步的启动条件。记录等待超时、实际用例失败和报告缺失，按失败阶段补跑并保留同镜像已通过的证据。

接续时先读文首当前结论、第 7 节最近一轮和本次涉及的第 5.6 节记录。用镜像摘要、用例和退出标记定位对应报告，按需查看 Git 路径差异和证据片段。每次更新将已证明结论、仍开放的验收项和下一项验证集中写入当前轮，历史轮次和完整原始输出保留供复算。

### 5.6 两次不一致后的源码调研

1. 第一次发现差异时，记录执行项、场景及两侧原始结果，核对参考版本、候选版本、配置、夹具、初始数据和触发时序。
2. 第二次针对同一场景做定向配对，按 §5.5 复用符合条件的参考工件。累计两次有效配对仍出现同一差异时，调研或验证方可直接查阅该版本的企业源码和相关核心调用点，定位触发条件与副作用。两次按同一场景计数，夹具失败或未触达目标分支的运行不计入。
3. 在验证侧保留两次配对证据、上游版本、源码定位和原因。交给实现方的是审核后的行为规格、脱敏预期与可重放用例。源码调研完成后，对受影响场景继续做黑盒配对，并在正式候选上按第 7 节验收。

已核对本地固定参考镜像 `sha256:192404922cf3ede22cfef2692a0f0e9915413c2d72e623b5d3cf0eabb0bc5eb9` 为 Linux amd64，OCI `revision` 标签为 `6c4ead4fc064d14e36b0c69d6795acc130c866bf`，对应已冻结的 `v1.109.1`。下表中的原因定位与脱敏规格仍由独立验证方交付。[参考版本记录](litellm-enterprise-behavior-parity-execution-20261114.md)

独立验证方已复算三类差异并核对固定版 OCI 身份。保留 Redis 失败拒绝的合同决定，交接 PostgreSQL 分类、Redis 预占项及消费头快照的已确认行为与采样边界。候选 PostgreSQL 失败已关联准入日志，固定参考的逐请求读取阶段仍待定位。[独立验证交接](../../management/testing/results/litellm-parity-20261114/round-296/independent-reference-findings.md) · [后续回放验收](../../management/testing/results/litellm-parity-20261114/round-296/independent-reference-findings.md#后续回放验收)

| 场景 | 调研范围及交接结果 |
| --- | --- |
| PostgreSQL 暂停期间热 Key 的失败分类 | 第 285、294 轮均以热 Key 调用 `/v1/responses`。两轮候选均有一笔 `DBLookupDeadlineExceeded`，参考为三笔 `ConnectError`。第 296 轮两侧各四笔热 Key 失败，候选三笔 `ConnectError` 和一笔 `DBLookupDeadlineExceeded`，参考三笔 `ConnectError` 和一笔 `RemoteProtocolError`。三轮公开 503 均缺少调用 ID，两侧分类可按 Key 归组。第 296 轮候选的七条失败账务记录均按调用 ID 匹配到准入日志，热 Key 的一笔 `DBLookupDeadlineExceeded` 在准入阶段出现。固定参考独立回放的 6 条观察均与持久失败唯一关联。三条热 Key `ConnectError` 观察到身份解析，具体读取未知。开启轮三处耗时超出关闭对照，只计诊断证据。目标 `RemoteProtocolError` 仍待单请求归因。[独立回放](../../management/testing/results/litellm-parity-20261114/round-296/postgres/independent-correlation/report.md) · [三轮归组复算](../../management/testing/results/litellm-parity-20261114/round-296/postgres/warm-lane-comparison.json) · [准入日志复算](../../management/testing/results/litellm-parity-20261114/round-296/postgres/checkpoint-attribution.json) |
| 仅组织限额时 Redis 协调失败 | 第 294、296 轮的物理断网配对使用同一夹具、启动脚本摘要及固定参考镜像。两轮候选均返回 503、零发送及零费用，参考均返回 200、发送一次并记 0.026。该场景已满足两次有效复现。失败拒绝的合同决定见 §1.3。独立验证方继续定位固定参考在仅组织额度和叠加 User 额度时的预算读取、失败处理与费用提交，交接脱敏行为规格。中继故障按其自身夹具计次。[第 294 轮物理断网](../../management/testing/results/litellm-parity-20261114/round-294/redis-organization/verified.json) · [第 296 轮物理断网](../../management/testing/results/litellm-parity-20261114/round-296/redis-organization/verified.json) · [中继复算](../../management/testing/results/litellm-parity-20261114/round-292/independent-verification.json) |
| 版本化 Responses 的重试及随后快速请求消费头 | 第 276、296 轮使用同一固定参考、超时重试夹具与合成上游镜像。两轮在流式超时重试成功及随后的快速控制请求均观察到 `x-litellm-key-spend` 不一致。候选两轮均约 1.192，固定参考首轮两次均约 0.983，复验分别为 0 和约 1.102。每侧逐笔均为 36 笔、总额 1.244。单部署两次重试组的两轮消费头差异分别为 6 和 7 个样本，其中 6 个样本重复出现。独立验证确认固定参考从鉴权快照取值。只读时序探针已对照收头与数据库可见提交。受控的冷、热缓存和重试对照已通过。完整拓扑只把最后一次快速调用排在重试费用可见之后，20 个头值的最大数值差为 2e-16。原节奏复验在第 60.6 秒再次出现差异。候选发起快速请求前已可见重试费用，仍返回旧值 0。候选旁路已直接观察到展示缓存命中返回旧值和过期后回读准入值。独立回放已关联固定参考鉴权快照与线上头。开启轮重试使用数据库快照，快调约 1.76 秒后命中缓存，两次线上头均约 1.102。选头时独立 SQL 已可见累计 1.192，重试费用行尚不可见。三轮每侧 36 笔费用合计 1.244。四处时序超出预设关闭区间，且三轮均未复现原归档约 60.6 秒的快调。该结果用于诊断，原时点差异仍待无观察器受控配对。固定参考的无观察器双 Key 实验中，上一笔 0.026 均已由独立 SQL 确认。55 秒请求仍显示 0，65 秒请求显示 0.026，四笔成功费用合计 0.104。第 299 轮按同一调度复跑，55 秒和 65 秒头值分别为 0 和 0.026，四笔费用合计 0.104。两次收头前最后一个 SQL 样本均只见上一笔，收头后首个样本已见本笔，未通过预注册的收头双侧采样条件。第二次只错开 SQL 采样相位，两个头值和四笔 0.104 的费用仍匹配。55 秒分支通过所有门槛，65 秒分支的收头 SQL 区间仍跨本笔提交，整轮未通过。两个样本均保留。原始约 60.6 秒的 20 请求拓扑已由独立验证方冻结无观察器回放条件。仅替换第 18 笔输出后的一次客户端纯等待；两侧按各自历史重试耗时设定发起偏移，共用快调窗口和重试终态间隔。候选实测最后一次纯等待就绪时已到 60.283 秒，超出预定 59.014 秒，快调实际落在 62.429 秒。20 笔请求的非消费头行为和逐笔账务与归档一致，仍是 36 笔、总费 1.244。独立固定参考也只运行一次，最后等待就绪为 62.333 秒，晚于冻结点 58.563 秒，快调落在 64.488 秒。两侧均错过快调窗口，EOF 间隔及所有 SQL 夹逼均通过。两侧目标消费头均为 1.192，各侧 52 次上游发送、36 笔费用合计 1.244。该结果只覆盖实际测得时点，约 60.6 秒差异继续开放。第 299 轮六组配对中的原节奏重试组复现同两个头差异。固定参考两头约 1.102，候选分别为 0 和约 1.218，逐笔费用、可信标签日报及 52 次实际发送一致。该组没有独立时间采样。独立验证方随后冻结另一组受控排程。前 16 处压缩客户端空等，保留全部 20 笔的请求、顺序、超时和终态，由第 18 笔结束后按绝对时点发重试。快调沿用原等待和共享窗，SQL 仍使用 100 毫秒夹逼，并逐笔记录前 18 个消费头的变化。原节奏结果继续保留，受控排程单独判定。两侧各跑一次，重试发起和 EOF 至快调间隔通过。候选前段 16 处、固定参考前段 7 处发起点超界，快调分别落在 61.009 和 60.975 秒，均晚于共享窗。各侧前 18 笔消费头与本侧基准一致，两笔目标头分别为 0／1.218 和 0／1.102。快调发起的 SQL 夹逼中，候选 Key 累计和 35 笔费用均为 1.218，已含重试费用。参考 Key 累计为 1.102，34 笔费用合计 1.192，重试费用尚不可见。两侧各 52 次发送、排空后 36 笔费用合计 1.244，SQL 夹逼通过。原约 60.6 秒验收仍开放。[独立压缩回放复算](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-compressed-reference/report.md) · [候选压缩排程复算](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-compressed-candidate/verified-schedule.json) · [候选逐笔证据](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-compressed-candidate/verified-wire-and-storage.json) · [独立压缩排程](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-compressed-plan/report.md) · [原节奏重试组复算](../../management/testing/results/litellm-parity-20261114/round-299/retry-header-recurrence.json) · [固定参考脱敏复算](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-boundary-reference/report.md) · [候选时序](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-boundary-candidate/verified-schedule.json) · [候选请求及账务](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-boundary-candidate/verified-wire-and-storage.json) · [冻结方案](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-boundary-plan/README.md) · [第 299 轮复算](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-ttl/result.json) · [错开采样相位复算](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-ttl-repeat/result.json) · [双 Key 实录与复跑步骤](../../management/testing/results/litellm-parity-20261114/round-296/spend-header-reference-ttl/report.md) · [独立回放复算](../../management/testing/results/litellm-parity-20261114/round-296/spend-header-reference-correlation/verified.json) · [两轮配对复算](../../management/testing/results/litellm-parity-20261114/round-296/topologies/retry-header-repeat.json) 独立复算确认固定参考先出现逐笔费用领先 Key 累计，随后 Key 累计领先两笔目标费用。既有鉴权关联轮确认头沿用已取得的快照。压缩轮两侧的发起账务输入不同，仍缺原时窗下的归因。55／65 秒严格同输入对照在固定参考通过，候选观察到相同期望头，但复跑仅 55 秒分支满足收头时本笔费用仍不可见。[独立脱敏分析](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-input-control/report.md) · [同输入复算清单](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-input-control/replay.sha256) 另行预声明的尾帧诊断已在两侧证明相同可见账务输入下两支消费头一致，适用于双 Key 55／65 秒用例。[尾帧诊断配对](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-tail-barrier/paired.json) |
| 组织与 User 的月度预算首次读回 | 第 276、299 轮固定参考的八个首次读回均比候选少当笔费用 0.026，两侧最终金额、准入和可信日报一致。独立验证确认参考公开消费取自已提交的主体累计。原设批写基准为 2 秒，参考实际调度间隔可为 2–7 秒，首次看到新值还受请求相位影响。对照采样确认参考 Key 累计与逐笔费用可以任一项先可见。参考月窗没有行，六个已收敛场景仍能拒绝第三笔；候选使用已提交月窗供读回和准入。保留首次读回和持久表示差异。[两轮复算](../../management/testing/results/litellm-parity-20261114/round-299/monthly-publication-clock/recurrence.json) · [独立研究](../../management/testing/results/litellm-parity-20261114/round-299/monthly-publication-clock/independent/report.md) · [时钟配对](../../management/testing/results/litellm-parity-20261114/round-299/monthly-publication-clock/publication.json) 进一步用同主体从未使用的新 Key 验证已结算月度额度，三种主体和两条 Responses 入口均拒绝同主体新 Key，放行隔离主体。[跨 Key 配对](../../management/testing/results/litellm-parity-20261114/round-299/monthly-shared-subject/verified.json) |
| 原生 Key 封禁与解封的管理角色 | 第 299 轮批准根与关闭态的 16 项角色与副作用一致。启用侧额外检查拦住原生代理管理员、目标 Team 管理员和目标 Org 管理员，共六项。独立侧固定参考使用既有测试许可实际 HTTP 验证 20 项，其中 16 项与上述批准根逐项一致。拒绝保持 Key 状态，参考在逐项及停机前检查中零费用、零归档。独立侧启用候选两次在预置阶段失败，未进入角色矩阵。第 300 轮批准根及候选开、关三组实库的 16 项逐项一致。完整固定参考 HTTP 配对及停机后独立 SQL 仍开放。[正式镜像复算](../../management/testing/results/litellm-parity-20261114/round-300/key-role-pair/verified.json)[独立复核](../../management/testing/results/litellm-parity-20261114/round-300/independent-key-roles/offline-handoff.md) · [逐项矩阵](../../management/testing/results/litellm-parity-20261114/round-300/independent-key-roles/matrix.json) |

## 6 执行顺序与检查命令

| 顺序 | 工作与依赖 | 本阶段退出条件 |
| --- | --- | --- |
| 1 | 将生产主入口切到原生 LiteLLM Proxy，核对镜像启动链、ASGI 应用及企业能力注册 | 实际部署从原生应用启动和服务。开关两态验证原生入口、许可关闭、既有访问范围和就绪。旧企业根应用及转发链退出生产路径 |
| 2 | 对照批准根逐块处理 27 个核心差异文件。依次验证 Key、Responses、管理、推理和报表接点 | 每处差异有处置。每处保留补丁有实际调用方、原生接点缺口、最小范围依据及启用和关闭两态定向证据。覆盖相关权限、实际发送、缓存交付和持久化副作用 |
| 3 | 核对开发旧库的预算、历史费用、待回放记录和幂等回执，再完成账务写入交接及重复路径清理 | 每笔费用由唯一写入方提交，复验回放去重和故障恢复。先完成交接核对，再切换写入 |
| 4 | 汇总架构退出证据并冻结正式候选 | 阶段 1 至 3 均通过。复算相对批准根的全部核心差异，清单内无待证实项。上游企业许可关闭，生产镜像独立于上游企业实现 |
| 5 | 按第 7 节在同一正式候选运行全量黑盒配对、故障、性能、Java／Desktop 联验及适用的存量演练 | 所有适用项有最终结论，现有调用方及部署入口通过，剩余限制明确 |

前四阶段只运行当前架构改动需要的定向验收。涉及权限越界、错账或故障恢复的定向反例随对应批次验证。此前结果保留为迁移前基线。等待业务决定或第三方证据的项目登记缺失输入，维持现行合同。全矩阵、全量实库、独占性能和完整产品联验统一转入第五阶段。

### 迁移前执行记录

收口前的工作树快照通过 628 项 PostgreSQL／Redis 回归。首批准备已恢复第 276 轮验证过的原生 Key 列表接线，并删除重复的列表查询。恢复后通过 `make check-daswork` 与 8 项实库定向测试，覆盖列表的组织筛选、分页、投影与鉴权，以及使用该列表回读的会话更新、删除和限流。[列表与撤销测试](../../litellm/daswork_enterprise/tests/test_contracts.py) · [会话更新与限流测试](../../litellm/daswork_enterprise/tests/test_ledger.py)

员工会话 Key 签发和原地更新已改用 LiteLLM 的 Prisma 写入。更新先在事务内锁定匹配的会话 Key，改绑时同时校验组织成员和可信 Tag，校验或写入失败时整笔回滚。提交后由原生缓存失效接点清除旧 Key 对象。23 项 PostgreSQL／Redis 定向回归通过，覆盖原 Key 指纹和有效期、限额省略及显式清空、更新后的双入口限流、改绑与撤销并发，以及数据库拒绝写入时的 Tag 回滚。Prisma 在更新时刷新 `updated_at`。以上为开发验证，完整原生 Key 路由与 Responses 主链的接线继续进行，正式验收按第 7 节随最终镜像记录。[会话 Key 接线](../../litellm/daswork_enterprise/subjects.py) · [实库回归](../../litellm/daswork_enterprise/tests/test_ledger.py)

2026-11-20，完整改绑接入原生 Key 更新。16 项启用态 PostgreSQL／Redis 用例通过，覆盖原生策略拒绝、指纹和期限保持、Tag 争用及回滚、成员移除并发、普通 Key 拒绝、原生保留字段及两条 Responses 路径的 RPM 和 TPM。关闭 DasWork 时，候选与批准开源根分别通过同一原生 Key 生命周期用例。`make check-daswork` 通过，核心无新增类型诊断。[启用态用例](../../litellm/daswork_enterprise/tests/test_ledger.py) · [关闭态用例](../../litellm/daswork_enterprise/tests/test_native_key_disabled.py)

2026-11-21，会话签发接入原生校验、策略和 Key 生成。21 项启用态 PostgreSQL／Redis 用例通过，覆盖先拒绝后成功签发、通用预算和对象权限默认值隔离、重复别名及同指纹冲突、Tag 与 Key 回滚、成员移除并发，以及两条 Responses 入口的限流。关闭 DasWork 时，候选与批准开源根分别通过同一原生 Key 生命周期及顶层 Tag 许可拒绝用例。`make check-daswork` 通过，核心无新增类型诊断。继续接入普通 Responses 流的原生 HTTP 主链，并在同一正式候选验证适用 Java／Desktop 合同。[签发及并发回归](../../litellm/daswork_enterprise/tests/test_ledger.py) · [关闭态 Key 回归](../../litellm/daswork_enterprise/tests/test_native_key_disabled.py)

2026-11-21，`/responses` 和 `/v1/responses` 的普通流已接入原生 `cancel_on_disconnect`。等待供应商响应头时收到断连会取消当前请求，提交一条零费用的 499 记录并释放预占。监控在收到供应商响应头后结束，后续由既有流处理负责关闭和结算。该批接线位于产品层，所验证的快照中原生请求处理文件与批准开源根逐字一致。103 项启用态定向回归通过，覆盖两条入口的断连、流前错误、回退撤权和单笔结算。关闭 DasWork 时，候选与批准开源根各通过 2 项 PostgreSQL 回归，覆盖开启及关闭 `cancel_on_disconnect` 时的原生鉴权、发送、SSE、用量和费用。`make check-daswork` 通过，核心无新增类型诊断。完整原生 HTTP 接线、Java／Desktop 联验和第 7 节正式候选验收待完成。[产品断连接线](../../litellm/daswork_enterprise/inference.py) · [断连与撤权回归](../../litellm/daswork_enterprise/tests/test_ledger.py) · [关闭态对照](../../litellm/daswork_enterprise/tests/test_native_responses_disabled.py)


2026-11-21，普通 Responses 流的首帧响应头改由原生 `create_response` 生成。产品提供筛选后的实际部署和价格字段，成功流按首帧刷新，首帧 JSON 错误保留初始响应头。125 项启用态定向回归通过，覆盖流回退的部署和费用头、首帧错误、配置钩子、缓存撤权、断连和单笔结算。关闭态候选和批准开源根各通过 3 项对照，覆盖两种断连配置下的鉴权及成功流，并核对默认的首帧错误响应头刷新。`make check-daswork` 通过，核心无新增类型诊断。完整原生 HTTP 接线、Java／Desktop 联验和第 7 节正式验收待完成。[产品首帧接线](../../litellm/daswork_enterprise/inference.py) · [关闭态对照](../../litellm/daswork_enterprise/tests/test_native_responses_disabled.py)

2026-11-21，原生 Proxy 与 DasWork Responses 共用供应商完成等待、断连监控和并发任务清理。130 项定向回归通过，覆盖配置钩子、并发槽回收、回退、缓存撤权和单笔结算。真实 PostgreSQL／Redis 的会话签发、撤权和费用纵切新增 SSE 对照，与 JSON 均验证撤权后零发送、成功请求只写入一笔费用且关联同一个调用 ID。关闭态候选与批准开源根各通过 3 项原生对照。`make check-daswork` 通过，核心无新增类型诊断。产品入口的前置处理仍待接入原生 HTTP 主链。[共用等待与清理](../../litellm/litellm/proxy/common_request_processing.py) · [会话与 Responses 纵切](../../litellm/daswork_enterprise/tests/test_ledger.py)

2026-11-21，两条 Responses 入口复用原生模型类型检查及配置回调调用和返回值处理。DasWork 保留会话校验、回调可改写字段、审计和预算预占。18 项启用态定向测试通过，覆盖缺失或错误模型、配置钩子改写和拒绝、会话撤权、JSON／SSE 与单笔费用。关闭态候选与批准开源根各通过 3 项原生对照，验证两种断连配置下鉴权成功后回调恰好运行一次、鉴权失败时无回调和上游发送。`make check-daswork` 通过，核心无新增类型诊断。下一批从 `/v1/responses` 普通流验证原生 HTTP 请求处理的接入，重点核对每次实际上游发送和缓存交付前的复核、限流和预占只发生一次，以及 JSON／SSE 由同一账务入口结算。[请求处理](../../litellm/litellm/proxy/common_request_processing.py) · [回调](../../litellm/litellm/proxy/utils.py) · [关闭态对照](../../litellm/daswork_enterprise/tests/test_native_responses_disabled.py)

Responses 两条产品入口已共用 LiteLLM 的 SSE 数据帧、结束帧和流中失败事件封装。产品提供当前请求的敏感值，由原生失败事件封装在输出前脱敏，候选移除了对已封装失败帧的解析和重建。含 PostgreSQL／Redis 的 158 项定向回归通过，覆盖正常流、发送前撤权、缓存回退撤权、断流及唯一结算。独立验证也通过了原生生成器的正常流和流中失败分支。[产品流接线](../../litellm/daswork_enterprise/inference.py) · [原生失败帧](../../litellm/litellm/proxy/common_utils/responses_stream_errors.py) · [定向回归](../../litellm/daswork_enterprise/tests/test_ledger.py)

2026-11-21，当前工作树的 PostgreSQL／Redis 开发回归全部 637 项通过，零跳过。首次完整回归的 7 项失败出现在未启用 AOF 的测试配置。按部署配置启用 AOF 后，包含这 7 项的 12 个预算与恢复用例定向通过，完整重跑通过。CI 已在 pytest 前启用测试 Redis 的 AOF，并在本地 Docker 验证同一命令。此次为源码挂载的开发回归，正式镜像验收按第 7 节执行。[CI 配置](../../litellm/.github/workflows/daswork.yml) · [部署配置](../../deployments/daswork/compose.yaml)

2026-11-21，`/responses` 和 `/v1/responses` 已使用同一个原生 HTTP 端点及正文解析和错误映射。产品应用在该端点注入会话策略，保留 Java 会话校验、解析失败审计和账本负责权。两个入口的解析失败用例核对实际端点、准入前退出及唯一审计。`/openai/v1/responses` 仅向原生 Proxy 开放。388 项启用态定向回归通过，覆盖真实 PostgreSQL／Redis 下的 Key 签发与撤权、配置回调、JSON／SSE 结算、计数、回退和缓存复核。关闭态候选与批准开源根各通过 7 项，覆盖三条原生别名在两种断连配置下的真实 Key、一次回调及原生 SSE。`make check-daswork` 通过，核心无新增类型诊断。[原生入口](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py) · [产品策略](../../litellm/daswork_enterprise/app.py) · [关闭态对照](../../litellm/daswork_enterprise/tests/test_native_responses_disabled.py)

2026-11-21，三条输入计数入口已共用原生端点和计数响应。产品应用在该端点注入会话准入与指定部署计数，在读取正文前校验会话，实际发送前再次复核会话和模型权限，沿用既有各别名的 Key 访问范围。成功计数回传供应商结果，撤权后无供应商发送，计数不触发预算预占或费用写入。24 项启用态定向回归通过，覆盖真实 PostgreSQL 鉴权审计、计数和创建入口，以及会话撤权。两条会话计数入口的反例在旧独立路由上均因端点断言失败，当前原生入口通过。逐块对照批准根确认原生供应商计数和本地回退逻辑一致。关闭态候选与批准开源根各通过 7 项同夹具对照，覆盖真实 Key、三条别名的原生计数和 SSE。`make check-daswork` 通过，核心无新增类型诊断。最终工作树快照的 PostgreSQL／Redis AOF 开发回归 641 项通过，零跳过。正式联验按第 7 节执行。[原生入口](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py) · [计数策略](../../litellm/daswork_enterprise/input_tokens.py) · [启用态回归](../../litellm/daswork_enterprise/tests/test_ledger.py) · [关闭态对照](../../litellm/daswork_enterprise/tests/test_native_responses_disabled.py)

2026-11-21，Responses JSON 和 SSE 复用原生响应 ID 签发函数。产品密钥仍由产品配置提供，读取 ID 时以 Java 会话的可信用户和团队校验归属。两种加密格式的历史 ID、原生新 ID 和产品新 ID 均可回读。30 项合批定向用例通过，覆盖跨用户和跨团队拒绝、回退路由亲和及输入计数。关闭态候选与批准开源根各通过 7 项同夹具对照，三条原生别名的创建帧和完成帧使用同一公开 ID，且可还原供应商路由 ID。`make check-daswork` 通过，核心无新增类型诊断。[签发接点](../../litellm/litellm/proxy/hooks/responses_id_security.py) · [互通验证](../../litellm/daswork_enterprise/tests/test_contracts.py) · [关闭态对照](../../litellm/daswork_enterprise/tests/test_native_responses_disabled.py)

2026-11-21，`/budget/new` 和 `/budget/info` 已用原生 `BudgetRepository` 创建和查询。产品适配保留 Master 鉴权、`1mo` 周期、明确的重置时间和 Java 回读字段。真实 PostgreSQL 中的同 ID 并发创建只成功一笔，重复 ID 返回既有 400，其他唯一约束失败仍返回 503。产品和原生查询均从同一行读回额度、周期及带毫秒的 UTC 重置时间。最终快照的 92 项产品合同测试通过，零跳过。`make check-daswork` 通过，核心无新增类型诊断。[原生仓储](../../litellm/litellm/repositories/budget_repository.py) · [产品适配](../../litellm/daswork_enterprise/subjects.py) · [实库对照](../../litellm/daswork_enterprise/tests/test_contracts.py)

2026-11-21，组织创建复用原生组织仓储，调额复用原生预算仓储。调额在短事务内锁定组织的预算关联，待并发改绑提交后使用当前预算 ID 写入。旧实现的实库反例返回了旧预算 ID，当前实现只更新改绑后的预算。产品查询在一条语句中联合读取组织、独立预算和上海当月消费，实库覆盖旧窗口归零、当月消费及调零后恢复。[产品存储接点](../../litellm/daswork_enterprise/storage.py) · [实库与改绑反例](../../litellm/daswork_enterprise/tests/test_contracts.py)

2026-11-21，组织创建、查询和调额共用原生路由定义。分别在注册时绑定原生动作和产品动作，使 FastAPI 继续使用各自的请求校验。原生路由沿用企业许可和 Key 鉴权，产品应用只挂载这三个组织管理动作并使用 Master 鉴权，维持产品响应合同。70 项 PostgreSQL／Redis AOF 定向回归通过。关闭态候选和批准开源根均通过原生组织许可拒绝及 Key 生命周期对照。三条原生组织入口的 OpenAPI 与批准开源基线逐字节相同，关闭态请求均返回 403，且存量组织与预算保持原值。`make check-daswork` 通过，核心无新增类型诊断。Java 端到端合同仍待在最终候选上复验。[原生路由](../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py) · [产品接线](../../litellm/daswork_enterprise/app.py) · [实库合同](../../litellm/daswork_enterprise/tests/test_contracts.py) · [关闭态对照](../../litellm/daswork_enterprise/tests/test_native_key_disabled.py)

2026-11-21，Tag 创建与调额分别复用原生 Tag 和预算仓储。调额等候 Tag 改绑提交后写入当前预算，未绑定预算时继续返回 404。修复前的并发反例清空旧预算并返回旧预算 ID。候选清空新预算，旧预算及同样使用它的另一部门保留原额度。查询继续用一条语句回读 Tag 与预算，保留 Java 读取的名称、周期和重置时间。组织、Tag、预算、Key 和成员的 98 项 PostgreSQL／Redis AOF 定向回归通过，`make check-daswork` 通过，核心无新增类型诊断。产品 HTTP 合同由 Master 路由负责，跨组织、缓存与正式候选复验仍待完成。[产品存储接点](../../litellm/daswork_enterprise/storage.py) · [Tag 回读](../../litellm/daswork_enterprise/subjects.py) · [并发实库合同](../../litellm/daswork_enterprise/tests/test_contracts.py)

2026-11-21，用户创建、调额与团队创建已复用原生仓储。用户调额在提交后沿用原生缓存失效，修复前实库反例仍读到旧额度。产品保留 Master 门禁、禁止自动 Key、未知用户 404，以及上海月度消费回读。团队创建保留组织外键和无预算默认值，调额及团队准入范围仍由现有产品规则管理。98 项 PostgreSQL／Redis AOF 定向回归通过，包含待结算记录回放、回执丢失和重放去重。独立诊断创建命令由 Java 在入口返回 410，其历史查询和清理按既有范围验证。[产品存储接点](../../litellm/daswork_enterprise/storage.py) · [实库合同](../../litellm/daswork_enterprise/tests/test_contracts.py) · [Java 路由范围](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/EnterpriseGateFilter.java)

2026-11-21，从第 285 轮冻结补丁恢复 Redis 指定预算键准入。恢复前两份运行文件与补丁基线的 Git blob 一致，恢复后与冻结结果一致。回归用例按对应差异块并入现有测试。Redis 共用原生命名空间和熔断，准入仍基于 PostgreSQL 的已结算消费与月度额度，费用提交方保持单一。107 项 PostgreSQL／Redis AOF 定向回归通过，`make check-daswork` 通过，批准开源基线无新增类型诊断。[冻结补丁](../../management/testing/results/litellm-parity-20261114/round-285/formal-audit/frozen-delta.patch) · [预算准入](../../litellm/daswork_enterprise/ledger.py) · [原生 Redis 接点](../../litellm/litellm/caching/redis_cache.py)

2026-11-21，工作树开发镜像 `sha256:fb4ec504e621fcab16ddc7f2b701c6e77fd602cffc808a388d9540a3027bf891` 与固定参考在独立的 PostgreSQL／Redis AOF 环境完成真实 Redis 断网配对。两侧的 HTTP 状态依次为 200、503、503、503、200，各两次实际发送、两笔费用合计 `0.052`，三次 503 均为零发送、零费用和零 token。首次夹具因缺少监控脚本未进入断网，补齐后重跑并独立复算通过。8 项定向实库回归另覆盖缓存撤权后的预占复核、并发结算后的同预算主体准入，以及原始 Redis 计数读取。本次结果归入开发验证，第 7 节仍要求在同一正式候选复验。[断网配对复算器](../../management/testing/results/litellm-parity-20261114/round-285/verification/verify_fault_pair.py)

2026-11-21，同一开发镜像通过真实 Java 登录及退出联验。原网关 Key 尚未清理且缓存仍有效时，`/responses` JSON 和 `/v1/responses` SSE 均返回 400，零上游发送、零费用和零 token。独立复算还核对两笔失败费用行的历史主体归属与四类日报增量。第 146 轮修复前的两条请求均返回 200，分别回放 15 token。[Java 复算器](../../management/testing/results/litellm-parity-20261114/round-276/formal/fixtures/verify-java-pair.py)

2026-11-21，同一开发镜像通过 Desktop 并发停止及冷重启联验。停止选中流后在 2427 ms 的采样查到预占已释放，后台流正常完成。两条原线程均可续聊，渲染进程重载和 Main 冷重启后的历史读取均无上游重放，冷重启后可显式续聊。旧执行链路写入为零。[产品联验](../../management/frontend/tests/e2e/desktop-native-session.spec.ts)

2026-11-21，`/spend/logs/v2` 的日期解析及拒绝文案恢复到批准开源基线，整个核心文件的 Git blob 一致。两个 Java 调用都使用 UTC 秒级时间。真实 PostgreSQL 合同验证了日界、费用列表与诊断精确查询的回读，以及启用态和关闭态的日期输入与 ISO 偏移格式拒绝。恢复前同一偏移输入返回 200，恢复后返回 400。23 项报告及预算定向回归和 82 项 Java 管理、费用日志与会话 Key 合同通过。最终 REP-05 配对须在正式候选复验。[实库合同](../../litellm/daswork_enterprise/tests/test_contracts.py)

2026-11-21，包含上述原生日期恢复的工作树通过全量 PostgreSQL／Redis AOF 开发回归，653 项通过、零跳过。静态检查通过，产品零类型错误，批准开源基线无新增核心类型诊断。31 个仍有差异的核心 Python 文件已核对并登记。该结果用于合批判断，第 7 节继续要求正式镜像全量配对和产品联验。[核心接线清单](litellm-enterprise-core-wiring-inventory.md)

2026-11-21，COST-06 的日期计价迁入 DasWork 产品层。UTC 或上海日期命中时，仅为本次计价投影原生整日窗口，费率计算继续使用 LiteLLM，模型共享配置保持原值。通用计价文件已恢复到批准开源基线的 Git blob。修复前两个原生时点错误应用日期优惠，均产生 `0.001204`，修复后原生为 `0.002408`，DasWork 仍为 `0.001204`。最终工作树的 38 项定向回归和 56 项 Java 模型管理与价格合同通过，覆盖 UTC／上海日界、每日及每周窗口、JSON／SSE 跨日结算、在途改价、搜索费用及关闭态 Key 生命周期。模型配置类型与写入验证继续按清单核对。[计价接线](../../litellm/daswork_enterprise/models.py) · [修复前后对照](../../litellm/daswork_enterprise/tests/test_contracts.py)

2026-11-21，COST-06 开发镜像 `sha256:b052aa8e7f84c97a964cadef09adc6616b9daf6299b25b9b88ba522113a0c553` 在独立 PostgreSQL／Redis AOF 环境完成网关联验。模型创建、更新及回读保留 UTC 和上海的日期配置。两种时区分别测试命中与未命中，每种情况调用 `/responses` JSON 和 `/v1/responses` SSE。8 次调用均返回 200，每次实际发送一次，分别按每笔 `0.013` 或 `0.026` 结算，合计 `0.156`。独立复算按调用 ID 核对 8 笔费用及 8 个唯一结算回执，并拒绝了篡改其中一笔费用的样本。镜像使用空上游企业许可，未安装上游企业包。固定参考配对与第 7 节正式复验仍待完成。[分时验证夹具](../../management/testing/results/litellm-parity-20261114/round-218/pricing-windows-worker-clock-verified/run-one.sh)

2026-11-21，隔离替换实验分别验证原配置类型、只恢复 `types/utils.py`、同时恢复 `types/utils.py` 和 `types/router.py`。三组均保留同一合法日期，覆盖部署 JSON 序列化、重建和 Router 价格回读。两份类型同时恢复后，`2026-02-30` 不再被拒绝。工作树已将日期字段收窄到托管模型的 `ModelInfo` 扩展，并将通用价格类型 `types/utils.py` 恢复到批准根的 Git blob `da1d99957a7411a33704a7c4103f5f2cb3df1b0a`。[核心接线清单](litellm-enterprise-core-wiring-inventory.md)

2026-11-21，COST-06 收窄前后的两个开发镜像均在独立 PostgreSQL／Redis AOF 环境通过真实网关对照。最新镜像 `sha256:38ca2f1c598946d3659fc674d21c785f5aa9af88ce517cd645b7f01230a1e629` 对创建、指定 ID 更新和兼容更新三条入口的 24 个非法样本均返回原有 422，独立复算核对了错误类型、字段路径和数据库中唯一原配置。通过 `/reload/model_cost_map` 重载后及网关进程冷重启后均回读同一上海日期。两条 Responses 入口在重载前、重载后和冷重启后共 6 次成功，各产生一次实际发送、一笔 `0.013` 的费用和一个唯一结算回执，合计 `0.078`。当前工作树另有 38 项实库定向回归通过，`make check-daswork` 通过且核心无新增类型诊断。托管模型校验继续按关闭态模型合同核对，固定参考配对及正式镜像复验仍由第 7 节验收。[托管配置类型](../../litellm/litellm/types/router.py) · [产品计价](../../litellm/daswork_enterprise/models.py)

2026-11-21，关闭态对照确认，旧候选在三条原生模型写入入口额外拒绝非法日期。日期字段和校验已移至 DasWork 的模型写入边界。三条写入复用原生鉴权、处理器、中间件和错误序列化。关闭态直接调用原生 ASGI 应用时，修复前返回 422，批准根和修复后均进入写入处理并返回夹具预设的无库错误。`types/router.py` 与批准根只剩独立的组织字段差异。[产品写入接线](../../litellm/daswork_enterprise/model_management.py) · [HTTP 合同](../../litellm/daswork_enterprise/tests/test_contracts.py)

2026-11-21，开发镜像 `sha256:ef4ea32c2ba466d61e3fc8f63706e6e69a12643af75eb02f8f043a1d2c1d1dc9` 在真实网关复现 24 个非法写入的 422 字段合同，以及原配置在重载和冷重启后的回读。六次 Responses 实际发送与六个唯一结算回执逐笔对应，合计 `0.078`。同一镜像的关闭态和批准开源根分别用独立 PostgreSQL／Redis AOF 启动原生网关。未知 Key 均返回 401。创建、指定 ID 更新、兼容更新、回读与删除的状态和价格配置一致，两库删除后均无模型残留。44 项定向回归、56 项 Java 模型管理和价格合同以及 `make check-daswork` 通过。关闭态组织越权隔离、固定参考配对及第 7 节同镜像正式复验继续开放。[产品网关接线](../../litellm/daswork_enterprise/app.py)

2026-11-21，`types/router.py` 已逐字节恢复至批准开源根的 Git blob `41a986837da2dd960cd347769f6bc966abfaa849`。DasWork 在模型写入边界校验组织归属，选路读取已登记部署的组织元数据。恢复前后的开发镜像分别通过 PostgreSQL／Redis AOF 网关对照。最新镜像 `sha256:9fad82fa7fbed23bc139204a80ba9661e6657abece256971748ada282c43de67` 在三条模型写入入口保留 24 个日期样本和 3 个组织类型样本的 422 合同。两组织持有各自签发的网关 Key，且团队模型列表均含同一别名。重载前后、冷启动后和组织转移后，两条 Responses 入口共拒绝 8 次跨组织调用，均无上游发送、费用、token 或结算回执。另有 8 次合法发送按实际组织和团队逐笔结算，8 个唯一回执合计 `0.104`，转移后原日期价格继续生效。96 项定向回归和 `make check-daswork` 通过。固定参考配对和第 7 节同镜像正式复验仍开放。[模型写入](../../litellm/daswork_enterprise/model_management.py) · [产品选路](../../litellm/daswork_enterprise/models.py) · [合同测试](../../litellm/daswork_enterprise/tests/test_contracts.py)

同一开发镜像关闭 DasWork 接入后，与批准开源根在独立 PostgreSQL／Redis AOF 环境比较三条原生模型写入。两侧均将对象类型的 `organization_id` 作为扩展元数据写入并原样回读，历史非法日期样本也按原生行为保留。未知 Key 均返回 401，两侧删除后模型残留均为零。该配对覆盖本批受影响的原生写入合同。

2026-11-21，`integrations/custom_logger.py` 已逐字节恢复到批准开源根的 Git blob `0579eb15baf5cdfe95357952147dcf76719305bc`。原生回调列表保留执行顺序，Proxy 配置加载器仅在显式配置成功注册新实例后记录来源。定向回归覆盖已有实例、重复实例、标量路径及加载失败，DasWork 继续按原生顺序筛选。在开发镜像 `sha256:ab231b057e1932c0137dd98bc8875b91d1989a95150be416db3b8fce47fbad73` 上，启用态、关闭态及批准开源根均使用合成上游和独立 PostgreSQL／Redis AOF 验证两条 Responses 入口。每侧各有两次按配置顺序改写后发送的成功调用、两次回调拒绝 422、两次未知 Key 拒绝 401。未知 Key 未触发回调，四次拒绝均未发送。启用态六个唯一回执与费用日志一一对应，拒绝费用及 token 均为零，成功合计 `0.026`。25 项定向测试及 `make check-daswork` 通过，核心无新增类型诊断。开发镜像之后补充的一处局部类型注解经复算与镜像源文件的运行字节码一致。配置重载、固定参考配对及第 7 节正式复验仍开放。[回调加载](../../litellm/litellm/proxy/common_utils/callback_utils.py) · [产品选取](../../litellm/daswork_enterprise/inference.py) · [注册边界测试](../../litellm/daswork_enterprise/tests/test_contracts.py)

2026-11-21，显式配置在同一进程替换回调时，上一版开发镜像会把随后由 SDK 注册的旧实例继续识别为配置回调。Proxy 现于原生注册成功后同步来源，移除已离开活动列表的实例，即使本次配置只加载普通函数。新开发镜像 `sha256:03ceb6012b8b9ed1b171ee61c2f7edc635ce9970ecb86d71fd75fb969d99be5a` 用真实 `ProxyConfig.load_config` 和请求回调执行器验证了六个步骤。加载失败保留原顺序，替换和追加后只按当前配置调用。关闭态的原生活动列表、执行顺序和改写结果与批准开源根一致。启用态在隔离 PostgreSQL／Redis AOF 网关复验两条 Responses HTTP 入口，两次成功发送合计 `0.026`，四次拒绝均零发送、零费用和零 token，六个回执一一对应。25 项定向回归及 `make check-daswork` 通过。该对照覆盖同进程显式配置应用，固定参考配对及第 7 节同镜像正式验收继续开放。[配置加载器](../../litellm/litellm/proxy/proxy_server.py) · [回调测试](../../litellm/daswork_enterprise/tests/test_contracts.py)

`/responses` 和 `/v1/responses` 的供应商调度已接到原生 `route_request`，复用共享 HTTP 连接池。产品传入可信团队和已授权的部署范围，限定本次请求使用授权时的 Router，并在实际发送前复核会话。含 PostgreSQL／Redis 的 247 项开发回归通过，覆盖正常及失败流、撤权后零发送和零费用、响应 ID 路由亲和、缓存回退和唯一结算。定稿后的 23 项定向复验通过。产品目前仍负责 HTTP 入口的会话验权、预占与结算编排，正式结果按第 7 节随最终镜像核对。[原生路由接点](../../litellm/litellm/proxy/route_llm_request.py) · [产品调度](../../litellm/daswork_enterprise/inference.py) · [定向回归](../../litellm/daswork_enterprise/tests/test_ledger.py)

2026-11-21，第 293 轮将会话 Key 更新允许的字段收回 DasWork 请求模型，将改绑的完整路由写入放入同一业务事务。LiteLLM 保留原生校验、配置策略、更新事件和缓存失效。只有调用方提供业务写入器并在事务内复核 Team 绑定时，才跳过原生预读阶段的 Team 变更检查。PostgreSQL 并发用例在预读后修改了原记录的路由和保留元数据，事务正确恢复两条 Responses 路由并保留最新保留字段。移除事务中的完整路由写入后，同一用例检出缺少 `/v1/responses`。开发镜像只读加载修改文件，22 项 PostgreSQL／Redis AOF 定向回归通过。关闭态与批准开源根在隔离 PostgreSQL 各通过同一组两项原生合同，覆盖 Key 生命周期、更新回读及许可拒绝。静态检查通过，开源核心零新增类型诊断。本批随最终候选复验。[第 293 轮证据](../../management/testing/results/litellm-parity-20261114/round-293/verification.txt)

**2026-11-19 调度记录（历史）**

1. **优先验证 Redis 指定额度键读权限**。接管正在运行的第 268 轮用例并保留已取得的结果。下一个 Docker 空档先运行第 271 轮真实 ACL 配对，覆盖 `/responses` 和 `/v1/responses`，核对正常组、受限及恢复读取时的公开准入和金额，以及每笔拒绝的零上游发送、零费用和零 token。Key 列表诊断、Desktop 停止补跑和其他同镜像补测各自排程。第 271 轮配对通过后再合批冻结，并用最终正式候选镜像复验。
2. **并行推进离线工作**。Docker 运行期间可同时做独立的源码分析、静态检查、夹具准备和原始证据复算。并行产物写入独立目录。工作区变更、候选冻结和最终证据汇总按各自依赖顺序执行。
3. **本机 Docker 继续串行，保留两槽试跑方案**。调整本机串行约定后，先在普通功能夹具中将全局容器为空的启动检查改为按本次测试项目核对。两组分别使用独立的网络、端口、PostgreSQL、Redis 和结果目录，清理仅处理各自拥有的资源。用两组低负载用例验证无启动冲突、结果可独立复算且资源清理完整，通过后再启用两槽。性能、真实故障恢复时序、TTL 及 Desktop 停止耗时继续独占。所有正式结果按第 7 节绑定同一最终镜像 ID。

接管时，保留第 268 轮实际在跑的 PostgreSQL 预算交换配对，撤下尚未启动夹具的四个旧等待器。该配对完成和清理后先运行第 271 轮，再恢复第 268 轮原补测父进程。第 270 轮、Desktop 停止、三个未启动用例和附着读超时补跑按各自实际退出码登记。第 271 轮移除 Desktop 标记依赖，原输入另行保存。[接管记录](../../management/testing/results/litellm-parity-20261114/round-271/dispatch-owner/schedule.txt) · [补跑驱动](../../management/testing/results/litellm-parity-20261114/round-268/resume-pending-after-acl.sh)

**2026-11-20 验证资源调度**。第 286 轮已用 Tag 日报和组织日报通过两槽试跑。普通低负载检查可按项目并行，启动与清理按容器、网络和卷的项目标签核对，端口仅在各自内部网络使用。整个并发批次继续由第 276 轮磁盘检测器监管，任何一组命中磁盘不足时停止全批，退出 86。性能、真实故障恢复、TTL 和 Desktop 停止耗时继续独占。[两槽试跑](../../management/testing/results/litellm-parity-20261114/round-286/report.md)

首次只运行覆盖所改行为的检查。修复发生在 fork 的独立实现环境，按该环境的审查后基线执行质量检查，再按原 subtree 流程导入。以下是**现有**命令，不是已经存在的完整配对验证器。

```sh
# 在含审查后独立根提交的 LiteLLM fork 工作目录中执行。
uv sync --frozen --extra proxy --extra extra_proxy --extra proxy-runtime
uv run --no-sync prisma generate --schema=./schema.prisma
make check-daswork
uv run --no-sync pytest -p no:rerunfailures daswork_enterprise/tests
```

真实存储测试要求 `DASWORK_TEST_DATABASE_URL`、`DASWORK_TEST_REDIS_URL` 和 `DASWORK_REPORTING_TEST_DSN` 指向本轮专用测试资源。测试协调 Redis 与部署一致启用 `appendonly yes`，结算恢复用 `WAITAOF` 核对费用已进入耐久队列。以[现有 CI](../../litellm/.github/workflows/daswork.yml)和测试源代码为实际环境要求。缺环境变量时部分测试会 skip，恢复与报表仍待验证。主仓 subtree 未必含检查脚本要求的独立根 Git 对象，此时在包含批准开源根的隔离 fork 执行检查。

最终配对 HTTP 驱动复用经来源审查的[现有合同验证入口](../../management/testing/native-source-contract/README.md)和[候选 Compose](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/testing/compose.native-clean-room.yml)。尚缺的场景在执行对应项时实现，命令和输出填入结果记录；本文件不虚构可执行的“全量一致性”脚本。

候选镜像、企业依赖核验、隔离空库 `./daswork up` 与 `./daswork smoke` 沿用原计划。协议或桌面宿主链如实际发生修改，再按仓库 AGENTS 补相应完整基线；纯 Python 修复不盲目重复无关 Desktop 测试，纯文档变更不运行应用测试。

### 6.1 已复现的待处理分支

接续顺序见[第 134 轮](#64-第-134-轮接续验证)：先验回调及限额接点和两条产品链，再核原生 Router 的失败样本、消费头、准入及日报；按以下项目补授权、输入、恢复和历史差异。

| 执行项 | 下一次验收依据 |
| --- | --- |
| INF-02、ACC-03、AUTH-04 | 第 84 轮合法 Desktop 关联字段和五个可信归属反例已复验。第 134 轮正式镜像通过实际 Electron、Codex app-server、Java TLS Hook 的普通、停止和命令工具续聊场景。继续核对工具参数输出时断连及其他合法客户端字段。 |
| INF-02、AUTH-06 | 第 88 轮同一凭据下，两企业可经原生发送同一模板引用，候选全部拒绝。第 135 轮在两条路径实测，两侧都能透传共享凭据下的文件 ID、向量库 ID、解释器容器和解释器附件。下一候选阻断无法验证归属的引用，保留内联值及普通函数工具。允许托管资源的条件仍是可信租户资源目录或能独立证明租户范围的上游凭据；补验模板版本、有权透传及结算、跨租户零发送。 |
| ROUTE-01、ROUTE-02、AUTH-05、COST-04 | 保留第 76、77、82、85、87 轮的发送顺序、错误和费用，以及每次发送前的授权复核。第八版隔离试接 85 项全过。第 138 轮正式镜像实库、真实 Java 重试撤权、流内限流和断连均已复验。第 141 轮开发镜像消除 `retry` 四个样本多记的主部署费用，第 142 轮正式镜像六组拓扑的实际发送、终态、逐笔费用及可信日报与固定原版相符。响应头、预算回读和其他故障分支继续跟踪。第 74 轮两侧超额备用费用及后续阻断一致。 |
| AUTH-07、KEY-01、KEY-04、OPS-08 | 第 142 轮在限流组件复验 Redis 断线、熔断和重连后的 TPM、并发及 RPM。第 143 轮复验 Key RPM 调高、调低以及同 Team 和独立 Team 隔离。第 144 轮补齐 Team RPM、TPM 管理写入。第 148 轮实库接续复跑已消除调高、省略字段和清空后的六处准入差异；独立配对确认下调后先到的热 Key 可用原限额发送一次，之后用当前限额，冷 Key 直接用当前限额。此许可仅适用于所测 Team 限额缓存窗口。所测 RPM 和 TPM 窗口真实到期后，两侧同 Team 原 Key 组重新准入。第 147 轮实库断线配对中，已开流的终态及成功费用一致；重连最初四次请求、失败费用及日报归属有差异，第 148 轮延时对照在约 78 秒后两侧独立 Key 均重新发送，原 Key 在 100 秒后仍被残留并发槽拒绝；参考侧独立 Key 的早期等待差异未消除。第 152 轮以第 151 轮正式候选和固定参考核对并发槽自然到期，原 Key 均恢复发送并结算一次。第 154 轮已配对断线中无预算准入及限流 503 账务。有预算且请求返回后才重连时，额外发送仍待对齐。用第 45、46 轮核对配置 Hook 无操作、拦截、异常、请求改写、执行次数与费用，再按原生 guardrail 的请求及响应阶段扩展。 |
| AUTH-05、ADM-10、ADM-11、KEY-04 | 第 142 轮正式镜像已配对成员空范围继承 Team、Team 空范围保留成员明确授权、异模型拒绝及 `blocked:true`。两边都空的存量组合按 §1.3 保留拒绝。继续核对跨组织、授权变更在途及其他存量组合。 |
| AUTH-01、AUTH-02、INF-01、AUTH-05、AUTH-08、COST-08、LED-01 | 保留第 113、114 轮模型校验、默认值和改绑复验，补 Hook 抛异常或改写时的限流、已有消费、跨组织授权和撤权交错。第 158 轮已对齐数字 `input: 12` 的两入口结果。第 159 轮对齐已测上游 HTTP 拒绝、TCP 拒绝连接、读超时及附属重试失败行的异常类别和诊断 Tags。第 161 轮正式镜像对齐空路由列表加缺 `input` 的已测准入顺序，并补齐计数入口的空列表和明确拒绝路由。公开错误体、空输入失败用量和费用仍开放。以第 111 轮夹具复测额度等号与 Hook 后预算提交。第 142 轮已配对首次使用及使用过的 Key 在到期前、等号和到期后表现；继续核对热缓存下的改绑、撤权与读回。[第 158 轮](#第-158-轮-数字-input-发送前错误) · [第 159 轮](#第-159-轮-responses-传输失败审计) |
| ADM-12、AUTH-08、KEY-06 | 用第 57 轮重放有效 Key、成员删除及重新加入。补充过期 Key、其他成员/Team、审计事务失败和与签发或改绑的交错，检查精确撤销与读回 |
| AUTH-03、ROUTE-02、LED-05、OPS-06 | 用第 63 轮重放二次校验拒绝和 TLS 响应边界，同时对照旧产品网关。第 137 轮正式镜像复现首个 503 后撤权仍多发一次。第 138 轮同版实测撤权后零额外发送，按关联号核对仅一笔原归属零费用记录，组织、Team、User 及三个可信 Tag 日报各增一次失败，原 Key 恢复。继续核对固定原版配对、上游前失败和在途取消的预算收尾。 |
| INF-05、LED-05 | 第 89、90、91 轮验证另一路保持、完成、停止探测等待 Redis 过期后的同额度准入。第 137 轮正式镜像的两条入口已按固定原版复验真实断连，覆盖上游只发创建事件、工具参数、文本与正常终态。逐笔费用和日报见 §7。继续核对断连后同额度准入及旧产品取消语义。第 235 轮已锁定真实读超时后只收到创建帧即断开的逐笔费用差异。第 242 轮取得两条入口的 ASGI 发送和断开顺序并在 12 组开发配对中修复。第 243 轮正式镜像复验收到创建帧后断开时不计费，读到失败帧、结束标记或 EOF 的六笔费用逐笔匹配。第 162 轮补齐两条入口 JSON／SSE 重试中固定 12 秒断连的发送与费用。首帧前 SSE 的再次准入为参考 422、候选 200，保留为未验收，不能将已有文本流的 30 秒合同直接外推为新验收例外。 |
| AUTH-03、INF-08、COST-08 | 第 73 轮覆盖计数正文未到齐时撤销。第 140 轮在第 138 轮正式镜像复现两条会话入口的凭据等待竞态。开发镜像修复后，禁用时均为 400 且零发送，恢复及 Master 均可用，未获路由授权仍零发送，费用和日报无新增。第 142 轮正式镜像已通过真实 Java 在同一在途阶段撤权、零发送及原 Key 恢复联验，两条入口的费用和日报均无变化。 |
| ROUTE-04、COST-06 | 第 216 轮正式镜像已配对复验两条 Responses 入口的在途改价、删除部署结算及删除后新请求的错误与零费用，每条入口七个样本。第 218 轮同镜像对齐 7 个小时、跨午夜和星期分时时点的 JSON 及 SSE 费用。继续核对精确等号、配置重载和故障边界。 |
| KEY-06、KEY-07、KEY-08、AUTH-08 | 以第 94、95 轮定位网关撤销提交与上游发送。候选已复跑真实 Java 安全撤销、部门换父级及模型授权的清空和恢复。补旧产品在同一预占阶段的撤销和普通变更。保留第 32、36 轮输入和审计回归，补缓存、数据库部分失败、历史及按指纹的重试读回 |
| LED-03、AUTH-07 | 用第 94 至 98 轮固定、扩大或缩短回调后的实际输入，核对首次发送、当月额度、回读及关联费用。第 98 轮以相同输入配对三种改绑及新旧叶零额度。空间恢复后用正式镜像复跑第 98 轮及已补的真实跨直属部门调岗用例。补预占持平和批等待期间变更，对照首批规格的超额及失效约束 |
| ROUTE-03、INF-04、INF-06、COST-05 | 第 83 轮已对齐无输出文本估量、结构化输入、上游失败事件和部分文本控制。补连接超时及请求取消，未分发分支须零上游和零费用。第 29 轮两种传输的首包计费作为回归 |
| ROUTE-04、ROUTE-05、OPS-03 | 模型启停闭环已在修复镜像通过，继续对照停用和未认证错误信封。第 231 轮正式镜像复验第 221 轮的斜杠凭据读改删、路由优先级、Master 鉴权与同前缀隐藏端点。第 236 轮已配对原生仍绑定凭据的删除和同名重建。Java 管理端保持 MIG-08 持续绑定保护，管理入口及页面端到端验收仍在 MIG-08。 |
| INF-08、KEY-05、AUTH-06 | 第 80、134 轮复核同主体、跨主体、输入项分页和公开错误。第 137 轮确认共用供应商账号且复用底层 ID 时，原版读回及两侧续接可跨用户看到上下文。候选读回保持 404。两条 POST 入口均保留远程续接要求，待供应商提供可验证的用户资源隔离后复验发布门禁。其余前缀、旧 ID、取消、删除和审计仍单独开放。 |
| LED-11、OPS-04 | 以第 33 轮复验坏记录、旧格式和大量积压。保留第 118 轮回切的内部 TLS 就绪、有效 Key 准入与按调用 ID 去重检查。第 145 轮补齐跨版本、两组织和两种 PostgreSQL 提交结果，见 §7。继续用最终部署入口验证坏记录、大量积压及更早版格式。 |
| REP-05、AUTH-01 | 已用第 62 轮归档重放 34 种日志查询。第 139 轮补齐直接上游 HTTP 失败的原始费用诊断标签，第 142 轮正式镜像与原版配对通过。第 172 轮正式复验两条入口、两种响应 ID 配置下的流内失败标签和原生异常字段。第 199 轮正式镜像复验 34 种费用日志查询，含错误消息筛选、`end_user`、`session_id` 的对照字段匹配。13 种鉴权中 12 种匹配，剩余规范 Master 与备用头并存的差异。第 206 轮在第 199 轮镜像对照签发、改绑、撤销与重新签发，六笔费用的可信别名、Team、指纹过滤与普通会话拒绝均匹配。第 209 轮正式镜像修复并复验 13 种鉴权和 34 种查询全部匹配。其他失败分支继续核对。[逐笔对照](../../management/testing/results/litellm-parity-20261114/round-206/report.md) · [第 209 轮对照](../../management/testing/results/litellm-parity-20261114/round-209/formal/jobs/spend-compare.ZJTHKq/comparison.json) |
| INF-02、INF-07、COST-08、LED-01、REP-05 | 保留第 124 轮请求体控制、TTL 到期与日志标识回归及第 125 轮 JSON 总费用和折扣加价回归。保留第 128 轮供应商 HTTP 错误头、单部署流失败账务与凭据过滤回归。继续对齐费用分项、开流时费用、Key 消费更新、原生日志 ID 与 Java 回读。保留第 126、127 轮共用 Redis 的进程重启、三套缓存配置、费用行冷键及标记、Redis 到 PostgreSQL 回放。第 145 轮实测带缓存字段的 Redis 强停恢复、两组织跨版本回切，并在开发镜像修复跨组织及同 Team 跨员工的响应缓存命中。回切第 144 轮会恢复旧共享缓存命中。第 146 轮两条入口已通过合成 TLS 拒绝和真实 Java 撤销后的热缓存实库对照，第 154、231 轮正式镜像已同版复验，第 231 轮两条入口均为 400、零发送、零费用和零 token。第 147 轮复现并修复流中回退到缓存的准入，修复已纳入第 149 轮及后续冻结源码实库回归。继续补失败和断连、顶层 `ttl`、其他指令、不安全命名空间、额度恰好耗尽及定价调整时的预占，见 §7。 |
| ROUTE-02、ROUTE-03、INF-04、INF-06、INF-07、COST-08 | 复用第 128 至 132 轮原版和候选证据。保留已测开流前 HTTP 错误和真实读超时的发送顺序、公开错误及费用回归。优先补流内限流、开流后读超时、客户端断连及冷却，按是否已发真实输出核对 SSE、发送顺序、用量、费用和预占释放。用真实 Java 检查重试发送前撤权。补激活预算窗口、附属费用开关，以及仍不同的供应商消息、Key 消费和成功费用分项头。 |
| INF-07 上游错误的 Cookie | 2026-11-17 确认保留上游 `Set-Cookie` 过滤。第 157 轮正式候选再次复现 8 个 `llm_provider-set-cookie` 差异，继续列为第 7 节未验收项。2026-11-18 复查本仓库议题、上游议题和关联 PR，均为 Open。该 PR 提议在显式关闭转发时过滤所有 `llm_provider-*` 头，包括 429 的 `llm_provider-retry-after`。上游有可用变更后，以固定参考版本重跑这 8 个错误样本及正常响应头和限流头对照。[第 157 轮证据](../../management/testing/results/litellm-parity-20261114/round-157/topology-pair/broad-comparison.json) · [本仓库 #11](https://github.com/Linnanli/dasWork/issues/11) · [上游 #51182](https://github.com/BerriAI/litellm/issues/51182) · [关联 PR #51190](https://github.com/BerriAI/litellm/pull/51190) |
| INF-07、LED-01、LED-02 | 第 139 轮用两种实际入账时序复现同一原版消费头相差一个浮点步长。第 142 轮按默认 TTL 复现同批与分批的差别，六次过期前 JSON 消费头相同。仍需确定公开头精度及缓存刷新行为。已激活的组织、User 和 Tag 月度预算准入和逐笔费用匹配。第 147 轮实库配对确认候选在响应返回时可读到窗口消费，参考镜像先写 Key，再批写组织；两条入口稳定值及组织月重置时间匹配。第 151 轮正式镜像已复验组织、User、Tag 的稳定回读与重置时间，组织和 User 的首次回读仍有批写时差。第 142 轮已通过上海月界期间 PostgreSQL 暂停、Redis AOF 恢复及重复回放，完整跨版本积压恢复单独跟踪。 |
| COST-08、REP-05、OPS-08 | 按第 121 轮失败样本分别对齐 SSE 错误消息、原始失败行的异常码与诊断标签，保留可信部门日报合同。继续核对 ID 长度、日志关闭、排序封顶和创建即断连，将成功、终态、实际 Java 诊断费用、Desktop、性能及回切纳入同版正式构建复验 |
| OPS-08、REP-07、LED-07 | 保留第 64 轮的已知来源回填和重复执行控制。对第 86 轮不能唯一判断的历史，取得匹配的备份或独立写入证明后才能验收原地切换。第 145 轮补验两个组织和待结算组合。继续核对更早版的 Key 消费和当前预算窗口。 |

### 6.2 2026-11-15 新会话交接

从本工作区继续。当前分支为 `codex/litellm-clean-room`，审查起点为 `d77de4fcabcab4ba3e8b02486402e75e904f4434`，现有改动保存在工作区。第 132 轮新增执行逻辑在企业包的 `inference.py`、`ledger.py`、`reporting_sql.py`，对应回归在 `tests/test_ledger.py`。第 132 轮候选是隔离覆盖镜像，最终 subtree 正式镜像验收尚待执行。[第 132 轮归档](../../management/testing/results/litellm-parity-20261114/round-132/summary.json) · [源码摘要](../../management/testing/results/litellm-parity-20261114/round-132/source.sha256)

#### 企业策略收回 `daswork_enterprise/`

相对审查起点，`litellm/litellm/` 有 21 个文件新增 770 行、删除 163 行。逐个核对 diff 和调用方，按下表的共享调用路径合并记录证据、处理决定和测试。拟保留的核心接点须说明所需信号、现有接口缺口和作用范围。复用已有原生回归，针对共享行为变化补必要用例，验证企业接点未启用时的行为。[原计划边界](litellm-enterprise-clean-room-implementation-plan.md#目标与交付边界) · [21 个文件和行数](../../management/testing/results/litellm-parity-20261114/round-132/core-files-numstat.tsv)

会话和部署授权、可信归属、企业预算与结算、面向项目的错误转换及脱敏策略，由 `litellm/daswork_enterprise/` 的现有模块和对应测试负责。优先复用现有 Router、客户端、Hook 和计价接口。确有缺口时，核心接点仅提供可选调用或传递实际发送、上传完成、流终态等事实，企业决策留在包内。

| 核心文件，路径相对 `litellm/litellm/` | 优先审查 |
| --- | --- |
| `_internal_context.py`、`llms/custom_httpx/http_handler.py`、`llms/custom_httpx/aiohttp_transport.py`、`llms/openai/common_utils.py`、`responses/streaming_iterator.py`、`utils.py` | 发送前检查、上传完成信号、流终态和日志观测、响应后护栏归属。优先复用现有客户端或回调接口，必要接点仅转交事件或已验证的数据，企业策略在包内执行。 |
| `router_api.py`、`router_python_core.py` | 企业包禁用原生重试和回退后自行调度。优先用下文的三组用例验证能否复用原生调度，保留每次实际发送前的授权、快照复核和部署归属。 |
| `integrations/custom_logger.py`、`proxy/common_utils/callback_utils.py`、`proxy/proxy_server.py`、`proxy/utils.py`、`proxy/hooks/parallel_request_limiter_v3.py` | 配置回调、护栏和 RPM／TPM／并发的计数职责。复用原生能力，企业包承担企业策略。验证未启用企业接点的回调顺序、Redis 错误路径和 token 计数。 |
| `llms/openai/responses/count_tokens/handler.py`、`llms/openai/responses/count_tokens/token_counter.py`、`proxy/management_endpoints/key_management_endpoints.py`、`proxy/management_helpers/utils.py`、`proxy/spend_tracking/spend_tracking_utils.py` | 逐项审查原生输入计数对象校验及日志、Key 删除遥测和告警、费用日志缓存键。先确认调用方与默认行为影响，把项目专属规则移到企业边界。保留敏感数据保护的验证。 |
| `litellm_core_utils/llm_cost_calc/tool_call_cost_tracking.py`、`proxy/response_api_endpoints/endpoints.py`、`proxy/spend_tracking/budget_reservation.py` | 工具费用、输入计数错误与预算估算的原生函数复用。优先用现有入口，逐个核实共享函数接口和原有调用语义。 |

#### 接手顺序与验证提效

1. **先补对照脚本的漏检。** 第 132 轮的 `verify.py` 实测接受空投影和改错的 HTTP 200 `Content-Type`。复用采集和对照逻辑时，在后续验证入口断言预期配对及样本齐全、应一致的响应头一致。合同例外按场景断言，日报预期由各场景提供。用上述两个反例证明检查会失败。第 132 轮原始工件及哈希作为历史证据保留。原版结果按[原计划的条件](litellm-enterprise-clean-room-implementation-plan.md#第一阶段-盘点依赖并采集原有行为)逐场景复用。参考镜像、该场景相关配置、输入、初始状态或故障条件改变，证据缺失或结果有争议时，只复跑受影响的原版场景。[第 132 轮对照脚本](../../management/testing/results/litellm-parity-20261114/round-132/verify.py)
2. **按调用路径收敛核心改动，先验证 Router 能否复用。** 用重试等待期间撤权、跨模型回退最终错误、开流后中断的终态和部分费用对照原生调度。逐组核对发送顺序、撤权后零额外发送、部署归属和账务。结果一致后才能移除企业包的重复调度，企业包继续负责授权与结算。若有未覆盖的行为，记录具体缺口，按受影响路径处理。[企业包调度入口](../../litellm/daswork_enterprise/inference.py#L2084) · [原生调度入口](../../litellm/litellm/router_python_core.py#L6902)
3. **候选可运行后尽早做两条产品冒烟。** 用现有用例验证真实 Java 撤权及权限恢复，以及 Desktop 流式聊天。预算边界、逐笔费用和账务恢复的组合使用真实存储的网关探针。两条产品冒烟的镜像、环境和用例与最终验收相同时，可在最终记录中引用同次结果。[原计划的产品联验范围](litellm-enterprise-clean-room-implementation-plan.md#第四阶段-补齐行为并用现有客户端联验)

后续按[逐项执行方法](#5-每项如何执行)对照受影响场景，使用[已复现的待处理分支](#61-已复现的待处理分支)推进，在同一最终正式镜像上完成[第 7 节完整验收](#7-收口标准与文档维护)。

本轮脱敏工件沿用本机验证目录，由 Git 忽略。同工作区交接时先检验 `round-132/sha256.txt`，归档包含合成探针投影、实库证明和复跑脚本。参考环境与实现环境继续按原计划隔离，独立实现方只接收审查过的公开行为规格和允许的代码材料。[证据及校验清单](../../management/testing/results/litellm-parity-20261114/round-132/sha256.txt)

### 6.3 第 133 轮核心改动复核

第 132 轮清单的 24 个归档文件通过 SHA-256 核验。按镜像、配置、输入及故障条件复用固定投影中的 196 个样本。为补日报重跑两个缺证据的原版超时场景，为补上游部署与续流输入重跑四个原版流内限流样本；最后仅为缺少具体 Tag 及窗口明细的四调用组和缺少组合日报的六组拓扑追加原版观测。两侧使用独立的数据库、Redis 和合成上游。新校验入口逐样本比较 HTTP、发送顺序、SSE 和逐笔费用，并要求按场景记录响应头合同例外及日报。空投影、HTTP 200 修改为 `text/plain`、两侧同删样本、删除候选组织日报、两侧同删指定响应头或费用行的反例均以退出码 1 失败。第 132 轮原脚本接受前两个反例。[校验入口](../../management/testing/native-source-contract/verify-paired-projection.py) · [原脚本反例](../../management/testing/results/litellm-parity-20261114/round-133/old-verifier-negative-results.json) · [空投影](../../management/testing/results/litellm-parity-20261114/round-133/negative-empty.txt) · [错 Content-Type](../../management/testing/results/litellm-parity-20261114/round-133/negative-content-type.txt)

逐文件评估以第 6.2 节归档的 21 项为准。下表记录现有接点及待取得的证据。

| 调用路径与核心文件 | 接点与处理决定 | 验证边界 |
| --- | --- | --- |
| 物理发送与开流，`_internal_context.py`、`llms/custom_httpx/http_handler.py`、`llms/custom_httpx/aiohttp_transport.py`、`llms/openai/common_utils.py` | HTTPX 请求 Hook 覆盖已缓存的客户端、重定向和内部发送，企业回调负责实际发送前的凭据检查。HTTPX trace、aiohttp UploadTracker 提供已上传且正在等待响应头的事实。第 133 轮将上传观测限定在企业回调启用的 Responses 请求。OpenAI 客户端需同一发送 Hook，因其可绕开通用 AsyncHTTPHandler。 | 开流前 HTTPX／aiohttp、连接后读超时、重定向和重新建连分别核对。无企业回调时复核原生请求。 |
| 流终态与后置护栏，`responses/streaming_iterator.py`、`utils.py` | 终态观察提供原生响应及计量字段，错误观察提供响应身份。SDK 的后置护栏仅在同一 Responses 调用由企业包接管时延期，以便在护栏拒绝前捕获已产生的费用。保留本地日志仅分类的处理。 | 同时核对有输出断流、无输出 EOF、护栏拒绝和未启用企业接点的原生回调。 |
| 部署选择与重试，`router_api.py`、`router_python_core.py` | 现有原生选择接点只接收允许的部署 ID 和 registry 版本，回传实际准备发送的部署。企业包拥有范围、发送前准入和账务决策。隔离试接以同一组授权部署直接启用原生重试及回退。 | 现有调度六项均过。首版试接在等待期间撤权后仅有已发出的主部署请求，有输出的断流保留终态及部分费。跨模型失败缺用量或附属费用，另有一组在旧流关闭前尝试备用。增加失败观察和原流关闭的第二版试接中，85 项有 23 项失败，包括额外发送、回退错误归属和读超时的附属费用。当前保留企业调度及每次实际发送的授权和部署检查。[首版试接](../../management/testing/results/litellm-parity-20261114/round-133/router-native-tests.txt) · [第二版试接](../../management/testing/results/litellm-parity-20261114/round-133/router-observer-tests.txt) |
| 回调来源与护栏，`integrations/custom_logger.py`、`proxy/common_utils/callback_utils.py`、`proxy/proxy_server.py`、`proxy/utils.py` | 通用日志类已恢复批准开源根。原生注册列表提供实例及执行顺序，由 Proxy 配置加载器记录显式 callbacks 成功注册的实例来源。DasWork 复用 ProxyLogging 的 hook 返回值与护栏处理，负责会话上下文、可编辑字段及可信归属。 | 覆盖原生加载的配置、非配置回调、重复或失败注册、改写与拒绝。同进程显式配置替换、失败和追加已对照原生顺序，第 7 节同镜像复验继续开放。 |
| RPM、TPM、并发，`proxy/hooks/parallel_request_limiter_v3.py` | 原生 Lua 与限额估算负责 Redis 操作。企业包选择要求真实 Redis 的操作、租约和结算时点。尚需收敛按 Key、Team、User 的结算接点及 Redis 失败参数传递。 | 合并检查实际 token、Redis 错误、窗口滚动、Key／Team 隔离，保留原生默认故障处理的验证。 |
| 输入计数与错误，`llms/openai/responses/count_tokens/handler.py`、`llms/openai/responses/count_tokens/token_counter.py`、`proxy/response_api_endpoints/endpoints.py` | 企业包复用原生凭据解析、计数 API 和公开错误信封，拥有输入资源授权、二次准入及审计。共享传输处理器恢复原有 JSON 返回行为，调用方继续用原生对象解析处理计数结果，日志保留脱敏分类。 | 供应商返回 HTTP 200 且 JSON 主体为数组时，企业入口返回脱敏 500，原生传输入口保留解码结果。正文未到齐与凭据解析期间撤权仍需在最终镜像复验。 |
| Key 删除，`proxy/management_endpoints/key_management_endpoints.py`、`proxy/management_helpers/utils.py` | 企业应用走原生删除入口。当前原生包装只保留 span，告警报告 Key 和别名数量。删除流程内已有缓存清理和异步事件。保留凭据脱敏，核对默认遥测以及事件半失败。 | 复验原生删除、未知 Key、并发失效，以及真实 Java 权限撤销、恢复。 |
| 预估与费用，`proxy/spend_tracking/budget_reservation.py`、`litellm_core_utils/llm_cost_calc/tool_call_cost_tracking.py`、`proxy/spend_tracking/spend_tracking_utils.py` | 预算估算复用原生函数并传入已授权部署价格。Web Search 已完成的工具筛选移回企业包，核心只对传入的用量和价格计价。企业费用日志直接用现有缓存接口，核心费用日志恢复原有预设键分支。 | 覆盖同部署与备用部署费率、未完成工具、缓存键、费用记录和额度恢复。 |

正式构建的首个检查镜像为 `sha256:d7d1f6c7181c319c349ab19d5d6ee6ac2938c084e49bc4a8c9f3317163f3e3cf`，源码提交为 `2315a047e52dea41bd7cfdf1e88491195e3bd26e`，subtree 为 `d601ee7bd15b1726f55690d687d485343525fa21`。下表对应这个镜像。输入计数与重连修订完成 99 项定向实库测试，另经正式入口构建为 `sha256:433a63d1c10d65b01c5770ffe7ea9f7a564e37807cd19a4024a3d2bc95c53cad`，源码提交为 `8f11d4304fd6f5f843767657395682b2fe318496`，subtree 为 `a280972746a6ab61042b80a8543867559375a05c`。该镜像的产品和配对复验单独登记。[首个镜像来源](../../management/testing/results/litellm-parity-20261114/round-133/formal-build-source.txt) · [修订镜像来源](../../management/testing/results/litellm-parity-20261114/round-133/revision-source.txt) · [实库定向测试](../../management/testing/results/litellm-parity-20261114/round-133/revision-targeted-tests.txt) · [真实存储摘要](../../management/testing/results/litellm-parity-20261114/round-133/gateway-summary.json)

| 范围 | 已通过 | 仍有差异或缺证据 |
| --- | --- | --- |
| ACC-03、AUTH-03、AUTH-05、KEY-06 | 同一检查镜像跑通实际 Java TLS Hook、Electron、Codex app-server 流式聊天、登出撤 Key，以及部门树与历史权限、在途模型撤权、新 Key 受阻和原会话恢复。调岗后在途费用仍记到原 Team，新请求使用目标 Team。管理前端使用当前工作区源码构建，最初的旧前端构建因日志范围校验失败。 | 最终镜像需重跑。工具续聊及其余取消故障待补。[联验输出](../../management/testing/results/litellm-parity-20261114/round-133/product-WRITER_TREE_HISTORY-current-web/replay.log) |
| ROUTE-02、ROUTE-03、COST-04、INF-07 | 两种传输各 24 个开流前超时样本、四个重试计数样本，均配对状态、真实发送顺序、部署和逐笔账务。每侧共 80 条关联费用，其中 28 条附属尝试费用。四调用组织日报对齐，8 笔原始日志含 4 笔附属尝试，金额 0.269、输入 113 token，日报 4 次请求、2 次成功、2 次失败。 | 成功费用分项、模型及版本等头仍缺。四调用诊断 Tag、Team、User 日报及预算窗口仍有差异。其余六个拓扑组和历史默认超时组缺组合日报。正式镜像严格检查仍失败。[三组配对](../../management/testing/results/litellm-parity-20261114/round-133/gateway-summary.json) |
| INF-04、INF-06、ROUTE-03、COST-05 | 两条 Responses 路径的显式超时与双部署失败样本保留历史对照。实套接字首次连接失败后重连的回归在修复前漏记正文已上传，修复后企业观测与原生关闭接点两组均通过。 | 流内限流的四个样本，原版发送两次并结算 0.088，检查镜像只发送一次并结算 0.026。有输出时原版终态前还宣布备用流。原夹具仅统计发送次数，逐次部署和备用请求内容需要补采。[流故障配对](../../management/testing/results/litellm-parity-20261114/round-133/gateway-edges-comparison.json) · [重连反例](../../management/testing/results/litellm-parity-20261114/round-133/reconnect-before.txt) · [修复后](../../management/testing/results/litellm-parity-20261114/round-133/reconnect-after.txt) |
| LED-03、AUTH-07 | 第 98 轮夹具复跑 23 个预算观察，21 个候选成功样本各发送一次并各记 0.026，另两次额度拒绝无上游发送。第 111 轮无配置 Hook 的 26 个样本对齐 HTTP 状态、实际发送次数和逐笔归属费用。 | 第 98 轮原叶降为零的在途请求有一处历史差异。第 111 轮带 Hook 的三个输入修复分支在两条路径上有六组差异。以上七组原版均返回 200 并发送，候选返回 422 且无上游发送。配置 Hook 调用次数缺本次同口径采集。[改绑与预算](../../management/testing/results/litellm-parity-20261114/round-133/gateway-budget-98-comparison.json) · [Hook 配对](../../management/testing/results/litellm-parity-20261114/round-133/gateway-budget-111-hook-comparison.json) |
| LED-05、OPS-08 | 暂停 PostgreSQL、强停网关和 Redis 后，AOF 恢复原记录；新版仅补写一笔 0.026、23 token 的费用。重新放入同一记录后，费用、日报、预算及回执保持一致。积压时旧镜像就绪为 503，排空后就绪为 200，原 Key 成功增加第二笔费用。 | 证据覆盖一组写入格式及旧版本。其他存量版本、跨组织及带缓存字段的回切待补。[恢复摘要](../../management/testing/results/litellm-parity-20261114/round-133/gateway-summary.json) |

#### 修订镜像 `433a63d1` 的同版复验

| 范围 | 已核验结果 | 差异和证据缺口 |
| --- | --- | --- |
| ACC-03、AUTH-03、AUTH-05、KEY-06 | 现有 `NORMAL` 和 `WRITER_TREE_HISTORY` 两用例通过，均核对镜像来源并使用实际 Java TLS Hook、Electron、Codex app-server 和合成供应商。通过在途撤权后的新 Key 拒绝、恢复后继续原线程、调岗前后原 Team 和目标 Team 费用归属、登出后原 Key 零新增发送。 | 尚缺工具续聊等其余正式联验。[普通流式联验](../../management/testing/results/litellm-parity-20261114/round-133/revision-product-NORMAL/replay.log) · [Java 撤权与恢复](../../management/testing/results/litellm-parity-20261114/round-133/revision-product-WRITER_TREE_HISTORY/replay.log) |
| ROUTE-02、ROUTE-03、COST-04、INF-07、REP-03 | 默认传输、显式 HTTPX 和四调用计数共 52 个样本，配对 HTTP 状态、真实发送顺序、SSE、用量和每侧 80 条关联费用，包含 28 笔附属尝试。两组超时通过组织日报核对，各 24 次请求、12 次成功、12 次失败，合计 1.384，512 输入与 96 输出 token。 | 两组原版各有五条 Tag 日报，候选各有三个可信 Tag；原版有 Team 和 User 日报，候选为空。计数组的三个日报及三个预算范围有差异。三组仍缺成功成本分项、部署、版本及 Key 消费等头，严格校验失败。其余六个拓扑组缺组合日报。[默认传输](../../management/testing/results/litellm-parity-20261114/round-133/revision-gateway-timeout-verification.json) · [HTTPX](../../management/testing/results/litellm-parity-20261114/round-133/revision-gateway-httpx-verification.json) · [四调用](../../management/testing/results/litellm-parity-20261114/round-133/revision-gateway-counters-verification.json) |
| ROUTE-03、INF-04、INF-06、COST-05 | 两条入口分别采集无输出、已输出文本的流内限流。原版均先发主部署，再发备用。无输出时重用原始输入。有输出时发送原输入、已输出文本和原生续流指令，输出上限由 64 减至 58。成对记录了实际请求路径、事件和逐笔 SQL。 | 原版四组各有一笔记在主部署的 0.088，其中两次实际用量为 20 输入、16 输出 token，按各自部署费率计算为 0.026 加 0.062。候选没有备用发送，各只记主部署 0.026，10 输入、8 输出 token。有已输出文本的场景还缺备用 `response.created` 事件。开流后读超时、工具参数中断和客户端断开需分别复验。[流内限流发送及结算](../../management/testing/results/litellm-parity-20261114/round-133/revision-stream-edge-comparison.json) |
| LED-03、AUTH-07 | 同版复跑第 98 轮的 23 个预算观察，22 项的 HTTP 与实际发送数一致。21 个成功各关联一笔 0.026，输入 20、输出 3 token。第 111 轮无 Hook 的 26 项状态、发送及逐笔费用一致。 | 原叶降为零期间的一个在途请求和第 111 轮 Hook 修复正文的六个样本仍有差异。候选沿用原入场归属与预计超额拒绝，有证据的差异保留在验收记录。Hook 执行次数还缺本次采集。[改绑与预算](../../management/testing/results/litellm-parity-20261114/round-133/revision-gateway-budget-98-comparison.json) · [Hook 配对](../../management/testing/results/litellm-parity-20261114/round-133/revision-gateway-budget-111-hook-comparison.json) |
| LED-05、LED-11、OPS-04 | 暂停真实 PostgreSQL 后强停网关和 Redis，AOF 恢复同一记录。仅补记一笔 0.026、23 token。重复送入原记录后逐笔费用、日报、预算和回执完全相同。旧镜像在积压时就绪为 503，排空后为 200，原 Key 成功增加第二笔费用。 | 单组旧版本和写入格式已测。带缓存字段、坏记录、大量积压及其他存量版本的回切仍缺同版配对证据。[预算与恢复摘要](../../management/testing/results/litellm-parity-20261114/round-133/revision-gateway-summary.json) |

#### 成功响应头修订镜像 `588d9f2c`

正式构建镜像为 `sha256:588d9f2c08d8eaafc09cc213f593a67dd797bebc1ebee18e5e101a09756a891a`，冻结提交为 `d03daaadd91190f0ac5e989126ef4fd6aae91824`，subtree 为 `24500f9f8f75b29bf787ecc19cf2d45b805bc59d`。企业包复用原生响应头构造，向所测成功 JSON 和 SSE 补充实际部署 ID、模型、运行版本及基于请求绑定的 Key 消费。默认传输的隔离试验中，四个头在 12 个成功样本上与原版相符。最终复验继续单独检查多调用的 Key 消费和费用分项。重连在现有请求发送前保留上传观测，并维持原生单连接方法签名。企业包静态检查通过，核心改动相对批准基线无新增错误。[构建来源](../../management/testing/results/litellm-parity-20261114/round-133/release-source.txt) · [企业包静态检查](../../management/testing/results/litellm-parity-20261114/round-133/release-static.log) · [核心类型差异](../../management/testing/results/litellm-parity-20261114/round-133/release-core-gate.log)

| 范围 | 已核验结果 | 差异和证据缺口 |
| --- | --- | --- |
| ACC-03、AUTH-03、AUTH-05、KEY-06 | 同一正式镜像先跑通过 `NORMAL` 和 `WRITER_TREE_HISTORY`。使用真实 Java TLS Hook、Electron、Codex app-server 和合成供应商，验证流式聊天、在途撤权、新 Key 受阻、恢复原线程、在途费用原 Team 归属、新请求目标 Team 归属，以及退出后原 Key 不再产生上游请求。 | 工具续聊与组合故障仍需同版验证。[普通流式联验](../../management/testing/results/litellm-parity-20261114/round-133/release/revision-product-NORMAL/replay.log) · [Java 撤权与恢复](../../management/testing/results/litellm-parity-20261114/round-133/release/revision-product-WRITER_TREE_HISTORY/replay.log) |
| ROUTE-02、ROUTE-03、COST-04、INF-07、REP-03 | 默认传输、显式 HTTPX 和重试计数三组的 52 个样本，对齐 HTTP、实际发送、SSE、用量和每侧 80 笔费用，其中 28 笔附属尝试费用，均关联到请求。26 个成功样本的部署 ID、模型、版本和 Key 消费响应头与原版一致。两组超时各 24 次请求，组织日报各 12 次成功、12 次失败，合计 1.384。 | 三组仍缺成功费用分项头，Team 和 User 日报未写，诊断 Tag 日报与可信部门日报的边界见 §1.3。计数组预算窗口只在候选采集。累积 Key 消费还需按同一 Key 连续调用核验。[实库摘要](../../management/testing/results/litellm-parity-20261114/round-133/release/revision-gateway-summary.json) |
| ROUTE-03、INF-04、INF-06、COST-05 | 两条入口、四个流内限流样本在正式镜像复现。 | 原版每组先发主部署再发备用，原部署记 0.088。候选只发主部署并记 0.026，有输出的两组也缺备用流的 `response.created`。[流内限流配对](../../management/testing/results/litellm-parity-20261114/round-133/release/revision-stream-edge-comparison.json) |
| ROUTE-03、INF-04、INF-06、COST-05 | 补采此前缺证据的开流后真实套接字读超时，两条入口分别覆盖只收到生命周期事件和已发文本。两侧均只向主部署发送一次，以 `response.failed` 终止并记错误 408。文本已发的两组逐笔各 0.025、0.026，主部署和 token 均一致。 | 只收到生命周期事件的两组，原版记 13、14 个输入 token 和 0.013、0.014。正式镜像两组均记零。HTTPX 与 aiohttp 的回归在修复前复现漏记费用。[读超时配对](../../management/testing/results/litellm-parity-20261114/round-133/release/wire-timeout-comparison.json) · [修复前回归](../../management/testing/results/litellm-parity-20261114/round-133/release/post-open-timeout-baseline.log) |
| LED-03、AUTH-07 | 改绑复验 23 个观察中有 22 项状态及上游次数相同，候选 21 次成功各记一笔 0.026。无 Hook 的 26 项状态、发送和逐笔费用一致。 | 原叶降为零后的在途请求及 Hook 修复输入的六个样本仍有差异，候选拒绝预计超额请求且没有上游发送。配置 Hook 执行次数缺成对记录。[改绑预算](../../management/testing/results/litellm-parity-20261114/round-133/release/revision-gateway-budget-98-comparison.json) · [Hook 配对](../../management/testing/results/litellm-parity-20261114/round-133/release/revision-gateway-budget-111-hook-comparison.json) |
| LED-05、LED-11、OPS-04 | 暂停真实 PostgreSQL 并强停网关和 Redis 后，AOF 恢复原记录，账本仅回放一笔 0.026 和 23 token。重复提交时费用、预算、日报和回执保持不变。回切旧版积压时就绪 503，排空后就绪 200，原 Key 再添一笔费用。 | 仍需验证其他存量格式、带缓存字段的恢复、跨组织和大量积压。[恢复摘要](../../management/testing/results/litellm-parity-20261114/round-133/release/revision-gateway-summary.json) |

#### 开流后读超时修订镜像 `8aa4fb29`

正式构建镜像为 `sha256:8aa4fb29e30fae1131a0361475007af6ae48a1f09fbf859ab625af9d8ed776e3`，冻结提交为 `361155592342dadaeaf927d2d4a30efcbe5c95e8`。同时记录 HTTPX 和 aiohttp 的故障回归。企业包仅在已收到 SSE 响应且底层读超时可证实时计入已发输入，已有供应商用量优先。成功 JSON 复用原生费用分项格式化，并用统一结算的金额核验。[构建来源](../../management/testing/results/litellm-parity-20261114/round-133/follow-up/revision-source.txt) · [定向回归](../../management/testing/results/litellm-parity-20261114/round-133/release/post-open-timeout-after.log)

| 范围 | 同版已核验 | 同版差异或证据缺口 |
| --- | --- | --- |
| ACC-03、AUTH-03、AUTH-05、LED-05 | `NORMAL`、`WRITER_TREE_HISTORY`、`BUDGET_CANCELLATION` 通过。使用真实 Java TLS Hook、Desktop、Codex app-server 和合成供应商，覆盖退出后零发送、撤权、恢复原线程及改绑前后归属。并发场景只停止所选流并释放其预占，两条原线程均能续聊；渲染进程重载和 Main 冷重启后读取历史产生零重放。 | 上一镜像 `588d9f2c` 的后台原线程续聊断言失败，当前同一用例通过。其他工具续聊与故障组合仍需查验。[普通流式联验](../../management/testing/results/litellm-parity-20261114/round-133/follow-up/revision-product-NORMAL/replay.log) · [撤权恢复](../../management/testing/results/litellm-parity-20261114/round-133/follow-up/revision-product-WRITER_TREE_HISTORY/replay.log) · [并发停止与续聊](../../management/testing/results/litellm-parity-20261114/round-133/follow-up/revision-product-BUDGET_CANCELLATION/replay.log) |
| REP-06、AUTH-01 | 真实 Java CSV 导出通过空结果、10,000 行字节一致、10,001 行拒绝、超 4 MiB 拒绝，以及导出 SQL 阻塞期间撤权和组织范围变化的检查。 | 初次使用旧启动参数的执行在应用部署前退出。补齐产品测试要求的运行模式后同镜像通过。[CSV 联验](../../management/testing/results/litellm-parity-20261114/round-133/follow-up/product-csv-rerun/replay.log) |
| ROUTE-03、INF-04、INF-06、COST-05 | 四个真实套接字读超时样本复用同条件原版证据。两条入口均只向主部署发送一次，公开终态为 `response.failed`，费用行错误码为 408。无输出费用 0.013、0.014，有输出费用 0.025、0.026，已核对 token、部署及逐笔费用。 | 流内限流的四样本仍缺备用发送和对应费用。开流后读超时的投影核验了 Content-Type、发送、事件、用量和费用。其他响应头需单独核验。[真实读超时配对](../../management/testing/results/litellm-parity-20261114/round-133/follow-up/wire-timeout.log) · [流内限流](../../management/testing/results/litellm-parity-20261114/round-133/follow-up/revision-stream-edge-comparison.json) |
| ROUTE-02、COST-04、INF-07、REP-03 | 三组对照的 52 个样本保留两侧各 80 笔逐笔费用且全部关联到请求。所有纳入对照的成功 JSON 样本七个费用分项头匹配原版。 | 三组严格校验仍失败。成功 SSE 的费用分项头、Team 与 User 日报、可信 Tag 口径及预算窗口证据仍有差异或缺口。[默认传输](../../management/testing/results/litellm-parity-20261114/round-133/follow-up/audit-timeout.log) · [HTTPX](../../management/testing/results/litellm-parity-20261114/round-133/follow-up/audit-httpx.log) · [重试计数](../../management/testing/results/litellm-parity-20261114/round-133/follow-up/audit-counters.log) |
| LED-03、AUTH-07、LED-11、OPS-04 | 无 Hook 的 26 项状态、发送和逐笔费用一致。实际暂停 PostgreSQL、强停网关和 Redis 后，恢复一笔 0.026、23 token。重复回放的预算与日报一致，回切旧镜像前后的就绪状态分别为 503 和 200。 | 改绑预算及 Hook 修复输入仍有差异。其他存量格式、带缓存字段恢复及大量积压缺证据。[预算和恢复摘要](../../management/testing/results/litellm-parity-20261114/round-133/follow-up/revision-gateway-summary.json) |

#### 流内限流和 Team、User 日报定向修复

企业包通过原生流错误异常链、续流请求构造、已发文本接缝处理和终态用量格式化来恢复流内限流。重入现有部署选择时，每次实际发送仍核对 Java 会话及部署范围。下一跳启动前关闭前一流；已开始工具调用或受输出格式约束时保留错误。费用按每个实际部署和原始供应商用量独立计价，整条流按原部署归属写入一笔，并复用同一结算回执。原生 Router 整体替换的失败项仍在，保留现有企业调度。

Team、User 日报复用原生表，从同一笔结算信任快照取得归属，与组织和 Tag 日报共享现有事务和回执去重。复放测试在旧写入逻辑查到空日报，修复后验证数据库异常发生于提交前或提交后均只增加一次，两个日报拒绝写入时回滚预算及费用。实库回归 483 项通过，后续类型修订通过严格 lint 和零新增类型诊断。正式镜像采用新冻结提交，配对和产品结果另记。[日报修复前](../../management/testing/results/litellm-parity-20261114/round-133/release/daily-scope-baseline.log) · [实库回归](../../management/testing/results/litellm-parity-20261114/round-133/release/current-tests.log) · [最终类型检查](../../management/testing/results/litellm-parity-20261114/round-133/release/settlement-type.log) · [冻结来源](../../management/testing/results/litellm-parity-20261114/round-133/release/settlement-release-source.txt)

正式镜像 `sha256:4cb2e2e6604876919aee503ae8f190dbc9aa3b8ae17b0d796d954959e73134b8` 来自冻结提交 `839a8340288ce7dedf112e645de0849326827836`。同镜像的普通 Desktop 流式聊天、真实 Java 撤权及恢复、并发停止后两条原线程分别续聊均通过。两条入口的四个流内限流样本，每个请求实际发送两次，仍按主部署及原归属落一笔 `0.088`，各含 20 个输入和 16 个输出 token。上游输入、SSE 终态和逐笔费用匹配，SSE 开流头仍有差异。此前四个真套接字超时样本继续匹配。[普通流式联验](../../management/testing/results/litellm-parity-20261114/round-133/settlement/revision-product-NORMAL/replay.log) · [撤权恢复](../../management/testing/results/litellm-parity-20261114/round-133/settlement/revision-product-WRITER_TREE_HISTORY/replay.log) · [并发停止](../../management/testing/results/litellm-parity-20261114/round-133/settlement/revision-product-BUDGET_CANCELLATION/replay.log) · [流内限流](../../management/testing/results/litellm-parity-20261114/round-133/settlement/revision-stream-edge-comparison.json) · [真实读超时](../../management/testing/results/litellm-parity-20261114/round-133/settlement/wire-timeout.log)

两组超时日报的组织、Team、User 各记录 24 次、`1.384`，成功和失败各 12 次；四调用组 Team、User 也匹配原版。诊断 Tag 留在原始审计，企业日报只使用可信部门 Tags。候选预算窗口已采集，四调用原版窗口缺同口径记录。预算复验的无 Hook 26 项一致。带 Hook 的 26 项中有六项原版允许发送，候选预算拒绝且零发送。两条路径的 `null-repair-above` 两侧各执行 Hook 一次。另四项零额度分支，原版各执行一次，候选在 Hook 前拒绝。第 98 轮旧叶零额度的在途分支仍有一处差异。[实库摘要](../../management/testing/results/litellm-parity-20261114/round-133/settlement/revision-gateway-summary.json) · [按调用标记核验 Hook 次数](../../management/testing/results/litellm-parity-20261114/round-133/settlement/budget-hook-invocations.json) · [默认日报](../../management/testing/results/litellm-parity-20261114/round-133/settlement/revision-gateway-timeout-daily-comparison.json) · [HTTPX 日报](../../management/testing/results/litellm-parity-20261114/round-133/settlement/revision-gateway-httpx-daily-comparison.json)

#### SSE 费用头与关闭 Redis 接点的原生回归

首帧探针确认普通流在首帧缓冲后仍为零费用分项。在首帧前回退且备用流随即报错时，原生日志已记录备用部署的 `0.062` 费用分项；首帧已发后仍以主部署的开流快照为准。企业包在原生 SSE 响应缓冲首帧后读取所选流的原生格式化分项，保留此前确定的 HTTP 错误头和独立的最终账务。新增六个头部回归在 `4cb2e2e6` 的冻结源码上均按预期失败。无企业 Redis 要求且原生配置允许本地降级时，Redis 脚本故障下同一原生 RPM 及并发限额检查在审查基线和冻结核心上分别通过。[首帧探针](../../management/testing/results/litellm-parity-20261114/round-133/settlement/sse-trace-edges.txt) · [修复前](../../management/testing/results/litellm-parity-20261114/round-133/settlement/headers-before.log) · [原生基线](../../management/testing/results/litellm-parity-20261114/round-133/settlement/native-off-fixed-base.log) · [冻结核心](../../management/testing/results/litellm-parity-20261114/round-133/settlement/native-off-fixed-frozen.log) · [修订冻结来源](../../management/testing/results/litellm-parity-20261114/round-133/headers/revision-source.txt)

本轮最后一版正式镜像为 `sha256:d978b64554d9ec473e66e93a68410d139f2d53b1b3ba3ae208d8e4bc2173319a`，冻结提交为 `ad1fd17f6656ea158ee0efac850a1abdf6a6867a`，subtree 为 `f29cc8383668ddb8675a43cd29fca86aafd96450`。该源码的 485 项企业实库回归通过，Ruff 和 basedpyright 通过。同版两条产品链路通过。四个流内限流样本逐次发往主、备用部署并结算一笔 `0.088`，每笔 20 输入和 16 输出 token，两个入口的响应头和 SSE 投影逐项相同。首帧前回退的响应头归备用部署，首帧后回退的响应头归主部署。[正式构建](../../management/testing/results/litellm-parity-20261114/round-133/headers/build.log) · [实库回归](../../management/testing/results/litellm-parity-20261114/round-133/settlement/headers-after.log) · [静态检查](../../management/testing/results/litellm-parity-20261114/round-133/settlement/headers-static-fixed.log) · [Desktop 流式聊天](../../management/testing/results/litellm-parity-20261114/round-133/headers/revision-product-NORMAL/replay.log) · [真实 Java 撤权与恢复](../../management/testing/results/litellm-parity-20261114/round-133/headers/revision-product-WRITER_TREE_HISTORY/replay.log) · [流终态及逐笔配对](../../management/testing/results/litellm-parity-20261114/round-133/headers/revision-stream-edge-comparison.json)

最终候选的两组超时与一组重试共 52 个样本，逐样本状态、响应头、实际发送、SSE 终态及每侧 80 笔关联费用相同，28 笔为附属重试费用。组织、Team 与 User 日报匹配。两组超时的 Tag 分项缺少逐 Tag 证据，保留在严格校验的缺口。四调用组单独实测，两侧三个可信部门 Tag 的单项金额均为 `0.269`，原版额外两条分别是 User-Agent 名称及全值，按 §1.3 已有合同记录。双方确有相同的月度预算配置。停止并排空网关后，原版窗口表为零行，候选写入组织一行、User 一行、Tag 三行。四调用组的严格校验仍因窗口差异失败。[默认超时](../../management/testing/results/litellm-parity-20261114/round-133/headers/revision-gateway-timeout-daily-comparison.json) · [HTTPX](../../management/testing/results/litellm-parity-20261114/round-133/headers/revision-gateway-httpx-daily-comparison.json) · [逐 Tag 与窗口明细](../../management/testing/results/litellm-parity-20261114/round-133/headers/tag-window-comparison.json) · [计数组严格校验](../../management/testing/results/litellm-parity-20261114/round-133/headers/qualified-counters-strict.log)

无配置 Hook 的 26 项预算配对通过。带 Hook 的 26 项有六项候选预算拒绝、实际发送为零；原版各一次发送。其中两条 `null-repair-above` 两侧都执行一次 Hook，其余四条零额度分支原版执行一次，候选在 Hook 前拒绝。第 98 轮改绑组的 23 个观察仍有一个旧叶额度降为零的在途差异。保留首批规格要求的准入和可信归属边界。[Hook 调用与真实发送](../../management/testing/results/litellm-parity-20261114/round-133/headers/budget-hook-invocations.json) · [首批规格](litellm-enterprise-clean-room-batch-01-contract.md)

六组拓扑的 120 个样本复用第 132 轮场景和逐笔基准，补采原版日报及窗口。两侧每组 20 个样本，合计各 200 笔费用，HTTP 状态、实际发送、事件、公开错误字段、逐笔费用以及组织、Team、User 和三层部门 Tag 日报均匹配。两条诊断 Tag 按 §1.3 记录。27 个响应存在头部差异，其中 19 个为同一 Key 连续调用后的 `x-litellm-key-spend`，8 个为候选过滤的 `llm_provider-set-cookie`。原版新旧两次运行之间也有 10 个 Key 消费头变化。候选按现有 Key 绑定中的消费快照和当前响应费用生成该头，已验证的费用账本与日报没有这些差异。六组原版窗口表均为零行，候选均写入组织、User 和部门 Tag 窗口。[逐拓扑结果](../../management/testing/results/litellm-parity-20261114/round-133/headers/broad-comparison.json)

四个真实套接字读超时样本通过，覆盖两个入口及有无文本输出。实际已发送的用量和逐笔费用对齐，无输出时为 `0.013` 或 `0.014`，有输出时为 `0.025` 或 `0.026`。同版恢复组暂停 PostgreSQL 后强停网关和 Redis，AOF 恢复同一待结算记录，只补一笔 `0.026`、23 token。重复回放不改变费用、日报、预算和回执。积压期间旧镜像就绪返回 503，排空后返回 200，原 Key 成功写入第二笔。[真实读超时](../../management/testing/results/litellm-parity-20261114/round-133/headers/wire-timeout.log) · [预算和账务恢复](../../management/testing/results/litellm-parity-20261114/round-133/headers/revision-gateway-summary.json)

同镜像的 Desktop 并发停止复验通过。停止一路仅释放该路预占，另一路正常结算，两条原线程均能显式续聊。Renderer 重载与冷重启均未重放上游请求。真实 Java 的 CSV 联验通过 0 行、10,000 行、超行数、超过 4 MiB 和导出期间权限变化。[并发停止及原线程续聊](../../management/testing/results/litellm-parity-20261114/round-133/headers/revision-product-BUDGET_CANCELLATION/replay.log) · [CSV 联验](../../management/testing/results/litellm-parity-20261114/round-133/headers/product-csv/replay.log)

坏记录探针使用符合准入合同的 UTC `checkedAt`。故障时两次存活为 200、就绪及推理为 503，零上游发送。移除本轮注入的合成坏记录后，同一 Key 恢复。按公开调用 ID 核验故障前后一共两笔 `0.026`，每笔 20 输入及 3 输出 token。此前一次探针的正常请求因夹具时间格式返回 400，该运行未计入验收。[坏记录及原 Key 恢复](../../management/testing/results/litellm-parity-20261114/round-133/headers/poison-summary.log)

最终候选和固定原版在同一台机器先后隔离运行单模型负载。并发 2、4、8 的 p95、吞吐量、PostgreSQL 语句数和连接峰值通过本轮门槛。两侧各有 448 次上游调用和 448 条按公开 ID 匹配的费用，单笔均为 `0.026`。候选排空用时约 0.47 秒。[负载和逐笔验证](../../management/testing/results/litellm-parity-20261114/round-133/headers/performance-summary.json) · [最终证据哈希](../../management/testing/results/litellm-parity-20261114/round-133/headers/sha256.txt)

### 6.4 第 134 轮接续验证

沿用第 133 轮的正式镜像和冻结提交作为修复前基线。原版仅补采缺少分项证据的场景，两个环境继续使用独立网络、数据库、Redis 和合成供应商。以下源码候选结果与 §7 的镜像结果分别登记。

| 执行项 | 本轮证据及决定 | 尚需验收 |
| --- | --- | --- |
| AUTH-07、INF-02、INF-04、KEY-04 | 企业包从原生配置顺序选择独立 Hook 和实际部署的后置护栏，复用原生回调执行。企业租约负责选择 Key、Team、User 的 TPM 描述符，并决定 Redis 必须可用、释放和故障记录。核心接点只读取内部的结算范围并提供通用计数操作。原生 JSON 校验不接受初版结算标记，改为可序列化的内部标记后，42 项定向实库回归通过。关闭企业接点时，配置加载两次后所测显式与内建回调顺序、拒绝后的停止，以及 Redis 错误的三项探针在修复前后均通过。[修复前](../../management/testing/results/litellm-parity-20261114/round-134/seam-before-metadata-fix.log) · [定向回归](../../management/testing/results/litellm-parity-20261114/round-134/seam-tests-fixed.log) · [原生路径](../../management/testing/results/litellm-parity-20261114/round-134/native-disabled-candidate.log) | 在正式镜像补重载、护栏、授权、可信归属以及结算的完整调用链。已测 Redis 分支包括 RPM 读取、并发读取、TPM 预占；连接中断及剩余故障组合继续单独验证。 |
| ROUTE-02、ROUTE-03、AUTH-05、COST-04 | 第二版原生调度试接的 23 个失败包含额外发送、备用健康状态改变最终错误、旧流关闭以及读超时送出费用缺失。原生重试根据模型组可用性重新选择，原生 fallback 的异常上抛点与企业层已验证的首末错误规则不同。现阶段保留企业调度和实际发送前的授权及部署范围复核。[失败样本](../../management/testing/results/litellm-parity-20261114/round-133/router-observer-tests.txt) | 分别核对重试等待期间撤权、跨模型异常、旧流关闭顺序和各次用量对应的部署费率。试接与这些行为一致后才能移除重复调度。 |
| INF-07、LED-01、LED-11 | 第 133 轮读取了 Key 的累计消费，但账本没有更新原生 Key 消费字段。复放用例修复前在三笔费用已落库时读到 0，修复后读到 6，重复回放保持 6。候选用原有 PostgreSQL 结算事务和回执更新原生字段，无新增表或任务。不回填无法追溯的历史费用。[修复前](../../management/testing/results/litellm-parity-20261114/round-134/key-spend-before.log) · [修复后](../../management/testing/results/litellm-parity-20261114/round-134/key-spend-after.log) | 用相同 Key 和明确提交屏障核对 JSON、SSE 和失败头；六组拓扑按场景复核原记录的 19 个差异。8 个供应商 Cookie 目前仍有过滤差异，记录现行脱敏边界，待按 §1.3 确认适用决定。 |
| LED-03、AUTH-07、REP-03 | 预计超额须 422 且零发送、费用保留实际发出时的可信归属、上海月界结算均有[第一批规格](litellm-enterprise-clean-room-batch-01-contract.md#推理预算与费用)依据。七个已测准入差异仍按该预期处理；两条路径中四个零额度分支的 Hook 副作用先后另行追踪。四调用组及六种拓扑的窗口表差异保留。 | 补两组超时逐 Tag 结果、月界前后的用户可见额度、七项的 HTTP／SSE、实际发送、费用及日报配对。写表差异不代替业务额度的验证。 |
| LED-11、OPS-04、OPS-08 | 真实 Redis 返回 AOF 确认后注入客户端回执丢失，PostgreSQL 在写入前失败。源代码候选阻止新预占，重建账本实例后从积压恢复两个组织的冷请求和缓存命中，逐笔、回执、可信 Tag、Key 消费和月度余额核对通过，重复放入原记录不增账。[定向实库](../../management/testing/results/litellm-parity-20261114/round-134/recovery-tests.log) | 强停 Redis 进程恢复缓存积压、旧版操作和回切仍需在同一正式镜像复验。已清理日志的存量费用仍缺与生产版本匹配的备份或独立账务来源，不能据合成数据验收原地替换。 |

两个固定原版超时组已补采逐 Tag：各自三个可信部门 Tag 和两个诊断 Tag，每个都是 24 次、12 成功、12 失败、费用 `1.384`，512 输入和 96 输出 token。[默认传输](../../management/testing/results/litellm-parity-20261114/round-134/tag-reference-timeout-retry.csv) · [HTTPX](../../management/testing/results/litellm-parity-20261114/round-134/tag-reference-httpx.csv)

用重试等待屏障复验两条 Responses 入口：首个主部署读超时进入单部署等待，第二次 Java 检查拒绝后返回 400。实测各只向主部署发一次，账务仍按原部署和可信归属记录。这是当前调度的定向探针，Java 与供应商使用合成传输，不能替代原生 Router 试接与真实 Java 联验。[等待撤权探针](../../management/testing/results/litellm-parity-20261114/round-134/router-wait.log)

计数入口的四个源码用例在正文未完全读取和凭据解析完成时分别暂停。两条路径在暂停期间令合成 Java 端撤权，响应均为 400，关联号与拒绝检查一致，没有供应商发送或费用。另验证了成员删除与 Key 签发或绑定竞争、结算后的兄弟部门准入，以及 Key、Team、User 限流的既有场景。真实 Java 的计数暂停联验、重新加入后的并发、空模型继承和多主体限额热更新仍分别开放。[源码用例](../../litellm/daswork_enterprise/tests/test_ledger.py#L8628) · [实库全量](../../management/testing/results/litellm-parity-20261114/round-134/full-tests.log)

另外选定四个顺序调用，用前一笔逐笔费用的 PostgreSQL 可见性作屏障。第 133 轮候选的原 Key 在三笔费用入账后仍显示零；原版入账后最终累计 `0.065`，但两个热 Key 后续请求的头仍为零。新 Key 的 JSON 头在两侧均带本次费用 `0.026`。这组证据把已提交消费和认证缓存的可见时点区分开来，不能用数据库写入确认推定原版热 Key 的响应头已刷新。[第 133 轮 HTTP](../../management/testing/results/litellm-parity-20261114/round-134/key-spend-http-before-http.jsonl) · [固定原版 HTTP](../../management/testing/results/litellm-parity-20261114/round-134/key-spend-http-reference-http.jsonl)

第 134 轮正式镜像在同四个调用中修复 Key 累计消费：同 Key 在 JSON、SSE、超时后分别为 `0.026`、`0.052`、`0.065`。前后两版、固定原版的实际发送、HTTP、SSE 终态、逐笔费用、三个可信 Tag 日报均一致。候选热 Key 的 SSE 和超时响应头分别为 `0.026`、`0.052`，原版两处仍为 `0`；累计金额修复通过，头部可见时点不等价。[四调用配对](../../management/testing/results/litellm-parity-20261114/round-134/final/key-spend-http-comparison.json)

冻结源码使用真实 PostgreSQL 和 Redis，分别单独耗尽组织、User、叶部门 Tag 的额度。上海月界前均拒绝，月界到达后同 Key 准入。跨界结算旧月费用并重复提交后，新月预算仍在正确窗口且只包含新月费用；逐笔费用、Key 累计和可信 Tag 汇总保持一致。三项均通过。本组注入时钟并走预算准入，并非原版和正式镜像的公开 HTTP 配对。[三类月度额度](../../management/testing/results/litellm-parity-20261114/round-134/final/frozen-storage/complete-source/with-compiled-wheel/month.log)

第 134 轮正式镜像复跑预算组。六项输入修复及旧叶在途降零均为原版 200、实际发送一次、费用 `0.026`；候选 422、零发送，逐笔各有一条零费用拒绝，组织、员工和 Team 归属仍在审计。拒绝行无 Tag，四个零额度输入修复在 Hook 前拒绝，另外两项在 Hook 后拒绝。旧叶降零场景的前后控制仍可发送并各记 `0.026`。这七项为 JSON 请求，无 SSE 终态，未采集对应逐 Tag 日报。[七项准入和逐笔费用](../../management/testing/results/litellm-parity-20261114/round-134/final/budget-disagreements.json) · [26 个 Hook 样本](../../management/testing/results/litellm-parity-20261114/round-134/final/budget-hook-invocations.json)

同镜像复跑旧分支：空成员模型范围继承、Key 缓存及到期组 31 项中 28 项公开结果与归档原版匹配。Team 模型范围为空时一项仍是原版 200、候选 403；两项存量 Key 无路径且 Team 禁用时，原版 401、候选 403，均零发送。修正第 57 轮合成 Hook 时间戳格式后，正常旧 Key 可发送，删除与重复删除后零发送；重新加入后旧 Key 仍被拒绝，新签发 Key 成功，两笔成功均为 `0.026`。八项管理 API 改绑在两条入口的实际发送、用量及每笔费用匹配；在途费用归原部门，下一笔归新部门。并发重新加入和多主体限额热更新未覆盖。

在途改价与删除部署的七项对照中，实际发送、逐笔部署及金额、HTTP 和 SSE 事件匹配；删除后新请求 400、零发送、一条零费用失败行。已有响应操作的创建对照匹配，随后 24 个读回、分页、取消和删除样本中，候选统一 404，21 个状态与原版不同，只有创建控制产生费用。外部入口范围仍受 §1.3 约束，内部兼容差异继续开放。[专项对照](../../management/testing/results/litellm-parity-20261114/round-134/final/open-boundaries.json)

## 7 收口标准与文档维护

第 7 节的全量验收须在第 6 节前四阶段通过后启动。架构切换前的镜像结果作为迁移前对照。第 7 节的结论绑定架构收口后冻结的同一个正式镜像。

当前处于开发阶段，经确认没有生产存量数据。本阶段以同一正式候选验证开发旧库升级、预算和历史费用保留、在途回放、回执去重及写入方交接。未来引入实际存量后，按真实旧写入版本、同切点备份和独立账务另行验收原地切换。

只有满足以下条件才可报告“本次范围内行为一致性验收通过”。

1. 按 §1 完成产品依赖、入口、函数和企业接点的双向盘点。每个适用的可观察分支有用例，每个范围排除或合同例外有依据。
2. 按第 5 节完成范围内全量黑盒配对，所有适用项都有固定版本的结果。源码定位用于解释和修复差异，验收仍以可重放的配对结果和合同证据为准。待验证、风险待复现、未解释差异或缺失证据的项目保持开放。
3. 权限拒绝无越界副作用，所有适用费项、已产生部分输出、失败及重放的账务符合合同；并发和故障以真实存储验证。
4. 已确认差异的回归能在修复前失败、修复后通过；关键规则的有效反例能被发现，预期不能来自候选实现本身。
5. 按[第 5.5 节](#55-局部验证批量冻结与镜像复用)使用同一最终镜像完成受影响的回归、完整配对验收及产品联验；开发挂载或更早镜像的结果不能计入最终镜像验收。存量迁移如未交付，明确禁止将空库结果外推到原地替换。
6. 按 §1.1 的批准开源基线复核核心差异。每处保留补丁均对应 §2.3 的实际产品能力，具备接线依据和回归证据，原生通用链路由核心负责。验证生产镜像独立于上游企业源码、包及许可证运行，且上游企业许可状态保持关闭。新增持久状态、跨层接口、后台任务或重复检查须说明必要性、权威负责层及复用或删除评估，每笔账务由唯一写入方提交。
7. 分别记录最终候选在接入启用和关闭时的结果。启用侧关联第 2 项的全量配对及第 5 项的产品联验。关闭侧对照批准开源基线实测受影响的原生入口，覆盖原有权限拒绝及持久化副作用。两种配置均纳入第 7 节最终验收。

### 第 300 轮 Key 状态授权

`POST /key/block` 和 `POST /key/unblock` 由原生开源路由鉴权及写入。Java 的撤权依旧使用原有 Master 删除和会话流程。第 299 轮复用同一个合成普通 Key 的定向实库用例时多返回一层 403，修订后状态及正文与原生匹配。工作区的只读开发挂载通过同一用例。[修复前后证据](../../management/testing/results/litellm-parity-20261114/round-300/development/verified.json)

Linux amd64 镜像为 `sha256:acb030dd7324ba5a02eb1f7d4b4a48cd4ae9e13ca5804d81becd413cc641bc72`，冻结源为 `6250d009792b57d92e7d882552a64ae8c7263459`。完整 `make check-daswork` 和生产镜像洁净室审计通过，上游企业许可关闭。相对第 299 轮只修改 DasWork 路由及其测试，冻结时 4,720 个文件与工作区逐字节一致。冻结源码的 27 个核心差异文件、315 个差异块与前轮相同，5 个已恢复文件匹配批准开源根。随后在工作区恢复原生 Redis 限流告警及普通 Responses SSE 的解码入口，定向对照和 Ruff 已通过，正式镜像复验待下一次冻结。[源码复算](../../management/testing/results/litellm-parity-20261114/round-300/core-wiring-audit/verified.json) · [镜像审计](../../management/testing/results/litellm-parity-20261114/round-300/clean-room-audit.json) · [限流函数对照](../../management/testing/results/litellm-parity-20261114/round-300/core-wiring-audit/native-limiter-warning-development.json) · [SSE 解码对照](../../management/testing/results/litellm-parity-20261114/round-300/core-wiring-audit/native-stream-buffer-development.json)

批准开源根、正式镜像关闭接入及启用接入各 16 项 ASGI 与 PostgreSQL 结果一致。Master、原生代理管理员及目标 Team、Org 管理员成功变更 Key 状态，热缓存目标 Key 即时拒绝或恢复。无凭据、普通员工及超出范围的管理角色被拒绝，目标 Key 状态保持一致。三组逐项检查均无新费用和删除归档。固定参考独立验证用了既有测试许可，20 项实际 HTTP 样本中 16 项与批准根重合并一致。全量正式候选实际 HTTP 配对及固定参考停机后的独立 SQL 仍开放。[三组逐项复算](../../management/testing/results/litellm-parity-20261114/round-300/key-role-pair/verified.json) · [固定参考交接](../../management/testing/results/litellm-parity-20261114/round-300/independent-key-roles/offline-handoff.md)

同一正式镜像通过七服务空库部署及清理。可信 TLS 外部入口对 Key 封禁和解封均返回 404，原有两条 Responses、就绪状态、预算 schema 和 Hook 冒烟通过。[部署复算](../../management/testing/results/litellm-parity-20261114/round-300/deployment/verified.json)

同一正式镜像在隔离 PostgreSQL 和开启 AOF 的 Redis 上通过 668 项实库回归，零跳过。与第 299 轮的 668 个用例标识逐一比对一致。运行器从镜像安装包加载生产模块，挂载冻结的测试及测试依赖。复算记录与证据摘要均已核对。[实库复算](../../management/testing/results/litellm-parity-20261114/round-300/storage/verified.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-300/storage/evidence.sha256)

同一镜像的六项产品联验通过。真实 Java 注销后，两条仍有热缓存的 Responses 入口均返回 400，零上游发送、零费用、零 token。Desktop 停止选中流后 2,748 毫秒释放预算预占，后台流保留预占，两条原线程均可续聊。调岗前的在途请求保留原部门，新请求使用新部门，Java 撤权阻断后续重试和计数发送。普通聊天、命令批准与拒绝、重启后原会话续聊均通过。CSV 的空结果与一万行均返回 200，行数及体积超限均为 413，导出期间撤权与范围变化分别为 401、409。交接时中断的尝试已保留，续跑复核了镜像和输入摘要。[六项联验复算](../../management/testing/results/litellm-parity-20261114/round-300/product/verified.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-300/product/evidence.sha256)

同一镜像完成开发旧库升级，保留两个组织的预算和历史费用。1,031 条 Redis AOF 记录含 1,028 笔待结算费用、两笔缺回执的旧费用和一条坏记录。坏记录阻断推理，零上游发送。移除后每笔新费只入账一次，两笔旧费只补回执。整批再次回放时费用、回执、Key 累计、预算和四类日报均保持一致。排空并停止唯一写入方后，依次回切 `f7bb7171` 和恢复第 300 轮，两次启动就绪均为 200，切换点账务快照一致。每次切换后两个原 Key 均各成功发送并结算一次，回执数从 1,032 到 1,034 再到 1,036。清理后独立复算通过，覆盖 95 个证据工件。[开发旧库交接复算](../../management/testing/results/litellm-parity-20261114/round-300/legacy-ledger-rollback/finalized.json)

同一镜像关闭接入后，与批准开源根通过同一组 9 项 PostgreSQL 原生检查，覆盖 Key 生命周期、原生 Organization 许可拒绝及 Responses 流式入口和响应头。隔离网络中的 72 项鉴权和 97 项原生调额夹具均通过，零跳过。7 项 YAML 回调和 7 项搜索计费的配对结果也一致。[关闭态实库](../../management/testing/results/litellm-parity-20261114/round-300/close-state/verified.json) · [鉴权](../../management/testing/results/litellm-parity-20261114/round-300/native-auth-policy/verified.json) · [调额](../../management/testing/results/litellm-parity-20261114/round-300/native-budget-policy/verified.json) · [回调](../../management/testing/results/litellm-parity-20261114/round-300/native-configured-callbacks/verified.json) · [搜索计费](../../management/testing/results/litellm-parity-20261114/round-300/native-search-pricing/verified.json)

独立 TLS 冒烟覆盖外部入口和内部 Hook 的 12 个场景。可信入口和 Java Hook 正向检查通过。错误 CA、主机名、状态码、不可达服务及 Hook 未按合同拒绝均被识别，部署命令的无效参数返回退出码 1。[TLS 与 Hook 复算](../../management/testing/results/litellm-parity-20261114/round-300/ops-smoke-tls/verified.json)

六组 Responses 拓扑的 12 次回放全部完成。两侧各 120 个请求、292 次实际发送、200 笔费用合计 5.840，HTTP 状态、SSE 终态、逐笔费用及可信日报匹配。严格比较仍为退出 1，有 9 个 Key 消费头、8 个供应商 Cookie 头差异。流式超时重试后的快速请求两侧分别读到 1.192 和 1.218。六组持久预算窗口仍不同，固定参考每组零行，候选每组组织一行、员工一行、可信 Tag 三行。该轮复算确认账务和路由结果，消费头时序、Cookie 及窗口差异继续开放。[严格比较](../../management/testing/results/litellm-parity-20261114/round-300/topologies/broad-comparison.json) · [独立账务复算](../../management/testing/results/litellm-parity-20261114/round-300/topologies/independent-accounting.json) · [原始观察摘要](../../management/testing/results/litellm-parity-20261114/round-300/topologies/observations.sha256)

同镜像的 Tag 日报 35 项和组织日报 11 项与固定参考的 HTTP 状态及完整响应逐项一致。覆盖标签和模型筛选、分页和分组、现用及归档 Key、鉴权拒绝等查询。UTC 月界与闰日配对也通过，两侧各 12 次调用，按 UTC 开始日分为 6 次和 6 次。上海日期分布均为 2、8、2 次。四组原始观察与比较记录的摘要已复核。[Tag 日报复算](../../management/testing/results/litellm-parity-20261114/round-300/report-queries/tag-queries/verified.json) · [组织日报复算](../../management/testing/results/litellm-parity-20261114/round-300/report-queries/organization/verified.json) · [UTC 月界](../../management/testing/results/litellm-parity-20261114/round-300/utc-month/comparison.json) · [闰日](../../management/testing/results/litellm-parity-20261114/round-300/utc-leap-day/comparison.json)

原生 Key 角色的独立固定参考补测中，前七项 HTTP 授权和 Key 状态与既有记录一致。固定参考正常停机后读到七条零金额日志、零归档。原夹具在第七项观察到日志数变化即退出，剩余 13 项及日志类型待独立补测。候选的实际 HTTPS 夹具缺少两个启动环境变量，且月度重置参数与产品约束冲突，尚未进入角色矩阵。两侧保留初次结果，复跑时分别记录费用金额、用量、日志行数与归档。[脱敏失败记录](../../management/testing/results/litellm-parity-20261114/round-300/independent-key-roles/initial-drain-and-setup-attempts.json)

仅设置组织额度时，物理断开 Redis 网络复现 §1.3 的既有合同。候选返回 503、零发送和零费用，固定参考返回 200、发送一次并记 0.026。两侧重连约 3 毫秒后，受 User 限额的独立 Key 均返回 503，无额度 Key 均准入；约 65 秒后原 Key 均恢复。两侧在断网前、断网期间和恢复后均无待结算费用。原驱动结束后漏写退出标志，已用两侧原始退出记录和后续验证器的执行顺序补录并复算。[断网逐阶段复算](../../management/testing/results/litellm-parity-20261114/round-300/redis-organization/verified.json) · [退出标志复核](../../management/testing/results/litellm-parity-20261114/round-300/redis-organization/dispatch-recovery.json)

PostgreSQL 两侧暂停约 45.15 秒，暂停期间的推理和就绪检查均返回 503，存活检查保持 200。恢复后第 12 秒采样两侧冷 Key 和就绪检查均成功。热 Key 此时固定参考成功、候选仍返回 503，候选第 20 秒采样恢复。候选七条拒绝均零费用、有唯一回执且待结算归零。候选热 Key 多一条 `DBLookupDeadlineExceeded`，冷 Key 的两类失败计数一致。七笔候选失败均用调用 ID 关联到准入日志。固定参考一条冷 Key 失败带组织归属，候选冷 Key 的三条失败均未绑定组织。恢复时序、错误和归属仍待验收。首次复算缺历史夹具对照的两份文件，补回已核对的历史摘要与脚本后直接复算原始工件。[恢复与账务](../../management/testing/results/litellm-parity-20261114/round-300/postgres/verified.json) · [准入日志复算](../../management/testing/results/litellm-parity-20261114/round-300/postgres/checkpoint-attribution.json) · [四轮失败归组](../../management/testing/results/litellm-parity-20261114/round-300/postgres/warm-lane-comparison.json)

同镜像的单模型、多模型与混合负载均通过独占性能门槛，两侧每组各结算 448 笔，混合组各含 224 笔 SSE。Tag 日报和组织日报分别在 12,000 条种子记录上运行，每侧每组 120 次查询，配对正文一致。[性能总复算](../../management/testing/results/litellm-parity-20261114/round-300/performance-verified.log) · [原始负载摘要](../../management/testing/results/litellm-parity-20261114/round-300/performance/observations.sha256) · [Tag 负载](../../management/testing/results/litellm-parity-20261114/round-300/tag-performance/comparison.json) · [组织负载](../../management/testing/results/litellm-parity-20261114/round-300/organization-performance/comparison.json)

真实 Java 管理界面、Desktop 和 Codex app-server 的账号专项通过。登出、停用后启用与密码重置分别拦截一笔已经到达网关的请求，每笔返回 400、零上游发送、零费用和零 token，失败按原 Key 归属。重新启用后旧会话仍失效，独立员工的会话可用。临时密码登录签发零个 Key，完成密码修改后签发一个新 Key，并通过原生推理联验。撤权后 Key 清理通过，旧写入链路没有写入。[账号专项复算](../../management/testing/results/litellm-parity-20261114/round-300/product-account-security/verified.json)

费用日志的 34 项查询投影和 13 项鉴权全部配对。两侧各九笔费用合计 0.442，逐笔内容和归属一致。被拒绝的访问返回零费用数据，导入且显式配置路由的非 Master Key 仍返回 403。原始日报严格比较有两条固定参考额外的诊断 User-Agent Tag，候选可信日报的 12 行全部匹配，按 §1.3 的标签合同登记。[费用查询复算](../../management/testing/results/litellm-parity-20261114/round-300/spend-queries-verified.json) · [原始工件校验](../../management/testing/results/litellm-parity-20261114/round-300/spend-queries-evidence.sha256)

月度额度的两条入口配对各侧 18 次调用、12 次发送、6 次零费用拒绝、总费 0.312。额度准入、最终公开金额和 18 行可信 Tag 汇总一致。组织和 User 的八次首次读回，参考均比候选少当笔费用 0.026，参考在 4.478 至 5.056 秒复查时已一致。Tag 详情无消费字段。候选持久月窗 30 行，固定参考零行，首次读回和持久表示继续开放。[月度配对复算](../../management/testing/results/litellm-parity-20261114/round-300/monthly-readback/verified.json) · [月度证据摘要](../../management/testing/results/litellm-parity-20261114/round-300/monthly-readback/evidence.sha256)

### 第 301 轮原生限流诊断与 SSE 解码

本轮在独立目录冻结上述两处核心修订，源码 `0fa3326b9884d754e03e2c72681aa3c11876bdd6` 对第 300 轮只改动两个文件，完整 `make check-daswork` 通过。主仓暂存索引与接续前相同。Linux amd64 镜像 `06b1db80` 基于已校验的第 300 轮镜像离线构建，安装的两处源码与冻结摘要一致，原生扩展和数据库 schema 摘要逐项相同，洁净室镜像审计通过。[冻结复算](../../management/testing/results/litellm-parity-20261114/round-301/verified-frozen-source.json) · [静态检查](../../management/testing/results/litellm-parity-20261114/round-301/static.log) · [完整镜像身份](../../management/testing/results/litellm-parity-20261114/round-301/image-inspect.txt) · [洁净室审计](../../management/testing/results/litellm-parity-20261114/round-301/clean-room-audit.json) · [构建证据摘要](../../management/testing/results/litellm-parity-20261114/round-301/built-evidence.sha256)

同镜像的 668 项 PostgreSQL 与 Redis AOF 实库回归全部通过，零跳过，逐项保留第 300 轮的用例。包含 10 个流断连用例，覆盖合并传输批次下的已缓冲终态、无终态、流内失败、在途改价及唯一结算。[实库复算](../../management/testing/results/litellm-parity-20261114/round-301/storage/verified.json) · [用例和证据摘要](../../management/testing/results/litellm-parity-20261114/round-301/storage/evidence.sha256)

同镜像的独立空库部署中，七服务全部健康。原生 schema、TLS 就绪、预算 schema 和 Hook 检查通过，Nginx 外部 TLS 对两个内部 Key 封禁入口继续返回 404，清理退出码为 0。[部署复算](../../management/testing/results/litellm-parity-20261114/round-301/deployment/verified.json) · [部署证据摘要](../../management/testing/results/litellm-parity-20261114/round-301/deployment/evidence.sha256)

同镜像的六项真实 Java／Desktop 联验均通过。Java 注销后的两个热缓存入口都拒绝请求。Desktop 在 2,484 毫秒的采样点已释放选中流预占，后台继续运行，两条原线程均可续聊，冷重启保留原 Key 且历史零重放。部门变更保留在途费用的原归属，真实 Java 撤权后第二次物理发送和计数发送均被阻断。普通聊天、命令批准和拒绝、冷重启后的续聊，以及 CSV 的行数、字节和授权合同均通过。[产品联验复算](../../management/testing/results/litellm-parity-20261114/round-301/product/verified.json) · [产品证据摘要](../../management/testing/results/litellm-parity-20261114/round-301/product/evidence.sha256)

前后两个镜像的安装包均以 OpenAI SDK 2.33.0 执行定向探针。新镜像在构造普通 SSE 迭代器时取得字节迭代器，与批准根一致，两个镜像解码的三个事件逐项相同。原生 Redis 限流恢复批准根的失败告警，放行路径和拒绝响应一致，DasWork 显式要求 Redis 的分支前后均为 503 并保留异常原因链。[安装包定向复算](../../management/testing/results/litellm-parity-20261114/round-301/runtime-core-scopes/verified.json) · [探针证据摘要](../../management/testing/results/litellm-parity-20261114/round-301/runtime-core-scopes/evidence.sha256)

关闭接入时，正式镜像和批准开源根各通过九项原生 PostgreSQL 对照，零跳过。覆盖 Key 生命周期、无上游许可时的组织操作拒绝、三条原生 SSE 别名的两种断连配置，以及首帧错误响应头。同镜像的独立 TLS 检查通过五项外部入口和七项 Hook 用例，覆盖信任链、主机名、异常状态、不可达、真实 Java 成功路径及启动参数失败。[关闭态复算](../../management/testing/results/litellm-parity-20261114/round-301/close-state/verified.json) · [TLS 复算](../../management/testing/results/litellm-parity-20261114/round-301/ops-smoke-tls/verified.json)

### 第 299 轮 Key 路由修订

`POST /key/block` 和 `POST /key/unblock` 接回原生开源处理器，沿用内部管理接口的 Bearer Master 校验。Java 的账号撤权仍走既有 Key 删除与会话流程。外部 Nginx 入口规则沿用 §1.3。修订前同用例在第 296 轮返回四次 404。第 298 轮的修订镜像通过 114 项合同与原生 Key 实库测试，后续在测试夹具补齐两处 `Final` 并冻结第 299 轮。第 299 轮通过完整 `make check-daswork`，批准根相对检查零新增诊断。同镜像实库通过 10 项，覆盖这两条路由和关闭接入时的原生 Key 与 Responses。封禁只改变原生 Key 状态及设置时间，原累计、期限、限流配置和费用行保持原样，热 Key 鉴权即时拒绝或恢复。新版固定参考配对、真实产品联验和完整发布门禁仍开放。[第 299 轮复算](../../management/testing/results/litellm-parity-20261114/round-299/key-routes-verified.json) ·[第 298 轮修复前失败](../../management/testing/results/litellm-parity-20261114/round-298/key-routes-before/junit.xml) · [第 298 轮实库通过](../../management/testing/results/litellm-parity-20261114/round-298/key-routes-after/junit.xml) · [第 299 轮镜像身份](../../management/testing/results/litellm-parity-20261114/round-299/image-inspect.txt)

第 299 轮镜像绑定的冻结源与工作区 4,720 个跟踪文件逐一匹配。相对第 296 轮仅修改 DasWork 接线路由及其测试。相对批准开源根的核心补丁逐字节相同，5 个已恢复文件仍匹配批准根。[源码和镜像身份复算](../../management/testing/results/litellm-parity-20261114/round-299/core-wiring-audit/verified.json)

同镜像在全新 PostgreSQL 和开启 AOF 的 Redis 上通过 668 项实库回归，零跳过。与第 296 轮逐个比对，原 667 项均保留，新增 1 项原生 Key 封禁和解封用例。测试从镜像安装包加载生产模块，运行器只挂载冻结测试和测试依赖。[实库复算](../../management/testing/results/litellm-parity-20261114/round-299/storage/verified.json) · [实库证据摘要](../../management/testing/results/litellm-parity-20261114/round-299/storage/evidence.sha256)

关闭接入后，同镜像安装包与批准开源根使用相同依赖、原生扩展和 PostgreSQL schema，分别通过同一组 9 项原生实库检查，覆盖 Key 签发、更新、读取和六个 Responses 流式分支，两侧均零跳过。[关闭态逐项复算](../../management/testing/results/litellm-parity-20261114/round-299/close-state/verified.json)

封禁与解封按批准根、关闭接入和启用接入各检查 16 个角色路径。关闭接入的授权与数据副作用逐项匹配批准根。启用侧保留 Master，拒绝代理管理员及具有对应归属的 Team 和 Org 管理员。夹具预置合成组织和角色，权限与 Key 状态变化由实际 ASGI 路由和 PostgreSQL 验证。[管理角色逐项复算](../../management/testing/results/litellm-parity-20261114/round-299/key-role-pair-initialized/verified.json)

六组 Responses 拓扑的参考和候选共 12 次执行均正常退出。两侧各 120 个请求、292 次实际发送、200 笔费用合计 5.840，HTTP、SSE 终态、逐笔费用和可信日报匹配。严格比较退出 1，保留 17 个 Key 消费头和 8 个 Cookie 头差异。每组参考持久预算窗口为 0 行，候选为组织 1 行、用户 1 行和标签 3 行。窗口差异仍开放。[逐项严格配对](../../management/testing/results/litellm-parity-20261114/round-299/topologies/broad-comparison.json) · [独立账务复算](../../management/testing/results/litellm-parity-20261114/round-299/topologies/independent-accounting.json)

同镜像与固定参考的 35 个 Tag 查询和 11 个组织查询逐项匹配，覆盖分页、归档 Key、空组织和缺维度。两组独立时钟复验各核对 12 笔费用，覆盖 UTC 与上海日界分叉以及闰日。组织、Team、User 及三个可信 Tag 的公开日期和持久日报归属均匹配 UTC。[Tag 查询复算](../../management/testing/results/litellm-parity-20261114/round-299/report-queries/tag-queries/verified.json) · [组织查询复算](../../management/testing/results/litellm-parity-20261114/round-299/report-queries/organization/verified.json) · [常规日界复算](../../management/testing/results/litellm-parity-20261114/round-299/utc-month/comparison.json) · [闰日复算](../../management/testing/results/litellm-parity-20261114/round-299/utc-leap-day/comparison.json)

月度预算配对中，候选在组织和用户的八次首次读回均已计入当前费用，参考八次均少一笔，参考随后确认稳定值约用 2.54 至 3.40 秒。Tag 详情两侧均无消费字段。候选写入 30 条上海月度预算窗口，参考为 0 条。准入、最终消费及可信日报已复验，首次读回与持久窗口继续开放。禁网测试直接加载候选的原生模块和批准开源根，使用测试替身分别通过同一组 97 项原生 Key 调额及预算管理测试，零跳过。[月度读回复算](../../management/testing/results/litellm-parity-20261114/round-299/monthly-readback/verified.json) · [关闭态预算规则复算](../../management/testing/results/litellm-parity-20261114/round-299/native-budget-policy/verified.json)

同镜像月度发布时钟复跑保留原六组准入、账务和可信日报门槛。固定参考 12 笔中，10 笔存在 Key 累计已更新而当前费未见的 SQL 快照，另 2 笔存在费用先见。组织和 User 有七次公开读回已显示本笔费用而对应逐笔行仍不可见，HTTP 前后的相关 SQL 状态相同，最大夹逼为 57.618 毫秒。候选八笔组织和 User 费用均有逐笔已见而原生主体累计未见本笔的快照，公开金额与当前窗口一致。各侧最终 12 笔费用合计 0.312，仍有首次读回和持久表示差异。[采样协议](../../management/testing/results/litellm-parity-20261114/round-299/monthly-publication-clock/protocol.md) · [时钟配对](../../management/testing/results/litellm-parity-20261114/round-299/monthly-publication-clock/publication.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-299/monthly-publication-clock/publication-evidence.sha256) · [夹逼复算](../../management/testing/results/litellm-parity-20261114/round-299/monthly-publication-clock/bounded-brackets.json)

已结算月度额度的跨 Key 对照通过。组织、User、叶 Tag 各覆盖两条 Responses 入口。每侧六把同主体新 Key 的起始累计为零，均返回 422，零发送和零费用。六个隔离主体各放行一次、收费 0.026。各侧 18 笔正费用合计 0.468，可信标签日报符合预期。固定参考无持久月窗行，候选有 60 行。该证据确认月内额度跨 Key 生效，首次读回、持久表示和月界时点继续按各自范围验收。[跨 Key 配对](../../management/testing/results/litellm-parity-20261114/round-299/monthly-shared-subject/verified.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-299/monthly-shared-subject/comparison-evidence.sha256)

同镜像关闭接入的禁网测试通过 72 项原生 Master Key 启动校验和密码哈希测试，零跳过。七项搜索工具计费结果和价格表摘要也与批准开源根一致。[鉴权夹具复算](../../management/testing/results/litellm-parity-20261114/round-299/native-auth-policy/verified.json) · [搜索计费复算](../../management/testing/results/litellm-parity-20261114/round-299/native-search-pricing/verified.json)

关闭接入时，同镜像加载本地 YAML 的七个原生回调场景与批准开源根一致。比较了列表追加、标量替换、未配置和空列表、无效回调后的实例状态和后续追加。[YAML 回调复算](../../management/testing/results/litellm-parity-20261114/round-299/native-configured-callbacks/verified.json)

同镜像完成六项真实产品联验，覆盖正常会话、登出撤权、预算取消、部门树历史归属、命令工具批准及拒绝、CSV 导出。Java 管理端与 Desktop 使用既有冻结构建。[产品联验复算](../../management/testing/results/litellm-parity-20261114/round-299/product/verified.json) · [联验证据摘要](../../management/testing/results/litellm-parity-20261114/round-299/product/evidence.sha256)

同镜像的隔离空库部署七项服务全部健康，TLS 就绪、预算 schema、Hook 冒烟及容器清理均通过。上游企业许可未配置。TLS 及命令行拒绝分支的历史复算见 OPS-06。[部署复算](../../management/testing/results/litellm-parity-20261114/round-299/deployment/verified.json)

同镜像从前版合成写入方接管。隔离旧库保留两个组织的历史费用，恢复 1,031 条 Redis AOF 记录。一条坏记录使带积压时的就绪和推理均返回 503，零上游发送。清除该记录后，1,028 笔新费用各入账一次，两笔旧账仅补回执。再次回放时，Key 累计、预算、费用、回执及四类日报一致；排空后两个原 Key 各完成一次新请求。清理容器后复算覆盖 74 个持久工件。[开发旧库切换复算](../../management/testing/results/litellm-parity-20261114/round-299/legacy-ledger-cutover/finalized.json)

同镜像在另一套隔离开发环境重放旧库切换后，排空并停止唯一写入方，依次切回旧写入镜像 `f7bb7171` 再启用候选。两次启动时积压均为零，就绪检查均返回 200，账务快照逐字节相同。每次交接后两个原 Key 各发一次，各自新增一笔 0.026 的费用及对应回执。费用与回执总数从 1,032 递增到 1,034 和 1,036，历史逐笔金额和归属保持一致，Key 累计、组织／用户／标签预算及四类日报逐项对账通过。[排空回切与恢复复算](../../management/testing/results/litellm-parity-20261114/round-299/legacy-ledger-rollback/finalized.json)

同镜像已复跑 §5.6 的双 Key 消费头。55.002 秒读到 0，65.001 秒读到 0.026；每支首次超时重试发送两次，随后快调发送一次。四笔均为成功 SSE，逐笔 0.026。首轮两支收头后首个 SQL 样本已见本笔费用。复跑时 55 秒分支通过，65 秒分支的两个 SQL 样本距收头分别约 4.4 和 42.8 毫秒，夹逼跨本笔提交。两轮整体验证均未通过原门槛。[定时回放与逐笔复算](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-ttl/result.json) · [镜像与输入摘要](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-ttl/observations.sha256)

预声明的双 Key 尾帧诊断在同镜像候选与固定参考均通过。两侧都在收头后、上游发送完成帧前，通过独立 SQL 确认 Key 累计 0.026、唯一一笔旧费用 0.026、本笔零行。55／65 秒消费头分别为 0 和 0.026，各侧排空后每支两笔共 0.052。原 20 请求组的约 60.6 秒验收仍开放。[诊断协议](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-tail-barrier/protocol.md) · [双侧对照](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-tail-barrier/paired.json) · [参考回放](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-tail-barrier/reference/README.md) · [摘要清单](../../management/testing/results/litellm-parity-20261114/round-299/spend-header-tail-barrier/pair-evidence.sha256)

### 第 296 轮 Redis 取消恢复修订

将半开探测取消后的恢复限定到 DasWork 网关持有的共享协调 Redis。关闭接入时恢复批准开源根的行为，启用时继续允许下一次探测。第 295 轮的上下文管理器返回类型标注未通过静态检查，改用 `AsyncGenerator` 后重新冻结。第 296 轮镜像 `094ea532` 通过洁净室审计，并复验了四组取消对照。关闭时匹配批准根，启用时能继续探测，退出恢复范围后匹配原生行为。此前的产品联验和固定参考配对属于第 294 轮镜像，第 296 轮证据单独记录。[接线说明](litellm-enterprise-core-wiring-inventory.md#redis-熔断的取消恢复) · [正式候选镜像审计](../../management/testing/results/litellm-parity-20261114/round-296/clean-room-audit.json) · [关闭与启用态对照](../../management/testing/results/litellm-parity-20261114/round-296/redis-scope/verified.json)

冻结源码的 4,720 个文件逐一比对，相对第 294 轮只有两个运行文件和一个测试文件变化。`make check-daswork` 通过，DasWork 类型检查零错误，核心相对批准根零新增诊断。[冻结变更](../../management/testing/results/litellm-parity-20261114/round-296/delta-files.txt) · [静态检查](../../management/testing/results/litellm-parity-20261114/round-296/static.log)

第 296 轮使用真实 PostgreSQL 和 Redis AOF 完成 667 项回归，零跳过。对照第 294 轮逐项核验，665 项用例保留同名结果，原 Redis 取消用例替换为原生、DasWork 两种模式且均通过。第 295 轮因 PostgreSQL 在夹具准备时进入恢复而未执行的两项报表用例，此轮均通过。本次隔离库使用率达到 85% 后执行了一次常规检查点，随后继续监测磁盘和服务端日志。产品联验、空库部署、关闭态配对、固定参考的 Redis 断网和 PostgreSQL 暂停、待结算 AOF 回放依次验证。[第 296 轮实库复算](../../management/testing/results/litellm-parity-20261114/round-296/storage/verified.json) · [隔离库观测](../../management/testing/results/litellm-parity-20261114/round-296/storage/postgres-disk.log)

真实 Java 登出和 Desktop 停止联验已通过。登出后的两条 Responses 缓存重放入口均返回 400，合计零上游发送。两个原生流同时运行时，Desktop 只中断选中的 turn，预算预占在 2,460 毫秒内释放，后台流继续完成。两条原线程均可续聊，重载及冷重启读取历史时没有重放，冷重启后保留原 Key 和两个期限，旧链路写入为零。[Java 登出复算](../../management/testing/results/litellm-parity-20261114/round-296/product/java-native-priority-verified.json) · [Desktop 停止复算](../../management/testing/results/litellm-parity-20261114/round-296/product/desktop-stop-verified.json)

写入与归属联验已通过。Java 在供应商重试等待时撤销会话，原请求返回 400，只有首次发送，费用和用量为零。撤销期间两个 `input_tokens` 入口均零发送，恢复后各发送一次并返回 19 token，费用表和日报未变。员工转组时，原 Key 和会话保留，在途和新请求按各自 Team 各记一笔费用，两笔均为 0.0000202、15 token。[写入与归属复算](../../management/testing/results/litellm-parity-20261114/round-296/product/writer-tree-verified.json)

同镜像的 Desktop 普通对话和命令工具联验已通过。Renderer 收到原生响应，旧链路写入为零。批准命令只执行一次，结果送入原生续答。拒绝命令终止该 turn，命令、工具结果和额外模型调用均为零。冷重启后原 Key 仍可普通对话。[普通对话用例](../../management/testing/results/litellm-parity-20261114/round-296/product/product-NORMAL/playwright.xml) · [命令工具用例](../../management/testing/results/litellm-parity-20261114/round-296/product/product-COMMAND_TOOLS/playwright.xml)

真实 Java 的 CSV 导出联验返回 `200、200、413、413、401、409`，两个成功响应的字节与网关一致。六项产品联验全部通过，逐项复算确认相同镜像、冻结源码、JUnit 和行为工件摘要。[六项产品联验](../../management/testing/results/litellm-parity-20261114/round-296/product/verified.json)

原生 Key 封禁与解封使用同镜像应用的 ASGI HTTP 路由和隔离 PostgreSQL 验证。关闭接入与批准根各执行 6 次操作，匿名 401、普通员工 403、Master 200，只有 Master 更新目标 Key。已热缓存的目标 Key 封禁后立即拒绝、解封后恢复。启用接入的 6 次操作均返回 404，Key 状态和已有热缓存鉴权结果保持一致。三组均零费用记录和删除归档。该验证使用测试存储夹具，未运行完整进程启动链。启用侧与原生开放面的差异仍列入 BASE-02。[配对复算](../../management/testing/results/litellm-parity-20261114/round-296/key-block-route-pair/verified.json)

同镜像补齐账号禁用与密码重置专项。真实 Java 与 Desktop 使用同一员工双客户端和独立员工对照。登出、禁用和重置的三个已到网关在途请求均为 400，零上游发送、费用及用量，各有一笔归属原 Key 的零额失败记录。重新启用后原会话仍失效。受限登录未发 Key，完成改密后新 Key 可在原生链路推理。最终注销清理剩余 Key 且未新增模型调用。[账号专项复算](../../management/testing/results/litellm-parity-20261114/round-296/product-account-security/verified.json)

隔离空库以生产 Compose 和部署 CLI 启动，七个服务均健康。管理入口、网关 TLS、就绪探针与预算 schema 检查通过。真实 Java Hook 对未知会话返回预期的未激活拒绝。企业许可未配置，环境清理成功。[空库部署复算](../../management/testing/results/litellm-parity-20261114/round-296/deployment/verified.json)

使用与该部署逐字节一致的启动器，在回环 HTTPS 夹具补测 OPS-06。可信域名和证书通过 9 个入口检查。错误 CA 和域名均在握手阶段拒绝，未发送 HTTP。正式镜像对独立 HTTPS 夹具执行 7 个 Hook HTTP/TLS 场景及 4 个参数反例，只有协议约定的未激活响应可通过。镜像内 4 个相关 Python 文件与冻结源码摘要匹配。[TLS 与 Hook 复算](../../management/testing/results/litellm-parity-20261114/round-296/ops-smoke-tls/verified.json)

关闭态下，正式候选和批准开源根各通过相同的 9 项用例，零跳过。覆盖原生 Key 生命周期、无许可的组织管理限制、三个 Responses 流式别名的两种断连配置和首帧错误头。测试通过后，证据清单命令因多余参数失败。修正命令后以原 JUnit 和运行日志复算并校验摘要。[关闭态报告](../../management/testing/results/litellm-parity-20261114/round-296/close-state/verified.json) · [清单失败记录](../../management/testing/results/litellm-parity-20261114/round-296/close-state-seal-failure/validate-close-state.log)

仅组织额度的 Redis 物理断网配对已完成，差异与第 294 轮一致。重连后，独立 User 限额的 Key 两侧都立即返回 503，未设限 Key 均成功。原 Key 在重连约 65 秒后，两侧均返回 200、各发送一次、各记 0.026。两侧初始、断网和最终快照的待结算队列均为空。[物理断网及恢复复算](../../management/testing/results/litellm-parity-20261114/round-296/redis-organization/verified.json)

PostgreSQL 暂停配对已完成。两侧均在恢复后 12 秒的采样首次通过冷 Key 和两类就绪探针，热 Key 均在 20 秒采样首次返回 200。每侧结算 10 笔、合计 0.260，7 笔失败均零费用、零用量；候选确认 7 笔失败回执，最终待结算队列为空。热 Key 分类仍有差异，见 §5.6。[恢复与账务复算](../../management/testing/results/litellm-parity-20261114/round-296/postgres/verified.json)

隔离 AOF 回放通过。前版写入产生两条实际在途记录，夹具再加入 1,026 条派生记录和一条坏记录。AOF 重启恢复全部 1,029 条。坏记录在场时就绪及实际推理均返回 503，零上游发送，可见账务不变。处理坏记录后，1,028 条有效记录各入账一次。重复回放的费用、预算、日报和回执快照一致，两组织分别核对归属。复算匹配 63 个持久工件摘要，首次报告额外记录的临时清理文件已按测试流程删除。[AOF 回放复算](../../management/testing/results/litellm-parity-20261114/round-296/pending-replay-rechecked.json)

同镜像与批准开源根各通过 74 项 Key 预算规则和 23 项预算端点用例，节点标识一致，零跳过。随后运行的 7 项原生搜索计费离线对照也全部一致，共用批准根的本地价格表，覆盖无搜索、输出调用数、供应商报告数与 Gemini 按查询和按提示计费。[预算与 Key 配对](../../management/testing/results/litellm-parity-20261114/round-296/native-budget-policy/verified.json) · [原生搜索计费配对](../../management/testing/results/litellm-parity-20261114/round-296/native-search-pricing/verified.json)

同镜像关态补跑批准根自带的 59 项 Master Key 启动检查和 13 项密码校验用例。两侧禁网、使用同一依赖和扩展，节点逐项一致且零跳过。覆盖原生鉴权配置和密码策略，其余 HTTP 鉴权副作用继续按适用入口实测。[关态鉴权复算](../../management/testing/results/litellm-parity-20261114/round-296/native-auth-policy/verified.json)

Tag 和组织日报分别以每侧 12,000 行种子和 120 个样本配对，完整响应一致。两个日报的候选均执行 120 次日表查询，固定参考各执行 240 次。Tag 的 Key 元数据查询两侧均为 240 次，组织的 Key 元数据查询为候选 90 次、参考 180 次。[Tag 日报复算](../../management/testing/results/litellm-parity-20261114/round-296/tag-performance/comparison.json) · [组织日报复算](../../management/testing/results/litellm-parity-20261114/round-296/organization-performance/comparison.json)

同镜像的日报查询矩阵中，35 项可信 Tag 和 11 项组织请求完整响应一致，覆盖鉴权、分页、归属分组、存活和已归档的 Key，以及无活动区间。Tag 首次比较缺少冻结目录指针。补齐指针后，以同批原始工件核对安装文件摘要并复算通过。[日报查询复算](../../management/testing/results/litellm-parity-20261114/round-296/report-queries/verified.json) · [工件摘要](../../management/testing/results/litellm-parity-20261114/round-296/report-queries/verified-evidence.sha256)

同镜像的 UTC 与上海日界、闰日两组日报配对通过。每组两侧各发送及结算 12 笔。组织、Team、User 及三层可信 Tag 均按 UTC 开始日归档。闰年 2 月 28 日和 29 日各六笔，3 月 1 日公开单日查询为空。[UTC 与上海日界](../../management/testing/results/litellm-parity-20261114/round-296/utc-month/comparison.json) · [闰日报表](../../management/testing/results/litellm-parity-20261114/round-296/utc-leap-day/comparison.json)

单模型、多模型和 JSON／SSE 混合负载均通过并发 2、4、8 的配对门槛。每组两侧各结算 448 笔，混合组每侧包含 224 次 SSE 请求。已用归档的原始工件复算三组结果并核对输入、工件摘要。[单模型配对](../../management/testing/results/litellm-parity-20261114/round-296/performance/single.json) · [多模型配对](../../management/testing/results/litellm-parity-20261114/round-296/performance/multimodel.json) · [混合负载配对](../../management/testing/results/litellm-parity-20261114/round-296/performance/mixed.json)

同镜像的 34 项原生费用查询投影和 13 项鉴权对照均匹配，所有非 Master 对照均未取得费用数据。两侧各记录 9 笔、合计 0.442，逐笔费用、归属及组织、Team、User、可信部门 Tag 日报匹配。固定参考额外为两条 User-Agent 诊断 Tag 生成聚合行，各为 0.442，沿用 §1.3 的日报口径例外。输入、两侧原始工件摘要及配对结果均已复算。[费用查询与鉴权复算](../../management/testing/results/litellm-parity-20261114/round-296/spend-queries-verified.json)

同镜像完成六组 Responses 路由拓扑配对。两侧各 120 个请求、292 次上游发送、200 笔费用，合计各 5.840。HTTP 状态、响应内容、事件、用量、逐笔费用和组织、Team、User 及可信 Tag 日报均匹配。严格比较保留 18 个 Key 消费头差异、8 个按 §1.3 过滤的供应商 Cookie 头及六组持久预算窗口差异。固定参考六组均无持久月窗口行。用参考逐笔费用独立复算，候选组织、User 各一条及可信 Tag 三条月窗口的分主体金额均匹配预期。当前参考另有 8 个消费头读值与历史归档不同，重复差异已转 §5.6 独立验证。[逐笔配对](../../management/testing/results/litellm-parity-20261114/round-296/topologies/independent-accounting.json) · [严格比较](../../management/testing/results/litellm-parity-20261114/round-296/topologies/broad-comparison.json) · [月窗口复算](../../management/testing/results/litellm-parity-20261114/round-296/topologies/window-totals-current.json) · [工件摘要](../../management/testing/results/litellm-parity-20261114/round-296/topologies/topology-final-evidence.sha256)

同镜像对超时重试及随后快速 SSE 进行只读时序采样。快速请求在固定参考发起时数据库 Key 累计约 0.983，收头时累计已到 1.218，消费头仍为约 0.983。候选两个请求发起时数据库累计为 1.192 和 1.218，消费头均为约 0.895。四个目标响应收头时本笔均未提交，最终各结算 0.026。两侧分别保持原 20 个样本的上游发送、响应终态和逐笔账务结果，各 36 笔、合计 1.244。候选代码在转发前读取可跨请求复用的本地展示快照。候选采样序列在目标 SSE 之前有约 41 分钟的时钟间断，本次回放仅用于核对单请求收头与可见提交，缓存期比较使用下方连续采样。[时序复算](../../management/testing/results/litellm-parity-20261114/round-296/spend-header-clock/verified.json) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-296/spend-header-clock/verification-evidence.sha256) · [时钟连续性](../../management/testing/results/litellm-parity-20261114/round-296/spend-header-clock/clock-continuity.json)

使用同一合成 Key，逐笔确认已结算后再发送下一次快速 SSE。设置相同的 12 秒鉴权缓存期，两侧冷、热、过期、再次命中的消费头均依次为 0、0、0.052、0.052。两次热读请求发起时数据库已分别累计 0.026、0.078。每侧四笔最终各入账 0.026。[受控缓存复算](../../management/testing/results/litellm-parity-20261114/round-296/spend-header-cache-confirmation/verified.json) · [受控重试复算](../../management/testing/results/litellm-parity-20261114/round-296/spend-header-cache-retry/verified.json)

同样条件下把两次冷缓存请求改为首尝试超时后重试，实际发送次数为 2、1、2、1。两侧四次消费头仍一致，四笔费用各 0.026。

完整 20 样本复验中仅调整最后一次快速请求的发起时点。两侧均先按调用 ID 确认重试已提交一笔 0.026，同一 SQL 快照读取 Key 累计约 1.218，再发快速请求。两侧重试头均为 0，快速请求头均约 1.218。20 个样本的消费头只剩一处浮点末位字符串差异，绝对差为 2e-16。逐笔账务仍各 36 笔、合计 1.244。[提交后复算](../../management/testing/results/litellm-parity-20261114/round-296/spend-header-commit-gate/verified.json) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-296/spend-header-commit-gate/verification-evidence.sha256)

连续采样下按原节奏复验，最后一次快速 SSE 在重试终态后 0.508 秒发出。固定参考与候选分别在本组第 60.591 秒和第 60.562 秒发出，收头分别为 1.218 和 0。候选发起时已在同一 SQL 快照读到前一笔重试费用和约 1.218 的 Key 累计，排除该侧因费用尚未提交而返回旧值。固定参考发起时费用行尚不可见，数据库 Key 累计在发起时间附近从 1.192 到 1.218。两侧最终各 36 笔、合计 1.244。受控对照证明同一缓存期内可合法复用旧值，原节奏差异仍需关联实际鉴权快照、展示快照和生成头的时钟。[原节奏复算](../../management/testing/results/litellm-parity-20261114/round-296/spend-header-natural/verified.json) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-296/spend-header-natural/verification-evidence.sha256)

候选同镜像旁路直接采集准入累计、展示缓存及生成的头值。重试请求的准入和数据库累计均约 1.192，命中 60 秒缓存，头为 0。其后快速请求的准入累计约 1.218，展示缓存未命中，头使用 1.218。观测轮与随后关闭观测的 20 个 Key 消费头一致，与前后两个关闭对照的状态、发送、终态和逐笔账务一致。前一关闭对照仍在第 60.562 秒读到 0，观测轮和随后关闭对照分别在第 61.952 秒和第 62.147 秒读到 1.218。这些时点以第一笔 HTTP 请求发出为起点。固定参考的独立回放已关联两条鉴权快照与线上头，原始快调时间差仍待受控配对，结果见 §5.6。[候选快照复算](../../management/testing/results/litellm-parity-20261114/round-296/spend-header-lookup-trace/verified.json) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-296/spend-header-lookup-trace/verification-evidence.sha256)

同镜像已复现非空旧库的部署缺口。隔离 PostgreSQL 使用固定参考的 Prisma schema 初始化，植入旧 Key、1.25 预算和 0.026 已结算消费。候选的 `--check-schema` 和 `--initialize-schema` 均拒绝，前后完整数据库快照摘要一致。只读诊断确认缺少结算回执表、两个业务列和会话别名唯一索引。非空库部署只运行校验，现有 `migrate --native-tag-budget` 命令要求旧补丁的镜像标签，洁净室镜像禁止该标签。这轮演练覆盖合成旧数据。生产切换需要旧写入版本对应的 PostgreSQL 与 Redis AOF 备份及独立账务，核对存量预算、待结算和回执后，方可演练写入权转移与排空回退。[隔离旧库验证](../../management/testing/results/litellm-parity-20261114/round-296/legacy-schema/verified.json) · [部署入口](../../deployments/daswork/scripts/deploy.py#L242) · [schema 校验](../../litellm/daswork_enterprise/schema.py#L104)

隔离演练确认可复用镜像内的 `schema.sql` 补齐结构。事务应用后，候选的只读校验通过，原预算、Key 累计、窗口消费和费用行均保留，新增回执表初始为空。旧库存在重复会话别名时，唯一索引创建失败，整个 DDL 事务回滚。已升级库重放同一 SQL 会因回执表已存在而失败，快照摘要一致。后续维护应按版本核验升级前后状态，先盘点重复别名和历史账务来源，结合仍保留的费用日志、待结算与回执完成对账，再验证切换及重试。[扩展 SQL 复算清单](../../management/testing/results/litellm-parity-20261114/round-296/legacy-schema-extension/evidence.sha256) · [结算去重](../../litellm/daswork_enterprise/ledger.py#L110)

同镜像完成旧账、schema 升级与 Redis AOF 回放的联合演练。前版网关先为两个组织分别结算一笔，停止写入后在隔离库移除两条合成回执，保留原生费用日志、预算、Key 累计与日报。AOF 恢复 1,031 条，其中 2 条为已有费用的重放，1 条坏记录使就绪和推理返回 503、零上游发送。移除坏记录后，1,028 笔新费用各入账一次，2 笔旧账仅补回执。再次回放时，费用、预算、四类日报和回执一致。排空后两组织原 Key 各完成一次实际请求并正确入账。复算匹配 73 个持久工件摘要。本轮旧库形态由前版测试库移除回执模拟，结果用于当前开发阶段的切换验收。未来出现生产存量时，以实际备份和独立历史账务做原地切换前的核对。[联合演练复算](../../management/testing/results/litellm-parity-20261114/round-296/legacy-ledger-cutover/verified-observations.json)

首轮后续验证在等待产品与空库部署期间到期。统一入口复用已通过的结果后正常完成。第 7 节仍待核对适用矩阵中缺少的同镜像配对和 §5.6 的独立原因定位。开发旧库的预算、待结算和回执对账证据见本轮联合演练。[首轮调度记录](../../management/testing/results/litellm-parity-20261114/round-296/predecessor-wait-expired/evidence.sha256) · [串行入口](../../management/testing/results/litellm-parity-20261114/round-296/validate-after-product.sh)

### 第 294 轮正式候选 `8961c405` 分项结果

| 验收项 | 同镜像证据与状态 |
| --- | --- |
| 1、6 源码与镜像 | 冻结源码的 4,720 个文件与工作区逐一核对。以已审计的第 285 轮镜像离线构建，24 个已变更的运行模块与冻结内容一致。依赖锁、Prisma schema 和 Rust 构建输入相同，安装文件、基础层和原生扩展均已核对。镜像审计确认上游企业许可关闭，镜像独立于上游企业实现。对批准开源根的 27 个 Python 核心文件差异已按变更块记录原生与候选位置及 blob，保留依据和回归证据继续按接点核对。[冻结与镜像审计](../../management/testing/results/litellm-parity-20261114/round-294/report.md) · [核心差异定位](../../management/testing/results/litellm-parity-20261114/round-294/oss-core-diff-locations.json) |
| 3、4 实库回归 | 候选镜像内运行代码通过 666 项 PostgreSQL／Redis AOF 回归，零跳过或失败。独立复算核对上轮 632 个场景，其中 12 处用例标识因原生计价断言、管理入口覆盖或流式变体扩展而改变，均已逐项映射。生产存量预算、实际待结算回放和切换仍按专门门禁验收。[逐项复算](../../management/testing/results/litellm-parity-20261114/round-294/storage/verification.json) |
| 2、3 PostgreSQL 暂停恢复 | 暂停约 45 秒后，冷热入口及公开就绪探针两侧均在 12 秒采样首次返回 200，详细就绪探针参考侧在 5 秒、候选侧在 12 秒首次返回 200。两侧各结算 11 笔、共 `0.286`，各 6 笔失败均零发送、零费用、零 token。候选 6 笔失败回执均确认，采样结束时 Redis 待结算为零。[停库复算](../../management/testing/results/litellm-parity-20261114/round-294/postgres/verified.json) |
| 2、3、4 Redis 物理断网与原 Key 恢复 | 两侧 Redis 进程保持运行，容器网络实际断开。仅组织限额时，候选 503、零发送、零费用和零 token，参考按第 1.3 节所记差异多发送一次并记 `0.026`。刚重连时独立 User 限额 Key 两侧均 503，无限额对照均 200。重连约 65 秒后两侧同一原 Key 均发送一次、各结算 `0.026`。逐笔核对了每侧五条费用记录及主体归属，四项反例均检出。[配对复算](../../management/testing/results/litellm-parity-20261114/round-294/redis-organization/verified.json) · [反例](../../management/testing/results/litellm-parity-20261114/round-294/redis-organization/candidate-counterexamples.json) |
| 3、4、5 待结算回放与幂等 | 第 285 轮写入方 `f7bb7171` 生成两笔在途终态，另加 1,026 条派生记录和一条坏记录。强停后 Redis AOF 还原 1,029 条，摘要与停机前一致。坏记录在场时，正式候选就绪和实际推理均返回 503，零上游且账务快照一致。移除坏记录后，1,028 条有效记录各入账一次。重复回放后，逐笔费用、预算窗口、日报和回执快照逐字节一致。两把原 Key 各恢复发送一次、各补记 `0.026`。生产备份和实际切换回退仍按独立门禁验收。[回放复算](../../management/testing/results/litellm-parity-20261114/round-294/pending-replay/verified-observations.json) |
| 3、4、5 Java 登出撤销 | 真实 Java 登出后，原 Key 仍在库，两条入口的缓存均已确认命中且未过期。`/responses` JSON 和 `/v1/responses` SSE 均返回 400，零上游、零费用、零 token。失败账务按原主体入账，独立复算核对组织、Team、用户及 Tag 日报。传输恢复后 Java 原工作进程完成原 Key 清理，六个反例均检出。[撤销复算](../../management/testing/results/litellm-parity-20261114/round-294/product/java-native-priority-verified.json) · [反例](../../management/testing/results/litellm-parity-20261114/round-294/product/java-counterexamples.json) |
| 3、5 Desktop 停止与续聊 | 真实 Electron 和固定 Codex app-server 的两条并发流中，唯一的 `turn/interrupt` 指向所选线程和 turn，后台流正常完成。2,315 毫秒时确认所选流预算预占释放。两条原线程均可续聊，渲染重载与 Main 冷重启读取历史均零重放，原 Key 和两个有效期保留，旧执行路径写入为零。[停止续聊复算](../../management/testing/results/litellm-parity-20261114/round-294/product/desktop-stop-verified.json) · [产品联验报告](../../management/testing/results/litellm-parity-20261114/round-294/product/report.md) |
| 3、5 Java 撤权、调岗与 Desktop 普通聊天 | 在供应商重试等待期撤权，HTTP 400，总计仅首次发送，失败记录零费用、零 token。计数的两个产品别名在凭据等待期间撤权均 400、零发送，恢复后均 200、各发送一次并返回 19 token，费用及日报不变。在途请求与调岗后请求各结算一笔，分别归原 Team 和目标 Team，原 Key 和 Java 会话保留。普通 Desktop 聊天经实际 Renderer 获取原生响应，旧执行链写入为零。[撤权和归属复算](../../management/testing/results/litellm-parity-20261114/round-294/product/writer-tree-verified.json) · [已通过用例](../../management/testing/results/litellm-parity-20261114/round-294/product/verified-first-four.json) |
| 3、5 Desktop 工具及 Java CSV | 同镜像的六项产品联验全部通过。批准命令执行一次，结果进入原线程续聊。拒绝命令时零执行、零工具结果、零额外模型请求。重启后的普通聊天沿用原 Key，旧执行写入为零。CSV 空结果和 10,000 行与网关逐字节一致，超 10,000 行或 4 MiB 均返回 413，导出等待时会话撤销和组织范围变化分别返回 401、409。[六项联验复算](../../management/testing/results/litellm-parity-20261114/round-294/product/verified.json) |
| 5 正式候选空库部署 | 用生产 Compose 和部署 CLI 从空库启动，七个服务均健康，企业许可未配置。管理入口、网关 TLS 与就绪状态、预算表结构、Hook 对不可信 HTTPS 的拒绝以及启动后的模块表结构检查均通过，临时环境清理退出 0。[部署复算](../../management/testing/results/litellm-parity-20261114/round-294/deployment/verified.json) |
| 2、7 关闭态原生对照 | 正式候选与批准开源根各通过相同的 9 项用例，零跳过。覆盖原生 Key 生命周期及顶层 Tags 拒绝、无许可时拒绝原生组织管理、三条 Responses 流式别名在两种断连配置下的行为、各自计数别名的原生鉴权和供应商结果，以及首个流错误保留刷新后的响应头。两侧各用独立空库，共用候选依赖、Prisma schema 和已核对构建输入的 Rust 扩展。候选加载镜像内代码，开源侧加载批准提交的归档。[配对复算](../../management/testing/results/litellm-parity-20261114/round-294/close-state/verified.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-294/close-state/evidence.sha256) |
| 1、2、6 Key 与 Responses 接点复核 | 已核对 Key 签发与改绑事务、撤销脱敏、Responses 创建与计数策略、发送前授权和响应 ID 签发的保留依据。补跑批准开源提交自带的 74 项 Key 预算规则及 23 项预算端点用例，正式候选与批准根在禁网并使用测试替身的条件下逐项通过，零跳过。[接点复核](litellm-enterprise-core-wiring-inventory.md#第-294-轮正式候选的接点复核) · [预算配对复算](../../management/testing/results/litellm-parity-20261114/round-294/native-budget-policy/verified.json) |
| 1、2、5、6、7 继续核对的门禁 | 逐处核对核心保留接线和回归证据。固定参考及批准开源根仍需覆盖各自适用的完整矩阵。生产存量迁移、账务写入切换和回退仍需匹配的生产备份、独立账务来源和演练证据。 |

第 285、294 轮逐 Key 复算将稳定的内部错误分类差异定位到热 Key 的 `/v1/responses`。两轮候选各记 `ConnectError` 2 笔、`DBLookupDeadlineExceeded` 1 笔，参考各记 `ConnectError` 3 笔，两侧热 Key 的 3 笔失败均保留归属。停库中的热请求耗时，候选为 5.164 秒和 4.050 秒，参考为 27.119 秒和 25.180 秒。公开失败响应无调用 ID，持久错误只能按 Key 归组。§5.6 独立调研只需定位热 Key 的失败阶段和错误归类。详细就绪探针及一笔冷入口归属只在第 294 轮出现差异，继续按原采样时点配对观察。[热冷分组复算](../../management/testing/results/litellm-parity-20261114/round-294/postgres/warm-lane-comparison.json) · [第 294 轮原始复算](../../management/testing/results/litellm-parity-20261114/round-294/postgres/verified.json)

### 第 276 轮正式候选 `84c95a35` 分项结果

| 验收项 | 同镜像证据与状态 |
| --- | --- |
| 1 入口与函数 | Key 查询 41 组严格样本中匹配 38 组。其余三处来自重复签发同一别名，候选按 Java 会话合同只落一条。共享供应商账户的托管资源仍缺租户隔离证据。[Key 配对](../../management/testing/results/litellm-parity-20261114/round-276/key-list/independent-change.log) |
| 2 固定版本配对 | Key 全对象和鉴权配对新增 17 个匹配。可信 Tag 指定键的正常与 GET 受限各 11 组公开样本匹配。可信 Tag 查询 35 组、组织日报 11 组、费用查询投影 34 组及鉴权 13 组匹配。两条 Responses 的 SSE 读超时、主动断开及 28 组缓冲终态费用匹配，凭据管理 8 个样本、改价及模型删除 14 个样本和分时计价 14 个样本匹配。两种顶层缓存 TTL 配置的 48 组同镜像配对通过，仍开放的故障和回读差异见下文。[Redis 配对](../../management/testing/results/litellm-parity-20261114/round-276/redis-scoped-budget/verified-alignment.log) · [费用配对](../../management/testing/results/litellm-parity-20261114/round-276/formal/jobs/spend-compare.OTsGFl/comparison.json) · [核心基线](../../management/testing/results/litellm-parity-20261114/round-276/formal/baseline-core-verification.log) · [SSE 复算](../../management/testing/results/litellm-parity-20261114/round-276/timeout-independent.json) |
| 3 权限、计费、并发与故障 | 628 项真实 PostgreSQL／Redis 回归通过。真实 Java 登出后，两条 Responses 热缓存请求各返回 400，零发送、零费用和零 token。原工作进程在删除通道恢复后清理原 Key，期间无新推理。Redis 指定键 GET 受限时，两侧各 6 次拒绝逐笔均为零发送、零费用和零 token。[Redis 原始账务](../../management/testing/results/litellm-parity-20261114/round-276/redis-scoped-budget/raw-accounting.log) · [实库复算](../../management/testing/results/litellm-parity-20261114/round-276/formal/storage-independent-comparison.json) · [撤销对照](../../management/testing/results/litellm-parity-20261114/round-276/formal/jobs/java-revocation.cAo5AS/java-native-priority-verified.json) |
| 4 修复前后与反例 | 第 146 轮两条热缓存样本均返回 200，各记 15 token。当前正式镜像的两条拒绝均为 0 token。六个撤销、六个 Redis 指定键和五个 Key 投影反例均检出。[Redis 反例](../../management/testing/results/litellm-parity-20261114/round-276/redis-scoped-budget/counterexamples.log) · [撤销反例](../../management/testing/results/litellm-parity-20261114/round-276/formal/java-counterexamples.log) · [Key 反例](../../management/testing/results/litellm-parity-20261114/round-276/key-list/negative-controls-development.json) |
| 5 同一正式镜像 | 4,717 个冻结文件、静态检查、已安装源码、生成的 Prisma schema 和迁移 SQL 均已核对。六项产品联测及七服务空库部署通过，Desktop 停止后在 2,943 毫秒释放所选流的预占。三组独占推理负载通过，每组每侧结算 448 笔。Tag 和组织日报的 12,000 行负载各有 120 次查询响应匹配。生产原地替换仍需匹配备份与独立财务证据。[产品复算](../../management/testing/results/litellm-parity-20261114/round-276/formal/verify-products.log) · [空库部署](../../management/testing/results/litellm-parity-20261114/round-276/formal/deployment/exit.txt) · [镜像核验](../../management/testing/results/litellm-parity-20261114/round-276/formal/verify-image-inputs.log) · [推理性能核验](../../management/testing/results/litellm-parity-20261114/round-276/performance-verified.log) |
| 6 接点及职责 | Key 查询与分页复用开源原生管理入口。Master 门禁和原有 Java 别名唯一约束继续适用。[冻结差异](../../management/testing/results/litellm-parity-20261114/round-276/formal/frozen-source-candidate.patch) |

六组路由拓扑的 120 个样本匹配实际发送、HTTP 状态、终态、用量、每侧 200 笔费用与可信日报。严格比较保留 9 个 Key 消费头、8 个供应商 Cookie 头及六组持久预算窗口差异。固定参考本轮有 12 个 Key 消费头与历史归档不同。[逐笔账务复算](../../management/testing/results/litellm-parity-20261114/round-276/formal/topologies/independent-accounting.json) · [严格比较](../../management/testing/results/litellm-parity-20261114/round-276/formal/topologies/broad-comparison.json)

Redis 硬断网的四种额度分组在断网期间应答匹配。额度充足组刚重连时，候选仍多发送一次并多结算 `0.026`，固定参考返回 503。两侧各停 PostgreSQL 约 45 秒后，冷 Key 和两种就绪探针均在 12 秒采样首次通过。热 Key 的首次成功为候选 20 秒、参考 12 秒，顺序与第 274 轮相反。参考有一笔冷 Key 拒绝保留了正确的主体归属，候选三笔均只保留 Key 指纹。两侧所有拒绝均零发送、零费用和零 token。第 7 节整体尚未验收。[硬断网复算](../../management/testing/results/litellm-parity-20261114/round-276/redis-missing-budget/comparison.json) · [停库复算](../../management/testing/results/litellm-parity-20261114/round-276/formal/postgres-timed-recovery/attribution-comparison.json) · [核验记录](../../management/testing/results/litellm-parity-20261114/round-276/report.md)

PostgreSQL 写入前断连与提交后回执丢失配对通过，各笔只结算一次。Redis 硬断线与保持 TCP 的暂停在恢复后约 0.1 秒和 10 秒采样仍不同，每组候选多发送两次，多结算 `0.052`。约 65 秒采样两侧均恢复。[提交回执](../../management/testing/results/litellm-parity-20261114/round-276/formal/jobs/postgres-commit-ack.oufKtS/independent-verification.json) · [硬断线窗口](../../management/testing/results/litellm-parity-20261114/round-276/formal/jobs/redis-recovery-window.4WOF7o/independent-verification.json) · [保持 TCP 的暂停](../../management/testing/results/litellm-parity-20261114/round-276/formal/jobs/redis-held-pause.COciuX/independent-verification.json)

真实 Java 部门改名零发送，保留原 Tag、月度预算及两笔历史费用，续聊按原 Tag 结算一次。两种响应 ID 配置的 56 个终态样本在公开响应、逐笔费用、原始诊断字段和可信日报上匹配。严格比较保留固定参考额外生成的 User-Agent 诊断日报，遵循 §1.3 的可信 Tag 合同。[部门改名复算](../../management/testing/results/litellm-parity-20261114/round-276/java-rename/independent.log) · [终态独立复算](../../management/testing/results/litellm-parity-20261114/round-276/after/independent-verification.json)

跨版本 Redis AOF 的 1,029 条测试积压完成坏记录阻断、排空及重复回放检查，两组织各有 515 笔费用和回执，重放未增加费用。默认 Key 缓存到期后的分批入账仍相差一个二进制浮点步长。组织和 User 月度余额的 8 次首次回读相差一笔费用，最终余额、逐笔费用和可信日报匹配。[积压复算](../../management/testing/results/litellm-parity-20261114/round-276/formal/writer-independent-accounting.json) · [Key 消费头](../../management/testing/results/litellm-parity-20261114/round-276/key-spend-default/independent-accounting.json) · [月度回读](../../management/testing/results/litellm-parity-20261114/round-276/monthly-readback/independent-accounting.json)

普通日界和闰日分别通过 12 组实库配对，公开日报与持久日期按 UTC 分布一致。组织和 User 预算交换的停库配对均采集完整，冷 Key 首次成功和失败分类仍不同，候选的拒绝均零发送、零费用，逐笔回执齐全。不设预算的 Redis 指定费用键读取故障通过 9 组，公开状态、发送、费用和日报全部匹配。[日界复算](../../management/testing/results/litellm-parity-20261114/round-276/calendar-independent-accounting.json) · [预算交换](../../management/testing/results/litellm-parity-20261114/round-276/postgres-budget-swap/independent-accounting.json) · [不限额读取故障](../../management/testing/results/litellm-parity-20261114/round-276/redis-uncapped/independent-strict.json)

隔离采集的原生 Redis 指标显示，额度充足时固定参考单次断网请求的读缓存、增量操作和请求批处理产生 5 次连接失败，另有 1 次超时，参考打开熔断。候选 1 次连接失败、1 次超时，未打开熔断。额度耗尽时两侧均未熔断。四条运行分道的公开响应和账务与未启用指标的实测一致，参与准入的具体键及作用仍需证据。[Redis 熔断指标复算](../../management/testing/results/litellm-parity-20261114/round-276/redis-breaker-attribution/metrics-comparison.json)

顶层缓存 TTL 的本轮固定参考运行与正式候选在两种配置均匹配。两种配置各 24 组、24 次命中、零提前拒绝，设置默认 TTL 时每侧计费 32 次，未设置时每侧计费 40 次。20 份原始记录通过哈希复核。[TTL 配对](../../management/testing/results/litellm-parity-20261114/round-276/ttl-fixed-reference/verified.json) · [本轮最终证据清单](../../management/testing/results/litellm-parity-20261114/round-276/section7-final-evidence.sha256)

#### 第 277 轮可信 Tag 分段与在途验证

沿用同一候选和固定参考。Redis 正常时，参考在发送前读有效额度 Tag、批量读六类费用键并对该 Tag 做一次增量。缺少 `input` 时，单独抬高无上限组织的缓存费用，两侧仍返回 400。只抬高启用额度的 Tag 缓存费用，参考返回 422，候选返回 400，PostgreSQL 消费均保持 `0.026`。真实预占 `0.07` 时，候选和参考在预占前、期间、结算后依次返回 400、422、400，三次均零发送、零费用、零 token。各侧只结算合规请求一次 `0.026`。422 的浮点文案、缓存值影响和 Redis 重连熔断仍有差异。[分段与在途报告](../../management/testing/results/litellm-parity-20261114/round-277/report.md) · [机器核验](../../management/testing/results/litellm-parity-20261114/round-277/evidence.sha256)

#### 第 278 轮 Redis 断线命令归因

沿用同一候选和固定参考。实际断网和 Redis 命令中继在四组运行的公开响应、逐笔费用、断线指标及早期恢复熔断状态一致。额度充足时，参考先在有效可信 Tag 的 GET 超时，再失败一次六类费用键 MGET、三次同一 Tag GET 和一次同一 Tag 的增量及过期设置，进入 60 秒熔断。候选两次 PING 失败后未熔断。断线期间两侧均为 503、零发送、零费用和零 token。刚恢复时，候选的独立限额 Key 返回 200 并结算 `0.026`，参考返回 503。额度耗尽时，参考在第二次同一 Tag GET 后返回 422，候选两次 PING 后返回 422，两侧均未熔断。Redis 重连差异仍开放。[故障报告](../../management/testing/results/litellm-parity-20261114/round-278/report.md) · [独立复算](../../management/testing/results/litellm-parity-20261114/round-278/independent-attribution.json) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-278/evidence.sha256)

#### 第 279 轮 有额度零消费的 Redis 熔断对照

同一候选和固定参考分别在可信 Tag 额度为 `200`、已有消费 `0.026` 和零消费下验证。参考有消费时最后尝试回填同一 Tag 的 `0.026`。零消费时未发出增量，最后一次失败仍是读取同一 Tag，两组参考都因 1 次超时及 5 次连接失败进入 60 秒熔断。候选两组均未熔断。断线请求均返回 503、零发送、零费用和零 token。刚恢复时，候选两组各放行一个独立限额 Key 并结算 `0.026`，参考均返回 503。两侧不限额对照均放行。冻结镜像内的隔离夹具证实批准开源根的计数读取和初始化接点可在两种消费状态下触发原生熔断。正式网关的计数器接入和重连差异仍待验证。[本轮报告](../../management/testing/results/litellm-parity-20261114/round-279/report.md) · [独立复算](../../management/testing/results/litellm-parity-20261114/round-279/redis-fresh-tag-fault/independent-verification.json) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-279/evidence.sha256)

#### 第 280 轮 Redis Tag 额度的网关接入实验

临时冻结源码构建实验镜像 `e8f20e34`。可信 Tag 有正额度时复用原生读取、请求批读和计数器初始化。有效及缺失 `input` 分别配对有消费和零消费，四组独立复算均通过。断线和刚重连时有预算的请求两侧均为 503，零发送、零费用、零 token。不限额对照均放行。两侧均因 1 次超时和 5 次连接失败打开 60 秒熔断，每组各发送并结算两笔共 `0.052`。实验故障批读限定同一 Tag，参考批读覆盖六类键。有消费参考仍观测到费用回填。正式验收仍需组织和 User 额度、实际断网及暂停、完整恢复窗口和原有账务及撤销门禁。[实验报告](../../management/testing/results/litellm-parity-20261114/round-280/report.md) · [独立复算](../../management/testing/results/litellm-parity-20261114/round-280/independent-verification.json)

#### 第 281 轮 单独组织和 User 额度的 Redis 故障归因

两类额度分别在其余维度无上限、已有消费 `0.026` 的条件下配对。固定参考均由五类费用键的 MGET 超时开始，对当前额度键执行多次 GET 和一次 SET，1 次超时及 5 次连接失败后打开 60 秒熔断。实验镜像两组各两次 PING 后未熔断。刚重连时，固定参考两组均拒绝独立 User 限额 Key，实验镜像均放行，各多记该 User 一笔 `0.026`。仅组织限额组中，固定参考还在命令中继故障期间放行一次原 Key，两侧合计各 `0.078`，费用归属不同。仅 User 限额组断线时两侧均拒绝，实验镜像合计 `0.078`，固定参考 `0.052`。拒绝均零发送、零费用、零 token。第 276 轮直接断网另有 `10000` 上限的 User 和 Tag，不能据此判定仅组织额度的直接断网行为。[本轮报告](../../management/testing/results/litellm-parity-20261114/round-281/report.md) · [独立复算](../../management/testing/results/litellm-parity-20261114/round-281/subject-traces/independent-verification.json) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-281/evidence.sha256)

#### 第 282 轮 组织单限额与叠加 User 限额的断网对照

同一固定参考，保持组织上限 `200`、已结算 `0.026` 及可信 Tag 无上限。仅组织限额时，直接断网与命令中继故障均放行原请求并按原组织多结算 `0.026`。给原 User 增加 `10000` 的上限后，两种故障下原请求均为 503，零发送、零费用和零 token。四组都开启 60 秒熔断，刚重连的独立 User 限额 Key 均为 503，不限额对照始终成功。两种故障分别核对了 Redis 持续运行、网络状态、账务归属和拒绝零额记录。隔离实验未改变候选准入，第 7 节有额度请求的重连门禁仍开放。[本轮报告](../../management/testing/results/litellm-parity-20261114/round-282/report.md) · [独立复算](../../management/testing/results/litellm-parity-20261114/round-282/organization-controls/independent-verification.json) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-282/evidence.sha256)

#### 第 283 轮 Redis 恢复窗口与真实 Java 撤销复验

冻结实验镜像 `864b6ad3`。直接断网与保持 TCP 的 Redis 暂停都在故障、刚恢复及恢复后 10 秒返回 503，在 65 秒采样恢复。每组每侧发送两次，共结算 `0.052`，三笔拒绝均保留主体归属及零费用、零 token。仅 User 有上限的中继故障组全部匹配。仅组织有上限时，两侧刚重连均拒绝独立限额 Key，固定参考在断线期间多放行原请求一次、多结算 `0.026`，此差异仍开放。[恢复窗口独立复算](../../management/testing/results/litellm-parity-20261114/round-283/independent-verification.json)

同镜像的可信 Tag 指定键正常和 GET 受限各 11 个公开样本匹配。正常和故障每侧分别发送 7 次和 5 次，结算 `0.182` 和 `0.130`。故障每侧 6 笔拒绝无上游发送、费用和 token，候选回填限定 Tag 和预算月份。真实 Java 撤销后，原 Key 仍存在且两条缓存仍有效，两条 Responses 均返回 400，无上游发送、费用和 token，六个证据反例均检出。[ACL 独立复算](../../management/testing/results/litellm-parity-20261114/round-283/independent-verification.json) · [Java 独立复算](../../management/testing/results/litellm-parity-20261114/round-283/java/revocation.QxgxsC/java-native-priority-verified.json) · [撤销反例](../../management/testing/results/litellm-parity-20261114/round-283/java/counterexamples.json)

实库回归 626 项通过、2 项失败。同额并发结算时，Redis 正常分支多读一次数据库，Redis 失败分支将已经耗尽的额度报成 503，预期为 422。第 7 节整体仍开放。[本轮报告](../../management/testing/results/litellm-parity-20261114/round-283/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-283/evidence.sha256)

#### 第 284 轮并发结算回归修正

冻结实验镜像 `0e131f4c`，恢复常规 Redis 协调与授权读取的原有顺序。有可信主体的原生 Redis 路径在账本版本或 Key 失效发生变化时重读授权快照，Redis 故障时继续按已确认费用判断耗尽。8 项定向回归通过，覆盖第 283 轮的两项失败及新增的 Key 失效和缓存编码用例。扩大通用缓存读取接口产生 11 项新类型诊断，本实验版本未达到静态门禁。[本轮报告](../../management/testing/results/litellm-parity-20261114/round-284/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-284/evidence.sha256)

#### 第 285 轮 Redis 准入回归复验

冻结镜像 `f7bb7171` 将 Redis 准入读取收窄为带命名空间和原生熔断的指定键 GET，月度额度与结算仍由 PostgreSQL 账本负责。静态检查通过，开源基线无新增类型诊断。632 项实库回归包含第 276 轮全部 628 项和新增的 4 项。第 283 轮失败的两项同额并发结算用例均通过。[实库独立复算](../../management/testing/results/litellm-parity-20261114/round-285/storage/verification.json)

直接断网和保持 TCP 的暂停各五个样本匹配。两侧均在故障、刚恢复和恢复后 10 秒返回 503，65 秒恢复，每组每侧实际发送两次、结算 `0.052`。仅 User 限额配对匹配。仅组织限额故障期间，固定参考多一次发送、结算 `0.026`，候选按合同要求在无法可靠落实额度时拒绝，第 292 轮补充配对及差异决定。[Redis 独立复算](../../management/testing/results/litellm-parity-20261114/round-285/independent-verification.json)

可信 Tag 指定键 ACL 的正常和 GET 受限各 11 个样本匹配，6 个证据反例均检出。真实 Java 撤销时，原 Key 和两条热缓存仍有效，`/responses` 和 `/v1/responses` 均返回 400，分别记零发送、零费用、零 token，并检出 6 个撤销反例。[ACL 独立复算](../../management/testing/results/litellm-parity-20261114/round-285/acl/independent-pairs-verification.json) · [真实撤销独立复算](../../management/testing/results/litellm-parity-20261114/round-285/java/revocation.6NUPS2/java-native-priority-verified.json)

PostgreSQL 暂停约 45 秒后，两侧冷热入口和两种就绪探针均在 12 秒采样首次返回 200。各结算 11 笔、共 `0.286`，6 笔拒绝均零发送、零费用、零 token，冷热失败归属匹配。候选的 `ConnectError` 和 `DBLookupDeadlineExceeded` 分别为 4 和 2 笔，固定参考为 5 和 1 笔，分类差异继续开放。洁净室镜像审计通过，核对冻结文件、基础镜像层、安装的账本及缓存模块、Prisma schema、迁移 SQL 和 Rust 扩展。[停库独立复算](../../management/testing/results/litellm-parity-20261114/round-285/postgres/verified.json) · [镜像审计](../../management/testing/results/litellm-parity-20261114/round-285/formal-audit/image-audit.json) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-285/evidence.sha256)

第 286 轮继续使用同一候选和固定参考，Tag 日报 35 个、组织日报 11 个样本全部匹配。两组隔离运行及四个项目的清理均已复核。[日报配对及独立复算](../../management/testing/results/litellm-parity-20261114/round-286/report.md)

#### 第 292 轮仅组织限额故障配对

复用第 285 轮的封存输入，在开发镜像 `03ceb601` 和固定参考 `19240492` 上串行启动隔离的 PostgreSQL、Redis 和合成上游。两侧组织额度均为 200，无 Tag 或原请求 User 限额，断线前各记 `0.026`。独立复算确认 Redis 中继在请求窗口内实际超时、断连，两侧均打开 60 秒熔断。断网有效请求候选 503、零发送和零用量，参考 200、一次发送和 `0.026`。刚重连 3 至 6 毫秒时，独立 User 限额 Key 两侧均 503、零发送和用量，无限额对照均 200、发送一次。每侧四条费用行及主体归属均已核对，候选总费用 `0.052`，参考 `0.078`。[封存输入](../../management/testing/results/litellm-parity-20261114/round-285/subjects/inputs.sha256) · [本轮独立复算](../../management/testing/results/litellm-parity-20261114/round-292/independent-verification.json)

第 281、285、292 轮重现同一断线差异。验证侧第 282 轮另以参考镜像确认物理断网也会放行，给原请求加 User 限额则两种故障均返回 503。候选必须能执行预算约束才可放行。Redis 还保存 PostgreSQL 未提交的待结算费用，单凭已入账余额不能确认可用额度。依据第 1.3 节按合同差异记录，结论来自公开响应、Redis 命令和实库账务。正式候选的物理断网、原 Key 恢复和两组织积压回放见第 294 轮分项。[固定参考对照](../../management/testing/results/litellm-parity-20261114/round-282/report.md) · [正式候选报告](../../management/testing/results/litellm-parity-20261114/round-294/report.md)

### 第 274 轮正式候选 `02dbc601` 分项结果

| 验收项 | 同镜像证据与状态 |
| --- | --- |
| 1 入口与函数 | Key 查询 41 组严格配对中 21 组匹配、20 组有差异。13 组筛选、排序与分页在核对行标识和分页计数时匹配。共享供应商账户的托管资源仍缺租户隔离证据。[Key 配对](../../management/testing/results/litellm-parity-20261114/round-274/key-list/comparison.json) |
| 2 固定版本配对 | 可信 Tag 指定键正常与读取受限各 11 个公开样本匹配。可信 Tag 查询 35 组、组织日报 11 组、费用查询 34 组和鉴权控制 13 组匹配。两条入口的 SSE 读超时、主动断开、28 组缓冲终态费用、凭据绑定及价格窗口通过。六组拓扑的 120 个请求在发送、终态和每侧 200 笔费用上匹配。仍有 9 个 Key 消费头、8 个 Cookie 头和持久月度预算记录差异。本轮参考的 18 个 Key 消费头与历史采集不同。[Redis 配对](../../management/testing/results/litellm-parity-20261114/round-274/redis-scoped-budget/verified-alignment.log) · [费用对照](../../management/testing/results/litellm-parity-20261114/round-274/formal/jobs/spend-compare.SYXrcP/comparison.json) · [SSE 复算](../../management/testing/results/litellm-parity-20261114/round-274/timeout-evidence.log) · [拓扑对照](../../management/testing/results/litellm-parity-20261114/round-274/formal/topologies/broad-comparison.json) |
| 3 权限、计费、并发与故障 | 真实 PostgreSQL／Redis 的 628 项回归通过。Redis 指定键限制下，6 次拒绝逐笔核对均为零上游发送、零费用和零 token。断网缺输入的四种额度结果匹配，额度充足组刚重连时候选多发送一次，差额 `0.026`。真实 Java 登出、原 Key 仍存在且两条入口的缓存仍有效时，两条请求均返回 400，零发送、零费用和零 token。故障恢复后原工作进程清理 Key，期间没有新推理。实际停库约 45 秒，两侧拒绝均无发送、费用或用量，热 Key 与公开就绪的恢复采样及失败分类仍有差异。[实库](../../management/testing/results/litellm-parity-20261114/round-274/formal/storage-dispatch.log) · [Java 联测](../../management/testing/results/litellm-parity-20261114/round-274/formal/jobs/java-revocation.XVak84/product-LOGOUT_REJECTION/replay.log) · [Redis 断网及重连](../../management/testing/results/litellm-parity-20261114/round-274/redis-missing-budget/comparison.json) · [PostgreSQL 恢复](../../management/testing/results/litellm-parity-20261114/round-274/formal/postgres-timed-recovery/comparison.json) |
| 4 修复前后与反例 | 可信 Tag 指定键故障和热缓存撤销各 6 个篡改反例均检出。第 271 轮修复对照及第 146 轮撤销修复前的两个热缓存样本已核验。历史样本均返回 200 并各记 15 token，本轮真实撤销样本均返回 400 并各记 0 token。[Tag 反例](../../management/testing/results/litellm-parity-20261114/round-274/redis-scoped-budget/counterexamples.log) · [撤销逐笔对照](../../management/testing/results/litellm-parity-20261114/round-274/formal/jobs/java-revocation.XVak84/java-native-priority-verified.json) · [撤销反例](../../management/testing/results/litellm-parity-20261114/round-274/formal/jobs/java-revocation.XVak84/java-counterexamples.json) |
| 5 同一正式镜像 | 4,716 个冻结文件、安装源码、Prisma schema 和生成的迁移 SQL 核验通过。六项真实产品联测及七服务空库部署通过，Desktop 停止后在 2,539 毫秒释放选中流预算。两项日报各以 12,000 条明细通过性能对照，三组推理负载各每侧结算 448 笔，通过并发门槛。生产原地替换仍需匹配备份和独立财务证据。[镜像与源码](../../management/testing/results/litellm-parity-20261114/round-274/formal/verify-image-inputs.log) · [联测制品](../../management/testing/results/litellm-parity-20261114/round-274/formal/recovered-product/rebuilt-product-artifacts.sha256) · [产品复算](../../management/testing/results/litellm-parity-20261114/round-274/formal/verify-products.log) · [部署结果](../../management/testing/results/litellm-parity-20261114/round-274/formal/deployment/exit.txt) · [性能复算](../../management/testing/results/litellm-parity-20261114/round-274/performance-verified.log) |
| 6 接点及职责 | 与第 272 轮冻结版本相同，Tag 指定键读权限受限时复用协调 Redis，逐笔费用、用量及日报由原有 PostgreSQL 账本结算。[冻结差异](../../management/testing/results/litellm-parity-20261114/round-274/formal/frozen-source-candidate.patch) |

PostgreSQL 提交回执丢失、1,029 条跨版本 Redis AOF 积压、普通日界与闰日，以及真实 Java 部门改名均通过独立核验。Redis 硬断网和 TCP 暂停后的早期恢复有额外发送与费用。两种顶层缓存 TTL 设置的 48 组样本与第 170 轮封存的固定参考匹配。Key 消费头的浮点累加和组织、用户月度额度的首次公开余额仍有差异，逐笔费用及可信日报匹配。第 7 节整体尚未验收。[提交回执](../../management/testing/results/litellm-parity-20261114/round-274/formal/jobs/postgres-commit-ack.Fvgixi/verification.log) · [积压复算](../../management/testing/results/litellm-parity-20261114/round-274/formal/backlog-recovered-writer/verified-observations.json) · [TTL 复算](../../management/testing/results/litellm-parity-20261114/round-274/formal/cache-ttl/verified.json) · [Key 消费头](../../management/testing/results/litellm-parity-20261114/round-274/key-spend-default/verified-observations.json) · [月度回读](../../management/testing/results/litellm-parity-20261114/round-274/monthly-readback/verification.log) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-274/section7-recovered-evidence.sha256)

### 第 272 轮正式候选 `63135e16` 分项结果

| 验收项 | 同镜像证据与状态 |
| --- | --- |
| 1 入口与函数 | Key 列表及详情配对待采集，共享供应商账户的托管资源仍缺租户隔离证据。 |
| 2 固定版本配对 | 费用、日报、推理拓扑与协议回放待采集。 |
| 3 权限、计费、并发与故障 | 真实 Redis 指定键的正常与读权限受限配对先执行，真实 Java 热缓存撤销和其他故障配对待采集。 |
| 4 修复前后与反例 | 参考及第 271 轮开发配对作为修复对照，第 272 轮同镜像反例待采集。 |
| 5 同一正式镜像 | 4,716 个冻结文件、静态检查、构建与镜像安装审计通过，实库、性能、产品和空库部署待采集。生产原地替换仍需匹配备份与独立财务证据。[冻结复算](../../management/testing/results/litellm-parity-20261114/round-272/formal/independent-frozen-source.json) · [镜像审计](../../management/testing/results/litellm-parity-20261114/round-272/formal/verify-image-inputs.log) |
| 6 接点及职责 | 额度读权限受限时，Tag 与预算月的临时准入状态复用协调 Redis，逐笔费用、用量及日报统一由原有 PostgreSQL 账本结算。[冻结差异](../../management/testing/results/litellm-parity-20261114/round-272/formal/frozen-source-candidate.patch) |

### 第 268 轮正式候选 `db4c6d1b` 分项结果

| 验收项 | 同镜像已取得证据 | 开放差异或缺证 |
| --- | --- | --- |
| 1 入口与函数 | Key 列表的 13 组筛选分页、四组缩减投影、13 组搜索、六组详情和页参数均与固定参考匹配。详情复用原生开源入口。[Key 证据](../../management/testing/results/litellm-parity-20261114/round-268/key-list/comparison.json) | Key 列表全对象字段、重复别名及部分鉴权正文。共享供应商账户的托管资源仍需租户隔离证据。 |
| 2 固定版本配对 | 34 项费用查询、13 项费用鉴权、35 项 Tag 日报、11 项组织日报均与固定参考匹配。六组推理拓扑的 120 个请求在实际发送、终态和每侧 200 笔费用上匹配。真实读超时、主动断开与 28 个缓冲终态样本通过同镜像配对。[核心复算](../../management/testing/results/litellm-parity-20261114/round-268/completed-core.json) · [拓扑复算](../../management/testing/results/litellm-parity-20261114/round-268/products-topologies-verified.json) · [超时复算](../../management/testing/results/litellm-parity-20261114/round-268/timeout-evidence.json) | 拓扑仍有 19 个 Key 消费头、8 个 Cookie 及持久月度窗口差异。 |
| 3 权限、计费、并发与故障 | 真实 Java 撤销后，两条 Responses 入口各返回 400、零上游发送、零费用、零 token。PostgreSQL 提交前后丢失回执时两侧各结算四笔 `0.104`。跨版本 AOF 的 1,029 条积压完成阻断、清理与重复回放检查。[真实撤销复算](../../management/testing/results/litellm-parity-20261114/round-268/formal/jobs/java-revocation.0VGK3A/java-native-priority-verified.json) · [回执核验](../../management/testing/results/litellm-parity-20261114/round-268/formal/jobs/postgres-commit-ack.8NyRbu/comparison.json) · [积压核验](../../management/testing/results/litellm-parity-20261114/round-268/formal/backlog-recovered-writer/verified-observations.json) | 停库恢复时冷 Key 的首次通过相差一个采样点。Redis 硬断网与暂停恢复后，固定参考的 60 秒熔断期各多拒绝两次。拒绝均零发送和费用。第 158、162 轮待决定条件保留，指定键读权限故障的准入调整待实测。[停库恢复](../../management/testing/results/litellm-parity-20261114/round-268/formal/postgres-timed-recovery/comparison.json) · [断网恢复](../../management/testing/results/litellm-parity-20261114/round-268/formal/jobs/redis-recovery-window.KyUUMo/comparison.json) · [暂停恢复](../../management/testing/results/litellm-parity-20261114/round-268/formal/jobs/redis-held-pause.YB90G7/comparison.json) |
| 4 修复前后与反例 | 第 146 轮旧镜像的两条热缓存请求各为 200、15 token。第 268 轮复核拒绝六个撤销反例和五个 Key 查询反例。[撤销反例](../../management/testing/results/litellm-parity-20261114/round-268/formal/java-counterexamples.json) · [Key 查询反例](../../management/testing/results/litellm-parity-20261114/round-268/key-counterexamples.json) | 剩余差异按第 4 节追踪。 |
| 5 同一正式镜像 | 4,716 个冻结文件、静态检查、镜像审计、628 项实库回归通过。两个日报性能对照各使用 12,000 条明细，三组推理负载各每侧结算 448 笔，均通过门槛。六项产品和七服务空库部署通过。Desktop 从首轮宿主休眠造成的部署超时检查点补跑，同镜像实测 2,543 毫秒释放选中流预算。[性能复算](../../management/testing/results/litellm-parity-20261114/round-268/performance-verified.json) · [六项产品复算](../../management/testing/results/litellm-parity-20261114/round-268/formal/verify-products-retry.json) | 生产原地替换仍缺匹配备份和独立财务证据。 |
| 6 接点及职责 | Master 校验后，Key 指纹详情沿用原生开源读取；列表沿用单条 PostgreSQL 查询和原生页错误脱敏。[冻结差异](../../management/testing/results/litellm-parity-20261114/round-268/formal/frozen-source-candidate.patch) | 未验收分支见第 4 节。 |

### 第 261 轮正式候选 `5e483317` 分项结果

| 验收项 | 同镜像已取得证据 | 开放差异或缺证 |
| --- | --- | --- |
| 1 入口与函数 | 依第 4 节和函数索引按入口登记。组织筛选、排序和分页的 13 个 Key 列表样本一致。两条 Responses 路径均完成真实 Java 撤销后的热缓存复验。[函数索引](litellm-enterprise-behavior-parity-function-inventory.md) · [本轮记录](#第-261-轮正式候选的镜像与-key-按页查询复验) | 缩减投影、模糊查询、Master `/key/info` 及部分参数错误仍开放。共享供应商账户中的托管资源仍需租户隔离证据。 |
| 2 固定版本配对 | 34 项费用查询、13 项费用鉴权、35 项 Tag 日报、11 项组织日报对照通过。六组拓扑的 120 个样本在发送、终态和每侧 200 笔费用上匹配已验证的固定参考记录。已接受 SSE 的真实读超时和主动断开均通过同镜像复验。[拓扑与部署核验](../../management/testing/results/litellm-parity-20261114/round-261/products-topologies-verified.json) · [超时独立核验](../../management/testing/results/litellm-parity-20261114/round-261/timeout-evidence.json) | 六组严格配对涉及 19 个 Key 消费头、8 个供应商 Cookie 以及合同月度窗口。诊断 Tag 与可信 Tag 采用现行合同。 |
| 3 权限、计费、并发与故障 | 真实 Java 两入口撤销后均为 400、零发送、零费用、零 token。Desktop 在 2785 ms 实测释放所选流预占。45 秒实际停库期两侧各七次拒绝均零发送与费用，各结十笔 `0.260`。[本轮记录](#第-261-轮正式候选的镜像与-key-按页查询复验) | PostgreSQL 恢复先后及错误分类仍有差异。Redis 指定消费键读权限受限时参考两次提前拒绝，实际少结 `0.052`。第 158 轮空 `input:[]` 超时费用和第 162 轮首帧前断连预占待用户决定。[Redis 对照](#第-262-轮正式镜像的-redis-正常与读权限受限对照) |
| 4 修复前后与反例 | 第 146 轮修复前两次热缓存重放均为 200、各记 15 token，本轮真实 Java 撤销后均为 400。撤销和 Key 列表检查分别拒绝六个及五个篡改反例。组织筛选、分页与顺序已有旧镜像复现和修复后实库回归。[分页修复前后](#第-259-轮-key-列表组织筛选排序和页数修复) · [本轮反例](#第-261-轮正式候选的镜像与-key-按页查询复验) | 各剩余差异仍按第 4 节逐项登记。 |
| 5 同一正式镜像 | 源码和安装内容核验、628 项实库回归、六项真实产品联验、七服务空库部署、两项日报及三组推理性能通过。[本轮记录](#第-261-轮正式候选的镜像与-key-按页查询复验) | 完整配对尚未验收。生产原地替换仍需匹配的存量备份和独立财务证据。 |
| 6 接点及职责 | Key 列表继续由企业包的管理入口执行 Master 鉴权并由同一条 PostgreSQL 查询完成过滤、排序和分页。本轮复用原有存储、日志和回放链路。[分页修复](../../management/testing/results/litellm-parity-20261114/round-259/report.md) | 未验收分支见第 4 节。 |

### 第 133 轮候选 `d978b645` 分项结果

| 验收项 | 已通过或已取得证据 | 仍有差异或缺少证据 |
| --- | --- | --- |
| 1 入口与函数 | 第 4 节继续登记 85 项分支状态，函数索引包含原生入口反查。第 6.3 节按调用路径审查了 21 个原核心改动文件。[函数索引](litellm-enterprise-behavior-parity-function-inventory.md) | 暂缺同版证据的分支包括模板与嵌套资源归属、计数准备凭据期间撤权、配置切换后的护栏顺序和工具续聊。各入口状态见第 4 节和第 6.1 节。 |
| 2 固定版本配对 | 三组 Responses 的 52 个样本匹配全部逐样本字段，每侧 80 笔费用。六组拓扑的 120 个样本匹配实际发送、终态和每侧 200 笔费用，组织、Team、User 与可信 Tag 日报匹配。两条路径的四个流内限流和四个真实读超时样本均通过。[拓扑配对](../../management/testing/results/litellm-parity-20261114/round-133/headers/broad-comparison.json) · [流内限流配对](../../management/testing/results/litellm-parity-20261114/round-133/headers/revision-stream-edge-comparison.json) | 三组严格校验未通过。两组超时的诊断 Tag 缺逐 Tag 证据。计数组和六组拓扑有预算窗口差异。六组拓扑共有 19 个 Key 消费头及 8 个带前缀 Cookie 差异。冷却、费用开关、边界缓存与查询组合仍需逐场景核对。[已归因的 Tag 与窗口](../../management/testing/results/litellm-parity-20261114/round-133/headers/tag-window-comparison.json) · [计数组严格结果](../../management/testing/results/litellm-parity-20261114/round-133/headers/qualified-counters-strict.log) |
| 3 权限、计费、并发及故障 | 真实 Java 撤权及恢复、无 Hook 的 26 项预算配对、在途流失败与部分费用、真实 PostgreSQL／Redis AOF 恢复、重复回放和坏记录阻断均通过。已测旧版排空后可使用原 Key。[Java 联验](../../management/testing/results/litellm-parity-20261114/round-133/headers/revision-product-WRITER_TREE_HISTORY/replay.log) · [账务恢复](../../management/testing/results/litellm-parity-20261114/round-133/headers/revision-gateway-summary.json) · [坏记录恢复](../../management/testing/results/litellm-parity-20261114/round-133/headers/poison-summary.log) | 六项输入修复 Hook 和一项在途旧部门额度降零仍有准入差异，候选均零发送。带缓存字段的积压、其他 Redis 回执故障、其他存量格式和跨组织组合仍缺同版证据。[Hook 实际次数与发送次数](../../management/testing/results/litellm-parity-20261114/round-133/headers/budget-hook-invocations.json) |
| 4 反例与回归 | 第 132 轮原脚本接受两个关键反例，修订后六个反例均失败。SSE 费用头新增回归在旧源码上六项失败，最终冻结源码实库 485 项通过。[原脚本结果](../../management/testing/results/litellm-parity-20261114/round-133/old-verifier-negative-results.json) · [回归修复前](../../management/testing/results/litellm-parity-20261114/round-133/settlement/headers-before.log) · [回归修复后](../../management/testing/results/litellm-parity-20261114/round-133/settlement/headers-after.log) | 已确认差异仍按第 4 节逐项开放，修复前后的证据按各自镜像登记。 |
| 5 同版正式镜像 | 最终构建、普通 Desktop 与 Java 联验、并发停止、CSV、实库回切及单模型性能均绑定同一镜像。两侧在独立网络使用真实 PostgreSQL 和 Redis。[构建证明](../../management/testing/results/litellm-parity-20261114/round-133/headers/build.log) · [Desktop 联验](../../management/testing/results/litellm-parity-20261114/round-133/headers/revision-product-NORMAL/replay.log) · [CSV 联验](../../management/testing/results/litellm-parity-20261114/round-133/headers/product-csv/replay.log) · [性能门槛](../../management/testing/results/litellm-parity-20261114/round-133/headers/performance-summary.json) | 完整配对仍有缺口。多模型和混合负载暂无同版性能证据。存量升级的历史费用来源没有齐备，目前无原地替换验收。 |
| 6 接点及职责 | 送出前授权、部署范围、可信归属、预算及统一结算由企业包负责。复用原生费用日志缓存接口。原生 Router 试接在回退顺序、错误归属和逐笔费用上有差异，保留企业调度及每次实际发送前的复核。关闭企业接点的实套接字重连和 Redis 限额原生回归通过。[原生 Redis 回归](../../management/testing/results/litellm-parity-20261114/round-133/settlement/native-off-fixed-frozen.log) · [Router 试接](../../management/testing/results/litellm-parity-20261114/round-133/router-observer-tests.txt) | 共享接点的其余原生路径以第 6.3 节标注为准，配置重载后内建回调的顺序和 Redis 其他失败组合仍需验证。 |

### 第 134 轮正式候选 `fda87d11`

镜像 `sha256:fda87d11bf31c523bd5000ede8668f494b12f1f95fc3b32ed9e474ccc9368d45`，冻结提交 `148d026bc6eea3e2635b053cb3b0f9946ecaf871`，subtree `61219e8f7152cff561a98aba8a06eecd08ad117f`。通过正式构建校验和镜像标签核对。上一构建在获取固定 Prisma CLI 时出现连接重置，新候选已成功通过该步骤。[源码](../../management/testing/results/litellm-parity-20261114/round-134/final/revision-source.txt) · [正式构建](../../management/testing/results/litellm-parity-20261114/round-134/final/build.log)

| 验收项 | 已取得证据 | 待验或差异 |
| --- | --- | --- |
| 1、6 入口和职责 | 见 §6.4 的回调、护栏及限额接点。类型修订后的 24 个核心文件无新增诊断；独立企业检查通过。[核心类型](../../management/testing/results/litellm-parity-20261114/round-134/final/core-gate.log) | 原生 Router 调度差异仍未消除。模板及嵌套资源缺少可据以授权的归属证据；不能仅凭请求持有资源 ID 允许透传。 |
| 2 固定版本配对 | 两组超时的 48 个样本匹配实际发送、终态和每侧 72 笔含部署归属的费用。六组拓扑复验 120 个样本，匹配实际发送、终态、每侧 200 笔费用和全部日报主体。两类配对都核对三个可信 Tag 的金额、成功失败数和 token 数；原版另写两个诊断 Tag，适用 §1.3。[两组超时逐 Tag](../../management/testing/results/litellm-parity-20261114/round-134/final/verify-tag-pair.log) · [六组拓扑](../../management/testing/results/litellm-parity-20261114/round-134/final/broad-comparison.json) | 两组超时各有 23 个 Key 消费头差异；六组拓扑有 114 个 Key 消费头差异、其中 8 个响应还有供应商前缀 Cookie 差异。原版六组月度窗口表为零行，候选按合同写入组织、User 和 Tag，见 §6.4。 |
| 3、4 权限、计费和反例 | 正式冻结源码配合从该镜像提取的原生扩展，486 项实库通过。真实 Redis AOF 回执丢失、PostgreSQL 两种提交时点和前后反例见 §6.4。同版本正式镜像在暂停 PostgreSQL 后，强停 Redis 和网关，AOF 原字节恢复带缓存键的积压。旧版有积压时就绪 503；候选回放后金额、部署、三个可信 Tag、日报及 Key 均只结一次。重复回放前后账务相同，排空后旧版就绪 200、同 Key 可用。[冻结实库全量](../../management/testing/results/litellm-parity-20261114/round-134/final/frozen-storage/complete-source/with-compiled-wheel/full.log) · [带缓存字段的恢复与回切](../../management/testing/results/litellm-parity-20261114/round-134/final/cache-recovery-summary.json) | 排空回切的旧版新增一笔费用后，逐笔和各主体额度累计为 `0.052`，但 Key 累计仍为 `0.026`；不能据此验收 Key 消费跨版本一致或批准原地替换。待补真实存量来源及多组织跨版本回切组合。 |
| 5 同镜像产品联验 | 正式镜像及两个固定 Java、前端镜像通过普通 Desktop 流式聊天和退出后原 Key 零上游。真实 Java 模型撤权、恢复后同线程继续、在途调岗保留原账务归属、历史查询撤权通过。Desktop 并行双流中停止所选流，另一流继续完成，停后核对费用和额度，两条原线程均可恢复，包括一次冷启动。命令批准后只执行一次，工具结果送至候选；拒绝后零执行、零新增模型请求，冷启动后仍用原 Key 和线程。工具用例首跑的退出登录顺序已在测试夹具修正，同镜像复跑通过。[普通联验](../../management/testing/results/litellm-parity-20261114/round-134/final/revision-product-NORMAL/replay.log) · [撤权、恢复与调岗](../../management/testing/results/litellm-parity-20261114/round-134/final/revision-product-WRITER_TREE_HISTORY/replay.log) · [停止与继续](../../management/testing/results/litellm-parity-20261114/round-134/final/revision-product-BUDGET_CANCELLATION/replay.log) · [工具续聊](../../management/testing/results/litellm-parity-20261114/round-134/final/revision-product-COMMAND_TOOLS-after-logout-order/replay.log) | 工具场景仍缺成对逐笔费用及日报；其他输出阶段的断连和同镜像日志筛选仍开放。存量历史费用缺独立来源，原地替换未验收。 |
| 5 同镜像性能 | 多模型及 JSON/SSE 混合负载均通过并发 2、4、8 的 p95、吞吐量、SQL、连接数及排空门槛。两侧每个负载各发 448 次；两个部署各 224 次，逐笔费用 `0.026` 或 `0.072` 按部署匹配。混合负载另核对 224 条流的终态及用量。候选排空分别约 0.54、0.41 秒。[多模型](../../management/testing/results/litellm-parity-20261114/round-134/final/performance-multimodel.json) · [混合负载](../../management/testing/results/litellm-parity-20261114/round-134/final/performance-mixed.json) | 负载结果涵盖此配置和两种价格。逐场景行为配对仍按第 2 项独立判断。 |

### 第 135 轮正式候选 `adc14d1c`

镜像 `sha256:adc14d1cd6da7cd85c4bf133dea1de8e4318dc14b3eeb086beca7b055084d2b9`，冻结提交 `7e25e9da4d231ae03e2675548d67f3d0fd63590e`，subtree `1879476ec2effa5d733f67261433d1b04306eb07`。[冻结来源](../../management/testing/results/litellm-parity-20261114/round-135/revision-source.txt) · [正式构建](../../management/testing/results/litellm-parity-20261114/round-135/build.log)

| 验收项 | 已取得证据 | 待验或差异 |
| --- | --- | --- |
| 2、4 Key 消费头 | 默认和 8 秒 TTL 各四次调用。第 134 轮热 Key 的 SSE 头为 `0.026`，固定原版为 `0`；第 135 轮修复后为 `0`。8 秒配置到期后两侧都读到已入账 `0.052`；默认配置的同一失败请求在热缓存内仍为 `0`，独立 Key 的 JSON 头均为 `0.026`。状态、发送、SSE 终态、逐笔费用和三个可信 Tag 日报与原版匹配。[修复前后配对](../../management/testing/results/litellm-parity-20261114/round-135/spend-visibility-pairs.json) | 六组拓扑剩 19 个消费头差异。固定原版同配置两次运行也有 10 个消费头差异；需按实际缓存时序核对，不能将 19 个差异统归为原版波动。 |
| 2 拓扑和两组超时 | 六组 120 个样本匹配实际发送、SSE 终态、每侧 200 笔费用及可信日报。默认和 HTTPX 超时组的 48 个样本全部匹配公开响应头、发送、终态、每侧 72 笔费用及部署归属；逐组的三个可信 Tag 各记 `1.384`，24 次请求含 12 成功、12 失败，512 输入和 96 输出 token。原版额外两个诊断 Tag 适用 §1.3。[六组配对](../../management/testing/results/litellm-parity-20261114/round-135/broad-comparison.json) · [两组超时逐 Tag 及响应头](../../management/testing/results/litellm-parity-20261114/round-135/final/timeout-tag-pairs.json) | 六组严格配对仍失败。除上述 19 个消费头外，候选过滤 8 个带供应商前缀的 Cookie；月度预算窗口仍按 §6.4 单独核对。 |
| 2、3 七个预算场景 | 三套原配置补采完整日报。六个输入修复场景的独立叶 Tag，原版各有一笔 `0.026` 和一次成功，候选均无该叶日报行。旧部门降零时，原版旧叶 `0.442`、17 次成功，候选 `0.416`、16 次成功；新叶两侧均 `0.130`、5 次成功。七个候选拒绝均为 422、零上游、零费用，原始失败行保留组织、User、Team，不附预算 Tag。无 SSE 成功终态。[逐场景发送、费用与日报](../../management/testing/results/litellm-parity-20261114/round-135/budget-daily-pair.json) | 允许发送与否按 §1.3 的预算门禁处理。候选的七次拒绝均未增加叶 Tag 失败计数；不能用缺少叶行推定此类失败已有日报支持。 |
| 1、6 职责 | 企业层复用原生 Key 缓存的 TTL 和内存容量，只记录按 Key 和可信归属分隔的金额显示快照。不缓存授权、部署、额度或结算，不新增查询、持久化、后台任务或核心接点。 | 版本升级仍需与旧版账务回切分别验收，不把缓存修复当作账本纠偏。 |
| 5 同镜像验收 | 真实 Java 模型撤权与权限恢复、部门调岗及历史回读，Desktop 普通流式聊天、选中流停止与 30 秒内预占释放、工具审批和续聊全部通过。冻结源码用同镜像编译产物及真实 PostgreSQL、Redis 验证 486 项。CSV 通过空结果、10,000 行字节一致、超行数与超 4 MiB 拒绝，以及导出时撤权和组织范围变化。[Java](../../management/testing/results/litellm-parity-20261114/round-135/product-WRITER_TREE_HISTORY/replay.log) · [普通流式](../../management/testing/results/litellm-parity-20261114/round-135/product-NORMAL/replay.log) · [停止](../../management/testing/results/litellm-parity-20261114/round-135/product-BUDGET_CANCELLATION-fresh-validated/replay.log) · [工具](../../management/testing/results/litellm-parity-20261114/round-135/product-COMMAND_TOOLS/replay.log) · [实库](../../management/testing/results/litellm-parity-20261114/round-135/storage-full.log) · [CSV](../../management/testing/results/litellm-parity-20261114/round-135/product-CSV-exclusive/replay.log) | 停止首跑在已确认 UI 中断后探针遇到连接重置，改用独立连接后同镜像通过。CSV 首跑的超行数用例实际返回 503，同镜像独占复跑通过，首跑原因未确认。真实 Java 的重试等待撤权单独复验。 |
| 5 同镜像性能 | 混合负载通过并发 2、4、8 的性能门槛。混合和多模型各 448 次发送、各 448 笔费用，两部署均各 224 笔，按部署匹配。[混合负载](../../management/testing/results/litellm-parity-20261114/round-135/performance-mixed.log) · [多模型](../../management/testing/results/litellm-parity-20261114/round-135/performance-multimodel.log) | 多模型并发 8 的 p95 候选为 492.204 ms，参考为 385.883 ms，超过参考的 125% 门槛；其他性能指标通过。保留失败记录，下一次独占机器复验。 |

真实 Java 的重试等待追加用例触发一次合成供应商 503，但约 3.9 秒即结束，未达到配置的 50 秒等待。产品夹具使用 Chat Completions 转换，候选的该重试等待条件只覆盖直接向供应商发送 Responses 的路径。只在夹具中改用直接供应商路由的追加试验也未通过：15 秒内未观察到供应商的 503 标记，未验证到等待撤权。原版转换路径及真实 Java 在重试期间的授权仍需配对。[转换路径](../../management/testing/results/litellm-parity-20261114/round-135/product-retry-revocation-v2/replay.log) · [直接路径探针](../../management/testing/results/litellm-parity-20261114/round-135/product-retry-revocation-direct/replay.log)

### 第 136 轮正式候选 `9461969f`

镜像 `sha256:9461969f44a2ee889fe2e825d8d19d3b7adb393edbbd75046d3781a94a21b098`，冻结提交 `85b34ebb163d1a22e88ab3f9be72fb27134185fe`，subtree `7bbe544bf572ccd749bebd650d423dae3b7791b6`。正式构建通过，镜像标签已核对。[冻结来源](../../management/testing/results/litellm-parity-20261114/round-136/revision-source.txt) · [构建记录](../../management/testing/results/litellm-parity-20261114/round-136/build.log) · [镜像标签](../../management/testing/results/litellm-parity-20261114/round-136/build-metadata.json)

| 验收项 | 已取得证据 | 仍需验证 |
| --- | --- | --- |
| 2、3、4 Team 和旧 Key | 空 Team／异常正文组合 21 个样本的状态、错误、调用号头和发送数均匹配归档原版。先前明确成员授权的 403 修复为 200、实际发送一笔。候选 6 笔成功各 `0.026`，另有 15 笔零费用行。冻结源码的两条实库用例中，旧 Key 路由为空且 Team 已封禁时由 403 改为原版 401，保留零费用审计；显式不匹配路由仍先拒绝。[公开配对](../../management/testing/results/litellm-parity-20261114/round-136/scope-pairs.json) · [旧 Key 修复前](../../management/testing/results/litellm-parity-20261114/round-135/storage-auth-before.log) · [修复后](../../management/testing/results/litellm-parity-20261114/round-135/storage-auth-after.log) | 旧 Key 与 Team 封禁组合仍需在正式 HTTP 入口复跑并比较存量的失败归属。 |
| 2、3、4 资源归属 | 32 个样本覆盖两个组织及两条路径。六类不明归属的 ID 均返回 400、零发送、零费用；同一配置原版和第 135 轮的文件、向量库、解释器容器和解释器附件均曾透传。四个普通函数对照均 200、一次发送、`0.026`；四个内联文件样本保持 500、零发送，另有各一条零费用行。Hook 改写及 Shell 容器也纳入源码回归。Team、资源等共 15 项，[修复前 8 项失败](../../management/testing/results/litellm-parity-20261114/round-136/ownership-before.log)，[修复后全过](../../management/testing/results/litellm-parity-20261114/round-136/ownership-after.log)。[逐场景配对](../../management/testing/results/litellm-parity-20261114/round-136/scope-pairs.json) | 同版逐 Tag 日报未采集。内联文件的成功路径、允许已有托管资源仍需可验证的租户凭据或可信资源目录。 |
| 5 真实 Java、Desktop 与实库 | 同版真实 Java 撤权、恢复、调岗与历史费用回读通过；在途费用按原 Team，新请求按目标 Team，恢复后使用原 Desktop 线程，登出后原 Key 零发送。普通流式通过；并行双流只停止选中的流，另一条正常完成，释放所选流的预占后两条原线程可继续。冻结源码与同镜像提取的编译产物在 PostgreSQL／Redis 上 501 项通过。[撤权与恢复](../../management/testing/results/litellm-parity-20261114/round-136/product-WRITER_TREE_HISTORY/replay.log) · [普通流式](../../management/testing/results/litellm-parity-20261114/round-136/product-NORMAL/replay.log) · [停止与续聊](../../management/testing/results/litellm-parity-20261114/round-136/product-BUDGET_CANCELLATION/replay.log) · [实库](../../management/testing/results/litellm-parity-20261114/round-136/storage-full.log) | 真实 Java 重试等待撤权仍需单独验证。 |
| 5 工具续聊与账务 | 批准只执行一次，拒绝零执行且零补发，冷启动后的普通聊天沿用原 Key。4 次实际 HTTP 200 各对应一笔费用，均为 10 输入、5 输出和 `0.0000202`，部署和组织／Team／User 一致。夹具的两个可信 Tag 日报各增 4 成功、40 输入、20 输出和 `0.0000808`。原始费用行保留两个诊断 User-Agent，日报只含可信 Tag。[运行记录](../../management/testing/results/litellm-parity-20261114/round-136/product-COMMAND_TOOLS-settlement/replay.log) · [逐笔费用、部署和日报](../../management/testing/results/litellm-parity-20261114/round-136/product-COMMAND_TOOLS-settlement/output/e2e-desktop-native-session-7796d--session-Key-without-replay-chromium/native-session-chain-proof.json) | 该用例覆盖本地工具；多个输出阶段的取消及断连仍需分开验收。 |
| 5 多模型和混合负载 | 同版独占复验两组并发 2、4、8 全部通过。并发 8 的多模型 p95 为候选 263.225 ms、原版 419.217 ms；混合为 314.038 ms、559.682 ms。每组每侧 448 次实际发送和 448 笔费用，两部署各 224 笔；混合含 224 个流式请求。[多模型](../../management/testing/results/litellm-parity-20261114/round-136/performance-multimodel.json) · [混合](../../management/testing/results/litellm-parity-20261114/round-136/performance-mixed.json) | 数值仅适用于这组样本、主机及冻结镜像；保留第 135 轮多模型未过门槛的历史结果。 |
| 2 Key 消费头与缓存时间 | 差异最多的 `retry-r2` 配置单独将两侧 Key 消费缓存 TTL 固定为 600 秒。Key 签发后原版 104 秒、候选 71 秒内各完成 20 个样本，其中 6 条 SSE。每侧 68 次实际发送、44 笔费用；逐样本状态、全部受测响应头、SSE、费用均匹配。组织、Team、User 日报一致，3 个可信 Tag 各 20 请求、12 成功、8 失败和 `1.504`；原版额外两个诊断 Tag 另按 §1.3。[原始证据 SHA 与统计](../../management/testing/results/litellm-parity-20261114/round-136/key-header-ttl/summary.json) · [逐请求投影](../../management/testing/results/litellm-parity-20261114/round-136/key-header-ttl/projection.json) | 对照只控制了这个配置的缓存到期。默认 TTL 的 19 个差异仍须按精确时间核对，月度窗口及 8 个供应商 Cookie 差异不计入本通过项。 |

### 第 137 轮正式候选 `7058c9d8`

镜像 `sha256:7058c9d801e092fafcdf69d6bb4d77ec20334ef49ab9789ef47cbd77c3142594`，冻结提交 `1616cea2ffe11b277c95bacb9ba9a19df4a02450`，subtree `b669f036ea8839dc72d208c81bb044d84602739e`，正式入口构建提交 `c7961fdec286933aa1782ea17c0b62fb6279098b`。正式构建退出 0，镜像来源标签和冻结记录一致。同镜像真实 Java、Desktop、CSV、实库、日志筛选、断连及性能按场景记录验收结果。[冻结来源](../../management/testing/results/litellm-parity-20261114/round-137/revision-source.txt) · [构建记录](../../management/testing/results/litellm-parity-20261114/round-137/build.log) · [镜像标签](../../management/testing/results/litellm-parity-20261114/round-137/build-metadata.json)

同镜像的真实 Java 产品链与 Desktop 普通流式用例均已通过。使用生产 Java 与前端镜像、实际 Electron 与 Codex app-server、严格 TLS 和合成供应商。Java 模型撤权后拒绝新请求，恢复后原 Desktop 线程可继续，部门调岗保留在途费用归属，新请求按新 Team 入账，管理端历史权限撤销后隐藏对应费用。普通流式与上述用例均验证登出后原 Key 零上游发送。证据中镜像、源码和文件树与正式构建一致。[绑定及证据摘要](../../management/testing/results/litellm-parity-20261114/round-137/product-java-desktop-summary.json) · [撤权、恢复与调岗](../../management/testing/results/litellm-parity-20261114/round-137/product-WRITER_TREE_HISTORY/replay.log) · [普通流式](../../management/testing/results/litellm-parity-20261114/round-137/product-NORMAL/replay.log)

同镜像 Desktop 并行流停止用例通过。停止后选中流释放预占，后台流继续完成。夹具在继续对话前读取费用和预算，两个原线程均可显式继续，冷启动后原 Key 和停止线程可用。[停止、账务及继续](../../management/testing/results/litellm-parity-20261114/round-137/product-BUDGET_CANCELLATION/replay.log)

同镜像 Desktop 工具续聊与 CSV 通过。命令批准执行一次，拒绝零执行，冷重启后沿用原线程和 Key。四次 HTTP 200 一一对应四笔同部署费用，每笔 10 输入、5 输出和 `0.0000202`。两个可信 Tag 日报各增 4 成功、40 输入、20 输出及 `0.0000808`。CSV 的空结果及 10,000 行与网关字节一致，超行数或 4 MiB 返回 413，导出中撤权和范围变化分别返回 401、409。用例执行在独立 PostgreSQL、Redis 和合成供应商上。[产品证据摘要](../../management/testing/results/litellm-parity-20261114/round-137/product-java-desktop-summary.json) · [工具续聊](../../management/testing/results/litellm-parity-20261114/round-137/product-COMMAND_TOOLS/replay.log) · [CSV](../../management/testing/results/litellm-parity-20261114/round-137/product-CSV/replay.log)

同镜像的 PostgreSQL／Redis 实库回归 505 项通过。两条入口的真实断连复跑与固定原版配对通过，每侧 8 次实际发送、6 笔费用，费用总额 `0.142`，三个可信 Tag 各记 6 次请求和 `0.142`。[实库回归](../../management/testing/results/litellm-parity-20261114/round-137/storage-full.log) · [断连配对](../../management/testing/results/litellm-parity-20261114/round-137/stream-disconnect-final/comparison.log)

第 62 轮日志夹具首跑有五个推理请求在发送前返回 400。候选用的 TLS Hook 回包从 `+00:00` 改为合同规定的 `Z` 后，五个推理样本的 HTTP 状态、发送次数和费用字段均与已核验的原版归档匹配。再次复跑正式镜像时将 User-Agent 固定为归档原版实际收到的 `Python-urllib/3.13`，四条成功记录的诊断 Tags 随之匹配，供应商 HTTP 400 失败记录仍缺两个诊断 Tags。34 个筛选条件中仍有 7 个严格匹配。其余字段包括空 `end_user`、原版存在的 `session_id`、按供应商错误消息筛选，以及未认证和会话 Key 请求日志时的错误字段。[首跑对照](../../management/testing/results/litellm-parity-20261114/round-137/log-filters/comparison-v2.log) · [Hook 修订后](../../management/testing/results/litellm-parity-20261114/round-137/log-filters-valid-hook/comparison.log) · [固定相同 User-Agent](../../management/testing/results/litellm-parity-20261114/round-137/log-filters-match-user-agent/comparison.log)

同镜像在隔离环境依次完成单模型、多模型及混合负载。三种固定版本配对均通过既定门槛，每侧各结算 448 次，混合负载含 224 次 SSE。按 2、4、8 并发三个等级，候选的吞吐和 p95 均优于固定原版。各负载的真实发送、连接峰值、PostgreSQL 语句数和证据 SHA 见分项文件。[单模型](../../management/testing/results/litellm-parity-20261114/round-137/performance-single.json) · [多模型](../../management/testing/results/litellm-parity-20261114/round-137/performance-multimodel.json) · [混合负载](../../management/testing/results/litellm-parity-20261114/round-137/performance-mixed.json)

真实 Java 重试等待用例在同版诊断复跑中确认缺陷。首次上游返回 503，约 2.6 秒时 Key 已禁用，网关约 50.5 秒后返回 400 `invalid_request_error`，同一调用实际发送两次。该次运行在读取费用之前停止。Java 会话检查仍通过，网关重试沿用了首次预占时读取的授权。[首跑](../../management/testing/results/litellm-parity-20261114/round-137/product-retry-direct/replay.log) · [含实际发送计数的诊断复跑](../../management/testing/results/litellm-parity-20261114/round-137/product-retry-direct-diagnostics/replay.log)

#### 源码、隔离试接与补充配对

企业网关在每次额外物理发送前复用批量 PostgreSQL 读取，核对 Key、Team、请求路径、选中模型及原授权主体，再复核原生部署范围。两条源码回归覆盖普通请求和流式请求重试前 Key 禁用，修复前均多发一次，修复后只发送首次。受影响检查 140 项通过、9 项因该次未连接实库跳过。真实 Java 与 Desktop 产品复跑基于第 137 轮派生开发镜像 `sha256:4a61f1b07a6f587cbaec4cde2b30b4708b7381d0a2d9baff21353c8c67397194`，隔离源码提交 `caebf5451750a8f7d7d5adaf02e25e0406f0fa2b`。撤权后实际发送总计一次，返回 400 `daswork_policy_rejected` 和 `NATIVE_SESSION_CHECK_UNAVAILABLE`。原组织、Team、用户、Key 和部署只有一笔零 token、零费用记录，权限恢复后 Key 重新可用。实库日报的原组织、Team、User 和三个可信 Tag 各增加一次请求和一次失败，成功量、token 及费用不变。正式候选复验仍待完成。[修复前](../../management/testing/results/litellm-parity-20261114/round-137/retry-grant/before.log) · [修复后](../../management/testing/results/litellm-parity-20261114/round-137/retry-grant/after.log) · [真实 Java 产品复跑](../../management/testing/results/litellm-parity-20261114/round-137/retry-grant/product-java-daily/replay.log) · [发送、逐笔费用与日报](../../management/testing/results/litellm-parity-20261114/round-137/retry-grant/product-java-daily/output/e2e-desktop-native-session-a83e7-nt-history-grant-revocation-chromium/native-session-chain-proof.json)

原生 Router 的第三版隔离试接在枚举备用 `order` 前先应用已授权的部署范围。能选的部署因此与首次发送范围一致，避免无权分组被错误计入阶梯后重复调用已尝试的部署。同一套 85 项中，第二版 23 项失败，第三版 15 项失败，8 项恢复，无新增失败。余项仍覆盖发送遗漏或重复、最终 HTTP 状态与供应商错误类别、SSE 事件顺序及费用记到错误部署。保留现有正式调度与每次实际发送前的权限复核，继续核对旧流关闭时机及真实 Java 重试等待撤权。[试接改动](../../management/testing/results/litellm-parity-20261114/round-137/router-scope-trial/trial.diff) · [同样本修复前](../../management/testing/results/litellm-parity-20261114/round-137/router-scope-trial/before.log) · [同样本修复后](../../management/testing/results/litellm-parity-20261114/round-137/router-scope-trial/after.log)

第四版隔离试接用真实发送的部署进行流费用结算，复用已有的备用跳数上限和流生命周期事件缓冲边界。四个成功流回退样本按备用部署费率结算 `0.26`，夹具在备用发送前检查旧流已关闭，每次发送均对应一次授权复核。另两个样本分别通过备用跳数耗尽和达到 200 帧缓冲上限后的发送数断言。85 项中 76 项通过、9 项失败，无新增失败。空备用流的 SSE 已对齐，零费用失败行的输入量仍读到首流的 9 token，应为备用流的 112 token。其他失败集中在连接拒绝后额外发送、部署变更注入、冷却错误、顺序回退的供应商头以及跨模型超时账务。[试接改动](../../management/testing/results/litellm-parity-20261114/round-137/router-lifecycle-trial/trial.diff) · [逐项变化及证据摘要](../../management/testing/results/litellm-parity-20261114/round-137/router-lifecycle-trial/comparison.json) · [运行记录](../../management/testing/results/litellm-parity-20261114/round-137/router-lifecycle-trial/after.log)

第五版隔离试接就地使用已有的部署范围值记录真实发送失败，修复跨模型超时附属费用。全冷却的 429 保留实际供应商错误类型，空备用流记录备用部署和 112 输入 token，费用为零。85 项中 80 项通过、5 项失败，无新增失败。第六版保留备用真实错误的异常链。改用两版均可触发的夹具，在获取备用部署并发槽后注入部署变更，同样均为零额外发送。该夹具的 8 项定向对照从 5 项通过、3 项失败变为全过。全量 85 项剩 1 项失败，连接拒绝后 HTTPX 重连得到 500，Router 仍额外重试一次主部署才回退。四次发送的调用路径和部署已记录，目前继续验证能否复用原生重试策略。[第五版逐项差异](../../management/testing/results/litellm-parity-20261114/round-137/router-failure-trial/comparison.json) · [第六版试接改动](../../management/testing/results/litellm-parity-20261114/round-137/router-exception-trial/trial.diff) · [同夹具修复前](../../management/testing/results/litellm-parity-20261114/round-137/router-exception-trial/before.log) · [修复后定向](../../management/testing/results/litellm-parity-20261114/round-137/router-exception-trial/targeted.log) · [修复后全量](../../management/testing/results/litellm-parity-20261114/round-137/router-exception-trial/after.log) · [额外发送诊断](../../management/testing/results/litellm-parity-20261114/round-137/router-send-origin/trace.log)

第七版按原生异常类停重试会误伤纯连接失败。第八版让限定部署范围的非流式 Responses 按已有企业判定区分传输失败和供应商 HTTP 失败，继续由原生 Router 管理重试次数和回退。连接拒绝后重连得到 500 时只发送两次主部署，再切备用。纯连接失败仍保留原有发送数。隔离基线的 85 项全部通过；当前冻结源码还需验证流内 429、部分费用及其他已更新分支，正式镜像仍使用现有调度。[全量隔离试接](../../management/testing/results/litellm-parity-20261114/round-137/router-retry-scope-trial/after.log) · [当前冻结源码移植](../../management/testing/results/litellm-parity-20261114/round-137/router-current-source/port.log)

第 137 轮冻结源码的非流式试接以原已授权的部署阶梯确定节点，在原生物理发送路径注入部署删除、复核亲和绑定。正式源码的 5 项对照均通过；试接版定向回归 138 项通过、9 项因未连接实库跳过。流式仍走现有调度，需验证流内 429、旧流关闭、断连和逐笔费用后再收敛。[相同夹具的正式源码对照](../../management/testing/results/litellm-parity-20261114/round-137/router-current-source/affinity/control.log) · [试接结果](../../management/testing/results/litellm-parity-20261114/round-137/router-current-source/affinity/results.log)

同冻结源码的流式试接首跑有六个失败。四个流内 429 样本少记主或备用部署用量，撤权时公开终态从 429 变为 500，工具开始后多发一次。企业包按已观察的工具输出和供应商错误决定是否允许原生续流，在真实备用流打开后才确认前流部分费用。相同 170 项选中测试的修订结果为 156 项通过、14 项因未连接实库跳过。六条用例同时检查发送前授权、旧流先关闭、HTTP/SSE、终态用量及部署费率。隔离试接尚待原生默认分支回归和实库配对。[试接失败](../../management/testing/results/litellm-parity-20261114/round-137/router-current-source/stream/results.log) · [同样本修订结果](../../management/testing/results/litellm-parity-20261114/round-137/router-current-source/stream-accounting/results.log) · [隔离源码改动](../../management/testing/results/litellm-parity-20261114/round-137/router-current-source/stream-accounting/trial.diff)

继续在隔离版本删除重复调度，旧响应 ID 调用仍固定到已授权部署。无企业接点时，四项原生探针的发送顺序、公开错误及异常链、SSE 和关闭状态在第 137 轮冻结源码与最新试接的三个核心文件之间逐字一致。去重试接扩大到全部 Responses 用例后复现了流关闭引用和测试夹具差异，修正后继续复跑。当前正式调度保留。[四项原生探针](../../management/testing/results/litellm-parity-20261114/round-137/router-current-source/native-default/trial.jsonl) · [对照退出码](../../management/testing/results/litellm-parity-20261114/round-137/router-current-source/native-default/comparison.exit) · [扩大样本后的试接结果](../../management/testing/results/litellm-parity-20261114/round-137/router-current-source/stream-schedule/results-restored.log)

去重试接在真实 PostgreSQL 和 Redis 上完成 507 项企业回归。两条 Responses 入口覆盖重试等待撤权后的零额外发送、旧流在备用发送前关闭、公开 HTTP 和 SSE 终态、各次物理发送与对应部署费用。四项请求 Hook 夹具核对 Router 收到的模型组及已授权的部署，保留对外状态、响应、发送数和费用断言。同一组断言也通过第 137 轮冻结源码对照。此次实库通过后，将提前关闭上游流限定在企业范围，重新对照四项关闭企业接点后的原生探针，结果逐字一致，企业包类型检查零诊断。仍需完成核心对照、集成复验，以及同一正式镜像的产品联验和固定版本配对。[507 项实库日志](../../management/testing/results/litellm-parity-20261114/round-137/router-current-source/validated-router/storage.log) · [实库所用试接差异](../../management/testing/results/litellm-parity-20261114/round-137/router-current-source/validated-router/trial-formatted.diff) · [Hook 旧版对照](../../management/testing/results/litellm-parity-20261114/round-137/router-current-source/validated-router/hook-control-final.log) · [原生复验](../../management/testing/results/litellm-parity-20261114/round-137/router-current-source/validated-router/native-final.jsonl)

合并现场源码的试接通过 508 项 PostgreSQL／Redis 回归。继续验证 Team 专属模型的公开别名，发现两条入口在主部署返回 503 后跳过同 Team 的第二阶部署，直接发送到跨模型备用部署。限定部署范围的回退改为复用原生 Team 读取函数，按已授权范围枚举阶梯。同夹具修复前实际顺序为主部署、跨模型备用部署，两项失败。修复后按主部署、同 Team 第二阶部署发送，返回对应供应商 503，费用归属及失败行断言通过。两条入口的撤权对照均只发送主部署，四项同夹具均通过。正式镜像产品联验与固定版本配对待完成。[合并实库回归](../../management/testing/results/litellm-parity-20261114/round-137/router-current-source/validated-router/integrated/storage.log) · [同夹具修复前](../../management/testing/results/litellm-parity-20261114/round-138/team-ordered-before-paired.log) · [同夹具修复后](../../management/testing/results/litellm-parity-20261114/round-138/team-ordered-after-paired.log)

第 136 轮的默认消费缓存配对已完成。固定 `retry-r2` 的第二条入口在签发后同为第 70 秒起跑，实际偏差为 1 ms。20 个样本的 HTTP 状态、SSE、68 次实际发送与 44 笔逐笔费用均匹配。组织、Team、User 和三个可信 Tag 的日报也一致。11 个样本的响应头字面匹配，余下 9 个只有 `x-litellm-key-spend` 的最末位不同，如原版 `0.736`、候选 `0.7360000000000001`，每个都在一个浮点步长内。保留严格差异及月度窗口差异。原版首次采样在客户端超时，完整原版复跑仅把客户端等待由 12 秒增至 35 秒。[逐场景差异与证据摘要](../../management/testing/results/litellm-parity-20261114/round-136/key-header-ttl-default-sequenced/summary.json) · [逐请求投影](../../management/testing/results/litellm-parity-20261114/round-136/key-header-ttl-default-sequenced/projection.json)

第 136 轮镜像与固定原版用独立 PostgreSQL、Redis 和真实 HTTP 连接各验证两条路径、四个流式阶段。上游只发创建事件时，客户端在 HTTP 响应头前断开，上游关闭且零费用。工具参数和文本阶段两侧均收到相同 SSE 帧，断开后上游关闭、无额外发送。工具参数的两笔部分费用为 `0.023`、`0.024`，文本为 `0.021`、`0.022`，两个正常完成各 `0.026`。每侧发 8 次、记 6 笔，部署及组织／Team／User 均匹配，共 `0.142`。三个可信 Tag 日报各记 6 请求及 `0.142`，原版另有两个诊断 Tag，按 §1.3 处理。断连后的同额度准入及其他取消方式继续单独核对。[HTTP、SSE、逐笔费用和日报](../../management/testing/results/litellm-parity-20261114/round-137/stream-disconnect/comparison.json) · [原始证据校验](../../management/testing/results/litellm-parity-20261114/round-137/stream-disconnect/sha256.txt)

第 136 轮镜像复跑第 78 轮的九个预算场景，原版沿用同配置归档。两侧对大输出预估、备用费用耗尽、User 零额度、祖先 Tag 零额度均返回 422、零发送。四条零费用审计的组织／Team／User／部署、错误码和空 Tags 匹配。组织日报计入失败，三个可信 Tag 均为零失败。组织降零时，候选按合同多拒绝一条，故组织日报为候选 5 次失败、原版 4 次，三个可信 Tag 各少一笔 `0.026` 和一次成功。原版 422 消息带预算上下文，候选为 `budget_exceeded`，该公开差异仍保留。[9 个场景、逐笔审计与日报](../../management/testing/results/litellm-parity-20261114/round-137/budget-denial-attribution/comparison.json)

另在计数入口复现部署删除与凭据准备交错：两条路径在删除已选部署后原先仍发一笔并返回 200。改为复用原生 Router 的部署版本，在实际发送前紧接 Java 检查复核，失败为 503、零发送、零费用。计数正文上传与凭据等待期间两种撤权也保持 400、零发送及关联号一致。只增加一次内存版本读取，无锁、数据库查询、持久化或公共接口。源码定向对照[修复前 2 项失败](../../management/testing/results/litellm-parity-20261114/round-137/count-before.log)，[修复后 6 项通过](../../management/testing/results/litellm-parity-20261114/round-137/count-after.log)。改动晚于第 136 轮冻结；真实 Java 计数等待仍未验收。

计数路径复用 Responses 的工具资源归属检查。两条会话入口原可把已有 Shell 容器 ID 发送给供应商；复用后均为 400、零发送。三条路径的普通输入、函数工具、结构化请求和 Master 合法参数转发保持通过，未产生费用。[修复前](../../management/testing/results/litellm-parity-20261114/round-137/count-resources-before.log) · [修复后 7 项通过](../../management/testing/results/litellm-parity-20261114/round-137/count-resources-after.log)

并发槽位复验使用真实 Redis，故障在获取或释放槽位的 Lua 脚本执行后、网关收到回执前注入。获取回执丢失：首请求 503、零发送、无费用；释放回执丢失：首请求 200、已发请求仅结算一次。原 Key 下一请求在另一条入口均成功，槽位、预占及未交付费用均无残留。[与两条入口计数一起通过 9 项](../../management/testing/results/litellm-parity-20261114/round-137/targeted-v3/storage-typed.log)。该场景的费用断言使用测试账本，PostgreSQL 提交和再投递仍用独立恢复用例核对。

历史读回对照：同一 Team 的两位用户通过同一供应商账号分别获得不同的签名 ID，但合成供应商复用一个底层 ID。原版先正确拒绝第二位直接使用第一位的公开 ID（403、零发送）；第二位创建后，第一位使用自己的原公开 ID 却得到第二位的内容（200、实际发送一次）。第 136 轮候选两次创建各结算 `0.026`，四次读回仍为 404、零发送；原版另写三条零费用成功和一条零费用拒绝。[读回对照](../../management/testing/results/litellm-parity-20261114/round-137/history-reused-id/comparison.json) · [证据校验](../../management/testing/results/litellm-parity-20261114/round-137/history-reused-id/sha256.txt)

历史续接在同一故障条件下，原版和第 136 轮候选均拒绝第二位使用第一位的签名 ID（403、零发送）。第一位持自己的签名 ID 通过两个 POST 入口分别发送一次，均返回 200 和第二位的合成上下文。两侧各有 5 笔正费用，均为实际部署 `clean-room-probe-model`、每笔 `0.026`，原版另有 5 条零费用行。现有部署按组织／Team 授权，公开 ID 的签名可绑定调用主体，上游资源的用户隔离仍待验证。2026-11-16 确认保留共享账号下通过旧响应 ID 远程续接的要求，等供应商提供可验证的用户资源隔离，再复验两条入口并判定发布门禁。取消、删除和安全分页仍单独开放。[两条入口状态、发送、上下文和账务](../../management/testing/results/litellm-parity-20261114/round-137/history-continuation/comparison.json) · [证据校验](../../management/testing/results/litellm-parity-20261114/round-137/history-continuation/sha256.txt)

### 第 138 轮正式候选 `3853e891`

冻结提交 `90049af898f9872055a6a989cdef38312fd39542`，subtree `e5aebe748143601e1a7b6c59807e7054b762a1e4`，正式入口构建提交 `ee99a53ed92dcf2db4a75cfc218072b608623350`。企业 Responses 复用原生 Router 管理重试、顺序部署及跨模型回退。每次实际上游发送前仍在原有企业授权边界内复核会话、Key 绑定和部署范围。企业包以实际发送及流状态结算部署费用。工作区对应六个文件已与冻结来源逐文件比较，暂存区 SHA-256 验证一致。[冻结来源](../../management/testing/results/litellm-parity-20261114/round-138/revision-source.txt) · [合并核对](../../management/testing/results/litellm-parity-20261114/round-138/workspace-merge-review.log)

定向实库检查通过 36 项，覆盖两条入口的回退发送与结算、成员删除与 Key 签发或改绑的交错，以及成员重新加入。全量首跑 511 项通过，日志保留后重放 PostgreSQL 已提交但回执丢失的用例触发两秒提交超时。该用例独立复跑及全量串行复跑均通过，包含费用行、预算与重复回放断言。最终冻结前实库回归 512 项通过。企业包 Ruff 和类型检查通过，25 个核心文件与批准的原生基线对照无新增诊断，改动行无诊断。四项未启用企业范围的原生 Router 探针与第 137 轮冻结基线逐字一致。正式镜像的产品联验及固定版本配对待完成。[36 项定向检查](../../management/testing/results/litellm-parity-20261114/round-138/member-prebuild/storage.log) · [全量首跑](../../management/testing/results/litellm-parity-20261114/round-138/prebuild-storage.log) · [单项复跑](../../management/testing/results/litellm-parity-20261114/round-138/storage-lost-sql-isolated/storage.log) · [512 项串行实库](../../management/testing/results/litellm-parity-20261114/round-138/prebuild-storage-serial/storage.log) · [核心类型对照](../../management/testing/results/litellm-parity-20261114/round-138/core-final-serial/check.log) · [四项原生探针](../../management/testing/results/litellm-parity-20261114/round-138/native-unscoped-final/comparison.log)

正式镜像 `sha256:3853e8915020bfae0daa5821f302b576414687a5ef641f6464f1d0267df12be6` 已构建。镜像标签中的源码提交和文件树与上述冻结身份相符。[正式镜像](../../management/testing/results/litellm-parity-20261114/round-138/revision-image.txt) · [构建日志](../../management/testing/results/litellm-parity-20261114/round-138/build.log) · [镜像标签](../../management/testing/results/litellm-parity-20261114/round-138/build-metadata.json)

正式镜像通过真实 Java 重试等待撤权与权限恢复联验。合成供应商首个 503 后，Java 在约 3.25 秒将原 Key 禁用。约 51.99 秒时返回 400 `NATIVE_SESSION_CHECK_UNAVAILABLE`，全程仅一次物理发送。关联调用只记一笔原组织、Team、User、可信 Tag 和实际部署的零费用、零 token 失败行。组织、Team、User 和三个可信 Tag 的日报各增加一次失败，恢复授权后同一 Key 重新可用。该测试同时通过 Desktop 流式聊天和在途部门变更的归属检查。固定原版的同场景重试撤权配对仍待补。[Playwright 结果](../../management/testing/results/litellm-parity-20261114/round-138/product-retry-direct/replay.log) · [调用和账务证据](../../management/testing/results/litellm-parity-20261114/round-138/product-retry-direct/output/e2e-desktop-native-session-a83e7-nt-history-grant-revocation-chromium/native-session-chain-proof.json)


同镜像的真实 Java 部门历史归属、Desktop 普通流式、双流停止、工具续聊及 CSV 均复验通过。双流停止只中断选中流，后台流继续，选中流预占在 30 秒内释放。同版 PostgreSQL／Redis 回归 512 项通过。流内限流四个样本配对通过；四阶段断连配对每侧八次实际发送、六笔费用，三条可信 Tag 日报一致。[部门历史](../../management/testing/results/litellm-parity-20261114/round-138/product-WRITER_TREE_HISTORY/replay.log) · [普通流式](../../management/testing/results/litellm-parity-20261114/round-138/product-NORMAL/replay.log) · [双流停止](../../management/testing/results/litellm-parity-20261114/round-138/product-BUDGET_CANCELLATION/replay.log) · [工具续聊](../../management/testing/results/litellm-parity-20261114/round-138/product-COMMAND_TOOLS/replay.log) · [CSV](../../management/testing/results/litellm-parity-20261114/round-138/product-CSV/replay.log) · [同版实库](../../management/testing/results/litellm-parity-20261114/round-138/storage-full.log) · [流内限流](../../management/testing/results/litellm-parity-20261114/round-138/router-pair/stream-edge-pair.json) · [断连配对](../../management/testing/results/litellm-parity-20261114/round-138/stream-disconnect-final/comparison.log)

六组拓扑各配对 20 个样本。五组逐笔费用及可信日报一致，部分样本仍有消费或 Cookie 响应头差异。六组预算窗口表均有差异。`retry` 的两条入口分别在 JSON 和 SSE 请求中出现跨模型读超时费用差异。四个样本两侧均按主、主、备用、备用顺序实际发送，均返回 408。候选每个样本多一笔主部署费用，累计多四笔、64 输入 token 及 `0.064`。组织、Team、User 和三个可信 Tag 的日报均反映该差额。需对照各次发送与费用归属修复。[逐请求投影](../../management/testing/results/litellm-parity-20261114/round-138/broad-topologies/broad-projection.json) · [差异及日报](../../management/testing/results/litellm-parity-20261114/round-138/broad-topologies/broad-comparison.json) · [原始文件校验](../../management/testing/results/litellm-parity-20261114/round-138/broad-topologies/raw.sha256)

性能初次对照因归档原版与本机 Docker 容量相差 8 KiB 停止。补跑固定原版后容量与输入文件一致，三组每侧各实际发送、结算 448 笔。多模型和混合负载通过原门槛。单模型并发 2 未通过，p95 候选 `185.492 ms`、原版 `100.772 ms`，吞吐候选 `15.091 req/s`、原版 `24.996 req/s`。并发 4 和 8 达到门槛。[单模型](../../management/testing/results/litellm-parity-20261114/round-138/performance-paired-host/single.json) · [多模型](../../management/testing/results/litellm-parity-20261114/round-138/performance-paired-host/multimodel.json) · [混合](../../management/testing/results/litellm-parity-20261114/round-138/performance-paired-host/mixed.json)

单模型复跑在同一主机上依次运行同一正式镜像与固定原版，沿用原输入、配置及性能门槛。并发 2、4、8 均通过，两侧各 448 次实际发送及 448 笔费用。并发 2 的 p95 为候选 `81.531 ms`、原版 `163.210 ms`，吞吐为候选 `28.103 req/s`、原版 `18.846 req/s`。首轮失败结果保留，波动原因尚未确认。下一正式镜像仍需复验三类负载。[单模型连续复跑](../../management/testing/results/litellm-parity-20261114/round-141/performance-single-diagnostic/result.json)

计数探针使用隔离的凭据服务和模拟准入 Hook。候选首跑返回 400 `NATIVE_SESSION_CHECK_UNAVAILABLE`，探针未观测到凭据服务等待。固定原版的隔离探针也未形成配对，客户端启动时缺少夹具 CA 文件。保留首跑证据，正文解析后凭据就绪前的撤权仍需补真实 Java 联验。[候选探针](../../management/testing/results/litellm-parity-20261114/round-138/count-credential-gate/candidate-error.txt) · [原版探针](../../management/testing/results/litellm-parity-20261114/round-138/count-credential-gate/isolated-fixture-error.txt)

### 第 139 轮上游 HTTP 失败日志

直接发送后收到上游 HTTP 错误的响应，在原始费用行记录经现有校验的 User-Agent 诊断标签。企业费用结算沿用现有标签分栏，预算和日报按授权标签归属。开流请求在收到 SSE 前遇到 HTTP 错误也走这条路径。冷却拒绝的测试验证零额外发送和空诊断标签。相同回归在第 138 轮冻结源上复现 18 项失败，修订后 19 项通过。企业包格式、Lint、类型检查和测试规范检查通过。[修复前](../../management/testing/results/litellm-parity-20261114/round-139/log-diagnostics/old/test.log) · [修复后](../../management/testing/results/litellm-parity-20261114/round-139/log-diagnostics/fixed/test.log) · [静态检查](../../management/testing/results/litellm-parity-20261114/round-139/log-diagnostics/package-check.log)

沿用 SHA-256 核验过的第 62 轮原版归档，在真实 PostgreSQL 和 Redis 上分别运行修复前开发镜像 `sha256:dbb13681d17f24d53aa89747227bf44345fdf4b58f22da025fc6378c21d705e3` 与修复后开发镜像 `sha256:0624cf7d02c5159bf2ddd365e45989aea0cc53dd6ab69f9c18743fae3a102e65`。两侧复用第 137 轮的运行时和第 138 轮冻结源 `90049af898f9872055a6a989cdef38312fd39542`。修复后镜像额外包含本次运行代码。5 个请求的 HTTP 结果、9 次实际发送和 5 笔费用归属与原版相符。34 个查询的 64 条结果中，直接 HTTP 失败标签的 15 处差异已消除。两候选的 12 条可信日报逐行匹配。流内失败标签、原生异常字段、错误消息筛选及正式镜像复验仍开放。工作区修订补丁 SHA-256 为 `d3adf4914b2e87640974035b1d22a8cd238cb1a87b1228cc2a61743eee7f3781`，暂存区校验值一致。[逐项配对](../../management/testing/results/litellm-parity-20261114/round-139/log-diagnostics/proof.json) · [原版归档校验](../../management/testing/results/litellm-parity-20261114/round-139/log-diagnostics/reference-sha256.log) · [修订补丁](../../management/testing/results/litellm-parity-20261114/round-139/log-diagnostics/workspace.patch)

#### Key 消费头的数据库加法

针对第 136 轮剩余九处末位差异，独立使用相同的 Key 缓存配置（1 秒）、原版费用批写配置、真实 PostgreSQL／Redis 和同一部署。三笔费用依次为 `0.014`、`0.014`、`0.022`。固定原版把三笔写在一批时，数据库和随后 SSE 消费头为 `0.05`。第一笔单独入账时，后两笔同批，数据库和 SSE 消费头为 `0.049999999999999996`，相差一个双精度浮点步长。开发候选每笔已在下一次发送前入账，两种时序均为 `0.05`。双方各完成 8 个测量请求和 2 笔批次定位请求，全部只发送一次。10 笔部署归属与金额、6 条组织／Team／User 日报及 3 条可信 Tag 合计相符。保留已测的字面差异，继续核对默认配置的实际缓存刷新和入账批次，并用正式镜像复验。[逐时序配对与证据摘要](../../management/testing/results/litellm-parity-20261114/round-139/key-spend-arithmetic/summary.json) · [严格核对脚本](../../management/testing/results/litellm-parity-20261114/round-139/key-spend-arithmetic/compare.py)

### 第 140 轮计数凭据等待期间撤权

修订探针在启动时放行凭据请求，待无积压后再开启逐请求等待。两条计数入口各在供应商凭据请求已到达、供应商计数请求尚未发送时，通过 `/key/update` 提交 Key 禁用，并确认新请求已被拒绝。释放凭据后，第 138 轮正式镜像的两个在途请求均返回 200，各发生一次物理发送。此配对使用真实 PostgreSQL／Redis、合成会话 Hook 和合成凭据服务。[修复前 HTTP](../../management/testing/results/litellm-parity-20261114/round-140/count-credential/binding-before/candidate-http.jsonl) · [修复前断言](../../management/testing/results/litellm-parity-20261114/round-140/count-credential/binding-before/candidate-error.txt)

修订后的计数发送在原有会话 Hook 通过后，复用账本的批量授权读取检查当前 Key、Team、路径、模型及原会话归属，并保留部署变更检查。开发镜像 `sha256:8635382d0eca7ee006a3ac7bac72a0742a1cde3e0c503ed5ac0393334dec302f` 用相同输入复跑，两条在途请求均返回 400 `NATIVE_SESSION_CHECK_UNAVAILABLE`、零上游发送。恢复后两条入口各实际发送一次并返回 19 个输入 token。Master 对照正常，未授权前缀无发送。费用、回执、预算窗口、四类日报和 Key 消费均为零。两条新增回归在修复前失败，修复后 16 项定向回归及企业包静态检查通过。[修订记录](../../management/testing/results/litellm-parity-20261114/round-140/count-credential/binding-fix.sha256) · [修复后 HTTP](../../management/testing/results/litellm-parity-20261114/round-140/count-credential/binding-after/candidate-http.jsonl) · [实库账务](../../management/testing/results/litellm-parity-20261114/round-140/count-credential/binding-after/candidate-accounting.csv) · [修复前回归](../../management/testing/results/litellm-parity-20261114/round-140/count-credential/regression/before.log) · [修复后回归](../../management/testing/results/litellm-parity-20261114/round-140/count-credential/regression/final.log)

同一开发镜像已通过真实 Java 与 Desktop 联验。两条入口的供应商凭据请求均在 Java 提交撤权时仍处于等待状态，策略版本推进且原 Key 已禁用。释放后均返回 400、零发送；恢复同一 Key 和 Java 会话后各返回 200、19 个输入 token、一次上游发送。四次计数前后费用行均为 6，日报逐行一致。首跑已通过该检查点，后续调岗费用的数组排序用到了 JavaScript 和 PostgreSQL 的不同排序规则。改为断言完整费用行及条数后，同镜像全场景通过。下一正式镜像仍需复验。[首跑](../../management/testing/results/litellm-parity-20261114/round-140/count-credential/real-java-dev/playwright.xml) · [同镜像复跑](../../management/testing/results/litellm-parity-20261114/round-140/count-credential/real-java-dev-repeat/playwright.xml) · [发送与账务](../../management/testing/results/litellm-parity-20261114/round-140/count-credential/real-java-dev-repeat/output/e2e-desktop-native-session-a83e7-nt-history-grant-revocation-chromium/native-session-chain-proof.json)

### 第 141 轮跨模型读超时附属费用

原生 Router 继续负责调度。企业包以原生追加重试或回退记录的时点保存已关联到物理发送的失败，先应用原生记录的保留上限，再按物理发送去重。回退会在保留窗口内再次记录同一次失败。第 138 轮按每次物理失败直接计入窗口，四次读超时的样本因此保留了多一条主部署记录。两条入口的定向回归在第 138 轮冻结源各复现一项失败，修订后所选 Router、超时和流式回退共 36 项通过。两次重试且备用返回 400 的对照仍保留三笔附属费用。未启用企业范围时，四项原生 Router 探针的输出与第 137 轮冻结基线逐字一致。[原生探针](../../management/testing/results/litellm-parity-20261114/round-141/router-timeout/native-no-scope-complete.jsonl) · [修复前](../../management/testing/results/litellm-parity-20261114/round-141/router-timeout/before.log) · [修复后](../../management/testing/results/litellm-parity-20261114/round-141/router-timeout/after.log)

从第 138 轮冻结提交 `90049af898f9872055a6a989cdef38312fd39542` 派生的 Router 定向开发镜像 `sha256:daf7a2cee5906472916bafc3fe8adc9c54afbbb89477b5fa4607696dfcd04a27` 已通过真实 PostgreSQL／Redis 六组拓扑配对。120 个样本的状态、实际发送、SSE、用量及每侧 200 笔费用一致。四个差异样本仍各发送四次并返回 408，每个只落主行和按主、备用部署归属的两笔附属行。`retry` 的 36 笔费用及三个可信 Tag 日报恢复为原版结果，每个 Tag 计 20 次、12 成功、8 失败、费用 `1.244`。复用 SHA-256 核对的固定原版及原夹具，保留严格对照记录中的 Key 消费头、Cookie 和月度预算表差异。正式镜像配对待复验。[镜像摘要](../../management/testing/results/litellm-parity-20261114/round-141/router-timeout/revision-image.txt) · [修订补丁](../../management/testing/results/litellm-parity-20261114/round-141/router-timeout/runtime.patch) · [逐请求配对](../../management/testing/results/litellm-parity-20261114/round-141/router-timeout/broad-projection.json) · [日报及仍有差异](../../management/testing/results/litellm-parity-20261114/round-141/router-timeout/broad-comparison.json) · [定向验证](../../management/testing/results/litellm-parity-20261114/round-141/router-timeout/pair-runner.log)

### 第 142 轮正式候选 `5c7a4a30`

镜像 `sha256:5c7a4a30109c27f8a39f3e8d2071cc97e83559cd645ad06fb87bf6e3a0c9ee0c`，冻结提交 `e066839c7c3b69c5f97198edda5c061659f7b58f`，subtree `ad6e2f4639ca8d8fbdcc42256226ed8d074e1133`，正式入口构建提交 `88ac8996aa35c7bb6ecec2ce7fa1e877a48c3505`。冻结文件来自完成 517 项 PostgreSQL／Redis 实库回归的合并源码，包含第 139 轮直接上游 HTTP 失败日志、第 140 轮计数授权和第 141 轮 Router 附属费用修复。冻结前逐文件核对哈希，源码和树均与镜像标签一致。517 项结果使用第 138 轮运行依赖和第 142 轮源码。构建导入检查通过，LiteLLM 自带 UI 缺件提示与第 138 轮相同。[构建来源](../../management/testing/results/litellm-parity-20261114/round-142/formal/revision-source.txt) · [镜像摘要](../../management/testing/results/litellm-parity-20261114/round-142/formal/revision-image.txt) · [构建日志](../../management/testing/results/litellm-parity-20261114/round-142/formal/build.log) · [合并源码实库结果](../../management/testing/results/litellm-parity-20261114/round-142/combined-prebuild/storage.log)

正式镜像的真实 Java 和 Desktop 历史归属联验通过。首个供应商 503 后在重试等待期撤权，返回 400 且总共一次实际发送，原归属仅记一笔零费用，组织、Team、User 和三个可信 Tag 的日报各增加一次失败。计数的两条入口均在凭据等待期间撤权，释放后返回 400、零发送。恢复同一 Key 和会话后，两个入口各返回 200、19 个输入 token、一次发送。计数前后费用行同为 7，日报逐行相等。在途调岗、权限恢复和登出撤销也在场景中通过。[Playwright 结果](../../management/testing/results/litellm-parity-20261114/round-142/formal/product-WRITER_TREE_HISTORY/playwright.xml) · [发送与账务证据](../../management/testing/results/litellm-parity-20261114/round-142/formal/product-WRITER_TREE_HISTORY/output/e2e-desktop-native-session-a83e7-nt-history-grant-revocation-chromium/native-session-chain-proof.json)

冻结目录在锁定依赖下通过 `make check-daswork`，企业包零类型诊断，25 个核心文件与批准基线相比无新增诊断。工作区中 LiteLLM 的 4,716 个暂存区索引路径均逐文件比对到冻结目录，内容一致。[静态门禁](../../management/testing/results/litellm-parity-20261114/round-142/formal/static/check.log) · [冻结文件核对](../../management/testing/results/litellm-parity-20261114/round-142/formal/workspace-merge-review.log)

同镜像 Desktop 普通流式及双流停止通过。被停止的流释放自身预占，后台流继续，原线程在冷启动后可显式续聊。[普通流式](../../management/testing/results/litellm-parity-20261114/round-142/formal/product-NORMAL/replay.log) · [双流停止](../../management/testing/results/litellm-parity-20261114/round-142/formal/product-BUDGET_CANCELLATION/replay.log)

同版 Desktop 命令审批、拒绝、工具续聊及冷启动历史通过。批准的命令只执行一次，工具结果进入模型续聊，拒绝保持零执行。真实 Java 的 CSV 行数、字节上限及导出时授权也通过。[工具续聊](../../management/testing/results/litellm-parity-20261114/round-142/formal/product-COMMAND_TOOLS/replay.log) · [CSV](../../management/testing/results/litellm-parity-20261114/round-142/formal/product-CSV/replay.log)

正式镜像直接加载镜像内已安装的实现，完成 517 项 PostgreSQL／Redis 实库回归，退出码为 0。测试摘要记录 63 条警告，解释器退出时另有 Redis 客户端析构异常，详见日志。[同镜像实库回归](../../management/testing/results/litellm-parity-20261114/round-142/formal/storage.log) · [退出码](../../management/testing/results/litellm-parity-20261114/round-142/formal/storage.exit)

正式镜像六组拓扑共 120 个样本，实际发送、HTTP 状态、SSE 终态、用量、每侧 200 笔可关联费用及可信组织、Team、User、Tag 日报均配对。`retry` 的四个跨模型读超时样本各发送四次、返回 408，主行和两条附属行按已配对的部署及金额结算。严格对照仍有 19 个 Key 消费头、8 个供应商 Cookie 和预算窗口持久化差异。第 132 轮原始归档通过 SHA-256，复用的第 138 轮原版结果与该归档有 10 个 Key 消费头差异，其余逐样本字段一致。两次重试拓扑首跑在第 12 个样本触发探针的 12 秒客户端等候超时，保留首跑，单独补跑收齐 20 个样本。[首跑超时日志](../../management/testing/results/litellm-parity-20261114/round-142/topology-pair/retry-r2-first/candidate-error.txt) · [完整逐样本证据](../../management/testing/results/litellm-parity-20261114/round-142/topology-pair/resumed/broad-projection.json) · [日报与严格差异](../../management/testing/results/litellm-parity-20261114/round-142/topology-pair/resumed/broad-comparison.json)

默认 Key 消费缓存用同批、分批两套实际入账时序复验。两侧每套在 TTL 到期前的三个 JSON 头相同，过期后的 SSE 头等于各自已结算余额。同批均为 `0.05`，分批原版 `0.049999999999999996`、候选 `0.05`，相差一个浮点步长。两侧各 10 笔费用合计 `0.204`，可信日报匹配。消费头严格差异继续跟踪。[默认缓存与逐笔证据](../../management/testing/results/litellm-parity-20261114/round-142/key-spend-default/summary.json)

分别激活组织、User、Tag 的 `1mo` 额度。两条入口每组两次实际发送并成功，随后两次均 422、零发送，JSON、SSE 终态及错误类型配对。每侧六笔成功各 `0.026`，与公开调用 ID 关联；另各有六笔零费用失败，失败响应未公开调用 ID。九个可信 Tag 日报匹配。首笔成功后组织即时回读原版为 `0`、候选 `0.026`，后续两侧均为 `0.052`。月度重置日期是同一时刻，原版使用 `Z`，候选使用 `+00:00`。候选窗口表写入 15 行，原版使用自身预算状态，窗口表无写入。[配对验证](../../management/testing/results/litellm-parity-20261114/round-142/active-monthly-budget/verified-observations.json) · [回读原始投影](../../management/testing/results/litellm-parity-20261114/round-142/active-monthly-budget/summary.json)

候选的上海月界故障场景按产品合同复验。第 18 轮归档校验通过，Debian 12 测试时钟库的内容与归档哈希一致。首次复跑卡在 glibc，随后旧夹具的 Hook UTC 字面值、日志诊断 Tag 和关联列仍沿用旧契约，调整夹具后同一正式镜像通过。真实 PostgreSQL 暂停期间在途流正常完成，新请求 503、零发送。强停并重启 Redis 和网关后，AOF 保留的单笔 `0.102` 按原 Team 和三个可信部门 Tag 恢复。相同记录再次回放后，费用、原 Key `0.154`、组织／User／三个 Tag 的新月窗口各 `0.102`、按 UTC 开始日归档的六个可信日报各 `0.154` 和三次成功均相同。兄弟部门使用原 Key 首次 422、零发送，调额后 200、首次新增一次上游。另一个双流取消样本在同一 Key 上恢复准入，继续的流结算一次，取消流无费。已验证该跨月故障组合，旧版格式和完整跨版本回切仍单独跟踪。[故障与回放证明](../../management/testing/results/litellm-parity-20261114/round-142/calendar-recovery-report/proof.json) · [实库窗与日报快照](../../management/testing/results/litellm-parity-20261114/round-142/calendar-recovery-report/fault/settlement-snapshots.jsonl) · [时钟首跑失败](../../management/testing/results/litellm-parity-20261114/round-142/calendar-recovery/fault/candidate-proxy.log) · [旧 Hook 失败](../../management/testing/results/litellm-parity-20261114/round-142/calendar-recovery-bookworm/fault/candidate-error.txt) · [旧日志断言失败](../../management/testing/results/litellm-parity-20261114/round-142/calendar-recovery-utc-z/fault/candidate-error.txt)

固定原版与第 142 轮正式镜像各采集两条入口共 24 个 Key 到期及模型范围样本。到期等号的四个样本和 Team、成员范围均空的两个样本，候选零发送、原版各发送一次。其余 18 个样本配对 HTTP、发送、公开错误和 JSON 终态。两侧各有 24 笔账务，候选 10 笔成功 `0.260`、14 笔零费失败，原版 16 笔成功 `0.416`、8 笔零费失败。所有成功费用均按公开调用 ID 配对到原组织、员工、Team、模型部署；三个可信 Tag 分别与本侧成功笔数和金额相符。六个差异按 §1.3 保留原定授权及到期边界。热改绑、成员并发及共享限额仍单独跟踪。[逐项验证与证据哈希](../../management/testing/results/litellm-parity-20261114/round-142/key-lifecycle-run/proof.json) · [候选逐请求](../../management/testing/results/litellm-parity-20261114/round-142/key-lifecycle-run/candidate-http.jsonl) · [原版逐请求](../../management/testing/results/litellm-parity-20261114/round-142/key-lifecycle-run/isolated-fixture-http.jsonl)

直接上游 HTTP 失败日志已在正式镜像复验。固定原版与候选配对 5 个请求、9 次实际发送、5 笔费用及归属，34 种查询的 64 条结果中，修复前 15 处诊断标签差异归零。12 条可信日报与修复前候选逐行一致。流内失败与日志筛选分支仍开放。[修复前后与原版配对](../../management/testing/results/litellm-parity-20261114/round-142/log-diagnostics/proof.json)

同版单模型、多模型和 JSON／SSE 混合负载性能配对通过既有 p95、吞吐量、PostgreSQL 语句、连接数和结算排空门槛。每个负载两侧各发送、结算 448 次，多模型与混合负载均按两个部署各发送 224 次。混合负载两侧各 224 条 SSE。三组候选／原版 SQL 语句数分别为 661／720、637／674、595／578。[单模型结果](../../management/testing/results/litellm-parity-20261114/round-142/performance/single.json) · [多模型结果](../../management/testing/results/litellm-parity-20261114/round-142/performance/multimodel.json) · [混合负载结果](../../management/testing/results/litellm-parity-20261114/round-142/performance/mixed.json)

关闭企业接点后，在正式镜像加载两次配置，检查显式与内建回调顺序及拒绝后停止。原生 Redis 脚本失败探针分别验证失败拒绝与本地降级，覆盖 RPM、并发的只读检查和 TPM 预占。另在正式镜像的限流组件中通过真实网络断开 Redis，验证 RPM、并发和 TPM 在失败拒绝及本地限流模式的行为。首跑夹具漏判原生熔断，修正夹具后重连并等到熔断恢复，Redis 没有故障期新增写入，原并发槽释放，预占的 4 token 按实际 1 token 结算。网关在途终态与账本一起遇到断线的组合仍待配对。[原生回归](../../management/testing/results/litellm-parity-20261114/round-142/native-callbacks/probe.log) · [断线首跑](../../management/testing/results/litellm-parity-20261114/round-142/redis-network/first/probe.log) · [重连结果](../../management/testing/results/litellm-parity-20261114/round-142/redis-network/probe-retry.log)

### 第 143 轮限额热更新与月度预算时间戳

用第 142 轮正式镜像 `5c7a4a30` 和固定原版配对，在隔离的真实 PostgreSQL、Redis 及合成供应商上执行。修复镜像 `sha256:b5316a02e0b322aa94345de54f55b7cdcb79e313f7fc291ff6d76affce144ae4` 在第 142 轮冻结镜像上只覆盖 `daswork_enterprise/subjects.py`。该镜像用于定向验证，正式冻结与 §7 全量验收待执行。[基础冻结版本](../../management/testing/results/litellm-parity-20261114/round-143/monthly-fix/base-source.txt) · [源码补丁](../../management/testing/results/litellm-parity-20261114/round-143/monthly-fix/source.patch) · [镜像摘要](../../management/testing/results/litellm-parity-20261114/round-143/monthly-fix/image.txt)

预算创建和读取、组织、Tag、User 五个入口检查整秒、毫秒、小数尾零、带偏移输入和存量空值，共 25 个时间戳。修复前 21 个非空值与原版的字面值不同。修复后全部匹配，统一输出 UTC `Z`，有小数时保留六位，四个存量空值保持 JSON `null`。修复前后以及原版的数据库时间值一致。组织首笔消费即时回读和窗口持久化分别跟踪。[修复前后与固定原版](../../management/testing/results/litellm-parity-20261114/round-143/verified-observations.json)

Key RPM 的 10 个请求配对，两条入口覆盖 JSON 和 SSE。主 Key 限额由 1 调到 12 后恢复发送，降回 1 后再次拒绝。同 Team 第二把 Key 和独立 Team 的 Key 均继续发送。Team RPM 的三次管理更新，候选均返回 400，原版均为 200；使用候选真实数据库的原生限额字段继续验证，调高后热 Key 的第一笔候选 200 并发送一次，原版 429、零发送，另一把同 Team 的 Key 两侧均可用。19 个限额推理样本的状态、实际发送及终态匹配。各自 20 笔账务按公开调用 ID 核对，候选 14 笔成功共 `0.364`，原版 13 笔成功共 `0.338`。差异为一笔原归属费用，三个该组可信 Tag 各多一次成功、少一次失败。修复镜像和第 142 轮候选的限额结果及六个可信 Tag 日报配对。Team 管理和热缓存语义，以及窗口到期、TPM 热更新仍开放。首跑探针错误提交了只用于 Key 创建的字段，候选返回 400。修正请求后重跑，首跑记录保留。[限额和账务证据](../../management/testing/results/litellm-parity-20261114/round-143/verified-observations.json) · [探针首跑](../../management/testing/results/litellm-parity-20261114/round-143/limits-monthly/candidate-error.txt)

### 第 144 轮 Team 限额管理与热更新

开发镜像 `sha256:c54d77d1141a14ea3c48c8aa54413f26053596612f51d974e24123d115a6aaa3` 基于第 142 轮冻结镜像，包含第 143 轮预算重置时间格式和本轮 Team 限额修复。写入沿用企业 Master 路由和现有 Team 更新语句。省略字段保留旧值，显式 `null` 清除该限额，零值参与准入。读取和推理共用原生 Team 表的两个计数上限，推理继续使用已提交的绑定和现有 Redis 限流器。正式镜像及产品联验待执行。[源码基线](../../management/testing/results/litellm-parity-20261114/round-144/team-limits-fixed/base-source.txt) · [补丁](../../management/testing/results/litellm-parity-20261114/round-144/team-limits-fixed/source.patch) · [镜像摘要](../../management/testing/results/litellm-parity-20261114/round-144/team-limits-fixed/image.txt)

24 个管理样本的状态、RPM/TPM 存储值和回读字段匹配固定原版。首设、调高、调低、保留省略值、清空、零值及数值转换均有控制，负数和小数 422，未知 Team 404，普通 Key 403。修复前 20 个状态有差异。成功回包已提供 `data` 下的限额，候选原有顶层模型及封禁状态继续回传。完整管理响应字段和错误体仍有差异。相同 PostgreSQL 回归用例在旧镜像 400 处失败，新版本通过。限流、Key 更新及预算相关 11 项实库回归通过，进程退出仍有已记录的 Redis 客户端析构异常。修改文件的 strict lint 和类型检查通过。[逐项配对](../../management/testing/results/litellm-parity-20261114/round-144/verified-observations.json) · [修复前](../../management/testing/results/litellm-parity-20261114/round-144/storage-regression-before.log) · [修复后](../../management/testing/results/litellm-parity-20261114/round-144/storage-regression-after.log) · [定向实库](../../management/testing/results/litellm-parity-20261114/round-144/storage-after.log) · [类型检查](../../management/testing/results/litellm-parity-20261114/round-144/type-check.log)

两条 Responses 入口配对 46 个推理请求。16 个修复前误放行请求在修复后与原版同为 429、零发送和零费用。同 Team 两把 Key 共用限额，独立 Team 对照继续发送。调高、省略字段及清空后分别仍有两个热 Key 样本原版持旧限额返回 429，候选读取已提交限额并发送，合计六处。另有七个请求的 Team 限额头不同。三侧各 46 笔费用均与公开调用 ID、实际部署和组织／Team／User 关联。候选修复前 46 次发送共 `1.196`，修复后 30 次共 `0.780`，原版 24 次共 `0.624`。每侧六个可信 Tag 日报均与该侧费用及终态相符，修复后在 RPM 和 TPM 两组的每个可信 Tag 比原版各多三次成功、少三次失败。诊断 Tag 日报差异保留在证据中。这六处准入差异继续跟踪。[逐笔账务、日报和响应头](../../management/testing/results/litellm-parity-20261114/round-144/verified-observations.json)

同一开发镜像和固定原版各在隔离 Redis 实测 12 秒的 RPM、TPM 窗口。12 个请求在两侧的实际发送、HTTP 状态、JSON／SSE 终态一致。两种限额都阻断同 Team 的第二把 Key，独立 Team 可用且不改原计数。观察到 Redis 计数和窗口键实际过期后，第二把 Key 立即成功，原 Key 在新窗口继续受同 Team 限制。两侧 RPM 拒绝后计数由 1 到 2，TPM 拒绝后保留 18 token，新窗口分别从 1 和 18 开始。每侧 8 次实际发送、8 笔正费用共 `0.208` 和 4 笔零费用。每侧六个可信 Tag 各 4 次成功、2 次失败、`0.104`。首跑探针错误假定 RPM 拒绝不改变计数，保存首跑并改按各侧实测记录拒绝后的计数，再验证独立 Team 不改计数和真实到期。此场景保持限额固定，不能推定上面六个改限或重写后的热缓存差异已经消除。[窗口、费用与日报](../../management/testing/results/litellm-parity-20261114/round-144/team-window-expiry/proof.json) · [首跑探针](../../management/testing/results/litellm-parity-20261114/round-144/team-window-expiry-first/isolated-fixture-error.txt)

### 第 145 轮跨版本账务与响应缓存隔离

三组切换各使用单独的真实 PostgreSQL、Redis AOF 和合成供应商。两个组织各持原会话 Key，并发完成两条在途 SSE。强停网关和 Redis 后，两条待结算记录的 AOF 恢复字节均相同。首跑保留的快照显示，网关已退出时，先前送达 PostgreSQL 的语句仍会在解除暂停后提交。随后用临时数据库表锁及结束失联连接确定未提交边界，并另外复现提交结果未知且后来提交的情形。测试数据库只包含合成数据。[首跑回切快照](../../management/testing/results/litellm-parity-20261114/round-145/first-rollback/before-switch.json) · [确定未提交](../../management/testing/results/litellm-parity-20261114/round-145/rollback-cold/proof.json) · [提交结果未知](../../management/testing/results/litellm-parity-20261114/round-145/rollback-unknown/proof.json)

第 144 轮开发镜像切到第 134 轮正式镜像 `fda87d11` 时，两种时点均在就绪时清空积压，收取或识别两个组织各一笔 `0.026`。在第 134 轮继续请求，再放入两条原记录并返回第 144 轮，费用、回执、Key、月度预算和日报在重复回放前后逐字节相等。每组最终 10 笔账务、7 次实际发送，组织分别累计 `0.104` 和 `0.078`，原 Key 与各自费用合计相符。第 133 轮正式镜像 `d978b645` 以关闭缓存的配置生成 `Cache OFF` 积压，第 144 轮恢复两笔并增加对应 Key 消费。已由第 133 轮结算的首笔及返回该版后的新增费用仍未增加 Key 消费，两把 Key 各差 `0.052`。三组的每笔费用均按公开调用 ID 核对组织、Team、User、实际部署及可信部门 Tag。更早格式及生产历史来源继续跟踪，原地替换尚未验收。[第 144 轮与第 134 轮未提交](../../management/testing/results/litellm-parity-20261114/round-145/rollback-cold/proof.json) · [已提交后重放](../../management/testing/results/litellm-parity-20261114/round-145/rollback-unknown/proof.json) · [第 133 轮 Key 累计缺口](../../management/testing/results/litellm-parity-20261114/round-145/upgrade-cold/proof.json)

同输入的响应缓存探针使用两个组织、三位员工，其中两位属于同一 Team。固定原版与第 144 轮在默认 JSON 和显式命名空间 SSE 两组中，另两位员工的首请求均取得第一位员工的合成输出。第 145 轮沿用原生缓存读写和控制项，以网关验证的组织、员工、Team 和原命名空间生成隔离命名空间，不新增存储和核心接点。已有共享缓存键在本版成为冷缓存。回归以供应商实收请求及独立输出为依据，修复前失败，修复后每组各发送三次、同一身份重复命中三次。12 笔记录均核对组织、员工、Team、部署、用量、缓存键和可信 Tag，正费用由两笔 `0.052` 变为六笔 `0.156`。日表和预算与本侧逐笔金额一致。SSE 首跑误把正常数据帧当作命名事件，第二次探针的供应商终态没有可缓存的输出，修正这两处后复跑。开发镜像 `sha256:afb5c98c0461e4db9247007c38e157a0eb3475a90729287d9dd891e5190201ff` 另通过 34 项相关实库回归，合并冻结、正式镜像产品联验和更早版本的回切隔离仍开放。[固定原版](../../management/testing/results/litellm-parity-20261114/round-145/cache-scope/reference/proof.json) · [修复前反例](../../management/testing/results/litellm-parity-20261114/round-145/cache-scope/regression-before.log) · [修复前实测](../../management/testing/results/litellm-parity-20261114/round-145/cache-scope/before-cache/proof.json) · [修复后实测](../../management/testing/results/litellm-parity-20261114/round-145/cache-scope/after-cache/proof.json) · [实库回归](../../management/testing/results/litellm-parity-20261114/round-145/cache-scope/storage.log) · [源码差异](../../management/testing/results/litellm-parity-20261114/round-145/cache-scope/source.patch)

当前唯一结论维护在本文开头及原计划开头。历史验收按日期和 SHA 保留；每完成一项更新其状态及证据，不用完成百分比表达进度。若发现新分支，先补入清单并映射后执行，不将本文件当前行数当作永久封闭的能力边界。

2026-11-14，隔离正式构建 `7d3fe74d` 的历史结果包括离线审计、124 项实库回归、单模型负载、七服务部署、一条 Java 和三条 Desktop 联验。后续构建 `6be59739` 通过离线审计、151 项实库回归、隔离七服务部署和真实 Desktop 登出故障联验。构建 `a0540144` 通过离线审计、162 项实库回归和六组定向复跑。逐分支结果、剩余差异和所用版本见[执行记录](litellm-enterprise-behavior-parity-execution-20261114.md)。

同一 PostgreSQL 和 Redis 另做第 144 轮 → 第 145 轮 → 第 144 轮回切。两个原共享缓存键仍在时，第 145 轮的 12 个请求仅复用各自身份的输出，首次访问分隔为六个新缓存键，各发送一次。回切第 144 轮后 12 个请求均命中两个原共享键并重现跨主体输出，零上游发送。36 笔费用明细和回执的调用 ID 唯一，累计八次实际发送、八笔正费用共 `0.208`，Key 累计、预算和可信日报均与各自费用相符。回切实验使用隔离的合成数据，旧镜像的缓存隔离仍未达到要求。[镜像、实际发送和账务证据](../../management/testing/results/litellm-parity-20261114/round-145/cache-scope/roundtrip/proof.json) · [回切断言](../../management/testing/results/litellm-parity-20261114/round-145/cache-scope/verify-roundtrip.py)

### 第 146 轮会话撤销后的响应缓存

开发镜像 `sha256:f6613e2bda8887c539e02a42d98dd0bf622d9d9e19bd140fa48a0424894f74da` 基于第 145 轮开发镜像 `afb5c98c`，仅覆盖 `daswork_enterprise/inference.py`。命中响应缓存时，企业包在返回内容前调用现有的会话准入检查。未命中时沿用物理发送前检查。检查拒绝沿用现有失败结算。在镜像内安装的代码上通过 518 项 PostgreSQL／Redis 实库回归，退出码为 0，仍有 63 条测试警告和进程退出时的 Redis 客户端析构异常。[镜像摘要](../../management/testing/results/litellm-parity-20261114/round-146/cache-revocation/image.txt) · [源码差异](../../management/testing/results/litellm-parity-20261114/round-146/cache-revocation/source.patch) · [实库回归](../../management/testing/results/litellm-parity-20261114/round-146/cache-revocation/storage.log)

使用独立 PostgreSQL、Redis 和合成 TLS 会话接口保留同一未过期 Key，在两条入口各执行冷请求、热命中、会话拒绝、会话恢复。第 145 轮的两个拒绝阶段请求仍返回 200 和缓存内容，严格断言失败。第 146 轮两者均返回 400，无缓存键、无响应内容和 SSE 终态，零实际发送。两笔原组织、Team、User、部署和可信 Tag 的失败费用均为零，用量为零。会话检查恢复后，同一 Key 再次命中。每侧全程两次发送、八笔结算，费用合计 `0.052`，Key、月度预算和可信日报金额与逐笔记录相符。[修复前反例](../../management/testing/results/litellm-parity-20261114/round-146/cache-revocation/regression-before.log) · [修复前实测](../../management/testing/results/litellm-parity-20261114/round-146/cache-revocation/synthetic-before/proof.json) · [修复后实测](../../management/testing/results/litellm-parity-20261114/round-146/cache-revocation/synthetic-after/proof.json)

最初的真实 Java 夹具已验证 Chat 转换路径的 JSON 冷写和热命中。Chat Completions 转换 SSE 正常完成，20 秒内未观察到新缓存键，该次流程在撤销前停止。此结果只覆盖该夹具的转换路径。[Java 联验日志](../../management/testing/results/litellm-parity-20261114/round-146/cache-revocation/java-before/replay.log)

使用同一产品联验脚本分别驱动第 145、146 轮镜像。Desktop 经锁定的 app-server 登录并进行普通流式聊天，测试入口在内存中复用该请求的授权。随后只将合成供应商改为可缓存的原生 Responses 接口，逐条证明冷请求各发送一次、热请求零发送。真实 Desktop 登出使 Java 会话撤销；隔离的 PostgreSQL 删除故障让原 Key 仍留在网关。重放时 Key 均剩约 24 小时，两条缓存键均剩 275 秒以上。第 145 轮两个重放均为 200，包含原内容及完成终态，各记一笔零费用、15 token 的成功，日报各增两次成功。第 146 轮两个重放均为 JSON 400，错误为 `NATIVE_SESSION_CHECK_UNAVAILABLE`，无缓存键、无原内容和 SSE 终态，各记一笔零费用、零 token 的失败。两版均零实际发送。六个请求的费用行逐一用公开调用 ID 关联并核对组织、员工、Team、可信 Tag 和实际部署。第 146 轮每个组织、Team、User 和两个可信部门 Tag 的日报各增两次失败，金额和用量不增；已有清理任务随后完成原 Key 删除。一次第 146 轮启动在 schema 检查处退出，保留日志；同镜像配对复跑成功。真实登出不可恢复旧会话，恢复后同 Key 热命中的结果来自前述合成 TLS 联验。流中回退到缓存见第 147 轮，正式冻结仍待验。[独立配对验证与原始工件哈希](../../management/testing/results/litellm-parity-20261114/round-146/cache-revocation/java-native-pair.json) · [修复前反例](../../management/testing/results/litellm-parity-20261114/round-146/cache-revocation/java-native-before/replay.log) · [修复后联验](../../management/testing/results/litellm-parity-20261114/round-146/cache-revocation/java-native-after-pair/replay.log) · [启动首跑](../../management/testing/results/litellm-parity-20261114/round-146/cache-revocation/java-native-after/replay.log)

### 第 147 轮流中缓存回退和护栏选择

用第 146 轮镜像和两组合成 Router 场景，先让主供应商以流内 429 失败、备用部署完成并写入缓存。再证明会话有效时只发送主供应商一次，其余内容由备用缓存回放。在第三次请求的主供应商收到请求后撤销会话。修复前，无论主流是否已发文本，网关都会公开备用缓存内容。修复后，企业包在释放首个备用缓存事件前复核现有 Java 会话检查、Key 和模型绑定及 Router 快照。主流无公开输出时返回 JSON 400；已转发输出时保留原输出，以 `response.failed` 和 `[DONE]` 收尾。两个场景均零备用发送，失败费用行保留主供应商 20 输入、3 输出及 `0.026`，不记录被拒绝的缓存或其用量。首跑未打开 Router 缓存，未作为反例；复跑先验证热命中。[真实命中后的修复前反例](../../management/testing/results/litellm-parity-20261114/round-147/fallback-cache/regression-before-cache-on.log) · [修复后定向回归](../../management/testing/results/litellm-parity-20261114/round-147/fallback-cache/regression-final.log)

企业包在请求入口选择并冻结护栏候选，分别与请求选项和实际部署配置共同决定调用范围。核心按调用方提供的列表复用原生执行顺序、并行能力和计时；普通原生入口仍按自身回调和流水线运行。覆盖挂载两份改动源码后，98 项定向回归通过，包括企业请求前后护栏、缓存回退和无企业接点的原生回调与 Redis 降级控制。TypeScript 测试项目、企业 Python 定向类型检查和 Ruff 均通过。该组使用合成流和会话钩子，不替代真实 Java 验收。接续以第 146 轮镜像挂载两份生产源码，520 项实际 Redis／PostgreSQL 回归通过；该结果不替代同一正式镜像的验收。[实库回归](../../management/testing/results/litellm-parity-20261114/round-147/storage-overlay/replay.log)


用固定参考镜像和第 146 轮开发镜像配对真实 Redis 断线，先等到客户端收到 `response.output_text.delta`，再从隔离网络断开 Redis，确认网关套接字无法连通。两个网关均拒绝并发新调用（503、零上游发送），在途流均以 `response.completed` 和 `[DONE]` 结束。该流每侧只记一笔成功费用 `0.026`，输入 10、输出 8，原 Key 累计相同。断线和重连后观测到两边均残留一个并发槽及 23 个预占 token。重连最初四次重试均零发送，候选为 429、RPM 从 1 增至 5，参考镜像为 503、RPM 保持 1。候选记录四笔零额失败，参考镜像记录五笔；组织、Team、User 汇总分别有四次、五次失败，两边 Tag 行也不同。该探针未跨过断路器恢复等待期，不据此推断后续是否放行。[配对核验及原始工件哈希](../../management/testing/results/litellm-parity-20261114/round-147/redis-terminal/verified-observations.json)

另用同一镜像组合在 JSON `/responses` 和 SSE `/v1/responses` 分别复验组织月预算。每条入口的前两次各发送一次，最终公开消费为 `0.026` 和 `0.052`，第三次均 422 且零发送；组织月重置时间均为上海月界对应的 UTC `Z` 字面值。候选在响应返回时从月窗口读到新消费；参考镜像的首笔 Key 已提交时组织回读仍是零，约 6 秒后组织表批写完成才公开 `0.026`。候选直接读取结算窗口，未重复写组织表。批写间隙的公开差异保留为开放分支；此对照未复验 User 或 Tag 回读。[配对核验及原始工件哈希](../../management/testing/results/litellm-parity-20261114/round-147/monthly-readback/verified-observations.json)

### 第 148 轮 Team 限额缓存窗口

用户确认按固定参考镜像复现 Team 限额下调：在所测的热缓存窗口内，Team 写入后的第一个热 Key 请求可以使用其原来的较高 RPM 或 TPM 限额发送一次，随后请求使用已提交的新限额。若先到的是冷 Key，立即使用新限额。省略限额的 Team 写入不改数据库中的限额，但仍会刷新 Team 缓存窗口。这项选择不改变会话撤销、组织／人员／模型准入、授权范围、预算或上游发送前复核。

现有 Team 更新原子推进原生 `updated_at`，现有准入查询带回该时间。网关复用原有本地授权对象缓存的 TTL 和容量，分别记下 Key 初次看到的 Team 限额和当前进程已看到的 Team 版本。选择值只传给 RPM 检查、TPM 预占及结算；Redis 仍负责限额计数。没有新增查询、表、Redis 键或后台任务。当前证据覆盖单网关进程，两实例交错刷新、生产存量迁移不由本轮结果推定。

在第 146 轮镜像挂载改动，使用固定参考镜像、隔离 PostgreSQL 和 Redis、同一合成供应商，分别复跑 48 个调高和调低样本、16 个下调后冷 Key 样本，以及第 144 轮的 46 个原始推理样本。110 个样本的两入口状态、实际发送和 JSON／SSE 终态均匹配。各组分别发送 32、8、24 次；两侧分别计费 `0.832`、`0.208`、`0.624`。每笔账务按公开调用 ID 核对组织、User、Team、实际部署和可信 Tag；可信 Tag 日报逐组匹配。旧候选在 48 样本的十笔请求上不同，第 144 轮旧候选的六处准入差异也不再出现。诊断 Tag、部分响应头以及计数写入时点另行记录；不得以该配对代替第 7 节的同镜像验收。[探针、配对和工件哈希](../../management/testing/results/litellm-parity-20261114/round-148/team-cache-evidence.json)

Team 响应单独复跑同一组 48 个样本。成功 SSE 不再发出 Team 限额头，TPM 拒绝复用原生限流器的同一错误格式；状态、实际发送、终态和费用保持匹配。逐项核对的 Team 限额头和错误字段已无差异，按实际请求时间生成的重置时间不作字面相等要求。Team 和 schema 定向实库回归 24 项通过；首跑分别发现临时表缺少原生时间列、测试夹具缺少时钟，修复后复跑。[定向实库日志](../../management/testing/results/litellm-parity-20261114/round-148/storage-targeted/replay.log)

Redis 重连延时对照使用固定参考镜像和第 147 轮未含 Team 改动的冻结镜像。重连初期，独立组织的 Key 在候选返回 200、发送一次，在参考侧返回 503、零发送。开流约 78 秒后两侧独立 Key 均返回 200；原 Key 在约 78 秒和 100 秒均 429、零发送，Redis 中仍有一个并发槽。两个在途流均完成，原 Key 各记 `0.026`，独立 Key 的成功在候选为两笔、参考为一笔。未等待并发槽一小时自然到期，未将早期状态及失败统计差异计为一致。[延时配对和工件哈希](../../management/testing/results/litellm-parity-20261114/round-148/redis-terminal-late/verified-observations.json)

另以第 146 轮写入、第 147 轮冻结镜像读取验证两组织的较大积压。两笔在途流实际生成待写费用，再据此扩充 1,026 条合成记录和一条坏记录；Redis 强停后 AOF 还原 1,029 条且摘要一致。坏记录使就绪和真实请求均 503，零发送且数据库与切换前相同。移除坏记录后恢复 1,028 条，重复回放到账快照逐字节相同。每个组织累计 515 笔、`13.390`，Key、预算窗口和组织／User／Team／可信 Tag 汇总匹配；两把原 Key 再发送后增至每组织 516 笔。该结果使用两版共享的费用格式，不替代旧格式、原地迁移或最新候选验收。[逐笔恢复核验](../../management/testing/results/litellm-parity-20261114/round-147/formal/backlog/verified-observations.json)

### 第 149 轮冻结与同镜像检查

冻结提交 `a8d948dad7b2770a6eb9b2a1ec4eb282554a6295`，LiteLLM subtree `11eb59752d362f2a34e9ae6c8b567cc2fd0531a6`。在隔离副本运行正式构建入口，产出 `sha256:c904fdcf13a3cc920e58ddd7652864946a2d5db45762567cc12f324cb487326e`，镜像标签与冻结提交、树一致。流内缓存复核留在流对象，失败费用结算复用现有函数。冻结源码通过 `make check-daswork`：企业包零类型错误，25 个核心文件无新增类型诊断。工作区原 Git 索引未动。[冻结身份](../../management/testing/results/litellm-parity-20261114/round-149/formal/revision-source.txt) · [镜像摘要](../../management/testing/results/litellm-parity-20261114/round-149/formal/revision-image.txt) · [严格静态门禁](../../management/testing/results/litellm-parity-20261114/round-149/formal/static.log)

真实 Java 登出用例通过。保持原 Key 在库且两条入口均先证实热命中；配对使用第 146 轮留存的修复前证据和本轮正式镜像。修复前 `/responses` JSON、`/v1/responses` SSE 均 200 并返回旧内容，每笔零额、15 token；修复后均 400 `NATIVE_SESSION_CHECK_UNAVAILABLE`，不回传内容、缓存键或 SSE 终态，每笔只追加一条原组织、Team、User、部署及可信 Tag 的零额、零 token 失败记录。前后回放均零实际发送。故障解除后确认原 Key 被清理。[两入口前后对照](../../management/testing/results/litellm-parity-20261114/round-149/formal/java-native-pair.json) · [真实 Java 与 Desktop 回放](../../management/testing/results/litellm-parity-20261114/round-149/formal/product-LOGOUT_REJECTION/replay.log)

月度预算固定镜像配对覆盖组织、User、Tag 各两入口。每侧 18 个推理请求中，12 次实际发送各计 `0.026`（10 输入、8 输出），其余六次均 422、零发送、零额、公开响应无调用 ID；可信 Tag 逐项一致。两侧重置时点均为上海下月月初。组织、User 的公开消费最终相同；本轮候选首次响应后读回即为新值，参考侧首次仍为旧值，首次确认新值约在发起请求后 3.3 至 4.1 秒。Tag 公开接口两侧均无消费字段。原版诊断 Tag 和首次金额回读差异继续开放。[月度预算逐笔核验](../../management/testing/results/litellm-parity-20261114/round-149/monthly-readback/verified-observations.json)

同版真实 Redis 断线重跑对照第 148 轮已核验的固定参考镜像证据。两边在断线期间对新请求返回 503、零发送，在途流均完成并且原 Key 各结算一次 `0.026`（10 输入、8 输出）。重连后候选原 Key 的前四次重试为 429，独立 Key 为 200 并发送一次；参考镜像两类均为 503、零发送。参考日志记录原生 Redis 断路器开启 60 秒；两个镜像约 78 秒后均允许独立 Key，原 Key 约 78 秒和 100 秒时仍 429，均残留一个并发槽。暂未核对槽到期自然恢复。公开错误和失败费用条数仍不一致，不能计为通过。[正式候选断线配对](../../management/testing/results/litellm-parity-20261114/round-149/redis-terminal-late/verified-observations.json)

正式镜像的首次实库套件为 521 通过、1 失败。创建的 Key 在省略 RPM 字段的更新后，Redis 协调检查出现 `TimeoutError`，实际 503，预期 429；超时原因未证实。使用同一摘要和全新 PostgreSQL、Redis，两项 Key RPM 定向复跑通过，随后完整复跑 522 项全部通过，含两种流内备用缓存拒绝和 Team RPM／TPM 热更新。仍有原测试警告和进程退出时 Redis 客户端析构异常。[首次实库套件](../../management/testing/results/litellm-parity-20261114/round-149/formal/storage.log) · [定向复跑](../../management/testing/results/litellm-parity-20261114/round-149/formal/storage-key-rpm-confirmation.log) · [完整复跑](../../management/testing/results/litellm-parity-20261114/round-149/formal/storage-confirmation.log)

同版真实 Java／Desktop 还确认两处发送前撤权：首笔供应商失败进入重试等待期间、计数供应商凭据等待期间。前者零第二次发送，后者零计数发送。原会话线程可恢复；在途调岗保留原 Team 费用，新请求按目标 Team 结算，撤权后两个历史结果在管理端不可见。普通流式聊天及登出清理通过。[真实 Java 撤权、调岗与历史](../../management/testing/results/litellm-parity-20261114/round-149/formal/product-WRITER_TREE_HISTORY/replay.log) · [普通流式](../../management/testing/results/litellm-parity-20261114/round-149/formal/product-NORMAL/replay.log)

同版六个隔离产品场景全部通过。Desktop 双流停止只中断所选流，实测 2.897 秒确认预占释放，后台流正常完成，两条原线程可继续，冷重启不重放。命令批准执行一次、拒绝零执行，冷重启沿用原 Key。CSV 空结果与 10,000 行均与网关字节一致，超过行数或 4 MiB 返回 413，导出期间撤权或组织范围变化分别返回 401、409。关闭企业接点时配置回调顺序和 Redis 降级的三项原生控制通过。这些结果使用合成供应商，未向付费供应商发请求。[产品用例、证据和校验值](../../management/testing/results/litellm-parity-20261114/round-149/formal/product-evidence.json) · [原生控制](../../management/testing/results/litellm-parity-20261114/round-149/formal/native-controls.log)

同版未挂载生产源码的 Team 配对通过：48 个热 Key 样本、16 个下调后冷 Key 样本及第 144 轮的 46 个原样本。每侧依次有 32、8、24 次实际发送，分别计 `0.832`、`0.208`、`0.624`，逐请求状态、终态、归属及可信 Tag 统计一致。热 Key 的 48 个样本也核对了限额头及脱敏错误，仅归一化动态重置时刻。按确认的参考行为，Team RPM 或 TPM 下调后先到的热 Key 用旧限额多发一次，后续按新限额拒绝；首笔冷 Key 直接使用新限额。结论适用于单网关进程。[正式镜像三组配对及原始工件哈希](../../management/testing/results/litellm-parity-20261114/round-149/team-cache-evidence.json)

第 146 轮写入、同一第 149 轮正式候选读取，两组织 Redis AOF 强停恢复通过。AOF 复原 1,029 条且摘要一致；坏记录使就绪检查及真实推理均 503，零上游发送、数据库无变化。移除坏记录后逐笔落下 1,028 条有效待写记录，重复回放账务快照逐字节一致。每组织最终有 515 笔、`13.390`，原 Key、预算与可信日报一致；原 Key 各发一个新请求后，每组织增至 516 笔。仅覆盖所测兼容队列格式；生产原地替换仍缺匹配备份及独立账务证据。[恢复、重复回放及工件哈希](../../management/testing/results/litellm-parity-20261114/round-149/formal/backlog/verified-observations.json)

六组 Router 拓扑同版采样并与固定参考复核：120 个样本的状态、实际发送、JSON／SSE 终态、每侧 200 笔关联费用及可信日报一致。四个跨模型超时样本都实际发送四次、返回 408；比旧候选少一笔错误归给主部署的附属费用，修复后按一次主、一次备用附属费用结算。严格比较仍有 19 个 Key 消费头和 8 个供应商 Cookie 差异，六组预算窗口存储也不同；两份参考工件之间本身有 10 个 Key 消费头差异。首次汇总缺少镜像摘要文件，补齐后从 84 份哈希校验通过的原始工件重算，无需重发请求。合成 Cookie 被候选过滤，后续跟踪见 §6.1。[逐项差异与原始工件摘要](../../management/testing/results/litellm-parity-20261114/round-149/topology-pair/verified-observations.json) · [四笔超时费用核验](../../management/testing/results/litellm-parity-20261114/round-149/topology-pair/reprojection/verify-timeout.log)

同版性能首跑中单模型、混合负载通过；每组、每侧均核对 448 次实际发送与 448 笔费用。多模型组首跑满足延迟、吞吐、连接及费用排空门槛，PostgreSQL 语句为 661 对 522（126.6%，门槛 125%），因此首跑失败。同一正式镜像与固定参考另开数据库、交换运行顺序复跑，语句为 636 对 950（66.9%），该次通过所有门槛。两次结果均保留；参考语句数波动，未据此推定多模型每次运行均可通过。[单模型](../../management/testing/results/litellm-parity-20261114/round-149/performance/single.json) · [多模型首跑](../../management/testing/results/litellm-parity-20261114/round-149/performance/multimodel.json) · [多模型复跑](../../management/testing/results/litellm-parity-20261114/round-149/performance/confirmation/multimodel.json) · [混合](../../management/testing/results/litellm-parity-20261114/round-149/performance/mixed.json)

默认 60 秒缓存的 Key 消费探针重新对照固定参考。两种合批顺序的六个过期前样本逐字一致；过期后同批写入均为 `0.05`，分两批时候选为 `0.05`，参考为 `0.049999999999999996`，公开 SSE 头各自等于按位读取的数据库值。两侧逐笔 10 条费用及可信日报均匹配，合计 `0.204`。累计浮点处理及更宽输入的响应头差异仍开放。[两种写入顺序、余额位值和账务](../../management/testing/results/litellm-parity-20261114/round-149/key-spend-default/summary.json)

本轮结论：第 146 轮真实 Java 两入口的热缓存修复和已确认的 Team 缓存窗口通过同版验证；第 7 节整体仍未通过。继续追踪 Redis 重连窗口的公开错误与失败费用、组织和 User 的首次月度回读、Key 消费头、供应商 Cookie 和第 6.1 节的其余未验证分支。旧响应 ID 的远程续接仍需供应商提供可验证的用户资源隔离；生产原地替换仍需匹配备份或独立账务证明。

### 第 150 轮 Redis 断线与重连

正式候选 `sha256:0895dbae255d894a3f77dc17ad37223bea9bde2e4123385c5845bd17c5e08330` 由冻结源码 `a16efdfd8c75cc50e2faa8102cb2937dc580168c` 构建，`make check-daswork` 通过。旧候选在同一 Redis 断线时返回通用 503，未留下失败费用。修订将推理预算准入的 Redis 检查接入现有熔断器，复用原生 503 错误及账本的准入失败路径。独立健康检查仍使用现有探针。取消处于半开状态的恢复探针会归还探针资格。[冻结镜像](../../management/testing/results/litellm-parity-20261114/round-150/formal-final/image-inspect.txt) · [静态检查](../../management/testing/results/litellm-parity-20261114/round-150/formal-final/static.log) · [旧候选对照](../../management/testing/results/litellm-parity-20261114/round-150/redis-breaker-depth/verified-observations.json)

同镜像的 PostgreSQL 和 Redis 实库回归 523 项全部通过，包含恢复探针取消和并发结算期间的预算准入。测试仍有原有警告和退出时 Redis 客户端析构异常。[完整实库回归](../../management/testing/results/litellm-parity-20261114/round-150/formal-final/storage.log)

持续断线配对中，两条入口的断线请求和重连后熔断窗口内的请求均为 503、零发送，四个公开错误字段一致。两侧各有 14 笔零费用、零 token 失败记录，组织、Team、User、模型和异常类型分别一致。两侧各实际发送两次，成功费用合计 `0.052`。在途 SSE 保留 `response.completed` 与 `[DONE]`，原流的唯一费用为 `0.026`、10 输入和 8 输出 token。首次重连请求后原 Key 的 RPM、TPM 预占、并发槽仍为 `1`、`23`、`1`。独立 Key 在熔断恢复后发送一次；原 Key 在首帧后 78 和 100 秒的请求仍返回 429、零发送，公开消息措辞依旧不同。可信部门 Tag 日报一致，参考镜像另写两条诊断 Tag，见 §1.3。并发槽完整到期仍待验证。[正式镜像持续断线配对](../../management/testing/results/litellm-parity-20261114/round-150/redis-sustained-fault/verified-observations.json)

断线期间只发一次探测时，首次 503 的公开错误与零费用归属已对齐。参考镜像记录到 5 次硬连接错误并打开熔断器，候选没有打开。重连后的四个原 Key 请求在参考为 503，在候选为 429，均零发送。独立组织的 Key 在参考为 503、零发送，在候选为 200、实际发送一次并结算 `0.026`。该短断线场景的重连行为和相应失败费用仍未验收，第 7 节整体保持开放。[正式镜像短断线配对](../../management/testing/results/litellm-parity-20261114/round-150/redis-single-fault/verified-observations.json)

无在途请求的控制也复现了这次额外发送。两侧先完成一次 JSON 请求并确认费用落库，切断网络前并发槽均为空。断线期间两侧拒绝的 503 正文相同。重连后独立组织的 Key 在参考为 503、零发送，在候选为 200、发送一次；两侧在 78 秒检查点均成功发送。参考仍打开熔断器，因此差异可在没有在途 SSE 和并发槽的条件下出现。[空闲时短断线配对](../../management/testing/results/litellm-parity-20261114/round-150/redis-idle-control/verified-observations.json)

### 第 151 轮 Redis 短断线与暂停定位

沿用第 150 轮正式候选和固定参考镜像，在真实 PostgreSQL、Redis 及空并发槽下重跑。参考镜像仅关闭预算预占后，断线请求和重连后的独立 Key 请求仍为 503、零发送，各留一笔零额零 token 记录；公开错误改为限流计数无法核验，原生熔断仍记录 7 次连续失败、5 次硬连接失败。正常请求到费用落库期间，参考默认、参考关闭预算预占、候选分别观测到 44、33、0 次 `spend:*` 类 Redis 操作。计数含 Lua 子命令，无法据此确定触发熔断的具体请求。候选重连后仍额外发送一次并结算 `0.026`。[三组实库对照和原始工件校验值](../../management/testing/results/litellm-parity-20261114/round-151/redis-operation-depth/verified-observations.json)

保持 Redis TCP 连接并短暂停止执行命令时，参考请求等待约 1.74 秒后返回 200、实际发送一次并结算 `0.026`；正式候选约 0.46 秒返回预算 503、零发送并写一笔零额零 token 记录。独立 TCP 探针在两组中均成功连接，约 1.69 至 1.73 秒后收到 PONG。两侧均未开熔断，恢复后的独立 Key 均发送一次。连接保持时的提前拒绝和真实断线后的重连窗口分别未验收。[暂停配对和逐笔费用核验](../../management/testing/results/litellm-parity-20261114/round-151/redis-soft-pause/verified-observations.json)

修订移除预算准入对共享 Redis 客户端额外施加的 0.4 秒时限，复用其原生套接字超时及同一熔断器。隔离挂载实验在 Redis 暂停期间等待约 1.77 秒，返回 200 并结算 `0.026`；真实短断线后，独立 Key 仍比参考侧多发送一次。持续断线实验与第 150 轮留存的固定参考结果配对，两边各有 14 条一致的公开 503、两笔 429 及两笔实际成功，成功费用各 `0.052`，在途 SSE 均完成。新增回归在第 150 轮正式候选上因协调检查提前超时而失败，挂载冻结源码后的超时和半开取消定向回归均通过，冻结源码通过静态检查。[暂停实验](../../management/testing/results/litellm-parity-20261114/round-151/native-timeout-overlay/redis-soft-pause/verified-observations.json) · [短断线实验](../../management/testing/results/litellm-parity-20261114/round-151/native-timeout-overlay/redis-operation-depth/verified-observations.json) · [持续断线实验](../../management/testing/results/litellm-parity-20261114/round-151/native-timeout-overlay/redis-sustained-fault/verified-observations.json) · [修复前回归](../../management/testing/results/litellm-parity-20261114/round-151/coordination-regression-before.log) · [定向复跑](../../management/testing/results/litellm-parity-20261114/round-151/coordination-regression-after-overlay.log) · [冻结源码静态检查](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/static.log)

第 150 轮正式候选通过两组候选侧账务故障验证。真实 PostgreSQL 持有回执表写入屏障，真实 Redis 始终回应 PING，分别用 ACL 拒绝 HSET、WAITAOF。上游已经完成的请求均返回 503，落库回执停在健康基准的一笔；Redis 待写哈希分别含零条、一条记录。两组就绪检查均 503，独立 Key 的新请求为 503、零发送。解锁并恢复命令后，原请求按供应商实际用量补记一次 `0.026`、10 输入和 8 输出 token，队列清零，两组织的三次实际发送合计三笔、`0.078`。[HSET 和 WAITAOF 逐笔对照](../../management/testing/results/litellm-parity-20261114/round-151/redis-journal-acl/verified-observations.json)

同版另在上游收到请求后填满隔离 Redis 的 64 MiB 临时卷。Redis 记录 AOF 写入错误，并返回 `MISCONF`。该已发送请求返回 503，待写哈希中有一条未确认记录。就绪检查给出 `fee_recovery`，独立 Key 在故障期间零发送。释放空间并解除 PostgreSQL 屏障后，原费用恢复一次，待写哈希清零，独立 Key 恢复发送。回放后仍观察到一个并发槽，原 Key 的自然恢复时间待核对。这三组结果均来自第 150 轮候选。[磁盘写满、逐笔费用及工件校验值](../../management/testing/results/litellm-parity-20261114/round-151/redis-journal-disk/verified-observations.json)

第 151 轮正式镜像已由冻结提交 `a3a214c92605aa6d30529460037531f502d75892` 构建，镜像 ID 为 `sha256:17a160b9faf5e699a12b1da6da6380b150e16b212725009b07c5b55d1d516ab8`。已核对镜像的源码提交和文件树标签，冻结源码静态检查通过。[镜像和冻结源身份](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/image-inspect.txt) · [构建日志](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/build.log) · [静态检查](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/static.log)

正式镜像复验 Redis 暂停。候选与参考的暂停中请求分别在约 1.80 秒、1.72 秒返回，两组均等到独立探针收到 PONG 后返回 200。每侧三次请求逐笔匹配三次实际发送和 `0.078` 成功费用，无熔断。Redis 保持连接时的提前拒绝已关闭。[正式镜像暂停配对](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/redis-soft-pause/verified-observations.json)

正式镜像也复验了空并发槽全断线。两侧断线请求均返回相同的预算 503，零发送并记录原归属的零额零 token 费用。断线持续到请求返回后才恢复时，参考启动熔断，重连后的独立 Key 为 503、零发送。候选没有启动熔断，独立 Key 为 200、多发送一次并多结算 `0.026`。该差异仍未验收。[正式镜像短断线配对](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/redis-operation-depth/verified-observations.json)

同一正式镜像通过账务故障复跑。HSET、WAITAOF 被 ACL 分别拒绝时 Redis 仍返回 PONG，AOF 临时卷写满时 Redis 返回 `MISCONF`。三组首个已发送请求都返回 503，恢复前独立 Key 都零发送。恢复后各组三笔实际发送逐笔匹配，成功费用各 `0.078`，待结算队列清零。[ACL 和逐笔费用](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/redis-journal-acl/verified-observations.json) · [AOF 卷写满和逐笔费用](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/redis-journal-disk/verified-observations.json)

首轮正式镜像实库套件并行运行时被 Docker 以 OOM 中止，退出码 137。同镜像使用独立 PostgreSQL、Redis 顺序复跑，524 项通过。持续断线配对的候选首轮记录上游读取超时 408，已开始的 SSE 以 `response.failed` 结束。顺序复跑后两侧均发出 `response.completed` 和 `[DONE]`，14 笔 503 的公开字段和零额账务一致，各实际发送两次并结算 `0.052`。两处原 Key 的 429 消息仍有差异。[首轮 OOM](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/storage-attempt-1/docker-oom-events.txt) · [顺序实库回归](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/storage.log) · [SSE 首轮失败](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/redis-sustained-fault/candidate/candidate-error.txt) · [持续断线顺序复跑](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/redis-sustained-fault-confirmation/verified-observations.json)

同镜像重跑 Team 调限额原场景、热 Key 与冷 Key 的 110 个样本，状态、实际发送、终态和可信 Tag 账务与固定参考一致。六组路由拓扑的 120 个样本和每侧 200 笔费用也复跑，继续保留 19 个 Key 消费头和 8 个 Cookie 差异。月度预算各侧 18 笔、实际发送 12 次，预算拒绝和可信账务一致，组织和 User 的首次金额回读仍有差异。[Team 工件](../../management/testing/results/litellm-parity-20261114/round-151/team-verification.log) · [六组拓扑](../../management/testing/results/litellm-parity-20261114/round-151/topology-pair/broad-comparison.json) · [月度回读](../../management/testing/results/litellm-parity-20261114/round-151/monthly-readback/verification.log)

默认缓存下的 Key 消费配对，两侧回放都完成。首次汇总读取旧目录中的镜像 ID 失败，更正证据路径后重算通过，沿用原始 HTTP 和实库工件。分两批写入后，固定参考的数据库值及 SSE 头仍为 `0.049999999999999996`，候选两处为 `0.05`。逐笔费用与可信日报一致。[同镜像按位核验](../../management/testing/results/litellm-parity-20261114/round-151/key-spend-default/verified-observations.json)

产品联验和旧写入方回放在启动时发现对应的本机镜像已缺失。Java 与管理前端已从隔离源码副本重建产物，Java 测试镜像复用本机 Temurin 21，管理前端用本机 Nginx 打包，两者在产品复跑时使用同一第 151 轮网关镜像。第 146 轮写入方镜像的同版恢复仍欠证据。[产品启动失败](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/products-runner.log) · [重建联验镜像 ID](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/product-image-rebuild/recovered-test-images.txt) · [旧写入方退出](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/backlog/replay.log)

按 Desktop 锁文件的 SHA-512 校验并恢复缺失的固定版本 Codex CLI 后，同一第 151 轮网关镜像的六个产品联验通过。覆盖真实 Java 撤销、部门调岗及重试撤权、Desktop 普通对话、并发停止与原 Key 续跑、命令审批与拒绝，以及 CSV。CSV 首跑在 10,000 行边界返回 503，顺序复跑时 0 行和 10,000 行均与网关导出的字节完全相同，超行数和字节上限均为 413，导出期间撤销与所属范围变化分别为 401 和 409。[六项校验](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/product-evidence-after-codex.json) · [CLI 校验记录](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/product-image-rebuild/desktop-codex-restored.txt) · [CSV 首跑](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/product-before-codex-restored/product-CSV/replay.log) · [CSV 复跑](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/product-CSV/replay.log)

真实 Java 撤销的两入口热缓存对照在第 151 轮正式镜像复验。原 Key 的删除故障屏障仍在时，修复前两条入口都返回 200 和缓存内容，候选两条入口均返回 400 `NATIVE_SESSION_CHECK_UNAVAILABLE`。两侧撤销后的两次调用均为零发送，候选未返回缓存键或成功终态，未新增原 Key 的费用行。原 Key 随删除通道恢复后清理。[两入口、调用和实库账务](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/java-native-priority-verified.json)

同镜像多模型和 JSON／SSE 混合负载通过门槛，三类负载的每一侧均核对 448 笔费用。单模型并发 8 的 p95 为候选 `663.747 ms`、固定参考 `503.708 ms`，超过 125% 门槛。候选单模型启动时还有 CSV 联验容器运行，单模型结果保留为未通过。[单模型](../../management/testing/results/litellm-parity-20261114/round-151/performance/single.json) · [候选启动时的容器](../../management/testing/results/litellm-parity-20261114/round-151/performance/single-candidate-active-containers.txt) · [多模型](../../management/testing/results/litellm-parity-20261114/round-151/performance/multimodel.json) · [混合](../../management/testing/results/litellm-parity-20261114/round-151/performance/mixed.json)

### 第 152 轮 请求进行中恢复 Redis 连接

固定参考与挂载第 151 轮修订源码的第 150 轮镜像各用独立 PostgreSQL、Redis 和合成上游。Redis 容器脱离测试网络，原 Key 发出请求后约两秒接回。第 151 轮正式镜像随后复验，候选与固定参考的原请求分别在约 3.46 秒、3.36 秒返回 200，各发送一次。恢复后的独立 Key 也均为 200、各发送一次。两侧均未熔断，含故障前基准每侧三笔成功费用合计 `0.078`，六个可信 Tag 的日报匹配。[正式镜像请求、逐笔费用和日报](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/redis-restores-in-request/verified-observations.json) · [挂载对照](../../management/testing/results/litellm-parity-20261114/round-152/redis-restores-in-request/verified-observations.json)

仅省略合成 Key 的 RPM、TPM 和并发限制后，同一正式镜像的配对仍复现差异。断线中两边均为预算 503、零发送；重连后的独立 Key 在固定参考为 503、零发送，在候选为 200、发送一次并结算 `0.026`。参考熔断记录 7 次连续失败和 5 次硬连接失败，候选没有熔断。单独复跑完成，首轮候选停在管理数据准备阶段的记录另存。[顺序复跑和费用](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/redis-budget-only-confirmation/verified-observations.json) · [首轮退出](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/redis-budget-only/candidate/replay.log)

同一配对将组织、用户和 Tag 的预算上限全部置空，同时保留月度记录和归属。固定参考在 Redis 仍断线时返回 200，实际发送一次并结算 `0.026`。第 151 轮候选仍返回预算 503、零发送和零额费用。两侧恢复后的独立 Key 都返回 200，三笔探针的累计成功费用分别为 `0.078` 和 `0.052`。无预算请求的断线拒绝与有预算请求的重连差异分别验证。[正式镜像请求与逐笔费用](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/redis-no-explicit-limits/verified-observations.json)

自然到期探针两侧均确认原 Key 在断线约 100 秒后仍被残留并发槽拒绝。流打开后，第 151 轮正式候选在 3,602.06 秒观察到并发槽自然消失，固定参考在 3,601.56 秒观察到同一结果。到期后原 Key 的首个 `/v1/responses` 请求两侧均返回 200、实际发送一次，按原归属计费 `0.026`，各侧三笔成功费用合计 `0.078`。固定参考首轮在等待到期时以 137 退出，顺序复跑通过。[自然到期、请求和费用配对](../../management/testing/results/litellm-parity-20261114/round-152/redis-parallel-expiry/verified-observations.json) · [固定参考首轮退出](../../management/testing/results/litellm-parity-20261114/round-152/redis-parallel-expiry/reference-attempt-1/isolated-fixture/replay.exit)

### 第 153 轮 无预算时的断线准入

预算协调不可用只拒绝至少有一项配置预算上限的请求。挂载修订源码的第 151 轮镜像复用了同一断线探针，无预算且无限流的断线请求返回 200，实际发送一次并结算 `0.026`，断线前和重连后各发送一次。与固定参考三笔成功费用均为 `0.078`。回归先在第 151 轮原镜像复现无预算请求的过量拒绝，挂载后无预算准入、有限额拒绝及费用恢复期间拒绝三项均通过。[隔离配对](../../management/testing/results/litellm-parity-20261114/round-153/redis-no-explicit-limits/verified-observations.json) · [修复前](../../management/testing/results/litellm-parity-20261114/round-153/focused/before-verified.log) · [修复后](../../management/testing/results/litellm-parity-20261114/round-153/focused/after-overlay-verified.log)

预算上限保持为空，单独恢复 Key 的 RPM、TPM 和并发限制后，候选与固定参考都在断线期间返回 503 且零发送，重连后的独立 Key 都返回 200。两侧成功费用各为 `0.052`。固定参考公开限流 503 带调用 ID，并记录一条原归属的零额、零 token 失败。挂载预算修订的候选返回 `rate_limit_enforcement_unavailable`，无调用 ID 和失败记录。此公开错误与失败账务差异另行复验。[限流配对及逐笔费用](../../management/testing/results/litellm-parity-20261114/round-153/redis-rate-only/verified-before-rate-error-alignment.json)

### 第 154 轮 断线限流错误与零额账务

启用 `fail_closed_rate_limit_enforcement` 时，复用原生不可核实限流 503 的公开字段和调用 ID，由已有的入站失败记录路径记一条原归属的零额费用。冻结源码通过静态检查。只读挂载复跑共通过 27 项定向测试。限流配对的公开错误逐字段相同，断线笔零发送，按调用 ID 对应一条零额、零 token 记录，两边均实际发送两次并结算 `0.052`。无预算、无限流配对仍为三笔 200，成功费用各 `0.078`。[冻结源码](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/revision-source.txt) · [静态检查](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/static.log) · [定向用例](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/focused-docker.log) · [限流配对](../../management/testing/results/litellm-parity-20261114/round-154/redis-rate-only-overlay/verified-observations.json) · [不限额配对](../../management/testing/results/litellm-parity-20261114/round-154/redis-no-explicit-limits-overlay/verified-observations.json)

正式镜像 `sha256:403767b3be72b7d13823226a06a00cba5c489ddcb585951153e74c80c84d5ad8` 由冻结提交 `8ac62ecd11f489325ef01d8d64fd52aa9627cf22` 构建，镜像来源标签和冻结文件树一致。同镜像使用独立 PostgreSQL 和 Redis，527 项回归通过。[镜像身份](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/image-inspect.txt) · [正式构建](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/build.log) · [实库回归](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/storage.log)

同版再次用真实 Java 撤销及原 Key 删除屏障复验第 146 轮的前后对照。旧候选在 `/responses` JSON、`/v1/responses` SSE 返回 200 与原热缓存内容。第 154 轮两条入口均返回 400 `NATIVE_SESSION_CHECK_UNAVAILABLE`，没有回放缓存、上游发送或成功终态，各按原归属记录一条零费用、零 token 的失败。删除通道恢复后，既有作业清理原 Key。[两入口和原归属账务](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/java-native-priority-verified.json)

六项产品联验均绑定第 154 轮网关。Java 撤销、重试和计数凭据等待期间撤权、在途人员调岗、Desktop 普通对话、并发停止与原线程续跑、命令审批及拒绝均通过。CSV 的 0 行和 10,000 行响应与网关导出逐字节一致，超行数和字节上限均为 413，导出期间撤销及范围变化分别为 401、409。联验沿用第 151 轮从当前源码重建的管理后端、前端镜像和已恢复的固定 Desktop CLI。[六项联验及报告摘要](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/verify-products.log) · [管理镜像重建](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/product-image-rebuild/)

同一正式镜像和固定参考的无预算、无限流场景在 Redis 断线期间均准入，连同断线前后各侧三次实际发送、三笔成功费用 `0.078`。仅配置 Key 速率限制时，两侧断线均返回同一 503、零发送，各按公开调用 ID 关联唯一一条原归属的零额、零 token 费用。断线前后两侧各两笔成功费用 `0.052`。断线请求缺少 `input` 时，早期限流的公开错误、零发送和按调用 ID 记一笔零额费用也配对一致。[无预算准入](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/redis-no-explicit-limits/verified-observations.json) · [限流配对](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/redis-rate-only/verified-observations.json) · [调用 ID 和零额费用](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/redis-rate-only/verified-call-ids.json) · [缺少 `input` 的限流配对](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/redis-rate-only-early/verification.log) · [对应调用 ID 和零额费用](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/redis-rate-only-early/equality.log)

请求进行中恢复 Redis 的配对仍为三次 200、三次实际发送、`0.078`；重连前发出的请求在候选和参考分别约 3.47 秒、3.37 秒返回。有预算且等到断线请求返回才重连时，两侧先返回相同 503，候选重连后额外发送一次并结算 `0.026`。汇总首次错误要求两侧响应耗时逐毫秒相等，改为验证故障顺序和等待范围后重算原始工件。默认熔断差异继续列为未验收。[四组汇总](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/verify-redis-formal-after-timing-fix.log) · [请求进行中恢复](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/redis-restores-in-request/verified-observations.json) · [有预算且返回后才重连](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/redis-budget-only-confirmation/verified-observations.json)

保留 TCP 连接暂停 Redis 时，两侧均等待 Redis 响应后才放行，未熔断，成功费用各为 `0.078`。同一候选另通过 `HSET`、`WAITAOF` ACL 拒绝及 AOF 写满三组实库故障。费用未确认期间新请求均返回 503、零发送。恢复后队列排空，故障笔只补记一次，独立 Key 恢复发送，每组成功费用合计 `0.078`。[连接保留暂停](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/redis-soft-pause/verification.log) · [ACL 恢复](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/redis-journal-acl/verification.log) · [AOF 写满恢复](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/redis-journal-disk/verification.log)

持续断线配对的 17 个步骤匹配 HTTP 状态、实际发送、503 公开字段及逐笔费用。在途 SSE 两侧均完成，各实际发送两次、成功费用 `0.052`。两条 429 消息仍有差异，固定参考包含 Key 指纹。首次汇总误传回放子目录，修正路径后重算原始工件通过。[持续断线原始汇总错误](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/redis-sustained-fault-confirmation/verification.log) · [持续断线状态、费用和 429 差异](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/redis-sustained-fault-confirmation/verified-observations.json)

Team 限额的热更新、冷 Key 下调及第 144 轮管理入口分别配对 48、16、46 个样本。110 笔的状态、发送、流终态、公开限额字段和可信费用逐笔一致。Team RPM／TPM 下调后，已缓存的热 Key 在所测窗口按旧限额多放行一笔，后续按当前限额。冷 Key 的首笔即用当前限额。[三组 Team 实库配对](../../management/testing/results/litellm-parity-20261114/round-154/team-verification.log)

跨版本恢复使用本机仍可验证身份的第 147 轮正式写入方 `3ff6a2bb`，第 154 轮正式候选读取。两个组织的 1,028 条待结算回执由两条真实在途记录和 1,026 条派生测试记录组成，另保留一条坏记录。旧 AOF 逐字节恢复，坏记录使就绪和新请求返回 503、零发送。去除坏记录后回执全部排空，重复回放账务不变，两个原 Key 均恢复使用。逐笔费用、Key 累计、月窗口和各主体日报已核对。第 146 轮原写入方到第 149 轮的证据仍单独登记，生产原地替换仍需匹配备份或独立账务来源。[旧写入方身份](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/backlog/writer-identity.txt) · [恢复、去重和两组织账务](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/backlog/verified-observations.log)

六组路由拓扑复验共 120 个样本，实际发送、HTTP 状态、SSE 终态、每侧 200 笔逐笔费用及组织、Team、User、可信 Tag 日报一致。四个跨模型读超时样本未多记主部署费用。仍有 19 个 `x-litellm-key-spend`、8 个按用户决定保留过滤的 `llm_provider-set-cookie` 差异。六组固定参考的月度窗口表均无记录，候选各为三条。[六组拓扑响应头、账务和窗口](../../management/testing/results/litellm-parity-20261114/round-154/topology-pair/broad-comparison.json) · [四个读超时样本](../../management/testing/results/litellm-parity-20261114/round-154/topology-pair/pair-runner.log)

同版的月预算回读配对中，两侧各 18 笔请求，12 次实际发送、6 次零额 422，成功费用各 `0.312`。两侧组织、User 和 Tag 的重置字段及可信账务一致，Tag 信息均省略消费字段。候选在首次回读时已有新值，固定参考的组织与 User 仍为上一笔读数，约 1.55–2.98 秒的后续核验已读到最终值。独立的上海月界回放暂停 PostgreSQL、强停 Redis 并按原 AOF 恢复，跨界费用 `0.102` 只入账一次，重复回放后的窗口、Key 累计和日报一致，原 Key 可继续使用。[月预算回读和费用](../../management/testing/results/litellm-parity-20261114/round-154/monthly-readback/verification.log) · [上海月界恢复](../../management/testing/results/litellm-parity-20261114/round-154/calendar-recovery/proof.json)

默认 Key 消费缓存配对在真实 TTL 内六次返回相同字符串。到期后，同批写入的 SSE 消费头两侧均为 `0.05`，先分批写入的参考返回 `0.049999999999999996`，候选返回 `0.05`，与各自库内的浮点值一致。两侧每笔费用、可信 Tag 和日报匹配，消费头精度差异保留。[TTL、数据库浮点位和 SSE 消费头](../../management/testing/results/litellm-parity-20261114/round-154/key-spend-default/verified-observations.json)

第 154 轮正式候选在流打开 3,600.84 秒后观察到并发槽自然消失。固定参考为 3,601.56 秒。到期前原 Key 均为 429、零发送，到期后首笔均为 200、实际发送一次，原归属费用 `0.026`，各侧三笔成功费用合计 `0.078`。参考侧复用第 152 轮的实测数据，夹具摘要一致。[自然到期与首笔恢复](../../management/testing/results/litellm-parity-20261114/round-154/redis-parallel-expiry/verification.log)

单模型、多模型和 JSON／SSE 混合负载的性能门槛均通过，每个环境开跑前均无其他运行容器。并发 8 的 p95 分别为候选／参考 422.96／369.89、394.73／478.17、414.54／558.10 毫秒。每组两侧均各发送并结算 448 笔，混合负载各含 224 条 SSE。第 151 轮单模型并发 8 超限仍保留在原轮次。第 154 轮总脚本保留两处首次汇总错误的退出 1，更正耗时判断及路径后，均用原始工件重算。配对中仍有独立登记的真实差异。[单模型](../../management/testing/results/litellm-parity-20261114/round-154/performance/single.json) · [多模型](../../management/testing/results/litellm-parity-20261114/round-154/performance/multimodel.json) · [混合负载](../../management/testing/results/litellm-parity-20261114/round-154/performance/mixed.json) · [同镜像证据索引](../../management/testing/results/litellm-parity-20261114/round-154/formal-final/reconciled-evidence.json)

### 第 155 轮 短断线后熔断影响的对照

固定参考沿用有预算、无 Key 速率限制的场景，仅将 `REDIS_CIRCUIT_BREAKER_FAILURE_THRESHOLD` 提到 100。断线请求仍为相同预算 503、零发送，并记录一笔零额零 token 费用。该次未开启熔断，重连后的独立 Key 返回 200、发送一次，整组三次探针合计两笔成功费用 `0.052`。默认门槛的固定参考在同一位置仍返回 503、零发送。这个对照定位了参考重连窗口中的拒绝，默认配置下的行为差异仍未验收。[默认门槛](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/redis-budget-only-confirmation/verified-observations.json) · [提高门槛的固定参考](../../management/testing/results/litellm-parity-20261114/round-155/redis-high-breaker-threshold/verified-observations.json)

### 第 156 轮 已等待请求的 Redis 恢复

第 154 轮正式镜像与固定参考均保留预算并清空 Key 限流，断线请求发出后名义等待 2.0、3.15、4.0 秒再接回 Redis。2.0 秒时两侧的在途请求及独立 Key 均成功。3.15 和 4.0 秒时，Redis 已在两边响应前接回，两侧在途请求均等待约 5.1 秒。固定参考返回 200、发送一次并结算 `0.026`，候选在原 Redis 连接读超时后返回预算 503、零发送，按原归属记一笔零额失败。独立 Key 均继续发送，候选各组成功费用 `0.052`、固定参考 `0.078`。这两组均未熔断，区别于请求返回后才接回 Redis 的熔断窗口。预算 503 未提供公开调用 ID，汇总按测试主体和唯一 503 失败行核对。[三个接回时点的请求和费用](../../management/testing/results/litellm-parity-20261114/round-156/redis-budget-reconnect-order/verified-observations.json)

### 第 157 轮 Redis 读超时后确认新连接

预算协调继续使用现有 Redis 客户端及共用熔断器。仅在第一次准入 PING 抛出 Redis 读超时时，在旧连接被丢弃后复用同一接口再确认一次，第二次等待最多 0.4 秒。真实 Redis 隔离探针以第 154 轮镜像只读挂载实验源码。断线请求进行中接回 Redis 后，原请求由 503 变为 200、只发送一次，三笔费用 `0.078`。等原请求返回后才接回时，原请求继续为 503、零发送并记一笔零额失败，重连后的独立 Key 仍可发送，参考侧的熔断窗口差异仍开放。新增的恢复、硬断线和二次超时三项回归在第 154 轮镜像失败，挂载当前源码后 32 项定向检查通过。[只读挂载的实库对照](../../management/testing/results/litellm-parity-20261114/round-157/redis-budget-timeout-retry-overlay/verified-observations.json) · [修复前](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/focused-before.log) · [修复后](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/focused-after.log)

冻结提交 `8bbfe4f189965309aa04183707a90703d0222f08` 通过 `make check-daswork`。正式镜像 `sha256:bff3b906c6f36b5edfc8abda711093b60be30a3679ea6a24994496b08a904222` 构建成功，来源标签和冻结文件树一致。独立 PostgreSQL／Redis 环境下 530 项回归通过，运行包从镜像加载，测试文件来自同一冻结源码。[静态检查](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/static.log) · [正式构建](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/build.log) · [镜像身份](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/image-inspect.txt) · [实库回归](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/storage.log)

同一正式镜像通过真实 Java 撤销后的两入口热缓存对照。在 Java 已撤销、原 Key 仍在库的删除故障窗口，旧候选的 `/responses` JSON 和 `/v1/responses` SSE 均返回 200 及热缓存内容。第 157 轮两条入口均返回 400 `NATIVE_SESSION_CHECK_UNAVAILABLE`，零上游发送，各按原归属记录一笔零费用、零 token 失败。恢复删除通道后，既有 Java 作业在没有新推理请求的情况下清理原 Key。[两入口对照及逐笔费用](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/java-native-priority-verified.json) · [真实 Java 联验](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/product-LOGOUT_REJECTION/replay.log)

六项产品联验均通过，并核对了每项报告和证据文件的摘要。供应商首次 503 后，真实 Java 在重试等待期间撤权，该调用只发生首次发送并按原归属记一笔零费用、零 token 失败。计数凭据准备期间撤权覆盖两条入口，费用及日报均没有变化。在途调岗的两笔请求各实际发送一次，已发请求按原部门结算，后续请求按新部门结算。Desktop 普通对话、命令批准及拒绝、并发停止后两个原线程续跑均通过，停止流在 2.766 秒内释放预占。CSV 0 行与 10,000 行结果与网关导出逐字节一致，超限两项返回 413，导出期间撤销和范围变化分别返回 401、409。继续使用第 151 轮按当前源码重建的管理后端、前端镜像以及固定 Desktop CLI。[六项联验](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/verify-products.log) · [管理镜像重建](../../management/testing/results/litellm-parity-20261114/round-151/formal-final/product-image-rebuild/)

同镜像配对的无预算且无限流、仅 Key 限流、请求进行中接回 Redis 三组分别匹配请求状态、实际发送与总费用 `0.078`、`0.052`、`0.078`。仅 Key 限流的断线请求在两侧均为 503、零发送，并按公开调用 ID 各关联一笔零额、零 token 的原归属失败。有预算且原请求返回后才接回时，原请求仍在两侧均为 503、零发送。固定参考计到 7 次连续失败，其中 5 次为硬连接失败，重连后独立 Key 仍返回 503。候选未开启熔断，独立 Key 返回 200、发送并结算一次 `0.026`。这组仍未验收。[四组正式配对](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/verify-redis-formal.log) · [限流失败账务](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/redis-rate-only/verified-call-ids.json) · [返回后重连的熔断差异](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/redis-budget-only-confirmation/acceptance-projection.json)

复用第 156 轮相同夹具，在断线请求发出后名义等待 2.0、3.15、4.0 秒接回 Redis。三个时点的正式候选与固定参考均在接回后完成原请求，返回 200、实际发送一次并按原归属结算 `0.026`。3.15 和 4.0 秒两组，两侧返回均在请求发出约 5.1 秒后。每组两边的断线前控制、在途请求、重连后独立 Key 各发送一次，总费用各 `0.078`，均未开启熔断。第 156 轮后两个时点的预算 503 差异已修复。[三个时点的配对、账务和原始证据摘要](../../management/testing/results/litellm-parity-20261114/round-157/redis-budget-reconnect-order/verification.log)

仅 Key 限流时，断线且缺 `input` 的请求先返回原生限流 503，两侧公开错误四字段一致，按各自调用 ID 只记一笔零费用、零 token 失败。Redis 保持 TCP 连接的暂停配对中，两侧均等到 PING 恢复后才返回，三次请求各实际发送一次，总费用均为 `0.078`，均未开启熔断。正式候选的 HSET 拒绝、WAITAOF 拒绝和 AOF 卷写满三项均通过。费用回执未确认期间，就绪及新请求返回 503，新请求零发送。恢复后原费用只补记一次，队列归零，原请求与前后对照合计三笔费用 `0.078`。[缺 `input` 的错误及逐笔费用](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/redis-rate-only-early/equality.log) · [连接保持的暂停](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/redis-soft-pause/verification.log) · [命令权限故障](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/redis-journal-acl/verification.log) · [磁盘写满](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/redis-journal-disk/verification.log)

持续断线的 17 个配对步骤匹配 HTTP 状态、实际发送及 503 的四个公开字段。两侧在途 SSE 均以 `response.completed` 和 `[DONE]` 结束，各有两次实际发送、成功费用 `0.052`，14 笔 503 和两笔 429 均为零费用、零 token。熔断结束后及 RPM、TPM 窗口后，原 Key 两次 429 的 `message` 仍与固定参考不同，其他公开错误字段一致。[持续断线配对](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/redis-sustained-fault-confirmation/verification.log)

Team 限额更新的 48 个热 Key、16 个下调后冷 Key 和第 144 轮原有 46 个样本均通过正式镜像配对。两条入口的状态、实际发送、JSON／SSE 终态、公开限额字段、按调用 ID 核对的逐笔费用和可信 Tag 日报一致。三组在两侧分别发送 32、8、24 次，计费 `0.832`、`0.208`、`0.624`。Team 的 RPM 或 TPM 下调后，热 Key 在已确认的窗口内用旧限额发送一笔，后续按新限额拒绝。冷 Key 首笔即按新限额判断。[110 个样本与原始工件摘要](../../management/testing/results/litellm-parity-20261114/round-157/team-verification.log)

以第 147 轮冻结镜像 `3ff6a2bb` 写入，第 157 轮正式镜像读取两组织的积压。候选从逐字节恢复的 AOF 读取 1,029 条，其中两条为实际在途回执，1,026 条为派生测试回执，另有一条坏记录。坏记录使新请求与就绪检查均为 503、零上游。移除后 1,028 条有效记录全部落账，重复回放前后的账务快照一致。逐笔费、Key 累计、月窗口和可信日报均已核对，每组织从一笔控制费用增至 515 笔，两把原 Key 恢复发送后各增至 516 笔。生产存量原地替换仍需匹配备份或独立账务来源。[写入方身份](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/backlog/writer-identity.txt) · [两组织回放证据](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/backlog/verified-observations.log)

六组路由拓扑共 120 个样本。HTTP 状态、上游发送、SSE 终态、每侧 200 笔费用及可信日报匹配。严格配对仍为退出 1，共 19 个 Key 消费响应头和 8 个 `llm_provider-set-cookie` 响应头差异。每组固定参考的持久预算窗口为零行，候选为五行，含组织一行、User 一行及 Tag 三行。Cookie 按用户决定继续过滤并登记为未验收。[逐样本配对](../../management/testing/results/litellm-parity-20261114/round-157/topology-pair/broad-comparison.json) · [严格配对退出码](../../management/testing/results/litellm-parity-20261114/round-157/topology-pair/broad-comparison.exit) · [本仓库 #11](https://github.com/Linnanli/dasWork/issues/11)

月度预算两侧各调用 18 次，实际发送 12 次、结算 `0.312`，六次准入拒绝均为 422、零发送和零费用。组织、User 稳定读回和可信 Tag 账务匹配。组织、User 的八次成功后首次读回仍不同。候选首读含当前费用，参考首次少一笔，约 2.44 至 3.05 秒时确认读到稳定值。Tag 详情两侧均无消费字段。持久预算窗口仍为参考 0 行、候选 30 行。[月度预算配对](../../management/testing/results/litellm-parity-20261114/round-157/monthly-readback/verification.log)

按产品合同注入上海月界时钟，暂停真实 PostgreSQL，并强停真实 Redis 后用原 AOF 恢复。跨月在途流按原 Team 和三个可信 Tag 结算 `0.102`，该笔回执重复回放后仍只入账一次。新月窗口、Key 累计和成功日报一致，原 Key 恢复使用。同一夹具的双流取消释放约 0.08 秒，继续流结算一笔，取消流无费用。[跨月故障和逐笔恢复](../../management/testing/results/litellm-parity-20261114/round-157/calendar-recovery/proof.json)

在默认 Key 缓存 TTL 内，六个消费头字面值匹配。约 62 秒后，同批写入组的 SSE 头均为 `0.05`。首笔单独写入再批写的组，参考持久浮点及 SSE 头为 `0.049999999999999996`，候选均为 `0.05`。逐笔费用和日报一致，消费头差异继续开放。[Key 缓存到期和浮点累加](../../management/testing/results/litellm-parity-20261114/round-157/key-spend-default/verified-observations.json)

并发槽自然到期后的配对通过。候选和固定参考分别在开流后 3,601.66 和 3,601.56 秒观察到并发槽已到期。到期前已过 RPM、TPM 窗口，原 Key 仍为 429、零发送。到期后原 Key 首笔均为 200、实际发送一次，按原组织、Team、User 和模型各结算 `0.026`。[默认时限实测及逐笔费用](../../management/testing/results/litellm-parity-20261114/round-157/redis-parallel-expiry/verification.log)

单模型、多模型和 JSON／SSE 混合负载的三组性能门槛均通过。两侧每组启动前均无其他运行容器，分别实际发送并结算 448 笔，混合负载各含 224 条 SSE。并发 8 的 p95 候选／参考依次为 346.501／417.435、363.020／332.785、320.091／419.511 毫秒。正式矩阵已执行完毕，退出 0。该退出码确认各采集与校验步骤执行成功，独立的拓扑严格配对仍为退出 1。第 7 节仍未验收。[单模型](../../management/testing/results/litellm-parity-20261114/round-157/performance/single.json) · [多模型](../../management/testing/results/litellm-parity-20261114/round-157/performance/multimodel.json) · [混合负载](../../management/testing/results/litellm-parity-20261114/round-157/performance/mixed.json) · [同镜像证据索引](../../management/testing/results/litellm-parity-20261114/round-157/formal-final/reconciled-evidence.json)

性能结束后复用第 110 轮输入和配置，固定参考与同一正式候选在独立 PostgreSQL、Redis 和合成 TLS 上游各复跑 58 个请求。固定参考的 HTTP 投影与历史相同，50 个样本的状态、实际发送、调用 ID 头和错误体全部匹配。剩余四类各覆盖两条入口。数字 `input` 候选 502、参考 500，均零发送、零费用。空数组两边均为 500、发送一次、零费用，失败输入用量候选 3、参考 10 token，错误分类仍不同。已存 Key 的空路由列表加缺 `input` 时，候选 403 且无公开调用 ID，参考 400 并关联一笔零费用、零 token 失败，两边均零发送。预算拒绝对照均为 422、零发送，文案仍不同。这些差异继续开放。[原夹具校验](../../management/testing/results/litellm-parity-20261114/round-157/request-input-recheck/input-verification.log) · [58 个样本和逐笔审计投影](../../management/testing/results/litellm-parity-20261114/round-157/request-input-recheck/focused-comparison.json)

### 第 158 轮 数字 `input` 发送前错误

2026-11-17。固定参考与第 157 轮镜像重放原请求，另加两条无监听端口的 TCP 拒绝连接对照。候选仅记录异常类的诊断探针确认 `input: 12` 在发送前由本地 `TypeError` 触发，Router 将其包为 `APIConnectionError`。沿用原生错误脱敏，限于未获准发送、有效输入为数字且该异常直接由本地 `TypeError` 触发的分支。用已有预占结算同一笔失败审计，异常分类和诊断 Tags 通过现有费用字段落库。[异常来源探针](../../management/testing/results/litellm-parity-20261114/round-158/exception-origin/candidate-proxy.log) · [旧镜像定向反例](../../management/testing/results/litellm-parity-20261114/round-158/focused-before.log) · [12 项定向回归](../../management/testing/results/litellm-parity-20261114/round-158/focused-after.log)

同一第 157 轮候选只读挂载两个修改模块，使用隔离 PostgreSQL、Redis 重放 60 个请求。`/responses` 与 `/v1/responses` 的 `input: 12` 均从 502 改为与固定参考同样的 500，公开错误体和调用 ID 头匹配。两侧均零发送，按调用 ID 各关联一笔原归属 `APIConnectionError`，零费用和零 token，诊断 Tags 匹配。其余 58 个请求的候选状态、错误、发送及被投影的账务字段与修复前相同。TCP 拒绝连接仍返回候选原有 500，候选和固定参考间的错误体、失败分类仍开放。空数组的 3／10 个失败输入 token、错误体和分类仍开放。[60 个样本的修复前后及固定参考对照](../../management/testing/results/litellm-parity-20261114/round-158/numeric-input-overlay/comparison.json) · [静态检查](../../management/testing/results/litellm-parity-20261114/round-158/formal-final/static.log)

禁网探针复现了空数组失败用量的两个估算来源。候选按线上的空数组经过 Responses 转换，得到 3 token。OSS 日志初始化在关键字 `input` 为空时采用 `default-message-value`，将其包装为用户消息后得到 10 token，与固定参考所记录的值一致。[OSS 请求日志初始化](../../litellm/litellm/utils.py#L1488) · [禁网估算对照](../../management/testing/results/litellm-parity-20261114/round-158/empty-array-estimator/estimate.log)

正式构建从冻结提交 `1d7edbc4`、源码树 `82fb1cda` 生成候选 `228e793e`。两个环境均完成 60 个请求并确认隔离资源清理，使用镜像内实现。在 `/responses` 与 `/v1/responses` 复验数字 `input: 12` 的 500、脱敏错误体、零实际发送、每请求一次原归属 `APIConnectionError`、诊断 Tags 以及零费用、零输入和输出 token，与固定参考匹配。[镜像与源码标记](../../management/testing/results/litellm-parity-20261114/round-158/formal-final/image-inspect.txt) · [正式候选逐请求及逐笔费用对照](../../management/testing/results/litellm-parity-20261114/round-158/formal-input/comparison.json)

同一正式镜像与固定参考在两入口各复跑五种输入形态，分别令合成上游返回明确 HTTP 500，或完整收到请求后延迟响应直到代理读超时。每个样本物理发送一次并按调用 ID 留下一笔失败。HTTP 500 样本均零费用。408 样本候选／参考费用依次为空数组 `0.003`／`0.010`，带 `instructions` 的空数组 `0.010`／`0.013`，空字符串 `0.007`／`0.010`。非空字符串和消息数组均为 `0.010`。本轮保留候选原估算，空输入超时费用差异待决定是否计入原生日志占位文本。HTTP 500 与读超时的公开文案和失败分类仍开放。[20 个受控样本及逐笔费用](../../management/testing/results/litellm-parity-20261114/round-158/empty-array-estimator/paired/comparison.json) · [样本与工件哈希复核](../../management/testing/results/litellm-parity-20261114/round-158/empty-array-estimator/paired/verified-observations.json)

正式镜像的 PostgreSQL／Redis 实库回归 532 项通过，进程退出 0。保留已有的 147 条警告和 Python 进程退出时的 Redis 客户端析构提示，上一版正式镜像亦有该提示。`make check-daswork` 通过。第 7 节完整配对与产品联验仍需由最终候选完成。[实库套件](../../management/testing/results/litellm-parity-20261114/round-158/formal-final/storage.log) · [证据索引](../../management/testing/results/litellm-parity-20261114/round-158/formal-final/reconciled-evidence.json)

### 第 159 轮 Responses 传输失败审计

2026-11-17。复用第 158 轮 PostgreSQL／Redis 与独立合成上游，补采 HTTP 400、429、500、503，TCP 拒绝连接，收到请求后的读超时，含两次额外发送的重试，以及请求流但尚未建立流时的失败。固定参考、修复前和只读挂载修复后三组各测 40 个请求，两条入口各 20 个，另含数字输入与成功控制。修复复用请求传输观察和唯一账本，在已有失败费用记录及付费重试附属行中使用捕获异常的类别和既有诊断 Tags。诊断 Tags 只用于原始明细，可信部门标签沿用已有日报和预算字段。[逐请求与逐笔对照](../../management/testing/results/litellm-parity-20261114/round-159/provider-audit/overlay-comparison.json)

40 笔失败记录新增匹配的异常类别，22 笔补齐诊断 Tags。每条入口的读超时重试实发三次，原失败和两笔附属费用各为 `0.010`。HTTP 状态、公开调用 ID、发送次数、归属、逐笔金额和用量与修复前候选一致。对固定参考仍有公开错误体和空输入用量、费用差异。旧镜像上的定向回归捕获 7 处缺失；只读挂载修复后 79 项通过，冻结源码的 `make check-daswork` 通过。[修复前](../../management/testing/results/litellm-parity-20261114/round-159/focused-before.log) · [修复后](../../management/testing/results/litellm-parity-20261114/round-159/focused-final.log) · [静态检查](../../management/testing/results/litellm-parity-20261114/round-159/formal-final/static.log)

从冻结提交 `bcd5cec4` 和源码树 `2935f470` 构建正式镜像 `04964645`。候选直接运行镜像内实现，在隔离实库复现全部 40 个配对样本、40 笔异常类别和 22 笔诊断 Tags 修复。532 项 PostgreSQL／Redis 回归通过，退出 0。日志保留前一版已有的 147 条警告和进程退出时的 Redis 客户端析构提示。[镜像与源码标记](../../management/testing/results/litellm-parity-20261114/round-159/formal-final/image-inspect.txt) · [正式逐请求与逐笔费用对照](../../management/testing/results/litellm-parity-20261114/round-159/provider-audit/formal-comparison.json) · [实库回归](../../management/testing/results/litellm-parity-20261114/round-159/formal-final/storage.log)

同一正式镜像复验真实 Java 会话撤销、原生 Key 仍存在且两入口缓存仍有效的窗口。第 146 轮修复前 `/responses` JSON 与 `/v1/responses` SSE 均为 200 并返回缓存内容。本轮均为 400 `NATIVE_SESSION_CHECK_UNAVAILABLE`，零新增上游发送、零费用、零 token，各写一笔原归属失败记录。组织、Team、员工和可信 Tag 日报逐组增加两笔失败。真实产品用例同时通过原 Key 删除恢复检查。第 7 节完整配对和其余产品用例仍待在最终镜像完成。[Java 撤销前后对照](../../management/testing/results/litellm-parity-20261114/round-159/formal-final/java-native-priority-verified.json) · [产品回归日志](../../management/testing/results/litellm-parity-20261114/round-159/formal-final/product-LOGOUT_REJECTION/replay.log) · [同镜像证据索引](../../management/testing/results/litellm-parity-20261114/round-159/formal-final/reconciled-evidence.json)

### 第 160 轮 Responses 预算拒绝与纯文本估算

2026-11-18。固定参考与第 159 轮候选分别在隔离 PostgreSQL／Redis 上先结算一笔 `0.026`，再用独立 Key 请求两条 Responses 入口。共配对 37 个样本。已确认员工、当前部门及祖先 Tag 的拒绝原因、已消费与本次预计超额的显示差异。多个主体同时超额时，已超额 Tag 优先于已超额员工。仍有额度但当前请求预计超额时，员工优先于各 Tag，多个 Tag 使用绑定中的祖先顺序。[修复前对照](../../management/testing/results/litellm-parity-20261114/round-160/responses-budget-errors/before-comparison.json)

修复沿用唯一账本和原有消费、未确认费用及预占快照。超额主体和金额用于生成 422 文案。预计超额文案复现参考的浮点显示，限额比较和逐笔结算仍使用 Decimal。非空纯文本且无 `instructions` 或 `tools` 时，估算直接计文本 token。两条路径的隔离叶部门额度均为 `0.035` 时，固定参考的请求估算为 `0.033`，旧候选含 JSON 字段名的估算为 `0.037`。旧候选两次 422、零发送、零费用，修复后与固定参考均为 200、各发送一次、各记 `0.026`。[额度边界](../../management/testing/results/litellm-parity-20261114/round-160/estimate-boundary/overlay-comparison.json)

只读挂载修复后的 37 个样本中，28 个预算拒绝文案与固定参考一致。这组样本的发送、账务、归属和调用 ID 与修复前候选一致。旧镜像上的新断言发现 4 处差异。修复后 17 项定向实库回归和冻结源码 `make check-daswork` 通过。恢复和并发用例以稳定的错误类别判断预算拒绝。组织零额按现有合同拒绝。冷 Tag 零消费时参考首笔放行产生的差异仍开放。纯文本以外的预算估算及 Hook 变更后的拒绝文案仍需配对。[挂载对照](../../management/testing/results/litellm-parity-20261114/round-160/responses-budget-errors/overlay-comparison.json) · [定向回归修复前](../../management/testing/results/litellm-parity-20261114/round-160/focused-before.log) · [定向回归修复后](../../management/testing/results/litellm-parity-20261114/round-160/focused-final.log)

正式候选为 `sha256:c110d99acd25de64da1ac9231782dfab92659043c14c812a719c9c25344e2de5`，冻结源码 `3497ba5df08b510016a785ffaefcf4c329adb5d2`，subtree `c0c24579b370c9f96bf07a268f944713cdae7db4`。同镜像在无源码挂载的隔离环境重跑 37 个预算样本，复验 28 个文案与固定参考一致。[正式构建](../../management/testing/results/litellm-parity-20261114/round-160/formal-final/build.log) · [镜像与源码](../../management/testing/results/litellm-parity-20261114/round-160/formal-final/image-inspect.txt) · [正式预算配对](../../management/testing/results/litellm-parity-20261114/round-160/responses-budget-errors/formal-comparison.json)

同镜像复验额度 `0.035` 下两条 Responses 入口均为 200，各产生一次上游发送、一笔 `0.026` 费用和 20 输入、3 输出 token。冻结源码的 532 项 PostgreSQL／Redis 回归全部通过。[正式额度配对](../../management/testing/results/litellm-parity-20261114/round-160/estimate-boundary/formal-comparison.json) · [实库回归](../../management/testing/results/litellm-parity-20261114/round-160/formal-final/storage.log)

真实 Java 撤销后，原 Key 在数据库等待清理期间发起两条热缓存请求。第 146 轮修复前两条入口均为 200 并返回缓存内容。第 160 轮正式镜像在相同边界均以 `NATIVE_SESSION_CHECK_UNAVAILABLE` 拒绝，状态 400、零上游发送、零费用、零 token，原范围各有一笔失败审计。恢复原 Key 删除通道后清理成功。[真实 Java 前后对照](../../management/testing/results/litellm-parity-20261114/round-160/formal-final/java-native-priority-verified.json) · [同镜像证据索引](../../management/testing/results/litellm-parity-20261114/round-160/formal-final/reconciled-evidence.json)

同镜像通过真实 Desktop 停止联验。选中流断开后，预算预占在 `2475 ms` 内释放，后台流继续持有预占并完成。显式续聊、Renderer 重载和 Main 冷重启后，原会话保留原 Key，未增加旧版记录写入。[停止联验](../../management/testing/results/litellm-parity-20261114/round-160/formal-final/product-BUDGET_CANCELLATION/replay.log) · [预占释放核对](../../management/testing/results/litellm-parity-20261114/round-160/formal-final/budget-product-verified.json)

同镜像复跑六组路由拓扑，核对归档固定参考的相同输入、配置及原始证据哈希。120 个样本的实际发送、HTTP 状态、SSE 终态、每侧 200 笔费用及可信日报匹配。严格配对退出 1，保留 19 个 `x-litellm-key-spend` 和 8 个 `llm_provider-set-cookie` 差异。每组参考的持久预算窗口为零行，候选有组织一行、User 一行及 Tag 三行，共五行。2026-11-18 核对第 157 轮原始明细后，将当轮文档误记的三行更正为五行。Cookie 按用户决定继续过滤，列为未验收。[六组配对](../../management/testing/results/litellm-parity-20261114/round-160/topology-pair/broad-comparison.json) · [严格配对退出码](../../management/testing/results/litellm-parity-20261114/round-160/topology-pair/broad-comparison.exit) · [同镜像联验与拓扑核对](../../management/testing/results/litellm-parity-20261114/round-160/formal-final/additional-evidence.json)

同镜像证据索引汇总 169 个工件的 SHA256。第 7 节整体继续未验收。冷 Tag 首笔、复杂正文估算、Hook 后文案、上游公开错误体和空输入超时费用仍分别开放。历史 Responses ID 归属和存量费用原地迁移的外部缺证条件沿用既有结论。[证据索引](../../management/testing/results/litellm-parity-20261114/round-160/formal-final/reconciled-evidence.json)

### 第 161 轮 Responses 与计数的空路由准入

2026-11-18。固定参考与第 160 轮候选分别在隔离 PostgreSQL／Redis 中创建合成 Key，再将专用测试行设为存量路由状态。80 个推理样本覆盖空列表、明确允许、明确拒绝和原生命名路由组，以及空列表下的到期、Key 封禁、Team 封禁和成员模型拒绝。各状态分别请求缺失、null、合法文本及两种 SSE 正文。固定参考把空路由列表解释为没有额外路由限制，旧候选误报 403 `session_blocked`。[旧候选](../../management/testing/results/litellm-parity-20261114/round-161/route-precedence/before/candidate-http.jsonl) · [固定参考](../../management/testing/results/litellm-parity-20261114/round-161/route-precedence/reference/isolated-fixture-http.jsonl)

账本删除推理准入中将空列表判作封禁的分支。计数准入复用原生 `RouteChecks`，合并原先的手写路径判断，路由规则由原生层解释。读取与发送前复核继续使用现有账本快照。计数请求在准备凭据期间被收紧路由时，发送前仍按已有会话失效合同返回 400 `NATIVE_SESSION_CHECK_UNAVAILABLE`，零上游发送和零费用。未增加持久状态、查询、后台任务或跨层接口。新签发 Key 的路由范围继续按现有会话合同校验。

只读挂载修复后，80 个推理样本的已测 HTTP 状态、错误字段、调用 ID 有无和实际发送与固定参考一致。20 个 HTTP 样本得到修正，关联审计由旧候选的 50 笔补为参考的 70 笔，逐笔金额、用量、归属、可信 Tags 及错误类别匹配。补齐的记录含四笔成功费用，各为 `0.026`，其余 16 笔为零费用失败。16 个计数样本覆盖空列表、直接计数路径、Responses 基路径和明确禁止路由，修正 8 个 HTTP 样本。六个成功计数请求各实发一次、返回 19，所有计数样本均无费用记录。[推理挂载对照](../../management/testing/results/litellm-parity-20261114/round-161/route-precedence/overlay-comparison.json) · [计数挂载对照](../../management/testing/results/litellm-parity-20261114/round-161/count-routes/overlay-comparison.json)

旧正式镜像上的新增空列表回归有两项失败，修复后的 20 项定向检查通过，其中包含两条入口在凭据准备期间收紧路由的发送前复核。配对检查器分别拒绝两侧同删一个推理样本、空候选、错误 HTTP 状态、缺少费用行、错误计数值和错误路由详情，六个有效反例均退出 1。[修复前](../../management/testing/results/litellm-parity-20261114/round-161/focused-before.log) · [定向回归](../../management/testing/results/litellm-parity-20261114/round-161/focused-final.log) · [配对反例](../../management/testing/results/litellm-parity-20261114/round-161/verifier-negatives/summary.json)

冻结源码 `2fb878e49f8f6202b4a582b9d049cb16357cc2cf`，subtree `b5b3e8754c732e49ffdcdb3aac446f25a22feb73`，正式镜像 `sha256:cb8a0ae815d9fdb5b90434a36603fc1b12ab23993e47e7f4a7e8a3444a14d5c5`。`make check-daswork` 通过，企业包零类型错误，开源核心无新增类型诊断。同镜像不挂载实现源码，重跑 80 个推理与 16 个计数样本，已测字段与固定参考匹配。536 项 PostgreSQL／Redis 回归全部通过，退出 0。日志保留前一版已有的 147 条警告和退出时的 Redis 客户端析构提示。[源码与镜像](../../management/testing/results/litellm-parity-20261114/round-161/formal-final/image-inspect.txt) · [静态检查](../../management/testing/results/litellm-parity-20261114/round-161/formal-final/static.log) · [正式推理配对](../../management/testing/results/litellm-parity-20261114/round-161/route-precedence/formal-comparison.json) · [正式计数配对](../../management/testing/results/litellm-parity-20261114/round-161/count-routes/formal-comparison.json) · [实库回归](../../management/testing/results/litellm-parity-20261114/round-161/formal-final/storage.log)

同一正式镜像复验真实 Java 撤销后原 Key 仍在等待清理的窗口。第 146 轮修复前两条热缓存入口均为 200 并返回内容，本轮均为 400、零新增上游发送、零费用、零 token，各写一笔原归属失败审计，恢复清理通道后原 Key 删除成功。Desktop 选中流停止后，预占在 `2436 ms` 内释放，后台流继续完成。原两条线程可显式续聊，冷重启后停止过的线程保留原 Key，未增加旧版写入。[Java 前后对照](../../management/testing/results/litellm-parity-20261114/round-161/formal-final/java-native-priority-verified.json) · [Desktop 停止联验](../../management/testing/results/litellm-parity-20261114/round-161/formal-final/budget-product-verified.json)

首次 `retry-r2` 录制及一次独立复跑分别在第 2 个和第 7 个请求遇到探针 12 秒读超时，两个真实失败退出码均保留为 1。随后在新目录仅对该组重采固定参考与候选，双方采集等待设为 60 秒并逐请求记录耗时，原请求参数相同。该次两侧实录采集退出 0，其余五组复用已完成的同镜像证据。新参考与历史参考自身有 9 个 Key 消费头变化，旧完整检查因此退出 1。原检查结果保留，新增限定性核对继续要求所有其他已测字段一致，退出 0。Key 消费头差异仍在严格对照中列为未验收。12 秒断连后的逐笔结算仍缺配对证据，不计为通过。[首次失败](../../management/testing/results/litellm-parity-20261114/round-161/topology-pair/pair-runner.exit) · [独立复跑失败](../../management/testing/results/litellm-parity-20261114/round-161/topology-replay/replay-run.exit) · [新采集退出码](../../management/testing/results/litellm-parity-20261114/round-161/topology-paired/retry-r2.exit) · [原完整检查退出码](../../management/testing/results/litellm-parity-20261114/round-161/topology-paired/paired-run.exit) · [限定性核对退出码](../../management/testing/results/litellm-parity-20261114/round-161/topology-paired/qualified-comparison.exit)

六组拓扑的 120 个样本核对 HTTP 状态、实际发送、SSE 终态、每侧 200 笔费用和可信日报。严格配对退出 1，保留 10 个 `x-litellm-key-spend` 与 8 个 `llm_provider-set-cookie` 差异。每组参考持久预算窗口为零行，候选共五行，组织一行、User 一行和三个 Tag。Cookie 按用户决定继续过滤并列为未验收。本仓库 [#11](https://github.com/Linnanli/dasWork/issues/11)、上游 [#51182](https://github.com/BerriAI/litellm/issues/51182) 和关联 [PR #51190](https://github.com/BerriAI/litellm/pull/51190) 本轮复查仍为 Open，PR 未合并。[六组配对](../../management/testing/results/litellm-parity-20261114/round-161/topology-paired/broad-comparison.json) · [联验与拓扑核对](../../management/testing/results/litellm-parity-20261114/round-161/formal-final/product-topology-evidence.json) · [议题观测](../../management/testing/results/litellm-parity-20261114/round-161/formal-final/cookie-issue-observation.json)

第 7 节整体继续未验收。冷 Tag 首笔、复杂正文估算、Hook 后文案、公开上游错误体和空输入超时费用等分支继续开放。历史 Responses ID 归属及存量费用原地迁移的外部缺证条件沿用现有结论。当前工作区的 4,716 个冻结源码文件逐个核验一致，主仓 Git 索引保持原样。[同镜像证据索引](../../management/testing/results/litellm-parity-20261114/round-161/formal-final/same-image-evidence.json) · [工作区核对](../../management/testing/results/litellm-parity-20261114/round-161/formal-final/workspace-check.json)

### 第 162 轮重试期间的 12 秒断连

2026-11-18。继续使用第 161 轮正式镜像 `sha256:cb8a0ae815d9fdb5b90434a36603fc1b12ab23993e47e7f4a7e8a3444a14d5c5`，固定参考不变。本轮没有修改运行实现。4,716 个冻结源码文件逐个核验一致，复用该镜像的 536 项实库、静态检查及真实 Java／Desktop 联验，未将新探针作为这些基线的重跑结果。两侧独立使用新的 PostgreSQL、Redis、TLS Hook 和合成上游，候选未挂载实现源码。[输入与镜像](../../management/testing/results/litellm-parity-20261114/round-162/inputs.json) · [上一轮同镜像基线](../../management/testing/results/litellm-parity-20261114/round-161/formal-final/same-image-evidence.json)

先对原 `retry-r2` 的 20 个输入追加逐请求存储和发送观测，保持请求超时参数 `0.25` 与客户端 12 秒读超时。两侧这次均完成，没有重现第 161 轮的两次采集超时。每侧 44 笔费用，合计 `1.504`，648 个输入、96 个输出 token，12 笔成功和 32 笔失败。金额、用量、部署、主体、Key 别名和原始 Tags 匹配。公开错误正文和原始失败诊断信息没有完整一致，不能仅凭财务字段相同标记整组通过。[原输入与逐次观测](../../management/testing/results/litellm-parity-20261114/round-162/original-matrix-fixture-first-attempt/raw.sha256) · [配对结果](../../management/testing/results/litellm-parity-20261114/round-162/comparison.json)

首次新场景夹具漏带 `budget_reset_at`、组织和 Team 别名等既有必填字段，分别在预算和组织创建时被拒绝，完整运行退出 1。失败前已完成的原 20 个样本和稳定快照按其实际范围保留。补齐夹具后，仅在两套新资源中执行四个断连及四个后续请求，采集退出 0，没有覆盖首次失败。原输入和新故障调度分开登记。[首次失败](../../management/testing/results/litellm-parity-20261114/round-162/original-matrix-fixture-first-attempt/replay.exit) · [新场景采集](../../management/testing/results/litellm-parity-20261114/round-162/replay.exit) · [生成与复跑脚本](../../management/testing/results/litellm-parity-20261114/round-162/run.sh)

新场景逐条创建独立的 `0.2` 额度组织、User、三层 Tag 和会话 Key。两条路径各测 JSON 与 SSE，上游前两次主部署请求等待 14 秒，第三次正常返回，请求超时设为 8 秒。客户端均在响应头之前发生 12 秒读超时，观测范围为 `12001` 至 `12016 ms`。断开时两侧均已实际发送两次，之后均再发送一次。JSON 每条最终各结算一笔 `0.026`，10 个输入和 8 个输出 token，随后同 Key 正常请求均返回 200，再增加一笔 `0.026`。旧主体累计字段仍不同，参考更新组织等原生累计，候选在相同时间点原字段为零并写月度窗口，保留在账务持久化差异中。[原始观测及费用](../../management/testing/results/litellm-parity-20261114/round-162/raw.sha256)

两条 SSE 均在首帧前断连，第三次上游发送完成后，两侧都没有这次断连的费用行。参考仍保留 `0.139` 预占，同 Key 后续请求均返回 422、零新增发送，各写一笔零费用失败。候选后续请求均为 200，各发送一次、结算 `0.026`。首条参考预占在断连后 `78.464 s` 仍可见，在 `90.943 s` 的快照首次消失。另一条在最后 `43.933 s` 的快照仍存在，这些是观测边界，不能推定精确回收周期。四组最终参考共 6 笔、`0.104`，候选共 6 笔、`0.156`，各自 Key 累计和组织日报与本侧逐笔费用相符。参考窗口表零行，候选组织、User、Tag 分别为 4、4、12 行。上述再次准入差异继续未验收，已提交用户决定，未自动增加合同例外。

本轮响应头采集还包含原白名单未收集的字段。12 个成功响应中缺失的候选字段包括重试与回退次数、模型组、模型 API base、回调与响应耗时，以及带前缀的供应商 Content-Type、Content-Length、Date 和 Server。`x-litellm-max-retries` 有四个差异，Key 消费头有九个。动态耗时和 Date 保留原值，不把两侧精确时间相同作为要求，但字段是否存在仍未验收。原 20 个样本另有八个公开错误正文差异，32 笔失败行的扩展诊断也不完整一致。先前只采集指定头部和异常类别的结果，不能外推到这些新增采集字段。

严格配对退出 1，当前结论仍为第 7 节未验收。检查器拒绝两侧同删一个断连请求、改错后续 HTTP 状态、删除成功费用和删除断连稳定快照，四个有效反例均在生成配对结果前以断言失败。Cookie 过滤与本仓库 #11 的跟踪决定、尚待决定的空输入超时费用，以及历史资源归属和存量原地迁移的外部缺证条件均保留。第 161 轮的原两次超时当时没有逐笔归档，本轮新故障调度的证据不能追溯补写其历史结算。[严格结果](../../management/testing/results/litellm-parity-20261114/round-162/comparison.exit) · [检查器反例](../../management/testing/results/litellm-parity-20261114/round-162/negatives/summary.json) · [本轮证据索引](../../management/testing/results/litellm-parity-20261114/round-162/evidence.json)

### 第 163 轮原生路由响应头

2026-11-18。正式镜像 `sha256:af68f03dafaa945b35438a496ca448a45133c91bbe7be49af23864d07f0bb286`，源码提交 `5d14637ec5cf1d329c124e1dee860cf29e24d987`，文件树 `70621973f756cafe1cc6a3b947845241f61aa988`。本轮实现只调整企业包响应头出口，读取 Router 在实际响应及流包装对象上已有的 `additional_headers`，限定转发 `x-litellm-attempted-retries`、`x-litellm-attempted-fallbacks`、`x-litellm-max-retries` 和 `x-litellm-model-group`。JSON 在结算后转发，SSE 在原有首帧缓冲完成后读取最终选择。原有费用分项核对、可打印字符与编码检查继续生效，无新增计数、存储、后台任务或平行调度器。[冻结源码](../../management/testing/results/litellm-parity-20261114/round-163/formal-final/revision-source.txt) · [正式构建](../../management/testing/results/litellm-parity-20261114/round-163/formal-final/build.log)

新增 12 个原生 Router 回归覆盖两条入口、JSON／SSE、直达、重试成功和跨模型组回退，同时注入伪造路由头和供应商 Cookie。修正夹具的显式路由与备用模型授权后，旧镜像 12 项均在路由头断言失败，修复后通过。初次夹具缺少授权的失败及类型检查失败保留，未当成生产修复证据。正式镜像不挂载实现覆盖文件，548 项 PostgreSQL／Redis 实库回归全部通过，147 个既有警告，无跳过；`make check-daswork` 通过。[修复前](../../management/testing/results/litellm-parity-20261114/round-163/focused-before.log) · [正式实库回归](../../management/testing/results/litellm-parity-20261114/round-163/formal-final/storage.log) · [质量检查](../../management/testing/results/litellm-parity-20261114/round-163/formal-final/static.log)

修复前固定参考与旧候选各采 20 个请求，复现 40 个路由头字段差异。首轮正式并发配对退出 137，参考只取得 6 个请求，候选取得 20 个。随后逐侧重放，两侧均取得 20 个请求，但参考的 `versioned-sse-timeout-slow-slow` 和候选的 `short-json-timeout-slow-slow` 分别在约 12 秒尚未收到响应头，完整性断言退出 1。这些失败和原始退出码均保留。基线的归档复制也曾退出 1，随后从原目录补拷并核验哈希，原运行失败没有改写。[并发首轮](../../management/testing/results/litellm-parity-20261114/round-163/formal-parallel-first-attempt/formal-run.exit) · [12 秒观测](../../management/testing/results/litellm-parity-20261114/round-163/formal-12-second-observation/incomplete-observation.json)

最终另用 60 秒采集窗口逐侧重放相同的服务端输入、配置和故障调度。两边各 20 个请求全部返回，12 个成功响应的 40 个路由头字段差异归零：直达为零重试、零回退；重试成功为一次重试、最大重试数 2；回退成功为一次回退并返回备用模型组。各侧 68 次实际发送、44 笔费用、总额 `1.504`、648 个输入和 96 个输出 token，逐笔金额、用量和归属匹配。最长观测为参考 `11018 ms`、候选 `11983 ms`。这组只说明本次完整采集所得结果，不能追溯改变原 12 秒失败，不能据此验收客户端截止时间行为。[正式配对](../../management/testing/results/litellm-parity-20261114/round-163/comparison.json) · [原始工件哈希](../../management/testing/results/litellm-parity-20261114/round-163/formal-raw.sha256)

严格配对退出 1，第 7 节整体未验收。其余响应头仍有 104 个字段差异：12 个成功响应各缺 API base、三项耗时和四个供应商内容或服务器头，另有 8 个 Key 消费头差异。动态耗时及 Date 比较存在性，保留原值。8 组公开错误正文及关联的 32 笔失败诊断也不相同。组织日报在两侧均为 `1.504`、20 个逻辑请求；参考的 Tag 日报包含五个标签，候选只写三个可信业务标签；这部分沿用 §1.3 已有的可信 Tags 合同，原始扩展记录继续保留。参考更新组织、User、Team、Tag 的旧累计字段，候选在这些字段仍为零并写入组织 1、User 1、Tag 3 行月度窗口；参考窗口表零行。上述不登记为新合同例外。

真实 Java 缓存撤销联验首轮在业务请求前的数据库启动检查超时，退出 1；等待其他验证结束后单独重跑通过。同一正式镜像两条热缓存入口在 Java 撤销后均返回 400，零实际发送、零费用、零 token，原 Key 和日报归属核对通过。Desktop 选中流停止后 `2401 ms` 释放预算预占，后台流继续完成，原线程续聊、冷重启后的原 Key 和零旧链路写入核对通过。[Java 首轮失败](../../management/testing/results/litellm-parity-20261114/round-163/formal-final/java-first-attempt/product-LOGOUT_REJECTION/replay.log) · [Java 正式复验](../../management/testing/results/litellm-parity-20261114/round-163/formal-final/java-native-priority-verified.json) · [Desktop 停止联验](../../management/testing/results/litellm-parity-20261114/round-163/formal-final/budget-product-verified.json)

检查器拒绝两侧同删一个请求、改错重试次数、删除成功费用和带入 Cookie，四个有效反例均以断言失败。四轮配对共 24 个 PostgreSQL、Redis 和代理容器已按归档 ID 核验删除。主仓 Git 索引保持不变。Cookie 继续过滤并由本仓库 #11 跟踪上游 #51182，仍列未验收；空输入超时费用、首帧前 SSE 预占回收的两个待决定问题保持开放。六组广义拓扑、Redis 故障及历史迁移未在本轮新镜像上重跑，不把早期镜像结果外推为当前完整验收。[反例](../../management/testing/results/litellm-parity-20261114/round-163/negatives/summary.json) · [清理证明](../../management/testing/results/litellm-parity-20261114/round-163/cleanup-proof.json) · [本轮证据索引](../../management/testing/results/litellm-parity-20261114/round-163/evidence.json)

### 第 164 轮成功响应的内容头与耗时

2026-11-18。正式镜像 `sha256:0586d639d8dbca216f058a86662de21615624b1be9c6c133bb72035cff18c97d`，源码提交 `38e88fbca7235ce57e3794d0fefdcc2761794c8f`，文件树 `a5d8545d3c5403278c8e0a4cc022750abc7dbfb3`。本轮只调整企业包响应头出口，复用原生响应及流包装对象已有的 `additional_headers` 和耗时元数据，转发带前缀的 Content-Length、Content-Type、Date、Server 及三项耗时。成功与失败响应共用原有的 Cookie、凭据名、脱敏和编码过滤。公开出口仍限制字段，费用分项仍经过既有金额核对。没有新增存储、计数、后台任务或调度器。[源码差异](../../management/testing/results/litellm-parity-20261114/round-164/formal-final/frozen-source-candidate.patch) · [正式构建](../../management/testing/results/litellm-parity-20261114/round-164/formal-final/build.log)

扩展既有 12 个原生 Router 回归，覆盖两条入口、JSON／SSE、直达、重试和回退，核对最终上游的内容头、有效耗时及伪造头和凭据过滤。旧正式镜像 12 项均因缺失字段失败，覆盖修复后通过。首次类型检查因测试循环中的 Final 声明退出 2，改为不可变元组后重新冻结源码，原失败及原源码保留。`make check-daswork` 通过，企业包零类型错误和警告；正式镜像未挂载实现覆盖文件，548 项 PostgreSQL／Redis 回归全部通过、147 个警告、无跳过。日志尾部 47 条 Redis 解释器退出析构异常与上一轮相同，原日志保留。[修复前](../../management/testing/results/litellm-parity-20261114/round-164/focused-before.log) · [实库回归](../../management/testing/results/litellm-parity-20261114/round-164/formal-final/storage.log) · [质量检查](../../management/testing/results/litellm-parity-20261114/round-164/formal-final/static.log) · [退出异常对照](../../management/testing/results/litellm-parity-20261114/round-164/storage-shutdown-observation.json)

首批 HTTP 对照发现夹具把上游放在各自网关镜像中运行，固定参考与候选的 Python 版本不同，12 个成功响应的 `llm_provider-server` 值不同，严格检查退出 1。此批每侧 20 个请求、68 次发送、44 笔费用及终态用量均已核对，原始数据、执行器、输入、退出码及清理证明移入独立观察目录，没有改写为通过。[原观察](../../management/testing/results/litellm-parity-20261114/round-164/upstream-environment-observation/fixture-observation.json) · [原失败](../../management/testing/results/litellm-parity-20261114/round-164/upstream-environment-observation/comparison.log)

随后只修正测试夹具，把修复前和修复后两轮的四侧上游都固定为第 163 轮镜像 `sha256:af68f03dafaa945b35438a496ca448a45133c91bbe7be49af23864d07f0bb286`，逐侧归档实际镜像 ID。网关正式镜像及源码未再改变。60 秒采集窗口下，每轮两侧各 20 个请求全部完成，12 个成功响应的七类目标头从 84 处缺失降为零，已有路由头也保持一致。耗时核对存在性及有限非负数值，Date 核对存在性，原值完整保留；其余三类供应商头按值对照。各侧 68 次实际发送、44 笔费用、总额 `1.504`、648 个输入和 96 个输出 token，逐笔金额、用量、模型和归属匹配，成功终态用量与成功费用一致。该采集没有重验或改判此前 12 秒截止失败，也不是绝对耗时或性能验收。[修复前对照](../../management/testing/results/litellm-parity-20261114/round-164/before-observation.json) · [正式对照](../../management/testing/results/litellm-parity-20261114/round-164/comparison.json) · [原始工件哈希](../../management/testing/results/litellm-parity-20261114/round-164/formal-raw.sha256)

严格配对退出 1，第 7 节整体未验收。其余响应头共有 20 个字段差异，其中 API base 12 个、Key 消费 8 个。8 组公开错误正文、对应失败诊断和持久账务差异继续开放。参考更新组织、User、Team、Tag 的旧累计字段，候选写入月度窗口；本轮仍未把这些差异登记为新合同例外。原始 Tag 日报继续按 §1.3 的已有可信 Tags 合同解释，不新增例外。

同一正式镜像通过真实 Java 撤销后的两条热缓存入口联验，撤销后均返回 400，零实际发送、零费用、零 token，费用行和日报归属核对通过。Desktop 选中流停止后 `2527 ms` 释放预算预占，后台流完成，原线程续聊、冷重启后的原 Key 和零旧链路写入核对通过。[Java 联验](../../management/testing/results/litellm-parity-20261114/round-164/formal-final/java-native-priority-verified.json) · [Desktop 停止联验](../../management/testing/results/litellm-parity-20261114/round-164/formal-final/budget-product-verified.json)

检查器拒绝两侧同删请求、改错重试次数、删除成功费用、泄出 Cookie、缺少供应商内容头、非有限耗时和删除 SSE 完成终态，七个反例均失败。两批配对共 24 个 PostgreSQL、Redis 和代理容器按原 ID 确认删除。主仓 Git 索引保持不变。六组广义拓扑、Redis 故障和历史迁移未在本轮新镜像上重跑，旧镜像结果不外推为完整验收。空输入超时费用和首帧前 SSE 预占回收的两个待决定问题继续开放。[反例](../../management/testing/results/litellm-parity-20261114/round-164/negatives/summary.json) · [本轮证据索引](../../management/testing/results/litellm-parity-20261114/round-164/evidence.json)

2026-11-18 复查，本仓库 [#11](https://github.com/Linnanli/dasWork/issues/11) 和上游 [#51182](https://github.com/BerriAI/litellm/issues/51182) 均开放，相关 [PR #51190](https://github.com/BerriAI/litellm/pull/51190) 未合并。继续按用户决定过滤 Cookie，列为未验收差异，未更换固定参考镜像。[观察记录](../../management/testing/results/litellm-parity-20261114/round-164/upstream-observation.json)

### 第 165 轮开流前的原生错误消息

2026-11-18。正式镜像 `sha256:43ee91e356e18acac733a0dbff2e8d99e34fa53da0edaa410b028ad21d6af6cc`，冻结源码 `b771fe5aae28844e5e6727c6364ad1a4f3c950e7`，文件树 `999a95edf8661268ff8dea0c1490ef90fbee33aa`，构建提交 `a2c5993bf81e625f471f3a7751c93b5829cda933`。复用批准开源代码中的 `proxy_exception_from_route_error`、内部信息脱敏、凭据头识别及已知敏感值替换。只在企业包原有错误出口接通可识别实际发送请求的原生异常消息。原生 Router 拼接回退消息后可能丢失备用部署的异常链，单凭最终异常无法取得全部敏感值，因此复用已有逐次失败观测点，在本次调度对象中保留实际请求用过的凭据及地址，由同一出口统一遮蔽。只保留本次请求的去重不可变值，不查询全部部署凭据。没有可识别发送请求的异常保留通用消息，原生 Router 自身产生的冷却诊断沿用原生转换。未新增跨层接口、持久状态、任务或第二条结算路径。流内错误、内部未知异常和凭据认证失败沿用原有保护。其他原生错误字段和分支仍需各自配对，不能由本轮外推。[冻结来源](../../management/testing/results/litellm-parity-20261114/round-165/formal-final/revision-source.txt) · [修订补丁](../../management/testing/results/litellm-parity-20261114/round-165/formal-final/frozen-source-candidate.patch)

定向回归在旧正式镜像上 77 项失败，修订后 170 项通过。扩展短入口时，首轮夹具 Key 只授权版本化入口，修订后首跑的 19 个短入口请求均在发送前被拒绝，其余 85 项通过。补齐夹具授权后，首次定向修订 124 项通过。首个正式镜像全量回归为 24 项失败、543 项通过，其中四项发现没有可识别实际发送请求时的私密文本外泄，另外 20 项仍要求隐藏应公开的回退诊断。前者收紧出口保护，后者改为核对预期公开详情，同时保留全部凭据、地址及权限断言，再扩展定向检查并重新冻结构建。扩展首跑为 169 项通过、1 项失败，剩余断言把无实际请求信息的冷却注入异常也当作可公开详情；保留保护并修正断言后继续检查，并最终重跑本轮对照。[冷却夹具断言失败](../../management/testing/results/litellm-parity-20261114/round-165/cooldown-fixture-observation/observation.json) 首轮定向及正式失败未覆盖。[首个正式镜像失败](../../management/testing/results/litellm-parity-20261114/round-165/first-formal-observation/observation.json) · [首次全量日志](../../management/testing/results/litellm-parity-20261114/round-165/first-formal-observation/storage.log)

其后的候选 `9247e65a` 全量 567 项通过，但补充两个不同部署凭据的实请求检查均失败，合并错误正文仍泄出备用部署凭据。因此停止该候选后续联验，工具退出 143，已经开始的参考侧 HTTP 阶段不计为完成。增加上述逐次敏感值收集后，两条检查均通过，并纳入原有配置回退测试，重新冻结本轮最终镜像。中断候选的源码、全量日志、部分 HTTP 工件和四个原容器及网络删除证明均保留。[备用凭据失败及修复](../../management/testing/results/litellm-parity-20261114/round-165/fallback-privacy-probe/observation.json) · [中断候选](../../management/testing/results/litellm-parity-20261114/round-165/fallback-privacy-first-attempt/observation.json) · [清理证明](../../management/testing/results/litellm-parity-20261114/round-165/fallback-privacy-first-attempt/interrupted-cleanup-proof.json)

静态检查先后发现测试复杂度及凭据推导表达式的规范问题，改为复用已有失败分支和原生迭代器后通过。两次失败日志和冻结来源分别保留。最终 `make check-daswork` 通过，企业包类型零错误零警告，开源核心对批准基线无新增诊断。正式镜像上的 PostgreSQL／Redis 全量回归 567 项通过。退出时的 Redis 析构 `getpid` 异常日志有 47 处，第 164 轮为 47 处；日志完整保留，本轮未修复该退出日志问题。[退出日志观察](../../management/testing/results/litellm-parity-20261114/round-165/storage-shutdown-observation.json) · [修复前](../../management/testing/results/litellm-parity-20261114/round-165/focused-before.log) · [修复后](../../management/testing/results/litellm-parity-20261114/round-165/focused-after.log) · [夹具首次失败](../../management/testing/results/litellm-parity-20261114/round-165/fixture-route-first-attempt/observation.json) · [复杂度首次失败](../../management/testing/results/litellm-parity-20261114/round-165/first-formal-observation/complexity-first-attempt/static.log) · [表达式首次失败](../../management/testing/results/litellm-parity-20261114/round-165/first-formal-observation/discipline-first-attempt/static.log) · [最终静态检查](../../management/testing/results/litellm-parity-20261114/round-165/formal-final/static.log) · [正式实库](../../management/testing/results/litellm-parity-20261114/round-165/formal-final/storage.log)

沿用同一固定参考镜像和上游镜像，修复前、正式候选两批均完成两条入口各 JSON／SSE 的五种重试及回退场景。每侧 20 个逻辑请求、68 次实际发送、44 笔费用，总额 `1.504`、648 输入和 96 输出 token，逐笔金额、用量、模型及归属匹配。12 个成功终态和此前接通的路由、内容及耗时响应头保持通过。8 组错误解析后的字段、错误码、回退详情及非耗时文字匹配。只替换 `time taken=<有限正小数> seconds` 中通过检查的实测值后比较消息，配置的 `Timeout passed=0.25` 和其他内容仍逐字比较。原始正文仍有 8 组字节差异，原值完整保留。本轮不声明耗时相等或性能通过，也未改判历史 12 秒采集失败。[修复前配对](../../management/testing/results/litellm-parity-20261114/round-165/before-observation.json) · [正式配对](../../management/testing/results/litellm-parity-20261114/round-165/comparison.json) · [原始工件哈希](../../management/testing/results/litellm-parity-20261114/round-165/formal-raw.sha256)

另以同一正式镜像复验第 128 轮的缓存关闭、开启两套既有输入。两条入口各 JSON／SSE，覆盖上游 400、401、403、408、409、422、429、500、503。每侧共 92 个逻辑请求、92 次实际发送和 92 笔费用，72 个直接 HTTP 错误的完整 JSON 错误字段逐字匹配，错误消息没有做额外归一化；逐笔金额、用量、错误码及缓存命中字段匹配。缓存关闭组零个 Redis 响应键；缓存开启组两侧各六个，但候选的费用缓存键带既有隔离命名空间，共 46 笔记录与原版的原始哈希不同，六个 Redis 实际键也不同。该差异没有归一化，继续未验收。[首次严格比较失败](../../management/testing/results/litellm-parity-20261114/round-165/direct-http/cache-key-first-comparison/observation.json)其余 20 个控制请求只核对该探针已采集的状态、事件、输出、用量和费用。探针沿用响应头白名单，且未保留完整 SSE 文本，不外推到白名单外响应头或流内错误正文。该组严格比较仍退出 1，有 72 处已采集头部差异，保留过滤的 Cookie 包含在内。首次检查器误把直接 HTTP 失败的输入 token 当作零，参考实际会记录正的估算输入 token。保留失败，改为逐笔核对固定参考的输入 token，零费用和零输出要求保留。[检查器首次失败](../../management/testing/results/litellm-parity-20261114/round-165/direct-http/checker-first-attempt/observation.json) 两侧同删请求、改错错误详情、改错错误码、缺少费用、泄出 Cookie 和改错失败输入 token 六个反例均被拒绝，12 个原容器 ID 独立确认删除。[直接 HTTP 错误配对](../../management/testing/results/litellm-parity-20261114/round-165/direct-http/comparison.json) · [输入及范围](../../management/testing/results/litellm-parity-20261114/round-165/direct-http/inputs.json) · [反例](../../management/testing/results/litellm-parity-20261114/round-165/direct-http/negatives/summary.json) · [原始哈希](../../management/testing/results/litellm-parity-20261114/round-165/direct-http/raw.sha256)

严格配对退出 1，第 7 节整体未验收。前述重试／回退组头部仍有 20 处差异，其中 API base 12 处、Key 消费 8 处。费用缓存键及 Redis 命名空间、失败诊断、旧累计余额与月度窗口的持久差异继续开放。可信 Tags 仍按 §1.3 的已有合同解释，未登记新例外。Cookie 按用户决定保持过滤，本仓库 [#11](https://github.com/Linnanli/dasWork/issues/11) 继续跟踪上游，仍属未验收差异；本轮在 `2026-11-17 21:49:35 UTC` 只读核验，本仓库议题和上游议题仍为 Open，关联 [PR #51190](https://github.com/BerriAI/litellm/pull/51190) 也为 Open 且未合并，头提交仍为 `7d1ad1acc69c2ba9e38c04af96bd36eece28b379`。[议题观察](../../management/testing/results/litellm-parity-20261114/round-165/cookie-issue-observation.json)

同一正式镜像的真实 Java 撤销联验通过，两条热缓存入口均返回 400，零实际发送、零费用、零 token，归属和日报核对通过。Desktop 选中流停止后 `2579 ms` 释放预算预占，后台流完成，原线程续聊、冷重启原 Key 及零旧链路写入通过。六组广义拓扑、其他 Redis 故障、历史迁移和性能未在本轮新镜像上重跑，旧结果不算新镜像完整验收。空输入超时费用和首帧前 SSE 预占回收的待决定问题继续开放。[Java 联验](../../management/testing/results/litellm-parity-20261114/round-165/formal-final/java-native-priority-verified.json) · [Desktop 停止联验](../../management/testing/results/litellm-parity-20261114/round-165/formal-final/budget-product-verified.json)

检查器拒绝两侧同删请求、错重试次数、缺失成功费用、Cookie 泄出、缺少内容头、非有限响应耗时、缺失 SSE 终态，以及通用错误消息、错回退详情、错超时配置、错错误码、非有限错误耗时和消息携带凭据，共 13 个反例。两批配对的 12 个 PostgreSQL、Redis、代理容器按原 ID 确认删除。主仓 Git 索引保持不变。[反例](../../management/testing/results/litellm-parity-20261114/round-165/negatives/summary.json) · [本轮证据索引](../../management/testing/results/litellm-parity-20261114/round-165/evidence.json)

### 第 166 轮流内原生错误消息

2026-11-18，第 166 轮正式候选 `sha256:519eb1f1dd046167fa31dea22cc92e551ee3168b781affa4f698b45a522cd30c`，独立源码 `fe790e97459135bcd344e78194cd699baf5f62e9`，文件树 `5546a20be7731ad3a364e019d4331d085271bac5`，构建提交 `b45cf9691f8c3f82aedc63ef90710b6ebdc0c4f1`

复用原生 ResponsesStreamErrorState 生成错误码、事件序号和 response.failed，再在解析后的错误字段中按实际已发送请求的凭据值脱敏。未观察到可信上游请求的异常和已有私有认证分支继续保留原处理。未新增数据库状态、后台任务或跨层接口，费用仍由现有结算负责

固定参考与修复前正式镜像各采集 56 个样本，修复后的正式镜像与固定参考重新各采集 56 个样本。两条入口、两种响应 ID 配置中的 8 个完整错误对象差异从 8 降为 0。48 个非主动断连样本的候选账务及日报保持不变，8 个主动断连观察单列。本次默认 ID 配置的 `/responses abort-created` 仍为参考完整计费 `0.026`、候选部分计费 `0.021`，该历史时序差异继续未验收。两种配置合计 56 笔费用中实际观察到 55 笔金额、用量和归属匹配，不能以此替代断连分支验收。原始完整 SSE 帧保留，8 个目标样本仍有模型字段差异，不能据此报告完整 SSE 一致

修复前定向检查 4 失败、16 通过，修复后 20 通过。同一正式镜像另通过 6 项双部署流内错误反射凭据检查，未挂载生产源码。正式镜像 577 项真实 PostgreSQL/Redis 回归通过，静态检查企业包零类型错误，OSS 无新增诊断。10 个校验反例均拒绝。退出时另有 47 条 Redis getpid 清理诊断，原始日志保留，未宣称修复该问题

同一正式镜像的 Java 热缓存撤销后两入口均 400，零发送、零费用和零 token。Desktop 选中流停止后 2437 ms 释放预占，后台流继续，两条原线程可续聊，冷重启保留原 Key 且零旧账写入

严格比较仍退出 1，56 个样本存在至少一项未验收差异。32 个 SSE 样本中的公开模型别名和顶层 model 差异、16 个 JSON 响应的公开模型名差异、失败审计与诊断日报继续开放。Cookie 过滤仍按用户决定保留，仓库 Issue #11 继续观察上游 #51182 和未合并的 #51190。缓存隔离命名空间、空 input 超时费用、首帧前断连预占、迁移和其他历史缺证没有由本轮验收。六组拓扑、Redis 故障、迁移与性能未在该镜像重跑，第 7 节整体未验收

短入口夹具遗漏的第一次 12/10 个失败、格式检查退出 2、类型检查退出 2 及完整帧检查预期的修订观察均单独保留。独立确认 32 个原容器 ID 和 8 个原网络 ID 已移除，Hook ID 没有单独留存，原清理日志和网络移除证据保留。主索引哈希不变，未暂存文件仍为原有五项，未在主工作区提交或推送


[范围和原始输入](../../management/testing/results/litellm-parity-20261114/round-166/after/inputs.json) · [修复前配对](../../management/testing/results/litellm-parity-20261114/round-166/before/projection.json) · [正式完整帧与差异](../../management/testing/results/litellm-parity-20261114/round-166/after/projection.json) · [候选控制样本](../../management/testing/results/litellm-parity-20261114/round-166/candidate-controls.json) · [修复前回归](../../management/testing/results/litellm-parity-20261114/round-166/focused-before.log) · [修复后回归](../../management/testing/results/litellm-parity-20261114/round-166/focused-after.log) · [正式实库](../../management/testing/results/litellm-parity-20261114/round-166/formal-final/storage.log) · [Java 撤销](../../management/testing/results/litellm-parity-20261114/round-166/formal-final/java-native-priority-verified.json) · [Desktop 停止续聊](../../management/testing/results/litellm-parity-20261114/round-166/formal-final/budget-product-verified.json) · [上游观察](../../management/testing/results/litellm-parity-20261114/round-166/cookie-issue-observation.json) · [完整证据哈希](../../management/testing/results/litellm-parity-20261114/round-166/evidence.json)

### 第 167 轮公开模型名与完整响应

2026-11-18，第 167 轮正式候选 `sha256:07c53930304e42bb9f1e4cac647f9bee58814ab2fa72c0c3c3621606e6496a50`，独立源码 `d197d526cd36103bedd74d4e9f460a329001b498`，文件树 `8b0c0e6fbaac762b1e7569b044faf2cd835c2186`，构建提交 `d72ee4c4732a85c30da5e0a4bf5bfd4697840a32`

复用原生 JSON 模型名覆盖和 SSE 模型名复制规则。JSON 在测量供应商用量和执行响应钩子后，仅在公开副本改写模型字段。SSE 生成发给调用方的副本，沿用原生回退、Azure 路由、最快响应和直返模型名规则。结算复用原生已捕获用量及所选供应商价格快照，不依赖公开 model 字段，不修改供应商原对象。普通事件只序列化和校验一次，已有的回退终态合并用量分支仍重新生成终态。流内生成的失败事件继续从已发送事件记住公开模型名。每条流只保留原生回退模型及日志状态，没有新增数据库状态、后台任务或跨层接口，计费和缓存仍使用供应商对象

两条入口、两种响应 ID 配置分别重新采集修复前和修复后对照，每个阶段参考和候选各 56 个样本、56 次实际上游发送和 56 笔费用。SSE 模型字段差异从 32 降为 0，完整 SSE 帧差异从 32 降为 8，完整 JSON 正文差异从 16 降为 0。剩余 8 项均为 stream-eof、stream-cancelled 的错误消息：参考返回原生 APIConnectionError 说明，候选返回 provider_request_failed，明确保留为未验收差异。首次完整对照曾预期全部帧相同，实际失败记录及当时检查器单独归档；随后增加精确分类断言，验证八项消息及所有其他字段，未从完整比较中删除这些差异。只对明确不同的 response.id 和 response.created_at 使用占位符，模型字段、序号、用量、输出及错误对象均未归一化，原始正文保留。8 个原生流内错误对象继续匹配。48 个非主动断连样本的候选账务、日报、事件和日志回读保持不变，8 个主动断连观察单列

实际观察到 54/56 笔费用金额、用量和归属匹配。本次主动断连观察差异为 default `/v1/responses abort-created`，参考金额 0.026、输入/输出 20/3，候选金额 0.021、输入/输出 11/5、disabled `/v1/responses abort-created`，参考金额 0.026、输入/输出 20/3，候选金额 0.021、输入/输出 11/5。这些观察没有批准新的合同例外

初次定向检查修复前 47 失败、70 通过，修改后 3 失败、114 通过。其中三项为新增夹具错误，直返分支误触发价格变更，两项费用预期不符，同组部署回退也应保留实际模型名，一项模型预期不符。修正后只重跑该三项，修复前后均通过。其余 44 个模型名断言在旧镜像失败、局部修改后通过，未将初次失败结果覆盖成全量通过。第一次证据检查误把终态标志字典当作上游请求列表，另行归档并改为核对原始发送总数。第一次静态检查的两处类型诊断及冻结源码也单独保留。第一次正式镜像回归为 8 失败、571 通过，八个非流式形状断言仍预期供应商模型名，与参考不符。更新其模型字段预期后，八项在旧镜像失败、局部修改后通过，保留所有其他形状、账务及归属断言。同时消除了本轮初稿引入的每个 SSE 事件两次序列化，旧镜像、失败日志与源码均归档，最终重新冻结和构建

同一正式镜像 579 项真实 PostgreSQL/Redis 回归通过，企业包零类型错误，OSS 无新增诊断。11 个真实原始样本篡改反例均被拒绝，包括已知提前结束流差异的错误消息篡改，6 项双部署错误反射凭据检查通过且未挂载生产源码。退出另有 47 条 Redis getpid 清理诊断，保留日志，不宣称历史清理问题已修复

同一正式镜像的 Java 热缓存撤销后两入口均 400，零发送、零费用和零 token。Desktop 选中流停止后 2473 ms 释放预占，后台流继续，两条原线程可续聊，冷重启保留原 Key 且零旧账写入

严格比较仍退出 1，56 个样本存在至少一项未验收差异，当前字段分布为 `{'diagnosticDaily': 56, 'fees': 18, 'fullFrames': 8, 'byVisible': 1, 'daily': 2}`。上述 8 项提前结束流的错误消息、失败审计、诊断日报、缓存隔离命名空间、空 input 超时费用、首帧前断连预占和历史缺证继续开放。保留用户确认的 Team 热 Key 旧限额窗口。Cookie 过滤保持未验收，仓库 Issue #11 继续观察上游 #51182 和 #51190，本轮没有新建重复 issue 或发送评论。六组拓扑、Redis 故障、迁移与性能没有在本镜像重跑，第 7 节整体未验收

独立确认 32 个原代理、上游、PostgreSQL、Redis 容器 ID 和 8 个网络 ID 已移除。复用夹具没有单独保留 Hook ID，原清理日志和网络移除证据保留。此前第 165、166 轮共 899 个封存文件哈希不变。主 Git 索引哈希不变，未暂存文件仍为原有五项，没有在主工作区提交或推送

[同镜像证据](../../management/testing/results/litellm-parity-20261114/round-167/evidence.json) · [正式源码与镜像摘要](../../management/testing/results/litellm-parity-20261114/round-167/summary.json) · [修复前完整响应](../../management/testing/results/litellm-parity-20261114/round-167/before/projection.json) · [修复后完整响应](../../management/testing/results/litellm-parity-20261114/round-167/after/projection.json) · [候选自身账务和日报对照](../../management/testing/results/litellm-parity-20261114/round-167/candidate-controls.json) · [断连费用观察](../../management/testing/results/litellm-parity-20261114/round-167/financial-observations.json) · [篡改反例](../../management/testing/results/litellm-parity-20261114/round-167/negative-results.json) · [凭据反射检查](../../management/testing/results/litellm-parity-20261114/round-167/stream-fallback-privacy/run.log) · [Java 撤销配对](../../management/testing/results/litellm-parity-20261114/round-167/formal-final/java-native-priority-verified.json) · [Desktop 停止续聊](../../management/testing/results/litellm-parity-20261114/round-167/formal-final/budget-product-verified.json) · [资源清理](../../management/testing/results/litellm-parity-20261114/round-167/cleanup-verification.json)

### 第 168 轮提前结束流的原生错误说明

2026-11-18，第 168 轮正式候选 `sha256:e5f51ef4105b2fd7fe7d8b9818b12fe8624191fe1a33bc40ffd9e95bcd68ddd1`，独立源码 `b41d3167ae4d7e3aacfee08c94c59149899a14e7`，文件树 `100695cba0cc019f8d341df00065a73e1ba20d79`，构建提交 `43d070d459dbd8e7263cd4aabad83b3212e0cc34`

复用既有的已接收 Responses 流判断和中断分类。除显式上游错误事件外，已接受的流提前结束产生的原生 OpenAI 连接异常也进入现有错误格式化与脱敏链。仍核对当前流的 HTTP 响应身份，认证错误保持原有处理。没有按错误文本猜测来源，没有复制原生错误说明常量到生产代码，没有新增接口、持久状态或后台任务。原生错误结构和错误码由 ResponsesStreamErrorState 负责，当前请求及历史尝试的凭据与 API 地址继续在同一返回边界脱敏。计费、用量、价格快照和预占逻辑未改动

定向 58 项回归在第 167 轮镜像为 16 失败、42 通过，局部修改后 58 项通过。扩展既有测试的错误消息断言，覆盖两入口空流、created、item、part、工具条目、长输入和结构化输入 EOF，保留原有 SQL 费用、零费用输入计数、回收和脱敏断言。测试期望来自固定参考实测和已批准原生错误实现，未从候选输出反推

两条入口、两种响应 ID 配置分别重新采集前后对照，每个阶段参考和候选各 56 个样本、56 次实际上游发送和 56 笔费用。修复前精确复现 8 项 stream-eof、stream-cancelled 错误消息差异，修复后完整 SSE 帧差异为零。16 个完整 JSON 正文继续匹配，8 个显式流内错误及 8 个提前结束流的错误对象匹配。只对响应 ID 和创建时间使用占位符，模型、用量、序号、输出和错误消息均参与完整比较，原始正文保留。48 个非主动断连样本的候选账务、日报、事件与日志回读保持不变，8 个主动断连观察单列

本次 55/56 笔费用金额、用量和归属匹配。本次主动断连观察差异为 disabled `/responses abort-created`，参考金额 0.026、输入/输出 20/3，候选金额 0.021、输入/输出 11/5。这些观察没有批准新的合同例外

同一正式镜像 579 项真实 PostgreSQL/Redis 回归通过，企业包零类型错误，OSS 无新增诊断。11 个原始样本篡改反例被拒绝，6 项双部署错误反射凭据检查通过且未挂载生产源码。退出另有 47 条 Redis getpid 清理诊断，保留日志，不宣称历史清理问题已修复

同一正式镜像 Java 热缓存撤销后两入口均 400，零发送、零费用和零 token。Desktop 选中流停止后 3479 ms 释放预占，后台流继续，两条原线程可续聊，冷重启保留原 Key 且零旧账写入

严格比较仍退出 1，56 个样本存在未验收差异，字段分布为 `{'diagnosticDaily': 56, 'fees': 17, 'daily': 1}`。失败审计、诊断日报、缓存隔离命名空间、空 input 超时费用、首帧前断连预占和历史缺证继续开放。保留用户确认的 Team 热 Key 旧限额窗口。Cookie 过滤保持未验收，仓库 Issue #11 继续观察上游 #51182 和未合并 PR #51190，本轮仅只读复核。六组拓扑、Redis 故障、迁移与性能未在本镜像重跑，第 7 节整体未验收

32 个原代理、上游、PostgreSQL、Redis 容器 ID 和 8 个网络 ID 已独立确认移除。复用夹具没有单独保留 Hook ID，原清理日志和网络移除证据保留。第 165、166、167 轮共 1303 个封存文件哈希不变。主 Git 索引哈希不变，未暂存文件仍为原有五项，没有在主工作区提交或推送

[同镜像证据](../../management/testing/results/litellm-parity-20261114/round-168/evidence.json) · [正式源码与镜像摘要](../../management/testing/results/litellm-parity-20261114/round-168/summary.json) · [修复前完整响应](../../management/testing/results/litellm-parity-20261114/round-168/before/projection.json) · [修复后完整响应](../../management/testing/results/litellm-parity-20261114/round-168/after/projection.json) · [候选自身账务和日报对照](../../management/testing/results/litellm-parity-20261114/round-168/candidate-controls.json) · [断连费用观察](../../management/testing/results/litellm-parity-20261114/round-168/financial-observations.json) · [篡改反例](../../management/testing/results/litellm-parity-20261114/round-168/negative-results.json) · [凭据反射检查](../../management/testing/results/litellm-parity-20261114/round-168/stream-fallback-privacy/run.log) · [Java 撤销配对](../../management/testing/results/litellm-parity-20261114/round-168/formal-final/java-native-priority-verified.json) · [Desktop 停止续聊](../../management/testing/results/litellm-parity-20261114/round-168/formal-final/budget-product-verified.json) · [资源清理](../../management/testing/results/litellm-parity-20261114/round-168/cleanup-verification.json)

### 第 172 轮流内失败审计与缓存 TTL

2026-11-18。正式镜像 `sha256:3819f9b0ccca955de339d6efa0c6233b1e9ad48d765dc5f149bbb93ec7b6855d`，冻结源码 `d1d49f36ffe48a808d53292a0182573366efa9fc`，文件树 `5f5a0c21174c0b1b7877ac77a893351a3fad6907`，构建提交 `c6897fc04f0a90ab4c586f07f93495100f7116e9`。第 169 至 171 轮先复用已有镜像和只读源码挂载完成定向回归及拓扑排查。合并两项局部修复后，冻结源码、依赖锁、基础镜像摘要及平台，仅构建一次。两项修复沿用企业包原有失败审计、脱敏和原生缓存适配器。定向回归在修复前为 26 项失败、51 项通过，修复后为 77 项通过。[冻结源码](../../management/testing/results/litellm-parity-20261114/round-172/formal/revision-source.txt) · [开发审计对照](../../management/testing/results/litellm-parity-20261114/round-169/development/report.md) · [开发 TTL 对照](../../management/testing/results/litellm-parity-20261114/round-170/cache-ttl/report.md)

同一正式镜像共 585 项实库回归和 6 项流式凭据脱敏检查通过。首次离线审计因独立构建 clone 缺少审计脚本失败，随后用仓库跟踪的脚本对同一镜像复跑，12 层及运行时依赖检查通过。56 个终态配对的完整 JSON、SSE 帧及逐笔金额和用量匹配，16 笔失败行类别和诊断标签以及其中 8 笔异常码匹配。11 个工件篡改反例被拒绝。两入口共 48 组 TTL 配对完成，48 次热命中零实际发送及费用，另 24 次键确实过期后重发，两侧费用一致。[同镜像报告](../../management/testing/results/litellm-parity-20261114/round-172/report.md) · [终态严格比较](../../management/testing/results/litellm-parity-20261114/round-172/after/projection.json) · [TTL 配对](../../management/testing/results/litellm-parity-20261114/round-172/formal/cache-ttl/verified.json)

真实 Java 撤权后两条入口均返回 400，零实际发送、零费用及零 token。Desktop 停止所选流后 2921 毫秒释放预占，后台流继续，两条原线程可续聊，冷重启保留原 Key 且无旧链路写入。[Java 撤权](../../management/testing/results/litellm-parity-20261114/round-172/formal/java-native-priority-verified.json) · [Desktop 停止续聊](../../management/testing/results/litellm-parity-20261114/round-172/formal/verify-desktop.log)

六组拓扑完成 120 个配对，每侧 200 笔费用。实际发送、HTTP、SSE、用量、逐笔费用和可信日报匹配。严格比较仍有 19 处 Key 消费响应头、8 处供应商 Cookie 响应头和六组持久预算窗口差异。终态组独立严检的 56 个样本均留有诊断日报差异。第 158 轮空输入超时费用、第 162 轮固定 12 秒首帧前断连预占、其余待核对分支及生产原地替换证据仍开放。继续保留用户已确认的 Team 热 Key 旧限额窗口及 Cookie 过滤。[六组拓扑](../../management/testing/results/litellm-parity-20261114/round-172/formal/topologies/broad-comparison.json) · [此前计划快照](../../management/testing/results/litellm-parity-20261114/round-172/plan-before-round-172.md)

同一镜像四组 Redis 故障中，无显式限额、仅 Key 限流和请求期间恢复连接三组匹配。仅启用预算且在断线请求返回后才重连时，两侧先返回 503 且零发送。重连后候选独立 Key 返回 200 并结算 0.026，参考仍返回 503，此项仍开放。跨版本 AOF 演练恢复 1029 条队列记录，坏记录阻断后续请求，清理后结清 1028 条有效记录且重复回放未重复记账。七服务隔离部署、网关 TLS、预算 schema 和 Hook 检查通过。[Redis 故障对照](../../management/testing/results/litellm-parity-20261114/round-172/formal/redis-verification-retry/verification.log) · [积压恢复](../../management/testing/results/litellm-parity-20261114/round-172/formal/verify-backlog.log) · [部署冒烟](../../management/testing/results/litellm-parity-20261114/round-172/formal/deployment/smoke.log)

独占运行的单模型、多模型和混合负载均达到现有性能门槛，每组两侧各有 448 笔实际结算。[单模型](../../management/testing/results/litellm-parity-20261114/round-172/performance/single.json) · [多模型](../../management/testing/results/litellm-parity-20261114/round-172/performance/multimodel.json) · [混合负载](../../management/testing/results/litellm-parity-20261114/round-172/performance/mixed.json)

默认 Key 缓存到期前六次消费头匹配，到期后分批入账组仍差一个浮点步长，逐笔账务和日报匹配。组织、User、Tag 月度预算的 18 个样本匹配准入、12 次实际发送及 0.312 总费用，稳定公开读值匹配，组织和 User 的首次回读仍有批写时差。[Key 消费头](../../management/testing/results/litellm-parity-20261114/round-172/key-spend-default/verified-observations.json) · [月度预算](../../management/testing/results/litellm-parity-20261114/round-172/monthly-readback/verification.log)

同镜像六项产品联验全部通过。另覆盖真实 Java 重试等待与计数凭据等待期间撤权、在途调岗、普通聊天与登出、命令批准拒绝和 CSV 边界。五个推理请求和九次发送的费用日志配对中，34 种查询的 64 条结果诊断标签匹配。完整查询的严格比较有 7 种完全匹配，仍有日志字段、错误消息筛选及两种鉴权错误体差异。会话 Key 与未认证请求均无费用行。[六项产品证据](../../management/testing/results/litellm-parity-20261114/round-172/formal/verify-products.log) · [费用日志严格比较](../../management/testing/results/litellm-parity-20261114/round-172/log-diagnostics/strict.json)

### 第 173 轮费用日志字段与错误消息筛选

2026-11-18。按 §5.5 复用第 172 轮镜像，通过只读挂载验证源码，新增构建 0 次。两条 Responses 入口的费用行补齐原生空 `end_user` 和服务端生成的日志 `session_id`。带与不带 Desktop 关联值的探针均生成独立日志 ID。上游 HTTP 400 的字符串输入场景复用现有凭据脱敏和原生费用日志清理，恢复错误消息筛选。

参考、修复前候选及只读挂载候选各覆盖 9 个请求、13 次真实发送至模拟供应商、9 笔费用。总费用均为 `0.442`，费用行中的可信归属一致。34 种查询在归一化随机 ID 后由 7 种匹配提高到 32 种，错误消息筛选由 0 行恢复到与原版相同的 1 行。未认证和会话 Key 的查询分别返回 401、403，均无费用数据。两种错误体、原始错误的其余诊断字段及原版诊断 Tag 日报差异仍开放。[开发验证报告](../../management/testing/results/litellm-parity-20261114/round-173/report.md) · [严格查询对照](../../management/testing/results/litellm-parity-20261114/round-173/comparison.json)

测试临时表同步生产已有列后，585 项 PostgreSQL／Redis 回归通过。最终测试文件的 46 项定向检查及静态验证通过。修复已具备合批条件，待冻结后在同一正式候选镜像复验，第 7 节整体未验收。[实库回归](../../management/testing/results/litellm-parity-20261114/round-173/storage-v2.log) · [定向回归](../../management/testing/results/litellm-parity-20261114/round-173/storage-final.log)

### 第 174 轮费用查询 Bearer 鉴权

2026-11-18。按 §5.5 复用第 172 轮镜像，以只读挂载合并验证第 173、174 轮改动，新增镜像 0 个。费用查询复用原生只读凭据查询和鉴权错误格式，匹配缺少鉴权、未知或撤销、禁用、过期的 401，以及有效会话 Key 的 403。记录中即使显式授予费用路由，非 Master Key 也返回 403。查询凭据只用于生成拒绝响应，费用数据仍由 Master 校验保护。[开发报告](../../management/testing/results/litellm-parity-20261114/round-174/report.md)

34 种既有查询的对照字段全部匹配。另测 13 种鉴权控制，10 种匹配，所有非 Master 请求均无费用数据。错误鉴权 scheme 的 401 响应体、单独使用备用 `x-api-key` 的状态码、Master 同时携带备用鉴权头时的状态码仍有差异。每侧各有 9 个合成推理请求、13 次模拟供应商实际发送及 9 笔共 `0.442` 的费用。原始错误其余诊断字段及诊断 Tag 日报差异继续开放。[查询和鉴权对照](../../management/testing/results/litellm-parity-20261114/round-174/comparison.json)

新增回归在原镜像复现失败，合并挂载后 586 项 PostgreSQL／Redis 回归全部通过。两轮修复具备合批条件，正式验收继续按 §7 使用同一冻结候选。最近正式候选仍为第 172 轮镜像。[修复前回归](../../management/testing/results/litellm-parity-20261114/round-174/storage-before.log) · [修复后回归](../../management/testing/results/litellm-parity-20261114/round-174/storage-after.log) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-174/evidence.sha256)

### 第 175 轮预算请求返回后的 Redis 熔断窗口

2026-11-18。两侧复用原镜像，在独立 PostgreSQL／Redis 环境扩展恢复探针。断线且启用预算时，双方均返回 503、零实际发送。等断线请求返回再重连，参考记录 60 秒熔断，重连后约 0.13 秒和 10 秒仍为 503。候选在这两个时点均为 200，各发送一次并结算 `0.026`。约 65 秒时两侧均成功。所有 503 对应的费用及 token 均为零。故障路径计入熔断的协调操作继续核对，本轮复用镜像且未调整阈值。[复现报告](../../management/testing/results/litellm-parity-20261114/round-175/redis-recovery-window/report.md) · [HTTP、发送与费用对照](../../management/testing/results/litellm-parity-20261114/round-175/redis-recovery-window/verified-observations.json)

### 第 176 轮按新流程冻结费用日志批次

2026-11-18。合批第 173、174 轮费用日志修复。首次严格检查发现 `create_app` 复杂度超限。抽取管理路由鉴权判断后，只读挂载的三项定向实库回归耗时 28.61 秒，冻结源码 `63f494dfbea20e0304bd9e78aa35401a1ccf066a` 的完整静态检查通过。构建脚本、依赖锁、基础镜像摘要和平台沿用第 172 轮。首轮构建在 Prisma CLI 安装时连接被重置，第二次构建复用同一冻结输入。[执行记录](../../management/testing/results/litellm-parity-20261114/round-176/report.md) · [冻结身份](../../management/testing/results/litellm-parity-20261114/round-176/formal/revision-source.txt)

实库、镜像审计、两侧费用采集、离线比较和真实 Java 撤权可单独运行和补跑。工件核验已重算既有费用和 Java 封存结果，并拒绝镜像 ID 不符的输入。用只读挂载重新采集双侧费用日志，34 种查询的对照字段匹配，每侧 9 笔共 `0.442`，三种异常鉴权头和诊断日报差异仍在。[开发对照](../../management/testing/results/litellm-parity-20261114/round-176/development-http.Mwbkkk/comparison-replay.json)

使用已封存的 JAR 和前端产物恢复了两个缺失的产品夹具，镜像内文件通过摘要校验。第一次正式验收队列等待已到期，恢复后的夹具可在候选镜像产出后独立启动。费用配对含过期和撤销状态，正式候选将重新采集双侧结果。第 175 轮的 Redis 恢复窗口仍是独立待核对项。[产品夹具校验](../../management/testing/results/litellm-parity-20261114/round-176/formal/recovered-product/packaged-artifacts-check.log) · [独立运行器](../../management/testing/results/litellm-parity-20261114/round-176/formal/run-job-restored-fixture.sh)

### 第 177 轮 Redis 重连与预算预占

2026-11-18。复用第 172 轮正式候选 `3819f9b0` 和固定参考，两侧各用独立 PostgreSQL、Redis 和模拟供应商。两条 Responses 入口连续六次断线预算请求均返回 503、零实际发送。两侧均在五次硬连接失败后开启 60 秒熔断，重连后约 0.1 秒和 10 秒仍为 503，约 65 秒恢复。每侧两次发送、两笔费用共 `0.052`，八笔 503 均为零费用、零 token。[六次断线请求对照](../../management/testing/results/litellm-parity-20261114/round-177/redis-outage-request-count/verified-observations.json)

固定参考的单次断线请求对照仅切换预算预占。两组均记录 60 秒熔断。启用预占时，断线及重连后头两次探针均为 503、零发送，含控制共两笔费用 `0.052`。关闭预占时五条请求均成功，共五笔费用 `0.130`。此结果限定参考侧受预占配置影响的准入分支。第 175 轮候选在重连后提前放行的差异继续开放，待核对两侧计入熔断的 Redis 操作。第 7 节整体尚未验收。[预占开关对照](../../management/testing/results/litellm-parity-20261114/round-177/redis-reservation-switch/verified-observations.json) · [本轮报告](../../management/testing/results/litellm-parity-20261114/round-177/report.md) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-177/evidence.sha256)

### 第 178 轮 Redis 空闲断线对照

2026-11-18。固定参考镜像与启用预占的配置，将断线推理请求替换为 12 秒空闲等待。重连后的约 0.1、10 及 65 秒三次请求均返回 200，参考日志的熔断开启事件为零。含断线前控制，共四次发送、四笔费用 `0.104`。第 177 轮的单次断线请求控制仍为五次硬连接失败和 60 秒熔断，后续聚焦该请求触发的 Redis 路径。第 176 轮正式候选在构建队列中，Java 撤权、费用配对及实库回归仍待该镜像。[对照报告](../../management/testing/results/litellm-parity-20261114/round-178/report.md) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-178/evidence.sha256)

### 第 179 轮 Redis 暂停至请求超时

2026-11-18。两侧复用既有镜像，保持 Redis 的 TCP 可达并暂停进程，等一次预算请求返回后恢复。候选与参考分别在约 5.5、15.1 秒返回 503，零发送。参考累计五次读取超时、零硬连接失败，开启 60 秒熔断。恢复后约 0.1 秒及 10 秒参考仍为 503，候选两次均为 200。约 65 秒两侧均通过。每侧五条费用行，所有 503 均为零费用和零 token。候选四次发送共 `0.104`，参考两次共 `0.052`。恢复窗口差异同时适用于所测读取超时与硬连接失败，继续追踪两类真实 Redis 操作。第 7 节整体尚未验收。[第 179 轮报告](../../management/testing/results/litellm-parity-20261114/round-179/report.md) · [逐笔证据](../../management/testing/results/litellm-parity-20261114/round-179/redis-held-pause/retry-with-docker-path/verified-observations.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-179/evidence.sha256)

### 第 180 轮断线请求的 Redis 原生指标

2026-11-18。固定参考启用原生 Prometheus 服务指标并复现第 177 轮单次断线预算请求。故障请求返回时，缓存读取记录五次连接失败和两次超时，批量请求记录一次连接失败、一次超时和两次熔断跳过。首次开启日志仍为七次连续失败、五次硬连接失败和 60 秒。重连后头两次 503、约 65 秒恢复、两次实际发送、两笔费用 `0.052` 均与参考控制一致。后续核对读取对象及其实际准入作用，以复用可用的原生缓存路径。第 176 轮正式验收和第 7 节其余门禁仍待完成。[指标及限制](../../management/testing/results/litellm-parity-20261114/round-180/report.md) · [原生指标](../../management/testing/results/litellm-parity-20261114/round-180/redis-reference-metrics/verified-observations.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-180/evidence.sha256)

### 第 181 轮 PostgreSQL 暂停、恢复和就绪探针

2026-11-18。复用第 172 轮候选与固定参考，真实 PostgreSQL 暂停期间两条推理入口均 503、零发送。恢复后的第一组请求候选放行两次，参考两次 503，到约 20 秒均放行。已核对候选五笔费用共 `0.130`、参考三笔共 `0.078`。参考另有四笔零费用和零用量的拒绝审计，候选没有对应行。单独配对确认公开探针短窗口 200、约 17 秒 503，恢复后的初次状态与鉴权详情仍有差异。未知提交结果及第 176 轮同镜像正式验收仍开放。[报告](../../management/testing/results/litellm-parity-20261114/round-181/report.md) · [机器校验](../../management/testing/results/litellm-parity-20261114/round-181/verified-observations.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-181/evidence.sha256)

### 第 182 轮鉴权就绪诊断

2026-11-18。开发源码新增就绪详情的管理白名单路由，复用严格 Bearer Master、只读 Key 错误转换和原生诊断处理器。修复前针对缺凭据的回归以 404 失败，修复后两项定向回归及完整静态检查通过。只读挂载配对的 11 项投影有 8 项匹配，保留两项 AUTH-02 认证头差异及一项恢复状态差异。刚解除暂停时两侧均返回 503，候选为 `db=disconnected`，参考为 `db=stalled`。已导入工作区，待合批后在同一正式镜像复验。[修复报告](../../management/testing/results/litellm-parity-20261114/round-182/report.md) · [配对投影](../../management/testing/results/litellm-parity-20261114/round-182/verified-observations.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-182/evidence.sha256)

### 第 183 轮 PostgreSQL 准入故障审计

2026-11-18。复用现有候选镜像做只读源码挂载。暂停真实 PostgreSQL 后，两条入口均返回原生 `no_db_connection` 503、零发送。Redis 暂存两笔零费用和零用量审计，恢复后队列归零，数据库中每笔各一条日志及回执。参考热 Key 有缓存归属，候选两条只记录指纹。首次恢复时仍是候选 200、参考 503。定向回归修复前两项失败，修复后相关 7 项及完整静态检查通过。已导入工作区，修复待合批正式验收。[报告](../../management/testing/results/litellm-parity-20261114/round-183/report.md) · [配对校验](../../management/testing/results/litellm-parity-20261114/round-183/verified-observations.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-183/evidence.sha256)

### 第 184 轮 PostgreSQL 等时暂停与恢复

2026-11-18。固定参考和只读挂载候选各暂停真实 PostgreSQL 约 45 秒。解除暂停后的独立 SQL 均在约 7 毫秒完成，两侧首组网关请求均为原生 503、零发送，日志均记录 Prisma 重连失败。候选约 +8 秒的采样两条入口均为 200，参考在约 +10.5 秒的采样两条入口均为 200。串行采样使各请求实际时间点与总数不同，逐笔核对每次 503 都有一条零费用记录，每次成功发送收费 0.026。未固定停库时长的参考诊断约 +20 秒恢复，两次采样均保留。恢复时序、热 Key 审计归属及同镜像正式验收仍开放。[报告](../../management/testing/results/litellm-parity-20261114/round-184/report.md) · [配对校验](../../management/testing/results/litellm-parity-20261114/round-184/verified-observations.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-184/evidence.sha256)

### 第 185 轮 PostgreSQL 准入拒绝的用量对象

2026-11-18。固定参考的五笔 PostgreSQL 准入拒绝审计均为 `usage_object={}`，独立金额和 token 列均为零。候选开发源码的两条 Responses 入口在真库暂停时返回原生 503、零发送，两笔待写经 Redis 回放后逐笔保留同一空对象和唯一回执。修复前两项失败，修复后相关 7 项与完整静态检查通过。已导入工作区，诊断类型、热 Key 归属、恢复时序及同镜像正式验收仍开放。[报告](../../management/testing/results/litellm-parity-20261114/round-185/report.md) · [配对校验](../../management/testing/results/litellm-parity-20261114/round-185/verified-observations.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-185/evidence.sha256)

### 第 186 轮已撤销 Key 的停库审计

2026-11-18。先预热两枚 Key，再撤销其中一枚，独立 SQL 确认其 Key 行删除。PostgreSQL 暂停后两侧三个样本均零发送。参考的热 Key 零费用行保留组织、员工、Team 和 Key 别名，撤销 Key 与冷 Key 仅保留指纹。候选在 +75 秒仍 503，日志有 11 条 Redis 耐久确认，结束时 PostgreSQL 中仍只有停库前两条付费行。两侧保持暂停直至各自探针结束，持续时间有别。后续用独立 SQL、待写记录及定向重启核对恢复链路。[报告](../../management/testing/results/litellm-parity-20261114/round-186/report.md) · [配对校验](../../management/testing/results/litellm-parity-20261114/round-186/verified-observations.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-186/evidence.sha256)

### 第 187 轮隔离重启与账务积压回放

2026-11-18。复用第 185 轮开发源码和三种合成 Key 的候选夹具。PostgreSQL 恢复后独立 SQL 成功，候选两条推理入口到 75 秒仍为 503。日志定位结算重放任务因 Prisma 的 `RemoteProtocolError` 退出。只重启隔离候选网关，原 PostgreSQL 和 Redis 保留，11 笔待写全部排空，每笔各一条零费用日志和结算回执。[报告](../../management/testing/results/litellm-parity-20261114/round-187/report.md) · [逐笔校验](../../management/testing/results/litellm-parity-20261114/round-187/verified-observations.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-187/evidence.sha256)

### 第 188 轮 Prisma 断开后的结算自动回放

2026-11-18。开发源码将 `RemoteProtocolError` 纳入已有结算暂存、回放和去重流程。真实 PostgreSQL、Redis 的定向回归修复前两项失败，修复后两项及已有提交回执丢失回归通过，完整静态检查通过。只读挂载真实停库测试再次捕获同类异常，无需重启网关。三笔停库审计各有一条费用行和回执，待写归零。恢复首组和约 20 秒采样的两入口均为 200，末次就绪采样仍为 503。已导入工作区，热 Key 归属和正式验收仍开放。[报告](../../management/testing/results/litellm-parity-20261114/round-188/report.md) · [逐笔校验](../../management/testing/results/litellm-parity-20261114/round-188/verified-observations.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-188/evidence.sha256)

### 第 189 轮停库审计的热 Key 归属

2026-11-18。企业账本从已验证的 PostgreSQL 准入结果短期保留审计归属。原生 Key 撤销及企业 Key 改绑清除对应的快照，撤销与准入读取交错的回归验证旧归属不会被写回。复用镜像只读挂载，两条入口的六次停库请求均为 503、零发送。有效热 Key 保留组织、员工、Team 和 Key 别名，冷 Key 与撤销 Key 只保留指纹，与第 186 轮固定参考的归属相同。十笔故障审计在网关无需重启的情况下逐笔入库，末次约 45 秒采样的两入口和就绪探针均恢复 200。修复前两项热 Key 回归失败，修复后 12 项定向检查和完整静态检查通过。已导入工作区，异常分类、等条件恢复时序及同镜像正式验收仍开放。[报告](../../management/testing/results/litellm-parity-20261114/round-189/report.md) · [逐笔校验](../../management/testing/results/litellm-parity-20261114/round-189/verified-observations.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-189/evidence.sha256)

### 第 190 轮 PostgreSQL 等时恢复与就绪采样

2026-11-18。参考与开发候选分别暂停真实 PostgreSQL 45.121 秒、45.117 秒，Redis 保持可用。解除暂停后按 0、5、12、20、35、50、65 秒并行采样。两侧首组独立 SQL 成功，两条推理入口均 503 且零发送。候选在首组就绪 200，5 秒采样两入口恢复。参考 12 秒采样冷 Key 及两种就绪恢复，20 秒采样热 Key 恢复。两侧拒绝均写入零费用、零用量审计，热 Key 归属一致。候选四笔各有一条回执，Redis 待写归零。异常分类有差异。复用既有镜像和只读源码，正式验收与参考原生未知提交结果仍开放。[报告](../../management/testing/results/litellm-parity-20261114/round-190/report.md) · [逐项校验](../../management/testing/results/litellm-parity-20261114/round-190/verified-observations.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-190/evidence.sha256)

### 第 191 轮 PostgreSQL 写入断连与未知提交结果

2026-11-18。独立 PostgreSQL 连接核对实际提交。中转在第一种故障中扣住提交回执，独立查询已见该笔费用。第二种故障拦截费用写入，独立查询未见该笔。固定参考两种故障均 200、各记一次。候选两条入口各一笔 500，提交前断连的费用未写入。对 Prisma P1017 的空错误元数据做隔离归一化后，候选两种故障均 200，四个请求各一次上游发送、四笔费用合计 0.104，四条结算回执，Redis 待写归零。尚需接入正常启动路径并在同一正式镜像复验。[报告](../../management/testing/results/litellm-parity-20261114/round-191/report.md) · [逐项校验](../../management/testing/results/litellm-parity-20261114/round-191/verified-observations.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-191/evidence.sha256)

### 第 192 轮 PostgreSQL 断连处理接入正常启动

2026-11-18。启动时安装 Prisma P1017 空元数据兼容处理，继续使用 Prisma 原错误解析器。网关正常入口读取只读源码后，两种真实连接断点均从 500 恢复为 200。已提交一笔保留，写入前断开一笔在 2 秒采样时已补记。四次上游发送、四笔费用共 0.104、四条回执。Key 累计、预算窗口及可信 Tag 日报均与四笔费用相符，Redis 待写归零。15 项定向测试及完整静态检查通过。修复已导入工作区，正式验收仍开放。[报告](../../management/testing/results/litellm-parity-20261114/round-192/report.md) · [逐项校验](../../management/testing/results/litellm-parity-20261114/round-192/verified-observations.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-192/evidence.sha256)

### 第 193 轮 Prisma 依赖传输与禁网生成

2026-11-18。宿主完整下载 Python Prisma 0.11.0 所用的 CLI 5.4.2、迁移用的 CLI 6.19.0，以及历史传输对照 5.17.0，三份包的 SHA-512 在宿主和容器内均匹配 npm 发布记录。容器直连和内建代理在 50 秒内均未取完 6.19.0，使用同版 Node 和 npm 经内建代理的实际安装以连接重置退出。复用第 172 轮镜像中锁文件匹配的工具，提取并校验归档后在禁网容器重现客户端生成及 97,053 字节迁移 SQL，SQL 摘要与原文件一致。本轮完成依赖预检，第 176 轮正式构建仍在 Prisma 步骤且未导出镜像。费用日志、存储回归和真实 Java 撤权仍待同镜像运行。[报告](../../management/testing/results/litellm-parity-20261114/round-193/report.md) · [禁网归档复验](../../management/testing/results/litellm-parity-20261114/round-193/prisma-preflight-portable.log) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-193/evidence.sha256)

### 第 194 轮离线 Prisma 与正式候选

2026-11-18。第 176 轮在 Prisma 阶段停留超过六小时，未发现匹配镜像。保存记录后停止匹配客户端并确认退出。第 194 轮合并费用日志及已验证的诊断、账务恢复修复，通过禁网 Prisma 步骤构建正式候选 `4668691e`。冻结树、构建配方、Prisma 归档及镜像内六个本批运行文件已核对。镜像内 97,053 字节的迁移 SQL 与第 193 轮预检摘要一致。第 7 节整体验收仍开放。[执行记录](../../management/testing/results/litellm-parity-20261114/round-194/report.md) · [镜像身份复验](../../management/testing/results/litellm-parity-20261114/round-194/formal/verify-image-inputs.log)

同候选完成真实 Java 撤销前后对照。原生 Key 仍有效且两条缓存 TTL 均超过 280 秒时，`/responses` JSON 与 `/v1/responses` SSE 均返回 400，零发送、零费用、零 token。修复前两入口均返回 200，各保留 15 token 的成功记录。候选两笔拒绝的账务归属及日报增量已独立核对。Desktop 登出及恢复后清理旧 Key 通过。[逐项结果](../../management/testing/results/litellm-parity-20261114/round-194/formal/jobs/java-revocation.YyI93z/java-native-priority-verified.json) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-194/formal/jobs/java-revocation.YyI93z/observations.sha256)

同候选的全 12 层镜像审计通过，599 项真实 PostgreSQL／Redis 回归通过。日志保留 147 条测试警告和 46 条已知的 Redis `getpid` 退出清理诊断。[镜像审计](../../management/testing/results/litellm-parity-20261114/round-194/formal/jobs/image-audit.b09iKp/audit.json) · [实库日志](../../management/testing/results/litellm-parity-20261114/round-194/formal/jobs/storage.v1V3Ix/run.log)

`REP-05` 正式复验中，34 种费用查询的对照字段匹配。两侧各有 9 个请求、13 次上游发送和 9 笔共 `0.442` 的费用，逐笔归属一致。13 种鉴权控制中 10 种匹配，候选的非 Master 控制均无费用数据。错误 scheme 正文及两种备用头组合仍有差异。参考日报另有两个 User-Agent 诊断 Tag，§1.3 可信 Tag 合同继续适用。[双侧配对](../../management/testing/results/litellm-parity-20261114/round-194/formal/jobs/spend-compare.lNXVLl/comparison.json)

`LED-08` 同候选复验 PostgreSQL 写入前断连和提交后回执丢失。两侧四个请求均返回 200，各实际发送一次。每侧四笔费用共 `0.104`，候选四条回执，Redis 待写归零。第 190 轮停库后恢复的时序及异常分类差异仍开放。[断连配对](../../management/testing/results/litellm-parity-20261114/round-194/formal/jobs/postgres-commit-ack.6PNJ1g/comparison.json)

同候选复验 Redis 硬断连与 TCP 保持可达的持续暂停。每组的故障预算请求均为 503。Redis 恢复后约 0.1 秒和 10 秒，候选均为 200，参考仍为 503，约 65 秒两侧均成功。每组候选发送四次并结算 `0.104`，参考发送两次并结算 `0.052`。所有 503 均为零发送、零费用、零 token。参考两类故障均开启 60 秒熔断，候选日志均无开启记录。指标配对遇到候选管理白名单对 `/metrics/` 返回 404，参考侧独立采集完成。[硬断连配对](../../management/testing/results/litellm-parity-20261114/round-194/formal/jobs/redis-recovery-window.DD3FZm/comparison.json) · [持续暂停配对](../../management/testing/results/litellm-parity-20261114/round-194/formal/jobs/redis-held-pause.HKYBfB/comparison.json) · [参考指标及候选状态](../../management/testing/results/litellm-parity-20261114/round-194/formal/jobs/redis-metrics.owKROH/reference-verified.json)

四组 Redis 控制已复跑。无显式限额、仅限流及返回前重连三组匹配，双侧费用依次为 `0.078`、`0.052`、`0.078`。仅预算且在返回后重连仍有额外放行，候选 `0.052`、参考 `0.026`。首次汇总因退出码保存位置与旧校验脚本约定不同而失败；逐项核对并复制原退出码后，原校验脚本成功输出四组结果。[控制组明细](../../management/testing/results/litellm-parity-20261114/round-194/formal/verify-redis-controls-collected.log)

`LED-08` 同候选另复跑两侧 PostgreSQL 暂停约 45.14 秒。两侧内部和公开就绪均在恢复后第 12 秒采样返回 200；参考热、冷 Key 同时恢复，候选两类 Key 在第 20 秒采样恢复。候选八次拒绝、参考六次拒绝均零发送、零费用、零 token，失败用量对象为空。候选保留八条回执并排空 Redis。候选四次冷拒绝只保留 Key 指纹；参考三次冷拒绝中一次还写入正确归属，旧校验因此退出。保留原输出，重算后准入时序、异常分类和一次冷 Key 完整审计归属仍有差异。第 190 轮的恢复先后不同。[实测对照](../../management/testing/results/litellm-parity-20261114/round-194/formal/postgres-timed-recovery/comparison-observed.json) · [原校验](../../management/testing/results/litellm-parity-20261114/round-194/formal/postgres-timed-recovery/verification.log)

六组路由拓扑复验 120 个样本。实际发送、HTTP 状态、SSE 终态、每侧 200 笔费用及可信日报匹配。严格对照仍有 19 处 Key 消费头和 8 处保留过滤的 Cookie 头差异，六组预算窗口的持久化结构也不同。两套固定参考归档之间有 10 处 Key 消费头差异。流式隐私的 6 项定向实库检查通过。[拓扑严格对照](../../management/testing/results/litellm-parity-20261114/round-194/formal/topologies/broad-comparison.json) · [流式隐私复验](../../management/testing/results/litellm-parity-20261114/round-194/formal/stream-privacy.log)

流终态与缓存 TTL 的首次运行缺少旧模拟供应商镜像。保留首次退出，使用固定的第 172 轮镜像执行原模拟脚本后补跑通过。112 个流终态观测的完整 SSE 帧及 JSON 正文匹配，16 处异常类别、8 处错误码、16 处诊断 Tags 通过差异复验。严格对照仍有 56 个样本含差异，保留 8 份断连计时与费用观测。顶层 TTL 在显式配置和无默认配置各复验 24 组，两种配置各有 24 次命中。Desktop 停止、原线程续聊和冷启动恢复通过，选中流在 2,338 毫秒释放预占。[终态对照](../../management/testing/results/litellm-parity-20261114/round-194/formal/terminal-recovered-projection.log) · [失败审计及断连](../../management/testing/results/litellm-parity-20261114/round-194/formal/terminal-recovered-audit.log) · [TTL 对照](../../management/testing/results/litellm-parity-20261114/round-194/formal/cache-ttl/verified.json) · [Desktop 联验](../../management/testing/results/litellm-parity-20261114/round-194/formal/product-BUDGET_CANCELLATION/output/e2e-desktop-native-session-be1d8-round-stream-stays-reserved-chromium/native-session-chain-proof.json) · [试验夹具身份](../../management/testing/results/litellm-parity-20261114/round-194/formal/replay-scripts/mock-image-recovery.txt)

同一正式镜像复跑月度预算，两侧各 18 个调用、12 次发送及 12 笔正费用共 `0.312`。两侧六次预算拒绝均为 422、零发送及零费用。组织和 User 最终消费、可信 Tag 日报及重置时间匹配，八次首次读回仍分别读到含当前费用和少一笔的状态。参考的持久预算窗口是零行，候选为 30 行。默认 Key 消费 TTL 内六个观测逐字相同，到期后分批入账的 SSE 消费头仍是参考 `0.049999999999999996`、候选 `0.05`，与各自数据库浮点值一致。[月度回读](../../management/testing/results/litellm-parity-20261114/round-194/monthly-readback/verification.log) · [Key 消费头](../../management/testing/results/litellm-parity-20261114/round-194/key-spend-default/verified-observations.json)

六项同镜像产品联验和各自证据摘要核对通过。真实 Java 在重试等待及计数凭据等待期间撤权，阻止后续上游发送。调岗前后已发和新发请求按各自归属记账，撤销历史权限后管理界面隐藏两条历史。Desktop 普通对话、原线程续聊及命令批准和拒绝通过。CSV 空结果和一万行逐字节相同，行数及体积超限均为 413，导出期间撤权与范围变化分别为 401、409。[六项联验](../../management/testing/results/litellm-parity-20261114/round-194/formal/verify-products.log) · [摘要](../../management/testing/results/litellm-parity-20261114/round-194/formal/readback-and-product.sha256)

同镜像空库 `up`、`smoke` 和清理均通过，覆盖七个服务、管理入口、网关 TLS、就绪、预算 schema 和 Hook 单向 HTTPS 拒绝。生产存量原地迁移依旧缺少独立历史费用证据。[空库部署](../../management/testing/results/litellm-parity-20261114/round-194/formal/deployment/smoke.log) · [部署与故障证据摘要](../../management/testing/results/litellm-parity-20261114/round-194/formal/recovery-redis-deployment.sha256)

单模型、多模型和 JSON／SSE 混合负载通过并发 2、4、8 的 p95、吞吐量、SQL、连接数及排空门槛。六次启动前均无其他运行容器。每组每侧各发送并入账 448 次，混合负载每侧另核对 224 条 SSE。候选三个负载的 SQL 语句数为 654、626、573，参考为 914、701、1,006。候选排空为 0.579、0.489、0.680 秒，参考为 0.679、1.188、2.314 秒。[单模型](../../management/testing/results/litellm-parity-20261114/round-194/performance/single.json) · [多模型](../../management/testing/results/litellm-parity-20261114/round-194/performance/multimodel.json) · [混合](../../management/testing/results/litellm-parity-20261114/round-194/performance/mixed.json) · [原始观测摘要](../../management/testing/results/litellm-parity-20261114/round-194/performance/verified-observations.sha256)

跨版本合成积压演练通过。原第 147 轮写入镜像不可用，从已批准冻结源码及经核对的 Prisma 输入重建写入夹具 `a902473a`，校验镜像内 5 个运行文件，其摘要不同于原镜像。第 194 轮正式读取镜像从 Redis AOF 恢复 1,029 条积压，包含 2 个真实在途请求、1,026 条派生压力记录及 1 条坏记录。坏记录阻断准入，移除后排空，两组织各 515 笔入账。回切后各 516 笔、共 1,032 条回执，预算、Key 消费、日报与重复重放核对通过。生产历史切换仍缺匹配备份或独立账务证明。[逐项结果](../../management/testing/results/litellm-parity-20261114/round-194/formal/backlog-recovered-writer/verified-observations.json) · [原始证据](../../management/testing/results/litellm-parity-20261114/round-194/formal/recovered-writer-backlog.sha256)

### 第 195 轮费用日志鉴权错误

2026-11-19。`/spend/logs/v2` 的两处拒绝错误已对齐，错误 scheme 使用原生脱敏 401，单独备用头携带有效会话 Key 使用原生无管理权限的 403。加载已校验源码的开发容器通过回归前后对照，34 种查询的字段仍匹配，13 种鉴权控制的差异降为一处。规范 Master 同时携带备用头时，候选仍为 401，参考为 200。三个用真实测试 Master 构造的非规范头请求均只返回错误。修复已同步主工作区，正式镜像复验仍开放。[执行报告](../../management/testing/results/litellm-parity-20261114/round-195/report.md) · [配对明细](../../management/testing/results/litellm-parity-20261114/round-195/after/comparison.json)

### 第 196 轮 Tag 日报分页

2026-11-19。用相同真实 PostgreSQL 日表记录配对固定参考和第 194 轮正式镜像。23 项分页、日期和 Key／模型统计对照中，修复前有 13 项差异。参考同日按持久 ID 升序，三条空维度旧记录各占一页。开发修复直接分页既有日表，删除分页前的维度归并和回连。仅只读挂载 SQL 模块复跑，23 项匹配，未认证两侧均为 401。翻页间插入排在最前的记录后，参考和开发候选的第二页均重复先前第一页。完整正文仍有 182 处 `metadata.key_exists` 差异。两项修复前回归失败，修复后 16 项实库报表回归及静态检查通过。在主工作区保留修复，正式镜像复验仍开放。[报告](../../management/testing/results/litellm-parity-20261114/round-196/report.md) · [证据摘要](../../management/testing/results/litellm-parity-20261114/round-196/evidence.sha256)

### 第 197 轮 Tag 日报 Key 元数据

2026-11-19。固定参考的现存 Key 优先于同 Key 的旧归档，已删除的 Key 使用最近归档，无签发记录的 Key 返回 `key_exists:false` 且归属为空。复用原生日报存储库按当前页批量读取。只读挂载试验把 23 个成功回包的差异从 19 个降为零，无凭据两侧均为 401。30 项实库定向回归及独立静态检查通过。已同步主工作区，正式镜像复验仍开放。[执行报告](../../management/testing/results/litellm-parity-20261114/round-197/report.md) · [完整正文对照](../../management/testing/results/litellm-parity-20261114/round-197/after-comparison.json)

### 第 198 轮 Tag 日报筛选与分页参数

2026-11-19。相同 PostgreSQL 日表的 35 项对照中，修复前有 30 项状态或正文差异。将多 Tag、部署模型与 Key 桶筛选放到分页前，按原生分页默认值及参数校验处理，并复用原生聚合器汇总当前页。只读挂载开发修复后，34 项状态和正文完整匹配，剩余无凭据 401 的正文差异。32 项实库定向回归及静态检查通过，修改已同步主工作区。正式镜像及读性能待复验。[执行报告](../../management/testing/results/litellm-parity-20261114/round-198/report.md) · [逐项对照](../../management/testing/results/litellm-parity-20261114/round-198/after-comparison.json)

### 第 199 轮正式候选与报表复验

2026-11-19。合并第 195 至 198 轮局部修复，冻结并构建正式镜像 `038b097a`。镜像审计、源码及 Prisma 生成 SQL 完整性检查通过。完整实库回归 600 项通过。同镜像跑过费用日志的 34 种查询、13 种鉴权及 Tag 日报的 35 项对照，保留费用日志备用头组合及 Tag 无凭据 401 正文差异。第 7 节整体尚未验收。[执行报告](../../management/testing/results/litellm-parity-20261114/round-199/report.md)

真实 Java 撤销后的两条热缓存入口在同镜像均返回 400，零上游发送、零费用和零 token。Tag 日报在隔离库 12,000 日记录及 120 个样本下，四种查询的完整正文均匹配。候选执行 120 次日表读取，参考执行 240 次，Key 元数据均为 240 次读取。[Java 对照](../../management/testing/results/litellm-parity-20261114/round-199/formal/jobs/java-revocation.ILivYF/java-native-priority-verified.json) · [Tag 性能](../../management/testing/results/litellm-parity-20261114/round-199/tag-performance/comparison.json)

同镜像的单模型、多模型、JSON／SSE 混合负载均通过并发 2、4、8 的性能门槛。两侧每组各结算 448 笔，混合组各含 224 条 SSE。六次启动前无其他运行容器。[单模型](../../management/testing/results/litellm-parity-20261114/round-199/performance/single.json) · [多模型](../../management/testing/results/litellm-parity-20261114/round-199/performance/multimodel.json) · [混合负载](../../management/testing/results/litellm-parity-20261114/round-199/performance/mixed.json)

同镜像通过六项产品联验及七服务空库部署。真实 Desktop 停止选中流后约 `2910 ms` 释放预占，后台流和两个原生会话的续聊保持可用。PostgreSQL 提交回执丢失及写入前断连均通过故障配对，合成 Redis AOF 的 1029 条旧 writer 队列通过回放与排空后回切。Redis 硬断连和保持连接的暂停均复现重连差异，两种故障时段的 503 均无发送、费用或 token。[产品](../../management/testing/results/litellm-parity-20261114/round-199/formal/verify-products.log) · [空库部署](../../management/testing/results/litellm-parity-20261114/round-199/formal/deployment/smoke.log) · [故障调度](../../management/testing/results/litellm-parity-20261114/round-199/formal/fault-replays-dispatch.log) · [AOF 回放](../../management/testing/results/litellm-parity-20261114/round-199/formal/backlog-recovered-writer/verified-observations.json)


### 第 200 至 202 轮 Redis 预算深度、组织日报基线与鉴权

2026-11-19。真实 Redis 硬断连的两组有效配对只改变三个 Tag 是否生效正额度。只有组织额度时，固定参考与候选分别为 `200, 200, 503` 和 `200, 503, 200`。三笔 Tag 正额度生效时分别为 `200, 503, 503` 和 `200, 503, 200`，参考费用 `0.026`、候选 `0.052`。参考两组均开启 60 秒熔断，候选无开启记录。故障拒绝均无发送、费用和 token。[有效配对](../../management/testing/results/litellm-parity-20261114/round-200/report.md)

单组织、`api_key_limit=1` 的 11 项组织日报和固定参考的 HTTP 状态一致。参考与候选的 Top Key 结果和所测基础总计匹配，组织别名、分组织 Key 数、归档与现存 Key 元数据、工具、端点、部分空维度及节省指标仍有差异。[组织日报基线](../../management/testing/results/litellm-parity-20261114/round-201/report.md)

Tag 日报和组织聚合日报复用原生无凭据错误正文。第 199 轮正式镜像仅只读挂载更改，Tag 的完整状态及正文从 34／35 变为 35／35 匹配，组织日报无凭据分支匹配。测试确认普通会话 Key、备用头和重复头仍被拒绝。三项定向回归及静态检查通过，源码已同步工作区，待正式复验。[日报鉴权](../../management/testing/results/litellm-parity-20261114/round-202/report.md)

### 第 203 与 205 轮原生组织日报聚合与合并复验

2026-11-19。复用开源原生组织日报分组 SQL 和结果折叠，组织别名在同一主查询返回，只批量读取当前展示的 Key 元数据。第 203 轮单项开发覆盖的 10 个有凭据回包与固定参考完整匹配。合并第 202 轮鉴权后，单组织的 11 个回包及 Tag 日报 35 个回包完整匹配。34 项实库定向回归、静态检查和清理通过。源码已同步工作区。守护栏费用未纳入此矩阵，正式镜像和组织日报读负载待复验。[聚合修复](../../management/testing/results/litellm-parity-20261114/round-203/report.md) · [合并复验](../../management/testing/results/litellm-parity-20261114/round-205/report.md)

### 第 204、206、207 轮故障与费用归属对照

2026-11-19。第 204 轮在真实 Redis 分别激活一项与两项 Tag 正额度。独立有预算组织早期重连时参考 503、候选 200，同期独立无预算组织两侧均 200。两组参考均以 5 次硬失败开启 60 秒熔断，费用候选 `0.078`、参考 `0.052`。每次 503 零发送、零费用和零 token。[Redis 配对](../../management/testing/results/litellm-parity-20261114/round-204/report.md)

第 206 轮在第 199 轮镜像与固定参考核对两条入口各三笔费用。原 Key 改绑前后分别归旧、新 Team，保留原别名。撤销后的两个调用均为 401、零发送、两笔零费用审计。重新签发只用新别名。按原别名、原指纹或新别名、新指纹的管理查询匹配，普通会话均为 403。原始伪造别名请求候选首请求 400、零发送，参考继续使用真实别名。[费用归属与鉴权](../../management/testing/results/litellm-parity-20261114/round-206/report.md)

第 207 轮在相同数据库种入同日、同 Key、不同组织和 Team 的护栏费用。参考两侧组织的日报均混入对方护栏，也包含无 Team 的护栏。候选没有护栏分组，其他字段完整匹配。第二批合同要求发生时归属，未复制跨组织汇入行为。有可验证历史归属后的护栏回读和正式验收仍开放。[护栏分组](../../management/testing/results/litellm-parity-20261114/round-207/report.md)

### 第 208 轮费用日志规范 Master 与备用头

2026-11-19。规范 Master 与单个备用头并存时，费用日志把规范 Master 交由开源原生管理路由验证。第 199 轮镜像配合只读开发覆盖，13 种鉴权和 34 种查询全部匹配。七种附加的无权或冲突凭据请求均为 401，零费用字段。两侧各 9 笔费用、总额 `0.442`。定向测试修复前失败、修复后通过，静态检查通过。已同步工作区，待新正式镜像复验。[配对证据](../../management/testing/results/litellm-parity-20261114/round-208/report.md)

### 第 209 轮正式候选

2026-11-19。同一正式镜像 `1b189acb` 冻结日报和费用日志修复，核验镜像层与 97,053 字节的 Prisma SQL。603 项 PostgreSQL／Redis 实库回归通过。真实 Java 撤销后两条热缓存入口均返回 400，缓存剩余有效期均超过 277 秒，零发送、零费用和零 Token。[第 209 轮报告](../../management/testing/results/litellm-parity-20261114/round-209/report.md)

| 验收项 | 已取得证据 | 开放差异或缺证 |
| --- | --- | --- |
| 2 固定版本配对 | 费用日志 13 种鉴权与 34 种查询，组织日报 11 项及 Tag 日报 35 项完整匹配。六组拓扑覆盖 120 个调用，两侧各 200 笔费用。终态对照的完整 SSE 帧及 JSON 正文匹配。 | 19 处 Key 消费头、8 处供应商 Cookie 头和六组持久预算窗口有差异。56 个终态样本仍留有严格字段差异，发生时组织护栏费用归属缺证。 |
| 3 故障和账务 | 提交前与提交后丢失 PostgreSQL 回执，两侧均各产生四笔费用总额 `0.104`，候选按调用 ID 写入四个回执。历史 writer 的 1,029 条 Redis AOF 记录恢复并在两个组织验证重复回放。 | 定时暂停后两条推理入口首次成功的采样时点候选均为 35 秒，参考为 12 秒和 20 秒。候选一笔热 Key 失败行缺四个归属字段。两组 Redis 故障的熔断后拒绝次数和费用仍有差异。 |
| 5 同镜像产品、部署与性能 | 六项产品联验通过，覆盖真实 Java 撤权、Desktop 普通流式、并发停止和续聊、命令审批及 CSV 边界。七服务空库部署、烟测与清理通过。Tag 和组织各 120 项日报读负载完整匹配，三组独占推理负载通过既定门槛。 | 存量原地替换另需匹配的生产备份或独立账务。上游托管资源仍需可验证的供应商账户隔离。 |

### 第 210 轮 User 与 Tag 正额度的 Redis 重连

2026-11-19。固定第 209 轮候选与参考在真实 Redis 分别验证 User 正额度与单一叶 Tag 正额度。两组均在故障时拒绝。接回 Redis 后，独立有预算 Key 在参考为 503、候选为 200，无预算 Key 两侧均为 200。固定参考均在五次硬连接失败后开启 60 秒熔断。每组候选多发送一次并结算 `0.026`，所有 503 均零发送、零费用、零 Token。恢复窗口差异仍待处理。[报告](../../management/testing/results/litellm-parity-20261114/round-210/report.md)

### 第 211 轮模型改价与删除

2026-11-19。第 209 轮正式镜像与固定参考分别在两条 Responses 入口验证七个样本。改价或删除期间已实际发送的请求保留原价格，删除后新请求 400、零发送、零费用。每条入口两侧各六次发送，费用 `0.524`，所测 SSE 事件、终态和逐笔用量均匹配。[报告](../../management/testing/results/litellm-parity-20261114/round-211/report.md)

### 第 212 轮部署烟测命令

2026-11-19。第 209 轮正式镜像在隔离网络验证 11 个 CLI 场景。受信任 TLS 返回约定的无效会话 403 时输出 `DENIED` 并退出 0。主机名、CA、连接、协议和异常响应的七种失败均退出 1。缺失或冲突的子命令退出 2，帮助退出 0。证据摘要核验和隔离清理通过。[报告](../../management/testing/results/litellm-parity-20261114/round-212/report.md)

### 第 213 轮 PostgreSQL 准入读取重连

2026-11-19。预算快照读取已复用原生 Prisma 重连和单次读取重试。第 209 轮镜像的定向测试由 9 项通过、2 项失败变为 11 项通过。真实数据库暂停约 45 秒的前后对照中，两条入口首次成功从恢复后 20 秒采样提前到首组采样，各约半秒。修复后暂停期间的两笔拒绝均零发送、零费用、零 Token，且各有一条回执。代码已同步到工作区。固定参考和新正式镜像仍待复验。[报告](../../management/testing/results/litellm-parity-20261114/round-213/report.md)

### 第 214 轮配置重载后的回调与护栏顺序

2026-11-19。通过同镜像的 OSS 配置加载器验证两条 Responses 入口。重载新增回调后，修复前候选在护栏前执行，修复后与原生 OSS 一样在护栏后执行。HTTP 定向回归从 4 项失败、16 项通过变为 20 项通过，覆盖护栏拒绝后停止后续回调、零发送零费用及可信归属。修复已同步到工作区。固定参考的重载分支仍缺配对。[报告](../../management/testing/results/litellm-parity-20261114/round-214/report.md)

### 第 215 轮 Prisma 子进程中断恢复

2026-11-19。真实 PostgreSQL 保持可用，停止夹具自身持有的 Prisma 查询引擎。预算读取的旧路径返回 `ReadError`。传入原生重连对象后引擎代次更新，0.7367 秒取回与中断前一致的预算快照。结果属于第 213 轮修复的开发验证。[报告](../../management/testing/results/litellm-parity-20261114/round-215/report.md)

### 第 216 轮正式候选

2026-11-19。正式镜像 `sha256:e839768fc969f4a8146f701e636d6338a1edd8747a4080964c2677343eceea29`。冻结源码 `1c000f69ac7565287ca704f62e153e11e5f29a0e`、树 `f06b9f86eec3f23e00844bacdcdc1d01453849b0`。第 146 轮所需的真实 Java 双入口热缓存撤销在同镜像通过。第 213、214 轮的接点修复均已纳入。[报告](../../management/testing/results/litellm-parity-20261114/round-216/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-216/section7-evidence.sha256)

| 验收项 | 已取得证据 | 开放差异或缺证 |
| --- | --- | --- |
| 1、6 入口、函数和职责 | 准入快照复用 OSS Prisma 重连，回调重载后的顺序与同镜像原生 OSS 匹配。两处沿用既有账本、配置加载器和回调接点。 | 固定企业参考的配置重载缺配对。第 4 节仍有待验证的原生分支。 |
| 2 公开和账务配对 | 35 项 Tag 日报、11 项组织日报、34 项费用日志查询、13 项费用日志鉴权，及双入口改价删除共 14 个样本匹配。48 个终态样本的完整正文及 SSE 帧匹配。六组拓扑的 120 个样本实际发送、终态、每侧 200 笔费用与可信日报匹配。 | 19 处 Key 消费头、8 处供应商 Cookie、六组预算窗口以及组织和 User 首次回读仍有差异。56 个终态严格样本存在诊断 Tag 日报差异，其中两笔在收到创建事件后断连的账务也不同。 |
| 3、4 故障、权限、账务及反例 | Java 撤销两个热入口均 400，零实际发送、零费用、零 token。提交回执丢失的两侧各四笔 `0.104`，候选四条回执。历史 writer 的 1,029 条 AOF 记录回切、去重和坏记录阻断均通过。修复前失败与修复后通过的证据见第 213 至 215 轮。 | 定时停 PostgreSQL 的恢复次序和失败分类不同。Redis 两种故障中，固定参考重连后继续 60 秒熔断，候选提前发送并各多结 `0.052`。第 158、162 轮待决定分支仍开放。 |
| 5 同镜像产品、部署及性能 | 606 项实库回归，Java／Desktop／CSV 六项产品联验，七服务空库部署和 11 项部署 CLI 通过。两个日报各 120 项负载配对的完整正文一致。单模型及 JSON／SSE 混合达到性能门槛。 | 多模型并发 8 的 P95 为候选 `444.009`、参考 `352.808` 毫秒，首次未过 125% 门槛。生产原地替换缺匹配备份或独立账务，托管资源缺可验证的供应商账户隔离。 |

### 第 217 轮 Redis 断开时的缺输入校验

2026-11-19。第 216 轮正式镜像和固定参考在真实 Redis 各复验两种请求体。有正额度的普通输入两侧均返回 503，缺少 `input` 时候选先返回 Tag 预算 422，参考先返回预算存储 503。重连后，独立有预算 Key 在参考两组均因原生 60 秒熔断继续拒绝，候选两组恢复发送；无预算 Key 两侧可用。每组候选多结一笔 `0.026`。所有拒绝均零发送、零费用、零 token 且有记录。[报告](../../management/testing/results/litellm-parity-20261114/round-217/report.md)

### 第 218 轮分时价格配对

2026-11-19。第 216 轮正式镜像与固定参考各跑 7 个时点的 JSON 及 SSE。最终复跑以代理实际 HTTP `Date` 和费用行时间同时验证窗口，两侧各实际发送及结算 14 笔，总额均为 `0.286`。时段内外、跨午夜、上海星期切换的费用分别为 `0.013` 或 `0.026`，逐笔匹配。前两次时钟夹具失败保留。[报告](../../management/testing/results/litellm-parity-20261114/round-218/report.md)

### 第 219 轮多模型负载独占复跑

2026-11-19。固定参考、第 216 轮正式镜像和第 209 轮历史镜像依次独占运行。三侧各实际发送及结算 448 次。并发 8 的 P95 依次为 `407.480`、`396.416` 和 `348.076` 毫秒，两版通过本次全部性能门槛。第 216 轮首次超限原样保留。[报告](../../management/testing/results/litellm-parity-20261114/round-219/report.md)

### 第 220 轮 Prisma 重连冷却对照

2026-11-19。同一第 216 轮镜像暂停 PostgreSQL 约 45 秒。默认冷却 15 秒时，热、冷入口分别在恢复后 20 秒、12 秒采样通过。实验冷却 1 秒时，两条入口首组均在 0.55 秒内通过。每笔拒绝都有一条零费用、零 token 回执，Redis 待写归零。生产配置保留原值，严格的固定参考配对仍开放。[报告](../../management/testing/results/litellm-parity-20261114/round-220/report.md)

### 第 221 轮带斜杠名称的凭据路由

2026-11-19。只读替换的开发候选与固定参考在实库配对中均能读改删带斜杠的名称，错误方法及测得的尾斜杠均返回 405 和 `Allow: DELETE`。未修复候选对应请求为 404。开发候选的 Master 鉴权、密钥脱敏和相邻路由隔离通过，实库确认删除。源文件和回归测试已同步工作区。正式配对见第 231 轮。[开发报告](../../management/testing/results/litellm-parity-20261114/round-221/report.md)

### 第 222 轮默认 Key 消费头重试配对

2026-11-19。第 216 轮正式镜像和固定参考按默认 `retry-r2` 各复跑 20 个请求、68 次实际发送、44 笔费用 `1.504`。两侧 `x-litellm-key-spend` 有 8 个严格差异，均发生在第二条入口。固定参考较自身归档变化 9 个头。第 13 个请求两侧均约在首个请求后 70 秒开始，固定参考返回 `0.798`，候选为 `0.9580000000000001`。第 12 个请求的费用合计 `0.160`，与该时点两侧消费头所覆盖费用的差值相符。该轮缺逐请求数据库回读，默认消费头仍未验收。[报告](../../management/testing/results/litellm-parity-20261114/round-222/report.md)

### 第 223 轮创建帧与连接关闭顺序

2026-11-19。两条入口、两种响应 ID 配置及两个镜像共采集 40 次 SSE。原生路由暂存创建帧，24 个创建后关闭样本的上游均已先超时，候选各写一条 408 费用，固定参考无关联费用行。8 个文本增量后关闭样本的上游确由客户端先关闭触发，逐笔均为 `0.022` 和 `12/5` token。8 个完整流逐笔均为 `0.026` 和 `20/3` token。第 226 轮另用可核对先后的夹具验证了主动断开。[报告](../../management/testing/results/litellm-parity-20261114/round-223/report.md)

### 第 224 轮 Redis 断开时的四种 Tag 额度

2026-11-19。真实 Redis 物理断网后，有充足正额度且缺 `input` 的请求为候选 400、参考 503。两侧通过同一 Tag 更新入口将额度降至已用费用以下时均为 422，零额度和无额度均为 400。所有拒绝零发送、零费用、零 token，各有账务记录。仅有充足额度组的参考打开 60 秒熔断，刚重连的独立有额度 Key 仍为 503，候选为 200。首跑只在参考成功降额的记录保留。[报告](../../management/testing/results/litellm-parity-20261114/round-224/report.md)

### 第 225 轮消费头与数据库入账时间线

2026-11-19。两侧沿用第 222 轮固定拓扑和第 216 轮正式镜像，各 20 请求、68 次实际发送、44 笔费用 `1.504`。独立 PostgreSQL 连接每 0.2 秒采集 Key 余额及逐笔累计。第 13 个请求起始前后，参考仍为 `0.798` 和 23 笔，候选为 `0.9580000000000001` 和 27 笔。参考约 2.145 秒后才采到前一请求新增 4 笔 `0.160`，后续 5 个 SSE 仍沿用 `0.798`。严格消费头仍有 8 处差异。[报告](../../management/testing/results/litellm-parity-20261114/round-225/report.md)

### 第 226 轮创建帧后的主动断开

2026-11-19。第 216 轮正式镜像和固定参考在两条入口、两种响应 ID 配置共复验 40 个 SSE 样本。空输出项释放创建帧后，24 个创建帧断连样本均在上游文本和终态前主动关闭，且两侧均无费用行。8 个文本断连逐笔匹配 `0.022` 和 `12/5` token，8 个完整流逐笔匹配 `0.026` 和 `20/3` token。三个可信 Tag 日报与费用行相符。上游先超时和终态近同时到达的差异仍开放。[报告](../../management/testing/results/litellm-parity-20261114/round-226/report.md)

### 第 227 轮缺输入的 Redis 准入顺序修复

2026-11-19。缺 `input` 且有充足正额度时，Redis 断网的候选响应由 400 修复为与固定参考匹配的 503。耗尽额度、零额度、无额度保留 422／400／400。四个实库对照的错误正文匹配，均零发送、零费用、零 token 且有拒绝记录。修复已同步工作区，并在第 231 轮正式镜像复验。零额度查验耗时及参考原生重连熔断仍有差异。[报告](../../management/testing/results/litellm-parity-20261114/round-227/report.md)

### 第 228 轮供应商终态与客户端断开的竞态

2026-11-19。两条入口和两种响应 ID 配置共 56 次。连续发送组的终态写入返回均早于客户端关连接，固定参考 16 笔完整结算，候选 11 笔完整、5 笔部分结算。终态被挡住的 8 笔双方各记 `0.022` 和 `12/5` token，终态和 `[DONE]` 写入返回至少 250 毫秒后才断开的 8 笔双方各记 `0.026` 和 `20/3` token。还需核对候选读取终态与结算的先后。[报告](../../management/testing/results/litellm-parity-20261114/round-228/report.md)

### 第 229 轮固定入账状态后的 Key 消费头

2026-11-19。第 216 轮正式镜像和固定参考在独立 SQL 确认 Key 余额原始位相同且均已有 27 笔、金额 `0.958` 后发起第 13 个请求。第 225 轮的 8 个消费头差异消失，20 个头全部逐项匹配。两侧仍各 68 次实际发送、44 笔费用 `1.504`，状态、事件、用量和费用配对一致。默认调度下的消费头仍待验收。[报告](../../management/testing/results/litellm-parity-20261114/round-229/report.md)

### 第 230 轮候选终态缓冲追踪

2026-11-19。第 216 轮镜像的 16 个近同时断开样本中，候选 11 笔解码终态并完整结算，5 笔收到含终态标记的字节后，在解码前开始清理并部分结算。后 5 笔收到字节和清理的间隔为 `5.020–13.885` 毫秒。12 个对照样本确认阻断终态继续部分结算，延后断开和完整流继续完整结算。修复仍待验证。[报告](../../management/testing/results/litellm-parity-20261114/round-230/report.md)

### 第 231 轮正式候选

2026-11-19。正式镜像 `sha256:11b2d554d6973cb2d1e83b2c0fb8e53b2a47b1298266dffdf6d7407e9360de8b`。冻结源码 `e8b5351a5b0d7172c9e9de7c72d2e579576d4814`、树 `d41326e36da09ba1cdfd90e0dd2613db12c57443`。同镜像复验第 146 轮真实 Java 撤销后的两条热缓存入口。正式分项和原始退出码见报告，第 7 节整体验收仍开放。[报告](../../management/testing/results/litellm-parity-20261114/round-231/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-231/section7-evidence.sha256)

| 验收项 | 同镜像通过或已取得证据 | 开放差异或缺证 |
| --- | --- | --- |
| 1 入口和函数 | 覆盖两条 Responses 入口、斜杠凭据的原生 CRUD、缓存 TTL、费用及日报查询。原生入口反查沿用函数索引。 | 第 4 节尚有分支待配对，部署仍引用的凭据删除需独立核对。托管资源授权仍缺供应商账户隔离证据。 |
| 2 固定版本配对 | 35 项 Tag 日报、11 项组织日报、34 项费用查询、13 项费用鉴权、8 项共享凭据 HTTP 样本对齐。120 个路由样本的实际发送、公开状态和完整终态、每侧 200 笔费用与可信日报对齐。48 个终态样本的完整正文及 SSE 帧匹配，另有 28 个缓冲流结算样本、14 个分时计费样本及 14 个在途改价和删除部署样本配对通过。 | 19 个 Key 消费头、8 个 Cookie 头、六组持久预算窗口及组织和 User 首次回读仍有差异。56 个严格终态样本的诊断 Tag 日报仍有差异。固定参考配置重载需配对。 |
| 3 权限、并发、账务及故障 | 真实 Java 撤销时两条热入口均 400，零发送、零费用、零 token。两种 PostgreSQL 提交故障回放核对回执和逐笔账务。历史 AOF 回切恢复 1,029 条记录，重复回放及坏记录阻断通过。 | 定时停库的恢复次序和失败分类仍不同。两种 Redis 故障的重连窗口内，候选各多发两笔，多结 `0.052`。第 158、162 轮待决定，生产替换缺匹配备份或独立账务。 |
| 4 修复前后及反例 | Java 真实修复前对照中两入口仍回放缓存，各 15 token。候选修复后拒绝，检查器拒绝全部 6 个篡改反例。带斜杠凭据及 Redis 缺输入准入保留已核实的修复前失败和开发后对照。 | 其他已确认差异仍按第 4 节保留。收到创建帧后立即断开与真实读超时的时序继续独立验证。 |
| 5 同版产品、部署和性能 | 617 项实库回归、六项真实 Java／Desktop／CSV 产品联验、七服务空库部署和 11 项 Hook 命令行冒烟。单模型、多模型和混合三组独占负载及两类日报负载均通过。 | 严格配对和外部缺证按上列继续开放。 |
| 6 权威层与复用 | 凭据路由由候选白名单选择原生 CRUD。缺输入前置检查复用本次 Redis 结果。流断开清理复用原生 SSE 解码和原结算入口，配置回调顺序与镜像内 OSS 加载器一致。 | 保留单一 PostgreSQL 账本，Redis 恢复时序的差异继续根据实测原生操作核对。 |

### 第 232 轮流断开时的缓冲终态结算

2026-11-19。断开时复用原生 SSE 解码器处理已取得的字节，遇到完整或未完成终态走同一个结算入口。定向回归从两个终态少计、六项通过变为八项通过，并确认不再读取上游。真实 PostgreSQL／Redis 的两条入口和两种响应 ID 配置共 28 笔，16 笔近同时断开全额 `0.026`，四笔阻断终态仍按 `0.022` 部分结算，费用配对无差异。修复已同步工作区。第 231 轮同镜像重跑这组 28 个样本，逐笔金额和用量继续匹配。[开发报告](../../management/testing/results/litellm-parity-20261114/round-232/report.md)

### 第 233 轮客户端保持连接的读超时

2026-11-19。客户端读到 EOF 时，固定参考与第 216 轮候选在两条入口各测五次，每侧共 10 笔、`0.170`，逐笔费用、用量和三个可信 Tag 日报匹配。上游返回 200 SSE 响应头但尚无帧时，固定参考返回 200 SSE 失败帧，候选返回 408 JSON。八笔 408 超时的费用行仍有异常分类差异，六个已发首帧的失败流也有错误正文差异。第 223 轮读到创建帧就断开的费用差异仍开放。[报告](../../management/testing/results/litellm-parity-20261114/round-233/report.md)

### 第 234 轮已接受 SSE 读超时修复

2026-11-19。复用原生 SSE 失败格式化和既有结算。只在已接受的 200 SSE 中识别属于当前请求的 408 套接字读超时。第 231 轮候选上的四个新增用例按预期失败，挂载修复后 137 项定向回归通过。两条入口读到 EOF 的真实配对各测试 5 个样本，修复后的完整 SSE 帧逐段匹配，两侧各实发及结算 10 笔、`0.170`，八笔超时均为 408、`Timeout`。三个可信 Tag 日报匹配。开发修复已同步工作区。相同十组已在第 243 轮正式镜像逐帧、逐笔复验。客户端主动断连见第 243 轮独立配对。[报告](../../management/testing/results/litellm-parity-20261114/round-234/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-234/evidence.sha256)


### 第 235 轮真实读超时后的主动断连

2026-11-19。第 231 轮镜像只读挂载第 234 轮开发修复与固定参考配对，两条入口各测四种接收时点。两侧各实际发 8 次。客户端只收到创建帧即断开时，候选各多结一笔 408、0.013 和 13/0 token，参考均无费用行。读到失败帧、结束标记或 EOF 的六笔匹配。待核对网关发送和观察断开的顺序。[报告](../../management/testing/results/litellm-parity-20261114/round-235/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-235/evidence.sha256)

### 第 236 轮原生删除及重建仍绑定的凭据

2026-11-19。第 231 轮正式候选与固定参考的十项公开样本匹配。删除返回 200，读取返回 404。两条推理入口仍各发送一次，授权值与原值、重建值、对照值及空值均不同。无关模型保留对照凭据。同名重建后，原模型 ID 的两条入口均用重建值。两侧各有 8 次实际发送、8 笔费用，合计 0.208。Java 管理端仍按 MIG-08 阻止删除处于持续绑定的凭据。[报告](../../management/testing/results/litellm-parity-20261114/round-236/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-236/evidence.sha256)

### 第 237 轮 Redis 读故障夹具诊断

2026-11-19。第 231 轮候选与固定参考都完成 9 次发送，各记 9 笔共 0.234，九个可信 Tag 的调用数和金额匹配。实际 Redis 日志没有 ACL 拒绝记录，重跑只证实两侧的命令分布，未取得读故障注入成功的证据。硬断网及保持连接暂停时的恢复差异继续开放。[报告](../../management/testing/results/litellm-parity-20261114/round-237/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-237/evidence.sha256)

### 第 238 轮真实读超时的发送与断开时序

2026-11-19。两条入口共 12 组真实配对，记录 ASGI 发送和网关确认断开的顺序。四组只收到创建帧并断开的样本，双方都未尝试发送失败帧，候选多记四笔、合计 0.056。失败帧之后断开、收到结束标记及读到 EOF 的八笔匹配。继续在独立副本验证报表鉴权中间件的响应缓冲。[报告](../../management/testing/results/litellm-parity-20261114/round-238/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-238/evidence.sha256)

### 第 239 轮移除报表鉴权的响应转接

2026-11-19。独立副本直接使用 ASGI 报表鉴权，修复三个完整应用入口清理超时，113 项定向回归通过。真实配对中，两条入口各两条仅收到创建帧的样本已确认断开，候选仍尝试发送失败帧并多记四笔、合计 0.056。其余八笔匹配。工作区源文件尚未同步，继续验证结算前的取消检查点。[报告](../../management/testing/results/litellm-parity-20261114/round-239/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-239/evidence.sha256)

### 第 240 轮读超时结算前的取消边界

2026-11-19。结算前复用原生异步用量计算。定向回归由一项失败、114 项通过改为 115 项通过。真实配对三条只收到创建帧的请求已对齐，另有一条普通断开仍多记 0.013。失败帧及之后断开的八笔逐笔匹配。静态复杂度检查和严格配对均未通过，继续验证账本已有费用批次的提交边界。[报告](../../management/testing/results/litellm-parity-20261114/round-240/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-240/evidence.sha256)

### 第 241 轮费用批次开始前的取消

2026-11-19。独立副本复用现有费用批次。两条入口共 12 组与固定参考逐笔对齐，四条只收到创建帧的请求双方均无失败帧发送及费用。其余各八笔，合计 0.116。直接取消领头任务的批次回归及企业包类型检查失败，未同步本轮源文件。[报告](../../management/testing/results/litellm-parity-20261114/round-241/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-241/evidence.sha256)

### 第 242 轮真实读超时后的可取消结算

2026-11-19。修复领头任务在费用批次接受前直接取消时仍被计费的问题。批次八项通过。容器定向回归 137 项通过、三项跳过，完整静态检查通过。真实上游各发送 12 次。仅收到创建帧即断开的四组无失败帧发送和费用，双方其余各八笔逐笔一致，合计 0.116。六个源文件已同步，Git 索引校验值未变。开发配对使用源文件覆盖，正式镜像由第 243 轮单独验证。[报告](../../management/testing/results/litellm-parity-20261114/round-242/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-242/evidence.sha256)


### 第 243 轮正式候选

2026-11-19。正式镜像 `sha256:4be103f01a62c136963170e285d294833673650d7e212536532d46c0c700cbe4`。冻结源码 `1a24892056f7a105f7fd85acd73270f8ebf2dad4`，树 `5926c2d28dbeeaaf4d603cb01d084306f11308d4`，构建提交 `bc6088aa6f86586afccb4023c9272e554564f122`。六项按同镜像登记。严格总控退出 1，第 7 节整体未验收。[报告](../../management/testing/results/litellm-parity-20261114/round-243/report.md) · [195 项证据清单](../../management/testing/results/litellm-parity-20261114/round-243/section7-evidence.sha256)

| 验收项 | 同镜像通过或已取得证据 | 开放差异或缺证 |
| --- | --- | --- |
| 1 入口与函数 | 两条 Responses 入口复验已接受 SSE 的原生读超时、客户端断开、缓冲终态、缓存 TTL。八项斜杠凭据 HTTP 配对通过。函数索引及第 4 节继续登记入口与分支。 | 尚有分支待配对。共享供应商账户的托管资源须有独立租户隔离证据。 |
| 2 固定版本配对 | 两条入口读至 EOF 各侧十笔共 `0.170`，主动断开各侧六笔共 `0.084`，仅创建帧断开无费用。120 个路由样本的实际发送、完整响应及各 200 笔费用一致。35 项 Tag、11 项组织日报、34 项费用查询和 13 项鉴权一致。价目热更新和模型删除配对 14 个样本，另有 14 个分时费率样本与隔离预期一致。 | 19 个 Key 消费头、8 个供应商 Cookie 头、预算窗口与组织及员工首次回读仍有差异。56 个严格终态样本的诊断 Tag 日报仍有差异。固定参考加载器顺序见第 246 轮，凭据持续绑定见第 249 轮。UTC 日界及闰日公开日报分别见第 247、248 轮。 |
| 3 权限、计费、并发及故障 | 真实 Java 撤销后的两条热缓存请求均 400，缓存剩余约 274 秒，零上游发送、费用和 token。PostgreSQL 写入前断连及提交后回执丢失严格通过。历史 AOF 回切、坏记录阻断、积压排空和幂等回放通过。 | 定时停库冷 Key 恢复时点、失败分类和归属仍有差异。两种 Redis 故障中候选重连后各提前发送两次，多结 `0.052`。第 158、162 轮待决定。 |
| 4 修复前后与反例 | 第 146 轮真实 Java 修复前两条热入口均 200、各 15 token，当前为 400、零费用和用量。六个篡改反例均被拒绝。第 234 和 235 轮的超时错误和断开计费差异已在本镜像复验，两个篡改反例均被拒绝。 | 其余差异按第 4 节逐项开放。 |
| 5 同镜像产品、部署及性能 | 冻结源码及镜像安装校验、627 项实库回归、六项真实 Java／Desktop／CSV 联验、七服务空库部署、11 项命令行冒烟、三组独占推理负载和两类日报负载通过。 | 完整配对仍有差异。生产原地替换缺匹配备份或独立账务证明。 |
| 6 权威负责层及复用 | 复用原生 SSE 错误格式化、解码、既有费用批次和单一 PostgreSQL 账本。已接受的批次沿用 Redis 暂存和回放。企业 Ledger 负责提交及取消语义。日报鉴权使用直接 ASGI，移除报表中间件对流响应的额外转接。同镜像原生 OSS 回调加载顺序通过。 | Redis 恢复窗口仍按实际原生 Redis 操作核对。其他跨层接点按第 6 节继续审查。 |


### 第 244 轮 PostgreSQL 恢复交叉验证

2026-11-19。第 243 轮同镜像与固定参考分别交换两条入口和反向提交线程池。交换入口组暂停相差 284 毫秒，超过 100 毫秒容差，仅保留观测。反向提交组暂停相差 26 毫秒，内外就绪同在第 12 秒采样通过。热 Key 候选／参考首次在第 12／20 秒通过，冷 Key 为第 20／12 秒，两侧各结算十笔、`0.260`。两组所有 503 均零发送、零费用、零 token。恢复次序、失败分类和第二组冷 Key 拒绝数量仍不同。现有证据不足以归因到入口、入队顺序或候选的单个源码函数。第 7 节整体未验收。[报告](../../management/testing/results/litellm-parity-20261114/round-244/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-244/evidence.sha256)

### 第 245 轮 Redis 已建立连接的读权限核对

2026-11-19。第 243 轮同镜像和固定参考使用实际 Redis 已建立连接验证 ACL。两边的 Redis 客户端 ID 在前后保持一致，GET 和混合 MGET 仍读得合成值。两侧均在实际权限检查终止，未向网关发故障期请求。保留第 237 轮的夹具限制和原有重连差异。[报告](../../management/testing/results/litellm-parity-20261114/round-245/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-245/evidence.sha256)

### 第 246 轮固定参考的回调配置重载

2026-11-19。第 243 轮同镜像和固定参考的两条请求前检查路径在两次配置加载前后四组完全匹配。新回调追加，原有回调保持顺序。换序和缺少参考见证的反例均被拒绝。本项覆盖配置加载器和请求前回调，其他护栏阶段单独验收。[报告](../../management/testing/results/litellm-parity-20261114/round-246/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-246/evidence.sha256)

### 第 247 轮 UTC 与上海日界的日报配对

2026-11-19。第 243 轮正式候选与固定参考分别运行实际 PostgreSQL、Redis 和固定测试时钟。六个跨日时点各覆盖一条 JSON 和一条 SSE 入口。每侧各发送及结算 12 笔，逐笔 `0.026`、20 输入和 3 输出 token。组织、Team、User 和三个可信 Tag 均按 UTC 开始日归档，23、24 日各六次。每侧 16 个公开日报与实库相符。原核验误把首行 Prisma 版本提示当成 JSON，保留退出 1。原始回放与清理均退出 0，按完整事件重算严格配对通过，三个反例被拒绝。[报告](../../management/testing/results/litellm-parity-20261114/round-247/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-247/evidence.sha256)

### 第 248 轮闰日报表配对

2026-11-19。第 243 轮正式候选与固定参考以实际存储和固定时钟复验 2028 年闰日。两条入口每侧实际发送及结算各 12 笔。六类可信主体均按 UTC 开始日归档，2 月 28、29 日各六笔和 `0.156`。每侧 16 项公开区间及单日报表与实库一致，包含 3 月 1 日空结果。独立重算与配对相同，两侧清理通过。[报告](../../management/testing/results/litellm-parity-20261114/round-248/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-248/evidence.sha256)

### 第 249 轮正式镜像的凭据持续绑定

2026-11-19。第 243 轮正式候选与固定参考通过原生入口删除已绑定的测试凭据并同名重建。两条 Responses 入口删除后各仍发送一次，重建后各使用新凭据及原模型 ID。每侧十个公开样本、八次发送、八笔费用逐笔匹配，合计 `0.208`。实库加密引用的字节差异仍保留。Java 管理入口的持续绑定保护见 MIG-08。[报告](../../management/testing/results/litellm-parity-20261114/round-249/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-249/evidence.sha256)

### 第 250 轮预算主体交叉夹具未进入停库

2026-11-19。第 243 轮同镜像和固定参考核实两组实库预算配置，四次探针在基线阶段因未定义变量退出 1，清理通过。停库、恢复及费用证据仍待取得，改正夹具后在第 255 轮重放。[报告](../../management/testing/results/litellm-parity-20261114/round-250/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-250/evidence.sha256)

### 第 251 轮真实 Java 部门改名的局部结果

2026-11-19。真实 Java 改名前后部门 ID、Tag、Budget 和两笔原历史费用一致，改名零发送。后续原对话按原 Key 成功发送一次，在原 Tag 新记一笔。局部核验通过。完整 Playwright 在后续退出登录超时，重新联验。[报告](../../management/testing/results/litellm-parity-20261114/round-251/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-251/evidence.sha256)

### 第 252 轮Redis 同一连接权限拒绝控制

2026-11-19。固定 Redis 7.4.11 在同一连接上验证两个身份的 GET 及混合 MGET 权限拒绝，独立键及 PING 正常。恢复后同连接重获权限。首次清理检查退出 1，独立复核无残留。[报告](../../management/testing/results/litellm-parity-20261114/round-252/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-252/evidence.sha256)

### 第 253 轮Redis 指定消费键读取拒绝下的网关配对

2026-11-19。同一 Redis 权限规则下两侧各九个公开请求、九次实际发送、九笔费用逐项一致，均合计 `0.234`。参考网关实际消费键拒绝 88 次，候选未触发该类读取。严格故障配对退出 1，两边真实回放及清理通过。[报告](../../management/testing/results/litellm-parity-20261114/round-253/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-253/evidence.sha256)

### 第 254 轮部门改名与退出完整联验

2026-11-19。第 243 轮正式网关同版 Java 和 Desktop 完整联验通过。改名零发送，部门、Tag、Budget 和两笔原历史保留。原对话沿用原 Key，实际发送一次并在原 Tag 新增 `0.000020200`。退出登录确认原 Key 撤销且零新发送。五个篡改反例均被拒绝。[报告](../../management/testing/results/litellm-parity-20261114/round-254/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-254/evidence.sha256)

### 第 255 轮 PostgreSQL 恢复与预算主体交叉配对

2026-11-19。第 243 轮同镜像与固定参考固定入口和提交顺序，交换热冷 Key 的组织与员工预算。实际停库时长每组相差 49 与 25 毫秒。两组两侧热冷 Key 均到第 12 秒采样恢复，控制组公开就绪候选第 20 秒、参考第 12 秒。两组每侧各 11 次发送、11 笔费用 `0.286`，六条拒绝全为零发送和零用量费用。失败分类及交换组一条冷 Key 失败绑定存在差异，严格退出 1。[报告](../../management/testing/results/litellm-parity-20261114/round-255/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-255/evidence.sha256)

### 第 256 轮消费额度探针未形成配对

2026-11-19。两侧实库额度为 `0.5`，探针常量 `0.085` 未传入建额请求。候选 11 次发送并同额结算，参考第二个基线请求成功后在可信 Tag 日表观察处退出，未进入权限限制。两侧清理通过。[报告](../../management/testing/results/litellm-parity-20261114/round-256/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-256/evidence.sha256)

### 第 257 轮 Key 精确查询、分页与重复别名

2026-11-19。第 243 轮同镜像实库配对确认精确别名、team 与 user 交集及分页集合一致。候选忽略组织筛选，创建时间排序与页数有差异。并发同名签发候选实库存一条、参考两条，保持 Java 的唯一回读要求。两侧回放和清理通过，严格比较退出 1。零上游发送，参考额外一条零用量和零金额的 401 审计。[报告](../../management/testing/results/litellm-parity-20261114/round-257/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-257/evidence.sha256)

### 第 258 轮修正额度后的消费键权限探针

2026-11-19。两侧实库确认 `0.085`。候选七次发送、七笔共 `0.182`，四次额度拒绝均零发送、零用量、零费用。参考第二个基线请求成功后再次停在 Tag 日表观察，未进入权限限制，两侧清理通过。门槛附近的严格故障配对待复验。[报告](../../management/testing/results/litellm-parity-20261114/round-258/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-258/evidence.sha256)

### 第 259 轮 Key 列表组织筛选、排序和页数修复

2026-11-19。旧镜像复现实库分页差异。保留原查询和 Master 鉴权，在同一 PostgreSQL 语句明确组织过滤、创建时间顺序、可选显式排序及 `total_pages`。默认页长 10。最终开发挂载八项实库通过，完整静态检查通过。改动已同步工作区，第 261 轮冻结验收。[报告](../../management/testing/results/litellm-parity-20261114/round-259/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-259/evidence.sha256)

### 第 260 轮额度门槛与 Redis 权限配对

2026-11-19。第 243 轮同镜像下两侧各完成 11 个公开请求，可信日表与各自费用均收敛。实库门槛 `0.085` 下，权限期首个请求候选在两入口均放行，参考均给出 `422`。两侧实际结算七笔 `0.182` 和五笔 `0.130`，十条拒绝审计均零发送、零用量、零费用。参考有 46 次网关消费键拒绝，候选没有该类实际读取。配对严格退出 1，待正常 Redis 对照。[报告](../../management/testing/results/litellm-parity-20261114/round-260/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-260/evidence.sha256)

### 第 261 轮正式候选的镜像与 Key 按页查询复验

2026-11-19。冻结提交 `a8f647f4f5c6eb8de7a015901b4e8aa96bd14856`，镜像 `5e483317`，冻结 4716 个文件。构建与安装内容核验均通过。两侧真实 PostgreSQL 上 13 组公开查询的返回成员、顺序及分页数值一致。公开字段全量严格比较仍有差异。五个篡改样本全部被拒绝。[镜像身份](../../management/testing/results/litellm-parity-20261114/round-261/formal/revision-image.txt) · [组织、排序与分页](../../management/testing/results/litellm-parity-20261114/round-261/key-list/repaired.json) · [反例](../../management/testing/results/litellm-parity-20261114/round-261/key-counterexamples.json)

同镜像 628 项 PostgreSQL／Redis 回归全部通过，含新增的 Key 分页用例。保留 148 条测试警告及 46 条退出时 Redis 客户端 `getpid` 析构诊断。固定参考的 34 种费用日志查询和 13 种鉴权对照全部通过，另有 35 组 Tag 和 11 组组织日报查询通过。冻结基线校验仍写着旧的 627 项，首跑记录保留，复核按实测 628 项和新增用例结论继续。[实库输出](../../management/testing/results/litellm-parity-20261114/round-261/formal/jobs/storage.fiKXZv/run.log) · [费用日志](../../management/testing/results/litellm-parity-20261114/round-261/formal/jobs/spend-compare.9CyGc3/comparison.json) · [Tag 日报](../../management/testing/results/litellm-parity-20261114/round-261/tag-queries/comparison.json) · [组织日报](../../management/testing/results/litellm-parity-20261114/round-261/organization/comparison.json)

真实 Java 会话撤销后，原网关 Key 仍留存，两条实际缓存键剩余 278520 ms 和 279289 ms。`/responses` JSON 和 `/v1/responses` SSE 请求均返回 JSON 400、无原内容、零上游发送、零费用、零 token。旧第 146 轮修复前对照在相同场景两条均为 200、带原内容，各记 15 token。候选逐笔失败审计对应同一组织、Team、员工、部署和可信 Tag，各相关日报增加两次失败，费用和用量不增。独立核验拒绝六个篡改反例。[真实撤销前后对照](../../management/testing/results/litellm-parity-20261114/round-261/formal/jobs/java-revocation.3GCxf6/java-native-priority-verified.json) · [六个反例](../../management/testing/results/litellm-parity-20261114/round-261/formal/java-counterexamples.json)

两项日报负载各用 12000 行，配对响应一致，性能门槛通过。单模型、多模型及 JSON／SSE 混合负载在并发 2、4、8 的门槛均通过，每组每侧结算 448 笔。[Tag 负载](../../management/testing/results/litellm-parity-20261114/round-261/tag-performance/comparison.json) · [组织负载](../../management/testing/results/litellm-parity-20261114/round-261/organization-performance/comparison.json) · [单模型](../../management/testing/results/litellm-parity-20261114/round-261/performance/single.json) · [多模型](../../management/testing/results/litellm-parity-20261114/round-261/performance/multimodel.json) · [混合](../../management/testing/results/litellm-parity-20261114/round-261/performance/mixed.json)

同镜像 PostgreSQL 两侧分别暂停 45.139、45.131 秒。公开与 Master 就绪均在恢复后的第 12 秒采样通过。候选先通过热 Key，参考先通过冷 Key，另一组各到第 20 秒采样通过。两侧各十次实际发送并结算 `0.260`，各七次拒绝均零发送、零费用、用量对象为空。每侧冷热 Key 的逐笔分布及失败分类仍有差异，严格门槛退出 1。[停库配对](../../management/testing/results/litellm-parity-20261114/round-261/formal/postgres-timed-recovery/comparison.json) · [已核验的同镜像证据](../../management/testing/results/litellm-parity-20261114/round-261/completed-core.json)

真实 Desktop 停止选中流后在 2785 ms 采样确认预算预占释放，后台流继续并完成。两条原线程均可续聊。Main 冷重启后读回历史零重放，原会话仍可显式续聊。[并发停止与冷重启](../../management/testing/results/litellm-parity-20261114/round-261/formal/product-BUDGET_CANCELLATION/replay.log) · [核心验收证据摘要](../../management/testing/results/litellm-parity-20261114/round-261/core-evidence.sha256)

六项真实产品联验通过，包括普通推理、退出、停止和续聊、历史归属与撤权、命令工具及 CSV。在途调岗费用仍记原 Team，新请求归目标 Team。真实 Java 重试等待时撤权后无第二次物理发送，并复验计数准备凭据期间撤权。CSV 覆盖空结果、字节一致、行数与字节上限，以及导出期间的权限变化。[六项独立核验](../../management/testing/results/litellm-parity-20261114/round-261/formal/verify-products.log)

七服务空库部署和清理通过。管理入口、网关 TLS 与就绪状态、预算 schema、Hook 单向 HTTPS 拒绝均验证。存量原地替换仍缺同源备份和独立财务证据。[七个健康服务及镜像](../../management/testing/results/litellm-parity-20261114/round-261/formal/deployment/status.log) · [空库检查](../../management/testing/results/litellm-parity-20261114/round-261/formal/deployment/smoke.log)

六组拓扑共 120 个请求样本。候选实跑与 SHA256 复核过的固定参考原始记录配对，实际发送与终态、每侧 200 笔费用及可信主体日报一致。全字段严格配对退出 1，涉及 19 个 `x-litellm-key-spend` 和 8 个供应商 `Set-Cookie` 头。各拓扑候选另写五个月度预算窗口，固定参考零行。可信 Tag 与月度窗口按现行合同保留，供应商 Cookie 过滤仍是未验收差异。[六组拓扑配对](../../management/testing/results/litellm-parity-20261114/round-261/formal/topologies/broad-comparison.json) · [独立核验部署、拓扑原始记录及费用](../../management/testing/results/litellm-parity-20261114/round-261/products-topologies-verified.json)

两种响应 ID 配置的 48 个终态样本完整 JSON 正文、SSE 帧、模型名及 EOF 错误均匹配。56 个严格样本的诊断 Tag 仍有合同差异。48 个失败审计字段控制和八个时序控制通过。配置和未配置默认 TTL 的两组各通过 24 个缓存用例，均无提前 400。[终态](../../management/testing/results/litellm-parity-20261114/round-261/after/summary.json) · [失败审计](../../management/testing/results/litellm-parity-20261114/round-261/formal/terminal-recovered-audit.log) · [缓存 TTL](../../management/testing/results/litellm-parity-20261114/round-261/formal/cache-ttl/verified.json)

Key 消费 TTL 过期前的六个 JSON 头逐字匹配。同批入账后 SSE 头均为 `0.05`。分批入账后候选为 `0.05`、固定参考为 `0.049999999999999996`，各自与实库一致且浮点位相差一个步长。每侧十笔费用共 `0.204`，主体日报与三个可信 Tag 匹配。[逐笔费用、消费头和存储浮点位](../../management/testing/results/litellm-parity-20261114/round-261/key-spend-default/verified-observations.json)

组织、User 和 Tag 月度额度的 18 个用例，两侧各 12 次实际发送、6 次零费用拒绝，总费用各 `0.312`。最终回读及可信 Tag 日报匹配。固定参考的八次组织、User 首次回读仍为前值，在 `5.212–5.986` 秒采样时均已匹配。PostgreSQL 提交回执丢失的四次发送严格配对通过，每侧四笔 `0.104`，候选待写归零。[月度预算回读](../../management/testing/results/litellm-parity-20261114/round-261/monthly-readback/verification.log) · [提交回执丢失](../../management/testing/results/litellm-parity-20261114/round-261/formal/jobs/postgres-commit-ack.YeMMBk/comparison.json)

Redis 断网和保持连接暂停时，两侧各故障请求均 503、零发送及零费用。恢复后约 0.1 秒及 10 秒的两次采样，候选 200、固定参考仍在 60 秒熔断窗口内返回 503，约 65 秒两侧均 200。两种场景各为候选结算 `0.104`、参考结算 `0.052`。严格配对均退出 1。[断网](../../management/testing/results/litellm-parity-20261114/round-261/formal/jobs/redis-recovery-window.equqUO/comparison.json) · [保持连接暂停](../../management/testing/results/litellm-parity-20261114/round-261/formal/jobs/redis-held-pause.f2dmbe/comparison.json)

跨版本 Redis AOF 积压实测 1,029 条，含一条坏记录。坏记录阻断推理且零发送，移除后 1,028 条有效记录入库，重复回放前后预算、费用和回执一致。生产原地替换仍需匹配备份和独立财务证据。[AOF 恢复及回放记录](../../management/testing/results/litellm-parity-20261114/round-261/formal/backlog-recovered-writer/verified-observations.json)

第 234 轮真实 SSE 读超时同镜像复验通过，两侧各十次实际发送及逐笔费用，总费用各 `0.170`。第 235 轮主动断开复验通过，两侧各八次实际发送，只收到 `response.created` 的两次均无费用行，其余六次各 `0.014`，两侧共各 `0.084`。独立核验已重算两个专项并拒绝两个篡改样本。[读至 EOF](../../management/testing/results/litellm-parity-20261114/round-261/attached-timeouts/replay.9S3lYD/parity.json) · [主动断开](../../management/testing/results/litellm-parity-20261114/round-261/detached-timeouts/replay.N35Kv0/parity.json) · [独立核验](../../management/testing/results/litellm-parity-20261114/round-261/timeout-evidence.json)

同镜像矩阵已执行并封存 319 个证据文件。正式续跑总控退出 1，已确认的故障和其他严格差异继续开放，第 7 节整体未验收。[报告](../../management/testing/results/litellm-parity-20261114/round-261/report.md) · [证据清单](../../management/testing/results/litellm-parity-20261114/round-261/section7-evidence.sha256)

### 第 262 轮正式镜像的 Redis 正常与读权限受限对照

2026-11-19。沿用第 261 轮正式候选 `5e483317`。Redis 正常时两侧 11 个公开请求逐笔匹配。实测只拒绝指定消费键读取后，固定参考在两条入口各提前拒绝一次，合计五笔费用 `0.130`，候选维持七笔 `0.182`。两条提前拒绝时，参考公开当前费用 `0.052`，逐笔和 Key 累计为 `0.026`。恢复读取后仍见该门槛的已报告差异。四个回放均清理通过，可信 Tag 日表分别与实际费用配平。严格配对退出 1，LED-09 保持开放。[报告](../../management/testing/results/litellm-parity-20261114/round-262/report.md) · [交叉对照](../../management/testing/results/litellm-parity-20261114/round-262/comparison.json) · [102 个证据文件](../../management/testing/results/litellm-parity-20261114/round-262/evidence.sha256)

### 第 263 轮 Key 列表缩减投影

2026-11-19。第 261 轮基线的两条新断言按预期失败。开发候选改为默认返回本页 Key 指纹字符串并保留显式全对象投影，13 条 PostgreSQL／Redis 定向回归和静态检查通过。四组缩减投影及原 13 组筛选、排序与页数对照均匹配。指纹搜索、单 Key 查询、全对象字段和页参数错误仍有差异。投影已在独立开发副本验证，待正式镜像复验。[报告](../../management/testing/results/litellm-parity-20261114/round-263/report.md) · [46 个证据文件](../../management/testing/results/litellm-parity-20261114/round-263/evidence.sha256)

### 第 264 轮正式镜像的补充实库和产品复验

2026-11-19。沿用镜像 `5e483317`。普通日界与闰日两组在实际发送、费用及 UTC 日表归档匹配，真实 Java 部门改名前后可信 Tag、预算和历史账务保持，改名过程零上游发送。Redis 无额度故障时两侧各九笔 `0.234`，严格目标读取触达仍不同。交换组织与员工预算的两组 PostgreSQL 暂停配对均完成，首次恢复采样、实际发送与费用、失败分类仍有差异。独立重算已封存。[报告](../../management/testing/results/litellm-parity-20261114/round-264/report.md) · [329 个证据文件](../../management/testing/results/litellm-parity-20261114/round-264/evidence.sha256)

### 第 265 轮 Redis 额度计数的只读观测

2026-11-19。固定参考正常组七笔 `0.182`，目标读取受限组五笔 `0.130`。两条有额度入口在受限时连续两次 422、零发送、零费用，每次 Redis 额度计数增加 `0.026`。权限恢复后缓存保留 `0.078`，两条 Key 的实库累计仍各 `0.026`。两组分别验证隔离账本、拒绝审计和清理，保持第 262 轮严格差异开放。[报告](../../management/testing/results/litellm-parity-20261114/round-265/report.md) · [独立核对](../../management/testing/results/litellm-parity-20261114/round-265/verified-divergence.json)

### 第 266 轮 Key 别名、用户和指纹搜索

2026-11-19。修复前仅新增搜索断言失败，开发修复后 13 条 PostgreSQL／Redis 定向回归及静态检查通过。按别名和用户的大小写不敏感子串、按 Key 指纹或别名联合搜索共 13 组，与固定参考的状态、成员、主体、顺序及页数一致，原有分页和缩减投影保持匹配。全对象字段、单 Key 详情及部分错误仍有差异，开发变更待正式镜像复验。[报告](../../management/testing/results/litellm-parity-20261114/round-266/report.md) · [证据](../../management/testing/results/litellm-parity-20261114/round-266/evidence.sha256)

### 第 267 轮 Master Key 指纹详情及分页错误

2026-11-19。开发配对确认现存、缺失和未知指纹三组状态与投影，以及页参数两种越界和非法值的 422 类型、位置和消息。复用原生脱敏格式，失败回包未回显非法值。13 条实库回归通过，覆盖归档回读、异常指纹及非 Master 拒绝。两侧零上游发送及清理完成，全对象字段及部分鉴权差异仍开放。[报告](../../management/testing/results/litellm-parity-20261114/round-267/report.md) · [156 个证据文件](../../management/testing/results/litellm-parity-20261114/round-267/evidence.sha256)

### 第 268 轮正式候选的 Key 查询和真实撤销

2026-11-19。镜像 `db4c6d1b` 的 Key 查询、缩减投影、搜索、详情和页参数复验通过。真实 Java 撤销后，两条 Responses 入口仍有热缓存，各返回 400、零上游发送、零费用、零 token。同镜像超时配对与产品联验完成，Redis 缺输入的两组缺证及其他严格差异按第 7 节登记。[本轮记录](../../management/testing/results/litellm-parity-20261114/round-268/report.md)

### 第 269 轮固定参考 Redis 额度写入追踪

2026-11-19。固定参考受限组 48 次真实目标读取拒绝，实际发送五次，费用 `0.130`。两条有额度入口各两次 422，在 Redis 先额外累加约 `0.026` 再预占 `0.04` 并完整退回，单次净增约 `0.026`。恢复读取后拒绝只发生预占和回退。两条 Key 的 PostgreSQL 累计各 `0.026`，缓存各 `0.078`，继续保留准入严格差异。[报告](../../management/testing/results/litellm-parity-20261114/round-269/report.md) · [写入独立复算](../../management/testing/results/litellm-parity-20261114/round-269/verified-writes.json)

### 第 270 轮 Key 全对象原生路由诊断

2026-11-19。第 268 轮镜像只读挂载原生路由诊断后，两侧实库回放均退出 0，零上游发送。首次核验引用了旧轮镜像标记，已保留原退出码及输入，使用正确镜像标记对同一批原始记录独立重算。41 个样本中 36 个完整匹配，15 组全对象差异消失，仍有重复别名及鉴权正文差异。正式候选的全对象分支继续开放。[报告](../../management/testing/results/litellm-parity-20261114/round-270/report.md) · [独立复算](../../management/testing/results/litellm-parity-20261114/round-270/verification-recheck/native-fields.json)

### 第 271 轮指定可信 Tag 额度键读取受限

2026-11-19。规则仅用于 Redis 对所选可信 Tag 额度键拒绝读取的窗口。正常与受限两组各 11 个公开样本与固定参考匹配，正常组每侧七笔 `0.182`，受限组每侧五笔 `0.130`。两条 Responses 入口各提前拒绝一次，连续及恢复读取后的拒绝也匹配。六次拒绝逐笔零上游发送、零实库费用、零 token。共四个隔离回放清理通过，六个篡改反例均被拒绝。准入兼容计数使用现有协调 Redis，按 Tag 与预算月隔离并随原缓存 TTL 到期，费用与用量由已有 PostgreSQL 账本统一结算。开发回放只读挂载修复，待第 272 轮正式候选复验。[报告](../../management/testing/results/litellm-parity-20261114/round-271/report.md) · [逐笔复算](../../management/testing/results/litellm-parity-20261114/round-271/raw-accounting.json) · [144 个证据文件](../../management/testing/results/litellm-parity-20261114/round-271/evidence.sha256)

### 第 272 轮正式候选

2026-11-19。将第 271 轮已验证的额度补丁冻结为 `9b22855e`，正式镜像 `63135e16` 已构建并通过审计。Redis 缺输入夹具延长断网前可信 Tag 日报等待，门槛仍需读到完整的 `0.026`。指定键正常组的候选侧采集通过，参考侧在宿主机磁盘空间耗尽时中断。[本轮记录](../../management/testing/results/litellm-parity-20261114/round-272/report.md) · [第 7 节分项](#第-272-轮正式候选-63135e16-分项结果)

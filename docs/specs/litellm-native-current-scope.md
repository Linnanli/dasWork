# LiteLLM 现行范围与文档入口

2026-11-05 最新来源/构建接续：见[本批记录](litellm-person-source-and-build-development-20261105.md)。固定原生 User 统计缺发生时归属，完整人员未接入；前端 Dockerfile 新增原生 pnpm 缓存，中断后离线补查通过，完整构建第 6 轮实际复用 1323 个包仍下载失败，镜像产物/启动未验。预算关闭按用户“暂不修复，仅保留证据”暂停相关修复及依赖场景；凭据 DELETE 授权状态不变。未改业务口径、TLS 或共享部署，各轮不与下方历史通过混算。

2026-11-05 前批 writer 分支：见[独立验证记录](litellm-writer-branches-development-20261105.md)。第二轮选定分支同次通过六类日表聚合、迟到及 PostgreSQL 锁失败后 Redis Tag 恢复；首轮探针漏传组织参数的失败保留。使用合成回调载荷与真实独占 PG/Redis，无模型请求、日志插入或管理端整链；原生日表保留 UTC 开始日期，不能当作上海自然日。完整人员聚合、全部历史受权来源、完整 writer 与正式验收继续开放。生产业务代码未改，预算关闭及凭据 DELETE 的授权状态保持。

2026-11-05 前批预算/构建接续：[当前驱动诊断](litellm-continuation-development-20261105.md)用 Node 执行同一助手，实际复现原生 422 后 `failed/systemError`、关闭凭证缺失；最小修复待本轮授权，未实施。实际双 Native 首轮停在就绪；第 2 轮完成双进程/共享 Redis、原 thread/Key 双侧预热及首节点 422 零上游，下一请求被执行准备阻断，第二节点拒绝和双方恢复未验，整组失败。原生产前后端 Dockerfile 本批仍失败于外部下载，未产出镜像。本机候选旧服务停止不能证明存量排空，统计和历史异常仅完成有界来源核对；三阶段状态见接续记录，不覆盖下方原 12 组及开关通过范围。

2026-11-05 原生能力开关最新决定：用户授权先启用网页搜索（`cached`）、稳定多代理和 Apps，LiteLLM 专项管理延期至 [#5](https://github.com/Linnanli/dasWork/issues/5)、[#6](https://github.com/Linnanli/dasWork/issues/6)、[#7](https://github.com/Linnanli/dasWork/issues/7)。通过原生启动参数保留旧聊天固定配置兼容；真实锁定 app-server 配置/线程检查、完整 Desktop 基线和最终构建已通过，外部服务和正式能力未验。实现与本批验证状态见[开发记录](native-capability-switches-development-20261105.md)。网页搜索“是否恢复开关”不再待确认，历史暂停描述保留原语境。

2026-11-05 当前进度：用户授权的[统一原生执行](native-execution-unification-plan-20261104.md)已完成开发和本机验收，12/12 组实际场景完整通过，包含最终双对话 Stop 第 4 轮、Goal/steer、Git、压缩、终端/MCP 和安全撤销。最终默认 Desktop 测试退出 0，3697 通过、3 项原有跳过，后续合约 47/10/35 项通过，构建/类型/lint 通过。终端归属、创建/关闭竞态、账户遮挡与持久对话 Stop 不再待确认。该结论仅覆盖本次统一执行的本机范围，LiteLLM 全包、正式部署/计费及发布未完成；具体剩余项和证据边界见[进度核对](litellm-progress-review-20261105.md)。

以下 2026-11-04 及更早摘要保留原轮次语境，其中“Stop 待确认”“当前完整默认测试未通过”已由上方新证据接续；历史失败与原日期保持。

2026-11-04 MIG-12 当前单元基线：[本批记录](litellm-mig12-baseline-stability-development-20261104.md)已修复图片测试固定 20ms 等待的竞态，并为既有稳定性入口补阶段/轮数参数；生产业务代码未改。第 1 轮同一输入完整 unit 项目及七个真实 Git 文件合计 3825 通过、3 项原 opt-in 跳过，2775 份运行输入保持，改动文件 lint 零错误/警告及渲染端类型检查通过。原 2026-11-03 各轮失败和日期保持；本批不是默认完整 npm test，也不替代实际 Stop、生产镜像或正式验收。整体目标未完成。

2026-11-04 MIG-11 生产构建补验：[两轮记录](litellm-mig11-production-build-development-20261104.md)均未通过，后端停在 Docker Hub token 下载超时；前端首轮连接重置、第二轮到达原定 20 分钟截止时间，均未进入应用编译，未生成生产镜像。短连通性 200 不能替代完整构建，也不能将其写成 Docker 全局不可用。9 份部署输入、原 28/8 容器与 Git 暂存区保持；两项诊断字段错误及原结果保留并明确修正。Stop 相关修复继续待确认，原 profile 聊天/注销通过结论保持，整体与正式验收未完成。

2026-11-04 当前接续：[双对话 Stop 测试记录](litellm-native-stop-isolation-development-20261104.md)第 3 轮已越过启动、原 Key 登录和正常聊天，7 检查点同次通过至双原生流并发；界面 Stop 后未发出 `turn/interrupt`，未获得目标 interrupted，显示停止结果未知，整组失败。源码定位持久对话取消只释放本地连接，相关生产修复按用户原要求待确认，未擅自实现。原第 1/2 轮失败分别保留；本轮运行中构建及原 28/8 容器身份/状态/端口保持，专属资源已清理。生产 profile 聊天/注销第 4 轮独立通过，整体及正式验收未完成。

2026-11-04 MIG-11 当前配置修复：[网关身份接线记录](litellm-mig11-profile-wiring-development-20261104.md)已按用户授权补齐必填 `ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID`、生产 Compose/profile、环境示例和测试入口，保留原注册及 LIVE 归属校验，不选择列表首项。6 项 Spring 测试、4 项 Compose 配置检查及后端打包通过；最新第 4 轮生产 profile 实际正常聊天、页面注销和原 Key 清理的 8 个检查点同次通过，运行中构建与源码封存匹配，原 28/8 容器身份、状态及端口保持，本轮专属资源已清理。第 1/2 轮 Docker 预检查超时及第 3 轮服务启动超时保留，旧超时原因未追认。严格 OpenSSL 3/TLS、模拟许可/本地合成上游、零付费；共享切换和正式验收未完成，原三个业务待确认项继续暂停。

2026-11-04 MIG-03/12 当前手动 MCP 联验：[手动 MCP 三阶段记录](litellm-mig12-mcp-tools-development-20261104.md)第 3 轮 1 项、13 检查点同次通过：现有 Main/preload 配置、实际只读回显及受控错误、刷新/Main 冷重启读取零重放、MCP 不可用时原线程和新对话普通聊天均完成，原 Key/两端期限保持，旧执行表零写入。前两轮配置失败及原日期保留，下层原因仍未完全解释，不追认修复。测试类型/定向 lint 通过，严格 OpenSSL 3/TLS、当前构建及原 28/8 容器保持；仅测试增量、零生产改动、零付费，完整链路和正式验收未完成。生产 profile 接线已获授权，后续进展以上方最新记录为准；原三个待确认事项继续暂停。

2026-11-04 MIG-11 前批正常会话联验（授权接线前）：[生产 Compose/profile 会话记录](litellm-mig11-profile-session-development-20261104.md)第 3 轮整组失败，已通过实际员工、原生预算主体、Provider/模型资格与授权及 Desktop 登录 Key 就绪的 5 检查点；聊天停在 Bootstrap 配置读取。该批定位了生产 profile 漏接既有 gateway-service-id 的配置缺口；当时未应用提案，后续授权和接线进展以上方最新记录为准。前两轮数据库引导竞态失败保留并修正测试夹具；严格 OpenSSL 3/TLS、构建及原 28/8 容器保持。正常聊天/注销、共享切换及正式验收未通过；原三个待确认事项继续暂停。

2026-11-03 L11 当前决定及实现：已恢复 Git 一次性工作流，新方案选定正向、故障及竞态实际联验通过，最终保护修正后 86 项 Git 回归和实际故障组复验通过；完整单元集合尚未同轮全过，详见[实施记录](git-one-shot-workflow-development-20261103.md)。旧生成历史、原结果查询及回填入口已退出；以下 Git 批次保留原日期与范围，旧查询缺口不再等待旧方案修复，也不转记旧失败为通过。

更新：2026-11-04。当前结论：新链已分批接通，整体及正式验收未完成。终端归属、创建/关闭竞态和前批鼠标布局已修复并取得对应验证，见[宿主工具当前记录](litellm-mig12-host-tools-development-20261103.md)；Git 已按授权恢复[一次性工作流](git-one-shot-workflow-development-20261103.md)，旧查询不再待确认。最新[严格 TLS 与运行时接续](litellm-mig12-runtime-validation-development-20261103.md)中 Goal/steer 第 6 轮及压缩第 2 轮分别整组同次通过；通用夹具已迁移企业登录/V2/V3，恢复项、插件页、工作区菜单及宽度切换分别定向通过，完整集合仍有企业网页搜索边界。发布 smoke 已迁移企业受权入口，真实 R01–R06 未验。最新 [L16 更新/恢复](litellm-l16-provider-recovery-development-20261104.md)第 4 轮选定本机整组通过，覆盖实际新凭据、未知回执、原 Key 同步后停用拒绝及所选恢复；前三轮原失败保留，完整故障矩阵和正式部署未验。前批[认证诊断](litellm-native-auth-diagnostics-development-20261104.md)补脱敏分类；最新[请求阶段关联](litellm-native-auth-correlation-development-20261104.md)中实际最小桌面第 1 轮同次通过，4 次助手退出全部早于建线程返回，后续聊天 Bearer/200。受控安装时序第 2 轮独立通过首 turn 未装 Key/400、安装原 Key 后下一 turn 200，首轮错误阶段断言失败保留；生产零改动。初始 HTTP 400 已定位为无 Key 请求，原助手具体触发仍缺证，不追认修复。最新 [L15 默认/启用并发](litellm-l15-default-concurrency-development-20261104.md)第 3 轮选定实际整组通过：默认竞争、真实页面、停用清默认、并发显式恢复及默认不授予权限，原 Key/双方原期限保持；前两轮失败独立保留，完整启停/故障矩阵未全验。最新 [MIG-08 实际竞态/未知](litellm-mig08-deletion-concurrency-development-20261104.md)第 2 轮独立模型组通过；第 1 轮模型/凭据整组失败，受控 Runtime 的 managed 凭据 DELETE 白名单遗漏待用户确认后修复，相关凭据后续暂停；前批旧镜像正向通过保留原范围，不能标整包完成。业务依据是[已确认决定](litellm-integration-business-logic-review-20261028.md)；三个阶段及其余任务见[执行计划](litellm-a04-implementation-plan.md)。各原失败和证据日期保持，完整 AC-05、CNY、多实例、部署及正式条件继续开放。

2026-11-04 MIG-03 当前接续：[冷重启历史与续聊](litellm-native-cold-desktop-development-20261104.md)在助手 Node 模式修复后的当前构建上，第 1 轮 9 检查点同次通过：刷新/冷重启只读零推理、原线程续聊及原 Key/各自期限保持，0 次助手超时，零旧表写入。企业目录与原生 model/list 明确分开；不覆盖历史首聊天 400、双 Native 整组、前批完整基线失败或正式验收。预算 failed/systemError、managed 凭据 DELETE 及企业 web_search 原确认事项继续暂停。

2026-11-04 MIG-03/09 前批接续：[初始化及助手执行模式](litellm-native-initialize-development-20261104.md)已补 initialize 观测并修复无凭据冷读的 Electron Node 模式；相同局部 model/list 从约 12 秒/4 次助手超时降至约 831 毫秒/0 次超时，98 项创建/恢复测试通过。实际双 Native 第 6 轮在修复前仍失败：握手已成功，随后认证超时；预算 failed/systemError 无法生成关闭凭证的业务收口修复已暂停待确认。未宣称修复后整组、历史首聊天 400 或正式验收通过；前批证据与通过范围保持。

以下 2026-11-03 前批摘要保留当时的失败和验证范围；其中“待确认”不覆盖上方当前结论。Git 旧查询路径已退出，终端和 Goal 读取已获授权修复，不能将原提案继续列为当前待确认项。

2026-11-03 MIG-03/12 宿主工具增量待确认：独立 `HOST_TOOLS` 三轮整组失败，第三轮正常按钮键盘激活创建终端、action 成功且原生 `read_thread_terminal` 成功执行，却返回无终端；已定位原始会话/原生 thread 的终端归属不一致，Main 最小修复待用户确认；第二轮鼠标入口被账户按钮遮挡，布局修复也待确认。无生产改动；附着读取成功、刷新/重启和后续场景未验，前批通过结论保持，Goal/Git 继续待确认，完整 AC-05/CNY/多实例/正式验收仍开放，见[本批记录](litellm-mig12-host-tools-development-20261103.md)。

2026-11-03 MIG-03/12 原生命令工具增量：独立 `COMMAND_TOOLS` 第 2 轮 1 项、13 检查点同次通过实际命令允许一次/拒绝零执行、审批中刷新及结束后刷新/Main 冷重启零重放、随后明确续聊，原 Key、thread、工作区和各自原期限保持，六张旧执行链表零写入。第 1 轮最后普通续聊因合成夹具误消费历史拒绝结果失败，原失败及仅夹具修复保留；无生产改动。Goal/Git 缺口继续待确认，宿主工具/压缩、完整 AC-05、CNY、多实例及正式验收仍开放，见[本批记录](litellm-mig12-command-tools-development-20261103.md)。

2026-11-03 MIG-03/12 Goal/steer 增量待确认：独立 `GOAL_STEER` 三轮整组失败，第三轮同次通过初始聊天和原 turn 引导的 8 个累计检查点；Goal 已设置并启动原生 turn，但历史适配器的可选能力误报使读取返回 `unsupported`，生产最小修复待用户确认，后续编辑/连续执行/刷新/重启未验。第二轮初始 HTTP 400 根因仍未定；只补测试，无生产改动。前批通过结论及 Git 待确认缺口保持，模拟许可/合成上游不证明 CNY、多实例或正式验收，见[本批记录](litellm-mig12-goal-steer-development-20261103.md)。

2026-11-03 MIG-03/12 长执行及排队增量：独立 `LONG_QUEUE` 第 1 轮 1 项、18 检查点同次通过单次活跃流 306.309 秒、实际页面排队续聊、普通续聊和 Renderer 刷新/Main 冷重启读取零补发，原 Key、原 thread 及各自原期限保持，六张旧执行链表零写入。只补测试，无生产改动；模拟许可及合成上游/用量/价格，完整 AC-05、CNY、多实例及正式验收仍开放。Git 查询缺口仍待确认，见[本批记录](litellm-mig12-long-queue-development-20261103.md)。

历史范围（2026-11-03，已由一次性方案接续）MIG-12 Git 边界增量：第 1 轮测试启动环境标志丢失已修正；第 2 轮初始实际聊天通过，发送前取消后原查询报 `thread not loaded`，整组失败，终态边界/刷新/重启及最终 Git/Key 断言未执行。只新增测试，生产修复已按用户要求停止待确认，具体最小方案见[本批记录](litellm-mig12-git-races-development-20261103.md)。前批通过结论保持，本批未通过，正式验收未执行。

前批 2026-11-03 MIG-12 Git 取消/未知增量：独立 `GIT_FAULTS` 在实际部分文本到达后验证页面取消及本测试 app-server 进程中断，分别保留取消/UNKNOWN 原编号；第 2 轮 1 项、14 检查点同次验证两笔均未暂存、提交或展示半截主题，原结果查询/刷新/Main 冷重启零重发、原 Key 与各自期限保持及随后聊天。只补测试，无生产改动；模拟许可/合成上游，完整 Git 故障、CNY、多实例及正式验收仍开放。见[本批记录](litellm-mig12-git-faults-development-20261103.md)。

前批 [MIG-12 当前会话 Git](litellm-mig12-git-session-development-20261103.md)已补实际桌面验证入口：第三轮 1 项同次通过生成/隔离仓库提交、原编号查询、Renderer 刷新及 Main 冷重启零补发/零再提交、原 Key 和各自期限保持及随后聊天。前两轮刷新弹窗、冷启动自动选中假设失败保留；仅调整测试等待及显式选择原聊天，未改生产。模拟许可/合成上游、零付费，完整 Git 故障、共享部署、实际 CNY 和正式验收仍开放。

前批 [MIG-11 原生部署实际启动](litellm-mig11-native-deployment-start-development-20261103.md)交付独立测试入口，复用前批可选 profile/Compose 和现有 JAR，第三轮同次通过实际启动、凭据加密落库核对、物理 mTLS 及未知会话拒绝；前两轮测试错误保留。未模拟许可、未调用模型，测试资源已清理，共享部署未切换；正常会话发 Key、实际许可/CNY、完整部署证明、新链及正式验收仍开放。前批[部署接线](litellm-mig11-native-deployment-wiring-development-20261103.md)的 4 项 Spring 配置测试和最终 19 项 Compose 检查保留原范围，不重复计数。

最新[历史日志入口增量](litellm-mig09-history-entry-development-20261102.md)：正常 Web 企业/部门管理员已接独立“历史日志”菜单，复用原有 GET、日期及筛选，不依赖员工当前人员详情。移出员工可按业务编号查询仍受权的原部门历史；详情 404 提供固定员工跳转，不开放当前人员资料。开发已交付，选定本机验收分轮通过：合成日志受权/调岗入口、实际 writer 后普通调岗原历史及页面响应分别验证；原失败保留。完整人员聚合、全部历史及正式验收继续开放。

前批[受权历史增量](litellm-mig09-scoped-history-development-20261102.md)：复用独立日志及人员详情，在分组/分页前按原直属 Team、对应 Tag、企业与当前有效部门管理授权共同过滤，不增加历史账本或采集链。该批已接当前可查看员工的人员日志页；移出员工入口由上述后续增量推进，完整人员聚合和全部真实历史仍开放。本机后端/前端检查、第三轮 5 项页面回归及第四轮实际 writer/受权查询分别通过，正式验收未执行；完整状态以实施计划为准。

前批[金额兼容增量](litellm-mig09-amount-compatibility-development-20261102.md)：原生金额直接十进制读取、保留原值，前端统一 8 位 HALF_UP 与原值提示；选定实际 app-server/writer → 原生 API → Java → 页面同次通过。前批[每日 writer/私有统计入口](litellm-mig09-day-boundary-development-20261102.md)八轮失败保持；本轮解除其金额解析导致的概览 UNKNOWN，并同次核对原生日标签与日志上海日期 2/1。使用受控时钟、合成上游/价格和模拟许可，上海日聚合、真实 CNY、完整 writer、多实例及正式验收仍未完成。完整状态以实施计划为准。

最新 [MIG-10 实际 writer CSV 联验](litellm-mig10-writer-csv-development-20261102.md)已完成选定实际 writer 日聚合经私有 HTTPS 入口、Java 公共接口及两种浏览器下载的同次字节核对；前两轮失败保留，第三轮 1 项通过，正式未验。未新增生产接口或统计落库。

前批 [MIG-04 原 Key 收窄后最终迁移失败](litellm-mig04-restricted-transfer-development-20261102.md)验证增量已交付；本机第 1 轮双客户端选定整组同次通过，正式未验。生产同步及原 Key 合同保持。

最新 [MIG-04 Desktop 模型目录刷新](litellm-mig04-model-catalog-refresh-development-20261102.md)已按用户确认实现，手动刷新复用现有只读接口、失败清旧值并丢弃迟到响应，由用户明确重新选择。第 1 轮实际三客户端安全撤销及重置改密选定整组同次通过，包括改密后页面刷新目录和 app-server 推理；正式未执行。Desktop 全量第二轮 3757 通过、5 项 Git 超时、3 跳过，7 项定向复核（覆盖这 5 项）及剩余基线脚本另轮通过，不记为全量同次通过。前批三轮失败保持，首次目录读取故障的根因仍待定位。

前批 [MIG-04 安全撤销及重置改密](litellm-mig04-security-revocation-development-20261102.md)的测试接线和静态检查完成；当批实际三轮失败，第三轮在改密后目录为空处中断，本批独立修复及复验，不改写旧结果。

前批 [MIG-04 授权页面刷新](litellm-mig04-grant-refresh-development-20261102.md)修复已实现，静态及构建通过，第 1 轮 7 项响应夹具通过，实际双客户端第 5 轮 1 项选定整组同次通过，前四轮失败保留、启动及调用未完成原因待核实，正式未验。沿用现有读取接口，业务授权和会话同步同轮更新，旧响应不回填；同步来源故障仍可管理当前业务授权。

2026-11-04 MIG-09 前批缓存增量：[双 Native/共享 Redis](litellm-native-multi-cache-development-20261104.md)隔离测试已接，五轮整组均失败。第 4/5 轮首节点预算 422/零上游后，下次新进程两次认证命令超时，第二节点该步无 HTTP、恢复未执行；双节点预热及原 Key/thread/期限、原 Budget/周期保持仅是各原轮已完成部分。CREATED 无 thread/turn RPC 不证明 initialize 未发生，具体卡点仍缺证。严格 TLS、生产零改动、模拟许可及零付费；本机整组、Redis 故障/并发与正式均未通过，不拼成完整链。

2026-11-04 MIG-09 前批迟到 ACK 增量：[跨 Java worker 真实迟到 ACK](litellm-mig09-late-ack-development-20261104.md)第二轮所选整组同次通过：真实成功响应返回后暂停原 sender，peer 自然接管；ACK 落库后由 peer 新 RECONCILE 完成，旧线程恢复未覆盖，同主体再次明确调额通过。原 claim／Budget／周期保持、零自动重发，首轮完成观察超时独立保留且不认定唯一根因。仅测试／文档变化，模拟许可、严格 TLS、零模型／付费调用；原生多实例、完整 EB/MF 及正式仍开放。

2026-11-04 MIG-09 前批无 ACK 租约增量：[双 Java worker 在途租约](litellm-mig09-worker-lease-development-20261104.md)第二轮两阶段及旧 scheduler 恢复证明同次通过；真实租约自然到期，同一 outbox 的 worker 更换、fence／attempts 从 1 到 2，迟到提交和旧进程暂停／恢复均不重发或覆盖新结果。原 claim／基线／周期保持、无 ACK 均 UNKNOWN，独立调额由恢复的原 worker 成功完成。首轮重启端口等待失败与准备失败保留，生产零改动、模拟许可、零模型／付费调用。真实迟到成功 ACK、原生共享缓存／多实例、完整 EB/MF 及正式继续开放。

2026-11-04 MIG-09 前批原生进程崩溃增量：[原生预算进程崩溃联验](litellm-mig09-native-crash-development-20261104.md)第二轮两阶段组同次通过，分别在真实提交前及提交后回执前终止自有 Native 容器；重启并经真实页面完成新的核对后，原 claim／基线／周期保持、无 ACK 均 UNKNOWN，每笔一次进入写入且零重发，新调额继续受阻。首轮等待不足的失败及原证据保留，仅测试和文档变化。跨 Java worker 在途租约、共享缓存／多实例、完整 EB/MF 和正式仍未关闭。

## 1 文档职责与当前结论

| 文档 | 唯一维护内容 |
| --- | --- |
| [业务审查](litellm-integration-business-logic-review-20261028.md) | L01–L23、S01–S05 已确认决定及其理由，不重新讨论 |
| [接入架构](litellm-integration-architecture.md) | 组件职责、信任边界和主要数据流 |
| [详细设计](litellm-a04-detailed-design.md) | 配置、价格、资格、启停及删除流程 |
| [预算设计](litellm-enterprise-budget-design.md) | 主体、周期、原生执行及查询边界 |
| [管理前端设计](litellm-management-frontend-design.md) | 页面、字段来源、角色权限及 MF 验收范围 |
| [接口合同 T01](litellm-a04-t01-contract-checklist.md) | 目标接口输入、输出、异常、兼容和合同验收 |
| [执行合同](litellm-execution-proof-v1.md) | 会话 Key、Hook 准入、Main 中断与恢复 |
| [功能接口映射](litellm-a04-feature-api-mapping.md) | 现有代码与原生 API 的复用及缺口 |
| [执行计划](litellm-a04-implementation-plan.md) | 当前任务、依赖、三个交付阶段及验收清单 |
| [旧链路退出方案](litellm-legacy-exit-plan-20261030.md) | 按代码核对的退出对象、存量处理、切换顺序和删除条件 |
| [性能设计](litellm-native-performance-design.md) | 简化后的性能责任与受影响验证，不恢复旧准入 |

当前唯一结论：业务规则已确定；代码迁移、新链路本机验收及正式验收尚未完成。2026-10-31 按用户指示采用 LiteLLM 的会话有效期方案，默认 24 小时、同一时长分别计时，撤销精确同刻到期及相应原生兼容补丁要求。K/H、PF、L11 的既有本机结论保留原环境和功能范围，不能转记为 24 小时会话 Key、新 Hook、直接保存或原生导出已通过。开发、技术核实、验收分别列项，不列为业务待定。

## 2 本期交付

- 完整企业桌面、工作台、Goal/steer、审批、恢复及既有 skills/plugins/MCP/宿主工具。模型推理经 Main → AI-free client → Codex app-server；不得修改受保护 app-server 或新增模型客户端。
- Java 管身份、组织、D01 授权计算及原生同步；LiteLLM 管模型权限、Key 认证、计费、预算和限流。Hook 仅向 Java 核对账户、登录会话及 Key 归属，不逐请求重复模型权限判断或添加零授权检查。
- 员工＋客户端登录会话一个 Virtual Key，允许多个获授权模型、跨对话复用。正常 Desktop 会话与 Key 使用同一服务端时长配置，默认 24 小时（86400 秒），各自在签发/创建时计算到期；不要求两个 expiresAt 精确相等，不增加绝对到期兼容补丁。成功登录后立即创建并交付，不续期；重试沿用原会话和已创建 Key 的期限，不重建或更新 duration 延寿。配置调整只影响新会话，既有会话及 Key 保持原期限。具体合同见[业务审查第 5.2–5.3 节](litellm-integration-business-logic-review-20261028.md#52-当前登录时效与续期现状)。
- 组织、Team、Tags 或授权变化按原地更新现有 Key 实施。2026-10-31 明确：若实际核实发现更新不能满足具体场景，停止相关开发，说明证据并提交替换 Key 设计，待用户确认后再实施；替换不列为本期默认开发/验收项。同步失败报错、管理员重试；旧权限可能继续有效，不因此使会话失效。超时/部分成功先查询现状再完成剩余操作。
- 2026-11-01 明确：普通调岗不递增 `auth_version`，保留数据/组织版本并复用 D01 与现有服务更新全部受影响的有效会话 Key，保持会话、Key 身份/秘密和各自原期限。需要清理旧 Team 成员时，先确认相关 Key 已迁出或完成安全清理，避免原生 `/team/member_delete` 删除仍需保留的 Key；失败/未知/部分成功不提前移除成员。四条规则及验收边界统一见[业务审查第 5.8 节](litellm-integration-business-logic-review-20261028.md#58-组织授权变更及同步失败重试2026-10-30-已确认)，实际交付及分阶段验收统一见[实施计划](litellm-a04-implementation-plan.md)。
- 退出撤销当前会话及 Key；禁用、密码重置、本机恢复按既有规则撤销全部相关会话及 Key。Main 得知失效或用户停止时经 app-server 中断；单对话停止不撤销共享 Key。
- 单模型人工维护人民币价格，复用原生费用日志；凭据由 Java 直接保存到 LiteLLM，允许管理员覆盖。配置保存、基础可用性、启用和费用状态分别展示。
- 模型启用按当前部署的原生 `/health` 基础检查及必要业务条件接线；停用后的模型由管理员确认删除，凭据仍有模型绑定时禁止删除，解除绑定后手动删除。
- 原生多层预算、零预算与不限额区分；基础统计、常用图表、独立原生日志及原生 CSV 导出，组织权限由 Java 管理。
- 2026-11-02 金额决定：Java 在统计 JSON 读取边界直接按 `BigDecimal` 有界解析，兼容科学计数法及原生浮点尾数，以原值字符串返回，不新增统计落库；前端统一最多 8 位小数 HALF_UP、小额非零不显示零，完整返回值可查看，排序/合计/均值使用未舍入值。预算输入/写入及必要观测记录、权限/版本/并发保护和原生 CSV 不变；原生累计精度仍由 LiteLLM 负责。具体职责见[业务审查第 7.3 节](litellm-integration-business-logic-review-20261028.md#native-statistics-amount-decision)，只读适配和展示已交付，选定本机结果见[金额兼容增量](litellm-mig09-amount-compatibility-development-20261102.md)，正式验收未执行。
- 企业缓存 token 和模型名/模型组/Provider 分组、排行及日明细已复用同次受权聚合接线，见[统计增量](litellm-mig09-statistics-groups-development-20261101.md)。部署分组已使用独立原生日志的 `model_id` 接线，覆盖业务分页前全部受权匹配记录，并明确为当前日志筛选参考，开发/本机/正式阶段见[日志部署增量](litellm-mig09-log-deployments-development-20261101.md)；不将日志条数与日聚合混算。企业管理员的人员详情已复用该接口并固定员工，见[人员日志增量](litellm-mig09-person-logs-development-20261102.md)；部门管理员受权直属部门日志子集已接，独立历史入口见[入口增量](litellm-mig09-history-entry-development-20261102.md)；完整人员日期聚合仍未接通。[实际 writer 联验](litellm-mig09-log-writer-development-20261102.md)第一轮已在真实 Desktop/app-server 推理后核对原生记录、Java 与人员页面，未插入日志；使用合成上游/价格和模拟许可，仅覆盖选定正向路径。真实供应商 CNY、完整 writer 分支、组织聚合上海日界及完整新链继续核实和验收；缓存 token 不等于调额缓存传播，不恢复延期的页面说明。
- 调额原生写入成功回执已确认、发送结束且回读匹配后完成并释放调额占用，缓存未知不阻止后续明确调额；保留权限/版本/并发保护及未知写入原编号核对，不自动重发。成功只提示“额度已更新”；本期不做缓存弹窗、页面帮助、详情或同步状态展示，不宣称全实例已生效。缓存清除和广播复用 LiteLLM，实际部署效果另验，不增加 Java 缓存确认流程。业务决定见[审查第 6.4 节](litellm-integration-business-logic-review-20261028.md#64-调额完成与缓存边界2026-11-01-已确认)，实现条件见[预算设计](litellm-enterprise-budget-design.md#31-调额操作完成)。本轮运行时及页面已接线，选定实际下调/恢复整组通过；开发、本机及正式边界见[预算完成记录](litellm-mig09-budget-completion-development-20261101.md)，最新[三级预算矩阵](litellm-mig09-budget-matrix-development-20261101.md)补验企业/员工/三级部门及正消费下零值/REMOVE 和恢复；最新[预算恢复联验](litellm-mig09-budget-recovery-development-20261102.md)第三轮修复实际回执的对象类型绑定后，分别通过页面夹具及实际原生回读/ACK 故障、Java 重建、页面核对和并发；已知 ACK 可完成，丢 ACK 保持未知且不重发。后续[受控月界联验](litellm-mig09-budget-cycle-development-20261102.md)第三轮复验实际注册重置任务、关联消费清零、周期推进及实际 app-server 迟到 writer，原 Key/期限保持；只控制任务时钟，第一轮夹具失败独立保留。最新[整体服务日历受控跨月](litellm-mig09-calendar-development-20261102.md)第三轮同次补验原生消费/重置/迟到 writer、Java 当前周期切换及管理页面调额，原 Key/期限保持；服务时钟持续走时并统一前拨，Main Date.now 仅测试注入，前两轮失败保留。后续[原生进程崩溃联验](litellm-mig09-native-crash-development-20261104.md)第二轮同次补验提交前／实际提交后无回执的重启及页面核对，均保留 UNKNOWN／原 claim 且零重发。后续[双 Java worker 租约联验](litellm-mig09-worker-lease-development-20261104.md)第二轮选定自然接管、迟到提交及旧进程恢复同次通过。后续[真实迟到 ACK 联验](litellm-mig09-late-ack-development-20261104.md)第二轮所选完成、旧线程恢复及再次调额同次通过；丢 ACK 仍按既定规则保持 UNKNOWN。完整新链、自然月、原生共享缓存/多实例及正式条件仍未验完。

## 3 取消、合并与延期

| 类别 | 内容 | 处理 |
| --- | --- | --- |
| 取消 | 请求登记、逐请求 Main 签名、多阶段确认/发送许可、任务次数/累计期限/连续失败额外限制 | 移除专用协议、状态和调用依赖，保留请求 ID、日志、服务间及本机助手认证 |
| 取消 | 默认任务/generation Key、五分钟轮换、周期候选交接及为保持 Key 有效而设置的刷新 | 改为会话 Key；不启用原生自动轮换替代 |
| 合并 | L03 并入 L02；S05 纳入 L23 | 不单列价格冻结平台或重复验收出口 |
| 取消的本期要求 | 每次改价新 deployment、严格在途旧价冻结及专项实验；凭据保存预登记/同值恢复；新持久 CSV/自定义列 | 按退出方案解除依赖，既有记录和证据保留 |
| 取消 | L17 在线自动物理删除、扫描和排空编排 | 不列延期或未来待办；L18 也不建设自动退役平台 |
| 延期 | L12/L13、S02、A09、L16 复杂历史版本回退 | 不继续开发、产品化或专项验收；解除核心功能对其强依赖，保留组件/历史及存量清理 |
| 延期 | 调额缓存说明 | 后续放在页面帮助或详情中；本期不开发或验收该说明，不增加成功弹窗、缓存同步状态或确认流程；实际预算执行验证继续保留 |
| 不列本期交付 | 独立 Key 诊断界面 | Key 仅后台关联，必要撤权、中断、错误记录和清理继续保留 |
| 既有延期/排除 | A11 正文及完整采集、完整重试、业务端到端百分位、独立设备/OS/进程证明、AGT/治理产品/制品平台/SLO | 不据缺失补建平台；Lens 只是 A09 后续候选 |

## 4 历史与发布边界

2026-10-21 的“只清理”、PF/K/H 的阶段出口及早期 M/T/X 计划只描述原日期范围。整理前全文见[范围历史快照](litellm-native-current-scope-history-20261030.md)，其他历史快照与 ADR 的适用关系见[统一 ADR](../adr/2026-10-30-litellm-confirmed-business-alignment.md)。不修改原报告结论、SQL 迁移字节、签名向量或已保存数据。

固定参考 core 1.106.0、enterprise 0.1.76；正式许可、真实供应商 CNY、预算及实际部署条件独立验收。AT-PIPE/AT-BUNDLE 等适用发布门禁保持，未取得独立进程证明不标通过。2026-10-30 文档整理阶段仅改文档；2026-10-31 已按用户 /goal 进入代码开发及必要隔离验证。共享/生产部署未切换，付费测试仍受原累计上限及资格条件约束。

2026-11-01 MIG-11 本批增量：历史报告激活/回退和三个旧工作者未发送任务已停止推进，原成功回执、已发送未知结果核对及必要清理保留；[开发记录](litellm-mig11-legacy-consumers-development-20261101.md)分别记录生产工作者、当前配置及历史夹具的检查。默认 24 小时方案不变；MIG-11 整包切换和真实新链路验收仍未完成。

2026-11-01 MIG-11 桌面退出增量：已裁除 `LegacyTaskService` 中不可达的旧创建、领取、发送许可及自动轮换编排，当前 V3 会话入口继续使用原会话 Key；历史归属、原结果查询、Stop 和必要清理保留。旧流程测试源码以不执行的历史文件保留，现行测试改用已保存记录；分轮验证和未测范围见[桌面开发记录](litellm-mig11-desktop-legacy-retirement-development-20261101.md)。其他旧组件、实际存量、部署和 SQL 依赖仍待核对，MIG-11 整包未完成。

2026-11-02 MIG-11 凭据旧写退出：已裁除生产预登记/同值恢复发送编排及 Spring HMAC 配置依赖，当前直接保存/现状查询不变；历史类型、原未知结果核对和必要清理保留。旧构造移至不打包的明确测试夹具，第 1 轮选定 47 单元、54 PG 通过；新 JAR 实际原生整链和正式未验，部署/存量及其他旧依赖仍开放，见[本批三阶段记录](litellm-mig11-credential-write-retirement-development-20261102.md)。

2026-11-02 MIG-11 模型旧写增量：已裁除旧候选/价格登记、模型注册及报告激活/回退生产编排，当前映射/配置/启停和历史原结果保持，旧构造仅在不打包的测试夹具。第一轮编译失败、第二轮公共 HTTP 参数门禁失败保留；第二轮 26 单元、207 PG 通过，第三轮仅公共 HTTP 1 项通过。不能据此确认 Desktop 整链、正式许可、真实 CNY、多实例或部署存量退出。详见[本批记录](litellm-mig11-model-write-retirement-development-20261102.md)，整包继续开放。

2026-11-03 MIG-11 V2 请求旧写增量：已裁除原登记、Main 逐请求证明及最终准入生产者，现行 Controller 认证后明确关闭；历史查询、发现、UNKNOWN、取消/完成和独立会话链保持。第一轮测试编译失败保留；第二轮 33 单元、123 PG、1 公共 HTTP 通过、1 项可选规划观测跳过，第三轮单独当前 mTLS 1 项、第四轮夹具隔离 1 单元及历史 HTTP 1 项分别通过。未证明完整 Desktop 推理、有效正式许可、真实 CNY、多实例或部署存量退出；V1 状态以同日后续 V1 增量为准；其他生产者和整包继续开放，见[本批记录](litellm-mig11-request-write-retirement-development-20261103.md)。

2026-11-03 MIG-11 V1 旧请求写增量：观察/确认/claim 生产者已裁除，现行入口认证后关闭，原历史查询、期限、UNKNOWN、取消/完成及两种认证失败收尾保持。第一轮 37 单元、59 PG、1 公共 HTTP 同次通过，另 1 项可选旧发送演示跳过；包含当前 V1/V2 实际 mTLS，无模型发送。其他旧组件、部署存量、真实 CNY 和正式验收继续开放，见[本批记录](litellm-mig11-hold-write-retirement-development-20261103.md)。

2026-11-03 MIG-11 旧任务写增量：task/generation challenge/create、旧 preparation 和额外任务限额配置初始化已裁除，原归属/回执/期限/UNKNOWN 与必要历史 guard 保留。各轮失败分别保留；第四轮 17 单元、81 PG、1 公共 HTTP 通过、另 1 PG 夹具失败；第五轮该用例定向通过，无跳过及模型调用。部署存量、其他旧组件/SQL 退出和正式验收继续开放，见[本批记录](litellm-mig11-task-write-retirement-development-20261103.md)。

2026-11-03 MIG-11 旧激活写增量：旧 turn 激活/候选接纳生产者已移除，原来源授权/期限与必要安全收尾保持，L07 原地会话 Key 更新不变。首轮测试编译失败保留；第二轮同次 1 单元、33 PG、1 公共 HTTP 通过，无跳过或模型调用。其他旧组件、实际部署/SQL 退出与正式验收继续开放，见[本批记录](litellm-mig11-activation-write-retirement-development-20261103.md)。

2026-11-03 MIG-11 旧候选写增量：旧凭据续期/准备及候选 Key 挑战/签发/领取编排已裁除，原回执查询、UNKNOWN 与必要清理保持，L07 原地会话 Key 更新不变。第一轮同次 5 单元、43 PG、1 公共 HTTP 通过，无跳过及模型调用；历史 HTTP 扫描隔离补齐共同父包覆盖。其他旧组件、实际部署/SQL 退出和正式验收仍开放，见[本批记录](litellm-mig11-replacement-write-retirement-development-20261103.md)。

2026-11-03 MIG-11 原任务 Key/租约旧写增量：原任务凭据挑战/签发/领取、网关创建/交付及租约签发/续期已退出，原查询/UNKNOWN/安全清理、租约原期限和共用诊断格式保持，当前会话 Key 链路不变。首轮编译失败保留；第二轮 16 单元、147 PG、1 公共 HTTP 通过，另 2 项可选权限观测因未启用参数跳过，另 1 项用例准备数据错误；第三轮仅定向修复该 1 项通过，无模型调用，不合并为同次全过。其余旧组件、部署/SQL 存量及正式验收继续开放，见[本批记录](litellm-mig11-execution-key-write-retirement-development-20261103.md)。

2026-11-03 MIG-11 旧来源回调增量：旧逐请求来源/认证观察回调及候选准备来源退出生产，原已发送期限、UNKNOWN 和安全清理保持。两个独立核对初检失败均修正并保留；应用第一轮同次 4 单元、23 PG、1 公共 HTTP 通过，另 1 项可选观察跳过，没有模型调用。旧准备/诊断内部消费者、实际部署/SQL 存量及正式验收继续开放，见[本批记录](litellm-mig11-admission-scope-retirement-development-20261103.md)。

2026-11-03 MIG-11 旧准入准备增量：生产不再构造旧任务准入准备，原期限范围及安全清理保持。两个预检失败及首轮测试编译失败分别保留，第二轮同次 3 单元、17 PG 通过；无跳过、原生容器或模型调用。其他内部消费者、实际部署/SQL 存量和正式验收继续开放，见[本批记录](litellm-mig11-admission-preparation-retirement-development-20261103.md)。

> 当前部署（2026-11-07）：产品服务定义统一在 [deployments/daswork](../../deployments/daswork/README.md)。`compose.yml` 是其测试覆盖，不能单独运行；夹具固定 `management/testing` 为路径基准，使用独立项目、临时端口和标签清理。`template-reference/` 仅供上游模板对照。下文带日期的旧部署命令和结果是历史证据；当前部署定向验证以部署 README 为准。

# 管理端自动化测试

2026-11-07 当前入口：仅保留单个 LiteLLM 实例测试。双 Native 拓扑、专项夹具，以及 fleet／主机 PID／逐 worker 采集和旧认证观察专项已移除；本文较早日期的轮次、报告与命令仅作历史记录，不能按旧命令恢复当前代码。单实例继续覆盖多员工／客户端、祖先预算、授权和必要清理。

> 2026-11-07 当前计划：LiteLLM 多实例实施及专项验收本期延期，见 [Issue #8](https://github.com/Linnanli/dasWork/issues/8) 与[后期计划](../../docs/specs/litellm-multi-instance-deferred-plan-20261107.md)。当前按单个 LiteLLM 服务实例验证，多个员工／客户端及完整祖先 Tag＋Budget 规则继续保留。`compose.native-multi.yml` 和双 Native 专用场景已删除，仅设计及下列分轮报告保留；本期不继续其专项排障或整链验收。原断言、期限、重试和失败证据不变，不新增跳过或将未验改记为通过。最近删除／部署影响及最小补验见[单实例收口](../../docs/specs/litellm-single-instance-closeout-20261107.md)；已有未受影响检查复用原范围。

2026-11-06 [当前 Docker 4GiB 续验](../../docs/specs/litellm-docker4g-startup-login-development-20261106.md)：用户已授权调内存并重启，实际约3.82GiB／8CPU；最小Java 2d5ee0f1与双Main登录隔离e70021b0通过。原稳定门槛先拒绝633427e7（未启动），新资源窗口后独立b5cf4c14驱动退出1／613.75秒；本轮Java、双方登录、助手、预备请求及完整产物核对通过，但双方预占提交门45秒断言失败，peer报发送请求失败。祖先竞争／叶子隔离／双方恢复未通过，不能认定Native预算bug或资源已根治。10个无关容器自启关闭；策略更新曾意外拉起8个HiMarket，已精确停回并留证。最终原28容器全停、48卷、暂存与入口私有配置保持，临时资源清空、零付费。下一步最小传输及原始提交门证据定位，不改测试或部署方案；正式仍未完成。
2026-11-06 [前批 HiMarket 停用后续验](../../docs/specs/litellm-after-himarket-stop-development-20261106.md)：用户已停全部 HiMarket，本批零重启。最小 Java 独立 d426e69a 退出0／110.465秒，56.853秒返回200、相同JAR／解包产物核对通过；随后单 Native 登录隔离 8f3fb66a 退出1／315.05秒，原后端120000ms仍502，未进入Desktop／登录。HiMarket停用后宿主负载仍最高345.352，运行中guest一次可用约5.932GiB；较晚宿主快照接近用满／压缩器约8.8GB，不能倒推失败瞬间或唯一根因。TypeScript检查同期执行的开销保留。原28容器本批入口均停止、48卷及暂存／入口私有配置保持，专属资源清空；零推理／付费。原双Native祖先场景仅准备未启动，竞争／叶子隔离／双方恢复及正式仍未验。下一步Docker VM约8→4GiB与重启对照待用户授权，不改测试／期限／重试；部署优化延期。
2026-11-06 [前批父级CPU配额核对](../../docs/specs/litellm-guest-ancestor-quota-development-20261106.md)：独立cc30b3b1退出0／6.544秒，仅临时只读容器读取cgroup祖先树，未启动Java／Native／Desktop／业务。当前共同父级/docker的CPU带宽无限额，父级及根限流计数均0，有效CPU均0-7，原8运行容器同级目录实测存在；本轮诊断叶子0.25CPU实际限流18次，确认计数采集有效。前批失败Java完整历史祖先树未捕获，宿主／虚拟化及助手唯一根因仍未证；没有取得持续资源余量或产品修复依据，不重复全局采样或整链。临时容器已核对归属后删除；原暂存／私有配置、28／8容器及资源限制、48卷名保持，零付费；等待用户控制的资源释放或隔离环境，原祖先竞争／叶子隔离／双方恢复及正式仍未验，部署优化延期。

2026-11-06 [前批宿主资源分层诊断](../../docs/specs/litellm-host-resource-attribution-development-20261106.md)：独立只读轮34f66a24退出0／34.464秒，未启动验收拓扑。前批15份Java proc原件的容器自身CPU带宽限流及内存上限／OOM事件均为0；该计数不覆盖祖先cgroup或宿主。新样本约20秒内宿主逻辑换入3.682GiB／换出1.922GiB，而Docker guest仍有约4.437GiB可用、已记账CPU ticks约94.5144% idle，当前温控快照无降速记录。确认验收拓扑之外仍有宿主换页压力，具体进程及前批Java／助手失败唯一因果仍未证；不改产品、原测试、期限、重试或预热。原暂存／私有配置、28／8容器及资源限制、48卷名保持，零模型／业务／付费调用。下一步先取得用户控制的资源释放或隔离环境；祖先竞争／叶子隔离／双方恢复及正式仍未验，多实例部署优化继续延期。

2026-11-06 [前批助手根因诊断与宿主资源阻塞](../../docs/specs/litellm-helper-root-cause-scheduling-development-20261106.md)：原助手／生产通道最小轮 b4dd7816 与清理后助手优先轮 a0f11dff 均退出 0，原 3秒／2秒与零重试保持；不代替真实 Main 或祖先验收。独立原完整轮 8da518e3 退出 1／679.89秒：初始 Java 约51.292秒就绪，重建实例原120秒仍502，未进入Desktop。内核原件确认失败 Java Main 累计 CPU 56.358511秒、可运行队列等待68.159158秒，同轮成功实例等待5.612865秒，定位到严重调度等待；宿主后段16GB内存几乎用满、压缩器约8.8GB，具体资源争用方和前批助手超时唯一原因未证。架构仿真已排除；重建实例仅JAR核对完成，额外observer失败保留。无产品修复或原测试适配，不加期限／重试／预热；下一步先取得持续资源余量，不再凭瞬时低负载重复整链。原暂存、私有配置及28／8容器和48卷保持，零付费；祖先竞争／叶子隔离／恢复与正式验收仍未通过，部署优化延期。

2026-11-06 [前批 Java 就绪与助手探测阻塞](../../docs/specs/litellm-ancestor-after-prepare-isolation-development-20261106.md)：单客户端阶段诊断 `64525962` 完整退出 0，原 thread 续发约 4.962 秒开始且收尾通过。取得新依据及低负载窗口后，原完整祖先轮次 `2c9d2ffa` 驱动退出 1／653.94 秒；Java 两实例在原期限就绪，两个实际 Main 登录 headers 200 为 1.562／1.337 秒，完整双 Native 产物核对及重建实例增量核对通过。本轮直接失败点已定位：两侧续发助手探测触及原固定 3 秒期限，被 SIGTERM 终止，记录 HELPER_PROBE／CONNECTION_PREPARATION 失败，均未发出 thread/resume 或新的 turn/start，原 30 秒谓词失败。预算竞争、叶子隔离及同限额恢复未验；助手启动／握手耗时的底层原因仍待最小隔离，不延长期限或重复整链。仅诊断／观测／文档，原输入与暂存、私有配置、原 28／8 容器及 48 卷保持，零付费；前批独立结果保持，正式／全包未完成，部署优化继续延期。

2026-11-06 [前批原 thread 续发最小诊断](../../docs/specs/litellm-ancestor-turn-start-isolation-development-20261106.md)：仅本地最小诊断／文档，生产和原祖先场景输入保持。首轮 `cf1c6f65` 原始时序记录两侧原 thread 续发约 6.457／6.824 秒 started 后 completed，但诊断收尾 TypeError，退出 1／47.011 秒；修正轮 `6ff50be4` 在 60 秒总期限停于第二客户端首回合准备，退出 1／69.444 秒，未到并发续发，两轮均缺 proof，不接受为通过。没有 Java／Native／Redis 的最小拓扑仍有本机准备耗时；宿主负载 145.24 采于结束后，唯一原因未证。下一步单客户端准备阶段及实际 RPC 完成时序诊断，不重复同样并发或整链、不加期限。前批 Java 解包启动／登录单轮事实保持，祖先竞争／叶子隔离／双方恢复及正式未验；原暂存／私有配置、28/8 容器及 48 卷名保持，零付费，部署优化延期。

2026-11-06 [前批 Java 解包启动修复与祖先续验](../../docs/specs/litellm-java-extracted-startup-ancestor-development-20261106.md)：仅测试 Dockerfile 采用前批实测解包入口；独立 `49bd7157` 原双 Native／共享 Redis 轮中，两后端约 63.391／38.884 秒就绪，两个真实 Main 登录 HTTP 200 回执 2.944／1.285 秒；七主体 VERIFIED、双方首回合 completed，双 Native 全产物及重建后端增量核对通过。原用例随后在等待匹配 `turn/started` 的 30 秒谓词失败，驱动退出 1／715.46 秒；关键到达／pipeline 未记录，祖先竞争／叶子隔离／同限额恢复及正式仍未验。失败恢复额度后的两笔 200 不补认业务通过，启动／登录的唯一根因和普遍稳定性未证。原暂存／私有配置、28/8 容器及 48 卷名保持，专属资源清空、零付费。下一步最小定位提交至 turn 开始，不重复启动或同样整链，不做部署优化。

2026-11-06 [前批 Java CPU 热点与解包对照](../../docs/specs/litellm-java-cpu-hotspot-development-20261106.md)：相同 JAR 的独立最小 Java 解包轮 `e9a97b98` 在原 120 秒内于 43.169 秒取得 200，319 个依赖／1,317 个应用文件及实际入口核对通过；原布局 `a18c6e80` 日志为进程 116.091 秒启动，但粗观察器未及时取得 HTTP 回执，原退出 1 保留，不能认定 120 秒确实未就绪。60 秒 JFR 中嵌套加载栈由 462/737 到 0/741，GC 暂停累计均不足 1.5 秒；宿主负载／换页不同，不宣称唯一根因或总体提速比例。仅诊断／文档，无生产或原验收测试改动；下一步接入已验证启动方式并核对实际执行产物，再用新轮续验原祖先场景。原暂存／私有配置及 28/8 容器、48 卷名保持，专属资源清空，零付费。登录慢、祖先竞争／叶子隔离／双方恢复及正式仍未验，部署优化继续延期。

2026-11-06 [前批 Java 启动延迟定位](../../docs/specs/litellm-java-startup-scheduling-delay-development-20261106.md)：独立双 Native `cd0cae9d` 完整产物核对通过，原就绪 120 秒仍 502，驱动退出 1／420.63 秒；未进入 Desktop、登录或预算业务。实际 main TID=7 的 122.05 秒观察窗口中执行 76.923 秒、等待 CPU 调度 36.692 秒，两份栈从类定义推进到 Spring 方法匹配；已量化调度延迟，宿主压力唯一来源及此前登录慢仍未证实。仅测试观测／文档，无生产修复，原输入／断言／期限／零重试保持；原暂存／私有配置及 28/8 容器、48 卷名保持，专属资源清空，零付费。下一步 Java 最小拓扑 CPU 热点诊断，不重复整链；祖先竞争／叶子隔离／双方恢复及正式／全包仍未验，多实例部署优化留在 Issue #8。

2026-11-06 [前批类加载与调度诊断](../../docs/specs/litellm-java-classload-scheduler-development-20261106.md)：Java 单服务 cb5f4c96 在 48.124 秒取得 200；单 Native＋Java ded2fe85 原就绪检查约 68.724 秒取得 200，原 Native 夹具产物核对完成，分别退出 0／74.939 秒、0／291.10 秒。类加载持续推进，实际 main TID=9 早期窗口 CPU 约 86%、Linux 队列等待约 9.4～9.6%；宿主负载 189.092 已在本轮 Java created／PID0 时出现。唯一根因未证，无生产修复；启动通过不代表登录或预算通过。新证据支持后续原双 Native／共享 Redis 续验，并保留登录关键阶段 Main 分类与 Java 快照，不改原期限、断言或重试。原暂存／私有配置、28/8 容器及 48 卷名保持，专属资源清空；零付费，祖先竞争／叶子隔离／双方恢复及正式／全包仍未验。

2026-11-06 [前批登录隔离与启动定位](../../docs/specs/litellm-peer-login-isolation-development-20261106.md)：单 Native 隔离轮 `a2dce4b8` 在原后端就绪 120 秒检查仍为 502，退出 1（255.72 秒），未进入测试体／登录／Desktop。两份主线程快照均在类定义且有 CPU 进展；宿主持续换页，唯一根因未证。无 Desktop、无 JAR 宿主绑定且架构一致，已缩小排查范围；清理后独立裸 JVM `5b697f66` 退出 0（2.018 秒），不作为同负载对照或业务通过。仅测试观测／文档，静态检查通过、Main 观测运行行为未验。下一步 Java 单服务类加载及主线程调度采样，不重复登录或祖先整链、不加期限。原暂存／私有配置和 28/8 容器、48 卷名保持，专属资源清空；零付费，祖先竞争／叶子隔离／双方恢复及正式／全包仍未验。

2026-11-06 [前批同步启动诊断与祖先续验](../../docs/specs/litellm-java-startup-profile-and-ancestor-development-20261106.md)：最小组织轮 `c9a33415` 退出 0，Java 54.767 秒就绪、组织 VERIFIED／两步 OBSERVED；据此及原环境门执行独立双 Native 原场景 `cd04e749`，产物核对通过、七份主体 VERIFIED、首个真实 app-server 请求完成，但第二员工凭据 READY 原 30 秒超时，退出 1（733.79 秒）。第二次 Java 登录耗时 62.020 秒，超过现有 Main HTTP 20 秒期限；唯一根因未证。祖先竞争、叶子隔离及双方恢复仍未验，先最小定位登录阶段，不重跑整链或加期限。原暂存／私有配置及 28/8 容器、48 卷名保持、专属资源清空；零付费，正式／全包未完成。

2026-11-06 [前批组织初始化最小诊断](../../docs/specs/litellm-organization-provision-isolation-development-20261106.md)：单 Native 最小组织诊断 `bc2b13b7` 在后端原 120 秒就绪检查仍为 502，退出 1（289.56 秒），未进入组织请求；已排除“必须双 Native 才能复现”。清理后 20 秒仍有换入 43～88 MiB/s、换出 39～43 MiB/s，唯一根因未证；先同步定位 Java 启动阶段与宿主换页，不重跑整链。祖先竞争、叶子隔离和原 Key/thread 恢复仍未验；原工作区／暂存、28/8 容器及 48 卷名保持，专属资源清空，零付费、正式／全包未完成。

2026-11-06 [前批 Java 隔离诊断及祖先预算续验](../../docs/specs/litellm-java-startup-isolation-and-ancestor-development-20261106.md)：Java 最小隔离第 5 轮 `eb552531` 在 67.9 秒取得 200；新稳定条件后双 Native 第 1 轮 `8e19f0b8` 已越过后端就绪、完整运行产物核对通过，但组织主体初始化仍为 `PLANNED`、未达 `VERIFIED`，驱动退出 1（535.31 秒）。祖先竞争、叶子隔离和双方原 Key/thread 恢复仍未验。高负载最高约 296.07，唯一原因未证；下一步先补最小主体初始化回执诊断，不直接重跑整链。原 28/8 容器、48 卷名及暂存基线保持，全部本轮资源清空；零付费，Tag writer 仍仅留证/提案，正式/全包未完成。

2026-11-06 [前批祖先预算完整核对接续轮](../../docs/specs/litellm-multi-ancestor-race-qualified-development-20261106.md)：独立第 1 轮 `4c8b7bc3` 驱动退出 1（484.96 秒），后端就绪检查 120 秒内仍为 502，业务用例未进入；祖先预算竞争、叶子隔离及双方原 Key/thread 恢复仍未验。轻量读取后的完整运行产物核对同轮退出 0，源码/产物未变、原 28/8 容器及 48 卷名保持，专属资源清空。本轮暂存基线保持；高负载最高约 394.793，唯一原因未证，不立即重跑。Tag writer 继续仅留证/提案，零付费，正式/全包未完成。

2026-11-06 [前批独立祖先预算恢复环境后联验](../../docs/specs/litellm-multi-ancestor-race-acceptance-development-20261106.md)：Docker 用户重启后已恢复响应；独立第 1 轮 `b65f93d2` 登录等待失败退出 1（408.94 秒），第 2 轮 `c81e2ad4` 夹具准备 480 秒超时退出 1（517.19 秒），均未到祖先预算竞争，业务仍未验。高负载及辅助核对退出 137 保留，唯一原因未证；仅将本批核对器的额外完整包导入改为复用分发路径哈希，独立无网络/只读镜像读取退出 0，不代表整链通过。两轮同轮复核及清理完成，按重启后原 28/8 容器基线保持；Tag writer 按用户决定继续仅留证/提案，零付费，正式/全包未完成。

2026-11-06 [前批独立祖先预算接线](../../docs/specs/litellm-multi-ancestor-race-development-20261106.md)：新增显式 `TWO_USERS_ANCESTOR_RACE`，复用既有原生提交门，检查不同直属 Team/三级完整 Tags、共同祖先竞争、叶子计数隔离和双方原 Key/thread 恢复。仅四测试文件/文档；类型、lint、用例发现通过，实际 Native 业务未验。第 1 轮 `d86c31b0` 退出 2，Docker 只读预检 30 秒超时，用例/资源变更均未启动；后续服务端 version/ps 各 30 秒、另次 version 90 秒仍超时，进程/socket 存在不证明健康。原记录保留，无重启、下载、共享切换或付费；待服务端恢复后以新证据目录续验。前批已通过范围保持各自独立结论，不补认本批，正式/全包仍未完成。

2026-11-06 [前批独立同部门预留竞争](../../docs/specs/litellm-multi-reservation-race-development-20261106.md)：独立第 1 轮 `a9d30e71` 同次完整退出 0（406.14 秒），两个实际 Native 均在原生计数提交前到达专属测试门；实际估值各自可用、合计超限，共同释放后 peer 200/completed、primary 422/failed，仅一条进入上游。原生计数短暂超限后拒绝回滚，正常结算及双方原 Key/thread 同限额恢复通过；原权限/期限、Budget ID/周期/重置点、拓扑 PID 保持，末尾恢复原额度。仅测试/文档、测试 JAR 双 worker、严格 TLS、模拟许可/上游、零付费；同轮专项复核通过。两次辅助观察异常及首次资源核对字段误报均保留，按基线同字段重查原 28/8 容器保持、专属资源清空。前批独立轮次保留，不拼整链；待授权修复、正式/全包仍未完成。

2026-11-06 [前批独立双员工上游失败与双方恢复](../../docs/specs/litellm-multi-two-user-failure-development-20261106.md)：独立第 1 轮 `ef9382ac` 同次完整退出 0（562.36 秒），A 在途正预留使 B 在 peer 实际 422/failed/零额外上游；A 受控上游 500/failed 后原 reservation finalized、三条计数调整释放，部门共享计数回到基线，B、A 随后各自原 Key/thread 在同一额度下 200/completed。原 Key/权限/原期限、Budget ID/周期/重置点及拓扑 PID 保持，末尾既有 API 恢复原额度；专项只读复核通过。仅测试/文档，测试 JAR 双节点、严格 TLS、模拟许可/上游、零付费；原 28/8 容器保持且专属资源清空。前批正常结算保留独立轮次，不拼整链；取消/writer/凭据删除待授权修复及正式/全包仍未完成。

2026-11-06 [前批独立双员工正常结算](../../docs/specs/litellm-multi-two-user-budget-development-20261106.md)：第 2 轮 `b1352f69` 同次完整退出 0（444.46 秒），两名员工各自原 Key/thread、两个 Native/共享 Redis 下，A 在途正预留使 B 在 peer 422/failed/零额外上游，A 正常结算后 B 在未恢复额度前 200/completed；原 Key/权限/原期限、Budget ID/周期/重置点及拓扑 PID 保持，末尾既有 API 恢复原额度。专项只读复核通过，首轮启动超时未进入业务、证据保留；仅测试/文档、严格 TLS、零付费，原 28/8 容器保持且专属资源清空。本批为测试 JAR 拓扑，未代表生产多节点；取消与 writer 故障、凭据删除待授权修复及正式/全包未完成，前批独立结论各自保持。

2026-11-06 [当前 writer Redis 故障结论](../../docs/specs/litellm-writer-redis-recovery-development-20261106.md)：第 2 轮 `344fb6bc` 已有连接超时后恢复独立退出 0（157.05 秒）；第 3 轮 `d4dcf12c` 新连接实际 RPUSH 名称解析失败，队列 1→0，同一 Redis 恢复后 80.391 秒/17 个双进程样本仍未补回原增量，新增量可写。第三轮原生退出 2、驱动退出 1，同轮复核接受失败证据；不写成 Redis 故障整组通过。首轮误入口虽退出 0、控制步骤为 0，其验收无效并保留原证据。仅诊断/文档，新缺口仅留证、修复暂停；原 28/8 容器含 PID、48 卷保持，专属资源清空，零付费。正式及全包未完成。

2026-11-06 [当前生产镜像注销后实际拒绝](../../docs/specs/litellm-production-logout-rejection-development-20261106.md)：独立第 1 轮 `c2e7a916` 同次完整退出 0（271.55 秒），同轮只读复核通过。真实 app-server 原线程请求已到网关，注销后原 Key 仍在且原期限保持，释放请求实际原生 400／`NATIVE_SESSION_CHECK_UNAVAILABLE`、零上游；恢复删除入口约 28.798 秒后同一 Key 清理 CONFIRMED。客户端原回合观察到 interrupt、未收到终态，不写成 failed。两次辅助观察失败原样保留，两次产物核对及最终清理独立通过；仅测试/文档。前批未验范围保持各自记录，正式生产多节点、完整矩阵及全包未完成。

2026-11-06 [前批独立生产镜像注销清理故障与恢复](../../docs/specs/litellm-production-logout-recovery-development-20261106.md)：第 3 轮 `a6d4720e` 同次完整退出 0（335.51 秒），同轮只读复核通过。实际删除 503 后 Desktop 签出、Java 原会话撤销、原 Key PENDING；恢复入口约 29.820 秒后既有 worker 将同一 Key 清理 CONFIRMED，尝试次数 0→1→2、零额外推理、原期限及三服务身份/PID 保持。前两轮测试开关遗漏/准备阶段 PLANNED 失败及高负载、第三轮一次辅助观察失败均保留；仅测试/文档。当前生产入口仍为单 worker 合同，未伪登记双 worker、未运行生产双节点整链。未执行注销后模型拒绝探针；正式、完整矩阵及全包未完成。

2026-11-06 [前批独立真实 writer 部门树历史](../../docs/specs/litellm-writer-tree-history-development-20261106.md)：第 2 轮 `2e45b9ac` 同次完整退出 0，同轮只读复核通过。实际生产镜像、单 Native 下，两次真实 Desktop/app-server 请求的日志分别保留旧、新祖先 Tags；当前管理范围按记录的直属 Team 判定，迁移及撤权后网页清值，原 Key/期限/thread 保持并完成注销清理。首轮测试 ID 数字解析失败及全部证据保留，仅修测试；未修改生产业务规则。完整人员聚合、全部历史来源、完整 writer/故障矩阵及正式验收仍未完成。

2026-11-06 前批独立会话检查故障与恢复：[前批记录](../../docs/specs/litellm-production-session-recovery-development-20261106.md)：当前结论：本批只补隔离测试及文档。实际生产前后端镜像、单 Native 的真实 Java 会话检查故障拒绝、原 Key/thread 恢复和注销清理，在第 2 轮同次完整退出 0；独立只读复核 v3 通过并保留一次辅助健康探针失败限制。第 1 轮及前两版复核器的失败分别保留。不修改生产业务规则，不重开用户已解决的 failed/systemError 关闭问题；正式及 LiteLLM 全包仍未完成。

2026-11-06 前批独立生产镜像预算：[前批记录](../../docs/specs/litellm-production-budget-recovery-development-20261106.md)第 2 轮 `6e7bc2a1` 同次完整退出 0（281.28 秒），实际生产前后端镜像、单 Native、严格 TLS：预算 API 明确调零后原生 422/failed/零上游，明确恢复原额度后原 Key/thread 200/completed，再正常注销及原 Key 清理 CONFIRMED。Budget ID/周期/重置点、Key/认证版本/原期限/归属/Tags/模型权限及预算段三个服务身份/PID 保持。初次和价格重启后生产 jar/68 个前端文件核对匹配，未重建镜像；模拟许可/合成上游、零付费。第 1 轮错误 initialize 计数断言失败、未到恢复/注销，原日志/proof/JUnit 保留；只修测试前提，独立第 2 轮原始 JUnit 完整、只读验收通过。原 28/8 容器含 PID 保持、专属资源及两个已观测数据卷清空。仅测试/文档，所选本机范围闭合；完整生产故障矩阵、正式及全包未完成，三项待授权修复保持。 单 worker、零重试及独占运行入口见[本批证据](results/litellm-production-budget-recovery-20261106-evidence/README.md)。

2026-11-06 当前统计增量：[日志上海边界记录](../../docs/specs/litellm-log-shanghai-boundary-development-20261106.md)第 1 轮 `e51ebb52` 同次完整退出 0（175.23 秒），独立只读验收通过。实际固定 Native HTTPS、Java 和页面核对午夜毫秒边界、跨日结束的迟到记录及双层分页；目标日明确重查由 22→23 条，两页 20/3，组合两日 23/1，原生包含上界/跨企业候选由 Java 排除。仅新测试与文档、显式合成日志/映射，未验证 writer 或模型请求，零付费；原 28/8 容器含 PID 保持，本轮资源及已观测匿名卷清空。收口列举误覆盖本轮业务 JUnit，原件缺失；原日志/proof、覆盖前验收及剩余证据只读复核保留，限制详见记录。完整人员、可信历史来源、组织上海自然日聚合与采集完整性仍未接通，正式及全包未完成。前批双 Key 权限等结果保持各自范围。 单 worker、零重试，独占执行与原始输出见[证据入口](results/litellm-log-shanghai-boundary-20261106-evidence/README.md)。

2026-11-06 当前 L07 双有效客户端权限：[开发记录](../../docs/specs/litellm-multi-two-key-permissions-development-20261106.md)、[证据入口](results/litellm-multi-two-key-permissions-20261106-evidence/README.md)。第 1 轮 `e34a7d10` 同次完整退出 0（508.40 秒），两个实际 Desktop 客户端/两把原 Key/两个原 thread、双 Native/共享 Redis，纯撤 A 留 B 后两侧原生 403、保留 B 成功；零授权后两个不同模型均原生认证 400，明确恢复后双方原模型成功。四笔拒绝均 failed/零上游，距各自原缓存截止尚有 14.879/28.459/20.259/32.216 秒；登录/认证版本/各自原期限/原 Team/完整 Tags/成员和 worker 保持。页面三阶段 2/2 配置匹配、完整网关仍 UNVERIFIED。初版独立验收器误套调岗成员前提的失败保留，v2 只读核对同轮证据通过，未改业务输入。仅三测试文件/文档增量、零付费，原 28/8 容器含 PID 保持、专属资源清空。本机所选双 Key 纯撤权/零授权闭合；更多故障/并发、正式及全包未完成，待授权修复未实施。下列前批按各自日期与范围解释。 显式 `MANAGEMENT_NATIVE_MULTI_ACCESS_SCENARIO=TWO_KEY_PERMISSIONS`，默认仍 MODEL_REVOCATION；单 worker、零重试，其余故障关闭。

2026-11-06 前批独立 L07 双客户端 UNKNOWN：[开发记录](../../docs/specs/litellm-multi-transfer-unknown-development-20261106.md)、[证据入口](results/litellm-multi-transfer-unknown-20261106-evidence/README.md)。第 3 轮 `b8d39e62` 同次完整退出 0（467.97 秒），双实际客户端/两把原 Key/原 thread、双 Native/共享 Redis，已成功写入但指定回执 503 后保留 UNKNOWN；两笔旧模型在原截止前 7.010/16.502 秒原生 403、failed、零上游，双方新模型续聊。最新来源再次变化，刷新观察 6548 毫秒零重写；先同原意图/进程查询 503→200，旧成功只归原批次，再另一次明确操作仅写剩余 Key 并双方恢复。当前目录外选模零 turn，选当前模型后旧原生权限实际 403；登录/认证版本/各自原期限/成员/完整 Tags/worker 保持。前两轮失败及辅助观测错误保留，严格独立复核通过；只补测试/观测，原 28/8 容器含 PID 保持、专属资源清空，零付费。完整网关状态仍 UNVERIFIED，本机所选 UNKNOWN 闭合；双 Key 纯撤权/零授权、更多故障/并发及正式仍开放，待授权修复未实施。 显式 `MANAGEMENT_NATIVE_MULTI_ACCESS_SCENARIO=DEPARTMENT_TRANSFER_UNKNOWN`，默认仍 MODEL_REVOCATION；单 worker、零重试，其余故障模式关闭。

2026-11-06 前批独立 L07 双客户端部分失败：[开发记录](../../docs/specs/litellm-multi-transfer-partial-development-20261106.md)、[证据入口](results/litellm-multi-transfer-partial-20261106-evidence/README.md)。第 1 轮 `d9a47b60` 同次完整退出 0（490.64 秒），实际双客户端/两把原 Key/原 thread/双 Native 共享 Redis，调岗一把成功、一把收窄后最终迁移受控失败；两侧原截止前原生 403/400 零上游，页面刷新 6528 毫秒零重写，最新来源明确重试仅写失败 Key 一次，双方恢复。身份/期限/成员/完整 Tags/原拒绝行与 worker 保持。显式 `MANAGEMENT_NATIVE_MULTI_ACCESS_SCENARIO=DEPARTMENT_TRANSFER_PARTIAL` 复用默认关闭 MULTI ACCESS，默认仍 MODEL_REVOCATION；单 worker、零重试，其余故障关闭。源码/产物/静态/独立复核及清理通过，原 28/8 容器含 PID 保持、专属资源清空、零付费；完整网关生效仍 UNVERIFIED，正式和 UNKNOWN/完整矩阵未完成。

2026-11-06 前批独立 L07 正常调岗：[开发记录](../../docs/specs/litellm-multi-transfer-development-20261106.md)、[证据入口](results/litellm-multi-transfer-20261106-evidence/README.md)。第 6 轮 `48de769b` 同次完整退出 0（601.58 秒），两个实际 Desktop 客户端、两把原 Key、两个原 thread、双 Native 共享 Redis 的普通编辑/导入调回及交换路由通过；四笔旧模型请求在原缓存截止前原生 403/failed、零上游，新模型成功，Team/完整 Tags/目标成员、登录/认证版本/各自原期限和 worker 保持。显式 `MANAGEMENT_NATIVE_MULTI_ACCESS_SCENARIO=DEPARTMENT_TRANSFER` 复用默认关闭 ACCESS 模式，默认仍为 MODEL_REVOCATION；单 worker、零重试，其余故障关闭。前五轮失败保留，源码/产物、严格 TLS、静态与清理核对通过，原 28/8 容器含 PID 保持、专属资源清空、零付费；本机所选范围闭合，正式及完整矩阵未完成。

2026-11-06 前批独立 L07 零授权：[开发记录](../../docs/specs/litellm-multi-zero-grants-development-20261106.md)、[独立证据](results/litellm-multi-zero-grants-20261106-evidence/README.md)。第 2 轮 `c6d15a82` 完整退出 0，两个不同模型在两侧原缓存到期前原生认证拒绝 400/failed、零上游，明确恢复后原 Key/两原 thread/各自原模型成功，登录/期限/归属/worker 保持。第 1 轮撤权前的显式选模要求和夹具超时失败保留，只补测试操作。显式 `MANAGEMENT_NATIVE_MULTI_ACCESS_SCENARIO=ZERO_GRANTS` 复用默认关闭 ACCESS 模式，默认选择仍是 MODEL_REVOCATION；其余故障关闭，单 worker、零重试。运行输入、严格 TLS、静态及资源核对通过，原 28/8 容器含 PID 保持、专属资源清空、零付费；只闭合选定本机范围，正式及完整矩阵未完成。

2026-11-06 前批 L07 双 Native：[模型撤权与恢复记录](../../docs/specs/litellm-multi-permission-development-20261106.md)、[独立证据](results/litellm-multi-permission-20261106-evidence/README.md)。第 3 轮 `de62a7c4` 完整退出 0：只读 TTL/同 worker 时钟证明两侧已发送请求均在原缓存到期前原生 403/failed、零上游，明确恢复后双方原 Key/thread/期限下 200/completed，worker 不重启。第 1 轮夹具漏采终态 ID 的失败、第 2 轮通过但缺 TTL 的范围分别保留。默认关闭的 `MANAGEMENT_NATIVE_MULTI_ACCESS=true` 仅配 `MULTI_NATIVE`/`MANAGEMENT_NATIVE_MULTI=true` 使用，与 RESERVATION/REDIS_FAULT 互斥，其余故障关闭；命令及环境见逐轮元数据。复用原生前置请求闸门，不手工清缓存或改鉴权。测试类型/定向 lint、严格 TLS/固定镜像/运行输入核对通过；原 28/8 容器含 PID 保持，专属资源清空。仅本机所选模型撤权闭合，不外推全部节点即时传播，完整拓扑/正式未验，待授权修复未实施。

2026-11-06 当前 writer 崩溃接续：[本批记录](../../docs/specs/litellm-writer-crash-development-20261106.md)第 1 轮 `49bd386b` 诊断完成但恢复失败，整轮退出 1；实际原生 Tag 增量从 Redis 取走、数据库表锁等待时终止独占 writer 进程组，确认原 backend 消失且未提交。默认 60 秒锁自然到期后，存活调度器执行 3 次，70.061 秒时原增量仍未恢复，后续新增量可正常写入。仅诊断和文档，固定镜像/12 份源码匹配、原 28/8 容器保持、专属资源清空，零模型/付费；未验证预算计数，不据此判断预算丢失。暂停相关恢复修复，不新增账本/采集链，完整性仍未知；前批排空前退出和确定拒绝恢复通过不覆盖此窗口，正式与全包未完成。 本批另完成同一镜像安装内容只读核对及[恢复提案](../../docs/adr/2026-11-06-litellm-tag-writer-recovery-proposal.md)：现有代表 request_id、批处理费用认领和 cron 锁不能提供此 Tag 批次恢复；原生在途保留及同事务提交去重为待授权方向，未实现、未改 schema，不代表恢复通过。

2026-11-06 当前旧存量接续（11 月 5 日执行）：[本机核对](../../docs/specs/litellm-legacy-stock-current-development-20261105.md)第 1 轮 `88d16d12` 退出 0，三个已停止 PG 卷经只读复制/无网络副本查询，原卷 4556 个常规文件内容 SHA 保持、临时副本清空；原 28/8 容器及 12 个旧候选身份保持。仅 gateway_validation.public 原生 Key 表实测 0 行，其他目标 Java 表缺失，旧关联 Key/UNKNOWN/CSV 仍未观测，不能据缺表、停止或空表认定排空。现有读取/原期限/清理责任已定位并保留；正式 host/入口清单及负责人待补，共享切换未执行。原生产镜像完整构建及 enterprise-native 正常聊天/注销已有独立通过，旧下载失败仅属历史；零模型/付费，正式验收和全包未完成。

2026-11-05 前批独立 writer 进程接续：[本批记录](../../docs/specs/litellm-writer-processes-development-20261105.md)第 1 轮标签 `6edf06bc` 同次退出 0，两个独立 OS 进程的原生 Tag 互斥/并发排空、真实表锁失败原增量恢复及另一进程接续、两个实际 APScheduler 调用均通过；排空前终止持锁进程后，存活调度器等待默认 60 秒锁自然到期，约 64 秒后恢复且无重复。同一容器内独立进程，测试注册/4 秒周期，不代表完整 proxy 启动、排空后崩溃、未知提交或正式多节点。仅诊断和文档，固定镜像/12 份源码核对、原 28/8 容器保持且专属资源清空，零模型/付费。统计来源、完整 writer、存量退出及正式验收继续开放，待授权修复未实施。

2026-11-05 前批 writer 入口及同进程协调：[本批记录](../../docs/specs/litellm-writer-pipeline-development-20261105.md)第二轮独立通过原生 `update_database` 合成回调、实际日志/六类日表和日志插入表锁失败恢复；第三轮另验同进程两个 writer 对象的真实 Redis 调度方法互斥、在途表锁失败和另一方恢复。首轮探针漏字段的失败保留，零模型/付费调用。不是 HTTP/桌面/Java 整链、独立进程或正式多节点验收；完整性仍未知。脚本/原始报告位于 `results/litellm-writer-pipeline-20261105-evidence/`，后续需使用新的未占用轮次号，严禁覆盖原执行快照。

2026-11-05 前批独立生产镜像 profile 验收：[本批记录](../../docs/specs/litellm-production-native-images-development-20261105.md)使用原生产 Dockerfile 已完整构建的两份不可变镜像，第 1 轮同次正常聊天、注销及原 Key 清理通过；初次启动和价格重启后的实际镜像、生产 jar、68 个前端文件及 `enterprise-native` profile 均匹配。严格 TLS、模拟许可/本地合成上游、零付费，原 28/8 容器保持，专属资源清空。完整生产故障矩阵和正式验收未完成。

在既有独立 `NATIVE_PROFILE` 命令上增设 `MANAGEMENT_NATIVE_PRODUCTION_IMAGES=true`，并显式提供 `MANAGEMENT_PRODUCTION_BACKEND_IMAGE_ID`、`MANAGEMENT_PRODUCTION_FRONTEND_IMAGE_ID` 两个已核验的本机不可变 image ID。末尾 `testing/compose.native-production-images.yml` 移除测试构建，启动禁用重建/拉取、清理保留验证镜像；默认测试产物路径保持。此次实际全部参数、镜像 ID 和原始退出记录见[逐轮元数据](results/litellm-production-native-images-20261105-evidence/native_profile/native-round1-meta.json)。

以下有日期的旧摘要保留当批范围及失败；旧 Stop/预算关闭的待确认描述、旧构建失败不作为当前状态，当前剩余统一见[进度核对](../../docs/specs/litellm-progress-review-20261105.md)。

2026-11-04 MIG-12 当前单元基线：[本批记录](../../docs/specs/litellm-mig12-baseline-stability-development-20261104.md)已修复图片测试固定 20ms 等待的竞态，并为既有稳定性入口补阶段/轮数参数；生产业务代码未改。第 1 轮同一输入完整 unit 项目及七个真实 Git 文件合计 3825 通过、3 项原 opt-in 跳过，2775 份运行输入保持，改动文件 lint 零错误/警告及渲染端类型检查通过。原 2026-11-03 各轮失败和日期保持；本批不是默认完整 npm test，也不替代实际 Stop、生产镜像或正式验收。整体目标未完成。

2026-11-04 MIG-11 生产构建补验：[两轮记录](../../docs/specs/litellm-mig11-production-build-development-20261104.md)均未通过，后端停在 Docker Hub token 下载超时；前端首轮连接重置、第二轮到达原定 20 分钟截止时间，均未进入应用编译，未生成生产镜像。短连通性 200 不能替代完整构建，也不能将其写成 Docker 全局不可用。9 份部署输入、原 28/8 容器与 Git 暂存区保持；两项诊断字段错误及原结果保留并明确修正。Stop 相关修复继续待确认，原 profile 聊天/注销通过结论保持，整体与正式验收未完成。

2026-11-04 当前接续：[双对话 Stop 测试记录](../../docs/specs/litellm-native-stop-isolation-development-20261104.md)第 3 轮已越过启动、原 Key 登录和正常聊天，7 检查点同次通过至双原生流并发；界面 Stop 后未发出 `turn/interrupt`，未获得目标 interrupted，显示停止结果未知，整组失败。源码定位持久对话取消只释放本地连接，相关生产修复按用户原要求待确认，未擅自实现。原第 1/2 轮失败分别保留；本轮运行中构建及原 28/8 容器身份/状态/端口保持，专属资源已清理。生产 profile 聊天/注销第 4 轮独立通过，整体及正式验收未完成。

2026-11-04 MIG-11 当前配置修复：[网关身份接线记录](../../docs/specs/litellm-mig11-profile-wiring-development-20261104.md)已按用户授权补齐必填 `ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID`、生产 Compose/profile、环境示例和测试入口，保留原注册及 LIVE 归属校验，不选择列表首项。6 项 Spring 测试、4 项 Compose 配置检查及后端打包通过；最新第 4 轮生产 profile 实际正常聊天、页面注销和原 Key 清理的 8 个检查点同次通过，运行中构建与源码封存匹配，原 28/8 容器身份、状态及端口保持，本轮专属资源已清理。第 1/2 轮 Docker 预检查超时及第 3 轮服务启动超时保留，旧超时原因未追认。严格 OpenSSL 3/TLS、模拟许可/本地合成上游、零付费；共享切换和正式验收未完成，原三个业务待确认项继续暂停。

2026-11-04 MIG-03/12 当前手动 MCP 联验：[手动 MCP 三阶段记录](../../docs/specs/litellm-mig12-mcp-tools-development-20261104.md)第 3 轮 1 项、13 检查点同次通过：现有 Main/preload 配置、实际只读回显及受控错误、刷新/Main 冷重启读取零重放、MCP 不可用时原线程和新对话普通聊天均完成，原 Key/两端期限保持，旧执行表零写入。前两轮配置失败及原日期保留，下层原因仍未完全解释，不追认修复。测试类型/定向 lint 通过，严格 OpenSSL 3/TLS、当前构建及原 28/8 容器保持；仅测试增量、零生产改动、零付费，完整链路和正式验收未完成。生产 profile 接线已获授权，后续进展以上方最新记录为准；原三个待确认事项继续暂停。

独立复测设置 `MANAGEMENT_NATIVE_SESSION_SCENARIO=MCP_TOOLS` 和 `MANAGEMENT_NATIVE_AUTH_CORRELATION=true`，保留原 Browser/Health/Session 开关；关闭 PROFILE/MULTI/FAULTS/ACCESS/BUDGET/LOG_WRITER/BUDGET_CYCLE/CALENDAR。完整命令、固定镜像和 OpenSSL 3 条件见[逐轮元数据](results/litellm-native-mcp-tools-20261104-evidence/README.md)。MCP 经现有 Main/preload 新增，不替代原生 dynamicTools 或生产 profile 验收。

2026-11-04 MIG-11 前批正常会话联验（授权接线前）：[生产 Compose/profile 会话记录](../../docs/specs/litellm-mig11-profile-session-development-20261104.md)第 3 轮整组失败，已通过实际员工、原生预算主体、Provider/模型资格与授权及 Desktop 登录 Key 就绪的 5 检查点；聊天停在 Bootstrap 配置读取。该批定位了生产 profile 漏接既有 gateway-service-id 的配置缺口；当时未应用提案，后续授权和接线进展以上方最新记录为准。前两轮数据库引导竞态失败保留并修正测试夹具；严格 OpenSSL 3/TLS、构建及原 28/8 容器保持。正常聊天/注销、共享切换及正式验收未通过；原三个待确认事项继续暂停。

独立场景增加 `MANAGEMENT_NATIVE_PROFILE=true`、`MANAGEMENT_NATIVE_SESSION_SCENARIO=NATIVE_PROFILE` 和 `MANAGEMENT_NATIVE_AUTH_CORRELATION=true`，保留既有 Browser/Health/Session、固定镜像及 OpenSSL 3 参数，关闭 MULTI/FAULTS/ACCESS/BUDGET/LOG_WRITER/BUDGET_CYCLE/CALENDAR。夹具改用实际生产 Compose 加测试覆盖，随机端口和卷仅属于本轮标签；配置遗漏已获准并修复，修复后的正常聊天/注销已在新第 4 轮同次通过，运行中构建与资源保持亦通过；前批失败及正式未验边界保持。

2026-11-04 MIG-03 当前接续：[冷重启历史与续聊](../../docs/specs/litellm-native-cold-desktop-development-20261104.md)在助手 Node 模式修复后的当前构建上，第 1 轮 9 检查点同次通过：刷新/冷重启只读零推理、原线程续聊及原 Key/各自期限保持，0 次助手超时，零旧表写入。企业目录与原生 model/list 明确分开；不覆盖历史首聊天 400、双 Native 整组、前批完整基线失败或正式验收。预算 failed/systemError、managed 凭据 DELETE 及企业 web_search 原确认事项继续暂停。

独立复测沿既有实际会话命令增加 `MANAGEMENT_NATIVE_SESSION_SCENARIO=COLD_HISTORY` 和 `MANAGEMENT_NATIVE_AUTH_CORRELATION=true`，关闭 MULTI/FAULTS/ACCESS/BUDGET/LOG_WRITER/BUDGET_CYCLE/CALENDAR 模式；固定镜像和 OpenSSL 3 要求不变。只读阶段使用 preload 白名单业务 API，不增加 Renderer 原始 RPC。

2026-11-04 MIG-03/09 前批接续：[初始化及助手执行模式](../../docs/specs/litellm-native-initialize-development-20261104.md)已补 initialize 观测并修复无凭据冷读的 Electron Node 模式；相同局部 model/list 从约 12 秒/4 次助手超时降至约 831 毫秒/0 次超时，98 项创建/恢复测试通过。实际双 Native 第 6 轮在修复前仍失败：握手已成功，随后认证超时；预算 failed/systemError 无法生成关闭凭证的业务收口修复已暂停待确认。未宣称修复后整组、历史首聊天 400 或正式验收通过；前批证据与通过范围保持。

2026-11-04 MIG-09 当前双 Native/共享 Redis：[三阶段记录](../../docs/specs/litellm-native-multi-cache-development-20261104.md)、[逐轮机器结论](results/litellm-native-multi-cache-20261104.json)、[原始证据](results/litellm-native-multi-cache-20261104-evidence/README.md)。测试夹具已交付，五轮实际整组均失败；第 4/5 轮双节点预热、真实调为零及首节点 422/零上游后，新进程两次 CREATED 认证命令超时，第二节点该步及恢复未执行。观察器不记录 initialize，具体内部卡点未定；新增第 5 轮负载采样不能证明唯一根因。保留原超时/零重试、严格 OpenSSL 3/TLS、所有原失败与源码快照，生产零改动、零付费、正式未验。

2026-11-04 MIG-03/12 当前认证时序：[开发记录](../../docs/specs/litellm-native-auth-correlation-development-20261104.md)、[机器结论](results/litellm-native-auth-correlation-20261104.json)、[证据](results/litellm-native-auth-correlation-20261104-evidence/README.md)。实际最小桌面第 1 轮 1 项/6 检查点同次通过，4 次助手退出均在 thread/start 返回前，后续唯一聊天 Bearer/200；受控安装时序第 2 轮同进程首 turn 未装 Key/400、安装原 Key 后下一 turn 200，原第 1 轮错误阶段断言失败保留。生产零改动；明确开关 MANAGEMENT_NATIVE_AUTH_CORRELATION=true 才记录脱敏协议阶段，严格 OpenSSL 3/TLS、模拟许可、零付费、正式未验。历史 HTTP 400 的具体助手触发仍缺证，不能以当前对照追认修复；不拼接两组或旧轮。


2026-11-04 MIG-09 前批迟到 ACK 增量：[真实迟到 ACK 三阶段记录](../../docs/specs/litellm-mig09-late-ack-development-20261104.md)、[逐轮结果](results/litellm-mig09-late-ack-20261104.json)。专用 `BUDGET_LATE_ACK` 第 2 轮选定整组同次通过：真实原生 200 后暂停 ACK，两个实际 Java worker 等待自然 30 秒租约接管，迟到 ACK 保留并由 peer 新 RECONCILE 完成，旧线程恢复及再次调额均未覆盖／重发。第一停点 ALL、第二停点仅 EVENT_THREAD；生产 JAR／10 秒 HTTP 超时／租约不改。第 1 轮第二个全 JVM 停点后完成观察超时保留，不认定唯一根因；静态首错及 pnpm 包装器取消独立保留。固定完整镜像、OpenSSL 3 严格 TLS、模拟许可、零模型／付费调用。原生多实例、完整 EB/MF 及正式未验，见[证据入口](results/litellm-mig09-late-ack-20261104-evidence/README.md)。

2026-11-04 MIG-09 前批无 ACK 租约增量：[三阶段记录](../../docs/specs/litellm-mig09-worker-lease-development-20261104.md)、[逐轮结果](results/litellm-mig09-worker-lease-20261104.json)。专用 `BUDGET_LEASE` 第 2 轮两阶段及旧 scheduler 恢复证明同次通过：两个真实 Java 容器、自然 30 秒租约、同一 outbox 更换 worker 且 fence／attempts 到 2；迟到提交、旧进程暂停／恢复均不重发或覆盖已核对结果。无 ACK 的两笔仍 UNKNOWN／原 claim 保留，恢复的旧 worker 完成独立调额。第 1 轮重启就绪失败与准备检查遗漏 profile 独立保留，只修测试动态端口重新解析；固定 OpenSSL 3 严格 TLS、完整镜像、模拟许可、零模型／付费调用。真实迟到成功 ACK、原生共享缓存／多 Native、完整 EB/MF 及正式未验，复验和资源边界见[证据入口](results/litellm-mig09-worker-lease-20261104-evidence/README.md)。

2026-11-04 MIG-09 前批原生进程崩溃增量：[三阶段记录](../../docs/specs/litellm-mig09-native-crash-development-20261104.md)、[逐轮结果](results/litellm-mig09-native-crash-20261104.json)。专用 `BUDGET_CRASH` 第 2 轮两阶段组同次通过：原生提交前及实际提交后回执前 SIGKILL 本轮 Native，重启后真实页面核对完成新观察，保留原 claim／基线，无 ACK 均 UNKNOWN，每笔一次进入写入且零重发，新调额保护保持；原生 Key／SpendLogs 和旧执行链六表均零。第 1 轮等待旧 UNKNOWN 的失败保留，第二轮只补测试等待，不改业务。严格 OpenSSL 3 TLS、固定完整镜像；模拟许可、零模型／付费调用。跨 Java worker 租约、原生共享缓存／多实例、完整 EB/MF 及正式未验，复验和逐轮资源边界见[证据入口](results/litellm-mig09-native-crash-20261104-evidence/README.md)。

2026-11-04 MIG-08 当前增量：[三阶段记录](../../docs/specs/litellm-mig08-deletion-concurrency-development-20261104.md)、[逐轮结果](results/litellm-mig08-deletion-concurrency-20261104.json)。第 2 轮独立模型删除竞态/丢回执组选定实际通过，实际删除 200/200，向 Java 交付 200/503，原查询及重放零再删、UNKNOWN 和绑定保留；第 1 轮模型/凭据整组失败，受控入口未放行 managed 凭据 DELETE，最小修复按用户要求暂停待确认。固定镜像入口探针另证实 404 且不进入下游；不作为原生删除或认证证据。严格 OpenSSL 3 TLS，生产零改动、模型/付费调用零次、原 28/8 容器保持，本批资源清空。旧镜像正向证据不覆盖当前缺口，正式与完整 MIG-08 未完成。

2026-11-04 当前接续：最新 [L15 默认/启用并发](../../docs/specs/litellm-l15-default-concurrency-development-20261104.md)第 3 轮 1 项、13 检查点实际同次通过，覆盖真实默认表单、竞争、停用清默认、显式恢复和默认不授予权限；原 Key/双方原期限保持，前两轮失败保留，完整矩阵和正式验收未完成。独立场景为 `MANAGEMENT_NATIVE_SESSION_SCENARIO=MODEL_CONTROLS`，仅启用 Native Browser/Health/Session，单 worker、零重试，固定严格 TLS 和镜像见[逐轮元数据](results/litellm-l15-model-controls-20261104-evidence/model_controls/native-round3-meta.json)。[严格 TLS、Goal/steer、压缩和通用 Electron 记录](../../docs/specs/litellm-mig12-runtime-validation-development-20261103.md)记录对应范围。Goal/steer 第 6 轮、压缩第 2 轮分别整组同次通过；旧直连模型启动前置条件已迁移到企业登录/V2/V3，恢复工具快照及企业无 Key 反向场景定向通过。工作区菜单、窄窗口/最大化及插件页鼠标操作已分别定向通过；完整基线保留原失败与跳过，范围见该记录。发布 smoke 已迁移企业受权入口，真实 R01–R06 未验。Git 旧查询已退出，终端/Goal 读取及前批账户遮挡已修复，不重复等待确认。前批[认证诊断增量](../../docs/specs/litellm-native-auth-diagnostics-development-20261104.md)补测试包装器脱敏分类，5 类本地对照与实际最小桌面启动分别同次通过；成功链也有助手退出，历史 HTTP 400 具体触发仍缺证。分类器检查：`node --test management/frontend/tests/fixtures/native-auth-diagnostics.node-test.mjs`（从仓库根目录运行）。下列前批有日期摘要保留当时范围和失败，不覆盖本段当前结论。

2026-11-03 MIG-03/12 宿主终端归属修复：Main 统一客户端编号与原生 thread，保留窗口/thread 隔离。修复后独立 `HOST_TOOLS` 第 2 轮 1 项、12 检查点实际同次通过正常工作区按钮键盘创建、准确终端读取和 ANSI 清理、刷新/冷启动零重放、恢复无终端及普通续聊；原 Key 和各自期限保持，最终六张旧表零写入。修复前三轮失败和本批首轮测试准备失败保留。完整 Desktop 基线/构建和原生合约通过；通用 Electron 12 项因旧夹具调用已移除接口在启动准备阶段失败，未记通过。鼠标入口遮挡、Goal/Git、完整 AC-05/CNY/多实例/正式验收仍开放。见[当前记录](../../docs/specs/litellm-mig12-host-tools-development-20261103.md)、[本批结果](results/litellm-mig12-terminal-identity-fix-20261103.json)和[历史失败](results/litellm-mig12-host-tools-20261103.json)。场景为 `MANAGEMENT_NATIVE_SESSION_SCENARIO=HOST_TOOLS`，仅启用 Native Browser/Health/Session，单项上限 900 秒；固定镜像与完整命令见逐轮元数据。

2026-11-03 MIG-03/12 原生命令工具增量：独立 `COMMAND_TOOLS` 第 2 轮 1 项、13 检查点同次通过实际命令允许一次/拒绝零执行、审批中刷新及结束后刷新/Main 冷重启零重放、随后明确续聊，原 Key、thread、工作区和各自原期限保持，六张旧执行链表零写入。第 1 轮最后普通续聊因合成夹具误消费历史拒绝结果失败，原失败及仅夹具修复保留；无生产改动。Goal/Git 缺口继续待确认，其他宿主工具/压缩、完整 AC-05、CNY、多实例及正式验收仍开放，见[本批记录](../../docs/specs/litellm-mig12-command-tools-development-20261103.md)。 [逐轮结果](results/litellm-mig12-command-tools-20261103.json)。独立 `MANAGEMENT_NATIVE_SESSION_SCENARIO=COMMAND_TOOLS` 配合 Native Browser/Health/Session 开关，关闭其余故障/预算/访问/日历/writer；同一 `desktop-native-session.spec.ts` 单项上限 900 秒，实际命令只作用于本轮临时工作区，完整命令及固定镜像见逐轮元数据。

2026-11-03 MIG-03/12 Goal/steer 增量待确认：独立 `GOAL_STEER` 三轮整组失败，第三轮同次通过初始聊天和原 turn 引导的 8 个累计检查点；Goal 已设置并启动原生 turn，但历史适配器的可选能力误报使读取返回 `unsupported`，生产最小修复待用户确认，后续编辑/连续执行/刷新/重启未验。第二轮初始 HTTP 400 根因仍未定；只补测试，无生产改动。前批通过结论及 Git 待确认缺口保持，模拟许可/合成上游不证明 CNY、多实例或正式验收，见[本批记录](../../docs/specs/litellm-mig12-goal-steer-development-20261103.md)。 [逐轮结果](results/litellm-mig12-goal-steer-20261103.json)。独立 `MANAGEMENT_NATIVE_SESSION_SCENARIO=GOAL_STEER` 配合既有 Native Browser/Health/Session 开关，关闭其余故障/预算/访问/日历/writer；同一 `desktop-native-session.spec.ts` 单项上限 900 秒，完整命令和固定镜像见逐轮元数据。当前是可复现失败测试，不是可用性通过证明。

2026-11-03 MIG-03/12 长执行及排队增量：独立 `LONG_QUEUE` 第 1 轮 1 项、18 检查点同次通过单次活跃流 306.309 秒、实际页面排队续聊、普通续聊和 Renderer 刷新/Main 冷重启读取零补发，原 Key、原 thread 及各自原期限保持，六张旧执行链表零写入。只补测试，无生产改动；模拟许可及合成上游/用量/价格，完整 AC-05、CNY、多实例及正式验收仍开放。Git 查询缺口仍待确认，见[本批记录](../../docs/specs/litellm-mig12-long-queue-development-20261103.md)。 [逐轮结果](results/litellm-mig12-long-queue-20261103.json)。独立设置 `MANAGEMENT_NATIVE_SESSION_SCENARIO=LONG_QUEUE`，启用既有 Native Browser/Health/Session，其余故障/预算/访问/日历/writer 模式关闭；运行同一 `desktop-native-session.spec.ts`，单项超时 900 秒。固定镜像/完整 ID 和执行命令见逐轮结果，真实活跃流约 306 秒，禁止以时钟跳转替代。

2026-11-03 MIG-12 Git 边界增量待确认：第 1 轮测试启动环境标志丢失已修正；第 2 轮初始实际聊天通过，发送前取消后原查询报 `thread not loaded`，整组失败，终态边界/刷新/重启及最终 Git/Key 断言未执行。只新增测试，生产修复已按用户要求停止待确认，具体最小方案见[本批记录](../../docs/specs/litellm-mig12-git-races-development-20261103.md)。前批通过结论保持，本批未通过，正式验收未执行。 [逐轮结果](results/litellm-mig12-git-races-20261103.json)。独立模式为 `MANAGEMENT_NATIVE_SESSION_SCENARIO=GIT_RACES`，启用既有 Native Browser/Health/Session，其余故障/预算/访问/日历/writer 模式关闭。

2026-11-03 MIG-12 Git 取消/未知增量：独立 `GIT_FAULTS` 在实际部分文本到达后验证页面取消及本测试 app-server 进程中断，分别保留取消/UNKNOWN 原编号；第 2 轮 1 项、14 检查点同次验证两笔均未暂存、提交或展示半截主题，原结果查询/刷新/Main 冷重启零重发、原 Key 与各自期限保持及随后聊天。只补测试，无生产改动；模拟许可/合成上游，完整 Git 故障、CNY、多实例及正式验收仍开放。见[本批记录](../../docs/specs/litellm-mig12-git-faults-development-20261103.md)。 [逐轮结果](results/litellm-mig12-git-faults-20261103.json)。运行环境同既有 `GIT_COMMIT_MESSAGE` 独立场景，改用 `MANAGEMENT_NATIVE_SESSION_SCENARIO=GIT_FAULTS`，其余故障/访问/预算/日历/writer 模式关闭；使用固定镜像及已封存构建。

2026-11-03 MIG-12 当前会话 Git：[开发及三阶段记录](../../docs/specs/litellm-mig12-git-session-development-20261103.md)、[逐轮结果](results/litellm-mig12-git-session-20261103.json)。既有 `desktop-native-session.spec.ts` 新增独立 `MANAGEMENT_NATIVE_SESSION_SCENARIO=GIT_COMMIT_MESSAGE`（原生 Browser/Health/Session 开启，其余故障/访问/预算/日历/writer 模式关闭，使用已构建产物及本批固定镜像）。第三轮 1 项、11 检查点同次通过实际 Git 生成/隔离仓库提交、原结果显式填入、刷新/Main 重启零补发/零再提交、原 Key 及期限保持和随后聊天；前两轮刷新弹窗/冷启动假设失败及 pnpm 启动器终止保留，类型/lint最终通过。使用明确模拟许可和合成上游，不替代旧证据、不算正式验收或完整故障矩阵；原 28/8 容器保持，本批标签资源无残留。

2026-11-03 MIG-11 原生部署实际启动：[开发及三阶段记录](../../docs/specs/litellm-mig11-native-deployment-start-development-20261103.md)、[逐轮结果](results/litellm-mig11-native-deployment-start-20261103.json)。新增显式 `python3 management/testing/native-deployment-smoke.py --run`（仓库根目录），完整参数及依赖见[部署说明](../docs/enterprise-native-deployment.md#隔离启动验证)。复用真实 Compose/profile、现有 JAR 和固定镜像，在唯一测试项目实际启动；第三轮同次选定场景通过，10 个检查点不计为 10 项独立测试。前两轮 internal 网络端口与密文断言失败保留，零许可模拟、零模型/付费调用；原 28 个容器/8 运行保持，测试容器/网络/卷无残留。未验证正常 Key/推理、完整部署证明或共享切换，不计正式验收，不重复前批未受影响的配置、前端和 Desktop 测试。

2026-11-02 MIG-09 金额兼容及统一展示：[开发及三阶段记录](../../docs/specs/litellm-mig09-amount-compatibility-development-20261102.md)、[分轮证据](results/litellm-mig09-amount-compatibility-20261102.json)。37 项后端单元、22 项 PostgreSQL 集成、33 项前端单元及类型/lint/构建通过；当前同一构建的 DAILY_WRITER 实际 app-server → writer → 原生 API → Java → 页面 1 项通过，核对原值与 8 位显示及原值提示。后端首轮沙箱错误、pnpm 卡住、测试类型/构建引用问题、实际首轮环境超时及第二轮定位器失败与前八轮实际失败各自保留；不累加重复检查，不计入正式验收。受控时钟、合成上游/价格、模拟许可及 0 付费调用边界保持；CSV 仅复用既有原文保持单元回归，未新增实际导出联验。

2026-11-02 MIG-09 当前每日 writer/私有统计入口：[开发及三阶段记录](../../docs/specs/litellm-mig09-day-boundary-development-20261102.md)、[八轮结果](results/litellm-mig09-day-boundary-20261102.json)。追加 `MANAGEMENT_NATIVE_CALENDAR_SCENARIO=DAILY_WRITER`（默认 BUDGET_CYCLE）；复用下段依赖/开关约束，第八轮使用结果封存的新 private-statistics 镜像。旧原生 CLI 绕过了 ProcessIngress，不能证明其入口已接通；本批补接 3 个既有 GET，旧镜像回归失败、新镜像入口 35 项通过。八轮浏览器均失败且保留：第八轮实际日表和原生 API 200 后，Java 因浮点金额超过 18 位小数返回 UNKNOWN，该批金额停点已由后续[只读金额合同](../../docs/specs/litellm-a04-t01-contract-checklist.md#native-statistics-amount)及[统一展示设计](../../docs/specs/litellm-management-frontend-design.md#native-statistics-amount-display)确认解除，后续金额兼容批已交付并完成选定本机同次联验，原八轮失败保持。部门 Java 读取 OBSERVED；独立日志/页面及 CSV 全链未验，无本批完整同次通过结论。模拟许可、合成上游/价格、受控时钟和 0 付费调用边界不变。

2026-11-02 MIG-09 前批整体服务日历受控跨月：[三阶段记录](../../docs/specs/litellm-mig09-calendar-development-20261102.md)、[分轮结果](results/litellm-mig09-calendar-20261102.json)。沿用下方实际会话命令及完整固定镜像，开启 SESSION/BUDGET_CYCLE/CALENDAR，关闭 SESSION_ACCESS/SESSION_BUDGET/SESSION_FAULTS/LOG_WRITER/BUDGET_RECOVERY/TAG_USAGE。先运行 `python3 management/testing/prepare-native-calendar-clock.py --output /tmp/全新自有目录`（仓库根目录），将输出目录设为 `MANAGEMENT_NATIVE_CALENDAR_CLOCK_ROOT`；只支持 amd64。固定官方包校验摘要后解出测试库，不安装主机包。显式 Compose 覆盖统一六个服务日历，单调时间保持真实；相对偏移持续走时，测试 Main Date.now 同步注入。第三轮实际跨月原生 writer/重置、Java 新周期及页面调额同次 1 项通过；前两轮和准备失败保留。仅暂停注册重置任务跨过前拨，其他原生消费刷新任务保留；不证明自然月、自动调度、完整端侧日历、原生共享 Redis/多实例或正式许可/CNY。无生产业务变更、无测试写消费、零付费供应商调用，原 24 小时 Key/期限保持。

2026-11-02 MIG-09 前批原生任务受控月界：[三阶段记录](../../docs/specs/litellm-mig09-budget-cycle-development-20261102.md)、[分轮结果](results/litellm-mig09-budget-cycle-20261102.json)。在下方真实会话命令及完整固定镜像 ID 基础上，显式增加 `MANAGEMENT_NATIVE_BUDGET_CYCLE=true`，关闭 SESSION_ACCESS/SESSION_BUDGET/SESSION_FAULTS/LOG_WRITER/BUDGET_RECOVERY/TAG_USAGE 模式，运行同一 `tests/e2e/desktop-native-session.spec.ts`，单项超时 600 秒。只在隔离测试挂载中控制注册重置任务的 now/utcnow，真实 serving/auth/Java/writer/Key 到期时钟不改；不写入假消费或重置日期。双向标记采用同目录原子替换，第二、三轮各自实际场景通过，首轮夹具及准备失败保留；不能冒充自然月、Java 切换、CNY、多实例或正式验收，生产默认不开启。

2026-11-01 MIG-09 前批三级预算矩阵增量：[开发、本机及正式边界](../../docs/specs/litellm-mig09-budget-matrix-development-20261101.md)、[逐轮结果](results/litellm-mig09-budget-matrix-20261101.json)。沿用下方会话命令，显式开启 SESSION/ACCESS/BUDGET、关闭 FAULTS，并核对同一完整镜像 ID；预算模式增加三级部门路径，总超时 900 秒。只改测试，无运行时代码/缓存展示变化。第一轮错误要求模型目录变化提示而失败，修正后第二轮同次选定场景通过：20 次 SUCCEEDED，11 次原生 422 零上游，7 次恢复/REMOVE 后请求成功，12 笔正费用日志；企业/员工/三级部门独立限制、正消费下 LIMIT 0、部门/员工 REMOVE、原 Key/期限/周期/消费及历史归属保持。561 个构建产物前后摘要一致；两轮独占资源清理、原有 28 个容器保持。完整 EB/多实例/Redis/跨月/故障、真实 24 小时和正式许可/CNY 继续开放；CNY0.00，累计 CNY1.00 上限保持。不能将正消费下零预算推广为零成本请求统一即时拒绝。

2026-11-01 MIG-09 前批调额完成增量：[开发、本机及正式阶段](../../docs/specs/litellm-mig09-budget-completion-development-20261101.md)、[新证据](results/litellm-mig09-budget-completion-20261101.json)。确认原写入并回读匹配后 SUCCEEDED，缓存未知不持续占用；保留未知原编号核对、版本和并发保护，页面仅“额度已更新”，移除调额缓存说明。后端 24 单元、21 查询 IT 分别首轮通过，33 调额 IT 修正新增金额断言后第二轮通过；前端 25 单元及 13 浏览器通过。另轮默认 24 小时、同一固定镜像的真实 Java/LiteLLM/Hook/两个 Electron/固定 app-server 同次选定预算整组通过：延后费用原归属、下调 422 零上游、连续明确上调及新请求恢复，三次调额均 SUCCEEDED。页面调额及未知/并发保护分别为响应夹具和 PG＋原生 API 夹具，不能冒充原生故障整链。完整矩阵、多实例/Redis、实际未知写入/重启及正式许可/CNY 继续开放；本轮 CNY0.00，累计 CNY1.00 上限保持。

2026-11-01 MIG-04 历史预算批次（失败原记录，后续已按确认设计修复并复验，见上段）：[开发、实际阻碍及三阶段结论](../../docs/specs/litellm-mig04-budget-attribution-development-20261101.md)、[三轮原始证据](results/litellm-mig04-budget-attribution-20261101.json)。显式增加 `MANAGEMENT_NATIVE_SESSION_BUDGET=true`，同时要求 `MANAGEMENT_NATIVE_SESSION_ACCESS=true`、故障模式关闭，沿用下方原生会话命令和完整固定镜像 ID。第三轮实际证明原请求调岗后延后费用保留旧归属、新请求走新部门预算及超额原生 422 零上游；恢复额度预览被预算操作持续占用阻断，整组失败。当批相关生产状态逻辑待确认；此为历史结论，原失败证据保持。前批不相交模型调岗已通过选定双客户端整组，见[前批记录](../../docs/specs/litellm-mig04-disjoint-team-development-20261101.md)。本批许可、上游和价格仍为明确夹具，不作为正式验收，累计 CNY1.00 上限不变。

2026-11-01 MIG-04 历史增量（后续四条规则确认及修复已推进，以下保留当批范围）：[交付、冲突位置及三阶段结论](../../docs/specs/litellm-mig04-native-session-update-development-20261101.md)、[分轮证据](results/litellm-mig04-native-session-update-20261101.json)。增加显式 `MANAGEMENT_NATIVE_SESSION_ACCESS=true`，与到期故障模式互斥、保持默认 24 小时。第四轮实际同 Key 双模型、撤权原生 403 且零上游、修复目录后保留模型明确重选成功；随后员工调岗原 Key 消失，整组失败。既有调岗递增认证版本与 L07 原地更新目标冲突，相关修复等待用户确认，未实施替换。Team/Tags、零授权、恢复与完整矩阵未通过。Desktop 完整基线本轮通过，历史失败保持各自原结论；模拟许可和合成上游不代表正式验收。

2026-11-01 MIG-12 会话失效与清理增量：[开发及三阶段结论](../../docs/specs/litellm-mig12-session-faults-development-20261101.md)、[分轮结果与原始证据](results/litellm-mig12-session-faults-20261101.json)。第五轮真实 Java/LiteLLM/Hook/Electron/固定 app-server 同次通过选定故障组：Hook 不可用及两种到期先后拒绝且零上游、恢复后原 Key 跨新对话成功、实际页面注销后删除 503 为 PENDING 并重试原 Key 至 CONFIRMED。前四轮失败独立保留；没有生产代码修改，默认 24 小时不变。关闭故障开关后的默认 24 小时正向复验另轮通过；完整故障矩阵和正式验收仍未完成。

在下方原生会话命令的显式开关、固定镜像及完整 ID 之外，增加 `MANAGEMENT_NATIVE_SESSION_FAULTS=true` 运行同一 `tests/e2e/desktop-native-session.spec.ts`。仅故障模式将本机服务端时长设为 90 秒、延迟原生创建并受控注入传输故障；两侧仍用同一 duration，Java 到期实际等待，不改不可变到期记录。关闭该开关不覆盖 86400 秒默认值。许可/价格/上游仍是明确夹具，无付费供应商调用；不用于正式部署，原累计 CNY1.00 上限不变。

2026-11-01 MIG-07/12 原生会话正向整链增量：[开发及三阶段结论](../../docs/specs/litellm-mig12-native-session-chain-development-20261101.md)、[分轮结果与原始证据](results/litellm-mig12-native-session-chain-20261101.json)。Provider 显式启用接口/页面及当前 Chat 模型的 LiteLLM 原生 Responses 转换已接；第八轮实际 Java/LiteLLM/会话 Hook/Electron/固定 app-server 同次正向场景通过，一个原生 Key 的时长为 86400 秒，Renderer 收到回答，六张旧链状态表零新写入。本机明确模拟企业许可并使用 TLS 合成上游及合成价格，不代表正式许可、真实 CNY、到期/撤销故障矩阵或整包通过；先前失败分轮保留，累计 CNY1.00 上限不变。

独占测试从 `management/frontend` 执行；须先构建当前后端 JAR、管理前端及 Desktop。显式设置 `MANAGEMENT_NATIVE_BROWSER=true MANAGEMENT_NATIVE_HEALTH=true MANAGEMENT_NATIVE_SESSION=true`，并提供已核对的 `MANAGEMENT_NATIVE_IMAGE`、完整 `MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID`，运行 `./node_modules/.bin/playwright test tests/e2e/desktop-native-session.spec.ts --project=chromium`。夹具复用既有 TLS/源码摘要核对和本轮 Compose 清理；实际镜像、命令和未验范围见上述记录。不得将模拟许可测试覆盖用于正式部署。

2026-11-03 严格 TLS 接续：管理端原生夹具及 Desktop 本地 TLS 辅助工具统一接受 `DASWORK_TEST_OPENSSL_BIN`，要求 OpenSSL 3；管理夹具仍接受旧 `MANAGEMENT_TEST_OPENSSL_BIN` 别名。macOS 本批固定 `DASWORK_TEST_OPENSSL_BIN=/usr/local/opt/openssl@3/bin/openssl`（3.6.2），不依赖系统 LibreSSL。证书包含 SKI/AKI，生成后执行严格链、用途及主机名/IP 校验，不关闭 TLS。原失败及当前 Goal/steer、压缩和通用 Electron 结果分别见[本批三阶段记录](../../docs/specs/litellm-mig12-runtime-validation-development-20261103.md)；上方旧“待确认”仅保留当时范围，当前 Git、终端及 Goal 读取结论以现行记录为准。

2026-11-01 MIG-12 企业会话入口增量：[开发及三阶段结论](../../docs/specs/litellm-mig12-desktop-session-entry-development-20261101.md)、[分轮原始结果](results/litellm-mig12-desktop-session-entry-20261101.json)。独立命令 `npm --prefix desktop-app run test:e2e:enterprise-session` 验证真实企业登录默认 24 小时、重启及配置不续期、新会话采用新配置和原生服务未配置时无本地回退；修复普通管理员登录自动建立旧诊断证明的问题。第三轮通过，前两轮失败保留；没有实际 LiteLLM/模型推理/CNY 或正式验收，不代表整包完成。完整基线与资源核对见本批结果，累计 CNY1.00 上限不变。

2026-11-01 MIG-11 延期诊断收口（前批范围）：[开发及三阶段结论](../../docs/specs/litellm-mig11-diagnostic-retirement-development-20261101.md)、[分轮记录](results/litellm-mig11-diagnostic-retirement-20261101.json)。七个新诊断执行入口关闭；旧工作者只关闭执行资格和清理原 Key，历史/原结果接收/UNKNOWN 查询及必要清理保留；页面撤下新建、桌面启动和历史报告激活/回退。开发/定向本机验证与正式验收分别记录，未接通真实 LiteLLM/模型推理同次整链，也不代表 MIG-11 完成。旧诊断/历史激活浏览器专项 3 项延期跳过，保留组件和旧证据；默认 24 小时、分别计时及累计 CNY1.00 上限不变。

2026-11-01 MIG-11 旧执行写入口退出增量（前批范围）：[开发及三阶段结论](../../docs/specs/litellm-mig11-execution-entry-retirement-development-20261101.md)、[精确命令与分轮原件](results/litellm-mig11-execution-entry-retirement-20261101.json)。现有认证边界关闭 14 个 Desktop 旧任务/Key/候选/证明 POST 和 4 个网关旧 hold/registration 创建及准入 POST；原查询、精确撤销/收尾及当前会话入口保留。81 项单元、5 项 PG/Redis 存量组件、8 项真实登录/TLS HTTP 共 94 项不同检查分轮通过；第三轮集成有 1 项因夹具复用不可变服务身份报错，独立身份后第四轮重跑受影响类通过，不能计为第三轮整体通过。Key API/D01 为明确夹具，无 LiteLLM/模型推理或供应商费用。MIG-11 整包、部署存量和新链/正式验收未完成；旧内部消费者、延期诊断及 SQL 责任尚未全退出，默认 24 小时和累计 CNY1.00 上限不变。

2026-11-01 MIG-10 独立原生日志增量（前批范围）：[开发及三阶段结论](../../docs/specs/litellm-mig10-native-logs-development-20261101.md)、[分轮结果与原始证据](results/litellm-mig10-native-logs-20261101.json)。正常 Web 企业管理员独立筛选/分页、记录自身企业与历史祖先 Tag 隔离及页面已接；不依赖 A09/原登记/任务 Key，不返回 Key/hash/正文。96 项不同后端检查（81 单元/回归、15 PG）、134 项前端单元、lint/应用与测试类型/构建通过；实际固定原生场景 1 项、明确响应夹具 1 项分轮通过。首轮仅交互夹具失败，修正按钮名称/加载等待及离开页面的响应等待后单独复验通过；不是一次整组通过。实际链使用明确合成映射/22 条日志，分页 20/2、跨企业/上海边界及组合筛选已核对，无许可模拟、无推理/供应商费用。不能据此确认实际 writer、完整性、CNY、多实例或正式企业许可。前批 CSV 和旧文件原期职责保持原结论；MIG-09/10 整包、MIG-11/12 与正式验收继续开放，默认 24 小时及既有累计 CNY1.00 上限不变。

2026-11-01 MIG-10 原生 CSV 增量（前批范围）：[开发及三阶段结论](../../docs/specs/litellm-mig10-native-csv-development-20261101.md)、[分轮结果及原始证据](results/litellm-mig10-native-csv-20261101.json)。企业 Organization 按日/按日模型的 V2 原生 CSV、直接下载、前后权限/会话核对和旧创建 410 已接；不改原生列/值，不创建新文件。149 项不同后端检查（136 Java/TLS/HTTP/配置、13 PG）、131 项最终前端单元、lint/应用与测试类型/构建及 5 项不同浏览器场景分轮通过。第七轮最终 JAR 原生场景复验通过，原生/Java/浏览器文件字节一致，复验不累计。实际链使用明确合成映射/日记录，无许可模拟、无推理和新增费用，不证明 writer、CNY、日界或正式企业许可。V1 文件的原权限/原期读取、SHA 及到期清理保留，部署存量未验；独立原生日志、MIG-10 整包及 MIG-11/12 继续开放，默认 24 小时和既有累计 CNY1.00 上限不变。下方均按日期保留前批范围。

2026-11-01 MIG-09 部门日期统计增量（前批范围）：[开发及三阶段结论](../../docs/specs/litellm-mig09-department-usage-development-20261101.md)、[分轮结果与原始证据](results/litellm-mig09-department-usage-20261101.json)。已接可信单 Tag 全分页、跨页同日合并、缓存 token 和独立日期表；前后复核身份/会话/范围，历史权限无可靠来源明确不支持。固定镜像每页 100 条响应超过既有 256 KiB 上限，缩为 50 条并保留整份失败语义。57 项不同后端检查、127 项不同前端单元按分轮记录，不重复累计复验；应用 lint/类型/构建和最终测试类型/lint 已核对。原生浏览器使用明确合成映射/日记录，不执行推理或许可模拟；第五轮同次链通过；中文提示变更后第六轮同一场景复验通过，旧数值清除且不显示内部原因码。两次通过不累计为两项新增用例，也不作为实际 writer、上海日界、CNY 或正式许可验收。MIG-09 整包和后续 MIG-10–12 继续开放；默认 24 小时与既有累计 CNY1.00 上限不变。下方保留前批历史。

2026-11-01 MIG-09 基础指标与趋势页面前批（当批范围）：[开发及阶段结论](../../docs/specs/litellm-mig09-basic-trends-development-20261101.md)、[分轮结果和原始证据](results/litellm-mig09-basic-trends-20261101.json)。同范围成功率、平均原始金额及请求/token/金额/有效样本耗时趋势已接；缺失日不补零，零分母不适用，大数提示保留精度。123 项前端单元、最终 8 项定向复验、lint/类型/构建通过；首轮 2 项真实业务 HTTP 通过、非空响应夹具因虚拟选项不可见失败，关闭四项列表虚拟化后仅复验受影响夹具通过。各轮独立，不重复累计用例，也不拼成原生统计整链。未执行模型调用；Tag 日期统计、可靠历史权限、缓存 token/分组及预算完整联验仍待推进，正式验收未执行。下方按日期保留其他实施包的结论。

2026-11-01 MIG-08 删除页面批次（当前状态）：[开发与验收说明](../../docs/specs/litellm-mig08-deletion-ui-development-20261101.md)、[结果及原始证据](results/litellm-mig08-deletion-ui-20261101.json)。模型及凭据确认、版本/代次变化重新确认、未知只查原结果、删除后只读已接。115 项前端单元、3 项后端能力测试、9 项明确的失败交互夹具通过；另 1 项真实公共 HTTP/浏览器/固定摘要 LiteLLM 同次删除闭环通过，覆盖停用绑定保护、模型删除释放绑定、凭据删除及后续明确重新保存。无许可模拟、无推理或供应商费用；正式许可、多实例及完整新链未验。首轮按钮名称失败、中断和镜像参数拒绝均保留。下方两项后端批次是当批历史，不能据其未接页面的结论覆盖当前状态。

2026-11-01 MIG-08 凭据手动删除后端批次：[开发说明](../../docs/specs/litellm-mig08-credential-delete-development-20261101.md)、[分层结果及原始证据](results/litellm-mig08-credential-delete-20261101.json)。已接明确确认、原结果查询、当前/可能实际绑定和并发保护；V062 不改历史迁移，不建自动退役或任务/Key/费用排空。最终 65 项单元、181 项真实 PG 及 1 项固定摘要镜像原生管理删除分批通过；原生用例未模拟许可、无推理或供应商费用。两轮夹具失败及修正复验均保留，不能拼作公共 HTTP/浏览器/原生同次闭环。管理页面及完整 MIG-08/正式验收仍未完成；默认 24 小时、同一时长分别计时的会话方案不变。

2026-11-01 MIG-08 模型手动删除后端批次（前一批范围）：[开发说明](../../docs/specs/litellm-mig08-model-delete-development-20261101.md)、[分层结果及原始证据](results/litellm-mig08-model-delete-20261101.json)。后端复用原命令、权限、版本和审计，新增 V061 的一次发送记录及并发保护；共享凭据与历史保留，未知只查原目标。固定摘要 LiteLLM 实际管理删除已验，无模型推理。最终 41 项单元、156 项 PG 及 1 项固定镜像原生删除通过；当批凭据删除、管理页及完整 MIG-08/正式验收未完成；后续凭据后端结果见上方新批次。

2026-11-01 MIG-07 员工目录批次（前一批范围）：[开发说明](../../docs/specs/litellm-mig07-desktop-catalog-development-20261101.md)、[结果及原始证据](results/litellm-mig07-desktop-catalog-20261101.json)。已接当前配置 V2 目录、Main 选择/启动和登录 D01 确切路由，不要求旧价格版本；正常 Desktop/会话 Key 默认均为 24 小时，同一配置时长分别计时。Java 8 项单元/48 项集成、Desktop 最终定向 190 项及真实固定 app-server 本地模型探针通过。完整 Desktop 为 3977 通过、6 失败、3 跳过；修正一处迁入夹具及分别复测后仍保留一项旧流程 5 秒超时，局部原字节旧源码对照亦超时，不能记完整基线通过。类型/lint/协议与三组 44/10/35 项 Node 合同通过。实际 Java/LiteLLM/Renderer 同次闭环及正式验收未执行，MIG-07 尚未整包完成。付费调用为零，原 CNY1.00 上限不重置；下方注明日期的旧链记录保持原范围。

2026-10-23 的 [Main 自动候选交接报告](results/litellm-native-main-auto-renewal-20261023.json)：Main 已接同一执行内的首次自动续租、独立 ISSUE/CLAIM 和私有通道候选交接；先持久 CONSUMING、交付成功后持久 CONSUMED，再更新有效凭据计时。原准备、代次、任务版本和累计限额不重建，原任务/会话/证明的业务期限不可延长。hold 监听保留旧请求归属并接纳精确新候选；旧 CLAIM 的 REVOKED/到期观察不误停已安装的新候选。结束时撤回本机候选并发起精确 ISSUE 清理，丢回执只查原操作，PENDING 不作已删除。 本轮生产 Main/store 的自动交接使用明确 Java/原生回调夹具；固定真实 Codex 二进制另有本机合成模型/命令认证探测，不能拼作同次整链。Electron/Main→Java/PG/Redis→LiteLLM 的自动轮换、实际采用与撤旧竞态、多次候选链、重启/注销后的自动清理重试及通用清理 worker 仍未完成，L09/G01/G02/L23 保持开放。供应商调用与费用增量为零，原累计 CNY1.00 上限不重置。 历史报告中的“尚未自动接线”保留其当时范围；当前回归数量与初次失败原因以新报告为准。

2026-10-23 的 [L09 续租事务报告](results/litellm-native-renewal-pending-hold-20261023.json)：V026 在原企业/AI 控制锁内拒绝推进仍有未过期 HELD/CONFIRMED 请求的租约序列，Java 签名入口将 BINDING_LEASE_REQUEST_PENDING 固定为原 REJECTED 回执，直接 SQL 续租也受守卫约束。原请求、Key、任务版本和累计用量不改写；请求取得一次发送权后，可用新的独立意图续租，原拒绝号仅查询且签名不可重放。已发送请求可继续收尾，过期/取消请求不阻塞，撤销不等待。该保护只约束续租，已接受续租下的候选 ISSUE/CLAIM 不被旧待发送请求阻塞。 最终按不同用例去重为 8 项单元与 86 项集成通过，含 21 项完整迁移、9 项租约及签名续租/候选采用回归；并非一次整套通过。第二轮 86 项集成中 84 项通过，2 项新增夹具错误地要求串行签发/领取后的旧 10 秒请求仍可发送；第三轮仅修测试，分别在原新窗口内核对每种动作不被待发请求阻塞，两项复测通过，697 份生产 class 哈希完全相同。首轮另保留 1 项过期确认错误预期抛异常，最终按原 EXPIRED/禁止发送合同核对，生产期限不变。 本轮只有隔离 PostgreSQL/Redis、真实 Java/Ed25519 与明确原生 API/登录夹具，未升级共享 Compose、未调用供应商。V001–V025 字节不变，供应商调用与费用增量为零，原累计 CNY1.00 上限不重置。TaskService 自动轮换、运行中有效 Key 期限与 hold 归属、原生缓存实际采用、多次链及自动结束清理仍未完成，L09/G01/G02 保持开放。

2026-10-23 的 [Main 候选私有通道报告](results/litellm-native-main-candidate-channel-20261023.json)：已补精确续租/CLAIM/CONSUMING 关联的 RAM 替换、旧副本清零、通道期限更新及原执行者终止能力；新增 29 项、四文件 374 项定向回归通过。TaskService 自动调度和原生缓存实际采用未连接，桌面仍按原期限停止，L09/G01/G02 开放。诊断夹具修复见[回归报告](results/litellm-native-diagnostic-confirmation-wait-20261023.json)，原失败留存，生产期限不变。完整基线及边界以新报告为准。 最终完整 Desktop 基线通过：3786 项通过、3 项跳过，316 份测试文件通过、3 份跳过；后续 44/10/35 项 Node 合约全部通过。最终类型检查、完整 lint（0 错误/582 警告）及原生运行时/协议检查通过。完整 Goal、L09/G01/G02 和整链 L23 仍开放。


2026-10-23 的 [L09 Main 轮换持久日志报告](results/litellm-native-main-rotation-journal-20261023.json)：续租和候选 ISSUE/CLAIM 已接原子持久记录、原始来源校验及领取状态单向推进，陈旧任务保存保留并发进展，重开原号不恢复领取权。尚未接自动调度、通道/缓存和真实采用，L09/G01/G02 开放；供应商增量 CNY0.00。 新增 28 项日志用例通过；完整 Desktop 为 3753 通过、3 失败、3 跳过，未记整套通过。三份未改动失败文件原样串行复测为 135 通过、1 失败：图表/历史回放两文件 128 项通过，诊断文件 7 通过/1 失败，原 no-stream-deltas 通过，但正向套件返回 UNKNOWN，根因未确定。最终类型检查、完整 lint（0 错误/582 警告）、44/10/35 项 Node 合约和运行时/协议检查通过。

2026-10-23 的 [L09 Main 轮换签名客户端报告](results/litellm-native-main-replacement-client-20261023.json)：补独立续租/候选 ISSUE/CLAIM 与原操作 GET，持久化冻结意图先于签名，失去回执仅查询原号，材料通过原受限字节消费者并清零。新增 60 项、最终定向 191 项通过；完整 Vitest 保留 3726 通过/2 失败/3 跳过，两份未修改失败文件原样串行复测通过；最终类型/lint/协议边界及 44/10/35 项脚本通过。未接 TaskService 自动调用、持久日志和私有通道/缓存，不是桌面轮换整链，L09/G01/G02 开放。供应商增量 CNY0.00。


2026-10-23 的 [L09 轮换 Key 清理报告](results/litellm-native-key-cleanup-20261023.json)：Java 与 PG 从本人已接受的原凭据动作或候选 ISSUE/CLAIM 回执确定精确清理目标，复用原独立签名、原子撤权/审计与事务外原生删除；无确认保持 PENDING，GET 不重试。12 单元、55 项不同集成最终通过，含 20 项基线及候选/原 Key 清理、采用和原 HTTP/mTLS。首轮保留 1 项测试夹具重设桩导致的空指针错误；只修测试后，原失败项定向复测通过，697 份生产 class 的 SHA-256 两轮一致。上述通过数按不同用例汇总，不表示一次整套通过。 V001–V024 不变，隔离容器已核对回收，供应商调用/费用增量为零。未完成 Main 自动轮换/结束时调用、通道/缓存、多次链或自动清理 worker，L09/G01/G02 开放。

2026-10-23 的 [L09 签名采用报告](results/litellm-native-key-adoption-20261023.json)：Java 复用原实际候选 hold 的 Main 签名，将不可变首次采用与旧 Key 业务撤权原子提交；采用后新请求不依赖旧 Key 存活，旧已发送请求仍可收尾。10 单元、65 集成通过，含 19 项基线/升级和 46 项采用/来源/原 mTLS 回归。V001–V023 不变，隔离容器已核对回收，供应商调用/费用增量为零。原生删除仅验证既有显式核对与 API 夹具；Main 自动轮换、通道/缓存切换、多次链及自动/结束时原生清理未完成，L09/G01/G02 开放。

2026-10-23 的 [L09 原生认证来源报告](results/litellm-native-key-authentication-observation-20261023.json)：保存可信 post-auth 与原 hold 的不可变关联，已独立签发/领取的首次候选可受限暂扣并由本人精确发现；确认/发送和撤旧继续关闭。10 项单元、51 项集成通过，含 18 项基线/升级、候选认证/并发/撤权/回滚及原发现/mTLS 一次发送回归。原 V001–V022 不变，隔离容器已核对回收，无真实 LiteLLM/供应商调用。Main 自动调用、通道/缓存切换、签名采用、撤旧及多次链未完成，L09/G01/G02 保持开放。

2026-10-23 的 [L09 候选签发/领取报告](results/litellm-native-key-replacement-delivery-20261023.json)：Java 已接独立 ISSUE/CLAIM 签名及原回执，复用一次原生创建、加密 Redis 交付和一次领取；V022 仅开放已签名的候选分支，原 V001–V021 不变。最终 10 单元、101 项不同集成通过，保留首轮陈旧版本夹具的 2 失败/7 错误；第二轮只改测试后 14 项新范围全部通过。696 份生产 class 相同，15 个精确容器已回收，没有真实 LiteLLM/供应商调用。Main 自动调用、缓存/通道切换、实际请求采用和撤旧仍待开发，G01/G02 继续开放。

2026-10-23 的 [L09 签名续租控制报告](results/litellm-native-key-replacement-control-20261023.json)：Java 已接 Main 独立签名挑战、一次租约 CAS 续期/首次候选准备及原回执 GET；续租、消费、候选、回执与审计同事务提交，重放和查询不重做。V021 保留前 20 份迁移及候选发送屏障。最终 10 项单元、67 项不同集成通过，保留沙箱 bind、审计投影及旧迁移夹具失败。正向为实际 PG 业务组件，HTTP 为拒绝/归属/回滚验证；没有原生候选签发、Main 自动调用/采用或撤旧，G01/G02 仍开放。14 个精确容器已确认回收，新增供应商调用及费用为零。


当前开发范围以[第二版范围](../../docs/specs/litellm-native-current-scope.md)为准。本页下方注明日期的实验记录保留当时边界，不将旧独立准入、旧 SQL 迁移或 AGT 规划当作当前执行入口。

测试由 JUnit 5、Maven Surefire/Failsafe、Testcontainers 和 Playwright Test 管理。`verification/` 保存验收说明及 PRD I02 取证兼容入口；`scripts/` 继续负责部署、迁移、导出和管理员恢复操作。

2026-10-22 的 [L09 同代次换 Key 准备报告](results/litellm-native-key-replacement-intent-20261022.json)：增加内部候选意图与 V020 不可变关联，当前业务授权及租约序列重核、并发唯一候选、同号原意图和晚期撤权回滚，不修改原 Key 到期/租约/任务/请求。没有公开轮换接口或原生签发；候选被明确禁止发送，Main 采用及撤旧仍待接通。5 项单元、73 项不同 PG/Redis 检查最终通过；保留首轮 SQL 别名失败及第二轮旧迁移数量断言失败，后者修正为完整历史不变后仅定向复测该项，不能说一次整套通过。三轮共 14 个精确容器已确认不存在，没有新增供应商调用或费用，G01/G02 继续开放。

2026-10-22 的[企业默认模型界面报告](results/litellm-native-default-model-ui-20261022.json)：A04 原先只能清除默认值，现可搜索/分页选择活动模型，经预览设置或清除。最终 4 项 Chromium 通过：真实 Java/PG 验证无资格拒绝与清除，另 3 项响应夹具验证修改后重做预览、回执丢失查原命令、冲突/失权及预览受阻/过期；不作为真实资格模型设默认或员工调用通过。已有 79 项前端单元、应用/测试类型、lint 与生产构建通过。保留前两轮测试夹具失败，最终整组重跑通过；三轮测试标签下容器/网络/卷为空，20 个已记录容器已确认不存在。无供应商调用或新增费用，完整计划未完成。

2026-10-22 最新的[真实主体与预算解析 Compose 报告](results/litellm-native-diagnostic-subjects-20261022.json)：生产主体服务真实建立企业和三级部门映射，实际原生月预算、专用诊断 User 的组织成员关系/Team 以及四份预算控制由生产解析器核对，再完成一次 Key 领取、七次原生调用、八项桌面诊断、自动清理和七份费用读回。修正 Java 错把可空旧 User 字段当作组织成员关系的校验；30 项相关单元与 1 项整链通过。首轮第 5 项原生 400 根因未确认，补观测后的第二轮通过不代表修复。两轮 8 个 Compose 容器、3 个源码探针及项目网络/卷均已独立确认清理。检查受理、模型响应/费率仍为夹具，完整成本/入口来源、正式许可和员工正向仍开放，新增供应商费用为零。

2026-10-22 后续的[本机 Compose 诊断整链报告](results/litellm-native-diagnostic-compose-20261022.json)：业务 PG、Redis、原生 PG 和 LiteLLM 已在同一隔离 Compose 项目中运行，宿主 Java/真实 Electron 完成八项诊断、自动 Key 清理和七份原生费用核对。1 项整链与 4 项相关单元检查通过；三轮 12 个容器及各项目网络/卷已独立确认清理，旧环境 PG/Redis 保留运行。修正测试会话过早创建和在 Main bootstrap 内等待工作者的夹具时序，没有修改生产期限或重复签发。模拟许可、业务受理/预算解析、本地模型及费率边界保留，完整服务来源、资格激活和员工正向仍未验收，新增供应商费用为零。

2026-10-22 后续的[诊断工作者、自动清理和原生费用同次报告](results/litellm-native-diagnostic-worker-fees-20261022.json)：实际 Spring 工作队列驱动生产检查 handler，真实 Electron/网关八项诊断及原报告后，由清理 worker 自动撤销原 Key 并收敛 `SUCCEEDED / CLEANUP CONFIRMED`。七份原生费用日志通过原报告与调用身份核对，生产 FEES 来源通过；业务受理/预算路径、认证上下文、模型及费率仍是明确夹具，许可只在隔离测试入口模拟，不代表真实 CNY/供应商结算、完整资格或员工正向执行。1 项同次联调与 4 项原报告单元检查通过，重复运行不累加；两轮所属 12 个容器和最终 9 个原生进程已核对退出，新增供应商费用为零。

2026-10-22 后续的[同次桌面与真实 LiteLLM 开发联调报告](results/litellm-native-diagnostic-litellm-workbench-20261022.json)：实际原生受限 Key 签发、认证、物理 mTLS 策略、七次 Responses、八项桌面诊断及原签名报告通过，原 Key 已经真实适配器删除并查回缺失。业务受理/预检、登录及模型响应仍是明确夹具，企业许可按授权仅在隔离测试入口模拟，未验证完整检查调度、清理 worker、费用、资格或员工正向执行。另修复原生忽略非 YAML 后缀配置的问题，2 项实际启动检查与 1 项不模拟许可的员工原生拒绝回归通过。六轮所属 35 个容器已独立核对回收，新增供应商费用为零；下文早期报告保留当时范围。

2026-10-22 的[真实桌面诊断到 Java 联调报告](results/litellm-native-diagnostic-workbench-20261022.json)：实际 Electron 工作台经真实 app-server 完成八项检查，生产 Java/PG/Redis 核对一次 Key 领取、七次 Main 签名确认/发送占用和一次原报告入库，查询不新增调用。检查前置、原生 Key/readback、登录及模型响应是明确夹具；实际 LiteLLM 签发、预算、策略通道、费用和激活仍未验收。4 项原报告单元检查、1 项完整桌面联调、Desktop 构建/类型及新脚本 lint 通过；未重复全套 Desktop/Java 测试。四轮共 12 个所属容器与最终 9 个观察到的原生子进程已核对退出，没有新增付费调用。

2026-10-22 的[直连入口与原报告服务范围接线报告](results/litellm-native-direct-ingress-20261022.json)：新增显式 Docker 单 worker 直连拓扑，核对实际发布端口、入口进程、当前签名 PID 链及原模型观察，V017 随原检查保存来源，SERVING_FLEET 按原报告和当前来源判定。46 项采集器、40 项 Java 单元、70 项不同 PostgreSQL 集成、1 项实际 native Docker 检查及数据库校验脚本通过；重复运行不累加。实际 Docker 检查与 Java 来源夹具独立记录，没有组成同次完整链。配置、采集/签名/上传与复现步骤见[入口说明](native-source-contract/native-direct-ingress.md)。其他拓扑、实际供应商审核和完整诊断→激活→员工链仍未验收。

2026-10-22 后续的[原检查成本资格接线报告](results/litellm-native-cost-qualification-20261022.json)：V016 在原检查事务中保存成本、独立人民币审核和声明进程的价格保持来源，生产 COST 判定据此核对原报告及当前绑定。资格、激活和员工模型列表一致处理已解决的历史占位缺口，其他缺口仍阻断；历史快照不改写。15 项不同 Java 单元和 42 项 PostgreSQL 集成检查通过，14 个测试容器已回收。完整服务范围、实际供应商审核与完整诊断→激活→员工链仍待完成，未取得生产资格。

2026-10-22 的[价格版本保持判定报告](results/litellm-native-price-retention-20261022.json)：实际导入模块身份和全部声明进程价格匹配已接诊断前置及原检查提交，另要求人民币审核覆盖诊断完整期限。51 项不同 Java 单元、32 项成品策略检查和 1 项真实 LiteLLM/Prisma/PostgreSQL 联验通过；重复运行不重复计数。COST/完整服务范围的生产资格及完整诊断→激活→员工链仍未接通，不将本次局部通过记为计划完成。

当前 LiteLLM 接入目标采用企业版原生模型/凭据、费用与预算，固定参考 core 1.106.0 + enterprise 0.1.76，以[管理项目边界](../AGENTS.md)、[接入架构](../../docs/specs/litellm-integration-architecture.md)和[实施计划](../../docs/specs/litellm-a04-implementation-plan.md)为准。[2026-10-14 OSS ADR](../../docs/adr/2026-10-14-litellm-oss-native-capabilities.md)及下方旧批次结果保留历史含义；旧 Java 账本/秘密卷/配置包通过不能代替当前原生方案验收。正式验收仍需对应企业版环境、真实 DB/Redis/API、预算/费用故障与当前 Electron/app-server 证据，不把本地夹具作为生产能力。不调用 Provider，不重置累计 CNY 1.00 上限。

当前 `codex/litellm-native-integration` 分支已删除旧账本、凭据卷、部署包和延期正文的专属实现及测试；下方对应批次是历史记录。当前框架不创建 Provider 凭据卷，不再运行 `credential-rotation.spec.ts`、`secret-maintenance.spec.ts` 或旧部署执行器测试。原生页签为唯一凭据、映射和价格入口；旧凭据删除预览、旧退役入口与 `LEGACY_PACKAGE_V1` Key 运行分支均已删除。保留新基线安装/拒绝旧库、共享业务元数据与原生操作隔离测试；具体变更和本轮验证见[分支拆分记录](../../docs/specs/litellm-native-branch-extraction.md)。

声明进程实际加载价格的本轮验证见[成本来源报告](results/litellm-native-process-cost-source-20261022.json)。Python 使用固定镜像、当前策略只读挂载及断网环境；Java 使用真实本机证书通道与明确 HTTP 夹具、隔离 PostgreSQL。它们分别验证实际原生读取和 Java 比较/业务来源，尚未组成 Java 到真实网关的同次完整联验，不代表 CNY 结算、价格冻结、完整服务范围或生产资格通过。

后续[真实配置通道联验](results/litellm-native-process-configuration-20261022.json)已将 Java 薄适配器连到实际 LiteLLM/Prisma/PostgreSQL：两个虚构价格版本和原命名凭据 HMAC 在重载及同地址进程重启后保持一致，旧进程身份拒绝，删除一版不影响另一版。105 项策略、15 项 Java 单元和 1 项真实联验通过；不调用模型，不代表实际人民币费率、完整服务范围或检查/激活/员工整链。复现命令和镜像摘要见[当日记录](../../docs/specs/litellm-a04-development-20261022.md#java与真实原生进程的配置联验)，默认测试不隐式启动该 opt-in 联验。

所选检查报告、生产资格判定、原激活回执及员工模型策略的接线验证见[资格接线报告](results/litellm-native-qualification-wiring-20261022.json)。8 项单元、34 项 PostgreSQL 集成和 2 项 Chromium 响应夹具通过；独立成本、完整实例范围和费用的通过结果仍是显式测试夹具，生产来源未齐时保持受阻，未完成真实检查/激活/员工调用整链。

原检查费用观察与真实 FEES 判定见[费用来源报告](results/litellm-native-diagnostic-fee-source-20261022.json)。保留原生逐调用费用，独立验证原报告、调用和清理后的来源；该结果不确认 CNY 或供应商最终结算，完整成本与全部服务实例来源仍缺。具体测试数量、初次失败及未验证范围以报告为准。

分时星期时区和原价格迟到回调见[成本身份报告](results/litellm-native-cost-identity-20261022.json)。`NativeProcessConfigurationIT` 使用当前 Java 适配器核对真实重载/重启的 `weekday_timezone`，`native-source-contract/check-late-cost.py` 核对原生日志计价及费用 payload 的原请求身份。它们没有写入真实迟到费用或核验供应商账单，不能替代 CNY/全服务范围的生产资格来源。

显式全天日期另用 [off-peak-dates-v1](../litellm-runtime/off-peak-dates-v1/README.md) profile，包含日期输入、版本保存和实际计价代码采用证明。测试命令见[日期探针说明](native-source-contract/README.md#显式全天日期)，当次结果见[日期规则报告](results/litellm-native-off-peak-dates-20261022.json)。日期为显式配置，不自动推断节假日；旧 cost-replay 镜像仍作为忽略该字段的基线对照。

独立人民币依据的部署格式、审核责任与重启要求见[来源说明](native-source-contract/native-cny-price-source.md)，定向验证见[来源报告](results/litellm-native-cny-source-20261022.json)。只有实际加载价格与独立部署审核完全一致才移除人民币来源阻断，提交时重核；合成测试不确认实际供应商费率，也不授予价格保持、完整服务范围或 COST 资格。

## 当前统一工作台验收入口（2026-10-20 清理后）

桌面验收只通过生产 Main、preload 和原工作台。构建后从仓库根目录运行：

```sh
npm --prefix desktop-app run build
node desktop-app/scripts/verify-workbench-native-chat.mjs
node desktop-app/scripts/verify-workbench-native-chat.mjs --queued-follow-up
node desktop-app/scripts/verify-workbench-native-chat.mjs --steer
node desktop-app/scripts/verify-workbench-native-chat.mjs --tools
node desktop-app/scripts/verify-workbench-native-chat.mjs --auto-compact
node desktop-app/scripts/verify-workbench-native-chat.mjs --skills
node desktop-app/scripts/verify-workbench-native-chat.mjs --plugins
node desktop-app/scripts/verify-workbench-native-chat.mjs --goal
node desktop-app/scripts/verify-workbench-native-chat.mjs --goal-existing
node desktop-app/scripts/verify-workbench-native-chat.mjs --cold-restart
node desktop-app/scripts/verify-workbench-native-chat.mjs --git-commit
node desktop-app/scripts/verify-workbench-native-chat.mjs --git-commit --scenario git-model-unavailable
node desktop-app/scripts/verify-workbench-native-chat.mjs --git-commit --scenario git-cancel-before-send
node desktop-app/scripts/verify-workbench-native-chat.mjs --git-commit --scenario git-cancel-stream
node desktop-app/scripts/verify-workbench-native-chat.mjs --git-commit --scenario lost-confirm-ack
node desktop-app/scripts/verify-workbench-native-chat.mjs --scenario lost-confirm-ack
node desktop-app/scripts/verify-workbench-native-chat.mjs --scenario wrong-turn
node desktop-app/scripts/verify-workbench-native-chat.mjs --scenario authentication-failure
```

默认场景验证同任务/thread 三轮、不同短期 Key、原终态签名、丢生命周期/闭合回执后只 GET，以及刷新零新增调用。`--scenario` 验证单轮拒绝或不确定结果；本地登录、业务权威和 Provider 响应都是明确夹具，不计真实 Java、企业授权或 CNY 验收。旧公开 `enterpriseChat`、`enterpriseCatalog`、`enterpriseTasks` 不再存在，旧独立员工聊天、followup、continuation 和 Java 包装脚本已由此入口替代；原 IPC 回包故障用例不再针对已删除入口运行，丢网络回执的恢复场景改由实际工作台验证。以上说明当前入口和断言范围；本轮结果及分轮复测事实记入分支拆分记录。

2026-10-27 的[受管入口逐项验收](../../docs/specs/litellm-managed-entry-acceptance-20261027.md)另保留逐轮失败、修复及复验。`--queued-follow-up` 核对自动发送而不再次点击，`--auto-compact` 用合成 usage 触发原生自动压缩，`--cold-restart` 只核对完成后的历史恢复及零新增调用。当前本地夹具按 V2 bootstrap 身份显式选择保留的 V1 hold，不能当作 V2 最终原子准入整链。长工具自然到期、同连接凭据隔离和原生进程重启的独立探针使用 `node desktop-app/scripts/verify-native-provider-key-refresh.mjs /tmp/native-key-refresh.json --long`；它不包含 Main、Java 或 LiteLLM，不与工作台夹具拼接为整链证据。

`--git-commit` 通过原提交弹窗生成并提交，在同一临时仓库核对原结果查询、刷新、完整 Main 重启、线程归档/聊天列表隔离及凭据清理。取消场景核对零暂存/提交，流式场景向原生连接实际转发部分 SSE，UNKNOWN 保留原记录；模型不可用场景核对零执行。Java/LiteLLM 联验在现有完整 employee + atomic-admission 模式上追加 `-Ddaswork.native.desktop-diagnostic-git-commit=true`，复用同一个 `NativeDiagnosticWorkbenchIT` 和生产员工入口，具体命令与各轮状态见 [L11 报告](results/litellm-git-commit-message-20261027.json)。本地网络场景与真实 V2 联验分别记录，不相互替代。

2026-10-27 当批结论（旧任务 Key/V2 链路）：L11 本机实现、四项网络场景、完整 Desktop 基线及真实 Java/LiteLLM V2 员工 Git 正向验收通过。正式企业许可、真实供应商 CNY/收费、完整预算边界及其他部署拓扑仍未验收，不因本次通过关闭 L23。

实际 Java/PG 联验继续由 `NativeTurnActivationIT` 的 `daswork.native.desktop-java=true` 和 `daswork.native.desktop-java-terminal=true` 显式门禁启动。Java 自动以临时 0600 配置调用统一脚本的 `--java-refusal` 或 `--scenario`，核验原签名任务/准备、真实 Key 拒绝、可见停止按钮、生命周期原 GET 恢复，以及缺少实际发送来源时闭合明确拒绝；deadline 场景使用原 Java/PG 时钟。不得把手写本地配置或夹具权威当作该联验通过。

实际桌面诊断到 Java 的联调由 `NativeDiagnosticWorkbenchIT` 单独持有隔离 PostgreSQL/Redis、TLS CA 和随机端口。先构建 Desktop，再在 `management/backend` 执行：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeDiagnosticSuiteOutcomeTest -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeDiagnosticWorkbenchIT -Dfailsafe.failIfNoSpecifiedTests=false \
  -Ddaswork.native.desktop-diagnostic=true
```

该用例自动向 `verify-workbench-native-diagnostic.mjs` 交付临时 0600 配置并清理；不依赖共享数据库、已有登录文件或 `.env.local`。实际 Main 通过 preload 白名单操作，固定 app-server 来自项目依赖；Java 的会话登录上下文、已受理检查、原生 Key/readback 及 HTTPS 模型响应仍是夹具。`target/native-diagnostic-workbench.json` 保留脱敏 HTTP 计数、七次原生 thread/turn/调用身份与功能视图，JUnit 同时核对正常数据库约束和一次交付。它不会发放生产资格，也不覆盖打包系统链接或真实 LiteLLM 预算。

在上述命令追加 `-Ddaswork.native.desktop-diagnostic-litellm=true` 可运行[真实 LiteLLM 开发运行时增量](results/litellm-native-diagnostic-litellm-workbench-20261022.json)。它另持有原生 PostgreSQL、固定 `daswork/litellm-native-policy:246c0e12-yaml-config-v1` 镜像及真实 mTLS 控制接口，核对镜像 ID 和全部策略模块摘要；通过原签发服务/操作租约生成一次受限 Key，再由实际 Main 私有领取，七次 Responses 和八项功能结果、原报告入库及原 Key 删除读回通过。结果保存在 `target/native-diagnostic-workbench-litellm{,-node}.json`。模拟许可启动器只允许 `DASWORK_NATIVE_CONTRACT_TEST=1`、显式模拟开关及 `key-postgres/native_keys` 隔离数据库；生产模块不导入它。

该模式的已受理检查、候选创建确认、Java 业务预算路径解析和登录上下文仍是前置夹具，完整 handler 调度/清理 worker、原生预算边界、真实供应商费用、资格激活均未验收。本地 Provider 仅返回合成 Responses，不读取 `.env.local`、不产生供应商费用。联调发现原生只加载 `.yaml/.yml`，旧 `.json` 夹具使用户预算按 UTC 重置；已修正夹具，并在生产 ASGI 工厂提前拒绝不支持的扩展名。有效 YAML 启动及三类不支持扩展名的两项定向原生测试通过。

同时追加 `-Ddaswork.native.desktop-diagnostic-worker=true` 可覆盖上述模式未包含的生产检查调度、自动 Key 清理和实际原生费用读回。当前测试驱动在 Main 登录后，通过仅存在于隔离夹具的本机随机路径启动 Spring 工作者并只读等待 `CHECKING`，随后启动 Main 原检查；不在生产 bootstrap 请求内等待工作者，不推进业务阶段。诊断及清理后由管理员 Web 身份调用生产费用读取服务。结果另存 `target/native-diagnostic-workbench-worker{,-node}.json`；旧轮最终 JUnit XML 归档为 `target/native-diagnostic-workbench-worker-junit.xml`。该模式仍不替代真实业务受理/预算路径预检、供应商费用与资格激活，旧轮边界见[报告](results/litellm-native-diagnostic-worker-fees-20261022.json)。

用户指定的本机 Docker Compose 开发测试使用以上三个开关，再追加 `-Ddaswork.native.desktop-diagnostic-compose=true`。当前测试创建两个独立项目：[基础设施清单](compose.native-workbench.yml) 持有业务 PostgreSQL、Redis、原生 PostgreSQL 和一次性 schema 初始化容器，[网关清单](compose.native-workbench-gateway.yml) 只持有一个 LiteLLM；两者共享本次专用网络。Java 控制器/工作者及 Electron 仍在宿主进程运行。镜像必须已安装，核对固定原生镜像 ID 和策略模块摘要，不自动拉取。所有发布端口只绑定回环，数据库使用临时存储；随机凭据和 TLS 文件位于权限受限的临时目录，结束后分别清理两个项目并复查容器、网络和卷为空。该模式结果仍存 `target/native-diagnostic-workbench-compose{,-node,-cleanup}.json`；拆分前的单项目历史结果见[旧轮报告](results/litellm-native-diagnostic-compose-20261022.json)，不能用当前清单摘要替代其历史摘要。

该模式不读取旧 `deployments/ai-gateway-validation/.env.local`，也不连接或修改现有 Compose 项目、共享数据库或持久卷。网关现以精确 CLI 工厂、显式单 worker 和 TLS 4000 启动；隔离测试的 `sitecustomize` 仅在明确 uvicorn 模块启动且两个模拟开关及数据库范围全部满足时安装许可夹具，不修改成品生产模块。入口观察还不等于完整签名 PID 来源或业务资格。基础设施就绪后才创建原测试会话和检查意图，不延长已受理检查或生产租约。业务受理前检、人民币供应商依据、激活及员工正向仍单独接通和验收。

在上述四个开关基础上追加 `-Ddaswork.native.desktop-diagnostic-subjects=true`，可去掉主体/预算解析替身。生产 `NativeSubjectService.plan/provision` 经原生 API 建立企业与根/父/叶部门，读取月周期并按正常数据库约束完成四份映射及 11 步发送记录；独立诊断 User/Team 经原生接口预置，生产解析器加载 SHA 固定来源，读回真实成员关系与四层预算，生产 Key 发送者再次核对。结果和清理另存 `target/native-diagnostic-workbench-subjects{,-node,-cleanup}.json`，XML 归档为 `target/native-diagnostic-workbench-subjects-{adapter-,outcome-}junit.xml` 及 `target/native-diagnostic-workbench-subjects-junit.xml`，完整命令见[报告](results/litellm-native-diagnostic-subjects-20261022.json)。原检查受理仍直接预置，供应商人民币审核/价格、生产入口/PID 来源尚未加入同次前检；错误观测仅保留固定类别、耗时和有界响应摘要，失败后仍等待原 worker 清理。首轮 400 根因保持未解决，不放宽生产期限或反复重试未知签发。

当前配置观察模式在主体模式上追加 `-Ddaswork.native.desktop-diagnostic-configuration=true`，通过单管理通道核对模型版本、凭据及实际价格，不依赖 fleet／PID／逐 worker 采集。历史入口／PID／进程配置各轮结果仍按原范围解释，完整证据保留在 `results/`；相关旧测试开关和采集器已删除。


`desktop-app/tests/e2e/enterprise-workbench-authority.e2e.ts` 使用实际隔离 Java/PG/Redis 验证无资格草稿不可选、生产模型选择拒绝、延迟目录回包和换号隔离。显式设置 `DASWORK_WORKBENCH_AUTHORITY_REAL_E2E=1` 后单 worker 运行；旧 catalog/native-task 页面用例已退出。`enterprise-task.e2e.ts` 仍是 Main 身份/签名对真实 Java 的合同测试，原生 thread ID 属于夹具观察，不声明桌面 UI 或模型推理通过。

### 当前实际 Java 桌面联验的复现前提

本轮使用 OpenSSL 3、当前七模块策略层及原生产 Electron 构建。下列命令针对 2026-10-20 清理后的源码；下方 2026-10-17 的历史默认镜像和模块记录保持原含义。先从仓库根目录核对基础镜像并离线构建一个独立测试 tag：

```sh
docker image inspect daswork/litellm-native-runtime:246c0e12-cost-replay-v1 --format '{{.Id}}'
# 本轮基础 ID：sha256:d28bef044eefe86d97ea3ffa3669e62ca15e2dd063ad63497864b4a10195ef12

docker build --pull=false --network=none \
  --build-arg NATIVE_RUNTIME=daswork/litellm-native-runtime:246c0e12-cost-replay-v1 \
  -t daswork/litellm-native-cleanup-20261020-policy:workbench-java \
  management/litellm-runtime/native-policy-v1

docker image inspect daswork/litellm-native-cleanup-20261020-policy:workbench-java --format '{{.Id}}'
# 本轮结果 ID：sha256:e3ec3418583fd42490acfca96887cb598a41efdac76712de303817919898995f
```

基础镜像必须已在本机，构建不拉取依赖或覆盖旧 tag。运行前须确认实际 ID 与本轮冻结值一致；Java 夹具还会核对 runtime 安装清单、全部策略模块（当前含 credential.py 共八个）及三个许可门禁源码摘要，不符时直接拒绝。旧镜像需以新 tag 重建后才能跑当前源码联验。镜像构建成功不代表企业授权或模型资格通过。

在 `management/backend` 执行两个实际桌面方法。`/usr/local/bin` 中必须是支持夹具 `x509 -days 0` 的 OpenSSL 3；两个 image 参数分别固定 tag 与容器启动后的实际 ID：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  '-Dtest=ModelGrantIT' \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Dfailsafe.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessActualEmployeeSignsJavaPreparationAndRetainsNativeKeyRefusal+businessActualMainReportsNativeTerminalToJava' \
  -Ddaswork.native.desktop-java=true \
  -Ddaswork.native.desktop-java-terminal=true \
  -Ddaswork.native.desktop-java.image=daswork/litellm-native-cleanup-20261020-policy:workbench-java \
  -Ddaswork.native.desktop-java.image-id=sha256:e3ec3418583fd42490acfca96887cb598a41efdac76712de303817919898995f
```

pending-hold 夹具冻结真实 PG 活动限额为 8 秒，早于随后创建的 9 秒 hold 和 9.5 秒网关轮询；另外两个 deadline 场景为 20 秒。验证保留真实 PG 至少经过 8/20 秒、原 claim 响应前唯一执行进程在到期后 4 秒内停止、最终全部所属进程退出，以及 UNKNOWN 和零伪造 lifecycle 断言。终态后合法 metadata/history 连接与实际执行进程分别核对。生产期限、hold 规则和网关轮询规则未改。各次首次失败、夹具修正、生产缺陷与定向复验分轮记录在[本轮机器汇总](results/litellm-native-cleanup-20261020.json)，不累加重复用例，也不将生产 Key 拒绝等同于完整企业正向推理。

本轮实际结果为上一轮 7 个 terminal 通过，再对修复后的原 Stop 链单独复验 Keyrefusal 1 项通过；没有重复运行已通过的 7 项，也不宣称上述 8 项在同一轮全部通过。最终归档保留原 8 项 XML 中的旧 Keyrefusal 失败，另存最终单项成功 XML；以机器汇总的分轮范围读取结果。Keyrefusal 暴露的生产 pre-turn Stop 缺陷已通过仅工作台声明的 interrupt 能力修正，普通 Native 仍等待真实 turn 边界；专项 4 文件 146 项及最终 lint、类型、构建、边界检查通过，完整单元轮次未再次执行。

下方有日期的旧批次保留原始验证范围与报告含义，旧文件名不是当前执行入口。新安装使用原生专用数据库基线；已有旧 AI 开发库需人工选择重建，任何验收命令都不应自动转换或清空现有库/卷。

## 当前管理端原生验收入口（2026-10-20 清理后）

准备已构建的后端 JAR、前端 `dist/` 和本机已核验的固定原生镜像后，从 `management/frontend` 执行相关 API 与 Chromium 回归。默认执行 43 项，另有 2 项原生运行时用例按 opt-in 配置跳过：

```sh
pnpm exec playwright test tests/api/host-startup.spec.ts tests/api/command-backup.spec.ts 'tests/e2e/ai-.*' --project=api --project=chromium --workers=1
```

两项原生正向用例分别启动 Playwright 进程，每条命令创建独立 Compose 项目和空原生数据库。原生夹具按 worker 持有服务，`reset()` 会严格拒绝已有原生记录；把这两个文件合并到同一命令会复用前一用例的数据并在初始化校验时失败。按以下顺序分别运行，并使用独立输出目录归档证据：

```sh
native_browser_image_id=$(docker image inspect daswork/litellm-native-runtime:246c0e12-cost-replay-v1 --format '{{.Id}}')

MANAGEMENT_NATIVE_BROWSER=true \
MANAGEMENT_NATIVE_IMAGE="$native_browser_image_id" \
MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID="$native_browser_image_id" \
pnpm exec playwright test tests/e2e/ai-native-management-positive.spec.ts --project=chromium --workers=1 --output=test-results/native-management-positive
cp test-results/playwright.xml test-results/native-management-positive.xml

MANAGEMENT_NATIVE_BROWSER=true \
MANAGEMENT_NATIVE_IMAGE="$native_browser_image_id" \
MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID="$native_browser_image_id" \
pnpm exec playwright test tests/e2e/ai-native-subject-positive.spec.ts --project=chromium --workers=1 --output=test-results/native-subject-positive
cp test-results/playwright.xml test-results/native-subject-positive.xml
```

镜像先按本地 image ID 固定，再由夹具检查容器实际身份和安装清单。两项用例不调用 Provider；凭据采用、CNY 费用来源和 Organization 企业授权继续保留各自的未核验或拒绝状态。默认回归与两项原生用例分别记录结果；历史报告仍保留原日期和范围。

人员有效模型与当前预算的只读接线见[人员查询报告](results/litellm-native-person-ai-read-20261022.json)。定向 Chromium 入口为 `tests/e2e/person-ai-read.spec.ts`，共用预算展示和人员详情回归分别为 `ai-native-budget-read.spec.ts`、`user-management.spec.ts`。真实 Java/PG/Redis 验证当前范围与未知来源；正向模型显示使用明确响应夹具，不能计为真实模型资格或企业预算验收。

## 运行

准备 Java 21、Node.js 22、pnpm 10.34.5、Python 3、OpenSSL 3 和正在运行的 Docker。Python 只提供恢复 CLI 的 PTY 终端传输，不执行断言或生成报告。

隔离 TLS 夹具用 `openssl x509 -days 0` 验证已到期证书，要求支持该参数的 OpenSSL 3。本机 `/usr/local/bin/openssl` 为 3.6.2，系统 `/usr/bin/openssl` 的 LibreSSL 3.3.6 不支持该命令；运行 Maven 前须将正确目录置于 PATH，例如 `PATH=/usr/local/bin:$PATH ./mvnw ...`。这是测试工具前提，不修改生产 TLS、证书过期规则或业务期限。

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
| 后端单元 | `backend/ruoyi-admin/src/test/java/` 下 `*Test` | 原生协议、参数、TLS 边界、身份和业务规则 |
| 原生数据库基线 | `NativeBaselineIT`、`scripts/verify-enterprise-database.sh` | 新装/重复、历史预检拒绝、DDL 前结构与数据保持、V009 失败回滚/重试 |
| 原生集成 | `gateway/NativeExecutionCredentialIT`、`credential/NativeProviderCredentialIT`、`model/NativeModelRegistrationIT`、`gateway/NativeTurnActivationIT` | 隔离 PostgreSQL/Redis 下的凭据、Key 一次发送/交付/UNKNOWN、模型注册/引用保护、任务与 turn 权威 |
| 原生主体与诊断约束 | `NativeSubjectIT`、`NativeBudgetQueryIT`、`NativeBudgetAdjustmentIT`、`NativeModelCheckIntentIT`、`ModelRetirementInvariantIT` | 原生主体/预算、并发幂等、诊断 Key/call/cleanup 与签名拒绝、退役互斥；内部 fixture 不开放生产检查或资格 |
| 共享业务 | `AiCatalogIT`、`ModelGrantIT`、`AiOperationIT`、`EnterpriseContractIT` | 模型身份、Provider 配置、组织授权、命令幂等、严格合同及真实 HTTP |
| 前端单元 | `frontend/tests/unit/` | API 字段投影、命令恢复、会话隔离、轮询和迟到响应 |
| 原生页面 | `frontend/tests/e2e/ai-native-*.spec.ts` | 原生凭据/映射/价格输入与只读状态、原编号查回；旧页签不再展示 |
| 共享页面/API | `frontend/tests/e2e/`、`frontend/tests/api/` | 组织、人员、认证、导入、恢复、模型/Provider 配置及权限 |

旧 Java 金额账本、凭据卷、配置包、旧 Key 合同及旧映射退役专属测试已移除。只保留原生执行和共享业务所需测试；通用 V001–V008 迁移保持原校验和，旧 AI 升级迁移测试已退出，当前验证原生 V009 新基线安装、重试及拒绝旧库。`NativeV1AdminAdapterTest` 使用隔离 HTTPS 夹具覆盖证书 pin、重定向、丢响应不重发和绝对超时，原生 API 夹具不等同于真实企业环境验收。

JUnit 单元测试默认执行。Failsafe 在 `integration-tests` profile 中执行带 `integration` 标签的 `*IT`，每类独立 JVM。Docker 不可用时应报告失败，不能将其算成通过。Playwright 为每次运行生成独立 Compose 项目、随机本机端口和测试凭据，使用空环境文件；只清理当次标签所属容器、数据卷和临时镜像，不读取开发/生产配置。

后端重建后测试夹具重载 Nginx 上游，保持浏览器端口不变。宿主启动用例只终止自己的 Java PID，并删除自己的临时配置。恢复 CLI 的容器身份验证不代表生产宿主 sudo 验收。

## 报告与 CI

M1 最新结果和构建摘要见 [交付记录](../releases/enterprise-ai-m1-20261012.json)：126 项单元通过（另有 1 项原有跳过）、122 项真实集成、24 项前端单元，以及分批去重后的 65 项 API/浏览器用例。中途失败和定向复验分别记录；CI 配置已覆盖 Java 21 宿主用例，但远程任务尚未执行。

T05 的 `ModelGrantIT` 在真实 PostgreSQL 上验证授权交集/拒绝、保留失效配置、恢复影响、默认清除、命令/版本并发、审计回滚和停用意图对旧租约的阻断。正向权限使用隔离的本地活动绑定和测试资格端口，仅验证业务计算，不代表 T10/网关准入已经通过；生产仍无资格放行。`AiGrantMigrationIT`（历史用例，已随旧 AI 升级路径退役） 固定 V010→V011，核对旧数据/checksum 原值、重复执行及失败文件整体回滚后恢复。现有 HTTP/导入用例同时核对组织控制版本与事件，控制事件保持真实的 `PENDING`。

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

## 历史批次记录（截至 2026-10-19）

以下各节保留当时的版本、命令、用例名、结果和未完成项。部分标题中的“当前”及 `*MigrationIT`、独立企业聊天脚本均指当时状态；旧 AI 升级测试和旧桌面入口已退役，历史命令不能直接作为当前复现入口。当前运行命令与测试归属以上方说明为准；本轮新基线及统一工作台回归结果另行记录，不用历史通过结果补齐。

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

旧方案验证记录（已随旧实现删除，可从 Git 历史恢复） 对应 V037、原内部 GatewayCredentialService/GatewayBindingLeaseService 的准备阶段发行/领取接线及来源约束。13 项不同 Java 单元、三批去重 216 项真实集成全部通过，无跳过：定向 38、扩大回归 177、新增晚期来源 1。固定 LiteLLM 镜像上实际管理 Key，真实 PG 和加密 Redis 领取前后保持 PENDING binding/PREPARED 代次；原 15 项凭据回归保留，准备凭据 10 项、迁移 2 项新增。24 项凭据用例通过后仅追加并单独运行晚期来源用例，不宣称一次最终 25 项全量运行。账号版本在写入后变化使整个事务回滚，真实 Key create 请求计数为 0。首轮失败的日志/XML/源码/JAR 保留，修复后原断言及 V036 完整来源约束不降低。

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


### MIG-07 当前端点检查（2026-10-31）

新链使用 `ai-native-health.spec.ts`，独立业务与原生 PostgreSQL、Redis、Java、页面和固定策略镜像，经本机 HTTPS 合成上游核验 PASSED/FAILED/PASSED、查询/同命令重放零额外探测、配置及凭据覆盖失效。`ai-native-health-input.spec.ts` 是明确的响应夹具，只验证页面失败和未知交互，不能作为实际原生故障证据。准备 Java 21、Docker、OpenSSL、keytool、已构建的当前后端 JAR/前端 dist 和对应策略镜像；构建完再启动浏览器用例，运行期间不更新这些制品。

```sh
# 在 management/frontend 执行；镜像须已按固定配方构建并核实 ID。
MANAGEMENT_NATIVE_BROWSER=true \
MANAGEMENT_NATIVE_HEALTH=true \
MANAGEMENT_NATIVE_IMAGE=daswork/litellm-native-policy:mig07-live-health-scope-20261031 \
MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID=sha256:fb859e9cbdcc32821c525831e3eeddf266ec036bb333d1a2f0db0f66b269ebf7 \
pnpm exec playwright test tests/e2e/ai-native-health.spec.ts tests/e2e/ai-native-health-input.spec.ts --project=chromium
```

`compose.native-health.yml` 仅在显式开关下启用，沿用原生管理夹具的随机私有 TLS/凭据、安装清单/源码摘要核对和本次项目资源清理，不切换共享 profile、不模拟企业许可、不调用收费供应商。单次成功原生用例有 3 次合成探测，不证明真实 CNY、预算、启用或完整 MIG-07 通过。当前结果及失败修复见[开发记录](../../docs/specs/litellm-mig07-check-command-development-20261031.md)。下列正向链及其既有证据继续按各自原合同和日期解释。

### MIG-07 当前配置启用页面（2026-11-01）

当前配置启用表单及专用原编号查询已接，未知结果不重发、404 不提供重试、错误回执拒绝、冲突后重读并明确新提交、撤权清表单。最终冻结 JAR/dist 上以下 14 项浏览器选择全部通过，其中启用回执为明确响应夹具；登录与草稿模型来自隔离 Java/PG。实际原生启用和员工 Desktop 整链仍待验，MIG-07 未完成。开发交付、本机与正式验收边界及两轮失败修复见[页面记录](../../docs/specs/litellm-mig07-current-enable-ui-development-20261101.md)和[结构化结果](results/litellm-mig07-current-enable-ui-20261101.json)。准备 Docker 及已构建的当前 JAR/dist，运行期间不更新制品。

```sh
cd management/frontend
pnpm exec playwright test \
  tests/e2e/ai-native-current-enable-input.spec.ts \
  tests/e2e/ai-native-qualification-input.spec.ts \
  tests/e2e/ai-native-health-input.spec.ts \
  tests/e2e/ai-native-model-input.spec.ts \
  tests/e2e/ai-native-price-input.spec.ts \
  tests/e2e/ai-default-model.spec.ts
```

既有单元检查 94 项及最终静态检查通过；通用命令真实 Java/PG 故障恢复 2 项仅在首轮制品通过，未计入最终 14 项。三轮标签资源无残留，原有 28 个容器及 8 个运行 HiMarket 服务保留。本批零收费调用，无部署/profile 切换；历史证据不覆盖、不复用为本批实际原生通过。

### MIG-07 当前配置启用后端与资格生产端（2026-11-01）

当前配置显式启用 API、V060 私有启用依据及本地 `ModelGrantPolicy` 分支已接；实际 D01/default/停用/所选恢复复用验证和前端活动绑定兼容见[开发记录](../../docs/specs/litellm-mig07-current-enable-development-20261101.md)与[结构化结果](results/litellm-mig07-current-enable-20261101.json)。该后端批次原生管理读取为明确替身，不代表真实 LiteLLM 或正式验收；当时启用页面尚待接入，现已按上节交付，员工 Desktop 目录/选择/启动合同仍待迁移。正常会话默认 24 小时及原地 Key 更新不变。

### MIG-07 当前配置权限路由（2026-11-01）

当前配置内部路由绑定映射、保存命令及稳定原生路由，V059 接通 D01、Team 和同一会话 Key 的授权更新；历史三字段格式保持。该批只交付路由消费端；当前资格生产端与启用后端随后按前述增量交付，员工 Desktop 目录和完整管理闭环仍待迁移。阶段边界、镜像及迁移验证见[开发记录](../../docs/specs/litellm-mig07-current-routes-development-20261101.md)与[结构化结果](results/litellm-mig07-current-routes-20261101.json)。

主选择为 `NativeModelPermissionProjectionTest/NativeModelPermissionWorkerTest/NativeModelPermissionSyncWorkerTest/NativeModelAccessContractTest/NativeSessionKeyContractTest` 以及 `ModelGrantIT/NativeSessionAccessIT`。迁移选择为 `NativeBaselineIT#freshInstallIsRepeatableAndCreatesNoExecutionAuthority+currentPermissionRouteUpgradeRollsBackAndRetainsHistoricalScopesAndOtherGuards`；PG 使用隔离容器。策略在冻结镜像中以 `--network none` 执行 `python -m unittest discover -s /opt/daswork-policy/tests -v`，稳定路由的原生管理处理器为明确 ASGI 夹具。实际原生联验的跳过不能计入通过；原始失败及最终选择分开记录。

### MIG-07 当前配置资格（2026-10-31）

复用上节固定原生镜像和已构建制品，选择 `ai-native-health.spec.ts`、`ai-native-health-input.spec.ts` 及 `ai-native-qualification-input.spec.ts`。实际原生用例新增当前资格 GET 和页面检查：健康通过不放宽独立 CNY 条件，资格查询不增加合成探测；后两项为显式响应夹具。当前资格夹具还通过真实 Java HTTP 验证未保存配置阻断、未认证拒绝及额外查询参数拒绝。无需模拟许可、无需收费调用，不在运行期间重建 Java/dist。后端选择 `NativeCnyPriceSourceTest,NativeCurrentModelQualificationControllerTest,NativeModelHealthControllerTest` 与 `NativeModelConfigurationIT`；原生在 PG 测试中明确为 mock。

价格独立审核 V2 延用原部署路径和 SHA 配置，可同时携带旧 `prices` 与新 `currentPrices`，不修改 SQL。审核匹配、迁移范围及实际结果见[开发记录](../../docs/specs/litellm-mig07-current-qualification-development-20261031.md)。当前资格卡片不授予启用或员工权限。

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


### 手动删除页面验收

```bash
cd management/frontend
pnpm exec playwright test tests/e2e/ai-native-deletion-input.spec.ts --project=chromium --workers=1
```

上述 9 项使用真实隔离业务服务及明确的浏览器故障响应，不能作为原生删除证据。真实链需先按上一节准备固定镜像，每次单独运行下列文件，使用全新原生数据库；不与其他原生正例拼在同一 worker 中：

```bash
native_deletion_image_id=$(docker image inspect daswork/litellm-native-runtime:246c0e12-cost-replay-v1 --format '{{.Id}}')
MANAGEMENT_NATIVE_BROWSER=true \
MANAGEMENT_NATIVE_IMAGE="$native_deletion_image_id" \
MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID="$native_deletion_image_id" \
pnpm exec playwright test tests/e2e/ai-native-deletion.spec.ts --project=chromium --workers=1
```

原生用例只观察实际浏览器请求，不替换响应；通过真实业务 API 准备合成凭据和配置，核对原生记录、业务历史及零 SpendLogs，并输出无秘密的 `native-deletion-proof.json`。不启用模型、不执行基础检查或推理。测试容器、网络、卷和临时 TLS 文件按本轮标签回收；不清理共享环境。默认 24 小时会话规则不变。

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

`NativeExecutionCredentialIT` 为每例创建实际隔离业务 PG，先迁移 V001–V046，再以真实迁移器应用 V047 并升级至 V054，并使用实际加密 Redis 交付副本。原生主体、Provider 凭据和执行 Key API 明确注入 mock；原生活动模型/价格来自合成夹具，不代表模型可用、成本完整或有效企业授权。覆盖旧合同及缺少原生绑定直接拒绝、晚期 DDL 回滚、完整祖先与来源快照、一次发送、一次领取、组织/价格/来源变化拒绝，以及原快照撤销和 UNKNOWN 不重发。

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeV1AdminAdapterTest,NativeProtocolJsonTest,NativeManagementConfigurationTest,NativeModelApiAdapterTest,NativeModelCatalogContractsTest,AiJsonTest,NativeV1ContractsTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeExecutionCredentialIT,GatewayNativeCredentialMigrationIT,DesktopGenerationPreparationIT,DesktopPreparedCredentialMigrationIT,DesktopCredentialMigrationIT,NativeV1MigrationIT,EnterpriseContractIT#signedGenerationDenialIsDurableImmutableOwnerScopedAndGrantsNothing+generationAuditFailureRollsBackRefusalAndConsumptionTogether+signedCredentialIssueAndClaimRefusalsAreDurableOwnerScopedAndNeverContainMaterial+credentialAuditFailureRollsBackOriginalRefusalAndSignatureTogether+credentialInvalidSignatureChangedPreparationActionAndExtraFieldsCannotConsume+concurrentCredentialSignatureCreatesOneOriginalRefusalOnly+credentialOriginalSessionRevocationCannotIssueOrConsumeItsChallenge' \
  -Dfailsafe.failIfNoSpecifiedTests=false verify
```

旧 Key 合同测试 `GatewayNativeCredentialIT`、`LiteLlmNativeKeyIT` 已随运行分支删除。原生 Key 使用 `enterprise.ai.native-credential.*` 的固定证书管理通道与隔离交付 Redis，并由 `enterprise.ai.native-management.*` 装配受信解析器；缺失原生映射/价格/主体或网关归属时拒绝。原生 UNKNOWN 查回及原快照撤销/清理继续验证，不再按旧合同分流。此阶段不证明真实 Main/client/app-server、全服务采用、完整 CNY 费用或 EB01–EB06。既有阶段证据见 [报告](results/litellm-native-v1-execution-key-contract-20261016.json)。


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
  -Dtest=DesktopCredentialProofTest,ExecutionAdmissionPolicyTest \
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
  -Dtest=TaskExecutionLimitServiceTest,DesktopCredentialProofTest,ExecutionAdmissionPolicyTest \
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
  -Dtest=TaskExecutionLimitServiceTest,DesktopCredentialProofTest,ExecutionAdmissionPolicyTest \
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

## 当前可信 Main 业务准入（2026-10-21 清理后）

当前仅支持 `TRUSTED_MAIN_V1`；独立运行时接口、Gate、模式分支和正向夹具已删除。旧配置键仅用于拒绝过时值启动，不是可选模式。原 preparation 冻结当前业务范围与有效期，独立证明字段为空，`runtimeQualified=false`。数据库基线未改；旧独立记录不能被当前代码转换或复用。范围见[本期合同](../../docs/specs/litellm-native-current-scope.md)。

针对性检查是 `ExecutionAdmissionPolicyTest`、`DesktopGenerationPreparationIT`、`NativeTurnActivationIT` 与 `EnterpriseContractIT`。公开合同测试使用当前业务模式，缺少合法模型选择时持久拒绝为 `MODEL_RESELECT_REQUIRED`，继续验证防重放、原结果查回、撤权及回滚。真实 PG 的限额/签名/来源/一次发送断言保留；原生主体、价格、外部 Key 发行和模型资格仍是明确夹具，不声明生产全链通过。

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  '-Dit.test=DesktopGenerationPreparationIT,NativeTurnActivationIT,EnterpriseContractIT' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

该命令在 `management/backend` 执行，运行单元及选定容器集成测试；opt-in 的实际 Electron/原生镜像场景默认跳过，不计通过。V054→V055 与独立模式的旧验证见[原日期报告](results/litellm-trusted-main-admission-20261016.json)，不是当前执行入口。AGT、A11 和独立设备/进程证明不补测、不据历史报告宣称完成。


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
  -Dtest=ExecutionAdmissionPolicyTest \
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

### 2026-10-19 原工作台入口与活动闭合

`npm --prefix desktop-app run test:e2e:enterprise-auth` 使用实际 Electron Main/preload/Renderer、safeStorage 和隔离 Java/PG/Redis。登录后断言原 `App` 的侧栏、新对话、插件及聊天输入框，拒绝出现旧企业聊天/模型面板；保存 [登录后截图](results/authenticated-workbench-20261019.png)。测试账号没有授权模型，选择器保持未选择。该链还验证改密、重启、撤销、取消和退出失败恢复，不发送模型请求。早期两次运行因隔离后端启动超时失败；最终独立重跑通过，未放宽启动时限。

从仓库根目录执行 `node desktop-app/scripts/verify-enterprise-native-chat-continuation.mjs --workbench`，在原三轮联验上启用真实工作目录、额外可写根、审批配置和新线程工具快照；验证实际文本流和 V2 活动闭合，同任务/thread 三轮均通过。临时目录使用真实路径，避免 macOS `/var` 与 `/private/var` 别名影响恢复断言。原生运行时省略隐含的 cwd 可写根时按等价权限范围比较，额外目录、网络权限或其他策略变化仍拒绝。工具快照并不等于已执行真实工具/审批，此项不替代 UI 工具操作验收。

增加 `--steer` 后，在第一轮真实模型请求等待时，经生产 TaskService 对同一实际 turn 追加输入。原生运行时随后发起的新请求须另取 hold 并由 Main 签名确认；同一客户端消息编号重复提交被拦截。结果为同 task/thread 三轮、四次模型请求及四次签名确认、三个已接受 V2 闭合，见[追加输入报告](results/workbench-native-steer-20261019.json)。四个相关单元测试文件共 372 项通过，Main 类型检查及改动文件 lint 通过。此项验证实际原生链路，完整原 App 交互另行验证。

新增 `node desktop-app/scripts/verify-workbench-native-chat.mjs`，直接启动完整生产 Main 入口、preload 和原 `App`，不替换生产 IPC handler。通过原登录页、模型选择器和输入框完成同任务/thread 三轮聊天，逐轮验证正文、V2 闭合及刷新不产生新调用；[报告](results/workbench-native-chat-20261019.json)与[截图](results/workbench-native-chat-20261019.png)已保存并检查。业务登录、授权和 Provider 响应是明确的本地网络夹具；safeStorage、Main 任务链及固定版本 app-server 为实际实现。

同脚本加 `--steer`，从原输入框排队并点击可见“引导”按钮，等待原界面的 IPC 成功回执后释放夹具响应；再验证实际输入接收事件、追加消息正文、队列清空及第二、三轮续聊。结果为三轮、四次模型请求和四次确认、三个已接受闭合，刷新零新增调用，见[界面报告](results/workbench-native-steer-ui-20261019.json)与[截图](results/workbench-native-steer-ui-20261019.png)。六个相关回归文件共 390 项通过，完整类型检查和构建、改动文件 lint 通过；实际工具操作及连续目标不在这项验收范围。

早期失败原样保留：[过早释放响应](results/workbench-native-steer-ui-initial-20261019.json)只等待乐观队列变化，未证明 RPC 已接收；[缺少输入接收事件](results/workbench-native-steer-ui-missing-ack-20261019.json)发现 Main 漏转发生命周期，现已补齐；[直接 API 路径](results/workbench-native-steer-ui-direct-api-20261019.json)绕过界面插入消息，不能作为正文呈现验收，现改为原按钮。与单元测试并行时另有[第二轮恢复失败](results/workbench-native-steer-ui-resume-20261019.json)，单独重跑通过，未放宽生产超时；该次失败的具体原因未由日志确认，不能把单独通过当作已证明并发无问题。

同脚本加 `--tools`，使用临时 Git 项目和真实原生工具调用。在原审批面板点击“允许一次”，核对命令实际工作目录与生成文件；核对原补丁卡片可审核、撤销和重新应用，并检查磁盘内容；随后完成同任务／线程三轮聊天。最终五次模型请求、五次签名确认、三个已接受闭合，刷新没有新增模型调用；私有模型配置内容和权限保持不变。[报告](results/workbench-native-tools-ui-20261019.json)、[命令审批截图](results/workbench-native-tools-ui-20261019-approval.png)及[续聊截图](results/workbench-native-tools-ui-20261019.png)已保存并检查。业务登录、授权、网关及 Provider 仍是明确网络夹具，实际运行完整生产 Main/preload/原 App、safeStorage 和固定版本 app-server，不证明真实 LiteLLM Key 或预算验收。

工具验收早期的[面板目录断言](results/workbench-native-tools-ui-initial-20261019.json)和[等待文件生成](results/workbench-native-tools-ui-file-race-20261019.json)失败属于脚本问题，已改为核对真实命令输出和等待磁盘结果。另有[第二轮续聊失败](results/workbench-native-tools-ui-resume-20261019.json)，经[有限阶段日志](results/workbench-native-tools-ui-private-layout-20261019.json)定位到私有运行配置校验；[配置探测](results/workbench-native-tools-ui-config-change-20261019.json)确认原模型设置未变，但文件被追加配置。原生 `thread/start` 会持久保存可写项目的信任设置；Main 现通过线程配置传入当前目录的相同原生设置，避免改写私有模型配置，随后完整工具及续聊验证通过。这一结果不能追溯证明上文早期并行 steer 失败的原因。

同时修复账号初始化重写配置的问题：只创建缺失的配置文件，保留插件、技能与 MCP 偏好；通过启动参数固定元数据进程的关闭模型入口。配置保存、Main 任务及原生创建共 265 项测试通过，新增目录信任覆盖后最近一轮原生创建与配置保存共 81 项通过；类型检查、构建及修改文件 lint 通过。首次在沙箱内运行的原生通道测试因本地 Unix 套接字限制失败，正常本机权限下通过；构建中一处多余类型比较已修正，最终构建通过。连续目标、插件／技能的实际推理上下文、辅助临时调用及恢复、旧独立聊天脚本中的拒绝／丢回执／Java 场景仍未完成；本轮不算全量桌面验收。

V081 的真实 PG 验证包含 V080 升级、重复应用和失败回滚；闭合验证包含 V1/V2 来源及既有准入限制。macOS 运行包含 TLS 夹具的 `NativeTurnActivationIT#businessClosure*` 时，须将 OpenSSL 3 加入 PATH；系统 LibreSSL 不支持夹具使用的证书参数。上述本地、网络夹具及隔离后端结果不代替实际 LiteLLM 授权、生产受限 Key 或 CNY 预算验收。旧独立聊天脚本中的拒绝、丢回执和 Java 场景及连续目标仍待迁移。

同脚本加 `--skills`，在隔离账号目录安装测试技能，从原输入框提交结构化技能引用；实际模型请求须包含原生注入的目录和正文。第二轮通过生产插件白名单停用技能，第三轮重新启用；每轮 Main 重新读取有效技能规则，新建／恢复进程先执行原生 `skills/extraRoots/set`。三轮、三个已接受闭合、刷新零新增模型调用通过，见[报告](results/workbench-native-skills-ui-20261019.json)与[截图](results/workbench-native-skills-ui-20261019.png)。请求中的技能目录块数为 1、1、2，停用不再追加目录，重新启用产生新目录；原生历史仍保留第一轮目录和正文，不能把停用等同于清除上下文。目录及规则仅在 Main 与原生进程之间传递，不复制模型配置或凭据。插件包、插件 MCP、连续目标与辅助临时调用仍待迁移。

技能验证的[首次失败](results/workbench-native-skills-ui-initial-20261019.json)因脚本误读技能接口返回结构；[第二次失败](results/workbench-native-skills-ui-managed-catalog-20261019.json)因管理列表在离线推荐目录不可用时筛空技能。最终改为生产技能发现列表核对安装，再使用生产启停接口；没有修改原管理列表筛选语义，也没有据此宣称技能管理页的离线体验已修复。三个定向文件共 86 项测试、完整类型检查和构建通过，全量 lint 为 0 错误、581 条既有格式警告；完整桌面测试另记录最终结果。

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


## 连续 Goal 与 generation 对应规则（2026-10-19）

一次连续 Goal 执行共用一个 generation、一次凭据交付和原 task/thread；自动 turn 保留真实编号与完整快照。普通聊天的新执行创建下一 generation，运行中 steer 沿用当前执行。V082 冻结签名准备的 `executionMode: "GOAL"`，默认 TURN 保留旧签名字节；新增实际 turn 只登记来源，不重写首次激活、任务版本或预算。中间 turn 完成不闭合，Goal 停止且最后 turn 结束后才申请一次闭合。原生内部 Goal 续推可能没有 `userMessage`，仅已签名 GOAL 范围可保存参与摘要的 `goalContinuation` 标记；普通聊天的要求不变。

当前验证包括 417 项不同 Main 定向测试、4 项 Java 签名单元和 24 项真实 PostgreSQL 集成（22 项激活/普通续聊/闭合，2 项迁移升级、重复与回滚）。Desktop 类型、生产构建、lint（0 错误、582 项既有警告）、44 项发布合同、10 项参考分析、35 项原生边界检查通过。全量 Desktop 单元结果为 3,621 项通过、3 项原有跳过、1 项失败；失败位于未修改的 `LocalPushService.test.ts` 第 177 行，夹具建立远端提交时 `git push origin HEAD:master` 被拒绝，尚未执行该测试的产品断言，不能报告全量通过。

完整生产 Main、preload、原 App 和固定 app-server 的两种界面验证分别覆盖[新聊天启动 Goal](results/workbench-native-goal-ui-20261019.json)和[已有聊天启动 Goal](results/workbench-native-goal-existing-ui-20261019.json)。每种均有 3 次业务执行、4 个真实原生 turn、5 次模型请求：Goal 的两个 turn/三次请求共用一次准备、签发和领取；普通新轮次各有一次准备，三次执行均接受闭合，刷新零新增模型效果。凭据交付和请求统计是整个场景的累计值，已有聊天报告中 Goal 检查处的 2 次签发包含此前普通聊天的 1 次。统计及失败修复说明见[汇总报告](results/litellm-goal-generation-20261019.json)。

最终构建另复验[普通聊天的运行中 steer](results/workbench-native-steer-ui-20261019.json)：原界面“引导”按钮收到真实原生交付事件，三次业务执行对应三次准备/签发/领取、四次模型请求；steer 没有新增 generation。Main 与 Java 使用同一 Goal 签名摘要固定向量，普通准备的历史摘要保持不变。

```sh
cd desktop-app
npx vitest run src/main/taskExecution/NativeCreation.test.ts src/main/taskExecution/NativeTurn.test.ts src/main/taskExecution/WorkbenchActivity.test.ts src/main/taskExecution/WorkbenchTaskRunDriver.test.ts src/main/taskExecution/DesktopGenerationProof.test.ts src/main/taskExecution/NativeExecution.test.ts src/main/taskExecution/NativeActivity.test.ts src/main/taskExecution/TaskService.test.ts
node scripts/verify-workbench-native-chat.mjs --goal
node scripts/verify-workbench-native-chat.mjs --goal-existing
cd ../management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=DesktopGenerationProofTest -Dsurefire.failIfNoSpecifiedTests=false '-Dit.test=GoalExecutionMigrationIT,NativeTurnActivationIT#businessGoal*+businessOrdinary*+businessContinuationCarries*+businessClosure*' -Dfailsafe.failIfNoSpecifiedTests=false verify
```

Electron 真实使用系统 safeStorage，业务授权、网关及 Provider 是本机网络夹具；Java 集成使用真实 PG/签名和明确的外部 Key 协调器夹具，两者不是一次生产 LiteLLM 全链或正式预算验收。本轮付费请求与费用为零，6 个本轮 Java 容器已逐项确认回收。Key/租约/授权仍按最短有效期管理，到期停止；未实现执行中的透明续期或换 Key，不以短时 Goal 成功声明长期运行已验收。未修改 app-server，未部署或提交。

## 统一工作台的账号插件与 MCP（2026-10-19）

`WorkbenchCapabilities` 每次业务执行读取当前账号的技能、插件启停／工具审批策略及 MCP 配置。私有原生进程绑定当前账号的 `plugins/` 目录，由原生插件加载器处理清单、技能和 MCP；模型 Provider 与账号完整配置不进入此投影。账号 MCP 不能覆盖 Main 拥有的同名桌面桥服务，保存后的 MCP 秘密不回传 Renderer。插件目录归属不符时关闭插件，保留普通聊天及独立宿主工具。连续 Goal 内保持本次执行的能力快照。

定向 Main 检查共 99 项（原生创建 83 项、能力／技能／业务驱动／配置合并 16 项），登录门禁、账号隔离、登录／改密／退出／到期检查 66 项，原生边界检查 35 项通过。Desktop 类型、生产构建和 lint 通过（0 错误、582 项既有警告）；本轮没有重跑全量 Desktop 单元，前一节记录的 Git 夹具失败仍保留。

[完整界面报告](results/workbench-native-plugins-ui-20261019.json)和[截图](results/workbench-native-plugins-ui-20261019.png)覆盖通过 preload 白名单安装本地插件和配置 stdio MCP、插件技能进入模型上下文、两项 MCP 实际调用并回传结果、第二轮停用与第三轮重新启用、同一任务／线程三轮闭合，以及刷新零新增模型效果。三轮共 3 次 generation 准备／签发／领取、5 次模型请求及各自确认、3 次闭合。MCP 工具按锁定协议的 namespace 和函数名调用；输出支持结构化内容。

首轮真实验证发现 `config/read` 把未设置的 `tool_timeout_sec` 返回为 `null`，直接送入 TOML 线程配置会使线程创建失败。Main 投影现省略空选项，保留[初次失败记录](results/workbench-native-plugins-ui-initial-20261019.json)。后续夹具错误把 namespace 当作函数名，原生返回 `unsupported call`；已修正夹具并通过实际结果断言，保留[中间记录](results/workbench-native-plugins-ui-result-shape-20261019.json)，不能将其描述为产品 MCP 调用成功。

同一最终生产构建另通过[Goal 回归](results/workbench-native-goal-capabilities-ui-20261019.json)：Goal 的两个实际自动 turn、三次请求共用一次准备／签发／领取，随后两次普通聊天各新建 generation；三次执行都接受闭合，刷新零新增调用。此次范围汇总、源文件和构建摘要见[统一工作台报告](results/workbench-unification-20261019.json)。

```sh
cd desktop-app
npx vitest run src/main/taskExecution/NativeCreation.test.ts src/main/taskExecution/WorkbenchCapabilities.test.ts src/main/taskExecution/WorkbenchSkills.test.ts src/main/taskExecution/WorkbenchTaskRunDriver.test.ts src/main/appTools/DesktopThreadConfigSource.test.ts --maxWorkers=2
npx vitest run src/renderer/src/auth/LoginGate.test.tsx src/main/auth/AccountIpcScope.test.ts src/main/auth/AuthService.test.ts src/main/auth/SessionStore.test.ts src/main/auth/registerAuthIpc.test.ts src/main/auth/workbenchProfile.test.ts --maxWorkers=2
node scripts/verify-workbench-native-chat.mjs --plugins
node scripts/verify-workbench-native-chat.mjs --goal
```

以上是生产 Electron/Main/preload/原 App、固定原生进程与明确本机业务／Provider 夹具的开发验证，未部署，付费请求及费用均为零；相关进程均已回收。本项只验证已安装本地包和 stdio MCP，远程插件安装服务、MCP OAuth 凭据存储及 Windows/Linux 的目录链接未验收。Goal 的透明续期／换 Key、实际 Java/LiteLLM 同次正向全链和正式授权／CNY 预算边界继续按前一节跟踪，不借本次工作台验证宣称完成。

### 本机 Compose 原检查准入（2026-10-22）

在配置观察模式上追加 `-Ddaswork.native.desktop-diagnostic-admission=true`。该模式只预置登录、创建/目录及明确的合成人民币审核输入，不预置检查/检查意图/检查来源/报告。实际 Main 登记签名就绪后，重新采集完整签名 Linux PID/模型配置，再由生产检查服务运行真实前检、事务内来源重核、生成操作/检查 UUID，并保存原业务绑定、V016/V017 和 outbox；精确命令重放不增加检查。测试驱动领取实际生成的操作编号后，再从生产界面启动原检查。

产物另存 `target/native-diagnostic-workbench-admission{,-node,-cleanup}.json`，来源及原回归源码归档见[原检查准入报告](results/litellm-native-diagnostic-original-admission-20261022.json)。定向 ESLint、Node 语法及 1 项 Compose 整链通过；四次真实签名采集、八项桌面诊断、七份原生费用、自动 Key 清理，以及原报告 COST/SERVING_FLEET/FEES 核对通过。首次创建夹具因发送人字段/时间顺序不完整被现有数据库约束拒绝，修正夹具后通过；未放宽约束。两轮 15 个容器、四个项目及私有临时目录已独立确认清理。

CNY 审核仍是显式合成文件，模型响应及创建/目录/登录为本地输入夹具；不代表供应商计费、生产 HTTPS 创建准入、正式信任/许可、完整资格/激活/员工调用或安全退役已验收。

### 本机 Compose 资格、激活及默认模型（2026-10-22）

在原检查准入模式上追加 `-Ddaswork.native.desktop-diagnostic-activation=true`。生产资格服务连接原报告及 COST/SERVING_FLEET/FEES，生产激活预览和命令通过实际定时 worker 生成唯一原子回执；未预置活动指针、未注入资格权威。Java 默认服务验证激活前拒绝、激活后设置、清除以及旧命令重放不覆盖当前清除结果。

产物另存 `target/native-diagnostic-workbench-activation{,-node,-cleanup}.json`。1 项 Compose 整链通过，原检查八项诊断、七份费用及自动清理保持通过；9 个容器、两个项目及私有临时目录独立确认清理。57 份源码、131 份产物摘要见[激活与默认报告](results/litellm-native-diagnostic-activation-default-20261022.json)。本轮只新增测试接线；CNY 审核、创建/目录/登录和模型响应仍为显式合成输入。此结果不代表正式资格、浏览器真实默认写入、员工正向推理、并发切换或安全退役通过；供应商调用及费用增量均为零。

### 本机 Compose 普通员工实际受限调用（2026-10-22）

在上一节全部原检查/配置/入口模式及激活模式上追加 `-Ddaswork.native.desktop-diagnostic-employee=true`。先运行 `npm --prefix desktop-app run build`，驱动启动的是构建产物。测试只用临时员工登录会话；实际生产服务建立员工 User、直属 Team 和三级祖先 Tag 绑定并授予已激活模型。真实员工界面/Main/app-server 经 Java 任务/代次/凭据及物理 mTLS 控制完成一轮 SSE，断言一次领取、一次签名确认、一次上游发送、原生完成上报和 Java 代次闭合；最后用原协调器撤销并查回 Key 清理确认。不会注入资格权威或活动指针。

产物为 `target/native-diagnostic-workbench-employee{,-node,-cleanup,-chat-node}.json`。第六轮整链通过，管理员八项检查和七份费用也通过；前五轮失败保留。修复 Main 将服务端归属期限误与提前收紧的本机计时期限比较的问题，分别保存原服务端上限和本地中止上限，继续校验任务/准备/代次/租约/凭据绑定。测试代理另补齐原凭据响应的安全头。

六轮 56 个容器、12 个项目和私有目录确认清理，97 份源码与 643 份产物摘要见[员工整链报告](results/litellm-native-diagnostic-employee-20261022.json)。Desktop 类型/构建/lint 及三组 Node 合约通过；全量单元首次 3,666 通过、2 失败、3 跳过，失败名称单 worker 复测 3 项通过，仍保留首次失败。第五轮流式请求的暂扣权威不可用 400 尚未定位。登录、创建/目录、CNY 审核及模型响应仍是明确本地夹具；非流式 JSON、员工原生费用、正式预算/许可、长任务及安全退役未验收。供应商调用与费用增量为零，累计 CNY 1.00 上限不重置。

#### 原员工费用读回增量

同一 employee 模式现还会使用原 Key 快照和独立发送占用，从 `/spend/logs/v2` 查询原员工请求，核对指纹、部署、路径、原生时间窗及唯一记录。金额原样读取，币种证据保持 `UNVERIFIED`；没有 Java 计价账本或新的员工查询接口。相关单元命令如下：

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen -pl ruoyi-admin -am -Dtest=NativeV1AdminAdapterTest,NativeModelCheckSpendLogReadServiceTest -Dsurefire.failIfNoSpecifiedTests=false test
```

35 项单元及第八轮 1 项 Compose 整链通过：管理员七次调用/费用、普通员工一次 SSE/原费用、完成闭合及 Key 清理均同轮完成。费用原始值 `0.00003` 为本地合成输入结果，不是供应商 CNY 结算证明。第七轮领取失败的 HTTP 原因未留存且本次未复现，仍未关闭；代理现在只追加脱敏状态/固定错误码。八轮累计 76 个容器、16 个项目及私有目录确认清理；101 份源码、242 份产物摘要见[原员工费用报告](results/litellm-native-employee-spend-20261022.json)。脚本语法/lint/格式通过，本轮未改 Desktop 生产代码或重跑其全量测试。

传输验收范围为网关独立验证非流式 JSON 与 SSE，桌面经原 app-server 验证 SSE 整链。已有正常 SSE 员工结果及 ASGI 错误/中断单元仅覆盖各自范围，网关独立集成边界、正式 CNY/企业许可/预算、长任务和退役仍待验。无新增供应商调用或费用，原累计上限保持不变。


#### 网关独立 JSON/SSE 开发验证

`NativeGatewayTransportIT` 直接验证实际 LiteLLM 网关两种传输；业务确认和本地供应商是显式夹具，不包含 Desktop 员工证明。先按策略目录 Dockerfile 离线构建独立新镜像，并核对下列 ID；旧 tag 保持原值：

```sh
docker build --pull=false --network=none \
  --build-arg NATIVE_RUNTIME=daswork/litellm-native-policy:246c0e12-yaml-config-v1 \
  -t daswork/litellm-native-policy:246c0e12-budget-patch-v1 \
  management/litellm-runtime/native-policy-v1
# 本轮实际 ID：sha256:8d5d95ef09a7eb0f8fa51dbdb6f3f4a075c2c7a7858ef050d2b87cb80ecb311c
cd management/backend
PATH="/usr/local/bin:$PATH" ./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeGatewayTransportIT -Dfailsafe.failIfNoSpecifiedTests=false \
  -Ddaswork.native.gateway-transport=true verify
```

代码固定镜像 ID，并核对实际原生运行清单及八模块摘要；产物单列 `target/native-gateway-transport.json`、`target/native-diagnostic-workbench-gateway-transport-cleanup.json`。11 场景通过，覆盖 JSON/SSE 正常、权威不可用、供应商 401、正数额度低于已用后的原生预算拒绝、SSE 失败/截断/期限。SSE 首段用屏障验证，异常场景各自持有部署，不禁用原生冷却；每个受限 Key 均实际删除并核对缺失。自有入口现正确允许 PATCH `/organization/update`，不会开放错误 POST 或跳过原生鉴权。

26 项入口单元通过；41 项 Python 组合中 1 项原有短期限测试失败且单独复现，根因未定，不能称全组通过。四轮 20 个 Compose 容器、8 个项目资源独立确认清理；原失败、冻结来源及边界见[报告](results/litellm-native-gateway-transport-20261022.json)。正式许可/CNY、各预算层并发/缓存/Redis 和员工完整门禁继续开放。没有新增供应商调用或费用。

工作台默认镜像随后也固定为上述 `budget-patch-v1` 和精确 ID，第九轮完整员工链另行通过，见[复验报告](results/litellm-native-budget-patch-employee-20261022.json)。该轮源码在以下回退开发前已冻结，不能替代后续改动验证。

## 显式原生版本回退（2026-10-22）

V018 新增历史回退身份约束，不修改 V001–V017。回退使用独立预览和 `AI_NATIVE_MODEL_ROLLBACK` 命令，复用原激活 worker、原子回执及结果恢复；当前资格和历史来源都必须通过。

```sh
cd management/backend
PATH="/usr/local/bin:$PATH" ./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeModelActivationControllerTest -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeModelActivationIT,NativeBaselineIT -Dfailsafe.failIfNoSpecifiedTests=false verify
```

实际分轮结果为 42 项激活/回退、13 项迁移基线和 1 项入口单元通过。浏览器运行 `MANAGEMENT_NATIVE_BROWSER=true pnpm exec playwright test tests/e2e/ai-native-activation.spec.ts --project=chromium --workers=1`，最终两项通过；受理和未知状态为明确响应夹具，不向真实数据库写激活或回退。后端的后续活动版本、新检查及资格也为隔离夹具，不能据此宣称原生回退整链通过。扩大合约首轮 73 项中 1 项旧预期失败，修正后该项定向通过；原失败与归档保留。见[回退报告](results/litellm-native-model-rollback-20261022.json)。未进行供应商付费调用。


### 原生 Router 短租约回归（2026-10-22）

[测试准备报告](results/litellm-native-deadline-test-preparation-20261022.json)记录固定 `budget-patch-v1` 镜像下的 `test_process test_app test_startup` 41 项组合通过。测试先等待独立本地预热及真实原生日志完成，受管请求仍按原 1.2 秒期限验证一次发送、取消和连接断开；生产策略与期限未变。旧失败和预热尝试保留，不视为正式供应商或企业预算验收。


### A04 原检查凭据只读诊断（2026-10-22）

[检查凭据报告](results/litellm-native-check-key-diagnostic-20261022.json)记录 9 项 Java 单元、1 项 PostgreSQL 原日志集成和 1 项 Chromium 响应夹具通过。接口只投影所选原检查，未知、错绑、失败与失权隐藏旧数据，不返回 Key/指纹/完整 metadata。当前主体和执行授权未核验，员工任务/A09/CSV 仍待接通。首轮旧夹具及错误测试标签的失败保留，最终两轮标签资源为空；无真实供应商调用。


任务凭据只读增量见[2026-10-22 报告](results/litellm-native-task-key-diagnostic-20261022.json)：1 项入口单元、2 项真实 PG/Redis 集成及 2 项 Chromium 通过。原生适配器和页面非空数据为明确夹具；另有实际 Java HTTP 空任务只读路由验证。不返回 Key/hash/完整 metadata，不写凭据或调用模型。两轮失败及来源边界已归档；A09、CSV、当前主体/授权和正式原生验收仍开放。

A09 已有任务/代次/准入只读增量见[追踪报告](results/litellm-native-task-trace-20261022.json)：1 项入口单元、2 项真实 PG 集成及 3 项 Chromium 通过，类型、lint 和生产构建通过。原准入 ID 为请求身份，不按逻辑参考合并；原生日志仍 UNLINKED，业务结果及采集水位未接入。实际 HTTP 验证空数据路由，非空页面为明确响应夹具。首轮测试根部门约束失败已保留并修正夹具；无原生/供应商调用或费用。四个明确后端容器不存在，a04e2201 浏览器标签资源为空，不作全环境盘点声明。


原请求日志查回增量见[2026-10-22 报告](results/litellm-native-task-request-log-20261022.json)：30 项单元、2 项 PG/Redis 集成及 3 项 Chromium 通过，前端类型/lint/构建通过。实际原准入 SQL 与 HTTP 白名单已验，原生适配器/非空页面为明确夹具；本轮无实际 LiteLLM 或供应商调用。缺失/未知清除金额，原始费用保持 UNVERIFIED，不产生持久关联或新推理。首轮限额夹具失败与资源审计文案错误均保留；六个精确后端容器不存在，a04f2201 标签资源为空。

员工凭据当前状态增量见[2026-10-22 报告](results/litellm-native-task-key-current-state-20261022.json)：4 项单元、4 项真实 PG/Redis 集成和 3 项 Chromium 通过，Oxlint/类型/构建通过。当前受信路径、D01 模型授权与活动版本分别显示，版本字符串不丢精度；实际执行授权仍 NOT_CHECKED。生产资格缺真实激活回执的拒绝已验，正向资格与原生 API/页面非空数据为明确夹具。首轮误用 lint 命令和诊断嵌套事务回滚失败保留，修复后原执行绑定拒绝回归通过；八个精确后端容器不存在，a0402201 标签资源为空，无供应商调用或费用。

### 企业概览与原生日记录参考（2026-10-22）

新增企业管理员首页及 `/enterprise/ai/overview`、`/enterprise/ai/usage/summary` 的日期白名单只读查询。固定来源与断言入口见[原生日统计核验](native-source-contract/native-usage-source.md)，两组后端入口如下；本次分三轮运行，原失败与各轮来源分别归档，不代表全量后端通过：

```sh
cd management/backend
PATH="/usr/local/bin:$PATH" ./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeUsageApiAdapterTest,NativeUsageReadControllerTest -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeUsageReadIT -Dfailsafe.failIfNoSpecifiedTests=false verify
PATH="/usr/local/bin:$PATH" ./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NoUsageUnitRerun -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeV1EnterpriseDevelopmentIT#organizationUsageAggregateUsesActualNativeApiAndEveryKeyWithoutQualifyingCurrencyOrShanghaiDays' \
  -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.mock-license=true verify
```

最终 5 项单元、8 项真实 PG、1 项实际 LiteLLM API、2 项 Chromium 和 6 项离线来源断言通过，前端 Oxlint、源码/测试类型、生产构建通过。浏览器入口为 `tests/e2e/ai-usage-overview.spec.ts`，使用已有 MANAGEMENT_NATIVE_BROWSER 隔离环境。实际 API 仅使用测试专用模拟许可和合成日记录，验证全 Key 总计、诊断/其他企业隔离及预算计数重置不抹历史；浏览器非空记录为响应夹具。首轮 Mockito varargs 夹具错误及表格定位器失败保留，未放宽生产规则。首份前端来源清单包含 .umi 生成文件的验证问题也单独保留，真实来源一致。

日界/token presence/币种均 UNVERIFIED，业务指标/CNY/上海趋势及历史部门范围保留缺口。原生日期标签不是上海日趋势，默认零与空结果不证明真实零使用；不向部门管理员开放企业聚合。七个精确后端容器及三个专属标签的资源清理已确认，详见[机器报告](results/litellm-native-usage-overview-20261022.json)。本轮没有供应商调用、费用、Desktop 或迁移改动，不关闭 L21 或整体计划。

## 企业概览原查询 CSV（2026-10-22）

当前后端：

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeUsageApiAdapterTest,NativeUsageReadControllerTest,NativeUsageCsvTest,NativeUsageExportControllerTest \
  -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeUsageReadIT \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

8 项单元、14 项真实 PostgreSQL 集成通过；本轮首轮另运行 NativeBaselineIT，14 项通过，包含 V018→V019、故障回滚/重放及旧历史保持。V019 和该迁移测试在后续修复中未变。原生 API、正向会话边缘及应用到期时钟为明确夹具，不声称运行了真实 24 小时到期或原生费用。

```sh
cd management/frontend
MANAGEMENT_NATIVE_BROWSER=true ./node_modules/.bin/playwright test tests/e2e/ai-usage-overview.spec.ts --project=chromium --workers=1
```

3 项 Chromium 通过，使用真实生产 UI/JAR 和独立 Java/PG/Redis。实际 POST 已提交后注入 503，只 GET 原导出；重建 JVM 后沿原页面会话下载同文件，其他 origin 404、篡改签名响应 409。非空原生统计页面仍为响应夹具。Oxlint、应用/测试类型和生产构建通过；末轮仅浏览器测试增加重启断言，生产来源和复用构建逐份一致。

统计 GET 不持久写快照，明确生成才保存有界文件；签名/原会话/范围/期限和 SHA 每次核对。未知数字留空，原生金额保持 UNVERIFIED；10000 行/4 MiB 拒绝截断，最长原 asOf 后 24 小时且受更早应用统计窗口限制。数据库禁止改写及未到期删除，过期批量清理。四轮后端、两轮浏览器和源码分别归档，十个精确测试容器不存在，两个专属浏览器标签的容器/网络/卷为空，详见[CSV 报告](results/litellm-native-usage-csv-20261022.json)。本轮无实际 LiteLLM/供应商调用，无 Desktop 修改；L22 完整统计范围、实际执行准入和全链门禁继续开放。

## 原生耗时来源探针（2026-10-22）

在仓库根目录运行，不启动网关：

```sh
docker run --rm --network none \
  --mount type=bind,src="$PWD/management/testing/native-source-contract/check-usage-timing.py",dst=/tmp/probe.py,readonly \
  --entrypoint python daswork/litellm-native-policy:246c0e12-budget-patch-v1 /tmp/probe.py
```

固定文件 SHA、原纯 helper 9 项用例及 5 组来源检查通过。采样仅成功/非内部/有效整数毫秒，合法 0 毫秒保留；平均值分母为已计时样本，不能用总请求数。默认 0 无样本时不能显示平均 0，日汇总也不支持 TTFT/P95。探针从固定源文件 AST 提取原函数体，仅延迟类型注解，不复制采样公式；不执行完整写入或实际 API，不证明真实耗时或全部调用覆盖。该来源阶段尚未接应用字段；后续 DTO/页面/CSV 接入见下节。来源探针详见[来源说明](native-source-contract/native-usage-timing-source.md)和[报告](results/litellm-native-usage-timing-source-20261022.json)。镜像身份核对通过，专属 a0442201 标签资源为空，无模型/供应商调用。

## 原生成功调用耗时参考接入（2026-10-22）

沿前述 CSV 后端命令验证 11 项单元、14 项真实 PG；本轮未修改迁移，不重复计算此前迁移基线结果。实际 LiteLLM API 的计时聚合单独执行：

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=__NoSelectedUnitTest__ -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeV1EnterpriseDevelopmentIT#organizationUsageAggregateUsesActualNativeApiAndEveryKeyWithoutQualifyingCurrencyOrShanghaiDays' \
  -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.mock-license=true
```

1 项实际固定 LiteLLM HTTPS/Prisma/PG 用例通过，只使用隔离模拟许可与合成日记录，无供应商模型调用。覆盖全 Key、诊断/其他企业排除、跨日加权、合法 0 毫秒、无样本及预算计数重置不抹历史。它不执行完整耗时写入 worker，也不证明真实模型延迟或全部成功调用覆盖。

原概览 Chromium 入口 3 项通过，额外覆盖无样本/计时异常的局部清值、大数精确平均值、错误平均拒绝及旧 CSV 回执丢失/重启查回下载回归；非空统计为明确响应夹具。生产构建、Oxlint、源码与测试类型通过。真实 API 与浏览器使用同一 JAR，677 份生产 class 未变，全部 19 份迁移未变。五个精确容器不存在，实际 Compose 专属标签 a0452201 的容器/网络/卷为空，审计前两次配置错误记录均保留。详情见[耗时接入报告](results/litellm-native-usage-timing-20261022.json)与 [T01 2.11](../../docs/specs/litellm-a04-t01-contract-checklist.md#211-企业概览原生成功调用耗时参考)。仅成功/非内部有效样本的平均值接入，不关闭 TTFT/P95、正式 CNY、上海日趋势、L21 或整体计划。


## 2026-10-22 原请求日志耗时

原请求 `native-log` 白名单 DTO/页面增加单次耗时及未知的首 token 时间。固定版本来源和边界见[来源说明](native-source-contract/native-request-timing-source.md)，合同见 [T01 2.12](../../docs/specs/litellm-a04-t01-contract-checklist.md#212-原请求原生日志耗时参考)。后端定向命令：

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeV1AdminAdapterTest,NativeModelCheckSpendLogReadServiceTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeExecutionCredentialIT#webOriginalRequestLogUsesCommittedOwnerOutsidePgAndNeverInfersZeroOrBusinessSuccess,NativeV1EnterpriseDevelopmentIT#originalSpendLogTimingUsesActualNativeIntegerAndTimestampFallbackWithoutModelCalls' \
  -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.mock-license=true
```

36 项单元、1 项真实 PG/Redis 原权限回归及 1 项实际 LiteLLM API 通过。实际 API 用隔离模拟许可与合成 SpendLogs，记录 1234 毫秒原样保留、合法零保留、空字段原生回退 2000、负字段只隐藏耗时。该用例不执行模型或完整日志 writer，不证明真实 Provider 延迟、正式授权或人民币。

浏览器入口是 `tests/e2e/ai-task-trace.spec.ts` 和 `tests/e2e/ai-task-key-diagnostic.spec.ts`，同前述 `MANAGEMENT_NATIVE_BROWSER=true` 隔离运行，共 3 项通过；非空日志为明确响应夹具，实际 Java HTTP/PG/Redis 验登录与只读边界。前端 Oxlint、源码/测试 TypeScript、生产构建通过；pnpm 启动器因 fetch 失败未进入检查，后续直接运行已有 node_modules 中的对应工具，不修改依赖。源码在各次检查前冻结，最终 JAR/678 class/61 构建文件一致，19 份迁移未改。首轮断言范围导致的测试编译失败和首轮审计容器数量预期错误保留；第二次审计确认六个精确容器及本轮两个专属标签均已清理。完整命令、归档和未验证范围见[机器报告](results/litellm-native-request-timing-20261022.json)。

## 同代次首次换 Key 内部准备（2026-10-22）

在 `management/backend` 使用 Java 21 和本机 Docker，可复现本轮选定范围：

```sh
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeCredentialApiAdapterTest -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessReplacement*+businessAuthority*,NativeBaselineIT,NativeExecutionCredentialIT' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

本轮第二次运行上述范围有 72 项集成通过和 1 项旧迁移数量断言失败；第三次只复测修正后的 `NativeExecutionCredentialIT#nativeBaselineRepeatPreservesUnsentOwnerWithoutInventingReadiness`，通过后合计 73 项不同集成检查。生产 class 保持相同，没有重复计数或完整后端/Desktop 通过声明。原生 API、价格和登录传输为显式夹具；没有 LiteLLM 或供应商模型调用。完整原始记录及每轮源码冻结见[报告](results/litellm-native-key-replacement-intent-20261022.json)。此内部准备没有真实 Key/采用/撤旧，不能计作 G01/G02 验收。

## 同代次签名续租与候选控制回归

本轮分开运行以下范围；先冻结源码，使用当前 JDK21 与 Node/Docker PATH，并为回环 HTTP/HTTPS 和隔离 Testcontainers 使用已授权的本地测试执行：

```bash
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=DesktopCredentialReplacementProofTest,NativeCredentialApiAdapterTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessSignedReplacement*+businessReplacement*+businessAuthority*,NativeBaselineIT,EnterpriseContractIT#replacement*' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

第二轮 8 项单元通过，16 项基线/27 项原业务全部通过；新范围的审计投影错误和 HTTP 旧迁移夹具错误保留于报告。修复后第三轮定向复测：

```bash
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=DesktopCredentialReplacementProofTest,DesktopCredentialAuditMetadataTest,NativeCredentialApiAdapterTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessSignedReplacement*,EnterpriseContractIT#replacement*+credentialQuotasCrossOperationNamespacesAndDatabaseConsumptionRemainClosed+signedCredentialIssueAndClaimRefusalsAreDurableOwnerScopedAndNeverContainMaterial' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

第三轮 10 项单元和 24 项集成通过，包括新增陈旧版本/序列、旧未发送签名归属和已过期挑战。合计 10 项单元、67 项不同集成最终通过，不合并为一次完整后端/Desktop 套件通过。全部 14 个精确 Testcontainers 已确认不存在；无 LiteLLM/供应商调用或共享环境迁移。源码、失败、原日志/JUnit、二进制/资源摘要见[报告](results/litellm-native-key-replacement-control-20261023.json)。

## 候选 Key 独立签发与一次领取回归

在 `management/backend` 使用前述 JDK21、Node/Docker PATH 和获准的本地 HTTP/HTTPS/Testcontainers 执行。每轮先冻结来源，第一轮运行：

```bash
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=DesktopReplacementKeyProofTest,DesktopCredentialAuditMetadataTest,NativeCredentialApiAdapterTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessReplacementKey*+businessSignedReplacement*+businessReplacement*,NativeExecutionCredentialIT,NativeBaselineIT,EnterpriseContractIT#replacementKeyHttp*+credentialQuotasCrossOperationNamespacesAndDatabaseConsumptionRemainClosed+signedCredentialIssueAndClaimRefusalsAreDurableOwnerScopedAndNeverContainMaterial' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

第一轮 10 单元通过，99 集成中 90 通过、2 失败/7 错误。新夹具的版本 2 与真实激活后的任务版本 3 不匹配，导致正向及撤权检查提前拒绝。只修测试为读取实际当前版本，增加陈旧版本/序列拒绝和模拟异常清零，生产规则不变；第二轮仅复测新范围：

```bash
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=DesktopReplacementKeyProofTest,DesktopCredentialAuditMetadataTest,NativeCredentialApiAdapterTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessReplacementKey*' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

第二轮 10 单元和 14 集成全部通过，全部 696 份生产 class 与第一轮一致；合计 10 单元、101 项不同集成最终通过，不是完整后端或 Desktop 套件。正向业务测试使用实际 PG/加密 Redis 和显式原生 API/登录模拟，HTTP 验证签名拒绝、归属、限流、路由及回滚；不证明 Main 已接线或真实 LiteLLM 已采用。两轮原源码、失败、日志/JUnit、15 个精确容器回收和零供应商增量见[报告](results/litellm-native-key-replacement-delivery-20261023.json)。

## 原生认证来源与候选受限暂扣回归

在 `management/backend` 使用前述 JDK21、Node/Docker PATH 和获准的本机隔离 Testcontainers 执行；先冻结来源：

```bash
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=DesktopReplacementKeyProofTest,DesktopCredentialAuditMetadataTest,NativeCredentialApiAdapterTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeBaselineIT,NativeTurnActivationIT#businessCandidateObservation*+businessAuthority*+businessDiscoveryFindsOnlyThePendingExactTurnAndCannotGrantSend+businessDiscoveryRejectsRetargetedBusinessScopeAndDoesNotChooseAnotherTurn+businessDiscoveryNeverLeaksAnotherActorEnterpriseSessionOrAuthVersion+authenticated*+actualMtlsHttpHoldsForMainAndConcurrentClaimsCannotRecoverLostPermission' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

10 项单元及 51 项不同集成通过。V023 新表与候选守卫的升级/重复执行/故障回滚、实际 PG/Redis 候选认证、并发与晚期撤权回滚、原业务发现隔离及实际 mTLS 原发送链均包含在此范围。原生 API 和登录仍为显式夹具，不是 Electron/Main 换 Key 或实际 LiteLLM 采用；未运行完整后端/Desktop 套件。原始来源、JUnit、二进制、精确容器回收及零供应商增量见[报告](results/litellm-native-key-authentication-observation-20261023.json)。

## 首次候选签名采用与原子撤旧回归

在 `management/backend` 使用前述 JDK21、Node/Docker PATH 和获准本机隔离 Testcontainers，先冻结来源：

```bash
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=DesktopReplacementKeyProofTest,DesktopCredentialAuditMetadataTest,NativeCredentialApiAdapterTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeBaselineIT,NativeTurnActivationIT#businessCandidateAdoption*+businessGoalCandidateAdoption*+businessCandidateObservation*+businessAuthority*+businessDiscoveryFindsOnlyThePendingExactTurnAndCannotGrantSend+businessDiscoveryRejectsRetargetedBusinessScopeAndDoesNotChooseAnotherTurn+businessDiscoveryNeverLeaksAnotherActorEnterpriseSessionOrAuthVersion+authenticated*+actualMtlsHttpHoldsForMainAndConcurrentClaimsCannotRecoverLostPermission' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

10 单元、65 集成通过。覆盖 V024 安装/升级/故障回滚、签名采用与旧业务撤权原子提交、来源撤回/审计失败整体回滚、并发采用一次、原结果查询、旧已发送收尾、新 Key 在旧原生清理确认后继续请求及后续 GOAL turn，并保留当前业务源/发现/原 mTLS 一次发送回归。原生 API/登录为明确夹具，未运行 Electron 自动轮换、真实 LiteLLM/供应商或全套后端/Desktop 检查。原始来源、JUnit、二进制、精确容器回收和零供应商增量见[报告](results/litellm-native-key-adoption-20261023.json)。

## 轮换 Key 的签名清理回归

在 `management/backend` 使用前述 JDK21、Node/Docker PATH 和获准本机隔离 Testcontainers，逐轮先冻结来源；原完整命令和每轮失败/修复范围保留在[报告](results/litellm-native-key-cleanup-20261023.json)。首轮范围：

```bash
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=DesktopReplacementKeyProofTest,DesktopCredentialCleanupProofTest,DesktopCredentialAuditMetadataTest,NativeCredentialApiAdapterTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeBaselineIT,NativeTurnActivationIT#businessReplacementCleanup*+businessSignedCredentialCleanup*+businessCandidateAdoption*+businessGoalCandidateAdoption*+actualMtlsHttpHoldsForMainAndConcurrentClaimsCannotRecoverLostPermission,EnterpriseContractIT#signedCleanupUnknownSourceCommitsOnlyOriginalRefusalAndSupportsFreshOwnerRead+cleanupRejectsRetargetingForgeryAndInjectedMaterialBeforeConsumption+cleanupAuditFailureCannotLeaveAConsumedSignatureOrReceipt' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

12 单元、55 项不同集成最终通过。首轮保留 1 项测试夹具重设桩导致的空指针错误；只修测试后，原失败项定向复测通过，697 份生产 class 的 SHA-256 两轮一致。上述通过数按不同用例汇总，不表示一次整套通过。 覆盖 V025 安装/升级/回滚、原签发动作兼容、候选清理、业务失权/新会话、PENDING/原查询、并发、目标不可替换和审计/晚期会话回滚，同时回归实际采用及原 HTTP/mTLS。原生 API/登录为明确夹具，未运行 Electron 自动清理、真实 LiteLLM/供应商或完整后端/Desktop 套件。

修复后仅定向复测下列原范围，单元参数同上，未把首轮失败改写为一次整套通过：

```text
-Dit.test=NativeTurnActivationIT#businessReplacementCleanupDeleteWithoutAcknowledgmentStaysPendingAndGetDoesNotRetry
```

## L09 Main 轮换签名客户端（2026-10-23）

Main 已补独立签名续租、候选 ISSUE/CLAIM 和原操作只读恢复。先保存冻结意图，再取挑战签名；候选动作绑定原接受续租、任务版本/租约序列、当前会话/实例及精确候选/交付。丢响应或领取回调失败只查原号，不重发或重领；受限字节消费者校验无缓存合同并清零材料，Renderer 无新增入口。

新增 16 项 proof 与 44 项客户端测试，另回归原身份 115 项；修正新测试的 null 参数、未用变量和返回类型后，包含两份未修改图像测试的最终定向 191 项通过。首轮完整 npm test 的 Vitest 为 3726 通过、2 失败、3 跳过；两份失败文件不在本次改动内，原文件串行复测全通过，未改变超时或断言，完整套件仍记失败，不推断根因。后续未被 npm test 执行的发布/参考分析/Codex 脚本已单独运行，44/10/35 项通过。最终类型检查通过，完整 lint 0 错误/582 警告，本次四份代码文件 0 错误/0 警告；运行时边界和协议合同校验通过。

两轮各冻结 1829 份来源；轮次间只改两份新测试，Main 生产代码 SHA-256 相同，原始命令/失败/日志/JSON 与 Node 身份均保留。没有运行实际 Java/PG/Redis、Electron 换 Key、LiteLLM 或供应商链路，未修改 app-server 或共享 Compose。供应商新增调用 0、费用 CNY0.00，累计 CNY1.00 上限不重置。TaskService 自动调用、持久轮换日志、私有通道/原生缓存、多次采用链及自动/结束清理仍待开发，到期停止和 L09/G01/G02 门禁保留。

来源与原始结果：

- 改动前：`/tmp/litellm-a04-main-rotation-before-20261023`（1826 文件）和 `-before-documents-20261023`（六份文档）。
- 第一轮：`/tmp/litellm-a04-main-rotation-attempt-01-20261023`。初次命令路径重复导致 exit 127，修正调用后 175 项通过；完整套件、类型和 lint 原失败保留。
- 第二轮：`/tmp/litellm-a04-main-rotation-attempt-02-20261023`。只修两份新测试，191 项与静态/脚本检查通过；未重新宣称完整 npm test 成功。
- 各轮 `sources.json`、`commands.json`、`.log` 和 Vitest JSON 均保存；Java 固定向量来源与先前 Java 冻结内容相同。最终文件清单见 `...-final-documents-20261023/manifest.json`。

复现命令使用 Node 22.23.2，在仓库根目录运行；测试所需本机临时进程/回环端口按当前环境授权执行：

```sh
npm --prefix desktop-app run test:unit -- src/main/taskExecution/DesktopCredentialReplacementProof.test.ts src/main/taskExecution/ExecutionIdentityReplacement.test.ts src/main/taskExecution/ExecutionIdentity.test.ts tests/e2e/support/r07RenderMetrics.test.ts src/renderer/src/components/images/ImagePreviewDialog.test.tsx --maxWorkers=1
npm --prefix desktop-app run typecheck
npm --prefix desktop-app run lint
npm --prefix desktop-app test
npm --prefix desktop-app run test:release-contract
npm --prefix desktop-app run test:reference-analysis
npm --prefix desktop-app run test:codex-verifiers
npm --prefix desktop-app run verify:codex-native-runtime-boundaries
npm --prefix desktop-app run verify:codex-app-server-protocol-contract
```

完整测试原失败不能用后续定向通过覆盖。详细数字、边界与生产摘要见[报告](results/litellm-native-main-replacement-client-20261023.json)。

## L09 Main 轮换持久日志（2026-10-23）

独立续租/候选 ISSUE/CLAIM 的意图、回执及交付状态已接 ThreadOwnerStore 原子持久入口，普通任务保存不会覆盖并发进展；同号重开只返回元数据。ACTIVE/已确认/原期限检查只约束新意图，迟到原回执可保留；这不连接自动轮换或证明原生采用。新旧 Key、原准备/turn、任务限额和到期停止语义不改。

新增 28 项日志用例通过；完整 Desktop 为 3753 通过、3 失败、3 跳过，未记整套通过。三份未改动失败文件原样串行复测为 135 通过、1 失败：图表/历史回放两文件 128 项通过，诊断文件 7 通过/1 失败，原 no-stream-deltas 通过，但正向套件返回 UNKNOWN，根因未确定。最终类型检查、完整 lint（0 错误/582 警告）、44/10/35 项 Node 合约和运行时/协议检查通过。

首轮 290 项通过后补预留编号校验；第二轮 28 项通过，保留一项新测试夹具多带字段的类型失败，删除该字段后最终静态检查通过，生产代码相同。完整及串行原始失败均保留，不修改生产期限、测试超时或断言。诊断根因未定，完整 Goal/L09/G01/G02/L23 继续开放。

来源与结果：

- 改动前：`/tmp/litellm-a04-main-rotation-journal-before-20261023`（1829 份范围内来源）与 `-before-documents-20261023`（六份文档）。
- 三轮：`/tmp/litellm-a04-main-rotation-journal-attempt-01-20261023`、`-attempt-02-20261023`、`-attempt-03-20261023`，每轮 1830 份范围内来源；`sources.json`、`commands.json`、日志/逐例 JSON 及 evidence manifest 保留。范围不包含所有依赖/外部测试资产，详见报告；图表支持文件在运行后留档并核对与 HEAD 字节一致，不宣称它已在启动前冻结。
- 最终文档/报告清单：`/tmp/litellm-a04-main-rotation-journal-final-documents-20261023/manifest.json`。供应商新增调用 0、费用 CNY0.00，累计 CNY1.00 上限不重置。

复现命令使用 Node 22.23.2，在仓库根目录运行：

```sh
npm --prefix desktop-app run test:unit -- src/main/taskExecution/TaskService.test.ts -t 'atomic Main credential rotation journal' --maxWorkers=1
npm --prefix desktop-app run typecheck
npm --prefix desktop-app run lint
npm --prefix desktop-app test
npm --prefix desktop-app run test:unit -- src/renderer/src/App.test.tsx src/main/taskExecution/NativeDiagnosticSuiteRunner.test.ts tests/e2e/support/r07RenderMetrics.test.ts --maxWorkers=1
npm --prefix desktop-app run test:release-contract
npm --prefix desktop-app run test:reference-analysis
npm --prefix desktop-app run test:codex-verifiers
npm --prefix desktop-app run verify:codex-native-runtime-boundaries
npm --prefix desktop-app run verify:codex-app-server-protocol-contract
```

本轮没有运行 Java/PG/Redis、真实 Electron 换 Key、LiteLLM 或供应商；登录/原生 turn/hold/回执/材料接收者均为明确单元夹具，SecretStorage 为测试 codec，不是 OS 安全存储验收。详见[报告](results/litellm-native-main-rotation-journal-20261023.json)。

## L09 候选通道与诊断回归（2026-10-23）

实际固定 helper/本机 socket 验证下一次 GET 返回候选，覆盖旧 RAM 清零、交付取消不误撤缓存、原创建授权上限、原执行者退出/撤权、错归属和重复消费。回执、业务来源及材料为明确夹具，不称已有 app-server 缓存或真实网关采用。TaskService 自动调用及运行中期限/hold 接线待完成；原 turn/任务不续长。见[通道报告](results/litellm-native-main-candidate-channel-20261023.json)与 [T01 2.21](../../docs/specs/litellm-a04-t01-contract-checklist.md#221-main-候选私有通道交付)。

新增 29 项包含在四文件 374 项定向通过中。首轮保留测试辅助函数缺少显式返回类型的 lint 错误，补测试类型后另行冻结，生产 SHA 不变。两轮命令、输出及来源分别在 `/tmp/litellm-a04-main-candidate-channel-attempt-01-20261023` 与 `-attempt-02-20261023`，每轮 1831 份范围内来源；不包含全部依赖及范围外测试资产。

诊断回归冻结于 `/tmp/litellm-a04-diagnostic-wait-{red,green,trace,trace-02,final}-20261023`；green 命名轮仍有 2 项失败，不能读作通过。保留受控慢提交 RED、确认监控异常、双取时错误及全部重复失败。最终 19 项及三轮各 9 项、类型检查和改动文件 lint 通过，见[诊断报告](results/litellm-native-diagnostic-confirmation-wait-20261023.json)。

第一轮完整 3785 通过、1 失败、3 跳过：实际终态后独立期限计时器在结果/日志收尾时仍触发。原 250/300 毫秒的可控回归在旧生产代码上稳定失败，`/tmp/litellm-a04-main-candidate-channel-deadline-red-20261023` 保留 RED；随后修复 NativeExecution 的即时终态清理并冻结第三轮 `-attempt-03-20261023`，7 项期限检查通过。运行中双时钟期限、断言和超时不放宽，最终完整结果见通道报告。

未运行 Java/PG/Redis、真实 Electron/app-server 换 Key 或 LiteLLM/供应商。新增调用 0、费用 CNY0.00，累计 CNY1.00 上限不重置。最终文档/报告清单为 `/tmp/litellm-a04-main-candidate-channel-final-documents-20261023/manifest.json`。

最终完整 Desktop 基线通过：3786 项通过、3 项跳过，316 份测试文件通过、3 份跳过；后续 44/10/35 项 Node 合约全部通过。最终类型检查、完整 lint（0 错误/582 警告）及原生运行时/协议检查通过。完整 Goal、L09/G01/G02 和整链 L23 仍开放。

## 在途期限与候选自然到期回归（2026-10-23）

原 Java 进程实际结束后，4 项单元、50 项 `NativeTurnActivationIT` 通过；2314 份冻结源文件未变。固定 core 1.106.0 / enterprise 0.1.76 的独立策略补丁 118 项通过，已安装精确字节并固定新镜像，8 个生产模块一致；脚本 ESLint 通过。两次失败的原档保留，不能以最终通过覆盖历史失败。

```sh
cd management/backend
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify -Dtest=NativeDiagnosticSuiteOutcomeTest -Dsurefire.failIfNoSpecifiedTests=false '-Dit.test=NativeTurnActivationIT#businessSentExecution*+businessAuthority*+businessCandidate*' -Dfailsafe.failIfNoSpecifiedTests=false
```

桌面联验沿用上文实际 Java 桌面前提和原有诊断/员工/轮换开关；合并网关回归时选择 `-Dit.test=NativeDiagnosticWorkbenchIT,NativeGatewayTransportIT` 并显式开启 `-Ddaswork.native.gateway-transport=true`，以免网关项被跳过。使用开发测试许可和本机合成响应，不请求真实供应商。当前自动采用尚未通过，详见[轮换报告](results/litellm-native-automatic-rotation-workbench-20261023.json)与[开发记录](../../docs/specs/litellm-a04-development-20261023.md)。

## 管理员只读权限同步状态（2026-10-25）

新增只读 API 和 A04 授权页状态组件，严格区分计算、写入回执、读回及完整网关生效，保留历史旧 Key 清理。86 项 Java 检查一次通过，5 个不同 Chromium 用例跨三轮通过，前端静态检查及生产构建通过。浏览器两轮失败及仅修测试的复测均保留，不能描述为一次完整浏览器套件通过。见[状态组件报告](results/litellm-native-permission-status-20261025.json)与[开发记录](../../docs/specs/litellm-a04-development-20261025.md#第五轮管理员只读权限同步状态)。

后端复现（从 `management/backend` 执行）：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeModelPermissionReadControllerTest,NativeModelPermissionProjectionTest,ModelGrantEvaluatorTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=ModelGrantIT,NativeBaselineIT,NativeExecutionCredentialIT#permission*' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

浏览器需先具备本轮后端 JAR 和前端生产构建，从 `management/frontend` 执行；省略 `MANAGEMENT_TEST_RUN_ID` 时配置自动生成新的八位小写十六进制标识，测试自动创建及清理独立 Compose 项目：

```sh
PATH="/usr/local/bin:$PATH" MANAGEMENT_NATIVE_BROWSER=true \
  node node_modules/@playwright/test/cli.js test \
  tests/e2e/ai-native-permission-sync.spec.ts --project=chromium
```

本机 pnpm 入口在下载项目指定版本前失败，未安装依赖或改锁文件；报告记录使用已安装本地 oxlint、Umi、TypeScript 执行的等效静态与构建检查。后端原生接口/资格及三项浏览器响应为明确夹具，本轮不调用 LiteLLM 或供应商，不修改 Desktop 或共享部署，不关闭完整生效、签发/采用门禁、PF01–PF08 或 L23。

## 原进程 Team 成功回执恢复（2026-10-25）

组件验证从 `management/backend` 执行：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeV1AdminAdapterTest,NativeModelAccessContractTest,NativeV1ContractsTest,NativeModelPermissionProjectionTest,ModelGrantEvaluatorTest,NativeModelPermissionReadControllerTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=ModelGrantIT,NativeBaselineIT,NativeExecutionCredentialIT#permission*' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

实际固定原生入口验证需先从仓库根目录构建本轮策略镜像，保留实际镜像 ID；只使用已有原生基座，不更新共享 Compose：

```sh
docker build --network none --pull=false \
  --file management/litellm-runtime/native-policy-v1/Dockerfile \
  --tag daswork/litellm-native-policy:246c0e12-permission-recovery-20261025 \
  --iidfile /tmp/daswork-team-recovery-image-id \
  management/litellm-runtime/native-policy-v1
NATIVE_TEAM_RECOVERY_IMAGE_ID="$(cat /tmp/daswork-team-recovery-image-id)"
cd management/backend
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeTeamPermissionRecoveryIT -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeTeamPermissionRecoveryIT -Dfailsafe.failIfNoSpecifiedTests=false \
  -Ddaswork.native.team-recovery=true \
  -Ddaswork.native.team-recovery-image=daswork/litellm-native-policy:246c0e12-permission-recovery-20261025 \
  -Ddaswork.native.team-recovery-image-id="$NATIVE_TEAM_RECOVERY_IMAGE_ID"
```

该用例使用独立原生 PostgreSQL、真实 HTTPS/pin 和固定 ASGI 工厂，主体为明确 SQL 夹具；计数表位于独立 fixture schema。TLS 请求先通过另一条只读查询确认原进程已受理，再关闭连接且不读取响应；后续只查询原结果，不重发。核对重复写入、空权限及同地址原生重启，九个实际策略模块和原生清单必须匹配当前源码。没有许可覆盖或供应商推理，不证明企业预算或完整服务/缓存生效。

当前 140 项 Java 组件、135 项 Python 全量策略回归在第一轮通过；实际入口新增一项在第四轮通过。第二、三轮分别保留未确认收件的连接夹具错误和 public 计数表触发 Prisma 重启保护的失败，四轮 721 份企业生产 class 相同。18 个 Testcontainers 及 Python 测试容器已清理，未升级共享 Compose。逐轮原始结果和全部命令见[回执恢复报告](results/litellm-native-permission-original-response-20261025.json)及[当日开发记录](../../docs/specs/litellm-a04-development-20261025.md#第六轮原进程成功回执查回)。该组件不关闭 PF02、原进程不可用的恢复、签发/采用门禁或完整执行计划。

## 后台资格变化重算（2026-10-25）

从 `management/backend` 执行：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=ModelGrantEvaluatorTest,NativeModelPermissionProjectionTest,NativeModelPermissionReadControllerTest,NativeModelActivationControllerTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=ModelGrantIT,NativeBaselineIT,NativeExecutionCredentialIT#permission*,NativeModelActivationIT,NativeTurnActivationIT' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

用例验证没有业务事件时的资格到期、故障、恢复、稳定轮跳过组织读取、并发消费者和原 Key 撤权/清理；迁移验证包含 V034→V035 末尾故障回滚、重试/重复安装、旧历史及函数保持和历史 NULL 不补造。使用真实 PostgreSQL/加密 Redis；资格来源、原生 Team/Key API 包含明确夹具，生产资格服务的到期项使用显式 SERVING_FLEET 权威夹具，不证明实际全部原生进程/认证缓存已撤权。未修改 Desktop、前端或 Python 策略，未调用供应商或更新共享 Compose。

该轮一次构建成功：442 项通过（12 单元、430 集成）、9 项显式开关跳过，零失败/错误；完整 Turn 类 300 项通过已含在其中。457 份受测输入稳定、722 份企业 class 与 Boot JAR 一致，12 个原容器 ID 均不存在。逐用例、跳过原因及命令见[后台资格报告](results/litellm-native-permission-eligibility-20261025.json)。这不关闭实际原生缓存/全范围、等待 Main 中撤权、签发采用或 PF01–PF08。

## 等待 Main 期间的业务撤权（2026-10-25）

从 `management/backend` 执行：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeModelPermissionProjectionTest -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessPermissionRecalculation*+businessAuthorityRejectsGrantWithdrawalBeforeObservation+businessAuthorityRejectsGrantWithdrawalAfterConfirmation+businessAuthorityRejectsNativeKeyWithdrawalBeforeClaim+businessAuthorityRejectsChangedDepartmentBinding+businessCandidateAdoptionKeepsOldInFlightRequestAndOriginalLostReplyFacts' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

四项新用例组合 HELD/CONFIRMED 与授权撤销/资格失效，通过生产预览/保存及后台计算撤销原 Key；恢复允许集合后原确认、发送及新请求仍被拒绝，原 hold 没有 SEND_CLAIMED 或额外激活。来源拒绝没有 Java 目录调用，不推断 SQL helper 扫描；既有候选采用后旧在途 UNKNOWN/收尾保持可用。

本轮 7 单元、9 集成共 16 项一次全部通过，零跳过/失败；只有测试源码变化，722 份企业生产 class 与上一轮一致，3 个原容器均不存在。最初取证 helper 的相对路径断言已在编译阶段修正，同一 Maven 进程继续。原 XML、摘要及边界见[报告](results/litellm-native-permission-pending-hold-20261025.json)。原生 Key/正向运行时/资格含明确夹具，未运行实际原生 HTTP/Main、供应商或共享 Compose，不关闭真实等待中撤权、缓存/全范围或新 PF03/PF04。

## 原生认证后等待请求撤权（2026-10-25）

复用已按当前源码构建并核对实际 ID 的策略镜像，从 `management/backend` 执行：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeModelPermissionProjectionTest -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessActualNativeWaitingPermissionRecalculationRefusesRevokedKeyOverMtls+businessActualNativeHoldConfirmAndSendOverMtls+businessPermissionRecalculationRevokesWaitingRequestAndRestoreCannotReviveItsKey' \
  -Dfailsafe.failIfNoSpecifiedTests=false \
  -Ddaswork.native.permission-wait=true -Ddaswork.native.normal-calls=true \
  -Ddaswork.native.normal-image=daswork/litellm-native-policy:246c0e12-permission-recovery-20261025 \
  -Ddaswork.native.normal-image-id=sha256:8ddb622049bb651c866e1ddb1ef4ba85ea10f44e84dae40201e42d242d981b03
```

四项新用例在实际原生认证和 ASGI/策略等待后连接生产权限保存、计算与原 Key 撤权，覆盖 HELD/CONFIRMED 和授权/资格变化；恢复允许集合后释放原请求，再以同 Key 发起新请求，两者均被拒绝，上游发送数为零。测试 barrier 只延迟真实回执交付，不替换响应或放宽原 hold/控制期限。新场景的实际原生 Key 限定所选单模型，原删除保持 PENDING，不能将此拒绝记成完整原生缓存失效。

该轮 7 单元、14 集成共 **21 项一次全部通过**，包含原 JSON/SSE、丢回执、撤权、Provider 401 及原 120 秒任务到期取消六场景和四项 Java 组件回归。468 份输入稳定、722 份生产 class/JAR 匹配且与上一轮一致，20 份探针结果/诊断及 XML 已保存，14 个原容器均不存在。全部四次 Provider 发送到本地夹具，供应商调用和新增费用为零；未重建镜像或改共享 Compose。详见[报告](results/litellm-native-permission-authenticated-wait-20261025.json)。

原生入站使用实际 ASGI transport，Java 控制端与 Provider 使用实际网络；外部原生 TCP/TLS、真实 Main/Codex、当前业务 Key 签发/交付、完整服务实例及缓存生效均未因此验收。正向业务/价格/运行时、资格来源含明确夹具。旧 D01 和独立领取仍保留，PF03/PF04 新事务及正式企业预算仍待完成。

## 生产权限同步与原生认证缓存（2026-10-25）

`ModelGrantIT.productionPermissionSyncUpdatesNativeWarmKeyRestrictionsWithoutWaitingForTtl` 连接真实授权预览/保存、D01 变化计算、生产持久 Team 同步消费者、固定 LiteLLM HTTPS/原生认证及已预热缓存。三个单路由 Key 覆盖父级收窄传至子部门、未受影响部门及空集 blocked；12 次请求中 3 次原生拒绝、9 次认证后由明确夹具中止，实际更新 3 次 Team，不等待 TTL。

从 `management/backend` 运行最后定向复测的实际命令：

```bash
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeModelPermissionProjectionTest -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=ModelGrantIT#productionPermissionSyncUpdatesNativeWarmKeyRestrictionsWithoutWaitingForTtl' \
  -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.permission-sync-cache=true \
  -Ddaswork.native.permission-sync-image=daswork/litellm-native-policy:246c0e12-permission-recovery-20261025 \
  -Ddaswork.native.permission-sync-image-id=sha256:8ddb622049bb651c866e1ddb1ef4ba85ea10f44e84dae40201e42d242d981b03
```

首轮以 `-Dit.test=ModelGrantIT,NativeExecutionCredentialIT#permissionSync*+permissionStatus*` 运行同一组其余参数，54 项中 53 项通过，新增夹具被原步骤完成守卫拒绝。第二轮原生签发因无许可 Tags 拒绝；隔离夹具按用户授权模拟许可后，第三轮权限结果符合预期，但错误要求 SpendLogs 无记录。仅修测试，第四轮 8 项全部通过，按不同用例去重为 7 单元及 47 集成共 54 项最终通过，不是一次整套通过。12 条实际日志均为 failure，金额/token/成功记录及模型发送为零，不删除失败日志来满足断言。原始 XML、四轮日志、三次失败及命令见[报告](results/litellm-native-permission-sync-cache-20261025.json)。

四轮分别冻结 470 份输入，722 份生产 class 及 Boot JAR 对应字节未变；实际镜像和九个策略模块核对通过，17 个原测试容器全部清理、原有 28 个容器没有缺失，未更新共享 Compose。该测试只在专用数据库与显式测试开关同时匹配时模拟 `LicenseCheck.is_premium`；原生认证/Team 权限检查未替换，业务准入在认证后被明确中止。模型资格、价格/Provider 引用、Java/原生主体准备为正向夹具，三个实际生成 Key 不代表业务签发/清理/候选采用；真实 Main、正式许可、重启、多 worker/副本、额外授权和完整服务范围仍开放。PF01–PF08 与 L01–L23 不因此关闭。

## 进程绑定 Team 读回与同地址重启（2026-10-25）

上一节命令属于旧镜像/源码的历史证据。当前生产同步要求 `:read`；旧镜像不支持时拒绝，不回退无进程身份的 GET。V036 保存本次 reader，与永久 sender 分列；管理读回只证明该进程的 `/team/info`，不证明认证缓存或完整服务范围。

从 `management/backend` 运行最后实际复测命令：

```bash
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeModelPermissionProjectionTest -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=ModelGrantIT#productionPermissionSyncUpdatesNativeWarmKeyRestrictionsWithoutWaitingForTtl' \
  -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.permission-sync-cache=true \
  -Ddaswork.native.permission-sync-image=daswork/litellm-native-policy:246c0e12-permission-process-read-20261025 \
  -Ddaswork.native.permission-sync-image-id=sha256:12aff0092410d0c9954022e50f75ebb0bd20f4485fd0f38ea92c4357ded2a2fe
```

镜像由已核对 ID 的本地 `daswork/litellm-native-policy:246c0e12-permission-recovery-20261025` 父镜像，以 `--network=none --pull=false` 和 `NATIVE_RUNTIME` 参数构建当前 `management/litellm-runtime/native-policy-v1`。139 项 Python 策略回归在同镜像的 `/app/.venv/bin/python` 中禁网运行；完整命令、源码/产物/镜像摘要和原日志见[报告](results/litellm-native-permission-process-read-20261025.json)。

Java 首轮适配器正向夹具误返回空路由；第二轮追加 `-Dit.test=ModelGrantIT,NativeExecutionCredentialIT#permissionSync*+permissionStatus*`，仅重启因 Docker HostPort=0 改址失败。独立探针复现后固定测试端口，第三轮 `-Dit.test=NativeBaselineIT,ModelGrantIT#productionPermissionSyncUpdatesNativeWarmKeyRestrictionsWithoutWaitingForTtl` 的 31 项迁移全部通过，实际用例却将后台 Team UPDATE 误计为权限写入。第四轮仅修测试采集，独立记录原 `/team/update`（包括可能的无变化重试）和数据库变化字段，8 项通过。生产超时/规则未改，三次原失败保留；四轮去重为 **132 项 Java 最终通过**，不是一次整套通过。

实际重启保持同容器、PG、证书及 HTTPS 地址，进程 UUID 改变；旧进程查询拒绝，新 reader 与旧 sender/ACK 分离。17 次请求包含 7 次原生拒绝、10 次认证后明确中止；4 次原处理器调用/权限变化，另有 6 次仅 updated_at 变化；保留 17 条真实 failure 日志，模型发送、金额及 token 均为零。每轮 481 份输入冻结、723 份生产 class 在四轮及 Boot JAR 中相同，V001–V035 不变。18 个原容器及命名 Python/端口探针无残留，原有 28 个容器没有缺失，未更新共享 Compose。

许可仅隔离模拟，主体和资格/价格/Provider 为明确夹具，生成 Key 不代表业务签发/清理/采用。当前受信服务范围、全部缓存、额外授权、Main/Codex、PF03/PF04 新事务及正式企业能力继续开放，UNVERIFIED 不变。

## 原生认证 Team 对象与进程/入口关联（2026-10-25）

当前 `:auth-object` 与管理 `:read` 分开，调用实际认证的原生缓存优先 getter，不强制刷新旧缓存、不重跑完整认证/预算。逐声明通道核对期望限制及读取后的同一进程，已有直连单 worker 入口可关联此观察；未发布当前批次生效回执或签发/采用资格。

从 `management/backend` 运行本轮实际命令：

```bash
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeV1AdminAdapterTest,NativeWorkerChannelServiceTest,NativeWorkerChannelConfigurationTest,NativeWorkerChannelTlsTest,NativeModelPermissionProjectionTest,NativeModelDiagnosticPreflightServiceTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeFleetObservationIT,ModelGrantIT,NativeExecutionCredentialIT#permissionSync*+permissionStatus*' \
  -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.permission-sync-cache=true \
  -Ddaswork.native.permission-sync-image=daswork/litellm-native-policy:246c0e12-permission-auth-object-20261025 \
  -Ddaswork.native.permission-sync-image-id=sha256:5161c05bbe7d179ddf56dc523e0e7b255293361919523640e62466ef1e88b334
```

镜像从已核对 ID 的本地前轮 `permission-process-read-20261025` 标签，使用 `--network=none --pull=false`、`NATIVE_RUNTIME` 和当前 native-policy-v1 Dockerfile 构建。策略回归使用同镜像 `/app/.venv/bin/python`，测试目录只读挂载、`--network none` 运行 `-m unittest discover -s /tests -v`。完整命令、镜像、481 份输入及产物身份见[报告](results/litellm-native-permission-auth-object-20261025.json)。

180 项 Java 和 144 项 Python 检查各一次全部通过，无失败或跳过。实际原生 HTTPS 用例核对五次认证对象观察：显式只改数据库时返回旧缓存，生产同步后收窄/blocked，原地址重启拒绝旧 UUID。17 次请求、四次原处理器调用没有上游发送；另两次数据库模型修改为故意制造并恢复旧缓存的测试准备，数据库审计不能混作原 API 调用计数。保留 17 条零金额/零 token 的 failure 日志。726 份生产 class 与 Boot JAR 匹配，V001–V036 未改，九个原容器和命名 Python 容器已清理，原有 28 个容器未缺失。

逐通道/入口关联使用分开的 TLS/PG 与签名来源夹具；真实原生用例仍为单 worker、隔离模拟许可及认证后拒绝准入夹具。没有真实 Main/Codex、业务签发/采用/原 Key 清理或当前部署全范围确认，UNVERIFIED 和旧准入保护继续保留。PF01/PF02 及 PF03–PF08 未关闭。

## 所选 DeepSeek Flash 官方费率候选

从仓库根目录执行；镜像应先按[日期 profile](../litellm-runtime/off-peak-dates-v1/README.md)构建，探针会核对实际安装模块摘要：

```sh
docker run --rm --network none --label daswork.validation=supplier-price-review-20261025 \
  --entrypoint python \
  -v "$PWD/management/testing/native-source-contract/check-supplier-price-review.py:/probe.py:ro" \
  -v "$PWD/management/testing/native-source-contract/fixtures/deepseek-flash-cny-20261025.json:/review.json:ro" \
  -v "$PWD/management/litellm-runtime/off-peak-dates-v1/manifest.json:/manifest.json:ro" \
  daswork/litellm-native-runtime:246c0e12-off-peak-dates-v1 \
  /probe.py --review /review.json --manifest /manifest.json
```

2026-10-25 第二轮通过：6 项单位转换、97,920 个分钟点及 39 个原生计价用例；首轮误用回执恢复镜像，因日期模块摘要不符而拒绝，原始失败保留。没有调整探针断言或生产模块来绕过来源核对。两轮标签下均无遗留容器，未创建网络/卷、调用模型或部署共享 Compose；运行中的 Java 回归 457 份源码字节不变。

详见[官方来源与边界](../../docs/specs/litellm-deepseek-cny-evidence-20261025.md)及[两轮报告](results/litellm-deepseek-price-review-20261025.json)。日历资料只覆盖 2026-10-25 至年底；探针的日期范围断言不是原生到期保护。这不是实际业务价格采用、完整费项审核、真实收费、正式许可或 L02/L03 验收。

### 当前批次认证观察与 Key 签发/采用门禁（2026-10-25）

V037 保存原 Team 写入对应的有期限认证观察尝试；后台在 PG 事务外读取原生缓存并关联实际入口，普通执行 Key 意图、ISSUE/CLAIM 和候选首次采用在提交前读取并重验当前证据。最新 PENDING/UNKNOWN、过期、批次或入口变化、相关旧权限 Key 清理未确认时均不允许新用途；映射诊断及原清理继续使用原来源。合同见 [T01 4.5.7](../../docs/specs/litellm-a04-t01-contract-checklist.md#457-当前批次认证观察与普通-key-签发采用门禁)。

本轮选择运行：

```bash
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeV1AdminAdapterTest,NativeWorkerChannelServiceTest,NativeWorkerChannelConfigurationTest,NativeWorkerChannelTlsTest,NativeModelPermissionProjectionTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeExecutionCredentialIT,NativeTurnActivationIT#businessCandidateAdoption*+businessSuccessorChain*,NativeFleetObservationIT,NativeBaselineIT' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

`NativePermissionIngressFixture` 使用真实 PG、Ed25519 签名和生产入口/PID 服务，但容器采集元数据和原生认证探测是明确夹具。新门禁用例连接生产生效服务；既有 Key 生命周期、桌面准备及候选采用夹具显式注入正向生效 double，采用拒绝用例注入失败以核对原子回滚。这些结果不能拼为真实原生、实际全部接流量范围、正式企业许可或 CNY 联验。完整刷新容量、额外授权、实际部署来源和新 PF03/PF04 请求链仍待完成；管理员 V1 保持 UNVERIFIED。逐轮结果及产物身份见[开发记录](../../docs/specs/litellm-a04-development-20261025.md)。

初次定向 72 项通过；上方扩大回归 R2 为 241 项通过、1 项旧诊断夹具失败、1 项显式 opt-in planner 跳过。既有策略把空资格来源明确记为 QUALIFICATION_UNAVAILABLE 并拒绝，测试误期望 UNKNOWN；只修测试，另加整个策略快照不可读时的 UNKNOWN 核对。R3 从 `management/backend` 定向复测：

```bash
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeModelPermissionProjectionTest -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeExecutionCredentialIT#webTaskKeyCurrentMappingAndD01RemainSeparateFromHistoricalNativeKeyAndExecutionAuthority' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

R3 的 8 项全部通过，最终按不同用例计 **242 项通过、1 项显式 opt-in 跳过**，不能记作一次整套通过。三轮生产 class 字节一致、18 个原容器清理完毕、原有 28 个容器保留，未调用模型。命令、原失败、485 份输入及 729 份生产 class/Boot JAR 身份见[报告](results/litellm-native-permission-effectiveness-20261025.json)。数据库 README 在验证后单独补记当前序列，不改变受测迁移。

### 实际 Compose 权限观察与员工 SSE（2026-10-25）

Workbench 普通员工路径连接真实生产权限计算/同步/认证观察门禁，不再注入正向生效 double。固定镜像为 `daswork/litellm-native-policy:246c0e12-permission-auth-object-20261025`，实际 ID 为 `sha256:5161c05bbe7d179ddf56dc523e0e7b255293361919523640e62466ef1e88b334`。先运行 `npm --prefix desktop-app run build`，在 `management/backend` 使用已有摘要固定 Linux CLI 执行：

```bash
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeModelPermissionProjectionTest -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeDiagnosticWorkbenchIT -Dfailsafe.failIfNoSpecifiedTests=false \
  -Ddaswork.native.desktop-diagnostic=true \
  -Ddaswork.native.desktop-diagnostic-litellm=true \
  -Ddaswork.native.desktop-diagnostic-worker=true \
  -Ddaswork.native.desktop-diagnostic-compose=true \
  -Ddaswork.native.desktop-diagnostic-subjects=true \
  -Ddaswork.native.desktop-diagnostic-configuration=true \
  -Ddaswork.native.desktop-diagnostic-admission=true \
  -Ddaswork.native.desktop-diagnostic-activation=true \
  -Ddaswork.native.desktop-diagnostic-employee=true \
  -Ddaswork.native.desktop-diagnostic-linux-cli-path="$LITELLM_COLLECTOR_DOCKER_CLI" \
  -Ddaswork.native.desktop-diagnostic-linux-cli-sha256=6c066cf4c3fe6d7475fef6d708d5daa83bfa16eeed77c901ef6de1046684f741 \
  -Ddaswork.native.desktop-java.node="$LITELLM_NODE"
```

`LITELLM_COLLECTOR_DOCKER_CLI` 指向按既有流程提取并核对摘要的 Linux CLI，`LITELLM_NODE` 指向本机受支持 Node。该命令不能替代正式企业许可/CNY 或全部 PF 验收。

第三轮 7 项单元和 1 项联验全部通过：同步前门禁拒绝，三个部门原 ACK/读回与 15 次认证观察匹配，员工实际 Main/app-server SSE 完成一轮且上游只发送一次，代次 CLOSED、原 Key 删除确认。七次诊断加一次员工调用均为本地 Provider；员工原生金额 0.00003 保持 UNVERIFIED。来源刷新成功一次耗时 21,219 毫秒，停止时取消另一次采集，取消记录单独保存。

三轮不同用例最终 72 项通过，非一次整套通过。R1 在编译进行中改测试导致实际 class 未含最终 worker 接线，R2 重编后发现测试 Runtime 仍使用不能读取认证对象的旧探针构造；生产配置本已注入三参数。只修测试接线后通过，原两次失败和编译字节证据保留。每轮 2,318 份输入在验证期间稳定，729 份生产 class 与前轮/Boot JAR 一致；Desktop 构建含类型检查通过。所有所属 Compose 资源均回收，原有 28 个容器完整，没有供应商调用。

实际目标为单 uvicorn worker 与 Prisma；采集使用临时开发信任和直接 Java 接纳，登录、模型创建/CNY 审核、许可及 Provider 是明确夹具。员工额外限制、撤权/候选/重启整链和刷新容量仍开放，PF03/PF04 及旧 D01/发送领取未切换。逐轮 XML、源码/产物、原失败和资源审计见[报告](results/litellm-native-permission-compose-20261025.json)及[第十四轮开发记录](../../docs/specs/litellm-a04-development-20261025.md#第十四轮实际-compose-权限生效与员工-keysse)。

### 员工单独撤权与原生 Key 清理（2026-10-25）

新增场景使用 `-Ddaswork.native.permission-employee-cleanup=true`，方法为 `NativeExecutionCredentialIT#employeeDenyRevokesWarmClaimedAndPendingNativeKeysWithoutBlockingTheSharedTeam`。固定本机开发镜像及 image ID，与上一节实际 Compose 相同；企业许可仍为隔离模拟许可，不发供应商请求。实际 HTTPS/原生认证与创建/删除 Key，生产授权保存/计算、门禁和清理 worker 均参与；签名部署元数据、主体初始化及资格/模型来源为明确夹具，清理由显式 tick 驱动。

两组选择分别 8、97 项通过，共 105 个不同用例；完整命令、原始 XML、冻结输入、产物与容器清理见[报告](results/litellm-native-permission-employee-cleanup-20261025.json)。该结果不替代候选采用、实际 Main/部署撤权整链、自动调度、容量或 PF03/PF04 验收。

### 后台权限认证观察的有界刷新（2026-10-25）

管理写入保留原两秒调度；观察独立调度，`enterprise.ai.native-management.permission-observation-concurrency` 默认 4、允许 1–16，超界拒绝启动。固定数量的观察任务在完成后间隔 250 毫秒；无待办或选择失败时共用两秒数据库退避，不建立按部门增长的任务队列。跨 worker 的当前 PENDING 排他继续由 PG 负责，原 8 秒读取界限、15 秒尝试租约和 10 秒证据期限不变。

从 `management/backend` 执行最终选择（容量用例须显式启用）：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeModelPermissionSyncWorkerTest,NativeModelPermissionProjectionTest,NativeModelPermissionFailureReadControllerTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeExecutionCredentialIT#permissionRefresh*+permissionEffectiveness*+permissionSyncUnknownOriginalResultNeverChangesItsPersistedProcessOrAcknowledgesReadback+permissionSyncConcurrentWorkersShareOnePostAndSchedulerFailureDoesNotLoseIntent+permissionSyncLostWriteReplySurvivesServiceReconstructionWithoutAnotherPost' \
  -Dfailsafe.failIfNoSpecifiedTests=false \
  -Ddaswork.native.permission-refresh-capacity=true
```

最终一次 31 项全部通过，含 6 项 worker 调度/退避单元、7 项投影单元、1 项失败读取单元及 17 项 PG/Redis 集成。首轮测试编译错误未执行测试，第二轮因测试 Spring 上下文未启用 worker 有三项失败；第三轮启用并断言实际 worker，同时补生产空闲退避后完整重跑，不拼接前轮通过数。

30 部门使用真实 PG、无池 JDBC、签名入口服务及明确元数据/原生 API 夹具，额外模拟每次 200 毫秒读取延迟：串行直接调用 15,338 毫秒，四并发含两秒启动等待 9,906 毫秒，约缩短 35.4%，峰值 4。原始 `latestStatesAfterStop` 实际汇总所有保留尝试，60 条 MATCHED 是两轮历史，另有两条 PENDING，不能解释为当前全部部门可签发。实际部署持续刷新、模型请求时延及 PF03/PF04 未验收。

每轮 2,737 份输入运行内不变，733 份企业 class 与 Boot JAR 匹配，38 份迁移未改；两轮六个所属容器清理完毕，原有 28 个完整。没有修改前端/Desktop/Python或重跑其检查，没有共享 Compose 升级、镜像重建或供应商调用。原失败、逐项结果、命令及产物见[刷新报告](results/litellm-native-permission-refresh-20261025.json)和[ADR](../../docs/adr/2026-10-25-litellm-permission-refresh-concurrency.md)。

### 认证观察失败的管理员只读历史（2026-10-25）

V038、生产认证观察服务及新分页接口/页面保留每次失败的固定阶段和原时间，不保存异常正文或凭据；接口只读且要求当前管理员。四种故障场景使用 PG、签名入口及原生接口夹具，验证恢复不删除历史、不能篡改、分页及失权拒绝。完整选择命令从 `management/backend` 执行：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeModelPermissionProjectionTest,NativeModelPermissionReadControllerTest,NativeModelPermissionFailureReadControllerTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeExecutionCredentialIT,NativeBaselineIT \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

报告中的完整选择另启用了上一节员工原生清理 opt-in 及固定 image/image ID；重现该实际 HTTPS 场景须使用上一节已核对镜像参数。初次编译因 matcher 歧义失败；修正后完整选择 120 项中 119 项通过，原 UNKNOWN 回执用例错误调度另外两个部门。只修该测试后，用 `-Dtest=NativeModelPermissionFailureReadControllerTest` 和 `'-Dit.test=NativeExecutionCredentialIT#permissionSyncUnknownOriginalResultNeverChangesItsPersistedProcessOrAcknowledgesReadback'` 定向重跑，两项通过；最终 120 个不同用例通过，非一次全套构建通过。

前端静态/类型/构建及 79 单元通过；浏览器运行本节上方不指定 run ID 的命令，最终 5 项及清理通过。首轮描述性 ID 导致清理 hook 拒绝的失败单独保留。两轮 Java 的 10 个所属容器和两轮浏览器所属资源均清理，28 个原容器完整；733 份生产 class/JAR 和前端产物在测试修正前后相同。原日志、逐项结果及边界见[报告](results/litellm-native-permission-authentication-failures-20261025.json)和[第十六轮记录](../../docs/specs/litellm-a04-development-20261025.md#第十六轮认证观察失败阶段与管理员只读历史)。本轮没有供应商调用，不关闭完整原生生效、Team 写入/原 ACK 失败来源或 PF03/PF04。

## V2 最小请求登记与 Main 签名证明

从 `management/backend` 执行最终定向选择：

```sh
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=GatewayRequestHoldControllerTest,DesktopRequestHoldControllerTest,DesktopRequestHoldDiscoveryControllerTest,TaskExecutionLimitServiceTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessRegistration*,NativeBaselineIT' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

实际 PG/Redis、Ed25519、当前 Desktop 会话及执行实例证明参与；原生 Key API、资格及登录传输为明确夹具。八项新场景核对零计次/激活/采用、并发/原结果、V1 签名隔离、逐字段篡改、到期、租约屏障和 SQL 历史保护。完整 34 项迁移基线包含 V039 原子回滚及实际 CHECK 的路由字符/长度边界；最终连同 22 项单元共 64 项全部通过，零跳过。

首轮扩大选择 139 项中 130 项通过、8 项因 PG 路由正则重复边界报错、1 项显式 opt-in 跳过；修正 V039 CHECK 并补测试后仅重跑上述选择，不能声明一次 139 项全部通过。两轮各 2,739 份输入运行内不变、735 份企业 class/JAR 匹配、原 38 份迁移不变；12 个所属容器均清理，原有 28 个完整，没有供应商调用或共享部署升级。原失败、逐项 XML、命令及受测身份见[报告](results/litellm-native-request-registration-20261025.json)。

本组件尚无新 HTTP/Spring bean 或 Main/hook 切换；最终事务、真实候选链、UNKNOWN、新 JSON/SSE 和实际桌面链仍开放，没有逐请求 SQL 或时延改善结论。旧登记/确认/发送领取继续执行原合同，PF03/PF04 不因此关闭。

## V2 最终原子业务准入

从 `management/backend` 执行第三轮实际选择：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify -Dtest=GatewayRequestHoldControllerTest,DesktopRequestHoldControllerTest,DesktopRequestHoldDiscoveryControllerTest,TaskExecutionLimitServiceTest -Dsurefire.failIfNoSpecifiedTests=false '-Dit.test=NativeTurnActivationIT#businessAtomicAdmission*+businessRegistration*+businessCandidateAdoption*+businessGoalRechecks*+businessGoalSent*+businessGoalCandidate*+businessGoalDoesNot*+businessGoalShares*,GatewayRequestHoldIT,NativeBaselineIT' -Dfailsafe.failIfNoSpecifiedTests=false
```

最终一次 144 项全部通过，零失败、错误或跳过：22 单元、35 迁移基线、45 旧暂扣及 42 登记/原子准入/候选/Goal 集成。实际 PG/Redis、Ed25519、会话与实例证明参与；原生 API、模型资格及登录传输为明确夹具。覆盖并发原 ID、最后一次额度、当前来源/提交前资格失效回滚、候选采用/撤旧与失败保留旧 Key、Goal 多 turn、UNKNOWN/重建不重发退次、SQL 历史及 V040 原子升级。

首轮测试包名错误导致编译失败，零测试；第二轮 144 项中 137 通过、6 项首次激活旧提交约束报错、1 项性能探针条件跳过。第三轮修 V040 受控分支，补 V1 无 V2 证明不能合并确认/发送的反向用例，并明确五项正常 Goal 场景；两次选择存在差别，原失败不覆盖。2,741 份输入各轮运行内不变，737 份企业 class/JAR 匹配，39 份旧迁移不变；两轮 14 个所属容器清理，原有 28 个完整。数据库说明在归档后另改。

新 HTTP/Spring bean、Main/hook、轻量执行期限及实际 JSON/SSE/桌面新链尚未接通，没有逐请求 SQL/延迟改善结论；PF03/PF04 与完整计划保持开放。没有供应商调用、共享部署升级或前端/Desktop/Python 变更。原命令、逐项 XML、受测身份、两次失败及清理见[报告](results/litellm-native-request-admission-20261025.json)与[ADR](../../docs/adr/2026-10-25-litellm-request-atomic-admission-v2.md)。

## V2 HTTP、原结果与取消

从 `management/backend` 执行首轮完整相关选择：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify -Dtest=NativeRequestRegistrationControllerTest,GatewayRequestHoldControllerTest,DesktopRequestHoldControllerTest,DesktopRequestHoldDiscoveryControllerTest,TaskExecutionLimitServiceTest -Dsurefire.failIfNoSpecifiedTests=false '-Dit.test=NativeTurnActivationIT#businessAtomicAdmission*+businessRegistration*+businessDiscovery*+businessCandidateAdoption*+businessGoalRechecks*+businessGoalSent*+businessGoalCandidate*+businessGoalDoesNot*+businessGoalShares*+actualMtlsHttp*,GatewayRequestHoldIT' -Dfailsafe.failIfNoSpecifiedTests=false
```

首轮 133 项中 132 项通过；唯一失败为旧 `:claim` POST 的预期 404，Spring 实际返回 405。保存原日志/XML 后只修该断言，再执行：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify -Dtest=NativeRequestRegistrationControllerTest -Dsurefire.failIfNoSpecifiedTests=false '-Dit.test=NativeTurnActivationIT#businessRegistrationHttpFinalAdmissionAndOriginalRecoveryUseOnlyV2WireSemantics' -Dfailsafe.failIfNoSpecifiedTests=false
```

最终定向 8 单元及 1 实际 HTTP 集成全部通过，两轮去重 133 个不同用例最终通过，不声明一次完整构建通过。实际 gateway mTLS/HTTP 与 Main MockMvc 路由连接 PG/Redis、Ed25519、当前会话及实例证明；登录传输、原生 API 和资格为明确夹具。覆盖严格 V2 信封/方法白名单、发现歧义、证明零计次、原快照、待准入取消、取消/准入并发及 UNKNOWN；未提交证明期间的网关快照不等待登记/全局控制锁，Desktop 当前认证仍保留根/会话锁。

两轮各 2,745 份输入运行内不变，轮间仅修测试；745 份企业生产 class 相同且与各自 Boot JAR 匹配，V001–V040 未改。8 个所属容器已清理，原有 28 个完整，无供应商调用、费用增量或共享部署升级。Main/Python hook、轻量执行期限、实际新 JSON/SSE/桌面与每阶段性能尚未接通，不关闭 PF03/PF04。原命令、逐项 XML、身份及原失败见[报告](results/litellm-native-request-http-20261025.json)与[HTTP ADR](../../docs/adr/2026-10-25-litellm-request-http-v2.md)。

## V2 已准入请求轻量执行期限

从 `management/backend` 执行第二轮相关回归：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeRequestRegistrationControllerTest,GatewayRequestHoldControllerTest,DesktopRequestHoldControllerTest,DesktopRequestHoldDiscoveryControllerTest,TaskExecutionLimitServiceTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessV2Sent*+businessSentExecutionReads*+businessSentExecutionActivity*+businessSentExecutionLease*+businessSentExecutionRequires*+businessSentExecutionRejects*+businessSentExecutionDeadlineUses*+businessSentExecutionAfter*+businessAtomicAdmission*+businessRegistration*+businessAuthorityRejectsRevokedSessionAtConfirmation+businessBootstrapRejectsRevokedSession+businessBootstrapRejectsChangedAccountAuthenticationVersion+businessClosureLateAccountRevocationRollsBackAcceptedEffectsAtCommit' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

首轮实际 HTTP 测试辅助函数参数顺序错误导致测试编译失败，零测试执行。保存后只修测试，第二轮 31 单元与 66 集成共 97 项全部通过。第三轮新增实际活动到期和跨代累计时长边界，再执行：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=TaskExecutionLimitServiceTest -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessV2SentDeadlineActiveTimeExpiryCannotExtendOrRefundOriginalRequest+businessV2SentDeadlineAfterClosedGenerationsSubtractsOriginalElapsedTime+businessV2SentDeadlineQueryObservation' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

第三轮 4 单元与 3 集成共 7 项全部通过；两轮去重 99 个不同用例最终通过，不记为一次 99 项构建。覆盖严格 V2 mTLS/HTTP、未准入/UNKNOWN/完成、当前账号/会话/认证/Key/租约/策略失效、公共锁下已提交观察、签名续租、原 Key 到期、实际候选采用及 Goal。活动到期用例等待原冻结时钟，跨代用例使用真实闭合/续接，未改写生产时钟或上限。

每轮同一原请求以真实 Hikari/PostgreSQL 做五组 V1/V2 配对读取，JDBC 执行数每次均为 40→8。第二轮事务耗时中位数 45→16 毫秒，第三轮 54→18 毫秒，原样本分开保存。只代表执行期限组件，不与旧 122 条 SQL 比较，不推导整个准入、模型请求、并发或 p95/p99 结果。PG/Redis、签名与 gateway mTLS/HTTP 真实；原生 API、模型资格和登录传输为明确夹具。

两轮 746 份企业生产 class 和 Boot JAR 相同且匹配，各轮 2,745 份输入运行内不变，40 份迁移未改；6 个所属容器已清理，原有 28 个完整。无供应商调用、共享 Compose 迁移、镜像重建或 Main/Desktop/Python 生产变更。Main/hook、持久恢复、本地截止计时/通知/轮询及实际新 JSON/SSE/桌面仍待完成，不关闭 PF03/PF04/PF06/PF07。原失败、命令、XML、样本及身份见[期限报告](results/litellm-native-request-deadline-20261025.json)与[期限 ADR](../../docs/adr/2026-10-25-litellm-sent-request-deadline-v2.md)。

## Main V2 请求证明、最终结果观察与轮换

Java bootstrap 回归从 `management/backend` 执行（第二轮）：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeThreadBootstrapControllerTest,NativeRequestRegistrationControllerTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessBootstrap*+businessRegistration*' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

该轮 15 单元、26 集成共 41 项通过；第五轮核对后端输入未变，746 份企业生产 class/Boot JAR 与该轮相同，不重复计作新运行。

从仓库根目录执行第五轮桌面基线，四个测试子命令覆盖 `npm test` 的完整脚本组成：

```sh
npm --prefix desktop-app run typecheck
npm --prefix desktop-app run lint
npm --prefix desktop-app run test:unit -- --maxWorkers=2
npm --prefix desktop-app run test:release-contract
npm --prefix desktop-app run test:reference-analysis
npm --prefix desktop-app run test:codex-verifiers
npm --prefix desktop-app run verify:codex-native-runtime-boundaries
npm --prefix desktop-app run verify:codex-app-server-protocol-contract
npm --prefix desktop-app run verify:real-codex-app-server-contract
```

完整单元及本地 Git 集成为 318 文件/3,859 项通过，3 项 Primary Runtime 压力/迁移/真实归档安装按原 opt-in 条件跳过；发布合同 44 项、参考分析 10 项、验证器 35 项及三项运行时/协议检查通过。类型检查通过，lint 零错误、582 个既有格式警告。未扩大超时或削弱断言，也未把三项跳过视为已验证。

分轮保留：首轮 socket EPERM 后明确终止；前置新夹具缺少 allowLoopback 的编译失败；第二轮 518 项通过但 lint 四个错误；第三轮默认并发下观察到旧 Git 测试五秒超时，发现生产轮换仍仅读 V1 后明确终止，均无完整基线通过结论。第四轮补实际执行观察/轮换后 527 项通过，lint 缺返回类型；只修该标注并补四项关闭行为后，第五轮完整基线通过。定向四项选择的其他 248 项跳过仅属名称筛选，不与完整基线的三项 opt-in 跳过混淆。

Main 覆盖真实 Ed25519、严格 V2 请求构造与夹具 fetch；真实 ThreadOwnerStore 重开采用单位测试 codec。NativeCreation/app-server 连接夹具与独立真实固定 app-server 本地协议合同分别记录，不能拼成同次 V2 网关整链。生产默认仍为 V1，Python hook 与 Compose 切换未完成；无供应商调用、镜像重建或共享部署迁移，不关闭 PF03/PF04 或 L23。原失败、源码/产物、资源及夹具边界见[Main 报告](results/litellm-native-main-request-registration-20261026.json)、[ADR](../../docs/adr/2026-10-25-litellm-main-request-registration-v2.md)和 [T01 4.5.14](../../docs/specs/litellm-a04-t01-contract-checklist.md#4514-main-v2-证明最终结果观察与轮换)。

## 网关 V2 最终原子准入（2026-10-26）

新增显式 `AtomicAdmission`，只从受控 `DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE=NATIVE_REQUEST_ATOMIC_ADMISSION_V2` 启用；缺省保留完整 V1，未知/空值拒绝。最小登记及 Main 证明不计次/激活/采用，实际 Router 路由匹配后仅调用一次 `:admit`，无 V2 独立 `:claim`。原 ID 期限读取和收尾不能重新发送，诊断 V1 七次合同保留。共享 Compose 尚未切换，不能将本组件与前述 Main/Java 分轮结果拼成实际整链。

从仓库根目录构建和验证，Docker 仅使用已有父镜像及禁网本地夹具：

```sh
docker build --network=none --pull=false \
  --build-arg NATIVE_RUNTIME=daswork/litellm-native-policy:246c0e12-permission-auth-object-20261025 \
  --file management/litellm-runtime/native-policy-v1/Dockerfile \
  --tag daswork/litellm-native-policy:246c0e12-atomic-admission-r1-20261026 \
  management/litellm-runtime/native-policy-v1
docker run --rm --network none \
  --mount type=bind,src="$(pwd)/management/litellm-runtime/native-policy-v1/tests",dst=/tests,readonly \
  --workdir /tests --env PYTHONDONTWRITEBYTECODE=1 \
  --entrypoint /app/.venv/bin/python \
  daswork/litellm-native-policy:246c0e12-atomic-admission-r1-20261026 \
  -m unittest discover -s /tests -v
```

最终一次完整 172 项全部通过、无跳过，其中 V2 新增 28 项。实际安装 Router JSON/SSE、物理 mTLS、路由变化零准入/发送、401 无重试、原 ASGI 截止及失去期限来源参与；Java/Main、原生认证主体和 Provider 响应为明确夹具。首轮 168 项中旧短期限夹具一项在发送前到期，原失败保留；仅修发送后取消的计时起点并补等待中原 owner 到期后通过，两轮十份生产模块完全相同，各轮 24 份输入在运行内未变。

报告记录安装版本、Router/工具/入口源码及所有生产模块摘要、逐轮原日志和资源身份。原有 28 容器保留，新建的两个测试容器和一个身份读取容器均已清理。新增供应商调用及费用为零，不声明原生认证/预算同次 V2、配置切换、全入口或全请求性能已通过，PF03/PF04/PF06/PF07/L23 保持开放。详见[hook 报告](results/litellm-native-hook-request-admission-20261026.json)、[网关 ADR](../../docs/adr/2026-10-26-litellm-gateway-atomic-admission-v2.md)与 [T01 4.5.15](../../docs/specs/litellm-a04-t01-contract-checklist.md#4515-网关-v2-最终准入与原生命周期)。

## V2 原生 HTTPS 与 Java mTLS/PG 的 JSON/SSE 故障联验

使用上节当前固定镜像，显式运行十二个 V2 场景；默认跳过不能算通过。从仓库根目录执行：

```sh
cd management/backend
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeRequestRegistrationControllerTest -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessActualAtomicNativeTransportUsesOneFinalAdmissionAndNeverRecoversSend' \
  -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.atomic-normal-calls=true
```

固定原生 Key 认证、实际 HTTPS/Router/本地 Provider HTTP、Java Jetty mTLS 和真实 PG 共同验证成功、已提交但丢回执、撤权后恢复仍拒绝原 Key、准入前取消、证明自然过期和 Provider 401，每项分别覆盖 JSON/SSE。PROVED 时不激活或计次；没有独立业务发送 `:claim`，查询/重复准入不能恢复发送，拒绝零上游、丢回执不退次，401 不重发。成功 SSE 须先收到 delta 才释放完成屏障。各场景即使失败也写 `target/native-atomic-call-{case}.json`，失败栈以当轮 XML 为准。

首轮 9 控制器及 12 联验共 21 项，19 通过、2 失败、无跳过。两项成功场景均停在新增测试错误要求未决计数为零的断言：UPSTREAM_FINISHED 只证明传输完成，原业务未决调用仍应保留一。原失败与 31 份原件摘要见[首轮报告](results/litellm-native-atomic-transport-attempt1-20261026.json)。仅修测试预期并提前保存完整探针结果后，第二轮相同选择 **21 项全部通过、无跳过**：十二个 JSON/SSE 场景均通过。2,251 输入、50 配置及 746 份 class 同轮不变，class 与此前实际构建一致，原 28 容器精确保留；生产源码、原超时和限额未变。第二轮 34 份原件摘要及逐场景证据见[通过报告](results/litellm-native-atomic-transport-20261026.json)。

Main/Codex 由测试进程签署原 V2 证明，主体/凭据准备、价格和供应商内容为明确夹具；不验证原生预算预占释放、正式企业许可、真实 Desktop 故障或 CNY 费用。原生完成响应不能清除业务未决计数，亦不表示费用结算。完整边界见 [T01 4.5.25](../../docs/specs/litellm-a04-t01-contract-checklist.md#4525-v2-原生-https-与-java-mtlspg-双传输故障合同)，PF03/PF04/PF06/L23 保持开放。

## V2 当轮执行证明的会话来源复用

基线 9 项控制器及 20 项实际 PG/Redis 集成共 29 项全部通过；优化后 9 项控制器及 63 项集成共 **72 项全部通过、无跳过**。精确选择与完整命令保存在[组件报告](results/litellm-native-proof-origin-reuse-20261026.json)的 `rounds.baseline.run.command` 和 `rounds.optimized.run.command`，应分别运行，不把分轮选择相加为单次检查数。

相同测试代码的三个首次激活样本均为 82→78 次 JDBC，三个候选采用样本均为 106→102 次。入口与晚期账号禁用/撤权整体回滚、并发剩余一次、UNKNOWN、候选/Goal、bootstrap 和 V1 回归参与。仅两份生产源码及三份 class 变化，每轮 2,251 输入、50 配置稳定，原 28 容器精确保留；报告保存 54 份原件摘要。资格/原生生效为明确组件夹具、付费零，JDBC 执行数不包含 PG 函数内部逐条 SQL；组件归档时新构建实际 Main/app-server 双轮换尚待复验，后续结果见下，不构成完整性能验收。合同见 [T01 4.5.26](../../docs/specs/litellm-a04-t01-contract-checklist.md#4526-v2-当轮执行证明的会话来源复用)及[ADR](../../docs/adr/2026-10-26-litellm-proof-origin-reuse.md)。

实际第七轮新构建随后 **10 项全部通过、无跳过**，完成三条 SSE/证明/最终准入/计次、两次自然到期后采用、CLOSED、三把 Key 自动清理先于兜底及全部原候选清理后的严格重载。最终事务 116/140/140 次 JDBC、1,515/1,274/1,640 毫秒，HTTP 1,586/1,282/1,646 毫秒；原五分钟 Key、两秒响应期限保留。2,251 输入、50 配置及 746 份 class 同轮未变，class 与 72 项组件完全一致，原 28 容器精确保留，所属 Compose 无残留。34 份原件摘要见[实际报告](results/litellm-native-proof-origin-actual-20261026.json)。这是独立实际运行，不是同负载百分位；许可/认证及供应商/CNY 仍有开发夹具、付费零，公共锁、原生预算和完整 PF/L23 继续开放。

## 已采用前代 Key 的新请求发现优化

原 Main 生产循环的六项检查中四通过、V1/V2 两项采用后仍多查旧 Key 而失败。优化后从 `desktop-app` 运行 `./node_modules/.bin/vitest run src/main/taskExecution/NativeExecutionDiscovery.test.ts src/main/taskExecution/NativeExecution.test.ts src/main/taskExecution/NativeTurn.test.ts src/main/taskExecution/TaskService.test.ts`，四文件 290 项全部通过、无跳过。受控采用集合验证真实监视循环的查询减少，实际加密 journal 重开独立核对 V1/V2 精确采用、仅证明、UNKNOWN 和连续轮换；不删除历史或原 ID 恢复，不修改退避、期限或发送权限。

两轮选择/测试差异、命令和 27 份原件摘要见[组件报告](results/litellm-native-discovery-pruning-20261026.json)。每轮 2,251 输入、50 配置稳定；身份服务和原生传输为模拟，不以组件的每轮三把降一把代替实际 HTTP 性能。完整桌面基线曾失败，失败文件单独重跑通过；R8 新构建实际双轮换也已失败结束，不能记录为整体完成，PF08/L23 保持开放。合同见 [T01 4.5.27](../../docs/specs/litellm-a04-t01-contract-checklist.md#4527-已采用前代-key-退出新请求发现)及[ADR](../../docs/adr/2026-10-26-litellm-adopted-key-discovery.md)。

桌面 QA 的精确命令、原日志、监听及电源事件见[分轮报告](results/litellm-native-discovery-pruning-qa-20261026.json)。lint、类型及三项原生/协议合同通过；第二轮完整测试 3,852 通过、12 失败、3 显式跳过，跨越多次休眠。失败三文件原样复测 289 项全部通过，三组 Node 合同另为 44/10/35 项通过。43 份原件/组件摘要已独立核对；不将复测替代完整失败，不声明一次全量通过。R8 实际新构建双轮换已失败结束：10 项中 9 通过、1 失败，普通 SSE 与最终准入均为零；7 次诊断 fixture 不计普通聊天。原失败见[报告](results/litellm-native-discovery-pruning-actual-attempt1-20261026.json)。

## R8 登记超时定位与最小修复

原 R8 最早失败为 REGISTER 等待响应头超过原两秒期限（客户端 2,005 毫秒，Java 2,360 毫秒后返回）；HISTORY_FAILED/STARTING_FAILED 均为之后的阶段记录，不能当作历史 SQL 根因。来源 SQL 的最小复现定位多表规划耗时，V042 只为原登记来源函数设置局部 `join_collapse_limit=1`，原 SQL 条件、锁、期限及 PF08 不变。当前桌面构建/类型及四文件 274 项检查、43 项登记/期限集成与 9 项控制器、额外作用域检查、21 项实际网关 JSON/SSE 检查通过；完整桌面测试未重跑。详见[根因与修复报告](results/litellm-native-registration-planning-fix-20261026.json)。

R14 原 10 项真实桌面测试全部通过、无跳过：三次普通原生 SSE、三次证明/最终准入/计次、两次原五分钟 Key 自然到期后采用、三条请求收尾、CLOSED、自动清理先于兜底、严格重载无新增模型请求；7 次诊断 fixture 另计。2,254 输入、50 配置、746 份 class 与原 28 容器身份稳定，登记耗时 93/56/125 毫秒，准入 961/1,978/1,524 毫秒，见[当前构建实际报告](results/litellm-native-registration-planning-fix-actual-20261026.json)。

附加归档检查 27/28：最后刷新在退出期间记录 ClosedByInterruptException，原分类器只识别 InterruptedException；原测试通过后出现的这条诊断仍保留，不宣称全部检查全绿。R9/R11/R12 的准入超时、R10 的首次读回缺失、独立 helper 诊断失败与 R13 的权限证据空档均独立保留，不用本次通过或组件检查覆盖原失败。第二次准入仍接近原两秒期限，未完成时延稳定性/完整桌面基线/正式许可预算或付费供应商验收；PF08/L23 与更大计划保持开放。

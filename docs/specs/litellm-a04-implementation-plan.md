# LiteLLM 现行实施与验收计划

2026-11-11 **日期能力探测移除**。管理端启动直接使用产品镜像合同，构建负责校验日期补丁和镜像清单。定向验收见[裁剪执行计划](../adr/2026-11-08-litellm-runtime-simplification-proposal.md)。

2026-11-10 **Runtime 裁剪收口**。指定本机 Compose 开发环境已完成本期验收，继续使用固定 LiteLLM 镜像和 `off_peak_dates` 补丁。官方镜像升级、日期配置迁移及补丁替换移至 [Issue #10](https://github.com/Linnanli/dasWork/issues/10)。正式企业许可及供应商账单仍属生产验收。实现和定向证据见[裁剪执行计划](../adr/2026-11-08-litellm-runtime-simplification-proposal.md)。下文早期的部署、旧入口和配置证明记录按当时版本理解。

2026-11-07 **当前执行范围**：按用户决定，本期不做 LiteLLM 多实例；多实例部署、相关实现、双 Native／共享 Redis 专项排障及验收全部延期，统一跟踪 [Issue #8](https://github.com/Linnanli/dasWork/issues/8)，详见[后期计划](litellm-multi-instance-deferred-plan-20261107.md)。当前按单个 LiteLLM 服务实例推进；多个员工／客户端／对话、完整祖先 Tag＋Budget 和单实例预算并发仍是本期范围。产品部署统一到 [deployments/daswork](../../deployments/daswork/README.md)，七服务健康，业务等待初始化；实际许可／Provider／CNY 未验。本轮删除与部署影响、原报告复用及新增定向证据见[单实例收口](litellm-single-instance-closeout-20261107.md)，不重跑未受影响基线。

2026-11-07 清理落地：已删除双 Native 专用拓扑、测试夹具及 fleet／PID／逐 worker 采集和界面；单实例继续使用现有受信管理通道与原生能力。历史 SQL、数据和证据保留，不作为当前部署依赖；普通多员工／多客户端、授权、预算及 UNKNOWN 清理规则保留。
**三个阶段**：开发层已删除双实例专用设施，保留设计与历史证据；单实例共用能力保留，本轮修正配置来源提示并补齐原生 Redis 接线。本机层已有七服务和正常隔离链证据，新接线的固定镜像隔离检查通过，尚未应用到常驻进程；原多实例专项失败和未验项保持。正式层不将多实例专项列为本期门禁，真实许可／Provider／CNY、单实例预算／缓存／故障及适用桌面门禁未完成。双实例 peer 发送失败留在后期；取消预占释放、managed 凭据 DELETE 未获修复授权，Tag writer 仅保留证据和提案。

以下分轮进展按原日期和范围保留；其中要求继续双 Native 或多实例专项的旧“下一步”不再执行。第 3、4、5 节凡涉及多实例的剩余项均转入后期计划，不改写原断言、期限、重试、证据或通过结论。

2026-11-06 [当前 Docker 4GiB 续验](litellm-docker4g-startup-login-development-20261106.md)：用户已授权调内存并重启，实际约3.82GiB／8CPU；最小Java 2d5ee0f1与双Main登录隔离e70021b0通过。原稳定门槛先拒绝633427e7（未启动），新资源窗口后独立b5cf4c14驱动退出1／613.75秒；本轮Java、双方登录、助手、预备请求及完整产物核对通过，但双方预占提交门45秒断言失败，peer报发送请求失败。祖先竞争／叶子隔离／双方恢复未通过，不能认定Native预算bug或资源已根治。10个无关容器自启关闭；策略更新曾意外拉起8个HiMarket，已精确停回并留证。最终原28容器全停、48卷、暂存与入口私有配置保持，临时资源清空、零付费。下一步最小传输及原始提交门证据定位，不改测试或部署方案；正式仍未完成。
2026-11-06 [前批 HiMarket 停用后续验](litellm-after-himarket-stop-development-20261106.md)：用户已停全部 HiMarket，本批零重启。最小 Java 独立 d426e69a 退出0／110.465秒，56.853秒返回200、相同JAR／解包产物核对通过；随后单 Native 登录隔离 8f3fb66a 退出1／315.05秒，原后端120000ms仍502，未进入Desktop／登录。HiMarket停用后宿主负载仍最高345.352，运行中guest一次可用约5.932GiB；较晚宿主快照接近用满／压缩器约8.8GB，不能倒推失败瞬间或唯一根因。TypeScript检查同期执行的开销保留。原28容器本批入口均停止、48卷及暂存／入口私有配置保持，专属资源清空；零推理／付费。原双Native祖先场景仅准备未启动，竞争／叶子隔离／双方恢复及正式仍未验。下一步Docker VM约8→4GiB与重启对照待用户授权，不改测试／期限／重试；部署优化延期。
2026-11-06 [前批父级CPU配额核对](litellm-guest-ancestor-quota-development-20261106.md)：独立cc30b3b1退出0／6.544秒，仅临时只读容器读取cgroup祖先树，未启动Java／Native／Desktop／业务。当前共同父级/docker的CPU带宽无限额，父级及根限流计数均0，有效CPU均0-7，原8运行容器同级目录实测存在；本轮诊断叶子0.25CPU实际限流18次，确认计数采集有效。前批失败Java完整历史祖先树未捕获，宿主／虚拟化及助手唯一根因仍未证；没有取得持续资源余量或产品修复依据，不重复全局采样或整链。临时容器已核对归属后删除；原暂存／私有配置、28／8容器及资源限制、48卷名保持，零付费；等待用户控制的资源释放或隔离环境，原祖先竞争／叶子隔离／双方恢复及正式仍未验，部署优化延期。

2026-11-06 [前批宿主资源分层诊断](litellm-host-resource-attribution-development-20261106.md)：独立只读轮34f66a24退出0／34.464秒，未启动验收拓扑。前批15份Java proc原件的容器自身CPU带宽限流及内存上限／OOM事件均为0；该计数不覆盖祖先cgroup或宿主。新样本约20秒内宿主逻辑换入3.682GiB／换出1.922GiB，而Docker guest仍有约4.437GiB可用、已记账CPU ticks约94.5144% idle，当前温控快照无降速记录。确认验收拓扑之外仍有宿主换页压力，具体进程及前批Java／助手失败唯一因果仍未证；不改产品、原测试、期限、重试或预热。原暂存／私有配置、28／8容器及资源限制、48卷名保持，零模型／业务／付费调用。下一步先取得用户控制的资源释放或隔离环境；祖先竞争／叶子隔离／双方恢复及正式仍未验，多实例部署优化继续延期。

2026-11-06 [前批助手根因诊断与宿主资源阻塞](litellm-helper-root-cause-scheduling-development-20261106.md)：原助手／生产通道最小轮 b4dd7816 与清理后助手优先轮 a0f11dff 均退出 0，原 3秒／2秒与零重试保持；不代替真实 Main 或祖先验收。独立原完整轮 8da518e3 退出 1／679.89秒：初始 Java 约51.292秒就绪，重建实例原120秒仍502，未进入Desktop。内核原件确认失败 Java Main 累计 CPU 56.358511秒、可运行队列等待68.159158秒，同轮成功实例等待5.612865秒，定位到严重调度等待；宿主后段16GB内存几乎用满、压缩器约8.8GB，具体资源争用方和前批助手超时唯一原因未证。架构仿真已排除；重建实例仅JAR核对完成，额外observer失败保留。无产品修复或原测试适配，不加期限／重试／预热；下一步先取得持续资源余量，不再凭瞬时低负载重复整链。原暂存、私有配置及28／8容器和48卷保持，零付费；祖先竞争／叶子隔离／恢复与正式验收仍未通过，部署优化延期。

2026-11-06 [前批 Java 就绪与助手探测阻塞](litellm-ancestor-after-prepare-isolation-development-20261106.md)：单客户端阶段诊断 `64525962` 完整退出 0，原 thread 续发约 4.962 秒开始且收尾通过。取得新依据及低负载窗口后，原完整祖先轮次 `2c9d2ffa` 驱动退出 1／653.94 秒；Java 两实例在原期限就绪，两个实际 Main 登录 headers 200 为 1.562／1.337 秒，完整双 Native 产物核对及重建实例增量核对通过。本轮直接失败点已定位：两侧续发助手探测触及原固定 3 秒期限，被 SIGTERM 终止，记录 HELPER_PROBE／CONNECTION_PREPARATION 失败，均未发出 thread/resume 或新的 turn/start，原 30 秒谓词失败。预算竞争、叶子隔离及同限额恢复未验；助手启动／握手耗时的底层原因仍待最小隔离，不延长期限或重复整链。仅诊断／观测／文档，原输入与暂存、私有配置、原 28／8 容器及 48 卷保持，零付费；前批独立结果保持，正式／全包未完成，部署优化继续延期。

2026-11-06 [前批原 thread 续发最小诊断](litellm-ancestor-turn-start-isolation-development-20261106.md)：仅本地最小诊断／文档，生产和原祖先场景输入保持。首轮 `cf1c6f65` 原始时序记录两侧原 thread 续发约 6.457／6.824 秒 started 后 completed，但诊断收尾 TypeError，退出 1／47.011 秒；修正轮 `6ff50be4` 在 60 秒总期限停于第二客户端首回合准备，退出 1／69.444 秒，未到并发续发，两轮均缺 proof，不接受为通过。没有 Java／Native／Redis 的最小拓扑仍有本机准备耗时；宿主负载 145.24 采于结束后，唯一原因未证。下一步单客户端准备阶段及实际 RPC 完成时序诊断，不重复同样并发或整链、不加期限。前批 Java 解包启动／登录单轮事实保持，祖先竞争／叶子隔离／双方恢复及正式未验；原暂存／私有配置、28/8 容器及 48 卷名保持，零付费，部署优化延期。

2026-11-06 [前批 Java 解包启动修复与祖先续验](litellm-java-extracted-startup-ancestor-development-20261106.md)：仅测试 Dockerfile 采用前批实测解包入口；独立 `49bd7157` 原双 Native／共享 Redis 轮中，两后端约 63.391／38.884 秒就绪，两个真实 Main 登录 HTTP 200 回执 2.944／1.285 秒；七主体 VERIFIED、双方首回合 completed，双 Native 全产物及重建后端增量核对通过。原用例随后在等待匹配 `turn/started` 的 30 秒谓词失败，驱动退出 1／715.46 秒；关键到达／pipeline 未记录，祖先竞争／叶子隔离／同限额恢复及正式仍未验。失败恢复额度后的两笔 200 不补认业务通过，启动／登录的唯一根因和普遍稳定性未证。原暂存／私有配置、28/8 容器及 48 卷名保持，专属资源清空、零付费。下一步最小定位提交至 turn 开始，不重复启动或同样整链，不做部署优化。

2026-11-06 [前批 Java CPU 热点与解包对照](litellm-java-cpu-hotspot-development-20261106.md)：相同 JAR 的独立最小 Java 解包轮 `e9a97b98` 在原 120 秒内于 43.169 秒取得 200，319 个依赖／1,317 个应用文件及实际入口核对通过；原布局 `a18c6e80` 日志为进程 116.091 秒启动，但粗观察器未及时取得 HTTP 回执，原退出 1 保留，不能认定 120 秒确实未就绪。60 秒 JFR 中嵌套加载栈由 462/737 到 0/741，GC 暂停累计均不足 1.5 秒；宿主负载／换页不同，不宣称唯一根因或总体提速比例。仅诊断／文档，无生产或原验收测试改动；下一步接入已验证启动方式并核对实际执行产物，再用新轮续验原祖先场景。原暂存／私有配置及 28/8 容器、48 卷名保持，专属资源清空，零付费。登录慢、祖先竞争／叶子隔离／双方恢复及正式仍未验，部署优化继续延期。

2026-11-06 [前批 Java 启动延迟定位](litellm-java-startup-scheduling-delay-development-20261106.md)：独立双 Native `cd0cae9d` 完整产物核对通过，原就绪 120 秒仍 502，驱动退出 1／420.63 秒；未进入 Desktop、登录或预算业务。实际 main TID=7 的 122.05 秒观察窗口中执行 76.923 秒、等待 CPU 调度 36.692 秒，两份栈从类定义推进到 Spring 方法匹配；已量化调度延迟，宿主压力唯一来源及此前登录慢仍未证实。仅测试观测／文档，无生产修复，原输入／断言／期限／零重试保持；原暂存／私有配置及 28/8 容器、48 卷名保持，专属资源清空，零付费。下一步 Java 最小拓扑 CPU 热点诊断，不重复整链；祖先竞争／叶子隔离／双方恢复及正式／全包仍未验，多实例部署优化留在 Issue #8。

2026-11-06 [前批类加载与调度诊断](litellm-java-classload-scheduler-development-20261106.md)：Java 单服务 cb5f4c96 在 48.124 秒取得 200；单 Native＋Java ded2fe85 原就绪检查约 68.724 秒取得 200，原 Native 夹具产物核对完成，分别退出 0／74.939 秒、0／291.10 秒。类加载持续推进，实际 main TID=9 早期窗口 CPU 约 86%、Linux 队列等待约 9.4～9.6%；宿主负载 189.092 已在本轮 Java created／PID0 时出现。唯一根因未证，无生产修复；启动通过不代表登录或预算通过。新证据支持后续原双 Native／共享 Redis 续验，并保留登录关键阶段 Main 分类与 Java 快照，不改原期限、断言或重试。原暂存／私有配置、28/8 容器及 48 卷名保持，专属资源清空；零付费，祖先竞争／叶子隔离／双方恢复及正式／全包仍未验。

2026-11-06 [前批登录隔离与启动定位](litellm-peer-login-isolation-development-20261106.md)：单 Native 隔离轮 `a2dce4b8` 在原后端就绪 120 秒检查仍为 502，退出 1（255.72 秒），未进入测试体／登录／Desktop。两份主线程快照均在类定义且有 CPU 进展；宿主持续换页，唯一根因未证。无 Desktop、无 JAR 宿主绑定且架构一致，已缩小排查范围；清理后独立裸 JVM `5b697f66` 退出 0（2.018 秒），不作为同负载对照或业务通过。仅测试观测／文档，静态检查通过、Main 观测运行行为未验。下一步 Java 单服务类加载及主线程调度采样，不重复登录或祖先整链、不加期限。原暂存／私有配置和 28/8 容器、48 卷名保持，专属资源清空；零付费，祖先竞争／叶子隔离／双方恢复及正式／全包仍未验。

2026-11-06 [前批同步启动诊断与祖先续验](litellm-java-startup-profile-and-ancestor-development-20261106.md)：最小组织轮 `c9a33415` 退出 0，Java 54.767 秒就绪、组织 VERIFIED／两步 OBSERVED；据此及原环境门执行独立双 Native 原场景 `cd04e749`，产物核对通过、七份主体 VERIFIED、首个真实 app-server 请求完成，但第二员工凭据 READY 原 30 秒超时，退出 1（733.79 秒）。第二次 Java 登录耗时 62.020 秒，超过现有 Main HTTP 20 秒期限；唯一根因未证。祖先竞争、叶子隔离及双方恢复仍未验，先最小定位登录阶段，不重跑整链或加期限。原暂存／私有配置及 28/8 容器、48 卷名保持、专属资源清空；零付费，正式／全包未完成。

2026-11-06 [前批组织初始化最小诊断](litellm-organization-provision-isolation-development-20261106.md)：单 Native 最小组织诊断 `bc2b13b7` 在后端原 120 秒就绪检查仍为 502，退出 1（289.56 秒），未进入组织请求；已排除“必须双 Native 才能复现”。清理后 20 秒仍有换入 43～88 MiB/s、换出 39～43 MiB/s，唯一根因未证；先同步定位 Java 启动阶段与宿主换页，不重跑整链。祖先竞争、叶子隔离和原 Key/thread 恢复仍未验；原工作区／暂存、28/8 容器及 48 卷名保持，专属资源清空，零付费、正式／全包未完成。

2026-11-06 [前批 Java 隔离诊断及祖先预算续验](litellm-java-startup-isolation-and-ancestor-development-20261106.md)：Java 最小隔离第 5 轮 `eb552531` 在 67.9 秒取得 200；新稳定条件后双 Native 第 1 轮 `8e19f0b8` 已越过后端就绪、完整运行产物核对通过，但组织主体初始化仍为 `PLANNED`、未达 `VERIFIED`，驱动退出 1（535.31 秒）。祖先竞争、叶子隔离和双方原 Key/thread 恢复仍未验。高负载最高约 296.07，唯一原因未证；下一步先补最小主体初始化回执诊断，不直接重跑整链。原 28/8 容器、48 卷名及暂存基线保持，全部本轮资源清空；零付费，Tag writer 仍仅留证/提案，正式/全包未完成。

2026-11-06 [前批祖先预算完整核对接续轮](litellm-multi-ancestor-race-qualified-development-20261106.md)：独立第 1 轮 `4c8b7bc3` 驱动退出 1（484.96 秒），后端就绪检查 120 秒内仍为 502，业务用例未进入；祖先预算竞争、叶子隔离及双方原 Key/thread 恢复仍未验。轻量读取后的完整运行产物核对同轮退出 0，源码/产物未变、原 28/8 容器及 48 卷名保持，专属资源清空。本轮暂存基线保持；高负载最高约 394.793，唯一原因未证，不立即重跑。Tag writer 继续仅留证/提案，零付费，正式/全包未完成。

2026-11-06 [前批独立祖先预算恢复环境后联验](litellm-multi-ancestor-race-acceptance-development-20261106.md)：Docker 用户重启后已恢复响应；独立第 1 轮 `b65f93d2` 登录等待失败退出 1（408.94 秒），第 2 轮 `c81e2ad4` 夹具准备 480 秒超时退出 1（517.19 秒），均未到祖先预算竞争，业务仍未验。高负载及辅助核对退出 137 保留，唯一原因未证；仅将本批核对器的额外完整包导入改为复用分发路径哈希，独立无网络/只读镜像读取退出 0，不代表整链通过。两轮同轮复核及清理完成，按重启后原 28/8 容器基线保持；Tag writer 按用户决定继续仅留证/提案，零付费，正式/全包未完成。

2026-11-06 [前批独立祖先预算接线](litellm-multi-ancestor-race-development-20261106.md)：新增显式 `TWO_USERS_ANCESTOR_RACE`，复用既有原生提交门，检查不同直属 Team/三级完整 Tags、共同祖先竞争、叶子计数隔离和双方原 Key/thread 恢复。仅四测试文件/文档；类型、lint、用例发现通过，实际 Native 业务未验。第 1 轮 `d86c31b0` 退出 2，Docker 只读预检 30 秒超时，用例/资源变更均未启动；后续服务端 version/ps 各 30 秒、另次 version 90 秒仍超时，进程/socket 存在不证明健康。原记录保留，无重启、下载、共享切换或付费；待服务端恢复后以新证据目录续验。前批已通过范围保持各自独立结论，不补认本批，正式/全包仍未完成。

2026-11-06 [前批独立同部门预留竞争](litellm-multi-reservation-race-development-20261106.md)：独立第 1 轮 `a9d30e71` 同次完整退出 0（406.14 秒），两个实际 Native 均在原生计数提交前到达专属测试门；实际估值各自可用、合计超限，共同释放后 peer 200/completed、primary 422/failed，仅一条进入上游。原生计数短暂超限后拒绝回滚，正常结算及双方原 Key/thread 同限额恢复通过；原权限/期限、Budget ID/周期/重置点、拓扑 PID 保持，末尾恢复原额度。仅测试/文档、测试 JAR 双 worker、严格 TLS、模拟许可/上游、零付费；同轮专项复核通过。两次辅助观察异常及首次资源核对字段误报均保留，按基线同字段重查原 28/8 容器保持、专属资源清空。前批独立轮次保留，不拼整链；待授权修复、正式/全包仍未完成。

2026-11-06 [前批独立双员工上游失败与双方恢复](litellm-multi-two-user-failure-development-20261106.md)：独立第 1 轮 `ef9382ac` 同次完整退出 0（562.36 秒），A 在途正预留使 B 在 peer 实际 422/failed/零额外上游；A 受控上游 500/failed 后原 reservation finalized、三条计数调整释放，部门共享计数回到基线，B、A 随后各自原 Key/thread 在同一额度下 200/completed。原 Key/权限/原期限、Budget ID/周期/重置点及拓扑 PID 保持，末尾既有 API 恢复原额度；专项只读复核通过。仅测试/文档，测试 JAR 双节点、严格 TLS、模拟许可/上游、零付费；原 28/8 容器保持且专属资源清空。前批正常结算保留独立轮次，不拼整链；取消/writer/凭据删除待授权修复及正式/全包仍未完成。

2026-11-06 [前批独立双员工正常结算](litellm-multi-two-user-budget-development-20261106.md)：第 2 轮 `b1352f69` 同次完整退出 0（444.46 秒），两名员工各自原 Key/thread、两个 Native/共享 Redis 下，A 在途正预留使 B 在 peer 422/failed/零额外上游，A 正常结算后 B 在未恢复额度前 200/completed；原 Key/权限/原期限、Budget ID/周期/重置点及拓扑 PID 保持，末尾既有 API 恢复原额度。专项只读复核通过，首轮启动超时未进入业务、证据保留；仅测试/文档、严格 TLS、零付费，原 28/8 容器保持且专属资源清空。本批为测试 JAR 拓扑，未代表生产多节点；取消与 writer 故障、凭据删除待授权修复及正式/全包未完成，前批独立结论各自保持。

2026-11-06 [当前 writer Redis 故障结论](litellm-writer-redis-recovery-development-20261106.md)：第 2 轮 `344fb6bc` 已有连接超时后恢复独立退出 0（157.05 秒）；第 3 轮 `d4dcf12c` 新连接实际 RPUSH 名称解析失败，队列 1→0，同一 Redis 恢复后 80.391 秒/17 个双进程样本仍未补回原增量，新增量可写。第三轮原生退出 2、驱动退出 1，同轮复核接受失败证据；不写成 Redis 故障整组通过。首轮误入口虽退出 0、控制步骤为 0，其验收无效并保留原证据。仅诊断/文档，新缺口仅留证、修复暂停；原 28/8 容器含 PID、48 卷保持，专属资源清空，零付费。正式及全包未完成。

2026-11-06 [当前生产镜像注销后实际拒绝](litellm-production-logout-rejection-development-20261106.md)：独立第 1 轮 `c2e7a916` 同次完整退出 0（271.55 秒），同轮只读复核通过。真实 app-server 原线程请求已到网关，注销后原 Key 仍在且原期限保持，释放请求实际原生 400／`NATIVE_SESSION_CHECK_UNAVAILABLE`、零上游；恢复删除入口约 28.798 秒后同一 Key 清理 CONFIRMED。客户端原回合观察到 interrupt、未收到终态，不写成 failed。两次辅助观察失败原样保留，两次产物核对及最终清理独立通过；仅测试/文档。前批未验范围保持各自记录，正式生产多节点、完整矩阵及全包未完成。

2026-11-06 [前批独立生产镜像注销清理故障与恢复](litellm-production-logout-recovery-development-20261106.md)：第 3 轮 `a6d4720e` 同次完整退出 0（335.51 秒），同轮只读复核通过。实际删除 503 后 Desktop 签出、Java 原会话撤销、原 Key PENDING；恢复入口约 29.820 秒后既有 worker 将同一 Key 清理 CONFIRMED，尝试次数 0→1→2、零额外推理、原期限及三服务身份/PID 保持。前两轮测试开关遗漏/准备阶段 PLANNED 失败及高负载、第三轮一次辅助观察失败均保留；仅测试/文档。当前生产入口仍为单 worker 合同，未伪登记双 worker、未运行生产双节点整链。未执行注销后模型拒绝探针；正式、完整矩阵及全包未完成。

2026-11-06 [前批独立真实 writer 部门树历史](litellm-writer-tree-history-development-20261106.md)：第 2 轮 `2e45b9ac` 同次完整退出 0，同轮只读复核通过。实际生产镜像、单 Native 下，两次真实 Desktop/app-server 请求的日志分别保留旧、新祖先 Tags；当前管理范围按记录的直属 Team 判定，迁移及撤权后网页清值，原 Key/期限/thread 保持并完成注销清理。首轮测试 ID 数字解析失败及全部证据保留，仅修测试；未修改生产业务规则。完整人员聚合、全部历史来源、完整 writer/故障矩阵及正式验收仍未完成。

2026-11-06 前批独立会话检查故障与恢复：[前批记录](litellm-production-session-recovery-development-20261106.md)：当前结论：本批只补隔离测试及文档。实际生产前后端镜像、单 Native 的真实 Java 会话检查故障拒绝、原 Key/thread 恢复和注销清理，在第 2 轮同次完整退出 0；独立只读复核 v3 通过并保留一次辅助健康探针失败限制。第 1 轮及前两版复核器的失败分别保留。不修改生产业务规则，不重开用户已解决的 failed/systemError 关闭问题；正式及 LiteLLM 全包仍未完成。

2026-11-06 前批独立生产镜像预算：[前批记录](litellm-production-budget-recovery-development-20261106.md)第 2 轮 `6e7bc2a1` 同次完整退出 0（281.28 秒），实际生产前后端镜像、单 Native、严格 TLS：预算 API 明确调零后原生 422/failed/零上游，明确恢复原额度后原 Key/thread 200/completed，再正常注销及原 Key 清理 CONFIRMED。Budget ID/周期/重置点、Key/认证版本/原期限/归属/Tags/模型权限及预算段三个服务身份/PID 保持。初次和价格重启后生产 jar/68 个前端文件核对匹配，未重建镜像；模拟许可/合成上游、零付费。第 1 轮错误 initialize 计数断言失败、未到恢复/注销，原日志/proof/JUnit 保留；只修测试前提，独立第 2 轮原始 JUnit 完整、只读验收通过。原 28/8 容器含 PID 保持、专属资源及两个已观测数据卷清空。仅测试/文档，所选本机范围闭合；完整生产故障矩阵、正式及全包未完成，三项待授权修复保持。

2026-11-06 当前统计增量：[日志上海边界记录](litellm-log-shanghai-boundary-development-20261106.md)第 1 轮 `e51ebb52` 同次完整退出 0（175.23 秒），独立只读验收通过。实际固定 Native HTTPS、Java 和页面核对午夜毫秒边界、跨日结束的迟到记录及双层分页；目标日明确重查由 22→23 条，两页 20/3，组合两日 23/1，原生包含上界/跨企业候选由 Java 排除。仅新测试与文档、显式合成日志/映射，未验证 writer 或模型请求，零付费；原 28/8 容器含 PID 保持，本轮资源及已观测匿名卷清空。收口列举误覆盖本轮业务 JUnit，原件缺失；原日志/proof、覆盖前验收及剩余证据只读复核保留，限制详见记录。完整人员、可信历史来源、组织上海自然日聚合与采集完整性仍未接通，正式及全包未完成。前批双 Key 权限等结果保持各自范围。

2026-11-06 当前 L07 双 Key 纯撤权/零授权：[本批记录](litellm-multi-two-key-permissions-development-20261106.md)第 1 轮 `e34a7d10` 同次完整退出 0（508.40 秒），两个实际 Desktop 客户端/两把原 Key/两个原 thread、双 Native/共享 Redis，纯撤 A 留 B 后两侧原生 403、保留 B 成功；零授权后两个不同模型均原生认证 400，明确恢复后双方原模型成功。四笔拒绝均 failed/零上游，距各自原缓存截止尚有 14.879/28.459/20.259/32.216 秒；登录/认证版本/各自原期限/原 Team/完整 Tags/成员和 worker 保持。页面三阶段 2/2 配置匹配、完整网关仍 UNVERIFIED。初版独立验收器误套调岗成员前提的失败保留，v2 只读核对同轮证据通过，未改业务输入。仅三测试文件/文档增量、零付费，原 28/8 容器含 PID 保持、专属资源清空。本机所选双 Key 纯撤权/零授权闭合；更多故障/并发、正式及全包未完成，待授权修复未实施。下列前批按各自日期与范围解释。

2026-11-06 前批独立 L07 UNKNOWN 增量：[本批记录](litellm-multi-transfer-unknown-development-20261106.md)第 3 轮 `b8d39e62` 同次完整退出 0（467.97 秒），双实际客户端/两把原 Key/原 thread、双 Native/共享 Redis，已成功写入但指定回执 503 后保留 UNKNOWN；两笔旧模型在原截止前 7.010/16.502 秒原生 403、failed、零上游，双方新模型续聊。最新来源再次变化，刷新观察 6548 毫秒零重写；先同原意图/进程查询 503→200，旧成功只归原批次，再另一次明确操作仅写剩余 Key 并双方恢复。当前目录外选模零 turn，选当前模型后旧原生权限实际 403；登录/认证版本/各自原期限/成员/完整 Tags/worker 保持。前两轮失败及辅助观测错误保留，严格独立复核通过；只补测试/观测，原 28/8 容器含 PID 保持、专属资源清空，零付费。完整网关状态仍 UNVERIFIED，本机所选 UNKNOWN 闭合；双 Key 纯撤权/零授权、更多故障/并发及正式仍开放，待授权修复未实施。

2026-11-06 前批独立 L07 部分失败：[双 Native 双客户端第 1 轮](litellm-multi-transfer-partial-development-20261106.md) `d9a47b60` 同次完整退出 0（490.64 秒），一把成功、一把收窄后最终迁移受控失败；两笔旧请求在各自原缓存截止前原生 403/400 零上游，成功 Key 可用新模型。页面刷新 6528 毫秒零重写，最新来源再次变更后明确重试仅写失败 Key 一次，双方原 Key/thread/期限与 worker 保持并恢复；原拒绝行、完整 Tags/成员保留，完整网关生效仍 UNVERIFIED。只补测试/观测，零付费、原 28/8 容器含 PID 保持、专属资源清空。所选本机部分失败闭合，双 Key 纯撤权/零授权、UNKNOWN/更多故障、正式及待授权修复仍开放。

2026-11-06 前批独立 L07 正常调岗：[双 Native 双客户端第 6 轮](litellm-multi-transfer-development-20261106.md) `48de769b` 同次完整退出 0（601.58 秒），普通编辑及实际导入调回均通过；两把原 Key/两个原 thread 在两 worker 交换路由，四笔旧模型请求均在原缓存截止前原生 403/failed、零上游，新模型均 200/completed。目标 Team/成员、完整祖先 Tags、登录/认证版本/各自原期限与 worker 保持；前五轮失败保留，仅测试/观测增量。只闭合所选本机双 Key 调岗，双 Key 纯撤权/零授权、部分/UNKNOWN/故障与正式拓扑仍开放，待授权修复未实施。

2026-11-06 前批独立 L07 零授权：[双 Native 第 2 轮](litellm-multi-zero-grants-development-20261106.md) `c6d15a82` 完整退出 0，同轮通过两个不同模型在原缓存到期前的原生认证拒绝 400/failed、零上游及明确恢复后原 Key/两 thread/原模型成功，登录/各自期限/归属/worker 保持。第 1 轮撤权前的选模要求与夹具超时失败保留，仅补测试操作。下方单模型撤权 403 不与本轮拼接；双节点调岗、更多有效客户端 Key、故障/正式拓扑及待授权修复仍开放。

2026-11-06 前批 L07 双 Native 增量：[所选模型撤权及恢复](litellm-multi-permission-development-20261106.md)第 3 轮 `de62a7c4` 完整退出 0，只读原缓存截止时刻/同 worker 时钟证明两个已发送请求在原到期前均原生 403/failed、零上游；原 Key/各自期限保持，明确恢复后双方原 thread 完成。第 1 轮观测遗漏失败、第 2 轮通过但缺 TTL 的范围分别保留。只补测试，不修改生产鉴权或清缓存；选定本机范围闭合，不外推全部节点即时传播，完整授权矩阵、正式拓扑及现有待授权修复保持开放。

2026-11-06 当前 writer 崩溃接续：[本批记录](litellm-writer-crash-development-20261106.md)第 1 轮 `49bd386b` 诊断完成但恢复失败，整轮退出 1；实际原生 Tag 增量从 Redis 取走、数据库表锁等待时终止独占 writer 进程组，确认原 backend 消失且未提交。默认 60 秒锁自然到期后，存活调度器执行 3 次，70.061 秒时原增量仍未恢复，后续新增量可正常写入。仅诊断和文档，固定镜像/12 份源码匹配、原 28/8 容器保持、专属资源清空，零模型/付费；未验证预算计数，不据此判断预算丢失。暂停相关恢复修复，不新增账本/采集链，完整性仍未知；前批排空前退出和确定拒绝恢复通过不覆盖此窗口，正式与全包未完成。 本批另完成同一镜像安装内容只读核对及[恢复提案](../adr/2026-11-06-litellm-tag-writer-recovery-proposal.md)：现有代表 request_id、批处理费用认领和 cron 锁不能提供此 Tag 批次恢复；原生在途保留及同事务提交去重为待授权方向，未实现、未改 schema，不代表恢复通过。

2026-11-06 当前旧存量接续（11 月 5 日执行）：[本机核对](litellm-legacy-stock-current-development-20261105.md)第 1 轮 `88d16d12` 退出 0，三个已停止 PG 卷经只读复制/无网络副本查询，原卷 4556 个常规文件内容 SHA 保持、临时副本清空；原 28/8 容器及 12 个旧候选身份保持。仅 gateway_validation.public 原生 Key 表实测 0 行，其他目标 Java 表缺失，旧关联 Key/UNKNOWN/CSV 仍未观测，不能据缺表、停止或空表认定排空。现有读取/原期限/清理责任已定位并保留；正式 host/入口清单及负责人待补，共享切换未执行。原生产镜像完整构建及 enterprise-native 正常聊天/注销已有独立通过，旧下载失败仅属历史；零模型/付费，正式验收和全包未完成。

2026-11-05 前批独立 writer 进程接续：[本批记录](litellm-writer-processes-development-20261105.md)第 1 轮标签 `6edf06bc` 同次退出 0，两个独立 OS 进程的原生 Tag 互斥/并发排空、真实表锁失败原增量恢复及另一进程接续、两个实际 APScheduler 调用均通过；排空前终止持锁进程后，存活调度器等待默认 60 秒锁自然到期，约 64 秒后恢复且无重复。同一容器内独立进程，测试注册/4 秒周期，不代表完整 proxy 启动、排空后崩溃、未知提交或正式多节点。仅诊断和文档，固定镜像/12 份源码核对、原 28/8 容器保持且专属资源清空，零模型/付费。统计来源、完整 writer、存量退出及正式验收继续开放，待授权修复未实施。

2026-11-05 前批 writer 入口及同进程协调：仅独立诊断与文档增量。[原生写入入口第二轮](litellm-writer-pipeline-development-20261105.md)同次退出 0，合成成功/失败/部分流 usage/缓存回调经实际日志插入及六类日表核对一致，真实 SpendLogs 表锁拒绝后原队列恢复且无重复；日志与日表非原子，完整性仍未知。另一独立第三轮退出 0，两个 writer 对象的共享 Redis 调度方法互斥、并发排空、在途表锁失败及另一方恢复通过；同一 Python 进程，不代表正式多节点或自动调度。首轮探针漏字段的失败保留，零模型/付费调用。完整人员/历史来源、上海自然日、完整 writer、存量退出和正式验收继续开放；待授权修复未实施。

2026-11-05 前批独立生产镜像原生 profile 接续：在前批已完整构建的两份实际生产镜像上，新增独立镜像验证入口；第 1 轮标签 `6d8fa204` 同次完整退出 0，实际正常桌面聊天、账户注销及原 Key 清理通过。初次启动和合成价格步骤重启后，镜像 ID、生产 jar、68 个前端文件及 enterprise-native profile 均核对匹配，原 28/8 容器保持、专属资源清空。仅测试夹具/文档增量，不重建镜像，不拼接前批轮次；模拟许可/合成上游、严格 TLS、零付费。Native 取消预占新缺口与 managed 凭据 DELETE 仍无新增修复授权；统计、存量排空、完整生产故障矩阵及正式验收保持开放。见[本批记录](litellm-production-native-images-development-20261105.md)。

2026-11-05 前批共享额度并发接续（历史独立范围）：仅测试夹具与只读观测增量。真实双 Native 第 2 轮中，首节点持有正预占时第二节点 422 零上游，正常完成及上游失败后的结算、同紧额度原 Key/thread 下第二节点续聊分别通过；取消段实际 interrupted/499 后 30 秒仍保留完整输出预占，整轮退出 1，取消后续聊未到。该 Native Responses 新问题与已解决的旧关闭问题不同，最小修复等待新授权，未实施。原生产前后端 Dockerfile 均完整构建退出 0，前端静态启动通过；随后使用两份实际镜像 ID 的原 `management,enterprise` Compose 选定启动同次通过，jar/配置/迁移及经 Nginx 的 setup 就绪已核对。该范围不包含两镜像的 enterprise-native 业务或正式拓扑。原失败、资源及各轮范围分别保留，正式与全包未完成。见[本批记录](litellm-shared-quota-concurrency-development-20261105.md)。

2026-11-05 前批预算恢复接续（历史独立范围）：用户已说明旧关闭问题已解决，已核对当前 `NativeTurnPosition` 实现；本批实际双 Native 第 2 轮同次完整退出 0，两侧均预算 422 零上游，明确恢复原额度后，原 Key/thread/期限下双方续聊 200，原 28 个容器及专属资源清理已核对。第 1 轮页面关闭、未到调零的失败保留。仅测试夹具新增协调 Redis 故障模式，第 3 轮管理登录失败、未注入；第 4 轮两侧故障 503 零上游通过，但恢复首笔仍 503、整组失败。已核对固定镜像原生 60 秒熔断窗口，第 5 轮等待实际窗口后独立完整退出 0，同次两侧 503 零上游拒绝、原 worker/Key/thread/期限下双方恢复 200；原资源及清理均核对。共享额度并发与失败/取消预占仍开放。当前构建/类型、定向检查及协议边界已验；本批未重复修复，凭据 DELETE 仍无新增授权。见[当前记录](litellm-budget-resume-current-development-20261105.md)。

2026-11-05 前批来源/构建接续：见[本批记录](litellm-person-source-and-build-development-20261105.md)。固定原生 User 统计缺发生时归属，完整人员未接入；前端 Dockerfile 新增原生 pnpm 缓存，中断后离线补查通过，完整构建第 6 轮实际复用 1323 个包仍下载失败，镜像产物/启动未验。当批预算关闭按原决定暂停，当前已由上方记录接续；凭据 DELETE 授权状态不变。未改业务口径、TLS 或共享部署，各轮不与下方历史通过混算。

2026-11-05 前批 writer 分支：见[独立验证记录](litellm-writer-branches-development-20261105.md)。第二轮选定分支同次通过六类日表聚合、迟到及 PostgreSQL 锁失败后 Redis Tag 恢复；首轮探针漏传组织参数的失败保留。使用合成回调载荷与真实独占 PG/Redis，无模型请求、日志插入或管理端整链；原生日表保留 UTC 开始日期，不能当作上海自然日。完整人员聚合、全部历史受权来源、完整 writer 与正式验收继续开放。生产业务代码未改，预算关闭及凭据 DELETE 的授权状态保持。

2026-11-05 前批预算/构建接续（历史，关闭问题已由上方当前结果接续）：见[分阶段记录](litellm-continuation-development-20261105.md)。当前统一驱动在原生 422 后的 `failed/systemError` 关闭缺口已由 Node 执行原助手的受控诊断复现，最小修复待本轮授权。实际双 Native 首轮停在就绪；第 2 轮完成双进程/共享 Redis、原 thread/Key 双侧预热及首节点 422 零上游，下一请求被执行准备阻断，第二节点拒绝和双方恢复未验，整组失败。原输入生产构建本批仍失败于外部下载。固定 writer 源码、当前本机 host/PID/入口及旧现场证据已核对，未获得存量排空或新增 writer 验收证明；不新增采集链、不改统计口径、保留旧读取/清理，不重做 MIG-01。

2026-11-05 原生能力开关当前决定：已获授权先恢复 `apps`、稳定 `multi_agent` 和 `web_search=cached`，复用原生启动覆盖以兼容旧聊天固定配置；真实锁定 app-server 配置/线程检查、完整 Desktop 基线和最终构建通过，外部服务能力未验，详见[本批开发记录](native-capability-switches-development-20261105.md)。LiteLLM 搜索、多代理管理边界和 Apps／MCP 专项接入分别由 [#5](https://github.com/Linnanli/dasWork/issues/5)、[#6](https://github.com/Linnanli/dasWork/issues/6)、[#7](https://github.com/Linnanli/dasWork/issues/7)后续推进，不再将恢复开关列为待确认业务项。

2026-11-05 MIG-03/12 当前接续：用户授权的[统一原生执行、保留企业接入边界](native-execution-unification-plan-20261104.md)已完成实现和本机验收。桌面聊天、Goal 和 Git 生成共用 `NativeCodexRunDriver`；企业账号、授权模型、原共享 Key、永久归属和私有连接由 Main 准备。重复驱动、执行循环和企业流缓存已删除，旧记录保留兼容读取及必要清理。12 组实际本机联验均已完整通过，包含[最终 Stop 第 4 轮](litellm-native-stop-isolation-development-20261104.md)同次双流、目标中断、后台完成、两线程续聊及刷新/Main 冷重启，原 Key/期限保持、旧表零写；[逐组证据](../../management/testing/results/native-execution-unification-20261104-evidence/acceptance-status.json)分别保留历史失败。最终默认 `npm test` 退出 0：3697 项通过、3 项原有跳过，后续合约 47/10/35 项通过，类型和 lint 通过。默认测试 worker 上限为 2，原断言/期限/重试/跳过不变，原并发失败保留。该结论仅覆盖本次统一执行的本机范围；正式部署、真实计费及公开发布门禁独立，其他暂停事项和 LiteLLM 全包剩余项继续保持。

完整 LiteLLM 全包的剩余工作、进度口径与来源核对见[2026-11-05 进度核对](litellm-progress-review-20261105.md)。12/12 仅代表统一执行本机验收范围，不能换算全包完成百分比。

## 本次接续前的历史记录（保留原日期和范围）

以下“Stop 待确认”及各批“当前”描述保留其原轮次语境；本次最新状态以上一段为准。

2026-11-04 MIG-12 统一执行前的单元基线（历史范围）：[本批记录](litellm-mig12-baseline-stability-development-20261104.md)已修复图片测试固定 20ms 等待的竞态，并为既有稳定性入口补阶段/轮数参数；生产业务代码未改。第 1 轮同一输入完整 unit 项目及七个真实 Git 文件合计 3825 通过、3 项原 opt-in 跳过，2775 份运行输入保持，改动文件 lint 零错误/警告及渲染端类型检查通过。原 2026-11-03 各轮失败和日期保持；本批不是默认完整 npm test，也不替代实际 Stop、生产镜像或正式验收。整体目标未完成。

2026-11-04 MIG-11 生产构建补验：[两轮记录](litellm-mig11-production-build-development-20261104.md)均未通过，后端停在 Docker Hub token 下载超时；前端首轮连接重置、第二轮到达原定 20 分钟截止时间，均未进入应用编译，未生成生产镜像。短连通性 200 不能替代完整构建，也不能将其写成 Docker 全局不可用。9 份部署输入、原 28/8 容器与 Git 暂存区保持；两项诊断字段错误及原结果保留并明确修正。Stop 相关修复继续待确认，原 profile 聊天/注销通过结论保持，整体与正式验收未完成。

2026-11-04 当前接续：[双对话 Stop 测试记录](litellm-native-stop-isolation-development-20261104.md)第 3 轮已越过启动、原 Key 登录和正常聊天，7 检查点同次通过至双原生流并发；界面 Stop 后未发出 `turn/interrupt`，未获得目标 interrupted，显示停止结果未知，整组失败。源码定位持久对话取消只释放本地连接，相关生产修复按用户原要求待确认，未擅自实现。原第 1/2 轮失败分别保留；本轮运行中构建及原 28/8 容器身份/状态/端口保持，专属资源已清理。生产 profile 聊天/注销第 4 轮独立通过，整体及正式验收未完成。

2026-11-04 MIG-11 当前配置修复：[网关身份接线记录](litellm-mig11-profile-wiring-development-20261104.md)已按用户授权补齐必填 `ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID`、生产 Compose/profile、环境示例和测试入口，保留原注册及 LIVE 归属校验，不选择列表首项。6 项 Spring 测试、4 项 Compose 配置检查及后端打包通过；最新第 4 轮生产 profile 实际正常聊天、页面注销和原 Key 清理的 8 个检查点同次通过，运行中构建与源码封存匹配，原 28/8 容器身份、状态及端口保持，本轮专属资源已清理。第 1/2 轮 Docker 预检查超时及第 3 轮服务启动超时保留，旧超时原因未追认。严格 OpenSSL 3/TLS、模拟许可/本地合成上游、零付费；共享切换和正式验收未完成，原三个业务待确认项继续暂停。

2026-11-04 MIG-03/12 当前手动 MCP 联验：[手动 MCP 三阶段记录](litellm-mig12-mcp-tools-development-20261104.md)第 3 轮 1 项、13 检查点同次通过：现有 Main/preload 配置、实际只读回显及受控错误、刷新/Main 冷重启读取零重放、MCP 不可用时原线程和新对话普通聊天均完成，原 Key/两端期限保持，旧执行表零写入。前两轮配置失败及原日期保留，下层原因仍未完全解释，不追认修复。测试类型/定向 lint 通过，严格 OpenSSL 3/TLS、当前构建及原 28/8 容器保持；仅测试增量、零生产改动、零付费，完整链路和正式验收未完成。生产 profile 接线已获授权，后续进展以上方最新记录为准；原三个待确认事项继续暂停。

2026-11-04 MIG-11 前批正常会话联验（授权接线前）：[生产 Compose/profile 会话记录](litellm-mig11-profile-session-development-20261104.md)第 3 轮整组失败，已通过实际员工、原生预算主体、Provider/模型资格与授权及 Desktop 登录 Key 就绪的 5 检查点；聊天停在 Bootstrap 配置读取。该批定位了生产 profile 漏接既有 gateway-service-id 的配置缺口；当时未应用提案，后续授权和接线进展以上方最新记录为准。前两轮数据库引导竞态失败保留并修正测试夹具；严格 OpenSSL 3/TLS、构建及原 28/8 容器保持。正常聊天/注销、共享切换及正式验收未通过；原三个待确认事项继续暂停。

更新：2026-11-04。业务规则以[审查已确认决定](litellm-integration-business-logic-review-20261028.md)为准；架构/合同入口见[当前范围](litellm-native-current-scope.md)。当前结论：代码已分批接通，新链整体及正式验收未完成。最新[历史日志入口增量](litellm-mig09-history-entry-development-20261102.md)已接独立菜单及移出员工的固定编号查询，复用原受权日志 API，选定本机验收分轮通过，原失败保留，正式未验。前批[受权历史增量](litellm-mig09-scoped-history-development-20261102.md)已交付直属部门日志子集，第三轮 5 项浏览器回归及第四轮实际 writer/受权查询分别通过；完整人员聚合和全部历史仍开放；移出员工页面由上述入口增量接线。前批[金额兼容增量](litellm-mig09-amount-compatibility-development-20261102.md)已实现原生金额只读兼容、统一最多 8 位显示及原值提示；第三轮同一构建的选定实际 app-server/writer → 原生 API → Java → 页面通过。该批第一轮环境超时、第二轮定位器失败，以及前批[每日 writer](litellm-mig09-day-boundary-development-20261102.md)八轮失败各自保留，不回写通过。完整受权历史、完整 writer、真实 CNY、上海日聚合、多实例和其他实施包剩余项继续开放；各批独立保留，不拼成完整整链。

2026-11-04 MIG-03 当前接续：[冷重启历史与续聊](litellm-native-cold-desktop-development-20261104.md)在助手 Node 模式修复后的当前构建上，第 1 轮 9 检查点同次通过：刷新/冷重启只读零推理、原线程续聊及原 Key/各自期限保持，0 次助手超时，零旧表写入。企业目录与原生 model/list 明确分开；不覆盖历史首聊天 400、双 Native 整组、前批完整基线失败或正式验收。预算 failed/systemError、managed 凭据 DELETE 及企业 web_search 原确认事项继续暂停。

2026-11-04 MIG-03/09 前批接续：[初始化及助手执行模式](litellm-native-initialize-development-20261104.md)已补 initialize 观测并修复无凭据冷读的 Electron Node 模式；相同局部 model/list 从约 12 秒/4 次助手超时降至约 831 毫秒/0 次超时，98 项创建/恢复测试通过。实际双 Native 第 6 轮在修复前仍失败：握手已成功，随后认证超时；预算 failed/systemError 无法生成关闭凭证的业务收口修复已暂停待确认。未宣称修复后整组、历史首聊天 400 或正式验收通过；前批证据与通过范围保持。

前批[调额完成修复](litellm-mig09-budget-completion-development-20261101.md)、原[三轮预算失败记录](litellm-mig04-budget-attribution-development-20261101.md)及[不相交模型调岗](litellm-mig04-disjoint-team-development-20261101.md)保持各自范围和结论。完整安全/全部入口及正式条件继续开放，前批一次首回复超时仍未定位。原执行计划和旧证据保留其历史范围，见[整理前快照](litellm-a04-implementation-plan-history-20261030.md)及[更早实施历史](litellm-a04-implementation-history.md)。

2026-11-03 L11 当前增量：按用户授权恢复一次性工作流；当前状态及新方案验证见[实施记录](git-one-shot-workflow-development-20261103.md)。下文带日期的 Git 查询/恢复记录均为旧实现的历史范围，原“发送前取消查询报错”已随专用查询入口退出，不继续实施旧读取方案。

2026-11-04 MIG-03/12 前批认证增量：[请求阶段关联](litellm-native-auth-correlation-development-20261104.md)已交付测试观测，实际最小桌面第 1 轮（6 检查点）同次通过，4 次助手退出全部早于 thread/start 返回，随后唯一聊天 Bearer/200；受控安装时序第 2 轮同一进程首 turn 无 Key/400、安装原 Key 后下一 turn 200，原第 1 轮错误阶段断言失败保留。两组选定结果独立，不证明历史事故具体触发；生产零改动，严格 TLS、零付费，正式未验。原事故仍只确认无 Key，缺少旧助手执行轨迹，不能以当前成功追认修复。

2026-11-04 MIG-09 前批缓存增量：[双 Native/共享 Redis](litellm-native-multi-cache-development-20261104.md)测试夹具已交付，五轮实际整组均失败。第 4/5 轮同轮已观察双节点预热、原 Key/thread/期限保持、真实调额 SUCCEEDED 与首节点 422/零上游；随后新 app-server 进程两次凭据命令超时，未向第二节点发送，恢复未执行。CREATED 仅表示无已观察 thread/turn RPC，initialize 未被记录；唯一根因未定。生产零改动、严格 TLS、零付费；不拼接部分结果，协调 Redis 故障/并发、完整 EB/MF 与正式仍开放。

2026-11-04 MIG-09 前批迟到 ACK 增量：[跨 worker 真实迟到 ACK](litellm-mig09-late-ack-development-20261104.md)第二轮所选整组同次通过：真实原生 200 已返回后暂停 ACK 落库，peer 等待自然租约接管；恢复原 sender 后保留 ACK，由 peer 新增 RECONCILE 完成，旧线程恢复证明及同主体新调额均通过，零重发／覆盖。首轮全 JVM 第二停点后的完成观察超时保持，不认定唯一根因；生产零改动、严格 TLS、模拟许可、零模型／付费调用。原生共享缓存／多 Native、完整 EB/MF 及正式仍待验。

2026-11-04 MIG-09 前批无 ACK 租约增量：[两 Java worker 在途租约](litellm-mig09-worker-lease-development-20261104.md)第二轮选定整组同次通过：等待真实 30 秒租约，同原 outbox 更换 worker、fence／attempts 从 1 到 2；原请求在接管后迟到提交，以及原进程暂停后恢复，均保留原 claim、无 ACK 的 UNKNOWN 且零重发。恢复旧 scheduler 完成独立调额证明其已退出原等待，旧操作未被覆盖。首轮重启就绪失败及准备失败独立保留，只改测试；迟到成功 ACK、原生共享缓存／多 Native、完整 EB/MF 和正式仍待验。

2026-11-04 MIG-09 前批原生进程崩溃增量：[原生预算进程崩溃](litellm-mig09-native-crash-development-20261104.md)第二轮两阶段组同次通过：真实处理器提交前及实际提交后回执前终止本轮 Native，重启后经真实页面完成新一轮核对；原 claim／基线保留，无 ACK 均 UNKNOWN，每笔一次进入写入且零重发，新调额继续被拒绝。首轮异步等待不足导致的整组失败保留，只修测试，未改生产。跨 Java worker 在途租约、原生共享缓存／多实例、完整 EB/MF 和正式仍待验。

2026-11-04 MIG-08 当前增量：[实际删除竞态及未知回执](litellm-mig08-deletion-concurrency-development-20261104.md)第 2 轮独立模型组选定通过；第 1 轮模型/凭据整组失败，当前受控 Runtime 的 managed 凭据 DELETE 白名单遗漏已定位，按用户要求暂停相关修复待确认。原生认证、进程保护、Java 绑定/代次规则均未改变；前批旧镜像正向通过不能覆盖此缺口，正式及整包保持未完成。

2026-11-04 MIG-03/12 当前增量：[严格 TLS 与联验接续记录](litellm-mig12-runtime-validation-development-20261103.md)中 Goal/steer 第 6 轮（16 检查点）和上下文压缩第 2 轮（11 检查点）分别取得完整单轮通过；认证、原 Key/期限、刷新和冷重启零重放、旧表零写入均在各自原轮核对。通用 Electron 已迁移失效的直连模型启动前置条件，第 4 轮 10 通过、3 失败，恢复工具快照修正后的第 5 轮定向通过；恢复项、插件页、工作区菜单及宽度切换分别定向通过，企业网页搜索配置边界仍待范围确认，不记完整集合通过；发布 smoke 已迁移企业入口，真实 R01–R06 未验。原 HTTP 400 已定位为未收到 API Key，助手退出或超时的具体原始触发仍缺证。各轮独立保留，正式及完整 AC-05 未验。

## 1 执行边界

2026-10-30 文档整理阶段只交付文档。2026-10-31 已按用户 `/goal` 授权进入代码开发，保留开始时的暂存文档；实际交付及验证见[开发记录](litellm-mig01-development-20261031.md)和第 3 节。实现复用原生能力和既有组件；不存在需重新确认的本期业务规则。原生接口、更新属性、缓存、来源和许可的核实属于技术工作；正式条件未齐不阻止独立的开发交付，也不能降低对应正式验收要求。

保持 Main/preload/AI-free client/app-server 边界，禁止修改受保护 app-server 或增加 LLM client。已应用数据库迁移字节保持，本次代码核对包含 V047；未来按实际最大版本新增迁移，不照抄历史编号。发布仍受适用 AT-PIPE/AT-BUNDLE 和正式许可/CNY/预算条件约束。

## 2 代码与证据基线

2026-10-30 文档阶段的代码核对提交：`73b32fef87ffe5b9c0bf03e9db499f3f0d8fb8eb`，当轮开始工作区干净。定向阅读了登录、Key 请求合同、Java 登记/准入、Main/Hook、权限同步、凭据保存/关联、资格和导出代码；具体落点及退出对象见[退出方案](litellm-legacy-exit-plan-20261030.md)。该阶段仅静态核对；2026-10-31 新检查单独归档，不沿用历史通过结论。

| 已有能力 | 可复用证据 | 不能据此宣称 |
| --- | --- | --- |
| PF01–PF08 旧准入优化 | [原本机验收](../adr/2026-10-26-litellm-final-source-validation.md) | 新 Hook/无登记链路已通过，或多副本/稳定分位数已验证 |
| K01–K04、H01–H04、适用 13 个 V2 入口 | [2026-10-28 记录](litellm-l09-l10-acceptance-20261027.md) | 会话共享 Key、取消 Main 签名及限额已通过 |
| Git 提交信息生成 | [L11 旧链报告](../../management/testing/results/litellm-git-commit-message-20261027.json) | 无需迁移其任务 Key/准入依赖 |
| 管理写入/基础预算/统计/CSV | 业务审查所列代码和原报告；[接口映射](litellm-a04-feature-api-mapping.md) | 新价格表单、直接保存、基础检查、图表、手动删除或原生 CSV 已完成 |

只复用未变能力，新增/变化/缺口按影响补验；不将不同夹具、环境或轮次拼成同次整链。保留历史失败、跳过及未验证范围。

## 3 L/S 当前任务总表

多实例相关剩余统一为“本期延期／后期 Issue #8”，适用于下表 L05–L08、L17–L23 及对应 MIG／AC 项中的跨节点部分；同一行的单实例业务与未完成项继续执行，不把整行功能一起延期。

“待迁移/接线”包含复用已有实现后的剩余工作，不表示从零开发。正式列仅描述适用外部条件，不能覆盖开发/本机阶段结论。

| 编号 | 已确认交付及当前剩余 | 开发交付 | 新目标本机验收 | 正式验收 |
| --- | --- | --- | --- | --- |
| L01 | 固定版本、许可、信任、部署与证据清单，无新增业务改造 | 单实例产品入口／七服务已交付；真实许可等待配置 | 删除／部署定向核对通过；新 Redis 接线待应用，见[本轮收口](litellm-single-instance-closeout-20261107.md) | 待实际许可、Provider、CNY 及目标环境条件 |
| L02 | 单模型人民币价格、原生更新/费用日志，含 L03 | 已接合并价格表单、精确单位、同模型 PATCH/回读及当前费用只读查询/页面；适用费项尚未全验、人民币来源待验；[配置](litellm-mig06-development-20261031.md)、[原生费用](litellm-mig06-native-cost-development-20261031.md)、[费用展示](litellm-mig06-effective-cost-development-20261031.md)、[费项补验](litellm-mig06-fee-branches-development-20261031.md) | 固定原生配置及 token/纯按秒/阈值/多模态合成费用和同模型连续执行检查通过；单进程范围，完整费用链待验 | 真实 CNY 待验 |
| L03 | 并入 L02，取消独立价格冻结与旧价专项 | 不独立交付 | 随 L02 | 随 L02 |
| L04 | 模型/供应商凭据配置管理 | 已接凭据直接保存/覆盖、当前模型业务名称关联及旧公开写入口关闭；已接当前原生模型/价格配置、基础检查及配置资格查询，Provider 显式启用和模型启用已接；恢复及更新按 L16 继续核对；[MIG-05](litellm-mig05-development-20261031.md)、[MIG-06](litellm-mig06-development-20261031.md) | 直接凭据/业务关联及原生配置公共 HTTP 检查通过；[本批](litellm-mig12-native-session-chain-development-20261101.md)实际 Provider 启用和桌面正向推理通过，完整变更/故障仍待验 | 按部署核对 |
| L05 | 保留组织/预算主体映射实现，补实际发现缺口 | 已有 Organization/Tag/Budget/User/Team 映射和周期初始化用于本轮实际链，无新增生产实现 | [三级预算矩阵](litellm-mig09-budget-matrix-development-20261101.md)核对独立 Budget、三级可信 Tags、双客户端原 Key 及新旧费用归属；完整 EB/跨月/多实例仍待验；前批[任务时钟月界](litellm-mig09-budget-cycle-development-20261102.md)后，最新[整体服务日历](litellm-mig09-calendar-development-20261102.md)补验 Java 新周期查询/页面调额及实际迟到 writer；自然月、自动调度及多实例仍待验 | 待验 |
| L06 | 原生预算生效与异常验收，不新建预算系统 | 已复用 SUCCEEDED 完成回执已知、原发送结束且回读匹配的写入；未知核对和并发保护保留，迟到的已完成操作核对不再观察新额度；预算缓存展示已移除 | 前批同次实际预算下调原生 422 零上游、再上调后桌面新请求恢复通过，三次调额均 SUCCEEDED，Budget/周期/消费保持；原三轮失败保留。未知不重发、连续操作及旧核对的前批 PG/API 夹具见[原记录](litellm-mig09-budget-completion-development-20261101.md)；最新[预算恢复联验](litellm-mig09-budget-recovery-development-20261102.md)修复纯业务 ID 与对象类型的回执绑定，第三轮实际原生提交后回读/ACK 故障、Java 重建、页面明确核对和并发通过；丢 ACK 仍 UNKNOWN；[后续三级矩阵](litellm-mig09-budget-matrix-development-20261101.md)补验独立层级、正消费下 LIMIT 0/REMOVE 和恢复通过；最新[原生崩溃增量](litellm-mig09-native-crash-development-20261104.md)第二轮提交前／提交后无回执的原生进程重启及页面核对同次通过，原 claim 保留且零重发；最新[双 worker 租约联验](litellm-mig09-worker-lease-development-20261104.md)第二轮自然接管、迟到提交及旧进程恢复同次通过，原 claim／未知保留且零重发；[跨 worker 真实迟到 ACK](litellm-mig09-late-ack-development-20261104.md)第二轮所选完成／旧线程退出／再次调额同次通过；原生多实例仍待验；前批[任务时钟月界](litellm-mig09-budget-cycle-development-20261102.md)后，最新[整体服务日历](litellm-mig09-calendar-development-20261102.md)补验 Java 新周期查询/页面调额及实际迟到 writer；自然月、自动调度及多实例仍待验 | 待验 |
| L07 | 原地更新现有 Key、失败人工重试；证实更新不足时停止相关开发并提交替换设计待用户确认 | 已接原地更新、D01 最新来源、逐 Key 写入归属、首次同步、管理员核对重试及部分/未知状态页面；普通编辑/导入调岗保持认证版本，准备并确认新 Team 成员；固定版用旧模型校验换 Team 时，在同一原操作内先阻断并清空原 Key 模型，明确成功后再提交完整目标，不改身份/期限；安全清理保留，无旧成员删除或替换链，见[运行时前批](litellm-mig04-transfer-membership-development-20261101.md)及[前批单 Native 双客户端](litellm-mig04-disjoint-team-development-20261101.md) | 2026-11-06 [双 Native 双有效 Key 纯撤权及零授权](litellm-multi-two-key-permissions-development-20261106.md)第 1 轮同次完整退出 0：两原 thread/两原 Key，撤 A 留 B 原生 403/保留 B 成功，零授权两个模型均原生认证 400，四拒绝在原缓存截止前且零上游；明确恢复双方原模型成功。登录/认证版本/各自原期限/原 Team/Tags/原成员/worker 保持，页面2/2配置匹配但完整网关UNVERIFIED。初版独立验收器错误及辅助观察缺口保留，v2只读复核同轮通过。仅测试/文档；本机所选闭合，更多故障/并发与正式仍待验。以下前批按各自日期和范围解释：2026-11-06 [双 Native 双 Key UNKNOWN](litellm-multi-transfer-unknown-development-20261106.md)第 3 轮同次完整退出 0：原生成功回执 503 保留未知，双侧原截止前 403 零上游；刷新 6548 毫秒零重写，最新来源不越过旧未知，先同原编号查回后另次明确操作只写剩余 Key，双方原 Key/thread/独立期限恢复。目录拒绝不创建 turn，明确选当前模型后旧原生权限 403；成员/Tags/原行及 worker 保持，前两轮失败保留。所选本机闭合，双 Key 纯撤权/零授权、更多 UNKNOWN/故障与正式未完成，完整网关仍 UNVERIFIED。以下前批各自独立范围：2026-11-06 [双 Native 双 Key 部分失败](litellm-multi-transfer-partial-development-20261106.md)第 1 轮同次完整退出 0：一把迁移成功、一把收窄后最终失败，两笔原截止前原生 403/400 零上游；页面刷新 6528 毫秒零重写，最新来源明确重试仅写失败 Key 一次，双方原 Key/thread/登录/认证版本/各自期限及 worker 保持并恢复，成员/完整 Tags/原拒绝行保留。只补测试，本机所选范围闭合；UNKNOWN、双 Key 纯撤权/零授权、更多故障与正式仍待验，完整网关状态仍 UNVERIFIED。以下前批各自独立范围：2026-11-06 [双 Native 双 Key 调岗](litellm-multi-transfer-development-20261106.md)第 6 轮同次完整退出 0，普通编辑及导入调回、两个实际客户端/两个原 thread、交换 worker 后四笔原缓存截止前原生 403 零上游及新模型成功，目标 Team/成员与两层/三层 Tags、登录/认证版本/各自原期限和 worker 保持；前五轮失败保留，双 Key 其他故障/部分/UNKNOWN及正式矩阵未验。以下前批各自独立范围：2026-11-06 [双 Native 零授权](litellm-multi-zero-grants-development-20261106.md)第 2 轮同次通过两个不同模型在原缓存到期前原生认证拒绝 400 零上游及原 Key/两 thread/原模型恢复，登录/期限/归属/worker 保持；首轮撤权前选模要求/夹具超时失败保留。以下独立单模型通过不拼接为一轮：2026-11-06 [双 Native 所选模型撤权](litellm-multi-permission-development-20261106.md)第 3 轮同次通过两个原缓存到期前的已发送请求原生 403 零上游及原 Key/两 thread/期限恢复；只读 TTL/同 worker 时钟独立复核通过。首轮观测遗漏失败、第 2 轮通过但缺 TTL 的范围保留；仅隔离本机范围，完整拓扑仍待验。以下历史范围保持：2026-11-01 第六轮两真实客户端目标 Team/旧 Key 模型不相交的调岗、新模型调用和旧模型原生 403 零上游通过，同次回归普通/导入调岗、原会话/Key/期限及完整 Tags 保持、部分失败最新授权人工重试、成功回执503后同原操作查回再明确应用最新授权、零授权和恢复；本轮预算整组同次通过新/旧路径记账、调岗期间延后费用保持原归属、新预算拒绝零上游及明确上调后的新请求恢复，见[预算完成记录](litellm-mig09-budget-completion-development-20261101.md)；原失败记录保留；历史查询权限、跨月迟到、完整超时/重启/多实例、安全整链待验；2026-11-02 收窄后最终失败及最新来源人工恢复选定同次通过，见[本批](litellm-mig04-restricted-transfer-development-20261102.md)；一轮首回复超时原因未明，模拟许可不代表正式条件 | 待验 |
| L08 | Hook 用户/会话/Key 归属＋原生权限预算；取消登记/签名/任务限额 | 已接 Java 检查、新 Hook factory 及开发镜像；Main 普通入口已实际接通，其他入口和正式部署待验；旧内部依赖按 MIG-11 退出；[MIG-02 记录](litellm-mig02-development-20261031.md) | Java HTTP/PG/Redis/mTLS 与固定版 Router 组件检查保留原范围；[本批](litellm-mig12-native-session-chain-development-20261101.md)实际原生认证/授权/预算主体和会话 Hook 的桌面正向同次场景通过；[会话失效批次](litellm-mig12-session-faults-development-20261101.md)第五轮实际两种到期顺序、Hook 不可用及注销失败清理同次通过，完整拒绝/故障矩阵待验 | 待验 |
| L09 | 登录后即时交付、默认 24 小时及同一时长分别计时、会话多模型跨对话 Key | 已实现登录/私有交付及实际 Main TaskService、助手、V2 日志和旧闭合线程迁入；部署尚未协调切换；[MIG-01](litellm-mig01-development-20261031.md)、[MIG-03](litellm-mig03-development-20261031.md) | 真实 Electron/Java 默认 24 小时、重启/配置不续期及原生服务未配置下关闭行为已验，见[会话入口记录](litellm-mig12-desktop-session-entry-development-20261101.md)；当前 TaskService 与真实 app-server 通过本地夹具模型发送/续聊；[本批原生会话整链](litellm-mig12-native-session-chain-development-20261101.md)实际 Java/LiteLLM/Hook/Renderer/固定 app-server 正向同次场景通过，一个原生 Key 配置时长 86400 秒；[会话失效批次](litellm-mig12-session-faults-development-20261101.md)补同 Key 跨对话及两种到期先后拒绝；[最新批次](litellm-mig04-disjoint-team-development-20261101.md)双客户端原 Key 双模型、普通/导入及不相交模型调岗、部分失败/未知成功回执的人工核对与最新授权处理及恢复的选定整组通过；[超过 300 秒及排队](litellm-mig12-long-queue-development-20261103.md)选定实际同次通过；[Goal/steer 及压缩](litellm-mig12-runtime-validation-development-20261103.md)第 6/2 轮分别整组同次通过，原失败独立保留；[认证诊断](litellm-native-auth-diagnostics-development-20261104.md)已补测试分类，5 类本地对照与受影响的最小桌面链分别通过，历史无 Key HTTP 400 的具体助手触发仍缺证；[原生命令审批/拒绝](litellm-mig12-command-tools-development-20261103.md)第二轮选定整组同次通过；[宿主终端读取](litellm-mig12-host-tools-development-20261103.md)归属修复后第 2 轮选定实际整组同次通过，前三轮失败保留；鼠标遮挡已有后续独立修复，见宿主工具记录；全部入口及完整故障矩阵未验 | 待验 |
| L10 | 退出/禁用撤销、单对话 Stop、app-server 中断和恢复 | 已接统一 `NativeCodexRunDriver`；Main 保留企业边界、共享 Key 与私有连接，Stop 固定原连接 generation 及 thread/turn 并观察可信终态，见[统一执行](native-execution-unification-plan-20261104.md) | 2026-11-05 本机统一执行验收完成：最终 [Stop 第 4 轮](litellm-native-stop-isolation-development-20261104.md)双流、仅目标中断、后台完成、两线程续聊及刷新/Main 冷重启同次通过；安全撤销第 4 轮同次通过单会话注销、同账号禁用/重置、重新启用不恢复旧会话、受限恢复码无 Key 与改密后新登录聊天，独立账号保持。原 Key/期限和旧表零写按各组核对。原失败及旧待确认提案保留历史范围，不再作为当前 Stop 阻碍 | 正式部署及完整适用故障矩阵仍待验 |
| L11 | Git 一次性生成与提交，沿用当前会话接入 | 旧持久 Git 工作流及历史/回填接口已退出；临时线程、30 秒总时限、取消和收尾已接，并迁入统一 `NativeCodexRunDriver`，见[统一执行](native-execution-unification-plan-20261104.md)与[一次性实施记录](git-one-shot-workflow-development-20261103.md) | 当前统一实现的 Git 正向、五类故障及取消竞态三个实际组分别完整通过；原共享 Key/期限、冷重启零重发和旧表零写按各组核对。2026-11-05 最终默认完整 Desktop 测试 3697 通过、3 项原有跳过，后续合约 47/10/35 项通过。2026-11-03 原失败及 2026-11-04 统一前 3825/3 单元批次均保持原日期/范围，不拼接为本轮结果 | 许可/CNY/完整预算待验 |
| L12/L13 | 诊断命令/专用 Key/套件 | 延期，保留组件和清理 | 不列本期专项 | 不列本期前置 |
| L14/L15 | 原生基础检查、资格、启用/default 及并发生效 | 已接当前检查、资格查询/页面及变化失效；当前配置权限路由及同步消费已接；当前显式启用后端、资格生产端、D01/default/停用和所选恢复复用接线及启用页面已交付；员工 Desktop V2 目录/选择/启动及登录路由已接当前保存命令和确切 route，保留历史读取；[目录记录](litellm-mig07-desktop-catalog-development-20261101.md)；[启用页面](litellm-mig07-current-enable-ui-development-20261101.md)、[启用后端](litellm-mig07-current-enable-development-20261101.md)、[权限路由](litellm-mig07-current-routes-development-20261101.md)、[当前资格](litellm-mig07-current-qualification-development-20261031.md)、[基础记录](litellm-mig07-health-foundation-development-20261031.md)、[检查命令记录](litellm-mig07-check-command-development-20261031.md) | 定向 Java/PG、前端既有检查及前批镜像/浏览器原生合成探测分批验证，查询/重放零补发；启用页面及所选回归 14 项通过，原生启用响应为夹具，目录组件及固定 app-server 的本地模型复验见目录记录；[本批](litellm-mig12-native-session-chain-development-20261101.md)补齐实际 Provider 启用页面/接口及原生 Chat 转换，正向同次桌面场景通过；最新 [L15 实际并发组](litellm-l15-default-concurrency-development-20261104.md)第 3 轮同次通过默认竞争/真实页面/停用清默认/并发显式启用/授权过滤及三笔实际聊天，原 Key 与各自原期限保持，前两轮失败保留；完整启停/故障矩阵仍未全验 | 按部署核对 |
| L16 | 停用、凭据更新和明确恢复；复杂历史回退延期 | Provider DRAFT/DISABLED 明确启用、凭据直接覆盖及所选模型恢复已接；复用现有权限同步，业务停用与原生效果分别核对，见[更新/恢复联验](litellm-l16-provider-recovery-development-20261104.md) | 第 4 轮选定本机整组同次通过：新凭据实际采用、成功写入但回执丢失仍待确认、原 Key 同步后拒绝、沿用凭据只恢复所选模型、旧启用重放无效；前三轮原失败保留，完整故障矩阵未全验 | 按部署核对；正式/多实例未验 |
| L17 | 先停用，管理员手动删模型；自动退役取消 | 手动删除后端、确认页面及历史只读已接；最新[实际竞态/未知增量](litellm-mig08-deletion-concurrency-development-20261104.md)复用当前实现，无生产改动 | 第 2 轮独立模型组选定实际通过，覆盖竞争写入、实际删除后丢回执、原查询/重放零再删及保留绑定；第 1 轮模型/凭据整组失败保留；正式及多实例未验 | 按部署核对 |
| L18 | 当前模型绑定保护，解除后手动删凭据 | 后端/页面已接；最新[受控入口缺口](litellm-mig08-deletion-concurrency-development-20261104.md)：DELETE 仅放行旧 c数字 名称，当前 managed 被拒绝；按用户要求暂停相关修复待确认 | 最新实际第 1 轮凭据入口 404、业务 UNKNOWN，整组失败；固定镜像入口对照确认未进入下游。前批普通删除通过保留原入口/镜像范围；当前凭据竞态完整组、未知回执及后来保存未完成，正式未验 | 当前缺口待修复后核对 |
| L19 | 上述管理页面和状态来源闭环，不重建业务逻辑 | 删除页及 Provider 明确启用页已接通，见[原生会话整链](litellm-mig12-native-session-chain-development-20261101.md)；其他页面按对应实施包记录，不据此认定完整新链完成 | 删除页及本批 Provider 启用真实 API/页面通过，完整新链及正式验收待执行 | 按部署核对 |
| L20 | 当前预算、零/REMOVE、Tag 日期统计、受权历史用量 | 已补零值合同/读写/表单及 V048；部门单 Tag 日期与缓存 token 参考已接，无可靠历史权限来源返回不支持，见[部门增量](litellm-mig09-department-usage-development-20261101.md)；调额已按确认条件完成并释放占用，预算缓存说明已移除，见[前批记录](litellm-mig09-budget-completion-development-20261101.md) | 查询、权限及固定镜像分页分轮核对；前批实际预算下调、连续明确上调及新请求恢复通过，原消费/周期保持；企业/部门/员工连续调额、未知不重发及旧核对隔离由 PG＋原生 API 夹具验证；[后续三级矩阵](litellm-mig09-budget-matrix-development-20261101.md)补验正消费下实际零值及部门/员工 REMOVE；最新[预算恢复联验](litellm-mig09-budget-recovery-development-20261102.md)补验实际原生 ACK/回读故障、Java 重建、页面核对及同版本并发，丢 ACK 保持未知；最新[原生崩溃增量](litellm-mig09-native-crash-development-20261104.md)第二轮两阶段组同次通过，重启及新一轮页面核对保留 UNKNOWN／原 claim 且不重发；最新[双 worker 租约联验](litellm-mig09-worker-lease-development-20261104.md)第二轮选定接管及旧进程恢复通过；[跨 worker 真实迟到 ACK](litellm-mig09-late-ack-development-20261104.md)第二轮所选整组通过；完整受权历史及原生多实例仍待验；前批[任务时钟月界](litellm-mig09-budget-cycle-development-20261102.md)后，最新[整体服务日历](litellm-mig09-calendar-development-20261102.md)补验 Java 新周期查询/页面调额及实际迟到 writer；自然月、自动调度及多实例仍待验 | CNY/预算待验 |
| L21 | 原生基础统计＋常用图表＋必要人民币适配 | 企业派生指标/趋势及部门单 Tag 日期表已接；企业缓存 token、模型名/模型组/Provider 分组、排行及日明细见[统计增量](litellm-mig09-statistics-groups-development-20261101.md)；部署分组已复用独立日志，覆盖业务分页前匹配结果，见[日志部署增量](litellm-mig09-log-deployments-development-20261101.md)；企业管理员人员日志参考已复用同一入口，见[人员增量](litellm-mig09-person-logs-development-20261102.md)，部门受权日志子集及当前可查看员工页面已接，见[受权历史增量](litellm-mig09-scoped-history-development-20261102.md)；移出员工独立页面已接，见[入口增量](litellm-mig09-history-entry-development-20261102.md)，选定本机分轮验证通过；完整人员聚合及全部历史仍开放；2026-11-02 金额兼容与统一显示已接通，选定本机同次结果见[金额兼容增量](litellm-mig09-amount-compatibility-development-20261102.md) | 单元、PG、页面/HTTP 与固定原生镜像按增量分轮记录，详见各批；[实际 writer 联验](litellm-mig09-log-writer-development-20261102.md)另轮同次核对真实 Desktop 推理产生的记录至 Java/人员页面，未插入日志；日志分组不与日聚合混算，选定路径不证明完整 writer 分支、完整性、CNY 或组织聚合上海日界 ；2026-11-06 [日志上海边界](litellm-log-shanghai-boundary-development-20261106.md)独立同次通过毫秒边界、跨日迟到及双层分页，合成日志、不含 writer 或完整人员/组织日聚合 | CNY/实际部署待验 |
| L22 | 独立原生日志＋原生 CSV；A09 延期 | 已接独立日志、历史归属筛选和业务分页，部门管理员受权直属部门日志子集见[历史增量](litellm-mig09-scoped-history-development-20261102.md)；见[日志增量](litellm-mig10-native-logs-development-20261101.md)；企业原生 CSV V2 下载及旧创建退出见[前批 CSV](litellm-mig10-native-csv-development-20261101.md)，旧文件读取/清理保留 | 定向 Java/PG、前端和固定原生/浏览器按增量分轮核对；另见[实际 writer 选定正向联验](litellm-mig09-log-writer-development-20261102.md)，未覆盖全部分支；完整性、CNY 或正式许可及整包验收未完成 ；2026-11-06 [日志上海边界](litellm-log-shanghai-boundary-development-20261106.md)独立同次通过毫秒边界、跨日迟到及双层分页，合成日志、不含 writer 或完整人员/组织日聚合 | 正式许可/真实来源待验 |
| L23 | 本期集成验收与交付，含 S05 | 尚未完成 | 尚未完成 | 尚未完成 |
| S01 | 原生基础检查/资格与费用状态解耦 | 原生检查、当前配置资格查询/页面、显式启用后端/页面及权限资格生产端已接，均不依赖费用到达；员工 Desktop V2 目录/选择/启动及登录路由已接当前保存命令和确切 route，保留历史读取；[目录记录](litellm-mig07-desktop-catalog-development-20261101.md) | 本地启用和资格消费定向验证、启用页面所选响应夹具回归通过；原生合成检查按前批范围解释，[本批](litellm-mig12-native-session-chain-development-20261101.md)实际 Provider 启用及桌面正向同次场景通过；完整变更/故障矩阵待验 | 随 L14/L15 |
| S02 | 检查计划/报告复用整项延期 | 不继续开发/产品化 | 不列本期专项 | 不列本期前置 |
| S03 | 凭据直接保存，取消专用预登记/同值恢复，允许覆盖 | 已接直接保存/现状查询、当前模型业务关联及页面，旧公开写入口 410；凭据旧新写编排及 Spring HMAC 依赖已裁除，见[退出增量](litellm-mig11-credential-write-retirement-development-20261102.md)；其他旧配置消费者仍待退出；[MIG-05](litellm-mig05-development-20261031.md) | 直接凭据、业务关联及原生配置保存的适用整合/边界检查通过；基础检查/启用等完整闭环待验 | 原生审计/部署待核实 |
| S04 | 原生 CSV，无额外列；旧文件按原期限退出 | 原生按日/按日模型下载与 V1 POST 410 已接；旧 GET/原权限/原有效期/SHA 及清理保留，见[本批记录](litellm-mig10-native-csv-development-20261101.md) | 本机增量已核对；部署存量排空及正式验收未执行 | 真实企业来源待验 |
| S05 | 简化改造验收，纳入 L23 | 不是独立平台 | 尚未完成 | 按 L23 分阶段 |

## 4 可执行实施包

下列实施包是 L/S 的执行拆分，不新增业务能力。实际已做及剩余以第 3 节和有日期的开发记录为准，各包尚未整体完成；完成时更新所属阶段及代码/原始结果链接。具体移除条件由[退出方案](litellm-legacy-exit-plan-20261030.md)维护。

| 实施包/归属 | 前置 | 具体改动与交付物 | 完成检查 |
| --- | --- | --- | --- |
| MIG-01 会话合同，L08–L10 | 现有登录/Key 原语 | 复用 EnterpriseSessions、DesktopAuthController、NativeV1Contracts、交付存储；正常 Desktop 默认 24 小时，同一配置时长传原生 duration，各自保存期限；接登录立即创建/交付与 Main 私有接收；必要关联/增量 schema、显式 DTO 版本，不增加绝对到期补丁 | 并发/丢响应不重复有效 Key，同一时长分别计时、原生实际期限回读、配置不改既有期限、无续期、受限会话无资格、秘密不进 Renderer |
| MIG-02 新 Hook，L08 | MIG-01 关联可查 | Java 新账户/会话/归属检查与可信服务入口；替换 native-policy 的登记等待、证明及最终计次路径，保留原生鉴权/权限/预算 | 无旧登记/证明/任务计数，失效/不可用拒绝零上游，越权模型由原生拒绝 |
| MIG-03 Main 与所有入口，L09–L11 | MIG-01/02 | TaskService/NativeExecution/认证助手/共享 schema 接会话 Key；普通聊天、续聊、Goal、steer、压缩、工具和 Git 统一；移除自动轮换/任务限额计时，保留 owner/恢复/中断 | 跨对话跨模型复用，长于旧 300 秒不换 Key，单对话 Stop 不影响其他对话，未知恢复零补发；[长执行及排队选定实际联验](litellm-mig12-long-queue-development-20261103.md)通过；[Goal/steer 及压缩](litellm-mig12-runtime-validation-development-20261103.md)第 6/2 轮分别整组同次通过，原失败独立保留，[原生命令审批/拒绝](litellm-mig12-command-tools-development-20261103.md)第二轮选定整组同次通过；[宿主终端读取](litellm-mig12-host-tools-development-20261103.md)归属修复后第 2 轮选定实际整组同次通过，前三轮失败保留；鼠标遮挡已有后续独立修复，见宿主工具记录；[手动 MCP](litellm-mig12-mcp-tools-development-20261104.md)第 3 轮选定实际 13 检查点同次通过配置/回显/受控错误、刷新/冷重启零重放及不可用时原/新普通聊天，前两轮配置失败原因未完全解释、生产零改动；完整入口及故障仍待验 |
| MIG-04 授权同步及撤销，L07/L10 | MIG-01/02 | 普通编辑/导入调岗不递增 auth_version，保留数据/组织版本及独立安全规则；复用 D01/现有会话 Key 服务更新全部相关有效会话；核对新 Team 成员关系，Key 迁移或安全清理确认后才按需清理旧成员；失败人工核对重试，安全撤销清理独立保留；证实原地更新不足时停止并提交替换设计待确认 | 调岗后会话、Key 身份/秘密/各自原期限不变，新 Team/完整 Tags 及预算生效；移除旧成员不误删原 Key；保留模型可用/撤销模型拒绝/零授权拒绝且登录保持；失败/未知/部分成功不强退、不提前删成员，旧重试不覆盖新授权；退出/禁用/重置安全清理回归；不以替换链作为默认交付物 |
| MIG-05 凭据直接保存，S03/L04 | 原生凭据 API 核实 | 改 NativeProviderCredentialService/Controller、前端；移除专用 HMAC/登记/恢复，模型关联转原生凭据 ID；存量只读核对 | 允许覆盖，未知不重放/不凭对象存在认成功，秘密不泄漏，旧入口不再创建意图 |
| MIG-06 价格与配置，L02/L03/L04 | MIG-05 必要关联 | 合并新增/编辑价格表单，扩适用字段/精确单位，接原生更新；解除价格版本/deployment 强制绑定 | 单模型往返、空/零/继承/未修改/清空、适用费项读回；历史费用不重算 |
| MIG-07 基础检查与管理闭环，S01/L14–L16/L19 | MIG-05/06 | 定向 /health 替代专用报告硬依赖；接启用/default、并发切换、停用/所选恢复；[本批](litellm-mig12-native-session-chain-development-20261101.md)补 Provider 显式启用和原生 Chat 转换配置；最新 [L15 选定实际组](litellm-l15-default-concurrency-development-20261104.md)补默认/启用并发和默认不授予权限的同次证据，未改业务实现；延期入口按范围收敛 | 当前配置检查，旧缓存不能通过，费用晚到不单独阻断，无新诊断 Key/套件前置 |
| MIG-08 手动删除，L17/L18/L19 | MIG-05 关联及 MIG-07 停用 | 后端/页面已接；最新[实际竞态增量](litellm-mig08-deletion-concurrency-development-20261104.md)发现受控入口拒绝 managed 凭据 DELETE，相关最小修复待用户确认；前批页面结论按原范围保留 | 独立模型竞态/丢回执实际组通过；模型/凭据整组失败、凭据后续暂停，不能标整包完成；正式未验 |
| MIG-09 预算与基础统计，L05/L06/L20/L21 | 既有主体/查询，可独立推进 | 已按[T01 金额合同](litellm-a04-t01-contract-checklist.md#native-statistics-amount)实现只读十进制解析及统一展示，选定实际复验见[金额兼容增量](litellm-mig09-amount-compatibility-development-20261102.md)；预算零值全链、Tag 日期统计、可靠历史权限（直属部门日志子集已接，见[受权历史增量](litellm-mig09-scoped-history-development-20261102.md)，完整人员聚合仍待完成，移出员工独立页面已接、选定本机分轮验证通过）、缓存 token/派生指标/分组和图表；来源不足显式缺失；按[调额完成条件](litellm-enterprise-budget-design.md#31-调额操作完成)复用 SUCCEEDED，释放已确认操作占用，保留未知核对及版本保护；页面成功仅提示“额度已更新”，本期不展示调额缓存说明 | [原生进程崩溃两阶段](litellm-mig09-native-crash-development-20261104.md)第二轮选定本机通过，[双 Java worker 租约](litellm-mig09-worker-lease-development-20261104.md)第二轮接管及旧进程恢复选定通过，[真实迟到 ACK](litellm-mig09-late-ack-development-20261104.md)第二轮选定完成／旧线程退出／再次调额同次通过；原生多实例仍待验；EB/MF 其余适用项；缓存未知不阻断已确认后的连续调额，调低拒绝及调高恢复，未知仍核对且不重发，旧核对不覆盖新操作；周期不重置、统计不冒充余额、图表表格同口径、权限及日界 |
| MIG-10 日志与原生导出，L22/S04 | 现有日志/组织映射，可独立推进 | 日志独立入口脱离 A09/登记；原生 CSV V2、前端下载、停止 V1 新建文件，保留旧文件原期只读；实际 writer 后原生/Java/浏览器两种 CSV 选定同次核对已通过，见[本批](litellm-mig10-writer-csv-development-20261102.md) | 受权筛选/分页/脱敏，无补列、无 Key、容量/安全、失败重导、旧文件退出 |
| MIG-11 协调切换和旧依赖退出 | MIG-01–10 中对应新路径通过 | 已交付可选企业后端原生 profile/Compose [接线](litellm-mig11-native-deployment-wiring-development-20261103.md)及[隔离实际启动验证](litellm-mig11-native-deployment-start-development-20261103.md)，第三轮同次核对启动、凭据及物理 mTLS/未知会话拒绝，未切换共享部署，正常会话及正式新链仍待验；[已授权网关身份接线](litellm-mig11-profile-wiring-development-20261104.md)的配置验证和打包通过，最新第 4 轮正常聊天/注销、原 Key 清理和资源保持同次通过，前三轮原阻碍/失败保留；已在现有认证边界关闭公开旧员工任务/Key/候选与请求准入写入口，保留查询/清理，见[入口退出增量](litellm-mig11-execution-entry-retirement-development-20261101.md)；延期诊断 7 个新执行入口和旧诊断工作者已收口，见[诊断退出增量](litellm-mig11-diagnostic-retirement-development-20261101.md)；历史报告激活/回退及三个旧工作者未发送任务已收口，见[旧消费者增量](litellm-mig11-legacy-consumers-development-20261101.md)；Main 不可达旧创建/领取/发送/轮换编排已裁除，保留历史查询、Stop 与清理，见[桌面退出增量](litellm-mig11-desktop-legacy-retirement-development-20261101.md)；普通管理员登录自动旧诊断登记已退出，见[会话入口增量](litellm-mig12-desktop-session-entry-development-20261101.md)；[凭据旧写编排](litellm-mig11-credential-write-retirement-development-20261102.md)及专用 HMAC 注入已裁除，历史查询/UNKNOWN/清理保留；[模型旧写生产者](litellm-mig11-model-write-retirement-development-20261102.md)已裁除，当前配置/控制及历史读取保留；[V2 旧请求写生产者](litellm-mig11-request-write-retirement-development-20261103.md)已裁除，原查询/UNKNOWN/取消/完成保留；[V1 旧 hold/confirm/claim 生产者](litellm-mig11-hold-write-retirement-development-20261103.md)已裁除，原查询/期限/UNKNOWN/安全收尾保持；[旧任务/代际写与额外限额初始化](litellm-mig11-task-write-retirement-development-20261103.md)已裁除，原归属/回执/期限及历史 guard 保留；[旧 turn 激活/候选接纳写](litellm-mig11-activation-write-retirement-development-20261103.md)已裁除，原授权/期限/安全收尾保持；[旧凭据续期准备/候选 Key 写](litellm-mig11-replacement-write-retirement-development-20261103.md)已裁除，原回执/UNKNOWN/必要清理保持；[原任务 Key 与租约旧写](litellm-mig11-execution-key-write-retirement-development-20261103.md)已裁除，原回执/UNKNOWN/租约期限/安全清理及共用诊断格式保持；[旧逐请求来源回调](litellm-mig11-admission-scope-retirement-development-20261103.md)已关闭，旧候选来源构造退出，原已发送期限读取保持；[旧准入准备](litellm-mig11-admission-preparation-retirement-development-20261103.md)及专用结果类型已退出，原已发送范围核对保持；其他旧组件、部署配置和 SQL 依赖尚未全部退出 | 本机按增量验证；协调部署、实际存量及完整切换待验。无旧生产调用方或自动回退；历史、诊断组件和必要清理保留；共享能力未误删 |
| MIG-12 集成与交付，L23/S05 | 各实施包相应开发完成 | 已补[真实企业会话入口](litellm-mig12-desktop-session-entry-development-20261101.md)，验证默认时长及原期限，并移除普通管理员登录的自动旧诊断登记；[本批](litellm-mig12-native-session-chain-development-20261101.md)补齐 Provider 启用和原生 Chat 转换，第八轮实际 Java/LiteLLM/Hook/Electron/固定 app-server 正向同次场景通过；[会话失效批次](litellm-mig12-session-faults-development-20261101.md)第五轮同次补齐选定到期/Hook 故障及页面注销失败清理；[当前会话 Git](litellm-mig12-git-session-development-20261103.md)第三轮 1 项实际整组选定入口/原查询/刷新/Main 重启通过，原 Key 与期限保持，前两轮失败保留；[Git 取消/未知](litellm-mig12-git-faults-development-20261103.md)第 2 轮补齐选定部分流式取消及实际 app-server 中断、原查询/刷新/冷重启零重发；[Git 一次性工作流](git-one-shot-workflow-development-20261103.md)已按授权替换旧查询，正向、故障和取消竞态各有实际通过记录；旧查询失败仅保留为历史；[Goal/steer 及压缩](litellm-mig12-runtime-validation-development-20261103.md)第 6/2 轮分别整组同次通过，原失败独立保留；[认证诊断](litellm-native-auth-diagnostics-development-20261104.md)已补测试分类，5 类本地对照与受影响的最小桌面链分别通过，历史无 Key HTTP 400 的具体助手触发仍缺证；[长执行及排队](litellm-mig12-long-queue-development-20261103.md)第 1 轮补齐选定实际同次场景；[原生命令审批/拒绝](litellm-mig12-command-tools-development-20261103.md)第二轮选定整组同次通过；[宿主终端读取](litellm-mig12-host-tools-development-20261103.md)归属修复后第 2 轮选定实际整组同次通过，前三轮失败保留；鼠标遮挡已有后续独立修复，见宿主工具记录；[手动 MCP](litellm-mig12-mcp-tools-development-20261104.md)第 3 轮选定实际 13 检查点同次通过配置/回显/受控错误、刷新/冷重启零重放及不可用时原/新普通聊天，前两轮配置失败原因未完全解释、生产零改动；完整新链、更多故障和正式验收继续开放，分别归档三阶段结论 | 第 5 节矩阵满足对应阶段，不以文档/模拟/旧方案替代新链通过 |

2026-11-02 MIG-10 实际 writer CSV 增量：复用现有正向 Desktop/app-server 场景，只增实际日聚合的私有入口、Java 和浏览器文件核对，无合成日表插入，无新 API/表/任务。测试类型/lint通过，前两轮失败保留，第三轮 1 项实际 writer/CSV/Java/浏览器两种下载同次通过；原生日标签、金额和完整性仍保持未核验，正式未验，见[本批三阶段记录](litellm-mig10-writer-csv-development-20261102.md)。

MIG-01/02/03 必须协调发布，不能仅跳过旧门禁留下后续依赖。MIG-05/06/07 先解除凭据/价格/报告耦合再收口页面；删除待当前绑定可可靠判断。MIG-09/10 可先独立开发，最终按实际影响联验。没有本期 L12/L13/S02/A09 产品化或自动退役实施包。

2026-11-02 MIG-09 独立历史日志入口（当前实现增量）：正常 Web 企业/部门管理员菜单及 `/admin/native-logs` 已接，按原 GET 的业务筛选手动查询，不要求员工当前人员详情可见。详情 404 提供固定员工编号跳转；取消固定筛选、编辑日期/员工、身份变化、迟到响应、失败及失权沿既有清值边界处理。无新增后端 API、表、任务或模型客户端；开发已交付，选定本机分轮验证通过，正式未验，见[三阶段记录](litellm-mig09-history-entry-development-20261102.md)。完整人员聚合、历史目录/姓名搜索及全部历史仍开放。

2026-11-02 MIG-09 受权直属部门历史日志（前批实现范围）：Java 复用现有范围服务、不可替换 Team/Tag 映射和独立日志 V1，在全部匹配筛选、部署分组及分页前校验日志原归属；查询前后复核实际 Web 会话、当前授权及映射，不新增 API/表/历史账本/任务。人员详情可查当前可查看员工的受权历史子集，当前主部门和祖先 Tag 均不独立授权。**开发已交付选定范围；本机 17 项单元、25 项 PG、应用/测试类型及 lint/生产构建通过，第三轮 5 项浏览器回归、第四轮实际 app-server writer → 原生 API → Java → 部门管理员人员页面分别同次通过；正式未验。** 前两轮失败保留；第二轮 HTTP 200/22 条仍被页面角色检查丢弃，修正日志组件并重建后复验。第三轮为明确合成日志/映射，第四轮为实际 writer 与合成上游/价格和模拟许可，二者不拼成完整历史验收。全部分轮结果见[三阶段记录](litellm-mig09-scoped-history-development-20261102.md)。移出员工的页面入口、完整人员聚合及全部真实历史仍开放。

2026-11-02 MIG-09 金额兼容与统一展示（前批范围）：按[T01 只读金额合同](litellm-a04-t01-contract-checklist.md#native-statistics-amount)复用现有原生十进制解析器，组织/部门/日志金额保留原值与有界校验；前端统一最多 8 位 HALF_UP、小额非零与原值提示，修正固定 18 位校验、排序、合计及均值。**开发已交付；本机 37 项单元、22 项 PG、33 项前端及类型/lint/构建通过，当前同一构建的实际 app-server/writer → 原生 API → Java → 页面 1 项同次通过；正式未验。** 详见[金额兼容增量](litellm-mig09-amount-compatibility-development-20261102.md)。前八轮失败保留；未新增 API/表/任务或统计落库，预算写入、原生 CSV、Key 原期限和权限保护保持。真实 CNY、完整 writer、上海日聚合及多实例继续开放。

2026-11-02 MIG-09 每日 writer 与私有统计入口（前批实际范围）：发现原生 CLI 测试未经过 ProcessIngress；实际生产入口缺 3 个统计/CSV GET，已在原管理认证边界补接，旧镜像回归失败、新镜像入口 35 项通过。浏览器八轮均失败；第八轮实际 3 请求及三类日表、组织/Tag API 200 通过后，Java 统计因原生浮点金额超过 18 位小数返回 UNKNOWN。原批金额停点已由后续设计确认解除，兼容读取和统一展示由后续[金额兼容增量](litellm-mig09-amount-compatibility-development-20261102.md)交付并完成选定本机同次验证；本批部门 Java 读取 OBSERVED，日志/页面及 CSV 全链未验。详见[三阶段记录](litellm-mig09-day-boundary-development-20261102.md)，不改前批受控跨月结论或升级日界/CNY。

2026-11-02 MIG-09 整体服务日历受控跨月（前批范围）：只增独占容器日历及测试 Main Date.now 注入，原生产周期/认证/Key 到期规则不改。第三轮实际 Desktop/app-server、原生 writer/注册重置任务、Java 当前周期及管理表单同次通过：消费清零/1mo 推进、在途迟到费用保留原归属并进入当前计数、重复重置不抹掉新费用、新周期明确调额已知 ACK/发送结束/回读匹配后 SUCCEEDED，原 Key/期限保持；测试未写消费。前两轮启动/绝对冻结失败、准备及静态失败独立保留。不是自然月等待、完整端侧日历、自动调度、原生共享 Redis/多实例或正式许可/CNY，见[三阶段记录](litellm-mig09-calendar-development-20261102.md)。

2026-11-02 MIG-09 原生任务受控月界（前批范围）：仅增隔离测试模式，锁定固定镜像原有任务源码，调用已注册任务及既有 DB/进程内缓存/可选租约；不改生产时钟、额度或 Key。第一轮仅覆盖 now 的测试时钟使员工阶段未重置而失败；修正 utcnow 与日期类型判断后，第二轮实际 Desktop/app-server 同次通过月界前不清零、原生重置关联计数并推进 1mo、原响应迟到费用进入当前计数、重复任务不抹掉新费用，原 Key/期限及历史日志保持。收口时将双向文件标记改为原子替换后，第三轮同一选定场景同次复验通过。测试静态检查通过，复用 564 个构建；三轮失败/结果及资源清理分别保留。只控制重置任务时钟，不等于自然月等待、Java 当前周期切换、完整 EB/CNY、定时/多实例或正式验收，见[三阶段记录](litellm-mig09-budget-cycle-development-20261102.md)。

2026-11-02 MIG-09 预算恢复联验（前批范围）：实际表单暴露纯业务 ID 与复合目标的合同错绑，现已保留原 ID 并投影已有对象类型；旧缺类型回执只读查询原操作后绑定，不改历史或重发。37 项单元、77 项 PG 集成、26 项前端预算单元及适用静态/构建检查通过。第三轮同次 8 项页面响应夹具及 1 项实际 Java/固定 LiteLLM/管理浏览器场景分别通过；已知 ACK 的回读故障在 Java 重建后经页面核对完成，缓存未知可继续明确调额；实际写成但丢 ACK 仍 UNKNOWN、原编号核对零重发；同版本并发一受理一冲突且只写一次。前两轮失败及准备/检查失败分别保留。正式验收未执行，原 ACK 缺失的完成、跨月、原生崩溃/在途租约、完整历史及多实例仍开放，见[三阶段记录](litellm-mig09-budget-recovery-development-20261102.md)。

2026-11-02 MIG-09 实际 writer 联验（前批范围）：只增现有实际 Desktop 测试的独立只读核对模式，测试 lint/类型通过；第一轮同次正向场景通过，1 条实际 writer 日志的企业/员工/部署/模型组/部门 Tags、10/5/15 token、原始金额及开始时间与 Java 和人员页面一致，未插入日志。固定源码和复用构建摘要一致，原有 28 容器身份/状态保持且本轮无残留；合成上游/价格、模拟许可不等于真实 CNY、全部 writer 分支、午夜边界、完整历史权限、多实例或正式验收。详情见[三阶段记录](litellm-mig09-log-writer-development-20261102.md)。

2026-11-02 MIG-09 人员日志入口增量（前批范围）：企业管理员人员详情复用独立日志接口并固定员工，支持上海日期和历史部门等原有筛选，切换人员/日期/会话清值、失败隐藏、失权清除详情；部门管理员仍为 UNSUPPORTED 且不发企业级日志查询，无新增 API/表/任务。9 项前端单元、适用静态及生产构建通过。浏览器第一轮因测试编号无效而主动中断并清理本轮资源；第二轮 6 项中 4 通过、2 交互超时，实际固定原生/Java/页面同次通过 22 条合成日志及人员筛选；第三轮只补跑两项，一项通过；第四轮剩余项定位失败；第五轮该 1 项通过。全部失败及各轮源码保留，无生产修正后重跑或整组同次全通过结论，详见[三阶段记录](litellm-mig09-person-logs-development-20261102.md)。没有模型调用，不证明实际调岗、writer、CNY、完整历史、日界、多实例或正式许可。前批日志部署的缺失 JSON、文档/链接及最终封存已依据原件补齐，证据日期保持 20261101。MIG-09 整包和完整新链继续开放。

2026-11-01 MIG-09 日志部署增量（前批范围）：部署分组复用独立日志的原生 `model_id`，在完整受权筛选后、业务分页前汇总；页面排行、全组分页表和按开始时刻转换的上海日期明细已接，不与组织日聚合混算。最终 12 个 Java 单元、15 个 PG 集成、9 个前端单元及适用静态/生产构建通过。浏览器首轮实际原生场景因等值小数的字符串断言失败，故障/迟到响应夹具通过；只修断言后，第二轮实际原生/Java/页面同次 1 项通过，22 条合成日志在两页及两组之间核对一致，展开零额外查询。各轮独立保留，详见[三阶段记录](litellm-mig09-log-deployments-development-20261101.md)。没有模型调用，不证明真实 writer、完整性、CNY、组织日聚合上海日界或正式许可；可靠人员历史、完整预算故障/周期/多实例及整包仍开放，调额缓存说明仍延期。

2026-11-01 MIG-09 企业统计增量（前批范围）：同一次受权原生日聚合已接企业缓存 token、模型名/模型组/Provider 分组、精确排行和每日明细，无新接口/表/任务。12 个 Java 单元、15 个 PG 集成、12 个前端单元及适用静态/构建检查通过；固定镜像/Java/浏览器同次选定用例已通过，前轮启动参数、十进制表示和定位失败分别保留，最终证据计数修正及各轮结果见[三阶段记录](litellm-mig09-statistics-groups-development-20261101.md)。本机使用合成映射/日记录且无模型调用，不证明推理 writer、CNY、日界、完整性或正式许可。当批 deployment 可靠来源、人员历史、完整预算故障/周期/多实例及整包仍开放，后续部署接线见上段；调额缓存说明仍延期。

2026-11-01 MIG-09 三级预算矩阵增量（前批范围）：只扩展已有实际桌面测试，未修改运行时代码或新增缓存展示。第一轮新增恢复步骤错误等待模型目录变化提示而失败；修正测试后第二轮同次 1 项通过，20 次 SUCCEEDED、11 次原生 422 零上游、7 次恢复/REMOVE 后请求成功、12 笔正费用日志。企业、员工及三级部门独立限制、正消费下 LIMIT 0、部门/员工 REMOVE、新旧归属和原 Key/期限/消费/周期保持均核对；不能推广为零消费/零成本统一即时拒绝。两轮结果分别归档，模拟许可/合成上游价格/单进程不证明正式或多实例。跨月、真实未知写入/并发/重启、协调 Redis、受权历史及完整预算表单闭环仍开放，见[当批三阶段记录](litellm-mig09-budget-matrix-development-20261101.md)。

2026-11-01 MIG-09 调额完成增量（前批范围）：原生写入成功回执已确认、原发送结束且当前回读匹配原意图及预算/周期约束后，以既有 SUCCEEDED 完成并释放占用；保留权限、版本、去重及未知原结果核对，不重发。已完成操作的迟到核对不观察新额度，旧操作不能覆盖后来状态；无新增表/API/后台任务。页面成功仅“额度已更新”，移除调额缓存状态和说明，本期不另做弹窗/帮助/详情。后端第一轮 24 单元及 21 查询 IT 通过，调额 IT 一项新增金额小数位断言失败，修正后第二轮 33 调额 IT 通过；前端 25 单元、13 浏览器和生产构建通过，页面调额场景为明确响应夹具。另一次真实 Java/LiteLLM/Hook/两个 Electron/固定 app-server 同次选定预算整组通过：调岗及延后费用原归属、三次 SUCCEEDED、下调原生 422 零上游、上调后新请求恢复、Budget/周期/消费保持；兼容 cacheState 仍 UNKNOWN。模拟许可、合成上游/价格、单原生进程，只证明本轮本机范围；完整零值/周期、历史权限、实际未知写入/并发/重启、多实例及正式验收继续开放。详情及原始材料见[本轮三阶段记录](litellm-mig09-budget-completion-development-20261101.md)，原三轮失败不改写。

2026-11-02 MIG-04 Desktop 目录恢复增量：[MIG-04 Desktop 模型目录刷新](litellm-mig04-model-catalog-refresh-development-20261102.md)已按用户确认实现，手动刷新复用现有只读接口、失败清旧值并丢弃迟到响应，由用户明确重新选择。第 1 轮实际三客户端安全撤销及重置改密选定整组同次通过，包括改密后页面刷新目录和 app-server 推理；正式未执行。Desktop 全量第二轮 3757 通过、5 项 Git 超时、3 跳过，7 项定向复核（覆盖这 5 项）及剩余基线脚本另轮通过，不记为全量同次通过。前批三轮失败保持，首次目录读取故障的根因仍待定位。

前批 [MIG-04 安全撤销及重置改密](litellm-mig04-security-revocation-development-20261102.md)的测试接线和静态检查完成；当批实际三轮失败，第三轮在改密后目录为空处中断，本批独立修复及复验，不改写旧结果。

2026-11-02 MIG-04 授权页面刷新增量：已修复顶部重新读取及会话同步动作后授权表保留旧模型/版本的问题；同轮读取、迟到丢弃、失败/失权清旧结果，同步来源故障不阻断当前业务授权编辑，保留表单版本和明确核对回执错误。静态与构建通过，第 1 轮 7 项响应夹具通过，实际双客户端第 5 轮 1 项选定整组同次通过，前四轮失败保留、启动及调用未完成原因待核实，正式未验。未改原生写入和会话规则，见[本批记录](litellm-mig04-grant-refresh-development-20261102.md)。

2026-11-02 MIG-04 原 Key 收窄后最终迁移失败增量（前批范围）：已补仅最终写入返回受控 403 的故障夹具及双客户端验证，核对阻断但不强退、成员保留、旧结果不冒充最新授权与页面仅恢复剩余 Key；测试类型/lint及语法检查通过，本机第 1 轮 1 项双客户端同次通过，正式未验。未改生产同步/接口/表/任务；当时发现旁侧授权表不会随同步核对或顶部重新读取而刷新，该项后续由上述页面刷新增量推进，不计入前批通过范围，见[前批记录](litellm-mig04-restricted-transfer-development-20261102.md)。

2026-11-01 MIG-04 前批模型调岗增量（当批范围）：固定版换 Team 校验读取旧模型，现有原操作内先以原生更新阻断并清空旧模型，再原地提交完整目标；不更新期限或预算、不复制原生模型权限判断、不新增接口/表/工作者。第六轮两个真实 Electron/固定 app-server 同次通过不相交模型调岗、原会话/Key/期限保持、完整 Tags、旧模型原生 403 零上游及新模型实际调用，同时回归普通/导入调岗、部分失败人工重试、未知回执原结果查回和最新授权排序、零授权/恢复。原生策略 206 项及适用静态检查通过，全部六轮过程保留；第二轮首回复超时原因未明。当批未验的新路径实际预算及历史归属已在后续预算批次推进，其结果及当前剩余见第 3 节；完整超时/重启/多实例、安全与收窄成功后最终失败整链仍待验，正式未执行；见[开发、本机及正式阶段记录](litellm-mig04-disjoint-team-development-20261101.md)。

2026-11-01 MIG-04 未知结果前批（历史范围）：测试边界在生产原生写入已成功后遮蔽指定回执，Java 保留原意图；后来授权不越过未知写入，管理员先通过同一原进程/意图查回，旧成功只保留原批次身份，最新授权等待下一次明确操作。两个真实客户端同次完成该场景及普通/导入调岗、部分失败人工重试、零授权和恢复；一轮选定整组通过。该批仅扩展测试，生产同步代码保持；当批未验项保留在[历史记录](litellm-mig04-unknown-result-development-20261101.md)，当前实现及剩余以最新增量和第 3 节为准。

2026-11-01 MIG-04 单客户端历史批次（当批范围）：普通编辑及导入调岗保持 `auth_version`，数据/组织版本和 D01 继续触发原授权同步；原操作内精确读取原 Key，变更 Team 时准备并确认新成员关系，再执行原生 `/key/update` 和既有读回。无新接口、表、后台任务、Key 替换或旧成员删除。第三轮真实 Java/LiteLLM/Hook/Electron/固定 app-server 的单客户端选定整组通过：同 Key 双模型、撤权 403 零上游、保留模型明确重选可用、调岗后新 Team/完整 Tags/成员关系生效、Java 会话及双方原期限保持、零授权原生拒绝和原 Key 恢复。后端首轮 33 项通过、2 项新断言失败，修正断言类型后二轮 2 项通过；原生策略最终 202 项及前端测试类型/lint/格式检查通过。前两轮实际失败独立保留；本段仅记录当批结束时尚未验证的多客户端、导入、失败/未知/人工重试、安全/预算/多实例范围，后续双客户端证据见[后批记录](litellm-mig04-multiclient-reconciliation-development-20261101.md)，当前剩余以第 3 节为准。该批开发、本机、正式阶段及原始材料见[历史记录](litellm-mig04-transfer-membership-development-20261101.md)，默认 24 小时不变，MIG-04 和整包目标继续开放。

2026-11-01 MIG-04 前批历史：Desktop 目录恢复已修复；当批第四轮在员工调岗后原 Key 消失，整组失败。该冲突和四条方案确认过程、原机器结果继续保留于[前批记录](litellm-mig04-native-session-update-development-20261101.md)。当批 Desktop lint/类型/完整测试退出码均为 0（Vitest 3754 通过、3 跳过；lint 579 警告、0 错误），前批冷工作流失败未复现但根因未知；本次未修改 Desktop 运行时代码，不重记为本批全量检查。

2026-11-01 MIG-12 前批增量（选定失效范围）：本批只增强独占测试设施，第五轮真实 Java/LiteLLM/Hook/Electron/固定 app-server 同次选定故障组通过：Hook 不可用零上游、恢复后原 Key 跨新对话成功、原生 Key 先到期和 Java 先到期分别拒绝、页面注销后删除 503 从 PENDING 经原 Key 重试至 CONFIRMED。测试使用明确的 90 秒配置及受控传输故障，不更改生产默认 24 小时，不添加续期/绝对到期补丁/替换 Key。关闭故障开关后的默认 24 小时正向复验另轮通过；原生许可、上游/价格为明确本机夹具，不代表完整故障矩阵、L07 更新或正式验收。当时 Desktop 全量单测一项失败；当前后续基线见上段，不改写原失败。详见[当批三阶段结论及分轮证据](litellm-mig12-session-faults-development-20261101.md)。

2026-11-01 MIG-07/12 前批增量（正向范围）：Provider 明确启用接口/页面和当前模型的 LiteLLM 原生 Responses 转 Chat 配置已接；第八轮实际 Java/原生会话 Hook/Electron/固定 app-server 同次正向场景通过，Key 配置时长为 86400 秒、Renderer 收到回答且无旧链新写。许可和上游/价格为明确本机夹具，不代表正式 CNY、到期/撤销/授权更新故障或全部桌面入口通过。最终 36 项后端单元/HTTP、57 项 PG 配置检查及分轮前端检查通过；前批 Desktop 全量单测的一项失败仍保持未全绿。详见[本批三阶段结论与原始证据](litellm-mig12-native-session-chain-development-20261101.md)，整包目标继续开放。

2026-10-31 MIG-03 前批开发记录（当批范围）：实际 Main TaskService 已接 V3 配置、原会话 Key、同一认证助手及 V2 owner/workflow，普通/续聊、Goal/steer 和 Git 共用该入口；已接通旧 V1 已闭合线程显式迁入，保留永久归属、原记录观察及安全清理。正常新请求不调用旧签名、登记、领取、轮换或任务额外限额；旧实现仅提供原结果读取/停止/清理；MIG-11 已裁除该服务内不可达的新写编排，其他旧组件和部署依赖继续按存量核对。当前入口配合真实固定 app-server 和隔离 TLS 模型通过发送、原线程续聊、单对话 Stop 隔离、Git 生成/归档与冷读取零补发；部署 profile 未切换，实际 Java/LiteLLM/Main/Renderer 同次整链及实际工具/压缩/长执行未完成。具体范围及完整基线的独立结论见[开发记录](litellm-mig03-development-20261031.md)，不能据此将 MIG-03 或新链整体验收标为通过。

2026-10-31 L07 实施边界：当前按原地更新可以满足已确认场景推进，固定版本的字段、缓存、预算归属和实际效果继续核实，不能把预期当作已通过。只有实际发现不能满足的具体场景时，才停止相关开发，附证据和替换 Key 设计通知用户，待确认后更新合同、任务及验收再实施；不预先建设替换链或将替换列为本期必测场景。此边界不改变临时同步失败人工重试或 L10 安全撤销规则。

2026-10-31 会话方案调整：正常 Desktop 会话与 Key 默认 24 小时，采用同一配置时长、分别计算到期，不再要求精确同刻。MIG-01 复用原生 duration，不实施曾提出的绝对到期兼容补丁；原生接口不接受绝对 expires 的旧探针保留，但已不构成本目标阻碍。重试仍取原 Key/原期限，未知先查，确认未创建且会话有效才可首次创建；配置只影响新会话。MIG-02 必须验证 Java 会话到期后即使原生 Key 仍有效也拒绝且零上游；MIG-03 区分会话/Key 两个期限并处理任一失效。设计同步已完成，运行时部分交付及新链未完成项按第 3 节记录。

2026-11-01 MIG-09 页面前批（当批范围）：复用企业原生日聚合的同次总计和每日记录，接成功率、平均原始金额及四类日期趋势；缺失日留空，零分母不适用，金额不冒充 CNY，失权或故障清除旧图。仅页面增量完成适用检查，部门 Tag 日期统计、历史权限、缓存 token/分组、完整预算零值/周期及新原生统计整链仍未完成；不能将本批 2 项真实业务 HTTP 与 1 项明确非空响应夹具拼成原生整链或正式验收。详见[本批开发及三阶段结论](litellm-mig09-basic-trends-development-20261101.md)。

2026-11-01 MIG-10 日志增量（前批范围）：已接正常 Web 企业管理员的独立查询，复用可信业务映射及私有 TLS 管理通道，固定版无 Organization 参数时有界读取完整候选分页，再按记录自身企业及历史祖先 Tags 筛选；不依赖 A09/原登记/任务 Key，不返回正文或秘密。筛选、分页、失败隐藏旧值及迟到响应处理见[本批开发记录](litellm-mig10-native-logs-development-20261101.md)。新合成日志的实际读取不等于推理 writer、完整性、CNY 或正式许可通过；完整 MIG-09、MIG-10–12 与正式验收继续开放。

2026-11-01 MIG-09 部门增量（前批范围）：Java 只接受业务部门及日期，查询稳定单 Tag，完整合并原始行分页与跨页同日片段，剥离 Key/人员明细；页面独立显示缓存 token、派生指标和日期表，故障/失权不显示旧结果。固定镜像实测每页 100 条超过既有响应上限，缩为 50 条，超限/超时/分页变化返回未知，不截断。企业管理员可读受管 Tag 参考；无可靠历史权限来源的部门管理员显式不支持，不新增采集链。开发、本机及正式验收分别见[当批记录](litellm-mig09-department-usage-development-20261101.md)及原始材料；完整 MIG-09、MIG-10–12 与正式验收继续开放。

2026-10-31 MIG-06 部分开发交付：当前配置新建/编辑与价格表单共用，Java 以十进制转换百万 token 单位，按秒/高级值保持原生单位；固定原生 PATCH 沿用同一模型 ID/route，零/保留/继承/清空分列。配置命令去重和短事务保存必要原回执/观察，未知查询不重放；旧公开价格登记返回 410，历史与必要清理保留。后续已补当前局部费用采样、固定原生 token 费用/真实日志的合成联验及日期运行时限制，并将费用只读查询接到模型详情，区分覆盖、回退、未提供与零价；缺省回退仍标币种未核验。新增纯按秒、128k 严格阈值及多模态费项与同模型更新后连续执行的单进程合成联验；内置工具等其余适用费项、全部执行缓存/多副本、完整回退人民币依据及实际推理链未完成。实际范围、失败修复、页面结果及开发/本机/正式结论见[配置批次](litellm-mig06-development-20261031.md)、[费用补充](litellm-mig06-native-cost-development-20261031.md)、[费用展示](litellm-mig06-effective-cost-development-20261031.md)与[费项补验](litellm-mig06-fee-branches-development-20261031.md)，不能将合成原生费用或单模型回读作为 AC-06 或正式验收整体通过。

## 5 验收要求与证据

本期下表 AC-01–AC-12、预算 EB01–EB06 仅覆盖适用的单实例部署；跨实例共享协调、传播、节点故障及双 Native 祖先专项留待 Issue #8，不作为本期验收前置。单实例的祖先层级、并发隔离及恢复等原有要求继续执行；延期通过调整计划表达，不在原测试中加 skip、放宽断言或期限。

| 验收组 | 必测行为 | 所属 |
| --- | --- | --- |
| AC-01 登录/Key | 登录即交付、默认 24 小时、会话与原生 duration 来自同一配置并分别计时，回读 Key 实际期限；配置变化不改既有期限，无续期；失败重试不延长原会话/已创建 Key，丢响应/并发不重复有效 Key；同 Key 多模型多对话，跨账号/会话隔离 | L09 |
| AC-02 准入 | LiteLLM 原生权限/预算/认证；Hook 用户/会话/归属校验及不可用拒绝；零授权正确同步后原生拒绝；无登记、逐请求 Main 签名或任务额外限额 | L08 |
| AC-03 变更 | 普通编辑及导入调岗不递增认证版本；覆盖员工多个有效客户端会话，登录保持，原地更新前后 Key 身份/秘密及 Java/原生各自原期限不变；新 Team/完整 Tags 和预算生效，成员清理不误删 Key；Main/助手复用原 Key，保留模型可用、撤销模型拒绝、零授权原生拒绝且登录保持；失败人工重试，部分/超时先核对且不提前删成员，旧重试不覆盖新授权；缓存及适用拓扑。替换不列默认验收项 | L07 |
| AC-04 失效/停止 | 会话与 Key 到期有差异时，任一失效均拒绝：会话到期但 Key 有效由 Hook 拒绝且零上游，Key 先到期由原生拒绝；退出当前会话、禁用/重置/恢复全部相关会话及 Key，撤销失败继续清理；Main 中断、不自动续期，单对话 Stop 不撤共享 Key | L10 |
| AC-05 入口/恢复 | 普通/排队续聊、Goal/steer、工具、压缩/辅助、Git 均走同一新链；owner/工作区/审批/sandbox 和最近 turn 核对；长对话及超过旧 300 秒的执行可按新规则使用，未知零补发 | L09–L11 |
| AC-06 配置/价格 | 添加编辑单模型、精确单位、适用费项与缺省回退、原生更新读回/费用日志；直接保存允许覆盖、秘密隔离、未知查回；不验严格旧价冻结 | L02–L04/S03 |
| AC-07 检查/启停/删除 | 当前部署基础检查、配置变更/缓存反例、费用独立；启用/default 并发、所选恢复；模型先停用/凭据先解绑及删除竞态，未知不伪报成功 | S01/L14–L19 |
| AC-08 预算/组织 | EB01–EB06 适用部分；零/REMOVE 区分、初始化与调额不清消费、历史归属、失败/取消/跨月原生语义；已确认写入并回读匹配后完成、缓存 UNKNOWN 不持续占用，连续调额、调低拒绝及调高恢复；写入未知保留原编号核对且不重发，旧核对不覆盖新操作；统计不充当前预算计数 | L05/L06/L20 |
| AC-09 统计/日志 | 基础指标、缓存 token、成功率/平均费用、图表/表格/分组同范围；按[T01 金额合同](litellm-a04-t01-contract-checklist.md#native-statistics-amount)验证直接十进制解析、原值保留、统一 8 位显示、小额非零、不同尺度排序及最终一次舍入，预算/CSV 不受影响；日志独立筛选/分页，权限/缺失/脱敏、上海日界和 TTFT 来源边界 | L20–L22 |
| AC-10 导出/存量 | 原生文件字段/值一致，无额外列/Key，权限与输出前复核、容量/安全和失败重导；旧文件原权/原期，不延寿或提前删 | L22/S04 |
| AC-11 退出 | 无旧正常请求/签名/轮换新写；原记录未知不重发，旧 Key 清理、诊断组件/存量责任及公用认证保留；迁移校验和不变 | MIG-11 |
| AC-12 正式交付 | 真实供应商 CNY/费项、有效许可、原生预算、实际部署/缓存/故障、适用桌面与 AT 门禁；S05 只含 S01/S03/S04 变化与必要回归 | L01/L23 |

开发交付：实现、页面/API 接线、静态检查及定向组件/合同检查完成。
本机验收：同一当前构建、隔离 Compose/mock 的适用功能、权限及故障场景通过，清楚记录夹具。
正式验收：有效企业许可、真实供应商人民币费用、预算及实际生产条件逐项验证。三个阶段分别下结论，不能以第三阶段开放抹掉前两阶段证据，也不能反向推定正式完成。

证据记录构建/镜像/配置/数据库身份、命令、原始结果、失败修复、跳过/未测、费用和测试资源清理。原累计 CNY 1.00 的受限付费验收上限不重置；未来真实调用先核对累计与全部适用费项，不扩大本轮授权。

## 6 必要检查入口

纯文档改动检查内容、相对链接/锚点、历史范围、规则覆盖及 `git diff --check`。代码改动按实际范围选择定向测试，来源和隔离要求见[管理端测试说明](../../management/testing/README.md)，不照抄历史镜像/私有临时目录。

- Java：覆盖相关会话、原生合同、凭据、权限、预算、查询及 PG/HTTP 故障；需要完整管理端集成时，在 `management/backend` 执行 `./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify`。
- 管理前端：相应 API/Chromium 场景及 `pnpm test:typecheck`、`pnpm test:unit`、`pnpm lint`、`pnpm build:prod`。
- Desktop 跨模块/协议：`npm --prefix desktop-app run lint`、`npm --prefix desktop-app run typecheck`、`npm --prefix desktop-app test`，并按[验证参考](../agent-development-guide.md#排障与验证)补对应合同/端到端；client 变更另跑 `npm --prefix desktop-app/vendors/codex-app-server-client run qa`。
- Hook/部署适配：复用 `native-policy-v1/tests` 及实际目标 Compose，保留网关 JSON/SSE、Desktop SSE 和适用入口证据；不为验收恢复延期诊断产品流程。

通过必要检查后仅因新变更、失败或未解决疑点扩大验证。后续状态只在第 3 节更新，实施过程另存有日期记录；历史“下一步”和测试数量不作为完成比例。

## 历史章节引用兼容

以下仅保留旧产品规格、ADR 和证据的章节链接，跳转到整理前快照；不增加当前任务或验收门禁。当前目标以本文前述章节及现行计划为准。

<a id="32-任务-key-门禁简化2026-10-27-采纳"></a>

- 历史章节：[3.2 任务 Key 门禁简化（2026-10-27 采纳）](litellm-a04-implementation-plan-history-20261030.md#32-任务-key-门禁简化2026-10-27-采纳)。

## 7 本轮文档核对记录（2026-10-30）

本轮只改 `docs/specs/litellm-*` 和相关 LiteLLM ADR，未改运行时代码、SQL、配置、产品原型或机器测试报告。按 L01–L23/S01–S05 核对当前目标、任务依赖、接口与验收映射：没有将待实现/待验证重列为业务待定，也未发现需要用户重新确认的业务逻辑冲突。

已检查本轮文档的本地路径与章节链接、外部旧文档指向这些文件的章节引用及差异空白。十份历史快照去除范围标记并还原链接后，与整理前 SHA-256 一致；旧 ADR 除范围标注和历史链接调整外保留原文。未运行应用、部署、原生接口或收费验收；新链开发/本机/正式阶段仍按第 3 节列为未完成。

2026-11-02 MIG-11 凭据旧写增量：生产 `NativeProviderCredentialService` 删除不可达 replace/resubmit/发送编排，构造依赖 9→4；当前直接保存/查询及保护逐字保持，专用 HMAC 不再注册为 Spring 组件。历史构造仅留在测试夹具，JAR 不含夹具；第 1 轮选定 47 单元、54 PG 通过。实际新 JAR 原生整链、部署切换、存量及其他依赖仍待验，正式未执行，见[本批记录](litellm-mig11-credential-write-retirement-development-20261102.md)。

2026-11-02 MIG-11 模型旧写增量：旧候选/价格、注册及报告激活编排退出生产，目录构造依赖 9→7，原服务仅留历史请求结构；Controller 保留认证后明确 410。首轮误删导入编译失败，第二轮 26 单元、207 PG 通过但公共 HTTP 因缺预期镜像 ID 参数失败；补参数后第三轮仅公共 HTTP 1 项通过，源码/断言未变，不合并为一次全绿。正式、部署存量及其他旧依赖仍待验，见[本批三阶段记录](litellm-mig11-model-write-retirement-development-20261102.md)。

2026-11-03 MIG-11 V2 旧请求写增量：登记/prove/admit 生产方法裁除，最终准入构造依赖 5→4，现行身份校验后明确 410；原读和清理代码块逐字保持。首轮测试导入编译失败保留；第二轮 33 单元、123 PG、1 公共 HTTP 同次通过，另 1 项可选规划观测未启用而跳过，第三轮仅补当前 mTLS 接口 1 项通过，第四轮补夹具扫描隔离 1 单元及受影响历史 HTTP 1 项通过，不拼为完整推理整链。V1 状态以同日后续 V1 增量为准；其他旧生产者、SQL/部署存量及正式验收仍开放，见[本批三阶段记录](litellm-mig11-request-write-retirement-development-20261103.md)。

2026-11-03 MIG-11 V1 旧请求写增量：观察、Main 确认及发送领取生产者裁除，现行入口认证后明确 410；28 个读/清理方法及 17 个历史写方法及辅助方法体核对保持。第一轮同次 37 单元、59 PG、1 公共 HTTP 通过，另 1 项可选旧发送演示因未启用参数跳过；PG 含当前 V1/V2 实际 mTLS，未发送模型。其他旧组件、实际部署/SQL 退出和正式验收仍开放，见[本批三阶段记录](litellm-mig11-hold-write-retirement-development-20261103.md)。

2026-11-03 MIG-11 旧任务写增量：四个 task/generation challenge/create 停写、删除旧 preparation，移除额外任务限额配置解析和初始化；原归属、操作、期限及历史 guard 保持。各轮失败保留；第四轮 17 单元、81 PG、1 公共 HTTP 通过、另 1 PG 夹具失败；第五轮仅重跑该用例通过，无跳过或模型发送。其他旧组件、部署配置/SQL 依赖及正式验收仍开放，见[本批记录](litellm-mig11-task-write-retirement-development-20261103.md)。

2026-11-03 MIG-11 旧激活写增量：删除旧 turn/goal-turn 激活服务、候选接纳写及其依赖，历史来源/期限方法保持。首轮测试参数编译失败保留；第二轮同次 1 单元、33 PG、1 公共 HTTP 通过，无跳过及模型发送。其他旧组件、部署/SQL 与正式验收仍开放，见[本批记录](litellm-mig11-activation-write-retirement-development-20261103.md)。

2026-11-03 MIG-11 旧候选写增量：两项续期/准备及三项候选挑战/签发/领取生产者退出，专用续期准备类删除，两个原操作查询逐字保持。第一轮同次 5 单元、43 PG、1 公共 HTTP 通过，无跳过或模型调用；八个历史 HTTP 夹具扫描覆盖本批补齐，编辑脚本失败单独保留。其他组件、实际部署/SQL 退出与正式验收继续开放，见[本批记录](litellm-mig11-replacement-write-retirement-development-20261103.md)。

2026-11-03 MIG-11 原任务 Key/租约旧写增量：Desktop 挑战/签发/领取、网关创建/交付和租约签发/续期生产者退出，专用意图类删除；42 个原读/清理/格式方法逐字保持。首轮共用格式函数编译失败保留；第二轮 16 单元、147 PG、1 公共 HTTP 通过，另 2 项可选权限观测因未启用参数跳过，另 1 项新用例准备数据错误；第三轮仅定向修复该 1 项通过，无模型调用，不合并为同次全过。其他组件、部署实际存量/SQL 退出和正式验收仍开放，见[本批记录](litellm-mig11-execution-key-write-retirement-development-20261103.md)。

2026-11-03 MIG-11 旧来源回调增量：关闭生产 currentCommit/authenticatedObserveCommit，候选准备来源及范围记录退出，原 V1/V2 已发送期限和安全清理保留。两个独立核对脚本初检失败修正并保留；应用第一轮同次 4 单元、23 PG、1 公共 HTTP 通过，另 1 项可选观察跳过，没有模型调用。部署实际存量/SQL 退出、其他组件和正式验收仍开放，见[本批记录](litellm-mig11-admission-scope-retirement-development-20261103.md)。

2026-11-03 MIG-11 旧准入准备增量：移除生产 prepare/Admission，保留原范围核对及装配。两个源码预检失败修正并保留；应用首轮测试编译失败，修正两处历史调用后第二轮同次 3 单元、17 PG 通过，无跳过或模型调用。实际部署/SQL 存量和正式验收仍开放，见[本批记录](litellm-mig11-admission-preparation-retirement-development-20261103.md)。

2026-11-03 MIG-11 可选原生部署接线：已交付企业后端 profile、覆盖文件、环境示例及静默检查入口。Spring 首轮 4 项及打包通过，测试隔离宿主环境后第二轮 4 项通过；Compose 首轮转义断言失败保留，第二轮通过后补齐数字变量名覆盖，最终 19 项/14 个 Spring 变量通过，不累加重复数量。未启动原生或企业服务、未调用模型；正式许可/CNY、实际部署及完整协调切换仍待验，见[本批记录](litellm-mig11-native-deployment-wiring-development-20261103.md)。

2026-11-03 MIG-11 原生部署实际启动：新增独立可复跑测试入口，复用前批生产 Compose/profile 和现有 JAR。第一轮因本机 internal 网络端口发布失败，第二轮因误将密文与明文比较失败，均保留；第三轮同次选定场景通过（10 个检查点）：实际 Java/原生启动、凭据加密落库及原生解密一致、mTLS 身份区分/无证书拒绝、原生当前会话客户端拒绝未知 Key。真实无许可企业接口 403，零 Key、零模型/付费调用；原 28/8 容器保持且无测试残留。未验证正常 Key、完整 host/PID/入口证明或共享切换，正式许可/CNY、完整新链和整包仍待验，见[本批记录](litellm-mig11-native-deployment-start-development-20261103.md)。

以下为 2026-11-03 各前批的历史增量及当时边界；其中待确认或未通过不覆盖第 3/4 节和上方最新接续结论。原日期和失败证据保持。

2026-11-03 MIG-12 当前会话 Git 增量：补独立 `GIT_COMMIT_MESSAGE` 实际验证场景，无生产改动；第三轮 1 项、11 检查点同次通过实际提交弹窗生成/临时仓库提交、原结果显式填入、Renderer 刷新和 Main 重启零推理/零再提交、原会话 Key 及两个原期限保持、随后原 Key 聊天。前两轮刷新弹窗、冷启动自动选中假设失败保持，第三轮完成等待与显式选择；测试类型/lint通过。原 28/8 容器及全部工作区修改保持，本批资源清零；模拟许可/合成上游，不证明正式、CNY、完整 Git 故障或整包，见[本批记录](litellm-mig12-git-session-development-20261103.md)。

2026-11-03 MIG-12 Git 取消/未知增量：独立 `GIT_FAULTS` 在实际部分文本到达后验证页面取消及本测试 app-server 进程中断，分别保留取消/UNKNOWN 原编号；第 2 轮 1 项、14 检查点同次验证两笔均未暂存、提交或展示半截主题，原结果查询/刷新/Main 冷重启零重发、原 Key 与各自期限保持及随后聊天。只补测试，无生产改动；模拟许可/合成上游，完整 Git 故障、CNY、多实例及正式验收仍开放。见[本批记录](litellm-mig12-git-faults-development-20261103.md)。

2026-11-03 MIG-12 Git 边界增量待确认：第 1 轮测试启动环境标志丢失已修正；第 2 轮初始实际聊天通过，发送前取消后原查询报 `thread not loaded`，整组失败，终态边界/刷新/重启及最终 Git/Key 断言未执行。只新增测试，生产修复已按用户要求停止待确认，具体最小方案见[本批记录](litellm-mig12-git-races-development-20261103.md)。前批通过结论保持，本批未通过，正式验收未执行。

2026-11-03 MIG-03/12 长执行及排队增量：独立 `LONG_QUEUE` 第 1 轮 1 项、18 检查点同次通过单次活跃流 306.309 秒、实际页面排队续聊、普通续聊和 Renderer 刷新/Main 冷重启读取零补发，原 Key、原 thread 及各自原期限保持，六张旧执行链表零写入。只补测试，无生产改动；模拟许可及合成上游/用量/价格，完整 AC-05、CNY、多实例及正式验收仍开放。Git 查询缺口仍待确认，见[本批记录](litellm-mig12-long-queue-development-20261103.md)。

2026-11-03 MIG-03/12 Goal/steer 增量（修复前历史，当前状态见本批记录）：独立 `GOAL_STEER` 三轮整组失败，第三轮同次通过初始聊天和原 turn 引导的 8 个累计检查点；Goal 已设置并启动原生 turn，但历史适配器的可选能力误报使读取返回 `unsupported`，生产最小修复待用户确认，后续编辑/连续执行/刷新/重启未验。第二轮初始 HTTP 400 根因仍未定；只补测试，无生产改动。前批通过结论及 Git 待确认缺口保持，模拟许可/合成上游不证明 CNY、多实例或正式验收，见[本批记录](litellm-mig12-goal-steer-development-20261103.md)。

2026-11-03 MIG-03/12 原生命令工具增量：独立 `COMMAND_TOOLS` 第 2 轮 1 项、13 检查点同次通过实际命令允许一次/拒绝零执行、审批中刷新及结束后刷新/Main 冷重启零重放、随后明确续聊，原 Key、thread、工作区和各自原期限保持，六张旧执行链表零写入。第 1 轮最后普通续聊因合成夹具误消费历史拒绝结果失败，原失败及仅夹具修复保留；无生产改动。Goal/Git 缺口继续待确认，其他宿主工具/压缩、完整 AC-05、CNY、多实例及正式验收仍开放，见[本批记录](litellm-mig12-command-tools-development-20261103.md)。

2026-11-03 MIG-03/12 宿主终端归属修复：按已授权方案在 Main 现有终端管理器统一客户端编号与原生 thread，保留 owner/thread 隔离，读取不创建或重放终端。修复后独立 `HOST_TOOLS` 第 2 轮 1 项、12 检查点同次通过正常界面键盘创建、准确读取/ANSI 清理、刷新/Main 冷启动零重放、恢复无终端及普通续聊，原 Key/期限保持、最终六张旧表零写入。修复前三轮失败及本批首轮瞬态字段断言失败均保留。Desktop 完整基线/构建及真实 app-server 合约通过；通用 Electron 12 项被旧夹具的已移除接口挡在启动准备阶段，未记通过。鼠标账户遮挡、Goal/Git、完整 AC-05/CNY/多实例/正式验收仍开放，见[本批记录](litellm-mig12-host-tools-development-20261103.md)。

2026-11-03 MIG-03/12 Goal 读取修复：Goal 读取已解除功能清单依赖，定向回归及相关工程检查通过；实际 Goal/steer 整组仍未验收通过。 定向 4 文件、122 项通过；lint、类型、构建、原生边界和协议检查通过，真实 app-server 合约单独复测通过。完整 Vitest 为 3808 通过、4 个 Git 超时、3 个既有跳过；两个失败 Git 文件独立复测各 11 项全通过，未宣称一次完整基线全绿。后续发布/参考分析/Codex 验证器合约分别 44/10/35 项通过。 实际 GOAL_STEER 第 1 轮初始聊天 HTTP 400，第 2、3 轮隔离服务启动健康检查失败；三轮均未进入 Goal 场景，未标为实际 Goal 整组通过（第 3 轮 0 个检查点）。 原功能清单有条件门控提案由用户确认的原生直接读取方案替代，原失败与提案保留。Git 原查询、HTTP 400 根因、完整 AC-05 及正式验收保持开放，见[当前开发记录](litellm-mig12-goal-steer-development-20261103.md)。

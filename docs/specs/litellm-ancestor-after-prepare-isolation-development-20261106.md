# 准备阶段隔离及原祖先预算续验（2026-11-06）

当前结论：单客户端准备阶段诊断 `64525962` 完整退出 0；取得新依据后，独立完整祖先轮次 `2c9d2ffa` 退出 1。该完整轮次 Java 就绪、两次实际登录和完整产物核对通过，但双方续发均在固定 3 秒的凭据助手探测处被 SIGTERM 终止，未发出 `thread/resume` 或新的 `turn/start`，最后原 30 秒谓词失败。祖先预算竞争、叶子隔离及双方同限额恢复仍未通过。两个轮次独立解释，不拼接成一次通过。

## 已完成的单客户端诊断

[原始证据](../../management/testing/results/litellm-single-client-prepare-stages-20261106-evidence/README.md)实际复用既有 `launchApp`／`startMockBackend`／`startMockSession`，身份、目录与模型边界合成，其余真实 Desktop／Main／私有助手／AI-free client／workspace app-server 保持。专属模型端点使用独立本地 CA 验证 TLS，无 Java、LiteLLM、Redis 或付费调用。

驱动退出 0／26.723 秒，首回合、原 thread 新 turn 续发、两次上游和进程收尾均通过。Electron 退出 0，3 个记录到的 app-server PID 均已退出，后端关闭，两条流无解析错误／残留字节。修复的是本证据内诊断器的句柄取得时机：在 launch 后立即缓存子进程，关闭后只读缓存，关键阶段及 proof 及时写盘；未修改产品或前两轮封存失败原件。

| 观察点 | 实际耗时 |
| --- | --- |
| 开始准备至应用 ready | 8.643 秒，含 Electron 启动与合成登录／目录 |
| 首回合点击至匹配 `turn/started` | 5.967 秒 |
| 原 thread 续发点击至匹配 `turn/started` | 4.962 秒 |
| 实际 `thread/start` 请求开始至返回 | 2.206 秒 |
| 实际 `thread/resume` 请求开始至返回 | 2.160 秒 |
| 两次 `turn/start` 请求开始至返回 | 0.407／0.365 秒 |
| 两次凭据助手探测 | 0.402／0.446 秒 |
| 合成身份、目录及 bootstrap 请求至 headers 最大值 | 54 毫秒 |

这些 RPC 时间来自实际 `AppServerClient.request` 方法边界；没有新增 LLM client、直连模型路径或产品观测接口。fetch 仅量到 headers；服务端请求／finish 时间同步留证，没有保存正文、headers、凭据或个人配置。前两轮诊断失败事实保持，新的通过不能补认它们。

实际运行期间两次一分钟负载为 6.927／10.591，当前最小拓扑未出现固定 30 秒卡点。该结果允许重新尝试原完整场景，但不能证明前次失败唯一由宿主负载造成。

## 原完整场景续验

本批继续原 `TWO_USERS_ANCESTOR_RACE`，不同直属 Team／叶子 Tag、共同祖先预算、双真实 Native／共享 Redis、双方原 Key/thread 恢复的要求保持。原场景文件、断言、业务期限及零重试均未改；只在新证据目录添加公开阶段观测。测试 Java Dockerfile 保持前批已验证的解包入口，未改生产 Java、部署或桌面执行链。

启动前 30 秒窗口内三次一分钟负载为 5.217／5.347／5.597，原阈值 16 通过。workspace 实际版本与 manifest 同为 `0.158.0-alpha.2.1`；固定 Native 与 Java 基础镜像在运行前核对。原应用、原容器和 Docker 未重启。

[完整轮次原件](../../management/testing/results/litellm-ancestor-race-after-prepare-isolation-20261106-evidence/README.md)驱动退出 1／653.94 秒，外层 663.30 秒。原 JUnit 为一个 failure、零跳过，仍在 `native-multi-two-user-budget.ts:92` 的匹配 `turn/started` 30 秒谓词失败；没有运行只接受通过轮次的 race 验收器。

本批 Java 首个就绪检查点距启动 73.274 秒，原夹具重建后的实例 47.522 秒；同一实例后续重复就绪点 50.679 秒。Spring 启动为 65.013／42.761 秒。两个实际 Main 登录 START→HEADERS 200 为 1.562／1.337 秒，均在原 20 秒期限内，不能称为完整用户登录耗时。七个业务主体 VERIFIED，两个首回合 completed。

同轮完整运行核对退出 0：1916 份源码、569 份产物保持，实际测试 JAR、前端、两个固定 Native 及已安装源码、observer、原生提交门匹配。初始与夹具重建后的实际后端分别核对 319 个依赖库、1317 个应用文件和原类路径顺序；变化实例采用增量核对。

## 本批直接阻塞已定位到助手探测

[续发限定核对](../../management/testing/results/litellm-ancestor-race-after-prepare-isolation-20261106-evidence/continuation-failure-qualification.json)结合原 proof、Main 阶段原件和当前轮源码 seal：两侧首回合助手探测约 1.385／1.381 秒成功；续发探测约 3.155／3.068 秒返回 `killed=true`、`signal=SIGTERM`、无 READY／无 stderr。新增方法边界记录为 3.154／3.067 秒，观察位置及取整不同，不能混为同一时间值。

两个客户端同时记录原生 `HELPER_PROBE` 失败及工作流 `CONNECTION_PREPARATION / OPERATION_UNCONFIRMED`。源码 `NativeCreation.probeHelper` 的原外层期限为 3000ms，成功探测之后才会进入 `NATIVE_CONNECTION`；助手内部握手期限仍为 2000ms。续发窗口内两侧均未调用 `thread/resume` 或新的 `turn/start`，不是在等待预算竞争结果。

助手开始分别位于本次 Main 聊天入口后约 21.047／18.918 秒。窗口内还观察到 bootstrap 至 headers 5.545／4.730 秒以及多次身份／目录读取；这些 HTTP 事件可能含后台读取，不能全部归入单次聊天，也不能把总耗时简单相加。最终原协议缓冲仅 14／12 条，未达 200 上限，无丢长行／解析错误。

原生关键窗口 arrivals／pipelineResults 均未记录，未验证共同祖先放行／拒绝、叶子计数隔离或同限额恢复。保留叶子初值一侧为 null 的事实，不改为通过；原预算恢复、原 Key／Java 会话保持只证明失败收尾。网关事件仅有两个首回合 200，无续发流量，不能补认为预算业务通过。

宿主一分钟负载从启动窗口约 5 上升，运行样本范围 5.309～157.731。运行中 CPU／容器采样显示虚拟机与 Native 活跃，但不能证明唯一底层原因，也没有 OOM 证据。已经证明的是**本轮外层助手执行期限失败**，尚未区分子进程启动、握手、事件循环或调度耗时；前批独立失败不能自动归为同因。

## 保留与验收边界

本轮仅新诊断、观测与文档，未修改产品代码、原验收输入、预算实现、TLS 或 app-server。旧私有 `config.toml` 只核对 SHA／大小／权限，不复制字节或个人登录；暂存与未暂存／未跟踪输入按增量核对。原 28 个容器／8 个运行及 PID／端口、48 个卷名保持，本轮专属资源清理，Desktop 与 app-server 均退出。所有原始材料结束后统一核对、一次封存。

必要检查为新完整场景观测入口 TypeScript 检查、诊断语法／Python AST、两轮实际运行、原始 JUnit／proof、同轮源及产物复核和文档链接／差异。未改产品或原验收输入，不重跑无影响的 Desktop 完整基线。两轮原失败、旧 seal、原暂存和历史文档后缀保持。

下一步使用最小隔离手段区分实际助手子进程启动与认证握手，在原 3 秒／2 秒边界内留证；不延长期限、不重试或跳过，也不复用失败轮次补认通过。取得新原因、修复或可验证环境依据后，才用新目录／run ID 再运行原完整祖先场景。

正式许可、CNY、生产矩阵、旧系统退出及发布门禁仍按现行计划执行。Tag writer 仍仅留证／提案，取消释放与 managed DELETE 不实施；部署优化仍留在 Issue #8。

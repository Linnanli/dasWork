# LiteLLM Java 启动调度延迟定位（2026-11-06）

当前结论：独立双 Native 轮 `cd0cae9d` 在原后端就绪 120 秒检查仍为 502，Playwright 驱动退出 1／420.63 秒，外层入口退出 1／431.51 秒，未进入业务测试体、Desktop 或登录。双方完整运行产物核对通过。失败轮实际 Java main TID=7 在约 122.05 秒观察窗口内执行 76.923 秒、等待 Linux CPU 调度 36.692 秒；调度等待是本轮已量化的延迟组成，宿主压力的唯一来源及此前登录慢的原因仍未证实。没有生产修复；祖先竞争、叶子隔离及双方原 Key/thread 恢复仍未验，正式及全包未完成。

## 开发与验证边界

本批仅补证据目录内的测试入口、观测、记录及四份当前入口文档，未修改生产源码或原业务用例。复用原双 Native／共享 Redis 场景、固定 Native 镜像、测试 JAR、严格 TLS、合成上游和模拟许可。运行前实际 workspace 二进制与 manifest 核对为 `0.158.0-alpha.2.1`；容器 JAR 与 workspace SHA256 一致。

原业务输入、断言、120 秒就绪检查、Main HTTP 20 秒及凭据 READY 30 秒期限和零重试保持。原环境门的三次间隔 15 秒、负载不超过 16 的稳定观察通过，随后原 60 秒环境门通过；没有通过延长期限或增加重试取得结果。入口引用前批 Java 单服务及单 Native 启动成功作为新依据，未把它们拼为本轮业务通过。

测试入口在原 `waitReady` 返回或抛错后保留 Java 快照；登录若达到 Main，则记录固定认证路径的开始、中止、响应头及脱敏错误分类，并在慢请求期间抓 Java／数据库等待状态。Python AST、Node 配置语法、有限 TypeScript、lint 及原用例唯一发现均通过。最初独立 TypeScript 配置未显式启用 Node 类型，已在执行前修正，原失败输出保留。

本轮启动失败，两个 Desktop 客户端均未创建，Main 登录观测和数据库等待观测未被实际执行；静态通过不代表该运行行为已验。

## 本机新证据

启动前宿主一分钟负载约 5.62～6.27，运行中最高约 314.47。初始化资源快照时仅有本轮两个 Native、网关及其 PG／Redis，Java 容器尚不存在；宿主高负载不以本轮 Java 为必要条件。此时两个 Native 瞬时 CPU 约 10.33%／0.59%，各占约 574／572 MiB；宿主同时有 Docker 虚拟机约 189.7%、Codex Renderer 约 93.0% 等工作。这是同时采样，不能据此认定某一进程是唯一原因，也不能用瞬时值概括初始化全程。

该初始化采样的 guest CPU PSI `some avg10` 约 54.65～56.35%，表示至少有部分任务因 CPU 资源等待的时间占比，不是 CPU 利用率。解释依据为 [Linux PSI 文档](https://docs.kernel.org/accounting/psi.html)。本轮各 cgroup 样本未见 CPU throttle 或 OOM kill；guest 内存 PSI 较低不能排除 macOS 换页或 VM 宿主调度压力。后段宿主三个观察窗口换入约 174～209 MiB/s、换出约 159～263 MiB/s。

Java 主线程身份由两份 SIGQUIT 中的 `main`／`nid=7` 直接确认。逐线程 schedstat 增量如下；其 CPU、排队时间字段及单位依据 [Linux 调度统计文档](https://docs.kernel.org/scheduler/sched-stats.html#proc-pid-schedstat)。

| 观察窗口 | main CPU 执行 | main 等待 CPU 调度 |
| --- | --- | --- |
| 36.73 秒 | 18.710 秒／约 50.94% | 18.281 秒／约 49.77% |
| 后续 49.42 秒 | 26.792 秒／约 54.21% | 15.878 秒／约 32.13% |
| 后续 22.38 秒 | 19.382 秒／约 86.60% | 1.576 秒／约 7.04% |
| 后续 13.52 秒 | 12.039 秒／约 89.05% | 0.957 秒／约 7.08% |

四段合计约 122.05 秒，CPU 执行与排队时间合计约占 93.09%。原始采样先读 uptime、再逐线程读文件，并非原子快照；第一段百分比相加略超 100% 是该取样限制，不能解释为额外 CPU。guest 队列等待不包含 macOS 换页等全部影响，不能把 36.692 秒归给某个宿主进程。 schedstats 启用标志读取为空且错误被原命令抑制，不能据此认定为 0；实际线程等待计数非零并持续增长。

约 90.45 秒时 main 为 RUNNABLE、CPU 47.039 秒，在 `ClassLoader.defineClass1`／`ReactiveAdapterRegistry`；约 125.67 秒时为 RUNNABLE、CPU 77.626 秒，在 `Class.getMethodsRecursive`／Spring AOP 方法匹配。共保留 20840 条类事件，其中 main 17736 条，持续推进。由此可排除这段失败观察中“主线程始终卡死在同一个类定义位置”；这些样本也不支持将该窗口主要耗时解释为等待登录或预算接口。两份栈不能确定最热方法或证明唯一根因，不能据此直接删依赖或修改生产 AOP 配置。

原普通观察的 40 秒分支未命中；实际保留了容器年龄约 91.82 秒的启动抓取和就绪失败后的完整快照。外层完整产物核对与 Docker／宿主响应使部分采样间隔拉长，限制保留，不补造遗漏样本。原生双方完整核对退出 0，1916 个源码／569 个产物同轮复核无变化；原始 JUnit 为 1 个失败、0 跳过，失败点明确为原 120 秒／502，业务 proof 不存在。

## 保留及下一步

原 HEAD、index 原字节、暂存条目、已跟踪 status、相关输入、私有 config.toml 原字节和模式、前批封存摘要保持。恢复时一度比较了折叠目录与 `-uall` 两种 status 输出，差异全部落在原先折叠的未跟踪证据目录；没有把它当作源码变更，没有重置、清理、暂存或提交。

原 28 个容器（8 个运行中）的身份／镜像／状态／PID／HostConfig.PortBindings、48 个卷名和固定 Native 镜像保持；本轮专属容器／网络／卷清空。未重启 Docker、用户应用或原有容器，未复制个人登录，零付费调用。

下一步先回到无 Native／Desktop 的 Java 最小拓扑，采集 CPU 热点并对齐线程调度，量化类加载、反射／方法匹配的实际开销，避免凭两份栈猜测修改。取得修复、新环境条件或可验证的新依据后，再恢复登录定位；满足原就绪和登录边界后续验原祖先预算场景。本轮不重复整链，也不放宽断言、期限、重试或跳过。

多实例部署优化继续留在 [Issue #8](https://github.com/Linnanli/dasWork/issues/8)，本批未展开。Tag writer 仅留证／提案，取消释放及 managed 凭据 DELETE 修复未实施；统计来源、生产故障矩阵、旧系统退出及正式许可／CNY／发布门禁按现行计划。

原始资料见[证据入口](../../management/testing/results/litellm-multi-ancestor-race-login-observed-20261106-evidence/README.md)，最终以[一次封存清单](../../management/testing/results/litellm-multi-ancestor-race-login-observed-20261106-evidence/final-acceptance.json)为准。前批启动成功的范围见[类加载与调度记录](litellm-java-classload-scheduler-development-20261106.md)。

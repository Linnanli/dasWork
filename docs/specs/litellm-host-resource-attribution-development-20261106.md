# Java 启动阻塞的宿主资源分层诊断（2026-11-06）

当前结论：前批 Java 启动的严重 CPU 调度等待已有直接证据；本批进一步确认，不运行验收拓扑时宿主仍有剧烈换页，而 Docker guest 有较多空闲资源。前批 Java 容器自身的 CPU 带宽限流及内存上限／OOM 事件均未发生。具体宿主进程、祖先 cgroup 或虚拟化层对前批故障的唯一因果关系仍未证明，没有可据此实施的产品代码修复。

本轮交付为只读资源分层诊断，验收条件是：核对前批计数、取得有界的新宿主／guest 样本、保留原应用／容器状态及原始失败结果。未启动 Java、Native、Desktop 或业务测试，没有改变原超时、重试、断言、部署方案或预热验收路径。

## 已排除和仍未排除的范围

新独立轮次 `34f66a24` 的资源采样驱动退出 0／34.464 秒。对前批 `8da518e3` 的 15 份原始 Java proc 快照按封存 SHA 增量核对：两个实例的 `nr_periods`、`nr_throttled`、`throttled_usec` 均为 0，`memory.events` 的 high、max、oom、oom_kill 均为 0。因此，这些样本没有容器自身 CPU 带宽限流、内存上限触发或 OOM 事件。

按 [Linux 官方 cgroup v2 定义](https://docs.kernel.org/admin-guide/cgroup-v2.html#cpu-interface-files)，上述 CFS 带宽计数只覆盖该 cgroup 自身的限制，不包含从祖先继承的限流。不能把零计数解释为排除了祖先 cgroup、虚拟机或 macOS 的调度争用。没有用当前 Redis 容器的 cgroup 数据冒充前批 Java 或 VM 根 cgroup。

## 新的同窗宿主／guest 证据

本机为 16GiB、4 个物理核／8 个逻辑 CPU；live Docker engine 为 8 vCPU、约 7.655GiB 内存。两组样本开始间隔 20.021 秒，guest 实际读取间隔 23.970 秒；各命令顺序执行，不能宣称逐项同刻采集。

| 资源指标 | 第一份 | 第二份／区间变化 |
| --- | --- | --- |
| 宿主 free pages | 483789 页，约 1889.80MiB | 4641 页，约 18.13MiB |
| 宿主压缩器占用 | 370704 页 | 1039193 页，增加约 2.550GiB |
| 宿主 Swapins | 累计 6441691334 页 | 增加 965138 页，逻辑量约 3.682GiB |
| 宿主 Swapouts | 累计 6481769276 页 | 增加 503914 页，逻辑量约 1.922GiB |
| guest MemAvailable | 约 4.436935GiB | 约 4.436085GiB |
| guest CPU 计数 | 两份累计 `/proc/stat` | 区间已计 CPU ticks 的 idle 约 94.5144% |
| guest memory PSI | 两份累计 some／full | 两者增量均为 0 |
| 宿主功耗／温控快照 | Scheduler／Speed limit 均 100 | 两项仍为 100，Available CPUs 均为 8 |

guest CPU 比例依据 [Linux `/proc/stat` 定义](https://docs.kernel.org/filesystems/proc.html#miscellaneous-kernel-statistics-in-proc-stat)从累计差值计算，仅描述 guest 已记账 CPU 时间；不能据此排除宿主暂停或压缩造成的影响。宿主逻辑换页量也不能当成实测物理磁盘吞吐；free pages 不是全部可回收内存。Swap usage 的存量下降不代表区间没有换页。

本批没有验收专属容器，原 8 个运行容器的两份 CPU 百分数原始和分别为 21.66／14.09；Docker guest 没有观测到内存耗尽。当前功耗快照没有降速记录。这些事实只缩小本次采样条件下的方向，不能倒推为前批失败瞬间也相同。

## 进程来源与限制

只读宿主内存列表包括 VM PID 26633、Codex Renderer PID 3454／1339／4409，MEM 栏分别约 8075M／4383M／1904M／972M。MEM 与 CMPRS 口径存在重叠，不能把各栏相加当成物理内存用量或据此指定唯一肇因进程。

补采的一秒 CPU 窗口和 15 秒进程缺页增量均退出 0。后者使用本机 `man top` 定义的 delta mode，并关闭 framework 统计；仅观察，不改变业务执行。全局 swapins 与逐进程 pageins／faults 并非可直接逐项对应的数据，尚不能唯一归属换页源。初始 top 样本的进程 CPU 全为零，只使用第二份窗口核对 CPU；不将首次零值当作空闲证明。

前批 [Java 调度等待与助手诊断](litellm-helper-root-cause-scheduling-development-20261106.md)的 56.358511 秒 CPU／68.159158 秒排队事实保持；本批没有重新执行该场景，也没有把两个时段拼接为唯一根因。前批助手 SIGTERM 的唯一底层原因仍未证实。

## 保留与下一步

原始结果、派生核对及口径限制见[本轮证据说明](../../management/testing/results/litellm-resource-attribution-20261106-evidence/README.md)与[分层核对 JSON](../../management/testing/results/litellm-resource-attribution-20261106-evidence/resource-attribution.json)。旧三轮封存清单及引用原件保持只读；原 HEAD、暂存区、相关源码／构建产物、私有 config.toml 原字节保持。原 28 容器／8 运行实例的身份、镜像、状态、PID、端口和资源限制、48 卷名增量核对，没有应用或容器生命周期操作，零模型／业务／付费调用。

本轮得到的新依据是：当前宿主换页压力在验收拓扑之外也存在，且不能以 guest 内存尚空闲、CPU 配额计数为零或瞬时低负载认定宿主已有持续余量。下一步需要用户控制的资源释放或容量充足的隔离环境，再保持原期限做最小 Java／真实 Main 验证；满足新环境条件后才继续原双 Native／共享 Redis 完整祖先场景。现有授权内不停止原应用／容器，不调整或重启 Docker，不为当前环境加超时、重试或预热补丁。

开发无新增产品修复；本机祖先竞争、叶子隔离和双方原 Key/thread 同限额恢复仍未验；正式许可、CNY、生产矩阵、旧系统退出和发布门禁仍未完成。Tag writer 仅证据／提案、取消释放及 managed DELETE 不实施、多实例部署优化仍留在既有 Issue #8。

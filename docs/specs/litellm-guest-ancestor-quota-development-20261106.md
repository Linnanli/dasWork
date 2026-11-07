# Java 启动排障：Docker 父级 CPU 配额核对（2026-11-06）

当前结论：本轮观测的 Docker 共同父级没有 CPU 带宽上限、CPU 集合缩减或限流计数；原 8 个运行容器均位于该父级下。诊断容器自身的有限额对照产生了实际限流计数，确认采集能区分限流与未限流。前批 Java／助手失败的唯一根因仍未证明，未取得新的持续宿主资源余量，没有实施产品代码或原测试修补。

## 独立诊断与边界

独立 run ID `cc30b3b1`，驱动退出 0／6.544 秒。只从已缓存、固定 ID 的 Java JRE 基础镜像执行 `/bin/sh` 读取脚本，没有执行 JVM、Java 应用、Native、Desktop、业务或模型调用。运行前实际 workspace 二进制 `--version` 与 manifest 核对仍为 `0.158.0-alpha.2.1`。

本轮临时容器网络为 none，根文件系统及 cgroup 挂载均只读，移除全部 Linux capabilities，启用 no-new-privileges，无 privileged、宿主目录或其他可写挂载。仅为读取祖先树使用 host cgroup namespace；内存／swap 上限均为 32MiB、PID 上限 16、CPU 上限 0.25。限额只属于这个诊断进程，不是 Java／Native／原验收配置，更不是验收补丁。归属标签、镜像与 ID 核对后已删除该容器。

## 观测结果

| cgroup 层级 | CPU 带宽配置 | 限流次数／时间 | 有效 CPU |
| --- | --- | --- | --- |
| 本轮诊断叶子 | `25000 100000`，即本轮设置的 0.25 CPU | 18 次／1700895 微秒 | `0-7` |
| 共同父级 `/docker` | `max 100000` | 0 次／0 微秒 | `0-7` |
| VM cgroup 根 | 无 `cpu.max` 文件 | 0 次／0 微秒 | `0-7` |

共同父级的 `cpu.weight=100`、`cpu.idle=0`、`memory.max=max`；父级及根的 `cpu.stat.local` 限流时间也均为 0。8 个原运行容器的完整 ID 对应目录均在 `/docker` 下实测存在，不仅依赖 compose 的默认配置推测。

按 [Linux 官方 cgroup v2 定义](https://docs.kernel.org/admin-guide/cgroup-v2.html#cpu-interface-files)，`cpu.max` 是非根接口，根级缺少该文件不是把缺失值强行填成零。CFS 带宽限流统计属于自身 cgroup；诊断叶子有 18 次、父级仍为零是不同层级的真实结果，不能混算。

本轮可排除的是**观测时共同父级的 CPU 带宽限制和有效 CPU 集合缩减**。前批失败 Java 的 cgroup 已随清理删除，当时完整祖先树没有捕获，不能宣称已还原整个故障时段的配置。宿主／虚拟化争用、前批助手 SIGTERM 唯一原因仍未排除；也没有用新读数改写前批 Java 56.358511 秒 CPU／68.159158 秒排队的事实。

## 保留与当前阻碍

[本轮原件与边界](../../management/testing/results/litellm-guest-ancestor-quota-20261106-evidence/README.md)、[限定核对](../../management/testing/results/litellm-guest-ancestor-quota-20261106-evidence/ancestor-quota-qualification.json)分别保留原始输出、临时容器参数、限流对照、退出及删除记录。旧四份封存清单与引用原件保持只读；原 HEAD、暂存区、相关源码／构建产物、私有 config.toml 原字节保持。原 28 容器／8 运行实例的身份、镜像、状态、PID、端口和资源限制、48 卷名保持，无原应用／容器生命周期操作，零模型／业务／付费调用。

前批[宿主分层诊断](litellm-host-resource-attribution-development-20261106.md)已经确认，验收拓扑之外仍有明显宿主换页，guest 空闲不能证明宿主有持续余量。本轮排除了当前父级配额这一方向，但没有形成足以再次启动原完整场景的新资源条件或产品修复依据。资源释放／隔离环境选择尚待用户提供；现有授权内不停止原应用／容器或重启、调整 Docker。

下一步保持原测试、期限、断言、零重试：取得用户控制的资源释放或容量充足的隔离环境后，先最小 Java／真实 Main 验证，再执行原双 Native／共享 Redis 完整祖先场景。没有新条件前，不继续重复全局采样或整链等待，不通过预热、放宽期限或测试侧适配取得通过。

开发仅新增诊断／文档；本机祖先竞争、叶子隔离和双方原 Key/thread 同限额恢复仍未验；正式许可、CNY、生产矩阵、旧系统退出和发布门禁仍未完成。Tag writer 仅证据／提案、取消释放及 managed DELETE 不实施、多实例部署优化继续留在 Issue #8。

# LiteLLM Java 类加载与调度诊断（2026-11-06）

当前结论：本批两次独立启动诊断均退出 0。Java 单服务轮 cb5f4c96 在 48.124 秒取得 200；单 Native＋Java 轮 ded2fe85 在原就绪检查约 68.724 秒取得 200，原夹具的 Native 产物核对完成。类加载持续推进，后者实际 Java main TID=9 的早期窗口以 CPU 执行为主；宿主高负载在本轮 Java 容器启动前已出现。未确定此前超时的唯一原因，没有生产修复，没有登录、推理或祖先预算业务证据。正式及全包未完成。

## 开发与输入边界

仅新增证据目录内的诊断脚本和本文、更新四份当前入口文档。单服务轮复用既有测试 Dockerfile 和数据依赖，使用缓存基础镜像、核对容器内 JAR。单 Native 轮复用原 NativeSessionDeployment、严格 TLS、固定镜像与原始运行产物核对；只追加测试 compose 的类加载日志选项，在原 waitReady 返回或抛错后抓取关键证据。原断言、120 秒就绪检查、其余期限和零重试保持。

使用 JVM 原生类加载日志，读取逐线程 stat／schedstat／wchan、cgroup／guest PSI，并同步保留宿主 vm_stat。没有增加生产跨层接口、持久状态、数据库表或后台任务；没有新增 LLM client、绕过 app-server 或修改其源码。

两个入口实际运行前均核对 manifest 与 workspace 二进制为 0.158.0-alpha.2.1。实际容器 JAR 与 workspace SHA256 一致；单 Native 夹具内的原生核对通过，但未执行原双 Native 场景的 workspace／双方完整产物核对，不能混称。

## 本机结果

| 独立轮次 | 实际范围与结果 | 限制 |
| --- | --- | --- |
| cb5f4c96 | Java＋三个隔离数据依赖，退出 0／74.939 秒；Spring 37.088 秒、process 41.432 秒完成启动，HTTP 200 观测于容器年龄 48.124 秒 | 无 Native、前端或 Desktop；未采到 Java main 名称／nid，启动线程 TID=7 由同线程 LauncherHelper、Boot Launcher 和入口类日志推断 |
| ded2fe85 | 一个实际 Native＋Java／前端及原依赖，驱动退出 0／291.10 秒；Spring 61.071 秒、process 65.235 秒完成启动，原就绪检查返回约在容器年龄 68.724 秒；原 Native 夹具核对完成 | 只启动，不建组织／员工、不登录、不推理；不是双 Native／共享 Redis 业务验收 |

单服务轮有 22198 条类加载记录，其中启动线程 TID=7 为 17367 条。其首个 20.74 秒观察窗口 CPU 增量 19.377 秒、队列等待增量 0.529 秒；同线程连续类事件最大间隔约 1.818 秒。三个观察点宿主一分钟负载最高 9.087，换入约 84～97 MiB/s、换出约 13～239 MiB/s。可以排除本轮覆盖区间内持续卡在同一个类；换页存在本身不能证明就绪必然失败。

单 Native 轮关键采样有 22994 条类记录，实际 main TID=9 为 18708 条。早期 23.81／24.29 秒窗口分别增加 CPU 20.566／20.902 秒、队列等待 2.285／2.281 秒：CPU 约占 86%，队列等待约占 9.4～9.6%。53.34 秒的 main 快照为 RUNNABLE、CPU 46001.31 毫秒，顶帧为 ClassLoader.defineClass0／LambdaMetafactory。就绪后同一 OS TID 出现为 DestroyJavaVM，其 elapsed 5.47 秒是该 Java 线程生命周期的年龄，不能当作应用总启动时间。

schedstat 三字段分别表示 CPU 时间、就绪队列等待及运行次数，前两项单位为纳秒，解释依据为[Linux 内核文档](https://docs.kernel.org/scheduler/sched-stats.html#proc-pid-schedstat)。本机 enabled 标志读取未返回值且错误未保留，不能据此认定为 0；实际逐线程等待计数非零且增长。guest 计数无法衡量 macOS 换页或 Docker VM 的宿主调度，不能用较小的 guest 队列占比排除宿主压力。

单 Native 轮外层 67.71～140.69 秒的四份观察中，本轮 backend 均为 created／PID 0，宿主一分钟负载已最高达 189.092。该峰值不需要本轮 Java 启动；当时 Native 初始化、镜像／数据依赖准备及已有宿主工作并存，不能唯一归因于 Native。05:54:30 UTC 的宿主只读进程样本中 VirtualMachine 约 288% CPU、Codex Renderer 约 78%；这是同时存在的工作，非因果证明。后续 Native 进程采样时 Java 已运行，初始误写的“pre-Java”描述已纠正，原记录及说明保留。

两轮 cgroup 观察均未见 throttle 或 OOM kill。两轮的 Native、TLS、应用配置和宿主状态不同，不能按单变量实验推导性能差值，也不能拿成功轮替此前失败轮补认通过。

## 验证、保留及下一步

Python AST、单 Native 入口的有限 TypeScript／lint／用例发现、Node 配置语法均通过；未修改生产源码，无需重复未受影响的 Desktop 基线。首份版本预检中无效的自比较字段在执行前改为解析 manifest 版本对比实际二进制，初稿保留。单服务轮约 26 秒后下一次观察已就绪，先退出了循环，40／80 秒 SIGQUIT 分支未执行；限制保留，单 Native 轮已用关键抓取补齐实际线程身份。

HEAD、index 原字节、暂存条目、原 status 记录、相关源码／输入、私有 config.toml 原字节及模式、前批封存摘要保持；没有重置、清理、暂存或提交。原 28 个容器（8 个运行中）及身份／镜像／状态／PID／HostConfig.PortBindings、48 个卷名保持；两轮专属容器／网络／卷及单服务自建镜像已清理，不读取原卷内容。未重启 Docker、用户应用或原容器，未复制个人登录，零付费调用。

本批取得了新的启动依据和可复用的关键采样方式。后续以新目录／run ID 续验原双 Native／共享 Redis 场景时，保留原业务输入、断言和期限，针对第二员工登录保留 Main 请求分类及 Java 关键快照；不得把本批启动通过当作登录、祖先竞争、叶子隔离或双方原 Key/thread 恢复通过。若环境门未满足或启动再次失败，保留该失败点数据后停止，不重复整链等待。

Tag writer 仍仅留证／提案；取消释放及 managed 凭据 DELETE 修复未实施。统计来源、生产故障矩阵、旧系统退出及正式许可／CNY／发布门禁仍按现行计划，未因本批诊断改变状态。此前结论见[前批登录隔离记录](litellm-peer-login-isolation-development-20261106.md)。

原始日志、输入、两轮独立结果及限制见[证据入口](../../management/testing/results/litellm-java-classload-scheduler-20261106-evidence/README.md)，最终以[一次封存清单](../../management/testing/results/litellm-java-classload-scheduler-20261106-evidence/final-acceptance.json)为准。

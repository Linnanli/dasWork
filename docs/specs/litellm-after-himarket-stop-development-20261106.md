# HiMarket 停用后的最小启动与登录隔离（2026-11-06）

历史记录：以下仅解释本文件原独立轮次；当前状态以[Docker 4GiB 后续验](litellm-docker4g-startup-login-development-20261106.md)为准。
当前结论：用户已停止全部 HiMarket 服务，本批没有重新启动它们。最小 Java 环境在原 120 秒内于 56.853 秒返回 200，但随后独立单 Native 登录隔离轮仍在原 Java 就绪检查 120000ms 后收到 502，未进入 Desktop 或登录测试体。宿主压力仍存在，不能将 HiMarket 认定为唯一根因，也不能宣称资源阻塞已解决。原双 Native 祖先预算场景未启动。

## 本机观察

| 独立轮次 | 范围与结果 |
| --- | --- |
| `d426e69a` | Java、PostgreSQL 和两份原有必要用途的 Redis；无 Native、前端或 Desktop。退出 0／110.465 秒；Java 56.853 秒取得 200，相同 JAR、319 个依赖及 1317 个应用文件核对通过。 |
| `8f3fb66a` | 一个真实 Native 与既有管理链，计划两个真实 Main 登录、无推理；退出 1／315.05 秒。原 JUnit 一个失败、零跳过，就绪 120000ms 后仍 502。测试体、Desktop、登录和模型请求均未进入。 |
| `0c0e6bd9` | 仅准备原双 Native 场景入口；单 Native 前置失败，未执行 Playwright 或 Docker 变更，不计验收轮次。 |

最小轮使用当前测试 Dockerfile 的解包入口，没有 JFR；仅保留原有类加载观测。登录隔离轮复用此前同一诊断用例和模型准备代码，原登录 20 秒、凭据 READY 30 秒、后端就绪 120 秒及零重试保持。未添加产品修复、延时、预热、跳过或测试侧业务适配。

登录隔离轮 Native 在约 158.02 秒的普通采样中首次显示 healthy；这是观察时间，不是精确启动耗时。Java 随后仍未能在原期限就绪，最后保留的 Main 栈为 RUNNABLE，elapsed 106.04 秒、累计 CPU 75.15630 秒，位于 Jetty 类初始化及既有 TLS transport 构造链；单份栈不能证明该方法自身有缺陷或卡死。此次临界观察未赶上 Java 清理，未取得新的 Main 调度计数，不将前批计数挪作本轮证据。

本轮宿主一分钟负载采样最高约 345.352。一次运行中 guest `MemAvailable` 约 5.932GiB，该 Native 容器的 OOM 及 CPU 自身限流计数为 0；它不覆盖宿主或祖先层。稍后宿主采样显示 16GB 接近用满、压缩器约 8.8GB，且仍有逻辑换入／换出；该宿主快照晚于 Java 清理，不冒充失败瞬间。原始换页间隔和时间边界保存在[同轮限定核对](../../management/testing/results/litellm-login-after-himarket-stop-20261106-evidence/same-round-qualification.json)。逻辑换页不等于物理磁盘吞吐，进程 MEM／CMPRS 不相加为物理内存。

登录基础设施启动期间另执行了已准备观测器的 TypeScript 检查，退出 0；其并发开销如实保留，不将本轮作为纯粹单变量性能对照。当前排除的是“仅停用 HiMarket 即足以解除该环境阻塞”，尚未唯一定位争用进程或证明降低 Docker 内存额度必然修复。

## 保留与下一步

原 28 个容器在本轮开始时均未运行。两次实际运行只创建各自归属标签的资源，结束后原容器身份／镜像／状态／PID／端口和 48 个卷名保持，专属容器／网络／卷已清空。HiMarket 没有被启动，也没有为了保留其不需要的数据而创建备份；原磁盘数据本批没有清理。

HEAD、暂存区、3316 个相关源码／构建输入及本轮入口时的私有配置 SHA、大小、0600 模式保持。私有配置在本轮入口已不同于前批记录，未读取到输出、复制个人登录或回写前批字节。运行前实际 workspace 二进制与 manifest 均为 `0.158.0-alpha.2.1`，保留原二进制 SHA 核对。

下一步建议以 Docker VM 内存约 8GiB → 4GiB 做独立环境对照，CPU、原场景与期限保持；已只读确认 HiMarket 八个与旧 k3d 两个容器配置自动重启；获准后须先禁用这十个已停容器的自动启动并保存前值，避免重启带起无关服务，再最小 Java／Main，取得通过依据后才启动原祖先场景。这需要用户对 Docker 设置变更和 Docker 重启的单独授权，本批仅提出方案，没有改设置或重启。[Docker 官方资源设置](https://docs.docker.com/desktop/settings-and-maintenance/settings/)明确该内存额度属于 Linux VM；4GiB 为本次拟验证值，不是官方保证或验收通过条件。

- 开发：仅诊断、观测及文档，没有产品或原验收代码修改。
- 本机：最小 Java 通过；单 Native 登录隔离在准备阶段失败，原祖先竞争、叶子隔离及双方原 Key/thread 恢复仍未验。
- 正式：企业许可、实际 CNY、生产故障矩阵、旧系统退出和发布门禁仍未完成。
- 阻碍：宿主持续内存／换页压力，下一项 Docker 设置／重启对照待授权；不重复同条件整链。Tag writer 仅证据／提案，取消释放及 managed DELETE 不实施，部署优化仍留在 Issue #8。

原件：[最小 Java](../../management/testing/results/litellm-after-himarket-stop-20261106-evidence/README.md)、[单 Native 登录隔离](../../management/testing/results/litellm-login-after-himarket-stop-20261106-evidence/README.md)、[未启动的祖先场景](../../management/testing/results/litellm-ancestor-after-himarket-stop-20261106-evidence/not-started.json)。各轮独立解释，不拼接为整链通过。

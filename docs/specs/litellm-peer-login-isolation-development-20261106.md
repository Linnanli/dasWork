# LiteLLM 第二员工登录隔离诊断（2026-11-06）

当前结论：本批仅补测试观测能力及启动失败证据。单 Native 轮 `a2dce4b8` 后端在原 120 秒就绪检查仍为 502，驱动退出 1（255.72 秒），未进入测试体、未启动 Desktop、未发送登录请求。第二员工登录、祖先预算竞争、叶子隔离及双方原 Key/thread 恢复仍未验；唯一根因未证，正式及全包未完成。

## 本批开发与边界

新增测试夹具 [native-login-diagnostics.ts](../../management/frontend/tests/fixtures/native-login-diagnostics.ts)，通过 Playwright 在实际 Electron Main 中包装原有 fetch，仅观测四个固定登录/会话端点的 START、ABORT、HEADERS、FETCH_ERROR 分类和时间。保留原请求、响应和异常，不读取凭据、headers、响应体，不增加请求、期限、重试或补发。业务仍由既有 Main／Java／Native 链负责；该夹具不承接业务规则。

证据目录内的隔离入口复用现有部署、模型配置和实际 Desktop 启动方式，计划验证两个员工登录，无模型推理。仅有一个 Native，因此其成功也不能替代原双 Native／共享 Redis 祖先场景。本轮准备即失败，Main 观测器的运行行为尚未验证。新增观测所需的接口均为测试进程内接口，无生产跨层接口、持久化状态或后台任务。

有限范围 TypeScript、目标 lint、单用例发现、Python AST 和配置语法检查通过。最初静态检查失败及修正前输入保留，实际执行输入另有快照。不修改生产代码，不重复未受影响的 Desktop 基线。

## 本机证据

| 独立轮次 | 实际结果 | 适用范围 |
| --- | --- | --- |
| `a2dce4b8` | 原就绪检查 120 秒后 502，驱动退出 1／255.72 秒 | 测试体未进入；完整运行产物核对未到达，无登录或预算业务证据 |
| `5b697f66` | 同一缓存 Java 基础镜像裸 JVM 探针退出 0／2.018 秒，原 10 秒上限 | 无 JAR、数据库、Redis、Native、Desktop 或网络；清理后独立执行，不是同负载对照，不能证明应用可就绪 |

失败轮两份 Java 主线程快照分别为 elapsed 50.13／99.86 秒、CPU 39906.52／64531.28 毫秒，均 RUNNABLE，顶帧为 `ClassLoader.defineClass1`；相隔 49.73 秒增加 24.62 秒 CPU。首份下层涉及 `DefaultIdentifierGenerator` 初始化，第二份有嵌套类加载。这只证明采样时正在定义类且主线程有 CPU 进展，不能认定同一个类卡死、DNS 等待或 MyBatis 算法故障。

六份进程／cgroup 样本中 `throttled_usec`、`oom_kill`、进程 `VmSwap` 均为 0；RSS 为 157760→728824 KiB（约 154→712 MiB）。宿主一分钟负载最高 183.597，同步窗口换入约 126～257 MiB/s、换出约 89～266 MiB/s。宿主换页与 Java 启动慢同时存在，但尚无主线程实际调度统计，不能据此确定唯一原因或调整堆参数。失败后的只读调度采样已找不到本轮运行中的 backend，未取得数据，限制原样保留。

本批明确缩小的范围：

- 无 Desktop 客户端也复现本轮启动失败，Desktop 不是必要条件。
- 当前 Dockerfile 用 COPY 将 JAR 放入镜像，部署 override 链没有 JAR 宿主绑定挂载；不能归因于宿主 JAR bind。此为输入布局核对，不冒充未到达的完整产物核对。
- 宿主和 Docker 为 x86_64，缓存 Java／Native 镜像为 amd64，没有本批跨架构模拟条件。宿主附加 ARM/Rosetta sysctl 在 Intel 上返回未知 OID，原退出 2 与有效架构字段均保留。
- 清理后裸 JVM 可在 2.018 秒启动；后续定位重点仍是应用类加载与运行时调度，不能用该独立探针否认失败轮宿主压力。

## 保留与验收状态

运行前核对 workspace 实际 Codex 二进制与 manifest，均为 `0.158.0-alpha.2.1`。原私有 config.toml 原字节及模式、HEAD／暂存基线、相关源码输入和既有证据封存摘要保持；未重置、清理、暂存或提交。原 28 个容器（8 个运行中）的身份、镜像、状态、PID 和 HostConfig 端口绑定及 48 个卷名保持；两轮专属资源均已退出／清空。

严格 TLS、合成测试许可及价格，不调用付费模型、不共享切换，不重启 Docker、用户应用或原有容器。Tag writer 继续仅保留证据和提案；取消释放及 managed 凭据 DELETE 修复仍未实施。此前独立成功／失败范围见[前批同步启动诊断与祖先续验](litellm-java-startup-profile-and-ancestor-development-20261106.md)，不合并轮次认定整链通过。

下一步是使用新目录、新 run ID 做 Java 单服务的有界类加载进度及实际主线程调度采样，区分持续类加载、调度等待与外部等待；取得新依据后再决定登录隔离及原双 Native 场景的续验。保持原断言、期限、零重试，不重复同样的整链等待。

原始 JUnit、线程／换页采样、输入快照、失败静态检查和保留核对见[本批证据](../../management/testing/results/litellm-peer-login-isolation-20261106-evidence/README.md)；最终摘要见[封存清单](../../management/testing/results/litellm-peer-login-isolation-20261106-evidence/final-acceptance.json)。

# Java 解包启动修复及原祖先场景续验（2026-11-06）

当前结论：测试镜像采用前批已实测的 Spring Boot 解包入口后，本轮 `49bd7157` 越过原 Java 启动及两名员工登录检查，进入原双 Native／共享 Redis 祖先预算用例；整轮仍失败。两个实际后端实例分别约 63.391 秒、38.884 秒通过原就绪检查，两个真实 Desktop 的登录 HTTP 200 回执分别为 2.944 秒、1.285 秒。共同祖先竞争请求提交后，原 30 秒内未找到匹配的 `turn/started`，驱动退出 1／715.46 秒，外层 728.40 秒。祖先竞争、叶子隔离及双方原 Key/thread 的同限额恢复未验收通过，正式验收未完成。

[证据入口](../../management/testing/results/litellm-java-extracted-startup-ancestor-20261106-evidence/README.md)。前批 [CPU 热点与解包对照](litellm-java-cpu-hotspot-development-20261106.md)是本次改动依据；不使用前批或失败清理后的请求补认本批预算通过。本批不处理 LiteLLM 多实例部署优化。

## 开发改动

仅修改 `management/testing/Dockerfile.backend`：构建时调用已随原 JAR 提供的 `-Djarmode=tools … extract`，启动 `/app/extracted/app.jar`。该文件与前批成功轮 `e9a97b98` 的实际诊断 Dockerfile 字节一致；缓存 JRE image ID、业务 JAR SHA 保持。继续保留原 `/app/app.jar`，供现有产物核对及测试工具读取。解包增加镜像内一份代码／依赖内容，属于测试启动修复的成本，未改生产打包或部署。

复用官方解包能力，不新增 Java 启动器、业务层、持久状态或回退链。原类和资源、依赖集合及顺序均核对；没有更改认证、预算、Tag 路径或模型请求规则。没有修改生产 Java／Desktop／AI-free client／app-server，也没有重新编译业务 JAR、Desktop 或前端产物。

证据目录内的运行核对器补充实际解包文件检查，避免只核对仍保留在镜像中的原 JAR。原 1,916 份相关源码和 569 份运行产物同轮封装／复核保持；原四份场景及已有登录观察 helper 的输入不变。原断言、120 秒后端就绪、30 秒请求开始等待、Main HTTP 期限、零重试与零跳过均未放宽。

## 本机已取得的事实

| 项目 | 本轮事实 |
| --- | --- |
| 固定 runtime | workspace 实际 `codex-cli 0.158.0-alpha.2.1` 与 manifest 匹配，实际 SHA 核对；固定 Native image ID 保持 |
| 首次 Java | Spring 54.674 秒／进程 58.161 秒；原就绪检查返回后的观察点为 Java 年龄 63.391 秒 |
| 原夹具重建的 Java | Spring 34.690 秒／进程 36.990 秒；就绪观察点 38.884 秒，原流程随后再次检查仍通过（43.005 秒） |
| 运行产物 | 首个后端、前端、两个实际 Native 的完整核对退出 0；原夹具重建后仅对变化的后端增量核对，同样通过 |
| 解包内容 | 两个后端的实际命令均为 `java -jar /app/extracted/app.jar`；各 319 个依赖及 1,317 个应用类／资源与原 JAR 字节匹配；Main-Class、Class-Path 集合及顺序与原索引匹配 |
| 业务准备 | 七份主体均 VERIFIED；两名员工分别使用真实 Desktop，各自首个 app-server 回合 completed；兄弟部门的直属 Team 和完整三级 Tags 检查完成 |
| 登录观察 | 两个 `/desktop/auth/login` Main START→HEADERS 均 200，2.944 秒、1.285 秒；不是完整用户感知登录耗时，也不是普遍延迟保证 |
| 原祖先场景 | 发送竞争请求后在原 30 秒 `send` 谓词失败，未记录双方 Native 关键窗口到达及 pipeline 结果，不接受预算业务 |

这是单个独立轮次内的启动和登录事实，不证明此前登录慢的唯一原因或所有环境已稳定。宿主一分钟负载本轮约 11.05～205.86，仍有压力变化；未重启 Docker、用户应用或原有容器。

## 新失败的边界

原失败在 `native-multi-two-user-budget.ts:92`，来自 `native-multi-reservation-race.ts` 对两侧 `send` 的调用：测试提交后，在 30 秒内未找到新的 inbound `turn/started` 且 thread 匹配的事件。不能将其改写成预算超限拒绝失败，也不能用最终存在 `turn/started`／`completed` 的事实补认原期限通过。

最终每个客户端各 19 条协议事件，低于观察器 200 条上限，已排除缓冲饱和／截断这一解释。原协议事件只保留方向、方法和 thread/turn ID，缺少逐条墙钟时间，尚不能区分原 30 秒窗口中的真实启动延迟与事件接收／截取问题。没有根据此失败修改产品逻辑或放宽断言。

失败收尾的原 API 已将共同祖先 Budget 恢复为原 `1`，原 Budget ID／周期／重置点保持，原 Key 摘要及 Java 会话快照保持。两笔后续网关 200 开始于恢复额度之后，属于失败清理时段的流量，全部排除出竞争、叶子隔离和同限额恢复验收。`race.accepted=false`，关键到达／原 pipeline 事实缺失；叶子前置计数中一侧为 null 的原值也保留，未补写为通过。

末段有一次 `CalledProcessError` 观察失败（约 697.37 秒），原样保留；没有因此重启或重跑。原 JUnit 为一个失败用例、零跳过。通用只读复核通过只表示源码／产物和资源保持，不表示业务通过。

## 验证与保留

- Python 诊断／核对脚本 AST、解包布局与前轮实测 Dockerfile 对照、实际两次后端及双 Native 产物检查、原独立整链运行和同轮只读复核完成。新文档链接／差异检查完成；没有重复未受影响的 Desktop 或管理端完整基线。
- 原 HEAD、index／暂存条目、相关未暂存与未跟踪输入按增量基线保留；私有 `config.toml` 只核对 SHA／大小／权限，不复制其内容。前批封存清单保持原字节。
- 原 28 个容器／8 个运行及 PID／HostConfig 端口、48 个卷名保持；本轮专属容器／网络／卷清空，两份 Desktop 和实际 app-server 进程退出，零付费调用。

下一步先针对“竞争提交到 `turn/started`”增加最小、有时间戳的阶段证据，保留原 30 秒期限和关键原生预算窗口条件；取得新的原因或修复依据后才执行新的原场景。不重复 Java 启动等待，不改多实例部署方案，不把本批部分成功或清理流量拼成整链通过。

Tag writer 仍仅留证／提案；取消后预占释放、managed 凭据 DELETE 未实施；搜索／多代理／Apps 专项及部署优化保持现有 issues。完整统计来源、生产故障矩阵、旧系统退出、正式许可／CNY／发布门禁仍按现行计划开放。

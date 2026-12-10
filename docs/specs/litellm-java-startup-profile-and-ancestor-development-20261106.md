# LiteLLM 同步启动诊断与祖先场景续验（2026-11-06）

当前结论：单 Native 最小组织轮 `c9a33415` 退出 0，Java 在 54.767 秒完成启动，组织 VERIFIED、两个写入步骤 OBSERVED。依据这份新业务证据及原环境门，新双 Native 原场景 `cd04e749` 已越过 Java 就绪、七份主体观察、模型授权和首个真实 Desktop/app-server 请求，但第二员工登录后等待凭据 READY 在原 30 秒期限失败，驱动退出 1（733.79 秒）。祖先竞争、叶子隔离及双方原 Key/thread 恢复仍未验；本机完整场景、正式及全包均未完成。

## 开发与验收边界

本批只补诊断／测试证据和文档，没有修改生产业务、协议、JAR/dist、Native 镜像或共享配置。原业务测试只将 `nativeMultiAncestorRace` 纳入既有步骤观察保存条件，在原 VERIFIED 断言之前保留 subject/steps；没有改断言、期限、重试、跳过或业务请求，见[可逆改动记录](../../management/testing/results/litellm-java-startup-correlated-profile-20261106-evidence/ancestor-observation-edit-receipt.json)。

两轮分目录、分 run ID；单 Native 最小成功只构成执行双 Native 的新依据，不替代双 Native 验收。旧 `bc2b13b7` 的就绪失败和 `8e19f0b8` 的组织 PLANNED 保持各自历史范围；旧证据未改写。双 Native 仍使用测试 JAR、固定双 worker／共享 Redis、严格 TLS、模拟许可与合成上游／价格、零付费，不代表生产多节点或正式 CNY 证据。

## 本机最小诊断

[单 Native 原始 JUnit](../../management/testing/results/litellm-java-startup-correlated-profile-20261106-evidence/junit.xml)、[回执](../../management/testing/results/litellm-java-startup-correlated-profile-20261106-evidence/provision-proof.json)及[同轮复核](../../management/testing/results/litellm-java-startup-correlated-profile-20261106-evidence/round-review.json)：驱动 189.9 秒，创建 201／234 ms、初始化 202／1916 ms、查询 200／57 ms；CREATE_BUDGET、CREATE_ENTITY 均 OBSERVED，主体 VERIFIED。该轮没有 Desktop/app-server 或模型调用。

[同步分析](../../management/testing/results/litellm-java-startup-correlated-profile-20261106-evidence/correlated-profile-review.json)对应原始线程栈、cgroup／guest PSI 和 `vm_stat`：Spring 48.683 秒，进程 54.767 秒。主线程在 50.82 秒时累计 CPU 43.568 秒，RUNNABLE，位于 Spring AOP 匹配；五个 cgroup 样本没有 CPU 配额节流或 OOM kill。一分钟宿主负载最高 12.789，但同轮换入约 28～157 MiB/s、换出约 37～179 MiB/s，仍成功启动，排除了“存在换页就必然启动失败”的判断，未证明旧失败的唯一原因。

第二份栈中的 DestroyJavaVM elapsed 37.62 秒是该线程年龄，不能当作 JVM 启动耗时；`/proc/1/task/1/stat` 属于 launcher，不能和 Java main 的 CPU 混算。单个 AOP 栈也不足以授权或证明需要改 AOP 实现。

独立只读预算探针因诊断体误用 `budget_ids` 返回实际 422，独立组织读取 200；原 Java 使用正确 `budgets`，预算写入／读回 200。执行版已保存在 `executed-input-snapshot/`；[执行后修正](../../management/testing/results/litellm-java-startup-correlated-profile-20261106-evidence/post-run-observer-contract-fix.json)只修诊断字段并通过限定类型检查，未补发、未重跑，不把原 422 写成通过。

## 双 Native 原场景与当前阻碍

[新运行条件](../../management/testing/results/litellm-multi-ancestor-race-after-profile-20261106-evidence/verified-new-launch-condition.json)核对最小回执和资源清理；30 秒三点负载及原 60 秒／门槛 16 的启动门通过，没有放宽。运行前分别核对 manifest 与实际 workspace 二进制 `0.158.0-alpha.2.1`，SHA 为 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`。

[双 Native 同轮复核](../../management/testing/results/litellm-multi-ancestor-race-after-profile-20261106-evidence/round1-review.json)确认实际运行产物核对退出 0，1915 份源码／569 份产物与本轮执行基线一致。原始业务 [JUnit](../../management/testing/results/litellm-multi-ancestor-race-after-profile-20261106-evidence/multi_native/native-round1-junit.xml)仍失败，不能将产物核对通过写成场景通过。

本轮七份主体观察全部 VERIFIED，写入步骤全 OBSERVED；首个真实 Desktop/Main/preload/Renderer/app-server 请求完成，原版本及二进制一致、旧链路零写入。第二客户端已启动，但在 `native-multi-two-user-budget.ts:65` 等待 `modelCredential.state` 时收到 undefined，原 30000 ms 超时；界面显示 SERVICE_UNAVAILABLE 对应的公开提示，第二客户端未到 app-server/helper 事件。祖先 `requests` 与 `adjustments` 均为空，没有进入关键竞争、叶子隔离或双方恢复。

[失败检查点复核](../../management/testing/results/litellm-multi-ancestor-race-after-profile-20261106-evidence/failure-checkpoint-review.json)及失败后及时保留的专属脱敏日志显示：第一次 Java Desktop 登录耗时 2796 ms；第二次从 05:07:23.455Z 到 05:08:25.394Z，Java 报告 62020 ms，Native 在 05:08:24.091Z `/key/generate` 200，随后 `/key/list` 200。现有 Main `AuthService.request` HTTP 期限是 20000 ms，未修改。这支持“登录服务端完成晚于客户端期限”的时间解释，但没有直接保留 Main 本次 fetch 的失败原因或服务端逐阶段线程栈，不能认定精确中断点或唯一 CPU／换页／网络根因。

双 Native 首次就绪约在外层 218.02 秒被观察到；该时钟包含创建其他夹具。价格夹具原有的专属后端重启另有 Spring 57.172 秒／进程 62.063 秒记录，不能与首次启动拼成一条时长。首次 main 栈 64 秒累计 CPU 48.954 秒，位于 Spring bean 反射构造；后续一分钟负载最高 335.461，高负载与失败同轮存在，因果仍未证。

下一步以新目录最小隔离第二员工登录，保留 Main 登录／交付的脱敏分类和检查点耗时、Java 同步处理线程及 Native 调用边界；先区分延迟所在，再决定修复。取得修复或可验证新依据前，不重复整条祖先场景，也不增加期限、重试、补发或跳过。迟到 Key 不触发未授权的 managed 凭据 DELETE 修复。

## 验证、保留与正式范围

原业务测试的 typescript 与目标文件 lint 退出 0；执行后诊断字段修正的限定类型检查退出 0。两套诊断 Python AST、用例发现及配置语法通过。没有生产、Desktop 跨模块、协议或发布代码改动，不重复未受影响的完整应用基线。

[资源同字段复核](../../management/testing/results/litellm-java-startup-correlated-profile-20261106-evidence/combined-resource-preservation-recheck.json)确认原 28 容器／8 运行及身份、镜像、PID、端口保持，48 个卷名保持，两轮专属容器／网络／卷清空；双方测试 Desktop 和 app-server 进程退出。首次合并资源核对误把 NetworkSettings.Ports 对比 HostConfig.PortBindings，其 false 原输出保留；用原基线字段复核通过，不是原资源变更。未对原卷内容做哈希，不扩大保留结论。

原 HEAD、暂存区原字节、相关输入／产物、旧私有 config.toml 原字节摘要和 0600 权限按增量核对；四个状态入口和本批一行测试改动均有原文与可逆记录，无暂存、提交、清理或重置。[统一最终清单](../../management/testing/results/litellm-java-startup-correlated-profile-20261106-evidence/final-acceptance.json)分别接受诊断和失败证据收口，祖先业务／正式／全包为 false。

Tag writer 只保留证据和提案，不实施 C、不再询问；取消预占释放与 managed 凭据 DELETE 不实施未授权修复；旧 failed/systemError 不重开。其余统计来源、生产故障矩阵、旧系统退出、正式许可／CNY／发布门禁按现行计划开放，搜索、多代理和 Apps 留在既有 issues。没有付费调用、共享切换、个人登录复制或 Docker／用户应用／原容器重启。

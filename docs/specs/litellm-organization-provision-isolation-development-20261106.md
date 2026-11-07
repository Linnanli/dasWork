# LiteLLM 组织初始化最小隔离诊断（2026-11-06）

当前结论：新单 Native 轮 `bc2b13b7` 在原 120 秒后端就绪检查仍收到 502，驱动退出 1（含观察、清理共 289.56 秒），组织初始化用例体未进入，没有发送组织创建／初始化请求，也没有 `subject/steps` 回执。单个健康 Native 已能复现就绪超时和高负载，排除了“必须两个 Native 才会复现”的条件；唯一根因仍未证。祖先预算竞争、叶子隔离和双方原 Key/thread 恢复仍未验，正式／全包未完成。

## 开发与证据边界

本轮只增加独立诊断脚本、证据和文档，没有生产源码、协议、业务测试输入、JAR/dist、原生镜像或共享配置改动。诊断复用现有 `NativeSessionDeployment` 的单 Native、严格 TLS、测试许可模拟及原 Java/PG/Redis 夹具，不启动 Desktop/app-server、不进行模型调用。准备执行的是一次组织初始化及立即只读观察，不增加重试、reconcile、补发或等待成功；它不替代原双 Native／共享 Redis 祖先预算场景。

[准备记录](../../management/testing/results/litellm-organization-provision-isolation-20261106-evidence/preparation.json)保留本轮原暂存区、Git 状态、25 份相关输入和前批封存清单摘要。[版本预检](../../management/testing/results/litellm-organization-provision-isolation-20261106-evidence/local-runtime-preflight.json)核对 manifest 与 workspace 实际二进制为 `0.158.0-alpha.2.1`，二进制 SHA 为 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`；这不是实际 app-server 启动或 thread 通过。私有 config.toml 只保存摘要和权限元信息，不复制内容或个人登录。

前批 [Java 隔离及双 Native 续验](litellm-java-startup-isolation-and-ancestor-development-20261106.md)保持独立原结论：`eb552531` Java 隔离在 67.9 秒就绪；`8e19f0b8` 双 Native 越过就绪并通过完整产物核对，但组织仍为 `PLANNED`。本轮失败不能改写这些前批结果，也不能把前批产物核对当作本轮核对已通过。

## 本机实际结果

[启动门](../../management/testing/results/litellm-organization-provision-isolation-20261106-evidence/environment-launch-gate.json)首个一分钟负载为 5.82，低于原门槛 16；未延长 60 秒启动窗口。Playwright 零重试；后端 120 秒、API 60 秒、worker 480 秒及原测试上限 900 秒均保留。

[原始 JUnit](../../management/testing/results/litellm-organization-provision-isolation-20261106-evidence/junit.xml)及[复核](../../management/testing/results/litellm-organization-provision-isolation-20261106-evidence/round-review.json)确认：单 Native 固定镜像实际健康；后端就绪断言期望 200、实际 502，120000 ms 超时。员工激活、组织请求、步骤观察、预算业务均未进入。本轮没有到达夹具末尾的完整运行产物核对，不将输入哈希／镜像固定检查写成运行核对通过。

[普通资源采样](../../management/testing/results/litellm-organization-provision-isolation-20261106-evidence/resource-samples.json)间隔约 20～30 秒，宿主一分钟负载最高 289.61。保留的 5 份 Java cgroup 样本没有 CPU 配额节流或 OOM kill；这不能排除宿主换页。最新后端日志只采到后续 MPJ 框架注册，尚不是完整最终日志。清理期间另有一次 `CalledProcessError` 观察异常，保留为观察与清理竞态，不覆盖原就绪断言失败，也不因此重启用例。

## 新环境证据与限制

[清理后宿主采样](../../management/testing/results/litellm-organization-provision-isolation-20261106-evidence/host-pressure-after-cleanup.json)记录 16 GiB 物理内存、交换区已用 9364.50 MiB、内存压力等级 1、查询空闲 54%；独立一秒磁盘样本约 824.27 MB/s。进程统计只读状态和名称，没有读取参数或个人内容；当时 Docker 资源已清理，未取得该时点的本轮容器 stats，不补造。

[20 秒换页增量](../../management/testing/results/litellm-organization-provision-isolation-20261106-evidence/host-paging-window-after-cleanup.json)以原始 `vm_stat` 页计数和 4096 字节页换算：两段换入分别 87.575、43.168 MiB/s，换出分别 39.186、43.061 MiB/s。因此可确认该清理后窗口仍有实际换页，不能仅用较低 CPU 负载门、空闲内存百分比或历史交换区占用判断环境已稳定。

这些指标采于清理后，没有与原生 HTTP 失败或 Java 主线程延迟逐时关联；不能证明换页就是旧 502 或 `PLANNED` 的唯一根因，也不能认定某个用户应用负责。本轮没有停止用户应用、改内存设置或重启 Docker／原容器。

下一步先在新的最小诊断中同步保留 Java 主线程／启动阶段与宿主换页增量，区分原生配置启动工作、CPU 和宿主资源延迟；取得修复、实际环境变化或可区分原因的新证据前，不重复业务整链。组织初始化回执用例已备好，但本轮未验，后续仍需在可验证条件下执行。不得以增加等待、放宽断言／期限／重试或跳过解决。

## 验证与保留

[执行时输入](../../management/testing/results/litellm-organization-provision-isolation-20261106-evidence/execution-inputs.json)及 `executed-input-snapshot/` 保留实际脚本原字节。首次发现检查因诊断目录缺少 ESM 边界失败；补充局部 `package.json` 后发现通过，未启动额外 Docker 轮次。收尾类型检查发现日志回调参数缺少显式类型，原执行版和失败输出保留；修复仅增加被 TypeScript 擦除的参数标注，限定类型检查退出 0，没有重跑业务，也没有改写原失败。

[资源核对](../../management/testing/results/litellm-organization-provision-isolation-20261106-evidence/resource-preservation-check.json)确认原 28 容器／8 个运行及 PID／端口保持，48 个卷名保持，本轮容器、网络、卷清空。本轮采用相关文件、原暂存字节、私有配置摘要及文档原文可逆核对，不重扫全部历史；生产和原业务输入未变，不重复未受影响的应用全量基线。[最终封存清单](../../management/testing/results/litellm-organization-provision-isolation-20261106-evidence/final-acceptance.json)只接受诊断证据收口，`businessAccepted=false`、`formalAcceptance=false`、`goalComplete=false`。

Tag writer 继续仅证据／提案，不实施 C、不再询问；取消预占释放和 managed 凭据 DELETE 不实施未授权修复；旧 failed/systemError 关闭不重开。其余来源统计、生产故障矩阵、退出、正式许可／CNY／发布门禁仍按现行计划开放。零付费，无共享切换，不扩大搜索、多代理或 Apps 专项范围。

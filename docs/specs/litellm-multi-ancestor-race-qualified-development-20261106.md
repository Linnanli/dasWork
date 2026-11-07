# LiteLLM 祖先预算联验与完整产物核对（2026-11-06）

历史记录：以下仅解释本文件原独立轮次；当前状态以[Docker 4GiB 后续验](litellm-docker4g-startup-login-development-20261106.md)为准。
当前结论：本批独立第 1 轮 `4c8b7bc3` 驱动退出 1，484.96 秒；后端就绪检查在 120000ms 内持续未达到 200，末次收到 502，用例未进入预算业务。简化后的完整运行产物核对同轮退出 0，但祖先预算竞争、叶子隔离及双方原 Key/thread 恢复仍未验。正式验收和 LiteLLM 全包未完成。

## 开发交付与输入

继续使用[原祖先预算场景](litellm-multi-ancestor-race-development-20261106.md)和[前批独立两轮](litellm-multi-ancestor-race-acceptance-development-20261106.md)后的核对器，不改变四份测试输入、断言、重试、业务期限或跳过。两个真实 Native、共享 Redis、不同直属 Team/叶子 Tag、共同祖先预算的目标保持。没有生产业务、Java、Desktop、原生预算或 TLS 源码改动，未重新编译 Desktop、Java 或前端，也未构建新的 Native 或生产镜像；原测试夹具仍执行 `compose up --build`，由测试 Dockerfile 封装现有 JAR/dist，不将测试封装冒充生产构建。

[准备记录](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/preparation.json)核对前批封存清单内 457 份文件及其最终 manifest，四份场景输入与前批原始封存一致。复用已独立验证的 `importlib.metadata` 分发路径读取，完整包导入不再仅为取得 `proxy_server.py` 路径而额外执行；期望文件及 SHA 比较保持。另将只读专项验收器的 TLS 日志选择改为当前轮参数，避免后续轮次读取第 1 轮日志；见[轮次范围核对](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/verifier-round-scope-qualification.json)。没有新增业务层、接口、持久状态或降级。

## 本机环境与实际结果

[Docker 预检](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/docker-preflight.json)服务端约 0.075 秒响应，固定 Native 镜像实际 ID 为 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`；原基线为 28 个容器、8 个运行、48 个卷。[本机版本检查](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/local-runtime-preflight.json)确认 workspace 二进制与 manifest 同为 `0.158.0-alpha.2.1`，SHA 为 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`；版本命令退出 0，原沙箱 PATH 别名警告保留。本轮未到 thread/turn，不以版本探针冒充实际推理。

工作区初始哈希核对后宿主负载上升，先完成短时观测；[启动门](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/environment-launch-gate.json)在一分钟负载不高于 8 核的两倍时才启动当前用例。这个有界启动前检查没有延长测试期限。严格 TLS 和 OpenSSL 3.6.2 的实际日志保留；模拟企业许可、合成上游，零付费调用，未切换共享部署或重启用户应用。

本轮原始证据以[驱动元数据](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/multi_native/native-round1-meta.json)、[原始 JUnit](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/multi_native/native-round1-junit.xml)和[同轮复核](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/round1-review.json)为准：

- 两个 Native 实际达到 healthy，随后 Java 后端进入 running；后端就绪请求断开，前端就绪请求仍返回 502。
- 简化后的[完整产物核对](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/multi_native/runtime-build-verification-native-round1.json)退出 0：实际测试 JAR、前端 67 个文件、两个固定 Native 镜像及已安装源码、observer、中继、原生提交门源码与安装记录均匹配。这是本轮完整核对通过，未复用前轮通过来补认。
- 原始 JUnit 失败位于 `enterprise.ts:126` 的后端就绪等待，120000ms 内期望 200、收到 502。配置的 deployment 夹具总期限为 480000ms，本轮原始失败不是总期限到期；失败分析的初始草稿沿用了前批分类，已在封存前按本轮 JUnit 更正，原证据未改。
- 没有业务 proof，没有实际预算竞争或恢复结果。驱动 484.96 秒不等于纯用例执行时间；外层启动器另计 494.36 秒，包含驱动启动和封存准备。
- 两次辅助观察分别在 451.77、472.65 秒记录 `CalledProcessError`，记录未包含各自唯一命令及原因，不推断为同一业务故障。

同轮复核退出 0，表示接受失败证据、1915 份源码及 569 份产物未变和资源收尾；`businessAccepted=false`。本批用例没有通过，不运行只接纳通过轮次的预算专项验收器，也不将前批同部门成功补认为本批通过。

## 诊断与保留范围

[失败分析](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/round1-failure-analysis.json)记录宿主一分钟负载最高约 394.793。[运行中统计](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/active-round-load-diagnostic.json)记录内存空闲约 22%、两 Native 各约 575MiB；这些不是 OOM 证明。仅对本轮归属校验后的 Java PID 1 请求 SIGQUIT，脱敏主线程样本当时为 RUNNABLE，位于 Spring 配置绑定阶段；不能据此宣称死锁、无限循环或唯一根因。Docker 可响应、Native healthy 和产物正确也不能证明后端业务就绪。未停止其他进程或修改 Docker/VM 设置。

[最终资源检查](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/final-resource-check.json)确认原容器身份、镜像、状态、PID、端口保持，48 个卷名保持，本轮专属容器/网络/卷为空；未哈希全部卷内容。开始时封存 36584 个 Git 可见常规文件，原 HEAD、暂存区和范围外文件的核对以[工作区审计](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/workspace-audit-final.json)为准；不把前批索引变化说成本轮变化，也不回写旧索引。

本批仅证据脚本及文档变化，Python AST、文档差异和本地链接检查适用；四份测试输入及生产构建输入未改，不重复未受影响的全量 Desktop 基线、类型或 lint。首次 Docker 基线采集曾在准备进程完成前触发目录断言，未执行 Docker 命令或变更；[准备顺序记录](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/preparation-order-failure.json)保留，之后等待准备终止才重采。全部文件以 [final-acceptance.json](../../management/testing/results/litellm-multi-ancestor-race-qualified-20261106-evidence/final-acceptance.json)封存，前批原失败、日期、暂存和测试资源保留。

## 正式验收与下一步

本批没有发起真实供应商、搜索、多代理或连接器调用，未发布或切换共享服务。当前阻碍仍是隔离后端启动未就绪，唯一根因未证；需要先定位或等待环境改善，再以新轮次验收祖先预算原场景，不连续重复整链。

Tag writer 按用户最新决定继续仅保留证据和方案 C 提案，不实施持久在途记录或 PostgreSQL 去重回执。取消预留与 managed 凭据 DELETE 的未授权修复不实施。真实企业许可、CNY 适用费用、完整人员/历史来源、旧存量责任清单、正式拓扑和发布门禁仍未完成。

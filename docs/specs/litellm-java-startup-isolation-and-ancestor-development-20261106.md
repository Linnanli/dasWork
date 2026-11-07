# LiteLLM Java 隔离诊断及祖先预算续验（2026-11-06）

当前结论：最小 Java 隔离第 5 轮 `eb552531` 在进程启动后 67.9 秒取得直接后端 200，就绪上限仍为 120 秒。随后新双 Native 轮 `8e19f0b8` 越过后端就绪、完整运行产物核对通过，但在组织原生主体初始化时仍为 `PLANNED`、未达到原断言 `VERIFIED`，驱动退出 1（535.31 秒）。祖先预算竞争、叶子隔离及双方原 Key/thread 恢复仍未验；正式和全包未完成。没有将任何前批独立成功拼接到本轮。

## 开发与输入

本批只增加隔离诊断、证据脚本及文档。没有生产 Java、Desktop、预算执行、凭据、TLS 或共享配置改动，没有重新编译 JAR/dist、重建 Native 或生产镜像。Java 隔离使用原测试 Dockerfile 和同一份 JAR；新增镜像仅为本轮测试封装，结束后已删除。未引入接口、业务状态、后台任务或模型客户端。

[准备记录](../../management/testing/results/litellm-java-startup-isolation-20261106-evidence/preparation.json)保留 HEAD、原索引字节、暂存条目、Git 状态及 90 份相关源码、配置、输入和产物哈希；采用增量核对，不重新扫描全部历史证据。[四份原场景输入](../../management/testing/results/litellm-java-startup-isolation-20261106-evidence/prior-manifest-and-original-inputs-check.json)与前批一致。前批 `4c8b7bc3` 的封存清单只读，原 502 失败保持原范围。

[本机版本检查](../../management/testing/results/litellm-java-startup-isolation-20261106-evidence/local-runtime-preflight.json)核对 manifest 与 workspace 实际二进制同为 `0.158.0-alpha.2.1`，SHA 为 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`。本轮组织初始化失败早于 Desktop/app-server 启动，不能把版本探针写成实际 thread/turn 或恢复通过。旧私有 config.toml 仅核对原字节摘要，不复制个人登录或输出配置内容。

## Java 最小隔离

只启动本轮 Java、PostgreSQL 和两份原必需 Redis，不启动 Native。Docker 为 x86_64、Java 镜像为 amd64，未见跨架构模拟；[最终隔离轮原始结果](../../management/testing/results/litellm-java-startup-isolation-20261106-evidence/round5/diagnosis-meta.json)及[就绪样本](../../management/testing/results/litellm-java-startup-isolation-20261106-evidence/round5/startup-samples.json)记录直接 `/enterprise/setup/status` 返回 200／`NOT_INITIALIZED`，Spring 日志记录 51.852 秒、进程 60.654 秒完成启动。进程、HTTP、JAR 哈希和资源收尾均属于本轮。

[诊断复核](../../management/testing/results/litellm-java-startup-isolation-20261106-evidence/startup-diagnosis-review.json)确认本隔离轮 PostgreSQL、Redis 已连接，采样未见 cgroup CPU 配额节流或 OOM kill。新主线程样本在 47.11 秒已进入后续框架注册，旧样本在 127.30 秒仍处于 Spring 环境绑定；可以排除当前原 JAR 在最小健康依赖下必然卡死的解释，不能反推旧失败的唯一根因，也不能单凭负载确定原因。

前四次诊断失败全部保留，详见[逐轮摘要](../../management/testing/results/litellm-java-startup-isolation-20261106-evidence/diagnostic-rounds-summary.json)：

| 轮次／run ID | 原结果与限制 |
| --- | --- |
| 1／`a3ef5b01` | 诊断器无法解析 Docker 纳秒时间戳，未形成 Java 启动结论。 |
| 2／`edd834b5` | Java 在采样前退出；诊断器未取到最终日志，本轮唯一原因未知。 |
| 3／`f4b4fbd9` | 已取到退出日志：诊断器误传 hex 加密 Key，触发 32 字节校验；与原夹具 Base64 不一致，不能解释旧整链。 |
| 4／`bf978b61` | Spring 已启动，但直连探针误带 Nginx `/api` 前缀，120 秒内仍返回 503；保留失败，不补认成功。 |
| 5／`eb552531` | 按原夹具修正 Key 编码、时间解析和直连路径，67.9 秒取得 200，接受最小隔离诊断。 |

上述为本批诊断输入／采集问题，不作为生产 Java 修复或前批根因。正确路径及输入合同见[合同核对](../../management/testing/results/litellm-java-startup-isolation-20261106-evidence/diagnostic-contract-review.json)。每轮目录、run ID、执行脚本和失败记录独立保留，未覆盖旧轮。

## 双 Native 原场景续验

首次[负载门](../../management/testing/results/litellm-multi-ancestor-race-after-java-isolation-20261106-evidence/environment-launch-gate.json)60 秒末仍为 16.39，高于原门槛 16，退出 2；没有启动 Playwright 或 Docker 变更。随后[新稳定窗口](../../management/testing/results/litellm-java-startup-isolation-20261106-evidence/stable-environment-window.json)在 30 秒内三次负载为 10.97、9.36、9.49，新目录新 run 的原启动门另以 8.11 通过。未延长第一次窗口或业务期限，Playwright 保持零重试。

[原场景驱动](../../management/testing/results/litellm-multi-ancestor-race-stable-host-20261106-evidence/multi_native/native-round1-meta.json)选择 `TWO_USERS_ANCESTOR_RACE`；四份业务输入、断言、超时、重试和跳过均未改变。外层普通观察间隔改为约 20 秒，只读后端观察修正为 Controller 直接路径；前端仍使用 `/api`。原测试 Dockerfile 封装现有产物，不冒充生产构建。

本轮两个 Native 均实际 healthy。驱动约 233.21 秒时 Java 直连与 Nginx 均为 200；[完整运行产物核对](../../management/testing/results/litellm-multi-ancestor-race-stable-host-20261106-evidence/multi_native/runtime-build-verification-native-round1.json)退出 0，JAR、67 份前端文件、两个固定 Native 镜像及安装源码、observer、中继和原生提交门均匹配。[同轮复核](../../management/testing/results/litellm-multi-ancestor-race-stable-host-20261106-evidence/round1-review.json)确认 1915 份源码、569 份产物未变；这是失败证据复核，`businessAccepted=false`。

[原始 JUnit](../../management/testing/results/litellm-multi-ancestor-race-stable-host-20261106-evidence/multi_native/native-round1-junit.xml)与[失败分析](../../management/testing/results/litellm-multi-ancestor-race-stable-host-20261106-evidence/round1-failure-analysis.json)明确：实际员工激活完成；组织 `provision` 后的 GET 仍为 `PLANNED`，在 `desktop-native-session.spec.ts:299` 不满足 `VERIFIED`。清理阶段另有尚未产生 Native 认证关联记录的两条软断言失败，均保留，不以清理错误覆盖首个业务失败。驱动退出 1、535.31 秒，外层启动器另计 549.83 秒。

宿主一分钟负载最高约 296.07；[关键阶段资源样本](../../management/testing/results/litellm-multi-ancestor-race-stable-host-20261106-evidence/high-load-business-phase-diagnostic.json)记录 Java、Native、Redis 和 PostgreSQL CPU 活动，宿主空闲内存约 36%，不能据此证明 OOM 或唯一根因。没有实际预算竞争、原 Key/thread 或恢复结果，不执行仅接受成功轮次的预算验收器。

## 当前阻碍与后续边界

[初始化源码核对](../../management/testing/results/litellm-java-startup-isolation-20261106-evidence/provision-source-review.json)排除“202 只是异步投递，增加等待即可”的解释：当前请求会同步执行原生步骤；组织预算、实体步骤均需 `OBSERVED` 后才可变为 `VERIFIED`。未确认的写入会保留原认领及 `UNKNOWN`，不能自动补发。本轮夹具未保存各 step 状态和原生回执，无法确定停在哪一步，也无法区分超时、TLS 或其他响应；不猜测、不修改生产语义或重试。

下一步先以新的最小组织初始化诊断，保存原 POST 回执、GET 的 subject/steps、脱敏 HTTP 结果及耗时，再决定修复或再次完整预算验收的依据。不得立即重复同样整链、改成等待轮询或放宽原断言。本批没有将来源统计、取消预占、managed 凭据 DELETE、Tag writer 或旧退出范围扩成修复。

Tag writer 仍仅留证和方案提案，不实施方案 C、不再询问。取消预占释放与 managed 凭据 DELETE 修复仍未授权；旧 failed/systemError 预算关闭不重开。搜索、多代理、Apps 保留既有 issues。真实企业许可、实际国内供应商 CNY 适用费用、完整人员／历史来源、旧存量责任清单、正式拓扑及发布门禁继续开放；零付费、无共享切换、未重启 Docker／用户应用／原有容器。

[最终资源核对](../../management/testing/results/litellm-java-startup-isolation-20261106-evidence/final-resource-check.json)确认原 28 个容器、8 个运行及镜像／状态／PID／端口保持，48 个卷名保持，所有本轮容器、网络、卷和测试镜像清空；未哈希卷内容。工作区以增量相关输入／产物、暂存区原字节、文档原文可逆核对及私有配置摘要为保留范围，不声称重扫全部历史文件。诊断、未启动的负载门和实际失败轮三目录由[本批最终清单](../../management/testing/results/litellm-java-startup-isolation-20261106-evidence/final-acceptance.json)一次统一封存，封存后只读。

本次适用验证为 Python AST、增量源码／产物、文档差异和本地链接检查；生产和四份业务测试输入未变，不重复未受影响的 Desktop、Java、前端全量基线。开发交付是诊断和失败收口，本机预算验收与正式验收未完成。

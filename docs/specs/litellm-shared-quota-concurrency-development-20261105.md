# LiteLLM 共享额度并发与预占释放接续（2026-11-05）

当前结论：仅新增隔离测试与只读观测，没有修复生产业务。真实双 Native 第 2 轮中，并发预算拒绝、正常完成和上游失败后的释放及第二节点续聊分别通过；取消后输出预占未释放，整轮退出 1。此问题属于 Native Responses 取消结算，与用户已解决的旧 `failed/systemError` 关闭问题不同。原生产前后端 Dockerfile 均已独立完整构建成功，随后使用这两份镜像的原 `management,enterprise` Compose 选定启动验证通过；enterprise-native 聊天未在这两份镜像上复验。LiteLLM 全包与正式验收未完成。

## 开发交付与输入

- 新增 `MANAGEMENT_NATIVE_MULTI_RESERVATION=true` 的独立 MULTI_NATIVE 测试入口；保留原顺序预算和 Redis 故障用例。复用现有 Desktop → Main → app-server → 严格 TLS 中继 → Native 路径，没有新增模型客户端或账本。
- 只读观测原生请求 scope 中的预占对象，并对所属 Redis 的原生 `spend:tag:` 计数执行 GET。记录正预占、原生 finalized、原生终态、上游调用次数；不替换原生估价或预占函数。测试中继仅在响应头前传递客户端断开，避免屏障隐藏真实取消。
- 测试源码起点为 `8a6f31e829a4573e4dd03f1635628f5b7e353adc`。两轮封存源码和实际挂载/产物逐一核对；使用前批已完成的当前 Desktop 构建及既有管理产物，没有把这次测试写成新生产构建验收。
- 实际 app-server 为 `0.158.0-alpha.2.1`，SHA256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`；Native 镜像 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`。两节点实际预占、取消、失败回调和 Redis 源码 SHA 与固定来源匹配。使用 OpenSSL 3.6.2 严格 TLS、模拟许可、本地合成上游，零付费。

## 本机联验

[本批证据目录](../../management/testing/results/litellm-shared-quota-concurrency-20261105-evidence/)保留每轮源码、实际进程退出、JUnit、原日志及容器前后快照。

| 独立运行 | 实际结果与范围 |
| --- | --- |
| 双 Native 第 1 轮，标签 `b57d9e20`，371.02 秒，退出 1 | 实际正预占 0.03614689，第二节点在首个请求仍在途时预算 422、零新增上游，原计数不变。新增中继的断开监听延伸到正常响应后，干扰尾部转发而失败；原生首回合已 completed。监听已限定到响应头前，原失败保留，未追认为业务通过。 |
| 双 Native 第 2 轮，标签 `4c2a9d73`，435.93 秒，退出 1 | 正常完成段与合成上游 500 段各自通过：首节点持有实际正预占时，第二节点 422 且零上游；首请求结算后，第二节点在同一紧额度、原 Key/thread 下实际 200。取消段已到同一目标的原生 `turn/interrupt`、`interrupted`、中继断开和 Native 499，但预占未释放；未到取消后的第二节点续聊，整组失败。不能把前两段写成完整整组通过。 |

取消段基线 0.000101，原生预占 0.03633980（输入估值 0.00324412），Redis 占用 0.03644080；原生 499 后只读快照仍为 `finalized=false/callback_bound=true`，30 秒轮询末值仍 0.03644080。它既未回到基线，也未降到仅输入估值的 0.00334512；不能用界面 Stop 或后续 TTL 到期替代及时释放验收。[诊断](../../management/testing/results/litellm-shared-quota-concurrency-20261105-evidence/round2-diagnostic.json)和[实际取消观测](../../management/testing/results/litellm-shared-quota-concurrency-20261105-evidence/multi_native/native-round2-preheader-cancel-live-observation.json)已保留。

源码显示 Responses 外层取消会关闭迭代器并调用共同清理；共同清理释放并行槽，但无成功结算方时缺少对应预算释放，另一条共享流生成器则调用现有原生取消结算函数。这是当前最小修复方向，仍需实施验证明确异步回调的最终责任。[源码推断补正](../../management/testing/results/litellm-shared-quota-concurrency-20261105-evidence/native-cancel-stage-source-addendum.json)保留并修正早期对响应头前 499 会经过零额结算的过度概括；本轮实际没有发生该结算。按用户对新业务错误的要求，[最小方案与验收](../../management/testing/results/litellm-shared-quota-concurrency-20261105-evidence/native-cancel-minimal-repair-proposal.json)已整理并请求新授权，尚未修改 Native 或桌面业务。不能把不同取消阶段的费用处理混为一谈，也不新建采集或退款规则。

两轮原 Key/期限摘要一致，临时限额均经现有业务操作恢复，budget ID、周期及 resetAt 保持。Desktop/app-server 已退出，本轮标签容器/网络/卷均为空；原 28 个容器、8 个运行容器的身份、镜像、状态与端口保持。取消失败不影响前批顺序预算第 2 轮和协调 Redis 第 5 轮各自独立通过的原范围。

## 生产前端构建与隔离静态启动

原 Dockerfile 和锁文件保持，使用已核验的既有 Node/nginx 基础缓存 digest；这不是对浮动标签当前版本的认定。独立构建复用 1678 包、新下载 10 包，安装完整结束，原 `pnpm build:prod` 编译完成，150.30 秒退出 0。镜像标签为 `daswork/enterprise-frontend-validation:20261105-8a92df60-r1`，ID `sha256:809ca757b0eafe22efc8aac180fb1801e7c68b5f420fc73ba1cb94d4551cd4fc`，保留为本机验证产物，未推送。

第一次静态启动已通过 Nginx 配置检查并复制产物，但 Docker 发布端口查询失败、未进入 HTTP 检查，原因未充分记录，原失败保持。第二次在独立内部网络的容器回环验证原 Nginx：68 个镜像文件已复制并封存 SHA，原配置 SHA 匹配，首页、HTML 引用的入口 JS/CSS 与前端深路由 `/admin/login` 返回 200，内容与镜像产物匹配；容器和网络已清理，原容器保持。为 Nginx 解析其既有 `backend` 名称，仅映射到该独占容器回环，没有运行替代后端。该范围不包含宿主发布端口、实际后端 API、页面业务或完整前后端联启。[构建](../../management/testing/results/litellm-shared-quota-concurrency-20261105-evidence/production-frontend-cache-current-r1/frontend-meta.json)、[第二次静态启动](../../management/testing/results/litellm-shared-quota-concurrency-20261105-evidence/production-frontend-cache-current-r1/artifact-startup-r2/acceptance.json)分别记录。

## 原生产后端完整构建与两镜像隔离启动

原后端 Dockerfile 保持，显式复用已核验的 Maven 分发 digest 和既有 JRE 缓存 digest；未将其认定为浮动标签当前版本。25 个 Maven 模块全部编译打包成功，原命令使用 `-DskipTests package`，不表示测试全集通过。完整 Docker 构建 939.19 秒退出 0，镜像 `daswork/enterprise-backend-validation:20261105-cb53df67-r1`，ID `sha256:04eef48257d443c17a452ecbdae880f375e67302da8e7af43406caa2a0cddc6c`。[构建及输入](../../management/testing/results/litellm-shared-quota-concurrency-20261105-evidence/production-backend-verified-cache-current-r1/backend-meta.json)与原始日志独立保留。

标签 `4e37c9b2` 的一次独占 Compose 随后使用上述两份实际镜像 ID，复用原 `compose.enterprise.yml` 的 `management,enterprise` 配置；全新独占 PostgreSQL/两套 Redis、内部网络，无宿主发布端口、无模型请求。实际 Java 21.0.12.1 运行 `java -jar /app/app.jar`，jar SHA256 `cd08794cee96c88535ec6febf702394a89b3514239389b2e1dba46de2988848c`，镜像内三份企业配置与当前源码逐字节相同；V001–V062 迁移齐全，原 Nginx 转发 setup 状态接口实际 HTTP/业务码均为 200，Nginx 配置检查通过。入口及当时 PID 已记录，专属容器/网络/卷均清理，原 28 个容器及 9 份生产输入保持。[该次启动结论](../../management/testing/results/litellm-shared-quota-concurrency-20261105-evidence/production-artifact-startup-r1/acceptance.json)仅证明上述两镜像的原普通企业配置启动和就绪；不包含 enterprise-native 聊天、浏览器业务、宿主端口、共享部署或正式拓扑，不能与前批测试产物的 profile 聊天通过拼成同次整链。

## 正式验收与剩余边界

- Native 取消释放修复等待新授权；managed 凭据 DELETE 仍无新增修复授权。旧关闭问题不重开、不重复实施。
- 原生产两镜像的普通企业配置选定启动已通过；这两份产物的 enterprise-native 业务、正式拓扑、真实存量 Key/UNKNOWN/CSV 排空和共享部署切换继续独立处理，未证明排空前保留旧读取及清理。
- 完整人员聚合、全部历史受权来源、完整 writer 和上海日界仍未闭合，来源不足继续显示未接入/未知。
- 真实企业许可、供应商 CNY/适用费项、正式拓扑及发布门禁未验；没有付费调用、提交、发布或共享切换。

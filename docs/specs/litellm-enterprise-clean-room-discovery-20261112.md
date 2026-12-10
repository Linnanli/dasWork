# LiteLLM 洁净室首批调研记录

2026-11-12。首批范围为会话 Key、可信祖先 Tags 和预算主链。以下证据用于调研和验证。实施交接需要单独生成行为规格，并完成输入审查。[重写执行计划](litellm-enterprise-clean-room-implementation-plan.md)

2026-11-14 状态说明：本文件保留各日期、版本和场景的历史记录。当前候选尚未达到行为一致性验收条件，统一见[逐项审查执行文档](litellm-enterprise-behavior-parity-execution-plan.md)；下列历史通过结果不能外推为完整行为等价。

## 参考环境

| 对照 | 版本和条件 | 已确认的用途 |
| --- | --- | --- |
| 现行源码 | `246c0e126b6ef09654af058a9f0cb966ad78c18d`，原参考工作树干净 | 区分上游默认行为和 dasWork 的日期计价、费用恢复及 Tag 预算补丁。 |
| 旧 Tag 预算对照 | 产品镜像 ID `sha256:569f3050195d7a34d9d801e0fc50efc583f380c16db32285b0b8fa66946b8932`，运行时镜像 ID `sha256:da96d28664811e227036bf6c1268a8abfb2ed061fdf6aa6e86bd703d79679a2e` | 本机镜像和原始测试记录身份一致。按每条记录的启动条件判断证据适用性。 |
| 新版上游 | `v1.109.1`，固定 `6c4ead4fc064d14e36b0c69d6795acc130c866bf`，已取得首批相关源码 | 官方镜像索引 `sha256:11175975a3093e05e92faee2fe2fe3412a3ae2fcaa849eb0fe25d5f0d8bcb2e9`，Linux amd64 清单 `sha256:192404922cf3ede22cfef2692a0f0e9915413c2d72e623b5d3cf0eabb0bc5eb9`。镜像内核对 `1.109.1` / `0.1.82`。 |

## 新版参考实测 2026-11-13

用 LiteLLM 公布的轮换后公钥验证了镜像索引签名、仓库名和摘要。透明日志尚未核对。各轮在独立的内网运行，使用空白 PostgreSQL 和 Redis、合成模型及价格。试验后各轮专用容器和网络均清理。逐请求输入、脱敏响应和运行脚本留存在工作树的 `management/testing/results/litellm-clean-room-20261113/reference-v1.109.1/`，供验证方回放。[LiteLLM 公钥指纹](https://docs.litellm.ai/blog/security-incident-oct-21-2026#image-signing-key-rotation)

| 轮次与响应文件 SHA-256 | 实际观察 |
| --- | --- |
| `unlicensed-http.jsonl` · `4428fd846918e98cceaab70a493c27e02c4c1cc1515e143c248d9bef94a6be9b` | Organization 新建及读取、Tag 和 Budget 回读，均在无凭据时返回 401 `auth_error`。使用 Master Key 且无企业许可时，Organization 新建和读取均为 403；不存在的 Tag 回读外层为 500，不存在的 Budget 返回 200 和空数组。 |
| `isolated-fixture-http.jsonl` · `ee190e9b682c82f1061bdcae87be430a07b5543947af9a4dbb4df5285df6fdc7` | 既有测试专用许可夹具下，Master Key 创建及回读主体、Team、Tag 和会话 Key 均返回 200；会话 Key 调 Organization、Tag、Budget 管理接口均为 403。调岗更新保留原 Key 指纹、别名、员工和期限。根部门下调为零后返回 422；删除原 Key 后返回 401 `token_not_found_in_db`。两次拒绝的上游增量均为零。 |
| `fee-and-trusted-tags/isolated-fixture-http.jsonl` · `55676b8440899ef97fe37c792d8b8a6660198aab672b581f1d3795107e86a0a0` | 第一次推理按调用 ID 查到一条费用记录，20 输入、3 输出 token，金额 `0.026`，归属正确的企业、员工、原 Team 与三层祖先 Tags。根部门归零后，普通请求和带伪造企业、员工、Team、Tag 元数据的请求都返回 422 `budget_exceeded`，上游计数保持 1。该轮仅验证此种输入在超额场景无法绕过祖先约束。 |
| `java-adapter/java-adapter-output.txt` · `3efbc6b6dc3b420988906722cc477da67589bc3dc1b31c208434de5eecb64075` | 从现有 Java 镜像 `sha256:daea503b354f09476642ba07e842e62229df73adde76e7744141912b0d00a604` 运行原 JAR 中的管理适配器，使用严格 HTTPS 和证书固定。主体回读、Key 签发、调岗后原 Key 及期限回读、根部门调零、删除均通过。推理探针依次返回 200、422、401，合成上游只收到一次调用。该轮使用独立驱动调用镜像内适配器，完整 Java 会话 Hook 和 Desktop 联验仍待执行。 |
| `cross-organization/isolated-fixture-http.jsonl` · `cf4ccf0ac8a86b60a8c2f06f1df130107a663f1036b7b6e67fe593fe54e70a20` | 普通会话 Key 查询另一企业及其 Budget、Tag、Team、员工，尝试将原 Key 迁到另一企业，调用另一企业的专属模型，均返回 403。专属模型上游增量为零，原 Key 及绑定保持。合法模型路径上，正文顶层、`metadata`、`litellm_metadata` 和 `x-litellm-tags` 等请求头携带的外部 Tags 会进入费用日志。费用日志的企业、员工和 Team 字段仍使用原 Key 的绑定。 |
| `foreign-budget-isolation/isolated-fixture-http.jsonl` · `0c6d52fbdfac391cc8f271e4392ba61322e45ed26a6aff231f24c374d81456a5` | 将另一企业的祖先 Tag 额度设为零后，正常请求仍返回 200。注入顶层 Tags、`litellm_metadata` 或 Tags 请求头均触发 422，且没有新增上游调用。注入普通 `metadata.tags` 仍返回 200，费用日志含外部 Tags。候选按现行业务合同拒绝调用方覆盖可信归属，并验证外部 Tags 不影响预算及账务。[预算设计](litellm-enterprise-budget-design.md) |
| `price-replay/price-replay-verified.json` · `879039763dcc6f656eecd980030f5e833fd0b2fcbdb3b9937865e10bb51c464f` | 空初始模型列表、无许可、强制本地价格表。通过 HTTP 动态添加两个不同费率的模型部署，核对 `/utils/model_info` 返回的 `model_info`。三次价格表重载返回 200，加载时间变化。两个部署的三项显式费率在重载、重启和重启后重载后保持。删除一个部署并重载后，删除项返回 404，另一项费率保持。零上游、零费用记录。此轮覆盖产品合同使用的数据库部署方式。 |
| `redis-recovery/isolated-fixture-http.jsonl` · `ba0316b00d891a2f65cd804a453f9fd9e3a7fce8e8e00bfd8bd1fba682fc234a` | 专用 Redis 停止处理客户端命令期间，两条 Responses 路径均从 200 变为 503 `auth_error`，错误指向预算预占写入，均无新增上游。解除暂停且 Redis 已响应 `PING` 后，接下来六组请求仍返回 503。短时窗口内未观察到网关恢复。独立断网重连轮也未立即恢复，其中一次断网请求在客户端等待 12 秒后超时。 |
| `performance/performance-summary.json` · `1eebc3f07db766fd5ad3805d35c3bdbdf52aaae4df21c872a05cd64c1041bd18` | 单工作进程、8 个 Docker 虚拟 CPU、约 4 GB 内存，并发 2、4、8 各三轮。各档 p95 中位数约 353、488、717 毫秒，吞吐分别为 8.829、12.514、13.436 请求每秒。448 次上游调用和 448 条正费用逐一按调用 ID 匹配，每笔均为 `0.026` 和 20/3 token。启动后观察到 PostgreSQL 语句 1,080 次，含测试主体及排空查询。101 个采样点中连接峰值为 4，活跃连接峰值为 1。首次排空查询即读取全部费用。此轮使用许可夹具和合成上游，没有接入 Java Hook。 |
| `usage-and-csv-tag-pages/isolated-fixture-http.jsonl` · `c18bacb1d2f0738fa1ff7d4fedad28fe0c9c9db6c6bd70f05c4655aa55f45e4d` | 固定新版、许可夹具、两笔目标企业推理和一笔诊断企业推理。目标企业日聚合和两份 CSV 均为两笔、40 输入、6 输出、`0.052`，三种分组分别保留模型、模型组和供应商。初次探针在企业日表写入后立即查询三个 Tag 时仍为空。复测在 Tag 写入后观察三层各两笔，日和页总计均为 `0.052`；越界页为空，未用 Tag 的页数与计数为零。两种 CSV 实测固定 17 列和 CRLF。会话 Key 查询所属或外部组织聚合、Tag 和 CSV 返回 403，上游总计保持三笔。非空多页、历史归属和日期边界待补。[第二批行为规格](litellm-enterprise-clean-room-batch-02-contract.md) |
| `usage-and-csv-history/isolated-fixture-http.jsonl` · `e0df084814afdd355c2170148bdc79079a4711ad001e8098dc3aa56c09186d9b` | 两把 Key 发出三笔业务请求。更新原 Key 后新叶子只含一笔 `0.026`，旧叶子仍有两笔 `0.052`，共同祖先为三笔 `0.078`。企业聚合 `api_key_limit=1` 时仍汇总全部两把 Key，两份 CSV 同为三笔。共同祖先 `page_size=1` 得到同一天的两个非空页，分别是一笔和两笔，金额分别 `0.026` 与 `0.052`，越界页为空。日界和在途请求跨调岗仍独立回放。 |
| `usage-and-csv-calendar/isolated-fixture-http.jsonl` · `064242aba74c26cf657654ba051992116447e7edbc63aaaa9abc9c09ec947668` | 固定参考镜像及隔离时钟下，三笔请求逐笔按调用 ID 对上日志开始时刻。上海 `11-13 23:25` 和 `11-14 00:25` 两笔均计入 UTC `11-13`，上海 `11-14 08:25` 计入 UTC `11-14`。企业聚合、祖先 Tag 日表和两种 CSV 均为首日两笔 `0.052`、次日一笔 `0.026`。隔离资源已清理。 |
| `desktop-profile/test-results/…/native-session-chain-proof.json` · `1c5bb644d28b81f83ed70dbe25761e66d4d49164301b6bcd4b9dd0223884322e` | 参考镜像 `sha256:0b89789cbd1234bf994d7fdd161c58ae82af07cb500e46d47859478afa81c4ba` 基于固定官方镜像，仅为既有宿主 policy 更新版本检查。用固定 Java/Web 镜像、现有 Desktop 构建及真实 HTTPS Hook 完成员工启用、预算主体、供应商凭据、模型授权、Desktop 登录、对话和注销清理。Playwright 1 项通过，使用合成上游及参考许可夹具，注销零新增上游。应用进程和本轮 Docker 资源均清理，常驻项目容器无变动。该结果用于参考行为对照。 |

## 首批入口及依赖发现

- 现行 Java 会话创建使用 `POST /key/generate`，随后按精确别名从 `GET /key/list` 回读；回读中的企业归属字段是 `org_id`。`POST /key/update` 发送原 Key 指纹并省略 `duration`，以 HTTP 200 回执推进状态。验收需独立回读并比较原 Key 身份、秘密和期限，同时验证旧在途请求与新请求的费用归属。删除使用 `POST /key/delete`，读回原别名为空后才确认清理。[现行 Key 合同](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyContract.java) · [会话合同](litellm-a04-t01-contract-checklist.md)
- 预算管理使用 `POST /budget/new` 和 `POST /budget/info`。企业调额是 `PATCH /organization/update`，部门调额和回读是 `POST /tag/update` 和 `POST /tag/info`，员工调额和回读是 `POST /user/update` 和 `GET /user/info`。部门当前周期消费需要独立核对，Java 不从 `/tag/info` 推导。产品会话使用 `POST /responses` 和 `POST /v1/responses`，反向会话检查经过后端专用 `9444` HTTPS 通道。[管理适配器](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java) · [部署接线](../../deployments/daswork/compose.yaml)
- 上游 `v1.109.1` 的 `proxy` 额外依赖仍显式安装 `litellm-enterprise==0.1.82`，UV 同时将 `enterprise` 声明为工作区成员。根许可文件划分 MIT 和 `enterprise/` 的单独许可，企业包元数据标记为 `LicenseRef-Proprietary`。候选的依赖锁、启动导入及镜像检查均须覆盖这条依赖；企业目录及构件不进入实施输入。该记录用于区分文件来源和构建范围，最终商用许可仍按计划单独核对。[根包配置](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/pyproject.toml) · [根许可证](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/LICENSE) · [企业包配置](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/enterprise/pyproject.toml) · [企业许可证](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/enterprise/LICENSE.md)
- 新版核心的 Organization 路由组仍有企业许可门槛。Proxy 启动尝试加载企业路由和配置，另有 Batch 与后台 Responses 费用轮询的企业包导入。`litellm/proxy/enterprise` 是指向根目录 `enterprise/` 的符号链接，制作实施输入和导出 fork 文件树时一并排除。Tag 和 Budget 有各自的认证路由，可复用范围以实际行为为准。[Organization 路由](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/litellm/proxy/management_endpoints/organization_endpoints.py#L100) · [Proxy 启动导入](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/litellm/proxy/proxy_server.py#L1136)
- 日期计价用两份镜像内实际安装的公式对照同一组 12 个合成输入。旧补丁全部匹配合同。新版在指定上海日期 09:00 与 14:00 算得 `0.002408`，旧补丁及合同为 `0.001204`。候选保留显式日期计价，并对已观察到由新版支持的数据库费率回放保留接口回归。日期对照 `date-compare/upstream.json` SHA-256 为 `06a9df6a64abfbd76e37f330dd8a8d81bafc8854ee0abfdf9421f362860c4cae`，`date-compare/patched.json` 为 `bcf81aa8da3920ab51a236459c16441d8d9182885d4d822dea58816a5e58595b`。[日期计价补丁](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/off-peak-dates-v1/README.md)

## 构建输入核对

- 调研用归档 SHA-256 为 `c569648e8e4facf43dd308b79b230779fb6723716bd542d6f2de3afb10ea6244`。对照固定提交逐项核对了 15,152 条 Git 路径的文件模式和 blob SHA。初筛暂留在调研侧的内容包括 216 条企业路径及其符号链接、两个授权缓存、834 条预构建控制台文件、一个控制台供应包、183 个其他预构建或压缩文件和另一个符号链接。初筛后的文件经依赖审查后方可列入实施材料清单。逐路径记录 `input-audit/source-audit.json` SHA-256 为 `5f594dba4f7c28f9152ef8180fe0e997e8ec6b2b7a3c93402dbf1292ac6c0a1b`。
- 上游 Dockerfile 将企业目录直接复制到最终镜像。Maturin 构建依赖 Rust Python bridge，并配置打包控制台静态导出。上游构建还包含独立 LiteAdmin Agent、`admin-mcp` 依赖组及源码构建的 `litellm-proxy-extras`。两个外部管理组件的固定提交和 Rust 工作区声明 MIT，仍需分别核对产品用途和实际选用的传递依赖。复杂度路由分类器单文件声明 Apache-2.0。控制台供应包内带 MIT 声明，仍待核对其所含构件及其构建来源。[上游 Dockerfile](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/Dockerfile) · [Python 打包配置](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/pyproject.toml#L317) · [Rust 工作区](https://github.com/BerriAI/litellm/blob/6c4ead4fc064d14e36b0c69d6795acc130c866bf/litellm-rust/Cargo.toml) · [LiteAdmin Agent 许可证](https://github.com/BerriAI/litellm-admin-agent/blob/5661c805ce479a0cf11b842ea133cf8d22cd7e34/LICENSE) · [LiteAdmin MCP 许可证](https://github.com/BerriAI/liteadmin-mcp/blob/31fb096904ae05684c0779110a93b135b5601182/LICENSE)
- 2026-11-13 导出第一版待交接的开源快照。4,683 个文件覆盖 Python 核心、Rust bridge、数据库包及筛选后的质量检查脚本与测试。保留 LiteLLM 根许可证及 NVIDIA 分类器的文件署名，补入已核对 Git blob 的固定版 NVIDIA LICENSE 和 NOTICE。逐文件校验 Git blob 和 SHA-256，排除了与企业目录同内容的非空文件。Bundle 可单独克隆，克隆后仅一个根提交，未配置远端或对象共享，也没有企业目录、授权缓存、预构建控制台和符号链接。Maturin 入口和 Rust 工作区路径检查通过。原上游构建元数据和开源核心中仍有对可选企业包的引用，移除及完整构建属于实施和候选验证。[NVIDIA 许可证和署名](https://github.com/NVIDIA-NeMo/Switchyard/tree/1fc9ab887d1c663b0048ae24d5f473d15ed8daaa)

| 快照证据 | 标识 |
| --- | --- |
| 独立根提交和文件树 | `b2bae43fdefdeab4ac7aae08dba402dbd9dddff7`，文件树 `7d93942d967e8d6476707b25d4774c3243a3a681` |
| `input-audit/reviewed-oss/source-manifest.json` | SHA-256 `7e369213ce50c9f8674bf7588cd30f27f7bcb631b7baab4fcdb8d905172edc4c` |
| `input-audit/reviewed-oss/litellm-oss-input.tar.gz` | SHA-256 `df6e10b15cbcdb97a5ee3d4cd1208ae8f1ce05cdc3fa9b7364931a9374ed55fd` |
| `input-audit/reviewed-oss/litellm-oss-input.bundle` | SHA-256 `ce0698d173695f624dc9cf4b2c600793ad3c24fed7779eb5de140b9081ca2cac` |

## 已核对的原始记录

原始文件由验证方保管。表中各轮 `result.json` 位于原工作树 `management/testing/results/litellm-a04-single-instance-20261111/`，其他文件以 `management/testing/results/` 为根。所有条目均为既有本机隔离证据。[旧版验收记录](litellm-a04-l23-s05-followup-20261112.md)

| 轮次与文件 SHA-256 | 实际观察 | 对照范围 |
| --- | --- | --- |
| `litellm-mig09-budget-matrix-20261101.json` · `4d0ac520a3e4fe60c42af30a5fc53d767d967e9fd0f9c9e7ca9f301e4fa4344a` | 旧参考镜像使用合成上游和价格，企业、员工和三级部门均触发预算拒绝。报告共记录 11 次 HTTP 422 且零上游、7 次恢复或移除后放行，以及原 Key、期限和预算周期保持。 | 作为五层额度、零值及移除的旧版对照。 |
| `litellm-a04-single-instance-20261111/summary.json` · `5d6ce3265d7da32241ce5fcefcdf666448962db108d3f791d7abb0ffb40eac42` | `a0411062` 记录双客户端调岗和新旧费用归属。`a0411063` 记录额度下调 422、Redis 故障 503，均为零上游，恢复后同 Key 放行。`a0411067` 记录兄弟部门隔离、共享祖先预占和超限争抢拒绝。 | 作为现行单实例并发、故障拒绝与恢复对照。 |
| `live-provider/a0411139` · `bf53fcca1201e834b7ee93c57638d54454003e0fa7f382c7fc93288f7dd1314a` | 两种 Responses 路径在注销前各返回 200，调用 ID 匹配日志。注销并确认原生 Key 删除后，两路同 Key 均返回 401 `token_not_found_in_db` 且零上游。该轮使用合成上游。 | 作为原 Key 删除后两路拒绝对照。 |
| `litellm-mig12-session-faults-20261101.json` · `abdf8d7e74c1ff48a63447e917373e8636ad207d6d7743c001fc2343ee4da868` | 历史轮次分别观察到原生 Key 先过期和 Java 会话先过期，均为零上游。Hook 不可用时记录了 HTTP 400 `NATIVE_SESSION_CHECK_UNAVAILABLE`。 | 保留到期顺序和失败拒绝场景，在当前 HTTPS 接线上重放。 |
| `tag-rollover-intake/a04110d6-product-desktop` · `8bffe6f3dc04964a2bba54894bbf1a8b63fa6779eb397f1c2f6956b2fc8e38a7` | 使用旧 Tag 预算镜像、模拟许可和合成上游。上海月界后迟到费用 `0.1010202` 超过上限 `0.07576515`，PostgreSQL 费用提交前后两次均为 HTTP 422，上游增量均为 0，最终仅一条正费用记录。 | 保留为月界、迟到费用及超额拒绝的旧版正向对照。固定版 `a0411076` 在同样条件下曾两次返回 200，均发送上游。 |
| `tag-rollover-intake/a04110da-product-budget` · `e212ec927eee3096880fd06f4157b67927e423d3aacacaea604172c3b516a9eb` | 两条 Desktop 流并发时，停止其中一条保留原会话、Key 和期限，另一条成功结算。所选流的预算预占在 30 秒断言时仍存在，首次观察到消失约在 91.757 秒。该轮退出 1。 | 保留为取消释放的回归反例。预占释放仍按产品合同及相应验收要求验证。 |
| `csv-capacity-fixed/a0411152` · `26ffd2dd80b5ef85cec292d9b720a67eb9007c9d524a892d40a44a4bac7b285c` | 10,000 行时原生和 Java 下载字节一致；10,001 行或超过 4 MiB 时，原生仍返回 200，Java 返回 413 且无附件。 | 后续 CSV 批次分别核对原生响应及 Java 的下载容量门槛。 |
| `csv-authority-fixed/a0411153` · `21a88e3fe0ab283efde7286147f0dab905ff90134ec9857f69040fb0cc95a874` | 原生查询等待期间，Java 会话注销导致 401 `AUTH_REVOKED`，组织范围变化导致 409 `USAGE_SCOPE_CHANGED`；均无附件。 | 后续 CSV 批次复验现有 Java 的输出前复核和显式重试。 |

## 实施交接记录

`sc-clean-room` 调研流程固定为提交 `f514fdc07c33c56b7e30abb2d5d92ec0ec268052`，技能文件 blob 为 `4874c29c4bc543af87f703bdab7c68c333e1f18a`。Java 接口盘点由独立调研会话完成。[固定技能版本](https://github.com/kylesnowschwartz/SimpleClaude/blob/f514fdc07c33c56b7e30abb2d5d92ec0ec268052/plugins/sc-extras/skills/sc-clean-room/SKILL.md)

2026-11-13 已启动首批实现子 agent，启动参数为 `fork_turns: "none"`。提示词仅列入审查后源码工作目录、第一批行为规格和质量要求，并限定后续输入须经验证方明确批准。初始工作树的唯一根提交为 `b2bae43fdefdeab4ac7aae08dba402dbd9dddff7`，无 Git 远端。交接证据保存在 `management/testing/results/litellm-clean-room-20261113/implementation-batch-01/`。[实施交接标准](litellm-enterprise-clean-room-implementation-plan.md#第二阶段-分批交接洁净室规格)

| 交接材料 | SHA-256 |
| --- | --- |
| `launch-prompt.txt` | `685400f3bd4c6510a79607bde4c4f5056123121e1776527d123401705cb5ef0c` |
| `batch-01-contract.md` | `ffdf0222cd28674c3f44053ee08f56467e7ac6766abcc9c60c815de30b81514b` |
| `quality.md` | `7f137eb8c0ea4650cb239c87576892ee0c85e169042a9bf5991e5911e96e8bef` |
| `manifest.json` | `627479948a701e14b3fbd538c68cf8e7ef9509f6e71efabba19a9612d0a7529e` |

启动后明确批准追加 `batch-01-contract-rev2.md`，SHA-256 为 `4a25e3126bfecf32a04ca01b2ed4172ce7aa54477d58053d395a33a7c4b8da9d`。该版补充日期分时字段、合成用量及宿主部署配置，保留初始交接文件及其摘要。首批提交 `a02eca090f7f19b9f2d5edc04be8e86d3670b722` 复用 LiteLLM Proxy 启动、路由和原生数据库 schema。以该提交预演 `git subtree add --squash`，确认导入文件树一致、原企业路径和文件无重合，且实现历史未成为主仓的祖先。预演记录 `subtree-preflight/source-audit.json` 的 SHA-256 为 `d98cae4887f06d9b3fba420bcc74d6d6a1e3e9b28d3b1fced53e29bb6e352b47`。此记录覆盖首批预演提交。

2026-11-13 以 `fork_turns: "none"` 启动第二批实现子 agent，使用同一独立根提交及另建的工作目录。启动时只授权 [第二批行为规格](litellm-enterprise-clean-room-batch-02-contract.md)、对应质量要求和审查源码。三项材料及启动提示词摘要保存在 `management/testing/results/litellm-clean-room-20261113/implementation-batch-02/manifest.json`。

第二批提交 `9c4a1526d6ae28323b32915fc5ac9ec6b08c38a6` 通过审查后以增量 bundle 交接，SHA-256 为 `876e24bccb425ca35226fda9b45c71c53876493659dd7a6df1f3d8be05156701`，唯一先决历史为独立开源根提交。13 项 FastAPI/PostgreSQL 合成用例覆盖 UTC 日期、历史归属、分页和 CSV 边界。去掉组织过滤或 Tag 过滤的两次反例均被测试发现。`implementation-batch-02/reporting-explain.log` 记录 72 万条合成记录的查询计划，SHA-256 为 `28d80194109f198171ee300642a66c645023579341e6c69ef57a74d111a31d25`。该轮使用合成鉴权和 PostgreSQL 测试连接，原生 Prisma 联验及同镜像性能对照另行记录。

2026-11-13 的早期探索在临时容器中验证了合成输入的文件访问和出网限制。设备登录流程已停止，临时容器和网络已清理。历史探针记录 `implementation-isolation/probe-results.json` SHA-256 为 `3224a806dcd18e2c09284fc38f27cf5afe205f785c266ea80c0a3afcb6a19b7a`。

## 候选预验记录 2026-11-13

以下记录保留各自的源码或镜像身份，供最终候选验收复用验证方法。

| 范围 | 已验证事实 |
| --- | --- |
| Fork `4e1be09eca49cae4a0757ef1d4203099d4cff18e` 与 subtree `33b994ed8877711011fa7f1bfd6eff41d7189de1` | 提交文件树均为 `0111cd9341f2ce3dbc5e125f62202d6ce4936588`。4,708 个文件未发现受限路径、相同非空企业文件或非普通文件。`subtree-preflight/candidate-4e1be09e-source-audit.json` 的 SHA-256 为 `cf7e3887552c2c2faecd24ee907a61a38e6bde73fc2b2bedca6b67646c196b7f`。 |
| Fork `4e1be09e` 的代码质量 | 新包类型检查零错误，五个改动的开源核心文件相对审查基线没有新增诊断，改动行也没有诊断。临时植入的类型错误使门禁失败。25 项测试通过，包括真实 PostgreSQL 报表用例。`candidate-qa/evidence.sha256` 的 SHA-256 为 `c53d00b9dc4cbdbb40c44686a8d5fd666b6a55b64e48799b0fbbe47b6338b4c4`。同一证据清单中的本机故障回放使用行为等同的 `58154078fe325ed16192e9b2c5168cde93aca23f`，核对了 PostgreSQL 不可用后完成在途流、Redis AOF 恢复、重复回放仍仅一笔费用，以及原 Key 恢复。 |
| Linux 预演镜像 `sha256:ff7332fab4ad5778815a3bee08cd61fcd75eef3b99ae850a1cae069daecd9180` | 在新建项目及空库上实际运行 `./daswork up` 和 `./daswork smoke`，七服务、TLS、预算 schema 及 Hook 拒绝通过，测试资源已清理。`product-deployment/daswork-clean-room-d963741d7c5d/smoke.log` 的 SHA-256 为 `97ca4dc52716b6fb93c843519408a7e3dd532ddc2c67c54457f7d95cb11c548a`。启动日志还观察到空许可环境变量触发远端查询，后续候选须验证不再触发。 |
| Linux 预演镜像 `sha256:0ead6f5f7745c7ff2adb8d37c8eac2e34c078a5ca514c6f11500e27d4af027e5` | 同一镜像的隔离部署入口和镜像审计通过。镜像审计扫描 12 层和 184 项 Python 安装元数据，离线验证原生 Proxy、产品工厂和 Linux Rust 扩展。`final-acceptance/image-audit-recheck.json` 的 SHA-256 为 `5e963bb2e1db16f4caf6def289405e29e3833166efcac933b6a14f600da5a48c`。 |
| Fork `fb30d7a22607604e81d1b49a35a199fda8a39083` 与 subtree `b9b03fca49e2bf2490957dc8ac7b6253fdcb6e0f` | [Fork 交付分支](https://github.com/Linnanli/litellm/tree/codex/daswork-enterprise-clean-room) 已核对远端 SHA。文件树均为 `cb15397878aeb1863d01f74f63b4c2a711102310`；重复源码审计零匹配，`subtree-preflight/candidate-fb30d7a2-source-audit.json` 的 SHA-256 为 `d5dbd5e2e518550415338bf8ca1f82ef1ca4cd4cb34221fb8718470ddf45fa74`。修复后本机共 26 项测试通过，质量门禁通过。启动反例在联网前捕获修复前的许可域名查询；修复后同一用例未触发查询，非空许可仍被拒绝。`candidate-qa/fb30d7a2-evidence.sha256` 的 SHA-256 为 `274f563c01c58858a98fb53ef63645e898d574f2a73c28a4658bb457e4f841b0`。 |
| Fork `25f196e85ad3c8a4109de9674bc13ccb3a949fff` 与 subtree `1357cb3608d31d543c34c399b99a7f9086635990` | 已核对远端提交和相同的文件树 `d6b18b6e3741ce92f55ebdc262eccaf457bd8209`。4,708 个文件的受限路径、非空 blob 和文件类型审计无匹配，`subtree-preflight/candidate-25f196e8-source-audit.json` 的 SHA-256 为 `339a00796e307f3151089b67745f018ff1ff022f1ca9146dc1eb9ddbe58f6a83`。本机真实 PostgreSQL 的 32 项测试和完整质量门禁通过；关联字段在 JSON 和流式请求中均不进入供应商请求或账本，删除 Tags 防护的变异使回归失败。`candidate-qa/25f196e8-evidence.sha256` 的 SHA-256 为 `b5a8d0b7d494e7048b61b507228646f640a561a2a9ddf52d1c74db2c82479194`。 |
| Linux 候选镜像 `sha256:82af0a44ed181a1d4e233a2357b0915e819c5fb7ab5c4f1d079acda589b0ed07` | 镜像各层、安装依赖及离线运行导入通过，`final-acceptance/25f196e8-20261113T060700Z-ed444b/image-audit.log` 的 SHA-256 为 `98a6158894875de2c6d63c5387d70fbe907739b33766c805395ba05829e2b703`。隔离空库实际执行 `./daswork up`、`./daswork smoke` 和状态检查通过；七服务健康，TLS、预算 schema 及 Hook 拒绝符合预期，未观察到许可查询，测试资源清理后既有部署状态未变化。`product-deployment/daswork-clean-room-48b082fb8446/smoke.log` 的 SHA-256 为 `20ce8521d1d1ac033ebe1741ea0360ce35b2cf255f73ea8a6d43596f57b58eee`。 |
| 同一 Linux 候选镜像的行为 | 真实 PostgreSQL 和 Redis 中，企业、员工和三级部门分别设为零均 422 且零上游，恢复或移除额度后原 Key 成功；兄弟部门额度隔离、过期或删除 Key、伪造 Tags、越权模型和管理权限拒绝符合合同。12 条并发请求只发出 1 条；账本的 8 个调用 ID 各写一次，每笔 `0.026`，归属可信祖先 Tags。`candidate-behavior/budget-20261113T061223Z-fecf5a/candidate-http.jsonl` 的 SHA-256 为 `02d57356164e0b74b7b54f293fb7f974f0ad8c077e0d6c9cbf10d0990b85507f`。在安装后的计价模块回放 12 个上海时间用例全部匹配，`candidate-behavior/25f196e8-date-pricing.json` 的 SHA-256 为 `6c6d80db38a68c440f74ee84ad193747cf38144c265bf40068acd3537c4b91e8`。 |
| 同一镜像的真实 Java/Desktop 联验 | 三个独立项目分别通过正常登录、模型调用和注销撤销原 Key；调岗后原会话续聊、历史费用归属和管理人员权限撤销；零额度返回 422、Redis 断开返回 503，两种拒绝均未调用上游或新增费用，恢复后原 Key 和会话继续使用。`candidate-desktop/c948d36d-NORMAL`、`candidate-desktop/d4f51683-WRITER_TREE_HISTORY` 和 `candidate-desktop/e7276e3d-BUDGET_RECOVERY` 的 `native-session-chain-proof.json` SHA-256 分别为 `b660b96f8c04a047001a38094f6da6541273015250972160eac0a15e5bbd56d6`、`19adb6733b0fbd95a79b1a50382f43490fa21c728df617b8ea2c81eaeb0b86b2` 和 `543ac30023795d04d780fb72eb8c327656ec65b42b3968c79442dce1c30f917b`。 |
| 同一镜像的数据库费率回放 | 两种显式费率在重载、重启和重启后重载保持；删除其中一个部署后，该部署的价格查询为 404，另一个仍正确。10 个检查点、三次价格表重载及零上游、零费用通过。`candidate-behavior/price-replay-20261113T061833Z-682770/candidate-http.jsonl` 的 SHA-256 为 `bffd8723c64d50a4aab6018f6467bbb4e9a1190667947dd423ff812409ae8506`。 |
| 同一镜像的历史报表和 CSV | 历史归属、分页、权限拒绝、按日及按日和模型两种 CSV 的字段和金额均通过。跨上海午夜及 UTC 午夜的三个调用按既有 UTC 报表日期归组。`candidate-reporting/round-20261113T064300Z-77f8ca/comparison.json` 的 SHA-256 为 `28b88019ca43b20858eb9e6027b1efd369e4819b36e6f7a98c3d1eb567f0794e`。 |
| 同一镜像的取消和跨上海月界恢复 | 取消后额度释放且该请求无费用。调岗前发出的流在 PostgreSQL 暂停期间跨月完成；待入账费用由 Redis AOF 持久化。强制停止并恢复 Proxy 和 Redis 后，旧部门的一笔 `0.102` 落账；再次回放只保留同一笔。预算拒绝期间无新增上游请求，上调后原 Key 可继续。`candidate-behavior/fault-20261113T065118Z-e5fd6c/recovery.txt` 及同目录 `ledger-proof.txt` 的 SHA-256 分别为 `2a4665767d587ed85f6a48e7dc0230cd7d034b1c7b5e55dd21e70123afb24929` 和 `8e21f16a0de55f3ab497d8bef55e9bd60cd6b486f36f797d6226f9d2526df6a7`。 |
| 同一镜像的配对性能首轮 | 同一负载下参考与候选均成功入账 448 笔；延迟、吞吐、连接数和排空达标。候选执行 1,277 条 PostgreSQL 语句，超过参考 1,006 条的 125% 上限。`candidate-performance/round-20261113T064530Z-5b8fc6/comparison.json` 的 SHA-256 为 `0447702ebe9c26e7ede87e420909eafb3823f9124b892db8a79c169a0ec9e3b8`。 |
| Fork CI `e6bfd0f89569e5b79397c45c3b1fd18a45f6311d` 与 subtree `1b2993acf` | 导入文件树为 `c4006ebe5d16981711ec16a315180daf4eee9243`，相对 `25f196e8` 只改 GitHub Actions 工作流。该路径不进入候选 Dockerfile 的构建输入。安装从固定锁读取，Rust 在空目录安装固定工具链及组件，解决预装 `cargo-fmt` 冲突。[此轮远端记录](https://github.com/Linnanli/litellm/actions/runs/43381161028)。 |

## 候选复验记录 2026-11-13

候选 fork 为 `042d7af491beaae9872af6879f38ddc34f159972`，subtree 导入提交为 `ea24098508524586fd5eb67e3125becbbedf433a`。远端分支与导入文件树 `71f06648d4770aa7bbb5e9d6e2b7f9253d97ccde` 已核对。以下文件路径均相对于 `management/testing/results/litellm-clean-room-20261113/`。

| 范围 | 已验证事实 |
| --- | --- |
| 源码和质量 | 4,709 个文件与 216 项受限参考条目的路径和非空 blob 无匹配。`subtree-preflight/candidate-042d7af4-source-audit.json` 的 SHA-256 为 `b9c3f2daeb20ba6587365a178cf7ccbe24aa1119be0ca56f0a88f5d70d682dba`。`make check-daswork` 和真实 PostgreSQL/Redis 的 36 项测试通过。四项并发回归覆盖提前完成 Redis 探测、同步预占及结算后重读；恢复旧次序会使其中三项失败。`candidate-qa/042d7af4-evidence.sha256` 的 SHA-256 为 `707e20be1a3edc3f5f796c29f0e2aa903f3c6efff73ddf4c405ee1a5648de18a`。 |
| Linux 镜像 | `sha256:59605b7c57c90f26170d53cbb974248b1a28fe3dfce635ce96ce2bd59cb5c9fb`。首次构建已完成层、配置、manifest 导出及标记；本机 Docker 存储在解包时空间耗尽。恢复存储后以原摘要读取全部镜像层，并在断网容器中验证 Proxy、网关及 Rust 扩展导入，源码标签与本节提交一致。构建日志 `candidate-build/042d7af4-build-first-io-failure.log` 和审计 `candidate-build/042d7af4-recovered-image-audit.log` 的 SHA-256 分别为 `af621e852935bf1c5844b38e0a40d227eae8302a6c84d81c88fa1523a24b3b3d`、`dc54c87a0659ddb6c7413473302620c3289092eba9c69d723e0844771432d74b`。 |
| 远端 CI | [该提交的 GitHub Actions](https://github.com/Linnanli/litellm/actions/runs/43382219361) 完整通过，包括锁定依赖安装、质量检查、真实数据库测试和镜像构建。`candidate-qa/042d7af4-ci.json` 的 SHA-256 为 `3595d4d4cb4efa2b2632399b30e0e98f54927ade6a888afec20c9c80df730060`。 |
| 隔离部署入口 | 同一镜像通过隔离空库 `./daswork up`、`./daswork smoke`，确认七个服务、管理入口、网关 TLS、预算 schema 和 Hook 的拒绝路径。无许可查询，隔离资源清理后既有部署状态无差异。`product-deployment/daswork-clean-room-3fd4f87a6555/smoke.log` 的 SHA-256 为 `64f275a6264894f184db6fc74cc4e6467259a64d88e75a3519448cc5c9a21f2f`。 |
| 同一镜像的行为及客户端 | 三条现有 Desktop 路径均通过，证据分别在 `candidate-desktop/e2779d0c-NORMAL`、`e9a61985-BUDGET_RECOVERY` 和 `62bd1d3b-WRITER_TREE_HISTORY`。五层预算、取消、跨月恢复及重复回放、价格重载与重启、空模型、UTC 历史报表和 CSV 通过。跨月 `candidate-behavior/fault-20261113T072900Z-034b33/ledger-proof.txt` 的 SHA-256 为 `8fcaea5ae371981dc811e7493ef2cf4f28afa15bf6b228477a74441acd5857fd`；`candidate-reporting/round-20261113T073509Z-ecccbf/comparison.json` 的 SHA-256 为 `e5c86e6f4fddb47d787f842bd51acf52ac3d3a9b1575353b9c9fb24ecc74dc98`。 |
| Java CSV 上限与权限 | 较早 Java 镜像复现了已知的注销 500。换用包含既有修复的生产 Java 镜像 `sha256:6fcb8319cf505bce28876c31b52371da332b4ae151d65e5d9a756d4912c1b2d3` 后，空结果和 10,000 行的下载与原生响应字节相同；10,001 行及超过 4 MiB 分别返回 413，查询中注销返回 401 `AUTH_REVOKED`，组织版本变化返回 409 `USAGE_SCOPE_CHANGED`，四种拒绝均无附件。`candidate-desktop/175545bd-JAVA_CSV_BOUNDARY` 下的 `clean-room-java-csv-proof.json` SHA-256 为 `c79b9b5a0bb0b9ffd471b2449ce9ecbae4989c42a0c348b31d5e669adb2878ee`。 |
| 配对性能 | 两边均只入账 448 笔，延迟、吞吐、连接数及排空达标。候选共 1,164 条 SQL（664 次预算查询、448 次结算写入），同轮参考共 571 条。参考的后台语句数随轮次变化，不能借用上一轮参考结果判定通过。`candidate-performance/round-20261113T071349Z-fcd138/comparison.json` 的 SHA-256 为 `19283021503b64e07528a48f37419dcefeadfa2c003fee50975948a3fdbc74f3`。 |

该候选未通过配对 PostgreSQL 语句数门槛，由下一节的候选替代。

## 候选验收记录 2026-11-13

[Fork 候选 `a530cd8b`](https://github.com/Linnanli/litellm/commit/a530cd8b8747e1dcfe15b8153d1e3c60de3bffe9) 已导入 dasCowork 的 `codex/litellm-clean-room`，subtree 导入提交为 `7174cf3b4b3f7d0781d8c2237d7e3633c73a3a07`。远端提交与主仓 `litellm/` 的文件树均为 `1b6e4a004b219a2c4f1be852794fe77cfaa1633f`。以下证据路径相对于 `management/testing/results/litellm-clean-room-20261113/`。

预算读取和费用结算各自最多等候 6 毫秒，每批最多 16 项，复用原有 Prisma 连接池和 Redis 持久记录。预算判断仍使用当次数据库快照及进程内预占；结算按调用 ID 去重，保留请求发出时的归属及已有月界规则。

| 范围 | 已验证事实 |
| --- | --- |
| 源码和质量 | 4,710 个文件与 216 项受限参考条目的路径及非空 blob 无匹配。`make check-daswork` 和真实 PostgreSQL、Redis 的 41 项测试通过；新包零类型诊断，开源核心相对审查基线无新增诊断。测试覆盖同批不同 Key 的权限隔离、跨月结算、并发预算、重复入账和失败恢复。主仓部署及 Compose 配置 27 项通过，联验代码的类型和 lint 检查通过。证据为 `subtree-preflight/candidate-a530cd8b-source-audit.json`、`candidate-qa/a530cd8b/evidence.sha256` 及 `candidate-qa/a530cd8b/host-evidence.sha256`。 |
| 远端 CI | [该提交的 GitHub Actions](https://github.com/Linnanli/litellm/actions/runs/43388151015) 完整通过，包括依赖锁、质量检查、真实数据库测试和镜像构建。`codex/daswork-enterprise-clean-room` 分支已启用 `gateway` 必过检查，对管理员同样生效。结果及分支设置回读见 `candidate-qa/a530cd8b-ci.json` 和 `candidate-qa/a530cd8b-protection.json`。 |
| Linux 镜像 | `sha256:95ad3aed7e262e9aead3d3e2e5a1cfda5876ae059f48abf40acd22b0f976c333`。核对镜像各层、安装依赖及断网运行导入，无上游企业源码或企业包；镜像源码标签与本节提交、文件树一致。 |
| 配对性能 | 同轮参考执行 1,000 条 PostgreSQL 语句，候选 549 条；两边都按调用 ID 恰好入账 448 笔，每笔 `0.026`。并发 2、4、8 的候选 p95 为 77、221、509 毫秒，参考为 138、364、463 毫秒；候选吞吐均达标。连接峰值为候选 3、参考 4，候选排空 0.64 秒。所有指标通过首批规格的原定门槛。证据 `candidate-performance/round-20261113T075049Z-f17dea/comparison.json`。 |
| 隔离部署 | 同一镜像在新建项目及空白 PostgreSQL/Redis 上运行实际 `./daswork up` 和 `./daswork smoke`，七个服务、管理入口、网关 TLS、预算 schema 和 Hook 拒绝均通过。未观察到许可查询；测试资源已清理，既有部署无变化。证据 `product-deployment/daswork-clean-room-6909810083f0/smoke.log`。 |
| Desktop 和现有 Java | 实际登录、推理、注销撤销原 Key 通过；超额 422 和 Redis 中断 503 都无新增上游，恢复后同一 Key 和会话可继续；调岗前后的两笔费用保留各自部门归属，撤销管理权限后历史不可见。三轮分别在 `candidate-desktop/e6e425f1-NORMAL`、`candidate-desktop/d6d89469-BUDGET_RECOVERY`、`candidate-desktop/be2caeb9-WRITER_TREE_HISTORY`。报告的结构化 `nativeProfile.cleanRoom` 字段核对了候选源码、实际镜像、产品入口及无企业包、无许可；此前报告的自由文本 `scope` 沿用了参考版说明，已修正生成代码。 |
| Java CSV 上限与权限 | 现有 Java 镜像 `sha256:6fcb8319cf505bce28876c31b52371da332b4ae151d65e5d9a756d4912c1b2d3` 的空结果及 10,000 行下载与原生响应字节一致；10,001 行和超过 4 MiB 各返回 413。查询中注销返回 401 `AUTH_REVOKED`，组织范围变化返回 409 `USAGE_SCOPE_CHANGED`，四次拒绝均无附件。证据在 `candidate-desktop/257e618a-JAVA_CSV_BOUNDARY`。 |
| 直接网关的准入和预算 | 企业、员工及三级部门均通过零额度拒绝和恢复；同时覆盖兄弟部门隔离、伪造 Tags、过期或撤销 Key、越权模型和管理权限。12 条并发请求只有 1 条到达上游。账本的 8 个调用 ID 各写一次，每笔 `0.026`，归属可信祖先 Tags。证据 `candidate-behavior/budget-20261113T081017Z-f58297/candidate-http.jsonl`。 |
| 取消、跨月与持久恢复 | 取消释放额度且无费用。调岗前发出的流在 PostgreSQL 暂停期间跨上海月界完成，费用写入 Redis AOF。强制重启网关和 Redis 后，按原归属补记 `0.102`；重复回放仍仅一条账目，恢复后原 Key 可用。证据 `candidate-behavior/fault-20261113T081114Z-8db392/ledger-proof.txt` 及同目录 `recovery.txt`。 |
| 模型与计价 | 空模型健康检查持续为 200，管理员模型清单为空数组，无凭据返回 401。两套数据库费率在重载、重启、重启后重载均保持；删除的部署返回 404。镜像内 12 个上海时间分时费率用例通过。证据在 `candidate-behavior/empty-model-20261113T081411Z-374a72`、`candidate-behavior/price-replay-20261113T081311Z-808fa7` 及总验收目录的 `date-pricing.log`。 |
| 历史报表与 CSV | 日聚合、Tag 历史、日志和分页结果符合合同。跨上海午夜及 UTC 午夜的费用按既有 UTC 报表日期归组；按日及按日和模型两种 CSV 的字段与金额通过。证据 `candidate-reporting/round-20261113T081507Z-096fcd/comparison.json`。 |

2026-11-13，候选 `a530cd8b` 在本节列明的场景下通过重写交付验收。[证据清单](litellm-enterprise-clean-room-evidence-20261113.json) 将同一镜像的 13 组验收、源码审计和远端 CI 关联到 60 份证据文件，清单 SHA-256 为 `d4a5ab5eae4c2a33d23ff47a0ec3d05435f325b272790c6b399a2c718d400eac`。当前行为一致性结论以[逐项审查执行文档](litellm-enterprise-behavior-parity-execution-plan.md)为准；正式上线及存量切换另行执行。

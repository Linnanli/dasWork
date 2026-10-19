# 固定源码 API 合同开发夹具

`build-image.sh` 默认只装载提交 `246c0e126b6ef09654af058a9f0cb966ad78c18d` 的已跟踪源码，并按其 schema 重新生成 Prisma client。镜像保留旧 1.104.2 基础镜像的 Python 依赖与已安装包元数据；实际导入 `/snapshot` 中 core 1.106.0 / enterprise 0.1.76 / extras 0.4.108 的源码。没有编译目标 Rust 扩展。仅用于开发期 HTTP/数据库合同验证，不是目标发布镜像、完整依赖验证或正式企业能力验收。显式集成补丁构建另有独立标签和补丁身份，见本文末节；不能将该变体称为未修改固定源码。

默认启动保留原版授权检查；`NativeV1SourceContractIT` 继续验证无授权 Organization 返回 403。独立 `NativeV1EnterpriseDevelopmentIT` 显式设置测试开关，由测试启动器在进程内模拟 `LicenseCheck.is_premium`，仅允许隔离测试数据库 `key-postgres/native_keys`。不修改固定参考源码、不伪造 license，不进入生产镜像或部署配置。模拟结果只算开发合同验证，不能作为正式企业能力验收。测试只使用隔离 PostgreSQL 和假凭据，不发送 Provider 推理。

```sh
bash management/testing/native-source-contract/build-image.sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NativeSecretContentHmacTest,NativeCredentialApiAdapterTest,NativeV1ContractsTest,NativeV1AdminAdapterTest -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeV1SourceContractIT,NativeV1EnterpriseDevelopmentIT,NativeV1MigrationIT -Ddaswork.native.source=true -Ddaswork.native.mock-license=true verify
```

源码合同与模拟企业授权套件默认均不启用，分别要求 `daswork.native.source=true` 和 `daswork.native.mock-license=true`。模拟开关只存在测试容器，应用自身没有授权绕过配置。所有端口绑定回环地址，容器/网络由 Testcontainers 回收。

本轮增加 `NativeProviderCredentialIT` 的实际业务 PG 命令/回执/outbox/发送占用故障验证。该类的 LiteLLM HTTP 边界使用故障替身；`NativeV1SourceContractIT.nativeProviderIntentCrossesIndependentBusinessAndLiteLlmDatabasesWithoutJavaSecretStorage` 另将同一 Java 服务接到固定源码 HTTPS API，业务元数据与 LiteLLM 分处两个独立数据库，保留原授权检查，仅模拟 Web 会话传输。两者都不调用 Provider 推理。

```sh
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NativeProviderCredentialContractsTest,NativeSecretContentHmacTest -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeProviderCredentialIT,AiOperationIT,ProviderCredentialIT,NativeV1MigrationIT,NativeV1SourceContractIT -Ddaswork.native.source=true verify
```

可选原生管理通道由 `enterprise.ai.native-management.enabled=true` 启用，独立配置 `admin-origin`、`admin-certificate-sha256`、`admin-trust-store`、`admin-trust-store-password`、`admin-master-key`（均位于 `enterprise.ai.native-management` 下）。使用固定证书的私有 HTTPS，不依赖执行 Key 分发 Redis；配置值由部署的秘密配置源提供。内容证明另用 `enterprise.native-secret-content.current-key-id` 和 `enterprise.native-secret-content.keys`，不复用命令或旧卷密钥。缺配置时新写拒绝，历史同号回执仍需原内容/命令验证密钥；O08 还需当前 Web 管理会话。

原生 P08/O08 需显式 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1` 和 body 的 contractVersion/executionBackend。当前仅完整 apiKey REPLACE；P05 已接入独立只读元数据与 Provider 的“LiteLLM 凭据”页，P08/O08 已接入独立写入/同值重输 UI，P09 仍待采用/引用/退役证明。原生 UI 超时后只查询原命令，404 不重发秘密；输入在发送、关闭/放弃及失权时清除。能力响应只描述本地配置，不等于有效企业授权。P05 无需在线原生通道或 HMAC key，不返回 content proof/native name/掩码值，业务引用以外的核查仍返回未知。直接 ACK 与本地查询均已核对后仍显示 `NATIVE_ADOPTION_UNVERIFIED`；本轮不把它们视为全 worker 采用或业务生效。旧界面及无版本头的请求继续使用旧合同，显式原生头禁止落入旧卷查询/删除。


`NativeModelApiAdapterTest` 用真实 TLS 连接注入丢失回包、原身份/凭据/成本漂移、缺失或重复查询结果和错误响应；检查 transport 不自动重发且 PG 事务内不发送。`NativeV1SourceContractIT.independentDatabaseModelPricesCoexistAndTagBudgetKeepsItsOriginalCycle` 现通过同一个模型适配器创建两个固定 ID/不同价格的部署，以相同命名假凭据验证 input/output/cache-read 字段和原元数据的严格本地查回。POST 支持固定源码 canonical 对象及 Prisma JSON 字符串 model_info；响应中的加密 params 不进入回执。fixture 的合成 CNY 标签/价格不证明实际人民币成本或费用预算执行。默认无授权 Organization 403 继续实测。

V044 现已把内部 NativeModelRegistrationService、持久发送占用和 MODEL_REGISTER worker 接到同一适配器。上述双数据库业务用例在原生凭据原回执之后冻结独立模型候选，经真实 outbox/worker 创建原部署并严格查回；重复命令返回原 operation，直接 ACK 与本地观察都存在仍不启用模型，后续实际成本采样的拒绝原因见下文。NativeModelRegistrationIT 另在真实 PG 注入丢回包、并发/租约接管、占用后崩溃、原会话撤权、恢复授权、取消/凭据封锁和晚到回执等故障。占用后不能再发 POST，查回不补 ACK，UNKNOWN 不转成零引用或允许 DELETE。

V045 已提供 M07/M11 显式原生合同和原生只读版本查询。双数据库用例现经过 M07/M11 服务，保存原凭据映射、带依据的 CNY 声明和原 MODEL_REGISTER 意图；不再手工插入这些候选。真实 Spring HTTP 另验证权限/字段/来源缺失，尚无完整真实公开 HTTP 正向写入验收。完整成本目录/有效人民币价格依据、全服务采用与物理退役仍需后续完成；本进程 GET 不能作为全部服务采用或不存在的证明。测试夹具依赖层仍不是精确目标发行环境；保留授权检查的开发合同证据不代替有效授权企业验收。


V046 成本样本开发验证：`NativeModelCostApiAdapterTest` 使用真实 TLS 检查三次只读 GET、精确小数/嵌套继承费率、来源前后漂移、错误脱敏和事务内禁网络；`NativeModelRegistrationIT` 使用真实 PG 检查样本不可变/去重、失败新观察、费率漂移、取消竞态、原身份与 ACK 分离及 M10 精确安全查询。固定源码双数据库用例经过 M07/M11，实际采样确认声明费率匹配仍保持人民币来源未核验；另两个离线同 backend 部署验证原生继承的 flex/priority 价格和独立成本身份，并探测目录重载及隔离进程重启后的可读性：可读必须与原摘要一致，不可读必须保持 NATIVE_MODEL_COST_UNVERIFIED。探测通过不计冻结验收通过。所有 api_base 为离线测试地址，不调用 Provider 推理。固定源码开发夹具的依赖层仍非精确目标发行环境，这些证据不能替代正式授权 EB01–EB06 或所有进程的成本冻结验收。

字段/目录清单检查（不运行原生、不评估金额）：`python3 management/testing/native-source-contract/generate-cost-schema.py --check`；预期固定 146 个字段及 Git blob `bf7f1db7a318fcb4199629d56af05e35f913af3d`。目录变化需审核后显式 `--write`，不得静默刷新生产价格。


开发运行时的刷新探测暴露了额外缺口：重载成本目录后，原 deployment 的实际成本入口可能不可读。测试按真实响应记录 `MATCHED_MANAGEMENT_SAMPLE` 或 `UNAVAILABLE_QUALIFICATION_REFUSED`；可读时必须与原完整价格摘要一致，不可读时必须拒绝资格。隔离进程重启后再次进行相同探测。此类探测通过只表示实际结果被如实保留且缺失时拒绝，不能计为成本冻结验收通过；当前依赖层非精确目标发行环境，也不能据此认定目标正式运行时已通过或已修复。原币种、全服务采用和冻结门禁继续保留。


最终探测结果：首次目录重载后两个 deployment 成本入口均不可读；Docker 重启改变了动态宿主端口，刷新端口/重建 TLS 后管理通道恢复，两个原价格摘要匹配；再次目录重载后入口又不可读。原始缓存端口导致的健康探测失败属于夹具问题，不能视为运行时重启失败。冻结验收明确未通过，保留源运行时/采用调查项；探测只证实缺失事实不会授权模型。完整过程和早期失败见 [成本观察报告](../results/litellm-native-v1-cost-observation-20261016.json)。


## 空目录启动后的成本回放补丁

固定源码的默认空 Router 在后续 DB 部署加入后没有登记成本回放；因此目录重载会丢失该部署的成本项。省略参数、显式空列表、初始已有模型三种离线对照验证区分了这个问题与依赖层、动态宿主端口问题。集成补丁与内容锁定清单见 [cost-replay-v1](../../litellm-runtime/cost-replay-v1/README.md)。构建器默认保持未修改基线；只有显式 `--runtime-cost-replay` 才对导出快照应用非授权补丁，并构建独立 `246c0e12-cost-replay-v1` 标签。HTTP 测试通过 `-Ddaswork.native.cost-replay-patch=true` 选择该镜像，并严格要求重载/重启后摘要仍匹配和删除后成本不复活。

补丁开发镜像仍使用旧依赖层，不代表精确目标发行或正式企业验收；补丁身份必须单独记录，不能用基础版本号掩盖本地变更。无授权 Organization 403、CNY 来源及完整服务集合门禁保留。

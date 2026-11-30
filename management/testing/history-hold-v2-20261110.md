# Hold/V2 与独立诊断验收归档（2026-11-10）

本文件保留旧版本的命令、断言范围和结果。部分历史命令对应的入口与夹具已退役。当前验证见[测试指南](README.md)。

## 统一工作台验收入口（2026-10-20 批次）

桌面验收只通过生产 Main、preload 和原工作台。构建后从仓库根目录运行：

```sh
npm --prefix desktop-app run build
node desktop-app/scripts/verify-workbench-native-chat.mjs
node desktop-app/scripts/verify-workbench-native-chat.mjs --queued-follow-up
node desktop-app/scripts/verify-workbench-native-chat.mjs --steer
node desktop-app/scripts/verify-workbench-native-chat.mjs --tools
node desktop-app/scripts/verify-workbench-native-chat.mjs --auto-compact
node desktop-app/scripts/verify-workbench-native-chat.mjs --skills
node desktop-app/scripts/verify-workbench-native-chat.mjs --plugins
node desktop-app/scripts/verify-workbench-native-chat.mjs --goal
node desktop-app/scripts/verify-workbench-native-chat.mjs --goal-existing
node desktop-app/scripts/verify-workbench-native-chat.mjs --cold-restart
node desktop-app/scripts/verify-workbench-native-chat.mjs --git-commit
node desktop-app/scripts/verify-workbench-native-chat.mjs --git-commit --scenario git-model-unavailable
node desktop-app/scripts/verify-workbench-native-chat.mjs --git-commit --scenario git-cancel-before-send
node desktop-app/scripts/verify-workbench-native-chat.mjs --git-commit --scenario git-cancel-stream
node desktop-app/scripts/verify-workbench-native-chat.mjs --git-commit --scenario lost-confirm-ack
node desktop-app/scripts/verify-workbench-native-chat.mjs --scenario lost-confirm-ack
node desktop-app/scripts/verify-workbench-native-chat.mjs --scenario wrong-turn
node desktop-app/scripts/verify-workbench-native-chat.mjs --scenario authentication-failure
```

默认场景验证同任务/thread 三轮、不同短期 Key、原终态签名、丢生命周期/闭合回执后只 GET，以及刷新零新增调用。`--scenario` 验证单轮拒绝或不确定结果；本地登录、业务权威和 Provider 响应都是明确夹具，不计真实 Java、企业授权或 CNY 验收。旧公开 `enterpriseChat`、`enterpriseCatalog`、`enterpriseTasks` 不再存在，旧独立员工聊天、followup、continuation 和 Java 包装脚本已由此入口替代；原 IPC 回包故障用例不再针对已删除入口运行，丢网络回执的恢复场景改由实际工作台验证。以上说明当前入口和断言范围；本轮结果及分轮复测事实记入分支拆分记录。

2026-10-27 的[受管入口逐项验收](../../docs/specs/litellm-managed-entry-acceptance-20261027.md)另保留逐轮失败、修复及复验。`--queued-follow-up` 核对自动发送而不再次点击，`--auto-compact` 用合成 usage 触发原生自动压缩，`--cold-restart` 只核对完成后的历史恢复及零新增调用。当前本地夹具按 V2 bootstrap 身份显式选择保留的 V1 hold，不能当作 V2 最终原子准入整链。长工具自然到期、同连接凭据隔离和原生进程重启的独立探针使用 `node desktop-app/scripts/verify-native-provider-key-refresh.mjs /tmp/native-key-refresh.json --long`；它不包含 Main、Java 或 LiteLLM，不与工作台夹具拼接为整链证据。

`--git-commit` 通过原提交弹窗生成并提交，在同一临时仓库核对原结果查询、刷新、完整 Main 重启、线程归档/聊天列表隔离及凭据清理。取消场景核对零暂存/提交，流式场景向原生连接实际转发部分 SSE，UNKNOWN 保留原记录；模型不可用场景核对零执行。Java/LiteLLM 联验在现有完整 employee + atomic-admission 模式上追加 `-Ddaswork.native.desktop-diagnostic-git-commit=true`，复用同一个 `NativeDiagnosticWorkbenchIT` 和生产员工入口，具体命令与各轮状态见 [L11 报告](results/litellm-git-commit-message-20261027.json)。本地网络场景与真实 V2 联验分别记录，不相互替代。

2026-10-27 当批结论（旧任务 Key/V2 链路）：L11 本机实现、四项网络场景、完整 Desktop 基线及真实 Java/LiteLLM V2 员工 Git 正向验收通过。正式企业许可、真实供应商 CNY/收费、完整预算边界及其他部署拓扑仍未验收，不因本次通过关闭 L23。

实际 Java/PG 联验继续由 `NativeTurnActivationIT` 的 `daswork.native.desktop-java=true` 和 `daswork.native.desktop-java-terminal=true` 显式门禁启动。Java 自动以临时 0600 配置调用统一脚本的 `--java-refusal` 或 `--scenario`，核验原签名任务/准备、真实 Key 拒绝、可见停止按钮、生命周期原 GET 恢复，以及缺少实际发送来源时闭合明确拒绝；deadline 场景使用原 Java/PG 时钟。不得把手写本地配置或夹具权威当作该联验通过。

实际桌面诊断到 Java 的联调由 `NativeDiagnosticWorkbenchIT` 单独持有隔离 PostgreSQL/Redis、TLS CA 和随机端口。先构建 Desktop，再在 `management/backend` 执行：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeDiagnosticSuiteOutcomeTest -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeDiagnosticWorkbenchIT -Dfailsafe.failIfNoSpecifiedTests=false \
  -Ddaswork.native.desktop-diagnostic=true
```

该用例自动向 `verify-workbench-native-diagnostic.mjs` 交付临时 0600 配置并清理；不依赖共享数据库、已有登录文件或 `.env.local`。实际 Main 通过 preload 白名单操作，固定 app-server 来自项目依赖；Java 的会话登录上下文、已受理检查、原生 Key/readback 及 HTTPS 模型响应仍是夹具。`target/native-diagnostic-workbench.json` 保留脱敏 HTTP 计数、七次原生 thread/turn/调用身份与功能视图，JUnit 同时核对正常数据库约束和一次交付。它不会发放生产资格，也不覆盖打包系统链接或真实 LiteLLM 预算。

在上述命令追加 `-Ddaswork.native.desktop-diagnostic-litellm=true` 可运行[真实 LiteLLM 开发运行时增量](results/litellm-native-diagnostic-litellm-workbench-20261022.json)。它另持有原生 PostgreSQL、固定 `daswork/litellm-native-policy:246c0e12-yaml-config-v1` 镜像及真实 mTLS 控制接口，核对镜像 ID 和全部策略模块摘要；通过原签发服务/操作租约生成一次受限 Key，再由实际 Main 私有领取，七次 Responses 和八项功能结果、原报告入库及原 Key 删除读回通过。结果保存在 `target/native-diagnostic-workbench-litellm{,-node}.json`。模拟许可启动器只允许 `DASWORK_NATIVE_CONTRACT_TEST=1`、显式模拟开关及 `key-postgres/native_keys` 隔离数据库；生产模块不导入它。

该模式的已受理检查、候选创建确认、Java 业务预算路径解析和登录上下文仍是前置夹具，完整 handler 调度/清理 worker、原生预算边界、真实供应商费用、资格激活均未验收。本地 Provider 仅返回合成 Responses，不读取 `.env.local`、不产生供应商费用。联调发现原生只加载 `.yaml/.yml`，旧 `.json` 夹具使用户预算按 UTC 重置；已修正夹具，并在生产 ASGI 工厂提前拒绝不支持的扩展名。有效 YAML 启动及三类不支持扩展名的两项定向原生测试通过。

同时追加 `-Ddaswork.native.desktop-diagnostic-worker=true` 可覆盖上述模式未包含的生产检查调度、自动 Key 清理和实际原生费用读回。当前测试驱动在 Main 登录后，通过仅存在于隔离夹具的本机随机路径启动 Spring 工作者并只读等待 `CHECKING`，随后启动 Main 原检查；不在生产 bootstrap 请求内等待工作者，不推进业务阶段。诊断及清理后由管理员 Web 身份调用生产费用读取服务。结果另存 `target/native-diagnostic-workbench-worker{,-node}.json`；旧轮最终 JUnit XML 归档为 `target/native-diagnostic-workbench-worker-junit.xml`。该模式仍不替代真实业务受理/预算路径预检、供应商费用与资格激活，旧轮边界见[报告](results/litellm-native-diagnostic-worker-fees-20261022.json)。

用户指定的本机 Docker Compose 开发测试使用以上三个开关，再追加 `-Ddaswork.native.desktop-diagnostic-compose=true`。当前测试创建两个独立项目：原基础设施清单 `compose.native-workbench.yml` 持有业务 PostgreSQL、Redis、原生 PostgreSQL 和一次性 schema 初始化容器，原网关清单 `compose.native-workbench-gateway.yml` 只持有一个 LiteLLM；两者共享本次专用网络。Java 控制器/工作者及 Electron 仍在宿主进程运行。镜像必须已安装，核对固定原生镜像 ID 和策略模块摘要，不自动拉取。所有发布端口只绑定回环，数据库使用临时存储；随机凭据和 TLS 文件位于权限受限的临时目录，结束后分别清理两个项目并复查容器、网络和卷为空。该模式结果仍存 `target/native-diagnostic-workbench-compose{,-node,-cleanup}.json`；拆分前的单项目历史结果见[旧轮报告](results/litellm-native-diagnostic-compose-20261022.json)，不能用当前清单摘要替代其历史摘要。

该模式不读取旧 `deployments/ai-gateway-validation/.env.local`，也不连接或修改现有 Compose 项目、共享数据库或持久卷。网关现以精确 CLI 工厂、显式单 worker 和 TLS 4000 启动；隔离测试的 `sitecustomize` 仅在明确 uvicorn 模块启动且两个模拟开关及数据库范围全部满足时安装许可夹具，不修改成品生产模块。入口观察还不等于完整签名 PID 来源或业务资格。基础设施就绪后才创建原测试会话和检查意图，不延长已受理检查或生产租约。业务受理前检、人民币供应商依据、激活及员工正向仍单独接通和验收。

在上述四个开关基础上追加 `-Ddaswork.native.desktop-diagnostic-subjects=true`，可去掉主体/预算解析替身。生产 `NativeSubjectService.plan/provision` 经原生 API 建立企业与根/父/叶部门，读取月周期并按正常数据库约束完成四份映射及 11 步发送记录；独立诊断 User/Team 经原生接口预置，生产解析器加载 SHA 固定来源，读回真实成员关系与四层预算，生产 Key 发送者再次核对。结果和清理另存 `target/native-diagnostic-workbench-subjects{,-node,-cleanup}.json`，XML 归档为 `target/native-diagnostic-workbench-subjects-{adapter-,outcome-}junit.xml` 及 `target/native-diagnostic-workbench-subjects-junit.xml`，完整命令见[报告](results/litellm-native-diagnostic-subjects-20261022.json)。原检查受理仍直接预置，供应商人民币审核/价格、生产入口/PID 来源尚未加入同次前检；错误观测仅保留固定类别、耗时和有界响应摘要，失败后仍等待原 worker 清理。首轮 400 根因保持未解决，不放宽生产期限或反复重试未知签发。

当前配置观察模式在主体模式上追加 `-Ddaswork.native.desktop-diagnostic-configuration=true`，通过单管理通道核对模型版本、凭据及实际价格，不依赖 fleet／PID／逐 worker 采集。历史入口／PID／进程配置各轮结果仍按原范围解释，完整证据保留在 `results/`；相关旧测试开关和采集器已删除。

### 当前实际 Java 桌面联验的复现前提

本轮使用 OpenSSL 3、当前七模块策略层及原生产 Electron 构建。下列命令针对 2026-10-20 清理后的源码；下方 2026-10-17 的历史默认镜像和模块记录保持原含义。先从仓库根目录核对基础镜像并离线构建一个独立测试 tag：

```sh
docker image inspect daswork/litellm-native-runtime:246c0e12-cost-replay-v1 --format '{{.Id}}'
# 本轮基础 ID：sha256:d28bef044eefe86d97ea3ffa3669e62ca15e2dd063ad63497864b4a10195ef12

docker build --pull=false --network=none \
  --build-arg NATIVE_RUNTIME=daswork/litellm-native-runtime:246c0e12-cost-replay-v1 \
  -t daswork/litellm-native-cleanup-20261020-policy:workbench-java \
  management/litellm-runtime/native-policy-v1

docker image inspect daswork/litellm-native-cleanup-20261020-policy:workbench-java --format '{{.Id}}'
# 本轮结果 ID：sha256:e3ec3418583fd42490acfca96887cb598a41efdac76712de303817919898995f
```

基础镜像必须已在本机，构建不拉取依赖或覆盖旧 tag。运行前须确认实际 ID 与本轮冻结值一致；Java 夹具还会核对 runtime 安装清单、全部策略模块（当前含 credential.py 共八个）及三个许可门禁源码摘要，不符时直接拒绝。旧镜像需以新 tag 重建后才能跑当前源码联验。镜像构建成功不代表企业授权或模型资格通过。

在 `management/backend` 执行两个实际桌面方法。`/usr/local/bin` 中必须是支持夹具 `x509 -days 0` 的 OpenSSL 3；两个 image 参数分别固定 tag 与容器启动后的实际 ID：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  '-Dtest=ModelGrantIT' \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Dfailsafe.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessActualEmployeeSignsJavaPreparationAndRetainsNativeKeyRefusal+businessActualMainReportsNativeTerminalToJava' \
  -Ddaswork.native.desktop-java=true \
  -Ddaswork.native.desktop-java-terminal=true \
  -Ddaswork.native.desktop-java.image=daswork/litellm-native-cleanup-20261020-policy:workbench-java \
  -Ddaswork.native.desktop-java.image-id=sha256:e3ec3418583fd42490acfca96887cb598a41efdac76712de303817919898995f
```

pending-hold 夹具冻结真实 PG 活动限额为 8 秒，早于随后创建的 9 秒 hold 和 9.5 秒网关轮询；另外两个 deadline 场景为 20 秒。验证保留真实 PG 至少经过 8/20 秒、原 claim 响应前唯一执行进程在到期后 4 秒内停止、最终全部所属进程退出，以及 UNKNOWN 和零伪造 lifecycle 断言。终态后合法 metadata/history 连接与实际执行进程分别核对。生产期限、hold 规则和网关轮询规则未改。各次首次失败、夹具修正、生产缺陷与定向复验分轮记录在[本轮机器汇总](results/litellm-native-cleanup-20261020.json)，不累加重复用例，也不将生产 Key 拒绝等同于完整企业正向推理。

本轮实际结果为上一轮 7 个 terminal 通过，再对修复后的原 Stop 链单独复验 Keyrefusal 1 项通过；没有重复运行已通过的 7 项，也不宣称上述 8 项在同一轮全部通过。最终归档保留原 8 项 XML 中的旧 Keyrefusal 失败，另存最终单项成功 XML；以机器汇总的分轮范围读取结果。Keyrefusal 暴露的生产 pre-turn Stop 缺陷已通过仅工作台声明的 interrupt 能力修正，普通 Native 仍等待真实 turn 边界；专项 4 文件 146 项及最终 lint、类型、构建、边界检查通过，完整单元轮次未再次执行。

下方有日期的旧批次保留原始验证范围与报告含义，旧文件名不是当前执行入口。新安装使用原生专用数据库基线；已有旧 AI 开发库需人工选择重建，任何验收命令都不应自动转换或清空现有库/卷。

## 真实原生首请求签名确认协议夹具

下方命令对应[旧请求暂扣脚本](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/desktop-app/scripts/verify-native-provider-request-hold.mjs)和同一提交中的[夹具单测](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/desktop-app/scripts/tests/native-request-hold.node-test.mjs)。从该提交查阅旧测试和复现命令。

`desktop-app/scripts/verify-native-provider-request-hold.mjs` 仅通过 AI-free client 驱动锁定 app-server；`scripts/fixtures/native-request-hold-fixture.mjs` 是内存测试状态机，不允许作为生产网关、权限来源或持久 once-send 实现。签名、Key、撤权、网关和上游均为明确夹具；初始 Key 已可由夹具命令取得，不证明生产创建前可信 bootstrap。所有 HTTP 绑定随机本机端口，env 使用隔离白名单，不读取 Provider 凭据，不进行付费推理。

```sh
cd desktop-app
npm run test:codex-verifiers
node scripts/verify-native-provider-request-hold.mjs /absolute/path/to/request-hold-report.json
node scripts/verify-native-provider-auth-cache.mjs /absolute/path/to/auth-cache-report.json
```

新脚本验证确认前零上游、签名/原 turn/原 attempt 绑定、超时/撤权/重放、401 刷新到不同 Key 仍最多一次上游、UNKNOWN、工具续接独立确认和并发隔离。原 auth/cache 脚本新增 JSON 解析内容摘要断言，区分对象字段顺序变化与请求内容变化。该摘要只是相关性候选；生产不得据此跳过签名、当前权限和持久原发送占用，也须冻结数字/重复键/编码并验证多 worker。当前 33 项验证器单元、11 项原生流程检查、10 项 auth/cache 回归通过；运行结果、版本/源摘要和清理见 [阶段报告](results/litellm-native-request-hold-20261016.json)。

没有实现或验证生产 OS 进程来源、Electron Main/公开签名 API、LiteLLM hook、PG 持久发送占用或生产可信资格，不能把本机协议通过报告改名为 G01/G02/G03、X03/E11 或企业预算验收。没有新增 A11 正文采集，生产默认拒绝及原企业授权检查保持。


## 原请求暂扣 PG 存储组件

`GatewayRequestHoldIT` 使用真实 PostgreSQL、全部 V049 迁移、真实证书指纹 principal 和 Ed25519 签名，验证原 owner/逻辑请求 ID、固定 PG 期限、并发单次确认和占用、同内容不同逻辑请求、原 ID 换内容拒绝、换 Key 不重开、UNKNOWN/重启/丢回应、晚期提交失败及原元数据。`GatewayRequestHoldMigrationIT` 验证 V048→V049 升级/重复和晚期函数冲突的完整 DDL 回滚，原 PREPARED 激活保护保留。

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=DesktopCredentialProofTest,ExecutionAdmissionPolicyTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=GatewayRequestHoldIT,GatewayRequestHoldMigrationIT,GatewayBindingLeaseIT,TaskExecutionLimitIT verify
```

该组件未注册 Spring bean/HTTP；测试 Authority、逻辑请求分配、业务资格和真实 turn 激活均为显式内部夹具。证书 principal 校验不等于实际网关 mTLS HTTP 链验收，测试不启动真实 LiteLLM/付费推理。默认缺少 Authority 时拒绝观察/确认/发送。尚未实现 Main 公共签名 API、生产当前权限/激活 Authority、可信 ID 关联和 OS/进程来源、LiteLLM hook/实际上游至多一次，不能关闭相应发布门禁。报告及最终精确计数见 [PG 暂扣报告](results/litellm-native-request-hold-store-20261016.json)。


### 2026-10-16：原生暂扣纳入任务累计限额（开发验证）

V050 将原生暂扣与旧调用合并计入同一份任务冻结策略，Java 快照和 PG 写入使用统一计数来源。HELD/CONFIRMED 在原截止时间内占名额；未发送超时、取消或拒绝释放名额，原 ID 仍不可重开。SEND_CLAIMED/UNKNOWN/UPSTREAM_FINISHED 始终计入累计调用及未决失败空间；传输完成和后来旧调用成功均不能抹去原生未决结果。没有权威原生结果来源时保持保守计数，不将其标为业务成功。

原生发送要求原 generation 已 RUNNING，且原任务、指针、时钟、冻结限额和期限仍有效；提交前再次检查，晚期任务关闭、时间超限或暂扣到期会整笔回滚。PREPARED 只能暂扣，V036 真实 turn 激活保护保留。新原生暂扣缺少原冻结限额即拒绝，历史记录不补造零计数；本轮不新增金额账本、正文链或资格发行源。

当前源码通过 8 项单元、61 项真实 PG 集成，共 69 项不同测试，其中 15 项新增；覆盖最后名额并发、单 SQL 多行、原生/旧调用交叉、UNKNOWN、期限及晚期回滚、V049→V050 升级重复与 DDL 回滚。生产 Authority、真实 turn 激活、Main 签名 API、可信逻辑请求/OS 来源和 LiteLLM hook 尚未接通，正式企业授权/CNY/预算验收及完整 Goal 继续开放。付费推理仍 0 / CNY0.00，原累计上限 CNY1.00 不重置；未新增暂存/提交/部署。证据见 [原生累计限额报告](results/litellm-native-request-hold-limits-20261016.json)。

定向复验：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=TaskExecutionLimitServiceTest,DesktopCredentialProofTest,ExecutionAdmissionPolicyTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=GatewayRequestHoldIT,GatewayNativeHoldLimitMigrationIT,GatewayRequestHoldMigrationIT,GatewayBindingLeaseIT,TaskExecutionLimitIT verify
```

从 `management/backend/` 执行，使用 Java 21 和可访问的 Docker。测试正向运行端/业务/激活 Authority 仍是明确的内部夹具，原生和旧调用交叉测试也只验证非金额限额相互约束，不重新开放旧 Java 计费或 A11。


### 2026-10-16：签名确认与真实 turn 激活事务（开发验证）

V051 新增不可变激活回执，保留原 PREPARED 回执、Key 领取、租约和任务计时原事实。暂扣服务验签后，在同一短事务中写入 CONFIRMED、绑定原生 turn，并将原 generation / binding / task 转为 RUNNING / ACTIVE / RUNNING，任务版本仅递增一次；提交前来源失效则全部回滚。后续工具续接只复用同一 turn 的激活关系，每个逻辑请求仍独立签名、受累计限额约束并只能领取一次发送许可；不同 turn、终止后重开和改写激活记录均拒绝。

NativeTurnActivationService 是内部激活 owner，未注册请求 Authority 或 HTTP 入口。它每次确认/发送及提交前核对当前会话、证明公钥、独立运行端资格、原生 Key、完整组织归属、模型授权和原价格版本；ModelGrantPolicy 增加原生价格快照及原生凭据原始关联的读取，旧资格门禁保留。独立资格发行源、受信 process generation / logical request ID、Main 签名 API / 真实 turn 入口与 LiteLLM hook 仍未接通，生产默认拒绝；不将正文 metadata、线程 ID 或签名持有本身视为完整授权。

本轮 135 项不同测试通过，含 16 项新增真实 PG 测试；覆盖首次激活、并发、错签、撤权、提交前撤回、续接、不可变性和 V050→V051 重复迁移及晚期 DDL 回滚。激活正向运行端资格、价格和 Native API 是明确内部夹具；另有原生 Key / Redis 兼容回归使用仓库既有镜像（实测 core 1.104.2 / enterprise 0.1.71），未执行推理，两者均不代表目标 1.106.0 / 0.1.76 的正式企业授权、CNY 或预算验收。企业授权校验保持原样，付费推理 0 / CNY0.00，原累计上限 CNY1.00 未重置。完整 Goal 继续开放，未暂存、提交或部署。证据见 [真实 turn 激活报告](results/litellm-native-turn-activation-20261016.json)。

定向验证从 `management/backend/` 执行，使用 Java 21 和可访问的 Docker：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=TaskExecutionLimitServiceTest,DesktopCredentialProofTest,ExecutionAdmissionPolicyTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeTurnActivationIT,NativeTurnActivationMigrationIT,GatewayRequestHoldIT,GatewayNativeHoldLimitMigrationIT,GatewayRequestHoldMigrationIT,GatewayBindingLeaseIT,TaskExecutionLimitIT,ModelGrantIT,DesktopGenerationPreparationIT,GatewayNativeCredentialIT verify
```


### 2026-10-16 Main 原暂扣请求签名控制落地

已接入原 hold 的 Desktop GET/签名 confirm：Main 私钥核对冻结完整归属和真实 turn；回包丢失后只查原结果，当前合法登录可查本人历史元数据，不能继承旧会话确认权。提交复核当前 Desktop 会话/实例及永久任务归属；确认不携带发送权，实际网关仍须通过 mTLS 与一次发送 CAS。未向 Renderer/preload 暴露控制接口，原 10 秒期限及 UNKNOWN 语义保留。

最终后端 69 项、桌面全量 2,925 项通过，3 项既有跳过；新增 19 个测试方法，typecheck/lint 和发布/原生合约检查通过。早期隔离环境缺失、socket 限制、并发渲染超时及提交来源失效均另行保留，不计通过证据。

生产 Authority、独立运行端/逻辑请求来源、可信真实 turn 调用方、bootstrap/采用链和 LiteLLM 认证 hook 仍待接通；默认缺源拒绝放行。本轮不代表固定企业版本/CNY 正式验收或 T08–T13 全部完成；授权校验、app-server 和暂存区保留，付费推理 0 次，A11 继续延后。详见 [本轮验证记录](results/litellm-native-request-hold-control-20261016.json)。

### 2026-10-16 首次已知 Key 认证失败、无 hold 的持久拒绝

`GatewayRequestHoldControllerTest` 验证凭据级拒绝路由的严格有界 schema、认证入口和脱敏；`NativeTurnActivationIT` 使用实际 PG 及物理 mTLS 验证无 Authority/无 hold 时原网关拒绝、未知/跨网关拒绝、已撤销 Key 仍可拒绝、重复回执、并发占用及晚期事务回滚。`NativeExecutionCredentialIT` 使用实际 PG/加密 Redis 验证同 generation 新意图/签发/领取阻断和原 Key 精确清理；`GatewayServiceHttpIT` 核对真实 Web、部署与网关连接器隔离。

V054 只追加拒绝记录和发送/交付保护，不提供认证成功、turn 归属或独立运行资格；原生 API、价格和资格仍是明确夹具。独立 PG 另验证 V053→V054、重复迁移及晚期 DDL 完整回滚。生产 LiteLLM hook、真实员工全链及正式企业授权不在本轮通过范围。命令、结果、原始日志和逐资源清理证据见[阶段报告](results/litellm-native-credential-authentication-failure-20261016.json)；付费推理 0 / CNY0.00，原 CNY1.00 上限保持。


### 2026-10-16：固定 LiteLLM 原生认证异常 hook（开发组件）

新增项目自有 ASGI 包与可选派生镜像入口：保留原生启动/认证/预算/企业授权检查，在原生配置加载后注册首位回调。只从实际单个 Bearer Authorization 值计算摘要；正文、metadata 或原生归一化 `api_key` 不能替代实际 Key。实际请求内的认证异常先关闭后续发送，再通过物理 mTLS、CA/主机名及原服务证书固定提交凭据级拒绝；只发送 schemaVersion 和摘要，原 task/generation 由 Java 保留映射决定。同一请求并发失败回调共用原控制请求；HTTP 400 `NATIVE_AUTHENTICATION_TERMINATED` 终止原生 401 刷新重放，SSE 终止事件后不转发后续数据。

固定目标 core 1.106.0 / enterprise 0.1.76 中的原生启动、HTTP 认证、回调及 Router 本地合成 401 已验证；配置重试和 fallback 后仅发送一次本地 Provider 请求。mTLS 回执和正向 admission 仍为明确测试夹具，不能视为真实 Java/PG 或生产运行资格。控制端不可用时中断本次调用，但不伪造持久拒绝；跨 worker/generation 的不确定结果仍须与生产 admission 联验。

本组件的生产 admission 默认拒绝。独立运行端来源、正常首请求确认/发送、已知 Key 的实际签发/过期/撤销、全部流式时序、其他模型入口限制及 Main/native 完整链尚未接通；正式企业授权、CNY 定价/预算验收仍开放。没有部署、暂存或提交，没有改 Codex core/app-server、固定参考源码或授权检查；付费推理仍为 0 / CNY0.00，原累计上限 CNY1.00 不重置。使用及边界见[组件说明](https://github.com/Linnanli/dasWork/blob/6ca8550506a031ee51ead3277f653894ab901409/management/litellm-runtime/native-policy-v1/README.md)，命令、失败记录与最终结果见[阶段报告](results/litellm-native-authentication-hook-20261016.json)。


### 2026-10-16 原生认证终止至 Java/PG 联合验证

固定 core 1.106.0 / enterprise 0.1.76 镜像中的实际原生 Key，已覆盖删除、过期、封禁后的 Responses 认证失败，并通过项目 Python 回调、物理 mTLS、Java 入口和实际 PostgreSQL 取得原任务/generation 的不可变拒绝回执。数据库拒绝写入回滚时，调用仍中断且没有持久回执；移除注入故障后的显式新请求才写入成功。调用者直接提交已知 Key 摘要无法选中原任务。实际镜像清单及五个策略模块摘要逐例核验。

业务、运行端、价格准备和 Java 侧 Key 映射仍为明确内部夹具；原生 Key 由实际原生管理 API 创建。该结果不代表 Java 真实 Key 签发/交付、独立运行端资格、正常首请求确认/发送、Main/native 完整链或正式企业 CNY 预算验收。生产正常推理继续默认拒绝。Codex core/app-server、参考源码与企业授权检查未改；付费推理累计仍为 0 / CNY0.00，原上限 CNY1.00 不重置。命令、回归结果、失败记录与清理结果见[联合验证报告](results/litellm-native-authentication-mtls-20261016.json)。

## 当前可信 Main 业务准入（2026-10-21 清理后）

当前仅支持 `TRUSTED_MAIN_V1`；独立运行时接口、Gate、模式分支和正向夹具已删除。旧配置键仅用于拒绝过时值启动，不是可选模式。原 preparation 冻结当前业务范围与有效期，独立证明字段为空，`runtimeQualified=false`。数据库基线未改；旧独立记录不能被当前代码转换或复用。范围见[本期合同](../../docs/specs/litellm-native-current-scope.md)。

针对性检查是 `ExecutionAdmissionPolicyTest`、`DesktopGenerationPreparationIT`、`NativeTurnActivationIT` 与 `EnterpriseContractIT`。公开合同测试使用当前业务模式，缺少合法模型选择时持久拒绝为 `MODEL_RESELECT_REQUIRED`，继续验证防重放、原结果查回、撤权及回滚。真实 PG 的限额/签名/来源/一次发送断言保留；原生主体、价格、外部 Key 发行和模型资格仍是明确夹具，不声明生产全链通过。

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  '-Dit.test=DesktopGenerationPreparationIT,NativeTurnActivationIT,EnterpriseContractIT' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

该命令在 `management/backend` 执行，运行单元及选定容器集成测试；opt-in 的实际 Electron/原生镜像场景默认跳过，不计通过。V054→V055 与独立模式的旧验证见[原日期报告](results/litellm-trusted-main-admission-20261016.json)，不是当前执行入口。AGT、A11 和独立设备/进程证明不补测、不据历史报告宣称完成。

## 员工界面至真实 Codex 的隔离 TLS 联调

先在 `desktop-app` 目录完成 `npm run build`，再运行：

```bash
DASWORK_NATIVE_CHAT_REPORT=/absolute/path/to/native-chat-report.json \
  node scripts/verify-enterprise-native-chat.mjs
```

需要 OpenSSL、真实 Electron/safeStorage 及项目锁定的 Codex 平台包。验证器从仓库依赖定位原生二进制，由生产 Main 继续执行版本门禁；不依赖全局 Codex 或 Codex 缓存路径。每个场景使用独立临时目录、随机本机端口与短期 CA，真实原生子进程只信任该测试 CA，不关闭 TLS 校验。结束后回收自身 Electron/native、HTTP/TLS 服务及临时材料；可用 `DASWORK_NATIVE_CHAT_FAILURE_SCREENSHOT` 指定失败截图位置。

四个场景覆盖正常调用、确认回执丢失、turn 不匹配、终止型认证失败。前两项通过生产员工 UI/preload/Main/CatalogService/TaskService/ExecutionIdentity/owner/journal/NativeThreadHost/取密 helper 和真实 app server，核对原提问、Key 实际采用、真实 turn 签名、确认前零上游、向独立本地模拟 Provider 至多一次发送及窗口重载不重发；后两项核对中断且零确认/发送。Main 控制组件不被替换或 spy，持久 owner 采用实际 Electron safeStorage。测试账户/会话核验、Java 服务端准备与凭据/租约、价格和网关 hold 权威为显式夹具，终止认证响应也是夹具；不连接实际 LiteLLM/Java/PG，不证明生产拒绝持久化或正式企业 CNY 预算。原生只读模型探测返回 404，不改变 Main 目录选择。

首期业务准入与独立证明延期保持：`runtimeQualified=false`、`processGeneration=null`；不改 Codex core/app-server 或授权校验。结果见[联调报告](results/litellm-native-chat-integration-20261017.json)，原 CNY1.00 累计上限保持，本测试付费调用为 0。


## 真实网关正常准入与 Java/mTLS/PG 联验

在 `management/backend` 目录运行，镜像须事先构建且与六个当前策略模块摘要一致：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=ExecutionAdmissionPolicyTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Ddaswork.native.normal-calls=true \
  -Ddaswork.native.normal-image=daswork/litellm-native-runtime@sha256:c6e287d728a74543ca635eff63fe5cdaea89890ec43a72dd02cc6b7b1cfddb7c \
  -Ddaswork.native.authentication-hook=true \
  -Ddaswork.native.authentication-image=daswork/litellm-native-runtime@sha256:c6e287d728a74543ca635eff63fe5cdaea89890ec43a72dd02cc6b7b1cfddb7c \
  -Dit.test=NativeTurnActivationIT -Dfailsafe.failIfNoSpecifiedTests=false verify
```

`businessActualNativeHoldConfirmAndSendOverMtls` 的六项检查只有显式设置 `daswork.native.normal-calls=true` 才执行；默认跳过不能算作通过。覆盖普通成功、流式成功、发送许可已提交但回执丢失、确认前撤权、Provider 401 和任务累计时长到期取消。实际固定原生认证/路由、生产 Java 业务 Authority、mTLS/PG、签名和一次发送占用均参与；Provider 为独立本地 HTTP 服务，只读模型探测明确 404，不提供目录来源。网关 GET 在确认事务尚未提交时返回原已提交快照，不获取确认的全局/行排他锁；仍检查当前身份和原网关归属，不能据此发送。CONFIRM/SEND 的原锁与当前权限重验保持。控制入口先用缺失编号的只读请求检查就绪，不产生 hold 或放宽两秒生产控制期限；网络夹具独立运行，避免原生同步模型探测阻塞自身响应。 业务数据库夹具使用 Hikari 连接池并在每项检查后关闭，与应用的数据源生命周期一致。暂扣事务使用 `SET LOCAL join_collapse_limit=1` 限制按唯一编号查询的连接规划开销；专门的真实 PG 回归核验同一池连接在提交和回滚后均恢复原设置。权限条件及原控制、hold 期限保持。

原生 Key 由实际 `/key/generate` 创建；Java 侧准备身份、主体/价格、签发/已领取元数据仍为明确内部夹具。测试进程签名预置 turn，未接真实 Main/Codex；原生入站使用实际 ASGI 路由，控制端与 Provider 为实际网络。原生 Key 为独立测试 Key，未验收真实业务受限 Key 的签发/交付及原生属性绑定。该结果不代替桌面至 Java/LiteLLM 的同次全链、真实业务 Key 签发/领取、生产 TLS 分发或正式企业 CNY 预算验收。UPSTREAM_FINISHED 仅为传输结果，UNKNOWN 不释放原发送占用。详细结果和失败修复记录见[联验报告](results/litellm-native-positive-mtls-20261017.json)。付费推理累计 0 / CNY0.00，原 CNY1.00 上限保留。


### 实际员工桌面、Java 签名服务与原生 Key 拒绝联验（2026-10-17）

真实员工 React/Lexical、preload/Main、ExecutionIdentity、TaskService、加密 owner、NativeThreadHost 和锁定 Codex 进程现与生产 Java HTTP 控制器及实际 PostgreSQL 串联。Main 用真实私钥登记实例、创建任务、绑定真实原生 thread、签名准备并发起一次 ISSUE；Java 使用生产签发协调器，经证书校验的 TLS 请求固定 core 1.106.0 / enterprise 0.1.76 的真实 `/key/generate`。账户登录传输、主体/组织和模型/CNY 价格观测仍是明确夹具；没有用夹具替代 Main 控制组件、Java 签名/事务/凭据服务或原生管理 API。

受限执行 Key 的真实请求保留员工、直属 Team、Organization、完整祖先 Tags、模型、路由和原绑定 metadata。当前无企业授权，原生在 Tags 授权检查处拒绝。Java 保留原 `ISSUE_UNKNOWN / cleanup=PENDING` 和原签发占用，Main 不进行 CLAIM 或创建 turn，网关不产生 hold/激活，模型推理请求数为零。员工显式核对原调用及窗口刷新后仍保留同一任务、thread、准备和凭据操作；Java 签发 POST 与原生 Key 生成请求均只有一次。未知结果不自动重发、不释放旧执行占用，也不把拒绝显示为成功或零费用。

这是无授权时的真实签发拒绝链，**尚未完成受限业务 Key 的成功签发/交付、实际 Main 至 Java/LiteLLM 的正常推理全链或企业预算验收**。原生 User/Team 只经真实 API 建立基础测试记录，没有伪造 Organization、Tag、预算或企业资格，也没有为该调用另发无限制测试 Key。前一阶段的独立 Key/预置身份正向联验仍按其原夹具范围解读，不能与本次拒绝链拼接为同一次正向验收。

首期继续采用用户确认的 `TRUSTED_MAIN_V1`，按现有会话、任务归属、组织/模型权限、凭据/租约、限额及原生预算控制调用；独立设备/进程证明及客户端系统服务后补，`runtimeQualified=false`、`processGeneration=null`。签名核验只证明当前 Main 业务实例持有登记私钥，不证明独立进程来源。认证异常中断，不修改 Codex core/app-server/rollout-trace、参考源码或企业授权检查。任务终态/停止、工作区/审批、跨代次续聊及正式授权/CNY 预算仍开放；A11 延期，AT-PIPE/AT-BUNDLE 发布门禁保持，付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置。结果与具体夹具边界见[本次联验记录](results/litellm-native-desktop-java-20261017.json)。


从 `desktop-app` 完成 `npm run build` 后，在 `management/backend` 执行下列显式联验。需要 Java 21、Node、Docker、OpenSSL、真实 Electron/safeStorage、已安装的项目 Codex 平台包，以及预先构建且六个策略模块摘要匹配的固定镜像。测试自动启动独立 PG/Redis/原生 TLS 服务、短期测试 CA 和随机回环 Java 端口，账户 token 为本次隔离夹具；不使用共享数据库、私有交接文件或关闭 TLS 校验。

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NoUnitTestsForNativeDesktopJava -Dsurefire.failIfNoSpecifiedTests=false \
  -Ddaswork.native.desktop-java=true \
  -Ddaswork.native.desktop-java.node=node \
  -Ddaswork.native.desktop-java.image=daswork/litellm-native-runtime@sha256:c6e287d728a74543ca635eff63fe5cdaea89890ec43a72dd02cc6b7b1cfddb7c \
  -Dit.test=NativeTurnActivationIT#businessActualEmployeeSignsJavaPreparationAndRetainsNativeKeyRefusal \
  -Dfailsafe.failIfNoSpecifiedTests=false verify
```

默认未开启此用例时的跳过不计通过。本用例明确验证无企业授权的拒绝结果；具备授权的目标环境应另执行成功签发/领取与企业预算验收，不应修改该拒绝用例让失败冒充通过。独立 Node 验证器 `scripts/verify-enterprise-native-java.mjs` 由 Java 夹具自动调用；含临时账号 token 的输入文件仅在所属测试目录内按 0600 创建，结束后删除。持久报告只保留路由计数、业务元数据、摘要和脱敏的 Key 约束，不记录 token、私钥、Key 材料或请求/响应正文。验证结束后关闭所属 Electron/native、Jetty、PG/Redis 与短期 TLS 材料。

### Main 停止与真实原生终态签名上报（2026-10-17）

本节更新前节“Main 尚未自动调用生命周期合同”的实现状态。生产 TaskService 现在将员工停止与实际原生终态接入 `DESKTOP_GENERATION_LIFECYCLE_V1`；Main 私有 owner 文件先原子保存完整意图、原准备/任务/代次/thread/turn、会话及实例，再获取挑战与签名。同一代次同一动作只能保留一个原操作，所有控制编号共享本地唯一命名空间。原回执不可替换；较早的准备/清理快照不能擦除并发保存的生命周期记录。

员工停止在原停止意图保存后立即撤销本地确认和凭据使用能力，不等待远程上报或原生进程退出。已知准备且当前登记业务实例可用时立即尝试 STOP；签名、网络或来源不可用时保留未确认，不能宣称服务器封禁成功。停止时仍在返回的原准备回执也会保留，原工作流结束后对它封禁，不能继续 ISSUE/CLAIM 或启动新 turn。上报失败不阻止原清理操作；重复停止、窗口刷新或登录恢复均不重新签名，也不换号补执行。

只有生产原生执行路径已经保存实际 `COMPLETED/FAILED/INTERRUPTED` 及实际 turn ID，原会话/实例仍有效时才创建 `NATIVE_TERMINAL`；本地中断、进程丢失或缺少结果仍为 UNKNOWN，不补造终态。当前合法永久所有者可以 GET 已保存的原操作，核对未收到的回执；丢失签名 POST 响应后也只 GET 原操作，没有自动重签或正文重发。所有生命周期 API 与持久元数据均属于 Main，不新增 Renderer 原始控制/签名入口或私钥出口。

首期继续按用户确认的 `TRUSTED_MAIN_V1` 和现有账号、会话、永久任务归属、组织/模型权限、凭据/租约、限额及原生预算控制调用。独立设备/进程证明与客户端系统服务延期，`runtimeQualified=false`、`processGeneration=null`；Main 签名不能视为独立进程证明。回执的代次封禁和 MAIN_REPORT 结果不能证明任务闭合、Provider 停止或费用结算；相关状态仍为 UNCONFIRMED/UNKNOWN，不释放未决占用或开放新代次。

本轮桌面原生验证使用明确的本地业务权威和 TLS 网关/Provider 夹具，不能等同于生产 Java/PG、LiteLLM 企业授权或受限业务 Key 同次正向全链验收。Java 后端逻辑与 V056 未在本轮改动，先前真实 PG 结果保留各自范围；任务权威闭合、跨代次续聊、工作区/审批、正式企业 CNY/预算及 AT-PIPE/AT-BUNDLE 发布验收仍开放。A11 继续延期；认证异常中断，不修改 Codex core/app-server/rollout-trace、固定 LiteLLM 参考或企业授权校验。付费推理累计 0 / CNY0.00，原 CNY1.00 上限不重置，无部署、暂存或提交。

命令、具体验证结果、失败修复与证据边界见[Main 生命周期接线报告](results/litellm-native-main-lifecycle-20261017.json)。

桌面候选代码验证使用：

```bash
npm --prefix desktop-app run lint
npm --prefix desktop-app run typecheck
npm --prefix desktop-app test
npm --prefix desktop-app run build
node desktop-app/scripts/verify-enterprise-native-chat.mjs
```

最后一项要求本机允许启动 Electron、锁定 app-server 与本地 HTTP/TLS socket，并提供真实 OS safeStorage。验证器故意丢弃已提交的生命周期 POST 响应，检查 Main 仅 GET 同一操作、原生终态与原 turn 一致、重载不重签；该权威服务是显式夹具。定向单元覆盖停止/终态并发、晚到准备回执、原子持久化、错误挑战/回执、存储失败及注销。请保留失败记录，不能通过降低生产校验来适配受限运行环境。

本轮完整单元检查使用 `npm --prefix desktop-app run test:unit -- --maxWorkers=2`，随后分别完整运行 `test:release-contract`、`test:reference-analysis`、`test:codex-verifiers`；只限制测试并发，不修改生产/测试超时，不筛除用例。最初沙箱运行记录 socket/进程权限失败；允许本机能力后的默认并行运行出现两项既有超时并中断退出，均保留日志。最终以完整低并发结果和单独真实原生联验为准。


### 真实 Main/Java 停止及丢失回执联验（2026-10-17）

生产员工界面在真实受限 Key 签发被固定 LiteLLM 企业 Tags 授权检查拒绝后，请求停止同一原调用。Main 使用真实登记私钥与加密 owner 中的原准备/任务/代次/thread，经过生产 Java 生命周期控制器、签名核验与实际 PostgreSQL 事务保存 STOP 封禁。测试在获取停止挑战前撤回模型授权，确认当前合法永久所有者仍可收紧旧执行权限，并继续原凭据撤销。

本轮测试传输层故意隐藏一次已提交的成功回执；Main 只 GET 同一生命周期操作。员工核对及窗口重载后，原任务、thread、准备、停止、生命周期和清理编号/意图不替换；签名 POST、Key 签发和凭据撤销各一次，没有 CLAIM、新 turn、hold 激活或模型推理。原 ISSUE_UNKNOWN 证据保留，凭据业务撤销为 REVOKED，原生清理仍为 PENDING；原 generation 保持 PREPARED，封禁不能视作任务 CLOSED、Provider 已停或费用结算完成。

首期继续采用 TRUSTED_MAIN_V1，独立设备/进程证明及客户端系统服务延期，runtimeQualified=false、processGeneration=null。账户登录传输、主体/模型价格观测及故障注入为明确夹具；Main、Java 控制器/签名/事务、PG/Redis 和固定 LiteLLM 管理 API/企业授权拒绝为真实组件。本轮不证明成功受限 Key 的交付/采用、真实 Main 成功 turn 终态至 Java 的同次链路、正常推理与企业 CNY 预算验收。任务权威闭合、跨代次续聊、工作区/审批及 AT-PIPE/AT-BUNDLE 发布门禁继续开放；A11 延期，不改 Codex core/app-server/rollout-trace、参考源码或授权检查。付费调用累计 0 / CNY0.00，原 CNY1.00 上限不重置。

具体命令、结果、源码及清理证据见[真实停止联验报告](results/litellm-native-desktop-java-stop-20261017.json)。

```bash
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=DesktopGenerationLifecycleProofTest -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessActualEmployeeSignsJavaPreparationAndRetainsNativeKeyRefusal+businessLifecycle*' \
  -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.desktop-java=true \
  -Ddaswork.native.desktop-java.node=node verify
```

先按前节构建桌面 renderer/preload，确保 Node 22、Java 21、Docker、本机 Electron/safeStorage 和锁定原生包可用。该检查使用固定镜像及独立 PG/Redis，不配置外部付费 Provider；故意丢失回执和撤回模型权限只存在于测试 HTTP filter。生产业务校验、超时与企业授权检查不变。当前仅测试代码及验证文档变更，前轮 3325 项桌面单测与 89 项合同检查保留各自源码范围，本轮不重复计数。


### 2026-10-17：真实 Main 原生终态至 Java/PG 联验

本节更新“Main 实际 turn 终态尚未接到 Java/PG”的验证状态。新增显式启用的集成用例：真实员工 UI/preload/Main、OS safeStorage 与固定 Codex 原生进程，使用当前 PG 桌面会话，经真实 Java HTTP 控制器完成公钥注册、任务创建、模型授权查询和代次准备；原生实际终态由 Main 持久保存意图后签名，Java 核验并事务写入挑战消费、原回执、代次封禁与审计。

完成和确认响应丢失场景各产生一次本地 Provider 响应，认证终止场景产生真实 FAILED、无上游发送；错误 turn 场景保持 UNKNOWN，不生成生命周期签名或回执。代理故意丢弃 Java 已提交的生命周期成功响应，Main 仅 GET 原 operation 查回；员工核对与窗口重载不重复挑战、签名或原生请求。

**这仍是限定范围的终态上报联验。** 登录身份/传输、主体与价格观测、bootstrap、凭据签发/交付、TLS 网关 hold/确认/发送及本地 Provider 是明确夹具。真实 Java 原准备凭据保持 ISSUING，无原生指纹、交付记录或物理签发时间；PG 无 hold/activation/attempt，未补造 native turn 激活绑定。已接受结果只记 MAIN_REPORT：代次封禁已记录，task 仍 READY、generation 仍 PREPARED，任务闭合 UNCONFIRMED、Provider 停止与费用结算 UNKNOWN。不能用此结果替代成功受限业务 Key、Main/Java/LiteLLM 同次正常调用或正式企业 CNY 预算验收。

首期继续 TRUSTED_MAIN_V1：依当前账号、会话、永久任务归属、组织/模型权限、凭据/租约、限额及原生预算控制调用；独立设备/进程证明和客户端系统服务延期，runtimeQualified=false、processGeneration=null。认证异常中断，不改 Codex core/app-server/rollout-trace、固定 LiteLLM 参考或企业授权校验；A11 延期、AT-PIPE/AT-BUNDLE 门禁保持。任务权威闭合、后续代次、工作区/审批及具备有效企业授权的受限 Key/CNY 预算验收继续开放。付费调用累计 0 / CNY0.00，原 CNY1.00 上限不重置。

本轮不修改生产实现或迁移；具体测试、命令、资源回收和来源限制见[真实终态联验报告](results/litellm-native-main-java-terminal-20261017.json)。

## 任务累计时长的在途请求验证

本轮在既有任务计数/跨代次回归上增加稳定 PG 截止、较早权限截止、关闭计时拒绝和跨代次已耗时扣减；固定版本打包策略测试覆盖发头前取消、SSE/普通正文终止、吞取消后的迟到输出、暂扣与执行截止区分和真实 Router 对本地 Provider 的一次发送取消。报告见 [本轮结果](results/litellm-native-active-deadline-20261017.json)。

显式原生联验的 execution-deadline 第六场景使用任务原有冻结 120 秒限额，不缩短生产规则或改写计时表。实际 Java/PG、mTLS、原生 Key/路由/Router 和本地 Provider 共同运行；Provider 不响应，待原 owner 截止取消真实连接，断言 UNKNOWN、原调用占用不释放且不能二次发送。该场景等待上限单独为 145 秒，其他五项保持 45 秒，暂扣确认和两秒控制时限不变。启用方式仍为 daswork.native.normal-calls=true，须按当前源码构建并冻结 daswork.native.normal-image；未启用的跳过不计通过。真实 Main/Codex、受限业务 Key、正式授权、CNY 预算及上游计算/费用终态均不在这个本地夹具的证明范围。

### 本机 Compose 原检查准入（2026-10-22）

在配置观察模式上追加 `-Ddaswork.native.desktop-diagnostic-admission=true`。该模式只预置登录、创建/目录及明确的合成人民币审核输入，不预置检查/检查意图/检查来源/报告。实际 Main 登记签名就绪后，重新采集完整签名 Linux PID/模型配置，再由生产检查服务运行真实前检、事务内来源重核、生成操作/检查 UUID，并保存原业务绑定、V016/V017 和 outbox；精确命令重放不增加检查。测试驱动领取实际生成的操作编号后，再从生产界面启动原检查。

产物另存 `target/native-diagnostic-workbench-admission{,-node,-cleanup}.json`，来源及原回归源码归档见[原检查准入报告](results/litellm-native-diagnostic-original-admission-20261022.json)。定向 ESLint、Node 语法及 1 项 Compose 整链通过；四次真实签名采集、八项桌面诊断、七份原生费用、自动 Key 清理，以及原报告 COST/SERVING_FLEET/FEES 核对通过。首次创建夹具因发送人字段/时间顺序不完整被现有数据库约束拒绝，修正夹具后通过；未放宽约束。两轮 15 个容器、四个项目及私有临时目录已独立确认清理。

CNY 审核仍是显式合成文件，模型响应及创建/目录/登录为本地输入夹具；不代表供应商计费、生产 HTTPS 创建准入、正式信任/许可、完整资格/激活/员工调用或安全退役已验收。

### 本机 Compose 资格、激活及默认模型（2026-10-22）

在原检查准入模式上追加 `-Ddaswork.native.desktop-diagnostic-activation=true`。生产资格服务连接原报告及 COST/SERVING_FLEET/FEES，生产激活预览和命令通过实际定时 worker 生成唯一原子回执；未预置活动指针、未注入资格权威。Java 默认服务验证激活前拒绝、激活后设置、清除以及旧命令重放不覆盖当前清除结果。

产物另存 `target/native-diagnostic-workbench-activation{,-node,-cleanup}.json`。1 项 Compose 整链通过，原检查八项诊断、七份费用及自动清理保持通过；9 个容器、两个项目及私有临时目录独立确认清理。57 份源码、131 份产物摘要见[激活与默认报告](results/litellm-native-diagnostic-activation-default-20261022.json)。本轮只新增测试接线；CNY 审核、创建/目录/登录和模型响应仍为显式合成输入。此结果不代表正式资格、浏览器真实默认写入、员工正向推理、并发切换或安全退役通过；供应商调用及费用增量均为零。

### 本机 Compose 普通员工实际受限调用（2026-10-22）

在上一节全部原检查/配置/入口模式及激活模式上追加 `-Ddaswork.native.desktop-diagnostic-employee=true`。先运行 `npm --prefix desktop-app run build`，驱动启动的是构建产物。测试只用临时员工登录会话；实际生产服务建立员工 User、直属 Team 和三级祖先 Tag 绑定并授予已激活模型。真实员工界面/Main/app-server 经 Java 任务/代次/凭据及物理 mTLS 控制完成一轮 SSE，断言一次领取、一次签名确认、一次上游发送、原生完成上报和 Java 代次闭合；最后用原协调器撤销并查回 Key 清理确认。不会注入资格权威或活动指针。

产物为 `target/native-diagnostic-workbench-employee{,-node,-cleanup,-chat-node}.json`。第六轮整链通过，管理员八项检查和七份费用也通过；前五轮失败保留。修复 Main 将服务端归属期限误与提前收紧的本机计时期限比较的问题，分别保存原服务端上限和本地中止上限，继续校验任务/准备/代次/租约/凭据绑定。测试代理另补齐原凭据响应的安全头。

六轮 56 个容器、12 个项目和私有目录确认清理，97 份源码与 643 份产物摘要见[员工整链报告](results/litellm-native-diagnostic-employee-20261022.json)。Desktop 类型/构建/lint 及三组 Node 合约通过；全量单元首次 3,666 通过、2 失败、3 跳过，失败名称单 worker 复测 3 项通过，仍保留首次失败。第五轮流式请求的暂扣权威不可用 400 尚未定位。登录、创建/目录、CNY 审核及模型响应仍是明确本地夹具；非流式 JSON、员工原生费用、正式预算/许可、长任务及安全退役未验收。供应商调用与费用增量为零，累计 CNY 1.00 上限不重置。

#### 原员工费用读回增量

同一 employee 模式现还会使用原 Key 快照和独立发送占用，从 `/spend/logs/v2` 查询原员工请求，核对指纹、部署、路径、原生时间窗及唯一记录。金额原样读取，币种证据保持 `UNVERIFIED`；没有 Java 计价账本或新的员工查询接口。相关单元命令如下：

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen -pl ruoyi-admin -am -Dtest=NativeV1AdminAdapterTest,NativeModelCheckSpendLogReadServiceTest -Dsurefire.failIfNoSpecifiedTests=false test
```

35 项单元及第八轮 1 项 Compose 整链通过：管理员七次调用/费用、普通员工一次 SSE/原费用、完成闭合及 Key 清理均同轮完成。费用原始值 `0.00003` 为本地合成输入结果，不是供应商 CNY 结算证明。第七轮领取失败的 HTTP 原因未留存且本次未复现，仍未关闭；代理现在只追加脱敏状态/固定错误码。八轮累计 76 个容器、16 个项目及私有目录确认清理；101 份源码、242 份产物摘要见[原员工费用报告](results/litellm-native-employee-spend-20261022.json)。脚本语法/lint/格式通过，本轮未改 Desktop 生产代码或重跑其全量测试。

传输验收范围为网关独立验证非流式 JSON 与 SSE，桌面经原 app-server 验证 SSE 整链。已有正常 SSE 员工结果及 ASGI 错误/中断单元仅覆盖各自范围，网关独立集成边界、正式 CNY/企业许可/预算、长任务和退役仍待验。无新增供应商调用或费用，原累计上限保持不变。


#### 网关独立 JSON/SSE 开发验证

`NativeGatewayTransportIT` 直接验证实际 LiteLLM 网关两种传输；业务确认和本地供应商是显式夹具，不包含 Desktop 员工证明。先按策略目录 Dockerfile 离线构建独立新镜像，并核对下列 ID；旧 tag 保持原值：

```sh
docker build --pull=false --network=none \
  --build-arg NATIVE_RUNTIME=daswork/litellm-native-policy:246c0e12-yaml-config-v1 \
  -t daswork/litellm-native-policy:246c0e12-budget-patch-v1 \
  management/litellm-runtime/native-policy-v1
# 本轮实际 ID：sha256:8d5d95ef09a7eb0f8fa51dbdb6f3f4a075c2c7a7858ef050d2b87cb80ecb311c
cd management/backend
PATH="/usr/local/bin:$PATH" ./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeGatewayTransportIT -Dfailsafe.failIfNoSpecifiedTests=false \
  -Ddaswork.native.gateway-transport=true verify
```

代码固定镜像 ID，并核对实际原生运行清单及八模块摘要；产物单列 `target/native-gateway-transport.json`、`target/native-diagnostic-workbench-gateway-transport-cleanup.json`。11 场景通过，覆盖 JSON/SSE 正常、权威不可用、供应商 401、正数额度低于已用后的原生预算拒绝、SSE 失败/截断/期限。SSE 首段用屏障验证，异常场景各自持有部署，不禁用原生冷却；每个受限 Key 均实际删除并核对缺失。自有入口现正确允许 PATCH `/organization/update`，不会开放错误 POST 或跳过原生鉴权。

26 项入口单元通过；41 项 Python 组合中 1 项原有短期限测试失败且单独复现，根因未定，不能称全组通过。四轮 20 个 Compose 容器、8 个项目资源独立确认清理；原失败、冻结来源及边界见[报告](results/litellm-native-gateway-transport-20261022.json)。正式许可/CNY、各预算层并发/缓存/Redis 和员工完整门禁继续开放。没有新增供应商调用或费用。

工作台默认镜像随后也固定为上述 `budget-patch-v1` 和精确 ID，第九轮完整员工链另行通过，见[复验报告](results/litellm-native-budget-patch-employee-20261022.json)。该轮源码在以下回退开发前已冻结，不能替代后续改动验证。

## L09 候选通道与诊断回归（2026-10-23）

实际固定 helper/本机 socket 验证下一次 GET 返回候选，覆盖旧 RAM 清零、交付取消不误撤缓存、原创建授权上限、原执行者退出/撤权、错归属和重复消费。回执、业务来源及材料为明确夹具，不称已有 app-server 缓存或真实网关采用。TaskService 自动调用及运行中期限/hold 接线待完成；原 turn/任务不续长。见[通道报告](results/litellm-native-main-candidate-channel-20261023.json)与 [T01 2.21](../../docs/specs/litellm-a04-t01-contract-checklist.md#221-main-候选私有通道交付)。

新增 29 项包含在四文件 374 项定向通过中。首轮保留测试辅助函数缺少显式返回类型的 lint 错误，补测试类型后另行冻结，生产 SHA 不变。两轮命令、输出及来源分别在 `/tmp/litellm-a04-main-candidate-channel-attempt-01-20261023` 与 `-attempt-02-20261023`，每轮 1831 份范围内来源；不包含全部依赖及范围外测试资产。

诊断回归冻结于 `/tmp/litellm-a04-diagnostic-wait-{red,green,trace,trace-02,final}-20261023`；green 命名轮仍有 2 项失败，不能读作通过。保留受控慢提交 RED、确认监控异常、双取时错误及全部重复失败。最终 19 项及三轮各 9 项、类型检查和改动文件 lint 通过，见[诊断报告](results/litellm-native-diagnostic-confirmation-wait-20261023.json)。

第一轮完整 3785 通过、1 失败、3 跳过：实际终态后独立期限计时器在结果/日志收尾时仍触发。原 250/300 毫秒的可控回归在旧生产代码上稳定失败，`/tmp/litellm-a04-main-candidate-channel-deadline-red-20261023` 保留 RED；随后修复 NativeExecution 的即时终态清理并冻结第三轮 `-attempt-03-20261023`，7 项期限检查通过。运行中双时钟期限、断言和超时不放宽，最终完整结果见通道报告。

未运行 Java/PG/Redis、真实 Electron/app-server 换 Key 或 LiteLLM/供应商。新增调用 0、费用 CNY0.00，累计 CNY1.00 上限不重置。最终文档/报告清单为 `/tmp/litellm-a04-main-candidate-channel-final-documents-20261023/manifest.json`。

最终完整 Desktop 基线通过：3786 项通过、3 项跳过，316 份测试文件通过、3 份跳过；后续 44/10/35 项 Node 合约全部通过。最终类型检查、完整 lint（0 错误/582 警告）及原生运行时/协议检查通过。完整 Goal、L09/G01/G02 和整链 L23 仍开放。

## 在途期限与候选自然到期回归（2026-10-23）

原 Java 进程实际结束后，4 项单元、50 项 `NativeTurnActivationIT` 通过；2314 份冻结源文件未变。固定 core 1.106.0 / enterprise 0.1.76 的独立策略补丁 118 项通过，已安装精确字节并固定新镜像，8 个生产模块一致；脚本 ESLint 通过。两次失败的原档保留，不能以最终通过覆盖历史失败。

```sh
cd management/backend
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify -Dtest=NativeDiagnosticSuiteOutcomeTest -Dsurefire.failIfNoSpecifiedTests=false '-Dit.test=NativeTurnActivationIT#businessSentExecution*+businessAuthority*+businessCandidate*' -Dfailsafe.failIfNoSpecifiedTests=false
```

桌面联验沿用上文实际 Java 桌面前提和原有诊断/员工/轮换开关；合并网关回归时选择 `-Dit.test=NativeDiagnosticWorkbenchIT,NativeGatewayTransportIT` 并显式开启 `-Ddaswork.native.gateway-transport=true`，以免网关项被跳过。使用开发测试许可和本机合成响应，不请求真实供应商。当前自动采用尚未通过，详见[轮换报告](results/litellm-native-automatic-rotation-workbench-20261023.json)与[开发记录](../../docs/specs/litellm-a04-development-20261023.md)。

## 等待 Main 期间的业务撤权（2026-10-25）

从 `management/backend` 执行：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeModelPermissionProjectionTest -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessPermissionRecalculation*+businessAuthorityRejectsGrantWithdrawalBeforeObservation+businessAuthorityRejectsGrantWithdrawalAfterConfirmation+businessAuthorityRejectsNativeKeyWithdrawalBeforeClaim+businessAuthorityRejectsChangedDepartmentBinding+businessCandidateAdoptionKeepsOldInFlightRequestAndOriginalLostReplyFacts' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

四项新用例组合 HELD/CONFIRMED 与授权撤销/资格失效，通过生产预览/保存及后台计算撤销原 Key；恢复允许集合后原确认、发送及新请求仍被拒绝，原 hold 没有 SEND_CLAIMED 或额外激活。来源拒绝没有 Java 目录调用，不推断 SQL helper 扫描；既有候选采用后旧在途 UNKNOWN/收尾保持可用。

本轮 7 单元、9 集成共 16 项一次全部通过，零跳过/失败；只有测试源码变化，722 份企业生产 class 与上一轮一致，3 个原容器均不存在。最初取证 helper 的相对路径断言已在编译阶段修正，同一 Maven 进程继续。原 XML、摘要及边界见[报告](results/litellm-native-permission-pending-hold-20261025.json)。原生 Key/正向运行时/资格含明确夹具，未运行实际原生 HTTP/Main、供应商或共享 Compose，不关闭真实等待中撤权、缓存/全范围或新 PF03/PF04。

## 原生认证后等待请求撤权（2026-10-25）

复用已按当前源码构建并核对实际 ID 的策略镜像，从 `management/backend` 执行：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeModelPermissionProjectionTest -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessActualNativeWaitingPermissionRecalculationRefusesRevokedKeyOverMtls+businessActualNativeHoldConfirmAndSendOverMtls+businessPermissionRecalculationRevokesWaitingRequestAndRestoreCannotReviveItsKey' \
  -Dfailsafe.failIfNoSpecifiedTests=false \
  -Ddaswork.native.permission-wait=true -Ddaswork.native.normal-calls=true \
  -Ddaswork.native.normal-image=daswork/litellm-native-policy:246c0e12-permission-recovery-20261025 \
  -Ddaswork.native.normal-image-id=sha256:8ddb622049bb651c866e1ddb1ef4ba85ea10f44e84dae40201e42d242d981b03
```

四项新用例在实际原生认证和 ASGI/策略等待后连接生产权限保存、计算与原 Key 撤权，覆盖 HELD/CONFIRMED 和授权/资格变化；恢复允许集合后释放原请求，再以同 Key 发起新请求，两者均被拒绝，上游发送数为零。测试 barrier 只延迟真实回执交付，不替换响应或放宽原 hold/控制期限。新场景的实际原生 Key 限定所选单模型，原删除保持 PENDING，不能将此拒绝记成完整原生缓存失效。

该轮 7 单元、14 集成共 **21 项一次全部通过**，包含原 JSON/SSE、丢回执、撤权、Provider 401 及原 120 秒任务到期取消六场景和四项 Java 组件回归。468 份输入稳定、722 份生产 class/JAR 匹配且与上一轮一致，20 份探针结果/诊断及 XML 已保存，14 个原容器均不存在。全部四次 Provider 发送到本地夹具，供应商调用和新增费用为零；未重建镜像或改共享 Compose。详见[报告](results/litellm-native-permission-authenticated-wait-20261025.json)。

原生入站使用实际 ASGI transport，Java 控制端与 Provider 使用实际网络；外部原生 TCP/TLS、真实 Main/Codex、当前业务 Key 签发/交付、完整服务实例及缓存生效均未因此验收。正向业务/价格/运行时、资格来源含明确夹具。旧 D01 和独立领取仍保留，PF03/PF04 新事务及正式企业预算仍待完成。

### 实际 Compose 权限观察与员工 SSE（2026-10-25）

Workbench 普通员工路径连接真实生产权限计算/同步/认证观察门禁，不再注入正向生效 double。固定镜像为 `daswork/litellm-native-policy:246c0e12-permission-auth-object-20261025`，实际 ID 为 `sha256:5161c05bbe7d179ddf56dc523e0e7b255293361919523640e62466ef1e88b334`。先运行 `npm --prefix desktop-app run build`，在 `management/backend` 使用已有摘要固定 Linux CLI 执行：

```bash
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeModelPermissionProjectionTest -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeDiagnosticWorkbenchIT -Dfailsafe.failIfNoSpecifiedTests=false \
  -Ddaswork.native.desktop-diagnostic=true \
  -Ddaswork.native.desktop-diagnostic-litellm=true \
  -Ddaswork.native.desktop-diagnostic-worker=true \
  -Ddaswork.native.desktop-diagnostic-compose=true \
  -Ddaswork.native.desktop-diagnostic-subjects=true \
  -Ddaswork.native.desktop-diagnostic-configuration=true \
  -Ddaswork.native.desktop-diagnostic-admission=true \
  -Ddaswork.native.desktop-diagnostic-activation=true \
  -Ddaswork.native.desktop-diagnostic-employee=true \
  -Ddaswork.native.desktop-diagnostic-linux-cli-path="$LITELLM_COLLECTOR_DOCKER_CLI" \
  -Ddaswork.native.desktop-diagnostic-linux-cli-sha256=6c066cf4c3fe6d7475fef6d708d5daa83bfa16eeed77c901ef6de1046684f741 \
  -Ddaswork.native.desktop-java.node="$LITELLM_NODE"
```

`LITELLM_COLLECTOR_DOCKER_CLI` 指向按既有流程提取并核对摘要的 Linux CLI，`LITELLM_NODE` 指向本机受支持 Node。该命令不能替代正式企业许可/CNY 或全部 PF 验收。

第三轮 7 项单元和 1 项联验全部通过：同步前门禁拒绝，三个部门原 ACK/读回与 15 次认证观察匹配，员工实际 Main/app-server SSE 完成一轮且上游只发送一次，代次 CLOSED、原 Key 删除确认。七次诊断加一次员工调用均为本地 Provider；员工原生金额 0.00003 保持 UNVERIFIED。来源刷新成功一次耗时 21,219 毫秒，停止时取消另一次采集，取消记录单独保存。

三轮不同用例最终 72 项通过，非一次整套通过。R1 在编译进行中改测试导致实际 class 未含最终 worker 接线，R2 重编后发现测试 Runtime 仍使用不能读取认证对象的旧探针构造；生产配置本已注入三参数。只修测试接线后通过，原两次失败和编译字节证据保留。每轮 2,318 份输入在验证期间稳定，729 份生产 class 与前轮/Boot JAR 一致；Desktop 构建含类型检查通过。所有所属 Compose 资源均回收，原有 28 个容器完整，没有供应商调用。

实际目标为单 uvicorn worker 与 Prisma；采集使用临时开发信任和直接 Java 接纳，登录、模型创建/CNY 审核、许可及 Provider 是明确夹具。员工额外限制、撤权/候选/重启整链和刷新容量仍开放，PF03/PF04 及旧 D01/发送领取未切换。逐轮 XML、源码/产物、原失败和资源审计见[报告](results/litellm-native-permission-compose-20261025.json)及[第十四轮开发记录](../../docs/specs/litellm-a04-development-20261025.md#第十四轮实际-compose-权限生效与员工-keysse)。

## V2 最小请求登记与 Main 签名证明

从 `management/backend` 执行最终定向选择：

```sh
./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=GatewayRequestHoldControllerTest,DesktopRequestHoldControllerTest,DesktopRequestHoldDiscoveryControllerTest,TaskExecutionLimitServiceTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessRegistration*,NativeBaselineIT' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

实际 PG/Redis、Ed25519、当前 Desktop 会话及执行实例证明参与；原生 Key API、资格及登录传输为明确夹具。八项新场景核对零计次/激活/采用、并发/原结果、V1 签名隔离、逐字段篡改、到期、租约屏障和 SQL 历史保护。完整 34 项迁移基线包含 V039 原子回滚及实际 CHECK 的路由字符/长度边界；最终连同 22 项单元共 64 项全部通过，零跳过。

首轮扩大选择 139 项中 130 项通过、8 项因 PG 路由正则重复边界报错、1 项显式 opt-in 跳过；修正 V039 CHECK 并补测试后仅重跑上述选择，不能声明一次 139 项全部通过。两轮各 2,739 份输入运行内不变、735 份企业 class/JAR 匹配、原 38 份迁移不变；12 个所属容器均清理，原有 28 个完整，没有供应商调用或共享部署升级。原失败、逐项 XML、命令及受测身份见[报告](results/litellm-native-request-registration-20261025.json)。

本组件尚无新 HTTP/Spring bean 或 Main/hook 切换；最终事务、真实候选链、UNKNOWN、新 JSON/SSE 和实际桌面链仍开放，没有逐请求 SQL 或时延改善结论。旧登记/确认/发送领取继续执行原合同，PF03/PF04 不因此关闭。

## V2 最终原子业务准入

从 `management/backend` 执行第三轮实际选择：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify -Dtest=GatewayRequestHoldControllerTest,DesktopRequestHoldControllerTest,DesktopRequestHoldDiscoveryControllerTest,TaskExecutionLimitServiceTest -Dsurefire.failIfNoSpecifiedTests=false '-Dit.test=NativeTurnActivationIT#businessAtomicAdmission*+businessRegistration*+businessCandidateAdoption*+businessGoalRechecks*+businessGoalSent*+businessGoalCandidate*+businessGoalDoesNot*+businessGoalShares*,GatewayRequestHoldIT,NativeBaselineIT' -Dfailsafe.failIfNoSpecifiedTests=false
```

最终一次 144 项全部通过，零失败、错误或跳过：22 单元、35 迁移基线、45 旧暂扣及 42 登记/原子准入/候选/Goal 集成。实际 PG/Redis、Ed25519、会话与实例证明参与；原生 API、模型资格及登录传输为明确夹具。覆盖并发原 ID、最后一次额度、当前来源/提交前资格失效回滚、候选采用/撤旧与失败保留旧 Key、Goal 多 turn、UNKNOWN/重建不重发退次、SQL 历史及 V040 原子升级。

首轮测试包名错误导致编译失败，零测试；第二轮 144 项中 137 通过、6 项首次激活旧提交约束报错、1 项性能探针条件跳过。第三轮修 V040 受控分支，补 V1 无 V2 证明不能合并确认/发送的反向用例，并明确五项正常 Goal 场景；两次选择存在差别，原失败不覆盖。2,741 份输入各轮运行内不变，737 份企业 class/JAR 匹配，39 份旧迁移不变；两轮 14 个所属容器清理，原有 28 个完整。数据库说明在归档后另改。

新 HTTP/Spring bean、Main/hook、轻量执行期限及实际 JSON/SSE/桌面新链尚未接通，没有逐请求 SQL/延迟改善结论；PF03/PF04 与完整计划保持开放。没有供应商调用、共享部署升级或前端/Desktop/Python 变更。原命令、逐项 XML、受测身份、两次失败及清理见[报告](results/litellm-native-request-admission-20261025.json)与[ADR](../../docs/adr/2026-10-25-litellm-request-atomic-admission-v2.md)。

## V2 HTTP、原结果与取消

从 `management/backend` 执行首轮完整相关选择：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify -Dtest=NativeRequestRegistrationControllerTest,GatewayRequestHoldControllerTest,DesktopRequestHoldControllerTest,DesktopRequestHoldDiscoveryControllerTest,TaskExecutionLimitServiceTest -Dsurefire.failIfNoSpecifiedTests=false '-Dit.test=NativeTurnActivationIT#businessAtomicAdmission*+businessRegistration*+businessDiscovery*+businessCandidateAdoption*+businessGoalRechecks*+businessGoalSent*+businessGoalCandidate*+businessGoalDoesNot*+businessGoalShares*+actualMtlsHttp*,GatewayRequestHoldIT' -Dfailsafe.failIfNoSpecifiedTests=false
```

首轮 133 项中 132 项通过；唯一失败为旧 `:claim` POST 的预期 404，Spring 实际返回 405。保存原日志/XML 后只修该断言，再执行：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify -Dtest=NativeRequestRegistrationControllerTest -Dsurefire.failIfNoSpecifiedTests=false '-Dit.test=NativeTurnActivationIT#businessRegistrationHttpFinalAdmissionAndOriginalRecoveryUseOnlyV2WireSemantics' -Dfailsafe.failIfNoSpecifiedTests=false
```

最终定向 8 单元及 1 实际 HTTP 集成全部通过，两轮去重 133 个不同用例最终通过，不声明一次完整构建通过。实际 gateway mTLS/HTTP 与 Main MockMvc 路由连接 PG/Redis、Ed25519、当前会话及实例证明；登录传输、原生 API 和资格为明确夹具。覆盖严格 V2 信封/方法白名单、发现歧义、证明零计次、原快照、待准入取消、取消/准入并发及 UNKNOWN；未提交证明期间的网关快照不等待登记/全局控制锁，Desktop 当前认证仍保留根/会话锁。

两轮各 2,745 份输入运行内不变，轮间仅修测试；745 份企业生产 class 相同且与各自 Boot JAR 匹配，V001–V040 未改。8 个所属容器已清理，原有 28 个完整，无供应商调用、费用增量或共享部署升级。Main/Python hook、轻量执行期限、实际新 JSON/SSE/桌面与每阶段性能尚未接通，不关闭 PF03/PF04。原命令、逐项 XML、身份及原失败见[报告](results/litellm-native-request-http-20261025.json)与[HTTP ADR](../../docs/adr/2026-10-25-litellm-request-http-v2.md)。

## V2 已准入请求轻量执行期限

从 `management/backend` 执行第二轮相关回归：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeRequestRegistrationControllerTest,GatewayRequestHoldControllerTest,DesktopRequestHoldControllerTest,DesktopRequestHoldDiscoveryControllerTest,TaskExecutionLimitServiceTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessV2Sent*+businessSentExecutionReads*+businessSentExecutionActivity*+businessSentExecutionLease*+businessSentExecutionRequires*+businessSentExecutionRejects*+businessSentExecutionDeadlineUses*+businessSentExecutionAfter*+businessAtomicAdmission*+businessRegistration*+businessAuthorityRejectsRevokedSessionAtConfirmation+businessBootstrapRejectsRevokedSession+businessBootstrapRejectsChangedAccountAuthenticationVersion+businessClosureLateAccountRevocationRollsBackAcceptedEffectsAtCommit' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

首轮实际 HTTP 测试辅助函数参数顺序错误导致测试编译失败，零测试执行。保存后只修测试，第二轮 31 单元与 66 集成共 97 项全部通过。第三轮新增实际活动到期和跨代累计时长边界，再执行：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=TaskExecutionLimitServiceTest -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessV2SentDeadlineActiveTimeExpiryCannotExtendOrRefundOriginalRequest+businessV2SentDeadlineAfterClosedGenerationsSubtractsOriginalElapsedTime+businessV2SentDeadlineQueryObservation' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

第三轮 4 单元与 3 集成共 7 项全部通过；两轮去重 99 个不同用例最终通过，不记为一次 99 项构建。覆盖严格 V2 mTLS/HTTP、未准入/UNKNOWN/完成、当前账号/会话/认证/Key/租约/策略失效、公共锁下已提交观察、签名续租、原 Key 到期、实际候选采用及 Goal。活动到期用例等待原冻结时钟，跨代用例使用真实闭合/续接，未改写生产时钟或上限。

每轮同一原请求以真实 Hikari/PostgreSQL 做五组 V1/V2 配对读取，JDBC 执行数每次均为 40→8。第二轮事务耗时中位数 45→16 毫秒，第三轮 54→18 毫秒，原样本分开保存。只代表执行期限组件，不与旧 122 条 SQL 比较，不推导整个准入、模型请求、并发或 p95/p99 结果。PG/Redis、签名与 gateway mTLS/HTTP 真实；原生 API、模型资格和登录传输为明确夹具。

两轮 746 份企业生产 class 和 Boot JAR 相同且匹配，各轮 2,745 份输入运行内不变，40 份迁移未改；6 个所属容器已清理，原有 28 个完整。无供应商调用、共享 Compose 迁移、镜像重建或 Main/Desktop/Python 生产变更。Main/hook、持久恢复、本地截止计时/通知/轮询及实际新 JSON/SSE/桌面仍待完成，不关闭 PF03/PF04/PF06/PF07。原失败、命令、XML、样本及身份见[期限报告](results/litellm-native-request-deadline-20261025.json)与[期限 ADR](../../docs/adr/2026-10-25-litellm-sent-request-deadline-v2.md)。

## Main V2 请求证明、最终结果观察与轮换

Java bootstrap 回归从 `management/backend` 执行（第二轮）：

```sh
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeThreadBootstrapControllerTest,NativeRequestRegistrationControllerTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessBootstrap*+businessRegistration*' \
  -Dfailsafe.failIfNoSpecifiedTests=false
```

该轮 15 单元、26 集成共 41 项通过；第五轮核对后端输入未变，746 份企业生产 class/Boot JAR 与该轮相同，不重复计作新运行。

从仓库根目录执行第五轮桌面基线，四个测试子命令覆盖 `npm test` 的完整脚本组成：

```sh
npm --prefix desktop-app run typecheck
npm --prefix desktop-app run lint
npm --prefix desktop-app run test:unit -- --maxWorkers=2
npm --prefix desktop-app run test:release-contract
npm --prefix desktop-app run test:reference-analysis
npm --prefix desktop-app run test:codex-verifiers
npm --prefix desktop-app run verify:codex-native-runtime-boundaries
npm --prefix desktop-app run verify:codex-app-server-protocol-contract
npm --prefix desktop-app run verify:real-codex-app-server-contract
```

完整单元及本地 Git 集成为 318 文件/3,859 项通过，3 项 Primary Runtime 压力/迁移/真实归档安装按原 opt-in 条件跳过；发布合同 44 项、参考分析 10 项、验证器 35 项及三项运行时/协议检查通过。类型检查通过，lint 零错误、582 个既有格式警告。未扩大超时或削弱断言，也未把三项跳过视为已验证。

分轮保留：首轮 socket EPERM 后明确终止；前置新夹具缺少 allowLoopback 的编译失败；第二轮 518 项通过但 lint 四个错误；第三轮默认并发下观察到旧 Git 测试五秒超时，发现生产轮换仍仅读 V1 后明确终止，均无完整基线通过结论。第四轮补实际执行观察/轮换后 527 项通过，lint 缺返回类型；只修该标注并补四项关闭行为后，第五轮完整基线通过。定向四项选择的其他 248 项跳过仅属名称筛选，不与完整基线的三项 opt-in 跳过混淆。

Main 覆盖真实 Ed25519、严格 V2 请求构造与夹具 fetch；真实 ThreadOwnerStore 重开采用单位测试 codec。NativeCreation/app-server 连接夹具与独立真实固定 app-server 本地协议合同分别记录，不能拼成同次 V2 网关整链。生产默认仍为 V1，Python hook 与 Compose 切换未完成；无供应商调用、镜像重建或共享部署迁移，不关闭 PF03/PF04 或 L23。原失败、源码/产物、资源及夹具边界见[Main 报告](results/litellm-native-main-request-registration-20261026.json)、[ADR](../../docs/adr/2026-10-25-litellm-main-request-registration-v2.md)和 [T01 4.5.14](../../docs/specs/litellm-a04-t01-contract-checklist.md#4514-main-v2-证明最终结果观察与轮换)。

## 网关 V2 最终原子准入（2026-10-26）

新增显式 `AtomicAdmission`，只从受控 `DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE=NATIVE_REQUEST_ATOMIC_ADMISSION_V2` 启用；缺省保留完整 V1，未知/空值拒绝。最小登记及 Main 证明不计次/激活/采用，实际 Router 路由匹配后仅调用一次 `:admit`，无 V2 独立 `:claim`。原 ID 期限读取和收尾不能重新发送，诊断 V1 七次合同保留。共享 Compose 尚未切换，不能将本组件与前述 Main/Java 分轮结果拼成实际整链。

从仓库根目录构建和验证，Docker 仅使用已有父镜像及禁网本地夹具：

```sh
docker build --network=none --pull=false \
  --build-arg NATIVE_RUNTIME=daswork/litellm-native-policy:246c0e12-permission-auth-object-20261025 \
  --file management/litellm-runtime/native-policy-v1/Dockerfile \
  --tag daswork/litellm-native-policy:246c0e12-atomic-admission-r1-20261026 \
  management/litellm-runtime/native-policy-v1
docker run --rm --network none \
  --mount type=bind,src="$(pwd)/management/litellm-runtime/native-policy-v1/tests",dst=/tests,readonly \
  --workdir /tests --env PYTHONDONTWRITEBYTECODE=1 \
  --entrypoint /app/.venv/bin/python \
  daswork/litellm-native-policy:246c0e12-atomic-admission-r1-20261026 \
  -m unittest discover -s /tests -v
```

最终一次完整 172 项全部通过、无跳过，其中 V2 新增 28 项。实际安装 Router JSON/SSE、物理 mTLS、路由变化零准入/发送、401 无重试、原 ASGI 截止及失去期限来源参与；Java/Main、原生认证主体和 Provider 响应为明确夹具。首轮 168 项中旧短期限夹具一项在发送前到期，原失败保留；仅修发送后取消的计时起点并补等待中原 owner 到期后通过，两轮十份生产模块完全相同，各轮 24 份输入在运行内未变。

报告记录安装版本、Router/工具/入口源码及所有生产模块摘要、逐轮原日志和资源身份。原有 28 容器保留，新建的两个测试容器和一个身份读取容器均已清理。新增供应商调用及费用为零，不声明原生认证/预算同次 V2、配置切换、全入口或全请求性能已通过，PF03/PF04/PF06/PF07/L23 保持开放。详见[hook 报告](results/litellm-native-hook-request-admission-20261026.json)、[网关 ADR](../../docs/adr/2026-10-26-litellm-gateway-atomic-admission-v2.md)与 [T01 4.5.15](../../docs/specs/litellm-a04-t01-contract-checklist.md#4515-网关-v2-最终准入与原生命周期)。

## V2 原生 HTTPS 与 Java mTLS/PG 的 JSON/SSE 故障联验

使用上节当前固定镜像，显式运行十二个 V2 场景；默认跳过不能算通过。从仓库根目录执行：

```sh
cd management/backend
PATH="/usr/local/bin:$PATH" ./mvnw -o -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify \
  -Dtest=NativeRequestRegistrationControllerTest -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessActualAtomicNativeTransportUsesOneFinalAdmissionAndNeverRecoversSend' \
  -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.atomic-normal-calls=true
```

固定原生 Key 认证、实际 HTTPS/Router/本地 Provider HTTP、Java Jetty mTLS 和真实 PG 共同验证成功、已提交但丢回执、撤权后恢复仍拒绝原 Key、准入前取消、证明自然过期和 Provider 401，每项分别覆盖 JSON/SSE。PROVED 时不激活或计次；没有独立业务发送 `:claim`，查询/重复准入不能恢复发送，拒绝零上游、丢回执不退次，401 不重发。成功 SSE 须先收到 delta 才释放完成屏障。各场景即使失败也写 `target/native-atomic-call-{case}.json`，失败栈以当轮 XML 为准。

首轮 9 控制器及 12 联验共 21 项，19 通过、2 失败、无跳过。两项成功场景均停在新增测试错误要求未决计数为零的断言：UPSTREAM_FINISHED 只证明传输完成，原业务未决调用仍应保留一。原失败与 31 份原件摘要见[首轮报告](results/litellm-native-atomic-transport-attempt1-20261026.json)。仅修测试预期并提前保存完整探针结果后，第二轮相同选择 **21 项全部通过、无跳过**：十二个 JSON/SSE 场景均通过。2,251 输入、50 配置及 746 份 class 同轮不变，class 与此前实际构建一致，原 28 容器精确保留；生产源码、原超时和限额未变。第二轮 34 份原件摘要及逐场景证据见[通过报告](results/litellm-native-atomic-transport-20261026.json)。

Main/Codex 由测试进程签署原 V2 证明，主体/凭据准备、价格和供应商内容为明确夹具；不验证原生预算预占释放、正式企业许可、真实 Desktop 故障或 CNY 费用。原生完成响应不能清除业务未决计数，亦不表示费用结算。完整边界见 [T01 4.5.25](../../docs/specs/litellm-a04-t01-contract-checklist.md#4525-v2-原生-https-与-java-mtlspg-双传输故障合同)，PF03/PF04/PF06/L23 保持开放。

## V2 当轮执行证明的会话来源复用

基线 9 项控制器及 20 项实际 PG/Redis 集成共 29 项全部通过；优化后 9 项控制器及 63 项集成共 **72 项全部通过、无跳过**。精确选择与完整命令保存在[组件报告](results/litellm-native-proof-origin-reuse-20261026.json)的 `rounds.baseline.run.command` 和 `rounds.optimized.run.command`，应分别运行，不把分轮选择相加为单次检查数。

相同测试代码的三个首次激活样本均为 82→78 次 JDBC，三个候选采用样本均为 106→102 次。入口与晚期账号禁用/撤权整体回滚、并发剩余一次、UNKNOWN、候选/Goal、bootstrap 和 V1 回归参与。仅两份生产源码及三份 class 变化，每轮 2,251 输入、50 配置稳定，原 28 容器精确保留；报告保存 54 份原件摘要。资格/原生生效为明确组件夹具、付费零，JDBC 执行数不包含 PG 函数内部逐条 SQL；组件归档时新构建实际 Main/app-server 双轮换尚待复验，后续结果见下，不构成完整性能验收。合同见 [T01 4.5.26](../../docs/specs/litellm-a04-t01-contract-checklist.md#4526-v2-当轮执行证明的会话来源复用)及[ADR](../../docs/adr/2026-10-26-litellm-proof-origin-reuse.md)。

实际第七轮新构建随后 **10 项全部通过、无跳过**，完成三条 SSE/证明/最终准入/计次、两次自然到期后采用、CLOSED、三把 Key 自动清理先于兜底及全部原候选清理后的严格重载。最终事务 116/140/140 次 JDBC、1,515/1,274/1,640 毫秒，HTTP 1,586/1,282/1,646 毫秒；原五分钟 Key、两秒响应期限保留。2,251 输入、50 配置及 746 份 class 同轮未变，class 与 72 项组件完全一致，原 28 容器精确保留，所属 Compose 无残留。34 份原件摘要见[实际报告](results/litellm-native-proof-origin-actual-20261026.json)。这是独立实际运行，不是同负载百分位；许可/认证及供应商/CNY 仍有开发夹具、付费零，公共锁、原生预算和完整 PF/L23 继续开放。

## 已采用前代 Key 的新请求发现优化

原 Main 生产循环的六项检查中四通过、V1/V2 两项采用后仍多查旧 Key 而失败。优化后从 `desktop-app` 运行 `./node_modules/.bin/vitest run src/main/taskExecution/NativeExecutionDiscovery.test.ts src/main/taskExecution/NativeExecution.test.ts src/main/taskExecution/NativeTurn.test.ts src/main/taskExecution/TaskService.test.ts`，四文件 290 项全部通过、无跳过。受控采用集合验证真实监视循环的查询减少，实际加密 journal 重开独立核对 V1/V2 精确采用、仅证明、UNKNOWN 和连续轮换；不删除历史或原 ID 恢复，不修改退避、期限或发送权限。

两轮选择/测试差异、命令和 27 份原件摘要见[组件报告](results/litellm-native-discovery-pruning-20261026.json)。每轮 2,251 输入、50 配置稳定；身份服务和原生传输为模拟，不以组件的每轮三把降一把代替实际 HTTP 性能。完整桌面基线曾失败，失败文件单独重跑通过；R8 新构建实际双轮换也已失败结束，不能记录为整体完成，PF08/L23 保持开放。合同见 [T01 4.5.27](../../docs/specs/litellm-a04-t01-contract-checklist.md#4527-已采用前代-key-退出新请求发现)及[ADR](../../docs/adr/2026-10-26-litellm-adopted-key-discovery.md)。

桌面 QA 的精确命令、原日志、监听及电源事件见[分轮报告](results/litellm-native-discovery-pruning-qa-20261026.json)。lint、类型及三项原生/协议合同通过；第二轮完整测试 3,852 通过、12 失败、3 显式跳过，跨越多次休眠。失败三文件原样复测 289 项全部通过，三组 Node 合同另为 44/10/35 项通过。43 份原件/组件摘要已独立核对；不将复测替代完整失败，不声明一次全量通过。R8 实际新构建双轮换已失败结束：10 项中 9 通过、1 失败，普通 SSE 与最终准入均为零；7 次诊断 fixture 不计普通聊天。原失败见[报告](results/litellm-native-discovery-pruning-actual-attempt1-20261026.json)。

## R8 登记超时定位与最小修复

原 R8 最早失败为 REGISTER 等待响应头超过原两秒期限（客户端 2,005 毫秒，Java 2,360 毫秒后返回）；HISTORY_FAILED/STARTING_FAILED 均为之后的阶段记录，不能当作历史 SQL 根因。来源 SQL 的最小复现定位多表规划耗时，V042 只为原登记来源函数设置局部 `join_collapse_limit=1`，原 SQL 条件、锁、期限及 PF08 不变。当前桌面构建/类型及四文件 274 项检查、43 项登记/期限集成与 9 项控制器、额外作用域检查、21 项实际网关 JSON/SSE 检查通过；完整桌面测试未重跑。详见[根因与修复报告](results/litellm-native-registration-planning-fix-20261026.json)。

R14 原 10 项真实桌面测试全部通过、无跳过：三次普通原生 SSE、三次证明/最终准入/计次、两次原五分钟 Key 自然到期后采用、三条请求收尾、CLOSED、自动清理先于兜底、严格重载无新增模型请求；7 次诊断 fixture 另计。2,254 输入、50 配置、746 份 class 与原 28 容器身份稳定，登记耗时 93/56/125 毫秒，准入 961/1,978/1,524 毫秒，见[当前构建实际报告](results/litellm-native-registration-planning-fix-actual-20261026.json)。

附加归档检查 27/28：最后刷新在退出期间记录 ClosedByInterruptException，原分类器只识别 InterruptedException；原测试通过后出现的这条诊断仍保留，不宣称全部检查全绿。R9/R11/R12 的准入超时、R10 的首次读回缺失、独立 helper 诊断失败与 R13 的权限证据空档均独立保留，不用本次通过或组件检查覆盖原失败。第二次准入仍接近原两秒期限，未完成时延稳定性/完整桌面基线/正式许可预算或付费供应商验收；PF08/L23 与更大计划保持开放。

### 2026-10-17：Main 闭合接入验证

`EnterpriseGenerationClosure.test.ts`、Main identity/TaskService/owner journal、shared/UI 用例覆盖规范签名、原终态与活动绑定、先落盘再挑战、一次提交、丢回执/重启 GET、不可变拒绝、旧更新保护、全局操作编号碰撞及脱敏状态。桌面基线包括完整 unit、串行真实 Git、release/reference/verifier 合同、lint、类型检查与构建。

`node desktop-app/scripts/verify-enterprise-native-chat.mjs` 在构建后运行真实 Electron/Main/固定原生进程，闭合回执使用明确本地权威夹具，成功场景故意丢回执后只 GET。`NativeTurnActivationIT#businessActualMainReportsNativeTerminalToJava` 开启既有 `daswork.native.desktop-java-terminal=true` 后使用实际 Java HTTP/PG；成功文本的原推理凭据仍是夹具，实际闭合必须得到不可变 SOURCE_UNAVAILABLE 拒绝并保持 OPEN/READY/PREPARED，认证错误/错 turn 无闭合意图。与原服务端 businessClosure 场景回归核对，不计 LiteLLM/企业授权/CNY 验收。

具体命令、来源摘要、测试结果、夹具范围、资源清理及累计付费 CNY0.00 / 原累计上限 CNY1.00 见 [Main 闭合验证报告](results/litellm-native-main-closure-20261017.json)。

### 2026-10-19 原工作台入口与活动闭合

`npm --prefix desktop-app run test:e2e:enterprise-auth` 使用实际 Electron Main/preload/Renderer、safeStorage 和隔离 Java/PG/Redis。登录后断言原 `App` 的侧栏、新对话、插件及聊天输入框，拒绝出现旧企业聊天/模型面板；保存 [登录后截图](results/authenticated-workbench-20261019.png)。测试账号没有授权模型，选择器保持未选择。该链还验证改密、重启、撤销、取消和退出失败恢复，不发送模型请求。早期两次运行因隔离后端启动超时失败；最终独立重跑通过，未放宽启动时限。

从仓库根目录执行 `node desktop-app/scripts/verify-enterprise-native-chat-continuation.mjs --workbench`，在原三轮联验上启用真实工作目录、额外可写根、审批配置和新线程工具快照；验证实际文本流和 V2 活动闭合，同任务/thread 三轮均通过。临时目录使用真实路径，避免 macOS `/var` 与 `/private/var` 别名影响恢复断言。原生运行时省略隐含的 cwd 可写根时按等价权限范围比较，额外目录、网络权限或其他策略变化仍拒绝。工具快照并不等于已执行真实工具/审批，此项不替代 UI 工具操作验收。

增加 `--steer` 后，在第一轮真实模型请求等待时，经生产 TaskService 对同一实际 turn 追加输入。原生运行时随后发起的新请求须另取 hold 并由 Main 签名确认；同一客户端消息编号重复提交被拦截。结果为同 task/thread 三轮、四次模型请求及四次签名确认、三个已接受 V2 闭合，见[追加输入报告](results/workbench-native-steer-20261019.json)。四个相关单元测试文件共 372 项通过，Main 类型检查及改动文件 lint 通过。此项验证实际原生链路，完整原 App 交互另行验证。

新增 `node desktop-app/scripts/verify-workbench-native-chat.mjs`，直接启动完整生产 Main 入口、preload 和原 `App`，不替换生产 IPC handler。通过原登录页、模型选择器和输入框完成同任务/thread 三轮聊天，逐轮验证正文、V2 闭合及刷新不产生新调用；[报告](results/workbench-native-chat-20261019.json)与[截图](results/workbench-native-chat-20261019.png)已保存并检查。业务登录、授权和 Provider 响应是明确的本地网络夹具；safeStorage、Main 任务链及固定版本 app-server 为实际实现。

同脚本加 `--steer`，从原输入框排队并点击可见“引导”按钮，等待原界面的 IPC 成功回执后释放夹具响应；再验证实际输入接收事件、追加消息正文、队列清空及第二、三轮续聊。结果为三轮、四次模型请求和四次确认、三个已接受闭合，刷新零新增调用，见[界面报告](results/workbench-native-steer-ui-20261019.json)与[截图](results/workbench-native-steer-ui-20261019.png)。六个相关回归文件共 390 项通过，完整类型检查和构建、改动文件 lint 通过；实际工具操作及连续目标不在这项验收范围。

早期失败原样保留：[过早释放响应](results/workbench-native-steer-ui-initial-20261019.json)只等待乐观队列变化，未证明 RPC 已接收；[缺少输入接收事件](results/workbench-native-steer-ui-missing-ack-20261019.json)发现 Main 漏转发生命周期，现已补齐；[直接 API 路径](results/workbench-native-steer-ui-direct-api-20261019.json)绕过界面插入消息，不能作为正文呈现验收，现改为原按钮。与单元测试并行时另有[第二轮恢复失败](results/workbench-native-steer-ui-resume-20261019.json)，单独重跑通过，未放宽生产超时；该次失败的具体原因未由日志确认，不能把单独通过当作已证明并发无问题。

同脚本加 `--tools`，使用临时 Git 项目和真实原生工具调用。在原审批面板点击“允许一次”，核对命令实际工作目录与生成文件；核对原补丁卡片可审核、撤销和重新应用，并检查磁盘内容；随后完成同任务／线程三轮聊天。最终五次模型请求、五次签名确认、三个已接受闭合，刷新没有新增模型调用；私有模型配置内容和权限保持不变。[报告](results/workbench-native-tools-ui-20261019.json)、[命令审批截图](results/workbench-native-tools-ui-20261019-approval.png)及[续聊截图](results/workbench-native-tools-ui-20261019.png)已保存并检查。业务登录、授权、网关及 Provider 仍是明确网络夹具，实际运行完整生产 Main/preload/原 App、safeStorage 和固定版本 app-server，不证明真实 LiteLLM Key 或预算验收。

工具验收早期的[面板目录断言](results/workbench-native-tools-ui-initial-20261019.json)和[等待文件生成](results/workbench-native-tools-ui-file-race-20261019.json)失败属于脚本问题，已改为核对真实命令输出和等待磁盘结果。另有[第二轮续聊失败](results/workbench-native-tools-ui-resume-20261019.json)，经[有限阶段日志](results/workbench-native-tools-ui-private-layout-20261019.json)定位到私有运行配置校验；[配置探测](results/workbench-native-tools-ui-config-change-20261019.json)确认原模型设置未变，但文件被追加配置。原生 `thread/start` 会持久保存可写项目的信任设置；Main 现通过线程配置传入当前目录的相同原生设置，避免改写私有模型配置，随后完整工具及续聊验证通过。这一结果不能追溯证明上文早期并行 steer 失败的原因。

同时修复账号初始化重写配置的问题：只创建缺失的配置文件，保留插件、技能与 MCP 偏好；通过启动参数固定元数据进程的关闭模型入口。配置保存、Main 任务及原生创建共 265 项测试通过，新增目录信任覆盖后最近一轮原生创建与配置保存共 81 项通过；类型检查、构建及修改文件 lint 通过。首次在沙箱内运行的原生通道测试因本地 Unix 套接字限制失败，正常本机权限下通过；构建中一处多余类型比较已修正，最终构建通过。连续目标、插件／技能的实际推理上下文、辅助临时调用及恢复、旧独立聊天脚本中的拒绝／丢回执／Java 场景仍未完成；本轮不算全量桌面验收。

V081 的真实 PG 验证包含 V080 升级、重复应用和失败回滚；闭合验证包含 V1/V2 来源及既有准入限制。macOS 运行包含 TLS 夹具的 `NativeTurnActivationIT#businessClosure*` 时，须将 OpenSSL 3 加入 PATH；系统 LibreSSL 不支持夹具使用的证书参数。上述本地、网络夹具及隔离后端结果不代替实际 LiteLLM 授权、生产受限 Key 或 CNY 预算验收。旧独立聊天脚本中的拒绝、丢回执和 Java 场景及连续目标仍待迁移。

同脚本加 `--skills`，在隔离账号目录安装测试技能，从原输入框提交结构化技能引用；实际模型请求须包含原生注入的目录和正文。第二轮通过生产插件白名单停用技能，第三轮重新启用；每轮 Main 重新读取有效技能规则，新建／恢复进程先执行原生 `skills/extraRoots/set`。三轮、三个已接受闭合、刷新零新增模型调用通过，见[报告](results/workbench-native-skills-ui-20261019.json)与[截图](results/workbench-native-skills-ui-20261019.png)。请求中的技能目录块数为 1、1、2，停用不再追加目录，重新启用产生新目录；原生历史仍保留第一轮目录和正文，不能把停用等同于清除上下文。目录及规则仅在 Main 与原生进程之间传递，不复制模型配置或凭据。插件包、插件 MCP、连续目标与辅助临时调用仍待迁移。

技能验证的[首次失败](results/workbench-native-skills-ui-initial-20261019.json)因脚本误读技能接口返回结构；[第二次失败](results/workbench-native-skills-ui-managed-catalog-20261019.json)因管理列表在离线推荐目录不可用时筛空技能。最终改为生产技能发现列表核对安装，再使用生产启停接口；没有修改原管理列表筛选语义，也没有据此宣称技能管理页的离线体验已修复。三个定向文件共 86 项测试、完整类型检查和构建通过，全量 lint 为 0 错误、581 条既有格式警告；完整桌面测试另记录最终结果。

### 2026-10-17 员工多轮真实原生联验

在仓库根目录执行 `node desktop-app/scripts/verify-enterprise-native-chat-followup.mjs`；先安装 desktop 依赖并构建，需固定原生包、真实 Electron safeStorage、POSIX 与 openssl。脚本运行实际员工 Renderer、preload、白名单 IPC、生产 TaskService/identity/catalog/journal/host/helper 和固定原生进程；每个场景显式选择模型后从界面连续输入三轮。新增 `success`、`lost-admission-ack`：后一场景仅在隔离 Electron 测试注册器中丢弃一次实际持久受理回包，不替换生产服务或增加生产测试模式。验证同任务/thread、每轮不同夹具 Key/签名首请求确认、原终态/闭合、前文、全部轮次显示、刷新/列表/恢复零新副作用与进程回收。

业务会话/权限/任务/凭据/闭合权威及 TLS 网关/Provider 响应均为明确本地网络夹具，不证明真实 Java/PG/LiteLLM 业务 Key、有效企业授权或实际 CNY 结算。正文只回放原 RAM journal，Main 重启/保留容量导致缺失时如实显示不可用；不扩展 A11 正文链。现有单轮拒绝/认证异常/丢确认回包和独立 Main/原生三轮脚本继续回归。检查结果及失败修复如实记录在 [阶段报告](results/litellm-native-chat-followup-20261017.json)。

### 原任务截止：真实 Main/Java/PG/原生进程及控制请求取消（2026-10-18）

先构建桌面 renderer/preload，并提供本机 Node 22、Java 21、Docker、POSIX、Electron safeStorage 与固定原生包。在 backend 目录运行：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeTurnActivationIT#businessActualMainReportsNativeTerminalToJava \
  -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.desktop-java-terminal=true verify
```

该原同次链现覆盖原四项成功/丢回执/错 turn/认证终止及三项 deadline 故障。新增任务由实际 Java 服务在创建时冻结独立测试配置的 6 秒限额；实际 PG 开放计时，Main 从实际只读 deadline 接口取得剩余时间，不缩短某个现存任务或改写时钟。分别等待 TCP/TLS（HTTP 尚未产生）、已认证的沉默网关、挂起的 hold discovery。须在执行 fixture shutdown 前核对原生 PID 已退出、原连接已关闭、Main UNKNOWN、无暂扣补签/Provider 发送/生命周期或闭合造假，界面核对原状态不重试，未闭合时继续按钮不可用。Java 仍为 READY/PREPARED、计时 OPEN，原期限已到，新 deadline 查询拒绝。控制请求 cancellation 单测另覆盖原 GET/签名 POST 挂起，已提交后取消仍通过原 metadata 明确核对，不自动补发。

报告位于 [本轮记录](results/litellm-native-deadline-cancel-20261018.json)。账户传输、Key/交付、hold/Provider 及故障注入仍是显式夹具；不证明正式受限 Key/授权/CNY 预算，不把进程/连接退出当作 Provider 停算或费用结清。原 dynamicTools=[]、只读工作区及 AT 门禁保持。

## 连续 Goal 与 generation 对应规则（2026-10-19）

一次连续 Goal 执行共用一个 generation、一次凭据交付和原 task/thread；自动 turn 保留真实编号与完整快照。普通聊天的新执行创建下一 generation，运行中 steer 沿用当前执行。V082 冻结签名准备的 `executionMode: "GOAL"`，默认 TURN 保留旧签名字节；新增实际 turn 只登记来源，不重写首次激活、任务版本或预算。中间 turn 完成不闭合，Goal 停止且最后 turn 结束后才申请一次闭合。原生内部 Goal 续推可能没有 `userMessage`，仅已签名 GOAL 范围可保存参与摘要的 `goalContinuation` 标记；普通聊天的要求不变。

当前验证包括 417 项不同 Main 定向测试、4 项 Java 签名单元和 24 项真实 PostgreSQL 集成（22 项激活/普通续聊/闭合，2 项迁移升级、重复与回滚）。Desktop 类型、生产构建、lint（0 错误、582 项既有警告）、44 项发布合同、10 项参考分析、35 项原生边界检查通过。全量 Desktop 单元结果为 3,621 项通过、3 项原有跳过、1 项失败；失败位于未修改的 `LocalPushService.test.ts` 第 177 行，夹具建立远端提交时 `git push origin HEAD:master` 被拒绝，尚未执行该测试的产品断言，不能报告全量通过。

完整生产 Main、preload、原 App 和固定 app-server 的两种界面验证分别覆盖[新聊天启动 Goal](results/workbench-native-goal-ui-20261019.json)和[已有聊天启动 Goal](results/workbench-native-goal-existing-ui-20261019.json)。每种均有 3 次业务执行、4 个真实原生 turn、5 次模型请求：Goal 的两个 turn/三次请求共用一次准备、签发和领取；普通新轮次各有一次准备，三次执行均接受闭合，刷新零新增模型效果。凭据交付和请求统计是整个场景的累计值，已有聊天报告中 Goal 检查处的 2 次签发包含此前普通聊天的 1 次。统计及失败修复说明见[汇总报告](results/litellm-goal-generation-20261019.json)。

最终构建另复验[普通聊天的运行中 steer](results/workbench-native-steer-ui-20261019.json)：原界面“引导”按钮收到真实原生交付事件，三次业务执行对应三次准备/签发/领取、四次模型请求；steer 没有新增 generation。Main 与 Java 使用同一 Goal 签名摘要固定向量，普通准备的历史摘要保持不变。

```sh
cd desktop-app
npx vitest run src/main/taskExecution/NativeCreation.test.ts src/main/taskExecution/NativeTurn.test.ts src/main/taskExecution/WorkbenchActivity.test.ts src/main/taskExecution/WorkbenchTaskRunDriver.test.ts src/main/taskExecution/DesktopGenerationProof.test.ts src/main/taskExecution/NativeExecution.test.ts src/main/taskExecution/NativeActivity.test.ts src/main/taskExecution/TaskService.test.ts
node scripts/verify-workbench-native-chat.mjs --goal
node scripts/verify-workbench-native-chat.mjs --goal-existing
cd ../management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=DesktopGenerationProofTest -Dsurefire.failIfNoSpecifiedTests=false '-Dit.test=GoalExecutionMigrationIT,NativeTurnActivationIT#businessGoal*+businessOrdinary*+businessContinuationCarries*+businessClosure*' -Dfailsafe.failIfNoSpecifiedTests=false verify
```

Electron 真实使用系统 safeStorage，业务授权、网关及 Provider 是本机网络夹具；Java 集成使用真实 PG/签名和明确的外部 Key 协调器夹具，两者不是一次生产 LiteLLM 全链或正式预算验收。本轮付费请求与费用为零，6 个本轮 Java 容器已逐项确认回收。Key/租约/授权仍按最短有效期管理，到期停止；未实现执行中的透明续期或换 Key，不以短时 Goal 成功声明长期运行已验收。未修改 app-server，未部署或提交。

## 统一工作台的账号插件与 MCP（2026-10-19）

`WorkbenchCapabilities` 每次业务执行读取当前账号的技能、插件启停／工具审批策略及 MCP 配置。私有原生进程绑定当前账号的 `plugins/` 目录，由原生插件加载器处理清单、技能和 MCP；模型 Provider 与账号完整配置不进入此投影。账号 MCP 不能覆盖 Main 拥有的同名桌面桥服务，保存后的 MCP 秘密不回传 Renderer。插件目录归属不符时关闭插件，保留普通聊天及独立宿主工具。连续 Goal 内保持本次执行的能力快照。

定向 Main 检查共 99 项（原生创建 83 项、能力／技能／业务驱动／配置合并 16 项），登录门禁、账号隔离、登录／改密／退出／到期检查 66 项，原生边界检查 35 项通过。Desktop 类型、生产构建和 lint 通过（0 错误、582 项既有警告）；本轮没有重跑全量 Desktop 单元，前一节记录的 Git 夹具失败仍保留。

[完整界面报告](results/workbench-native-plugins-ui-20261019.json)和[截图](results/workbench-native-plugins-ui-20261019.png)覆盖通过 preload 白名单安装本地插件和配置 stdio MCP、插件技能进入模型上下文、两项 MCP 实际调用并回传结果、第二轮停用与第三轮重新启用、同一任务／线程三轮闭合，以及刷新零新增模型效果。三轮共 3 次 generation 准备／签发／领取、5 次模型请求及各自确认、3 次闭合。MCP 工具按锁定协议的 namespace 和函数名调用；输出支持结构化内容。

首轮真实验证发现 `config/read` 把未设置的 `tool_timeout_sec` 返回为 `null`，直接送入 TOML 线程配置会使线程创建失败。Main 投影现省略空选项，保留[初次失败记录](results/workbench-native-plugins-ui-initial-20261019.json)。后续夹具错误把 namespace 当作函数名，原生返回 `unsupported call`；已修正夹具并通过实际结果断言，保留[中间记录](results/workbench-native-plugins-ui-result-shape-20261019.json)，不能将其描述为产品 MCP 调用成功。

同一最终生产构建另通过[Goal 回归](results/workbench-native-goal-capabilities-ui-20261019.json)：Goal 的两个实际自动 turn、三次请求共用一次准备／签发／领取，随后两次普通聊天各新建 generation；三次执行都接受闭合，刷新零新增调用。此次范围汇总、源文件和构建摘要见[统一工作台报告](results/workbench-unification-20261019.json)。

```sh
cd desktop-app
npx vitest run src/main/taskExecution/NativeCreation.test.ts src/main/taskExecution/WorkbenchCapabilities.test.ts src/main/taskExecution/WorkbenchSkills.test.ts src/main/taskExecution/WorkbenchTaskRunDriver.test.ts src/main/appTools/DesktopThreadConfigSource.test.ts --maxWorkers=2
npx vitest run src/renderer/src/auth/LoginGate.test.tsx src/main/auth/AccountIpcScope.test.ts src/main/auth/AuthService.test.ts src/main/auth/SessionStore.test.ts src/main/auth/registerAuthIpc.test.ts src/main/auth/workbenchProfile.test.ts --maxWorkers=2
node scripts/verify-workbench-native-chat.mjs --plugins
node scripts/verify-workbench-native-chat.mjs --goal
```

以上是生产 Electron/Main/preload/原 App、固定原生进程与明确本机业务／Provider 夹具的开发验证，未部署，付费请求及费用均为零；相关进程均已回收。本项只验证已安装本地包和 stdio MCP，远程插件安装服务、MCP OAuth 凭据存储及 Windows/Linux 的目录链接未验收。Goal 的透明续期／换 Key、实际 Java/LiteLLM 同次正向全链和正式授权／CNY 预算边界继续按前一节跟踪，不借本次工作台验证宣称完成。

### 2026-10-17 Main 同任务三轮编排

新增 `node desktop-app/scripts/verify-enterprise-native-chat-continuation.mjs`（仓库根目录执行；需 desktop 依赖、固定原生包、POSIX 与 openssl）。它直接运行生产 TaskService/identity/catalog/owner journal/native host/helper 与固定原生进程，经过真实本地 HTTP/TLS 夹具完成三次签名准备、领取、首请求确认和原闭合回执恢复。断言同任务/thread、每轮不同 Key、全部前文、旧进程退出、原请求重放零副作用和旧前驱拒绝。

业务账号/权限/任务/Key/预算及 Provider 响应为明确网络夹具；codec 只编码，不代替独立真实 Electron safeStorage/单轮界面回归。脚本不接员工追问 IPC/UI，不证明 Java/PG/LiteLLM 业务 Key 或正式企业预算。Main 单元覆盖三轮操作映射、只读重放/重启、并发、未知配置/恢复、旧记录缺快照、任务版本变化、会话失效、当前轮停止及各数组容量边界。首次真实联验漏做显式模型选择而拒绝，补齐后通过；早期回归失败与修复也保留。详见 [阶段报告](results/litellm-native-chat-taskservice-20261017.json)。

## 独立诊断主体与预算读取

启用原生管理通道后，可通过 `enterprise.ai.native-diagnostic-subject.path` 指定部署内绝对路径，通过 `enterprise.ai.native-diagnostic-subject.sha256` 固定该文件的 SHA-256。文件不包含密钥；组织编号和部门编号使用已有、已核验的业务映射，独立诊断 User/Team 预先在同一原生 Organization 下配置。User/Team 不复用员工或部门 Team，且不设置各自的总额度。

```json
{
  "schemaVersion": 1,
  "kind": "DASWORK_LITELLM_DIAGNOSTIC_SUBJECT_V1",
  "departmentId": 102,
  "organizationId": "dw-org-configured",
  "userId": "dw-diagnostic-user-validation",
  "teamId": "dw-diagnostic-team-validation",
  "maxCheckBudgetCny": 0.10
}
```

上例编号须换成目标环境的真实引用；`maxCheckBudgetCny` 仅为单次检查上限，不重置累计付费调用上限。省略路径和摘要时诊断主体不启用；部分配置、文件内容或摘要不一致时拒绝启动该配置。

解析器读取原生诊断 User/Team、Organization 和全部祖先部门 Tag/Budget，核对预算身份、有效限额和当前上海自然月重置边界，并在读取前后比较业务预算控制版本。未完成/未知的预算调整、过期读数或中途变更返回未核验；核对成功时预检移除 `NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED`。预算路径摘要 V2 同时固定各层控制版本；历史摘要不自动升级，原操作仍可查询和清理，不能借此重新签发 Key。此读取不触发推理、写预算或计算余额，也不证明人民币来源、完整服务采用或正式企业预算执行。

## 当前 Main 的诊断就绪来源

应用 V014 后，在桌面端登录同一企业管理员并完成工作台初始化。Main 自动核对私有存储、固定凭据 helper 及共享 app-server 的版本/initialize 握手，每 20 秒尝试签名上报一次，记录最多有效 60 秒。无需额外输入 Provider Key 或许可证；探测不创建模型 turn、不调用供应商。

Java 只接受当前正常管理员桌面会话和已注册 Main 的签名。Web 预检读取该管理员当前记录，原检查提交时重核同一来源；探测失败、超时、过期、换号或撤权保持不可用，重放旧 READY 不延长时效。Main 上报失败不会中断普通聊天。该来源属于 `TRUSTED_MAIN_V1`，不证明完整 suite、持续在线、独立设备/OS 身份或模型生产资格；成本、采用和正式企业预算门禁继续分别核对。

分组验证与失败记录见[就绪来源报告](results/litellm-native-diagnostic-readiness-source-20261022.json)。Main/Java 分别完成定向验证，固定 app-server 握手另有真实进程验证；尚未将当前 Main 上报、真实 Java、网关和供应商诊断连成同一次端到端测试。

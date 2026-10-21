# 管理端自动化测试

当前开发范围以[第二版范围](../../docs/specs/litellm-native-current-scope.md)为准。本页下方注明日期的实验记录保留当时边界，不将旧独立准入、旧 SQL 迁移或 AGT 规划当作当前执行入口。

测试由 JUnit 5、Maven Surefire/Failsafe、Testcontainers 和 Playwright Test 管理。`verification/` 保存验收说明及 PRD I02 取证兼容入口；`scripts/` 继续负责部署、迁移、导出和管理员恢复操作。

当前 LiteLLM 接入目标采用企业版原生模型/凭据、费用与预算，固定参考 core 1.106.0 + enterprise 0.1.76，以[管理项目边界](../AGENTS.md)、[接入架构](../../docs/specs/litellm-integration-architecture.md)和[实施计划](../../docs/specs/litellm-a04-implementation-plan.md)为准。[2026-10-14 OSS ADR](../../docs/adr/2026-10-14-litellm-oss-native-capabilities.md)及下方旧批次结果保留历史含义；旧 Java 账本/秘密卷/配置包通过不能代替当前原生方案验收。正式验收仍需对应企业版环境、真实 DB/Redis/API、预算/费用故障与当前 Electron/app-server 证据，不把本地夹具作为生产能力。不调用 Provider，不重置累计 CNY 1.00 上限。

当前 `codex/litellm-native-integration` 分支已删除旧账本、凭据卷、部署包和延期正文的专属实现及测试；下方对应批次是历史记录。当前框架不创建 Provider 凭据卷，不再运行 `credential-rotation.spec.ts`、`secret-maintenance.spec.ts` 或旧部署执行器测试。原生页签为唯一凭据、映射和价格入口；旧凭据删除预览、旧退役入口与 `LEGACY_PACKAGE_V1` Key 运行分支均已删除。保留新基线安装/拒绝旧库、共享业务元数据与原生操作隔离测试；具体变更和本轮验证见[分支拆分记录](../../docs/specs/litellm-native-branch-extraction.md)。

## 当前统一工作台验收入口（2026-10-20 清理后）

桌面验收只通过生产 Main、preload 和原工作台。构建后从仓库根目录运行：

```sh
npm --prefix desktop-app run build
node desktop-app/scripts/verify-workbench-native-chat.mjs
node desktop-app/scripts/verify-workbench-native-chat.mjs --steer
node desktop-app/scripts/verify-workbench-native-chat.mjs --tools
node desktop-app/scripts/verify-workbench-native-chat.mjs --skills
node desktop-app/scripts/verify-workbench-native-chat.mjs --plugins
node desktop-app/scripts/verify-workbench-native-chat.mjs --goal
node desktop-app/scripts/verify-workbench-native-chat.mjs --goal-existing
node desktop-app/scripts/verify-workbench-native-chat.mjs --scenario lost-confirm-ack
node desktop-app/scripts/verify-workbench-native-chat.mjs --scenario wrong-turn
node desktop-app/scripts/verify-workbench-native-chat.mjs --scenario authentication-failure
```

默认场景验证同任务/thread 三轮、不同短期 Key、原终态签名、丢生命周期/闭合回执后只 GET，以及刷新零新增调用。`--scenario` 验证单轮拒绝或不确定结果；本地登录、业务权威和 Provider 响应都是明确夹具，不计真实 Java、企业授权或 CNY 验收。旧公开 `enterpriseChat`、`enterpriseCatalog`、`enterpriseTasks` 不再存在，旧独立员工聊天、followup、continuation 和 Java 包装脚本已由此入口替代；原 IPC 回包故障用例不再针对已删除入口运行，丢网络回执的恢复场景改由实际工作台验证。以上说明当前入口和断言范围；本轮结果及分轮复测事实记入分支拆分记录。

实际 Java/PG 联验继续由 `NativeTurnActivationIT` 的 `daswork.native.desktop-java=true` 和 `daswork.native.desktop-java-terminal=true` 显式门禁启动。Java 自动以临时 0600 配置调用统一脚本的 `--java-refusal` 或 `--scenario`，核验原签名任务/准备、真实 Key 拒绝、可见停止按钮、生命周期原 GET 恢复，以及缺少实际发送来源时闭合明确拒绝；deadline 场景使用原 Java/PG 时钟。不得把手写本地配置或夹具权威当作该联验通过。

`desktop-app/tests/e2e/enterprise-workbench-authority.e2e.ts` 使用实际隔离 Java/PG/Redis 验证无资格草稿不可选、生产模型选择拒绝、延迟目录回包和换号隔离。显式设置 `DASWORK_WORKBENCH_AUTHORITY_REAL_E2E=1` 后单 worker 运行；旧 catalog/native-task 页面用例已退出。`enterprise-task.e2e.ts` 仍是 Main 身份/签名对真实 Java 的合同测试，原生 thread ID 属于夹具观察，不声明桌面 UI 或模型推理通过。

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

基础镜像必须已在本机，构建不拉取依赖或覆盖旧 tag。运行前须确认实际 ID 与本轮冻结值一致；Java 夹具还会核对 runtime 安装清单、全部七个策略模块及三个许可门禁源码摘要，不符时直接拒绝。镜像构建成功不代表企业授权或模型资格通过。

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

## 当前管理端原生验收入口（2026-10-20 清理后）

准备已构建的后端 JAR、前端 `dist/` 和本机已核验的固定原生镜像后，从 `management/frontend` 执行相关 API 与 Chromium 回归。默认执行 43 项，另有 2 项原生运行时用例按 opt-in 配置跳过：

```sh
pnpm exec playwright test tests/api/host-startup.spec.ts tests/api/command-backup.spec.ts 'tests/e2e/ai-.*' --project=api --project=chromium --workers=1
```

两项原生正向用例分别启动 Playwright 进程，每条命令创建独立 Compose 项目和空原生数据库。原生夹具按 worker 持有服务，`reset()` 会严格拒绝已有原生记录；把这两个文件合并到同一命令会复用前一用例的数据并在初始化校验时失败。按以下顺序分别运行，并使用独立输出目录归档证据：

```sh
native_browser_image_id=$(docker image inspect daswork/litellm-native-runtime:246c0e12-cost-replay-v1 --format '{{.Id}}')

MANAGEMENT_NATIVE_BROWSER=true \
MANAGEMENT_NATIVE_IMAGE="$native_browser_image_id" \
MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID="$native_browser_image_id" \
pnpm exec playwright test tests/e2e/ai-native-management-positive.spec.ts --project=chromium --workers=1 --output=test-results/native-management-positive
cp test-results/playwright.xml test-results/native-management-positive.xml

MANAGEMENT_NATIVE_BROWSER=true \
MANAGEMENT_NATIVE_IMAGE="$native_browser_image_id" \
MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID="$native_browser_image_id" \
pnpm exec playwright test tests/e2e/ai-native-subject-positive.spec.ts --project=chromium --workers=1 --output=test-results/native-subject-positive
cp test-results/playwright.xml test-results/native-subject-positive.xml
```

镜像先按本地 image ID 固定，再由夹具检查容器实际身份和安装清单。两项用例不调用 Provider；凭据采用、CNY 费用来源和 Organization 企业授权继续保留各自的未核验或拒绝状态。默认回归与两项原生用例分别记录结果；历史报告仍保留原日期和范围。

## 运行

准备 Java 21、Node.js 22、pnpm 10.34.5、Python 3、OpenSSL 3 和正在运行的 Docker。Python 只提供恢复 CLI 的 PTY 终端传输，不执行断言或生成报告。

隔离 TLS 夹具用 `openssl x509 -days 0` 验证已到期证书，要求支持该参数的 OpenSSL 3。本机 `/usr/local/bin/openssl` 为 3.6.2，系统 `/usr/bin/openssl` 的 LibreSSL 3.3.6 不支持该命令；运行 Maven 前须将正确目录置于 PATH，例如 `PATH=/usr/local/bin:$PATH ./mvnw ...`。这是测试工具前提，不修改生产 TLS、证书过期规则或业务期限。

以下命令均从仓库根目录执行：

```sh
# 单元测试、真实 PostgreSQL/Redis 集成测试，并生成验收所用 JAR
(cd management/backend && ./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify)

# 使用项目锁文件安装框架和依赖
(cd management/frontend && pnpm install --frozen-lockfile)
(cd management/frontend && pnpm lint && pnpm test:typecheck && pnpm exec oxlint tests playwright.config.ts)
(cd management/frontend && pnpm test:unit)
(cd management/frontend && pnpm build:prod && pnpm exec playwright install chromium)

# 真实接口、恢复终端及 Chromium 页面用例
(cd management/frontend && pnpm test)
```

只运行单元测试：

```sh
(cd management/backend && ./mvnw -B -ntp -Pdev,gen -pl ruoyi-admin -am test)
```

单独执行验收层或某个用例：

```sh
(cd management/frontend && pnpm test:api)
(cd management/frontend && pnpm test:e2e)
(cd management/frontend && pnpm exec playwright test --project=api import-fixtures.spec.ts)
(cd management/frontend && pnpm exec playwright test --project=chromium --grep '版本过期')
```

验收仍需要已构建的 JAR 和 `frontend/dist/`。`gen` 必须显式启用：Maven 启用同级 `integration-tests` profile 后，原 `activeByDefault` 的代码生成模块不会自动启用。

## 用例与环境

| 层级 | 位置 | 验证内容 |
| --- | --- | --- |
| 后端单元 | `backend/ruoyi-admin/src/test/java/` 下 `*Test` | 原生协议、参数、TLS 边界、身份和业务规则 |
| 原生数据库基线 | `NativeBaselineIT`、`scripts/verify-enterprise-database.sh` | 新装/重复、历史预检拒绝、DDL 前结构与数据保持、V009 失败回滚/重试 |
| 原生集成 | `gateway/NativeExecutionCredentialIT`、`credential/NativeProviderCredentialIT`、`model/NativeModelRegistrationIT`、`gateway/NativeTurnActivationIT` | 隔离 PostgreSQL/Redis 下的凭据、Key 一次发送/交付/UNKNOWN、模型注册/引用保护、任务与 turn 权威 |
| 原生主体与诊断约束 | `NativeSubjectIT`、`NativeBudgetQueryIT`、`NativeBudgetAdjustmentIT`、`NativeModelCheckIntentIT`、`ModelRetirementInvariantIT` | 原生主体/预算、并发幂等、诊断 Key/call/cleanup 与签名拒绝、退役互斥；内部 fixture 不开放生产检查或资格 |
| 共享业务 | `AiCatalogIT`、`ModelGrantIT`、`AiOperationIT`、`EnterpriseContractIT` | 模型身份、Provider 配置、组织授权、命令幂等、严格合同及真实 HTTP |
| 前端单元 | `frontend/tests/unit/` | API 字段投影、命令恢复、会话隔离、轮询和迟到响应 |
| 原生页面 | `frontend/tests/e2e/ai-native-*.spec.ts` | 原生凭据/映射/价格输入与只读状态、原编号查回；旧页签不再展示 |
| 共享页面/API | `frontend/tests/e2e/`、`frontend/tests/api/` | 组织、人员、认证、导入、恢复、模型/Provider 配置及权限 |

旧 Java 金额账本、凭据卷、配置包、旧 Key 合同及旧映射退役专属测试已移除。只保留原生执行和共享业务所需测试；通用 V001–V008 迁移保持原校验和，旧 AI 升级迁移测试已退出，当前验证原生 V009 新基线安装、重试及拒绝旧库。`NativeV1AdminAdapterTest` 使用隔离 HTTPS 夹具覆盖证书 pin、重定向、丢响应不重发和绝对超时，原生 API 夹具不等同于真实企业环境验收。

JUnit 单元测试默认执行。Failsafe 在 `integration-tests` profile 中执行带 `integration` 标签的 `*IT`，每类独立 JVM。Docker 不可用时应报告失败，不能将其算成通过。Playwright 为每次运行生成独立 Compose 项目、随机本机端口和测试凭据，使用空环境文件；只清理当次标签所属容器、数据卷和临时镜像，不读取开发/生产配置。

后端重建后测试夹具重载 Nginx 上游，保持浏览器端口不变。宿主启动用例只终止自己的 Java PID，并删除自己的临时配置。恢复 CLI 的容器身份验证不代表生产宿主 sudo 验收。

## 报告与 CI

M1 最新结果和构建摘要见 [交付记录](../releases/enterprise-ai-m1-20261012.json)：126 项单元通过（另有 1 项原有跳过）、122 项真实集成、24 项前端单元，以及分批去重后的 65 项 API/浏览器用例。中途失败和定向复验分别记录；CI 配置已覆盖 Java 21 宿主用例，但远程任务尚未执行。

T05 的 `ModelGrantIT` 在真实 PostgreSQL 上验证授权交集/拒绝、保留失效配置、恢复影响、默认清除、命令/版本并发、审计回滚和停用意图对旧租约的阻断。正向权限使用隔离的本地活动绑定和测试资格端口，仅验证业务计算，不代表 T10/网关准入已经通过；生产仍无资格放行。`AiGrantMigrationIT`（历史用例，已随旧 AI 升级路径退役） 固定 V010→V011，核对旧数据/checksum 原值、重复执行及失败文件整体回滚后恢复。现有 HTTP/导入用例同时核对组织控制版本与事件，控制事件保持真实的 `PENDING`。

- 后端：`backend/**/target/surefire-reports/`、`backend/ruoyi-admin/target/failsafe-reports/`，含标准 JUnit XML。
- 验收：`frontend/playwright-report/index.html`、`frontend/test-results/playwright.xml`。运行 `pnpm exec playwright show-report` 查看 HTML。
- 登录及一次性凭据只在夹具内存中使用。关闭 trace、录像和自动截图，仅为只读详情、密码已遮蔽的隔离初始化表单及普通部门页面显式附加截图；断言失败不打印认证响应或完整终端输出。
- [GitHub Actions](../../.github/workflows/management-tests.yml) 对管理端变更执行后端验证、前端检查与构建、全部验收并上传报告。验收下载后端任务实际测试过的 JAR。

上游 `DemoUnitTest` 中明确 `@Disabled` 的演示用例仍跳过，`TagUnitTest` 的 `exclude` 演示标签继续排除；业务和新增集成/验收用例不主动跳过。CI 配置提交后才会在 GitHub 触发，本地验证结果与远程运行记录分别报告。

## 旧脚本迁移

| 原入口 | 当前框架用例 |
| --- | --- |
| `user-entry-smoke.py`、`organization-base-smoke.py` | `organization.spec.ts` |
| `template-parity-smoke.py` | `template-parity.spec.ts` |
| `template-menu-smoke.py` | `template-modules.spec.ts`、`template-parity.spec.ts`、`organization.spec.ts` |
| `enterprise-departments.mjs` | `departments.spec.ts` |
| `enterprise-compose-proxy.mjs` | `proxy.spec.ts` |
| `user-entry-browser.mjs`、`enterprise-browser-conflict.mjs` | `user-management.spec.ts` |
| `template-smoke.py` | `TemplateContractIT` |
| `recovery-cli-smoke.py` | `recovery.spec.ts`、`fixtures/recovery.ts`、`fixtures/console.py` |
| 旧 `enterprise-smoke.mjs` 的有效账号用例 | `EnterpriseContractIT`、`authentication.spec.ts`、`template-parity.spec.ts`；与当前规则冲突的整批回滚用例废弃 |
| PRD I02 专用 adapter | 保留 `verification/enterprise-i02-adapter.mjs` 和 `i02-support.mjs`，供既有产品取证协议兼容；日常回归与 CI 使用上述框架 |

历史结果仍在 [验收说明](../verification/README.md) 标明原时间和范围。用例迁移不会把旧报告重新标成当前执行结果，也不改变生产迁移器或恢复工具。

## 历史批次记录（截至 2026-10-19）

以下各节保留当时的版本、命令、用例名、结果和未完成项。部分标题中的“当前”及 `*MigrationIT`、独立企业聊天脚本均指当时状态；旧 AI 升级测试和旧桌面入口已退役，历史命令不能直接作为当前复现入口。当前运行命令与测试归属以上方说明为准；本轮新基线及统一工作台回归结果另行记录，不用历史通过结果补齐。

## 2026-10-13 Desktop 签名代次拒绝验证

本批 V033 的 9 项相关 Java 单元、139 项真实 PG/HTTP/迁移检查通过；最终桌面完整 2834 项通过、3 项原跳过，发布合同 44/参考分析 10/原生 verifier 23 项通过。真实 Electron/native 使用生产 Main/preload、系统 safeStorage、固定 Codex binary 和隔离 Java/PG/Redis，验证未合格请求的持久拒绝、原操作查回、迟到结果隔离及缺原生历史时禁止新准备。完整成功、首次失败、冻结源码/构建、XML/日志及独立容器清理见 [本轮报告](results/x03-signed-generation-control-20261013.json)。此结果不代表正向运行资格、凭据采用、dispatch 或全部 T13 已通过。

Desktop 的 `npm test` 串联 Vitest、发布合同、参考分析及原生 verifier。需要定向 Vitest 时使用 `npm --prefix desktop-app run test:unit -- <文件或目录>`，不要把 Vitest 过滤参数传给完整 `npm test`；完整回归单独运行 `npm --prefix desktop-app test`，避免同时执行生产构建或 Electron 重型检查。需要本机 Pipe/HTTPS 的用例须在允许该隔离本机监听的环境执行，保留原失败，不改断言或超时绕过。

真实 native 用例为 `desktop-app/tests/e2e/enterprise-native-task.e2e.ts`，显式开启 `DASWORK_ENTERPRISE_NATIVE_TASK_REAL_E2E=1`，并提供本机 Docker 路径和经 SHA 核对的 `DASWORK_E2E_NATIVE_CODEX_BIN`，生产构建完成后用 Playwright 单 worker 运行。本批 binary 版本与 SHA、实际测试 JAR、每次隔离项目及记录目录均在报告内；后台和桌面 fixture 不读取真实 Provider 凭据。预算沿原累计 CNY 1.00，付费调用/费用均为 0，不因新测试重置。

### 2026-10-13 任务冻结限额与调用占用证据

[本批报告](results/x01-task-execution-limits-20261013.json) 对应 V034、TaskExecutionLimitService 及真实 metadata 冻结接线。最终 11 项相关单元，分批去重 152 项真实 PG/HTTP/迁移检查通过；末轮受影响的限额/迁移/记账 43 项单独复跑。当前 JAR/V034 的真实 Electron/native/系统 safeStorage 用例和生产 Main/真实后台 Node 用例各 1 项通过，后者不能替代 native 验收。严格 E2E 类型及 lint 通过，29 个 Java 容器与两个隔离项目的容器/卷/网络独立确认无残留。

活动计时仍是包含准备/等待/UNKNOWN 的保守上界；缺权威关闭证据时不授权下一代次。PG 内部 generation/binding 夹具不授运行资格；真实端到端只验收新任务冻结限额、原拒绝、退出及重启保留。正向 PREPARED/native turn/binding、凭据采用、一次性 Provider 派发和全链仍未完成。未重复本批无生产代码改动的 Desktop 全量单元/构建，现有部署不升级；累计付费调用 0、费用 CNY 0.00，上限 CNY 1.00 不重置。

### 2026-10-13 提交时任务来源与并发证据

[本轮报告](results/x01-task-execution-commit-sources-20261013.json) 对应 V035、10 项真实 PG 来源/并发组件用例与 3 项真实迁移用例。最终 11 项相关 Java 单元，两批 167 项不同真实集成及当前 V035 的 Electron/native、生产 Main/真实后台两项端到端通过，无跳过。锁等待由 pg_stat_activity 的实际 Lock 状态核对，分别验证两种提交顺序；原限额、记账、HTTP、部署协调和旧迁移回归保留。第一轮 Provider/revision 夹具拆事务、第二轮请求夹具缺网关身份的原日志/XML/JAR 均保留，生产约束未降低。

严格 E2E 类型及修改 fixture scoped lint 通过；290 项源码/构建一致，33 个明确 Java 容器和两个端到端项目的容器/卷/网络独立确认无残留。Java 和 Desktop 生产代码未改，未重复 Desktop 全量单元/构建，数据库在隔离环境加载新增迁移。正向资格、PREPARED、原生 turn/binding、Key 采用、一次性 dispatch 和全链仍未验收；付费调用/费用为 0，原 CNY 1.00 上限不重置，现有部署未升级。

### 2026-10-14 首次准备事务与原回执证据

[本轮报告](results/x03-generation-preparation-20261014.json) 对应 V036、生产 DesktopGenerationPreparationService、无外部副作用的 GatewayCredentialIntentService 及 Main 私有 PREPARED 回执合同。13 项不同 Java 单元和 176 项不同真实集成全部通过，无跳过；新增 12 项实际 PG 组件和 2 项迁移用例覆盖原子完整来源、错资格作用域/选择拒绝、晚期回执回滚、实际并发 Lock、期限/退出、不得续租/激活/预留、升级保持和晚期 DDL 回滚。组件使用明确 `pg-component-fixture:no-runtime-attestation` 标记，不注册测试资格 bean，不计为可信正向运行资格。

当前完整 Desktop 2836 项通过、3 项原有跳过，发布合同 44、参考分析 10、原生 verifier 23 项通过；类型和严格 E2E 类型、构建通过，lint 0 错误/584 项既有警告。最初 sandbox Pipe/并行构建负载运行已按明确进程归属停止，exit 143 和原日志保留，不计通过；随后完整回归独立运行通过，断言和超时未降低。首三轮 PG 及新增单元夹具的失败 XML/源码/JAR/日志均保留，修复后复跑。

当前 V036/JAR 的真实 Electron/native/系统 safeStorage 用例和生产 Main/真实后台 Node 用例各 1 项通过；前者验证生产默认资格拒绝、原 owner/限额、退出与重启，后者不能替代原生验收。295 项源码/构建与快照哈希一致，33 个明确 Java 容器和两个实际项目的容器/卷/网络独立确认无残留。未升级现有部署、未自动提交或暂存。PREPARED 仅为准备结果，实际资格、凭据采用、turn/binding、一次性派发、权威关闭/恢复和全链仍未验收；付费调用/费用为 0，原 CNY 1.00 上限不重置，Goal 保持 active。

### 2026-10-14 准备阶段凭据交付证据

旧方案验证记录（已随旧实现删除，可从 Git 历史恢复） 对应 V037、原内部 GatewayCredentialService/GatewayBindingLeaseService 的准备阶段发行/领取接线及来源约束。13 项不同 Java 单元、三批去重 216 项真实集成全部通过，无跳过：定向 38、扩大回归 177、新增晚期来源 1。固定 LiteLLM 镜像上实际管理 Key，真实 PG 和加密 Redis 领取前后保持 PENDING binding/PREPARED 代次；原 15 项凭据回归保留，准备凭据 10 项、迁移 2 项新增。24 项凭据用例通过后仅追加并单独运行晚期来源用例，不宣称一次最终 25 项全量运行。账号版本在写入后变化使整个事务回滚，真实 Key create 请求计数为 0。首轮失败的日志/XML/源码/JAR 保留，修复后原断言及 V036 完整来源约束不降低。

严格 E2E 类型和修改 fixture lint 通过；Desktop 生产源码/构建未变，上一批全量单元、类型、lint、构建仅作历史覆盖，不计本批新执行。当前 V037/JAR 的真实 Electron/native/系统 safeStorage 和生产 Main/真实后台 Node 用例各 1 项通过，分别取证默认资格拒绝、owner/限额、退出隔离与重启查回；Node 不替代 native，内部 fixture 不签可信资格，也不替代真实凭据采用/turn/binding/dispatch 验收。298 项源码/构建与快照哈希一致；49 个明确 Java 容器、两个实际项目的容器/卷/网络独立确认无残留，无全局 prune。现有部署不升级、不自动暂存提交。未完成任务及 Goal 保持开放；付费调用 0、费用 CNY 0.00，原 CNY 1.00 累计上限不重置。

### 2026-10-14 签名准备凭据控制证据

[本批报告](results/x03-signed-native-credential-control-20261014.json) 对应 V038 固定 Desktop 签名 ISSUE/CLAIM、原结果/审计、资格与当前权限重验及可选实际 Key 管理/独立 Redis 工厂。本批 17 项不同 Java 单元、227 项不同真实集成通过，无跳过；严格 E2E 类型和修改夹具 lint 通过。当前 V038/JAR 的真实 Electron/native/系统 safeStorage 与生产 Main/真实后台 Node 各 1 项通过，仅验收默认资格拒绝、原 owner/限额及退出和重启，Node 不替代 native。307 项源码/构建哈希一致，53 个明确 Java 测试容器及两个实际项目独立确认无残留。 实际 HTTP 验证拒绝持久化、原挑战不可变、签名与 action/来源隔离、并发单次消费、审计回滚、注销、原 60 秒到期和配额；实际迁移验证升级/重复及晚期 DDL 完整回滚。普通结果不包含 Key，响应序列化单元验证有界一次性格式，不计作有资格公开领取验收。

真实 LiteLLM 只管理有限 Key，隔离模型指向不可用地址，未调用 Provider；实际配置组件不签发可信资格，也不替代 Main/native 采用。Desktop 生产源码/构建未变，上一批全量单元、类型、lint 和构建仅作历史覆盖。独立可信资格来源仍暂无，生产保持默认拒绝；原生 Main 凭据采用、可信 turn/binding、一次性 dispatch、权威关闭/恢复，以及诊断、激活、退役、页面和全链仍按完成条件开放。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整费用上界未合格；现有部署不升级、不自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

### 2026-10-14 Main 原凭据 ISSUE 接续

新增 [Main ISSUE 控制阶段报告](results/x03-main-credential-issue-control-20261014.json)，原始证据目录 `/private/tmp/dascowork-main-credential-control-20261014`。本轮定向单元 69 项通过；桌面全量 2849 项通过、3 项既有跳过，release/reference/native verifier 原检查均通过。Main/Renderer 类型、严格 E2E 类型、lint 和桌面构建通过；当前构建的真实 Electron/native/系统 safeStorage 与生产 Main/真实 Java/PG/Redis 各 1 项通过，两个实际 Compose 项目独立确认无残留。309 项源码/构建哈希一致。 首轮单元夹具、类型、socket 权限和并行检查下的既有超时日志保留，修复与复跑未改原断言或放宽生产约束。后台 Java 源码/JAR 沿已验证 V038 未改，本轮真实 E2E 重新运行当前桌面构建与实际后台；此前 227 项真实 Java 集成不是本轮新运行计数。独立可信资格来源仍暂无，生产保持默认拒绝；本轮未发送 CLAIM、未领取或采用 Key、未创建 turn 或授 dispatch。原生采用、可信 turn/binding、一次性派发、原授权与发送间崩溃恢复、权威关闭及下一代次恢复，诊断、激活、退役、页面和完整正向验收仍开放。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级现有部署、未自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

### 2026-10-14 Main 原 CLAIM 私有接收与零 turn 采用边界

Main 新增原 CLAIM 的私有签名发送和一次性 byte 接收层。原意图先交给保存回调，调用者仍须接入原持久拥有者，挑战沿 V038 固定 profile/action/path/source/hash/期限核对；一次签名 POST 之后，拒绝、丢响应、解析或本地消费失败只 GET 原 metadata，不重发签名或材料回调。当前尚未把 CLAIM 接入 owner 持久记录或 Renderer 入口，回调消费只说明本地 byte 消费，不证明 app-server 采用、资格、turn 或 dispatch；后续仍须连接原持久恢复及明确撤销/清理拥有者。

材料最多使用 4 KiB 缓冲；只有通过字段白名单和字节语法的非秘密 prefix 才进入 JSON.parse。原 operation、固定 no-store/no-cache/nosniff、严格 schema、UUID、19–259 字节 ASCII sk-、SHA-256 指纹和原生 300 秒期限逐项检查，未知/重复/转义字段拒绝。原准备/session/proof 权限期限单独控制接收和回调，Key 自身较晚的到期时间不能延长原权限。每个 stream chunk、完整材料缓冲及回调视图随后清零；退出、阻塞 stream、材料或权限过期、回调失败不能返回成功，不能把临时材料加入普通结果、日志或 Renderer。

当前生产 Main `EnterpriseNativeThreadHost` 与锁定 binary 的真实零 turn 探测确认：原 thread 在同一物理 host generation 中可 read，但普通 resume、更换 Provider 的 resume、unsubscribe 后的 resume 均返回 -32600/no rollout found；settings/update 返回成功响应，其生成协议仅支持模型等设置，不含 Provider/config 切换。不能通过假历史、额外 turn、重建原 thread 或改 app-server 掩盖这一边界。后续受控网关与凭据命令必须在创建 thread 前配置；现有目录/host 尚无可信配置和可认证的凭据通道，暂不消费真实 Key。该探测只观察锁定版本协议，不证明任何 Provider HTTP 或正向采用。

定向单元 97 项、Main/Renderer 类型、严格 E2E 与探测类型、完整 lint（0 error、584 项既有 warning）、桌面构建通过。当前构建的真实 Electron/native/系统 safeStorage 与 Main/真实 Java/PG/Redis 两项 E2E 通过；新增实际 CLAIM 签名默认资格拒绝、持久原结果、丢回应 GET-only、退出丢弃和本人新会话只读 metadata，材料回调为 0。两个实际 Compose 项目和临时探测 profile 已独立确认无残留。材料正向 byte 测试仅为单元中的合成材料，不替代可信资格、公开正向领取或 native 验收。原失败、冻结源码及完整回归结果见 [本轮 CLAIM 接收与协议边界报告](results/x03-main-credential-claim-receiver-20261014.json)。

本轮完整桌面回归随后通过 2882 项测试，保留 3 项既有跳过；原 release/reference/native verifier 分别通过 44/10/23 项。官方生成协议一致性、生产 runtime 边界扫描与锁定 app-server 的无凭据真实合同检查通过。311 项源码/构建哈希及 18 项源码快照一致，其中本轮保存 6 项变动快照；Java V038 测试 JAR、已部署 JAR 和锁定 native 均未改。此前 227 项真实 Java 集成仅为历史覆盖，不计作本轮新运行。

独立可信资格来源仍暂无，生产默认拒绝；Main 原领取的持久恢复、可信 bootstrap/原生采用、turn/binding、一次性派发、原授权与发送间恢复、权威关闭/下一代次、诊断/激活/退役/页面及全链仍开放。累计付费调用 0、费用 CNY 0.00，原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级现有部署、未自动暂存或提交，T08–T13、X01–X03 和 Goal 未完成。

### 2026-10-14 Main 原 CLAIM 持久记录与只读状态恢复

Main 原 CLAIM 现已接入加密 thread owner：发送前保存 UNCONFIRMED 原意图，材料交付前保存原 ACCEPTED 回执和 CONSUMING，回调完成后保存 CONSUMED；消费状态单向推进，原意图/回执不可替换，Key 不持久化。CONSUMED 只表示 Main 私有接收回调完成，不授运行资格、采用或 dispatch。落盘失败、失去回应、退出、原租约到期和崩溃遗留均保留 CLEANUP_REQUIRED，尚未实现真实网关撤销确认。私有 recipient 必须先确认受控 native 通道就绪，当前 Main 尚无生产 adapter，因此不会消费真实 Key。

新增受控 credentialStatus 只接受原 requestId/clientTaskId；本人当前正常会话只 GET 原 ISSUE/CLAIM 元数据，未知/外人操作拒绝，原 native history 缺失也不能重建 thread 或重复材料。领取保持 Main 私有，preload/IPC 无 CLAIM 入口。新会话可查询原结果，不能迁移原 session/instance 领取权。回执比较规范化字段顺序；新 CLAIM 必须先保存无回执的原意图，状态不可回退。

本轮针对性单元 122 项、桌面全量 2902 项通过，保留 3 项既有跳过。Main/Renderer 类型、严格 E2E 类型、lint（0 error、584 项既有 warning）、构建、协议与 runtime 边界检查通过。当前构建的真实 Electron/native/系统 safeStorage 与生产 Main/真实 Java/PG/Redis 两项 E2E 通过；两个项目独立确认无资源残留。新 journal 正向消费与故障恢复测试使用明确的组件夹具，不替代独立资格、真实 gateway/native 正向验收。原失败、修复、冻结源码和验收边界见 [本轮 CLAIM 持久恢复报告](results/x03-main-credential-claim-journal-20261014.json)。

独立可信资格来源仍暂无，生产默认拒绝；原 native 创建前的可信网关/凭据命令、实际采用与撤销/清理确认、turn/binding、一次性 dispatch、关闭及下一代恢复、诊断/激活/退役/页面及全链仍待完成。Java 源码和 V038/已部署 JAR 未改，此前 227 项 Java 集成仅为历史结果。累计付费调用 0、费用 CNY 0.00、原累计上限 CNY 1.00 不重置，完整在线费用上界尚未合格；未升级部署、未自动暂存/提交，T08–T13、X01–X03 和 Goal 未完成。

### 原生模型与凭据引用保护（V043）

`credential/NativeProviderCredentialIT` 使用真实 PG 验证显式原生来源关联、原 ACK 门槛、提交时的完整关联约束、取消与新增引用的并发互斥、晚到 ACK、不可逆引用封锁、未知原生退役依赖和 P05 只读登记数量。`gateway/NativeV1MigrationIT` 保留 V040→V041→V042 的历史检查，并验证 V042→V043 可重复升级、旧 operation/checksum 不变，以及既存原生 deployment 缺少来源关联时保留原记录、来源未知且退役受阻。浏览器 `ai-native-credential-read.spec.ts` 包含真实只读 HTTP 和明确标注的响应展示夹具；“已登记原生模型”数量不代表原生全量或运行引用覆盖。

这些检查不执行 Provider 推理或物理 credential DELETE；引用封锁不证明已占用的原 POST 不会迟到，直接 ACK 不证明所有服务进程采用。原生模型公共入口、完整引用/发送者静止证明、一次删除、实际退役/采用和有效企业授权验收仍需后续完成；内部注册进展见下节。


### 原生模型注册与一次发送（公共入口和采用尚未完成）

`gateway/NativeModelApiAdapterTest` 验证真实 TLS 单次发送、直接数据库 ACK 与 PROCESS_LOCAL 观察分离，以及模型/凭据/成本漂移、查询缺失/重复、丢失回包、事务和出口白名单边界。`gateway/NativeV1SourceContractIT` 用固定源码真实管理 API 验证不同价格部署并存及 input/output/cache-read 字段严格回读，同时保留无企业授权 Organization 403。运行方式与镜像限制见 [固定源码合同夹具](native-source-contract/README.md)。`model/NativeModelRegistrationIT` 使用真实 PG、公共命令/回执/outbox/worker 和注入 HTTP 故障，验证 V044 的唯一候选/规格、原发送占用、会话及恢复授权、丢回包、并发接管、取消/凭据封锁与晚到 ACK；占用后不提供重新发送，查回不能补 ACK 或启用模型。固定源码测试同时将该内部注册服务接到独立 LiteLLM DB/真实 HTTPS API。合成价格不算实际人民币扣费；M07/M11 公共来源入口、完整成本和实际采用仍未完成。

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NativeModelApiAdapterTest,NativeCredentialApiAdapterTest,NativeV1ContractsTest -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeModelRegistrationIT,AiOperationIT,NativeProviderCredentialIT,NativeV1MigrationIT,ModelRetirementMigrationIT,NativeV1SourceContractIT -Ddaswork.native.source=true verify
```

这条命令保留默认授权检查，不启用模拟企业授权，不调用 Provider。精确目标依赖/Rust 与有效授权 EB01–EB06 仍需另验。


### 原生模型目录公共合同（V045，部分完成）

M05/M06/M07/M09/M10/M11 需显式原生版本头。`NativeModelCatalogContractsTest` 检查独立 DTO 的严格字段/类型和旧 PRICE_V1 隔离；`NativeModelRegistrationIT` 增加 M07 原凭据映射、M11 价格/证据/操作同事务、回放、改价、丢回包、来源取消、提交撤权、审计失败回滚和数据库不可变约束。`AiCatalogIT`/迁移测试保留旧合同回归。固定源码双数据库服务用例现经过 M07/M11，再进入真实管理 API；`EnterpriseContractIT.aiNativeModelCatalog*` 另验证真实 HTTP 的严格版本/读取/权限及无来源拒绝。

前端 API/types 已提供六个原生方法；模型/价格产品页仍待接入。当前仅三类平坦 CNY 每 token 声明，目录与来源明确未核验，零值说明也不算实际免费证据；不代表完整成本冻结、实际采用、启用或企业预算验收。测试不推理、不修改企业授权检查。完整本轮结果见 `results/litellm-native-v1-model-catalog-20261016.json`。


### 原生管理公共 HTTP 正向合同

`gateway/NativeManagementPublicHttpIT` 独立启动真实 Spring 服务、业务/原生两个 PG 数据库、会话/交付两个 Redis，以及已构建的精确目标 LiteLLM 镜像。它经过真实 setup/login 和 P05→M07→M11 公共 HTTP，再经固定证书 HTTPS 写入原生 DB；不注入业务 mock 或授权 mock，不调用 Provider。传入的不可变镜像身份必须与实际容器一致，且容器内安装清单须严格通过。

```sh
cd management/backend
native_http_image_id=$(docker image inspect daswork/litellm-native-runtime:246c0e12-cost-replay-v1 --format '{{.Id}}')
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeManagementPublicHttpIT -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeManagementPublicHttpIT -Ddaswork.native.public-http=true \
  -Ddaswork.native.expected-image-id="$native_http_image_id" verify
```

可用 `-Ddaswork.native.public-http.image=<本地精确目标镜像>` 指定已构建镜像，仍须传入并核对对应 image ID。构建方式见 [目标运行时](../litellm-runtime/README.md)。默认普通测试不启动此 opt-in 集成；上述显式命令运行 1 项完整链。测试断言原 202 回执、协议分流、ACK 与采用分离、三项价格合成证据未核验、无旧 Java secret/价格项写入、无敏感值落入业务表/返回体/应用日志、未启用/未激活，以及无授权 Organization 403。本项不能替代浏览器正向链、实际人民币扣费、完整费用冻结、全服务采用或有效授权 EB01–EB06。结果见 [公共 HTTP 报告](results/litellm-native-v1-public-http-20261016.json)。


### 真实浏览器原生管理正向链

`ai-native-management-positive.spec.ts` 需要已构建的前端、Java 包、Docker、OpenSSL、Java keytool 和 [精确目标运行时镜像](../litellm-runtime/README.md)。独立 Compose override 仅在该 opt-in 用例使用，保留普通测试默认配置。原生 PG 使用 tmpfs，不增加持久卷；原生服务仅暴露内部网络，Java 通过固定证书 HTTPS 连接。真实表单完成 P05→M07→M11，实际模型调用次数为零。

```sh
cd management/frontend
native_browser_image_id=$(docker image inspect daswork/litellm-native-runtime:246c0e12-cost-replay-v1 --format '{{.Id}}')
MANAGEMENT_NATIVE_BROWSER=true \
MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID="$native_browser_image_id" \
pnpm exec playwright test tests/e2e/ai-native-management-positive.spec.ts --project=chromium
```

可另设 `MANAGEMENT_NATIVE_IMAGE` 指向按上述配方构建的镜像，仍须显式提供实际不可变 image ID；测试在启动前、容器启动后核对该身份，并严格核对容器安装清单。默认测试跳过该文件。每次使用全新原生数据库；若复用 worker 已有原生记录则明确拒绝，不清空或重用旧记录。报告只保留 list/JUnit 和独立的无秘密 `native-runtime-proof.json`，不生成会记录表单填充值的 HTML，trace/截图/video 关闭。夹具退出清理本次项目的容器、卷、网络和临时 CA/证书，第二清理边界仅处理该次运行的标签。

测试核对一次发送、合同头、原操作待核验状态、原生凭据加密、三项成本样本和未启用。Provider/模型初始草稿由真实 API 准备，其余三次提交来自浏览器。合成 CNY 输入不证明真实人民币计价；此用例不替代有效授权企业预算、全成本冻结、全部服务采用或真实 Desktop/app-server 验收。阶段证据见 [报告](results/litellm-native-v1-positive-browser-20261016.json)。


### 原生主体装配与无授权恢复

`NativeManagementConfigurationTest` 检查 CNY 下主体服务/绑定解析器装配、禁用时无需 TLS、不依赖执行 Key 交付运行时，以及缺失币种或 USD 时拒绝启动；`NativeProtocolJsonTest` 与 `NativeV1AdminAdapterTest` 检查实际公共序列化模块下的原生数字类型、18 位小数、大整数和严格解析。`NativeV1MigrationIT` 使用真实业务 PG 与明确的原生 API mock，覆盖一次发送、服务重建后的 UNKNOWN 查询、稳定身份、全部祖先及组织移动拒绝；不作为有效企业授权证据。

`NativeManagementPublicHttpIT` 的主体子项使用实际 Spring 生产 bean 和固定精确安装镜像的 HTTPS：Budget 真创建并核对周期，Organization 无授权仍 403，UNKNOWN 恢复只查询原结果；通过原生访问日志、原生/业务独立 PG 验证仅一次创建、原金额/重置/发送版本保持、无执行 Key。此子项是内部服务验证；公共管理 HTTP 仍覆盖 P05→M07→M11，不宣称主体公共 API 或 Key 生命周期已迁移。

```sh
cd management/backend
native_subject_image_id=$(docker image inspect daswork/litellm-native-runtime:246c0e12-cost-replay-v1 --format '{{.Id}}')
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeV1AdminAdapterTest,NativeProtocolJsonTest,NativeManagementConfigurationTest,NativeModelApiAdapterTest,NativeModelCatalogContractsTest,AiJsonTest,NativeV1ContractsTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test=NativeManagementPublicHttpIT,NativeV1MigrationIT,NativeModelRegistrationIT,EnterpriseContractIT \
  -Ddaswork.native.public-http=true -Ddaswork.native.expected-image-id="$native_subject_image_id" verify
```

主体装配复用 `enterprise.ai.native-management.*`，同时必须显式配置 `enterprise.ai.settlement-currency=CNY`；这些装配开关不表示已具备有效企业授权、已采用模型或可以签发执行 Key。阶段结果见 [报告](results/litellm-native-v1-subject-assembly-20261016.json)。


### 执行 Key 原生合同回归

`NativeExecutionCredentialIT` 为每例创建实际隔离业务 PG，先迁移 V001–V046，再以真实迁移器应用 V047 并升级至 V054，并使用实际加密 Redis 交付副本。原生主体、Provider 凭据和执行 Key API 明确注入 mock；原生活动模型/价格来自合成夹具，不代表模型可用、成本完整或有效企业授权。覆盖旧合同及缺少原生绑定直接拒绝、晚期 DDL 回滚、完整祖先与来源快照、一次发送、一次领取、组织/价格/来源变化拒绝，以及原快照撤销和 UNKNOWN 不重发。

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeV1AdminAdapterTest,NativeProtocolJsonTest,NativeManagementConfigurationTest,NativeModelApiAdapterTest,NativeModelCatalogContractsTest,AiJsonTest,NativeV1ContractsTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeExecutionCredentialIT,GatewayNativeCredentialMigrationIT,DesktopGenerationPreparationIT,DesktopPreparedCredentialMigrationIT,DesktopCredentialMigrationIT,NativeV1MigrationIT,EnterpriseContractIT#signedGenerationDenialIsDurableImmutableOwnerScopedAndGrantsNothing+generationAuditFailureRollsBackRefusalAndConsumptionTogether+signedCredentialIssueAndClaimRefusalsAreDurableOwnerScopedAndNeverContainMaterial+credentialAuditFailureRollsBackOriginalRefusalAndSignatureTogether+credentialInvalidSignatureChangedPreparationActionAndExtraFieldsCannotConsume+concurrentCredentialSignatureCreatesOneOriginalRefusalOnly+credentialOriginalSessionRevocationCannotIssueOrConsumeItsChallenge' \
  -Dfailsafe.failIfNoSpecifiedTests=false verify
```

旧 Key 合同测试 `GatewayNativeCredentialIT`、`LiteLlmNativeKeyIT` 已随运行分支删除。原生 Key 使用 `enterprise.ai.native-credential.*` 的固定证书管理通道与隔离交付 Redis，并由 `enterprise.ai.native-management.*` 装配受信解析器；缺失原生映射/价格/主体或网关归属时拒绝。原生 UNKNOWN 查回及原快照撤销/清理继续验证，不再按旧合同分流。此阶段不证明真实 Main/client/app-server、全服务采用、完整 CNY 费用或 EB01–EB06。既有阶段证据见 [报告](results/litellm-native-v1-execution-key-contract-20261016.json)。


### 原生主体公共工作流

`NativeSubjectManagementContractsTest` 验证明确动作、精确金额字符串、零值差异、严格原生版本及禁止客户端注入预算身份/消费/周期。`NativeV1MigrationIT` 新增公共业务服务的实际 PG 用例，使用明确原生 API mock 验证原受理回放无 I/O（包括后续关闭管理通道）、查询恢复不发送后续步骤、通道禁用后只读、失权/业务账号停用、并发单次发送和审计原子回滚。mock 不作为企业许可或正式预算验收。`EnterpriseContractIT#aiNativeSubjectHttpKeepsReadOnlyRecoverySeparateFromManagementAndWebAuthority` 使用真实 HTTP/PG/Redis 验证版本头、严格参数、通道未配置、Web/Desktop 互斥、员工/部门管理员拒绝及失效会话。

`NativeManagementPublicHttpIT` 的主体子项已从内部调用改为真实公共 HTTP：通过版本头和管理员 Web 会话计划/初始化/核对同一主体，实际固定 LiteLLM 创建一个 Budget，Organization 原授权检查仍拒绝。只读核对及命令回放不再创建 Organization；原访问日志、独立业务/原生 PG、原发送版本及无执行 Key 逐项验证。它不替代企业预算正向验收或浏览器页面。

复跑采用前述精确镜像与 `daswork.native.expected-image-id`，单元选择增加 `NativeSubjectManagementContractsTest`，集成选择 `NativeV1MigrationIT,NativeManagementPublicHttpIT`。原始 XML/日志、失败与修复、最终独立计数和实际资源核对见 [阶段报告](results/litellm-native-v1-subject-public-workflow-20261016.json)。

本轮 81 项不同场景全部通过：28 项单元、18 项主体/迁移 PG、26 项执行 Key、8 项真实公共 HTTP 权限及 1 条固定目标运行时 HTTP 链，含 13 项新增用例。两轮测试创建的 16 个容器、10 个卷和 1 个网络均逐一核对回收。后续影响回归包含 `NativeExecutionCredentialIT` 及上述 `EnterpriseContractIT` 新增权限场景和既有原生目录/凭据、会话隔离用例；这些开发验证不替代有效企业授权验收。


### 当前原生预算只读合同

`NativeBudgetQueryIT` 使用实际 PostgreSQL 和全部生产迁移；原生 API 明确 Mockito 模拟，用于隔离验证权限、完整祖先、原始金额精度、无来源不回退、无 Java 金额写入、周期/币种缺口和读期间调岗/部门移动/失权/撤销。它不证明授权企业预算执行。`EnterpriseContractIT#nativeBudget*` 通过真实 Spring HTTP/PG/Redis 验证精确版本头/方法/路径、部门范围、员工/桌面拒绝及历史/重复/未知参数拒绝。`NativeManagementPublicHttpIT` 在原固定安装镜像的公共写入链后读取当前企业预算，实际 Organization 因无授权仍未就绪，查询保持 UNKNOWN，不回退已初始化的 100.01，也不新建或重发任何原生资源。

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=NativeV1ContractsTest,NativeV1AdminAdapterTest,NativeSubjectManagementContractsTest,NativeManagementConfigurationTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeBudgetQueryIT,EnterpriseContractIT#nativeBudget*+aiReceiptsRequireServerWebAudienceAndPreserveLegacyWebSessions+aiReadPreviewAndRecoveryRejectOtherRolesAndInternalRoutesNeverUseWebFallback+aiNativeSubjectHttpKeepsReadOnlyRecoverySeparateFromManagementAndWebAuthority,NativeManagementPublicHttpIT' \
  -Ddaswork.native.public-http=true \
  -Ddaswork.native.expected-image-id=sha256:d28bef044eefe86d97ea3ffa3669e62ca15e2dd063ad63497864b4a10195ef12 verify
```

需先按前述说明构建并核验精确目标镜像。生产响应无权数据和未核验币种的处理见 [T01 只读合同](../../docs/specs/litellm-a04-t01-contract-checklist.md#26-当前原生预算只读查询)。本轮范围、实际 XML 测试数、资源回收与剩余工作见 [阶段报告](results/litellm-native-v1-budget-read-20261016.json)。


## 当前预算只读页面

`/admin/budgets` 使用当前原生预算合同；不提供写入、历史月份或原生 ID 输入。浏览器用例的前两项直接查询真实 Java/PG 后端，原生管理通道关闭时保持 UNKNOWN；其余预算用例明确为页面响应夹具，验证精度、零/不限额/未知、移动宽度、503 保留、409 清除重查、404/403/401 停止和对象迟到响应。它们不验证有效授权企业预算执行。复现需先按前述说明构建后端 JAR，随后：

```sh
cd management/frontend
pnpm test:typecheck
pnpm test:unit
pnpm lint
pnpm build:prod
MANAGEMENT_NATIVE_BROWSER=true pnpm exec playwright test tests/e2e/ai-native-budget-read.spec.ts tests/e2e/ai-native-model-read.spec.ts --project=chromium
```

Playwright 使用随机项目/测试标签和临时服务凭据，清理仅限自身标签；关闭 HTML、trace、视频和自动截图，避免记录登录凭据。真实预算权限/未知层与合成页面状态分开报告，既有模型原生只读页同时回归。当前结果见 [页面阶段报告](results/litellm-native-v1-budget-ui-20261016.json)；此前后端 51 项证据仍在 [API 阶段报告](results/litellm-native-v1-budget-read-20261016.json)，不冒充本轮重跑。


## 原生主体初始化页面

`/admin/native-subjects` 仅供当前正常、已激活的企业管理员使用。原生关联只读；计划、明确初始化、只读核对及当前预算分别展示。控制器不保留 POST 回调，结果不明只查原编号；404 不开启重发。真实管理通道关闭及部门管理员权限用例直连隔离后端；已知金额、步骤变更、未知回执、详情 404/403 使用显式页面响应夹具。固定原生运行时单独一条浏览器链，不替换 HTTP 响应或授权校验，明确保留 Organization 403，不当作企业预算执行验收。

在前述独立后端 JAR、固定镜像与已构建前端准备好之后执行：

```sh
cd management/frontend
pnpm test:typecheck
pnpm test:unit
pnpm lint
pnpm build:prod
MANAGEMENT_NATIVE_BROWSER=true pnpm exec playwright test tests/e2e/ai-native-subjects.spec.ts tests/e2e/ai-native-budget-read.spec.ts tests/e2e/ai-native-model-read.spec.ts --project=chromium --max-failures=1
MANAGEMENT_NATIVE_BROWSER=true MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID=sha256:d28bef044eefe86d97ea3ffa3669e62ca15e2dd063ad63497864b4a10195ef12 pnpm exec playwright test tests/e2e/ai-native-subject-positive.spec.ts --project=chromium --max-failures=1
```

原生链需要 JDK21 `keytool` 和 OpenSSL。两个命令分别归档报告，避免后者覆盖前者；使用随机、带本轮标签的 Compose 项目和 TLS 临时目录，仅清理自身资源。保持关闭 HTML、trace、视频和自动截图。镜像包含已披露的成本重放补丁，安装清单仍核验固定 core 1.106.0、enterprise 0.1.76、200 项发行包及提交；运行时证明和原步骤事实见 [主体页面报告](results/litellm-native-v1-subject-ui-20261016.json)。原有后端阶段报告只作历史证据，不计作本轮重跑。


## 当前原生预算调整后端

`NativeBudgetManagementContractsTest` 验证严格版本/金额/动作，`NativeV1AdminAdapterTest` 验证单次实体更新只含 ID+max_budget、精度和已过周期拒绝。`NativeBudgetAdjustmentIT` 使用实际 PostgreSQL/全部迁移/命令/审计/outbox，明确模拟原生 API 与在线会话查询；PG 中的会话/权限、原意图、租约和发送占用是真实约束。覆盖直接 ACK 与观察分离、丢回执/404/租约过期不重发、取消未发送后新命令、并发、组织及实际路径变化、失权、周期/消费保留、数据库绕过拒绝、审计回滚、重复迁移和版本化 HTTP。HTTP 为 standalone MockMvc，不能代替真实服务认证全链；不是 EB04 有效授权验收。

```bash
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  '-Dtest=NativeBudgetManagementContractsTest,NativeV1AdminAdapterTest,NativeV1ContractsTest,NativeProtocolJsonTest,NativeManagementConfigurationTest' \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeBudgetAdjustmentIT,NativeBudgetQueryIT,AiOperationIT,NativeModelRegistrationIT,NativeV1MigrationIT,NativeProviderCredentialIT' verify
```

当前全服务缓存采用与人民币依据未知，操作保持 RECOVERY_REQUIRED，不对开发测试贴正式企业预算通过标签。阶段结果、首轮失败及修复见 [调整后端报告](results/litellm-native-v1-budget-adjustment-20261016.json)。


`EnterpriseContractIT#nativeBudgetAdjustment*` 另经真实 Spring HTTP/PostgreSQL/Redis 验证当前企业管理员 Web、员工/部门管理员/Desktop/旧会话拒绝、严格 DTO 和无映射拒绝；未连接原生企业网关，也未通过真实 HTTP 成功调额。本轮共 195 项不同用例通过：45 项单元、143 项 PG 集成及 7 项真实 HTTP，含 53 项新增；重复单元运行不重复计数。首轮 SQL 失败、测试预期修正和 HTTP 旧迁移断言均保留原记录。


## 当前原生预算调额页面

正常企业管理员通过当前业务对象读取控制版本、预览并明确确认调额。部门管理员仍只读。浏览器正向写入/未知/404/409/恢复使用明确响应夹具，不能当作正式企业预算通过；真实隔离服务同时回归未就绪、身份/组织范围与原查询链。原有后端测试不计为本轮重跑。

```sh
cd management/frontend
pnpm test:typecheck
pnpm test:unit
pnpm lint
pnpm build:prod
MANAGEMENT_NATIVE_BROWSER=true pnpm exec playwright test tests/e2e/ai-native-budget-adjustment.spec.ts tests/e2e/ai-native-budget-read.spec.ts tests/e2e/ai-native-subjects.spec.ts tests/e2e/ai-native-model-read.spec.ts --project=chromium --max-failures=1
```

保持 HTML/trace/视频/自动截图关闭，使用独立随机 Compose 项目和本轮标签清理。本轮 77 项单元与 20 项浏览器测试均通过，含 20 项新增用例；lint、应用/测试类型和生产构建通过。金额字符串、错误合同/回执、404 不重发、版本变化重新确认、来源 503 保留原编号及顶部原进度导航见 [调额页面报告](results/litellm-native-v1-budget-adjustment-ui-20261016.json)。当前企业授权、CNY 全费用与全部执行缓存采用尚未验收。


## 真实原生首请求签名确认协议夹具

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


### 原生凭据网关归属

新 `LITELLM_NATIVE_V1` 凭据在创建意图前需要受控主机配置 `enterprise.ai.native-credential.gateway-service-id`。该服务必须已通过主机运维入口登记为 LIVE 的独立 mTLS 网关身份；不提供面向员工、Main 或模型请求的登记/指定归属接口。运行时复用 `enterprise.ai.native-credential.admin-origin` 和 `enterprise.ai.native-credential.admin-certificate-sha256`，将精确值与原服务/网关一同冻结。更换任一值后不能继续使用原凭据，历史缺失归属的凭据也不会从首次请求或当前配置自动补写；只读历史元数据不因此获得调用权限。

`NativeExecutionCredentialIT` 与 `NativeTurnActivationIT` 使用实际隔离 PG，覆盖同事务冻结/回滚、签发与领取、原证书撤销后的精确清理、历史无归属拒绝及跨网关暂扣拒绝；原生 API、价格和运行资格仍是明确夹具。`GatewayRequestHoldIT` 保留原认证异常阻断回归。该配置不发行独立运行端资格、不证明原生进程来源，也不接通首次无效 Key 的失败路由。完整命令、结果及 V052→V053 迁移证据见[阶段报告](results/litellm-native-credential-gateway-owner-20261016.json)。


### 2026-10-16 首次已知 Key 认证失败、无 hold 的持久拒绝

`GatewayRequestHoldControllerTest` 验证凭据级拒绝路由的严格有界 schema、认证入口和脱敏；`NativeTurnActivationIT` 使用实际 PG 及物理 mTLS 验证无 Authority/无 hold 时原网关拒绝、未知/跨网关拒绝、已撤销 Key 仍可拒绝、重复回执、并发占用及晚期事务回滚。`NativeExecutionCredentialIT` 使用实际 PG/加密 Redis 验证同 generation 新意图/签发/领取阻断和原 Key 精确清理；`GatewayServiceHttpIT` 核对真实 Web、部署与网关连接器隔离。

V054 只追加拒绝记录和发送/交付保护，不提供认证成功、turn 归属或独立运行资格；原生 API、价格和资格仍是明确夹具。独立 PG 另验证 V053→V054、重复迁移及晚期 DDL 完整回滚。生产 LiteLLM hook、真实员工全链及正式企业授权不在本轮通过范围。命令、结果、原始日志和逐资源清理证据见[阶段报告](results/litellm-native-credential-authentication-failure-20261016.json)；付费推理 0 / CNY0.00，原 CNY1.00 上限保持。


### 2026-10-16：固定 LiteLLM 原生认证异常 hook（开发组件）

新增项目自有 ASGI 包与可选派生镜像入口：保留原生启动/认证/预算/企业授权检查，在原生配置加载后注册首位回调。只从实际单个 Bearer Authorization 值计算摘要；正文、metadata 或原生归一化 `api_key` 不能替代实际 Key。实际请求内的认证异常先关闭后续发送，再通过物理 mTLS、CA/主机名及原服务证书固定提交凭据级拒绝；只发送 schemaVersion 和摘要，原 task/generation 由 Java 保留映射决定。同一请求并发失败回调共用原控制请求；HTTP 400 `NATIVE_AUTHENTICATION_TERMINATED` 终止原生 401 刷新重放，SSE 终止事件后不转发后续数据。

固定目标 core 1.106.0 / enterprise 0.1.76 中的原生启动、HTTP 认证、回调及 Router 本地合成 401 已验证；配置重试和 fallback 后仅发送一次本地 Provider 请求。mTLS 回执和正向 admission 仍为明确测试夹具，不能视为真实 Java/PG 或生产运行资格。控制端不可用时中断本次调用，但不伪造持久拒绝；跨 worker/generation 的不确定结果仍须与生产 admission 联验。

本组件的生产 admission 默认拒绝。独立运行端来源、正常首请求确认/发送、已知 Key 的实际签发/过期/撤销、全部流式时序、其他模型入口限制及 Main/native 完整链尚未接通；正式企业授权、CNY 定价/预算验收仍开放。没有部署、暂存或提交，没有改 Codex core/app-server、固定参考源码或授权检查；付费推理仍为 0 / CNY0.00，原累计上限 CNY1.00 不重置。使用及边界见[组件说明](../litellm-runtime/native-policy-v1/README.md)，命令、失败记录与最终结果见[阶段报告](results/litellm-native-authentication-hook-20261016.json)。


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


### 签名代次封禁与 Main 原生结果回执（2026-10-17，后端阶段）

首期仍按用户确认的 `TRUSTED_MAIN_V1` 执行业务控制，独立设备/进程证明与客户端系统服务延期；`runtimeQualified=false`、`processGeneration=null`，Main 签名只证明当前登记业务实例持有私钥。会话、永久任务归属、组织/模型权限、凭据/租约、非金额限额及原生预算检查继续保留。

新增 Java 签名生命周期合同 `DESKTOP_GENERATION_LIFECYCLE_V1`：`STOP` 记录原任务/代次的单向封禁，`NATIVE_TERMINAL` 保存 Main 报告的原 native thread/turn 与 COMPLETED/FAILED/INTERRUPTED。操作绑定原准备编号、完整原意图、当前会话及登记实例，挑战限时 60 秒且每会话最多 8 个待签名请求；签名只消费一次，重复或丢失响应后 GET 原操作，不更换意图或另建执行。停止允许当前永久所有者在模型授权撤回后收紧旧权限；原生结果必须来自原准备会话/实例。尚未激活的失败 turn 可记录为 MAIN_REPORT，不能补造网关激活或独立证明。

V056 将封禁回执与原签名消费、未发送 hold 的 CANCELLED、已领取发送权的 UNKNOWN 及审计写在同一事务中。网关新观察/确认/发送领取和原生凭据 ISSUE/交付写入均拒绝该代次；凭据撤销与原元数据查询继续可用。停止与领取并发时，以原领取事务的先后为准：先领取的请求保留一次发送占用及 UNKNOWN，不能从停止回执推导上游未发送。UPSTREAM_FINISHED 仍不能清除累计/未决占用。

回执 `fenceRecorded` 仅表示该原操作的封禁已记录；原生结果来源明确为 MAIN_REPORT，任务闭合 UNCONFIRMED、上游停止 UNKNOWN、费用结算 UNKNOWN。此阶段保留 task/generation 原状态与累计时间/次数，不自动 CLOSED、不释放未决调用、不开放新代次。**当前 Main/员工停止流程尚未自动调用本合同，后续须接线与同次联合验证；不能据此宣称桌面停止全链或任务终态已完成。** 没有新增 A11、正文归档或金额账本，没有修改 Codex core/app-server/rollout-trace、固定参考或企业授权校验；有效企业授权、受限业务 Key 正向全链、正式 CNY/预算与发布门禁继续开放。

验证命令、夹具边界、早期失败及回收记录见[后端生命周期报告](results/litellm-native-generation-lifecycle-20261017.json)。付费推理累计 0 / CNY0.00，原累计上限 CNY1.00 不重置；没有部署、暂存或提交。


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


### 2026-10-17：Main 原连接的纯文本活动核对

首期继续采用 TRUSTED_MAIN_V1，独立设备/进程证明与客户端系统服务延期；Main 签名仅证明已注册业务私钥持有，runtimeQualified=false、processGeneration=null。认证异常中断，Codex core/app-server/rollout-trace 与 LiteLLM 企业授权校验保持。

Main 在原生已知终态返回前，使用原活动连接只读核对原 thread 元数据、完整 turn 分页、后台终端及再次元数据。原生 turn/start 的设置通知仅在模型、Provider、隔离目录、审批 never 与只读/无网络沙箱逐项匹配 Main 本次指定值时接纳，其他设置变化保持未知。当前只接纳原隔离 thread 的唯一 turn、完整纯文本 item、idle 且无选中环境/父线程/分叉的记录；订阅中观察到的 item 必须全部出现在同一完整记录里。工具/命令/MCP/协作者、压缩/回退、额外 turn、缺页、重复/缺失 item、后台终端、失去当前业务资格或核对期间活动变化，均保留活动证据缺失，不生成“空列表即闭合”的结论。

通过核对后，Main 将 `MAIN_NATIVE_TEXT_ACTIVITY_V1` 的原 thread/turn、已知终态、item 计数及仅含 ID/类型的 SHA-256 摘要，与原终态一起原子写入加密 owner journal；不保存原生正文、工具参数/输出或 API Key，也不增加 Renderer 原始 RPC 或模型请求采集链。已存证据不可改写或移除，错误 turn/UNKNOWN 不可晋升；读取失败不重开 turn、不重试推理，原终态仍按实际结果记录。

**此记录仅是后续业务闭合的前置材料。** 目前未提交新的服务端闭合签名/回执，未关闭 PG 代次/计时，未释放未知发送、失败或金额占用，也未开放后续代次。还需将原生命周期回执、实际激活/凭据交付、未决调用与工具冲突一起在服务端核对，再实现明确用户输入触发的下一代次和跨代次累计限额。后台列表为空本身不能证明远端/脱离进程的副作用已停止，Provider 停止及费用结算继续 UNKNOWN。成功受限业务 Key、Main/Java/LiteLLM 同次正常调用、有效企业授权下 CNY 预算，以及工作区/附件/审批和发布门禁仍未验收；A11 延期、AT-PIPE/AT-BUNDLE 门禁保持。

本轮测试、真实原生验证的夹具范围、清理及累计 0 次付费调用 / CNY0.00（原 CNY1.00 上限未重置）见[Main 活动核对报告](results/litellm-native-main-activity-20261017.json)。


### 2026-10-17：纯文本代次闭合集成检查

新增 `DesktopGenerationClosureProofTest`、`DesktopGenerationClosureMigrationIT` 和 `NativeTurnActivationIT#businessClosure*`。使用真实隔离 PostgreSQL 检查 V056→V057 升级/重复/DDL 回滚、规范签名、原凭据领取/激活/发送来源、计时冻结、累计占用保留、并发/重放、不可变拒绝、原回执 GET，以及审计/提交前撤权时全事务回滚。活动摘要是明确的 Main 元数据夹具，未调用真实 Main 闭合或企业 LiteLLM，不代表生产授权或预算验收。

在 `management/backend` 运行：

```sh
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=DesktopGenerationClosureProofTest,DesktopGenerationLifecycleProofTest,TaskExecutionLimitServiceTest -Dsurefire.failIfNoSpecifiedTests=false '-Dit.test=DesktopGenerationClosureMigrationIT,NativeTurnActivationIT#businessClosure*' -Dfailsafe.failIfNoSpecifiedTests=false verify
```

同时按改动影响回归 TaskExecutionLimitIT、DesktopGenerationPreparationIT 和原生命周期/业务准入/激活场景。命令、来源哈希、失败修复和资源回收见 [服务端闭合报告](results/litellm-native-generation-closure-20261017.json)。累计付费调用保持 0 / CNY0.00，原 CNY1.00 累计上限未重置。


### 2026-10-17：Main 闭合接入验证

`EnterpriseGenerationClosure.test.ts`、Main identity/TaskService/owner journal、shared/UI 用例覆盖规范签名、原终态与活动绑定、先落盘再挑战、一次提交、丢回执/重启 GET、不可变拒绝、旧更新保护、全局操作编号碰撞及脱敏状态。桌面基线包括完整 unit、串行真实 Git、release/reference/verifier 合同、lint、类型检查与构建。

`node desktop-app/scripts/verify-enterprise-native-chat.mjs` 在构建后运行真实 Electron/Main/固定原生进程，闭合回执使用明确本地权威夹具，成功场景故意丢回执后只 GET。`NativeTurnActivationIT#businessActualMainReportsNativeTerminalToJava` 开启既有 `daswork.native.desktop-java-terminal=true` 后使用实际 Java HTTP/PG；成功文本的原推理凭据仍是夹具，实际闭合必须得到不可变 SOURCE_UNAVAILABLE 拒绝并保持 OPEN/READY/PREPARED，认证错误/错 turn 无闭合意图。与原服务端 businessClosure 场景回归核对，不计 LiteLLM/企业授权/CNY 验收。

具体命令、来源摘要、测试结果、夹具范围、资源清理及累计付费 CNY0.00 / 原累计上限 CNY1.00 见 [Main 闭合验证报告](results/litellm-native-main-closure-20261017.json)。

### 2026-10-17 后续代次准备回归

`NativeTurnActivationIT` 的 `businessContinuation*` 用例覆盖同一任务两代准备/真实 PG 激活/闭合、原冻结累计限制、当前会话/模型撤权、并发、失败回滚、原 HTTP 回执与重放、跳代和旧 turn/凭据拒绝。`DesktopGenerationContinuationMigrationIT` 验证 V057 到 V058、重复迁移和失败时所有函数/约束/索引/迁移记录的原子回滚。测试使用隔离 PostgreSQL/Testcontainers；原生 Key、价格和活动来源是明确夹具，不启动付费推理、不替代正式企业验收。

在 `management/backend` 可运行：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest=DesktopGenerationProofTest,TaskExecutionLimitServiceTest \
  -Dsurefire.failIfNoSpecifiedTests=false \
  '-Dit.test=NativeTurnActivationIT#businessContinuation*,DesktopGenerationContinuationMigrationIT' \
  -Dfailsafe.failIfNoSpecifiedTests=false verify
```

Desktop 的 Main 合同测试覆盖后续回执必须匹配签名上一代及原版本、缺前代闭合字段拒绝、POST 丢回执后只查原 GET；完整 lint/typecheck/test/build 仍按仓库基线执行。本阶段未接入员工后续输入与原生多代执行，不能凭服务端/合同测试关闭该验收项。真实受限 Key、企业授权/CNY、工作区/审批及发布门禁继续开放。[本轮验证报告](results/litellm-native-generation-continuation-20261017.json) 区分已验证组件、夹具与未完成项。

### 2026-10-17 Main 多轮 owner 校验

`EnterpriseTaskService.test.ts` 的新增用例通过原单轮工作流夹具形成闭合来源，再验证追问原子追加、同编号回放与异内容拒绝、并发唯一追加、全 owner 编号预留、旧快照保留、配置先意图后回执、所有权/网关范围、第二/第三轮连续闭合记录和本轮 authVersion 选择。新记录不触发第二次签名、Key 发放、原生 thread 或 turn。旧桌面/原生兼容回归与新增多轮单元测试分别记录。

这是 Main 持久化前置验证，不证明实际第二轮原生执行或真实受限业务 Key/CNY 企业预算；生产续聊编排、独立通道/进程缓存、原 thread 恢复及员工入口继续开发。测试失败、修复和最终来源摘要见 [验证记录](results/litellm-native-chat-continuation-owner-20261017.json)。

### 2026-10-17 原生纯文本历史快照

新增 Main 私有快照的 digest/计数/编号/类型/排序/观察子集校验与原子终态保存测试。原闭合快照用于完整升序历史核对；覆盖原轮篡改、工具/额外轮次/分页、上下文失效、读失败不重试，以及当前终态加原历史的纯文本活动采集。快照仅保存元数据，不含原提问/回答正文，不能当作正文完整性或独立进程证明。

真实 Electron/固定原生的现有单轮场景增加加密 owner 中快照持久化、原 V1 摘要复算和只读回放不变断言。两轮匹配仅是单元夹具；生产 resume、员工第二轮、真实受限业务 Key 和企业授权预算尚未验收。初次本地编辑/沙箱失败、修复与最终验证范围见 [报告](results/litellm-native-text-history-20261017.json)。

### 2026-10-17 原 thread 的新进程/凭据缓存恢复

新增 `node desktop-app/scripts/verify-enterprise-native-resume.mjs`（从仓库根目录执行；需 desktop 依赖、固定原生包、POSIX 和 openssl）。独立本地 TLS fixture 使用临时 CA 签发服务器证书并保留认证，直接运行生产 Main native host/helper 和固定原生进程。同 thread 三轮断言包含：完整前文、三枚不同测试 Key/cache、每缓存一次 turn、恢复不发推理、原配置不变/不创建新 home、旧进程回收，以及 registry 重启后的冷读连接先关闭再恢复；最终全部进程和监听回收。

恢复单元测试覆盖输入范围、并发唯一胜出、失效上下文、已知旧快照、未知回执 tombstone、禁止原缓存第二次 turn、读取串行以及固定原目录 local 环境的 ID/cwd/root/额外字段核对。实际闭合链选择与业务授权仍是夹具；TaskService/员工续聊、真实 Java/LiteLLM 业务 Key、CNY 预算、工作区工具和发布门禁未验收。各次早期失败、临时元数据诊断与最终无诊断包装验证见 [报告](results/litellm-native-thread-resume-20261017.json)。

### 2026-10-17 Main 同任务三轮编排

新增 `node desktop-app/scripts/verify-enterprise-native-chat-continuation.mjs`（仓库根目录执行；需 desktop 依赖、固定原生包、POSIX 与 openssl）。它直接运行生产 TaskService/identity/catalog/owner journal/native host/helper 与固定原生进程，经过真实本地 HTTP/TLS 夹具完成三次签名准备、领取、首请求确认和原闭合回执恢复。断言同任务/thread、每轮不同 Key、全部前文、旧进程退出、原请求重放零副作用和旧前驱拒绝。

业务账号/权限/任务/Key/预算及 Provider 响应为明确网络夹具；codec 只编码，不代替独立真实 Electron safeStorage/单轮界面回归。脚本不接员工追问 IPC/UI，不证明 Java/PG/LiteLLM 业务 Key 或正式企业预算。Main 单元覆盖三轮操作映射、只读重放/重启、并发、未知配置/恢复、旧记录缺快照、任务版本变化、会话失效、当前轮停止及各数组容量边界。首次真实联验漏做显式模型选择而拒绝，补齐后通过；早期回归失败与修复也保留。详见 [阶段报告](results/litellm-native-chat-taskservice-20261017.json)。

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

## 原生模型精确删除接口合同

2026-10-17 新增原 deployment 精确删除及回执丢失只读恢复；这只是底层接口合同，持久删除占用/引用排空/原生退役 worker 与公开退役入口仍待完成。目标测试使用固定 core 1.106.0 / enterprise 0.1.76 安装镜像及已披露成本重放补丁，保留企业授权检查，使用隔离 PG/TLS、合成凭据与价格，无 Provider 推理。

从 `management/backend/` 执行，需 Java 21、Docker 和已按 `management/litellm-runtime/` 构建的固定镜像：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NativeModelApiAdapterTest,NativeCredentialApiAdapterTest,NativeModelCostApiAdapterTest -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeV1SourceContractIT,NativeModelRegistrationIT,ModelRetirementMigrationIT -Dfailsafe.failIfNoSpecifiedTests=false -Ddaswork.native.source=true -Ddaswork.native.target-runtime=true -Ddaswork.native.cost-replay-patch=true verify
```

`NativeModelApiAdapterTest` 注入真实 TLS 下的错 ID/配置漂移、回执丢失、认证错误和规范/非规范不可见结果。`NativeV1SourceContractIT` 的同路由双部署用例核对原 ID 删除、后继 ID 及实际有效成本保留、原生数据库行与本进程可见性；GET 的 `NOT_VISIBLE` 不作为数据库删除/全 worker 静止证明。完整结果见 [验证报告](results/litellm-native-model-delete-20261017.json)。

## 原生模型退役引用与并发保护

2026-10-17：V059 扩展当前原生引用 census 和 READ COMMITTED 根锁/提交门禁；不新增 DELETE 权限或原生退役 worker。使用 Java 21、Docker 与隔离 PostgreSQL，无 LiteLLM/Provider 调用。外部原生元数据与 ACK 为明确夹具，公开服务仍拒绝未核验原生退役；不算企业预算或真实业务 Key 全链验收。

从 `management/backend/` 执行：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeRetirementReferencesMigrationIT,NativeModelRegistrationIT,ModelRetirementMigrationIT,NativeTurnActivationIT#businessRetirement*+businessAuthorityUsesRealPgScopeAndMainConfirmationWithoutIndependentProof+businessClosureFreezesOriginalClockButRetainsEveryCallAndUnknownFee+businessContinuationCarriesUnknownCallsAcrossTwoActualActivationsAndRejectsThirdGeneration -Dfailsafe.failIfNoSpecifiedTests=false verify
```

覆盖原模型未知发送/迟到 ACK、hold/Key 交付/代次计时依赖、HTTP 结束与闭合后的未知占用、直接 SQL 并发、提交回滚、不支持的快照隔离级别、历史排空退役与 V058→V059 升级/回滚。当前 70 项通过；测试容器核对回收。详见 [验证报告](results/litellm-native-retirement-references-20261017.json)。

## 原生退役原始目标与持久删除占用

2026-10-17：V060 与内部 NativeModelRetirementIntentRepository 核对全部原创建来源，冻结原目标并持久封闭新引用；未接公开 handler/页面，不授物理 DELETE。真实 PostgreSQL、显式 native API mock 与退役 operation SQL 夹具；无 Provider 调用。

从 `management/backend/` 执行：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeRetirementIntentMigrationIT,NativeRetirementReferencesMigrationIT,NativeModelRegistrationIT,ModelRetirementMigrationIT,NativeTurnActivationIT#businessRetirement*+businessAuthorityUsesRealPgScopeAndMainConfirmationWithoutIndependentProof+businessClosureFreezesOriginalClockButRetainsEveryCallAndUnknownFee+businessContinuationCarriesUnknownCallsAcrossTwoActualActivationsAndRejectsThirdGeneration -Dfailsafe.failIfNoSpecifiedTests=false verify
```

当前 93 项通过，包括多部署、迟到 ACK、创建未知、未发送取消、遗漏目标整体回滚、实际根锁竞争、永久封锁、隔离级别、历史旧退役和 V059→V060 升级/回滚。测试资源核对回收；[验证报告](results/litellm-native-retirement-intent-20261017.json)保留每轮来源、结果和故障修正。

## 原生逐目标一次删除记录与只读恢复

2026-10-17：V061/NativeModelDeletionRepository 保留原目标唯一发送记录、原 ACK 与独立本机观察。内部元数据组件不授实际 DELETE；可信服务集合/排空来源和公开 worker 仍待接入，既有最终退役阻断不变。

从 `management/backend/` 执行：

```bash
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeModelDeletionMigrationIT,NativeRetirementIntentMigrationIT,NativeRetirementReferencesMigrationIT,NativeModelRegistrationIT,ModelRetirementMigrationIT -Dfailsafe.failIfNoSpecifiedTests=false verify
```

本轮 99 项通过：真实隔离 PostgreSQL，原生 API/删除 ACK/观察为明确合成夹具，退役 operation 为显式 SQL 夹具。没有实际 DELETE、Provider 调用或企业授权绕过。并发/不可变性/租约回收/迟到 ACK/观察语义及 V060→V061 升级回滚见 [验证报告](results/litellm-native-delete-claim-20261017.json)。测试资源核对回收。

## 原生进程停流与处理器来源

2026-10-17：可选 ASGI 入口提供 PROCESS_LOCAL_HANDLERS；只保留已接业务控制的 Responses 推理及固定原生管理合同，关闭其他推理/异步/WS 路由并拒绝 background。进程停流单向绑定原身份，异常/取消留未知，不授全实例/费用/退役成功。

68 项最终镜像 Python 检查、60 项 Java TLS 适配器回归及 10 项实际 native 联验通过。新 NativeProcessControlIT 从 management/backend 使用 -Pdev,gen,integration-tests、-Dit.test=NativeProcessControlIT、-Ddaswork.native.process=true 和显式 -Ddaswork.native.process-image=<已固定本地镜像ID> 运行；默认跳过不算通过。新用例无 DB/Provider；既有原生 Key/mTLS/PG 正常/异常路径仍包含明确业务夹具及合成本地上游，不能替代真实业务 Key 同次成功或企业预算验收。来源边界、早期失败修复、镜像和回收见 [报告](results/litellm-native-process-quiescence-20261017.json)。

### 2026-10-17 原进程停流的持久记录与重启恢复

V062 与 NativeProcessQuiescenceRepository 在独立事务提交后才返回一次发送机会，永久绑定原进程、原 HTTPS/pin 通道和原停流意图；同进程不能通过换地址/证书另建意图。ACK、后续观察和 UNKNOWN 分别追加且不可改写，直接 SQL 同样核验原进程/原意图、非负计数及本进程排空算式。业务外层事务、提交失败都不能取得发送机会。

内部 NativeProcessQuiescenceService 先核对预期原进程，再保存意图，只发送一次。回执丢失、后端重启或“已提交但尚未发送”恢复后均只读原进程；即使仍为 ACCEPTING 也不重发。原证书通道改变仅保留 UNKNOWN，同地址重启的新进程也不能被旧意图重新定位或停流。现有可选管理配置只装配内部 bean，构造时不查库或发网络请求；没有公开停流命令、定时调用或退役 worker。

本轮 65 项 Java 单元/TLS/装配检查、16 项真实 PostgreSQL 日志与并发/提交/恢复检查、3 项 V061→V062 重复升级及末尾 DDL 失败回滚、1 项真实固定 LiteLLM HTTPS/PG 停流重启联验通过，共 85 项。实际运行时在同一证书地址启停两次，并核验固定版本、运行清单和七个策略模块；只增加控制端 PG，原生仍为空模型配置、无原生 DB/Provider/业务 Key。丢回执等数据库场景使用明确原生响应 mock；不能据此关闭真实受限 Key 同次正向调用或企业预算验收。初次新测试变量重名的编译失败已保留并修正，最终结果和资源回收见 [验证报告](results/litellm-native-process-journal-20261017.json)。

该服务在服务端管理网关使用，与已延期的客户端独立证明服务不同。来源仍只覆盖 PROCESS_LOCAL_HANDLERS，不证明完整实例清单、替换实例处置、原创建发送者静止、Provider 结束或费用结清；既有 NATIVE_MODEL_*UNVERIFIED/UNRECONCILED 退役门禁不变。下一步接可信运维实例来源和原创建/执行/费用排空，再接生产退役命令、worker 和管理页面；四组剩余目标继续开放。首期 TRUSTED_MAIN_V1、独立证明/A11 延期及认证异常中断保持，不改 Codex core/app-server/rollout-trace 或企业授权校验；无部署、生产迁移、模型 DELETE、暂存或提交，累计付费 0 次/CNY0.00，原 CNY1.00 上限保持。


## Compose fleet 只读采集器

独立 Python 标准库 CLI 和测试入口补充上文 Python 仅用于 PTY 的历史范围；不改变 Java/React 的验证命令。本模块不依赖 Codex 缓存、共享数据库、私有凭据或真实服务器清单。合同见 [实例盘点采集合同](../../docs/specs/litellm-compose-fleet-inventory-contract.md)。

从仓库根目录运行单元检查，无需 Docker：

```sh
python3 -m unittest discover -s management/testing/fleet -p 'test_*.py' -v
```

真实 Docker 联验必须显式启用，只接受本机 Unix socket context，要求事先已有 digest 可核对的 postgres:17-alpine 缓存镜像。它只运行 sleep 入口，不启动 PostgreSQL 或 LiteLLM，不拉镜像。创建容器有本次随机独有标签；重启、替换和清理只操作本次创建返回的完整 ID，不 prune 或操作其他容器：

```sh
DASWORK_FLEET_DOCKER_IT=1 python3 management/testing/fleet/docker_fleet_it.py
```

可选将 DASWORK_FLEET_IT_ARTIFACTS 设为预先存在的绝对目录，测试在其下建立随机运行子目录，保留公开夹具清单、快照、比较、摘要和清理结果。它们只证明本机 Docker 元数据行为，不能作为生产 fleet、固定 LiteLLM 版本、企业授权或预算验收证据。14 项单元检查及本轮真实 Docker 测试结果见 [报告](results/litellm-native-compose-fleet-20261017.json)；首次失败及修复按报告保留，不改写为一次全通过。


## 任务累计时长的在途请求验证

本轮在既有任务计数/跨代次回归上增加稳定 PG 截止、较早权限截止、关闭计时拒绝和跨代次已耗时扣减；固定版本打包策略测试覆盖发头前取消、SSE/普通正文终止、吞取消后的迟到输出、暂扣与执行截止区分和真实 Router 对本地 Provider 的一次发送取消。报告见 [本轮结果](results/litellm-native-active-deadline-20261017.json)。

显式原生联验的 execution-deadline 第六场景使用任务原有冻结 120 秒限额，不缩短生产规则或改写计时表。实际 Java/PG、mTLS、原生 Key/路由/Router 和本地 Provider 共同运行；Provider 不响应，待原 owner 截止取消真实连接，断言 UNKNOWN、原调用占用不释放且不能二次发送。该场景等待上限单独为 145 秒，其他五项保持 45 秒，暂扣确认和两秒控制时限不变。启用方式仍为 daswork.native.normal-calls=true，须按当前源码构建并冻结 daswork.native.normal-image；未启用的跳过不计通过。真实 Main/Codex、受限业务 Key、正式授权、CNY 预算及上游计算/费用终态均不在这个本地夹具的证明范围。


## 2026-10-18：Compose 节点绑定与只读采集

已接固定位置的 `host.json` 严格加载，节点身份与企业/环境/清单修订及字节摘要绑定；`validate-host` 不访问 Docker，`observe-host` 仅采集选定节点并核对实际 Engine ID。单节点快照保留完整清单和独立 kind/scope，与完整清单快照或其他主机混比时拒绝；重启/替换保留原身份，不继承原 ACK。另修复 Python 3.9 的 Docker 纳秒时间戳解析，原证据字符串保留。字段、运行命令见 [合同](../../docs/specs/litellm-compose-fleet-inventory-contract.md#节点配置与单节点采集)，实际检查及夹具边界见 [本轮记录](results/litellm-native-compose-host-20261018.json)。

完整四组目标和生产资格 0/8 继续保留。正式主机清单、可信采集/后端来源、全部原生 worker、连续事件及原进程/原通道停流，原模型创建、执行、Provider 与费用未决项仍未闭环；五类 A08 完整模板、真实工具/附件/单操作确认/累计限制/撤权活动及 AT-PIPE/AT-BUNDLE、有效授权下受限 Key/CNY 验收继续推进。首期 TRUSTED_MAIN_V1、独立客户端证明和 A11 延期、认证异常中断且不改 Codex core 的边界不变。本轮无正式部署、生产迁移、Git 暂存/提交或付费调用，累计 0 次/CNY0.00，原 CNY1.00 上限不变。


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

## Compose 采集来源签名与原观察接纳（2026-10-18）

合同见 `docs/specs/litellm-compose-fleet-inventory-contract.md` 的采集器签名小节。Python 标准库测试使用临时 Ed25519/EC 测试密钥和本机 OpenSSL，核对签名格式、精确摘要、非 Ed25519/链接/宽权限拒绝、输出不可覆盖及秘密错误不外泄。Java 定向单测另启动 Python sign，实际跨语言验证；所有密钥仅为临时夹具。

```sh
python3 -m unittest discover -s management/testing/fleet -p test_litellm_fleet.py -v
```

在 `management/backend` 使用 Java 21、Python 3.9+ 和支持 Ed25519 的 OpenSSL 执行：

```sh
./mvnw -B -ntp -Pdev,gen -pl ruoyi-admin -am -Dtest=NativeFleetTrustTest -Dsurefire.failIfNoSpecifiedTests=false test
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeFleetObservationIT,NativeFleetMigrationIT -Dfailsafe.failIfNoSpecifiedTests=false verify
```

集成测试启动隔离 PostgreSQL 17，运行真实签名/数据库短事务/并发唯一回执/失败提交回滚/不可变约束、双采集器全部主机覆盖、原始过期不续期、配置轮换历史及 V064→V065 升级/重复/末尾 DDL 故障回滚。实际回环 Jetty HTTP 使用真实 EnterpriseGateFilter、controller、签名和 PG；仅登录 token 到 actor 的传输是明确夹具，不计完整管理登录验收。合成 Docker 元数据不算实际正式 fleet；未启动或调用 LiteLLM/Provider，未连接正式服务器，不修改旧退役依赖视图。测试资源逐项核对回收后才记本轮验证完成。

## 签名主机进程盘点接纳（2026-10-18）

`census-host` 生成的原制品用 `sign-census` 的独立 Ed25519 消息域签名；Python 单测核对跨域签名不可复用、严格式样及文件权限。后端 V066 将进程盘点原字节与其 V065 签名单节点来源绑定，实际 PostgreSQL 约束、幂等回执、Jetty Web AI 管理员边界及 V065→V066 迁移由以下定向命令验证：

```sh
python3 -m unittest discover -s management/testing/fleet -p test_litellm_fleet.py -q
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeFleetObservationIT,NativeFleetMigrationIT -Dfailsafe.failIfNoSpecifiedTests=false verify
```

本地结果为 Python 29 项、PostgreSQL/HTTP/迁移 19 项通过。测试仅用临时签名密钥、合成单主机容器元数据和隔离 PostgreSQL；真实 Docker 双次采样另有独立测试。尚未完成正式主机签名来源、全部原生 worker 同进程映射、连续事件、原通道停流、Provider/费用及有效授权下 CNY 验收。V066 没有修改退役依赖视图或删除门禁。

## Linux 本机 PID 对照签名与 V067 接纳（2026-10-18）

`litellm_local_pid_map.py` 在正式 Linux Engine 主机读取宿主 `/proc`；macOS 开发机的 Python 测试使用隔离 procfs 夹具，覆盖远程 Docker context、PID namespace 不匹配、进程替换、来源变化、原字节 SHA-256 与独立 Ed25519 消息域。V067 后端只保存原证据和脱敏回执；内部读取逐主机重验 V067→V066→V065 签名链。定向检查：

```sh
python3 -m unittest discover -s management/testing/fleet -p 'test_litellm_*.py' -q
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dtest=NoSelectedUnitTests -Dsurefire.failIfNoSpecifiedTests=false -Dit.test=NativeFleetObservationIT,NativeFleetMigrationIT -Dfailsafe.failIfNoSpecifiedTests=false verify
```

本地结果为 Python 36 项、真实 PostgreSQL/HTTP/迁移 25 项通过。后端检查原字节、签名域、不可变记录、精确重放、来源更新、多主机缺失、管理员权限与退役门禁不变。正式 Linux 主机本机采样、独立物理主机证明、完整原生 worker 直连身份、连续事件和费用排空仍未验收；本地样本不能成为退役许可。

## 逐容器原生管理通道观察（2026-10-18）

`NativeWorkerChannelServiceTest` 核对严格文件字段、部署清单摘要、重复 origin/容器、缺通道、进程重启、额外进程与来源更新的失败关闭；`NativeManagementConfigurationTest` 核对原管理服务在未配置逐容器文件时仍可装配。使用 `-Pdev,gen -pl ruoyi-admin -am -Dtest=NativeWorkerChannelServiceTest,NativeManagementConfigurationTest -Dsurefire.failIfNoSpecifiedTests=false test`。配置文件没有真实服务器来源时保持未配置；单元假通道只证明合同，不算正式多 worker 直连或退役验收。

## 逐容器通道最终定向验证（2026-10-18）

`NativeWorkerChannelConfigurationTest` 另检查部署端原字节摘要、相对路径、末级链接和空配置；`NativeWorkerChannelTlsTest` 用两个真实固定证书 HTTPS 端点验证每通道两次 challenge 与不同容器身份的关联。定向单测使用 `-Dtest=NativeWorkerChannelConfigurationTest,NativeWorkerChannelServiceTest,NativeWorkerChannelTlsTest,NativeManagementConfigurationTest`，共 9 项通过。完整 Spring/Jetty、PostgreSQL、Redis、固定 LiteLLM 镜像的 `NativeManagementPublicHttpIT` 另有 1 项通过；该测试必须显式设置 `-Ddaswork.native.public-http=true`、不可变 `-Ddaswork.native.public-http.image=sha256:...` 和同一 `-Ddaswork.native.expected-image-id=sha256:...`，未提供镜像 ID 的运行主动失败，不计通过。此联验只证原管理路径与新可选配置共同装配；未提供正式逐 worker 通道文件、直连网络证明或授权验收。

## 原生诊断前置只读核对（2026-10-18）

`NativeModelDiagnosticPreflightServiceTest` 与 `NativeWorkerChannelServiceTest` 验证限时后整组失败关闭、缺失逐容器通道、原生费用未核验、已匹配的声明通道仍不能取得在线资格，以及网络观察期间来源变化时的阻断。接口由原生价格详情显式点击读取，不自动轮询逐容器通道，通道组同步挑战受 8 秒预算约束；超时保留阻断；显示当前前置事实，不触发诊断 Key、推理或激活。

```sh
cd management/backend
./mvnw -B -ntp -Pdev,gen -pl ruoyi-admin -am -Dtest=NativeModelDiagnosticPreflightServiceTest,NativeWorkerChannelServiceTest,NativeWorkerChannelTlsTest -Dsurefire.failIfNoSpecifiedTests=false test
cd ../frontend
pnpm test:typecheck
```

## 诊断 Key 一次删除占用（2026-10-18）

`POST /enterprise/ai/native-model-checks/{operationId}/key:cleanup` 仅供当前 Web AI 管理员显式调用。原 Key 已登记、原生精确查回匹配、检查已取消/关闭调用权限或原期限届满后，V076 先不可变占用唯一删除机会，再执行一次原生删除。回执丢失后重复请求只读查回，不重复 `/key/delete`；同别名其他指纹及未登记原 Key 不会被删除。最近查回缺失不是最终费用或资格回执。

```sh
cd management/backend
./mvnw -B -ntp -pl ruoyi-admin -am -Dtest=NativeModelCheckKeyCleanupServiceTest -Dsurefire.failIfNoSpecifiedTests=false test
./mvnw -B -ntp -pl ruoyi-admin -am -Pintegration-tests -Dtest=NativeModelCheckKeyCleanupServiceTest -Dit.test=NativeModelCheckIntentMigrationIT -Dsurefire.failIfNoSpecifiedTests=false verify
cd ../frontend
pnpm test:typecheck
```

本轮定向单测 6 项、隔离 PostgreSQL 迁移集成 1 项通过；前端 lint 通过。集成测试需要可访问的 Docker socket。仍未产生实际诊断推理、最终费用或合格报告。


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

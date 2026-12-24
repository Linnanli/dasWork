# 管理端自动化测试

## 日常回归

插件中心使用单独的空库和独立扫描服务。按[Skills Hub 验收记录和复验方法](skills-hub/README.md)运行包含原包下载、权限、审批、回退与扫描故障的浏览器和接口用例。

准备 Java 21、Node.js 22、pnpm 10.34.5、Python 3、OpenSSL 3 和 Docker。Java 集成测试和 Playwright 使用独立数据库与容器。若系统自带的 OpenSSL 无法生成已到期的测试证书，将 OpenSSL 3 放在 `PATH` 前面。

Playwright 中完成企业初始化的用例使用独立 LiteLLM 容器。请先按[单机部署验证](../../deployments/daswork/README.md#隔离环境验证)准备包含当前扩展的社区镜像，设置 `MANAGEMENT_NATIVE_IMAGE` 和 `MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID`。首次自动同步的浏览器验收还需设置 `MANAGEMENT_NATIVE_BROWSER=true`，运行 `tests/e2e/automatic-native-creation.spec.ts`。Java 的 `EnterpriseContractIT` 仅替换创建时的外部网关适配器，`NativeManagementPublicHttpIT` 使用真实 LiteLLM 和本地模拟的上游服务。

从仓库根目录运行。后端 `verify` 生成 Playwright 使用的 JAR，`gen` 显式启用代码生成模块。

```sh
(cd management/backend && ./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify)
(cd management/frontend && pnpm install --frozen-lockfile)
(cd management/frontend && pnpm lint && pnpm test:typecheck && pnpm exec oxlint tests playwright.config.ts)
(cd management/frontend && pnpm build:prod && pnpm exec playwright install chromium)
(cd management/frontend && pnpm test)
```

按需运行单个测试层。Playwright 的 API 和浏览器项目使用已构建的 JAR 和 `frontend/dist/`。

```sh
(cd management/backend && ./mvnw -B -ntp -Pdev,gen -pl ruoyi-admin -am test)
(cd management/frontend && pnpm test:unit)
(cd management/frontend && pnpm test:api)
(cd management/frontend && pnpm test:e2e)
```

| 用例 | 位置 | 验证内容 |
| --- | --- | --- |
| Java 单元 | `backend/ruoyi-admin/src/test/java/` 下的 `*Test` | 业务规则、接口参数、身份和 TLS 边界 |
| Java 集成 | 同目录下使用 `integration` 标签的 `*IT` | PostgreSQL、Redis、迁移、业务 HTTP 与原生网关合同 |
| 前端单元 | `frontend/tests/unit/` | 字段投影、命令恢复、会话隔离与迟到响应 |
| 接口与浏览器 | `frontend/tests/api/`、`frontend/tests/e2e/` | 认证、组织、人员、导入、恢复、模型配置和权限 |

Playwright 以产品 Compose 为底，通过 [测试覆盖文件](compose.yml) 启动专用项目。夹具生成临时端口和测试凭据，并按本次运行标签清理容器、卷及临时镜像。宿主启动测试只终止自己启动的 Java 进程。

## XLSX 导入回归

Java 和 Playwright 共用 [5 份 Excel 样本](fixtures/import/)。样本覆盖有效部门和人员、部门循环、重复登录名及未知部门。接口用例还核对前导零、部分成功、错误报告和重复提交。

```sh
(cd management/backend && ./mvnw -B -ntp -Pdev,gen -pl ruoyi-admin -am -Dtest=EnterpriseImportServiceTest -Dsurefire.failIfNoSpecifiedTests=false test)
(cd management/frontend && pnpm exec playwright test --project=api tests/api/import-fixtures.spec.ts)
```

## 网关与桌面联验

当前开发验证使用固定镜像 ID 的 LiteLLM 1.114.2 社区版。前端真实网关夹具用 `MANAGEMENT_NATIVE_IMAGE` 和 `MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID` 核对镜像、项目扩展和许可状态。Java 专项、定价字段清单和原生用量验证见 [原生 API 合同](native-source-contract/README.md#现行社区版合同)。

产品启动器、Compose 和 TLS 检查，以及真实 Desktop 登录、会话 Key 和合成上游联验，统一按 [单机部署验证](../../deployments/daswork/README.md#验证) 执行。网关启动、管理审计和会话 Key 的本轮结果见 [2026-11-29 验收记录](../../docs/verification/litellm-enterprise-rewrite/2026-11-29-v109-legacy-retirement.json)。

独立诊断延期期间，`DiagnosticRetirementGateTest`、`DesktopSessionLoginIT` 和 [浏览器退役回归](../frontend/tests/e2e/ai-diagnostic-retirement.spec.ts) 覆盖新建返回 `410`、历史查询和相关清理边界。原生会话 Key 的签发、同步及撤销由现行网关用例覆盖。

### 企业双写恢复与原生目录切换

在 `management/backend` 运行以下命令。`native_image` 使用仓库固定的 1.114.2 社区版镜像，`native_image_id` 使用该镜像的完整 ID。用例启动独立的 PostgreSQL、Redis 和 LiteLLM，经在线管理接口提交调岗、部门层级、XLSX 导入和授权命令。测试通过 PostgreSQL 约束及真实 TLS 故障控制提交与回包边界，并核对两侧状态。

```sh
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -DskipTests=false -Dtest=NativeV1AdminAdapterTest -Dsurefire.failIfNoSpecifiedTests=false \
  -Dit.test='NativeManagementPublicHttpIT,NativeSessionAccessIT,NativeBaselineIT#freshInstallIsRepeatableAndCreatesNoExecutionAuthority+nativeCatalogUpgradePreservesHistoricalModelsAndEmployees' \
  -Ddaswork.native.public-http=true -Ddaswork.native.image="$native_image" \
  -Ddaswork.native.expected-image-id="$native_image_id" verify
```

验证空实例时，使用单机部署说明中的隔离环境变量并启用 `MANAGEMENT_NATIVE_COMMUNITY_PROVIDER=true`。在 `management/frontend` 执行以下命令，从管理页保存第一份凭证和部署，核对原生暂停和恢复、PostgreSQL 记录与旧路由退役。

```sh
./node_modules/.bin/playwright test tests/e2e/ai-native-management-positive.spec.ts \
  --project=chromium --workers=1
```

复验受管桌面时，使用相同环境变量并设置 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=CATALOG_OWNERSHIP`，执行 `tests/e2e/desktop-native-session.spec.ts`。该场景使用空实例的原生目录，通过桌面登录和对话入口使用同一个会话 Key 调用改名前后的模型。随后暂停隔离数据库的一次 Key 更新并终止 Java 容器，重启后核对原操作只有一次网关写入，员工转入目标 Team，Key 标识和期限保持一致。上游与测试凭据均为本地合成数据。[单机部署验证](../../deployments/daswork/README.md#隔离环境验证)

## 报告与 CI

- Java 报告位于 `backend/**/target/surefire-reports/` 和 `backend/ruoyi-admin/target/failsafe-reports/`。
- Playwright 报告位于 `frontend/playwright-report/` 和 `frontend/test-results/playwright.xml`。在 `management/frontend` 执行 `pnpm exec playwright show-report` 查看 HTML。
- [管理端测试工作流](../../.github/workflows/management-tests.yml) 执行 Java 验证、前端检查、生产构建和 Playwright。验收任务使用后端任务测试过的 JAR。
- [社区镜像工作流](../../.github/workflows/litellm-community.yml) 核对定价字段清单，并使用扫描过的同一镜像运行 Java API 合同。

## 历史记录

- [旧测试指南快照](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/README.md)保留各批次原命令、旧脚本与框架用例的对应关系及报告索引。
- [旧工作台与准入归档](history-hold-v2-20261110.md)记录 Hold/V2、逐请求暂扣及独立诊断执行。更早的网关批次见 [LiteLLM 历史索引](../../docs/specs/litellm-history-index.md)。
- [管理端功能与验收](../verification/README.md)记录组织、人员、原模板适配和 I02 的历史验证。各批次的本地报告可能只存在于当时的工作区。

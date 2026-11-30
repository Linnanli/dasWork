# 管理端自动化测试

## 日常回归

准备 Java 21、Node.js 22、pnpm 10.34.5、Python 3、OpenSSL 3 和 Docker。Java 集成测试和 Playwright 使用独立数据库与容器。若系统自带的 OpenSSL 无法生成已到期的测试证书，将 OpenSSL 3 放在 `PATH` 前面。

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

当前开发验证使用固定镜像 ID 的 LiteLLM 1.109.1 社区版。前端真实网关夹具用 `MANAGEMENT_NATIVE_IMAGE` 和 `MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID` 核对镜像、项目扩展和许可状态。Java 专项、定价字段清单和原生用量验证见 [原生 API 合同](native-source-contract/README.md#现行社区版合同)。

产品启动器、Compose 和 TLS 检查，以及真实 Desktop 登录、会话 Key 和合成上游联验，统一按 [单机部署验证](../../deployments/daswork/README.md#验证) 执行。网关启动、管理审计和会话 Key 的本轮结果见 [2026-11-29 验收记录](../../docs/verification/litellm-enterprise-rewrite/2026-11-29-v109-legacy-retirement.json)。

独立诊断延期期间，`DiagnosticRetirementGateTest`、`DesktopSessionLoginIT` 和 [浏览器退役回归](../frontend/tests/e2e/ai-diagnostic-retirement.spec.ts) 覆盖新建返回 `410`、历史查询和相关清理边界。原生会话 Key 的签发、同步及撤销由现行网关用例覆盖。

## 报告与 CI

- Java 报告位于 `backend/**/target/surefire-reports/` 和 `backend/ruoyi-admin/target/failsafe-reports/`。
- Playwright 报告位于 `frontend/playwright-report/` 和 `frontend/test-results/playwright.xml`。在 `management/frontend` 执行 `pnpm exec playwright show-report` 查看 HTML。
- [管理端测试工作流](../../.github/workflows/management-tests.yml) 执行 Java 验证、前端检查、生产构建和 Playwright。验收任务使用后端任务测试过的 JAR。
- [社区镜像工作流](../../.github/workflows/litellm-community.yml) 核对定价字段清单，并使用扫描过的同一镜像运行 Java API 合同。

## 历史记录

- [旧测试指南快照](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/README.md)保留各批次原命令、旧脚本与框架用例的对应关系及报告索引。
- [旧工作台与准入归档](history-hold-v2-20261110.md)记录 Hold/V2、逐请求暂扣及独立诊断执行。更早的网关批次见 [LiteLLM 历史索引](../../docs/specs/litellm-history-index.md)。
- [管理端功能与验收](../verification/README.md)记录组织、人员、原模板适配和 I02 的历史验证。各批次的本地报告可能只存在于当时的工作区。

# 管理端自动化测试

测试由 JUnit 5、Maven Surefire/Failsafe、Testcontainers 和 Playwright Test 管理。`verification/` 保存验收说明及 PRD I02 取证兼容入口；`scripts/` 继续负责部署、迁移、导出和管理员恢复操作。

## 运行

准备 Java 21、Node.js 22、pnpm 10.34.5、Python 3 和正在运行的 Docker。Python 只提供恢复 CLI 的 PTY 终端传输，不执行断言或生成报告。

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
| 单元 | `backend/ruoyi-admin/src/test/java/` 下 `*Test` | 密码及账号规则、独立范围、导航门禁、导入校验、缓存和事务回调；隔离的 Mockito 依赖 |
| 前端单元 | `frontend/tests/unit/` | 生产请求客户端的会话代次和认证失败边界；无需 Docker 或浏览器 |
| 企业集成 | `EnterpriseContractIT` | 真实 HTTP、V001–V007 迁移、逐行事务、并发初始化、并发最后管理员保护、Redis 会话撤销 |
| 根部门迁移集成 | `EnterpriseRootMigrationIT` | 真实迁移器、旧库补齐、归属和授权保留、重复执行、错误回滚及数据库根部门保护 |
| 普通模板集成 | `TemplateContractIT` | 原初始化 SQL、用户/部门/角色/菜单 CRUD、原数据范围、真实 SSE 通知、退出撤销 |
| API 验收 | `frontend/tests/api/` | 组织、人员、原模块、导入、认证、代理限流及恢复 CLI；通过实际 Nginx/后端调用并核对数据库 |
| 页面验收 | `frontend/tests/e2e/` | 企业名称初始化和根部门保护、唯一用户入口、原菜单与工具栏、只读范围、详情返回、旧路径 404、窄窗口和编辑冲突 |

JUnit 单元测试默认执行，不再靠临时 `-Dmaven.test.skip=false` 开启。Failsafe 在 `integration-tests` profile 中执行带 `integration` 标签的 `*IT`；各类使用独立 JVM，避免上游静态 Spring bean 缓存跨模式串用。Docker 不可用时集成测试失败，不将其算成通过。

Playwright worker fixture 为每次运行生成独立 Compose 项目、随机本机端口和测试专用凭据。PostgreSQL 与两套 Redis 均由框架创建，业务测试前重置这些专属服务；Compose 显式使用空环境文件，不读取开发/生产 `.env`，不使用固定 8003 端口或 `/private/tmp` 登录交接文件。测试退出时删除容器、数据卷和临时镜像，额外的全局 teardown 按本次运行标签清理中断 worker 的资源。

XLSX 用例通过 ExcelJS 创建真实文件，同时直接读取 `docs/product/v1.0/validation/fixtures/` 的五份产品输入。失败行审计通过专属 PostgreSQL trigger 注入故障，并在 `finally` 中清理。恢复 CLI 在同一测试网络的临时容器中以 root + PTY 运行，使用只读 JAR 和 tmpfs；验证容器内身份，不代表生产宿主机 sudo 验收。

## 报告与 CI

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

# 托管 MCP 单 Key 联调

## 可重复执行的验证

在仓库根目录运行。使用 Docker Compose、OpenSSL 3、Python 3.9 及以上版本和 `desktop-app` 锁定的 Codex CLI。先准备本地镜像 `postgres:17-alpine`、`redis:7.4-alpine`、`nginx:stable-alpine` 和 `daswork/litellm-community:1.114.2`。可用 `MCP_TEST_IMAGE` 指向同版本本地镜像。脚本校验安装包版本，禁止自动拉取。

```bash
python3 management/testing/managed-mcp/native_test.py
```

脚本生成一次性 CA 和证书，在随机 Compose 项目启动 PostgreSQL、Redis、LiteLLM、Nginx 和测试上游。仅 Nginx 的随机端口绑定本机回环。脚本复制产品网关配置，仅在临时副本的 `user_url_allowed_hosts` 中加入内网测试主机 `fixture`，以便加载 OpenAPI 文档。正常结束或测试失败时清理该项目和临时目录。不要将测试用的固定密钥放入部署配置。`verify.py --native` 使用父进程专用管道传送临时 Key，只由上述脚本启动。

| 范围 | 实际断言 |
| --- | --- |
| 入口 | 使用产品 `native.yaml` 的隔离副本和 `inference.nginx.conf`，Nginx 校验网关证书。外部管理、Skills Hub 页面和 API、Claude Code 市场、个人凭据和带查询串的 MCP 路径返回 404 |
| 配置 | 用预先生成的服务 ID 创建，验证 `mcp_info` 的中文名称和图标经过新增和编辑后均可从列表读回，HTTP 和 OpenAPI 双向切换会清空旧地址 |
| 身份 | 两名同部门员工各持一把 Key。原 Key 从仅推理升级为推理与指定 MCP 共用，期限不延长。员工访问管理路由失败 |
| OAuth | 经浏览器等价的 Cookie 容器和重定向，验证 state、PKCE、网关回调、原生存储、过期刷新和重连覆盖单份凭据 |
| 原生运行时 | 固定版 Codex app-server 使用同一 Key 执行 Responses、工具发现、调用、重载、流式回合和历史线程恢复。关闭插件功能后仍能调用，两名员工分别读到自己的账号。移除企业网关配置后恢复原对话，工具列表不再包含该网关 |
| 授权变化 | 整把 Key 禁用后模型与 MCP 都被拒绝，恢复后仍能读取原账号。断开一人不影响另一人，撤销 MCP 后推理仍可用 |
| 敏感信息 | 检查临时 Codex 目录、进程输出与服务日志。测试上游核对收到的路径、请求头和请求体，拒绝会话 Key、发往模型的测试 OAuth 令牌或授权码、发往其他服务的模型凭据以及令牌端点以外的明文客户端密钥 |

`oauth_service.py` 使用本地 HTTP 服务实现授权码、PKCE、刷新、Streamable HTTP MCP 和确定性的 Responses 回复。签发的首个访问令牌在一秒后必须刷新。浏览器在最终跳回企业 API 时截取回调，随后通过内部 API 用员工 Key 换令牌。该测试不访问外部模型或企业账号。

1.114.2 会用供应商凭据读取模型目录。测试网络为同一个模拟服务设置两个主机名，`fixture:8100` 负责 OAuth 和 MCP，`model-provider:8100` 负责模型。模型凭据只允许在后者的 `GET /v1/models` 和 `POST /v1/responses` 中作为唯一的 Bearer 凭据发送。检查失败时仅报告 HTTP 方法、路径类别、凭据类别及所在位置。

## 其他检查

```bash
DASWORK_COMPOSE_TEST=1 python3 -m unittest discover -s deployments/daswork/tests -p 'test*.py'
cd management/backend
./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am \
  -Dtest='NativeSession*,NativeV1AdminAdapterTest,ManagedMcp*,DesktopSessionKeyControllerTest' \
  -Dsurefire.failIfNoSpecifiedTests=false -Dit.test='NativeSessionAccessIT,NativeSessionKeyIT' verify
cd ../frontend
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/playwright test --config=tests/unit/playwright.config.ts
MANAGEMENT_NATIVE_BROWSER=true ./node_modules/.bin/playwright test tests/e2e/managed-mcp.spec.ts --project chromium
cd ../..
npm --prefix desktop-app run lint
npm --prefix desktop-app run typecheck
npm --prefix desktop-app test
cd desktop-app
npm run test:e2e -- tests/e2e/plugin-center.e2e.ts -g 'loads only opted-in enterprise MCP' --workers=1
```

## 2026-12-20 验证记录

| 验证 | 结果与边界 |
| --- | --- |
| 管理端自动化 | 通过。Java 使用 PostgreSQL 和 Redis，网关写入用替身模拟，覆盖首次发布、未知结果后撤权、调岗和登录。Chromium 使用真实管理页面和模拟企业接口，验证保存、无绑定发布、同步重试与预览错误。 |
| 桌面自动化 | 通过。实际启动 Electron 和锁定版 Codex，使用本地 HTTPS 目录、网关和模型回复。两项服务均默认关闭，未安装关联插件时启用其中一项，重启后只有该项出现在工具发现请求中。账号和设备隔离使用独立的工作台目录验证。 |
| 原生单 Key 联调 | 通过。LiteLLM 1.109.1 与 Codex 0.158.0-alpha.2.1 连接本地测试上游，验证同部门两名员工分别授权、刷新令牌、实际调用工具、停用后恢复原会话及撤权后保留推理。OAuth 跳转由脚本处理。 |
| 企业现场流程 | 待验收。尚未在同一测试部署中经管理页面、Spring、两名员工的 Electron 和系统浏览器走完企业授权及调用。 |

## 试点前核对

按[部署说明](../../../deployments/daswork/README.md)配置域名、证书和授权回调，确认 LiteLLM 能访问上游服务。管理员保存配置后先核对“未发布”和员工不可见，再发布给同部门的两名员工。两人分别登录 Electron，打开「插件中心 → 管理 → MCP → 企业托管」，确认无需安装插件且默认关闭。通过系统浏览器完成各自的 OAuth，连接后仍需手动启用。新建或恢复聊天核对调用身份，停用后恢复对话核对工具消失，重新启用无需再次授权。确认切换目录和重启保留选择，换员工、企业或设备后独立。检查同名个人服务和插件服务、取消授权、断开及普通聊天。分别验证模型权限归零与恢复、调岗、注销、密码重置、禁用和会话到期。确认原生审批及取消、上游故障、撤权后旧会话行为和脱敏日志符合预期。SSE、OpenAPI、静态认证和其他实际供应商需使用各自的目标服务验收。

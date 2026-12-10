# DasWork 名称与升级兼容

当前项目统一使用 **DasWork**，npm scope 使用 `@daswork`。Codex app server 仍是执行基座，官方协议、CLI 名称和第三方插件身份保持其原名。

## 宿主工具隔离

| 位置 | 当前名称 |
| --- | --- |
| 内置 marketplace | `daswork-bundled` |
| 内置插件 | `daswork-app-tools@daswork-bundled` |
| MCP server / 原生 dynamic tools namespace | `daswork_app` |
| Pipe 环境变量 | `DASWORK_APP_TOOLS_PIPE_PATH` |
| MCP Node 环境变量 | `DASWORK_MCP_NODE_PATH` |
| 桌面包与安装程序 | `daswork` / `DasWork` |
| 应用标识 | `com.daswork.desktop` |

插件位于 `desktop-app/resources/bundled-plugins/daswork-bundled/plugins/daswork-app-tools/`。MCP、Native Pipe 与原生 dynamic tools 继续共用 Main 的同一注册表。

启动协调会禁用旧项目插件 `codex-app-tools@dascowork-bundled`。官方 `codex-app-tools@openai-bundled` 和 `codex_app` 属于 Codex，项目不覆盖其配置，也不将它们作为本项目工具的别名。工具名称如 `load_workspace_dependencies` 不变，namespace 使用 `daswork_app`。

现有 `CODEX_HOME` 的执行基座会话保留。此次隔离针对项目插件、工具 namespace 和资源身份；没有另建 app-server 协议或模型客户端。

原生 dynamic tools 在创建会话时发布，恢复会话不会重新发布。已有 DasCowork 会话中的 `codex_app` 工具快照保留原状，当前 DasWork 注册表不会将它当作新 namespace 的别名。旧会话内容及 ID 保留，普通聊天和 app-server 内置工具继续按原协议工作；使用改名后的宿主工具需要开启新会话。不能通过恢复时伪造新工具快照来绕过这一协议边界。

## 桌面用户数据

在初始化状态服务之前，Main 将已有 `desktop-app`、`dasCowork`、`DasCowork` 或 `dascowork` 用户数据复制至系统 appData 下的 `DasWork` 目录。已有非空 DasWork 目录优先，不覆盖其中的新数据。旧目录保留为恢复副本。

复制先写入临时目录再整体替换，保留 Runtime 缓存、设置、会话恢复数据、浏览器存储和原密文；不复制 Electron 的 `Singleton*` 进程锁。复制失败时当次启动沿用旧目录，下次再尝试。新安装创建空的 DasWork 目录。测试使用独立目录，不触碰实际用户数据。

迁移标记只记录旧安全存储身份 `desktop-app`，不含凭据。升级配置在 Electron ready 之前保留这一身份，ready 后应用名切换为 DasWork，以继续使用 macOS/Linux 的原加密密钥。依据是 [Electron 39 的加密初始化代码](https://github.com/electron/electron/blob/v39.8.10/shell/browser/electron_browser_main_parts.cc#L460)；真实系统钥匙串及签名安装包升级仍需在目标系统验收。

草稿、当前会话、会话恢复及完整权限确认读取旧 `das-cowork.*` 存储键并复制到 `daswork.*`，保留原备份；新键优先。旧模型目录字段、消息 metadata、文件/文件夹 MIME 和 folder marker 仍可读取，新写入使用 DasWork。旧 Artifact URL 只兼容语法，仍需有效宿主能力和文件身份校验。

## 已有管理端与 WSO2 部署

新部署使用 DasWork 项目名。已有数据库不要用新生成的空卷替代。保留已有 `.env` / `.env.enterprise` 中的数据库账号、数据库名和密钥，在首次运行改名后的 compose 前将卷变量指向原物理卷：

| 部署 | 环境变量 | 原默认卷名 |
| --- | --- | --- |
| 管理端 | `MANAGEMENT_POSTGRES_VOLUME` | `dascowork-management_postgres-data` |
| 管理端 | `MANAGEMENT_REDIS_VOLUME` | `dascowork-management_redis-data` |
| 企业版 | `ENTERPRISE_POSTGRES_VOLUME` | `dascowork-enterprise_enterprise-postgres-data` |
| 企业版 | `ENTERPRISE_REDIS_VOLUME` | `dascowork-enterprise_enterprise-redis-data` |
| WSO2 | `WSO2_KUBE_CONFIG_VOLUME` | `dascowork-wso2_kube_config` |
| WSO2 | `WSO2_HELM_CACHE_VOLUME` | `dascowork-wso2_helm_cache` |
| WSO2 | `WSO2_HELM_CONFIG_VOLUME` | `dascowork-wso2_helm_config` |

原部署使用自定义 project name 时，以实际卷名为准。停止旧容器后再启动新项目，避免两套进程同时访问同一数据卷或争用端口。本次源码改名不会执行部署迁移或修改运行中的容器。

管理端 Maven mirror ID 也改为 `daswork-central`。已有依赖缓存保留，首次构建需联网从原 Maven Central 地址重新确认来源；旧 mirror ID 的来源记录不能直接用于离线构建。

## 原始证据与路径

历史验收报告、签名清单、归档补丁、上游源码和参考包保持原样。旧名仅保留在升级读取、原始证据及真实文件路径中。工作区根目录目前仍是 `dasCowork`，引用它的绝对路径保留，避免生成失效链接。

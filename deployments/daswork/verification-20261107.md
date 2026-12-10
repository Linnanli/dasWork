# 2026-11-07 部署验证记录

当前结论：本机独立项目 `daswork` 的七个服务均运行且健康；管理入口等待首位管理员初始化。旧业务环境保留。**真实企业许可、付费 Provider 和 CNY 结算没有验收。**

## 同日追加：单实例删除与部署影响收口

独立 run `single-closeout-20261107-e5a85121` 仅核对最近删除／部署实际影响，详见[收口记录](../../docs/specs/litellm-single-instance-closeout-20261107.md)。发现产品原生配置遗漏 coordination Redis，现复用既有 Redis 库 2 补齐接线；固定原生镜像的实际配置加载、认证和并发计数读写检查通过，定向 Compose 断言和受影响叠加解析通过。另补管理通道来源失效保护检查，修正仍引用完整 fleet 的失败提示。祖先预算、授权、统计／CSV 及必要清理共用实现未被删除，未重跑未受影响基线。

原七服务仍健康，原 23 个容器状态／身份／启动时间均不变，隔离资源无残留。**本轮没有应用新 Redis 环境引用、重启常驻服务或重建应用镜像，新增接线尚未在常驻进程生效。** 当前管理员、企业组织、员工、部门和模型未配置；新库计数为零不证明旧库、未决请求或凭据已清空。下文保留前两轮原日期和验证范围，不与本轮拼接为整链通过。

## 同日追加：LiteLLM 容器命名调整

当前容器名为 `daswork-litellm-1`、`daswork-litellm-postgres-1`，旧 `daswork-native-management-1`、`daswork-native-postgres-1` 已移除。Compose 服务、连接地址、启动/构建命令及依赖产品定义的测试覆盖和调用已同步更新；镜像及业务配置字段保持既有合同。

- 实际运行 `daswork up` 成功，七服务健康；管理页面/API、网关严格 TLS 和实际 Hook mTLS 拒绝检查通过。
- LiteLLM 数据库复用原 `daswork_native-postgres-data` 卷，系统标识、表数量、Key/Organization 行数保持；其余五个服务容器 ID 保持。
- 在实际 Java 后端容器内，使用原管理地址、信任库和凭据访问 LiteLLM `/model/info` 返回 200，严格 TLS 主机名及证书指纹检查通过。旧配置/证书通过限定用途的内部 DNS 别名兼容，退出条件见部署说明。
- 部署定向检查 10 项同次通过（约 3.4 秒），包括新初始化证书的 `litellm` 主机名验证、原数据卷归属及完整会话测试 Compose 叠加；management 测试 TypeScript、修改测试文件的 Oxlint、Python 语法及差异检查通过。

本次没有重新构建应用镜像，也没有重跑完整业务或 Desktop 回归。前后核对记录位于忽略的 `.local/litellm-rename-before.json` 和 `.local/litellm-rename-after.json`。下文保留首次部署整理的验证范围。

## 实施范围

- 产品服务统一到本目录，移除 management 根目录的四份 Compose；模板原件移入 testing 参考区。
- 产品默认完整启用单个 LiteLLM，测试配置叠加产品定义，构建与启动分开。
- 私有初始化、分角色 TLS、数据库/Redis 内网访问、迁移与受限恢复入口接通。
- 删除 HiMarket、WSO2 专用部署目录及其 12 个容器（含 k3d 节点）、8 个专用卷、1 个专用网络。另有 16 个原容器状态不变、40 个原保留卷仍在；没有全局清理镜像或卷。

## 已验证

| 检查 | 结果与范围 |
| --- | --- |
| 部署定向检查 | 9 项独立用例分次通过：项目隔离、配置权限/软链接、宿主变量隔离、初始化幂等与 TLS 分离、危险参数拒绝、恢复失败后撤回临时端口，以及实际 Compose 的七服务/测试覆盖解析 |
| 后端镜像 | 当前源码 Maven 离线 package 成功（跳过业务测试，约 15 秒），使用当前 JAR 打包运行镜像 |
| 前端与原生镜像 | 前端从当前源码完成 Docker 生产构建（构建步骤约 65 秒）；原生 policy 基于既有固定 runtime 构建成功 |
| 定向类型/lint | management 测试 TypeScript、修改的两份夹具 Oxlint、Desktop 修改的 E2E 支持文件 TypeScript 通过 |
| 七服务实际启动 | `daswork up` 和 `smoke` 通过：管理页面、API 代理、严格网关 TLS，实际 Hook 客户端经物理 mTLS 向 Java 查询，未知会话收到明确拒绝 |
| 一条隔离完整链 | `desktop-native-session.spec.ts` 的 NATIVE_PROFILE/NORMAL，固定本次三个镜像，1 项通过，总用时约 3.7 分钟；验证 Desktop 登录、原生会话 Key、实际 Hook、模型响应和退出清理。仅使用测试覆盖中的模拟许可及合成上游，没有付费模型调用 |
| 保留数据重启 | 新项目 `down` 后 `up` 成功；企业唯一标识、管理迁移版本及 checksum、两个 PostgreSQL 系统标识和临时 Redis 检查值保持；检查键随后删除 |
| 迁移入口 | 当前新库重复执行迁移校验成功，没有新增迁移或修改已应用 SQL |
| 资源清理 | 本次隔离测试资源无残留；实验资源消失，保留资源核对通过 |
| 静态检查 | Python、Shell、旧兼容脚本 JavaScript 语法及 `git diff --check` 通过 |

没有运行完整 Desktop、后端或前端回归套件。交互式 sudo 管理员恢复没有实际重置账号；本次验证其原 OS/TTY 限制保持，以及失败后端口撤销路径。

## 本次应用镜像

| 镜像 | Docker image ID |
| --- | --- |
| `daswork/backend:local` | `sha256:e98e218c91046d7a99dfbfb671cf65ec1cf23ccc09de703d849b0308de7d5cf5` |
| `daswork/frontend:local` | `sha256:afdfc3562cae513520286666d70ede4b7666a9314a71c65ff547fb022867a2fa` |
| `daswork/litellm-native-policy:local` | `sha256:986f3a10f031c4d75fea2cb626b34ad982de20aedb088d875f32f8ac65efcc99` |

运行记录保存在忽略的 `.local/`，测试 JUnit 在 `management/frontend/test-results/playwright.xml`。私有配置和证书不进入版本库。

## 已处理的问题与限制

首次后端源码容器构建因 Docker Hub Maven 镜像下载超时失败；随后用本机缓存依赖从当前源码打包，再显式使用产物模式构建镜像，没有换用旧后端镜像。首次健康探针访问受认证的 actuator 得到 401，改为既有初始化状态 API 后实际启动、重启均通过，未修改业务鉴权。

本次只在本机 Docker 验证；没有向远程服务器发布。跨机器 HTTPS、域名证书、Desktop CA 信任和正式许可/人民币价格仍须在目标环境配置并核实。隔离链通过不代表这些项目已完成。

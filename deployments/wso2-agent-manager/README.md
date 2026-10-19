# WSO2 Agent Manager 本地部署

使用官方 `amp/v1.0.0` 发布的工具镜像，在现有 Docker Desktop 内创建专用 k3d 集群 `amp-local`。版本和镜像摘要见 [source.json](source.json)。

官方安装器部署 OpenChoreo、身份服务、Agent Manager API/Console、网关与观测组件；首次安装需要下载多个镜像及 Helm chart。官方最低资源要求是 4 CPU、8 GB 内存。

## 本地配置

- 工具容器：`dascowork-wso2-tools`。
- 管理后台：http://console.amp.localhost:8080
- 后端 API：http://api.amp.localhost:8080
- 身份服务：http://thunder.amp.localhost:8080
- Kubernetes API：`127.0.0.1:6550`。
- 所有发布端口绑定 `127.0.0.1`。
- kubeconfig、Helm 缓存保存在专用 Docker 卷。
- 安装日志与检查结果保存在 `data/`，不纳入 Git。
- 仅适用于本地评估，安装器使用 Docker socket 创建集群。

## 操作

在本目录执行：

```bash
./manage.sh install       # 首次安装；也可继续中断的安装
./manage.sh status        # 查看集群及工作负载
./manage.sh credentials   # 从集群读取管理员登录凭据
./manage.sh stop          # 停止专用集群
./manage.sh start         # 启动现有集群
./manage.sh logs          # 查看安装日志
```

本次实例的管理员账号为 `admin`，密码为 `admin`，已实际登录验证。后续凭据以 `./manage.sh credentials` 读取的集群 Secret 为准。

停止操作保留集群和持久卷；官方 quick-start 的 OpenBao 使用开发模式，完整重启后部分临时密钥可能需要重新初始化，可通过 `./manage.sh install` 重新执行安装器。启动、停止后的恢复流程尚未实测。

如果系统不能解析 `*.amp.localhost`，需要将后台、API 和身份服务域名解析到 `127.0.0.1`；不能只用 IP 访问，因为网关按域名路由。

## 已验证（2026-10-07）

- 官方安装器完成，退出码为 0。
- 控制台 HTTP 200，管理员登录成功，默认组织与默认项目已加载。
- API、数据库、身份服务、网关和观测组件就绪；所有 Deployment 的就绪副本均达到期望值，未发现未就绪的运行中容器。
- 当时 Kubernetes 节点内存占用约 5.7 GiB。
- 详细检查结果见 `data/verification.json`，后台截图见 `data/console.jpg`。
- 尚未接入实际 Agent 或模型，未验证 Agent 部署、推理与评估业务流程。

官方安装器末尾的凭据展示脚本路径有误，不影响安装。本目录的 `credentials` 命令使用正确脚本路径。

## 来源

- [官方发布](https://github.com/wso2/agent-manager/releases/tag/amp/v1.0.0)
- [官方本地安装器](https://github.com/wso2/agent-manager/blob/d006a8e4bba9d8f20c15c4fabc96be2e412b706a/deployments/quick-start/install.sh)
- [官方 k3d 配置](https://github.com/wso2/agent-manager/blob/d006a8e4bba9d8f20c15c4fabc96be2e412b706a/deployments/quick-start/k3d-config.yaml)

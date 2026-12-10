# MIG-11 生产 Dockerfile 构建验证（2026-11-04）

当前结论：**生产后端和前端镜像均未构建通过，失败均发生在外部依赖下载阶段，尚未进入应用编译。两轮分别保留，不重记为应用构建成功。** 本批只补验证、诊断及证据，没有修改生产源码、Dockerfile、依赖锁、Compose、代理或 TLS 设置，没有切换共享部署或调用模型。目标保持推进；[双对话 Stop 修复](litellm-native-stop-isolation-development-20261104.md)仅相关部分继续待用户确认。

## 范围及输入

接续[已授权网关身份配置修复](litellm-mig11-profile-wiring-development-20261104.md)及[隔离部署启动](litellm-mig11-native-deployment-start-development-20261103.md)。此前正常聊天/注销使用现有 JAR 和测试镜像或挂载，不能替代生产 Dockerfile 从源码重新构建的证据。

实际使用原生产 `management/backend/Dockerfile.management` 和 `management/frontend/Dockerfile`，各自原上下文、`--pull=false`、独立镜像标签及本批标签 `094b1e72`。后端保留既有 Maven 缓存与 `-Pdev`；前端保留 pnpm 10.34.5 和 `--frozen-lockfile`。9 份关键部署输入已封存，原有文件和 Git 状态另作前后核对。

完整命令、UTC 开始时间、超时及退出状态见[机器报告](../../management/testing/results/litellm-native-production-build-20261104.json)和[证据索引](../../management/testing/results/litellm-native-production-build-20261104-evidence/README.md)。

## 本机结果

| 轮次 | 后端生产 Dockerfile | 前端生产 Dockerfile |
| --- | --- | --- |
| 第 1 轮 | 36.61 秒后退出 1；获取 `docker/dockerfile:1` 的 Docker Hub 匿名 token 时 TCP 连接超时，未进入 Maven 或源码编译 | 643.33 秒后退出 1；npm 包下载在 TLS 连接建立前被重置（`ECONNRESET`），未进入 `pnpm build:prod` |
| 第 2 轮 | 33.11 秒后退出 1；同一 BuildKit token 获取阶段再次 TCP 连接超时，仍未进入 Maven 或源码编译 | 1200.05 秒到达该轮原定 1200 秒截止时间，客户端终止并取消构建；最后记录下载 981/1694 个依赖，未进入应用编译；无正常进程退出码 |

第 2 轮仅在宿主机及自有容器的短连通性检查返回 200 后执行，输入保持。后续独立 `docker pull docker/dockerfile:1` 在 registry manifest 读取时 TLS 握手超时；没有覆盖现有镜像标签。短请求成功不证明持续下载或 BuildKit resolver 可用，也不能追认首轮失败已修复。

`docker ps -a` 访问本机 daemon，构建还需要获取远端镜像及依赖，两者不是同一个检查。当前 daemon 可访问，不能将该下载故障写成 Docker 全局不可用。已读取到 Docker daemon 的内部代理配置，但未修改；尚无证据认定代理、DNS 或某个网络组件是唯一根因。这些外部连接超时也不能归为此前已处理的 LibreSSL 证书缺 AKI 问题。

首个宿主诊断因自动审批服务流断开而未执行，系统明确说明这不是不安全判定；相同只读请求随后重新通过审批并执行。另有一次诊断误用了 Docker info 的 Go 字段名读取 JSON，初始“未配置代理”结果无效；原件保留为 `docker-daemon-network-metadata-before-json-field-correction.json`，以修正后 `HttpProxy`/`HttpsProxy` 的结果为准。

第二轮首次容器比较也保留为原失败：原基线保存的是 `HostConfig.PortBindings`，该轮采集误用了 `NetworkSettings.Ports`，导致停止容器的配置端口被误判变化。随后只读重采同一配置字段核对，以 `docker-preservation-check-round2-correction.json` 为准；未因此操作容器。

## 开发交付、正式验收及后续

开发交付是本批独立构建记录、只读网络诊断、第二轮执行与证据封存脚本。本批没有生产功能改动；原网关身份配置修复和第 4 轮正常聊天/注销通过结论保持原日期和范围。未重复未受影响的 Desktop 基线或已通过场景。

本机生产镜像构建未通过，镜像内 profile/产物和启动未验。原 28 个容器（其中 8 个运行）的身份、镜像、状态、端口保持，附加容器为零；一次性网络诊断容器已退出删除，未清理其他资源或构建缓存。原有 20,684 份文件不缺失，除归档前版本后新增本批状态的 4 份文档外没有变化；Git HEAD 和暂存区索引保持，9 份生产部署输入保持。

正式验收未执行。生产镜像需在依赖下载条件可用后从原输入重新完成构建，再核对镜像产物及实际启动；不以宿主现有 JAR/dist 或测试镜像替代。共享切换、实际许可/CNY、host/PID/入口、完整新链和旧存量退出仍开放。Stop、预算 failed/systemError、managed 凭据 DELETE 及企业 web_search 的相关待确认范围保持，其余工作继续。

# 企业后端接入已部署的 LiteLLM

此入口连接运维方已部署的原生服务，补齐 Java 管理通道、会话 Key、Hook mTLS 和既有部署证明文件的装配。它不安装 LiteLLM、初始化原生库、提供企业许可或完成发布验收。当前实现与正式验收状态见[实施计划](../../docs/specs/litellm-a04-implementation-plan.md)。

## 准备配置

保留现有 `.env.enterprise`，将[示例](../.env.enterprise-native.example)复制为 `management/.env.enterprise-native`，设置权限 `600` 后填写实际值。该文件已加入忽略规则；不要提交真实凭据，也不要把包含环境变量的 Compose 输出粘贴到报告中。`ENTERPRISE_ENV_FILE`、`ENTERPRISE_NATIVE_ENV_FILE` 可指定其他环境文件，脚本不执行其中的 shell 文本。

原生服务应使用固定参考 core 1.106.0 + enterprise 0.1.76 和当前 `native-policy-v1`。Hook 采用 `LITELLM_SESSION_ADMISSION_V1`；Java profile 固定采用此合同，不读取旧 hold/V2 协议开关。实际原生预算、CNY 定价、企业许可和可访问性需分别核实，填写 `CNY` 只声明配置，不能证明计费正确。

`ENTERPRISE_NATIVE_DEPLOYMENT_ROOT` 指向已准备的目录。整个目录以只读方式挂载为 `/run/daswork-native`，缺失目录不由 Compose 自动创建。目录应只包含本后端需要的文件，不存放 Hook 客户端私钥或其他无关秘密：

| 文件 | 来源及用途 |
| --- | --- |
| `admin-trust.p12` | 管理 API 服务端 CA 的 PKCS12 trust store；另填实际服务端证书 DER SHA256 pin |
| `control-server.p12` | Java 独立 Hook 通道的服务端证书与私钥，含实际访问主机 SAN |
| `control-trust.p12` | 信任 Hook 客户端 CA 的 PKCS12 trust store |
| `fleet-manifest.json` | 现有 fleet 合同的实际部署范围清单 |
| `fleet-trust.json` | 现有采集者身份和签名公钥信任文件 |
| `direct-route.json` | 与 Desktop 推理 URL 一致的现有直属入口路由合同 |
| `worker-channels.json` | 现有逐 worker 管理通道合同 |

四份 JSON 各有独立 SHA256 配置，继续由既有 Java 服务校验内容、摘要及关联；此入口不生成或替换信任事实。不复制测试清单、证书、镜像 pin、模拟许可或旧捕获结果。原生实际部署、host/PID 映射、直属入口采集与导入仍使用既有 [fleet](../scripts/litellm_fleet.py)、[PID 映射](../scripts/litellm_local_pid_map.py)和[入口采集器](../scripts/litellm_direct_ingress.py)。当前直属入口合同仅支持其已实现的单 worker、Docker 发布、字面 IPv4 场景；DNS、负载均衡或多实例不能套用此证明。

管理 `origin` 是 Java 可访问的 HTTPS 根地址，不能带 `/v1`；推理 URL 是 Desktop 可访问且与直属路由一致的 HTTPS `/v1` 地址，不能携带凭据。两者各自解析，不能因管理端可达就宣称 Desktop 可达。原生 master key 仅传给 Java 管理通道。

`ENTERPRISE_NATIVE_SERVICE_IDENTITIES` 使用既有 `id:gateway-id:客户端证书DER-SHA256` 格式。原生 Hook 的 `DASWORK_NATIVE_CONTROL_ORIGIN` 指向本入口的 Java mTLS 监听器，并配置该监听器的服务端 pin、CA 和客户端证书/私钥；这些保留在原生侧。Java 容器监听 `0.0.0.0:9443`，主机默认只发布到 `127.0.0.1:19443`。跨主机部署时由运维配置受信绑定地址、网络访问规则和正确证书 SAN；不要用代理传入的证书头替代物理 mTLS。服务身份继续按既有不可变注册规则处理，不能覆盖已有身份。

`ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID` 必须显式填写上述注册列表中用于 Desktop Bootstrap 归属的身份 `id`，该身份须已注册且为 LIVE。它不是 `gateway-id` 或完整注册项；系统不自动选择列表首项。Compose 拒绝缺值或空值，Bootstrap 继续由既有归属服务核对配置身份及当前注册状态。

会话 Key 交付复用既有无持久化 `delivery-redis` 的 DB 1 和交付加密配置，不新增 Redis 或消费镜像库。正常 Desktop 时长沿用现有 `ENTERPRISE_DESKTOP_SESSION_DURATION_SECONDS`，默认 86400 秒；Java 与 Key 分别计时，重试、核对及授权更新不续期。

## 检查和显式启用

在 `management/` 中执行：

```sh
scripts/enterprise-native-compose.sh
```

无参数只运行 `docker compose config --quiet`，缺少必要环境值会失败，不启动服务或输出凭据。此检查只核对 Compose 配置，不验证证书内容、许可、JSON 关联或端到端可用性。原有 `enterprise-compose.sh` 保持原入口；切换后应统一使用带原生覆盖的入口，避免后续操作遗漏 profile 和挂载。

在独立环境完成当前新链验收及存量退出核对后，运维可显式运行：

```sh
scripts/enterprise-native-compose.sh up -d --build backend
```

这会替换目标企业后端，须在相应部署变更范围内操作；本文及本批检查没有执行该命令。不得用删除卷、改写已应用 SQL 或重新发送未知写入解决切换问题。配置改变需要重启后端；既有证书、摘要、会话、授权和 UNKNOWN 保护继续由原服务负责，错误配置按原机制拒绝，不回退旧链。

正式切换前仍须确认 Java/Main/Hook/helper 的版本协调、原生许可/CNY、实际部署范围与当前采集、完整新链故障矩阵、原对象及未知结果清理和数据库兼容。本入口检查或启动成功均不能替代这些验收。

## 隔离启动验证

已有本机镜像和打包 JAR 时，可使用[测试入口](../testing/native-deployment-smoke.py)核对实际 profile 启动、凭据通道及物理 mTLS/未知会话拒绝。它在唯一测试项目中追加覆盖，不替换共享后端；初始化的原生 schema 仅属于全新测试库，不能用于生产迁移。需要 Docker、Compose、Python 3、openssl 和 JDK 的 `keytool`；本机还需已有 `postgres:17-alpine`、`redis:7.4-alpine` 镜像，测试记录实际解析的镜像 ID，不拉取/构建镜像。默认 JAR 为 `backend/ruoyi-admin/target/ruoyi-admin.jar`，其内 profile 必须与当前源码一致。

在仓库根目录执行，镜像名称和完整 ID 均填写本机已核实的值，输出目录必须不存在：

```sh
python3 management/testing/native-deployment-smoke.py --run \
  --native-image "$NATIVE_SMOKE_IMAGE" --native-image-id "$NATIVE_SMOKE_IMAGE_ID" \
  --java-image "$JAVA_SMOKE_IMAGE" --java-image-id "$JAVA_SMOKE_IMAGE_ID" \
  --output-dir /tmp/全新隔离启动结果目录
```

测试使用临时证书、声明文件及合成凭据，没有许可 mock、模型或付费请求。普通独立 bridge 不代表外网阻断；退出前按标签核对并清理自身容器/网络/卷，检查原有容器身份及状态。失败记录保留，不覆盖旧轮次；清理失败时保留临时目录供所属资源清理。成功只证明该测试范围，不能把测试声明文件当作完整部署证明，不能替代正常会话、实际许可/CNY 或正式切换。[本机分轮结果](../../docs/specs/litellm-mig11-native-deployment-start-development-20261103.md)与[测试说明](../testing/README.md)记录适用范围。

# Docker 直连入口与原检查来源

> 2026-10-27 适用范围调整：按[新 ADR](../../../docs/adr/2026-10-27-litellm-task-key-without-continuous-process-evidence.md)，本合同的持续入口/PID/采集签名与短时来源有效期不再是任务 Key、目录/模型资格或 D01 的直接/间接硬前置。下文保留旧实现及按需部署诊断的证据格式，代码迁移待完成；正常 Key 依赖变化时同步核验和实际原生认证，不要求部署方持续上传本合同的签名链。

此增量为 L04/L14 接入一个明确的开发测试拓扑：`DOCKER_PUBLISHED_SINGLE_WORKER_V1`。它把实际发布的 Docker 端口、容器入口和当前签名宿主 PID 对照，与原检查观察到的模型、凭据及完整价格关联。它依赖部署采集器的签名报告，不提供独立设备/OS 证明、连续事件历史或资源退役许可。

## 支持的拓扑

完整 fleet 清单必须恰有一台主机、一个服务、一个副本。入口为带显式端口的 IPv4 字面量 HTTPS origin，不能使用 DNS、LB 或代理地址；实际 Docker 发布必须恰为该 IP/端口到 `4000/tcp`。共享 PID namespace、host/none 网络及隐式 worker 数量均拒绝。

容器 ENTRYPOINT 必须恰为以下数组：

```json
["/app/.venv/bin/python", "-m", "uvicorn", "daswork_native_policy.app:create_app", "--factory"]
```

参数必须显式含 `--host 0.0.0.0 --port 4000 --workers 1 --lifespan on --ssl-keyfile <绝对路径> --ssl-certfile <绝对路径>`，不得增加其他参数、重复参数或启动 shell 包装。Prisma 初始化应先独立执行。证书和凭据仍由部署管理；制品只保留参数摘要，不输出参数或私钥路径。

采集前后均核对 Engine、完整企业/环境容器集合、容器 ID、镜像内容 ID、宿主入口 PID、启动时间、重启次数、命令与端口。其他拓扑保持 `BLOCKED`；不能为匹配本 profile 删去清单中实际存在的主机、副本或服务。镜像 pin 可为精确 Docker image 内容 ID 或精确 RepoDigest；本地构建镜像没有 RepoDigest 时不编造该字段，也不把内容 ID 当供应链证明。

## 部署配置和采集

沿用[实例盘点合同](../../../docs/specs/litellm-compose-fleet-inventory-contract.md)中的 fleet、主机、公钥、进程盘点、宿主 PID 对照及 worker 通道配置。新增独立 `direct-route.json`，严格只有下面八个字段；示例 UUID、摘要及端口需替换为实际值：

```json
{
  "schemaVersion": 1,
  "kind": "DASWORK_LITELLM_DIRECT_ROUTE_V1",
  "profile": "DOCKER_PUBLISHED_SINGLE_WORKER_V1",
  "enterpriseId": "00000000-0000-4000-8000-000000000001",
  "environment": "development",
  "manifestSha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "hostId": "00000000-0000-4000-8000-000000000002",
  "origin": "https://127.0.0.1:14000"
}
```

Java 同时配置 `enterprise.ai.native-fleet.direct-route-path` 和 `direct-route-sha256`；文件必须是绝对路径普通文件，按原始字节固定摘要。两者都为空时保持未接入，部分配置、错误文件或不支持的拓扑拒绝启动。实际 `enterprise.ai.native-credential.inference-base-url` 必须使用相同 origin，只允许空路径、`/v1` 或 `/v1/`。配置替换需重启服务，不能通过上传观察注册新入口。

在受控运维端，先采集并提交原 host observation、census 和 PID map，再生成独立入口观察。输出文件必须不存在：

```sh
python3 management/scripts/litellm_direct_ingress.py observe \
  --manifest "$FLEET_ABSOLUTE_PATH" --manifest-sha256 "$FLEET_SHA256" \
  --route "$ROUTE_ABSOLUTE_PATH" --route-sha256 "$ROUTE_SHA256" \
  --snapshot "$HOST_OBSERVATION_ABSOLUTE_PATH" --snapshot-sha256 "$HOST_OBSERVATION_SHA256" \
  --output "$NEW_INGRESS_ABSOLUTE_PATH"

python3 management/scripts/litellm_direct_ingress.py sign \
  --observation "$NEW_INGRESS_ABSOLUTE_PATH" --sha256 "$INGRESS_SHA256" \
  --collector-id "$COLLECTOR_ID" --private-key "$PRIVATE_KEY_ABSOLUTE_PATH" \
  --output "$NEW_SIGNATURE_ABSOLUTE_PATH"
```

签名域为 `DASWORK_LITELLM_DIRECT_INGRESS_SIGNATURE_V1`，不能借用 host/census/PID map 签名。Web AI 管理员向 `POST /enterprise/ai/native-fleet/direct-ingresses` 提交原字节，使用 `Content-Type: application/octet-stream`、`X-Daswork-AI-Contract: LITELLM_NATIVE_V1`、`X-Daswork-Fleet-Collector` 和 `X-Daswork-Fleet-Signature`。GET `/{captureId}` 只返回脱敏回执；不返回原字节、签名、PID 或 Docker 配置。

旧来源观察最长 60 秒，原 host 来源最长 300 秒；接纳和读取时重新核对签名及最新原来源。精确重放只返回首次回执，不刷新期限。这些期限仅决定该份观察能否用于对应进程诊断，不再要求部署方为日常任务持续补充签名链；过期不单独阻断 Key 或使已确认业务版本失效。运行时代码对这一目标的迁移尚未完成。

## 原检查和资格

以下为旧来源与资格关联的实现记录。2026-10-27 新目标取消其中持续来源门禁及其 SQL/模型资格间接影响，变更时的模型/凭据/价格和原生权限核验继续保留；不能只跳过最外层 Key 判断，也不能把诊断缺项标为已通过。

预检先通过原声明通道的模型、原凭据 HMAC、完整价格及原生价格保持核对，再把唯一观察进程与直连入口和当前 PID map 对应。三者匹配时，才移除 `NATIVE_FLEET_COMPLETENESS_UNVERIFIED` 和 `NATIVE_MODEL_DEPLOYMENT_ADOPTION_UNVERIFIED`，其余预算、Main、成本及许可条件继续独立核对。

V017 新增只追加的入口观察及原检查服务范围来源。在原 ACCEPTED 检查事务内，保存不超过 10 秒的同一进程观察，必须早于 Key 签发和原报告。生产 SERVING_FLEET 判定只接受同一原检查、报告摘要、成本及当前业务绑定，并重新核对当前有效签名入口/PID 链。来源刷新只允许同一容器、镜像、入口 PID、启动时间、重启次数和命令；进程 namespace、启动 ticks 或原业务版本变化时，旧报告不能沿用。历史检查不补造来源。

此来源与 COST、原生费用 FEES 分别判定；不单独授予模型资格、员工使用权或退役许可。支持该拓扑不代表已配置真实环境，也不能宣称多主机/LB 的全部范围通过。真实供应商审核及完整诊断→报告→激活→员工链仍需单独联验。

当前资格复核的是当前入口/PID 链，模型、凭据和价格采用仍引用原检查时的观察；本轮没有追加运行期间原生配置漂移的持续观察。该限制与实际部署及完整采用验收一并保留，不能把入口刷新等同于重新核验模型配置。

## 验证边界

`test_litellm_direct_ingress.py` 检查采集和签名；`NativeFleetObservationIT` 使用明确进程/通道夹具，核对生产签名读取、当前 PID 链及来源刷新；`NativeModelQualificationCostSourceIT` 使用明确的入口权威 mock，核对原检查事务、V017 SQL 约束和原报告资格，不将 mock 当实际 Docker 来源。

实际 Docker 联验可显式运行以下命令。仅使用已安装的固定镜像，创建并回收独立 PostgreSQL、初始化容器和真实 native 入口，不调用模型、不模拟企业许可证：

```sh
PATH=/usr/local/bin:$PATH python3 management/testing/fleet/docker_direct_ingress_it.py \
  --image daswork/litellm-native-policy:246c0e12-price-retention-v1 \
  --image-id sha256:47ce987724f200fb30fb7f34c9ee70708ac21b9bfd2f586bd05d40b90fa33781 \
  --enterprise-id "$TEST_ENTERPRISE_UUID" --output-dir "$NEW_TEST_OUTPUT_ABSOLUTE_PATH"
```

该实际容器检查只验证发布入口、namespace PID 1、额外同范围容器拒绝及原容器重启后旧来源拒绝，不验证真实宿主 PID map 的完整 Java 业务链，不授予业务资格。

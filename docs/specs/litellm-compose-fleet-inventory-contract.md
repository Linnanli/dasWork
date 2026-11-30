# LiteLLM Compose 实例盘点采集合同（历史设计）

> **不用于现行运维。** fleet、PID 和逐 worker 采集链已移除，下文命令不能用于当前工作树。单实例健康核对见[产品部署手册](../../deployments/daswork/README.md)，多节点需求见[延期计划](litellm-multi-instance-deferred-plan-20261107.md)。

2026-11-07 多实例专项延期至 [Issue #8](https://github.com/Linnanli/dasWork/issues/8)。此前 10 月 30 日已取消持续采集与会话 Key 的关联以及 L17 自动退役，见[原 A04 计划](litellm-a04-implementation-plan.md)。以下保留原采集格式、验证范围及必要清理的区别。

> 2026-10-27 适用范围调整：按[任务 Key 解耦 ADR](../adr/2026-10-27-litellm-task-key-without-continuous-process-evidence.md)，持续盘点、PID 对照和采集签名不再作为任务 Key 或目录/模型资格/D01 的直接和间接门禁。本文保留部署诊断的采集格式与历史证据，不要求为日常 Key 持续刷新；代码依赖待按[计划 3.2](litellm-a04-implementation-plan.md#32-任务-key-门禁简化2026-10-27-采纳)迁移，变化时配置核验及资源安全退役仍保留。

2026-10-17 的人工采集入口沿用[旧部署位置合同](litellm-compose-deployment-layout.md)。当时的 [litellm_fleet.py](https://github.com/Linnanli/dasWork/blob/8a6f31e829a4573e4dd03f1635628f5b7e353adc/management/scripts/litellm_fleet.py) 使用 Python 3.9+ 标准库和 POSIX 运维端的 Docker CLI。

2026-10-22 补充：[单 worker 直连入口来源](../../management/testing/native-source-contract/native-direct-ingress.md)在明确拓扑下核对实际发布端口、当前签名 PID 链与原模型观察，V017 保存到原检查并条件判定 SERVING_FLEET。本文下方按日期保留历史交付边界和退役迁移编号；当前新安装使用 V009 原生基线及后续增量，不重新执行旧 V065–V067。该增量不提供其他拓扑、连续事件历史或退役许可，完整业务链仍未验收。

## 当前交付范围

支持校验部署清单、读取各预期 Docker Engine 的容器元数据、比较两次原快照；也支持从固定摘要的 `host.json` 校验节点绑定并仅采集该节点。没有默认清单、自动发现服务器、定时任务或 Web 接口，没有向管理服务挂载 Docker socket；本文件也不创建正式服务器上的目录或配置。实际主机、受控 Docker context、正式镜像摘要及发布材料仍未提供。

快照固定 `scope=CONTAINER_METADATA_ONLY`、`retirementConclusion=UNVERIFIED`。文件 SHA-256 只固定读取字节，不能证明输入来自受信部署端；采集器尚未接入可信来源校验、后端完整 fleet 投影或原进程退役消费者。

## 清单输入

推荐文件 `/etc/daswork/litellm/fleet.json`，由部署控制端维护。所有层级均拒绝未知或缺失字段；原文件必须是绝对路径的普通文件，末级符号链接拒绝，UTF-8 JSON 最大 1 MiB，拒绝重复键、无穷值及尾随文档。每次命令显式传入原始文件字节的 SHA-256；重排 JSON 或修改空白后必须重新核对摘要。父目录和运维端 Docker context 由宿主权限管理。

| 字段 | 约束 |
| --- | --- |
| `schemaVersion` | 整数 `1` |
| `enterpriseId` | 小写规范 UUID，实际企业身份；不能使用夹具身份 |
| `environment` | 1–128 字符的公开稳定引用，首位字母或数字，其余限字母、数字、点、下划线、冒号和连字符 |
| `revision` | 正十进制**字符串**，最大 `9223372036854775807`；禁止转为 JavaScript number |
| `issuedAt`、`validUntil` | UTC `Z` 时间，前者早于后者；校验和采集时须处于有效期 |
| `nativeVersion` | 恰为 `core: "1.106.0"`、`enterprise: "0.1.76"`、`referenceCommit: "246c0e126b6ef09654af058a9f0cb966ad78c18d"` |
| `hosts` | 1–64 个主机条目；不能以空数组表示完整范围 |

每个主机条目恰含以下字段：

| 字段 | 约束 |
| --- | --- |
| `hostId` | 小写规范 UUID，稳定主机身份，不因容器替换而变化 |
| `dockerContext` | 运维端预先配置的受控 context 名；1–64 字符，首位字母或数字，其余限字母、数字、点、下划线和连字符；不是 URL、凭据或任意命令 |
| `dockerEngineId` | 在目标服务器核对的 Docker Engine ID，使用与 `environment` 相同的稳定引用字符规则 |
| `composeProject` | 1–63 字符，首位小写字母或数字，其余限小写字母、数字、下划线和连字符 |
| `services` | 1–16 个预期服务条目，服务名在本主机内唯一 |

每个服务条目恰含 `serviceName`、`releaseId`、`imageDigest`、`expectedReplicas`。服务名为 1–63 字符，首位字母或数字，其余限字母、数字、点、下划线和连字符；发布引用使用稳定引用字符规则；镜像摘要必须是 `sha256:` 加 64 位小写十六进制，命中实际 image 内容 ID 或 RepoDigest；本地镜像没有 RepoDigest 时不编造该字段，内容 ID 不提供供应链证明。预期副本为整数 1–128。单机合计最多 512 副本，全清单最多 4096。`hostId`、context、Engine ID 在清单内分别唯一；同一 Engine 上的多服务统一放入该主机条目。

本版本以预先核对的 context 加 Engine ID 绑定实际管理端点，不在清单或快照中保存 SSH/TLS 连接凭据。地址和连接权限在运维端单独管理；同名 context 指向其他 Engine 时立即保留缺口。`nativeVersion` 是部署端声明的目标版本，镜像 digest 命中也不能替代实际二进制版本、授权、插件或运行资格核验。`host.json` 的字段和运行加载入口见下节。节点配置只选择原清单中的主机，不允许另填或覆盖 Docker context、Engine、Compose 项目和服务。

## 节点配置与单节点采集

推荐节点文件 `/etc/daswork/litellm/host.json`，与完整 `fleet.json` 一起由部署流程维护。它必须是绝对路径普通文件，末级符号链接拒绝，UTF-8 JSON 最大 64 KiB；沿用重复键、未知字段和文件字节摘要校验。每次命令独立传入节点文件 SHA-256；文件摘要仅固定内容，不证明可信来源。

节点文件恰含以下字段：

| 字段 | 约束 |
| --- | --- |
| `schemaVersion` | 整数 `1`，拒绝布尔值 |
| `kind` | 恰为 `DASWORK_LITELLM_COMPOSE_HOST_BINDING_V1` |
| `enterpriseId`、`environment` | 与原清单完全一致 |
| `hostId` | 原清单内已登记的稳定主机 UUID |
| `fleetRevision` | 与原清单 `revision` 完全一致的十进制字符串，不转为浮点数 |
| `fleetSha256` | 与本次显式传入并核对的 `fleet.json` 原始字节 SHA-256 完全一致 |

清单修订或字节变化后必须同步更新相应节点绑定，不能沿用旧修订或只比较语义相同的 JSON。没有默认 hostId、hostname 回退、自动选第一台主机或另一个清单的回退。额外的 context、地址、Key、license 或资格字段均拒绝。在构造 Docker 采集器前核对两份文件；绑定不符退出 `2`，不采集、不写快照。`validate-host` 只验证配置对应关系，不访问 Docker，也不证明该主机实际存在。

可在对应节点或受控运维端运行以下命令；Docker context 仍由运维预配，连接目标须通过实际 Engine ID 核对。`host.json` 声明采集目标，不能证明采集进程正在目标操作系统上运行，也不能替代设备/进程证明。

```sh
python3 management/scripts/litellm_fleet.py validate-host \
  --manifest /etc/daswork/litellm/fleet.json --sha256 "$FLEET_SHA256" \
  --host-file /etc/daswork/litellm/host.json --host-sha256 "$HOST_SHA256"

python3 management/scripts/litellm_fleet.py observe-host \
  --manifest /etc/daswork/litellm/fleet.json --sha256 "$FLEET_SHA256" \
  --host-file /etc/daswork/litellm/host.json --host-sha256 "$HOST_SHA256" \
  --output "$NEW_HOST_SNAPSHOT_ABSOLUTE_PATH"
```

`observe-host` 只查询选定条目的受控 context，Engine 不符时仅保留 `UNAVAILABLE` 及已观察 Engine ID，不继续读取容器。清单到期、容器集合变化、额外服务等继续沿用缺口处理。输出保留完整原清单、节点绑定、两份输入摘要以及该节点的一条观察，不缩小清单来伪装完整范围；其他节点没有被采集。其 `kind=DASWORK_LITELLM_COMPOSE_HOST_SNAPSHOT_V1`、`scope=HOST_CONTAINER_METADATA_ONLY`，阻断原因额外保留 `ONLY_ONE_DECLARED_HOST_COLLECTED`，结论始终 `UNVERIFIED`。即使清单只含一台主机，也不因此声明完整来源已经核验。

既有 `compare` 支持同一 hostId 的两个单节点快照，保留原节点文件摘要、原/新容器完整 ID 和重启/替换事实，输出独立 `DASWORK_LITELLM_COMPOSE_HOST_COMPARISON_V1` 与相同单节点 scope。混用完整清单快照和单节点快照，或比较不同 hostId，均在写出文件前拒绝；Engine、context 变化按原身份保留。单节点快照不会自动合并或导入后端退役来源，新容器不继承旧 ACK。

Python 3.9 的时间解析现在接受 Docker 的 1–9 位小数秒。时间比较使用 Python datetime 的微秒精度，证据保留原始纳秒字符串，不改写 Docker 观察；它不证明两个快照之间的事件完整。

## 容器发现及核对

对每个预期 Engine，先核对实际 Engine ID，再读取下列两个范围的容器并集，包含已停止容器：

1. `com.docker.compose.project=<composeProject>`。
2. 同时带 `io.daswork.litellm.enterprise-id=<enterpriseId>` 与 `io.daswork.litellm.environment=<environment>`。

部署流程还须为容器设置公开发布引用 `io.daswork.litellm.release-id`，并由真实 Compose 提供 `project`、`service`、`container-number`、`oneoff` 标签。标签是可改写元数据，不作为独立证明。第二个范围用于发现同企业、同环境却落在其他项目的容器；第一个范围中的所有服务都必须在清单登记，额外服务不能被静默过滤。

只读取完整容器 ID、名称、镜像 ID、上述标签、状态、`StartedAt`、`RestartCount`、Docker `State.Pid`、可选健康状态和镜像 RepoDigest 的 SHA-256 部分。`State.Pid` 仅表示 Engine 报告的容器入口进程，不是容器中全部 LiteLLM worker 的身份或代次。没有健康检查时记录 `health=null`，不因此宣称服务已就绪。不会读取容器环境变量、命令、挂载、日志或执行容器内命令。

容器、镜像和宿主查询只使用 Docker `info`、`container ls`、带字段白名单的 `container inspect` 和 `image inspect`，不执行拉取、启动、停止、删除或部署。每条子命令有 30 秒期限、1 MiB 标准输出及 16 KiB 错误输出上限；对外只返回固定错误码，不转发 Docker 原始错误内容。

完成前再次列举容器、读取元数据并核对 Engine ID。前后变化、缺副本、额外或重复副本、跨项目、未知服务、标签/发布/镜像不符、非运行状态、健康检查未就绪、不可达或采集中到期，均保留 `INCOMPLETE` / `UNAVAILABLE` 及原已取得事实。清单包含的每台主机都保留结果，不能通过跳过失败主机缩小分母。

`OBSERVED` 仅表示**已声明范围内此次容器元数据核对未发现上述问题**。未列入清单的服务器，以及既不属于预期项目也不带正确归属标签的容器，无法由该查询证明不存在；因此始终保留 `FLEET_COMPLETENESS_NOT_ATTESTED`。真实部署所有者仍须给出完整预期范围和来源。

## 命令及证据

运维端先核对原文件和摘要，再从仓库根目录运行；以下变量由真实部署流程提供，不含密码、Key 或 license：

```sh
python3 management/scripts/litellm_fleet.py validate \
  --manifest /etc/daswork/litellm/fleet.json --sha256 "$FLEET_SHA256"

python3 management/scripts/litellm_fleet.py observe \
  --manifest /etc/daswork/litellm/fleet.json --sha256 "$FLEET_SHA256" \
  --output "$NEW_SNAPSHOT_ABSOLUTE_PATH"

python3 management/scripts/litellm_fleet.py compare \
  --before "$BEFORE_SNAPSHOT_ABSOLUTE_PATH" --before-sha256 "$BEFORE_SHA256" \
  --after "$AFTER_SNAPSHOT_ABSOLUTE_PATH" --after-sha256 "$AFTER_SHA256" \
  --output "$NEW_COMPARISON_ABSOLUTE_PATH"
```

输出目录应由运维预先准备，推荐 `/var/lib/daswork/litellm/evidence/`，输出文件名须每次不同。以 0600 权限写临时文件、fsync 后独占发布，不覆盖已有文件或末级链接；命令返回写出文件的原字节 SHA-256。宿主账号仍可能改写这些文件，故不能把文件权限或摘要称为不可篡改审计。

退出码 `0` 表示校验成功，或本次文件已写出且没有观察问题；`3` 表示已写出文件但存在观察问题；`2` 表示输入、输出或采集器初始化错误。`0` 也始终不授予退役资格。

快照保留原清单、其摘要、采集编号/时间、每台主机的前后容器列表、已读取容器事实与缺口。比较命令只接受同企业、同环境且先后不重叠的两个严格快照，保留旧新完整身份、原摘要和采集编号；清单修订倒退或同修订换字节明确报告问题。

启动时间/重启计数/入口 PID 变化标记为 `CONTAINER_RESTART_OR_PROCESS_CHANGE`。只有同 Engine、项目、服务副本且两次均完整观察时，才另记 `COMPOSE_SLOT_REPLACEMENT_OBSERVED` 并保留旧新 ID。`CONTAINER_NO_LONGER_OBSERVED` 仅说明后次没有观察到，尤其主机不可达时不能改称已删除。快照间的重启可能遗漏，未读取连续 Docker 事件流，不能声称具有完整事件历史。新容器或新进程没有继承旧进程停流 ACK。

## 后续闭环与验证

仍需真实部署所有者的完整清单、受信采集来源、连续事件/缺口对账、容器内全部原生 worker 身份、原进程原通道停流回执，以及原模型创建发送者、执行、Provider 与费用未决项核对。本工具没有调用停流或删除接口，没有将快照导入后端资格判断。容器数为零不能证明 Provider 结束或费用结清。

检查入口见 [测试说明](https://github.com/Linnanli/dasWork/blob/e1d3bcc4fe1dab00ee54f5ade718ef86da0b94f1/management/testing/README.md#L863)。本轮 14 项单元检查通过；真实本机 Docker 联验覆盖采集、原容器重启、额外停止服务、同企业其他项目容器、同副本替换、原身份保留、秘密字段不进入文件及本次容器清理。联验使用已缓存 PostgreSQL 镜像的 `sleep` 入口，只验证 Docker 元数据行为，**不是 LiteLLM 固定版本或企业预算验收**；详情见 [阶段报告](../../management/testing/results/litellm-native-compose-fleet-20261017.json)。

首期仍为 TRUSTED_MAIN_V1，独立客户端服务/进程证明和 A11 延期；认证异常中断，不改 Codex core/app-server/rollout-trace 或授权校验。本轮无生产部署、迁移或模型调用，累计付费仍为 0 次/CNY0.00，原 CNY1.00 上限不变。完整 Restricted Key 同次结果/费用、原生管理闭环、A08 模板/实际工具/附件/确认限额撤权活动及 AT-PIPE/AT-BUNDLE、有效企业授权下 CNY 验收继续保留。

## 2026-10-18 节点加载增量验证

新增严格节点绑定、`validate-host` / `observe-host` 和单节点比较；同时修复 Python 3.9 对 Docker 纳秒时间戳的解析兼容性。单元验证及真实本机 Docker 联验的命令、结果和实际保留证据见 [本轮报告](../../management/testing/results/litellm-native-compose-host-20261018.json)。历史完整清单采集行为保持，正式清单、可信采集来源、全部 worker、连续事件、原进程停流与费用核对仍未接入；本次没有部署正式服务或进行模型调用。

## 2026-10-18：采集器签名与后端原观察接纳

既有“后端尚未接入来源”的历史状态由本节替代：现在提供部署端固定公钥的 Ed25519 来源校验、原字节不可变入库、原回执查询及当前声明范围的容器元数据覆盖。正式服务器、受信公钥和清单仍未提供，默认 NOT_CONFIGURED；单元测试和隔离数据库内的合成材料不算正式来源。

### 部署输入与责任

管理后端只读加载 `/etc/daswork/litellm/fleet.json` 与 `/etc/daswork/litellm/fleet-trust.json`，分别通过 `enterprise.ai.native-fleet.manifest-path` / `manifest-sha256` 和 `trust-path` / `trust-sha256` 显式指定。空配置不选择默认路径；部分配置、相对路径、末级链接、非普通文件、超过 1 MiB、摘要不符、重复/未知字段或非法 UTF-8 均启动失败。父目录、文件所有者与全部后端副本的配置分发由部署方管理。文件加载后固定，修改/撤销采集器必须更新可信文件及摘要并显式重启全部相关管理后端；本实现不是实时密钥撤销服务。旧观察保留原 trust 摘要，不自动升级到新公钥配置。

`fleet-trust.json` 恰含 schemaVersion=1、kind=DASWORK_LITELLM_FLEET_TRUST_V1、enterpriseId、environment、fleetRevision、fleetSha256、issuedAt、validUntil、collectors。企业/环境/修订/摘要必须与原始 fleet 文件一致，信任有效期位于该清单有效期内。collectors 为 1–64 个条目，每条恰含 id、publicKey、hostIds；id 为 1–64 字符公开引用，首位字母或数字，其余限字母、数字、点、下划线、连字符；publicKey 为规范 Base64 的 Ed25519 SPKI DER 公钥，hostIds 为其唯一负责的稳定主机 UUID 集合。

主机分配互不重叠，合计必须覆盖原清单全部主机；一个采集器负责一台主机，或由单一采集器负责完整清单。未支持任意多节点子集采集。采集器 ID、公钥分别唯一；Web 用户和提交文件不能增加公钥、主机或扩大授权范围。仅持有管理账号不够，提交还须含部署公钥对应的签名。

私钥由采集运维端保管，例如运维节点 `/etc/daswork/litellm/secrets/fleet-collector-ed25519.pem`，管理后端不读取、接收或分发私钥。源身份以部署方信任的公钥为边界，不能因此声称采集器二进制、实际 Docker Engine 或机器已取得独立远程证明；私钥持有者能够签署其声明的元数据。

### 签名与提交

新增 `sign` 命令依赖运维端已有支持 Ed25519 的 OpenSSL，仍不联网、不上传、不部署和不修改 Docker。原快照继续由 observe/observe-host 生成；sign 先核对快照原字节摘要及严格格式，再用 0600/0400 等无组/其他用户权限的绝对路径普通私钥签名。末级链接拒绝，使用首次安全读取的原字节生成临时 0600 密钥副本，结束删除。OpenSSL 错误、私钥和路径不进入输出；不支持交互式私钥口令。

```sh
python3 management/scripts/litellm_fleet.py sign   --snapshot "$ORIGINAL_SNAPSHOT_ABSOLUTE_PATH" --sha256 "$SNAPSHOT_SHA256"   --collector-id "$COLLECTOR_ID"   --private-key /etc/daswork/litellm/secrets/fleet-collector-ed25519.pem   --output "$NEW_SIGNATURE_ABSOLUTE_PATH"
```

签名消息是 UTF-8/ASCII 的四行：`DASWORK_LITELLM_FLEET_SIGNATURE_V1`、collectorId、原快照 SHA-256、末尾换行。detached signature 文件包含 schemaVersion、kind、collectorId、snapshotSha256 和规范 Base64 signature，没有私钥。签名文件沿用独占创建及 0600，不能覆盖原文件。

Web AI 管理员经正常管理认证调用 POST `/enterprise/ai/native-fleet/observations`，必须提供 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`、`X-Daswork-Fleet-Collector`、`X-Daswork-Fleet-Signature` 和 `Content-Type: application/octet-stream`，body 为原快照字节，禁止重新序列化。输入最多 16 MiB；不依赖 Content-Length 才实施上限。API 没有文件路径、Docker socket、签名私钥、信任注册或部署能力；部门管理员、员工、Desktop 和改密会话均无权调用。

后端核验真实数据库企业身份、固定完整清单语义与原摘要声明、受管主机分配、实际 Ed25519 签名、所有白名单字段及时间；重复键、未知字段、缺失可空字段、类型强转、假版本、未来时间及伪造“干净”容器状态拒绝。clean OBSERVED 另核对 Engine、完整首尾容器集合、服务/副本/归属/发布/镜像及运行/健康状态；INCOMPLETE/UNAVAILABLE 可以保留，不能删掉失败主机。manifestSha256 是签名者对其读取原清单字节的声明，后端同时比较部署端原文件的精确摘要和解析语义；hostBindingSha256 也只保留原节点文件摘要声明，未上传节点原文件，不将摘要自身当成独立证明。

### 原回执与当前覆盖

V065 为每个 captureId 保留原快照 bytea、签名、来源公钥摘要、fleet/trust 摘要、原时间和主机范围；写入及首次回执在同一独立短事务提交后返回，不允许嵌套业务事务。数据库触发器固定接纳时间，拒绝 UPDATE/DELETE、重复主机、跨企业、越界时间和同采集器/清单的时间重叠或倒退。数据库所有者仍属受信边界，不把此表称为对数据库管理员不可篡改。

同一 captureId、原字节摘要、来源、签名与配置仅返回首次回执；重用编号或换内容冲突。新观察自原 finishedAt 起最多 300 秒可用，且不超过信任有效期；新到达不重置期限。重复提交过期的已接纳观察仍返回原回执，不使其重新成为当前观察。不同 trust 配置下不能复用原编号冒充新来源；历史 GET 仍保留旧回执。

GET `/enterprise/ai/native-fleet/observations/{captureId}` 仅返回脱敏原回执；GET `/enterprise/ai/native-fleet/current` 按当前 fleet/trust 与每个独立采集器的最新原观察核对全部预期 hostId，缺失/过期不缩小分母。全部当前且未见问题时仅显示 CURRENT_DECLARED_METADATA；否则 INCOMPLETE。当前读取不返回原字节、签名、公钥、Docker context、容器 PID、秘密或主机文件路径，不触发重采集、停流或新写入。

sourceAuthentication=ED25519_VERIFIED 只表示本次输入来源签名匹配部署公钥。retirementConclusion 始终 UNVERIFIED，仍保留完整服务器集合未独立核验、全部原生 worker 未接入、连续事件未接入及 Provider/费用未核对原因。单节点当前观察只能贡献该节点的声明范围，不能继承原容器/原进程排空 ACK。已有退役依赖视图、物理删除门禁和模型采用资格未改变。

验证命令与边界见管理测试 README。本增量不宣称正式主机已连接、企业授权有效、CNY 已验收或独立客户端证明已完成，不进行生产部署/迁移、推理、暂存或提交。

## 2026-10-18：当前原观察的内部读取投影

`NativeFleetService.declaredMetadata()` 在业务根锁内按当前清单、信任摘要和采集器逐一读取最近一次原观察，重新核验保留的原始字节、Ed25519 签名、captureId、原回执时间与主机范围。缺失、过期、轮换后的旧观察、不可用主机或不完整观察均拒绝返回完整投影。内部结果包含各原 captureId 和 Docker 容器元数据；公共 HTTP 仍只返回脱敏回执，不增加原快照下载入口。

该投影仅为后续原生退役服务集合核对准备输入，结论固定 `UNVERIFIED`。容器入口 PID 不等于全部原生 worker；连续事件、进程通道绑定、原创建发送者静止、Provider 终止及费用结清仍缺。现有 `NATIVE_MODEL_*` 依赖视图、物理 DELETE 门禁及模型激活资格未放开。真实 PostgreSQL/HTTP 定向集成 13 项通过，覆盖当前、缺失、不完整、过期、配置轮换及双采集器；没有正式主机或付费推理验收。

## 2026-10-18：单节点进程清单增量

`census-host` 以原 `fleet.json`、`host.json` 及刚完成的单节点 `observe-host` 快照为固定输入，逐份核对原字节 SHA-256。来源快照必须是 300 秒内的完整 OBSERVED 节点，企业、环境、修订、Engine、服务、副本、容器集合及元数据均须与当前节点配置一致；不满足时在创建 Docker 采集器前拒绝。命令只读取已登记 Docker context 的 `info`、`container ls/inspect` 及每个原容器两次 `docker top -eo pid,ppid,pidns`，不执行容器内命令、读取命令行/环境或修改容器。

```sh
python3 management/scripts/litellm_fleet.py census-host \
  --manifest /etc/daswork/litellm/fleet.json --sha256 "$FLEET_SHA256" \
  --host-file /etc/daswork/litellm/host.json --host-sha256 "$HOST_SHA256" \
  --snapshot "$ORIGINAL_HOST_SNAPSHOT_ABSOLUTE_PATH" --snapshot-sha256 "$SNAPSHOT_SHA256" \
  --output "$NEW_CENSUS_ABSOLUTE_PATH"
```

新制品 `kind=DASWORK_LITELLM_COMPOSE_HOST_PROCESS_CENSUS_V1`、`scope=HOST_PROCESS_METADATA_ONLY`，保留原快照摘要及 captureId、原容器 ID/入口宿主 PID、每次观察到的宿主 PID/父 PID/PID namespace inode，以及首尾进程集合变化。仅当原入口宿主 PID 出现在第一次 top 中才输出。采集期间容器、Engine 或进程集合变化保留问题，退出码 3；输入或 Docker 读取失败退出码 2，不写假定完整的制品。两次相同也不能证明采样间无短命进程或其它未登记主机不存在。inode 可与私有原生回执中的 `pidNamespaceInode` 对应一个容器 namespace，但不能定位同 namespace 的哪个 worker；`namespacePid` 仍需受信主机侧映射。

此制品初次落地时是独立运维诊断，不属于 V065 签名快照或后端当前投影。结论固定 `UNVERIFIED`，仍需完整服务进程分母、逐成员直连与停流、连续事件、原创建发送者/Provider/费用排空。初次增量有 28 项采集器单测及 1 项真实本机 Docker 单节点盘点通过；真实测试容器已回收，使用缓存 PostgreSQL 镜像的 sleep 进程，不代表固定 LiteLLM 或正式服务器验收。

## 2026-10-18：进程盘点独立签名与后端原证据接纳

`sign-census` 先按原字节 SHA-256 及严格字段校验进程盘点，再使用运维端私有 Ed25519 密钥签署四行消息：`DASWORK_LITELLM_PROCESS_CENSUS_SIGNATURE_V1`、collectorId、盘点原字节 SHA-256、末尾换行。此签名域与容器快照 `sign` 分离，不能互换。命令沿用绝对路径、普通文件、0600/0400 私钥权限、独占创建输出和不回传密钥的限制。输出 detached JSON 带 `censusSha256` 与规范 Base64 签名。

```sh
python3 management/scripts/litellm_fleet.py sign-census \
  --census "$ORIGINAL_CENSUS_ABSOLUTE_PATH" --sha256 "$CENSUS_SHA256" \
  --collector-id "$ASSIGNED_COLLECTOR_ID" --private-key "$PRIVATE_KEY_ABSOLUTE_PATH" \
  --output "$NEW_CENSUS_SIGNATURE_ABSOLUTE_PATH"
```

Web AI 管理员用 `POST /enterprise/ai/native-fleet/process-censuses` 提交原盘点字节，头部使用 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`、`X-Daswork-Fleet-Collector`、`X-Daswork-Fleet-Signature` 和 `Content-Type: application/octet-stream`。后端在当前固定清单/信任下校验独立签名与盘点结构，随后在同一实例根锁下重读 V065 原始单节点快照、复核其签名、来源/主机/Engine/容器 ID/入口宿主 PID 与原快照摘要。来源必须完整且当前；盘点时间不得超出来源的 300 秒窗口。V066 保存盘点原字节、签名、摘要、来源 captureId、原时间及采集器身份，数据库禁止 UPDATE/DELETE、跨企业/来源、倒退或重叠写入。相同 captureId 的精确重放返回首次回执，不刷新有效期。

`GET /enterprise/ai/native-fleet/process-censuses/{captureId}` 只返回脱敏回执；不返回宿主 PID、namespace inode、原字节或签名。接口没有 Docker 访问、密钥注册、进程停流或退役操作。`observationComplete=true` 仅表示这个双次采样没有记录变化，不能证明全部 worker、采样间事件或远端主机可信。原 `NativeFleetService.current()` 及退役依赖视图保持原样，`NATIVE_PROCESS_SET_NOT_CONNECTED` 等缺口仍保留，所有回执 `retirementConclusion=UNVERIFIED`。尚无正式主机、公钥或有效企业授权验收，也未作生产部署、正式迁移或付费推理。

## 2026-10-18：当前签名进程样本的内部读取

`NativeProcessCensusService.currentSamples()` 在一个实例根锁下逐一核对正式清单的每个 hostId。当前合同要求每台主机独立分配采集器并提交单节点 V065 原观察；未配置这种分配时失败关闭。每个主机只选当前清单/信任下该采集器最新的 V066 样本，要求未过期、无采集问题，重验原盘点字节与 Ed25519 签名。然后重新读取其 V065 单节点来源原字节和签名，确认它仍是该采集器最新、完整、未过期的主机观察，并逐项核对主机、Engine、容器 ID、入口 PID、摘要与时间。

内部结果保留各主机原 captureId、原容器 ID 及双次宿主进程样本，供后续原生 worker 身份关联使用；没有新增 HTTP 原始数据入口。缺少任一主机、较新的来源观察、采样变化或任一复核失败均抛出 `NATIVE_PROCESS_CENSUS_CURRENT_UNAVAILABLE`。这仍不是连续事件、完整 ASGI worker 分母、PID namespace 内 PID 与宿主 PID 的同进程映射，亦未绑定各 worker 的直连 HTTPS 通道；结论固定 `UNVERIFIED`，退役门禁不变。真实 PostgreSQL/HTTP 定向集成 18 项通过，其中新增了覆盖缺主机、变化及来源被更新的用例。

## 2026-10-18：Linux 本机宿主 PID 与 namespace PID 对照

`litellm_local_pid_map.py` 是部署主机上的独立诊断命令。输入固定清单、主机绑定、原 V065 单节点快照和原 V066 进程盘点，并逐份核对原字节 SHA-256。它仅接受当前、完整且双次进程样本相同的来源；在任何 Docker 调用前拒绝非 Linux 系统。Docker context 必须指向本机 Unix socket，且 Engine ID、原容器集合、inspect 元数据和每个容器的 `top -eo pid,ppid,pidns` 结果须与盘点相同。

```sh
python3 management/scripts/litellm_local_pid_map.py \
  --manifest /etc/daswork/litellm/fleet.json --manifest-sha256 "$FLEET_SHA256" \
  --host-file /etc/daswork/litellm/host.json --host-sha256 "$HOST_SHA256" \
  --snapshot "$ORIGINAL_HOST_SNAPSHOT_ABSOLUTE_PATH" --snapshot-sha256 "$SNAPSHOT_SHA256" \
  --census "$ORIGINAL_CENSUS_ABSOLUTE_PATH" --census-sha256 "$CENSUS_SHA256" \
  --output "$NEW_LOCAL_PID_MAP_ABSOLUTE_PATH"
```

采集器只读取本机 `/proc/<host-pid>/stat`、`status` 与 `ns/pid`，不读取命令行或环境。它从 `NSpid` 得到宿主 PID 到 namespace PID 的映射，从 `stat` 取进程启动 ticks，并核对 namespace inode。只接受宿主 PID namespace 可见、容器入口 PID 为 namespace 1 的进程；同一 PID 或同一 namespace PID 重复、进程替换、Engine/容器/进程集合变化及远程 Docker context 均失败关闭。全部进程读取后再次核对 Engine 与进程集合，并重读启动 ticks，防止 PID 复用。输出只在全部检查通过后以独占文件写入，保留原盘点及来源摘要、容器 ID、宿主 PID、namespace PID、namespace inode 和启动 ticks。

该本机制品初次落地时尚无独立签名、后端接纳或原生 HTTPS worker 身份绑定；本机 Unix socket 也不能单独证明 Engine 所在物理主机。固定 `retirementConclusion=UNVERIFIED`，继续保留完整 worker/通道、连续事件与 Provider/费用等缺口，不可用于启用退役。初次增量在 macOS 开发机只执行伪造 procfs 的失败关闭测试；后续本地 Linux Engine 联验见文末。

## 2026-10-18：本机 PID 对照独立签名与 V067 接纳

原 `HOST_LOCAL_PROCFS_METADATA_ONLY` 制品按 SHA-256 固定原字节后，用部署端采集器私钥签署四行消息：`DASWORK_LITELLM_HOST_LOCAL_PID_MAP_SIGNATURE_V1`、collectorId、原制品摘要、末尾换行。该签名域与 V065 容器快照及 V066 进程盘点均不同，不能互换。`sign` 命令继续要求绝对路径、私钥权限、Ed25519 和独占输出文件。

```sh
python3 management/scripts/litellm_local_pid_map.py sign \
  --pid-map "$ORIGINAL_LOCAL_PID_MAP_ABSOLUTE_PATH" --sha256 "$PID_MAP_SHA256" \
  --collector-id "$ASSIGNED_COLLECTOR_ID" --private-key "$PRIVATE_KEY_ABSOLUTE_PATH" \
  --output "$NEW_PID_MAP_SIGNATURE_ABSOLUTE_PATH"
```

Web AI 管理员使用 `POST /enterprise/ai/native-fleet/host-pid-maps` 提交原字节，头部为 `X-Daswork-AI-Contract: LITELLM_NATIVE_V1`、`X-Daswork-Fleet-Collector`、`X-Daswork-Fleet-Signature` 和 `Content-Type: application/octet-stream`。后端核对部署公钥、固定清单/主机、签名与严格字段；在同一实例根锁下重验最新 V066 盘点及其最新 V065 单节点来源的原字节和签名，逐进程核对原宿主 PID、父 PID、namespace inode 与映射，入口 namespace PID 必须为 1。V067 保留原字节、摘要、签名、采集器、来源和时间，不允许修改/删除或重叠导入；精确重放只返回首次回执，不刷新有效期。

`GET /enterprise/ai/native-fleet/host-pid-maps/{captureId}` 只返回脱敏回执，不返回原字节、宿主 PID、namespace PID、启动 ticks 或签名。内部 `NativeHostPidMapService.currentMaps()` 逐主机要求当前映射，并在每次读取时复验 V067→V066→V065 链；任何主机缺失、来源更新、超时、配置轮换或校验失败均失败关闭。该链仍依赖采集器报告，缺少独立物理主机证明和原生 HTTPS worker 同进程身份绑定；`retirementConclusion` 与现有退役门禁保持 `UNVERIFIED`。没有正式 Linux 主机、生产采集器公钥或有效企业授权验收。

## 2026-10-18：直连进程身份的只读关联

原生进程控制回执增加 `hostStartTicks`，取自进程自己的 `/proc/self/stat`；缺失或无效则启动失败。Java 严格核对该字段。内部 `NativeWorkerIdentityService.inspectCurrent()` 在业务事务外先读取全部当前 V067→V066→V065 签名证据，向现有固定 TLS 管理通道发送新 challenge，再重新核对全部当前证据。只有原清单和每个主机映射未变，且回执的 namespace PID、PID namespace inode、启动 ticks 恰好命中一条宿主进程时才返回单进程关联；未命中、多命中或来源更新都失败关闭。返回保留原 processId、通道摘要、host/container/map/census 标识和 `UNVERIFIED`，没有新增公开控制入口。

本地 Docker Desktop 的 Linux Engine 联验使用一次性无网络容器，宿主 PID 45456 对应容器 PID 1，双方 namespace inode 4026534049 一致；随后用更新后的固定版本本地镜像再次实测，原生回执与宿主 `/proc` 的 namespace PID 1、inode 4026534049、启动 ticks 26228484 三项完全一致。测试容器已删除。这只验证本地真实 Linux procfs 和进程回执读取路径，不代表正式服务器或完整 worker 分母。当前仅配置一个管理 TLS 通道，可能经负载均衡到不同 worker；一次关联只覆盖本次到达的进程。缺少部署端逐 worker 直连通道清单、连续事件及原创建发送者/Provider/费用排空，退役和模型启用阻断保持。

## 2026-10-18：部署端逐容器管理通道观察

管理后端新增可选的部署端 `worker-channels.json`。文件原字节必须由 `enterprise.ai.native-management.worker-channels-path` 和 `worker-channels-sha256` 同时固定；空配置不创建通道，部分配置、相对路径、末级链接、超 1 MiB、摘要不符、未知或重复字段均拒绝启动。文件只含 schemaVersion=1、kind=`DASWORK_LITELLM_WORKER_CHANNELS_V1`、当前 fleet 的 manifestSha256 和按 hostId/containerId 排序的 channels。每项严格含 hostId、完整容器 ID、带显式端口的 HTTPS origin、证书 SHA-256；同一容器或 origin 不能重复。没有 master Key、私钥或 Docker socket。部署方应放在 `/etc/daswork/litellm/worker-channels.json`，容器替换后须更新文件摘要并重启管理端副本。

内部 `NativeWorkerChannelService.observeDeclared()` 在业务事务外从当前 V067→V066→V065 签名链取得全部声明容器。此阶段仅接受每容器恰有一个进程，且该进程是 namespace PID 1 的固定单进程运行拓扑；多进程、缺容器、缺通道或额外通道均失败关闭。它通过每个部署固定的 TLS 通道发两次 fresh challenge，第二次绑定首次 processId；与宿主 PID 对照逐一匹配 namespace PID、inode、启动 ticks。任一响应漂移、通道摘要重复、进程重复、映射更新或超时均拒绝完整观测。结果只标 `UNVERIFIED`，不写停流日志，不调用 quiesce、模型 DELETE 或 Provider。

部署配置声明一个 origin 对应一个容器，挑战证明本次到达的进程身份，但不能独立证明 origin 不是负载均衡、未知主机不存在、采集间事件连续，亦不能证明原创建发送者和 Provider/费用排空。因此本功能仅形成“当前声明通道均被观察”的内部诊断，不能解锁原生模型激活或退役。正式服务器地址、通道文件、证书和有效企业授权仍待接入。

## 2026-10-22：带执行文件身份的 PID V2 与 Prisma 进程配置

本机 Compose 实测包含 Python 模型入口及其 Prisma 数据库子进程。为核对这套明确的部署结构，PID 采集命令新增可选 `--include-executables`。默认仍输出 V1；显式开启后输出 schemaVersion=2、kind=`DASWORK_LITELLM_HOST_LOCAL_PID_MAP_V2`，每个进程除原五项身份外，必须具有 `executableName` 和 `executableSha256`。采集器通过真实 `/proc/<pid>/exe` 读取正在运行的 ELF，核对文件类型、大小上限、摘要、读取前后的文件身份及进程启动身份；所有进程都保留，读取失败不允许跳过。额外字段、字段缺失或 V1/V2 混用均拒绝。

V2 原字节使用独立签名域 `DASWORK_LITELLM_HOST_LOCAL_PID_MAP_SIGNATURE_V2`，其余四行签名格式不变。Java 按严格解析后的版本选择签名域，不能用 V1 签名接纳 V2。既有 PID 保存表继续保存完整原字节、签名和来源，读取时重核最新容器快照、盘点与映射；不改变 V001–V017 迁移。

部署方需要显式固定 V2 `worker-channels.json` 及其原字节 SHA-256。它保留 `manifestSha256`、`channels`，新增唯一 `processProfile`，例如：

```json
{
  "schemaVersion": 2,
  "kind": "DASWORK_LITELLM_WORKER_CHANNELS_V2",
  "manifestSha256": "<当前 fleet 原字节摘要>",
  "channels": [{
    "hostId": "<原主机 UUID>",
    "containerId": "<完整容器 ID>",
    "origin": "https://127.0.0.1:4000",
    "certificateSha256": "<证书摘要>"
  }],
  "processProfile": {
    "kind": "UVICORN_ONE_WORKER_PRISMA_V1",
    "imageId": "sha256:<固定镜像摘要>",
    "entryExecutableSha256": "<预先核对的 Python ELF 摘要>",
    "helperExecutableSha256": "<预先核对的 Prisma ELF 摘要>"
  }
}
```

该配置仅接受清单中全部服务固定为同一个镜像摘要的部署。每容器必须恰有两个已签署执行文件身份的进程：入口是 namespace PID 1 的 `python3.13`，另一个是 `query-engine-debian-openssl-3.0.x`，其父 PID 必须是入口、PID namespace 必须相同，且启动 ticks 不早于入口。两个执行文件摘要必须分别与部署配置相符。辅助进程不是第二个模型 worker；只有入口接受两次实际 TLS challenge。配置不能从本次采集结果自动学习或扩大允许列表。旧 V1 通道配置仍只接受一个系统进程。

历史直连入口在每次重新判定时也核对当前完整进程结构，包括辅助进程的身份；即使入口本身未变，新增进程或辅助进程摘要变化也会使原观察失效。这项同步核对只读当前签名来源，不在业务锁内发起网络请求。该配置不证明采集间事件连续性、未知主机不存在、运行时未被篡改或退役已排空，结论继续保留 `UNVERIFIED`。实际开发联验及剩余业务受理绑定以同日执行记录为准。

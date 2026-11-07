# 固定服务器 Docker Compose 部署位置

> 2026-11-07 当前范围：本期按单个 LiteLLM 服务实例推进。多实例部署、生产入口及官方方案对齐、跨节点协调和专项验收已延期，统一见 [Issue #8](https://github.com/Linnanli/dasWork/issues/8) 与[后期计划](litellm-multi-instance-deferred-plan-20261107.md)。本文保留目录、文件职责和历史设计；多节点 fleet／worker 通道相关内容不构成本期新增实施或验收要求，也不表示已部署。必要存量核对与安全清理仍保留。

> 2026-10-30 接入范围注记：本文保留部署目录/文件职责；历史任务 Key、请求登记、持续来源门禁和自动退役依赖不再是现行接入要求。具体部署资产待代码迁移后按现行合同更新，本轮未改部署配置。 当前任务与三阶段验收以[现行计划](litellm-a04-implementation-plan.md)为准；原文和证据保留。

用户已确认采用固定服务器上的 Docker Compose，并授权由项目设计合理目录位置。本文件固定位置与职责；实际服务器地址、正式镜像、企业授权和原实例记录仍须在部署时接入，没有据此创建或认定完整实例清单。

## 推荐位置

| 位置 | 内容和责任 |
| --- | --- |
| `/opt/daswork/litellm/compose.yml` | 固定 Compose 入口；由发布流程更新，项目名 `daswork-litellm`，代理服务名 `proxy` |
| `/opt/daswork/litellm/releases/<releaseId>/` | 不可变发布材料：Compose、镜像摘要、core/enterprise 版本和提交、策略模块摘要；不含秘密 |
| `/etc/daswork/litellm/config.yaml` | LiteLLM 正式配置，宿主维护、容器只读挂载 |
| `/etc/daswork/litellm/fleet.json` | 部署控制端维护的完整预期服务器、Compose 项目和服务范围；各节点可持有同修订只读副本 |
| `/etc/daswork/litellm/host.json` | 当前节点稳定 hostId 与其所属 fleet 修订；不能用 hostname 或单次扫描结果冒充完整服务器集合 |
| `/etc/daswork/litellm/secrets/` | license、数据库/管理通道凭据及 TLS 私钥等文件；不入 Git、镜像、运行报告或前端 |
| `/var/lib/daswork/litellm/evidence/` | 原观察、停流意图/ACK、进程身份、重启/替换及容器事件等追加证据；不是费用账本，也不证明 Provider 已停止 |
| `/var/log/daswork/litellm/` | 受控运行日志；保留策略另按正式部署合同，不能把日志目录存在当成 A11 正文链已建设 |


`/opt` 发布材料由部署账号管理；`/etc` 由宿主运维管理并最小权限只读挂载；`/var/lib` 仅相应服务/收集器写入。管理 Web 服务不得因该方案取得 Docker socket 或主机任意文件读取能力。具体用户、文件 owner/group 和凭据分发需在目标服务器核对，不能预置演示凭据。

## 实例清单和重启/替换来源

完整预期范围由 fleet 清单给出，至少包括环境、修订、稳定 hostId、实际管理地址、Compose 项目/服务、发布身份和采集责任。服务器列表尚未提供，不能用单机 `docker ps`、现有测试 Compose 或空 hosts 数组补出完整覆盖。正式 JSON 校验器和可信投影仍待实现，本文件不是运行端接受的资格凭证。

部署时在每个预期服务器上核对实际 Compose 项目/服务标签、容器完整 ID、镜像 digest、启动时间/重启计数及实际进程 ID/启动代次，与固定发布材料和每个进程的原观察回执关联。Docker 事件可能丢失或容器可能被替换，必须保留原身份并主动对账；新容器/新进程不能继承旧进程的排空 ACK。服务器不可达、事件缺口、未登记替换、未知 worker 数或清单缺漏均保持未核对，不能凭空标记排空。

逐进程停流继续使用已实现的原进程/原意图/原 HTTPS 通道和不可变日志；完整实例范围核清后，还须合并原模型创建发送者、执行及费用未决项，才能推进实际退役删除。进程本地计数归零不能代表全部实例、Provider 结束或费用结清。

正式运行版本仍固定 core **1.106.0**、enterprise **0.1.76**，参考提交 **246c0e126b6ef09654af058a9f0cb966ad78c18d**。镜像须使用实际已构建/核验的 digest，不能填入测试 fixture 或未验证 tag 作为正式发布事实。有效企业授权及 CNY 验收仍需真实环境；不修改授权检查。

本轮只落地位置合同，不在用户电脑建立这些服务器目录，不连接、部署或启动正式 LiteLLM，不把仓库 `management/compose.enterprise.yml` 认定为正式 LiteLLM 服务集合。该服务端清单也不替代已延期的独立客户端证明或 A08 Desktop 安装总量来源。


## 2026-10-17：只读清单校验与容器观察已实现

上文“正式 JSON 校验器待实现”的历史状态由本增量替代：现在可用独立运维 CLI 校验固定字节 SHA-256 的严格 fleet 清单，按受控 Docker context/Engine ID 绑定服务器，读取声明项目与同企业环境标签范围的容器并集，并比较重启/替换时的原身份。精确字段、标签、命令和限制见 [实例盘点采集合同](litellm-compose-fleet-inventory-contract.md)，验证见 [阶段报告](../../management/testing/results/litellm-native-compose-fleet-20261017.json)。本版本不在 fleet 中放连接秘密；实际管理端点由宿主预配 context 管理，host.json 的运行加载器已由下述节点增量接入。

正式服务器和清单尚未接入，完整 fleet 的部署来源、未知服务器/无标签容器、原生 worker 集合、连续事件及原进程排空消费者仍未闭环。所有产物固定 CONTAINER_METADATA_ONLY / UNVERIFIED；没有把 Docker 元数据、镜像摘要或版本声明当成排空、授权或 Provider/费用结清证明，没有给管理 Web 服务增加 Docker 权限。真实 Docker 测试只运行独有标签的临时 sleep 容器，不是正式 LiteLLM 环境。

## 2026-10-18：节点文件已接入运维采集

`/etc/daswork/litellm/host.json` 已有严格加载入口，绑定完整清单的企业、环境、hostId、修订和原文件摘要；两份文件分别固定摘要。`observe-host` 仅查询该节点在清单中登记的 context，并核对 Engine ID；保留完整清单及原身份，单节点输出不会充当完整 fleet 或退役资格。字段和命令见 [采集合同](litellm-compose-fleet-inventory-contract.md#节点配置与单节点采集)，验证见 [节点增量报告](../../management/testing/results/litellm-native-compose-host-20261018.json)。尚未取得正式主机/清单及可信采集来源，没有在目标服务器创建目录或部署。

## 2026-10-18：运维采集签名配置

增加管理后端只读的 `/etc/daswork/litellm/fleet-trust.json`，记录与原 fleet 文件精确摘要一致的采集器 Ed25519 公钥和主机分配。manifest/trust 两份文件均须由部署输入显式指定绝对路径和 SHA-256；无默认清单或演示公钥。采集运维端私钥保存在其本机 `/etc/daswork/litellm/secrets/fleet-collector-ed25519.pem`，不挂载给管理后端，不与公钥文件混用。修改信任配置后须显式更新并重启全部相关后端副本，旧观察保持原配置身份。

`sign` 生成脱离原快照的签名；后端接纳原字节并保存不可变观察，当前覆盖仍只到已声明容器元数据，不证明全部 worker、连续事件、原进程停流或费用结清。字段、接入和限制见 [来源合同](litellm-compose-fleet-inventory-contract.md#2026-10-18采集器签名与后端原观察接纳)。正式服务器、公钥和清单尚未接入。

## 2026-10-18：逐容器管理通道文件

`/etc/daswork/litellm/worker-channels.json` 由部署方维护，每个当前容器一项固定 HTTPS origin、证书摘要、hostId 和容器 ID；管理后端用文件绝对路径及原字节 SHA-256 显式加载，无默认或自动发现。文件不保存 master Key。容器替换时必须更新该文件与摘要并重启所有相关后端副本；旧通道不能代替新进程的观察。此阶段只验证固定单进程容器拓扑和当次挑战，尚无独立物理主机/直连网络证明，不作为退役许可。

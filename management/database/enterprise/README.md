# 企业管理独立部署与迁移

> 文中报告与截图为本地产物，生成与保留规则见 [验收目录说明](../../verification/README.md)。

本目录只用于 `daswork-enterprise` 独立部署。旧 `compose.yml`、`.env`、PostgreSQL 和 Redis 数据卷保持独立。首位企业管理员由 `/admin/setup` 网页创建，没有初始化口令。

## 创建与启动

在 `management/` 目录执行：

```sh
bash scripts/init-enterprise-env.sh
bash scripts/enterprise-compose.sh config --quiet
bash scripts/enterprise-compose.sh up -d --build
```

`.env.enterprise` 权限为 0600，已排除 Git；脚本不会打印密码或密钥。默认端口：后台 18081、网页 8002、PostgreSQL 15433、会话 Redis 16380、凭据 Redis 16381，均仅监听宿主回环地址。生产入口应由部署方配置 HTTPS 反向代理。

后端使用 `management,enterprise` 两个 profile 及独立镜像名。宿主后端默认不信任任何代理头；Compose 仅信任内部 `frontend` 服务，Nginx 覆盖 `X-Real-IP` 为实际连接地址。新 PostgreSQL 数据卷首次启动会执行本目录迁移；空库没有演示用户、部门或上游角色，只有固定三个业务角色和必要的框架元数据。

Web 初始化必须填写企业名称，在同一事务中创建企业根部门和首位管理员，并将管理员归属到根部门。企业有且只有一个根部门，可在“部门管理”中改名，不能删除、停用或移动；后续部门统一挂在它下面。新增人员必须选择存在且启用的主部门。V007 升级已初始化旧库时，补建名为“企业”的根部门并归拢原顶级部门；仅为尚无部门的首管理员补齐归属，保留已有有效归属、管理范围和删除历史。请先备份并暂停企业后端写入，完成迁移后部署对应版本的后端及前端。

默认禁止 XLSX 上传。`ENTERPRISE_IMPORT_MAX_BYTES`、`ENTERPRISE_IMPORT_MAX_ROWS` 是部署容量配置；只有容量实际验收后，才能在受控配置中将 `ENTERPRISE_IMPORT_VALIDATED` 设置为 `true`。当前生成配置为 10 MiB/5000 行，不代表该容量已经验收。

## 显式升级与校验

```sh
bash scripts/migrate-enterprise.sh
bash scripts/verify-enterprise-database.sh
```

迁移文件按版本顺序执行，每份迁移及其 SHA-256 记录在同一事务内提交。已经执行的迁移不得编辑，应新增版本。重复执行核对 checksum；checksum 不一致立即失败。没有迁移记录的已有数据库会被拒绝，拒绝时不会留下 schema history 表。迁移 runner 使用数据库 advisory lock，避免并行升级。

当前版本：

| 版本 | 内容 |
| --- | --- |
| V001 | 从固定上游 PostgreSQL SQL 提取表结构及必要元数据，剔除样例业务数据 |
| V002 | 企业账号、部门编码、三角色、管理范围、命令结果、审计、交付和导入元数据 |
| V003 | 本机管理员恢复的受限凭据类型 |
| V004 | 恢复原模板菜单和固定角色的模板权限 |
| V005 | 模板完整字段、逐行导入结果及新增并更新模式 |
| V006 | 逐行保存前预留公共命令编号，拒绝跨批次重复编号 |
| V007 | 企业根部门标识、旧库组织补齐、唯一根部门和根部门保护 |
| V008 | 命令及导入占用的摘要 keyId、算法和规范化版本；保留无法核实来源的历史记录 |
| V009 | A04 操作/outbox、影响预览明细及不含 token 的原 Web 会话提交授权记录；M1 凭据领域处理器已接入并通过集成，在线检查/发布处理器属后续阶段 |
| V010 | Provider/配置、模型/映射、价格/依据不可变草稿；同模型活动绑定约束及目录/控制版本；空库、旧库升级、故障恢复和 M1 真实页面联调通过 |
| V011 | 企业/部门/用户授权、独立默认版本、组织控制版本及持久撤销意图；主体、继承/拒绝约束；V010 升级、重复执行及故障回滚恢复验证通过 |
| V012 | 持久秘密引用和固定指纹占用、不可逆销毁状态、当前/映射版本 FK 与运行引用登记；新引用与销毁占用互斥；V011 升级及故障整体回滚验证通过，凭据写接口/工作者已接入；持久维护及运维备份/恢复由 V014 补齐 |
| V013 | 独立恢复授权及匹配命令回执、原受理身份/意图不可变；恢复会话和提交撤销核对；V012 升级、重复执行、原操作/会话保留及故障整体回滚恢复验证通过 |
| V014 | PG 固定卷身份、持久停写屏障与不可变维护历史；新引用/秘密元数据写入阻断、恢复写入与完成历史相互约束；V013 升级保持原秘密占用和 checksum，失败文件整体回滚后可重试，不自动绑定旧卷 |
| V015 | 独立的孤儿固定元数据/销毁占用，材料孤儿不改绑 Provider 版本槽；公共 claim、回执、暂存和 operation 与孤儿占用共用命令锁，阻止清理后重新受理；V014 升级保留原占用/版本/checksum，重复升级与整体失败回滚后重试通过，不自动判定历史占用已放弃 |
| V016 | 部署环境槽位、单调 fence、续租序号、精确资源 incarnation、八类引用与 RESERVED/EXECUTING/UNKNOWN 条件删除占用；不宣告物理删除成功 |
| V017 | 不可变完整配置包、固定映射/秘密引用、排队请求与发布尝试；制品持久签名和登记分步核对，不凭包登记切换活动绑定 |
| V018 | 固定完整副本清单、服务集合与 epoch、独立 NODE/PROXY 签名观察、旧实例排空和资源保留；集合变化要求重新取证 |
| V019 | 独立服务证书身份、环境范围及不可变授权/撤销历史；部署入口使用独立 mTLS 连接，普通 Web 不能进入 |
| V020 | 当前部署意图与固定服务 claim；旧包重传不能替代新意图，过期或其他服务不能接管已有有效租约 |
| V021 | Java 接收集合推进的实际代理完整目标约束；最新 PROXY 证据须匹配固定全部实例、包、当前 fence/租约/epoch 与期限，不能只凭节点 READY 推进 |
| V022 | 具体物理资源的不可变执行器归属；当前代理须保留精确 PROCESS/LIVE 引用、无秘密绑定及删除占用，其他 SQL writer 不能释放。既有代理缺少登记时拒绝整项升级，不自动捏造归属 |
| V023 | X01/X03 共用 task/generation/binding/request/attempt 关系、冻结计费范围、预算预留和只追加账本、二进制正文与容量；共同控制锁、不可改写关联及提交时明细/汇总核对。结构本身不授予网关身份、调用、诊断或 dispatch 权限 |
| V024 | 独立网关证书 pin、固定实例归属、永久撤销与历史；新 request 必须关联已登记网关。保留 V023 未登记历史，不自动授予身份或模型调用许可 |
| V025 | PRICE_V1 账本金额严格 12 位，无损迁移/超精度拒绝；固定隔离验收授权及网关/原 attempt 引用，跨月累计费用投影与提交期核对。无默认额度，不创建新收费账本，不开放调用 |
| V026 | 原 attempt 的不可变价格/用量证据、终态正文摘要关联与费用异常；超过上界保留占用、暂停模型并写控制 outbox。旧 REVIEW_REQUIRED 只补暂停，不捏造价格/用量/费用，不开放调用 |
| V027 | 原 binding 的 PG 时钟 300 秒租约、不可变 task/generation/session/execution 归属、CAS 续期及只追加转换历史；统一 SQL writer 的实例→AI 控制锁顺序。历史 binding 不自动发租约或 Key，不授身份、权限或 dispatch |
| V028 | 原生凭据持久签发意图、一次性交付元数据及只追加历史；发送前提交 ISSUE_UNKNOWN，领取前提交 CLAIMING，绑定固定租约/session/execution/路由。允许 PENDING 准备租约，admission 仍要求 ACTIVE；无自动历史签发、Key 明文或模型许可 |
| V029 | 持久企业公开标识和固定 Desktop 会话来源；token 指纹、主体、认证版本、原期限与永久撤销历史不可改写，不复制 Web 会话，也不授任务、执行实例或模型资格 |

V016–V022 为 T08 的开发与隔离验收迁移，尚未应用到既有企业数据库。新增迁移不自动登记服务、节点、当前部署意图、执行器归属或就绪证据；物理代理、条件删除及完整发布仍按 [T08 实施记录](../../../docs/specs/litellm-a04-t08-implementation-record.md) 验收。

V023 为 X01 的开发与隔离验收结构，不自动配置企业预算、正文容量、主体、绑定或服务资格，尚未应用到既有部署。账本/正文基础与完整网关准入分开验收，当前模型入口仍关闭；进展和缺口见 [X01 实施记录](../../../docs/specs/litellm-x01-implementation-record.md)。

V024 同属 X01 开发与隔离验收，未应用到既有部署。`ENTERPRISE_AI_GATEWAY_SERVICE_ENABLED` 默认 false；显式启用时还需 `ENTERPRISE_AI_ACCOUNTING_TIMEZONE`、独立的 `ENTERPRISE_AI_GATEWAY_TLS_HOST/PORT/KEY_STORE/KEY_STORE_PASSWORD/TRUST_STORE/TRUST_STORE_PASSWORD` 和 `ENTERPRISE_AI_GATEWAY_SERVICE_IDENTITIES`（逗号分隔的 `identityId:gatewayId:leafSha256`）。PKCS12 文件须在绝对规范路径下、权限 0600，信任库只含 CA，client certificate 须含 clientAuth EKU；与部署服务各用自己的连接和身份表。时区决定自然月归属，部署后不能随意改变。登记不发 Key、不配置预算、不开放模型；当前仅开放所属请求的正文确认与恢复水位。历史未登记网关须先核实原宿主归属，不能据字符串或外部提交自动授予访问。证书轮换/跨实例恢复仍待实现。

V025 尚未应用到既有部署。若旧金额在第 13 位及以下有非零值，迁移整份拒绝；先按可靠证据处理，不自动舍入或删除历史。`enterprise_ai_money_v1` numeric 域保留 PRICE_V1 的 26 位整数/12 位小数非负范围，SQL writer 超精度输入也明确拒绝，避免 numeric typmod 先静默转换。

隔离验收须显式设置 `ENTERPRISE_AI_ACCEPTANCE_REQUIRED=true`、`ENTERPRISE_AI_ACCEPTANCE_ENVELOPE_ID=a04-new-20261012`、`ENTERPRISE_AI_ACCEPTANCE_SCOPE=NEW_A04_T08_T13_X01_X03_ACCEPTANCE`、`ENTERPRISE_AI_ACCEPTANCE_LIMIT=1.00`，实例币种 CNY。启动将服务身份清单里的全部 gatewayId 加入同一固定授权并回填其历史。现有归属/范围/币种/金额不可更换，启动重放、新副本、新月和对象重建都不重置；新副本应加入原授权，不能换 ID 规避历史。要求门禁时缺额度、配置冲突或历史已超限均失败。配置不会替代企业/服务月预算、价格资格、物理容量或 dispatch 许可；真实在线验收仍待后续链路就绪。普通未启用累计验收策略的环境不设这些参数，迁移没有默认 1 元限制。

V026 尚未应用到既有部署。旧 REVIEW_REQUIRED 保留原 attempt、预留金额和未决费用，并为所属模型登记永久暂停及 PENDING 控制事件；不按历史缺失用量补零或凭摘要推断费用。暂停后新 attempt 拒绝，原请求仍可补证。当前没有自动解除暂停入口，后续须接入管理员按证据核对拥有者；不得通过启动、换价格或清空历史解除。价格/用量证据复用原账本事件，Provider 最终账单资格始终明确为 UNVERIFIED。

V027 尚未应用到既有部署。每个 binding 只有一个固定 lease；同 ID 重放保留原期限，新 ID 不能重新计时，过期或撤销后不能续租或恢复。续租比较原 sequence，并重新核验原任务/代次/binding 的活动状态及模型费用暂停；session/execution 归属不随续租变化。该内部原语没有 Web 入口，仍须真正的任务拥有者核验当前身份、权限与运行资格。租约撤销先提交，原生 Key 删除由后续持久凭据协调链处理；当前迁移不连接 LiteLLM，也不签发 Key。

V028 尚未应用到既有部署。凭据发送机会在 PG 中只消费一次；创建未知只能查询原 alias，查无对象不能重发原 create。正常结果仅在原 binding/租约仍有效、实际加密副本已发布且原期限仍有效时转 ACTIVE。临时副本采用独立 Redis 和 AES-256-GCM，固定 credential/delivery/session/execution/摘要/期限参与认证，最长 30 秒。PG 先提交 CLAIMING，再在事务外 GETDEL，最后重验原上下文并提交 CLAIMED 后才交付；失败不还原密文或明文。撤销与远端清理分开记账，未知发送尚无原生摘要时不能宣称清理已确认。内部协调器仍无 Web/桌面入口，当前身份、实例持有证明及实际 Main 采用由 X02/X03 接入，不能以 UUID 匹配替代认证。

V029 尚未应用到既有部署。升级只新增一个持久企业公开标识，不为旧 Web 会话创建 Desktop 授权。普通 Desktop 会话保留原 8 小时绝对期限；临时改密会话保留原凭据批次及期限。退出、改密后的撤销不可还原，Redis 命中仍需 PG 当前账号/版本核对。此标识不是本机密钥或执行实例准入证明，Main 采用及 task/binding 联动继续按 X03 验收。

V001 注释记录上游原始 SQL 的 SHA-256；上游文件保持原样。数据库检查在新建临时测试库执行，完成后删除该测试库，不清空实际验收库。

## A04 草稿部署参数

`ENTERPRISE_AI_ALLOWED_PROVIDER_HOSTS` 是逗号分隔的完整域名白名单，不支持通配符、IP 或任意端口。Provider 保存只接受 HTTPS，拒绝 userinfo/query/fragment；实际联网前的 DNS、目标地址及重定向核对仍归后续受控执行链。`ENTERPRISE_AI_SETTLEMENT_CURRENCY` 指定当前实例结算币种（CNY/USD/EUR/GBP/JPY）。新环境将两项留空，由部署方显式配置；已有私有环境文件不自动修改。白名单为空时不能保存 Provider，币种为空或价格币种不同时返回明确的价格缺项。

协议矩阵 `OPENAI_CHAT_COMPLETIONS_V1` 继续用于共享 Provider 配置校验；历史计价矩阵 `TOKEN_LIMIT_V1` 标记为 `HISTORY_ONLY`，不再开放 `PRICE_V1` 写入。声明 TEXT、STREAMING、TOOLS 或 token 限制不代表某个上游模型已通过检查。历史价格快照及来源元数据保留，Java 上界计算和预算账本执行器已退役；原生成本和在线资格使用 LiteLLM 原生链路。历史生效时间不触发自动激活。T06 的独立加密卷及 CLI 已从本分支移除，历史元数据、销毁标记和引用保护继续保留；当前交付 Redis 不承担版本化 Provider 秘密。

T05 使用现有 `sys_dept`/`sys_user` 计算授权：企业未配置为空集，部门/用户未配置为继承；每层显式允许取交集，任意层拒绝优先。只对新增允许项校验当前上层范围，后来失效的既有允许项保留。默认配置不授予权限；停用模型或其活动 Provider 会清除对应默认，不自动替换。未接入 T10 的真实资格证据时模型均不可新增允许或设为默认，草稿与空授权/拒绝配置仍可保存。

组织、账号状态/权限、导入及恢复路径通过同一个事务钩子更新 `policyEpoch` 与组织版本。授权、默认、停用和目录事件写入 `enterprise_ai_control_outbox`，与命令回执、审计同事务。停用还立即设置待检查/发布操作的取消意图并使旧提交租约失效；操作不能因此显示为已取消。控制事件保持 `PENDING`，直至 T09/T10/X01/X03 的真实拥有者核实各自诊断许可、Key、任务或资源；当前不宣布外部撤销/清理成功。

## 命令摘要配置与 V008 升级

新环境初始化独立生成 `ENTERPRISE_COMMAND_KEY_ID` 与 `ENTERPRISE_COMMAND_KEYS`。后者格式为 `keyId:base64(rawKeyBytes)`，多项用逗号连接；每项至少 32 字节，keyId 为 1–64 位字母、数字、点、下划线或连字符，不得重复或复用为另一把密钥。开放新命令前当前 keyId 必须存在于密钥环。密钥只在权限为 0600 的私有环境文件或部署秘密供应中配置，不写入数据库、Git、日志或命令行参数，不使用 JWT 兜底。已有 `.env.enterprise` 不会自动补写，升级方须在受控配置中明确增加这两项；Compose、宿主和恢复启动器均能在摘要配置缺失时启动，普通新命令返回 503，授权回执查询保持可用。

升级前备份数据库及对应历史密钥来源，暂停、排空全部旧命令 writer（含导入和旧构建的维护进程）。先执行 V008 结构迁移；旧记录的三个元数据字段仍为空，原摘要和回执不变。依据已核实的部署记录准备权限为 0600 的 JSON 清单，逐项只含 `commandId,keyId,algorithm,canonicalVersion,source`。算法固定 `HMAC_SHA256`，旧规则固定 `LEGACY_JSON_V1`；source 为部署证据引用，不填写秘密、原请求或摘要。没有可靠来源的记录不登记，禁止按时间或当前密钥整库猜测。

```sh
# 仅查询、核对并回滚；清单不包含任何密钥
python3 scripts/register-command-history.py --manifest /controlled/path/verified-command-history.json
# 排空 writer 后逐命令组登记，重复运行不覆盖不同元数据，不修改原摘要
python3 scripts/register-command-history.py --manifest /controlled/path/verified-command-history.json --apply --writers-stopped
```

登记工具同时核对同号 command/claim 的 actor、摘要及已有元数据；冲突立即拒绝该组，之前已提交组保留，可复查后继续。登记产生脱敏审计并报告剩余未核对数量。原 writer 若用 JWT 字符串计算摘要，历史验证密钥必须是该字符串原 UTF-8 字节的 Base64 编码，不能把字符串当 hex 解码；它只用于历史验证，新命令使用独立密钥。

部署新构建和完整密钥环后，先验证原命令/claim 的恢复、W02 写入口、授权回执查询和未知记录的 503，再开放写入。未知记录或缺历史密钥的重传返回 `COMMAND_VERIFICATION_UNAVAILABLE`，不会再执行业务；合法历史回执查询保持可用。不得删除 claim/回执来解除阻塞，也不得让不写元数据的旧构建重新接管。隔离演练的结果与实际部署来源登记分别记录，测试通过不表示真实旧库所有记录均已可核对。

轮换时先将新密钥分发给全部新 writer，再切换当前 keyId；原编号仍按首次占用的历史规则验证，新编号才使用新密钥。缺有效当前密钥时拒绝新编号，能核对的历史请求及授权查询可用。去重保留期限和退役条件落实前不自动删除命令、claim 或其历史密钥。完整两层秘密指纹轮换由 T06 验收。

## 宿主运行验收后端

已有独立 PostgreSQL/Redis 服务且 fat jar 构建完成时，可使用宿主 Java 21 运行后端，避免重复构建镜像：

```sh
ENTERPRISE_JAVA_HOME=/path/to/jdk-21 python3 verification/run-enterprise-host.py --check
ENTERPRISE_JAVA_HOME=/path/to/jdk-21 python3 verification/run-enterprise-host.py --detach
```

启动器安全解析私有 `.env.enterprise`，不执行其中的 shell 表达式，不打印配置凭据；只传递必要环境变量。日志默认写入权限为 0600 的 `verification/enterprise-host.log`。端口占用时拒绝启动，不终止原进程。`--detach` 返回进程 PID，停止时应核对并终止该 PID。

只有显式添加 `--acceptance` 才会临时启用导入，容量固定为 1 MiB/100 行。该开关仅用于隔离验收，不修改 `.env.enterprise`，也不代表生产容量通过验收。不要同时启动占用 18081 的 Compose 后端和宿主后端。

## 凭据与备份

交付副本由独立 `delivery-redis` 保存，加密且带有效期；它使用 tmpfs，没有 AOF、snapshot 或持久数据卷。普通数据库/会话 Redis 备份不包含凭据交付副本。PG 中仅有凭据校验哈希和交付元数据，没有可还原的临时密码或重置码。

凭据 Redis 重启会使尚未领取的副本丢失，页面应显示交付失效并由管理员显式重发。不得自动重新生成或将交付 Redis 纳入备份。恢复后的初始化标记、首管理员记录与迁移记录须保持一致，不一致时不得重新开放初始化页面。

## 本机恢复已有管理员

Docker 源码构建不会自动生成宿主 `target/`。部署或升级后，先从明确的企业后端镜像或实际容器导出恢复 JAR：

```sh
python3 scripts/export-enterprise-admin.py --container daswork-enterprise-backend-1
# 尚未启动容器时也可以从明确的新企业镜像导出：
python3 scripts/export-enterprise-admin.py --image daswork-enterprise-backend:enterprise-ai-m1-20261012
```

导出脚本拒绝旧模板镜像，检查 fat jar manifest、主入口、恢复入口，以及与 [恢复工具最小构建指纹](../../releases/recovery-identity.json) 中经过验证的类指纹是否一致。当前指纹对应 `enterprise-ai-m1-20261012` 的实际 verify JAR；镜像封装与该 JAR 字节一致，导出匹配/拒绝 6 项检查通过，详见 [M1 交付记录](../../releases/enterprise-ai-m1-20261012.json)。现有部署没有随此记录升级；导出旧 root 构建时显式传入 `--identity-file releases/recovery-identity.enterprise-root-20261009.json`，更早身份保存在 `recovery-identity.user-entry-20261009.json`。指纹覆盖企业业务类、请求日志拦截器、主类和 `SecurityConfig`、`AllUrlHandler`。校验成功后才原子写入 JAR、`.sha256` 和 `.identity.json`，不拷贝部署凭据。二进制及身份附件不纳入 Git；历史版本仍须匹配各自已验证的类指纹。

部署包应安装宿主 Java 21、本脚本、导出的 JAR 及只允许获准运维人员执行的 sudo 规则。部署目录、脚本、配置和 JAR 必须限制写权限；恢复时在部署宿主的真实终端执行：

```sh
sudo scripts/daswork-admin recover-admin --account ADMIN_LOGIN
```

包装器查找 `management/scripts/enterprise-admin.jar`，不存在时使用 `backend/ruoyi-admin/target/ruoyi-admin.jar`。Java 从终端读取原因和账号确认，核验真实 Unix/sudo 身份；临时凭据只在终端返回一次。它只能恢复已经存在且未禁用的企业管理员，不创建新身份、不改角色或组织。不要通过容器 root 代替宿主运维人员身份。

当前验证已覆盖非 root 拒绝，以及使用最终验证 JAR、真实 PTY 和隔离容器 UID 0 的 6 阶段恢复流程（80 项断言），包括不存在或禁用账号拒绝、账号确认、恢复后受限改密、旧会话失效及审计故障回滚。容器中的 root 测试只记录容器身份；生产宿主的个人 sudo 配置及实际恢复成功流程仍需在交付环境验证。

## 功能与验收

原模板能力对照、基础服务复用、当前和历史验证结果、未接入项及人工审查方法统一见 [管理端功能与验收](../../verification/README.md)。验收结果是本地产物，发布指纹单独保存在 `releases/recovery-identity.json`。

# 企业管理原生数据库基线

本目录用于 `daswork-enterprise` 独立部署。当前数据库由未改动的通用企业迁移 V001–V008 和 `V009__litellm_native_baseline.sql` 组成。V009 是 LiteLLM 第二版原生接入的新安装基线；旧 V009–V082 AI 迁移已经退役，不提供旧 AI 数据升级或自动重置。

## 创建与启动

在 `management/` 目录执行：

```sh
bash scripts/init-enterprise-env.sh
bash scripts/enterprise-compose.sh config --quiet
bash scripts/enterprise-compose.sh up -d --build
```

`.env.enterprise` 权限为 0600，已排除 Git；脚本不打印密码或密钥。新 PostgreSQL 数据卷首次启动执行本目录迁移。首位企业管理员由 `/admin/setup` 网页创建，没有初始化口令。空库不含演示用户、部门、模型、预算、网关身份或执行授权；只包含通用框架元数据、三个固定业务角色及单例控制标识。

Web 初始化填写企业名称，并在同一事务中创建企业根部门及首位管理员。企业根部门可改名，不能删除、停用或移动；新增人员必须选择存在且启用的主部门。

默认端口及服务配置见 [管理端部署说明](../../README.md)。生产入口由部署方配置 HTTPS 反向代理。默认禁止 XLSX 上传，只有容量实际验收后才能显式启用导入。

## 执行与校验

```sh
bash scripts/migrate-enterprise.sh
bash scripts/verify-enterprise-database.sh
```

runner 在执行任何 DDL 前校验全部已应用迁移的版本、描述与 SHA-256。仅接受空数据库或与当前清单完全一致的连续前缀；未知版本、缺口、旧 V009 合同、任意 checksum 变化及无历史的已有对象均拒绝。拒绝不会创建 schema history、修改已有结构或删除数据。runner 使用数据库 advisory lock，每份迁移及其历史行同事务提交；末尾失败会回滚该份迁移，保留此前已提交的通用迁移供排障后重试。

当前原生基线只用于新环境。发现旧 AI 历史时应停止部署，在现有环境之外准备独立新库并人工决定数据留存；脚本没有删库、清卷或覆盖旧数据的路径。新基线投入使用后不得修改已应用迁移，应新增版本。

验证脚本自行创建临时 PostgreSQL 17 容器，数据写入内存挂载且不映射宿主端口；它不使用既有 Compose 数据库或数据卷。完成后只移除自己创建的容器。验证覆盖新装、重复执行、原生合同和不可变约束、未知历史拒绝时结构不变、V009 末尾故障回滚及重试。

| 版本 | 内容 |
| --- | --- |
| V001 | 固定上游 PostgreSQL 结构及必要元数据，无样例业务数据 |
| V002 | 企业账号、部门、三角色、命令、审计、交付及导入元数据 |
| V003 | 本机管理员恢复的受限凭据类型 |
| V004 | 模板菜单及固定角色权限 |
| V005 | 模板完整字段、逐行导入结果及新增并更新模式 |
| V006 | 导入保存前占用公共命令编号 |
| V007 | 企业根部门标识及保护 |
| V008 | 命令摘要 keyId、算法和规范化版本 |
| V009 | LiteLLM 原生主体、Provider 凭据来源、模型/成本声明、原生 Key、预算操作、请求 hold、桌面执行代次、工作台/Goal、诊断及退役证据 |

## 原生接入边界

模型价格只接受 `LITELLM_NATIVE` 且币种为 CNY；声明成本来源及不可变引用仍保存到 `enterprise_ai_price_source` / `enterprise_ai_price_source_ref`。这些是原生成本声明的依据，不建立 Java 价格项、预算预留或结算账本。所有可接受的 AI operation backend 为 `LITELLM_DB_API`，执行 Key 合同为 `LITELLM_NATIVE_V1`。

活动模型直接引用原生 `(model_id, model_revision, price_revision)` 元组，Provider 当前凭据指针引用原生凭据元数据；旧发布包 release、秘密卷、物理部署资源、request/attempt、正文存储和 Java 账本不进入新安装。Provider 密钥由 LiteLLM 管理，企业数据库只保留来源、摘要与引用证据。

原生请求 hold 负责并发准入和调用次数占用：发送已领取即计入已消费，未发送且过期则释放。传输完成不证明业务成功，不清除发送结果未决状态，也不构造失败次数或结算费用。桌面 task/generation/binding、时钟、关闭及退役约束继续保留。

迁移不自动激活模型、创建调用资格、预算或 Key，不连接 LiteLLM。未接通的在线资格、模型激活及原生检查/退役执行器继续拒绝相关新操作；结构存在不表示功能已开放。实际能力与门禁见 [LiteLLM 设计目录](../../../docs/specs/)。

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

轮换时先将新密钥分发给全部新 writer，再切换当前 keyId；原编号仍按首次占用的历史规则验证，新编号才使用新密钥。缺有效当前密钥时拒绝新编号，能核对的历史请求及授权查询可用。去重保留期限和退役条件落实前不自动删除命令、claim 或其历史密钥。

## 宿主运行验收后端

已有独立 PostgreSQL/Redis 服务且 fat jar 构建完成时，可使用宿主 Java 21 运行后端，避免重复构建镜像：

```sh
ENTERPRISE_JAVA_HOME=/path/to/jdk-21 python3 verification/run-enterprise-host.py --check
ENTERPRISE_JAVA_HOME=/path/to/jdk-21 python3 verification/run-enterprise-host.py --detach
```

启动器安全解析私有 `.env.enterprise`，不执行其中的 shell 表达式，不打印配置凭据；只传递必要环境变量。日志默认写入权限为 0600 的 `verification/enterprise-host.log`。端口占用时拒绝启动，不终止原进程。`--detach` 返回进程 PID，停止时应核对并终止该 PID。

只有显式添加 `--acceptance` 才会临时启用导入，容量固定为 1 MiB/100 行。该开关仅用于隔离验收，不修改 `.env.enterprise`，也不代表生产容量通过验收。不要同时启动占用 18081 的 Compose 后端和宿主后端。

## 凭据与备份

企业 PG 备份保留原生命令、意图、来源及不确定结果证据。一次性交付 Redis 只保存短时加密副本，不承担 Provider 密钥版本库。LiteLLM 数据库、其加密密钥及企业部署秘密分别按部署方的恢复方案备份；不得通过清理企业历史来推断远端删除或恢复成功。

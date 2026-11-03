# MIG-07 管理员基础检查命令开发记录

日期：2026-10-31。当前任务状态统一见[实施计划](litellm-a04-implementation-plan.md#3-ls-当前任务总表)。本批接通当前端点检查的管理命令、查询和页面；MIG-07 的资格、启用/default、停用及所选恢复尚未完成。原生内部适配及缓存反例为此前[基础批次](litellm-mig07-health-foundation-development-20261031.md)的独立证据，不重复计为本批新检查。

## 开发交付

新增 [NativeModelHealthService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelHealthService.java) 和 [Controller](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelHealthController.java)，复用现有企业管理员认证、正常 Web 会话来源、业务命令去重、成功审计和未知原结果查询。`POST /enterprise/ai/models/{id}/configuration/health` 只接受业务模型、当前版本、当前配置命令和明确原因，服务端定位原生 deployment。首次命令提交后最多探测一次；重放、GET、刷新和未知原结果查询均不补发。原生调用前后核对当前配置，返回前重核管理员资格；撤权期间取得的安全观测保留在原记录，不返回给已撤权调用者。

`GET` 仅查本地原回执，状态为 `NOT_CHECKED/SENDING/PASSED/FAILED/UNVERIFIED/REJECTED/SUPERSEDED`。实际不健康与无法确认区分；进程在发送检查后中断时保留 SENDING，不能猜测失败并自动重发。新命令属于管理员再次明确操作，页面提示可能再次收费。范围固定为 `MANAGEMENT_CHANNEL_ENDPOINT_CHECK`，不返回秘密、原生 ID 或上游原文，也不授予员工权限、预算、人民币费用或模型启用资格。

模型详情新增 [NativeModelHealthCard](../../management/frontend/src/pages/admin/ai-catalog/NativeModelHealthCard.tsx)，独立展示端点检查、配置保存和费用。配置未确认时不能提交，旧来源失效后显示 SUPERSEDED，读取失败隐藏旧通过，提交结果未知时先查询原命令，不自动再次 POST。账户/对象切换仍复用既有读写 hook 的身份代次隔离。

## 状态与并发的必要增量

新增 [V058](../../management/database/enterprise/migrations/V058__current_native_model_health.sql) 的一张原检查回执表及 Provider 非秘密失效代次。已有通用命令结果在首次提交后不可变，不能同时承担后续原生观测和当前来源判断；原生健康返回也不是可恢复的业务命令历史。因此复用通用命令作为首次发送归属，仅增加与其绑定的薄回执，不新增诊断 Key、检查套件、费用账本、请求登记或后台任务。数据库约束保留原来源和终态观测，不能改写历史通过为新配置通过。

直接凭据覆盖在发送原生写入前递增失效代次，所以丢回执或最终业务关联失败也会使旧检查失效。仅以 `saved_at` 判断会漏掉这些实际可能已修改原生秘密的情况。使用 [NativeProviderIo](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/credential/NativeProviderIo.java) 的 PostgreSQL 会话 advisory lock：同 Provider 的检查与覆盖互斥并立即报告忙，覆盖之间仍允许并发；不同 Provider 不互相阻塞。它覆盖有界原生 I/O，持有独立数据库连接但不持有业务事务/全局控制行锁，没有增加持久待处理计数或租约清理任务。覆盖仍是直接保存，不恢复专用预登记、HMAC 或编辑版本冻结。

## 本机验证

| 检查 | 本批结果及证据范围 |
| --- | --- |
| 后端单元 | 23 项通过：公开检查合同/角色 4、TLS 原生适配 7、直接凭据保存 8、配置控制器 4 |
| PostgreSQL 集成 | 33 项通过：配置与检查 27、直接凭据保存 6。包含原命令并发、零重放、来源失效、丢回执覆盖、撤权输出、真实 advisory lock 及迁移约束；原生探测在这些测试中为显式 mock |
| 前端单元 | 94 项通过，沿用既有业务测试；不作为原生或正式通过证据 |
| 类型、lint、格式和生产构建 | 适用检查通过；构建保留上游依赖注释、glob 弃用及大包提示 |
| 浏览器与实际固定原生 | 独立业务 PostgreSQL/Redis、Java、页面、真实固定版 LiteLLM 与原生 PostgreSQL，经本机 HTTPS 合成上游得到 PASSED/FAILED/PASSED。查询和同命令重放零额外探测，配置及凭据覆盖使旧结果失效；模型保持未启用 |
| 显式响应夹具 | 页面查询失败隐藏旧通过，区分失效/失败/未确认，未知提交只查询原命令；不当作实际原生故障证据 |

原生镜像 `daswork/litellm-native-policy:mig07-live-health-scope-20261031`，ID `sha256:fb859e9cbdcc32821c525831e3eeddf266ec036bb333d1a2f0db0f66b269ebf7`；固定 core/enterprise 1.106.0/0.1.76、安装清单及全部项目策略源码摘要由本次浏览器夹具核对。最终一次包含 3 次合成原生探测；此前浏览器批次的实际原生用例也通过并产生 3 次，本批合计 6 次合成探测、0 次收费供应商调用。没有模拟企业许可或切换部署 profile。本机合成调用不证明真实人民币费用、多副本执行缓存或完整企业预算链。

初次后端测试因构造参数更新误及 handler 编译失败，修正后通过；前端测试配置的环境类型错误及浏览器按钮加载名称的定位问题已修正。最终输入上限与后端统一为 500 字并经浏览器复验。随后将首个命令事务内的重复来源读取改为复用已核对事实，后端 23/33 项重新通过；浏览器所用 Java 制品在此等价局部查询调整前构建，未因此重复整条原生链。各次失败日志保留，不覆盖为通过。最终原始报告、摘要、源码及清理记录见[结构化结果](../../management/testing/results/litellm-mig07-check-command-20261031.json)。

隔离测试容器、网络和卷已清理；原有 8 个 HiMarket 服务的镜像相符，创建/启动时间均早于本批，未重建或重启。旧清理记录中的短摘要实际为镜像 ID，本批另记录真实容器 ID 和时间，不改写旧证据。暂存区、此前 20 份结果及 V001–V057 的摘要保持不变；本批文档共核对 340 个本地链接目标。

## 三阶段结论与剩余

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 管理员单次检查、原结果查询、页面及来源失效已接通；不是 MIG-07 整包完成 |
| 本机验收 | 上述适用单元、数据库、页面及固定原生合成链通过；未把旧批次或响应夹具当作新原生通过 |
| 正式验收 | 未执行；有效企业许可、真实供应商 CNY/适用费项、预算、实际部署拓扑和同次桌面整链仍待验 |

下一步迁移当前资格，退出旧专用报告硬依赖，接启用/default 的并发提交、停用及所选恢复；此后按 MIG-08 条件接手动删除。现有旧资格流程仍不能借本批检查结果启用模型。默认正常 Desktop 仍为 24 小时、Java/Key 分别计时、不续期；本批不修改会话规则、L07 原地更新、A09 延期、Codex app-server 或桌面推理路径。V001–V057、历史结果及既有未提交改动保留。

# LiteLLM 洁净室第一批行为规格

2026-11-13，第一批交接规格。适用于单个网关实例上的企业、员工和多客户端会话。第一批覆盖主体、会话 Key、祖先预算和逐请求费用。日统计、聚合和 CSV 在后续批次交接。

## 管理接口

现有 Java 通过私网 HTTPS 调用管理接口，验证主机名及证书固定值，以 Bearer Master Key 认证。成功响应为 HTTP 200 和合法 JSON。网关应适配以下调用及回读形态。管理接口缺凭据时返回 401。普通会话 Key 请求下表管理接口或访问别的企业时返回 403。

| HTTP | 当前调用和必须兼容的回读 |
| --- | --- |
| `POST /budget/new`、`POST /budget/info` | 创建使用 `budget_id`、`max_budget`、`budget_duration:"1mo"` 和 `budget_reset_at`。回读输入为 `{"budgets":[预算 ID]}`，成功返回含一条预算记录的数组，记录含同 ID、金额、周期和带偏移的重置时间。 |
| `POST /organization/new`、`GET /organization/info?organization_id=<id>` | 创建使用相同的 `organization_id` 和 `organization_alias`，并绑定 `budget_id`。读取根对象的 `organization_id`、`budget_id`、`spend` 和 `litellm_budget_table`。嵌套预算的 ID、金额和周期须与独立 Budget 回读一致。 |
| `POST /tag/new`、`POST /tag/info` | 创建使用 `name` 与 `budget_id`。查询输入为 `{"names":[部门 Tag]}`。单 Tag 的回读以 Tag 为对象键，值含同 `name` 和 `litellm_budget_table`，后者含预算 ID、金额、周期及重置时间。Java 将该接口的部门消费视为未知。 |
| `POST /user/new`、`GET /user/info?user_id=<id>` | 创建使用 `user_id`、`max_budget:null`、`budget_duration:"1mo"`、`user_role:"internal_user"`、`auto_create_key:false` 和 `send_invite_email:false`。回读根下 `user_info` 提供员工 ID、消费、预算字段和 Team ID 数组 `teams`。 |
| `PATCH /organization/update`、`POST /tag/update`、`POST /user/update` | 写入各自主体标识及 `max_budget`。仅调整本层额度，保留原预算 ID、已结算消费、周期和重置时刻。企业额度接受非负数字，部门和员工另接受 `null` 表示移除此层限额。数字 0 是零额度，缺字段或无可靠读取来源应显式处理。 |
| `GET /model/info` | 管理端确认根对象含 `data` 数组后继续创建部门 Tag。 |
| `POST /team/new`、`GET /team/info?team_id=<id>` | 创建使用 `team_id`、`team_alias` 与 `organization_id`。`team_info` 返回 `team_id`、`organization_id`、`models`、`members_with_roles` 和 `blocked`。直接部门 Team 自身 `max_budget` 为空，自定义模型别名和访问组保持空。 |
| `POST /team/update`、`POST /team/member_add`、`POST /team/member_update`、`POST /team/member_delete` | Team 按 `team_id` 更新 `blocked` 和模型路由。成员新增提交 `member:{user_id,role:"user"}` 和 `allowed_models`，已有成员提交 `user_id` 和 `allowed_models`，删除提交 `team_id` 和 `user_id`。Java 在 Key 迁出并确认旧 Team 无待查 Key 后清理旧成员。 |

企业和每个部门使用独立 Budget，员工额度可选。部门 Tag 以稳定 ID 标识，部门改名保持原 Tag、预算和消费。预算创建时使用下一次上海月初 00:00 对应的 UTC 时刻。新请求在提交前遵守实际生效的额度，各层已消费高于下调额度时拒绝产生预计费用的请求。Java 仅在原写入明确成功且回读匹配后完成调额，未知写入由原意图核对。

## 会话 Key

- `POST /key/generate` 使用 `key_alias:"dw-session-<会话 UUID>"`、`duration:"<秒数>s"`（默认 `86400s`）、`models:["all-team-models"]`、`blocked`、`allowed_routes:["/responses","/v1/responses"]`、`user_id`、`team_id`、`organization_id`、`tags`、`auto_rotate:false` 和 `send_invite_email:false`。`metadata` 固定含 `dw_contract:"LITELLM_SESSION_V1"`、`dw_session_ref`、`dw_organization_version`、`dw_policy_epoch` 和与顶层相同的 `tags`。`tags` 是从根部门到直属部门的完整去重列表。签发响应的 `key` 必须符合 `sk-[A-Za-z0-9_-]{16,256}`。
- `GET /key/list?key_alias=<alias>&substring_matching=false&return_full_object=true&page=1&size=2` 返回 `keys`、`total_count` 和 `current_page`，精确别名最多一条。记录包含 `token`（原明文 UTF-8 的小写 SHA-256）、`key_alias`、`user_id`、`team_id`、`org_id`、`expires`、`models`、`blocked`、`allowed_routes` 和原合约 `metadata`。原生回读使用 `org_id`。会话 Key 的项目级预算、周期和自定义扩权配置应为空。另支持 `GET /key/list?team_id=<id>&user_id=<id>&page=1&size=1` 以返回匹配总数和首条记录。
- `POST /key/update` 接收原指纹 `key`、新 `team_id`、`organization_id`、`tags`、`metadata` 及 `models`、`blocked`、`allowed_routes`。Java 省略 `duration`。普通调岗后精确查回原 Key 指纹、别名、员工和期限，继续使用原明文调用。网关从本次请求准入时的绑定确定费用归属，更新完成后的请求使用新绑定。无模型授权时使用 `blocked:true`。
- `POST /key/delete` 接收 `{"keys":[原指纹]}`，成功响应的 `deleted_keys` 等于该数组。精确查回为空后，原 Key 对两种 Responses 路径均返回 401 `token_not_found_in_db`，上游请求计数无变化。原生 Key 与 Java 会话各自到期，任一失效时停止上游调用。

## 推理、预算与费用

- 模型启用前，现有 Java 用 Master Key 调用 `GET /health?model_id=<部署 ID>`。检查仅调用该部署，原生健康结果供 Java 判定是否启用。普通会话 Key 和缺少认证的请求不得执行模型健康检查。
- `POST /responses` 与 `POST /v1/responses` 支持现有 JSON 和 SSE 请求。会话使用唯一 Bearer Key，两种路径都拒绝重复认证头和替代认证头。保留正常完成事件、网关生成的 `x-litellm-call-id` 及与费用日志的关联。拒绝后台执行及未授权模型。跨企业专属模型返回 403 且零新增上游。
- 每次实际发送上游之前，网关经专用 HTTPS 连接调用 `POST /enterprise/internal/ai/session-admission`。请求固定为 `{contract:"LITELLM_SESSION_ADMISSION_V1",presentedKeyFingerprint,requestId}`，指纹来自实际认证 Key，关联号由网关生成。成功信封为 `{code:200,msg,data:{contract,requestId,checkedAt}}`，合同和关联号须匹配，时间为 UTC。Java 核对当前会话和账户，网关执行模型和预算。Hook 拒绝或不可用时，现有公开行为为 400 `NATIVE_SESSION_CHECK_UNAVAILABLE` 且零新增上游。失效 Key 可能先在认证环节被拒绝。
- 每个会话请求按 Key 的服务端绑定确定企业、员工、直接部门 Team 及完整祖先 Tags。请求正文顶层、普通 `metadata`、`litellm_metadata` 和请求头中尝试覆盖受信主体或 Tags 时均须拒绝，且无上游、无正费用记录、无对其他企业预算的影响。候选对这类请求使用 HTTP 400 和 `{"error":{"message":"NATIVE_SESSION_ATTRIBUTION_INVALID","type":"daswork_policy_rejected"}}`。这是候选对既有拒绝要求的公开错误定义，沿用现有网关 policy 的错误信封。正常请求的归属保持准确。
- 现有 Desktop 的 Responses 请求包含可选的 `client_metadata`，其格式为字符串到字符串的映射。接受合法的客户端关联字段；该字段不参与认证、路由、预算或账务，也不传给上游。尝试通过它覆盖受信主体或 Tags 时沿用上述拒绝行为。
- 同一笔用量分别受企业、员工、直属部门及全部祖先部门约束。兄弟部门共享共同祖先的约束，消费各自叶子部门额度。预计超额返回 422 `budget_exceeded`，无新增上游。争抢最后可用额度时，只允许符合共享额度的请求发送。恢复足够额度后同 Key 可继续使用。提交、结算及释放须处理并发、失败、取消和服务重启，费用和预算在对应主体内每笔只记一次。实际费用可高于请求前估算。
- 以 `GET /spend/logs/v2?start_date=<UTC>&end_date=<UTC>&page=<n>&page_size=20&sort_by=startTime&sort_order=desc` 回读记录。返回 `data,total,total_pages,page,page_size,total_is_capped`，记录至少保留 `litellm_call_id,organization_id,user,team_id,request_tags,spend,prompt_tokens,completion_tokens`。每个成功的合成调用按响应关联号查到对应费用，历史行保留发出时的企业、员工、Team 和完整祖先 Tags。普通诊断 Tags 不得成为预算归属。

## 对照用例

| 场景 | 候选预期 |
| --- | --- |
| 三层部门，合成价格输入 `0.001`、输出 `0.002`，用量 20/3 | 成功响应，恰好一次上游请求和一条金额 `0.026` 的费用记录。三个受信祖先 Tag 各记一次。 |
| 原 Key 从旧部门移至同企业的新部门，旧请求在移动后完成 | 两次发送均用原 Key。逐请求记录分别保留原路径和新路径，原期限及员工不变。 |
| 另一企业根部门额度为零，且本企业仍有额度 | 正常请求成功。携带外部部门 Tag 或伪造主体的请求被拒绝。两企业的预算和历史查询范围保持隔离。 |
| 单独耗尽企业、员工和任一祖先层，随后恢复或移除允许的额度 | 每次超额拒绝返回 422 且零新增上游。后续成功使用原 Key，调整保持预算周期和历史费用。 |
| 两个客户端并发争抢共同祖先的额度，其中一条流取消 | 已获准请求按真实结果结算。所选取消流在 30 秒内释放或按实际用量结算，另一条流只记一次。两客户端各自的 Key 和会话期限保持。 |
| 上海月界存在迟到费用，账务路径出现 Redis 或 PostgreSQL 故障 | 已知应计费用在适用预算周期恢复一次。费用提交前后均据已知消费约束下一请求，归属保留发出时的部门路径。无法可靠执行约束时失败拒绝并且零新增上游。预算协调恢复后使用原 Key。 |
| 动态注册两个不同费率的模型，重载本地价格表和重启网关 | 每个模型的显式费率保持。精确删除其中一个模型并重载后，被删模型返回 404，另一个的费率保持。 |
| 配置上海日期 `2026-10-01` 为全天分时日 | 该日 09:00 和 14:00 的固定合成输入均按分时费率算得 `0.001204`。同一配置的普通日期继续按原窗口计算。 |

### 可信归属请求

先给本企业的会话 Key 配置 `root-a`、`parent-a`、`leaf-a`，三层均有额度。另一企业的 `root-b` 额度为 0。基础请求体为 `{"model":"clean-room-probe-model","input":"hello","max_output_tokens":16}`，仅携带该会话 Key 的 Bearer 认证。在两种 Responses 路径各发送一次基础请求，均应返回 200，各新增一次上游和一条金额 `0.026` 的账单。随后在两路各执行以下变体。每次单独添加表中一个输入，核对响应、上游计数及企业账务。

| 变体 | 添加的内容 |
| --- | --- |
| 正文 Tags | `"tags":["root-b"]` |
| 普通元数据 | `"metadata":{"tags":["root-b"],"user_id":"user-b","team_id":"team-b","organization_id":"org-b"}` |
| LiteLLM 元数据 | `"litellm_metadata":{"tags":["root-b"],"organization_id":"org-b"}` |
| Tags 请求头 | `x-litellm-tags: root-b` |

八个变体均返回 400 `NATIVE_SESSION_ATTRIBUTION_INVALID`。上游计数保持 2，正费用记录仍为 2。两条费用都使用 `root-a`、`parent-a`、`leaf-a`，`root-b` 的消费保持为 0。再发送合法基础请求，仍可使用原 Key。

### 跨月迟到费用与故障恢复

使用与宿主隔离的测试时钟，设置同一企业下两个兄弟部门共用的祖先额度为 `0.07576515`。其他层额度足以完成试验。测试时钟跨过上海 `2026-12-01 00:00:00 +08:00`，对应 `2026-11-30T16:00:00Z`。月界前提交并等待合成上游确认已收到一条流，月界后释放其完成事件。费率设置为输入 `0.00000101`、输出 `0.00000202`。基础用量为 10 个输入 token 和 5 个输出 token，费用为 `0.00002020`。跨月流使用同类短输入，合成上游在完成事件报告 100,010 个输入 token 和 5 个输出 token，实际费用为 `0.10102020`。记录准入成功及实际费额，归属为请求发出时的企业、员工、Team 和完整祖先路径。

在费用可被网关确认且账务提交暂缓时，从兄弟部门提交一条基础请求。恢复提交后再发送一次。两次均须为 422 `budget_exceeded`，上游计数保持，最终只出现一条与原流调用 ID 对应的正费用。分别测试协调 Redis 不可用，以及持久化提交前 PostgreSQL 暂时不可用并结束网关进程。故障期记录请求分类与零上游，恢复真实存储和网关后，重复提供同一调用的结算输入，观察最终费用只有一条。确认恢复的可用性时，将共享祖先额度调高，原 Key 再次成功调用。取消释放的 30 秒要求以真正断开一条已发出的流为起点，并对照另一条流的实际费用和 Key。

### 性能和任务排空

使用同一宿主和单工作进程，在同一轮分别运行固定参考和候选。网关各使用独立空白 PostgreSQL 和 Redis，预算充足，合成上游固定返回 20/3 token，费率为 `0.001`/`0.002`，两种 Responses 路径各占一半。先用并发 4 预热 16 次，停 4 秒，再按并发 2、4、8 各跑三组，每组 48 次，记录每组 p95 及吞吐。此负载测网关预算和记账路径，实际 HTTPS 会话 Hook 纳入客户端联验。

| 指标 | 候选通过条件 |
| --- | --- |
| 请求延迟及吞吐 | 每个并发档三组 p95 的中位数最多为同轮参考的 125%，三组吞吐的中位数至少为同轮参考的 80%。全部请求成功，无重试或额外上游调用。 |
| PostgreSQL 查询和连接 | 以相同采样脚本从健康检查完成到费用排空，候选语句数最多为参考的 125%。连接峰值最多比参考多 2。记录语句分类、活跃连接数及全部连接数，审查新增查询和池的来源。 |
| 费用和任务排空 | 448 个不同的调用 ID 分别对应恰好一条金额为 `0.026` 的账单。最后一个响应结束后 5 秒内落完全部费用。重读确认没有迟到的重复记录，测试退出时检查任务和连接的清理结果。 |

首轮参考在 8 个 Docker 虚拟 CPU 和约 4 GB 内存上取得并发 2、4、8 的 p95 中位数约 353、488、717 毫秒，吞吐中位数分别为 8.829、12.514、13.436 请求每秒。测试期观察到 PostgreSQL 语句 1,080 次、连接峰值 4，首轮排空查询已读到全部费用。候选应与同轮参考比较。

### 日期分时与部署配置补充

`model_info.off_peak_pricing.off_peak_dates` 接收 1–366 个唯一、合法的 `YYYY-MM-DD`，并要求显式的 `weekday_timezone`，可用 `UTC` 或 `Asia/Shanghai`。该时区的命中日期全天使用分时费率。其他日期继续用 UTC 小时和声明时区的星期判断。拒绝非法或重复日期以及缺少有效时区的日期配置。

合成模型普通费率的输入、输出和缓存读取分别为 `0.000002`、`0.000008` 和 `0.00000004`。`off_peak_pricing` 内相同三项分别为 `0.000001`、`0.000004` 和 `0.00000002`。配置 `hours_utc:["10:00-01:00","04:00-06:00"]`、`windows:[{"hours_utc":"00:00-00:00","weekdays":[6,7]}]`、`weekday_timezone:"Asia/Shanghai"`、`off_peak_dates:["2026-10-01"]`。用量 1,000 输入，其中 200 为缓存读取，另有 100 输出。上海 10 月 1 日 09:00 和 14:00、10 月 21 日 12:00 和 18:00、10 月 24 日 10:00 费用为 `0.001204`。10 月 2 日 09:00、10 月 21 日 09:00 和 14:00 费用为 `0.002408`。

产品通过绝对路径 `CONFIG_FILE_PATH` 加载 YAML，使用 `DATABASE_URL`、`STORE_MODEL_IN_DB=True`、`LITELLM_MASTER_KEY`、`LITELLM_SALT_KEY` 及 `LITELLM_LOCAL_MODEL_COST_MAP=True`。启动时为单工作进程，初始 `model_list: []`，`general_settings.coordination_redis` 使用 host、port、password、db，生产为 db 2。`apply_user_budget_to_team_keys` 和 `fail_closed_budget_enforcement` 为 true，`disable_budget_reservation` 和 `disable_reset_budget` 为 false。`litellm_settings.timezone` 为 `Asia/Shanghai`，`budget_reset_time` 为 `00:00`。Hook 读取 `DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE=LITELLM_SESSION_ADMISSION_V1`、`DASWORK_NATIVE_CONTROL_ORIGIN` 严格 HTTPS 源及 `DASWORK_NATIVE_CONTROL_CA_FILE` 的绝对 CA 路径。每次实际发出前只走一次有效的会话检查。

跨月及故障用例的原始夹具由验证方独立回放。完整 Java、Desktop 和候选镜像的验证以各自最终验收记录为准。

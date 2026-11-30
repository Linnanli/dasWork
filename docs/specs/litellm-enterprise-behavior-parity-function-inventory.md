# LiteLLM 候选函数与 SQL 核对索引

> 历史候选盘点，非 1.109.1 当前目录。起点函数按原锚点核对，后续相对源码链接可在[迁移前的本索引](https://github.com/Linnanli/dasWork/blob/751b04f2e2af8d3f0ebe9b14187a9acc4571a43b/docs/specs/litellm-enterprise-behavior-parity-function-inventory.md)中打开。

候选固定为 `41440d5a504399f3ca8e08288448f30ee91454b8`，文件树 `eaa3c4961a5835a9f3559eef448fade93f712bcc`。索引按 Python AST 列出 146 个函数和方法，包括路由闭包、协议和初始化。函数链接固定到审查起点的主仓提交。每一行挂接[行为一致性执行项](litellm-enterprise-behavior-parity-execution-plan.md)。入口归属已经盘点，原生传递分支、对照状态和反例仍在各执行项更新。

合并候选 `6be59739` 已移除本地 `management.key_delete` 和 `Subjects.key_delete`。入口经产品 Master 校验后转交开源 `delete_key_fn`，负责撤销审计和缓存清理。后续候选 `eb359136` 从同一 SQL 绑定读取存量 Key、Team 和 User RPM，由 `inference.request_rpm_headers` 调用原生 v3 限流器并经原账本结算。下表保留两个已删除函数的起点锚点。最新分支及证据见 [KEY-06 与 AUTH-07 的执行记录](litellm-enterprise-behavior-parity-execution-20261114.md#auth-07-原生限流与会话签发)。

## __main__.py

| 候选函数 | 执行项 |
| --- | --- |
| [main](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/__main__.py#L17) | OPS-02、OPS-06 |

## app.py

| 候选函数 | 执行项 |
| --- | --- |
| [utc_now](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L53) | OPS-01、OPS-03、OPS-07、LED-12 |
| [gateway_lifespan](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L57) | OPS-01、OPS-03、OPS-07、LED-12 |
| [gateway_lifespan.lifespan](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L65) | OPS-01、OPS-03、OPS-07、LED-12 |
| [create_app](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L96) | OPS-01、OPS-03、OPS-07、LED-12 |
| [create_app.master](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L112) | AUTH-01、ADM-01、INF-06、INF-07、ACC-01 |
| [create_app.public_error](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L122) | AUTH-01、ADM-01、INF-06、INF-07、ACC-01 |
| [create_app.invalid_request](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L131) | AUTH-01、ADM-01、INF-06、INF-07、ACC-01 |
| [create_app.database_error](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L135) | AUTH-01、ADM-01、INF-06、INF-07、ACC-01 |
| [create_app.health](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L145) | OPS-04、AUTH-02 至 AUTH-08、INF-01 至 INF-08 |
| [create_app.respond](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L150) | OPS-04、AUTH-02 至 AUTH-08、INF-01 至 INF-08 |
| [create_app.native_management](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L155) | OPS-03、AUTH-01、ROUTE-04、ROUTE-05、REP-05 |
| [report_reader](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L168) | OPS-01、OPS-03、OPS-07、LED-12 |
| [report_reader.query](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L173) | OPS-01、OPS-03、OPS-07、LED-12 |
| [subjects_dep](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L179) | OPS-01、OPS-03、OPS-07、LED-12 |
| [ledger_dep](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L186) | OPS-01、OPS-03、OPS-07、LED-12 |
| [admission_dep](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L193) | OPS-01、OPS-03、OPS-07、LED-12 |
| [management](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L205) | ADM-01 至 ADM-12、KEY-01 至 KEY-08 |
| [management.budget_new](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L209) | ADM-01 |
| [management.budget_info](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L213) | ADM-02 |
| [management.organization_new](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L217) | ADM-03 |
| [management.organization_info](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L221) | ADM-03 |
| [management.organization_update](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L225) | ADM-04 |
| [management.tag_new](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L229) | ADM-05 |
| [management.tag_info](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L233) | ADM-05 |
| [management.tag_update](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L237) | ADM-06 |
| [management.user_new](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L241) | ADM-07 |
| [management.user_info](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L245) | ADM-07 |
| [management.user_update](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L249) | ADM-08 |
| [management.team_new](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L253) | ADM-09 |
| [management.team_info](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L257) | ADM-09 |
| [management.team_update](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L261) | ADM-10 |
| [management.member_add](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L265) | ADM-11 |
| [management.member_update](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L269) | ADM-11 |
| [management.member_delete](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L273) | ADM-12 |
| [management.key_generate](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L277) | KEY-01 至 KEY-03 |
| [management.key_update](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L281) | KEY-04、KEY-07、KEY-08 |
| [management.key_list](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L285) | KEY-05、KEY-07 |
| [management.key_delete](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L300) | KEY-06 至 KEY-08 |
| [is_native_management](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L324) | OPS-03、AUTH-01、ROUTE-04、ROUTE-05、REP-05 |
| [NativeManagement.__init__](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L335) | OPS-03、AUTH-01、ROUTE-04、ROUTE-05、REP-05 |
| [NativeManagement.__call__](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/app.py#L338) | OPS-03、AUTH-01、ROUTE-04、ROUTE-05、REP-05 |

## batching.py

| 候选函数 | 执行项 |
| --- | --- |
| [Batch.__init__](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/batching.py#L17) | LED-06 至 LED-09 |
| [Batcher.__init__](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/batching.py#L25) | LED-06 至 LED-09 |
| [Batcher.submit](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/batching.py#L31) | LED-06 至 LED-09 |
| [Batcher.seal](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/batching.py#L60) | LED-06 至 LED-09 |

## contracts.py

| 候选函数 | 执行项 |
| --- | --- |
| [PublicError.__init__](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/contracts.py#L24) | INF-01、INF-06、KEY-02、LED-02 |
| [KeyPolicy.check_policy](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/contracts.py#L132) | INF-01、INF-06、KEY-02、LED-02 |
| [month_start](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/contracts.py#L171) | INF-01、INF-06、KEY-02、LED-02 |
| [next_month](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/contracts.py#L175) | INF-01、INF-06、KEY-02、LED-02 |

## inference.py

| 候选函数 | 执行项 |
| --- | --- |
| [Usage.counts](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L82) | COST-01 至 COST-08、INF-03 至 INF-05 |
| [ProviderEvent.settlement](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L92) | COST-01 至 COST-08、INF-03 至 INF-05 |
| [output_usage](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L98) | COST-01 至 COST-08、INF-03 至 INF-05 |
| [interrupted_usage](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L103) | COST-01 至 COST-08、INF-03 至 INF-05 |
| [estimate_input](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L117) | COST-01 至 COST-08、INF-03 至 INF-05 |
| [settled](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L122) | COST-01 至 COST-08、INF-03 至 INF-05 |
| [provider_status](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L129) | INF-04、INF-06、INF-07 |
| [ProviderError.__init__](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L141) | INF-04、INF-06、INF-07 |
| [ProviderError.frame](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L152) | INF-04、INF-06、INF-07 |
| [events](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L157) | INF-03 至 INF-07、AUTH-06、LED-05、COST-05 |
| [close_stream](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L197) | INF-03 至 INF-07、AUTH-06、LED-05、COST-05 |
| [parse_responses_request](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L205) | AUTH-02 至 AUTH-08、INF-01、INF-02、ROUTE-01 至 ROUTE-03 |
| [responses](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L220) | AUTH-02 至 AUTH-08、INF-01、INF-02、ROUTE-01 至 ROUTE-03 |
| [dispatch](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L238) | AUTH-02 至 AUTH-08、INF-01、INF-02、ROUTE-01 至 ROUTE-03 |
| [serialize_response](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/inference.py#L271) | INF-03 至 INF-07、AUTH-06、LED-05、COST-05 |

## ledger.py

| 候选函数 | 执行项 |
| --- | --- |
| [Limit.scope](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L114) | LED-01 至 LED-07、KEY-08、AUTH-02、AUTH-05、COST-04 |
| [Ledger.__init__](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L177) | LED-01 至 LED-07、KEY-08、AUTH-02、AUTH-05、COST-04 |
| [Ledger.read_budgets](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L193) | LED-01 至 LED-07、KEY-08、AUTH-02、AUTH-05、COST-04 |
| [Ledger.check_binding](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L207) | LED-01 至 LED-07、KEY-08、AUTH-02、AUTH-05、COST-04 |
| [Ledger.reserve](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L224) | LED-01 至 LED-07、KEY-08、AUTH-02、AUTH-05、COST-04 |
| [Ledger.check_coordination](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L248) | LED-07 至 LED-12、COST-08 |
| [Ledger.hold](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L257) | LED-01 至 LED-07、KEY-08、AUTH-02、AUTH-05、COST-04 |
| [Ledger.confirmed_spend](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L290) | LED-01 至 LED-07、KEY-08、AUTH-02、AUTH-05、COST-04 |
| [Ledger.release](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L303) | LED-01 至 LED-07、KEY-08、AUTH-02、AUTH-05、COST-04 |
| [Ledger.note_fee](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L315) | LED-07 至 LED-12、COST-08 |
| [Ledger.clear_fee](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L318) | LED-07 至 LED-12、COST-08 |
| [Ledger.commit](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L323) | LED-07 至 LED-12、COST-08 |
| [Ledger.clean_journal](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L341) | LED-07 至 LED-12、COST-08 |
| [Ledger.recover](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L354) | LED-07 至 LED-12、COST-08 |
| [Ledger.recovery_worker](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L376) | LED-07 至 LED-12、COST-08 |
| [Ledger.finish](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L393) | LED-07 至 LED-12、COST-08 |
| [Ledger.remove_pending](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L438) | LED-07 至 LED-12、COST-08 |
| [Ledger.save_pending](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py#L442) | LED-07 至 LED-12、COST-08 |

## models.py

| 候选函数 | 执行项 |
| --- | --- |
| [Deployment.cost](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/models.py#L36) | COST-01 至 COST-08、ROUTE-01、ROUTE-04、AUTH-05 |
| [Deployment.estimate](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/models.py#L52) | COST-01 至 COST-08、ROUTE-01、ROUTE-04、AUTH-05 |
| [resolve_deployment](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/models.py#L58) | COST-01 至 COST-08、ROUTE-01、ROUTE-04、AUTH-05 |

## reporting.py

| 候选函数 | 执行项 |
| --- | --- |
| [ReportingQuery.__call__](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L42) | REP-01 至 REP-08、ACC-01 |
| [_read](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L62) | REP-01 至 REP-08、ACC-01 |
| [_required_rollup](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L77) | REP-01 至 REP-08、ACC-01 |
| [_validate_organization_dates](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L83) | REP-01 至 REP-08、ACC-01 |
| [_metrics](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L89) | REP-01 至 REP-08、ACC-01 |
| [_key_metrics](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L105) | REP-01 至 REP-08、ACC-01 |
| [_entity_metric](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L109) | REP-01 至 REP-08、ACC-01 |
| [_dimension_metrics](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L113) | REP-01 至 REP-08、ACC-01 |
| [_day](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L124) | REP-01 至 REP-08、ACC-01 |
| [_activity](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L140) | REP-01 至 REP-08、ACC-01 |
| [build_reporting_router](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L172) | REP-01 至 REP-08、ACC-01 |
| [build_reporting_router.organization_activity](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L180) | REP-01 至 REP-08、ACC-01 |
| [build_reporting_router.tag_activity](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L203) | REP-01 至 REP-08、ACC-01 |
| [build_reporting_router.organization_export](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L228) | REP-01 至 REP-08、ACC-01 |
| [build_reporting_router.organization_export.stream_rows](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting.py#L255) | REP-01 至 REP-08、ACC-01 |

## reporting_sql.py

| 候选函数 | 执行项 |
| --- | --- |
| [_cache_count](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting_sql.py#L12) | REP-01 至 REP-07 |
| [_report_source](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting_sql.py#L27) | REP-01 至 REP-07 |
| [_activity_sql](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting_sql.py#L69) | REP-01 至 REP-07 |

## schema.py

| 候选函数 | 执行项 |
| --- | --- |
| [check_schema](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/schema.py#L36) | OPS-02、OPS-08 |
| [run_schema](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/schema.py#L43) | OPS-02、OPS-08 |

## security.py

| 候选函数 | 执行项 |
| --- | --- |
| [fingerprint](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/security.py#L45) | AUTH-01 至 AUTH-04、KEY-01、KEY-02 |
| [bearer](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/security.py#L49) | AUTH-01 至 AUTH-04、KEY-01、KEY-02 |
| [attribution_name](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/security.py#L59) | AUTH-01 至 AUTH-04、KEY-01、KEY-02 |
| [reject_attribution](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/security.py#L64) | AUTH-01 至 AUTH-04、KEY-01、KEY-02 |
| [Admission.__init__](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/security.py#L78) | AUTH-03、AUTH-08、OPS-06 |
| [Admission.request](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/security.py#L82) | AUTH-03、AUTH-08、OPS-06 |
| [Admission.check](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/security.py#L92) | AUTH-03、AUTH-08、OPS-06 |
| [admission_client](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/security.py#L104) | AUTH-03、AUTH-08、OPS-06 |
| [require_hook_denied](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/security.py#L114) | AUTH-03、AUTH-08、OPS-06 |
| [smoke_hook](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/security.py#L124) | AUTH-03、AUTH-08、OPS-06 |

## settings.py

| 候选函数 | 执行项 |
| --- | --- |
| [Settings.load](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/settings.py#L49) | OPS-01、OPS-05、OPS-06 |
| [Settings.tls](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/settings.py#L82) | OPS-01、OPS-05、OPS-06 |

## storage.py

| 候选函数 | 执行项 |
| --- | --- |
| [Database.__init__](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/storage.py#L16) | ADM-01、LED-06 至 LED-12、REP-08 |
| [Database.rows](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/storage.py#L19) | ADM-01、LED-06 至 LED-12、REP-08 |
| [Database.one](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/storage.py#L23) | ADM-01、LED-06 至 LED-12、REP-08 |

## subjects.py

| 候选函数 | 执行项 |
| --- | --- |
| [_iso](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L67) | ADM-01 至 ADM-12、LED-02 |
| [Subjects.__init__](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L72) | ADM-01 至 ADM-12、LED-02 |
| [Subjects._nested](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L77) | ADM-01 至 ADM-12、LED-02 |
| [Subjects.budget_new](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L83) | ADM-01 至 ADM-12 |
| [Subjects.budget_info](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L95) | ADM-01 至 ADM-12 |
| [Subjects.organization_new](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L102) | ADM-01 至 ADM-12 |
| [Subjects.organization_info](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L109) | ADM-01 至 ADM-12 |
| [Subjects.organization_update](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L120) | ADM-01 至 ADM-12 |
| [Subjects.tag_new](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L128) | ADM-01 至 ADM-12 |
| [Subjects.tag_info](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L135) | ADM-01 至 ADM-12 |
| [Subjects.tag_update](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L144) | ADM-01 至 ADM-12 |
| [Subjects.user_new](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L152) | ADM-01 至 ADM-12 |
| [Subjects.user_info](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L165) | ADM-01 至 ADM-12 |
| [Subjects._window](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L175) | ADM-01 至 ADM-12、LED-02 |
| [Subjects.user_update](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L180) | ADM-01 至 ADM-12 |
| [Subjects.team_new](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L186) | ADM-01 至 ADM-12 |
| [Subjects.team_info](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L193) | ADM-01 至 ADM-12 |
| [Subjects.team_update](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L204) | ADM-01 至 ADM-12 |
| [Subjects.member_add](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L211) | ADM-01 至 ADM-12 |
| [Subjects.member_update](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L222) | ADM-01 至 ADM-12 |
| [Subjects.member_delete](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L229) | ADM-01 至 ADM-12 |
| [Subjects.key_new](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L239) | KEY-01 至 KEY-08 |
| [Subjects.key_update](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L265) | KEY-01 至 KEY-08 |
| [Subjects.key_list](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L284) | KEY-01 至 KEY-08 |
| [Subjects.key_delete](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py#L295) | KEY-01 至 KEY-08 |

## 修复新增及替换的函数

合并源码 `a5b89a9c0fe5540b4bbd385816d0bff0fd5d4f39` 曾通过实库回归和正式镜像构建。下表链接定位当前工作区，原有定义仍按上文固定提交保留。

| 候选位置 | 改变的行为与执行项 |
| --- | --- |
| [`response_usage`](../../litellm/daswork_enterprise/inference.py#L251) | 取代 `Usage.counts`，保留计费需要的明细和服务等级，核对 COST-01、COST-02、COST-05 |
| [`failure_usage`](../../litellm/daswork_enterprise/inference.py#L293)、[`unbilled_stream_input`](../../litellm/daswork_enterprise/inference.py#L750) | 按实际部署、发送正文和传输阶段确定失败输入与费用。新增流错误观察回调仅在已接受的上游 SSE 读取期间绑定，记录实际响应来源，账务仍由同一结算入口处理。核对 ROUTE-03、INF-06、COST-05 |
| [`ProviderError.headers`](../../litellm/daswork_enterprise/inference.py#L406) | 失败响应头按错误来源转发，核对 INF-06、INF-07 |
| [`request_rpm_headers`](../../litellm/daswork_enterprise/inference.py#L538)、[`SessionLimitLease`](../../litellm/daswork_enterprise/inference.py#L598) | 会话 Key、Team 及 User RPM、TPM 和 Key 并发槽参与准入。完成、上游失败或断连时处理预占，核对 AUTH-07、KEY-01、KEY-04、LED-05 |
| [`advertise_response`](../../litellm/daswork_enterprise/inference.py#L712)、[`advertise_event`](../../litellm/daswork_enterprise/inference.py#L717) | 普通响应与流帧使用同一历史 ID 保护，核对 AUTH-06、INF-03、INF-04 |
| [`accepted_stream_ended`](../../litellm/daswork_enterprise/inference.py#L746)、[`disconnect_usage`](../../litellm/daswork_enterprise/inference.py#L892) | 保留终态和部分用量，核对 INF-03 至 INF-07、LED-05、COST-05 |
| [`ResponseIDPermissionError.__init__`](../../litellm/daswork_enterprise/response_ids.py#L28)、[`ResponseIDSecurity.enabled`](../../litellm/daswork_enterprise/response_ids.py#L39)、[`authorize`](../../litellm/daswork_enterprise/response_ids.py#L42)、[`seal`](../../litellm/daswork_enterprise/response_ids.py#L74) | 管理响应 ID 的拒绝、开关、归属验证和签发，核对 AUTH-06、INF-03、INF-04、INF-08 |
| [`_sum_metrics`](../../litellm/daswork_enterprise/reporting_sql.py#L38)、[`_upsert`](../../litellm/daswork_enterprise/reporting_sql.py#L45)、[`_stored_rows`](../../litellm/daswork_enterprise/reporting_sql.py#L105) | 取代从原始日志组装报表的 `_report_source`，按原生日表合并、累计和查询，核对 REP-01 至 REP-04、REP-07、REP-08、LED-07 |
| [`create_app.gateway_readiness`](../../litellm/daswork_enterprise/app.py#L243)、[`Ledger.readiness_checkpoint`](../../litellm/daswork_enterprise/ledger.py#L437) | 原生探针叠加候选账本启动状态和费用耐久性，按 OPS-04、LED-11 核对故障与恢复 |
| [`parse_responses_request`](../../litellm/daswork_enterprise/inference.py#L993)、[`apply_request_hooks`](../../litellm/daswork_enterprise/inference.py#L1027)、[`prepare_hook_request`](../../litellm/daswork_enterprise/inference.py#L1157) | 校验客户端关联元数据，执行 YAML 中配置的普通请求前 Hook，包括专用 guardrail。核对 AUTH-04、AUTH-07、INF-02、LED-01 |
| [`Ledger.extend`](../../litellm/daswork_enterprise/ledger.py#L763) | 按改写后的估算核对同一调用的预留、边界和预算补差，核对 AUTH-07、LED-03、LED-04 |
| [`resolve_deployments`](../../litellm/daswork_enterprise/models.py#L210)、[`ResponseDispatch`](../../litellm/daswork_enterprise/inference.py#L1438) | 解析受授权的同名部署顺序和跨模型备用，使用实际调用部署结算。核对 ROUTE-01、ROUTE-02、AUTH-05、COST-04 |
| [`count_response`](../../litellm/daswork_enterprise/input_tokens.py#L88)、[`count_body`](../../litellm/daswork_enterprise/input_tokens.py#L142)、[`_CountSendAdmission`](../../litellm/daswork_enterprise/input_tokens.py#L43)、[`Ledger.count_session`](../../litellm/daswork_enterprise/ledger.py#L496)、[`Ledger.record_count_auth_failure`](../../litellm/daswork_enterprise/ledger.py#L1102) | 三条输入计数入口的鉴权、发送前会话检查、转发、外部资源约束、错误转换及零费用失败记录。核对 INF-08、AUTH-01、AUTH-03、AUTH-06、COST-08 |
| [`Subjects.key_update`](../../litellm/daswork_enterprise/subjects.py#L428) | 存量会话按指纹调额、原子保留省略字段及返回顶层限额，核对 KEY-04、KEY-08 |
| [`Subjects.member_delete`](../../litellm/daswork_enterprise/subjects.py#L374)、[路由与缓存吊销](../../litellm/daswork_enterprise/app.py#L421) | 同一事务撤销成员及其 Key，提交后清理缓存。核对 ADM-12、KEY-06、AUTH-08 |
| [`apply_response_guardrails`](../../litellm/daswork_enterprise/inference.py#L1648) | 仅对适用的普通响应执行响应后护栏，使用实际部署策略并保留真实用量。核对 AUTH-07、INF-02、COST-05 |
| [`Admission._request`](../../litellm/daswork_enterprise/security.py#L119)、[`Admission.check`](../../litellm/daswork_enterprise/security.py#L155)、[`Admission.require_inactive`](../../litellm/daswork_enterprise/security.py#L165) | 同一 HTTPS 合同校验、有限正文读取和未激活探针，核对 AUTH-03、OPS-06 |
| [`ResponseDispatch.authorize_send`](../../litellm/daswork_enterprise/inference.py#L1751)、[`authorize_responses_provider_send`](../../litellm/litellm/llms/custom_httpx/http_handler.py#L118) | 标准 HTTPX 每次实际发送前检查会话，覆盖首次、重试和备用。抗撤销屏障按调用 ID 核对 AUTH-03、KEY-08、ROUTE-02 |
| [`retryable_responses_failure`](../../litellm/daswork_enterprise/inference.py#L1694)、[`stream_failure_status`](../../litellm/daswork_enterprise/inference.py#L1706)、[`ResponseStream`](../../litellm/daswork_enterprise/inference.py#L818) | 对照供应商 400、401、403、408、429、499、500、503 和传输分支，检查回退前可暂存的流事件、实际输出后不能换流及连接关闭。核对 ROUTE-01、ROUTE-02、ROUTE-03、INF-04、INF-06 |
| [`settled_response_usage`](../../litellm/daswork_enterprise/inference.py#L1619)、[`Deployment.for_settlement`](../../litellm/daswork_enterprise/models.py#L64)、[供应商 SSE 终态](../../litellm/litellm/responses/streaming_iterator.py#L620)、[`Ledger.finish`](../../litellm/daswork_enterprise/ledger.py#L928) | 在回调改写前固定用量，复核已发送部署身份后取终态可用费率，统一核对搜索费和 token 费用。最终金额非有限时保留用量并记录零费用。核对 COST-03、COST-06、COST-07、LED-12 |
| [`Binding`](../../litellm/daswork_enterprise/ledger.py#L188)、[`Fee`](../../litellm/daswork_enterprise/ledger.py#L281)、[结算 SQL](../../litellm/daswork_enterprise/ledger.py#L106)、[`Ledger.finish_budget_denial`](../../litellm/daswork_enterprise/ledger.py#L944) | 从可信会话快照取得 Key 别名，预算拒绝复用零费用失败落库及重放，旧 Redis 账务记录缺新字段时仍可回放。核对 COST-04、LED-01、LED-07、REP-01、REP-05、OPS-08 |
| [`Subjects.key_new`](../../litellm/daswork_enterprise/subjects.py#L392)、[Tag 行锁与认领](../../litellm/daswork_enterprise/subjects.py#L54)、[`KeyAliasConflict`](../../litellm/daswork_enterprise/contracts.py#L196) | 按顺序锁定共享 Tags，签发或改绑写入成功后才能认领。重复别名固定返回 400，其他数据故障保留既有分类。核对 KEY-02、KEY-04、KEY-08 |

## 合并版本新增和替换的定义索引

按 AST 对照相同的顶层包范围。当前工作区 17 个 Python 文件有 282 个函数或方法定义。与起点相比，146 个限定名称为新增或替换，10 个起点名称已删除或移动，其余 136 个名称沿用。下表覆盖所有新增或替换的定义，仍沿用的定义按上文起点索引追踪。这里记录源码归属，各分支的配对状态见执行清单。

| 文件 | 当前新增或替换的函数 | 执行项 |
| --- | --- | --- |
| `app.py` | [`create_app.count_response_input`](../../litellm/daswork_enterprise/app.py#L258) | INF-08、AUTH-01、AUTH-03 |
| `app.py` | [`create_app.gateway_readiness`](../../litellm/daswork_enterprise/app.py#L243) | OPS-04、LED-11 |
| `app.py` | [`public_error`](../../litellm/daswork_enterprise/app.py#L160) | INF-06、INF-07、AUTH-01 |
| `app.py` | [`respond`](../../litellm/daswork_enterprise/app.py#L344) | OPS-04、AUTH-01 至 AUTH-08、INF-01 至 INF-08 |
| `app.py` | [`_missing_responses_key_error`](../../litellm/daswork_enterprise/app.py#L326)、[`_audit_invalid_responses_body`](../../litellm/daswork_enterprise/app.py#L330) | AUTH-01、INF-01、COST-08 |
| `app.py` | [`proxy_logging_dep`](../../litellm/daswork_enterprise/app.py#L314)、[`rate_limiter_dep`](../../litellm/daswork_enterprise/app.py#L309) | OPS-01、AUTH-07 |
| `batching.py` | [`Batcher._run_batch`](../../litellm/daswork_enterprise/batching.py#L52) | LED-06 至 LED-09 |
| `contracts.py` | [`BudgetExceededError.__init__`](../../litellm/daswork_enterprise/contracts.py#L46) | LED-01、COST-04、REP-05 |
| `contracts.py` | [`MemberDeleteNotFound.__init__`](../../litellm/daswork_enterprise/contracts.py#L131) | ADM-12、AUTH-08 |
| `contracts.py` | [`KeyLimitUpdate.require_limit`](../../litellm/daswork_enterprise/contracts.py#L190)、[`KeyAliasConflict.__init__`](../../litellm/daswork_enterprise/contracts.py#L197)、[`KeyUpdateNotFound.__init__`](../../litellm/daswork_enterprise/contracts.py#L202) | KEY-01、KEY-02、KEY-04、KEY-08 |
| `contracts.py` | [`AdmissionData.require_utc_z`](../../litellm/daswork_enterprise/contracts.py#L213) | AUTH-03、OPS-06 |
| `inference.py` | [`response_usage`](../../litellm/daswork_enterprise/inference.py#L251)、[`settled_response_usage`](../../litellm/daswork_enterprise/inference.py#L1619) | INF-03、COST-01、COST-02、COST-03、COST-06 |
| `inference.py` | [`failure_usage`](../../litellm/daswork_enterprise/inference.py#L293)、[`vendor_rate_limited`](../../litellm/daswork_enterprise/inference.py#L368)、[`accepted_stream_response`](../../litellm/daswork_enterprise/inference.py#L725)、[`stream_interrupted`](../../litellm/daswork_enterprise/inference.py#L739)、[`accepted_stream_ended`](../../litellm/daswork_enterprise/inference.py#L746)、[`unbilled_stream_input`](../../litellm/daswork_enterprise/inference.py#L750)、[`disconnect_usage`](../../litellm/daswork_enterprise/inference.py#L892) | INF-05、INF-06、COST-05、ROUTE-03 |
| `inference.py` | [`ProviderError.headers`](../../litellm/daswork_enterprise/inference.py#L406)、[`SessionRateLimitError.__init__`](../../litellm/daswork_enterprise/inference.py#L416)、[`SessionRateLimitError.headers`](../../litellm/daswork_enterprise/inference.py#L420)、[`RequestHookError.__init__`](../../litellm/daswork_enterprise/inference.py#L425)、[`RequestHookError.headers`](../../litellm/daswork_enterprise/inference.py#L431) | INF-06、INF-07、AUTH-07 |
| `inference.py` | [`checked_counter_statuses`](../../litellm/daswork_enterprise/inference.py#L473)、[`checked_limit_headers`](../../litellm/daswork_enterprise/inference.py#L499)、[`rate_limit_status_headers`](../../litellm/daswork_enterprise/inference.py#L515)、[`rate_limit_unavailable`](../../litellm/daswork_enterprise/inference.py#L533)、[`request_rpm_headers`](../../litellm/daswork_enterprise/inference.py#L538)、[`SessionLimitLease.__init__`](../../litellm/daswork_enterprise/inference.py#L600)、[`SessionLimitLease.acquire_parallel`](../../litellm/daswork_enterprise/inference.py#L607)、[`SessionLimitLease.check_tokens`](../../litellm/daswork_enterprise/inference.py#L626)、[`SessionLimitLease.finish_tokens`](../../litellm/daswork_enterprise/inference.py#L677)、[`SessionLimitLease.release_parallel`](../../litellm/daswork_enterprise/inference.py#L698)、[`response_limits`](../../litellm/daswork_enterprise/inference.py#L1449) | AUTH-07、KEY-01、KEY-04、LED-05 |
| `inference.py` | [`advertise_response`](../../litellm/daswork_enterprise/inference.py#L712)、[`advertise_event`](../../litellm/daswork_enterprise/inference.py#L717) | AUTH-06、INF-03、INF-04 |
| `inference.py` | [`stream_event`](../../litellm/daswork_enterprise/inference.py#L771)、[`events.capture`](../../litellm/daswork_enterprise/inference.py#L799)、[`ResponseStream.__init__`](../../litellm/daswork_enterprise/inference.py#L905)、[`ResponseStream.observe_error`](../../litellm/daswork_enterprise/inference.py#L919)、[`ResponseStream.failure_usage`](../../litellm/daswork_enterprise/inference.py#L922)、[`ResponseStream.frames`](../../litellm/daswork_enterprise/inference.py#L931)、[`ResponseStream.replace`](../../litellm/daswork_enterprise/inference.py#L959)、[`ResponseStream.close`](../../litellm/daswork_enterprise/inference.py#L978) | INF-04、INF-05、COST-05、LED-05 |
| `inference.py` | [`prepare_unrouted_responses`](../../litellm/daswork_enterprise/inference.py#L1229)、[`require_responses_model`](../../litellm/daswork_enterprise/inference.py#L1218)、[`responses_model_type_error`](../../litellm/daswork_enterprise/inference.py#L1208) | AUTH-01、AUTH-05、INF-01、INF-07、COST-08 |
| `inference.py` | [`apply_request_hooks`](../../litellm/daswork_enterprise/inference.py#L1027)、[`guarded_request_body`](../../litellm/daswork_enterprise/inference.py#L1117)、[`checked_hook_edits`](../../litellm/daswork_enterprise/inference.py#L1138)、[`prepare_hook_request`](../../litellm/daswork_enterprise/inference.py#L1157)、[`apply_response_guardrails`](../../litellm/daswork_enterprise/inference.py#L1648) | INF-02、AUTH-07、LED-03、COST-04 |
| `inference.py` | [`set_responses_error_headers`](../../litellm/daswork_enterprise/inference.py#L1192) | INF-01、INF-07 |
| `inference.py` | [`run_configured_request_hooks`](../../litellm/daswork_enterprise/inference.py#L1102)、[`ConfiguredHookRejection.__init__`](../../litellm/daswork_enterprise/inference.py#L436)、[`ConfiguredHookRejection.response`](../../litellm/daswork_enterprise/inference.py#L440) | AUTH-07、INF-07、COST-08、LED-05 |
| `inference.py` | [`responses_transport_failure`](../../litellm/daswork_enterprise/inference.py#L1683)、[`retryable_responses_failure`](../../litellm/daswork_enterprise/inference.py#L1694)、[`stream_failure_status`](../../litellm/daswork_enterprise/inference.py#L1706)、[`scoped_deployments_in_cooldown`](../../litellm/daswork_enterprise/inference.py#L1727)、[`ResponseDispatch.__init__`](../../litellm/daswork_enterprise/inference.py#L1734)、[`ResponseDispatch.select`](../../litellm/daswork_enterprise/inference.py#L1746)、[`ResponseDispatch.authorize_send`](../../litellm/daswork_enterprise/inference.py#L1751)、[`ResponseDispatch.invoke`](../../litellm/daswork_enterprise/inference.py#L1770)、[`ResponseDispatch.retry_count`](../../litellm/daswork_enterprise/inference.py#L1806)、[`ResponseDispatch.routes`](../../litellm/daswork_enterprise/inference.py#L1817)、[`ResponseDispatch.fallback_plans`](../../litellm/daswork_enterprise/inference.py#L1828)、[`ResponseDispatch.available_routes`](../../litellm/daswork_enterprise/inference.py#L1850)、[`ResponseDispatch.run_routes`](../../litellm/daswork_enterprise/inference.py#L1856)、[`ResponseDispatch.can_retry_stream_http`](../../litellm/daswork_enterprise/inference.py#L1921)、[`ResponseDispatch.wait_to_retry`](../../litellm/daswork_enterprise/inference.py#L1938) | INF-04、INF-06、ROUTE-01、ROUTE-02、AUTH-03、AUTH-05 |
| `input_tokens.py` | [`_CountSendAdmission.__init__`](../../litellm/daswork_enterprise/input_tokens.py#L44)、[`_CountSendAdmission.check`](../../litellm/daswork_enterprise/input_tokens.py#L50)、[`public_error`](../../litellm/daswork_enterprise/input_tokens.py#L58)、[`authenticate`](../../litellm/daswork_enterprise/input_tokens.py#L75)、[`count_response`](../../litellm/daswork_enterprise/input_tokens.py#L88)、[`has_external_item`](../../litellm/daswork_enterprise/input_tokens.py#L121)、[`count_tool_allowed`](../../litellm/daswork_enterprise/input_tokens.py#L133)、[`count_body`](../../litellm/daswork_enterprise/input_tokens.py#L142) | AUTH-01、AUTH-03、AUTH-06、COST-08、INF-08 |
| `ledger.py` | [`Binding.allows_model`](../../litellm/daswork_enterprise/ledger.py#L229)、[`Binding.tpm_scopes`](../../litellm/daswork_enterprise/ledger.py#L245)、[`Reservation.deployment`](../../litellm/daswork_enterprise/ledger.py#L306)、[`Ledger.check_session`](../../litellm/daswork_enterprise/ledger.py#L482)、[`Ledger.check_model`](../../litellm/daswork_enterprise/ledger.py#L492) | KEY-04、AUTH-05、AUTH-07、LED-01 |
| `ledger.py` | [`Binding.model_denial_type`](../../litellm/daswork_enterprise/ledger.py#L232)、[`Ledger._authorize_responses`](../../litellm/daswork_enterprise/ledger.py#L590) | AUTH-01、AUTH-05、INF-01、COST-08 |
| `ledger.py` | [`SessionAuthenticationError.__init__`](../../litellm/daswork_enterprise/ledger.py#L258)、[`SessionAuthenticationError.original_error`](../../litellm/daswork_enterprise/ledger.py#L268)、[`Ledger.record_responses_auth_failure`](../../litellm/daswork_enterprise/ledger.py#L1029) | AUTH-01、AUTH-08、COST-08 |
| `ledger.py` | [`Ledger.check_responses_key`](../../litellm/daswork_enterprise/ledger.py#L476)、[`Ledger.record_responses_parse_failure`](../../litellm/daswork_enterprise/ledger.py#L1005) | AUTH-01、INF-01、COST-08 |
| `ledger.py` | [`Ledger.authorize_missing_responses_input`](../../litellm/daswork_enterprise/ledger.py#L632)、[`Ledger._current_responses_budget_error`](../../litellm/daswork_enterprise/ledger.py#L660) | INF-01、LED-01、COST-08 |
| `ledger.py` | [`missing_input_estimate`](../../litellm/daswork_enterprise/ledger.py#L321)、[`Ledger._check_responses_budget`](../../litellm/daswork_enterprise/ledger.py#L650) | INF-01、COST-04、LED-01 |
| `ledger.py` | [`Ledger.readiness_checkpoint`](../../litellm/daswork_enterprise/ledger.py#L437) | OPS-04、LED-11 |
| `ledger.py` | [`_restore_pending_count_audit`](../../litellm/daswork_enterprise/ledger.py#L383) | LED-11、INF-08、COST-08 |
| `ledger.py` | [`Ledger.count_session`](../../litellm/daswork_enterprise/ledger.py#L496)、[`Ledger.record_count_auth_failure`](../../litellm/daswork_enterprise/ledger.py#L1102) | INF-08、AUTH-01、COST-08 |
| `ledger.py` | [`require_model_access`](../../litellm/daswork_enterprise/ledger.py#L310)、[`Ledger.authorize_unrouted_responses`](../../litellm/daswork_enterprise/ledger.py#L625)、[`Ledger._retarget`](../../litellm/daswork_enterprise/ledger.py#L807) | AUTH-05、INF-01、LED-01、LED-03 |
| `ledger.py` | [`Binding.budget_scopes`](../../litellm/daswork_enterprise/ledger.py#L253) | KEY-04、LED-01、LED-03 |
| `ledger.py` | [`Ledger.estimate_reservation`](../../litellm/daswork_enterprise/ledger.py#L717)、[`Ledger._exceeds_budget`](../../litellm/daswork_enterprise/ledger.py#L749)、[`Ledger.extend`](../../litellm/daswork_enterprise/ledger.py#L763) | COST-04、LED-01、LED-03、LED-04 |
| `ledger.py` | [`Ledger.finish_budget_denial`](../../litellm/daswork_enterprise/ledger.py#L944)、[`Ledger._record_budget_denial`](../../litellm/daswork_enterprise/ledger.py#L948)、[`Ledger._fee`](../../litellm/daswork_enterprise/ledger.py#L954)、[`Ledger._write_fee`](../../litellm/daswork_enterprise/ledger.py#L1132) | LED-01、LED-07、LED-08、LED-09、REP-05 |
| `ledger.py`、`models.py` | [`Ledger.record_responses_auth_failure`](../../litellm/daswork_enterprise/ledger.py#L1029)、[`DeploymentNotFound.__init__`](../../litellm/daswork_enterprise/models.py#L36) | ROUTE-04、COST-06、COST-08、REP-05 |
| `models.py` | [`responses_audit_model`](../../litellm/daswork_enterprise/models.py#L166)、[`_audit_deployment`](../../litellm/daswork_enterprise/models.py#L178) | AUTH-01、INF-08、COST-08 |
| `models.py` | [`Deployment.for_settlement`](../../litellm/daswork_enterprise/models.py#L64)、[`priced_deployment`](../../litellm/daswork_enterprise/models.py#L301) | COST-06、ROUTE-04 |
| `models.py` | [`DeploymentPlan.tiers`](../../litellm/daswork_enterprise/models.py#L119)、[`DeploymentPlan.tiers.order`](../../litellm/daswork_enterprise/models.py#L124)、[`active_router`](../../litellm/daswork_enterprise/models.py#L132)、[`resolve_deployments`](../../litellm/daswork_enterprise/models.py#L210)、[`resolve_deployment_plan`](../../litellm/daswork_enterprise/models.py#L216)、[`authorized_deployment`](../../litellm/daswork_enterprise/models.py#L236)、[`matching_deployments`](../../litellm/daswork_enterprise/models.py#L242)、[`resolve_candidate`](../../litellm/daswork_enterprise/models.py#L269) | ROUTE-01、ROUTE-02、AUTH-05、COST-04 |
| `models.py` | [`shared_count_audit_model`](../../litellm/daswork_enterprise/models.py#L149) | INF-08、COST-08 |
| `reporting_sql.py` | [`_sum_metrics`](../../litellm/daswork_enterprise/reporting_sql.py#L38)、[`_upsert`](../../litellm/daswork_enterprise/reporting_sql.py#L45)、[`_stored_rows`](../../litellm/daswork_enterprise/reporting_sql.py#L105) | REP-01、REP-02、REP-03、REP-07、REP-08、LED-07 |
| `response_ids.py` | [`ResponseIDPermissionError.__init__`](../../litellm/daswork_enterprise/response_ids.py#L28)、[`ResponseIDSecurity.enabled`](../../litellm/daswork_enterprise/response_ids.py#L39)、[`ResponseIDSecurity.authorize`](../../litellm/daswork_enterprise/response_ids.py#L42)、[`ResponseIDSecurity.seal`](../../litellm/daswork_enterprise/response_ids.py#L74) | AUTH-06、INF-03、INF-04、INF-08 |
| `security.py` | [`has_auth_header`](../../litellm/daswork_enterprise/security.py#L53) | AUTH-02、INF-07 |
| `security.py` | [`_unique_json_object`](../../litellm/daswork_enterprise/security.py#L90)、[`_reject_json_constant`](../../litellm/daswork_enterprise/security.py#L97)、[`AdmissionError.__init__`](../../litellm/daswork_enterprise/security.py#L109)、[`Admission._request`](../../litellm/daswork_enterprise/security.py#L119)、[`Admission.require_inactive`](../../litellm/daswork_enterprise/security.py#L165) | AUTH-03、OPS-06 |
| `storage.py` | [`Database.transaction`](../../litellm/daswork_enterprise/storage.py#L23) | KEY-02、KEY-04、KEY-08、LED-07 |
| `subjects.py` | [`Subjects._team_binding`](../../litellm/daswork_enterprise/subjects.py#L210) | ADM-10、KEY-02、KEY-04 |
| `subjects.py` | [`Subjects._key_update_result`](../../litellm/daswork_enterprise/subjects.py#L456) | KEY-04、KEY-08 |

第 117 轮在 [Responses 准入](../../litellm/daswork_enterprise/inference.py#L1341) 复用原生请求头标签生成器。[费用构造](../../litellm/daswork_enterprise/ledger.py#L955)随唯一结算保留诊断标签，[SQL](../../litellm/daswork_enterprise/ledger.py#L124)在原始日志附加这些标签。COST-08、REP-05 与 OPS-08 分别跟踪成功费用、Java 部门历史和待结算回切。

第 120 轮增加 [`response_log_id`](../../litellm/daswork_enterprise/inference.py#L723)，成功 JSON 和 SSE 终态通过 [`settled`](../../litellm/daswork_enterprise/inference.py#L331)向账本传递各自的日志 ID。[`Fee`](../../litellm/daswork_enterprise/ledger.py#L355)保存可选 ID，[`_FIND`](../../litellm/daswork_enterprise/ledger.py#L73)和 [`_SETTLE`](../../litellm/daswork_enterprise/ledger.py#L132)保持调用关联和幂等。管理诊断共用 [`validDiagnosticRequestId`](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeLogContracts.java#L54) 接受长编码。核对 COST-08、LED-07、LED-10、REP-05 和 OPS-08。

第 121 轮扩展同一日志 ID 选择规则。读取 [`dispatch` 的公开 JSON](../../litellm/daswork_enterprise/inference.py#L1644)、[SSE 已结束响应](../../litellm/daswork_enterprise/inference.py#L874)及[断连部分结算](../../litellm/daswork_enterprise/inference.py#L905)，分别核对 HTTP 200 的失败与取消终态、SSE 未完成、文本增量后断连。SSE 错误字段和创建即断连仍按 INF-04 至 INF-06、COST-05、COST-08、REP-05 追踪。

第 122 轮跟踪原生的 [缓存读取](../../litellm/litellm/caching/caching_handler.py#L293)、[缓存写入条件](../../litellm/litellm/caching/caching_handler.py#L1240)、[缓存 SSE 迭代器](../../litellm/litellm/responses/streaming_iterator.py#L1503)、[费用响应头](../../litellm/litellm/proxy/common_request_processing.py#L1874)和[命中日志 ID](../../litellm/litellm/proxy/spend_tracking/spend_tracking_utils.py#L918)。候选在[请求解析](../../litellm/daswork_enterprise/inference.py#L1021)、[转发与二次检查](../../litellm/daswork_enterprise/inference.py#L1765)、[SSE 转发](../../litellm/daswork_enterprise/inference.py#L797)、[结算](../../litellm/daswork_enterprise/inference.py#L331)及[账本写入](../../litellm/daswork_enterprise/ledger.py#L124)对照正文缓存控制、流重放、费用归零和日志字段。见 AUTH-01、AUTH-03、INF-02、INF-07、COST-08、LED-01、REP-03、REP-05。

第 123 轮增加 [原生缓存结果读取](../../litellm/daswork_enterprise/inference.py#L800)，在 [JSON 和 SSE 分发](../../litellm/daswork_enterprise/inference.py#L1518) 写公开头，并将缓存信息交给[统一结算](../../litellm/daswork_enterprise/ledger.py#L957)。[待结算记录](../../litellm/daswork_enterprise/ledger.py#L357)携带原生缓存字段，保留原调用 ID 回执。按 INF-07、COST-08、LED-01、REP-03、REP-05、OPS-08 核对同一笔费用跨回包、预算、日报和回放的行为。

第 124 轮核对[候选入参解析](../../litellm/daswork_enterprise/inference.py#L1044)和[原生转发](../../litellm/daswork_enterprise/inference.py#L1848)、[缓存读取判断](../../litellm/litellm/caching/caching_handler.py#L293)、[缓存写入判断](../../litellm/litellm/caching/caching_handler.py#L1257)、[命名空间与读取年龄](../../litellm/litellm/caching/caching.py#L575)、[TTL 写入](../../litellm/litellm/caching/caching.py#L737)及[请求异常映射](../../litellm/daswork_enterprise/inference.py#L1522)。按 INF-02、INF-07、COST-08 对照读写和过期后的上游次数、响应内容和费用。两种后端中，普通 JSON 未命中的费用头仍有差异。见[配对记录](litellm-enterprise-behavior-parity-execution-20261114.md#第-124-轮--responses-请求体缓存控制)。

第 125 轮对照[原生折扣和加价](../../litellm/litellm/cost_calculator.py#L1336)、[费用分项头](../../litellm/litellm/proxy/common_request_processing.py#L1884)、[开流响应头](../../litellm/litellm/proxy/common_request_processing.py#L2852)。在候选[结算定价](../../litellm/daswork_enterprise/models.py#L115)、[写入费用行](../../litellm/daswork_enterprise/ledger.py#L957)和[JSON 总费用头](../../litellm/daswork_enterprise/inference.py#L1544)核对同一笔费用。已测 JSON 总额对齐，费用分项、部分 SSE 与错误总额头和断连竞态继续按 INF-05、INF-07、COST-02、COST-08 追踪。[配对记录](litellm-enterprise-behavior-parity-execution-20261114.md#第-125-轮--responses-费用总额与折扣加价)

## 运行 SQL 与补充数据库契约

| 位置 | 核对内容 | 执行项 |
| --- | --- | --- |
| [subjects.py](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/subjects.py) | 主体写入与回读、预算窗口、Key 绑定与 Tag 所有权 | ADM、KEY、LED-02 |
| [ledger.py](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/ledger.py) | 准入批量查询、唯一费用行、各实体窗口更新及并发重放 | KEY-08、AUTH-05、LED |
| [reporting_sql.py](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/reporting_sql.py) | 组织汇总、Tag 分页、总计与分组、CSV 数据行 | REP |
| [schema.sql](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/daswork_enterprise/schema.sql) | 约束、唯一索引、账务运行所需列及安装或切换兼容 | OPS-02、OPS-08、LED-07 |

## 原生入口反查

以下定位文件与固定参考镜像中的 wheel 一致，哈希见[执行记录](litellm-enterprise-behavior-parity-execution-20261114.md)。每条分支按对应执行项检查实际输入、错误和副作用，表中的定位也包括候选未转发的入口。

| 执行项 | 原生调用链 | 需要验证的分支 |
| --- | --- | --- |
| ADM-01、ADM-02 | [预算创建和约束](../../litellm/litellm/proxy/management_endpoints/budget_management_endpoints.py#L43)、[批量读取](../../litellm/litellm/proxy/management_endpoints/budget_management_endpoints.py#L218) | 可选 ID、额度、周期、模型预算、唯一约束错误，读取投影、列表为空和部分命中；本轮已对照其中重复、无效输入和回包 |
| ADM-03、ADM-04 | [新建组织](../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L373)、[更新](../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L705)、[详情](../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L1211) | 已有/内嵌预算、成员与 Team 关联、对象权限、缺记录和失败回滚 |
| ADM-05、ADM-06 | [Tag 写入](../../litellm/litellm/proxy/management_endpoints/tag_management_endpoints.py#L256)、[部署 Tag 修改](../../litellm/litellm/proxy/management_endpoints/tag_management_endpoints.py#L360)、[更新](../../litellm/litellm/proxy/management_endpoints/tag_management_endpoints.py#L406)、[详情](../../litellm/litellm/proxy/management_endpoints/tag_management_endpoints.py#L498) | Budget 关联与缓存失效、已有模型部署变化、部分命中和重复；分别核对业务拒绝与 DB 异常 |
| ADM-07、ADM-08 | [用户新建](../../litellm/litellm/proxy/management_endpoints/internal_user_endpoints.py#L480)、[用户详情](../../litellm/litellm/proxy/management_endpoints/internal_user_endpoints.py#L940)、[更新授权](../../litellm/litellm/proxy/management_endpoints/internal_user_endpoints.py#L1405)、[用户更新](../../litellm/litellm/proxy/management_endpoints/internal_user_endpoints.py#L1699) | 默认会话和成员、自动 Key 模式、团队与 Key 的回包、角色访问、预算修改与缓存 |
| ADM-09 至 ADM-12 | [Team 新建](../../litellm/litellm/proxy/management_endpoints/team_endpoints.py#L1612)、[更新](../../litellm/litellm/proxy/management_endpoints/team_endpoints.py#L2400)、[详情](../../litellm/litellm/proxy/management_endpoints/team_endpoints.py#L5379)、[成员新增](../../litellm/litellm/proxy/management_endpoints/team_endpoints.py#L3703)、[成员更新](../../litellm/litellm/proxy/management_endpoints/team_endpoints.py#L4113)、[成员删除](../../litellm/litellm/proxy/management_endpoints/team_endpoints.py#L3887) | 角色、成员表与主体归属、冲突、更新生效的请求边界、缓存清除和上一身份续话 |
| KEY-01 至 KEY-08 | [签发](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L2351)、[更新](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L4018)、[列表](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L7266)、[删除](../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L4755) | 签发审批与预算、Scope、重复别名、到期与轮换、分页筛选、撤销后的缓存和报表历史 |
| AUTH-06 | [ID Hook](../../litellm/litellm/proxy/hooks/responses_id_security.py#L128)、[归属及配置校验](../../litellm/litellm/proxy/hooks/responses_id_security.py#L149)、[密钥读取与签发](../../litellm/litellm/proxy/hooks/responses_id_security.py#L273)、[SSE 输出改写](../../litellm/litellm/proxy/hooks/responses_id_security.py#L332) | 归属取用户与 Team；默认、允许未管理、关闭配置、管理员豁免、缺少密钥和密钥变化；JSON 及 SSE 公开 ID、入参还原、下游部署与账务归属 |
| AUTH-07 | [公共处理请求前 Hook](../../litellm/litellm/proxy/common_request_processing.py#L2643)、[原生回调遍历](../../litellm/litellm/proxy/utils.py#L3127)、[候选请求入口](../../litellm/daswork_enterprise/inference.py#L1092) | 配置回调的执行顺序、无操作、拒绝、异常、修改正文、并行 guardrail、模型与 Team 生效范围。区分已注册组件与实际请求执行路径 |
| INF-01 至 INF-04、INF-08 | [Responses 创建](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py#L315)、[获取](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py#L812)、[删除](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py#L1243)、[输入项列表](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py#L1359)、[压缩](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py#L1427)、[输入用量](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py#L1739)、[取消](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py#L1871)、[WebSocket](../../litellm/litellm/proxy/response_api_endpoints/endpoints.py#L2717) | 原生存在仅创建、按 ID、后台、第三路由前缀和 WebSocket 等操作；逐一记录候选是否转发、调用方依赖与范围决定 |
| INF-05、COST-05、LED-05 | [断连费用与回调](../../litellm/litellm/proxy/common_request_processing.py#L472)、[SSE 清理](../../litellm/litellm/proxy/common_request_processing.py#L4563)、[部分用量迭代器](https://github.com/Linnanli/dasWork/blob/d77de4fcabcab4ba3e8b02486402e75e904f4434/litellm/litellm/responses/streaming_iterator.py#L1121) | 首次有效输出前、文本、工具参数、终态前后及上游断流；关闭资源、清理预占和正常停机后 SQL 读回 |
| LED-04、LED-05 | [原生已交付帧的取消条件](../../litellm/litellm/proxy/common_request_processing.py#L4723)、[取消时的预占回收](../../litellm/litellm/proxy/spend_tracking/budget_reservation.py#L389)、[候选预占](../../litellm/daswork_enterprise/ledger.py#L452)、[候选释放](../../litellm/daswork_enterprise/ledger.py#L607) | 区分无帧、仅生命周期或输出项和实际文本或工具参数。比较断开后的预算准入、真实计数回收、共享祖先、实际费用和供应商调用数，见第 89 至 92 轮 |
| INF-02、INF-07、COST-08 | [候选参数提取](../../litellm/daswork_enterprise/inference.py#L1045)、[Hook 参数更新](../../litellm/daswork_enterprise/inference.py#L1214)、[原生缓存键计算](../../litellm/litellm/caching/caching.py#L385) | 入口、缺省模型及受信 Hook 分支保留正文中可转发字段顺序，Redis 跨进程的键、命中与费用见第 126、127 轮 |
| INF-02、INF-07、COST-08 | [候选日志取键](../../litellm/daswork_enterprise/inference.py#L822)、[当前尝试日志](../../litellm/daswork_enterprise/inference.py#L1896)、[原生费用键入口](../../litellm/litellm/proxy/spend_tracking/spend_tracking_utils.py#L598)、[候选费用 SQL](../../litellm/daswork_enterprise/ledger.py#L167) | 第 127 轮已核对三套配置的费用缓存字段和实际 Redis 键，以及跨进程热请求。继续核对失败流及断连的日志字段、供应商 429 的公开费用头和存量缓存跨版本回切 |
| INF-06、INF-07 | [HTTP 失败转换](../../litellm/litellm/proxy/common_request_processing.py#L783)、[SSE 失败](../../litellm/litellm/proxy/common_request_processing.py#L1242)、[发送响应头](../../litellm/litellm/proxy/common_request_processing.py#L2204)、[冷却及异常](../../litellm/litellm/proxy/common_request_processing.py#L4363) | 供应商 HTTP、网络与网关冷却为不同分支。第 128 轮基线已对照九种供应商 HTTP 失败、HTTP 200 JSON 失败终态和已开流后的有文本及无文本失败。继续核对允许返回的头、诊断字段和失败费用 |
| ROUTE-02、ROUTE-03、INF-04、INF-06、INF-07、COST-08 | [候选 HTTP 错误头](../../litellm/daswork_enterprise/inference.py#L1611)、[Key 消费快照](../../litellm/daswork_enterprise/ledger.py#L88)、[流错误分类](../../litellm/daswork_enterprise/inference.py#L849)、[流失败日志取键](../../litellm/daswork_enterprise/inference.py#L1983)、[备用部署计划](../../litellm/daswork_enterprise/inference.py#L2070) | 第 128 轮补齐已测的安全供应商 HTTP 错误头和 8 次单部署 SSE 失败账务字段。双部署继续核对流内限流回退、超时账务和主备均失败的异常优先级。保留错误消息、开流前初始响应头和每日费用回读的独立验证。 |
| ROUTE-02、INF-06、INF-07、COST-08 | [候选 HTTP 分类](../../litellm/daswork_enterprise/inference.py#L1928)、[回退路由](../../litellm/daswork_enterprise/inference.py#L2108)、[独立失败账务归属](../../litellm/daswork_enterprise/inference.py#L1744)、[原生通用回退](../../litellm/litellm/router_python_core.py#L9101) | 第 129 轮分别验证纯跨模型回退、同模型顺序、两者叠加、同一部署重试后回退。匹配所选公开异常、最后尝试的公开部署头、首次实际发送的失败费用行。网络读超时、已开流限流和完整错误文案仍继续配对。 |
| REP-01、REP-07、REP-08 | [组织报表授权和范围](../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L627)、[组织聚合](../../litellm/litellm/proxy/management_endpoints/daily_activity_routes.py#L262)、[CSV 路由](../../litellm/litellm/proxy/management_endpoints/daily_activity_routes.py#L480) | 角色和组织范围、输入过滤、默认值、数据源与 CSV 行流、错误状态、数据权限变化 |
| REP-02、REP-03、REP-08 | [Tag 日报路由](../../litellm/litellm/proxy/management_endpoints/tag_management_endpoints.py#L735)、[API Key 范围](../../litellm/litellm/proxy/management_endpoints/tag_management_endpoints.py#L197)、[页查询和回包](../../litellm/litellm/proxy/management_endpoints/common_daily_activity.py#L943)、[仓储页](../../litellm/litellm/repositories/daily_activity_repository.py#L326) | 空范围直接返回、权限与 Key 筛选、默认页长和非法页、日期模型条件、按日期和日表 ID 排序、页内计数与金额 |

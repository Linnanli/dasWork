# MIG-09 实际每日 writer、私有统计入口与金额兼容问题

历史范围说明：本文保留原八轮失败及当时停点，不改写原结果。金额方案后已获确认，后续[金额兼容增量](litellm-mig09-amount-compatibility-development-20261102.md)另轮完成选定实际 writer/API/Java/页面同次验证；当前总体状态以实施计划为准。

日期：2026-11-02。接续[整体服务日历跨月前批](litellm-mig09-calendar-development-20261102.md)。本批当时结论：测试增量和私有统计入口补接已交付；本机每日统计/日志/页面联验未通过，正式验收未执行。第八轮已证实原生 API 的正常浮点金额被 Java 统计小数位限制拒绝；按用户要求停止相关金额行为修复，等待确认。原生日表通过不代表 Java 或页面通过。

## 开发交付及必要性

增加显式 `MANAGEMENT_NATIVE_CALENDAR_SCENARIO=DAILY_WRITER`，要求 SESSION/BUDGET_CYCLE/CALENDAR，其他专项模式关闭，默认仍为 BUDGET_CYCLE。复用独占服务、固定原生源码、实际 Desktop/Main/app-server 请求、writer 与 registered reset。新增夹具只读核对 Organization/Tag/User 日表、原生日志及 Key；第六轮起观察原生 API，第七轮能分别保留 HTTP 错误；第八轮在受控时钟切换后新建只读 Web 登录并发送既有 enterprise-web clientid，不续期或修改原会话/Key。进入后续页面时也沿正常表单登录。只保留白名单数值和实体匹配布尔值，不保存 Key/per-key 明细。

修正测试观察点：通过既有入口展开原调额进度并核对原编号；场景超时移到文件级覆盖夹具初始化；reset 失败保留阶段和安全时钟值；相同时间边界保护内最多等待 5 秒真实时间，实际进程时钟就绪后只调用一次原 reset。1200ms 短等待不是就绪保证；本批成功阶段未覆盖慢传播或 5 秒超时分支。沿用现有诊断隔离 pin 测试文档，没有诊断请求或正式隔离保证。

实际正常链经过 `ProcessIngress`，旧分组/CSV 测试的原生 CLI 不经过它。现有白名单漏掉 Java 已使用的 3 个读取路径，真实链会在原生处理器前返回 404。本批在同一个 `PRIVATE_READS` 集合集中归属日志及新增路径，并复用已有 master 认证、原生鉴权和进程读操作生命周期：

- `GET /organization/daily/activity/aggregated`
- `GET /tag/daily/activity`
- `GET /organization/daily/activity/export`

只允许精确路径，不增加通配代理；无凭据/错误/重复认证头仍 401，别名/错误方法仍 404，原生 403 和查询字节原样透传。没有新业务 API、表、后台任务、持久状态或模型客户端；修正既有入口即可，不另建通道。原生查询和 Java 受权筛选仍各负其责。

生产改动仅 [process.py](../../management/litellm-runtime/native-policy-v1/daswork_native_policy/process.py:34)，另改 7 个测试源码。未改 Java 金额读取、预算金额写入、原生 writer/reset、Key 期限或已应用 SQL，未修改 app-server。新镜像 `daswork/litellm-native-policy:mig09-private-statistics-20261102` / `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53` 独立保留，原镜像/tag 不变。新镜像基于原 `73caba…` 镜像，只复制当前 policy，不替换任何既有服务。

## 本机验证分轮

旧镜像新增入口回归 1 项按预期失败（期望 401、实际 404），原失败保留；新镜像完整 Process 测试 35 项通过。它们的下游 handler 是夹具；实际统计转发由第八轮验证，不能据此声称 CSV 全链已验收。

无网络、无 DB 的原生路由探针确认固定镜像注册了上述路由；proxy_server、daily routes/scopes/common 四文件摘要与 checkout 相符。探针只查路由，不证明请求鉴权或消费 writer。

| 浏览器轮次 | 标签 / 秒数 | 同轮观察和失败位置 |
| --- | --- | --- |
| 1 | `2da41102` / 253.02 | 周期 4 检查点及调额 API SUCCEEDED 通过；原进度面板未展开，未找到成功文本，未进入每日专项；重挂载仅源码推测 |
| 2 | `3da41102` / 208.1 | enterprise 初始化受 90 秒默认超时中断，未进入用例；清理终止 SQL，不证明独立 DB 故障 |
| 3 | `4da41102` / 217.66 | 实际首请求和 BEFORE 通过；AFTER RuntimeError 当轮缺阶段/时钟记录，根因仍未定位 |
| 4 | `5da41102` / 215.11 | AFTER 的 WALL_CLOCK_PHASE 仍在边界前约 1600 秒，保护在调用原重置前拒绝；不能用它替代第三轮原因 |
| 5 | `6da41102` / 284.48 | 周期 5 检查点、原调额 ACK/回读 MATCHED、3 个实际请求及三类日表通过；Java 概览 UNKNOWN，未保留直接原生 API 响应 |
| 6 | `7da41102` / 273.41 | 周期和三类日表通过；新增直接观察 HTTP 404，组合结果未返回，未分别保留出错端点；未到 Java 概览 |
| 7 | `8da41102` / 384.94 | 新私有入口下两个原生 API 均 200，组织金额 scale21、Tag scale7；Java 概览 HTTP401，无概览响应体，未证实该轮 Java 金额拒绝；原 Web token 原因未完全定位 |
| 8 | `cda41102` / 447.05 | 跨月后沿公开接口新登录并使用标准 clientid；两个原生 API 均 200，Java 企业概览 UNKNOWN、部门 OBSERVED；组织金额 scale21 被企业校验拒绝；日志/页面未执行 |

八轮均已结束且全部失败；外层 runner 正常结束不代表浏览器通过，以 metadata 的 exitCode 和 JUnit 为准。不把旧 CLI、Process 下游夹具、路由探针及分轮观察拼成同次验收。

各轮测试 lint、测试 TypeScript 通过；已记录的 Python 内存编译和入口单元检查通过；只补测试与原生入口，未重跑未受影响的 Desktop/Java/前端应用全基线。复用 564 构建文件；JAR 内 37 个 Native Usage class 与本地 target class 字节相等，但这不单独证明源码构建来源。

## 发现的金额行为错误与停点

第八轮直接原生 Organization/Tag API 均 HTTP 200，实体集合只含受信对象，同范围 3 次请求、输入 30 / 输出 15 / 总 token 45。组织原始消费 `6.0599999999999996e-05` 的十进制 scale 为 21，日行也超过 18 位。三类实际日表金额与原生日志相符（测试容差比较，不重新计价）。同轮部门原生值为 `6.06e-05`（scale 7），Java 部门读取 OBSERVED；不能说两个 API 都带 21 位尾差。

企业 [decimal](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageApiAdapter.java:145) 与部门 [number](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeDepartmentUsageApiAdapter.java:64) 均设置 `abs(scale) > 18` 拒绝条件。企业 counters 必经该检查，故正常浮点表示尾差使整份统计降为 UNKNOWN。部门代码存在相同小数位限制，但本轮实际输入未越界且 Java 部门读取 OBSERVED；本轮运行时失败只归企业统计。

现行[管理前端合同第 5 节](litellm-management-frontend-design.md#5-基础统计和图表)要求原始数值与币种依据分开，不在 Java 从 token 重算。未找到统计读取最多 18 位小数的现行业务约定；预算输入/写入精度另属其边界。

按用户“发现业务逻辑错误先说明证据并停止相关部分”要求，金额生产修正未实现，等待确认。建议仅修正两个统计适配器的只读金额解析，保留正常非负原生浮点数的十进制值，不舍入、不重算、不换币；维持有界数字/响应及整数、实体、分页、权限检查，预算表单和写入精度不变。确认后补真实金额回归和异常/上界检查、构建 Java，再完成同次实际链路。

## 日期事实与三阶段结论

第五至八轮各自实际 3 个 Desktop/app-server 请求；第三个开始于上海 `2026-12-01`、UTC 仍为 `2026-11-30`，三类日表均落在原生 `2026-11-30`。该固定 UTC 服务的 writer 使用开始日期，不能直接作为上海日聚合。只证明本镜像、配置及选定成功路径，不泛化为所有部署。

Java 独立日志、部署上海日期明细、图表和页面对照均未完成；不声称页面已核对 2/1，不把原生日标签改为上海日期。币种/日界保持原有未核验边界。第八轮 API 结果不补入第五、六轮。

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 测试增量及私有入口补接已交付；统计金额行为修正待确认 |
| 本机验收 | 入口 35 项通过，实际每日整段未通过，八轮失败保留 |
| 正式验收 | 未执行；MIG-09、完整新链和项目验收未完成 |

模拟企业许可、合成上游/价格、0 付费调用及持续日历偏移不是正式条件。测试未插入日表/日志或写消费计数；原 writer 负责更新。只暂停 reset 任务并手动调用实际 registered 函数，未证明自动调度、租约、自然月/真实 24 小时、原生共享 Redis/多实例。服务六容器时钟及测试 Main Date.now 受控，host/Renderer/Rust app-server 未注入。原 Key 身份/指纹、归属和各自期限保持，时长仍为 86400 秒。

用户仍不能稳定查看这类实际消费的完整原生企业统计；可靠人员历史、上海日聚合、真实 CNY、完整 writer 分支和多实例继续开放。下一步在确认后先修正读取兼容并完成本批实际联验；不恢复 A09 或新建统计账本。

原始命令、失败、proof、源码和保留核对见[结果 JSON](../../management/testing/results/litellm-mig09-day-boundary-20261102.json)、[证据目录](../../management/testing/results/litellm-mig09-day-boundary-20261102-evidence/)。最终 60 源码/564 构建、八轮各自源码、原工作区 8476 文件、暂存/index、前六批 672 原件、SQL、app-server 子模块及原 28 容器（8 运行）保留，以结果中的实际收口检查为准。新镜像作为构建产物保留，标签容器/网络/卷清空不表示删除该镜像。

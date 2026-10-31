# 原生权限缓存与等待中撤权源码核对

> 2026-10-30 接入范围注记：本文原生缓存分析及旧实现观察保留原版本/环境；新目标为原生更新优先、能力不足替换、失败管理员重试，不以旧持续观察或后台编排作为新验收前置。 当前任务与三阶段验收以[现行计划](litellm-a04-implementation-plan.md)为准；原文和证据保留。

日期：2026-10-25。范围：PF02/PF03 的固定源码依据，**不作为运行验收或原生生效回执**。本核对形成于后端资格重算回归运行期间，未修改其冻结源码、原生参考代码或运行环境；后续 Java 组件结果单独记录如下。

## 固定来源

`reference-projects/litellm` 的 HEAD 为 `246c0e126b6ef09654af058a9f0cb966ad78c18d`。核对时文件 SHA-256 如下；实现前及实际镜像中仍须重核，不能只根据版本号启用能力。

| 文件 | SHA-256 |
| --- | --- |
| [Team 管理](../../reference-projects/litellm/litellm/proxy/management_endpoints/team_endpoints.py) | `3c19872ef9458764893956cc2a56dd193f2f70f2cb19a3aee922c9bd3533b8be` |
| [原生认证](../../reference-projects/litellm/litellm/proxy/auth/user_api_key_auth.py) | `8732740945bb66c5714a7e577f7d8f07a549045a2d45aeb2897bd44323763fd1` |
| [认证检查](../../reference-projects/litellm/litellm/proxy/auth/auth_checks.py) | `3f9642afda18c5f141a8c1fa2fdf87ccca34daaf4ffebaa7d209731a820ef2ff` |
| [认证对象缓存](../../reference-projects/litellm/litellm/proxy/common_utils/user_api_key_cache.py) | `b40dc6b5fa8f4b9bf943f1d71e741ea39dd0746914ef84e6ace91ef24cc2e43b` |
| [两级缓存](../../reference-projects/litellm/litellm/caching/dual_cache.py) | `e309b4ecb25eced502a205bbb8c499f2015a1e82191e115d7319bf2fdc990188` |

## 查得的事实

1. `team_endpoints.py:2663–2681` 先等待数据库更新，再同步访问组、处理对象权限缓存并调用 `refresh_cached_team`。`refresh_cached_team:470` 继续调用原生 `cache_team_object`；原写入完整成功回执与当前缓存/全部服务生效不是同一个事实。
2. `auth_checks.py:3053` 更新 `team_id:{id}`，并处理当前 usage cache 和别名缓存；`user_api_key_cache.py:217` 将写入交给当前进程内存与可选 Redis。此 Team 刷新路径没有逐接流量 worker 的确认合同；`dual_cache.py:505` 的直接写入还会记录而吞掉缓存后端异常。不能仅凭管理接口成功、Redis 写入或读取数据库授予完整生效资格。
3. `get_team_object:3535` 优先读取缓存，缺失后才查数据库。`common_checks:1144` 检查 blocked，随后调用 `can_team_access_model`；后者还可能使用 access group 扩展允许范围。同步来源除 models/blocked 外，必须核清现有主体及 Key 是否带额外授权，不能将字段相同直接等同于最终拒绝行为。
4. [Responses 入口](../../reference-projects/litellm/litellm/proxy/response_api_endpoints/endpoints.py)先经 FastAPI 原生认证依赖；[请求处理器](../../reference-projects/litellm/litellm/proxy/common_request_processing.py)在 `2325` 调用请求前 hook。自有 [hook](../../management/litellm-runtime/native-policy-v1/daswork_native_policy/hooks.py)在该阶段等待 Main，deployment hook 随后调用原请求准入。因此初次原生认证成功不能单独证明等待后仍有效，也不应未经预算副作用核对就再次执行整个原生认证/预占流程。
5. V032 的 [原 Key 撤权](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelPermissionRevocations.java)与期望权限同事务提交；[撤权服务](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/GatewayCredentialRevocationService.java)使原凭据 REVOKED、原交付 INVALIDATED，并交给既有原清理。当前 [业务来源](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBusinessRequestAuthority.java)区分当前活动 Key 和仅供已采用旧 Key 收尾的例外。目标最终原子准入须保留精确原 Key 当前状态及并发保护；这不要求回 Java 重算组织树，也不要求保留独立发送许可 RPC。

当前 Java [原生适配器](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java)已有额外授权拒绝：Team 读回核对企业归属，拒绝 model_id、access_group_ids 和两处别名；Key 读回核对单路由/端点、主体及精确 metadata，并拒绝访问组、别名、config、permissions、router_settings 和自动轮换。无需重复增加这些静态字段检查；后续应验证它们与生产同步、原生缓存和实际拒绝处于同次链路。该源码核对不证明全部原生对象、成员限制或接流量进程均已通过。

## 对后续实现的约束

先将当前生产同步消费者、原 Key 撤权及实际原生认证拒绝放到同次用例中，覆盖预热缓存、未失权 Key、空集、额外原生授权、失败和重启。已有[单 worker 原生行为报告](../../management/testing/results/litellm-native-model-access-projection-20261025.json)只覆盖其独立服务与明确模拟许可；[原进程回执报告](../../management/testing/results/litellm-native-permission-original-response-20261025.json)只补原写入结果，不能拼接成上述整链已通过。

等待 Main 的实际原生用例需在原请求已经认证、但尚未最终准入时，通过真实变化计算事务撤销它的原 Key，再尝试原确认/最终准入；要求无上游发送、无新执行权，且不能以权限恢复复活该请求或旧 Key。并发提交和候选已采用旧请求的受限收尾分别验证。保留当前原凭据状态检查，先验证其职责，再根据实际缺口补必要接线，不预先增加新的许可阶段。

Java 组件已补四项 HELD/CONFIRMED × 授权撤销/资格失效用例，连接生产授权预览/保存、后台计算及原 Key 撤权；恢复允许集合后原 Key 仍被拒绝且没有 SEND_CLAIMED。该来源拒绝没有调用 Java 的 `DesktopModelCatalogService`，不据此推断 SQL helper 没有扫描。16 项定向单元/集成全部通过，722 份生产 class 未变，见[报告](../../management/testing/results/litellm-native-permission-pending-hold-20261025.json)。实际原生 HTTP/Main、缓存及完整接流量范围未在这轮运行，不能把该结果拼为真实等待中撤权已验收。

后续同次连接实际固定原生认证、ASGI 路由/策略等待及真实 Java mTLS/PG，四项 HELD/CONFIRMED × 授权/资格变化均通过。测试暂停真实 Java 回执，完成生产变化计算、原 Key 业务撤权及权限恢复后再释放请求；原请求和同 Key 的后续请求均无上游发送。含六项旧实际链及四项 Java 组件回归的一轮共 21 项通过，原始结果和边界见[报告](../../management/testing/results/litellm-native-permission-authenticated-wait-20261025.json)。原生 Key 删除未执行、Main 为测试进程签名，外部原生 TCP/TLS、完整同步消费者与服务范围/缓存仍未验证；不补造原生生效回执，也没有移除旧发送领取。

生效记录必须绑定当前期望批次、原通道与实际接流量进程，使用现有入口/PID 来源确认范围并重核时间有效性；写入 ACK、局部缓存观察和原 Key 清理分别记录。当前明确支持的直连单 worker 拓扑须由真实部署证据证明；多 worker/副本不能用单 worker 结果替代，也不能在来源失效或进程替换后复用旧确认。签发/采用门禁继续等待这些有效来源，管理员界面的 `UNVERIFIED` 不改为成功。

后续生产 Team 同步消费者与实际外部 HTTPS/单 worker 原生认证缓存已有同次证据：真实授权保存/计算导致 3 次原生 Team 写入，12 次请求验证上级收窄、子部门空集及未受影响部门；9 次认证后明确中止、3 次原生认证拒绝，缓存条目已观察且未等待 TTL。54 个不同用例跨四轮最终通过，原始三次失败、实际零金额/零 token 的 12 条 failure 日志及资源身份见[报告](../../management/testing/results/litellm-native-permission-sync-cache-20261025.json)。测试模拟许可，正向业务准入由拒绝夹具替代；原 Key 业务清理、Main、重启、额外授权及完整服务范围尚未接通。该新增证据不把先前分离测试拼成全链完成，也不改变 UNVERIFIED。

V036 及私有 `:read` 已区分管理观察的 reader 与永久 sender；同容器/同 HTTPS 地址重启后旧 UUID 拒绝，新批次 reader 更新，旧 ACK 不变。17 次认证请求中 7 次拒绝、10 次认证后明确中止，4 次原 `/team/update`；独立调用计数及数据库字段审计另保留 6 次仅 updated_at 变化，避免把后台更新误算成权限重发。132 个不同 Java 用例跨四轮最终通过，139 项策略回归通过，三次原失败见[报告](../../management/testing/results/litellm-native-permission-process-read-20261025.json)。许可为隔离夹具，管理读回不读取认证缓存，也不将历史 reader 当成当前在线证明；受信完整范围、额外授权、Main、原 Key 清理和签发/采用门禁仍开放。

后续生产 `:auth-object` 使用实际认证的原生缓存优先 `get_team_object`，核对四份固定原生认证/缓存源码摘要；Java 以单独类型核对期望限制、全部声明进程及读取后的身份，可沿现有直连单 worker 入口核对实际来源。真实 HTTPS 故意只改数据库时，观察仍返回旧缓存；生产 Team 同步后才观察到收窄/blocked，重启后拒绝旧 UUID。180 项 Java 与 144 项策略检查各一次通过，见[报告](../../management/testing/results/litellm-native-permission-auth-object-20261025.json)。两次数据库变化为测试夹具，另有四次原处理器写入；五次认证对象观察没有重新执行完整认证/预算。逐通道/入口签名来源仍是分开的明确夹具，当前批次生效持久化、实际部署范围和签发/采用门禁尚未完成，不改变 UNVERIFIED。

本核对没有删除逐请求 D01、修改计次/确认/发送协议、清除历史 UNKNOWN、创建 Provider 请求或增加费用。下一步仍以[执行计划](litellm-a04-implementation-plan.md) PF01/PF02 及 PF03/PF04 的完整出口为准。

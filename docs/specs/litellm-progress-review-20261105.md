# LiteLLM 接入进度核对（2026-11-05）

当前结论：统一原生执行已完成开发和本机验收，12 个要求场景全部通过；LiteLLM 全包仍有业务尾项、部署及正式验证未完成。12/12 只表示本次统一执行验收范围完成，不表示整个迁移完成。全包没有逐项闭合及统一权重，暂不提供推算百分比。

## 已交付与本机验收

- 终端归属错配、异步创建/关闭竞态、账户按钮遮挡均已修复并验证，见[宿主工具记录](litellm-mig12-host-tools-development-20261103.md)。引用会话中的旧提案不再是待确认事项。
- [统一原生执行](native-execution-unification-plan-20261104.md)已实施：聊天、Goal、Git 共用 `NativeCodexRunDriver`，Main 继续负责企业账号、授权模型、原共享 Key、永久归属及私有连接。
- 12/12 个实际场景完整通过：双对话 Stop、Goal/steer、Git 正向/故障/取消竞态、冷历史、命令审批、宿主终端、MCP、压缩、长执行/排队及安全撤销。各场景分别完整通过，不能合称一次全链运行。最终 Stop 第 4 轮同次覆盖仅目标中断、后台完成、两线程续聊、刷新/Main 冷重启及原 Key/期限保持。
- 最终默认 `npm --prefix desktop-app test` 退出 0：3697 通过、3 项原有跳过；同一入口后续合约 47/10/35 项通过。构建、类型、lint 通过；lint 保留 564 项既有警告。统一执行前后的用例数量不同，不能用数量下降推断功能退化或全包完成比例。
- 生产 profile 的网关身份配置已补齐，原正常聊天/注销实际通过结论保持。

本次已核对 [12 组验收状态](../../management/testing/results/native-execution-unification-20261104-evidence/acceptance-status.json)、各成功轮次的实际进程退出及结论，并比对默认测试、类型、lint、构建四份原始日志摘要；见[本次核对证据](../../management/testing/results/litellm-progress-review-20261105-evidence/verified-evidence.json)。未重复执行已通过测试。

## 剩余工作

| 工作 | 当前边界与下一步 |
| --- | --- |
| 凭据删除 | 当前 managed 凭据 DELETE 受控白名单缺口仍待原确认；修复后补当前凭据删除竞态、未知回执及后续保存整组。独立模型删除的已有通过保持。[来源](litellm-mig08-deletion-concurrency-development-20261104.md) |
| 网页搜索、多代理与 Apps 专项管理 | 用户已授权先恢复开关，原生启动参数及实际配置读取已接通，外部能力未验；LiteLLM 专项接入由 [#5](https://github.com/Linnanli/dasWork/issues/5)、[#6](https://github.com/Linnanli/dasWork/issues/6)、[#7](https://github.com/Linnanli/dasWork/issues/7) 后续推进。网页搜索是否恢复不再待确认，保留[原失败范围](../../management/testing/results/litellm-continuation-20261103-evidence/web-search-boundary-20261104.md)；本批状态见[开发记录](native-capability-switches-development-20261105.md)。 |
| 预算拒绝与多实例 | [本批当前驱动诊断](litellm-continuation-development-20261105.md)已实际复现 422 后 `failed/systemError`、关闭凭证缺失；该探针使用 Node 执行原助手，不是 Electron 整组。实际双 Native 第 1 轮停在后端就绪；第 2 轮双进程/共享 Redis、原 thread/Key 双侧预热及首节点 422 零上游已验，下一请求被 `RESERVATION / OPERATION_UNCONFIRMED` 阻断，第二节点拒绝和双方恢复未验，整组失败。用户已明确“暂不修复，仅保留证据”，关闭修复及依赖它的第二节点拒绝/双方恢复暂停。原 12 组不含该范围，Redis 故障/并发仍开放 |
| 统计与完整来源 | [本批 writer 第二轮](litellm-writer-branches-development-20261105.md)同次通过六类日表的选定载荷聚合、迟到和 PostgreSQL 锁失败后 Redis Tag 恢复；首轮探针漏传组织参数的失败保留。输入为合成回调，无模型/日志插入或管理整链；实测保留 UTC 开始日期，不能当作上海自然日。[本批固定原生接口核对](litellm-person-source-and-build-development-20261105.md)另确认 User 日表/人员分页缺发生时组织、部门维度；不新增全局读取白名单。完整人员聚合、全部历史受权来源、完整 writer 和组织上海日界仍未闭合，不新增采集链填补来源不足。[计划](litellm-a04-implementation-plan.md) |
| 生产构建与协调退出 | [最新来源/构建记录](litellm-person-source-and-build-development-20261105.md)：当前分发原输入第 2 轮停在层短读/超时；核验本机缓存版本后的第 3 轮到达 Maven/npm 依赖下载后失败，仍无镜像。后续仅前端 Dockerfile 增加原生 pnpm 缓存，第 4 轮仍下载超时；定向补查第 3 次通过中断后离线复用，原两次失败保留，同源码第 5 轮实际复用 792 个包后仍超时，第 6 轮复用 1323 个包后仍 Socket timeout，完整镜像/产物/启动未验。原 28 个容器保持；12 个候选旧服务停止/PID 0 不证明清单完整或旧 Key/UNKNOWN/CSV 排空，保留旧读取/清理。镜像产物/启动、真实存量及共享切换仍开放；旧失败保持原日期和范围。 |
| 历史异常追踪 | 原首聊天 HTTP 400 已定位到无 Key 请求机制，原现场具体助手触发仍缺证；另轮出现的会话核验不可用及慢助手不能合并成同一原因。后续通过不能追认旧失败的唯一根因。[来源](litellm-native-auth-correlation-development-20261104.md) |
| 正式验收 | 真实企业许可、实际国内供应商 CNY/适用费项、正式拓扑预算/缓存/故障和适用桌面发布门禁未完成。当前联验使用模拟许可、本地合成上游，零真实供应商费用；不授权付费调用或共享切换。 |

预算关闭修复按用户“暂不修复，仅保留证据”的决定暂停，依赖该修复的恢复场景不继续；其余独立项继续。统计在[前批只读核对](litellm-continuation-development-20261105.md)后，新增上述独立 writer 实测；旧现场追查仍缺原助手触发证据。生产构建已核验可用基础缓存，前端原生缓存修正及选定中断后复用已验；完整依赖下载仍失败，缓存保留，下载条件改善后继续镜像产物及启动，不重做 MIG-01，也不重跑未受影响的已通过组。

## 本次变更边界

首次进度核对仅校正文档；随后分批补独立诊断、原生产构建、只读来源/退出核对及选定 writer 分支实测，未修改生产业务代码、状态机、TLS 或共享部署；后续仅前端 Dockerfile 增加原生 pnpm 缓存，单独验证。原失败、日期及证据保留；不把旧“Stop 待确认”或旧“完整默认测试未过”继续作为现状。本批暂存区中途发生新增及四份已有暂存版本变化，来源未确定；未执行暂存/提交或回写旧索引，前后索引及原暂存内容另存上述最新记录，不能声称全程索引不变。开发交付、本机验收与正式验收分别按上文范围解释。

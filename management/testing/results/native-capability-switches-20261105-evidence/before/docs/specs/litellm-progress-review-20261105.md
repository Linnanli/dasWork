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
| 企业网页搜索 | 当前企业配置禁用，恢复会改变受管请求能力，仍待原范围确认；不把该用例失败归为终端问题。[来源](../../management/testing/results/litellm-continuation-20261103-evidence/web-search-boundary-20261104.md) |
| 预算拒绝与多实例 | 旧双 Native/共享 Redis 整组未通过，当前 12 组不包含 `MULTI_NATIVE`。先在统一执行实现上复核预算失败后的关闭与恢复，再补第二节点拒绝、双方恢复及 Redis 故障/并发；不能照旧代码直接认定 failed/systemError 缺陷仍存在，也不以新 Stop 通过替代预算组。[前批边界](litellm-native-initialize-development-20261104.md) |
| 统计与完整来源 | 完整人员聚合、全部历史的受权来源、完整 writer 分支及组织上海日界仍未闭合；已有日志、统计、CSV 和实际 writer 正向证据保持，不新增采集链填补来源不足。[计划](litellm-a04-implementation-plan.md) |
| 生产构建与协调退出 | 原生产前后端 Dockerfile 两轮未构建通过，失败停在外部下载；后续仅已定向取得 Dockerfile frontend，不能记为生产镜像成功。仍需原输入完整构建、镜像产物/启动验证、实际 host/PID/入口、共享部署切换，以及旧 Key、UNKNOWN、CSV 文件和必要清理责任的实际存量核对。未证明存量排空前保留旧读取/清理。[构建](litellm-mig11-production-build-development-20261104.md)、[退出方案](litellm-legacy-exit-plan-20261030.md) |
| 历史异常追踪 | 原首聊天 HTTP 400 已定位到无 Key 请求机制，原现场具体助手触发仍缺证；另轮出现的会话核验不可用及慢助手不能合并成同一原因。后续通过不能追认旧失败的唯一根因。[来源](litellm-native-auth-correlation-development-20261104.md) |
| 正式验收 | 真实企业许可、实际国内供应商 CNY/适用费项、正式拓扑预算/缓存/故障和适用桌面发布门禁未完成。当前联验使用模拟许可、本地合成上游，零真实供应商费用；不授权付费调用或共享切换。 |

下一步优先复核统一执行后的预算恢复路径；相关部分如再次发现业务错误，按用户要求说明证据并等待确认，其余独立项继续。生产构建则基于新下载条件补受影响验证，不重做 MIG-01，也不重跑未受影响的已通过组。

## 本次变更边界

本次仅核对进度并校正现行文档，未修改生产代码、业务规则、测试条件或部署。原失败、日期及证据保留；不把旧“Stop 待确认”或旧“完整默认测试未过”继续作为现状。开发交付、本机验收与正式验收分别按上文范围解释。

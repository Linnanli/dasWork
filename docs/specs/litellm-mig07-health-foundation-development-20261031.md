# MIG-07 原生基础检查适配开发记录

日期：2026-10-31。当前任务状态统一见[实施计划](litellm-a04-implementation-plan.md#3-ls-当前任务总表)。本批完成原生基础检查适配，MIG-07 管理闭环尚未完成。

## 开发交付

新增 [NativeModelHealthApiAdapter](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeModelHealthApiAdapter.java)，复用既有管理 HTTPS 传输、证书信任及指纹校验、当前模型配置观察。按服务端部署 UUID 调用一次 `GET /health?model_id=...`，不自动重试，不接受页面传入原生地址或 ID。检查前后核对同一配置命令，变更后不能使用旧结果。

原生响应必须具有已核实实时分支标记，且只包含目标部署、计数与列表一致。HTTP 200、空列表、其他部署健康、混合结果、未知模式或缓存均不能通过。原生不健康映射为 `FAILED/NATIVE_MODEL_ENDPOINT_UNHEALTHY`，不能确认则返回 `NATIVE_MODEL_HEALTH_UNVERIFIED`，不向调用者转发上游原文或秘密。结果范围固定为 `MANAGEMENT_CHANNEL_ENDPOINT_CHECK`，不证明员工授权、预算、人民币费用或模型已启用。

固定版 `/health` 在 `background_health_checks=true` 时读取缓存，没有强制实时参数。自有 [ASGI 入口](../../management/litellm-runtime/native-policy-v1/daswork_native_policy/process.py)只允许管理密钥认证、唯一规范部署 ID 和已审查源码的实时分支；后台缓存开启或源码摘要不符时返回 409，不能借旧健康缓存通过。原生认证、许可和结果仍由 LiteLLM 执行，停止接单后拒绝新探测。

实际联验暴露原生健康探测也进入发送前 `SessionPolicy`，首次检查被员工会话门禁拒绝。修复复用请求私有 ContextVar，仅在上述受控 `/health` 处理期间承认原生内部健康账号对象；普通模型请求、外部复制的 metadata、错误身份、后台调用或请求结束后继承的上下文均不能使用此范围。该短暂上下文是必要接线，没有新增持久状态、诊断 Key、业务表、后台任务或逐请求许可，也未修改 LiteLLM 参考源码或 Codex app-server。

本批另核对会话设计与实现：正常 Desktop 默认 86400 秒，Java 与原生 Key 分别计时，不续期，不增加绝对到期补丁。业务审查中的“仍为八小时”旧状态已改为当前开发状态，授权更新明确保持 Key 自己的原生期限。旧退出清单列名标明原核对日期，不覆盖历史证据。

## 本机验证

| 检查 | 结果及范围 |
| --- | --- |
| 后端定向测试 | 74 项通过，包含 7 项新适配器 TLS 用例及模型、价格、进程、会话合同和登录交付回归。后续原生联验重新运行同一 7 项，不重复计数 |
| 固定镜像策略测试 | 最终 196 项通过；覆盖私有目标、认证、缓存、原生拒绝保留、停流，以及内部健康身份和上下文失效。旧合同回归按其原范围解释 |
| 实际原生集成 | `NativeManagedHealthIT` 1 项通过，使用真实 PostgreSQL 17、固定原生镜像和本机 HTTPS 合成上游，先后启动实时与后台缓存两个进程 |
| 同部署更新 | 健康、更新为上游认证失败、恢复健康，三次原生探测结果为 PASSED/FAILED/PASSED；旧配置命令拒绝，另一部署零调用，无自动重试 |
| 缓存反例 | 后台检查模式返回 409，Java 不确认通过，本次手动检查没有额外上游调用 |
| 原生边界 | 镜像 ID、安装清单和全部项目策略源码摘要逐项核对；无有效许可的 Organization 创建仍返回 403，没有许可模拟 |

开发镜像为 `daswork/litellm-native-policy:mig07-live-health-scope-20261031`，ID `sha256:fb859e9cbdcc32821c525831e3eeddf266ec036bb333d1a2f0db0f66b269ebf7`。core/enterprise 仍为固定 1.106.0/0.1.76，未切换部署 profile。三次探测使用合成响应，不调用收费供应商，不构成人民币费用证据。

首次 Java 测试夹具编译失败和旧测试对 `/health` 的 404 预期已修复；原生前两次联验揭示并定位内部健康调用被会话 Hook 拒绝，修复后第三次通过。各次日志均保留，未将失败改记通过。结构化范围、摘要及归档路径见[结果记录](../../management/testing/results/litellm-mig07-health-foundation-20261031.json)。

## 三阶段结论与剩余工作

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 原生基础检查内部适配、管理入口范围和缓存拒绝已实现。没有新增管理页面或公开 Java 检查动作，现有启用流程仍依赖旧报告 |
| 本机验收 | 上述定向组件和实际原生合成联验通过；不是 MIG-07 管理闭环或完整新链通过 |
| 正式验收 | 未执行。实际供应商、有效企业许可、人民币费用、预算、实际部署拓扑及桌面同次整链仍待验 |

后续须接管理员检查命令及结果查询、配置或凭据变化后的检查失效、资格与费用解耦、启用/default 的并发提交、停用及所选恢复，并退出旧专用报告硬依赖。检查可能调用供应商，公开接线必须复用命令首次发送和未知结果处理，不能自动补发。原生范围适配不代替这些业务条件，也不改变 L07 原 Key 更新、A09 延期和既定验收要求。

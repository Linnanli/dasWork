# ADR：网关显式 V2 最终原子准入

> 2026-10-30 当前适用范围：本文涉及的请求登记、逐请求 Main 签名、任务计次/累计期限或周期候选链已被新目标替代，按退出方案迁移；原记录、未知不补发及必要收尾仍保留。 详见[统一 ADR](2026-10-30-litellm-confirmed-business-alignment.md)及[现行计划](../specs/litellm-a04-implementation-plan.md)。以下原状态/结果保留其日期和环境，不代表新目标完成。

**状态：** 已采纳，组件验证通过，协调切换及整链验收开放  
**日期：** 2026-10-26  
**决策依据：** 用户采纳取消独立模型请求发送许可、保留 Main 自动证明及一次最终原子业务准入的方案。

## 背景

Java 已提供版本化登记、证明、最终准入和轻量执行期限，Main 已支持 V2 实际请求证明与原结果观察。运行中的 Python 入口此前仍仅使用 V1 hold/claim，不能直接删除 claim 后视为完成新链。固定 Responses Router 在选择 deployment 后将 `kwargs.model` 改为 Provider 模型，实际业务路由则写入 `litellm_metadata`；按两个 model 字符串直接比较会拒绝正确请求。

桌面继续经 AI-free client 调用原 Codex app server；本次不改 app-server、原生预算或费用算法，不产生供应商调用。

## 决定

新增独立 `AtomicAdmission`，仅由受控网关环境变量 `DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE=NATIVE_REQUEST_ATOMIC_ADMISSION_V2` 选择。缺省保持完整 V1，显式空值或未知值拒绝启动；不根据响应、404 或客户端 metadata 自动降级。Java、Main 和网关须协调选择相同版本，当前共享 Compose 未切换。

V2 先提交原实际 HTTP 请求的指纹、网关 UUID、thread/turn、route 与正文摘要，仅观察原登记的 Main 证明。严格校验 owner 规范摘要、公钥、不可变关联、原十秒等待上限和单调版本；PROVED 不激活、不计次或采用 Key，观察到既有 execution 也不能作为本次发送机会。

实际 deployment 回调必须使用固定 Router 覆写的 `litellm_metadata.model_group`、`deployment_model_name` 及 deployment 信息核对原 route。普通 metadata 和 Provider 模型名不能代替该来源。只向原登记 POST 一次 `:admit`，没有 V2 `:claim`；严格新鲜 `maySend=true` 和匹配的 SEND_CLAIMED 执行结果才允许本次返回。并发回调、丢回执、错误及取消不能重做准入。

已准入请求使用 V2 原 ID 的只读执行期限维护原 ASGI 单调时钟。复用既有同序列只缩短、已接受新序列可在原 authority 上限内延长的规则；来源失效取消原生命周期，结束时取消并等待观察/期限任务退出。原 ID 的 `:cancel` / `:finish` 收尾不授予发送，丢准入回执的原提交保持 UNKNOWN，不能恢复发送或退次。

诊断 Key 继续由原生认证结果识别，保留原 V1 七次诊断 observe/confirmation/claim 合同；业务请求取消独立许可不改变诊断编号或执行 Key 私有 ISSUE/CLAIM。共享 owner 校验和时钟更新被提取复用，未将 V2 伪装成 V1 hold。

## 备选与取舍

| 方案 | 取舍 |
| --- | --- |
| 在 V1 claim 返回形状中隐式解释 V2 | 不采用；确认、激活及历史恢复语义不同，混用会把证明误作执行 |
| 删除 claim 并直接放行 Provider | 不采用；没有最终业务计次、采用及持久发送占用 |
| 显式 V2 类与路径，复用诊断和时钟 | 采用；协议与故障语义明确，需要承担配置协调及新整链验证 |

首阶段继续维持每个实际 HTTP 请求最多一次发送机会。提交与发送之间崩溃可能已计次但未确认交付；本决定不承诺跨 HTTP 恰好一次，也不自动启用原生 retry/fallback。

## 验证与后续

固定 core 1.106.0 / enterprise 0.1.76 派生镜像中禁网运行最终 172 项策略检查，全部通过，其中 V2 新增 28 项。真实安装 Router、物理 mTLS、JSON/SSE、route 变化与 Provider 401 参与；Java/Main、原生认证主体和上游内容仍有明确夹具。首轮 168 项中旧期限夹具一项在发送前过期，保留失败；只将发送后取消夹具改为已准入阶段的短执行期限，并另测等待中的原 owner 到期，生产期限未放宽。两轮十份生产模块相同。

逐轮输入、镜像/模块摘要、命令及边界见[报告](../../management/testing/results/litellm-native-hook-request-admission-20261026.json)和 [T01 4.5.15](../specs/litellm-a04-t01-contract-checklist-history-20261030.md#4515-网关-v2-最终准入与原生命周期)。

后续实际原生 HTTPS 与 Java mTLS/PG 的十二个 JSON/SSE 场景已执行首轮，连同九项控制器为 19 通过、2 失败、无跳过。两个成功场景均在新增测试误把传输完成当作业务结果已知、要求未决计数为零处失败；其余十个故障场景通过。仅修测试预期及证据保存后，第二轮相同选择 **21 项全部通过、无跳过**，生产代码、超时及限额不变。2,251 输入、50 配置及 746 份 class 同轮不变且与此前实际构建一致，原 28 容器精确保留，见[第二轮报告](../../management/testing/results/litellm-native-atomic-transport-20261026.json)。Main 由测试进程代签，主体/价格为夹具，原生预算与真实 Desktop 故障未覆盖，不关闭下述事项；原失败见[首轮报告](../../management/testing/results/litellm-native-atomic-transport-attempt1-20261026.json)及 [T01 4.5.25](../specs/litellm-a04-t01-contract-checklist-history-20261030.md#4525-v2-原生-https-与-java-mtlspg-双传输故障合同)。

1. [x] 显式 V2 hook、精确控制白名单及原 ID 收尾。
2. [x] 固定安装 Router 和现有策略完整回归。
3. [ ] 实际 Java/PG、Main/app-server 与原生认证/预算同次 V2 链，验证拒绝/取消时预算预占释放。
4. [ ] 配置协调、未决旧请求处理、候选多次轮换/撤权/重启/崩溃及全部入口。
5. [ ] 全请求 SQL、各阶段耗时及锁等待对比；PF03/PF04/PF06/PF07 和 L23 保持开放。

# MIG-06 当前模型配置与价格开发记录

日期：2026-10-31。当前结论：**配置与价格保存已接通，MIG-06 部分开发交付**；当前固定 LiteLLM API 的同模型创建、PATCH 与价格回读已通过隔离检查。适用费用计算/日志、完整缺省回退人民币来源、全部执行缓存及实际桌面整链尚未验收；正式验收未执行。页面检查的最终结果见下节及结构化记录。模型继续停用，默认部署 profile 未切换，不将配置 SAVED 当作基础检查、启用或费用通过。

会话沿用已确认的默认 24 小时、同一配置时长分别计时方案，不增加绝对到期补丁、续期或替换 Key；本包不修改 Codex app-server，也不新增模型客户端。

## 开发交付

[NativeModelPricing](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeModelPricing.java)复用固定 NativeCostSchema，普通输入/输出/缓存读/写以人民币/百万 token 的十进制字符串进入 Java，唯一入口精确除以一百万；按秒不转换，高级字段保持原生单位。未修改/省略保留、明确零价、清空和缓存读价继承分开。固定浮点表示无法保持输入时返回 422，不静默舍入。高级重复字段、未知字段、秘密字段和不支持的清空明确拒绝。

[NativeModelApiAdapter](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeModelApiAdapter.java)增加当前配置接口，复用原 transport、原生认证及现有协议 JSON。首次创建保留服务端生成的模型 ID/route，编辑调用 `PATCH /model/{uuid}/update`，不再为每次改价产生 priceRevision、注册 operation 或新 deployment。旧已有活动模型可导入其原 ID/route。GET 只核对明确覆盖和本次配置，忽略内置缺省价格的币种推断；原始含凭据响应在适配器内清零，公开投影不含端点、原生 ID、完整运行配置或秘密。

固定源码 `update_db_model` 只对 MirroredPricingParams 的七项移除 null，按秒、分时及其他字段不能声称已支持清空；新入口返回 `NATIVE_PRICE_CLEAR_UNSUPPORTED`。实际运行发现 null 阶梯上界被保存为字符串 `None`，原生计算器也要求有限数值范围，因此现行入口拒绝无界/逆序范围，使用明确有限边界。没有给第三方源码打补丁。`off_peak_pricing` 写入 `model_info`，阈值、阶梯写入原生参数，位置与固定源码及实际读回一致。

[NativeModelConfigurationService](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelConfigurationService.java)复用业务命令/CAS、当前映射、管理员/原 Web 会话及既有审计。合并保存可以在同一业务事务中建立映射并提交配置意图，原生 HTTP 在事务外只发送一次，前后分别核对可变权限/当前关联。提交前已撤权且确定未发送记为 REJECTED；已发送失去回执或回执提交失败记为 UNKNOWN，并保留失败检查点。只有原写回执与当前配置匹配的进程局部读回共同满足才为 SAVED。

查询和同命令重放不写原生。原对象匹配但原写回执缺失仍为 UNKNOWN，不能凭存在恢复原写成功；管理员核对后可用新命令 PATCH 同一已观察对象。未知创建且无原对象证据时禁止盲目重建。历史 SAVED 不因本次查询不可达被改成失败，也不表示当前健康；配置或供应商已变化时旧结果不提升为当前成功。

[V057](../../management/database/enterprise/migrations/V057__current_native_model_configuration.sql)增加稳定原生身份、当前保存指针及非秘密配置保存记录。旧 native intent 强制绑定价格版本与注册操作，复用它会恢复已取消耦合；现有命令结果不可变，也不能同时承载后续原写回执与观察结果。因此只补当前关联及去重/未知查询所需事实，不建后台任务、outbox、费用账本或冻结平台。数据库保护原意图、原写回执和终态、业务原命令与指针一致性。首次应用隔离库后字节未改写，SHA256 为 `9f4f7d0ac3b06a6e219d8a1c5392bd8e30103c882fe6f01d69cb5117433f77f7`。

管理页面在新增/编辑模型中共用配置与价格区域；不完整信息仍可只存业务映射草稿。分时继续使用 UTC 小时、声明时区的星期和显式日期控件；日期明确标为项目扩展，缺省回退不填零。当前回读以十进制文本展示，并按百万 token 展示普通覆盖值。旧公开价格登记 POST 返回 410，页面不再新建旧价格候选；历史价格及旧未知结果读取、必要清理保留。完整接口见[T01 当前配置合同](litellm-a04-t01-contract-checklist.md#2026-10-31-当前模型配置与价格接线mig-06)。

自有入口策略只增加严格 UUID 的原生 PATCH 路径白名单，保持原生认证、quiesce 与请求边界。新增开发镜像为 `daswork/litellm-native-policy:mig06-model-patch-20261031`，ID `sha256:64170fcbdfe0f3c9eb92093c449b54af7f645a7126afe20109159832d79fd220`；固定基础镜像仍为 `sha256:d28bef044eefe86d97ea3ffa3669e62ca15e2dd063ad63497864b4a10195ef12`。本次未切换生产或共享 profile。

## 本机验收

固定 core 1.106.0、enterprise 0.1.76、源码 `246c0e126b6ef09654af058a9f0cb966ad78c18d`。真实原生测试核对安装版本与运行时摘要；Java/浏览器整合使用原生基础镜像 HTTPS 和独立原生/业务数据库，没有替换原生响应或模拟企业许可。自有入口白名单另以策略组件检查，不能合并宣称完整 Hook/桌面整链已验。

本包的定向检查按实际对象分别记录，不合计为整体完成率：

- Java 单元：价格解析 9 项、原生模型适配 27 项、公开控制器 3 项，以及原价格适配回归 12 项通过。
- 真实 PostgreSQL：当前配置 12 项、当前映射回归 10 项、公开模型合同 2 项通过。配置用例的原生适配器使用显式 Mockito 夹具，只证明事务、并发、权限、原回执与未知结果处理。
- 固定原生服务：基本价格及版本/许可合同 2 项、高级价格 1 项通过；另有公共 HTTP 1 项经真实 Java、TLS LiteLLM 和独立双库通过。同模型 ID/route 不变、百万 token 转换、按秒不转换、零/保留/继承/清空及高级字段位置均有新读回证据，未发送推理请求。
- 自有策略组件 190 项通过；新策略镜像离线构建及摘要检查通过。公共 HTTP/浏览器直连隔离原生管理服务，不代表新策略、Hook 和 app-server 整链已一起验收。
- 前端价格函数 4 项、`pnpm lint`、`pnpm test:typecheck` 与生产构建通过。真实 Chromium → Java → 固定 TLS LiteLLM 的页面检查 1 项通过，完成凭据、映射及同一模型两次配置保存；响应没有拦截替换，模型未启用，推理调用为零。另外 6 项表单及历史读取回归通过，其中 3 项使用真实业务空来源/拒绝查询，3 项明确使用响应夹具；夹具不作为原生通过证据。

实际公共 HTTP 暴露了持久化协议错误：全局浏览器 JSON 将大整数模型 ID 转为字符串，后续严格读取原生配置失败。持久化配置已改用既有 NativeProtocolJson，隔离 HTTP 重跑通过。Mockito 重设及提交前撤权用例的夹具错误也已修正，配置 12 项最终全通过。首次浏览器运行在第二个价格下拉框碰到关闭动画残留选项，测试已改为按控件关联列表定位，未降低业务断言。失败日志与各组最终报告分别保留，失败运行中的通过子项不写成整次构建通过。

结构化证据：[MIG-06 本机配置与价格记录](../../management/testing/results/litellm-mig06-configuration-pricing-20261031.json)。其中分别列明命令、选定 XML/日志摘要、运行镜像、代码和构建产物摘要、失败修复、环境清理以及未验证范围；临时原始报告位于记录中的本机绝对路径。

## 剩余工作和正式条件

- MIG-06 仍需适用费项的原生成本计算/费用日志与缺项回退验证，尤其缓存写、推理、音视频/工具等按实际供应商适用范围核对。合成配置往返不证明真实供应商人民币收费，历史费用未重算。
- MIG-07 仍需当前配置基础检查、启用/default、停用及所选恢复，解除旧诊断报告和秘密采用证明依赖。新配置保存不授予模型可用资格。
- MIG-08 的手动删除及 MIG-11 的旧内部代码/worker/配置退出，须按当前绑定与存量责任继续推进；不因新入口关闭而删历史或未知结果处理。
- MIG-04 完整 Tags 原地更新仍受有效企业许可条件阻碍；没有开发替换 Key。正式许可、真实 CNY/预算、实际部署缓存及 Java/Main/助手/app-server 同次整链另行验收，不能借本包部分成功关闭。

本包不调用真实供应商，费用增量零，原累计 CNY1.00 上限不重置。未暂存、提交或重置工作区，已应用迁移和历史结果保留。

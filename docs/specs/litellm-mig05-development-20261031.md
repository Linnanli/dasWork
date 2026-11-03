# MIG-05 凭据直接保存与当前模型关联开发记录

日期：2026-10-31。**MIG-05 部分开发交付**：已接通凭据直接保存、覆盖同一原生对象、只读现状查询，以及由服务端解析原生凭据名称的当前模型业务关联。模型关联可以新建、编辑和重读，历史版本与当前配置明确分开；原生模型/价格配置、基本检查、启用及恢复尚未接通，旧 HMAC/诊断消费者尚未全部退出。管理员仍不能据此完成完整模型管理闭环。默认部署 profile 未切换，正式验收未执行。会话和 Key 保持默认 24 小时、同一配置时长分别计时，不续期、不替换、不增加绝对到期补丁。

## 首批：凭据直接保存（2026-10-31 历史范围）

[原生适配器](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeCredentialApiAdapter.java)复用固定 core 1.106.0 / enterprise 0.1.76 的凭据 API：先 PATCH 同一名称；只有原生明确的数据库缺失回执才可发送一次同名 POST。入口拒绝、原写丢响应、5xx、无效回执或 GET 未发现均不能触发创建/重发。并发创建冲突明确报错，不自动覆盖第二次。PATCH 不改已有名称和历史元数据。

原生源码核对确认：POST 写唯一名称、加密值及 `created_by/updated_by` 后更新进程内列表；PATCH 在写库主连接查原对象、保持名称并合并值；GET 按名称读取当前 worker 的脱敏列表。GET 只用于对象/字段观察，不是数据库不存在或本次输入保存成功的证明。原生审计历史覆盖及服务账号与 Java 管理员归属仍需按正式部署核对；Java 沿用既有成功审计记录实际管理员。

[业务服务](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/credential/NativeProviderCredentialService.java)不预登记操作、不计算凭据 HMAC、不要求预览或编辑版本。原生 HTTP 在 PG 事务外运行；前后短事务分别核对当前管理员、原 Web 会话、Provider 和关联，允许不同管理员覆盖。只有原生原写回执及最终关联/审计提交均成功才返回 `SAVED`。原写未知或最终提交失败返回待确认、原名称和脱敏失败检查点/分类，不保留输入用于恢复。

[V055](../../management/database/enterprise/migrations/V055__provider_native_credential_association.sql)在现有 Provider 增加原生名称和最近本地提交回执时间两列；原凭据表绑定旧操作/版本，不能独立表达新的直接保存关联，因此保留这份最小关联。迁移带入现用旧名称，新对象使用稳定 `dw-provider-{id}-managed`，不复制秘密、不建新表或后台任务。历史回执时间不证明后续未知写入值或模型采用。V001–V054 不改写，V055 仅在隔离测试数据库应用。

[新 HTTP 入口](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/credential/NativeProviderCredentialController.java)使用显式 V1 Header 的 PUT/GET `/enterprise/ai/providers/{id}/credentials`；合同见[管理端接口](../../management/enterprise-contract.md#mig-05-原生凭据直接保存2026-10-31开发中)。旧 `credentials:replace/resubmit` 返回 410，在旧输入解码和服务调用前终止。旧历史版本/操作查询、原未知结果核对及必要清理保留；旧 worker 不再宣告同值重输动作，没有新增秘密写入能力。

[表单](../../management/frontend/src/pages/admin/ai-catalog/NativeCredentialEditor.tsx)提交后立即清空输入，没有缓存载荷或重试回调；双击只发一次，关闭/失权/卸载清除输入。查询对象存在不会把待确认改成已保存；管理员主动重新输入是新的覆盖修改。API 对返回身份、状态、时间和观察范围做边界校验，只投影公开字段，不透传原生脱敏尾段。旧登记/恢复 UI 和无调用方的前端命令组件已移除，历史记录继续可读。Provider 摘要只显示曾收到保存回执，不冒称当前值或模型可用。

真实镜像复测发现项目自有 [ProcessIngress](../../management/litellm-runtime/native-policy-v1/daswork_native_policy/process.py)旧白名单不支持 managed 名称和 PATCH；旧入口 404 曾被误当作原生缺失。已补齐精确 GET/PATCH 路由并加原生缺失回执识别；固定 PATCH 请求模型还要求显式空 `credential_info`，适配层已补齐，原生合并逻辑保留已有元数据。保留原生认证、停止新写及路径边界，未提前开放 managed 删除。此项修复改变项目自有入口，没有修改 LiteLLM 原生源码或 app-server。

## 首批本机验证与边界

首批结果见[凭据直接保存结构化记录](../../management/testing/results/litellm-mig05-direct-credential-20261031.json)。分阶段独立运行：后端单元 31 项、真实 PG 6 项、旧凭据内部回归 31 项、固定原生镜像创建及重启后覆盖 1 项、公共 HTTP 3 项、前端契约 13 项、浏览器输入边界 2 项、无响应替换的真实浏览器保存/覆盖 1 项、自有入口策略组件 189 项均通过；前端 lint、测试类型检查和生产构建通过。不是一次完整基线运行，也不是模型配置、启用、推理或正式企业验收。

公共 HTTP 和最后一项浏览器测试实际贯通隔离 Java/PG/Redis 与固定原生管理 HTTPS：两次主动保存只留下同一个加密原生对象，不创建旧凭据意图/操作。所用原生管理基础镜像为 `sha256:d28bef044eefe86d97ea3ffa3669e62ca15e2dd063ad63497864b4a10195ef12`，没有启动项目自有 Hook/入口；自有入口使用另一个固定镜像 `sha256:a5dd060ae492b3fe689c44d10383503668708b56cea7891e8ed5a426f8c75c8b` 单独实测 HTTPS 创建、重启后覆盖，并解密原生库中的合成值比较、核对对象数为 1。两份镜像均核对已安装 core/enterprise 版本及运行时摘要。输入边界的两项浏览器检查则明确使用保存响应夹具，不能与真实整合用例混为一谈。完整 Hook、Desktop/app-server、模型及多 worker 链路尚未联验。

原失败记录保留：单元夹具的调用次数断言、跨 VM Promise 断言、PG 角色清理及 Mockito 改桩；实际镜像策略摘要落后当前代码时拒绝继续；真实数据库验证脚本及“保存后 GET 必须发现”断言失败，随后定位为自有入口遗漏并补齐原生 404 识别；原生 PATCH 422 暴露必填字段后按固定源码补齐。旧公共合同、真实原生 HTTP 和浏览器正向用例已改为直接保存范围，保留主体恢复断言；原模型/价格版本链历史证据继续按原范围解释。没有通过模拟许可、降低安全约束或修改已应用 SQL 解决。

## 第二批：当前模型业务关联（2026-10-31）

[模型服务](../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelCatalogService.java)新增当前关联保存及读取。PUT/GET `/enterprise/ai/models/{id}/mapping` 使用显式 V1 合同；客户端提交 Provider、模型配置及普通业务命令/version，服务端读取 Provider 已保存的原生凭据名称。输入不接受凭据版本、原凭据操作、原生名称或秘密，不创建旧凭据意图或 HMAC。普通模型修改命令、并发版本及成功审计继续复用，不属于已取消的秘密预登记或逐请求发送许可。保存只提交业务草稿，不发原生模型请求，不宣告原生配置已采用或模型可用。

[V056](../../management/database/enterprise/migrations/V056__current_native_model_credential_binding.sql)复用现有不可变模型修订/关联表，并在模型上增加当前关联指针。原表只能引用旧凭据版本和原操作，不能表示新关联；因此增加原生名称及当前指针，无新表、后台任务或独立状态平台。数据库约束区分新名称关联与旧回执关联；当前指针更新须匹配新业务命令及模型版本，不允许清空、回退或伪造跨模型引用。旧记录不反推或提升为当前配置。Provider 名称必须属于同一 Provider；支持稳定 managed 名称及导入的旧 cN 名称。V056 仅在隔离测试数据库应用，首次应用后未改写。

[HTTP 合同](../../management/enterprise-contract.md#当前模型业务映射)关闭旧公开 POST `/models/{id}/revisions` 写入口，在输入解码和旧服务调用前返回 410；历史读取保留。旧内部修订/价格/注册方法仍有消费者，待 MIG-06/07 替代后再退出。[页面](../../management/frontend/src/pages/admin/ai-catalog/NativeModelCatalog.tsx)显示当前关联与历史记录，编辑时不查询或选择旧凭据版本，保存后重读当前指针。新状态为 `BOUND_CONFIGURATION_UNVERIFIED`；新关联不能进入尚未迁移的旧价格注册链。

旧凭据版本的引用计数兼容同名新关联，防止导入 cN 名称被低估为未引用；Provider 总引用查询原本已计入关联行。本批没有开放原生凭据直接删除，当前绑定/解绑及手动删除的完整保护仍属于 MIG-08。

## 第二批本机验证与边界

结果见[当前模型关联结构化记录](../../management/testing/results/litellm-mig05-model-binding-20261031.json)。分别运行：合同单元 7 项、新关联真实 PG 10 项、公共模型 HTTP 合同 2 项、导入名称/旧历史兼容 2 项、固定原生镜像公共 HTTP 1 项均通过。PG 检查覆盖新建/编辑、并发版本、命令重放、审计/权限失败回滚、缺失和跨 Provider 关联、当前指针和不可变历史。旧内部模型链 90 项回归通过，仅证明旧范围兼容，不能代替新链路验收；引用计数变更后另跑上述 2 项兼容检查。

浏览器 5 项通过：1 项真实页面实际保存/覆盖原生凭据后建立、编辑及重读当前业务关联，无响应替换；1 项真实缺少 Provider 关联的拒绝检查；1 项显式响应夹具的业务命令未知结果/CAS 检查；2 项只读检查分别使用真实空查询和历史响应夹具。真实正向用例核对原生凭据对象仍为 1、当前修订为 2、无旧凭据操作、无原生模型行且模型仍停用。公共 HTTP 及浏览器使用固定基础镜像 `sha256:d28bef044eefe86d97ea3ffa3669e62ca15e2dd063ad63497864b4a10195ef12`，核对已安装版本/摘要，没有启动项目自有 Hook/入口，不能证明完整 Hook/桌面推理链。

前端凭据 API 回归 13 项、lint、测试类型检查及生产构建通过。各检查独立运行，未重复无改动的 Desktop 基线。中间失败包括公共测试的 `Map.of` 参数数量编译错误、新 PG 反向断言的异常类型/约束顺序不匹配，均修正后按影响范围重跑；一次 Ryuk 连接在 PG/测试方法启动前失败，同配置重试通过，未关闭自动清理或降低断言。已应用 SQL 未改写。

## 剩余工作

- MIG-06 迁移原生模型配置与价格更新、适用费项及单模型公共链路；当前仅完成业务关联，新关联尚不能通过旧价格注册链完成原生配置。
- MIG-07 接当前配置基本检查、启用/default、停用及所选恢复，解除无生产用途的旧 HMAC/采用报告消费者；保留历史查询、未知结果核对及必要清理。不能因凭据 `SAVED` 或业务关联已保存就标记模型可用。
- MIG-08 完成当前绑定保护、解绑及手动删除。多 worker/缓存与实际配置采用仍待验证。
- 正式验收未执行；有效企业许可、真实供应商 CNY/预算、部署及 Java/Main/助手/app-server 同次整链仍待正式条件。完整 Tags 原地更新的许可阻碍属于 MIG-04，不据此开发替换 Key。

两批均无供应商推理调用、费用增量为零，原累计 CNY1.00 上限未重置；未暂存、提交、重置或切换共享部署。第二批核对 70 份原有文件、14 份历史结果及 V001–V055 字节不变，V056 记录摘要供后续核对。第二批隔离测试容器/网络/卷已清理，未操作其他开发环境。开发交付、本机验收与正式验收按上述范围分别记录，MIG-05 尚未整体完成。

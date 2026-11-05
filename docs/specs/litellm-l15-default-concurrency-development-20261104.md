# L15 默认与当前模型启用并发实际联验

日期：2026-11-04。当前结论：独立 `MODEL_CONTROLS` 第 3 轮选定整组同次通过，1 项、13 检查点、263.93 秒；前两轮失败独立保留。开发交付为联验夹具和现行状态更新，生产业务实现未改。本机所选范围通过，完整 L14/L15、MIG-07、整体目标及正式验收继续开放。

## 交付及验收范围

先核对已有 `ModelGrantService`、`ModelControlService`、当前配置资格/启用服务、D01、会话 Key 同步及 Desktop V2 目录，再补实际证据。默认写入、停用清默认、并发 CAS 和显式恢复均已有实现，本批复用这些权威层，不新增跨层业务接口、持久化状态、后台任务或模型客户端。

新增 `management/frontend/tests/fixtures/native-model-controls.ts`，在现有 `desktop-native-session.spec.ts` 中接独立场景。管理写入使用公共 API；默认表单使用实际管理页面；目录由真实 Main 请求读取，测试只记录状态、公开原因码、模型 ID 与默认 ID，不替换响应、不回传凭据。所有聊天继续经过 Electron Main、固定 Codex app server、实际 Java/LiteLLM/Hook 和自有合成上游。

验收要求是同一轮内完成默认竞争、真实表单、旧命令重放、停用清默认、并发显式启用、授权过滤及变更后的真实聊天，同时保持一个原会话 Key 及 Java/原生各自原期限，六张旧执行链表零写入。

## 第 3 轮同次结果

| 行为 | 实际结果 |
| --- | --- |
| 两份有效预览、同默认版本、不同命令并发提交 | 一份 200、一份 409 `VERSION_CONFLICT`；默认版本只递增一次，原 Key 与 V2 目录确认获胜默认 |
| 实际管理页面切换到另一模型 | 真实预览与 PUT 返回 200，默认版本从 2 到 3；重放原获胜命令只返回原回执，不覆盖新默认 |
| 停用当前默认模型 | 默认清空、版本到 4；旧默认命令重放不恢复默认；原 Key 仅保留另一模型并完成原生回读 |
| 同一停用模型、同版本、不同命令并发显式启用 | 一份 200 `CONFIRMED`；另一份 422 `MODEL_ACTIVATION_NOT_READY`，公开 `blockedReasons` 确认为唯一的 `MODEL_QUALIFICATION_SOURCE_CHANGED`；模型只递增一个版本，两命令只产生一份启用记录 |
| 启用后的默认与实际调用 | 默认仍为空、版本保持 4；原 Key 恢复双模型，显式选择恢复模型后实际聊天成功 |
| 默认不授予权限 | 再设默认后撤去该模型的企业授权；业务默认仍指向它，员工目录过滤为默认空且仅另一模型，原 Key 同步后明确选择保留模型实际聊天成功 |
| 会话和旧链 | 一份原会话、一份原 Key，身份指纹和双方原期限保持；六张旧执行链表均为零 |

五个同步阶段均确认 D01 当前批次、原 Key `nativeReadbackMatched=1`、无 pending/unknown/retryRequired 及准确模型集合；没有显式管理员重试。期间 9 次只读查询返回既有 `SESSION_ACCESS_SOURCE_UNAVAILABLE`，仅轮询此异步窗口，不重发业务写入。三笔原生推理均带 Bearer、HTTP 200、无失败分类，分别为初始聊天、恢复模型聊天和授权收窄后的保留模型聊天。

固定 OpenSSL 3.6.2，严格 TLS；固定 LiteLLM 镜像 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`。实际 app-server 为 `codex-cli 0.158.0-alpha.2.1`，二进制 SHA-256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`。默认时长仍为 86400 秒。

## 原失败及验证边界

- 第 1 轮：237.45 秒、退出 1。默认竞争、页面、停用、并发启用及恢复聊天已发生，末尾授权 PUT 错带预览专用的 `subjectType/subjectId`，严格 `SaveGrant` 合同返回 400 `VALIDATION_ERROR`。仅修夹具，使主体字段只进入预览；整轮保留失败，不借前半段认定通过。
- 第 2 轮：206.26 秒、退出 1。并发启用实际为 200/422，原断言只接受 200/409。该轮未保留 `blockedReasons`，具体 422 原因保持未知。静态代码表明资格双快照间来源变化也会产生 422；后续加入公开原因码采集，只接受该明确来源变化分支，其他 422 仍失败。第 3 轮记录到上述确切原因，不能倒写为第 2 轮已知或通过。
- 类型检查第 1 次因新增调用误插到 catch 分支失败，修正后第 2/3/4 次通过；最终第 4 次覆盖当前版本。相关测试 lint 第 4 次、新夹具最终格式检查、源码与文档差异检查通过。未修改生产代码，未重复未受影响的 Desktop 全量基线、Goal/压缩或 L16 实际组。
- 第 3 轮运行观察器在容器重建/清理附近两次只读 Docker 轮询发生 `CalledProcessError`，记录保留；该观察失败不重启测试。运行时精确摘要核验及最终资源核对均通过。

本轮成功链仍观测到 12 次认证命令退出码 1，四个 app-server 均有观察器关闭记录且已退出；三笔模型请求均带 Bearer 成功。这些观测尚无请求级因果对应，不能据此解释历史初始 HTTP 400；历史无 Key 事实和具体助手触发缺证仍按[认证诊断记录](litellm-native-auth-diagnostics-development-20261104.md)保留。

## 三个阶段及剩余工作

| 阶段 | 当前结论 |
| --- | --- |
| 开发交付 | 独立场景、严格公开原因码断言及证据归档已交付；复用既有业务能力，未改变规则 |
| 本机验收 | 第 3 轮上述选定整组同次通过；前两轮原失败保留，未拼接轮次 |
| 正式验收 | 未执行；本地模拟许可、合成上游和 CNY 审核夹具不代表正式许可、真实人民币计费、共享部署或多实例通过；付费调用为零 |

本批所选行为已无开发阻碍。完整启停/故障矩阵、删除竞态及未知回执的实际范围、完整 AC-05、真实 CNY、正式 R01–R06、多实例/部署及其他实施项继续见[实施计划](litellm-a04-implementation-plan.md)。企业网页搜索边界仍等待既有确认，本批不改变它；Git、终端及已通过的 Goal/压缩不重复请求确认。

## 证据与保留

- [机器结果](../../management/testing/results/litellm-l15-model-controls-20261104.json)、[原始目录](../../management/testing/results/litellm-l15-model-controls-20261104-evidence/README.md)、[第三轮元数据](../../management/testing/results/litellm-l15-model-controls-20261104-evidence/model_controls/native-round3-meta.json)、[同轮原始证明](../../management/testing/results/litellm-l15-model-controls-20261104-evidence/model_controls/native-round3/e2e-desktop-native-session-22fbe-ts-and-original-session-Key-chromium/native-session-chain-proof.json)。
- 每轮独立源码快照、1818 份源文件摘要、565 份构建产物摘要和运行中镜像/挂载核验。最后实际运行后源文件及构建产物保持；无重构建或其他轮次产物冒充当前整组。
- 初始 2487 个修改或未跟踪文件、HEAD 和暂存区均核对保留；仅变更本批列出的共享测试入口及当前文档。旧证据、原日期和其他测试资源保持。原有 28 个容器（8 个运行）的身份、镜像、状态和端口均保持，各轮自有标签容器/网络/卷清零。未重置、清理 Git 或提交。

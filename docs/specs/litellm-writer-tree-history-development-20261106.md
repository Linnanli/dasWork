# LiteLLM 真实 writer 部门树历史验收（2026-11-06）

当前结论：只补隔离测试及文档。实际生产前后端镜像、单 Native、真实 Desktop/app-server 请求与原生 writer，在第 2 轮同次完整退出 0；同轮只读复核通过。已覆盖部门树迁移前后记录归属、当前管理授权交集、页面撤权清值及原会话注销清理。首轮测试 ID 读取失败原样保留。完整人员聚合、全部历史来源、正式验收及 LiteLLM 全包仍未完成。

## 开发交付

独立生产镜像 `NATIVE_PROFILE` 增加显式 `MANAGEMENT_NATIVE_PROFILE_SCENARIO=WRITER_TREE_HISTORY`，默认 `NORMAL` 保持。复用现有测试部署、真实部门/角色接口、管理网页及 Desktop Renderer/Main/锁定 app-server 入口；未插入 SpendLogs、伪造映射回执或新增业务接口、模型客户端、采集链、账本及持久状态，未修改生产源码。

初次真实聊天后读取原生 writer 的安全字段；创建两个仅管理各自父部门及子树的管理员。通过实际业务接口把员工直属部门从旧父部门迁至新父部门，等待现有 D01/L07 原地同步 Key 的完整 Tags，再从原 thread 实际发送下一回合。日志保留当时路径，当前管理授权按记录的直属 Team 和直接 Tag 判定，祖先 Tag 仅用于历史筛选。依据现行 [T01 4.9 合同](litellm-a04-t01-contract-checklist.md#49-受权直属部门历史日志2026-11-02-增量)；未改变业务规则。

迁移按现有安全规则使受影响的继承管理会话失效，需重新正常登录；这与普通员工原 Desktop 会话保持分别验证。两条日志只代表已核验的记录，接口继续返回 `completeness=UNCONFIRMED`、`currencyEvidence=UNVERIFIED`，金额不能当作已核实 CNY，记录求和不能充当完整人员聚合。

测试类型检查、定向 oxlint、差异检查两版均退出 0，运行器和只读复核器语法通过。未修改 Desktop 生产代码、client 或协议，不重复未受影响的完整基线。

## 构建与环境

| 输入 | 本轮实际值 |
| --- | --- |
| 后端生产镜像 | `sha256:04eef48257d443c17a452ecbdae880f375e67302da8e7af43406caa2a0cddc6c` |
| 前端生产镜像 | `sha256:809ca757b0eafe22efc8aac180fb1801e7c68b5f420fc73ba1cb94d4551cd4fc` |
| 镜像内 jar | `cd08794cee96c88535ec6febf702394a89b3514239389b2e1dba46de2988848c` |
| 固定 Native 镜像 | `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53` |
| app-server | `codex-cli 0.158.0-alpha.2.1`，实际二进制与 manifest 核对；SHA256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e` |
| 隔离条件 | OpenSSL 3.6.2 严格 TLS；模拟企业许可、本地合成上游及价格；零付费调用 |

复用[前批原 Dockerfile 完整构建](litellm-shared-quota-concurrency-development-20261105.md)的封存镜像，启动禁止重建或拉取，本轮没有重新构建。实际生产 Compose/profile 的初次及既有价格步骤重启后均核对镜像、jar、68 个前端文件及所选 Native 安装/挂载源码；宿主测试 jar/dist 不作为预期。另在第 2 轮运行期间只读核对实际 writer、日志接口源码，与固定参考 SHA 一致；Native 容器 `1ff5a3e555ef`，该次观察 PID `37253`，不宣称整轮所有进程 PID 相同。

## 本机验收

| 轮次 | 完整结果与范围 |
| --- | --- |
| 第 1 轮 `8dc6719a` | 237.03 秒退出 1。新测试把 bigint 部门 ID 输出为 JSON 数字，解析后查找字符串映射失败，尚未执行迁移断言；未判定业务故障。输入、原 JUnit、日志、原始失败及清理结果全部保留，204 个证据文件独立封存。 |
| 第 2 轮 `2e45b9ac` | 修正测试查询为 `subject_id::text` 后，254.46 秒退出 0；单 worker、零重试，原始 JUnit 一项通过，同轮只读复核通过，无辅助观察错误记录。1911 份源码、569 份宿主构建/缓存产物的封存哈希保持。 |

第 2 轮同次结果：

| 操作 | 实际结果 |
| --- | --- |
| 初次真实聊天及 writer | completed，实际持久化一条员工日志，直属 Team 与旧完整路径匹配；旧父部门管理员读到 1 条，新父部门管理员读到 0 条。 |
| 真实部门树迁移 | Key 路径切换为新祖先 Tags；Key 身份、秘密指纹、原期限、User/Organization/直属 Team/模型集合保持，Java 原会话及认证版本、各自原期限保持；原日志全部安全字段未改写。 |
| 继承管理范围失效 | 旧、新父部门管理员原管理会话均 401；旧管理员页面清除原结果。重新正常登录后，旧父部门当前直属 Team 范围读到 0 条，不能依靠旧祖先 Tag 继续授权子部门历史。 |
| 原 thread 后续真实请求 | `01a1ada7-1f08-7be3-a5ac-43af9c4e65be` 恢复，回合 `01a1ada7-a2ef-73c3-8779-16113e802392` completed，合成上游增量 1；writer 新增日志使用新路径，旧日志保持。 |
| 企业历史筛选 | 总计 2 条；旧父部门 Tag 筛选只得迁移前 1 条，新父部门 Tag 只得迁移后 1 条。 |
| 新管理员当前授权 | 不加祖先筛选及显式直属部门筛选均得 2 条；新父部门 Tag 筛选得新记录 1 条；旧父部门过滤请求 404。不会把历史祖先路径改写成当前树。 |
| 真实管理角色撤权 | 新管理员网页先显示两条历史；角色改为普通员工后，原管理会话 401，页面清除两条结果。 |
| 正常 Desktop 注销 | 原 Key 清理 `CONFIRMED`，Native Key 为 0，原 Java Desktop 会话已撤销，未增加模型调用。 |
| 隔离清理 | 专属容器、网络、卷清空，两份观察到的专属命名卷均消失；原 28 个容器、其中 8 个运行容器的身份、镜像、状态、PID 及端口保持；测试客户端及 app-server 已退出。 |

前批会话检查恢复的清单 SHA256 `74c11df75e7eb09802877643465f73f20b8883bcca05d773e0eaee7f241dee83` 与 438 份文件只读核对一致，不把前批预算、双 Native 或其他故障轮次拼入本轮通过。

工作区保留检查 v1 已确认全部原文件内容及五个预期改动，但将原有 `codex` 子模块 gitlink 误算为新增普通文件，退出 1；原报告保留。v2 与初始普通文件范围一致，另由原索引不变校验 gitlink；此为只读收口检查修正，未重跑业务用例。

## 正式验收与剩余阻碍

本轮只闭合上述真实日志部门树历史场景。固定 User 日表及人员分页缺少可信的发生时组织/部门维度，完整人员聚合继续未接入；不重复[已有实际来源探针](litellm-person-source-and-build-development-20261105.md)，不新增采集链或扩大读取白名单。完整历史来源、writer after-drain 崩溃恢复、完整故障/并发矩阵、组织聚合上海日界仍未闭合。

凭据 DELETE 白名单、Native Responses 取消预占、writer 崩溃恢复等未获授权修复保持暂停；原现场助手 HTTP 400 具体触发仍缺证。真实企业许可、实际国内供应商 CNY/适用费项、正式拓扑/存量排空与清理责任及发布门禁未完成。未提交、共享切换、发布安装或重启用户应用。

## 证据

- [本批验收入口](../../management/testing/results/litellm-writer-tree-history-20261106-evidence/README.md)
- [第 1 轮失败与保留清单](../../management/testing/results/litellm-writer-tree-history-20261106-evidence/round1-review.json)
- [第 2 轮原始日志](../../management/testing/results/litellm-writer-tree-history-20261106-evidence/native_profile/native-round2.log)
- [第 2 轮同次只读复核](../../management/testing/results/litellm-writer-tree-history-20261106-evidence/round2-readonly-verification.json)
- [实际 writer 源码核对](../../management/testing/results/litellm-writer-tree-history-20261106-evidence/writer-source-readonly-round2.json)
- [最终验收](../../management/testing/results/litellm-writer-tree-history-20261106-evidence/final-acceptance.json)

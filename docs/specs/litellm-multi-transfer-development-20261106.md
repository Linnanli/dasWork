# 双 Native、双客户端 Key 普通编辑及导入调岗（2026-11-06）

当前结论：第 6 轮 `48de769b` 同次完整退出 0（601.58 秒），两个实际客户端的两个原 Key、两个原 thread 在两个实际 Native worker 上完成普通编辑调岗及导入调回；四笔旧模型请求均在各自原缓存截止前原生 403/failed、零上游，新模型均 200/completed。登录、认证版本、各自原期限、完整 Tags 与 worker 身份/PID 保持。前五轮失败及各轮原始输入独立保留，仅本机选定范围闭合。只补测试和观测，未修改生产业务代码、缓存期限、会话期限或权限规则；正式验收及 LiteLLM 全包未完成。

最终入口：[最终结论](../../management/testing/results/litellm-multi-transfer-20261106-evidence/final-acceptance.json)、[独立严格复核](../../management/testing/results/litellm-multi-transfer-20261106-evidence/transfer-round6-acceptance.json)、[逐轮证据](../../management/testing/results/litellm-multi-transfer-20261106-evidence/README.md)。

## 交付边界

复用现有普通人员编辑、人员导入、D01 与会话 Key 原地更新服务，核对同一员工两个实际 Desktop 客户端的两个有效登录、原 Key 和原 thread。两个实际 Native worker 共享 PostgreSQL/Redis，普通编辑迁往另一部门后，再以实际导入调回；第二步交换客户端请求的 worker，使每把原 Key 都在两侧调用。

- 原部门完整路径为根、叶两项 Tag；目标部门为根、父、叶三项 Tag。两个 Team 的模型集合分别只含 A、B，互不相交。
- 每次迁移前自然等待上一次原生缓存过期，再预热两侧。利用既有隔离测试闸门，将已从原 thread 发出的旧模型请求停在原生认证之前；每笔必须实测原 Key 缓存存在且仍有效。
- 经真实管理业务操作提交，核对两个 Key 的目标 Team、完整 Tags、模型集合、未阻断状态及各自原身份/期限；Java 登录引用、认证版本、签发/到期与撤销字段必须保持。迁移目标 Team 必须有原生 employee User 成员，原 Team 成员保留，不调用会删除 Team Key 的成员删除。
- 放行两笔旧模型请求，必须在各自原缓存截止时刻之前收到原生模型权限 403/failed、零上游；不能以缓存自然过期后的拒绝充当主动传播证明。随后通过现有模型目录显式选择新模型，原 Key、原 thread 续聊均须 200/completed。

业务依据是[现行业务审查 5.8/5.8.1](litellm-integration-business-logic-review-20261028.md#58-组织授权变更及同步失败重试2026-10-30-已确认)、[管理边界](../../management/AGENTS.md)及[前批不相交 Team 记录](litellm-mig04-disjoint-team-development-20261101.md)。部门业务授权由 Java 计算并写入 Key；原生 Team 模型限制不是部门授权表单自动同步的字段。本测试复用已有受控 `restrictTeamModels` 作为明确的隔离前提，不新增生产同步规则。

## 测试实现与复杂度

新增默认关闭的 `MANAGEMENT_NATIVE_MULTI_ACCESS_SCENARIO=DEPARTMENT_TRANSFER`，默认选择仍为 `MODEL_REVOCATION`，保留原 `ZERO_GRANTS`。专用[测试辅助文件](../../management/frontend/tests/fixtures/native-multi-transfer.ts)复用现有双 Native 部署、实际客户端启动和业务接口；推理始终由实际 Codex app-server 执行。未新增跨层生产接口、持久化状态、数据库表、后台任务或模型客户端。

双客户端协议事件使用各自的游标，避免将两份独立增长的数组拼接后再按一个长度截取。只在信任边界和关键提交处读取可变状态；同次调岗读回复用同一 Key 快照核对身份/期限，关键 Java 会话与成员检查保留。完整客户端状态核对在预热前、两笔拒绝后和两笔恢复后完成，避免重复观测消耗原生缓存窗口；原截止时刻检查没有放宽。

既有测试闸门的 `.arrived`/`.done` JSON 改为唯一临时文件写完后原子替换，保留严格 JSON 解析、原认证和放行语义。只影响隔离测试资源。第 3 轮失败瞬间的文件字节未归档，后续改用原子发布不能追认该轮失败的唯一根因。

## 逐轮记录

每轮均为单 worker、零重试，使用独立标签和独占资源。整轮退出状态不因局部已通过而改写；第 3 轮的编辑通过不与后续导入结果拼接。

| 轮次 / 标签 | 整轮结果 | 原范围与接续 |
| --- | --- | --- |
| 1 / `e715ab39` | 292.31 秒，退出 1 | 实际初始聊天后，夹具错误期待部门授权自动将原生 Team 模型更新为 A；实际为 `[]`。未启动第二客户端、未调岗。改用已有受控 Team 限制前提。另在代码检查时修正双客户端事件游标，此缺口未在本轮实际触发。 |
| 2 / `a84c037e` | 274.92 秒，退出 1 | 两客户端 Key 和 Team 限制已准备，夹具在任何调岗之前错误要求原 Team 已有 employee 成员，实际只有既有 `default_user_id` 管理员。将成员断言放在业务合同要求的迁移之后，不改变生产成员逻辑。未调岗、未排队请求。 |
| 3 / `7f89d0a4` | 524.09 秒，退出 1 | EDIT 两侧旧模型拒绝及新模型恢复同次通过，原截止前尚有 3.588/11.111 秒；IMPORT 两侧预热、实际导入及绑定/成员读回完成，读取第一笔闸门 JSON 报 `Unexpected end of JSON input`。导入拒绝/恢复整段未验。源码存在直接发布文件的窗口，但未保留失败瞬时字节，唯一根因未证。 |
| 4 / `92c03ed7` | 441.81 秒，退出 1 | EDIT 提交、两 Key 绑定和目标成员读回已完成，第一笔原生模型 403 已观测；其原缓存截止已过去 0.849 秒，严格时限断言失败。不能计为到期前传播通过；只消除夹具重复观测，未延长 TTL、手工清缓存或放宽断言。 |
| 5 / `f0a73c96` | 299.18 秒，退出 1 | 隔离后端就绪超时，前端 502、后端采样断连；尚未进入业务测试、无业务 proof。宿主负载同期升至 200 以上，具体因果未定。源码/产物和原资源核对通过，保持执行代码与标准后独立重试。 |
| 6 / `48de769b` | 601.58 秒，退出 0 | EDIT 与 IMPORT 两段同次完整通过；12 笔场景请求、4 笔到期前原生模型拒绝，两个原 Key/登录/原 thread/各自期限、目标成员和完整 Tags 保持；交换 worker 后调用通过，原 28/8 容器保持，专属资源清空。 |

初始静态检查另保留 TS2739：普通部门 `Data` 没有明确 `{id, code}` 类型；首次实际运行前改为显式字段投影。最终各运行前类型、定向 lint 和 Python AST 检查退出 0；不删除初始失败。

第 5 轮只读评审脚本首次错误假设必有业务 proof，断言失败；以不写源文件的内存适配核对该轮封存，再使后续评审明确支持“准备阶段失败、proof 缺失、业务不通过”。第 6 轮两次辅助 Redis 采集分别遇到主/另一节点观测文件未生成，均为未取得完整观测；后续两侧健康后的独立采样另存，不能覆盖前两次记录。其余逐轮观测缺口见[证据入口](../../management/testing/results/litellm-multi-transfer-20261106-evidence/README.md)。

## 源码、构建与环境

- 每轮封存 1906 份执行源码、569 份构建产物，运行时核对实际安装 JAR、67 个前端文件、Native 安装源码及两侧测试挂载；逐轮比对结果独立保存。
- 本批使用既有测试 Dockerfile 与本地构建产物。JAR SHA256 为 `93c734289a7b83feed18accee74c0df3f5d8a9ad41ed5d6c1579f4f256e66615`；实际运行时记录核对匹配。本批不是此前生产镜像 `cd087…` JAR / 68 个前端文件的同一输入，不能冒充生产镜像整链。
- 两个 Native 固定镜像为 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`。实际 app-server 必须同时核对 manifest 与二进制，锁定 `codex-cli 0.158.0-alpha.2.1`、SHA256 `2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e`，不使用 PATH 全局版本。
- OpenSSL 3.6.2、严格 TLS；模拟企业许可、本地合成价格/usage/上游，零真实供应商付费调用。单个 Java 服务在准备合成价格时重启，不能声称 Java PID 全轮不变；调岗期间两实际 Native 身份/PID必须保持。
- Desktop 会话与 Key 均采用默认 86400 秒配置并各自计时。本轮核对原期限不延长，不是实等 24 小时，也不要求 Java 与 Native 精确同刻到期。

## 当前验收与剩余范围

开发交付限于测试及观测。本机第 6 轮已由独立复核器重新检查原始 proof、12 个唯一 turn、两把 Key/两个原 thread、两次业务操作、四个闸门、同轮 Redis 观测、实际 worker 身份和清理结果，退出 0；1906 份源码、569 份产物零不匹配。原通用 proof 中未由本场景设置的 `faultMatrixAccepted`/`accessUpdatesAccepted` 等字段及评审器默认 `denialAccepted=false` 不能当作相应整组通过或本场景否定，当前范围由 `nativeMulti.scenario=DEPARTMENT_TRANSFER`、`nativeMulti.accepted=true` 和独立复核共同限定。

两段各自的请求状态均为 `200,200,403,403,200,200`，上游增量为 `1,1,0,0,1,1`。EDIT 为客户端 0→primary、1→peer，IMPORT 为客户端 0→peer、1→primary；四笔原缓存在闸门到达时存在且有效，原截止时刻减实际原生认证前的同 worker 时钟如下：

| 业务操作 | 客户端 / worker | 距原截止剩余秒数 |
| --- | --- | --- |
| EDIT | 0 / primary | 1.400112 |
| EDIT | 1 / peer | 11.953061 |
| IMPORT | 0 / peer | 15.063126 |
| IMPORT | 1 / primary | 21.635383 |

认证前观测的四份原缓存条目均已不存在，而此时尚未到各自原截止，因此所选拒绝不能由原 TTL 自然到期解释；原生模型拒绝分类为真，原生 Key 认证拒绝及 Hook 会话拒绝为假。该证据只覆盖本次两个 worker、四笔请求，不能外推所有节点即时传播。

两个客户端关闭、所属 app-server 均退出。每轮原 28 个容器/8 个运行容器的身份、镜像、状态、host PID 和端口保持，本轮专属容器/网络/卷均清空。原全部暂存、未暂存及未跟踪资源以本批起点 30203 个常规文件逐项核对，允许本次文件差异单独列明；未执行暂存、提交、重置或清理旧资源。类型和定向 lint 复用第 5 轮前同一输入的通过结果（第 5/6 轮全部执行源码及产物 SHA 相同），补检全部当前 Python runner AST；不重复未改动的完整 Desktop 基线。

正式验收未完成。两个有效客户端的纯撤权/零授权、部分失败/UNKNOWN、更多故障和节点/Java 组合仍需各自证据；本轮未验完整预算、历史受权来源、上海日界、真实企业许可与国内供应商 CNY/费项、正式拓扑或存量排空。旧读取、原期限和清理责任继续保留，未执行共享切换或发布。

Native Responses 取消预占、Tag writer 排空后崩溃恢复及 managed 凭据 DELETE 的相关修复仍无新增授权，未实施；用户已解决的旧预算关闭问题不再待确认。前批[双 Native 零授权](litellm-multi-zero-grants-development-20261106.md)、[单模型撤权](litellm-multi-permission-development-20261106.md)、[预算恢复](litellm-budget-resume-current-development-20261105.md)及[生产镜像正常会话](litellm-production-native-images-development-20261105.md)保持各自独立日期、输入与范围。

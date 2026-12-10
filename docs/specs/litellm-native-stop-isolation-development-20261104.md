# LiteLLM 双对话 Stop 隔离接续

日期：2026-11-04。当前结论：[统一原生执行、保留企业接入边界](native-execution-unification-plan-20261104.md)已接唯一原生执行核心，补齐原连接 generation 检查后，实施后第 4 轮实际 Java/LiteLLM/Renderer Stop 整组同次通过。两流、仅目标中断、后台完成、两线程续聊、刷新、Main 冷重启、原 Key/两端期限及旧表零写入均在本轮完成。其他能力组仍在联验，整体及正式验收尚未收口。下文实施前与实施后前两轮失败分别保留。

## 实施后第 4 轮（2026-11-04，最终连接检查后的完整组）

runId `dfc23e2c`，退出 0，488.64 秒、13 个检查点。使用补齐中断前原连接 generation 检查的最终构建，双流、仅目标原 thread/turn 恰好一次中断并得到 interrupted、后台完成、两原线程续聊、刷新、Main 冷重启及重启后原停止线程续聊全部同次通过。原共享 Key、身份、权限及两端期限保持，六旧表零写。6 次凭据助手探测成功，最长 635 毫秒。

1907 份输入、569 个产物及暂存区封存核对通过；Desktop/app-server 已退出，专属资源清空，原 28/8 容器身份、镜像、状态、端口保持。严格 TLS、本地合成上游，零真实供应商费用；不替代部署、真实计费或发布验收。详见[本轮结论](../../management/testing/results/native-execution-unification-20261104-evidence/stop_isolation/native-round4-conclusion.json)。第 3 轮仍保留当轮构建和范围。

## 实施后第 3 轮（2026-11-04，完整 Stop 组通过）

runId `7ac2d394`，退出 0，857.94 秒。两条原生流同时活动，正常界面 Stop 向选中原 thread/turn 恰好发送一次 `turn/interrupt` 并得到 `interrupted`；后台原 turn 正常完成。两原线程分别明确续聊，Renderer 刷新和 Main 完整重启均只读零推理；冷重启后原停止线程再次明确续聊成功。全程原共享 Key、身份、权限与两端原期限保持，六张旧执行表零写入。

运行中构建核对通过，结束后 1907 份输入、569 个构建产物及 Git 暂存区摘要均未变。原 28 个容器、8 个运行容器的身份、镜像、状态及端口保持，专属容器/网络/卷清空，Desktop 与 app-server 退出已观测。严格 OpenSSL 3/TLS、模拟许可及本地合成上游，零真实供应商费用；不证明上游计算或费用已经取消，不替代正式部署和发布门禁。见[证据入口](../../management/testing/results/native-execution-unification-20261104-evidence/README.md)、[本轮结果](../../management/testing/results/native-execution-unification-20261104-evidence/stop_isolation/native-round3-meta.json)及[结束后封存核对](../../management/testing/results/native-execution-unification-20261104-evidence/stop_isolation/seal-after-native-round3-check.json)。

### 实施前历史结论（2026-11-04，第 1–3 轮）

第 3 轮已越过环境启动、真实登录和正常聊天，7 个检查点同次通过至双原生流并发；点击当前对话 Stop 后，原连接未记录到 `turn/interrupt`，30 秒内未出现该 turn 的 `interrupted` 终态，页面提示停止结果无法确认，整组失败。后台原 turn 在测试释放后完成。当时已定位持久对话 Stop 路径只取消本地执行并清理连接，按用户此前要求暂停待确认。原第 1 轮预检查、第 2 轮就绪失败分别保留。生产 profile 正常聊天/注销第 4 轮独立通过，不能代替 Stop 验收。

## 实施后第 1 轮（2026-11-04，统一原生执行）

本轮范围与下文历史第 1–3 轮分开。证据位于 `management/testing/results/native-execution-unification-20261104-evidence/stop_isolation/native-round1*`。同次通过至 10 个检查点：双原生流并发、目标原连接恰好一次中断、目标 interrupted、后台完成、原 Key 保持、两条原线程明确续聊。随后刷新历史的断言失败，整组仍失败；Main 冷重启及最终 Key/期限、旧表零写断言未执行，不能追认通过。原有 28 个容器的身份、镜像、状态和端口保持，专属资源已清理。

失败点是测试要求被中断流的未完成文本片段在刷新后仍存在。真实 app-server 本地 TLS 第 9 次合约核对确认：中断 turn 保留 `interrupted` 和原用户消息，但未收到输出项完成事件的流式片段没有写入原生历史（`uncommittedDeltaPersisted=false`）。界面历史映射没有丢弃已保存文本。本次不修改 app-server、不增加第二份持久历史来补造片段；刷新/冷重启检查改为原用户消息、已完成续聊、原线程身份和零模型重放。流中及 Stop 后刷新前的部分文本可见断言继续保留，中断数量由“至少一次”收紧为“恰好一次”。后续完整运行另行记录。

实施后第 2 轮同样通过至两线程续聊，新增历史定位器在消息加载前同时命中侧栏标题和页面标题，发生 strict mode 错误，整组失败。Main 冷重启等后续未执行。已将定位器限定到聊天用户消息，保留原检查目的与期限；本轮生产代码和构建未改，资源清理结果另随本轮机器记录保存。

## 历史开发交付（实施前范围）

先核对已有本地 app-server 双对话 Stop 用例及实际会话测试。前者使用模拟后台，不能替代实际 Java、LiteLLM、Hook、Main、Renderer 和 app-server 同轮验证；后者尚无独立双对话 Stop 场景。本批复用该实际会话夹具和现有正常登录、共享 Key、preload 及界面入口，新增 `STOP_ISOLATION`。

场景计划同时保持两条原生流，从正常界面停止当前对话，核对对应 `turn/interrupt` 和 `interrupted` 终态、后台对话继续并完成、两原线程明确续聊、刷新及 Main 冷启动读取零重放，以及冷启动后原停止线程续聊。共享 Key 身份、权限和两端原期限比较仅在内存计算摘要；六张旧执行表继续检查零写入。活跃状态依据正常界面及原连接原生事件，不以另一冷历史连接的列表状态作替代。

新增两条独立释放的合成流控制，仅在明确的 owned test 和模拟许可标志下启用，不记录提示词、请求头或原 Key。释放被停止请求的合成上游后，继续检查迟到内容不会恢复为完成；不将本地 Stop 声称为上游计算或计费已经取消。未修改生产代码、app-server、业务状态机、超时或 Key 生命周期，未新增模型客户端、持久化表或后台任务。

独立 runner 沿用固定 OpenSSL 3、严格 TLS、固定原生镜像、本地合成上游及随机标签资源；Docker 只读预检查增加 30 秒上限。原准备脚本留在 `pre-continuation-*.py`；封存包含实际 AI-free client CJS/ESM、包描述和根目录协议 manifest。第 2 轮已增加运行中构建核对并通过，与准备期静态核对分别记录。

## 本机验收

详见[机器记录](../../management/testing/results/litellm-native-stop-isolation-20261104.json)及[证据入口](../../management/testing/results/litellm-native-stop-isolation-20261104-evidence/README.md)。

- 实际合成上游流控制函数的 8 项离线检查通过，包括同时阻塞、分别释放、错误场景/身份拒绝和未释放超时；没有启动 HTTP、Docker 或推理。这些结果不代表实际 Stop 通过。
- 最终版本直接执行项目已有脚本体 `tsc -p tests/tsconfig.json` 通过，7.62 秒；修改测试的定向 lint、格式及 Python 语法检查通过。准备期 Playwright 能独立发现该场景，当时尚未实际执行。
- 首次 `pnpm test:typecheck` 在 180 秒超时，未取得编译诊断，原失败保留。全局 pnpm 11.22.0 与项目声明 10.34.5 不同，但超时根因未证明；随后使用已安装的本地 tsc，不安装或升级依赖。活跃来源复核后的最终版本又做了上述定向类型及 lint 检查。
- 当前 569 个构建产物与生产 profile 修复批次的静态封存相同；Desktop 生产源码未变。没有为测试改动重建产品，也未重复未受影响的完整 Desktop 基线、Goal/压缩或 MCP 实际组。
- `NATIVE_PROFILE` 第 2 次启动、`STOP_ISOLATION` 第 1 次启动均以退出码 2 停在第一条 Docker 只读资源查询，30 秒超时；Playwright、登录、聊天、注销及新容器创建均未发生。原 20 秒超时记录及本轮额外只读 25 秒超时分别保留，不合并为一次测试。

历史第 1 轮没有重启 Docker、停止共享容器或切换部署。当时 Docker API 未响应，不能确认该轮既有容器的事后身份、端口及状态；后续第 2 轮另采运行前基线和运行中构建，不用其他轮次替代。

第 2 轮已越过 Docker 预检查，固定原生镜像正常启动并健康，JAR、前端 67 个文件、原生镜像/安装源码及挂载夹具匹配本轮启动前封存的 1912 个源码/装配输入和 569 个构建产物。后端就绪检查实际得到 502、120 秒超时，1 项测试在 worker 启动阶段失败，最终退出 1、351.84 秒；尚无本轮登录、推理或 Stop 行为结果。期间 8 核主机的一分钟负载最高 369.76，后端未观测到 Started 标记；只证明存在启动等待和资源压力，不能认定唯一根因。未更改超时或重复本轮测试。

第 2 轮清理完成，原 28 个容器（8 个运行）的身份、镜像、状态及端口保持，专属容器/卷/网络均为空。与 profile 第 4 轮分别保留结果，未用其通过替代 Stop。下一步只定位后端启动等待，再决定是否重跑受影响的 Stop 组。

## 现行文档与后续边界

退出方案开头已更新为“网关身份接线获准并交付，第 4 轮实际聊天/注销通过”，原三轮失败另标历史范围。配置遗漏是确定缺口；原失败阶段与该路径一致，但原轮次没有捕获具体后端抛出点；后续 profile 第 4 轮已独立验证修复后正常聊天/注销成功，仍不追认所有旧失败的唯一根因。

第 2 轮结束时的历史结论：Docker 获准查询已恢复，生产 profile 第 4 轮独立通过；当时双对话 Stop 失败在后端就绪。后续进展见下方第 3 轮，不将离线检查、前批通过或不同轮次拼成整链通过。managed 凭据 DELETE、企业 web_search、预算 failed/systemError 收口仍待原确认，不实施相关规则变更。历史首聊天 HTTP 400 的具体助手触发、完整新链、真实许可/CNY、生产部署、旧存量退出及正式验收继续开放。

## 第 3 轮实际联验与新发现（2026-11-04）

本轮仅补测试 runner 的脱敏启动日志、前后端状态及当前标签 Java PID 1 的一次线程栈采样；语法和七类凭据脱敏检查通过。未修改测试超时、TLS、生产代码或业务规则。原 runner 保存为 `scenario-before-round3.py`，实际版本和源码封存在本轮 sources。

第 3 轮 runId `5adc8721`，退出 1、722.03 秒。原生健康和两次后端启动均在原限制内完成；第一后端线程栈主线程处于类加载 RUNNABLE，CPU 40416.57ms/已运行 51.05 秒，数据库连接已成功。这证明本轮初始化耗时，不证明第 2 轮的唯一根因。现有合成价格配置会重建一次后端；线程栈只描述第一个后端，后续采样阶段名未按新容器重置，不能解释为第二个进程年龄。直连采样沿用了 `/api` 前缀，401/503 不作业务就绪结论；夹具实际依前端接口 200 继续。

同轮员工、预算主体、Provider、模型启用授权、Desktop 原 Key 登录、实际正常聊天/旧表零写及两个真实原生流并发共 7 检查点通过。正常界面 Stop 后按钮消失，但 30 秒未获得选中 turn 的 `interrupted`，原连接协议记录的 `turn/interrupt` 为 0，界面显示“停止结果无法确认，请重新打开任务检查状态”。后台原 turn 在失败清理释放 gate 后记录 completed；该观察不能替代正常 Stop 后续完成、续聊、刷新/冷重启及最终 Key 断言。上述后续均未验，整组失败。

运行中 JAR、前端 67 文件、固定原生镜像/安装源码及挂载夹具匹配启动前封存的 1912 个输入和 569 个构建产物。原 28 容器/8 运行的身份、镜像、状态和端口保持，专属容器/卷/网络为空，Desktop 与 app-server 已退出。严格 OpenSSL 3.6.2/TLS、模拟许可和本地合成上游，零付费。

### 当时待确认的生产修复范围（第 3 轮，后续已获授权）

代码及同轮证据相符：`WorkbenchTaskRunDriver` 的 session interrupt 调用 `TaskService.stopNativeChat`；后者记 Stop、abort 当前 controller 并清理私有凭据缓存；`NativeCreation.turn` 的 abort 仅对 ephemeral 路径发送原生中断，持久对话直接释放连接。现有“双线程共享 Key”单测只验证缓存隔离，没有启动流或断言持久 turn 的 interrupt，不能覆盖本轮问题。原生直连 driver 的 Stop 通过不证明企业 V3 driver 通过。

提议仅修复已确认 L10 行为：通过原活跃连接，对确切的原 thread/turn 发起中断并保留原生终态观察，再释放本地资源；同时使可信停止终态可供现有恢复/明确续聊读取。保持共享会话 Key、原期限和其他对话，不以断开进程伪装 interrupted，不把未知回执转成功，不自动重发，不修改 app-server，也不宣称上游计算/费用取消。若查明必须改变业务状态或恢复规则，另行说明。

验收复用本组：双流并发、仅目标中断、后台完成、两线程明确续聊、刷新/Main 冷启动零重放、原 Key/各自期限及旧表零写，同一轮完成；另补原生终态竞态和未知中断的定向回归。依据用户原始指令“新发现业务逻辑错误……仅停止相关部分说明证据并等待确认”，本轮只完成定位和方案，未实施生产修复。

原始结论见[第 3 轮结果](../../management/testing/results/litellm-native-stop-isolation-20261104-evidence/stop_isolation/native-round3-conclusion.json)，调用路径及源码摘要见[只读源码核对](../../management/testing/results/litellm-native-stop-isolation-20261104-evidence/stop-production-source-review-20261104.json)。独立人员历史能力只读核对记录了固定镜像 `/user/daily/activity` 的过滤参数及日表字段；未据当前成员关系放行历史或新增统计接口，见[来源证据](../../management/testing/results/litellm-native-stop-isolation-20261104-evidence/native-personnel-endpoint-audit-20261104.json)。该核对不代表完整人员聚合已经接通。

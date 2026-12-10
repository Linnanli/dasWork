# LiteLLM 当前企业会话手动 MCP 联验

日期：2026-11-04。接续[当前范围](litellm-native-current-scope.md)中尚缺实际联验的手动 MCP 链路。第 3 轮 1 项、13 检查点同次通过；前两轮配置失败保留，具体下层原因仍未完全解释。此前宿主动态工具、Goal/steer、压缩和冷重启各批结论保持原范围。生产业务零改动，正式验收未执行。

## 开发交付

在既有实际企业会话测试中增加独立 `MCP_TOOLS` 场景，复用实际 Java、固定 LiteLLM/Hook、Electron/Main/preload/Renderer、私有认证助手和固定 app-server。使用原 `NativeSessionDeployment` 的隔离配置，**没有使用生产 `enterprise-native` profile**，不覆盖该 profile 已暂停的 gateway-service-id 配置缺口。

夹具通过现有 preload 白名单 `plugins.upsertMcpServer` 调用 Main 管理 API，在本轮隔离用户配置中新增只读 stdio MCP；没有在 Renderer 发原始 RPC，没有绕过 app-server 执行工具。新增测试服务只接受本轮目录标记和随机字符串，提供回显、受控 `isError` 两个只读工具，不执行命令、不读取凭据。合成上游仅从实际请求已发布的工具声明中选择该 MCP 工具；只有实际工具结果携带本轮标记回到模型续轮后，才返回测试完成文本。

新增文件均属于测试，避免复用通用回显服务时混入其他测试资源或授权。没有新增生产跨层 API、表、持久状态、后台任务或模型客户端，没有修改受保护 app-server。MCP 的协议执行继续归 app-server，配置继续归现有 Main/preload；工具不可用时普通聊天的既有规则保持。

本轮验收条件：正常企业登录取得原 Key → 配置 MCP 后首次普通聊天 → 实际回显调用及结果续轮 → Renderer 刷新/Main 冷重启历史读取零工具及推理重放 → 实际受控工具错误及续轮 → 仅中断本轮 MCP 子进程后原线程普通续聊 → MCP 启动不可用时新对话普通聊天。全过程保留原 Key、业务和原生各自期限；原线程历史保留，六张旧执行链表零写入；退出后本轮 MCP/app-server 及 Docker 资源均须清理，其他资源保持。

## 本机验证

第 1 轮实际执行 328.76 秒，5 个检查点后失败。员工、预算主体、Provider/模型资格和授权、Desktop 登录 Key 就绪通过；MCP 新增返回固定公开失败，工具尚未执行。夹具在首次新增时传入 `serverId`，现有 Main 明确定义该字段为编辑已有配置；这一输入误用确定，但公开错误不能证明原轮是否已运行至该检查。修正为仅传 `displayName=owned_mcp`，并核对回执 `changedItemId`；这是测试 API 用法修正，没有更改业务。另沿用既有正常 UI，在冷重启续聊和新对话显式选择测试模型。原失败及源码快照保留。

第 2 轮实际执行 203.11 秒，仍在相同 5 检查点后的 MCP 新增阶段收到固定公开失败，工具未执行。该轮没有足够下层分类，不能将第 1 轮参数误用认定为唯一原因。

第 3 轮实际执行 346.28 秒，1 项、13 检查点同次通过，零自动重试。该轮增加配置请求阶段及 Main 已有日志类型观测，没有更改业务、TLS、认证超时或失败重试。现有 packet 日志实际仅输出带方法的请求/通知，没有取得无方法 RPC 响应；准备的响应分类分支在该轮没有观测值，不能作为原两轮原因证据。新增观察改变了执行时序；该轮通过不等于已修复原配置失败。

| 第 3 轮实际行为 | 同轮证据 |
| --- | --- |
| 现有 Main/preload API 新增 MCP 后正常企业聊天 | 配置回执 `applied`、`changedItemId=owned_mcp`；首聊天完成，旧链表均为零 |
| 原线程实际回显 | 唯一 `echo_marker` 执行；实际标记回到模型续轮；原生工具终态 `completed` |
| 刷新及 Main 冷重启读取 | 保留原结果与原线程；工具仍只执行 1 次，模型调用数未增加 |
| 原线程实际受控错误 | 唯一 `fail_marker` 执行，stdio 返回 `isError=true`；原生工具终态 `failed`，标记仍回到模型续轮且完成聊天 |
| 本轮 MCP 中断/不可用 | 核对 PID 命令归属后仅中断本轮服务；原线程普通续聊、新对话普通聊天均成功，实际新 MCP 进程记录不可用退出 |
| Key、期限与旧链 | 原 Key/业务和原生各自期限保持；原线程历史保留，六张旧执行链表均为零 |
| 退出及资源 | 9 个已观测 MCP 进程、全部本轮 app-server 进程退出；本轮 Docker 容器/网络/卷为零，原 28 个容器/8 个运行状态及端口保持 |

首笔聊天后上述工具/续聊总共增加 6 次合成上游请求，工具实际执行总数为 2；7 条实际聊天推理认证记录均为 Bearer/200，助手命令超时为零。记录见[逐轮机器结论](../../management/testing/results/litellm-native-mcp-tools-20261104.json)及[原始证据](../../management/testing/results/litellm-native-mcp-tools-20261104-evidence/README.md)，不拼接不同轮次。

独立定位均已成功：原 AI-free catalog 直接配置；实际当前 Main `PluginCenterService` 加原 schema；实际 metadata launch/共享 Host 连接；以及 Main 采用的预创建共享连接。最后单独核对的 8 次并发配置读取也全部成功。各定位均在全新临时配置中调用同一固定 app-server，不建 thread/turn，不调用模型，没有伪造协议回执；它们不替代 Electron 企业场景，也尚未解释前两轮失败。定位脚本首轮自身的根目录计算失败单独保留，发生于 app-server/临时目录创建前，修正后才执行这些定位。

测试类型检查第 1 轮因测试环境属性类型失败；通过 `NodeJS.ProcessEnv` 读取已有测试变量后，第 2 轮通过，新增 API 用法修正后的第 3 轮及配置观测后的第 4 轮再次通过。对应定向 lint 均通过。stdio 协议预检查独立通过初始化、列表、回显、受控错误、stdin 关闭退出及不可用退出码 23；该预检查不替代 app-server/LiteLLM 实际联验。没有重复前批未受影响的完整 Desktop 基线；前批完整基线的两项失败继续保持失败结论。

固定条件为 OpenSSL 3.6.2（`/usr/local/opt/openssl@3/bin/openssl`）、完整 Native 镜像 ID `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`，以及实际固定 app-server `0.158.0-alpha.2.1`。每轮开始封存 1911 份源文件、565 份构建产物；运行时核对实际 JAR、前端文件、安装的 Native 源和挂载的合成上游。TLS 校验、AKI、客户端证书、原超时及零自动重试保持。

补充的运行后依赖核对确认 Main 实际解析到现有 AI-free client 的 `dist/index.cjs`，CJS 与 ESM 均有相应 MCP 方法，并记录两份库、包描述和协议清单 SHA。它是运行后补充材料，不追认加入原 565 份运行前构建封存。本批未重建或更改生产产物。初始 5505 份已有脏文件/未跟踪文件保持，只有明确的两份测试文件及三个现行索引在原内容上增量修改；暂存项和 HEAD 保持，无重置、清理、暂存或提交。

## 正式验收及剩余范围

正式验收未执行。许可、供应商上游、用量和价格均为明确合成，付费供应商调用为零；本机选定 MCP 场景不升级完整 AC-05、CNY、多实例、生产部署或 R01–R06。

四项原待确认部分继续暂停：managed 凭据 DELETE 管理入口、企业 `web_search` 边界、预算 failed/systemError 的终态关闭凭证、生产 profile gateway-service-id 接线。本批不修改这些规则或生产接线。历史初始 HTTP 400 已知无 Key 请求，但该原轮助手具体触发仍缺证；本批也不追认其修复。

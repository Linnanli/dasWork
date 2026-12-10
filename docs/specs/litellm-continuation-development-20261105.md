# LiteLLM 接续核对与预算收口诊断（2026-11-05）

当前结论：当前统一驱动的失败关闭缺口已在受控原生诊断复现，相关修复待本轮授权；实际双 Native 整组未通过，原生产前后端镜像仍未构建成功。本批没有修改生产业务代码、凭据白名单、原私有配置、TLS 或部署。原 12 组统一执行及三项能力开关的已通过结论保持各自范围，不表示 LiteLLM 全包完成。

## 开发交付与本机结果

复用现有隔离夹具和逐轮封存工具，新增独立报告配置及本批诊断/核对脚本；报告写入新目录，原 `test-results` 和历史证据不覆盖。开始时封存 26,418 份既有文件及暂存区摘要。manifest、实际 app-server 版本及二进制 SHA 均核对为 `0.158.0-alpha.2.1`；助手原文件 SHA 保持。严格 TLS 使用既有 OpenSSL 3.6.2，付费调用为零。

| 独立轮次 | 实际结果与边界 |
| --- | --- |
| `MULTI_NATIVE` 第 1 轮 | 442.68 秒后退出 1；隔离后端就绪检查期内前端返回 502，尚未进入聊天/预算检查点。双 Native 均已健康，JVM 栈落在 PostgreSQL 主机名解析；这只给出当时的检查点，具体启动根因尚未证明。原 120 秒就绪期限不变 |
| `MULTI_NATIVE` 第 2 轮 | 824.00 秒后退出 1，业务用例约 5.8 分钟。越过就绪后完成 9 检查点：真实桌面响应、双 Native/共享 Redis、同原 thread/Key 双侧预热、调零且预算/周期保持；第一个节点实际 422、零上游。第二节点请求在 `RESERVATION / OPERATION_UNCONFIRMED` 阻断，未到网关，90 秒等待失败；第二节点拒绝和双方恢复未验。原 Key/双方原期限核对通过至首个拒绝。4 次 Electron 原助手探针成功，不能据此追认独立探针的超时原因 |
| 当前驱动探针第 1、2 轮，Electron 助手 | 均在 `HELPER_PROBE` 停止，尚无原生模型请求。第 3 轮仅增加旁观退出元数据，3003ms 后被原 3000ms 限制终止；Node 模式和通道环境存在，但零通道连接、零 stdout/stderr。未改超时或认证 |
| 同一 Electron 无网络启动对照 | 最小环境约 2928ms、继承环境约 224ms，均退出 0；环境和启动顺序不同，不能据此认定助手超时的唯一原因或追认历史 HTTP 400 |
| 当前驱动探针第 4 轮，Node 执行同一助手 | 独立诊断完成。当前生产 `NativeCreation`、`NativeCodexRunDriver`、`WorkbenchActivity` 与真实固定 app-server：成功回合 `completed/idle` 且有终态凭证；同原 thread/Key 的 422 回合为 `failed/systemError`、末回合身份匹配，但生产关闭校验拒绝，凭证缺失。没有伪造 CLOSED、替换 Key/thread 或补发。未经过 Electron UI、Java 或 LiteLLM，不能算双节点或 Electron 预算恢复通过 |

第 4 轮只改变临时诊断的助手执行器，助手代码、认证协议、私有目录和 TLS 保持，不部署为替代实现。两笔 `POST /v1/responses` 分别为携原 Key 的 200/422；其他无认证头 400 是建/恢复线程期间的模型发现观测，不能写成聊天 400。诊断自有原生进程、通道均已退出。

原始结果及每轮脚本 SHA 见[本批证据](../../management/testing/results/litellm-continuation-20261105-evidence/)。四版探针脚本均按各轮原报告 SHA 恢复封存，结果不改写。实际双节点轮次的 JAR、管理前端、固定镜像和挂载源码核对通过；运行前封存 1907 个覆盖源码和 569 个产物。

## 预算收口最小修复待授权

当前 [WorkbenchActivity](../../desktop-app/src/main/taskExecution/WorkbenchActivity.ts) 的前后两次元数据核对只接受 `idle`；[TaskService](../../desktop-app/src/main/taskExecution/TaskService.ts) 仅在得到证据时提交 CLOSED，续聊又要求前序 CLOSED 和原终态。第 4 轮实际复现前者；实际双节点第 2 轮首个预算失败后，后续请求显示“企业执行准备未完成，请核对原任务状态”，与源码的未确认关闭阻断一致。本轮真实桌面未额外记录失败线程的 `thread/read` 元数据，不能将独立探针的 `systemError` 当成本轮观测，也未证明恢复整组通过；[分轮结论](../../management/testing/results/litellm-continuation-20261105-evidence/multi_native/native-round2-findings.json)保留该边界。

拟议最小变更：仅当原连接已观察到同一 `FAILED` 末回合、无在途活动/请求，且前后线程归属、环境和末回合一致时，允许 `systemError` 进入原终态凭证流程。仍记录 `FAILED`，不改成成功；`COMPLETED`、`INTERRUPTED`、未知、取消意图、外来末回合和活动状态不扩大接纳。复用既有校验和凭证，不新增接口、表或后台任务。

授权后先补定向正反向校验、实际失败关闭及原 Key/thread 明确续聊，再重建当前产物并补双节点拒绝/双方恢复；Redis 故障和并发独立验收。Desktop 生产改动按根 AGENTS.md 运行必要完整基线。当前未实施，已通过本轮异步问题提请授权；不能以历史提案推定获批。

## 生产构建与退出准备

原 9 份生产输入与前批逐字节一致，未调整 Dockerfile、锁文件、Maven profile、下载源、代理或证书。使用新镜像标签及原 Dockerfile/context 完整运行：

| 本批第 1 轮 | 结果 |
| --- | --- |
| 后端 | 16.77 秒退出 1；Dockerfile frontend 已解析，Maven 基础镜像的 Docker Hub token 请求证书属于 `*.extern.facebook.com`，与 `auth.docker.io` 不匹配，被 TLS 校验拒绝。未进入 Maven 编译，不能认定代理/DNS 的唯一根因 |
| 前端 | 1140.36 秒退出 1；原 `pnpm install --frozen-lockfile` 下载 `event-emitter-0.3.5.tgz` 时 `ECONNRESET`，未进入 `pnpm build:prod`。这是正常失败退出，不是本轮 1200 秒截止终止 |

两者均未生成生产镜像，产物/启动验证未执行。前批失败保持原日期和范围；Docker daemon 可访问不等于下载或构建成功。

随后[宿主机 HTTPS 对照](../../management/testing/results/litellm-continuation-20261105-evidence/download-preflight.json)在严格验证下返回 Docker Hub HEAD 405、npm HEAD 200；独立 [Docker Buildx 元数据核对](../../management/testing/results/litellm-continuation-20261105-evidence/download-builder-preflight/maven-meta.json)仍退出 1，`registry-1.docker.io` 收到 Facebook 域名证书并被拒绝。该对照不等于 Dockerfile 构建通过，也不能定位代理/DNS 的唯一原因；没有改下载配置或重复启动完整构建。

[本机退出清单](../../management/testing/results/litellm-continuation-20261105-evidence/local-exit-inventory.json)仅覆盖当前本机 Docker context：12 个旧企业/管理/原生验证候选容器均为 exited、PID 0，记录实际容器/镜像、入口程序和完整入口摘要。不能证明全部部署 host、进程、桌面或辅助入口已列齐；没有启动旧共享服务查询数据库。旧 Key、UNKNOWN、CSV 均未观测，不能记零或排空。原结果查回、期限、旧 CSV 下载及必要清理继续保留；部署负责人需补真实入口和存量核对，共享切换未获授权。

## 统计来源、凭据删除和历史异常

- [固定镜像源码核对](../../management/testing/results/litellm-continuation-20261105-evidence/statistics-source-audit.json)：禁用网络的一次性容器核对 writer/统计文件摘要，与仓库固定源码相符。日累计使用开始时间的日期部分；UTC `16:00` 在上海已到次日，不能把原生日标签改称上海日聚合。本批只核对源码表达式和日期，没有补入日表、日志或采集链，没有新增实际 writer 分支通过。完整人员聚合、全部历史受权来源、失败/缓存/Redis/迟到等分支仍未闭合；无可信来源继续未知。
- managed 凭据 DELETE：当前 `process.py:236` 仍仅接受 `c数字` 后缀，GET/PATCH 接受 managed；本会话没有新增授权。最小方案仍只给 DELETE 补 managed 名称，保留原生认证、进程保护和 Java 当前绑定/修改代次保护。授权后补入口反向拒绝、凭据删除竞态、回执未知和后来保存整组；本批不改白名单、不重建相关镜像、不以独立模型删除通过替代凭据组。
- [历史 HTTP 400 核对](../../management/testing/results/litellm-continuation-20261105-evidence/historical-http400-evidence-review.json)：原 Goal/steer 第 2 轮证据 SHA 保持，包含 HTTP/认证及错误分类，没有后来新增的请求阶段关联。当前机制对照及助手启动超时不能补出原现场缺失的触发证据；具体原助手触发仍未证明。

## 正式验收与保留边界

正式验收未执行。真实企业许可、国内供应商 CNY/适用费项、正式拓扑、付费请求、共享切换及发布门禁均未关闭。没有重跑未受影响的原 12 组或完整 Desktop 基线；真实搜索、父子代理推理和连接器授权/调用仍未验。

新脚本/报告配置的语法、逐轮脚本 SHA、文档链接和定向差异检查通过；26,418 份既有文件没有缺失，变化仅限本批四份现行进度文档，暂存区及 HEAD 保持。源码/构建及原测试资源的最终保留结论见[最终核对](../../management/testing/results/litellm-continuation-20261105-evidence/final-acceptance.json)。两轮双节点原 28/8 容器身份、镜像、状态与端口均保持，专属容器/网络/卷零残留；第 2 轮原生进程全部退出。观察脚本在夹具清理期间读到一次已删除的自有容器，已保留观察错误，不属于应用失败。宿主机高负载只作同期旁证，未证明首轮启动或独立助手超时的唯一原因。相关修复待明确授权，其余独立核对按上文范围解释，整体目标继续推进。

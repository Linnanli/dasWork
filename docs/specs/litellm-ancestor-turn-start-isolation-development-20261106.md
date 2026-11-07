# 原 thread 续发最小隔离诊断（2026-11-06）

当前结论：本批没有预算业务通过。前批 `49bd7157` 的测试 Java 解包启动及两次登录通过事实保持；本批绕开的是测试拓扑中的 Java／LiteLLM／Redis 服务，实际推理仍完整经过 Desktop → Main → AI-free client → workspace app-server → 专属本地 TLS 合成模型服务，没有增加 LLM client 或修改产品链路。两个独立诊断驱动均退出 1，不能拼成一轮通过。

[第一轮原件](../../management/testing/results/litellm-ancestor-turn-start-isolation-20261106-evidence/README.md)、[修正轮及派生分析](../../management/testing/results/litellm-ancestor-turn-start-isolation-corrected-20261106-evidence/README.md)。前批 [Java 解包启动及原祖先续验](litellm-java-extracted-startup-ancestor-development-20261106.md)继续保留其单轮结论。

## 本批事实

| 独立轮次 | 原始结果及范围 |
| --- | --- |
| `cf1c6f65` | 驱动退出 1／47.011 秒，JUnit 为一个 error、零跳过。85 条时序原件记录两侧首回合完成，随后各自原 thread 并发续发；从点击开始到匹配 inbound `turn/started` 分别为 6.457／6.824 秒，后续均 completed。诊断收尾在关闭 Electron 后再次调用 `app.process()` 报 TypeError，未写出 proof；不称测试通过 |
| `6ff50be4` | 新目录、新 run ID，仅修正关闭后读取进程句柄的问题。驱动退出 1／69.444 秒，用例 60.005 秒触及原 Desktop 诊断总期限 60 秒；49 条时序原件停在第二客户端首回合 `thread/start`，未到并发续发，也没有写出 proof。没有放宽期限、重试或跳过 |

第一轮续发使用原 thread，两个新 turn ID 与各自首回合不同。点击、Main `codex-chat:start`、outbound `thread/resume`／`turn/start`、inbound `turn/started`／`completed` 和合成本地 TLS 模型请求按公开元数据及时落盘，不保存完整协议包、请求正文、headers、凭据或个人配置。

第一轮续发中，Main IPC 分别约在点击后 155／371 毫秒，`thread/resume` 约 2.594／2.658 秒，`turn/start` 约 6.050／6.240 秒。这里只能量化这些观察点之间的时间；记录中没有实际 RPC response 事件，不能将相邻请求时间差称为 `thread/resume` 精确往返耗时。

这排除了“原 thread 并发续发必然超过 30 秒”这一解释。第二轮在没有 Java／LiteLLM／Redis 的最小拓扑下，也出现了本机准备阶段的总期限失败，表明需要定位该阶段，不能继续把所有等待归为 Java。它没有复现原祖先用例的同一 30 秒断点，也没有证明之前超时的唯一原因。

第二轮结束约 4 秒后的只读采样为一分钟负载 145.24；采样时驱动已经 FINISHED，不是关键窗口内的宿主采样，不能据此声称因果或同负载对照。两轮原始失败、缺失 proof 和限定范围均保留。收尾修正尚未取得独立通过的运行证明。

## 开发及保留边界

本批只增加证据目录中的最小诊断与文档，复用既有 `launchApp`／`startMockBackend`／`startMockSession`；身份、目录和模型边界为合成服务，真实 Desktop／私有助手／app-server 不替换。专属模型端点使用本地 CA 校验 TLS，未放宽 TLS，未调用付费模型。workspace 实际 `codex-cli 0.158.0-alpha.2.1` 的 SHA、manifest generator 和 supported versions 在运行前核对。

生产代码、测试 Java Dockerfile、原祖先用例及断言／期限、四份原场景输入均保持。原 HEAD、index／暂存条目、相关未暂存／未跟踪输入与私有配置的 SHA／大小／权限按增量核对；旧封存清单保持。没有复制私有 `config.toml` 或个人登录。

原 28 个容器／8 个运行及 PID／HostConfig 端口、48 个卷名保持，本批没有启动 Docker 服务或修改容器。两个终态驱动的测试 Electron PID／原进程组均无剩余；该独立只读检查只支持已知 PID／进程组退出，不能替代缺失 proof 中的逐个 app-server PID 断言。

实际最小诊断是本批运行验证；脚本 AST、执行输入哈希、JUnit 原始分类、时序分析、文档链接／差异及保留核对完成。不重复未受影响的 Desktop 完整基线，也不修改或重跑旧验收基线。

## 下一步

先做单客户端本机准备阶段诊断，分开记录身份／模型目录、私有连接准备、实际 app-server request 开始和完成。诊断器应在 launch 时缓存子进程对象，关键阶段及时落盘，使超时或 Electron 通道关闭不影响证据保存；复用现有 AI-free client 的测试观测方式，不增加产品接口或新执行层。

取得可验证的新原因、修复或环境依据后，再用新目录及 run ID 执行原双 Native／共享 Redis 祖先场景。保留原 30 秒等待及原生预算关键窗口，不把本批原始部分成功补认整链。祖先竞争、叶子隔离、双方原 Key/thread 同限额恢复及正式许可／CNY／发布验收均未完成；部署优化留在 Issue #8，其他授权边界保持。

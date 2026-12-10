# 原生网页搜索、多代理及 Apps 开关（2026-11-05）

当前结论：本批开关开发、本机配置/线程检查、完整 Desktop 基线及最终构建均已通过；真实外部能力和正式验收未做。用户已明确授权先恢复三项原生能力开关，LiteLLM 专项纳管后续以 issues 推进。普通企业原生进程通过 app-server 启动参数启用 `features.apps=true`、`features.multi_agent=true`、`web_search="cached"`；未启用开发中的 `multi_agent_v2`。现有模型推理仍经企业模型网关，未新增搜索服务、A2A 或 MCP 网关接入。

## 开发交付

- 复用 `NativeCreation.nativeCreationLaunch` 的原生 `-c` 启动配置，对新建、冷读取和冷恢复采用同一组开关。已有进程需重新启动对应原生连接后生效。
- 保留私有 `config.toml` 原字节与完整性检查。直接修改文件生成器的默认值会使已有聊天冷读取/恢复的逐字节检查失败，因此最终实现使用已有启动覆盖机制，未增加迁移、持久化状态或兼容放行。独立诊断运行时继续沿原有受限配置。
- 原有 Provider、企业凭据助手、Key/模型授权、目录归属、审批、TLS 与退出边界保持。插件和 MCP 继续使用当前账号的既有配置；未复制个人登录、自动授权连接器或选择服务列表首项。

后续工作已创建至实际仓库 `Linnanli/dasWork`（本地旧远端名 `dasCowork` 重定向至该仓库）：

| Issue | 后续范围 |
| --- | --- |
| [#5 企业网页搜索](https://github.com/Linnanli/dasWork/issues/5) | 固定 LiteLLM 版本的 Search API / Responses 拦截、搜索服务及凭据、权限、引用、取消、费用及正式验收。 |
| [#6 多代理管理边界](https://github.com/Linnanli/dasWork/issues/6) | 核验原生父/子代理企业身份、模型权限、预算、停止和撤权；区分内部协作与 LiteLLM A2A 服务接入。 |
| [#7 Apps／连接器](https://github.com/Linnanli/dasWork/issues/7) | 核验原生 Apps 登录与企业私有目录边界；适用连接器复用 LiteLLM MCP 管理，不把 MCP 等同全部原生 Apps。 |

## 本机验收

真实锁定 `0.158.0-alpha.2.1` app-server 的实际配置检查第 2 轮同次通过：`initialize` / `config/read` 读取三项有效值，Apps 和稳定多代理均为 `true`，搜索为 `cached`；再实际创建临时原生 thread，并由 `experimentalFeature/list` 确认该 thread 的 Apps/多代理为开启。验证先用本批改动前的生产代码创建三项关闭的旧私有配置，再用当前生产启动逻辑冷打开；文件前后字节相同，企业 Provider 保持，账号为未登录，零 `turn/start`、零模型请求。第 1 轮仅全局配置读取通过的脚本和结果分别保留。见[实际配置检查结果](../../management/testing/results/native-capability-switches-20261105-evidence/native-config-probe-result.json)。

最终启动覆盖实现的本机检查分别通过：

- `NativeCreation` 定向测试第 3 轮 24 项全部通过。
- 完整 `npm --prefix desktop-app test` 第 2 轮退出 0：323 个测试文件通过、3 个原有跳过，3697 项通过、3 项原有跳过；同一入口接续 release-contract 47/47、reference-analysis 10/10、codex-verifiers 35/35 通过。最终生产源文件在本轮运行前后 SHA-256 相同，未改变断言、期限、重试或跳过。
- 最终 lint 第 2 轮退出 0，0 错误、564 项既有警告；原生运行时边界和协议合约检查分别退出 0。
- 最终 `npm --prefix desktop-app run build` 第 1 轮退出 0，包含最终 node/web 类型检查与 Main、preload、Renderer 构建；生产源码运行前后哈希一致。首轮独立类型检查结果也保留。已生成本机产物，未重启用户正在运行的应用或发布安装包。

本批早期失败保留：工具沙箱中的完整测试第 1 轮出现凭据通道/Pipe 失败，另用最小本地监听复现 `EPERM`；为停止无效等待并验证最终代码主动中断完整第 1 轮，退出 130，不能计为完整通过。定向第 1 轮 12 失败/12 通过，定向第 2 轮放开监听后 4 失败/20 通过，含助手探测及测试超时和后续断言失败。第 2 轮失败的具体时间因素未完全解释，不能仅凭第 3 轮通过追认为同一根因。最终实现、完整基线和配置检查分别独立报告，不拼成一次全链通过。

## 正式验收与剩余边界

本批未发起真实搜索、实际父子代理推理或连接器工具调用，也未进行正式部署及付费请求。开关启用不等于外部能力可用，更不等于已经由 LiteLLM 专项纳管。原生 Apps 仍受 Codex 后端登录与连接器授权条件限制；网页搜索仍需所选模型/上游支持。现有企业凭据助手不自动提供这些外部授权。

原 12 组统一执行的通过范围和其余 LiteLLM 未完成项保持，不以本批替代或重跑。证据、原失败及开始前文件快照保存在[本批证据目录](../../management/testing/results/native-capability-switches-20261105-evidence/)；没有提交或改写暂存区。

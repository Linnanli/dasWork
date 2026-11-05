# LiteLLM 冷重启历史读取与续聊联验

日期：2026-11-04。本批接续[认证助手启动环境修复](litellm-native-initialize-development-20261104.md)，验证该修复后的当前 Electron 构建。选定本机第 1 轮同次通过；完整新链、双 Native 及正式验收仍未完成。原失败、原证据日期及三个待确认事项保持。

## 开发交付

新增独立 `COLD_HISTORY` 测试模式，复用实际企业登录、原生模型配置、私有助手及当前 Main/preload 入口。先完成一笔聊天，再分别检查 Renderer 刷新和 Main 冷重启后的历史、无 Goal 读取及企业模型目录，最后显式沿原线程续聊。每个阶段核对原会话、原生 Key、各自期限及线程身份；只读阶段零新增推理，续聊恰好新增一笔推理，旧执行表保持零写入。测试同时拒绝认证助手超时及观测丢行。

企业目录通过现有 `codex.listModels()` 业务 API 读取，不是原生 `model/list`。原生模型发现的局部修复前后证据仍以[前批](litellm-native-initialize-development-20261104.md)为准；两组不拼成原生模型发现的 Electron 整链。本批没有新增生产接口、状态、数据库、后台任务或模型客户端，没有修改业务收口、认证、超时或 TLS。

## 本机验收

[第 1 轮原始日志](../../management/testing/results/litellm-native-cold-desktop-20261104-evidence/cold_history/native-round1.log)：1 项、9 检查点同次通过，runner 340.97 秒、exit 0。实际 Java、固定原生服务/Hook、Electron、Main/preload/Renderer、私有助手及固定 app-server；许可、上游和价格为隔离合成，付费调用为零。OpenSSL 3.6.2 严格验证，未使用不安全 TLS 开关。

- Renderer 刷新后历史、无 Goal 和企业目录读取完成，观测阶段约 2415 毫秒，零新增推理。
- Main 冷重启后相同读取完成，观测阶段约 1882 毫秒，零新增推理。上述时间是本轮阶段耗时，不是性能分位数或完整启动耗时。
- 显式续聊成功；两笔实际聊天的入口均为 Bearer/200。原 Key、Java/原生各自原期限和原 thread 保持，六张旧执行表零写入。
- 12 次认证助手退出分类为 `COMMAND_EXITED`，0 次 `COMMAND_TIMEOUT`；不把无通道助手的关闭行为称作认证失败被消除。五个原生进程的关联观测均无丢行/丢事件，自有 app-server 已全部退出。

运行时核对 JAR、前端及原生相关源码与封存相同。原 28 个容器、8 个运行实例的身份、镜像、状态和端口保持；本轮容器、网络和卷零残留。[资源核对](../../management/testing/results/litellm-native-cold-desktop-20261104-evidence/cold_history/native-round1-docker-preservation-check.json)。清理期间只读观察器查到一个已经删除的自有容器，记录 1 次 `CalledProcessError`；没有重启或重跑场景，最终资源核对通过。

封存覆盖 1835 个源码和 565 个构建产物。实际运行后，只给新测试的早期失败清理补上空对象保护，避免前置失败时后续诊断覆盖原失败；成功路径不变。该单行测试差异及原运行源码独立保留，随后类型/lint 通过，不重复未受影响的正向场景。生产源码和构建均未变；不能把该保护分支称为本轮实际故障联验通过。[差异及构建核对](../../management/testing/results/litellm-native-cold-desktop-20261104-evidence/actual-build-preservation-check.json)。

适用测试类型检查、定向 lint 和差异/链接检查通过。没有重复运行前批已覆盖的 98 项创建/恢复检查或完整 Desktop 基线；前批完整基线两项失败、31 项定向复测通过仍各保留原结论，不能据本批重记为全绿。逐项原件见[机器记录](../../management/testing/results/litellm-native-cold-desktop-20261104.json)和[证据入口](../../management/testing/results/litellm-native-cold-desktop-20261104-evidence/README.md)。

## 正式验收及剩余阻碍

正式验收未执行。没有真实供应商 CNY、正式许可/部署、完整预算及发布安全门禁结果。历史首聊天 400 的具体原始触发仍缺证；当前两笔 200 不能追认旧失败已修复。

预算 failed/systemError 收口、managed 凭据 DELETE 白名单和企业 web_search 范围仍按原证据暂停等待用户确认。本批没有绕过这些边界，也没有重新执行受其阻断的双 Native 整组。前批 Goal/steer、压缩、一次性 Git、终端归属及遮挡等通过范围保持，完整 AC-05、EB/MF、共享 Redis 故障/并发和其他实施包仍开放。

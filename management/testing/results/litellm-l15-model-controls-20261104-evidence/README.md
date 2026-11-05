# L15 默认/启用并发：2026-11-04 本机证据

当前结论：`MODEL_CONTROLS` 第 3 轮 1 项、13 检查点同次通过，263.93 秒。单 worker、零重试、严格 TLS；前两轮失败保留。无生产业务修改，无付费调用，正式验收未执行。

- [开发记录与阶段边界](../../../../docs/specs/litellm-l15-default-concurrency-development-20261104.md)
- [机器结果](../litellm-l15-model-controls-20261104.json)
- [第 3 轮原始日志](model_controls/native-round3.log)、[JUnit](model_controls/native-round3-junit.xml)、[元数据](model_controls/native-round3-meta.json)
- [第 3 轮同次证明](model_controls/native-round3/e2e-desktop-native-session-22fbe-ts-and-original-session-Key-chromium/native-session-chain-proof.json)
- [第 3 轮运行产物核验](model_controls/runtime-build-verification-native-round3.json)、[最后运行前摘要](model_controls/seal-before-native-round3.json)
- [第 1 轮失败](model_controls/native-round1.log)、[请求合同分析](round1-failure-analysis.json)
- [第 2 轮失败](model_controls/native-round2.log)、[原因码保留边界](round2-failure-analysis.json)
- [最终工作区/构建产物保留核对](final-preservation.json)、[证据摘要清单](evidence-sha256.json)

第 3 轮默认竞争为 200/409；启用竞争为一份 `CONFIRMED` 和一份 422，后者公开原因确认为唯一 `MODEL_QUALIFICATION_SOURCE_CHANGED`。两处均只有一次版本递增，启用只产生一份记录。真实默认表单、旧默认命令重放、停用清默认、恢复不自动还原默认、默认不授予员工权限和变更后实际聊天均在该轮完成。五个同步阶段确认原 Key 精确回读，三笔推理带 Bearer 返回 200，双方原期限保持，六张旧表零写入。

第二轮未留存具体阻断原因，不能用第三轮推断补写；其失败状态保持。第三轮也保留容器重建/清理附近两次只读观察错误，未重启测试。认证命令退出的观察与具体请求仍无因果对应，不解释历史 HTTP 400。

每轮源码快照位于 `model_controls/sources-native-roundN/`；执行脚本在 `runners/`。实际命令、固定镜像和全部隔离开关以各轮元数据为准。运行只操作本轮标签资源，原有 28 个容器（8 个运行）的身份、镜像、状态及端口保持，各轮标签容器/网络/卷清零。旧证据、暂存区和 Git HEAD 保留。

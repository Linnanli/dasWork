# 双 Native / 共享 Redis 本机实际证据

日期：2026-11-04（上海；原始日志 UTC 时间保持）。**当前结论：测试夹具已交付，五轮整组均失败，正式未验。**

- [开发与三阶段记录](../../../../docs/specs/litellm-native-multi-cache-development-20261104.md)
- [机器结论](../litellm-native-multi-cache-20261104.json)、[同目录汇总](validation-summary.json)
- [第 4 轮认证阻碍](round4-auth-gap.json)、[第 5 轮重复证据](round5-auth-gap.json)
- [第 5 轮同期负载](multi_native/native-round5-host-load.json)、[第 4 轮清理后采样](post-round4-host-load.json)（后者不是故障同期证据）
- [实际已安装能力查询](installed-capabilities-round2.json)；首查询路径失败保留在 capability-query-round1.json。

`multi_native/` 为五轮各自 metadata、日志、JUnit、源码快照、运行时核对、容器保护及白名单 live 观测。轮次 1 是 Compose 准备失败，2 是输入框定位失败，3 是预算 GET 缺 /control；4/5 在首节点预算 422 后，新进程 CREATED 阶段两次凭据命令超时，没有 peer 后续请求及恢复。CREATED 仅表示未观察到 thread/turn RPC，观察器不包含 initialize。不得将各轮拼接为通过，亦未证明超时的唯一根因。

本批显式环境见每轮 metadata。运行器示例（新轮次和自有 8 位标签，禁止覆盖既有轮次）：

```sh
python3 management/testing/results/litellm-native-multi-cache-20261104-evidence/runners/scenario.py native <新轮次> <自有8位小写十六进制标签> MULTI_NATIVE
```

仍使用现有 Electron/Main/app-server 链、固定镜像和 OpenSSL 3 严格 TLS，合成上游、零付费调用。启动诊断应先缩小范围，当前不建议不加诊断重复整组。测试原生进程退出、逐轮原有 28 个容器/8 个运行保护及本轮资源清零均核对；[最终工作区保护](final-preservation.json)与最终摘要清单在本批收口时生成。未重跑未受影响的历史通过检查。

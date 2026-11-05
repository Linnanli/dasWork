# LiteLLM 接续联验证据（2026-11-03 开始，11-04 接续）

当前结论及开发/本机/正式边界见[开发记录](../../../../docs/specs/litellm-mig12-runtime-validation-development-20261103.md)。原失败、原证据目录日期、原始日志和截图保留；这里的独立通过不能拼成同一整链。

## 已取得的独立实际通过

- Goal/steer：`goal_steer/native-round6-meta.json`，1 项/16 检查点，同轮完整通过。该目录 `native-session-chain-proof.json` 包含实际 steer、Goal 读/编辑/连续 turn/clear、刷新/冷启动零重放、原 Key/thread/期限及旧表零写入；5 轮原失败均保留。
- 压缩：`compaction/native-round2-meta.json`，1 项/11 检查点，同轮完整通过。真实压缩及摘要后续采用、恢复读取零重放、原身份/期限和旧表零写入；本批第 1 轮布局假设失败保持。[原 Nov3 压缩目录](../litellm-mig12-compaction-20261103-evidence/)不改写。
- 企业无 Key：`enterprise-session-round2-meta.json`、对应 `enterprise-session-proof.json`；真实 Electron/Java/PG/Redis，无 Key 时拒绝直连、发送关闭、零模型，默认 24 小时和原期限保持。第 1 轮错误的“preload 方法不存在”假设保留；实际兼容方法存在，但受管 Main 拒绝配置。
- 通用 Electron：第 4 轮 10 通过/3 失败；恢复工具快照第 5 轮、插件账户鼠标第 6 轮、宽度切换第 8 轮、工作区含窄窗口/最大化第 9 轮分别定向通过。网页搜索仍受企业配置边界所阻，不能记完整集合通过。
- 受管发布启动器：第 12 轮原合成分支通过、第 13 轮显式企业分支通过。身份、目录、Key、HTTPS 上游及注销 ACK 均为自有合成；Main/私有助手/原生 app-server 真实。只验证登录/选模/单笔带 Key 推理及正常 UI 注销，不能证明正式 Key 撤销、许可或收费 R01–R06。第 10 轮收集配置错误、第 11 轮直接 IPC 与 React 更新假设、第 12 轮 GET 探针计数失败均保持。

## HTTP 400 与 TLS

固定 OpenSSL 3.6.2，明确 CA SKI/叶证书 SKI+AKI，并严格检查 TLS、用途与主机名/IP，没有关闭验证。

`auth-failure-image-source.json` 将原事故帧精确对应到固定镜像的“未收到 API Key”。`auth-failure-probe.json` 是同固定 app-server、3000ms 认证助手设置和严格 HTTPS 下成功/退出/超时三个受控协议对照；不能区分原事故当时退出还是超时，也不等于实际企业故障整链通过。未延长超时或修改 app-server。

## 构建与检查

`current-build-baseline.json` 对应实际 Goal/压缩及通用前 5 轮；1744 份 Desktop/client/认证助手源码匹配前批构建依据。

UI 第一次构建为 `header-layout-build-manifest.json`：受影响 208 项、完整 lint（0 错误/588 既有警告）、类型和构建通过。`header-layout-full-test.log` 内 Vitest 3825 通过/3 跳过，随后发布合同 43 通过/1 失败，整条 `npm test` exit 1。TLS 合同旧正则修正后仅该文件 1 项重测通过（`tls-release-contract-retest.log`）；原命令未执行的 reference/Codex verifier 分别另跑 10/35 项通过，不重写原失败。

最终页签栏构建为 `header-tabs-build-manifest.json`：只增加 WorkspacePanelShell 的同一测量值复用，App 126 项、定向 lint/格式、完整类型/构建通过；Main/Preload 与实际原生通过轮逐字一致，Renderer 不同，1744 份源码内共六份 Renderer 文件有变化（含一份单测）。通用第 9–13 轮沿用该产物，没有重新给它补记 Goal/压缩完整通过。

发布入口修改仅在测试/runner，不改变该最终生产构建。工作流/输入合同共 9 项（3 项新增）通过，严格 E2E 类型/定向 lint/格式通过；`real-model-preflight.json` 中两个 opt-out runner 均在构建/网络前拒绝。`real-model-release-collection.log` 只列出 R01–R06 六项，没有执行或收费。

## 保护与未完成

本批模型上游均为自有合成，无外部付费模型调用。正式许可、真实 CNY、多实例、Windows、完整 AC-05、共享部署和其他实施包未完成。网页搜索仅暂停相关工作，证据及范围问题见[边界记录](web-search-boundary-20261104.md)。

`initial-worktree.json`/`initial-git-status.bin` 保存开始状态。执行中观察到外部提交 `e273de1e2`；本任务未暂存、提交、重置或清理原修改，不声称跨外部提交索引逐字不变。`worktree-preservation-observation.json` 保留该事实；最终只读观察另存。

原 28 个容器/8 个运行及镜像、状态、端口在实际通过轮保持，自有 Docker 资源清零。最终观察器首轮错误地去掉名称的 `/`，产生 false，原记录保留；`final-docker-observation-v2.json` 用与原基线完全相同的字段核对，无资源操作。原始跟踪日志 `goal_steer/native-round1.log` 两行尾部空白仍保留，源码/文档差异检查单独记录，不为通过检查重写原日志。

机器汇总：[独立结果](../litellm-continuation-20261103.json)。最终文件哈希见 `evidence-sha256.json`；哈希清单不包含自身。

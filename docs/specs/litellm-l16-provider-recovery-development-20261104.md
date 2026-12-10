# L16 凭据更新、停用与所选恢复（2026-11-04）

当前结论：复用现有实现补齐隔离夹具；**第 4 轮选定本机整组通过，正式验收未执行**。前三轮均失败，原证据和源码保留，不拼接其检查点。没有修改生产业务规则、模型客户端、AI-free client 或受保护 app-server。

## 开发交付

- 增加独立 `PROVIDER_RECOVERY` 场景，复用真实 Java/PostgreSQL/Redis、LiteLLM 固定镜像、Electron/Main/preload/Renderer 和固定 app-server。
- 复用原管理端表单覆盖凭据；只在本地合成上游记录 `INITIAL/UPDATED/UNCONFIRMED` 分类，不记录凭据值。新增故障边界仅用于原生凭据写入成功后遮断一次回执；原有会话 Key 故障边界不适用于 `/credentials`，没有新增生产接口、业务表或后台任务。
- 目录和会话权限同步 GET 只对已核对的异步过渡状态有界等待；管理写入不自动重放。保留现有显式管理员重试入口，本轮未触发该分支，不据此声称其增量故障验证通过。
- 继续固定 OpenSSL 3.6.2，严格验证证书链、用途和主机名；不削弱 TLS。

## 本机验收

[独立证据目录](../../management/testing/results/litellm-l16-provider-recovery-20261104-evidence/README.md)保存全部轮次、源码封存和构建校验。`native-round4` exit 0，289.25 秒，1 项、11 个检查点同轮完成：

1. 共享 Provider 的另一模型明确停用；正常覆盖不要求先切换 Provider 停用/启用，停用代次未变。当前基础检查、所选模型明确启用后，实际 app-server 请求在合成上游使用 `UPDATED` 凭据。
2. 另一组输入原生 PATCH 成功，但回执被遮断为 503。Java 返回 `NATIVE_CREDENTIAL_SAVE_UNCONFIRMED`；输入清空，查询当前对象存在后仍显示“待确认”，没有重发写入或模型调用。随后明确新覆盖并重新检查，实际请求成功。
3. Provider 业务停用、原 Key 权限同步、后续拒绝分开确认。等待当前权限代次及原 Key `models=[]/blocked=true` 回读一致后，释放已到达网关的请求：Bearer 存在、HTTP 400、`NATIVE_AUTHENTICATION_TERMINATED`，上游零新增调用。这个受控拒绝与历史初始聊天“无 Key”400 不同，也不证明已经开始的上游流会被停止。
4. 不改凭据明确恢复所选 Provider。成功返回的桌面目录仍为空，原 Key 仍被阻止；另一已停用模型保持停用。再单独启用所选模型，沿用现有凭据和同一个 Key 完成真实请求。
5. 再次停用后重放原成功启用命令，只得到原命令回执；查询当前 Provider 仍为 `DISABLED`，没有重新启用。
6. 全程一个原登录会话、一个原 Key 及各自原到期时间保持；六张旧执行链表零写入。五个原生推理请求均有 Bearer，四个成功、一个上述受控拒绝。十次上游调用均为本地合成来源，包含基础检查；付费调用为零。

五个同步检查点均为现有首次同步成功，未使用管理员重试；其原生回读复用 `NativeV1AdminAdapter.observeSessionAccess`，严格比较原 Key 身份及原生到期时间后才能记为匹配。11 次同步 GET 读到了明确的过渡状态并有界等待。第 4 轮 56 次目录观测均为 200，其中一次明确为空集；第二轮的目录 409 → 200 另保留其失败范围。

每轮原有 28 个容器（8 个运行中）的身份、镜像、状态和端口保持；本轮容器、网络及卷无剩余，Electron 和本轮 app-server 已关闭。固定镜像为 `sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53`，每轮校验容器内 JAR、管理端构建、原生实现及挂载夹具与该轮封存一致。

## 失败与验证边界

- [前三轮原失败分析](../../management/testing/results/litellm-l16-provider-recovery-20261104-evidence/rounds-1-3-analysis.md)：单次目录刷新、过早将业务停用等同原生拒绝、在轮询中直接断言异步 409，均仅修正夹具，不改业务规则。第 1 轮缺少目录 HTTP 细项，不把该轮确切原因写成已证明。
- 最终夹具 TypeScript 检查、定向 lint、Python 语法和新增夹具格式检查通过；初始类型错误及修正记录保留。增量仅为隔离测试和文档，没有重跑未受影响的 Goal/steer、压缩、Git 或完整桌面基线。
- 四个相关本地 Java 编译类与 JAR 内类一致，另存时间及 SHA 观测；该观察不冒充全量 Java 源码可复现构建证明。

## 正式验收及剩余项

本轮使用测试企业许可和本地合成上游，不证明真实许可、供应商费用/CNY、多 worker 凭据传播、多实例或正式部署。复杂历史回退仍延期；完整更新/启停故障矩阵仍未全验。历史初始 HTTP 400 的助手退出/超时原始触发、企业网页搜索边界、完整 AC-05 和真实 R01–R06 仍按[当前范围](litellm-native-current-scope.md)及[实施计划](litellm-a04-implementation-plan.md)保留，未将本轮受控 400 代入原失败。

全部原有暂存、未暂存、未跟踪内容及旧证据保留；本轮没有 reset、clean、stage 或 commit。最终差异、构建一致性和证据 SHA 清单见证据目录。

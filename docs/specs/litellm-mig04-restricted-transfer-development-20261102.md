# MIG-04 原 Key 收窄后最终迁移失败与恢复（2026-11-02）

## 当前结论

验证增量已交付；本机第 1 轮 1 项双客户端选定整组同次通过，正式验收未执行。结果见[机器报告](../../management/testing/results/litellm-mig04-restricted-transfer-20261102.json)，[原始证据](../../management/testing/results/litellm-mig04-restricted-transfer-20261102-evidence/)。前批正常、部分失败、未知回执和不相交模型调岗仍按各批原范围解释。

## 开发范围

复用现有双 Electron/固定 app-server 及实际 Java/LiteLLM/Hook 整组场景；只扩测试，不修改生产同步、API、表、SQL、后台任务或模型客户端。现有故障边界增加指定 FINAL 阶段拒绝，保留默认 ALL 行为；收窄写入实际调用原生 `/key/update`，仅最终写入在测试传输边界返回完整 403，生产原结果跟踪负责分类。它证明受控故障处理，不代表 LiteLLM 自发产生该错误。

新增场景让两把 Key 从只含主模型的 Team 调往只含另一模型的 Team，第二把在收窄成功后最终更新失败。核对两会话仍有效，两把原 Key 身份、秘密和各自期限保持；一个已迁移，一个仍在原 Team 且模型为空/阻断。原生认证应阻断已到网关的待发请求且不发上游，页面显示未完成，刷新及观察不重写。两个 Team 的已存在成员保持，未新增删除流程。

之后再次普通调岗改变最新期望 Team/模型，旧失败编号只保留原结果；管理员经现有页面核对并重试，仅未匹配 Key 新增最终更新，按最新授权恢复。两个固定 app-server 实际继续推理；不用 Hook 模型补检、强退或替换 Key。该范围沿用[已确认业务规则](litellm-integration-business-logic-review-20261028.md#58-组织授权变更及同步失败重试2026-10-30-已确认)，不是新业务决定。

## 本机与正式边界

测试类型及 lint 两轮均通过，Python AST 通过；本机第 1 轮 1 项通过（556.9 秒）：第二把 Key 的收窄为真实原生 200，最终更新受控 403；页面显示 2 会话/1 匹配/1 待重试，阻断请求原生认证拒绝且零上游，登录保持。刷新并观察 6.5 秒不重发；最新调岗再次失败后，经实际页面只为剩余 Key 新增一次 200，旧失败编号不变，两个 app-server 继续成功；原构建未改，不重复后端/应用或 Desktop 全量基线。实际运行只使用合成上游/价格及模拟许可，无付费供应商调用，不证明 CNY 或正式许可。正式验收未执行；真实超时/进程重启/多实例、完整安全撤销、成员按需清理和完整新链仍待验，不将本批未提前删成员等同于已验成员删除。

同次还回归原有普通/导入调岗、模型撤权、零授权与恢复、未知回执原结果查回和不相交模型迁移，不引用旧轮次拼接通过。1105 个源码与 68 个构建文件前后保持；实际运行 Jar、Key/Team 固定源码、策略和挂载故障夹具摘要均匹配封存。原有 28 个容器（8 个运行）的身份/镜像/状态保持，本批标签容器、网络及卷无残留；原暂存、未暂存、未跟踪修改和前批证据保留。

## 后续页面刷新缺口

本轮恢复后的截图仍显示调岗前的“有效模型集合”，同时会话同步面板已显示最新批次 2/2 匹配。源码核对表明 `SessionKeySyncStatus` 的刷新和人工重试只刷新同步状态；旁侧 `GrantPanel` 仅在主体变化或保存授权时重新读取，顶部“重新读取”也没有刷新该表。这是现有页面的刷新缺口，本批没有修改生产页面，也不把旁表显示为最新算作已验收。原始截图见[恢复页面](../../management/testing/results/litellm-mig04-restricted-transfer-20261102-evidence/browser-round1/e2e-desktop-native-session-7fe6a-ate-and-administrator-retry-chromium/restricted-final-recovered.png)。下一增量修复既有页面刷新闭环，复用现有授权读取接口，不改变同步和原 Key 规则。

## 封存检查异常

最终收口首次因 `git diff --cached --binary` 输出摘要与基线不符而失败，保留[失败记录](../../management/testing/results/litellm-mig04-restricted-transfer-20261102-evidence/staged-diff-check-first-failure.json)。原始及当前暂存条目逐字节一致；在独立临时索引重建原始条目后，其差异输出也与当前索引逐字节一致，见[复核](../../management/testing/results/litellm-mig04-restricted-transfer-20261102-evidence/staged-index-reconstruction-check.json)。历史输出摘要变化原因尚未确定，不把首次失败改记通过；暂存内容保留依据为原始条目及重建复核，未替换仓库索引。

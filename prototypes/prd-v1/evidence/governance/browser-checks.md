# A08–A11 浏览器走查

2026-10-06。目标：`http://127.0.0.1:4187`，Chrome，视口 1680×764。数据均来自浏览器内存中的公开合成样本；刷新重置。主要入口为 `#A08`、`#A09/TASK-M9`、`#A10/EV-M9-4`、`#A11/REV-Q`。

| 页面与操作 | 可观察结果 | 截图 |
| --- | --- | --- |
| A08 验证固定业务及合并样例，DEV-2 加载失败 | 7 项样例实际裁决与期望一致；客户端失败独立保留版本及理由 | [验证及加载失败](a08-validation-and-load-failure.jpg) |
| A08 注入重复 ruleId | 显示 `DUPLICATE_RULE_ID`；样例差异可见；发布入口禁用 | [重复规则阻断](a08-duplicate-rule-blocked.jpg) |
| A08 增加合法多规则命中 | `MERGE-ALLOW-3` 与 `OUTSIDE-DENY` 都保留，合并裁决为 DENY，7 项通过 | [合法合并](a08-legal-merge.jpg) |
| A08 选择 POL-12 | 显示只读规则、限额和发布时间；以该版本建草稿后须重新验证 | [已发布快照](a08-immutable-version-readonly.jpg) |
| A08 修改名称后离开 | 显示保留修改弹层；继续编辑保留输入，保存后正常进入 A09 | [未保存提示](a08-unsaved-navigation-guard.jpg) |
| A09 TASK-M9 | 明示来源序号缺 3；裁决 ALLOW 与实际结果未知分别显示；未关联历史事件不拼接 | [采集缺口](a09-trace-gap.jpg) |
| A09 SLO 默认关闭、p95 草稿预览 | 目标可保存为 1000ms；0/10 样本显示无样本，p95 没有比例错误预算 | [默认关闭](a09-slo-disabled.jpg)、[p95 无样本](a09-p95-zero-samples.jpg) |
| A10 未知事件填写“已处理”备注并追加记录 | 追加历史成功；执行结果仍未知；缺停止证据及授权限制，完成按钮持续禁用 | [追加前](a10-unknown-cannot-close.jpg)、[追加后](a10-record-does-not-change-result.jpg) |
| A11 COMPLETE + PENDING | 正文可读且下载可用，归档状态不掩盖已可靠保存内容 | [待归档可读](a11-complete-pending-readable.jpg) |
| A11 主存储归档失败 | 完整性仍完整、归档仍待归档，可靠暂存正文继续可读 | [归档失败](a11-archive-failure-still-readable.jpg) |
| A11 当前片段读取失败后重试 | 保存完整性与归档状态保持；当前下载暂禁，重试恢复正文 | [读取失败](a11-read-error-preserves-integrity.jpg) |
| A11 仅响应未保存 | 请求仍可读；请求下载范围可选；响应及双侧下载选项禁用 | [单侧下载](a11-request-only-download.jpg) |
| A11 使打开记录到期 | 已打开正文立即清空，请求与响应均过期，下载禁用，元数据保留 | [到期清除](a11-expiry-clears-open-body.jpg) |
| A11 可靠保存容量不足 | 显示新模型请求接纳受限及诊断入口 | [容量限制](a11-capacity-limits-new-requests.jpg) |
| A11 切部门角色及直接访问记录 URL | 离开正文页；直接访问显示无权访问，正文、原始内容及下载入口均不存在 | [部门拒绝](a11-department-direct-access-denied.jpg) |

下载实物：通过 REV-P 的请求侧生成并保存 `/Users/nallylin/Downloads/REV-P-request-网关记录.txt`。回读内容仅含请求正文及 `COMPLETE / ARCHIVED` 标识，无响应正文。浏览器下载事件监听超时，但文件已实际落盘并回读。

控制台：最终代码冷启动、编辑名称、保存并离开后，Chrome error/warn 记录为空。持续热更新的旧测试 tab 曾出现一次 React effect 依赖数组大小变化提示；冷启动未复现。

验证范围：策略实际发布及 POL-13 目标/当前版本分离由根代理另行浏览器验收；DEV-1 加载失败按钮沿已有 `LOAD_POLICY {fail:true}`，跨员工端阻断及恢复由根代理接续。SLO 启用后的样本不足/失鲜/达标状态由状态测试及根代理补充，本记录不将这些状态标作子代理浏览器已通过。

最后构建：`npm run build` 通过（39 modules）。仅有产物大小超过 Vite 默认建议阈值的构建提示。

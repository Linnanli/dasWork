# Prototype Instructions

Run the local server yourself and open the preview in the browser available to this environment. Do not give the user server-start instructions when you can run it.

Before making substantial visual changes, use the Product Design plugin's `get-context` skill when the visual source is unclear or no longer matches the current goal. When the user gives durable prototype-specific design feedback, preferences, or decisions, record them in `AGENTS.md`.

When implementing from a selected generated mock, treat that image as the source of truth for layout, component anatomy, density, spacing, color, typography, visible content, and hierarchy.

Build app UI in `src/`. Keep `.openai/hosting.json`, `worker/index.js`, `scripts/prepare-sites-build.mjs`, and `tests/sites-worker.test.mjs` intact so the same local prototype can be handed to Sites. Before a Sites handoff, run `npm run build` and `npm run test:sites`; the build must leave `dist/client/index.html`, `dist/server/index.js`, and `dist/.openai/hosting.json`.

Keep only the current linked prototype. The user requested removal of the old standalone F01/F02 demo and its entry. Preserve shared report generation, F01/F02 business requirements, and historical acceptance evidence.

管理端顶部使用一级业务分组，鼠标移入展开二级页面菜单，移出关闭；支持键盘及触屏点击展开。不要恢复常驻二级导航栏。按角色过滤菜单；人员详情从人员列表进入。

用户反馈当前顶部菜单不够美观，要求使用 Product Design 做局部视觉调整。2026-10-06 已选择第一张方案，并要求缩小一级菜单间距：保持灰白企业管理风格，一级菜单靠左紧凑排列，间距 6px；使用浅灰圆角选中态、圆角悬浮二级面板和一致的线性图标。选择及修订图记录在 `evidence/menu-polish-options.json`。只精修菜单，不改页面主体。

2026-10-06 用户通过浏览器注释要求提升正文密度：删除管理端导航下方全局“截至 … · 演示”时间条；所有普通页面移除可见的大标题、描述和面包屑介绍区，不保留空白占位。原标题里的操作按钮、状态标记改为紧凑操作行，保留业务区块标题、任务身份、表单标签及权限/错误提示。屏幕阅读器可保留不占布局的页面名称。此反馈覆盖上一轮仅精修菜单的范围限制；已选菜单样式继续保留。

2026-10-06 用户要求组织人员左侧必须为多级部门树，支持展开/收起和点击筛选；新增、编辑员工及管理端同类数据表单统一使用弹窗，列表/详情保留只读摘要。弹窗预填目标对象，保留权限、校验、版本冲突和影响预览；取消、关闭和 Esc 有未保存保护，成功关闭刷新、失败保留输入，关闭后恢复焦点。长表单内滚动，不嵌套编辑弹窗。同步维护原 PRD Page 和 docs/product/v1.0/ 的规格及 M15 验收。沿用已有灰白样式、紧凑导航与正文密度。

## 2026-10-06 系统设置导航与页签

- “系统设置”是顶部独立一级入口，直接进入 A14，不带下拉箭头，不再归属“企业基础”。其余六个分组继续使用原悬浮二级菜单。仅企业管理员显示，直接访问权限校验保持。
- A14 名称统一“系统设置”，以 Tabs 切换会话与保留、来源与观测入口、管理日志、恢复状态；恢复业务及门禁保留。使用深色文字和下划线选中态、ARIA 关联与手动键盘激活；窄窗口页签在自身容器横向滚动。设置编辑继续使用弹窗。

## 2026-10-06 人员模型使用统计与快捷禁用

- A03 新增“模型使用统计”页签，固定当前详情人员。以紧凑指标卡、可切换每日趋势、模型分布、结果分布及模型/请求表呈现请求、尝试/重试、Token、费用、成功率和有样本数的成功 P95；按日期/模型/结果筛选，图表提供可键盘操作的数据表/筛选等价入口。
- 统计同时按人员与历史部门快照限制权限。缺用量/费用/耗时显示未知，不填零或推测；缓存/推理属于输入/输出子集，不重复累计。合成图表样本必须显式开启并标记，仅影响本页只读统计。
- A02 在编辑旁提供快捷禁用，与 A03 共用目标/原因/账号确认及影响弹窗。保留版本冲突输入、最后管理员保护、重复操作幂等、任务撤销和未知费用合同；成功更新原列表并保留筛选，部门管理员只读。同步原 PRD Page 和 v1.0 文档，补充 M16。

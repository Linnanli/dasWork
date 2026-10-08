# 管理项目边界

- `frontend/` 为官方 RuoYi React 管理端；`backend/` 为 RuoYi-Vue-Plus Java 后端，主数据库只使用 PostgreSQL。
- 上游来源与固定提交记录在 `upstream.json`。保留开源许可，升级时记录提交和本地改动。
- 业务规则以 `../docs/product/v1.0/prd.md` 及附件为准；上游演示账号、角色和部门不代表 PRD 已实现。
- AI 网关选型待后续调研。不得把 Snail-AI、Spring AI 或新 LLM client 接入现有桌面推理链。
- 桌面推理仍经 Codex app server；任何桌面能力遵守根目录 AGENTS.md 的 Main/preload/client 边界。
- 用户已确定 PostgreSQL；不得恢复 MySQL 默认驱动或引入双主数据库。
- 不将模拟授权、预算、扫描或治理结果作为生产接口。新增真实业务模块后补充相应验证。


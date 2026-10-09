# 管理项目边界

- `frontend/` 为官方 RuoYi React 管理端；`backend/` 为 RuoYi-Vue-Plus Java 后端，主数据库只使用 PostgreSQL。
- 上游来源与固定提交记录在 `upstream.json`。保留开源许可，升级时记录提交和本地改动。
- 业务规则以 `../docs/product/v1.0/prd.md` 及附件为准；上游演示账号、角色和部门不代表 PRD 已实现。
- AI 网关选型待后续调研。不得把 Snail-AI、Spring AI 或新 LLM client 接入现有桌面推理链。
- 桌面推理仍经 Codex app server；任何桌面能力遵守根目录 AGENTS.md 的 Main/preload/client 边界。
- 用户已确定 PostgreSQL；不得恢复 MySQL 默认驱动或引入双主数据库。
- 不将模拟授权、预算、扫描或治理结果作为生产接口。新增真实业务模块后补充相应验证。

## 开发技能

- 修改管理端后端 CRUD、查询、权限、公共模块或配套 React 页面、API、类型时，先读取项目内的 [ruoyi-plus-ai-coding 技能](../.agents/skills/ruoyi-plus-ai-coding/SKILL.md)。技能来自官方 RuoYi-Vue-Plus `6.X` 分支，使用时以 `upstream.json` 固定版本和本项目真实代码为准。
- 按任务读取对应参考：后端用 [backend.md](../.agents/skills/ruoyi-plus-ai-coding/references/backend.md)，前端用 [frontend.md](../.agents/skills/ruoyi-plus-ai-coding/references/frontend.md)；需要调用示例时再读 [examples.md](../.agents/skills/ruoyi-plus-ai-coding/references/examples.md)。
- 技能中的 `ruoyi-admin/`、`ruoyi-common/`、`ruoyi-modules/` 等后端路径相对本目录的 `backend/`；前端 `src/` 路径相对 `frontend/`。生成器模板位于 `backend/ruoyi-modules/ruoyi-gen/src/main/resources/fm/`，当前前端使用 React 模板和已有 React 页面约定。
- 技能用于管理端开发，执行时同时遵守本文件的 PostgreSQL、PRD 和桌面推理边界。

## 自动化测试

- 业务用例使用 JUnit 5/Mockito、Testcontainers 集成测试及项目内 Playwright Test；命令和隔离环境见 [测试说明](testing/README.md)。不要新增依赖 Codex 缓存路径、固定共享数据库或私有登录交接文件的测试脚本。
- 后端单元测试默认启用；真实服务集成验证运行 `./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify`。前端运行 `pnpm test:typecheck`、`pnpm test`，同时保留原 `pnpm lint` 和生产构建检查。
- 部署、迁移和恢复操作留在 `scripts/`；不要为测试改变生产业务规则、生产迁移或恢复包发布指纹。

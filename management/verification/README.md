# 项目初始化验证

日期：2026-10-07。仅记录本次实际执行的结果，不代表 PRD 业务已经实现。

## 已通过

- 使用 Node.js 22.23.2 和 pnpm 10.34.5 执行 `pnpm install --frozen-lockfile`，上游锁文件未改变。
- `pnpm lint`：oxlint、Umi 配置生成和 TypeScript `tsc --noEmit` 通过。
- `pnpm build:prod`：生成生产静态资源。上游依赖仍有 PURE 注释位置及 glob `as` 弃用提示，不影响本次构建。
- `docker compose --env-file .env config --quiet`：服务、变量、卷挂载与 Compose 语法通过。
- `bash -n scripts/init-env.sh`，环境文件创建、重复执行保持原文件、权限 `0600` 检查通过。
- 40 个 Maven POM 的 XML 解析通过；应用入口使用 PostgreSQL JDBC，不包含 MySQL JDBC 和已停用模块的直接依赖。
- 开发/生产前端统一 `/api` 代理及关闭自定义报文加密；默认后端 profile 为 `management`。
- 登录页入口默认不显示注册和第三方登录，不自动填入演示账号密码；改动后重新执行 lint、类型检查与生产构建。
- 上游源文件完整性核对：后端 894 个、前端 330 个文件均保留；README 原件改名为 `UPSTREAM-README.md`，许可与提交已记录。

## 后端构建

使用临时 Temurin Java 21 和 Maven Wrapper 3.9.12 构建 `ruoyi-admin` 及其依赖模块。首次初始化使用临时 Maven Central settings，但没有将其应用到 Docker，用户构建因此再次遇到华为镜像超时。

2026-10-07 修复：新增项目级 `.mvn/settings.xml` 和 `.mvn/maven.config`，本机和 Docker 自动统一使用 Maven Central；POM 的仓库 URL 同步修改。排除多数据源组件传递引入的 Oracle UCP starter 和 UCP 连接池。Docker 增加 BuildKit Maven 缓存。未修改用户全局 Maven 配置。

本轮实际命令：`./mvnw -B -ntp -Pdev -pl ruoyi-admin -am -Dmaven.repo.local=/private/tmp/dascowork-m2 -DskipTests package`，不再传入临时 settings。

结果：25 个模块全部成功，生成 `backend/ruoyi-admin/target/ruoyi-admin.jar`。Maven 摘要见 [backend-build-summary.txt](backend-build-summary.txt)。可执行 JAR 包含 PostgreSQL JDBC 和 Hikari，未包含 Oracle UCP 或 MySQL 驱动；初始化阶段已检查默认 `management` 配置、运行时秘密占位符与扩展模块排除结果。

## Docker 构建和实际联测

- `docker compose build backend` 成功，容器内 25 个 Maven 模块全部成功，Maven 用时 7 分 9 秒。
- `docker compose up -d --no-build` 成功，前后端运行；PostgreSQL 和 Redis 均为 healthy。
- 本机 8080 已被现有 Nacos 占用，保留该服务，将工作区 `.env` 中的 `MANAGEMENT_PORT` 改为 18080；管理端仍使用 8000。
- 全新 PostgreSQL 数据卷执行两段初始化 SQL 成功，PostgreSQL 17.11 中有 24 张 public 表；密码登录、关闭注册和 OSS 示例凭据清理均符合覆盖脚本。
- 前端 `/` 返回 HTTP 200；经 Nginx `/api` 代理的 `/auth/code` 成功返回验证码图片。
- 开发管理员 `/auth/login`、`/system/user/getInfo` 和 `/auth/logout` 全部成功。冒烟测试从本地 Redis 读取测试验证码答案，服务端验证码校验始终开启；访问令牌只在内存中使用，未输出或保存。
- 无 Basic 凭据访问 `/api/actuator/health` 返回业务码 401；本轮未完成认证后的 Actuator 健康检查。
- 项目设置及 POM XML 解析、Compose 配置检查、改动的 `git diff --check` 通过。

## 未验证

当前基础部署和登录已经验证，以下事项仍待后续联测：

- 数据库备份恢复。
- 账号/组织/角色/菜单的完整增删改查、数据范围及 SSE 推送。
- Actuator 的独立 Basic 凭据配置及认证健康检查。
- React 分支与后端固定版本的完整接口兼容。
- 实际 S3 文件上传；本次未部署对象存储。

本次后端打包跳过测试，不计为测试通过。尚未执行 Maven `verify`、PRD 业务合同测试或生产部署验证。桌面源码未修改，未运行桌面回归检查。

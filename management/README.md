# dasCowork 企业管理项目

采用官方 React 管理端、RuoYi-Vue-Plus Java 后端和 PostgreSQL。AI 网关后续单独调研，本次不加入模型调用服务或真实 Provider 凭据。

当前基础栈为 React 19、TypeScript、Umi 4、Ant Design 6；Java 21、Spring Boot 4.1、MyBatis-Plus、Sa-Token；本地部署使用 PostgreSQL 17 和 Redis 7.4。

## 项目结构与来源

- `frontend/`：官方 `plus-ui` 的 `6.X-React` 分支，包含登录、用户、组织、角色、菜单、文件和日志等管理页面。
- `backend/`：RuoYi-Vue-Plus `v6.0.0`，保留上游完整工程源码；应用入口默认使用 `management` 配置和 PostgreSQL 驱动。
- `database/`：新开发数据库的初始化覆盖；上游 SQL 原件保留。
- `compose.yml`：PostgreSQL、Redis、Java 后端和 React 静态前端的本地部署。
- `upstream.json`：来源、固定提交和选型记录。两端版本号均为 6.0.0，前端含后续分支修复；接口兼容仍需真实联测。

后端应用入口不引入上游 Snail-AI、MCP、Demo、工作流和任务模块；对应源码仍保留。开发代码生成器保留。账号、组织、权限、Excel、OSS、日志、Redis 等基础继续复用。文件上传须先配置实际 S3 对象存储；本次没有部署对象存储。

上游 `application-dev.yml` 和 `application-prod.yml` 作为参考原件保留；本项目运行时统一使用 `management` 配置，生产配置在正式部署阶段另行完善。

上游说明见 `backend/UPSTREAM-README.md` 和 `frontend/UPSTREAM-README.md`。后端 MIT 许可保留于 `backend/LICENSE`，前端许可与来源见 `THIRD-PARTY-NOTICES.md`。

## 使用 Docker 启动

需要已运行的 Docker Engine / Docker Desktop 和 Compose v2。在本目录执行：

```bash
./scripts/init-env.sh
docker compose up -d --build
docker compose logs -f backend
```

管理端：`http://127.0.0.1:8000`。后端：`http://127.0.0.1:8080`。PostgreSQL 本机端口 15432；Redis 16379。端口只绑定本机回环地址。这是开发环境，尚非生产交付配置。

如端口已被其他服务占用，修改 `.env` 的 `MANAGEMENT_PORT` 后重新执行 `docker compose up -d`。当前工作区因 Nacos 占用 8080，已将本地后端映射改为 18080，管理端仍为 8000；容器内部后端和 Nginx 代理仍使用 8080。本机前端开发时可运行 `MANAGEMENT_BACKEND_URL=http://127.0.0.1:18080 pnpm dev` 来匹配该端口。

首次数据库初始化沿用上游演示账号 `admin / admin123`，首次登录后修改密码。上游演示角色、部门及用户仅用于框架接入验证，不代表 PRD 的三角色、开通和首次改密合同已实现。生产交付必须另行实现受控初始管理员创建，不能沿用该演示初始化。

停止且保留数据库：`docker compose down`。初始化脚本只在全新数据卷运行；已有数据库须显式执行迁移，不会通过重启自动升级。不要删除数据卷来升级数据库。

## 本机开发

需要 Java 21、Node.js >= 20.19、pnpm 10.34.5；后端自带 Maven Wrapper。

从 `backend/` 根目录运行 Maven；`.mvn/maven.config` 自动加载项目级 `.mvn/settings.xml`，本机与 Docker 都使用 Maven Central，不依赖临时文件或用户全局镜像配置。Docker 使用 BuildKit 缓存 Maven 依赖，失败后重试可复用已下载内容。PostgreSQL 工程已排除多数据源组件传递引入的 Oracle UCP 依赖。

```bash
./scripts/init-env.sh
docker compose up -d postgres redis
set -a
. ./.env
set +a
cd backend
./mvnw -Pdev -pl ruoyi-admin -am -DskipTests package
java -jar ruoyi-admin/target/ruoyi-admin.jar --spring.profiles.active=management
```

另开终端：

```bash
cd management/frontend
pnpm install --frozen-lockfile
pnpm dev
```

前端 `/api` 开发代理默认指向 `http://127.0.0.1:8080`，可用 `MANAGEMENT_BACKEND_URL` 覆盖。前后端一致关闭上游自定义报文加密；交付环境须配置 HTTPS。敏感凭据只放 `.env` 或部署秘密存储，不填入 `VITE_*` 变量。

登录页默认隐藏注册及第三方登录入口，不自动填入演示密码。前端入口开关只控制显示；注册已由数据库配置关闭，PC 客户端的服务端登录授权类型仅保留 `password`。后续启用其他方式须同时完成服务端配置及对应业务验证。

## 验证

```bash
cd management/frontend
pnpm lint
pnpm build:prod
```

```bash
cd management/backend
./mvnw -Pdev -pl ruoyi-admin -am -Dmaven.test.skip=false verify
```

运行集成验证时确认：验证码与登录、账号与部门查询、角色与菜单权限、数据范围、消息推送、PostgreSQL 初始化和恢复。详细已执行结果见 `verification/README.md`。Compose 构建跳过单元测试，不替代 `verify`。

## 后续开发范围

按 `../docs/product/v1.0/prd.md` 和研发交接附件推进账号合同、企业模型授权、预算账本、策略与治理、制品分发及审查运营。现有 React 原型保留在 `../prototypes/prd-v1/`，迁移时依页面合同接真实接口，不能把合成数据直接当生产实现。

AI 网关先调研成熟项目，再验证 Codex app server 所需协议、流式及工具调用合同。数据库是账本权威；Redis 只作辅助。桌面推理仍由 Codex app server 执行。

```mermaid
flowchart LR
  Browser[React 管理端] --> Proxy[Nginx /api 代理]
  Proxy --> Java[RuoYi-Vue-Plus Java 后端]
  Java --> PG[(PostgreSQL)]
  Java --> Redis[(Redis)]
  Desktop[Electron Main] --> Server[Codex app server]
```

图中管理后台是本次创建的工程；桌面执行链是已有工程。桌面与后台的企业业务接口、AI 管理模块及未来模型网关尚未接入。

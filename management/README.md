# DasWork 企业管理项目

当前部署包含 React 管理端、RuoYi-Vue-Plus Java 后端、单个 LiteLLM 社区版 1.109.1 网关及所需存储。新环境使用独立的 Compose 项目与数据卷。[单机部署](../deployments/daswork/README.md)

Java 管理企业身份、组织授权和会话 Virtual Key 的生命周期。LiteLLM 管理模型、供应商凭据、请求鉴权、计费、预算和费用记录。桌面模型请求由 Codex app server 经 Nginx 的 Responses 入口发送给 LiteLLM。固定版本的官方授权镜像用于行为对照。[LiteLLM 接入架构](../docs/specs/litellm-integration-architecture.md) · [社区运行时构建](litellm-runtime/README.md)

A04 模型管理与页面合同见[详细设计](../docs/specs/litellm-a04-detailed-design.md)。早期接口采用记录见[历史映射](../docs/specs/litellm-a04-feature-api-mapping.md)。

2026-10-12 的旧模型管理方案、构建与测试证据保存在[历史 M1 交付记录](releases/enterprise-ai-m1-20261012.json)。

当前基础栈为 React 19、TypeScript、Umi 4、Ant Design 6；Java 21、Spring Boot 4.1、MyBatis-Plus、Sa-Token；本地部署使用 PostgreSQL 17 和 Redis 7.4。

## 项目结构与来源

- `frontend/`：官方 `plus-ui` 的 `6.X-React` 分支，包含登录、用户、组织、角色、菜单、文件和日志等管理页面。
- `backend/`：RuoYi-Vue-Plus `v6.0.0`，保留上游完整工程源码；应用入口默认使用 `management` 配置和 PostgreSQL 驱动。
- `database/`：新开发数据库的初始化覆盖；上游 SQL 原件保留。
- `../deployments/daswork/`：当前系统唯一的产品部署定义、初始化、构建和运维入口。
- `testing/`：叠加产品定义的隔离测试配置；`template-reference/` 仅保留上游模板验证参考。
- `upstream.json`：来源、固定提交和选型记录。两端版本号均为 6.0.0，前端含后续分支修复；接口兼容仍需真实联测。

后端应用入口不引入上游 Snail-AI、MCP、Demo、工作流和任务模块；对应源码仍保留。开发代码生成器保留。账号、组织、权限、Excel、OSS、日志、Redis 等基础继续复用。文件上传须先配置实际 S3 对象存储；本次没有部署对象存储。

上游 `application-dev.yml` 和 `application-prod.yml` 作为参考原件保留；本项目运行时统一使用 `management` 配置，生产配置在正式部署阶段另行完善。

上游说明见 `backend/UPSTREAM-README.md` 和 `frontend/UPSTREAM-README.md`。后端 MIT 许可保留于 `backend/LICENSE`，前端许可与来源见 `THIRD-PARTY-NOTICES.md`。

## 启动当前系统

在仓库根目录执行：

```bash
./deployments/daswork/daswork init
./deployments/daswork/daswork build
./deployments/daswork/daswork up
```

默认管理入口为 `http://127.0.0.1:8002/admin/setup`，全新企业库没有演示账号。首位管理员初始化一次后入口关闭。停止并保留数据使用 `./deployments/daswork/daswork down`。配置、已有产物打包、迁移、恢复及单机服务器部署见[部署说明](../deployments/daswork/README.md)。

旧 `scripts/init-env.sh`、`init-enterprise-env.sh`、`enterprise-compose.sh` 和 `enterprise-native-compose.sh` 已停用并给出迁移提示，不再提供另一套启动方式。旧 `.env`、`.env.enterprise` 和旧卷保留，当前入口不会自动读取或接管它们。

已增加 `/enterprise/*` 业务服务与 `/admin/*` 页面：一次初始化、三种固定角色、独立管理范围、账号状态和版本校验、个人密码设置、单次凭据交付、组织人员详情和 XLSX 逐行导入（允许部分成功）。企业模式保留原模板菜单及字典、参数、岗位、公告、日志、在线用户、缓存、文件配置和代码生成等服务，企业管理员通过企业会话使用。人员、部门、角色写入统一走企业业务服务，命令结果及成功审计同事务提交。

企业页面沿用原 RuoYi 的 `BasicLayout`、导航、主题、页签及原用户、部门页面和完整表单。原搜索、导出、岗位、资料字段与快捷操作接入企业接口；详情与列表共用原用户表单。启用开关打开确认弹窗，删除为带版本与审计的逻辑删除，重置密码进入一次性凭据交付，角色使用固定三角色与独立范围。恢复原个人中心及正常会话自主改密。旧绕过业务校验的写入口仍关闭。导入按文件顺序逐行校验保存，错误行不影响成功行，批次及行结果可查询、重试不重复建号。企业会话受当前状态、认证版本和超时约束；SSE 使用请求头，不在 URL 传令牌。逐项保留、适配及未接入范围见[功能与验收说明](verification/README.md)。

V004 只补回固定上游版本的菜单，不覆盖现有菜单、不补演示账号或组织。未配置的对象存储仍须先配置；当前未编入或未启用的 AI、Demo、工作流、任务调度及 Admin 监控保留入口并明确显示未启用，不返回模拟结果。菜单及权限验证见 [功能与验收说明](verification/README.md)。

自动化回归使用 JUnit 5、Testcontainers 和项目内 Playwright Test，环境、测试数据和报告由框架管理，并接入 GitHub Actions。运行命令、报告和旧脚本迁移对应关系见 [测试说明](testing/README.md)。

导入默认关闭，须配置并实际验证容量后开启。W02 的一次性交付副本加密暂存于独立、不持久化的 Redis，普通结果、日志和审计不含密码或重置码。Provider 凭据使用 LiteLLM 原生管理；历史凭据卷不再挂载。接口约定见 [企业接口合同](enterprise-contract.md)；测试使用单独的验收数据库，不清空旧开发库。

## LiteLLM 原生接入与新安装基线

管理接口使用 `LITELLM_NATIVE_V1` 合同。价格表单读取后端发布的字段清单，该清单由社区网关使用的固定源码生成。写入确认和 worker 的实际读回分别展示。[原生 API 合同与验证](testing/native-source-contract/README.md#现行社区版合同)

桌面 V3 从 Java 读取会话与网关配置。历史请求查询及清理走独立的私网 `9443` mTLS，可按部署配置关闭。[网络与升级](../deployments/daswork/README.md#网络与升级)

新安装先应用通用的 V001 至 V008，再应用 V009 原生 AI 基线及后续迁移。迁移器会先核对版本与校验值，并拒绝旧开发期 AI 历史。旧实现的范围及迁移依据见[分支拆分记录](../docs/specs/litellm-native-branch-extraction.md)。

## 本机开发

需要 Java 21、Node.js >= 20.19、pnpm 10.34.5；后端自带 Maven Wrapper。

从 `backend/` 根目录运行 Maven；`.mvn/maven.config` 自动加载项目级 `.mvn/settings.xml`，本机与 Docker 都使用 Maven Central，不依赖临时文件或用户全局镜像配置。Docker 使用 BuildKit 缓存 Maven 依赖，失败后重试可复用已下载内容。PostgreSQL 工程已排除多数据源组件传递引入的 Oracle UCP 依赖。

后端源码构建：

```bash
cd management/backend
./mvnw -B -ntp -Pdev -pl ruoyi-admin -am -DskipTests package
```

前端开发在 `management/frontend` 运行 `pnpm install --frozen-lockfile`、`pnpm dev`。前端开发代理可用 `MANAGEMENT_BACKEND_URL=http://127.0.0.1:8002/api` 指向运行中的产品入口。独立后端和数据库联调使用 [testing](testing/README.md) 的隔离夹具，避免复用旧演示库。

登录页默认隐藏注册及第三方登录入口，不自动填入演示密码。前端入口开关只控制显示；注册已由数据库配置关闭，PC 客户端的服务端登录授权类型仅保留 `password`。后续启用其他方式须同时完成服务端配置及对应业务验证。

## 验证

```bash
cd management/frontend
pnpm lint
pnpm test:typecheck
pnpm test:unit
pnpm build:prod
```

```bash
cd management/backend
./mvnw -Pdev,gen,integration-tests -pl ruoyi-admin -am -Dmaven.test.skip=false -DskipTests=false verify
```

运行集成验证时确认：验证码与登录、账号与部门查询、角色与菜单权限、数据范围、消息推送、PostgreSQL 初始化和恢复。详细已执行结果见 `verification/README.md`。Compose 构建跳过单元测试，不替代 `verify`。

## 后续开发范围

部署范围和各阶段验收状态见[现行产品范围](../docs/specs/litellm-native-current-scope.md)与[社区版执行及验收记录](../docs/specs/litellm-enterprise-license-free-execution-plan-20261127.md)。

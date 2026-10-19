# DasWork 企业管理项目

采用官方 React 管理端、RuoYi-Vue-Plus Java 后端和 PostgreSQL。2026-10-14 已确定优先使用 LiteLLM 开源版的原生模型/Provider 凭据管理、Virtual Key、费用记录和预算执行，Java 保留企业身份/组织授权、任务与薄适配，不再扩展自研计价/金额账本和按模型配置包/容器发布。决策见 [原生能力 ADR](../docs/adr/2026-10-14-litellm-oss-native-capabilities.md)，职责与产品差异见 [LiteLLM 接入架构](../docs/specs/litellm-integration-architecture.md)。代码迁移及本方案真实验收尚未完成，桌面推理继续经过 Codex app-server，本次文档不执行部署或模型调用。

A04 模型管理的页面参考、原生 API、1.104.2 与当前源码差异见 [LiteLLM A04 功能与接口映射](../docs/specs/litellm-a04-feature-api-mapping.md)。行为合同见 [A04 页面与接口详细设计](../docs/specs/litellm-a04-detailed-design.md)；M1 配置管理已实现并通过隔离联调，在线检查、发布与员工调用按后续阶段实施。

A04 的任务依赖与验收归属见 [A04 实施任务与顺序](../docs/specs/litellm-a04-implementation-plan.md)。M1（T02–T07）旧目标已完成：独立命令摘要、操作/预览、Provider/模型/价格草稿、授权与停用控制、独立加密持久卷、恢复与孤儿核对，以及 `/admin/models` 三页签和真实 API。新增迁移为 V008–V015。完整后端回归通过 126 项单元（另有 1 项原有跳过）与 122 项真实集成；前端 24 项单元、类型/lint/生产构建通过，65 项 API/浏览器用例分批去重后全部覆盖通过，含两层轮换、备份恢复、宿主启动和 W02 回归。构建、各批证据及范围保存在 [M1 交付记录](releases/enterprise-ai-m1-20261012.json)，不改记为原生秘密/费用链已通过。现有部署实例未升级；在线检查、激活及真实 dispatch 依赖调整后的 T08–T13/X01–X03，控制事件继续保留真实待处理状态。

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

旧开发部署保留上游演示账号 `admin / admin123`，仅用于模板验证。企业业务使用下述独立部署，不共用账号、数据库或 Redis。企业空库没有演示账号和示例组织，首位管理员由 `/admin/setup` 网页创建；初始化只成功一次，完成后入口关闭，不增加初始化口令。

停止且保留数据库：`docker compose down`。初始化脚本只在全新数据卷运行；已有数据库须显式执行迁移，不会通过重启自动升级。不要删除数据卷来升级数据库。

## 企业管理业务部署（W02）

```sh
bash scripts/init-enterprise-env.sh
bash scripts/enterprise-compose.sh up -d --build
```

网页默认 `http://127.0.0.1:8002`，后端 18081，PostgreSQL 15433，会话 Redis 16380。版本化迁移、私有配置、容量验证和本机管理员恢复步骤见 [企业部署说明](database/enterprise/README.md)。旧开发部署不会自动转换成企业部署；迁移器拒绝未纳入版本管理的已有数据库。

已增加 `/enterprise/*` 业务服务与 `/admin/*` 页面：一次初始化、三种固定角色、独立管理范围、账号状态和版本校验、个人密码设置、单次凭据交付、组织人员详情和 XLSX 逐行导入（允许部分成功）。企业模式保留原模板菜单及字典、参数、岗位、公告、日志、在线用户、缓存、文件配置和代码生成等服务，企业管理员通过企业会话使用。人员、部门、角色写入统一走企业业务服务，命令结果及成功审计同事务提交。

企业页面沿用原 RuoYi 的 `BasicLayout`、导航、主题、页签及原用户、部门页面和完整表单。原搜索、导出、岗位、资料字段与快捷操作接入企业接口；详情与列表共用原用户表单。启用开关打开确认弹窗，删除为带版本与审计的逻辑删除，重置密码进入一次性凭据交付，角色使用固定三角色与独立范围。恢复原个人中心及正常会话自主改密。旧绕过业务校验的写入口仍关闭。导入按文件顺序逐行校验保存，错误行不影响成功行，批次及行结果可查询、重试不重复建号。企业会话受当前状态、认证版本和超时约束；SSE 使用请求头，不在 URL 传令牌。逐项保留、适配及未接入范围见[功能与验收说明](verification/README.md)。

V004 只补回固定上游版本的菜单，不覆盖现有菜单、不补演示账号或组织。未配置的对象存储仍须先配置；当前未编入或未启用的 AI、Demo、工作流、任务调度及 Admin 监控保留入口并明确显示未启用，不返回模拟结果。菜单及权限验证见 [功能与验收说明](verification/README.md)。

自动化回归使用 JUnit 5、Testcontainers 和项目内 Playwright Test，环境、测试数据和报告由框架管理，并接入 GitHub Actions。运行命令、报告和旧脚本迁移对应关系见 [测试说明](testing/README.md)。

导入默认关闭，须配置并实际验证容量后开启。W02 的一次性交付副本加密暂存于独立、不持久化的 Redis，普通结果、日志和审计不含密码或重置码。Provider 的版本化秘密使用下述独立加密持久卷。接口约定见 [企业接口合同](enterprise-contract.md)；测试使用单独的验收数据库，不清空旧开发库。

## Provider 持久凭据（T06）

Compose 为 backend 单独挂载 `enterprise-provider-secrets`，实际存储目录为卷内 `store/`，由当前后端 OS 用户创建并拥有，权限为 0700，文件为 0600。宿主运行须显式配置绝对路径 `ENTERPRISE_AI_SECRET_ROOT`，不接受符号链接、硬链接文件或其他用户可读的权限；改变运行 UID 前需停写并正确交接目录归属。未配置路径或密钥时凭据能力保持不可用，普通 W02 会话、命令及回执读取继续可用。

加密参数为 `ENTERPRISE_AI_SECRET_ENCRYPTION_KEY_ID`/`ENTERPRISE_AI_SECRET_ENCRYPTION_KEYS`，指纹参数为 `ENTERPRISE_AI_SECRET_FINGERPRINT_KEY_ID`/`ENTERPRISE_AI_SECRET_FINGERPRINT_KEYS`。密钥环格式同命令摘要的 `id:base64(raw bytes)`，多个条目用逗号分隔；AES 密钥恰为 32 字节，指纹密钥至少 32 字节。三种用途禁止复用密钥字节，密钥存放在卷之外的部署秘密供应中，不进入数据库、迁移或前端。新环境初始化脚本独立生成各用途密钥；已有私有环境文件不自动更新。轮换只改变新写入所用的当前 ID；历史加密和指纹密钥须随其引用及去重承诺保留，不能通过改写历史指纹完成轮换。

当前服务端存储端口已支持固定版本确认、加密备份和不可变记录合并恢复；P05/P08/P09 接入独立凭据服务和领域工作者。存储、确认与销毁 I/O 在 PG 短事务之外，销毁先落禁止新增引用的状态；受理后的同号重传验证原两层摘要并返回原 operation，卷不可读也不重新创建秘密。`/capabilities` 的 credentialReady 依据实际卷/当前密钥可用性，检查与激活仍未接入。

V014 将卷身份与维护历史持久化在 PG。正常写入前必须核对本地加密身份标记；已有登记的卷丢失或标记缺失时拒绝自动生成新身份。已有秘密元数据但尚无登记的历史卷也不自动绑定，须先停写并核对。停写取得文件锁以排空正在执行的卷操作，再提交 PG 屏障；其他进程的卷写入、秘密元数据、新映射及运行引用均被阻断。维护状态不会超时自动解除。

恢复须使用可信当前 PG 的销毁/待销毁引用清单，合并所有本地 tombstone；仅恢复一份旧 PG/卷备份不能证明未发生后续销毁。恢复写入前必须认证全部本地文件，并逐项核对 PG 中 AVAILABLE 及已受理 STAGED 的固定引用、版本和指纹元数据。旧备份缺少所需版本时保持停写；PG 身份允许恢复丢失的身份标记，但不允许换一个新卷身份。备份和独立历史密钥分别保管；已销毁标记阻止应用重新使用旧备份里的秘密，不能据此宣称其他历史备份副本已物理擦除。

运维命令入口为 `scripts/daswork-admin`，也可在挂载同一卷、获得部署配置的受控容器内执行 `EnterpriseSecretCli`。入口校验本机 root/sudo 身份，需要受控交互终端；目录及文件须由执行进程的同一 UID 拥有，当前 Compose 后端与 CLI 均使用 root。宿主运行须按实际 UID 交接目录，不能通过开放文件权限绕过检查。CLI 使用 `secret-maintenance` profile，不启动 HTTP 监听或后台工作者，输出仅含状态、固定编号、字段名或核对计数。修改命令要求输入原因并确认对应的维护/核对编号，成功事件记录实际 OS 操作人；停写和恢复写入与各自审计同事务提交。

`inventory`、`backup`、`backup-info`、`restore`、`resume` 另需携带 `--maintenance UUID --volume UUID`，均须使用停写返回的原编号与原卷身份。

| 命令 | 用途 |
| --- | --- |
| `secrets-status` | 只读 PG 卷身份、当前状态、版本与维护编号 |
| `secrets-pause --maintenance UUID` | 使用预先生成并保留的编号停写；同号查回原维护，已完成的编号不能重新停写 |
| `secrets-inventory [--cursor REF] [--limit 1..100]` | 分页认证文件，仅返回固定引用、Provider/版本、状态和字段名 |
| `secrets-backup --file ABSOLUTE_PATH` | 生成密封备份并返回固定 backupId；不覆盖已有文件，不隐式解除停写 |
| `secrets-backup-info --file ABSOLUTE_PATH` | 认证密封文件并查回 backupId；用于备份回执丢失，不替代完整恢复核对 |
| `secrets-restore --file ABSOLUTE_PATH --backup UUID` | 用当前 PG 销毁清单合并固定备份，完成后仍保持停写 |
| `secrets-resume` | 核对全部所需材料后提交 OPEN 与维护完成审计；同编号重传只查回原完成，不改变后续维护状态 |
| `secrets-reconcile --reconciliation UUID [--cursor REF] [--limit 1..100]` | 在 OPEN 卷上分页核对孤儿；只返回扫描、保护、销毁数量和下一游标；沿用 root/PTY 身份及原因/编号确认 |

流程为状态核对 → 固定编号停写 → 备份或恢复 → 核对材料 → 显式恢复写入。进程中断、文件/审计失败或所需版本缺失时，保留原编号并通过状态及密封备份查回核对，不自动重新停写或恢复写入。备份/恢复文件效果与后续 PG 审计分步完成，审计失败不能证明文件未写入；本操作不解除停写，备份 ID 可认证查回。

V015 为孤儿保留独立的不可变占用与销毁标记，不占用或改绑其他命令的 Provider 版本槽。核对器不使用年龄/TTL 授权删除；公共 claim、回执、受理/未知操作、当前指针、映射及未释放运行引用均受保护。短事务先核对原认证元数据、提交禁止重传/新增引用的占用和实际 OS 人员审计，再在事务外幂等销毁，最后提交完成审计。另一 PG writer 不能抢在占用后受理同一命令。

核对期间 PG 或卷不可用则停止，已提交的占用保持原销毁编号；失败后从原扫描游标重试本页，新核对编号也不能替换原销毁编号。只在一页成功后使用返回的下一游标；完成页中的旧 tombstone 不重复产生审计。维护停写时不运行孤儿清理，恢复写入后可继续；备份恢复也合并孤儿占用，并保留 PG 原销毁编号。仍有公共 claim 的未受理材料会持续保留，当前没有自动放弃命令或退役历史指纹的策略。

完整两层 HMAC 的 9 项真实 HTTP/CLI 轮换与维护检查已通过，保持原秘密引用和原操作回执；缺失历史密钥拒绝执行。原会话失效后，可由当前正常 Web 管理员提交新的恢复命令授权同一操作继续；服务端保存独立授权记录，保留原受理人，并在提交前复验会话和撤销事实。实际验收进度见 [A04 实施记录](../docs/specs/litellm-a04-implementation-plan.md)。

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
./mvnw -Pdev -pl ruoyi-admin -am -Dmaven.test.skip=false -DskipTests=false verify
```

运行集成验证时确认：验证码与登录、账号与部门查询、角色与菜单权限、数据范围、消息推送、PostgreSQL 初始化和恢复。详细已执行结果见 `verification/README.md`。Compose 构建跳过单元测试，不替代 `verify`。

## 后续开发范围

后续按 `../docs/product/v1.0/prd.md` 和研发交接附件推进桌面企业登录、企业模型授权、LiteLLM 原生预算/费用接入、策略与治理、制品分发及审查运营。原 D02 的部门层级、周期、币种及 UNKNOWN 等差异先验证原生覆盖，再明确产品边界，不用 Java 重写预算补齐。模型、费用和真实任务停止尚未接入，管理页面明确显示“未接入”。现有 React 原型保留在 `../prototypes/prd-v1/`，不能把合成数据直接当生产实现。

LiteLLM 是模型/凭据/费用/预算的原生执行与存储所有者，Java PG 是身份、业务命令/任务和正文索引的权威。Redis 在两侧按各自原生缓存、预算预占或受控交付用途配置，不能跨用途混用。下图为目标职责，原生迁移和完整推理链尚未验收；桌面推理仍由 Codex app server 执行。

```mermaid
flowchart LR
  Browser[React 管理端] --> Proxy[Nginx /api 代理]
  Proxy --> Java[RuoYi-Vue-Plus Java 后端]
  Java --> PG[(PostgreSQL)]
  Java --> Redis[(Redis)]
  Desktop[Electron Main] --> Server[Codex app server]
  Java -->|私有管理 API| Gateway[LiteLLM OSS]
  Server -->|受管模型请求| Gateway
  Gateway --> NativeDB[(LiteLLM DB 与 Redis)]
  Gateway --> Provider[模型 Provider]
```

已有工程和历史隔离证据按各自范围保留；图中的原生管理、费用/预算与真实受管推理必须按新方案完成后才能标记通过。

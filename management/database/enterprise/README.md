# 企业管理独立部署与迁移

> 文中报告与截图为本地产物，生成与保留规则见 [验收目录说明](../../verification/README.md)。

本目录只用于 `dascowork-enterprise` 独立部署。旧 `compose.yml`、`.env`、PostgreSQL 和 Redis 数据卷保持独立。首位企业管理员由 `/admin/setup` 网页创建，没有初始化口令。

## 创建与启动

在 `management/` 目录执行：

```sh
bash scripts/init-enterprise-env.sh
bash scripts/enterprise-compose.sh config --quiet
bash scripts/enterprise-compose.sh up -d --build
```

`.env.enterprise` 权限为 0600，已排除 Git；脚本不会打印密码或密钥。默认端口：后台 18081、网页 8002、PostgreSQL 15433、会话 Redis 16380、凭据 Redis 16381，均仅监听宿主回环地址。生产入口应由部署方配置 HTTPS 反向代理。

后端使用 `management,enterprise` 两个 profile 及独立镜像名。宿主后端默认不信任任何代理头；Compose 仅信任内部 `frontend` 服务，Nginx 覆盖 `X-Real-IP` 为实际连接地址。新 PostgreSQL 数据卷首次启动会执行本目录迁移；空库没有演示用户、部门或上游角色，只有固定三个业务角色和必要的框架元数据。

Web 初始化必须填写企业名称，在同一事务中创建企业根部门和首位管理员，并将管理员归属到根部门。企业有且只有一个根部门，可在“部门管理”中改名，不能删除、停用或移动；后续部门统一挂在它下面。新增人员必须选择存在且启用的主部门。V007 升级已初始化旧库时，补建名为“企业”的根部门并归拢原顶级部门；仅为尚无部门的首管理员补齐归属，保留已有有效归属、管理范围和删除历史。请先备份并暂停企业后端写入，完成迁移后部署对应版本的后端及前端。

默认禁止 XLSX 上传。`ENTERPRISE_IMPORT_MAX_BYTES`、`ENTERPRISE_IMPORT_MAX_ROWS` 是部署容量配置；只有容量实际验收后，才能在受控配置中将 `ENTERPRISE_IMPORT_VALIDATED` 设置为 `true`。当前生成配置为 10 MiB/5000 行，不代表该容量已经验收。

## 显式升级与校验

```sh
bash scripts/migrate-enterprise.sh
bash scripts/verify-enterprise-database.sh
```

迁移文件按版本顺序执行，每份迁移及其 SHA-256 记录在同一事务内提交。已经执行的迁移不得编辑，应新增版本。重复执行核对 checksum；checksum 不一致立即失败。没有迁移记录的已有数据库会被拒绝，拒绝时不会留下 schema history 表。迁移 runner 使用数据库 advisory lock，避免并行升级。

当前版本：

| 版本 | 内容 |
| --- | --- |
| V001 | 从固定上游 PostgreSQL SQL 提取表结构及必要元数据，剔除样例业务数据 |
| V002 | 企业账号、部门编码、三角色、管理范围、命令结果、审计、交付和导入元数据 |
| V003 | 本机管理员恢复的受限凭据类型 |
| V004 | 恢复原模板菜单和固定角色的模板权限 |
| V005 | 模板完整字段、逐行导入结果及新增并更新模式 |
| V006 | 逐行保存前预留公共命令编号，拒绝跨批次重复编号 |
| V007 | 企业根部门标识、旧库组织补齐、唯一根部门和根部门保护 |

V001 注释记录上游原始 SQL 的 SHA-256；上游文件保持原样。数据库检查在新建临时测试库执行，完成后删除该测试库，不清空实际验收库。

## 宿主运行验收后端

已有独立 PostgreSQL/Redis 服务且 fat jar 构建完成时，可使用宿主 Java 21 运行后端，避免重复构建镜像：

```sh
ENTERPRISE_JAVA_HOME=/path/to/jdk-21 python3 verification/run-enterprise-host.py --check
ENTERPRISE_JAVA_HOME=/path/to/jdk-21 python3 verification/run-enterprise-host.py --detach
```

启动器安全解析私有 `.env.enterprise`，不执行其中的 shell 表达式，不打印配置凭据；只传递必要环境变量。日志默认写入权限为 0600 的 `verification/enterprise-host.log`。端口占用时拒绝启动，不终止原进程。`--detach` 返回进程 PID，停止时应核对并终止该 PID。

只有显式添加 `--acceptance` 才会临时启用导入，容量固定为 1 MiB/100 行。该开关仅用于隔离验收，不修改 `.env.enterprise`，也不代表生产容量通过验收。不要同时启动占用 18081 的 Compose 后端和宿主后端。

## 凭据与备份

交付副本由独立 `delivery-redis` 保存，加密且带有效期；它使用 tmpfs，没有 AOF、snapshot 或持久数据卷。普通数据库/会话 Redis 备份不包含凭据交付副本。PG 中仅有凭据校验哈希和交付元数据，没有可还原的临时密码或重置码。

凭据 Redis 重启会使尚未领取的副本丢失，页面应显示交付失效并由管理员显式重发。不得自动重新生成或将交付 Redis 纳入备份。恢复后的初始化标记、首管理员记录与迁移记录须保持一致，不一致时不得重新开放初始化页面。

## 本机恢复已有管理员

Docker 源码构建不会自动生成宿主 `target/`。部署或升级后，先从明确的企业后端镜像或实际容器导出恢复 JAR：

```sh
python3 scripts/export-enterprise-admin.py --container dascowork-enterprise-backend-1
# 尚未启动容器时也可以从明确的新企业镜像导出：
python3 scripts/export-enterprise-admin.py --image dascowork-enterprise-backend:enterprise-root-20261009
```

导出脚本拒绝旧模板镜像，检查 fat jar manifest、主入口、恢复入口，以及与 [恢复工具最小构建指纹](../../releases/recovery-identity.json) 中经过验证的类指纹是否一致。当前指纹对应 `enterprise-root-20261009` 的已验证构建；前一版本身份保存在 `releases/recovery-identity.user-entry-20261009.json`。指纹覆盖企业业务类、请求日志拦截器、主类，以及影响非 Web 恢复启动的 `SecurityConfig`、`AllUrlHandler` 两类。校验成功后才原子写入 `scripts/enterprise-admin.jar`，同时输出 `.sha256` 和 `.identity.json`。它不拷贝 `.env` 或其他部署凭据。导出二进制及身份附件已排除 Git；新版本必须更新可信发布身份文件，不能沿用旧版本的类指纹。历史版本可显式传入对应的 `--identity-file`，其类指纹仍必须完全匹配。

部署包应安装宿主 Java 21、本脚本、导出的 JAR 及只允许获准运维人员执行的 sudo 规则。部署目录、脚本、配置和 JAR 必须限制写权限；恢复时在部署宿主的真实终端执行：

```sh
sudo scripts/dascowork-admin recover-admin --account ADMIN_LOGIN
```

包装器查找 `management/scripts/enterprise-admin.jar`，不存在时使用 `backend/ruoyi-admin/target/ruoyi-admin.jar`。Java 从终端读取原因和账号确认，核验真实 Unix/sudo 身份；临时凭据只在终端返回一次。它只能恢复已经存在且未禁用的企业管理员，不创建新身份、不改角色或组织。不要通过容器 root 代替宿主运维人员身份。

当前验证已覆盖非 root 拒绝，以及使用最终验证 JAR、真实 PTY 和隔离容器 UID 0 的 6 阶段恢复流程（80 项断言），包括不存在或禁用账号拒绝、账号确认、恢复后受限改密、旧会话失效及审计故障回滚。容器中的 root 测试只记录容器身份；生产宿主的个人 sudo 配置及实际恢复成功流程仍需在交付环境验证。

## 功能与验收

原模板能力对照、基础服务复用、当前和历史验证结果、未接入项及人工审查方法统一见 [管理端功能与验收](../../verification/README.md)。验收结果是本地产物，发布指纹单独保存在 `releases/recovery-identity.json`。

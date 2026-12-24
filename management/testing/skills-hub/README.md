# 管理端插件中心接入与验证

本期交付到管理端下载已发布的 ZIP。入口为 `/admin/skills-hub`。启用企业原生网关管理，按[部署说明](../../../deployments/daswork/README.md#管理端插件中心)重建 1.114.2 社区网关、Java 和前端，启用独立扫描服务。桌面端安装和启用不在本期范围内。

## 用户操作

1. 在「Skills」点击「上传 Skill」，选择根目录带 `SKILL.md` 的独立 Skill。在「Plugins」点击「上传 Plugin」，选择含 `.codex-plugin/plugin.json` 或根目录 `plugin.json` 的完整插件。上传类型由入口决定，弹窗内不能更改。各列表独立保留搜索、用途标签、排序和分页。内含 Skills 随插件一起审查，只在对应插件的详情中列出。
   - 选择 ZIP 后，浏览器读取清单中的 `name`、`version` 和 `description`。Skill 支持单层外包装目录，版本也可写在 `SKILL.md` 的 YAML 头部 `metadata.version` 中。首次提交未声明版本时预填 `1.0.0`，提交新版本时留空由 LiteLLM 递增，替换待审包时沿用原提交版本。
   - 新建 Skill 时，名称和版本分别判断。`SKILL.md` 声明的字段自动填入并锁定，只能手动补填缺少的字段。旧格式 `SKILL.md` 没有 YAML 头部时，两项都可填写。Plugin 名称必须来自 `plugin.json`，始终只读，版本未声明时可以手填。
   - 提交新版本或替换待审包时，条目名称固定。包内名称与原条目不一致、清单损坏或 Plugin 缺少名称时，需修正或更换 ZIP 后才能提交。换包重新读取名称和版本，保留手动填写的描述和标签。只有点击「提交审核」才发送文件，服务端仍按原有规则校验 ZIP。
2. 员工和管理员上传后均进入待审核。提交人可以改描述、替换 ZIP 或撤回。员工看到「我的提交」，企业管理员看到全体「提交」。提交新版本期间仍可下载已上架的旧版。
3. 管理员点击「发布」，专门的安全扫描面板先查找已有任务，必要时发起扫描并轮询。可以关闭后再打开查看进度、风险项、文件位置、修复建议和摘要。替换待审包会使旧报告失效。
4. 只有完整、风险分为零、无发现且无限制项的报告允许「确认发布」。失败时可重扫，也可填写理由拒绝。修改、撤回、拒绝和未通过扫描均不会把待审包放到市场。

## 谁负责什么

- React 按 LiteLLM 1.114.2 的市场、提交与扫描交互组织页面。浏览器通过 Nginx 的 `/api/` 调用 Java，不接触网关地址和密钥。
- Java 校验正常的企业 Web 会话与当前身份，复用受信任的内网 TLS 连接。提交使用实际员工的 LiteLLM 普通用户身份，包括企业管理员。每次申请只允许所需路径、有效期一分钟的虚拟密钥，操作结束立即尝试撤销。扫描和审批使用服务端管理员身份。现有审计记录操作和提交 ID。
- LiteLLM 保存市场、待审包、报告、批准状态及版本。独立 Skill 走原生上传。企业扩展增加 `POST /skill-hub/codex-plugins/upload` 与仅网关管理员可读的 `GET /skill-hub/codex-plugins/{name}/manifest`。后者可用 `submission_id` 查询待审版，只返回内含 Skill 名称、MCP 和 Hooks 是否存在以及包摘要。未增加业务表或同步任务。
- 插件按原始字节保存。只读取 ZIP 和清单，不执行命令。归档和单文件上限均为 10 MiB，解压总量 50 MiB，最多 1,000 个条目。拒绝越界、重复和歧义路径、链接、加密或无效归档。插件上传复用 LiteLLM 的 `archive_writer`，每用户每分钟最多上传或导入 10 次。Java 和网关允许最多 11 MiB 的 multipart 请求。保留标签 `daswork-codex-plugin` 用于分类，普通用途标签不能冒充类型。未标记的历史条目归入 Skills。
- 市场只显示满足 LiteLLM 上架及扫描通过条件的公开条目。原生接口一次只接收一个标签，Java 跨原生分页筛选类型与用途标签，再返回该类型的分页和总数。详情展示版本记录，下载只提供当前可见版本。下载插件时按 SHA-256 读取整包并重新校验，避免取到同名子 Skill。
- Java 在确认前查最新报告，核对修订号、扫描 ID 和摘要。原生批准使用 `expected_revision`。结果不明时先查回提交和已发布版本，不自动重发。相同提交的重扫和批准在单个 Java 进程内互斥。直接操作原生接口的内部管理员仍属于信任边界，多实例或直接调用原生审批无法获得跨请求的全局互斥。
- 本期没有直接恢复历史版本、绕过审核重新上架或下载任意历史归档的管理端接口。需要重新发布时提交新版本。内部运维通过原生接口恢复的公开版本如果仍有有效扫描通过标记，也会随原生市场返回。

## Java 接口

浏览器路径统一以 `/api/enterprise/skills-hub` 开头，以下省略前缀。JSON 成功响应使用管理端统一包装，下载返回 `application/zip`。

| 请求 | 参数与结果 |
| --- | --- |
| `GET /market?type=PLUGIN&tag=office&query=report&sort=updated_at&order=desc&page=1&size=20` | `type` 可取 `SKILL` 或 `PLUGIN`。返回 `items`、`total`、`more`。空结果为 `{"items":[],"total":0,"more":false}` |
| `GET /market/{name}` | 返回当前条目、版本记录和可选插件摘要 |
| `GET /market/{name}/download?version=1.1.0` | 下载当前版本。旧版本号返回 409 |
| `POST /upload` | multipart 表单含 `type`、`name`、`file`，可选 `version`、`description`、逗号分隔的 `tags`。升级带 `updated`，替换待审包带 `submission` 和 `revision`。返回 `id` 和 `pending_review` 状态 |
| `GET /submissions`、`GET /submissions/{id}` | 列表按 `page`、`size` 查询，使用 `more` 判断下一页。详情含提案和可见的当前版本 |
| `PUT /submissions/{id}`、`POST /submissions/{id}/withdraw` | 提交人传 `revision`，编辑时另传 `description` |
| `POST /submissions/{id}/scan`、`GET /submissions/{id}/scan` | 管理员启动时传 `revision`。查询返回 `configured`、`passed` 和可选 `scan` |
| `POST /submissions/{id}/approve`、`POST /submissions/{id}/reject` | 管理员批准传 `revision`、`scanId`、`digest`，拒绝传 `revision`、`reason` |

## 真实扫描与下载记录

2026-12-23 在本机隔离 Docker 项目验证。第一轮使用 1.114.2 社区镜像挂载当前网关扩展、Java JAR 和前端生产构建，连接 PostgreSQL、Redis 和独立的 NVIDIA SkillSpector 2.12.0。第二轮使用打包的候选镜像和[扫描服务 Dockerfile](../../../deployments/daswork/images/skill-scanner/Dockerfile)构建的独立镜像。扫描器与网关共享网络命名空间，监听回环地址，通过 LiteLLM 原生适配器执行静态扫描。未开启 LLM 增强。

| 样包 | 扫描结果 | 核对结果 |
| --- | --- | --- |
| `report.zip` | 独立 Skill 通过 | 原生上传会重打包。托管扫描摘要为 `a013cb396b5f4de90ca474dd4e71941a31a594959a986d2045113770460f1691` |
| `office-1.zip` 至 `office-3.zip` | 各发现 6 个文件，完整检查 5 个。自动执行的 Hook 触发 BH1，风险分 9，报告不完整 | 定位到 `hooks/hooks.json` 第 1 行。1.0.0 和 1.2.0 经 Java 请求批准均返回 409。1.1.0 仅做逐文件扫描 |
| `review-1.zip` | 移除自动 Hook 的 1.0.0，5 个文件全部检查，风险分 0 | 上传、扫描和浏览器下载一致，`00013836132547f12f9e554d4e7fcfa37e07f46c6f4d4dca64bcad882e148d67` |
| `review-2.zip` | 同一插件 1.1.0，5 个文件全部检查，风险分 0 | 上传、扫描和浏览器下载一致，`18e9ca9e1c0a3b5e43e022e4f41c28f8e14d8cf1b718d9af54a87a933cdbcc48` |
| `review-3.zip` | 在完整候选镜像重新提交 1.2.0，5 个文件全部检查，风险分 0 | 上传、扫描和管理端 API 下载一致，`474aaccb5a25dfc049c0f2c097359e4d15f0fa52260d5b6c246dd7d97f6869f5` |

[逐文件检查记录](scan-coverage.jsonl)来自直接扫描原始测试 ZIP，包含清单、两个 Skills、MCP、脚本及风险样包的 Hooks。插件中一个 Skill 与插件同名。含自动执行 Hook 的样包保留了所有文件，未获准发布。此结果只覆盖这些样例，不能据此认定任意插件内容均能被完整分析。

员工越权扫描返回 403。替换后旧报告不可用，旧修订、重复确认和过期版本下载返回 409。停用扫描服务时新扫描失败，拒绝更新后旧版仍可用。适配器收到错误凭据返回 401，已过期的扫描请求返回 504。管理端外部路径未返回原生市场数据，推理端对应路径返回 404。批准回包丢失使用 Java 模拟测试验证。

## 回归范围

| 检查 | 已通过的范围 |
| --- | --- |
| [管理端浏览器](../../frontend/tests/e2e/skills-hub.spec.ts) | 空库自动创建企业、部门与员工。4 个场景通过，覆盖管理员首次上传和替换、员工可见范围与插件详情、升级期间旧版下载与刷新后继续扫描、跨页筛选与排序隔离 |
| [Java](../../backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/SkillsHubServiceTest.java) | 8 项 Hub 规则测试以及 80 项网关适配器和日志回归通过。未运行全仓后端测试 |
| React | 源码 lint、应用与测试类型检查、102 项单元测试及生产构建通过 |
| 网关与部署 | 3 项归档测试和 52 项部署脚本测试通过。社区镜像构建脚本生成的上下文包含两个扩展文件和路由注册 |

## 镜像与回退

2026-12-23 的候选镜像在本机使用独立标签，原有标签未覆盖。网关 `daswork/litellm-community:1.114.2-hub-check`（`0064136ded97`）基于本机 1.114.2 增加两个企业扩展文件和路由注册。后端 `daswork/backend:1.114.2-hub-check`（`df52dda096c0`）和前端 `daswork/frontend:1.114.2-hub-check`（`b2a95bf8df4a`）用仓库的产物 Dockerfile 打包。尚未执行干净提交上的正式发布构建。

在首轮联调的独立卷上，停止测试服务后切回原 `daswork/backend:local`、`daswork/frontend:local`、`daswork/litellm-community:1.114.2` 和原生配置。原管理员能登录、查询本人和两个部门，企业下载路径返回 JSON，未提供 ZIP。只读查询 LiteLLM 的版本表，两个版本各保留 1,121 字节，SHA-256 均与上表一致。操作过程中保留数据库、密钥和证书，未对其他部署执行变更。

换回候选镜像后，使用同一账号下载 1.1.0，与原始 ZIP 逐字节相同。通过原生接口将该插件下架后，Plugins 列表为空，Java 详情和下载均返回 404。重新启用后下载一致。运维通过原生接口恢复已扫描的独立 Skill `report` 后，Java 直接读到 1.0.1，版本记录有两条，列表只有一个条目，下载的 `SKILL.md` 与原件一致。

将独立 Skill 冒充插件上传返回 422，前后提交列表相同。对带自动 Hook 的 1.2.0 测试包修改说明后，修订号递增，原包摘要不变。撤回并重新提交后，数据库待审归档为 1,349 字节，摘要与上传一致。未运行扫描器时发起扫描，结果为失败。

启动独立扫描镜像 `daswork/skillspector:62c2fe8-hub-check`（`e673da770718`），以用户 `65534:65534` 重新扫描此前失败的 1.2.0。真实报告再次命中 BH1，强制请求批准返回 409。管理员拒绝后仍能下载原 1.1.0。两轮扫描对最初四个样包的逐文件检查结果完全一致。

## 复现方式

浏览器测试会在空白部署中初始化企业、创建部门和测试用户。只在独立临时环境执行。用本机实际端口替换示例端口。测试密码在进程中随机生成，测试结束后不保留。跨页排序和筛选场景使用 21 条模拟市场数据，其余流程访问真实服务。

```bash
export DASWORK_HUB_E2E_DIR="$(mktemp -d)"
export DASWORK_HUB_E2E_ORIGIN=http://127.0.0.1:18442
python3.13 management/testing/skills-hub/test_archives.py
python3.13 management/testing/skills-hub/test_archives.py --samples "$DASWORK_HUB_E2E_DIR"
cd management/frontend
MANAGEMENT_NATIVE_BROWSER=true pnpm exec playwright test --project=chromium tests/e2e/skills-hub.spec.ts
```

从仓库根目录复核逐文件覆盖。目录内仅放生成的样包，允许容器的非特权用户读取。

```bash
chmod 755 "$DASWORK_HUB_E2E_DIR"
docker run --rm --network none --entrypoint python \
  -v "$PWD/management/testing/skills-hub:/checks:ro" -v "$DASWORK_HUB_E2E_DIR:/cases:ro" \
  daswork/skillspector:62c2fe8 /checks/scan_coverage.py \
  /cases/office-1.zip /cases/office-2.zip /cases/office-3.zip \
  /cases/review-1.zip /cases/review-2.zip /cases/review-3.zip /cases/report.zip
```

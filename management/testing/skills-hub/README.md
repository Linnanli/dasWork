# 管理端插件中心接入与验证

管理端入口为 `/admin/skills-hub`。启用企业原生网关管理，按[部署说明](../../../deployments/daswork/README.md#管理端插件中心)重建 1.114.2 社区网关、Java 和前端，启用独立扫描服务。桌面「插件 → 企业市场」的安装、使用权限、管理通道和端到端验证见[桌面市场](desktop.md)。

## 用户操作

1. 在「Skills」点击「上传 Skill」，选择根目录带 `SKILL.md` 的独立 Skill。在「Plugins」点击「上传 Plugin」，选择含 `.codex-plugin/plugin.json` 或根目录 `plugin.json` 的完整插件。上传类型由入口决定，弹窗内不能更改。各列表独立保留搜索、用途标签、排序和分页。内含 Skills 随插件一起审查，只在对应插件的详情中列出。
   - 选择 ZIP 后，浏览器读取清单中的 `name`、`version` 和 `description`。Skill 支持单层外包装目录，版本也可写在 `SKILL.md` 的 YAML 头部 `metadata.version` 中。首次提交未声明版本时预填 `1.0.0`，提交新版本时留空由 LiteLLM 递增，替换待审包时沿用原提交版本。
   - 新建 Skill 时，名称和版本分别判断。`SKILL.md` 声明的字段自动填入并锁定，只能手动补填缺少的字段。旧格式 `SKILL.md` 没有 YAML 头部时，两项都可填写。Plugin 名称必须来自 `plugin.json`，始终只读，版本未声明时可以手填。
   - 提交新版本或替换待审包时，条目名称固定。包内名称与原条目不一致、清单损坏或 Plugin 缺少名称时，需修正或更换 ZIP 后才能提交。换包重新读取名称和版本，保留手动填写的描述和标签。只有点击「提交审核」才发送文件，服务端仍按原有规则校验 ZIP。
2. 员工和管理员上传后均进入待审核。提交人可以改描述、替换 ZIP 或撤回。员工看到「我的提交」，企业管理员看到全体「提交」。提交新版本期间仍可下载已上架的旧版。
3. 管理员点击「发布」，专门的安全扫描面板先查找已有任务，必要时发起扫描并轮询。可以关闭后再打开查看进度、风险项、文件位置、修复建议和摘要。替换待审包会使旧报告失效。
4. 只有完整、风险分为零、无发现且无限制项的报告允许「确认发布」。失败时可重扫，也可填写理由拒绝。修改、撤回、拒绝和未通过扫描均不会把待审包放到市场。
5. 企业管理员可以在详情里恢复历史归档。选择「恢复」后，核对原归档的扫描时间、模式和摘要，确认后由 LiteLLM 递增市场修订版本。下载得到所选的历史归档，插件清单仍保留原包版本。例如将 1.0.0 恢复到市场版本 1.1.1 时，清单内仍是 1.0.0。
6. 管理员可从详情选择普通或强制下架，也可以把已普通下架的条目升级为强制下架。两者都停止市场展示、详情、图片和下载。普通下架保留已安装副本。强制下架允许正在执行的当前轮完成，禁止之后的轮次再用该企业副本，并可查看当时在线客户端的停用结果。重新上架后，曾被强制停用的副本需由员工主动重装或更新。需要重新上架时，从「提交」打开「已下架」，选择条目并核对扫描记录。重新上架只改变可见性，不产生额外版本，也不清零强制停用编号。若缺少可核验的原报告，操作会被拒绝。

## 谁负责什么

- React 按 LiteLLM 1.114.2 的市场、提交与扫描交互组织页面。浏览器通过 Nginx 的 `/api/` 调用 Java，不接触网关地址和密钥。
- Java 校验正常的企业 Web 会话与当前身份，复用受信任的内网 TLS 连接。提交使用实际员工的 LiteLLM 普通用户身份，包括企业管理员。每次申请只允许所需路径、有效期一分钟的虚拟密钥，操作结束立即尝试撤销。扫描和审批使用服务端管理员身份。现有审计记录操作和提交 ID。
- LiteLLM 保存市场、待审包、报告、批准状态及版本。独立 Skill 走原生上传。企业扩展增加 `POST /skill-hub/codex-plugins/upload` 与仅网关管理员可读的 `GET /skill-hub/codex-plugins/{name}/manifest`。后者可用 `submission_id` 查询待审版。对已发布版还提供筛选后的展示字段及图片标记。[企业扩展表](../../../litellm/daswork_enterprise/migrations/20261225000000_daswork_market_revocation/migration.sql)按原生条目 ID 保存强制停用标记、停用编号和最近操作 ID。Java 未增加市场表或同步任务。
- 插件按原始字节保存。只读取 ZIP 和清单，不执行命令。归档和单文件上限均为 10 MiB，解压总量 50 MiB，最多 1,000 个条目。拒绝越界、重复和歧义路径、链接、加密或无效归档。插件上传复用 LiteLLM 的 `archive_writer`，每用户每分钟最多上传或导入 10 次。Java 和网关允许最多 11 MiB 的 multipart 请求。保留标签 `daswork-codex-plugin` 用于分类，普通用途标签不能冒充类型。未标记的历史条目归入 Skills。
- 市场只显示满足 LiteLLM 上架及扫描通过条件的公开条目。Java 请求企业扩展 `GET /skill-hub/daswork/catalog` 的目标页。扩展按 `visibility` 区分上下架状态，在分页前按扫描结果、`type`、搜索词和用途标签筛选，并只查询当前页插件的图标声明。没有类型标签的历史技能仍可按技能查询。详情沿用 `GET /skill-hub/skills/{name}`，展示版本记录，下载只提供当前可见版本。下载插件时按 SHA-256 读取整包并重新校验，避免取到同名子 Skill。
- Java 在确认前查最新报告，核对修订号、扫描 ID 和摘要。原生批准使用 `expected_revision`。结果不明时先查回提交和已发布版本，不自动重发。相同提交的重扫和批准在单个 Java 进程内互斥。直接操作原生接口的内部管理员仍属于信任边界，多实例或直接调用原生审批无法获得跨请求的全局互斥。
- 历史列表以 LiteLLM 当前条目的公开状态为前提，逐条检查保留归档、清单名称和版本、类型、摘要及原生审核标记。普通员工和部门管理员没有恢复、下架和重新上架权限。已下架列表仅向企业管理员提供有扫描通过标记的条目。
- 原生已批准提交不可重扫，也没有从历史版本直接跳转到报告的接口。Java 仅在打开恢复或重新上架确认框时分页查找同名、同类型、同摘要的已批准提交。确认时按 ID 重新读取修订号与原生报告，核对完整性、风险、扫描 ID、归档摘要及当前版本。恢复使用原生的条目 ID 和更新时间做并发校验。普通下架和重新上架统一调用 `POST /skill-hub/daswork/items/{item_id}/visibility`，传入名称、期望更新时间和目标状态。扩展核对原状态并执行条件更新，Java 从原生详情回读结果。上下架统一从 Java 发起。
- 独立 Skill 的标准包继续走原生导出。旧格式没有完整的 YAML 名称和描述，使用原生按摘要下载，Java 核对托管包后只移除托管包装，保留根目录 `SKILL.md`、附带文件和可执行位。Plugin 始终按摘要返回原始字节。

## Java 接口

浏览器路径统一以 `/api/enterprise/skills-hub` 开头，以下省略前缀。JSON 成功响应使用管理端统一包装，下载返回 `application/zip`。

| 请求 | 参数与结果 |
| --- | --- |
| `GET /market?type=PLUGIN&tag=office&query=report&sort=updated_at&order=desc&page=1&size=20` | `type` 可取 `SKILL` 或 `PLUGIN`。返回 `items`、`total`、`more`。空结果为 `{"items":[],"total":0,"more":false}` |
| `GET /market/{name}` | 可传 `offset`。返回当前条目、已核验的版本记录和可选插件摘要。有 `nextOffset` 时可继续查询更早记录 |
| `GET /market/{name}/download?version=1.1.0` | 下载当前版本。旧版本号返回 409 |
| `POST /upload` | multipart 表单含 `type`、`name`、`file`，可选 `version`、`description`、逗号分隔的 `tags`。升级带 `updated`，替换待审包带 `submission` 和 `revision`。返回 `id` 和 `pending_review` 状态 |
| `GET /submissions`、`GET /submissions/{id}` | 列表按 `page`、`size` 查询，使用 `more` 判断下一页。详情含提案和可见的当前版本 |
| `PUT /submissions/{id}`、`POST /submissions/{id}/withdraw` | 提交人传 `revision`，编辑时另传 `description` |
| `POST /submissions/{id}/scan`、`GET /submissions/{id}/scan` | 管理员启动时传 `revision`。查询返回 `configured`、`passed` 和可选 `scan` |
| `POST /submissions/{id}/approve`、`POST /submissions/{id}/reject` | 管理员批准传 `revision`、`scanId`、`digest`，拒绝传 `revision`、`reason` |
| `GET /unlisted` | 企业管理员查询已下架条目，支持 `page` 和 `size` |
| `GET /lifecycle/{name}/evidence` | 恢复时带 `versionId`，重新上架时省略。返回已核验的 `submissionId`、`revision`、`scanId`、`digest`、`mode`、`completed` |
| `POST /lifecycle/{name}/RESTORE`、`RELIST`、`UNLIST` | 均提交 `updated`。恢复和重新上架还需前述四个标识与摘要字段，恢复另带 `versionId` |
| `POST /revocations` | 企业管理员提交 `operationId`（UUID）、`itemId`、`name` 和 `expectedUpdatedAt`，可带 `reason`。返回停用编号和回执可用性 |
| `GET /revocations/{operationId}` | 分页查看触发时在线会话、各状态计数与脱敏原因。名单不可查或已过期返回 410 |

企业接口示例只列出相关字段。列表先筛选再计数，类型和用途标签独立。未登录返回 401，非管理员执行扫描或恢复返回 403，隐藏或未扫描的条目返回 404，报告或目标变化返回 409，结果无法确认返回 503。收到不确定的写入结果时，刷新提交和市场确认，禁止自动重发。

```jsonl
{"items":[{"name":"report","version":"1.0.0","type":"SKILL","tags":[]}],"total":1,"more":false}
{"items":[{"name":"office-suite","version":"1.1.0","type":"PLUGIN","tags":[]}],"total":1,"more":false}
{"items":[],"total":0,"more":false}
{"code":409,"msg":"提交、版本或扫描状态已变化，请刷新后核对","errorCode":"HUB_CONFLICT","correlationId":"<关联编号>"}
```

## 2026-12-23 验收

本次使用独立 Docker 项目和新建的测试企业，真实 PostgreSQL、Redis、LiteLLM 社区版 1.114.2、SkillSpector 2.12.0、Java、Nginx 和 Chromium。仅 Nginx 映射两个回环端口，扫描器与网关共享网络命名空间，监听 `127.0.0.1:8099`，Java 通过 HTTPS 和证书指纹访问网关。没有使用外部模型或生产凭据。

### 复审结论

管理端在单实例、静态扫描模式下通过本期验收。最终候选镜像在第三套空库使用仓库配置复跑了上传、扫描、批准、下载、版本管理、超限、越权、历史摘要和部署冒烟检查，未挂载故障模拟。此前两套隔离项目补充了跨页、扫描故障、审批并发、回退与恢复记录。未覆盖桌面安装、自动运行命令的 Hook 正向发布、外部模型增强扫描或其他管理模块的完整集成套件。

- [Chromium 记录](browser-results.json)包含 11 个不同场景。主流程 8 项中有 1 项用模拟列表固定页边界，另有 21 条实际审批记录的独立分页验收。员工从登录表单进入插件中心，访问组织管理页面和 API 均受限。另两项验证无扫描配置和扫描器离线，离线时重试仍不允许确认。
- 复审对照 LiteLLM 1.114.2 的 `SkillSubmissions`、`SkillScanPanel` 和市场页面。企业页面分开两类列表，共用提交审核。原生扫描提示在企业端是发布条件，管理员上传同样待审。保留每两秒轮询、重开读取已有扫描、拒绝理由、风险位置和修复建议。用户只从 Java 下载已核验的当前版本。
- 相关 Java 测试 110 项、管理前端单元测试 110 项、归档测试 4 项和部署测试 52 项通过。前端源码与测试类型检查、lint 和生产构建通过。再次运行 19 项 Hub 专项测试，确认上传解析结果复用并清理临时文件。重复运行未计入上述总数。

### 样包、扫描与下载

| 归档 | 实测结果 | SHA-256 |
| --- | --- | --- |
| `review-1.zip`，市场 1.0.0 | 替换风险包后修订从 0 变为 1，原报告失效。上传、扫描、快照、浏览器下载一致 | `c7f2d717422780c8964be9f3e314317d17b098a250cfea04c166e63e46e2413e` |
| `review-2.zip`，市场 1.1.0 | 员工提交后仍下载 1.0.0。管理员刷新后继续原扫描，确认后四处一致 | `5936e0d4fd4d808d7b0f7a43440d311e9ddd88c45b6dd1e849b6a7b1366d5303` |
| 1.1.1，恢复 1.0.0 | 1.2.0 首次被拒绝后仍能下载 1.1.0。恢复、下架、重新上架后返回 1.0.0 的全部字节 | 与 `review-1.zip` 相同 |
| `review-3.zip`，市场 1.2.0 | 重新提交，批准成功后模拟 HTTP 504，查回确认。上传、扫描、快照、管理端 API 下载一致 | `36eb856f64ebd49b4eeb4a8dc89ce6168e49b0b0b4df1607c259b4b3fea0f3bd` |
| `report.zip` | 标准 Skill，校验原生托管包和扫描摘要，恢复后可下载 | 托管包 `a013cb396b5f4de90ca474dd4e71941a31a594959a986d2045113770460f1691` |
| `plain.zip` | 无 YAML 头，浏览器填写名称，下载正文与附带文件逐一一致 | 托管包 `6602b5d27f7e8672e11518518030c86142322f8e72e5d42fde660c13e3a29ae8` |
| `no-desc.zip` | 仅声明名称，无描述，浏览器下载保留原文 | 托管包 `0e00d484329e0f6daf09e46b54731be953c4aecedeab9eff46c049ba6db12b85` |

三个合规插件各为 1,438 字节，7 个文件均完整检查，风险分 0，无发现和限制。清单、两个 Skill、MCP、Hooks、脚本和依赖文件全部保留。一个内含 Skill 与插件同名，下载仍为完整插件。合规样包的 Hooks 配置为 `{"hooks":{"Stop":[]}}`，没有自动执行动作。此结果只证明这类配置可发布。

`office-1.zip` 至 `office-3.zip` 是带自动命令的风险样包。扫描器识别 6 个文件，完整检查 5 个，`hooks/hooks.json` 未完整覆盖。实际报告定位到第 1 行 BH1，风险分 9，阻止批准。验证没有忽略发现或放宽完整性要求。[逐文件记录](scan-coverage.jsonl)使用原始样包，独立 Skill 在网关重新打包后另有上表所列的托管摘要。

### 访问、故障和回退

- 真实上传并审批 21 个带用途标签的独立 Skill。Chromium 验证筛选、排序、总数、跨页、详情返回、切换页签互不影响。插件内两个 Skill 没有独立市场条目。员工只见本人提交，不能扫描、批准、恢复或查看下架清单。
- 非法路径、混合包、伪造类型或保留标签未创建提交。替换使旧修订和报告失效。同修订重扫后原扫描 ID、错误摘要、撤回后批准都被拒绝。原生管理员未扫描直接发布的版本在企业市场不可见。真实历史中夹有未扫描版本时，详情不返回它，指定该 ID 读取证据或借用合规报告恢复都返回 409。
- 使用完整、未压缩的插件 ZIP 验证大小边界。通过 Nginx 上传恰好 10 MiB 可创建待审提交，摘要与原包一致，随后成功撤回。多一个字节返回 HTTP 413、`FILE_TOO_LARGE` 和关联编号。此前认证读取表单时曾提前抛出异常并返回 500。修复后仅在 Hub 上传入口先用 Spring 解析，认证和控制器复用同一请求，结束时释放临时文件。
- 暂停扫描器至超时、停止服务、返回无效 JSON 结构、错误共享密钥四种情况均禁止确认，强制批准返回 409。原生接口将网络失败与无效报告合并，Java 保留该组合类别。未配置扫描器时，浏览器禁用确认，作者仍能编辑及撤回。禁网无凭据时请求 LLM 增强实际返回 `static-only` 且 `complete=false`。本轮未验证接入真实模型的增强扫描。
- 测试挂载只对指定提交模拟批准时序和响应故障。真实批准写入后返回 JSON 504，或延迟 12 秒使 Java 的 10 秒超时生效。两种情况下都按原提交和已发布版本查回，重复或并发确认返回 409。插件 1.2.0 和测试 Skill 各只产生一个新版本。为复现超时，测试挂载把扫描超时从 180 秒缩短到 45 秒。挂载没有进入产品镜像。
- 第二套空库复跑后，在 Java 读完报告和原生批准写入之间启动原生管理员重扫。原生提交变为已批准，但发布快照的扫描标记为假。Java 未确认成功，重扫结束后企业市场依然查不到该版本，详情和下载均为 404。这验证了并发情况下的可见性边界，不能保证两次原生请求构成一个事务。
- 管理端、管理端 `/api` 前缀及推理端的 12 条原生入口均未暴露市场或管理数据。回退前后，管理员能查询测试部门，员工获得与零模型授权一致的受限会话 Key，登出后会话失效，按指纹检查对应原生 Key 已删除。
- 独立 HTTPS 验证使用无宿主端口的专属 Docker 内网，分别运行候选网关镜像的原生 `scan_report` 客户端和扫描镜像的 `server:app`。一日有效的测试证书仅覆盖测试服务名。客户端拒绝不可信证书，加载临时 CA 并验证主机名后使用 TLS 1.3，错误共享密钥返回 401。正确密钥提交 `review-1.zip` 后，报告为 `static-only`、完整、风险分 0，无发现或限制。这项验证覆盖两容器间 HTTPS。三套完整应用的扫描链路使用默认回环。
- 回退时停用扫描器，使用改动前的 `native.yaml`，依次切回社区网关、Java 和前端。保留数据库卷、证书、共享密钥和企业账号。员工原下载地址返回 403 JSON，四条插件历史的存储字节和摘要未变。重新部署候选镜像和原生扫描配置，按原账号下载 1.2.0 与样包逐字节一致，未核验条目仍返回 404。恢复后仓库的 `daswork smoke` 通过。

### 实测镜像

| 服务 | 候选镜像及本机 ID 前缀 | 回退镜像及本机 ID 前缀 |
| --- | --- | --- |
| LiteLLM | `daswork/litellm-community:1.114.2-hub-check` · `0064136ded97` | `daswork/litellm-community:1.114.2` · `04b0896122b2` |
| 扫描器 | `daswork/skillspector:62c2fe8-hub-check` · `e673da770718` | 关闭 |
| Java | `daswork/backend:hub-ec23-size` · `45b2b5590f58` | `daswork/backend:local` · `2ad7e1add931` |
| React 和 Nginx | `daswork/frontend:hub-ec23` · `1d672023cac1` | `daswork/frontend:local` · `8b9004250213` |

网关入口、插件路由和归档模块的镜像内 SHA-256 均与工作区一致。首轮故障、权限和回退前的后端镜像是 `daswork/backend:hub-ec23`（`a8426d3c6a04`）。复审后对混合包目录判断、无法查回时的错误和重新上架前的读取顺序做了调整，回退后及第二套空库首轮使用 `daswork/backend:hub-ec23-final`（`0ae38b63ecac`）。以上均为本地候选构建，未向镜像仓库发布。

## 复验方法

先按[隔离环境验证](../../../deployments/daswork/README.md#隔离环境验证)初始化独立的 Compose 项目。使用空卷、仅绑定回环的端口、新证书与随机密钥，启用 `skills` profile 和企业原生管理。项目名须与 `docker compose -p` 一致，使用 `dwhub` 加小写字母和数字。`check_live.py` 会创建和审批提交、查询测试库并操作原生历史，不能指向生产或他人的开发环境。下例端口和 CA 路径按测试部署替换。在仓库根目录执行。

```sh
export DASWORK_HUB_PROJECT=dwhubdemo
export DASWORK_HUB_E2E_ORIGIN=http://127.0.0.1:18532
export DASWORK_HUB_INFERENCE=https://127.0.0.1:18533
export DASWORK_HUB_CA=/path/to/test/tls/ca.crt
export DASWORK_HUB_E2E_PASSWORD="Hub@Test7$(openssl rand -hex 16)"
export MANAGEMENT_NATIVE_BROWSER=true
hub_test="$(mktemp -d)"
export DASWORK_HUB_E2E_DIR="$hub_test/cases"
checks=management/testing/skills-hub
python3.12 -B "$checks/test_archives.py"
python3.12 -B "$checks/test_archives.py" --samples "$DASWORK_HUB_E2E_DIR"
run_hub_browser() {
  (cd management/frontend && pnpm exec playwright test --project=chromium tests/e2e/skills-hub.spec.ts "$@")
}
run_hub_browser --grep-invert 'native paging|unconfigured gateway|offline scanner'
export DASWORK_HUB_E2E_RESUME=true
for check in baseline limits restore boundaries history seed publication
do
  python3.12 -B "$checks/check_live.py" "$check" || break
done
DASWORK_HUB_SEEDED=true run_hub_browser --grep 'native paging'
```

首轮浏览器用例创建测试企业、部门、管理员和员工。后续同一数据库的浏览器用例需保留同一个随机密码并启用续测。`restore` 和 `history` 作用于独立 Skill。`boundaries` 在恢复后的插件市场版本 1.1.1 上检查提交和审批边界，须在 `lost` 之前运行。

`seed` 逐个上传、扫描并批准 21 个独立 Skill。`publication` 复用最后一条样本，先普通下架并取得上架证据，再用同一操作 ID 并发强制下架两次。确认编号只增加一次、过期上架请求返回 409。经 Java 重新上架后，重放旧操作仍返回 409。

单独检查原始 ZIP 覆盖时，将下例镜像替换为对应构建。确保容器内用户可以读取样包目录与脚本。输出与[扫描记录](scan-coverage.jsonl)按文件名对照。

```sh
docker run --rm --network none --read-only --tmpfs /tmp:rw,noexec,nosuid,nodev,size=256m \
  --mount "type=bind,src=$DASWORK_HUB_E2E_DIR,dst=/cases,readonly" \
  --mount "type=bind,src=$PWD/$checks/scan_coverage.py,dst=/coverage.py,readonly" \
  --entrypoint sh daswork/skillspector:62c2fe8 -c 'python /coverage.py /cases/*.zip'
```

### 故障与回退顺序

1. 执行 `python3.12 -B "$checks/fault_overlay.py" "$hub_test/fault"`，再设置 `export DASWORK_HUB_CONTROL="$hub_test/fault/control"`。在测试项目原有 Compose 参数后追加 `-f "$hub_test/fault/fault.yaml"`，重建测试网关和扫描器。该挂载对应上表 1.114.2 社区网关的 Python 3.13 路径。
2. 分别执行 `python3.12 -B "$checks/check_live.py" lost` 和 `python3.12 -B "$checks/check_live.py" race`。核对网关输出的三个 `HUB_TEST_COMMITTED` 标记、原生快照数量和企业下载结果。
3. 只暂停本项目的 `skill-scanner`，执行 `check_live.py timeout` 后解除暂停。停止扫描器，执行 `check_live.py offline` 和 `DASWORK_HUB_SCANNER_OFFLINE=true run_hub_browser --grep 'offline scanner'`。在相同回环端口用一次性服务对一次 POST 返回 HTTP 200 和空对象 `{}`，执行 `check_live.py invalid`。退出该服务后，额外挂载 `wrong-key.yaml` 重建扫描器，执行 `check_live.py auth`。移除两份测试挂载，恢复候选配置。
4. 将网关配置换回改动前没有 `skill_scanner` 的版本，停用扫描器，保留候选 Java 和前端，执行 `DASWORK_HUB_NO_SCANNER=true run_hub_browser --grep 'unconfigured gateway'`。再切回原镜像，执行 `check_live.py rollback`。换回完整候选环境后执行 `check_live.py returned` 和部署冒烟检查。复验结束只停止本次测试项目，清理临时挂载与测试凭据。

# 管理端功能与验收

更新日期：2026-10-12。本文集中记录当前能力、复用关系、验证范围及历史结果。

## 当前范围

- 原 RuoYi React 页面及基础服务继续使用；企业服务补充初始化、账号合同、固定三角色、独立管理范围、版本、幂等、审计和凭据规则。接口见 [企业接口合同](../enterprise-contract.md)，部署见 [部署与迁移说明](../database/enterprise/README.md)。
- 在 `/admin/setup` 填写企业名称，同时创建企业根部门和首位管理员，管理员归入根部门。根部门可改名，不能删除、停用或移动；旧实例通过 V007 补建“企业”根部门，保留有效归属和授权。初始化完成后入口关闭；初始化状态或恢复数据不一致时阻断开放。
- “系统管理 → 用户管理”（`/system/user`）是唯一人员入口，详情为 `/system/user/:id`。企业管理员保留原模板菜单；部门管理员通过同一入口只读独立授权范围内人员。
- `/admin/people` 及其详情路径已删除，已登录访问显示 404，不重定向。原部门页面从 `/system/dept` 进入，重复的部门别名已清理。
- XLSX 导入按文件顺序逐行校验、逐行保存，允许部分成功；失败行回滚，成功行及审计保留。批次或行重试不重复创建账号和凭据。
- A04 M1 已完成 `/admin/models` 的模型、Provider、授权三页签，真实草稿/精确价格、固定凭据版本、影响预览与操作查回。正常企业管理员有唯一入口；部门管理员和员工无权限。在线检查、激活和真实模型调用属于后续阶段。

## 功能与原模板能力

“保留”表示复用原页面/服务；“适配”表示入口保留、写入接企业统一服务；“未接入”不算取消，也不算验收通过。

| 模块 / 原能力 | 处理 | 当前行为与审查点 |
| --- | --- | --- |
| 菜单、布局、主题、页签、菜单搜索 | 保留 | 原 BasicLayout、数据库菜单；用户/部门菜单直接打开原 SystemUserPage / SystemDeptPage。企业新增入口不会替换整个导航。 |
| 用户部门树、搜索、手机号、创建时间、分页 | 保留 + 适配 | 默认布局与列顺序从原模板提交 b18d2344 恢复，默认 10 行。企业工号/角色/账号状态列默认隐藏，可在原列设置中开启；角色、账号状态和包含下级筛选放在“展开”中。部门树恢复原节点展示，再点选中部门取消筛选。筛选、页码进入 URL，详情返回保留。服务端约束授权范围。 |
| 用户昵称、主部门、手机、邮箱、性别、岗位、备注 | 保留 + 适配 | 原 UserFormModal 共用，列表与详情不再维护两套简化表单；增加工号、版本、原因。账号创建后不可修改。岗位验证所选部门与启用状态；空数组可清除关联。 |
| 用户导出 | 保留 + 适配 | 真实筛选 XLSX，文本编号保留前导零；同查询权限；10000 条超限明确拒绝，不静默截断。 |
| 用户启用开关 | 适配 | 原开关保留，打开原因/账号确认弹窗；即时撤销旧会话，重新启用恢复停用前状态。 |
| 用户单条与多选删除 | 适配 | 逻辑删除、账号不复用、历史保留。单条和多选均核对读取版本、账号与原因；多选 1–100 人同一事务，任一冲突不删除该次选择。保护最后可用管理员。 |
| 重置密码 | 适配 | 原行操作保留；待设置账号重发初始密码，已启用账号生成 30 分钟单次重置码。交付入口独立领取一次，普通结果无密码。 |
| 解锁 | 适配 | 原工具栏保留；带原因、版本与审计，清除该账号连续失败等待。禁用状态及来源限流不被清除。 |
| 分配角色 | 适配 | 原行操作保留；固定三角色，部门管理员独立管理范围。任意角色、多选角色和个人逐项授权按此前已确认业务规则取消。 |
| 用户详情抽屉 | 适配 | 企业模式详情页 A03，保留资料、角色、岗位、恢复和历史；详情编辑与列表使用同一原模板表单。模板模式原抽屉保留。 |
| 用户创建时手填密码、编辑时直接改密码 | 明确取消 | 依据已确认账号合同：新员工默认普通员工和待设置密码，独立随机初始凭据；改密通过专门流程。原重置入口保留并适配。 |
| 部门树表、筛选、展开折叠、节点新增/修改/删除 | 保留 + 适配 | 原 SystemDeptPage；部门维护通过原部门管理菜单进入，用户页不再额外插入树节点“管理”链接。新增、移动与停用使用同一原表单。 |
| 部门类别、显示排序、负责人、手机、邮箱、状态 | 保留 + 适配 | 原完整字段保存，按显示排序读取；增加不可变部门代码、版本、原因。移动前显示子部门和成员影响；历史归属不迁移。 |
| 部门删除 | 适配 | 有子部门或成员不可删除，有历史关联请停用；独立删除确认复用版本、影响和原因校验。移除重复的简化新增/编辑弹窗。 |
| 人员/部门 XLSX 导入 | 适配 | 原逐行保存语义恢复，允许部分成功；新增/更新/新增并更新三模式。预览有行错误仍可提交，提交时逐行重新校验。每行变更、审计和行结果同事务，失败只回滚该行；文件顺序执行。 |
| 导入模板、更新已有账号、报告 | 保留 + 适配 | 两份固定 XLSX；原五列人员文件兼容，增加选填手机/性别/备注。空选填更新保留旧值；角色、密码、状态及岗位不经导入修改。结果成功/失败数与逐行原因；重复提交不重复建号或生成凭据。 |
| 个人中心资料、自主改密 | 保留 + 适配 | 原个人中心页面；正常会话本人资料保存；旧密码验证、自主改密后换发正常会话、撤销旧会话。密码不进入普通命令缓存。 |
| 个人头像裁剪与上传 | 保留 + 适配，存储未验证 | 原裁剪入口及 OSS 服务；企业上传端验证 PNG/JPEG、5 MiB、4096×4096。当前部署未配置可用 OSS，未声称实际上传通过。 |
| 个人设备与本人下线 | 保留 + 适配 | 原在线设备接口对正常本人开放；部门管理员可用。其他在线管理仍限企业管理员。 |
| 个人第三方身份绑定 | 未接入 | 原页签保留并明确提示。企业第三方回调未适配，不能用原模板登录旁路取得企业会话。 |
| 原角色管理/数据范围/角色成员 | 适配 | 展示三个固定角色及成员数；人员入口分配固定角色和独立范围。自定义角色、逐项菜单授权按已确认范围取消。 |
| 岗位管理 | 保留 | 原 CRUD；企业人员引用真实 sys_user_post，登录身份同步岗位。停用或跨部门岗位不可新分配。 |
| 字典、参数、菜单、公告、客户端、操作/登录日志、在线、缓存、代码生成、OSS 配置、消息 | 保留 | 原页面及原控制器。企业正常管理员通过统一会话门禁后沿用原权限、日志、防重复与校验。本次验证读取接口；此前独立 CRUD 验证属于历史结果，最近一次入口验收未重复整跑每个模块。 |
| 企业写入与原缓存、日志 | 适配 | 成功企业操作同时写脱敏 sys_oper_log；姓名和部门缓存提交后失效，审计失败则回滚该行/命令。登录结果接原登录日志。 |
| AI/演示、工作流、任务调度、外部监控等可选模块 | 源码/入口保留，当前未启用 | 依赖或构建模块未配置时显示未启用，不用虚构结果代替。 |
| 模型预算、使用统计、真实桌面任务停止 | 未接入 | W03/W04 后续范围，A03 显示未接入。 |

## 后端复用与业务边界

基础读写沿用 `SysUserServiceImpl`、`SysDeptServiceImpl`，用户岗位/角色关联、部门祖级维护和逻辑删除继续由原服务负责。Excel 解析和模板输出复用 `ExcelBuilder`、`ExcelListener`；原控制器、Mapper、XML 和 `SysUserImportListener` 保留。

`EnterpriseOrganizationData` 转换原 BO/VO 并补充企业元数据；`EnterpriseOrganizationService` 检查账号合同、对象版本、命令幂等、独立范围和脱敏审计。每个写命令、每个导入成功行的基础修改、企业扩展、审计及结果同事务提交。

原 BO/服务增加显式范围、固定角色/状态筛选、根部门移动、空岗位清除等适配，默认保留普通模板行为。企业查询先核对独立范围；旧无范围查询和绕过业务规则的写入由 `EnterpriseTemplateAccess` 拒绝。菜单及会话权限共同使用 `EnterpriseSessions.templateMenuPermissions`，部门管理员只有 `system:user:list`、`system:user:query`。

V001–V007 是版本化迁移，应完整保留。原开发库、企业部署库及一次性验收环境保持独立。

## 自动化验证

日常回归已迁入标准框架：后端使用 JUnit 5、Mockito、Testcontainers 与 Maven Surefire/Failsafe；真实 API、恢复终端及页面用例使用项目内 Playwright Test。夹具负责环境、数据重置和清理，框架输出 JUnit XML/HTML 报告，并接入 GitHub Actions。运行命令和旧脚本对应关系见 [测试说明](../testing/README.md)。

`scripts/` 的部署、迁移、数据库检查、恢复包导出与管理员恢复工具继续作为运维入口。`verification/` 保留本文及 PRD I02 取证协议兼容工具；历史报告不作为当前测试通过的凭证。

## M1 本地隔离验收（2026-10-12）

| 层级 | 最终结果 | 范围与证据 |
| --- | --- | --- |
| Maven verify | 126 项单元通过，另有 1 项原有跳过；122 项真实集成全部通过 | W02、模板、T02–T06；标准 Surefire/Failsafe 报告 |
| 前端 | 24 项单元、源码/测试类型和 lint、生产构建通过 | 生产请求客户端、轮询器、会话代次及错误白名单 |
| 真实接口与页面 | 65 项用例分批去重后全部覆盖通过：40 项 API、25 项浏览器 | 两层 HTTP 轮换、root/PTY 运维、pg_dump/pg_restore、宿主 Java 启动、14 项 A04 页面、2 项故障恢复及 9 项 W02 页面 |
| 构建与导出 | verify JAR 与镜像封装字节一致；6 项导出匹配/拒绝通过 | [M1 交付记录](../releases/enterprise-ai-m1-20261012.json)、[可信恢复身份](../releases/recovery-identity.json) |

前期整轮报告保留失败；修复页面临时故障卸载和保持提交缺预览后，再对连接超时、固定版本 ID 与失权恢复进行定向复测。各批及去重方式保存在交付记录，未宣称同一轮 65 项全量运行。中断测试清理按当前运行标签核对，Compose 必填配置已补齐，遗留项目清理验证通过。

本次只完成工作区开发和隔离验收，现有部署、配置与恢复 JAR 未替换。Docker 内重新编译源码因镜像仓库认证超时未完成；交付镜像封装的是实际 verify JAR。生产历史密钥来源、多 writer 交接、个人 sudo、容量/HTTPS，以及远程 CI 仍按各自环境验收。在线检查、发布与桌面调用按 T08–T13/X01–X03 推进。

## 历史 root 框架验证（2026-10-09）

2026-10-09 在本机执行标准框架，结果如下：

| 层级 | 当时执行结果 | 报告 |
| --- | --- | --- |
| Maven Surefire 单元测试 | 89 项通过，1 项上游 `@Disabled` 演示用例跳过；`exclude` 演示标签按原规则排除 | `backend/**/target/surefire-reports/` |
| Maven Failsafe + Testcontainers | 19 项通过：14 项企业合同测试、4 项根部门迁移测试、1 项普通模板回归；无失败或跳过 | `backend/ruoyi-admin/target/failsafe-reports/` |
| 前端单元测试 | 12 项通过 | `pnpm test:unit` 终端输出 |
| Playwright Test | 38 项均完成验证：29 项 API/恢复终端验收、9 项 Chromium 页面验收。整轮 35 项通过；其余三项修正旧部门预期或页面定位后分别复验通过，无跳过 | `frontend/playwright-report/index.html`、`frontend/test-results/playwright.xml`、本文目录下 `enterprise-root-*-recheck.log` |

前端原有 lint/类型检查、测试代码类型检查及 lint、生产构建均通过。整轮验收的原始报告保留三项初次失败，复验日志分别为 `enterprise-root-department-recheck.log`、`enterprise-root-profile-recheck.log`、`enterprise-root-setup-recheck.log`。CI 已配置，尚未推送触发 GitHub 运行；本地通过不代表远程任务已执行。报告为生成产物，不纳入 Git。

本地 `daswork-enterprise` 实例已备份并升级到 `enterprise-root-20261009`。实际数据库保持 READY，迁移记录为 7 份，唯一根部门名为“企业”，原首管理员已补齐根部门归属。部署后端及导出的恢复 JAR 与验证构建哈希一致，42 个前端文件逐一匹配；实际 Nginx/后端初始化状态接口返回 READY。初始化表单截图见本地 `enterprise-root-setup.png`，使用隔离测试账号且密码已遮蔽。

## 已执行的历史验证

下表保留测试框架重构前的实际执行记录。表中“本次说明与发布指纹整理”指此前的文档整理；当前框架结果由标准报告独立记录。

| 版本 / 范围 | 已执行结果 | 本地产物 |
| --- | --- | --- |
| 首次测试框架迁移 | 76 项单元测试通过、1 项上游演示跳过；7 项集成测试与 36 项 Playwright 验收通过；前端检查、构建及锁文件安装检查通过 | 当时的标准框架报告，已被后续运行覆盖 |
| 本次说明与发布指纹整理 | 测试执行器 5 项自检、恢复包导出 6 项检查通过；从实际运行容器导出的 JAR 与新发布指纹对应。错误或缺失指纹会拒绝导出，已有包不被覆盖 | 自检报告本地生成；发布指纹见 `releases/recovery-identity.json` |
| `user-entry-20261009` 构建 | Maven 显式启用测试的 `verify`：56 项通过，失败/错误/跳过为 0；前端 lint、类型检查、生产构建通过 | `user-entry-build-result.json` |
| `user-entry-20261009` 实际接口 | 55 项通过，包含原模板及逐行导入的 39 项回归、16 项入口/范围/权限检查 | `user-entry-api-result.json`、`user-entry-template-regression-result.json` |
| `user-entry-20261009` 浏览器 | 12 项通过：原菜单/工具栏、详情返回、旧路径 404、部门管理员同页只读、越权无内容和窄窗口 | `user-entry-browser-result.json`、`user-entry-manager-detail.png` |
| `user-entry-20261009` 部署核对 | 验证 JAR 与运行产物一致，42 个前端文件逐一匹配；业务摘要及数据库/Redis/旧开发实例身份保持一致；一次性验收环境已清理 | `user-entry-deployment-result.json`、`user-entry-cleanup-result.json` |
| `org-reuse-20261008` 基础服务复用 | 51 项后端测试、52 项企业接口、28 项无企业扩展字段的普通模板检查通过，包含原登录虚拟线程、退出及 SSE | `organization-base-build-result.json`、`organization-base-smoke-result.json`、`organization-base-template-mode-result.json` |
| `org-reuse-20261008` 实际 I02 | 经隔离 8003 代理、PostgreSQL、Redis及五份真实 XLSX 验证部分成功、前导零、范围、审计及重复提交 | `organization-base-i02-result.json`、对应 backend/audit evidence |
| 初期账号、代理与恢复验证 | 初始化并发和不一致阻断、凭据到期及替换、会话撤销、最后管理员保护、审计故障、来源限速，以及 CLI 恢复 80 条断言曾通过 | `enterprise-smoke-result.json`、`enterprise-compose-proxy-result.json`、`enterprise-cli-recovery-result.json` |

初期的整批回滚用例和简化组织人员页面已被后续实现替换，不作为当前导入/界面证据。早期失败包括令牌适配、请求日志、密码长度样本和代理测试客户端问题，后续修复及复测已记录；失败尝试的原始报告已清理。

I02 通过不代表整套企业验收通过：I01、I03–I12 在该次 runner 中仍为 `not-run`。桌面企业登录、模型预算、使用统计、真实任务停止、完整 I01/I06、干净恢复、生产容量、实际 OSS 上传及生产 HTTPS/sudo 环境仍待相应阶段验证。未接入能力不显示合成结果或虚构零值。

## 人工审查与复验

1. 在原用户管理页面检查部门树、默认列、丰富资料/岗位表单、筛选、导出、状态开关、删除、重置和固定角色入口；最后管理员的停用、删除和降级受保护。
2. 从用户名进入详情，编辑资料后返回，检查筛选和分页保留；已登录访问旧 `/admin/people` 路径应显示 404。
3. 使用独立授权的部门管理员账号，检查原用户菜单、授权内列表/详情只读、范围外直达无对象内容，管理写接口拒绝。
4. 在独立验收库导入一行有效、一行无效数据，检查成功 1/失败 1，查询或重试同一批次不重复建号或生成凭据；生产库不用于重置或故障注入。
5. 比较原模板基准 `b18d2344` 与用户/部门服务、BO 和页面差异，再审查企业组织服务、导入逐行事务、会话门禁及最后管理员保护。

构建检查：

```sh
(cd management/frontend && pnpm lint && pnpm build:prod)
(cd management/backend && ./mvnw -B -ntp -Pdev,gen,integration-tests -pl ruoyi-admin -am verify)
(cd management/frontend && pnpm test:typecheck && pnpm test)
node docs/product/v1.0/validation/runner-selftest.mjs
```

真实 I02 使用 `enterprise-i02-adapter.mjs`，只在独立的 `daswork-menu-test` 环境配置后运行：

```sh
ENTERPRISE_VERIFICATION_DEPLOYMENT=compose ENTERPRISE_VERIFICATION_EVIDENCE_PREFIX=organization-base-i02 \
node docs/product/v1.0/validation/integration-runner.mjs management/verification/enterprise-i02-adapter.mjs management/verification/organization-base-i02-result.json --cases=I02
```

旧接口/浏览器独立执行器由框架用例接替。I02 adapter 的环境、请求及取证兼容代码已提取为 `i02-support.mjs`；与当前规则冲突的旧整批回滚入口不再保留。上述 I02 命令用于既有产品验收协议取证，不是日常回归或 CI 入口。

## 文件保留与恢复包身份

- 本目录保留的取证兼容工具及本文纳入 Git；框架用例位于后端 `src/test/` 和前端 `tests/`。JSON 报告、截图、日志及框架报告由 `management/.gitignore` 忽略，文中本地产物在新检出的仓库中不保证存在。
- `docs/product/v1.0/validation/fixtures/` 的测试输入继续纳入 Git，包括 `integration-cases.json` 和五份 XLSX。
- `runner-selftest.mjs` 保留；其 `validation/evidence/runner-selftest.json` 每次运行重新生成，只保存在本地。其他历史 JSON 摘要中的报告引用属于原验证时点。
- [恢复工具最小构建指纹](../releases/recovery-identity.json) 纳入 Git，当前版本为 `enterprise-ai-m1-20261012`，对应上述 M1 实际 verify JAR 及三个关键类指纹。[旧 root 身份](../releases/recovery-identity.enterprise-root-20261009.json)及更早 `recovery-identity.user-entry-20261009.json` 继续保留，历史导出须显式指定对应身份文件。
- [恢复包导出脚本](../scripts/export-enterprise-admin.py) 默认读取上述发布文件；只有关键类指纹匹配才导出 JAR。升级时，先执行实际 `verify` 并核对构建，再用 `jar_identity()` 从该构建生成对应指纹；历史版本可显式传入 `--identity-file`。禁止通过修改指纹绕过已验证构建对应关系。

故障注入与 CLI 恢复在专属临时数据库和容器内执行，不修改实际部署账号或私密配置。发布指纹按实际 verify 产物登记，并保留旧构建身份。

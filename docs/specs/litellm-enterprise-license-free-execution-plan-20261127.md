# LiteLLM 免企业许可接入执行计划

**2026-11-29 · 新部署默认使用社区版 LiteLLM 1.109.1。** 项目自研包按既有 Java 管理端和 Desktop 契约接入同版本 Proxy，官方授权镜像用于对照。运行镜像排除上游企业包和许可环境变量。组织调额短缓存窗口沿用 11 月 28 日已确认的例外。已有部署实际切换前仍需在存量副本完成回切演练。[现行项目范围][scope]

自研实现位于 `litellm/daswork_enterprise/`。Proxy 装配组织路由，普通 Key 签发和单 Key 更新在原生核权后接入标签处理。原生管理事件生成后，由项目包写入原生审计表。Java 继续负责企业、部门、员工与会话归属，LiteLLM 负责身份、Key 生命周期、预算、推理和费用。升级 LiteLLM 时复核这三个接入点。

## 2026-11-29 构建、管理端与存量边界

- 新配置统一从 `daswork build`、`daswork up` 进入原生单实例 CLI；无变体字段的旧配置继续加载旧网关和 Java Hook，授权版显式选择。社区版发布从干净提交构建并扫描确切镜像 ID，分服务保留构建记录，`up --release` 核对交付 ID。[部署步骤](../../deployments/daswork/README.md#启动) · [发布工作流](../../.github/workflows/litellm-community.yml)
- 1.109.1 的 Java 价格表单支持 UTC 时段和星期，含指定日期的配置在登记本地模型版本和调用网关前返回 `422 NATIVE_PRICE_DATES_UNSUPPORTED`。已识别旧日期补丁的镜像继续支持该字段。原生库中的旧规则先做只读盘点。[存量查询](../../deployments/daswork/scripts/inventory-off-peak-dates.sql)
- Java 的会话 Key 同步、改绑及注销清理独立启用。旧版监听 9444 的逐请求 Hook 由旧配置加载，Desktop 沿用原有会话交付契约。
- 移除已退出目录结构的早期洁净室构建脚本，以及当前页面无调用的三个旧编辑器和对应前端写入方法。保留历史读接口、授权版对照构建、1.106.0 日期补丁与待结算费用维护工具。实际存量排空、同一旧 Key 回切和历史费用回读均在目标副本验证后，再决定后续删除范围。[存量与回切](../../deployments/daswork/README.md#旧存量盘点)

11 月 28 日原候选通过七服务新库启动和已有库复启。实测日期请求在 Java 和原生库各新增零行，星期时窗各新增一行。员工原 Key 调岗后保留用户和期限，注销后从原生库删除。输入另一镜像 ID 时启动被拒，七个容器的启动时间均未改变。开发和发布构建分别取得回执，发布镜像的源码输入指纹与原候选一致。逐项证据见[架构验收记录](../verification/litellm-enterprise-rewrite/2026-11-29-v109-architecture.json)。下节的业务结果和计费时序保留原验收日期。

## 2026-11-28 审查修正与复测

本轮候选为 `sha256:fd8903851a08ff657f13fc8dce7c41a008b93b77b27ca819f4b8d4b194c4af07`。官方对照使用固定摘要的 1.109.1 授权镜像，两个隔离库接收相同的管理请求。涉及 Team 的 Key 都显式携带组织，与 Java 的请求一致。11 月 28 日 16:22 及此前的候选记录保留为实施历史。[逐项验收记录][local-parity]

| 审查项 | 最终候选实测 |
| --- | --- |
| Key 标签入口 | 普通签发和单 Key 改绑均成功，原有元数据保留。服务账号无标签签发为 `200`，非空顶层标签为 `403`，拒绝后新增零行。授权版允许服务账号带标签签发，此入口在项目计划范围外。 |
| 创建组织的模型权限 | 同一受限管理员的用户与 Key 持有不同模型。两版对用户有权模型均返回 `200`，各新增一行；仅 Key 有权的模型均为 `403`，请求授予全部模型均为 `400`，两种拒绝各新增零行。 |
| 原生管理审计 | 相同范围的操作在两版各产生 16 条。模型 5 条、用户 2 条、Team 2 条、Key 7 条。逐条核对事件、对象、操作者、操作者 Key 标识、前后快照字段和标签。一次批量删除两把 Key 各记一条；本组组织、预算操作各记零条。两库的原始行均未出现测试凭据明文。 |

复测脚本的 `--reference` 参数接受授权版结果，逐字段比较候选记录。换算对象标识后，两侧审计投影摘要相同。显式关闭审计时，单条和批量写入均停止；启用项目写入时，外部审计回调调用次数为零。[管理回归脚本](../../deployments/daswork/tests/verify_native_management.py) · [审计配置回归](../../litellm/daswork_enterprise/tests/test_management_audit.py)

同一候选完成 225 项原生迁移，12 层镜像及禁网导入检查通过，许可探针返回 `community/false`。真实 Desktop 通过 Codex app server 在改绑前后各发送一笔，每笔记 `0.00000808 CNY`。Java 日报、CSV 和共享预算竞争通过，正常重启后两笔费用及原组织预算均保留。最终健康检查覆盖七个服务。部署测试 32 项、Java 定向测试 70 项、审计开关与配置优先级测试 8 项通过。[业务、重启和测试记录][local-parity]

组织调额 `100 → 90` 的短窗口仍有一处已确认差异。授权版在首笔鉴权后 `1.596` 秒发起第二笔，返回 `200`，向上游发送并入账各一次。候选在 `1.599` 秒发起第二笔，返回 `422`，零发送、零费用。缓存到期后，两版都返回 `422`。候选还经真实 Java 调额回读为 `VERIFIED`，热 Key 请求同样被拒。[调额时序与已确认例外][local-parity]

## 固定版本和实施前的证据

2026-11-28 开始执行时，计划文件 Git blob 为 `678db3337506dea8fcb0bbd5b01019f3304c18eb`。分支 `59446d33a` 相比 `60994805fe6f` 只增加了本文，LiteLLM 子树仍为 `d44eb4226d2b6b252151b35aa41f14ecaac134b2`。复核了五项能力表与最近的授权验收记录，五项均缺最终候选实测。社区底包先补空库迁移、普通 Key 推理及非空标签改绑的实测。[最近业务记录][docker-report] · [官方角色与字段记录][w0-positive]

| 来源 | 用途 |
| --- | --- |
| `codex/litellm-native-baseline` · `60994805fe6fe0b4f27c4bd7a9a91053152166a1` | 本文“当前接入点”指这个提交。`litellm` 子树为 `d44eb4226d2b6b252151b35aa41f14ecaac134b2`。官方对照为 `ghcr.io/berriai/litellm@sha256:192404922cf3ede22cfef2692a0f0e9915413c2d72e623b5d3cf0eabb0bc5eb9`，OCI revision 为 `6c4ead4fc064d14e36b0c69d6795acc130c866bf`，Core `1.109.1`、Proxy Extras `0.4.113`、官方企业包 `0.1.82`。已记录镜像内关键文件的哈希。[镜像与源码指纹][w0] |
| `codex/litellm-daswork-checkpoint-20261124` · `b822a984fa8f7a610f6be9f6652e4353ec9636f4` | 下表自研文件的主来源。按函数移植已验证的行为和用例，适配当前原生对象。旧 `app.py` 是独立应用入口，`native.py::register` 还接管推理、报表与旧 Key Hook，整套注册超出本次范围。旧版核心为其提供的 `build_organization_actions_router` 和 `apply_key_generate` 在当前基线均不存在。[历史路由][h-app] · [历史注册][h-register] · [旧组织接点][old-org-factory] · [旧 Key 接点][old-key-factory] |
| `codex/litellm-clean-room` · `751b04f2e2af8d3f0ebe9b14187a9acc4571a43b` | 已包含在上述 checkpoint 历史中。数据库快照、丢回包和并发场景可作补充夹具。[契约测试][cr-tests] · [丢回包用例][cr-lost] |
| `codex/litellm-native-integration` · `843c63d875b74d2a25854053a7871d4bfc9a037b` | 旧 `1.106.0` 的 Tag 恢复和指定日期定价补丁，仅供存量识别与回切核对。[Tag 恢复补丁][h-tag-patch] · [旧定价补丁][h-price-patch] |

11-25 的官方镜像仍装有企业包，未配置许可。三条组织路由和非空顶层 `tags` 签发均返回原生 `403`，Java 报 `NATIVE_RESULT_UNKNOWN`。普通 Key、空标签签发及基础预算成功。11-26 同镜像启用许可后，真实 Java 跑通组织创建、回读、调额，以及带标签会话 Key 的签发、改绑和撤销。无许可的非空标签改绑尚缺同等实测。另一份 11-26 Docker 报告的候选也带许可和当时的 W5 扩展。截至 11 月 26 日，完全移除企业包的运行结果尚未验证。 [无许可样本][w0] · [授权对照][w0-positive] · [当时的 Docker 验收范围][docker-report]

2026-11-28 在隔离库中启动固定摘要的官方镜像，readiness 为 `200`，许可探针确认授权有效。补测了五项操作的成功和拒绝状态、回读字段及前后行。Proxy 管理员创建行的 `created_by` 为 `default_user_id`，重复创建和普通成员创建分别为 `500` 和 `401`，两个失败均无新增组织或预算。组织调额样本在预热入账后由 `100` 调至 `90`，原余额、预算 ID、周期和重置时间相同，紧接的推理返回 `422`，两次拒绝合计零发送、零费用。这组授权样本作为五项操作的对照，最终候选结果见上方审查记录和下方能力表。[本轮官方对照][local-parity]

计划起始版本曾核对过工作区的 `litellm/daswork_enterprise/` 副本，其中 215 个文件与 `litellm/enterprise/` 对应文件逐字节相同。2026-11-28 开始执行时，该路径的剩余内容为目录和 Git 忽略的旧构建产物，Git 无跟踪文件。实施时从固定提交准备独立构建上下文，只选取下表的项目代码。官方企业目录作为授权对照与组织方式参考，候选发行包使用独立名称和自有源码。历史文件可在本地用 `git show b822a984f:litellm/daswork_enterprise/subjects.py` 等命令复核。[官方包声明][ee-pkg] · [企业目录许可][ee-license] · [核心包声明][core-pkg]

## 逐项能力和源码归属

### 组织与 Key 需要承接的部分

组织三条路由的企业许可依赖和 handler 都在核心 `organization_endpoints.py`。官方企业包的 `enterprise_routes.py` 汇总审计等路由，其管理子路由只注册 internal user 和 project。Key 的顶层标签也由核心处理。本期接入前三条组织操作和两条 Key 标签操作。表末两项有直接对应的官方企业包实现，是否承接取决于项目实际用法和无包后的差异。[核心组织 router][org-router] · [官方企业路由][ee-routes] · [官方管理子路由][ee-management]

| 项目调用或能力 | 参考分支自研文件与可取部分 | LiteLLM 1.109.1 原生责任文件 | 本期输入、角色与可观察结果 | 官方对照、候选实测与判定 |
| --- | --- | --- | --- | --- |
| 创建组织 · `POST /organization/new` | `contracts.py::OrganizationNew` 定义输入，`subjects.py::organization_new` 和 `storage.py::create_organization` 展示如何绑定已有预算。[输入][h-org-contract] · [组织][h-org-new] · [写库][h-org-store] | 核心 `organization_endpoints.py::new_organization`、`organization_repository.py` 和 `budget_management_endpoints.py`。[创建与权限][org-new] · [组织存取][org-repo] · [Budget API][budget-api] | Proxy 管理员提交 Java 的 `organization_id`、别名和预建月预算 `budget_id`。成功为 `200`，回读同一组织、原预算及创建人。组织增加一行，预算无新增。重复组织 ID 为 `500`，普通成员用新 ID 创建也应被拒，两种失败均保留原组织与预算。[Java 创建][j-org-new] | **一致**。成功为 `200`，创建人均为 `default_user_id`，原预算保持。重复 `500` 与普通成员 `401` 均无写入。[逐项实测][local-parity] · [官方创建回读][parity-org-roundtrip] |
| 查询组织 · `GET /organization/info` | `subjects.py::organization_info` 和 `native.py::_authorize_organization_management` 有旧回读和访问范围。旧 SQL 只投影部分字段并读取自建月窗口。[旧投影][h-org-info] · [旧权限][h-org-auth] | 核心 `organization_endpoints.py::info_organization`、`verify_org_access` 与原生组织响应模型，查询包含预算、成员和 Team。[原生查询][org-info] · [组织范围][org-access] | 按 `organization_id` 查询。Proxy 管理员查指定组织、组织管理员查本组织均为 `200`。Java 核对组织 ID、可见成员与内外两处 `budget_id`，再用管理凭据从 `/budget/info` 核对周期和重置时间。组织管理员跨组织 GET、Team 管理员、普通成员和无凭据请求均为 `401`，拒绝时不返回组织对象。[Java 预算回读][j-org-read] · [成员回读][j-org-members] | **一致**。Proxy 管理员和本组织管理员均为 `200`，预算、成员和 Team 投影相同。跨组织、Team 管理员、普通成员及无凭据均为 `401`。[逐项实测][local-parity] · [官方逐角色结果][parity-org-roles] |
| 调整组织额度 · `PATCH /organization/update` | `subjects.py::organization_update`、`storage.py::update_organization_limit`，以及 `native.py::_write_organization_budget`、`update_subject_budget`。迁入时取当前关联预算与并发用例。[旧更新][h-org-update] · [预算行][h-org-limit] · [旧接点][h-org-write] · [预算写入][h-org-budget-write] · [并发用例][h-org-race] | 核心 `organization_endpoints.py::update_organization` 校验目标组织，`budget_management_endpoints.py::update_budget` 更新关联预算。组织缓存位于 `auth_checks.py`。[组织授权][org-update] · [预算关联][org-linked] · [预算更新][budget-update] · [组织缓存][org-cache] | Java 以 Proxy 管理员身份只传 `organization_id` 和 `max_budget`。Proxy 管理员及本组织管理员调额均为 `200`，组织管理员跨组织 PATCH、Team 管理员与普通成员为 `403`，无凭据为 `401`，负额度为 `400`。成功时只更新原预算额度，累计消费、周期和重置时间保持，热 Key 执行新限额。拒绝时组织和预算不变。[Java 调额][j-org-update] · [请求字段][parity-patch-input] | **有差异**。两版 PATCH 成功、拒绝状态和关联预算行相同。短缓存窗口补测中，授权版约 `1.596` 秒时仍返回 `200`、发送并入账各一次；最终候选约 `1.599` 秒时返回 `422`、零发送、零费用。两版缓存到期后均为 `422`。短窗口这一差异按用户确认列为本地验收例外。常规对照中，Proxy 与本组织管理员可调额，拒绝状态及无写入结果相同。预热入账后调额 `100 → 90` 保留原预算 ID、余额与周期，两次热 Key 请求均为 `422`、零发送、零扣费。[逐项实测][local-parity] · [官方小额预算样本][parity-org-limit] |
| 签发带部门标签的会话 Key · `POST /key/generate` | `contracts.py::SessionMetadata/KeyPolicy/KeyNew`、`native.py::_issue_session_key`、`subjects.py::issue_key`。取归属字段、单次签发与回读场景。[契约][h-key-contract] · [签发][h-key-issue] · [提交][h-key-create] | 核心 `key_management_endpoints.py::_common_key_generation_helper` 准备字段，`_types.py` 将 `tags` 列为企业字段，`common_utils.py` 对非空值执行许可检查。签发后段还有标签归一化分支。[签发准备][key-gen-fields] · [字段清单][key-premium] · [字段处理][key-fields] · [后段归一化][key-late-tags] | Java 用 Proxy 管理凭据为员工提交原别名、组织、Team、用户、时长、路由及 `tags`、`metadata.tags`。成功为 `200`，按别名只回读一把 Key，核对其指纹、员工、Team、模型、路由、标签、到期和 `blocked`。列表的 `org_id` 和库内 `organization_id` 均指向请求中的组织。重名为 `400`。普通成员代其他员工签发相同受限路由的 Key 应被拒，拒绝均不新增或改写 Key。[Java 签发请求][j-key-gen] · [单次签发与回读][j-key-issue] | **一致**。HTTP 签发、精确回读、数据库行及响应指纹一致，实测时长均为 `600` 秒。重名 `400`、普通成员代签 `403`，拒绝未改变已有 Key 或新增行。[逐项实测][local-parity] · [官方签发与归属][parity-key-issue] |
| 同一会话 Key 改绑 · `POST /key/update` | `contracts.py::KeyUpdate`、`native.py::_prepare_session_key_update`、`subjects.py::write_key_binding`、`storage.py::update_verification_token`。取原 Key 身份、在途与改绑约束。[输入][h-key-update-contract] · [准备][h-key-rebind] · [绑定][h-key-bind] · [写库][h-key-store] | 核心 `key_management_endpoints.py::update_key_fn` 调用 `prepare_key_update_data`，同样处理顶层企业字段，随后才执行策略决策、写入和缓存失效。[准备][key-update-fields] · [调用顺序][key-update-order] · [提交及缓存][key-update-commit] | Java 用 Proxy 管理凭据按原指纹提交目标组织、Team、路由、两处标签和 `blocked`，省略 `duration`。成功为 `200`，仍为一行，原别名、指纹、员工、`dw_session_ref` 和到期时间保持，Team、标签、授权版本及 `blocked` 与目标绑定相符。用另一组织的普通成员改绑这把 Key 应被拒，原绑定、标签和到期时间保持。[Java 改绑请求][j-key-update] | **一致**。两版保留指纹、别名、用户和到期时间，Team、标签、权限和封禁值随写入回读。越权 `403`，原 Key 行保持。在途费用由第 3 步业务验收复核。[逐项实测][local-parity] · [官方改绑回读][parity-key-move] |
| 签发时从 Team 取得组织归属 | 旧 `contracts.py::KeyNew`、`subjects.py::issue_key` 只覆盖显式绑定，缺少与原生 Team 继承一一对应的函数。[旧绑定][h-key-create] | 官方企业包 `proxy/management_endpoints/key_management_endpoints.py::add_team_organization_id`，由 `apply_enterprise_key_management_params` 汇总。核心签发可选调用该函数，导入或执行异常会记 debug 并继续签发，成功响应仍可能缺少归属或时长语义。[企业实现][ee-key-org] · [核心调用][key-ee-call] | 先对照 Java 当前显式组织、Team 继承和冲突样本。实际依赖在无包时有差异，才在自研签发准备阶段独立补齐。以回读的 `org_id` 和数据库中的 `organization_id` 验证。[Java 精确回读][j-key-read] | 当前不接入。官方和底包对显式一致组织均保存 Team 的组织；只有省略或冲突样本出现预期差异。Java 发送明确组织并先校验 Team 归属。最终镜像中的真实 Desktop 会话 Key 与 Team 的组织一致。[Team 实测][local-parity] |
| 签发时应用 Team 成员 Key 时长 | 旧 `contracts.py::KeyNew`、`native.py::_issue_session_key` 处理请求时长，缺少 Team 配置优先级的等价实现。[旧输入][h-key-new-contract] · [旧签发][h-key-issue] | 同一官方企业文件的 `add_team_member_key_duration` 在有 `user_id` 且 Team 配置了 `team_member_key_duration` 时应用该值。[企业实现][ee-key-duration] · [汇总函数][ee-key-params] | 对照无配置、已配置及省略时长。授权样本中 Team 设 60 分钟时，显式 10 分钟也得到约 60 分钟。仅补项目实际依赖且退化的生成行为，改绑保持原到期时间。[授权样本][docker-org-key] | 当前不接入。Java 设置显式时长，Team 作业无该覆盖配置。未配置时两边均为 `86400` 秒；配置时官方为 `3600` 秒，底包仍用请求时长，省略则没有到期值。最终镜像中真实会话未配置 Team 覆盖，实测 Key 存储时长为 `86399.997` 秒，按秒为 Java 请求的 `86400` 秒。[Team 实测][local-parity] |

**逐项证据。** 成功和拒绝都用同版本、同角色、相同请求语义及等价的配置和初态对照。取 Proxy 原始 HTTP 状态、成功字段或脱敏错误类别，再核对该行约定的状态变化。Java 对调用方返回的统一错误另作业务验收。两边生成的标识按各自环境中的对象关系比对，签发时比较相对有效期，改绑前后则核对原指纹及到期原值。[Java 写入错误处理][parity-java-error]

将官方样本和同一最终无企业包镜像的实测报告小节或样本号并列回填在末栏。第 3 步的一次回读或推理可供多行共用。官方只记录了状态码时，补测该行缺少的字段或副作用。仅旧候选跑过的场景须补同条件官方观测。[授权记录范围][parity-pending] · [历史 Docker 对照范围][docker-report]

每项按以下顺序判定。

- **有差异**。任一可比样本的状态码、约定字段、错误类别或副作用不同，就记录对应输入和两边实测值。其余样本即使通过或尚缺证据，该项仍记有差异。
- **未验证**。尚未观察到可比差异，但应测的成功或拒绝场景缺少任一方记录、初态不可比，或关键副作用尚未确认。保留具体缺口。
- **一致**。该项约定的成功、拒绝和适用副作用全部有可比证据且吻合。项目已启用的 Team 组织继承、成员 Key 时长并入签发行。未启用的注明配置或调用依据，结论只覆盖表中实际验证的契约。

例如，组织调额须保留已有 `metadata`。显式提交新 `metadata` 时的合并是原生 PATCH 的另一种输入，当前 Java 调额请求只写额度，该输入不在调额结论内。[Java 请求][parity-patch-input] · [原生合并行为][parity-org-metadata]

### 项目依赖、继续走原生的能力

下表保留项目依赖的十组能力、参考分支自研文件和当前原生文件的对应关系。现有 Java 与社区核心继续承担这些能力，复用既有定向用例和第 3 步的同一批业务数据。跨月、依赖故障等场景按文末条件复测。

| 项目能力 | 参考分支自研文件 | 当前原生文件和验收口径 |
| --- | --- | --- |
| 普通 Key、会话 Key 列表、精确回读、封禁、撤销、模型可见性 | `tests/native_key_database.py`、`tests/test_native_key_disabled.py`、`tests/test_contracts.py`。[数据库夹具][h-key-fixture] · [禁用用例][h-key-disabled] · [契约用例][h-tests] | `key_management_endpoints.py` 与 `auth/user_api_key_auth.py`。验证精确别名、指纹、到期、权限及存量 Key 清理。旧模型诊断调度已退出签发，验旧任务回读与清理。[Key API][key-list] · [原生鉴权][key-auth] · [诊断调度][j-diag-retired] |
| 员工、普通 Team 成员、组织隔离和模型授权 | `subjects.py`、`tests/test_contracts.py`。[主体操作][h-subjects] · [Team 回读用例][h-team-test] | `internal_user_endpoints.py`、`team_endpoints.py`、`auth/route_checks.py`。验证用户与普通成员关系、Team 模型、跨组织拒绝及零模型授权的 `blocked` Key。[用户][native-user] · [Team][native-team] · [路由权限][route-checks] |
| 基础预算、部门 Tag、叶 Team 和用户额度，以及组织关联的预算 | `subjects.py`、`storage.py`、`tests/test_contracts.py`。[主体与预算][h-subjects] · [存取][h-storage] · [原关联预算用例][h-org-budget-test] | `budget_management_endpoints.py`、`tag_management_endpoints.py`、`team_endpoints.py`、`internal_user_endpoints.py`。按 Java 当前映射创建、查询、调额，核对祖先 Tag 到预算的关联。[预算][budget-api] · [Tag][tag-api] · [Team][native-team] · [用户][native-user] |
| 预算拒绝、并发预占、费用入账和月重置 | `ledger.py`、`batching.py`、`schema.sql` 说明旧账本区别，`tests/test_ledger.py` 提供共享祖先及并发场景。[旧账本][h-ledger] · [旧批写][h-batch] · [旧表][h-schema] · [竞争用例][h-compete] | `auth_checks.py`、`litellm_pre_call_utils.py`、`budget_reservation.py`、`db_spend_update_writer.py`、`reset_budget_job.py`。沿用原生预占、同一费用 writer 和周期任务，验组织、员工及各级 Tag 的拒绝、金额和重置。[组织预算][org-budget-check] · [原生鉴权取标签][auth-tag] · [可信标签合并][tag-merge] · [预占][reserve] · [入账][writer] · [重置][reset] |
| 组织聚合日报、组织 CSV | `reporting.py`、`reporting_sql.py`、`tests/test_reporting.py`。[历史查询][h-report] · [SQL][h-report-sql] · [用例][h-report-tests] | `daily_activity_routes.py`、`daily_activity_scopes.py`、`common_daily_activity.py`。Java 使用 `/organization/daily/activity/aggregated` 和 `/organization/daily/activity/export` 两条独立注册的路由。按组织和日期比聚合计数、token、金额，CSV 按同一筛选比原始字节。[日报注册][daily-routes] · [范围][daily-scope] · [共用查询][daily-common] · [Java 日报][j-daily] · [Java CSV][j-csv] |
| 部门日报、消费明细 | `reporting.py`、`reporting_sql.py`、`tests/test_reporting.py`。[历史查询][h-report] · [SQL][h-report-sql] · [用例][h-report-tests] | `tag_management_endpoints.py` 提供 `/tag/daily/activity`，`spend_management_endpoints.py` 提供 `/spend/logs/v2`。前者按日期和 Tag 对账，后者按原生请求／调用 ID 及主体、模型核对。验分页、越权隔离和历史归属。[Tag 日报][tag-daily] · [明细][spend-logs] · [Java 部门日报][j-tag-daily] · [Java 日志][j-log] |
| 同步、流式 Responses 及无效 Key 拒绝 | `tests/test_native_responses_disabled.py` 提供回归场景，旧 `inference.py`、`security.py` 属于独立的发送与授权路径。[拒绝用例][h-resp-tests] · [历史推理][h-inference] · [历史鉴权][h-security] | `response_api_endpoints/endpoints.py` 和 `auth/user_api_key_auth.py`。Desktop 从真实会话经 Codex app server 调用推理，覆盖 `POST /responses`、`POST /v1/responses`、SSE、到期和撤销。[Responses 路由][resp-api] · [原生鉴权][key-auth] · [Desktop 入口][desktop] |
| 模型、价格与健康探测 | `model_management.py`、`tests/test_provider_transport.py`。[旧模型写入][h-model] · [上游夹具][h-provider] | `model_management_endpoints.py`、`health_endpoints/_health_endpoints.py`。验证 Java 模型增删改查、原生支持的定价字段、实调费用和按部署探测。若存量使用指定日期 `off_peak_dates`，单列产品差异，不能据字段回读认定计价等价。[模型][model-api] · [健康探测][health-api] · [Java 模型][j-model] · [Java 探测][j-health] · [定价差异][price-gap] |
| 数据库凭据、引用及脱敏 | 旧 `tests/test_contracts.py` 和 `tests/test_provider_transport.py` 可作夹具，未发现需要移植的凭据后端。[契约][h-tests] · [上游夹具][h-provider] | `credential_endpoints/endpoints.py` 和 Java 凭据适配器。验创建、按名称更新、读回脱敏值，以及已绑定和未绑定凭据的删除结果。[原生凭据][cred-api] · [Java 凭据][j-cred] |
| 管理操作审计 | `tests/test_contracts.py` 仅供构造写操作，实际副作用以授权镜像快照为准。[旧用例][h-tests] · [授权样本][w0-positive] | 产品审计由 Java 持有。1.109.1 的管理事件在 `management_helpers/audit_logs.py` 进入写入侧。候选安装项目审计模块后默认写原生表，显式关闭优先。受测操作的行数、操作者、对象及脱敏快照已与授权版比较。官方企业的 `audit_logging_endpoints.py` 是单独的查询接口，当前无产品读取依赖。[Java 产品审计][j-audit] · [原生审计开关][audit-write] · [企业查询][ee-audit] · [本轮管理实测][local-parity] |

范围以当前调用方和部署配置为准。组织删除、邀请与成员管理、签名许可的商业席位和 Team 上限、SSO/SAML、SCIM、JWT/OAuth、Project、企业 MCP、外部 Vault、自动 Key 轮换、配置型 `tag_budget_config`、企业审计查询和托管轮询均在本期之外。W5 的发送前、重试前与缓存交付前二次准入已退出当前部署。[项目范围][scope] · [完整能力盘点][inventory]

## 目标目录与接入点

项目包沿用官方 `enterprise/litellm_enterprise/proxy/` 的层次。独立发行名为 `daswork-enterprise`，Python 导入名为 `daswork_enterprise`。

```text
litellm/daswork_enterprise/
├── pyproject.toml
└── daswork_enterprise/
    ├── __init__.py
    ├── organization_repository.py
    └── proxy/
        ├── __init__.py
        ├── enterprise_routes.py
        ├── management_endpoints/
        │   ├── __init__.py
        │   ├── organization_endpoints.py
        │   └── key_management_endpoints.py
        └── management_helpers/
            ├── __init__.py
            └── audit_logs.py
```

`enterprise_routes.py` 导出本包的组织路由。两个管理模块分别拥有独立的组织操作和 Key 参数处理。Core 只在下列位置选择实现。官方授权对照使用原镜像，候选继续启动 `litellm.proxy.proxy_server:app`。沿用当前请求／响应模型、认证后的 `UserAPIKeyAuth`、Repository、Prisma 与缓存，无需第二个 FastAPI 应用、业务数据库表、后台任务或通用插件平台。[Proxy 装配][mount-org] · [官方目录结构][ee-routes]

1. **组织在路由装配时选定。** `proxy_server.py` 分别挂载 Key、日报、组织和企业 router。候选在组装 `organization_router` 时按“HTTP 方法＋完整路径”确定三条目标操作的唯一 handler，装配项目 router 与余下的原生路由。保留其余路由自身的依赖与社区权限，包括同路径的 `POST /organization/info` 和组织日报。`LITELLM_WORKER_STARTUP_HOOKS` 在 lifespan 执行，此前模块已探测许可并装配路由。候选采用静态装配，避免启动后修改路由表或全局覆盖依赖。[Key 挂载][mount-key] · [日报挂载][mount-daily] · [组织挂载][mount-org] · [企业挂载][mount-ee] · [同路径 POST][org-post-info] · [首次授权探测][license-init] · [lifespan Hook][worker-hook]
2. **组织权限、关系与缓存。** 创建按 Proxy 管理员权限，查询和更新按原生凭据、当前角色和目标组织核权。用当前原生关系构造响应，含所需成员及嵌套预算。调额提交时核对仍绑定的预算，同一操作内复用已经验证的事实。现有 `update_budget` 明确清理的是默认 Team 成员预算缓存，组织鉴权另按 `org_id` 缓存。用热 Key 验实效，必要时复用对应的原生失效机制。参考分支的 master 专用路径和自建月窗口 SQL 不进入产品。[权限][org-access] · [组织与预算提交][org-linked] · [现有失效范围][budget-evict] · [组织缓存][org-cache] · [原生失效发布][cache-pub]
3. **Key 签发与改绑各留一个参数接入点。** 候选在 `_common_key_generation_helper` 的签发参数准备，以及 `update_key_fn` 调用 `prepare_key_update_data` 的单 Key 更新准备，使用自研模块处理项目需要的标签。实现接收原始原生模型、已鉴权的操作者和必要的 Team／原 Key 快照，产出供本次原生提交使用的参数。继续使用现有角色／对象／字段检查、Key 生成与哈希、单次持久化、原生错误和提交后缓存失效。共用准备函数还有批量更新等调用者，选择范围限于已列操作和字段，其他企业字段及非目标路径按原生权限执行。字段处理、提交失败或模块缺失要有明确结果，禁止回包后再补写。[签发准备][key-gen-fields] · [原生签发提交][key-gen-write] · [单 Key 更新入口][key-update-order] · [其他调用方][key-bulk] · [原生更新与缓存][key-update-commit]
4. **保持原始 HTTP 契约。** 候选直接接收 Java 生成的原始请求。保留非空顶层 `tags` 和 `metadata.tags`，更新省略 `duration`，原生把显式 `null` 解释为清除到期时间。`general_settings.custom_key_policy` 只返回准入决定和消息，无法承载字段处理或提交。旧 `KeyPolicy` 对 `dw-session-` 别名、模型和路由的项目约定留在 Java。旧签发还读取当前 Tag schema 中不存在的 `daswork_organization_id`，候选使用 Java 已解析的部门归属和原生 Tag／Budget 关系。官方许可探测与全局许可状态沿用社区行为。[Java 字段][j-key-update] · [原生时长语义][update-expiry] · [策略返回值][key-policy] · [旧 Tag 查询][h-tag-col] · [当前 Tag 表][tag-schema] · [Java 归属解析][j-binding]

签发时只有 `POST /key/generate` 给共用函数传入标签处理器。`POST /key/update` 在单 Key 写入准备时接入，并向原生审计事件保留请求中的顶层标签和对应元数据。服务账号使用原生签发路径。创建组织时，受限管理员通过 `UserRepository` 读取用户行，逐个模型调用 `can_user_call_model`。审计沿用原生事件、操作者解析、快照脱敏、任务排空和 `LiteLLM_AuditLog`。配置及环境变量的显式关闭均生效。[项目 Key 处理](../../litellm/daswork_enterprise/daswork_enterprise/proxy/management_endpoints/key_management_endpoints.py) · [项目组织处理](../../litellm/daswork_enterprise/daswork_enterprise/proxy/management_endpoints/organization_endpoints.py) · [项目审计写入](../../litellm/daswork_enterprise/daswork_enterprise/proxy/management_helpers/audit_logs.py)

## 三步实施与本地验收

版本、相关配置、请求和初始数据与 11-26 授权样本一致时，直接引用其结果作为预期。缺少可比样本或候选出现新差异时，才用同版本官方授权镜像、独立的 PostgreSQL 和 Redis 补测对应操作。归档中标有 `ref` 的记录取官方一侧。[授权原生样本][w0-positive] · [历史 Docker 样本范围][docker-report]

### 1. 构建无官方企业包的社区镜像

从干净的社区基础层构建，固定 Core `1.109.1`、Proxy Extras `0.4.113` 和 Prisma 工具。上游 `proxy` extra 会安装官方企业包，上游 Dockerfile 会复制 `/app/enterprise`，源码树还含 `litellm/litellm/proxy/enterprise` 链接。构建上下文和依赖清单只选用社区 Proxy 所需内容。[依赖声明][proxy-deps] · [上游镜像复制][up-docker] · [历史构建器][old-build]

2026-11-28 **社区底包验证通过**。从固定 `uv.lock` 导出带哈希的 Proxy 依赖，排除企业包及只由它引入的依赖。Wolfi 构建遇到系统包下载 I/O 错误后，改用固定摘要的公开 Debian Python 基础层。公开 Core wheel 的七个接入文件与固定基线逐字节一致，Prisma CLI 为 `5.4.2`。镜像 `sha256:eb627bc80f4c5b522e32648d9cd017c0c2fb31c8421128ba5e3e56b09d3922d1` 的 12 个继承层扫描通过。禁网探针和运行容器均确认无官方企业包、无许可变量。[社区镜像构建器](../../management/litellm-runtime/build-community-v109-image.py) · [底包扫描及实测][local-parity]

同一社区底包从空库执行 225 个原生迁移，readiness 返回 `200`，许可报告为 `community/false`。普通 Key 的 Responses 返回 `200`，发送一次，4 个输入、2 个输出 token 仅入账一次，金额为 `0.00000808 CNY`。原 Key 分别用仅顶层 `tags` 和同时带两处标签的请求改绑，均为 `403`，原行保持。带非空标签签发也为 `403`，无新增 Key。底包验收时，五项仍待项目接入和成品对照。

首次接入时，从空库用原生 CLI 启动该镜像，确认 Prisma 完成迁移、`/health/readiness` 返回 `200`、许可状态为社区。签发一把普通 Key，调通一次 Responses，再用这把 Key 通过 HTTP 单独调用 `POST /key/update`，传入非空顶层 `tags`，记录缺包时的结果。真实 Java 调岗改绑留给第 3 步。[原生迁移][core-migrate] · [既有无许可样本][w0]

### 2. 接入三条组织路由和两个 Key 操作

按上文接入点，在 `litellm/daswork_enterprise/` 实现组织创建、查询、调额，以及带标签 Key 的签发与改绑。在装配测试中一次按 HTTP 方法和完整路径核对三条组织路由各有一个目标处理器，同路径的 `POST /organization/info` 仍由原生处理。Team 组织继承和成员 Key 时长仅在项目实际使用且无包后出现差异时补齐。重名、丢回包及并发改绑复用现有定向用例。回包丢失后只回读原对象，未确认时保留未知状态，避免重复签发或创建预算。[同路径 POST][org-post-info] · [Java 管理用例][j-admin-test] · [会话契约][j-key-test] · [历史改绑用例][h-rebind-test]

在现有部署选择器中增加 `DASWORK_NATIVE_VARIANT=community-v109`，复用 1.109 的 CLI、TLS、单 worker 和原生迁移，用镜像身份选择对应的许可检查。现有 `licensed-v109` 依赖有效许可，旧洁净室检查依赖自有 schema 和 W5 Hook。[变体选择][deploy-variant] · [镜像身份][deploy-image] · [数据库分支][deploy-db] · [旧 smoke][deploy-smoke] · [CLI 参数][compose-v109]

2026-11-28 首轮接入时的代码差异限于 Core 两个选择点及项目发行包、镜像和部署脚本。组织创建复用原预算，调额用 Prisma 关联写入，在同一事务内选中当前预算并保持重置时间，已用合成行验证该写入和回读。Key 先走原生核权，再在签发及单 Key 更新的写入准备中归一化标签。Java 诊断签发和会话签发都使用非空顶层标签，纳入同一操作。待同一候选验证路由唯一性、权限、拒绝后状态和实际 Java／Desktop 流程。

在 `deployments/daswork/` 为候选选定独立的 `DASWORK_ENV_FILE`。新环境运行 `./daswork init`，配置专用 `DASWORK_PROJECT` 和 `DASWORK_NATIVE_IMAGE`，然后执行 `./daswork build litellm`。按最终镜像 ID 检查一次全部继承层、符号链接及 wheel／安装元数据，确认无 `litellm-enterprise` 发行包或官方企业源码副本，并记录自研包来源。区分已安装依赖与未启用的可选 extra。[部署配置][deploy-doc] · [镜像分层检查][old-layers]

2026-11-28 **候选构建和路由检查通过**。隔离配置下 `./daswork build litellm` 产出 `sha256:8b4843369c6bff2c47bda60382e2d667ec87516696f87656ae6beaba34202fe6`。同一 ID 的 12 个继承层、链接、发行包及禁网探针通过。三条组织操作各由唯一项目 handler 提供，同路径的 POST 仍归原生，四条路由均在 OpenAPI 中。含 Compose 的 32 项部署测试通过。能力表继续保留五项“未验证”，待部署后核对官方对照及业务流程。[构建收据、镜像扫描、路由结果][local-parity]

2026-11-28 修正扩展包识别后，重新构建当时的候选镜像 `sha256:4513cab65d11fd9b7113d9f6ae7773cbcfc3948fe3ea37bf23c3e48a6c58a092`。12 个继承层及禁网探针通过，官方企业包和源码未检出，自研包从已安装的发行包导入。三条组织路由各有唯一项目 handler，原生 POST 查询及四条 OpenAPI 声明均在。32 项部署测试复跑通过。待用这个镜像在新隔离库完成业务复验。[最终镜像构建、分层及路由记录][local-parity]

### 3. 用同一候选跑通 Java、Desktop、预算和报表

使用同一配置执行 `./daswork up`。它在服务启动后自动调用 `smoke()`。候选的 smoke 核对七个服务的健康状态、TLS、管理入口和推理入口。确认运行容器的镜像 ID 与构建记录一致，环境中无 `LITELLM_LICENSE`，`enterprise` 和 `litellm_enterprise` 均不可导入，自研模块来自 `daswork-enterprise` 发行包，`/health/license` 返回 `has_license=false`、`license_type=community`。在部署验收中验证正常重启，只有重启或排障后需独立复核时才单跑 `./daswork smoke`。[启动器自动检查][up-smoke] · [推理入口][ingress] · [Compose 许可配置][compose-env] · [导入检查][old-audit] · [许可探针][license-probe]

2026-11-28 同一镜像通过七个服务与无许可 smoke。真实 Java 已建立组织、部门和五个员工，托管模型按给定价格通过连通性探测，凭据回读已脱敏。候选在首轮对照中被 Docker 虚拟机因内存不足终止，五项直接对照、Desktop 在途改绑、预算竞争和报表仍缺完整观测。已停止四个实验专用对照服务，并限制隔离 Java 的堆大小，恢复时保留同一 LiteLLM 镜像和数据卷。[启动、Java 与退出观测][local-parity]

2026-11-28 同一镜像恢复后再次通过部署 smoke。五项候选对照已逐一核对 HTTP 状态、拒绝后的行快照、关联预算和 Key 身份，并在能力表判为“一致”。直接探针由授权版创建 Team 管理员，社区版保留原生的 `400` 限制，使用隔离库中已有的 Team 管理员角色验证读写拒绝。项目 Java 只添加普通成员，真实组织、员工和模型流程已通过。三个 Java 定向测试类共 70 项通过，覆盖丢回包、签发和精确回读。Desktop 在途改绑、真实预算和费用报表待完成。[逐项对照与 Java 测试][local-parity]

首轮业务样本通过 Desktop 流式推理、Java 在途改绑、同 Key 的同步请求、注销撤销、共享预算竞争和零模型权限封禁。Java 部门日报在加载独立诊断组织后由 `UNKNOWN` 变为 `OBSERVED`，两个叶部门各一笔、共同祖先及组织各两笔，CSV 字节相同。收尾发现仅有源码的同名命名空间会误触发可选扩展导入，已加发行包入口判断。首轮记录保留作定位依据，最终镜像将在新的隔离数据卷上复跑。[首轮业务观测][local-parity]

2026-11-28 缓存修复前的镜像在新的独立测试库完成 225 个原生迁移，七个服务通过启动 smoke。运行容器与构建收据的镜像 ID 相同，许可报告为 `community/false`，环境中无许可变量。同一镜像实测五项必接操作的成功、拒绝及数据库状态，与官方对照判为“一致”。真实 Java、Desktop、报表及预算的最终复验仍在执行。[最终运行探针及五项逐条判定][local-parity]

2026-11-28 缓存修复前的镜像通过真实 Java 的组织、四个下级部门、五个员工和托管模型流程。Desktop 经实际 Codex app server 完成流式推理，在途由 Java 改绑原 Key。两笔各发一次、各记 `0.00000808 CNY`，分别计入旧、新叶部门，共同祖先和组织各计两笔。注销后返回 `401`、零发送、零费用。独立诊断主体启用后，Java 与原生日报计数、token、金额相符，组织 CSV 字节一致。额度调整、共享预算和正常重启继续在同一镜像验收。[Desktop、Java 和账单记录][local-parity]

调额初测在已有活动的组织中直接预置余额，额度已写成 `90`，紧接的请求仍发送一次并入账。复用已入账余额，通过真实 Java 再次完成 `100 → 90`，回读为 `VERIFIED`，同一 Key 首次请求为 `422`、零发送、零费用。继续核对更短缓存窗口和正常重启。共享预算竞争、跨组织费用隔离及零模型授权封禁均通过。[Java 调额和业务拒绝记录][local-parity]

用已入账余额并在上游暂缓旧额度已获放行的请求，Java 在 `1.59` 秒内完成预算库写入，之后的热 Key 请求仍返回 `200`，额外发送并入账一次。该样本排除了临时预置余额这一前提。组织预算已提交，鉴权仍可在缓存有效期内读取旧额度。调额处理现已接入原生缓存失效和广播，在成功提交后使该组织的鉴权缓存失效。继续用新镜像核对两个时间窗口和全量本地验收。[短缓存窗口实测][local-parity]

固定摘要的授权对照也补测了同样的短窗口。旧额度的首笔在上游暂缓，原生 `PATCH /organization/update` 返回 `200` 并保留原预算关联、余额、周期和重置时间。约 `1.596` 秒时，同一 Key 第二笔仍为 `200`、一次发送、一次入账。缓存到期后为 `422`、零发送、零费用。新镜像须复测相同输入和时序，并按表中规则保留差异。[授权短窗口对照][local-parity]

修复镜像 `sha256:021192646c3b3ea35b69709c8702ad0591ec00234127392031458d935920dbdc` 已通过 12 个继承层、禁网导入和路由唯一性检查。OpenAPI 保留四条组织入口，新增本地测试卷已启动空库复验。[修复版构建、镜像及路由记录][local-parity]

修复镜像在新空库完成 225 个原生迁移，七个服务 smoke 通过，运行时为 `community/false`，无 `LITELLM_LICENSE`。常规五项对照的成功、拒绝、关联行与费用结果一致。组织调额的短缓存窗口在同一请求、初态和时序下确认为有差异，保留在能力表。继续用该镜像复验真实业务。[最终直接对照与短缓存窗口][local-parity]

同一修复镜像已完成本地业务复验。管理页创建的部门经 Java 落到原生 Team、Tag 和预算。真实 Desktop 流式调用 `/v1/responses`，Java 在途改绑后，同一 Key 同步调用 `/responses`。两笔各发送一次，各计 `0.00000808 CNY`。两个叶部门、共同祖先及组织日报均对上，Java CSV 与原生导出字节一致。跨组织明细隔离、封禁、撤销均通过，并发改绑返回 `200` 和 `409`，原 Key 保留身份及到期时间，改绑和随后发生的费用落在胜出的部门。[业务实测][local-parity]

Java 调额 `100 → 90` 回读为 `VERIFIED`，保留原预算、余额、周期和重置时间，热 Key 请求返回 `422`，零发送、零费用。在短缓存窗口内复跑真实 Java 也得到同一拒绝。共享祖先预算竞争只放行一笔，另一笔 `422`、零发送、零费用。正常重启后镜像 ID 相同，两笔费用、原组织预算和拒绝结果均复核通过。叶部门零额度放行仍复现，记录为“替换与基线一致、业务问题待修”（#13）。部署测试 32 项、Java 定向测试 70 项通过。[预算、验收和重启证据][local-parity]

离线核对了固定授权镜像中的组织鉴权和预算管理源码。两套测试容器均沿用 5 秒默认值，授权版调额清理默认 Team 成员预算缓存，候选在提交后另用原生机制使目标组织的鉴权缓存失效。授权版的 Java 环境在准备测试夹具时因容器内存不足退出，未测到 Java 回读 `VERIFIED` 后的精确时序。固定授权镜像的直接 HTTP 对照和候选镜像的真实 Java 拒绝记录均已取得。[组织鉴权缓存][org-cache] · [预算写入失效][budget-evict] · [补查记录][local-parity]

2026-11-28 用户确认，将 `100 → 90` 调额后短缓存窗口内的发送和入账差异作为本地验收例外。能力表仍保留调额“有差异”。同一镜像通过官方企业包及源码排除检查、社区许可检查和真实 Java、Desktop、预算与费用报表验收。16:22 恢复隔离候选后，`./daswork up` 再次通过七个服务和双入口检查，活动镜像及当前构建输入指纹与收据相符。该次验收对应 16:22 的历史镜像。[最终逐项判定与验收例外][local-parity]

通过管理页面和真实 Java 适配器建立测试组织、同一上级下的两个叶部门及员工，另用隔离组织的凭据验权限。部门日报使用已配置的独立诊断主体，成员、模型、凭据和健康探测沿用既有定向用例。管理审计使用同一候选与固定授权版的专用写入样本。整轮固定候选镜像 ID，使用可计数的本地 HTTPS 上游。验收记录同时保存了测试 JVM 内存上限的调整。

| 操作 | 通过条件 |
| --- | --- |
| 组织创建、查询与权限 | 用同一批组织、月预算和角色凭据完成 Java 创建与回读，按前表分别记录 POST 创建、GET 查询与 PATCH 调额的成功及拒绝结果。读请求保留可见字段，写请求回读目标对象和原预算。[授权读样本][w0-positive] · [授权写样本][docker-org-key] |
| Key 与调岗前后的两笔推理 | Java 按原契约签发会话 Key。首笔推理到达测试上游后暂缓返回，由 Java 按原指纹改绑这把 Key。待 Java 回读确认后，完成首笔请求，再用这把 Key 发第二笔。签发和改绑都带顶层 `tags` 和 `metadata.tags`，改绑省略 `duration`。按原别名核对指纹、用户和到期时间不变，Team、部门和祖先标签随改绑生效。两笔覆盖同步、SSE 及两条 Responses 路由，其中一笔由 Desktop 经 Codex app server 发起，一笔附客户端标签以验证可信标签仍生效。零模型权限时 Key 为 `blocked`，撤销后新请求被拒、零发送、零扣费。[Java 精确回读][j-key-read] · [原生标签合并][tag-merge] |
| 消费明细、日报与 CSV | 沿用上述两笔调用。在默认 `num_retries: 0`、非缓存成功的条件下，每笔一次上游发送、一笔有效费用。按请求／调用 ID 核对 SpendLogs 的指纹、模型和费用，其他组织应看不到明细。待异步入账后，按日期核对组织和 Tag 日报的请求数、token 和金额增量。原部门和新部门各计一笔，共同祖先计两笔。组织 CSV 在同一筛选下与原生导出的字节一致。沿用历史定价及 4 个输入、2 个输出 token 时，每笔应计 `0.00000808 CNY`。[部署重试设置][retries] · [CSV 行结构][export-row] · [调岗费用样本][docker-business] · [报表与诊断主体][docker-reports] |
| 组织调额与共享预算竞争 | 在独立预算样本中预热有效 Key。Java 将组织额度 `100 → 90` 后，核对仍是原 `budget_id`，累计消费、周期和重置时间不变。用该 Key 发起一笔旧额度可用、新额度不足的请求，应拒绝且零发送、零扣费。再让两把 Key 竞争只够一次请求的共享祖先额度，核对一笔成功，另一笔零发送、零扣费。[Java 调额][j-org-update] · [预算与并发样本][docker-budget] |

本地接入以同一最终镜像验收。镜像和运行环境须通过无官方企业包、无许可检查。五个操作中，组织调额的已确认短缓存窗口单列为例外，其余结果须与授权版一致。Key 入口范围、组织模型权限、管理审计，以及 Java、Desktop 的预算、Key 生命周期和费用归属均须实测通过。[本地验收记录][local-parity]

## 专项复测与存量切换

| 触发条件 | 复测内容 |
| --- | --- |
| 接口声明、方法或响应模型发生变化 | 核对受影响操作的 OpenAPI 声明与实际响应。 |
| 预算重置或时区逻辑变更，或出现周期、日报日期差异 | 复测上海跨月的预算重置、在途费用及日报分日。[跨月样本][docker-month] |
| Redis、PostgreSQL 或费用写入／恢复逻辑、配置变更，或出现漏记、重复入账 | 复测对应依赖短故障、恢复后的最终费用与预算。[故障样本][docker-budget] |
| 启用或改动重试、响应缓存，或观察到发送次数异常 | 分别核对重试的实际发送次数和暖缓存命中的零发送，并对照原生费用。[重试与缓存样本][docker-retry] |

**实际切换存量部署前**，用同一最终候选在存量副本演练一次。核对 `_prisma_migrations`、已有组织预算、Key 和待写费用。有 `1.106.0` 旧 `db push` 库、旧 Tag 扩展或队列时，再处理相应迁移。暂停新流量和管理写入，由当前写入方排空在途及待写费用，核账并留存快照。停原写入方后才启动候选，保持单一费用写入方。回切前同样排空并保全新增费用，避免旧快照覆盖新账。用同一把原 Key 在原版、候选和回切版各发一笔，核对指纹、历史记录和费用增量。待写或差额未确认时暂停切换。[历史切换实现][h-cutover] · [迁移与回切记录][migration-run] · [待写费用预检问题][known-issues]

授权版已记录叶部门零额度仍放行（#13）、上海日报错日（#15）、Team 与组织冲突（#16）、待写费用未阻止切换（#17）及 Redis 恢复延迟（#18）。两版复现同一问题时，分别记录“替换与基线一致”和“业务问题待修”。签名席位边界（#14）属于商业许可范围。真实供应商账单与生产上线另行验收，本地计数上游提供的是可核对的发送与计费样本。[已知问题与证据][known-issues] · [现行验收范围][scope]

[scope]: litellm-enterprise-rewrite-scope-20261125.md
[w0]: ../verification/litellm-enterprise-rewrite/2026-11-25-w0.json
[h-app]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/app.py#L582
[h-register]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/native.py#L381
[cr-lost]: https://github.com/Linnanli/dasWork/blob/751b04f2e2af8d3f0ebe9b14187a9acc4571a43b/litellm/daswork_enterprise/tests/test_ledger.py#L10305
[cr-tests]: https://github.com/Linnanli/dasWork/blob/751b04f2e2af8d3f0ebe9b14187a9acc4571a43b/litellm/daswork_enterprise/tests/test_contracts.py
[h-tag-patch]: https://github.com/Linnanli/dasWork/blob/843c63d875b74d2a25854053a7871d4bfc9a037b/management/litellm-runtime/tag-budget-v1/0001-native-tag-budget-recovery.patch
[h-price-patch]: https://github.com/Linnanli/dasWork/blob/843c63d875b74d2a25854053a7871d4bfc9a037b/management/litellm-runtime/off-peak-dates-v1/0001-retain-deployment-prices-and-explicit-off-peak-dates.patch
[w0-positive]: ../verification/litellm-enterprise-rewrite/2026-11-26-w0-licensed.json
[local-parity]: ../verification/litellm-enterprise-rewrite/2026-11-28-v109-local-parity.json
[docker-report]: ../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.md#L3
[ee-pkg]: ../../litellm/enterprise/pyproject.toml#L7
[ee-license]: ../../litellm/enterprise/LICENSE.md#L7
[core-pkg]: ../../litellm/pyproject.toml#L7
[org-router]: ../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L115
[ee-routes]: ../../litellm/enterprise/litellm_enterprise/proxy/enterprise_routes.py#L15
[ee-management]: ../../litellm/enterprise/litellm_enterprise/proxy/management_endpoints/__init__.py#L6
[h-org-contract]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/contracts.py#L62
[h-org-new]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/subjects.py#L225
[h-org-store]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/storage.py#L105
[org-new]: ../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L373
[org-repo]: ../../litellm/litellm/repositories/organization_repository.py#L30
[budget-api]: ../../litellm/litellm/proxy/management_endpoints/budget_management_endpoints.py#L39
[j-org-new]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java#L34
[h-org-info]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/subjects.py#L242
[h-org-auth]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/native.py#L333
[org-info]: ../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L1211
[org-access]: ../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L269
[j-org-read]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java#L157
[j-org-members]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java#L131
[h-org-update]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/subjects.py#L253
[h-org-limit]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/storage.py#L140
[h-org-write]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/native.py#L345
[h-org-budget-write]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/native.py#L563
[h-org-race]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/tests/test_contracts.py#L797
[org-update]: ../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L759
[org-linked]: ../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L802
[budget-update]: ../../litellm/litellm/proxy/management_endpoints/budget_management_endpoints.py#L127
[org-cache]: ../../litellm/litellm/proxy/auth/auth_checks.py#L4568
[j-org-update]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java#L150
[h-key-contract]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/contracts.py#L146
[h-key-issue]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/native.py#L490
[h-key-create]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/subjects.py#L400
[key-gen-fields]: ../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L1621
[key-premium]: ../../litellm/litellm/proxy/_types.py#L4638
[key-fields]: ../../litellm/litellm/proxy/management_endpoints/common_utils.py#L549
[key-late-tags]: ../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L1675
[j-key-gen]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyContract.java#L83
[j-key-issue]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java#L182
[h-key-update-contract]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/contracts.py#L189
[h-key-rebind]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/native.py#L532
[h-key-bind]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/subjects.py#L432
[h-key-store]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/storage.py#L171
[key-update-fields]: ../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L3050
[key-update-order]: ../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L4153
[key-update-commit]: ../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L4216
[j-key-update]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSessionKeyContract.java#L35
[ee-key-org]: ../../litellm/enterprise/litellm_enterprise/proxy/management_endpoints/key_management_endpoints.py#L25
[key-ee-call]: ../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L1571
[j-key-read]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java#L214
[h-key-new-contract]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/contracts.py#L181
[ee-key-duration]: ../../litellm/enterprise/litellm_enterprise/proxy/management_endpoints/key_management_endpoints.py#L6
[ee-key-params]: ../../litellm/enterprise/litellm_enterprise/proxy/management_endpoints/key_management_endpoints.py#L35
[docker-org-key]: ../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.md#L27
[h-key-fixture]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/tests/native_key_database.py
[h-key-disabled]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/tests/test_native_key_disabled.py
[h-tests]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/tests/test_contracts.py
[key-list]: ../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L7266
[key-auth]: ../../litellm/litellm/proxy/auth/user_api_key_auth.py
[j-diag-retired]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/model/NativeModelCheckHandler.java#L37
[h-subjects]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/subjects.py
[h-team-test]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/tests/test_contracts.py#L1008
[native-user]: ../../litellm/litellm/proxy/management_endpoints/internal_user_endpoints.py#L480
[native-team]: ../../litellm/litellm/proxy/management_endpoints/team_endpoints.py#L1612
[route-checks]: ../../litellm/litellm/proxy/auth/route_checks.py
[h-storage]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/storage.py
[h-org-budget-test]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/tests/test_contracts.py#L676
[tag-api]: ../../litellm/litellm/proxy/management_endpoints/tag_management_endpoints.py#L256
[h-ledger]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/ledger.py
[h-batch]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/batching.py
[h-schema]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/schema.sql
[h-compete]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/tests/test_ledger.py#L8374
[org-budget-check]: ../../litellm/litellm/proxy/auth/auth_checks.py#L7600
[auth-tag]: ../../litellm/litellm/proxy/auth/auth_checks.py#L1389
[tag-merge]: ../../litellm/litellm/proxy/litellm_pre_call_utils.py#L2482
[reserve]: ../../litellm/litellm/proxy/spend_tracking/budget_reservation.py#L635
[writer]: ../../litellm/litellm/proxy/db/db_spend_update_writer.py
[reset]: ../../litellm/litellm/proxy/common_utils/reset_budget_job.py
[h-report]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/reporting.py#L314
[h-report-sql]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/reporting_sql.py
[h-report-tests]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/tests/test_reporting.py
[daily-routes]: ../../litellm/litellm/proxy/management_endpoints/daily_activity_routes.py#L628
[daily-scope]: ../../litellm/litellm/proxy/management_endpoints/daily_activity_scopes.py#L160
[daily-common]: ../../litellm/litellm/proxy/management_endpoints/common_daily_activity.py#L1116
[j-daily]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageApiAdapter.java#L32
[j-csv]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeUsageCsvApiAdapter.java#L32
[tag-daily]: ../../litellm/litellm/proxy/management_endpoints/tag_management_endpoints.py#L735
[spend-logs]: ../../litellm/litellm/proxy/spend_tracking/spend_management_endpoints.py#L2497
[j-tag-daily]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeDepartmentUsageApiAdapter.java#L27
[j-log]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeLogApiAdapter.java#L30
[h-resp-tests]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/tests/test_native_responses_disabled.py
[h-inference]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/inference.py
[h-security]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/security.py
[resp-api]: ../../litellm/litellm/proxy/response_api_endpoints/endpoints.py#L298
[desktop]: ../../desktop-app/src/main/taskExecution/NativeCreation.ts#L515
[h-model]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/model_management.py
[h-provider]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/tests/test_provider_transport.py
[model-api]: ../../litellm/litellm/proxy/management_endpoints/model_management_endpoints.py
[health-api]: ../../litellm/litellm/proxy/health_endpoints/_health_endpoints.py#L1558
[j-model]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeModelApiAdapter.java#L185
[j-health]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeModelHealthApiAdapter.java#L20
[price-gap]: litellm-enterprise-rewrite-inventory-20261125.md#L136
[cred-api]: ../../litellm/litellm/proxy/credential_endpoints/endpoints.py#L315
[j-cred]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeCredentialApiAdapter.java#L43
[j-audit]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeSubjectService.java#L38
[audit-write]: ../../litellm/litellm/proxy/management_helpers/audit_logs.py#L28
[ee-audit]: ../../litellm/enterprise/litellm_enterprise/proxy/audit_logging_endpoints.py#L69
[inventory]: litellm-enterprise-rewrite-inventory-20261125.md#L38
[mount-org]: ../../litellm/litellm/proxy/proxy_server.py#L21858
[mount-key]: ../../litellm/litellm/proxy/proxy_server.py#L21851
[mount-daily]: ../../litellm/litellm/proxy/proxy_server.py#L21853
[mount-ee]: ../../litellm/litellm/proxy/proxy_server.py#L21892
[org-post-info]: ../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L1252
[license-init]: ../../litellm/litellm/proxy/proxy_server.py#L1149
[worker-hook]: ../../litellm/litellm/proxy/proxy_server.py#L1551
[budget-evict]: ../../litellm/litellm/proxy/management_endpoints/budget_management_endpoints.py#L204
[cache-pub]: ../../litellm/litellm/proxy/common_utils/auth_cache_invalidation_pubsub.py#L213
[old-org-factory]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L1725
[old-key-factory]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L2498
[key-gen-write]: ../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L1809
[key-bulk]: ../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L3414
[update-expiry]: ../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L3062
[key-policy]: ../../litellm/litellm/proxy/management_endpoints/key_management_endpoints.py#L408
[h-tag-col]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/subjects.py#L74
[tag-schema]: ../../litellm/schema.prisma#L698
[j-binding]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeKeyBindingResolver.java#L22
[deploy-doc]: ../../deployments/daswork/README.md#启动
[proxy-deps]: ../../litellm/pyproject.toml#L88
[up-docker]: ../../litellm/Dockerfile#L164
[core-migrate]: ../../litellm/litellm/proxy/proxy_cli.py#L1648
[compose-v109]: ../../deployments/daswork/compose.yaml#L223
[deploy-variant]: ../../deployments/daswork/scripts/deploy.py#L80
[deploy-image]: ../../deployments/daswork/scripts/deploy.py#L263
[deploy-db]: ../../deployments/daswork/scripts/deploy.py#L306
[deploy-smoke]: ../../deployments/daswork/scripts/deploy.py#L373
[compose-env]: ../../deployments/daswork/compose.yaml#L189
[old-build]: https://github.com/Linnanli/dasWork/blob/76d9cad140be08879017038afbe0eab77799cf62/management/litellm-runtime/build-clean-room-image.sh#L37
[old-audit]: ../../management/litellm-runtime/verify-clean-room-image.py#L18
[old-layers]: ../../management/litellm-runtime/verify-clean-room-image.py#L63
[license-probe]: ../../litellm/litellm/proxy/health_endpoints/_health_endpoints.py#L1918
[ingress]: ../../deployments/daswork/inference.nginx.conf#L9
[j-admin-test]: ../../management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapterTest.java
[j-key-test]: ../../management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeSessionKeyContractTest.java
[h-rebind-test]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/tests/test_ledger.py#L3467
[retries]: ../../deployments/daswork/native.yaml#L15
[docker-business]: ../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.md#L24
[export-row]: ../../litellm/litellm/types/repositories/daily_activity.py#L111
[h-cutover]: https://github.com/Linnanli/dasWork/blob/b822a984fa8f7a610f6be9f6652e4353ec9636f4/litellm/daswork_enterprise/cutover.py
[migration-run]: ../verification/litellm-enterprise-rewrite/2026-11-26-w5-w8-licensed.json
[known-issues]: ../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.md#L37
[docker-budget]: ../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.md#L26
[docker-month]: ../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.md#L25
[docker-retry]: ../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.md#L28
[up-smoke]: ../../deployments/daswork/scripts/deploy.py#L570
[docker-reports]: ../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.md#L29
[parity-pending]: ../verification/litellm-enterprise-rewrite/2026-11-26-w0-licensed.json#L10
[parity-org-roundtrip]: ../verification/litellm-enterprise-rewrite/2026-11-26-w0-licensed.json#L107
[parity-org-fields]: ../verification/litellm-enterprise-rewrite/2026-11-26-w0-licensed.json#L141
[parity-org-roles]: ../verification/litellm-enterprise-rewrite/2026-11-26-w0-licensed.json#L342
[parity-writes]: ../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.json#L1147
[parity-org-duplicate]: ../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.json#L1166
[parity-key-duplicate]: ../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.json#L1178
[parity-key-issue]: ../verification/litellm-enterprise-rewrite/2026-11-26-w0-licensed.json#L242
[parity-key-move]: ../verification/litellm-enterprise-rewrite/2026-11-26-w0-licensed.json#L286
[parity-patch-input]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1Contracts.java#L43
[parity-org-metadata]: ../../litellm/litellm/proxy/management_endpoints/organization_endpoints.py#L779
[parity-org-limit]: ../verification/litellm-enterprise-rewrite/2026-11-26-docker-acceptance.json#L1028
[parity-java-error]: ../../management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeV1AdminAdapter.java#L252

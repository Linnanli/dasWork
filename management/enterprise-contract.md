# 企业管理 W02 实施契约

业务模式由服务端 `enterprise.enabled` 决定，旧开发部署保持关闭；新验收部署启用。所有下列 HTTP 路由相对后端 `/enterprise`，前端仍经 `/api` 代理。ID 返回十进制字符串，时间返回 ISO-8601 UTC；角色为 `ENTERPRISE_ADMIN / DEPARTMENT_ADMIN / EMPLOYEE`，账号状态为 `PENDING / ACTIVE / DISABLED`。

响应沿用 `{code:200,msg,data}`；失败使用实际 HTTP 状态及 `{code,msg,errorCode,correlationId,retryAfterSeconds?}`。写请求带 `commandId`、`reason`，修改已有对象另带 `expectedVersion`。命令结果和普通响应不包含密码、哈希或重置码。以下字段之外可增加脱敏元数据，不能扩大权限。

## 公共 Java 接口

包 `org.dromara.web.enterprise`，位于 ruoyi-admin。核心服务提供：

- `EnterpriseActor` record：`long userId, String login, String role, String purpose, long authVersion`。
- `EnterpriseSessions.requireActor()`：从当前请求取已校验 Actor；`requireEnterpriseAdmin()` 与 `requireManagement()` 可由调用方检查 role。
- `EnterpriseStore.jdbc()` 返回 JdbcTemplate；`tx(Supplier<T>)`；`lockInstance()` 锁控制行；`user(long)` 返回数据库 snake_case 字段 Map。
- `EnterpriseStore.command(actor, commandId, type, target, input, Supplier<Map<String,Object>>)`：控制行锁、同事务命令去重与结果落库；同编号不同操作者/内容拒绝。回调使用 `audit(actor, action, objectType, objectId, before, after, reason)` 保存同事务成功审计。结果 Map 原样作为响应 data。
- `EnterpriseException(String code, String message, int httpStatus)`。
- `CredentialDeliveryService.issue(actor,userId,kind)`：生成随机临时凭据、更新用户批次/到期/认证版本，返回 `{deliveryId,expiresAt,kind}`，不含明文；`claim(actor,deliveryId)` 一次返回 `{deliveryId,expiresAt,items:[{userId,login,credential,kind}]}`。issue/claim 独立加密副本存非持久化 Redis，PG 只存交付元数据；遗失/副本丢失须显式重发，不自动生成。
- `EnterpriseScopeService.requireEnterpriseAdmin(actor)`、`visibleDepartmentIds(actor)`、`canReadPerson(actor,id)`、`requirePersonRead(actor,id)`。

组织服务向导入提供校验/写入辅助方法，具体签名由组织与导入负责人直接协调；不得绕过 Store.command 外层事务或审计。

## 数据库扩展（PostgreSQL）

保留上游表结构和稳定 ID，无演示用户、部门、角色及业务数据。固定三角色由部署 SQL 建立（role_key 同上述枚举），复用 sys_user_role，单用户只关联一个固定角色。

- sys_user 扩长 user_name64、nick_name80、email254、password255；新增 `job_number varchar(64), account_status varchar(16) NOT NULL DEFAULT 'PENDING', disabled_previous_status varchar(16), version bigint NOT NULL DEFAULT 1, auth_version bigint NOT NULL DEFAULT 1, credential_hash varchar(255), credential_kind varchar(16), credential_generation bigint NOT NULL DEFAULT 0, credential_expires_at timestamptz`。账号 lower(user_name) 唯一且不排除 disabled/deleted；非空工号唯一。
- sys_dept 扩长 dept_name80、email254；新增 `dept_code varchar(64), version bigint NOT NULL DEFAULT 1`，code 唯一且不可变。
- `enterprise_instance(id integer PRIMARY KEY CHECK(id=1), state varchar(24), first_admin_id bigint, root_dept_id bigint, organization_version bigint NOT NULL DEFAULT 1, version bigint NOT NULL DEFAULT 1, initialized_at timestamptz)`；新库显式插入 NOT_INITIALIZED 控制行。
- `enterprise_management_scope(user_id bigint, dept_id bigint, include_children boolean NOT NULL DEFAULT true, PRIMARY KEY(user_id,dept_id))`。
- `enterprise_command(command_id varchar(128) PRIMARY KEY, actor_id bigint, command_type varchar(64), target varchar(128), request_hash varchar(64), result jsonb, created_at timestamptz)`。
- `enterprise_audit(id bigserial PRIMARY KEY, actor_id bigint, actor_login varchar(64), action varchar(64), object_type varchar(32), object_id varchar(128), before_value jsonb, after_value jsonb, reason varchar(500), result varchar(32), created_at timestamptz)`。
- `enterprise_delivery(id varchar(128) PRIMARY KEY, user_id bigint, generation bigint, kind varchar(16), expires_at timestamptz, claimed_at timestamptz, invalidated_at timestamptz, created_by bigint, created_at timestamptz)`；无可恢复凭据列。
- `enterprise_import_row(batch_id,row_number,result jsonb,created_at)`：每行结果与成功行变更、审计同事务提交，主键 `(batch_id,row_number)`。
- `enterprise_import_batch(id varchar(128) PRIMARY KEY, actor_id bigint, kind varchar(16), mode varchar(16), state varchar(24), file_hash varchar(64), organization_version bigint, preview jsonb, result jsonb, created_at timestamptz, expires_at timestamptz)`。

新增业务组织/角色/人员修改均递增 organization_version；导入保留预览版本作为观察元数据，提交逐行检查对象版本和当前权限，其他无关组织变动不阻断全文件。审计前后值保留必要发生时组织快照，历史不重写。

## HTTP 接口

### 初始化、会话与凭据

- GET `/setup/status` -> `{mode:'TEMPLATE'|'ENTERPRISE',state:'NOT_INITIALIZED'|'READY'|'BLOCKED'}`。模板模式此接口也公开可用。
- POST `/setup` `{enterpriseName,login,name,password,confirmPassword,commandId}` -> `{state:'READY'}`，企业名称必填，1–80 字且不含控制字符。无额外口令或验证码；并发一成功。同一事务中创建以企业名称命名的唯一根部门、首位企业管理员及其部门归属，最后设置初始化完成标记；任何失败全部回滚。根部门可改名，不能删除、停用或移动。后续部门统一挂在根部门下，新增时未指定上级则默认根部门；新增人员必须选择存在且启用的主部门。
- POST `/auth/login` `{login,password}` -> `{token,purpose:'NORMAL'|'PASSWORD_CHANGE',user:{id,login,name,role,state},expiresAt?}`。不将 token 写URL或日志。
- GET `/auth/me` -> `{id,login,name,role,state,version,purpose,expiresAt?}`。
- POST `/auth/activity` `{}`：只由真实界面交互触发续空闲，节流30秒；轮询/SSE不调用。
- POST `/auth/change-password` `{password,confirmPassword,commandId}` -> 与登录相同会话返回结构；受限凭据校验原到期及批次。
- POST `/auth/reset-login` `{login,code}` -> PASSWORD_CHANGE 会话。
- POST `/auth/logout` `{}` -> `{}`。
- POST `/people/{id}/credentials` `{kind:'INITIAL'|'RESET',expectedVersion,commandId,reason}` -> `{deliveryId,expiresAt,kind,version}`。
- POST `/deliveries/{id}/claim` `{}` -> 上述一次领取 DTO；普通详情/命令结果只含交付状态。
- GET `/deliveries/{id}` -> `{deliveryId,state,expiresAt,kind}`。
- GET `/commands/{commandId}` -> `{commandId,result}` 或不存在；业务命令仅当前企业管理员可查。本人可查询自己的改密命令元数据；原操作者降级后不会保留业务结果访问权。所有结果均不含敏感值。

### 组织与人员

- GET `/departments` -> `{items:[{id,code,name,parentId,parentCode,status:'ACTIVE'|'DISABLED',version}]}`，无权限祖先不返回。
- POST `/departments` `{code,name,parentId?,commandId,reason}` -> 部门 DTO（含 `isRoot`）；未指定上级时挂到企业根部门，不创建第二个根部门。
- PUT `/departments/{id}` `{name,parentId?,expectedVersion,commandId,reason}` -> 部门 DTO。
- GET `/departments/{id}/impact?parentId=...` -> `{childCount,memberCount,historyCount,version,models:{state:'NOT_INTEGRATED'},tasks:{state:'NOT_INTEGRATED'}}`。
- POST `/departments/{id}/status` `{status,expectedVersion,commandId,reason}`；DELETE `/departments/{id}` body `{expectedVersion,commandId,reason}`。
- GET `/people?departmentId&includeChildren=true&search&state&role&page=1&pageSize=20` -> `{items,total,page,pageSize}`。
- 人员 DTO `{id,login,name,departmentId,departmentCode,departmentName,jobNumber,email,role,state,version,updatedAt,managementScopes:[{departmentId,includeChildren}],models:{state:'NOT_INTEGRATED'},usage:{state:'NOT_INTEGRATED'},tasks:{state:'NOT_INTEGRATED'}}`。
- POST `/people` `{login,name,departmentId,jobNumber?,email?,commandId,reason}` -> 人员 DTO + `{deliveryId,expiresAt}`。
- GET `/people/{id}` -> 人员 DTO。
- PUT `/people/{id}` `{name,departmentId,jobNumber?,email?,expectedVersion,commandId,reason}` -> 人员 DTO。
- GET `/people/{id}/impact?departmentId=...` -> `{version,managementScopesUnchanged:true,historyUnchanged:true,models:{state:'NOT_INTEGRATED'},budget:{state:'NOT_INTEGRATED'},tasks:{state:'NOT_INTEGRATED'}}`。
- PUT `/people/{id}/role` `{role,managementScopes:[{departmentId,includeChildren}],expectedVersion,commandId,reason}` -> 人员 DTO。
- POST `/people/{id}/status` `{state:'ACTIVE'|'DISABLED',confirmationLogin,expectedVersion,commandId,reason}` -> 人员 DTO（重新启用恢复之前状态，不强制ACTIVE）。
- GET `/people/{id}/history?page=1&pageSize=20&action&result` -> `{items,total,page,pageSize}`；条目 `{id,actorLogin,action,before,after,reason,result,createdAt}`，仅企业管理员。

### 导入

- GET `/imports/capacity` -> `{configured,validated,maxBytes,maxRows}`；只有configured&&validated可上传。
- GET `/imports/template?kind=DEPARTMENTS|PEOPLE` -> xlsx。
- POST `/imports/preview` multipart `{file,kind:'DEPARTMENTS'|'PEOPLE',mode:'ADD'|'UPDATE'|'UPSERT'}` -> `{batchId,kind,mode,state,version,counts:{added,updated,moved,errors},rows:[{rowNumber,action,object,before,after,errors:[{code,message}]}]}`。
- GET `/imports/{batchId}` -> 同预览 DTO，完成后另含result。已开始但未完成为`COMMITTING`，另含`progress:{batchId,state:'COMMITTING',processedRows,totalRows,counts,items,rows}`；`rows`合并已处理行状态，`items`含成功行及凭据交付引用，无密码。已开始的批次可在预览过期后续跑；旧版本已有行结果的批次同样视为已开始。
- POST `/imports/{batchId}/commit` `{commandId,expectedVersion,reason}` -> `{batchId,state:'COMMITTED',counts,items:[{id,login?,code?,deliveryId?,expiresAt?}],rows:[{rowNumber,object,action,state:'SAVED'|'FAILED',errors}]}`；无密码。
- 首次提交在公共命令预留的同一事务内将批次标记为`COMMITTING`，随后按预览动作和对象版本逐行保存。UPSERT的新增行不会转为更新并覆盖预览后出现的对象；文件内重复账号/部门编码错误在提交时保留。预览过期只阻止尚未开始的批次，续跑仍校验当前权限、预览版本和原命令内容。
- GET `/imports/{batchId}/errors` -> 无密码的CSV错误报告（产品上传仍仅xlsx）。

## 验收隔离

新 Compose 项目/端口/PG数据卷/Redis命名空间均独立；不得清空旧库。尚未接入W03/W04不计I01/I06通过。I02需要真实API、PG与脱敏审计证据，失败/未测不得标绿。

## 来源限速与运维审计

来源限速默认使用连接对端地址。只有 `enterprise.trusted-proxy-hosts` 显式配置的对端才可使用单个有效 IP 字面量的 `X-Real-IP`；不接受客户端自行提交的 `X-Forwarded-For`。Compose 仅配置内部 `frontend`，Nginx 覆盖来源头；直接运行后端默认不信任代理头。

`dascowork-admin recover-admin` 不启动 HTTP 服务。它校验真实 Unix 身份，在终端读取原因和账号确认，仅恢复已有、未禁用的企业管理员。成功审计随凭据变更提交；不存在、禁用、确认不符或事务失败等拒绝结果另以独立事务记录脱敏失败审计。部署宿主的 sudo 规则及运维身份必须在交付环境验收。

## 原模板菜单和企业会话适配

- GET `/enterprise/navigation`：返回当前用户的原模板路由树、兼容原页面的脱敏 `userInfo`、真实 `modules` 启用状态。企业管理员读取数据库中的原菜单；部门管理员仅得到原用户菜单及其上级目录，人员数据限定在授权范围内且只读。前端补首页，人员统一使用“系统管理 → 用户管理”（`/system/user`），详情为 `/system/user/:id`；删除“组织人员”入口及 `/admin/people` 列表、详情路径，不重定向，保留原用户页面的查询参数。
- GET `/enterprise/roles`：仅企业管理员，返回三个固定角色和实际成员数。没有自定义角色或逐项授权入口。
- 原 `/system/user`、`/system/dept` 页面和完整表单保持为主体，查询 DTO 由 templateAdapter 适配；`/system/role` 接入固定角色页面；旧非 GET 接口关闭。原只读人员、部门、角色选项只向企业管理员开放，用于公告、岗位等模板表单。
- 字典、参数、菜单、岗位、公告、客户端、OSS 配置、日志、在线用户、缓存和代码生成接口沿用原控制器权限校验；统一过滤器先验证企业账号、会话用途、认证版本、闲置及绝对到期，只允许正常企业管理员使用。
- 会话适配只对正常企业管理员提供模板内部 `superadmin` 标记及菜单权限通配符；数据库仍保存一个固定业务角色，不为部门管理员或临时会话赋予此标记。
- 原模板服务继续使用既有日志、防重复提交和参数校验；企业账号、组织写入继续使用企业版本/命令/事务审计合同。
- SSE 通过 Authorization 请求头连接，消息轮询及 SSE 不触发企业活动续期。可选模块未编入或未启用时保留菜单并显示未启用。

## 2026-10-08 模板能力恢复补充

- 人员 DTO 增加 `phoneNumber/gender/remark/avatar/avatarUrl/createdAt/posts/postIds`，创建与修改复用原资料字段。岗位必须存在、启用且属于主部门；`postIds:[]` 显式清空。部门 DTO/写入增加 `deptCategory/orderNum/leader/phone/email/status`。
- GET `/people` 增加 `login/name/phoneNumber/beginTime/endTime`；状态 `ENABLED` 同时匹配待设置密码和已启用。GET `/people/export` 返回真实 XLSX，按当前筛选与权限导出，最大 10000 条，超限明确拒绝。
- DELETE `/people/{id}` `{commandId,reason,expectedVersion,confirmationLogin}`：逻辑删除、旧会话失效、账号不复用、保留历史。POST `/people/delete` `{commandId,reason,items:[{id,expectedVersion,confirmationLogin}]}`：1–100 人的原多选删除，一个命令事务；任一冲突或最后管理员保护拒绝则本次多选不删除。
- POST `/people/{id}/unlock` `{commandId,reason,expectedVersion}`：清除该账号连续登录失败等待，不启用已禁用账号或清除来源限流；原 GET 解锁旁路关闭。
- GET/PUT `/profile`：正常会话本人资料；写入带命令和读取版本，只能修改本人姓名、手机、邮箱、性别及头像。POST `/profile/avatar` multipart 图片复用原 OSS 服务，校验 PNG/JPEG、5 MiB、4096×4096；需部署可用 OSS。
- POST `/auth/own-password` `{oldPassword,password,expectedVersion,commandId}`：正常会话自主改密，15–128 字符策略，验证旧密码，旧会话撤销并换发正常会话；普通命令结果只存改密完成元数据，不存密码或令牌。
- 企业成功写入同时产生脱敏 `sys_oper_log`，不复制密码、重置码或请求正文；事务提交后清除原姓名/部门缓存。企业登录结果接入原登录日志。
- 导入预览不写业务数据；提交按文件顺序逐行重验并独立事务保存。行错误不阻止其他行，每行失败仅回滚该行。文件解析/容量错误拒绝上传，权限撤销或依赖不可用停止并保留已成功行。相同批次已完成行跳过，结果可重查；修复失败行需另开批次。更新空选填字段保持旧值，导入不修改角色、密码、状态或岗位。部门父行须先于子行。
- 导入开始前在独立事务中预留公共 `commandId` 及操作者/内容摘要，完成结果仍落在 `enterprise_command`。同编号用于另一批次或另一种操作时，在处理任何行之前拒绝；处理中查询命令结果返回不存在，可按原编号继续提交或查询批次行结果。V006 持久保存预留记录，不包含密码或令牌。
- 人员模板原五列兼容，新下载模板增加可选 `phoneNumber/gender/remark`；不接受角色/密码列。批次结果、错误报告、普通日志不含凭据。

V007 在已初始化旧库补建名为“企业”的根部门，将原顶级部门挂在它下面并重算祖级；仅将尚无部门的首管理员归属到根部门，保留有效成员归属、管理范围和已删除部门历史。迁移与记录同事务提交，重复执行不重复创建；无效树或初始化状态不一致时拒绝迁移。新空库仅增加结构，根部门由 Web 初始化创建。

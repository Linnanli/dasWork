# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop logout, disable and password reset revoke original session Keys without affecting independent sessions
- Location: tests/e2e/desktop-native-session.spec.ts:46:1

# Error details

```
TimeoutError: locator.click: Timeout 30000ms exceeded.
Call log:
  - waiting for getByRole('option', { name: '本地会话整链模型', exact: true })

```

# Page snapshot

```yaml
- generic [ref=f4e4]:
  - complementary [ref=f4e6]:
    - generic [ref=f4e7]:
      - menu [ref=f4e9]:
        - menuitem [ref=f4e10] [cursor=pointer]:
          - button "首页" [ref=f4e12]
        - menuitem [ref=f4e17] [cursor=pointer]:
          - button "appstore 当前预算" [ref=f4e19]:
            - generic [ref=f4e20]:
              - img "appstore" [ref=f4e22]
              - generic [ref=f4e25]: 当前预算
        - menuitem [ref=f4e26] [cursor=pointer]:
          - button "历史日志" [ref=f4e28]
        - menuitem [ref=f4e33] [cursor=pointer]:
          - button "appstore 模型与 Provider" [ref=f4e35]:
            - generic [ref=f4e36]:
              - img "appstore" [ref=f4e38]
              - generic [ref=f4e41]: 模型与 Provider
        - menuitem [ref=f4e42] [cursor=pointer]:
          - button "原生主体初始化" [ref=f4e44]
        - menuitem [ref=f4e49] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f4e51]
        - menuitem "系统管理" [expanded] [ref=f4e56] [cursor=pointer]
        - menu [ref=f4e62]:
          - menuitem [ref=f4e63] [cursor=pointer]:
            - button "用户管理" [ref=f4e65]
          - menuitem [ref=f4e70] [cursor=pointer]:
            - button "角色管理" [ref=f4e72]
          - menuitem [ref=f4e77] [cursor=pointer]:
            - button "菜单管理" [ref=f4e79]
          - menuitem [ref=f4e84] [cursor=pointer]:
            - button "部门管理" [ref=f4e86]
          - menuitem [ref=f4e91] [cursor=pointer]:
            - button "岗位管理" [ref=f4e93]
          - menuitem [ref=f4e98] [cursor=pointer]:
            - button "字典管理" [ref=f4e100]
          - menuitem [ref=f4e105] [cursor=pointer]:
            - button "参数设置" [ref=f4e107]
          - menuitem [ref=f4e112] [cursor=pointer]:
            - button "通知公告" [ref=f4e114]
          - menuitem "日志管理" [ref=f4e119] [cursor=pointer]
          - menuitem [ref=f4e125] [cursor=pointer]:
            - button "文件管理" [ref=f4e127]
          - menuitem [ref=f4e132] [cursor=pointer]:
            - button "客户端管理" [ref=f4e134]
        - menuitem "系统监控" [ref=f4e139] [cursor=pointer]
        - menuitem "系统工具" [ref=f4e145] [cursor=pointer]
        - menuitem "测试菜单" [ref=f4e151] [cursor=pointer]
        - menuitem [ref=f4e157] [cursor=pointer]:
          - button "AI会话" [ref=f4e159]
        - menuitem [ref=f4e164] [cursor=pointer]:
          - button "PLUS官网" [ref=f4e166]
      - generic [ref=f4e171] [cursor=pointer]
  - generic [ref=f4e174]:
    - banner [ref=f4e175]
    - banner [ref=f4e176]:
      - generic [ref=f4e177]:
        - generic [ref=f4e179]:
          - img "logo" [ref=f4e180]
          - generic [ref=f4e181]: DasWork
        - generic [ref=f4e185]:
          - button "搜索菜单" [ref=f4e187] [cursor=pointer]:
            - img "search" [ref=f4e189]
          - button [ref=f4e194] [cursor=pointer]:
            - img "bell" [ref=f4e196]
          - button "查询操作" [ref=f4e200] [cursor=pointer]
          - button "Gitee" [ref=f4e203] [cursor=pointer]:
            - img "github" [ref=f4e205]
          - button "文档" [ref=f4e209] [cursor=pointer]:
            - img "question-circle" [ref=f4e211]
          - button "全屏" [ref=f4e216] [cursor=pointer]:
            - img "fullscreen" [ref=f4e218]
          - button "语言" [ref=f4e222] [cursor=pointer]:
            - img "global" [ref=f4e224]
          - button "布局大小" [ref=f4e228] [cursor=pointer]:
            - img "column-height" [ref=f4e230]
          - button "布局设置" [ref=f4e234] [cursor=pointer]:
            - img "setting" [ref=f4e236]
          - generic [ref=f4e239] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f4e244]:
      - generic [ref=f4e245]:
        - generic [ref=f4e246]:
          - button "首页" [ref=f4e247] [cursor=pointer]
          - button "用户详情 close" [ref=f4e251] [cursor=pointer]:
            - generic [ref=f4e254]: 用户详情
            - img "close" [ref=f4e255]
        - button [ref=f4e258] [cursor=pointer]:
          - img "down" [ref=f4e260]
        - button "reload 刷新" [ref=f4e263] [cursor=pointer]:
          - img "reload" [ref=f4e265]
          - generic [ref=f4e268]: 刷新
      - generic [ref=f4e270]:
        - generic [ref=f4e271]:
          - navigation [ref=f4e272]:
            - list [ref=f4e273]:
              - listitem [ref=f4e274]: 系统管理
              - listitem [aria-hidden] [ref=f4e275]: /
              - listitem [ref=f4e276]: 用户管理
          - generic [ref=f4e277]:
            - generic [ref=f4e278]:
              - generic "native.employee · native.employee" [ref=f4e279]
              - generic [ref=f4e280]: 已启用
            - generic [ref=f4e285]:
              - generic [ref=f4e286]: 版本 6
              - button "arrow-left 返回列表" [ref=f4e289] [cursor=pointer]:
                - img "arrow-left" [ref=f4e291]
                - generic [ref=f4e294]: 返回列表
              - button "reload 刷新" [ref=f4e296] [cursor=pointer]:
                - img "reload" [ref=f4e298]
                - generic [ref=f4e301]: 刷新
        - generic [ref=f4e307]:
          - tablist [ref=f4e308]:
            - generic [ref=f4e310]:
              - tab "基础资料" [selected] [ref=f4e312] [cursor=pointer]
              - tab "角色与管理范围" [ref=f4e314] [cursor=pointer]
              - tab "有效模型与预算" [ref=f4e316] [cursor=pointer]
              - tab "模型使用统计" [ref=f4e318] [cursor=pointer]
              - tab "管理操作历史" [ref=f4e320] [cursor=pointer]
          - tabpanel "基础资料" [ref=f4e323]:
            - table [ref=f4e326]:
              - rowgroup [ref=f4e327]:
                - row [ref=f4e328]:
                  - rowheader "登录账号（不可变）" [ref=f4e329]
                  - cell "native.employee" [ref=f4e330]
                  - rowheader "姓名" [ref=f4e331]
                  - cell "native.employee" [ref=f4e332]
                - row [ref=f4e333]:
                  - rowheader "主部门" [ref=f4e334]
                  - cell "SESSION (SESSION)" [ref=f4e335]
                  - rowheader "工号" [ref=f4e336]
                  - cell "未填写" [ref=f4e337]
                - row [ref=f4e338]:
                  - rowheader "邮箱" [ref=f4e339]
                  - cell "未填写" [ref=f4e340]
                  - rowheader "手机号码" [ref=f4e341]
                  - cell "-" [ref=f4e342]
                - row [ref=f4e343]:
                  - rowheader "性别" [ref=f4e344]
                  - cell "未知" [ref=f4e345]
                  - rowheader "岗位" [ref=f4e346]
                  - cell "未分配" [ref=f4e347]
                - row [ref=f4e348]:
                  - rowheader "备注" [ref=f4e349]
                  - cell "-" [ref=f4e350]
                  - rowheader "账号状态" [ref=f4e351]
                  - cell "已启用" [ref=f4e352]
                - row [ref=f4e353]:
                  - rowheader "版本" [ref=f4e354]
                  - cell "6" [ref=f4e355]
                  - rowheader "更新时间" [ref=f4e356]
                  - cell "2026/11/2 22:25:04" [ref=f4e357]
            - generic [ref=f4e358]:
              - button "编辑基础资料" [ref=f4e360] [cursor=pointer]
              - button "生成重置码" [active] [ref=f4e363] [cursor=pointer]
              - button "禁用账号" [ref=f4e366] [cursor=pointer]
```

# Test source

```ts
  15  |   cleanupState: string;
  16  |   cleanupCode: string | null;
  17  | };
  18  | 
  19  | /** Actual app-server requests and existing public forms; no credential extraction or direct model client. */
  20  | export async function verifyNativeSecurityRevocation({
  21  |   deployment, admin, managementPage, primaryPage, employeeId, departmentId, modelName,
  22  |   workspaceRoot, launchClient, provisionUser, onGate, checkpoint, proof
  23  | }: {
  24  |   deployment: NativeSessionDeployment;
  25  |   admin: Enterprise;
  26  |   managementPage: Page;
  27  |   primaryPage: Page;
  28  |   employeeId: string;
  29  |   departmentId: string;
  30  |   modelName: string;
  31  |   workspaceRoot: string;
  32  |   launchClient: (suffix: string) => Promise<ElectronApplication>;
  33  |   provisionUser: (id: string) => Promise<void>;
  34  |   onGate: (id: string | undefined) => void;
  35  |   checkpoint: (name: string) => void;
  36  |   proof: Record<string, any>;
  37  | }) {
  38  |   for (const id of [employeeId, departmentId]) expect(id).toMatch(/^[1-9][0-9]*$/);
  39  |   const facts = async (actor = employeeId): Promise<SessionFact[]> => {
  40  |     expect(actor).toMatch(/^[1-9][0-9]*$/);
  41  |     return JSON.parse(await deployment.sql(`select coalesce(json_agg(x order by x.issued_at,x.ref),'[]'::json)
  42  |       from (select s.ref::text,s.actor_id::text as actor,s.auth_version::text as "authVersion",
  43  |       s.expires_at::text as "javaExpires",k.native_expires_at::text as "nativeExpires",
  44  |       k.native_fingerprint as fingerprint,s.issued_at,s.issued_at::text as "issuedAt",s.revoked_at is not null as revoked,
  45  |       (s.revoked_at is not null or s.expires_at<=clock_timestamp() or u.del_flag<>'0'
  46  |        or u.status<>'0' or u.account_status<>'ACTIVE' or u.credential_kind is not null
  47  |        or u.auth_version<>s.auth_version) as invalid,k.cleanup_state as "cleanupState",
  48  |       k.cleanup_failure_code as "cleanupCode" from enterprise_ai_desktop_session s
  49  |       join enterprise_ai_session_key k on k.session_ref=s.ref join sys_user u on u.user_id=s.actor_id
  50  |       where s.actor_id=${actor}) x`));
  51  |   };
  52  |   const immutable = (value: SessionFact) => ({
  53  |     ref: value.ref, actor: value.actor, authVersion: value.authVersion,
  54  |     javaExpires: value.javaExpires, nativeExpires: value.nativeExpires, issuedAt: value.issuedAt, fingerprint: value.fingerprint
  55  |   });
  56  |   const nativeExpiryByRef = new Map<string, string>();
  57  |   const nativeExpiry = async (row: SessionFact) => {
  58  |     expect(row.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  59  |     return deployment.nativeSql('select expires::text from "LiteLLM_VerificationToken" where token=\'' + row.fingerprint + "'");
  60  |   };
  61  |   const rememberNativeExpiry = async (row: SessionFact) => {
  62  |     const expires = await nativeExpiry(row);
  63  |     expect(expires).not.toBe('');
  64  |     nativeExpiryByRef.set(row.ref, expires);
  65  |   };
  66  |   const nativeUnchanged = async (originals: SessionFact[]) => {
  67  |     for (const row of originals) expect(await nativeExpiry(row)).toBe(nativeExpiryByRef.get(row.ref));
  68  |   };
  69  |   const unchanged = async (originals: SessionFact[]) => {
  70  |     const current = await facts(originals[0].actor);
  71  |     for (const original of originals) expect(immutable(current.find(row => row.ref === original.ref)!)).toEqual(immutable(original));
  72  |   };
  73  |   const calls = async () => {
  74  |     const log = await deployment.compose(['logs', '--no-color', 'native-management']);
  75  |     return (log.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  76  |   };
  77  |   const state = (page: Page) => page.evaluate(async () => {
  78  |     const result = await (window as any).desktopApp.enterprise.getState();
  79  |     return { status: result.state.status, errorCode: result.errorCode ?? result.state.errorCode,
  80  |       modelCredential: result.state.modelCredential?.state };
  81  |   });
  82  |   const loggedOut = async (page: Page) => {
  83  |     if (await page.getByRole('button', { name: '账户', exact: true }).isVisible()) {
  84  |       await page.getByRole('button', { name: '账户', exact: true }).click();
  85  |       await page.getByRole('button', { name: '退出登录', exact: true }).click();
  86  |     } else if (await page.getByRole('button', { name: '重新核验', exact: true }).isVisible()) {
  87  |       await page.getByRole('button', { name: '重新核验', exact: true }).click();
  88  |     }
  89  |     await expect(page.getByLabel('账号', { exact: true })).toBeVisible({ timeout: 20_000 });
  90  |   };
  91  |   const login = async (page: Page, loginName: string, actor = employeeId) => {
  92  |     const before = new Set((await facts(actor)).map(row => row.ref));
  93  |     await loggedOut(page);
  94  |     await page.getByLabel('账号', { exact: true }).fill(loginName);
  95  |     await page.getByLabel('密码', { exact: true }).fill(password);
  96  |     await page.getByRole('button', { name: '登录', exact: true }).click();
  97  |     await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  98  |     await expect.poll(async () => (await state(page)).modelCredential, { timeout: 30_000 }).toBe('READY');
  99  |     const added = (await facts(actor)).filter(row => !before.has(row.ref));
  100 |     expect(added).toHaveLength(1);
  101 |     await rememberNativeExpiry(added[0]);
  102 |     await page.evaluate(async sourceRoot => {
  103 |       await (window as any).desktopApp.projects.createLocalProject({
  104 |         name: '安全撤销独立登录 ' + Date.now(), sourceRoots: [sourceRoot]
  105 |       });
  106 |     }, workspaceRoot);
  107 |     return added[0];
  108 |   };
  109 |   const conversation = async (page: Page) => {
  110 |     // Person setup/status changes advance the organization version. Refresh the existing business
  111 |     // catalog before an explicit UI selection; do not bypass its version check or retry inference.
  112 |     await page.evaluate(async () => { await (window as any).desktopApp.codex.listModels(); });
  113 |     await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  114 |     await page.locator('[data-slot="model-selector-trigger"]').click();
> 115 |     await page.getByRole('option', { name: modelName, exact: true }).click();
      |                                                                      ^ TimeoutError: locator.click: Timeout 30000ms exceeded.
  116 |   };
  117 |   const send = async (page: Page) => {
  118 |     await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  119 |     await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  120 |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  121 |   };
  122 |   const success = async (page: Page) => {
  123 |     await conversation(page);
  124 |     await send(page);
  125 |     await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  126 |   };
  127 |   const arm = async (page: Page) => {
  128 |     await conversation(page);
  129 |     const id = await deployment.armInferenceGate();
  130 |     onGate(id);
  131 |     await send(page);
  132 |     await expect.poll(() => deployment.gateArrived(id), { timeout: 20_000 }).toBe(true);
  133 |     return { id, calls: await calls() };
  134 |   };
  135 |   const rejectGate = async (gate: { id: string; calls: number }) => {
  136 |     await deployment.releaseInferenceGate(gate.id);
  137 |     await expect.poll(() => deployment.gateResult(gate.id), { timeout: 20_000 }).not.toBeNull();
  138 |     const result = (await deployment.gateResult(gate.id))!;
  139 |     expect(result.status).toBeGreaterThanOrEqual(400);
  140 |     expect(result.sessionCheckRejected).toBe(true);
  141 |     expect(result.nativeAuthenticationRejected).toBe(false);
  142 |     expect(await calls()).toBe(gate.calls);
  143 |     onGate(undefined);
  144 |     return result;
  145 |   };
  146 |   const pending = async (originals: SessionFact[]) => {
  147 |     const refs = new Set(originals.map(row => row.ref));
  148 |     await expect.poll(async () => {
  149 |       const selected = (await facts()).filter(row => refs.has(row.ref));
  150 |       return selected.length === originals.length && selected.every(row => row.invalid && row.cleanupState === 'PENDING'
  151 |         && /^[A-Z][A-Z0-9_]+$/.test(row.cleanupCode ?? ''));
  152 |     },
  153 |     { timeout: 45_000 }).toBe(true);
  154 |     for (const row of originals) {
  155 |       const native = await deployment.nativeKeyFacts(row.ref);
  156 |       expect(native.count).toBe(1);
  157 |       expect(native.remaining).toBeGreaterThan(0);
  158 |     }
  159 |     await unchanged(originals);
  160 |     await nativeUnchanged(originals);
  161 |     return (await facts()).filter(row => refs.has(row.ref)).map(row => ({
  162 |       sessionRef: row.ref, invalid: row.invalid, cleanupState: row.cleanupState, cleanupCode: row.cleanupCode
  163 |     }));
  164 |   };
  165 |   const clean = async (originals: SessionFact[]) => {
  166 |     await deployment.setDeleteUnavailable(false);
  167 |     const refs = new Set(originals.map(row => row.ref));
  168 |     await expect.poll(async () => {
  169 |       const selected = (await facts()).filter(row => refs.has(row.ref));
  170 |       return selected.length === originals.length && selected.every(row => row.cleanupState === 'CONFIRMED');
  171 |     }, { timeout: 60_000 }).toBe(true);
  172 |     for (const row of originals) expect((await deployment.nativeKeyFacts(row.ref)).count).toBe(0);
  173 |     await unchanged(originals);
  174 |   };
  175 |   const personAction = async (action: 'DISABLE' | 'ENABLE' | 'RESET') => {
  176 |     await managementPage.goto('/system/user/' + employeeId);
  177 |     await managementPage.locator('#enterprise-person-action-' + (action === 'RESET' ? 'CREDENTIAL' : 'STATUS')).click();
  178 |     const title = { DISABLE: '禁用账号', ENABLE: '重新启用账号', RESET: '生成恢复凭据' }[action];
  179 |     const dialog = managementPage.getByRole('dialog', { name: title, exact: true });
  180 |     if (action !== 'RESET') await dialog.getByLabel('准确输入账号 native.employee 确认', { exact: true }).fill('native.employee');
  181 |     await dialog.getByLabel('原因', { exact: true }).fill('实际双客户端安全撤销核对 ' + action);
  182 |     const submit = dialog.getByRole('button', {
  183 |       name: action === 'DISABLE' ? '禁用账号' : action === 'ENABLE' ? '重新启用' : /^保\s*存$/,
  184 |       exact: true
  185 |     });
  186 |     await expect(submit).toBeVisible({ timeout: 15_000 });
  187 |     await expect(submit).toBeEnabled({ timeout: 15_000 });
  188 |     const [received] = await Promise.all([
  189 |       managementPage.waitForResponse(value => value.request().method() === 'POST'
  190 |         && new URL(value.url()).pathname.endsWith('/people/' + employeeId + (action === 'RESET' ? '/credentials' : '/status')),
  191 |       { timeout: 30_000 }),
  192 |       submit.click({ timeout: 30_000 })
  193 |     ]);
  194 |     expect(received.status()).toBe(200);
  195 |     const payload = await received.json();
  196 |     expect(payload.code).toBe(200);
  197 |     await expect(dialog).toBeHidden();
  198 |     return { action, status: received.status(), code: payload.code };
  199 |   };
  200 |   const assertInvalid = async (pages: Page[], originals: SessionFact[]) => {
  201 |     for (const page of pages) expect((await state(page)).status).toBe('signed-out');
  202 |     const current = await facts();
  203 |     expect(originals.every(row => current.find(value => value.ref === row.ref)?.invalid)).toBe(true);
  204 |     await unchanged(originals);
  205 |   };
  206 | 
  207 |   proof.accepted = false;
  208 |   proof.phases = [];
  209 |   proof.syntheticUpstreamAndPrices = true;
  210 |   proof.mockEnterpriseLicense = true;
  211 |   proof.formalAcceptance = false;
  212 |   proof.paidSupplierCalls = 0;
  213 |   const original = await facts();
  214 |   expect(original).toHaveLength(1);
  215 |   const first = original[0];
```
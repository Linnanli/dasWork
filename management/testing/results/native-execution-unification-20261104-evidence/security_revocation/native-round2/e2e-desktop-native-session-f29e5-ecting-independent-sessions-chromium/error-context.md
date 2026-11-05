# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop logout, disable and password reset revoke original session Keys without affecting independent sessions
- Location: tests/e2e/desktop-native-session.spec.ts:103:1

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  getByText('session-chain-ok', { exact: true })
Expected: 1
Received: 0
Timeout:  30000ms

Call log:
  - Expect "toHaveCount" getByText('session-chain-ok', { exact: true }) with timeout 30000ms
  - waiting for getByText('session-chain-ok', { exact: true })
    61 × locator resolved to 0 elements
       - unexpected value "0"

```

# Page snapshot

```yaml
- generic [ref=f1e4]:
  - complementary [ref=f1e6]:
    - generic [ref=f1e7]:
      - menu [ref=f1e9]:
        - menuitem [ref=f1e10] [cursor=pointer]:
          - button "首页" [ref=f1e12]
        - menuitem [ref=f1e17] [cursor=pointer]:
          - button "appstore 当前预算" [ref=f1e19]:
            - generic [ref=f1e20]:
              - img "appstore" [ref=f1e22]
              - generic [ref=f1e25]: 当前预算
        - menuitem [ref=f1e26] [cursor=pointer]:
          - button "历史日志" [ref=f1e28]
        - menuitem [ref=f1e33] [cursor=pointer]:
          - button "appstore 模型与 Provider" [ref=f1e35]:
            - generic [ref=f1e36]:
              - img "appstore" [ref=f1e38]
              - generic [ref=f1e41]: 模型与 Provider
        - menuitem [ref=f1e42] [cursor=pointer]:
          - button "原生主体初始化" [ref=f1e44]
        - menuitem [ref=f1e49] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f1e51]
        - menuitem "系统管理" [ref=f1e56] [cursor=pointer]
        - menuitem "系统监控" [ref=f1e62] [cursor=pointer]
        - menuitem "系统工具" [ref=f1e68] [cursor=pointer]
        - menuitem "测试菜单" [ref=f1e74] [cursor=pointer]
        - menuitem [ref=f1e80] [cursor=pointer]:
          - button "AI会话" [ref=f1e82]
        - menuitem [ref=f1e87] [cursor=pointer]:
          - button "PLUS官网" [ref=f1e89]
      - generic [ref=f1e94] [cursor=pointer]
  - generic [ref=f1e97]:
    - banner [ref=f1e98]
    - banner [ref=f1e99]:
      - generic [ref=f1e100]:
        - generic [ref=f1e102]:
          - img "logo" [ref=f1e103]
          - generic [ref=f1e104]: DasWork
        - generic [ref=f1e108]:
          - button "搜索菜单" [ref=f1e110] [cursor=pointer]:
            - img "search" [ref=f1e112]
          - button [ref=f1e117] [cursor=pointer]:
            - img "bell" [ref=f1e119]
          - button "查询操作" [ref=f1e123] [cursor=pointer]
          - button "Gitee" [ref=f1e126] [cursor=pointer]:
            - img "github" [ref=f1e128]
          - button "文档" [ref=f1e132] [cursor=pointer]:
            - img "question-circle" [ref=f1e134]
          - button "全屏" [ref=f1e139] [cursor=pointer]:
            - img "fullscreen" [ref=f1e141]
          - button "语言" [ref=f1e145] [cursor=pointer]:
            - img "global" [ref=f1e147]
          - button "布局大小" [ref=f1e151] [cursor=pointer]:
            - img "column-height" [ref=f1e153]
          - button "布局设置" [ref=f1e157] [cursor=pointer]:
            - img "setting" [ref=f1e159]
          - generic [ref=f1e162] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f1e167]:
      - generic [ref=f1e168]:
        - generic [ref=f1e169]:
          - button "首页" [ref=f1e170] [cursor=pointer]
          - button "appstore 模型与 Provider close" [ref=f1e174] [cursor=pointer]:
            - img "appstore" [ref=f1e176]
            - generic [ref=f1e179]: 模型与 Provider
            - img "close" [ref=f1e180]
        - button [ref=f1e183] [cursor=pointer]:
          - img "down" [ref=f1e185]
        - button "reload 刷新" [ref=f1e188] [cursor=pointer]:
          - img "reload" [ref=f1e190]
          - generic [ref=f1e193]: 刷新
      - main [ref=f1e195]:
        - generic [ref=f1e196]:
          - generic [ref=f1e198]:
            - generic [ref=f1e199]: 模型与 Provider
            - button "重新读取" [ref=f1e201] [cursor=pointer]
          - generic [ref=f1e203]:
            - generic [ref=f1e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-04T14:55:22.981392670Z
            - alert [ref=f1e205]:
              - generic [ref=f1e206]:
                - generic [ref=f1e207]: 当前可管理配置草稿和持久凭据
                - generic [ref=f1e208]: 在线资格尚未接入
            - generic [ref=f1e209]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f1e210]:
          - generic [ref=f1e212]:
            - generic [ref=f1e213]: Provider 详情
            - button "返回列表" [ref=f1e215] [cursor=pointer]
          - generic [ref=f1e217]:
            - table [ref=f1e220]:
              - rowgroup [ref=f1e221]:
                - row [ref=f1e222]:
                  - rowheader "名称" [ref=f1e223]
                  - cell "会话整链本地来源" [ref=f1e224]
                  - rowheader "ID" [ref=f1e225]
                  - cell "2117992790025416704" [ref=f1e226]
                - row [ref=f1e227]:
                  - rowheader "状态" [ref=f1e228]
                  - cell "已启用" [ref=f1e229]
                  - rowheader "当前版本" [ref=f1e230]
                  - cell "2" [ref=f1e231]
                - row [ref=f1e232]:
                  - rowheader "协议" [ref=f1e233]
                  - cell "OpenAI Chat Completions 草稿" [ref=f1e234]
                  - rowheader "当前配置版本" [ref=f1e235]
                  - cell "1" [ref=f1e236]
                - row [ref=f1e237]:
                  - rowheader "服务地址" [ref=f1e238]
                  - cell "https://api.provider.test/v1" [ref=f1e239]
                  - rowheader "凭据状态" [ref=f1e240]
                  - cell "曾收到原生保存回执；当前值及模型可用性待检查" [ref=f1e241]
                - row [ref=f1e242]:
                  - rowheader "凭据更新时间" [ref=f1e243]
                  - cell "2026-11-04T14:50:06.671727Z" [ref=f1e244]
                  - rowheader "已配置字段" [ref=f1e245]
                  - cell "apiKey" [ref=f1e246]
            - generic [ref=f1e247]: 更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
            - generic [ref=f1e248]:
              - button "编辑配置" [ref=f1e250] [cursor=pointer]
              - button "启用 Provider" [disabled] [ref=f1e253]
              - button "停用 Provider" [ref=f1e255] [cursor=pointer]
              - button "删除 Provider（保留历史）" [ref=f1e258] [cursor=pointer]
            - generic [ref=f1e260]:
              - tablist [ref=f1e261]:
                - generic [ref=f1e263]:
                  - tab "配置版本" [selected] [ref=f1e265] [cursor=pointer]
                  - tab "LiteLLM 凭据" [ref=f1e267] [cursor=pointer]
                  - tab "关联模型及固定绑定" [ref=f1e269] [cursor=pointer]
                  - tab "操作记录" [ref=f1e271] [cursor=pointer]
              - tabpanel "配置版本" [ref=f1e274]:
                - table [ref=f1e281]:
                  - rowgroup [ref=f1e282]:
                    - row [ref=f1e283]:
                      - columnheader "配置版本" [ref=f1e284]
                      - columnheader "协议" [ref=f1e285]
                      - columnheader "服务地址" [ref=f1e286]
                      - columnheader "创建时间" [ref=f1e287]
                  - rowgroup [ref=f1e288]:
                    - row [ref=f1e289]:
                      - cell "1" [ref=f1e290]
                      - cell "OPENAI_CHAT_COMPLETIONS_V1" [ref=f1e291]
                      - cell "https://api.provider.test/v1" [ref=f1e292]
                      - cell "2026-11-04T14:50:06.193Z" [ref=f1e293]
                - generic [ref=f1e294]:
                  - list [ref=f1e296]:
                    - listitem [ref=f1e297]: 共 1 条
                    - listitem "上一页" [ref=f1e298]:
                      - button [disabled] [ref=f1e299]:
                        - img "left" [ref=f1e300]
                    - listitem "1" [ref=f1e303] [cursor=pointer]
                    - listitem "下一页" [ref=f1e305]:
                      - button [disabled] [ref=f1e306]:
                        - img "right" [ref=f1e307]
                    - listitem [ref=f1e310]:
                      - generic [ref=f1e311]:
                        - generic "20 条/页" [ref=f1e312]:
                          - text: 20 条/页
                          - combobox "页码" [ref=f1e313]
                        - img "down" [ref=f1e315]
                  - generic [ref=f1e318]: 截至 2026-11-04T14:55:23.697865408Z
```

# Test source

```ts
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
  110 |     await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  111 |     await page.locator('[data-slot="model-selector-trigger"]').click();
  112 |     const before = await calls();
  113 |     const refresh = page.getByRole('button', { name: '刷新模型目录', exact: true });
  114 |     await expect(refresh).toBeEnabled({ timeout: 30_000 });
  115 |     await refresh.click();
  116 |     await expect(refresh).toBeEnabled({ timeout: 30_000 });
  117 |     await expect(page.getByRole('option', { name: modelName, exact: true })).toBeVisible();
  118 |     expect(await calls()).toBe(before);
  119 |     await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeDisabled();
  120 |     await page.getByRole('option', { name: modelName, exact: true }).click();
  121 |   };
  122 |   const send = async (page: Page) => {
  123 |     await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  124 |     await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  125 |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  126 |   };
  127 |   const success = async (page: Page) => {
  128 |     await conversation(page);
  129 |     await send(page);
> 130 |     await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
      |                                                                       ^ Error: expect(locator).toHaveCount(expected) failed
  131 |   };
  132 |   const arm = async (page: Page) => {
  133 |     await conversation(page);
  134 |     const id = await deployment.armInferenceGate();
  135 |     onGate(id);
  136 |     await send(page);
  137 |     await expect.poll(() => deployment.gateArrived(id), { timeout: 20_000 }).toBe(true);
  138 |     return { id, calls: await calls() };
  139 |   };
  140 |   const rejectGate = async (gate: { id: string; calls: number }) => {
  141 |     await deployment.releaseInferenceGate(gate.id);
  142 |     await expect.poll(() => deployment.gateResult(gate.id), { timeout: 20_000 }).not.toBeNull();
  143 |     const result = (await deployment.gateResult(gate.id))!;
  144 |     expect(result.status).toBeGreaterThanOrEqual(400);
  145 |     expect(result.sessionCheckRejected).toBe(true);
  146 |     expect(result.nativeAuthenticationRejected).toBe(false);
  147 |     expect(await calls()).toBe(gate.calls);
  148 |     onGate(undefined);
  149 |     return result;
  150 |   };
  151 |   const pending = async (originals: SessionFact[]) => {
  152 |     const refs = new Set(originals.map(row => row.ref));
  153 |     await expect.poll(async () => {
  154 |       const selected = (await facts()).filter(row => refs.has(row.ref));
  155 |       return selected.length === originals.length && selected.every(row => row.invalid && row.cleanupState === 'PENDING'
  156 |         && /^[A-Z][A-Z0-9_]+$/.test(row.cleanupCode ?? ''));
  157 |     },
  158 |     { timeout: 45_000 }).toBe(true);
  159 |     for (const row of originals) {
  160 |       const native = await deployment.nativeKeyFacts(row.ref);
  161 |       expect(native.count).toBe(1);
  162 |       expect(native.remaining).toBeGreaterThan(0);
  163 |     }
  164 |     await unchanged(originals);
  165 |     await nativeUnchanged(originals);
  166 |     return (await facts()).filter(row => refs.has(row.ref)).map(row => ({
  167 |       sessionRef: row.ref, invalid: row.invalid, cleanupState: row.cleanupState, cleanupCode: row.cleanupCode
  168 |     }));
  169 |   };
  170 |   const clean = async (originals: SessionFact[]) => {
  171 |     await deployment.setDeleteUnavailable(false);
  172 |     const refs = new Set(originals.map(row => row.ref));
  173 |     await expect.poll(async () => {
  174 |       const selected = (await facts()).filter(row => refs.has(row.ref));
  175 |       return selected.length === originals.length && selected.every(row => row.cleanupState === 'CONFIRMED');
  176 |     }, { timeout: 60_000 }).toBe(true);
  177 |     for (const row of originals) expect((await deployment.nativeKeyFacts(row.ref)).count).toBe(0);
  178 |     await unchanged(originals);
  179 |   };
  180 |   const personAction = async (action: 'DISABLE' | 'ENABLE' | 'RESET') => {
  181 |     await managementPage.goto('/system/user/' + employeeId);
  182 |     await managementPage.locator('#enterprise-person-action-' + (action === 'RESET' ? 'CREDENTIAL' : 'STATUS')).click();
  183 |     const title = { DISABLE: '禁用账号', ENABLE: '重新启用账号', RESET: '生成恢复凭据' }[action];
  184 |     const dialog = managementPage.getByRole('dialog', { name: title, exact: true });
  185 |     if (action !== 'RESET') await dialog.getByLabel('准确输入账号 native.employee 确认', { exact: true }).fill('native.employee');
  186 |     await dialog.getByLabel('原因', { exact: true }).fill('实际双客户端安全撤销核对 ' + action);
  187 |     const submit = dialog.getByRole('button', {
  188 |       name: action === 'DISABLE' ? '禁用账号' : action === 'ENABLE' ? '重新启用' : /^保\s*存$/,
  189 |       exact: true
  190 |     });
  191 |     await expect(submit).toBeVisible({ timeout: 15_000 });
  192 |     await expect(submit).toBeEnabled({ timeout: 15_000 });
  193 |     const [received] = await Promise.all([
  194 |       managementPage.waitForResponse(value => value.request().method() === 'POST'
  195 |         && new URL(value.url()).pathname.endsWith('/people/' + employeeId + (action === 'RESET' ? '/credentials' : '/status')),
  196 |       { timeout: 30_000 }),
  197 |       submit.click({ timeout: 30_000 })
  198 |     ]);
  199 |     expect(received.status()).toBe(200);
  200 |     const payload = await received.json();
  201 |     expect(payload.code).toBe(200);
  202 |     await expect(dialog).toBeHidden();
  203 |     return { action, status: received.status(), code: payload.code };
  204 |   };
  205 |   const assertInvalid = async (pages: Page[], originals: SessionFact[]) => {
  206 |     for (const page of pages) expect((await state(page)).status).toBe('signed-out');
  207 |     const current = await facts();
  208 |     expect(originals.every(row => current.find(value => value.ref === row.ref)?.invalid)).toBe(true);
  209 |     await unchanged(originals);
  210 |   };
  211 | 
  212 |   proof.accepted = false;
  213 |   proof.phases = [];
  214 |   proof.syntheticUpstreamAndPrices = true;
  215 |   proof.mockEnterpriseLicense = true;
  216 |   proof.formalAcceptance = false;
  217 |   proof.paidSupplierCalls = 0;
  218 |   const original = await facts();
  219 |   expect(original).toHaveLength(1);
  220 |   const first = original[0];
  221 |   await rememberNativeExpiry(first);
  222 |   const secondPage = await (await launchClient('-security-second')).firstWindow();
  223 |   const second = await login(secondPage, 'native.employee');
  224 |   await success(secondPage);
  225 |   const control = await admin.person('native.control', departmentId);
  226 |   await admin.activate(control);
  227 |   await provisionUser(control.id);
  228 |   const controlPage = await (await launchClient('-security-control')).firstWindow();
  229 |   const controlSession = await login(controlPage, 'native.control', control.id);
  230 |   const controlUnaffected = async () => {
```
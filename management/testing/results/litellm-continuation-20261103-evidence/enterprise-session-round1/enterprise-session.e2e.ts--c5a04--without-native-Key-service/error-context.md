# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: enterprise-session.e2e.ts >> real enterprise login keeps the original 24-hour session across restart and fails closed without native Key service
- Location: tests/e2e/enterprise-session.e2e.ts:14:5

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false
```

# Test source

```ts
  20  |   const canary = await startMockBackend({ responses: [] })
  21  |   const root = await mkdtemp(join(tmpdir(), 'daswork-session-e2e-'))
  22  |   const password = `会话 验收 9Q!${randomBytes(16).toString('hex')}`
  23  |   const executablePath: unknown = electronExecutable
  24  |   if (typeof executablePath !== 'string') throw new Error('Real Electron executable unavailable')
  25  |   let app: ElectronApplication | undefined
  26  |   const proof: Record<string, unknown> = {
  27  |     project: backend.project,
  28  |     scope:
  29  |       'actual Electron/Main/preload/Java/PostgreSQL/Redis; native Key runtime deliberately unconfigured',
  30  |     positiveInferenceAccepted: false,
  31  |     nativeExpiryAccepted: false,
  32  |     formalAcceptance: false,
  33  |     paidSupplierCalls: 0,
  34  |     costCny: '0.00'
  35  |   }
  36  |   try {
  37  |     await backend.start()
  38  |     await backend.api('/enterprise/setup', {
  39  |       enterpriseName: '会话验收企业',
  40  |       login: 'session.admin',
  41  |       name: '会话管理员',
  42  |       password,
  43  |       confirmPassword: password,
  44  |       commandId: randomUUID()
  45  |     })
  46  |     const proxy = await backend.identityProxy()
  47  |     const profile = join(root, 'profile')
  48  |     const documents = join(root, 'documents')
  49  |     const codexHome = join(root, 'codex')
  50  |     await Promise.all([profile, documents, codexHome].map((path) => mkdir(path)))
  51  |     const launch = async (): Promise<Page> => {
  52  |       app = await _electron.launch({
  53  |         executablePath,
  54  |         args: ['.'],
  55  |         cwd: resolve(__dirname, '../..'),
  56  |         env: Object.fromEntries(
  57  |           Object.entries({
  58  |             ...process.env,
  59  |             CODEX_HOME: codexHome,
  60  |             DASWORK_ENTERPRISE_API_BASE_URL: proxy,
  61  |             DASWORK_E2E_USER_DATA_DIR: profile,
  62  |             DASWORK_E2E_DOCUMENTS_DIR: documents
  63  |           }).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  64  |         )
  65  |       })
  66  |       return app.firstWindow()
  67  |     }
  68  |     const login = async (page: Page): Promise<void> => {
  69  |       await page.getByLabel('账号', { exact: true }).fill('session.admin')
  70  |       await page.getByLabel('密码', { exact: true }).fill(password)
  71  |       await page.getByRole('button', { name: '登录', exact: true }).click()
  72  |       await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
  73  |     }
  74  |     const state = (page: Page): Promise<EnterpriseResult> =>
  75  |       page.evaluate(() => window.desktopApp.enterprise.getState())
  76  |     const sessionRows = async (): Promise<Record<string, unknown>[]> =>
  77  |       JSON.parse(
  78  |         await backend.sql(`select coalesce(json_agg(x order by x.issued_at), '[]') from (
  79  |           select ref::text, issued_at, expires_at, revoked_at is not null as revoked,
  80  |             extract(epoch from expires_at-issued_at)::bigint as duration
  81  |           from enterprise_ai_desktop_session where purpose='NORMAL') x`)
  82  |       ) as Record<string, unknown>[]
  83  |     let page = await launch()
  84  |     await login(page)
  85  |     const original = await state(page)
  86  |     expect(original.ok).toBe(true)
  87  |     expect(original.state).toMatchObject({
  88  |       status: 'authenticated',
  89  |       modelCredential: {
  90  |         state: 'UNAVAILABLE',
  91  |         expiresAt: null,
  92  |         reasonCode: 'NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE'
  93  |       }
  94  |     })
  95  |     expect(Object.keys(original.state).sort()).toEqual([
  96  |       'errorCode',
  97  |       'expiresAt',
  98  |       'modelCredential',
  99  |       'status',
  100 |       'user'
  101 |     ])
  102 |     expect(Object.keys(original.state.modelCredential!).sort()).toEqual([
  103 |       'expiresAt',
  104 |       'reasonCode',
  105 |       'state'
  106 |     ])
  107 |     const issued = await sessionRows()
  108 |     expect(issued).toHaveLength(1)
  109 |     expect(issued[0].duration).toBe(86400)
  110 |     expect(issued[0].revoked).toBe(false)
  111 |     expect(Date.parse(String(issued[0].expires_at))).toBe(Date.parse(original.state.expiresAt!))
  112 |     proof.defaultDurationSeconds = issued[0].duration
  113 |     const assertNoModelFallback = async (): Promise<void> => {
  114 |       const models = await page.evaluate(() => window.desktopApp.codex.listModels())
  115 |       expect(models.models).toEqual([])
  116 |       expect(models.selectedModelId).toBeUndefined()
  117 |       const retiredApiAbsent = await page.evaluate(
  118 |         () => !('addLocalModel' in window.desktopApp.codex)
  119 |       )
> 120 |       expect(retiredApiAbsent).toBe(true)
      |                                ^ Error: expect(received).toBe(expected) // Object.is equality
  121 |       await page
  122 |         .locator('.aui-composer-input [contenteditable="true"]')
  123 |         .fill('没有会话 Key 时不能发送')
  124 |       await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeDisabled()
  125 |       expect(canary.requests).toHaveLength(0)
  126 |     }
  127 |     await assertNoModelFallback()
  128 |     const encryption = await app!.evaluate(({ app, safeStorage }) => ({
  129 |       mockKeychain: app.commandLine.hasSwitch('use-mock-keychain'),
  130 |       passwordStore: app.commandLine.getSwitchValue('password-store'),
  131 |       available: safeStorage.isEncryptionAvailable()
  132 |     }))
  133 |     expect(encryption).toMatchObject({ mockKeychain: false, available: true })
  134 |     expect(encryption.passwordStore).not.toBe('basic')
  135 |     proof.encryption = encryption
  136 |     await app!.close()
  137 |     app = undefined
  138 |     page = await launch()
  139 |     await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
  140 |     expect((await state(page)).state).toEqual(original.state)
  141 |     expect(await sessionRows()).toEqual(issued)
  142 |     await assertNoModelFallback()
  143 |     proof.coldRestartPreservesOriginalSession = true
  144 |     await backend.restartWithDesktopSessionDuration(172800)
  145 |     expect((await state(page)).state).toEqual(original.state)
  146 |     expect(await sessionRows()).toEqual(issued)
  147 |     await assertNoModelFallback()
  148 |     proof.configurationChangeDoesNotExtendOriginalSession = true
  149 |     await page.getByRole('button', { name: '账户', exact: true }).click()
  150 |     await page.getByRole('button', { name: '退出登录', exact: true }).click()
  151 |     await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  152 |     expect((await sessionRows())[0]).toMatchObject({ ...issued[0], revoked: true })
  153 |     await login(page)
  154 |     const renewed = await sessionRows()
  155 |     expect(renewed).toHaveLength(2)
  156 |     expect(renewed[1].duration).toBe(172800)
  157 |     expect(renewed[1].ref).not.toBe(issued[0].ref)
  158 |     await assertNoModelFallback()
  159 |     proof.newSessionUsesChangedDurationSeconds = renewed[1].duration
  160 |     const stateTables = [
  161 |       'enterprise_ai_session_key',
  162 |       'enterprise_ai_execution_instance',
  163 |       'enterprise_ai_task',
  164 |       'enterprise_ai_generation',
  165 |       'enterprise_ai_binding',
  166 |       'enterprise_ai_binding_lease',
  167 |       'enterprise_ai_native_credential'
  168 |     ]
  169 |     const counts = Object.fromEntries(
  170 |       await Promise.all(
  171 |         stateTables.map(async (table) => [
  172 |           table,
  173 |           await backend.sql(`select count(*) from ${table}`)
  174 |         ])
  175 |       )
  176 |     )
  177 |     proof.stateTableCounts = counts
  178 |     proof.desktopRequestPaths = [...backend.requests]
  179 |     for (const table of stateTables) expect(counts[table], table).toBe('0')
  180 |     expect(backend.requests).toContain('POST /desktop/ai/session-key:deliver')
  181 |     expect(
  182 |       backend.requests.some((path) =>
  183 |         /\/instances|\/tasks|\/generations|\/native-diagnostic-readiness/.test(path)
  184 |       )
  185 |     ).toBe(false)
  186 |     proof.noLegacyNewWritesOrProviderFallback = true
  187 |     proof.realSessionKeyCompensationRouteReached = true
  188 |     proof.canaryRequests = canary.requests.length
  189 |     proof.assertionsPassed = true
  190 |   } finally {
  191 |     try {
  192 |       if (app) await app.close()
  193 |     } finally {
  194 |       try {
  195 |         await backend.stop()
  196 |       } finally {
  197 |         await canary.close()
  198 |         proof.cleanupConfirmed = backend.cleanupConfirmed
  199 |         await rm(root, { recursive: true, force: true })
  200 |         await writeFile(
  201 |           testInfo.outputPath('enterprise-session-proof.json'),
  202 |           JSON.stringify(proof, null, 2) + '\n'
  203 |         )
  204 |       }
  205 |     }
  206 |   }
  207 | })
  208 | 
```
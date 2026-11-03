# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> employee login delivers one native 24-hour Key and actual Desktop chat uses native authentication and session Hook
- Location: tests/e2e/desktop-native-session.spec.ts:15:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: "CONFIGURATION_READY"
Received: "BLOCKED"
```

# Test source

```ts
  67  |         201
  68  |       );
  69  |       await native(
  70  |         'POST',
  71  |         '/native-subjects/' + mapping.id + ':provision',
  72  |         { ...contract, commandId: randomUUID(), reason: '显式隔离原生主体初始化', expectedVersion: mapping.version },
  73  |         202
  74  |       );
  75  |       const observed = await native('GET', '/native-subjects/' + mapping.id);
  76  |       expect(observed.subject.state, 'native subject ' + subject).toBe('VERIFIED');
  77  |     };
  78  |     await provision('ORGANIZATION', '1');
  79  |     await provision('DEPARTMENT', rootDepartment);
  80  |     await provision('DEPARTMENT', department.id);
  81  |     await provision('USER', employee.id);
  82  |     checkpoint('actual-native-budget-subjects-verified');
  83  | 
  84  |     const provider = await admin.post('/enterprise/ai/providers', {
  85  |       commandId: randomUUID(),
  86  |       reason: '显式本地合成来源',
  87  |       name: '会话整链本地来源',
  88  |       protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
  89  |       endpoint: 'https://api.provider.test/v1'
  90  |     });
  91  |     await native('PUT', '/providers/' + provider.id + '/credentials', {
  92  |       ...contract,
  93  |       reason: '本地合成凭据',
  94  |       apiKey: 'native-price-fixture'
  95  |     });
  96  |     const model = await admin.post('/enterprise/ai/models', {
  97  |       commandId: randomUUID(),
  98  |       reason: '显式本地会话整链',
  99  |       alias: 'session-' + randomUUID().slice(0, 8),
  100 |       displayName: '本地会话整链模型'
  101 |     });
  102 |     const path = '/models/' + model.id + '/configuration';
  103 |     const priceSource = '显式本地合成零价，不证明真实供应商人民币费用';
  104 |     const saved = await native('PUT', path, {
  105 |       ...contract,
  106 |       commandId: randomUUID(),
  107 |       reason: '隔离会话模型配置',
  108 |       expectedVersion: model.version,
  109 |       mapping: {
  110 |         providerId: provider.id,
  111 |         providerConfigVersion: '1',
  112 |         upstreamModel: 'session-synthetic',
  113 |         inputTypes: ['TEXT'],
  114 |         contextTokens: 128000,
  115 |         maxOutputTokens: 4096,
  116 |         requiredCapabilities: []
  117 |       },
  118 |       pricing: {
  119 |         currency: 'CNY',
  120 |         changes: {
  121 |           input_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '0' },
  122 |           output_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '0' }
  123 |         }
  124 |       },
  125 |       priceSource
  126 |     });
  127 |     expect(saved.state).toBe('SAVED');
  128 |     const sample = await native('GET', path + '/effective-cost');
  129 |     expect(sample.state).toBe('AVAILABLE');
  130 |     expect(sample.pricing).toEqual({ input_cost_per_token: '0', output_cost_per_token: '0' });
  131 |     const schema = JSON.parse(
  132 |       await readFile(
  133 |         new URL(
  134 |           '../../../backend/ruoyi-admin/src/main/resources/native/litellm-pricing-schema-v1.json',
  135 |           import.meta.url
  136 |         ),
  137 |         'utf8'
  138 |       )
  139 |     );
  140 |     const pricingDigest = createHash('sha256')
  141 |       .update(
  142 |         'LITELLM_NATIVE_OBSERVED_PRICING_V1\n' +
  143 |           schema.catalogSha256 +
  144 |           '\n{"input_cost_per_token":0,"output_cost_per_token":0}\n'
  145 |       )
  146 |       .digest('hex');
  147 |     await deployment.pinSyntheticCurrentPrice({
  148 |       modelId: model.id,
  149 |       providerId: provider.id,
  150 |       providerConfigVersion: '1',
  151 |       upstreamModel: 'openai/session-synthetic',
  152 |       priceSource,
  153 |       pricingDigest,
  154 |       sourceDigests: [createHash('sha256').update(priceSource).digest('hex')],
  155 |       currency: 'CNY',
  156 |       coverage: 'ALL_APPLICABLE_NATIVE_COST_FIELDS'
  157 |     });
  158 |     const health = await native('POST', path + '/health', {
  159 |       ...contract,
  160 |       commandId: randomUUID(),
  161 |       reason: '明确当前基础检查',
  162 |       expectedVersion: saved.modelVersion,
  163 |       configurationCommandId: saved.commandId
  164 |     });
  165 |     expect(health.state).toBe('PASSED');
  166 |     const qualification = await native('GET', path + '/qualification');
> 167 |     expect(qualification.state).toBe('CONFIGURATION_READY');
      |                                 ^ Error: expect(received).toBe(expected) // Object.is equality
  168 |     const enabled = await native('POST', path + '/enable', {
  169 |       ...contract,
  170 |       commandId: randomUUID(),
  171 |       reason: '明确本地模型启用',
  172 |       expectedVersion: qualification.modelVersion,
  173 |       configurationCommandId: saved.commandId
  174 |     });
  175 |     expect(enabled.state).toBe('CONFIRMED');
  176 |     const grant = await admin.get('/enterprise/ai/grants/ENTERPRISE/1');
  177 |     const selection = {
  178 |       expectedVersion: grant.version,
  179 |       allowMode: 'EXPLICIT',
  180 |       allowModelIds: [model.id],
  181 |       denyModelIds: []
  182 |     };
  183 |     const preview = await admin.post('/enterprise/ai/grants:preview', {
  184 |       subjectType: 'ENTERPRISE',
  185 |       subjectId: '1',
  186 |       ...selection
  187 |     });
  188 |     await native('PUT', '/grants/ENTERPRISE/1', {
  189 |       ...selection,
  190 |       commandId: randomUUID(),
  191 |       reason: '明确授予会话模型',
  192 |       previewId: preview.previewId
  193 |     });
  194 |     checkpoint('current-model-qualified-enabled-and-granted');
  195 | 
  196 |     const desktop = fileURLToPath(new URL('../../../../desktop-app/', import.meta.url));
  197 |     const requireDesktop = createRequire(join(desktop, 'package.json'));
  198 |     const executablePath: unknown = requireDesktop('electron');
  199 |     if (typeof executablePath !== 'string') throw new Error('Real Electron unavailable');
  200 |     const version = await promisify(execFile)(join(desktop, 'node_modules/.bin/codex'), ['--version']);
  201 |     const manifest = JSON.parse(
  202 |       await readFile(join(desktop, 'vendors/codex-app-server-client/protocol-manifest.json'), 'utf8')
  203 |     );
  204 |     expect(version.stdout.trim()).toBe('codex-cli ' + manifest.schemaGenerator.version);
  205 |     proof.appServerVersion = version.stdout.trim();
  206 |     await Promise.all(['profile', 'codex', 'documents', 'workspace'].map(name => mkdir(join(root, name))));
  207 |     const env = Object.fromEntries(
  208 |       Object.entries({
  209 |         ...process.env,
  210 |         CODEX_APP_SERVER_BIN: undefined,
  211 |         PATH: join(desktop, 'node_modules/.bin') + delimiter + process.env.PATH,
  212 |         CODEX_HOME: join(root, 'codex'),
  213 |         CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
  214 |         DASWORK_ENTERPRISE_API_BASE_URL: deployment.backendURL,
  215 |         DASWORK_E2E_USER_DATA_DIR: join(root, 'profile'),
  216 |         DASWORK_E2E_DOCUMENTS_DIR: join(root, 'documents'),
  217 |         SSL_CERT_FILE: join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'ca.crt')
  218 |       }).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  219 |     );
  220 |     app = await _electron.launch({ executablePath, args: ['.'], cwd: desktop, env });
  221 |     const page = await app.firstWindow();
  222 |     await page.getByLabel('账号', { exact: true }).fill('native.employee');
  223 |     await page.getByLabel('密码', { exact: true }).fill(password);
  224 |     await page.getByRole('button', { name: '登录', exact: true }).click();
  225 |     await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  226 |     await expect
  227 |       .poll(
  228 |         async () =>
  229 |           (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state.modelCredential?.state,
  230 |         { timeout: 30_000 }
  231 |       )
  232 |       .toBe('READY');
  233 |     const issued = JSON.parse(
  234 |       await deployment.sql(
  235 |         "select row_to_json(x) from (select count(*) as count,min((specification->>'durationSeconds')::bigint) as duration from enterprise_ai_session_key) x"
  236 |       )
  237 |     );
  238 |     expect(issued).toEqual({ count: 1, duration: 86400 });
  239 |     checkpoint('actual-desktop-login-native-key-ready');
  240 |     const beforeKeys = await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"');
  241 |     await page.evaluate(
  242 |       async sourceRoot => {
  243 |         await (window as any).desktopApp.projects.createLocalProject({
  244 |           name: '原生会话验收',
  245 |           sourceRoots: [sourceRoot]
  246 |         });
  247 |       },
  248 |       join(root, 'workspace')
  249 |     );
  250 |     await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  251 |     await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  252 |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  253 |     await expect(page.getByText('session-chain-ok', { exact: true }).last()).toBeVisible({ timeout: 90_000 });
  254 |     expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe(beforeKeys);
  255 |     const logs = await deployment.compose(['logs', '--no-color', 'native-management']);
  256 |     proof.syntheticCalls = (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  257 |     expect(proof.syntheticCalls).toBeGreaterThanOrEqual(2); // explicit health and actual chat
  258 |     for (const table of [
  259 |       'enterprise_ai_execution_instance',
  260 |       'enterprise_ai_task',
  261 |       'enterprise_ai_generation',
  262 |       'enterprise_ai_binding',
  263 |       'enterprise_ai_binding_lease',
  264 |       'enterprise_ai_native_credential'
  265 |     ])
  266 |       expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  267 |     proof.positiveInferenceAccepted = true;
```
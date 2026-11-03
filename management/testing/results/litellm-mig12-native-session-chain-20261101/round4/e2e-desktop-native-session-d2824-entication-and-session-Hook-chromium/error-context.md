# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> employee login delivers one native 24-hour Key and actual Desktop chat uses native authentication and session Hook
- Location: tests/e2e/desktop-native-session.spec.ts:15:1

# Error details

```
Error: expect(locator).toBeHidden() failed

Locator:  getByRole('dialog', { name: '启用 Provider', exact: true })
Expected: hidden
Received: visible
Timeout:  15000ms

Call log:
  - Expect "toBeHidden" getByRole('dialog', { name: '启用 Provider', exact: true }) with timeout 15000ms
  - waiting for getByRole('dialog', { name: '启用 Provider', exact: true })
    34 × locator resolved to <div role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="_r_2g_" class="ant-modal css-u6izyw">…</div>
       - unexpected value "visible"

```

```yaml
- dialog "启用 Provider":
  - button "关闭"
  - text: 启用 Provider 会话整链本地来源 · 当前版本 1
  - alert: 核对一个当前模型后启用 Provider 服务端将核对所选模型的当前配置、基础检查和人民币价格依据。模型仍需分别明确启用；不会自动恢复旧模型或设置默认模型。
  - alert
  - text: "* 核对模型 本地会话整链模型"
  - combobox "* 核对模型"
  - img "down"
  - list
  - text: "* 启用原因"
  - textbox "* 启用原因": 明确本地 Provider 启用，不隐式启用模型
  - button "关 闭"
  - button "确认启用 Provider"
```

# Test source

```ts
  79  |       const observed = await native('GET', '/native-subjects/' + mapping.id);
  80  |       expect(observed.subject.state, 'native subject ' + subject).toBe('VERIFIED');
  81  |     };
  82  |     await provision('ORGANIZATION', '1');
  83  |     await provision('DEPARTMENT', rootDepartment);
  84  |     await provision('DEPARTMENT', department.id);
  85  |     await provision('USER', employee.id);
  86  |     checkpoint('actual-native-budget-subjects-verified');
  87  | 
  88  |     const provider = await admin.post('/enterprise/ai/providers', {
  89  |       commandId: randomUUID(),
  90  |       reason: '显式本地合成来源',
  91  |       name: '会话整链本地来源',
  92  |       protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
  93  |       endpoint: 'https://api.provider.test/v1'
  94  |     });
  95  |     await native('PUT', '/providers/' + provider.id + '/credentials', {
  96  |       ...contract,
  97  |       reason: '本地合成凭据',
  98  |       apiKey: 'native-price-fixture'
  99  |     });
  100 |     const model = await admin.post('/enterprise/ai/models', {
  101 |       commandId: randomUUID(),
  102 |       reason: '显式本地会话整链',
  103 |       alias: 'session-' + randomUUID().slice(0, 8),
  104 |       displayName: '本地会话整链模型'
  105 |     });
  106 |     const path = '/models/' + model.id + '/configuration';
  107 |     const priceSource = '显式本地合成价格，不证明真实供应商人民币费用';
  108 |     const saved = await native('PUT', path, {
  109 |       ...contract,
  110 |       commandId: randomUUID(),
  111 |       reason: '隔离会话模型配置',
  112 |       expectedVersion: model.version,
  113 |       mapping: {
  114 |         providerId: provider.id,
  115 |         providerConfigVersion: '1',
  116 |         upstreamModel: 'session-synthetic',
  117 |         upstreamVersionOrAlias: 'session-synthetic-v1',
  118 |         inputTypes: ['TEXT'],
  119 |         contextTokens: 128000,
  120 |         maxOutputTokens: 4096,
  121 |         requiredCapabilities: []
  122 |       },
  123 |       pricing: {
  124 |         currency: 'CNY',
  125 |         changes: {
  126 |           input_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '1.01' },
  127 |           output_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '2.02' }
  128 |         }
  129 |       },
  130 |       priceSource
  131 |     });
  132 |     expect(saved.state).toBe('SAVED');
  133 |     const sample = await native('GET', path + '/effective-cost');
  134 |     expect(sample.state).toBe('AVAILABLE');
  135 |     expect(sample.pricing).toEqual({ input_cost_per_token: '0.00000101', output_cost_per_token: '0.00000202' });
  136 |     const schema = JSON.parse(
  137 |       await readFile(
  138 |         new URL(
  139 |           '../../../backend/ruoyi-admin/src/main/resources/native/litellm-pricing-schema-v1.json',
  140 |           import.meta.url
  141 |         ),
  142 |         'utf8'
  143 |       )
  144 |     );
  145 |     const pricingDigest = createHash('sha256')
  146 |       .update(
  147 |         'LITELLM_NATIVE_OBSERVED_PRICING_V1\n' +
  148 |           schema.catalogSha256 +
  149 |           '\n{"input_cost_per_token":0.00000101,"output_cost_per_token":0.00000202}\n'
  150 |       )
  151 |       .digest('hex');
  152 |     await deployment.pinSyntheticCurrentPrice({
  153 |       modelId: model.id,
  154 |       providerId: provider.id,
  155 |       providerConfigVersion: '1',
  156 |       upstreamModel: 'openai/session-synthetic',
  157 |       priceSource,
  158 |       pricingDigest,
  159 |       sourceDigests: [createHash('sha256').update(priceSource).digest('hex')],
  160 |       currency: 'CNY',
  161 |       coverage: 'ALL_APPLICABLE_NATIVE_COST_FIELDS'
  162 |     });
  163 |     const health = await native('POST', path + '/health', {
  164 |       ...contract,
  165 |       commandId: randomUUID(),
  166 |       reason: '明确当前基础检查',
  167 |       expectedVersion: saved.modelVersion,
  168 |       configurationCommandId: saved.commandId
  169 |     });
  170 |     expect(health.state).toBe('PASSED');
  171 |     await loginPage(managementPage, 'test.admin');
  172 |     await managementPage.goto('/admin/models?tab=providers&providerId=' + provider.id);
  173 |     await managementPage.getByRole('button', { name: '启用 Provider', exact: true }).click();
  174 |     const enableDialog = managementPage.getByRole('dialog', { name: '启用 Provider', exact: true });
  175 |     await enableDialog.getByLabel('核对模型', { exact: true }).click();
  176 |     await managementPage.getByText('本地会话整链模型', { exact: true }).last().click();
  177 |     await enableDialog.getByLabel('启用原因', { exact: true }).fill('明确本地 Provider 启用，不隐式启用模型');
  178 |     await enableDialog.getByRole('button', { name: '确认启用 Provider', exact: true }).click();
> 179 |     await expect(enableDialog).toBeHidden();
      |                                ^ Error: expect(locator).toBeHidden() failed
  180 |     expect((await admin.get('/enterprise/ai/providers/' + provider.id)).state).toBe('ENABLED');
  181 |     expect((await admin.get('/enterprise/ai/models/' + model.id)).enabled).toBe(false);
  182 |     checkpoint('actual-management-provider-enable-without-model-activation');
  183 |     const qualification = await native('GET', path + '/qualification');
  184 |     proof.qualification = qualification;
  185 |     expect(qualification.state, qualification.blockedReasons.join(',')).toBe('CONFIGURATION_READY');
  186 |     const enabled = await native('POST', path + '/enable', {
  187 |       ...contract,
  188 |       commandId: randomUUID(),
  189 |       reason: '明确本地模型启用',
  190 |       expectedVersion: qualification.modelVersion,
  191 |       configurationCommandId: saved.commandId
  192 |     });
  193 |     expect(enabled.state).toBe('CONFIRMED');
  194 |     const grant = await admin.get('/enterprise/ai/grants/ENTERPRISE/1');
  195 |     const selection = {
  196 |       expectedVersion: grant.version,
  197 |       allowMode: 'EXPLICIT',
  198 |       allowModelIds: [model.id],
  199 |       denyModelIds: []
  200 |     };
  201 |     const preview = await admin.post('/enterprise/ai/grants:preview', {
  202 |       subjectType: 'ENTERPRISE',
  203 |       subjectId: '1',
  204 |       ...selection
  205 |     });
  206 |     await native('PUT', '/grants/ENTERPRISE/1', {
  207 |       ...selection,
  208 |       commandId: randomUUID(),
  209 |       reason: '明确授予会话模型',
  210 |       previewId: preview.previewId
  211 |     });
  212 |     checkpoint('current-model-qualified-enabled-and-granted');
  213 | 
  214 |     const desktop = fileURLToPath(new URL('../../../../desktop-app/', import.meta.url));
  215 |     const requireDesktop = createRequire(join(desktop, 'package.json'));
  216 |     const executablePath: unknown = requireDesktop('electron');
  217 |     if (typeof executablePath !== 'string') throw new Error('Real Electron unavailable');
  218 |     const version = await promisify(execFile)(join(desktop, 'node_modules/.bin/codex'), ['--version']);
  219 |     const manifest = JSON.parse(
  220 |       await readFile(join(desktop, 'vendors/codex-app-server-client/protocol-manifest.json'), 'utf8')
  221 |     );
  222 |     expect(version.stdout.trim()).toBe('codex-cli ' + manifest.schemaGenerator.version);
  223 |     proof.appServerVersion = version.stdout.trim();
  224 |     const nativeRequire = createRequire(join(desktop, 'node_modules/@openai/codex/bin/codex.js'));
  225 |     const triples: Record<string, [string, string]> = {
  226 |       'darwin-arm64': ['darwin-arm64', 'aarch64-apple-darwin'],
  227 |       'darwin-x64': ['darwin-x64', 'x86_64-apple-darwin'],
  228 |       'linux-arm64': ['linux-arm64', 'aarch64-unknown-linux-musl'],
  229 |       'linux-x64': ['linux-x64', 'x86_64-unknown-linux-musl']
  230 |     };
  231 |     const target = triples[process.platform + '-' + process.arch];
  232 |     if (!target) throw new Error('Owned POSIX native fixture platform unavailable');
  233 |     const nativeBinary = await realpath(
  234 |       join(
  235 |         dirname(nativeRequire.resolve('@openai/codex-' + target[0] + '/package.json')),
  236 |         'vendor',
  237 |         target[1],
  238 |         'bin/codex'
  239 |       )
  240 |     );
  241 |     proof.appServerBinarySha256 = createHash('sha256')
  242 |       .update(await readFile(nativeBinary))
  243 |       .digest('hex');
  244 |     const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
  245 |     const launcher = join(root, 'native-app-server');
  246 |     const ca = join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'ca.crt');
  247 |     await writeFile(
  248 |       launcher,
  249 |       '#!/bin/sh\nif [ "$1" = "--version" ]; then exec ' +
  250 |         quote(nativeBinary) +
  251 |         ' --version; fi\nprintf \'%s\\n\' "$$" >> ' +
  252 |         quote(join(root, 'native-pids')) +
  253 |         '\nSSL_CERT_FILE=' +
  254 |         quote(ca) +
  255 |         ' exec ' +
  256 |         quote(nativeBinary) +
  257 |         ' app-server "$@"\n',
  258 |       { mode: 0o700 }
  259 |     );
  260 |     await chmod(launcher, 0o700);
  261 |     await Promise.all(['profile', 'codex', 'documents', 'workspace'].map(name => mkdir(join(root, name))));
  262 |     const env = Object.fromEntries(
  263 |       Object.entries({
  264 |         ...process.env,
  265 |         CODEX_APP_SERVER_BIN: launcher,
  266 |         PATH: join(desktop, 'node_modules/.bin') + delimiter + process.env.PATH,
  267 |         CODEX_HOME: join(root, 'codex'),
  268 |         CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
  269 |         DASWORK_ENTERPRISE_API_BASE_URL: deployment.backendURL,
  270 |         DASWORK_E2E_USER_DATA_DIR: join(root, 'profile'),
  271 |         DASWORK_E2E_DOCUMENTS_DIR: join(root, 'documents'),
  272 |         SSL_CERT_FILE: join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'ca.crt')
  273 |       }).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  274 |     );
  275 |     app = await _electron.launch({ executablePath, args: ['.'], cwd: desktop, env });
  276 |     const page = await app.firstWindow();
  277 |     await page.getByLabel('账号', { exact: true }).fill('native.employee');
  278 |     await page.getByLabel('密码', { exact: true }).fill(password);
  279 |     await page.getByRole('button', { name: '登录', exact: true }).click();
```
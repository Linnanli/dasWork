# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> employee login delivers one native 24-hour Key and actual Desktop chat uses native authentication and session Hook
- Location: tests/e2e/desktop-native-session.spec.ts:15:1

# Error details

```
Error: {"status":200,"code":500,"message":"发生未知异常，请联系管理员 [错误编号: 40226223]"}

expect(received).toBe(expected) // Object.is equality

Expected: "ENABLED"
Received: undefined
```

# Page snapshot

```yaml
- generic [ref=f1e1]:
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
            - button "appstore 模型与 Provider" [ref=f1e28]:
              - generic [ref=f1e29]:
                - img "appstore" [ref=f1e31]
                - generic [ref=f1e34]: 模型与 Provider
          - menuitem [ref=f1e35] [cursor=pointer]:
            - button "原生主体初始化" [ref=f1e37]
          - menuitem [ref=f1e42] [cursor=pointer]:
            - button "任务追踪与凭据" [ref=f1e44]
          - menuitem "系统管理" [ref=f1e49] [cursor=pointer]
          - menuitem "系统监控" [ref=f1e55] [cursor=pointer]
          - menuitem "系统工具" [ref=f1e61] [cursor=pointer]
          - menuitem "测试菜单" [ref=f1e67] [cursor=pointer]
          - menuitem [ref=f1e73] [cursor=pointer]:
            - button "AI会话" [ref=f1e75]
          - menuitem [ref=f1e80] [cursor=pointer]:
            - button "PLUS官网" [ref=f1e82]
        - generic [ref=f1e87] [cursor=pointer]
    - generic [ref=f1e90]:
      - banner [ref=f1e91]
      - banner [ref=f1e92]:
        - generic [ref=f1e93]:
          - generic [ref=f1e95]:
            - img "logo" [ref=f1e96]
            - generic [ref=f1e97]: DasWork
          - generic [ref=f1e101]:
            - button "搜索菜单" [ref=f1e103] [cursor=pointer]:
              - img "search" [ref=f1e105]
            - button [ref=f1e110] [cursor=pointer]:
              - img "bell" [ref=f1e112]
            - button "查询操作" [ref=f1e116] [cursor=pointer]
            - button "Gitee" [ref=f1e119] [cursor=pointer]:
              - img "github" [ref=f1e121]
            - button "文档" [ref=f1e125] [cursor=pointer]:
              - img "question-circle" [ref=f1e127]
            - button "全屏" [ref=f1e132] [cursor=pointer]:
              - img "fullscreen" [ref=f1e134]
            - button "语言" [ref=f1e138] [cursor=pointer]:
              - img "global" [ref=f1e140]
            - button "布局大小" [ref=f1e144] [cursor=pointer]:
              - img "column-height" [ref=f1e146]
            - button "布局设置" [ref=f1e150] [cursor=pointer]:
              - img "setting" [ref=f1e152]
            - generic [ref=f1e155] [cursor=pointer]: 测试管理员 · 企业管理员
      - main [ref=f1e160]:
        - generic [ref=f1e161]:
          - generic [ref=f1e162]:
            - button "首页" [ref=f1e163] [cursor=pointer]
            - button "appstore 模型与 Provider close" [ref=f1e167] [cursor=pointer]:
              - img "appstore" [ref=f1e169]
              - generic [ref=f1e172]: 模型与 Provider
              - img "close" [ref=f1e173]
          - button [ref=f1e176] [cursor=pointer]:
            - img "down" [ref=f1e178]
          - button "reload 刷新" [ref=f1e181] [cursor=pointer]:
            - img "reload" [ref=f1e183]
            - generic [ref=f1e186]: 刷新
        - main [ref=f1e188]:
          - generic [ref=f1e189]:
            - generic [ref=f1e191]:
              - generic [ref=f1e192]: 模型与 Provider
              - button "重新读取" [ref=f1e194] [cursor=pointer]
            - generic [ref=f1e196]:
              - generic [ref=f1e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-01T02:19:18.530660229Z
              - alert [ref=f1e198]:
                - generic [ref=f1e199]:
                  - generic [ref=f1e200]: 当前可管理配置草稿和持久凭据
                  - generic [ref=f1e201]: 在线资格尚未接入
              - generic [ref=f1e202]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
          - generic [ref=f1e203]:
            - generic [ref=f1e205]:
              - generic [ref=f1e206]: Provider 详情
              - button "返回列表" [ref=f1e208] [cursor=pointer]
            - generic [ref=f1e210]:
              - table [ref=f1e213]:
                - rowgroup [ref=f1e214]:
                  - row [ref=f1e215]:
                    - rowheader "名称" [ref=f1e216]
                    - cell "会话整链本地来源" [ref=f1e217]
                    - rowheader "ID" [ref=f1e218]
                    - cell "2116716394625536000" [ref=f1e219]
                  - row [ref=f1e220]:
                    - rowheader "状态" [ref=f1e221]
                    - cell "草稿" [ref=f1e222]
                    - rowheader "当前版本" [ref=f1e223]
                    - cell "1" [ref=f1e224]
                  - row [ref=f1e225]:
                    - rowheader "协议" [ref=f1e226]
                    - cell "OpenAI Chat Completions 草稿" [ref=f1e227]
                    - rowheader "当前配置版本" [ref=f1e228]
                    - cell "1" [ref=f1e229]
                  - row [ref=f1e230]:
                    - rowheader "服务地址" [ref=f1e231]
                    - cell "https://api.provider.test/v1" [ref=f1e232]
                    - rowheader "凭据状态" [ref=f1e233]
                    - cell "曾收到原生保存回执；当前值及模型可用性待检查" [ref=f1e234]
                  - row [ref=f1e235]:
                    - rowheader "凭据更新时间" [ref=f1e236]
                    - cell "2026-11-01T02:18:10.573660Z" [ref=f1e237]
                    - rowheader "已配置字段" [ref=f1e238]
                    - cell "apiKey" [ref=f1e239]
              - generic [ref=f1e240]: 更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
              - generic [ref=f1e241]:
                - button "编辑配置" [ref=f1e243] [cursor=pointer]
                - button "启用 Provider" [ref=f1e246] [cursor=pointer]
                - button "停用 Provider" [ref=f1e249] [cursor=pointer]
                - button "删除 Provider（保留历史）" [ref=f1e252] [cursor=pointer]
              - generic [ref=f1e254]:
                - tablist [ref=f1e255]:
                  - generic [ref=f1e257]:
                    - tab "配置版本" [selected] [ref=f1e259] [cursor=pointer]
                    - tab "LiteLLM 凭据" [ref=f1e261] [cursor=pointer]
                    - tab "关联模型及固定绑定" [ref=f1e263] [cursor=pointer]
                    - tab "操作记录" [ref=f1e265] [cursor=pointer]
                - tabpanel "配置版本" [ref=f1e268]:
                  - table [ref=f1e275]:
                    - rowgroup [ref=f1e276]:
                      - row [ref=f1e277]:
                        - columnheader "配置版本" [ref=f1e278]
                        - columnheader "协议" [ref=f1e279]
                        - columnheader "服务地址" [ref=f1e280]
                        - columnheader "创建时间" [ref=f1e281]
                    - rowgroup [ref=f1e282]:
                      - row [ref=f1e283]:
                        - cell "1" [ref=f1e284]
                        - cell "OPENAI_CHAT_COMPLETIONS_V1" [ref=f1e285]
                        - cell "https://api.provider.test/v1" [ref=f1e286]
                        - cell "2026-11-01T02:18:09.818777Z" [ref=f1e287]
                  - generic [ref=f1e288]:
                    - list [ref=f1e290]:
                      - listitem [ref=f1e291]: 共 1 条
                      - listitem "上一页" [ref=f1e292]:
                        - button [disabled] [ref=f1e293]:
                          - img "left" [ref=f1e294]
                      - listitem "1" [ref=f1e297] [cursor=pointer]
                      - listitem "下一页" [ref=f1e299]:
                        - button [disabled] [ref=f1e300]:
                          - img "right" [ref=f1e301]
                      - listitem [ref=f1e304]:
                        - generic [ref=f1e305]:
                          - generic "20 条/页" [ref=f1e306]:
                            - text: 20 条/页
                            - combobox "页码" [ref=f1e307]
                          - img "down" [ref=f1e309]
                    - generic [ref=f1e312]: 截至 2026-11-01T02:19:18.794426476Z
  - generic [ref=f1e314]:
    - dialog "启用 Provider":
      - generic [ref=f1e315]:
        - button "关闭" [ref=f1e316] [cursor=pointer]:
          - generic "关闭" [ref=f1e317]:
            - img "close" [ref=f1e318]
        - generic [ref=f1e321]: 启用 Provider
        - generic [ref=f1e324]:
          - generic [ref=f1e325]: 会话整链本地来源 · 当前版本 1
          - alert [ref=f1e326]:
            - generic [ref=f1e327]:
              - generic [ref=f1e328]: 核对一个当前模型后启用 Provider
              - generic [ref=f1e329]: 服务端将核对所选模型的当前配置、基础检查和人民币价格依据。模型仍需分别明确启用；不会自动恢复旧模型或设置默认模型。
          - alert [ref=f1e330]:
            - img "close-circle" [ref=f1e332]
            - generic [ref=f1e335]: "发生未知异常，请联系管理员 [错误编号: 40226223]"
          - generic [ref=f1e337]:
            - generic [ref=f1e339]:
              - generic "核对模型" [ref=f1e341]: "* 核对模型"
              - generic [ref=f1e345] [cursor=pointer]:
                - generic "本地会话整链模型" [ref=f1e346]:
                  - text: 本地会话整链模型
                  - combobox "* 核对模型" [ref=f1e347]
                - img "down" [ref=f1e349]
            - list [ref=f1e354]:
              - listitem "上一页" [ref=f1e355]:
                - button [disabled] [ref=f1e356]:
                  - img "left" [ref=f1e357]
              - listitem "1/1" [ref=f1e360]:
                - textbox "跳至" [ref=f1e361]: "1"
                - generic [ref=f1e362]: /
                - text: "1"
              - listitem "下一页" [ref=f1e363]:
                - button [disabled] [ref=f1e364]:
                  - img "right" [ref=f1e365]
            - generic [ref=f1e369]:
              - generic "启用原因" [ref=f1e371]: "* 启用原因"
              - textbox "* 启用原因" [ref=f1e375]: 明确本地 Provider 启用，不隐式启用模型
        - generic [ref=f1e377]:
          - button "关 闭" [ref=f1e379] [cursor=pointer]
          - button "确认启用 Provider" [active] [ref=f1e382] [cursor=pointer]
```

# Test source

```ts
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
  178 |     const providerResponse = managementPage.waitForResponse(
  179 |       response =>
  180 |         new URL(response.url()).pathname.endsWith('/providers/' + provider.id + '/enable') &&
  181 |         response.request().method() === 'POST'
  182 |     );
  183 |     await enableDialog.getByRole('button', { name: '确认启用 Provider', exact: true }).click();
  184 |     const providerResult = await providerResponse;
  185 |     const providerPayload = await providerResult.json();
  186 |     proof.providerEnable = {
  187 |       status: providerResult.status(),
  188 |       code: providerPayload.errorCode ?? providerPayload.code,
  189 |       message: providerPayload.msg ?? providerPayload.message,
  190 |       blockedReasons: providerPayload.details?.blockedReasons
  191 |     };
  192 |     expect(providerResult.status(), JSON.stringify(proof.providerEnable)).toBe(200);
> 193 |     expect(providerPayload.data?.state, JSON.stringify(proof.providerEnable)).toBe('ENABLED');
      |                                                                               ^ Error: {"status":200,"code":500,"message":"发生未知异常，请联系管理员 [错误编号: 40226223]"}
  194 |     await expect(enableDialog).toBeHidden({ timeout: 30_000 });
  195 |     expect((await admin.get('/enterprise/ai/providers/' + provider.id)).state).toBe('ENABLED');
  196 |     expect((await admin.get('/enterprise/ai/models/' + model.id)).enabled).toBe(false);
  197 |     checkpoint('actual-management-provider-enable-without-model-activation');
  198 |     const qualification = await native('GET', path + '/qualification');
  199 |     proof.qualification = qualification;
  200 |     expect(qualification.state, qualification.blockedReasons.join(',')).toBe('CONFIGURATION_READY');
  201 |     const enabled = await native('POST', path + '/enable', {
  202 |       ...contract,
  203 |       commandId: randomUUID(),
  204 |       reason: '明确本地模型启用',
  205 |       expectedVersion: qualification.modelVersion,
  206 |       configurationCommandId: saved.commandId
  207 |     });
  208 |     expect(enabled.state).toBe('CONFIRMED');
  209 |     const grant = await admin.get('/enterprise/ai/grants/ENTERPRISE/1');
  210 |     const selection = {
  211 |       expectedVersion: grant.version,
  212 |       allowMode: 'EXPLICIT',
  213 |       allowModelIds: [model.id],
  214 |       denyModelIds: []
  215 |     };
  216 |     const preview = await admin.post('/enterprise/ai/grants:preview', {
  217 |       subjectType: 'ENTERPRISE',
  218 |       subjectId: '1',
  219 |       ...selection
  220 |     });
  221 |     await native('PUT', '/grants/ENTERPRISE/1', {
  222 |       ...selection,
  223 |       commandId: randomUUID(),
  224 |       reason: '明确授予会话模型',
  225 |       previewId: preview.previewId
  226 |     });
  227 |     checkpoint('current-model-qualified-enabled-and-granted');
  228 | 
  229 |     const desktop = fileURLToPath(new URL('../../../../desktop-app/', import.meta.url));
  230 |     const requireDesktop = createRequire(join(desktop, 'package.json'));
  231 |     const executablePath: unknown = requireDesktop('electron');
  232 |     if (typeof executablePath !== 'string') throw new Error('Real Electron unavailable');
  233 |     const version = await promisify(execFile)(join(desktop, 'node_modules/.bin/codex'), ['--version']);
  234 |     const manifest = JSON.parse(
  235 |       await readFile(join(desktop, 'vendors/codex-app-server-client/protocol-manifest.json'), 'utf8')
  236 |     );
  237 |     expect(version.stdout.trim()).toBe('codex-cli ' + manifest.schemaGenerator.version);
  238 |     proof.appServerVersion = version.stdout.trim();
  239 |     const nativeRequire = createRequire(join(desktop, 'node_modules/@openai/codex/bin/codex.js'));
  240 |     const triples: Record<string, [string, string]> = {
  241 |       'darwin-arm64': ['darwin-arm64', 'aarch64-apple-darwin'],
  242 |       'darwin-x64': ['darwin-x64', 'x86_64-apple-darwin'],
  243 |       'linux-arm64': ['linux-arm64', 'aarch64-unknown-linux-musl'],
  244 |       'linux-x64': ['linux-x64', 'x86_64-unknown-linux-musl']
  245 |     };
  246 |     const target = triples[process.platform + '-' + process.arch];
  247 |     if (!target) throw new Error('Owned POSIX native fixture platform unavailable');
  248 |     const nativeBinary = await realpath(
  249 |       join(
  250 |         dirname(nativeRequire.resolve('@openai/codex-' + target[0] + '/package.json')),
  251 |         'vendor',
  252 |         target[1],
  253 |         'bin/codex'
  254 |       )
  255 |     );
  256 |     proof.appServerBinarySha256 = createHash('sha256')
  257 |       .update(await readFile(nativeBinary))
  258 |       .digest('hex');
  259 |     const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
  260 |     const launcher = join(root, 'native-app-server');
  261 |     const ca = join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'ca.crt');
  262 |     await writeFile(
  263 |       launcher,
  264 |       '#!/bin/sh\nif [ "$1" = "--version" ]; then exec ' +
  265 |         quote(nativeBinary) +
  266 |         ' --version; fi\nprintf \'%s\\n\' "$$" >> ' +
  267 |         quote(join(root, 'native-pids')) +
  268 |         '\nSSL_CERT_FILE=' +
  269 |         quote(ca) +
  270 |         ' exec ' +
  271 |         quote(nativeBinary) +
  272 |         ' app-server "$@"\n',
  273 |       { mode: 0o700 }
  274 |     );
  275 |     await chmod(launcher, 0o700);
  276 |     await Promise.all(['profile', 'codex', 'documents', 'workspace'].map(name => mkdir(join(root, name))));
  277 |     const env = Object.fromEntries(
  278 |       Object.entries({
  279 |         ...process.env,
  280 |         CODEX_APP_SERVER_BIN: launcher,
  281 |         PATH: join(desktop, 'node_modules/.bin') + delimiter + process.env.PATH,
  282 |         CODEX_HOME: join(root, 'codex'),
  283 |         CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
  284 |         DASWORK_ENTERPRISE_API_BASE_URL: deployment.backendURL,
  285 |         DASWORK_E2E_USER_DATA_DIR: join(root, 'profile'),
  286 |         DASWORK_E2E_DOCUMENTS_DIR: join(root, 'documents'),
  287 |         SSL_CERT_FILE: join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'ca.crt')
  288 |       }).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  289 |     );
  290 |     app = await _electron.launch({ executablePath, args: ['.'], cwd: desktop, env });
  291 |     const page = await app.firstWindow();
  292 |     await page.getByLabel('账号', { exact: true }).fill('native.employee');
  293 |     await page.getByLabel('密码', { exact: true }).fill(password);
```
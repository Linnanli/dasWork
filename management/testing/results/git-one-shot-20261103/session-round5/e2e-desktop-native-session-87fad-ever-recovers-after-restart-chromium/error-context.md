# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop one-shot Git generation shares the native session Key and never recovers after restart
- Location: tests/e2e/desktop-native-session.spec.ts:75:1

# Error details

```
Error: native subject ORGANIZATION

expect(received).toBe(expected) // Object.is equality

Expected: "VERIFIED"
Received: "PLANNED"
```

# Test source

```ts
  83  |     ? 'actual Desktop Goal continuation and running-turn steer preserve the original native session Key'
  84  |     : longQueue
  85  |     ? 'actual Desktop active stream exceeds 300 seconds and queued continuation keeps the original session Key'
  86  |     : gitRaces
  87  |     ? 'actual Desktop Git before-send and completed-native cancellation never commit or replay'
  88  |     : gitFaults
  89  |     ? 'actual Desktop one-shot Git cancellation, lifecycle, timeout and app-server crash never commit or replay'
  90  |     : gitCommitMessage
  91  |     ? 'actual Desktop one-shot Git generation shares the native session Key and never recovers after restart'
  92  |     : securityRevocation
  93  |     ? 'actual Desktop logout, disable and password reset revoke original session Keys without affecting independent sessions'
  94  |     : budgetCycle
  95  |     ? calendar
  96  |       ? calendarScenario === 'DAILY_WRITER'
  97  |         ? 'actual Desktop daily writer and Java distinguish native date labels from Shanghai log dates'
  98  |         : 'actual Desktop writer and Java budget form cross the same isolated container calendar month'
  99  |       : 'actual Desktop request settles after the registered native budget job crosses a controlled month boundary'
  100 |     : logWriter
  101 |       ? 'actual Desktop native log writer reaches private Java read and fixed-employee personnel page'
  102 |       : budget
  103 |         ? 'actual Desktop original Keys retain historical costs and enforce enterprise, user and three department budget levels'
  104 |         : access
  105 |           ? 'actual Desktop multi-client original Keys survive partial department update and administrator retry'
  106 |           : faults
  107 |             ? 'actual Desktop short-session expiry, native expiry, Hook outage and logout cleanup faults'
  108 |             : 'employee login delivers one native 24-hour Key and actual Desktop chat uses native authentication and session Hook',
  109 |   async ({ admin, deployment, page: managementPage }, testInfo) => {
  110 |     const scenarioStartedAt = Date.now();
  111 |     const proof: Record<string, any> = {
  112 |       scope:
  113 |         'actual Java/native/Hook/Electron/Main/preload/Renderer/pinned app-server; explicit mock enterprise licence and synthetic provider',
  114 |       formalAcceptance: false,
  115 |       paidSupplierCalls: 0,
  116 |       costCny: '0.00',
  117 |       checkpoints: [],
  118 |       positiveInferenceAccepted: false,
  119 |       faultMatrixAccepted: false,
  120 |       accessUpdatesAccepted: false,
  121 |       budgetAttributionAccepted: false,
  122 |       budgetMatrixAccepted: false,
  123 |       configuredDurationSeconds: faults ? 90 : 86400
  124 |     };
  125 |     const checkpoint = (value: string) => {
  126 |       proof.checkpoints.push(value);
  127 |       const elapsedMs = Date.now() - scenarioStartedAt;
  128 |       (proof.checkpointTimings ??= []).push({ checkpoint: value, elapsedMs });
  129 |       console.log('NATIVE_SESSION_TIMING ' + JSON.stringify({ checkpoint: value, elapsedMs }));
  130 |       console.log('NATIVE_SESSION_CHECKPOINT ' + value);
  131 |     };
  132 |     const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
  133 |     const native = async (method: string, path: string, body?: object, expected = 200) => {
  134 |       const response = await fetch(deployment.baseURL + '/api/enterprise/ai' + path, {
  135 |         method,
  136 |         headers: {
  137 |           'Content-Type': 'application/json',
  138 |           'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1',
  139 |           Authorization: 'Bearer ' + admin.token
  140 |         },
  141 |         body: body === undefined ? undefined : JSON.stringify(body),
  142 |         signal: AbortSignal.timeout(60_000)
  143 |       });
  144 |       const value = await response.json();
  145 |       expect(response.status, method + ' ' + path + ': ' + (value.errorCode ?? value.code)).toBe(expected);
  146 |       return value.data;
  147 |     };
  148 |     let app: ElectronApplication | undefined;
  149 |     const clients: ElectronApplication[] = [];
  150 |     let backendPaused = false;
  151 |     let activeGate: string | undefined;
  152 |     let activeBudgetGate: string | undefined;
  153 |     const root = await mkdtemp(join(tmpdir(), 'daswork-native-session-desktop-'));
  154 |     try {
  155 |       const budgetParent = budget ? await admin.department('SESSION-PARENT') : null;
  156 |       const department = await admin.department('SESSION', budgetParent ? { parentId: budgetParent.id } : {});
  157 |       const employee = await admin.person('native.employee', department.id);
  158 |       await admin.activate(employee);
  159 |       checkpoint('real-business-employee-active');
  160 |       const rootDepartment = await deployment.sql('select root_dept_id::text from enterprise_instance where id=1');
  161 |       const provision = async (subject: string, subjectId: string) => {
  162 |         const mapping = await native(
  163 |           'POST',
  164 |           '/native-subjects',
  165 |           {
  166 |             ...contract,
  167 |             commandId: randomUUID(),
  168 |             reason: '显式隔离会话整链主体',
  169 |             subject,
  170 |             subjectId,
  171 |             initialBudgetAction: subject === 'USER' ? 'REMOVE' : 'LIMIT',
  172 |             initialLimit: subject === 'USER' ? null : '1'
  173 |           },
  174 |           201
  175 |         );
  176 |         await native(
  177 |           'POST',
  178 |           '/native-subjects/' + mapping.id + ':provision',
  179 |           { ...contract, commandId: randomUUID(), reason: '显式隔离原生主体初始化', expectedVersion: mapping.version },
  180 |           202
  181 |         );
  182 |         const observed = await native('GET', '/native-subjects/' + mapping.id);
> 183 |         expect(observed.subject.state, 'native subject ' + subject).toBe('VERIFIED');
      |                                                                     ^ Error: native subject ORGANIZATION
  184 |       };
  185 |       await provision('ORGANIZATION', '1');
  186 |       await provision('DEPARTMENT', rootDepartment);
  187 |       if (budgetParent) await provision('DEPARTMENT', budgetParent.id);
  188 |       await provision('DEPARTMENT', department.id);
  189 |       await provision('USER', employee.id);
  190 |       const destination = access
  191 |         ? await admin.department('SESSION-DEST', budgetParent ? { parentId: budgetParent.id } : {})
  192 |         : null;
  193 |       if (destination) await provision('DEPARTMENT', destination.id);
  194 |       checkpoint('actual-native-budget-subjects-verified');
  195 | 
  196 |       const provider = await admin.post('/enterprise/ai/providers', {
  197 |         commandId: randomUUID(),
  198 |         reason: '显式本地合成来源',
  199 |         name: '会话整链本地来源',
  200 |         protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
  201 |         endpoint: 'https://api.provider.test/v1'
  202 |       });
  203 |       await native('PUT', '/providers/' + provider.id + '/credentials', {
  204 |         ...contract,
  205 |         reason: '本地合成凭据',
  206 |         apiKey: 'native-price-fixture'
  207 |       });
  208 |       const configureModel = async (displayName: string) => {
  209 |         const model = await admin.post('/enterprise/ai/models', {
  210 |           commandId: randomUUID(),
  211 |           reason: '显式本地会话整链',
  212 |           alias: 'session-' + randomUUID().slice(0, 8),
  213 |           displayName
  214 |         });
  215 |         const path = '/models/' + model.id + '/configuration';
  216 |         const priceSource = '显式本地合成价格，不证明真实供应商人民币费用';
  217 |         const saved = await native('PUT', path, {
  218 |           ...contract,
  219 |           commandId: randomUUID(),
  220 |           reason: '隔离会话模型配置',
  221 |           expectedVersion: model.version,
  222 |           mapping: {
  223 |             providerId: provider.id,
  224 |             providerConfigVersion: '1',
  225 |             upstreamModel: 'session-synthetic',
  226 |             upstreamVersionOrAlias: 'session-synthetic-v1',
  227 |             inputTypes: ['TEXT'],
  228 |             contextTokens: 128000,
  229 |             maxOutputTokens: 4096,
  230 |             requiredCapabilities: []
  231 |           },
  232 |           pricing: {
  233 |             currency: 'CNY',
  234 |             changes: {
  235 |               input_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '1.01' },
  236 |               output_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '2.02' }
  237 |             }
  238 |           },
  239 |           priceSource
  240 |         });
  241 |         expect(saved.state).toBe('SAVED');
  242 |         const sample = await native('GET', path + '/effective-cost');
  243 |         expect(sample.state).toBe('AVAILABLE');
  244 |         expect(sample.pricing).toEqual({ input_cost_per_token: '0.00000101', output_cost_per_token: '0.00000202' });
  245 |         const schema = JSON.parse(
  246 |           await readFile(
  247 |             new URL(
  248 |               '../../../backend/ruoyi-admin/src/main/resources/native/litellm-pricing-schema-v1.json',
  249 |               import.meta.url
  250 |             ),
  251 |             'utf8'
  252 |           )
  253 |         );
  254 |         const pricingDigest = createHash('sha256')
  255 |           .update(
  256 |             'LITELLM_NATIVE_OBSERVED_PRICING_V1\n' +
  257 |               schema.catalogSha256 +
  258 |               '\n{"input_cost_per_token":0.00000101,"output_cost_per_token":0.00000202}\n'
  259 |           )
  260 |           .digest('hex');
  261 |         const priceEntry = {
  262 |           modelId: model.id,
  263 |           providerId: provider.id,
  264 |           providerConfigVersion: '1',
  265 |           upstreamModel: 'openai/session-synthetic',
  266 |           priceSource,
  267 |           pricingDigest,
  268 |           sourceDigests: [createHash('sha256').update(priceSource).digest('hex')],
  269 |           currency: 'CNY',
  270 |           coverage: 'ALL_APPLICABLE_NATIVE_COST_FIELDS'
  271 |         };
  272 |         return { model, path, saved, priceEntry };
  273 |       };
  274 |       const primary = await configureModel('本地会话整链模型');
  275 |       const secondary = access ? await configureModel('本地会话保留模型') : null;
  276 |       const configurations = secondary ? [primary, secondary] : [primary];
  277 |       const { model } = primary;
  278 |       await deployment.pinSyntheticCurrentPrice(configurations.map(value => value.priceEntry));
  279 |       for (const { path, saved } of configurations) {
  280 |         const health = await native('POST', path + '/health', {
  281 |           ...contract,
  282 |           commandId: randomUUID(),
  283 |           reason: '明确当前基础检查',
```
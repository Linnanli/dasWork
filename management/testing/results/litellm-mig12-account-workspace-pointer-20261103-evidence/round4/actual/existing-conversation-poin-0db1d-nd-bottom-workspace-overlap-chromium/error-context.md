# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: existing-conversation-pointer.spec.ts >> actual existing conversation mouse click probes account and bottom workspace overlap
- Location: ../../../../../../../private/tmp/dascowork-account-pointer-live-20261103/existing-conversation-pointer.spec.ts:75:1

# Error details

```
Error: ENOENT: no such file or directory, open '/backend/ruoyi-admin/src/main/resources/native/litellm-pricing-schema-v1.json'
```

# Test source

```ts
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
  183 |         expect(observed.subject.state, 'native subject ' + subject).toBe('VERIFIED');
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
> 246 |           await readFile(
      |           ^ Error: ENOENT: no such file or directory, open '/backend/ruoyi-admin/src/main/resources/native/litellm-pricing-schema-v1.json'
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
  284 |           expectedVersion: saved.modelVersion,
  285 |           configurationCommandId: saved.commandId
  286 |         });
  287 |         expect(health.state).toBe('PASSED');
  288 |       }
  289 |       await loginPage(managementPage, 'test.admin');
  290 |       await managementPage.goto('/admin/models?tab=providers&providerId=' + provider.id);
  291 |       await managementPage.getByRole('button', { name: '启用 Provider', exact: true }).click();
  292 |       const enableDialog = managementPage.getByRole('dialog', { name: '启用 Provider', exact: true });
  293 |       await enableDialog.getByLabel('核对模型', { exact: true }).click();
  294 |       await managementPage.getByText('本地会话整链模型', { exact: true }).last().click();
  295 |       await enableDialog.getByLabel('启用原因', { exact: true }).fill('明确本地 Provider 启用，不隐式启用模型');
  296 |       const providerResponse = managementPage.waitForResponse(
  297 |         response =>
  298 |           new URL(response.url()).pathname.endsWith('/providers/' + provider.id + '/enable') &&
  299 |           response.request().method() === 'POST'
  300 |       );
  301 |       await enableDialog.getByRole('button', { name: '确认启用 Provider', exact: true }).click();
  302 |       const providerResult = await providerResponse;
  303 |       const providerPayload = await providerResult.json();
  304 |       proof.providerEnable = {
  305 |         status: providerResult.status(),
  306 |         code: providerPayload.errorCode ?? providerPayload.code,
  307 |         message: providerPayload.msg ?? providerPayload.message,
  308 |         blockedReasons: providerPayload.details?.blockedReasons
  309 |       };
  310 |       expect(providerResult.status(), JSON.stringify(proof.providerEnable)).toBe(200);
  311 |       expect(providerPayload.data?.state, JSON.stringify(proof.providerEnable)).toBe('ENABLED');
  312 |       await expect(enableDialog).toBeHidden({ timeout: 30_000 });
  313 |       expect((await admin.get('/enterprise/ai/providers/' + provider.id)).state).toBe('ENABLED');
  314 |       expect((await admin.get('/enterprise/ai/models/' + model.id)).enabled).toBe(false);
  315 |       checkpoint('actual-management-provider-enable-without-model-activation');
  316 |       for (const { path, saved } of configurations) {
  317 |         const qualification = await native('GET', path + '/qualification');
  318 |         proof.qualification = qualification;
  319 |         expect(qualification.state, qualification.blockedReasons.join(',')).toBe('CONFIGURATION_READY');
  320 |         const enabled = await native('POST', path + '/enable', {
  321 |           ...contract,
  322 |           commandId: randomUUID(),
  323 |           reason: '明确本地模型启用',
  324 |           expectedVersion: qualification.modelVersion,
  325 |           configurationCommandId: saved.commandId
  326 |         });
  327 |         expect(enabled.state).toBe('CONFIRMED');
  328 |       }
  329 |       const grant = await admin.get('/enterprise/ai/grants/ENTERPRISE/1');
  330 |       const selection = {
  331 |         expectedVersion: grant.version,
  332 |         allowMode: 'EXPLICIT',
  333 |         allowModelIds: configurations.map(value => value.model.id),
  334 |         denyModelIds: []
  335 |       };
  336 |       const preview = await admin.post('/enterprise/ai/grants:preview', {
  337 |         subjectType: 'ENTERPRISE',
  338 |         subjectId: '1',
  339 |         ...selection
  340 |       });
  341 |       await native('PUT', '/grants/ENTERPRISE/1', {
  342 |         ...selection,
  343 |         commandId: randomUUID(),
  344 |         reason: '明确授予会话模型',
  345 |         previewId: preview.previewId
  346 |       });
```
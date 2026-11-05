# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-native-deletion-concurrency.spec.ts >> 实际删除竞态及回执丢失保护配置、绑定与后来保存的凭据
- Location: tests/e2e/ai-native-deletion-concurrency.spec.ts:10:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: "DELETED"
Received: "UNKNOWN"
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
            - generic [ref=f1e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-03T19:04:46.081574717Z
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
                  - cell "删除竞态来源" [ref=f1e224]
                  - rowheader "ID" [ref=f1e225]
                  - cell "2117694453550604288" [ref=f1e226]
                - row [ref=f1e227]:
                  - rowheader "状态" [ref=f1e228]
                  - cell "草稿" [ref=f1e229]
                  - rowheader "当前版本" [ref=f1e230]
                  - cell "1" [ref=f1e231]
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
                  - cell "2026-11-03T19:04:38.425372Z" [ref=f1e244]
                  - rowheader "已配置字段" [ref=f1e245]
                  - cell "apiKey" [ref=f1e246]
            - generic [ref=f1e247]: 更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
            - generic [ref=f1e248]:
              - button "编辑配置" [ref=f1e250] [cursor=pointer]
              - button "启用 Provider" [ref=f1e253] [cursor=pointer]
              - button "停用 Provider" [ref=f1e256] [cursor=pointer]
              - button "删除 Provider（保留历史）" [ref=f1e259] [cursor=pointer]
            - generic [ref=f1e261]:
              - tablist [ref=f1e262]:
                - generic [ref=f1e264]:
                  - tab "配置版本" [ref=f1e266] [cursor=pointer]
                  - tab "LiteLLM 凭据" [selected] [ref=f1e268] [cursor=pointer]
                  - tab "关联模型及固定绑定" [ref=f1e270] [cursor=pointer]
                  - tab "操作记录" [ref=f1e272] [cursor=pointer]
              - tabpanel "LiteLLM 凭据" [ref=f1e275]:
                - generic [ref=f1e276]:
                  - alert [ref=f1e278]:
                    - generic [ref=f1e279]:
                      - generic [ref=f1e280]: 原生凭据直接保存，历史版本记录保留查询
                      - generic [ref=f1e281]: 保存允许覆盖同一凭据。查询仅反映当前服务进程，不能证明本次输入值或模型采用情况。
                  - button "保存凭据" [ref=f1e283] [cursor=pointer]
                  - button "刷新凭据记录" [ref=f1e286] [cursor=pointer]
                  - generic [ref=f1e289]:
                    - generic [ref=f1e290]: 删除供应商凭据
                    - generic [ref=f1e293]:
                      - generic [ref=f1e294]: 当前所有模型绑定（含停用模型）必须解除。仅改映射未确认保存时，旧部署的凭据仍受保护。删除不会注销供应商平台的 API Key。
                      - generic [ref=f1e295]: 当前状态：尚未提交删除
                      - button "核对当前删除状态" [ref=f1e296] [cursor=pointer]
                      - generic [ref=f1e298]:
                        - generic [ref=f1e300]:
                          - generic "删除原因" [ref=f1e302]: "* 删除原因"
                          - textbox "* 删除原因" [ref=f1e306]: 实际页面删除竞态联验
                        - generic [ref=f1e312] [cursor=pointer]:
                          - checkbox "我确认删除供应商凭据，保留历史记录" [ref=f1e314]
                          - generic [ref=f1e315]: 我确认删除供应商凭据，保留历史记录
                        - button "确认删除供应商凭据" [disabled] [ref=f1e316]:
                          - generic:
                            - img "loading"
                      - generic [ref=f1e317]:
                        - generic [ref=f1e319]:
                          - generic "原删除命令编号" [ref=f1e321]: "* 原删除命令编号"
                          - textbox "* 原删除命令编号" [ref=f1e325]: 81693d64-24bc-4281-9288-d6f6c2c31db8
                        - generic [ref=f1e326]:
                          - button "查询原删除结果" [ref=f1e328] [cursor=pointer]
                          - generic [ref=f1e330]: 刷新页面后可用原编号查回，查询不会重发删除。
                  - generic [ref=f1e331]:
                    - table [ref=f1e338]:
                      - rowgroup [ref=f1e339]:
                        - row [ref=f1e340]:
                          - columnheader "凭据版本" [ref=f1e341]
                          - columnheader "所属配置版本" [ref=f1e342]
                          - columnheader "字段" [ref=f1e343]
                          - columnheader "状态" [ref=f1e344]
                          - columnheader "写入回执" [ref=f1e345]
                          - columnheader "最近查询" [ref=f1e346]
                          - columnheader "引用核查" [ref=f1e347]
                          - columnheader "原操作" [ref=f1e348]
                          - columnheader "更新时间" [ref=f1e349]
                      - rowgroup [ref=f1e350]:
                        - row [ref=f1e351]:
                          - cell "暂无记录" [ref=f1e352]
                    - generic [ref=f1e354]:
                      - list [ref=f1e356]:
                        - listitem [ref=f1e357]: 共 0 条
                        - listitem "上一页" [ref=f1e358]:
                          - button [disabled] [ref=f1e359]:
                            - img "left" [ref=f1e360]
                        - listitem "1" [ref=f1e363] [cursor=pointer]
                        - listitem "下一页" [ref=f1e365]:
                          - button [disabled] [ref=f1e366]:
                            - img "right" [ref=f1e367]
                        - listitem [ref=f1e370]:
                          - generic [ref=f1e371]:
                            - generic "20 条/页" [ref=f1e372]:
                              - text: 20 条/页
                              - combobox "页码" [ref=f1e373]
                            - img "down" [ref=f1e375]
                      - generic [ref=f1e378]: 截至 2026-11-03T19:04:46.464931Z
```

# Test source

```ts
  101 |       .toBe(true);
  102 |   };
  103 |   const release = async () => {
  104 |     if (activeHold) {
  105 |       const id = activeHold;
  106 |       activeHold = undefined;
  107 |       await deployment.release(id);
  108 |     }
  109 |   };
  110 |   const uiStart = async (kind: 'model' | 'credential', id: string) => {
  111 |     await page.goto(kind === 'model' ? '/admin/models?modelId=' + id : '/admin/models?tab=providers&providerId=' + id);
  112 |     if (kind === 'credential') await page.getByRole('tab', { name: 'LiteLLM 凭据', exact: true }).click();
  113 |     const card = page.getByTestId('native-delete-' + kind);
  114 |     await card.getByLabel('删除原因', { exact: true }).fill('实际页面删除竞态联验');
  115 |     await card.getByRole('checkbox').check();
  116 |     const pending = page.waitForResponse(
  117 |       r => r.request().method() === 'DELETE' && new URL(r.url()).pathname.endsWith('/deletion')
  118 |     );
  119 |     await card
  120 |       .getByRole('button', { name: kind === 'model' ? '确认删除模型配置' : '确认删除供应商凭据', exact: true })
  121 |       .click();
  122 |     return { pending, card };
  123 |   };
  124 |   const noAck = (view: any, visibility: string) => {
  125 |     expect(view.state).toBe('UNKNOWN');
  126 |     expect(view.visibility).toBe(visibility);
  127 |     expect(view.acknowledgedAt).toBeNull();
  128 |     expect(view.errorCode).toBe('NATIVE_DELETE_ACK_UNAVAILABLE');
  129 |   };
  130 |   try {
  131 |     const [sourceA, sourceB, modelA, candidateA, modelB, candidateB] = await Promise.all([
  132 |       provider(),
  133 |       provider(),
  134 |       draft(),
  135 |       draft(),
  136 |       draft(),
  137 |       draft()
  138 |     ]);
  139 |     await Promise.all([
  140 |       api('PUT', credentialPath(sourceA.id), credentialInput()),
  141 |       api('PUT', credentialPath(sourceB.id), credentialInput())
  142 |     ]);
  143 |     expect((await api('PUT', modelPath(modelA.id), configuration(sourceA.id, modelA.version))).state).toBe('SAVED');
  144 |     await loginPage(page, 'test.admin');
  145 | 
  146 |     stage = 'MODEL_HOLD';
  147 |     const modelDeletePath = modelPath(modelA.id) + '/deletion';
  148 |     const modelInput = deletion(await api('GET', modelDeletePath), 'MODEL');
  149 |     const modelHold = (activeHold = await deployment.arm('MODEL', 'HOLD'));
  150 |     const pendingModel = api('DELETE', modelDeletePath, modelInput);
  151 |     let modelRaces: unknown[];
  152 |     try {
  153 |       await awaitEntered(modelHold);
  154 |       const sending = await api('GET', modelDeletePath);
  155 |       expect(sending.state).toBe('SENDING');
  156 |       modelRaces = await Promise.all([
  157 |         reject('PUT', modelPath(modelA.id), configuration(sourceA.id, sending.modelVersion), 'MODEL_DELETE_PENDING'),
  158 |         reject('DELETE', modelDeletePath, deletion(sending, 'MODEL'), 'MODEL_DELETE_PENDING'),
  159 |         api('DELETE', modelDeletePath, modelInput).then(value => {
  160 |           expect(value.state).toBe('SENDING');
  161 |           return { replayState: value.state };
  162 |         })
  163 |       ]);
  164 |     } finally {
  165 |       await release();
  166 |     }
  167 |     const deletedModel = await pendingModel;
  168 |     expect(deletedModel.state).toBe('DELETED');
  169 |     expect(deletedModel.acknowledgedAt).toBeTruthy();
  170 |     expect(deletedModel.visibility).toBe('NOT_VISIBLE');
  171 |     expect((await api('DELETE', modelDeletePath, modelInput)).state).toBe('DELETED');
  172 |     expect(await deployment.sql('select count(*) from enterprise_ai_current_native_credential_binding;')).toBe('0');
  173 |     checks.push({ phase: stage, races: modelRaces, commandId: deletedModel.commandId, state: deletedModel.state });
  174 | 
  175 |     stage = 'CREDENTIAL_HOLD';
  176 |     const credentialDeletePath = credentialPath(sourceA.id) + '/deletion';
  177 |     const credentialHold = (activeHold = await deployment.arm('CREDENTIAL', 'HOLD'));
  178 |     const heldUi = await uiStart('credential', sourceA.id);
  179 |     let credentialRaces: unknown[];
  180 |     try {
  181 |       await awaitEntered(credentialHold);
  182 |       const sending = await api('GET', credentialDeletePath);
  183 |       expect(sending.state).toBe('SENDING');
  184 |       credentialRaces = await Promise.all([
  185 |         reject('PUT', credentialPath(sourceA.id), credentialInput(), 'NATIVE_PROVIDER_IO_BUSY'),
  186 |         reject(
  187 |           'PUT',
  188 |           modelPath(candidateA.id),
  189 |           configuration(sourceA.id, candidateA.version),
  190 |           'CREDENTIAL_DELETE_PENDING'
  191 |         ),
  192 |         reject('DELETE', credentialDeletePath, deletion(sending, 'CREDENTIAL'), 'NATIVE_PROVIDER_IO_BUSY')
  193 |       ]);
  194 |     } finally {
  195 |       await release();
  196 |     }
  197 |     const credentialResponse = await heldUi.pending;
  198 |     expect(credentialResponse.status()).toBe(200);
  199 |     const deletedCredential = (await credentialResponse.json()).data;
  200 |     const originalCredentialInput = credentialResponse.request().postDataJSON();
> 201 |     expect(deletedCredential.state).toBe('DELETED');
      |                                     ^ Error: expect(received).toBe(expected) // Object.is equality
  202 |     expect(deletedCredential.acknowledgedAt).toBeTruthy();
  203 |     await expect(heldUi.card.getByText('原删除已确认，历史记录保留', { exact: true })).toBeVisible();
  204 |     await api('PUT', credentialPath(sourceA.id), credentialInput());
  205 |     const historical = await api('DELETE', credentialDeletePath, originalCredentialInput);
  206 |     expect(historical.state).toBe('DELETED');
  207 |     expect(historical.currentTarget).toBe(false);
  208 |     expect(await deployment.nativeSql('select count(*) from "LiteLLM_CredentialsTable";')).toBe('2');
  209 |     checks.push({
  210 |       phase: stage,
  211 |       races: credentialRaces,
  212 |       originalCommandId: deletedCredential.commandId,
  213 |       laterSaveProtected: true
  214 |     });
  215 | 
  216 |     stage = 'MODEL_MASK_ACK';
  217 |     expect((await api('PUT', modelPath(modelB.id), configuration(sourceA.id, modelB.version))).state).toBe('SAVED');
  218 |     const modelLostId = await deployment.arm('MODEL', 'MASK_ACK');
  219 |     const lostModelUi = await uiStart('model', modelB.id);
  220 |     const lostModelResponse = await lostModelUi.pending;
  221 |     expect(lostModelResponse.status()).toBe(200);
  222 |     const unknownModel = (await lostModelResponse.json()).data;
  223 |     noAck(unknownModel, 'NOT_VISIBLE');
  224 |     await expect(lostModelUi.card.getByText('删除结果未知，请查询原结果', { exact: true })).toBeVisible();
  225 |     const lostModelPath = modelPath(modelB.id) + '/deletion';
  226 |     noAck(await api('GET', lostModelPath + '?commandId=' + unknownModel.commandId), 'NOT_VISIBLE');
  227 |     noAck(await api('DELETE', lostModelPath, lostModelResponse.request().postDataJSON()), 'NOT_VISIBLE');
  228 |     const modelUnknownRaces = await Promise.all([
  229 |       reject('DELETE', lostModelPath, deletion(unknownModel, 'MODEL'), 'MODEL_DELETE_PENDING'),
  230 |       reject('PUT', modelPath(modelB.id), configuration(sourceA.id, unknownModel.modelVersion), 'MODEL_DELETE_PENDING'),
  231 |       api('GET', credentialDeletePath).then(current =>
  232 |         reject('DELETE', credentialDeletePath, deletion(current, 'CREDENTIAL'), 'CREDENTIAL_HAS_CURRENT_BINDINGS')
  233 |       )
  234 |     ]);
  235 |     expect(await deployment.nativeSql('select count(*) from "LiteLLM_ProxyModelTable";')).toBe('0');
  236 |     expect(await deployment.sql('select count(*) from enterprise_ai_current_native_credential_binding;')).toBe('1');
  237 |     checks.push({
  238 |       phase: stage,
  239 |       id: modelLostId,
  240 |       races: modelUnknownRaces,
  241 |       state: unknownModel.state,
  242 |       visibility: unknownModel.visibility,
  243 |       acknowledgedAt: null
  244 |     });
  245 | 
  246 |     stage = 'CREDENTIAL_MASK_ACK';
  247 |     const credentialLostId = await deployment.arm('CREDENTIAL', 'MASK_ACK');
  248 |     const lostCredentialUi = await uiStart('credential', sourceB.id);
  249 |     const lostCredentialResponse = await lostCredentialUi.pending;
  250 |     expect(lostCredentialResponse.status()).toBe(200);
  251 |     const unknownCredential = (await lostCredentialResponse.json()).data;
  252 |     noAck(unknownCredential, 'ABSENT');
  253 |     await expect(lostCredentialUi.card.getByText('删除结果未知，请查询原结果', { exact: true })).toBeVisible();
  254 |     const lostCredentialPath = credentialPath(sourceB.id) + '/deletion';
  255 |     noAck(await api('GET', lostCredentialPath + '?commandId=' + unknownCredential.commandId), 'ABSENT');
  256 |     noAck(await api('DELETE', lostCredentialPath, lostCredentialResponse.request().postDataJSON()), 'ABSENT');
  257 |     const credentialUnknownRaces = await Promise.all([
  258 |       reject('DELETE', lostCredentialPath, deletion(unknownCredential, 'CREDENTIAL'), 'CREDENTIAL_DELETE_PENDING'),
  259 |       reject('PUT', credentialPath(sourceB.id), credentialInput(), 'CREDENTIAL_DELETE_PENDING'),
  260 |       reject(
  261 |         'PUT',
  262 |         modelPath(candidateB.id),
  263 |         configuration(sourceB.id, candidateB.version),
  264 |         'CREDENTIAL_DELETE_PENDING'
  265 |       )
  266 |     ]);
  267 |     checks.push({
  268 |       phase: stage,
  269 |       id: credentialLostId,
  270 |       races: credentialUnknownRaces,
  271 |       state: unknownCredential.state,
  272 |       visibility: unknownCredential.visibility,
  273 |       acknowledgedAt: null
  274 |     });
  275 | 
  276 |     stage = 'FINAL_READBACK';
  277 |     const events = await deployment.events();
  278 |     expect(events.filter(e => e.stage === 'ENTERED')).toHaveLength(4);
  279 |     expect(events.filter(e => e.stage === 'COMPLETED').map(e => e.nativeStatus)).toEqual([200, 200, 200, 200]);
  280 |     expect(events.filter(e => e.stage === 'COMPLETED').map(e => e.deliveredStatus)).toEqual([200, 200, 503, 503]);
  281 |     expect(events.filter(e => e.stage === 'RELEASED')).toHaveLength(2);
  282 |     expect(events.some(e => e.stage === 'HOLD_EXPIRED' || e.kind === 'INFERENCE')).toBe(false);
  283 |     expect(
  284 |       await deployment.nativeSql(
  285 |         'select count(*) from "LiteLLM_CredentialsTable"; select count(*) from "LiteLLM_ProxyModelTable"; select count(*) from "LiteLLM_SpendLogs";'
  286 |       )
  287 |     ).toBe('1\n0\n0');
  288 |     expect(
  289 |       await deployment.sql(
  290 |         'select state from enterprise_ai_native_model_deletion order by created_at; select state from enterprise_ai_native_credential_deletion order by created_at; select count(*) from enterprise_ai_native_model_configuration; select count(*) from enterprise_ai_native_model_mapping; select count(*) from enterprise_ai_operation;'
  291 |       )
  292 |     ).toBe('DELETED\nUNKNOWN\nDELETED\nUNKNOWN\n2\n2\n0');
  293 |     const legacy = [
  294 |       'enterprise_ai_execution_instance',
  295 |       'enterprise_ai_task',
  296 |       'enterprise_ai_generation',
  297 |       'enterprise_ai_binding',
  298 |       'enterprise_ai_binding_lease',
  299 |       'enterprise_ai_native_credential'
  300 |     ];
  301 |     expect(await deployment.sql(legacy.map(name => 'select count(*) from ' + name + ';').join('\n'))).toBe(
```
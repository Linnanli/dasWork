# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual credential update and explicit Provider recovery preserve selected model and session boundaries
- Location: tests/e2e/desktop-native-session.spec.ts:79:1

# Error details

```
Error: expect(received).toBeGreaterThanOrEqual(expected)

Expected: >= 400
Received:    200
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
        - menuitem "系统管理" [ref=f4e56] [cursor=pointer]
        - menuitem "系统监控" [ref=f4e62] [cursor=pointer]
        - menuitem "系统工具" [ref=f4e68] [cursor=pointer]
        - menuitem "测试菜单" [ref=f4e74] [cursor=pointer]
        - menuitem [ref=f4e80] [cursor=pointer]:
          - button "AI会话" [ref=f4e82]
        - menuitem [ref=f4e87] [cursor=pointer]:
          - button "PLUS官网" [ref=f4e89]
      - generic [ref=f4e94] [cursor=pointer]
  - generic [ref=f4e97]:
    - banner [ref=f4e98]
    - banner [ref=f4e99]:
      - generic [ref=f4e100]:
        - generic [ref=f4e102]:
          - img "logo" [ref=f4e103]
          - generic [ref=f4e104]: DasWork
        - generic [ref=f4e108]:
          - button "搜索菜单" [ref=f4e110] [cursor=pointer]:
            - img "search" [ref=f4e112]
          - button [ref=f4e117] [cursor=pointer]:
            - img "bell" [ref=f4e119]
          - button "查询操作" [ref=f4e123] [cursor=pointer]
          - button "Gitee" [ref=f4e126] [cursor=pointer]:
            - img "github" [ref=f4e128]
          - button "文档" [ref=f4e132] [cursor=pointer]:
            - img "question-circle" [ref=f4e134]
          - button "全屏" [ref=f4e139] [cursor=pointer]:
            - img "fullscreen" [ref=f4e141]
          - button "语言" [ref=f4e145] [cursor=pointer]:
            - img "global" [ref=f4e147]
          - button "布局大小" [ref=f4e151] [cursor=pointer]:
            - img "column-height" [ref=f4e153]
          - button "布局设置" [ref=f4e157] [cursor=pointer]:
            - img "setting" [ref=f4e159]
          - generic [ref=f4e162] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f4e167]:
      - generic [ref=f4e168]:
        - generic [ref=f4e169]:
          - button "首页" [ref=f4e170] [cursor=pointer]
          - button "appstore 模型与 Provider close" [ref=f4e174] [cursor=pointer]:
            - img "appstore" [ref=f4e176]
            - generic [ref=f4e179]: 模型与 Provider
            - img "close" [ref=f4e180]
        - button [ref=f4e183] [cursor=pointer]:
          - img "down" [ref=f4e185]
        - button "reload 刷新" [ref=f4e188] [cursor=pointer]:
          - img "reload" [ref=f4e190]
          - generic [ref=f4e193]: 刷新
      - main [ref=f4e195]:
        - generic [ref=f4e196]:
          - generic [ref=f4e198]:
            - generic [ref=f4e199]: 模型与 Provider
            - button "重新读取" [ref=f4e201] [cursor=pointer]
          - generic [ref=f4e203]:
            - generic [ref=f4e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-03T17:36:50.941318151Z
            - alert [ref=f4e205]:
              - generic [ref=f4e206]:
                - generic [ref=f4e207]: 当前可管理配置草稿和持久凭据
                - generic [ref=f4e208]: 在线资格尚未接入
            - generic [ref=f4e209]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f4e210]:
          - generic [ref=f4e212]:
            - generic [ref=f4e213]: Provider 详情
            - button "返回列表" [ref=f4e215] [cursor=pointer]
          - generic [ref=f4e217]:
            - table [ref=f4e220]:
              - rowgroup [ref=f4e221]:
                - row [ref=f4e222]:
                  - rowheader "名称" [ref=f4e223]
                  - cell "会话整链本地来源" [ref=f4e224]
                  - rowheader "ID" [ref=f4e225]
                  - cell "2117671960292859904" [ref=f4e226]
                - row [ref=f4e227]:
                  - rowheader "状态" [ref=f4e228]
                  - cell "已启用" [ref=f4e229]
                  - rowheader "当前版本" [ref=f4e230]
                  - cell "2" [ref=f4e231]
                - row [ref=f4e232]:
                  - rowheader "协议" [ref=f4e233]
                  - cell "OpenAI Chat Completions 草稿" [ref=f4e234]
                  - rowheader "当前配置版本" [ref=f4e235]
                  - cell "1" [ref=f4e236]
                - row [ref=f4e237]:
                  - rowheader "服务地址" [ref=f4e238]
                  - cell "https://api.provider.test/v1" [ref=f4e239]
                  - rowheader "凭据状态" [ref=f4e240]
                  - cell "曾收到原生保存回执；当前值及模型可用性待检查" [ref=f4e241]
                - row [ref=f4e242]:
                  - rowheader "凭据更新时间" [ref=f4e243]
                  - cell "2026-11-03T17:36:52.220513Z" [ref=f4e244]
                  - rowheader "已配置字段" [ref=f4e245]
                  - cell "apiKey" [ref=f4e246]
            - generic [ref=f4e247]: 更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
            - generic [ref=f4e248]:
              - button "编辑配置" [ref=f4e250] [cursor=pointer]
              - button "启用 Provider" [disabled] [ref=f4e253]
              - button "停用 Provider" [ref=f4e255] [cursor=pointer]
              - button "删除 Provider（保留历史）" [ref=f4e258] [cursor=pointer]
            - generic [ref=f4e260]:
              - tablist [ref=f4e261]:
                - generic [ref=f4e263]:
                  - tab "配置版本" [ref=f4e265] [cursor=pointer]
                  - tab "LiteLLM 凭据" [selected] [ref=f4e267] [cursor=pointer]
                  - tab "关联模型及固定绑定" [ref=f4e269] [cursor=pointer]
                  - tab "操作记录" [ref=f4e271] [cursor=pointer]
              - tabpanel "LiteLLM 凭据" [ref=f4e274]:
                - generic [ref=f4e275]:
                  - alert [ref=f4e277]:
                    - generic [ref=f4e278]:
                      - generic [ref=f4e279]: 原生凭据直接保存，历史版本记录保留查询
                      - generic [ref=f4e280]: 保存允许覆盖同一凭据。查询仅反映当前服务进程，不能证明本次输入值或模型采用情况。
                  - button "保存凭据" [ref=f4e282] [cursor=pointer]
                  - button "刷新凭据记录" [ref=f4e285] [cursor=pointer]
                  - generic [ref=f4e288]:
                    - generic [ref=f4e289]: 删除供应商凭据
                    - generic [ref=f4e292]:
                      - generic [ref=f4e293]: 当前所有模型绑定（含停用模型）必须解除。仅改映射未确认保存时，旧部署的凭据仍受保护。删除不会注销供应商平台的 API Key。
                      - generic [ref=f4e294]: 当前状态：尚未提交删除
                      - button "核对当前删除状态" [ref=f4e295] [cursor=pointer]
                      - generic [ref=f4e297]:
                        - generic [ref=f4e299]:
                          - generic "删除原因" [ref=f4e301]: "* 删除原因"
                          - textbox "* 删除原因" [ref=f4e305]
                        - generic [ref=f4e311] [cursor=pointer]:
                          - checkbox "我确认删除供应商凭据，保留历史记录" [ref=f4e313]
                          - generic [ref=f4e314]: 我确认删除供应商凭据，保留历史记录
                        - button "确认删除供应商凭据" [disabled] [ref=f4e315]
                      - alert [ref=f4e316]:
                        - generic [ref=f4e317]:
                          - generic [ref=f4e318]: 尚未提交删除
                          - generic [ref=f4e319]:
                            - generic [ref=f4e320]: 原生确认：尚未取得 · 最近查询：尚无观察
                            - generic [ref=f4e321]: 查询仅反映所达服务进程；未取得原发送确认时，查无对象仍不能认定删除成功。
                      - generic [ref=f4e322]:
                        - generic [ref=f4e324]:
                          - generic "原删除命令编号" [ref=f4e326]: "* 原删除命令编号"
                          - textbox "* 原删除命令编号" [ref=f4e330]
                        - generic [ref=f4e331]:
                          - button "查询原删除结果" [ref=f4e333] [cursor=pointer]
                          - generic [ref=f4e335]: 刷新页面后可用原编号查回，查询不会重发删除。
                  - generic [ref=f4e336]:
                    - table [ref=f4e343]:
                      - rowgroup [ref=f4e344]:
                        - row [ref=f4e345]:
                          - columnheader "凭据版本" [ref=f4e346]
                          - columnheader "所属配置版本" [ref=f4e347]
                          - columnheader "字段" [ref=f4e348]
                          - columnheader "状态" [ref=f4e349]
                          - columnheader "写入回执" [ref=f4e350]
                          - columnheader "最近查询" [ref=f4e351]
                          - columnheader "引用核查" [ref=f4e352]
                          - columnheader "原操作" [ref=f4e353]
                          - columnheader "更新时间" [ref=f4e354]
                      - rowgroup [ref=f4e355]:
                        - row [ref=f4e356]:
                          - cell "暂无记录" [ref=f4e357]
                    - generic [ref=f4e359]:
                      - list [ref=f4e361]:
                        - listitem [ref=f4e362]: 共 0 条
                        - listitem "上一页" [ref=f4e363]:
                          - button [disabled] [ref=f4e364]:
                            - img "left" [ref=f4e365]
                        - listitem "1" [ref=f4e368] [cursor=pointer]
                        - listitem "下一页" [ref=f4e370]:
                          - button [disabled] [ref=f4e371]:
                            - img "right" [ref=f4e372]
                        - listitem [ref=f4e375]:
                          - generic [ref=f4e376]:
                            - generic "20 条/页" [ref=f4e377]:
                              - text: 20 条/页
                              - combobox "页码" [ref=f4e378]
                            - img "down" [ref=f4e380]
                      - generic [ref=f4e383]: 截至 2026-11-03T17:36:52.274891Z
```

# Test source

```ts
  119 |       expectedVersion: qualification.modelVersion,
  120 |       configurationCommandId: configuration.saved.commandId
  121 |     });
  122 |     expect(enabled.state).toBe('CONFIRMED');
  123 |     (proof.selectedEnableReceipts ??= []).push({
  124 |       modelId: configuration.model.id,
  125 |       healthState: health.state,
  126 |       state: enabled.state
  127 |     });
  128 |   };
  129 |   const credentialDialog = async () => {
  130 |     await managementPage.goto('/admin/models?tab=providers&providerId=' + providerId);
  131 |     await managementPage.getByRole('tab', { name: 'LiteLLM 凭据', exact: true }).click();
  132 |     await managementPage.getByRole('button', { name: '保存凭据', exact: true }).click();
  133 |     return managementPage.getByRole('dialog', { name: '保存 LiteLLM 凭据', exact: true });
  134 |   };
  135 |   const save = async (apiKey: string, uncertain: boolean) => {
  136 |     const dialog = await credentialDialog();
  137 |     await dialog.getByLabel('新 API Key', { exact: true }).fill(apiKey);
  138 |     await dialog.getByLabel('原因', { exact: true }).fill('L16 显式本地合成凭据覆盖');
  139 |     const [response] = await Promise.all([
  140 |       managementPage.waitForResponse(
  141 |         value =>
  142 |           value.request().method() === 'PUT' &&
  143 |           new URL(value.url()).pathname.endsWith('/providers/' + providerId + '/credentials')
  144 |       ),
  145 |       dialog.getByRole('button', { name: '保存凭据', exact: true }).click()
  146 |     ]);
  147 |     const body = await response.json();
  148 |     expect(response.status()).toBe(uncertain ? 503 : 200);
  149 |     await expect(dialog.getByLabel('新 API Key', { exact: true })).toHaveValue('');
  150 |     if (uncertain) {
  151 |       expect(body.errorCode ?? body.code).toBe('NATIVE_CREDENTIAL_SAVE_UNCONFIRMED');
  152 |       await expect(dialog.getByText('保存结果待确认', { exact: true })).toBeVisible();
  153 |       await expect(dialog.getByText('凭据已保存', { exact: true })).toHaveCount(0);
  154 |       const before = (await writes()).length;
  155 |       await dialog.getByRole('button', { name: '查询当前凭据', exact: true }).click();
  156 |       await expect(dialog.getByText('当前进程发现凭据', { exact: true })).toBeVisible();
  157 |       await expect(dialog.getByText('保存结果待确认', { exact: true })).toBeVisible();
  158 |       await expect(dialog.getByText('凭据已保存', { exact: true })).toHaveCount(0);
  159 |       expect((await writes()).length).toBe(before);
  160 |     } else {
  161 |       expect(body.data.state).toBe('SAVED');
  162 |       await expect(dialog.getByText('凭据已保存', { exact: true })).toBeVisible();
  163 |     }
  164 |     await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  165 |     await expect(dialog).toBeHidden();
  166 |     return { status: response.status(), state: body.data?.state, code: body.errorCode ?? body.code };
  167 |   };
  168 | 
  169 |   expect((await observations()).every(row => row.credentialLabel === 'INITIAL' && row.accepted)).toBe(true);
  170 |   await disable('MODEL', secondary.model.id, (await model(secondary)).version);
  171 |   expect((await model(secondary)).enabled).toBe(false);
  172 |   checkpoint('l16-shared-provider-secondary-model-explicitly-disabled');
  173 |   const initial = await providerFacts();
  174 |   proof.normalUpdate = await save('native-price-updated-fixture', false);
  175 |   const updated = await providerFacts();
  176 |   expect(updated.state).toBe('ENABLED');
  177 |   expect(updated.disableEpoch).toBe(initial.disableEpoch);
  178 |   expect(BigInt(updated.generation)).toBe(BigInt(initial.generation) + 1n);
  179 |   expect((await model(secondary)).enabled).toBe(false);
  180 |   await healthAndEnable(primary);
  181 |   proof.updatedActualRequests = await actualSuccess('UPDATED');
  182 |   checkpoint('l16-overwrite-without-provider-toggle-and-actual-updated-credential');
  183 | 
  184 |   const beforeUnknown = await providerFacts();
  185 |   const writesBefore = (await writes()).length;
  186 |   const callsBefore = await calls();
  187 |   await deployment.maskProviderCredentialAcknowledgement();
  188 |   proof.unknownUpdate = await save('native-price-unconfirmed-fixture', true);
  189 |   const faultWrites = (await writes()).slice(writesBefore);
  190 |   expect(faultWrites).toEqual([{ action: 'CREDENTIAL_PATCH', nativeStatus: 200, deliveredStatus: 503, masked: true }]);
  191 |   expect(await calls()).toBe(callsBefore);
  192 |   const unknown = await providerFacts();
  193 |   expect(unknown.savedAt).toBe(beforeUnknown.savedAt);
  194 |   const unknownQualification = await native('GET', primary.path + '/qualification');
  195 |   expect(unknownQualification.state).toBe('BLOCKED');
  196 |   expect(unknownQualification.blockedReasons).toContain('NATIVE_CURRENT_HEALTH_NOT_PASSED');
  197 |   expect((await model(secondary)).enabled).toBe(false);
  198 |   proof.maskedAcknowledgement = faultWrites;
  199 |   checkpoint('l16-lost-native-ack-remains-uncertain-after-present-read-without-retry');
  200 |   await save('native-price-updated-fixture', false);
  201 |   await healthAndEnable(primary);
  202 |   await actualSuccess('UPDATED');
  203 | 
  204 |   // Already received request still passes the production authentication and Hook after release.
  205 |   await newConversation();
  206 |   const gate = await deployment.armInferenceGate();
  207 |   onGate(gate);
  208 |   await send();
  209 |   await expect.poll(() => deployment.gateArrived(gate), { timeout: 20_000 }).toBe(true);
  210 |   const beforeDisableCalls = await calls();
  211 |   const beforeDisable = await providerFacts();
  212 |   await disable('PROVIDER', providerId, (await provider()).version);
  213 |   const disabled = await providerFacts();
  214 |   expect(disabled.state).toBe('DISABLED');
  215 |   expect(BigInt(disabled.disableEpoch)).toBe(BigInt(beforeDisable.disableEpoch) + 1n);
  216 |   await deployment.releaseInferenceGate(gate);
  217 |   await expect.poll(() => deployment.gateResult(gate), { timeout: 30_000 }).not.toBeNull();
  218 |   proof.disabledRequest = await deployment.gateResult(gate);
> 219 |   expect(proof.disabledRequest.status).toBeGreaterThanOrEqual(400);
      |                                        ^ Error: expect(received).toBeGreaterThanOrEqual(expected)
  220 |   expect(await calls()).toBe(beforeDisableCalls);
  221 |   onGate(undefined);
  222 |   checkpoint('l16-provider-business-disable-rejects-received-request-zero-upstream');
  223 | 
  224 |   // Restore using the existing credential. No credential write is part of this transition.
  225 |   const writesBeforeRestore = (await writes()).length;
  226 |   const currentModel = await model(primary);
  227 |   await native('POST', primary.path + '/health', {
  228 |     ...contract,
  229 |     commandId: randomUUID(),
  230 |     reason: 'L16 恢复前当前基础检查',
  231 |     expectedVersion: currentModel.version,
  232 |     configurationCommandId: primary.saved.commandId
  233 |   });
  234 |   const enableProvider = {
  235 |     ...contract,
  236 |     commandId: randomUUID(),
  237 |     reason: 'L16 明确恢复所选 Provider',
  238 |     expectedVersion: (await provider()).version,
  239 |     modelId: primary.model.id,
  240 |     modelExpectedVersion: (await model(primary)).version,
  241 |     configurationCommandId: primary.saved.commandId
  242 |   };
  243 |   await native('POST', '/providers/' + providerId + '/enable', enableProvider);
  244 |   expect((await provider()).state).toBe('ENABLED');
  245 |   const retainedBlockers = await native('GET', primary.path + '/qualification');
  246 |   proof.providerRestoredBeforeModel = {
  247 |     primary: await model(primary),
  248 |     secondary: await model(secondary),
  249 |     qualification: retainedBlockers
  250 |   };
  251 |   expect((await model(secondary)).enabled).toBe(false);
  252 |   expect((await providerFacts()).disableEpoch).toBe(disabled.disableEpoch);
  253 |   const beforeCatalog = await calls();
  254 |   await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  255 |   await page.locator('[data-slot="model-selector-trigger"]').click();
  256 |   const refresh = page.getByRole('button', { name: '刷新模型目录', exact: true });
  257 |   await expect(refresh).toBeEnabled({ timeout: 30_000 });
  258 |   await refresh.click();
  259 |   await expect(refresh).toBeEnabled({ timeout: 30_000 });
  260 |   await expect(page.getByRole('option', { name: primary.model.displayName, exact: true })).toHaveCount(0);
  261 |   await expect(page.getByRole('option', { name: secondary.model.displayName, exact: true })).toHaveCount(0);
  262 |   expect(await calls()).toBe(beforeCatalog);
  263 |   await page.keyboard.press('Escape');
  264 |   await healthAndEnable(primary);
  265 |   expect((await model(secondary)).enabled).toBe(false);
  266 |   expect((await writes()).length).toBe(writesBeforeRestore);
  267 |   proof.restoredActualRequests = await actualSuccess('UPDATED');
  268 |   // Replaying the successful pre-disable enable must never enable a now-disabled Provider.
  269 |   await disable('PROVIDER', providerId, (await provider()).version);
  270 |   await native('POST', '/providers/' + providerId + '/enable', enableProvider);
  271 |   expect((await provider()).state).toBe('DISABLED');
  272 |   expect((await model(secondary)).enabled).toBe(false);
  273 |   await expect.poll(session).toEqual(originalSession);
  274 |   proof.sameOriginalSessionAndDeadlines = true;
  275 |   proof.otherDisabledModelNeverEnabled = true;
  276 |   proof.restoreWithoutCredentialChange = true;
  277 |   proof.oldEnableReplayDidNotRestoreProvider = true;
  278 |   proof.upstreamObservations = await observations();
  279 |   proof.credentialWrites = await writes();
  280 |   for (const table of [
  281 |     'enterprise_ai_execution_instance',
  282 |     'enterprise_ai_task',
  283 |     'enterprise_ai_generation',
  284 |     'enterprise_ai_binding',
  285 |     'enterprise_ai_binding_lease',
  286 |     'enterprise_ai_native_credential'
  287 |   ])
  288 |     expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  289 |   checkpoint('l16-selected-model-restored-without-key-change-old-enable-replay-no-effect');
  290 |   proof.accepted = true;
  291 | }
  292 | 
```
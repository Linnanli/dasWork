# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual default and current model enable races preserve grants and original session Key
- Location: tests/e2e/desktop-native-session.spec.ts:83:1

# Error details

```
Error: expect(received).toEqual(expected) // deep equality

- Expected  - 1
+ Received  + 1

  Array [
    200,
-   409,
+   422,
  ]
```

# Page snapshot

```yaml
- generic [ref=f2e4]:
  - complementary [ref=f2e6]:
    - generic [ref=f2e7]:
      - menu [ref=f2e9]:
        - menuitem [ref=f2e10] [cursor=pointer]:
          - button "首页" [ref=f2e12]
        - menuitem [ref=f2e17] [cursor=pointer]:
          - button "appstore 当前预算" [ref=f2e19]:
            - generic [ref=f2e20]:
              - img "appstore" [ref=f2e22]
              - generic [ref=f2e25]: 当前预算
        - menuitem [ref=f2e26] [cursor=pointer]:
          - button "历史日志" [ref=f2e28]
        - menuitem [ref=f2e33] [cursor=pointer]:
          - button "appstore 模型与 Provider" [ref=f2e35]:
            - generic [ref=f2e36]:
              - img "appstore" [ref=f2e38]
              - generic [ref=f2e41]: 模型与 Provider
        - menuitem [ref=f2e42] [cursor=pointer]:
          - button "原生主体初始化" [ref=f2e44]
        - menuitem [ref=f2e49] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f2e51]
        - menuitem "系统管理" [ref=f2e56] [cursor=pointer]
        - menuitem "系统监控" [ref=f2e62] [cursor=pointer]
        - menuitem "系统工具" [ref=f2e68] [cursor=pointer]
        - menuitem "测试菜单" [ref=f2e74] [cursor=pointer]
        - menuitem [ref=f2e80] [cursor=pointer]:
          - button "AI会话" [ref=f2e82]
        - menuitem [ref=f2e87] [cursor=pointer]:
          - button "PLUS官网" [ref=f2e89]
      - generic [ref=f2e94] [cursor=pointer]
  - generic [ref=f2e97]:
    - banner [ref=f2e98]
    - banner [ref=f2e99]:
      - generic [ref=f2e100]:
        - generic [ref=f2e102]:
          - img "logo" [ref=f2e103]
          - generic [ref=f2e104]: DasWork
        - generic [ref=f2e108]:
          - button "搜索菜单" [ref=f2e110] [cursor=pointer]:
            - img "search" [ref=f2e112]
          - button [ref=f2e117] [cursor=pointer]:
            - img "bell" [ref=f2e119]
          - button "查询操作" [ref=f2e123] [cursor=pointer]
          - button "Gitee" [ref=f2e126] [cursor=pointer]:
            - img "github" [ref=f2e128]
          - button "文档" [ref=f2e132] [cursor=pointer]:
            - img "question-circle" [ref=f2e134]
          - button "全屏" [ref=f2e139] [cursor=pointer]:
            - img "fullscreen" [ref=f2e141]
          - button "语言" [ref=f2e145] [cursor=pointer]:
            - img "global" [ref=f2e147]
          - button "布局大小" [ref=f2e151] [cursor=pointer]:
            - img "column-height" [ref=f2e153]
          - button "布局设置" [ref=f2e157] [cursor=pointer]:
            - img "setting" [ref=f2e159]
          - generic [ref=f2e162] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f2e167]:
      - generic [ref=f2e168]:
        - generic [ref=f2e169]:
          - button "首页" [ref=f2e170] [cursor=pointer]
          - button "appstore 模型与 Provider close" [ref=f2e174] [cursor=pointer]:
            - img "appstore" [ref=f2e176]
            - generic [ref=f2e179]: 模型与 Provider
            - img "close" [ref=f2e180]
        - button [ref=f2e183] [cursor=pointer]:
          - img "down" [ref=f2e185]
        - button "reload 刷新" [ref=f2e188] [cursor=pointer]:
          - img "reload" [ref=f2e190]
          - generic [ref=f2e193]: 刷新
      - main [ref=f2e195]:
        - generic [ref=f2e196]:
          - generic [ref=f2e198]:
            - generic [ref=f2e199]: 模型与 Provider
            - button "重新读取" [ref=f2e201] [cursor=pointer]
          - generic [ref=f2e203]:
            - generic [ref=f2e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-03T18:42:22.585234669Z
            - alert [ref=f2e205]:
              - generic [ref=f2e206]:
                - generic [ref=f2e207]: 当前可管理配置草稿和持久凭据
                - generic [ref=f2e208]: 在线资格尚未接入
            - generic [ref=f2e209]: 企业默认：2117688533480243200 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f2e211]:
          - generic [ref=f2e212]:
            - tablist [ref=f2e213]:
              - generic [ref=f2e215]:
                - tab "模型目录" [selected] [ref=f2e217] [cursor=pointer]
                - tab "Provider" [ref=f2e219] [cursor=pointer]
                - tab "授权" [ref=f2e221] [cursor=pointer]
                - tab "实例盘点" [ref=f2e223] [cursor=pointer]
            - generic:
              - generic:
                - tabpanel "模型目录"
          - generic [ref=f2e224]:
            - generic [ref=f2e226]:
              - generic "名称 / ID" [ref=f2e228]: "名称 / ID :"
              - textbox "名称 / ID :" [ref=f2e232]:
                - /placeholder: 输入后按 Enter 或查询
            - button "查 询" [ref=f2e238] [cursor=pointer]
            - button "重置筛选" [ref=f2e240] [cursor=pointer]
          - generic [ref=f2e242]:
            - generic [ref=f2e244]:
              - generic [ref=f2e245]:
                - generic: 全部 Provider
                - combobox "模型 Provider 筛选" [ref=f2e246]
              - img "down" [ref=f2e248]
            - generic [ref=f2e252] [cursor=pointer]:
              - generic [ref=f2e253]:
                - generic: 全部启停
                - combobox "模型启停筛选" [ref=f2e254]
              - img "down" [ref=f2e256]
            - generic [ref=f2e260] [cursor=pointer]:
              - generic [ref=f2e261]:
                - generic: 全部检查状态
                - combobox "候选检查状态筛选" [ref=f2e262]
              - img "down" [ref=f2e264]
            - button "新增模型" [ref=f2e268] [cursor=pointer]
            - button "设置企业默认" [ref=f2e271] [cursor=pointer]
          - table [ref=f2e279]:
            - rowgroup [ref=f2e280]:
              - row [ref=f2e281]:
                - columnheader "模型名称" [ref=f2e282]
                - columnheader "ID / 别名" [ref=f2e283]
                - columnheader "Provider ID" [ref=f2e284]
                - columnheader "活动绑定" [ref=f2e285]
                - columnheader "候选版本 / 检查" [ref=f2e286]
                - columnheader "企业默认" [ref=f2e287]
                - columnheader "启停" [ref=f2e288]
            - rowgroup [ref=f2e289]:
              - row [ref=f2e290]:
                - cell [ref=f2e291]:
                  - button "本地会话保留模型" [ref=f2e292] [cursor=pointer]
                - cell "2117688533480243200 / session-8edfae7a" [ref=f2e294]
                - cell "2117688526316371968" [ref=f2e295]
                - cell "当前配置 · 映射 1" [ref=f2e296]
                - cell "无" [ref=f2e297]
                - cell "是" [ref=f2e298]
                - cell "已启用" [ref=f2e299]
              - row [ref=f2e300]:
                - cell [ref=f2e301]:
                  - button "本地会话整链模型" [ref=f2e302] [cursor=pointer]
                - cell "2117688528405135360 / session-fa94dc0b" [ref=f2e304]
                - cell "2117688526316371968" [ref=f2e305]
                - cell "当前配置 · 映射 1" [ref=f2e306]
                - cell "无" [ref=f2e307]
                - cell "否" [ref=f2e308]
                - cell "已启用" [ref=f2e309]
          - generic [ref=f2e310]:
            - list [ref=f2e312]:
              - listitem [ref=f2e313]: 共 2 条
              - listitem "上一页" [ref=f2e314]:
                - button [disabled] [ref=f2e315]:
                  - img "left" [ref=f2e316]
              - listitem "1" [ref=f2e319] [cursor=pointer]
              - listitem "下一页" [ref=f2e321]:
                - button [disabled] [ref=f2e322]:
                  - img "right" [ref=f2e323]
              - listitem [ref=f2e326]:
                - generic [ref=f2e327]:
                  - generic "20 条/页" [ref=f2e328]:
                    - text: 20 条/页
                    - combobox "页码" [ref=f2e329]
                  - img "down" [ref=f2e331]
            - generic [ref=f2e334]: 截至 2026-11-03T18:42:22.572549195Z
```

# Test source

```ts
  156 |   }));
  157 |   expect(defaultResults.map(value => value.status).sort()).toEqual([200, 409]);
  158 |   expect(defaultResults.find(value => value.status === 409)!.code).toBe('VERSION_CONFLICT');
  159 |   const winnerIndex = defaultResults.findIndex(value => value.status === 200);
  160 |   const winningCommand = defaultCommands[winnerIndex];
  161 |   const winningReceipt = defaultResults[winnerIndex].data;
  162 |   const firstDefault = await defaults();
  163 |   expect(firstDefault.modelId).toBe(winningCommand.modelId);
  164 |   expect(BigInt(firstDefault.version)).toBe(BigInt(initialDefault.version) + 1n);
  165 |   await synchronize(
  166 |     'concurrent-default-winner',
  167 |     candidates.map(value => value.model.id),
  168 |     firstDefault.modelId
  169 |   );
  170 |   checkpoint('actual-concurrent-default-one-winner-and-original-key-catalog');
  171 | 
  172 |   const target = candidates[1 - winnerIndex];
  173 |   const retained = candidates[winnerIndex];
  174 |   await managementPage.goto('/admin/models');
  175 |   await managementPage.getByRole('button', { name: '设置企业默认', exact: true }).click();
  176 |   const dialog = managementPage.getByRole('dialog', { name: '设置企业默认模型', exact: true });
  177 |   await dialog.getByRole('combobox', { name: '企业默认模型', exact: true }).click();
  178 |   await managementPage
  179 |     .getByText(`${target.model.displayName} · ${target.model.alias} · ${target.model.id}`, { exact: true })
  180 |     .click();
  181 |   await dialog.getByLabel('原因', { exact: true }).fill('L15 真实页面显式切换默认');
  182 |   await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  183 |   const [uiResponse] = await Promise.all([
  184 |     managementPage.waitForResponse(
  185 |       value => value.request().method() === 'PUT' && new URL(value.url()).pathname.endsWith('/default-model')
  186 |     ),
  187 |     dialog.getByRole('button', { name: '确认设置默认', exact: true }).click()
  188 |   ]);
  189 |   expect(uiResponse.status()).toBe(200);
  190 |   await expect(dialog).toBeHidden();
  191 |   const uiDefault = await defaults();
  192 |   expect(uiDefault.modelId).toBe(target.model.id);
  193 |   expect(BigInt(uiDefault.version)).toBe(BigInt(firstDefault.version) + 1n);
  194 |   proof.defaultUi = { status: uiResponse.status(), modelId: uiDefault.modelId, version: uiDefault.version };
  195 |   const replay = await request('PUT', '/default-model', winningCommand);
  196 |   expect(replay.status).toBe(200);
  197 |   expect(replay.data).toEqual(winningReceipt);
  198 |   expect((await defaults()).modelId).toBe(target.model.id);
  199 |   expect((await defaults()).version).toBe(uiDefault.version);
  200 |   await synchronize(
  201 |     'actual-default-form-and-old-command-replay',
  202 |     candidates.map(value => value.model.id),
  203 |     target.model.id
  204 |   );
  205 |   checkpoint('actual-default-form-and-replay-preserve-newer-default');
  206 | 
  207 |   const beforeDisable = await model(target);
  208 |   const disablePreview = await admin.post('/enterprise/ai/impacts:preview', {
  209 |     action: 'MODEL_DISABLE',
  210 |     targetId: target.model.id,
  211 |     expectedVersion: beforeDisable.version,
  212 |     proposed: {}
  213 |   });
  214 |   await admin.post('/enterprise/ai/models/' + target.model.id + '/disable', {
  215 |     commandId: randomUUID(),
  216 |     reason: 'L15 停用当前默认并清除默认',
  217 |     expectedVersion: beforeDisable.version,
  218 |     previewId: disablePreview.previewId
  219 |   });
  220 |   expect((await model(target)).enabled).toBe(false);
  221 |   const cleared = await defaults();
  222 |   expect(cleared.modelId).toBeNull();
  223 |   expect(BigInt(cleared.version)).toBe(BigInt(uiDefault.version) + 1n);
  224 |   expect((await request('PUT', '/default-model', winningCommand)).data).toEqual(winningReceipt);
  225 |   expect((await defaults()).modelId).toBeNull();
  226 |   expect((await defaults()).version).toBe(cleared.version);
  227 |   await synchronize('default-model-disabled', [retained.model.id], null);
  228 |   proof.disabledDefault = { modelId: target.model.id, version: cleared.version, oldDefaultReplayChangedCurrent: false };
  229 |   checkpoint('actual-default-disable-clears-default-and-syncs-original-key');
  230 | 
  231 |   const disabled = await model(target);
  232 |   const health = await native('POST', target.path + '/health', {
  233 |     ...contract,
  234 |     commandId: randomUUID(),
  235 |     reason: 'L15 显式重新启用前实际检查',
  236 |     expectedVersion: disabled.version,
  237 |     configurationCommandId: target.saved.commandId
  238 |   });
  239 |   expect(health.state).toBe('PASSED');
  240 |   const qualification = await native('GET', target.path + '/qualification');
  241 |   expect(qualification.state, qualification.blockedReasons.join(',')).toBe('CONFIGURATION_READY');
  242 |   const enableCommands = [0, 1].map(() => ({
  243 |     ...contract,
  244 |     commandId: randomUUID(),
  245 |     reason: 'L15 同版本并发显式启用',
  246 |     expectedVersion: qualification.modelVersion,
  247 |     configurationCommandId: target.saved.commandId
  248 |   }));
  249 |   const enableResults = await Promise.all(enableCommands.map(value => request('POST', target.path + '/enable', value)));
  250 |   proof.enableRace = enableResults.map((value, index) => ({
  251 |     commandId: enableCommands[index].commandId,
  252 |     status: value.status,
  253 |     code: value.code,
  254 |     state: value.data?.state
  255 |   }));
> 256 |   expect(enableResults.map(value => value.status).sort()).toEqual([200, 409]);
      |                                                           ^ Error: expect(received).toEqual(expected) // deep equality
  257 |   expect(['VERSION_CONFLICT', 'MODEL_QUALIFICATION_SOURCE_CHANGED']).toContain(
  258 |     enableResults.find(value => value.status === 409)!.code
  259 |   );
  260 |   expect(enableResults.find(value => value.status === 200)!.data.state).toBe('CONFIRMED');
  261 |   const enabled = await model(target);
  262 |   expect(enabled.enabled).toBe(true);
  263 |   expect(BigInt(enabled.version)).toBe(BigInt(disabled.version) + 1n);
  264 |   const activationIds = enableCommands.map(value => value.commandId);
  265 |   expect(
  266 |     await deployment.sql(`select count(*) from enterprise_ai_native_current_activation
  267 |     where command_id in ('${activationIds[0]}','${activationIds[1]}')`)
  268 |   ).toBe('1');
  269 |   expect((await defaults()).modelId).toBeNull();
  270 |   expect((await defaults()).version).toBe(cleared.version);
  271 |   await synchronize(
  272 |     'explicit-concurrent-enable-no-default-restoration',
  273 |     candidates.map(value => value.model.id),
  274 |     null
  275 |   );
  276 |   checkpoint('actual-concurrent-current-enable-one-receipt-without-default-restoration');
  277 | 
  278 |   const actualChat = async (configuration: Configuration) => {
  279 |     await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  280 |     await page.locator('[data-slot="model-selector-trigger"]').click();
  281 |     const refresh = page.getByRole('button', { name: '刷新模型目录', exact: true });
  282 |     await expect(refresh).toBeEnabled();
  283 |     await refresh.click();
  284 |     await page.getByRole('option', { name: configuration.model.displayName, exact: true }).click();
  285 |     const logs = () => deployment.compose(['logs', '--no-color', 'native-management']);
  286 |     const count = async () => ((await logs()).match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  287 |     const before = await count();
  288 |     await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  289 |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  290 |     await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 60_000 });
  291 |     expect(await count()).toBe(before + 1);
  292 |     expect(await session()).toEqual(original);
  293 |     (proof.actualChatModelIds ??= []).push(configuration.model.id);
  294 |   };
  295 |   await actualChat(target);
  296 |   checkpoint('actual-restored-model-chat-retains-original-key-and-deadlines');
  297 | 
  298 |   const freshDefaultCommand = await defaultCommand(target.model.id, cleared.version);
  299 |   expect((await request('PUT', '/default-model', freshDefaultCommand)).status).toBe(200);
  300 |   const grant = await admin.get('/enterprise/ai/grants/ENTERPRISE/1');
  301 |   const grantInput = {
  302 |     expectedVersion: grant.version,
  303 |     allowMode: 'EXPLICIT',
  304 |     allowModelIds: [retained.model.id],
  305 |     denyModelIds: []
  306 |   };
  307 |   const grantPreview = await admin.post('/enterprise/ai/grants:preview', {
  308 |     subjectType: 'ENTERPRISE',
  309 |     subjectId: '1',
  310 |     ...grantInput
  311 |   });
  312 |   await native('PUT', '/grants/ENTERPRISE/1', {
  313 |     ...grantInput,
  314 |     commandId: randomUUID(),
  315 |     reason: 'L15 默认不授予模型权限',
  316 |     previewId: grantPreview.previewId
  317 |   });
  318 |   expect((await defaults()).modelId).toBe(target.model.id);
  319 |   await synchronize('default-does-not-grant-employee-access', [retained.model.id], null);
  320 |   await actualChat(retained);
  321 |   proof.defaultDoesNotGrantAccess = {
  322 |     businessDefaultModelId: target.model.id,
  323 |     desktopDefaultModelId: null,
  324 |     desktopAllowedModelIds: [retained.model.id]
  325 |   };
  326 |   checkpoint('actual-default-filtered-by-grant-and-retained-model-chat');
  327 | 
  328 |   for (const table of [
  329 |     'enterprise_ai_execution_instance',
  330 |     'enterprise_ai_task',
  331 |     'enterprise_ai_generation',
  332 |     'enterprise_ai_binding',
  333 |     'enterprise_ai_binding_lease',
  334 |     'enterprise_ai_native_credential'
  335 |   ])
  336 |     expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  337 |   expect(await deployment.sql('select count(*) from enterprise_ai_desktop_session')).toBe('1');
  338 |   expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('1');
  339 |   expect(await session()).toEqual(original);
  340 |   proof.originalSessionAndNativeKeyRetained = true;
  341 |   proof.zeroLegacyWrites = true;
  342 |   proof.accepted = true;
  343 |   checkpoint('actual-model-controls-selected-group-complete');
  344 | }
  345 | 
```
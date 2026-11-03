# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop original Key model and department updates keep identity and expiry
- Location: tests/e2e/desktop-native-session.spec.ts:18:1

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
    63 × locator resolved to 0 elements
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
            - generic [ref=f1e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-01T03:54:53.920826733Z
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
                  - cell "2116740303645683712" [ref=f1e219]
                - row [ref=f1e220]:
                  - rowheader "状态" [ref=f1e221]
                  - cell "已启用" [ref=f1e222]
                  - rowheader "当前版本" [ref=f1e223]
                  - cell "2" [ref=f1e224]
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
                  - cell "2026-11-01T03:53:10.513019Z" [ref=f1e237]
                  - rowheader "已配置字段" [ref=f1e238]
                  - cell "apiKey" [ref=f1e239]
            - generic [ref=f1e240]: 更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
            - generic [ref=f1e241]:
              - button "编辑配置" [ref=f1e243] [cursor=pointer]
              - button "启用 Provider" [disabled] [ref=f1e246]
              - button "停用 Provider" [ref=f1e248] [cursor=pointer]
              - button "删除 Provider（保留历史）" [ref=f1e251] [cursor=pointer]
            - generic [ref=f1e253]:
              - tablist [ref=f1e254]:
                - generic [ref=f1e256]:
                  - tab "配置版本" [selected] [ref=f1e258] [cursor=pointer]
                  - tab "LiteLLM 凭据" [ref=f1e260] [cursor=pointer]
                  - tab "关联模型及固定绑定" [ref=f1e262] [cursor=pointer]
                  - tab "操作记录" [ref=f1e264] [cursor=pointer]
              - tabpanel "配置版本" [ref=f1e267]:
                - table [ref=f1e274]:
                  - rowgroup [ref=f1e275]:
                    - row [ref=f1e276]:
                      - columnheader "配置版本" [ref=f1e277]
                      - columnheader "协议" [ref=f1e278]
                      - columnheader "服务地址" [ref=f1e279]
                      - columnheader "创建时间" [ref=f1e280]
                  - rowgroup [ref=f1e281]:
                    - row [ref=f1e282]:
                      - cell "1" [ref=f1e283]
                      - cell "OPENAI_CHAT_COMPLETIONS_V1" [ref=f1e284]
                      - cell "https://api.provider.test/v1" [ref=f1e285]
                      - cell "2026-11-01T03:53:10.173265Z" [ref=f1e286]
                - generic [ref=f1e287]:
                  - list [ref=f1e289]:
                    - listitem [ref=f1e290]: 共 1 条
                    - listitem "上一页" [ref=f1e291]:
                      - button [disabled] [ref=f1e292]:
                        - img "left" [ref=f1e293]
                    - listitem "1" [ref=f1e296] [cursor=pointer]
                    - listitem "下一页" [ref=f1e298]:
                      - button [disabled] [ref=f1e299]:
                        - img "right" [ref=f1e300]
                    - listitem [ref=f1e303]:
                      - generic [ref=f1e304]:
                        - generic "20 条/页" [ref=f1e305]:
                          - text: 20 条/页
                          - combobox "页码" [ref=f1e306]
                        - img "down" [ref=f1e308]
                  - generic [ref=f1e311]: 截至 2026-11-01T03:54:53.991904010Z
```

# Test source

```ts
  335 |       );
  336 |       expect(issued).toEqual({ count: 1, duration: faults ? 90 : 86400 });
  337 |       proof.sessionKey = issued;
  338 |       const nativeLifetime = Number(
  339 |         await deployment.nativeSql('select max(extract(epoch from (expires-now()))) from "LiteLLM_VerificationToken"')
  340 |       );
  341 |       expect(nativeLifetime).toBeGreaterThan(faults ? 80 : 86100);
  342 |       expect(nativeLifetime).toBeLessThanOrEqual(faults ? 90 : 86400);
  343 |       proof.nativeKeyRemainingSeconds = nativeLifetime;
  344 |       checkpoint('actual-desktop-login-native-key-ready');
  345 |       const beforeKeys = await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"');
  346 |       await page.evaluate(
  347 |         async sourceRoot => {
  348 |           await (window as any).desktopApp.projects.createLocalProject({
  349 |             name: '原生会话验收',
  350 |             sourceRoots: [sourceRoot]
  351 |           });
  352 |         },
  353 |         join(root, 'workspace')
  354 |       );
  355 |       await page.locator('[data-slot="model-selector-trigger"]').click();
  356 |       await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  357 |       await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  358 |       await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  359 |       await page.getByRole('button', { name: '发送消息', exact: true }).click();
  360 |       await expect(page.getByText('session-chain-ok', { exact: true }).last()).toBeVisible({ timeout: 90_000 });
  361 |       expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe(beforeKeys);
  362 |       const logs = await deployment.compose(['logs', '--no-color', 'native-management']);
  363 |       proof.syntheticCalls = (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  364 |       expect(proof.syntheticCalls).toBeGreaterThanOrEqual(2); // explicit health and actual chat
  365 |       for (const table of [
  366 |         'enterprise_ai_execution_instance',
  367 |         'enterprise_ai_task',
  368 |         'enterprise_ai_generation',
  369 |         'enterprise_ai_binding',
  370 |         'enterprise_ai_binding_lease',
  371 |         'enterprise_ai_native_credential'
  372 |       ])
  373 |         expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  374 |       proof.positiveInferenceAccepted = true;
  375 |       checkpoint('actual-renderer-native-response-and-zero-legacy-writes');
  376 |       if (access) {
  377 |         const before = JSON.parse(
  378 |           await deployment.nativeSql(
  379 |             'select row_to_json(x) from (select token,key_alias,expires,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken") x'
  380 |           )
  381 |         );
  382 |         expect(before.token).toMatch(/^[a-f0-9]{64}$/);
  383 |         expect(before.models).toHaveLength(2);
  384 |         const primaryRoute = 'dw-model-' + model.id;
  385 |         const secondaryRoute = 'dw-model-' + secondary!.model.id;
  386 |         expect(before.models).toEqual([primaryRoute, secondaryRoute].sort());
  387 |         const snapshot = async () =>
  388 |           JSON.parse(
  389 |             await deployment.nativeSql(
  390 |               'select row_to_json(x) from (select token,key_alias,expires,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken" where token=\'' +
  391 |                 before.token +
  392 |                 "') x"
  393 |             )
  394 |           );
  395 |         const unchanged = async () => {
  396 |           const current = await snapshot();
  397 |           for (const field of ['token', 'key_alias', 'expires', 'user_id', 'organization_id'])
  398 |             expect(current[field], field).toEqual(before[field]);
  399 |           expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe('1');
  400 |           expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('1');
  401 |           expect(
  402 |             await deployment.sql(
  403 |               'select revoked_at is null and expires_at>clock_timestamp() from enterprise_ai_desktop_session'
  404 |             )
  405 |           ).toBe('t');
  406 |           expect((await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state.status).toBe(
  407 |             'authenticated'
  408 |           );
  409 |           return current;
  410 |         };
  411 |         const calls = async () =>
  412 |           (
  413 |             (await deployment.compose(['logs', '--no-color', 'native-management'])).match(
  414 |               /DASWORK_SESSION_SYNTHETIC_CALL /g
  415 |             ) ?? []
  416 |           ).length;
  417 |         const conversation = async (name: string) => {
  418 |           await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 30_000 });
  419 |           await page
  420 |             .locator('[data-slot="codex-sidebar"]')
  421 |             .getByRole('button', { name: '新对话', exact: true })
  422 |             .click();
  423 |           await page.locator('[data-slot="model-selector-trigger"]').click();
  424 |           await page.getByRole('option', { name, exact: true }).click();
  425 |         };
  426 |         const send = async () => {
  427 |           await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  428 |           await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  429 |           await page.getByRole('button', { name: '发送消息', exact: true }).click();
  430 |         };
  431 |         const success = async (name: string) => {
  432 |           await conversation(name);
  433 |           const previous = await calls();
  434 |           await send();
> 435 |           await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
      |                                                                             ^ Error: expect(locator).toHaveCount(expected) failed
  436 |           expect(await calls()).toBeGreaterThan(previous);
  437 |           await unchanged();
  438 |         };
  439 |         const changeGrants = async (ids: string[]) => {
  440 |           const current = await admin.get('/enterprise/ai/grants/ENTERPRISE/1');
  441 |           const selection = {
  442 |             expectedVersion: current.version,
  443 |             allowMode: 'EXPLICIT',
  444 |             allowModelIds: ids,
  445 |             denyModelIds: []
  446 |           };
  447 |           const preview = await admin.post('/enterprise/ai/grants:preview', {
  448 |             subjectType: 'ENTERPRISE',
  449 |             subjectId: '1',
  450 |             ...selection
  451 |           });
  452 |           await native('PUT', '/grants/ENTERPRISE/1', {
  453 |             ...selection,
  454 |             commandId: randomUUID(),
  455 |             reason: '实际原 Key 授权更新验证',
  456 |             previewId: preview.previewId
  457 |           });
  458 |         };
  459 |         const rejectedAfterChange = async (name: string, ids: string[], targetRoutes: string[]) => {
  460 |           await conversation(name);
  461 |           const previous = await calls();
  462 |           activeGate = await deployment.armInferenceGate();
  463 |           await send();
  464 |           await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
  465 |           await changeGrants(ids);
  466 |           await expect.poll(async () => (await snapshot()).models, { timeout: 30_000 }).toEqual(targetRoutes);
  467 |           const current = await unchanged();
  468 |           expect(current.blocked).toBe(targetRoutes.length === 0);
  469 |           await deployment.releaseInferenceGate(activeGate);
  470 |           await expect.poll(() => deployment.gateResult(activeGate!), { timeout: 20_000 }).not.toBeNull();
  471 |           const result = (await deployment.gateResult(activeGate))!;
  472 |           (proof.accessGateResults ??= []).push(result);
  473 |           expect(result.status).toBeGreaterThanOrEqual(400);
  474 |           if (targetRoutes.length) expect(result.nativeModelAuthorizationRejected).toBe(true);
  475 |           else expect(result.nativeAuthenticationRejected).toBe(true);
  476 |           expect(result.sessionCheckRejected).toBe(false);
  477 |           expect(await calls()).toBe(previous);
  478 |           activeGate = undefined;
  479 |           await unchanged();
  480 |           return result;
  481 |         };
  482 |         await success('本地会话保留模型');
  483 |         proof.sameKeyTwoModels = true;
  484 |         checkpoint('original-key-two-models-through-actual-app-server');
  485 |         proof.revokedModel = await rejectedAfterChange('本地会话整链模型', [secondary!.model.id], [secondaryRoute]);
  486 |         await success('本地会话保留模型');
  487 |         proof.retainedModelAfterRevocation = true;
  488 |         checkpoint('same-key-model-revocation-zero-upstream-and-retained-model-success');
  489 | 
  490 |         const person = await admin.get('/enterprise/people/' + employee.id);
  491 |         await admin.api('PUT', '/enterprise/people/' + employee.id, {
  492 |           commandId: randomUUID(),
  493 |           reason: '实际原 Key 部门更新验证',
  494 |           expectedVersion: person.version,
  495 |           name: person.name,
  496 |           departmentId: destination!.id
  497 |         });
  498 |         const expected = JSON.parse(
  499 |           await deployment.sql(
  500 |             "select row_to_json(x) from (select native_id,team_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" +
  501 |               destination!.id +
  502 |               ') x'
  503 |           )
  504 |         );
  505 |         await expect.poll(async () => (await snapshot()).team_id, { timeout: 30_000 }).toBe(expected.team_id);
  506 |         const moved = await unchanged();
  507 |         expect(moved.metadata.tags).toContain(expected.native_id);
  508 |         expect(moved.metadata.tags).not.toEqual(before.metadata.tags);
  509 |         expect(moved.models).toEqual([secondaryRoute]);
  510 |         await success('本地会话保留模型');
  511 |         proof.departmentUpdate = {
  512 |           sameKey: true,
  513 |           originalExpiry: true,
  514 |           teamChanged: moved.team_id !== before.team_id,
  515 |           tagsChanged: true,
  516 |           actualChatAccepted: true
  517 |         };
  518 |         expect(proof.departmentUpdate.teamChanged).toBe(true);
  519 |         checkpoint('original-key-team-tags-updated-actual-session-hook-and-chat-pass');
  520 | 
  521 |         proof.zeroAuthorization = await rejectedAfterChange('本地会话保留模型', [], []);
  522 |         await changeGrants([secondary!.model.id]);
  523 |         await expect.poll(async () => (await snapshot()).models, { timeout: 30_000 }).toEqual([secondaryRoute]);
  524 |         await success('本地会话保留模型');
  525 |         const final = await unchanged();
  526 |         proof.authorizationRestoredSameKey = final.blocked === false;
  527 |         expect(proof.authorizationRestoredSameKey).toBe(true);
  528 |         proof.originalIdentityAndExpiryPreserved = true;
  529 |         for (const table of [
  530 |           'enterprise_ai_execution_instance',
  531 |           'enterprise_ai_task',
  532 |           'enterprise_ai_generation',
  533 |           'enterprise_ai_binding',
  534 |           'enterprise_ai_binding_lease',
  535 |           'enterprise_ai_native_credential'
```
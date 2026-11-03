# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop original Key model and department updates keep identity and expiry
- Location: tests/e2e/desktop-native-session.spec.ts:18:1

# Error details

```
SyntaxError: Unexpected end of JSON input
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
            - generic [ref=f1e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-01T04:11:45.247225079Z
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
                  - cell "2116744519147950080" [ref=f1e219]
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
                  - cell "2026-11-01T04:09:55.577258Z" [ref=f1e237]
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
                      - cell "2026-11-01T04:09:55.225862Z" [ref=f1e286]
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
                  - generic [ref=f1e311]: 截至 2026-11-01T04:11:45.364755964Z
```

# Test source

```ts
  288 |         '#!/bin/sh\nif [ "$1" = "--version" ]; then exec ' +
  289 |           quote(nativeBinary) +
  290 |           ' --version; fi\nprintf \'%s\\n\' "$$" >> ' +
  291 |           quote(join(root, 'native-pids')) +
  292 |           '\nSSL_CERT_FILE=' +
  293 |           quote(ca) +
  294 |           ' exec ' +
  295 |           quote(nativeBinary) +
  296 |           ' app-server "$@"\n',
  297 |         { mode: 0o700 }
  298 |       );
  299 |       await chmod(launcher, 0o700);
  300 |       await Promise.all(['profile', 'codex', 'documents', 'workspace'].map(name => mkdir(join(root, name))));
  301 |       const env = Object.fromEntries(
  302 |         Object.entries({
  303 |           ...process.env,
  304 |           CODEX_APP_SERVER_BIN: launcher,
  305 |           PATH: join(desktop, 'node_modules/.bin') + delimiter + process.env.PATH,
  306 |           CODEX_HOME: join(root, 'codex'),
  307 |           CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
  308 |           DASWORK_ENTERPRISE_API_BASE_URL: deployment.backendURL,
  309 |           DASWORK_E2E_USER_DATA_DIR: join(root, 'profile'),
  310 |           DASWORK_E2E_DOCUMENTS_DIR: join(root, 'documents'),
  311 |           SSL_CERT_FILE: join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'ca.crt')
  312 |         }).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  313 |       );
  314 |       app = await _electron.launch({ executablePath, args: ['.'], cwd: desktop, env });
  315 |       const page = await app.firstWindow();
  316 |       await page.getByLabel('账号', { exact: true }).fill('native.employee');
  317 |       await page.getByLabel('密码', { exact: true }).fill(password);
  318 |       await page.getByRole('button', { name: '登录', exact: true }).click();
  319 |       await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  320 |       await expect
  321 |         .poll(
  322 |           async () => {
  323 |             const state = (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state
  324 |               .modelCredential;
  325 |             proof.credential = { state: state?.state, reasonCode: state?.reasonCode };
  326 |             return state?.state;
  327 |           },
  328 |           { timeout: 30_000 }
  329 |         )
  330 |         .toBe('READY');
  331 |       const issued = JSON.parse(
  332 |         await deployment.sql(
  333 |           "select row_to_json(x) from (select count(*) as count,min((specification->>'durationSeconds')::bigint) as duration from enterprise_ai_session_key) x"
  334 |         )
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
> 388 |           JSON.parse(
      |                ^ SyntaxError: Unexpected end of JSON input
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
  417 |         const conversation = async (name: string, reselect = false) => {
  418 |           await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 30_000 });
  419 |           await page
  420 |             .locator('[data-slot="codex-sidebar"]')
  421 |             .getByRole('button', { name: '新对话', exact: true })
  422 |             .click();
  423 |           await page.locator('[data-slot="model-selector-trigger"]').click();
  424 |           await page.getByRole('option', { name, exact: true }).click();
  425 |           const changed = page.getByText(/模型授权或配置已变化，请刷新模型目录后重新选择。/).last();
  426 |           if (reselect) {
  427 |             await expect(changed).toBeVisible();
  428 |             await page.locator('[data-slot="model-selector-trigger"]').click();
  429 |             await page.getByRole('option', { name, exact: true }).click();
  430 |           }
  431 |           await expect(page.locator('[data-slot="model-selector-trigger"]')).toContainText(name);
  432 |           await expect(changed).toHaveCount(0);
  433 |         };
  434 |         const send = async () => {
  435 |           await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  436 |           await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  437 |           await page.getByRole('button', { name: '发送消息', exact: true }).click();
  438 |         };
  439 |         const success = async (name: string, reselect = false) => {
  440 |           await conversation(name, reselect);
  441 |           const previous = await calls();
  442 |           await send();
  443 |           await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  444 |           expect(await calls()).toBeGreaterThan(previous);
  445 |           await unchanged();
  446 |         };
  447 |         const changeGrants = async (ids: string[]) => {
  448 |           const current = await admin.get('/enterprise/ai/grants/ENTERPRISE/1');
  449 |           const selection = {
  450 |             expectedVersion: current.version,
  451 |             allowMode: 'EXPLICIT',
  452 |             allowModelIds: ids,
  453 |             denyModelIds: []
  454 |           };
  455 |           const preview = await admin.post('/enterprise/ai/grants:preview', {
  456 |             subjectType: 'ENTERPRISE',
  457 |             subjectId: '1',
  458 |             ...selection
  459 |           });
  460 |           await native('PUT', '/grants/ENTERPRISE/1', {
  461 |             ...selection,
  462 |             commandId: randomUUID(),
  463 |             reason: '实际原 Key 授权更新验证',
  464 |             previewId: preview.previewId
  465 |           });
  466 |         };
  467 |         const rejectedAfterChange = async (name: string, ids: string[], targetRoutes: string[]) => {
  468 |           await conversation(name);
  469 |           const previous = await calls();
  470 |           activeGate = await deployment.armInferenceGate();
  471 |           await send();
  472 |           await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
  473 |           await changeGrants(ids);
  474 |           await expect.poll(async () => (await snapshot()).models, { timeout: 30_000 }).toEqual(targetRoutes);
  475 |           const current = await unchanged();
  476 |           expect(current.blocked).toBe(targetRoutes.length === 0);
  477 |           await deployment.releaseInferenceGate(activeGate);
  478 |           await expect.poll(() => deployment.gateResult(activeGate!), { timeout: 20_000 }).not.toBeNull();
  479 |           const result = (await deployment.gateResult(activeGate))!;
  480 |           (proof.accessGateResults ??= []).push(result);
  481 |           expect(result.status).toBeGreaterThanOrEqual(400);
  482 |           if (targetRoutes.length) expect(result.nativeModelAuthorizationRejected).toBe(true);
  483 |           else expect(result.nativeAuthenticationRejected).toBe(true);
  484 |           expect(result.sessionCheckRejected).toBe(false);
  485 |           expect(await calls()).toBe(previous);
  486 |           activeGate = undefined;
  487 |           await unchanged();
  488 |           return result;
```
# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop short-session expiry, native expiry, Hook outage and logout cleanup faults
- Location: tests/e2e/desktop-native-session.spec.ts:16:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false

Call Log:
- Timeout 20000ms exceeded while waiting on the predicate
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
            - generic [ref=f1e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-01T03:02:21.663957439Z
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
                  - cell "2116727067488989184" [ref=f1e219]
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
                  - cell "2026-11-01T03:00:34.835133Z" [ref=f1e237]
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
                      - cell "2026-11-01T03:00:34.429420Z" [ref=f1e286]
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
                  - generic [ref=f1e311]: 截至 2026-11-01T03:02:21.838615393Z
```

# Test source

```ts
  286 |           PATH: join(desktop, 'node_modules/.bin') + delimiter + process.env.PATH,
  287 |           CODEX_HOME: join(root, 'codex'),
  288 |           CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
  289 |           DASWORK_ENTERPRISE_API_BASE_URL: deployment.backendURL,
  290 |           DASWORK_E2E_USER_DATA_DIR: join(root, 'profile'),
  291 |           DASWORK_E2E_DOCUMENTS_DIR: join(root, 'documents'),
  292 |           SSL_CERT_FILE: join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'ca.crt')
  293 |         }).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  294 |       );
  295 |       app = await _electron.launch({ executablePath, args: ['.'], cwd: desktop, env });
  296 |       const page = await app.firstWindow();
  297 |       await page.getByLabel('账号', { exact: true }).fill('native.employee');
  298 |       await page.getByLabel('密码', { exact: true }).fill(password);
  299 |       await page.getByRole('button', { name: '登录', exact: true }).click();
  300 |       await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  301 |       await expect
  302 |         .poll(
  303 |           async () => {
  304 |             const state = (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state
  305 |               .modelCredential;
  306 |             proof.credential = { state: state?.state, reasonCode: state?.reasonCode };
  307 |             return state?.state;
  308 |           },
  309 |           { timeout: 30_000 }
  310 |         )
  311 |         .toBe('READY');
  312 |       const issued = JSON.parse(
  313 |         await deployment.sql(
  314 |           "select row_to_json(x) from (select count(*) as count,min((specification->>'durationSeconds')::bigint) as duration from enterprise_ai_session_key) x"
  315 |         )
  316 |       );
  317 |       expect(issued).toEqual({ count: 1, duration: faults ? 90 : 86400 });
  318 |       proof.sessionKey = issued;
  319 |       const nativeLifetime = Number(
  320 |         await deployment.nativeSql('select max(extract(epoch from (expires-now()))) from "LiteLLM_VerificationToken"')
  321 |       );
  322 |       expect(nativeLifetime).toBeGreaterThan(faults ? 80 : 86100);
  323 |       expect(nativeLifetime).toBeLessThanOrEqual(faults ? 90 : 86400);
  324 |       proof.nativeKeyRemainingSeconds = nativeLifetime;
  325 |       checkpoint('actual-desktop-login-native-key-ready');
  326 |       const beforeKeys = await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"');
  327 |       await page.evaluate(
  328 |         async sourceRoot => {
  329 |           await (window as any).desktopApp.projects.createLocalProject({
  330 |             name: '原生会话验收',
  331 |             sourceRoots: [sourceRoot]
  332 |           });
  333 |         },
  334 |         join(root, 'workspace')
  335 |       );
  336 |       await page.locator('[data-slot="model-selector-trigger"]').click();
  337 |       await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  338 |       await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  339 |       await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  340 |       await page.getByRole('button', { name: '发送消息', exact: true }).click();
  341 |       await expect(page.getByText('session-chain-ok', { exact: true }).last()).toBeVisible({ timeout: 90_000 });
  342 |       expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe(beforeKeys);
  343 |       const logs = await deployment.compose(['logs', '--no-color', 'native-management']);
  344 |       proof.syntheticCalls = (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  345 |       expect(proof.syntheticCalls).toBeGreaterThanOrEqual(2); // explicit health and actual chat
  346 |       for (const table of [
  347 |         'enterprise_ai_execution_instance',
  348 |         'enterprise_ai_task',
  349 |         'enterprise_ai_generation',
  350 |         'enterprise_ai_binding',
  351 |         'enterprise_ai_binding_lease',
  352 |         'enterprise_ai_native_credential'
  353 |       ])
  354 |         expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  355 |       proof.positiveInferenceAccepted = true;
  356 |       checkpoint('actual-renderer-native-response-and-zero-legacy-writes');
  357 |       if (faults) {
  358 |         const send = async (text: string) => {
  359 |           await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  360 |           await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill(text);
  361 |           await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  362 |           await page.getByRole('button', { name: '发送消息', exact: true }).click();
  363 |         };
  364 |         const session = async () =>
  365 |           JSON.parse(
  366 |             await deployment.sql(
  367 |               'select row_to_json(x) from (select s.ref::text,s.expires_at,k.native_expires_at,k.cleanup_state,k.cleanup_failure_code,extract(epoch from(k.native_expires_at-s.expires_at)) as expiry_gap from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref where s.actor_id=' +
  368 |                 employee.id +
  369 |                 ' order by s.issued_at desc limit 1) x'
  370 |             )
  371 |           );
  372 |         const calls = async () =>
  373 |           (
  374 |             (await deployment.compose(['logs', '--no-color', 'native-management'])).match(
  375 |               /DASWORK_SESSION_SYNTHETIC_CALL /g
  376 |             ) ?? []
  377 |           ).length;
  378 |         const gate = async (text: string) => {
  379 |           activeGate = await deployment.armInferenceGate();
  380 |           await send(text);
  381 |           await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
  382 |           return activeGate;
  383 |         };
  384 |         const rejected = async (id: string, kind: 'sessionCheckRejected' | 'nativeExpiryRejected') => {
  385 |           await deployment.releaseInferenceGate(id);
> 386 |           await expect.poll(async () => (await deployment.gateResult(id))?.[kind], { timeout: 20_000 }).toBe(true);
      |                                                                                                         ^ Error: expect(received).toBe(expected) // Object.is equality
  387 |           const result = (await deployment.gateResult(id))!;
  388 |           expect(result.status).toBeGreaterThanOrEqual(400);
  389 |           activeGate = undefined;
  390 |           return result;
  391 |         };
  392 |         const loginAgain = async () => {
  393 |           await page.evaluate(() => (window as any).desktopApp.enterprise.logout());
  394 |           await expect(page.getByLabel('账号', { exact: true })).toBeVisible();
  395 |           await page.getByLabel('账号', { exact: true }).fill('native.employee');
  396 |           await page.getByLabel('密码', { exact: true }).fill(password);
  397 |           await page.getByRole('button', { name: '登录', exact: true }).click();
  398 |           await expect
  399 |             .poll(
  400 |               async () =>
  401 |                 (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state.modelCredential
  402 |                   ?.state,
  403 |               { timeout: 30_000 }
  404 |             )
  405 |             .toBe('READY');
  406 |           // An explicit new login starts an independent scenario; it is never replacement of an existing session Key.
  407 |           await page.evaluate(
  408 |             async sourceRoot => {
  409 |               await (window as any).desktopApp.projects.createLocalProject({
  410 |                 name: '独立到期场景 ' + Date.now(),
  411 |                 sourceRoots: [sourceRoot]
  412 |               });
  413 |             },
  414 |             join(root, 'workspace')
  415 |           );
  416 |           await page
  417 |             .locator('[data-slot="codex-sidebar"]')
  418 |             .getByRole('button', { name: '新对话', exact: true })
  419 |             .click();
  420 |           await page.locator('[data-slot="model-selector-trigger"]').click();
  421 |           await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  422 |         };
  423 |         const first = await session();
  424 |         expect(Number(first.expiry_gap)).toBeGreaterThan(6);
  425 |         proof.independentNativeExpiryGapSeconds = Number(first.expiry_gap);
  426 |         const beforeFaultCalls = await calls();
  427 |         const outage = await gate('Hook outage must refuse without any upstream call.');
  428 |         await deployment.compose(['pause', 'backend']);
  429 |         backendPaused = true;
  430 |         try {
  431 |           proof.hookUnavailable = await rejected(outage, 'sessionCheckRejected');
  432 |           expect(await calls()).toBe(beforeFaultCalls);
  433 |         } finally {
  434 |           await deployment.compose(['unpause', 'backend']);
  435 |           backendPaused = false;
  436 |         }
  437 |         proof.javaLiveAfterHookRecovery = await deployment.sql(
  438 |           "select revoked_at is null and expires_at>clock_timestamp() from enterprise_ai_desktop_session where ref='" +
  439 |             first.ref +
  440 |             "'"
  441 |         );
  442 |         expect(proof.javaLiveAfterHookRecovery).toBe('t');
  443 |         await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  444 |         await send('Explicit retry after Hook recovery: reply with session-chain-ok.');
  445 |         await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, {
  446 |           timeout: 20_000
  447 |         });
  448 |         expect((await session()).ref).toBe(first.ref);
  449 |         expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('1');
  450 |         proof.hookRecoverySameKey = true;
  451 |         checkpoint('hook-outage-zero-upstream-and-explicit-recovery-same-key');
  452 | 
  453 |         const beforeExpiryCalls = await calls();
  454 |         const nativeExpiry = await gate('Native Key expires before Java: no upstream request.');
  455 |         expect(await deployment.shortenNativeKeyForFault(first.ref)).toEqual({ status: 200 });
  456 |         await expect
  457 |           .poll(async () => (await deployment.nativeKeyFacts(first.ref)).remaining, { timeout: 5000 })
  458 |           .toBeLessThanOrEqual(0);
  459 |         expect(
  460 |           await deployment.sql(
  461 |             "select revoked_at is null and expires_at>clock_timestamp() from enterprise_ai_desktop_session where ref='" +
  462 |               first.ref +
  463 |               "'"
  464 |           )
  465 |         ).toBe('t');
  466 |         proof.nativeExpiresFirst = await rejected(nativeExpiry, 'nativeExpiryRejected');
  467 |         expect(await calls()).toBe(beforeExpiryCalls);
  468 |         expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('1');
  469 |         checkpoint('native-key-expired-live-java-session-zero-upstream');
  470 | 
  471 |         await loginAgain();
  472 |         const second = await session();
  473 |         expect(second.ref).not.toBe(first.ref);
  474 |         await deployment.setDeleteUnavailable(true);
  475 |         const beforeJavaExpiryCalls = await calls();
  476 |         const javaExpiry = await gate('Java session expires first: Hook must refuse a still-valid native Key.');
  477 |         await expect
  478 |           .poll(
  479 |             () =>
  480 |               deployment.sql(
  481 |                 "select expires_at<=clock_timestamp() from enterprise_ai_desktop_session where ref='" + second.ref + "'"
  482 |               ),
  483 |             { timeout: 100_000 }
  484 |           )
  485 |           .toBe('t');
  486 |         const stillNative = await deployment.nativeKeyFacts(second.ref);
```
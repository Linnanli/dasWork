# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop short-session expiry, native expiry, Hook outage and logout cleanup faults
- Location: tests/e2e/desktop-native-session.spec.ts:16:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByLabel('账号', { exact: true })
Expected: visible
Timeout: 15000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByLabel('账号', { exact: true }) with timeout 15000ms
  - waiting for getByLabel('账号', { exact: true })

```

```yaml
- main:
  - region "账户":
    - heading "账户" [level=1]
    - paragraph: 使用分配给你的账号登录。
    - alert: 会话已失效，请重新登录。
    - button "重新核验"
```

# Test source

```ts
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
  384 |         const rejected = async (id: string, kind: 'sessionCheckRejected' | 'nativeAuthenticationRejected') => {
  385 |           await deployment.releaseInferenceGate(id);
  386 |           await expect.poll(() => deployment.gateResult(id), { timeout: 20_000 }).not.toBeNull();
  387 |           const result = (await deployment.gateResult(id))!;
  388 |           (proof.gateResults ??= []).push(result);
  389 |           expect(result[kind]).toBe(true);
  390 |           expect(result.status).toBeGreaterThanOrEqual(400);
  391 |           activeGate = undefined;
  392 |           return result;
  393 |         };
  394 |         const loginAgain = async () => {
  395 |           await page.evaluate(() => (window as any).desktopApp.enterprise.logout());
> 396 |           await expect(page.getByLabel('账号', { exact: true })).toBeVisible();
      |                                                                ^ Error: expect(locator).toBeVisible() failed
  397 |           await page.getByLabel('账号', { exact: true }).fill('native.employee');
  398 |           await page.getByLabel('密码', { exact: true }).fill(password);
  399 |           await page.getByRole('button', { name: '登录', exact: true }).click();
  400 |           await expect
  401 |             .poll(
  402 |               async () =>
  403 |                 (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state.modelCredential
  404 |                   ?.state,
  405 |               { timeout: 30_000 }
  406 |             )
  407 |             .toBe('READY');
  408 |           // An explicit new login starts an independent scenario; it is never replacement of an existing session Key.
  409 |           await page.evaluate(
  410 |             async sourceRoot => {
  411 |               await (window as any).desktopApp.projects.createLocalProject({
  412 |                 name: '独立到期场景 ' + Date.now(),
  413 |                 sourceRoots: [sourceRoot]
  414 |               });
  415 |             },
  416 |             join(root, 'workspace')
  417 |           );
  418 |           await page
  419 |             .locator('[data-slot="codex-sidebar"]')
  420 |             .getByRole('button', { name: '新对话', exact: true })
  421 |             .click();
  422 |           await page.locator('[data-slot="model-selector-trigger"]').click();
  423 |           await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  424 |         };
  425 |         const first = await session();
  426 |         expect(Number(first.expiry_gap)).toBeGreaterThan(6);
  427 |         proof.independentNativeExpiryGapSeconds = Number(first.expiry_gap);
  428 |         const beforeFaultCalls = await calls();
  429 |         const outage = await gate('Hook outage must refuse without any upstream call.');
  430 |         await deployment.compose(['pause', 'backend']);
  431 |         backendPaused = true;
  432 |         try {
  433 |           proof.hookUnavailable = await rejected(outage, 'sessionCheckRejected');
  434 |           expect(await calls()).toBe(beforeFaultCalls);
  435 |         } finally {
  436 |           await deployment.compose(['unpause', 'backend']);
  437 |           backendPaused = false;
  438 |         }
  439 |         proof.javaLiveAfterHookRecovery = await deployment.sql(
  440 |           "select revoked_at is null and expires_at>clock_timestamp() from enterprise_ai_desktop_session where ref='" +
  441 |             first.ref +
  442 |             "'"
  443 |         );
  444 |         expect(proof.javaLiveAfterHookRecovery).toBe('t');
  445 |         await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  446 |         await send('Explicit retry after Hook recovery: reply with session-chain-ok.');
  447 |         await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, {
  448 |           timeout: 20_000
  449 |         });
  450 |         expect((await session()).ref).toBe(first.ref);
  451 |         expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('1');
  452 |         proof.hookRecoverySameKey = true;
  453 |         checkpoint('hook-outage-zero-upstream-and-explicit-recovery-same-key');
  454 | 
  455 |         const beforeExpiryCalls = await calls();
  456 |         const nativeExpiry = await gate('Native Key expires before Java: no upstream request.');
  457 |         expect(await deployment.shortenNativeKeyForFault(first.ref)).toEqual({ status: 200 });
  458 |         await expect
  459 |           .poll(async () => (await deployment.nativeKeyFacts(first.ref)).remaining, { timeout: 5000 })
  460 |           .toBeLessThanOrEqual(0);
  461 |         expect(
  462 |           await deployment.sql(
  463 |             "select revoked_at is null and expires_at>clock_timestamp() from enterprise_ai_desktop_session where ref='" +
  464 |               first.ref +
  465 |               "'"
  466 |           )
  467 |         ).toBe('t');
  468 |         proof.nativeRemainingWhenNativeExpired = (await deployment.nativeKeyFacts(first.ref)).remaining;
  469 |         expect(proof.nativeRemainingWhenNativeExpired).toBeLessThanOrEqual(0);
  470 |         proof.nativeExpiresFirst = await rejected(nativeExpiry, 'nativeAuthenticationRejected');
  471 |         expect(proof.nativeExpiresFirst.sessionCheckRejected).toBe(false);
  472 |         expect(await calls()).toBe(beforeExpiryCalls);
  473 |         expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('1');
  474 |         checkpoint('native-key-expired-live-java-session-zero-upstream');
  475 | 
  476 |         await loginAgain();
  477 |         const second = await session();
  478 |         expect(second.ref).not.toBe(first.ref);
  479 |         await deployment.setDeleteUnavailable(true);
  480 |         const beforeJavaExpiryCalls = await calls();
  481 |         const javaExpiry = await gate('Java session expires first: Hook must refuse a still-valid native Key.');
  482 |         await expect
  483 |           .poll(
  484 |             () =>
  485 |               deployment.sql(
  486 |                 "select expires_at<=clock_timestamp() from enterprise_ai_desktop_session where ref='" + second.ref + "'"
  487 |               ),
  488 |             { timeout: 100_000 }
  489 |           )
  490 |           .toBe('t');
  491 |         const stillNative = await deployment.nativeKeyFacts(second.ref);
  492 |         expect(stillNative.count).toBe(1);
  493 |         expect(stillNative.remaining).toBeGreaterThan(0);
  494 |         proof.nativeRemainingWhenJavaExpired = stillNative.remaining;
  495 |         proof.javaExpiresFirst = await rejected(javaExpiry, 'sessionCheckRejected');
  496 |         expect(proof.javaExpiresFirst.nativeAuthenticationRejected).toBe(false);
```
# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop Git before-send and completed-native cancellation never commit or replay
- Location: tests/e2e/desktop-native-session.spec.ts:55:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('session-chain-ok', { exact: true }).last()
Expected: visible
Timeout: 90000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText('session-chain-ok', { exact: true }).last() with timeout 90000ms
  - waiting for getByText('session-chain-ok', { exact: true }).last()

```

```yaml
- main:
  - text: C dasWork
  - button "隐藏侧栏"
  - complementary:
    - button "新对话"
    - button "插件"
    - region "Projects":
      - text: Projects
      - button "Open folder"
      - button "Select 原生会话验收": 原生会话验收
      - button "Collapse 原生会话验收" [expanded]
      - button "在 原生会话验收 中新对话"
      - button "Remove 原生会话验收"
      - text: 暂无对话
    - region "Quick chats":
      - text: Quick chats
      - button "New quick chat"
      - text: No quick chats
  - button "打开底部工作区"
  - button "打开工作区"
  - button "切换置顶摘要"
  - text: Reply with session-chain-ok.
  - alert:
    - text: Codex app-server connection is shutting down.
    - button "重试"
  - button "复制" [disabled]
  - textbox:
    - paragraph: Reply with session-chain-ok.
  - button "添加文件和更多"
  - button "审批类型：请求批准": 请求批准
  - combobox: 本地会话整链模型
  - button "发送消息"
  - region "Notifications alt+T"
  - status
- button "账户"
```

# Test source

```ts
  432 |                   try {
  433 |                     const message = JSON.parse(line.slice(marker + '[codex packet]'.length).trim()).message;
  434 |                     if (message?.method === 'item/agentMessage/delta') diagnostics.agentDeltaCount++;
  435 |                     if (message?.method === 'turn/completed') {
  436 |                       const turn = message.params?.turn;
  437 |                       const info = turn?.error?.codexErrorInfo;
  438 |                       diagnostics.terminalEvents.push({
  439 |                         method: message.method,
  440 |                         status: ['completed', 'failed', 'interrupted'].includes(turn?.status) ? turn.status : 'UNKNOWN',
  441 |                         errorInfo:
  442 |                           typeof info === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(info)
  443 |                             ? info
  444 |                             : info && typeof info === 'object'
  445 |                               ? Object.keys(info).filter(key => /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(key)).slice(0, 8)
  446 |                               : null
  447 |                       });
  448 |                       diagnostics.terminalEvents = diagnostics.terminalEvents.slice(-200);
  449 |                       console.log('NATIVE_SESSION_TERMINAL_METADATA ' + JSON.stringify({ client: diagnostics.client, ...diagnostics.terminalEvents.at(-1) }));
  450 |                     }
  451 |                   } catch {
  452 |                     diagnostics.malformedPacketLines++;
  453 |                   }
  454 |                 }
  455 |                 if (line.includes('[workbench-session]')) warning = line;
  456 |                 else if (warning) warning += '\n' + line;
  457 |                 if (warning && line.trim() === '}') {
  458 |                   const fields: Record<string, string> = {};
  459 |                   for (const key of ['checkpoint', 'category', 'bootstrapCheckpoint']) {
  460 |                     const value = warning.match(new RegExp(key + ": ['\"]([A-Z][A-Z0-9_]{0,100})['\"]"))?.[1];
  461 |                     if (value) fields[key] = value;
  462 |                   }
  463 |                   if (fields.category) diagnostics.workflowFailures.push(fields);
  464 |                   diagnostics.workflowFailures = diagnostics.workflowFailures.slice(-100);
  465 |                   warning = '';
  466 |                 }
  467 |                 if (warning.length > 4096) warning = '';
  468 |               }
  469 |               if (buffered.length > 65536) {
  470 |                 buffered = '';
  471 |                 diagnostics.droppedLongLines++;
  472 |               }
  473 |             });
  474 |           }
  475 |         }
  476 |         return client;
  477 |       };
  478 |       app = await launchClient('');
  479 |       if (calendar) {
  480 |         await app.evaluate((_, offset) => {
  481 |           const realNow = Date.now.bind(Date);
  482 |           (globalThis as any).dasworkCalendarRealNow = realNow;
  483 |           Date.now = () => realNow() + offset;
  484 |         }, deployment.calendar!.offsetMs);
  485 |         proof.desktopClockScope = 'MAIN_DATE_NOW_ONLY_TEST_INPUT';
  486 |       }
  487 |       const page = await app.firstWindow();
  488 |       await page.getByLabel('账号', { exact: true }).fill('native.employee');
  489 |       await page.getByLabel('密码', { exact: true }).fill(password);
  490 |       await page.getByRole('button', { name: '登录', exact: true }).click();
  491 |       await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  492 |       await expect
  493 |         .poll(
  494 |           async () => {
  495 |             const state = (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state
  496 |               .modelCredential;
  497 |             proof.credential = { state: state?.state, reasonCode: state?.reasonCode };
  498 |             return state?.state;
  499 |           },
  500 |           { timeout: 30_000 }
  501 |         )
  502 |         .toBe('READY');
  503 |       const issued = JSON.parse(
  504 |         await deployment.sql(
  505 |           "select row_to_json(x) from (select count(*) as count,min((specification->>'durationSeconds')::bigint) as duration from enterprise_ai_session_key) x"
  506 |         )
  507 |       );
  508 |       expect(issued).toEqual({ count: 1, duration: faults ? 90 : 86400 });
  509 |       proof.sessionKey = issued;
  510 |       const nativeLifetime = Number(
  511 |         await deployment.nativeSql('select max(extract(epoch from (expires-now()))) from "LiteLLM_VerificationToken"')
  512 |       );
  513 |       expect(nativeLifetime).toBeGreaterThan(faults ? 80 : 86100);
  514 |       expect(nativeLifetime).toBeLessThanOrEqual(faults ? 90 : 86400);
  515 |       proof.nativeKeyRemainingSeconds = nativeLifetime;
  516 |       checkpoint('actual-desktop-login-native-key-ready');
  517 |       const beforeKeys = await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"');
  518 |       await page.evaluate(
  519 |         async sourceRoot => {
  520 |           await (window as any).desktopApp.projects.createLocalProject({
  521 |             name: '原生会话验收',
  522 |             sourceRoots: [sourceRoot]
  523 |           });
  524 |         },
  525 |         join(root, 'workspace')
  526 |       );
  527 |       await page.locator('[data-slot="model-selector-trigger"]').click();
  528 |       await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  529 |       await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  530 |       await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  531 |       await page.getByRole('button', { name: '发送消息', exact: true }).click();
> 532 |       await expect(page.getByText('session-chain-ok', { exact: true }).last()).toBeVisible({ timeout: 90_000 });
      |                                                                                ^ Error: expect(locator).toBeVisible() failed
  533 |       expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe(beforeKeys);
  534 |       const logs = await deployment.compose(['logs', '--no-color', 'native-management']);
  535 |       proof.syntheticCalls = (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  536 |       expect(proof.syntheticCalls).toBeGreaterThanOrEqual(2); // explicit health and actual chat
  537 |       for (const table of [
  538 |         'enterprise_ai_execution_instance',
  539 |         'enterprise_ai_task',
  540 |         'enterprise_ai_generation',
  541 |         'enterprise_ai_binding',
  542 |         'enterprise_ai_binding_lease',
  543 |         'enterprise_ai_native_credential'
  544 |       ])
  545 |         expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  546 |       proof.positiveInferenceAccepted = true;
  547 |       checkpoint('actual-renderer-native-response-and-zero-legacy-writes');
  548 |       if (gitCommitMessage) {
  549 |         proof.gitSession = { accepted: false };
  550 |         await verifyNativeGitSession({
  551 |           page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.gitSession,
  552 |           restart: async () => {
  553 |             await app!.close();
  554 |             clients.splice(clients.indexOf(app!), 1);
  555 |             app = await launchClient('');
  556 |             return app.firstWindow();
  557 |           }
  558 |         });
  559 |       }
  560 |       if (gitFaults) {
  561 |         proof.gitFaults = { accepted: false };
  562 |         await verifyNativeGitFaults({
  563 |           page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.gitFaults,
  564 |           agentDeltaCount: () => (proof.nativeDesktopDiagnostics ?? []).reduce(
  565 |             (total: number, entry: { agentDeltaCount: number }) => total + entry.agentDeltaCount, 0),
  566 |           interruptAppServer: async () => {
  567 |             // The private launcher records only this fixture's app-server children. Never select by global process name.
  568 |             const owned = (await readFile(join(root, 'native-pids'), 'utf8')).trim().split(/\s+/).map(Number);
  569 |             const pid = owned.at(-1)!;
  570 |             expect(Number.isSafeInteger(pid) && pid > 1).toBe(true);
  571 |             const state = (await promisify(execFile)('ps', ['-p', String(pid), '-o', 'command='])).stdout.trim();
  572 |             expect(state.startsWith(nativeBinary + ' app-server')).toBe(true);
  573 |             process.kill(pid, 'SIGKILL');
  574 |             proof.gitFaults.ownedAppServerInterrupted = true;
  575 |           },
  576 |           restart: async () => {
  577 |             await app!.close();
  578 |             clients.splice(clients.indexOf(app!), 1);
  579 |             app = await launchClient('');
  580 |             return app.firstWindow();
  581 |           }
  582 |         });
  583 |       }
  584 |       if (gitRaces) {
  585 |         proof.gitRaces = { accepted: false };
  586 |         await verifyNativeGitRaces({
  587 |           page, workspace: join(root, 'workspace'), gateRoot: join(root, 'rpc-gates'), deployment,
  588 |           checkpoint, proof: proof.gitRaces,
  589 |           restart: async () => {
  590 |             await app!.close();
  591 |             clients.splice(clients.indexOf(app!), 1);
  592 |             app = await launchClient('');
  593 |             return app.firstWindow();
  594 |           }
  595 |         });
  596 |       }
  597 |       if (securityRevocation) {
  598 |         proof.securityRevocation = { accepted: false };
  599 |         await verifyNativeSecurityRevocation({
  600 |           deployment, admin, managementPage, primaryPage: page,
  601 |           employeeId: employee.id, departmentId: department.id, modelName: model.displayName,
  602 |           workspaceRoot: join(root, 'workspace'), launchClient,
  603 |           provisionUser: id => provision('USER', id),
  604 |           onGate: id => { activeGate = id; }, checkpoint, proof: proof.securityRevocation
  605 |         });
  606 |       }
  607 |       if (logWriter) {
  608 |         proof.logWriter = await verifyNativeLogWriter({
  609 |           deployment,
  610 |           admin,
  611 |           page: managementPage,
  612 |           employeeId: employee.id,
  613 |           departmentId: department.id,
  614 |           modelId: model.id,
  615 |           testInfo
  616 |         });
  617 |         checkpoint('actual-native-writer-to-personnel-log-read-and-browser');
  618 |       }
  619 |       if (budgetCycle) {
  620 |         proof.budgetCycle = await verifyNativeBudgetCycle({
  621 |           deployment,
  622 |           page,
  623 |           employeeId: employee.id,
  624 |           modelName: model.displayName,
  625 |           calendar: calendar
  626 |             ? {
  627 |                 departmentId: department.id,
  628 |                 managementPage,
  629 |                 api: native,
  630 |                 setDesktopTime: (offset: number) =>
  631 |                   app!.evaluate((_, value) => {
  632 |                     const realNow = (globalThis as any).dasworkCalendarRealNow;
```
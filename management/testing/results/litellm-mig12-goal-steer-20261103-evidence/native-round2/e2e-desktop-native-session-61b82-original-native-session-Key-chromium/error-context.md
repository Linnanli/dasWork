# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop Goal continuation and running-turn steer preserve the original native session Key
- Location: tests/e2e/desktop-native-session.spec.ts:63:1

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
      - button "Reply with session-chain-ok.": Reply with session-chain-ok. 2026/11/3 05:10:15
    - region "Quick chats":
      - text: Quick chats
      - button "New quick chat"
      - text: No quick chats
  - button "打开底部工作区"
  - button "打开工作区"
  - text: Reply with session-chain-ok.
  - button "切换置顶摘要"
  - text: Reply with session-chain-ok.
  - alert:
    - text: 企业模型调用未完成，请核对本次调用状态。
    - button "重试"
  - button "复制" [disabled]
  - textbox:
    - paragraph
  - text: 输入消息（@ 提及工具，/ 输入命令）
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
  459 |                       diagnostics.protocolEvents = diagnostics.protocolEvents.slice(-200);
  460 |                     }
  461 |                     if (message?.method === 'item/agentMessage/delta') diagnostics.agentDeltaCount++;
  462 |                     if (message?.method === 'turn/completed') {
  463 |                       const turn = message.params?.turn;
  464 |                       const info = turn?.error?.codexErrorInfo;
  465 |                       diagnostics.terminalEvents.push({
  466 |                         method: message.method,
  467 |                         status: ['completed', 'failed', 'interrupted'].includes(turn?.status) ? turn.status : 'UNKNOWN',
  468 |                         errorInfo:
  469 |                           typeof info === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(info)
  470 |                             ? info
  471 |                             : info && typeof info === 'object'
  472 |                               ? Object.keys(info).filter(key => /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(key)).slice(0, 8)
  473 |                               : null
  474 |                       });
  475 |                       diagnostics.terminalEvents = diagnostics.terminalEvents.slice(-200);
  476 |                       console.log('NATIVE_SESSION_TERMINAL_METADATA ' + JSON.stringify({ client: diagnostics.client, ...diagnostics.terminalEvents.at(-1) }));
  477 |                     }
  478 |                   } catch {
  479 |                     diagnostics.malformedPacketLines++;
  480 |                   }
  481 |                 }
  482 |                 if (line.includes('[workbench-session]')) warning = line;
  483 |                 else if (warning) warning += '\n' + line;
  484 |                 if (warning && line.trim() === '}') {
  485 |                   const fields: Record<string, string> = {};
  486 |                   for (const key of ['checkpoint', 'category', 'bootstrapCheckpoint']) {
  487 |                     const value = warning.match(new RegExp(key + ": ['\"]([A-Z][A-Z0-9_]{0,100})['\"]"))?.[1];
  488 |                     if (value) fields[key] = value;
  489 |                   }
  490 |                   if (fields.category) diagnostics.workflowFailures.push(fields);
  491 |                   diagnostics.workflowFailures = diagnostics.workflowFailures.slice(-100);
  492 |                   warning = '';
  493 |                 }
  494 |                 if (warning.length > 4096) warning = '';
  495 |               }
  496 |               if (buffered.length > 65536) {
  497 |                 buffered = '';
  498 |                 diagnostics.droppedLongLines++;
  499 |               }
  500 |             });
  501 |           }
  502 |         }
  503 |         return client;
  504 |       };
  505 |       app = await launchClient('');
  506 |       if (calendar) {
  507 |         await app.evaluate((_, offset) => {
  508 |           const realNow = Date.now.bind(Date);
  509 |           (globalThis as any).dasworkCalendarRealNow = realNow;
  510 |           Date.now = () => realNow() + offset;
  511 |         }, deployment.calendar!.offsetMs);
  512 |         proof.desktopClockScope = 'MAIN_DATE_NOW_ONLY_TEST_INPUT';
  513 |       }
  514 |       const page = await app.firstWindow();
  515 |       await page.getByLabel('账号', { exact: true }).fill('native.employee');
  516 |       await page.getByLabel('密码', { exact: true }).fill(password);
  517 |       await page.getByRole('button', { name: '登录', exact: true }).click();
  518 |       await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  519 |       await expect
  520 |         .poll(
  521 |           async () => {
  522 |             const state = (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state
  523 |               .modelCredential;
  524 |             proof.credential = { state: state?.state, reasonCode: state?.reasonCode };
  525 |             return state?.state;
  526 |           },
  527 |           { timeout: 30_000 }
  528 |         )
  529 |         .toBe('READY');
  530 |       const issued = JSON.parse(
  531 |         await deployment.sql(
  532 |           "select row_to_json(x) from (select count(*) as count,min((specification->>'durationSeconds')::bigint) as duration from enterprise_ai_session_key) x"
  533 |         )
  534 |       );
  535 |       expect(issued).toEqual({ count: 1, duration: faults ? 90 : 86400 });
  536 |       proof.sessionKey = issued;
  537 |       const nativeLifetime = Number(
  538 |         await deployment.nativeSql('select max(extract(epoch from (expires-now()))) from "LiteLLM_VerificationToken"')
  539 |       );
  540 |       expect(nativeLifetime).toBeGreaterThan(faults ? 80 : 86100);
  541 |       expect(nativeLifetime).toBeLessThanOrEqual(faults ? 90 : 86400);
  542 |       proof.nativeKeyRemainingSeconds = nativeLifetime;
  543 |       checkpoint('actual-desktop-login-native-key-ready');
  544 |       const beforeKeys = await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"');
  545 |       await page.evaluate(
  546 |         async sourceRoot => {
  547 |           await (window as any).desktopApp.projects.createLocalProject({
  548 |             name: '原生会话验收',
  549 |             sourceRoots: [sourceRoot]
  550 |           });
  551 |         },
  552 |         join(root, 'workspace')
  553 |       );
  554 |       await page.locator('[data-slot="model-selector-trigger"]').click();
  555 |       await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  556 |       await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  557 |       await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  558 |       await page.getByRole('button', { name: '发送消息', exact: true }).click();
> 559 |       await expect(page.getByText('session-chain-ok', { exact: true }).last()).toBeVisible({ timeout: 90_000 });
      |                                                                                ^ Error: expect(locator).toBeVisible() failed
  560 |       expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe(beforeKeys);
  561 |       const logs = await deployment.compose(['logs', '--no-color', 'native-management']);
  562 |       proof.syntheticCalls = (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  563 |       expect(proof.syntheticCalls).toBeGreaterThanOrEqual(2); // explicit health and actual chat
  564 |       for (const table of [
  565 |         'enterprise_ai_execution_instance',
  566 |         'enterprise_ai_task',
  567 |         'enterprise_ai_generation',
  568 |         'enterprise_ai_binding',
  569 |         'enterprise_ai_binding_lease',
  570 |         'enterprise_ai_native_credential'
  571 |       ])
  572 |         expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  573 |       proof.positiveInferenceAccepted = true;
  574 |       checkpoint('actual-renderer-native-response-and-zero-legacy-writes');
  575 |       if (goalSteer) {
  576 |         proof.goalSteer = { accepted: false };
  577 |         await verifyNativeGoalSteer({
  578 |           page, deployment, checkpoint, proof: proof.goalSteer,
  579 |           diagnostics: () => proof.nativeDesktopDiagnostics,
  580 |           restart: async () => {
  581 |             await app!.close();
  582 |             clients.splice(clients.indexOf(app!), 1);
  583 |             app = await launchClient('');
  584 |             return app.firstWindow();
  585 |           }
  586 |         });
  587 |       }
  588 |       if (longQueue) {
  589 |         proof.longQueue = { accepted: false };
  590 |         await verifyNativeLongQueue({
  591 |           page, deployment, checkpoint, proof: proof.longQueue,
  592 |           restart: async () => {
  593 |             await app!.close();
  594 |             clients.splice(clients.indexOf(app!), 1);
  595 |             app = await launchClient('');
  596 |             return app.firstWindow();
  597 |           }
  598 |         });
  599 |       }
  600 |       if (gitCommitMessage) {
  601 |         proof.gitSession = { accepted: false };
  602 |         await verifyNativeGitSession({
  603 |           page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.gitSession,
  604 |           restart: async () => {
  605 |             await app!.close();
  606 |             clients.splice(clients.indexOf(app!), 1);
  607 |             app = await launchClient('');
  608 |             return app.firstWindow();
  609 |           }
  610 |         });
  611 |       }
  612 |       if (gitFaults) {
  613 |         proof.gitFaults = { accepted: false };
  614 |         await verifyNativeGitFaults({
  615 |           page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.gitFaults,
  616 |           agentDeltaCount: () => (proof.nativeDesktopDiagnostics ?? []).reduce(
  617 |             (total: number, entry: { agentDeltaCount: number }) => total + entry.agentDeltaCount, 0),
  618 |           interruptAppServer: async () => {
  619 |             // The private launcher records only this fixture's app-server children. Never select by global process name.
  620 |             const owned = (await readFile(join(root, 'native-pids'), 'utf8')).trim().split(/\s+/).map(Number);
  621 |             const pid = owned.at(-1)!;
  622 |             expect(Number.isSafeInteger(pid) && pid > 1).toBe(true);
  623 |             const state = (await promisify(execFile)('ps', ['-p', String(pid), '-o', 'command='])).stdout.trim();
  624 |             expect(state.startsWith(nativeBinary + ' app-server')).toBe(true);
  625 |             process.kill(pid, 'SIGKILL');
  626 |             proof.gitFaults.ownedAppServerInterrupted = true;
  627 |           },
  628 |           restart: async () => {
  629 |             await app!.close();
  630 |             clients.splice(clients.indexOf(app!), 1);
  631 |             app = await launchClient('');
  632 |             return app.firstWindow();
  633 |           }
  634 |         });
  635 |       }
  636 |       if (gitRaces) {
  637 |         proof.gitRaces = { accepted: false };
  638 |         await verifyNativeGitRaces({
  639 |           page, workspace: join(root, 'workspace'), gateRoot: join(root, 'rpc-gates'), deployment,
  640 |           checkpoint, proof: proof.gitRaces,
  641 |           restart: async () => {
  642 |             await app!.close();
  643 |             clients.splice(clients.indexOf(app!), 1);
  644 |             app = await launchClient('');
  645 |             return app.firstWindow();
  646 |           }
  647 |         });
  648 |       }
  649 |       if (securityRevocation) {
  650 |         proof.securityRevocation = { accepted: false };
  651 |         await verifyNativeSecurityRevocation({
  652 |           deployment, admin, managementPage, primaryPage: page,
  653 |           employeeId: employee.id, departmentId: department.id, modelName: model.displayName,
  654 |           workspaceRoot: join(root, 'workspace'), launchClient,
  655 |           provisionUser: id => provision('USER', id),
  656 |           onGate: id => { activeGate = id; }, checkpoint, proof: proof.securityRevocation
  657 |         });
  658 |       }
  659 |       if (logWriter) {
```
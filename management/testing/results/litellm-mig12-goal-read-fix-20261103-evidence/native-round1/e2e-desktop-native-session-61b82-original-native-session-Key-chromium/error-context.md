# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop Goal continuation and running-turn steer preserve the original native session Key
- Location: tests/e2e/desktop-native-session.spec.ts:75:1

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
      - button "Reply with session-chain-ok.": Reply with session-chain-ok. 2026/11/3 16:43:51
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
  546 |                         status: ['completed', 'failed', 'interrupted'].includes(turn?.status) ? turn.status : 'UNKNOWN',
  547 |                         errorInfo:
  548 |                           typeof info === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(info)
  549 |                             ? info
  550 |                             : info && typeof info === 'object'
  551 |                               ? Object.keys(info).filter(key => /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(key)).slice(0, 8)
  552 |                               : null,
  553 |                         ...(goalSteer || commandTools || hostTools || compaction ? {
  554 |                           errorClassifications: [
  555 |                             'NATIVE_SESSION_CHECK_UNAVAILABLE', 'NATIVE_AUTHENTICATION_TERMINATED',
  556 |                             'NATIVE_BACKGROUND_NOT_SUPPORTED', 'NATIVE_REQUEST_HOLD_AUTHORITY_UNAVAILABLE',
  557 |                             'model_not_found', 'invalid_request_error'
  558 |                           ].filter(code => [turn?.error?.message, turn?.error?.additionalDetails]
  559 |                             .some(value => typeof value === 'string' && value.includes(code)))
  560 |                         } : {})
  561 |                       });
  562 |                       diagnostics.terminalEvents = diagnostics.terminalEvents.slice(-200);
  563 |                       console.log('NATIVE_SESSION_TERMINAL_METADATA ' + JSON.stringify({ client: diagnostics.client, ...diagnostics.terminalEvents.at(-1) }));
  564 |                     }
  565 |                   } catch {
  566 |                     diagnostics.malformedPacketLines++;
  567 |                   }
  568 |                 }
  569 |                 if (line.includes('[workbench-session]')) warning = line;
  570 |                 else if (warning) warning += '\n' + line;
  571 |                 if (warning && line.trim() === '}') {
  572 |                   const fields: Record<string, string> = {};
  573 |                   for (const key of ['checkpoint', 'category', 'bootstrapCheckpoint']) {
  574 |                     const value = warning.match(new RegExp(key + ": ['\"]([A-Z][A-Z0-9_]{0,100})['\"]"))?.[1];
  575 |                     if (value) fields[key] = value;
  576 |                   }
  577 |                   if (fields.category) diagnostics.workflowFailures.push(fields);
  578 |                   diagnostics.workflowFailures = diagnostics.workflowFailures.slice(-100);
  579 |                   warning = '';
  580 |                 }
  581 |                 if (warning.length > 4096) warning = '';
  582 |               }
  583 |               if (buffered.length > 65536) {
  584 |                 buffered = '';
  585 |                 diagnostics.droppedLongLines++;
  586 |               }
  587 |             });
  588 |           }
  589 |         }
  590 |         return client;
  591 |       };
  592 |       app = await launchClient('');
  593 |       if (calendar) {
  594 |         await app.evaluate((_, offset) => {
  595 |           const realNow = Date.now.bind(Date);
  596 |           (globalThis as any).dasworkCalendarRealNow = realNow;
  597 |           Date.now = () => realNow() + offset;
  598 |         }, deployment.calendar!.offsetMs);
  599 |         proof.desktopClockScope = 'MAIN_DATE_NOW_ONLY_TEST_INPUT';
  600 |       }
  601 |       const page = await app.firstWindow();
  602 |       await page.getByLabel('账号', { exact: true }).fill('native.employee');
  603 |       await page.getByLabel('密码', { exact: true }).fill(password);
  604 |       await page.getByRole('button', { name: '登录', exact: true }).click();
  605 |       await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  606 |       await expect
  607 |         .poll(
  608 |           async () => {
  609 |             const state = (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state
  610 |               .modelCredential;
  611 |             proof.credential = { state: state?.state, reasonCode: state?.reasonCode };
  612 |             return state?.state;
  613 |           },
  614 |           { timeout: 30_000 }
  615 |         )
  616 |         .toBe('READY');
  617 |       const issued = JSON.parse(
  618 |         await deployment.sql(
  619 |           "select row_to_json(x) from (select count(*) as count,min((specification->>'durationSeconds')::bigint) as duration from enterprise_ai_session_key) x"
  620 |         )
  621 |       );
  622 |       expect(issued).toEqual({ count: 1, duration: faults ? 90 : 86400 });
  623 |       proof.sessionKey = issued;
  624 |       const nativeLifetime = Number(
  625 |         await deployment.nativeSql('select max(extract(epoch from (expires-now()))) from "LiteLLM_VerificationToken"')
  626 |       );
  627 |       expect(nativeLifetime).toBeGreaterThan(faults ? 80 : 86100);
  628 |       expect(nativeLifetime).toBeLessThanOrEqual(faults ? 90 : 86400);
  629 |       proof.nativeKeyRemainingSeconds = nativeLifetime;
  630 |       checkpoint('actual-desktop-login-native-key-ready');
  631 |       const beforeKeys = await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"');
  632 |       await page.evaluate(
  633 |         async sourceRoot => {
  634 |           await (window as any).desktopApp.projects.createLocalProject({
  635 |             name: '原生会话验收',
  636 |             sourceRoots: [sourceRoot]
  637 |           });
  638 |         },
  639 |         join(root, 'workspace')
  640 |       );
  641 |       await page.locator('[data-slot="model-selector-trigger"]').click();
  642 |       await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  643 |       await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  644 |       await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  645 |       await page.getByRole('button', { name: '发送消息', exact: true }).click();
> 646 |       await expect(page.getByText('session-chain-ok', { exact: true }).last()).toBeVisible({ timeout: 90_000 });
      |                                                                                ^ Error: expect(locator).toBeVisible() failed
  647 |       expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe(beforeKeys);
  648 |       const logs = await deployment.compose(['logs', '--no-color', 'native-management']);
  649 |       proof.syntheticCalls = (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  650 |       expect(proof.syntheticCalls).toBeGreaterThanOrEqual(2); // explicit health and actual chat
  651 |       for (const table of [
  652 |         'enterprise_ai_execution_instance',
  653 |         'enterprise_ai_task',
  654 |         'enterprise_ai_generation',
  655 |         'enterprise_ai_binding',
  656 |         'enterprise_ai_binding_lease',
  657 |         'enterprise_ai_native_credential'
  658 |       ])
  659 |         expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  660 |       proof.positiveInferenceAccepted = true;
  661 |       checkpoint('actual-renderer-native-response-and-zero-legacy-writes');
  662 |       if (compaction) {
  663 |         proof.compaction = { accepted: false, testOnlyAutoCompactTokenLimit: 100000 };
  664 |         await verifyNativeCompaction({
  665 |           page, deployment, checkpoint, proof: proof.compaction,
  666 |           diagnostics: () => proof.nativeDesktopDiagnostics,
  667 |           restart: async () => {
  668 |             await app!.close();
  669 |             clients.splice(clients.indexOf(app!), 1);
  670 |             app = await launchClient('');
  671 |             return app.firstWindow();
  672 |           }
  673 |         });
  674 |       }
  675 |       if (hostTools) {
  676 |         proof.hostTools = { accepted: false };
  677 |         await verifyNativeHostTools({
  678 |           page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.hostTools,
  679 |           diagnostics: () => proof.nativeDesktopDiagnostics,
  680 |           restart: async () => {
  681 |             await app!.close();
  682 |             clients.splice(clients.indexOf(app!), 1);
  683 |             app = await launchClient('');
  684 |             return app.firstWindow();
  685 |           }
  686 |         });
  687 |       }
  688 |       if (commandTools) {
  689 |         proof.commandTools = { accepted: false };
  690 |         await verifyNativeCommandTools({
  691 |           page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.commandTools,
  692 |           diagnostics: () => proof.nativeDesktopDiagnostics,
  693 |           restart: async () => {
  694 |             await app!.close();
  695 |             clients.splice(clients.indexOf(app!), 1);
  696 |             app = await launchClient('');
  697 |             return app.firstWindow();
  698 |           }
  699 |         });
  700 |       }
  701 |       if (goalSteer) {
  702 |         proof.goalSteer = { accepted: false };
  703 |         await verifyNativeGoalSteer({
  704 |           page, deployment, checkpoint, proof: proof.goalSteer,
  705 |           diagnostics: () => proof.nativeDesktopDiagnostics,
  706 |           restart: async () => {
  707 |             await app!.close();
  708 |             clients.splice(clients.indexOf(app!), 1);
  709 |             app = await launchClient('');
  710 |             return app.firstWindow();
  711 |           }
  712 |         });
  713 |       }
  714 |       if (longQueue) {
  715 |         proof.longQueue = { accepted: false };
  716 |         await verifyNativeLongQueue({
  717 |           page, deployment, checkpoint, proof: proof.longQueue,
  718 |           restart: async () => {
  719 |             await app!.close();
  720 |             clients.splice(clients.indexOf(app!), 1);
  721 |             app = await launchClient('');
  722 |             return app.firstWindow();
  723 |           }
  724 |         });
  725 |       }
  726 |       if (gitCommitMessage) {
  727 |         proof.gitSession = { accepted: false };
  728 |         await verifyNativeGitSession({
  729 |           page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.gitSession,
  730 |           restart: async () => {
  731 |             await app!.close();
  732 |             clients.splice(clients.indexOf(app!), 1);
  733 |             app = await launchClient('');
  734 |             return app.firstWindow();
  735 |           }
  736 |         });
  737 |       }
  738 |       if (gitFaults) {
  739 |         proof.gitFaults = { accepted: false };
  740 |         await verifyNativeGitFaults({
  741 |           page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.gitFaults,
  742 |           agentDeltaCount: () => (proof.nativeDesktopDiagnostics ?? []).reduce(
  743 |             (total: number, entry: { agentDeltaCount: number }) => total + entry.agentDeltaCount, 0),
  744 |           interruptAppServer: async () => {
  745 |             // The private launcher records only this fixture's app-server children. Never select by global process name.
  746 |             const owned = (await readFile(join(root, 'native-pids'), 'utf8')).trim().split(/\s+/).map(Number);
```
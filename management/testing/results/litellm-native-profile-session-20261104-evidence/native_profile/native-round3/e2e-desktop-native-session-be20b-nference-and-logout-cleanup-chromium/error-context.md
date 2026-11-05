# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual production Compose native profile supports original Desktop session inference and logout cleanup
- Location: tests/e2e/desktop-native-session.spec.ts:95:1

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
  - button "账户"
  - button "打开底部工作区"
  - button "打开工作区"
  - button "切换置顶摘要"
  - text: Reply with session-chain-ok.
  - alert:
    - text: 本次调用未完成，请核对原任务状态。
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
```

# Test source

```ts
  626 |                               ? Object.keys(info).filter(key => /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(key)).slice(0, 8)
  627 |                               : null,
  628 |                         ...(goalSteer || commandTools || hostTools || compaction ? {
  629 |                           errorClassifications: [
  630 |                             'NATIVE_SESSION_CHECK_UNAVAILABLE', 'NATIVE_AUTHENTICATION_TERMINATED',
  631 |                             'NATIVE_BACKGROUND_NOT_SUPPORTED', 'NATIVE_REQUEST_HOLD_AUTHORITY_UNAVAILABLE',
  632 |                             'model_not_found', 'invalid_request_error'
  633 |                           ].filter(code => [turn?.error?.message, turn?.error?.additionalDetails]
  634 |                             .some(value => typeof value === 'string' && value.includes(code)))
  635 |                         } : {})
  636 |                       });
  637 |                       diagnostics.terminalEvents = diagnostics.terminalEvents.slice(-200);
  638 |                       console.log('NATIVE_SESSION_TERMINAL_METADATA ' + JSON.stringify({ client: diagnostics.client, ...diagnostics.terminalEvents.at(-1) }));
  639 |                     }
  640 |                   } catch {
  641 |                     diagnostics.malformedPacketLines++;
  642 |                   }
  643 |                 }
  644 |                 const startupFailure = line.match(/\[workbench-native\] (SOURCE_VALIDATION|HELPER_VERIFICATION|PRIVATE_LAYOUT|CREDENTIAL_CHANNEL|HELPER_PROBE|NATIVE_CONNECTION|SKILL_ROOTS|THREAD_RESUME|RESUME_SETTINGS|CLOSED_POSITION|THREAD_START)_FAILED\b/);
  645 |                 if (startupFailure) {
  646 |                   diagnostics.nativeStartupFailures.push({ checkpoint: startupFailure[1], observedAt: new Date().toISOString() });
  647 |                   diagnostics.nativeStartupFailures = diagnostics.nativeStartupFailures.slice(-100);
  648 |                 }
  649 |                 if (line.includes('[workbench-session]')) warning = line;
  650 |                 else if (warning) warning += '\n' + line;
  651 |                 if (warning && line.trim() === '}') {
  652 |                   const fields: Record<string, string> = {};
  653 |                   for (const key of ['checkpoint', 'category', 'bootstrapCheckpoint']) {
  654 |                     const value = warning.match(new RegExp(key + ": ['\"]([A-Z][A-Z0-9_]{0,100})['\"]"))?.[1];
  655 |                     if (value) fields[key] = value;
  656 |                   }
  657 |                   if (fields.category) diagnostics.workflowFailures.push(fields);
  658 |                   diagnostics.workflowFailures = diagnostics.workflowFailures.slice(-100);
  659 |                   warning = '';
  660 |                 }
  661 |                 if (warning.length > 4096) warning = '';
  662 |               }
  663 |               if (buffered.length > 65536) {
  664 |                 buffered = '';
  665 |                 diagnostics.droppedLongLines++;
  666 |               }
  667 |             });
  668 |           }
  669 |         }
  670 |         return client;
  671 |       };
  672 |       app = await launchClient('');
  673 |       if (calendar) {
  674 |         await app.evaluate((_, offset) => {
  675 |           const realNow = Date.now.bind(Date);
  676 |           (globalThis as any).dasworkCalendarRealNow = realNow;
  677 |           Date.now = () => realNow() + offset;
  678 |         }, deployment.calendar!.offsetMs);
  679 |         proof.desktopClockScope = 'MAIN_DATE_NOW_ONLY_TEST_INPUT';
  680 |       }
  681 |       const page = await app.firstWindow();
  682 |       await page.getByLabel('账号', { exact: true }).fill('native.employee');
  683 |       await page.getByLabel('密码', { exact: true }).fill(password);
  684 |       await page.getByRole('button', { name: '登录', exact: true }).click();
  685 |       await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  686 |       await expect
  687 |         .poll(
  688 |           async () => {
  689 |             const state = (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state
  690 |               .modelCredential;
  691 |             proof.credential = { state: state?.state, reasonCode: state?.reasonCode };
  692 |             return state?.state;
  693 |           },
  694 |           { timeout: 30_000 }
  695 |         )
  696 |         .toBe('READY');
  697 |       const issued = JSON.parse(
  698 |         await deployment.sql(
  699 |           "select row_to_json(x) from (select count(*) as count,min((specification->>'durationSeconds')::bigint) as duration from enterprise_ai_session_key) x"
  700 |         )
  701 |       );
  702 |       expect(issued).toEqual({ count: 1, duration: faults ? 90 : 86400 });
  703 |       proof.sessionKey = issued;
  704 |       const nativeLifetime = Number(
  705 |         await deployment.nativeSql('select max(extract(epoch from (expires-now()))) from "LiteLLM_VerificationToken"')
  706 |       );
  707 |       expect(nativeLifetime).toBeGreaterThan(faults ? 80 : 86100);
  708 |       expect(nativeLifetime).toBeLessThanOrEqual(faults ? 90 : 86400);
  709 |       proof.nativeKeyRemainingSeconds = nativeLifetime;
  710 |       checkpoint('actual-desktop-login-native-key-ready');
  711 |       const beforeKeys = await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"');
  712 |       await page.evaluate(
  713 |         async sourceRoot => {
  714 |           await (window as any).desktopApp.projects.createLocalProject({
  715 |             name: '原生会话验收',
  716 |             sourceRoots: [sourceRoot]
  717 |           });
  718 |         },
  719 |         join(root, 'workspace')
  720 |       );
  721 |       await page.locator('[data-slot="model-selector-trigger"]').click();
  722 |       await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  723 |       await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  724 |       await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  725 |       await page.getByRole('button', { name: '发送消息', exact: true }).click();
> 726 |       await expect(page.getByText('session-chain-ok', { exact: true }).last()).toBeVisible({ timeout: 90_000 });
      |                                                                                ^ Error: expect(locator).toBeVisible() failed
  727 |       expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe(beforeKeys);
  728 |       const logs = await deployment.compose(['logs', '--no-color', 'native-management']);
  729 |       proof.syntheticCalls = (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  730 |       expect(proof.syntheticCalls).toBeGreaterThanOrEqual(2); // explicit health and actual chat
  731 |       for (const table of [
  732 |         'enterprise_ai_execution_instance',
  733 |         'enterprise_ai_task',
  734 |         'enterprise_ai_generation',
  735 |         'enterprise_ai_binding',
  736 |         'enterprise_ai_binding_lease',
  737 |         'enterprise_ai_native_credential'
  738 |       ])
  739 |         expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  740 |       proof.positiveInferenceAccepted = true;
  741 |       checkpoint('actual-renderer-native-response-and-zero-legacy-writes');
  742 |       if (nativeProfile) {
  743 |         proof.nativeProfile = { accepted: false };
  744 |         await verifyNativeProfileSession({ page, deployment: deployment as NativeProfileDeployment,
  745 |           checkpoint, proof: proof.nativeProfile });
  746 |       }
  747 |       if (coldHistory) {
  748 |         proof.coldHistory = { accepted: false };
  749 |         await verifyNativeColdHistory({ page, deployment, checkpoint, proof: proof.coldHistory,
  750 |           restart: async () => {
  751 |             await app!.close();
  752 |             clients.splice(clients.indexOf(app!), 1);
  753 |             app = await launchClient('');
  754 |             return app.firstWindow();
  755 |           }
  756 |         });
  757 |       }
  758 |       if (nativeMulti) {
  759 |         proof.nativeMulti = { accepted: false };
  760 |         await verifyNativeMultiCache({ page, deployment, native, departmentId: department.id, checkpoint, proof: proof.nativeMulti });
  761 |       }
  762 |       if (modelControls) {
  763 |         proof.modelControls = { accepted: false };
  764 |         await verifyNativeModelControls({
  765 |           page, managementPage, deployment, admin, native, primary, secondary: secondary!, checkpoint,
  766 |           proof: proof.modelControls,
  767 |           catalog: async () => {
  768 |             await page.evaluate(() => (window as any).desktopApp.codex.listModels());
  769 |             return app!.evaluate(() => (globalThis as any).nativeModelControlsCatalogObservations.at(-1));
  770 |           }
  771 |         });
  772 |       }
  773 |       if (providerRecovery) {
  774 |         proof.providerRecovery = { accepted: false };
  775 |         await verifyNativeProviderRecovery({
  776 |           page, managementPage, deployment, admin, native, providerId: provider.id,
  777 |           primary, secondary: secondary!, checkpoint, proof: proof.providerRecovery,
  778 |           onGate: id => { activeGate = id; }
  779 |         });
  780 |       }
  781 |       if (compaction) {
  782 |         proof.compaction = { accepted: false, testOnlyAutoCompactTokenLimit: 100000 };
  783 |         await verifyNativeCompaction({
  784 |           page, deployment, checkpoint, proof: proof.compaction,
  785 |           diagnostics: () => proof.nativeDesktopDiagnostics,
  786 |           restart: async () => {
  787 |             await app!.close();
  788 |             clients.splice(clients.indexOf(app!), 1);
  789 |             app = await launchClient('');
  790 |             return app.firstWindow();
  791 |           }
  792 |         });
  793 |       }
  794 |       if (hostTools) {
  795 |         proof.hostTools = { accepted: false };
  796 |         await verifyNativeHostTools({
  797 |           page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.hostTools,
  798 |           diagnostics: () => proof.nativeDesktopDiagnostics,
  799 |           restart: async () => {
  800 |             await app!.close();
  801 |             clients.splice(clients.indexOf(app!), 1);
  802 |             app = await launchClient('');
  803 |             return app.firstWindow();
  804 |           }
  805 |         });
  806 |       }
  807 |       if (commandTools) {
  808 |         proof.commandTools = { accepted: false };
  809 |         await verifyNativeCommandTools({
  810 |           page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.commandTools,
  811 |           diagnostics: () => proof.nativeDesktopDiagnostics,
  812 |           restart: async () => {
  813 |             await app!.close();
  814 |             clients.splice(clients.indexOf(app!), 1);
  815 |             app = await launchClient('');
  816 |             return app.firstWindow();
  817 |           }
  818 |         });
  819 |       }
  820 |       if (goalSteer) {
  821 |         proof.goalSteer = { accepted: false };
  822 |         await verifyNativeGoalSteer({
  823 |           page, deployment, checkpoint, proof: proof.goalSteer,
  824 |           diagnostics: () => proof.nativeDesktopDiagnostics,
  825 |           restart: async () => {
  826 |             await app!.close();
```
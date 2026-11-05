# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop one-shot Git cancellation, lifecycle, timeout and app-server crash never commit or replay
- Location: tests/e2e/desktop-native-session.spec.ts:103:1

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
      - button "Reply with session-chain-ok.": Reply with session-chain-ok. 2026/11/4 18:40:40
    - region "Quick chats":
      - text: Quick chats
      - button "New quick chat"
      - text: No quick chats
  - button "账户"
  - button "打开底部工作区"
  - button "打开工作区"
  - text: Reply with session-chain-ok.
  - button "切换置顶摘要"
  - text: Reply with session-chain-ok.
  - alert:
    - text: "{\"error\":{\"message\":\"NATIVE_SESSION_CHECK_UNAVAILABLE\",\"type\":\"invalid_request_error\",\"param\":null,\"code\":\"400\"}}"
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
```

# Test source

```ts
  738 |                 diagnostics.droppedLongLines++;
  739 |               }
  740 |             });
  741 |           }
  742 |           // Observe the existing helper call without changing its environment, deadline,
  743 |           // arguments or result. No path, channel descriptor, output or Key is retained.
  744 |           await client.evaluate(() => {
  745 |             const { syncBuiltinESMExports } = process.getBuiltinModule('node:module')!;
  746 |             const childProcess = process.getBuiltinModule('node:child_process')!;
  747 |             const original = childProcess.execFile;
  748 |             const observed = function (this: unknown, ...args: any[]) {
  749 |               const parameters = args[1];
  750 |               const callbackIndex = args.length - 1;
  751 |               if (Array.isArray(parameters) && parameters.length === 2 &&
  752 |                 /(?:^|[/\\])credential-helper\.mjs$/.test(parameters[0]) && parameters[1] === '--probe' &&
  753 |                 typeof args[callbackIndex] === 'function') {
  754 |                 const callback = args[callbackIndex];
  755 |                 const started = performance.now();
  756 |                 args[callbackIndex] = (error: any, stdout: unknown, stderr: unknown) => {
  757 |                   console.info('DASWORK_TEST_HELPER_PROBE ' + JSON.stringify({
  758 |                     elapsedMs: Math.round(performance.now() - started),
  759 |                     success: !error && stdout === 'READY\n' && stderr === '',
  760 |                     errorCode: typeof error?.code === 'number' ? error.code :
  761 |                       typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{0,50}$/.test(error.code) ? error.code : null,
  762 |                     signal: ['SIGTERM', 'SIGKILL'].includes(error?.signal) ? error.signal : null,
  763 |                     killed: error?.killed === true,
  764 |                     readyOutput: stdout === 'READY\n',
  765 |                     stderrEmpty: stderr === ''
  766 |                   }));
  767 |                   return callback(error, stdout, stderr);
  768 |                 };
  769 |               }
  770 |               return Reflect.apply(original, this, args);
  771 |             };
  772 |             for (const symbol of Object.getOwnPropertySymbols(original))
  773 |               Object.defineProperty(observed, symbol, Object.getOwnPropertyDescriptor(original, symbol)!);
  774 |             childProcess.execFile = observed as typeof original;
  775 |             syncBuiltinESMExports();
  776 |           });
  777 |         }
  778 |         return client;
  779 |       };
  780 |       app = await launchClient('');
  781 |       if (calendar) {
  782 |         await app.evaluate((_, offset) => {
  783 |           const realNow = Date.now.bind(Date);
  784 |           (globalThis as any).dasworkCalendarRealNow = realNow;
  785 |           Date.now = () => realNow() + offset;
  786 |         }, deployment.calendar!.offsetMs);
  787 |         proof.desktopClockScope = 'MAIN_DATE_NOW_ONLY_TEST_INPUT';
  788 |       }
  789 |       const page = await app.firstWindow();
  790 |       await page.getByLabel('账号', { exact: true }).fill('native.employee');
  791 |       await page.getByLabel('密码', { exact: true }).fill(password);
  792 |       await page.getByRole('button', { name: '登录', exact: true }).click();
  793 |       await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  794 |       await expect
  795 |         .poll(
  796 |           async () => {
  797 |             const state = (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state
  798 |               .modelCredential;
  799 |             proof.credential = { state: state?.state, reasonCode: state?.reasonCode };
  800 |             return state?.state;
  801 |           },
  802 |           { timeout: 30_000 }
  803 |         )
  804 |         .toBe('READY');
  805 |       const issued = JSON.parse(
  806 |         await deployment.sql(
  807 |           "select row_to_json(x) from (select count(*) as count,min((specification->>'durationSeconds')::bigint) as duration from enterprise_ai_session_key) x"
  808 |         )
  809 |       );
  810 |       expect(issued).toEqual({ count: 1, duration: faults ? 90 : 86400 });
  811 |       proof.sessionKey = issued;
  812 |       const nativeLifetime = Number(
  813 |         await deployment.nativeSql('select max(extract(epoch from (expires-now()))) from "LiteLLM_VerificationToken"')
  814 |       );
  815 |       expect(nativeLifetime).toBeGreaterThan(faults ? 80 : 86100);
  816 |       expect(nativeLifetime).toBeLessThanOrEqual(faults ? 90 : 86400);
  817 |       proof.nativeKeyRemainingSeconds = nativeLifetime;
  818 |       checkpoint('actual-desktop-login-native-key-ready');
  819 |       if (mcpTools) {
  820 |         proof.mcpTools = { accepted: false, ...await prepareNativeMcpTools(page, root) };
  821 |         checkpoint('manual-mcp-configured-through-existing-preload-main-api-before-thread-creation');
  822 |       }
  823 |       const beforeKeys = await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"');
  824 |       await page.evaluate(
  825 |         async sourceRoot => {
  826 |           await (window as any).desktopApp.projects.createLocalProject({
  827 |             name: '原生会话验收',
  828 |             sourceRoots: [sourceRoot]
  829 |           });
  830 |         },
  831 |         join(root, 'workspace')
  832 |       );
  833 |       await page.locator('[data-slot="model-selector-trigger"]').click();
  834 |       await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  835 |       await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  836 |       await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  837 |       await page.getByRole('button', { name: '发送消息', exact: true }).click();
> 838 |       await expect(page.getByText('session-chain-ok', { exact: true }).last()).toBeVisible({ timeout: 90_000 });
      |                                                                                ^ Error: expect(locator).toBeVisible() failed
  839 |       expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe(beforeKeys);
  840 |       const logs = await deployment.compose(['logs', '--no-color', 'native-management']);
  841 |       proof.syntheticCalls = (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  842 |       expect(proof.syntheticCalls).toBeGreaterThanOrEqual(2); // explicit health and actual chat
  843 |       for (const table of [
  844 |         'enterprise_ai_execution_instance',
  845 |         'enterprise_ai_task',
  846 |         'enterprise_ai_generation',
  847 |         'enterprise_ai_binding',
  848 |         'enterprise_ai_binding_lease',
  849 |         'enterprise_ai_native_credential'
  850 |       ])
  851 |         expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  852 |       proof.positiveInferenceAccepted = true;
  853 |       checkpoint('actual-renderer-native-response-and-zero-legacy-writes');
  854 |       if (stopIsolation) {
  855 |         proof.stopIsolation = { accepted: false };
  856 |         await verifyNativeStopIsolation({ page, deployment, checkpoint, proof: proof.stopIsolation,
  857 |           diagnostics: () => proof.nativeDesktopDiagnostics ?? [],
  858 |           restart: async () => {
  859 |             await app!.close();
  860 |             clients.splice(clients.indexOf(app!), 1);
  861 |             app = await launchClient('');
  862 |             return app.firstWindow();
  863 |           } });
  864 |       }
  865 |       if (mcpTools) {
  866 |         await verifyNativeMcpTools({ page, root, deployment, checkpoint, proof: proof.mcpTools,
  867 |           diagnostics: () => proof.nativeDesktopDiagnostics ?? [],
  868 |           restart: async () => {
  869 |             await app!.close();
  870 |             clients.splice(clients.indexOf(app!), 1);
  871 |             app = await launchClient('');
  872 |             return app.firstWindow();
  873 |           } });
  874 |       }
  875 |       if (nativeProfile) {
  876 |         proof.nativeProfile = { accepted: false };
  877 |         await verifyNativeProfileSession({ page, deployment: deployment as NativeProfileDeployment,
  878 |           checkpoint, proof: proof.nativeProfile });
  879 |       }
  880 |       if (coldHistory) {
  881 |         proof.coldHistory = { accepted: false };
  882 |         await verifyNativeColdHistory({ page, deployment, checkpoint, proof: proof.coldHistory,
  883 |           restart: async () => {
  884 |             await app!.close();
  885 |             clients.splice(clients.indexOf(app!), 1);
  886 |             app = await launchClient('');
  887 |             return app.firstWindow();
  888 |           }
  889 |         });
  890 |       }
  891 |       if (nativeMulti) {
  892 |         proof.nativeMulti = { accepted: false };
  893 |         await verifyNativeMultiCache({ page, deployment, native, departmentId: department.id, checkpoint, proof: proof.nativeMulti });
  894 |       }
  895 |       if (modelControls) {
  896 |         proof.modelControls = { accepted: false };
  897 |         await verifyNativeModelControls({
  898 |           page, managementPage, deployment, admin, native, primary, secondary: secondary!, checkpoint,
  899 |           proof: proof.modelControls,
  900 |           catalog: async () => {
  901 |             await page.evaluate(() => (window as any).desktopApp.codex.listModels());
  902 |             return app!.evaluate(() => (globalThis as any).nativeModelControlsCatalogObservations.at(-1));
  903 |           }
  904 |         });
  905 |       }
  906 |       if (providerRecovery) {
  907 |         proof.providerRecovery = { accepted: false };
  908 |         await verifyNativeProviderRecovery({
  909 |           page, managementPage, deployment, admin, native, providerId: provider.id,
  910 |           primary, secondary: secondary!, checkpoint, proof: proof.providerRecovery,
  911 |           onGate: id => { activeGate = id; }
  912 |         });
  913 |       }
  914 |       if (compaction) {
  915 |         proof.compaction = { accepted: false, testOnlyAutoCompactTokenLimit: 100000 };
  916 |         await verifyNativeCompaction({
  917 |           page, deployment, checkpoint, proof: proof.compaction,
  918 |           diagnostics: () => proof.nativeDesktopDiagnostics,
  919 |           restart: async () => {
  920 |             await app!.close();
  921 |             clients.splice(clients.indexOf(app!), 1);
  922 |             app = await launchClient('');
  923 |             return app.firstWindow();
  924 |           }
  925 |         });
  926 |       }
  927 |       if (hostTools) {
  928 |         proof.hostTools = { accepted: false };
  929 |         await verifyNativeHostTools({
  930 |           page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.hostTools,
  931 |           diagnostics: () => proof.nativeDesktopDiagnostics,
  932 |           restart: async () => {
  933 |             await app!.close();
  934 |             clients.splice(clients.indexOf(app!), 1);
  935 |             app = await launchClient('');
  936 |             return app.firstWindow();
  937 |           }
  938 |         });
```
# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> employee login delivers one native 24-hour Key and actual Desktop chat uses native authentication and session Hook
- Location: tests/e2e/desktop-native-session.spec.ts:15:1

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
      - button "Reply with session-chain-ok.": Reply with session-chain-ok. 2026/11/1 10:23:53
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
  236 |     );
  237 |     expect(version.stdout.trim()).toBe('codex-cli ' + manifest.schemaGenerator.version);
  238 |     proof.appServerVersion = version.stdout.trim();
  239 |     const nativeRequire = createRequire(join(desktop, 'node_modules/@openai/codex/bin/codex.js'));
  240 |     const triples: Record<string, [string, string]> = {
  241 |       'darwin-arm64': ['darwin-arm64', 'aarch64-apple-darwin'],
  242 |       'darwin-x64': ['darwin-x64', 'x86_64-apple-darwin'],
  243 |       'linux-arm64': ['linux-arm64', 'aarch64-unknown-linux-musl'],
  244 |       'linux-x64': ['linux-x64', 'x86_64-unknown-linux-musl']
  245 |     };
  246 |     const target = triples[process.platform + '-' + process.arch];
  247 |     if (!target) throw new Error('Owned POSIX native fixture platform unavailable');
  248 |     const nativeBinary = await realpath(
  249 |       join(
  250 |         dirname(nativeRequire.resolve('@openai/codex-' + target[0] + '/package.json')),
  251 |         'vendor',
  252 |         target[1],
  253 |         'bin/codex'
  254 |       )
  255 |     );
  256 |     proof.appServerBinarySha256 = createHash('sha256')
  257 |       .update(await readFile(nativeBinary))
  258 |       .digest('hex');
  259 |     const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
  260 |     const launcher = join(root, 'native-app-server');
  261 |     const ca = join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'ca.crt');
  262 |     await writeFile(
  263 |       launcher,
  264 |       '#!/bin/sh\nif [ "$1" = "--version" ]; then exec ' +
  265 |         quote(nativeBinary) +
  266 |         ' --version; fi\nprintf \'%s\\n\' "$$" >> ' +
  267 |         quote(join(root, 'native-pids')) +
  268 |         '\nSSL_CERT_FILE=' +
  269 |         quote(ca) +
  270 |         ' exec ' +
  271 |         quote(nativeBinary) +
  272 |         ' app-server "$@"\n',
  273 |       { mode: 0o700 }
  274 |     );
  275 |     await chmod(launcher, 0o700);
  276 |     await Promise.all(['profile', 'codex', 'documents', 'workspace'].map(name => mkdir(join(root, name))));
  277 |     const env = Object.fromEntries(
  278 |       Object.entries({
  279 |         ...process.env,
  280 |         CODEX_APP_SERVER_BIN: launcher,
  281 |         PATH: join(desktop, 'node_modules/.bin') + delimiter + process.env.PATH,
  282 |         CODEX_HOME: join(root, 'codex'),
  283 |         CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
  284 |         DASWORK_ENTERPRISE_API_BASE_URL: deployment.backendURL,
  285 |         DASWORK_E2E_USER_DATA_DIR: join(root, 'profile'),
  286 |         DASWORK_E2E_DOCUMENTS_DIR: join(root, 'documents'),
  287 |         SSL_CERT_FILE: join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'ca.crt')
  288 |       }).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  289 |     );
  290 |     app = await _electron.launch({ executablePath, args: ['.'], cwd: desktop, env });
  291 |     const page = await app.firstWindow();
  292 |     await page.getByLabel('账号', { exact: true }).fill('native.employee');
  293 |     await page.getByLabel('密码', { exact: true }).fill(password);
  294 |     await page.getByRole('button', { name: '登录', exact: true }).click();
  295 |     await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  296 |     await expect
  297 |       .poll(
  298 |         async () => {
  299 |           const state = (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state
  300 |             .modelCredential;
  301 |           proof.credential = { state: state?.state, reasonCode: state?.reasonCode };
  302 |           return state?.state;
  303 |         },
  304 |         { timeout: 30_000 }
  305 |       )
  306 |       .toBe('READY');
  307 |     const issued = JSON.parse(
  308 |       await deployment.sql(
  309 |         "select row_to_json(x) from (select count(*) as count,min((specification->>'durationSeconds')::bigint) as duration from enterprise_ai_session_key) x"
  310 |       )
  311 |     );
  312 |     expect(issued).toEqual({ count: 1, duration: 86400 });
  313 |     proof.sessionKey = issued;
  314 |     const nativeLifetime = Number(
  315 |       await deployment.nativeSql('select max(extract(epoch from (expires-now()))) from "LiteLLM_VerificationToken"')
  316 |     );
  317 |     expect(nativeLifetime).toBeGreaterThan(86100);
  318 |     expect(nativeLifetime).toBeLessThanOrEqual(86400);
  319 |     proof.nativeKeyRemainingSeconds = nativeLifetime;
  320 |     checkpoint('actual-desktop-login-native-key-ready');
  321 |     const beforeKeys = await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"');
  322 |     await page.evaluate(
  323 |       async sourceRoot => {
  324 |         await (window as any).desktopApp.projects.createLocalProject({
  325 |           name: '原生会话验收',
  326 |           sourceRoots: [sourceRoot]
  327 |         });
  328 |       },
  329 |       join(root, 'workspace')
  330 |     );
  331 |     await page.locator('[data-slot="model-selector-trigger"]').click();
  332 |     await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  333 |     await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  334 |     await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  335 |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
> 336 |     await expect(page.getByText('session-chain-ok', { exact: true }).last()).toBeVisible({ timeout: 90_000 });
      |                                                                              ^ Error: expect(locator).toBeVisible() failed
  337 |     expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe(beforeKeys);
  338 |     const logs = await deployment.compose(['logs', '--no-color', 'native-management']);
  339 |     proof.syntheticCalls = (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  340 |     expect(proof.syntheticCalls).toBeGreaterThanOrEqual(2); // explicit health and actual chat
  341 |     for (const table of [
  342 |       'enterprise_ai_execution_instance',
  343 |       'enterprise_ai_task',
  344 |       'enterprise_ai_generation',
  345 |       'enterprise_ai_binding',
  346 |       'enterprise_ai_binding_lease',
  347 |       'enterprise_ai_native_credential'
  348 |     ])
  349 |       expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  350 |     proof.positiveInferenceAccepted = true;
  351 |     checkpoint('actual-renderer-native-response-and-zero-legacy-writes');
  352 |   } finally {
  353 |     if (app) await app.close();
  354 |     if (!proof.positiveInferenceAccepted) {
  355 |       const backendLog = await deployment.compose(['logs', '--no-color', 'backend']).catch(() => '');
  356 |       // Exception classes and Java stack locations only; no messages, request bodies or server configuration.
  357 |       proof.backendFailureFrames = [...backendLog.matchAll(/(?:at\s+[\w.$<>]+\([^)]*\.java:\d+\)|[\w.]+(?:Exception|Error)(?=:|\s*$))/gm)].map(match => match[0]).slice(-120);
  358 |     }
  359 |     const pids = (await readFile(join(root, 'native-pids'), 'utf8').catch(() => ''))
  360 |       .trim()
  361 |       .split(/\s+/)
  362 |       .filter(Boolean)
  363 |       .map(Number);
  364 |     const living = () =>
  365 |       pids.filter(pid => {
  366 |         try {
  367 |           process.kill(pid, 0);
  368 |           return true;
  369 |         } catch (error) {
  370 |           if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
  371 |           throw error;
  372 |         }
  373 |       });
  374 |     if (pids.length) await expect.poll(() => living().length, { timeout: 10_000 }).toBe(0);
  375 |     proof.appServerProcessesExited = pids.length ? true : null;
  376 |     await writeFile(testInfo.outputPath('native-session-chain-proof.json'), JSON.stringify(proof, null, 2) + '\n');
  377 |     await rm(root, { recursive: true, force: true });
  378 |   }
  379 | });
  380 | 
```
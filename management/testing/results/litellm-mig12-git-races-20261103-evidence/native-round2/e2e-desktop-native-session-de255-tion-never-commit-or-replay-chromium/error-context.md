# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop Git before-send and completed-native cancellation never commit or replay
- Location: tests/e2e/desktop-native-session.spec.ts:55:1

# Error details

```
Error: page.evaluate: Error: Error invoking remote method 'git:read-commit-message': JsonRpcError: thread not loaded: 01a19dfa-2a3b-7ae3-bcc2-1e026a8eaa01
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
          - button "历史日志" [ref=f1e28]
        - menuitem [ref=f1e33] [cursor=pointer]:
          - button "appstore 模型与 Provider" [ref=f1e35]:
            - generic [ref=f1e36]:
              - img "appstore" [ref=f1e38]
              - generic [ref=f1e41]: 模型与 Provider
        - menuitem [ref=f1e42] [cursor=pointer]:
          - button "原生主体初始化" [ref=f1e44]
        - menuitem [ref=f1e49] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f1e51]
        - menuitem "系统管理" [ref=f1e56] [cursor=pointer]
        - menuitem "系统监控" [ref=f1e62] [cursor=pointer]
        - menuitem "系统工具" [ref=f1e68] [cursor=pointer]
        - menuitem "测试菜单" [ref=f1e74] [cursor=pointer]
        - menuitem [ref=f1e80] [cursor=pointer]:
          - button "AI会话" [ref=f1e82]
        - menuitem [ref=f1e87] [cursor=pointer]:
          - button "PLUS官网" [ref=f1e89]
      - generic [ref=f1e94] [cursor=pointer]
  - generic [ref=f1e97]:
    - banner [ref=f1e98]
    - banner [ref=f1e99]:
      - generic [ref=f1e100]:
        - generic [ref=f1e102]:
          - img "logo" [ref=f1e103]
          - generic [ref=f1e104]: DasWork
        - generic [ref=f1e108]:
          - button "搜索菜单" [ref=f1e110] [cursor=pointer]:
            - img "search" [ref=f1e112]
          - button [ref=f1e117] [cursor=pointer]:
            - img "bell" [ref=f1e119]
          - button "查询操作" [ref=f1e123] [cursor=pointer]
          - button "Gitee" [ref=f1e126] [cursor=pointer]:
            - img "github" [ref=f1e128]
          - button "文档" [ref=f1e132] [cursor=pointer]:
            - img "question-circle" [ref=f1e134]
          - button "全屏" [ref=f1e139] [cursor=pointer]:
            - img "fullscreen" [ref=f1e141]
          - button "语言" [ref=f1e145] [cursor=pointer]:
            - img "global" [ref=f1e147]
          - button "布局大小" [ref=f1e151] [cursor=pointer]:
            - img "column-height" [ref=f1e153]
          - button "布局设置" [ref=f1e157] [cursor=pointer]:
            - img "setting" [ref=f1e159]
          - generic [ref=f1e162] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f1e167]:
      - generic [ref=f1e168]:
        - generic [ref=f1e169]:
          - button "首页" [ref=f1e170] [cursor=pointer]
          - button "appstore 模型与 Provider close" [ref=f1e174] [cursor=pointer]:
            - img "appstore" [ref=f1e176]
            - generic [ref=f1e179]: 模型与 Provider
            - img "close" [ref=f1e180]
        - button [ref=f1e183] [cursor=pointer]:
          - img "down" [ref=f1e185]
        - button "reload 刷新" [ref=f1e188] [cursor=pointer]:
          - img "reload" [ref=f1e190]
          - generic [ref=f1e193]: 刷新
      - main [ref=f1e195]:
        - generic [ref=f1e196]:
          - generic [ref=f1e198]:
            - generic [ref=f1e199]: 模型与 Provider
            - button "重新读取" [ref=f1e201] [cursor=pointer]
          - generic [ref=f1e203]:
            - generic [ref=f1e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-02T20:35:37.014795632Z
            - alert [ref=f1e205]:
              - generic [ref=f1e206]:
                - generic [ref=f1e207]: 当前可管理配置草稿和持久凭据
                - generic [ref=f1e208]: 在线资格尚未接入
            - generic [ref=f1e209]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f1e210]:
          - generic [ref=f1e212]:
            - generic [ref=f1e213]: Provider 详情
            - button "返回列表" [ref=f1e215] [cursor=pointer]
          - generic [ref=f1e217]:
            - table [ref=f1e220]:
              - rowgroup [ref=f1e221]:
                - row [ref=f1e222]:
                  - rowheader "名称" [ref=f1e223]
                  - cell "会话整链本地来源" [ref=f1e224]
                  - rowheader "ID" [ref=f1e225]
                  - cell "2117354520435539968" [ref=f1e226]
                - row [ref=f1e227]:
                  - rowheader "状态" [ref=f1e228]
                  - cell "已启用" [ref=f1e229]
                  - rowheader "当前版本" [ref=f1e230]
                  - cell "2" [ref=f1e231]
                - row [ref=f1e232]:
                  - rowheader "协议" [ref=f1e233]
                  - cell "OpenAI Chat Completions 草稿" [ref=f1e234]
                  - rowheader "当前配置版本" [ref=f1e235]
                  - cell "1" [ref=f1e236]
                - row [ref=f1e237]:
                  - rowheader "服务地址" [ref=f1e238]
                  - cell "https://api.provider.test/v1" [ref=f1e239]
                  - rowheader "凭据状态" [ref=f1e240]
                  - cell "曾收到原生保存回执；当前值及模型可用性待检查" [ref=f1e241]
                - row [ref=f1e242]:
                  - rowheader "凭据更新时间" [ref=f1e243]
                  - cell "2026-11-02T20:33:51.288990Z" [ref=f1e244]
                  - rowheader "已配置字段" [ref=f1e245]
                  - cell "apiKey" [ref=f1e246]
            - generic [ref=f1e247]: 更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
            - generic [ref=f1e248]:
              - button "编辑配置" [ref=f1e250] [cursor=pointer]
              - button "启用 Provider" [disabled] [ref=f1e253]
              - button "停用 Provider" [ref=f1e255] [cursor=pointer]
              - button "删除 Provider（保留历史）" [ref=f1e258] [cursor=pointer]
            - generic [ref=f1e260]:
              - tablist [ref=f1e261]:
                - generic [ref=f1e263]:
                  - tab "配置版本" [selected] [ref=f1e265] [cursor=pointer]
                  - tab "LiteLLM 凭据" [ref=f1e267] [cursor=pointer]
                  - tab "关联模型及固定绑定" [ref=f1e269] [cursor=pointer]
                  - tab "操作记录" [ref=f1e271] [cursor=pointer]
              - tabpanel "配置版本" [ref=f1e274]:
                - table [ref=f1e281]:
                  - rowgroup [ref=f1e282]:
                    - row [ref=f1e283]:
                      - columnheader "配置版本" [ref=f1e284]
                      - columnheader "协议" [ref=f1e285]
                      - columnheader "服务地址" [ref=f1e286]
                      - columnheader "创建时间" [ref=f1e287]
                  - rowgroup [ref=f1e288]:
                    - row [ref=f1e289]:
                      - cell "1" [ref=f1e290]
                      - cell "OPENAI_CHAT_COMPLETIONS_V1" [ref=f1e291]
                      - cell "https://api.provider.test/v1" [ref=f1e292]
                      - cell "2026-11-02T20:33:50.869068Z" [ref=f1e293]
                - generic [ref=f1e294]:
                  - list [ref=f1e296]:
                    - listitem [ref=f1e297]: 共 1 条
                    - listitem "上一页" [ref=f1e298]:
                      - button [disabled] [ref=f1e299]:
                        - img "left" [ref=f1e300]
                    - listitem "1" [ref=f1e303] [cursor=pointer]
                    - listitem "下一页" [ref=f1e305]:
                      - button [disabled] [ref=f1e306]:
                        - img "right" [ref=f1e307]
                    - listitem [ref=f1e310]:
                      - generic [ref=f1e311]:
                        - generic "20 条/页" [ref=f1e312]:
                          - text: 20 条/页
                          - combobox "页码" [ref=f1e313]
                        - img "down" [ref=f1e315]
                  - generic [ref=f1e318]: 截至 2026-11-02T20:35:37.234595095Z
```

# Test source

```ts
  1   | import { expect, type Page } from '@playwright/test';
  2   | import { execFile } from 'node:child_process';
  3   | import { randomUUID } from 'node:crypto';
  4   | import { readFile, realpath, writeFile } from 'node:fs/promises';
  5   | import { join } from 'node:path';
  6   | import { promisify } from 'node:util';
  7   | import { openNativeGitDialog } from './native-git-session.js';
  8   | import type { NativeSessionDeployment } from './native-session.js';
  9   | 
  10  | const run = promisify(execFile);
  11  | type Original = { requestId: string; status: string; message?: string;
  12  |   credentialCleanupState: string | null; localCacheState?: string | null };
  13  | 
  14  | /** Pause only original RPC packets around real native execution; no synthetic protocol responses. */
  15  | export async function verifyNativeGitRaces({
  16  |   page: initialPage, workspace: sourceWorkspace, deployment, gateRoot, restart, checkpoint, proof
  17  | }: {
  18  |   page: Page;
  19  |   workspace: string;
  20  |   deployment: NativeSessionDeployment;
  21  |   restart(): Promise<Page>;
  22  |   gateRoot: string;
  23  |   checkpoint(name: string): void;
  24  |   proof: Record<string, any>;
  25  | }) {
  26  |   let page = initialPage;
  27  |   const workspace = await realpath(sourceWorkspace);
  28  |   const target = { conversationId: 'native-git-race-original', hostId: 'local', cwd: workspace, gitRoot: workspace };
  29  |   const git = async (...args: string[]) => (await run('git', args, { cwd: workspace, timeout: 30_000,
  30  |     env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
  31  |       GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' } })).stdout.trim();
  32  |   const calls = async () => ((await deployment.compose(['logs', '--no-color', 'native-management']))
  33  |     .match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  34  |   // Identity, secret fingerprints and both deadlines are compared only in memory, never emitted.
  35  |   const keys = async () => ({
  36  |     business: await deployment.sql(`select coalesce(json_agg(x order by x.ref),'[]'::json) from (
  37  |       select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
  38  |       from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`),
  39  |     native: await deployment.nativeSql(`select coalesce(json_agg(x order by x.token),'[]'::json) from (
  40  |       select token,expires,user_id,team_id,models from "LiteLLM_VerificationToken") x`)
  41  |   });
  42  |   const initialKeys = await keys();
  43  |   const head = await git('rev-parse', 'HEAD');
  44  |   await writeFile(join(workspace, 'notes.txt'), 'changes must survive before-send and completed-native cancellation\n');
  45  |   const unchanged = async () => {
  46  |     expect(await git('rev-parse', 'HEAD')).toBe(head);
  47  |     expect(await git('diff', '--cached', '--name-only')).toBe('');
  48  |     expect(await git('diff', '--name-only')).toBe('notes.txt');
  49  |     expect(await keys()).toEqual(initialKeys);
  50  |   };
  51  |   const list = (): Promise<Original[]> => page.evaluate(value =>
  52  |     (window as any).desktopApp.git.listCommitMessages({ target: value }), target);
> 53  |   const read = (requestId: string): Promise<Original> => page.evaluate(value =>
      |                                                               ^ Error: page.evaluate: Error: Error invoking remote method 'git:read-commit-message': JsonRpcError: thread not loaded: 01a19dfa-2a3b-7ae3-bcc2-1e026a8eaa01
  54  |     (window as any).desktopApp.git.readCommitMessage(value), { target, requestId });
  55  |   const originalIds: string[] = [];
  56  |   const marker = async (id: string, suffix: string) => {
  57  |     try { return JSON.parse(await readFile(join(gateRoot, id + suffix), 'utf8')); }
  58  |     catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError) return null; throw error; }
  59  |   };
  60  |   for (const mode of ['before-turn', 'terminal'] as const) {
  61  |     const beforeCalls = await calls();
  62  |     const id = randomUUID();
  63  |     await writeFile(join(gateRoot, 'arm.json'), JSON.stringify({ id, mode }), { mode: 0o600 });
  64  |     try {
  65  |       const dialog = await openNativeGitDialog(page);
  66  |       await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
  67  |       await dialog.locator('[data-action="commit"]').click();
  68  |       await expect.poll(() => marker(id, '.arrived'), { timeout: 60_000 }).not.toBeNull();
  69  |       const arrived = await marker(id, '.arrived');
  70  |       const barrier = { id, arrived, settled: null as unknown };
  71  |       (proof.rpcBarriers ??= []).push(barrier);
  72  |       expect(arrived).toMatchObject({ mode, method: mode === 'before-turn' ? 'turn/start' : 'turn/completed',
  73  |         terminalStatus: mode === 'terminal' ? 'completed' : null });
  74  |       const records = await list();
  75  |       expect(records).toHaveLength(originalIds.length + 1);
  76  |       const requestId = records[0].requestId;
  77  |       expect(originalIds).not.toContain(requestId);
  78  |       originalIds.unshift(requestId);
  79  |       expect(records[0].status).toBe('generating');
  80  |       expect(await calls()).toBe(beforeCalls + Number(mode === 'terminal'));
  81  |       checkpoint('git-' + mode + '-actual-rpc-held-before-main-completion');
  82  |       await dialog.getByRole('button', { name: '取消生成', exact: true }).click();
  83  |       await expect(dialog.getByLabel('提交信息', { exact: true })).toBeEnabled({ timeout: 45_000 });
  84  |       await expect.poll(() => marker(id, '.settled'), { timeout: 20_000 }).not.toBeNull();
  85  |       const settled = await marker(id, '.settled');
  86  |       barrier.settled = settled;
  87  |       expect(settled.reason).toBe('TRANSPORT_CLOSED_WITHOUT_FORWARDING');
  88  |       await expect.poll(async () => (await list())[0].localCacheState, { timeout: 20_000 }).toBe('CLEARED');
  89  |       const original = await read(requestId);
  90  |       expect(original).toMatchObject({ requestId, status: 'cancel-requested', credentialCleanupState: null });
  91  |       expect(original.message).toBe(mode === 'terminal' ? 'session-chain-ok' : undefined);
  92  |       await dialog.getByRole('button', { name: '查询原结果', exact: true }).click();
  93  |       await expect(dialog.getByRole('button', { name: '查询原结果', exact: true })).toBeEnabled();
  94  |       await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
  95  |       if (mode === 'terminal') {
  96  |         await expect(dialog).toContainText('session-chain-ok');
  97  |         await dialog.getByRole('button', { name: '填入提交信息', exact: true }).click();
  98  |         await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('session-chain-ok');
  99  |       } else await expect(dialog.getByRole('button', { name: '填入提交信息', exact: true })).toHaveCount(0);
  100 |       await unchanged();
  101 |       expect(await calls()).toBe(beforeCalls + Number(mode === 'terminal'));
  102 |       await page.keyboard.press('Escape');
  103 |       await expect(dialog).toHaveCount(0);
  104 |       (proof.originals ??= []).push({ mode, requestId, status: original.status,
  105 |         localCacheState: original.localCacheState, credentialCleanupState: original.credentialCleanupState,
  106 |         nativeTerminalCompleted: mode === 'terminal', originalMessageRecovered: !!original.message,
  107 |         heldPacketNotForwarded: true, syntheticModelCalls: Number(mode === 'terminal'), automaticReplayCalls: 0 });
  108 |       checkpoint('git-' + mode + '-cancelled-without-staging-or-commit-and-original-retained');
  109 |     } finally {
  110 |       await writeFile(join(gateRoot, id + '.release'), '', { mode: 0o600 });
  111 |     }
  112 |   }
  113 |   const queryCalls = await calls();
  114 |   const queryOriginals = async (stage: string) => {
  115 |     expect((await list()).map(record => record.requestId)).toEqual(originalIds);
  116 |     for (const original of proof.originals) {
  117 |       const current = await read(original.requestId);
  118 |       expect(current).toMatchObject({ requestId: original.requestId, status: original.status,
  119 |         credentialCleanupState: null });
  120 |       expect(current.message).toBe(original.mode === 'terminal' ? 'session-chain-ok' : undefined);
  121 |     }
  122 |     const dialog = await openNativeGitDialog(page);
  123 |     await dialog.getByRole('button', { name: '查询原结果', exact: true }).click();
  124 |     await expect(dialog.getByRole('button', { name: '查询原结果', exact: true })).toBeEnabled();
  125 |     await expect(dialog).toContainText('session-chain-ok');
  126 |     await expect(dialog.getByRole('button', { name: '填入提交信息', exact: true })).toBeEnabled();
  127 |     await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
  128 |     await page.keyboard.press('Escape');
  129 |     await expect(dialog).toHaveCount(0);
  130 |     await unchanged();
  131 |     expect(await calls()).toBe(queryCalls);
  132 |     (proof.originalQueryStages ??= []).push(stage);
  133 |     checkpoint('git-race-originals-read-without-model-or-git-effects-' + stage);
  134 |   };
  135 |   await queryOriginals('live');
  136 |   await page.reload();
  137 |   await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  138 |   await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  139 |   await queryOriginals('renderer-reload');
  140 |   page = await restart();
  141 |   await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  142 |   await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  143 |   await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  144 |   await queryOriginals('cold-main-restart');
  145 |   await page.locator('[data-slot="model-selector-trigger"]').last().click();
  146 |   await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  147 |   await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  148 |   await page.getByRole('button', { name: '发送消息', exact: true }).click();
  149 |   await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 90_000 });
  150 |   expect(await calls()).toBe(queryCalls + 1);
  151 |   await unchanged();
  152 |   for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
  153 |     'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
```
# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop one-shot Git cancellation, lifecycle, timeout and app-server crash never commit or replay
- Location: tests/e2e/desktop-native-session.spec.ts:103:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false

Call Log:
- Timeout 45000ms exceeded while waiting on the predicate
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
            - generic [ref=f1e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-04T15:13:05.971608603Z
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
                  - cell "2117997536809263104" [ref=f1e226]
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
                  - cell "2026-11-04T15:08:58.399050Z" [ref=f1e244]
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
                      - cell "2026-11-04T15:08:57.917057Z" [ref=f1e293]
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
                  - generic [ref=f1e318]: 截至 2026-11-04T15:13:06.393704444Z
```

# Test source

```ts
  1   | import { expect, type Page } from '@playwright/test';
  2   | import { execFile } from 'node:child_process';
  3   | import { realpath, writeFile } from 'node:fs/promises';
  4   | import { join } from 'node:path';
  5   | import { promisify } from 'node:util';
  6   | import { openNativeGitDialog } from './native-git-session.js';
  7   | import type { NativeSessionDeployment } from './native-session.js';
  8   | 
  9   | const run = promisify(execFile);
  10  | /** Actual partial response, actual Stop or owned app-server crash; no forged workflow state. */
  11  | export async function verifyNativeGitFaults({
  12  |   page: initialPage, workspace: sourceWorkspace, deployment, restart, interruptAppServer, agentDeltaCount, checkpoint, proof
  13  | }: {
  14  |   page: Page;
  15  |   workspace: string;
  16  |   deployment: NativeSessionDeployment;
  17  |   restart(): Promise<Page>;
  18  |   interruptAppServer(): Promise<void>;
  19  |   agentDeltaCount(): number;
  20  |   checkpoint(name: string): void;
  21  |   proof: Record<string, any>;
  22  | }) {
  23  |   let page = initialPage;
  24  |   const workspace = await realpath(sourceWorkspace);
  25  |   const git = async (...args: string[]) => (await run('git', args, { cwd: workspace, timeout: 30_000,
  26  |     env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
  27  |       GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' } })).stdout.trim();
  28  |   const calls = async () => ((await deployment.compose(['logs', '--no-color', 'native-management']))
  29  |     .match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  30  |   // Identity, secret fingerprints and both deadlines are compared only in memory, never emitted.
  31  |   const keys = async () => ({
  32  |     business: await deployment.sql(`select coalesce(json_agg(x order by x.ref),'[]'::json) from (
  33  |       select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
  34  |       from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`),
  35  |     native: await deployment.nativeSql(`select coalesce(json_agg(x order by x.token),'[]'::json) from (
  36  |       select token,expires,user_id,team_id,models from "LiteLLM_VerificationToken") x`)
  37  |   });
  38  |   const initialKeys = await keys();
  39  |   const head = await git('rev-parse', 'HEAD');
  40  |   await writeFile(join(workspace, 'notes.txt'), 'changes must survive cancelled and unknown generation\n');
  41  |   const unchanged = async () => {
  42  |     expect(await git('rev-parse', 'HEAD')).toBe(head);
  43  |     expect(await git('diff', '--cached', '--name-only')).toBe('');
  44  |     expect(await git('diff', '--name-only')).toBe('notes.txt');
  45  |     expect(await keys()).toEqual(initialKeys);
  46  |   };
  47  |   const modes = ['cancel-partial', 'dismiss-partial', 'reload-partial', 'timeout-partial', 'crash-partial'] as const;
  48  |   for (const mode of modes) {
  49  |     const beforeCalls = await calls();
  50  |     const beforeDeltas = agentDeltaCount();
  51  |     const gate = await deployment.armGitStreamGate();
  52  |     try {
  53  |       const dialog = await openNativeGitDialog(page);
  54  |       await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
  55  |       await dialog.locator('[data-action="commit"]').click();
> 56  |       await expect.poll(() => deployment.gitPartialStreamArrived(gate), { timeout: 45_000 }).toBe(true);
      |                                                                                              ^ Error: expect(received).toBe(expected) // Object.is equality
  57  |       await expect.poll(agentDeltaCount, { timeout: 45_000 }).toBeGreaterThan(beforeDeltas);
  58  |       checkpoint('git-' + mode + '-actual-agent-delta-before-terminal');
  59  |       if (mode === 'cancel-partial') {
  60  |         await dialog.getByRole('button', { name: '取消生成', exact: true }).click();
  61  |       } else if (mode === 'dismiss-partial') {
  62  |         await page.keyboard.press('Escape');
  63  |         await expect(dialog).toHaveCount(0);
  64  |       } else if (mode === 'reload-partial') {
  65  |         await page.reload();
  66  |         await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  67  |         await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1);
  68  |         await page.locator('[data-slot="model-selector-trigger"]').last().click();
  69  |         await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  70  |       } else if (mode === 'crash-partial') {
  71  |         await interruptAppServer();
  72  |       }
  73  |       if (mode !== 'dismiss-partial' && mode !== 'reload-partial') {
  74  |         await expect(dialog.getByLabel('提交信息', { exact: true })).toBeEnabled({ timeout: 45_000 });
  75  |         await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
  76  |         await expect(dialog.getByRole('alert')).toContainText(mode === 'timeout-partial' ? '超时' : /取消|未完成/);
  77  |       }
  78  |       await deployment.releaseGitStreamGate(gate);
  79  |       // Existing model work may already be billable. Only automatic new calls/replay are excluded.
  80  |       expect(await calls()).toBe(beforeCalls + 1);
  81  |       await expect(dialog.getByRole('button', { name: '查询原结果', exact: true })).toHaveCount(0);
  82  |       await unchanged();
  83  |       await page.keyboard.press('Escape');
  84  |       await expect(dialog).toHaveCount(0);
  85  |       (proof.failures ??= []).push({ mode, actualPartialAgentDelta: true,
  86  |         partialSubjectUsed: false, automaticReplayCalls: 0 });
  87  |       checkpoint('git-' + mode + '-ends-without-staging-or-commit');
  88  |     } finally {
  89  |       await deployment.releaseGitStreamGate(gate);
  90  |     }
  91  |   }
  92  |   const queryCalls = await calls();
  93  |   const reopen = async (stage: string) => {
  94  |     const dialog = await openNativeGitDialog(page);
  95  |     await expect(dialog.getByRole('button', { name: '查询原结果', exact: true })).toHaveCount(0);
  96  |     await expect(dialog.getByRole('button', { name: '填入提交信息', exact: true })).toHaveCount(0);
  97  |     await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
  98  |     await page.keyboard.press('Escape');
  99  |     await expect(dialog).toHaveCount(0);
  100 |     await unchanged();
  101 |     expect(await calls()).toBe(queryCalls);
  102 |     checkpoint('git-no-recovery-or-replay-' + stage);
  103 |   };
  104 |   await reopen('live');
  105 |   await page.reload();
  106 |   await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  107 |   await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  108 |   await reopen('renderer-reload');
  109 |   page = await restart();
  110 |   await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  111 |   await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  112 |   await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  113 |   await reopen('cold-main-restart');
  114 |   await page.locator('[data-slot="model-selector-trigger"]').last().click();
  115 |   await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  116 |   await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  117 |   await page.getByRole('button', { name: '发送消息', exact: true }).click();
  118 |   await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 90_000 });
  119 |   expect(await calls()).toBe(queryCalls + 1);
  120 |   await unchanged();
  121 |   for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
  122 |     'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
  123 |     expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  124 |   proof.accepted = true;
  125 |   proof.syntheticGitCalls = modes.length;
  126 |   proof.actualChatAfterRestartCalls = 1;
  127 |   proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  128 |   proof.legacyExecutionWrites = 0;
  129 |   proof.currency = 'UNVERIFIED';
  130 |   proof.formalAcceptance = false;
  131 |   checkpoint('git-faults-preserve-shared-key-for-actual-chat-after-cold-restart');
  132 | }
  133 | 
```
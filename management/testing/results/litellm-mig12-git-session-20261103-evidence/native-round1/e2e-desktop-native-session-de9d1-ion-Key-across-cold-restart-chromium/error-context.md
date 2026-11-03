# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop Git generation and original queries share the native session Key across cold restart
- Location: tests/e2e/desktop-native-session.spec.ts:50:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('[data-slot="commit-or-push-dialog"]').getByRole('button', { name: '查询原结果', exact: true })
Expected: visible
Timeout: 15000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" locator('[data-slot="commit-or-push-dialog"]').getByRole('button', { name: '查询原结果', exact: true }) with timeout 15000ms
  - waiting for locator('[data-slot="commit-or-push-dialog"]').getByRole('button', { name: '查询原结果', exact: true })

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
      - button "Reply with session-chain-ok.": Reply with session-chain-ok. 2026/11/3 03:46:15
    - region "Quick chats":
      - text: Quick chats
      - button "New quick chat"
      - text: No quick chats
  - button "最大化工作区"
  - button "打开底部工作区"
  - button "关闭工作区"
  - text: Reply with session-chain-ok.
  - button "切换置顶摘要"
  - text: Reply with session-chain-ok.
  - paragraph: session-chain-ok
  - button "复制"
  - textbox:
    - paragraph
  - text: 输入消息（@ 提及工具，/ 输入命令）
  - button "添加文件和更多"
  - button "审批类型：请求批准": 请求批准
  - alert "当前 Codex 服务不支持任务目标"
  - combobox: 本地会话整链模型
  - button "发送消息"
  - complementary:
    - button "Resize workspace"
    - region "Right workspace":
      - tablist "Workspace tabs":
        - tab "Review" [selected]
        - button "关闭Review标签页"
        - button "Open workspace tab"
      - tabpanel "Review":
        - button "选择审阅来源": 未提交
        - text: +1 -1
        - toolbar "审阅控件":
          - button "跳转到文件"
          - button "审阅选项"
          - button "刷新更改"
          - button "折叠全部文件" [pressed]
          - button "切换为并排差异视图"
          - button "隐藏文件树" [pressed]
          - button "提交或推送"
        - text: notes.txt +1 -1
        - button "复制文件路径"
        - button "收起文件差异" [expanded]
        - button "在工作区中打开文件"
        - toolbar "文件操作":
          - button "暂存未暂存文件"
        - code:
          - text: 1 1 after native Git generation later changes remain uncommitted during all original queries
          - button "还原区块 1"
          - button "暂存区块 1"
        - complementary "Review file tree":
          - separator "调整文件树宽度"
          - textbox "筛选文件":
            - /placeholder: 筛选文件...
          - tree:
            - treeitem "notes.txt" [level=1] [selected]: notes. txt M
  - region "Notifications alt+T"
  - status
- button "账户"
```

# Test source

```ts
  20  |   message?: string;
  21  |   archived: boolean | null;
  22  |   credentialCleanupState: string | null;
  23  | };
  24  | 
  25  | /** Git writes are confined to the newly created test workspace, never the source checkout. */
  26  | export async function prepareNativeGitRepository(workspace: string) {
  27  |   const path = await realpath(workspace);
  28  |   expect(basename(path)).toBe('workspace');
  29  |   expect(basename(dirname(path))).toMatch(/^daswork-native-session-desktop-/);
  30  |   expect(await readdir(path)).toEqual([]);
  31  |   await git(path, 'init', '--initial-branch=main');
  32  |   for (const [name, value] of [
  33  |     ['user.name', 'Native Git fixture'], ['user.email', 'native-git@invalid'],
  34  |     ['core.hooksPath', '/dev/null'], ['commit.gpgsign', 'false']
  35  |   ]) await git(path, 'config', name, value);
  36  |   await writeFile(join(path, 'notes.txt'), 'before native Git generation\n');
  37  |   await git(path, 'add', 'notes.txt');
  38  |   await git(path, 'commit', '-m', 'Initialize isolated native Git fixture');
  39  | }
  40  | 
  41  | /** Actual UI -> preload/Main -> app-server -> native authentication/Hook -> synthetic upstream. */
  42  | export async function verifyNativeGitSession({
  43  |   page: originalPage, workspace: sourceWorkspace, deployment, restart, checkpoint, proof
  44  | }: {
  45  |   page: Page;
  46  |   workspace: string;
  47  |   deployment: NativeSessionDeployment;
  48  |   restart(): Promise<Page>;
  49  |   checkpoint(name: string): void;
  50  |   proof: Record<string, any>;
  51  | }) {
  52  |   let page = originalPage;
  53  |   const workspace = await realpath(sourceWorkspace);
  54  |   const target = { conversationId: 'native-git-original-query', hostId: 'local', cwd: workspace, gitRoot: workspace };
  55  |   const calls = async () => ((await deployment.compose(['logs', '--no-color', 'native-management']))
  56  |     .match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  57  |   // Compare only identity and original deadlines, excluding mutable spend/delivery observations.
  58  |   const keys = async () => ({
  59  |     business: await deployment.sql(`select coalesce(json_agg(x order by x.ref),'[]'::json) from (
  60  |       select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
  61  |       from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`),
  62  |     native: await deployment.nativeSql(`select coalesce(json_agg(x order by x.token),'[]'::json) from (
  63  |       select token,expires,user_id,team_id,models from "LiteLLM_VerificationToken") x`)
  64  |   });
  65  |   const originalKeys = await keys();
  66  |   const initialHead = await git(workspace, 'rev-parse', 'HEAD');
  67  |   await writeFile(join(workspace, 'notes.txt'), 'after native Git generation\n');
  68  |   const openDialog = async () => {
  69  |     const open = page.getByRole('button', { name: '打开工作区', exact: true });
  70  |     if (await open.isVisible().catch(() => false)) await open.press('Enter');
  71  |     if (!(await page.locator('[data-slot="review-workspace"]').isVisible().catch(() => false))) {
  72  |       const tab = page.getByRole('button', { name: 'Open workspace tab', exact: true });
  73  |       if (await tab.isVisible().catch(() => false)) {
  74  |         await tab.click();
  75  |         await page.getByRole('menuitem', { name: /^Review/ }).click();
  76  |       } else {
  77  |         const review = page.getByRole('button', { name: /^审阅/ });
  78  |         if (await review.isVisible().catch(() => false)) await review.click();
  79  |       }
  80  |     }
  81  |     const trigger = page.locator('[data-slot="review-workspace"]')
  82  |       .getByRole('button', { name: '提交或推送', exact: true });
  83  |     await expect(trigger).toBeEnabled({ timeout: 20_000 });
  84  |     await trigger.click();
  85  |     const dialog = page.locator('[data-slot="commit-or-push-dialog"]');
  86  |     await expect(dialog).toBeVisible();
  87  |     return dialog;
  88  |   };
  89  |   const beforeCalls = await calls();
  90  |   let dialog = await openDialog();
  91  |   await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
  92  |   await dialog.locator('[data-action="commit"]').click();
  93  |   await expect.poll(() => git(workspace, 'rev-parse', 'HEAD'), { timeout: 90_000 }).not.toBe(initialHead);
  94  |   const committed = await git(workspace, 'rev-parse', 'HEAD');
  95  |   expect(await git(workspace, 'log', '-1', '--format=%s')).toBe(subject);
  96  |   expect(await git(workspace, 'status', '--porcelain')).toBe('');
  97  |   expect(await calls()).toBe(beforeCalls + 1);
  98  |   expect(await keys()).toEqual(originalKeys);
  99  |   await expect(dialog).toHaveCount(0);
  100 |   checkpoint('actual-git-ui-generated-subject-and-committed-only-owned-repository');
  101 |   const records: CommitState[] = await page.evaluate(value =>
  102 |     (window as any).desktopApp.git.listCommitMessages({ target: value }), target);
  103 |   expect(records).toHaveLength(1);
  104 |   const requestId = records[0].requestId;
  105 |   const listOriginal = () => page.evaluate(value =>
  106 |     (window as any).desktopApp.git.listCommitMessages({ target: value }), target);
  107 |   const readOriginal = (): Promise<CommitState> => page.evaluate(value =>
  108 |     (window as any).desktopApp.git.readCommitMessage(value), { target, requestId });
  109 |   const original = await readOriginal();
  110 |   expect(original).toMatchObject({ requestId, status: 'generated', message: subject, archived: true,
  111 |     credentialCleanupState: null }); // The shared session Key must remain active.
  112 |   proof.original = { requestId, status: original.status, archived: original.archived,
  113 |     credentialCleanupState: original.credentialCleanupState };
  114 |   await writeFile(join(workspace, 'notes.txt'), 'later changes remain uncommitted during all original queries\n');
  115 |   const queryCalls = await calls();
  116 |   const queryOriginal = async (stage: string) => {
  117 |     expect(await listOriginal()).toHaveLength(1);
  118 |     expect(await readOriginal()).toMatchObject(original);
  119 |     dialog = await openDialog();
> 120 |     await expect(dialog.getByRole('button', { name: '查询原结果', exact: true })).toBeVisible();
      |                                                                              ^ Error: expect(locator).toBeVisible() failed
  121 |     await dialog.getByRole('button', { name: '查询原结果', exact: true }).click();
  122 |     await expect(dialog).toContainText(subject);
  123 |     await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
  124 |     await dialog.getByRole('button', { name: '填入提交信息', exact: true }).click();
  125 |     await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue(subject);
  126 |     await page.keyboard.press('Escape');
  127 |     await expect(dialog).toHaveCount(0);
  128 |     expect(await git(workspace, 'rev-parse', 'HEAD')).toBe(committed);
  129 |     expect(await git(workspace, 'diff', '--cached', '--name-only')).toBe('');
  130 |     expect(await git(workspace, 'diff', '--name-only')).toBe('notes.txt');
  131 |     expect(await calls()).toBe(queryCalls);
  132 |     expect(await keys()).toEqual(originalKeys);
  133 |     (proof.originalQueryStages ??= []).push(stage);
  134 |     checkpoint('git-original-query-zero-model-and-git-effects-' + stage);
  135 |   };
  136 |   await queryOriginal('live');
  137 |   await page.reload();
  138 |   await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  139 |   await queryOriginal('renderer-reload');
  140 |   page = await restart();
  141 |   await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  142 |   await queryOriginal('cold-main-restart');
  143 |   await page.locator('[data-slot="model-selector-trigger"]').last().click();
  144 |   await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  145 |   const replyCount = await page.getByText(subject, { exact: true }).count();
  146 |   const chatCalls = await calls();
  147 |   await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  148 |   await page.getByRole('button', { name: '发送消息', exact: true }).click();
  149 |   await expect(page.getByText(subject, { exact: true })).toHaveCount(replyCount + 1, { timeout: 90_000 });
  150 |   expect(await calls()).toBe(chatCalls + 1);
  151 |   expect(await keys()).toEqual(originalKeys);
  152 |   expect(await git(workspace, 'rev-parse', 'HEAD')).toBe(committed);
  153 |   expect(await git(workspace, 'diff', '--cached', '--name-only')).toBe('');
  154 |   for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
  155 |     'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
  156 |     expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  157 |   proof.accepted = true;
  158 |   proof.syntheticGitCalls = 1;
  159 |   proof.syntheticChatAfterRestartCalls = 1;
  160 |   proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  161 |   proof.legacyExecutionWrites = 0;
  162 |   proof.currency = 'UNVERIFIED';
  163 |   proof.formalAcceptance = false;
  164 |   checkpoint('git-archive-and-queries-preserve-shared-key-for-actual-chat-after-restart');
  165 | }
  166 | 
```
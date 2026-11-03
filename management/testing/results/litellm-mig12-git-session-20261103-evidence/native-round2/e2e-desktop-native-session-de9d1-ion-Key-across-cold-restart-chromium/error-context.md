# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop Git generation and original queries share the native session Key across cold restart
- Location: tests/e2e/desktop-native-session.spec.ts:50:1

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  getByText('session-chain-ok', { exact: true })
Expected: 1
Received: 0
Timeout:  30000ms

Call log:
  - Expect "toHaveCount" getByText('session-chain-ok', { exact: true }) with timeout 30000ms
  - waiting for getByText('session-chain-ok', { exact: true })
    63 × locator resolved to 0 elements
       - unexpected value "0"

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
            - generic [ref=f1e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-02T19:53:56.271721378Z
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
                  - cell "2117343923026599936" [ref=f1e226]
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
                  - cell "2026-11-02T19:51:44.728209Z" [ref=f1e244]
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
                      - cell "2026-11-02T19:51:44.247907Z" [ref=f1e293]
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
                  - generic [ref=f1e318]: 截至 2026-11-02T19:53:56.435216737Z
```

# Test source

```ts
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
  120 |     await expect(dialog.getByRole('button', { name: '查询原结果', exact: true })).toBeVisible();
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
  139 |   // The account shell precedes conversation restoration; a changing target correctly closes the dialog.
  140 |   await expect(page.getByText(subject, { exact: true })).toHaveCount(1, { timeout: 30_000 });
  141 |   await queryOriginal('renderer-reload');
  142 |   page = await restart();
  143 |   await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
> 144 |   await expect(page.getByText(subject, { exact: true })).toHaveCount(1, { timeout: 30_000 });
      |                                                          ^ Error: expect(locator).toHaveCount(expected) failed
  145 |   await queryOriginal('cold-main-restart');
  146 |   await page.locator('[data-slot="model-selector-trigger"]').last().click();
  147 |   await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  148 |   const replyCount = await page.getByText(subject, { exact: true }).count();
  149 |   const chatCalls = await calls();
  150 |   await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  151 |   await page.getByRole('button', { name: '发送消息', exact: true }).click();
  152 |   await expect(page.getByText(subject, { exact: true })).toHaveCount(replyCount + 1, { timeout: 90_000 });
  153 |   expect(await calls()).toBe(chatCalls + 1);
  154 |   expect(await keys()).toEqual(originalKeys);
  155 |   expect(await git(workspace, 'rev-parse', 'HEAD')).toBe(committed);
  156 |   expect(await git(workspace, 'diff', '--cached', '--name-only')).toBe('');
  157 |   for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
  158 |     'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
  159 |     expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  160 |   proof.accepted = true;
  161 |   proof.syntheticGitCalls = 1;
  162 |   proof.syntheticChatAfterRestartCalls = 1;
  163 |   proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  164 |   proof.legacyExecutionWrites = 0;
  165 |   proof.currency = 'UNVERIFIED';
  166 |   proof.formalAcceptance = false;
  167 |   checkpoint('git-archive-and-queries-preserve-shared-key-for-actual-chat-after-restart');
  168 | }
  169 | 
```
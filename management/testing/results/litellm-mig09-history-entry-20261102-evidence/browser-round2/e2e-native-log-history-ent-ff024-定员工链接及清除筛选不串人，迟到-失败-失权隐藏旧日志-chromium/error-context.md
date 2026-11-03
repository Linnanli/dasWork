# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/native-log-history-entry.spec.ts >> 独立历史入口手动查询，固定员工链接及清除筛选不串人，迟到/失败/失权隐藏旧日志
- Location: tests/e2e/native-log-history-entry.spec.ts:4:1

# Error details

```
Error: expect(locator).not.toHaveClass(expected) failed

Locator: getByRole('main', { name: '受权历史日志', exact: true }).getByRole('button', { name: '查询原生日志', exact: true })
Expected pattern: not /ant-btn-loading/
Timeout: 15000ms
Error: element(s) not found

Call log:
  - Expect "not toHaveClass" getByRole('main', { name: '受权历史日志', exact: true }).getByRole('button', { name: '查询原生日志', exact: true }) with timeout 15000ms
  - waiting for getByRole('main', { name: '受权历史日志', exact: true }).getByRole('button', { name: '查询原生日志', exact: true })

```

```yaml
- complementary:
  - menu:
    - menuitem "首页":
      - button "首页"
    - menuitem "appstore 当前预算":
      - button "appstore 当前预算":
        - img "appstore"
        - text: 当前预算
    - menuitem "历史日志":
      - button "历史日志"
    - menuitem "appstore 模型与 Provider":
      - button "appstore 模型与 Provider":
        - img "appstore"
        - text: 模型与 Provider
    - menuitem "原生主体初始化":
      - button "原生主体初始化"
    - menuitem "任务追踪与凭据":
      - button "任务追踪与凭据"
    - menuitem "系统管理"
    - menuitem "系统监控"
    - menuitem "系统工具"
    - menuitem "测试菜单"
    - menuitem "AI会话":
      - button "AI会话"
    - menuitem "PLUS官网":
      - button "PLUS官网"
- banner
- banner:
  - img "logo"
  - text: DasWork
  - button "搜索菜单":
    - img "search"
  - button "bell":
    - img "bell"
  - button "查询操作"
  - button "Gitee":
    - img "github"
  - button "文档":
    - img "question-circle"
  - button "全屏":
    - img "fullscreen"
  - button "语言":
    - img "global"
  - button "布局大小":
    - img "column-height"
  - button "布局设置":
    - img "setting"
  - img
  - text: 测试管理员 · 企业管理员
- main:
  - button "首页"
  - button "历史日志 close":
    - text: 历史日志
    - img "close"
  - button "down":
    - img "down"
  - button "reload 刷新":
    - img "reload"
    - text: 刷新
  - main "受权历史日志":
    - heading "历史日志" [level=2]
    - alert: 仅显示当前企业范围的历史日志 可按员工编号查询已调离人员的受权历史，无需打开其当前人员详情。当前主部门不授权全部历史；缺少可靠归属的记录不展示，空结果不表示未使用。此处不提供人员完整统计或当前人员资料。
    - text: "日志日期 历史日志起始日期 :"
    - textbox "历史日志起始日期": 2026-10-22
    - text: "历史日志结束日期 :"
    - textbox "历史日志结束日期": 2026-10-22
    - region "独立原生日志":
      - text: "按上方日期范围查询，日期采用上海时间。记录为空不能证明未执行或零费用；原生成功不代表业务完成，金额币种与记录完整性尚未核验。 员工编号 :"
      - textbox "日志员工编号": "9007199254740993"
      - text: "部门编号 :"
      - textbox "日志部门编号"
      - text: "模型编号 :"
      - textbox "日志模型编号"
      - text: "请求或调用号 :"
      - textbox "日志请求或调用号"
      - text: "原生状态 :"
      - combobox "日志原生状态"
      - img "down"
      - button "loading 查询原生日志":
        - img "loading"
        - text: 查询原生日志
```

# Test source

```ts
  1  | import { test, expect, loginPage } from '../fixtures/enterprise.js';
  2  | 
  3  | // Public responses exercise page lifetime only; native ownership is tested separately.
  4  | test('独立历史入口手动查询，固定员工链接及清除筛选不串人，迟到/失败/失权隐藏旧日志', async ({ page, admin }) => {
  5  |   expect(admin.token.length > 0).toBe(true);
  6  |   let mode: 'OK' | 'DELAY' | 'MISMATCH' | 'ERROR' | 'FORBIDDEN' = 'OK';
  7  |   let release!: () => void, signal!: () => void, completeDelay!: () => void;
  8  |   const started = new Promise<void>(resolve => { signal = resolve; });
  9  |   const delayedDone = new Promise<void>(resolve => { completeDelay = resolve; });
  10 |   const requests: URLSearchParams[] = [];
  11 |   await page.route('**/api/enterprise/ai/native-logs?**', async route => {
  12 |     const params = new URL(route.request().url()).searchParams;requests.push(params);
  13 |     const delayed = mode === 'DELAY';
  14 |     if (delayed) { signal();await new Promise<void>(resolve => { release = resolve; }); }
  15 |     if (mode === 'ERROR' || mode === 'FORBIDDEN') {
  16 |       const status = mode === 'ERROR' ? 503 : 403;
  17 |       await route.fulfill({ status, json: { code: status, errorCode: 'HISTORY_ENTRY_FIXTURE', message: '历史日志入口夹具' } });return;
  18 |     }
  19 |     await route.fulfill({ json: { code: 200, data: {
  20 |       contractVersion: 'LITELLM_NATIVE_LOGS_V1',
  21 |       query: { startDate: params.get('startDate'), endDate: params.get('endDate'), employeeId: mode === 'MISMATCH' ? '1' : params.get('employeeId'),
  22 |         departmentId: params.get('departmentId'), modelId: params.get('modelId'), status: params.get('status'), requestId: params.get('requestId'), page: Number(params.get('page')), pageSize: 20 },
  23 |       rows: [{ nativeRequestId: 'fixture-history-' + (params.get('employeeId') ?? 'all'), nativeCallId: null, model: 'fixture-history', deploymentId: null,
  24 |         status: 'success', errorCategory: null, startedAt: params.get('startDate') + 'T01:00:00Z', endedAt: null, durationMs: null,
  25 |         inputTokens: '1', outputTokens: '2', totalTokens: '3', rawAmount: '0.000000001', currencyEvidence: 'UNVERIFIED', ttftState: 'STREAMING_MODE_UNVERIFIED' }],
  26 |       total: 1, totalPages: 1, source: 'LITELLM_SPEND_LOGS_V2', timezone: 'Asia/Shanghai', completeness: 'UNCONFIRMED', currencyEvidence: 'UNVERIFIED',
  27 |       observedAt: '2026-11-02T00:00:00Z', reasonCodes: []
  28 |     } } }).catch(failure => { if (!route.request().failure()) throw failure; });
  29 |     if (delayed) completeDelay();
  30 |   });
  31 |   await loginPage(page, 'test.admin');
  32 |   await page.getByRole('menuitem', { name: /历史日志/ }).click();
  33 |   await expect(page).toHaveURL(/\/admin\/native-logs$/);
  34 |   const panel = page.getByRole('main', { name: '受权历史日志', exact: true });
  35 |   await expect(panel).toContainText('仅显示当前企业范围的历史日志');
  36 |   expect(requests).toHaveLength(0);
  37 |   const dates = async () => {
  38 |     await panel.getByLabel('历史日志起始日期', { exact: true }).fill('2026-10-22');
  39 |     await panel.getByLabel('历史日志结束日期', { exact: true }).fill('2026-10-22');
  40 |   };
  41 |   const query = async () => {
  42 |     const button = panel.getByRole('button', { name: '查询原生日志', exact: true });
> 43 |     await expect(button).not.toHaveClass(/ant-btn-loading/);await button.click();
     |                              ^ Error: expect(locator).not.toHaveClass(expected) failed
  44 |   };
  45 |   await dates();await query();await expect(panel).toContainText('fixture-history-all');
  46 |   await panel.getByLabel('日志员工编号', { exact: true }).fill('9007199254740993');
  47 |   await expect(panel).not.toContainText('fixture-history-all');
  48 |   await query();await expect(panel).toContainText('fixture-history-9007199254740993');
  49 |   await panel.getByLabel('历史日志结束日期', { exact: true }).fill('2026-10-23');
  50 |   await expect(panel).not.toContainText('fixture-history-9007199254740993');
  51 |   expect(requests).toHaveLength(2);
  52 |   mode = 'DELAY';await query();await started;
  53 |   await page.goto('/admin/native-logs?employeeId=9007199254740995');
  54 |   await expect(panel.getByLabel('日志员工编号', { exact: true })).toHaveValue('9007199254740995');
  55 |   await expect(panel.getByLabel('日志员工编号', { exact: true })).toBeDisabled();
  56 |   mode = 'OK';release();await delayedDone;
  57 |   await expect(panel).not.toContainText('fixture-history-');
  58 |   await dates();await query();await expect(panel).toContainText('fixture-history-9007199254740995');
  59 |   mode = 'MISMATCH';await query();await expect(panel).toContainText('日志响应与当前范围不符，已隐藏');
  60 |   await expect(panel).not.toContainText('fixture-history-9007199254740995');
  61 |   mode = 'ERROR';await query();await expect(panel).toContainText('日志读取失败，旧结果已隐藏');
  62 |   mode = 'OK';await query();await expect(panel).toContainText('fixture-history-9007199254740995');
  63 |   await panel.getByRole('button', { name: '取消固定员工筛选', exact: true }).click();
  64 |   await expect(panel).not.toContainText('fixture-history-9007199254740995');
  65 |   await expect(panel.getByLabel('日志员工编号', { exact: true })).toHaveValue('');
  66 |   await dates();mode = 'FORBIDDEN';await query();
  67 |   await expect(page.getByText('历史日志查看权限已失效', { exact: true })).toBeVisible();
  68 |   await expect(page.getByRole('region', { name: '独立原生日志', exact: true })).toHaveCount(0);
  69 |   const count = requests.length;
  70 |   for (const search of ['employeeId=0', 'employeeId=9223372036854775808', 'employeeId=1&employeeId=2', 'organization_id=foreign']) {
  71 |     await page.goto('/admin/native-logs?' + search);
  72 |     await expect(page.getByText('历史日志查询链接无效', { exact: true })).toBeVisible();
  73 |     await expect(page.getByRole('button', { name: '查询原生日志', exact: true })).toHaveCount(0);
  74 |   }
  75 |   expect(requests).toHaveLength(count);
  76 | });
  77 | 
```
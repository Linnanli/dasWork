# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/person-ai-read.spec.ts >> 真实后端：部门管理员的人员模型隐藏上级明细，人员移出范围后清除原详情
- Location: tests/e2e/person-ai-read.spec.ts:38:1

# Error details

```
Test timeout of 90000ms exceeded.
```

```
Error: locator.click: Test timeout of 90000ms exceeded.
Call log:
  - waiting for getByRole('button', { name: '刷新预算', exact: true })
    - locator resolved to <button type="button" class="ant-btn css-u6izyw css-var-_r_2_ ant-btn-default ant-btn-color-default ant-btn-variant-outlined">…</button>
  - attempting click action
    - waiting for element to be visible, enabled and stable
    - element is not stable
  - retrying click action
    - waiting for element to be visible, enabled and stable
  - element was detached from the DOM, retrying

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
        - menuitem "系统管理" [expanded] [ref=f1e26] [cursor=pointer]
        - menu [ref=f1e32]:
          - menuitem [ref=f1e33] [cursor=pointer]:
            - button "用户管理" [ref=f1e35]
      - generic [ref=f1e40] [cursor=pointer]
  - generic [ref=f1e43]:
    - banner [ref=f1e44]
    - banner [ref=f1e45]:
      - generic [ref=f1e46]:
        - generic [ref=f1e48]:
          - img "logo" [ref=f1e49]
          - generic [ref=f1e50]: DasWork
        - generic [ref=f1e54]:
          - button "搜索菜单" [ref=f1e56] [cursor=pointer]:
            - img "search" [ref=f1e58]
          - button "Gitee" [ref=f1e62] [cursor=pointer]:
            - img "github" [ref=f1e64]
          - button "文档" [ref=f1e68] [cursor=pointer]:
            - img "question-circle" [ref=f1e70]
          - button "全屏" [ref=f1e75] [cursor=pointer]:
            - img "fullscreen" [ref=f1e77]
          - button "语言" [ref=f1e81] [cursor=pointer]:
            - img "global" [ref=f1e83]
          - button "布局大小" [ref=f1e87] [cursor=pointer]:
            - img "column-height" [ref=f1e89]
          - button "布局设置" [ref=f1e93] [cursor=pointer]:
            - img "setting" [ref=f1e95]
          - generic [ref=f1e98] [cursor=pointer]: person.ai.manager · 部门管理员
    - main [ref=f1e103]:
      - generic [ref=f1e104]:
        - generic [ref=f1e105]:
          - button "首页" [ref=f1e106] [cursor=pointer]
          - button "用户详情 close" [ref=f1e110] [cursor=pointer]:
            - generic [ref=f1e113]: 用户详情
            - img "close" [ref=f1e114]
        - button [ref=f1e117] [cursor=pointer]:
          - img "down" [ref=f1e119]
        - button "reload 刷新" [ref=f1e122] [cursor=pointer]:
          - img "reload" [ref=f1e124]
          - generic [ref=f1e127]: 刷新
      - generic [ref=f1e129]:
        - img "No Found" [ref=f1e131]
        - generic [ref=f1e185]: 此人员已经不存在
        - generic [ref=f1e186]: 人员不存在或已移出管理范围，请重新读取
        - generic [ref=f1e188]:
          - button "返回人员列表" [ref=f1e190] [cursor=pointer]
          - button "重新读取" [ref=f1e193] [cursor=pointer]
```

# Test source

```ts
  1   | import type { PersonModelView } from '../../src/api/enterprise/personModelTypes.js';
  2   | import { test, expect, loginPage, command } from '../fixtures/enterprise.js';
  3   | 
  4   | test('真实后端：人员详情读取当前有效模型和逐层预算，缺失来源保持未知且刷新只读', async ({ page, admin, deployment }) => {
  5   |   const parent = await admin.department('PERSON-AI-PARENT', { name: '人员模型父部门' });
  6   |   const child = await admin.department('PERSON-AI-CHILD', { name: '人员模型子部门', parentId: parent.id });
  7   |   const person = await admin.person('person.ai.member', child.id, { name: '人员模型员工' });
  8   |   await loginPage(page, 'test.admin');
  9   |   const writes: string[] = [];
  10  |   page.on('request', request => {
  11  |     if (request.method() !== 'GET' && /\/api\/enterprise\/(ai\/|people\/[^/]+\/models)/.test(new URL(request.url()).pathname)) writes.push(request.url());
  12  |   });
  13  |   const response = page.waitForResponse(value => new URL(value.url()).pathname.endsWith(`/people/${person.id}/models`));
  14  |   await page.goto(`/system/user/${person.id}?tab=models`);
  15  |   const models = await response;
  16  |   expect(models.status()).toBe(200);
  17  |   expect(models.request().headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
  18  |   const view = (await models.json()).data as PersonModelView;
  19  |   expect(view.personId).toBe(person.id);
  20  |   expect(view.items).toEqual([]);
  21  |   expect(view.authorizationPath.map(item => item.subjectType)).toEqual(['ENTERPRISE', 'DEPARTMENT', 'DEPARTMENT', 'DEPARTMENT', 'USER']);
  22  |   await expect(page.getByText('当前没有同时满足资格与授权的模型', { exact: true })).toBeVisible();
  23  |   await expect(page.locator('.budget-layer')).toHaveCount(5);
  24  |   await expect(page.getByText('未接入，无法确认', { exact: true })).toBeVisible();
  25  |   await expect(page.getByRole('button', { name: /调整额度|保存预算/ })).toHaveCount(0);
  26  |   expect((await admin.get(`/enterprise/people/${person.id}`)).models.state).toBe('QUERY_AVAILABLE');
  27  |   await page.getByRole('button', { name: '刷新模型', exact: true }).click();
  28  |   await page.getByRole('button', { name: '刷新预算', exact: true }).click();
  29  |   await page.getByRole('tab', { name: '模型使用统计', exact: true }).click();
  30  |   await expect(page.getByRole('region', { name: '人员历史日志', exact: true })).toBeVisible();
  31  |   await expect(page.getByLabel('日志员工编号', { exact: true })).toHaveValue(person.id);
  32  |   await expect(page.getByLabel('日志员工编号', { exact: true })).toBeDisabled();
  33  |   expect(writes).toEqual([]);
  34  |   expect(await deployment.sql('select count(*) from enterprise_ai_native_subject')).toBe('0');
  35  |   expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
  36  | });
  37  | 
  38  | test('真实后端：部门管理员的人员模型隐藏上级明细，人员移出范围后清除原详情', async ({ page, admin }) => {
  39  |   const hidden = await admin.department('PERSON-HIDDEN', { name: '不能泄露的上级名称' });
  40  |   const visible = await admin.department('PERSON-VISIBLE', { name: '获准人员部门', parentId: hidden.id });
  41  |   const outside = await admin.department('PERSON-OUTSIDE');
  42  |   let manager = await admin.person('person.ai.manager', visible.id);
  43  |   await admin.activate(manager);
  44  |   manager = await admin.get(`/enterprise/people/${manager.id}`);
  45  |   await admin.api('PUT', `/enterprise/people/${manager.id}/role`, command({ expectedVersion: manager.version, role: 'DEPARTMENT_ADMIN', managementScopes: [{ departmentId: visible.id, includeChildren: false }] }));
  46  |   const person = await admin.person('person.ai.scoped', visible.id, { name: '范围内模型员工' });
  47  |   await loginPage(page, 'person.ai.manager');
  48  |   const response = page.waitForResponse(value => new URL(value.url()).pathname.endsWith(`/people/${person.id}/models`));
  49  |   await page.goto(`/system/user/${person.id}?tab=models`);
  50  |   const view = (await (await response).json()).data as PersonModelView;
  51  |   const restricted = view.authorizationPath.filter(item => item.visibility === 'RESTRICTED');
  52  |   expect(restricted).toHaveLength(3);
  53  |   expect(restricted.every(item => item.subjectId === null && item.allowMode === null && item.version === null)).toBe(true);
  54  |   expect(JSON.stringify(view)).not.toContain('不能泄露的上级名称');
  55  |   await expect(page.getByText('上级授权限制 · 无权查看明细', { exact: true })).toHaveCount(3);
  56  |   await expect(page.locator('.budget-layer').last()).toContainText('无权查看');
  57  |   let logReads = 0;page.on('request', request => { if (request.url().includes('/enterprise/ai/native-logs')) logReads++; });
  58  |   await page.getByRole('tab', { name: '模型使用统计', exact: true }).click();
  59  |   await expect(page.getByText('当前来源不支持可靠的受权人员历史过滤', { exact: true })).toBeVisible();
  60  |   await expect(page.getByRole('button', { name: '查询原生日志', exact: true })).toHaveCount(0);
  61  |   expect(logReads).toBe(0);
  62  |   await page.getByRole('tab', { name: '有效模型与预算', exact: true }).click();
  63  |   await admin.api('PUT', `/enterprise/people/${person.id}`, command({ expectedVersion: person.version, name: person.name, departmentId: outside.id }));
> 64  |   await page.getByRole('button', { name: '刷新预算', exact: true }).click();
      |                                                                 ^ Error: locator.click: Test timeout of 90000ms exceeded.
  65  |   await expect(page.getByText('此人员已经不存在', { exact: true })).toBeVisible();
  66  |   await expect(page.getByRole('region', { name: '人员有效模型', exact: true })).toHaveCount(0);
  67  |   await expect(page.locator('.budget-layer')).toHaveCount(0);
  68  | });
  69  | 
  70  | test('响应夹具：可用模型显示原读取时间，暂时失败标旧，失权清除，串人响应不能显示', async ({ page, admin }) => {
  71  |   const department = await admin.department('PERSON-UI');
  72  |   const person = await admin.person('person.ai.ui', department.id);
  73  |   const at = '2026-10-22T08:00:00Z';
  74  |   let mode = 200;
  75  |   const view: PersonModelView = {
  76  |     contractVersion: 'LITELLM_NATIVE_V1', personId: person.id,
  77  |     items: [{ id: '101', name: '响应夹具模型' }],
  78  |     authorizationPath: [{ subjectType: 'USER', subjectId: person.id, name: person.name, visibility: 'VISIBLE', allowMode: 'INHERIT', version: '3' }],
  79  |     policyEpoch: '4', organizationVersion: '5', asOf: at
  80  |   };
  81  |   await page.route(`**/api/enterprise/people/${person.id}/models`, route => mode === 200 || mode === 201 ?
  82  |     route.fulfill({ json: { code: 200, data: mode === 201 ? { ...view, personId: 'another-person' } : view } }) :
  83  |     route.fulfill({ status: mode, json: { code: mode, errorCode: 'PERSON_UI_FIXTURE', message: '人员查询故障夹具' } }));
  84  |   await loginPage(page, 'test.admin');
  85  |   await page.goto(`/system/user/${person.id}?tab=models`);
  86  |   const models = page.getByRole('region', { name: '人员有效模型', exact: true });
  87  |   await expect(models.getByText('响应夹具模型', { exact: true })).toBeVisible();
  88  |   mode = 503;
  89  |   await models.getByRole('button', { name: '刷新模型', exact: true }).click();
  90  |   await expect(models.getByText('以下是上次查询结果，当前授权尚未确认', { exact: true })).toBeVisible();
  91  |   await expect(models.getByText(at, { exact: true })).toBeVisible();
  92  |   mode = 201;
  93  |   await models.getByRole('button', { name: '刷新模型', exact: true }).click();
  94  |   await expect(models.getByText('响应夹具模型', { exact: true })).toHaveCount(0);
  95  |   await expect(models.getByText('人员模型范围或响应合同已变化，请重新查询', { exact: true })).toBeVisible();
  96  |   mode = 200;
  97  |   await page.locator('.user-detail-page').getByRole('button', { name: /刷新$/ }).click();
  98  |   await expect(models.getByText('响应夹具模型', { exact: true })).toBeVisible();
  99  |   mode = 403;
  100 |   await models.getByRole('button', { name: '刷新模型', exact: true }).click();
  101 |   await expect(models).toHaveCount(0);
  102 |   await expect(page.locator('.budget-layer')).toHaveCount(0);
  103 |   await expect(page.getByText('没有权限查看此人员', { exact: true })).toBeVisible();
  104 | });
  105 | 
```
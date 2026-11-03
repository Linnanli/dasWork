# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-department-usage-native.spec.ts >> 固定运行时部门单 Tag 完整分页、同日合并与部门历史权限，预算周期独立
- Location: tests/e2e/ai-department-usage-native.spec.ts:11:1

# Error details

```
Error: expect(page).toHaveURL(expected) failed

Expected pattern: /\/system\/user$/
Received string:  "http://127.0.0.1:49615/admin/login"
Timeout: 15000ms

Call log:
  - Expect "toHaveURL" with timeout 15000ms
    34 × locator resolved to <html>…</html>
       - unexpected value "http://127.0.0.1:49615/admin/login"

```

```yaml
- heading "DasWork 企业管理端" [level=1]
- paragraph: 管理企业的组织、人员与账号，按固定角色配置管理范围。
- text: 用户管理 账号管理 部门范围 操作历史
- article:
  - strong: 三类角色
  - text: 企业管理员、部门管理员、普通员工
- article:
  - strong: 部门范围
  - text: 独立配置管理员的管理范围
- article:
  - strong: 操作可追溯
  - text: 记录组织与账号变更
- text: 登录企业管理端 使用企业管理员或部门管理员账号登录
- tablist:
  - tab "账号密码登录" [selected]
  - tab "使用重置码"
- tabpanel "账号密码登录"
- text: "* 登录账号"
- img "user"
- textbox "* 登录账号" [invalid]: http://127.0.0.1:49615
- text: 账号为 4–64 位字母、数字及 ._- * 密码
- img "lock"
- textbox "* 密码": 测试 密码 56525dda17fe44d08c3c31ca !
- button "显示":
  - img "eye-invisible"
- button "登 录"
- text: 普通员工请使用客户端。凭据过期请联系企业管理员；全部管理员失联请由部署负责人使用既定恢复流程。
```

# Test source

```ts
  223 |   }
  224 |   async activate(person: Data) {
  225 |     const delivery = await this.post(`/enterprise/deliveries/${person.deliveryId}/claim`, {});
  226 |     const limited = await this.login(person.login, delivery.items[0].credential);
  227 |     const result = await limited.post('/enterprise/auth/change-password', {
  228 |       password,
  229 |       confirmPassword: password,
  230 |       commandId: randomUUID()
  231 |     });
  232 |     return new Enterprise(this.deployment, result.token);
  233 |   }
  234 |   async preview(rows: unknown[][], kind = 'PEOPLE', mode = 'ADD') {
  235 |     const workbook = new ExcelJS.Workbook();
  236 |     const sheet = workbook.addWorksheet(kind.toLowerCase());
  237 |     sheet.addRow(
  238 |       kind === 'PEOPLE'
  239 |         ? ['login', 'name', 'departmentCode', 'jobNumber', 'email', 'phoneNumber', 'gender', 'remark']
  240 |         : ['code', 'name', 'parentCode']
  241 |     );
  242 |     rows.forEach(row => sheet.addRow(row));
  243 |     const content = await workbook.xlsx.writeBuffer();
  244 |     return this.upload(new Uint8Array(content), kind, mode);
  245 |   }
  246 |   async previewFile(filename: string, kind = 'PEOPLE', mode = 'ADD') {
  247 |     if (!/^[a-z-]+\.xlsx$/.test(filename)) throw new Error('Invalid fixture filename');
  248 |     const bytes = await readFile(root + '/../docs/product/v1.0/validation/fixtures/' + filename);
  249 |     return this.upload(new Uint8Array(bytes), kind, mode);
  250 |   }
  251 |   private async upload(content: Uint8Array<ArrayBuffer>, kind: string, mode: string) {
  252 |     const form = new FormData();
  253 |     form.set('kind', kind);
  254 |     form.set('mode', mode);
  255 |     form.set(
  256 |       'file',
  257 |       new Blob([content], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  258 |       'import.xlsx'
  259 |     );
  260 |     const response = await fetch(this.deployment.baseURL + '/api/enterprise/imports/preview', {
  261 |       method: 'POST',
  262 |       headers: { Authorization: 'Bearer ' + this.token },
  263 |       body: form,
  264 |       signal: AbortSignal.timeout(60_000)
  265 |     });
  266 |     expect(response.status, 'Import preview succeeds').toBe(200);
  267 |     const result = (await response.json()) as Data;
  268 |     expect(result.code).toBe(200);
  269 |     return result.data as Data;
  270 |   }
  271 |   commit(batch: Data, fields: Data = {}) {
  272 |     return this.post(
  273 |       `/enterprise/imports/${batch.batchId}/commit`,
  274 |       command({ expectedVersion: batch.version, ...fields })
  275 |     );
  276 |   }
  277 |   async workbook(path: string) {
  278 |     const response = await fetch(this.deployment.baseURL + '/api' + path, {
  279 |       headers: { Authorization: 'Bearer ' + this.token }
  280 |     });
  281 |     expect(response.status, path).toBe(200);
  282 |     const workbook = new ExcelJS.Workbook();
  283 |     await workbook.xlsx.load(await response.arrayBuffer());
  284 |     return workbook;
  285 |   }
  286 | }
  287 | 
  288 | type Fixtures = { enterprise: Enterprise; admin: Enterprise };
  289 | type Workers = { deployment: Deployment };
  290 | export const test = base.extend<Fixtures, Workers>({
  291 |   // Playwright inspects destructured fixture names, including an empty dependency list.
  292 |   deployment: [
  293 |     // oxlint-disable-next-line no-empty-pattern
  294 |     async ({}, use) => {
  295 |       const deployment = new Deployment();
  296 |       try {
  297 |         await deployment.start();
  298 |         await use(deployment);
  299 |       } finally {
  300 |         await deployment.stop();
  301 |       }
  302 |     },
  303 |     { scope: 'worker', timeout: 480_000 }
  304 |   ],
  305 |   enterprise: async ({ deployment }, use) => {
  306 |     await deployment.reset();
  307 |     await use(new Enterprise(deployment));
  308 |   },
  309 |   admin: async ({ enterprise }, use) => {
  310 |     await use(await enterprise.initialize());
  311 |   },
  312 |   baseURL: async ({ deployment }, use) => {
  313 |     await use(deployment.baseURL);
  314 |   }
  315 | });
  316 | export { expect };
  317 | 
  318 | export async function loginPage(page: Page, login: string, secret = password) {
  319 |   await page.goto('/admin/login');
  320 |   await page.getByLabel('登录账号', { exact: true }).fill(login);
  321 |   await page.getByLabel('密码', { exact: true }).fill(secret);
  322 |   await page.getByRole('button', { name: /^登\s*录$/ }).click();
> 323 |   await expect(page).toHaveURL(/\/system\/user$/);
      |                      ^ Error: expect(page).toHaveURL(expected) failed
  324 |   await expect(page.getByText('用户列表', { exact: true })).toBeVisible();
  325 | }
  326 | 
```
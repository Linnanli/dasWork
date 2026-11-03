# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/native-log-history-entry.spec.ts >> 独立历史入口手动查询，固定员工链接及清除筛选不串人，迟到/失败/失权隐藏旧日志
- Location: tests/e2e/native-log-history-entry.spec.ts:4:1

# Error details

```
Test timeout of 90000ms exceeded.
```

```
Error: locator.fill: Test timeout of 90000ms exceeded.
Call log:
  - waiting for getByLabel('密码', { exact: true })

```

# Page snapshot

```yaml
- generic [ref=e3]:
  - generic [ref=e4]:
    - heading "DasWork 企业管理端" [level=1] [ref=e5]
    - paragraph [ref=e6]: 管理企业的组织、人员与账号，按固定角色配置管理范围。
    - generic [ref=e7]:
      - generic [ref=e8]: 用户管理
      - generic [ref=e9]: 账号管理
      - generic [ref=e10]: 部门范围
      - generic [ref=e11]: 操作历史
    - generic [ref=e12]:
      - article [ref=e13]:
        - strong [ref=e14]: 三类角色
        - generic [ref=e15]: 企业管理员、部门管理员、普通员工
      - article [ref=e16]:
        - strong [ref=e17]: 部门范围
        - generic [ref=e18]: 独立配置管理员的管理范围
      - article [ref=e19]:
        - strong [ref=e20]: 操作可追溯
        - generic [ref=e21]: 记录组织与账号变更
  - generic [ref=e24]:
    - generic [ref=e25]:
      - generic [ref=e26]: 初始化企业管理端
      - generic [ref=e28]: 填写企业名称，创建企业根部门和首位管理员。完成后将关闭此初始化入口。
    - generic [ref=e30]:
      - generic [ref=e32]:
        - generic "企业名称" [ref=e34]: "* 企业名称"
        - textbox "* 企业名称" [ref=e38]:
          - /placeholder: 作为组织结构中的企业根部门名称
      - generic [ref=e40]:
        - generic "登录账号" [ref=e42]: "* 登录账号"
        - generic [ref=e46]:
          - img "user" [ref=e48]
          - textbox "* 登录账号" [active] [ref=e51]: test.admin
      - generic [ref=e53]:
        - generic "姓名" [ref=e55]: "* 姓名"
        - textbox "* 姓名" [ref=e59]
      - generic [ref=e61]:
        - generic "个人密码" [ref=e63]: "* 个人密码"
        - generic [ref=e67]:
          - img "lock" [ref=e69]
          - textbox "* 个人密码" [ref=e72]
          - button "显示" [ref=e74] [cursor=pointer]:
            - img "eye-invisible" [ref=e75]
      - generic [ref=e80]:
        - generic "确认密码" [ref=e82]: "* 确认密码"
        - generic [ref=e86]:
          - img "lock" [ref=e88]
          - textbox "* 确认密码" [ref=e91]
          - button "显示" [ref=e93] [cursor=pointer]:
            - img "eye-invisible" [ref=e94]
      - button "初始化企业" [ref=e98] [cursor=pointer]
```

# Test source

```ts
  221 |   person(login: string, departmentId: string, fields: Data = {}) {
  222 |     return this.post('/enterprise/people', command({ login, name: login, departmentId, ...fields }));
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
> 321 |   await page.getByLabel('密码', { exact: true }).fill(secret);
      |                                                ^ Error: locator.fill: Test timeout of 90000ms exceeded.
  322 |   await page.getByRole('button', { name: /^登\s*录$/ }).click();
  323 |   await expect(page).toHaveURL(/\/system\/user$/);
  324 |   await expect(page.getByText('用户列表', { exact: true })).toBeVisible();
  325 | }
  326 | 
```
# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop daily writer and Java distinguish native date labels from Shanghai log dates
- Location: tests/e2e/desktop-native-session.spec.ts:38:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('额度已更新', { exact: true })
Expected: visible
Timeout: 15000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText('额度已更新', { exact: true }) with timeout 15000ms
  - waiting for getByText('额度已更新', { exact: true })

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
  - button "appstore 当前预算 close":
    - img "appstore"
    - text: 当前预算
    - img "close"
  - button "down":
    - img "down"
  - button "reload 刷新":
    - img "reload"
    - text: 刷新
  - main:
    - heading "当前预算" [level=3]
    - text: 查看当前业务对象适用的企业、全部祖先部门、直接部门及员工限制。仅显示当前原生来源。 业务对象类型
    - radiogroup:
      - radio "企业"
      - text: 企业
      - radio "部门" [checked]
      - text: 部门
      - radio "员工"
      - text: 员工
    - text: 可见部门 SESSION · SESSION
    - combobox "可见部门"
    - img "down"
    - button "Clear":
      - img "close-circle"
    - button "刷新来源"
    - text: 前台每 60 秒读取，页面隐藏时暂停。 当前对象调额
    - button "刷新调额状态"
    - table:
      - rowgroup:
        - 'row "调额写入核验 : 原生写入回执与本地回读匹配 调额核验时间 : 2026-11-30T16:00:12.751333Z"':
          - 'cell "调额写入核验 : 原生写入回执与本地回读匹配"'
          - 'cell "调额核验时间 : 2026-11-30T16:00:12.751333Z"'
    - button "调整额度"
    - button "查看原调额进度"
    - region "逐层预算":
      - text: 当前预算来源
      - table:
        - rowgroup:
          - 'row "来源 : LiteLLM 原生管理接口 读取时间 : 2026-11-30T16:00:15.180276253Z"':
            - 'cell "来源 : LiteLLM 原生管理接口"'
            - 'cell "读取时间 : 2026-11-30T16:00:15.180276253Z"'
          - 'row "数据状态 : 部分来源已读取 采集水位 : 未知"':
            - 'cell "数据状态 : 部分来源已读取"'
            - 'cell "采集水位 : 未知"'
          - 'row "数据完整性 : 未确认 已读取原生来源的层数 : 3 / 3"':
            - 'cell "数据完整性 : 未确认"'
            - 'cell "已读取原生来源的层数 : 3 / 3"'
          - 'row "阻断来源 : 未接入，无法确认 在途占用 : 未知"':
            - 'cell "阻断来源 : 未接入，无法确认"'
            - 'cell "在途占用 : 未知"'
          - 'row "精确可用余额 : 未知"':
            - 'cell "精确可用余额 : 未知"'
      - text: 逐层限制共同适用；各层金额不能相加，也不能据此推算精确可用余额。当前展示只读来源，不代表执行 Key 已获准使用。 测试企业 企业
      - table:
        - rowgroup:
          - 'row "上限 : 已设置上限，币种未核验 原生绑定 : 已读取原生来源"':
            - 'cell "上限 : 已设置上限，币种未核验"'
            - 'cell "原生绑定 : 已读取原生来源"'
          - 'row "已用金额 : 未知 消费来源 : 企业原生计数器"':
            - 'cell "已用金额 : 未知"'
            - 'cell "消费来源 : 企业原生计数器"'
          - 'row "来源核验 : 部分来源已读取 本层读取时间 : 2026-11-30T16:00:14.949933092Z"':
            - 'cell "来源核验 : 部分来源已读取"'
            - 'cell "本层读取时间 : 2026-11-30T16:00:14.949933092Z"'
          - 'row "周期开始 : 未知 原生重置时间 : 2026-12-31T16:00:00Z"':
            - 'cell "周期开始 : 未知"'
            - 'cell "原生重置时间 : 2026-12-31T16:00:00Z"'
          - 'row "周期时区 : Asia/Shanghai 周期核验 : 仅重置边界匹配，完整周期未核验"':
            - 'cell "周期时区 : Asia/Shanghai"'
            - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验"'
          - 'row "写入同步 : 未核验 在途占用 : 未知"':
            - 'cell "写入同步 : 未核验"'
            - 'cell "在途占用 : 未知"'
          - 'row "精确可用余额 : 未知"':
            - 'cell "精确可用余额 : 未知"'
      - strong: 原生数值，币种未核验
      - table:
        - rowgroup:
          - 'row "原生上限数值 : 1.0"':
            - 'cell "原生上限数值 : 1.0"'
          - 'row "原生已用数值 : 0.0000202"':
            - 'cell "原生已用数值 : 0.0000202"'
      - group: 缺失来源与原因
      - text: 测试企业 祖先部门
      - table:
        - rowgroup:
          - 'row "上限 : 已设置上限，币种未核验 原生绑定 : 已读取原生来源"':
            - 'cell "上限 : 已设置上限，币种未核验"'
            - 'cell "原生绑定 : 已读取原生来源"'
          - 'row "已用金额 : 未知 消费来源 : 来源未提供"':
            - 'cell "已用金额 : 未知"'
            - 'cell "消费来源 : 来源未提供"'
          - 'row "来源核验 : 部分来源已读取 本层读取时间 : 2026-11-30T16:00:15.008843497Z"':
            - 'cell "来源核验 : 部分来源已读取"'
            - 'cell "本层读取时间 : 2026-11-30T16:00:15.008843497Z"'
          - 'row "周期开始 : 未知 原生重置时间 : 2026-12-31T16:00:00Z"':
            - 'cell "周期开始 : 未知"'
            - 'cell "原生重置时间 : 2026-12-31T16:00:00Z"'
          - 'row "周期时区 : Asia/Shanghai 周期核验 : 仅重置边界匹配，完整周期未核验"':
            - 'cell "周期时区 : Asia/Shanghai"'
            - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验"'
          - 'row "写入同步 : 未核验 在途占用 : 未知"':
            - 'cell "写入同步 : 未核验"'
            - 'cell "在途占用 : 未知"'
          - 'row "精确可用余额 : 未知"':
            - 'cell "精确可用余额 : 未知"'
      - strong: 原生数值，币种未核验
      - table:
        - rowgroup:
          - 'row "原生上限数值 : 1.0"':
            - 'cell "原生上限数值 : 1.0"'
          - 'row "原生已用数值 : 来源未提供"':
            - 'cell "原生已用数值 : 来源未提供"'
      - group: 缺失来源与原因
      - text: SESSION 直接部门
      - table:
        - rowgroup:
          - 'row "上限 : 已设置上限，币种未核验 原生绑定 : 已读取原生来源"':
            - 'cell "上限 : 已设置上限，币种未核验"'
            - 'cell "原生绑定 : 已读取原生来源"'
          - 'row "已用金额 : 未知 消费来源 : 来源未提供"':
            - 'cell "已用金额 : 未知"'
            - 'cell "消费来源 : 来源未提供"'
          - 'row "来源核验 : 部分来源已读取 本层读取时间 : 2026-11-30T16:00:15.078127685Z"':
            - 'cell "来源核验 : 部分来源已读取"'
            - 'cell "本层读取时间 : 2026-11-30T16:00:15.078127685Z"'
          - 'row "周期开始 : 未知 原生重置时间 : 2026-12-31T16:00:00Z"':
            - 'cell "周期开始 : 未知"'
            - 'cell "原生重置时间 : 2026-12-31T16:00:00Z"'
          - 'row "周期时区 : Asia/Shanghai 周期核验 : 仅重置边界匹配，完整周期未核验"':
            - 'cell "周期时区 : Asia/Shanghai"'
            - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验"'
          - 'row "写入同步 : 原生写入回执与本地回读匹配 在途占用 : 未知"':
            - 'cell "写入同步 : 原生写入回执与本地回读匹配"'
            - 'cell "在途占用 : 未知"'
          - 'row "精确可用余额 : 未知"':
            - 'cell "精确可用余额 : 未知"'
      - strong: 原生数值，币种未核验
      - table:
        - rowgroup:
          - 'row "原生上限数值 : 2.0"':
            - 'cell "原生上限数值 : 2.0"'
          - 'row "原生已用数值 : 来源未提供"':
            - 'cell "原生已用数值 : 来源未提供"'
      - group: 缺失来源与原因
    - text: "部门日期统计 读取所选部门的单个原生 Tag，包含下级记录，不再相加祖先或子部门。日期采用原生标签，上海日界、币种和上报完整性尚未核验；金额仅供参考，不是当前预算消费、人民币费用或余额。 部门统计起始日期 :"
    - textbox "部门统计起始日期": 2026-10-27
    - text: "部门统计结束日期 :"
    - textbox "部门统计结束日期": 2026-11-02
    - button "查询部门日期"
    - button "刷新部门统计"
    - text: 每 60 秒刷新，页面隐藏时暂停。修改统计日期不改变预算周期。
    - alert: 部门原生统计来源未知 统计范围尚未完成隔离核验，请联系企业管理员。
```

# Test source

```ts
  138 |     proof.beforeTick = await deployment.budgetCycleTick('BEFORE', boundary);
  139 |     const before = await state();
  140 |     expect(before).toEqual(initial);
  141 |     checkpoint('actual-native-before-boundary-tick-preserves-positive-shared-counters');
  142 | 
  143 |     await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 30_000 });
  144 |     await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  145 |     await page.locator('[data-slot="model-selector-trigger"]').click();
  146 |     await page.getByRole('option', { name: modelName, exact: true }).click();
  147 |     await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  148 |     gate = await deployment.armBudgetResponseGate();
  149 |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  150 |     await expect.poll(() => deployment.budgetUpstreamArrived(gate!), { timeout: 30_000 }).toBe(true);
  151 |     expect((await state()).logs).toEqual(initial.logs);
  152 |     if (calendar) {
  153 |       await deployment.calendar!.set(deployment.calendar!.after);
  154 |       await calendar.setDesktopTime(deployment.calendar!.offsetMs);
  155 |     }
  156 |     proof.afterTick = await deployment.budgetCycleTick('AFTER', boundary);
  157 |     const reset = await accounted(1, 0);
  158 |     expect(reset.keys).toEqual(initial.keys);
  159 |     expect(reset.logs).toEqual(initial.logs);
  160 |     expect(reset.budgets.map((row: any) => [row.budget_id, row.max_budget, row.budget_duration])).toEqual(
  161 |       initial.budgets.map((row: any) => [row.budget_id, row.max_budget, row.budget_duration])
  162 |     );
  163 |     for (const budget of reset.budgets)
  164 |       expect(new Date(budget.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(
  165 |         new Date(proof.afterTick.nextReset).toISOString()
  166 |       );
  167 |     expect(new Date(reset.user.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(
  168 |       new Date(proof.afterTick.nextReset).toISOString()
  169 |     );
  170 |     expect(reset.user.max_budget).toBe(initial.user.max_budget);
  171 |     proof.reset = reset;
  172 |     if (calendar) {
  173 |       proof.javaAfterReset = await javaView(
  174 |         deployment.calendar!.after,
  175 |         new Date(proof.afterTick.nextReset).toISOString()
  176 |       );
  177 |       proof.serverClocksAfter = await serverClocks();
  178 |     }
  179 |     checkpoint('actual-native-reset-zeroes-linked-counters-and-advances-calendar-month-without-changing-key');
  180 | 
  181 |     await deployment.releaseBudgetResponseGate(gate);
  182 |     gate = undefined;
  183 |     await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  184 |     let late: any;
  185 |     await expect
  186 |       .poll(
  187 |         async () => {
  188 |           late = await state();
  189 |           return late.logs.length;
  190 |         },
  191 |         { timeout: 45_000 }
  192 |       )
  193 |       .toBe(2);
  194 |     const lateRows = late.logs.filter(
  195 |       (row: any) => !initial.logs.some((old: any) => old.request_id === row.request_id)
  196 |     );
  197 |     expect(lateRows).toHaveLength(1);
  198 |     expect(lateRows[0].spend).toBeGreaterThan(0);
  199 |     const settled = await accounted(2, lateRows[0].spend);
  200 |     expect(settled.keys).toEqual(initial.keys);
  201 |     expect(settled.budgets).toEqual(reset.budgets);
  202 |     for (const field of ['organization_id', 'team_id', 'user', 'request_tags'])
  203 |       expect(lateRows[0][field]).toEqual(initial.logs[0][field]);
  204 |     proof.afterLateWriter = settled;
  205 |     if (calendar) {
  206 |       expect(Date.parse(lateRows[0].start_time.replace(' ', 'T') + 'Z')).toBeLessThan(Date.parse(boundary));
  207 |       expect(Date.parse(lateRows[0].end_time.replace(' ', 'T') + 'Z')).toBeGreaterThanOrEqual(Date.parse(boundary));
  208 |       proof.javaAfterWriter = await javaView(
  209 |         deployment.calendar!.after,
  210 |         new Date(proof.afterTick.nextReset).toISOString()
  211 |       );
  212 |     }
  213 |     checkpoint('actual-original-app-server-response-after-reset-retains-identity-and-increments-current-counters');
  214 |     proof.repeatTick = await deployment.budgetCycleTick('AFTER', boundary);
  215 |     expect(await state()).toEqual(settled);
  216 |     checkpoint('second-same-boundary-tick-does-not-erase-late-positive-spend');
  217 |     if (calendar) {
  218 |       const managed = calendar.managementPage;
  219 |       await managed.goto('/admin/budgets?subjectType=DEPARTMENT&subjectId=' + calendar.departmentId);
  220 |       await managed.getByRole('button', { name: '调整额度', exact: true }).click();
  221 |       const dialog = managed.getByRole('dialog', { name: '调整当前预算上限', exact: true });
  222 |       await dialog.getByLabel('新上限（原生数值）', { exact: true }).fill('2');
  223 |       await dialog.getByLabel('操作原因', { exact: true }).fill('受控跨月后明确调额并核对当期基线');
  224 |       await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  225 |       await dialog.getByRole('checkbox').check();
  226 |       const response = managed.waitForResponse(
  227 |         r =>
  228 |           new URL(r.url()).pathname.endsWith('/budgets/DEPARTMENT/' + calendar.departmentId + ':adjust') &&
  229 |           r.request().method() === 'POST'
  230 |       );
  231 |       await dialog.getByRole('button', { name: '确认提交调额', exact: true }).click();
  232 |       const receipt = await response;
  233 |       expect(receipt.status()).toBe(202);
  234 |       const accepted = (await receipt.json()).data;
  235 |       await expect
  236 |         .poll(async () => (await calendar.api('GET', '/operations/' + accepted.operationId)).state, { timeout: 45_000 })
  237 |         .toBe('SUCCEEDED');
> 238 |       await expect(managed.getByText('额度已更新', { exact: true })).toBeVisible();
      |                                                                 ^ Error: expect(locator).toBeVisible() failed
  239 |       const intent = JSON.parse(
  240 |         await deployment.sql(
  241 |           "select row_to_json(x) from (select operation_id,baseline,send_state,write_ack_at,last_check_state from enterprise_ai_native_budget_intent where operation_id='" +
  242 |             accepted.operationId +
  243 |             "') x"
  244 |         )
  245 |       );
  246 |       expect(intent.write_ack_at).not.toBeNull();
  247 |       expect(intent.last_check_state).toBe('MATCHED');
  248 |       expect(new Date(intent.baseline.resetAt).toISOString()).toBe(new Date(proof.afterTick.nextReset).toISOString());
  249 |       expect(Date.parse(intent.baseline.observedAt)).toBeGreaterThanOrEqual(Date.parse(boundary));
  250 |       proof.afterCalendarAdjustment = {
  251 |         accepted,
  252 |         intent,
  253 |         view: await javaView(deployment.calendar!.after, new Date(proof.afterTick.nextReset).toISOString())
  254 |       };
  255 |       const adjustedLayer = proof.afterCalendarAdjustment.view.layers.find(
  256 |         (layer: any) => layer.subjectType === 'DEPARTMENT' && layer.subjectId === calendar.departmentId
  257 |       );
  258 |       expect(Number(adjustedLayer.nativeValues.maxBudget)).toBe(2);
  259 |       expect((await state()).keys).toEqual(initial.keys);
  260 |       await managed.screenshot({
  261 |         path: testInfo.outputPath('actual-native-calendar-budget-updated.png'),
  262 |         fullPage: true
  263 |       });
  264 |       checkpoint('actual-java-new-calendar-cycle-read-and-browser-adjustment-confirm-original-ACK-and-matching-read');
  265 |     }
  266 |     proof.accepted = true;
  267 |     return proof;
  268 |   } finally {
  269 |     if (gate) await deployment.releaseBudgetResponseGate(gate);
  270 |     await writeFile(
  271 |       testInfo.outputPath('actual-native-budget-cycle-proof.json'),
  272 |       JSON.stringify(proof, null, 2) + '\n'
  273 |     );
  274 |   }
  275 | }
  276 | 
```
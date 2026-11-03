import { expect, type Page, type TestInfo } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import type { NativeSessionDeployment } from './native-session.js';

/** Actual registered native reset job; only its clock is controlled, never serving/auth/writer time. */
export async function verifyNativeBudgetCycle({
  deployment,
  page,
  employeeId,
  modelName,
  testInfo
}: {
  deployment: NativeSessionDeployment;
  page: Page;
  employeeId: string;
  modelName: string;
  testInfo: TestInfo;
}) {
  expect(process.env.MANAGEMENT_NATIVE_BUDGET_CYCLE).toBe('true');
  expect(employeeId).toMatch(/^[1-9][0-9]*$/);
  const proof: Record<string, any> = {
    accepted: false,
    realCalendarRollover: false,
    clockScope: 'RESET_JOB_ONLY',
    mockEnterpriseLicense: true,
    syntheticUpstream: true,
    syntheticPrice: true,
    formalAcceptance: false,
    spendRowsInsertedByTest: 0,
    countersWrittenByTest: 0,
    paidSupplierCalls: 0,
    checkpoints: []
  };
  let gate: string | undefined;
  const checkpoint = (value: string) => {
    proof.checkpoints.push(value);
    console.log('NATIVE_BUDGET_CYCLE ' + value);
  };
  try {
    const nativeUser = await deployment.sql(
      "select native_id from enterprise_ai_native_subject where subject_type='USER' and subject_id=" + employeeId
    );
    expect(nativeUser).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    const state = async () =>
      JSON.parse(
        await deployment.nativeSql(`select json_build_object(
      'budgets',(select json_agg(x order by x.budget_id) from (select budget_id,max_budget,budget_duration,budget_reset_at::text from "LiteLLM_BudgetTable") x),
      'organizations',(select json_agg(x order by x.organization_id) from (select organization_id,budget_id,spend from "LiteLLM_OrganizationTable") x),
      'tags',(select json_agg(x order by x.tag_name) from (select tag_name,budget_id,spend from "LiteLLM_TagTable") x),
      'user',(select row_to_json(x) from (select user_id,spend,max_budget,budget_duration,budget_reset_at::text from "LiteLLM_UserTable" where user_id='${nativeUser}') x),
      'keys',(select json_agg(x order by x.key_alias) from (select md5(token) as token_fingerprint,key_alias,expires::text,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken") x),
      'logs',(select coalesce(json_agg(x order by x.request_id),'[]'::json) from (select request_id,spend,organization_id,team_id,"user",request_tags from "LiteLLM_SpendLogs" where "user"='${nativeUser}') x))`)
      );
    const counters = (value: any) =>
      [...value.organizations, ...value.tags, value.user].map(row => row.spend as number);
    const accounted = async (count: number, currentSpend?: number) => {
      let value: any;
      await expect
        .poll(
          async () => {
            value = await state();
            proof.lastObserved = value;
            if (value.logs.length !== count) return false;
            const spend = currentSpend ?? value.logs.reduce((sum: number, row: any) => sum + row.spend, 0);
            return counters(value).every(amount => Math.abs(amount - spend) < 1e-12);
          },
          { timeout: 45_000, message: 'Actual writer and each shared budget counter reach the expected phase' }
        )
        .toBe(true);
      return value;
    };
    const initial = await accounted(1);
    expect(initial.logs[0].spend).toBeGreaterThan(0);
    expect(initial.keys).toHaveLength(1);
    expect(initial.budgets.length).toBeGreaterThanOrEqual(3);
    const boundary = new Date(initial.budgets[0].budget_reset_at.replace(' ', 'T') + 'Z').toISOString();
    for (const budget of initial.budgets) {
      expect(budget.budget_duration).toBe('1mo');
      expect(new Date(budget.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(boundary);
    }
    expect(new Date(initial.user.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(boundary);
    proof.initial = initial;
    proof.beforeTick = await deployment.budgetCycleTick('BEFORE', boundary);
    const before = await state();
    expect(before).toEqual(initial);
    checkpoint('actual-native-before-boundary-tick-preserves-positive-shared-counters');

    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 30_000 });
    await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
    await page.locator('[data-slot="model-selector-trigger"]').click();
    await page.getByRole('option', { name: modelName, exact: true }).click();
    await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
    gate = await deployment.armBudgetResponseGate();
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
    await expect.poll(() => deployment.budgetUpstreamArrived(gate!), { timeout: 30_000 }).toBe(true);
    expect((await state()).logs).toEqual(initial.logs);
    proof.afterTick = await deployment.budgetCycleTick('AFTER', boundary);
    const reset = await accounted(1, 0);
    expect(reset.keys).toEqual(initial.keys);
    expect(reset.logs).toEqual(initial.logs);
    expect(reset.budgets.map((row: any) => [row.budget_id, row.max_budget, row.budget_duration])).toEqual(
      initial.budgets.map((row: any) => [row.budget_id, row.max_budget, row.budget_duration])
    );
    for (const budget of reset.budgets)
      expect(new Date(budget.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(
        new Date(proof.afterTick.nextReset).toISOString()
      );
    expect(new Date(reset.user.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(
      new Date(proof.afterTick.nextReset).toISOString()
    );
    expect(reset.user.max_budget).toBe(initial.user.max_budget);
    proof.reset = reset;
    checkpoint('actual-native-reset-zeroes-linked-counters-and-advances-calendar-month-without-changing-key');

    await deployment.releaseBudgetResponseGate(gate);
    gate = undefined;
    await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
    let late: any;
    await expect
      .poll(
        async () => {
          late = await state();
          return late.logs.length;
        },
        { timeout: 45_000 }
      )
      .toBe(2);
    const lateRows = late.logs.filter(
      (row: any) => !initial.logs.some((old: any) => old.request_id === row.request_id)
    );
    expect(lateRows).toHaveLength(1);
    expect(lateRows[0].spend).toBeGreaterThan(0);
    const settled = await accounted(2, lateRows[0].spend);
    expect(settled.keys).toEqual(initial.keys);
    expect(settled.budgets).toEqual(reset.budgets);
    for (const field of ['organization_id', 'team_id', 'user', 'request_tags'])
      expect(lateRows[0][field]).toEqual(initial.logs[0][field]);
    proof.afterLateWriter = settled;
    checkpoint('actual-original-app-server-response-after-reset-retains-identity-and-increments-current-counters');
    proof.repeatTick = await deployment.budgetCycleTick('AFTER', boundary);
    expect(await state()).toEqual(settled);
    checkpoint('second-same-boundary-tick-does-not-erase-late-positive-spend');
    proof.accepted = true;
    return proof;
  } finally {
    if (gate) await deployment.releaseBudgetResponseGate(gate);
    await writeFile(
      testInfo.outputPath('actual-native-budget-cycle-proof.json'),
      JSON.stringify(proof, null, 2) + '\n'
    );
  }
}

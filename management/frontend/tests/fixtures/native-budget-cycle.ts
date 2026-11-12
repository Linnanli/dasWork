import { expect, type Page, type TestInfo } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { prepareNativeTagBudgetLimit, verifyNativeBudgetBeforeTagCommit } from './native-budget-precommit.js';
import { scheduledCalendar } from './native-calendar-clock.js';
import type { NativeSessionDeployment } from './native-session.js';

/** Actual registered reset job. The explicit calendar variant controls every server wall clock. */
export async function verifyNativeBudgetCycle({
  deployment,
  page,
  employeeId,
  modelName,
  calendar,
  precommit = false,
  staleBudgetRedis = false,
  resetRedisGap = false,
  testInfo
}: {
  deployment: NativeSessionDeployment;
  page: Page;
  employeeId: string;
  modelName: string;
  calendar?: {
    departmentId: string;
    managementPage: Page;
    api: (method: string, path: string, body?: object, expected?: number) => Promise<any>;
    setDesktopTime: (offset: number) => Promise<void>;
  };
  precommit?: boolean;
  staleBudgetRedis?: boolean;
  resetRedisGap?: boolean;
  testInfo: TestInfo;
}) {
  expect(process.env.MANAGEMENT_NATIVE_BUDGET_CYCLE).toBe('true');
  expect(employeeId).toMatch(/^[1-9][0-9]*$/);
  const automatic = scheduledCalendar();
  const latePromptTokens = 100_010;
  const extraLateInputCost = (latePromptTokens - 10) * 0.00000101;
  const proof: Record<string, any> = {
    accepted: false,
    realCalendarRollover: false,
    clockScope: calendar ? 'CONTAINER_REALTIME' : 'RESET_JOB_ONLY',
    clockMode: calendar ? 'RUNNING_RELATIVE_OFFSET' : 'RESET_MODULE_DATETIME',
    resetTrigger: automatic ? 'NATIVE_INTERVAL_SCHEDULER' : 'OWNED_TEST_INVOCATION',
    mockEnterpriseLicense: true,
    syntheticUpstream: true,
    syntheticPrice: true,
    formalAcceptance: false,
    spendRowsInsertedByTest: 0,
    countersWrittenByTest: 0,
    paidSupplierCalls: 0,
    checkpoints: []
  };
  expect(Boolean(calendar)).toBe(Boolean(deployment.calendar));
  let gate: string | undefined;
  let releaseRedisReset: (() => Promise<void>) | undefined;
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
      'budgets',(select json_agg(x order by x.budget_id) from (select budget_id,max_budget,budget_duration,budget_reset_at::text from "LiteLLM_BudgetTable" where budget_id in (select budget_id from "LiteLLM_OrganizationTable" union select budget_id from "LiteLLM_TagTable")) x),
      'organizations',(select json_agg(x order by x.organization_id) from (select organization_id,budget_id,spend from "LiteLLM_OrganizationTable") x),
      'tags',(select json_agg(x order by x.tag_name) from (select tag_name,budget_id,spend from "LiteLLM_TagTable") x),
      'user',(select row_to_json(x) from (select user_id,spend,max_budget,budget_duration,budget_reset_at::text from "LiteLLM_UserTable" where user_id='${nativeUser}') x),
      'keys',(select json_agg(x order by x.key_alias) from (select md5(token) as token_fingerprint,key_alias,expires::text,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken") x),
      'logs',(select coalesce(json_agg(x order by x.request_id),'[]'::json) from (select request_id,spend,organization_id,team_id,"user",request_tags,"startTime"::text as start_time,"endTime"::text as end_time from "LiteLLM_SpendLogs" where "user"='${nativeUser}') x))`)
      );
    const javaView = async (at: string, end: string) => {
      if (!calendar) return;
      const view = await calendar.api('GET', '/budgets/effective?subjectType=USER&subjectId=' + employeeId);
      expect(Math.abs(Date.parse(view.asOf) - deployment.calendar!.now())).toBeLessThan(15_000);
      if (at === deployment.calendar!.before)
        expect(Date.parse(view.asOf)).toBeLessThan(Date.parse(deployment.calendar!.boundary));
      else expect(Date.parse(view.asOf)).toBeGreaterThanOrEqual(Date.parse(deployment.calendar!.boundary));
      expect(view.layers.length).toBeGreaterThanOrEqual(4);
      for (const layer of view.layers) {
        expect(layer.cycle.readiness).toBe('BOUNDARY_MATCHED');
        expect(new Date(layer.cycle.end).toISOString()).toBe(end);
        expect(new Date(layer.budgetResetAt).toISOString()).toBe(end);
      }
      return view;
    };
    const serverClocks = async () => {
      const samples: Record<string, number> = {
        javaDatabase: Number(await deployment.sql('select extract(epoch from clock_timestamp())::text')) * 1000,
        nativeDatabase: Number(await deployment.nativeSql('select extract(epoch from clock_timestamp())::text')) * 1000
      };
      for (const service of ['redis', 'delivery-redis']) {
        const parts = (
          await deployment.compose([
            'exec',
            '-T',
            service,
            'sh',
            '-c',
            'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli TIME'
          ])
        )
          .split('\n')
          .map(Number);
        expect(parts).toHaveLength(2);
        samples[service] = parts[0] * 1000 + parts[1] / 1000;
      }
      for (const value of Object.values(samples))
        expect(Math.abs(value - deployment.calendar!.now())).toBeLessThan(15_000);
      return samples;
    };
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
    let initial = await accounted(1);
    expect(initial.logs[0].spend).toBeGreaterThan(0);
    expect(initial.keys).toHaveLength(1);
    expect(initial.budgets.length).toBeGreaterThanOrEqual(3);
    const boundary = new Date(initial.budgets[0].budget_reset_at.replace(' ', 'T') + 'Z').toISOString();
    const boundaryMs = Date.parse(boundary);
    const nextMonth = new Date(boundaryMs + 8 * 3_600_000);
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
    let nextReset = new Date(nextMonth.getTime() - 8 * 3_600_000).toISOString();
    for (const budget of initial.budgets) {
      expect(budget.budget_duration).toBe('1mo');
      expect(new Date(budget.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(boundary);
    }
    expect(new Date(initial.user.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(boundary);
    const expectedLateSpend = initial.logs[0].spend + extraLateInputCost;
    const preparedLimit = resetRedisGap && calendar
      ? await prepareNativeTagBudgetLimit(deployment, calendar.departmentId, calendar.api, expectedLateSpend)
      : undefined;
    if (preparedLimit) initial = await accounted(1);
    proof.initial = initial;
    if (calendar) {
      expect(boundary).toBe(deployment.calendar!.boundary);
      proof.clockDependency = deployment.calendarDependency;
      proof.javaBefore = await javaView(deployment.calendar!.before, boundary);
      proof.serverClocksBefore = await serverClocks();
    }
    const faults = join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'session-faults');
    const scheduleFile = (name: string) => readFile(join(faults, name), 'utf8').then(raw => JSON.parse(raw));
    const observeScheduleFile = (name: string) => scheduleFile(name).catch(error => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    });
    const tags: string[] = initial.tags.map((tag: { tag_name: string }) => tag.tag_name);
    const redisTags = async () => {
      expect(tags.every(tag => /^[A-Za-z0-9_-]{1,128}$/.test(tag))).toBe(true);
      const raw = await deployment.compose(['exec', '-T', 'redis', 'sh', '-c',
        'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli -n 2 --json MGET "$@"', 'redis', ...tags.map(tag => 'spend:tag:' + tag)]);
      const amounts = JSON.parse(raw) as (string | null)[];
      expect(amounts).toHaveLength(tags.length);
      expect(amounts.every(amount => amount === null || (amount.trim() && Number.isFinite(Number(amount))))).toBe(true);
      return amounts.map(amount => amount === null ? null : Number(amount));
    };
    const waitForRedisAmount = async (amount: number) => {
      let amounts: (number | null)[] = [];
      await expect.poll(async () => {
        amounts = await redisTags();
        return amounts.every(value => value !== null && Math.abs(value - amount) < 1e-10);
      }, { timeout: 45_000 }).toBe(true);
      return amounts;
    };
    const waitForScheduledReset = async (timeout: number) => {
      await expect.poll(async () => {
        proof.scheduledRun = await observeScheduleFile('budget-scheduled-result.json');
        return proof.scheduledRun?.state;
      }, { timeout, intervals: [500, 1000], message: 'Fixed Native interval scheduler executes its own reset job' })
        .toBe('EXECUTED');
      expect(proof.scheduledRun.scheduledAt).toBe(proof.schedule.nextRun);
      expect(Date.parse(proof.scheduledRun.observedAt)).toBeGreaterThanOrEqual(boundaryMs);
    };
    const verifyTagCommit = async (finishRedisReset?: () => Promise<void>) => {
      expect(automatic && Boolean(calendar)).toBe(true);
      const precommitProof: Record<string, unknown> = {};
      proof.precommit = precommitProof;
      proof.accepted = await verifyNativeBudgetBeforeTagCommit({
        deployment, page, departmentId: calendar!.departmentId, api: calendar!.api,
        initial, state, redisTags, boundary: boundaryMs, proof: precommitProof, checkpoint, staleBudgetRedis,
        expectedLateSpend, beforeResetCounters: proof.redisBeforeResetWithRequestHeld,
        preparedLimit, finishRedisReset,
        releaseLateResponse: async () => {
          await deployment.releaseBudgetResponseGate(gate!);
          gate = undefined;
        }
      });
      return proof;
    };
    if (automatic) {
      proof.schedule = await scheduleFile('budget-schedule.json');
      expect(proof.schedule).toMatchObject({ jobId: 'reset_budget_job', timezone: 'Asia/Shanghai', resetTime: '00:00:00' });
      expect(proof.schedule.intervalSeconds).toBeGreaterThanOrEqual(597);
      expect(proof.schedule.intervalSeconds).toBeLessThanOrEqual(605);
      const dueAfterBoundary = Date.parse(proof.schedule.nextRun) - boundaryMs;
      console.log('NATIVE_BUDGET_SCHEDULE ' + JSON.stringify({ boundary, ...proof.schedule }));
      expect(dueAfterBoundary).toBeGreaterThanOrEqual(0);
      expect(dueAfterBoundary).toBeLessThan(65_000);
      proof.redisBeforeBoundary = await waitForRedisAmount(initial.logs[0].spend);
      await expect.poll(() => deployment.calendar!.now(), {
        timeout: 610_000, intervals: [1000], message: 'Running isolated clock reaches the last 25 seconds of the old month'
      }).toBeGreaterThanOrEqual(boundaryMs - 25_000);
    } else {
      proof.beforeTick = await deployment.budgetCycleTick('BEFORE', boundary);
    }
    const before = await state();
    expect(before).toEqual(initial);
    checkpoint(automatic ? 'positive-postgres-and-redis-counters-before-native-scheduled-boundary'
      : 'actual-native-before-boundary-tick-preserves-positive-shared-counters');

    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 30_000 });
    await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
    await page.locator('[data-slot="model-selector-trigger"]').click();
    await page.getByRole('option', { name: modelName, exact: true }).click();
    await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
    gate = await deployment.armBudgetResponseGate(precommit ? latePromptTokens : undefined);
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
    await expect.poll(() => deployment.budgetUpstreamArrived(gate!), { timeout: 30_000 }).toBe(true);
    expect((await state()).logs).toEqual(initial.logs);
    if (automatic) {
      proof.upstreamArrivedAt = new Date(deployment.calendar!.now()).toISOString();
      expect(Date.parse(proof.upstreamArrivedAt)).toBeLessThan(boundaryMs);
      const heldAmounts = await redisTags();
      proof.redisBeforeResetWithRequestHeld = heldAmounts;
      expect(heldAmounts.every(amount => amount !== null && amount > initial.logs[0].spend)).toBe(true);
      if (resetRedisGap) {
        const releaseFile = join(faults, 'budget-reset-before-redis.release');
        releaseRedisReset = () => writeFile(releaseFile, 'release\n');
        await expect.poll(async () => {
          proof.resetBeforeRedis = await observeScheduleFile('budget-reset-before-redis.json');
          return proof.resetBeforeRedis?.tagCounters;
        }, { timeout: 95_000, intervals: [500, 1000], message: 'Native cascade has committed and is about to clear Redis' })
          .toBe(tags.length);
        expect(Date.parse(proof.resetBeforeRedis.observedAt)).toBeGreaterThanOrEqual(boundaryMs);
        const committedReset = await state();
        Object.assign(proof.resetBeforeRedis, { tags: committedReset.tags, budgets: committedReset.budgets, redis: await redisTags() });
        expect(committedReset.tags).toEqual(initial.tags.map((tag: any) => ({ ...tag, spend: 0 })));
        expect(committedReset.keys).toEqual(initial.keys);
        expect(committedReset.logs).toEqual(initial.logs);
        for (const budget of committedReset.budgets)
          expect(new Date(budget.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(nextReset);
        expect(proof.resetBeforeRedis.redis).toEqual(heldAmounts);
        checkpoint('native-postgres-budget-reset-committed-while-old-redis-reservation-remains');
        return await verifyTagCommit(async () => {
          await releaseRedisReset!();
          releaseRedisReset = undefined;
          await waitForScheduledReset(15_000);
          proof.resetBeforeRedis.redisAfterInvalidation = await redisTags();
          checkpoint('native-scheduled-invalidation-ran-after-the-late-response-settled');
        });
      }
      await waitForScheduledReset(95_000);
    } else {
      if (calendar) {
        await deployment.calendar!.set(deployment.calendar!.after);
        await calendar.setDesktopTime(deployment.calendar!.offsetMs);
      }
      proof.afterTick = await deployment.budgetCycleTick('AFTER', boundary);
      nextReset = new Date(proof.afterTick.nextReset).toISOString();
    }
    const reset = await accounted(1, 0);
    if (automatic) {
      proof.redisAfterResetWithRequestHeld = await redisTags();
      expect(proof.redisAfterResetWithRequestHeld.every((amount: number | null) => amount === null || amount === 0)).toBe(true);
    }
    expect(reset.keys).toEqual(initial.keys);
    expect(reset.logs).toEqual(initial.logs);
    expect(reset.budgets.map((row: any) => [row.budget_id, row.max_budget, row.budget_duration])).toEqual(
      initial.budgets.map((row: any) => [row.budget_id, row.max_budget, row.budget_duration])
    );
    for (const budget of reset.budgets)
      expect(new Date(budget.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(nextReset);
    expect(new Date(reset.user.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(nextReset);
    expect(reset.user.max_budget).toBe(initial.user.max_budget);
    proof.reset = reset;
    if (calendar) {
      proof.javaAfterReset = await javaView(deployment.calendar!.after, nextReset);
      proof.serverClocksAfter = await serverClocks();
    }
    checkpoint('actual-native-reset-zeroes-linked-counters-and-advances-calendar-month-without-changing-key');

    if (precommit) return await verifyTagCommit();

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
    if (automatic) proof.redisAfterLateWriter = await redisTags();
    expect(settled.keys).toEqual(initial.keys);
    expect(settled.budgets).toEqual(reset.budgets);
    for (const field of ['organization_id', 'team_id', 'user', 'request_tags'])
      expect(lateRows[0][field]).toEqual(initial.logs[0][field]);
    proof.afterLateWriter = settled;
    if (calendar) {
      expect(Date.parse(lateRows[0].start_time.replace(' ', 'T') + 'Z')).toBeLessThan(Date.parse(boundary));
      expect(Date.parse(lateRows[0].end_time.replace(' ', 'T') + 'Z')).toBeGreaterThanOrEqual(Date.parse(boundary));
      proof.javaAfterWriter = await javaView(deployment.calendar!.after, nextReset);
    }
    checkpoint('actual-original-app-server-response-after-reset-retains-identity-and-increments-current-counters');
    if (automatic) {
      // Native can invalidate a counter at rollover. The next real admission must
      // include the late spend even when there is no Redis value before admission.
      const lateSpend = lateRows[0].spend as number;
      expect(proof.redisAfterLateWriter.every((amount: number | null) =>
        amount === null || Math.abs(amount - lateSpend) < 1e-10)).toBe(true);
      await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply again with session-chain-ok.');
      await page.getByRole('button', { name: '发送消息', exact: true }).click();
      await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 30_000 });
      const previousIds = new Set(settled.logs.map((row: any) => row.request_id));
      let following: any;
      await expect.poll(async () => {
        following = await state();
        return following.logs.length;
      }, { timeout: 45_000 }).toBe(3);
      const nextRow = following.logs.find((row: any) => !previousIds.has(row.request_id));
      expect(nextRow.spend).toBeGreaterThan(0);
      expect(Date.parse(nextRow.start_time.replace(' ', 'T') + 'Z')).toBeGreaterThanOrEqual(boundaryMs);
      proof.expectedRedisAfterNextRequest = lateSpend + nextRow.spend;
      proof.afterNextWriter = await accounted(3, proof.expectedRedisAfterNextRequest);
      expect(proof.afterNextWriter.keys).toEqual(initial.keys);
      proof.redisAfterNextWriter = await redisTags();
      proof.redisIncludesLateSpendOnNextAdmission = proof.redisAfterNextWriter.every((amount: number | null) =>
        amount !== null && Math.abs(amount - proof.expectedRedisAfterNextRequest) < 1e-10);
      checkpoint('next-real-request-tests-whether-shared-redis-includes-late-spend');
    } else {
      proof.repeatTick = await deployment.budgetCycleTick('AFTER', boundary);
      expect(await state()).toEqual(settled);
      checkpoint('second-same-boundary-tick-does-not-erase-late-positive-spend');
    }
    if (calendar) {
      const managed = calendar.managementPage;
      await managed.goto('/admin/budgets?subjectType=DEPARTMENT&subjectId=' + calendar.departmentId);
      await managed.getByRole('button', { name: '调整额度', exact: true }).click();
      const dialog = managed.getByRole('dialog', { name: '调整当前预算上限', exact: true });
      await dialog.getByLabel('新上限（原生数值）', { exact: true }).fill('2');
      await dialog.getByLabel('操作原因', { exact: true }).fill('受控跨月后明确调额并核对当期基线');
      await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
      await dialog.getByRole('checkbox').check();
      const response = managed.waitForResponse(
        r =>
          new URL(r.url()).pathname.endsWith('/budgets/DEPARTMENT/' + calendar.departmentId + ':adjust') &&
          r.request().method() === 'POST'
      );
      await dialog.getByRole('button', { name: '确认提交调额', exact: true }).click();
      const receipt = await response;
      expect(receipt.status()).toBe(202);
      const accepted = (await receipt.json()).data;
      await expect
        .poll(async () => (await calendar.api('GET', '/operations/' + accepted.operationId)).state, { timeout: 45_000 })
        .toBe('SUCCEEDED');
      // A refreshed budget scope can remount the panel; reopen the original operation through the public UI.
      await managed.getByRole('button', { name: '查看原调额进度', exact: true }).click();
      await expect(managed.getByText(accepted.operationId, { exact: true })).toBeVisible();
      await expect(managed.getByText('额度已更新', { exact: true })).toBeVisible();
      const intent = JSON.parse(
        await deployment.sql(
          "select row_to_json(x) from (select operation_id,baseline,send_state,write_ack_at,last_check_state from enterprise_ai_native_budget_intent where operation_id='" +
            accepted.operationId +
            "') x"
        )
      );
      expect(intent.write_ack_at).not.toBeNull();
      expect(intent.last_check_state).toBe('MATCHED');
      expect(new Date(intent.baseline.resetAt).toISOString()).toBe(nextReset);
      expect(Date.parse(intent.baseline.observedAt)).toBeGreaterThanOrEqual(Date.parse(boundary));
      proof.afterCalendarAdjustment = {
        accepted,
        intent,
        view: await javaView(deployment.calendar!.after, nextReset)
      };
      const adjustedLayer = proof.afterCalendarAdjustment.view.layers.find(
        (layer: any) => layer.subjectType === 'DEPARTMENT' && layer.subjectId === calendar.departmentId
      );
      expect(Number(adjustedLayer.nativeValues.maxBudget)).toBe(2);
      expect((await state()).keys).toEqual(initial.keys);
      await managed.screenshot({
        path: testInfo.outputPath('actual-native-calendar-budget-updated.png'),
        fullPage: true
      });
      checkpoint('actual-java-new-calendar-cycle-read-and-browser-adjustment-confirm-original-ACK-and-matching-read');
    }
    proof.accepted = !automatic || proof.redisIncludesLateSpendOnNextAdmission;
    return proof;
  } finally {
    proof.countersWrittenByTest = proof.precommit?.staleRedis?.counterWrites ?? 0;
    await releaseRedisReset?.();
    if (gate) await deployment.releaseBudgetResponseGate(gate);
    await writeFile(
      testInfo.outputPath('actual-native-budget-cycle-proof.json'),
      JSON.stringify(proof, null, 2) + '\n'
    );
  }
}

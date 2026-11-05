import { randomUUID } from 'node:crypto';
import type { TaskGenerationTrace, TaskRequestNativeLog, TaskRequestTrace, TaskTrace } from '../../src/api/enterprise/taskTraceTypes.js';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

test('响应夹具：原任务和多准入记录保持独立，关联缺失、错绑和失权不伪造完成结果', async ({ page, deployment }) => {
  const taskId = randomUUID(), requestId = randomUUID(), secondId = randomUUID(), logicalId = randomUUID(), at = new Date().toISOString();
  const task: TaskTrace = {
    contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', taskId, subjectType: 'USER', subjectId: '123',
    state: 'RUNNING', version: '7', createdAt: at, currentGeneration: '3', currentThreadId: 'trusted-thread-fixture',
    businessResultState: 'NOT_INTEGRATED', nativeAssociationState: 'UNLINKED', source: 'TRUSTED_BUSINESS_PG',
    evidenceStatus: 'PARTIAL', watermark: null, reasonCodes: ['SOURCE_WATERMARK_UNAVAILABLE'], asOf: at
  };
  const generation: TaskGenerationTrace = {
    taskId, generation: '3', threadId: 'trusted-thread-fixture', turnId: 'trusted-turn-fixture', modelId: '200', modelRevision: '1',
    policyEpoch: '2', state: 'RUNNING', createdAt: at, clockState: 'OPEN', openedAt: at, closedAt: null
  };
  const original: TaskRequestTrace = {
    requestId, logicalRequestId: logicalId, taskId, generation: '3', businessCredentialId: randomUUID(), bindingId: randomUUID(), leaseId: randomUUID(),
    threadId: 'trusted-thread-fixture', turnId: 'trusted-turn-fixture', state: 'UNKNOWN', version: '4', issuedAt: at,
    confirmationExpiresAt: at, confirmedAt: at, sendClaimedAt: at, nativeAssociationState: 'UNLINKED', nativeRequestId: null, nativeCallId: null,
    businessResultState: 'NOT_INTEGRATED'
  };
  const requests: string[] = [];
  let mode: 'UNKNOWN' | 'UPSTREAM_FINISHED' | 'MISMATCH' | 'FAILURE' | 'FORBIDDEN' = 'UNKNOWN', wrongGeneration = false;
  const native: TaskRequestNativeLog = {
    contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', requestId, taskId, generation: '3',
    businessCredentialId: original.businessCredentialId, requestVersion: '4', credentialVersion: '7', businessResultState: 'NOT_INTEGRATED',
    nativeObservation: { state: 'PRESENT', nativeRequestId: 'native-request-fixture', nativeCallId: logicalId,
      rawAmount: '0.000031234567890123', currencyEvidence: 'UNVERIFIED', nativeStatus: 'success', startedAt: at, endedAt: at, observedAt: at, source: 'LITELLM_SPEND_LOGS_V2',
      duration: { state: 'OBSERVED', milliseconds: '1234', source: 'LITELLM_SPEND_LOGS_V2_REQUEST_DURATION_MS', reasonCode: null },
      timeToFirstToken: { state: 'UNKNOWN', milliseconds: null, source: null, reasonCode: 'STREAMING_MODE_NOT_VERIFIED' } },
    reasonCodes: ['CURRENCY_NOT_VERIFIED', 'BUSINESS_RESULT_NOT_INTEGRATED'], asOf: at
  };
  let nativeMode: 'PRESENT' | 'MISSING' | 'UNKNOWN' | 'MISMATCH' | 'FAILURE' | 'FORBIDDEN' | 'ZERO' | 'NO_TIMING' | 'BAD_TIMING' | 'BAD_TTFT' | 'STALE_TIMING' = 'PRESENT', nativeReads = 0;
  page.on('request', request => { if (request.url().includes('/api/enterprise/ai/')) requests.push(request.method()); });
  await page.route('**/api/enterprise/ai/traces/tasks/' + taskId, route => route.fulfill({ json: { code: 200, data: task } }));
  await page.route('**/api/enterprise/ai/traces/tasks/' + taskId + '/generations?*', route => {
    const params = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: { code: 200, data: { items: [{ ...generation, ...(wrongGeneration ? { taskId: randomUUID() } : {}) }], total: 1, page: Number(params.get('page')), pageSize: 20, asOf: at } } });
  });
  await page.route('**/api/enterprise/ai/traces/tasks/' + taskId + '/requests?*', route => {
    expect(new URL(route.request().url()).searchParams.get('generation')).toBe('3');
    return route.fulfill({ json: { code: 200, data: { items: [original, { ...original, requestId: secondId }], total: 2, page: 1, pageSize: 20, asOf: at } } });
  });
  await page.route('**/api/enterprise/ai/tasks/' + taskId + '/execution-keys?*', route => route.fulfill({ json: { code: 200, data: { items: [], total: 0, page: 1, pageSize: 20, asOf: at } } }));
  await page.route('**/api/enterprise/ai/traces/requests/' + requestId, route => {
    expect(route.request().headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
    if (mode === 'FAILURE') return route.fulfill({ status: 503, json: { code: 503, message: '原请求暂不可读' } });
    if (mode === 'FORBIDDEN') return route.fulfill({ status: 403, json: { code: 'FORBIDDEN', message: '权限已撤销' } });
    return route.fulfill({ json: { code: 200, data: { ...original, ...(mode === 'MISMATCH' ? { taskId: randomUUID() } : { state: mode }) } } });
  });
  await page.route('**/api/enterprise/ai/traces/requests/' + requestId + '/native-log', route => {
    nativeReads++;expect(route.request().headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
    expect(new URL(route.request().url()).search).toBe('');
    if (nativeMode === 'FAILURE') return route.fulfill({ status: 503, json: { code: 503, message: '原生日志暂不可读' } });
    if (nativeMode === 'FORBIDDEN') return route.fulfill({ status: 403, json: { code: 'FORBIDDEN', message: '权限已撤销' } });
    const value: TaskRequestNativeLog = { ...native, nativeObservation: structuredClone(native.nativeObservation), ...(nativeMode === 'MISMATCH' ? { businessCredentialId: randomUUID() } : {}) };
    if (nativeMode === 'MISSING' || nativeMode === 'UNKNOWN') value.nativeObservation = { ...native.nativeObservation,
      state: nativeMode, nativeRequestId: null, nativeCallId: null, rawAmount: null, currencyEvidence: null, nativeStatus: null, startedAt: null, endedAt: null,
      duration: { state: 'UNKNOWN', milliseconds: null, source: null, reasonCode: 'NATIVE_LOG_NOT_PRESENT' },
      timeToFirstToken: { state: 'UNKNOWN', milliseconds: null, source: null, reasonCode: 'NATIVE_LOG_NOT_PRESENT' } };
    if (nativeMode === 'ZERO') value.nativeObservation.duration.milliseconds = '0';
    if (nativeMode === 'NO_TIMING') value.nativeObservation.duration = { state: 'UNKNOWN', milliseconds: null, source: null, reasonCode: 'NATIVE_DURATION_UNAVAILABLE_OR_INVALID' };
    if (nativeMode === 'BAD_TIMING') value.nativeObservation.duration.milliseconds = '2147483648';
    if (nativeMode === 'BAD_TTFT') value.nativeObservation.timeToFirstToken.milliseconds = '0';
    if (nativeMode === 'STALE_TIMING') value.nativeObservation.state = 'MISSING';
    return route.fulfill({ json: { code: 200, data: value } });
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/traces?taskId=' + taskId + '&generation=3');
  const taskCard = page.locator('.ant-card').filter({ has: page.getByText('受管任务事实', { exact: true }) }).last();
  const genCard = page.locator('.ant-card').filter({ has: page.getByText('原任务代次', { exact: true }) }).last();
  const requestCard = page.locator('.ant-card').filter({ has: page.getByText('原请求准入记录', { exact: true }) }).last();
  await expect(taskCard.getByText('运行中 / 7', { exact: true })).toBeVisible();
  await expect(genCard.getByRole('cell', { name: 'trusted-thread-fixture', exact: true })).toBeVisible();
  await expect(requestCard.getByRole('button', { name: requestId, exact: true })).toBeVisible();
  await expect(requestCard.getByRole('button', { name: secondId, exact: true })).toBeVisible();
  await expect(requestCard.getByRole('cell', { name: logicalId, exact: true })).toHaveCount(2);
  await requestCard.getByRole('button', { name: requestId, exact: true }).click();
  const detail = page.locator('.ant-card').filter({ has: page.getByText('原请求准入事实', { exact: true }) }).last();
  await expect(detail.getByText('结果未知 / 4', { exact: true })).toBeVisible();
  await expect(detail.getByText('UNLINKED · 可单独查回，未持久化关联', { exact: true })).toBeVisible();
  await expect(detail.getByRole('button')).toHaveCount(2);expect(nativeReads).toBe(0);
  await detail.getByRole('button', { name: '查回原生日志', exact: true }).click();
  const nativeCard = page.locator('.ant-card').filter({ has: page.getByText('原请求原生日志', { exact: true }) }).last();
  await expect(nativeCard.getByText('0.000031234567890123', { exact: true })).toBeVisible();
  await expect(nativeCard.getByText('原生计算费用（币种未核验）', { exact: true })).toBeVisible();
  await expect(nativeCard.getByText('原生调用成功', { exact: true })).toBeVisible();
  await expect(nativeCard.getByText('CNY', { exact: true })).toHaveCount(0);
  await expect(nativeCard.getByText('1234 毫秒', { exact: true })).toBeVisible();
  await expect(nativeCard.getByText('未知：日志来源尚不能核验流式模式及首 token 时间', { exact: true })).toBeVisible();
  const nativeRefresh = nativeCard.getByRole('button', { name: '刷新原生日志', exact: true });
  nativeMode = 'ZERO';await nativeRefresh.click();await expect(nativeCard.getByText('0 毫秒', { exact: true })).toBeVisible();
  nativeMode = 'NO_TIMING';await nativeRefresh.click();
  await expect(nativeCard.getByText('未知：原生耗时缺失或无效', { exact: true })).toBeVisible();
  await expect(nativeCard.getByText('0.000031234567890123', { exact: true })).toBeVisible();
  for (const state of ['BAD_TIMING', 'BAD_TTFT', 'STALE_TIMING'] as const) {
    nativeMode = state;await nativeRefresh.click();
    await expect(nativeCard.getByText('追踪响应与所选任务或请求不符，已隐藏', { exact: true })).toBeVisible();
    await expect(nativeCard.getByText('0.000031234567890123', { exact: true })).toHaveCount(0);
    await expect(nativeCard.getByText('1234 毫秒', { exact: true })).toHaveCount(0);
  }
  for (const state of ['MISSING', 'UNKNOWN', 'MISMATCH', 'FAILURE'] as const) {
    nativeMode = state;await nativeRefresh.click();
    await expect(nativeCard.getByText(state === 'MISSING' ? '本次未查到原生日志' : state === 'UNKNOWN' ? '原生来源不可核验' : state === 'MISMATCH' ? '追踪响应与所选任务或请求不符，已隐藏' : '原生日志暂不可读', { exact: true })).toBeVisible();
    await expect(nativeCard.getByText('0.000031234567890123', { exact: true })).toHaveCount(0);
    await expect(nativeCard.getByText('native-request-fixture', { exact: true })).toHaveCount(0);
    await expect(nativeCard.getByText('1234 毫秒', { exact: true })).toHaveCount(0);
  }
  nativeMode = 'PRESENT';await nativeRefresh.click();
  await expect(nativeCard.getByText('0.000031234567890123', { exact: true })).toBeVisible();
  const refresh = detail.getByRole('button', { name: '刷新原请求', exact: true });
  mode = 'UPSTREAM_FINISHED'; await refresh.click();
  await expect(detail.getByText('网关传输已结束 / 4', { exact: true })).toBeVisible();
  await expect(detail.getByText('业务完成结果', { exact: true })).toBeVisible();
  mode = 'MISMATCH'; await refresh.click();
  await expect(detail.getByText('追踪响应与所选任务或请求不符，已隐藏')).toBeVisible();
  await expect(detail.getByText(logicalId, { exact: true })).toHaveCount(0);
  await expect(page.getByText('0.000031234567890123', { exact: true })).toHaveCount(0);
  mode = 'FAILURE'; await refresh.click();
  await expect(detail.getByText('原请求暂不可读')).toBeVisible();
  await expect(detail.getByText(logicalId, { exact: true })).toHaveCount(0);
  mode = 'UNKNOWN'; await refresh.click();
  await expect(detail.getByText(logicalId, { exact: true })).toBeVisible();
  wrongGeneration = true; await genCard.getByRole('button', { name: '刷新任务代次', exact: true }).click();
  await expect(genCard.getByText('追踪响应与所选任务或请求不符，已隐藏')).toBeVisible();
  await expect(genCard.getByRole('cell', { name: 'trusted-thread-fixture', exact: true })).toHaveCount(0);
  nativeMode = 'FORBIDDEN';await nativeCard.getByRole('button', { name: '刷新原生日志', exact: true }).click();
  await expect(page.getByText('任务凭据查询权限已失效', { exact: true })).toBeVisible();
  await expect(page.getByText(logicalId, { exact: true })).toHaveCount(0);
  await expect(page.getByText('0.000031234567890123', { exact: true })).toHaveCount(0);
  expect(requests.length).toBeGreaterThan(8);expect(requests.every(method => method === 'GET')).toBe(true);
  expect(await deployment.sql('select count(*) from enterprise_ai_native_request_hold')).toBe('0');
});

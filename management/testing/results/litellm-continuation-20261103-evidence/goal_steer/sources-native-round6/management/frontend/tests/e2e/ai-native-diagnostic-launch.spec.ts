// Historical L12/L13/report-based activation flows are deferred; current retirement is covered by ai-diagnostic-retirement.spec.ts.
import { randomUUID } from 'node:crypto';
import type {
  NativeDiagnosticPreflight,
  NativeModelCheckFacts,
  NativePriceView,
  OperationView
} from '../../src/api/enterprise/aiTypes.js';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

test.skip('响应夹具：检查只由显式命令受理，未知结果使用原内容，桌面链接及报告不授生产资格', async ({
  page,
  admin,
  deployment
}) => {
  const model = await admin.post('/enterprise/ai/models', {
    commandId: randomUUID(),
    reason: '检查入口浏览器测试',
    alias: 'check-' + randomUUID().slice(0, 8),
    displayName: '受限诊断入口'
  });
  const operationId = randomUUID(),
    at = new Date().toISOString(),
    contractVersion = 'LITELLM_NATIVE_V1';
  const price: NativePriceView = {
    contractVersion,
    executionBackend: 'LITELLM_DB_API',
    id: randomUUID(),
    modelId: model.id,
    revision: '101',
    modelRevision: '201',
    currency: 'CNY',
    costCatalogId: null,
    costCatalogVersion: null,
    costCatalogDigest: null,
    costCatalogState: 'UNKNOWN',
    effectiveCostDigest: 'c'.repeat(64),
    fields: [],
    sourceRefs: [],
    effectiveAt: at,
    evidenceStatus: 'UNKNOWN',
    missingFields: [],
    nativeCostObservation: null
  };
  const preflight: NativeDiagnosticPreflight = {
    contractVersion,
    executionBackend: 'LITELLM_DB_API',
    modelId: model.id,
    modelRevision: '201',
    priceRevision: '101',
    configDigest: 'a'.repeat(64),
    effectiveCostDigest: 'c'.repeat(64),
    checkedAt: at,
    workerProjection: {
      state: 'UNAVAILABLE',
      declaredContainerProcesses: 0,
      checkedAt: null,
      manifestSha256: null,
      trustSha256: null,
      mapCaptureIds: [],
      censusCaptureIds: []
    },
    diagnosticSubject: {
      state: 'CURRENT_SOURCE',
      maxCheckBudgetCny: '0.10',
      sourceSha256: null,
      budgetPathSha256: null
    },
    state: 'BLOCKED',
    blockedReasons: ['NATIVE_CNY_SOURCE_UNVERIFIED']
  };
  const operation: OperationView = {
    executionBackend: 'LITELLM_DB_API',
    originCommandId: randomUUID(),
    id: operationId,
    kind: 'MODEL_CHECK',
    targetId: model.id,
    version: '2',
    state: 'SUCCEEDED',
    phase: 'COMPLETED',
    desiredRevision: '201',
    previousRevision: null,
    result: null,
    error: null,
    cleanupState: 'CONFIRMED',
    updatedAt: at,
    retryAfterSeconds: 60,
    allowedActions: []
  };
  const facts: NativeModelCheckFacts = {
    contractVersion,
    executionBackend: 'LITELLM_DB_API',
    operationId,
    checkId: randomUUID(),
    modelId: model.id,
    modelRevision: '201',
    priceRevision: '101',
    deploymentId: randomUUID(),
    configDigest: 'a'.repeat(64),
    effectiveCostDigest: 'c'.repeat(64),
    suiteId: 'native-v1',
    suiteVersion: '1',
    maxCalls: 7,
    expiresAt: at,
    state: 'SUCCEEDED',
    phase: 'COMPLETED',
    keyState: 'ACKNOWLEDGED',
    keyVisibility: 'MISSING',
    keyIdentityState: 'NOT_VISIBLE',
    keyCleanupState: 'ABSENT_OBSERVED',
    keyCleanupClaimedAt: at,
    asOf: at,
    maxBudgetCny: '0.05',
    nativeSpendObservation: null,
    callClaims: [],
    reportBinding: { state: 'CURRENT', reasonCode: null },
    functionalResult: {
      state: 'PASSED',
      runtimeClosed: true,
      receivedAt: at,
      source: 'SIGNED_TRUSTED_MAIN_V1',
      sendClaimCount: 7,
      actualUpstreamSendCount: 'UNKNOWN',
      providerStopped: 'UNKNOWN',
      costState: 'UNVERIFIED',
      productionQualified: false,
      qualificationBlockedReasons: ['NATIVE_DIAGNOSTIC_FEES_UNVERIFIED'],
      cases: [
        'connection',
        'chinese',
        'tools_request',
        'tools_result',
        'multi_turn_first',
        'multi_turn_second',
        'streaming',
        'input_limit'
      ].map(caseId => ({ caseId, state: 'PASSED', reason: null }))
    }
  };
  let ready = false,
    queries = 0,
    preflightReads = 0;
  const bodies: Array<Record<string, unknown>> = [];
  await page.route('**/api/enterprise/ai/models/' + model.id + '/prices**', route => {
    expect(route.request().method()).toBe('GET');
    expect(route.request().headers()['x-daswork-ai-contract']).toBe(contractVersion);
    const detail = new URL(route.request().url()).pathname.endsWith('/101');
    return route.fulfill({
      json: { code: 200, data: detail ? price : { items: [price], total: 1, page: 1, pageSize: 20, asOf: at } }
    });
  });
  await page.route('**/api/enterprise/ai/models/' + model.id + '/prices/101/diagnostic-preflight', route => {
    preflightReads++;
    expect(route.request().method()).toBe('GET');
    return route.fulfill({
      json: {
        code: 200,
        data: {
          ...preflight,
          state: ready ? 'READY' : 'BLOCKED',
          blockedReasons: ready ? [] : preflight.blockedReasons
        }
      }
    });
  });
  await page.route('**/api/enterprise/ai/models/' + model.id + '/checks', route => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().headers()['x-daswork-ai-contract']).toBe(contractVersion);
    const body = route.request().postDataJSON() as Record<string, unknown>;
    bodies.push(body);
    if (bodies.length === 1) return route.fulfill({ status: 503, json: { code: 503, message: '检查受理回执丢失' } });
    return route.fulfill({
      status: 202,
      json: {
        code: 200,
        data: {
          commandId: body.commandId,
          operationId,
          kind: 'MODEL_CHECK',
          targetId: model.id,
          state: 'ACCEPTED',
          acceptedAt: at,
          pollAfterSeconds: 2
        }
      }
    });
  });
  await page.route('**/api/enterprise/commands/*', route => {
    queries++;
    expect(route.request().method()).toBe('GET');
    expect(route.request().url()).toContain(String(bodies[0].commandId));
    return route.fulfill({ status: 404, json: { code: 404, message: '尚未查到原命令' } });
  });
  await page.route('**/api/enterprise/ai/operations/' + operationId, route =>
    route.fulfill({ json: { code: 200, data: operation } })
  );
  await page.route('**/api/enterprise/ai/native-model-checks/' + operationId, route => {
    expect(route.request().method()).toBe('GET');
    return route.fulfill({ json: { code: 200, data: facts } });
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?modelId=' + model.id);
  await page.getByRole('button', { name: '选择价格并检查', exact: true }).click();
  await page.getByRole('button', { name: '101', exact: true }).click();
  await page.getByRole('button', { name: '核对诊断前置条件', exact: true }).click();
  const submit = page.getByRole('button', { name: '创建原检查操作', exact: true });
  await expect(submit).toBeDisabled();
  expect(bodies).toHaveLength(0);
  ready = true;
  await page.getByRole('button', { name: '核对诊断前置条件', exact: true }).click();
  await expect(submit).toBeEnabled();
  await page.getByLabel('本次费用上限（CNY），最高 0.10', { exact: true }).fill('0.11');
  await page.getByLabel('检查原因', { exact: true }).fill('原检查受理响应夹具');
  await submit.click();
  await expect(page.getByText('请输入不超过原定上限的正数，最多两位小数。', { exact: true })).toBeVisible();
  expect(bodies).toHaveLength(0);
  await page.getByLabel('本次费用上限（CNY），最高 0.10', { exact: true }).fill('0.05');
  await submit.click();
  await expect(page.getByText('检查受理回执丢失', { exact: true })).toBeVisible();
  expect(bodies).toHaveLength(1);
  await expect(submit).toBeDisabled();
  const readsBeforeRetry = preflightReads;
  await page.getByRole('button', { name: '查询原操作结果', exact: true }).click();
  await page.getByRole('button', { name: '重试原操作（相同编号）', exact: true }).click();
  await expect(page.getByText('功能结果：通过', { exact: true })).toBeVisible();
  expect(queries).toBe(1);
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toEqual(bodies[0]);
  expect(preflightReads).toBe(readsBeforeRetry);
  expect(bodies[0]).toMatchObject({
    maxBudgetCny: '0.05',
    modelRevision: '201',
    priceRevision: '101',
    expectedVersion: String(model.version)
  });
  await expect(page.getByRole('link', { name: '在桌面打开原检查', exact: true })).toHaveAttribute(
    'href',
    `daswork://model-diagnostics/${operationId}`
  );
  await expect(page.getByText('尚未取得资格', { exact: true })).toBeVisible();
  await expect(page.getByText('本次诊断的原生费用尚未核验', { exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: '输入超限拒绝', exact: true })).toBeVisible();
  await expect(page.getByText('当前绑定匹配（生产资格另行核对）', { exact: true })).toBeVisible();
  // Independent authority projection is a response fixture; a functional PASSED never changes it by itself.
  facts.functionalResult!.productionQualified = true;
  facts.functionalResult!.qualificationBlockedReasons = [];
  await page.getByRole('button', { name: '重新读取诊断事实', exact: true }).click();
  await expect(page.getByText('当前符合资格', { exact: true })).toBeVisible();
  facts.reportBinding = { state: 'CHANGED', reasonCode: 'NATIVE_CHECK_BINDING_CHANGED' };
  facts.functionalResult!.productionQualified = false;
  facts.functionalResult!.qualificationBlockedReasons = ['NATIVE_CHECK_BINDING_CHANGED'];
  await page.getByRole('button', { name: '重新读取诊断事实', exact: true }).click();
  await expect(page.getByText('绑定已变化，需重新检查', { exact: true })).toBeVisible();
  expect(bodies).toHaveLength(2);
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
});

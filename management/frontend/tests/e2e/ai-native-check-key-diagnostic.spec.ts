import { randomUUID } from 'node:crypto';
import type {
  NativeModelCheckFacts,
  NativeModelCheckKeyDiagnostic,
  OperationView
} from '../../src/api/enterprise/aiTypes.js';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

test('响应夹具：检查凭据只读快照、未知清值、错绑隐藏及失权清除', async ({ page, admin, deployment }) => {
  const model = await admin.post('/enterprise/ai/models', {
    commandId: randomUUID(),
    reason: '凭据只读界面验证',
    alias: 'key-read-' + randomUUID().slice(0, 8),
    displayName: '凭据诊断'
  });
  const operationId = randomUUID(),
    checkId = randomUUID(),
    deploymentId = randomUUID(),
    at = new Date().toISOString();
  const facts: NativeModelCheckFacts = {
    contractVersion: 'LITELLM_NATIVE_V1',
    executionBackend: 'LITELLM_DB_API',
    operationId,
    checkId,
    modelId: model.id,
    modelRevision: '1',
    priceRevision: '2',
    deploymentId,
    configDigest: 'a'.repeat(64),
    effectiveCostDigest: 'b'.repeat(64),
    suiteId: 'main-client-appserver',
    suiteVersion: '1',
    maxCalls: 7,
    expiresAt: at,
    state: 'SUCCEEDED',
    phase: 'CLEANUP',
    keyState: 'ACKNOWLEDGED',
    keyVisibility: 'UNKNOWN',
    keyIdentityState: 'NOT_VISIBLE',
    keyCleanupState: 'UNKNOWN',
    keyCleanupClaimedAt: at,
    asOf: at,
    maxBudgetCny: '0.05',
    nativeSpendObservation: null,
    callClaims: [],
    functionalResult: null,
    reportBinding: { state: 'CURRENT', reasonCode: null }
  };
  const operation: OperationView = {
    executionBackend: 'LITELLM_DB_API',
    originCommandId: randomUUID(),
    id: operationId,
    kind: 'MODEL_CHECK',
    targetId: model.id,
    version: '2',
    state: 'SUCCEEDED',
    phase: 'CLEANUP',
    desiredRevision: '1',
    previousRevision: null,
    result: null,
    error: null,
    cleanupState: 'CONFIRMED',
    updatedAt: at,
    retryAfterSeconds: 60,
    allowedActions: []
  };
  const view: NativeModelCheckKeyDiagnostic = {
    contractVersion: 'LITELLM_NATIVE_V1',
    executionBackend: 'LITELLM_DB_API',
    purpose: 'MODEL_DIAGNOSTIC',
    operationId,
    checkId,
    businessCredentialId: checkId,
    plannedAt: at,
    issuanceClaimedAt: at,
    nativeCreatedAt: null,
    expiresAt: at,
    issuedSubjects: {
      organizationId: 'dw-org-read-fixture',
      userId: 'dw-diagnostic-read-fixture',
      teamId: 'dw-team-read-fixture',
      ancestorTags: ['dw-root', 'dw-parent', 'dw-leaf'],
      organizationVersion: '3',
      policyEpoch: '4'
    },
    currentSubjectsState: 'NOT_OBSERVED',
    issuedModel: {
      modelId: model.id,
      modelRevision: '1',
      priceRevision: '2',
      deploymentId,
      route: `dw-model-${model.id}-r1-p2`,
      allowedEndpoints: ['/responses', '/v1/responses']
    },
    currentModelBinding: { state: 'CURRENT', reasonCode: null },
    currentAuthorizationState: 'NOT_CHECKED',
    operationState: 'SUCCEEDED',
    operationPhase: 'CLEANUP',
    businessRevokedAt: null,
    nativeObservation: {
      visibility: 'PRESENT',
      identityState: 'MATCHED',
      expiresAt: '2026-10-22T12:34:56Z',
      observedAt: at,
      source: 'LITELLM_KEY_LIST'
    },
    cleanup: { state: 'UNKNOWN', sendClaimedAt: at },
    reasonCodes: ['CURRENT_AUTHORIZATION_NOT_CHECKED'],
    asOf: at
  };
  let mode: 'PRESENT' | 'UNKNOWN' | 'MISSING' | 'MISMATCH' | 'FAILURE' | 'FORBIDDEN' = 'PRESENT';
  const requests: string[] = [];
  page.on('request', request => {
    if (request.url().includes('/api/enterprise/ai/native-model-checks/')) requests.push(request.method());
  });
  await page.route('**/api/enterprise/ai/operations/' + operationId, route =>
    route.fulfill({ json: { code: 200, data: operation } })
  );
  await page.route('**/api/enterprise/ai/native-model-checks/' + operationId, route =>
    route.fulfill({ json: { code: 200, data: facts } })
  );
  await page.route('**/api/enterprise/ai/native-model-checks/' + operationId + '/execution-key', route => {
    expect(route.request().method()).toBe('GET');
    expect(route.request().headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
    if (mode === 'FAILURE') return route.fulfill({ status: 503, json: { code: 503, message: '凭据事实读取暂不可用' } });
    if (mode === 'FORBIDDEN')
      return route.fulfill({ status: 403, json: { code: 'FORBIDDEN', message: '管理员权限已撤销' } });
    return route.fulfill({
      json: {
        code: 200,
        data: {
          ...view,
          ...(mode === 'MISMATCH' ? { checkId: randomUUID() } : {}),
          ...(mode === 'UNKNOWN' || mode === 'MISSING'
            ? {
                nativeObservation: {
                  ...view.nativeObservation,
                  visibility: mode,
                  identityState: 'NOT_VISIBLE',
                  expiresAt: null
                },
                cleanup: { state: mode === 'MISSING' ? 'ABSENT_OBSERVED' : 'UNKNOWN', sendClaimedAt: at }
              }
            : {})
        }
      }
    });
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?operationId=' + operationId);
  await expect(page.getByRole('link', { name: '在桌面打开原检查', exact: true })).toHaveCount(0);
  const card = page
    .locator('.ant-card')
    .filter({ has: page.getByText('执行凭据诊断', { exact: true }) })
    .last();
  await expect(card.getByText('dw-diagnostic-read-fixture', { exact: true })).toBeVisible();
  await expect(card.getByText('dw-root → dw-parent → dw-leaf', { exact: true })).toBeVisible();
  await expect(card.getByText('2026-10-22T12:34:56Z', { exact: true })).toBeVisible();
  await expect(card.getByText('当前执行授权', { exact: true })).toBeVisible();
  await expect(card.getByRole('button')).toHaveCount(1);
  const refresh = card.getByRole('button', { name: '重新读取凭据事实', exact: true });
  mode = 'UNKNOWN';
  await refresh.click();
  await expect(card.getByText('查回未知', { exact: true })).toBeVisible();
  await expect(card.getByText('2026-10-22T12:34:56Z', { exact: true })).toHaveCount(0);
  mode = 'MISSING';
  await refresh.click();
  await expect(card.getByText('已观察到缺失', { exact: true })).toBeVisible();
  await expect(card.getByText('最近查回缺失不证明从未签发或调用。', { exact: false })).toBeVisible();
  mode = 'MISMATCH';
  await refresh.click();
  await expect(card.getByText('凭据事实与所选检查身份不一致，已隐藏')).toBeVisible();
  await expect(card.getByText('dw-diagnostic-read-fixture', { exact: true })).toHaveCount(0);
  mode = 'FAILURE';
  await refresh.click();
  await expect(card.getByText('凭据事实读取暂不可用')).toBeVisible();
  await expect(card.getByText('dw-diagnostic-read-fixture', { exact: true })).toHaveCount(0);
  mode = 'PRESENT';
  await refresh.click();
  await expect(card.getByText('dw-diagnostic-read-fixture', { exact: true })).toBeVisible();
  mode = 'FORBIDDEN';
  await refresh.click();
  await expect(page.getByText('dw-diagnostic-read-fixture', { exact: true })).toHaveCount(0);
  expect(requests.length).toBeGreaterThanOrEqual(7);
  expect(requests.every(method => method === 'GET')).toBe(true);
  expect(await deployment.sql('select count(*) from enterprise_ai_native_model_check_key_claim')).toBe('0');
});

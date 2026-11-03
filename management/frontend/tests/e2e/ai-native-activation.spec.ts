// Historical L12/L13/report-based activation flows are deferred; current retirement is covered by ai-diagnostic-retirement.spec.ts.
import { randomUUID } from 'node:crypto';
import type { ImpactPreview, NativeModelCheckFacts, OperationView } from '../../src/api/enterprise/aiTypes.js';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

for (const rollback of [false, true]) {
  const action = rollback ? '回退' : '激活';
  test.skip(`响应夹具：${action}显示真实阻断，丢回执后仅使用原命令和原候选显式重试`, async ({ page, admin, deployment }) => {
    const model = await admin.post('/enterprise/ai/models', {
      commandId: randomUUID(),
      reason: '激活入口浏览器测试',
      alias: 'activate-' + randomUUID().slice(0, 8),
      displayName: '激活候选'
    });
    const at = new Date().toISOString(),
      operationId = randomUUID(),
      checkId = randomUUID();
    const check: NativeModelCheckFacts = {
      contractVersion: 'LITELLM_NATIVE_V1',
      executionBackend: 'LITELLM_DB_API',
      operationId: randomUUID(),
      checkId,
      modelId: model.id,
      modelRevision: '201',
      priceRevision: '101',
      deploymentId: randomUUID(),
      configDigest: 'a'.repeat(64),
      effectiveCostDigest: 'b'.repeat(64),
      suiteId: 'main-client-appserver',
      suiteVersion: '1',
      maxCalls: 7,
      expiresAt: at,
      state: 'SUCCEEDED',
      phase: 'CLEANUP',
      keyState: 'ACKNOWLEDGED',
      keyVisibility: 'MISSING',
      keyIdentityState: 'NOT_VISIBLE',
      keyCleanupState: 'ABSENT_OBSERVED',
      keyCleanupClaimedAt: at,
      asOf: at,
      maxBudgetCny: '0.05',
      nativeSpendObservation: null,
      callClaims: [],
      functionalResult: {
        state: 'PASSED',
        runtimeClosed: true,
        receivedAt: at,
        source: 'SIGNED_TRUSTED_MAIN_V1',
        cases: [],
        sendClaimCount: 7,
        actualUpstreamSendCount: 'UNKNOWN',
        providerStopped: 'UNKNOWN',
        costState: 'UNVERIFIED',
        productionQualified: false,
        qualificationBlockedReasons: ['NATIVE_QUALIFICATION_COST_SOURCE_UNAVAILABLE']
      }
    };
    const preview: ImpactPreview = {
      previewId: randomUUID(),
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      action: 'MODEL_ACTIVATE',
      targetId: model.id,
      versions: {
        model: String(model.version),
        provider: '1',
        grant: null,
        control: '1',
        organization: '1',
        ancestors: []
      },
      counts: {
        modelCount: 1,
        affectedUserCount: null,
        lostUserCount: null,
        gainedUserCount: null,
        defaultLostUserCount: null,
        runningTaskCount: null,
        unknownDependencyCount: null,
        asOf: at
      },
      samples: [],
      warnings: ['ACTIVATION_DOES_NOT_GRANT_MODEL_PERMISSION'],
      blockedReasons: [rollback ? 'NATIVE_ROLLBACK_TARGET_UNAVAILABLE' : 'QUALIFICATION_NOT_CONNECTED']
    };
    const operation: OperationView = {
      executionBackend: 'LITELLM_DB_API',
      originCommandId: randomUUID(),
      id: operationId,
      kind: 'MODEL_ACTIVATE',
      targetId: model.id,
      version: '2',
      state: 'SUCCEEDED',
      phase: 'COMMITTING',
      desiredRevision: '201',
      previousRevision: null,
      result: { appliedVersion: '2', policyEpoch: '2', appliedAt: at },
      error: null,
      cleanupState: 'NOT_REQUIRED',
      updatedAt: at,
      retryAfterSeconds: 60,
      allowedActions: []
    };
    let qualifiedFixture = false,
      queries = 0,
      previewReads = 0;
    const bodies: Array<Record<string, unknown>> = [];
    await page.route('**/api/enterprise/ai/native-model-checks/by-model/' + model.id + '**', route =>
      route.fulfill({ json: { code: 200, data: { items: [check], total: 1, page: 1, pageSize: 20, asOf: at } } })
    );
    await page.route('**/api/enterprise/ai/impacts:preview', route => {
      previewReads++;
      expect(route.request().postDataJSON()).toEqual({
        action: 'MODEL_ACTIVATE',
        targetId: model.id,
        expectedVersion: String(model.version),
        proposed: { revision: '201', priceRevision: '101', checkId, ...(rollback ? { rollback: true } : {}) }
      });
      return route.fulfill({
        json: { code: 200, data: { ...preview, blockedReasons: qualifiedFixture ? [] : preview.blockedReasons } }
      });
    });
    await page.route('**/api/enterprise/ai/models/' + model.id + (rollback ? '/rollback' : '/activate'), route => {
      expect(route.request().method()).toBe('POST');
      expect(route.request().headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
      const body = route.request().postDataJSON() as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) return route.fulfill({ status: 503, json: { code: 503, message: '激活受理回执丢失' } });
      return route.fulfill({
        status: 202,
        json: {
          code: 200,
          data: {
            commandId: body.commandId,
            operationId,
            kind: 'MODEL_ACTIVATE',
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
      expect(route.request().url()).toContain(String(bodies[0].commandId));
      return route.fulfill({ status: 404, json: { code: 404, message: '尚未查到原命令' } });
    });
    await page.route('**/api/enterprise/ai/operations/' + operationId, route =>
      route.fulfill({ json: { code: 200, data: operation } })
    );
    await loginPage(page, 'test.admin');
    await page.goto('/admin/models?modelId=' + model.id);
    await page.getByRole('button', { name: '启用或切换映射', exact: true }).click();
    await page.getByRole('button', { name: rollback ? '回退到此版本' : '预览激活', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: rollback ? '回退模型版本' : '启用或切换模型' });
    await dialog.getByLabel(action + '原因', { exact: true }).fill('确认原候选和原报告');
    await dialog.getByRole('button', { name: '预览' + action, exact: true }).click();
    await expect(
      dialog.getByText(rollback ? '此版本没有历史激活回执，或已是当前活动版本' : '模型资格来源尚未接入', {
        exact: true
      })
    ).toBeVisible();
    const submit = dialog.getByRole('button', { name: new RegExp('确认' + action + '$') });
    await expect(submit).toBeDisabled();
    expect(bodies).toHaveLength(0);
    qualifiedFixture = true;
    await dialog.getByRole('button', { name: '预览' + action, exact: true }).click();
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(dialog.getByText('激活受理回执丢失', { exact: true })).toBeVisible();
    await expect(submit).toBeDisabled();
    expect(bodies).toHaveLength(1);
    await dialog.getByRole('button', { name: '查询原操作结果', exact: true }).click();
    await dialog.getByRole('button', { name: '重试原操作（相同编号）', exact: true }).click();
    await expect(page.getByText('模型激活', { exact: true })).toBeVisible();
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[0]).toMatchObject({
      modelRevision: '201',
      priceRevision: '101',
      checkId,
      previewId: preview.previewId,
      expectedVersion: String(model.version),
      reason: '确认原候选和原报告'
    });
    expect(queries).toBe(1);
    expect(previewReads).toBe(2);
    await page.getByRole('button', { name: '重新读取进度', exact: true }).click();
    expect(bodies).toHaveLength(2);
    expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
  });
}

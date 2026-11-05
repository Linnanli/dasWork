import { randomUUID } from 'node:crypto';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

test('显式资格响应夹具：当前条件、独立价格未核验及变化分别展示，查询失败隐藏旧结果', async ({
  page,
  admin,
  deployment
}) => {
  const model = await admin.post('/enterprise/ai/models', {
    commandId: randomUUID(),
    reason: '资格交互夹具',
    alias: 'qualification-' + randomUUID().slice(0, 8),
    displayName: '资格交互模型'
  });
  const path = '/api/enterprise/ai/models/' + model.id + '/configuration/qualification';
  const actual = await fetch(deployment.baseURL + path, {
    headers: { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
  });
  expect(actual.status).toBe(200);
  const initial = (await actual.json()).data;
  expect(initial.state).toBe('BLOCKED');
  expect(initial.blockedReasons).toEqual(['NATIVE_CONFIGURATION_UNCONFIRMED']);
  const unauthorized = await fetch(deployment.baseURL + path, {
    headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
  });
  expect(unauthorized.status).toBe(401);
  const unknownQuery = await fetch(deployment.baseURL + path + '?checkId=caller', {
    headers: { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
  });
  expect(unknownQuery.status).toBe(400);
  let state = 'CONFIGURATION_READY',
    reads = 0;
  await page.route('**' + path, async route => {
    expect(route.request().method()).toBe('GET');
    expect(route.request().headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
    reads++;
    if (state === 'HTTP_FAILURE')
      return route.fulfill({
        status: 503,
        json: { code: 503, errorCode: 'TEST_READ_FAILURE', msg: '合成资格查询失败' }
      });
    return route.fulfill({
      json: {
        code: 200,
        data: {
          contractVersion: 'LITELLM_NATIVE_V1',
          executionBackend: 'LITELLM_DB_API',
          modelId: model.id,
          modelVersion: model.version,
          configurationCommandId: randomUUID(),
          mappingRevision: '1',
          healthCommandId: randomUUID(),
          healthState: 'PASSED',
          healthObservedAt: '2026-10-31T00:00:00Z',
          state,
          blockedReasons:
            state === 'CONFIGURATION_READY'
              ? []
              : state === 'SUPERSEDED'
                ? ['MODEL_QUALIFICATION_SOURCE_CHANGED']
                : ['NATIVE_CNY_SOURCE_UNVERIFIED'],
          priceEvidence: state === 'CONFIGURATION_READY' ? 'REVIEWED_CNY' : 'UNVERIFIED',
          observedAt: state === 'SUPERSEDED' ? null : '2026-10-31T00:00:00Z',
          scope: 'MANAGEMENT_CHANNEL_CONFIGURATION'
        }
      }
    });
  });
  let inferencePosts = 0;
  page.on('request', request => {
    if (
      request.method() !== 'GET' &&
      /\/(health|activate|rollback|qualification)$/.test(new URL(request.url()).pathname)
    )
      inferencePosts++;
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?modelId=' + model.id);
  const card = page.getByTestId('native-current-qualification');
  await expect(card.getByText('当前配置条件已满足', { exact: true })).toBeVisible();
  await expect(card.getByText(/当前费率匹配独立审核依据/)).toBeVisible();
  const query = card.getByRole('button', { name: /查询当前配置资格$/ });
  for (const [next, label] of [
    ['BLOCKED', '当前配置条件尚未满足'],
    ['SUPERSEDED', '核对期间配置或凭据已变化，请重新查询'],
    ['HTTP_FAILURE', '本次查询失败，旧资格结果已隐藏。']
  ]) {
    state = next;
    const before = reads;
    await expect(query).toHaveAttribute('aria-busy', 'false');
    await query.click();
    await expect.poll(() => reads).toBeGreaterThan(before);
    await expect(card.getByText(label, { exact: true })).toBeVisible();
    await expect(card.getByText('当前配置条件已满足', { exact: true })).toHaveCount(0);
    await expect(card.getByText(/当前费率匹配独立审核依据/)).toHaveCount(0);
  }
  expect(inferencePosts).toBe(0);
});

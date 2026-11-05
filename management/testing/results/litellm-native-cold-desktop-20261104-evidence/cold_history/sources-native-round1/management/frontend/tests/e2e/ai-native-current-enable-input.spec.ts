import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { EnableNativeCurrentModel, NativeCurrentModelActivationView } from '../../src/api/enterprise/aiTypes.js';
import { test, expect, loginPage, type Enterprise } from '../fixtures/enterprise.js';

// Browser/transport responses are explicit fixtures, not native activation evidence.
async function fixture(page: Page, admin: Enterprise) {
  const model = await admin.post('/enterprise/ai/models', {
    commandId: randomUUID(),
    reason: '当前启用交互夹具',
    alias: 'current-enable-' + randomUUID().slice(0, 8),
    displayName: '当前启用模型'
  });
  const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' } as const;
  const h = {
    model,
    version: model.version as string,
    configuration: randomUUID(),
    configurationMatches: true,
    qualification: 'CONFIGURATION_READY',
    post: 'SUCCESS',
    read: 'CONFIRMED',
    current: true,
    posts: [] as EnableNativeCurrentModel[],
    reads: [] as string[],
    genericReads: 0,
    legacyWrites: 0,
    original: undefined as EnableNativeCurrentModel | undefined
  };
  const path = '/api/enterprise/ai/models/' + model.id;
  await page.route(new RegExp(path + '(?:\\?.*)?$'), route =>
    route.fulfill({
      json: { code: 200, data: { ...model, version: h.version } }
    })
  );
  await page.route('**' + path + '/configuration', route =>
    route.fulfill({
      json: {
        code: 200,
        data: {
          ...contract,
          modelId: model.id,
          modelVersion: h.version,
          commandId: h.configurationMatches ? h.configuration : randomUUID(),
          mappingRevision: '1',
          state: 'SAVED',
          current: true,
          readState: 'MATCHED',
          observedAt: '2026-11-01T00:00:00Z',
          overrides: {},
          priceSource: '交互夹具',
          errorCode: null
        }
      }
    })
  );
  await page.route('**' + path + '/configuration/qualification', route =>
    h.qualification === 'HTTP_FAILURE'
      ? route.fulfill({ status: 503, json: { code: 503, msg: '合成资格读取失败' } })
      : route.fulfill({
          json: {
            code: 200,
            data: {
              ...contract,
              modelId: model.id,
              modelVersion: h.version,
              configurationCommandId: h.configuration,
              mappingRevision: '1',
              healthCommandId: randomUUID(),
              healthState: 'PASSED',
              healthObservedAt: '2026-11-01T00:00:00Z',
              state: h.qualification,
              blockedReasons: h.qualification === 'CONFIGURATION_READY' ? [] : ['NATIVE_CNY_SOURCE_UNVERIFIED'],
              priceEvidence: h.qualification === 'CONFIGURATION_READY' ? 'REVIEWED_CNY' : 'UNVERIFIED',
              observedAt: '2026-11-01T00:00:00Z',
              scope: 'MANAGEMENT_CHANNEL_CONFIGURATION'
            }
          }
        })
  );
  await page.route('**' + path + '/configuration/enable*', async route => {
    const request = route.request();
    expect(request.headers()['x-daswork-ai-contract']).toBe(contract.contractVersion);
    if (request.method() === 'POST') {
      h.original = request.postDataJSON();
      h.posts.push(h.original!);
      expect(Object.keys(h.original!).sort()).toEqual([
        'commandId',
        'configurationCommandId',
        'contractVersion',
        'executionBackend',
        'expectedVersion',
        'reason'
      ]);
      expect(h.original!.contractVersion).toBe(contract.contractVersion);
      expect(h.original!.executionBackend).toBe(contract.executionBackend);
      h.version = String(BigInt(h.version) + 1n);
      if (h.post === 'CONFLICT') {
        h.configuration = randomUUID();
        return route.fulfill({ status: 409, json: { code: 409, msg: '合成版本冲突' } });
      }
      if (h.post === 'LOST') return route.fulfill({ status: 503, json: { code: 503, msg: '合成启用回执丢失' } });
    } else {
      expect(request.method()).toBe('GET');
      const id = new URL(request.url()).searchParams.get('commandId');
      expect(id).toBe(h.original?.commandId);
      h.reads.push(id!);
      if (h.read === 'ABSENT') return route.fulfill({ status: 404, json: { code: 404, msg: '未查到原结果' } });
      if (h.read === 'FAILURE') return route.fulfill({ status: 503, json: { code: 503, msg: '合成启用查询失败' } });
      if (h.read === 'FORBIDDEN') return route.fulfill({ status: 403, json: { code: 403, msg: '管理员已撤权' } });
    }
    const value: NativeCurrentModelActivationView = {
      ...contract,
      modelId: model.id,
      commandId: h.read === 'WRONG' ? randomUUID() : h.original!.commandId,
      configurationCommandId: h.original!.configurationCommandId,
      modelVersion: h.version,
      state: request.method() === 'POST' ? 'VERIFYING' : (h.read as NativeCurrentModelActivationView['state']),
      current: h.current,
      errorCode: h.read === 'UNVERIFIED' ? 'NATIVE_CURRENT_ENABLE_UNCONFIRMED' : null
    };
    return route.fulfill({ json: { code: 200, data: value } });
  });
  await page.route('**/api/enterprise/commands/*', route => {
    h.genericReads++;
    return route.abort();
  });
  page.on('request', request => {
    if (request.method() !== 'GET' && /\/(activate|rollback|checks|prices)$/.test(new URL(request.url()).pathname))
      h.legacyWrites++;
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?modelId=' + model.id);
  const card = page.getByTestId('native-current-qualification');
  await expect(card.getByText('当前配置条件已满足', { exact: true })).toBeVisible();
  return { h, card, submit: card.getByRole('button', { name: '启用当前配置', exact: true }) };
}

test('当前启用：专用 GET 确认终态，刷新后按原编号查回，查询失败隐藏旧结果', async ({ page, admin }) => {
  const { h, card, submit } = await fixture(page, admin);
  h.read = 'VERIFYING';
  await expect(submit).toBeEnabled();
  expect(h.posts).toHaveLength(0);
  await card.getByLabel('启用原因', { exact: true }).fill('  明确启用当前配置  ');
  await submit.click();
  await expect(card.getByText('原启用仍待核对', { exact: true })).toBeVisible();
  await expect(submit).toBeDisabled();
  expect(h.posts[0].reason).toBe('明确启用当前配置');
  expect(h.posts[0].configurationCommandId).toBe(h.configuration);
  expect(h.posts[0].expectedVersion).toBe(h.model.version);
  expect(h.genericReads).toBe(0);
  const query = card.getByRole('button', { name: '查询原启用结果', exact: true });
  h.read = 'CONFIRMED';
  await query.click();
  await expect(card.getByText('原启用已确认，仍为当前绑定', { exact: true })).toBeVisible();
  h.read = 'FAILURE';
  await query.click();
  await expect(card.getByText('原结果查询失败，旧启用回执已隐藏。请保留编号继续查询。', { exact: true })).toBeVisible();
  await expect(card.getByText('原启用已确认，仍为当前绑定', { exact: true })).toHaveCount(0);
  await expect(submit).toBeDisabled();
  h.read = 'CONFIRMED';
  h.current = false;
  await page.reload();
  await card.getByLabel('原启用命令编号', { exact: true }).fill(h.original!.commandId);
  await query.click();
  await expect(card.getByText('原启用已确认，当前绑定已变化', { exact: true })).toBeVisible();
  expect(h.posts).toHaveLength(1);
  expect(h.genericReads).toBe(0);
  expect(h.legacyWrites).toBe(0);
});

test('当前启用丢响应：404 与错误命令回执均不能重发，未确认后须明确新命令重核', async ({ page, admin }) => {
  const { h, card, submit } = await fixture(page, admin);
  h.post = 'LOST';
  h.read = 'ABSENT';
  await card.getByLabel('启用原因', { exact: true }).fill('丢响应交互');
  await submit.click();
  await expect(card.getByText('合成启用回执丢失', { exact: true })).toBeVisible();
  const query = card.getByRole('button', { name: '查询原操作结果', exact: true });
  for (let i = 0; i < 2; i++) {
    await query.click();
    await expect(card.getByText('未查到原操作结果，请保留编号继续查询；不会重发命令。', { exact: true })).toBeVisible();
    await expect(submit).toBeDisabled();
    await expect(card.getByRole('button', { name: '重试原操作（相同编号）', exact: true })).toHaveCount(0);
  }
  h.read = 'WRONG';
  await query.click();
  await expect(card.getByText('启用回执与原命令不符，请查询原结果', { exact: true })).toBeVisible();
  await expect(submit).toBeDisabled();
  h.read = 'VERIFYING';
  await query.click();
  await expect(card.getByText('原启用仍待核对', { exact: true })).toBeVisible();
  h.read = 'UNVERIFIED';
  await card.getByRole('button', { name: '查询原启用结果', exact: true }).click();
  await expect(card.getByText('原启用未确认', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: '查询当前配置资格', exact: true }).click();
  await expect(submit).toBeEnabled();
  expect(h.posts).toHaveLength(1);
  h.post = 'SUCCESS';
  h.read = 'CONFIRMED';
  await submit.click();
  await expect(card.getByText('原启用已确认，仍为当前绑定', { exact: true })).toBeVisible();
  expect(h.posts).toHaveLength(2);
  expect(h.posts[1].commandId).not.toBe(h.posts[0].commandId);
  expect(h.posts[1].expectedVersion).toBe(String(BigInt(h.model.version) + 1n));
  expect(h.genericReads).toBe(0);
  expect(h.legacyWrites).toBe(0);
});

test('当前启用冲突：须重查当前版本和配置再明确提交，不回退旧激活入口', async ({ page, admin }) => {
  const { h, card, submit } = await fixture(page, admin);
  const before = h.configuration;
  h.post = 'CONFLICT';
  await card.getByLabel('启用原因', { exact: true }).fill('版本冲突交互');
  await submit.click();
  await expect(
    card.getByText('配置或版本已变化，请查询当前配置资格并重新确认后再提交。', { exact: true })
  ).toBeVisible();
  await expect(submit).toBeDisabled();
  await card.getByRole('button', { name: '查询当前配置资格', exact: true }).click();
  await expect(submit).toBeEnabled();
  expect(h.configuration).not.toBe(before);
  expect(h.posts).toHaveLength(1);
  h.post = 'SUCCESS';
  await submit.click();
  await expect(card.getByText('原启用已确认，仍为当前绑定', { exact: true })).toBeVisible();
  expect(h.posts[1].configurationCommandId).toBe(h.configuration);
  expect(h.posts[1].expectedVersion).toBe(String(BigInt(h.model.version) + 1n));
  expect(h.posts[1].commandId).not.toBe(h.posts[0].commandId);
  expect(h.legacyWrites).toBe(0);
});

test('当前启用：资格失败隐藏旧通过并禁止提交，原结果查询撤权后清除表单', async ({ page, admin }) => {
  const { h, card, submit } = await fixture(page, admin);
  const refresh = card.getByRole('button', { name: '查询当前配置资格', exact: true });
  for (const state of ['BLOCKED', 'HTTP_FAILURE']) {
    h.qualification = state;
    await refresh.click();
    await expect(submit).toBeDisabled();
    await expect(card.getByText('当前配置条件已满足', { exact: true })).toHaveCount(0);
  }
  h.qualification = 'CONFIGURATION_READY';
  await refresh.click();
  await expect(submit).toBeEnabled();
  await card.getByLabel('启用原因', { exact: true }).fill('撤权交互');
  await submit.click();
  await expect(card.getByText('原启用已确认，仍为当前绑定', { exact: true })).toBeVisible();
  h.read = 'FORBIDDEN';
  await card.getByRole('button', { name: '查询原启用结果', exact: true }).click();
  await expect(page.getByText('模型管理权限或会话已失效', { exact: true })).toBeVisible();
  await expect(card).toHaveCount(0);
  expect(h.posts).toHaveLength(1);
});

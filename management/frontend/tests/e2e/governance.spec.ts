import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { Draft, DraftFields } from '../../src/api/enterprise/governanceTypes.js';
import { test, expect, loginPage, type Enterprise } from '../fixtures/enterprise.js';
const path = '/enterprise/ai/governance/policies';
// Test-only values. They do not qualify or supply production D04/D06 sources.
const fields = (): DraftFields => ({
  name: '真实后端治理草稿',
  description: '浏览器实际校验',
  scope: { subjectType: 'ENTERPRISE', subjectId: '1', actions: ['MODEL_SEND'] },
  content: {
    schemaVersion: 1,
    adapter: 'AGT_FLAT_RULES_V1',
    combination: 'DENY_CONFIRM_WARN_ALLOW_V1',
    limits: {
      totalToolCalls: 10,
      concurrentToolCalls: 1,
      activeSeconds: 30,
      consecutiveTechnicalFailures: 2,
      cooldownSeconds: 5,
      probeConcurrency: 1
    },
    rules: [
      {
        ruleId: 'PUBLIC_MODEL',
        stages: ['MODEL_PRE'],
        when: { action: 'MODEL_SEND', classification: 'PUBLIC' },
        decision: 'ALLOW',
        reason: '测试允许规则',
        confirmation: null
      },
      {
        ruleId: 'RESTRICTED_MODEL',
        stages: ['MODEL_PRE'],
        when: { action: 'MODEL_SEND', classification: 'RESTRICTED' },
        decision: 'DENY',
        reason: '测试拒绝规则',
        confirmation: null
      }
    ],
    samples: ['PUBLIC', 'RESTRICTED'].map((classification, index) => ({
      sampleId: `sample-${index}`,
      facts: {
        stage: 'MODEL_PRE',
        action: 'MODEL_SEND',
        workspaceRelation: 'NONE',
        classification,
        destinationKind: 'MODEL',
        artifactState: 'NONE',
        resourceRef: 'synthetic-resource',
        destinationRef: 'synthetic-model'
      },
      expectedDecision: index ? 'DENY' : 'ALLOW',
      expectedRuleIds: [index ? 'RESTRICTED_MODEL' : 'PUBLIC_MODEL']
    }))
  }
});
const mutation = () => ({ commandId: randomUUID(), reason: '浏览器隔离测试' });
async function seed(admin: Enterprise) {
  return (await admin.post(path, { ...mutation(), ...fields() })) as Draft;
}
async function open(page: Page) {
  await loginPage(page, 'test.admin');
  await page.goto('/admin/governance');
  await page.getByRole('button', { name: '编辑草稿', exact: true }).click();
  return page.getByRole('dialog');
}
test('真实草稿编辑、样例通过、来源未接入阻止发布且影响客户端数未知', async ({ page, admin }) => {
  const draft = await seed(admin);
  const dialog = await open(page);
  await dialog.getByLabel('策略名称', { exact: true }).fill('浏览器修改治理草稿');
  await dialog.getByLabel('本次操作原因', { exact: true }).fill('核对并保存治理范围');
  await expect(dialog.getByRole('button', { name: '运行实际校验', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: '保存草稿', exact: true }).click();
  await expect(dialog.getByText('已保存草稿版本 2', { exact: true })).toBeVisible();
  const saved = await admin.get(`${path}/${draft.policyId}`);
  expect(saved.name).toBe('浏览器修改治理草稿');
  expect(saved.content.rules[0].ruleId).toBe('PUBLIC_MODEL');
  await dialog.getByRole('button', { name: '运行实际校验', exact: true }).click();
  await expect(dialog.getByText('实际校验结果 · 草稿版本 2', { exact: true })).toBeVisible();
  await expect(dialog.getByText('通过', { exact: true })).toHaveCount(2);
  await expect(dialog.getByText('CLASSIFICATIONS_CATALOG_NOT_CONFIGURED', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '预览发布影响', exact: true }).click();
  await expect(dialog.getByText('未知（完整客户端清单未接入）', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '确认发布新版本', exact: true })).toBeDisabled();
  await dialog.getByLabel('策略说明', { exact: true }).fill('变更使旧校验失效');
  await expect(dialog.getByText('实际校验结果 · 草稿版本 2', { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '预览发布影响', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: '预览发布影响', exact: true })).not.toHaveClass(/ant-btn-loading/);
});
test('真实保存已提交但回执丢失，查询原命令恢复且只写一次', async ({ page, admin, deployment }) => {
  const draft = await seed(admin);
  const dialog = await open(page);
  const sent: string[] = [];
  await page.route(`**/api${path}/${draft.policyId}`, async route => {
    if (route.request().method() !== 'PUT') {
      await route.continue();
      return;
    }
    sent.push(route.request().postDataJSON().commandId);
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    await route.abort('failed');
  });
  await dialog.getByLabel('策略名称', { exact: true }).fill('实际落库但回执丢失');
  await dialog.getByLabel('本次操作原因', { exact: true }).fill('测试原命令恢复');
  await dialog.getByRole('button', { name: '保存草稿', exact: true }).click();
  await expect(dialog.getByText('操作结果待确认', { exact: true })).toBeVisible();
  await expect(dialog.getByLabel('策略名称', { exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: '查询原操作结果', exact: true }).click();
  await expect(dialog.getByText('已保存草稿版本 2', { exact: true })).toBeVisible();
  expect(sent).toHaveLength(1);
  expect((await admin.get(`${path}/${draft.policyId}`)).version).toBe('2');
  expect(
    await deployment.sql(
      `select count(*) from enterprise_audit where action='AI_GOVERNANCE_SAVE' and object_id='${draft.policyId}'`
    )
  ).toBe('1');
});
test('实际版本冲突保留输入，读取后显式重新保存，旧校验不可用', async ({ page, admin }) => {
  const draft = await seed(admin);
  const dialog = await open(page);
  await dialog.getByLabel('策略名称', { exact: true }).fill('保留我的草稿输入');
  await dialog.getByLabel('本次操作原因', { exact: true }).fill('冲突后核对');
  await admin.api('PUT', `${path}/${draft.policyId}`, {
    ...mutation(),
    ...fields(),
    name: '另一管理员已修改',
    expectedVersion: draft.version
  });
  await dialog.getByRole('button', { name: '保存草稿', exact: true }).click();
  await expect(dialog.getByText(/草稿已变化/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: '保存草稿', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: '读取当前版本并保留输入', exact: true }).click();
  await expect(dialog.getByText(/已读取服务器版本 2/)).toBeVisible();
  await expect(dialog.getByLabel('策略名称', { exact: true })).toHaveValue('保留我的草稿输入');
  await dialog.getByRole('button', { name: '保存草稿', exact: true }).click();
  await expect(dialog.getByText('已保存草稿版本 3', { exact: true })).toBeVisible();
  expect((await admin.get(`${path}/${draft.policyId}`)).name).toBe('保留我的草稿输入');
});
test('样例不一致显示实际决策和命中；真实发布请求仍被服务端阻断', async ({ page, admin }) => {
  const input = fields();
  input.content.samples.push({
    ...structuredClone(input.content.samples[0]),
    sampleId: 'sample-positive'
  });
  input.content.samples[0].expectedDecision = 'DENY';
  const draft = await admin.post(path, { ...mutation(), ...input });
  const dialog = await open(page);
  await dialog.getByLabel('本次操作原因', { exact: true }).fill('检查实际样例差异');
  await dialog.getByRole('button', { name: '运行实际校验', exact: true }).click();
  await expect(dialog.getByText('不一致', { exact: true })).toBeVisible();
  await expect(dialog.getByText('POLICY_SAMPLES_FAILED', { exact: true })).toBeVisible();
  await expect(dialog.getByText('PUBLIC_MODEL · 允许 · 测试允许规则', { exact: true })).toHaveCount(2);
  const validated = await admin.post(`${path}/${draft.policyId}/validations`, {
    ...mutation(),
    expectedVersion: draft.version
  });
  const preview = await admin.post(`${path}/${draft.policyId}/preview`, {
    expectedVersion: draft.version,
    validationId: validated.validationId
  });
  await admin.post(
    `${path}/${draft.policyId}/publications`,
    {
      ...mutation(),
      expectedVersion: draft.version,
      validationId: validated.validationId,
      previewId: preview.previewId
    },
    409
  );
  expect((await admin.get(`${path}/${draft.policyId}/publications`)).total).toBe(0);
});
test('全新草稿不填造 D06 参数，生成编号只读，关闭需明确放弃', async ({ page, admin }) => {
  void admin;
  await loginPage(page, 'test.admin');
  await page.goto('/admin/governance');
  await page.getByRole('button', { name: '新建治理策略', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('工具调用总数', { exact: true })).toHaveValue('');
  await dialog.getByRole('button', { name: '添加规则', exact: true }).click();
  await expect(dialog.getByLabel('规则 ID', { exact: true })).toHaveAttribute('readonly', '');
  await expect(dialog.getByLabel('规则 ID', { exact: true })).toHaveValue(/^RULE_[A-F0-9]{32}$/);
  await expect(dialog.getByLabel('样例 ID', { exact: true })).toHaveCount(2);
  await dialog.getByRole('button', { name: '关闭编辑器', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await dialog.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(dialog.getByLabel('规则 ID', { exact: true })).toHaveValue(/^RULE_[A-F0-9]{32}$/);
  await dialog.getByRole('button', { name: '关闭编辑器', exact: true }).click();
  await dialog.getByRole('button', { name: '放弃并清除输入', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await admin.get(path)).total).toBe(0);
});
test('真实空加载清单保留未知覆盖率；无权限时关闭编辑器', async ({ page, admin }) => {
  await seed(admin);
  const dialog = await open(page);
  await dialog.getByRole('button', { name: '关闭编辑器', exact: true }).click();
  await page.getByRole('tab', { name: '客户端加载状态', exact: true }).click();
  await expect(page.getByText('完整客户端清单与在线状态未知', { exact: true })).toBeVisible();
  await expect(page.getByText('暂无记录', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: '策略与草稿', exact: true }).click();
  await page.getByRole('button', { name: '编辑草稿', exact: true }).click();
  await page.route(`**/api${path}/*/validations`, route =>
    route.fulfill({
      status: 403,
      json: { code: 403, errorCode: 'BROWSER_ACCESS_LOST_FIXTURE', message: '页面权限变化夹具' }
    })
  );
  await page.getByRole('dialog').getByLabel('本次操作原因', { exact: true }).fill('权限变化测试');
  await page.getByRole('dialog').getByRole('button', { name: '运行实际校验', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('治理管理权限已变化', { exact: true })).toBeVisible();
});

test('加载回报渲染夹具：原收据曾匹配也不能覆盖当前过时判断', async ({ page, admin }) => {
  void admin;
  const instance = '22222222-2222-4222-8222-222222222222';
  const policyId = '33333333-3333-4333-8333-333333333333';
  const receiptTime = '2026-10-17T01:00:00Z';
  const sequence = '9007199254740993';
  await page.route('**/api/enterprise/ai/governance/load-reports?*', route =>
    route.fulfill({
      json: {
        code: 200,
        data: {
          inventoryCoverage: 'UNKNOWN',
          observedInstances: {
            total: 1,
            page: 1,
            pageSize: 20,
            asOf: '2026-10-17T01:05:00Z',
            items: [
              {
                executionInstanceId: instance,
                subjectId: '77',
                registeredAt: receiptTime,
                sourceExpiresAt: '2026-10-17T02:00:00Z',
                sourceState: 'PG_BUSINESS_RECORD_CURRENT',
                alignment: 'STALE',
                reported: {
                  state: 'LOADED',
                  authority: null,
                  targets: [
                    {
                      policyId,
                      revision: '1',
                      digest: 'a'.repeat(64),
                      state: 'LOADED',
                      reason: null
                    }
                  ],
                  blockedReasons: []
                },
                receipt: {
                  schemaVersion: 1,
                  executionInstanceId: instance,
                  sequence,
                  reportHash: 'c'.repeat(64),
                  receivedAt: receiptTime,
                  source: 'TRUSTED_MAIN_V1',
                  currentLoadedAtReceipt: true
                },
                currentTargets: [{ policyId, revision: '2', digest: 'b'.repeat(64), blockedReasons: [] }],
                blockedReasons: ['TARGET_CHANGED']
              }
            ]
          }
        }
      }
    })
  );
  await loginPage(page, 'test.admin');
  await page.goto('/admin/governance');
  await page.getByRole('tab', { name: '客户端加载状态', exact: true }).click();
  await expect(page.getByText('与当前目标不一致', { exact: true })).toBeVisible();
  await expect(page.getByText(sequence, { exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: receiptTime, exact: true })).toBeVisible();
  await page.getByText('查看目标详情', { exact: true }).click();
  await expect(page.getByText('是（仅代表当时）', { exact: true })).toBeVisible();
  await expect(page.getByText('当前应加载目标', { exact: true })).toBeVisible();
  await expect(page.getByText('原实例实际回报目标', { exact: true })).toBeVisible();
  await expect(page.getByText('完整客户端清单与在线状态未知', { exact: true })).toBeVisible();
});

test('历史渲染与复制回执夹具：只读版本明确替换草稿，重新校验前禁止发布', async ({ page, admin }) => {
  const draft = await seed(admin);
  const revision = '9007199254740993';
  const writes: Record<string, unknown>[] = [];
  await page.route(`**/api${path}/${draft.policyId}/publications?*`, route =>
    route.fulfill({
      json: {
        code: 200,
        data: {
          items: [
            {
              policyId: draft.policyId,
              revision,
              draftVersion: '1',
              name: draft.name,
              description: '历史只读说明',
              scope: draft.scope,
              document: {},
              digest: 'a'.repeat(64),
              validationId: randomUUID(),
              publishedAt: '2026-10-17T01:00:00Z'
            }
          ],
          total: 1,
          page: 1,
          pageSize: 20,
          asOf: '2026-10-17T01:05:00Z'
        }
      }
    })
  );
  await page.route(`**/api${path}/${draft.policyId}/copy-version`, route => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({ json: { code: 200, data: { ...draft, version: '2' } } });
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/governance');
  await page.getByRole('button', { name: '发布历史', exact: true }).click();
  const history = page.getByRole('dialog');
  await expect(history.getByText('历史发布版本只读', { exact: true })).toBeVisible();
  await history.getByRole('button', { name: `选择版本 ${revision}`, exact: true }).click();
  await history.getByLabel('创建草稿原因', { exact: true }).fill('以历史策略重新编辑');
  await history.getByRole('button', { name: '以此版本创建草稿', exact: true }).click();
  const editor = page.getByRole('dialog');
  await expect(editor.getByLabel('策略名称', { exact: true })).toHaveValue(draft.name);
  await expect(editor.getByRole('button', { name: '确认发布新版本', exact: true })).toBeDisabled();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ revision, expectedVersion: '1', reason: '以历史策略重新编辑' });
  expect(Object.keys(writes[0]).sort()).toEqual(['commandId', 'expectedVersion', 'reason', 'revision']);
  // This is a browser contract fixture, not a successful backend publication/copy qualification.
  expect((await admin.get(`${path}/${draft.policyId}`)).version).toBe('1');
});

test('从空表单创建真实策略，完整规则与样例保存后由服务端求值', async ({ page, admin }) => {
  void admin;
  await loginPage(page, 'test.admin');
  await page.goto('/admin/governance');
  await page.getByRole('button', { name: '新建治理策略', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const select = async (label: string, index: number, name: string) => {
    await dialog.getByLabel(label, { exact: true }).nth(index).click();
    await page.getByRole('option', { name, exact: true }).click();
    await page.keyboard.press('Escape');
  };
  await dialog.getByLabel('策略名称', { exact: true }).fill('从浏览器完整创建');
  await select('适用动作 / 能力', 0, '发送模型');
  for (const [label, value] of [
    ['工具调用总数', '10'],
    ['工具并发数', '1'],
    ['活动秒数', '30'],
    ['连续技术失败次数', '2'],
    ['冷却秒数', '5'],
    ['探针并发数', '1']
  ])
    await dialog.getByLabel(label, { exact: true }).fill(value);
  await dialog.getByRole('button', { name: '添加规则', exact: true }).click();
  await dialog.getByRole('button', { name: '添加规则', exact: true }).click();
  const ruleIds: string[] = [];
  for (let index = 0; index < 2; index++) {
    ruleIds.push(await dialog.getByLabel('规则 ID', { exact: true }).nth(index).inputValue());
    await select('执行阶段', index, '模型发送前');
    await select('分类标识', index, index ? 'RESTRICTED' : 'PUBLIC');
    if (!index) await select('决策', index, '允许');
    await dialog
      .getByLabel('规则命中原因', { exact: true })
      .nth(index)
      .fill(index ? '拒绝受限分类' : '允许公开分类');
  }
  for (let index = 0; index < 2; index++) {
    await select('阶段', index, '模型发送前');
    await select('动作 / 能力', 2 + index, '发送模型');
    await select('与工作区的关系', 2 + index, 'NONE');
    await select('分类标识', 2 + index, index ? 'RESTRICTED' : 'PUBLIC');
    await select('目的地类型', 2 + index, 'MODEL');
    await select('产物准入状态', 2 + index, 'NONE');
    await dialog.getByLabel('资源引用（合成测试事实）', { exact: true }).nth(index).fill('synthetic-resource');
    await dialog.getByLabel('目的地引用（合成测试事实）', { exact: true }).nth(index).fill('synthetic-model');
    await select('预期全部命中规则', index, ruleIds[index]);
  }
  await dialog.getByLabel('本次操作原因', { exact: true }).fill('完整表单实际验收');
  await dialog.getByRole('button', { name: '保存草稿', exact: true }).click();
  await expect(dialog.getByText('已保存草稿版本 1', { exact: true })).toBeVisible();
  const saved = await admin.get(path);
  expect(saved.total).toBe(1);
  expect(saved.items[0].content.rules.map((rule: { ruleId: string }) => rule.ruleId)).toEqual(ruleIds);
  await dialog.getByRole('button', { name: '运行实际校验', exact: true }).click();
  await expect(dialog.getByText('通过', { exact: true })).toHaveCount(2);
  await expect(dialog.getByRole('button', { name: '确认发布新版本', exact: true })).toBeDisabled();
});

const dataCatalogPath = '**/api/enterprise/ai/governance/data-catalog';
// Browser rendering/selection fixture only. The real backend remains unconfigured and rejects publication.
const catalogFixture = () => ({
  state: 'AVAILABLE',
  revision: '9007199254740993',
  digest: 'd'.repeat(64),
  validUntil: new Date(Date.now() + 300_000).toISOString(),
  sourceCategories: [{ sourceCategory: 'fixture.input', label: '合成输入' }],
  resources: [
    {
      resourceRef: 'fixture.resource',
      label: '合成资源',
      sourceCategory: 'fixture.input',
      classification: 'PUBLIC',
      state: 'ACTIVE'
    }
  ],
  destinations: [
    {
      destinationRef: 'fixture.model',
      label: '合成获准模型',
      kind: 'MODEL',
      actions: ['MODEL_SEND'],
      state: 'ACTIVE'
    },
    {
      destinationRef: 'fixture.revoked',
      label: '合成撤回模型',
      kind: 'MODEL',
      actions: ['MODEL_SEND'],
      state: 'REVOKED'
    }
  ],
  blockedReasons: []
});
test('D04 目录选择渲染夹具提交真实草稿，目录回执不能替代实际资格', async ({ page, admin }) => {
  const draft = await seed(admin);
  await page.route(dataCatalogPath, route => route.fulfill({ json: { code: 200, data: catalogFixture() } }));
  const dialog = await open(page);
  await expect(dialog.getByText('D04 部署目录 · 版本 9007199254740993', { exact: true })).toBeVisible();
  await dialog.getByLabel('资源引用（D04 目录）', { exact: true }).first().click();
  await page
    .getByRole('option', {
      name: '合成资源 · fixture.input · PUBLIC · fixture.resource',
      exact: true
    })
    .click();
  await dialog.getByLabel('目的地引用（D04 目录）', { exact: true }).first().click();
  await expect(
    page.getByRole('option', { name: '合成撤回模型 · MODEL · fixture.revoked', exact: true })
  ).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('option', { name: '合成获准模型 · MODEL · fixture.model', exact: true }).click();
  await dialog.getByLabel('本次操作原因', { exact: true }).fill('选择显式目录渲染夹具');
  await dialog.getByRole('button', { name: '保存草稿', exact: true }).click();
  await expect(dialog.getByText('已保存草稿版本 2', { exact: true })).toBeVisible();
  const saved = await admin.get(`${path}/${draft.policyId}`);
  expect(saved.content.rules[0].when.resourceRef).toBe('fixture.resource');
  expect(saved.content.rules[0].when.destinationRef).toBe('fixture.model');
  const actual = await admin.post(`${path}/${draft.policyId}/validations`, {
    ...mutation(),
    expectedVersion: '2'
  });
  expect(actual.blockedReasons).toContain('CLASSIFICATIONS_CATALOG_NOT_CONFIGURED');
  expect(actual.blockedReasons).toContain('DESTINATIONS_CATALOG_NOT_CONFIGURED');
  await expect(dialog.getByRole('button', { name: '确认发布新版本', exact: true })).toBeDisabled();
});
test('D04 读取失败移除旧目录选择能力并保留已保存引用，实际未配置目录不泄露配置', async ({ page, admin }) => {
  const original = fields();
  original.content.rules[0].when.resourceRef = 'fixture.resource';
  await admin.post(path, { ...mutation(), ...original });
  const missing = await admin.get('/enterprise/ai/governance/data-catalog');
  expect(missing.state).toBe('NOT_CONFIGURED');
  expect(missing.resources).toEqual([]);
  let fail = false;
  await page.route(dataCatalogPath, route =>
    fail
      ? route.fulfill({ status: 503, json: { code: 503, msg: '合成目录读取失败' } })
      : route.fulfill({ json: { code: 200, data: catalogFixture() } })
  );
  const dialog = await open(page);
  await expect(dialog.getByLabel('资源引用（D04 目录）', { exact: true }).first()).toHaveAttribute('role', 'combobox');
  fail = true;
  await dialog.getByRole('button', { name: '刷新 D04 目录', exact: true }).click();
  await expect(dialog.getByText('D04 部署目录不可用', { exact: true })).toBeVisible();
  const reference = dialog.getByLabel('资源引用（D04 目录）', { exact: true }).first();
  await expect(reference).toHaveValue('fixture.resource');
  await expect(reference).toHaveAttribute('readonly', '');
  await expect(dialog.getByLabel('目的地引用（D04 目录）', { exact: true }).first()).toHaveAttribute('readonly', '');
});

test('真实后端全局名称版本查询、范围状态筛选和关闭编辑后保留条件', async ({ page, admin }) => {
  const old = (await admin.post(path, {
    ...mutation(),
    ...fields(),
    name: '老记录 needle%_one'
  })) as Draft;
  for (let index = 0; index < 21; index++)
    await admin.post(path, { ...mutation(), ...fields(), name: `较新记录 ${index}` });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/governance');
  await expect(page.getByText('共 22 条', { exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: old.name, exact: true })).toHaveCount(0);
  await page.getByLabel('名称或版本', { exact: true }).fill('needle%_');
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(page.getByRole('cell', { name: old.name, exact: true })).toBeVisible();
  await expect(page.getByText('共 1 条', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '编辑草稿', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('策略名称', { exact: true })).toHaveValue(old.name);
  await dialog.getByRole('button', { name: '关闭编辑器', exact: true }).click();
  await expect(page.getByLabel('名称或版本', { exact: true })).toHaveValue('needle%_');
  await expect(page.getByRole('cell', { name: old.name, exact: true })).toBeVisible();
  await page.getByLabel('发布状态', { exact: true }).click();
  await page.getByRole('option', { name: '已发布', exact: true }).click();
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(page.getByText('共 0 条', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '重置条件', exact: true }).click();
  await expect(page.getByText('共 22 条', { exact: true })).toBeVisible();
  await page.getByLabel('范围类型', { exact: true }).click();
  await page.getByRole('option', { name: '企业', exact: true }).click();
  await page.getByLabel('范围编号', { exact: true }).fill('1');
  await page.getByLabel('名称或版本', { exact: true }).fill('1');
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(page.getByText('共 22 条', { exact: true })).toBeVisible();
  await page.getByLabel('名称或版本', { exact: true }).fill('01');
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await expect(page.getByText('共 0 条', { exact: true })).toBeVisible();
  expect((await admin.get(`${path}/${old.policyId}`)).version).toBe('1');
});

test('历史目录渲染夹具：宽版本直接读取原发布文档并保留查询条件', async ({ page, admin }) => {
  const draft = await seed(admin);
  const revision = '9007199254740993';
  const published = {
    policyId: draft.policyId,
    revision,
    draftVersion: '1',
    name: '原发布名称',
    description: '原版本说明',
    scope: draft.scope,
    document: { revision, originalFrozenValue: '只读原文' },
    digest: 'b'.repeat(64),
    validationId: randomUUID(),
    publishedAt: '2026-10-17T01:00:00Z'
  };
  const requested: string[] = [];
  await page.route('**/api/enterprise/ai/governance/policy-catalog?*', route =>
    route.fulfill({
      json: {
        code: 200,
        data: {
          items:
            new URL(route.request().url()).searchParams.get('status') === 'SUPERSEDED'
              ? [
                  {
                    policyId: draft.policyId,
                    status: 'SUPERSEDED',
                    draftVersion: '1',
                    revision,
                    name: published.name,
                    scope: published.scope,
                    updatedAt: published.publishedAt,
                    publishedAt: published.publishedAt
                  }
                ]
              : [],
          total: new URL(route.request().url()).searchParams.get('status') === 'SUPERSEDED' ? 1 : 0,
          page: 1,
          pageSize: 20,
          asOf: published.publishedAt
        }
      }
    })
  );
  await page.route(`**/api${path}/${draft.policyId}/publications/${revision}`, route => {
    requested.push(route.request().url());
    return route.fulfill({ json: { code: 200, data: published } });
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/governance');
  await page.getByLabel('发布状态', { exact: true }).click();
  await page.getByRole('option', { name: '已替代', exact: true }).click();
  await page.getByLabel('名称或版本', { exact: true }).fill(revision);
  await page.getByRole('button', { name: '查询策略', exact: true }).click();
  await page.getByRole('button', { name: '查看发布版本', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(revision, { exact: true })).toBeVisible();
  await dialog.getByText('查看原发布文档（只读）', { exact: true }).click();
  await expect(dialog.getByText(/"originalFrozenValue": "只读原文"/)).toBeVisible();
  expect(requested.some(url => url.endsWith(`/publications/${revision}`))).toBe(true);
  await dialog.getByRole('button', { name: '关闭历史', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('名称或版本', { exact: true })).toHaveValue(revision);
  expect((await admin.get(`${path}/${draft.policyId}`)).version).toBe('1');
});

const executionLimitsPath = '**/api/enterprise/ai/governance/execution-limits';
// Explicit rendering fixture. These values and evidence references are not measured production inputs.
const executionLimitsFixture = (validUntil = new Date(Date.now() + 60_000).toISOString()) => ({
  state: 'AVAILABLE',
  revision: '9007199254740993',
  digest: 'a'.repeat(64),
  validUntil,
  measurement: {
    evidenceRef: 'fixture-d06-measurement',
    evidenceSha256: 'b'.repeat(64),
    measuredAt: '2026-10-16T00:00:00Z',
    environmentRef: 'fixture-environment',
    workloadRef: 'fixture-workload'
  },
  actions: ['MODEL_SEND'],
  ranges: Object.fromEntries(
    [
      'totalToolCalls',
      'concurrentToolCalls',
      'activeSeconds',
      'consecutiveTechnicalFailures',
      'cooldownSeconds',
      'probeConcurrency'
    ].map(key => [key, { min: 1, max: key === 'totalToolCalls' ? 12 : 1000 }])
  ),
  blockedReasons: []
});
test('D06 范围渲染夹具约束输入；读取失败移除旧范围并保留草稿，真实发布仍无资格', async ({ page, admin }) => {
  const draft = await seed(admin);
  const actual = await admin.get('/enterprise/ai/governance/execution-limits');
  expect(actual.state).toBe('NOT_CONFIGURED');
  expect(actual.ranges).toEqual({});
  expect(actual.measurement).toBeNull();
  let fail = false;
  await page.route(executionLimitsPath, route =>
    fail
      ? route.fulfill({ status: 503, json: { code: 503, msg: '合成范围读取失败' } })
      : route.fulfill({ json: { code: 200, data: executionLimitsFixture() } })
  );
  const dialog = await open(page);
  await expect(dialog.getByText('D06 实测范围 · 版本 9007199254740993', { exact: true })).toBeVisible();
  await expect(dialog.getByText('实测合法范围：1～12', { exact: true })).toBeVisible();
  const total = dialog.getByLabel('工具调用总数', { exact: true });
  await expect(total).toHaveAttribute('aria-valuemax', '12');
  await total.fill('11');
  fail = true;
  await dialog.getByRole('button', { name: '刷新 D06 实测范围', exact: true }).click();
  await expect(dialog.getByText('D06 实测范围不可用', { exact: true })).toBeVisible();
  await expect(dialog.getByText('实测合法范围：1～12', { exact: true })).toHaveCount(0);
  await expect(total).toHaveValue('11');
  await dialog.getByLabel('本次操作原因', { exact: true }).fill('范围失效后保存待验证草稿');
  await dialog.getByRole('button', { name: '保存草稿', exact: true }).click();
  await expect(dialog.getByText('已保存草稿版本 2', { exact: true })).toBeVisible();
  expect((await admin.get(`${path}/${draft.policyId}`)).content.limits.totalToolCalls).toBe(11);
  await dialog.getByRole('button', { name: '运行实际校验', exact: true }).click();
  await expect(dialog.getByText('EXECUTION_LIMITS_NOT_CONFIGURED', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '确认发布新版本', exact: true })).toBeDisabled();
});
test('D06 渲染夹具到期移除范围，未测动作明确提示且不改写现有值', async ({ page, admin }) => {
  await seed(admin);
  await page.clock.install();
  const until = new Date(Date.now() + 120_000).toISOString();
  let unmeasured = true;
  await page.route(executionLimitsPath, route =>
    route.fulfill({
      json: {
        code: 200,
        data: { ...executionLimitsFixture(until), actions: unmeasured ? ['FILE_READ'] : ['MODEL_SEND'] }
      }
    })
  );
  const dialog = await open(page);
  await expect(dialog.getByText('当前适用动作尚未全部纳入 D06 测量', { exact: true })).toBeVisible();
  await expect(dialog.getByText('实测合法范围：1～12', { exact: true })).toHaveCount(0);
  unmeasured = false;
  await dialog.getByRole('button', { name: '刷新 D06 实测范围', exact: true }).click();
  await expect(dialog.getByText('实测合法范围：1～12', { exact: true })).toBeVisible();
  await page.clock.fastForward(121_000);
  await expect(dialog.getByText('D06 实测范围不可用', { exact: true })).toBeVisible();
  await expect(dialog.getByText('实测合法范围：1～12', { exact: true })).toHaveCount(0);
  await expect(dialog.getByLabel('工具调用总数', { exact: true })).toHaveValue('10');
});

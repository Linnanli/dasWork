import { expect, test, type Locator, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

const directory = process.env.DASWORK_HUB_E2E_DIR;
const origin = process.env.DASWORK_HUB_E2E_ORIGIN;
test.skip(!directory || !origin, 'Requires an empty isolated Hub installation and sample ZIPs');
test.describe.configure({ mode: 'serial' });
const password = 'Hub@Test7' + randomBytes(16).toString('hex');

test.beforeAll(async ({ request }) => {
  test.setTimeout(100000);
  if (!origin || !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw new Error('Expected a local test installation');
  const root = origin + '/api/enterprise';
  const status = await request.get(root + '/setup/status');
  expect((await status.json()).data.state).toBe('NOT_INITIALIZED');
  async function post(path: string, data: object, token?: string) {
    const response = await request.post(root + path, { data, headers: token ? { Authorization: 'Bearer ' + token } : {} });
    expect(response.status()).toBe(200);
    return (await response.json()).data;
  }
  const command = () => ({ commandId: randomUUID(), expectedVersion: 0, reason: 'Hub test' });
  const admin = { login: 'hubadmin', password };
  await post('/setup', { ...admin, enterpriseName: 'Hub validation', name: 'Hub Test', confirmPassword: password, commandId: randomUUID() });
  const { token } = await post('/auth/login', admin);
  const department = await post('/departments', { ...command(), name: 'Hub testing', code: 'HUB01' }, token);
  const member = await post('/people', { ...command(), login: 'hubmember', name: 'Hub Member', departmentId: department.id }, token);
  const delivery = await post('/deliveries/' + member.deliveryId + '/claim', {}, token);
  const limited = await post('/auth/login', { login: 'hubmember', password: delivery.items[0].credential });
  await post('/auth/change-password', { password, confirmPassword: password, commandId: randomUUID() }, limited.token);
});

async function openHub(page: Page, login: string) {
  const result = await page.request.post(origin + '/api/enterprise/auth/login', { data: { login, password } });
  expect(result.status()).toBe(200);
  const token = (await result.json()).data.token;
  await page.addInitScript(value => sessionStorage.setItem('DasWork-enterprise-session', value), token);
  await page.goto(origin + '/admin/skills-hub');
  await expect(page.getByRole('tab', { name: 'Skills', exact: true })).toBeVisible();
  await expect(page.getByText('插件中心', { exact: true }).first()).toBeVisible();
}

async function expectFixedType(dialog: Locator, type: string) {
  const field = dialog.getByLabel('类型', { exact: true });
  await expect(field).toHaveValue(type);
  await expect(field).toBeDisabled();
  await expect(dialog.getByText(type === 'Skill' ? /根目录包含 SKILL\.md/ : /包含 \.codex-plugin\/plugin\.json/)).toBeVisible();
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();
const row = (page: Page, name: string) => page.getByRole('tabpanel').locator('tr[data-row-key]')
  .filter({ has: page.getByText(name, { exact: true }) });
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');

async function verifyDownload(page: Page, filename: string) {
  const download = page.waitForEvent('download');
  await row(page, 'office-suite').getByRole('button', { name: /下\s*载/ }).click();
  const actual = await readFile(await (await download).path());
  expect(digest(actual)).toBe(digest(await readFile(resolve(directory!, filename))));
}

test('Skill locks each declared field and resets manual values when replacing the ZIP', async ({ page }) => {
  await openHub(page, 'hubadmin');
  await page.getByRole('button', { name: '上传 Skill' }).click();
  const dialog = page.getByRole('dialog', { name: '上传到插件中心' });
  const name = dialog.getByLabel('名称', { exact: true });
  const version = dialog.getByLabel('版本', { exact: true });
  const submit = dialog.getByRole('button', { name: '提交审核' });
  const selectSkill = async (content: string) => {
    const zip = new JSZip().file('SKILL.md', content);
    await dialog.locator('input[type=file]').setInputFiles({
      name: 'sample.zip', mimeType: 'application/zip', buffer: await zip.generateAsync({ type: 'nodebuffer' })
    });
  };
  await expect(name).toBeDisabled();
  await expect(version).toBeDisabled();
  await selectSkill('# Legacy');
  await expect(name).toBeEditable();
  await expect(version).toBeEditable();
  await name.fill('manual');
  await version.fill('9.9.9');
  await selectSkill('---\nname: report\n---\n# Report');
  await expect(name).toHaveValue('report');
  await expect(name).toBeDisabled();
  await expect(version).toHaveValue('1.0.0');
  await expect(version).toBeEditable();
  await version.fill('1.5.0');
  await selectSkill('---\nmetadata:\n  version: 2.0.0\n---\n# Without name');
  await expect(version).toHaveValue('2.0.0');
  await expect(version).toBeDisabled();
  await expect(name).toHaveValue('');
  await expect(name).toBeEditable();
  await name.fill('supplement');
  await selectSkill('---\nname: final\nversion: 3.0.0\n---\n# Final');
  await expect(name).toHaveValue('final');
  await expect(version).toHaveValue('3.0.0');
  await expect(name).toBeDisabled();
  await expect(version).toBeDisabled();
  await expect(submit).toBeEnabled();
  await selectSkill('---\nname: unfinished');
  await expect(dialog.getByText(/未能读取 Skill 清单/)).toBeVisible();
  await expect(name).toBeDisabled();
  await expect(version).toBeDisabled();
  await expect(submit).toBeDisabled();
});

test('plugin name and declared version come only from the selected ZIP', async ({ page }) => {
  await openHub(page, 'hubadmin');
  await tab(page, 'Plugins');
  await page.getByRole('button', { name: '上传 Plugin' }).click();
  const dialog = page.getByRole('dialog', { name: '上传到插件中心' });
  const name = dialog.getByLabel('名称', { exact: true });
  const version = dialog.getByLabel('版本', { exact: true });
  const description = dialog.getByLabel('描述', { exact: true });
  const submit = dialog.getByRole('button', { name: '提交审核' });
  const file = dialog.locator('input[type=file]');
  const selectManifest = async (manifest: object) => {
    const zip = new JSZip().file('plugin.json', JSON.stringify(manifest));
    await file.setInputFiles({ name: 'demo.zip', mimeType: 'application/zip', buffer: await zip.generateAsync({ type: 'nodebuffer' }) });
  };
  await expect(name).toBeDisabled();
  await expect(version).toBeDisabled();
  await selectManifest({ version: '1.0.0' });
  await expect(dialog.getByText(/缺少有效的 name/)).toBeVisible();
  await expect(submit).toBeDisabled();
  await selectManifest({ name: 'no-version' });
  await expect(name).toHaveValue('no-version');
  await expect(name).toBeDisabled();
  await expect(version).toBeEditable();
  await version.fill('1.2.3');
  await description.fill('保留手动描述');
  await file.setInputFiles(resolve(directory!, 'office-1.zip'));
  await expect(name).toHaveValue('office-suite');
  await expect(name).toBeDisabled();
  await expect(version).toHaveValue('1.0.0');
  await expect(version).toBeDisabled();
  await expect(description).toHaveValue('保留手动描述');
  await expect(submit).toBeEnabled();
});

test('admin uploads require review and a fresh scan after replacing a risky ZIP', async ({ page }) => {
  test.setTimeout(650000);
  await openHub(page, 'hubadmin');
  const modal = page.getByRole('dialog').filter({ hasText: '提交审核' });
  const submit = async (file: string, name: string) => {
    await modal.locator('input[type=file]').setInputFiles(resolve(directory!, file));
    await expect(modal.getByLabel('名称', { exact: true })).toHaveValue(name);
    await expect(modal.getByLabel('版本', { exact: true })).toHaveValue('1.0.0');
    await expect(modal.getByLabel('描述', { exact: true })).not.toHaveValue('');
    await modal.getByRole('button', { name: '提交审核' }).click();
    await expect(modal).toHaveCount(0);
  };
  const confirm = page.getByRole('button', { name: '确认发布' });
  for (const [type, name, file] of [['Skill', 'report', 'report.zip'], ['Plugin', 'office-suite', 'office-1.zip']]) {
    const list = type === 'Skill' ? 'Skills' : 'Plugins';
    await tab(page, list);
    await page.getByRole('button', { name: '上传 ' + type }).click();
    await expect(modal).toHaveAccessibleName('上传到插件中心');
    await expectFixedType(modal, type);
    await submit(file, name);
    await expect(row(page, name)).toContainText('待审核');
    await expect(row(page, name).getByRole('cell', { name: type, exact: true })).toBeVisible();
    await tab(page, list);
    await expect(page.getByText('暂无符合条件的 ' + type)).toBeVisible();
    await tab(page, '提交');
    const publish = row(page, name).getByRole('button', { name: /发\s*布/ });
    await publish.click();
    if (type === 'Plugin') {
      await expect(page.getByText('hooks/hooks.json', { exact: false })).toBeVisible({ timeout: 190000 });
      await expect(confirm).toBeDisabled();
      await page.getByRole('button', { name: '编辑提交' }).click();
      await expectFixedType(modal, type);
      await submit('review-1.zip', name);
      await publish.click();
    }
    await expect(confirm).toBeEnabled({ timeout: 190000 });
    await confirm.click();
    await expect(page.getByText('已发布到市场')).toBeVisible();
    await expect(row(page, name)).toContainText('已发布');
  }
});

test('plugin center isolates the lists and limits employee submissions to the signed-in member', async ({ page }) => {
  await openHub(page, 'hubmember');
  await expect(page.getByRole('tab')).toHaveText(['Skills', 'Plugins', '我的提交']);
  await expect(row(page, 'report')).toHaveCount(1);
  await expect(row(page, 'office-suite')).toHaveCount(0);
  await expect(row(page, 'summary')).toHaveCount(0);
  const keyword = page.getByPlaceholder('搜索名称、描述或作者');
  await keyword.fill('report');
  await keyword.press('Enter');
  await tab(page, 'Plugins');
  await expect(row(page, 'report')).toHaveCount(0);
  await expect(row(page, 'office-suite')).toHaveCount(1);
  await row(page, 'office-suite').getByText('详情').click();
  await expect(page.getByText('内含 Skills')).toBeVisible();
  await expect(page.getByText('summary', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await tab(page, 'Skills');
  await expect(page.getByRole('tabpanel').getByPlaceholder('搜索名称、描述或作者')).toHaveValue('report');
  await tab(page, '我的提交');
  await expect(row(page, 'report')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /发\s*布/ })).toHaveCount(0);
});

test('employee submits an update, admin scans the exact ZIP and publishes it once', async ({ page, browser }) => {
  test.setTimeout(300000);
  await openHub(page, 'hubmember');
  await tab(page, 'Plugins');
  await row(page, 'office-suite').getByText('详情').click();
  await page.getByRole('button', { name: '提交新版本' }).click();
  const dialog = page.getByRole('dialog').filter({ hasText: '提交审核' });
  await expectFixedType(dialog, 'Plugin');
  await dialog.locator('input[type=file]').setInputFiles(resolve(directory!, 'review-2.zip'));
  await expect(dialog.getByLabel('版本', { exact: true })).toHaveValue('1.1.0');
  await expect(dialog.getByLabel('版本', { exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: '提交审核' }).click();
  await expect(row(page, 'office-suite')).toContainText('待审核');
  await expect(page.getByRole('button', { name: /发\s*布/ })).toHaveCount(0);
  await tab(page, 'Plugins');
  await expect(row(page, 'office-suite')).toContainText('1.0.0');
  await verifyDownload(page, 'review-1.zip');

  const admin = await browser.newPage();
  try {
    await openHub(admin, 'hubadmin');
    await tab(admin, '提交');
    const update = row(admin, 'office-suite').filter({ hasText: '待审核' });
    await update.getByRole('button', { name: /发\s*布/ }).click();
    const confirm = admin.getByRole('button', { name: '确认发布' });
    await expect(admin.getByText('安全扫描', { exact: true })).toBeVisible();
    await expect(confirm).toBeDisabled();
    await expect(admin.getByText('正在扫描，请稍候…')).toBeVisible();
    await admin.reload();
    await tab(admin, '提交');
    await update.getByRole('button', { name: /发\s*布/ }).click();
    await expect(confirm).toBeEnabled({ timeout: 190000 });
    await expect(admin.getByText(digest(await readFile(resolve(directory!, 'review-2.zip'))), { exact: false }).first()).toBeVisible();
    await confirm.click();
    await expect(admin.getByText('已发布到市场')).toBeVisible();
    await tab(admin, 'Plugins');
    await expect(row(admin, 'office-suite')).toHaveCount(1);
    await expect(row(admin, 'office-suite')).toContainText('1.1.0');
    await verifyDownload(admin, 'review-2.zip');
    await tab(admin, 'Skills');
    await expect(row(admin, 'report')).toHaveCount(1);
    await expect(row(admin, 'office-suite')).toHaveCount(0);
  } finally {
    await admin.close();
  }
});

test('list controls keep independent state across a page boundary', async ({ page }) => {
  const queries: URLSearchParams[] = [];
  await page.route('**/enterprise/skills-hub/market?*', async route => {
    const query = new URL(route.request().url()).searchParams;
    queries.push(query);
    const type = query.get('type');
    const offset = (Number(query.get('page')) - 1) * Number(query.get('size'));
    const items = Array.from({ length: 21 }, (_, n) => ({ name: type + '-' + (n + 1), version: '1.0.0', tags: ['office'], type }));
    if (query.get('order') === 'desc') items.reverse();
    await route.fulfill({ json: { items: items.slice(offset, offset + 20), total: 21, more: !offset } });
  });
  await openHub(page, 'hubmember');
  await expect(row(page, 'SKILL-21')).toHaveCount(1);
  await page.getByRole('button', { name: /降\s*序/ }).click();
  const tag = page.getByPlaceholder('筛选用途标签');
  await tag.fill('office');
  await tag.press('Enter');
  await expect.poll(() => queries.at(-1)?.get('tag')).toBe('office');
  await page.locator('.ant-pagination-item-2').click();
  await expect(row(page, 'SKILL-21')).toHaveCount(1);
  await tab(page, 'Plugins');
  await expect(row(page, 'PLUGIN-21')).toHaveCount(1);
  expect(Object.fromEntries(queries.at(-1)!)).toMatchObject({ type: 'PLUGIN', page: '1', tag: '', order: 'desc' });
  await tab(page, 'Skills');
  await expect(row(page, 'SKILL-21')).toHaveCount(1);
  await expect.poll(() => Object.fromEntries(queries.at(-1)!)).toMatchObject({ type: 'SKILL', page: '2', tag: 'office', order: 'asc' });
});

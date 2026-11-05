import ExcelJS from 'exceljs';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

test('已开始的过期批次显示进度、保留交付引用并使用原编号续跑', async ({ page, admin }) => {
  expect(admin.token.length > 0).toBe(true);
  await loginPage(page, 'test.admin');
  const batchId = 'browser-import-recovery';
  const rows = [
    { rowNumber: 2, action: 'ADD', object: 'resume.first', before: {}, after: { name: '首行' }, errors: [] },
    { rowNumber: 3, action: 'ADD', object: 'resume.second', before: {}, after: { name: '第二行' }, errors: [] }
  ];
  const saved = { rowNumber: 2, action: 'ADD', object: 'resume.first', state: 'SAVED', errors: [], id: 'first', login: 'resume.first', deliveryId: 'delivery-first', expiresAt: new Date(Date.now() + 3600_000).toISOString() };
  const preview = { batchId, kind: 'PEOPLE', mode: 'ADD', state: 'VALIDATED', version: 1, counts: { added: 2, updated: 0, moved: 0, errors: 0 }, rows, expiresAt: new Date(Date.now() + 60_000).toISOString() };
  const progress = { batchId, state: 'COMMITTING', processedRows: 1, totalRows: 2, counts: { added: 1, updated: 0, moved: 0, errors: 0 }, rows: [saved], items: [saved] };
  const finalRows = [saved, { rowNumber: 3, action: 'ADD', object: 'resume.second', state: 'SAVED', errors: [], id: 'second', login: 'resume.second' }];
  const finalResult = { batchId, state: 'COMMITTED', counts: preview.counts, rows: finalRows, items: finalRows };
  let original: unknown;
  let commits = 0;
  // API integration tests cover the real durable rows; this case controls response timing and browser expiry.
  await page.route('**/api/enterprise/imports/preview', route => route.fulfill({ json: { code: 200, data: preview } }));
  await page.route(`**/api/enterprise/imports/${batchId}`, route => route.fulfill({ json: { code: 200, data: {
    ...preview, state: 'COMMITTING', expiresAt: new Date(Date.now() - 60_000).toISOString(), progress, rows: [{ ...rows[0], ...saved }, rows[1]]
  } } }));
  await page.route(`**/api/enterprise/imports/${batchId}/commit`, async route => {
    const body: unknown = route.request().postDataJSON();
    commits++;
    if (commits === 1) {
      original = body;
      await route.fulfill({ status: 503, json: { code: 503, errorCode: 'SERVICE_UNAVAILABLE', msg: '结果待确认' } });
    } else {
      expect(body).toEqual(original);
      await route.fulfill({ json: { code: 200, data: finalResult } });
    }
  });
  await page.route('**/api/enterprise/commands/*', route => route.fulfill({ status: 404, json: { code: 404, errorCode: 'NOT_FOUND', msg: '尚未完成' } }));
  await page.getByRole('button', { name: /导入数据$/ }).click();
  const dialog = page.getByRole('dialog', { name: 'XLSX 导入' });
  await dialog.getByRole('combobox', { name: '导入模式' }).click();
  await page.getByText('仅新增', { exact: true }).click();
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('people').addRows([['login', 'name', 'departmentCode'], ['resume.first', '首行', 'DA'], ['resume.second', '第二行', 'DA']]);
  await dialog.locator('input[type=file]').setInputFiles({ name: 'people.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await workbook.xlsx.writeBuffer()) });
  await dialog.getByRole('button', { name: '读取文件并预览' }).click();
  await dialog.getByLabel('导入原因', { exact: true }).fill('浏览器恢复回归');
  await dialog.getByRole('button', { name: '逐行导入此文件' }).click();
  await expect(dialog.getByRole('button', { name: '查询原操作结果' })).toBeVisible();
  await dialog.getByRole('button', { name: '查询此批次' }).click();
  await expect(dialog.getByText('已处理 1/2 行，成功 1，失败 0', { exact: true })).toBeVisible();
  await expect(dialog.getByText('预览已过期', { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '单独领取一次' })).toBeVisible();
  await dialog.getByRole('button', { name: '查询原操作结果' }).click();
  await dialog.getByRole('button', { name: '重试原操作（相同编号）' }).click();
  await expect(dialog.getByText('导入完成：成功 2，失败 0；新增 2，更新 0，调岗 0', { exact: true })).toBeVisible();
  expect(commits).toBe(2);
});

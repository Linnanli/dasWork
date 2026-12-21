import { test, expect, loginPage } from '../fixtures/enterprise.js';

test.skip(process.env.MANAGEMENT_NATIVE_BROWSER !== 'true', 'Requires a pinned community image');
test('空库初始化和新增自动关联 LiteLLM，预算可移除企业上限', async ({ page, admin, deployment }) => {
  test.setTimeout(180_000);
  const count = () => deployment.sql("select count(*) from enterprise_ai_native_subject where state='VERIFIED' and initial_limit is null");
  expect(await count()).toBe('3');
  const parent = await admin.department('AUTO-PARENT');
  const leaf = await admin.department('AUTO-LEAF', { parentId: parent.id });
  await admin.person('auto.employee', leaf.id);
  expect(await count()).toBe('6');
  expect(await deployment.sql("select count(*) from enterprise_ai_native_write where state='OBSERVED'")).toBe('13');
  await loginPage(page, 'test.admin');
  await page.goto('/admin/budgets?subjectType=ENTERPRISE&subjectId=1');
  await expect(page.getByText('不限额（原生返回）').first()).toBeVisible();
  await expect(page.getByText('原生主体初始化', { exact: true })).toHaveCount(0);
  const adjust = async (amount: string | null) => {
    await page.getByRole('button', { name: '调整额度', exact: true }).click();
    const dialog = page.getByRole('dialog');
    if (amount === null) await dialog.getByRole('radio', { name: '移除此层上限' }).check();
    else await dialog.getByLabel('新上限（原生数值）').fill(amount);
    await dialog.getByLabel('操作原因', { exact: true }).fill('验收企业上限调整');
    await dialog.getByRole('button', { name: '预览影响' }).click();
    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button', { name: '确认提交调额' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('额度已更新', { exact: true })).toBeVisible({ timeout: 30_000 });
    await page.reload();
  };
  await adjust('100');
  await expect(page.locator('.budget-layer')).toContainText('100');
  await adjust(null);
  await expect(page.getByText('不限额（原生返回）').first()).toBeVisible();
  await page.goto('/admin/native-subjects');
  await expect(page.getByText('原生主体初始化', { exact: true })).toHaveCount(0);
});

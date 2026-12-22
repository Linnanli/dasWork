import { expect, type Locator, type Page } from '@playwright/test'

export function userMenuTrigger(page: Page): Locator {
  return page.getByRole('button', { name: /，用户菜单$/ })
}

export async function openAccount(page: Page): Promise<Locator> {
  await userMenuTrigger(page).click()
  await page.getByRole('menuitem', { name: '账户', exact: true }).click()
  const panel = page.getByRole('dialog', { name: '账户', exact: true })
  await expect(panel.getByRole('button', { name: '刷新账户' })).toBeVisible()
  return panel
}

export async function logoutFromUserMenu(page: Page): Promise<void> {
  await userMenuTrigger(page).click()
  await page.getByRole('menuitem', { name: '退出登录', exact: true }).click()
}

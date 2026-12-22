import { realpath } from 'node:fs/promises'
import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { appRoot, collectRendererLogs, expectAppReady, fixtureApplication } from './app'
import { execCommandResponse, shellCommandResponse, type ResponsesStepFactory } from './mockBackend'

export async function openArchivedChats(page: Page): Promise<Locator> {
  await page
    .locator('[data-slot="codex-sidebar"]')
    .getByRole('button', { name: /用户菜单/ })
    .click()
  await expect(page.getByRole('menuitem', { name: /已归档/ })).toHaveCount(0)
  await page.getByRole('menuitem', { name: '设置', exact: true }).click()
  const nav = page.getByRole('navigation', { name: '设置导航' })
  await expect(nav).toContainText('数据与隐私')
  await nav.getByRole('button', { name: '已归档的聊天' }).click()
  return page.getByRole('dialog', { name: '已归档的聊天', exact: true })
}

export async function openSiblingWindow(
  app: ElectronApplication,
  original: Page,
  id: string,
  logs: string[]
): Promise<Page> {
  const opening = app.waitForEvent('window')
  await original.evaluate(
    (conversationId) => window.desktopApp.conversations.openInNewWindow({ conversationId }),
    id
  )
  const sibling = await opening
  collectRendererLogs(sibling, logs)
  await expectAppReady(sibling)
  return sibling
}

export async function sendMessage(page: Page, message: string): Promise<void> {
  await ensureLocalProjectSelected(page)
  await sendComposerMessage(page, message)
}

export async function sendComposerMessage(page: Page, message: string): Promise<void> {
  const input = page.locator('.aui-lexical-input[contenteditable="true"]').last()
  await input.fill(message)
  const sendButton = page.getByRole('button', { name: '发送消息', exact: true })
  await expect(sendButton).toBeEnabled()
  await sendButton.click()
}

export async function ensureLocalProjectSelected(page: Page): Promise<void> {
  await createLocalProject(page, 'E2E Local Project', appRoot)
  await expect(page.locator('[data-slot="composer-project-card"]')).toContainText(
    'E2E Local Project'
  )
}

export async function createLocalProject(page: Page, name: string, root: string): Promise<void> {
  const restore = await fixtureApplication(page).evaluateHandle(
    ({ dialog }, expected) => {
      const previous = dialog.showMessageBox
      dialog.showMessageBox = (async (...args: unknown[]) => {
        const prompt = args.at(-1) as Electron.MessageBoxOptions
        if (prompt.title !== '信任项目文件夹') return Reflect.apply(previous, dialog, args)
        if (prompt.detail !== expected) throw new Error('Unexpected project fixture directory')
        return { response: 1, checkboxChecked: false }
      }) as typeof dialog.showMessageBox
      return () => {
        dialog.showMessageBox = previous
      }
    },
    await realpath(root)
  )
  try {
    await page.evaluate(
      async ({ projectName, projectRoot }) => {
        await window.desktopApp.projects.createLocalProject({
          name: projectName,
          sourceRoots: [projectRoot]
        })
      },
      { projectName: name, projectRoot: root }
    )
  } finally {
    await restore.evaluate((reset) => reset())
    await restore.dispose()
  }
}

export async function expectConversationInAuthoritativeList(
  page: Page,
  title: string
): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(async (expectedTitle) => {
          const state = await window.desktopApp.conversations.refreshConversationList()
          return (
            !state.error &&
            state.conversations.some(
              (conversation) =>
                conversation.title === expectedTitle || conversation.id === expectedTitle
            )
          )
        }, title),
      { timeout: 15_000 }
    )
    .toBe(true)
}

// Replace only the OS popup. The real Electron submenu callback must dispatch the action.
export async function chooseSidebarSubmenu(
  row: Locator,
  group: string,
  label: string
): Promise<string[]> {
  const app = fixtureApplication(row.page())
  const menu = await app.evaluateHandle(
    ({ Menu }, expected) => {
      const popup = Menu.prototype.popup
      const seen: string[][] = []
      Menu.prototype.popup = function (options) {
        const items = this.items.find((item) => item.label === expected.group)?.submenu?.items ?? []
        seen.push(items.filter((item) => item.enabled).map((item) => item.label))
        const target = items.find((item) => item.label === expected.label && item.enabled)
        if (target) Reflect.apply(target.click, target, [target, options?.window, {}])
        options?.callback?.()
      }
      return {
        seen,
        restore: () => {
          Menu.prototype.popup = popup
        }
      }
    },
    { group, label }
  )
  try {
    await row.click({ button: 'right' })
    await expect.poll(() => menu.evaluate(({ seen }) => seen.length)).toBe(1)
    const labels = await menu.evaluate(({ seen }) => seen[0])
    expect(labels).toContain(label)
    return labels
  } finally {
    await menu.evaluate(({ restore }) => restore())
    await menu.dispose()
  }
}

export function currentDirectory(callId: string): ResponsesStepFactory {
  return (request) => {
    const { tools } = JSON.parse(request.body) as { tools: { name: string }[] }
    // No explicit workdir. The native shell must inherit this conversation's cwd.
    const command = process.platform === 'win32' ? '(Get-Location).Path' : 'pwd -P'
    return tools.some((tool) => tool.name === 'exec_command')
      ? execCommandResponse('resp-' + callId, callId, { cmd: command })
      : shellCommandResponse('resp-' + callId, callId, { command })
  }
}

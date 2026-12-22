import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import {
  appRoot,
  attachDiagnostics,
  cleanupTempDirs,
  closeApp,
  collectRendererLogs,
  expectAppReady,
  launchApp
} from './support/app'
import {
  createLocalProject,
  openSiblingWindow,
  sendComposerMessage,
  sendMessage
} from './support/chatActions'
import {
  assistantMessageAndExecCommandResponse,
  assistantMessageResponse,
  deferred,
  functionCallOutputCount,
  providerResponseBodies,
  startMockBackend
} from './support/mockBackend'

const assistant = (page: Page): Locator => page.locator('[data-role="assistant"]').last()
const input = (page: Page): Locator =>
  page.locator('.aui-lexical-input[contenteditable="true"]').last()

async function copyLink(app: ElectronApplication, original: Page, id: string): Promise<string> {
  // Exercise the real clipboard IPC without overwriting the developer's system clipboard.
  const interception = await app.evaluateHandle(({ clipboard }) => {
    const write = clipboard.writeText
    let captured = ''
    clipboard.writeText = (text) => {
      captured = text
    }
    return () => {
      clipboard.writeText = write
      return captured
    }
  })
  await original.evaluate(
    (conversationId) => window.desktopApp.conversations.copyLocalLink({ conversationId }),
    id
  )
  const url = await interception.evaluate((restore) => restore())
  expect(url.startsWith('daswork://conversation/')).toBe(true)
  await interception.dispose()
  return url
}

async function openSharedChat(
  app: ElectronApplication,
  logs: string[]
): Promise<{ original: Page; sibling: Page; id: string }> {
  const original = await app.firstWindow()
  collectRendererLogs(original, logs)
  await sendMessage(original, '打开同一个会话')
  await expect(assistant(original)).toContainText('初始回复')
  const row = original.locator('[data-section="recent"] [data-sidebar-thread]').first()
  await expect(row).toBeVisible()
  const id = await row.getAttribute('data-sidebar-thread')
  if (!id) throw new Error('Missing sidebar thread ID')
  const sibling = await openSiblingWindow(app, original, id, logs)
  await expect(assistant(sibling)).toContainText('初始回复')
  return { original, sibling, id }
}

test('archiving from a sidebar row makes the sibling read-only until restored with its draft', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(90_000)
  const draft = '恢复后发送这条草稿'
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse('resp-archive-first', 'msg-archive-first', '初始回复'),
      assistantMessageResponse('resp-restored', 'msg-restored', '已收到恢复后的草稿')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs)
    const { original, sibling, id } = await openSharedChat(app, logs)
    await input(sibling).fill(draft)
    await expect(input(sibling)).toContainText(draft)

    const row = (page: Page): Locator => page.locator('[data-sidebar-thread="' + id + '"]')
    await original.bringToFront()
    await row(original).first().hover()
    await row(original)
      .first()
      .getByRole('button', { name: /^归档「/ })
      .click()
    await expect(row(original)).toHaveCount(0)
    await expect(row(sibling)).toHaveCount(0)
    const archived = sibling.locator('[data-slot="archived-conversation"]')
    await expect(archived).toBeVisible()
    await expect(assistant(sibling)).toContainText('初始回复')
    await expect(input(sibling)).toHaveCount(0)
    await expect(sibling.getByRole('button', { name: '发送消息', exact: true })).toBeHidden()
    expect(providerResponseBodies(backend)).toHaveLength(1)

    await sibling.bringToFront()
    await sibling.screenshot({ path: testInfo.outputPath('sibling-readonly.png') })
    await archived.getByRole('button', { name: '恢复会话', exact: true }).click()
    await expect(archived).toHaveCount(0)
    await expect(row(original).first()).toBeVisible()
    await expect(row(sibling).first()).toBeVisible()
    await expect(input(sibling)).toContainText(draft)
    await sibling.screenshot({ path: testInfo.outputPath('sibling-restored.png') })
    await sibling.getByRole('button', { name: '发送消息', exact: true }).click()
    await expect(sibling.locator('[data-role="user"]').last()).toContainText(draft)
    await expect(assistant(sibling)).toContainText('已收到恢复后的草稿')
    expect(providerResponseBodies(backend)).toHaveLength(2)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})

test('delivers a queued follow-up once to both windows without replacing either unsent draft', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(90_000)
  const releaseTurn = deferred()
  const queued = '请接着回答排队的问题'
  const answer = '排队追问的唯一回复'
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse('resp-queue-first', 'msg-queue-first', '初始回复'),
      {
        ...assistantMessageResponse('resp-busy', 'msg-busy', '当前轮已结束'),
        beforeResponse: () => releaseTurn.promise
      },
      assistantMessageResponse('resp-queued', 'msg-queued', answer)
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs)
    const { original, sibling } = await openSharedChat(app, logs)
    const pages = [original, sibling]
    const drafts = ['原窗口未发送的草稿', '第二窗口未发送的草稿']
    await sendComposerMessage(sibling, '先等我把问题放入队列')
    await expect.poll(() => providerResponseBodies(backend).length).toBe(2)
    await expect(original.locator('[data-role="user"]').last()).toContainText(
      '先等我把问题放入队列'
    )
    await input(sibling).fill(queued)
    await sibling.getByRole('button', { name: '将追问加入队列' }).click()
    for (const [i, page] of pages.entries()) {
      await expect(page.locator('[data-slot="queued-follow-up-row"]')).toContainText(queued)
      await input(page).fill(drafts[i])
      await expect(input(page)).toContainText(drafts[i])
    }
    releaseTurn.resolve()
    for (const [i, page] of pages.entries()) {
      await expect(page.locator('[data-role="assistant"]').filter({ hasText: answer })).toHaveCount(
        1
      )
      await expect(page.locator('[data-role="user"]').filter({ hasText: queued })).toHaveCount(1)
      await expect(page.locator('[data-slot="queued-follow-up-row"]')).toHaveCount(0)
      await expect(input(page)).toContainText(drafts[i])
    }
    expect(providerResponseBodies(backend)).toHaveLength(3)
  } finally {
    releaseTurn.resolve()
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})

test('settles the same command approval from two windows once after a renderer reload', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(90_000)
  const callId = 'call-window-approval'
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse('resp-approval-first', 'msg-approval-first', '初始回复'),
      assistantMessageAndExecCommandResponse(
        'resp-approval-command',
        'msg-approval-command',
        '等待一次批准。',
        callId,
        {
          cmd: 'pwd',
          yield_time_ms: 5000,
          sandbox_permissions: 'require_escalated',
          justification: 'E2E verifies that two windows settle a shared approval once'
        },
        { phase: 'commentary' }
      ),
      assistantMessageResponse('resp-approved', 'msg-approved', '已完成一次审批')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs)
    const { original, sibling } = await openSharedChat(app, logs)
    const pages = [original, sibling]
    const panel = (page: Page): Locator => page.locator('[data-slot="server-request-panel"]')
    await sendComposerMessage(sibling, '请执行 pwd，等待批准。')
    for (const page of pages) await expect(panel(page)).toContainText('是否允许执行以下命令？')
    await original.reload()
    for (const page of pages) {
      await expect(panel(page).getByRole('button', { name: '允许一次', exact: true })).toBeEnabled()
    }
    const pendingIds = (page: Page): Promise<string[]> =>
      page.evaluate(async () =>
        (await window.desktopApp.codex.listPendingApprovals!()).map((r) => r.id)
      )
    const requests = await Promise.all(pages.map(pendingIds))
    expect(requests[0]).toHaveLength(1)
    expect(requests[1]).toEqual(requests[0])
    // Snapshot the same id first. Two UI clicks could race with dismissal before the second IPC.
    const results = await Promise.allSettled(
      pages.map((page) =>
        page.evaluate(
          (id) => window.desktopApp.codex.respondApproval(id, { action: 'approve' }),
          requests[0][0]
        )
      )
    )
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    const rejected = results.find((r) => r.status === 'rejected')
    expect(String(rejected?.reason)).toContain('Unknown approval request')
    for (const page of pages) {
      await expect(panel(page)).toBeHidden()
      await expect(assistant(page)).toContainText('已完成一次审批')
      expect(await pendingIds(page)).toEqual([])
    }
    const bodies = providerResponseBodies(backend)
    expect(bodies).toHaveLength(3)
    expect(functionCallOutputCount(bodies, callId)).toBe(1)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})

test('opens a local conversation in an authorized sibling window and follows one turn per send', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(120_000)
  const root = await mkdtemp(join(tmpdir(), 'daswork-e2e-windows-'))
  const wait = deferred()
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse('resp-window-first', 'msg-window-first', 'First window response'),
      {
        ...assistantMessageResponse(
          'resp-window-second',
          'msg-window-second',
          'Sibling window response'
        ),
        beforeResponse: () => wait.promise
      },
      assistantMessageResponse('resp-window-third', 'msg-window-third', 'Original window again')
    ]
  })
  const logs: string[] = []
  const options = {
    userDataDir: join(root, 'data'),
    codexHomeDir: join(root, 'codex'),
    preserveDataDirectories: true
  }
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs, options)
    const original = await app.firstWindow()
    collectRendererLogs(original, logs)
    await sendMessage(original, 'Create shared conversation')
    await expect(assistant(original)).toContainText('First window response')
    const id = await original.evaluate(
      async () =>
        (await window.desktopApp.conversations.refreshConversationList()).conversations[0]?.id
    )
    if (!id) throw new Error('Missing shared conversation')

    const url = await copyLink(app, original, id)
    const sibling = await openSiblingWindow(app, original, id, logs)
    await expect(assistant(sibling)).toContainText('First window response')
    expect(providerResponseBodies(backend)).toHaveLength(1)

    await input(original).fill('Keep this private draft')
    await sendComposerMessage(sibling, 'A remote turn')
    await expect(original.locator('[data-role="user"]').last()).toContainText('A remote turn')
    await expect(input(original)).toContainText('Keep this private draft')
    await sibling.reload()
    wait.resolve()
    await expect(assistant(original)).toContainText('Sibling window response')
    await expect(assistant(sibling)).toContainText('Sibling window response')
    await expect(input(original)).toContainText('Keep this private draft')
    await original.reload()
    await expectAppReady(original)
    await expect(input(original)).toContainText('Keep this private draft')
    expect(providerResponseBodies(backend)).toHaveLength(2)
    await sendComposerMessage(original, 'Back to the first window')
    await expect(assistant(sibling)).toContainText('Original window again')
    await expect(assistant(original)).toContainText('Original window again')
    expect(providerResponseBodies(backend)).toHaveLength(3)
    await sibling.close()

    await original
      .locator('[data-slot="codex-sidebar"]')
      .getByRole('button', { name: '新对话', exact: true })
      .click()
    await expect(assistant(original)).toHaveCount(0)
    await app.evaluate(({ app }, link) => {
      app.emit('second-instance', {}, ['DasWork', link], '', {})
    }, url + '?send=invalid')
    await expect(original.getByText(/无法打开会话，请检查链接/)).toBeVisible()
    await expect(assistant(original)).toHaveCount(0)
    await app.evaluate(({ app }, link) => {
      app.emit('open-url', { preventDefault: () => undefined }, link)
    }, url)
    await expect(assistant(original)).toContainText('Original window again')

    await closeApp(app)
    app = undefined
    app = await launchApp(backend, logs, { ...options, args: ['.', url], waitFor: 'workbench' })
    const restarted = await app.firstWindow()
    await expect(assistant(restarted)).toContainText('Original window again')
    const other = await openSiblingWindow(app, restarted, id, logs)
    await expect(assistant(other)).toContainText('Original window again')
    await other.getByRole('button', { name: '账户', exact: true }).click()
    await other.getByRole('button', { name: '退出登录', exact: true }).click()
    await expect.poll(() => app!.windows().length).toBe(1)
    const login = app.windows()[0]
    await expect(login.getByLabel('账号', { exact: true })).toBeVisible()
    expect(
      await login.evaluate(() =>
        window.desktopApp.conversations.getConversationList().then(
          () => true,
          () => false
        )
      )
    ).toBe(false)
    await app.evaluate(({ app }, link) => {
      app.emit('open-url', { preventDefault: () => undefined }, link)
    }, url)
    await login.getByLabel('账号', { exact: true }).fill('e2e.member')
    await login.getByLabel('密码', { exact: true }).fill('fixture-login-only')
    await login.getByRole('button', { name: '登录', exact: true }).click()
    await expect(assistant(login)).toContainText('Original window again')
    expect(providerResponseBodies(backend)).toHaveLength(3)
  } finally {
    wait.resolve()
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([root])
  }
})

test('moves the same thread in two windows and forgets its open pages, drafts and link after deletion', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(120_000)
  const root = await mkdtemp(join(tmpdir(), 'daswork-e2e-window-move-'))
  const target = join(root, 'destination')
  await mkdir(target)
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse('resp-window-move', 'msg-window-move', 'A disposable thread')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs)
    const original = await app.firstWindow()
    collectRendererLogs(original, logs)
    await sendMessage(original, 'Disposable conversation for the move and delete test')
    await expect(assistant(original)).toContainText('A disposable thread')
    const id = await original.evaluate(
      async () =>
        (await window.desktopApp.conversations.refreshConversationList()).conversations[0]?.id
    )
    if (!id) throw new Error('Missing disposable thread')
    const url = await copyLink(app, original, id)
    const sibling = await openSiblingWindow(app, original, id, logs)
    await expect(assistant(sibling)).toContainText('A disposable thread')
    const destination = 'E2E Window Destination'
    await createLocalProject(original, destination, target)
    const projectId = await original.evaluate(async (label) => {
      const state = await window.desktopApp.projects.getState()
      return Object.values(state.localProjects).find((project) => project.name === label)?.id
    }, destination)
    if (!projectId) throw new Error('Missing target project')
    const moved = await original.evaluate(
      async ({ threadId, projectId }) => {
        const request = { threadIds: [threadId], projectId }
        const preview = await window.desktopApp.conversationActions.move(request)
        return preview.status === 'confirmation'
          ? window.desktopApp.conversationActions.move({
              ...request,
              confirmation: preview.confirmation
            })
          : preview
      },
      { threadId: id, projectId }
    )
    expect(moved).toEqual({ status: 'moved', threadIds: [id] })
    for (const page of [original, sibling]) {
      const group = page
        .locator('[data-slot="collapsible"]')
        .filter({
          has: page.getByRole('button', { name: destination, exact: true })
        })
        .last()
      await expect(group.locator('[data-sidebar-thread="' + id + '"]')).toBeVisible()
      await expect(assistant(page)).toContainText('A disposable thread')
    }
    await input(sibling).fill('Forget on delete')
    const result = await original.evaluate(async (threadId) => {
      const preview = await window.desktopApp.conversationActions.delete({ threadId })
      if (preview.status !== 'confirmation' || preview.childThreadIds.length)
        throw new Error('Unexpected delete scope')
      return window.desktopApp.conversationActions.delete({
        threadId,
        confirmation: preview.confirmation
      })
    }, id)
    expect(result).toEqual({ status: 'deleted', threadIds: [id] })
    for (const page of [original, sibling]) {
      await expect(page.locator('[data-sidebar-thread="' + id + '"]')).toHaveCount(0)
      await expect(assistant(page)).toHaveCount(0)
      await expect(input(page)).not.toContainText('Forget on delete')
      expect(
        await page.evaluate(() => sessionStorage.getItem('daswork.active-conversation.v1'))
      ).toBeNull()
    }
    await sibling.reload()
    await expectAppReady(sibling)
    await expect(assistant(sibling)).toHaveCount(0)
    await sibling.close()
    await app.evaluate(({ app }, link) => {
      app.emit('second-instance', {}, ['DasWork', link], '', {})
    }, url)
    await expect(original.getByText(/无法打开会话，请检查链接/)).toBeVisible()
    await expect(assistant(original)).toHaveCount(0)
    expect(providerResponseBodies(backend)).toHaveLength(1)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([root])
  }
})

test('keeps project ownership on a recent drop and merges two open section editors', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(160_000)
  const root = await mkdtemp(join(tmpdir(), 'daswork-e2e-sidebar-'))
  const options = {
    userDataDir: join(root, 'data'),
    codexHomeDir: join(root, 'codex'),
    preserveDataDirectories: true
  }
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse('resp-list-a', 'msg-list-a', '第一段回复'),
      assistantMessageResponse('resp-list-b', 'msg-list-b', '第二段回复')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  const rail = (page: Page): Locator => page.locator('[data-slot="codex-sidebar"]')
  const recent = (page: Page): Locator => rail(page).locator('[data-section="recent"]')
  const newSection = async (page: Page, title: string): Promise<Locator> => {
    await page.bringToFront()
    await recent(page).getByRole('button', { name: '最近会话 的更多操作' }).click()
    await page.getByRole('menuitem', { name: '新建分区', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '新建分区' })
    await dialog.getByRole('textbox').fill(title)
    return dialog.getByRole('button', { name: /^创建/ })
  }
  try {
    app = await launchApp(backend, logs, options)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await createLocalProject(page, '设计中心', appRoot)
    await expect(page.locator('[data-slot="composer-project-card"]')).toContainText('设计中心')
    await sendComposerMessage(page, '整理用户反馈')
    await expect(assistant(page)).toContainText('第一段回复')
    await rail(page).getByRole('button', { name: '新对话', exact: true }).click()
    await sendComposerMessage(page, '检查颜色对比度')
    await expect(assistant(page)).toContainText('第二段回复')
    const rows = recent(page).locator('[data-sidebar-thread]')
    await expect(rows).toHaveCount(2)
    const row = rows.filter({ hasText: '整理用户反馈' })
    const id = await row.getAttribute('data-sidebar-thread')
    const owner = (win = page): Promise<unknown> =>
      win.evaluate(
        async (key) => (await window.desktopApp.projects.getState()).threadProjectAssignments[key],
        id!
      )
    const initial = await owner()
    expect(initial).toMatchObject({ projectKind: 'local' })
    const snapshot = async (name: string): Promise<void> => {
      await page.mouse.move(730, 100)
      await rail(page).screenshot({
        path: testInfo.outputPath(name + '.png'),
        scale: 'css',
        animations: 'disabled'
      })
    }
    await snapshot('recent-before')
    await row.dragTo(rows.filter({ hasText: '检查颜色对比度' }))
    await page.reload()
    await expectAppReady(page)
    await expect(rail(page).locator('[data-section="projects"] [data-sidebar-thread]')).toHaveCount(
      2
    )
    expect(await owner()).toEqual(initial)
    await snapshot('recent-reloaded')
    const sort = async (label: string): Promise<void> => {
      await recent(page).getByRole('button', { name: '最近会话 的更多操作' }).click()
      await page.getByRole('menuitem', { name: '会话排序' }).hover()
      await page.getByRole('menuitem', { name: label, exact: true }).click()
    }
    const latest = await rows.first().getAttribute('data-sidebar-thread')
    const other = await rows.last().getAttribute('data-sidebar-thread')
    await sort('手动排序')
    await rows.last().dragTo(rows.first())
    await expect(rows.first()).toHaveAttribute('data-sidebar-thread', other!)
    await page.reload()
    await expectAppReady(page)
    await expect(rows.first()).toHaveAttribute('data-sidebar-thread', other!)
    await sort('最近更新')
    await expect(rows.first()).toHaveAttribute('data-sidebar-thread', latest!)
    expect(await owner()).toEqual(initial)
    const sibling = await openSiblingWindow(app, page, id!, logs)
    const first = await newSection(page, '待跟进')
    const second = await newSection(sibling, '待审查')
    await second.click()
    await expect(rail(sibling)).toContainText('待审查')
    await page.bringToFront()
    await first.click()
    for (const win of [page, sibling]) {
      await expect(rail(win)).toContainText('待跟进')
      await expect(rail(win)).toContainText('待审查')
    }
    await page.reload()
    await expectAppReady(page)
    await expect(rail(page).locator('[data-section^="section:"]')).toHaveCount(2)
    expect(await owner()).toEqual(initial)
    await snapshot('sections-reloaded')

    await closeApp(app)
    app = undefined
    app = await launchApp(backend, logs, { ...options, waitFor: 'workbench' })
    const restarted = await app.firstWindow()
    collectRendererLogs(restarted, logs)
    const sections = rail(restarted).locator('[data-section^="section:"]')
    await expect(sections).toHaveCount(2)
    await expect(sections).toContainText(['待审查', '待跟进'])
    expect(await owner(restarted)).toEqual(initial)
    expect(providerResponseBodies(backend)).toHaveLength(2)
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([root])
  }
})

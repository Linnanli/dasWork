import { mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { runGit } from '../../src/main/localGit/gitCli'
import {
  attachDiagnostics,
  cleanupTempDirs,
  closeApp,
  collectRendererLogs,
  e2eTempRoot,
  launchApp
} from './support/app'
import {
  chooseSidebarSubmenu,
  createLocalProject,
  currentDirectory,
  openArchivedChats,
  sendComposerMessage
} from './support/chatActions'
import { outboundCodexRequestParams } from './support/codexPackets'
import {
  assistantMessageResponse,
  functionCallOutputText,
  providerResponseBodies,
  startMockBackend
} from './support/mockBackend'

async function git(root: string, ...args: string[]): Promise<string> {
  return (
    await runGit(root, [
      '-c',
      'user.name=E2E Fixture',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgSign=false',
      '-c',
      'core.hooksPath=',
      ...args
    ])
  ).stdout.trim()
}

const recent = (page: Page): Locator =>
  page.locator('[data-section="recent"] [data-sidebar-thread]')
const recentRow = (page: Page, id: string): Locator =>
  page.locator('[data-section="recent"] [data-sidebar-thread="' + id + '"]')
const reply = (page: Page): Locator => page.locator('[data-role="assistant"]').last()
const marker = 'forkbodytoken'

async function expectCopiedMessageHits(page: Page, count: number): Promise<void> {
  await page.keyboard.press('ControlOrMeta+k')
  const search = page.getByRole('dialog', { name: '搜索会话和命令' })
  await search.getByRole('combobox').fill(marker)
  await expect(search.getByRole('option').filter({ hasText: marker })).toHaveCount(count)
  await page.keyboard.press('Escape')
  await expect(search).toBeHidden()
}

async function openThread(page: Page, id: string): Promise<void> {
  const button = recentRow(page, id).locator('button').first()
  await button.click()
  await expect(button).toHaveAttribute('aria-current', 'page')
  await expect(reply(page)).toContainText('分叉之前的回复')
  await expect(page.locator('[data-role="user"]')).toHaveCount(1)
}

test('forks into a detached Git worktree, restores the archived fork before its first send and resumes both contexts independently', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(240_000)
  const root = await realpath(await mkdtemp(join(e2eTempRoot(), 'dw-fork-')))
  const repo = join(root, 'repo')
  const launch = {
    userDataDir: join(root, 'profile'),
    codexHomeDir: join(root, 'home'),
    preserveDataDirectories: true
  }
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse('resp-initial', 'msg-initial', '分叉之前的回复 ' + marker),
      currentDirectory('cwd-fork'),
      assistantMessageResponse('resp-fork', 'msg-fork', '已核对新工作树'),
      currentDirectory('cwd-source'),
      assistantMessageResponse('resp-source', 'msg-source', '已核对原项目')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    await mkdir(repo)
    await git(repo, 'init')
    const tracked = join(repo, 'tracked.txt')
    await writeFile(tracked, 'committed\n')
    await git(repo, 'add', 'tracked.txt')
    await git(repo, 'commit', '-m', 'Base')
    const head = await git(repo, 'rev-parse', 'HEAD')
    const branch = await git(repo, 'branch', '--show-current')
    await writeFile(tracked, 'staged\n')
    await git(repo, 'add', 'tracked.txt')
    await writeFile(tracked, 'unstaged\n')
    await writeFile(join(repo, 'notes.txt'), 'untracked\n')

    app = await launchApp(backend, logs, launch)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await createLocalProject(page, '工作树验收', repo)
    await expect(page.locator('[data-slot="composer-project-card"]')).toContainText('工作树验收')
    await sendComposerMessage(page, '记录原始上下文')
    await expect(reply(page)).toContainText('分叉之前的回复')
    await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
    await expect(recent(page)).toHaveCount(1)
    const sourceId = await recent(page).getAttribute('data-sidebar-thread')
    if (!sourceId) throw new Error('Missing source thread')
    expect(await chooseSidebarSubmenu(recent(page), '分叉', '分叉到新工作树')).toEqual([
      '在本地分叉',
      '分叉到新工作树'
    ])
    const prompt = page.getByRole('dialog', { name: /分叉到新工作树/ })
    await expect(prompt).toContainText('原会话和项目文件会保留')
    await prompt.screenshot({ path: testInfo.outputPath('fork-confirm.png') })
    expect(outboundCodexRequestParams(logs, 'thread/fork')).toHaveLength(0)
    await prompt.getByRole('button', { name: '创建工作树并分叉' }).click()
    await expect(recent(page)).toHaveCount(2, { timeout: 30_000 })
    const forked = page.locator(
      '[data-section="recent"] [data-sidebar-thread]:not([data-sidebar-thread="' + sourceId + '"])'
    )
    await expect(forked.locator('button').first()).toHaveAttribute('aria-current', 'page')
    const forkId = await forked.getAttribute('data-sidebar-thread')
    if (!forkId) throw new Error('Missing forked thread')
    await expect(reply(page)).toContainText('分叉之前的回复')
    const state = await page.evaluate(() => window.desktopApp.projects.getState())
    const owner = state.threadProjectAssignments[forkId]
    if (owner?.projectKind !== 'local' || !owner.managedWorktree)
      throw new Error('Missing worktree assignment')
    const target = owner.managedWorktree.worktreePath
    expect(basename(dirname(target))).toBe('worktrees')
    expect(owner.cwd).toBe(target)
    expect(owner.managedWorktree).toMatchObject({
      createdFrom: 'conversation-fork',
      repositoryRoot: repo,
      branch: null,
      ref: head
    })
    expect(state.threadWritableRoots[forkId]).toEqual([target])
    expect(state.threadProjectAssignments[sourceId]).toMatchObject({
      projectKind: 'local',
      projectId: owner.projectId,
      cwd: repo
    })
    expect(outboundCodexRequestParams(logs, 'thread/fork')).toMatchObject([
      {
        threadId: sourceId,
        lastTurnId: expect.any(String),
        cwd: target,
        runtimeWorkspaceRoots: [target],
        ephemeral: false
      }
    ])
    expect(providerResponseBodies(backend)).toHaveLength(1)
    expect(await git(target, 'branch', '--show-current')).toBe('')
    expect(await git(target, 'rev-parse', 'HEAD')).toBe(head)
    expect(await git(target, 'show', ':tracked.txt')).toBe('committed')
    expect(await readFile(join(target, 'tracked.txt'), 'utf8')).toBe('unstaged\n')
    expect(await readFile(join(target, 'notes.txt'), 'utf8')).toBe('untracked\n')
    await writeFile(join(target, 'tracked.txt'), 'fork only\n')
    expect(await git(repo, 'branch', '--show-current')).toBe(branch)
    expect(await git(repo, 'show', ':tracked.txt')).toBe('staged')
    expect(await readFile(tracked, 'utf8')).toBe('unstaged\n')

    await closeApp(app)
    app = undefined
    app = await launchApp(backend, logs, { ...launch, waitFor: 'workbench' })
    const cold = await app.firstWindow()
    collectRendererLogs(cold, logs)
    await expect(recent(cold)).toHaveCount(2)
    await expectCopiedMessageHits(cold, 2)
    const restored = await cold.evaluate(() => window.desktopApp.projects.getState())
    expect(restored.threadProjectAssignments[forkId]).toEqual(owner)
    expect(restored.threadWritableRoots[forkId]).toEqual([target])
    expect(await readFile(join(target, 'tracked.txt'), 'utf8')).toBe('fork only\n')
    await openThread(cold, forkId)
    const archiveRow = recentRow(cold, forkId)
    await archiveRow.hover()
    await archiveRow.getByRole('button', { name: /^归档「/ }).click()
    await expect(archiveRow).toHaveCount(0)
    await expect(recentRow(cold, sourceId)).toBeVisible()
    await closeApp(app)
    app = undefined

    // This launch also continues both conversations. The signed-in fixture
    // must select its model before the composer can send.
    app = await launchApp(backend, logs, launch)
    const reopened = await app.firstWindow()
    collectRendererLogs(reopened, logs)
    await expect(recentRow(reopened, sourceId)).toBeVisible()
    await expect(reopened.locator('[data-sidebar-thread="' + forkId + '"]')).toHaveCount(0)
    await expectCopiedMessageHits(reopened, 1)
    const archive = await openArchivedChats(reopened)
    await expect(archive).toContainText('记录原始上下文')
    await archive.screenshot({ path: testInfo.outputPath('fork-archived.png') })
    await archive.getByRole('button', { name: '取消归档', exact: true }).click()
    await expect(archive).toContainText('暂无已归档的聊天')
    await reopened.keyboard.press('Escape')
    await expect(recent(reopened)).toHaveCount(2)
    await expectCopiedMessageHits(reopened, 2)
    await openThread(reopened, forkId)
    expect(outboundCodexRequestParams(logs, 'thread/archive')).toMatchObject([{ threadId: forkId }])
    expect(outboundCodexRequestParams(logs, 'thread/unarchive')).toMatchObject([
      { threadId: forkId }
    ])
    expect(providerResponseBodies(backend)).toHaveLength(1)
    await sendComposerMessage(reopened, '核对新工作树的目录')
    await expect(reply(reopened)).toContainText('已核对新工作树')
    await openThread(reopened, sourceId)
    await sendComposerMessage(reopened, '核对原项目的目录')
    await expect(reply(reopened)).toContainText('已核对原项目')
    const bodies = providerResponseBodies(backend)
    expect(bodies).toHaveLength(5)
    expect(JSON.stringify(bodies[1])).toContain('分叉之前的回复')
    expect(functionCallOutputText(bodies[2], 'cwd-fork')).toContain(target)
    expect(JSON.stringify(bodies[3])).toContain('分叉之前的回复')
    expect(JSON.stringify(bodies[3])).not.toContain('已核对新工作树')
    expect(functionCallOutputText(bodies[4], 'cwd-source')).toContain(repo)
    const turns = outboundCodexRequestParams(logs, 'turn/start')
    expect(turns).toMatchObject(
      [
        [sourceId, repo],
        [forkId, target],
        [sourceId, repo]
      ].map(([threadId, cwd]) => ({
        threadId,
        cwd,
        runtimeWorkspaceRoots: [cwd],
        sandboxPolicy: { type: 'workspaceWrite', writableRoots: [cwd] }
      }))
    )
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([root])
  }
})

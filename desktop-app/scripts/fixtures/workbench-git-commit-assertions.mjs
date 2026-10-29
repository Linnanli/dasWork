import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from '@playwright/test'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Isolated production UI acceptance. */
const generationEffects = (stats) =>
  Object.fromEntries(
    Object.entries(stats).filter(
      ([key]) =>
        (key.endsWith('Posts') && !key.startsWith('registration')) || key === 'upstreamCalls'
    )
  )

export async function verifyWorkbenchGitCommit({
  page,
  application,
  fixture,
  readOwners,
  workspace,
  report,
  relaunch
}) {
  const git = (...args) => execFileSync('git', args, { cwd: workspace, encoding: 'utf8' }).trim()
  git('config', 'user.name', 'Git generation fixture')
  git('config', 'user.email', 'git-fixture@invalid')
  const before = git('rev-parse', 'HEAD')
  writeFileSync(join(workspace, 'notes.txt'), 'after Git generation\n')
  const openDialog = async () => {
    const open = page.getByRole('button', { name: '打开工作区', exact: true })
    if (await open.isVisible().catch(() => false)) await open.press('Enter')
    if (
      !(await page
        .locator('[data-slot="review-workspace"]')
        .isVisible()
        .catch(() => false))
    ) {
      const tab = page.getByRole('button', { name: 'Open workspace tab', exact: true })
      if (await tab.isVisible().catch(() => false)) {
        await tab.click()
        await page.getByRole('menuitem', { name: /^Review/ }).click()
      } else {
        const review = page.getByRole('button', { name: /^审阅/ })
        if (await review.isVisible().catch(() => false)) await review.click()
      }
    }
    const button = page
      .locator('[data-slot="review-workspace"]')
      .getByRole('button', { name: '提交或推送', exact: true })
    await expect(button).toBeEnabled({ timeout: 15_000 })
    await button.click()
    const dialog = page.locator('[data-slot="commit-or-push-dialog"]')
    await expect(dialog).toBeVisible()
    return dialog
  }
  let dialog = await openDialog()
  if (report.scenario === 'git-model-unavailable') {
    const effects = generationEffects((await fixture.observe()).stats)
    fixture.rejectCurrentModel()
    await dialog.locator('[data-action="commit"]').click()
    await expect(dialog.getByRole('alert')).toContainText('模型', { timeout: 15_000 })
    await expect(dialog.getByLabel('提交信息', { exact: true })).toBeEnabled()
    assert.equal((await readOwners()).length, 0, 'UNQUALIFIED_MODEL_CREATED_EXECUTION')
    assert.deepEqual(generationEffects((await fixture.observe()).stats), effects)
    assert.equal(git('rev-parse', 'HEAD'), before)
    assert.equal(git('diff', '--cached', '--name-only'), '')
    await page.reload()
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
    assert.equal((await readOwners()).length, 0)
    assert.deepEqual(generationEffects((await fixture.observe()).stats), effects)
    report.checks.push({
      gitUnavailableModelZeroExecution: true,
      gitRefusalNeverStagesOrCommits: true
    })
    return
  }
  await dialog.locator('[data-action="commit"]').click()
  if (report.scenario.startsWith('git-cancel-')) {
    const streaming = report.scenario === 'git-cancel-stream'
    const point = streaming ? 'streamChunksForwarded' : 'confirmationRequestsHeld'
    await expect
      .poll(async () => (await fixture.observe()).stats[point] ?? 0, { timeout: 30_000 })
      .toBeGreaterThan(0)
    await dialog.getByRole('button', { name: '取消生成', exact: true }).click()
    await expect(dialog.getByLabel('提交信息', { exact: true })).toBeEnabled({ timeout: 30_000 })
    const originals = await readOwners()
    assert.equal(originals.length, 1)
    const owner = originals[0]
    assert(owner.chatStop, 'GIT_STOP_NOT_RETAINED')
    assert.equal(owner.nativeTurns.length, 1)
    assert.notEqual(owner.nativeTurns[0].state, 'COMPLETED')
    assert.equal(owner.credentialCleanups.length, 1)
    assert.equal(owner.credentialCleanups[0].observedCleanupState, 'CONFIRMED')
    const observation = await fixture.observe()
    assert.equal(observation.stats.upstreamCalls, Number(streaming))
    assert.equal(observation.journalContainsKey, false)
    assert.equal(git('rev-parse', 'HEAD'), before)
    assert.equal(git('diff', '--cached', '--name-only'), '')
    const effects = generationEffects(observation.stats)
    const queryOriginal = async () => {
      const result = await page.evaluate(
        ({ workspace, requestId }) =>
          window.desktopApp.git.readCommitMessage({
            target: {
              conversationId: 'git-cancel-query',
              hostId: 'local',
              cwd: workspace,
              gitRoot: workspace
            },
            requestId
          }),
        { workspace, requestId: owner.operationId }
      )
      assert.equal(result.requestId, owner.operationId)
      assert.equal(result.status, 'cancel-requested')
      assert.equal(result.message, undefined, 'CANCEL_RETURNED_PARTIAL_SUBJECT')
      assert.equal(result.credentialCleanupState, 'CONFIRMED')
      assert.equal(git('rev-parse', 'HEAD'), before)
      assert.equal(git('diff', '--cached', '--name-only'), '')
      assert.deepEqual(generationEffects((await fixture.observe()).stats), effects)
      report.gitCancelledOriginal = result
    }
    await queryOriginal()
    await page.reload()
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
    await queryOriginal()
    await application.close()
    const restarted = await relaunch()
    application = restarted.application
    page = restarted.page
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({
      timeout: 30_000
    })
    await queryOriginal()
    assert.equal((await readOwners()).length, 1)
    report.checks.push({
      gitCancelledBeforeSend: !streaming,
      gitCancelledDuringStream: streaming,
      gitCancellationNeverStagesOrCommits: true,
      gitCancelledOriginalQueriesAndRestartSendNothing: true,
      gitCancelledCredentialCleanupConfirmed: true
    })
    return
  }
  await expect.poll(() => git('rev-parse', 'HEAD'), { timeout: 60_000 }).not.toBe(before)
  const committed = git('rev-parse', 'HEAD')
  assert.equal(git('log', '-1', '--format=%s'), 'Update notes')
  await expect(dialog).toHaveCount(0)
  let owners = await readOwners()
  assert.equal(owners.length, 1)
  let owner = owners[0]
  assert(owner.chatWorkflow.gitCommitMessage)
  assert.equal(owner.nativeTurns[0].state, 'COMPLETED')
  assert.equal(owner.chatContinuations?.length ?? 0, 0)
  await expect
    .poll(
      () =>
        page.evaluate(
          ({ workspace, requestId }) =>
            window.desktopApp.git
              .readCommitMessage({
                requestId,
                target: {
                  conversationId: 'git-cleanup-query',
                  hostId: 'local',
                  cwd: workspace,
                  gitRoot: workspace
                }
              })
              .then((result) => result.credentialCleanupState),
          { workspace, requestId: owner.operationId }
        ),
      { timeout: 20_000 }
    )
    .toBe('CONFIRMED')
  owners = await readOwners()
  owner = owners[0]
  assert.equal(owner.credentialCleanups?.length, 1)
  assert.equal(owner.credentialCleanups[0].observedCleanupState, 'CONFIRMED')
  const effects = generationEffects((await fixture.observe()).stats)
  report.gitOriginal = {
    requestId: owner.operationId,
    nativeThreadId: owner.nativeThreadId,
    nativeTurnId: owner.nativeTurns[0].nativeTurnId,
    phase: owner.nativeTurns[0].state,
    credentialCleanupState: owner.credentialCleanups[0].observedCleanupState
  }
  writeFileSync(join(workspace, 'notes.txt'), 'later changes must remain uncommitted\n')
  const queryOriginal = async () => {
    dialog = await openDialog()
    const records = await page.evaluate(
      ({ workspace }) =>
        window.desktopApp.git.listCommitMessages({
          target: {
            conversationId: 'git-acceptance-query',
            hostId: 'local',
            cwd: workspace,
            gitRoot: workspace
          }
        }),
      { workspace }
    )
    report.gitListed = records
    assert.equal(records.length, 1, 'GIT_ORIGINAL_NOT_LISTED')
    await expect(dialog.getByRole('button', { name: '查询原结果', exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: '查询原结果', exact: true }).click()
    await expect(dialog).toContainText('Update notes')
    const result = await page.evaluate(
      ({ requestId, workspace }) =>
        window.desktopApp.git.readCommitMessage({
          requestId,
          target: {
            conversationId: 'git-acceptance-query',
            hostId: 'local',
            cwd: workspace,
            gitRoot: workspace
          }
        }),
      { requestId: owner.operationId, workspace }
    )
    assert.equal(result.message, 'Update notes')
    assert.equal(result.archived, true, 'GIT_THREAD_NOT_ARCHIVED')
    assert.equal(result.credentialCleanupState, 'CONFIRMED')
    const chats = await page.evaluate(() =>
      window.desktopApp.conversations.refreshConversationList()
    )
    assert(
      !chats.conversations.some((entry) => entry.id === owner.nativeThreadId),
      'GIT_THREAD_VISIBLE_IN_CHAT_LIST'
    )
    await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('')
    await dialog.getByRole('button', { name: '填入提交信息', exact: true }).click()
    await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('Update notes')
    assert.equal(git('rev-parse', 'HEAD'), committed, 'QUERY_REPEATED_GIT_COMMIT')
    assert.deepEqual(
      generationEffects((await fixture.observe()).stats),
      effects,
      'QUERY_CREATED_MODEL_EFFECTS'
    )
  }
  await queryOriginal()
  await page.reload()
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
  await queryOriginal()
  await application.close()
  const restarted = await relaunch()
  application = restarted.application
  page = restarted.page
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({
    timeout: 30_000
  })
  await queryOriginal()
  assert.equal((await readOwners()).length, 1)
  report.completedTurns = 1
  report.checks.push({
    gitOriginalUiGenerationAndCommit: true,
    gitQueriesAndReloadSendNothing: true,
    gitColdRestartReadsOriginalResult: true,
    gitQueryDoesNotCommit: true,
    gitThreadArchivedAndHiddenFromChat: true,
    gitCredentialCleanupConfirmed: true
  })
}

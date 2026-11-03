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
    assert.equal((await readOwners()).length, 0, 'GIT_PERSISTED_A_WORKFLOW')
    const observation = await fixture.observe()
    assert.equal(observation.journalContainsKey, false)
    assert.equal(git('rev-parse', 'HEAD'), before)
    assert.equal(git('diff', '--cached', '--name-only'), '')
    const effects = generationEffects(observation.stats)
    await page.reload()
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
    await application.close()
    const restarted = await relaunch()
    application = restarted.application
    page = restarted.page
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({
      timeout: 30_000
    })
    assert.equal((await readOwners()).length, 0)
    assert.deepEqual(generationEffects((await fixture.observe()).stats), effects)
    assert.equal(git('rev-parse', 'HEAD'), before)
    report.checks.push({
      gitCancelledBeforeSend: !streaming,
      gitCancelledDuringStream: streaming,
      gitCancellationNeverStagesOrCommits: true,
      gitReloadAndRestartSendNothing: true,
      gitCreatesNoDurableWorkflow: true
    })
    return
  }
  await expect.poll(() => git('rev-parse', 'HEAD'), { timeout: 60_000 }).not.toBe(before)
  const committed = git('rev-parse', 'HEAD')
  assert.equal(git('log', '-1', '--format=%s'), 'Update notes')
  await expect(dialog).toHaveCount(0)
  assert.equal((await readOwners()).length, 0, 'GIT_PERSISTED_A_WORKFLOW')
  const effects = generationEffects((await fixture.observe()).stats)
  writeFileSync(join(workspace, 'notes.txt'), 'later changes must remain uncommitted\n')
  const verifyNoRecovery = async () => {
    dialog = await openDialog()
    await expect(dialog.getByRole('button', { name: '查询原结果', exact: true })).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: '填入提交信息', exact: true })).toHaveCount(0)
    await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('')
    assert.equal(git('rev-parse', 'HEAD'), committed, 'REOPEN_REPEATED_GIT_COMMIT')
    assert.deepEqual(generationEffects((await fixture.observe()).stats), effects)
    assert.equal((await readOwners()).length, 0)
    assert.equal(
      await page.evaluate(
        () =>
          'readCommitMessage' in window.desktopApp.git ||
          'listCommitMessages' in window.desktopApp.git
      ),
      false
    )
  }
  await verifyNoRecovery()
  await page.reload()
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
  await verifyNoRecovery()
  await application.close()
  const restarted = await relaunch()
  application = restarted.application
  page = restarted.page
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({
    timeout: 30_000
  })
  await verifyNoRecovery()
  report.completedTurns = 1
  report.checks.push({
    gitOneShotUiGenerationAndCommit: true,
    gitReopenReloadAndRestartSendNothing: true,
    gitCreatesNoDurableWorkflow: true,
    gitHistoryAndRecoveryApisRemoved: true
  })
}

import assert from 'node:assert/strict'
import { expect } from '@playwright/test'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Isolated full-workbench fault verification. */
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if (error.code === 'ESRCH') return false
    throw error
  }
}
const sends = (stats) =>
  Object.fromEntries(
    [
      'taskPosts',
      'preparationPosts',
      'issuePosts',
      'claimPosts',
      'proofPosts',
      'upstreamCalls'
    ].map((key) => [key, stats[key] ?? 0])
  )

/** Kill Main only after the original V2 request reached the supplier; preserve its UNKNOWN result. */
export async function verifyWorkbenchActiveRestart({
  application,
  page,
  fixture,
  readOwners,
  login,
  relaunch,
  report
}) {
  await expect
    .poll(async () => (await fixture.observe()).stats.upstreamCalls, { timeout: 30_000 })
    .toBe(1)
  const original = await fixture.observe()
  const owners = await readOwners()
  assert.equal(owners.length, 1)
  const workflow = owners[0].chatWorkflow
  const turn = owners[0].nativeTurns[0]
  assert.equal(turn.registrations.length, 1)
  assert.match(turn.registrations[0].confirmationHash, /^[a-f0-9]{64}$/)
  assert.equal(original.closures.length, 0)
  assert.equal(original.nativeState, 'ACTIVE')
  const before = sends(original.stats)
  assert.deepEqual(before, {
    taskPosts: 1,
    preparationPosts: 1,
    issuePosts: 1,
    claimPosts: 1,
    proofPosts: 1,
    upstreamCalls: 1
  })
  const mainPid = application.process().pid
  const executionPids = [...original.nativePids]
  assert(executionPids.length > 0)
  assert(application.process().kill('SIGKILL'))
  fixture.releaseFirstResponse()
  await expect.poll(() => alive(mainPid), { timeout: 15_000 }).toBe(false)
  await expect.poll(() => executionPids.some(alive), { timeout: 15_000 }).toBe(false)
  const restarted = await relaunch()
  application = restarted.application
  page = restarted.page
  assert.notEqual(application.process().pid, mainPid)
  await expect(page.getByLabel('账号', { exact: true })).toBeVisible({ timeout: 30_000 })
  await login()
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({
    timeout: 30_000
  })
  const list = await page.evaluate(() => window.desktopApp.conversations.refreshConversationList())
  const row = list.conversations.find((item) => item.id === original.nativeThreadId)
  assert(row, 'ORIGINAL_THREAD_NOT_IN_OWNER_LIST')
  await page
    .locator('[data-slot="codex-sidebar"]')
    .getByRole('button', { name: row.title || 'New Chat', exact: false })
    .first()
    .click()
  const notice = page.locator('[data-slot="workbench-execution-recovery"]')
  await expect(notice).toContainText('原调用结果未知')
  await expect(notice).toContainText('上游是否停止及最终费用尚未确认')
  const read = () =>
    page.evaluate(
      (conversationId) => window.desktopApp.conversations.openConversation({ conversationId }),
      original.nativeThreadId
    )
  const recovered = await read()
  assert.equal(recovered.executionRecovery.phase, 'UNKNOWN')
  assert.equal(recovered.executionRecovery.credentialCleanup, null)
  const afterRead = await fixture.observe()
  assert.deepEqual(sends(afterRead.stats), before, 'READ_OR_RESTART_CREATED_EXECUTION')
  assert.equal(afterRead.serverTaskId, original.serverTaskId)
  assert.equal(afterRead.nativeThreadId, original.nativeThreadId)
  assert.deepEqual((await readOwners())[0].chatWorkflow, workflow)
  assert.deepEqual((await readOwners())[0].nativeTurns[0].intent, turn.intent)
  await notice.getByRole('button', { name: '停止后续请求', exact: true }).click()
  await expect(notice.getByRole('button', { name: '已请求停止', exact: true })).toBeDisabled()
  await expect
    .poll(async () => (await fixture.observe()).credentialCleanups[0]?.receipt?.state, {
      timeout: 20_000
    })
    .toBe('ACCEPTED')
  await expect
    .poll(
      async () => {
        await notice.getByRole('button', { name: '核对原状态', exact: true }).click()
        return (await read()).executionRecovery.credentialCleanup
      },
      { timeout: 30_000, intervals: [1000, 2000] }
    )
    .toBe('CONFIRMED')
  const stopped = await fixture.observe()
  assert.deepEqual(sends(stopped.stats), before, 'STOP_CREATED_EXECUTION')
  assert.equal(stopped.credentialCleanups.length, 1)
  assert.equal(
    stopped.lifecycles.filter(
      (entry) => entry.intent.action === 'STOP' && entry.receipt?.state === 'ACCEPTED'
    ).length,
    1
  )
  assert.equal(
    stopped.lifecycles.filter((entry) => entry.intent.action === 'NATIVE_TERMINAL').length,
    0
  )
  assert.equal(stopped.closures.length, 0)
  assert.notEqual(stopped.nativeState, 'INTERRUPTED')
  assert.equal((await read()).executionRecovery.phase, 'STOP_REQUESTED')
  report.checks.push({
    actualMainKilledDuringV2SupplierRequest: true,
    crashRequiredExplicitFixtureLogin: true,
    originalExecutionProcessesExited: true,
    newMainRegistered: true,
    sameTaskThreadWorkflowAndTurnIntent: true,
    originalStatusUnknown: true,
    stopFromOriginalVisibleRecoveryNotice: true,
    originalCredentialCleanupConfirmed: true,
    upstreamStopAndFeesUnknown: true,
    noNewTaskTurnKeyProofOrSupplierRequest: true
  })
  report.scenarios = [original, afterRead, stopped]
  return { application, page }
}

import assert from 'node:assert/strict'
import { expect } from '@playwright/test'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Actual V2 failure-path verification with a local supplier. */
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

/** The supplier's real HTTP 401 travels through LiteLLM, Java and the native app-server. */
export async function verifyWorkbenchAuthenticationFailure({ page, fixture, report }) {
  const composer = page.locator('.aui-composer-input [contenteditable="true"]')
  await composer.fill('Original V2 request with one local supplier authentication failure')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await expect
    .poll(async () => (await fixture.observe()).stats.upstreamCalls, { timeout: 60_000 })
    .toBe(1)
  await expect
    .poll(async () => ['UNKNOWN', 'FAILED'].includes((await fixture.observe()).nativeState), {
      timeout: 30_000
    })
    .toBe(true)
  const observed = await fixture.observe()
  assert.deepEqual(observed.failures, [])
  assert.deepEqual(sends(observed.stats), {
    taskPosts: 1,
    preparationPosts: 1,
    issuePosts: 1,
    claimPosts: 1,
    proofPosts: 1,
    upstreamCalls: 1
  })
  assert.equal(observed.nativeTurns[0].registrations.length, 1)
  assert.equal(observed.nativeTurns[0].registrations[0].outcome.registration.state, 'PROVED')
  assert(observed.closures.every((entry) => entry.receipt?.state !== 'ACCEPTED'))
  if (observed.nativeState === 'UNKNOWN') assert.equal(observed.activityEvidence, null)
  else if (observed.activityEvidence) assert.equal(observed.activityEvidence.nativeResult, 'failed')
  assert.equal(observed.activitySnapshot, null)
  await page.reload()
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
  const list = await page.evaluate(() => window.desktopApp.conversations.refreshConversationList())
  const row = list.conversations.find((entry) => entry.id === observed.nativeThreadId)
  assert(row)
  await page
    .locator('[data-slot="codex-sidebar"]')
    .getByRole('button', { name: row.title || 'New Chat', exact: false })
    .first()
    .click()
  const notice = page.locator('[data-slot="workbench-execution-recovery"]')
  await expect(notice).toContainText('上游是否停止及最终费用尚未确认')
  await notice.getByRole('button', { name: '核对原状态', exact: true }).click()
  assert.deepEqual(sends((await fixture.observe()).stats), sends(observed.stats))
  const originalStatus = await fixture.observe()
  const automaticallyRequestedCleanup = originalStatus.credentialCleanups.length > 0
  if (!automaticallyRequestedCleanup)
    await notice.getByRole('button', { name: '停止后续请求', exact: true }).click()
  await expect
    .poll(async () => (await fixture.observe()).credentialCleanups[0]?.receipt?.state, {
      timeout: 30_000
    })
    .toBe('ACCEPTED')
  const stopped = await fixture.observe()
  if (!automaticallyRequestedCleanup) assert(stopped.chatStop)
  assert.equal(stopped.credentialCleanups.length, 1)
  assert.equal(stopped.nativeState, observed.nativeState)
  assert.deepEqual(sends(stopped.stats), sends(observed.stats))
  report.checks.push({
    actualLocalSupplierHttp401: true,
    actualV2MainProofAndAdmission: true,
    originalNativeTurnState: observed.nativeState,
    originalStatusReadBeforeExplicitStop: true,
    originalCredentialCleanupAccepted: true,
    automaticallyRequestedCleanup,
    explicitStopRequested: !automaticallyRequestedCleanup,
    noAcceptedClosureOrFakeCompletion: true,
    noReplacementOrResend: true,
    reloadCreatedNoModelEffects: true
  })
}

/** External logout commits in Java/PG/Redis before Main learns it through the normal auth API. */
export async function verifyWorkbenchServerLogout({ page, fixture, report }) {
  await page
    .locator('.aui-composer-input [contenteditable="true"]')
    .fill('Original active V2 request before external server logout')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await expect
    .poll(async () => (await fixture.observe()).stats.upstreamCalls, { timeout: 60_000 })
    .toBe(1)
  const original = await fixture.observe()
  assert.equal(original.nativeState, 'ACTIVE')
  assert.equal(original.nativeTurns[0].registrations.length, 1)
  try {
    await fixture.serverLogout()
    const result = await page.evaluate(() => window.desktopApp.enterprise.getState())
    assert.equal(result.state.status, 'signed-out')
    await expect
      .poll(
        () =>
          original.nativePids.some((pid) => {
            try {
              process.kill(pid, 0)
              return true
            } catch (error) {
              if (error.code === 'ESRCH') return false
              throw error
            }
          }),
        { timeout: 15_000 }
      )
      .toBe(false)
  } finally {
    fixture.releaseFirstResponse()
  }
  await page.reload()
  await expect(page.getByLabel('账号', { exact: true })).toBeVisible()
  const after = await fixture.observe()
  assert.deepEqual(sends(after.stats), sends(original.stats))
  assert.equal(after.serverTaskId, original.serverTaskId)
  assert.equal(after.nativeThreadId, original.nativeThreadId)
  assert.equal(after.closures.length, 0)
  assert.notEqual(after.nativeState, 'COMPLETED')
  assert.deepEqual(after.nativeTurns[0].intent, original.nativeTurns[0].intent)
  report.checks.push({
    actualServerPgAndRedisLogout: true,
    explicitFrameworkTokenIssuanceFixture: true,
    mainAuthRefreshWithdrewLocalAuthority: true,
    originalNativeProcessesExited: true,
    sameOriginalTaskThreadAndTurnIntent: true,
    noNewTaskTurnKeyProofOrSupplierRequest: true,
    noSuccessfulClosureAfterLogout: true
  })
}

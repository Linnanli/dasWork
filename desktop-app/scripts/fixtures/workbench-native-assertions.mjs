import assert from 'node:assert/strict'
import { expect } from '@playwright/test'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Assertions shared by disposable production-workbench verifiers. */
export const executionEffects = (stats) =>
  Object.fromEntries(
    Object.entries(stats).filter(([key]) => key !== 'nativeModelDiscoveryRequests')
  )
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if (error.code === 'ESRCH') return false
    throw error
  }
}

/** Completed history only; active-run crash recovery and server-side logout require separate evidence. */
export async function verifyWorkbenchColdRestart({
  application,
  page,
  fixture,
  readOwners,
  relaunch,
  report
}) {
  await expect
    .poll(async () => (await fixture.observe()).closures.at(-1)?.receipt?.state, {
      timeout: 20_000
    })
    .toBe('ACCEPTED')
  const original = await fixture.observe()
  assert.equal(original.nativeState, 'COMPLETED')
  const frozenIntents = async () =>
    (await readOwners()).map((owner) => ({
      task: owner.clientTaskId,
      turns: owner.nativeTurns?.map((turn) => turn.intent)
    }))
  const originalIntents = await frozenIntents()
  const originalMainPid = application.process().pid
  const originalNativePids = [...original.nativePids]
  const read = (currentPage) =>
    currentPage.evaluate(async (threadId) => {
      const list = await window.desktopApp.conversations.refreshConversationList()
      const history = await window.desktopApp.conversations.openConversation({
        conversationId: threadId
      })
      return {
        ownedListContainsOriginal: list.conversations.some((entry) => entry.id === threadId),
        conversationId: history.conversationId,
        threadId: history.threadId,
        messages: history.messages
      }
    }, original.nativeThreadId)
  const baseline = await read(page)
  assert.equal(baseline.ownedListContainsOriginal, true)
  assert.equal(baseline.threadId, original.nativeThreadId)
  assert(baseline.messages.some((message) => message.role === 'assistant'))
  const mutations = (stats) =>
    Object.fromEntries(
      Object.entries(stats).filter(
        ([key]) =>
          (key.endsWith('Posts') &&
            !['registrationPosts', 'registrationChallengePosts'].includes(key)) ||
          key === 'upstreamCalls'
      )
    )
  const before = mutations((await fixture.observe()).stats)
  await application.close()
  await expect.poll(() => originalNativePids.some(alive), { timeout: 15_000 }).toBe(false)
  await expect.poll(() => alive(originalMainPid), { timeout: 15_000 }).toBe(false)
  // The callback immediately transfers cleanup ownership to the new application.
  const restarted = await relaunch()
  assert.notEqual(restarted.application.process().pid, originalMainPid)
  await expect(restarted.page.getByRole('button', { name: '账户', exact: true })).toBeVisible({
    timeout: 30_000
  })
  await expect(restarted.page.locator('[data-slot="codex-sidebar"]')).toBeVisible()
  assert.deepEqual(await read(restarted.page), baseline)
  await restarted.page.reload()
  await expect(restarted.page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
  assert.deepEqual(await read(restarted.page), baseline)
  const after = await fixture.observe()
  assert.equal(after.ownerCount, original.ownerCount)
  assert.equal(after.serverTaskId, original.serverTaskId)
  assert.equal(after.nativeThreadId, original.nativeThreadId)
  assert.equal(after.nativeState, 'COMPLETED')
  assert.deepEqual(await frozenIntents(), originalIntents)
  assert.equal(after.stats.registrationPosts, original.stats.registrationPosts + 1)
  if (Object.hasOwn(original.stats, 'registrationChallengePosts'))
    assert.equal(
      after.stats.registrationChallengePosts,
      original.stats.registrationChallengePosts + 1
    )
  assert.deepEqual(mutations(after.stats), before)
  report.checks.push({
    completeElectronMainRestart: true,
    sameUserDataDirectory: true,
    originalMainAndNativeProcessesExited: true,
    originalTaskThreadAndIntentsPreserved: true,
    canonicalHistoryIdenticalAfterRestartAndReload: true,
    newMainRegisteredOnce: true,
    javaRegistrationChallengeChecked: Object.hasOwn(original.stats, 'registrationChallengePosts'),
    noNewExecutionOrModelEffects: true,
    scope: 'COMPLETED_HISTORY_ONLY'
  })
}

export async function verifyWorkbenchTerminal({ fixture, page, report, scenario, javaControl }) {
  const read = () => fixture.observe(),
    deadlineCase = scenario.startsWith('deadline-'),
    authenticationFailure = scenario === 'authentication-failure'
  await expect
    .poll(async () => (await read()).nativeState, { timeout: 60_000 })
    .toMatch(/^(COMPLETED|FAILED|INTERRUPTED|UNKNOWN)$/)
  const terminal = (await read()).nativeState
  if (['COMPLETED', 'FAILED', 'INTERRUPTED'].includes(terminal))
    await expect
      .poll(
        async () => {
          const current = await read()
          return authenticationFailure
            ? current.lifecycles.length === 2 &&
                current.lifecycles.every((entry) =>
                  javaControl
                    ? ['ACCEPTED', 'REJECTED'].includes(entry.receipt?.state)
                    : entry.receipt?.state === 'ACCEPTED'
                ) &&
                current.credentialCleanups[0]?.receipt?.state === 'ACCEPTED'
            : current.lifecycles[0]?.receipt?.state === 'ACCEPTED'
        },
        { timeout: 15_000 }
      )
      .toBe(true)
  const success = ['success', 'lost-confirm-ack'].includes(scenario)
  if (success)
    await expect
      .poll(async () => (await read()).closures[0]?.receipt?.state, { timeout: 15_000 })
      .toBe(javaControl ? 'REJECTED' : 'ACCEPTED')
  const state = await read()
  assert.deepEqual(state.failures, [])
  assert.equal(state.ownerCount, 1)
  assert.equal(state.stats.registrationPosts, 1)
  assert.equal(state.stats.taskPosts, 1)
  assert.equal(state.stats.preparationPosts, 1)
  assert.equal(state.stats.issuePosts, 1)
  assert.equal(state.stats.claimPosts, 1)
  assert.equal(state.executionNativeProcessCount, 1)
  assert.equal(state.stats.nativePosts, scenario === 'deadline-before-http' ? 0 : 1)
  assert.equal(state.journalContainsKey, false)
  assert.equal(state.runtimeQualified, false)
  if (['COMPLETED', 'FAILED', 'INTERRUPTED'].includes(terminal)) {
    assert.equal(state.stats.lifecyclePosts, authenticationFailure ? 2 : 1)
    assert(state.stats.lifecycleGets > state.stats.lifecyclePendingGets)
    assert.equal(state.lifecycles.length, authenticationFailure ? 2 : 1)
    for (const entry of state.lifecycles) {
      assert.equal(entry.intent.nativeTurnId, state.nativeTurnId)
      assert.equal(entry.intent.nativeResult, entry.intent.action === 'STOP' ? null : terminal)
      assert.equal(
        entry.receipt.nativeResultSource,
        entry.intent.action === 'STOP' ? null : 'MAIN_REPORT'
      )
      assert.equal(entry.receipt.taskClosureState, 'UNCONFIRMED')
      assert.equal(entry.receipt.upstreamStopState, 'UNKNOWN')
      assert.equal(entry.receipt.costSettlementState, 'UNKNOWN')
      if (entry.receipt.state === 'REJECTED')
        assert.equal(entry.receipt.errorCode, 'LIFECYCLE_ALREADY_RECORDED')
    }
    assert(state.lifecycles.some((entry) => entry.receipt.state === 'ACCEPTED'))
    if (authenticationFailure) {
      assert.equal(terminal, 'FAILED')
      assert.deepEqual(state.lifecycles.map((entry) => entry.intent.action).sort(), [
        'NATIVE_TERMINAL',
        'STOP'
      ])
      assert.equal(
        state.chatStop.cleanupOperationId,
        state.credentialCleanups[0].intent.operationId
      )
      assert.equal(state.credentialCleanups.length, 1)
      assert.equal(state.credentialCleanups[0].receipt.credential.state, 'REVOKED')
      assert.equal(state.credentialCleanups[0].receipt.credential.cleanupState, 'PENDING')
      assert.equal(state.cleanupProjection, 'LOCAL_FIXTURE_ONLY')
      assert.equal(state.stats.cleanupPosts, 1)
      assert(state.stats.cleanupGets > state.stats.cleanupPendingGets)
      assert.equal(state.activityEvidence, null)
      assert.equal(state.activitySnapshot, null)
    }
  } else {
    assert.equal(state.stats.lifecyclePosts, 0)
    assert.deepEqual(state.lifecycles, [])
  }
  if (success) {
    assert.equal(terminal, 'COMPLETED')
    assert.equal(state.stats.closurePosts, 1)
    assert(state.stats.closureGets > state.stats.closurePendingGets)
    assert.equal(
      state.closures[0].intent.activityEvidence.profile,
      'MAIN_NATIVE_EXECUTION_TERMINAL_V3'
    )
    assert.equal(state.activitySnapshot, null)
    assert.deepEqual(state.closures[0].intent.activityEvidence, state.activityEvidence)
    assert.equal(state.stats.confirmationPosts, 1)
    assert.equal(state.stats.upstreamCalls, 1)
    assert.equal(state.closures[0].receipt.costSettlementState, 'UNKNOWN')
    if (javaControl) {
      assert.equal(state.closures[0].receipt.errorCode, 'CLOSURE_SOURCE_UNAVAILABLE')
      assert.equal(state.closures[0].receipt.closedAt, null)
    }
    await expect(page.getByText('真实原生联调回复', { exact: true }).first()).toBeVisible()
  } else {
    assert.notEqual(terminal, 'COMPLETED')
    assert.deepEqual(state.closures, [])
    assert.equal(state.stats.closurePosts, 0)
    assert.equal(state.stats.confirmationPosts, 0)
    assert.equal(state.stats.upstreamCalls, 0)
  }
  if (deadlineCase) {
    assert(javaControl, 'DEADLINE_REQUIRES_ORIGINAL_JAVA_CLOCK')
    assert.equal(terminal, 'UNKNOWN')
    const source = state.deadlineObservation.original,
      expires = Date.parse(state.turnExpiresAt)
    assert.equal(source.profile, 'DESKTOP_TASK_EXECUTION_DEADLINE_V1')
    assert.equal(source.taskId, state.serverTaskId)
    assert(expires <= Date.parse(source.expiresAt), 'MAIN_EXTENDED_ORIGINAL_PG_CLOCK')
    assert(Date.now() >= expires)
    assert.equal(state.executionNativePids.length, 1)
    await expect.poll(() => state.executionNativePids.some(alive), { timeout: 4000 }).toBe(false)
    await expect.poll(async () => (await read()).gatewayOpenConnections, { timeout: 4000 }).toBe(0)
    assert(state.deadlineObservation.gatewayConnectedAt)
    assert(state.deadlineObservation.gatewayClosedAt)
    if (scenario === 'deadline-pending-hold') {
      assert(state.deadlineObservation.pendingHoldEnteredAt)
      assert(state.deadlineObservation.pendingHoldClosedAt)
      assert.equal(state.holdState, 'HELD')
    } else assert.equal(state.holdState, null)
    state.deadlineStopEvidence = {
      beforeFixtureShutdown: true,
      executionNativeProcessesStopped: true,
      originalTaskDeadline: source.expiresAt,
      originalTurnDeadline: state.turnExpiresAt
    }
  }
  await page.reload()
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
  await page.waitForTimeout(500)
  const recovered = await read()
  assert.deepEqual(
    executionEffects(recovered.stats),
    executionEffects(state.stats),
    'WORKBENCH_RELOAD_REPEATED_NATIVE_OR_SIGNED_OPERATION'
  )
  report.scenarios = [state]
  report.checks.push({
    scenario,
    completeProductionWorkbench: true,
    originalReceiptGetOnly: true,
    reloadCreatedNoModelEffects: true,
    deadlineStoppedBeforeFixtureCleanup: deadlineCase
  })
  return state
}

export async function verifyWorkbenchJavaRefusal({ fixture, page, report }) {
  const read = () => fixture.observe()
  await expect
    .poll(async () => (await read()).issueReceipt?.credential?.state, { timeout: 90_000 })
    .toBe('ISSUE_UNKNOWN')
  const before = await read()
  assert.equal(before.ownerCount, 1)
  assert.equal(before.preparation.state, 'PREPARED')
  assert.equal(before.proof.runtimeQualified, false)
  assert.deepEqual(before.nativeTurns, [])
  assert.equal(before.stats.issuePosts, 1)
  assert.equal(before.stats.claimPosts, 0)
  await page.getByRole('button', { name: '停止生成', exact: true }).click()
  await expect.poll(async () => Boolean((await read()).chatStop), { timeout: 15_000 }).toBe(true)
  fixture.releaseIssue()
  await expect
    .poll(async () => (await read()).credentials[0]?.receipt?.credential?.state, {
      timeout: 20_000
    })
    .toBe('ISSUE_UNKNOWN')
  const refused = await read()
  await expect
    .poll(async () => (await read()).lifecycles[0]?.receipt?.state, { timeout: 25_000 })
    .toBe('ACCEPTED')
  await expect
    .poll(async () => (await read()).credentialCleanups[0]?.receipt?.state, { timeout: 25_000 })
    .toBe('ACCEPTED')
  const stopped = await read(),
    lifecycle = stopped.lifecycles[0]
  assert.deepEqual(stopped.failures, [])
  assert.equal(lifecycle.intent.action, 'STOP')
  assert.equal(lifecycle.intent.taskId, before.serverTaskId)
  assert.equal(lifecycle.intent.nativeThreadId, before.nativeThreadId)
  assert.equal(lifecycle.intent.nativeTurnId, null)
  assert.equal(lifecycle.receipt.taskClosureState, 'UNCONFIRMED')
  assert.equal(lifecycle.receipt.upstreamStopState, 'UNKNOWN')
  assert.equal(stopped.credentialCleanups[0].receipt.credential.state, 'REVOKED')
  assert.equal(stopped.credentialCleanups[0].receipt.credential.cleanupState, 'PENDING')
  assert.deepEqual(stopped.nativeTurns, [])
  await page.reload()
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
  await page.waitForTimeout(500)
  const recovered = await read()
  for (const field of [
    'serverTaskId',
    'nativeThreadId',
    'preparation',
    'credentials',
    'lifecycles',
    'credentialCleanups',
    'nativeTurns',
    'chatStop'
  ])
    assert.deepEqual(
      recovered[field],
      stopped[field],
      'WORKBENCH_REFUSAL_RELOAD_CHANGED_ORIGINAL_' + field
    )
  assert.equal(recovered.stats.issuePosts, 1)
  assert.equal(recovered.stats.claimPosts, 0)
  report.scenarios = [refused, stopped]
  report.checks.push({
    completeProductionWorkbench: true,
    actualJavaKeyRefusal: true,
    visibleWorkbenchStopSignedOriginalGeneration: true,
    committedLifecycleAckRecoveredByOriginalGet: true,
    noClaimOrInference: true,
    reloadCreatedNoModelEffects: true
  })
  return stopped
}

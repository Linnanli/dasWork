import assert from 'node:assert/strict'
import { expect } from '@playwright/test'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Isolated full-workbench concurrency verification. */
/** Both original UI conversations must reach the supplier before either response is released. */
export async function verifyWorkbenchConcurrent({ page, fixture, readOwners, report }) {
  const composer = page.locator('.aui-composer-input [contenteditable="true"]')
  await composer.fill('Concurrent owned task one')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await expect
    .poll(async () => (await fixture.observe()).stats.upstreamCalls, { timeout: 30_000 })
    .toBe(1)
  const first = (await readOwners())[0]
  await page.getByRole('button', { name: '新对话', exact: true }).click()
  await expect(composer).toBeEditable()
  await page.locator('[data-slot="model-selector-trigger"]').click()
  await page.locator('[data-slot="model-selector-item"]').first().click()
  await composer.fill('Concurrent owned task two')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  let concurrent
  try {
    await expect
      .poll(async () => (await fixture.observe()).stats.upstreamCalls, { timeout: 30_000 })
      .toBe(2)
    concurrent = await readOwners()
    assert.equal(concurrent.length, 2)
    assert(
      concurrent.every(
        (owner) => owner.nativeTurns.length === 1 && owner.nativeTurns[0].state === 'ACTIVE'
      )
    )
    assert(concurrent.every((owner) => (owner.generationClosures ?? []).length === 0))
    for (const field of ['clientTaskId', 'nativeThreadId'])
      assert.equal(new Set(concurrent.map((owner) => owner[field])).size, 2, field)
    assert.equal(new Set(concurrent.map((owner) => owner.receipt.taskId)).size, 2)
    const launches = (await fixture.observe()).nativeLaunches
    const liveProcesses = new Set()
    for (const owner of concurrent) {
      const suffix = `/native-creations/${owner.bootstrap.intent.creationOperationId}/codex`
      const matching = launches.filter((entry) => entry.codexHome.endsWith(suffix))
      assert.equal(matching.length, 1, 'One native process for each original private layout')
      process.kill(matching[0].pid, 0)
      liveProcesses.add(matching[0].pid)
    }
    assert.equal(liveProcesses.size, 2)
  } finally {
    fixture.releaseFirstResponse()
  }
  await expect
    .poll(
      async () => {
        const owners = await readOwners()
        return (
          owners.length === 2 &&
          owners.every(
            (owner) =>
              owner.nativeTurns[0].state === 'COMPLETED' &&
              owner.generationClosures?.[0]?.receipt?.state === 'ACCEPTED'
          )
        )
      },
      { timeout: 60_000 }
    )
    .toBe(true)
  const owners = await readOwners()
  const observed = await fixture.observe()
  assert.deepEqual(observed.failures, [])
  for (const key of [
    'taskPosts',
    'preparationPosts',
    'issuePosts',
    'claimPosts',
    'proofPosts',
    'upstreamCalls'
  ])
    assert.equal(observed.stats[key], 2, key)
  assert(
    !observed.controlHttpObservations.some((entry) => entry.path.includes('/native-request-holds'))
  )
  const fingerprints = new Set()
  for (const owner of owners) {
    const turn = owner.nativeTurns[0]
    assert.equal(turn.confirmations.length, 0)
    assert.equal(turn.registrations.length, 1)
    const proof = turn.registrations[0]
    assert.equal(proof.original.owner.taskId, owner.receipt.taskId)
    assert.equal(proof.original.owner.nativeThreadId, owner.nativeThreadId)
    assert.equal(proof.original.nativeTurnId, turn.nativeTurnId)
    assert.equal(proof.outcome.registration.state, 'PROVED')
    assert.equal(proof.outcome.registration.confirmationHash, proof.confirmationHash)
    fingerprints.add(proof.original.owner.nativeKeyFingerprint)
  }
  assert.equal(fingerprints.size, 2)
  const list = await page.evaluate(() => window.desktopApp.conversations.refreshConversationList())
  const row = list.conversations.find((entry) => entry.id === first.nativeThreadId)
  assert(row)
  await page
    .locator('[data-slot="codex-sidebar"]')
    .getByRole('button', { name: row.title, exact: false })
    .first()
    .click()
  await expect(page.getByText('Concurrent owned task one', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('fixture-answer-round-1', { exact: true }).first()).toBeVisible()
  report.completedTurns = 2
  report.scenarios = [observed]
  report.checks.push({
    originalUiCreatedTwoOverlappingTasks: true,
    twoActiveSupplierRequestsBeforeRelease: true,
    distinctTaskThreadCredentialAndNativeProcesses: true,
    eachRequestBoundToOriginalOwner: true,
    bothGenerationsClosed: true,
    independentV2Proofs: 2,
    supplierCalls: 2,
    noLegacyHold: true
  })
}

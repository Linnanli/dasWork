import assert from 'node:assert/strict'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- JavaScript probe. */
/** Run against the isolated two-home fixture created by the sidebar-actions case. */
export async function verifySidebarSearch({ tasks, workbenchHistory, report, threadId, query }) {
  const effects = [report.nativeTurnStarts, report.fixtureModelRequests]
  const before = report.observedNativeMethods.length
  const started = performance.now()
  const history = workbenchHistory(tasks)
  const { matches, failedCount } = await history.searchConversations(query)
  const requests = report.observedNativeMethods.slice(before).filter((m) => m === 'thread/search')
  report.sidebarSearch = {
    durationMs: Math.round(performance.now() - started),
    requests: requests.length,
    matches: matches.length,
    failedCount
  }
  // Inspect title and preview only after measuring the first cold search.
  const thread = await history.readThread(threadId, { includeTurns: false })
  assert.ok(query && !thread.name?.includes(query) && !thread.preview?.includes(query))
  assert.deepEqual([report.nativeTurnStarts, report.fixtureModelRequests], effects)
  assert.ok(requests.length >= 2)
  assert.equal(failedCount, 0)
  assert.deepEqual(
    matches.map((match) => match.conversationId),
    [threadId]
  )
  assert.ok(matches[0].snippet?.includes(query))

  const archived = async (value) =>
    (await history.listAllThreads({ archived: value, modelProviders: [] })).some(
      (entry) => entry.id === threadId
    )
  await history.archiveThread(threadId)
  try {
    assert.equal(await archived(true), true)
    assert.equal(await archived(false), false)
    assert.deepEqual(await history.searchConversations(query), { matches: [], failedCount: 0 })
    assert.equal((await history.readThread(threadId)).id, threadId)
    const page = await history.listTurns(threadId, { limit: 10, itemsView: 'full' })
    assert.ok(page.data.some((turn) => JSON.stringify(turn.items).includes(query)))
    assert.equal(await archived(true), true)
  } finally {
    await history.unarchiveThread(threadId)
  }
  assert.equal(await archived(true), false)
  assert.equal(await archived(false), true)
  assert.deepEqual([report.nativeTurnStarts, report.fixtureModelRequests], effects)
  report.checks.push('archive_excludes_search_read_preserves_archive_unarchive_restores')
}

import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { nativeTextActivitySnapshotSchema } from './NativeActivity'

// Old signed records remain readable; the retired full-history runtime has no execution path.
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- Infer mutable malformed-record fixtures.
function legacySnapshot() {
  const fields = {
    profile: 'MAIN_NATIVE_TEXT_ACTIVITY_V1',
    nativeThreadId: 'thread',
    nativeTurnId: 'turn',
    nativeResult: 'COMPLETED'
  }
  const items = [
    { id: 'input', type: 'userMessage' },
    { id: 'output', type: 'agentMessage' }
  ]
  const observedItems = [['output', 'agentMessage']]
  const digest = createHash('sha256')
    .update(JSON.stringify({ ...fields, items, observedItems }), 'utf8')
    .digest('hex')
  return {
    schemaVersion: 1,
    profile: 'MAIN_NATIVE_TEXT_SNAPSHOT_V1',
    activity: { schemaVersion: 1, ...fields, itemCount: 2, observedItemCount: 1, digest },
    items,
    observedItems
  }
}
describe('original V1 journal decoding', () => {
  it('preserves the original signed digest and metadata without runtime historical reads', () => {
    const value = legacySnapshot()
    expect(nativeTextActivitySnapshotSchema.parse(value)).toEqual(value)
    expect(JSON.stringify(value)).not.toMatch(/content|signature|apiKey/)
  })
  it.each(['missing-item', 'changed-id', 'changed-kind', 'changed-result', 'digest'])(
    'rejects a mutated original %s record',
    (change) => {
      const value = legacySnapshot()
      if (change === 'missing-item') value.items.pop()
      if (change === 'changed-id') value.items[0].id = 'other'
      if (change === 'changed-kind') value.items[1].type = 'plan'
      if (change === 'changed-result') value.activity.nativeResult = 'FAILED'
      if (change === 'digest') value.activity.digest = 'a'.repeat(64)
      expect(nativeTextActivitySnapshotSchema.safeParse(value).success).toBe(false)
    }
  )
})

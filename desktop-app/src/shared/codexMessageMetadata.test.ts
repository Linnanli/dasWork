import { describe, expect, it } from 'vitest'
import { codexMessageProviderMetadata, readCodexMessageMetadata } from './codexMessageMetadata'

describe('message metadata after the DasWork rename', () => {
  it('keeps stored tool and turn details readable under the old key', () => {
    const metadata = { threadId: 'thread-1', turnId: 'turn-1', tool: 'read_thread_terminal' }
    expect(readCodexMessageMetadata({ 'dascowork.codex': metadata })).toEqual(metadata)
    const migrated = codexMessageProviderMetadata(metadata)
    expect(Object.keys(migrated)).toEqual(['daswork.codex'])
    expect(readCodexMessageMetadata(migrated)).toEqual(metadata)
  })
})

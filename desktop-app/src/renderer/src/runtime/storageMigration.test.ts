import { describe, expect, it } from 'vitest'
import { readMigratedStorageValue } from './storageMigration'

describe('DasWork browser state migration', () => {
  it('copies an existing draft and preserves the old value for recovery', () => {
    const values = new Map([['das-cowork.conversation-drafts.v4', '{"draft":"saved draft"}']])
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value)
      }
    }
    expect(readMigratedStorageValue(storage, 'daswork.conversation-drafts.v4')).toBe(
      '{"draft":"saved draft"}'
    )
    expect(values.get('daswork.conversation-drafts.v4')).toBe(
      values.get('das-cowork.conversation-drafts.v4')
    )
    storage.setItem('daswork.conversation-drafts.v4', 'new draft')
    expect(readMigratedStorageValue(storage, 'daswork.conversation-drafts.v4')).toBe('new draft')
  })

  it('keeps old state readable if writing the new key fails', () => {
    const storage = {
      getItem: (key: string) => (key.startsWith('das-cowork.') ? 'saved-thread' : null),
      setItem: () => {
        throw new Error('Storage full')
      }
    }
    expect(readMigratedStorageValue(storage, 'daswork.active-conversation.v1')).toBe('saved-thread')
  })
})

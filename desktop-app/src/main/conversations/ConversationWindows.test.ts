import { describe, expect, it, vi } from 'vitest'
import { ConversationLinks, PendingConversationLinks, launchLink } from './ConversationWindows'

describe('account-scoped local conversation links', () => {
  it('retains a cold start through login, wakes only the chosen window and consumes once', async () => {
    const pending = new PendingConversationLinks()
    const read = vi.fn(async (id: string) => ({ id }))
    const links = new ConversationLinks('/private/accounts/scope-a', read)
    const url = await links.forTarget({ conversationId: 'thread-a' })
    expect(url).toMatch(/^daswork:\/\/conversation\/thread-a\/[a-f0-9]{64}$/)
    const argv = ['DasWork', '--option', 'daswork:old', url]
    pending.queue(launchLink(argv)!)
    expect(launchLink(['DasWork', '--target=' + url])).toBeUndefined()
    pending.register(4)
    pending.register(7)
    expect(pending.take(7)).toBeUndefined()
    expect(await links.resolve(pending.take(4)!)).toEqual({
      kind: 'open',
      conversationId: 'thread-a'
    })
    expect(pending.take(4)).toBeUndefined()
    pending.queue(url, 7)
    expect(pending.take(4)).toBeUndefined()
    expect(pending.take(7)).toBe(url)
    pending.queue(url, 4)
    pending.queue(url)
    pending.clear()
    pending.register(9)
    expect(pending.take(9)).toBeUndefined()
    expect(pending.take(4)).toBeUndefined()
  })

  it('rejects another account and malformed links without reading any thread', async () => {
    const read = vi.fn(async (id: string) => ({ id }))
    const links = new ConversationLinks('scope-a', read)
    const url = await links.forTarget({ conversationId: 'thread-a' })
    read.mockClear()
    const other = new ConversationLinks('scope-b', read)
    await expect(other.resolve(url)).resolves.toEqual({ kind: 'unavailable' })
    for (const invalid of [
      url + '?send=message',
      url + '#extra',
      url + '/',
      url + '\n',
      url.replace('thread-a', 'thread-b'),
      url.replace('thread-a', '../a'),
      url.replace('thread-a', '%74hread-a'),
      url.replace('conversation', 'user@conversation'),
      url.replace('daswork:', 'file:'),
      'daswork://conversation/',
      'daswork:' + 'x'.repeat(2048)
    ])
      await expect(links.resolve(invalid)).resolves.toEqual({ kind: 'unavailable' })
    await expect(links.forTarget({ conversationId: '..' })).rejects.toThrow()
    await expect(
      links.forTarget({ conversationId: 'thread-a', message: 'submit' })
    ).rejects.toThrow()
    expect(read).not.toHaveBeenCalled()
  })

  it('rechecks a deleted thread and rejects a mismatched native identity', async () => {
    const read = vi.fn(async (id: string) => ({ id }))
    const links = new ConversationLinks('scope-a', read)
    const url = await links.forTarget({ conversationId: 'thread-a' })
    read.mockRejectedValueOnce(new Error('private history path'))
    await expect(links.resolve(url)).resolves.toEqual({ kind: 'unavailable' })
    read.mockResolvedValue({ id: 'thread-b' })
    await expect(links.resolve(url)).resolves.toEqual({ kind: 'unavailable' })
    await expect(links.forTarget({ conversationId: 'thread-a' })).rejects.toThrow('会话已失效')
  })
})

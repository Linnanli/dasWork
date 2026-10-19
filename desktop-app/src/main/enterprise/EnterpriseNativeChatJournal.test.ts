import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type {
  EnterpriseChatSubscriber,
  EnterpriseChatPortMessage
} from '../../shared/enterpriseChatApi'
import { EnterpriseNativeChatJournal } from './EnterpriseNativeChatJournal'
const event = {
  type: 'chunk' as const,
  chunk: { type: 'text-delta' as const, id: 'answer', delta: 'original body' }
}
function receiver(): EnterpriseChatSubscriber & {
  messages: EnterpriseChatPortMessage[]
  close: ReturnType<typeof vi.fn<() => void>>
} {
  const messages: EnterpriseChatPortMessage[] = []
  return { messages, send: (message) => messages.push(message), close: vi.fn<() => void>() }
}
describe('original process-local enterprise message journal', () => {
  it('replays missing original sequence before subsequent live events, and detaches without stopping the original', () => {
    const journal = new EnterpriseNativeChatJournal(randomUUID()),
      a = receiver(),
      b = receiver()
    journal.append(event)
    journal.append(event)
    const detach = journal.attach(1, a)
    expect(a.messages[0]).toMatchObject({ type: 'ready', lastSequence: 2, terminal: false })
    expect(a.messages[1]).toMatchObject({ type: 'event', envelope: { sequence: 2 } })
    journal.attach(0, b)
    journal.append(event)
    detach()
    journal.append(event)
    expect(a.messages.filter((m) => m.type === 'event').map((m) => m.envelope.sequence)).toEqual([
      2, 3
    ])
    expect(b.messages.filter((m) => m.type === 'event').map((m) => m.envelope.sequence)).toEqual([
      1, 2, 3, 4
    ])
    expect(a.close).toHaveBeenCalledTimes(1)
  })
  it('isolates mutation and a failed subscriber from original replay and other subscribers', () => {
    const journal = new EnterpriseNativeChatJournal(randomUUID()),
      bad = receiver(),
      good = receiver()
    journal.attach(0, bad)
    journal.attach(0, good)
    bad.send = (message) => {
      if (message.type === 'event') throw new Error('Window gone')
    }
    journal.append(event)
    expect(bad.close).toHaveBeenCalledOnce()
    const received = good.messages[1]
    if (received.type !== 'event' || received.envelope.event.type !== 'chunk')
      throw new Error('Expected chunk')
    Object.assign(received.envelope.event.chunk, { delta: 'modified' })
    const later = receiver()
    journal.attach(0, later)
    expect(JSON.stringify(later.messages)).toContain('original body')
    expect(JSON.stringify(later.messages)).not.toContain('modified')
  })
  it.each([-1, 1, NaN, Infinity, 1.5])(
    'refuses an invalid or future replay cursor %s',
    (cursor) => {
      expect(() =>
        new EnterpriseNativeChatJournal(randomUUID()).attach(cursor, receiver())
      ).toThrow('STREAM_UNAVAILABLE')
    }
  )
  it('bounds active subscribers and releases the slot on detach', () => {
    const journal = new EnterpriseNativeChatJournal(randomUUID()),
      detach = journal.attach(0, receiver())
    for (let i = 0; i < 3; i++) journal.attach(0, receiver())
    expect(() => journal.attach(0, receiver())).toThrow('STREAM_UNAVAILABLE')
    detach()
    expect(() => journal.attach(0, receiver())).not.toThrow()
  })
  it.each(['COMPLETED', 'INTERRUPTED', 'UNKNOWN', 'STOP_REQUESTED', 'FAILED'] as const)(
    'preserves the distinction between actual terminal results and %s',
    (phase) => {
      const journal = new EnterpriseNativeChatJournal(randomUUID()),
        r = receiver()
      journal.append(event)
      journal.complete(phase)
      journal.complete(phase)
      expect(journal.settled).toBe(true)
      journal.attach(0, r)
      const terminal = r.messages.at(-1)
      expect(terminal).toMatchObject({
        type: 'event',
        envelope: {
          sequence: 2,
          event: {
            type: phase === 'COMPLETED' ? 'finish' : phase === 'INTERRUPTED' ? 'aborted' : 'error'
          }
        }
      })
      expect(() => journal.append(event)).toThrow('closed')
    }
  )
  it('purges bodies and closes every subscriber when business ownership changes', () => {
    const journal = new EnterpriseNativeChatJournal(randomUUID()),
      r = receiver()
    journal.attach(0, r)
    journal.append(event)
    journal.invalidate()
    expect(journal.bytes).toBe(0)
    expect(r.messages.at(-1)).toEqual({ type: 'unavailable', code: 'AUTH_CHANGED' })
    expect(r.close).toHaveBeenCalledOnce()
    expect(() => journal.attach(0, receiver())).toThrow('STREAM_UNAVAILABLE')
  })
  it('fails closed if the shared Main memory budget refuses a new event', () => {
    let room = true
    const journal = new EnterpriseNativeChatJournal(randomUUID(), () => room),
      r = receiver()
    journal.attach(0, r)
    journal.append(event)
    room = false
    expect(() => journal.append(event)).toThrow('capacity')
    expect(journal.bytes).toBe(0)
    expect(journal.settled).toBe(true)
    expect(r.messages.at(-1)).toEqual({ type: 'unavailable', code: 'STREAM_UNAVAILABLE' })
    expect(() => journal.attach(0, receiver())).toThrow()
  })
  it('does not keep or continue after a chunk exceeds the 16 MiB replay cap', () => {
    const journal = new EnterpriseNativeChatJournal(randomUUID())
    expect(() =>
      journal.append({
        type: 'chunk',
        chunk: { ...event.chunk, delta: 'x'.repeat(16 * 1024 * 1024) }
      })
    ).toThrow('capacity')
    expect(journal.bytes).toBe(0)
    expect(journal.settled).toBe(true)
  })
  it('bounds the number of retained events even when each body is small', () => {
    const journal = new EnterpriseNativeChatJournal(randomUUID())
    for (let i = 0; i < 65_536; i++) journal.append({ type: 'chunk', chunk: { type: 'start' } })
    expect(() => journal.append(event)).toThrow('capacity')
    expect(journal.bytes).toBe(0)
  })
  it('counts the original prompt against the same byte budget and keeps it after normal completion', () => {
    const originalText = '原提问 with "quotes"',
      budget = vi.fn(() => true)
    const journal = new EnterpriseNativeChatJournal(randomUUID(), budget, originalText)
    expect(journal.bytes).toBe(Buffer.byteLength(JSON.stringify(originalText), 'utf8'))
    expect(budget).toHaveBeenCalledWith(journal.bytes)
    expect(journal.readOriginalText()).toBe(originalText)
    journal.complete('COMPLETED')
    expect(journal.readOriginalText()).toBe(originalText)
  })
  it('refuses a prompt when the global budget is exhausted before retaining it', () => {
    expect(
      () => new EnterpriseNativeChatJournal(randomUUID(), () => false, 'private prompt')
    ).toThrow('capacity')
  })
  it.each(['invalidation', 'overflow'])(
    'purges the original prompt on %s along with reply bodies',
    (cause) => {
      let room = true
      const journal = new EnterpriseNativeChatJournal(randomUUID(), () => room, 'private prompt')
      journal.append(event)
      if (cause === 'invalidation') journal.invalidate()
      else {
        room = false
        expect(() => journal.append(event)).toThrow('capacity')
      }
      expect(journal.readOriginalText()).toBeNull()
      expect(journal.bytes).toBe(0)
    }
  )
  it('distinguishes a known refusal from an unconfirmed execution in terminal display', () => {
    const journal = new EnterpriseNativeChatJournal(randomUUID()),
      r = receiver()
    journal.complete('REJECTED')
    journal.attach(0, r)
    expect(JSON.stringify(r.messages)).toContain('未获准')
    expect(JSON.stringify(r.messages)).not.toContain('unknown-recovery')
  })
})

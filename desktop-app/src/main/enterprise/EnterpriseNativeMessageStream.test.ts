import { expect, it, vi } from 'vitest'
import type { UIMessageChunk } from 'ai'
import { EnterpriseNativeMessageStream } from './EnterpriseNativeMessageStream'

const finish = {
  type: 'finish' as const,
  finishReason: { unified: 'stop' as const },
  usage: { inputTokens: {}, outputTokens: {} }
}

it('uses the existing chat format for text, reasoning and actual provider tools', () => {
  const chunks: UIMessageChunk[] = [],
    stream = new EnterpriseNativeMessageStream((chunk) => chunks.push(chunk))
  stream.write({ type: 'stream-start', warnings: [] })
  stream.write({ type: 'text-start', id: 'text' })
  stream.write({ type: 'text-delta', id: 'text', delta: '回答' })
  stream.write({ type: 'text-end', id: 'text' })
  stream.write({ type: 'reasoning-start', id: 'reasoning' })
  stream.write({ type: 'reasoning-delta', id: 'reasoning', delta: '分析' })
  stream.write({ type: 'reasoning-end', id: 'reasoning' })
  stream.write({ type: 'tool-call', toolCallId: 'tool', toolName: 'read', input: '{"a":1}' })
  stream.write({ type: 'tool-result', toolCallId: 'tool', toolName: 'read', result: 'actual' })
  stream.write(finish)
  expect(chunks).toContainEqual(expect.objectContaining({ type: 'text-delta', delta: '回答' }))
  expect(chunks).toContainEqual(expect.objectContaining({ type: 'reasoning-delta', delta: '分析' }))
  expect(chunks).toContainEqual(
    expect.objectContaining({ type: 'tool-input-available', input: { a: 1 }, toolCallId: 'tool' })
  )
  expect(chunks).toContainEqual(
    expect.objectContaining({ type: 'tool-output-available', output: 'actual' })
  )
  expect(chunks.at(-1)).toMatchObject({ type: 'finish', finishReason: 'stop' })
})

it('keeps only display metadata and never forwards raw provider errors or configuration', () => {
  const publish = vi.fn(),
    stream = new EnterpriseNativeMessageStream(publish)
  stream.write({
    type: 'text-delta',
    id: 'text',
    delta: 'answer',
    metadata: {
      threadId: 'thread',
      turnId: 'turn',
      messagePhase: 'final',
      threadPath: '/private/thread',
      headers: { Authorization: 'private-key' },
      providerConfig: { baseUrl: 'https://private.invalid' }
    }
  })
  stream.write({ type: 'error', error: new Error('private-key https://private.invalid') })
  const serialized = JSON.stringify(publish.mock.calls)
  for (const secret of ['private-key', 'private.invalid', '/private/thread', 'providerConfig'])
    expect(serialized).not.toContain(secret)
  expect(publish.mock.calls[0][0].providerMetadata['daswork.codex']).toEqual({
    threadId: 'thread',
    turnId: 'turn',
    messagePhase: 'final'
  })
  expect(publish.mock.calls.at(-1)![0]).toEqual({
    type: 'error',
    errorText: '企业模型调用未完成，请核对本次调用状态。'
  })
  expect(publish.mock.calls.some(([chunk]) => chunk.type === 'finish')).toBe(false)
})

it('closes after a receiver failure instead of silently dropping later messages', () => {
  const publish = vi.fn(() => {
    throw new Error('Receiver unavailable')
  })
  const stream = new EnterpriseNativeMessageStream(publish)
  expect(() => stream.write({ type: 'text-start', id: 'text' })).toThrow('Receiver unavailable')
  expect(() => stream.write(finish)).toThrow('closed')
  expect(publish).toHaveBeenCalledTimes(1)
})

it('refuses UTF-8 byte overflow before forwarding the overflowing chunk', () => {
  const publish = vi.fn(),
    stream = new EnterpriseNativeMessageStream(publish)
  expect(() =>
    stream.write({ type: 'text-delta', id: 'text', delta: '字'.repeat(6_000_000) })
  ).toThrow('capacity exceeded')
  expect(publish).not.toHaveBeenCalled()
  expect(() => stream.write(finish)).toThrow('closed')
})

it('refuses unbounded small chunks and never reopens a completed stream', () => {
  const publish = vi.fn(),
    stream = new EnterpriseNativeMessageStream(publish)
  for (let i = 0; i < 65_536; i++) stream.write({ type: 'text-delta', id: 'text', delta: '' })
  expect(() => stream.write(finish)).toThrow('capacity exceeded')
  expect(publish).toHaveBeenCalledTimes(65_536)
  const terminal = new EnterpriseNativeMessageStream(publish)
  terminal.write(finish)
  expect(() => terminal.write({ type: 'text-delta', id: 'text', delta: 'late' })).toThrow('closed')
})

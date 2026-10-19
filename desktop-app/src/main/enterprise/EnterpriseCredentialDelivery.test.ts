import { createHash, randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { consumeEnterpriseCredentialDelivery } from './EnterpriseCredentialDelivery'

// Synthetic material exercises the byte contract; it is not qualification or native adoption evidence.
const now = Date.parse('2026-10-14T01:00:00Z')
const material = 'sk-abcdefghijklmnopqrstuv0123456789'
const headers = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
  'X-Content-Type-Options': 'nosniff'
}
type DeliveryFixture = {
  operationId: string
  metadata: Record<string, unknown>
  wire: Buffer
  chunks: Buffer[]
  controller: AbortController
  context: {
    operationId: string
    signal: AbortSignal
    now: () => number
    authorityExpiresAt: number
    requireCurrent: () => void
  }
  response: Response
}
function fixture(
  options: {
    metadata?: Record<string, unknown>
    raw?: string
    split?: number
    headers?: HeadersInit
    status?: number
  } = {}
): DeliveryFixture {
  const operationId = randomUUID(),
    controller = new AbortController()
  const metadata = {
    schemaVersion: 1,
    operationId,
    fingerprint: createHash('sha256').update(material).digest('hex'),
    expiresAt: new Date(now + 120_000).toISOString(),
    executionAuthorized: false,
    ...options.metadata
  }
  const prefix = JSON.stringify({ code: 200, msg: 'OK', data: metadata }).slice(0, -2)
  const wire = Buffer.from(options.raw ?? `${prefix},"key":"${material}"}}`)
  const chunks =
    options.split === undefined
      ? [wire]
      : [wire.subarray(0, options.split), wire.subarray(options.split)]
  const stream = new ReadableStream<Uint8Array>({
    start(output) {
      for (const chunk of chunks) output.enqueue(chunk)
      output.close()
    }
  })
  return {
    operationId,
    metadata,
    wire,
    chunks,
    controller,
    context: {
      operationId,
      signal: controller.signal,
      now: () => now,
      authorityExpiresAt: now + 120_000,
      requireCurrent: () => undefined
    },
    response: new Response(stream, {
      headers: options.headers ?? headers,
      status: options.status ?? 200
    })
  }
}

describe('Main one-use credential delivery bytes', () => {
  it('accepts the Java envelope at every chunk boundary and wipes stream and callback buffers', async () => {
    const size = fixture().wire.length
    for (let split = 0; split <= size; split++) {
      const f = fixture({ split })
      let retained: Uint8Array | undefined
      const received = await consumeEnterpriseCredentialDelivery(
        f.response,
        f.context,
        async (metadata, bytes) => {
          expect(metadata).toEqual(f.metadata)
          expect(Object.isFrozen(metadata)).toBe(true)
          expect(Buffer.from(bytes).equals(Buffer.from(material))).toBe(true)
          retained = bytes
        }
      )
      expect(received).toEqual(f.metadata)
      expect(retained?.every((byte) => byte === 0)).toBe(true)
      expect(f.wire.every((byte) => byte === 0)).toBe(true)
      expect(JSON.stringify(received)).not.toContain(material)
    }
  })

  it('accepts metadata field order from the Java Map writer', async () => {
    const f = fixture()
    const reversed = Object.fromEntries(Object.entries(f.metadata).reverse())
    const raw = `${JSON.stringify({ code: 200, msg: 'OK', data: reversed }).slice(0, -2)},"key":"${material}"}}`
    const response = new Response(raw, { headers })
    await expect(
      consumeEnterpriseCredentialDelivery(response, f.context, async () => undefined)
    ).resolves.toEqual(f.metadata)
  })

  it.each([
    ['wrong operation', { operationId: randomUUID() }],
    ['wrong fingerprint', { fingerprint: '0'.repeat(64) }],
    ['expired', { expiresAt: new Date(now).toISOString() }],
    ['native expiry extended', { expiresAt: new Date(now + 300_001).toISOString() }],
    ['malformed deadline', { expiresAt: 'sk-sensitive-must-not-enter-json' }],
    ['runtime permission', { executionAuthorized: true }],
    ['extra material', { anotherKey: material }],
    ['wrong schema', { schemaVersion: 2 }]
  ])('rejects %s before invoking the recipient and wipes material', async (_name, metadata) => {
    const f = fixture({ metadata }),
      consume = vi.fn()
    await expect(
      consumeEnterpriseCredentialDelivery(f.response, f.context, consume)
    ).rejects.toThrow('One-use credential delivery unavailable')
    expect(consume).not.toHaveBeenCalled()
    expect(f.wire.every((byte) => byte === 0)).toBe(true)
  })

  it.each(['Cache-Control', 'Pragma', 'X-Content-Type-Options', 'Content-Type'])(
    'refuses a missing %s header without reading material',
    async (field) => {
      const selected = new Headers(headers)
      selected.delete(field)
      const f = fixture({ headers: selected }),
        consume = vi.fn()
      await expect(
        consumeEnterpriseCredentialDelivery(f.response, f.context, consume)
      ).rejects.toThrow('One-use credential delivery unavailable')
      expect(consume).not.toHaveBeenCalled()
    }
  )

  it.each([
    'duplicate',
    'escaped',
    'bad alphabet',
    'short key',
    'long key',
    'trailing data',
    'oversized',
    'duplicate key'
  ])('rejects %s input without parsing the secret or invoking the recipient', async (kind) => {
    const f = fixture()
    let raw = f.wire.toString('ascii')
    if (kind === 'duplicate')
      raw = raw.replace('"schemaVersion":1', '"schemaVersion":1,"schemaVersion":1')
    if (kind === 'escaped') raw = raw.replace('"schemaVersion"', '"schema\\u0056ersion"')
    if (kind === 'bad alphabet') raw = raw.replace(material, 'sk-abcdefghijklmn\\u0022secret')
    if (kind === 'short key') raw = raw.replace(material, 'sk-too-short')
    if (kind === 'long key') raw = raw.replace(material, `sk-${'a'.repeat(257)}`)
    if (kind === 'trailing data') raw += '\n'
    if (kind === 'oversized') raw = 'x'.repeat(4097)
    if (kind === 'duplicate key') raw = raw.replace('"key":', `"key":"${material}","key":`)
    const wire = Buffer.from(raw),
      consume = vi.fn()
    const response = new Response(
      new ReadableStream({
        start(output) {
          output.enqueue(wire)
          output.close()
        }
      }),
      { headers }
    )
    await expect(consumeEnterpriseCredentialDelivery(response, f.context, consume)).rejects.toThrow(
      'One-use credential delivery unavailable'
    )
    expect(consume).not.toHaveBeenCalled()
    expect(wire.every((byte) => byte === 0)).toBe(true)
  })

  it('does not reveal callback errors and wipes retained bytes on failure', async () => {
    const f = fixture()
    let retained: Uint8Array | undefined
    await expect(
      consumeEnterpriseCredentialDelivery(f.response, f.context, async (_metadata, bytes) => {
        retained = bytes
        throw new Error(material)
      })
    ).rejects.toThrow('One-use credential delivery unavailable')
    expect(retained?.every((byte) => byte === 0)).toBe(true)
    expect(f.wire.every((byte) => byte === 0)).toBe(true)
  })

  it('cancels a blocked stream on logout and never invokes a recipient', async () => {
    const f = fixture(),
      cancelled = vi.fn(),
      consume = vi.fn()
    const response = new Response(new ReadableStream({ cancel: cancelled }), { headers })
    const result = consumeEnterpriseCredentialDelivery(response, f.context, consume)
    f.controller.abort()
    await expect(result).rejects.toThrow('One-use credential delivery unavailable')
    expect(cancelled).toHaveBeenCalledOnce()
    expect(consume).not.toHaveBeenCalled()
  })

  it('requires current ownership before material reaches a recipient', async () => {
    const f = fixture(),
      consume = vi.fn()
    let checks = 0
    const context = {
      ...f.context,
      requireCurrent: () => {
        if (++checks >= 3) throw new Error('Owner changed')
      }
    }
    await expect(consumeEnterpriseCredentialDelivery(f.response, context, consume)).rejects.toThrow(
      'One-use credential delivery unavailable'
    )
    expect(consume).not.toHaveBeenCalled()
    expect(f.wire.every((byte) => byte === 0)).toBe(true)
  })

  it('marks an expired or interrupted callback unsuccessful and wipes its bytes', async () => {
    const f = fixture()
    let current = now,
      retained: Uint8Array | undefined
    await expect(
      consumeEnterpriseCredentialDelivery(
        f.response,
        { ...f.context, now: () => current },
        async (_metadata, bytes) => {
          retained = bytes
          current = now + 120_000
        }
      )
    ).rejects.toThrow('One-use credential delivery unavailable')
    expect(retained?.every((byte) => byte === 0)).toBe(true)
  })

  it('keeps the original authority deadline when the fixed native Key expires later', async () => {
    const f = fixture({ metadata: { expiresAt: new Date(now + 300_000).toISOString() } })
    await expect(
      consumeEnterpriseCredentialDelivery(f.response, f.context, async () => undefined)
    ).resolves.toEqual(f.metadata)
    const expired = fixture()
    await expect(
      consumeEnterpriseCredentialDelivery(
        expired.response,
        { ...expired.context, authorityExpiresAt: now },
        async () => undefined
      )
    ).rejects.toThrow('One-use credential delivery unavailable')
  })
})

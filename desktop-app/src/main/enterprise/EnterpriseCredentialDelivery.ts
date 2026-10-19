import { createHash } from 'node:crypto'
import { z } from 'zod'

export const enterpriseCredentialDeliveryMetadataSchema = z
  .object({
    schemaVersion: z.literal(1),
    operationId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
    expiresAt: z.string().datetime({ offset: true }),
    executionAuthorized: z.literal(false)
  })
  .strict()
const envelopeSchema = z
  .object({
    code: z.literal(200),
    msg: z.literal('OK'),
    data: enterpriseCredentialDeliveryMetadataSchema
  })
  .strict()
const separator = Buffer.from(',"key":"', 'ascii')
const suffix = Buffer.from('"}}', 'ascii')
export type EnterpriseCredentialDeliveryMetadata = z.infer<
  typeof enterpriseCredentialDeliveryMetadataSchema
>

function safePrefix(bytes: Buffer): boolean {
  let offset = 0
  const literal = (value: string): boolean => {
    const expected = Buffer.from(value, 'ascii')
    if (!bytes.subarray(offset, offset + expected.length).equals(expected)) return false
    offset += expected.length
    return true
  }
  const hex = (value: number): boolean =>
    (value >= 48 && value <= 57) || (value >= 97 && value <= 102)
  if (!literal('{"code":200,"msg":"OK","data":{')) return false
  const remaining = new Set([
    'schemaVersion',
    'operationId',
    'fingerprint',
    'expiresAt',
    'executionAuthorized'
  ])
  while (remaining.size) {
    const field = [...remaining].find((name) =>
      bytes.subarray(offset, offset + name.length + 3).equals(Buffer.from(`"${name}":`, 'ascii'))
    )
    if (!field || !literal(`"${field}":`)) return false
    remaining.delete(field)
    if (field === 'schemaVersion' || field === 'executionAuthorized') {
      if (!literal(field === 'schemaVersion' ? '1' : 'false')) return false
    } else {
      if (!literal('"')) return false
      const start = offset
      while (offset < bytes.length && bytes[offset] !== 34) offset++
      const value = bytes.subarray(start, offset)
      if (field === 'operationId') {
        if (
          value.length !== 36 ||
          !value.every((byte, index) => ([8, 13, 18, 23].includes(index) ? byte === 45 : hex(byte)))
        )
          return false
      } else if (field === 'fingerprint') {
        if (value.length !== 64 || !value.every(hex)) return false
      } else if (
        value.length < 20 ||
        value.length > 35 ||
        !value.every(
          (byte) => (byte >= 48 && byte <= 57) || [84, 90, 43, 45, 46, 58].includes(byte)
        )
      )
        return false
      if (!literal('"')) return false
    }
    if (remaining.size && !literal(',')) return false
  }
  return offset === bytes.length
}

/** One-use Main input only. This callback does not prove native adoption or authorize a turn. */
export async function consumeEnterpriseCredentialDelivery(
  response: Response,
  context: {
    operationId: string
    authorityExpiresAt: number
    signal: AbortSignal
    now: () => number
    requireCurrent: () => void
  },
  consume: (
    metadata: Readonly<EnterpriseCredentialDeliveryMetadata>,
    material: Uint8Array,
    signal: AbortSignal
  ) => Promise<void>
): Promise<Readonly<EnterpriseCredentialDeliveryMetadata>> {
  const unavailable = (): Error => new Error('One-use credential delivery unavailable')
  const remaining = context.authorityExpiresAt - context.now()
  if (!Number.isFinite(remaining) || remaining <= 0) {
    await response.body?.cancel().catch(() => undefined)
    throw unavailable()
  }
  const signal = AbortSignal.any([
    context.signal,
    AbortSignal.timeout(Math.min(20_000, Math.ceil(remaining)))
  ])
  const requireCurrent = (): void => {
    if (signal.aborted || context.now() >= context.authorityExpiresAt) throw unavailable()
    context.requireCurrent()
  }
  // Reject material-bearing responses before reading unless they carry the fixed no-cache contract.
  if (
    response.status !== 200 ||
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
      response.headers.get('content-type') ?? ''
    ) ||
    response.headers.get('cache-control') !== 'no-store' ||
    response.headers.get('pragma') !== 'no-cache' ||
    response.headers.get('x-content-type-options') !== 'nosniff'
  ) {
    await response.body?.cancel().catch(() => undefined)
    throw unavailable()
  }
  const reader = response.body?.getReader()
  if (!reader) throw unavailable()
  const bytes = Buffer.alloc(4096)
  let size = 0
  const cancel = (): void => {
    void reader.cancel().catch(() => undefined)
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    requireCurrent()
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      try {
        requireCurrent()
        if (size + part.value.length > bytes.length) throw unavailable()
        bytes.set(part.value, size)
        size += part.value.length
      } finally {
        part.value.fill(0)
      }
    }
    requireCurrent()
    const body = bytes.subarray(0, size),
      position = body.indexOf(separator)
    if (
      position < 0 ||
      body.indexOf(separator, position + 1) !== -1 ||
      !body.subarray(size - suffix.length).equals(suffix)
    )
      throw unavailable()
    const material = body.subarray(position + separator.length, size - suffix.length)
    if (
      material.length < 19 ||
      material.length > 259 ||
      !material.subarray(0, 3).equals(Buffer.from('sk-'))
    )
      throw unavailable()
    for (const value of material) {
      if (
        !(
          (value >= 65 && value <= 90) ||
          (value >= 97 && value <= 122) ||
          (value >= 48 && value <= 57) ||
          value === 45 ||
          value === 95
        )
      )
        throw unavailable()
    }
    // Only the non-secret prefix becomes a string. The material never passes through JSON.parse.
    const prefixBytes = body.subarray(0, position)
    if (!safePrefix(prefixBytes)) throw unavailable()
    const prefix = new TextDecoder('utf-8', { fatal: true }).decode(prefixBytes),
      raw: unknown = JSON.parse(`${prefix}}}`),
      envelope = envelopeSchema.parse(raw)
    // The Java writer emits compact JSON. This also rejects duplicate keys and escaped aliases.
    if (JSON.stringify(raw).slice(0, -2) !== prefix) throw unavailable()
    const metadata = envelope.data,
      expires = Date.parse(metadata.expiresAt),
      now = context.now()
    if (
      metadata.operationId !== context.operationId ||
      expires <= now ||
      expires - now > 300_000 ||
      createHash('sha256').update(material).digest('hex') !== metadata.fingerprint
    )
      throw unavailable()
    requireCurrent()
    await consume(Object.freeze(metadata), material, signal)
    requireCurrent()
    if (Date.parse(metadata.expiresAt) <= context.now()) throw unavailable()
    return Object.freeze(metadata)
  } catch {
    // Never forward parser errors, byte content, callback errors or arbitrary server responses.
    throw unavailable()
  } finally {
    bytes.fill(0)
    signal.removeEventListener('abort', cancel)
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

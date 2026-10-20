import { createHash } from 'node:crypto'
import { z } from 'zod'

const uuid = z
  .string()
  .uuid()
  .refine((value) => value === value.toLowerCase())
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const version = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => BigInt(value) <= 9223372036854775807n)
const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
const instant = z.string().datetime()
// Declaration order is the V1 Java Owner record's canonical JSON order. Never sort or normalize its original values.
export const nativeRequestHoldOwnerSchema = z
  .object({
    enterpriseId: uuid,
    credentialId: uuid,
    logicalRequestId: uuid,
    taskId: uuid,
    generation: version,
    taskVersion: version,
    authVersion: version,
    policyEpoch: version,
    bindingId: uuid,
    leaseId: uuid,
    leaseSequence: version,
    sessionRef: uuid,
    executionInstanceId: uuid,
    // First-phase business admission has no independent process-generation source.
    processGeneration: version.nullable(),
    nativeThreadId: nativeId,
    nativeKeyFingerprint: hash,
    proofKeyFingerprint: hash,
    publicKey: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/),
    expiresAt: instant
  })
  .strict()
export const nativeRequestHoldProfile = 'NATIVE_REQUEST_HOLD_STORE_V1'
export const nativeRequestHoldSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal(nativeRequestHoldProfile),
    id: uuid,
    serviceId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
    gatewayId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
    owner: nativeRequestHoldOwnerSchema,
    nativeTurnId: nativeId,
    requestDigest: hash,
    ownerHash: hash,
    nonce: hash,
    issuedAt: instant,
    expiresAt: instant,
    state: z.enum([
      'HELD',
      'CONFIRMED',
      'SEND_CLAIMED',
      'CANCELLED',
      'EXPIRED',
      'UNKNOWN',
      'UPSTREAM_FINISHED',
      'REJECTED'
    ]),
    version,
    confirmationHash: hash.nullable(),
    sendClaimedAt: instant.nullable()
  })
  .strict()
  .superRefine((value, ctx) => {
    const duration = Date.parse(value.expiresAt) - Date.parse(value.issuedAt)
    const sent = ['SEND_CLAIMED', 'UNKNOWN', 'UPSTREAM_FINISHED'].includes(value.state)
    if (
      value.ownerHash !== nativeRequestHoldOwnerHash(value.owner) ||
      duration <= 0 ||
      duration > 10_000 ||
      Date.parse(value.expiresAt) > Date.parse(value.owner.expiresAt) ||
      (['CONFIRMED', 'SEND_CLAIMED', 'UNKNOWN', 'UPSTREAM_FINISHED'].includes(value.state) &&
        value.confirmationHash === null) ||
      sent !== (value.sendClaimedAt !== null)
    )
      ctx.addIssue({ code: 'custom', message: 'Invalid original request hold' })
  })
/** Main caller must supply its retained, independently checked execution/turn context; GET values are never that authority. */
export const nativeRequestHoldConfirmationInputSchema = z
  .object({
    holdId: uuid,
    owner: nativeRequestHoldOwnerSchema,
    nativeTurnId: nativeId,
    requestDigest: hash
  })
  .strict()
/** Main-only discovery input, derived from retained task/credential ownership and an actual native turn. */
export const nativeRequestHoldDiscoveryInputSchema = nativeRequestHoldOwnerSchema
  .pick({
    taskId: true,
    generation: true,
    credentialId: true,
    bindingId: true,
    leaseId: true,
    executionInstanceId: true,
    nativeThreadId: true
  })
  .extend({ nativeTurnId: nativeId })
  .strict()
export const nativeRequestHoldDiscoverySchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal('NATIVE_REQUEST_HOLD_DISCOVERY_V1'),
    holds: z.array(nativeRequestHoldSchema).max(1)
  })
  .strict()
export type NativeRequestHoldDiscoveryInput = z.infer<typeof nativeRequestHoldDiscoveryInputSchema>
export function nativeRequestHoldDiscoveryPath(raw: NativeRequestHoldDiscoveryInput): string {
  const input = nativeRequestHoldDiscoveryInputSchema.parse(raw)
  return `/desktop/ai/native-request-holds?${new URLSearchParams(input).toString()}`
}
export type NativeRequestHoldOwner = z.infer<typeof nativeRequestHoldOwnerSchema>
export type NativeRequestHold = z.infer<typeof nativeRequestHoldSchema>
export type NativeRequestHoldConfirmationInput = z.infer<
  typeof nativeRequestHoldConfirmationInputSchema
>
export function nativeRequestHoldPath(id: string): string {
  return `/desktop/ai/native-request-holds/${uuid.parse(id)}`
}
export function nativeRequestHoldOwnerHash(owner: NativeRequestHoldOwner): string {
  return createHash('sha256')
    .update(JSON.stringify(nativeRequestHoldOwnerSchema.parse(owner)), 'utf8')
    .digest('hex')
}
export function nativeRequestHoldConfirmationPayload(hold: NativeRequestHold): Buffer {
  const original = nativeRequestHoldSchema.parse(hold)
  return Buffer.from(
    [
      nativeRequestHoldProfile,
      'POST',
      `${nativeRequestHoldPath(original.id)}:confirm`,
      original.id,
      original.serviceId,
      original.gatewayId,
      original.ownerHash,
      original.nativeTurnId,
      original.requestDigest,
      original.nonce,
      original.issuedAt,
      original.expiresAt,
      ''
    ].join('\n'),
    'utf8'
  )
}

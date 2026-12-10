import { z } from 'zod'
import {
  nativeRequestHoldOwnerSchema,
  nativeRequestHoldOwnerHash,
  nativeRequestHoldDiscoveryInputSchema
} from './NativeRequestHoldProof'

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
export const nativeRequestRegistrationProfile = 'NATIVE_REQUEST_REGISTRATION_V2'
export const nativeRequestRegistrationSchema = z
  .object({
    schemaVersion: z.literal(2),
    profile: z.literal(nativeRequestRegistrationProfile),
    id: uuid,
    serviceId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
    gatewayId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
    owner: nativeRequestHoldOwnerSchema,
    nativeTurnId: nativeId,
    route: z.string().regex(/^[A-Za-z0-9._:/-]{1,256}$/),
    requestDigest: hash,
    ownerHash: hash,
    nonce: hash,
    issuedAt: instant,
    expiresAt: instant,
    state: z.enum(['REGISTERED', 'PROVED', 'CANCELLED', 'EXPIRED']),
    version,
    confirmationHash: hash.nullable()
  })
  .strict()
  .superRefine((value, ctx) => {
    const duration = Date.parse(value.expiresAt) - Date.parse(value.issuedAt)
    if (
      value.ownerHash !== nativeRequestHoldOwnerHash(value.owner) ||
      duration <= 0 ||
      duration > 10_000 ||
      Date.parse(value.expiresAt) > Date.parse(value.owner.expiresAt) ||
      (value.state === 'REGISTERED' && value.confirmationHash !== null) ||
      (value.state === 'PROVED' && value.confirmationHash === null)
    )
      ctx.addIssue({ code: 'custom', message: 'Invalid original V2 registration' })
  })
export const nativeRequestExecutionSchema = z
  .object({
    schemaVersion: z.literal(2),
    profile: z.literal('NATIVE_REQUEST_EXECUTION_V2'),
    registrationId: uuid,
    serviceId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
    gatewayId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
    ownerHash: hash,
    nativeTurnId: nativeId,
    requestDigest: hash,
    confirmationHash: hash,
    state: z.enum(['SEND_CLAIMED', 'UNKNOWN', 'UPSTREAM_FINISHED']),
    version,
    sendClaimedAt: instant
  })
  .strict()
export const nativeRequestSnapshotSchema = z
  .object({
    schemaVersion: z.literal(2),
    profile: z.literal('NATIVE_REQUEST_SNAPSHOT_V2'),
    registration: nativeRequestRegistrationSchema,
    execution: nativeRequestExecutionSchema.nullable()
  })
  .strict()
  .superRefine(({ registration: r, execution: e }, ctx) => {
    if (
      e &&
      (r.state !== 'PROVED' ||
        e.registrationId !== r.id ||
        e.serviceId !== r.serviceId ||
        e.gatewayId !== r.gatewayId ||
        e.ownerHash !== r.ownerHash ||
        e.nativeTurnId !== r.nativeTurnId ||
        e.requestDigest !== r.requestDigest ||
        e.confirmationHash !== r.confirmationHash ||
        Date.parse(e.sendClaimedAt) < Date.parse(r.issuedAt) ||
        Date.parse(e.sendClaimedAt) >= Date.parse(r.expiresAt))
    )
      ctx.addIssue({ code: 'custom', message: 'V2 execution differs from original registration' })
  })
/** One bounded read for the current credential and consumed, unadopted candidates. */
export const nativeRequestRegistrationDiscoveryInputSchema = nativeRequestHoldDiscoveryInputSchema
  .extend({ additionalCredentialIds: z.array(uuid).min(1).max(15).optional() })
  .strict()
  .superRefine((input, ctx) => {
    const ids = [input.credentialId, ...(input.additionalCredentialIds ?? [])]
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: 'custom', message: 'Duplicate discovery credential' })
  })
export type NativeRequestRegistrationDiscoveryInput = z.infer<
  typeof nativeRequestRegistrationDiscoveryInputSchema
>
export const nativeRequestRegistrationDiscoverySchema = z
  .object({
    schemaVersion: z.literal(2),
    profile: z.literal('NATIVE_REQUEST_REGISTRATION_DISCOVERY_V2'),
    registrations: z.array(nativeRequestRegistrationSchema).max(1)
  })
  .strict()
export const nativeRequestRegistrationProofInputSchema = z
  .object({
    registrationId: uuid,
    owner: nativeRequestHoldOwnerSchema,
    nativeTurnId: nativeId,
    route: z.string().regex(/^[A-Za-z0-9._:/-]{1,256}$/),
    requestDigest: hash
  })
  .strict()
export type NativeRequestRegistration = z.infer<typeof nativeRequestRegistrationSchema>
export type NativeRequestSnapshot = z.infer<typeof nativeRequestSnapshotSchema>
export type NativeRequestRegistrationProofInput = z.infer<
  typeof nativeRequestRegistrationProofInputSchema
>
export function nativeRequestRegistrationPath(id: string): string {
  return `/desktop/ai/native-request-registrations/${uuid.parse(id)}`
}
export function nativeRequestRegistrationDiscoveryPath(
  raw: NativeRequestRegistrationDiscoveryInput
): string {
  const { additionalCredentialIds, ...scope } =
    nativeRequestRegistrationDiscoveryInputSchema.parse(raw)
  const parameters = new URLSearchParams(scope)
  if (additionalCredentialIds)
    parameters.set('additionalCredentialIds', additionalCredentialIds.join(','))
  return `/desktop/ai/native-request-registrations?${parameters.toString()}`
}
/** Exact Java V2 signing bytes, including route and final LF. Never use the V1 transcript. */
export function nativeRequestRegistrationProofPayload(raw: NativeRequestRegistration): Buffer {
  const r = nativeRequestRegistrationSchema.parse(raw)
  return Buffer.from(
    [
      nativeRequestRegistrationProfile,
      'POST',
      `${nativeRequestRegistrationPath(r.id)}:prove`,
      r.id,
      r.serviceId,
      r.gatewayId,
      r.ownerHash,
      r.nativeTurnId,
      r.route,
      r.requestDigest,
      r.nonce,
      r.issuedAt,
      r.expiresAt,
      ''
    ].join('\n'),
    'utf8'
  )
}
export function requireNativeRequestSnapshotTransition(
  previous: NativeRequestSnapshot,
  next: NativeRequestSnapshot
): void {
  previous = nativeRequestSnapshotSchema.parse(previous)
  next = nativeRequestSnapshotSchema.parse(next)
  const a = previous.registration,
    b = next.registration
  const states = {
    REGISTERED: ['REGISTERED', 'PROVED', 'CANCELLED', 'EXPIRED'],
    PROVED: ['PROVED', 'CANCELLED', 'EXPIRED'],
    CANCELLED: ['CANCELLED'],
    EXPIRED: ['EXPIRED']
  }
  const executionStates = {
    SEND_CLAIMED: ['SEND_CLAIMED', 'UNKNOWN', 'UPSTREAM_FINISHED'],
    UNKNOWN: ['UNKNOWN', 'UPSTREAM_FINISHED'],
    UPSTREAM_FINISHED: ['UPSTREAM_FINISHED']
  }
  const x = previous.execution,
    y = next.execution
  if (
    !nativeRequestRegistrationProofPayload(a).equals(nativeRequestRegistrationProofPayload(b)) ||
    !states[a.state].includes(b.state) ||
    BigInt(b.version) < BigInt(a.version) ||
    (a.version === b.version && JSON.stringify(a) !== JSON.stringify(b)) ||
    (a.confirmationHash !== null && a.confirmationHash !== b.confirmationHash) ||
    (x &&
      (!y ||
        !executionStates[x.state].includes(y.state) ||
        BigInt(y.version) < BigInt(x.version) ||
        x.sendClaimedAt !== y.sendClaimedAt ||
        (x.version === y.version && JSON.stringify(x) !== JSON.stringify(y))))
  )
    throw new Error('Original V2 request observation cannot be changed or reset')
}

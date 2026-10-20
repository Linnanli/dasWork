import { z } from 'zod'

const uuid = z
  .string()
  .uuid()
  .refine((value) => value === value.toLowerCase())
const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const instant = z.string().datetime()

/** Original gateway metadata; reading it never confirms a case or permits an upstream send. */
export const nativeDiagnosticHoldSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal('NATIVE_DIAGNOSTIC_REQUEST_OBSERVATION_V1'),
    id: uuid,
    operationId: uuid,
    serviceId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
    gatewayId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
    logicalRequestId: uuid,
    authenticatedKeyFingerprint: hash,
    nativeThreadId: nativeId,
    nativeTurnId: nativeId,
    requestDigest: hash,
    observedAt: instant,
    expiresAt: instant
  })
  .strict()
  .superRefine((value, context) => {
    const duration = Date.parse(value.expiresAt) - Date.parse(value.observedAt)
    if (duration <= 0 || duration > 10_000)
      context.addIssue({ code: 'custom', message: 'Invalid diagnostic observation window' })
  })

export const nativeDiagnosticHoldDiscoveryInputSchema = z
  .object({ operationId: uuid, nativeThreadId: nativeId, nativeTurnId: nativeId })
  .strict()

export const nativeDiagnosticHoldDiscoverySchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal('NATIVE_DIAGNOSTIC_HOLD_DISCOVERY_V1'),
    holds: z.array(nativeDiagnosticHoldSchema).max(1)
  })
  .strict()

export type NativeDiagnosticHold = z.infer<typeof nativeDiagnosticHoldSchema>
export type NativeDiagnosticHoldDiscoveryInput = z.infer<
  typeof nativeDiagnosticHoldDiscoveryInputSchema
>

export function nativeDiagnosticHoldDiscoveryPath(raw: NativeDiagnosticHoldDiscoveryInput): string {
  const input = nativeDiagnosticHoldDiscoveryInputSchema.parse(raw)
  return `/desktop/ai/native-diagnostic-holds?${new URLSearchParams(input).toString()}`
}

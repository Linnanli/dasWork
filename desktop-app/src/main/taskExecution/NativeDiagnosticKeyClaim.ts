import { z } from 'zod'

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
export const nativeDiagnosticKeyDeliverySchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal('NATIVE_DIAGNOSTIC_KEY_DELIVERY_V1'),
    operationId: uuid,
    checkId: uuid,
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
    expiresAt: z.string().datetime(),
    nativeExpiresAt: z.string().datetime(),
    state: z.enum(['AVAILABLE', 'CLAIMING', 'CLAIMED'])
  })
  .strict()
  .refine((value) => Date.parse(value.expiresAt) < Date.parse(value.nativeExpiresAt))
export type NativeDiagnosticKeyDelivery = z.infer<typeof nativeDiagnosticKeyDeliverySchema>
export const nativeDiagnosticKeyClaimIntentSchema = z
  .object({
    delivery: nativeDiagnosticKeyDeliverySchema.refine((value) => value.state === 'AVAILABLE'),
    executionInstanceId: uuid,
    sessionRef: uuid,
    claimNonce: uuid
  })
  .strict()
export type NativeDiagnosticKeyClaimIntent = Readonly<
  z.infer<typeof nativeDiagnosticKeyClaimIntentSchema>
>
export type NativeDiagnosticKeyClaimPersistence = {
  signal?: AbortSignal
  requireCurrent(): void
  /** Commit the one-attempt marker before POST. Recovery may read metadata, never repeat this claim. */
  beforePost(intent: NativeDiagnosticKeyClaimIntent): Promise<void>
}

export function nativeDiagnosticKeyReadPath(
  operationId: string,
  executionInstanceId: string
): string {
  return `/desktop/ai/native-diagnostic-keys/${uuid.parse(operationId)}?${new URLSearchParams({
    executionInstanceId: uuid.parse(executionInstanceId)
  }).toString()}`
}

export function nativeDiagnosticKeyClaimPath(operationId: string): string {
  return `/desktop/ai/native-diagnostic-keys/${uuid.parse(operationId)}:claim`
}

export function nativeDiagnosticKeyClaimPayload(intent: NativeDiagnosticKeyClaimIntent): Buffer {
  const delivery = nativeDiagnosticKeyDeliverySchema.parse(intent.delivery)
  return Buffer.from(
    [
      'NATIVE_DIAGNOSTIC_KEY_CLAIM_V1',
      'POST',
      nativeDiagnosticKeyClaimPath(delivery.operationId),
      delivery.operationId,
      delivery.checkId,
      delivery.fingerprint,
      delivery.expiresAt,
      delivery.nativeExpiresAt,
      uuid.parse(intent.executionInstanceId),
      uuid.parse(intent.sessionRef),
      uuid.parse(intent.claimNonce),
      ''
    ].join('\n'),
    'ascii'
  )
}

import { z } from 'zod'
import {
  nativeDiagnosticHoldSchema,
  type NativeDiagnosticHold
} from './EnterpriseNativeDiagnosticHoldProof'

const uuid = z
  .string()
  .uuid()
  .refine((value) => value === value.toLowerCase())
const hash = z.string().regex(/^[0-9a-f]{64}$/)
export const nativeDiagnosticCallCaseSchema = z.enum([
  'connection',
  'chinese',
  'tools_request',
  'tools_result',
  'multi_turn_first',
  'multi_turn_second',
  'streaming'
])
export const nativeDiagnosticCaseConfirmationSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal('NATIVE_DIAGNOSTIC_CASE_CONFIRMATION_V1'),
    id: uuid,
    operationId: uuid,
    caseId: nativeDiagnosticCallCaseSchema,
    holdId: uuid,
    executionInstanceId: uuid,
    signatureHash: hash,
    confirmedAt: z.string().datetime()
  })
  .strict()

export type NativeDiagnosticCallCase = z.infer<typeof nativeDiagnosticCallCaseSchema>
export type NativeDiagnosticCaseConfirmation = z.infer<
  typeof nativeDiagnosticCaseConfirmationSchema
>

export function nativeDiagnosticCaseConfirmationPath(id: string): string {
  return `/desktop/ai/native-diagnostic-holds/${uuid.parse(id)}:confirm`
}

export function nativeDiagnosticCaseConfirmationReadPath(id: string): string {
  return `/desktop/ai/native-diagnostic-holds/${uuid.parse(id)}/confirmation`
}

/** Signed original gateway facts; neither this signature nor the receipt permits an upstream send. */
export function nativeDiagnosticCaseConfirmationPayload(
  raw: NativeDiagnosticHold,
  caseId: NativeDiagnosticCallCase,
  executionInstanceId: string,
  sessionRef: string
): Buffer {
  const hold = nativeDiagnosticHoldSchema.parse(raw)
  return Buffer.from(
    [
      'NATIVE_DIAGNOSTIC_CASE_CONFIRMATION_V1',
      'POST',
      nativeDiagnosticCaseConfirmationPath(hold.id),
      hold.id,
      hold.operationId,
      nativeDiagnosticCallCaseSchema.parse(caseId),
      uuid.parse(executionInstanceId),
      uuid.parse(sessionRef),
      hold.serviceId,
      hold.gatewayId,
      hold.logicalRequestId,
      hold.authenticatedKeyFingerprint,
      hold.nativeThreadId,
      hold.nativeTurnId,
      hold.requestDigest,
      hold.observedAt,
      hold.expiresAt,
      ''
    ].join('\n'),
    'ascii'
  )
}

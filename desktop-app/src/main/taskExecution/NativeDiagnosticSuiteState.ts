import { z } from 'zod'
import { nativeDiagnosticBootstrapConfigSchema } from './NativeDiagnosticBootstrap'
import {
  modelDiagnosticCaseIds,
  modelDiagnosticCaseStateSchema,
  modelDiagnosticReasonSchema
} from '../../shared/modelDiagnosticApi'

export const nativeDiagnosticCaseIds = modelDiagnosticCaseIds
export const nativeDiagnosticCaseIdSchema = z.enum(nativeDiagnosticCaseIds)
export type NativeDiagnosticCaseId = z.infer<typeof nativeDiagnosticCaseIdSchema>
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
export const nativeDiagnosticCaseOutcomeSchema = z
  .object({
    caseId: nativeDiagnosticCaseIdSchema,
    state: modelDiagnosticCaseStateSchema,
    nativeTurnId: nativeId.nullable(),
    holdId: z.string().uuid().nullable(),
    logicalRequestId: z.string().uuid().nullable(),
    confirmationId: z.string().uuid().nullable(),
    outputSha256: hash.nullable(),
    textDeltaCount: z.number().int().nonnegative().nullable(),
    reason: modelDiagnosticReasonSchema.nullable(),
    startedAt: z.string().datetime().nullable(),
    completedAt: z.string().datetime().nullable()
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      (value.state === 'PENDING' && (value.startedAt !== null || value.completedAt !== null)) ||
      (value.state === 'RUNNING' && (value.startedAt === null || value.completedAt !== null)) ||
      (!['PENDING', 'RUNNING'].includes(value.state) && value.completedAt === null) ||
      (value.caseId === 'input_limit' &&
        (value.nativeTurnId !== null ||
          value.holdId !== null ||
          value.logicalRequestId !== null ||
          value.confirmationId !== null)) ||
      (value.state === 'PASSED' &&
        value.caseId !== 'input_limit' &&
        (!value.nativeTurnId ||
          !value.holdId ||
          !value.logicalRequestId ||
          !value.confirmationId)) ||
      (value.state === 'PASSED' &&
        value.caseId === 'input_limit' &&
        value.reason !== 'LOCAL_INPUT_REJECTED')
    )
      ctx.addIssue({ code: 'custom', message: 'Invalid original diagnostic case outcome' })
  })
export type NativeDiagnosticCaseOutcome = z.infer<typeof nativeDiagnosticCaseOutcomeSchema>
export const nativeDiagnosticSuiteRunSchema = z
  .object({
    schemaVersion: z.literal(1),
    config: nativeDiagnosticBootstrapConfigSchema,
    expiresAt: z.string().datetime(),
    startedAt: z.string().datetime(),
    completedAt: z.string().datetime().nullable(),
    nativeThreadId: nativeId.nullable(),
    state: z.enum(['RUNNING', 'PASSED', 'FAILED', 'CANCELLED', 'EXPIRED', 'UNKNOWN']),
    failureStage: z.enum(['SETUP', 'KEY_DELIVERY', 'SUITE', 'CLOSE']).nullable(),
    runtimeClosed: z.boolean(),
    // Only the gateway's irreversible send journal can establish a nonzero exact send count.
    upstreamSendCount: z.null(),
    providerStopped: z.literal('UNKNOWN'),
    costState: z.literal('NOT_EVALUATED'),
    runtimeQualified: z.literal(false),
    productionQualified: z.literal(false),
    cases: z.array(nativeDiagnosticCaseOutcomeSchema).length(8)
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.cases.some((item, index) => item.caseId !== nativeDiagnosticCaseIds[index]) ||
      (value.state === 'RUNNING') !== (value.completedAt === null) ||
      (value.state === 'PASSED' && value.cases.some((item) => item.state !== 'PASSED')) ||
      Date.parse(value.expiresAt) <= Date.parse(value.startedAt) ||
      Date.parse(value.expiresAt) - Date.parse(value.startedAt) > 300_000
    )
      ctx.addIssue({ code: 'custom', message: 'Invalid original diagnostic suite outcome' })
  })
export type NativeDiagnosticSuiteRun = z.infer<typeof nativeDiagnosticSuiteRunSchema>

export function initialNativeDiagnosticCases(): NativeDiagnosticCaseOutcome[] {
  return nativeDiagnosticCaseIds.map((caseId) => ({
    caseId,
    state: 'PENDING',
    nativeTurnId: null,
    holdId: null,
    logicalRequestId: null,
    confirmationId: null,
    outputSha256: null,
    textDeltaCount: null,
    reason: null,
    startedAt: null,
    completedAt: null
  }))
}

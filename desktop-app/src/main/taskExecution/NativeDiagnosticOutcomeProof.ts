import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  nativeDiagnosticCaseOutcomeSchema,
  nativeDiagnosticSuiteRunSchema,
  type NativeDiagnosticSuiteRun
} from './NativeDiagnosticSuiteState'
import {
  modelDiagnosticCaseIds,
  modelDiagnosticReasonSchema
} from '../../shared/modelDiagnosticApi'

const uuid = z
  .string()
  .uuid()
  .refine((value) => value === value.toLowerCase())
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const time = z
  .string()
  .datetime()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
const terminal = z.enum(['PASSED', 'FAILED', 'CANCELLED', 'EXPIRED', 'UNKNOWN'])
export const nativeDiagnosticOutcomeProfile = 'NATIVE_DIAGNOSTIC_SUITE_OUTCOME_V1'
const reasons = [
  'EXACT_RESPONSE_MATCH',
  'EXACT_RESPONSE_MATCH',
  'ACTUAL_TOOL_EXECUTED',
  'TOOL_RESULT_MATCH',
  'EXACT_RESPONSE_MATCH',
  'CONTEXT_MATCH',
  'STREAM_DELTAS_OBSERVED',
  'LOCAL_INPUT_REJECTED'
] as const

export const nativeDiagnosticOutcomeSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal(nativeDiagnosticOutcomeProfile),
    operationId: uuid,
    checkId: uuid,
    executionInstanceId: uuid,
    sessionRef: uuid,
    authenticatedKeyFingerprint: hash,
    suiteId: z.literal('main-client-appserver'),
    suiteVersion: z.literal('1'),
    state: terminal,
    nativeThreadId: z
      .string()
      .regex(/^[A-Za-z0-9._:-]{1,128}$/)
      .nullable(),
    runtimeClosed: z.boolean(),
    startedAt: time,
    completedAt: time,
    failureStage: z.enum(['SETUP', 'KEY_DELIVERY', 'SUITE', 'CLOSE']).nullable(),
    cases: z
      .array(
        nativeDiagnosticCaseOutcomeSchema.safeExtend({
          state: z.enum(['PASSED', 'FAILED', 'CANCELLED', 'EXPIRED', 'UNKNOWN', 'NOT_RUN']),
          reason: modelDiagnosticReasonSchema,
          startedAt: time.nullable(),
          completedAt: time,
          textDeltaCount: z.number().int().min(0).max(1_000_000).nullable(),
          holdId: uuid.nullable(),
          logicalRequestId: uuid.nullable(),
          confirmationId: uuid.nullable()
        })
      )
      .length(8)
  })
  .strict()
  .superRefine((value, ctx) => {
    const fail = (): void =>
      ctx.addIssue({ code: 'custom', message: 'Invalid original terminal diagnostic outcome' })
    if (Date.parse(value.completedAt) < Date.parse(value.startedAt)) fail()
    const holds = new Set<string>(),
      requests = new Set<string>(),
      confirmations = new Set<string>()
    let stopped = false
    value.cases.forEach((item, index) => {
      const local = item.caseId === 'input_limit'
      const reason =
        item.state === 'PASSED'
          ? reasons[index]
          : item.state === 'UNKNOWN'
            ? 'ORIGINAL_OUTCOME_UNKNOWN'
            : item.state === 'NOT_RUN'
              ? 'PREVIOUS_CASE_NOT_PASSED'
              : item.state === 'EXPIRED'
                ? 'EXPIRED'
                : null
      if (
        item.caseId !== modelDiagnosticCaseIds[index] ||
        (stopped &&
          item.state !== 'NOT_RUN' &&
          !(item.caseId === 'tools_result' && value.cases[index - 1].state !== 'NOT_RUN')) ||
        (reason !== null && item.reason !== reason) ||
        (item.state === 'FAILED' &&
          !['RESPONSE_MISMATCH', 'STREAM_DELTAS_MISSING', 'NATIVE_FAILED'].includes(item.reason)) ||
        (item.state === 'CANCELLED' &&
          !['CANCELLED', 'NATIVE_INTERRUPTED'].includes(item.reason)) ||
        (item.state === 'NOT_RUN') !== (item.startedAt === null) ||
        (item.nativeTurnId !== null && value.nativeThreadId === null) ||
        (item.holdId === null &&
          (item.logicalRequestId !== null || item.confirmationId !== null)) ||
        (item.holdId !== null && (item.nativeTurnId === null || item.logicalRequestId === null)) ||
        (local && (item.outputSha256 !== null || item.textDeltaCount !== null)) ||
        (item.state === 'NOT_RUN' &&
          (item.nativeTurnId !== null ||
            item.holdId !== null ||
            item.outputSha256 !== null ||
            item.textDeltaCount !== null)) ||
        (item.caseId === 'streaming' && item.state === 'PASSED' && !item.textDeltaCount) ||
        Date.parse(item.completedAt) < Date.parse(value.startedAt) ||
        Date.parse(item.completedAt) > Date.parse(value.completedAt) ||
        (item.startedAt !== null &&
          (Date.parse(item.startedAt) < Date.parse(value.startedAt) ||
            Date.parse(item.startedAt) > Date.parse(item.completedAt)))
      )
        fail()
      if (item.state !== 'PASSED') stopped = true
      for (const [id, ids] of [
        [item.holdId, holds],
        [item.logicalRequestId, requests],
        [item.confirmationId, confirmations]
      ] as const) {
        if (id !== null) {
          if (ids.has(id)) fail()
          ids.add(id)
        }
      }
      if (
        value.cases
          .slice(0, index)
          .some(
            (previous) =>
              item.nativeTurnId !== null &&
              item.nativeTurnId === previous.nativeTurnId &&
              !(previous.caseId === 'tools_request' && item.caseId === 'tools_result')
          )
      )
        fail()
    })
    if (
      (value.state === 'PASSED' &&
        (!value.runtimeClosed || value.failureStage !== null || stopped)) ||
      (value.state !== 'PASSED' && !stopped && value.failureStage !== 'CLOSE')
    )
      fail()
  })
export type NativeDiagnosticOutcome = z.infer<typeof nativeDiagnosticOutcomeSchema>
export const nativeDiagnosticResultReceiptSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal(nativeDiagnosticOutcomeProfile),
    id: uuid,
    operationId: uuid,
    checkId: uuid,
    executionInstanceId: uuid,
    payloadSha256: hash,
    signatureHash: hash,
    receivedAt: z.string().datetime()
  })
  .strict()
export type NativeDiagnosticResultReceipt = z.infer<typeof nativeDiagnosticResultReceiptSchema>
export const nativeDiagnosticSubmissionSchema = z
  .object({
    operationId: uuid,
    checkId: uuid,
    executionInstanceId: uuid,
    sessionRef: uuid,
    payloadSha256: hash,
    signatureHash: hash.nullable(),
    receipt: nativeDiagnosticResultReceiptSchema.nullable()
  })
  .strict()
  .superRefine((value, ctx) => {
    const receipt = value.receipt
    if (
      receipt &&
      (receipt.operationId !== value.operationId ||
        receipt.checkId !== value.checkId ||
        receipt.executionInstanceId !== value.executionInstanceId ||
        receipt.payloadSha256 !== value.payloadSha256 ||
        receipt.signatureHash !== value.signatureHash)
    )
      ctx.addIssue({ code: 'custom', message: 'Original diagnostic result receipt differs' })
  })
export type NativeDiagnosticSubmission = z.infer<typeof nativeDiagnosticSubmissionSchema>

export function nativeDiagnosticResultPath(operationId: string): string {
  return `/desktop/ai/native-diagnostic-results/${uuid.parse(operationId)}`
}
export function nativeDiagnosticOutcome(run: NativeDiagnosticSuiteRun): NativeDiagnosticOutcome {
  const source = nativeDiagnosticSuiteRunSchema.parse(run)
  const {
    operationId,
    checkId,
    executionInstanceId,
    sessionRef,
    authenticatedKeyFingerprint,
    suiteId,
    suiteVersion
  } = source.config
  return nativeDiagnosticOutcomeSchema.parse({
    schemaVersion: 1,
    profile: nativeDiagnosticOutcomeProfile,
    operationId,
    checkId,
    executionInstanceId,
    sessionRef,
    authenticatedKeyFingerprint,
    suiteId,
    suiteVersion,
    state: source.state,
    nativeThreadId: source.nativeThreadId,
    runtimeClosed: source.runtimeClosed,
    startedAt: source.startedAt,
    completedAt: source.completedAt,
    failureStage: source.failureStage,
    cases: source.cases
  })
}
export function nativeDiagnosticOutcomePayload(raw: NativeDiagnosticOutcome): Buffer {
  const value = nativeDiagnosticOutcomeSchema.parse(raw)
  const field = (item: unknown): string => (item === null ? '-' : String(item))
  return Buffer.from(
    [
      nativeDiagnosticOutcomeProfile,
      'POST',
      nativeDiagnosticResultPath(value.operationId),
      value.operationId,
      value.checkId,
      value.executionInstanceId,
      value.sessionRef,
      value.authenticatedKeyFingerprint,
      value.suiteId,
      value.suiteVersion,
      value.state,
      field(value.nativeThreadId),
      field(value.runtimeClosed),
      value.startedAt,
      value.completedAt,
      field(value.failureStage),
      ...value.cases.flatMap((item) => [
        item.caseId,
        item.state,
        field(item.nativeTurnId),
        field(item.holdId),
        field(item.logicalRequestId),
        field(item.confirmationId),
        field(item.outputSha256),
        field(item.textDeltaCount),
        item.reason,
        field(item.startedAt),
        item.completedAt
      ]),
      ''
    ].join('\n'),
    'ascii'
  )
}
export function nativeDiagnosticOutcomeHash(run: NativeDiagnosticSuiteRun): string {
  return createHash('sha256')
    .update(nativeDiagnosticOutcomePayload(nativeDiagnosticOutcome(run)))
    .digest('hex')
}

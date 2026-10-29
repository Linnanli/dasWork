import { z } from 'zod'

export const modelDiagnosticChannels = {
  start: 'model-diagnostics:start',
  read: 'model-diagnostics:read',
  cancel: 'model-diagnostics:cancel'
} as const
export const modelDiagnosticLaunchChannels = {
  take: 'model-diagnostics:take-launch',
  available: 'model-diagnostics:launch-available'
} as const
export const modelDiagnosticInputSchema = z
  .object({
    operationId: z
      .string()
      .uuid()
      .refine((value) => value === value.toLowerCase())
  })
  .strict()
export const modelDiagnosticCallCaseIds = [
  'connection',
  'chinese',
  'tools_request',
  'tools_result',
  'multi_turn_first',
  'multi_turn_second',
  'streaming'
] as const
export const modelDiagnosticCaseIds = [...modelDiagnosticCallCaseIds, 'input_limit'] as const
export const modelDiagnosticCaseStateSchema = z.enum([
  'PENDING',
  'RUNNING',
  'PASSED',
  'FAILED',
  'CANCELLED',
  'EXPIRED',
  'UNKNOWN',
  'NOT_RUN'
])
export const modelDiagnosticReasonSchema = z.enum([
  'EXACT_RESPONSE_MATCH',
  'ACTUAL_TOOL_EXECUTED',
  'TOOL_RESULT_MATCH',
  'CONTEXT_MATCH',
  'STREAM_DELTAS_OBSERVED',
  'LOCAL_INPUT_REJECTED',
  'RESPONSE_MISMATCH',
  'STREAM_DELTAS_MISSING',
  'NATIVE_FAILED',
  'NATIVE_INTERRUPTED',
  'ORIGINAL_OUTCOME_UNKNOWN',
  'CANCELLED',
  'EXPIRED',
  'PREVIOUS_CASE_NOT_PASSED'
])
/** Public business status only; no gateway, Key, signature, raw output or host configuration. */
export const modelDiagnosticViewSchema = z
  .object({
    operationId: z.string().uuid(),
    checkId: z.string().uuid().nullable(),
    state: z.enum(['PREPARING', 'RUNNING', 'PASSED', 'FAILED', 'CANCELLED', 'EXPIRED', 'UNKNOWN']),
    startedAt: z.string().datetime().nullable(),
    completedAt: z.string().datetime().nullable(),
    runtimeClosed: z.boolean(),
    recoveryRequired: z.boolean(),
    resultSubmission: z.enum(['NOT_SUBMITTED', 'SUBMITTING', 'CONFIRMED', 'UNKNOWN']),
    providerStopped: z.literal('UNKNOWN'),
    costState: z.literal('NOT_EVALUATED'),
    productionQualified: z.literal(false),
    cases: z
      .array(
        z
          .object({
            caseId: z.enum(modelDiagnosticCaseIds),
            state: modelDiagnosticCaseStateSchema,
            reason: modelDiagnosticReasonSchema.nullable()
          })
          .strict()
      )
      .max(8)
  })
  .strict()
export type ModelDiagnosticView = z.infer<typeof modelDiagnosticViewSchema>
export const modelDiagnosticMessages = {
  INVALID_REQUEST: '检查操作 ID 格式不正确。',
  FORBIDDEN: '请使用当前企业管理员账户执行模型检查。',
  UNAVAILABLE: '原检查结果暂时无法核对，请查看检查操作状态。'
} as const
export const modelDiagnosticErrorSchema = z
  .object({
    code: z.enum(['INVALID_REQUEST', 'FORBIDDEN', 'UNAVAILABLE']),
    message: z.string().max(160)
  })
  .strict()
  .refine((value) => value.message === modelDiagnosticMessages[value.code])
export const modelDiagnosticResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), view: modelDiagnosticViewSchema }).strict(),
  z.object({ ok: z.literal(false), error: modelDiagnosticErrorSchema }).strict()
])
export type ModelDiagnosticResult = z.infer<typeof modelDiagnosticResultSchema>
export type DesktopModelDiagnosticApi = {
  takeLaunch(): Promise<z.infer<typeof modelDiagnosticInputSchema> | null>
  onLaunch(callback: () => void): () => void
  start(input: z.infer<typeof modelDiagnosticInputSchema>): Promise<ModelDiagnosticResult>
  read(input: z.infer<typeof modelDiagnosticInputSchema>): Promise<ModelDiagnosticResult>
  cancel(input: z.infer<typeof modelDiagnosticInputSchema>): Promise<ModelDiagnosticResult>
}
export function modelDiagnosticFailure(
  code: z.infer<typeof modelDiagnosticErrorSchema>['code']
): ModelDiagnosticResult {
  return { ok: false, error: { code, message: modelDiagnosticMessages[code] } }
}

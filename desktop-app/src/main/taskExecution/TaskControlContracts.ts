import { z } from 'zod'

// Main-only control results. Preparation and credential effects stay behind the workbench workflow.

export const enterpriseTaskReadSchema = z.object({ clientTaskId: z.string().uuid() }).strict()
export const enterpriseTaskPrepareSchema = enterpriseTaskReadSchema.extend({
  requestId: z.string().uuid()
})
export const enterpriseTaskCleanupSchema = enterpriseTaskPrepareSchema.extend({
  credentialRequestId: z.string().uuid()
})
export const enterpriseCredentialCleanupControlSchema = z.discriminatedUnion('state', [
  z
    .object({
      operationId: z.string().uuid(),
      state: z.literal('REJECTED'),
      reasonCode: z.literal('CREDENTIAL_SOURCE_UNAVAILABLE'),
      executionAuthorized: z.literal(false)
    })
    .strict(),
  z
    .object({
      operationId: z.string().uuid(),
      state: z.literal('ACCEPTED'),
      gatewayCleanupState: z.enum(['PENDING', 'CONFIRMED']),
      executionAuthorized: z.literal(false)
    })
    .strict()
])
export const enterpriseGenerationReasonSchema = z.enum([
  'RUNTIME_NOT_QUALIFIED',
  'RUNTIME_QUALIFICATION_UNAVAILABLE',
  'TASK_VERSION_CONFLICT',
  'TASK_NOT_READY',
  'GENERATION_ACTIVE',
  'MODEL_RESELECT_REQUIRED',
  'GENERATION_RECOVERY_UNAVAILABLE',
  'GENERATION_PREPARATION_UNAVAILABLE',
  'TASK_LIMITS_NOT_CONFIGURED',
  'TASK_COUNTERS_UNAVAILABLE',
  'TASK_PRIOR_EXECUTION_UNRESOLVED',
  'TASK_CALL_LIMIT_EXCEEDED',
  'TASK_FAILURE_LIMIT_EXCEEDED',
  'TASK_ACTIVE_TIME_LIMIT_EXCEEDED'
])
export const enterpriseCredentialReasonSchema = z.enum([
  'RUNTIME_NOT_QUALIFIED',
  'RUNTIME_QUALIFICATION_UNAVAILABLE',
  'TASK_VERSION_CONFLICT',
  'TASK_NOT_READY',
  'CREDENTIAL_PREPARATION_UNAVAILABLE',
  'CREDENTIAL_SOURCE_UNAVAILABLE',
  'CREDENTIAL_OPERATION_EXISTS',
  'MODEL_RESELECT_REQUIRED',
  'MODEL_CATALOG_UNAVAILABLE',
  'NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE'
])
export const enterpriseCredentialMaterialStateSchema = z.enum([
  'UNCONFIRMED',
  'NOT_RECEIVED',
  'CONSUMING',
  'CONSUMED',
  'CLEANUP_REQUIRED'
])
export const enterpriseCredentialControlSchema = z.discriminatedUnion('state', [
  z
    .object({
      operationId: z.string().uuid(),
      state: z.literal('REJECTED'),
      reasonCode: enterpriseCredentialReasonSchema,
      materialState: enterpriseCredentialMaterialStateSchema.optional(),
      executionAuthorized: z.literal(false)
    })
    .strict(),
  z
    .object({
      operationId: z.string().uuid(),
      state: z.literal('ACCEPTED'),
      materialState: enterpriseCredentialMaterialStateSchema.optional(),
      executionAuthorized: z.literal(false)
    })
    .strict()
])
export const enterpriseGenerationControlSchema = z.discriminatedUnion('state', [
  z
    .object({
      operationId: z.string().uuid(),
      state: z.literal('REJECTED'),
      reasonCode: enterpriseGenerationReasonSchema,
      executionAuthorized: z.literal(false)
    })
    .strict(),
  z
    .object({
      operationId: z.string().uuid(),
      state: z.literal('PREPARED'),
      executionAuthorized: z.literal(false)
    })
    .strict()
])
export const enterpriseTaskViewSchema = z
  .object({
    clientTaskId: z.string().uuid(),
    taskId: z.string().uuid().nullable(),
    nativeThreadId: z
      .string()
      .regex(/^[A-Za-z0-9._:-]{1,128}$/)
      .nullable(),
    registration: z.enum(['UNCONFIRMED', 'REGISTERED']),
    nativeHistory: z.enum(['UNCHECKED', 'AVAILABLE', 'UNAVAILABLE']),
    runtimeQualified: z.literal(false)
  })
  .strict()
export const enterpriseTaskResultSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      tasks: z.array(enterpriseTaskViewSchema).max(2048),
      generationControl: enterpriseGenerationControlSchema.optional(),
      credentialControl: enterpriseCredentialControlSchema.optional(),
      credentialCleanupControl: enterpriseCredentialCleanupControlSchema.optional()
    })
    .strict(),
  z
    .object({
      ok: z.literal(false),
      code: z.enum([
        'INVALID_REQUEST',
        'AUTH_UNAVAILABLE',
        'AUTH_CHANGED',
        'OWNER_UNAVAILABLE',
        'NOT_FOUND',
        'NATIVE_UNAVAILABLE',
        'REGISTRATION_UNCONFIRMED',
        'PREPARATION_UNCONFIRMED',
        'CREDENTIAL_UNCONFIRMED',
        'CATALOG_UNAVAILABLE'
      ])
    })
    .strict()
])
export type EnterpriseTaskView = z.infer<typeof enterpriseTaskViewSchema>
export type EnterpriseTaskResult = z.infer<typeof enterpriseTaskResultSchema>

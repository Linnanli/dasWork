import { z } from 'zod'
import { nativeInferenceBaseUrlSchema } from './EnterpriseNativeThreadBootstrap'

const uuid = z
  .string()
  .uuid()
  .refine((value) => value === value.toLowerCase())
const version = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => BigInt(value) <= 9223372036854775807n)
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const route = z.string().regex(/^dw-model-[1-9][0-9]*-r[1-9][0-9]*-p[1-9][0-9]*$/)
const gatewayIdentity = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/)

export const nativeDiagnosticBootstrapInputSchema = z.object({ operationId: uuid }).strict()
export const nativeDiagnosticBootstrapQuerySchema = nativeDiagnosticBootstrapInputSchema
  .extend({ schemaVersion: z.literal(1), executionInstanceId: uuid })
  .strict()
/** Main-only non-secret source. It is neither a diagnostic Key nor dispatch authority. */
export const nativeDiagnosticBootstrapConfigSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal('NATIVE_DIAGNOSTIC_BOOTSTRAP_CONFIG_V1'),
    operationId: uuid,
    checkId: uuid,
    route,
    suiteId: z.literal('main-client-appserver'),
    suiteVersion: z.literal('1'),
    maxCalls: z.literal(7),
    enterpriseId: uuid,
    subjectId: version,
    sessionRef: uuid,
    executionInstanceId: uuid,
    proofKeyFingerprint: hash,
    authenticatedKeyFingerprint: hash,
    serviceId: gatewayIdentity,
    gatewayId: gatewayIdentity,
    inferenceBaseUrl: nativeInferenceBaseUrlSchema,
    providerId: z.literal('daswork_enterprise'),
    wireApi: z.literal('responses'),
    issuedAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
    runtimeQualified: z.literal(false),
    executionAuthorized: z.literal(false)
  })
  .strict()
  .superRefine((value, context) => {
    const duration = Date.parse(value.expiresAt) - Date.parse(value.issuedAt)
    if (duration <= 0 || duration > 60_000)
      context.addIssue({ code: 'custom', message: 'Invalid diagnostic bootstrap lifetime' })
  })

export type NativeDiagnosticBootstrapConfig = z.infer<typeof nativeDiagnosticBootstrapConfigSchema>
export type NativeDiagnosticBootstrapInput = z.infer<typeof nativeDiagnosticBootstrapInputSchema>

export function nativeDiagnosticBootstrapPath(
  raw: z.infer<typeof nativeDiagnosticBootstrapQuerySchema>
): string {
  const input = nativeDiagnosticBootstrapQuerySchema.parse(raw)
  return `/desktop/ai/native-diagnostic-bootstrap?${new URLSearchParams({
    schemaVersion: String(input.schemaVersion),
    operationId: input.operationId,
    executionInstanceId: input.executionInstanceId
  }).toString()}`
}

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
export const nativeThreadBootstrapInputSchema = z
  .object({ creationOperationId: uuid, clientTaskId: uuid })
  .strict()
export const nativeThreadBootstrapQuerySchema = nativeThreadBootstrapInputSchema
  .extend({
    schemaVersion: z.union([z.literal(1), z.literal(2)]),
    executionInstanceId: uuid
  })
  .strict()
/** Main owns this creation intent before any configuration read or native effect. */
const bootstrapIntent = nativeThreadBootstrapQuerySchema
  .extend({
    schemaVersion: z.literal(1),
    profile: z.literal('NATIVE_THREAD_BOOTSTRAP_INTENT_V1'),
    enterpriseId: uuid,
    subjectId: version,
    sessionRef: uuid,
    proofKeyFingerprint: hash
  })
  .strict()
export const nativeThreadBootstrapIntentSchema = z.discriminatedUnion('schemaVersion', [
  bootstrapIntent,
  bootstrapIntent
    .extend({
      schemaVersion: z.literal(2),
      profile: z.literal('NATIVE_THREAD_BOOTSTRAP_INTENT_V2')
    })
    .strict()
])
export const nativeInferenceBaseUrlSchema = z
  .string()
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value)
      return (
        url.protocol === 'https:' &&
        url.username === '' &&
        url.password === '' &&
        url.hostname !== '' &&
        url.pathname === '/v1' &&
        url.search === '' &&
        url.hash === '' &&
        url.href === value &&
        !value.includes('%') &&
        !value.includes('\\') &&
        /^[\x21-\x7e]+$/.test(value)
      )
    } catch {
      return false
    }
  })
const bootstrapConfig = bootstrapIntent
  .omit({ profile: true })
  .extend({
    profile: z.literal('NATIVE_THREAD_BOOTSTRAP_CONFIG_V1'),
    authVersion: version,
    serviceId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
    gatewayId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
    inferenceBaseUrl: nativeInferenceBaseUrlSchema,
    providerId: z.literal('daswork_enterprise'),
    wireApi: z.literal('responses'),
    requiresOpenaiAuth: z.literal(false),
    supportsWebsockets: z.literal(false),
    requestMaxRetries: z.literal(0),
    streamMaxRetries: z.literal(0),
    requiresExplicitModelAtTurnStart: z.literal(true),
    issuedAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
    runtimeQualified: z.literal(false),
    executionAuthorized: z.literal(false)
  })
  .strict()
export const nativeThreadBootstrapConfigSchema = z
  .discriminatedUnion('schemaVersion', [
    bootstrapConfig,
    bootstrapConfig
      .extend({
        schemaVersion: z.literal(2),
        profile: z.literal('NATIVE_THREAD_BOOTSTRAP_CONFIG_V2'),
        requestAdmissionProfile: z.enum([
          'NATIVE_REQUEST_HOLD_STORE_V1',
          'NATIVE_REQUEST_ATOMIC_ADMISSION_V2'
        ])
      })
      .strict()
  ])
  .superRefine((value, context) => {
    const duration = Date.parse(value.expiresAt) - Date.parse(value.issuedAt)
    if (duration <= 0 || duration > 60_000)
      context.addIssue({ code: 'custom', message: 'Invalid bootstrap observation lifetime' })
  })
export const localNativeThreadBootstrapSchema = z
  .object({
    intent: nativeThreadBootstrapIntentSchema,
    receipt: nativeThreadBootstrapConfigSchema.nullable()
  })
  .strict()
  .superRefine(({ intent, receipt }, context) => {
    if (
      receipt &&
      Object.entries(intent).some(
        ([field, value]) =>
          field !== 'profile' && receipt[field as keyof NativeThreadBootstrapConfig] !== value
      )
    )
      context.addIssue({
        code: 'custom',
        message: 'Bootstrap configuration differs from original Main creation intent'
      })
  })
export type NativeThreadBootstrapInput = z.infer<typeof nativeThreadBootstrapInputSchema>
export type NativeThreadBootstrapIntent = z.infer<typeof nativeThreadBootstrapIntentSchema>
export type NativeThreadBootstrapConfig = z.infer<typeof nativeThreadBootstrapConfigSchema>
export function nativeThreadBootstrapConfigPath(
  raw: z.infer<typeof nativeThreadBootstrapQuerySchema>
): string {
  const { creationOperationId, clientTaskId, schemaVersion, executionInstanceId } =
    nativeThreadBootstrapQuerySchema.parse(raw)
  return (
    '/desktop/ai/native-bootstrap-config?' +
    new URLSearchParams({
      schemaVersion: String(schemaVersion),
      creationOperationId,
      clientTaskId,
      executionInstanceId
    }).toString()
  )
}

/** Session bootstrap is a distinct version; it cannot be interpreted as an execution-proof receipt. */
export const nativeSessionThreadBootstrapQuerySchema = nativeThreadBootstrapInputSchema
  .extend({ schemaVersion: z.literal(3) })
  .strict()
export const nativeSessionThreadBootstrapIntentSchema = nativeSessionThreadBootstrapQuerySchema
  .extend({
    profile: z.literal('NATIVE_THREAD_BOOTSTRAP_INTENT_V3'),
    enterpriseId: uuid,
    subjectId: version,
    sessionRef: uuid,
    sessionExpiresAt: z.string().datetime({ offset: true })
  })
  .strict()
export const nativeSessionThreadBootstrapConfigSchema = bootstrapConfig
  .omit({ executionInstanceId: true, proofKeyFingerprint: true })
  .extend({
    schemaVersion: z.literal(3),
    profile: z.literal('NATIVE_THREAD_BOOTSTRAP_CONFIG_V3'),
    credentialContract: z.literal('LITELLM_SESSION_V1'),
    requestAdmissionProfile: z.literal('LITELLM_SESSION_ADMISSION_V1'),
    sessionExpiresAt: z.string().datetime({ offset: true })
  })
  .strict()
  .superRefine((value, context) => {
    const issued = Date.parse(value.issuedAt),
      expires = Date.parse(value.expiresAt)
    if (
      expires <= issued ||
      expires - issued > 60_000 ||
      expires > Date.parse(value.sessionExpiresAt)
    )
      context.addIssue({
        code: 'custom',
        message: 'Invalid session bootstrap observation lifetime'
      })
  })
export const localNativeSessionThreadBootstrapSchema = z
  .object({
    intent: nativeSessionThreadBootstrapIntentSchema,
    receipt: nativeSessionThreadBootstrapConfigSchema.nullable()
  })
  .strict()
  .superRefine(({ intent, receipt }, context) => {
    if (
      receipt &&
      Object.entries(intent).some(
        ([field, value]) =>
          field !== 'profile' &&
          receipt[field as keyof NativeSessionThreadBootstrapConfig] !== value
      )
    )
      context.addIssue({
        code: 'custom',
        message: 'Session bootstrap differs from retained Main owner'
      })
  })
export type NativeSessionThreadBootstrapIntent = z.infer<
  typeof nativeSessionThreadBootstrapIntentSchema
>
export type NativeSessionThreadBootstrapConfig = z.infer<
  typeof nativeSessionThreadBootstrapConfigSchema
>
export function nativeSessionThreadBootstrapConfigPath(
  raw: z.infer<typeof nativeSessionThreadBootstrapQuerySchema>
): string {
  const { creationOperationId, clientTaskId, schemaVersion } =
    nativeSessionThreadBootstrapQuerySchema.parse(raw)
  return (
    '/desktop/ai/native-bootstrap-config?' +
    new URLSearchParams({
      schemaVersion: String(schemaVersion),
      creationOperationId,
      clientTaskId
    }).toString()
  )
}

/** Connection transport accepts explicit versions; persisted legacy journals retain their own schema. */
export const localNativeConnectionBootstrapSchema = z.union([
  localNativeThreadBootstrapSchema,
  localNativeSessionThreadBootstrapSchema
])

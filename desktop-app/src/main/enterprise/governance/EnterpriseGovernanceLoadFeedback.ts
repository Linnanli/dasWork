import { createHash } from 'node:crypto'
import { z } from 'zod'

export const governanceLoadFeedbackProfile = 'GOVERNANCE_LOAD_FEEDBACK_V1'
export const governanceLoadFeedbackPath = '/desktop/ai/governance/load-reports'
const uuid = z
  .string()
  .uuid()
  .refine((value) => value === value.toLowerCase())
const number = (zero: boolean): z.ZodString =>
  z
    .string()
    .regex(zero ? /^(0|[1-9][0-9]{0,18})$/ : /^[1-9][0-9]{0,18}$/)
    .refine((value) => BigInt(value) <= 9223372036854775807n)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const code = z.string().regex(/^[A-Z][A-Z0-9_]{0,95}$/)
const state = z.enum(['UNLOADED', 'LOADING', 'LOADED', 'FAILED'])
const codes = z
  .array(code)
  .max(128)
  .refine((values) => values.every((value, i) => i === 0 || values[i - 1] < value))
export const governanceFeedbackOwnerSchema = z
  .object({
    enterpriseId: uuid,
    sessionRef: uuid,
    subjectId: number(false)
  })
  .strict()
export type GovernanceFeedbackOwner = z.infer<typeof governanceFeedbackOwnerSchema>
export const governanceLoadStatusSchema = z
  .object({
    state,
    authority: governanceFeedbackOwnerSchema
      .extend({
        authorizationVersion: number(false),
        policyEpoch: number(false),
        controlVersion: number(true),
        organizationVersion: number(true),
        expiresAt: z
          .string()
          .datetime({ offset: true })
          .max(40)
          .regex(
            /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,9})?(Z|[+-][0-9]{2}:[0-9]{2})$/
          )
      })
      .strict()
      .nullable(),
    targets: z
      .array(
        z
          .object({
            state,
            policyId: uuid,
            revision: number(false),
            digest,
            reason: code.nullable()
          })
          .strict()
      )
      .max(512),
    blockedReasons: codes
  })
  .strict()
  .superRefine((status, ctx) => {
    const invalid = (): void => ctx.addIssue({ code: 'custom', message: 'Invalid load state' })
    if (
      !status.targets.every(
        (value, i) => i === 0 || status.targets[i - 1].policyId < value.policyId
      )
    )
      invalid()
    if (
      status.state === 'LOADED' &&
      (!status.authority ||
        !status.targets.length ||
        status.blockedReasons.length ||
        status.targets.some((value) => value.state !== 'LOADED' || value.reason !== null))
    )
      invalid()
    if (
      status.state === 'UNLOADED' &&
      (status.authority || status.targets.length || status.blockedReasons.length)
    )
      invalid()
    if (
      status.state === 'LOADING' &&
      (status.authority || status.targets.length || status.blockedReasons.length)
    )
      invalid()
    if (
      status.state === 'FAILED' &&
      (!status.blockedReasons.length ||
        status.targets.some((value) => value.state !== 'FAILED' || value.reason === null))
    )
      invalid()
    if (status.targets.length && !status.authority) invalid()
  })
export type GovernanceLoadFeedbackStatus = z.infer<typeof governanceLoadStatusSchema>
export const governanceLoadFeedbackSchema = z
  .object({
    schemaVersion: z.literal(1),
    executionInstanceId: uuid,
    sequence: number(false),
    status: governanceLoadStatusSchema
  })
  .strict()
export type GovernanceLoadFeedback = z.infer<typeof governanceLoadFeedbackSchema>
export const governanceLoadReceiptSchema = z
  .object({
    schemaVersion: z.literal(1),
    executionInstanceId: uuid,
    sequence: number(false),
    reportHash: digest,
    receivedAt: z.string().datetime({ offset: true }),
    source: z.literal('TRUSTED_MAIN_V1'),
    currentLoadedAtReceipt: z.boolean()
  })
  .strict()
export type GovernanceLoadReceipt = z.infer<typeof governanceLoadReceiptSchema>

const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`)
      .join(',')}}`
  return JSON.stringify(value)
}
export function governanceLoadFeedbackHash(input: GovernanceLoadFeedback): string {
  return createHash('sha256')
    .update(canonical(governanceLoadFeedbackSchema.parse(input)), 'utf8')
    .digest('hex')
}
/** Fixed-purpose metadata proof. It grants neither runtime qualification nor execution permission. */
export function governanceLoadFeedbackPayload(
  report: GovernanceLoadFeedback,
  owner: GovernanceFeedbackOwner,
  fingerprint: string
): Buffer {
  governanceFeedbackOwnerSchema.parse(owner)
  digest.parse(fingerprint)
  return Buffer.from(
    [
      governanceLoadFeedbackProfile,
      'POST',
      governanceLoadFeedbackPath,
      governanceLoadFeedbackHash(report),
      owner.enterpriseId,
      owner.sessionRef,
      owner.subjectId,
      report.executionInstanceId,
      fingerprint,
      report.sequence,
      ''
    ].join('\n'),
    'ascii'
  )
}

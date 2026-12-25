import { z } from 'zod'

export const ENTERPRISE_MARKETPLACE = 'daswork-hub'
export const marketKind = z.enum(['PLUGIN', 'SKILL'])
export const itemId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u)
export const itemName = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/u)
export const marketHash = z.string().regex(/^[a-f0-9]{64}$/u)
const image = z.string().regex(/^app:\/\/fs\/@hub\/[a-f0-9-]{36}\.png$/u)
const link = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    try {
      const url = new URL(value)
      return url.protocol === 'https:' && !url.username && !url.password
    } catch {
      return false
    }
  })
  .optional()
  .catch(undefined)
const text = z.string().max(256)
// LiteLLM counts Unicode code points. Bad display metadata should only hide that field.
const displayText = (limit: number): z.ZodCatch<z.ZodOptional<z.ZodString>> =>
  z
    .string()
    .refine((value) => value.length <= limit || Array.from(value).length <= limit)
    .optional()
    .catch(undefined)
const label = displayText(256)
export const marketSkillNames = z
  .array(displayText(1024))
  .max(100)
  .transform((names) => names.filter((name): name is string => Boolean(name)))
  .optional()
  .catch(undefined)
// A single tag can occupy the whole comma-separated upload field.
export const MARKET_TAG_MAX_LENGTH = 512
export const MARKET_TAG_MAX_COUNT = 256
export const marketTag = z.string().max(MARKET_TAG_MAX_LENGTH)
export const marketTarget = z.object({ itemId, name: itemName, type: marketKind }).strict()
export type MarketTarget = z.infer<typeof marketTarget>

export const marketListInput = z
  .object({
    version: z.literal(1),
    type: marketKind,
    query: text,
    tag: marketTag,
    page: z.number().int().min(1).max(10000),
    sort: z.enum(['updated_at', 'name', 'download_count', 'created_at']),
    order: z.enum(['asc', 'desc']),
    installed: z.boolean()
  })
  .strict()
export const marketDetailInput = marketTarget.extend({ version: z.literal(1) }).strict()
export const marketActionInput = z.discriminatedUnion('action', [
  marketDetailInput.extend({ action: z.literal('install'), releaseRef: marketHash }).strict(),
  marketDetailInput
    .extend({ action: z.enum(['enable', 'disable', 'remove']), installationId: z.string().uuid() })
    .strict()
])
export const marketLocal = z
  .object({
    installationId: z.string().uuid(),
    version: text,
    state: z.enum(['enabled', 'disabled', 'checking', 'revoked', 'unverified']),
    updateAvailable: z.boolean()
  })
  .strict()
export const marketSummary = marketTarget.extend({
  version: text.min(1),
  description: displayText(8192),
  tags: z.array(marketTag).max(MARKET_TAG_MAX_COUNT),
  author: label,
  category: label,
  updated_at: text.optional().catch(undefined),
  download_count: z.number().int().min(0).optional().catch(undefined)
})
export const marketDisplay = z.object({
  display_name: label,
  author: label,
  category: label,
  short_description: displayText(2048),
  long_description: displayText(16384),
  brand_color: z
    .string()
    .regex(/^#[\da-fA-F]{6}$/u)
    .optional()
    .catch(undefined),
  default_prompts: z.array(z.string().max(8192)).max(32).optional().catch(undefined),
  mcp_servers: z.array(text).max(256).optional().catch(undefined),
  hook_events: z.array(text).max(256).optional().catch(undefined),
  website_url: link,
  privacy_policy_url: link,
  terms_of_service_url: link
})
const card = marketSummary
  .extend({ icon: image.optional(), local: marketLocal.optional() })
  .strict()
const detail = card
  .extend({
    releaseRef: marketHash,
    installationPaused: z.boolean().optional(),
    packageVersion: text.optional(),
    screenshot: image.optional(),
    display: marketDisplay.strict().optional(),
    skills: marketSkillNames
  })
  .strict()
const problem = z.object({ ok: z.literal(false), message: z.string().min(1).max(500) }).strict()
export const marketListResult = z.discriminatedUnion('ok', [
  problem,
  z
    .object({
      ok: z.literal(true),
      items: z.array(card).max(20),
      total: z.number().int().nonnegative(),
      more: z.boolean()
    })
    .strict()
])
export const marketDetailResult = z.discriminatedUnion('ok', [
  problem,
  z.object({ ok: z.literal(true), item: detail }).strict()
])
export const marketActionResult = z.discriminatedUnion('ok', [
  problem,
  z.object({ ok: z.literal(true), cancelled: z.boolean() }).strict()
])
export type MarketKind = z.infer<typeof marketKind>
export type MarketLocal = z.infer<typeof marketLocal>
export type MarketCard = z.infer<typeof card>
export type MarketDetail = z.infer<typeof detail>
export type MarketListInput = z.infer<typeof marketListInput>
export type MarketDetailInput = z.infer<typeof marketDetailInput>
export type MarketActionInput = z.infer<typeof marketActionInput>
export type MarketListResult = z.infer<typeof marketListResult>
export type MarketDetailResult = z.infer<typeof marketDetailResult>
export type MarketActionResult = z.infer<typeof marketActionResult>

import { z } from 'zod'

const version = z.string().regex(/^[1-9][0-9]{0,18}$/)
const capability = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/)
export const enterpriseCatalogModelSchema = z
  .object({
    id: version,
    alias: z.string().min(1).max(80),
    displayName: z.string().min(1).max(120),
    revision: version,
    priceRevision: version,
    capabilityDigest: z.string().regex(/^[0-9a-f]{64}$/),
    capabilities: z
      .object({
        inputTypes: z.array(capability).max(32),
        requiredCapabilities: z.array(capability).max(32),
        contextTokens: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
        maxOutputTokens: z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
      })
      .strict()
  })
  .strict()
export const enterpriseCatalogSchema = z
  .object({
    schemaVersion: z.literal(1),
    enterpriseId: z.string().uuid(),
    policyEpoch: version,
    catalogVersion: version,
    organizationVersion: version,
    defaultModelId: version.nullable(),
    models: z.array(enterpriseCatalogModelSchema).max(2048),
    reasonCodes: z.array(capability).max(256),
    observedAt: z.string().datetime({ offset: true }),
    runtimeQualified: z.literal(false)
  })
  .strict()
  .superRefine((value, ctx) => {
    const ids = new Set(value.models.map((model) => model.id))
    const aliases = new Set(value.models.map((model) => model.alias))
    if (
      ids.size !== value.models.length ||
      aliases.size !== value.models.length ||
      (value.defaultModelId !== null && !ids.has(value.defaultModelId))
    )
      ctx.addIssue({ code: 'custom', message: 'Catalog identity is inconsistent' })
  })
export const enterpriseCatalogChannels = {
  refresh: 'enterprise-catalog:refresh',
  select: 'enterprise-catalog:select'
} as const
export const enterpriseCatalogRefreshSchema = z.object({ requestId: z.string().uuid() }).strict()
export const enterpriseCatalogSelectSchema = enterpriseCatalogRefreshSchema
  .extend({
    modelId: version,
    policyEpoch: version,
    catalogVersion: version,
    capabilityDigest: z.string().regex(/^[0-9a-f]{64}$/)
  })
  .strict()
export const enterpriseCatalogResultSchema = z
  .discriminatedUnion('ok', [
    z
      .object({
        ok: z.literal(true),
        catalog: enterpriseCatalogSchema,
        selectedModelId: version.nullable(),
        selection: z.enum(['UNSELECTED', 'SELECTED', 'MODEL_RESELECT_REQUIRED'])
      })
      .strict(),
    z
      .object({
        ok: z.literal(false),
        code: z.enum(['INVALID_REQUEST', 'AUTH_UNAVAILABLE', 'AUTH_CHANGED', 'CATALOG_UNAVAILABLE'])
      })
      .strict()
  ])
  .superRefine((value, ctx) => {
    if (
      value.ok &&
      ((value.selection === 'SELECTED') !== (value.selectedModelId !== null) ||
        (value.selectedModelId !== null &&
          !value.catalog.models.some((model) => model.id === value.selectedModelId)))
    )
      ctx.addIssue({ code: 'custom', message: 'Catalog selection is inconsistent' })
  })
export type EnterpriseCatalog = z.infer<typeof enterpriseCatalogSchema>
export type EnterpriseCatalogResult = z.infer<typeof enterpriseCatalogResultSchema>
export type EnterpriseCatalogSelection = z.infer<typeof enterpriseCatalogSelectSchema>
export type DesktopEnterpriseCatalogApi = {
  refresh(input: z.infer<typeof enterpriseCatalogRefreshSchema>): Promise<EnterpriseCatalogResult>
  select(input: EnterpriseCatalogSelection): Promise<EnterpriseCatalogResult>
}

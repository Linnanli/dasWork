import { z } from 'zod'

// Main-only backend catalog and current-selection validation.

const version = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => BigInt(value) <= 9223372036854775807n)
const capability = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/)
const configuration = z
  .string()
  .uuid()
  .refine((value) => value === value.toLowerCase())
export const enterpriseNativeModelRouteSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/:-]{0,127}$/)
  .refine((value) => !['all-team-models', 'all-proxy-models', 'no-default-models'].includes(value))
const routeMatches = (value: { modelId: string; route: string; nativeGroup?: true }): boolean =>
  value.nativeGroup === true ||
  new RegExp(`^dw-model-${value.modelId}(?:-r[1-9][0-9]*-p[1-9][0-9]*)?$`).test(value.route)
/** New Main session work binds the saved configuration and exact server-selected route, never a price version. */
export const nativeSessionModelSelectionSchema = z
  .object({
    schemaVersion: z.literal(2),
    modelId: version,
    revision: version,
    configurationCommandId: configuration,
    route: enterpriseNativeModelRouteSchema,
    nativeGroup: z.literal(true).optional(),
    policyEpoch: version,
    catalogVersion: version,
    capabilityDigest: z.string().regex(/^[0-9a-f]{64}$/)
  })
  .strict()
  .refine(routeMatches)
export type NativeSessionModelSelection = z.infer<typeof nativeSessionModelSelectionSchema>
export const enterpriseCatalogModelSchema = z
  .object({
    id: version,
    alias: z.string().min(1).max(80),
    displayName: z.string().min(1).max(120),
    revision: version,
    configurationCommandId: configuration,
    route: enterpriseNativeModelRouteSchema,
    nativeGroup: z.literal(true).optional(),
    capabilityDigest: z.string().regex(/^[0-9a-f]{64}$/),
    capabilities: z
      .object({
        inputTypes: z.array(capability).max(32),
        requiredCapabilities: z.array(capability).max(32),
        contextTokens: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
        maxOutputTokens: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable()
      })
      .strict()
  })
  .strict()
  .refine((value) => routeMatches({ modelId: value.id, route: value.route, nativeGroup: value.nativeGroup }))
  .refine((value) => value.nativeGroup === true ||
    (value.capabilities.contextTokens !== null && value.capabilities.maxOutputTokens !== null))
export const enterpriseCatalogSchema = z
  .object({
    schemaVersion: z.literal(2),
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

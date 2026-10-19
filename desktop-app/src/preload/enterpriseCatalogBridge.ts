import {
  enterpriseCatalogChannels,
  enterpriseCatalogRefreshSchema,
  enterpriseCatalogSelectSchema,
  enterpriseCatalogResultSchema,
  type DesktopEnterpriseCatalogApi,
  type EnterpriseCatalogResult
} from '../shared/enterpriseCatalogApi'

export function createEnterpriseCatalogBridge(
  invoke: (channel: string, payload: unknown) => Promise<unknown>
): DesktopEnterpriseCatalogApi {
  const request = async (
    action: 'refresh' | 'select',
    input: unknown
  ): Promise<EnterpriseCatalogResult> => {
    const schema =
      action === 'select' ? enterpriseCatalogSelectSchema : enterpriseCatalogRefreshSchema
    const parsed = schema.safeParse(input, { jitless: true })
    if (!parsed.success) return { ok: false, code: 'INVALID_REQUEST' }
    try {
      const result = enterpriseCatalogResultSchema.safeParse(
        await invoke(enterpriseCatalogChannels[action], parsed.data),
        { jitless: true }
      )
      return result.success ? result.data : { ok: false, code: 'CATALOG_UNAVAILABLE' }
    } catch {
      return { ok: false, code: 'CATALOG_UNAVAILABLE' }
    }
  }
  return {
    refresh: (input) => request('refresh', input),
    select: (input) => request('select', input)
  }
}

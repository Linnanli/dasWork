import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  enterpriseCatalogSchema,
  enterpriseCatalogSelectSchema,
  enterpriseCatalogRefreshSchema,
  type EnterpriseCatalogResult,
  type EnterpriseCatalogSelection,
  type NativeSessionModelSelection
} from './ModelCatalogContracts'
import { normalizeBackendBaseUrl } from '../auth/AuthService'
import type { PrivateSession } from '../auth/SessionStore'
import type { DesktopGenerationInput } from '../taskExecution/DesktopGenerationProof'
import type { CodexModelList } from '../../shared/codexIpcApi'

class CatalogError extends Error {
  constructor(readonly code: Extract<EnterpriseCatalogResult, { ok: false }>['code']) {
    super(code)
  }
}
/** Main owns credentials and selection. Refresh is a read, never native reconfiguration or dispatch. */
export class ModelCatalogService {
  private session?: PrivateSession
  private controller?: AbortController
  private selected?: { id: string; digest: string }
  private displayedCatalog?: Extract<EnterpriseCatalogResult, { ok: true }>['catalog']
  private queue: Promise<unknown> = Promise.resolve()
  private closed = false
  constructor(
    private readonly options: {
      allowLoopback: boolean
      verifySession(): Promise<boolean>
      fetch?: typeof fetch
    }
  ) {}
  updateSession(session: PrivateSession | null): void {
    if (
      !this.closed &&
      session?.purpose === 'NORMAL' &&
      session.user.state === 'ACTIVE' &&
      this.session?.sessionRef === session.sessionRef &&
      this.session.token === session.token &&
      this.session.enterpriseId === session.enterpriseId &&
      this.session.user.id === session.user.id &&
      this.session.expiresAt === session.expiresAt
    )
      return
    this.controller?.abort()
    this.selected = undefined
    this.displayedCatalog = undefined
    this.session =
      !this.closed &&
      session?.purpose === 'NORMAL' &&
      session.user.state === 'ACTIVE' &&
      Date.parse(session.expiresAt) > Date.now()
        ? { ...session, user: { ...session.user } }
        : undefined
    this.controller = this.session ? new AbortController() : undefined
  }
  execute(action: 'refresh' | 'select', input: unknown): Promise<EnterpriseCatalogResult> {
    const session = this.session,
      caller = this.controller?.signal
    const result = this.queue.then(async (): Promise<EnterpriseCatalogResult> => {
      try {
        const parsed = (
          action === 'select' ? enterpriseCatalogSelectSchema : enterpriseCatalogRefreshSchema
        ).safeParse(input)
        if (!parsed.success) throw new CatalogError('INVALID_REQUEST')
        if (!session || !caller) throw new CatalogError('AUTH_UNAVAILABLE')
        this.requireCurrent(session, caller)
        if (!(await this.options.verifySession())) throw new CatalogError('AUTH_UNAVAILABLE')
        this.requireCurrent(session, caller)
        const catalog = enterpriseCatalogSchema.parse(await this.read(session, caller))
        this.requireCurrent(session, caller)
        if (catalog.enterpriseId !== session.enterpriseId)
          throw new CatalogError('CATALOG_UNAVAILABLE')
        let selection: 'UNSELECTED' | 'SELECTED' | 'MODEL_RESELECT_REQUIRED' = this.selected
          ? 'SELECTED'
          : 'UNSELECTED'
        if (
          this.selected &&
          !catalog.models.some(
            (model) =>
              model.id === this.selected!.id && model.capabilityDigest === this.selected!.digest
          )
        ) {
          this.selected = undefined
          selection = 'MODEL_RESELECT_REQUIRED'
        }
        if (action === 'select') {
          const choice = parsed.data as EnterpriseCatalogSelection
          const model = catalog.models.find((model) => model.id === choice.modelId)
          if (
            !model ||
            choice.policyEpoch !== catalog.policyEpoch ||
            choice.catalogVersion !== catalog.catalogVersion ||
            choice.capabilityDigest !== model.capabilityDigest
          ) {
            this.selected = undefined
            selection = 'MODEL_RESELECT_REQUIRED'
          } else {
            this.selected = { id: model.id, digest: model.capabilityDigest }
            selection = 'SELECTED'
          }
        }
        this.requireCurrent(session, caller)
        return { ok: true, catalog, selectedModelId: this.selected?.id ?? null, selection }
      } catch (error) {
        // A failed current-state read cannot retain a usable local model choice.
        if (this.session === session) this.selected = undefined
        if (session && caller && (this.session !== session || caller.aborted))
          return { ok: false, code: 'AUTH_CHANGED' }
        return {
          ok: false,
          code: error instanceof CatalogError ? error.code : 'CATALOG_UNAVAILABLE'
        }
      }
    })
    this.queue = result.catch(() => undefined)
    return result
  }
  async shutdown(): Promise<void> {
    this.closed = true
    this.updateSession(null)
    await this.queue
  }
  /** The original workbench selector receives display data only, with no implicit default. */
  async listModels(): Promise<CodexModelList> {
    const session = this.session
    const result = await this.execute('refresh', { requestId: randomUUID() })
    if (this.session !== session)
      return { models: [], unavailableReason: '会话已变化，请重新核验账户。' }
    this.displayedCatalog = result.ok ? result.catalog : undefined
    if (!result.ok)
      return { models: [], unavailableReason: '模型目录暂时无法核验，请刷新模型目录后重试。' }
    return {
      models: result.catalog.models.map((model) => ({
        id: model.id,
        displayName: model.displayName,
        inputModalities: model.capabilities.inputTypes.map((type) => type.toLowerCase()),
        isDefault: false
      })),
      ...(result.selectedModelId ? { selectedModelId: result.selectedModelId } : {}),
      ...(result.selection === 'MODEL_RESELECT_REQUIRED'
        ? { unavailableReason: '原模型已不可用或配置已变更，请重新选择。' }
        : {})
    }
  }

  async setSelectedModel(modelId: string): Promise<{ selectedModelId: string }> {
    const session = this.session
    const catalog = this.displayedCatalog
    const model = catalog?.models.find((candidate) => candidate.id === modelId)
    if (!catalog || !model) throw new Error('请先刷新模型目录，再选择获准模型。')
    const result = await this.execute('select', {
      requestId: randomUUID(),
      modelId,
      policyEpoch: catalog.policyEpoch,
      catalogVersion: catalog.catalogVersion,
      capabilityDigest: model.capabilityDigest
    })
    if (
      this.session !== session ||
      !result.ok ||
      result.selection !== 'SELECTED' ||
      result.selectedModelId !== modelId
    ) {
      this.displayedCatalog = undefined
      throw new Error('模型授权或配置已变化，请刷新模型目录后重新选择。')
    }
    return { selectedModelId: modelId }
  }

  /** A caller-supplied ID never replaces Main's current, freshly verified selection. */
  async requireSelectedModel(modelId?: string): Promise<string> {
    const session = this.session
    const selection = await this.currentGenerationSelection()
    if (
      this.session !== session ||
      !selection ||
      (modelId !== undefined && modelId !== selection.modelId)
    )
      throw new Error('请先选择当前账户获准使用的模型。')
    return selection.modelId
  }
  /** Main-only explicit choice from a fresh catalog. Empty means no model selection, never an inferred default. */
  async currentGenerationSelection(): Promise<
    NativeSessionModelSelection | DesktopGenerationInput['selection']
  > {
    const result = await this.execute('refresh', { requestId: randomUUID() })
    if (!result.ok) throw new Error('Current catalog unavailable')
    const model = result.catalog.models.find((item) => item.id === result.selectedModelId)
    return model
      ? {
          schemaVersion: 2,
          modelId: model.id,
          revision: model.revision,
          configurationCommandId: model.configurationCommandId,
          route: model.route,
          ...(model.nativeGroup ? { nativeGroup: model.nativeGroup } : {}),
          policyEpoch: result.catalog.policyEpoch,
          catalogVersion: result.catalog.catalogVersion,
          capabilityDigest: model.capabilityDigest
        }
      : null
  }
  private requireCurrent(session: PrivateSession, signal: AbortSignal): void {
    if (
      this.closed ||
      this.session !== session ||
      signal.aborted ||
      Date.parse(session.expiresAt) <= Date.now()
    )
      throw new CatalogError('AUTH_CHANGED')
  }
  private async read(session: PrivateSession, caller: AbortSignal): Promise<unknown> {
    const base = normalizeBackendBaseUrl(session.baseUrl, this.options.allowLoopback)
    const response = await (this.options.fetch ?? fetch)(`${base}/desktop/ai/models`, {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      headers: { Authorization: `Bearer ${session.token}` },
      signal: AbortSignal.any([caller, AbortSignal.timeout(20_000)])
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new CatalogError('CATALOG_UNAVAILABLE')
    }
    const reader = response.body?.getReader()
    if (!reader) throw new CatalogError('CATALOG_UNAVAILABLE')
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      for (;;) {
        const part = await reader.read()
        if (part.done) break
        size += part.value.length
        if (size > 4 * 1024 * 1024) throw new CatalogError('CATALOG_UNAVAILABLE')
        chunks.push(part.value)
      }
    } finally {
      await reader.cancel().catch(() => undefined)
    }
    return z
      .object({ code: z.literal(200), msg: z.string(), data: z.unknown() })
      .strict()
      .parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))))
      .data
  }
}

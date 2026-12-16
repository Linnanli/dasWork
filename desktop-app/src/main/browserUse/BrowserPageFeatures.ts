import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WebContents } from 'electron'
import { z } from 'zod'
import {
  BrowserOperationError,
  checkCaptureRoots,
  safeForCapture
} from '../../../vendors/browser-use'
import {
  browserFeatureEnabled,
  type BrowserFeaturePolicy,
  type FeatureRequest
} from './BrowserFeaturePolicy'
import { BrowserDiagnostics, diagnosticAction } from './BrowserDiagnostics'
import { BrowserWebMcp, webMcpAction } from './BrowserWebMcp'
import { exportPageContent, pageContentExportAction } from './pageContentExport'
import {
  inventoryOf,
  pageAssetsExpression,
  retryAsset,
  svgFunction,
  type Inventory,
  type InventoryFile,
  type PageAsset
} from './pageAssetInventory'

const size = z.number().int().positive()
const fileKind = z.enum(['font', 'image', 'stylesheet', 'video'])
export const browserPageFeatureAction = z.union([
  ...diagnosticAction.options,
  ...webMcpAction.options,
  ...pageContentExportAction.options,
  z.strictObject({
    action: z.literal('viewport'),
    method: z.literal('set'),
    width: size,
    height: size
  }),
  z.strictObject({ action: z.literal('viewport'), method: z.literal('reset') }),
  z.strictObject({ action: z.literal('pageAssets'), method: z.literal('list') }),
  z.strictObject({
    action: z.literal('pageAssets'),
    method: z.literal('bundle'),
    inventoryId: z.uuid(),
    assetIds: z
      .array(z.string().regex(/^[0-9a-f]{16}$/))
      .max(1024)
      .optional(),
    kinds: z.array(fileKind).optional()
  })
])
export type BrowserPageFeatureAction = z.infer<typeof browserPageFeatureAction>

// Dynamic tools are a creation-time snapshot. Never publish a disabled method
// or accept an unadvertised argument. Main still rechecks at invocation.
export function publishedPageFeatures(
  env: NodeJS.ProcessEnv,
  build: string | undefined
): z.ZodType<BrowserPageFeatureAction> {
  return z.union(
    browserPageFeatureAction.options.filter((schema) => {
      const id = schema.shape.action.value
      return (id !== 'webmcp' && id !== 'cdp') || browserFeatureEnabled(id, env, build)
    })
  )
}
type Bundle = Extract<BrowserPageFeatureAction, { method: 'bundle' }>
type Send = <T>(command: string, params?: object) => Promise<T>
type Resource = { url: string; type: string; mimeType: string; contentSize?: number }
type Tree = { frameTree: { frame: { id: string; loaderId: string }; resources: Resource[] } }
type Evaluation<T> = { result: { value?: T } }
type Exported = PageAsset & { contentType: string; path: string }
type Failed = Omit<PageAsset, 'kind'> & { contentType: string | null; reason: string }

// Never derive a filename from an untrusted URL or let a fetch/XHR response
// masquerade as a downloadable image by appending a filename extension.
const formats: Record<
  z.infer<typeof fileKind>,
  { type: string; extensions: Record<string, string> }
> = {
  image: {
    type: 'Image',
    extensions: {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/gif': 'gif',
      'image/webp': 'webp',
      'image/avif': 'avif',
      'image/svg+xml': 'svg',
      'image/x-icon': 'ico',
      'image/vnd.microsoft.icon': 'ico'
    }
  },
  stylesheet: { type: 'Stylesheet', extensions: { 'text/css': 'css' } },
  font: {
    type: 'Font',
    extensions: {
      'font/woff': 'woff',
      'font/woff2': 'woff2',
      'font/ttf': 'ttf',
      'font/otf': 'otf',
      'application/font-woff': 'woff',
      'application/font-woff2': 'woff2',
      'application/x-font-ttf': 'ttf',
      'application/x-font-opentype': 'otf'
    }
  },
  video: {
    type: 'Media',
    extensions: { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' }
  }
}

type Selected = InventoryFile & { kind: z.infer<typeof fileKind> }
function selectAssets(inventory: Inventory, op: Bundle): Selected[] {
  const ids = op.assetIds ? new Set(op.assetIds) : inventory.files.keys()
  const selected: Selected[] = []
  for (const id of ids) {
    const file = inventory.files.get(id)
    if (!file) throw new BrowserOperationError('unknown_asset: use an id from this inventory.')
    const kind = file.asset.kind
    if (op.kinds && !op.kinds.some((k) => k === kind)) continue
    if (kind === 'script' || kind === 'other') {
      if (op.assetIds)
        throw new BrowserOperationError('unsupported_asset: select file assets only.')
      continue
    }
    selected.push({ ...file, kind })
  }
  if (!selected.length)
    throw new BrowserOperationError('no_assets: selection matched no file assets.')
  return selected
}

async function bundle(
  selected: Selected[],
  { frame, resources }: Tree['frameTree'],
  executionContextId: number,
  send: Send,
  check: () => void,
  approveRetry: (url: string) => Promise<void>
): Promise<string> {
  const started = performance.now()
  const loaded = new Map(resources.map((resource) => [resource.url, resource]))
  const assets: Exported[] = []
  const failures: Failed[] = []
  let remaining = 64 * 1024 * 1024
  let directoryPath: string | undefined
  try {
    directoryPath = await mkdtemp(join(tmpdir(), 'daswork-browser-assets-'))
    const manifestPath = join(directoryPath, 'manifest.json')
    for (const { asset, kind, markup, resource, allowRetry } of selected) {
      check()
      const { id, url, name } = asset
      const cached = resource ? loaded.get(resource) : undefined
      let contentType = markup
        ? 'image/svg+xml'
        : cached?.mimeType.split(';')[0].trim().toLowerCase()
      const fail = (reason: string): void => {
        failures.push({ id, url, name, reason, contentType: contentType ?? null })
      }
      const format = formats[kind]
      if (cached && cached.type !== format.type) {
        fail('resource_unavailable')
        continue
      }
      if (contentType && !Object.hasOwn(format.extensions, contentType)) {
        fail('content_type_mismatch')
        continue
      }
      if ((cached?.contentSize ?? 0) > remaining) {
        fail('size_limit')
        continue
      }
      let bytes = markup ? Buffer.from(markup) : undefined
      if (cached) {
        try {
          const data = await send<{ content: string; base64Encoded: boolean }>(
            'Page.getResourceContent',
            { frameId: frame.id, url: resource }
          )
          bytes = Buffer.from(data.content, data.base64Encoded ? 'base64' : 'utf8')
        } catch (error) {
          check()
          if (error instanceof BrowserOperationError) throw error
          // Chromium no longer retains the body. Only observed GET file loads
          // may use the explicitly authorized fallback below.
        }
      }
      if (!bytes?.length && resource && allowRetry) {
        await approveRetry(resource)
        try {
          const response = await send<Evaluation<Awaited<ReturnType<typeof retryAsset>>>>(
            'Runtime.callFunctionOn',
            {
              executionContextId,
              functionDeclaration: retryAsset.toString(),
              arguments: [{ value: resource }, { value: remaining }],
              awaitPromise: true,
              returnByValue: true
            }
          )
          const value = response.result.value
          if (!value || 'failure' in value) {
            fail(value?.failure ?? 'resource_unavailable')
            continue
          }
          contentType = value.contentType
          bytes = Buffer.from(value.base64, 'base64')
        } catch (error) {
          check()
          if (error instanceof BrowserOperationError) throw error
          fail('resource_unavailable')
          continue
        }
      }
      if (!bytes?.length) {
        fail('resource_unavailable')
        continue
      }
      if (!contentType || !Object.hasOwn(format.extensions, contentType)) {
        fail('content_type_mismatch')
        continue
      }
      const extension = format.extensions[contentType]
      if (!markup) {
        try {
          // A signed URL hidden from the inventory must not be reintroduced
          // through a stylesheet that embeds it.
          if (
            extension === 'css' &&
            /[?&](?:code|[\w-]*(?:token|password|signature|credential|api[_-]?key))=/i.test(
              bytes.toString('utf8')
            )
          ) {
            fail('sensitive_stylesheet')
            continue
          }
          if (extension === 'svg') {
            const { result } = await send<Evaluation<{ markup: string }>>(
              'Runtime.callFunctionOn',
              {
                executionContextId,
                functionDeclaration: svgFunction,
                arguments: [{ value: bytes.toString('utf8') }],
                returnByValue: true
              }
            )
            if (!result.value) {
              fail('unsupported_svg')
              continue
            }
            bytes = Buffer.from(result.value.markup)
          }
        } catch (error) {
          check()
          if (error instanceof BrowserOperationError) throw error
          fail('resource_unavailable')
          continue
        }
      }
      if (bytes.length > remaining) {
        fail('size_limit')
        continue
      }
      const path = join(directoryPath, id + '.' + extension)
      await writeFile(path, bytes, { flag: 'wx', mode: 0o600 })
      remaining -= bytes.length
      assets.push({ ...asset, contentType, path })
    }
    check()
    await writeFile(manifestPath, JSON.stringify({ assets, failures }, null, 2), {
      flag: 'wx',
      mode: 0o600
    })
    check()
    return JSON.stringify({
      assets,
      directoryPath,
      failures,
      manifestPath,
      summary: {
        downloadedCount: assets.length,
        elapsedMs: performance.now() - started,
        failedCount: failures.length,
        requestedCount: selected.length
      }
    })
  } catch (error) {
    if (directoryPath) await rm(directoryPath, { recursive: true, force: true })
    if (error instanceof BrowserOperationError) throw error
    throw new BrowserOperationError('artifact_unavailable: cannot save temporary page assets.')
  }
}

/** One controlled tab. Completed temporary artifacts remain usable after release. */
export class BrowserPageFeatures {
  private readonly inventories = new Map<string, Inventory>()
  private readonly stop = new AbortController()
  private readonly tools = new BrowserWebMcp()
  private readonly diagnostics = new BrowserDiagnostics()
  private document = new AbortController()
  private viewport?: WebContents

  constructor(
    private readonly policy?: BrowserFeaturePolicy,
    private readonly allowed?: (url: string) => boolean
  ) {}

  releaseDiagnostics(): void {
    this.diagnostics.release()
  }

  resetDocument(): void {
    this.document.abort()
    this.document = new AbortController()
    this.inventories.clear()
    this.tools.clear()
    this.diagnostics.reset()
  }

  get hasViewport(): boolean {
    return !!this.viewport
  }

  private resetViewport(): void {
    if (this.viewport && !this.viewport.isDestroyed()) this.viewport.disableDeviceEmulation()
    this.viewport = undefined
  }

  dispose(): void {
    this.stop.abort()
    this.resetDocument()
    try {
      this.resetViewport()
    } catch {
      // A renderer exiting during cleanup must not prevent tab release.
      console.warn('viewport_unavailable: reset on tab release')
    }
  }

  async execute(
    op: BrowserPageFeatureAction,
    current: () => WebContents,
    signal: AbortSignal
  ): Promise<string> {
    const document = this.document.signal
    const active = AbortSignal.any([signal, this.stop.signal, document, AbortSignal.timeout(30000)])
    if (active.aborted) throw new BrowserOperationError('cancelled')
    const contents = current()
    if (op.action !== 'cdp') this.releaseDiagnostics()
    if (op.action === 'viewport') {
      try {
        if (op.method === 'reset') this.resetViewport()
        else {
          // Persist across the per-operation debugger detach, without resizing
          // the user's workbench window or changing mobile emulation.
          const viewSize = {
            width: Math.min(4096, Math.max(240, op.width)),
            height: Math.min(4096, Math.max(160, op.height))
          }
          contents.enableDeviceEmulation({
            screenPosition: 'desktop',
            screenSize: viewSize,
            viewSize,
            viewPosition: { x: 0, y: 0 },
            deviceScaleFactor: 1,
            scale: 1
          })
          this.viewport = contents
        }
        return '{}'
      } catch {
        throw new BrowserOperationError('viewport_unavailable: ' + op.method)
      }
    }

    const pageUrl = contents.getURL()
    const cdp = contents.debugger
    let attachment: 'pending' | 'owned' | 'lost' = this.diagnostics.owns(contents)
      ? 'owned'
      : 'pending'
    const detached = (): void => {
      attachment = 'lost'
    }
    let observing = false
    let checkpoint = 'attach'
    const check = (): void => {
      if (document.aborted && !this.stop.signal.aborted)
        throw new BrowserOperationError('document_changed')
      if (active.aborted)
        throw new BrowserOperationError(
          signal.aborted || this.stop.signal.aborted ? 'cancelled' : 'browser_timeout: ' + op.action
        )
      if (current() !== contents || contents.getURL() !== pageUrl)
        throw new BrowserOperationError('document_changed')
      if (this.allowed && !this.allowed(pageUrl))
        throw new BrowserOperationError('navigation_denied')
      if (op.action === 'webmcp' || op.action === 'cdp') {
        if (!this.allowed || !this.policy?.enabled(op.action) || !/^https?:\/\//.test(pageUrl))
          throw new BrowserOperationError('capability_unavailable: ' + op.action)
      }
      if (attachment === 'lost')
        throw new BrowserOperationError('browser_unavailable: debugger detached.')
    }
    const approve = async (request: FeatureRequest): Promise<void> => {
      check()
      checkpoint = 'approval'
      const approved = await this.policy?.confirm(request, active)
      check()
      if (!approved) throw new BrowserOperationError('permission_denied: ' + request.action)
    }
    const send: Send = async <T>(method: string, params?: object): Promise<T> => {
      check()
      checkpoint = method
      const { promise: interrupted, reject } = Promise.withResolvers<never>()
      const interrupt = (): void => reject(active.reason)
      active.addEventListener('abort', interrupt, { once: true })
      try {
        const value = await Promise.race([cdp.sendCommand(method, params), interrupted])
        check()
        return value as T
      } finally {
        active.removeEventListener('abort', interrupt)
      }
    }
    try {
      if (attachment === 'owned') cdp.once('detach', detached)
      check()
      if (op.action === 'cdp')
        await approve({
          action: 'cdp',
          origin: new URL(pageUrl).origin,
          command: op.method === 'send' ? op.command : op.method
        })
      if (attachment === 'pending') {
        if (cdp.isAttached())
          throw new BrowserOperationError('browser_unavailable: debugger in use.')
        cdp.attach('1.3')
        attachment = 'owned'
        cdp.once('detach', detached)
      }
      await send('Page.enable')
      const { frameTree } = await send<Tree>(
        op.action === 'pageAssets' && op.method === 'bundle'
          ? 'Page.getResourceTree'
          : 'Page.getFrameTree'
      )
      const { id: frameId, loaderId } = frameTree.frame
      const { executionContextId } = await send<{ executionContextId: number }>(
        'Page.createIsolatedWorld',
        {
          frameId,
          worldName: 'daswork-browser-use'
        }
      )
      const evaluate = async <T>(expression: string): Promise<T | undefined> => {
        const { result } = await send<Evaluation<T>>('Runtime.evaluate', {
          expression,
          contextId: executionContextId,
          returnByValue: true
        })
        return result.value
      }
      const requireReadablePage = async (): Promise<void> => {
        if ((await evaluate(safeForCapture)) !== true)
          throw new BrowserOperationError('user_required: cannot read content on this page.')
        await checkCaptureRoots(send, executionContextId)
      }
      const approveOnPage = async (request: FeatureRequest): Promise<void> => {
        await approve(request)
        await requireReadablePage()
      }
      await requireReadablePage()
      if (op.action === 'cdp') {
        if (op.method === 'send') {
          if (op.command === 'Performance.getMetrics') await send('Performance.enable')
          const result = await send(op.command)
          if (op.command === 'Memory.getDOMCounters') {
            const count = z.int().nonnegative()
            return JSON.stringify(
              z.object({ documents: count, nodes: count, jsEventListeners: count }).parse(result)
            )
          }
          return JSON.stringify(result)
        }
        this.diagnostics.listen(contents)
        const result = await this.diagnostics.read(op, active)
        check()
        observing = true
        return result
      }
      if (op.action === 'webmcp')
        return await this.tools.execute(op, pageUrl, loaderId, send, approveOnPage)
      if (op.action !== 'pageAssets') {
        const evaluatePlayer = async (expression: string): Promise<unknown> => {
          const { result } = await send<Evaluation<unknown>>('Runtime.evaluate', {
            expression,
            awaitPromise: true,
            returnByValue: true
          })
          return result.value
        }
        return await exportPageContent(op, contents, evaluatePlayer, check, active)
      }
      if (op.method === 'list') {
        const observed = await evaluate<Parameters<typeof inventoryOf>[0]>(pageAssetsExpression)
        if (!observed) throw new BrowserOperationError('assets_unavailable: inventory.')
        const { id, output, inventory } = inventoryOf(observed, pageUrl, loaderId)
        const oldest = this.inventories.keys().next().value
        if (oldest && this.inventories.size >= 8) this.inventories.delete(oldest)
        this.inventories.set(id, inventory)
        return output
      }
      const inventory = this.inventories.get(op.inventoryId)
      if (!inventory || inventory.pageUrl !== pageUrl || inventory.loaderId !== loaderId)
        throw new BrowserOperationError('stale_inventory: list assets again on this tab.')
      const files = selectAssets(inventory, op)
      const origin = new URL(pageUrl).origin
      await approveOnPage({ action: 'pageAssets', origin })
      const approved = new Set([origin])
      const approveRetry = async (url: string): Promise<void> => {
        const resourceOrigin = new URL(url).origin
        if (!approved.has(resourceOrigin)) {
          if (!this.allowed?.(url))
            throw new BrowserOperationError('navigation_denied: resource origin')
          await approveOnPage({ action: 'pageAssets', origin, resourceOrigin })
          approved.add(resourceOrigin)
        }
        if (resourceOrigin !== origin && !this.allowed?.(url))
          throw new BrowserOperationError('navigation_denied: resource origin')
      }
      return await bundle(files, frameTree, executionContextId, send, check, approveRetry)
    } catch (error) {
      if (error instanceof BrowserOperationError) throw error
      check()
      if (op.action === 'webmcp' || op.action === 'cdp')
        throw new BrowserOperationError(op.action + '_unavailable: ' + checkpoint)
      throw new BrowserOperationError(
        (op.action === 'pageAssets' ? 'assets_unavailable: ' : 'export_unavailable: ') + checkpoint
      )
    } finally {
      cdp.off('detach', detached)
      if (attachment === 'owned' && !observing) {
        if (this.diagnostics.owns(contents)) this.releaseDiagnostics()
        else if (!contents.isDestroyed() && cdp.isAttached()) cdp.detach()
      }
    }
  }
}

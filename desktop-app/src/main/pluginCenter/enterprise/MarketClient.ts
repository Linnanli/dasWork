import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { normalizeEnterpriseSiteUrl } from '../../auth/desktopSiteConnection.mjs'
import type { PrivateSession } from '../../auth/SessionStore'
import {
  MARKET_TAG_MAX_COUNT,
  marketDisplay,
  marketHash,
  marketSkillNames,
  marketSummary,
  marketTag,
  type MarketListInput,
  type MarketTarget
} from '../../../shared/enterpriseMarketApi'

export class MarketError extends Error {}
export const revision = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,18})$/u)
  .refine((value) => BigInt(value) <= BigInt('9223372036854775807'))
// Historical keywords are display metadata. Keep the release and identity fields strict.
const row = marketSummary
  .extend({
    iconRef: marketHash.optional(),
    tags: z
      .array(marketTag.catch(''))
      .catch([])
      .transform((tags) => tags.filter(Boolean).slice(0, MARKET_TAG_MAX_COUNT))
  })
  .strip()
const release = row.extend({
  screenshotRef: marketHash.optional(),
  releaseRef: marketHash,
  installationPaused: z.boolean().optional(),
  sourceSha256: marketHash,
  revocationRevision: revision,
  packageVersion: z.string().max(100).optional(),
  skills: marketSkillNames,
  display: marketDisplay.optional().catch(undefined)
})
export type Release = z.infer<typeof release>
export type Row = z.infer<typeof row>
const page = z.object({
  items: z.array(row).max(20),
  total: z.number().int().nonnegative(),
  more: z.boolean()
})
type Media = { itemId: string; name: string; slot: 'icon' | 'screenshot'; ref: string }
const errors: Record<number, string> = {
  400: '市场查询条件无效，请修改后重试。',
  401: '登录已过期，请重新登录。',
  403: '当前会话无权访问企业市场。',
  404: '该条目已下架或暂不可用。',
  409: '发布内容已变化，请重新打开详情。'
}
const unavailable = (): MarketError => new MarketError('暂时无法连接企业市场，请稍后重试。')
const MiB = 1024 * 1024
const json = (bytes: Buffer): unknown => {
  const body = z
    .object({ code: z.literal(200), data: z.unknown() })
    .parse(JSON.parse(bytes.toString('utf8')))
  return body.data
}

// Only opaque, account-scoped app: references cross the bridge. Images are
// reauthorized on each fetch and never written into renderer-accessible files.
export class MarketClient {
  private readonly media = new Map<string, Media>()
  private generation = 0
  constructor(
    private readonly options: {
      session: PrivateSession
      allowLoopback: boolean
      signal: AbortSignal
      request?: typeof fetch
    }
  ) {
    options.signal.addEventListener('abort', () => this.invalidate(), { once: true })
  }

  private async get(
    path: string,
    params: Record<string, string>,
    type: string,
    max: number,
    signal?: AbortSignal
  ): Promise<{ bytes: Buffer; headers: Headers }> {
    const { session, allowLoopback } = this.options
    const base = normalizeEnterpriseSiteUrl(session.baseUrl, allowLoopback)
    if (session.purpose !== 'NORMAL' || Date.parse(session.expiresAt) <= Date.now())
      throw new MarketError(errors[401])
    const combined = AbortSignal.any([
      this.options.signal,
      AbortSignal.timeout(30000),
      ...(signal ? [signal] : [])
    ])
    const url = base + '/desktop/ai/skills-hub/market' + path + '?' + new URLSearchParams(params)
    const response = await (this.options.request ?? fetch)(url, {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      signal: combined,
      cache: 'no-store',
      headers: { Authorization: 'Bearer ' + session.token, Accept: type }
    }).catch(() => {
      throw unavailable()
    })
    const reader = response.body?.getReader()
    try {
      if (response.status !== 200)
        throw new MarketError(errors[response.status] ?? unavailable().message)
      if (
        !reader ||
        response.headers.get('Content-Type')?.split(';')[0] !== type ||
        Number(response.headers.get('Content-Length')) > max
      )
        throw unavailable()
      const chunks: Uint8Array[] = []
      let size = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if ((size += value.length) > max) throw unavailable()
        chunks.push(value)
      }
      combined.throwIfAborted()
      return { bytes: Buffer.concat(chunks), headers: response.headers }
    } finally {
      await reader?.cancel().catch(() => undefined)
    }
  }

  async list(input: MarketListInput, signal?: AbortSignal): Promise<z.infer<typeof page>> {
    const { type, query, tag, sort, order } = input
    const generation = this.generation
    const { bytes } = await this.get(
      '',
      { type, query, tag, sort, order, page: String(input.page), size: '20' },
      'application/json',
      MiB,
      signal
    )
    const result = page.parse(json(bytes))
    if (generation !== this.generation || result.items.some((item) => item.type !== type))
      throw new MarketError(errors[409])
    return result
  }

  async detail(target: MarketTarget, signal?: AbortSignal): Promise<Release> {
    const generation = this.generation
    const { bytes } = await this.get(
      '/' + target.name,
      { itemId: target.itemId },
      'application/json',
      MiB,
      signal
    )
    const data = release.parse(json(bytes))
    if (
      generation !== this.generation ||
      data.itemId !== target.itemId ||
      data.type !== target.type ||
      data.name !== target.name
    )
      throw new MarketError(errors[409])
    return data
  }

  async download(
    release: Release,
    signal?: AbortSignal
  ): Promise<{ bytes: Buffer; downloadSha256: string }> {
    const { itemId, version, releaseRef } = release
    const { bytes, headers } = await this.get(
      '/' + release.name + '/download',
      { itemId, version, releaseRef },
      'application/zip',
      10 * MiB,
      signal
    )
    const downloadSha256 = createHash('sha256').update(bytes).digest('hex')
    if (
      headers.get('X-DasWork-Release') !== releaseRef ||
      headers.get('X-DasWork-Sha256') !== downloadSha256 ||
      (release.type === 'PLUGIN' && downloadSha256 !== release.sourceSha256)
    )
      throw new MarketError('安装包与已审批的版本不一致，请刷新后重试。')
    return { bytes, downloadSha256 }
  }

  invalidate(itemId?: string): void {
    this.generation++
    for (const [key, ref] of this.media)
      if (!itemId || ref.itemId === itemId) this.media.delete(key)
  }

  image(item: Row & { screenshotRef?: string }, slot: Media['slot']): string | undefined {
    const ref = slot === 'icon' ? item.iconRef : item.screenshotRef
    if (!ref || this.options.signal.aborted) return
    const { itemId, name } = item
    for (const [url, prior] of this.media) {
      if (prior.itemId === itemId && prior.slot === slot && prior.ref === ref) return url
    }
    const key = 'app://fs/@hub/' + randomUUID() + '.png'
    this.media.set(key, { itemId, name, slot, ref })
    if (this.media.size > 512) this.media.delete(this.media.keys().next().value!)
    return key
  }

  async serve(url: string): Promise<Response> {
    const media = this.media.get(url)
    if (media) {
      const { itemId, name, slot, ref } = media
      try {
        const { bytes } = await this.get(
          '/' + name + '/media/' + slot,
          { itemId, releaseRef: ref },
          'image/png',
          2 * MiB
        )
        if (
          this.media.get(url) === media &&
          bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
        )
          return new Response(new Uint8Array(bytes), {
            headers: {
              'Content-Type': 'image/png',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff'
            }
          })
      } catch {
        /* Optional assets fall back to the default icon. */
      }
    }
    return new Response(null, { status: 404 })
  }
}

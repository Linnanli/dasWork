import { createHash, randomUUID } from 'node:crypto'
import { describe, it, expect, vi } from 'vitest'
import type { PrivateSession } from '../../auth/SessionStore'
import { marketDetailResult, marketListInput } from '../../../shared/enterpriseMarketApi'
import { MarketClient, type Release } from './MarketClient'

const digest = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
const zip = new Uint8Array([80, 75, 3, 4])
const hash = digest(zip)
const listed: Release = {
  itemId: 'one',
  name: 'reports',
  version: '1.0.0',
  type: 'PLUGIN',
  sourceSha256: hash,
  releaseRef: '1'.repeat(64),
  iconRef: hash,
  tags: [],
  revocationRevision: '0'
}
const query = {
  version: 1,
  type: 'PLUGIN',
  query: '',
  page: 1,
  sort: 'name',
  order: 'asc',
  tag: '',
  installed: false
} as const
function fixture(): {
  client: MarketClient
  request: ReturnType<typeof vi.fn<typeof fetch>>
  abort: AbortController
  session: PrivateSession
} {
  const request = vi.fn<typeof fetch>()
  const abort = new AbortController()
  const session = {
    baseUrl: 'https://test.example.invalid/api',
    purpose: 'NORMAL',
    token: randomUUID(),
    expiresAt: new Date(Date.now() + 60000).toISOString()
  } as PrivateSession
  const client = new MarketClient({ session, request, signal: abort.signal, allowLoopback: false })
  return { client, request, abort, session }
}
const download = (sha = hash, ref = listed.releaseRef): Response =>
  new Response(zip, {
    headers: {
      'content-type': 'application/zip',
      'X-DasWork-Sha256': sha,
      'X-DasWork-Release': ref
    }
  })
const png = (): Response =>
  new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), {
    headers: { 'content-type': 'image/png' }
  })
describe('enterprise desktop HTTP client', () => {
  it('keeps valid tags searchable and drops only malformed display tags', async () => {
    const { client, request } = fixture()
    const tag = 'x'.repeat(512)
    const items = [
      { ...listed, tags: ['reports'] },
      { ...listed, itemId: 'two', tags: ['x'.repeat(257), tag, tag + 'y', null, 'books'] }
    ]
    request.mockResolvedValueOnce(
      Response.json({ code: 200, data: { items, total: 2, more: false } })
    )
    const result = await client.list(marketListInput.parse({ ...query, tag }))
    expect(result.items.map((item) => item.tags)).toEqual([
      ['reports'],
      ['x'.repeat(257), tag, 'books']
    ])
    expect(new URL(String(request.mock.calls[0][0])).searchParams.get('tag')).toBe(tag)
    expect(marketListInput.safeParse({ ...query, tag: tag + 'y' }).success).toBe(false)

    request.mockResolvedValueOnce(
      Response.json({ code: 200, data: { ...listed, tags: ['ok', tag + 'y'], sourceSha256: '' } })
    )
    await expect(client.detail(listed)).rejects.toThrow()
  })

  it('keeps valid Unicode skill names through the detail IPC contract and skips malformed entries', async () => {
    const { client, request } = fixture()
    const nested = Array(11).fill('𠮷'.repeat(50)).join('/')
    const skills = [nested, null, 'x'.repeat(1025), 'notes']
    request.mockResolvedValueOnce(Response.json({ code: 200, data: { ...listed, skills } }))
    const detail = await client.detail(listed)
    expect(detail.skills).toEqual([nested, 'notes'])
    const result = marketDetailResult.parse({
      ok: true,
      item: {
        name: detail.name,
        itemId: detail.itemId,
        version: detail.version,
        type: detail.type,
        tags: detail.tags,
        releaseRef: detail.releaseRef,
        skills: detail.skills
      }
    })
    expect(result).toMatchObject({ item: { skills: [nested, 'notes'] } })
  })

  it('preserves valid Unicode authors and isolates malformed optional metadata in lists and details', async () => {
    const { client, request } = fixture()
    const author = '𠮷'.repeat(160)
    const valid = { ...listed, author, category: author }
    const malformed = { ...listed, itemId: 'two', author: {}, category: 'x'.repeat(600) }
    request.mockResolvedValueOnce(
      Response.json({ code: 200, data: { items: [valid, malformed], total: 2, more: false } })
    )
    const result = await client.list(query)
    expect(result.items).toHaveLength(2)
    expect(result.items[0]).toMatchObject({ author, category: author })
    expect(result.items[1].author).toBeUndefined()
    expect(result.items[1].category).toBeUndefined()
    const display = { author, category: null, display_name: 'Reports', website_url: 'file:///x' }
    request.mockResolvedValueOnce(Response.json({ code: 200, data: { ...valid, display } }))
    const detail = await client.detail(listed)
    expect(detail.display).toMatchObject({ author, display_name: 'Reports' })
    expect(detail.display?.category).toBeUndefined()
    expect(detail.display?.website_url).toBeUndefined()
    request.mockResolvedValueOnce(
      Response.json({ code: 200, data: { ...malformed, display, releaseRef: 'bad' } })
    )
    await expect(client.detail(malformed)).rejects.toThrow()
  })

  it('uses fixed read-only routes, never follows redirects and only sends the desktop token to the authenticated site', async () => {
    const { client, request, session } = fixture()
    request.mockResolvedValueOnce(
      Response.json({
        code: 200,
        data: { items: [{ ...listed, source: { secret: 'private' } }], total: 1, more: false }
      })
    )
    const result = await client.list({ ...query, query: '&enabled_only=false#x' })
    const [url, options] = request.mock.calls[0]
    const parsed = new URL(String(url))
    expect(parsed.pathname).toBe('/api/desktop/ai/skills-hub/market')
    expect(parsed.searchParams.get('query')).toBe('&enabled_only=false#x')
    expect(parsed.searchParams.has('enabled_only')).toBe(false)
    expect(options).toMatchObject({
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      headers: { Authorization: 'Bearer ' + session.token }
    })
    expect(result.items[0]).not.toHaveProperty('source')
    request.mockResolvedValueOnce(Response.redirect('https://other.example.invalid/'))
    await expect(client.download(listed)).rejects.toThrow()
    expect(request).toHaveBeenCalledTimes(2)
    session.purpose = 'PASSWORD_CHANGE'
    await expect(client.detail(listed)).rejects.toThrow('登录')
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('binds delivery bytes to the selection, only accepting a changed digest for a repacked standalone skill', async () => {
    const { client, request } = fixture()
    const other = '2'.repeat(64)
    request
      .mockResolvedValueOnce(download())
      .mockResolvedValueOnce(download(other))
      .mockResolvedValueOnce(download(hash, other))
      .mockResolvedValueOnce(download())
      .mockResolvedValueOnce(download())
    expect((await client.download(listed)).downloadSha256).toBe(hash)
    await expect(client.download(listed)).rejects.toThrow('不一致')
    await expect(client.download(listed)).rejects.toThrow('不一致')
    await expect(client.download({ ...listed, sourceSha256: other })).rejects.toThrow('不一致')
    expect(
      (await client.download({ ...listed, type: 'SKILL', sourceSha256: other })).downloadSha256
    ).toBe(hash)
  })

  it('scopes opaque media to a single account and invalidates only the changed item even for in-flight responses', async () => {
    const { client, request, abort } = fixture()
    const ref = client.image(listed, 'icon')!
    const other = client.image({ ...listed, itemId: 'two', name: 'other' }, 'icon')!
    expect(ref).toMatch(/^app:\/\/fs\/@hub\/[a-f0-9-]+\.png$/u)
    expect((await fixture().client.serve(ref)).status).toBe(404)
    request.mockResolvedValueOnce(png()).mockResolvedValueOnce(png())
    const pending = client.serve(ref)
    client.invalidate(listed.itemId)
    expect((await pending).status).toBe(404)
    const visible = await client.serve(other)
    expect(visible.status).toBe(200)
    expect(visible.headers.get('Cache-Control')).toBe('no-store')
    abort.abort()
    expect((await client.serve(other)).status).toBe(404)
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('refuses stale or oversized pages, mismatched IDs and malformed responses', async () => {
    const { client, request } = fixture()
    request.mockResolvedValueOnce(
      Response.json({ code: 200, data: { items: [listed], total: 1, more: false } })
    )
    const stale = client.list(query)
    client.invalidate(listed.itemId)
    await expect(stale).rejects.toThrow('已变化')
    request.mockResolvedValueOnce(
      Response.json({ code: 200, data: { ...listed, itemId: 'wrong' } })
    )
    await expect(client.detail(listed)).rejects.toThrow('已变化')
    request.mockResolvedValueOnce(
      new Response(new Uint8Array(1024 * 1024 + 1), {
        headers: { 'Content-Type': 'application/json' }
      })
    )
    await expect(client.list(query)).rejects.toThrow('暂时无法')
    request.mockResolvedValueOnce(
      new Response('<html/>', { headers: { 'Content-Type': 'text/html' } })
    )
    await expect(client.detail(listed)).rejects.toThrow('暂时无法')
  })
})

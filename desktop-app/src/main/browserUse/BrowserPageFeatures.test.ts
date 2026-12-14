import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { readFile, rm } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import type { WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { safeForCapture } from '../../../vendors/browser-use'
import {
  BrowserPageFeatures,
  browserPageFeatureAction,
  publishedPageFeatures,
  type BrowserPageFeatureAction
} from './BrowserPageFeatures'
import { pageAssetsExpression } from './pageAssetInventory'
import {
  browserFeaturePolicy,
  describeCapabilities,
  type FeatureRequest
} from './BrowserFeaturePolicy'
import { z } from 'zod'

const list = { action: 'pageAssets', method: 'list' } as const
const set = { action: 'viewport', method: 'set', width: 390, height: 844 } as const
const bundle = { action: 'pageAssets', method: 'bundle', inventoryId: randomUUID() } as const

function fixture(): {
  controller: AbortController
  env: NodeJS.ProcessEnv
  confirm: ReturnType<typeof vi.fn<(request: FeatureRequest) => Promise<boolean>>>
  allowed: ReturnType<typeof vi.fn<(url: string) => boolean>>
  features: BrowserPageFeatures
  contents: WebContents
  current: ReturnType<typeof vi.fn<() => WebContents>>
  safe: ReturnType<typeof vi.fn<() => boolean>>
  execute(op: BrowserPageFeatureAction): Promise<string>
  read: ReturnType<
    typeof vi.fn<(url: string) => Promise<{ content: string; base64Encoded: boolean }>>
  >
  frame: { id: string; loaderId: string }
  sendCommand: ReturnType<
    typeof vi.fn<
      (method: string, params?: { expression?: string; url?: string }) => Promise<unknown>
    >
  >
} {
  const env: NodeJS.ProcessEnv = {}
  const confirm = vi.fn<(request: FeatureRequest) => Promise<boolean>>(async () => true)
  const allowed = vi.fn<(url: string) => boolean>(() => true)
  const features = new BrowserPageFeatures(browserFeaturePolicy(env, 'fixture', confirm), allowed)
  const controller = new AbortController()
  const frame = { id: 'main', loaderId: 'loader-1' }
  const resources = [
    { url: 'https://cdn.test/a.png?token=private', type: 'Image', mimeType: 'image/png' },
    { url: 'https://cdn.test/page.css', type: 'Stylesheet', mimeType: 'text/css' },
    { url: 'https://example.test/code.js', type: 'Script', mimeType: 'text/javascript' },
    { url: 'https://example.test/b.png', type: 'Fetch', mimeType: 'image/png' },
    { url: 'https://example.test/c.png', type: 'Image', mimeType: 'text/html' },
    { url: 'https://example.test/d.mp4', type: 'Media', mimeType: 'video/mp4', contentSize: 100e6 },
    { url: 'https://example.test/x.woff2', type: 'Font', mimeType: 'font/woff2' },
    {
      url: 'https://user:private@example.test/credential.png',
      type: 'Image',
      mimeType: 'image/png'
    }
  ]
  let attached = false
  const safe = vi.fn(() => true)
  const read = vi.fn(async (url: string) => {
    if (url === resources[0].url) return { content: 'cG5n', base64Encoded: true }
    if (url === resources[1].url) return { content: 'body{}', base64Encoded: false }
    throw new Error('private session detail')
  })
  const sendCommand = vi.fn(
    async (method: string, params?: { expression?: string; url?: string }): Promise<unknown> => {
      if (method === 'Page.enable') return {}
      if (method === 'Page.getResourceTree' || method === 'Page.getFrameTree')
        return { frameTree: { frame, resources } }
      if (method === 'Page.createIsolatedWorld') return { executionContextId: 8 }
      if (method === 'Runtime.evaluate' && params?.expression === 'document')
        return { result: { objectId: 'root' } }
      if (method === 'DOM.describeNode') return { node: { backendNodeId: 1 } }
      if (method === 'Runtime.evaluate' && params?.expression === safeForCapture)
        return { result: { value: safe() } }
      if (method === 'Runtime.evaluate' && params?.expression === pageAssetsExpression)
        return {
          result: {
            value: {
              entries: resources.map(({ url }) => [url, [{ kind: 'resource', property: 'link' }]]),
              inlineSvgs: [{ markup: '<svg/>', name: 'icon' }]
            }
          }
        }
      if (method === 'Page.getResourceContent') return read(params!.url!)
      throw new Error('unexpected operation')
    }
  )
  const contents = {
    enableDeviceEmulation: vi.fn(),
    disableDeviceEmulation: vi.fn(),
    getURL: () => 'https://example.test/?code=private#private',
    debugger: Object.assign(new EventEmitter(), {
      attach: () => {
        attached = true
      },
      isAttached: () => attached,
      detach: () => {
        attached = false
      },
      sendCommand
    }),
    isDestroyed: () => false
  } as unknown as WebContents
  const current = vi.fn(() => contents)
  const execute = (op: BrowserPageFeatureAction): Promise<string> =>
    features.execute(op, current, controller.signal)
  return {
    controller,
    env,
    confirm,
    allowed,
    features,
    contents,
    current,
    safe,
    execute,
    read,
    frame,
    sendCommand
  }
}

describe('controlled tab features', () => {
  it('omits disabled commands from the creation schema and live capability documentation', () => {
    const { env, confirm } = fixture()
    const policy = browserFeaturePolicy(env, 'fixture', confirm)
    const published = (): string =>
      JSON.stringify(z.toJSONSchema(publishedPageFeatures(env, 'fixture')))
    expect(published()).not.toMatch(/"webmcp"|"cdp"|"ax"/)
    expect(describeCapabilities(policy, false)).not.toMatch(/webmcp|cdp|history/)
    env.DASWORK_BROWSER_ALLOWED_FEATURES = 'webmcp'
    env.DASWORK_BROWSER_WEBMCP_ENABLED = '1'
    env.DASWORK_BROWSER_FULL_CDP_ACCESS_ENABLED = '1'
    expect(published()).toContain('"webmcp"')
    expect(published()).not.toContain('"cdp"')
    expect(JSON.parse(describeCapabilities(policy, true))).toMatchObject({
      tab: ['pageAssets', 'webmcp'],
      documentation: { history: expect.any(String), webmcp: expect.stringContaining('fetchTools') }
    })
    env.DASWORK_BROWSER_ALLOWED_FEATURES = 'cdp'
    expect(published()).not.toContain('"webmcp"')
    expect(published()).toContain('"cdp"')
    expect(describeCapabilities(policy, false)).toContain('readEvents')
    expect(describeCapabilities(policy, false)).not.toContain('fetchTools')
  })
  it('keeps optional features closed without a supported build, explicit setting and deployment grant', async () => {
    const { env, confirm, execute, sendCommand } = fixture()
    const cdp = { action: 'cdp', method: 'send', command: 'Page.getLayoutMetrics' } as const
    const tools = { action: 'webmcp', method: 'fetchTools' } as const
    const denied = async (): Promise<void> => {
      for (const op of [cdp, tools])
        await expect(execute(op)).rejects.toThrow('capability_unavailable')
      expect(confirm).not.toHaveBeenCalled()
      expect(sendCommand).not.toHaveBeenCalled()
    }
    await denied()
    env.DASWORK_BROWSER_ALLOWED_FEATURES = 'webmcp,cdp'
    await denied()
    env.DASWORK_BROWSER_WEBMCP_ENABLED = '1'
    env.DASWORK_BROWSER_FULL_CDP_ACCESS_ENABLED = '1'
    expect(browserFeaturePolicy(env, undefined, confirm).enabled('webmcp')).toBe(false)
    expect(browserFeaturePolicy(env, 'fixture-luna', confirm).enabled('webmcp')).toBe(false)
    expect(browserFeaturePolicy(env, 'fixture', confirm).enabled('webmcp')).toBe(true)
    expect(browserFeaturePolicy(env, 'fixture', confirm).enabled('cdp')).toBe(true)
    env.DASWORK_BROWSER_ALLOWED_FEATURES = ''
    await denied()
    for (const operation of [
      { ...cdp, command: 'Runtime.evaluate' },
      { ...cdp, params: { url: 'https://attacker.test' } },
      { ...cdp, target: { sessionId: 'other' } },
      { action: 'cdp', method: 'readEvents', methods: ['Network.requestWillBeSent'] },
      { action: 'ax', method: 'get' },
      { ...tools, approval: true }
    ])
      expect(browserPageFeatureAction.safeParse(operation).success).toBe(false)
  })

  it('rechecks the approved site and feature after the native prompt and before dispatch', async () => {
    const { env, confirm, execute, allowed, sendCommand } = fixture()
    env.DASWORK_BROWSER_ALLOWED_FEATURES = 'webmcp,cdp'
    env.DASWORK_BROWSER_WEBMCP_ENABLED = '1'
    env.DASWORK_BROWSER_FULL_CDP_ACCESS_ENABLED = '1'
    const cdp = { action: 'cdp', method: 'readEvents' } as const
    allowed.mockReturnValue(false)
    await expect(execute(cdp)).rejects.toThrow('navigation_denied')
    await expect(execute({ action: 'webmcp', method: 'fetchTools' })).rejects.toThrow(
      'navigation_denied'
    )
    expect(confirm).not.toHaveBeenCalled()
    allowed.mockReturnValue(true)
    confirm.mockResolvedValueOnce(false)
    await expect(execute(cdp)).rejects.toThrow('permission_denied')
    confirm.mockImplementationOnce(async () => {
      allowed.mockReturnValue(false)
      return true
    })
    await expect(execute(cdp)).rejects.toThrow('navigation_denied')
    allowed.mockReturnValue(true)
    confirm.mockImplementationOnce(async () => {
      env.DASWORK_BROWSER_ALLOWED_FEATURES = ''
      return true
    })
    await expect(execute(cdp)).rejects.toThrow('capability_unavailable')
    expect(sendCommand).not.toHaveBeenCalled()
  })

  it('requires a download grant even for cached page assets', async () => {
    const { execute, confirm, read, safe } = fixture()
    const { id } = JSON.parse(await execute(list))
    confirm.mockResolvedValueOnce(false)
    await expect(execute({ ...bundle, inventoryId: id })).rejects.toThrow('permission_denied')
    confirm.mockImplementationOnce(async () => {
      safe.mockReturnValue(false)
      return true
    })
    await expect(execute({ ...bundle, inventoryId: id })).rejects.toThrow('user_required')
    expect(read).not.toHaveBeenCalled()
  })

  it('never resumes or detaches a debugger replaced while approval is pending', async () => {
    const { execute, confirm, read, contents } = fixture()
    const { id } = JSON.parse(await execute(list))
    confirm.mockImplementationOnce(async () => {
      contents.debugger.emit('detach')
      return true
    })
    await expect(execute({ ...bundle, inventoryId: id })).rejects.toThrow('debugger detached')
    expect(contents.debugger.isAttached()).toBe(true)
    expect(read).not.toHaveBeenCalled()
  })
  it('requires a site grant and a separate per-origin approval for credentialed retries', async () => {
    const { execute, confirm, read, allowed, sendCommand } = fixture()
    const { id, assets } = JSON.parse(await execute(list))
    const selected = { ...bundle, inventoryId: id, assetIds: [assets[0].id, assets[1].id] }
    read.mockRejectedValue(new Error('missing cached body'))
    const origin = 'https://example.test'
    const resourceOrigin = 'https://cdn.test'
    allowed.mockImplementation((url) => new URL(url).origin === origin)
    await expect(execute(selected)).rejects.toThrow('navigation_denied')
    allowed.mockReturnValue(true)
    confirm.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await expect(execute(selected)).rejects.toThrow('permission_denied')
    confirm.mockResolvedValueOnce(true).mockImplementationOnce(async () => {
      allowed.mockImplementation((url) => new URL(url).origin === origin)
      return true
    })
    await expect(execute(selected)).rejects.toThrow('navigation_denied')
    allowed.mockReturnValue(true)
    expect(sendCommand.mock.calls.some(([method]) => method === 'Runtime.callFunctionOn')).toBe(
      false
    )
    confirm.mockClear()
    const send = sendCommand.getMockImplementation()!
    sendCommand.mockImplementation(async (method, params) =>
      method === 'Runtime.callFunctionOn'
        ? { result: { value: { base64: 'cG5n', contentType: 'image/png' } } }
        : send(method, params)
    )
    const result = JSON.parse(await execute(selected))
    try {
      expect(confirm.mock.calls.map(([request]) => request)).toEqual([
        { action: 'pageAssets', origin },
        { action: 'pageAssets', origin, resourceOrigin }
      ])
      expect(result.summary).toMatchObject({ downloadedCount: 1, failedCount: 1 })
      expect(await readFile(result.assets[0].path, 'utf8')).toBe('png')
      expect(result.failures[0].reason).toBe('content_type_mismatch')
      expect(await readFile(result.manifestPath, 'utf8')).not.toContain('private')
    } finally {
      await rm(result.directoryPath, { recursive: true, force: true })
    }
  })

  it('accepts only structured sizes and IDs, never executable input, URLs or paths', () => {
    for (const op of [set, list, bundle])
      expect(browserPageFeatureAction.safeParse(op).success).toBe(true)
    for (const op of [
      { ...set, width: 0 },
      { ...set, height: 1.5 },
      { ...list, expression: 'alert()' },
      { ...bundle, url: 'https://example.test/' },
      { ...bundle, path: '/tmp/example' },
      { ...bundle, assetIds: ['../file'] },
      { ...bundle, kinds: ['script'] }
    ])
      expect(browserPageFeatureAction.safeParse(op).success).toBe(false)
  })

  it.each([
    [1, 1, 240, 160],
    [240, 160, 240, 160],
    [390, 844, 390, 844],
    [4096, 4096, 4096, 4096],
    [9000, 65535, 4096, 4096]
  ])(
    'applies the browser dimension limits at %i x %i',
    async (width, height, expectedWidth, expectedHeight) => {
      const { contents, execute } = fixture()
      await execute(browserPageFeatureAction.parse({ ...set, width, height }))
      expect(contents.enableDeviceEmulation).toHaveBeenCalledWith(
        expect.objectContaining({
          viewSize: { width: expectedWidth, height: expectedHeight }
        })
      )
    }
  )

  it('persists a desktop viewport override and resets only the controlled contents on release', async () => {
    const { features, contents, execute } = fixture()
    await execute(set)
    expect(features.hasViewport).toBe(true)
    expect(contents.enableDeviceEmulation).toHaveBeenCalledWith(
      expect.objectContaining({
        viewSize: { width: 390, height: 844 },
        screenPosition: 'desktop',
        deviceScaleFactor: 1
      })
    )
    await execute({ action: 'viewport', method: 'reset' })
    expect(features.hasViewport).toBe(false)
    await execute(set)
    features.dispose()
    expect(contents.disableDeviceEmulation).toHaveBeenCalledTimes(2)
    await expect(execute(set)).rejects.toThrow('cancelled')
  })

  it('exports cached files and inline graphics into an isolated manifest with sanitized failures', async () => {
    const { execute, read } = fixture()
    const raw = await execute(list)
    expect(raw).not.toContain('private')
    const { id, summary } = JSON.parse(raw)
    expect(summary).toMatchObject({ totalCount: 7, inlineSvgCount: 1 })
    const result = await execute({ ...bundle, inventoryId: id })
    const output = JSON.parse(result)
    try {
      expect(result).not.toContain('private')
      expect(output.summary).toMatchObject({
        requestedCount: 7,
        downloadedCount: 3,
        failedCount: 4
      })
      expect(output.failures.map((item: { reason: string }) => item.reason)).toEqual([
        'resource_unavailable',
        'content_type_mismatch',
        'size_limit',
        'resource_unavailable'
      ])
      expect(read).toHaveBeenCalledTimes(3)
      const manifest = JSON.parse(await readFile(output.manifestPath, 'utf8'))
      expect(manifest).toEqual({ assets: output.assets, failures: output.failures })
      const texts: string[] = []
      for (const item of manifest.assets) {
        expect(dirname(item.path)).toBe(output.directoryPath)
        expect(basename(item.path)).toMatch(/^[a-f0-9]{16}\.(png|css|svg)$/)
        texts.push(await readFile(item.path, 'utf8'))
      }
      expect(texts).toEqual(['png', 'body{}', '<svg/>'])
    } finally {
      await rm(output.directoryPath, { force: true, recursive: true })
    }
  })

  it('applies the kind filter to supplied IDs and excludes credentials embedded in CSS', async () => {
    const { execute, read } = fixture()
    const { id, assets } = JSON.parse(await execute(list))
    read.mockResolvedValueOnce({
      content: 'body{background:url(/a?token=private)}',
      base64Encoded: false
    })
    const raw = await execute({
      ...bundle,
      inventoryId: id,
      assetIds: [assets[0].id, assets[1].id],
      kinds: ['stylesheet']
    })
    const result = JSON.parse(raw)
    try {
      expect(read).toHaveBeenCalledExactlyOnceWith('https://cdn.test/page.css')
      expect(raw).not.toContain('private')
      expect(result.assets).toEqual([])
      expect(result.failures).toMatchObject([{ id: assets[1].id, reason: 'sensitive_stylesheet' }])
    } finally {
      await rm(result.directoryPath, { force: true, recursive: true })
    }
  })

  it('rejects stale inventories, unsupported IDs and empty intersections before reading content', async () => {
    const { execute, frame, read } = fixture()
    const { id, assets } = JSON.parse(await execute(list))
    const use = { ...bundle, inventoryId: id }
    await expect(fixture().execute(use)).rejects.toThrow('stale_inventory')
    await expect(execute({ ...use, assetIds: ['0000000000000000'] })).rejects.toThrow(
      'unknown_asset'
    )
    await expect(execute({ ...use, assetIds: [assets[2].id] })).rejects.toThrow('unsupported_asset')
    await expect(execute({ ...use, assetIds: [assets[0].id], kinds: ['font'] })).rejects.toThrow(
      'no_assets'
    )
    frame.loaderId = 'loader-2'
    await expect(execute(use)).rejects.toThrow('stale_inventory')
    expect(read).not.toHaveBeenCalled()
  })

  it('blocks both discovery and export once a sensitive control is visible', async () => {
    const { execute, safe, read, contents } = fixture()
    const { id } = JSON.parse(await execute(list))
    safe.mockReturnValue(false)
    await expect(execute(list)).rejects.toThrow('user_required')
    await expect(execute({ ...bundle, inventoryId: id })).rejects.toThrow('user_required')
    expect(read).not.toHaveBeenCalled()
    expect(contents.debugger.isAttached()).toBe(false)
  })

  it('aborts a blocked request and releases the debugger', async () => {
    const { execute, controller, contents, sendCommand } = fixture()
    sendCommand.mockImplementationOnce(() => new Promise(() => {}))
    const pending = execute(list)
    controller.abort()
    await expect(pending).rejects.toThrow('cancelled')
    expect(contents.debugger.isAttached()).toBe(false)
  })

  it('discards late results if control changes during export', async () => {
    const { execute, read, contents, current } = fixture()
    const { id } = JSON.parse(await execute(list))
    read.mockImplementationOnce(async () => {
      current.mockReturnValue({} as WebContents)
      return { content: '', base64Encoded: false }
    })
    await expect(execute({ ...bundle, inventoryId: id })).rejects.toThrow('document_changed')
    expect(contents.debugger.isAttached()).toBe(false)
  })
})

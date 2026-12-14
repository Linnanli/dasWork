import { expect, type ElectronApplication } from '@playwright/test'
import type { BrowserRoutes, DeniedFeature } from './browserRoutesHost'

// Use only disposable pages for the capability checks. Leave the four
// existing user tabs and the independent conversation untouched.
export async function checkFeatureRouting(
  app: ElectronApplication,
  run: (op: object) => Promise<string>,
  origin: string
): Promise<void> {
  const capabilities = { action: 'capabilities' }
  expect(JSON.parse(await run(capabilities))).toMatchObject({
    tab: ['pageAssets', 'webmcp', 'cdp'],
    documentation: {
      webmcp: expect.stringContaining('fetchTools'),
      cdp: expect.stringContaining('readEvents')
    }
  })
  const first = origin + '/feature-a'
  const attached = (): Promise<boolean> =>
    app.evaluate(
      ({ webContents }, url) =>
        webContents
          .getAllWebContents()
          .some((wc) => wc.getURL() === url && wc.debugger.isAttached()),
      first
    )
  const next = (): Promise<void> =>
    app.evaluate(() => {
      const { routes } = globalThis as unknown as { routes: BrowserRoutes }
      routes.end('parent')
      routes.begin('parent')
    })
  await run({ action: 'viewport', method: 'set', width: 367, height: 521 })
  const original = JSON.parse(await run({ action: 'new', url: first }))
  const metrics = { action: 'cdp', method: 'send', command: 'Page.getLayoutMetrics' }
  expect(JSON.parse(await run(metrics)).cssLayoutViewport.clientWidth).toBe(367)
  await app.evaluate(async ({ webContents }, url) => {
    const page = webContents.getAllWebContents().find((wc) => wc.getURL() === url)!
    await page.executeJavaScript(`
      Object.defineProperty(document, 'modelContext', { value: Object.assign(new EventTarget(), {
        getTools: async () => [{ name: 'fixture', origin, window }],
        executeTool: async (tool) => tool.name
      }) }); true
    `)
  }, first)
  const handle = JSON.parse(await run({ action: 'webmcp', method: 'fetchTools' })).tools[0].handle
  const invoke = { action: 'webmcp', method: 'call', handle, input: {} }
  expect(JSON.parse(await run(invoke))).toBe('fixture')
  const inventoryId = JSON.parse(await run({ action: 'pageAssets', method: 'list' })).id
  const bundle = { action: 'pageAssets', method: 'bundle', inventoryId }
  await run({ action: 'retain', status: 'handoff' })
  await run({ action: 'cdp', method: 'readEvents' })
  expect(await attached()).toBe(true)
  await run({ action: 'new', url: origin + '/feature-b' })
  expect(await attached()).toBe(false)
  expect(JSON.parse(await run(metrics)).cssLayoutViewport.clientWidth).not.toBe(367)
  await expect(run(invoke)).rejects.toThrow('stale_tool')
  await expect(run(bundle)).rejects.toThrow('stale_inventory')
  await run({ action: 'selectTab', tabId: original.tabId })
  await run({ action: 'cdp', method: 'readEvents' })
  await next()
  expect(await attached()).toBe(false)
  await run({ action: 'selectTab', tabId: original.tabId })
  await expect(run(invoke)).rejects.toThrow('stale_tool')
  await expect(run(bundle)).rejects.toThrow('stale_inventory')
  await app.evaluate(() => {
    process.env.DASWORK_BROWSER_ALLOWED_FEATURES = ''
  })
  expect(JSON.parse(await run(capabilities)).tab).toEqual(['pageAssets'])
  await expect(run(metrics)).rejects.toThrow('capability_unavailable')
  await expect(run({ action: 'webmcp', method: 'fetchTools' })).rejects.toThrow(
    'capability_unavailable'
  )
  expect(await attached()).toBe(false)
  await app.evaluate(() => {
    process.env.DASWORK_BROWSER_ALLOWED_FEATURES = 'webmcp,cdp'
  })
  await next()

  const setPolicy = (deny: DeniedFeature | null): Promise<void> =>
    app.evaluate(
      (_, value) =>
        (globalThis as unknown as { routes: BrowserRoutes }).routes.setFeaturePolicy(value),
      deny
    )
  const managed = (op: object): Promise<string> =>
    app.evaluate(
      (_, input) =>
        (globalThis as unknown as { routes: BrowserRoutes }).routes.run({
          role: 'policy',
          op: input
        }),
      op
    )
  const discover = { action: 'webmcp', method: 'fetchTools' }
  try {
    for (const deny of ['webmcp', 'cdp', 'origin'] as const) {
      await setPolicy(deny)
      const url = origin + '/managed-' + deny
      await managed({ action: 'new', url })
      const blocked = deny === 'webmcp' ? 'webmcp' : 'cdp'
      const visible = JSON.parse(await managed(capabilities))
      expect(visible.tab).toEqual(['pageAssets', blocked === 'webmcp' ? 'cdp' : 'webmcp'])
      expect(visible.documentation).not.toHaveProperty(blocked)
      await expect(managed(blocked === 'webmcp' ? discover : metrics)).rejects.toThrow(
        'capability_unavailable'
      )
      expect(
        await app.evaluate(
          ({ webContents }, pageUrl) =>
            webContents
              .getAllWebContents()
              .find((wc) => wc.getURL() === pageUrl)
              ?.debugger.isAttached(),
          url
        )
      ).toBe(false)
      if (blocked === 'webmcp')
        expect(JSON.parse(await managed(metrics))).toHaveProperty('cssLayoutViewport')
      else expect(JSON.parse(await managed(discover))).toEqual({ tools: [] })
    }
  } finally {
    await setPolicy(null)
  }
}

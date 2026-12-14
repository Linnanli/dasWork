import { expect, type ElectronApplication } from '@playwright/test'
import type { BrowserRoutes } from './browserRoutesHost'

export async function checkClipboards(
  app: ElectronApplication,
  a: string,
  b: string,
  d: string,
  c: string
): Promise<void> {
  type Role = 'parent' | 'other'
  const run = (op: object, role: Role = 'parent'): Promise<string> =>
    app.evaluate(
      (_, input) => (globalThis as unknown as { routes: BrowserRoutes }).routes.run(input),
      { role, op }
    )
  const select = async (url: string, role: Role = 'parent'): Promise<void> => {
    const { tabs } = JSON.parse(await run({ action: 'list' }, role))
    const tab = tabs.find((t: { url: string }) => t.url === url)
    await run({ action: 'selectTab', tabId: tab.tabId }, role)
  }
  const page = <T>(url: string, code: string): Promise<T> =>
    app.evaluate(
      ({ webContents }, input) => {
        const wc = webContents.getAllWebContents().find((view) => view.getURL() === input.url)
        if (!wc) throw new Error('Expected isolated test tab')
        return wc.executeJavaScript(input.code)
      },
      { url, code }
    )
  // Check identity first. No test invokes a native clipboard method, even
  // when a broken implementation fails to install the page bridge.
  const remember = `
    window.originalClipboard = Object.fromEntries(
      ['read','readText','write','writeText'].map(name => [name, navigator.clipboard[name]])
    )
    true
  `
  const restored =
    'Object.entries(window.originalClipboard).every(([key,method])=>navigator.clipboard[key]===method)'
  const installed =
    'Object.entries(window.originalClipboard).every(([key,method])=>navigator.clipboard[key]!==method)'
  for (const url of [a, b, c, d]) await page(url, remember)
  await select(a)
  expect(await run({ action: 'clipboardWrite', text: '工具文本' })).toContain('updated')
  expect(await page(a, installed)).toBe(true)
  expect(await page(b, restored)).toBe(true)
  expect(await page(a, 'navigator.clipboard.readText()')).toBe('工具文本')
  await page(
    a,
    `navigator.clipboard.write([
    new ClipboardItem({
      'text/plain': new Blob(['来自网页'], {type:'text/plain'}),
      'text/html': new Blob(['<i>合成</i>'], {type:'text/html'})
    }, {presentationStyle:'inline'}),
    new ClipboardItem({'image/png':new Blob([new Uint8Array([0, 1, 2, 255])], {type:'image/png'})})
  ])`
  )
  const read = { action: 'clipboardRead' }
  const rich = JSON.parse(await run({ ...read, format: 'items' }))
  expect(rich[0].entries).toEqual([
    { mimeType: 'text/plain', text: '来自网页' },
    { mimeType: 'text/html', text: '<i>合成</i>' }
  ])
  expect(rich[1].entries).toEqual([{ mimeType: 'image/png', base64: 'AAEC/w==' }])
  expect(await run(read)).toBe('来自网页')
  await select(b)
  expect(await run(read)).toBe('来自网页')
  expect(await page(b, installed)).toBe(true)
  await run({ action: 'clipboardWrite', items: rich })
  expect(
    await page(
      b,
      `navigator.clipboard.read().then(async ([first,second]) => [
    await (await first.getType('text/html')).text(),
    Array.from(new Uint8Array(await (await second.getType('image/png')).arrayBuffer()))
  ])`
    )
  ).toEqual(['<i>合成</i>', [0, 1, 2, 255]])
  expect(
    await page(
      b,
      `Promise.all([
    navigator.clipboard.writeText('先写'),
    navigator.clipboard.readText(),
    navigator.clipboard.writeText('跨同源页')
  ]).then((results) => results[1])`
    )
  ).toBe('先写')
  await select(a)
  expect(await page(a, 'navigator.clipboard.readText()')).toBe('跨同源页')
  await expect(page(a, 'navigator.clipboard.writeText("中".repeat(24000))')).rejects.toThrow()
  expect(await run(read)).toBe('跨同源页')
  const ref = (await run({ action: 'snapshot' }))
    .split('\n')
    .find((line) => line.includes('[textbox]'))
    ?.match(/@e\d+/)?.[0]
  const previous = await page<string>(a, 'document.querySelector("textarea").value')
  await run({ action: 'paste', ref })
  expect(await page(a, 'document.querySelector("textarea").value')).toBe(previous + '跨同源页')
  await select(c)
  expect(await run(read)).toBe('')
  await select(d, 'other')
  expect(await run(read, 'other')).toBe('')
  await run({ action: 'clipboardWrite', text: '独立' }, 'other')
  await select(a)
  expect(await run(read)).toBe('跨同源页')
  await page(
    a,
    `
    for (const name of ['log','info','debug','warn','error']) console[name]('级别对照')
    console.log('Authorization: Bearer synthetic')
    setTimeout(() => { throw new Error('日志异常对照') }, 0)
    true
  `
  )
  const logs = { action: 'logs', filter: '级别对照' }
  const levels = ['log', 'info', 'debug', 'warn', 'error']
  expect(JSON.parse(await run(logs)).map((e: { level: string }) => e.level)).toEqual(levels)
  for (const level of levels)
    expect(JSON.parse(await run({ ...logs, levels: [level] }))).toEqual([
      expect.objectContaining({ level, message: '级别对照' })
    ])
  expect(
    JSON.parse(await run({ ...logs, limit: 2 })).map((e: { level: string }) => e.level)
  ).toEqual(['warn', 'error'])
  expect(await run({ action: 'logs', filter: 'synthetic' })).toBe('[]')
  expect(await run({ action: 'logs', filter: '日志异常对照' })).toContain('"error"')
  expect(await run(logs, 'other')).toBe('[]')
  await select(b)
  expect(await run(logs)).toBe('[]')
  await run({ action: 'reload' })
  expect(await page(b, 'Object.hasOwn(navigator.clipboard, "readText")')).toBe(false)
  expect(await run(read)).toBe('跨同源页')
  await run({ action: 'close' })
  await page(
    a,
    `
    const pending = new Promise(resolve => {window.finishClipboard = resolve})
    window.lateWrite = navigator.clipboard.write([
      new ClipboardItem({'text/plain':pending})
    ]).then(()=>'wrote', error=>error.name)
    true
  `
  )
  await app.evaluate(() => {
    const { routes } = globalThis as unknown as { routes: BrowserRoutes }
    routes.end('parent')
    routes.begin('parent')
  })
  await expect.poll(() => page(a, restored)).toBe(true)
  await expect.poll(() => page(c, restored)).toBe(true)
  expect(
    await page(
      a,
      `
    window.finishClipboard(new Blob(['迟到'], {type:'text/plain'}))
    window.lateWrite
  `
    )
  ).toBe('NotAllowedError')
  expect(await run(read, 'other')).toBe('独立')
  await select(c)
  await page(
    c,
    `
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable:false, writable:false, value:navigator.clipboard.writeText
    })
    true
  `
  )
  await expect(run(read)).rejects.toThrow('clipboard_unavailable')
  expect(await page(c, restored)).toBe(true)
  await select(a)
  expect(await run(read)).toBe('')
  expect(await run(logs)).toBe('[]')
  await app.evaluate(() => {
    const { routes } = globalThis as unknown as { routes: BrowserRoutes }
    routes.end('parent', true)
    routes.end('other', true)
  })
  await expect.poll(() => page(a, restored)).toBe(true)
  await expect.poll(() => page(d, restored)).toBe(true)
}

import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, test, type ElectronApplication } from '@playwright/test'
import { build } from 'esbuild'
import type { BrowserHost } from './browserOperationsHost'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })

test('BROWSER-P1-INPUT checks focus, cancellation, zoom, nested scrolling, dialogs and navigation', async () => {
  const detail = '/p/' + randomUUID()
  let visits = 0
  const server = createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    if (request.url === detail) {
      visits++
      response.end('<h1>详情</h1>')
      return
    }
    response.end(
      '<!doctype html><meta charset="utf-8"><input id="edit" value="草稿"><input id="other">' +
        '<button id="action" onclick="this.dataset.count++" data-count="0">提交</button>' +
        '<div id="outer" style="width:380px;height:240px;overflow:auto">' +
        '<div id="inner" style="width:170px;height:90px;overflow:auto">' +
        '<div style="height:900px">内部</div></div>' +
        '<button style="margin-left:200px" id="zoom" onclick="this.textContent=event.shiftKey?\'shift\':\'clicked\'">点击</button>' +
        '<div style="height:700px">外部</div></div>' +
        '<a href="' +
        detail +
        '">详情</a><div id="drag" style="height:90px;width:360px"></div>'
    )
  })
  const dir = await mkdtemp(join(tmpdir(), 'dw-input-'))
  let application: ElectronApplication | undefined
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No loopback server')
    const origin = 'http://127.0.0.1:' + address.port
    const entry = join(dir, 'main.cjs')
    await build({
      entryPoints: ['tests/e2e/support/browserOperationsHost.ts'],
      outfile: entry,
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'cjs',
      external: ['electron']
    })
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] =>
          entry[0] !== 'ELECTRON_RUN_AS_NODE' && typeof entry[1] === 'string'
      )
    )
    const app = await _electron.launch({
      args: [entry, '--user-data-dir=' + join(dir, 'profile')],
      env: { ...env, DASWORK_LOCAL_OPERATIONS_URL: origin + '/' }
    })
    application = app
    const view = await app.firstWindow()
    await view.waitForURL(origin + '/')
    const run = (
      operation: object,
      id: string = randomUUID(),
      stopOnMarker = false
    ): ReturnType<BrowserHost['invoke']> =>
      app.evaluate((_, input) => (globalThis as unknown as BrowserHost).invoke(input), {
        operation,
        id,
        stopOnMarker
      })
    const locator = { css: '#edit' }
    const field = view.locator('#edit')
    const sequential = { action: 'pressSequentially', locator, text: 'a中🚲B' }
    await run({ action: 'keypress', locator, key: 'End' })
    await view.evaluate(() => {
      for (const type of ['keydown', 'keyup', 'beforeinput', 'input']) {
        document.addEventListener(type, (e) => {
          const value = e instanceof KeyboardEvent ? e.key : (e as InputEvent).data
          document.body.dataset.events =
            (document.body.dataset.events ?? '') + type + ':' + value + ','
        })
      }
    })
    await run(sequential)
    await expect(field).toHaveValue('草稿a中🚲B')
    expect(await view.locator('body').getAttribute('data-events')).toBe(
      'keydown:a,beforeinput:a,input:a,keyup:a,beforeinput:中,input:中,beforeinput:🚲,input:🚲,keydown:B,beforeinput:B,input:B,keyup:B,'
    )
    await run({ action: 'keypress', locator, key: 'Shift+ArrowLeft' })
    expect(await view.locator('body').getAttribute('data-events')).toMatch(
      /keydown:Shift,keydown:ArrowLeft,keyup:ArrowLeft,keyup:Shift,$/u
    )
    await run({ action: 'keypress', locator, key: 'End' })
    await field.evaluate((el) => {
      el.addEventListener(
        'input',
        () => document.querySelector<HTMLInputElement>('#other')!.focus(),
        { once: true }
      )
    })
    await expect(run(sequential)).rejects.toThrow('target_changed')
    await expect(field).toHaveValue('草稿a中🚲Ba')
    await expect(view.locator('#other')).toHaveValue('')
    await field.evaluate((el) => {
      el.addEventListener(
        'input',
        () => {
          const clone = el.cloneNode() as HTMLInputElement
          clone.value = '新节点'
          el.replaceWith(clone)
          clone.focus()
        },
        { once: true }
      )
    })
    await expect(run(sequential)).rejects.toThrow('target_changed')
    await expect(field).toHaveValue('新节点')
    await run({ action: 'keypress', locator, key: 'End' })
    await field.evaluate((el) =>
      el.addEventListener('input', () => console.info('dw-input-stop'), { once: true })
    )
    await expect(run(sequential, 'cancel', true)).rejects.toThrow('cancelled')
    await expect(run(sequential, 'cancel')).rejects.toThrow('duplicate_call')
    expect(await field.inputValue()).toBe('新节点a')
    await field.evaluate((el) =>
      el.addEventListener('keydown', () => console.info('dw-input-stop'), { once: true })
    )
    await expect(
      run({ action: 'keypress', locator, key: 'Shift+End' }, 'held', true)
    ).rejects.toThrow('cancelled')
    // The page's stop notification may reach the host before or after End.
    // Every delivered key must be released once, in the reverse order.
    expect(await view.locator('body').getAttribute('data-events')).toMatch(
      /keydown:Shift,(?:keydown:End,keyup:End,)?keyup:Shift,$/u
    )
    await view.keyboard.type('q')
    expect(await field.inputValue()).toBe('新节点aq')
    await view.evaluate(async () => {
      const frame = document.createElement('iframe')
      frame.srcdoc = '<input id="edit">'
      const loaded = new Promise<void>((resolve) => {
        frame.onload = () => resolve()
      })
      document.body.append(frame)
      await loaded
      frame
        .contentDocument!.querySelector('input')!
        .addEventListener('input', () =>
          document.querySelector<HTMLInputElement>('#other')!.focus()
        )
    })
    await expect(run({ ...sequential, frame: ['iframe'] })).rejects.toThrow('target_changed')
    expect(await view.frameLocator('iframe').locator('#edit').inputValue()).toBe('a')
    expect(await view.locator('#other').inputValue()).toBe('')
    await view.locator('iframe').evaluate((frame) => frame.remove())
    await expect(run({ ...sequential, text: 'x'.repeat(80), timeoutMs: 220 })).rejects.toThrow(
      'input_timeout'
    )
    expect((await field.inputValue()).length).toBeLessThan(80)
    const zoom = (factor: number): Promise<void> =>
      app.evaluate(({ BrowserWindow }, scale) => {
        BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(scale)
      }, factor)
    const initialWidth = await view.evaluate(() => innerWidth)
    await zoom(1.5)
    await expect.poll(() => view.evaluate(() => innerWidth)).toBeLessThan(initialWidth)
    await run({ action: 'click', locator: { css: '#zoom' }, modifiers: ['Shift'] })
    expect(await view.locator('#zoom').innerText()).toBe('shift')
    await run({ action: 'scroll', locator: { css: '#inner' }, deltaY: 110 })
    await expect
      .poll(() => view.locator('#inner').evaluate((el) => el.scrollTop))
      .toBeGreaterThan(0)
    expect(await view.locator('#outer').evaluate((el) => el.scrollTop)).toBe(0)
    await zoom(1)
    await expect.poll(() => view.evaluate(() => innerWidth)).toBe(initialWidth)
    const drag = await view.locator('#drag').evaluate((el) => {
      el.addEventListener('pointermove', (e) => {
        if ((e as PointerEvent).buttons) console.info('dw-input-stop')
        el.setAttribute('data-buttons', String((e as PointerEvent).buttons))
      })
      const box = el.getBoundingClientRect()
      return { x: Math.round(box.x + 10), y: Math.round(box.y + 10) }
    })
    await expect(
      run(
        {
          action: 'drag',
          path: Array.from({ length: 100 }, (_, i) => ({ ...drag, x: drag.x + i }))
        },
        'abort-drag',
        true
      )
    ).rejects.toThrow('cancelled')
    await view.mouse.move(drag.x + 140, drag.y + 40)
    expect(await view.locator('#drag').getAttribute('data-buttons')).toBe('0')
    await view.locator('#drag').evaluate((el) => {
      el.addEventListener('pointerdown', () => console.info('dw-input-stop'), { once: true })
      el.addEventListener('click', () =>
        el.setAttribute('data-click', String(Number(el.getAttribute('data-click')) + 1))
      )
    })
    const heldMouse = { action: 'click', locator: { css: '#drag' } }
    await expect(run(heldMouse, 'held-mouse', true)).rejects.toThrow('cancelled')
    await expect(run(heldMouse, 'held-mouse')).rejects.toThrow('duplicate_call')
    await view.mouse.move(drag.x + 120, drag.y + 10)
    expect(await view.locator('#drag').getAttribute('data-buttons')).toBe('0')
    expect(Number(await view.locator('#drag').getAttribute('data-click'))).toBeLessThanOrEqual(1)

    const dialogs: string[] = []
    view.on('dialog', (event) => dialogs.push(event.type()))
    await field.evaluate((el) => {
      el.addEventListener(
        'keydown',
        () => el.setAttribute('data-answer', String(confirm('测试'))),
        { once: true }
      )
    })
    const press = { action: 'keypress', locator, key: 'Enter' }
    await expect(run(press, 'dialog')).rejects.toThrow('dialog_pending')
    const prompt = JSON.parse(String(await run({ action: 'getJsDialog' })))
    expect(prompt.type).toBe('confirm')
    await run({ action: 'answerDialog', id: prompt.id, response: 'dismiss' })
    await expect(field).toHaveAttribute('data-answer', 'false')
    await expect(run(press, 'dialog')).rejects.toThrow('duplicate_call')
    const click = { action: 'click', locator: { css: '#action' } }
    expect(await run({ ...click, expectNavigation: { waitUntil: 'load' } })).toBe('clicked')
    await expect(
      run(
        {
          ...click,
          expectNavigation: { url: '**/missing' },
          timeoutMs: 400
        },
        'missing'
      )
    ).rejects.toThrow('navigation_timeout')
    await expect(run(click, 'missing')).rejects.toThrow('duplicate_call')
    await expect(view.locator('#action')).toHaveAttribute('data-count', '2')
    await view.locator('#action').evaluate((el) => {
      el.addEventListener('click', () => setTimeout(() => console.info('dw-input-stop'), 100), {
        once: true
      })
    })
    await expect(
      run(
        {
          ...click,
          expectNavigation: { url: '**/later' }
        },
        'waiting',
        true
      )
    ).rejects.toThrow('cancelled')
    await expect(run(click, 'waiting')).rejects.toThrow('duplicate_call')
    expect(await view.locator('#action').getAttribute('data-count')).toBe('3')
    await field.evaluate((el) => {
      el.addEventListener('keydown', () => history.pushState({}, '', '/a/1#ok'), { once: true })
    })
    expect(
      await run({
        ...press,
        expectNavigation: { url: origin + '/a/*#ok', waitUntil: 'commit' }
      })
    ).toBe('pressed')
    await expect(view).toHaveURL(origin + '/a/1#ok')
    await view.evaluate(() => {
      window.addEventListener('beforeunload', (event) => {
        sessionStorage.setItem('leaving', 'once')
        event.preventDefault()
        event.returnValue = true
      })
    })
    const navigate = {
      action: 'click',
      locator: { css: 'a' },
      expectNavigation: { url: '**/p/*', waitUntil: 'domcontentloaded' },
      timeoutMs: 3000
    }
    expect(await run(navigate, 'go')).toBe('clicked')
    await expect(view).toHaveURL(origin + detail)
    expect(await view.evaluate(() => sessionStorage.getItem('leaving'))).toBe('once')
    expect(dialogs).toEqual(['confirm', 'beforeunload'])
    expect(await run({ action: 'getJsDialog' })).toBe('null')
    expect(await run({ action: 'wait', url: origin + detail, loadState: 'networkidle' })).toBe(
      'condition_met'
    )
    await expect(run(navigate, 'go')).rejects.toThrow('duplicate_call')
    expect(visits).toBe(1)
    expect(
      await app.evaluate(({ BrowserWindow }) => {
        const cdp = BrowserWindow.getAllWindows()[0].webContents.debugger
        return [cdp.isAttached(), cdp.listenerCount('message'), cdp.listenerCount('detach')]
      })
    ).toEqual([false, 0, 0])

    // Close this page mid-wait. Keep an unrelated window alive so quitting
    // Electron cannot hide a leaked wait or a mistaken retry on the other tab.
    await view
      .locator('h1')
      .evaluate((el) =>
        el.addEventListener('click', () => setTimeout(() => console.info('closing'), 100))
      )
    const closing = view.waitForEvent('console', (message) => message.text() === 'closing')
    await Promise.all([
      expect(
        run({
          action: 'click',
          locator: { css: 'h1' },
          timeoutMs: 3000,
          expectNavigation: { url: '**/later' }
        })
      ).rejects.toThrow('browser_unavailable'),
      closing.then(() =>
        app.evaluate(({ BrowserWindow }) => {
          const owner = BrowserWindow.getAllWindows()[0]
          new BrowserWindow({ show: false })
          owner.destroy()
        })
      )
    ])
    expect(visits).toBe(1)
  } finally {
    await application?.close()
    server.closeAllConnections()
    server.close()
    await rm(dir, { recursive: true, force: true })
  }
})

import { randomInt, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, test, type ElectronApplication } from '@playwright/test'
import { build } from 'esbuild'
import type { BrowserHost } from './support/browserOperationsHost'

test.use({ trace: 'off', screenshot: 'off' })

test('BROWSER-P1-OPERATIONS follows live results, edits controls and operates the existing Electron page', async () => {
  const detail = '/article/' + randomUUID()
  const price = '¥' + randomInt(10000, 90000)
  const server = createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    if (request.url === detail) {
      response.end('<h1>详情</h1><span data-testid="price">' + price + '</span>')
      return
    }
    response.end(
      '<!doctype html><meta charset="utf-8"><body>' +
        '<ul><li><a href="/other">其他商品</a></li><li><a href="' +
        detail +
        '"><span>蓝色背包</span></a></li></ul>' +
        '<label>姓名<input id="name" placeholder="请输入姓名" maxlength="15"></label>' +
        '<label>订阅<input type="checkbox" id="subscribe"></label>' +
        '<select aria-label="城市" onchange="document.querySelector(\'output\').textContent = this.value">' +
        '<option value="sh">上海</option><option value="hz">杭州</option></select><output></output>' +
        '<div id="editor" contenteditable><strong>原稿</strong></div>' +
        '<iframe title="面板" srcdoc="<label>备注<textarea>初始</textarea></label><button onclick=&quot;this.textContent=\'已处理\'&quot;>处理</button>"></iframe>' +
        "<button id=\"reload-frame\" onclick=\"const f=document.querySelector('iframe');f.srcdoc=f.srcdoc.replace('备注','重载备注')\">重载框架</button>" +
        "<button id=\"replace-frame\" onclick=\"const f=document.querySelector('iframe');const g=f.cloneNode();g.srcdoc=f.srcdoc.replace('重载备注','重建备注');f.replaceWith(g)\">重建框架</button>" +
        '<button id="publish" onclick="setTimeout(()=>{this.textContent=\'已保存\';document.querySelector(\'#next\').disabled=false},120)">提交</button>' +
        '<button id="next" disabled onclick="this.remove()">下一步</button>' +
        '<section id="canvas" style="height:120px;background:lightblue" ' +
        'onpointermove="if(event.buttons)this.dataset.testid=\'dragged\'" ' +
        'ondblclick="this.textContent=\'double\'" onclick="this.title=\'clicked\'"></section>' +
        '<span draggable="true" id="drag" ondragstart="event.dataTransfer.setData(\'text/plain\',\'item\')">可拖动</span>' +
        '<span id="drop" ondragover="event.preventDefault()" ondrop="event.preventDefault();this.textContent=event.dataTransfer.getData(\'text/plain\')">放到这里</span>' +
        '<div style="height:1200px"></div><footer id="bottom">底部</footer>' +
        '<button onclick="document.querySelector(\'#pwd\').hidden=false">登录</button>' +
        '<input id="pwd" type=password value="private-test-fixture" hidden>' +
        '<div id="secret"><script>const hiddenToken="private-test-fixture"</script></div>' +
        '<iframe hidden sandbox srcdoc="<input value=isolated>"></iframe>' +
        '<script>onscroll=()=>document.body.className="scrolled"</script>'
    )
  })
  const directory = await mkdtemp(join(tmpdir(), 'dw-browser-'))
  let application: ElectronApplication | undefined
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No loopback server')
    const origin = 'http://127.0.0.1:' + address.port
    const entry = join(directory, 'main.cjs')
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
      args: [entry, '--user-data-dir=' + join(directory, 'profile')],
      env: { ...env, DASWORK_LOCAL_OPERATIONS_URL: origin + '/' }
    })
    application = app
    const view = await app.firstWindow()
    await view.waitForURL(origin + '/')
    const run = (operation: object, id: string = randomUUID()): ReturnType<BrowserHost['invoke']> =>
      app.evaluate((_, input) => (globalThis as unknown as BrowserHost).invoke(input), {
        operation,
        id
      })
    const read = (
      locator: object,
      property = 'innerText',
      options: object = {}
    ): ReturnType<BrowserHost['invoke']> => run({ action: 'read', locator, property, ...options })
    expect(await run({ action: 'getJsDialog' })).toBe('null')
    // Playwright otherwise dismisses dialogs before the application can answer.
    const observe = (): void => {
      /* The test only observes. BrowserDialogs sends the answer. */
    }
    view.on('dialog', observe)
    await view.evaluate(() => {
      const dialogButton = document.createElement('button')
      dialogButton.id = 'dialog-check'
      dialogButton.onclick = () => {
        dialogButton.textContent = confirm('test private prompt') ? 'confirmed' : 'dismissed'
      }
      document.body.prepend(dialogButton)
    })
    await expect(run({ action: 'click', locator: { css: '#dialog-check' } })).rejects.toThrow(
      'dialog_pending'
    )
    const dialog = JSON.parse(String(await run({ action: 'getJsDialog' })))
    expect(dialog).toEqual({ type: 'confirm', id: expect.any(String) })
    await expect(
      run({ action: 'answerDialog', id: randomUUID(), response: 'dismiss' })
    ).rejects.toThrow('stale_dialog')
    expect(await run({ action: 'answerDialog', id: dialog.id, response: 'accept' })).toBe(
      'answered'
    )
    expect(await read({ css: '#dialog-check' })).toBe('confirmed')
    expect(await run({ action: 'getJsDialog' })).toBe('null')
    for (const type of ['alert', 'confirm']) {
      await view.evaluate((type) => {
        const target = document.getElementById('dialog-check')!
        target.onclick = () => {
          if (type === 'alert') {
            alert('alert')
            target.textContent = 'ok'
          }
          if (type === 'confirm') target.textContent = confirm('test') ? 'yes' : 'no'
        }
      }, type)
      await expect(
        run({ action: 'click', locator: { css: '#dialog-check' } }),
        type
      ).rejects.toThrow('dialog_pending')
      const current = JSON.parse(String(await run({ action: 'getJsDialog' })))
      expect(current.type).toBe(type)
      await expect(
        run({ action: 'answerDialog', id: dialog.id, response: 'accept' })
      ).rejects.toThrow('stale_dialog')
      if (type === 'alert')
        await expect(
          run({ action: 'answerDialog', id: current.id, response: 'accept' })
        ).rejects.toThrow('invalid_dialog_response')
      await run({
        action: 'answerDialog',
        id: current.id,
        response: 'dismiss'
      })
      expect(await read({ css: '#dialog-check' })).toBe(type === 'alert' ? 'ok' : 'no')
    }
    // Electron 39 rejects window.prompt before it reaches Page.javascriptDialogOpening.
    // Keep this limitation observable and exercise supported prompts in the protocol test.
    await expect(view.evaluate(() => window.prompt('fixture'))).rejects.toThrow(
      'prompt() is not supported'
    )
    view.off('dialog', observe)
    await view.evaluate(() => document.getElementById('dialog-check')?.remove())
    const list = await run({ action: 'snapshot' })
    expect(list).toContain('备注')
    const ref = String(list)
      .split('\n')
      .find((line) => line.includes('蓝色背包'))
      ?.match(/@e\d+/)?.[0]
    expect(ref).toBeTruthy()
    const link = { role: 'link', name: '蓝色背包', exact: true }
    expect(await read({ role: 'link' }, 'count')).toBe('2')
    const narrowedLink = {
      css: 'li',
      steps: [
        { method: 'has', locator: link },
        { method: 'find', locator: { role: 'link' } }
      ]
    }
    expect(await read(narrowedLink, 'attribute', { attribute: 'href' })).toBe(detail)
    expect(await read({ css: 'li', steps: [{ method: 'hasNot', locator: link }] })).toBe('其他商品')
    expect(
      await read({
        role: 'link',
        steps: [{ method: 'and', locator: { hasText: '蓝色', css: 'a' } }]
      })
    ).toBe('蓝色背包')
    const union = { ...link, steps: [{ method: 'or', locator: { role: 'link' } }] }
    expect(await read(union, 'allTextContents')).toBe('["其他商品","蓝色背包"]')
    await expect(run({ action: 'click', locator: union })).rejects.toThrow('ambiguous')

    expect(await read({ css: 'li' }, 'allTextContents')).toBe('["其他商品","蓝色背包"]')
    expect(await read({ css: 'a', scope: 'ul', nth: -1 }, 'attribute', { attribute: 'href' })).toBe(
      detail
    )
    expect(await read(link, 'attribute', { attribute: 'href' })).toBe(detail)
    expect(await read({ css: '#secret' }, 'info')).not.toContain('private-test-fixture')
    await expect(read({ css: 'input' }, 'value', { frame: ['iframe[sandbox]'] })).rejects.toThrow(
      'frame_unavailable'
    )
    await expect(run({ action: 'click', locator: { role: 'link' } })).rejects.toThrow(
      'ambiguous_target'
    )
    expect(await run({ action: 'click', ref }, 'go-detail')).toBe('clicked')
    await view.waitForURL(origin + detail)
    expect(await run({ action: 'wait', url: origin + detail })).toBe('condition_met')
    expect(await run({ action: 'wait', loadState: 'networkidle' })).toBe('condition_met')
    expect(await read({ testId: 'price' }, 'textContent')).toBe(price)
    await expect(run({ action: 'click', ref })).rejects.toThrow('stale_ref')
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.navigationHistory.goBack()
    )
    await view.waitForURL(origin + '/')
    await expect(run({ action: 'click', locator: link }, 'go-detail')).rejects.toThrow(
      'duplicate_call'
    )
    const field = { label: '姓名' }
    await run({ action: 'fill', locator: field, text: '林' })
    await run({ action: 'append', locator: { placeholder: '请输入' }, text: '好' })
    expect(await read(field, 'value')).toBe('林好')
    await expect(run({ action: 'append', locator: field, text: 'x'.repeat(16) })).rejects.toThrow(
      'field_limit'
    )
    await run({ action: 'keypress', locator: field, key: 'End' })
    await run({ action: 'type', text: '小明' })
    expect(await read(field, 'value')).toBe('林好小明')
    await run({ action: 'keypress', key: 'Backspace' })
    expect(await read(field, 'value')).toBe('林好小')
    await run({ action: 'keypress', key: 'ControlOrMeta+A' })
    await run({ action: 'type', text: '新名字' })
    expect(await read(field, 'value')).toBe('新名字')
    const checkbox = { role: 'checkbox', name: '订阅' }
    for (const action of ['check', 'check', 'uncheck']) await run({ action, locator: checkbox })
    expect(await read({ css: '#subscribe:checked' }, 'count')).toBe('0')
    await run({
      action: 'select',
      locator: { role: 'combobox', name: '城市' },
      values: [{ label: '杭州' }]
    })
    expect(await read({ css: 'output' })).toBe('hz')
    await run({ action: 'append', locator: { css: '#editor' }, text: '续写' })
    expect(await read({ text: '原稿续写', exact: true })).toBe('原稿续写')
    expect(await read({ css: '#editor strong' })).toBe('原稿')
    const frame = ['iframe[title=面板]']
    await run({ action: 'fill', frame, locator: { label: '备注' }, text: '内页' })
    expect(await read({ role: 'textbox' }, 'value', { frame })).toBe('内页')
    const frameRef = (snapshot: unknown, name: string): string => {
      const ref = String(snapshot)
        .split('\n')
        .find((line) => line.includes('"' + name + '"') && line.includes('@e'))
        ?.match(/@e\d+/)?.[0]
      if (!ref) throw new Error('No frame reference for ' + name)
      return ref
    }
    const nested = await run({ action: 'snapshot' })
    const firstNote = frameRef(nested, '备注')
    await run({ action: 'append', ref: firstNote, text: '确认' })
    expect(await read({ role: 'textbox' }, 'value', { frame })).toBe('内页确认')
    await run({ action: 'click', ref: frameRef(nested, '处理') })
    expect(await read({ role: 'button' }, 'innerText', { frame })).toBe('已处理')
    await run({ action: 'click', locator: { css: '#reload-frame' } })
    await run({ action: 'wait', frame, locator: { label: '重载备注' } })
    await expect(run({ action: 'fill', ref: firstNote, text: '旧引用' })).rejects.toThrow(
      'stale_ref'
    )
    const secondNote = frameRef(await run({ action: 'snapshot' }), '重载备注')
    expect(secondNote).not.toBe(firstNote)
    await run({ action: 'click', locator: { css: '#replace-frame' } })
    await run({ action: 'wait', frame, locator: { label: '重建备注' } })
    await expect(run({ action: 'fill', ref: secondNote, text: '旧引用' })).rejects.toThrow(
      'stale_ref'
    )
    expect(await read({ label: '重建备注' }, 'value', { frame })).toBe('初始')
    await run({ action: 'click', locator: { text: '提交' } })
    await run({ action: 'click', locator: { css: '#next' }, timeoutMs: 2000 })
    await run({ action: 'wait', locator: { css: '#next' }, state: 'detached' })
    await run({ action: 'wait', locator: { css: 'button', hasText: '已保存' }, state: 'visible' })
    const canvas = { css: '#canvas' }
    await run({ action: 'hover', locator: canvas })
    const { bounds } = JSON.parse(String(await read(canvas, 'info')))
    const start = { x: Math.round(bounds.x) + 12, y: Math.round(bounds.y) + 12 }
    await run({ action: 'move', ...start })
    const hits = JSON.parse(String(await run({ action: 'read', property: 'info', ...start })))
    expect(hits[0]).toMatchObject({ tag: 'section', selector: '#canvas' })
    const marked = await run({ action: 'screenshot', ...start })
    if (typeof marked === 'string') throw new Error('Expected an annotated screenshot')
    const channels = await app.evaluate(
      ({ nativeImage, BrowserWindow }, data) => {
        const { width, height } = BrowserWindow.getAllWindows()[0].getContentBounds()
        const frame = nativeImage.createFromDataURL(data.url)
        const size = frame.getSize()
        const offset =
          (Math.round((data.y * size.height) / height) * size.width +
            Math.round((data.x * size.width) / width)) *
          4
        return [...frame.toBitmap().subarray(offset, offset + 3)]
      },
      { url: marked.imageUrl, ...start }
    )
    expect(channels[2]).toBeGreaterThan(180)
    expect(Math.max(channels[0], channels[1])).toBeLessThan(130)
    await run({ action: 'click', ...start })
    expect(await read(canvas, 'attribute', { attribute: 'title' })).toBe('clicked')
    await run({ action: 'double_click', locator: canvas })
    expect(await read(canvas)).toBe('double')
    await run({
      action: 'drag',
      path: [start, { x: start.x + 35, y: start.y + 25 }, { x: start.x + 65, y: start.y + 25 }]
    })
    expect(await read({ testId: 'dragged' })).toBe('double')
    const center = async (css: string): Promise<{ x: number; y: number }> => {
      const { bounds } = JSON.parse(String(await read({ css }, 'info')))
      return {
        x: Math.round(bounds.x + bounds.width / 2),
        y: Math.round(bounds.y + bounds.height / 2)
      }
    }
    const from = await center('#drag')
    const to = await center('#drop')
    await run({ action: 'drag', path: [from, { ...from, x: from.x + 10 }, to] })
    expect(await read({ css: '#drop' })).toBe('item')
    for (const options of [
      {},
      { fullPage: true },
      { locator: canvas },
      { clip: { ...start, width: 80, height: 60 } }
    ]) {
      const capture = await run({ action: 'screenshot', ...options })
      expect(capture).toMatchObject({
        imageUrl: expect.stringMatching(/^data:image\/jpeg;base64,\/9j\//)
      })
    }
    await run({ action: 'scroll', ...start, deltaY: 200 })
    await run({
      action: 'wait',
      locator: { css: 'body.scrolled' },
      state: 'attached',
      timeoutMs: 2000
    })
    await run({ action: 'scroll', locator: { css: '#bottom' } })
    // The host and both nested components use different DOM roots. Exercise
    // the same native focus and pointer paths as controls in the document.
    await view.evaluate(() => {
      const host = document.createElement('section')
      host.id = 'address-card'
      const card = host.attachShadow({ mode: 'open' })
      card.innerHTML = '<div id="fields"></div>'
      const fields = card.querySelector('div')!.attachShadow({ mode: 'open' })
      fields.innerHTML =
        '<span id="area">区县</span><input aria-labelledby="area"><button>应用地址</button>' +
        '<input type="password" hidden value="private-test-fixture">'
      const button = fields.querySelector('button')!
      button.onclick = () => {
        button.textContent = fields.querySelector('input')!.value
        const password = fields.querySelector<HTMLInputElement>('input[type=password]')!
        password.hidden = false
        password.focus()
      }
      document.body.append(host)
    })
    const area = { role: 'textbox', name: '区县', scope: '#address-card' }
    expect(await read(area, 'count')).toBe('1')
    await run({ action: 'fill', locator: area, text: '海' })
    await run({ action: 'keypress', locator: area, key: 'End' })
    await run({ action: 'type', text: '淀' })
    const apply = {
      css: '#address-card',
      steps: [{ method: 'find', locator: { role: 'button' } }]
    }
    await run({ action: 'click', locator: apply })
    expect(await read(apply)).toBe('海淀')
    await expect(run({ action: 'type', text: 'X' })).rejects.toThrow('user_required')
    await expect(run({ action: 'screenshot' })).rejects.toThrow('user_required')
    await view.evaluate(() => document.getElementById('address-card')!.remove())
    await run({ action: 'click', locator: { role: 'button', name: '登录' } })
    expect(await run({ action: 'snapshot' })).not.toContain('private-test-fixture')
    await expect(read({ css: '#pwd' }, 'value')).rejects.toThrow('user_required')
    await expect(run({ action: 'screenshot' })).rejects.toThrow('user_required')
    await expect(
      run({ action: 'wait', locator: { css: '#missing' }, timeoutMs: 50 })
    ).rejects.toThrow('condition_unmet')
  } finally {
    await application?.close()
    server.close()
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
})

import { randomInt, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, test, type ElectronApplication } from '@playwright/test'
import { build } from 'esbuild'
import type { BrowserHost } from './support/browserOperationsHost'
import { checkComponents } from './support/browserComponents'
import './support/browserFileTransfers'
import './support/browserInputEvents'

test.use({ trace: 'off', screenshot: 'off' })

test('BROWSER-P1-OPERATIONS follows live results, edits controls and operates the existing Electron page', async () => {
  const detail = '/article/' + randomUUID()
  const price = '¥' + randomInt(10000, 90000)
  const secondDetail = '/article/' + randomUUID()
  const secondPrice = '¥' + randomInt(1000, 9999)
  const detailRequests: string[] = []
  let unexpectedRequests = 0
  const server = createServer((request, response) => {
    if (request.url === '/blocked') unexpectedRequests++
    if (request.url === '/other') {
      detailRequests.push(request.url)
      response.writeHead(302, { Location: secondDetail })
      response.end()
      return
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    if (request.url === '/child') {
      response.end(`<!doctype html><body style="margin:0"><label>姓名<input id="name" oninput="this.title=String(Number(this.title)+1)"></label>
      <button onclick="this.textContent='已点'">内按钮</button>
      <iframe id="deep" srcdoc="<label>姓名<input id=deepfield></label>"></iframe></body>`)
      return
    }
    if (request.url === detail || request.url === secondDetail) {
      detailRequests.push(request.url)
      const actual = request.url === detail ? price : secondPrice
      response.end('<h1>详情</h1><span data-testid="price">' + actual + '</span>')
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
    const childOrigin = 'http://localhost:' + address.port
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
      args: [entry, '--site-per-process', '--user-data-dir=' + join(directory, 'profile')],
      env: {
        ...env,
        DASWORK_LOCAL_OPERATIONS_URL: origin + '/',
        DASWORK_TEST_FRAME_ORIGIN: childOrigin
      }
    })
    application = app
    const view = await app.firstWindow()
    await view.waitForURL(origin + '/')
    // This exercise measures a live cross-process child surface. Create
    // an actual desktop window without taking focus. Hidden/minimized
    // WebContentsViews are tested separately by BROWSER-P2 and BACKGROUND.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].showInactive())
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
    const rows = Array.from({ length: 5 }, (_, i) => ({
      name: i % 2 ? '蓝色' : '绿色',
      sku: randomUUID(),
      price: randomInt(100, 10000)
    }))
    await view.evaluate((items) => {
      const table = document.createElement('table')
      table.id = 'products'
      table.style.color = 'rgb(17, 19, 23)'
      for (const item of items) {
        const row = table.insertRow()
        row.setAttribute('data-testid', item.sku)
        row.insertCell().textContent = item.name
        row.insertCell().textContent = String(item.price)
      }
      document.body.append(table)
    }, rows)
    const query = (expression: string, options: object = {}): ReturnType<BrowserHost['invoke']> =>
      run({ action: 'evaluate', expression, ...options })
    const pageResult = await query(
      `Array.from(document.querySelectorAll('#products tr'), row => ({
        name: row.querySelector('td').textContent,
        sku: row.getAttribute('data-testid'),
        price: Number(row.querySelector('td:last-child').innerText) + arg.extra
      }))`,
      { arg: { extra: 7 } }
    )
    expect(JSON.parse(String(pageResult))).toEqual(rows.map((r) => ({ ...r, price: r.price + 7 })))
    expect(
      await query(
        '(data) => { const table = document.querySelector(data); return table.querySelectorAll("tr").length }',
        { arg: '#products' }
      )
    ).toBe(String(rows.length))
    const largeArray = Array.from({ length: 2001 }, (_, i) => i)
    const manyKeys = Object.fromEntries(largeArray.slice(0, 201).map((i) => ['item' + i, i]))
    expect(JSON.parse(String(await query('arg', { arg: largeArray })))).toEqual(
      largeArray.slice(0, 2000)
    )
    expect(Object.keys(JSON.parse(String(await query('arg', { arg: manyKeys }))))).toHaveLength(200)
    const depthSample = Array.from({ length: 10 }).reduce<unknown>((value) => [value], 'leaf')
    expect(await query('arg', { arg: depthSample })).toBe(
      '['.repeat(9) + '"[MaxDepth]"' + ']'.repeat(9)
    )
    const longText = rows[0].sku.repeat(5556)
    await view.evaluate((text) => {
      const extra = document.createElement('div')
      extra.id = 'projection'
      extra.hidden = true
      extra.textContent = text
      document.body.append(extra)
    }, longText)
    expect(
      JSON.parse(String(await query('document.getElementById("projection").textContent')))
    ).toBe(longText.slice(0, 200000) + '[Truncated]')
    await expect(
      query('() => { const t=document.getElementById("projection").textContent;return [t,t,t] }')
    ).rejects.toThrow('read_limit')
    await view.locator('#projection').evaluate((el) => el.remove())
    expect(await query('document.getElementById("absent")?.textContent.trim() ?? "none"')).toBe(
      '"none"'
    )
    expect(
      await query(
        'async () => (await document.getElementById("products")).getElementsByTagName("tr").length'
      )
    ).toBe(String(rows.length))
    expect(
      await query(
        '() => { const rows = document.getElementsByTagName("tr"); return [rows[0],rows[0]] }'
      )
    ).toContain('[Circular]')
    await expect(query('async () => await fetch("/blocked")')).rejects.toThrow('readonly_violation')
    const product = { css: '#products tr' }
    const firstRow = { locator: { ...product, nth: 0 } }
    expect(await query('row => getComputedStyle(row).getPropertyValue("color")', firstRow)).toBe(
      '"rgb(17, 19, 23)"'
    )
    expect(await query('row => getComputedStyle(row).display', firstRow)).toBe('"table-row"')
    expect(await query('document.querySelector("#products").style.color')).toBe('"rgb(17, 19, 23)"')
    expect(JSON.parse(String(await query('element.firstElementChild', firstRow)))).toEqual({
      id: '',
      tagName: 'TD',
      textContent: rows[0].name
    })
    await view
      .locator('#products td')
      .first()
      .evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        window.getSelection()!.removeAllRanges()
        window.getSelection()!.addRange(range)
      })
    const selection = await view.evaluate(() => window.getSelection()?.toString())
    expect(selection).toBe(rows[0].name)
    expect(JSON.parse(String(await query('document.getSelection()')))).toEqual({
      rangeCount: 1,
      isCollapsed: false,
      text: selection
    })
    expect(await query('getSelection().getRangeAt(0).toString()')).toBe(JSON.stringify(selection))
    await expect(query('getSelection().removeAllRanges()')).rejects.toThrow('readonly_violation')
    expect(await query('[9007199254740993n,-0xffn]')).toBe('["9007199254740993","-255"]')
    const measured = await query(
      'row => { const range = document.createRange(); range.selectNodeContents(row.firstElementChild); return [range.toString(), range.getBoundingClientRect().width > 0, range.collapsed] }',
      firstRow
    )
    expect(JSON.parse(String(measured))).toEqual([rows[0].name, true, false])
    const rangeCheck = await query(
      'row => { const range = document.createRange(); range.selectNodeContents(row); range.setEnd(row,1); return [range.toString(),range.endOffset,range.intersectsNode(row.lastElementChild),range.isPointInRange(row, 1)] }',
      firstRow
    )
    expect(JSON.parse(String(rangeCheck))).toEqual([rows[0].name, 1, false, true])
    await expect(
      query(
        'row => { const r = document.createRange(); r.selectNodeContents(row); r.setEnd(document.body,1); return r.toString() }',
        firstRow
      )
    ).rejects.toThrow('user_required')
    expect(await view.evaluate(() => window.getSelection()?.toString())).toBe(selection)
    await view.evaluate(() => {
      const input = document.createElement('textarea')
      input.id = 'private-selection'
      input.value = 'private'
      document.body.append(input)
      input.focus()
      input.select()
    })
    await expect(query('getSelection().toString()')).rejects.toThrow('user_required')
    await view.locator('#private-selection').evaluate((el) => el.remove())
    await expect(
      query(
        'row => { const r = document.createRange(); r.selectNodeContents(row); r.deleteContents() }',
        firstRow
      )
    ).rejects.toThrow('readonly_violation')
    await expect(
      query(
        '() => {const r=document.createRange();r.selectNodeContents(document.body);return r.toString()}'
      )
    ).rejects.toThrow('user_required')
    await expect(query('getComputedStyle(element).backgroundImage', firstRow)).rejects.toThrow(
      'readonly_violation'
    )
    const group = { ...product, hasText: '蓝色' }
    const all = (
      expression: string,
      locator: object = product
    ): ReturnType<BrowserHost['invoke']> =>
      run({ action: 'evaluateAll', expression, locator, timeoutMs: 1000 })
    expect(await query('document.querySelector("#none")')).toBe('null')
    expect(await query('[arg[0], undefined, 1/0, null]', { arg: ['空'] })).toBe(
      '["空",null,null,null]'
    )
    expect(await query('element.getAttribute("title")', { locator: { ...group, nth: 0 } })).toBe(
      'null'
    )
    await expect(query('element.id', { locator: group })).rejects.toThrow('ambiguous_target')
    await expect(query('element.id', { locator: { css: '#none' }, timeoutMs: 30 })).rejects.toThrow(
      'condition_unmet'
    )
    expect(await all('rows => rows.map(r => r.getAttribute("data-testid"))')).toBe(
      JSON.stringify(rows.map((r) => r.sku))
    )
    expect(
      await query('(el, tax) => Number(el.lastElementChild.textContent) + tax', {
        locator: { ...product, nth: 0 },
        arg: 3
      })
    ).toBe(String(rows[0].price + 3))
    await expect(query('() => { document.body.remove(); return 1 }')).rejects.toThrow(
      'readonly_violation'
    )
    expect(await all('elements.map(row => row.id)', { css: '#none' })).toBe('[]')
    const item = { css: '#products', steps: [{ method: 'find', locator: group }], nth: -1 }
    expect(await query('element.getAttribute("data-testid")', { locator: item })).toBe(
      JSON.stringify(rows[3].sku)
    )
    expect(await all('elements.map(row => row.getAttribute("data-testid"))', group)).toBe(
      JSON.stringify([rows[1].sku, rows[3].sku])
    )
    expect(
      await all(
        'elements.reduce((total, row) => total + Number(row.lastElementChild.textContent), 0)'
      )
    ).toBe(String(rows.reduce((total, row) => total + row.price, 0)))
    const before = await view.evaluate(() => {
      const table = document.getElementById('products')!
      table.addEventListener('click', () => {
        table.dataset.clicked = '1'
      })
      localStorage.setItem('guard', 'unchanged')
      return table.outerHTML
    })
    for (const expression of [
      'document.body.innerText = "changed"',
      'document.querySelector("#products").click()',
      'document.querySelector("#products").remove()',
      'location.href = "/blocked"',
      'localStorage.setItem("guard", "changed")',
      'fetch("/blocked")',
      'document.cookie',
      'document.querySelector("input[value]")',
      'arg["constructor"]',
      'import("/blocked")'
    ])
      await expect(query(expression, { arg: {} })).rejects.toThrow('readonly_violation')
    await expect(query('element.remove()', { locator: item })).rejects.toThrow('readonly_violation')
    await expect(all('elements.map(row => row.remove())')).rejects.toThrow('readonly_violation')
    await expect(query('document.querySelector("#pwd").value')).rejects.toThrow('user_required')
    await expect(query('document.')).rejects.toThrow('invalid_expression')
    expect(view.url()).toBe(origin + '/')
    expect(
      await view.evaluate(() => [
        document.getElementById('products')!.outerHTML,
        localStorage.getItem('guard')
      ])
    ).toEqual([before, 'unchanged'])
    expect(unexpectedRequests).toBe(0)
    const replacement = randomUUID()
    await view
      .locator('#products tr')
      .nth(3)
      .evaluate((row, sku) => {
        const other = row.cloneNode(true) as HTMLElement
        other.dataset.testid = sku
        row.replaceWith(other)
      }, replacement)
    expect(await query('element.getAttribute("data-testid")', { locator: item })).toBe(
      JSON.stringify(replacement)
    )
    await view.locator('#products').evaluate((table) => table.remove())
    await view.evaluate(async (src) => {
      const el = document.createElement('iframe')
      el.width = '650'
      el.height = '250'
      el.src = src
      el.id = 'foreign'
      const loaded = new Promise<void>((resolve) => {
        el.onload = () => resolve()
      })
      document.body.prepend(el)
      await loaded
    }, childOrigin + '/child')
    const separateProcess = await app.evaluate(({ BrowserWindow }, url) => {
      const main = BrowserWindow.getAllWindows()[0].webContents.mainFrame
      const child = main.frames.find((frame) => frame.url === url)
      return !!child && child.processId !== main.processId
    }, childOrigin + '/child')
    expect(separateProcess).toBe(true)
    const foreign = { frame: ['#foreign'], locator: { label: '姓名' } }
    const setFrameOrigin = (value: string): Promise<void> =>
      app.evaluate((_, allowed) => {
        process.env.DASWORK_TEST_FRAME_ORIGIN = allowed
      }, value)
    await setFrameOrigin('')
    await expect(run({ action: 'read', ...foreign, property: 'value' })).rejects.toThrow(
      'navigation_denied'
    )
    await expect(run({ action: 'fill', ...foreign, text: '拒绝' })).rejects.toThrow(
      'navigation_denied'
    )
    await setFrameOrigin(childOrigin)
    await run({ action: 'wait', ...foreign, timeoutMs: 1500 })
    await run({ action: 'fill', ...foreign, text: '框架' })
    expect(await query('element.value', foreign)).toBe(JSON.stringify('框架'))
    expect(
      await run({ action: 'read', ...foreign, property: 'attribute', attribute: 'title' })
    ).toBe('1')
    expect(await read({ css: '#name' }, 'value')).toBe('')
    const deep = { ...foreign, frame: ['#foreign', '#deep'] }
    await run({ action: 'type', ...deep, text: '内层' })
    expect(await run({ action: 'read', ...deep, property: 'value' })).toBe('内层')
    expect(await run({ action: 'screenshot', ...foreign })).toHaveProperty('imageUrl')
    const childButton = { frame: foreign.frame, locator: { role: 'button' } }
    await run({ action: 'click', ...childButton })
    expect(await run({ action: 'read', ...childButton, property: 'innerText' })).toBe('已点')
    await setFrameOrigin('')
    await expect(run({ action: 'read', ...foreign, property: 'value' })).rejects.toThrow(
      'navigation_denied'
    )
    await setFrameOrigin(childOrigin)
    // The old document can never service a queued write on the replacement.
    const delayed = run({
      action: 'fill',
      frame: foreign.frame,
      locator: { css: '#late-child' },
      text: '错误',
      timeoutMs: 3000
    })
    const blocked = expect(delayed).rejects.toThrow(
      /document_changed|frame_unavailable|browser_unavailable/
    )
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].webContents.debugger.isAttached()
        )
      )
      .toBe(true)
    await view.locator('#foreign').evaluate(async (el: HTMLIFrameElement) => {
      const loaded = new Promise<void>((resolve) => {
        el.onload = () => resolve()
      })
      el.srcdoc = '<input id=late-child value=新文档>'
      await loaded
    })
    await blocked
    expect(await read({ css: '#late-child' }, 'value', { frame: foreign.frame })).toBe('新文档')
    await view.locator('#foreign').evaluate(async (el: HTMLIFrameElement) => {
      const loaded = new Promise<void>((resolve) => {
        el.onload = () => resolve()
      })
      el.setAttribute('sandbox', '')
      el.srcdoc = '<input id=late-child value=受限>'
      await loaded
    })
    await expect(read({ css: '#late-child' }, 'value', { frame: foreign.frame })).rejects.toThrow(
      'frame_unavailable'
    )
    await view.locator('#foreign').evaluate((el) => el.remove())
    await expect(run({ action: 'read', ...foreign, property: 'value' })).rejects.toThrow(
      'target_not_found'
    )
    expect(await read({ css: '#name' }, 'value')).toBe('')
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
    // Select the other item from the restored list. Only the server knows
    // the redirect target. Check visits before replaying browser history.
    expect(await run({ action: 'snapshot' })).toContain('其他商品')
    await run({
      action: 'click',
      locator: { role: 'link', name: '其他商品', exact: true },
      expectNavigation: { url: '**/article/*', waitUntil: 'load' }
    })
    await expect(view).toHaveURL(origin + secondDetail)
    expect(await read({ testId: 'price' }, 'textContent')).toBe(secondPrice)
    expect(detailRequests).toEqual([detail, '/other', secondDetail])
    const history = (direction: 'back' | 'forward' | 'reload'): Promise<void> =>
      app.evaluate(({ BrowserWindow }, direction) => {
        const wc = BrowserWindow.getAllWindows()[0].webContents
        if (direction === 'reload') wc.reload()
        else if (direction === 'back') wc.navigationHistory.goBack()
        else wc.navigationHistory.goForward()
      }, direction)
    await history('back')
    await view.waitForURL(origin + '/')
    await history('forward')
    await view.waitForURL(origin + secondDetail)
    const loaded = view.waitForEvent('load')
    await history('reload')
    await loaded
    expect(await read({ testId: 'price' }, 'textContent')).toBe(secondPrice)
    await history('back')
    await view.waitForURL(origin + '/')
    // Distinguish a timeout before dispatch from a rejected edit or a
    // covered target. No action may reach the button below the overlay.
    await view.evaluate(() => {
      const fixture = document.createElement('div')
      fixture.id = 'blocked-controls'
      fixture.innerHTML =
        '<input id="fixed" readonly value="不可编辑"><button hidden id="hidden-action">隐藏</button><div style="position:relative;width:max-content"><button id="covered">被遮挡</button><div style="position:absolute;inset:0"></div></div>'
      fixture.dataset.events = ''
      for (const event of ['input', 'click'])
        fixture.addEventListener(event, () => {
          fixture.dataset.events += event
        })
      document.body.prepend(fixture)
    })
    for (const css of ['#next', '#hidden-action']) {
      await expect(run({ action: 'click', locator: { css }, timeoutMs: 250 })).rejects.toThrow(
        'condition_unmet'
      )
    }
    await expect(
      run({ action: 'fill', locator: { css: '#fixed' }, text: '不可覆盖' })
    ).rejects.toThrow('readonly')
    await expect(run({ action: 'click', locator: { css: '#covered' } })).rejects.toThrow(
      'target_obscured'
    )
    await expect(view.locator('#blocked-controls')).toHaveAttribute('data-events', '')
    await expect(view.locator('#fixed')).toHaveValue('不可编辑')
    await expect(view.locator('#next')).toBeDisabled()
    await view.locator('#blocked-controls').evaluate((el) => el.remove())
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
    await checkComponents(view, run)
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

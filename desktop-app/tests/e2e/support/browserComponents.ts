import { expect, type Page } from '@playwright/test'
import type { BrowserHost } from './browserOperationsHost'

type Run = (operation: object) => ReturnType<BrowserHost['invoke']>

export async function checkComponents(view: Page, run: Run): Promise<void> {
  await view.evaluate(() => {
    const fixture = document.createElement('div')
    fixture.id = 'components'
    fixture.style.cssText = 'position:fixed;inset:10px;z-index:100;background:white'
    fixture.innerHTML =
      '<input aria-label="配送地址" value="外部"><input id="move-in" aria-label="可移动">' +
      '<div id="address"><input slot="field" aria-label="配送地址" id="chosen"></div>'
    const open = fixture.querySelector('#address')!.attachShadow({ mode: 'open' })
    open.innerHTML =
      '<section id="delivery"><slot name="field"></slot></section>' +
      '<div id="sealed" tabindex="0"></div>'
    document.body.append(fixture)
  })
  const field = { role: 'textbox', name: '配送地址', exact: true }
  const chosen = { ...field, scope: '#delivery' }
  const read = (locator: object, property = 'value'): ReturnType<Run> =>
    run({ action: 'read', locator, property })
  expect(await read(field, 'count')).toBe('2')
  await expect(run({ action: 'fill', locator: field, text: '错' })).rejects.toThrow(
    'ambiguous_target'
  )
  const info = JSON.parse(String(await read(chosen, 'info')))
  expect(info.selector).toBe('#chosen')
  const point = {
    x: Math.round(info.bounds.x + 8),
    y: Math.round(info.bounds.y + 8)
  }
  const hits = JSON.parse(String(await run({ action: 'read', property: 'info', ...point })))
  expect(hits[0]).toMatchObject({ selector: info.selector, bounds: info.bounds })
  await run({ action: 'click', ...point })
  await run({ action: 'type', text: '海' })
  const fromSlot = { css: 'slot[name=field]', steps: [{ method: 'find', locator: field }] }
  await run({ action: 'keypress', locator: fromSlot, key: 'End' })
  await run({ action: 'type', text: '口' })
  expect(await read(chosen)).toBe('海口')
  expect(await read({ ...field, nth: 0 })).toBe('外部')
  expect(await run({ action: 'screenshot', ...point })).toHaveProperty('imageUrl')
  await view.locator('#chosen').evaluate((el) => el.setAttribute('type', 'password'))
  await expect(read({ css: '#chosen' })).rejects.toThrow('user_required')
  await expect(run({ action: 'click', ...point })).rejects.toThrow('user_required')
  await expect(run({ action: 'screenshot' })).rejects.toThrow('user_required')
  await view.locator('#chosen').evaluate((el) => el.setAttribute('type', 'text'))

  const ref = String(await run({ action: 'snapshot', text: '可移动' })).match(/@e\d+/)?.[0]
  expect(ref).toBeTruthy()
  const closed = await view.evaluate(async () => {
    const host = document.querySelector('#address')!.shadowRoot!.querySelector('#sealed')!
    const hidden = host.attachShadow({ mode: 'closed', delegatesFocus: true })
    hidden.innerHTML =
      '<input aria-label="封闭字段" value="私有内容"><input type="password">' +
      '<span>隐藏短语</span>'
    const input = hidden.querySelector('input')!
    const frame = document.createElement('iframe')
    frame.srcdoc = '<label>封闭子页<input></label>'
    const loaded = new Promise<void>((resolve) => {
      frame.onload = () => resolve()
    })
    hidden.append(document.getElementById('move-in')!, frame)
    await loaded
    for (const event of ['input', 'click', 'keydown'])
      hidden.addEventListener(event, () => {
        document.body.dataset.sealed = event
      })
    input.focus()
    const rect = input.getBoundingClientRect()
    return { x: Math.round(rect.x + 10), y: Math.round(rect.y + 10) }
  })
  await expect(run({ action: 'read', ref, property: 'value' })).rejects.toThrow('user_required')
  expect(await read({ role: 'textbox', name: '封闭字段' }, 'count')).toBe('0')
  const text = String(await run({ action: 'snapshot' }))
  expect(text).toContain('配送地址')
  expect(text).not.toMatch(/封闭字段|封闭子页|私有内容|隐藏短语|可移动/u)
  expect(await read({ css: '#sealed' }, 'innerText')).not.toContain('隐藏短语')
  await expect(run({ action: 'wait', waitFor: '隐藏短语', timeoutMs: 100 })).rejects.toThrow(
    'condition_unmet'
  )
  for (const op of [
    { action: 'keypress', key: 'x' },
    { action: 'type', text: 'x' },
    { action: 'click', ...closed },
    { action: 'drag', path: [point, closed, point] },
    { action: 'click', locator: { css: '#sealed' } },
    { action: 'screenshot' },
    { action: 'screenshot', ...closed },
    { action: 'screenshot', locator: { css: '#sealed' } }
  ])
    await expect(run(op), JSON.stringify(op)).rejects.toThrow('user_required')
  expect(await view.locator('body').getAttribute('data-sealed')).toBeNull()
  await run({ action: 'click', locator: chosen })
  await run({ action: 'keypress', locator: chosen, key: 'End' })
  await run({ action: 'type', text: '市' })
  expect(await read(chosen)).toBe('海口市')
  await view.evaluate(() => document.getElementById('components')!.remove())
}

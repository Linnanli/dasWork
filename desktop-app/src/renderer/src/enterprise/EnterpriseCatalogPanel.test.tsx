// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EnterpriseCatalogPanel } from './EnterpriseCatalogPanel'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let root: Root, container: HTMLDivElement
const refresh = vi.fn(),
  select = vi.fn()
const view = (selection = 'UNSELECTED', id: string | null = null): unknown => ({
  ok: true,
  catalog: {
    policyEpoch: '7',
    catalogVersion: '9',
    models: [{ id: '42', displayName: '受管模型', capabilityDigest: 'a'.repeat(64) }]
  },
  selectedModelId: id,
  selection
})
beforeEach(() => {
  refresh.mockReset().mockResolvedValue(view())
  select.mockReset().mockResolvedValue(view('SELECTED', '42'))
  Object.defineProperty(window, 'desktopApp', {
    value: { enterpriseCatalog: { refresh, select } },
    configurable: true
  })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})
async function mount(): Promise<void> {
  await act(async () => {
    root.render(<EnterpriseCatalogPanel />)
    await Promise.resolve()
  })
}
it('requires explicit selection and sends only the approved current metadata', async () => {
  await mount()
  const element = container.querySelector('select')!
  expect(element.value).toBe('')
  expect(select).not.toHaveBeenCalled()
  await act(async () => {
    element.value = '42'
    element.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(select).toHaveBeenCalledWith({
    requestId: expect.any(String),
    modelId: '42',
    policyEpoch: '7',
    catalogVersion: '9',
    capabilityDigest: 'a'.repeat(64)
  })
  expect(element.value).toBe('42')
})
it('shows mandatory reselection and never picks an available model on refresh', async () => {
  await mount()
  refresh.mockResolvedValueOnce(view('MODEL_RESELECT_REQUIRED'))
  await act(async () => container.querySelector('button')!.click())
  expect(container.textContent).toContain('请重新选择')
  expect(container.querySelector('select')!.value).toBe('')
  expect(select).not.toHaveBeenCalled()
})
it('clears visible model metadata on failed refresh', async () => {
  await mount()
  refresh.mockResolvedValueOnce({ ok: false, code: 'AUTH_CHANGED' })
  await act(async () => container.querySelector('button')!.click())
  expect(container.querySelector('select')).toBeNull()
  expect(container.textContent).toContain('暂时无法核验')
})
it('discards a response after the authenticated view unmounts', async () => {
  let finish!: (value: unknown) => void
  refresh.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      })
  )
  await mount()
  await act(async () => root.render(null))
  await act(async () => finish(view('SELECTED', '42')))
  expect(container.textContent).toBe('')
})

it('publishes readiness only from a verified selected model and withdraws it during a fresh read', async () => {
  const readiness = vi.fn()
  await act(async () => root.render(<EnterpriseCatalogPanel onSelectionChange={readiness} />))
  expect(readiness).toHaveBeenLastCalledWith(false)
  const element = container.querySelector('select')!
  await act(async () => {
    element.value = '42'
    element.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(readiness).toHaveBeenLastCalledWith(true)
  let done!: (value: unknown) => void
  refresh.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        done = resolve
      })
  )
  await act(async () => container.querySelector('button')!.click())
  expect(readiness).toHaveBeenLastCalledWith(false)
  await act(async () => done(view('MODEL_RESELECT_REQUIRED')))
  expect(readiness).toHaveBeenLastCalledWith(false)
})
it('invalidates the account view on a current catalog authority failure', async () => {
  const invalid = vi.fn()
  refresh.mockResolvedValueOnce({ ok: false, code: 'AUTH_CHANGED' })
  await act(async () => root.render(<EnterpriseCatalogPanel onSessionInvalid={invalid} />))
  expect(invalid).toHaveBeenCalledOnce()
})

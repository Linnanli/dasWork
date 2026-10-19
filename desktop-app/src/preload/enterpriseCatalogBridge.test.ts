import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { createEnterpriseCatalogBridge } from './enterpriseCatalogBridge'

it('uses only fixed catalog channels and rejects extra caller authority fields', async () => {
  const invoke = vi.fn().mockResolvedValue({ ok: false, code: 'AUTH_UNAVAILABLE' }),
    api = createEnterpriseCatalogBridge(invoke)
  expect(await api.refresh({ requestId: randomUUID() })).toEqual({
    ok: false,
    code: 'AUTH_UNAVAILABLE'
  })
  expect(invoke.mock.calls[0][0]).toBe('enterprise-catalog:refresh')
  const input = { requestId: randomUUID(), token: 'private', endpoint: 'https://private' }
  expect(await api.refresh(input)).toEqual({ ok: false, code: 'INVALID_REQUEST' })
  expect(invoke).toHaveBeenCalledTimes(1)
})
it('rejects unexpected secret results and sanitizes thrown transport errors', async () => {
  const invoke = vi
      .fn()
      .mockResolvedValue({ ok: false, code: 'AUTH_UNAVAILABLE', token: 'secret' }),
    api = createEnterpriseCatalogBridge(invoke)
  expect(await api.refresh({ requestId: randomUUID() })).toEqual({
    ok: false,
    code: 'CATALOG_UNAVAILABLE'
  })
  invoke.mockRejectedValueOnce(new Error('sensitive config'))
  expect(await api.refresh({ requestId: randomUUID() })).toEqual({
    ok: false,
    code: 'CATALOG_UNAVAILABLE'
  })
})

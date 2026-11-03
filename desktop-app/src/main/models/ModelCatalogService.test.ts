import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EnterpriseCatalog, EnterpriseCatalogSelection } from './ModelCatalogContracts'
import type { PrivateSession } from '../auth/SessionStore'
import { ModelCatalogService } from './ModelCatalogService'

let service: ModelCatalogService, session: PrivateSession, catalog: EnterpriseCatalog
const transport = vi.fn<typeof fetch>(),
  verify = vi.fn<() => Promise<boolean>>()
const request = (): { requestId: string } => ({ requestId: randomUUID() })
const select = (): EnterpriseCatalogSelection => ({
  ...request(),
  modelId: '42',
  policyEpoch: catalog.policyEpoch,
  catalogVersion: catalog.catalogVersion,
  capabilityDigest: catalog.models[0].capabilityDigest
})
const response = (data: unknown): Response =>
  new Response(JSON.stringify({ code: 200, msg: '', data }))
beforeEach(() => {
  session = {
    baseUrl: 'https://enterprise.test',
    token: 'private-unit-token',
    enterpriseId: randomUUID(),
    sessionRef: randomUUID(),
    purpose: 'NORMAL',
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    user: {
      id: '7',
      login: 'member',
      name: 'Member',
      role: 'EMPLOYEE',
      state: 'ACTIVE',
      version: 1
    }
  }
  catalog = {
    schemaVersion: 2,
    enterpriseId: session.enterpriseId,
    policyEpoch: '1',
    catalogVersion: '1',
    organizationVersion: '1',
    defaultModelId: '42',
    models: [
      {
        id: '42',
        alias: 'stable',
        displayName: 'Model',
        revision: '2',
        configurationCommandId: '11111111-1111-4111-8111-111111111111',
        route: 'dw-model-42',
        capabilityDigest: 'a'.repeat(64),
        capabilities: {
          inputTypes: ['TEXT'],
          requiredCapabilities: ['TOOLS'],
          contextTokens: 8192,
          maxOutputTokens: 1024
        }
      }
    ],
    reasonCodes: [],
    observedAt: new Date().toISOString(),
    runtimeQualified: false
  }
  transport.mockReset()
  verify.mockReset()
  verify.mockResolvedValue(true)
  transport.mockImplementation(async () => response(catalog))
  service = new ModelCatalogService({
    allowLoopback: false,
    verifySession: verify,
    fetch: transport
  })
  service.updateSession(session)
})
// DTO fixtures exercise selection rules, not a trusted production model/runtime qualification.
describe('Main enterprise catalog ownership and current selection', () => {
  it('feeds the original model selector without an implicit default or private configuration', async () => {
    expect(await service.listModels()).toEqual({
      models: [{ id: '42', displayName: 'Model', inputModalities: ['text'], isDefault: false }]
    })
    expect(await service.setSelectedModel('42')).toEqual({ selectedModelId: '42' })
    expect(await service.requireSelectedModel('42')).toBe('42')
    await expect(service.requireSelectedModel('unmanaged')).rejects.toThrow('获准')
    const publicModels = JSON.stringify(await service.listModels())
    for (const privateValue of [
      session.token,
      catalog.models[0].configurationCommandId,
      catalog.models[0].route
    ])
      expect(publicModels).not.toContain(privateValue)
  })
  it('rejects a selector choice when the displayed catalog changes before selection', async () => {
    await service.listModels()
    catalog = { ...catalog, catalogVersion: '2' }
    await expect(service.setSelectedModel('42')).rejects.toThrow('重新选择')
    await expect(service.requireSelectedModel()).rejects.toThrow('先选择')
    await service.listModels()
    expect(await service.setSelectedModel('42')).toEqual({ selectedModelId: '42' })
  })
  it('does not transfer the displayed catalog across a logout and replacement login', async () => {
    await service.listModels()
    service.updateSession(null)
    service.updateSession({ ...session, sessionRef: randomUUID() })
    await expect(service.setSelectedModel('42')).rejects.toThrow('先刷新')
    expect(transport).toHaveBeenCalledTimes(1)
  })
  it('reads only the fixed control route with private token; never auto-selects the default', async () => {
    const result = await service.execute('refresh', request())
    expect(result).toMatchObject({
      ok: true,
      selectedModelId: null,
      selection: 'UNSELECTED',
      catalog: { runtimeQualified: false }
    })
    expect(transport).toHaveBeenCalledWith(
      'https://enterprise.test/desktop/ai/models',
      expect.objectContaining({
        method: 'GET',
        redirect: 'error',
        credentials: 'omit',
        headers: { Authorization: 'Bearer private-unit-token' }
      })
    )
    expect(JSON.stringify(result)).not.toContain(session.token)
  })
  it('selects only against freshly verified policy and capability digest', async () => {
    expect(await service.execute('select', select())).toMatchObject({
      ok: true,
      selectedModelId: '42',
      selection: 'SELECTED'
    })
    expect(verify).toHaveBeenCalledTimes(1)
  })
  it('refreshes current generation authority and uses only the explicit current choice', async () => {
    expect(await service.currentGenerationSelection()).toBeNull()
    expect(transport).toHaveBeenCalledTimes(1)
    await service.execute('select', select())
    catalog.policyEpoch = '2'
    catalog.catalogVersion = '3'
    expect(await service.currentGenerationSelection()).toEqual({
      schemaVersion: 2,
      modelId: '42',
      revision: '2',
      configurationCommandId: catalog.models[0].configurationCommandId,
      route: 'dw-model-42',
      policyEpoch: '2',
      catalogVersion: '3',
      capabilityDigest: 'a'.repeat(64)
    })
    expect(transport).toHaveBeenCalledTimes(3)
    expect(verify).toHaveBeenCalledTimes(3)
    catalog.models[0].capabilityDigest = 'b'.repeat(64)
    expect(await service.currentGenerationSelection()).toBeNull()
  })
  it('requires explicit reselection after a saved configuration changes at the same route', async () => {
    await service.execute('select', select())
    catalog.models[0].configurationCommandId = randomUUID()
    catalog.models[0].capabilityDigest = 'c'.repeat(64)
    expect(await service.currentGenerationSelection()).toBeNull()
    await service.execute('select', select())
    expect(await service.currentGenerationSelection()).toMatchObject({
      schemaVersion: 2,
      configurationCommandId: catalog.models[0].configurationCommandId,
      route: 'dw-model-42'
    })
  })
  it('cannot reuse generation selection after a failed authority read or late logout', async () => {
    await service.execute('select', select())
    verify.mockResolvedValueOnce(false)
    await expect(service.currentGenerationSelection()).rejects.toThrow(
      'Current catalog unavailable'
    )
    expect(await service.currentGenerationSelection()).toBeNull()
    let finish!: (value: Response) => void
    transport.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    const pending = service.currentGenerationSelection()
    const rejected = expect(pending).rejects.toThrow('Current catalog unavailable')
    await vi.waitFor(() => expect(finish).toBeDefined())
    service.updateSession(null)
    finish(response(catalog))
    await rejected
  })
  it('clears the model when removed, even if another model and default remain', async () => {
    await service.execute('select', select())
    catalog.models = [{ ...catalog.models[0], id: '43', alias: 'other', route: 'dw-model-43' }]
    catalog.defaultModelId = '43'
    expect(await service.execute('refresh', request())).toMatchObject({
      ok: true,
      selectedModelId: null,
      selection: 'MODEL_RESELECT_REQUIRED'
    })
  })
  it('clears the previous choice on a stale selection request', async () => {
    await service.execute('select', select())
    const choice = select()
    catalog.policyEpoch = '2'
    expect(await service.execute('select', choice)).toMatchObject({
      ok: true,
      selectedModelId: null,
      selection: 'MODEL_RESELECT_REQUIRED'
    })
  })
  it('requires explicit reselection when revision capabilities change', async () => {
    await service.execute('select', select())
    catalog.models[0].capabilityDigest = 'b'.repeat(64)
    catalog.models[0].revision = '3'
    expect(await service.execute('refresh', request())).toMatchObject({
      ok: true,
      selectedModelId: null,
      selection: 'MODEL_RESELECT_REQUIRED'
    })
  })
  it('retains a valid explicit choice when unrelated policy state changes', async () => {
    await service.execute('select', select())
    catalog.policyEpoch = '2'
    service.updateSession({ ...session, user: { ...session.user } })
    expect(await service.execute('refresh', request())).toMatchObject({
      ok: true,
      selectedModelId: '42',
      selection: 'SELECTED'
    })
  })
  it('checks remote session on every refresh and fails closed on unreadable authority', async () => {
    await service.execute('select', select())
    verify.mockResolvedValueOnce(false)
    expect(await service.execute('refresh', request())).toEqual({
      ok: false,
      code: 'AUTH_UNAVAILABLE'
    })
    expect(await service.execute('refresh', request())).toMatchObject({ selectedModelId: null })
  })
  it('discards a late catalog after logout without delivering its models', async () => {
    let finish!: (value: Response) => void
    transport.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    const pending = service.execute('refresh', request())
    await vi.waitFor(() => expect(transport).toHaveBeenCalled())
    service.updateSession(null)
    finish(response(catalog))
    expect(await pending).toEqual({ ok: false, code: 'AUTH_CHANGED' })
  })
  it('does not transfer selection to a new source or subject', async () => {
    await service.execute('select', select())
    session = { ...session, sessionRef: randomUUID(), user: { ...session.user, id: '8' } }
    service.updateSession(session)
    expect(await service.execute('refresh', request())).toMatchObject({
      selectedModelId: null,
      selection: 'UNSELECTED'
    })
  })
  it('rejects restricted sessions before any catalog transport', async () => {
    service.updateSession({ ...session, purpose: 'PASSWORD_CHANGE' })
    expect(await service.execute('refresh', request())).toEqual({
      ok: false,
      code: 'AUTH_UNAVAILABLE'
    })
    expect(transport).not.toHaveBeenCalled()
  })
  it('rejects endpoint/credential fields, duplicate identity and foreign enterprise data', async () => {
    for (const bad of [
      { ...catalog, apiKey: 'private' },
      { ...catalog, schemaVersion: 1 },
      { ...catalog, models: [{ ...catalog.models[0], priceRevision: '3' }] },
      { ...catalog, models: [{ ...catalog.models[0], route: 'dw-model-43' }] },
      { ...catalog, models: [{ ...catalog.models[0], revision: '9223372036854775808' }] },
      { ...catalog, enterpriseId: randomUUID() },
      { ...catalog, models: [...catalog.models, catalog.models[0]] },
      { ...catalog, models: [{ ...catalog.models[0], endpoint: 'https://private.test' }] }
    ]) {
      transport.mockResolvedValueOnce(response(bad))
      expect(await service.execute('refresh', request())).toEqual({
        ok: false,
        code: 'CATALOG_UNAVAILABLE'
      })
    }
  })
  it('rejects caller-selected subject/config fields before authority or network', async () => {
    expect(await service.execute('refresh', { ...request(), userId: '8' })).toEqual({
      ok: false,
      code: 'INVALID_REQUEST'
    })
    expect(transport).not.toHaveBeenCalled()
    expect(verify).not.toHaveBeenCalled()
  })
  it('bounds response bytes and propagates neither server errors nor secrets', async () => {
    transport.mockResolvedValueOnce(new Response('x'.repeat(4 * 1024 * 1024 + 1)))
    expect(await service.execute('refresh', request())).toEqual({
      ok: false,
      code: 'CATALOG_UNAVAILABLE'
    })
    transport.mockResolvedValueOnce(new Response('secret backend text', { status: 503 }))
    expect(await service.execute('refresh', request())).toEqual({
      ok: false,
      code: 'CATALOG_UNAVAILABLE'
    })
  })
})

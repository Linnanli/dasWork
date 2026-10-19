import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createEnterpriseAuthBridge } from './enterpriseAuthBridge'
import { enterpriseAuthChannels, enterpriseMessages } from '../shared/enterpriseAuthApi'

const signedOut = {
  ok: true,
  state: { mode: 'enterprise', status: 'signed-out', user: null, expiresAt: null, errorCode: null }
}
describe('enterprise preload whitelist', () => {
  it('relays plain request correlation and cancel across the context bridge', async () => {
    const invoke = vi.fn().mockResolvedValue(signedOut),
      bridge = createEnterpriseAuthBridge(invoke),
      requestId = randomUUID()
    await bridge.login({ login: 'employee', password: 'synthetic' }, { requestId })
    await bridge.cancel(requestId)
    expect(invoke.mock.calls).toEqual([
      [
        enterpriseAuthChannels.login,
        { requestId, input: { login: 'employee', password: 'synthetic' } }
      ],
      [enterpriseAuthChannels.cancel, { requestId }]
    ])
  })
  it('rejects renderer-controlled URL, token, command identity and expected version before invoking Main', async () => {
    const invoke = vi.fn(),
      bridge = createEnterpriseAuthBridge(invoke)
    await expect(
      bridge.login({
        login: 'employee',
        password: 'synthetic',
        baseUrl: 'https://evil.test'
      } as never)
    ).rejects.toThrow(enterpriseMessages.INVALID_REQUEST)
    await expect(
      bridge.ownPassword({
        oldPassword: 'old',
        password: 'new',
        token: 'forged',
        expectedVersion: '999',
        commandId: randomUUID()
      } as never)
    ).rejects.toThrow(enterpriseMessages.INVALID_REQUEST)
    expect(invoke).not.toHaveBeenCalled()
  })
  it('blocks private metadata in the returned DTO before it reaches Renderer', async () => {
    const invoke = vi
      .fn()
      .mockResolvedValue({ ...signedOut, state: { ...signedOut.state, token: 'must-not-escape' } })
    await expect(createEnterpriseAuthBridge(invoke).getState()).rejects.toThrow(
      enterpriseMessages.INVALID_RESPONSE
    )
  })
  it('sanitizes raw IPC failures and never forwards underlying error text', async () => {
    const invoke = vi.fn().mockRejectedValue(new Error('Bearer actual-secret arbitrary disk-path'))
    const bridge = createEnterpriseAuthBridge(invoke)
    await expect(bridge.getState()).rejects.toThrow(enterpriseMessages.SERVICE_UNAVAILABLE)
    await expect(bridge.cancel(randomUUID())).rejects.toThrow(
      enterpriseMessages.SERVICE_UNAVAILABLE
    )
  })
  it('rejects malformed request correlation without issuing an IPC call', async () => {
    const invoke = vi.fn(),
      bridge = createEnterpriseAuthBridge(invoke)
    await expect(bridge.logout({ requestId: 'invalid' })).rejects.toThrow(
      enterpriseMessages.INVALID_REQUEST
    )
    await expect(bridge.cancel('invalid')).rejects.toThrow(enterpriseMessages.INVALID_REQUEST)
    expect(invoke).not.toHaveBeenCalled()
  })
})

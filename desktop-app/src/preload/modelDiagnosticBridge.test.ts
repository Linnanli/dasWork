import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createModelDiagnosticBridge } from './modelDiagnosticBridge'
import {
  modelDiagnosticChannels,
  modelDiagnosticFailure,
  modelDiagnosticLaunchChannels
} from '../shared/modelDiagnosticApi'

describe('model diagnostic preload whitelist', () => {
  it('accepts only a bounded launch ID and a fixed boolean notification; unsubscribes on disposal', async () => {
    const operationId = randomUUID(),
      invoke = vi
        .fn()
        .mockResolvedValueOnce({ operationId })
        .mockResolvedValueOnce({ operationId, apiKey: 'secret' })
        .mockRejectedValueOnce(new Error('secret'))
    let listener!: (payload: unknown) => void
    const dispose = vi.fn(),
      subscribe = vi.fn((_channel, callback) => {
        listener = callback
        return dispose
      })
    const bridge = createModelDiagnosticBridge(invoke, subscribe),
      callback = vi.fn()
    const unsubscribe = bridge.onLaunch(callback)
    expect(subscribe).toHaveBeenCalledWith(
      modelDiagnosticLaunchChannels.available,
      expect.any(Function)
    )
    listener({ operationId, key: 'secret' })
    listener('true')
    listener(true)
    expect(callback).toHaveBeenCalledOnce()
    expect(await bridge.takeLaunch()).toEqual({ operationId })
    expect(invoke).toHaveBeenLastCalledWith(modelDiagnosticLaunchChannels.take, null)
    expect(await bridge.takeLaunch()).toBeNull()
    expect(await bridge.takeLaunch()).toBeNull()
    unsubscribe()
    expect(dispose).toHaveBeenCalledOnce()
  })
  it('uses two fixed business channels with only the operation ID', async () => {
    const response = modelDiagnosticFailure('UNAVAILABLE'),
      invoke = vi.fn().mockResolvedValue(response)
    const bridge = createModelDiagnosticBridge(invoke),
      input = { operationId: randomUUID() }
    expect(bridge).not.toHaveProperty('start')
    for (const action of ['read', 'cancel'] as const) {
      expect(await bridge[action](input)).toEqual(response)
      expect(invoke).toHaveBeenLastCalledWith(modelDiagnosticChannels[action], input)
    }
  })
  it('rejects credentials, host configuration and malformed IDs before invoking Main', async () => {
    const invoke = vi.fn(),
      bridge = createModelDiagnosticBridge(invoke)
    for (const input of [
      { operationId: 'invalid' },
      { operationId: randomUUID(), apiKey: 'sk-forged' },
      { operationId: randomUUID(), inferenceBaseUrl: 'https://forged.example.test' },
      { operationId: randomUUID(), command: 'turn/start' }
    ])
      expect(await bridge.read(input)).toEqual(modelDiagnosticFailure('INVALID_REQUEST'))
    expect(invoke).not.toHaveBeenCalled()
  })
  it('sanitizes raw IPC errors, private fields and arbitrary returned error text', async () => {
    const invoke = vi
      .fn()
      .mockRejectedValueOnce(new Error('Bearer private-key-value'))
      .mockResolvedValueOnce({
        ...modelDiagnosticFailure('UNAVAILABLE'),
        apiKey: 'private-key-value'
      })
      .mockResolvedValueOnce({
        ok: false,
        error: { code: 'UNAVAILABLE', message: 'Bearer private-key-value' }
      })
    const bridge = createModelDiagnosticBridge(invoke)
    for (let i = 0; i < 3; i++)
      expect(await bridge.read({ operationId: randomUUID() })).toEqual(
        modelDiagnosticFailure('UNAVAILABLE')
      )
  })
})

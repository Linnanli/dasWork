import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { DynamicAppToolRegistry } from './DynamicAppToolRegistry'
import { NativeDiagnosticTools } from './NativeDiagnosticTools'
import type { DynamicToolCallParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/DynamicToolCallParams'

type Fixture = {
  registry: DynamicAppToolRegistry
  manager: NativeDiagnosticTools
  abort: AbortController
  scope: Parameters<NativeDiagnosticTools['open']>[0]
  session: ReturnType<NativeDiagnosticTools['open']>
  call(): DynamicToolCallParams
  bind(): void
  revoke(): void
}

function fixture(): Fixture {
  const registry = new DynamicAppToolRegistry()
  const manager = NativeDiagnosticTools.forRegistry(registry)
  const abort = new AbortController()
  const operationId = randomUUID()
  let revoked = false
  const scope = {
    operationId,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    signal: abort.signal,
    requireCurrent: () => {
      if (revoked) throw new Error('revoked')
    }
  }
  const session = manager.open(scope)
  const call = (): DynamicToolCallParams => ({
    namespace: 'daswork_app',
    tool: 'native_diagnostic_echo',
    threadId: 'native-thread',
    turnId: 'native-turn',
    callId: 'actual-call',
    arguments: { challenge: session.challenge }
  })
  const bind = (): void => {
    session.attachThread('native-thread')
    session.armTurn('native-turn')
  }
  return {
    registry,
    manager,
    abort,
    scope,
    session,
    call,
    bind,
    revoke: () => {
      revoked = true
    }
  }
}

describe('shared registry diagnostic tool', () => {
  it('hides the tool from ordinary native and pipe catalogs and projects only its registered definition', async () => {
    const f = fixture()
    expect(NativeDiagnosticTools.forRegistry(f.registry)).toBe(f.manager)
    expect(await f.registry.nativeProjection({ hostId: 'local' })).toEqual([])
    expect(
      await f.registry.pipeProjection({
        hostId: 'local',
        diagnosticOperationId: f.scope.operationId
      })
    ).toEqual([])
    expect(await f.session.snapshot()).toEqual([
      expect.objectContaining({
        type: 'namespace',
        name: 'daswork_app',
        tools: [expect.objectContaining({ name: 'native_diagnostic_echo' })]
      })
    ])
    expect(JSON.stringify(await f.session.snapshot())).not.toContain(f.session.expectedResult)
    f.session.close()
    await expect(f.session.snapshot()).rejects.toThrow()
    expect(() => f.manager.open(f.scope)).toThrow()
  })

  it('requires actual thread/turn and exact challenge, then returns one fresh result through the shared dispatcher', async () => {
    const f = fixture()
    await expect(f.session.handle(f.call(), f.abort.signal)).rejects.toThrow()
    f.bind()
    await expect(
      f.session.handle({ ...f.call(), turnId: 'other-turn' }, f.abort.signal)
    ).rejects.toThrow()
    await expect(
      f.session.handle({ ...f.call(), arguments: { challenge: 'wrong' } }, f.abort.signal)
    ).rejects.toThrow()
    expect(f.session.completed).toBe(false)
    const result = await f.session.handle(f.call(), f.abort.signal)
    expect(result).toEqual({
      success: true,
      contentItems: [{ type: 'inputText', text: f.session.expectedResult }]
    })
    expect(f.session.completed).toBe(true)
    await expect(
      f.session.handle({ ...f.call(), callId: 'second-call' }, f.abort.signal)
    ).rejects.toThrow()
    f.session.close()
  })

  it('allows only one competing original execution and closes on cancellation', async () => {
    const f = fixture()
    f.bind()
    const results = await Promise.allSettled([
      f.session.handle(f.call(), f.abort.signal),
      f.session.handle(f.call(), f.abort.signal)
    ])
    expect(results.filter((value) => value.status === 'fulfilled')).toHaveLength(1)
    f.abort.abort()
    await expect(f.session.handle(f.call(), new AbortController().signal)).rejects.toThrow()
    f.session.close()
    expect(
      await f.registry.nativeProjection({
        hostId: 'local',
        threadId: 'native-thread',
        turnId: 'native-turn'
      })
    ).toEqual([])
  })

  it('checks current authority again at dispatch and refuses a foreign namespace', async () => {
    const f = fixture()
    f.bind()
    await expect(
      f.session.handle({ ...f.call(), namespace: 'foreign' }, f.abort.signal)
    ).rejects.toThrow()
    f.revoke()
    await expect(f.session.handle(f.call(), f.abort.signal)).rejects.toThrow()
    expect(f.session.completed).toBe(false)
    f.session.close()
  })
})

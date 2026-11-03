import { describe, expect, it, vi } from 'vitest'

import {
  TERMINAL_REPLAY_TAIL_MAX_CHARACTERS,
  TERMINAL_WORKSPACE_API_VERSION,
  type TerminalWorkspaceAttachRequest,
  type TerminalWorkspaceCreateRequest
} from '../../shared/terminalWorkspaceApi'
import type { TerminalBackend, TerminalExit } from './TerminalBackend'
import { TerminalSessionManager } from './TerminalSessionManager'

class FakeTerminalBackend implements TerminalBackend {
  readonly write = vi.fn()
  readonly resize = vi.fn()
  readonly dispose = vi.fn()
  private dataListeners = new Set<(data: string) => void>()
  private exitListeners = new Set<(event: TerminalExit) => void>()
  private errorListeners = new Set<(error: Error) => void>()
  private connectionLostListeners = new Set<(error: Error) => void>()

  onData(listener: (data: string) => void): () => void {
    this.dataListeners.add(listener)
    return () => this.dataListeners.delete(listener)
  }

  onExit(listener: (event: TerminalExit) => void): () => void {
    this.exitListeners.add(listener)
    return () => this.exitListeners.delete(listener)
  }

  onError(listener: (error: Error) => void): () => void {
    this.errorListeners.add(listener)
    return () => this.errorListeners.delete(listener)
  }

  emitData(data: string): void {
    for (const listener of this.dataListeners) listener(data)
  }

  emitExit(event: TerminalExit): void {
    for (const listener of this.exitListeners) listener(event)
  }

  emitError(error: Error): void {
    for (const listener of this.errorListeners) listener(error)
  }

  onConnectionLost(listener: (error: Error) => void): () => void {
    this.connectionLostListeners.add(listener)
    return () => this.connectionLostListeners.delete(listener)
  }

  emitConnectionLost(error: Error): void {
    for (const listener of this.connectionLostListeners) listener(error)
  }
}

const owner = 42

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error: Error) => void
} {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

function createManager(backends: FakeTerminalBackend[], spawn = vi.fn()): TerminalSessionManager {
  return new TerminalSessionManager({
    resolveExecutionTarget: vi.fn(async () => ({ hostId: 'local', cwd: '/repo' })),
    createBackend: (input) => {
      spawn(input)
      const backend = new FakeTerminalBackend()
      backends.push(backend)
      return backend
    },
    now: () => new Date('2026-08-08T00:00:00.000Z')
  })
}

function createRequest(
  sessionId = 'terminal-one',
  conversationId = 'conversation-one'
): TerminalWorkspaceCreateRequest {
  return {
    version: TERMINAL_WORKSPACE_API_VERSION,
    sessionId,
    workspaceId: conversationId,
    target: { conversationId },
    cols: 100,
    rows: 30
  } as const
}

function attachRequest(
  sessionId = 'terminal-one',
  conversationId = 'conversation-one'
): TerminalWorkspaceAttachRequest {
  return {
    version: TERMINAL_WORKSPACE_API_VERSION,
    sessionId,
    workspaceId: conversationId,
    target: { conversationId },
    viewId: `view-${sessionId}`
  } as const
}

describe('TerminalSessionManager', () => {
  it('uses ack-only write and resize responses while retaining a bounded replay tail', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    await manager.create(createRequest(), owner)
    const backend = backends[0]
    backend.emitData('x'.repeat(10 * 1024 * 1024))

    await expect(
      manager.write({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-one', data: 'echo ok\r' }, owner)
    ).resolves.toEqual({ accepted: true })
    await expect(
      manager.resize(
        { version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-one', cols: 120, rows: 40 },
        owner
      )
    ).resolves.toEqual({ accepted: true })
    expect(manager.getSnapshot({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-one' }, owner)).toMatchObject({
      truncated: true,
      output: 'x'.repeat(TERMINAL_REPLAY_TAIL_MAX_CHARACTERS)
    })
  })

  it('falls back to an existing task session and atomically rekeys it without another spawn', async () => {
    const backends: FakeTerminalBackend[] = []
    const spawn = vi.fn()
    const manager = createManager(backends, spawn)
    await manager.create(createRequest('terminal-one'), owner)

    const attached = await manager.attach(
      {
        ...attachRequest('missing-session'),
        viewId: 'view-one',
        allowConversationFallback: true,
        nextSessionId: 'terminal-restored'
      },
      owner
    )

    expect(attached.sessionId).toBe('terminal-restored')
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(() => manager.getSnapshot({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-one' }, owner)).toThrow(
      'unavailable'
    )
    expect(manager.getSnapshot({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-restored' }, owner).session.sessionId).toBe(
      'terminal-restored'
    )
  })

  it('re-resolves cwd in main and restarts the backend when attach explicitly requests cwd sync', async () => {
    const backends: FakeTerminalBackend[] = []
    const resolveExecutionTarget = vi
      .fn()
      .mockResolvedValueOnce({ hostId: 'local', cwd: '/repo/initial' })
      .mockResolvedValueOnce({ hostId: 'local', cwd: '/repo/current' })
    const manager = new TerminalSessionManager({
      resolveExecutionTarget,
      createBackend: () => {
        const backend = new FakeTerminalBackend()
        backends.push(backend)
        return backend
      }
    })
    await manager.create(createRequest(), owner)

    const attached = await manager.attach(
      { ...attachRequest(), forceCwdSync: true },
      owner
    )

    expect(attached.cwd).toBe('/repo/current')
    expect(resolveExecutionTarget).toHaveBeenCalledTimes(2)
    expect(backends).toHaveLength(2)
    expect(backends[0].dispose).toHaveBeenCalledOnce()
  })

  it('recomputes the main-owned shell when cwd sync observes a target terminal command change', async () => {
    const spawn = vi.fn()
    const resolveExecutionTarget = vi
      .fn()
      .mockResolvedValueOnce({ hostId: 'remote-host', cwd: '/repo/initial' })
      .mockResolvedValueOnce({ hostId: 'remote-host', cwd: '/repo/current', terminalCommand: '/bin/fish' })
    const manager = new TerminalSessionManager({
      resolveExecutionTarget,
      createBackend: (input) => {
        spawn(input)
        return new FakeTerminalBackend()
      }
    })
    await manager.create(createRequest(), owner)

    await manager.attach({ ...attachRequest(), forceCwdSync: true }, owner)

    expect(spawn).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ shell: expect.objectContaining({ shell: '/bin/sh', kind: 'posix' }) })
    )
    expect(spawn).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ shell: expect.objectContaining({ shell: '/bin/fish', kind: 'posix' }) })
    )
  })

  it('uses a host terminal command before the app command and renderer shell preference', async () => {
    const spawn = vi.fn()
    const manager = new TerminalSessionManager({
      appTerminalCommand: '/bin/bash',
      resolveExecutionTarget: vi.fn(async () => ({
        hostId: 'remote-host',
        cwd: '/repo',
        terminalCommand: '/bin/fish'
      })),
      createBackend: (input) => {
        spawn(input)
        return new FakeTerminalBackend()
      }
    })

    await manager.create({ ...createRequest(), shellId: 'default' }, owner)

    expect(spawn).toHaveBeenCalledWith(
      expect.objectContaining({ shell: expect.objectContaining({ shell: '/bin/fish' }) })
    )
  })

  it('uses a remote POSIX default instead of local platform shell settings', async () => {
    const spawn = vi.fn()
    const manager = new TerminalSessionManager({
      appTerminalCommand: 'powershell.exe',
      resolveExecutionTarget: vi.fn(async () => ({ hostId: 'remote-host', cwd: '/repo' })),
      createBackend: (input) => {
        spawn(input)
        return new FakeTerminalBackend()
      }
    })

    await manager.create(createRequest(), owner)

    expect(spawn).toHaveBeenCalledWith(
      expect.objectContaining({
        shell: expect.objectContaining({ shell: '/bin/sh', args: ['-l'], kind: 'posix' })
      })
    )
  })

  it('rejects explicit remote Windows shell commands instead of sending them to a POSIX host', async () => {
    const spawn = vi.fn()
    const manager = new TerminalSessionManager({
      appTerminalCommand: 'cmd.exe',
      resolveExecutionTarget: vi.fn(async () => ({
        hostId: 'remote-host',
        cwd: '/repo',
        terminalCommand: 'powershell.exe'
      })),
      createBackend: (input) => {
        spawn(input)
        return new FakeTerminalBackend()
      }
    })

    await expect(manager.create(createRequest(), owner)).rejects.toThrow(
      'Remote terminal requires POSIX shell.'
    )

    expect(spawn).not.toHaveBeenCalled()
  })

  it.each(['cmd', 'command.com', 'powershell', 'pwsh', 'wsl', 'custom.exe'])(
    'rejects remote non-POSIX shell command %s',
    async (terminalCommand) => {
      const spawn = vi.fn()
      const manager = new TerminalSessionManager({
        resolveExecutionTarget: vi.fn(async () => ({
          hostId: 'remote-host',
          cwd: '/repo',
          terminalCommand
        })),
        createBackend: (input) => {
          spawn(input)
          return new FakeTerminalBackend()
        }
      })

      await expect(manager.create(createRequest(), owner)).rejects.toThrow(
        'Remote terminal requires POSIX shell.'
      )
      expect(spawn).not.toHaveBeenCalled()
    }
  )

  it('still rejects an unknown renderer shell id when a main-owned override is configured', async () => {
    const spawn = vi.fn()
    const manager = new TerminalSessionManager({
      appTerminalCommand: '/bin/bash',
      resolveExecutionTarget: vi.fn(async () => ({ hostId: 'local', cwd: '/repo' })),
      createBackend: (input) => {
        spawn(input)
        return new FakeTerminalBackend()
      }
    })

    await expect(
      manager.create({ ...createRequest(), shellId: 'renderer-arbitrary-path' }, owner)
    ).rejects.toThrow('unavailable')
    expect(spawn).not.toHaveBeenCalled()
  })

  it('detaches without killing but terminates an interactive session when its owner window closes', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    await manager.create(createRequest(), owner)
    await manager.attach({ ...attachRequest(), viewId: 'view-one' }, owner)

    expect(manager.detach({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-one', viewId: 'view-one' }, owner)).toEqual({
      accepted: true
    })
    expect(backends[0].dispose).not.toHaveBeenCalled()
    await manager.closeOwner(owner)
    expect(backends[0].dispose).toHaveBeenCalledTimes(1)
  })

  it('never allows a different window to attach, write, or read a terminal', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    await manager.create(createRequest(), owner)

    await expect(manager.attach({ ...attachRequest(), viewId: 'other' }, owner + 1)).rejects.toThrow('another window')
    await expect(
      manager.write({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-one', data: 'id\r' }, owner + 1)
    ).rejects.toThrow('another window')
    expect(() => manager.getSnapshot({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-one' }, owner + 1)).toThrow(
      'another window'
    )
  })

  it('only lets the owner bound to the running conversation read thread terminal output', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    await manager.create(createRequest(), owner)
    backends[0].emitData('owner-only')
    manager.bindThread('conversation-one', 'thread-one')

    expect(manager.readThreadTerminal('thread-one')).toEqual({ terminalAttached: false })
    manager.bindConversationOwner('conversation-one', owner + 1)
    expect(manager.readThreadTerminal('thread-one')).toEqual({ terminalAttached: false })
    manager.bindConversationOwner('conversation-one', owner)
    expect(manager.readThreadTerminal('thread-one')).toMatchObject({
      terminalAttached: true,
      sessionId: 'terminal-one',
      output: 'owner-only'
    })
  })

  it.each(['local-first', 'native-first', 'thread-before-owner', 'binding-first'])(
    'resolves both terminal identities with %s without spawning or replaying',
    async (order) => {
      const backends: FakeTerminalBackend[] = []
      const spawn = vi.fn()
      const manager = createManager(backends, spawn)
      const events = vi.fn()
      manager.onEvent(events)
      const bind = (): void => {
        if (order === 'thread-before-owner') {
          manager.bindThread('client', 'native')
          manager.bindConversationOwner('client', owner)
        } else {
          manager.bindConversationOwner('client', owner)
          manager.bindThread('client', 'native')
        }
      }
      if (order === 'binding-first') bind()
      const request = createRequest('terminal', order === 'native-first' ? 'native' : 'client')
      if (order === 'native-first') request.target.threadId = 'native'
      await manager.create(request, owner)
      backends[0].emitData('current output')
      if (order !== 'binding-first') bind()
      manager.bindThread('native', 'native')
      manager.bindConversationOwner('native', owner)
      manager.bindThread('client', 'native')
      const eventsAfterBinding = events.mock.calls.length
      manager.bindThread('client', 'native')
      expect(events).toHaveBeenCalledTimes(eventsAfterBinding)
      for (const conversationId of ['client', 'native']) {
        const target = { conversationId, threadId: 'native' }
        const attached = await manager.attach(
          { ...attachRequest('terminal'), target, forceCwdSync: true },
          owner
        )
        expect(attached).toMatchObject({
          sessionId: 'terminal',
          conversationId: 'client',
          threadId: 'native'
        })
        expect(
          manager.list({ version: 2, target }, owner).sessions.map((s) => s.sessionId)
        ).toEqual(['terminal'])
      }
      expect(manager.readThreadTerminal('native')).toMatchObject({
        terminalAttached: true,
        sessionId: 'terminal',
        output: 'current output'
      })
      expect(spawn).toHaveBeenCalledTimes(1)
      expect(backends[0].dispose).not.toHaveBeenCalled()
      expect(backends[0].write).not.toHaveBeenCalled()
    }
  )

  it('normalizes an owner bound under the native identity before the thread binding arrives', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    manager.bindConversationOwner('native', owner)
    await manager.create(createRequest('terminal', 'native'), owner)
    expect(manager.readThreadTerminal('native')).toEqual({ terminalAttached: false })
    manager.bindThread('client', 'native')
    expect(manager.readThreadTerminal('native')).toMatchObject({
      sessionId: 'terminal',
      terminalAttached: true
    })
    expect(
      manager.getSnapshot({ version: 2, sessionId: 'terminal' }, owner).session.conversationId
    ).toBe('client')
  })

  it('rejects a conflicting trusted binding without exposing the previous window terminal', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    manager.bindConversationOwner('client', owner)
    manager.bindThread('client', 'native')
    await manager.create(createRequest('terminal', 'native'), owner)
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      manager.bindConversationOwner('other-client', owner + 1)
      expect(() => manager.bindThread('other-client', 'native')).not.toThrow()
      expect(manager.readThreadTerminal('native')).toEqual({ terminalAttached: false })
      expect(warning).toHaveBeenCalledOnce()
    } finally {
      warning.mockRestore()
    }
  })

  it('rechecks task closure after asynchronous attach resolution without restarting the backend', async () => {
    const backends: FakeTerminalBackend[] = []
    let resolve!: (target: { hostId: string; cwd: string }) => void
    const resolveExecutionTarget = vi
      .fn()
      .mockResolvedValueOnce({ hostId: 'local', cwd: '/repo' })
      .mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolve = done
          })
      )
    const manager = new TerminalSessionManager({
      resolveExecutionTarget,
      createBackend: () => {
        const backend = new FakeTerminalBackend()
        backends.push(backend)
        return backend
      }
    })
    manager.bindConversationOwner('client', owner)
    manager.bindThread('client', 'native')
    await manager.create(createRequest('terminal', 'client'), owner)
    const attaching = manager.attach(
      { ...attachRequest('terminal', 'native'), forceCwdSync: true },
      owner
    )
    const assertion = expect(attaching).rejects.toThrow('task is closed')
    await vi.waitFor(() => expect(resolveExecutionTarget).toHaveBeenCalledTimes(2))
    await manager.closeForConversation('native')
    resolve({ hostId: 'local', cwd: '/changed' })
    await assertion
    expect(backends).toHaveLength(1)
    expect(manager.readThreadTerminal('native')).toEqual({ terminalAttached: false })
  })

  it('merges groups using explicit attachment order instead of output timestamps', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    await manager.create(createRequest('client-terminal', 'client'), owner)
    await manager.create(
      {
        ...createRequest('native-terminal', 'native'),
        target: { conversationId: 'native', threadId: 'native' }
      },
      owner
    )
    await manager.attach(attachRequest('native-terminal', 'native'), owner)
    await manager.attach(attachRequest('client-terminal', 'client'), owner)
    backends[1].emitData('later output from older attachment')
    manager.bindConversationOwner('client', owner)
    manager.bindThread('client', 'native')
    expect(manager.readThreadTerminal('native')).toMatchObject({ sessionId: 'client-terminal' })
    await manager.attach(
      { ...attachRequest('native-terminal', 'native'), nextSessionId: 'rekeyed' },
      owner
    )
    expect(manager.readThreadTerminal('native')).toMatchObject({ sessionId: 'rekeyed' })
  })

  it('does not publish Renderer thread claims or accept forged cross-task identity pairs', async () => {
    const backends: FakeTerminalBackend[] = []
    const spawn = vi.fn()
    const manager = createManager(backends, spawn)
    manager.bindConversationOwner('client', owner)
    await manager.create(
      { ...createRequest(), target: { conversationId: 'client', threadId: 'claimed' } },
      owner
    )
    expect(manager.readThreadTerminal('claimed')).toEqual({ terminalAttached: false })
    manager.bindThread('client', 'native')
    expect(manager.readThreadTerminal('native')).toEqual({ terminalAttached: false })
    manager.bindThread('other-client', 'other-native')
    const target = { conversationId: 'client', threadId: 'other-native' }
    await expect(manager.create({ ...createRequest('forged'), target }, owner)).rejects.toThrow(
      'another task'
    )
    await expect(manager.attach({ ...attachRequest(), target }, owner)).rejects.toThrow(
      'another task'
    )
    await expect(
      manager.restart({ version: 2, sessionId: 'terminal-one', reason: 'retry', target }, owner)
    ).rejects.toThrow('another task')
    expect(() => manager.list({ version: 2, target }, owner)).toThrow('another task')
    expect(spawn).toHaveBeenCalledTimes(1)
  })

  it('filters by window and native thread before selecting active output', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    manager.bindConversationOwner('client', owner)
    manager.bindThread('client', 'old-native')
    await manager.create(createRequest('old', 'client'), owner)
    await manager.attach(attachRequest('old', 'client'), owner)
    backends[0].emitData('old-thread-only')
    manager.bindThread('client', 'new-native')
    expect(manager.readThreadTerminal('new-native')).toEqual({ terminalAttached: false })
    await manager.create(createRequest('current', 'new-native'), owner)
    await manager.create(createRequest('other-window', 'new-native'), owner + 1)
    await manager.attach(attachRequest('other-window', 'new-native'), owner + 1)
    backends[1].emitData('current-thread-only')
    backends[2].emitData('other-window-only')
    expect(manager.readThreadTerminal('new-native')).toMatchObject({
      sessionId: 'current',
      output: 'current-thread-only'
    })
    expect(manager.readThreadTerminal('old-native')).toMatchObject({
      sessionId: 'old',
      output: 'old-thread-only'
    })
    await expect(
      manager.attach(
        {
          ...attachRequest('old', 'new-native'),
          target: { conversationId: 'old-native', threadId: 'new-native' }
        },
        owner
      )
    ).rejects.toThrow('another thread')
    await manager.closeForConversation('old-native')
    expect(manager.readThreadTerminal('old-native')).toEqual({ terminalAttached: false })
    expect(manager.readThreadTerminal('new-native')).toMatchObject({ sessionId: 'current' })
    expect(backends[1].dispose).not.toHaveBeenCalled()
    manager.bindThread('client', 'old-native')
    expect(manager.readThreadTerminal('old-native')).toEqual({ terminalAttached: false })
  })

  it('keeps a restored native identity usable as the client identity on a fresh retry', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    manager.bindConversationOwner('restored-native', owner)
    manager.bindThread('restored-native', 'restored-native')
    await manager.create(createRequest('old', 'restored-native'), owner)
    manager.bindThread('restored-native', 'fresh-native')
    await manager.create(
      {
        ...createRequest('fresh', 'restored-native'),
        target: { conversationId: 'restored-native', threadId: 'fresh-native' }
      },
      owner
    )
    expect(manager.readThreadTerminal('fresh-native')).toMatchObject({ sessionId: 'fresh' })
    expect(manager.readThreadTerminal('restored-native')).toMatchObject({ sessionId: 'old' })
  })

  it('reads a completed action without repeating its execution', async () => {
    const backends: FakeTerminalBackend[] = []
    const spawn = vi.fn()
    const manager = createManager(backends, spawn)
    manager.bindConversationOwner('client', owner)
    manager.bindThread('client', 'native')
    await manager.create(createRequest('action', 'native'), owner)
    await manager.runAction({ version: 2, sessionId: 'action', command: 'once' }, owner)
    backends[1].emitData('action result')
    backends[1].emitExit({ exitCode: 0, signal: null })
    expect(manager.readThreadTerminal('native')).toMatchObject({
      sessionId: 'action',
      output: 'action result',
      status: 'exited',
      exitCode: 0
    })
    expect(spawn.mock.calls.map(([input]) => input.actionCommand)).toEqual([undefined, 'once'])
  })

  it.each(['bind', 'close-owner', 'close-thread'])(
    'rechecks identity at the asynchronous creation commit: %s',
    async (change) => {
      let resolve!: (target: { hostId: string; cwd: string }) => void
      const spawn = vi.fn(() => new FakeTerminalBackend())
      const manager = new TerminalSessionManager({
        resolveExecutionTarget: () =>
          new Promise((done) => {
            resolve = done
          }),
        createBackend: spawn
      })
      manager.bindConversationOwner('client', owner)
      if (change === 'close-thread') manager.bindThread('client', 'native')
      const creating = manager.create(
        createRequest('pending', change === 'bind' ? 'native' : 'client'),
        owner
      )
      if (change === 'bind') manager.bindThread('client', 'native')
      else if (change === 'close-owner') await manager.closeOwner(owner)
      else await manager.closeForConversation('native')
      const assertion =
        change === 'bind'
          ? expect(creating).resolves.toMatchObject({
              conversationId: 'client',
              threadId: 'native'
            })
          : expect(creating).rejects.toThrow(/closed|ownership changed/)
      resolve({ hostId: 'local', cwd: '/repo' })
      await assertion
      expect(spawn).toHaveBeenCalledTimes(change === 'bind' ? 1 : 0)
    }
  )

  it.each(['client', 'old-native'])(
    'cancels an old thread create through %s while its client owner survives for a new thread',
    async (conversationId) => {
      const target = deferred<{ hostId: string; cwd: string }>()
      const spawn = vi.fn(() => new FakeTerminalBackend())
      const manager = new TerminalSessionManager({
        resolveExecutionTarget: ({ threadId }) =>
          threadId === 'old-native'
            ? target.promise
            : Promise.resolve({ hostId: 'local', cwd: '/repo' }),
        createBackend: spawn
      })
      const events = vi.fn()
      manager.onEvent(events)
      manager.bindConversationOwner('client', owner)
      manager.bindThread('client', 'old-native')
      manager.bindThread('client', 'new-native')
      const creating = manager.create(
        { ...createRequest('pending'), target: { conversationId, threadId: 'old-native' } },
        owner
      )
      await manager.closeForConversation('old-native')
      // Republishing the binding must not revive the canceled operation.
      manager.bindThread('client', 'old-native')
      const canceled = expect(creating).rejects.toThrow(/closed/)
      target.resolve({ hostId: 'local', cwd: '/repo' })
      await canceled
      expect(spawn).not.toHaveBeenCalled()
      expect(events).not.toHaveBeenCalled()
      expect(manager.list({ version: TERMINAL_WORKSPACE_API_VERSION }, owner).sessions).toEqual([])
      expect(manager.readThreadTerminal('old-native')).toEqual({ terminalAttached: false })

      await manager.create(
        { ...createRequest('current'), target: { conversationId: 'client', threadId: 'new-native' } },
        owner
      )
      expect(manager.readThreadTerminal('new-native')).toMatchObject({ sessionId: 'current' })
      expect(spawn).toHaveBeenCalledOnce()
    }
  )

  it.each(['owner-first', 'thread-first'])(
    'pins a pending draft to its first trusted thread with %s binding',
    async (order) => {
      const target = deferred<{ hostId: string; cwd: string }>()
      const spawn = vi.fn(() => new FakeTerminalBackend())
      const manager = new TerminalSessionManager({
        resolveExecutionTarget: () => target.promise,
        createBackend: spawn
      })
      const creating = manager.create(createRequest('draft', 'client'), owner)
      if (order === 'owner-first') manager.bindConversationOwner('client', owner)
      manager.bindThread('client', 'old-native')
      if (order === 'thread-first') manager.bindConversationOwner('client', owner)
      manager.bindThread('client', 'new-native')
      await manager.closeForConversation('old-native')
      const canceled = expect(creating).rejects.toThrow(/closed/)
      target.resolve({ hostId: 'local', cwd: '/repo' })
      await canceled
      expect(spawn).not.toHaveBeenCalled()
    }
  )

  it('keeps new-thread and other-window pending creates when the old thread closes', async () => {
    const target = deferred<{ hostId: string; cwd: string }>()
    const spawn = vi.fn(() => new FakeTerminalBackend())
    const manager = new TerminalSessionManager({
      resolveExecutionTarget: () => target.promise,
      createBackend: spawn
    })
    manager.bindConversationOwner('client', owner)
    manager.bindThread('client', 'old-native')
    manager.bindThread('client', 'new-native')
    manager.bindConversationOwner('other', owner + 1)
    manager.bindThread('other', 'other-native')
    const current = manager.create(createRequest('current', 'new-native'), owner)
    const other = manager.create(createRequest('other', 'other-native'), owner + 1)
    await manager.closeForConversation('old-native')
    target.resolve({ hostId: 'local', cwd: '/repo' })
    await Promise.all([current, other])
    expect(manager.readThreadTerminal('new-native')).toMatchObject({ sessionId: 'current' })
    expect(manager.readThreadTerminal('other-native')).toMatchObject({ sessionId: 'other' })
    expect(spawn).toHaveBeenCalledTimes(2)
  })

  it('commits a pending draft to its first trusted thread without adopting a later thread', async () => {
    const target = deferred<{ hostId: string; cwd: string }>()
    const spawn = vi.fn(() => new FakeTerminalBackend())
    const manager = new TerminalSessionManager({
      resolveExecutionTarget: () => target.promise,
      createBackend: spawn
    })
    manager.bindConversationOwner('client', owner)
    const creating = manager.create(createRequest('draft', 'client'), owner)
    manager.bindThread('client', 'first-native')
    manager.bindThread('client', 'later-native')
    target.resolve({ hostId: 'local', cwd: '/repo' })
    await expect(creating).resolves.toMatchObject({
      conversationId: 'client',
      threadId: 'first-native'
    })
    expect(manager.readThreadTerminal('first-native')).toMatchObject({ sessionId: 'draft' })
    expect(manager.readThreadTerminal('later-native')).toEqual({ terminalAttached: false })
    expect(spawn).toHaveBeenCalledOnce()
  })

  it('reserves pending session IDs against duplicate creates and attach rekeys', async () => {
    const target = deferred<{ hostId: string; cwd: string }>()
    const resolveTarget = vi.fn(async () => ({ hostId: 'local', cwd: '/repo' }))
    const spawn = vi.fn(() => new FakeTerminalBackend())
    const manager = new TerminalSessionManager({
      resolveExecutionTarget: resolveTarget,
      createBackend: spawn
    })
    await manager.create(createRequest('existing'), owner)
    resolveTarget.mockImplementationOnce(() => target.promise)
    const creating = manager.create(createRequest('pending'), owner)
    await expect(manager.create(createRequest('pending'), owner + 1)).rejects.toThrow(
      /already exists/
    )
    await expect(
      manager.attach(
        {
          ...attachRequest('existing'),
          nextSessionId: 'pending'
        },
        owner
      )
    ).rejects.toThrow(/already in use/)
    target.resolve({ hostId: 'local', cwd: '/repo' })
    await expect(creating).resolves.toMatchObject({ sessionId: 'pending' })
    expect(resolveTarget).toHaveBeenCalledTimes(2)
    expect(spawn).toHaveBeenCalledTimes(2)
  })

  it('releases a pending session ID when target resolution fails', async () => {
    const target = deferred<{ hostId: string; cwd: string }>()
    const resolveTarget = vi.fn(async () => ({ hostId: 'local', cwd: '/repo' }))
    resolveTarget.mockImplementationOnce(() => target.promise)
    const spawn = vi.fn(() => new FakeTerminalBackend())
    const manager = new TerminalSessionManager({
      resolveExecutionTarget: resolveTarget,
      createBackend: spawn
    })
    const creating = manager.create(createRequest(), owner)
    const failed = expect(creating).rejects.toThrow('workspace unavailable')
    target.reject(new Error('workspace unavailable'))
    await failed
    await expect(manager.create(createRequest(), owner)).resolves.toMatchObject({ status: 'running' })
    expect(spawn).toHaveBeenCalledOnce()
  })

  it.each(['conversation', 'owner', 'dispose'])(
    'cancels pending creation on %s close without waiting for target resolution',
    async (kind) => {
      const target = deferred<{ hostId: string; cwd: string }>()
      const spawn = vi.fn(() => new FakeTerminalBackend())
      const manager = new TerminalSessionManager({
        resolveExecutionTarget: () => target.promise,
        createBackend: spawn
      })
      const events = vi.fn()
      manager.onEvent(events)
      manager.bindConversationOwner('client', owner)
      manager.bindThread('client', 'native')
      const creating = manager.create(createRequest('pending', 'client'), owner)
      if (kind === 'conversation') await manager.closeForConversation('client')
      else if (kind === 'owner') await manager.closeOwner(owner)
      else await manager.dispose()
      expect(manager.readThreadTerminal('native')).toEqual({ terminalAttached: false })
      const canceled = expect(creating).rejects.toThrow(/closed|disposed/)
      target.resolve({ hostId: 'local', cwd: '/repo' })
      await canceled
      expect(spawn).not.toHaveBeenCalled()
      expect(events).not.toHaveBeenCalled()
      if (kind === 'dispose') {
        manager.bindConversationOwner('client', owner)
        manager.bindThread('client', 'native')
        await expect(manager.create(createRequest('later', 'client'), owner)).rejects.toThrow(
          /disposed/
        )
      }
    }
  )

  it('does not cancel another window pending creation when an owner closes', async () => {
    const target = deferred<{ hostId: string; cwd: string }>()
    const spawn = vi.fn(() => new FakeTerminalBackend())
    const manager = new TerminalSessionManager({
      resolveExecutionTarget: () => target.promise,
      createBackend: spawn
    })
    const closing = manager.create(createRequest('closing'), owner)
    const surviving = manager.create(createRequest('surviving'), owner + 1)
    await manager.closeOwner(owner)
    const canceled = expect(closing).rejects.toThrow(/closed/)
    target.resolve({ hostId: 'local', cwd: '/repo' })
    await canceled
    await expect(surviving).resolves.toMatchObject({ sessionId: 'surviving', status: 'running' })
    expect(spawn).toHaveBeenCalledOnce()
  })

  it.each([
    ['thread', 'resolve'],
    ['thread', 'reject'],
    ['thread', 'dispose-reject'],
    ['owner', 'resolve'],
    ['dispose', 'resolve']
  ])('keeps a closed session closed after a late backend %s/%s', async (kind, outcome) => {
    const pendingBackend = deferred<TerminalBackend>()
    const backend = new FakeTerminalBackend()
    if (outcome === 'dispose-reject')
      backend.dispose.mockRejectedValueOnce(new Error('shutdown failed'))
    const spawn = vi.fn(() => pendingBackend.promise)
    const manager = new TerminalSessionManager({
      resolveExecutionTarget: async () => ({ hostId: 'local', cwd: '/repo' }),
      createBackend: spawn
    })
    const events = vi.fn()
    manager.onEvent(events)
    manager.bindConversationOwner('client', owner)
    manager.bindThread('client', 'old-native')
    manager.bindThread('client', 'new-native')
    const creating = manager.create(createRequest('late', 'old-native'), owner)
    await Promise.resolve()
    expect(spawn).toHaveBeenCalledOnce()
    if (kind === 'thread') await manager.closeForConversation('old-native')
    else if (kind === 'owner') await manager.closeOwner(owner)
    else await manager.dispose()
    events.mockClear()
    if (outcome === 'reject') pendingBackend.reject(new Error('creation failed after close'))
    else pendingBackend.resolve(backend)
    await expect(creating).resolves.toMatchObject({ status: 'exited' })
    backend.emitData('late output')
    expect(events).not.toHaveBeenCalled()
    expect(backend.dispose).toHaveBeenCalledTimes(outcome === 'reject' ? 0 : 1)
    expect(manager.readThreadTerminal('old-native')).toEqual({ terminalAttached: false })
    expect(manager.readThreadTerminal('new-native')).toEqual({ terminalAttached: false })
  })

  it('still reports a backend creation failure when the session was not closed', async () => {
    const manager = new TerminalSessionManager({
      resolveExecutionTarget: async () => ({ hostId: 'local', cwd: '/repo' }),
      createBackend: async () => {
        throw new Error('backend unavailable')
      }
    })
    const events = vi.fn()
    manager.onEvent(events)
    await expect(manager.create(createRequest(), owner)).resolves.toMatchObject({ status: 'error' })
    expect(events).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'error',
        message: 'backend unavailable'
      })
    )
  })

  it('revokes owner reads immediately while backend shutdown is still pending', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    manager.bindConversationOwner('client', owner)
    manager.bindThread('client', 'native')
    await manager.create(createRequest('terminal', 'native'), owner)
    let release!: () => void
    backends[0].dispose.mockImplementation(
      () =>
        new Promise<void>((done) => {
          release = done
        })
    )
    const closing = manager.closeOwner(owner)
    expect(manager.readThreadTerminal('native')).toEqual({ terminalAttached: false })
    manager.bindConversationOwner('native', owner)
    expect(manager.readThreadTerminal('native')).toEqual({ terminalAttached: false })
    release()
    await closing
  })

  it('shares the per-task quota across aliases while keeping window quotas separate', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    manager.bindConversationOwner('client', owner)
    manager.bindThread('client', 'native')
    for (let i = 0; i < 20; i++)
      await manager.create(createRequest(`terminal-${i}`, i % 2 ? 'client' : 'native'), owner)
    await expect(manager.create(createRequest('over-limit', 'native'), owner)).rejects.toThrow(
      'limit reached for this task'
    )
    await expect(
      manager.create(createRequest('other-window', 'native'), owner + 1)
    ).resolves.toMatchObject({ sessionId: 'other-window' })
    expect(backends).toHaveLength(21)
  })

  it('keeps error and fast exit metadata observable through the exited tombstone', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    await manager.create(createRequest(), owner)
    backends[0].emitData('ready')
    backends[0].emitExit({ exitCode: 7, signal: null })
    await vi.waitFor(() =>
      expect(manager.getSnapshot({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-one' }, owner).session).toMatchObject({
        status: 'exited',
        exitCode: 7
      })
    )
  })

  it('restarts one session serially for actions instead of writing action text into the interactive backend', async () => {
    const backends: FakeTerminalBackend[] = []
    const spawn = vi.fn()
    const manager = createManager(backends, spawn)
    await manager.create(createRequest(), owner)

    await Promise.all([
      manager.runAction(
        { version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-one', command: 'first', title: 'First' },
        owner
      ),
      manager.runAction(
        { version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-one', command: 'second', title: 'Second' },
        owner
      )
    ])

    expect(spawn).toHaveBeenCalledTimes(3)
    expect(spawn.mock.calls.map(([input]) => input.actionCommand)).toEqual([undefined, 'first', 'second'])
    expect(backends[0].write).not.toHaveBeenCalled()
    expect(backends[0].dispose).toHaveBeenCalledTimes(1)
    expect(backends[1].dispose).toHaveBeenCalledTimes(1)
    expect(
      manager.getSnapshot({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-one' }, owner).session
    ).toMatchObject({ purpose: 'action', fixedTitle: 'Second' })
  })

  it('serializes a manual restart behind an in-flight action restart', async () => {
    const backends: FakeTerminalBackend[] = []
    const spawn = vi.fn()
    let resolveActionBackend!: () => void
    const manager = new TerminalSessionManager({
      resolveExecutionTarget: vi.fn(async () => ({ hostId: 'local', cwd: '/repo' })),
      createBackend: (input) => {
        spawn(input)
        const backend = new FakeTerminalBackend()
        backends.push(backend)
        if (input.actionCommand) {
          return new Promise<TerminalBackend>((resolve) => {
            resolveActionBackend = () => resolve(backend)
          })
        }
        return backend
      }
    })
    await manager.create(createRequest(), owner)

    const action = manager.runAction(
      {
        version: TERMINAL_WORKSPACE_API_VERSION,
        sessionId: 'terminal-one',
        command: 'first',
        title: 'First'
      },
      owner
    )
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(2))
    const restart = manager.restart(
      { version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-one', reason: 'manual' },
      owner
    )
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(spawn).toHaveBeenCalledTimes(2)
    resolveActionBackend()
    await Promise.all([action, restart])

    expect(spawn.mock.calls.map(([input]) => input.actionCommand)).toEqual([
      undefined,
      'first',
      undefined
    ])
    expect(backends[0].dispose).toHaveBeenCalledOnce()
    expect(backends[1].dispose).toHaveBeenCalledOnce()
    expect(backends[2].dispose).not.toHaveBeenCalled()
  })

  it('serializes forced cwd sync behind an in-flight action restart', async () => {
    const backends: FakeTerminalBackend[] = []
    const spawn = vi.fn()
    let resolveActionBackend!: () => void
    const resolveExecutionTarget = vi
      .fn()
      .mockResolvedValueOnce({ hostId: 'local', cwd: '/repo/initial' })
      .mockResolvedValueOnce({ hostId: 'local', cwd: '/repo/current' })
    const manager = new TerminalSessionManager({
      resolveExecutionTarget,
      createBackend: (input) => {
        spawn(input)
        const backend = new FakeTerminalBackend()
        backends.push(backend)
        if (input.actionCommand) {
          return new Promise<TerminalBackend>((resolve) => {
            resolveActionBackend = () => resolve(backend)
          })
        }
        return backend
      }
    })
    await manager.create(createRequest(), owner)

    const action = manager.runAction(
      {
        version: TERMINAL_WORKSPACE_API_VERSION,
        sessionId: 'terminal-one',
        command: 'first',
        title: 'First'
      },
      owner
    )
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(2))
    const attach = manager.attach({ ...attachRequest(), forceCwdSync: true }, owner)
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(resolveExecutionTarget).toHaveBeenCalledTimes(1)
    expect(spawn).toHaveBeenCalledTimes(2)
    resolveActionBackend()
    const [, attached] = await Promise.all([action, attach])

    expect(attached.cwd).toBe('/repo/current')
    expect(spawn.mock.calls.map(([input]) => input.actionCommand)).toEqual([
      undefined,
      'first',
      undefined
    ])
    expect(backends[0].dispose).toHaveBeenCalledOnce()
    expect(backends[1].dispose).toHaveBeenCalledOnce()
    expect(backends[2].dispose).not.toHaveBeenCalled()
  })

  it('keeps the output tail but marks a remote transport failure as connection-lost', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = new TerminalSessionManager({
      resolveExecutionTarget: vi.fn(async () => ({ hostId: 'remote-host', cwd: '/remote/repo' })),
      createBackend: () => {
        const backend = new FakeTerminalBackend()
        backends.push(backend)
        return backend
      }
    })
    await manager.create(createRequest(), owner)
    backends[0].emitData('before disconnect')
    backends[0].emitConnectionLost(new Error('ssh disconnected'))

    expect(manager.getSnapshot({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-one' }, owner)).toMatchObject({
      session: { status: 'connection-lost', backendKind: 'remote-process' },
      output: 'before disconnect'
    })
    await vi.waitFor(() => expect(backends[0].dispose).toHaveBeenCalledOnce())
  })

  it('restarts exited, errored, and connection-lost sessions with a new backend', async () => {
    const backends: FakeTerminalBackend[] = []
    const spawn = vi.fn()
    const manager = createManager(backends, spawn)

    await manager.create(createRequest('terminal-exited'), owner)
    backends[0].emitExit({ exitCode: 1, signal: null })
    await manager.restart(
      { version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-exited', reason: 'retry' },
      owner
    )

    await manager.create(createRequest('terminal-error'), owner)
    backends[2].emitError(new Error('spawn failed later'))
    await vi.waitFor(() => expect(backends[2].dispose).toHaveBeenCalledOnce())
    await manager.restart(
      { version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-error', reason: 'retry' },
      owner
    )

    await manager.create(createRequest('terminal-lost'), owner)
    backends[4].emitConnectionLost(new Error('transport lost'))
    await vi.waitFor(() => expect(backends[4].dispose).toHaveBeenCalledOnce())
    await manager.restart(
      { version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-lost', reason: 'retry' },
      owner
    )

    expect(spawn).toHaveBeenCalledTimes(6)
    const restartedExited = manager.getSnapshot(
      { version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-exited' },
      owner
    ).session
    expect(restartedExited.status).toBe('running')
    expect(restartedExited).not.toHaveProperty('exitCode')
    expect(restartedExited).not.toHaveProperty('signal')
    expect(
      manager.getSnapshot({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-error' }, owner).session.status
    ).toBe('running')
    expect(
      manager.getSnapshot({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-lost' }, owner).session.status
    ).toBe('running')
  })

  it('can close connection-lost sessions and does not count them against active capacity', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    for (let index = 0; index < 20; index += 1) {
      const sessionId = `lost-${index}`
      await manager.create(createRequest(sessionId), owner)
      backends[index].emitConnectionLost(new Error('transport lost'))
    }

    await manager.create(createRequest('replacement'), owner)
    await manager.close({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'lost-0' }, owner)

    expect(backends).toHaveLength(21)
    expect(
      manager.getSnapshot({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'lost-0' }, owner).session.status
    ).toBe('exited')
  })

  it('prunes connection-lost and error tombstones with the bounded terminal history', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    for (let index = 0; index < 25; index += 1) {
      const sessionId = `terminal-${index}`
      await manager.create(createRequest(sessionId), owner)
      if (index % 2 === 0) backends[index].emitConnectionLost(new Error('transport lost'))
      else backends[index].emitError(new Error('backend error'))
    }

    await vi.waitFor(() =>
      expect(manager.list({ version: TERMINAL_WORKSPACE_API_VERSION }, owner).sessions).toHaveLength(20)
    )
    expect(() =>
      manager.getSnapshot({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-0' }, owner)
    ).toThrow('unavailable')
  })

  it('closes all task sessions when the archived thread id maps back to its conversation', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    await manager.create(createRequest('terminal-one', 'conversation-one'), owner)
    manager.bindThread('conversation-one', 'thread-one')

    await manager.closeForConversation('thread-one')

    expect(backends[0].dispose).toHaveBeenCalledOnce()
    expect(
      manager.getSnapshot({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId: 'terminal-one' }, owner).session.status
    ).toBe('exited')
  })

  it('bounds exited tombstones during 100 rapid create/close cycles', async () => {
    const backends: FakeTerminalBackend[] = []
    const manager = createManager(backends)
    for (let index = 0; index < 100; index += 1) {
      const sessionId = `terminal-${index}`
      await manager.create(createRequest(sessionId), owner)
      await manager.close({ version: TERMINAL_WORKSPACE_API_VERSION, sessionId }, owner)
    }

    const listed = manager.list({ version: TERMINAL_WORKSPACE_API_VERSION }, owner)
    expect(listed.sessions).toHaveLength(20)
    expect(backends).toHaveLength(100)
    expect(backends.every((backend) => backend.dispose.mock.calls.length === 1)).toBe(true)
  })
})

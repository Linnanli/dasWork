import { mkdtemp, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { expect, vi } from 'vitest'
import { AppServerClient, StdioTransport } from '@daswork/codex-app-server-client'
import type { ThreadGoalUpdatedNotification } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadGoalUpdatedNotification'
import type { ThreadStartResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/ThreadStartResponse'
import type { TurnCompletedNotification } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/TurnCompletedNotification'
import { openApprovalFixture } from '../../../../../scripts/fixtures/market-approval.mjs'
import { NativeCodexRunSession } from '../../../codexRun/NativeCodexRunDriver'
import {
  bindWorkbenchStores,
  type WorkbenchCapabilities
} from '../../../taskExecution/WorkbenchCapabilities'

type ApprovalTurn = {
  checkPaused(): Promise<void>
  finish(): Promise<void>
  resume(next: WorkbenchCapabilities): Promise<void>
  dispose(): Promise<void>
}

// Drive the pinned native client, with only the local model's responses scripted.
// Neither the session nor its subprocess gets the online desktop or admin credentials.
export async function beginApprovalTurn(
  dir: string,
  marker: string,
  snapshot: WorkbenchCapabilities
): Promise<ApprovalTurn> {
  const home = await mkdtemp(join(dir, 'thread-'))
  await bindWorkbenchStores(home, snapshot.plugins)
  const fixture = await openApprovalFixture()
  const decline = Promise.withResolvers<void>()
  const ends: string[] = []
  let turns = 0,
    paused = false,
    waiting = false,
    closed = false
  let active: AppServerClient | undefined
  const wait = { timeout: 20000 }
  async function connect(caps: WorkbenchCapabilities): Promise<AppServerClient> {
    const client = new AppServerClient(
      new StdioTransport({
        command: process.execPath,
        args: [
          resolve('node_modules/@openai/codex/bin/codex.js'),
          'app-server',
          '--listen',
          'stdio://',
          '-c',
          'features.remote_plugin=false'
        ],
        cwd: dir,
        env: {
          PATH: process.env.PATH,
          HOME: dir,
          USERPROFILE: dir,
          CODEX_HOME: home,
          TMPDIR: dir,
          NO_PROXY: '127.0.0.1,localhost'
        }
      }),
      { requestTimeoutMs: 20000 }
    )
    active = client
    client.onAnyNotification((method, data) => {
      if (method === 'thread/goal/updated')
        paused = (data as ThreadGoalUpdatedNotification).goal.status === 'paused'
      if (method === 'turn/started') turns++
      if (method === 'turn/completed') ends.push((data as TurnCompletedNotification).turn.status)
    })
    client.onRequest('item/commandExecution/requestApproval', async () => {
      waiting = true
      await decline.promise
      return { decision: 'decline' }
    })
    await client.connect()
    await client.request('initialize', {
      clientInfo: { name: 'daswork_desktop', version: '1.0.0', title: 'DasWork' },
      capabilities: { experimentalApi: true }
    })
    await client.notification('initialized')
    await client.request('skills/extraRoots/set', { extraRoots: caps.skills.extraRoots })
    return client
  }
  const dispose = async (): Promise<void> => {
    decline.resolve()
    fixture.close()
    await active?.disconnect()
  }
  const params = (caps: WorkbenchCapabilities): Record<string, unknown> => ({
    cwd: dir,
    approvalPolicy: 'on-request',
    sandbox: 'read-only',
    config: {
      features: { goals: true, plugins: caps.plugins.enabled },
      plugins: caps.plugins.settings,
      skills: caps.skills.settings
    }
  })
  try {
    await writeFile(join(home, 'config.toml'), fixture.config)
    const client = await connect(snapshot)
    const runtime = snapshot.plugins.enterprise!.attach(async () => {
      await client.disconnect()
      active = undefined
      closed = true
    })
    const {
      thread: { id: threadId }
    } = await client.request<ThreadStartResponse>('thread/start', params(snapshot))
    const input = { threadId, input: [{ type: 'text', text: 'Test', text_elements: [] }] }
    const session = new NativeCodexRunSession({
      client,
      threadId,
      marketRuntime: runtime,
      inputAdapter: {} as never,
      runInput: {} as never,
      requireCurrent: async () => undefined,
      beforeExecution: async () => undefined,
      onStop: async () => undefined,
      onTurnId: () => undefined,
      onThreadGoalSet: () => undefined
    })
    session.markSubmitted()
    await client.request('turn/start', input)
    await vi.waitFor(() => expect(fixture.requests).toHaveLength(1), wait)
    expect(fixture.requests[0].instructions.includes(marker)).toBe(true)
    expect((await session.setThreadGoal({ objective: 'Continue', status: 'active' })).status).toBe(
      'active'
    )
    fixture.release()
    await vi.waitFor(() => expect(waiting).toBe(true), wait)
    return {
      async checkPaused() {
        await vi.waitFor(() => expect(paused).toBe(true), wait)
        expect(ends).toEqual([])
        expect(closed).toBe(false)
        expect(() => runtime.submit()).toThrow()
      },
      async finish() {
        expect(ends).toEqual([])
        decline.resolve()
        await vi.waitFor(() => expect(ends).toEqual(['completed']), wait)
        expect(fixture.requests[1].instructions.includes(marker)).toBe(true)
        session.complete()
        runtime.settle()
      },
      async resume(next) {
        expect(closed).toBe(true)
        expect(turns).toBe(1)
        const resumed = await connect(next)
        await resumed.request('thread/resume', { threadId, ...params(next) })
        await resumed.request('turn/start', input)
        await vi.waitFor(() => expect(ends).toEqual(['completed', 'completed']), wait)
        expect(turns).toBe(2)
        expect(fixture.requests).toHaveLength(3)
        expect(fixture.requests[2].instructions.includes(marker)).toBe(false)
      },
      dispose
    }
  } catch (error) {
    await dispose()
    throw error
  }
}

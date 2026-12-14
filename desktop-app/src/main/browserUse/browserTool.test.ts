import type { WebContents } from 'electron'
import { describe, expect, it, vi, type Mock } from 'vitest'
import { BrowserPage } from '../../../vendors/browser-use'
import { DynamicAppToolRegistry } from '../appTools/DynamicAppToolRegistry'
import { browserTool, withBrowserTurn, type BrowserTurn } from './browserTool'

type Dispatch = (args: unknown, callId?: string) => ReturnType<DynamicAppToolRegistry['dispatch']>

function setup(): {
  registry: DynamicAppToolRegistry
  grant: BrowserTurn
  contents: WebContents
  current: Mock<() => WebContents>
  sendCommand: Mock<(method: string) => Promise<unknown>>
  dispatch: Dispatch
  invoke: Dispatch
  snapshot(): Promise<string>
} {
  const registry = new DynamicAppToolRegistry()
  registry.register(browserTool)
  let attached = false
  const sendCommand = vi.fn(async (method: string): Promise<unknown> => {
    if (method === 'Page.enable') return {}
    if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'main' } } }
    if (method === 'Page.createIsolatedWorld') return { executionContextId: 12 }
    if (method === 'Accessibility.getFullAXTree')
      return {
        nodes: [
          { nodeId: '1', role: { value: 'button' }, name: { value: 'Submit' }, backendDOMNodeId: 7 }
        ]
      }
    if (method === 'Runtime.evaluate') return { result: { value: true, objectId: 'root' } }
    if (method === 'DOM.describeNode') return { node: { backendNodeId: 1 } }
    if (method === 'DOM.resolveNode') return { object: { objectId: 'node-7' } }
    if (method === 'Runtime.callFunctionOn') return { result: { value: 'clicked' } }
    throw new Error('unexpected operation')
  })
  const contents = {
    debugger: {
      attach: () => {
        attached = true
      },
      detach: () => {
        attached = false
      },
      isAttached: () => attached,
      sendCommand
    },
    isDestroyed: () => false
  } as unknown as WebContents
  const current = vi.fn(() => contents)
  const page = new BrowserPage(current)
  const grant = { execute: page.execute.bind(page), stop: new AbortController() }
  const dispatch: Dispatch = (args, callId = 'tool-1') =>
    registry.dispatch({
      tool: 'browser_use',
      threadId: 'chat',
      turnId: 'turn',
      callId,
      arguments: args
    })
  const invoke: Dispatch = (args, callId) => withBrowserTurn(grant, () => dispatch(args, callId))
  const snapshot = async (): Promise<string> => {
    const result = await invoke({ action: 'snapshot' })
    const first = result.contentItems[0]
    if (first?.type !== 'inputText') throw new Error('No snapshot')
    const ref = first.text.match(/@e\d+/)?.[0]
    expect(ref).toBeTruthy()
    return ref!
  }
  return { registry, grant, contents, sendCommand, current, dispatch, invoke, snapshot }
}

describe('native browser turn', () => {
  it('requires the granting native dispatch and never accepts a model-supplied tab or script', async () => {
    const { registry, dispatch, invoke, current } = setup()
    expect(await registry.pipeProjection({ hostId: 'local' })).toEqual([])
    expect(await registry.nativeProjection({ hostId: 'remote' })).toEqual([])
    expect((await dispatch({ action: 'snapshot' })).success).toBe(false)
    for (const args of [
      { action: 'snapshot', viewId: 'browser-1' },
      { action: 'snapshot', script: 'any' },
      { action: 'click', ref: 'invalid' },
      { action: 'fill', ref: 'e1' },
      { action: 'wait' },
      { action: 'append', ref: 'e1', text: 'a'.repeat(10001) }
    ])
      expect((await invoke(args)).success).toBe(false)
    expect(current).not.toHaveBeenCalled()
  })

  it('rejects a stale element and a repeated call without replaying a submitted write', async () => {
    const { invoke, snapshot, sendCommand } = setup()
    const ref = await snapshot()
    expect((await invoke({ action: 'click', ref: 'e99999' })).success).toBe(false)
    expect((await invoke({ action: 'click', ref }, 'write')).success).toBe(true)
    expect((await invoke({ action: 'click', ref }, 'write')).success).toBe(false)
    expect(
      sendCommand.mock.calls.filter(([method]) => method === 'Runtime.callFunctionOn')
    ).toHaveLength(1)
  })

  it('checks a large public tree once and never expands a closed component', async () => {
    const { sendCommand, invoke } = setup()
    const original = sendCommand.getMockImplementation()!
    sendCommand.mockImplementation(async (method) => {
      if (method === 'DOM.describeNode')
        return {
          node: {
            backendNodeId: 1,
            children: [
              ...Array.from({ length: 10000 }, (_, i) => ({ backendNodeId: i + 10 })),
              { backendNodeId: 2, shadowRoots: [{ backendNodeId: 3, shadowRootType: 'closed' }] }
            ]
          }
        }
      if (method === 'Accessibility.getFullAXTree')
        return {
          nodes: [
            {
              nodeId: '1',
              role: { value: 'RootWebArea' },
              backendDOMNodeId: 1,
              childIds: ['2', '3']
            },
            {
              nodeId: '2',
              role: { value: 'button' },
              name: { value: 'Visible' },
              backendDOMNodeId: 10
            },
            {
              nodeId: '3',
              role: { value: 'button' },
              name: { value: 'Private' },
              backendDOMNodeId: 4
            }
          ]
        }
      return original(method)
    })
    const snapshot = await invoke({ action: 'snapshot' })
    expect(JSON.stringify(snapshot.contentItems)).toContain('Visible')
    expect(JSON.stringify(snapshot.contentItems)).not.toContain('Private')
    expect(sendCommand.mock.calls.filter(([method]) => method === 'DOM.describeNode')).toHaveLength(
      1
    )
  })

  it('rejects a collapsed capture, restores throttling and leaves the previous edit alone', async () => {
    const { invoke, snapshot, sendCommand, contents } = setup()
    const throttle = vi.fn()
    Object.assign(contents, {
      getBackgroundThrottling: () => true,
      setBackgroundThrottling: throttle,
      invalidate: vi.fn(),
      capturePage: async () => ({ getSize: () => ({ width: 2, height: 2 }) })
    })
    const ref = await snapshot()
    expect((await invoke({ action: 'click', ref }, 'write')).success).toBe(true)
    const capture = await invoke({ action: 'screenshot' }, 'capture')
    expect(capture).toMatchObject({
      success: false,
      contentItems: [{ type: 'inputText', text: expect.stringContaining('capture_unavailable') }]
    })
    expect(throttle.mock.calls).toEqual([[false], [true]])
    expect(contents.debugger.isAttached()).toBe(false)
    expect(
      sendCommand.mock.calls.filter(([method]) => method === 'Runtime.callFunctionOn')
    ).toHaveLength(1)
  })

  it.each(['stop', 'navigation'] as const)(
    'checks control after resolving a node when interrupted by %s',
    async (reason) => {
      const { invoke, snapshot, sendCommand, grant, current, contents } = setup()
      const ref = await snapshot()
      const original = sendCommand.getMockImplementation()!
      sendCommand.mockImplementation(async (method) => {
        if (method === 'DOM.resolveNode') {
          if (reason === 'stop') grant.stop.abort()
          else
            current.mockImplementation(() => {
              throw new Error('changed')
            })
        }
        return original(method)
      })
      expect((await invoke({ action: 'click', ref })).success).toBe(false)
      expect(sendCommand.mock.calls.some(([method]) => method === 'Runtime.callFunctionOn')).toBe(
        false
      )
      expect(contents.debugger.isAttached()).toBe(false)
    }
  )
})

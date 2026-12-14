import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { BrowserOperationError } from '../../../vendors/browser-use'
import type { FeatureRequest } from './BrowserFeaturePolicy'

export const webMcpAction = z.union([
  z.strictObject({ action: z.literal('webmcp'), method: z.literal('fetchTools') }),
  z.strictObject({
    action: z.literal('webmcp'),
    method: z.literal('description'),
    handle: z.uuid()
  }),
  z.strictObject({
    action: z.literal('webmcp'),
    method: z.literal('call'),
    handle: z.uuid(),
    input: z.record(z.string(), z.unknown()),
    timeoutMs: z.number().int().min(1).max(25000).optional()
  })
])

const descriptor = z.object({
  name: z.string().min(1).max(256),
  title: z.string().optional(),
  description: z.string().optional(),
  inputSchema: z.record(z.string(), z.unknown()).nullable(),
  annotations: z.object({ readOnlyHint: z.boolean().optional() }).optional(),
  origin: z.string()
})
const snapshot = z.object({
  generation: z.uuid(),
  tools: z.array(descriptor).max(100)
})

type Tool = z.infer<typeof descriptor>
type Registration = { tool: Tool; generation: string; url: string; loaderId: string }
type NativeTool = Omit<Tool, 'inputSchema'> & {
  inputSchema?: string | Tool['inputSchema']
  window: Window
}
type ModelContext = EventTarget & {
  getTools(): Promise<NativeTool[]>
  executeTool(tool: NativeTool, input: unknown, options: { signal: AbortSignal }): Promise<unknown>
}
type Send = <T>(method: string, params?: object) => Promise<T>
type PageResult<T> = { result: { objectId?: string; value?: T }; exceptionDetails?: unknown }

// Runs in the current document. Only a registration revision survives the
// short-lived CDP attachment. The tool list and its callable stay together
// in a remote object until Main has checked the descriptor and the grant.
async function readRegistration(): Promise<unknown> {
  const context = Reflect.get(document, 'modelContext') as ModelContext | undefined
  if (!context || typeof context.getTools !== 'function' || globalThis.origin === 'null')
    return null
  const key = Symbol.for('daswork.browser.toolRevision')
  if (!Reflect.has(context, key)) {
    const invalidate = (): void => {
      Reflect.set(context, key, crypto.randomUUID())
    }
    invalidate()
    context.addEventListener('toolchange', invalidate)
  }
  const generation = Reflect.get(context, key)
  let tools: NativeTool[]
  try {
    tools = await context.getTools()
  } catch (error) {
    if (error instanceof DOMException && ['SecurityError', 'NotAllowedError'].includes(error.name))
      return null
    throw error
  }
  const fresh = (): boolean =>
    generation === Reflect.get(context, key) && context === Reflect.get(document, 'modelContext')
  if (!fresh() || tools.length > 100) return null
  const local = tools.filter((tool) => tool.window === window && tool.origin === globalThis.origin)
  const summary = JSON.stringify({
    generation,
    tools: local.map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      annotations: tool.annotations,
      inputSchema:
        typeof tool.inputSchema === 'string'
          ? JSON.parse(tool.inputSchema)
          : (tool.inputSchema ?? null),
      origin: tool.origin
    }))
  })
  if (summary.length > 65536) return null
  return {
    summary,
    async call(name: string, input: string, timeout: number) {
      const tool = local.find((entry) => entry.name === name)
      if (!tool || !fresh()) return { stale: true }
      if (![1, 2].includes(context.executeTool.length)) return { unsupported: true }
      const result = await context.executeTool(
        tool,
        context.executeTool.length === 2 ? input : JSON.parse(input),
        { signal: AbortSignal.timeout(timeout) }
      )
      const output = JSON.stringify(result ?? null)
      return output.length <= 65536 ? { output } : { tooLarge: true }
    }
  }
}

const stale = (): BrowserOperationError =>
  new BrowserOperationError('stale_tool: call webmcp fetchTools again on this tab.')

export class BrowserWebMcp {
  private readonly registrations = new Map<string, Registration>()

  clear(): void {
    this.registrations.clear()
  }

  async execute(
    op: z.infer<typeof webMcpAction>,
    url: string,
    loaderId: string,
    send: Send,
    approve: (request: FeatureRequest) => Promise<void>
  ): Promise<string> {
    const origin = new URL(url).origin
    const saved = op.method === 'fetchTools' ? undefined : this.registrations.get(op.handle)
    if (op.method !== 'fetchTools' && (!saved || saved.url !== url || saved.loaderId !== loaderId))
      throw stale()
    let input = ''
    if (op.method === 'call' && saved) {
      input = JSON.stringify(op.input)
      if (Buffer.byteLength(input) > 4096) throw new BrowserOperationError('tool_input_too_large')
      await approve({ action: 'webmcp', origin, name: saved.tool.name, input })
    }
    const { result, exceptionDetails } = await send<PageResult<never>>('Runtime.evaluate', {
      expression: '(' + readRegistration.toString() + ')()',
      awaitPromise: true
    })
    if (exceptionDetails) throw new BrowserOperationError('webmcp_unavailable: discovery')
    const objectId = result.objectId
    const raw = objectId
      ? (
          await send<PageResult<string>>('Runtime.callFunctionOn', {
            objectId,
            functionDeclaration: 'function() { return this.summary }',
            returnByValue: true
          })
        ).result.value
      : undefined
    if (!raw || typeof raw !== 'string' || Buffer.byteLength(raw) > 65536) {
      this.clear()
      if (op.method !== 'fetchTools') throw stale()
      return '{"tools":[]}'
    }
    const { tools, generation } = snapshot.parse(JSON.parse(raw))
    if (
      new Set(tools.map((tool) => tool.name)).size !== tools.length ||
      tools.some((tool) => tool.origin !== origin)
    )
      throw new BrowserOperationError('webmcp_unavailable: invalid registration')
    if (op.method === 'fetchTools') {
      this.clear()
      return JSON.stringify({
        tools: tools.map((tool) => {
          const handle = randomUUID()
          this.registrations.set(handle, { tool, generation, url, loaderId })
          return { ...tool, handle }
        })
      })
    }
    const current = tools.find((tool) => tool.name === saved?.tool.name)
    if (
      !saved ||
      saved.generation !== generation ||
      !current ||
      JSON.stringify(current) !== JSON.stringify(saved.tool)
    ) {
      this.clear()
      throw stale()
    }
    if (op.method === 'description') return JSON.stringify(current)
    const reply = await send<
      PageResult<{ stale?: boolean; unsupported?: boolean; output?: string }>
    >('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration:
        'function(name, input, timeout) { return this.call(name, input, timeout) }',
      arguments: [{ value: current.name }, { value: input }, { value: op.timeoutMs ?? 10000 }],
      awaitPromise: true,
      returnByValue: true
    })
    const value = reply.result.value
    if (value?.stale) throw stale()
    if (value?.unsupported) throw new BrowserOperationError('webmcp_unavailable: executeTool')
    if (
      reply.exceptionDetails ||
      typeof value?.output !== 'string' ||
      Buffer.byteLength(value.output) > 65536
    )
      throw new BrowserOperationError('unknown_result: inspect the page before continuing.')
    return value.output
  }
}

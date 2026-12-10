import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { DynamicToolCallParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/DynamicToolCallParams'
import type { CodexToolCallResult } from '@daswork/codex-app-server-client'
import {
  DynamicAppToolRegistry,
  type NativeDynamicToolSpec,
  type DesktopToolContext
} from './DynamicAppToolRegistry'

const toolName = 'native_diagnostic_echo'
const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
const unavailable = (): Error => new Error('Original diagnostic tool unavailable')
type Scope = { operationId: string; expiresAt: string; signal: AbortSignal; requireCurrent(): void }

/** One registration in the existing host registry; ordinary native/MCP snapshots cannot see it. */
export class NativeDiagnosticTools {
  private static readonly managers = new WeakMap<DynamicAppToolRegistry, NativeDiagnosticTools>()
  private readonly operations = new Map<string, NativeDiagnosticToolSession>()
  private readonly threads = new Map<string, NativeDiagnosticToolSession>()
  private readonly attempted = new Set<string>()

  static forRegistry(registry: DynamicAppToolRegistry): NativeDiagnosticTools {
    let manager = this.managers.get(registry)
    if (!manager) {
      manager = new NativeDiagnosticTools(registry)
      this.managers.set(registry, manager)
    }
    return manager
  }

  private constructor(private readonly registry: DynamicAppToolRegistry) {
    registry.register({
      namespace: 'daswork_app',
      name: toolName,
      description: 'Return a fresh diagnostic result for the original challenge.',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: { challenge: { type: 'string' } },
        required: ['challenge']
      },
      exposure: { native: true, pipe: false },
      availability: async (context) => {
        const session = this.session(context)
        try {
          session?.assertAvailable(context)
          if (session) return { state: 'available' }
        } catch {
          /* Closed diagnostic authority is unavailable. */
        }
        return { state: 'unavailable', reason: 'Original diagnostic tool unavailable.' }
      },
      execute: async (context, input) => {
        const session = this.session(context)
        if (!session || context.signal.aborted) throw unavailable()
        return session.execute(context, input)
      }
    })
  }

  open(raw: Scope): NativeDiagnosticToolSession {
    const operationId = z
      .string()
      .uuid()
      .refine((value) => value === value.toLowerCase())
      .parse(raw.operationId)
    const scope = Object.freeze({
      ...raw,
      operationId,
      expiresAt: z.string().datetime().parse(raw.expiresAt)
    })
    if (
      this.attempted.has(operationId) ||
      this.attempted.size >= 16384 ||
      this.operations.size >= 64
    )
      throw unavailable()
    const session = new NativeDiagnosticToolSession(
      this.registry,
      scope,
      (threadId) => {
        if (this.threads.has(threadId)) throw unavailable()
        this.threads.set(threadId, session)
      },
      () => {
        this.operations.delete(operationId)
        for (const [id, original] of this.threads) if (original === session) this.threads.delete(id)
      }
    )
    session.assertAvailable({ hostId: 'local', diagnosticOperationId: operationId })
    this.attempted.add(operationId)
    this.operations.set(operationId, session)
    return session
  }

  private session(context: DesktopToolContext): NativeDiagnosticToolSession | undefined {
    return context.threadId
      ? this.threads.get(context.threadId)
      : context.diagnosticOperationId
        ? this.operations.get(context.diagnosticOperationId)
        : undefined
  }
}

/** Main owns the actual thread/turn bindings and the value revealed only in the tool result. */
export class NativeDiagnosticToolSession {
  readonly challenge = randomUUID()
  readonly expectedResult = randomUUID()
  private threadId?: string
  private turnId?: string
  private used = false
  private closed = false
  constructor(
    private readonly registry: DynamicAppToolRegistry,
    private readonly scope: Scope,
    private readonly attach: (threadId: string) => void,
    private readonly detach: () => void
  ) {}

  async snapshot(): Promise<readonly NativeDynamicToolSpec[]> {
    this.current()
    const projection = await this.registry.nativeProjection({
      hostId: 'local',
      diagnosticOperationId: this.scope.operationId
    })
    this.current()
    const tools = projection.flatMap((spec) =>
      spec.type === 'namespace' && spec.name === 'daswork_app'
        ? [{ ...spec, tools: spec.tools.filter((tool) => tool.name === toolName) }]
        : []
    )
    if (tools.length !== 1 || tools[0].tools.length !== 1) throw unavailable()
    return tools
  }

  attachThread(id: string): void {
    this.current()
    nativeId.parse(id)
    if (this.threadId) throw unavailable()
    this.attach(id)
    this.threadId = id
  }
  armTurn(id: string): void {
    this.current()
    nativeId.parse(id)
    if (!this.threadId || this.turnId || this.used) throw unavailable()
    this.turnId = id
  }
  async handle(params: DynamicToolCallParams, signal: AbortSignal): Promise<CodexToolCallResult> {
    this.current()
    if (
      signal.aborted ||
      params.namespace !== 'daswork_app' ||
      params.tool !== toolName ||
      params.threadId !== this.threadId ||
      params.turnId !== this.turnId ||
      !params.callId
    )
      throw unavailable()
    const result = await this.registry.dispatch(params, signal)
    this.current()
    if (!result.success || !this.used || signal.aborted) throw unavailable()
    return result
  }
  assertAvailable(context: DesktopToolContext): void {
    this.current()
    if (context.hostId !== 'local' || this.used) throw unavailable()
    if (context.threadId) {
      if (context.threadId !== this.threadId || !this.turnId || context.turnId !== this.turnId)
        throw unavailable()
    } else if (context.diagnosticOperationId !== this.scope.operationId) throw unavailable()
  }
  execute(context: DesktopToolContext, input: unknown): CodexToolCallResult {
    this.assertAvailable(context)
    if (!context.threadId || !context.turnId || !context.callId) throw unavailable()
    nativeId.parse(context.callId)
    const args = z
      .object({ challenge: z.literal(this.challenge) })
      .strict()
      .safeParse(input)
    if (!args.success) throw unavailable()
    this.used = true
    return { success: true, contentItems: [{ type: 'inputText', text: this.expectedResult }] }
  }
  get completed(): boolean {
    return this.used
  }
  get operationId(): string {
    return this.scope.operationId
  }
  close(): void {
    this.closed = true
    this.detach()
  }
  private current(): void {
    const end = Date.parse(this.scope.expiresAt)
    if (
      this.closed ||
      this.scope.signal.aborted ||
      !Number.isFinite(end) ||
      end <= Date.now() ||
      end - Date.now() > 300_000
    )
      throw unavailable()
    this.scope.requireCurrent()
  }
}

import type { AppServerClient, ServerRequest } from '@daswork/codex-app-server-client'
import type { PermissionsRequestApprovalResponse } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/PermissionsRequestApprovalResponse'
import type { NativeCodexRunDriverInput } from './NativeCodexRunDriver'
import { codexTurnActivityFromServerRequest } from './CodexTurnActivity'

export type NativeServerRequestHandlers = Pick<
  NativeCodexRunDriverInput,
  'ephemeral' | 'onApprovalRequest' | 'onDynamicToolCall' | 'onTurnActivity'
>

export function registerNativeServerRequestHandlers(
  client: AppServerClient,
  route: (request: ServerRequest, batches: Map<string, unknown[]>) => Promise<unknown>
): () => void {
  const removers: Array<() => void> = []
  const fileChangeBatches = new Map<string, unknown[]>()
  removers.push(
    client.onNotification('item/started', (params) => {
      const item = isRecord(params) ? params.item : undefined
      if (!isRecord(item) || item.type !== 'fileChange') return
      const key = fileChangeKey(params, item.id)
      const changes = arrayValue(item.changes)
      if (key && changes) fileChangeBatches.set(key, changes)
    })
  )
  removers.push(
    client.onNotification('item/fileChange/patchUpdated', (params) => {
      const itemId = isRecord(params) ? params.itemId : undefined
      const key = fileChangeKey(params, itemId)
      const changes = isRecord(params) ? arrayValue(params.changes) : undefined
      if (key && changes) fileChangeBatches.set(key, changes)
    })
  )
  removers.push(
    client.onNotification('item/completed', (params) => {
      const item = isRecord(params) ? params.item : undefined
      if (!isRecord(item)) return
      const key = fileChangeKey(params, item.id)
      if (key) fileChangeBatches.delete(key)
    })
  )
  removers.push(
    client.onNotification('turn/completed', (params) => {
      const threadId = isRecord(params) ? params.threadId : undefined
      const turn = isRecord(params) ? params.turn : undefined
      const turnId = isRecord(turn) ? turn.id : undefined
      if (typeof threadId !== 'string' || typeof turnId !== 'string') return
      const prefix = `${threadId}\0${turnId}\0`
      for (const key of fileChangeBatches.keys()) {
        if (key.startsWith(prefix)) fileChangeBatches.delete(key)
      }
    })
  )
  for (const method of SERVER_REQUEST_METHODS) {
    removers.push(
      client.onRequest(
        method,
        async (params, request) =>
          route({ method, id: request.id, params } as ServerRequest, fileChangeBatches),
        // Turn ownership and file-change data are established by earlier notifications.
        { waitForQueuedNotifications: true }
      )
    )
  }
  return () => {
    for (const remove of removers) remove()
  }
}

export async function routeNativeServerRequest(
  request: ServerRequest,
  input: NativeServerRequestHandlers,
  fileChangeBatches = new Map<string, unknown[]>()
): Promise<unknown> {
  if (input.ephemeral) {
    throw new NativeServerRequestUnsupportedError(`ephemeral/${request.method}`)
  }
  const activity = codexTurnActivityFromServerRequest(request.method, request.params)
  if (activity) await input.onTurnActivity?.(activity)
  switch (request.method) {
    case 'item/commandExecution/requestApproval':
      return {
        decision: (await input.onApprovalRequest?.('command', request.params)) ?? 'cancel'
      }
    case 'item/fileChange/requestApproval': {
      const key = fileChangeKey(request.params, request.params.itemId)
      const changes = key ? fileChangeBatches.get(key) : undefined
      const requestRecord = request.params as Record<string, unknown>
      const requestedChanges = arrayValue(requestRecord.changes)
      return {
        decision:
          (await input.onApprovalRequest?.('file-change', {
            ...request.params,
            changes: changes ?? requestedChanges ?? []
          })) ?? 'cancel'
      }
    }
    case 'item/tool/requestUserInput':
      return input.onApprovalRequest?.('tool-user-input', request.params) ?? { answers: {} }
    case 'mcpServer/elicitation/request':
      return input.onApprovalRequest?.('mcp-elicitation', request.params) ?? { action: 'decline' }
    case 'item/permissions/requestApproval':
      return (
        input.onApprovalRequest?.('permission-request', request.params) ??
        ({ permissions: {}, scope: 'turn' } satisfies PermissionsRequestApprovalResponse)
      )
    case 'item/tool/call':
      return (
        input.onDynamicToolCall?.(request.params) ?? {
          success: false,
          contentItems: [{ type: 'inputText', text: 'This desktop tool is unavailable.' }]
        }
      )
    case 'account/chatgptAuthTokens/refresh':
    case 'attestation/generate':
    case 'currentTime/read':
    case 'applyPatchApproval':
    case 'execCommandApproval':
      throw new NativeServerRequestUnsupportedError(request.method)
    default:
      return assertNever(request)
  }
}

class NativeServerRequestUnsupportedError extends Error {
  constructor(method: string) {
    super(`Unsupported Codex server request: ${method}`)
    this.name = 'NativeServerRequestUnsupportedError'
  }
}

const SERVER_REQUEST_METHODS: ServerRequest['method'][] = [
  'item/commandExecution/requestApproval',
  'item/fileChange/requestApproval',
  'item/tool/requestUserInput',
  'mcpServer/elicitation/request',
  'item/permissions/requestApproval',
  'item/tool/call',
  'account/chatgptAuthTokens/refresh',
  'attestation/generate',
  'currentTime/read',
  'applyPatchApproval',
  'execCommandApproval'
]

function arrayValue(value: unknown): unknown[] | undefined {
  return Array.isArray(value) ? value : undefined
}

function fileChangeKey(params: unknown, itemId: unknown): string | undefined {
  if (!isRecord(params)) return undefined
  const threadId = params.threadId
  const turnId = params.turnId
  if (typeof threadId !== 'string' || typeof turnId !== 'string' || typeof itemId !== 'string') {
    return undefined
  }
  return `${threadId}\0${turnId}\0${itemId}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
function assertNever(value: never): never {
  throw new NativeServerRequestUnsupportedError(String(value))
}

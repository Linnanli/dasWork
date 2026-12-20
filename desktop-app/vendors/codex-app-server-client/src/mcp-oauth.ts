import type { CodexContextCatalogJsonRpcClientLike } from './context-catalog-client'
import type { McpServerOauthLoginCompletedNotification } from './protocol/app-server-protocol/v2/McpServerOauthLoginCompletedNotification'
import type { McpServerOauthLoginParams } from './protocol/app-server-protocol/v2/McpServerOauthLoginParams'
import type { McpServerOauthLoginResponse } from './protocol/app-server-protocol/v2/McpServerOauthLoginResponse'

type Login = {
  name: string
  openAuthorization: (url: string) => Promise<void>
}

// The native callback has no attempt id or cancellation method. Keep the lease and
// reserve the service until the callback or the native five-minute deadline, even
// if the UI has already stopped waiting. Never pass OAuth errors or URLs to the UI.
export async function loginWorkbenchMcpServer(
  client: CodexContextCatalogJsonRpcClientLike,
  input: Login,
  onOpenFailed: () => void,
  signal?: AbortSignal
): Promise<'connected' | 'failed' | 'timeout' | 'unavailable'> {
  signal?.throwIfAborted()
  let finish!: (result: 'connected' | 'failed' | 'timeout') => void
  const completed = new Promise<'connected' | 'failed' | 'timeout'>((resolve) => {
    finish = resolve
  })
  const remove = client.onNotification('mcpServer/oauthLogin/completed', (params) => {
    const event = params as McpServerOauthLoginCompletedNotification | null
    if (event?.name === input.name && (event.threadId === null || event.threadId === undefined)) {
      finish(event.success === true ? 'connected' : 'failed')
    }
  })
  const removeTermination = client.onTransportTermination?.(() => finish('failed'))
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const response = await client.request<McpServerOauthLoginResponse>('mcpServer/oauth/login', {
      name: input.name
    } satisfies McpServerOauthLoginParams)
    timer = setTimeout(() => finish('timeout'), 310_000)
    if (!signal?.aborted) {
      try {
        await Promise.race([input.openAuthorization(response.authorizationUrl), completed])
      } catch {
        // The native listener is already running even when the browser fails to open.
        onOpenFailed()
      }
    }
    const result = await completed
    if (result === 'connected') {
      await client.request('config/mcpServer/reload')
    }
    return result
  } catch {
    return 'unavailable'
  } finally {
    clearTimeout(timer)
    removeTermination?.()
    remove()
  }
}

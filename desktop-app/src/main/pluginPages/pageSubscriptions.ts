import type { PluginNotification } from '../../shared/pluginPages'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { McpServerStatus, NativePluginPages } from '../codexRun/NativePluginPages'
import type { PluginFileResource } from '../rightWorkspace/PluginFileResource'
import { fields, type Target } from './pageTargets'

type Subscribe = NativePluginPages['subscribe']
type Notify = (method: PluginNotification['method'], params: PluginNotification['params']) => void
const eventId = z.string().min(1).max(256)
const eventRequest = z.object({
  name: z.string().trim().min(1).max(512),
  subscriptionId: eventId,
  arguments: z.record(z.string(), z.json()).default({})
})

// Registration belongs to the visible document, not to the underlying account
// connection. Stop in-flight subscriptions as well as established listeners.
function isEvent(method: string): method is `notifications/events/${string}` {
  return /^notifications\/events\/[a-zA-Z0-9_-]{1,128}$/u.test(method)
}

export class PageSubscriptions {
  private readonly stops = new Map<string, () => void>()
  constructor(private readonly notify: Notify) {}

  clear(): void {
    for (const stop of this.stops.values()) stop()
    this.stops.clear()
  }

  private stop(key: string): void {
    this.stops.get(key)?.()
    this.stops.delete(key)
  }

  file(file: PluginFileResource | undefined, uri: unknown, subscribe: boolean): void {
    if (!file || uri !== file.uri) throw Error('PLUGIN_RESOURCE_UNAVAILABLE')
    if (!subscribe) this.stop('file')
    else if (!this.stops.has('file'))
      this.stops.set(
        'file',
        file.subscribe(file.uri, () => {
          this.notify('notifications/resources/updated', { uri })
        })
      )
  }

  unsubscribe(id: unknown): void {
    this.stop('event:' + eventId.parse(id))
  }

  async event(
    subscribe: Subscribe,
    threadId: string,
    server: McpServerStatus,
    target: Target,
    raw: unknown,
    signal: AbortSignal
  ): Promise<void> {
    const { name, arguments: args, subscriptionId: id } = eventRequest.parse(raw)
    const connectorId = target.origin?.appContext?.connectorId
    if (!connectorId || connectorId !== target.connectorId || target.server !== 'codex_apps')
      throw Error('PLUGIN_EVENTS_UNAVAILABLE')
    const key = 'event:' + id
    if (this.stops.has(key) || this.stops.size >= 32) throw Error('PLUGIN_SUBSCRIPTION_UNAVAILABLE')
    const pending = new AbortController()
    const cancel = (): void => pending.abort()
    this.stops.set(key, cancel)
    const current = AbortSignal.any([pending.signal, signal])
    try {
      const stop = await subscribe(
        threadId,
        server,
        {
          server: server.name,
          name,
          arguments: args,
          subscriptionId: randomUUID(),
          _meta: {
            'x-codex-turn-metadata': {
              mcp_request_meta: {
                link_id: target.origin?.appContext?.linkId ?? null,
                selected_connector_ids: [connectorId]
              }
            }
          }
        },
        (event) => {
          if (current.aborted || !isEvent(event.method)) return
          const data = fields(event.params)
          this.notify(event.method, {
            ...data,
            _meta: { ...fields(data._meta), 'io.modelcontextprotocol/subscriptionId': id }
          })
          if (event.method === 'notifications/events/terminated') this.stop(key)
        },
        current
      )
      if (current.aborted) {
        stop()
        current.throwIfAborted()
      }
      this.stops.set(key, () => {
        pending.abort()
        stop()
      })
    } catch (error) {
      if (this.stops.get(key) === cancel) this.stops.delete(key)
      throw error
    }
  }
}

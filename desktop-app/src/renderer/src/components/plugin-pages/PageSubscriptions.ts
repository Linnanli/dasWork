import type { PluginPageRequest, PluginPagesApi } from '../../../../shared/pluginPages'

type Subscription = {
  method: 'resources/subscribe' | 'openai/events/subscribe'
  params: Record<string, unknown>
}

// Main ends subscriptions whenever a page becomes hidden. Restore only
// acknowledged subscriptions, never tool calls or other guest requests.
export class PageSubscriptions {
  private readonly active = new Map<string, Subscription>()

  clear(): void {
    this.active.clear()
  }

  acknowledge(method: PluginPageRequest['method'], params: Record<string, unknown>): void {
    if (method === 'resources/subscribe') this.active.set('file', { method, params })
    if (method === 'resources/unsubscribe') this.active.delete('file')
    if (method === 'openai/events/subscribe')
      this.active.set('event:' + params.subscriptionId, { method, params })
    if (method === 'openai/events/unsubscribe') this.active.delete('event:' + params.subscriptionId)
  }

  terminated(id: unknown): void {
    if (typeof id === 'string') this.active.delete('event:' + id)
  }

  async restore(
    api: PluginPagesApi,
    pageId: string,
    isCurrent: () => boolean,
    post: (payload: Record<string, unknown>) => void
  ): Promise<void> {
    if (!api.request || !this.active.size || !isCurrent()) return
    await Promise.all(
      [...this.active].map(async ([key, subscription]) => {
        const { method, params } = subscription
        try {
          await api.request?.({ pageId, method, params })
          // A resumed watcher alone is not evidence of a file change. A
          // synthetic update could overwrite the guest's unsubmitted draft.
        } catch {
          if (!isCurrent() || this.active.get(key) !== subscription) return
          this.active.delete(key)
          if (method === 'openai/events/subscribe')
            post({
              method: 'notifications/events/terminated',
              params: { _meta: { 'io.modelcontextprotocol/subscriptionId': params.subscriptionId } }
            })
          else console.warn('[plugin-pages] PLUGIN_RESOURCE_SUBSCRIPTION_LOST')
        }
      })
    )
  }
}

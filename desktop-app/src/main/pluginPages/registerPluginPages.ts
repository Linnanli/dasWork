import type { IpcMain } from 'electron'
import {
  pluginPageChannels as channels,
  pageThread,
  pageList,
  pageActive,
  pageWorkbenchActive,
  pageRequest,
  pageSearch,
  pageRecommendations,
  pageResultUi,
  pageOpen,
  pageResource,
  pageTool,
  pageCancel,
  pageHandle
} from '../../shared/pluginPages'
import { pluginSettingsRequest } from '../../shared/pluginSettings'
import type { PluginPageHost } from './PluginPageHost'

export function registerPluginPages(ipc: Pick<IpcMain, 'handle'>, host: PluginPageHost): void {
  const handle = (channel: string, action: (owner: number, payload: unknown) => unknown): void => {
    ipc.handle(channel, async (event, payload: unknown) => {
      try {
        return await action(event.sender.id, payload)
      } catch (error) {
        if (
          error instanceof Error &&
          (error.name === 'AbortError' || error.name === 'CodexRequestCancelledError')
        )
          throw Error('PLUGIN_CANCELLED')
        const code =
          error instanceof Error && /^PLUGIN_[A-Z_]+$/.test(error.message)
            ? error.message
            : 'PLUGIN_REQUEST_FAILED'
        throw Error(code)
      }
    })
  }
  handle(channels.list, (owner, raw) => {
    const { threadId, kind } = pageList.parse(raw)
    return host.list(owner, threadId, kind)
  })
  handle(channels.active, (owner, raw) => host.setActive(owner, pageActive.parse(raw)))
  handle(channels.workbenchActive, (owner, raw) =>
    host.setWorkbenchActive(owner, pageWorkbenchActive.parse(raw).active)
  )
  handle(channels.settings, (owner, raw) => host.settings(owner, pluginSettingsRequest.parse(raw)))
  handle(channels.resultUi, (owner, raw) => host.resultUi(owner, pageResultUi.parse(raw)))
  handle(channels.request, (owner, raw) => host.request(owner, pageRequest.parse(raw)))
  handle(channels.mentionSources, (owner, raw) =>
    host.mentionSources(owner, pageThread.parse(raw).threadId)
  )
  handle(channels.searchMentions, (owner, raw) => host.searchMentions(owner, pageSearch.parse(raw)))
  handle(channels.recommendations, (owner, raw) =>
    host.recommendations(owner, pageRecommendations.parse(raw))
  )
  handle(channels.open, (owner, raw) => {
    const request = pageOpen.parse(raw)
    return host.open(owner, request.threadId, request.ref, request.resume)
  })
  handle(channels.call, (owner, raw) => host.call(owner, pageTool.parse(raw)))
  handle(channels.read, (owner, raw) => {
    const request = pageResource.parse(raw)
    return host.resource(owner, request.pageId, request.uri, request._meta, request.requestId)
  })
  handle(channels.cancel, (owner, raw) => host.cancel(owner, pageCancel.parse(raw)))
  handle(channels.close, (owner, raw) => host.close(owner, pageHandle.parse(raw).pageId))
}

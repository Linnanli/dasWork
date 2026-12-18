import type { IpcRenderer, IpcRendererEvent } from 'electron'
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
  type PluginNotification,
  pageOpen,
  pageTool,
  pageCancel,
  pageResource,
  pageHandle,
  type PluginPagesApi
} from '../shared/pluginPages'

import { pluginSettingsRequest } from '../shared/pluginSettings'

export function createPluginPagesBridge(
  ipc: Pick<IpcRenderer, 'invoke' | 'on' | 'removeListener'>
): PluginPagesApi {
  const options = { jitless: true }
  return {
    list: (input) => ipc.invoke(channels.list, pageList.parse(input, options)),
    open: (input) => ipc.invoke(channels.open, pageOpen.parse(input, options)),
    call: (input) => ipc.invoke(channels.call, pageTool.parse(input, options)),
    read: (input) => ipc.invoke(channels.read, pageResource.parse(input, options)),
    cancel: (input) => ipc.invoke(channels.cancel, pageCancel.parse(input, options)),
    close: (input) => ipc.invoke(channels.close, pageHandle.parse(input, options)),
    request: (input) => ipc.invoke(channels.request, pageRequest.parse(input, options)),
    setActive: (input) => ipc.invoke(channels.active, pageActive.parse(input, options)),
    setWorkbenchActive: (input) =>
      ipc.invoke(channels.workbenchActive, pageWorkbenchActive.parse(input, options)),
    settings: (input) => ipc.invoke(channels.settings, pluginSettingsRequest.parse(input, options)),
    resultUi: (input) => ipc.invoke(channels.resultUi, pageResultUi.parse(input, options)),
    mentionSources: (input) =>
      ipc.invoke(channels.mentionSources, pageThread.parse(input, options)),
    searchMentions: (input) =>
      ipc.invoke(channels.searchMentions, pageSearch.parse(input, options)),
    recommendations: (input) =>
      ipc.invoke(channels.recommendations, pageRecommendations.parse(input, options)),
    onNotification(callback) {
      const listener = (_event: IpcRendererEvent, event: PluginNotification): void => {
        if (typeof event?.pageId === 'string' && typeof event.method === 'string') callback(event)
      }
      ipc.on(channels.notification, listener)
      return () => ipc.removeListener(channels.notification, listener)
    },
    onInvalidate(callback) {
      const listener = (_event: IpcRendererEvent, payload: unknown): void => {
        if (Array.isArray(payload) && payload.every((id) => typeof id === 'string'))
          callback(payload)
      }
      ipc.on(channels.invalidate, listener)
      return () => ipc.removeListener(channels.invalidate, listener)
    }
  }
}

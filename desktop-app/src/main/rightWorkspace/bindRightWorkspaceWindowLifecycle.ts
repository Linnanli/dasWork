import type { BrowserWindow } from 'electron'

import type { RightWorkspaceIpcRegistration } from './registerRightWorkspaceIpc'

export function bindRightWorkspaceWindowLifecycle(
  window: BrowserWindow,
  registration: Pick<
    RightWorkspaceIpcRegistration,
    'attachWindow' | 'detachWindow' | 'disposeWindow'
  >,
  account?: AbortSignal
): void {
  if (account?.aborted) return
  const contents = window.webContents
  const ownerId = contents.id
  registration.attachWindow(window)

  // Child preview frames and same-document navigation keep the owner's workspace alive.
  const detach = (details: { isMainFrame: boolean; isSameDocument: boolean }): void => {
    if (details.isMainFrame && !details.isSameDocument) registration.detachWindow(ownerId)
  }
  const attach = (_event: unknown, isMainFrame: boolean): void => {
    if (isMainFrame && !window.isDestroyed()) registration.attachWindow(window)
  }
  const dispose = (): void => registration.disposeWindow(ownerId)
  const unbind = (): void => {
    contents.removeListener('did-start-navigation', detach)
    contents.removeListener('did-frame-finish-load', attach)
    contents.removeListener('render-process-gone', dispose)
    window.removeListener('closed', close)
    account?.removeEventListener('abort', unbind)
  }
  const close = (): void => {
    unbind()
    dispose()
  }
  contents.on('did-start-navigation', detach)
  contents.on('did-frame-finish-load', attach)
  contents.on('render-process-gone', dispose)
  window.on('closed', close)
  account?.addEventListener('abort', unbind, { once: true })
}

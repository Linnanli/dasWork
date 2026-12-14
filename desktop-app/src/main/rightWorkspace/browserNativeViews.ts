import { BaseWindow, dialog, WebContentsView, type BrowserWindow, type Session } from 'electron'
import { isBrowserWorkspaceUrl } from '../../shared/browserWorkspaceApi'
import type {
  BrowserWorkspaceHostAdapter,
  BrowserWorkspaceViewAdapter
} from './BrowserWorkspaceService'

export function browserNativeViews(
  window: BrowserWindow,
  browserSession: Session
): Pick<BrowserWorkspaceHostAdapter, 'createView' | 'attachView' | 'detachView'> {
  const nativeViews = new WeakMap<BrowserWorkspaceViewAdapter, WebContentsView>()
  return {
    createView: ({ bounds, canNavigate, openPopup }) => {
      const nativeView = new WebContentsView({
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          webSecurity: true,
          webviewTag: false,
          session: browserSession
        }
      })
      const webContents = nativeView.webContents
      let detached: BrowserWorkspaceViewAdapter['detached']
      nativeView.setBounds(bounds)
      webContents.setWindowOpenHandler(({ url, postBody }) => {
        // Never resubmit a form when opening a background GET in our own session.
        if (!postBody) openPopup(url)
        return { action: 'deny' }
      })
      webContents.on('will-navigate', (event) => {
        if (!canNavigate(event.url)) event.preventDefault()
      })
      webContents.on('will-redirect', (event) => {
        if (!(event.isMainFrame ? canNavigate(event.url) : isBrowserWorkspaceUrl(event.url)))
          event.preventDefault()
      })
      webContents.on('certificate-error', (event, _url, _error, _certificate, callback) => {
        event.preventDefault()
        callback(false)
      })
      const adapter: BrowserWorkspaceViewAdapter = {
        get detached() {
          return detached
        },
        // Move the same sandboxed view. A BaseWindow has no renderer or IPC
        // bridge and cannot claim a second conversation or sign-in session.
        detachToWindow(changed) {
          const panel = new BaseWindow({
            width: 960,
            height: 720,
            minWidth: 320,
            minHeight: 240,
            show: false,
            autoHideMenuBar: true
          })
          const layout = (): void => {
            const [width, height] = panel.getContentSize()
            nativeView.setBounds({ x: 0, y: 0, width, height })
          }
          const title = (): void => {
            const origin = URL.parse(webContents.getURL())?.origin
            panel.setTitle(origin && origin !== 'null' ? 'DasWork · ' + origin : 'DasWork')
          }
          const dock = (): void => panel.close()
          panel.once('close', (event) => {
            // Electron 39 on Linux can crash if the X11 shell is destroyed
            // while its WebContentsView moves out of a just-shown window.
            // Release the view synchronously, then destroy only the empty shell.
            if (process.platform === 'linux') {
              event.preventDefault()
              setImmediate(() => {
                if (!panel.isDestroyed()) panel.destroy()
              })
            }
            detached = undefined
            panel.off('hide', changed)
            panel.off('minimize', changed)
            panel.off('resize', layout)
            webContents.off('did-navigate', title)
            webContents.off('destroyed', dock)
            panel.contentView.removeChildView(nativeView)
            if (!window.isDestroyed()) changed()
          })
          panel.on('resize', layout)
          panel.on('hide', changed)
          panel.on('minimize', changed)
          webContents.on('did-navigate', title)
          webContents.once('destroyed', dock)
          detached = {
            get visible() {
              return panel.isVisible() && !panel.isMinimized()
            },
            get focused() {
              return panel.isFocused()
            },
            show: () => panel.show(),
            hide: () => panel.hide(),
            dock
          }
          try {
            title()
            window.contentView.removeChildView(nativeView)
            panel.contentView.addChildView(nativeView)
            layout()
            nativeView.setVisible(true)
            panel.show()
            changed()
          } catch (error) {
            dock()
            throw error
          }
        },
        async requestUserFiles(multiple) {
          if (!window.isVisible() || window.isMinimized() || !nativeView.getVisible()) return []
          const origin = new URL(webContents.getURL()).origin
          const selection = await dialog.showOpenDialog(window, {
            title: '选择要上传到 ' + origin + ' 的文件',
            message: '所选文件将提供给 ' + origin,
            buttonLabel: '允许上传',
            properties: multiple ? ['openFile', 'multiSelections'] : ['openFile']
          })
          if (
            selection.canceled ||
            window.isDestroyed() ||
            !window.isVisible() ||
            window.isMinimized()
          )
            return []
          return selection.filePaths
        },
        async confirmDownloadPath(path, signal) {
          if (!window.isVisible() || window.isMinimized() || !nativeView.getVisible()) return false
          const answer = await dialog.showMessageBox(window, {
            title: '分享下载路径',
            type: 'question',
            message: '允许 AI 在当前对话中查看此文件的完整保存路径？',
            detail: path,
            buttons: ['仅允许这次', '拒绝'],
            cancelId: 1,
            defaultId: 1,
            signal
          })
          return (
            answer.response === 0 &&
            !window.isDestroyed() &&
            window.isVisible() &&
            !window.isMinimized()
          )
        },
        loadURL: (url: string) => webContents.loadURL(url),
        mountHiddenSurface: () => {
          // On Windows and Linux the native surface belongs to a window.
          // Mount after navigation, staying hidden without selecting this page.
          if (
            detached ||
            process.platform === 'darwin' ||
            window.contentView.children.includes(nativeView)
          )
            return
          nativeView.setVisible(false)
          window.contentView.addChildView(nativeView)
          return () => {
            if (!window.isDestroyed() && !webContents.isDestroyed() && !nativeView.getVisible())
              window.contentView.removeChildView(nativeView)
          }
        },
        setBounds: (nextBounds) => {
          if (detached) return
          // A zero-height layout hides the surface. Resizing Chromium to zero
          // also collapses the document and can yield a 1 × 1 capture on macOS.
          if (!nextBounds.height) {
            nativeView.setVisible(false)
            return
          }
          nativeView.setBounds(nextBounds)
          nativeView.setVisible(true)
        },
        goBack: () => webContents.navigationHistory.goBack(),
        goForward: () => webContents.navigationHistory.goForward(),
        reload: () => webContents.reload(),
        stop: () => webContents.stop(),
        destroy: () => {
          detached?.dock()
          if (!webContents.isDestroyed()) webContents.close()
        },
        isDestroyed: () => webContents.isDestroyed(),
        canGoBack: () => webContents.navigationHistory.canGoBack(),
        canGoForward: () => webContents.navigationHistory.canGoForward(),
        contents: webContents,
        getURL: () => webContents.getURL(),
        getTitle: () => webContents.getTitle(),
        onPageMetadataChanged: (listener) => {
          webContents.on('page-title-updated', listener)
          webContents.on('did-navigate-in-page', (_event, _url, mainFrame) => {
            if (mainFrame) listener()
          })
        },
        onDidStartLoading: (listener) =>
          webContents.on('did-start-navigation', (event) => {
            if (event.isMainFrame && !event.isSameDocument) listener()
          }),
        onDidFinishLoad: (listener: () => void) => webContents.on('did-finish-load', listener),
        onDidFailLoad: (listener: (error?: string) => void) =>
          webContents.on(
            'did-fail-load',
            (_event, errorCode, errorDescription, _url, mainFrame) => {
              if (mainFrame && errorCode !== -3) listener(`${errorDescription} (${errorCode})`)
            }
          ),
        onFaviconUpdated: (listener: (faviconUrls: string[]) => void) =>
          webContents.on('page-favicon-updated', (_event, faviconUrls) => listener(faviconUrls))
      }
      nativeViews.set(adapter, nativeView)
      return adapter
    },
    attachView: (view: BrowserWorkspaceViewAdapter) => {
      if (view.detached) return
      const nativeView = nativeViews.get(view)
      if (!nativeView) throw new Error('Browser view is unavailable')
      window.contentView.addChildView(nativeView)
    },
    detachView: (view: BrowserWorkspaceViewAdapter) => {
      if (view.detached || window.isDestroyed()) return
      const nativeView = nativeViews.get(view)
      if (!nativeView) return
      window.contentView.removeChildView(nativeView)
    }
  }
}

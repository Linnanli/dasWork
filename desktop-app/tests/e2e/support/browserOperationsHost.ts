// Isolated Electron fixture. Exercise the real package with no model or app server.
import { app, BrowserWindow } from 'electron'
import {
  BrowserPageFeatures,
  browserPageFeatureAction
} from '../../../src/main/browserUse/BrowserPageFeatures'
import { BrowserTabEvents } from '../../../src/main/browserUse/BrowserTabEvents'
import { BrowserPage, browserOperation, browserDialogAction } from '../../../vendors/browser-use'

export type BrowserHost = {
  invoke(input: { operation: unknown; id: string }): Promise<string | { imageUrl: string }>
  invokePageFeature(input: unknown): Promise<string>
}

void app.whenReady().then(async () => {
  const view = new BrowserWindow({
    width: 900,
    height: 680,
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  const wc = view.webContents
  const features = new BrowserPageFeatures()
  view.on('closed', () => features.dispose())
  const writes = new Set<string>()
  const events = new BrowserTabEvents()
  view.on('closed', () => events.reset())
  const createPage = (): BrowserPage => new BrowserPage(() => wc, undefined, writes, events.dialogs)
  let page = createPage()
  wc.on('did-navigate', () => {
    events.reset()
    page = createPage()
  })
  const host: BrowserHost = {
    async invokePageFeature(operation) {
      return features.execute(
        browserPageFeatureAction.parse(operation),
        () => wc,
        new AbortController().signal
      )
    },
    async invoke({ operation, id }) {
      const dialog = browserDialogAction.safeParse(operation)
      if (dialog.success) return events.dialogs.execute(dialog.data, wc)
      const op = browserOperation.parse(operation)
      const signal = new AbortController().signal
      return op.action === 'click'
        ? events.click(wc, signal, (active) => page.execute(op, active, id))
        : page.execute(op, signal, id)
    }
  }
  Object.assign(globalThis, host)
  await wc.loadURL(process.env.DASWORK_LOCAL_OPERATIONS_URL!)
})

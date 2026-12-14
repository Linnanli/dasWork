// Isolated Electron fixture. Exercise the real package with no model or app server.
import { app, BrowserWindow } from 'electron'
import { browserFeaturePolicy } from '../../../src/main/browserUse/BrowserFeaturePolicy'
import {
  BrowserPageFeatures,
  browserPageFeatureAction
} from '../../../src/main/browserUse/BrowserPageFeatures'
import { BrowserTabEvents } from '../../../src/main/browserUse/BrowserTabEvents'
import {
  BrowserPage,
  browserOperation,
  browserDialogAction,
  isBrowserInput
} from '../../../vendors/browser-use'

export type BrowserHost = {
  invoke(input: {
    operation: unknown
    id: string
    stopOnMarker?: boolean
  }): Promise<string | { imageUrl: string }>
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
  const fixtureOrigin = new URL(process.env.DASWORK_LOCAL_OPERATIONS_URL!).origin
  const features = new BrowserPageFeatures(
    browserFeaturePolicy(process.env, process.versions.electron, async (request) => {
      if (request.origin !== fixtureOrigin || process.env.DASWORK_FIXTURE_DENY === request.action)
        return false
      if (request.action === 'pageAssets' && request.resourceOrigin)
        return (
          request.resourceOrigin === process.env.DASWORK_LOCAL_ASSET_ORIGIN &&
          process.env.DASWORK_FIXTURE_DENY !== 'resource'
        )
      return true
    }),
    (url) =>
      [
        fixtureOrigin,
        process.env.DASWORK_LOCAL_ASSET_ORIGIN,
        'https://docs.google.com',
        'https://www.youtube.com'
      ].includes(new URL(url).origin)
  )
  wc.on('did-navigate', () => features.resetDocument())
  view.on('closed', () => features.dispose())
  const writes = new Set<string>()
  const events = new BrowserTabEvents()
  view.on('closed', () => events.reset())
  const createPage = (): BrowserPage =>
    new BrowserPage(() => wc, undefined, writes, events.dialogs, {
      allowed: (url) =>
        [fixtureOrigin, process.env.DASWORK_TEST_FRAME_ORIGIN].includes(new URL(url).origin),
      async request() {
        /* No implicit approval for another origin. */
      }
    })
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
    async invoke({ operation, id, stopOnMarker }) {
      const dialog = browserDialogAction.safeParse(operation)
      if (dialog.success) return events.dialogs.execute(dialog.data, wc)
      const op = browserOperation.parse(operation)
      const stop = new AbortController()
      const onMarker = (
        event: Electron.Event<Electron.WebContentsConsoleMessageEventParams>
      ): void => {
        if (event.message === 'dw-input-stop') stop.abort()
      }
      if (stopOnMarker) wc.on('console-message', onMarker)
      try {
        if (!isBrowserInput(op.action)) return await page.execute(op, stop.signal, id)
        return await events.observe(wc, stop.signal, (active) => page.execute(op, active, id))
      } finally {
        if (stopOnMarker) wc.off('console-message', onMarker)
      }
    }
  }
  Object.assign(globalThis, host)
  await wc.loadURL(process.env.DASWORK_LOCAL_OPERATIONS_URL!)
})

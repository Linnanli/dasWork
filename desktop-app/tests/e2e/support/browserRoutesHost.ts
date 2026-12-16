// Exercise the production native view and turn owner without a renderer, chat or model.
import { randomUUID } from 'node:crypto'
import { app, BrowserWindow, session } from 'electron'
import { browserTool, withBrowserTurn } from '../../../src/main/browserUse/browserTool'
import { browserFeaturePolicy } from '../../../src/main/browserUse/BrowserFeaturePolicy'
import type { BrowserConversation } from '../../../src/main/rightWorkspace/BrowserConversation'
import { BrowserWorkspaceService } from '../../../src/main/rightWorkspace/BrowserWorkspaceService'
import { BrowserPermissionStore } from '../../../src/main/rightWorkspace/BrowserPermissionStore'
import { browserNativeViews } from '../../../src/main/rightWorkspace/browserNativeViews'

type Role = 'parent' | 'other'
export type DeniedFeature = 'webmcp' | 'cdp' | 'origin'
export type BrowserRoutes = {
  workspace: BrowserWorkspaceService
  run(input: { role: Role | 'policy'; op: object }): Promise<string>
  setFeaturePolicy(deny: DeniedFeature | null): void
  end(role: Role, interrupted?: boolean): void
  begin(role: Role): void
}

void app.whenReady().then(async () => {
  const window = new BrowserWindow({ width: 960, height: 720, show: false })
  const urls: string[] = JSON.parse(process.env.DASWORK_ROUTES_URLS!)
  const origins = new Set(urls.map((url) => new URL(url).origin))
  if (process.env.DASWORK_MEDIA_ORIGIN) origins.add(process.env.DASWORK_MEDIA_ORIGIN)
  const permissions = new BrowserPermissionStore(app.getPath('userData'))
  if (process.env.DASWORK_MEDIA_ORIGIN)
    await permissions.update({ action: 'preference', patch: { askLocation: true } })
  const workspace = new BrowserWorkspaceService({
    permissions: process.env.DASWORK_MEDIA_ORIGIN ? permissions : undefined,
    defaultDownloads: () => app.getPath('downloads'),
    host: {
      ...browserNativeViews(window, session.fromPartition('browser-routes')),
      features: browserFeaturePolicy(process.env, process.versions.electron, async (request) =>
        origins.has(request.origin)
      ),
      openExternal: () => {
        throw new Error('No external navigation')
      },
      confirmSite: async (origin) => origins.has(origin)
    }
  })
  let managed: BrowserWorkspaceService | undefined
  const turns = new Map<Role | 'policy', BrowserConversation>()
  const routes: BrowserRoutes = {
    workspace,
    // A dedicated policy reader and session for these probes only. Never
    // change the permissions, documents or turn of either existing route.
    setFeaturePolicy(deny) {
      turns.get('policy')?.stop.abort()
      turns.delete('policy')
      managed?.dispose()
      managed = undefined
      if (!deny) return
      const site = new URL(urls[0]).origin
      managed = new BrowserWorkspaceService({
        host: {
          ...browserNativeViews(window, session.fromPartition('managed-' + deny)),
          features: browserFeaturePolicy(
            process.env,
            process.versions.electron,
            async (request) => request.origin === site
          ),
          confirmSite: async (origin) => origin === site,
          openExternal: () => {
            throw new Error('No external navigation')
          }
        },
        readBrowserPolicy: async () => ({
          configured: null,
          managed: {
            allowBrowserAndComputerUse: true,
            network: null,
            featureRequirements: deny === 'cdp' ? { browser_use_full_cdp_access: false } : null,
            browserUse: {
              allowWebmcp: deny !== 'webmcp',
              allowHistoryAccess: null,
              allowGlobalPersistentApproval: null,
              disableAutoReview: null,
              defaultOriginPolicy: null,
              origins:
                deny === 'origin'
                  ? {
                      [site]: {
                        access: null,
                        downloads: null,
                        uploads: null,
                        fullCdpAccess: 'deny',
                        autoReview: null,
                        persistentApproval: null,
                        accessApprovalLifetime: null
                      }
                    }
                  : null
            }
          }
        })
      })
      turns.set('policy', managed.beginTurn('policy'))
    },
    begin(role) {
      turns.set(role, workspace.beginTurn(role))
    },
    end(role, interrupted) {
      turns.get(role)!.stop.abort(interrupted ? 'interrupted' : undefined)
    },
    async run({ role, op }) {
      const turn = turns.get(role)!
      const result = await withBrowserTurn(turn, () =>
        browserTool.execute(
          {
            hostId: 'local',
            threadId: role,
            callId: randomUUID(),
            signal: turn.stop.signal
          },
          op
        )
      )
      const first = result.contentItems[0]
      if (first?.type !== 'inputText') throw new Error('Expected browser text')
      if (!result.success) throw new Error(first.text)
      return first.text
    }
  }
  for (const [index, url] of urls.entries()) {
    workspace.create({
      version: 1,
      workspaceId: 'conversation:' + (index === 3 ? 'other' : 'parent'),
      tabId: 'browser:' + randomUUID(),
      url,
      bounds: { x: 0, y: 0, width: 840, height: 540 }
    })
  }
  routes.begin('parent')
  routes.begin('other')
  Object.assign(globalThis, { routes })
  window.on('close', () => workspace.dispose())
  await window.loadURL('about:blank')
})

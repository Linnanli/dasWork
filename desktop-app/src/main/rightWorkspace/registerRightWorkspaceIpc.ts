import {
  BrowserWindow,
  dialog,
  WebContentsView,
  session,
  type Session,
  type IpcMain,
  type IpcMainInvokeEvent,
  shell
} from 'electron'
import { watch, type FSWatcher } from 'node:fs'
import { basename, sep, join } from 'node:path'

import {
  artifactPreviewRegisterAuthorizedLocalSourceRequestSchema,
  artifactPreviewRegisterWorkspaceSourceRequestSchema,
  artifactPreviewSourceRequestSchema
} from '../../shared/artifactPreviewApi'

import {
  browserWorkspaceIpcChannels,
  browserControlSchema,
  browserManageSchema,
  isBrowserWorkspaceUrl
} from '../../shared/browserWorkspaceApi'
import {
  fileWorkspaceListDirectoryRequestSchema,
  fileWorkspaceEventSchema,
  fileWorkspaceRelativePathSchema,
  fileWorkspaceMetadataRequestSchema,
  fileWorkspaceReadFileRequestSchema,
  fileWorkspaceSearchRequestSchema,
  fileWorkspaceSearchSessionStartRequestSchema,
  fileWorkspaceSearchSessionStopRequestSchema,
  fileWorkspaceSearchSessionUpdateRequestSchema
} from '../../shared/fileWorkspaceApi'
import {
  rightWorkspaceIpcChannels,
  rightWorkspaceDisposeRequestSchema,
  rightWorkspacePrepareFileRootRequestSchema
} from '../../shared/rightWorkspaceApi'
import {
  terminalWorkspaceIpcChannels,
  terminalWorkspaceAttachRequestSchema,
  terminalWorkspaceCreateRequestSchema,
  terminalWorkspaceCloseRequestSchema,
  terminalWorkspaceDetachRequestSchema,
  terminalWorkspaceListRequestSchema,
  terminalWorkspaceResizeRequestSchema,
  terminalWorkspaceRestartRequestSchema,
  terminalWorkspaceRunActionRequestSchema,
  terminalWorkspaceSetTitleRequestSchema,
  terminalWorkspaceSnapshotRequestSchema,
  terminalWorkspaceWriteRequestSchema
} from '../../shared/terminalWorkspaceApi'
import type { ProjectService } from '../projects/ProjectService'
import { sendToActiveRenderer } from '../rendererIpc'
import { LocalPtyTerminalBackend } from '../terminal/LocalPtyTerminalBackend'
import { TerminalBackendFactory } from '../terminal/TerminalBackendFactory'
import { TerminalSessionManager } from '../terminal/TerminalSessionManager'
import { commandForTerminalAction } from '../terminal/terminalCommand'
import { terminalEnvironment } from '../terminal/terminalEnvironment'
import {
  BrowserWorkspaceService,
  type BrowserWorkspaceHostAdapter,
  type BrowserWorkspaceViewAdapter
} from './BrowserWorkspaceService'
import {
  FileWorkspaceService,
  type FileWorkspacePathSearchProviderLike
} from './FileWorkspaceService'
import {
  ArtifactPreviewSourceService,
  WorkspaceUnavailableError,
  type ArtifactPreviewAuthorizedLocalFile
} from '../artifacts/ArtifactPreviewSourceService'
import { ArtifactPreviewSourceManifest } from '../artifacts/ArtifactPreviewSourceManifest'
import { OfficeArtifactPreviewService } from '../artifacts/OfficeArtifactPreviewService'
import type { WorkspaceDependencyLoadResult } from '../primaryRuntime'

type WorkspaceRoot = { path: string; label: string }

type WindowWorkspaceServices = {
  window: BrowserWindow
  roots: Map<string, WorkspaceRoot>
  rootWatchers: Map<string, FSWatcher>
  files: FileWorkspaceService
  artifacts: ArtifactPreviewSourceService
  officePreviews: OfficeArtifactPreviewService
  browser: BrowserWorkspaceService
  dispose(): void
}

export type RightWorkspaceIpcRegistration = {
  archiveConversation(conversationId: string): void
  browserForOwner(webContentsId: number): BrowserWorkspaceService | undefined
  attachWindow(window: BrowserWindow): void
  detachWindow(webContentsId: number): void
  disposeWindow(webContentsId: number): void
  dispose(): void
  terminalManager: TerminalSessionManager
}

export function registerRightWorkspaceIpc({
  accountRoot,
  ipcMain,
  projectService,
  redeemAuthorizedLocalPreview,
  issueArtifactComposerAttachment,
  artifactPreviewManifest,
  loadPrimaryRuntimeDependencies,
  fileSearchProvider,
  terminalBackendFactory,
  terminalCommand,
  terminalManager = createTerminalSessionManager(
    projectService,
    terminalBackendFactory,
    terminalCommand
  )
}: {
  accountRoot: string
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>
  projectService: ProjectService
  redeemAuthorizedLocalPreview(
    token: string
  ): Promise<ArtifactPreviewAuthorizedLocalFile> | ArtifactPreviewAuthorizedLocalFile
  issueArtifactComposerAttachment(input: {
    sourceId: string
    absolutePath: string
    identity: import('../../shared/artifactPreviewApi').ArtifactPreviewFileIdentity
    label: string
  }): import('../../shared/artifactPreviewApi').ArtifactPreviewComposerAttachment
  artifactPreviewManifest?: ArtifactPreviewSourceManifest
  loadPrimaryRuntimeDependencies(): Promise<WorkspaceDependencyLoadResult>
  fileSearchProvider: FileWorkspacePathSearchProviderLike
  terminalBackendFactory?: Pick<TerminalBackendFactory, 'create'>
  terminalCommand?: string
  terminalManager?: TerminalSessionManager
}): RightWorkspaceIpcRegistration {
  const servicesByOwner = new Map<number, WindowWorkspaceServices>()
  // A single persistent Chromium partition per workbench account. Register
  // session hooks once, not once per view. Non-workspace contents fail closed.
  const browserSession = session.fromPath(join(accountRoot, 'browser'))
  const visibleOwners = (): WindowWorkspaceServices[] =>
    [...servicesByOwner.values()].filter(
      ({ window }) => !window.isDestroyed() && window.isVisible() && !window.isMinimized()
    )
  browserSession.setPermissionCheckHandler(
    (contents, permission, origin, details) =>
      !!contents &&
      details.isMainFrame &&
      (permission === 'notifications' || permission === 'geolocation') &&
      visibleOwners().some(({ browser }) => browser.checkPermission(contents, origin, permission))
  )
  browserSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    const origin = URL.parse(details.requestingUrl)?.origin
    if (
      details.isMainFrame &&
      origin &&
      origin !== 'null' &&
      (permission === 'notifications' || permission === 'geolocation') &&
      visibleOwners().some(({ browser }) =>
        browser.requestPermission(contents, origin, permission, callback)
      )
    )
      return
    callback(false)
  })
  const download = (
    event: Electron.Event,
    item: Electron.DownloadItem,
    contents: Electron.WebContents
  ): void => {
    if (!visibleOwners().some(({ browser }) => browser.download(contents, item)))
      event.preventDefault()
  }
  browserSession.on('will-download', download)
  const removeTerminalListener = terminalManager.onEvent((event) => {
    const sessionId = event.type === 'data' ? event.sessionId : event.session.sessionId
    const services = servicesByOwner.get(terminalManager.ownerForSession(sessionId) ?? -1)
    if (services && !services.window.isDestroyed()) {
      sendToActiveRenderer(services.window.webContents, terminalWorkspaceIpcChannels.event, event)
    }
  })

  const requireServices = (event: IpcMainInvokeEvent): WindowWorkspaceServices => {
    const services = servicesByOwner.get(event.sender.id)
    if (!services || services.window.isDestroyed())
      throw new Error('Right workspace is unavailable')
    return services
  }
  const requireOwnedRoot = (event: IpcMainInvokeEvent, rootId: string): WindowWorkspaceServices => {
    const services = requireServices(event)
    if (!services.roots.has(rootId)) throw new Error('Workspace root is unavailable')
    return services
  }

  ipcMain.handle(rightWorkspaceIpcChannels.prepareFileRoot, async (event, payload: unknown) => {
    const request = rightWorkspacePrepareFileRootRequestSchema.parse(payload)
    const services = requireServices(event)
    const resolved = await projectService.resolveExistingThreadTarget({
      conversationId: request.target.conversationId,
      threadId: request.target.threadId,
      allowActiveProjectFallback: true,
      allowActiveProjectFallbackForUnboundThread: true
    })
    if (!resolved?.cwd || resolved.hostId !== 'local') {
      throw new Error('This task does not have a local workspace available.')
    }
    const root = { path: resolved.cwd, label: basename(resolved.cwd) || resolved.cwd }
    await services.files.stopSearchSessionsForRoot(request.workspaceId)
    services.roots.set(request.workspaceId, root)
    watchWorkspaceRoot(services, request.workspaceId, root.path)
    return { rootId: request.workspaceId, label: root.label }
  })
  ipcMain.handle(rightWorkspaceIpcChannels.disposeWorkspace, async (event, payload: unknown) => {
    const request = rightWorkspaceDisposeRequestSchema.parse(payload)
    const services = requireServices(event)
    services.browser.disposeWorkspace(request.workspaceId)
    await services.files.stopSearchSessionsForRoot(request.workspaceId)
    services.roots.delete(request.workspaceId)
    closeRootWatcher(services, request.workspaceId)
  })
  ipcMain.handle(rightWorkspaceIpcChannels.listDirectory, (event, payload: unknown) => {
    const request = fileWorkspaceListDirectoryRequestSchema.parse(payload)
    return requireServices(event).files.listDirectory(request)
  })
  ipcMain.handle(rightWorkspaceIpcChannels.metadata, (event, payload: unknown) => {
    const request = fileWorkspaceMetadataRequestSchema.parse(payload)
    return requireServices(event).files.metadata(request)
  })
  ipcMain.handle(rightWorkspaceIpcChannels.readFile, (event, payload: unknown) => {
    const request = fileWorkspaceReadFileRequestSchema.parse(payload)
    return requireServices(event).files.readFile(request)
  })
  ipcMain.handle(rightWorkspaceIpcChannels.searchFiles, (event, payload: unknown) => {
    const request = fileWorkspaceSearchRequestSchema.parse(payload)
    return requireOwnedRoot(event, request.rootId).files.search(request)
  })
  ipcMain.handle(rightWorkspaceIpcChannels.startFileSearch, (event, payload: unknown) => {
    const request = fileWorkspaceSearchSessionStartRequestSchema.parse(payload)
    const services = requireOwnedRoot(event, request.rootId)
    return services.files.startSearchSession(request, (searchEvent) => {
      if (!services.window.isDestroyed()) {
        sendToActiveRenderer(
          services.window.webContents,
          rightWorkspaceIpcChannels.fileSearchEvent,
          searchEvent
        )
      }
    })
  })
  ipcMain.handle(rightWorkspaceIpcChannels.updateFileSearch, (event, payload: unknown) => {
    const request = fileWorkspaceSearchSessionUpdateRequestSchema.parse(payload)
    return requireServices(event).files.updateSearchSession(request)
  })
  ipcMain.handle(rightWorkspaceIpcChannels.stopFileSearch, (event, payload: unknown) => {
    const request = fileWorkspaceSearchSessionStopRequestSchema.parse(payload)
    return requireServices(event).files.stopSearchSession(request)
  })
  ipcMain.handle(rightWorkspaceIpcChannels.openWithSystem, async (event, payload: unknown) => {
    const request = fileWorkspaceMetadataRequestSchema.parse(payload)
    const path = await requireOwnedRoot(event, request.rootId).files.resolveFileForSystemOpen(
      request
    )
    const error = await shell.openPath(path)
    if (error) throw new Error(`Unable to open workspace file: ${error}`)
  })
  ipcMain.handle(
    rightWorkspaceIpcChannels.registerArtifactWorkspaceSource,
    (event, payload: unknown) => {
      const request = artifactPreviewRegisterWorkspaceSourceRequestSchema.parse(payload)
      const services = requireOwnedRoot(event, request.rootId)
      return services.artifacts.registerWorkspaceSource(request)
    }
  )
  ipcMain.handle(
    rightWorkspaceIpcChannels.createArtifactComposerAttachment,
    async (event, payload: unknown) => {
      const request = artifactPreviewSourceRequestSchema.parse(payload)
      return requireServices(event).artifacts.createComposerAttachment(request.sourceId)
    }
  )
  ipcMain.handle(
    rightWorkspaceIpcChannels.registerArtifactLocalSource,
    (event, payload: unknown) => {
      const request = artifactPreviewRegisterAuthorizedLocalSourceRequestSchema.parse(payload)
      return requireServices(event).artifacts.registerAuthorizedLocalSource(request)
    }
  )
  ipcMain.handle(rightWorkspaceIpcChannels.artifactMetadata, (event, payload: unknown) => {
    const request = artifactPreviewSourceRequestSchema.parse(payload)
    return requireServices(event).artifacts.metadata(request.sourceId)
  })
  ipcMain.handle(rightWorkspaceIpcChannels.readArtifactBinary, (event, payload: unknown) => {
    const request = artifactPreviewSourceRequestSchema.parse(payload)
    return requireServices(event).artifacts.readBinary(request.sourceId)
  })
  ipcMain.handle(
    rightWorkspaceIpcChannels.renderArtifactOfficePdf,
    async (event, payload: unknown) => {
      const request = artifactPreviewSourceRequestSchema.parse(payload)
      return requireServices(event).officePreviews.render(request.sourceId)
    }
  )
  ipcMain.handle(rightWorkspaceIpcChannels.releaseArtifactSource, (event, payload: unknown) => {
    const request = artifactPreviewSourceRequestSchema.parse(payload)
    requireServices(event).artifacts.release(request.sourceId)
  })
  ipcMain.handle(
    rightWorkspaceIpcChannels.openArtifactWithSystem,
    async (event, payload: unknown) => {
      const request = artifactPreviewSourceRequestSchema.parse(payload)
      const path = await requireServices(event).artifacts.resolveFileForSystemOpen(request.sourceId)
      const error = await shell.openPath(path)
      if (error) throw new Error(`Unable to open artifact source: ${error}`)
    }
  )

  ipcMain.handle(terminalWorkspaceIpcChannels.create, (event, payload: unknown) => {
    const request = terminalWorkspaceCreateRequestSchema.parse(payload)
    requireServices(event)
    return terminalManager.create(request, event.sender.id)
  })
  ipcMain.handle(terminalWorkspaceIpcChannels.attach, (event, payload: unknown) => {
    const request = terminalWorkspaceAttachRequestSchema.parse(payload)
    requireServices(event)
    return terminalManager.attach(request, event.sender.id)
  })
  ipcMain.handle(terminalWorkspaceIpcChannels.detach, (event, payload: unknown) => {
    const request = terminalWorkspaceDetachRequestSchema.parse(payload)
    requireServices(event)
    return terminalManager.detach(request, event.sender.id)
  })
  ipcMain.handle(terminalWorkspaceIpcChannels.write, (event, payload: unknown) => {
    const request = terminalWorkspaceWriteRequestSchema.parse(payload)
    requireServices(event)
    return terminalManager.write(request, event.sender.id)
  })
  ipcMain.handle(terminalWorkspaceIpcChannels.resize, (event, payload: unknown) => {
    const request = terminalWorkspaceResizeRequestSchema.parse(payload)
    requireServices(event)
    return terminalManager.resize(request, event.sender.id)
  })
  ipcMain.handle(terminalWorkspaceIpcChannels.setTitle, (event, payload: unknown) => {
    const request = terminalWorkspaceSetTitleRequestSchema.parse(payload)
    requireServices(event)
    return terminalManager.setTitle(request, event.sender.id)
  })
  ipcMain.handle(terminalWorkspaceIpcChannels.runAction, (event, payload: unknown) => {
    const request = terminalWorkspaceRunActionRequestSchema.parse(payload)
    requireServices(event)
    return terminalManager.runAction(request, event.sender.id)
  })
  ipcMain.handle(terminalWorkspaceIpcChannels.restart, (event, payload: unknown) => {
    const request = terminalWorkspaceRestartRequestSchema.parse(payload)
    requireServices(event)
    return terminalManager.restart(request, event.sender.id)
  })
  ipcMain.handle(terminalWorkspaceIpcChannels.close, (event, payload: unknown) => {
    const request = terminalWorkspaceCloseRequestSchema.parse(payload)
    requireServices(event)
    return terminalManager.close(request, event.sender.id)
  })
  ipcMain.handle(terminalWorkspaceIpcChannels.list, (event, payload: unknown) => {
    const request = terminalWorkspaceListRequestSchema.parse(payload)
    requireServices(event)
    return terminalManager.list(request, event.sender.id)
  })
  ipcMain.handle(terminalWorkspaceIpcChannels.snapshot, (event, payload: unknown) => {
    const request = terminalWorkspaceSnapshotRequestSchema.parse(payload)
    requireServices(event)
    return terminalManager.getSnapshot(request, event.sender.id)
  })
  ipcMain.handle(terminalWorkspaceIpcChannels.listShells, (event) => {
    requireServices(event)
    return terminalManager.listShells()
  })

  // The service validates each external request. No second parse in IPC.
  for (const action of [
    'create',
    'navigate',
    'setBounds',
    'goBack',
    'goForward',
    'reload',
    'stop',
    'show',
    'hide',
    'destroy',
    'list'
  ] as const) {
    ipcMain.handle(browserWorkspaceIpcChannels[action], (event, payload) =>
      requireServices(event).browser[action](payload)
    )
  }
  ipcMain.handle(browserWorkspaceIpcChannels.control, (event, payload: unknown) =>
    requireServices(event).browser.control(browserControlSchema.parse(payload))
  )
  ipcMain.handle(browserWorkspaceIpcChannels.manage, (event, payload: unknown) =>
    requireServices(event).browser.activity.manage(browserManageSchema.parse(payload))
  )

  return {
    archiveConversation(conversationId) {
      for (const { browser } of servicesByOwner.values())
        browser.disposeWorkspace('conversation:' + conversationId)
    },
    attachWindow(window) {
      const ownerId = window.webContents.id
      const existing = servicesByOwner.get(ownerId)
      existing?.dispose()
      servicesByOwner.set(
        ownerId,
        createWindowServices(
          window,
          browserSession,
          fileSearchProvider,
          redeemAuthorizedLocalPreview,
          issueArtifactComposerAttachment,
          artifactPreviewManifest,
          loadPrimaryRuntimeDependencies
        )
      )
    },
    detachWindow(webContentsId) {
      const services = servicesByOwner.get(webContentsId)
      if (services) {
        services.dispose()
        servicesByOwner.delete(webContentsId)
      }
      terminalManager.detachOwner(webContentsId)
    },
    disposeWindow(webContentsId) {
      const services = servicesByOwner.get(webContentsId)
      services?.dispose()
      servicesByOwner.delete(webContentsId)
      terminalManager.detachOwner(webContentsId)
      void terminalManager.closeOwner(webContentsId)
    },
    dispose() {
      browserSession.off('will-download', download)
      browserSession.setPermissionCheckHandler(() => false)
      browserSession.setPermissionRequestHandler((_contents, _permission, callback) =>
        callback(false)
      )
      removeTerminalListener()
      for (const [ownerId, services] of servicesByOwner) {
        services.dispose()
        servicesByOwner.delete(ownerId)
      }
      void terminalManager.dispose()
      for (const channel of [
        ...Object.values(rightWorkspaceIpcChannels),
        ...Object.values(terminalWorkspaceIpcChannels),
        ...Object.values(browserWorkspaceIpcChannels)
      ]) {
        ipcMain.removeHandler(channel)
      }
    },
    browserForOwner: (webContentsId) => servicesByOwner.get(webContentsId)?.browser,
    terminalManager
  }
}

function createTerminalSessionManager(
  projectService: ProjectService,
  terminalBackendFactory?: Pick<TerminalBackendFactory, 'create'>,
  appTerminalCommand?: string
): TerminalSessionManager {
  return new TerminalSessionManager({
    resolveExecutionTarget: async (target) => {
      const resolved = await projectService.resolveExistingThreadTarget({
        conversationId: target.conversationId,
        threadId: target.threadId,
        allowActiveProjectFallback: true,
        allowActiveProjectFallbackForUnboundThread: true
      })
      if (!resolved?.cwd || !resolved.hostId)
        throw new Error('This task does not have a workspace available.')
      return {
        hostId: resolved.hostId,
        cwd: resolved.cwd,
        ...(resolved.terminalCommand ? { terminalCommand: resolved.terminalCommand } : {})
      }
    },
    ...(appTerminalCommand ? { appTerminalCommand } : {}),
    createBackend: (input) => {
      if (terminalBackendFactory) return terminalBackendFactory.create(input)
      if (input.target.hostId !== 'local')
        throw new Error('Remote terminal support is not configured for this host.')
      const command = input.actionCommand
        ? commandForTerminalAction(input.shell, input.actionCommand)
        : input.shell
      return new LocalPtyTerminalBackend({
        shell: command.shell,
        args: command.args,
        cwd: input.target.cwd,
        env: terminalEnvironment(),
        cols: input.cols,
        rows: input.rows
      })
    }
  })
}

function createWindowServices(
  window: BrowserWindow,
  browserSession: Session,
  fileSearchProvider: FileWorkspacePathSearchProviderLike,
  redeemAuthorizedLocalPreview: (
    token: string
  ) => Promise<ArtifactPreviewAuthorizedLocalFile> | ArtifactPreviewAuthorizedLocalFile,
  issueArtifactComposerAttachment: (input: {
    sourceId: string
    absolutePath: string
    identity: import('../../shared/artifactPreviewApi').ArtifactPreviewFileIdentity
    label: string
  }) => import('../../shared/artifactPreviewApi').ArtifactPreviewComposerAttachment,
  artifactPreviewManifest: ArtifactPreviewSourceManifest | undefined,
  loadPrimaryRuntimeDependencies: () => Promise<WorkspaceDependencyLoadResult>
): WindowWorkspaceServices {
  const roots = new Map<string, WorkspaceRoot>()
  const rootWatchers = new Map<string, FSWatcher>()
  const files = new FileWorkspaceService({
    resolveRoot: async (rootId) => roots.get(rootId)?.path ?? null,
    pathSearch: fileSearchProvider
  })
  const artifacts = new ArtifactPreviewSourceService({
    resolveWorkspaceFile: async ({ rootId, path }) => {
      try {
        return await files.resolveFileForArtifact({ version: 1, rootId, path })
      } catch (error) {
        if (error instanceof Error && /root is not available/u.test(error.message)) {
          throw new WorkspaceUnavailableError()
        }
        throw error
      }
    },
    redeemAuthorizedLocalPreview,
    issueComposerAttachment: issueArtifactComposerAttachment,
    ...(artifactPreviewManifest
      ? {
          loadAuthorizedLocalSources: () => artifactPreviewManifest.load(),
          persistAuthorizedLocalSource: (source) => artifactPreviewManifest.upsert(source),
          removeAuthorizedLocalSource: (sourceId) => artifactPreviewManifest.remove(sourceId)
        }
      : {})
  })
  const removeArtifactListener = artifacts.onChange((sourceId) => {
    if (!window.isDestroyed()) {
      sendToActiveRenderer(window.webContents, rightWorkspaceIpcChannels.artifactEvent, {
        version: 1,
        sourceId
      })
    }
  })
  const officePreviews = new OfficeArtifactPreviewService({
    artifacts,
    loadDependencies: loadPrimaryRuntimeDependencies
  })
  const browser = new BrowserWorkspaceService({ host: createBrowserHost(window, browserSession) })
  const dismissPrompts = (): void => browser.dismissPrompts()
  window.on('hide', dismissPrompts)
  window.on('minimize', dismissPrompts)
  const removeBrowserListener = browser.onEvent((event) => {
    if (!window.isDestroyed()) {
      sendToActiveRenderer(window.webContents, browserWorkspaceIpcChannels.event, event)
    }
  })

  return {
    window,
    roots,
    rootWatchers,
    files,
    artifacts,
    officePreviews,
    browser,
    dispose() {
      window.off('hide', dismissPrompts)
      window.off('minimize', dismissPrompts)
      removeBrowserListener()
      removeArtifactListener()
      artifacts.dispose()
      browser.dispose()
      void files.dispose()
      for (const watcher of rootWatchers.values()) watcher.close()
      rootWatchers.clear()
      roots.clear()
    }
  }
}

function watchWorkspaceRoot(
  services: WindowWorkspaceServices,
  rootId: string,
  rootPath: string
): void {
  closeRootWatcher(services, rootId)
  let pendingPaths = new Set<string | undefined>()
  let debounceTimer: NodeJS.Timeout | undefined
  const flush = (): void => {
    debounceTimer = undefined
    const paths = pendingPaths
    pendingPaths = new Set()
    for (const path of paths) {
      const event = fileWorkspaceEventSchema.parse({
        version: 1,
        type: 'changed',
        rootId,
        ...(path ? { path } : {})
      })
      if (!services.window.isDestroyed()) {
        sendToActiveRenderer(
          services.window.webContents,
          rightWorkspaceIpcChannels.fileEvent,
          event
        )
      }
    }
  }
  const schedule = (filename: string | Buffer | null): void => {
    pendingPaths.add(toWorkspaceRelativePath(filename))
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(flush, 120)
  }
  try {
    const watcher = watch(rootPath, { recursive: true }, (_event, filename) => schedule(filename))
    watcher.on('error', () => schedule(null))
    services.rootWatchers.set(rootId, watcher)
  } catch {
    const watcher = watch(rootPath, (_event, filename) => schedule(filename))
    watcher.on('error', () => schedule(null))
    services.rootWatchers.set(rootId, watcher)
  }
}

function closeRootWatcher(services: WindowWorkspaceServices, rootId: string): void {
  services.rootWatchers.get(rootId)?.close()
  services.rootWatchers.delete(rootId)
}

function toWorkspaceRelativePath(filename: string | Buffer | null): string | undefined {
  if (!filename) return undefined
  const value = filename.toString().split(sep).join('/')
  return fileWorkspaceRelativePathSchema.safeParse(value).success ? value : undefined
}

function createBrowserHost(
  window: BrowserWindow,
  browserSession: Session
): BrowserWorkspaceHostAdapter {
  const nativeViews = new WeakMap<BrowserWorkspaceViewAdapter, WebContentsView>()
  return {
    async confirmHistory(query, signal) {
      const answer = await dialog.showMessageBox(window, {
        type: 'question',
        title: '浏览历史授权',
        message: '允许 AI 本次查询当前窗口的浏览历史？',
        detail:
          '结果可能包含其他对话访问过的网页标题、网址和时间，最多 ' +
          (query.limit ?? 100) +
          ' 条。' +
          (query.queries?.length ? '\n搜索词：' + JSON.stringify(query.queries) : ''),
        buttons: ['仅允许这次', '拒绝'],
        cancelId: 1,
        defaultId: 1,
        signal
      })
      return answer.response === 0
    },
    async confirmSite(origin, signal) {
      signal.throwIfAborted()
      const answer = await dialog.showMessageBox(window, {
        type: 'question',
        title: '浏览器站点授权',
        message: '允许 AI 在当前对话中访问此站点？',
        detail: origin,
        buttons: ['允许此对话', '拒绝'],
        cancelId: 1,
        defaultId: 1,
        signal
      })
      return answer.response === 0
    },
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
        loadURL: (url: string) => webContents.loadURL(url),
        mountForCapture: () => {
          // Windows and Linux won't paint a detached view. Mount after navigation so a
          // first background capture doesn't take focus from the current tab.
          if (process.platform === 'darwin' || window.contentView.children.includes(nativeView))
            return
          nativeView.setVisible(false)
          window.contentView.addChildView(nativeView)
          return () => {
            if (!window.isDestroyed() && !webContents.isDestroyed() && !nativeView.getVisible())
              window.contentView.removeChildView(nativeView)
          }
        },
        setBounds: (nextBounds) => {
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
      const nativeView = nativeViews.get(view)
      if (!nativeView) throw new Error('Browser view is unavailable')
      window.contentView.addChildView(nativeView)
    },
    detachView: (view: BrowserWorkspaceViewAdapter) => {
      const nativeView = nativeViews.get(view)
      if (!nativeView) return
      window.contentView.removeChildView(nativeView)
    },
    openExternal: (url: string) => shell.openExternal(url)
  }
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  FILE_WORKSPACE_API_VERSION,
  isFileWorkspacePathUnavailableResult,
  type FileWorkspaceDirectoryListing,
  type FileWorkspacePathUnavailableReason,
  type FileWorkspaceSearchMatch
} from '../../../../../shared/fileWorkspaceApi'
import type { GitConversationTarget } from '../../../../../shared/localGitApi'
import type { RightWorkspacePrepareFileRootResult } from '../../../../../shared/rightWorkspaceApi'
import {
  buildWorkspaceFileTreeModel,
  normalizeWorkspaceDirectoryPath,
  normalizeWorkspacePath
} from './workspaceFileTreeModel'

type DirectoryCache = Record<string, FileWorkspaceDirectoryListing | undefined>
const emptyDirectories: DirectoryCache = {}

type UseWorkspaceFileTreeOptions = {
  initialExpandedPaths: readonly string[]
  selectedPath: string
  selectedPathIsDirectory?: boolean
  target?: GitConversationTarget
  workspaceId: string
  onExpandedPathsChange?(paths: readonly string[]): void
}

type LoadDirectoryOptions = {
  force?: boolean
  generation?: number
  rootId?: string
}

type RevealPathOptions = {
  directory?: boolean
}

export type WorkspaceFileTreeController = {
  contentRefreshKey: number
  directories: DirectoryCache
  ensureDirectory(path: string): Promise<void>
  error?: string
  expandedPaths: ReadonlySet<string>
  loading: boolean
  loadingPaths: ReadonlySet<string>
  refresh(): Promise<void>
  retry(): void
  revealPath(path: string, options?: RevealPathOptions): Promise<boolean>
  rootId?: string
  rootLabel: string
  search: string
  searchResult?: { matches: FileWorkspaceSearchMatch[]; query: string }
  searching: boolean
  setSearch(search: string): void
  syncExpandedPaths(paths: readonly string[]): void
  treeModel: ReturnType<typeof buildWorkspaceFileTreeModel>
}

export function useWorkspaceFileTree({
  initialExpandedPaths,
  selectedPath,
  selectedPathIsDirectory = false,
  target,
  workspaceId,
  onExpandedPathsChange
}: UseWorkspaceFileTreeOptions): WorkspaceFileTreeController {
  const [root, setRoot] = useState<RightWorkspacePrepareFileRootResult>()
  const [rootError, setRootError] = useState<string>()
  const [preparingRoot, setPreparingRoot] = useState(false)
  const rootId = root?.rootId
  const [directories, setDirectories] = useState<DirectoryCache>({})
  const [expandedPaths, setExpandedPathsState] = useState<Set<string>>(
    () => new Set(normalizeExpandedPaths(initialExpandedPaths))
  )
  const [search, setSearch] = useState('')
  const [searchResult, setSearchResult] = useState<{
    matches: FileWorkspaceSearchMatch[]
    query: string
  }>()
  const [searching, setSearching] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string>()
  const [contentRefreshKey, setContentRefreshKey] = useState(0)
  const [rootRetryVersion, setRootRetryVersion] = useState(0)

  const generationRef = useRef(0)
  const rootIdRef = useRef<string | undefined>(undefined)
  const directoriesRef = useRef<DirectoryCache>({})
  const inFlightRef = useRef(new Map<string, Promise<FileWorkspaceDirectoryListing>>())
  const selectedPathRef = useRef(selectedPath)
  const fileEventTimerRef = useRef<number | undefined>(undefined)
  const queuedDirectoryRefreshesRef = useRef(new Set<string>())
  const searchRequestRef = useRef(0)
  const searchRef = useRef('')
  const searchSessionRef = useRef<{ rootId: string; sessionId: string } | undefined>(undefined)
  const initialExpandedPathsRef = useRef(initialExpandedPaths)
  const targetConversationId = target?.conversationId
  const targetThreadId = target?.threadId
  const draftProject = target?.draftProject
  const stableTarget = useMemo(
    () =>
      targetConversationId
        ? {
            conversationId: targetConversationId,
            ...(draftProject && { draftProject }),
            ...(targetThreadId ? { threadId: targetThreadId } : {})
          }
        : undefined,
    [targetConversationId, targetThreadId, draftProject]
  )

  useEffect(() => {
    selectedPathRef.current = selectedPath
  }, [selectedPath])

  useEffect(() => {
    searchRef.current = search
  }, [search])

  useEffect(() => {
    initialExpandedPathsRef.current = initialExpandedPaths
  }, [initialExpandedPaths])

  const isCurrentRequest = useCallback((generation: number, requestRootId: string): boolean => {
    return generationRef.current === generation && rootIdRef.current === requestRootId
  }, [])

  const loadDirectory = useCallback(
    async (
      path: string,
      options: LoadDirectoryOptions = {}
    ): Promise<FileWorkspaceDirectoryListing> => {
      const normalizedPath = normalizeWorkspaceDirectoryPath(path)
      const requestRootId = options.rootId ?? rootIdRef.current
      const generation = options.generation ?? generationRef.current
      if (!requestRootId || normalizedPath === undefined) {
        throw new Error('无法读取无效的工作区目录。')
      }
      const requestKey = `${generation}\0${requestRootId}\0${normalizedPath}`
      const cached = directoriesRef.current[normalizedPath]
      if (!options.force && cached) return cached
      const inFlight = inFlightRef.current.get(requestKey)
      if (inFlight) return inFlight

      setLoadingPaths((current) => new Set(current).add(normalizedPath))
      const request = window.desktopApp.workspace.files
        .listDirectory({
          version: FILE_WORKSPACE_API_VERSION,
          rootId: requestRootId,
          path: normalizedPath
        })
        .then((result) => {
          if (isFileWorkspacePathUnavailableResult(result)) {
            if (isCurrentRequest(generation, requestRootId)) {
              directoriesRef.current = withoutDirectoryBranch(
                directoriesRef.current,
                normalizedPath
              )
              setDirectories(directoriesRef.current)
            }
            throw new Error(directoryUnavailableMessage(result.unavailable, normalizedPath))
          }
          if (isCurrentRequest(generation, requestRootId)) {
            directoriesRef.current = { ...directoriesRef.current, [normalizedPath]: result }
            setDirectories(directoriesRef.current)
          }
          return result
        })
        .finally(() => {
          inFlightRef.current.delete(requestKey)
          if (isCurrentRequest(generation, requestRootId)) {
            setLoadingPaths((current) => {
              if (!current.has(normalizedPath)) return current
              const next = new Set(current)
              next.delete(normalizedPath)
              return next
            })
          }
        })
      inFlightRef.current.set(requestKey, request)
      return request
    },
    [isCurrentRequest]
  )

  const revealPath = useCallback(
    async (path: string, options: RevealPathOptions = {}): Promise<boolean> => {
      const normalizedPath = options.directory
        ? normalizeWorkspaceDirectoryPath(path)
        : normalizeWorkspacePath(path)
      const requestRootId = rootIdRef.current
      const generation = generationRef.current
      if (!normalizedPath || !requestRootId) return false

      const directoryPaths = options.directory
        ? workspaceDirectoryAncestors(normalizedPath)
        : workspacePathAncestors(normalizedPath)
      try {
        for (const directoryPath of directoryPaths) {
          await loadDirectory(directoryPath, { generation, rootId: requestRootId })
        }
      } catch (cause) {
        if (options.directory && isCurrentRequest(generation, requestRootId)) {
          setError(cause instanceof Error ? cause.message : '无法读取目录。')
        }
        return false
      }
      if (!isCurrentRequest(generation, requestRootId)) return false
      if (options.directory) setError(undefined)
      setExpandedPathsState((current) => new Set([...current, ...directoryPaths.filter(Boolean)]))
      return true
    },
    [isCurrentRequest, loadDirectory]
  )

  const ensureDirectory = useCallback(
    async (path: string): Promise<void> => {
      const normalizedPath = normalizeWorkspaceDirectoryPath(path)
      const requestRootId = rootIdRef.current
      const generation = generationRef.current
      if (!normalizedPath || !requestRootId) return
      setError(undefined)
      try {
        await loadDirectory(normalizedPath, { generation, rootId: requestRootId })
      } catch (cause) {
        if (isCurrentRequest(generation, requestRootId)) {
          setError(cause instanceof Error ? cause.message : '无法读取目录。')
        }
        throw cause
      }
    },
    [isCurrentRequest, loadDirectory]
  )

  const refresh = useCallback(async (): Promise<void> => {
    const requestRootId = rootIdRef.current
    const generation = generationRef.current
    if (!requestRootId) return
    setLoading(true)
    setError(undefined)
    try {
      await Promise.all(
        [...new Set(['', ...Object.keys(directoriesRef.current)])].map((path) =>
          loadDirectory(path, { force: true, generation, rootId: requestRootId })
        )
      )
      if (isCurrentRequest(generation, requestRootId)) {
        setContentRefreshKey((current) => current + 1)
      }
    } catch (cause) {
      if (isCurrentRequest(generation, requestRootId)) {
        setError(cause instanceof Error ? cause.message : '无法刷新文件。')
      }
    } finally {
      if (isCurrentRequest(generation, requestRootId)) setLoading(false)
    }
  }, [isCurrentRequest, loadDirectory])

  const retry = useCallback((): void => {
    if (rootIdRef.current) {
      void refresh()
    } else {
      setRootRetryVersion((current) => current + 1)
    }
  }, [refresh])

  const syncExpandedPaths = useCallback((paths: readonly string[]): void => {
    const normalizedPaths = normalizeExpandedPaths(paths)
    setExpandedPathsState((current) => {
      if (
        current.size === normalizedPaths.length &&
        normalizedPaths.every((path) => current.has(path))
      ) {
        return current
      }
      return new Set(normalizedPaths)
    })
  }, [])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(async () => {
      if (!active) return
      setRootError(undefined)
      if (!stableTarget) {
        setRoot(undefined)
        setPreparingRoot(false)
        return
      }
      setPreparingRoot(true)
      try {
        const resolved = await window.desktopApp.workspace.files.prepareRoot({
          workspaceId,
          target: stableTarget
        })
        if (!active) return
        setRoot((current) => (current?.rootId === resolved.rootId ? current : resolved))
      } catch (cause) {
        if (!active) return
        setRoot(undefined)
        setRootError(cause instanceof Error ? cause.message : '无法读取项目文件。')
      } finally {
        if (active) setPreparingRoot(false)
      }
    })
    return () => {
      active = false
    }
  }, [rootRetryVersion, stableTarget, workspaceId])

  useEffect(() => {
    const generation = ++generationRef.current
    const previousRootId = rootIdRef.current
    rootIdRef.current = root?.rootId
    directoriesRef.current = {}
    inFlightRef.current.clear()
    queuedDirectoryRefreshesRef.current.clear()
    if (fileEventTimerRef.current !== undefined) {
      window.clearTimeout(fileEventTimerRef.current)
      fileEventTimerRef.current = undefined
    }
    let active = true
    void Promise.resolve()
      .then(async () => {
        if (!active || generation !== generationRef.current) return
        setDirectories({})
        const initialPaths = previousRootId
          ? []
          : normalizeExpandedPaths(initialExpandedPathsRef.current)
        setExpandedPathsState(new Set(initialPaths))
        setSearch('')
        setSearchResult(undefined)
        setSearching(false)
        setLoadingPaths(new Set())
        setError(undefined)
        setContentRefreshKey((current) => current + 1)
        if (!root) return
        setLoading(true)
        await loadDirectory('', { force: true, generation, rootId: root.rootId })
        for (const expandedPath of initialPaths) {
          for (const directoryPath of workspaceDirectoryAncestors(expandedPath)) {
            if (!active || generation !== generationRef.current) return
            await loadDirectory(directoryPath, { generation, rootId: root.rootId })
          }
        }
      })
      .catch((cause) => {
        if (!active || generation !== generationRef.current) return
        setError(cause instanceof Error ? cause.message : '无法读取项目文件。')
      })
      .finally(() => {
        if (active && generation === generationRef.current) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [loadDirectory, root])

  useEffect(() => {
    onExpandedPathsChange?.([...expandedPaths])
  }, [expandedPaths, onExpandedPathsChange])

  useEffect(() => {
    if (!root || !selectedPath) return
    void Promise.resolve().then(() =>
      revealPath(selectedPath, { directory: selectedPathIsDirectory })
    )
  }, [revealPath, root, selectedPath, selectedPathIsDirectory])

  useEffect(() => {
    const rootId = root?.rootId
    if (!rootId) return
    const flushFileEvents = (): void => {
      fileEventTimerRef.current = undefined
      const paths = [...queuedDirectoryRefreshesRef.current]
      queuedDirectoryRefreshesRef.current.clear()
      if (paths.length === 0) return
      void Promise.all(paths.map((path) => loadDirectory(path, { force: true }))).catch(
        () => undefined
      )
    }
    return window.desktopApp.workspace.files.onEvent((event) => {
      if (event.rootId !== rootId) return
      if (!event.path || event.path === selectedPathRef.current) {
        setContentRefreshKey((current) => current + 1)
      }
      const changedDirectory = event.path ? parentWorkspacePath(event.path) : undefined
      const loadedPaths = Object.keys(directoriesRef.current)
      const pathsToRefresh = changedDirectory
        ? loadedPaths.filter((path) => path === changedDirectory)
        : loadedPaths
      for (const path of pathsToRefresh) queuedDirectoryRefreshesRef.current.add(path)
      if (fileEventTimerRef.current === undefined) {
        fileEventTimerRef.current = window.setTimeout(flushFileEvents, 100)
      }
    })
  }, [loadDirectory, root])

  useEffect(
    () => () => {
      if (fileEventTimerRef.current !== undefined) window.clearTimeout(fileEventTimerRef.current)
    },
    []
  )

  useEffect(() => {
    const rootId = root?.rootId
    if (!rootId) return undefined
    const requestRootId = rootId
    const generation = generationRef.current
    let active = true
    let sessionId: string | undefined
    const removeListener = window.desktopApp.workspace.files.onSearchEvent((event) => {
      if (
        !active ||
        !sessionId ||
        event.sessionId !== sessionId ||
        event.rootId !== requestRootId ||
        event.query !== searchRef.current.trim() ||
        !isCurrentRequest(generation, requestRootId)
      ) {
        return
      }
      setSearchResult({ query: event.query, matches: event.matches })
      setSearching(!event.complete)
    })

    void window.desktopApp.workspace.files
      .startSearch({ version: FILE_WORKSPACE_API_VERSION, rootId: requestRootId })
      .then((result) => {
        if (!active || !isCurrentRequest(generation, requestRootId)) {
          void window.desktopApp.workspace.files.stopSearch({
            version: FILE_WORKSPACE_API_VERSION,
            sessionId: result.sessionId
          })
          return
        }
        sessionId = result.sessionId
        searchSessionRef.current = { rootId: requestRootId, sessionId }
        const query = searchRef.current.trim()
        if (!query) return
        setSearching(true)
        void updateWorkspaceFileSearch(sessionId, query, requestRootId, generation)
      })
      .catch(() => {
        if (active && isCurrentRequest(generation, requestRootId)) setSearching(false)
      })

    return () => {
      active = false
      removeListener()
      if (searchSessionRef.current?.sessionId === sessionId) {
        searchSessionRef.current = undefined
      }
      if (sessionId) {
        void window.desktopApp.workspace.files.stopSearch({
          version: FILE_WORKSPACE_API_VERSION,
          sessionId
        })
      }
    }

    async function updateWorkspaceFileSearch(
      activeSessionId: string,
      query: string,
      activeRootId: string,
      activeGeneration: number
    ): Promise<void> {
      try {
        await window.desktopApp.workspace.files.updateSearch({
          version: FILE_WORKSPACE_API_VERSION,
          sessionId: activeSessionId,
          query
        })
      } catch {
        if (
          active &&
          searchRef.current.trim() === query &&
          isCurrentRequest(activeGeneration, activeRootId)
        ) {
          setSearching(false)
        }
      }
    }
  }, [isCurrentRequest, root])

  useEffect(() => {
    const query = search.trim()
    const requestId = ++searchRequestRef.current
    const session = searchSessionRef.current
    if (!query) {
      if (session && session.rootId === rootId) {
        void window.desktopApp.workspace.files
          .updateSearch({
            version: FILE_WORKSPACE_API_VERSION,
            sessionId: session.sessionId,
            query
          })
          .catch(() => undefined)
      }
      void Promise.resolve().then(() => {
        if (requestId !== searchRequestRef.current) return
        setSearchResult(undefined)
        setSearching(false)
      })
      return
    }

    if (!session || session.rootId !== rootId) {
      void Promise.resolve().then(() => {
        if (requestId === searchRequestRef.current) setSearching(true)
      })
      return
    }

    setSearching(true)
    void window.desktopApp.workspace.files
      .updateSearch({
        version: FILE_WORKSPACE_API_VERSION,
        sessionId: session.sessionId,
        query
      })
      .catch(() => {
        if (requestId !== searchRequestRef.current || searchRef.current.trim() !== query) return
        setSearching(false)
      })
  }, [rootId, search])

  const currentDirectories = directories['']?.rootId === rootId ? directories : emptyDirectories
  const treeModel = useMemo(
    () => buildWorkspaceFileTreeModel(currentDirectories),
    [currentDirectories]
  )

  return {
    contentRefreshKey,
    directories: currentDirectories,
    ensureDirectory,
    error: rootError ?? error,
    expandedPaths,
    loading: preparingRoot || loading,
    loadingPaths,
    refresh,
    retry,
    revealPath,
    rootId,
    rootLabel: root?.label ?? 'Files',
    search,
    searchResult,
    searching,
    setSearch,
    syncExpandedPaths,
    treeModel
  }
}

function normalizeExpandedPaths(paths: readonly string[]): string[] {
  const normalizedPaths = new Set<string>()
  for (const path of paths) {
    const normalized = normalizeWorkspaceDirectoryPath(path)
    if (normalized) normalizedPaths.add(normalized)
  }
  return [...normalizedPaths]
}

function parentWorkspacePath(path: string): string {
  const separator = path.lastIndexOf('/')
  return separator === -1 ? '' : path.slice(0, separator)
}

function workspacePathAncestors(path: string): string[] {
  const ancestors: string[] = []
  let current = parentWorkspacePath(path)
  while (current) {
    ancestors.unshift(current)
    current = parentWorkspacePath(current)
  }
  return ['', ...ancestors]
}
function workspaceDirectoryAncestors(path: string): string[] {
  return workspacePathAncestors(`${path}/placeholder`)
}

function withoutDirectoryBranch(cache: DirectoryCache, path: string): DirectoryCache {
  if (!path) return {}
  const prefix = `${path}/`
  return Object.fromEntries(
    Object.entries(cache).filter(
      ([cachedPath]) => cachedPath !== path && !cachedPath.startsWith(prefix)
    )
  )
}

function directoryUnavailableMessage(
  reason: FileWorkspacePathUnavailableReason,
  path: string
): string {
  if (reason === 'workspace-unavailable') return '当前任务的项目目录已不可用。'
  if (reason === 'not-directory') return `“${path || '项目根目录'}”不是文件夹。`
  return `当前任务的项目中不存在“${path || '项目根目录'}”。`
}

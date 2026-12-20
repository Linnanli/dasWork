import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react'

import {
  ARTIFACT_PREVIEW_API_VERSION,
  isArtifactPreviewUnavailableResult,
  artifactPreviewFormat,
  type ArtifactOfficePdfResult,
  type ArtifactPreviewMetadata,
  type ArtifactPreviewReadBinaryResult,
  type ArtifactPreviewUnavailableReason
} from '../../../../shared/artifactPreviewApi'
import type { GitConversationTarget } from '../../../../shared/localGitApi'
import type { ArtifactTabDescriptor } from './artifactTabDescriptor'
import type { ArtifactPreviewSource } from '../workspace-container/workspaceOpenTargets'

export type ArtifactRuntime = { artifactSourceId?: string; artifactSourceKey?: string }
type SuccessfulRead = Extract<
  ArtifactOfficePdfResult | ArtifactPreviewReadBinaryResult,
  { content: unknown }
>
export type ArtifactPreviewContent =
  | Exclude<SuccessfulRead['content'], { kind: 'too-large' }>
  | { kind: 'pdf'; base64: string }

type SourceState = {
  sourceId?: string
  metadata?: ArtifactPreviewMetadata
  content?: ArtifactPreviewContent
  loading: boolean
  error?: string
  tooLarge?: boolean
  canReselect?: boolean
}

export function useArtifactSource({
  artifact,
  enabled,
  workspaceId,
  target,
  runtime,
  onRuntimeChange
}: {
  artifact: ArtifactTabDescriptor
  enabled: boolean
  workspaceId: string
  target?: GitConversationTarget
  runtime?: ArtifactRuntime
  onRuntimeChange(runtime: ArtifactRuntime): void
}): SourceState & { refresh(): void; revision: number } {
  const relativePath =
    artifact.source.kind === 'workspace-file' ? artifact.source.relativePath : undefined
  const authorizedSourceId =
    artifact.source.kind === 'authorized-local' ? artifact.source.sourceId : undefined
  const previewSource = useMemo<ArtifactPreviewSource>(
    () =>
      relativePath !== undefined
        ? { kind: 'workspace-file', relativePath }
        : { kind: 'authorized-local', sourceId: authorizedSourceId ?? '' },
    [relativePath, authorizedSourceId]
  )
  const conversationId = target?.conversationId
  const threadId = target?.threadId
  const sourceTarget = useMemo<GitConversationTarget | undefined>(
    () => (conversationId ? { conversationId, threadId } : undefined),
    [conversationId, threadId]
  )
  const sourceKey =
    previewSource.kind === 'workspace-file'
      ? `workspace:${JSON.stringify([workspaceId, previewSource.relativePath, conversationId ?? null, threadId ?? null])}`
      : `local:${previewSource.sourceId}`
  const importKind = artifact.importKind
  const getActiveRuntime = useEffectEvent(() => runtime)
  const reportRuntime = useEffectEvent(onRuntimeChange)
  const [revision, setRevision] = useState(0)
  const requestKey = `${sourceKey}:${importKind}:${revision}`
  const [loaded, setLoaded] = useState<{ key: string; value: SourceState }>()
  const state = loaded?.key === requestKey ? loaded.value : { loading: true }
  const refresh = useCallback(() => setRevision((current) => current + 1), [])
  const watchedSourceId =
    authorizedSourceId ??
    (runtime?.artifactSourceKey === sourceKey ? runtime.artifactSourceId : undefined)

  useEffect(() => {
    // A plugin may save repeatedly. Defer Office conversion until the built-in preview returns.
    if (!enabled) return
    let active = true
    const api = window.desktopApp.workspace.artifacts
    const read = (
      sourceId: string
    ): Promise<ArtifactOfficePdfResult | ArtifactPreviewReadBinaryResult> => {
      const request = { version: ARTIFACT_PREVIEW_API_VERSION, sourceId }
      return importKind === 'xlsx' || importKind === 'pdf'
        ? api.readBinary(request)
        : api.renderOfficePdf(request)
    }
    const publish = (result: SourceState): void => {
      if (active) setLoaded({ key: requestKey, value: result })
    }
    const load = async (): Promise<void> => {
      const previous = getActiveRuntime()
      const cachedId =
        previous?.artifactSourceKey === sourceKey ? previous.artifactSourceId : undefined
      let sourceId = authorizedSourceId ?? cachedId
      try {
        if (!sourceId) {
          sourceId = await registerWorkspaceSource(previewSource, workspaceId, sourceTarget)
        }
        if (!active) return
        if (!authorizedSourceId && sourceId !== cachedId) {
          reportRuntime({ artifactSourceId: sourceId, artifactSourceKey: sourceKey })
        }
        let result = await read(sourceId)
        if (!active) return
        if (
          !authorizedSourceId &&
          cachedId &&
          'unavailable' in result &&
          result.unavailable === 'expired'
        ) {
          sourceId = await registerWorkspaceSource(previewSource, workspaceId, sourceTarget)
          if (!active) return
          reportRuntime({ artifactSourceId: sourceId, artifactSourceKey: sourceKey })
          result = await read(sourceId)
        }
        if (isArtifactPreviewUnavailableResult(result)) {
          const canReselect = Boolean(
            authorizedSourceId && result.unavailable !== 'workspace-unavailable'
          )
          publish({ loading: false, error: unavailableMessage(result.unavailable), canReselect })
          return
        }
        if (artifactPreviewFormat(result.metadata.name) !== importKind) {
          publish({
            loading: false,
            error: '所选文件格式与预览类型不一致。',
            canReselect: Boolean(authorizedSourceId)
          })
          return
        }
        publish({
          sourceId,
          metadata: result.metadata,
          loading: false,
          ...(result.content.kind === 'too-large'
            ? { tooLarge: true }
            : {
                content:
                  importKind === 'pdf' && result.content.kind === 'binary'
                    ? { kind: 'pdf', base64: result.content.base64 }
                    : result.content
              })
        })
      } catch (error) {
        publish({
          sourceId,
          loading: false,
          error: error instanceof Error ? error.message : '无法读取预览文件。'
        })
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [
    authorizedSourceId,
    enabled,
    importKind,
    previewSource,
    requestKey,
    sourceKey,
    sourceTarget,
    workspaceId
  ])

  useEffect(() => {
    if (!relativePath) return
    return window.desktopApp.workspace.files.onEvent((event) => {
      if (event.workspaceId === workspaceId && (!event.path || event.path === relativePath))
        refresh()
    })
  }, [relativePath, refresh, workspaceId])

  useEffect(() => {
    if (!watchedSourceId) return
    return window.desktopApp.workspace.artifacts.onEvent((event) => {
      if (event.sourceId === watchedSourceId) refresh()
    })
  }, [refresh, watchedSourceId])

  return { ...state, refresh, revision }
}

async function registerWorkspaceSource(
  source: ArtifactPreviewSource,
  workspaceId: string,
  target: GitConversationTarget | undefined
): Promise<string> {
  if (source.kind !== 'workspace-file' || !target) {
    throw new Error('当前会话没有可用的本地工作区。')
  }
  const root = await window.desktopApp.workspace.files.prepareRoot({ workspaceId, target })
  const result = await window.desktopApp.workspace.artifacts.registerWorkspaceSource({
    version: ARTIFACT_PREVIEW_API_VERSION,
    rootId: root.rootId,
    path: source.relativePath
  })
  return result.sourceId
}

function unavailableMessage(reason: ArtifactPreviewUnavailableReason): string {
  switch (reason) {
    case 'identity-changed':
      return '文件已被替换，请重新选择文件。'
    case 'workspace-unavailable':
      return '当前会话的本地工作区不可用。'
    case 'expired':
      return '文件预览授权已失效，请重新选择文件。'
    default:
      return '文件来源已不可用。'
  }
}

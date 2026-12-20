import {
  AlertTriangleIcon,
  ExternalLinkIcon,
  LoaderCircleIcon,
  PlusIcon,
  RefreshCwIcon
} from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useReducer, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  usePluginFileViewer,
  type FileViewerSelection
} from '../right-workspace/files/PluginFileViewer'
import type { GitConversationTarget } from '../../../../shared/localGitApi'
import type { WorkspaceTabRuntime } from '../workspace-container/workspaceTypes'
import { artifactPluginFilePath, type ArtifactTabDescriptor } from './artifactTabDescriptor'
import { useArtifactSource, type ArtifactRuntime } from './useArtifactSource'
import { ArtifactAnnotationEditor } from './annotations/ArtifactAnnotationEditor'
import {
  artifactAnnotationReducer,
  initialArtifactAnnotationState
} from './annotations/artifactAnnotationReducer'
import { annotationId, type ArtifactAnnotationTarget } from './annotations/artifactAnnotationTypes'
import { useArtifactConversationBridge } from './ArtifactConversationBridge'

import { chooseArtifactPreviewSource } from './chooseArtifactPreviewSource'

const OfficePdfPreview = lazy(() => import('./OfficePdfPreview'))
const ExcelPreview = lazy(() => import('./excel/ExcelPreview'))

export function ArtifactTabContent({
  artifact,
  workspaceId,
  target,
  runtime,
  onRuntimeChange,
  onReselect
}: {
  artifact: ArtifactTabDescriptor
  workspaceId: string
  target?: GitConversationTarget
  runtime?: WorkspaceTabRuntime
  onRuntimeChange(runtime: ArtifactRuntime & Partial<FileViewerSelection>): void
  onReselect?(sourceId: string, title: string): void
}): React.JSX.Element {
  const viewer = usePluginFileViewer({
    threadId: target?.threadId,
    runtime,
    onRuntimeChange,
    relativePath: artifactPluginFilePath(artifact),
    preferBuiltIn: true
  })
  const source = useArtifactSource({
    artifact,
    enabled: !viewer.panel,
    workspaceId,
    target,
    runtime: artifactRuntime(runtime),
    onRuntimeChange
  })
  const conversation = useArtifactConversationBridge()
  const [annotationState, dispatchAnnotation] = useReducer(
    artifactAnnotationReducer,
    initialArtifactAnnotationState
  )
  const [actionError, setActionError] = useState<string>()
  const { sourceId, metadata, content } = source
  const generation = metadata?.generation
  const annotationSource = useMemo(
    () => (sourceId && generation !== undefined ? { sourceId, generation } : undefined),
    [sourceId, generation]
  )
  const previousAnnotationSource = useRef<typeof annotationSource>(undefined)
  const fileKey = `${sourceId}:${generation}:${source.revision}`
  const isPresentation = artifact.importKind === 'pptx'

  useEffect(() => {
    if (!annotationSource) return
    const previous = previousAnnotationSource.current
    if (
      previous &&
      (previous.sourceId !== annotationSource.sourceId ||
        previous.generation !== annotationSource.generation)
    ) {
      dispatchAnnotation({
        type: 'clear-source',
        sourceId: previous.sourceId,
        generation: previous.generation
      })
    }
    previousAnnotationSource.current = annotationSource
  }, [annotationSource])

  const openWithSystem = (): void => {
    if (!sourceId) return
    void window.desktopApp.workspace.artifacts
      .openWithSystem({ version: 1, sourceId })
      .catch((error: unknown) => {
        setActionError(error instanceof Error ? error.message : '无法用系统应用打开文件。')
      })
  }
  const reselect = async (): Promise<void> => {
    try {
      setActionError(undefined)
      const chosen = await chooseArtifactPreviewSource(artifact.importKind)
      if (chosen) onReselect?.(chosen.sourceId, chosen.title)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '无法选取预览文件。')
    }
  }
  const reference = source.sourceId
    ? {
        sourceId: source.sourceId,
        generation: generation ?? 0,
        title: artifact.title
      }
    : undefined
  const annotationsEnabled = Boolean(
    isPresentation && reference && !artifact.attachmentPreview && conversation.available
  )
  const startAnnotation = (target: ArtifactAnnotationTarget): void => {
    if (!annotationsEnabled) return
    dispatchAnnotation({ type: 'start', draft: { id: annotationId(), target, body: '' } })
  }
  const saveAnnotation = async (mode: 'save' | 'submit'): Promise<void> => {
    if (!reference || !annotationState.editor) return
    const annotation = {
      id: annotationState.editor.id,
      sourceId: reference.sourceId,
      generation: reference.generation,
      target: annotationState.editor.target,
      body: annotationState.editor.body.trim(),
      status: mode === 'save' ? ('saved' as const) : ('submitted' as const),
      createdAt: Date.now(),
      updatedAt: Date.now()
    }
    try {
      setActionError(undefined)
      if (mode === 'save') await conversation.addToComposer(reference, annotation)
      else await conversation.directSubmit(reference, annotation)
      dispatchAnnotation({ type: 'save', annotation })
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '无法保存 Artifact 批注。')
    }
  }
  const addArtifactToConversation = (): void => {
    if (!reference) return
    void conversation.addToComposer(reference).catch((error: unknown) => {
      setActionError(error instanceof Error ? error.message : '无法添加 Artifact 到会话。')
    })
  }
  if (viewer.panel) {
    return (
      <section className="flex h-full min-h-0 flex-col">
        <header className="flex h-13 shrink-0 items-center justify-between gap-3 border-b border-border/70 px-4">
          <h2 className="truncate text-sm font-medium">{artifact.title}</h2>
          {viewer.menu}
        </header>
        <div className="min-h-0 min-w-0 flex-1">{viewer.panel}</div>
      </section>
    )
  }
  return (
    <section
      data-slot="artifact-tab-content"
      data-artifact-source-id={sourceId}
      data-artifact-preview-generation={content ? generation : undefined}
      className="flex h-full min-h-0 flex-col"
    >
      <header className="flex min-h-13 shrink-0 items-center justify-between gap-3 border-b border-border/70 px-4">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-medium">{artifact.title}</h2>
          <p className="text-xs text-muted-foreground">
            {artifact.importKind.toUpperCase()} · 只读预览
            {source.metadata ? ` · ${(source.metadata.size / 1024 / 1024).toFixed(1)} MiB` : ''}
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          {viewer.menu}
          {!artifact.attachmentPreview ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label="添加到会话上下文"
              disabled={!reference || !conversation.available}
              onClick={addArtifactToConversation}
            >
              <PlusIcon className="size-4" />
              添加到会话
            </Button>
          ) : null}
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="刷新预览"
            onClick={source.refresh}
          >
            <RefreshCwIcon className="size-4" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label="使用系统应用打开"
            onClick={openWithSystem}
            disabled={!source.sourceId}
          >
            <ExternalLinkIcon className="size-4" />
            系统打开
          </Button>
        </div>
      </header>
      {actionError ? (
        <p
          role="alert"
          className="border-b border-destructive/25 bg-destructive/5 px-4 py-2 text-xs text-destructive"
        >
          {actionError}
        </p>
      ) : null}
      {annotationState.editor ? (
        <ArtifactAnnotationEditor
          draft={annotationState.editor}
          onBodyChange={(body) => dispatchAnnotation({ type: 'change-body', body })}
          onCancel={() => dispatchAnnotation({ type: 'cancel-editor' })}
          onSave={() => void saveAnnotation('save')}
          onSubmit={() => void saveAnnotation('submit')}
        />
      ) : null}
      {annotationState.annotations.length ? (
        <section className="border-b border-border/70 px-4 py-2" aria-label="演示文稿批注">
          <ul className="flex flex-wrap gap-2">
            {annotationState.annotations.map((annotation, index) => (
              <li
                key={annotation.id}
                className="flex max-w-full items-center gap-1 rounded border bg-muted/40 py-1 pl-2 pr-1 text-xs"
              >
                <span className="truncate">
                  #{index + 1} {annotation.body}
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-label={`编辑批注 ${index + 1}`}
                  onClick={() =>
                    dispatchAnnotation({
                      type: 'start',
                      draft: { id: annotation.id, target: annotation.target, body: annotation.body }
                    })
                  }
                >
                  编辑
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-label={`删除批注 ${index + 1}`}
                  onClick={() => dispatchAnnotation({ type: 'dismiss', id: annotation.id })}
                >
                  删除
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {source.loading ? <LoadingPreview /> : null}
      {source.tooLarge ? (
        <StateView
          icon={<AlertTriangleIcon className="size-5" />}
          message="文件超过 40 MiB 预览上限。"
        />
      ) : null}
      {source.error ? (
        <StateView
          icon={<AlertTriangleIcon className="size-5" />}
          message={source.error}
          action={source.canReselect && onReselect ? () => void reselect() : undefined}
          actionLabel={source.canReselect && onReselect ? '重新选择文件' : undefined}
        />
      ) : null}
      {content ? (
        <div className="min-h-0 min-w-0 flex-1">
          <Suspense fallback={<LoadingPreview />}>
            {content.kind === 'binary' ? (
              <ExcelPreview key={fileKey} base64={content.base64} />
            ) : (
              <OfficePdfPreview
                key={fileKey}
                content={content}
                fileKey={fileKey}
                navigation={artifact.navigation}
                annotations={annotationState.annotations.filter(
                  (annotation) =>
                    sourceId === annotation.sourceId && generation === annotation.generation
                )}
                onRequestAnnotation={annotationsEnabled ? startAnnotation : undefined}
              />
            )}
          </Suspense>
        </div>
      ) : null}
    </section>
  )
}

function LoadingPreview(): React.JSX.Element {
  return (
    <StateView
      icon={<LoaderCircleIcon className="size-5 animate-spin" />}
      message="正在准备文件预览…"
    />
  )
}

function StateView({
  icon,
  message,
  action,
  actionLabel = '使用系统应用打开'
}: {
  icon: React.ReactNode
  message: string
  action?: () => void
  actionLabel?: string
}): React.JSX.Element {
  return (
    <div className="m-auto flex max-w-md flex-col items-center gap-3 px-6 text-center text-sm text-muted-foreground">
      {icon}
      <p>{message}</p>
      {action ? (
        <Button type="button" variant="outline" size="sm" onClick={action}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  )
}

function artifactRuntime(runtime: WorkspaceTabRuntime | undefined): ArtifactRuntime | undefined {
  return runtime && typeof runtime.artifactSourceId === 'string'
    ? {
        artifactSourceId: runtime.artifactSourceId,
        artifactSourceKey:
          typeof runtime.artifactSourceKey === 'string' ? runtime.artifactSourceKey : undefined
      }
    : undefined
}

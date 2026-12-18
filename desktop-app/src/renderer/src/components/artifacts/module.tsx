import { lazy } from 'react'
import { FileCode2Icon } from 'lucide-react'
import type { DesktopModule } from '../../modules/composeModules'
import { artifactTabDescriptor } from './artifactTabDescriptor'
import { WorkspaceRestoreFailure } from '../workspace-container/WorkspaceRestoreFailure'
import { artifactPreviewFormat } from '../../../../shared/artifactPreviewApi'
import type { ArtifactOpenTarget } from '../workspace-container/workspaceOpenTargets'

const ArtifactTabContent = lazy(async () => ({
  default: (await import('./ArtifactTabContent')).ArtifactTabContent
}))

export const artifactModule: DesktopModule = {
  id: 'artifact',
  tabIcon: FileCode2Icon,

  panel: {
    kind: 'artifact',
    render: (tab, context) => {
      const artifact = artifactTabDescriptor(tab)
      return artifact ? (
        <ArtifactTabContent
          artifact={artifact}
          workspaceId={context.workspaceId}
          target={context.target}
          runtime={context.runtime}
          onRuntimeChange={(runtime) => context.setRuntime(tab.id, runtime)}
          onReselect={(sourceId, title) =>
            context.openTarget(
              {
                type: 'artifact',
                importKind: artifact.importKind,
                source: { kind: 'authorized-local', sourceId },
                title,
                openSource: artifact.openSource,
                attachmentPreview: artifact.attachmentPreview
              },
              {
                panelId: context.panelId,
                mode: tab.isPreview ? 'preview' : 'pinned',
                replaceTabId: tab.id
              }
            )
          }
        />
      ) : (
        <WorkspaceRestoreFailure title={tab.title} />
      )
    },
    onClose: (_tab, context) => {
      const sourceId = context.runtime?.artifactSourceId
      if (typeof sourceId !== 'string') return
      return window.desktopApp.workspace.artifacts
        .release({ version: 1, sourceId })
        .then(() => undefined)
        .catch(() => undefined)
    }
  }
}

export function previewWorkspaceFile(
  relativePath: string,
  title?: string
): ArtifactOpenTarget | undefined {
  const importKind = artifactPreviewFormat(relativePath)
  return importKind
    ? {
        type: 'artifact',
        importKind,
        source: { kind: 'workspace-file', relativePath },
        title: title ?? relativePath,
        openSource: 'file-workspace'
      }
    : undefined
}

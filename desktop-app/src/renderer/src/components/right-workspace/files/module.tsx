import { lazy } from 'react'
import { FileCode2Icon, FilesIcon } from 'lucide-react'
import type { DesktopModule } from '../../../modules/composeModules'
import type {
  WorkspaceOpenMode,
  WorkspaceOpenOptions
} from '../../workspace-container/workspaceOpenTargets'
import type { WorkspacePanelId } from '../../workspace-container/workspaceTypes'
import { previewWorkspaceFile } from '../../artifacts/module'
import type { WorkspaceTabRecord } from '../../workspace-container/workspaceTypes'
import type { RightWorkspaceTab } from '../workspaceState'

const FileWorkspace = lazy(async () => ({
  default: (await import('./FileWorkspace')).FileWorkspace
}))

export const fileModule: DesktopModule = {
  id: 'file',
  tabIcon: FileCode2Icon,
  requires: ['artifact'],
  action: {
    label: '文件',
    menuLabel: 'Files',
    ariaLabel: 'Open Files',
    icon: FilesIcon,
    target: { type: 'file', relativePath: '' }
  },
  panel: {
    kind: 'file',
    render: (tab, context) => (
      <FileWorkspace
        tab={asFileTab(tab)}
        workspaceId={context.workspaceId}
        preferencesId={context.storageWorkspaceId}
        target={context.target}
        runtime={context.runtime}
        onRuntimeChange={(selection) => context.setRuntime(tab.id, selection)}
        onOpenFile={(relativePath, title, mode = 'preview') => {
          context.openTarget(
            previewWorkspaceFile(relativePath, title) ?? { type: 'file', relativePath, title },
            fileOpenOptions(tab, context.panelId, mode)
          )
        }}
      />
    )
  }
}

function asFileTab(tab: WorkspaceTabRecord): Extract<RightWorkspaceTab, { type: 'file' }> {
  const line = positiveInteger(tab.props.line)
  const column = positiveInteger(tab.props.column)
  const endLine = positiveInteger(tab.props.endLine)
  return {
    id: tab.id,
    type: 'file',
    title: tab.title,
    relativePath: typeof tab.props.relativePath === 'string' ? tab.props.relativePath : '',
    revealPath: typeof tab.props.revealPath === 'string' ? tab.props.revealPath : undefined,
    location:
      line || column || endLine
        ? {
            ...(line ? { line } : {}),
            ...(column ? { column } : {}),
            ...(endLine ? { endLine } : {})
          }
        : undefined
  }
}

function positiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined
}

function fileOpenOptions(
  tab: WorkspaceTabRecord,
  panelId: WorkspacePanelId,
  mode: WorkspaceOpenMode
): WorkspaceOpenOptions {
  if (typeof tab.props.relativePath === 'string' && tab.props.relativePath) {
    return { panelId, mode }
  }
  return { panelId, mode: 'pinned', replaceTabId: tab.id }
}

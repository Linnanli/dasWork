import { useState } from 'react'
import { localProjectDetails } from '../../../shared/projects/projectDetails'
import type { ProjectSelection } from '../../../shared/projects/projectTypes'
import { CreateBlankProjectDialog } from './CreateBlankProjectDialog'
import type { ProjectStateController } from './useProjectState'

type ProjectManagementDialogProps = {
  projectState: ProjectStateController
  selection?: ProjectSelection
  initialSources?: string[]
  onRemove?: (selection: ProjectSelection, label: string) => void
  onClose: () => void
  onCreated?: (selection: ProjectSelection) => void
}

/** Shared by the sidebar and composer. A new mount starts a fresh, isolated edit. */
export function ProjectManagementDialog({
  projectState,
  selection,
  initialSources,
  onRemove,
  onClose,
  onCreated
}: ProjectManagementDialogProps): React.JSX.Element {
  const target =
    selection?.projectKind === 'path' || selection?.projectKind === 'local' ? selection : undefined
  const [expected] = useState(() =>
    target && projectState.state ? localProjectDetails(projectState.state, target) : undefined
  )
  return (
    <CreateBlankProjectDialog
      open
      initial={expected}
      onRemove={target && expected && onRemove ? () => onRemove(target, expected.name) : undefined}
      initialSources={initialSources}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      onPickSources={projectState.pickProjectSources}
      onReveal={target ? (path) => projectState.revealProject(target, path) : undefined}
      onCreate={async (name, operationId, { sourceRoots, defaultCwd, icon }) => {
        if (selection) {
          if (!target || !expected) throw new Error('该项目不可编辑，请关闭后重新打开。')
          await projectState.editLocalProject({
            selection: target,
            expected,
            name,
            sourceRoots,
            defaultCwd,
            icon
          })
          return
        }
        if (sourceRoots.length) {
          const project = await projectState.createLocalProject({
            name,
            operationId,
            sourceRoots,
            defaultCwd,
            icon
          })
          onCreated?.({ projectKind: 'local', projectId: project.id })
        } else {
          const option = await projectState.createBlankProject(name, operationId, icon)
          onCreated?.({ projectKind: 'path', path: option.root })
        }
      }}
    />
  )
}

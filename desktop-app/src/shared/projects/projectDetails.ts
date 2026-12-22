import type { ProjectEditLocalPayload } from './projectSchemas'
import type { LocalProjectSelection, ProjectState } from './projectTypes'

export function isSingleProjectEmoji(value: string): boolean {
  return (
    value.length <= 48 &&
    /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(value) &&
    Array.from(new Intl.Segmenter().segment(value)).length === 1
  )
}

/** The editor keeps this original snapshot to detect intervening edits from other windows. */
export function localProjectDetails(
  state: ProjectState,
  selection: LocalProjectSelection
): ProjectEditLocalPayload['expected'] | undefined {
  if (selection.projectKind === 'local') {
    const project = state.localProjects[selection.projectId]
    if (!project || project.kind !== 'local') return undefined
    return {
      name: project.name,
      sourceRoots: project.writableRoots,
      defaultCwd: project.defaultCwd ?? project.writableRoots[0],
      ...(project.icon && { icon: project.icon })
    }
  }
  const option = state.workspaceRootOptions.find(
    (entry) => entry.hostId === 'local' && entry.root === selection.path
  )
  if (!option) return undefined
  return {
    name: option.label ?? option.root.split(/[\\/]/u).filter(Boolean).at(-1) ?? option.root,
    sourceRoots: option.writableRoots ?? [option.root],
    defaultCwd: option.defaultCwd ?? option.root,
    ...(option.icon && { icon: option.icon })
  }
}

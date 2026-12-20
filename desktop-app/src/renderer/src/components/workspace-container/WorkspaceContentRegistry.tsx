/* eslint-disable react-refresh/only-export-components -- registry exports are intentionally colocated. */
import type { ReactNode } from 'react'

import type { GitConversationTarget, LocalGitReviewSource } from '../../../../shared/localGitApi'
import { desktopModules } from '../../modules/desktopModules'
import { WorkspaceRestoreFailure } from './WorkspaceRestoreFailure'
export { WorkspaceRestoreFailure } from './WorkspaceRestoreFailure'
import type { WorkspaceOpenOptions, WorkspaceOpenTarget } from './workspaceOpenTargets'
import type {
  WorkspacePanelId,
  WorkspacePanelState,
  WorkspaceTabRecord,
  WorkspaceTabRuntime
} from './workspaceTypes'

export type WorkspaceContentRenderContext = {
  panelId: WorkspacePanelId
  panel: WorkspacePanelState
  storageWorkspaceId?: string
  workspaceId: string
  target?: GitConversationTarget
  runtime: WorkspaceTabRuntime | undefined
  openTarget(target: WorkspaceOpenTarget, options?: WorkspaceOpenOptions): void
  setTabTitle(tabId: string, title: string): void
  setRuntime(tabId: string, runtime: WorkspaceTabRuntime): void
}

export type WorkspaceContentLifecycleContext = Pick<
  WorkspaceContentRenderContext,
  'panelId' | 'workspaceId' | 'runtime'
>

export type WorkspaceContentAdapter = {
  kind: string
  render(tab: WorkspaceTabRecord, context: WorkspaceContentRenderContext): ReactNode
  onBeforeClose?(
    tab: WorkspaceTabRecord,
    context: WorkspaceContentLifecycleContext
  ): Promise<boolean | void> | boolean | void
  onActivate?(
    tab: WorkspaceTabRecord,
    context: WorkspaceContentLifecycleContext
  ): Promise<void> | void
  onDeactivate?(
    tab: WorkspaceTabRecord,
    context: WorkspaceContentLifecycleContext
  ): Promise<void> | void
  onClose?(tab: WorkspaceTabRecord, context: WorkspaceContentLifecycleContext): Promise<void> | void
  onMove?(tab: WorkspaceTabRecord, context: WorkspaceContentLifecycleContext): Promise<void> | void
}

export class WorkspaceContentRegistry {
  private readonly adapters = new Map<string, WorkspaceContentAdapter>()

  register(adapter: WorkspaceContentAdapter): this {
    this.adapters.set(adapter.kind, adapter)
    return this
  }

  adapterFor(tab: WorkspaceTabRecord): WorkspaceContentAdapter | undefined {
    return this.adapters.get(tab.kind)
  }

  render(tab: WorkspaceTabRecord, context: WorkspaceContentRenderContext): ReactNode {
    const adapter = this.adapterFor(tab)
    if (!adapter) return <WorkspaceRestoreFailure title={tab.title} />
    return adapter.render(tab, context)
  }

  async close(tab: WorkspaceTabRecord, context: WorkspaceContentLifecycleContext): Promise<void> {
    await this.adapterFor(tab)?.onClose?.(tab, context)
  }

  async beforeClose(
    tab: WorkspaceTabRecord,
    context: WorkspaceContentLifecycleContext
  ): Promise<boolean> {
    return (await this.adapterFor(tab)?.onBeforeClose?.(tab, context)) !== false
  }

  async activate(
    tab: WorkspaceTabRecord,
    context: WorkspaceContentLifecycleContext
  ): Promise<void> {
    await this.adapterFor(tab)?.onActivate?.(tab, context)
  }

  async deactivate(
    tab: WorkspaceTabRecord,
    context: WorkspaceContentLifecycleContext
  ): Promise<void> {
    await this.adapterFor(tab)?.onDeactivate?.(tab, context)
  }

  async move(tab: WorkspaceTabRecord, context: WorkspaceContentLifecycleContext): Promise<void> {
    await this.adapterFor(tab)?.onMove?.(tab, context)
  }
}

export function createWorkspaceContentRegistry(): WorkspaceContentRegistry {
  const registry = new WorkspaceContentRegistry()
  for (const panel of desktopModules.panels.values()) registry.register(panel)
  return registry
}

export function reviewSource(tab: WorkspaceTabRecord): LocalGitReviewSource | undefined {
  return tab.kind === 'review' ? (tab.props.source as LocalGitReviewSource | undefined) : undefined
}

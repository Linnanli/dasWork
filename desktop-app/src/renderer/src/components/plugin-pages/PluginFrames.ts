import {
  pageReference,
  workbenchPluginThread,
  type PageReference,
  type PluginPagesApi,
  type PluginResultUi
} from '../../../../shared/pluginPages'
import { artifactPluginFilePath, artifactTabDescriptor } from '../artifacts/artifactTabDescriptor'
import type { WorkspaceContainerState } from '../workspace-container/workspaceTypes'
import { PageFrame, type PageSlot } from './PageFrame'

type Hint = PluginResultUi[string] | undefined

export function openPluginFilePaths(tabs: WorkspaceContainerState['tabs']): string[] {
  return Object.values(tabs).flatMap((tab) => {
    const path =
      tab.kind === 'file'
        ? tab.props.relativePath
        : artifactPluginFilePath(artifactTabDescriptor(tab))
    return typeof path === 'string' && path ? [path] : []
  })
}

export function referenceKey(ref: PageReference): string {
  return JSON.stringify([
    ref.kind,
    ref.id,
    ref.kind === 'file' ? ref.relativePath : ref.kind === 'review' ? ref.pullRequestUrl : null
  ])
}

// One owner per conversation. Tabs can unmount while they are still open.
// Keep their frames in a hidden node so the guest document is never reloaded.
export class PluginFrames {
  private readonly frames = new Map<string, PageFrame>()
  private readonly opened = new Set<string>()
  private tabs = new Set<string>()
  private readonly files = new Map<string, string>()
  private openFilePaths: readonly string[] = []
  private parking?: HTMLDivElement
  private visible = true
  private readonly hints = new Map<string, Promise<Hint>>()
  private readonly batch = new Map<string, (hint: Hint) => void>()

  constructor(
    private readonly api: PluginPagesApi,
    private readonly threadId: string
  ) {}

  update(
    visible: boolean,
    references: readonly unknown[] | undefined,
    parking: HTMLDivElement | null,
    openFilePaths: readonly string[] = []
  ): void {
    this.parking = parking ?? undefined
    if (visible !== this.visible) {
      this.visible = visible
      for (const frame of new Set(this.frames.values())) frame.setVisible(visible)
    }
    this.openFilePaths = openFilePaths
    const next = new Set<string>()
    for (const [key, path] of this.files) if (openFilePaths.includes(path)) next.add(key)
    for (const reference of references ?? []) {
      const parsed = pageReference.safeParse(reference, { jitless: true })
      if (parsed.success) next.add(referenceKey(parsed.data))
    }
    const previous = this.tabs
    this.tabs = next
    for (const key of previous) {
      if (next.has(key)) continue
      this.opened.delete(key)
      const frame = this.frames.get(key)
      if (frame?.empty && !this.retained(frame)) {
        frame.release()
        this.forget(frame)
      }
    }
  }
  private retained(frame: PageFrame): boolean {
    for (const key of this.tabs) if (this.frames.get(key) === frame) return true
    return false
  }
  private forget(frame: PageFrame): void {
    for (const [alias, owner] of this.frames)
      if (owner === frame) {
        this.frames.delete(alias)
        this.files.delete(alias)
      }
  }
  allow(ref: PageReference): void {
    if (ref.kind === 'result') return
    const key = referenceKey(ref)
    this.opened.add(key)
    this.frames.get(key)?.confirmOpen()
  }
  has(key: string): boolean {
    return this.frames.has(key)
  }
  retry(key: string): void {
    this.frames.get(key)?.retry()
  }
  attach(ref: PageReference, slot: PageSlot): () => void {
    const key = referenceKey(ref)
    if (ref.kind === 'file') {
      this.files.set(key, ref.relativePath)
      if (this.openFilePaths.includes(ref.relativePath)) this.tabs.add(key)
    }
    let frame = this.frames.get(key)
    if (!frame) {
      frame = new PageFrame(this.api, this.threadId, ref, (candidate, doc) => {
        const current = [...this.frames.values()].find(
          (other) => other !== candidate && other.sessionKey === doc.sessionKey
        )
        if (!current) return false
        for (const [alias, owner] of this.frames)
          if (owner === candidate) this.frames.set(alias, current)
        current.adopt(candidate, doc)
        return true
      })
      // Tool launches require a fresh click when a tab was restored from disk.
      if (
        this.threadId !== workbenchPluginThread &&
        ref.kind !== 'result' &&
        ref.kind !== 'file' &&
        !this.opened.has(key)
      )
        frame.waitForUser()
      this.frames.set(key, frame)
      frame.setVisible(this.visible)
    }
    frame.attach(slot)
    return () => {
      // A session update may have changed the page owning this slot.
      const current = this.frames.get(key)
      if (!current) return
      const preserve = this.retained(current) && !(ref.kind === 'file' && current.failed)
      const parking = preserve ? this.parking : undefined
      current.detach(slot, parking)
      if (current.empty && !parking) this.forget(current)
    }
  }
  private clearHints(): void {
    for (const resolve of this.batch.values()) resolve(undefined)
    this.batch.clear()
    this.hints.clear()
  }
  invalidate(ids: string[]): void {
    this.clearHints()
    for (const frame of new Set(this.frames.values())) frame.revoke(ids)
  }
  dispose(): void {
    for (const frame of new Set(this.frames.values())) frame.release()
    this.frames.clear()
    this.clearHints()
    this.opened.clear()
    this.tabs.clear()
    this.files.clear()
  }

  // Legacy tools sometimes declare the resource only in tools/list. Resolve
  // all such cards in one history scan per batch, never by replaying a tool.
  resultUi(id: string): Promise<Hint> {
    const cached = this.hints.get(id)
    if (cached) return cached
    const result = new Promise<Hint>((resolve) => {
      if (!this.batch.size) queueMicrotask(() => this.flush())
      this.batch.set(id, resolve)
    })
    this.hints.set(id, result)
    return result
  }
  private flush(): void {
    const batch = [...this.batch]
    this.batch.clear()
    for (let index = 0; index < batch.length; index += 100) {
      const requests = batch.slice(index, index + 100)
      const ids = requests.map(([id]) => id)
      const result = this.api.resultUi?.({ threadId: this.threadId, ids })
      if (!result) {
        for (const [, resolve] of requests) resolve(undefined)
        continue
      }
      void result.then(
        (items) => {
          for (const [id, resolve] of requests) resolve(items[id])
        },
        () => {
          for (const [id, resolve] of requests) {
            this.hints.delete(id)
            resolve(undefined)
          }
        }
      )
    }
  }
}

import { randomUUID } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import {
  enterpriseWorkspaceSelectionSchema,
  type EnterpriseWorkspaceSelection
} from '../../shared/enterpriseChatApi'

export type WorkspaceOwner = {
  enterpriseId: string
  subjectId: string
  sessionRef: string
  expiresAt: number
  signal: AbortSignal
}

/** Original local consent, not independent process proof or a tool execution permission. */
export const taskWorkspaceBindingSchema = enterpriseWorkspaceSelectionSchema
  .extend({
    schemaVersion: z.literal(1),
    enterpriseId: z.string().uuid(),
    subjectId: z.string().regex(/^[1-9][0-9]{0,19}$/),
    sessionRef: z.string().uuid(),
    expiresAt: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    device: z.string().regex(/^[0-9]+$/),
    inode: z.string().regex(/^[1-9][0-9]*$/)
  })
  .refine((value) => isAbsolute(value.root), { message: 'Workspace must be absolute' })
export type TaskWorkspaceBinding = z.infer<typeof taskWorkspaceBindingSchema>

export class EnterpriseWorkspaceSelectionService {
  private pending?: { owner: WorkspaceOwner; binding: TaskWorkspaceBinding }
  private selecting = false

  constructor(private readonly pickDirectory: () => Promise<string | null>) {}

  async select(
    owner: WorkspaceOwner,
    mode: EnterpriseWorkspaceSelection['mode'],
    requireCurrent: () => void
  ): Promise<EnterpriseWorkspaceSelection | null> {
    requireCurrent()
    if (this.selecting) throw new Error('WORKSPACE_UNAVAILABLE')
    this.selecting = true
    this.pending = undefined
    try {
      const selected = await this.pickDirectory()
      requireCurrent()
      if (selected === null) return null
      const root = await realpath(selected)
      const identity = await lstat(root, { bigint: true })
      requireCurrent()
      if (!identity.isDirectory() || identity.isSymbolicLink())
        throw new Error('WORKSPACE_UNAVAILABLE')
      const binding = taskWorkspaceBindingSchema.parse({
        schemaVersion: 1,
        id: randomUUID(),
        root,
        mode,
        enterpriseId: owner.enterpriseId,
        subjectId: owner.subjectId,
        sessionRef: owner.sessionRef,
        expiresAt: owner.expiresAt,
        device: String(identity.dev),
        inode: String(identity.ino)
      })
      this.pending = { owner, binding }
      return { id: binding.id, root: binding.root, mode: binding.mode }
    } catch {
      this.pending = undefined
      throw new Error('WORKSPACE_UNAVAILABLE')
    } finally {
      this.selecting = false
    }
  }

  async take(id: string, owner: WorkspaceOwner): Promise<TaskWorkspaceBinding> {
    const pending = this.pending
    if (!pending || pending.binding.id !== id || pending.owner !== owner)
      throw new Error('WORKSPACE_UNAVAILABLE')
    this.pending = undefined
    await this.requireBinding(pending.binding, owner)
    return pending.binding
  }

  async requireBinding(binding: TaskWorkspaceBinding, owner: WorkspaceOwner): Promise<void> {
    try {
      taskWorkspaceBindingSchema.parse(binding)
      if (
        owner.signal.aborted ||
        Date.now() >= Math.min(owner.expiresAt, binding.expiresAt) ||
        binding.enterpriseId !== owner.enterpriseId ||
        binding.subjectId !== owner.subjectId ||
        binding.sessionRef !== owner.sessionRef
      )
        throw new Error('Stale workspace owner')
      const identity = await lstat(binding.root, { bigint: true })
      if (
        !identity.isDirectory() ||
        identity.isSymbolicLink() ||
        String(identity.dev) !== binding.device ||
        String(identity.ino) !== binding.inode ||
        (await realpath(binding.root)) !== binding.root ||
        owner.signal.aborted ||
        Date.now() >= Math.min(owner.expiresAt, binding.expiresAt)
      )
        throw new Error('Workspace changed')
    } catch {
      throw new Error('WORKSPACE_UNAVAILABLE')
    }
  }

  invalidate(): void {
    this.pending = undefined
  }
}

import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  moveConversationsSchema,
  deleteConversationSchema,
  forkConversationSchema
} from '../../shared/conversationActions'
import { ProjectStore } from '../projects/ProjectStore'
import { ProjectService } from '../projects/ProjectService'
import type { WorkbenchMutation } from '../taskExecution/WorkbenchMutation'
import {
  approvedEnvironment,
  ConversationActions,
  withProjectEnvironmentChange
} from './ConversationActions'
import { setLocalProjectSources, validateLocalRoot } from '../projects/projectSources'

let directory: string
let source: string
let target: string
let extra: string
let store: ProjectStore
let actions: ConversationActions
const controller = new AbortController()
const retire = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined)
const changed = vi.fn(async () => {})
const running = new Set<string>()
let childIds: string[] = []
const remove = vi.fn(async () => true)
const mutation = {
  idle: async (ids: string[]) =>
    ids.map((id) => {
      const cwd = id === 'other' ? target : source
      const actual = { cwd, runtimeWorkspaceRoots: [cwd] }
      return { id, requestId: id + '-request', actual, target: actual }
    }),
  retire,
  requireCurrent: () => {},
  deletionPlan: async (ids: string[]) =>
    ids.map((id) => ({
      id,
      requestId: id + '-request',
      childThreadIds: [...childIds]
    })),
  delete: remove
} as unknown as WorkbenchMutation
const options = {
  tasks: {
    withWorkbenchMutation: <T>(work: (scope: WorkbenchMutation) => Promise<T>) => work(mutation)
  },
  signal: controller.signal,
  isRunning: (id: string) => running.has(id),
  changed
}
const move = { threadIds: ['first', 'first'], projectId: 'target' }
const mixed = { threadIds: ['other', 'first', 'other'], projectId: 'target' }
const destination = { projectKind: 'local', projectId: 'target' } as const

beforeEach(async () => {
  running.clear()
  vi.clearAllMocks()
  directory = await realpath(await mkdtemp(join(tmpdir(), 'sidebar-actions-')))
  ;[source, target, extra] = ['source', 'target', 'extra'].map((name) => join(directory, name))
  for (const path of [source, target, extra]) await mkdir(path)
  childIds = []
  store = ProjectStore.inMemory()
  await store.update((state) => {
    state.localProjects.target = {
      id: 'target',
      kind: 'local',
      hostId: 'local',
      name: '目标',
      createdAt: '',
      updatedAt: '',
      writableRoots: [target],
      defaultCwd: target
    }
    state.threadProjectAssignments.first = {
      projectKind: 'local',
      projectId: 'source',
      cwd: source
    }
    state.threadProjectAssignments.other = {
      projectKind: 'local',
      projectId: 'target',
      cwd: target
    }
    return state
  })
  actions = new ConversationActions({ ...options, store })
})
afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

describe('local conversation management', () => {
  it('refuses renderer-provided folders, wildcard deletion and invalid request identities', () => {
    expect(moveConversationsSchema.safeParse({ ...move, roots: ['/'] }).success).toBe(false)
    expect(deleteConversationSchema.safeParse({ threadId: '../other' }).success).toBe(false)
    expect(deleteConversationSchema.safeParse({ threadId: 'one', confirmed: true }).success).toBe(
      false
    )
    expect(forkConversationSchema.safeParse({ threadId: 'one', requestId: 'two' }).success).toBe(
      false
    )
  })
  it('leaves the project untouched until confirmation, then binds both original requests once', async () => {
    const old = await store.getState()
    const pending = await actions.move(move)
    if (pending.status !== 'confirmation') throw new Error('missing confirmation')
    expect(pending.folders).toEqual([source])
    expect(await store.getState()).toEqual(old)
    expect(changed).not.toHaveBeenCalled()
    await expect(actions.move({ ...move, confirmation: pending.confirmation })).resolves.toEqual({
      status: 'moved',
      threadIds: ['first']
    })
    const state = await store.getState()
    expect(changed).toHaveBeenCalledOnce()
    for (const id of ['first', 'other']) {
      expect(approvedEnvironment(state, id, id + '-request')).toEqual({
        cwd: target,
        runtimeWorkspaceRoots: [target, source]
      })
      expect(approvedEnvironment(state, id, 'old')).toBeUndefined()
    }
  })
  it('rejects an expansion if a thread started in the destination during confirmation', async () => {
    const pending = await actions.move(move)
    if (pending.status !== 'confirmation') throw new Error('missing confirmation')
    const release = await store.holdProjectSources({ ...destination, cwd: target }, [target])
    await expect(actions.move({ ...move, confirmation: pending.confirmation })).rejects.toThrow(
      '会话正在启动'
    )
    expect(retire).not.toHaveBeenCalled()
    expect((await store.getState()).localProjects.target.writableRoots).toEqual([target])
    release()
  })
  it('leaves existing members untouched when a mixed selection needs no new folders', async () => {
    const previous = await store.update((state) => {
      const next = setLocalProjectSources(state, destination, [target, extra, source], extra)
      next.threadProjectAssignments.other = {
        ...destination,
        cwd: target,
        approvedForRequestId: 'other-request'
      }
      return next
    })
    await expect(actions.move(mixed)).resolves.toEqual({ status: 'moved', threadIds: ['first'] })
    const next = await store.getState()
    expect(next.threadProjectAssignments.other).toEqual(previous.threadProjectAssignments.other)
    expect(next.threadWritableRoots.other).toEqual(previous.threadWritableRoots.other)
    expect(next.threadProjectAssignments.first).toMatchObject({ ...destination, cwd: extra })
    expect(retire).toHaveBeenCalledExactlyOnceWith('first')
    expect(changed).toHaveBeenCalledExactlyOnceWith('move', ['first'], next)
  })
  it('expands access only after confirmation and keeps existing working directories after reload', async () => {
    const secondSource = join(directory, 'second')
    await mkdir(secondSource)
    const previous = await store.update((state) => {
      state.threadProjectAssignments.first = {
        projectKind: 'local',
        projectId: 'source',
        cwd: source,
        approvedForRequestId: 'first-request'
      }
      state.threadWritableRoots.first = [source, secondSource]
      return setLocalProjectSources(state, destination, [target, extra], extra)
    })
    const file = join(directory, 'projects.json')
    const disk = ProjectStore.onDisk(file)
    await disk.setState(previous)
    const operation = new ConversationActions({ ...options, store: disk })
    const pending = await operation.move(mixed)
    if (pending.status !== 'confirmation') throw new Error('missing confirmation')
    expect(pending.folders).toEqual([source, secondSource])
    expect(await disk.getState()).toEqual(previous)
    expect(retire).not.toHaveBeenCalled()
    expect(changed).not.toHaveBeenCalled()
    await expect(operation.move({ ...mixed, confirmation: pending.confirmation })).resolves.toEqual(
      { status: 'moved', threadIds: ['first'] }
    )

    const reopened = ProjectStore.onDisk(file)
    const state = await reopened.getState()
    const projects = new ProjectService({
      store: reopened,
      validateLocalRoot,
      validateRemoteRoot: vi.fn(),
      createProjectlessWorkspace: vi.fn()
    })
    const workspaceRoots = [target, extra, source, secondSource]
    for (const [id, cwd] of [
      ['other', target],
      ['first', extra]
    ]) {
      expect(approvedEnvironment(state, id, id + '-request')).toEqual({
        cwd,
        runtimeWorkspaceRoots: workspaceRoots
      })
      await expect(
        projects.resolveExistingThreadTarget({ conversationId: id })
      ).resolves.toMatchObject({ cwd, workspaceRoots })
    }
    await expect(
      projects.resolveNewThreadTarget({ selection: destination, prompt: 'new' })
    ).resolves.toMatchObject({ cwd: extra, workspaceRoots })
    expect(changed).toHaveBeenCalledExactlyOnceWith('move', ['first'], state)
  })
  it('skips an existing path project even for a legacy project id and a changed default', async () => {
    const previous = await store.update((state) => {
      state.workspaceRootOptions.push({
        root: target,
        hostId: 'local',
        addedAt: '',
        lastOpenedAt: '',
        writableRoots: [target, extra],
        defaultCwd: extra
      })
      state.threadProjectAssignments.other = {
        projectKind: 'local',
        projectId: 'path:' + target,
        path: target,
        cwd: target
      }
      return state
    })
    const update = vi.spyOn(store, 'update')
    await expect(actions.move({ threadIds: ['other'], projectId: target })).resolves.toEqual({
      status: 'moved',
      threadIds: []
    })
    expect(update).not.toHaveBeenCalled()
    expect(await store.getState()).toEqual(previous)
    expect(retire).not.toHaveBeenCalled()
    expect(changed).not.toHaveBeenCalled()
  })
  it('does not change access if a target conversation starts during confirmation', async () => {
    const pending = await actions.move(move)
    if (pending.status !== 'confirmation') throw new Error('missing confirmation')
    running.add('other')
    await expect(actions.move({ ...move, confirmation: pending.confirmation })).rejects.toThrow(
      '仍在运行'
    )
    expect((await store.getState()).localProjects.target.writableRoots).toEqual([target])
    expect(retire).not.toHaveBeenCalled()
    expect(changed).not.toHaveBeenCalled()
  })
  it('requires fresh confirmation after a change to target sources and rejects replaced paths', async () => {
    const pending = await actions.move(move)
    if (pending.status !== 'confirmation') throw new Error('missing confirmation')
    await store.update((state) =>
      setLocalProjectSources(
        state,
        { projectKind: 'local', projectId: 'target' },
        [target, extra],
        target
      )
    )
    const refreshed = await actions.move({ ...move, confirmation: pending.confirmation })
    if (refreshed.status !== 'confirmation') throw new Error('stale confirmation accepted')
    await rm(source, { recursive: true })
    await symlink(extra, source, 'junction')
    await expect(actions.move({ ...move, confirmation: refreshed.confirmation })).rejects.toThrow(
      '位置已变化'
    )
    expect((await store.getState()).threadProjectAssignments.first.cwd).toBe(source)
    expect(changed).not.toHaveBeenCalled()
  })
  it('allows a registered path already covering the source without a folder prompt', async () => {
    await store.update((state) => {
      state.workspaceRootOptions.push({
        root: target,
        hostId: 'local',
        addedAt: '',
        lastOpenedAt: '',
        writableRoots: [target, source]
      })
      return state
    })
    await expect(actions.move({ ...move, projectId: target })).resolves.toMatchObject({
      status: 'moved'
    })
    expect((await store.getState()).threadProjectAssignments.first).toMatchObject({
      cwd: target,
      path: target
    })
  })
  it('moves out of a project with only the current workspace and no extra authority', async () => {
    await actions.move({ ...move, projectId: null })
    const state = await store.getState()
    expect(state.threadProjectAssignments.first).toEqual({
      projectKind: 'projectless',
      cwd: source,
      workspaceRoot: source,
      outputDirectory: null
    })
    expect(state.threadWritableRoots.first).toEqual([source])
    expect(state.projectlessThreadIds).toEqual(['first'])
    expect(retire).not.toHaveBeenCalled()
    await expect(actions.move({ ...move, projectId: null })).resolves.toEqual({
      status: 'moved',
      threadIds: []
    })
    expect(changed).toHaveBeenCalledOnce()
  })
  it('leaves no saved transition or list broadcast after a failed project write', async () => {
    const original = await store.getState()
    const disk = ProjectStore.onDisk(join(directory, 'state.json'), {
      initialState: original,
      writeJsonAtomically: async () => {
        throw new Error('save failed')
      }
    })
    const operation = new ConversationActions({ ...options, store: disk })
    const pending = await operation.move(mixed)
    if (pending.status !== 'confirmation') throw new Error('missing confirmation')
    await expect(operation.move({ ...mixed, confirmation: pending.confirmation })).rejects.toThrow(
      'save failed'
    )
    expect(await disk.getState()).toEqual(original)
    expect(changed).not.toHaveBeenCalled()
  })
  it('shares the explicit directory change authorization with project editing', async () => {
    await withProjectEnvironmentChange(options, (check) =>
      store.update(async (before) => {
        const next = setLocalProjectSources(
          before,
          { projectKind: 'local', projectId: 'target' },
          [target, extra],
          target
        )
        await check(before, next)
        return next
      })
    )
    expect(approvedEnvironment(await store.getState(), 'other', 'other-request')).toEqual({
      cwd: target,
      runtimeWorkspaceRoots: [target, extra]
    })
    expect(retire).toHaveBeenCalledExactlyOnceWith('other')
  })
  it('reconfirms changed descendants, preserves data on native refusal, then clears only deleted rows', async () => {
    const prepare = async (confirmation?: string): Promise<string> => {
      const preview = await actions.delete({ threadId: 'first', confirmation })
      if (preview.status !== 'confirmation') throw new Error('missing confirmation')
      return preview.confirmation
    }
    const p = await prepare(randomUUID())
    childIds = ['child']
    const again = await prepare(p)
    expect(remove).not.toHaveBeenCalled()
    remove.mockRejectedValueOnce(new Error('native refusal'))
    await expect(actions.delete({ threadId: 'first', confirmation: again })).rejects.toThrow(
      'native refusal'
    )
    expect((await store.getState()).threadProjectAssignments.first).toBeDefined()
    const done = await actions.delete({ threadId: 'first', confirmation: await prepare() })
    expect(done).toEqual({ status: 'deleted', threadIds: ['first', 'child'] })
    expect(Object.keys((await store.getState()).threadProjectAssignments)).toEqual(['other'])
    expect(changed).toHaveBeenCalledOnce()
  })
  it('binds confirmation to the exact archive selection and publishes one deletion for the batch', async () => {
    for (const invalid of [[], ['../other']]) {
      expect(deleteConversationSchema.safeParse({ archivedThreadIds: invalid }).success).toBe(false)
    }
    expect(
      deleteConversationSchema.safeParse({ threadId: 'first', archivedThreadIds: ['other'] })
        .success
    ).toBe(false)
    const single = await actions.delete({ threadId: 'first' })
    if (single.status !== 'confirmation') throw new Error('missing confirmation')
    const archive = await actions.delete({
      archivedThreadIds: ['first'],
      confirmation: single.confirmation
    })
    if (archive.status !== 'confirmation') throw new Error('missing archive confirmation')
    const archivedThreadIds = ['first', 'other', 'first']
    const next = await actions.delete({ archivedThreadIds, confirmation: archive.confirmation })
    if (next.status !== 'confirmation') throw new Error('scope expanded')
    expect(remove).not.toHaveBeenCalled()
    await expect(
      actions.delete({ archivedThreadIds, confirmation: next.confirmation })
    ).resolves.toEqual({
      status: 'deleted',
      threadIds: ['first', 'other']
    })
    expect(remove.mock.calls).toEqual([
      ['first', 'archived'],
      ['other', 'archived']
    ])
    expect(changed).toHaveBeenCalledExactlyOnceWith('delete', ['first', 'other'], expect.anything())
  })
  it('publishes only committed deletions after a later archived thread becomes unavailable', async () => {
    const archivedThreadIds = ['first', 'other']
    const preview = await actions.delete({ archivedThreadIds })
    if (preview.status !== 'confirmation') throw new Error('missing confirmation')
    remove.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('already restored'))
    await expect(
      actions.delete({ archivedThreadIds, confirmation: preview.confirmation })
    ).rejects.toThrow('已删除 1 个聊天')
    expect(changed).toHaveBeenCalledExactlyOnceWith('delete', ['first'], expect.anything())
    expect(Object.keys((await store.getState()).threadProjectAssignments)).toEqual(['other'])
  })
  it('still notifies open windows after native deletion if local cleanup fails', async () => {
    const pending = await actions.delete({ threadId: 'first' })
    if (pending.status !== 'confirmation') throw new Error('missing confirmation')
    vi.spyOn(store, 'update').mockRejectedValueOnce(new Error('disk full'))
    await expect(
      actions.delete({ threadId: 'first', confirmation: pending.confirmation })
    ).rejects.toThrow('已永久删除')
    expect(changed).toHaveBeenCalledExactlyOnceWith('delete', ['first'], undefined)
    expect(remove).toHaveBeenCalledOnce()
  })
})

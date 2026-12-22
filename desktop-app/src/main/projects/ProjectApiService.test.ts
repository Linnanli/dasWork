import { describe, expect, it, vi } from 'vitest'

import { localProjectDetails } from '../../shared/projects/projectDetails'
import {
  projectCreateBlankPayloadSchema,
  projectCreateLocalPayloadSchema,
  projectEditLocalPayloadSchema
} from '../../shared/projects/projectSchemas'
import type { ProjectState } from '../../shared/projects/projectTypes'
import { ProjectApiService } from './ProjectApiService'
import { ProjectStore, createDefaultProjectState } from './ProjectStore'

describe('ProjectApiService', () => {
  it('asks for unknown folders only, rejects cancellation and deduplicates a retried create', async () => {
    const store = ProjectStore.inMemory()
    const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
    const api = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: path === '/alias' ? '/product' : path }),
      pickWorkspaceRoot: vi.fn(),
      confirmProjectSources: confirm
    })
    const request = {
      name: 'Product',
      sourceRoots: ['/product', '/design', '/alias'],
      defaultCwd: '/design',
      operationId: '4c1dbf20-e0b4-4e50-b70b-78090e19ef6b',
      icon: { emoji: '🧑‍🎨' }
    }
    await expect(api.createLocalProject(request)).rejects.toThrow('已取消')
    expect(await api.getState()).toEqual(createDefaultProjectState())
    const first = await api.createLocalProjectWithState(request)
    expect(first.project.writableRoots).toEqual(['/product', '/design'])
    expect(first.project.icon).toEqual(request.icon)
    expect(first.state.activeProjectSelection).toEqual({
      projectKind: 'local',
      projectId: first.project.id
    })
    expect(await api.createLocalProjectWithState(request)).toEqual(first)
    const second = await api.createLocalProject({
      name: request.name,
      sourceRoots: ['/product', '/assets']
    })
    expect(second.id).not.toBe(first.project.id)
    expect((await api.getState()).projectOrder).toEqual([first.project.id, second.id])
    expect(confirm.mock.calls).toEqual([
      [['/product', '/design']],
      [['/product', '/design']],
      [['/assets']]
    ])
    await expect(
      api.createLocalProject({ sourceRoots: ['/product'], defaultCwd: '/unknown' })
    ).rejects.toThrow('默认工作目录')
  })

  it('only holds source changes for the starting project until its last new thread is bound', async () => {
    const store = ProjectStore.inMemory()
    const api = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: path }),
      pickWorkspaceRoot: vi.fn()
    })
    const project = await api.createLocalProject({ sourceRoots: ['/repo', '/extra'] })
    const selection = { projectKind: 'local', projectId: project.id } as const
    const assignment = { ...selection, cwd: '/repo' }
    const first = await store.holdProjectSources(assignment, project.writableRoots)
    const second = await store.holdProjectSources(assignment, project.writableRoots)
    first()
    const other = await api.createLocalProject({ sourceRoots: ['/other'] })
    await api.removeProject({ projectKind: 'local', projectId: other.id })
    const expected = localProjectDetails(await api.getState(), selection)!
    const renamed = await api.editLocalProject({ ...expected, selection, expected, name: 'New' })
    const edit = {
      selection,
      expected: localProjectDetails(renamed, selection)!,
      name: 'New',
      defaultCwd: '/repo',
      sourceRoots: ['/repo']
    }
    await expect(api.editLocalProject(edit)).rejects.toThrow('会话正在启动')
    await expect(api.removeProject(selection)).rejects.toThrow('会话正在启动')
    second()
    await api.editLocalProject(edit)
    await expect(store.holdProjectSources(assignment, project.writableRoots)).rejects.toThrow(
      '项目来源已更改'
    )
  })

  it('updates existing conversation access in the same transaction and preserves the original cwd', async () => {
    const store = ProjectStore.inMemory()
    const check = vi
      .fn(async (before: ProjectState, next: ProjectState) => {
        expect(before.threadWritableRoots.chat).toEqual(['/product'])
        expect(next.threadWritableRoots.chat).toEqual(['/product', '/design'])
        const assignment = next.threadProjectAssignments.chat
        if (assignment.projectKind === 'local') assignment.approvedForRequestId = 'last'
        expect(before.threadProjectAssignments.chat).not.toHaveProperty('approvedForRequestId')
      })
      .mockRejectedValueOnce(new Error('运行中'))
    const api = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: path }),
      pickWorkspaceRoot: vi.fn(),
      withProjectEnvironmentChange: (work) => work(check)
    })
    const request = {
      sourceRoots: ['/product'],
      operationId: '4c1dbf20-e0b4-4e50-b70b-78090e19ef6b'
    }
    const created = await api.createLocalProject(request)
    const selection = { projectKind: 'local', projectId: created.id } as const
    const before = await store.update((state) => ({
      ...state,
      threadProjectAssignments: { chat: { ...selection, cwd: '/product' } },
      threadWritableRoots: { chat: ['/product'] }
    }))
    const edit = {
      selection,
      expected: localProjectDetails(before, selection)!,
      sourceRoots: ['/product', '/design'],
      defaultCwd: '/design',
      name: 'Website',
      icon: { emoji: '💻' }
    }
    await expect(api.editLocalProject(edit)).rejects.toThrow('运行中')
    expect(await api.getState()).toEqual(before)
    const updated = await api.editLocalProject(edit)
    expect(updated.threadProjectAssignments.chat).toEqual({
      ...selection,
      cwd: '/product',
      approvedForRequestId: 'last'
    })
    expect(updated.activeWorkspaceRoots).toEqual(edit.sourceRoots)
    expect(updated.projectWritableRoots[created.id]).toEqual(edit.sourceRoots)
    expect(await api.resolveProjectDirectory({ selection })).toBe('/design')
    await expect(api.resolveProjectDirectory({ selection, source: '/outside' })).rejects.toThrow(
      '不属于'
    )
    await expect(api.editLocalProject(edit)).rejects.toThrow('项目已更改')
    await expect(
      api.editLocalProject({
        ...edit,
        expected: localProjectDetails(updated, selection)!,
        sourceRoots: ['/design']
      })
    ).rejects.toThrow('会话仍在使用')
    expect(await api.getState()).toEqual(updated)
    const changed = await api.editLocalProject({
      ...edit,
      expected: localProjectDetails(updated, selection)!,
      defaultCwd: '/product'
    })
    expect(changed.threadProjectAssignments).toEqual(updated.threadProjectAssignments)
    expect(check).toHaveBeenCalledTimes(2)
    const removed = await api.removeProject(selection)
    expect(removed.threadWritableRoots.chat).toEqual(edit.sourceRoots)
    expect(removed.threadProjectAssignments).toEqual(updated.threadProjectAssignments)
    await expect(api.createLocalProject(request)).rejects.toThrow('标识已被使用')
  })

  it('does not accept a folder whose resolved target changes after the trust prompt', async () => {
    const store = ProjectStore.inMemory()
    let current = '/original'
    const api = new ProjectApiService({
      store,
      pickWorkspaceRoot: vi.fn(),
      validateLocalRoot: async () => ({ realPath: current }),
      confirmProjectSources: async () => {
        current = '/swapped'
        return true
      }
    })
    await expect(api.createLocalProject({ sourceRoots: ['/original'] })).rejects.toThrow(
      '位置已变化'
    )
    expect(await api.getState()).toEqual(createDefaultProjectState())
  })

  it('limits project icons and local edits to supported values at the IPC boundary', () => {
    const request = { name: 'Demo', operationId: '4c1dbf20-e0b4-4e50-b70b-78090e19ef6b' }
    expect(
      projectCreateBlankPayloadSchema.safeParse({ ...request, icon: { emoji: '🧑‍🎨' } }).success
    ).toBe(true)
    for (const icon of [
      { name: 'folder', color: 'url(foo)' },
      { emoji: '💻💻' },
      { emoji: 'hello' },
      { name: 'code', color: 'blue', emoji: '💻' }
    ]) {
      expect(
        projectCreateLocalPayloadSchema.safeParse({ ...request, sourceRoots: ['/repo'], icon })
          .success
      ).toBe(false)
    }
    const expected = { name: 'Demo', sourceRoots: ['/repo'], defaultCwd: '/repo' }
    const oldLabel = '长目录'.repeat(35) + ' '
    expect(
      projectEditLocalPayloadSchema.parse({
        ...expected,
        expected: { ...expected, name: oldLabel },
        selection: { projectKind: 'path', path: '/repo' }
      }).expected.name
    ).toBe(oldLabel)
    expect(
      projectEditLocalPayloadSchema.safeParse({
        ...expected,
        expected,
        selection: { projectKind: 'projectless' }
      }).success
    ).toBe(false)
  })

  it('creates, registers, and activates a blank project root', async () => {
    const store = ProjectStore.inMemory(createDefaultProjectState())
    const createBlankProjectRoot = vi.fn(async () => '/documents/New App')
    const service = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: path }),
      pickWorkspaceRoot: vi.fn(),
      createBlankProjectRoot
    })

    const result = await service.createBlankProject(
      'New App',
      '4c1dbf20-e0b4-4e50-b70b-78090e19ef6b'
    )

    expect(createBlankProjectRoot).toHaveBeenCalledWith(
      'New App',
      '4c1dbf20-e0b4-4e50-b70b-78090e19ef6b'
    )
    expect(result.option).toMatchObject({
      root: '/documents/New App',
      label: 'New App',
      hostId: 'local'
    })
    expect(result.state).toMatchObject({
      activeProjectSelection: {
        projectKind: 'path',
        path: '/documents/New App'
      }
    })
    await expect(store.getState()).resolves.toMatchObject({
      activeProjectSelection: {
        projectKind: 'path',
        path: '/documents/New App'
      },
      activeWorkspaceRoots: ['/documents/New App'],
      workspaceRootOptions: [
        {
          root: '/documents/New App',
          label: 'New App',
          hostId: 'local'
        }
      ]
    })
  })

  it('keeps the requested project name when only the directory name conflicts', async () => {
    const store = ProjectStore.inMemory(createDefaultProjectState())
    const service = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: path }),
      pickWorkspaceRoot: vi.fn(),
      createBlankProjectRoot: async () => '/documents/New App 2'
    })

    const result = await service.createBlankProject(
      'New App',
      '4c1dbf20-e0b4-4e50-b70b-78090e19ef6b'
    )

    expect(result.option).toMatchObject({
      root: '/documents/New App 2',
      label: 'New App'
    })
  })

  it('uses the suffixed directory name when both path and project name conflict', async () => {
    const store = ProjectStore.inMemory({
      ...createDefaultProjectState(),
      workspaceRootOptions: [
        {
          root: '/documents/New App',
          label: 'New App',
          hostId: 'local',
          addedAt: '2026-07-17T00:00:00.000Z',
          lastOpenedAt: '2026-07-17T00:00:00.000Z'
        }
      ]
    })
    const service = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: path }),
      pickWorkspaceRoot: vi.fn(),
      createBlankProjectRoot: async () => '/documents/New App 2'
    })

    const result = await service.createBlankProject(
      'New App',
      '4c1dbf20-e0b4-4e50-b70b-78090e19ef6b'
    )

    expect(result.option).toMatchObject({
      root: '/documents/New App 2',
      label: 'New App 2'
    })
  })

  it('reports the created path when registration fails', async () => {
    const store = ProjectStore.inMemory(createDefaultProjectState())
    vi.spyOn(store, 'update').mockRejectedValue(new Error('write failed'))
    const service = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: path }),
      pickWorkspaceRoot: vi.fn(),
      createBlankProjectRoot: async () => '/documents/Recover Me'
    })

    await expect(
      service.createBlankProject('Recover Me', '4c1dbf20-e0b4-4e50-b70b-78090e19ef6b')
    ).rejects.toThrow('/documents/Recover Me')
  })

  it('reuses a completed blank-project operation instead of creating another root', async () => {
    const store = ProjectStore.inMemory(createDefaultProjectState())
    const createBlankProjectRoot = vi.fn(async () => '/documents/New App')
    const service = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: path }),
      pickWorkspaceRoot: vi.fn(),
      createBlankProjectRoot
    })
    const operationId = '4c1dbf20-e0b4-4e50-b70b-78090e19ef6b'

    const first = await service.createBlankProject('New App', operationId)
    const retry = await service.createBlankProject('New App', operationId)

    expect(retry).toEqual(first)
    const latest = await service.renameProject({
      projectKind: 'path',
      path: first.option.root,
      label: 'Renamed'
    })
    const repeated = await service.createBlankProject('New App', operationId)
    expect(repeated.option.label).toBe('Renamed')
    expect(repeated.state).toEqual(latest)
    await service.removeProject({ projectKind: 'path', path: first.option.root })
    await expect(service.createBlankProject('New App', operationId)).rejects.toThrow('已移除')
    expect(createBlankProjectRoot).toHaveBeenCalledOnce()
  })

  it('leaves state unchanged when the folder picker is cancelled', async () => {
    const initialState = createDefaultProjectState()
    const store = ProjectStore.inMemory(initialState)
    const service = new ProjectApiService({
      store,
      validateLocalRoot: vi.fn(),
      pickWorkspaceRoot: async () => null
    })

    await expect(service.pickWorkspaceRoot()).resolves.toBeNull()
    await expect(store.getState()).resolves.toEqual(initialState)
  })

  it('creates and activates a local project from validated roots', async () => {
    const store = ProjectStore.inMemory(createDefaultProjectState())
    const service = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: `/real${path}` }),
      pickWorkspaceRoot: vi.fn()
    })

    const project = await service.createLocalProject({
      name: 'Desktop App',
      sourceRoots: ['/repo', '/repo/packages/api']
    })

    expect(project).toMatchObject({
      kind: 'local',
      name: 'Desktop App',
      writableRoots: ['/real/repo', '/real/repo/packages/api'],
      defaultCwd: '/real/repo'
    })
    await expect(store.getState()).resolves.toMatchObject({
      activeLocalProjectId: project.id,
      activeProjectSelection: { projectKind: 'local', projectId: project.id },
      activeWorkspaceRoots: ['/real/repo', '/real/repo/packages/api'],
      projectWritableRoots: {
        [project.id]: ['/real/repo', '/real/repo/packages/api']
      }
    })
  })

  it('allows UUID-backed local projects to share both name and source root', async () => {
    const store = ProjectStore.inMemory(createDefaultProjectState())
    const service = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: path }),
      pickWorkspaceRoot: vi.fn()
    })

    const first = await service.createLocalProject({
      name: 'Desktop App',
      sourceRoots: ['/repo']
    })
    const second = await service.createLocalProject({
      name: 'Desktop App',
      sourceRoots: ['/repo']
    })

    expect(second.id).not.toBe(first.id)
    expect(first).toMatchObject({ name: 'Desktop App', writableRoots: ['/repo'] })
    expect(second).toMatchObject({ name: 'Desktop App', writableRoots: ['/repo'] })
    await expect(store.getState()).resolves.toMatchObject({
      localProjects: {
        [first.id]: { name: 'Desktop App', writableRoots: ['/repo'] },
        [second.id]: { name: 'Desktop App', writableRoots: ['/repo'] }
      }
    })
  })

  it('rejects local project creation without source roots', async () => {
    const store = ProjectStore.inMemory(createDefaultProjectState())
    const service = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: `/real${path}` }),
      pickWorkspaceRoot: vi.fn()
    })

    await expect(
      service.createLocalProject({
        name: 'Empty',
        sourceRoots: []
      })
    ).rejects.toThrow('Local project requires at least one source root')
  })

  it('selects a registered path root through validation before storing it as active', async () => {
    const store = ProjectStore.inMemory({
      ...createDefaultProjectState(),
      workspaceRootOptions: [
        {
          root: '/real/repo',
          label: 'Repo',
          hostId: 'local',
          addedAt: '2026-06-29T00:00:00.000Z',
          lastOpenedAt: '2026-06-29T00:00:00.000Z'
        }
      ]
    })
    const service = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: `/real${path}` }),
      pickWorkspaceRoot: vi.fn()
    })

    await service.selectProject({ projectKind: 'path', path: '/repo' })

    await expect(store.getState()).resolves.toMatchObject({
      activeProjectSelection: { projectKind: 'path', path: '/real/repo' },
      activeWorkspaceRoots: ['/real/repo'],
      workspaceRootOptions: [
        {
          root: '/real/repo',
          hostId: 'local',
          label: 'Repo'
        }
      ]
    })
  })

  it('rejects unregistered path selections from renderer-owned calls', async () => {
    const store = ProjectStore.inMemory(createDefaultProjectState())
    const service = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: `/real${path}` }),
      pickWorkspaceRoot: vi.fn()
    })

    await expect(service.selectProject({ projectKind: 'path', path: '/repo' })).rejects.toThrow(
      'Workspace root is not registered'
    )
  })

  it('creates and activates a remote project', async () => {
    const store = ProjectStore.inMemory(createDefaultProjectState())
    const validateRemoteRoot = vi.fn(async () => undefined)
    const service = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: path }),
      validateRemoteRoot,
      pickWorkspaceRoot: vi.fn()
    })

    const project = await service.createRemoteProject({
      hostId: 'ssh-devbox',
      label: 'Staging API',
      remotePath: '/srv/staging-api'
    })

    expect(validateRemoteRoot).toHaveBeenCalledWith('ssh-devbox', '/srv/staging-api')
    expect(project).toMatchObject({
      kind: 'remote',
      hostId: 'ssh-devbox',
      label: 'Staging API',
      remotePath: '/srv/staging-api'
    })
    await expect(store.getState()).resolves.toMatchObject({
      activeRemoteProjectId: project.id,
      activeProjectSelection: {
        projectKind: 'remote',
        projectId: project.id,
        hostId: 'ssh-devbox'
      },
      activeWorkspaceRoots: ['/srv/staging-api']
    })
  })

  it('rejects relative remote project paths before host validation', async () => {
    const store = ProjectStore.inMemory(createDefaultProjectState())
    const validateRemoteRoot = vi.fn(async () => undefined)
    const service = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: path }),
      validateRemoteRoot,
      pickWorkspaceRoot: vi.fn()
    })

    await expect(
      service.createRemoteProject({
        hostId: 'ssh-devbox',
        label: 'Staging API',
        remotePath: '../srv/staging-api'
      })
    ).rejects.toThrow('must be an absolute POSIX path')
    expect(validateRemoteRoot).not.toHaveBeenCalled()
  })

  it('renames local, remote, and path project entries', async () => {
    const store = ProjectStore.inMemory({
      ...createDefaultProjectState(),
      localProjects: {
        local1: {
          id: 'local1',
          kind: 'local',
          name: 'Old Local',
          hostId: 'local',
          createdAt: '2026-06-29T00:00:00.000Z',
          updatedAt: '2026-06-29T00:00:00.000Z',
          writableRoots: ['/repo']
        }
      },
      remoteProjects: [
        {
          id: 'remote1',
          kind: 'remote',
          hostId: 'ssh-devbox',
          label: 'Old Remote',
          remotePath: '/srv/app',
          createdAt: '2026-06-29T00:00:00.000Z',
          updatedAt: '2026-06-29T00:00:00.000Z'
        }
      ],
      workspaceRootOptions: [
        {
          root: '/repo',
          label: 'Old Path',
          hostId: 'local',
          addedAt: '2026-06-29T00:00:00.000Z',
          lastOpenedAt: '2026-06-29T00:00:00.000Z'
        }
      ]
    })
    const service = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: path }),
      pickWorkspaceRoot: vi.fn()
    })

    await service.renameProject({ projectKind: 'local', projectId: 'local1', label: 'New Local' })
    await service.renameProject({
      projectKind: 'remote',
      projectId: 'remote1',
      label: 'New Remote'
    })
    await service.renameProject({ projectKind: 'path', path: '/repo', label: 'New Path' })

    await expect(store.getState()).resolves.toMatchObject({
      localProjects: {
        local1: { name: 'New Local' }
      },
      remoteProjects: [{ id: 'remote1', label: 'New Remote' }],
      workspaceRootOptions: [{ root: '/repo', label: 'New Path' }]
    })
  })

  it('removes selected projects and clears active selection', async () => {
    const store = ProjectStore.inMemory({
      ...createDefaultProjectState(),
      activeLocalProjectId: 'local1',
      activeProjectSelection: { projectKind: 'local', projectId: 'local1' },
      activeWorkspaceRoots: ['/repo'],
      localProjects: {
        local1: {
          id: 'local1',
          kind: 'local',
          name: 'Local',
          hostId: 'local',
          createdAt: '2026-06-29T00:00:00.000Z',
          updatedAt: '2026-06-29T00:00:00.000Z',
          writableRoots: ['/repo']
        }
      },
      projectOrder: ['local1'],
      pinnedProjectIds: ['local1'],
      projectWritableRoots: { local1: ['/repo'] }
    })
    const service = new ProjectApiService({
      store,
      validateLocalRoot: async (path) => ({ realPath: path }),
      pickWorkspaceRoot: vi.fn()
    })

    const state = await service.removeProject({ projectKind: 'local', projectId: 'local1' })

    expect(state.localProjects).toEqual({})
    expect(state.projectOrder).toEqual([])
    expect(state.pinnedProjectIds).toEqual([])
    expect(state.projectWritableRoots).toEqual({})
    expect(state.activeLocalProjectId).toBeUndefined()
    expect(state.activeProjectSelection).toBeUndefined()
    expect(state.activeWorkspaceRoots).toEqual([])
  })
})

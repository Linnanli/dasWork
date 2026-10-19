import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  EnterpriseWorkspaceSelectionService,
  type WorkspaceOwner
} from './EnterpriseWorkspaceSelection'

let root: string, directory: string, controller: AbortController, owner: WorkspaceOwner
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'daswork-workspace-unit-'))
  directory = join(root, 'chosen')
  await mkdir(directory)
  controller = new AbortController()
  owner = {
    enterpriseId: randomUUID(),
    subjectId: '42',
    sessionRef: randomUUID(),
    expiresAt: Date.now() + 60_000,
    signal: controller.signal
  }
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

it('returns only the canonical business descriptor and consumes the original selection once', async () => {
  const service = new EnterpriseWorkspaceSelectionService(async () => directory)
  const selection = (await service.select(owner, 'READ_ONLY', () => undefined))!
  expect(Object.keys(selection).sort()).toEqual(['id', 'mode', 'root'])
  expect(selection.mode).toBe('READ_ONLY')
  const binding = await service.take(selection.id, owner)
  expect(binding).toMatchObject({
    ...selection,
    sessionRef: owner.sessionRef,
    subjectId: owner.subjectId
  })
  await service.requireBinding(binding, owner)
  await expect(service.take(selection.id, owner)).rejects.toThrow('WORKSPACE_UNAVAILABLE')
})
it('canonicalizes an explicitly chosen alias before storing consent', async () => {
  const alias = join(root, 'alias')
  await symlink(directory, alias)
  const service = new EnterpriseWorkspaceSelectionService(async () => alias)
  const selection = (await service.select(owner, 'READ_WRITE', () => undefined))!
  expect(selection.root).not.toBe(alias)
  expect((await service.take(selection.id, owner)).mode).toBe('READ_WRITE')
})
it('rejects a root replaced by a directory or symlink, and never restores a consumed selection', async () => {
  for (const replacement of ['directory', 'symlink']) {
    const selected = join(root, replacement)
    await mkdir(selected)
    const service = new EnterpriseWorkspaceSelectionService(async () => selected)
    const choice = (await service.select(owner, 'READ_ONLY', () => undefined))!
    await rename(selected, selected + '-old')
    if (replacement === 'directory') await mkdir(selected)
    else await symlink(selected + '-old', selected)
    await expect(service.take(choice.id, owner)).rejects.toThrow('WORKSPACE_UNAVAILABLE')
    await expect(service.take(choice.id, owner)).rejects.toThrow('WORKSPACE_UNAVAILABLE')
  }
})
it('rechecks the bound directory identity and session before later use', async () => {
  const service = new EnterpriseWorkspaceSelectionService(async () => directory)
  const choice = (await service.select(owner, 'READ_ONLY', () => undefined))!
  const binding = await service.take(choice.id, owner)
  await expect(
    service.requireBinding(binding, { ...owner, sessionRef: randomUUID() })
  ).rejects.toThrow('WORKSPACE_UNAVAILABLE')
  await rename(directory, directory + '-old')
  await mkdir(directory)
  await expect(service.requireBinding(binding, owner)).rejects.toThrow('WORKSPACE_UNAVAILABLE')
})
it('rejects stale, aborted and different original owners', async () => {
  const service = new EnterpriseWorkspaceSelectionService(async () => directory)
  const choice = (await service.select(owner, 'READ_ONLY', () => undefined))!
  await expect(service.take(choice.id, { ...owner })).rejects.toThrow('WORKSPACE_UNAVAILABLE')
  controller.abort()
  await expect(service.take(choice.id, owner)).rejects.toThrow('WORKSPACE_UNAVAILABLE')
  const expired = { ...owner, signal: new AbortController().signal, expiresAt: Date.now() - 1 }
  const second = (await service.select(expired, 'READ_ONLY', () => undefined))!
  await expect(service.take(second.id, expired)).rejects.toThrow('WORKSPACE_UNAVAILABLE')
})
it('a new selection or cancellation invalidates the previous choice', async () => {
  const pick = vi.fn<() => Promise<string | null>>().mockResolvedValue(directory)
  const service = new EnterpriseWorkspaceSelectionService(pick)
  const first = (await service.select(owner, 'READ_ONLY', () => undefined))!
  const second = (await service.select(owner, 'READ_WRITE', () => undefined))!
  await expect(service.take(first.id, owner)).rejects.toThrow('WORKSPACE_UNAVAILABLE')
  pick.mockResolvedValueOnce(null)
  expect(await service.select(owner, 'READ_ONLY', () => undefined)).toBeNull()
  await expect(service.take(second.id, owner)).rejects.toThrow('WORKSPACE_UNAVAILABLE')
})
it('invalidates consent on session change and rejects non-directories', async () => {
  const service = new EnterpriseWorkspaceSelectionService(async () => directory)
  const choice = (await service.select(owner, 'READ_ONLY', () => undefined))!
  service.invalidate()
  await expect(service.take(choice.id, owner)).rejects.toThrow('WORKSPACE_UNAVAILABLE')
  const file = join(root, 'file')
  await writeFile(file, 'untouched')
  await expect(
    new EnterpriseWorkspaceSelectionService(async () => file).select(
      owner,
      'READ_ONLY',
      () => undefined
    )
  ).rejects.toThrow('WORKSPACE_UNAVAILABLE')
})
it('does not mint a selection after the session changes during the OS chooser', async () => {
  let finish!: (value: string) => void
  const service = new EnterpriseWorkspaceSelectionService(
    () =>
      new Promise((resolve) => {
        finish = resolve
      })
  )
  const current = (): void => {
    if (controller.signal.aborted) throw new Error('AUTH_CHANGED')
  }
  const selection = service.select(owner, 'READ_ONLY', current)
  await expect(service.select(owner, 'READ_ONLY', current)).rejects.toThrow('WORKSPACE_UNAVAILABLE')
  controller.abort()
  service.invalidate()
  finish(directory)
  await expect(selection).rejects.toThrow('WORKSPACE_UNAVAILABLE')
})

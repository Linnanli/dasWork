import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  PrimaryRuntimeActivePointer,
  parsePrimaryRuntimeActivePointer,
  sha256File,
  type PrimaryRuntimeActiveSelection,
  versionDirectoryForArchive
} from './PrimaryRuntimeActivePointer'

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })))
})

describe('PrimaryRuntimeActivePointer', () => {
  it('only exposes complete selections while swapping generations', async () => {
    const cacheRoot = await fixtureDirectory()
    const pointer = new PrimaryRuntimeActivePointer(cacheRoot)
    const first = await selection(cacheRoot, 'a')
    const next = await selection(cacheRoot, 'b')
    await pointer.activate(first.record, first.root)

    const readers = Array.from({ length: 8 }, async () => {
      for (let read = 0; read < 30; read += 1) {
        expect([first.root, next.root]).toContain(await pointer.resolveRoot())
      }
    })
    const writer = (async () => {
      for (let generation = 0; generation < 30; generation += 1) {
        const [current, previous] = generation % 2 === 0 ? [next, first] : [first, next]
        await pointer.activate(current.record, current.root, previous.record)
      }
    })()

    await Promise.all([...readers, writer])
    await expect(pointer.read()).resolves.toMatchObject({
      generation: 31,
      ...first.record,
      previous: next.record
    })
  })

  it('discards an interrupted pending write and preserves the published selection', async () => {
    const cacheRoot = await fixtureDirectory()
    const pointer = new PrimaryRuntimeActivePointer(cacheRoot)
    const first = await selection(cacheRoot, 'a')
    await pointer.activate(first.record, first.root)
    const published = await readFile(pointer.pointerPath, 'utf8')
    await writeFile(pointer.pendingPointerPath, '{"incomplete":true}')

    await pointer.recover()

    await expect(readFile(pointer.pointerPath, 'utf8')).resolves.toBe(published)
    await expect(readFile(pointer.pendingPointerPath, 'utf8')).rejects.toMatchObject({
      code: 'ENOENT'
    })
  })

  it.each([false, true])(
    'recovers a process exit after the pointer swap with a previous installation = %s',
    async (hasPrevious) => {
      const cacheRoot = await fixtureDirectory()
      const pointer = new PrimaryRuntimeActivePointer(cacheRoot)
      const first = await selection(cacheRoot, 'a')
      const next = await selection(cacheRoot, 'b')
      if (hasPrevious) await pointer.activate(first.record, first.root)
      const before = await pointer.read()
      await writeFile(
        pointer.pointerPath,
        JSON.stringify({
          schemaVersion: 1,
          generation: (before?.generation ?? 0) + 1,
          ...next.record,
          recoverTo: before
        })
      )
      await writeFile(pointer.pendingPointerPath, '{"incomplete":true}')

      const restarted = new PrimaryRuntimeActivePointer(cacheRoot)
      await expect(restarted.read()).resolves.toEqual(before)
      await restarted.recover()
      await expect(restarted.read()).resolves.toEqual(before)
      await expect(readFile(pointer.pendingPointerPath, 'utf8')).rejects.toMatchObject({
        code: 'ENOENT'
      })
      if (hasPrevious) {
        expect(
          parsePrimaryRuntimeActivePointer(await readFile(pointer.pointerPath, 'utf8'))
        ).toEqual(before)
      } else {
        await expect(readFile(pointer.pointerPath, 'utf8')).rejects.toMatchObject({
          code: 'ENOENT'
        })
      }
    }
  )

  it.each([false, true])(
    'rolls back a readback failure with a previous installation = %s',
    async (hasPrevious) => {
      const cacheRoot = await fixtureDirectory()
      const pointer = new PrimaryRuntimeActivePointer(cacheRoot)
      const first = await selection(cacheRoot, 'a')
      const next = await selection(cacheRoot, 'b')
      if (hasPrevious) await pointer.activate(first.record, first.root)
      await writeFile(join(next.root, 'runtime.json'), 'changed after diagnostics')

      await expect(
        pointer.activate(next.record, next.root, hasPrevious ? first.record : undefined)
      ).rejects.toThrow('different manifest')

      await expect(pointer.resolveRoot()).resolves.toBe(hasPrevious ? first.root : null)
      if (hasPrevious)
        await expect(pointer.read()).resolves.toMatchObject({ generation: 1, ...first.record })
    }
  )

  it('leaves the active pointer intact when it cannot create its pending file', async () => {
    const cacheRoot = await fixtureDirectory()
    const pointer = new PrimaryRuntimeActivePointer(cacheRoot)
    const first = await selection(cacheRoot, 'a')
    const next = await selection(cacheRoot, 'b')
    await pointer.activate(first.record, first.root)
    await mkdir(pointer.pendingPointerPath)

    await expect(pointer.activate(next.record, next.root, first.record)).rejects.toMatchObject({
      code: 'EEXIST'
    })
    await expect(pointer.resolveRoot()).resolves.toBe(first.root)
  })

  it('rejects malformed and escaping selections', async () => {
    expect(() => parsePrimaryRuntimeActivePointer('{"schemaVersion":1}')).toThrow()
    const first = await selection(await fixtureDirectory(), 'a')
    expect(() =>
      parsePrimaryRuntimeActivePointer(
        JSON.stringify({
          schemaVersion: 1,
          generation: 1,
          ...first.record,
          directory: '../outside'
        })
      )
    ).toThrow('does not match its archive digest')
  })
})

async function selection(
  cacheRoot: string,
  digestCharacter: string
): Promise<{ record: PrimaryRuntimeActiveSelection; root: string }> {
  const archiveSha256 = digestCharacter.repeat(64)
  const directory = versionDirectoryForArchive(archiveSha256)
  const root = join(cacheRoot, directory)
  await mkdir(root, { recursive: true })
  const manifestPath = join(root, 'runtime.json')
  await writeFile(manifestPath, JSON.stringify({ bundleVersion: digestCharacter }))
  return {
    root,
    record: {
      version: digestCharacter,
      archiveSha256,
      manifestSha256: await sha256File(manifestPath),
      directory
    }
  }
}

async function fixtureDirectory(): Promise<string> {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'primary-runtime-pointer-')))
  directories.push(directory)
  return directory
}

import { createHash } from 'node:crypto'
import { lstat, mkdir, open, readFile, realpath, rename, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { z } from 'zod'

class InvalidSelectionDirectory extends Error {}

const digest = z.string().regex(/^[a-f0-9]{64}$/u)
const selectionFields = {
  version: z.string().min(1),
  archiveSha256: digest,
  manifestSha256: digest,
  directory: z.string()
}
const selection = z.object(selectionFields).strict()
const pointerSchema = z.object({
  schemaVersion: z.literal(1),
  generation: z.number().int().positive(),
  ...selectionFields,
  previous: selection.optional()
}).strict()

export type PrimaryRuntimeActiveSelection = z.infer<typeof selection>
export type PrimaryRuntimeActivePointerRecord = z.infer<typeof pointerSchema>

export class PrimaryRuntimeActivePointer {
  constructor(readonly cacheRoot: string) {}

  get pointerPath(): string {
    return join(this.cacheRoot, 'active.json')
  }

  get pendingPointerPath(): string {
    return join(this.cacheRoot, 'active.json.next')
  }

  get versionsRoot(): string {
    return join(this.cacheRoot, 'versions')
  }

  async read(): Promise<PrimaryRuntimeActivePointerRecord | null> {
    try {
      return parsePrimaryRuntimeActivePointer(await readFile(this.pointerPath, 'utf8'))
    } catch (error) {
      if (isMissing(error) || error instanceof SyntaxError || error instanceof z.ZodError ||
          error instanceof InvalidSelectionDirectory) return null
      throw error
    }
  }

  async resolveRoot(): Promise<string | null> {
    const current = await this.read()
    return current ? this.resolveDirectory(current.directory) : null
  }

  async resolveDirectory(directory: string): Promise<string> {
    if (!/^versions\/[a-f0-9]{64}(?:\.[a-f0-9-]{36})?$/u.test(directory)) {
      throw new Error('Primary Runtime active pointer contains an unsafe version directory.')
    }
    const root = await realpath(this.versionsRoot)
    const path = join(root, basename(directory))
    if (!(await lstat(path)).isDirectory() || (await realpath(path)) !== path) {
      throw new Error('Primary Runtime active pointer does not reference an immutable version directory.')
    }
    return path
  }

  /** Called by the serialized installer after the candidate has passed diagnostics. */
  async activate(
    current: PrimaryRuntimeActiveSelection,
    expectedRoot: string,
    previous?: PrimaryRuntimeActiveSelection
  ): Promise<string> {
    const before = await this.read()
    const next = pointerSchema.parse({
      schemaVersion: 1,
      generation: (before?.generation ?? 0) + 1,
      ...selectVersion(current),
      ...(previous ? { previous: selection.parse(selectVersion(previous)) } : {})
    })
    assertSelectionDirectory(next)
    if (next.previous) assertSelectionDirectory(next.previous)

    await this.writeAtomically(next)
    try {
      const readback = await this.read()
      if (!readback || readback.generation !== next.generation || !sameSelection(readback, current) ||
          !sameSelection(readback.previous, next.previous)) {
        throw new Error('Primary Runtime active pointer readback disagrees with the selected version.')
      }
      const root = await this.resolveDirectory(readback.directory)
      if (root !== expectedRoot || (await sha256File(join(root, 'runtime.json'))) !== current.manifestSha256) {
        throw new Error('Primary Runtime active pointer readback found a different manifest.')
      }
      return root
    } catch (error) {
      try {
        if (before) await this.writeAtomically(before)
        else await rm(this.pointerPath, { force: true })
      } catch (restoreError) {
        throw new Error('Primary Runtime active pointer could not restore the previous version.', {
          cause: new AggregateError([error, restoreError])
        })
      }
      throw error
    }
  }

  async recover(): Promise<void> {
    await rm(this.pendingPointerPath, { force: true })
  }

  private async writeAtomically(pointer: PrimaryRuntimeActivePointerRecord): Promise<void> {
    await mkdir(this.cacheRoot, { recursive: true })
    try {
      const handle = await open(this.pendingPointerPath, 'wx', 0o600)
      try {
        await handle.writeFile(`${JSON.stringify(pointer)}\n`, 'utf8')
        await handle.sync()
      } finally {
        await handle.close()
      }
      await rename(this.pendingPointerPath, this.pointerPath)
    } catch (error) {
      await this.recover().catch(() => undefined)
      throw error
    }
  }
}

export function selectVersion(record: PrimaryRuntimeActiveSelection): PrimaryRuntimeActiveSelection {
  const { version, directory, archiveSha256, manifestSha256 } = record
  return { version, directory, archiveSha256, manifestSha256 }
}

export function parsePrimaryRuntimeActivePointer(input: string): PrimaryRuntimeActivePointerRecord {
  const pointer = pointerSchema.parse(JSON.parse(input))
  assertSelectionDirectory(pointer)
  if (pointer.previous) assertSelectionDirectory(pointer.previous)
  return pointer
}

export function versionDirectoryForArchive(archiveSha256: string): string {
  return `versions/${digest.parse(archiveSha256)}`
}

function assertSelectionDirectory(record: PrimaryRuntimeActiveSelection): void {
  const base = versionDirectoryForArchive(record.archiveSha256)
  if (record.directory !== base &&
      (!record.directory.startsWith(`${base}.`) ||
       !/^[a-f0-9-]{36}$/u.test(record.directory.slice(base.length + 1)))) {
    throw new InvalidSelectionDirectory('Primary Runtime active pointer directory does not match its archive digest.')
  }
}

function sameSelection(
  left: PrimaryRuntimeActiveSelection | undefined,
  right: PrimaryRuntimeActiveSelection | undefined
): boolean {
  if (!left || !right) return left === right
  return left.version === right.version && left.directory === right.directory &&
    left.archiveSha256 === right.archiveSha256 && left.manifestSha256 === right.manifestSha256
}

export async function sha256File(path: string): Promise<string> {
  return createHash('sha256').update(await readFile(path)).digest('hex')
}

function isMissing(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
}

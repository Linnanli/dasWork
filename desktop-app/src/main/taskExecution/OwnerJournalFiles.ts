import { constants } from 'node:fs'
import { lstat, mkdir, open, rename, rmdir, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { SecretStorage } from '../auth/SessionStore'

const envelope = z
  .object({
    schemaVersion: z.literal(1),
    encrypted: z
      .string()
      .min(1)
      .max(4 * 1024 * 1024)
      .regex(/^[A-Za-z0-9+/]+=*$/)
  })
  .strict()
const pageBytes = 4 * 1024 * 1024
const chunkCharacters = 256 * 1024
const partsSchema = z
  .object({
    profile: z.literal('MAIN_OWNER_VALUE_PARTS_V2'),
    revision: z.string().uuid(),
    count: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    characters: z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
  })
  .strict()
  .refine((value) => Math.ceil(value.characters / chunkCharacters) === value.count)
const chunkSchema = z
  .object({
    revision: z.string().uuid(),
    index: z.number().int().nonnegative(),
    content: z.string().min(1).max(chunkCharacters)
  })
  .strict()

/** Private encrypted pages of the existing owner journal; never exposed as a general file API. */
export class OwnerJournalFiles {
  constructor(
    private readonly root: string,
    private readonly secrets: SecretStorage,
    private readonly platform: NodeJS.Platform
  ) {}

  private async path(relative: string, create: boolean): Promise<string> {
    const parts = relative.split('/')
    if (parts.some((part) => !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(part)))
      throw new Error('Invalid owner journal page')
    let directory = this.root
    for (const part of parts.slice(0, -1)) {
      directory = join(directory, part)
      if (create)
        await mkdir(directory, { mode: 0o700 }).catch((error) => {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
        })
      const info = await lstat(directory)
      if (
        !info.isDirectory() ||
        info.isSymbolicLink() ||
        (this.platform !== 'win32' && (info.mode & 0o077) !== 0)
      )
        throw new Error('Private owner journal directory unavailable')
    }
    return join(directory, parts.at(-1)!)
  }

  private async readPage(relative: string): Promise<unknown | undefined> {
    let path: string, info
    try {
      path = await this.path(relative, false)
      info = await lstat(path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      info.size > pageBytes ||
      (this.platform !== 'win32' && (info.mode & 0o077) !== 0)
    )
      throw new Error('Owner journal page unavailable')
    const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      const opened = await file.stat()
      if (
        !opened.isFile() ||
        opened.ino !== info.ino ||
        opened.dev !== info.dev ||
        opened.size > pageBytes ||
        (this.platform !== 'win32' && (opened.mode & 0o077) !== 0)
      )
        throw new Error('Owner journal page changed while opening')
      const value = envelope.parse(JSON.parse(await file.readFile('utf8')))
      return JSON.parse(this.secrets.decryptString(Buffer.from(value.encrypted, 'base64')))
    } finally {
      await file.close()
    }
  }

  async read(relative: string): Promise<unknown | undefined> {
    const value = await this.readPage(relative)
    const parts = partsSchema.safeParse(value)
    if (!parts.success) return value
    const chunks: string[] = []
    for (let index = 0; index < parts.data.count; index++) {
      const chunk = chunkSchema.parse(
        await this.readPage(`${relative}.parts/${parts.data.revision}/${index}.json`)
      )
      if (
        chunk.revision !== parts.data.revision ||
        chunk.index !== index ||
        chunk.content.length !==
          Math.min(chunkCharacters, parts.data.characters - index * chunkCharacters)
      )
        throw new Error('Owner journal original partition differs')
      chunks.push(chunk.content)
    }
    return JSON.parse(chunks.join(''))
  }

  async write(relative: string, value: unknown): Promise<void> {
    const serialized = JSON.stringify(value)
    if (serialized.length <= chunkCharacters) return this.writePage(relative, value)
    // Only the final small pointer is published. A crash leaves the previous value readable;
    // orphan parts grant no operation rights and never replace its original result.
    const revision = randomUUID(),
      count = Math.ceil(serialized.length / chunkCharacters)
    for (let index = 0; index < count; index++)
      await this.writePage(`${relative}.parts/${revision}/${index}.json`, {
        revision,
        index,
        content: serialized.slice(index * chunkCharacters, (index + 1) * chunkCharacters)
      })
    await this.writePage(
      relative,
      partsSchema.parse({
        profile: 'MAIN_OWNER_VALUE_PARTS_V2',
        revision,
        count,
        characters: serialized.length
      })
    )
  }

  private async writePage(relative: string, value: unknown): Promise<void> {
    const destination = await this.path(relative, true),
      directory = dirname(destination)
    const content =
      JSON.stringify(
        envelope.parse({
          schemaVersion: 1,
          encrypted: this.secrets.encryptString(JSON.stringify(value)).toString('base64')
        })
      ) + '\n'
    if (Buffer.byteLength(content) > pageBytes)
      throw new Error('Owner journal active page capacity exceeded')
    const temporary = join(directory, `.${randomUUID()}.owners.tmp`)
    try {
      const file = await open(temporary, 'wx', 0o600)
      try {
        await file.writeFile(content)
        await file.sync()
      } finally {
        await file.close()
      }
      await rename(temporary, destination)
      if (this.platform !== 'win32') {
        const parent = await open(directory, constants.O_RDONLY)
        try {
          await parent.sync()
        } finally {
          await parent.close()
        }
      }
    } finally {
      await unlink(temporary).catch((error) => {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
          console.warn('[owner-journal] TEMPORARY_CLEANUP_FAILED')
      })
    }
  }

  async remove(relative: string): Promise<void> {
    try {
      const parts = partsSchema.safeParse(await this.readPage(relative))
      await unlink(await this.path(relative, false))
      if (parts.success) {
        const directory = `${relative}.parts/${parts.data.revision}`
        for (let index = 0; index < parts.data.count; index++)
          await unlink(await this.path(`${directory}/${index}.json`, false))
        await rmdir(dirname(await this.path(`${directory}/0.json`, false)))
        await rmdir(dirname(await this.path(`${relative}.parts/placeholder.json`, false)))
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        console.warn('[owner-journal] OBSOLETE_PAGE_CLEANUP_FAILED')
    }
  }
}

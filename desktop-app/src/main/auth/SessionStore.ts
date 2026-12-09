import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  enterpriseUserSchema,
  type EnterpriseErrorCode,
  enterpriseMessages
} from '../../shared/enterpriseAuthApi'

export class AuthError extends Error {
  constructor(readonly code: EnterpriseErrorCode) {
    super(enterpriseMessages[code])
    this.name = 'AuthError'
  }
}
const credentialStatus = {
  contract: z.literal('LITELLM_SESSION_V1'),
  expiresAt: z.string().datetime({ offset: true }).nullable(),
  reasonCode: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]{0,79}$/)
    .nullable()
    .optional()
}
export const privateModelCredentialSchema = z.discriminatedUnion('state', [
  z
    .object({
      ...credentialStatus,
      state: z.literal('READY'),
      expiresAt: z.string().datetime({ offset: true }),
      key: z.string().regex(/^sk-[A-Za-z0-9_-]{16,256}$/)
    })
    .strict(),
  z.object({ ...credentialStatus, state: z.literal('PENDING') }).strict(),
  z.object({ ...credentialStatus, state: z.literal('UNAVAILABLE') }).strict(),
  z.object({ ...credentialStatus, state: z.literal('EXPIRED') }).strict()
])
export type PrivateModelCredential = z.infer<typeof privateModelCredentialSchema>
export const privateSessionSchema = z
  .object({
    baseUrl: z.string().url().max(2048),
    token: z
      .string()
      .min(1)
      .max(4096)
      .regex(/^[A-Za-z0-9._~+/-]+=*$/),
    sessionRef: z.string().uuid(),
    enterpriseId: z.string().uuid(),
    user: enterpriseUserSchema,
    purpose: z.enum(['NORMAL', 'PASSWORD_CHANGE']),
    expiresAt: z.string().datetime({ offset: true }),
    modelCredential: privateModelCredentialSchema.optional()
  })
  .strict()
export type PrivateSession = z.infer<typeof privateSessionSchema>
export type PendingLogout = Pick<PrivateSession, 'baseUrl' | 'token'>
export type SessionDocument = {
  active: PrivateSession | null
  pendingLogout: PendingLogout[]
  siteBaseUrl?: string
  runState?: 'OPEN' | 'CLEAN'
}
const documentSchema = z
  .object({
    active: privateSessionSchema.nullable(),
    pendingLogout: z.array(privateSessionSchema.pick({ baseUrl: true, token: true })).max(32),
    siteBaseUrl: z.string().url().max(2048).optional(),
    // A legacy document has no acknowledged clean exit and must be retired by Main.
    runState: z.enum(['OPEN', 'CLEAN']).optional()
  })
  .strict()
  .refine(
    (document) => document.active?.purpose !== 'PASSWORD_CHANGE' || !document.active.modelCredential
  )
const encryptedSchema = z
  .object({
    version: z.literal(1),
    encrypted: z
      .string()
      .min(1)
      .max(1024 * 1024)
      .regex(/^[A-Za-z0-9+/]+=*$/)
  })
  .strict()
export type SecretStorage = {
  isEncryptionAvailable(): boolean
  encryptString(value: string): Buffer
  decryptString(value: Buffer): string
  getSelectedStorageBackend?(): string
}

/** Only Main can open this encrypted document. Pending logout is never an active credential. */
export class SessionStore {
  constructor(
    private readonly root: string,
    private readonly secrets: SecretStorage,
    private readonly platform: NodeJS.Platform = process.platform
  ) {}

  requireEncryption(): void {
    if (
      !this.secrets.isEncryptionAvailable() ||
      (this.platform === 'linux' &&
        !['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(
          this.secrets.getSelectedStorageBackend?.() ?? 'unknown'
        ))
    )
      throw new AuthError('SECURE_STORAGE_UNAVAILABLE')
  }

  private async directory(): Promise<string> {
    const root = await realpath(this.root)
    const path = join(root, 'enterprise')
    await mkdir(path, { recursive: true, mode: 0o700 })
    const info = await lstat(path)
    if (
      !info.isDirectory() ||
      info.isSymbolicLink() ||
      (this.platform !== 'win32' && (info.mode & 0o077) !== 0)
    )
      throw new AuthError('SESSION_STORAGE_UNAVAILABLE')
    return path
  }

  async read(): Promise<SessionDocument> {
    this.requireEncryption()
    try {
      const path = join(await this.directory(), 'session.json')
      let info
      try {
        info = await lstat(path)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT')
          return { active: null, pendingLogout: [] }
        throw error
      }
      if (
        !info.isFile() ||
        info.isSymbolicLink() ||
        info.size > 1024 * 1024 ||
        (this.platform !== 'win32' && (info.mode & 0o077) !== 0)
      )
        throw new Error('invalid session file')
      const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
      let content: string
      try {
        const opened = await file.stat()
        if (
          !opened.isFile() ||
          opened.size > 1024 * 1024 ||
          (this.platform !== 'win32' && (opened.mode & 0o077) !== 0)
        )
          throw new Error('invalid open session file')
        content = await file.readFile('utf8')
      } finally {
        await file.close()
      }
      const stored = encryptedSchema.parse(JSON.parse(content))
      return documentSchema.parse(
        JSON.parse(this.secrets.decryptString(Buffer.from(stored.encrypted, 'base64')))
      )
    } catch {
      throw new AuthError('SESSION_STORAGE_UNAVAILABLE')
    }
  }

  async write(document: SessionDocument): Promise<void> {
    this.requireEncryption()
    let temporary: string | undefined
    try {
      const directory = await this.directory(),
        destination = join(directory, 'session.json')
      try {
        if ((await lstat(destination)).isSymbolicLink()) throw new Error('linked session file')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      const encrypted = this.secrets
        .encryptString(JSON.stringify(documentSchema.parse(document)))
        .toString('base64')
      temporary = join(directory, `.${randomUUID()}.tmp`)
      const file = await open(temporary, 'wx', 0o600)
      try {
        await file.writeFile(JSON.stringify({ version: 1, encrypted }) + '\n')
        await file.sync()
      } finally {
        await file.close()
      }
      await rename(temporary, destination)
      temporary = undefined
      if (this.platform !== 'win32') {
        const parent = await open(directory, constants.O_RDONLY)
        try {
          await parent.sync()
        } finally {
          await parent.close()
        }
      }
    } catch {
      throw new AuthError('SESSION_STORAGE_UNAVAILABLE')
    } finally {
      if (temporary) await unlink(temporary).catch(() => undefined)
    }
  }
}

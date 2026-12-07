import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'

import { z } from 'zod'

const trustRecordSchema = z
  .object({
    sequence: z.number().int().positive(),
    payloadHash: z.string().regex(/^[a-f0-9]{64}$/u),
    keyId: z.string().min(1),
    keySha256: z.string().regex(/^[a-f0-9]{64}$/u),
    acceptedAt: z.string().datetime({ offset: true }),
    origin: z.string().url(),
    channel: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/u)
  })
  .strict()

const trustStateSchema = z
  .object({ schemaVersion: z.literal(1), manifest: trustRecordSchema })
  .strict()

const previousTrustStateSchema = z
  .object({
    schemaVersion: z.literal(1),
    records: z
      .object({
        manifest: trustRecordSchema
          .omit({ keySha256: true })
          .extend({ role: z.literal('manifest') })
      })
      .passthrough()
  })
  .strict()

export type PrimaryRuntimeTrustRecord = z.infer<typeof trustRecordSchema>
type StoredManifestTrust = Omit<PrimaryRuntimeTrustRecord, 'keySha256'> & { keySha256?: string }

export type PrimaryRuntimeTrustStateStore = {
  accept(record: PrimaryRuntimeTrustRecord): Promise<void>
}

export class FilePrimaryRuntimeTrustStateStore implements PrimaryRuntimeTrustStateStore {
  private acceptanceTail: Promise<void> = Promise.resolve()

  constructor(private readonly statePath: string) {}

  async read(): Promise<StoredManifestTrust | undefined> {
    try {
      const state: unknown = JSON.parse(await readFile(this.statePath, 'utf8'))
      const current = trustStateSchema.safeParse(state)
      if (current.success) return current.data.manifest
      // Preserve the manifest floor from the previous on-disk format. The
      // first accepted higher sequence overwrites it with a key fingerprint.
      const { sequence, payloadHash, keyId, acceptedAt, origin, channel } =
        previousTrustStateSchema.parse(state).records.manifest
      return { sequence, payloadHash, keyId, acceptedAt, origin, channel }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  }

  accept(record: PrimaryRuntimeTrustRecord): Promise<void> {
    const next = trustRecordSchema.parse(record)
    const acceptance = this.acceptanceTail.then(() => this.persist(next))
    this.acceptanceTail = acceptance.catch(() => undefined)
    return acceptance
  }

  private async persist(record: PrimaryRuntimeTrustRecord): Promise<void> {
    const existing = await this.read()
    if (existing) {
      assertMonotonicAcceptance(existing, record)
      if (existing.sequence === record.sequence) return
    }

    await mkdir(dirname(this.statePath), { recursive: true })
    const temporaryPath = `${this.statePath}.next-${randomUUID()}`
    try {
      const handle = await open(temporaryPath, 'wx', 0o600)
      try {
        await handle.writeFile(
          `${JSON.stringify({ schemaVersion: 1, manifest: record })}\n`,
          'utf8'
        )
        await handle.sync()
      } finally {
        await handle.close()
      }
      await rename(temporaryPath, this.statePath)
    } finally {
      await rm(temporaryPath, { force: true }).catch(() => undefined)
    }
  }
}

export function assertMonotonicAcceptance(
  existing: StoredManifestTrust,
  candidate: PrimaryRuntimeTrustRecord
): void {
  if (existing.channel !== candidate.channel || existing.origin !== candidate.origin) {
    throw new Error('Primary Runtime manifest origin or channel changed unexpectedly.')
  }
  if (candidate.sequence < existing.sequence) {
    throw new Error('Primary Runtime manifest sequence has rolled back.')
  }
  if (candidate.sequence === existing.sequence && !existing.keySha256) {
    throw new Error(
      'Primary Runtime manifest requires a higher sequence to upgrade its trust state.'
    )
  }
  if (
    candidate.sequence === existing.sequence &&
    (candidate.payloadHash !== existing.payloadHash ||
      candidate.keyId !== existing.keyId ||
      candidate.keySha256 !== existing.keySha256)
  ) {
    throw new Error('Primary Runtime manifest equivocation was detected.')
  }
}

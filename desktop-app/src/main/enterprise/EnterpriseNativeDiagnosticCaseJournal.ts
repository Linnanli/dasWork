import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { EnterpriseSessionStore, type EnterpriseSecretStorage } from './EnterpriseSessionStore'
import {
  nativeDiagnosticCallCaseSchema,
  nativeDiagnosticCaseConfirmationSchema,
  type NativeDiagnosticCaseConfirmation
} from './EnterpriseNativeDiagnosticCaseProof'
import {
  nativeDiagnosticHoldSchema,
  type NativeDiagnosticHold
} from './EnterpriseNativeDiagnosticHoldProof'

const uuid = z
  .string()
  .uuid()
  .refine((value) => value === value.toLowerCase())
const nativeId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const originalSchema = z
  .object({
    operationId: uuid,
    caseId: nativeDiagnosticCallCaseSchema,
    nativeThreadId: nativeId,
    serviceId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
    gatewayId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
    authenticatedKeyFingerprint: hash,
    executionInstanceId: uuid,
    sessionRef: uuid,
    expiresAt: z.string().datetime()
  })
  .strict()
export type NativeDiagnosticCaseOriginal = z.infer<typeof originalSchema>
const entrySchema = originalSchema
  .extend({
    nativeTurnId: nativeId.nullable(),
    state: z.enum(['RESERVED', 'STARTED', 'HELD', 'SIGNED', 'CONFIRMED', 'UNKNOWN']),
    hold: nativeDiagnosticHoldSchema.nullable(),
    signatureHash: hash.nullable(),
    receipt: nativeDiagnosticCaseConfirmationSchema.nullable()
  })
  .strict()
  .superRefine((entry, ctx) => {
    if (
      (entry.state === 'RESERVED' && (entry.nativeTurnId !== null || entry.hold !== null)) ||
      (entry.state !== 'RESERVED' && entry.nativeTurnId === null && entry.state !== 'UNKNOWN') ||
      (['HELD', 'SIGNED', 'CONFIRMED'].includes(entry.state) && entry.hold === null) ||
      (['SIGNED', 'CONFIRMED'].includes(entry.state) && entry.signatureHash === null) ||
      (entry.state === 'CONFIRMED' && entry.receipt === null) ||
      (entry.receipt !== null && (entry.hold === null || entry.signatureHash === null)) ||
      (entry.hold !== null &&
        (entry.hold.operationId !== entry.operationId ||
          entry.hold.nativeThreadId !== entry.nativeThreadId ||
          entry.hold.nativeTurnId !== entry.nativeTurnId ||
          entry.hold.serviceId !== entry.serviceId ||
          entry.hold.gatewayId !== entry.gatewayId ||
          entry.hold.authenticatedKeyFingerprint !== entry.authenticatedKeyFingerprint ||
          Date.parse(entry.hold.expiresAt) > Date.parse(entry.expiresAt))) ||
      (entry.receipt !== null &&
        (entry.receipt.operationId !== entry.operationId ||
          entry.receipt.caseId !== entry.caseId ||
          entry.receipt.holdId !== entry.hold?.id ||
          entry.receipt.executionInstanceId !== entry.executionInstanceId ||
          entry.receipt.signatureHash !== entry.signatureHash))
    )
      ctx.addIssue({ code: 'custom', message: 'Diagnostic case differs from original Main turn' })
  })
export type NativeDiagnosticCaseEntry = z.infer<typeof entrySchema>
const documentSchema = z
  .object({ schemaVersion: z.literal(1), cases: z.array(entrySchema).max(256) })
  .strict()
  .superRefine((document, ctx) => {
    const owners = document.cases.map((entry) => `${entry.operationId}/${entry.caseId}`)
    const turns = document.cases.flatMap((entry) =>
      entry.nativeTurnId === null
        ? []
        : [`${entry.operationId}/${entry.nativeThreadId}/${entry.nativeTurnId}`]
    )
    const holds = document.cases.flatMap((entry) => (entry.hold ? [entry.hold.id] : []))
    if (
      new Set(owners).size !== owners.length ||
      new Set(turns).size !== turns.length ||
      new Set(holds).size !== holds.length
    )
      ctx.addIssue({ code: 'custom', message: 'Diagnostic case identities must be unique' })
  })
const encryptedSchema = z
  .object({
    schemaVersion: z.literal(1),
    encrypted: z
      .string()
      .min(1)
      .max(1024 * 1024)
      .regex(/^[A-Za-z0-9+/]+=*$/)
  })
  .strict()
const marker = 'MAIN_NATIVE_DIAGNOSTIC_JOURNAL_V1\n'

/** Encrypted Main-only original case journal. Its records never permit model dispatch. */
export class EnterpriseNativeDiagnosticCaseJournal {
  // Recovery may construct another journal in the same Main process. Serialize the whole
  // load/change/save cycle by canonical root so two instances cannot lose each other's cases.
  private static readonly queues = new Map<string, Promise<void>>()
  constructor(
    private readonly root: string,
    private readonly secrets: EnterpriseSecretStorage,
    private readonly platform: NodeJS.Platform = process.platform
  ) {}

  read(operationId: string, caseId: string): Promise<NativeDiagnosticCaseEntry | null> {
    uuid.parse(operationId)
    nativeDiagnosticCallCaseSchema.parse(caseId)
    return this.serial(async () => {
      const entry = (await this.load()).cases.find(
        (value) => value.operationId === operationId && value.caseId === caseId
      )
      return entry ? structuredClone(entry) : null
    })
  }
  reserve(raw: NativeDiagnosticCaseOriginal): Promise<NativeDiagnosticCaseEntry> {
    const original = originalSchema.parse(raw)
    return this.change(original.operationId, original.caseId, (old) => {
      if (old) throw new Error('Original diagnostic case already reserved')
      if (Date.parse(original.expiresAt) <= Date.now()) throw new Error('Diagnostic case expired')
      return {
        ...original,
        nativeTurnId: null,
        state: 'RESERVED',
        hold: null,
        signatureHash: null,
        receipt: null
      }
    })
  }
  /** Future runner must supply the ID from its original app-server turn callback. */
  bindTurn(
    operationId: string,
    caseId: string,
    nativeTurnId: string
  ): Promise<NativeDiagnosticCaseEntry> {
    nativeId.parse(nativeTurnId)
    return this.change(operationId, caseId, (old) => {
      if (!old || old.state !== 'RESERVED' || Date.parse(old.expiresAt) <= Date.now())
        throw new Error('Original diagnostic turn unavailable')
      return { ...old, nativeTurnId, state: 'STARTED' }
    })
  }
  recordHold(
    operationId: string,
    caseId: string,
    raw: NativeDiagnosticHold
  ): Promise<NativeDiagnosticCaseEntry> {
    const hold = nativeDiagnosticHoldSchema.parse(raw)
    return this.change(operationId, caseId, (old) => {
      if (
        !old ||
        old.state !== 'STARTED' ||
        old.nativeTurnId !== hold.nativeTurnId ||
        old.nativeThreadId !== hold.nativeThreadId ||
        old.operationId !== hold.operationId ||
        Date.parse(hold.expiresAt) <= Date.now()
      )
        throw new Error('Original diagnostic hold unavailable')
      return { ...old, state: 'HELD', hold }
    })
  }
  recordSignatureHash(
    operationId: string,
    caseId: string,
    original: NativeDiagnosticHold,
    signatureHash: string
  ): Promise<NativeDiagnosticCaseEntry> {
    hash.parse(signatureHash)
    return this.change(operationId, caseId, (old) => {
      if (
        !old ||
        old.state !== 'HELD' ||
        JSON.stringify(old.hold) !== JSON.stringify(nativeDiagnosticHoldSchema.parse(original))
      )
        throw new Error('Original diagnostic hold changed before signing')
      return { ...old, state: 'SIGNED', signatureHash }
    })
  }
  recordReceipt(
    operationId: string,
    caseId: string,
    raw: NativeDiagnosticCaseConfirmation
  ): Promise<NativeDiagnosticCaseEntry> {
    const receipt = nativeDiagnosticCaseConfirmationSchema.parse(raw)
    return this.change(operationId, caseId, (old) => {
      if (
        !old ||
        !['SIGNED', 'UNKNOWN', 'CONFIRMED'].includes(old.state) ||
        !old.hold ||
        !old.signatureHash ||
        receipt.operationId !== operationId ||
        receipt.caseId !== caseId ||
        receipt.holdId !== old.hold.id ||
        receipt.executionInstanceId !== old.executionInstanceId ||
        receipt.signatureHash !== old.signatureHash ||
        (old.receipt && JSON.stringify(old.receipt) !== JSON.stringify(receipt))
      )
        throw new Error('Original diagnostic confirmation differs')
      return { ...old, state: 'CONFIRMED', receipt }
    })
  }
  markUnknown(operationId: string, caseId: string): Promise<NativeDiagnosticCaseEntry> {
    return this.change(operationId, caseId, (old) => {
      if (!old) throw new Error('Original diagnostic case unavailable')
      return old.state === 'CONFIRMED' ? old : { ...old, state: 'UNKNOWN' }
    })
  }
  private change(
    operationId: string,
    caseId: string,
    update: (old: NativeDiagnosticCaseEntry | null) => NativeDiagnosticCaseEntry
  ): Promise<NativeDiagnosticCaseEntry> {
    uuid.parse(operationId)
    nativeDiagnosticCallCaseSchema.parse(caseId)
    return this.serial(async () => {
      const document = await this.load()
      const index = document.cases.findIndex(
        (value) => value.operationId === operationId && value.caseId === caseId
      )
      const previous = index < 0 ? null : document.cases[index]
      const next = entrySchema.parse(update(previous))
      if (
        next.operationId !== operationId ||
        next.caseId !== caseId ||
        (previous &&
          JSON.stringify(next) === JSON.stringify(previous) &&
          previous.state !== 'CONFIRMED')
      )
        throw new Error('Original diagnostic case did not advance')
      if (index < 0) document.cases.push(next)
      else document.cases[index] = next
      await this.save(document)
      return structuredClone(next)
    })
  }
  private async serial<T>(operation: () => Promise<T>): Promise<T> {
    const key = await realpath(this.root)
    const previous = EnterpriseNativeDiagnosticCaseJournal.queues.get(key) ?? Promise.resolve()
    const result = previous.then(operation)
    const tail = result.then(
      () => undefined,
      () => undefined
    )
    EnterpriseNativeDiagnosticCaseJournal.queues.set(key, tail)
    try {
      return await result
    } finally {
      if (EnterpriseNativeDiagnosticCaseJournal.queues.get(key) === tail)
        EnterpriseNativeDiagnosticCaseJournal.queues.delete(key)
    }
  }
  private async directory(): Promise<string> {
    new EnterpriseSessionStore(this.root, this.secrets, this.platform).requireEncryption()
    const directory = join(await realpath(this.root), 'enterprise')
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const info = await lstat(directory)
    if (
      !info.isDirectory() ||
      info.isSymbolicLink() ||
      (this.platform !== 'win32' && (info.mode & 0o077) !== 0)
    )
      throw new Error('Private diagnostic directory unavailable')
    return directory
  }
  private async load(): Promise<z.infer<typeof documentSchema>> {
    const directory = await this.directory(),
      path = join(directory, 'native-diagnostic-cases.json')
    let info
    try {
      info = await lstat(path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      try {
        await lstat(join(directory, 'native-diagnostic-cases.marker'))
      } catch (markerError) {
        if ((markerError as NodeJS.ErrnoException).code === 'ENOENT')
          return { schemaVersion: 1, cases: [] }
        throw markerError
      }
      throw new Error('Original diagnostic case journal missing')
    }
    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      info.size > 1024 * 1024 ||
      (this.platform !== 'win32' && (info.mode & 0o077) !== 0)
    )
      throw new Error('Diagnostic case journal unavailable')
    await this.requireMarker(directory)
    const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      const opened = await file.stat()
      if (
        !opened.isFile() ||
        opened.ino !== info.ino ||
        opened.dev !== info.dev ||
        opened.size > 1024 * 1024 ||
        (this.platform !== 'win32' && (opened.mode & 0o077) !== 0)
      )
        throw new Error('Diagnostic case journal changed while opening')
      const encrypted = encryptedSchema.parse(JSON.parse(await file.readFile('utf8')))
      return documentSchema.parse(
        JSON.parse(this.secrets.decryptString(Buffer.from(encrypted.encrypted, 'base64')))
      )
    } finally {
      await file.close()
    }
  }
  private async save(document: z.infer<typeof documentSchema>): Promise<void> {
    const directory = await this.directory(),
      destination = join(directory, 'native-diagnostic-cases.json')
    const markerPath = join(directory, 'native-diagnostic-cases.marker')
    const encrypted = this.secrets
      .encryptString(JSON.stringify(documentSchema.parse(document)))
      .toString('base64')
    const content = JSON.stringify(encryptedSchema.parse({ schemaVersion: 1, encrypted })) + '\n'
    if (Buffer.byteLength(content) > 1024 * 1024)
      throw new Error('Diagnostic case journal capacity exceeded')
    try {
      const mark = await open(markerPath, 'wx', 0o600)
      try {
        await mark.writeFile(marker)
        await mark.sync()
      } finally {
        await mark.close()
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    await this.requireMarker(directory)
    const temporary = join(directory, `.${randomUUID()}.diagnostic.tmp`)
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
      await unlink(temporary).catch(() => undefined)
    }
  }
  private async requireMarker(directory: string): Promise<void> {
    const path = join(directory, 'native-diagnostic-cases.marker')
    const info = await lstat(path)
    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      info.size !== Buffer.byteLength(marker) ||
      (this.platform !== 'win32' && (info.mode & 0o077) !== 0)
    )
      throw new Error('Diagnostic case journal marker unavailable')
    const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      const opened = await file.stat()
      if (
        !opened.isFile() ||
        opened.ino !== info.ino ||
        opened.dev !== info.dev ||
        (await file.readFile('utf8')) !== marker
      )
        throw new Error('Diagnostic case journal marker changed')
    } finally {
      await file.close()
    }
  }
}

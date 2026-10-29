import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { SessionStore, type SecretStorage } from '../auth/SessionStore'
import {
  nativeDiagnosticCallCaseSchema,
  nativeDiagnosticCaseConfirmationSchema,
  type NativeDiagnosticCaseConfirmation
} from './NativeDiagnosticCaseProof'
import { nativeDiagnosticHoldSchema, type NativeDiagnosticHold } from './NativeDiagnosticHoldProof'
import {
  nativeDiagnosticKeyClaimIntentSchema,
  type NativeDiagnosticKeyClaimIntent
} from './NativeDiagnosticKeyClaim'
import {
  nativeDiagnosticSuiteRunSchema,
  type NativeDiagnosticSuiteRun,
  type NativeDiagnosticCaseOutcome
} from './NativeDiagnosticSuiteState'
import {
  nativeDiagnosticOutcomeHash,
  nativeDiagnosticSubmissionSchema,
  nativeDiagnosticResultReceiptSchema,
  type NativeDiagnosticSubmission,
  type NativeDiagnosticResultReceipt
} from './NativeDiagnosticOutcomeProof'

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
  .object({
    schemaVersion: z.literal(1),
    cases: z.array(entrySchema).max(256),
    keyClaims: z.array(nativeDiagnosticKeyClaimIntentSchema).max(256).default([]),
    suiteRuns: z.array(nativeDiagnosticSuiteRunSchema).max(32).default([]),
    suiteSubmissions: z.array(nativeDiagnosticSubmissionSchema).max(32).default([])
  })
  .strict()
  .superRefine((document, ctx) => {
    const owners = document.cases.map((entry) => `${entry.operationId}/${entry.caseId}`)
    const turns = new Map<string, NativeDiagnosticCaseEntry[]>()
    for (const entry of document.cases) {
      if (entry.nativeTurnId === null) continue
      const key = `${entry.operationId}/${entry.nativeThreadId}/${entry.nativeTurnId}`
      turns.set(key, [...(turns.get(key) ?? []), entry])
    }
    // A native tool response continues the same turn with a second, independently held request.
    const invalidTurns = [...turns.values()].some((entries) => {
      if (entries.length === 1) return entries[0].caseId === 'tools_result'
      if (entries.length !== 2) return true
      const request = entries.find((entry) => entry.caseId === 'tools_request')
      const result = entries.find((entry) => entry.caseId === 'tools_result')
      if (!request || !result) return true
      const context = (entry: NativeDiagnosticCaseEntry): string =>
        JSON.stringify(
          Object.keys(originalSchema.shape)
            .filter((key) => key !== 'caseId')
            .map((key) => entry[key as keyof NativeDiagnosticCaseEntry])
        )
      return context(request) !== context(result)
    })
    const holds = document.cases.flatMap((entry) => (entry.hold ? [entry.hold.id] : []))
    const requests = document.cases.flatMap((entry) =>
      entry.hold ? [entry.hold.logicalRequestId] : []
    )
    const keyClaims = document.keyClaims.map((entry) => entry.delivery.operationId)
    const runs = document.suiteRuns.map((entry) => entry.config.operationId)
    const submissions = document.suiteSubmissions.map((entry) => entry.operationId)
    const invalidSubmissions = document.suiteSubmissions.some((entry) => {
      const run = document.suiteRuns.find((item) => item.config.operationId === entry.operationId)
      return (
        !run ||
        run.state === 'RUNNING' ||
        run.config.checkId !== entry.checkId ||
        run.config.executionInstanceId !== entry.executionInstanceId ||
        run.config.sessionRef !== entry.sessionRef ||
        nativeDiagnosticOutcomeHash(run) !== entry.payloadSha256
      )
    })
    const invalidOutcomes = document.suiteRuns.some((run) =>
      run.cases.some((outcome) => {
        if (outcome.caseId === 'input_limit' || outcome.nativeTurnId === null) return false
        const entry = document.cases.find(
          (item) => item.operationId === run.config.operationId && item.caseId === outcome.caseId
        )
        return (
          !entry ||
          entry.nativeThreadId !== run.nativeThreadId ||
          entry.nativeTurnId !== outcome.nativeTurnId ||
          entry.executionInstanceId !== run.config.executionInstanceId ||
          entry.sessionRef !== run.config.sessionRef ||
          entry.authenticatedKeyFingerprint !== run.config.authenticatedKeyFingerprint ||
          entry.serviceId !== run.config.serviceId ||
          entry.gatewayId !== run.config.gatewayId ||
          (entry.hold?.id ?? null) !== outcome.holdId ||
          (entry.hold?.logicalRequestId ?? null) !== outcome.logicalRequestId ||
          (outcome.confirmationId !== null && entry.receipt?.id !== outcome.confirmationId) ||
          (outcome.state === 'PASSED' && entry.state !== 'CONFIRMED')
        )
      })
    )
    if (
      new Set(owners).size !== owners.length ||
      invalidTurns ||
      invalidOutcomes ||
      invalidSubmissions ||
      new Set(holds).size !== holds.length ||
      new Set(requests).size !== requests.length ||
      new Set(keyClaims).size !== keyClaims.length ||
      new Set(runs).size !== runs.length ||
      new Set(submissions).size !== submissions.length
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
export class NativeDiagnosticCaseJournal {
  // Recovery may construct another journal in the same Main process. Serialize the whole
  // load/change/save cycle by canonical root so two instances cannot lose each other's cases.
  private static readonly queues = new Map<string, Promise<void>>()
  constructor(
    private readonly root: string,
    private readonly secrets: SecretStorage,
    private readonly platform: NodeJS.Platform = process.platform
  ) {}

  /** Original suite reservation precedes tool, process, Key claim and turn side effects. */
  reserveSuite(raw: NativeDiagnosticSuiteRun): Promise<void> {
    const run = nativeDiagnosticSuiteRunSchema.parse(raw)
    if (
      run.state !== 'RUNNING' ||
      run.nativeThreadId !== null ||
      run.runtimeClosed ||
      run.cases.some((item) => item.state !== 'PENDING') ||
      Date.parse(run.expiresAt) <= Date.now()
    )
      throw new Error('Invalid diagnostic suite reservation')
    return this.serial(async () => {
      const document = await this.load()
      if (
        document.suiteRuns.some((item) => item.config.operationId === run.config.operationId) ||
        document.keyClaims.some((item) => item.delivery.operationId === run.config.operationId) ||
        document.cases.some((item) => item.operationId === run.config.operationId)
      )
        throw new Error('Original diagnostic suite already attempted')
      document.suiteRuns.push(run)
      await this.save(document)
    })
  }

  readSuite(operationId: string): Promise<NativeDiagnosticSuiteRun | null> {
    uuid.parse(operationId)
    return this.serial(async () => {
      const run = (await this.load()).suiteRuns.find(
        (item) => item.config.operationId === operationId
      )
      return run ? structuredClone(run) : null
    })
  }

  /** Commit before signing. A prior intent always means readback only, including after a crash. */
  reserveSuiteSubmission(operationId: string): Promise<boolean> {
    uuid.parse(operationId)
    return this.serial(async () => {
      const document = await this.load()
      if (document.suiteSubmissions.some((item) => item.operationId === operationId)) return false
      const run = document.suiteRuns.find((item) => item.config.operationId === operationId)
      if (!run || run.state === 'RUNNING')
        throw new Error('Original terminal diagnostic suite unavailable')
      const { checkId, executionInstanceId, sessionRef } = run.config
      document.suiteSubmissions.push({
        operationId,
        checkId,
        executionInstanceId,
        sessionRef,
        payloadSha256: nativeDiagnosticOutcomeHash(run),
        signatureHash: null,
        receipt: null
      })
      await this.save(document)
      return true
    })
  }

  readSuiteSubmission(operationId: string): Promise<NativeDiagnosticSubmission | null> {
    uuid.parse(operationId)
    return this.serial(async () => {
      const entry = (await this.load()).suiteSubmissions.find(
        (item) => item.operationId === operationId
      )
      return entry ? structuredClone(entry) : null
    })
  }

  recordSuiteSignature(
    operationId: string,
    signatureHash: string
  ): Promise<NativeDiagnosticSubmission> {
    hash.parse(signatureHash)
    return this.changeSubmission(operationId, (entry) => {
      if (entry.signatureHash || entry.receipt)
        throw new Error('Original suite result already signed')
      return { ...entry, signatureHash }
    })
  }

  recordSuiteReceipt(
    operationId: string,
    raw: NativeDiagnosticResultReceipt
  ): Promise<NativeDiagnosticSubmission> {
    const receipt = nativeDiagnosticResultReceiptSchema.parse(raw)
    return this.changeSubmission(operationId, (entry) => {
      if (
        !entry.signatureHash ||
        (entry.receipt && JSON.stringify(entry.receipt) !== JSON.stringify(receipt))
      )
        throw new Error('Original suite result receipt differs')
      return { ...entry, receipt }
    })
  }

  private changeSubmission(
    operationId: string,
    update: (entry: NativeDiagnosticSubmission) => NativeDiagnosticSubmission
  ): Promise<NativeDiagnosticSubmission> {
    uuid.parse(operationId)
    return this.serial(async () => {
      const document = await this.load()
      const index = document.suiteSubmissions.findIndex((item) => item.operationId === operationId)
      if (index < 0) throw new Error('Original suite result submission unavailable')
      const next = nativeDiagnosticSubmissionSchema.parse(
        update(structuredClone(document.suiteSubmissions[index]))
      )
      document.suiteSubmissions[index] = next
      await this.save(document)
      return structuredClone(next)
    })
  }

  bindSuiteThread(operationId: string, threadId: string): Promise<NativeDiagnosticSuiteRun> {
    nativeId.parse(threadId)
    return this.changeSuite(operationId, (run) => {
      if (run.nativeThreadId !== null)
        throw new Error('Original diagnostic suite thread already bound')
      return { ...run, nativeThreadId: threadId }
    })
  }

  recordSuiteCase(
    operationId: string,
    outcome: NativeDiagnosticCaseOutcome
  ): Promise<NativeDiagnosticSuiteRun> {
    return this.changeSuite(operationId, (run) => {
      const index = run.cases.findIndex((item) => item.caseId === outcome.caseId)
      const previous = run.cases[index]
      if (
        !previous ||
        !['PENDING', 'RUNNING'].includes(previous.state) ||
        (outcome.state === 'RUNNING' && previous.state !== 'PENDING') ||
        outcome.state === 'PENDING' ||
        (outcome.state !== 'RUNNING' && previous.state !== 'RUNNING') ||
        (previous.startedAt && previous.startedAt !== outcome.startedAt)
      )
        throw new Error('Original diagnostic case outcome cannot be replaced')
      if (
        outcome.state === 'RUNNING' &&
        run.cases
          .slice(0, index)
          .some(
            (item) =>
              item.state !== 'PASSED' &&
              !(
                outcome.caseId === 'tools_result' &&
                item.caseId === 'tools_request' &&
                item.state === 'RUNNING'
              )
          )
      )
        throw new Error('Original diagnostic suite cases must run in order')
      const cases = [...run.cases]
      cases[index] = outcome
      return { ...run, cases }
    })
  }

  finishSuite(
    operationId: string,
    state: Exclude<NativeDiagnosticSuiteRun['state'], 'RUNNING'>,
    failureStage: NativeDiagnosticSuiteRun['failureStage'],
    runtimeClosed: boolean
  ): Promise<NativeDiagnosticSuiteRun> {
    return this.changeSuite(operationId, (run) => {
      const completedAt = new Date().toISOString()
      return {
        ...run,
        state,
        failureStage,
        runtimeClosed,
        completedAt,
        cases: run.cases.map((item) =>
          item.state === 'PENDING'
            ? {
                ...item,
                state: 'NOT_RUN' as const,
                reason: 'PREVIOUS_CASE_NOT_PASSED' as const,
                completedAt
              }
            : item.state === 'RUNNING'
              ? {
                  ...item,
                  state: 'UNKNOWN' as const,
                  reason: 'ORIGINAL_OUTCOME_UNKNOWN' as const,
                  completedAt
                }
              : item
        )
      }
    })
  }

  private changeSuite(
    operationId: string,
    update: (run: NativeDiagnosticSuiteRun) => NativeDiagnosticSuiteRun
  ): Promise<NativeDiagnosticSuiteRun> {
    uuid.parse(operationId)
    return this.serial(async () => {
      const document = await this.load()
      const index = document.suiteRuns.findIndex((item) => item.config.operationId === operationId)
      const original = document.suiteRuns[index]
      if (!original || original.state !== 'RUNNING')
        throw new Error('Original diagnostic suite unavailable')
      const next = nativeDiagnosticSuiteRunSchema.parse(update(structuredClone(original)))
      if (
        JSON.stringify(next.config) !== JSON.stringify(original.config) ||
        next.expiresAt !== original.expiresAt ||
        next.startedAt !== original.startedAt ||
        (original.nativeThreadId && next.nativeThreadId !== original.nativeThreadId)
      )
        throw new Error('Original diagnostic suite identity changed')
      document.suiteRuns[index] = next
      await this.save(document)
      return structuredClone(next)
    })
  }

  /** Durable one-attempt marker only. No Key bytes or claim signature are stored. */
  reserveKeyClaim(raw: NativeDiagnosticKeyClaimIntent): Promise<void> {
    const intent = nativeDiagnosticKeyClaimIntentSchema.parse(raw)
    return this.serial(async () => {
      const document = await this.load()
      if (
        document.keyClaims.some(
          (entry) => entry.delivery.operationId === intent.delivery.operationId
        )
      )
        throw new Error('Original diagnostic Key claim already attempted')
      if (Date.parse(intent.delivery.expiresAt) <= Date.now())
        throw new Error('Diagnostic Key delivery expired')
      document.keyClaims.push(intent)
      await this.save(document)
    })
  }

  readKeyClaim(operationId: string): Promise<NativeDiagnosticKeyClaimIntent | null> {
    uuid.parse(operationId)
    return this.serial(async () => {
      const entry = (await this.load()).keyClaims.find(
        (value) => value.delivery.operationId === operationId
      )
      return entry ? structuredClone(entry) : null
    })
  }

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
    const previous = NativeDiagnosticCaseJournal.queues.get(key) ?? Promise.resolve()
    const result = previous.then(operation)
    const tail = result.then(
      () => undefined,
      () => undefined
    )
    NativeDiagnosticCaseJournal.queues.set(key, tail)
    try {
      return await result
    } finally {
      if (NativeDiagnosticCaseJournal.queues.get(key) === tail)
        NativeDiagnosticCaseJournal.queues.delete(key)
    }
  }
  private async directory(): Promise<string> {
    new SessionStore(this.root, this.secrets, this.platform).requireEncryption()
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
          return { schemaVersion: 1, cases: [], keyClaims: [], suiteRuns: [], suiteSubmissions: [] }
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

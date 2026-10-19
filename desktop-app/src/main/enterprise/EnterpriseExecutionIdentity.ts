import {
  governanceFeedbackOwnerSchema,
  governanceLoadStatusSchema,
  governanceLoadFeedbackSchema,
  governanceLoadFeedbackPath,
  governanceLoadFeedbackHash,
  governanceLoadFeedbackPayload,
  governanceLoadReceiptSchema,
  type GovernanceFeedbackOwner,
  type GovernanceLoadReceipt
} from './governance/EnterpriseGovernanceLoadFeedback'
import {
  generationClosureIntentSchema,
  generationClosureChallengeSchema,
  generationClosureReceiptSchema,
  generationClosurePath,
  generationClosureBodyHash,
  generationClosurePayload,
  requireGenerationClosureReceipt,
  type GenerationClosureIntent,
  type GenerationClosureReceipt
} from './EnterpriseGenerationClosure'
import {
  generationLifecycleIntentSchema,
  generationLifecycleChallengeSchema,
  generationLifecycleReceiptSchema,
  generationLifecyclePath,
  generationLifecycleBodyHash,
  generationLifecyclePayload,
  requireGenerationLifecycleReceipt,
  type GenerationLifecycleIntent,
  type GenerationLifecycleReceipt
} from './EnterpriseGenerationLifecycle'
import {
  createHash,
  createPublicKey,
  generateKeyPairSync,
  randomUUID,
  sign,
  type KeyObject
} from 'node:crypto'
import { z } from 'zod'
import {
  taskExecutionDeadlineSchema,
  type LocalTaskExecutionDeadline
} from './EnterpriseTaskExecutionDeadline'
import type { PrivateEnterpriseSession } from './EnterpriseSessionStore'
import { normalizeEnterpriseBaseUrl } from './EnterpriseAuthService'
import {
  desktopTaskBodyHash,
  desktopTaskChallengeSchema,
  desktopTaskCreatePath,
  desktopTaskInputSchema,
  desktopTaskPayload,
  desktopTaskReceiptSchema,
  type DesktopTaskInput,
  type DesktopTaskIntent,
  type DesktopTaskReceipt
} from './EnterpriseDesktopTaskProof'
import {
  desktopGenerationInputSchema,
  desktopGenerationChallengeSchema,
  desktopGenerationReceiptSchema,
  desktopGenerationBodyHash,
  desktopGenerationPath,
  desktopGenerationPayload,
  desktopCurrentTaskSchema,
  type DesktopGenerationInput,
  type DesktopGenerationIntent,
  type DesktopGenerationReceipt,
  type DesktopCurrentTask
} from './EnterpriseDesktopGenerationProof'
import {
  desktopCredentialInputSchema,
  desktopCredentialIntentSchema,
  desktopCredentialChallengeSchema,
  desktopCredentialReceiptSchema,
  desktopCredentialBodyHash,
  desktopCredentialPayload,
  desktopCredentialPath,
  type DesktopCredentialInput,
  type DesktopCredentialIntent,
  type DesktopCredentialReceipt
} from './EnterpriseDesktopCredentialProof'
import {
  consumeEnterpriseCredentialDelivery,
  type EnterpriseCredentialDeliveryMetadata
} from './EnterpriseCredentialDelivery'
import {
  desktopCredentialCleanupInputSchema,
  desktopCredentialCleanupIntentSchema,
  desktopCredentialCleanupChallengeSchema,
  desktopCredentialCleanupReceiptSchema,
  desktopCredentialCleanupBodyHash,
  desktopCredentialCleanupPayload,
  desktopCredentialCleanupPath,
  type DesktopCredentialCleanupInput,
  type DesktopCredentialCleanupIntent,
  type DesktopCredentialCleanupReceipt
} from './EnterpriseDesktopCredentialCleanupProof'

import {
  nativeRequestHoldSchema,
  nativeRequestHoldDiscoveryInputSchema,
  nativeRequestHoldDiscoverySchema,
  nativeRequestHoldDiscoveryPath,
  type NativeRequestHoldDiscoveryInput,
  nativeRequestHoldConfirmationInputSchema,
  nativeRequestHoldOwnerHash,
  nativeRequestHoldConfirmationPayload,
  nativeRequestHoldPath,
  type NativeRequestHold,
  type NativeRequestHoldConfirmationInput
} from './EnterpriseNativeRequestHoldProof'

import {
  nativeDiagnosticHoldSchema,
  nativeDiagnosticHoldDiscoveryInputSchema,
  nativeDiagnosticHoldDiscoverySchema,
  nativeDiagnosticHoldDiscoveryPath,
  type NativeDiagnosticHold,
  type NativeDiagnosticHoldDiscoveryInput
} from './EnterpriseNativeDiagnosticHoldProof'
import {
  nativeDiagnosticCallCaseSchema,
  nativeDiagnosticCaseConfirmationSchema,
  nativeDiagnosticCaseConfirmationPath,
  nativeDiagnosticCaseConfirmationReadPath,
  nativeDiagnosticCaseConfirmationPayload,
  type NativeDiagnosticCallCase,
  type NativeDiagnosticCaseConfirmation
} from './EnterpriseNativeDiagnosticCaseProof'
import {
  nativeDiagnosticBootstrapInputSchema,
  nativeDiagnosticBootstrapQuerySchema,
  nativeDiagnosticBootstrapConfigSchema,
  nativeDiagnosticBootstrapPath,
  type NativeDiagnosticBootstrapInput,
  type NativeDiagnosticBootstrapConfig
} from './EnterpriseNativeDiagnosticBootstrap'

import {
  nativeThreadBootstrapInputSchema,
  nativeThreadBootstrapIntentSchema,
  nativeThreadBootstrapQuerySchema,
  nativeThreadBootstrapConfigSchema,
  nativeThreadBootstrapConfigPath,
  type NativeThreadBootstrapInput,
  type NativeThreadBootstrapIntent,
  type NativeThreadBootstrapConfig
} from './EnterpriseNativeThreadBootstrap'

export type NativeHoldConfirmationPersistence = {
  signal?: AbortSignal
  requireCurrent(): void
  beforeSign(original: Readonly<NativeRequestHold>): Promise<void>
  beforePost(confirmationHash: string): Promise<void>
}

export type NativeDiagnosticCasePersistence = {
  signal?: AbortSignal
  requireCurrent(): void
  beforeSign(
    original: Readonly<NativeDiagnosticHold>,
    caseId: NativeDiagnosticCallCase
  ): Promise<void>
  beforePost(signatureHash: string): Promise<void>
}

export const executionProofProfile = 'EXECUTION_PROOF_V1'
const registrationPath = '/desktop/ai/instances/registrations'
const uuid = z
  .string()
  .uuid()
  .refine((value) => value === value.toLowerCase())
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const challengeSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal(executionProofProfile),
    method: z.literal('POST'),
    path: z.literal(registrationPath),
    challengeId: uuid,
    requestId: uuid,
    executionInstanceId: uuid,
    sessionRef: uuid,
    enterpriseId: uuid,
    keyFingerprint: hash,
    nonce: hash,
    issuedAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }),
    bodyHash: hash
  })
  .strict()
const proofSchema = z
  .object({
    schemaVersion: z.literal(1),
    executionInstanceId: uuid,
    sessionRef: uuid,
    enterpriseId: uuid,
    keyFingerprint: hash,
    registeredAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }),
    proofStatus: z.literal('VERIFIED'),
    runtimeQualified: z.literal(false)
  })
  .strict()
export type ExecutionChallenge = z.infer<typeof challengeSchema>
export type ExecutionIdentityProof = z.infer<typeof proofSchema>
export function executionRegistrationBodyHash(challengeId: string): string {
  return createHash('sha256')
    .update(JSON.stringify({ schemaVersion: 1, challengeId }))
    .digest('hex')
}
export function executionProofPayload(challenge: ExecutionChallenge): Buffer {
  return Buffer.from(
    [
      challenge.profile,
      challenge.method,
      challenge.path,
      challenge.bodyHash,
      challenge.nonce,
      challenge.issuedAt,
      challenge.expiresAt,
      challenge.enterpriseId,
      challenge.sessionRef,
      challenge.executionInstanceId,
      challenge.keyFingerprint,
      challenge.challengeId,
      challenge.requestId,
      ''
    ].join('\n'),
    'ascii'
  )
}

/** Main-only, per-process possession key. This class never exports its private key or grants runtime qualification. */
export class EnterpriseExecutionIdentity {
  private session?: PrivateEnterpriseSession
  private privateKey?: KeyObject
  private controller?: AbortController
  private pending: Promise<void> = Promise.resolve()
  private generation = 0
  private disposed = false
  private proof?: ExecutionIdentityProof
  private governanceFeedbackSequence = 0n
  private governanceFeedbackController?: AbortController
  private readonly attemptedHolds = new Set<string>()
  private readonly attemptedDiagnosticHolds = new Set<string>()
  private readonly taskRequests = new Set<Promise<unknown>>()
  constructor(
    private readonly options: {
      allowLoopback: boolean
      fetch?: typeof fetch
      now?: () => number
    }
  ) {}

  get currentProof(): Readonly<ExecutionIdentityProof> | undefined {
    return this.proof ? Object.freeze({ ...this.proof }) : undefined
  }
  /** Main-only load metadata. New snapshots supersede pending sends; no generic signer or Renderer entry exists. */
  async reportGovernanceLoad(
    raw: unknown,
    rawOwner: GovernanceFeedbackOwner
  ): Promise<GovernanceLoadReceipt> {
    const status = governanceLoadStatusSchema.parse(raw)
    const owner = governanceFeedbackOwnerSchema.parse(rawOwner)
    const session = this.session
    if (
      !session ||
      owner.enterpriseId !== session.enterpriseId ||
      owner.sessionRef !== session.sessionRef ||
      owner.subjectId !== session.user.id ||
      (status.authority &&
        (status.authority.enterpriseId !== owner.enterpriseId ||
          status.authority.sessionRef !== owner.sessionRef ||
          status.authority.subjectId !== owner.subjectId))
    )
      throw new Error('Governance feedback owner changed')
    this.governanceFeedbackController?.abort()
    const controller = new AbortController()
    this.governanceFeedbackController = controller
    const generation = this.generation
    const timeout = setTimeout(() => controller.abort(), 5000)
    timeout.unref()
    const signal = AbortSignal.any([controller.signal, this.controller!.signal])
    const operation = (async (): Promise<GovernanceLoadReceipt> => {
      await new Promise<void>((resolve, reject) => {
        const abort = (): void => {
          signal.removeEventListener('abort', abort)
          reject(new Error('Governance feedback interrupted'))
        }
        this.pending.then(
          () => {
            signal.removeEventListener('abort', abort)
            resolve()
          },
          () => {
            signal.removeEventListener('abort', abort)
            reject(new Error('Governance feedback identity unavailable'))
          }
        )
        if (signal.aborted) abort()
        else signal.addEventListener('abort', abort, { once: true })
      })
      this.requireCurrent(generation, signal)
      const proof = this.proof,
        key = this.privateKey
      if (
        !proof ||
        !key ||
        this.session !== session ||
        Date.parse(proof.expiresAt) <= this.now() ||
        Date.parse(session.expiresAt) <= this.now()
      )
        throw new Error('Governance feedback identity unavailable')
      if (this.governanceFeedbackSequence >= 9223372036854775807n)
        throw new Error('Governance feedback sequence exhausted')
      const report = governanceLoadFeedbackSchema.parse({
        schemaVersion: 1,
        executionInstanceId: proof.executionInstanceId,
        sequence: (++this.governanceFeedbackSequence).toString(),
        status
      })
      const signature = sign(
        null,
        governanceLoadFeedbackPayload(report, owner, proof.keyFingerprint),
        key
      ).toString('base64')
      const receipt = governanceLoadReceiptSchema.parse(
        await this.requestControl(
          session,
          governanceLoadFeedbackPath,
          { ...report, signature },
          signal
        )
      )
      this.requireCurrent(generation, signal)
      if (
        receipt.executionInstanceId !== report.executionInstanceId ||
        receipt.sequence !== report.sequence ||
        receipt.reportHash !== governanceLoadFeedbackHash(report) ||
        (receipt.currentLoadedAtReceipt && status.state !== 'LOADED') ||
        Date.parse(receipt.receivedAt) > this.now() + 5000 ||
        Date.parse(receipt.receivedAt) < Date.parse(proof.registeredAt)
      )
        throw new Error('Governance feedback receipt mismatch')
      return receipt
    })()
    this.taskRequests.add(operation)
    try {
      return await operation
    } finally {
      this.taskRequests.delete(operation)
      clearTimeout(timeout)
      if (this.governanceFeedbackController === controller)
        this.governanceFeedbackController = undefined
    }
  }
  /** Read-only trusted target. The caller persists this intent before any native thread or credential action. */
  async prepareNativeThreadBootstrap(
    raw: NativeThreadBootstrapInput,
    persistIntent: (intent: NativeThreadBootstrapIntent) => Promise<void>
  ): Promise<Readonly<NativeThreadBootstrapConfig>> {
    const input = nativeThreadBootstrapInputSchema.parse(raw)
    const operation = this.prepareNativeThreadBootstrapControl(input, persistIntent)
    this.taskRequests.add(operation)
    try {
      return Object.freeze(await operation)
    } finally {
      this.taskRequests.delete(operation)
    }
  }
  private async prepareNativeThreadBootstrapControl(
    input: NativeThreadBootstrapInput,
    persistIntent: (intent: NativeThreadBootstrapIntent) => Promise<void>
  ): Promise<NativeThreadBootstrapConfig> {
    const generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controller?.signal,
      proof = this.proof
    if (
      !session ||
      !signal ||
      !proof ||
      !this.privateKey ||
      Date.parse(session.expiresAt) <= this.now() ||
      Date.parse(proof.expiresAt) <= this.now()
    )
      throw new Error('Native bootstrap identity unavailable')
    this.requireCurrent(generation, signal)
    const intent = nativeThreadBootstrapIntentSchema.parse({
      ...input,
      schemaVersion: 1,
      profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V1',
      executionInstanceId: proof.executionInstanceId,
      enterpriseId: session.enterpriseId,
      subjectId: session.user.id,
      sessionRef: session.sessionRef,
      proofKeyFingerprint: proof.keyFingerprint
    })
    await persistIntent(Object.freeze({ ...intent }))
    this.requireCurrent(generation, signal)
    if (Date.parse(session.expiresAt) <= this.now() || Date.parse(proof.expiresAt) <= this.now())
      throw new Error('Native bootstrap identity expired')
    const result = nativeThreadBootstrapConfigSchema.parse(
      await this.requestControl(
        session,
        nativeThreadBootstrapConfigPath(
          nativeThreadBootstrapQuerySchema.parse({
            schemaVersion: 1,
            creationOperationId: intent.creationOperationId,
            clientTaskId: intent.clientTaskId,
            executionInstanceId: intent.executionInstanceId
          })
        ),
        undefined,
        signal
      )
    )
    this.requireCurrent(generation, signal)
    if (
      Object.entries(intent).some(
        ([field, value]) =>
          field !== 'profile' && result[field as keyof NativeThreadBootstrapConfig] !== value
      ) ||
      Date.parse(session.expiresAt) <= this.now() ||
      Date.parse(proof.expiresAt) <= this.now() ||
      Date.parse(result.issuedAt) > this.now() + 5000 ||
      Date.parse(result.expiresAt) <= this.now() ||
      Date.parse(result.expiresAt) >
        Math.min(Date.parse(session.expiresAt), Date.parse(proof.expiresAt))
    )
      throw new Error('Native bootstrap does not match retained Main context')
    return result
  }
  /** Current non-secret source for one original diagnostic operation; no Key or send authority. */
  async readNativeDiagnosticBootstrap(
    raw: NativeDiagnosticBootstrapInput
  ): Promise<Readonly<NativeDiagnosticBootstrapConfig>> {
    const input = nativeDiagnosticBootstrapInputSchema.parse(raw)
    const operation = this.readNativeDiagnosticBootstrapControl(input)
    this.taskRequests.add(operation)
    try {
      return Object.freeze(await operation)
    } finally {
      this.taskRequests.delete(operation)
    }
  }
  private async readNativeDiagnosticBootstrapControl(
    input: NativeDiagnosticBootstrapInput
  ): Promise<NativeDiagnosticBootstrapConfig> {
    const generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controller?.signal,
      proof = this.proof
    if (
      !session ||
      !signal ||
      !proof ||
      !this.privateKey ||
      Date.parse(session.expiresAt) <= this.now() ||
      Date.parse(proof.expiresAt) <= this.now()
    )
      throw new Error('Diagnostic bootstrap identity unavailable')
    this.requireCurrent(generation, signal)
    const result = nativeDiagnosticBootstrapConfigSchema.parse(
      await this.requestControl(
        session,
        nativeDiagnosticBootstrapPath(
          nativeDiagnosticBootstrapQuerySchema.parse({
            schemaVersion: 1,
            operationId: input.operationId,
            executionInstanceId: proof.executionInstanceId
          })
        ),
        undefined,
        signal
      )
    )
    this.requireCurrent(generation, signal)
    if (
      result.operationId !== input.operationId ||
      result.enterpriseId !== session.enterpriseId ||
      result.subjectId !== session.user.id ||
      result.sessionRef !== session.sessionRef ||
      result.executionInstanceId !== proof.executionInstanceId ||
      result.proofKeyFingerprint !== proof.keyFingerprint ||
      Date.parse(result.issuedAt) > this.now() + 5000 ||
      Date.parse(result.expiresAt) <= this.now() ||
      Date.parse(result.expiresAt) >
        Math.min(Date.parse(session.expiresAt), Date.parse(proof.expiresAt))
    )
      throw new Error('Diagnostic bootstrap differs from retained Main context')
    return result
  }
  /** Main-only control transport. The caller must already own a trusted real turn; this method creates no runtime/logical provenance. */
  async confirmNativeRequestHold(
    raw: NativeRequestHoldConfirmationInput,
    persistence: NativeHoldConfirmationPersistence
  ): Promise<Readonly<NativeRequestHold>> {
    const input = nativeRequestHoldConfirmationInputSchema.parse(raw)
    const operation = this.confirmNativeRequestHoldControl(input, persistence)
    this.taskRequests.add(operation)
    try {
      return Object.freeze(await operation)
    } finally {
      this.taskRequests.delete(operation)
    }
  }
  /** Main-only, one bounded lookup. The caller retains real-turn context; metadata discovery grants no right to sign or send. */
  async findNativeRequestHold(
    raw: NativeRequestHoldDiscoveryInput,
    caller?: AbortSignal
  ): Promise<Readonly<NativeRequestHold> | undefined> {
    const input = nativeRequestHoldDiscoveryInputSchema.parse(raw)
    const generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controlSignal(caller),
      proof = this.proof,
      key = this.privateKey
    if (
      !session ||
      !signal ||
      !proof ||
      !key ||
      Date.parse(session.expiresAt) <= this.now() ||
      Date.parse(proof.expiresAt) <= this.now() ||
      input.executionInstanceId !== proof.executionInstanceId
    )
      throw new Error('Request hold discovery identity unavailable')
    this.requireCurrent(generation, signal)
    const result = nativeRequestHoldDiscoverySchema.parse(
      await this.requestControl(session, nativeRequestHoldDiscoveryPath(input), undefined, signal)
    )
    this.requireCurrent(generation, signal)
    if (Date.parse(session.expiresAt) <= this.now() || Date.parse(proof.expiresAt) <= this.now())
      throw new Error('Request hold discovery identity expired')
    const original = result.holds[0]
    if (!original) return undefined
    const { nativeTurnId, ...ownerScope } = input
    if (
      Object.entries(ownerScope).some(
        ([field, value]) => original.owner[field as keyof typeof ownerScope] !== value
      ) ||
      original.nativeTurnId !== nativeTurnId ||
      original.owner.enterpriseId !== session.enterpriseId ||
      original.owner.sessionRef !== session.sessionRef ||
      original.owner.proofKeyFingerprint !== proof.keyFingerprint ||
      original.owner.publicKey !==
        createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64') ||
      original.state !== 'HELD' ||
      Date.parse(original.expiresAt) <= this.now() ||
      Date.parse(original.issuedAt) > this.now()
    )
      throw new Error('Discovered request hold does not match retained Main scope')
    return Object.freeze(original)
  }
  /** Main-only original diagnostic observation. The caller must independently retain a real case and turn. */
  async findNativeDiagnosticHold(
    raw: NativeDiagnosticHoldDiscoveryInput,
    caller?: AbortSignal
  ): Promise<Readonly<NativeDiagnosticHold> | undefined> {
    const input = nativeDiagnosticHoldDiscoveryInputSchema.parse(raw)
    const generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controlSignal(caller)
    if (!session || !signal || Date.parse(session.expiresAt) <= this.now())
      throw new Error('Diagnostic observation identity unavailable')
    this.requireCurrent(generation, signal)
    const result = nativeDiagnosticHoldDiscoverySchema.parse(
      await this.requestControl(
        session,
        nativeDiagnosticHoldDiscoveryPath(input),
        undefined,
        signal
      )
    )
    this.requireCurrent(generation, signal)
    if (Date.parse(session.expiresAt) <= this.now())
      throw new Error('Diagnostic observation identity expired')
    const original = result.holds[0]
    if (!original) return undefined
    if (
      original.operationId !== input.operationId ||
      original.nativeThreadId !== input.nativeThreadId ||
      original.nativeTurnId !== input.nativeTurnId ||
      Date.parse(original.observedAt) > this.now() ||
      Date.parse(original.expiresAt) <= this.now()
    )
      throw new Error('Diagnostic observation does not match retained Main scope')
    return Object.freeze(original)
  }
  /** Signed Main case evidence. Only an actual case runner with a durable original-turn journal may call this. */
  async confirmNativeDiagnosticCase(
    raw: NativeDiagnosticHold,
    rawCaseId: NativeDiagnosticCallCase,
    persistence: NativeDiagnosticCasePersistence
  ): Promise<Readonly<NativeDiagnosticCaseConfirmation>> {
    const hold = nativeDiagnosticHoldSchema.parse(raw)
    const caseId = nativeDiagnosticCallCaseSchema.parse(rawCaseId)
    const generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controlSignal(persistence.signal),
      proof = this.proof,
      key = this.privateKey
    if (!session || !signal || !proof || !key)
      throw new Error('Diagnostic case signing identity unavailable')
    const current = (): void => {
      this.requireCurrent(generation, signal)
      persistence.requireCurrent()
      if (
        Date.parse(session.expiresAt) <= this.now() ||
        Date.parse(proof.expiresAt) <= this.now() ||
        Date.parse(hold.expiresAt) <= this.now()
      )
        throw new Error('Original diagnostic case authority expired')
    }
    current()
    const original = await this.findNativeDiagnosticHold(
      {
        operationId: hold.operationId,
        nativeThreadId: hold.nativeThreadId,
        nativeTurnId: hold.nativeTurnId
      },
      signal
    )
    current()
    if (!original || JSON.stringify(original) !== JSON.stringify(hold))
      throw new Error('Diagnostic case differs from original gateway observation')
    if (this.attemptedDiagnosticHolds.has(hold.id) || this.attemptedDiagnosticHolds.size >= 16384)
      throw new Error('Original diagnostic case already attempted; read its confirmation')
    this.attemptedDiagnosticHolds.add(hold.id)
    await persistence.beforeSign(Object.freeze(structuredClone(hold)), caseId)
    current()
    const signature = sign(
      null,
      nativeDiagnosticCaseConfirmationPayload(
        hold,
        caseId,
        proof.executionInstanceId,
        session.sessionRef
      ),
      key
    ).toString('base64')
    const signatureHash = createHash('sha256').update(signature, 'ascii').digest('hex')
    await persistence.beforePost(signatureHash)
    current()
    let rawResult: unknown
    try {
      rawResult = await this.requestControl(
        session,
        nativeDiagnosticCaseConfirmationPath(hold.id),
        { schemaVersion: 1, caseId, executionInstanceId: proof.executionInstanceId, signature },
        signal
      )
    } catch {
      this.requireCurrent(generation, signal)
      rawResult = await this.requestControl(
        session,
        nativeDiagnosticCaseConfirmationReadPath(hold.id),
        undefined,
        signal
      )
    }
    this.requireCurrent(generation, signal)
    const result = nativeDiagnosticCaseConfirmationSchema.parse(rawResult)
    if (
      result.operationId !== hold.operationId ||
      result.caseId !== caseId ||
      result.holdId !== hold.id ||
      result.executionInstanceId !== proof.executionInstanceId ||
      result.signatureHash !== signatureHash
    )
      throw new Error('Original diagnostic case confirmation unavailable')
    return Object.freeze(result)
  }
  /** Readback of the original case only; it cannot create a new signature or model call. */
  async readNativeDiagnosticCaseConfirmation(
    holdId: string
  ): Promise<Readonly<NativeDiagnosticCaseConfirmation>> {
    const path = nativeDiagnosticCaseConfirmationReadPath(holdId)
    const generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controller?.signal
    if (!session || !signal || Date.parse(session.expiresAt) <= this.now())
      throw new Error('Diagnostic case read identity unavailable')
    this.requireCurrent(generation, signal)
    const result = nativeDiagnosticCaseConfirmationSchema.parse(
      await this.requestControl(session, path, undefined, signal)
    )
    this.requireCurrent(generation, signal)
    if (result.holdId !== holdId) throw new Error('Original diagnostic case ID mismatch')
    return Object.freeze(result)
  }
  /** Original metadata only; recovery never yields a gateway send capability. */
  async readNativeRequestHold(id: string): Promise<Readonly<NativeRequestHold>> {
    const path = nativeRequestHoldPath(id),
      generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controller?.signal
    if (!session || !signal || Date.parse(session.expiresAt) <= this.now())
      throw new Error('Request hold identity unavailable')
    this.requireCurrent(generation, signal)
    const original = nativeRequestHoldSchema.parse(
      await this.requestControl(session, path, undefined, signal)
    )
    this.requireCurrent(generation, signal)
    if (original.id !== id || original.owner.enterpriseId !== session.enterpriseId)
      throw new Error('Original request hold mismatch')
    return Object.freeze(original)
  }
  private async confirmNativeRequestHoldControl(
    input: NativeRequestHoldConfirmationInput,
    persistence: NativeHoldConfirmationPersistence
  ): Promise<NativeRequestHold> {
    const generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controlSignal(persistence.signal),
      proof = this.proof,
      key = this.privateKey
    if (
      !session ||
      !signal ||
      !proof ||
      !key ||
      Date.parse(session.expiresAt) <= this.now() ||
      Date.parse(proof.expiresAt) <= this.now()
    )
      throw new Error('Request hold signing identity unavailable')
    this.requireCurrent(generation, signal)
    const original = nativeRequestHoldSchema.parse(
      await this.requestControl(session, nativeRequestHoldPath(input.holdId), undefined, signal)
    )
    this.requireCurrent(generation, signal)
    if (
      original.id !== input.holdId ||
      original.ownerHash !== nativeRequestHoldOwnerHash(input.owner) ||
      original.nativeTurnId !== input.nativeTurnId ||
      original.requestDigest !== input.requestDigest ||
      original.owner.enterpriseId !== session.enterpriseId ||
      original.owner.sessionRef !== session.sessionRef ||
      original.owner.executionInstanceId !== proof.executionInstanceId ||
      original.owner.proofKeyFingerprint !== proof.keyFingerprint ||
      original.owner.publicKey !==
        createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64') ||
      original.state !== 'HELD' ||
      Date.parse(original.expiresAt) <= this.now() ||
      Date.parse(original.issuedAt) > this.now()
    )
      throw new Error('Request hold does not match retained Main context')
    const current = (): void => {
      this.requireCurrent(generation, signal)
      persistence.requireCurrent()
      if (
        Date.parse(original.expiresAt) <= this.now() ||
        Date.parse(proof.expiresAt) <= this.now() ||
        Date.parse(session.expiresAt) <= this.now()
      )
        throw new Error('Original request hold expired')
    }
    current()
    // Never re-sign an attempted hold, including disk failure or an unknown POST outcome.
    if (this.attemptedHolds.has(original.id) || this.attemptedHolds.size >= 16384)
      throw new Error(
        'Original request hold already attempted or capacity exhausted; query its metadata'
      )
    this.attemptedHolds.add(original.id)
    await persistence.beforeSign(Object.freeze(structuredClone(original)))
    current()
    const signature = sign(null, nativeRequestHoldConfirmationPayload(original), key).toString(
      'base64'
    )
    const confirmationHash = createHash('sha256').update(signature, 'ascii').digest('hex')
    await persistence.beforePost(confirmationHash)
    current()
    let raw: unknown
    try {
      raw = await this.requestControl(
        session,
        `${nativeRequestHoldPath(original.id)}:confirm`,
        { schemaVersion: 1, signature },
        signal
      )
    } catch {
      this.requireCurrent(generation, signal)
      raw = await this.requestControl(
        session,
        nativeRequestHoldPath(original.id),
        undefined,
        signal
      )
    }
    this.requireCurrent(generation, signal)
    const result = nativeRequestHoldSchema.parse(raw)
    if (
      nativeRequestHoldConfirmationPayload(result).compare(
        nativeRequestHoldConfirmationPayload(original)
      ) !== 0 ||
      result.confirmationHash !== confirmationHash ||
      BigInt(result.version) <= BigInt(original.version) ||
      result.state === 'HELD'
    )
      throw new Error('Request hold confirmation outcome unavailable; query the original hold')
    return result
  }
  /** Reduces only the original credential operation's rights; it needs no new qualification or native history. */
  async cleanupCredential(
    raw: DesktopCredentialCleanupInput,
    persistIntent: (intent: DesktopCredentialCleanupIntent) => Promise<void>
  ): Promise<Readonly<DesktopCredentialCleanupReceipt>> {
    const input = desktopCredentialCleanupInputSchema.parse(raw)
    const operation = this.cleanupCredentialControl(input, persistIntent)
    this.taskRequests.add(operation)
    try {
      return Object.freeze(await operation)
    } finally {
      this.taskRequests.delete(operation)
    }
  }
  /** Reads metadata for the fixed original cleanup, including after a fresh legal owner login. */
  async readCredentialCleanup(
    raw: DesktopCredentialCleanupIntent
  ): Promise<Readonly<DesktopCredentialCleanupReceipt>> {
    const intent = desktopCredentialCleanupIntentSchema.parse(raw),
      generation = this.generation
    await this.pending
    const signal = this.controller?.signal,
      session = this.session
    if (!signal || !session || Date.parse(session.expiresAt) <= this.now())
      throw new Error('Credential cleanup identity unavailable')
    this.requireCurrent(generation, signal)
    const receipt = desktopCredentialCleanupReceiptSchema.parse(
      await this.requestControl(
        session,
        `/desktop/ai/credential-cleanups/${intent.operationId}`,
        undefined,
        signal
      )
    )
    this.requireCurrent(generation, signal)
    this.requireCredentialCleanupReceipt(receipt, intent, session.enterpriseId)
    return Object.freeze(receipt)
  }
  /** Main-only original lifecycle report. The durable reservation must succeed before a challenge exists. */
  async recordGenerationLifecycle(
    raw: GenerationLifecycleIntent,
    sessionRef: string,
    persist: (intent: GenerationLifecycleIntent) => Promise<void>
  ): Promise<Readonly<GenerationLifecycleReceipt>> {
    const operation = this.recordGenerationLifecycleControl(
      generationLifecycleIntentSchema.parse(raw),
      sessionRef,
      persist
    )
    this.taskRequests.add(operation)
    try {
      return Object.freeze(await operation)
    } finally {
      this.taskRequests.delete(operation)
    }
  }
  private async recordGenerationLifecycleControl(
    intent: GenerationLifecycleIntent,
    sessionRef: string,
    persist: (intent: GenerationLifecycleIntent) => Promise<void>
  ): Promise<GenerationLifecycleReceipt> {
    const generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controller?.signal,
      proof = this.proof,
      key = this.privateKey
    if (
      !session ||
      !signal ||
      !proof ||
      !key ||
      session.sessionRef !== sessionRef ||
      proof.executionInstanceId !== intent.executionInstanceId ||
      Date.parse(session.expiresAt) <= this.now() ||
      Date.parse(proof.expiresAt) <= this.now()
    )
      throw new Error('Lifecycle identity unavailable')
    this.requireCurrent(generation, signal)
    await persist(intent)
    this.requireCurrent(generation, signal)
    const path = generationLifecyclePath(intent.taskId, intent.generation)
    const challenge = generationLifecycleChallengeSchema.parse(
      await this.requestControl(session, `${path}/challenges`, intent, signal)
    )
    this.requireCurrent(generation, signal)
    const issued = Date.parse(challenge.issuedAt),
      expires = Date.parse(challenge.expiresAt)
    if (
      challenge.enterpriseId !== session.enterpriseId ||
      challenge.sessionRef !== sessionRef ||
      challenge.executionInstanceId !== proof.executionInstanceId ||
      challenge.keyFingerprint !== proof.keyFingerprint ||
      challenge.operationId !== intent.operationId ||
      challenge.taskId !== intent.taskId ||
      challenge.generation !== intent.generation ||
      challenge.bodyHash !== generationLifecycleBodyHash(intent) ||
      issued > this.now() + 5000 ||
      expires <= this.now() ||
      expires <= issued ||
      expires - issued > 60_000 ||
      expires > Date.parse(session.expiresAt) ||
      expires > Date.parse(proof.expiresAt)
    )
      throw new Error('Lifecycle challenge differs from original Main identity')
    const signature = sign(null, generationLifecyclePayload(challenge), key).toString('base64')
    let raw: unknown
    try {
      raw = await this.requestControl(
        session,
        path,
        { intent, challengeId: challenge.challengeId, signature },
        signal
      )
    } catch {
      this.requireCurrent(generation, signal)
      raw = await this.requestControl(
        session,
        `/desktop/ai/generation-lifecycle-operations/${intent.operationId}`,
        undefined,
        signal
      )
    }
    this.requireCurrent(generation, signal)
    const receipt = generationLifecycleReceiptSchema.parse(raw)
    requireGenerationLifecycleReceipt(receipt, intent, session.enterpriseId, sessionRef)
    if (Date.parse(receipt.createdAt) < issued)
      throw new Error('Lifecycle receipt predates original challenge')
    return receipt
  }
  /** Current legal owner may read original metadata after restart; no challenge or signature is recreated. */
  async readGenerationLifecycle(
    raw: GenerationLifecycleIntent,
    sessionRef: string
  ): Promise<Readonly<GenerationLifecycleReceipt>> {
    const intent = generationLifecycleIntentSchema.parse(raw),
      generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controller?.signal
    if (!session || !signal || Date.parse(session.expiresAt) <= this.now())
      throw new Error('Lifecycle identity unavailable')
    this.requireCurrent(generation, signal)
    const receipt = generationLifecycleReceiptSchema.parse(
      await this.requestControl(
        session,
        `/desktop/ai/generation-lifecycle-operations/${intent.operationId}`,
        undefined,
        signal
      )
    )
    this.requireCurrent(generation, signal)
    requireGenerationLifecycleReceipt(receipt, intent, session.enterpriseId, sessionRef)
    return Object.freeze(receipt)
  }
  /** Main-only original closure report. The durable reservation must succeed before a challenge exists. */
  async recordGenerationClosure(
    raw: GenerationClosureIntent,
    sessionRef: string,
    persist: (intent: GenerationClosureIntent) => Promise<void>
  ): Promise<Readonly<GenerationClosureReceipt>> {
    const operation = this.recordGenerationClosureControl(
      generationClosureIntentSchema.parse(raw),
      sessionRef,
      persist
    )
    this.taskRequests.add(operation)
    try {
      return Object.freeze(await operation)
    } finally {
      this.taskRequests.delete(operation)
    }
  }
  private async recordGenerationClosureControl(
    intent: GenerationClosureIntent,
    sessionRef: string,
    persist: (intent: GenerationClosureIntent) => Promise<void>
  ): Promise<GenerationClosureReceipt> {
    const generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controller?.signal,
      proof = this.proof,
      key = this.privateKey
    if (
      !session ||
      !signal ||
      !proof ||
      !key ||
      session.sessionRef !== sessionRef ||
      proof.executionInstanceId !== intent.executionInstanceId ||
      Date.parse(session.expiresAt) <= this.now() ||
      Date.parse(proof.expiresAt) <= this.now()
    )
      throw new Error('Closure identity unavailable')
    this.requireCurrent(generation, signal)
    await persist(intent)
    this.requireCurrent(generation, signal)
    const path = generationClosurePath(intent.taskId, intent.generation)
    const challenge = generationClosureChallengeSchema.parse(
      await this.requestControl(session, `${path}/challenges`, intent, signal)
    )
    this.requireCurrent(generation, signal)
    const issued = Date.parse(challenge.issuedAt),
      expires = Date.parse(challenge.expiresAt)
    if (
      challenge.enterpriseId !== session.enterpriseId ||
      challenge.sessionRef !== sessionRef ||
      challenge.executionInstanceId !== proof.executionInstanceId ||
      challenge.keyFingerprint !== proof.keyFingerprint ||
      challenge.operationId !== intent.operationId ||
      challenge.taskId !== intent.taskId ||
      challenge.generation !== intent.generation ||
      challenge.bodyHash !== generationClosureBodyHash(intent) ||
      issued > this.now() + 5000 ||
      expires <= this.now() ||
      expires <= issued ||
      expires - issued > 60_000 ||
      expires > Date.parse(session.expiresAt) ||
      expires > Date.parse(proof.expiresAt)
    )
      throw new Error('Closure challenge differs from original Main identity')
    const signature = sign(null, generationClosurePayload(challenge), key).toString('base64')
    let raw: unknown
    try {
      raw = await this.requestControl(
        session,
        path,
        { intent, challengeId: challenge.challengeId, signature },
        signal
      )
    } catch {
      this.requireCurrent(generation, signal)
      raw = await this.requestControl(
        session,
        `/desktop/ai/generation-closure-operations/${intent.operationId}`,
        undefined,
        signal
      )
    }
    this.requireCurrent(generation, signal)
    const receipt = generationClosureReceiptSchema.parse(raw)
    requireGenerationClosureReceipt(receipt, intent, session.enterpriseId, sessionRef)
    if (Date.parse(receipt.createdAt) < issued)
      throw new Error('Closure receipt predates original challenge')
    return receipt
  }
  /** Current legal owner may read original metadata after restart; no challenge or signature is recreated. */
  async readGenerationClosure(
    raw: GenerationClosureIntent,
    sessionRef: string
  ): Promise<Readonly<GenerationClosureReceipt>> {
    const intent = generationClosureIntentSchema.parse(raw),
      generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controller?.signal
    if (!session || !signal || Date.parse(session.expiresAt) <= this.now())
      throw new Error('Closure identity unavailable')
    this.requireCurrent(generation, signal)
    const receipt = generationClosureReceiptSchema.parse(
      await this.requestControl(
        session,
        `/desktop/ai/generation-closure-operations/${intent.operationId}`,
        undefined,
        signal
      )
    )
    this.requireCurrent(generation, signal)
    requireGenerationClosureReceipt(receipt, intent, session.enterpriseId, sessionRef)
    return Object.freeze(receipt)
  }
  private async cleanupCredentialControl(
    input: DesktopCredentialCleanupInput,
    persistIntent: (intent: DesktopCredentialCleanupIntent) => Promise<void>
  ): Promise<DesktopCredentialCleanupReceipt> {
    const generation = this.generation
    await this.pending
    const signal = this.controller?.signal,
      session = this.session,
      proof = this.proof,
      key = this.privateKey
    if (
      !signal ||
      !session ||
      !proof ||
      !key ||
      Date.parse(proof.expiresAt) <= this.now() ||
      Date.parse(session.expiresAt) <= this.now()
    )
      throw new Error('Credential cleanup identity unavailable')
    this.requireCurrent(generation, signal)
    const intent: DesktopCredentialCleanupIntent = {
      schemaVersion: 1,
      ...input,
      executionInstanceId: proof.executionInstanceId
    }
    await persistIntent(intent)
    this.requireCurrent(generation, signal)
    const challenge = desktopCredentialCleanupChallengeSchema.parse(
      await this.requestControl(
        session,
        `/desktop/ai/tasks/${input.taskId}/credential-cleanup-challenges`,
        intent,
        signal
      )
    )
    this.requireCurrent(generation, signal)
    const issued = Date.parse(challenge.issuedAt),
      expires = Date.parse(challenge.expiresAt)
    if (
      challenge.enterpriseId !== session.enterpriseId ||
      challenge.sessionRef !== session.sessionRef ||
      challenge.executionInstanceId !== proof.executionInstanceId ||
      challenge.keyFingerprint !== proof.keyFingerprint ||
      challenge.operationId !== input.operationId ||
      challenge.taskId !== input.taskId ||
      challenge.credentialOperationId !== input.credentialOperationId ||
      challenge.bodyHash !== desktopCredentialCleanupBodyHash(intent) ||
      issued > this.now() + 5000 ||
      expires <= this.now() ||
      expires <= issued ||
      expires - issued > 60_000 ||
      expires > Date.parse(session.expiresAt) ||
      expires > Date.parse(proof.expiresAt)
    )
      throw new Error('Credential cleanup challenge differs from original Main identity')
    const signature = sign(null, desktopCredentialCleanupPayload(challenge), key).toString('base64')
    let raw: unknown
    try {
      raw = await this.requestControl(
        session,
        desktopCredentialCleanupPath(input.taskId),
        { ...intent, challengeId: challenge.challengeId, signature },
        signal
      )
    } catch {
      this.requireCurrent(generation, signal)
      raw = await this.requestControl(
        session,
        `/desktop/ai/credential-cleanups/${input.operationId}`,
        undefined,
        signal
      )
    }
    this.requireCurrent(generation, signal)
    const receipt = desktopCredentialCleanupReceiptSchema.parse(raw)
    this.requireCredentialCleanupReceipt(receipt, intent, session.enterpriseId)
    if (receipt.sessionRef !== session.sessionRef || Date.parse(receipt.createdAt) < issued)
      throw new Error('Credential cleanup receipt differs from original source')
    return receipt
  }
  private requireCredentialCleanupReceipt(
    receipt: DesktopCredentialCleanupReceipt,
    intent: DesktopCredentialCleanupIntent,
    enterpriseId: string
  ): void {
    if (
      receipt.enterpriseId !== enterpriseId ||
      receipt.operationId !== intent.operationId ||
      receipt.taskId !== intent.taskId ||
      receipt.executionInstanceId !== intent.executionInstanceId ||
      receipt.credentialOperationId !== intent.credentialOperationId ||
      receipt.bodyHash !== desktopCredentialCleanupBodyHash(intent)
    )
      throw new Error('Credential cleanup receipt differs from permanent original intent')
  }
  /** Original ISSUE control only. No Key material is requested or returned by this method. */
  async issueCredential(
    input: DesktopCredentialInput,
    persistIntent: (intent: DesktopCredentialIntent) => Promise<void>
  ): Promise<Readonly<DesktopCredentialReceipt>> {
    const parsed = desktopCredentialInputSchema.parse(input)
    if (parsed.action !== 'ISSUE') throw new Error('Credential issue action required')
    const operation = this.issueCredentialControl(parsed, persistIntent)
    this.taskRequests.add(operation)
    try {
      return Object.freeze(await operation)
    } finally {
      this.taskRequests.delete(operation)
    }
  }
  /** Main-only receipt/material input. Caller must persist the original CLAIM and own adoption/cleanup.
   * No Renderer route exposes this method until the native credential channel is available.
   */
  async claimCredential(
    input: DesktopCredentialInput,
    sourceExpiresAt: string,
    persistIntent: (intent: DesktopCredentialIntent) => Promise<void>,
    consume: (
      metadata: Readonly<EnterpriseCredentialDeliveryMetadata>,
      material: Uint8Array,
      signal: AbortSignal,
      receipt: Readonly<DesktopCredentialReceipt>
    ) => Promise<void>
  ): Promise<{
    receipt: Readonly<DesktopCredentialReceipt>
    delivery: 'CONSUMED' | 'UNCONFIRMED'
  }> {
    const parsed = desktopCredentialInputSchema.parse(input)
    if (parsed.action !== 'CLAIM') throw new Error('Credential claim action required')
    const deadline = Date.parse(z.string().datetime({ offset: true }).parse(sourceExpiresAt))
    if (deadline <= this.now()) throw new Error('Original credential source expired')
    const operation = this.claimCredentialControl(parsed, deadline, persistIntent, consume)
    this.taskRequests.add(operation)
    try {
      return await operation
    } finally {
      this.taskRequests.delete(operation)
    }
  }
  /** Metadata recovery under a current owner session. It cannot repeat issue/claim or recover a Key. */
  async readCredentialOperation(
    raw: DesktopCredentialIntent,
    caller?: AbortSignal
  ): Promise<Readonly<DesktopCredentialReceipt>> {
    const intent = desktopCredentialIntentSchema.parse(raw),
      generation = this.generation
    await this.pending
    const signal = this.controlSignal(caller),
      session = this.session
    if (!signal || !session || Date.parse(session.expiresAt) <= this.now())
      throw new Error('Credential identity unavailable')
    this.requireCurrent(generation, signal)
    const result = desktopCredentialReceiptSchema.parse(
      await this.requestControl(
        session,
        `/desktop/ai/credential-operations/${intent.operationId}`,
        undefined,
        signal
      )
    )
    this.requireCurrent(generation, signal)
    this.requireCredentialReceipt(result, intent, session.enterpriseId)
    return Object.freeze(result)
  }
  private async issueCredentialControl(
    input: DesktopCredentialInput,
    persistIntent: (intent: DesktopCredentialIntent) => Promise<void>
  ): Promise<DesktopCredentialReceipt> {
    const { generation, signal, session, intent, challenge, signature, issued } =
      await this.prepareCredentialControl(input, persistIntent)
    let raw: unknown
    try {
      raw = await this.requestControl(
        session,
        desktopCredentialPath(input.taskId, 'ISSUE'),
        { ...intent, challengeId: challenge.challengeId, signature },
        signal
      )
    } catch {
      this.requireCurrent(generation, signal)
      raw = await this.requestControl(
        session,
        `/desktop/ai/credential-operations/${input.operationId}`,
        undefined,
        signal
      )
    }
    this.requireCurrent(generation, signal)
    return this.currentCredentialReceipt(raw, intent, session, issued)
  }
  private async prepareCredentialControl(
    input: DesktopCredentialInput,
    persistIntent: (intent: DesktopCredentialIntent) => Promise<void>
  ): Promise<{
    generation: number
    signal: AbortSignal
    session: PrivateEnterpriseSession
    intent: DesktopCredentialIntent
    challenge: z.infer<typeof desktopCredentialChallengeSchema>
    signature: string
    issued: number
    proof: ExecutionIdentityProof
  }> {
    const generation = this.generation
    await this.pending
    const signal = this.controller?.signal,
      session = this.session,
      proof = this.proof,
      key = this.privateKey
    if (
      !signal ||
      !session ||
      !proof ||
      !key ||
      Date.parse(proof.expiresAt) <= this.now() ||
      Date.parse(session.expiresAt) <= this.now()
    )
      throw new Error('Credential identity unavailable')
    this.requireCurrent(generation, signal)
    const intent: DesktopCredentialIntent = {
      schemaVersion: 1,
      ...input,
      executionInstanceId: proof.executionInstanceId
    }
    await persistIntent(intent)
    this.requireCurrent(generation, signal)
    const challenge = desktopCredentialChallengeSchema.parse(
      await this.requestControl(
        session,
        `/desktop/ai/tasks/${input.taskId}/credential-challenges`,
        intent,
        signal
      )
    )
    this.requireCurrent(generation, signal)
    const issued = Date.parse(challenge.issuedAt),
      expires = Date.parse(challenge.expiresAt)
    if (
      challenge.enterpriseId !== session.enterpriseId ||
      challenge.sessionRef !== session.sessionRef ||
      challenge.executionInstanceId !== proof.executionInstanceId ||
      challenge.keyFingerprint !== proof.keyFingerprint ||
      challenge.operationId !== input.operationId ||
      challenge.taskId !== input.taskId ||
      challenge.action !== input.action ||
      challenge.bodyHash !== desktopCredentialBodyHash(intent) ||
      issued > this.now() + 5000 ||
      expires <= this.now() ||
      expires <= issued ||
      expires - issued > 60_000 ||
      expires > Date.parse(session.expiresAt) ||
      expires > Date.parse(proof.expiresAt)
    )
      throw new Error('Credential challenge differs from original Main identity')
    const signature = sign(null, desktopCredentialPayload(challenge), key).toString('base64')
    return {
      generation,
      signal,
      session,
      intent,
      challenge,
      signature,
      issued,
      proof
    }
  }
  private async claimCredentialControl(
    input: DesktopCredentialInput,
    sourceExpiresAt: number,
    persistIntent: (intent: DesktopCredentialIntent) => Promise<void>,
    consume: (
      metadata: Readonly<EnterpriseCredentialDeliveryMetadata>,
      material: Uint8Array,
      signal: AbortSignal,
      receipt: Readonly<DesktopCredentialReceipt>
    ) => Promise<void>
  ): Promise<{
    receipt: Readonly<DesktopCredentialReceipt>
    delivery: 'CONSUMED' | 'UNCONFIRMED'
  }> {
    const { generation, signal, session, intent, challenge, signature, issued, proof } =
      await this.prepareCredentialControl(input, persistIntent)
    const caller = AbortSignal.any([signal, AbortSignal.timeout(20_000)])
    const current = (): void => this.requireCurrent(generation, caller)
    const receipt = async (): Promise<DesktopCredentialReceipt> => {
      current()
      const raw = await this.requestControl(
        session,
        `/desktop/ai/credential-operations/${input.operationId}`,
        undefined,
        caller
      )
      current()
      return this.currentCredentialReceipt(raw, intent, session, issued)
    }
    let result: DesktopCredentialReceipt | undefined
    try {
      current()
      if (sourceExpiresAt <= this.now()) throw new Error('Original credential source expired')
      const base = normalizeEnterpriseBaseUrl(session.baseUrl, this.options.allowLoopback)
      // Separate byte reader: the generic control JSON reader must never parse a material response.
      const response = await (this.options.fetch ?? fetch)(
        `${base}${desktopCredentialPath(input.taskId, 'CLAIM')}`,
        {
          method: 'POST',
          redirect: 'error',
          credentials: 'omit',
          signal: caller,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token}`,
            'Cache-Control': 'no-store'
          },
          body: JSON.stringify({
            ...intent,
            challengeId: challenge.challengeId,
            signature
          })
        }
      )
      await consumeEnterpriseCredentialDelivery(
        response,
        {
          operationId: input.operationId,
          authorityExpiresAt: Math.min(
            sourceExpiresAt,
            Date.parse(session.expiresAt),
            Date.parse(proof.expiresAt)
          ),
          signal: caller,
          now: () => this.now(),
          requireCurrent: current
        },
        async (metadata, material, callbackSignal) => {
          result = await receipt()
          if (result.state !== 'ACCEPTED' || result.credential.state !== 'ACTIVE')
            throw new Error('Original claim metadata unavailable')
          current()
          if (
            callbackSignal.aborted ||
            Date.parse(metadata.expiresAt) <= this.now() ||
            sourceExpiresAt <= this.now()
          )
            throw new Error('Original credential source expired')
          await consume(metadata, material, callbackSignal, Object.freeze(result))
        }
      )
      current()
      if (!result) throw new Error('Original claim metadata unavailable')
      return { receipt: Object.freeze(result), delivery: 'CONSUMED' }
    } catch {
      // The signed POST and material callback are never repeated. Recovery has no material rights.
      current()
      return {
        receipt: Object.freeze(await receipt()),
        delivery: 'UNCONFIRMED'
      }
    }
  }
  private currentCredentialReceipt(
    raw: unknown,
    intent: DesktopCredentialIntent,
    session: PrivateEnterpriseSession,
    issued: number
  ): DesktopCredentialReceipt {
    const result = desktopCredentialReceiptSchema.parse(raw)
    this.requireCredentialReceipt(result, intent, session.enterpriseId)
    if (result.sessionRef !== session.sessionRef || Date.parse(result.createdAt) < issued)
      throw new Error('Credential receipt differs from original source')
    return result
  }
  private requireCredentialReceipt(
    result: DesktopCredentialReceipt,
    intent: DesktopCredentialIntent,
    enterpriseId: string
  ): void {
    if (
      result.enterpriseId !== enterpriseId ||
      result.bodyHash !== desktopCredentialBodyHash(intent) ||
      result.operationId !== intent.operationId ||
      result.taskId !== intent.taskId ||
      result.expectedVersion !== intent.expectedVersion ||
      result.executionInstanceId !== intent.executionInstanceId ||
      result.preparationOperationId !== intent.preparationOperationId ||
      result.action !== intent.action
    )
      throw new Error('Credential receipt differs from permanent original intent')
  }
  async readCurrentTask(
    original: DesktopTaskReceipt,
    caller?: AbortSignal
  ): Promise<Readonly<DesktopCurrentTask>> {
    const generation = this.generation
    await this.pending
    const signal = this.controlSignal(caller),
      session = this.session
    if (!signal || !session || Date.parse(session.expiresAt) <= this.now())
      throw new Error('Task identity unavailable')
    this.requireCurrent(generation, signal)
    const task = desktopCurrentTaskSchema.parse(
      await this.requestControl(session, `/desktop/ai/tasks/${original.taskId}`, undefined, signal)
    )
    this.requireCurrent(generation, signal)
    if (
      task.enterpriseId !== session.enterpriseId ||
      [
        'taskId',
        'operationId',
        'clientTaskId',
        'nativeThreadId',
        'createdSessionRef',
        'createdInstanceId'
      ].some(
        (field) =>
          task[field as keyof DesktopCurrentTask] !== original[field as keyof DesktopTaskReceipt]
      )
    )
      throw new Error('Current task differs from permanent owner receipt')
    return Object.freeze(task)
  }
  /** Read the current original task clock; a fresh login cannot adopt an old generation. */
  async readTaskExecutionDeadline(
    original: DesktopTaskReceipt,
    prepared: DesktopGenerationReceipt
  ): Promise<LocalTaskExecutionDeadline> {
    const generation = this.generation
    await this.pending
    const signal = this.controller?.signal,
      session = this.session,
      proof = this.currentProof
    if (
      !signal ||
      !session ||
      !proof ||
      Date.parse(session.expiresAt) <= this.now() ||
      prepared.state !== 'PREPARED'
    )
      throw new Error('Task deadline identity unavailable')
    this.requireCurrent(generation, signal)
    const startedAt = this.now()
    const deadline = taskExecutionDeadlineSchema.parse(
      await this.requestControl(
        session,
        `/desktop/ai/tasks/${original.taskId}/execution-deadline`,
        undefined,
        signal
      )
    )
    this.requireCurrent(generation, signal)
    if (
      deadline.enterpriseId !== session.enterpriseId ||
      deadline.enterpriseId !== original.enterpriseId ||
      deadline.sessionRef !== session.sessionRef ||
      deadline.sessionRef !== prepared.sessionRef ||
      deadline.executionInstanceId !== proof.executionInstanceId ||
      deadline.executionInstanceId !== prepared.executionInstanceId ||
      deadline.taskId !== original.taskId ||
      deadline.taskId !== prepared.taskId ||
      deadline.nativeThreadId !== original.nativeThreadId ||
      deadline.nativeThreadId !== prepared.nativeThreadId ||
      deadline.preparationOperationId !== prepared.operationId ||
      deadline.generation !== prepared.preparation.generation ||
      deadline.taskVersion !== prepared.version
    )
      throw new Error('Task deadline differs from original preparation')
    // Charge the entire round trip. A slow local wall clock cannot extend the server's remaining duration.
    const localExpiresAt = new Date(
      Math.min(
        Date.parse(deadline.expiresAt),
        startedAt + Date.parse(deadline.expiresAt) - Date.parse(deadline.observedAt)
      )
    ).toISOString()
    if (Date.parse(localExpiresAt) <= this.now()) throw new Error('Task active time exhausted')
    return Object.freeze({ original: Object.freeze(deadline), localExpiresAt })
  }
  /** Persist the fixed intent before obtaining a challenge. A lost acknowledgment is recovered by GET, never signed POST replay. */
  async prepareGeneration(
    input: DesktopGenerationInput,
    persist: (intent: DesktopGenerationIntent) => Promise<void>
  ): Promise<Readonly<DesktopGenerationReceipt>> {
    const operation = this.prepareGenerationControl(
      desktopGenerationInputSchema.parse(input),
      persist
    )
    this.taskRequests.add(operation)
    try {
      return Object.freeze(await operation)
    } finally {
      this.taskRequests.delete(operation)
    }
  }
  async readGenerationOperation(
    intent: DesktopGenerationIntent
  ): Promise<Readonly<DesktopGenerationReceipt>> {
    const generation = this.generation
    await this.pending
    const signal = this.controller?.signal,
      session = this.session
    if (!signal || !session || Date.parse(session.expiresAt) <= this.now())
      throw new Error('Generation identity unavailable')
    this.requireCurrent(generation, signal)
    const result = desktopGenerationReceiptSchema.parse(
      await this.requestControl(
        session,
        `/desktop/ai/operations/${intent.operationId}`,
        undefined,
        signal
      )
    )
    this.requireCurrent(generation, signal)
    this.requireGenerationReceipt(result, intent, session.enterpriseId)
    return Object.freeze(result)
  }
  private async prepareGenerationControl(
    input: DesktopGenerationInput,
    persist: (intent: DesktopGenerationIntent) => Promise<void>
  ): Promise<DesktopGenerationReceipt> {
    const generation = this.generation
    await this.pending
    const signal = this.controller?.signal,
      session = this.session,
      proof = this.proof,
      key = this.privateKey
    if (!signal || !session || !proof || !key || Date.parse(proof.expiresAt) <= this.now())
      throw new Error('Generation identity unavailable')
    this.requireCurrent(generation, signal)
    const intent: DesktopGenerationIntent = {
      schemaVersion: 1,
      ...input,
      executionInstanceId: proof.executionInstanceId
    }
    await persist(intent)
    this.requireCurrent(generation, signal)
    const path = desktopGenerationPath(input.taskId)
    const challenge = desktopGenerationChallengeSchema.parse(
      await this.requestControl(session, `${path}/challenges`, intent, signal)
    )
    this.requireCurrent(generation, signal)
    const issued = Date.parse(challenge.issuedAt),
      expires = Date.parse(challenge.expiresAt)
    if (
      challenge.enterpriseId !== session.enterpriseId ||
      challenge.sessionRef !== session.sessionRef ||
      challenge.executionInstanceId !== proof.executionInstanceId ||
      challenge.keyFingerprint !== proof.keyFingerprint ||
      challenge.operationId !== input.operationId ||
      challenge.taskId !== input.taskId ||
      challenge.bodyHash !== desktopGenerationBodyHash(intent) ||
      issued > this.now() + 5000 ||
      expires <= this.now() ||
      expires <= issued ||
      expires - issued > 60_000 ||
      expires > Date.parse(session.expiresAt) ||
      expires > Date.parse(proof.expiresAt)
    )
      throw new Error('Generation challenge differs from original Main intent')
    const signature = sign(null, desktopGenerationPayload(challenge), key).toString('base64')
    let raw: unknown
    try {
      raw = await this.requestControl(
        session,
        path,
        { ...intent, challengeId: challenge.challengeId, signature },
        signal
      )
    } catch {
      this.requireCurrent(generation, signal)
      raw = await this.requestControl(
        session,
        `/desktop/ai/operations/${input.operationId}`,
        undefined,
        signal
      )
    }
    this.requireCurrent(generation, signal)
    const result = desktopGenerationReceiptSchema.parse(raw)
    this.requireGenerationReceipt(result, intent, session.enterpriseId)
    if (result.sessionRef !== session.sessionRef || Date.parse(result.createdAt) < issued)
      throw new Error('Generation receipt differs from original source')
    return result
  }
  private requireGenerationReceipt(
    result: DesktopGenerationReceipt,
    intent: DesktopGenerationIntent,
    enterpriseId: string
  ): void {
    if (
      result.enterpriseId !== enterpriseId ||
      result.bodyHash !== desktopGenerationBodyHash(intent) ||
      result.operationId !== intent.operationId ||
      result.taskId !== intent.taskId ||
      result.expectedVersion !== intent.expectedVersion ||
      result.nativeThreadId !== intent.nativeThreadId ||
      result.executionInstanceId !== intent.executionInstanceId ||
      (result.state === 'PREPARED' &&
        (intent.selection === null ||
          result.preparation.generation !==
            (BigInt(intent.resumeFromGeneration ?? '0') + 1n).toString() ||
          intent.contextMode !== 'REUSE'))
    )
      throw new Error('Generation receipt differs from permanent original intent')
  }
  /** Main-only metadata registration. The caller must separately establish native-thread ownership and execution qualification. */
  async createTask(input: DesktopTaskInput): Promise<Readonly<DesktopTaskReceipt>> {
    const operation = this.createTaskMetadata(desktopTaskInputSchema.parse(input))
    this.taskRequests.add(operation)
    try {
      return Object.freeze(await operation)
    } finally {
      this.taskRequests.delete(operation)
    }
  }
  /** Recovery reads the original operation under the current permanent owner; it grants no execution permission. */
  async readTaskOperation(input: DesktopTaskInput): Promise<Readonly<DesktopTaskReceipt>> {
    const parsed = desktopTaskInputSchema.parse(input),
      generation = this.generation
    await this.pending
    const signal = this.controller?.signal,
      session = this.session
    if (!signal || !session || Date.parse(session.expiresAt) <= this.now())
      throw new Error('Task identity unavailable')
    this.requireCurrent(generation, signal)
    const receipt = desktopTaskReceiptSchema.parse(
      await this.requestControl(
        session,
        `/desktop/ai/operations/${parsed.operationId}`,
        undefined,
        signal
      )
    )
    this.requireCurrent(generation, signal)
    if (
      receipt.enterpriseId !== session.enterpriseId ||
      receipt.operationId !== parsed.operationId ||
      receipt.clientTaskId !== parsed.clientTaskId ||
      receipt.nativeThreadId !== parsed.nativeThreadId
    )
      throw new Error('Task operation does not match permanent owner association')
    return Object.freeze(receipt)
  }
  private async createTaskMetadata(input: DesktopTaskInput): Promise<DesktopTaskReceipt> {
    const generation = this.generation
    await this.pending
    const signal = this.controller?.signal,
      session = this.session,
      proof = this.proof,
      key = this.privateKey
    if (!signal || !session || !proof || !key || Date.parse(proof.expiresAt) <= this.now())
      throw new Error('Task identity unavailable')
    this.requireCurrent(generation, signal)
    const intent: DesktopTaskIntent = {
      schemaVersion: 1,
      ...input,
      executionInstanceId: proof.executionInstanceId
    }
    const challenge = desktopTaskChallengeSchema.parse(
      await this.requestControl(session, '/desktop/ai/tasks/challenges', intent, signal)
    )
    this.requireCurrent(generation, signal)
    const issued = Date.parse(challenge.issuedAt),
      expires = Date.parse(challenge.expiresAt)
    if (
      challenge.enterpriseId !== session.enterpriseId ||
      challenge.sessionRef !== session.sessionRef ||
      challenge.executionInstanceId !== proof.executionInstanceId ||
      challenge.keyFingerprint !== proof.keyFingerprint ||
      challenge.operationId !== input.operationId ||
      challenge.bodyHash !== desktopTaskBodyHash(intent) ||
      issued > this.now() + 5000 ||
      expires <= this.now() ||
      expires <= issued ||
      expires - issued > 60_000 ||
      expires > Date.parse(session.expiresAt)
    )
      throw new Error('Task challenge does not match original Main identity')
    const signature = sign(null, desktopTaskPayload(challenge), key).toString('base64')
    let raw: unknown
    try {
      raw = await this.requestControl(
        session,
        desktopTaskCreatePath,
        { ...intent, challengeId: challenge.challengeId, signature },
        signal
      )
    } catch {
      this.requireCurrent(generation, signal)
      raw = await this.requestControl(
        session,
        `/desktop/ai/operations/${input.operationId}`,
        undefined,
        signal
      )
    }
    this.requireCurrent(generation, signal)
    const receipt = desktopTaskReceiptSchema.parse(raw)
    if (
      receipt.taskId !== challenge.taskId ||
      receipt.operationId !== input.operationId ||
      receipt.clientTaskId !== input.clientTaskId ||
      receipt.nativeThreadId !== input.nativeThreadId ||
      receipt.enterpriseId !== session.enterpriseId ||
      receipt.createdSessionRef !== session.sessionRef ||
      receipt.createdInstanceId !== proof.executionInstanceId
    )
      throw new Error('Task receipt does not match original Main intent')
    return receipt
  }
  /** Called only after Main has validated the original me and stored the current NORMAL session. */
  updateSession(session: PrivateEnterpriseSession | null): void {
    if (this.disposed) return
    if (session?.purpose !== 'NORMAL') {
      this.clear()
      return
    }
    if (
      this.session &&
      ['sessionRef', 'enterpriseId', 'baseUrl', 'token', 'expiresAt'].every(
        (field) =>
          this.session![field as keyof PrivateEnterpriseSession] ===
          session[field as keyof PrivateEnterpriseSession]
      )
    )
      return
    this.clear()
    this.session = { ...session, user: { ...session.user } }
    this.controller = new AbortController()
    const generation = this.generation,
      signal = this.controller.signal
    this.pending = this.establish(this.session, generation, signal).catch(() => {
      if (generation === this.generation) {
        this.privateKey = undefined
        this.proof = undefined
      }
      // Identity proof failure leaves managed execution unavailable; it does not break ordinary account actions.
    })
  }
  async shutdown(): Promise<void> {
    this.disposed = true
    this.clear()
    await Promise.allSettled([this.pending, ...this.taskRequests])
  }
  private clear(): void {
    this.governanceFeedbackController?.abort()
    this.governanceFeedbackController = undefined
    this.governanceFeedbackSequence = 0n
    this.generation++
    this.controller?.abort()
    this.controller = undefined
    this.session = undefined
    this.privateKey = undefined
    this.proof = undefined
  }
  private now(): number {
    return (this.options.now ?? Date.now)()
  }
  /** A turn may withdraw its control requests without replacing the current login identity. */
  private controlSignal(caller?: AbortSignal): AbortSignal | undefined {
    const identity = this.controller?.signal
    return identity && caller ? AbortSignal.any([identity, caller]) : identity
  }
  private requireCurrent(generation: number, signal: AbortSignal): void {
    if (generation !== this.generation || signal.aborted || this.disposed)
      throw new Error('Execution identity changed')
  }
  private async establish(
    session: PrivateEnterpriseSession,
    generation: number,
    signal: AbortSignal
  ): Promise<void> {
    const pair = generateKeyPairSync('ed25519')
    this.privateKey = pair.privateKey
    const publicKey = pair.publicKey.export({ type: 'spki', format: 'der' })
    const fingerprint = createHash('sha256').update(publicKey).digest('hex'),
      requestId = randomUUID()
    const challenge = challengeSchema.parse(
      await this.request(
        session,
        '/challenges',
        {
          schemaVersion: 1,
          requestId,
          publicKey: publicKey.toString('base64')
        },
        signal
      )
    )
    this.requireCurrent(generation, signal)
    const issued = Date.parse(challenge.issuedAt),
      expires = Date.parse(challenge.expiresAt)
    if (
      challenge.sessionRef !== session.sessionRef ||
      challenge.enterpriseId !== session.enterpriseId ||
      challenge.requestId !== requestId ||
      challenge.keyFingerprint !== fingerprint ||
      challenge.bodyHash !== executionRegistrationBodyHash(challenge.challengeId) ||
      issued > this.now() + 5000 ||
      expires <= this.now() ||
      expires <= issued ||
      expires - issued > 60_000 ||
      expires > Date.parse(session.expiresAt)
    )
      throw new Error('Execution challenge does not match Main identity')
    const signature = sign(null, executionProofPayload(challenge), this.privateKey!).toString(
      'base64'
    )
    let raw: unknown
    try {
      raw = await this.request(
        session,
        '/registrations',
        { schemaVersion: 1, challengeId: challenge.challengeId, signature },
        signal
      )
    } catch {
      this.requireCurrent(generation, signal)
      // A registration may have committed. Query its original server-selected ID rather than resend a signature.
      raw = await this.request(session, `/${challenge.executionInstanceId}`, undefined, signal)
    }
    this.requireCurrent(generation, signal)
    const proof = proofSchema.parse(raw)
    if (
      proof.executionInstanceId !== challenge.executionInstanceId ||
      proof.sessionRef !== session.sessionRef ||
      proof.enterpriseId !== session.enterpriseId ||
      proof.keyFingerprint !== fingerprint ||
      proof.expiresAt !== session.expiresAt ||
      Date.parse(proof.registeredAt) < issued ||
      Date.parse(proof.registeredAt) >= expires ||
      Date.parse(proof.expiresAt) <= this.now()
    )
      throw new Error('Execution registration does not match its original challenge')
    this.proof = proof
  }
  private async request(
    session: PrivateEnterpriseSession,
    path: string,
    body: Record<string, unknown> | undefined,
    caller: AbortSignal
  ): Promise<unknown> {
    if (!['/challenges', '/registrations'].includes(path) && !/^\/[0-9a-f-]{36}$/.test(path))
      throw new Error('Invalid execution identity route')
    return this.requestControl(session, `/desktop/ai/instances${path}`, body, caller)
  }
  private async requestControl(
    session: PrivateEnterpriseSession,
    path: string,
    body: Record<string, unknown> | undefined,
    caller: AbortSignal
  ): Promise<unknown> {
    const post = [
      '/desktop/ai/instances/challenges',
      registrationPath,
      governanceLoadFeedbackPath,
      '/desktop/ai/tasks/challenges',
      desktopTaskCreatePath
    ]
    const bootstrap = path.startsWith('/desktop/ai/native-bootstrap-config?')
    if (bootstrap) {
      const params = new URLSearchParams(path.slice(path.indexOf('?') + 1))
      if (params.get('schemaVersion') !== '1') throw new Error('Invalid Main bootstrap route')
      const input = nativeThreadBootstrapQuerySchema.parse({
        ...Object.fromEntries(params),
        schemaVersion: 1
      })
      if (body || nativeThreadBootstrapConfigPath(input) !== path)
        throw new Error('Invalid Main bootstrap route')
    }
    const diagnosticBootstrap = path.startsWith('/desktop/ai/native-diagnostic-bootstrap?')
    if (diagnosticBootstrap) {
      const params = new URLSearchParams(path.slice(path.indexOf('?') + 1))
      if (params.get('schemaVersion') !== '1')
        throw new Error('Invalid Main diagnostic bootstrap route')
      const input = nativeDiagnosticBootstrapQuerySchema.parse({
        ...Object.fromEntries(params),
        schemaVersion: 1
      })
      if (body || nativeDiagnosticBootstrapPath(input) !== path)
        throw new Error('Invalid Main diagnostic bootstrap route')
    }
    const discovery = path.startsWith('/desktop/ai/native-request-holds?')
    if (discovery) {
      const params = new URLSearchParams(path.slice(path.indexOf('?') + 1))
      const input = nativeRequestHoldDiscoveryInputSchema.parse(Object.fromEntries(params))
      if (body || nativeRequestHoldDiscoveryPath(input) !== path)
        throw new Error('Invalid Main discovery route')
    }
    const diagnosticDiscovery = path.startsWith('/desktop/ai/native-diagnostic-holds?')
    if (diagnosticDiscovery) {
      const params = new URLSearchParams(path.slice(path.indexOf('?') + 1))
      const input = nativeDiagnosticHoldDiscoveryInputSchema.parse(Object.fromEntries(params))
      if (body || nativeDiagnosticHoldDiscoveryPath(input) !== path)
        throw new Error('Invalid Main diagnostic discovery route')
    }
    if (
      body
        ? !post.includes(path) &&
          !/^\/desktop\/ai\/native-request-holds\/[0-9a-f-]{36}:confirm$/.test(path) &&
          !/^\/desktop\/ai\/native-diagnostic-holds\/[0-9a-f-]{36}:confirm$/.test(path) &&
          !/^\/desktop\/ai\/tasks\/[0-9a-f-]{36}\/generations\/[1-9][0-9]{0,18}\/(?:lifecycle|closure)(?:\/challenges)?$/.test(
            path
          ) &&
          !/^\/desktop\/ai\/tasks\/[0-9a-f-]{36}\/generations(?:\/challenges)?$/.test(path) &&
          !/^\/desktop\/ai\/tasks\/[0-9a-f-]{36}\/(credential-challenges|credential-cleanup-challenges|credentials:(?:issue|revoke))$/.test(
            path
          )
        : !bootstrap &&
          !diagnosticBootstrap &&
          !discovery &&
          !diagnosticDiscovery &&
          !/^\/desktop\/ai\/native-diagnostic-holds\/[0-9a-f-]{36}\/confirmation$/.test(path) &&
          !/^\/desktop\/ai\/tasks\/[0-9a-f-]{36}\/execution-deadline$/.test(path) &&
          !/^\/desktop\/ai\/(instances|operations|tasks|credential-operations|credential-cleanups|native-request-holds|generation-lifecycle-operations|generation-closure-operations)\/[0-9a-f-]{36}$/.test(
            path
          )
    )
      throw new Error('Invalid Main control route')
    const base = normalizeEnterpriseBaseUrl(session.baseUrl, this.options.allowLoopback)
    const signal = AbortSignal.any([caller, AbortSignal.timeout(20_000)])
    const response = await (this.options.fetch ?? fetch)(`${base}${path}`, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      credentials: 'omit',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new Error('Execution identity unavailable')
    }
    const reader = response.body?.getReader()
    if (!reader) throw new Error('Execution identity response unavailable')
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      for (;;) {
        const part = await reader.read()
        if (part.done) break
        size += part.value.length
        if (size > 16_384) throw new Error('Execution identity response too large')
        chunks.push(part.value)
      }
    } finally {
      await reader.cancel().catch(() => undefined)
    }
    return z
      .object({ code: z.literal(200), msg: z.string(), data: z.unknown() })
      .strict()
      .parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))))
      .data
  }
}

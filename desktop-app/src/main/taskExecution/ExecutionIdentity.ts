import {
  generationClosureIntentSchema,
  generationClosureReceiptSchema,
  requireGenerationClosureReceipt,
  type GenerationClosureIntent,
  type GenerationClosureReceipt
} from './GenerationClosure'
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
} from './GenerationLifecycle'
import { createHash, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto'
import { z } from 'zod'
import type { PrivateSession } from '../auth/SessionStore'
import { normalizeBackendBaseUrl } from '../auth/AuthService'
import {
  desktopTaskInputSchema,
  desktopTaskReceiptSchema,
  type DesktopTaskInput,
  type DesktopTaskReceipt
} from './DesktopTaskProof'
import {
  desktopGenerationReceiptSchema,
  desktopGenerationBodyHash,
  type DesktopGenerationIntent,
  type DesktopGenerationReceipt
} from './DesktopGenerationProof'
import {
  desktopCredentialIntentSchema,
  desktopCredentialReceiptSchema,
  desktopCredentialBodyHash,
  type DesktopCredentialIntent,
  type DesktopCredentialReceipt
} from './DesktopCredentialProof'
import {
  consumeEnterpriseCredentialDelivery,
  type CredentialDeliveryMetadata
} from './CredentialDelivery'
import {
  desktopCredentialReplacementIntentSchema,
  desktopCredentialReplacementReceiptSchema,
  requireDesktopCredentialReplacementReceipt,
  desktopReplacementKeyIntentSchema,
  desktopReplacementKeyReceiptSchema,
  requireDesktopReplacementKeyReceipt,
  type DesktopCredentialReplacementIntent,
  type DesktopCredentialReplacementReceipt,
  type DesktopReplacementKeyIntent,
  type DesktopReplacementKeyReceipt
} from './DesktopCredentialReplacementProof'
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
} from './DesktopCredentialCleanupProof'

import {
  nativeRequestHoldSchema,
  nativeRequestHoldPath,
  type NativeRequestHold
} from './NativeRequestHoldProof'

import {
  nativeRequestRegistrationPath,
  nativeRequestSnapshotSchema,
  type NativeRequestSnapshot
} from './NativeRequestRegistration'

import {
  nativeDiagnosticHoldSchema,
  nativeDiagnosticHoldDiscoveryInputSchema,
  nativeDiagnosticHoldDiscoverySchema,
  nativeDiagnosticHoldDiscoveryPath,
  type NativeDiagnosticHold,
  type NativeDiagnosticHoldDiscoveryInput
} from './NativeDiagnosticHoldProof'
import {
  nativeDiagnosticCallCaseSchema,
  nativeDiagnosticCaseConfirmationSchema,
  nativeDiagnosticCaseConfirmationPath,
  nativeDiagnosticCaseConfirmationReadPath,
  nativeDiagnosticCaseConfirmationPayload,
  type NativeDiagnosticCallCase,
  type NativeDiagnosticCaseConfirmation
} from './NativeDiagnosticCaseProof'
import {
  nativeDiagnosticBootstrapInputSchema,
  nativeDiagnosticBootstrapQuerySchema,
  nativeDiagnosticBootstrapConfigSchema,
  nativeDiagnosticBootstrapPath,
  type NativeDiagnosticBootstrapInput,
  type NativeDiagnosticBootstrapConfig
} from './NativeDiagnosticBootstrap'
import {
  nativeDiagnosticKeyDeliverySchema,
  nativeDiagnosticKeyReadPath,
  nativeDiagnosticKeyClaimPath,
  nativeDiagnosticKeyClaimPayload,
  type NativeDiagnosticKeyDelivery,
  type NativeDiagnosticKeyClaimPersistence
} from './NativeDiagnosticKeyClaim'

import {
  nativeDiagnosticOutcome,
  nativeDiagnosticOutcomePayload,
  nativeDiagnosticResultPath,
  nativeDiagnosticResultReceiptSchema,
  type NativeDiagnosticOutcome,
  type NativeDiagnosticResultReceipt
} from './NativeDiagnosticOutcomeProof'
import type { NativeDiagnosticSuiteRun } from './NativeDiagnosticSuiteState'

export type NativeDiagnosticCasePersistence = {
  signal?: AbortSignal
  requireCurrent(): void
  beforeSign(
    original: Readonly<NativeDiagnosticHold>,
    caseId: NativeDiagnosticCallCase
  ): Promise<void>
  beforePost(signatureHash: string): Promise<void>
}

export type NativeDiagnosticResultPersistence = {
  signal?: AbortSignal
  requireCurrent(): void
  beforeSign(outcome: Readonly<NativeDiagnosticOutcome>): Promise<void>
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
export class ExecutionIdentity {
  private session?: PrivateSession
  private privateKey?: KeyObject
  private controller?: AbortController
  private pending: Promise<void> = Promise.resolve()
  private generation = 0
  private disposed = false
  private proof?: ExecutionIdentityProof
  private readonly attemptedDiagnosticHolds = new Set<string>()
  private readonly attemptedDiagnosticKeys = new Set<string>()
  private readonly attemptedDiagnosticResults = new Set<string>()
  private readonly taskRequests = new Set<Promise<unknown>>()
  constructor(
    private readonly options: {
      allowLoopback: boolean
      /** Ordinary login performs no V1 registration; retained cleanup/administrator diagnostics may establish it. */
      legacyMaintenanceOnly?: true
      fetch?: typeof fetch
      now?: () => number
    }
  ) {}

  get currentProof(): Readonly<ExecutionIdentityProof> | undefined {
    return this.proof ? Object.freeze({ ...this.proof }) : undefined
  }
  private async establishForMaintenance(): Promise<void> {
    if (this.options.legacyMaintenanceOnly) {
      const session = this.session,
        signal = this.controller?.signal,
        generation = this.generation
      if (!session || !signal) throw new Error('Maintenance identity unavailable')
      this.requireCurrent(generation, signal)
      if (!this.privateKey)
        this.pending = this.establish(session, generation, signal).catch(() => {
          if (generation === this.generation) {
            this.privateKey = undefined
            this.proof = undefined
          }
        })
    }
    await this.pending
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
  /** Recovery reads the original state with the current Main identity; it never attempts material delivery. */
  async readNativeDiagnosticKeyDelivery(
    raw: NativeDiagnosticBootstrapInput
  ): Promise<Readonly<NativeDiagnosticKeyDelivery>> {
    const input = nativeDiagnosticBootstrapInputSchema.parse(raw)
    const operation = this.readNativeDiagnosticKeyDeliveryControl(input)
    this.taskRequests.add(operation)
    try {
      return await operation
    } finally {
      this.taskRequests.delete(operation)
    }
  }
  private async readNativeDiagnosticKeyDeliveryControl(
    input: NativeDiagnosticBootstrapInput
  ): Promise<Readonly<NativeDiagnosticKeyDelivery>> {
    const generation = this.generation
    await this.pending
    const session = this.session,
      proof = this.proof,
      signal = this.controller?.signal
    if (
      !session ||
      !proof ||
      !signal ||
      session.user.role !== 'ENTERPRISE_ADMIN' ||
      Math.min(Date.parse(session.expiresAt), Date.parse(proof.expiresAt)) <= this.now()
    )
      throw new Error('Diagnostic Key readback identity unavailable')
    this.requireCurrent(generation, signal)
    const result = nativeDiagnosticKeyDeliverySchema.parse(
      await this.requestControl(
        session,
        nativeDiagnosticKeyReadPath(input.operationId, proof.executionInstanceId),
        undefined,
        signal
      )
    )
    this.requireCurrent(generation, signal)
    if (Math.min(Date.parse(session.expiresAt), Date.parse(proof.expiresAt)) <= this.now())
      throw new Error('Diagnostic Key readback identity expired')
    if (result.operationId !== input.operationId)
      throw new Error('Diagnostic Key readback differs from original operation')
    return Object.freeze(result)
  }
  /** Main-only byte delivery. The retained bootstrap and durable claim intent precede the single POST. */
  async claimNativeDiagnosticKey(
    raw: NativeDiagnosticBootstrapConfig,
    persistence: NativeDiagnosticKeyClaimPersistence,
    consume: (
      metadata: Readonly<CredentialDeliveryMetadata>,
      material: Uint8Array,
      signal: AbortSignal
    ) => Promise<void>
  ): Promise<{
    delivery: 'CONSUMED' | 'UNCONFIRMED'
    receipt: Readonly<NativeDiagnosticKeyDelivery>
  }> {
    const config = nativeDiagnosticBootstrapConfigSchema.parse(raw)
    const operation = this.claimNativeDiagnosticKeyControl(config, persistence, consume)
    this.taskRequests.add(operation)
    try {
      return await operation
    } finally {
      this.taskRequests.delete(operation)
    }
  }
  private async claimNativeDiagnosticKeyControl(
    config: NativeDiagnosticBootstrapConfig,
    persistence: NativeDiagnosticKeyClaimPersistence,
    consume: (
      metadata: Readonly<CredentialDeliveryMetadata>,
      material: Uint8Array,
      signal: AbortSignal
    ) => Promise<void>
  ): Promise<{
    delivery: 'CONSUMED' | 'UNCONFIRMED'
    receipt: Readonly<NativeDiagnosticKeyDelivery>
  }> {
    const generation = this.generation
    await this.pending
    const session = this.session,
      proof = this.proof,
      privateKey = this.privateKey,
      identitySignal = this.controller?.signal
    if (!session || !proof || !privateKey || !identitySignal)
      throw new Error('Diagnostic Key identity unavailable')
    const signal = AbortSignal.any([
      identitySignal,
      AbortSignal.timeout(20_000),
      ...(persistence.signal ? [persistence.signal] : [])
    ])
    const current = (): void => {
      this.requireCurrent(generation, signal)
      persistence.requireCurrent()
      if (
        session.user.role !== 'ENTERPRISE_ADMIN' ||
        config.enterpriseId !== session.enterpriseId ||
        config.subjectId !== session.user.id ||
        config.sessionRef !== session.sessionRef ||
        config.executionInstanceId !== proof.executionInstanceId ||
        config.proofKeyFingerprint !== proof.keyFingerprint ||
        Date.parse(config.issuedAt) > this.now() + 5000 ||
        Math.min(
          Date.parse(config.expiresAt),
          Date.parse(session.expiresAt),
          Date.parse(proof.expiresAt)
        ) <= this.now()
      )
        throw new Error('Diagnostic Key source differs from retained Main identity')
    }
    const read = async (
      expected?: NativeDiagnosticKeyDelivery
    ): Promise<Readonly<NativeDiagnosticKeyDelivery>> => {
      current()
      const result = nativeDiagnosticKeyDeliverySchema.parse(
        await this.requestControl(
          session,
          nativeDiagnosticKeyReadPath(config.operationId, proof.executionInstanceId),
          undefined,
          signal
        )
      )
      current()
      if (
        result.operationId !== config.operationId ||
        result.checkId !== config.checkId ||
        result.fingerprint !== config.authenticatedKeyFingerprint ||
        (expected &&
          Object.entries(expected).some(
            ([field, value]) =>
              field !== 'state' && result[field as keyof NativeDiagnosticKeyDelivery] !== value
          ))
      )
        throw new Error('Diagnostic Key delivery differs from original check')
      return Object.freeze(result)
    }
    const original = await read()
    current()
    if (
      original.state !== 'AVAILABLE' ||
      Date.parse(original.expiresAt) <= this.now() ||
      Date.parse(original.expiresAt) > this.now() + 30_000 ||
      this.attemptedDiagnosticKeys.has(config.operationId)
    )
      throw new Error('Original diagnostic Key claim already attempted or unavailable')
    this.attemptedDiagnosticKeys.add(config.operationId)
    const intent = Object.freeze({
      delivery: original,
      executionInstanceId: proof.executionInstanceId,
      sessionRef: session.sessionRef,
      claimNonce: randomUUID()
    })
    await persistence.beforePost(intent)
    current()
    if (Date.parse(original.expiresAt) <= this.now())
      throw new Error('Diagnostic Key delivery expired')
    const signature = sign(null, nativeDiagnosticKeyClaimPayload(intent), privateKey).toString(
      'base64'
    )
    try {
      const base = normalizeBackendBaseUrl(session.baseUrl, this.options.allowLoopback)
      // Material uses the bounded byte reader, never the generic JSON control reader.
      const response = await (this.options.fetch ?? fetch)(
        `${base}${nativeDiagnosticKeyClaimPath(config.operationId)}`,
        {
          method: 'POST',
          redirect: 'error',
          credentials: 'omit',
          signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token}`,
            'Cache-Control': 'no-store'
          },
          body: JSON.stringify({
            schemaVersion: 1,
            executionInstanceId: intent.executionInstanceId,
            claimNonce: intent.claimNonce,
            signature
          })
        }
      )
      await consumeEnterpriseCredentialDelivery(
        response,
        {
          operationId: config.operationId,
          authorityExpiresAt: Math.min(
            Date.parse(original.expiresAt),
            Date.parse(config.expiresAt),
            Date.parse(session.expiresAt),
            Date.parse(proof.expiresAt)
          ),
          signal,
          now: () => this.now(),
          requireCurrent: current
        },
        async (metadata, material, callbackSignal) => {
          current()
          if (
            metadata.fingerprint !== original.fingerprint ||
            metadata.expiresAt !== original.nativeExpiresAt
          )
            throw new Error('Diagnostic Key material differs from original acknowledgement')
          const receipt = await read(original)
          if (receipt.state !== 'CLAIMED') throw new Error('Diagnostic Key claim not committed')
          await consume(metadata, material, callbackSignal)
        }
      )
      return { delivery: 'CONSUMED', receipt: await read(original) }
    } catch {
      // Lost responses never cause another POST or material callback.
      current()
      return { delivery: 'UNCONFIRMED', receipt: await read(original) }
    }
  }
  /** Reads the original committed snapshot only, including after a new legal login. Never signs or admits. */
  async readNativeRequestRegistration(
    id: string,
    caller?: AbortSignal
  ): Promise<Readonly<NativeRequestSnapshot>> {
    const path = nativeRequestRegistrationPath(id),
      generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controlSignal(caller)
    if (!session || !signal || Date.parse(session.expiresAt) <= this.now())
      throw new Error('V2 request read identity unavailable')
    this.requireCurrent(generation, signal)
    const result = nativeRequestSnapshotSchema.parse(
      await this.requestControl(session, path, undefined, signal)
    )
    this.requireCurrent(generation, signal)
    if (
      Date.parse(session.expiresAt) <= this.now() ||
      result.registration.id !== id ||
      result.registration.owner.enterpriseId !== session.enterpriseId
    )
      throw new Error('Original V2 request snapshot mismatch')
    return Object.freeze(result)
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
  /** One terminal observation, signed by its original Main. No model request or production qualification. */
  async submitNativeDiagnosticResult(
    run: NativeDiagnosticSuiteRun,
    persistence: NativeDiagnosticResultPersistence
  ): Promise<Readonly<NativeDiagnosticResultReceipt>> {
    const operation = this.submitNativeDiagnosticResultControl(run, persistence)
    this.taskRequests.add(operation)
    try {
      return await operation
    } finally {
      this.taskRequests.delete(operation)
    }
  }
  private async submitNativeDiagnosticResultControl(
    run: NativeDiagnosticSuiteRun,
    persistence: NativeDiagnosticResultPersistence
  ): Promise<Readonly<NativeDiagnosticResultReceipt>> {
    const outcome = nativeDiagnosticOutcome(run),
      generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controlSignal(persistence.signal),
      proof = this.proof,
      key = this.privateKey
    if (!session || !signal || !proof || !key)
      throw new Error('Diagnostic result signing identity unavailable')
    const current = (): void => {
      this.requireCurrent(generation, signal)
      persistence.requireCurrent()
      if (
        session.purpose !== 'NORMAL' ||
        session.user.role !== 'ENTERPRISE_ADMIN' ||
        session.user.state !== 'ACTIVE' ||
        Date.parse(session.expiresAt) <= this.now() ||
        Date.parse(proof.expiresAt) <= this.now() ||
        run.config.enterpriseId !== session.enterpriseId ||
        run.config.subjectId !== session.user.id ||
        outcome.sessionRef !== session.sessionRef ||
        outcome.executionInstanceId !== proof.executionInstanceId ||
        run.config.proofKeyFingerprint !== proof.keyFingerprint
      )
        throw new Error('Diagnostic result differs from original Main context')
    }
    current()
    if (
      this.attemptedDiagnosticResults.has(outcome.operationId) ||
      this.attemptedDiagnosticResults.size >= 16384
    )
      throw new Error('Original diagnostic result already attempted; read its receipt')
    this.attemptedDiagnosticResults.add(outcome.operationId)
    await persistence.beforeSign(outcome)
    current()
    const payload = nativeDiagnosticOutcomePayload(outcome)
    const payloadSha256 = createHash('sha256').update(payload).digest('hex')
    const signature = sign(null, payload, key).toString('base64')
    const signatureHash = createHash('sha256').update(signature, 'ascii').digest('hex')
    await persistence.beforePost(signatureHash)
    current()
    let raw: unknown
    try {
      raw = await this.requestControl(
        session,
        nativeDiagnosticResultPath(outcome.operationId),
        { outcome, signature },
        signal
      )
    } catch {
      this.requireCurrent(generation, signal)
      persistence.requireCurrent()
      raw = await this.requestControl(
        session,
        nativeDiagnosticResultPath(outcome.operationId),
        undefined,
        signal
      )
    }
    this.requireCurrent(generation, signal)
    persistence.requireCurrent()
    const receipt = nativeDiagnosticResultReceiptSchema.parse(raw)
    if (
      receipt.operationId !== outcome.operationId ||
      receipt.checkId !== outcome.checkId ||
      receipt.executionInstanceId !== outcome.executionInstanceId ||
      receipt.payloadSha256 !== payloadSha256 ||
      receipt.signatureHash !== signatureHash
    )
      throw new Error('Original diagnostic result receipt differs')
    return Object.freeze(receipt)
  }
  /** GET only. A new Main may recover an old receipt without signing again or renewing its old Key. */
  async readNativeDiagnosticResult(
    operationId: string
  ): Promise<Readonly<NativeDiagnosticResultReceipt>> {
    const operation = this.readNativeDiagnosticResultControl(operationId)
    this.taskRequests.add(operation)
    try {
      return await operation
    } finally {
      this.taskRequests.delete(operation)
    }
  }
  private async readNativeDiagnosticResultControl(
    operationId: string
  ): Promise<Readonly<NativeDiagnosticResultReceipt>> {
    const path = nativeDiagnosticResultPath(operationId),
      generation = this.generation
    await this.pending
    const session = this.session,
      signal = this.controller?.signal
    if (
      !session ||
      !signal ||
      session.purpose !== 'NORMAL' ||
      session.user.role !== 'ENTERPRISE_ADMIN' ||
      session.user.state !== 'ACTIVE' ||
      Date.parse(session.expiresAt) <= this.now()
    )
      throw new Error('Diagnostic result read identity unavailable')
    this.requireCurrent(generation, signal)
    const receipt = nativeDiagnosticResultReceiptSchema.parse(
      await this.requestControl(session, path, undefined, signal)
    )
    this.requireCurrent(generation, signal)
    if (receipt.operationId !== operationId)
      throw new Error('Original diagnostic result ID differs')
    return Object.freeze(receipt)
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
  /** Reduces only the original credential operation's rights; it needs no new qualification or native history. */
  async cleanupCredential(
    raw: DesktopCredentialCleanupInput,
    persistIntent: (intent: DesktopCredentialCleanupIntent) => Promise<void>
  ): Promise<Readonly<DesktopCredentialCleanupReceipt>> {
    const input = desktopCredentialCleanupInputSchema.parse(raw)
    await this.establishForMaintenance()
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
  async readCredentialReplacement(
    raw: DesktopCredentialReplacementIntent,
    caller?: AbortSignal
  ): Promise<Readonly<DesktopCredentialReplacementReceipt>> {
    const intent = desktopCredentialReplacementIntentSchema.parse(raw)
    const source = await this.replacementReadContext(caller)
    const result = desktopCredentialReplacementReceiptSchema.parse(
      await this.requestControl(
        source.session,
        `/desktop/ai/credential-replacements/${intent.operationId}`,
        undefined,
        source.signal
      )
    )
    this.requireCurrent(source.generation, source.signal)
    requireDesktopCredentialReplacementReceipt(result, intent, source.session.enterpriseId)
    return Object.freeze(result)
  }
  async readReplacementKeyOperation(
    raw: DesktopReplacementKeyIntent,
    caller?: AbortSignal
  ): Promise<Readonly<DesktopReplacementKeyReceipt>> {
    const intent = desktopReplacementKeyIntentSchema.parse(raw)
    const source = await this.replacementReadContext(caller)
    const result = desktopReplacementKeyReceiptSchema.parse(
      await this.requestControl(
        source.session,
        `/desktop/ai/replacement-key-operations/${intent.operationId}`,
        undefined,
        source.signal
      )
    )
    this.requireCurrent(source.generation, source.signal)
    requireDesktopReplacementKeyReceipt(result, intent, source.session.enterpriseId)
    return Object.freeze(result)
  }
  private async replacementReadContext(caller?: AbortSignal): Promise<{
    generation: number
    signal: AbortSignal
    session: PrivateSession
  }> {
    const generation = this.generation
    await this.pending
    const signal = this.controlSignal(caller),
      session = this.session
    if (!signal || !session || Date.parse(session.expiresAt) <= this.now())
      throw new Error('Replacement identity unavailable')
    this.requireCurrent(generation, signal)
    return { generation, signal, session }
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
  /** Called only after Main has validated the original me and stored the current NORMAL session. */
  updateSession(session: PrivateSession | null): void {
    if (this.disposed) return
    if (session?.purpose !== 'NORMAL') {
      this.clear()
      return
    }
    if (
      this.session &&
      ['sessionRef', 'enterpriseId', 'baseUrl', 'token', 'expiresAt'].every(
        (field) =>
          this.session![field as keyof PrivateSession] === session[field as keyof PrivateSession]
      )
    )
      return
    this.clear()
    this.session = { ...session, user: { ...session.user } }
    this.controller = new AbortController()
    if (this.options.legacyMaintenanceOnly) {
      this.pending = Promise.resolve()
      return
    }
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
    session: PrivateSession,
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
    session: PrivateSession,
    path: string,
    body: Record<string, unknown> | undefined,
    caller: AbortSignal
  ): Promise<unknown> {
    if (!['/challenges', '/registrations'].includes(path) && !/^\/[0-9a-f-]{36}$/.test(path))
      throw new Error('Invalid execution identity route')
    return this.requestControl(session, `/desktop/ai/instances${path}`, body, caller)
  }
  private async requestControl(
    session: PrivateSession,
    path: string,
    body: Record<string, unknown> | undefined,
    caller: AbortSignal
  ): Promise<unknown> {
    const post = ['/desktop/ai/instances/challenges', registrationPath]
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
    const diagnosticKey = /^\/desktop\/ai\/native-diagnostic-keys\/[0-9a-f-]{36}\?/.test(path)
    if (diagnosticKey) {
      const [target, query] = path.split('?'),
        params = new URLSearchParams(query)
      if (
        body ||
        nativeDiagnosticKeyReadPath(
          target.slice(target.lastIndexOf('/') + 1),
          params.get('executionInstanceId') ?? ''
        ) !== path
      )
        throw new Error('Invalid Main diagnostic Key route')
    }
    const diagnosticResult =
      /^\/desktop\/ai\/native-diagnostic-results\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
        path
      )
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
          !diagnosticResult &&
          !/^\/desktop\/ai\/native-diagnostic-holds\/[0-9a-f-]{36}:confirm$/.test(path) &&
          !/^\/desktop\/ai\/tasks\/[0-9a-f-]{36}\/generations\/[1-9][0-9]{0,18}\/lifecycle(?:\/challenges)?$/.test(
            path
          ) &&
          !/^\/desktop\/ai\/tasks\/[0-9a-f-]{36}\/(credential-cleanup-challenges|credentials:revoke)$/.test(
            path
          )
        : !diagnosticResult &&
          !diagnosticBootstrap &&
          !diagnosticKey &&
          !diagnosticDiscovery &&
          !/^\/desktop\/ai\/native-diagnostic-holds\/[0-9a-f-]{36}\/confirmation$/.test(path) &&
          !/^\/desktop\/ai\/(instances|operations|credential-operations|credential-cleanups|credential-replacements|replacement-key-operations|native-request-holds|native-request-registrations|generation-lifecycle-operations|generation-closure-operations)\/[0-9a-f-]{36}$/.test(
            path
          )
    )
      throw new Error('Invalid Main control route')
    const base = normalizeBackendBaseUrl(session.baseUrl, this.options.allowLoopback)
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

import {
  createCipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual
} from 'node:crypto'
import { lstat, readFile, realpath } from 'node:fs/promises'
import { createServer, type Server, type Socket } from 'node:net'
import { z } from 'zod'
import { privateSessionSchema, type PrivateSession } from '../auth/SessionStore'
import {
  nativeThreadBootstrapIntentSchema,
  type NativeThreadBootstrapIntent
} from './NativeThreadBootstrap'
import {
  enterpriseCredentialDeliveryMetadataSchema,
  type CredentialDeliveryMetadata
} from './CredentialDelivery'
import type { CredentialClaimScope, CredentialRecipient } from './TaskService'
import {
  replacementCredentialDelivery,
  type CredentialReplacementDelivery
} from './CredentialReplacementDelivery'
import {
  nativeDiagnosticBootstrapConfigSchema,
  type NativeDiagnosticBootstrapConfig
} from './NativeDiagnosticBootstrap'

const profile = 'MAIN_NATIVE_CREDENTIAL_CHANNEL_V1'
const hex = z.string().regex(/^[0-9a-f]{64}$/)
const uuid = z
  .string()
  .uuid()
  .refine((value) => value === value.toLowerCase())
const version = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => BigInt(value) <= 9223372036854775807n)
const sessionOwnerSchema = z
  .object({ enterpriseId: uuid, subjectId: version, sessionRef: uuid })
  .strict()
export type NativeSessionCredentialOwner = Readonly<z.infer<typeof sessionOwnerSchema>>
const claim = z
  .object({
    operationId: uuid,
    enterpriseId: uuid,
    subjectId: version,
    sessionRef: uuid,
    executionInstanceId: uuid,
    taskId: uuid,
    nativeThreadId: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),
    generation: version,
    bindingId: uuid,
    credentialId: uuid,
    deliveryId: uuid,
    leaseId: uuid,
    expiresAt: z.string().datetime({ offset: true })
  })
  .strict()
const authentication = z
  .object({ v: z.literal(1), c: uuid, n: hex, purpose: z.enum(['GET', 'PROBE']), m: hex })
  .strict()
const canonical = (value: unknown): string => JSON.stringify(value)
const mac = (key: Buffer, ...parts: string[]): string =>
  createHmac('sha256', key)
    .update([profile, ...parts, ''].join('\n'), 'ascii')
    .digest('hex')
const unavailable = (): Error => new Error('Native credential channel unavailable')
export const nativeCredentialEnvironmentKeys = [
  'DASWORK_NATIVE_CREDENTIAL_CHANNEL',
  'DASWORK_NATIVE_CREDENTIAL_KEY'
] as const
/** Apply before native thread creation. Auth inherits the parent env; model shell commands must not. */
export const nativeCredentialShellEnvironmentPolicy = Object.freeze({
  inherit: 'core',
  ignore_default_excludes: false,
  exclude: ['DASWORK_NATIVE_CREDENTIAL_*'],
  set: {},
  include_only: [],
  use_profile: false
})
export const nativeCredentialHelperSha256 =
  '2208f32eb23c789ae958b324f25b338f0ae22c9246e403a7d4dc0a4c0ef8955a'
/** Verify the packaged resource immediately before launch; this is not OS signature/provenance attestation. */
export async function verifyNativeCredentialHelper(path: string): Promise<string> {
  const info = await lstat(path)
  if (
    !info.isFile() ||
    info.isSymbolicLink() ||
    createHash('sha256')
      .update(await readFile(path))
      .digest('hex') !== nativeCredentialHelperSha256
  )
    throw unavailable()
  return realpath(path)
}

type AuthorityOptions = {
  authorityExpiresAt: string
  signal: AbortSignal
  requireCurrent(): void
  onInvalidated(): Promise<void>
  now?: () => number
}
type Options = AuthorityOptions &
  (
    | { intent: NativeThreadBootstrapIntent }
    | { diagnostic: NativeDiagnosticBootstrapConfig }
    | { session: NativeSessionCredentialOwner }
  )
/** Main-owned, creation-scoped authenticated transport. No OS/process identity or native adoption is asserted. */
export class NativeCredentialChannel implements CredentialRecipient {
  private readonly intent?: NativeThreadBootstrapIntent
  private readonly diagnostic?: NativeDiagnosticBootstrapConfig
  private readonly session?: NativeSessionCredentialOwner
  private readonly master = randomBytes(32)
  private readonly authKey: Buffer
  private readonly replyKey: Buffer
  private readonly channelId = randomUUID()
  private readonly server: Server
  private readonly sockets = new Set<Socket>()
  private readonly now: () => number
  private readonly deadline: number
  private timer?: ReturnType<typeof setTimeout>
  private keyTimer?: ReturnType<typeof setTimeout>
  private closed = false
  private closing?: Promise<void>
  private port?: number
  private authenticated = false
  private nativeThreadId?: string
  private scope?: CredentialClaimScope
  private readonly previousScopes = new Map<string, CredentialClaimScope>()
  private readonly previousFingerprints = new Set<string>()
  private material?: Buffer
  private metadata?: Readonly<Pick<CredentialDeliveryMetadata, 'fingerprint' | 'expiresAt'>>
  private readonly abort = (): void => {
    void this.close().catch(() => undefined)
  }
  private constructor(private readonly options: Options) {
    if ('intent' in options) this.intent = nativeThreadBootstrapIntentSchema.parse(options.intent)
    else if ('diagnostic' in options)
      this.diagnostic = nativeDiagnosticBootstrapConfigSchema.parse(options.diagnostic)
    else this.session = Object.freeze(sessionOwnerSchema.parse(options.session))
    const wallClock = options.now ?? Date.now,
      wallStarted = wallClock(),
      elapsedStarted = performance.now()
    // A wall-clock rollback cannot extend an issued session or its original Key.
    this.now = () => Math.max(wallClock(), wallStarted + performance.now() - elapsedStarted)
    this.deadline = Date.parse(
      z.string().datetime({ offset: true }).parse(options.authorityExpiresAt)
    )
    if (
      this.deadline <= this.now() ||
      (!this.session && this.deadline - this.now() > (this.diagnostic ? 300_000 : 8 * 3600_000)) ||
      (this.diagnostic &&
        (Date.parse(this.diagnostic.expiresAt) <= this.now() ||
          Date.parse(this.diagnostic.issuedAt) > this.now() + 5000)) ||
      options.signal.aborted
    )
      throw unavailable()
    this.authKey = createHmac('sha256', this.master).update('AUTH_V1').digest()
    this.replyKey = createHmac('sha256', this.master).update('ENCRYPTED_REPLY_V1').digest()
    this.server = createServer((socket) => this.accept(socket))
    this.server.on('error', this.abort)
  }
  static create(
    options: AuthorityOptions & { intent: NativeThreadBootstrapIntent }
  ): Promise<NativeCredentialChannel> {
    return this.open(options)
  }
  /** The diagnostic operation is its own authority; no task/generation is invented. */
  static createDiagnostic(
    options: AuthorityOptions & { diagnostic: NativeDiagnosticBootstrapConfig }
  ): Promise<NativeCredentialChannel> {
    return this.open(options)
  }
  /** Uses the original login authority; no task, generation, claim or replacement is involved. */
  static createSession(
    options: AuthorityOptions & { session: NativeSessionCredentialOwner }
  ): Promise<NativeCredentialChannel> {
    return this.open(options)
  }
  private static async open(options: Options): Promise<NativeCredentialChannel> {
    options.requireCurrent()
    const channel = new NativeCredentialChannel(options)
    try {
      await new Promise<void>((done, fail) => {
        channel.server.once('error', fail)
        channel.server.listen(0, '127.0.0.1', () => {
          channel.server.removeListener('error', fail)
          done()
        })
      })
      const address = channel.server.address()
      if (!address || typeof address === 'string') throw unavailable()
      channel.port = address.port
      options.signal.addEventListener('abort', channel.abort, { once: true })
      channel.scheduleAuthorityExpiry()
      channel.current()
      return channel
    } catch {
      await channel.close().catch(() => undefined)
      throw unavailable()
    }
  }
  /** Sensitive Main-only launch input. Never persist, log, or forward this environment to Renderer or tools. */
  launchEnvironment(): Record<string, string> {
    this.current()
    return {
      DASWORK_NATIVE_CREDENTIAL_CHANNEL: canonical({
        v: 1,
        host: '127.0.0.1',
        port: this.port,
        c: this.channelId
      }),
      DASWORK_NATIVE_CREDENTIAL_KEY: this.master.toString('hex'),
      ELECTRON_RUN_AS_NODE: '1'
    }
  }
  /** Caller must retain the actual thread/start result before binding; cannot replace a thread. */
  attachThread(nativeThreadId: string): void {
    this.current()
    const id = claim.shape.nativeThreadId.parse(nativeThreadId)
    if (this.nativeThreadId && this.nativeThreadId !== id) throw unavailable()
    this.nativeThreadId = id
  }
  async assertReady(raw: CredentialClaimScope, signal: AbortSignal): Promise<void> {
    this.current(signal)
    const scope = claim.parse(raw)
    if (
      !this.intent ||
      !this.authenticated ||
      scope.nativeThreadId !== this.nativeThreadId ||
      Date.parse(scope.expiresAt) <= this.now() ||
      Date.parse(scope.expiresAt) > this.deadline ||
      ['enterpriseId', 'subjectId', 'sessionRef', 'executionInstanceId'].some(
        (field) =>
          scope[field as keyof typeof scope] !==
          this.intent![field as keyof NativeThreadBootstrapIntent]
      ) ||
      (this.scope && canonical(this.scope) !== canonical(scope))
    )
      throw unavailable()
    this.scope = Object.freeze(scope)
  }
  async consume(
    raw: CredentialClaimScope,
    rawMetadata: Readonly<CredentialDeliveryMetadata>,
    bytes: Uint8Array,
    signal: AbortSignal
  ): Promise<void> {
    await this.assertReady(raw, signal)
    this.acceptMaterial(this.scope!.operationId, rawMetadata, bytes, signal)
  }
  /** Installs a claimed candidate in RAM. Only a later real request can prove native adoption. */
  async replace(
    original: CredentialClaimScope,
    evidence: CredentialReplacementDelivery,
    bytes: Uint8Array,
    signal: AbortSignal
  ): Promise<CredentialClaimScope> {
    this.current(signal)
    const previous = claim.parse(original)
    if (
      !this.intent ||
      !this.authenticated ||
      !this.scope ||
      !this.material ||
      !this.metadata ||
      canonical(previous) !== canonical(this.scope)
    )
      throw unavailable()
    const candidate = replacementCredentialDelivery(previous, evidence, this.deadline)
    const scope = claim.parse(candidate.scope)
    const metadata = this.validateMaterial(scope.operationId, candidate.metadata, bytes, signal)
    if (
      Date.parse(scope.expiresAt) <= this.now() ||
      metadata.fingerprint === this.metadata.fingerprint ||
      this.previousFingerprints.has(metadata.fingerprint) ||
      [...this.previousScopes.values()].some(
        (retired) =>
          retired.operationId === scope.operationId ||
          retired.credentialId === scope.credentialId ||
          retired.deliveryId === scope.deliveryId
      )
    )
      throw unavailable()
    // No await separates validation and installation; helper replies see one complete version.
    const material = Buffer.from(bytes),
      retired = this.material
    this.previousScopes.set(canonical(this.scope), this.scope)
    this.previousFingerprints.add(this.metadata.fingerprint)
    this.scope = Object.freeze(scope)
    this.material = material
    this.metadata = Object.freeze(metadata)
    this.scheduleKeyExpiry()
    retired.fill(0)
    try {
      this.current(signal)
      return this.scope
    } catch {
      this.abort()
      throw unavailable()
    }
  }
  /** A helper probe must succeed before the one-use diagnostic Key is requested. */
  assertDiagnosticReady(raw: NativeDiagnosticBootstrapConfig, signal: AbortSignal): void {
    this.current(signal)
    if (
      !this.diagnostic ||
      !this.authenticated ||
      canonical(nativeDiagnosticBootstrapConfigSchema.parse(raw)) !== canonical(this.diagnostic)
    )
      throw unavailable()
  }
  async consumeDiagnostic(
    raw: NativeDiagnosticBootstrapConfig,
    metadata: Readonly<CredentialDeliveryMetadata>,
    bytes: Uint8Array,
    signal: AbortSignal
  ): Promise<void> {
    this.assertDiagnosticReady(raw, signal)
    if (
      metadata.fingerprint !== this.diagnostic!.authenticatedKeyFingerprint ||
      Date.parse(metadata.expiresAt) !== this.deadline
    )
      throw unavailable()
    this.acceptMaterial(this.diagnostic!.operationId, metadata, bytes, signal)
  }
  /** Install a private login delivery once in this creation. Other conversations retain their own copy. */
  consumeSession(raw: PrivateSession, signal: AbortSignal): void {
    this.current(signal)
    const parsed = privateSessionSchema.safeParse(raw)
    if (!parsed.success) throw unavailable()
    const session = parsed.data,
      credential = session.modelCredential
    if (
      !this.session ||
      !this.authenticated ||
      !this.nativeThreadId ||
      this.material ||
      this.metadata ||
      session.purpose !== 'NORMAL' ||
      session.user.state !== 'ACTIVE' ||
      session.enterpriseId !== this.session.enterpriseId ||
      session.user.id !== this.session.subjectId ||
      session.sessionRef !== this.session.sessionRef ||
      Date.parse(session.expiresAt) !== this.deadline ||
      credential?.state !== 'READY' ||
      Date.parse(credential.expiresAt) <= this.now()
    )
      throw unavailable()
    // The native expiry is independent and may follow the Java session expiry. Keep both facts.
    const material = Buffer.from(credential.key, 'ascii')
    this.metadata = Object.freeze({
      fingerprint: createHash('sha256').update(material).digest('hex'),
      expiresAt: credential.expiresAt
    })
    this.material = material
    this.scheduleKeyExpiry()
    this.current(signal)
  }
  private acceptMaterial(
    operationId: string,
    rawMetadata: Readonly<CredentialDeliveryMetadata>,
    bytes: Uint8Array,
    signal: AbortSignal
  ): void {
    if (this.metadata || this.material) throw unavailable()
    const metadata = this.validateMaterial(operationId, rawMetadata, bytes, signal)
    this.material = Buffer.from(bytes)
    this.metadata = Object.freeze(metadata)
    this.scheduleKeyExpiry()
    this.current(signal)
  }
  private validateMaterial(
    operationId: string,
    rawMetadata: Readonly<CredentialDeliveryMetadata>,
    bytes: Uint8Array,
    signal: AbortSignal
  ): CredentialDeliveryMetadata {
    this.current(signal)
    const metadata = enterpriseCredentialDeliveryMetadataSchema.parse(rawMetadata),
      end = Date.parse(metadata.expiresAt)
    if (
      metadata.operationId !== operationId ||
      end <= this.now() ||
      end - this.now() > 300_000 ||
      createHash('sha256').update(bytes).digest('hex') !== metadata.fingerprint ||
      bytes.length < 19 ||
      bytes.length > 259 ||
      bytes[0] !== 115 ||
      bytes[1] !== 107 ||
      bytes[2] !== 45 ||
      !bytes.every(
        (value) =>
          (value >= 65 && value <= 90) ||
          (value >= 97 && value <= 122) ||
          (value >= 48 && value <= 57) ||
          value === 45 ||
          value === 95
      )
    )
      throw unavailable()
    return metadata
  }
  private readonly scheduleAuthorityExpiry = (): void => {
    clearTimeout(this.timer)
    if (this.closed) return
    const remaining = this.deadline - this.now()
    if (remaining <= 0) {
      this.abort()
      return
    }
    this.timer = setTimeout(this.scheduleAuthorityExpiry, Math.min(remaining, 2_147_483_647))
    this.timer.unref()
  }
  private readonly scheduleKeyExpiry = (): void => {
    clearTimeout(this.keyTimer)
    if (this.closed) return
    // Stop this connection's cache at the earliest original deadline.
    // Only legacy task mode contributes a separate claim expiry; the shared session Key is never deleted here.
    const remaining =
      Math.min(
        this.deadline,
        this.scope ? Date.parse(this.scope.expiresAt) : this.deadline,
        Date.parse(this.metadata!.expiresAt)
      ) - this.now()
    if (remaining <= 0) {
      this.abort()
      return
    }
    this.keyTimer = setTimeout(this.scheduleKeyExpiry, Math.min(remaining, 2_147_483_647))
    this.keyTimer.unref()
  }
  async invalidate(raw: CredentialClaimScope): Promise<void> {
    const requested = canonical(claim.parse(raw))
    if (!this.scope || (requested !== canonical(this.scope) && !this.previousScopes.has(requested)))
      throw unavailable()
    await this.close()
  }
  /** Revokes the transport and erases its private buffer before asking its owner to stop the native cache. */
  close(): Promise<void> {
    if (this.closing) return this.closing
    this.closed = true
    clearTimeout(this.timer)
    clearTimeout(this.keyTimer)
    this.options.signal.removeEventListener('abort', this.abort)
    this.material?.fill(0)
    this.material = undefined
    this.master.fill(0)
    this.authKey.fill(0)
    this.replyKey.fill(0)
    for (const socket of this.sockets) socket.destroy()
    this.closing = (async () => {
      await new Promise<void>((done) => {
        if (this.server.listening) this.server.close(() => done())
        else done()
      })
      await this.options.onInvalidated()
    })()
    return this.closing
  }
  private current(signal?: AbortSignal): void {
    if (this.closed) throw unavailable()
    if (
      this.options.signal.aborted ||
      this.deadline <= this.now() ||
      (this.scope && Date.parse(this.scope.expiresAt) <= this.now()) ||
      (this.metadata && Date.parse(this.metadata.expiresAt) <= this.now())
    ) {
      this.abort()
      throw unavailable()
    }
    if (signal?.aborted) throw unavailable()
    try {
      this.options.requireCurrent()
    } catch {
      this.abort()
      throw unavailable()
    }
  }
  private accept(socket: Socket): void {
    if (this.sockets.size >= 8) {
      socket.destroy()
      return
    }
    this.sockets.add(socket)
    socket.setTimeout(2000, () => socket.destroy())
    socket.once('error', () => socket.destroy())
    socket.once('close', () => this.sockets.delete(socket))
    let data = Buffer.alloc(0),
      received = false
    const nonce = randomBytes(32).toString('hex')
    try {
      this.current()
      socket.write(
        canonical({
          v: 1,
          c: this.channelId,
          n: nonce,
          m: mac(this.authKey, 'HELLO', this.channelId, nonce)
        }) + '\n'
      )
    } catch {
      socket.destroy()
      return
    }
    socket.on('data', (part) => {
      try {
        this.current()
        if (received || data.length + part.length > 4096) throw unavailable()
        data = Buffer.concat([data, part])
        const end = data.indexOf(10)
        if (end < 0) return
        if (end !== data.length - 1) throw unavailable()
        received = true
        if (data.some((byte) => byte > 127)) throw unavailable()
        const text = data.subarray(0, end).toString('ascii'),
          input = authentication.parse(JSON.parse(text))
        if (
          canonical(input) !== text ||
          input.c !== this.channelId ||
          !timingSafeEqual(
            Buffer.from(input.m, 'hex'),
            Buffer.from(
              mac(this.authKey, 'REQUEST', this.channelId, nonce, input.n, input.purpose),
              'hex'
            )
          )
        )
          throw unavailable()
        this.authenticated = true
        let payload: Buffer
        if (input.purpose === 'PROBE')
          payload = Buffer.from(canonical({ v: 1, kind: 'READY' }) + '\n')
        else if (!this.material || !this.metadata)
          payload = Buffer.from(canonical({ v: 1, kind: 'EMPTY' }) + '\n')
        else
          payload = Buffer.concat([
            Buffer.from(
              canonical({
                v: this.session ? 2 : 1,
                kind: 'TOKEN',
                ...(this.session ? { profile: 'LITELLM_SESSION_V1' } : {}),
                fingerprint: this.metadata.fingerprint,
                expiresAt: this.metadata.expiresAt
              }) + '\n'
            ),
            this.material
          ])
        try {
          this.current()
          const iv = randomBytes(12),
            cipher = createCipheriv('aes-256-gcm', this.replyKey, iv)
          cipher.setAAD(
            Buffer.from(
              [profile, 'REPLY', this.channelId, nonce, input.n, input.purpose, ''].join('\n'),
              'ascii'
            )
          )
          const encrypted = Buffer.concat([cipher.update(payload), cipher.final()])
          this.current()
          socket.end(
            canonical({
              v: 1,
              iv: iv.toString('hex'),
              data: encrypted.toString('base64'),
              tag: cipher.getAuthTag().toString('hex')
            }) + '\n'
          )
        } finally {
          payload.fill(0)
        }
      } catch {
        socket.destroy()
      }
    })
  }
}

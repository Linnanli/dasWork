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
import {
  nativeThreadBootstrapIntentSchema,
  type NativeThreadBootstrapIntent
} from './NativeThreadBootstrap'
import {
  enterpriseCredentialDeliveryMetadataSchema,
  type CredentialDeliveryMetadata
} from './CredentialDelivery'
import {
  NativeCredentialLifetime,
  type NativeCredentialAuthority
} from './NativeCredentialLifetime'
import type { CredentialClaimScope, CredentialRecipient } from './TaskService'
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

type Options = NativeCredentialAuthority &
  ({ intent: NativeThreadBootstrapIntent } | { diagnostic: NativeDiagnosticBootstrapConfig })
/** Main-owned, creation-scoped authenticated transport. No OS/process identity or native adoption is asserted. */
export class NativeCredentialChannel implements CredentialRecipient {
  private readonly intent?: NativeThreadBootstrapIntent
  private readonly diagnostic?: NativeDiagnosticBootstrapConfig
  private readonly master = randomBytes(32)
  private readonly authKey: Buffer
  private readonly replyKey: Buffer
  private readonly channelId = randomUUID()
  private readonly server: Server
  private readonly sockets = new Set<Socket>()
  private readonly lifetime: NativeCredentialLifetime
  private port?: number
  private authenticated = false
  private nativeThreadId?: string
  private scope?: CredentialClaimScope
  private material?: Buffer
  private metadata?: Readonly<Pick<CredentialDeliveryMetadata, 'fingerprint' | 'expiresAt'>>
  private readonly abort = (): void => {
    void this.close().catch(() => undefined)
  }
  private constructor(options: Options) {
    if ('intent' in options) this.intent = nativeThreadBootstrapIntentSchema.parse(options.intent)
    else this.diagnostic = nativeDiagnosticBootstrapConfigSchema.parse(options.diagnostic)
    this.lifetime = new NativeCredentialLifetime({
      ...options,
      onInvalidated: async () => {
        await this.withdraw()
        await options.onInvalidated()
      }
    })
    const now = this.lifetime.now()
    if (
      this.lifetime.deadline - now > (this.diagnostic ? 300_000 : 8 * 3600_000) ||
      (this.diagnostic &&
        (Date.parse(this.diagnostic.expiresAt) <= now ||
          Date.parse(this.diagnostic.issuedAt) > now + 5000))
    )
      throw unavailable()
    this.authKey = createHmac('sha256', this.master).update('AUTH_V1').digest()
    this.replyKey = createHmac('sha256', this.master).update('ENCRYPTED_REPLY_V1').digest()
    this.server = createServer((socket) => this.accept(socket))
    this.server.on('error', this.abort)
  }
  static create(
    options: NativeCredentialAuthority & { intent: NativeThreadBootstrapIntent }
  ): Promise<NativeCredentialChannel> {
    return this.open(options)
  }
  /** The diagnostic operation is its own authority; no task/generation is invented. */
  static createDiagnostic(
    options: NativeCredentialAuthority & { diagnostic: NativeDiagnosticBootstrapConfig }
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
      channel.lifetime.watch()
      return channel
    } catch {
      await channel.close().catch(() => undefined)
      throw unavailable()
    }
  }
  /** Sensitive Main-only launch input. Never persist, log, or forward this environment to Renderer or tools. */
  launchEnvironment(): Record<string, string> {
    this.lifetime.requireCurrent()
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
    this.lifetime.requireCurrent()
    const id = claim.shape.nativeThreadId.parse(nativeThreadId)
    if (this.nativeThreadId && this.nativeThreadId !== id) throw unavailable()
    this.nativeThreadId = id
  }
  async assertReady(raw: CredentialClaimScope, signal: AbortSignal): Promise<void> {
    this.lifetime.requireCurrent(signal)
    const scope = claim.parse(raw)
    if (
      !this.intent ||
      !this.authenticated ||
      scope.nativeThreadId !== this.nativeThreadId ||
      Date.parse(scope.expiresAt) <= this.lifetime.now() ||
      Date.parse(scope.expiresAt) > this.lifetime.deadline ||
      ['enterpriseId', 'subjectId', 'sessionRef', 'executionInstanceId'].some(
        (field) =>
          scope[field as keyof typeof scope] !==
          this.intent![field as keyof NativeThreadBootstrapIntent]
      ) ||
      (this.scope && canonical(this.scope) !== canonical(scope))
    )
      throw unavailable()
    this.scope = Object.freeze(scope)
    this.lifetime.limitTo(Date.parse(scope.expiresAt))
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
  /** A helper probe must succeed before the one-use diagnostic Key is requested. */
  assertDiagnosticReady(raw: NativeDiagnosticBootstrapConfig, signal: AbortSignal): void {
    this.lifetime.requireCurrent(signal)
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
      Date.parse(metadata.expiresAt) !== this.lifetime.deadline
    )
      throw unavailable()
    this.acceptMaterial(this.diagnostic!.operationId, metadata, bytes, signal)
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
    this.lifetime.limitTo(Date.parse(metadata.expiresAt))
    this.lifetime.requireCurrent(signal)
  }
  private validateMaterial(
    operationId: string,
    rawMetadata: Readonly<CredentialDeliveryMetadata>,
    bytes: Uint8Array,
    signal: AbortSignal
  ): CredentialDeliveryMetadata {
    this.lifetime.requireCurrent(signal)
    const metadata = enterpriseCredentialDeliveryMetadataSchema.parse(rawMetadata),
      end = Date.parse(metadata.expiresAt)
    if (
      metadata.operationId !== operationId ||
      end <= this.lifetime.now() ||
      end - this.lifetime.now() > 300_000 ||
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
  async invalidate(raw: CredentialClaimScope): Promise<void> {
    const requested = canonical(claim.parse(raw))
    if (!this.scope || requested !== canonical(this.scope)) throw unavailable()
    await this.close()
  }
  close(): Promise<void> {
    return this.lifetime.close()
  }

  /** Erases the private material before its owner stops the native cache. */
  private async withdraw(): Promise<void> {
    this.material?.fill(0)
    this.material = undefined
    this.master.fill(0)
    this.authKey.fill(0)
    this.replyKey.fill(0)
    for (const socket of this.sockets) socket.destroy()
    if (this.server.listening) await new Promise<void>((done) => this.server.close(() => done()))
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
      this.lifetime.requireCurrent()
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
        this.lifetime.requireCurrent()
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
                v: 1,
                kind: 'TOKEN',
                fingerprint: this.metadata.fingerprint,
                expiresAt: this.metadata.expiresAt
              }) + '\n'
            ),
            this.material
          ])
        try {
          this.lifetime.requireCurrent()
          const iv = randomBytes(12),
            cipher = createCipheriv('aes-256-gcm', this.replyKey, iv)
          cipher.setAAD(
            Buffer.from(
              [profile, 'REPLY', this.channelId, nonce, input.n, input.purpose, ''].join('\n'),
              'ascii'
            )
          )
          const encrypted = Buffer.concat([cipher.update(payload), cipher.final()])
          this.lifetime.requireCurrent()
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

import { z } from 'zod'
import { normalizeBackendBaseUrl } from '../auth/AuthService'
import { privateSessionSchema, type PrivateSession } from '../auth/SessionStore'
import {
  localNativeSessionThreadBootstrapSchema,
  nativeThreadBootstrapInputSchema,
  nativeSessionThreadBootstrapIntentSchema,
  nativeSessionThreadBootstrapConfigPath,
  type NativeThreadBootstrapInput,
  type NativeSessionThreadBootstrapIntent,
  type NativeSessionThreadBootstrapConfig
} from './NativeThreadBootstrap'

type Checkpoint = 'SESSION' | 'INTENT' | 'CONFIGURATION_READ' | 'CONFIGURATION_VALIDATION'
export class NativeSessionBootstrapError extends Error {
  readonly code = 'SESSION_BOOTSTRAP_UNAVAILABLE'
  constructor(readonly checkpoint: Checkpoint) {
    super(`Session bootstrap unavailable at ${checkpoint}`)
    this.name = 'NativeSessionBootstrapError'
  }
}

/** One fixed, read-only Java route. No execution identity, Key creation, model request or retry. */
export async function readNativeSessionBootstrap(
  raw: NativeThreadBootstrapInput,
  context: {
    session: PrivateSession
    signal: AbortSignal
    requireCurrent(): void
    persistIntent(intent: Readonly<NativeSessionThreadBootstrapIntent>): Promise<void>
    allowLoopback: boolean
    fetch?: typeof fetch
  }
): Promise<Readonly<NativeSessionThreadBootstrapConfig>> {
  let checkpoint: Checkpoint = 'SESSION'
  try {
    const session = privateSessionSchema.parse(context.session)
    const started = Date.now(),
      elapsed = performance.now()
    const now = (): number => Math.max(Date.now(), started + performance.now() - elapsed)
    const expiresAt = Date.parse(session.expiresAt)
    const current = (): void => {
      if (
        context.signal.aborted ||
        session.purpose !== 'NORMAL' ||
        session.user.state !== 'ACTIVE' ||
        now() >= expiresAt
      )
        throw new NativeSessionBootstrapError(checkpoint)
      context.requireCurrent()
    }
    current()
    const base = normalizeBackendBaseUrl(session.baseUrl, context.allowLoopback)
    const input = nativeThreadBootstrapInputSchema.parse(raw)
    const intent = Object.freeze(
      nativeSessionThreadBootstrapIntentSchema.parse({
        ...input,
        schemaVersion: 3,
        profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V3',
        enterpriseId: session.enterpriseId,
        subjectId: session.user.id,
        sessionRef: session.sessionRef,
        sessionExpiresAt: session.expiresAt
      })
    )
    checkpoint = 'INTENT'
    await context.persistIntent(intent)
    current()
    checkpoint = 'CONFIGURATION_READ'
    const signal = AbortSignal.any([
      context.signal,
      AbortSignal.timeout(Math.max(1, Math.min(20_000, Math.ceil(expiresAt - now()))))
    ])
    const response = await (context.fetch ?? fetch)(
      `${base}${nativeSessionThreadBootstrapConfigPath({
        ...input,
        schemaVersion: 3
      })}`,
      {
        method: 'GET',
        redirect: 'error',
        credentials: 'omit',
        headers: { Authorization: `Bearer ${session.token}` },
        signal
      }
    )
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new NativeSessionBootstrapError(checkpoint)
    }
    const reader = response.body?.getReader()
    if (!reader) throw new NativeSessionBootstrapError(checkpoint)
    const chunks: Uint8Array[] = []
    let size = 0
    const cancel = (): void => {
      void reader.cancel().catch(() => undefined)
    }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      for (;;) {
        current()
        if (signal.aborted) throw new NativeSessionBootstrapError(checkpoint)
        const part = await reader.read()
        if (part.done) break
        size += part.value.length
        if (size > 16_384) throw new NativeSessionBootstrapError(checkpoint)
        chunks.push(part.value)
      }
      current()
      if (signal.aborted) throw new NativeSessionBootstrapError(checkpoint)
    } finally {
      signal.removeEventListener('abort', cancel)
      await reader.cancel().catch(() => undefined)
    }
    checkpoint = 'CONFIGURATION_VALIDATION'
    const data = z
      .object({ code: z.literal(200), msg: z.string(), data: z.unknown() })
      .strict()
      .parse(
        JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
      ).data
    const { receipt } = localNativeSessionThreadBootstrapSchema.parse({ intent, receipt: data })
    if (
      !receipt ||
      Date.parse(receipt.issuedAt) > now() + 5000 ||
      Date.parse(receipt.expiresAt) <= now()
    )
      throw new NativeSessionBootstrapError(checkpoint)
    current()
    return Object.freeze(receipt)
  } catch {
    // Never attach response bodies, server messages, Zod input, URLs or credentials to errors.
    throw new NativeSessionBootstrapError(checkpoint)
  }
}

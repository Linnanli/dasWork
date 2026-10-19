import assert from 'node:assert/strict'
import { createHash, randomUUID, verify } from 'node:crypto'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Test-only signed hold fixture. */

export const canonicalJson = (value) =>
  JSON.stringify(value, (_, current) =>
    current && !Array.isArray(current) && typeof current === 'object'
      ? Object.fromEntries(Object.entries(current).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : current
  )
export const sha256 = (value) => createHash('sha256').update(value).digest('hex')

const deferred = () => {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}
const uuid = (value) =>
  typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value)
const deny = (code) => Object.assign(new Error(code), { code })

/**
 * In-memory conformance fixture only. No production imports, durable claim store,
 * business permission source, OS peer authentication or enterprise qualification.
 * A claim is consumed before sending; UNKNOWN never opens another sending slot.
 */
export class NativeRequestHoldFixture {
  constructor(publicKey, { holdMs = 1500, now = Date.now } = {}) {
    assert(holdMs > 0 && holdMs <= 5000)
    this.publicKey = publicKey
    this.holdMs = holdMs
    this.now = now
    this.attempts = new Map()
    this.originals = new Map()
    this.events = []
    this.failedGenerations = new Set()
  }

  observe(context, authorization, body) {
    if (context && this.failedGenerations.has(this.generationKey(context)))
      throw deny('AUTHENTICATION_TERMINATED')
    if (!context || authorization !== `Bearer ${context.token}`) throw deny('UNAUTHENTICATED')
    if (!context.current || context.leaseUntil <= this.now()) throw deny('AUTHORITY_REVOKED')
    const parsed = JSON.parse(body)
    const metadata = JSON.parse(parsed.client_metadata?.['x-codex-turn-metadata'] ?? '{}')
    if (
      !uuid(metadata.turn_id) ||
      metadata.thread_id !== context.threadId ||
      metadata.enterprise_binding_id !== context.bindingId
    )
      throw deny('REQUEST_SCOPE_MISMATCH')
    const digest = sha256(canonicalJson(parsed))
    const identity = `${context.bindingId}/${metadata.turn_id}/${digest}`
    if (this.originals.has(identity)) {
      const original = this.attempts.get(this.originals.get(identity))
      this.events.push({ type: 'DUPLICATE_REFUSED', attemptId: original.id, state: original.state })
      throw deny('ORIGINAL_ATTEMPT_ONLY')
    }
    const id = randomUUID(),
      wake = deferred()
    const challenge = Object.freeze({
      profile: 'NATIVE_REQUEST_HOLD_FIXTURE_V1',
      schemaVersion: 1,
      enterpriseId: context.enterpriseId,
      taskId: context.taskId,
      generation: context.generation,
      taskVersion: context.taskVersion,
      authVersion: context.authVersion,
      policyEpoch: context.policyEpoch,
      leaseSequence: context.leaseSequence,
      nativeProcessGeneration: context.nativeProcessGeneration,
      bindingId: context.bindingId,
      leaseId: context.leaseId,
      executionInstanceId: context.executionInstanceId,
      sessionRef: context.sessionRef,
      nativeThreadId: metadata.thread_id,
      nativeTurnId: metadata.turn_id,
      credentialFingerprint: sha256(context.token),
      requestDigest: digest,
      attemptId: id,
      nonce: randomUUID(),
      expiresAt: new Date(Math.min(this.now() + this.holdMs, context.leaseUntil)).toISOString()
    })
    const attempt = {
      id,
      context,
      challenge,
      wake,
      state: 'HELD',
      dispatches: 0,
      wireDigest: sha256(body)
    }
    attempt.timer = setTimeout(
      () => this.stop(id, 'EXPIRED'),
      Date.parse(challenge.expiresAt) - this.now()
    )
    this.attempts.set(id, attempt)
    this.originals.set(identity, id)
    this.events.push({ type: 'HELD', attemptId: id })
    return attempt
  }

  payload(challenge) {
    return Buffer.from(`${canonicalJson(challenge)}\n`, 'utf8')
  }

  confirm(challenge, signature) {
    const attempt = this.attempts.get(challenge.attemptId)
    if (!attempt || canonicalJson(challenge) !== canonicalJson(attempt.challenge))
      throw deny('CONFIRMATION_MISMATCH')
    if (attempt.state !== 'HELD') throw deny('CONFIRMATION_REPLAYED_OR_TERMINAL')
    if (!this.current(attempt)) {
      this.stop(attempt.id, 'REJECTED')
      throw deny('AUTHORITY_REVOKED')
    }
    if (!verify(null, this.payload(challenge), this.publicKey, signature))
      throw deny('SIGNATURE_INVALID')
    attempt.state = 'CONFIRMED'
    this.events.push({ type: 'CONFIRMED', attemptId: attempt.id })
    attempt.wake.resolve(true)
    return attempt.id
  }

  current(attempt) {
    const { context, challenge } = attempt
    const scope = [
      'enterpriseId',
      'taskId',
      'generation',
      'taskVersion',
      'authVersion',
      'policyEpoch',
      'bindingId',
      'leaseId',
      'leaseSequence',
      'executionInstanceId',
      'nativeProcessGeneration',
      'sessionRef'
    ]
    return (
      !this.failedGenerations.has(this.generationKey(context)) &&
      context.current &&
      context.leaseUntil > this.now() &&
      Date.parse(challenge.expiresAt) > this.now() &&
      scope.every((key) => context[key] === challenge[key]) &&
      context.threadId === challenge.nativeThreadId &&
      sha256(context.token) === challenge.credentialFingerprint
    )
  }

  claim(id) {
    const attempt = this.attempts.get(id)
    if (!attempt || attempt.state !== 'CONFIRMED' || !this.current(attempt)) {
      if (attempt && ['HELD', 'CONFIRMED'].includes(attempt.state)) this.stop(id, 'REJECTED')
      throw deny('DISPATCH_NOT_AUTHORIZED')
    }
    // Synchronous fixture CAS. Production must use a durable distributed transaction.
    attempt.state = 'CLAIMED'
    attempt.dispatches++
    clearTimeout(attempt.timer)
    this.events.push({ type: 'CLAIMED', attemptId: id })
    return attempt.challenge
  }

  generationKey(context) {
    return `${context.enterpriseId}/${context.taskId}/${context.generation}`
  }

  failAuthentication(id) {
    const original = this.attempts.get(id)
    assert(original)
    this.failedGenerations.add(this.generationKey(original.context))
    for (const attempt of this.attempts.values()) {
      if (this.generationKey(attempt.context) !== this.generationKey(original.context)) continue
      if (['HELD', 'CONFIRMED'].includes(attempt.state)) this.stop(attempt.id, 'REJECTED')
      else if (attempt.state === 'CLAIMED') attempt.state = 'UNKNOWN'
    }
    this.events.push({ type: 'AUTHENTICATION_FAILED', attemptId: id })
  }

  finish(id, state) {
    const attempt = this.attempts.get(id)
    assert(attempt?.state === 'CLAIMED' && ['DONE', 'UNKNOWN'].includes(state))
    attempt.state = state
    this.events.push({ type: state, attemptId: id })
  }

  stop(id, state) {
    const attempt = this.attempts.get(id)
    assert(['EXPIRED', 'REJECTED', 'CANCELLED'].includes(state))
    if (!attempt || !['HELD', 'CONFIRMED'].includes(attempt.state)) return
    attempt.state = state
    clearTimeout(attempt.timer)
    attempt.wake.resolve(false)
    this.events.push({ type: state, attemptId: id })
  }

  close() {
    for (const attempt of this.attempts.values()) this.stop(attempt.id, 'CANCELLED')
  }
}

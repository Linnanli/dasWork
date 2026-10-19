import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import test from 'node:test'
import {
  NativeRequestHoldFixture,
  canonicalJson
} from '../fixtures/native-request-hold-fixture.mjs'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Fixture contract tests. */

function setup(options) {
  const keys = generateKeyPairSync('ed25519')
  const gate = new NativeRequestHoldFixture(keys.publicKey, options)
  const context = Object.fromEntries(
    [
      'enterpriseId',
      'taskId',
      'bindingId',
      'leaseId',
      'executionInstanceId',
      'sessionRef',
      'threadId'
    ].map((key) => [key, randomUUID()])
  )
  Object.assign(context, {
    token: `sk-${randomUUID()}`,
    generation: '1',
    taskVersion: '1',
    authVersion: '1',
    policyEpoch: '1',
    leaseSequence: '1',
    nativeProcessGeneration: randomUUID(),
    current: true,
    leaseUntil: Date.now() + 60_000
  })
  const body = {
    model: 'fixture-model',
    input: [{ type: 'message', content: 'synthetic' }],
    client_metadata: {
      'x-codex-turn-metadata': JSON.stringify({
        thread_id: context.threadId,
        turn_id: randomUUID(),
        enterprise_binding_id: context.bindingId
      })
    }
  }
  const observe = (value = body) =>
    gate.observe(context, `Bearer ${context.token}`, JSON.stringify(value))
  const confirm = (attempt, key = keys.privateKey) =>
    gate.confirm(attempt.challenge, sign(null, gate.payload(attempt.challenge), key))
  return { gate, context, body, observe, confirm }
}

test('object order does not change identity; arrays and every scalar do', () => {
  assert.equal(
    canonicalJson({ b: { y: 2, x: 1 }, a: [1, 2] }),
    canonicalJson({ a: [1, 2], b: { x: 1, y: 2 } })
  )
  assert.notEqual(canonicalJson({ a: [1, 2] }), canonicalJson({ a: [2, 1] }))
  assert.notEqual(canonicalJson({ a: '1' }), canonicalJson({ a: 1 }))
})
test('unauthenticated and cross-task traffic never creates an attempt', () => {
  const f = setup()
  try {
    assert.throws(
      () => f.gate.observe(f.context, undefined, JSON.stringify(f.body)),
      /UNAUTHENTICATED/
    )
    const other = { ...f.context, bindingId: randomUUID() }
    assert.throws(
      () => f.gate.observe(other, `Bearer ${other.token}`, JSON.stringify(f.body)),
      /REQUEST_SCOPE_MISMATCH/
    )
    assert.equal(f.gate.attempts.size, 0)
  } finally {
    f.gate.close()
  }
})
test('unsigned and wrong-key confirmations cannot claim', () => {
  const f = setup()
  try {
    const attempt = f.observe()
    assert.throws(() => f.gate.claim(attempt.id), /DISPATCH_NOT_AUTHORIZED/)
    assert.equal(attempt.dispatches, 0)
    // Claim denial closes this attempt; use a distinct request for wrong-key validation.
    const next = f.observe({ ...f.body, input: [] })
    assert.throws(
      () => f.confirm(next, generateKeyPairSync('ed25519').privateKey),
      /SIGNATURE_INVALID/
    )
    assert.equal(next.state, 'HELD')
    assert.equal(next.dispatches, 0)
  } finally {
    f.gate.close()
  }
})
test('signed confirmation binds every immutable challenge field', () => {
  const f = setup()
  try {
    const attempt = f.observe()
    for (const key of Object.keys(attempt.challenge)) {
      const altered = { ...attempt.challenge, [key]: key === 'schemaVersion' ? 2 : 'changed' }
      assert.throws(() => f.gate.confirm(altered, Buffer.alloc(64)), /CONFIRMATION_MISMATCH/)
    }
    assert.equal(attempt.state, 'HELD')
    f.confirm(attempt)
    assert.throws(() => f.confirm(attempt), /CONFIRMATION_REPLAYED_OR_TERMINAL/)
    f.gate.claim(attempt.id)
    assert.throws(() => f.gate.claim(attempt.id), /DISPATCH_NOT_AUTHORIZED/)
    assert.equal(attempt.dispatches, 1)
  } finally {
    f.gate.close()
  }
})
test('duplicate canonical body preserves the original attempt before and after sending', () => {
  const f = setup()
  try {
    const attempt = f.observe()
    assert.throws(
      () => f.observe(Object.fromEntries(Object.entries(f.body).reverse())),
      /ORIGINAL_ATTEMPT_ONLY/
    )
    f.confirm(attempt)
    f.gate.claim(attempt.id)
    f.gate.finish(attempt.id, 'DONE')
    assert.throws(() => f.observe(), /ORIGINAL_ATTEMPT_ONLY/)
    assert.equal(f.gate.attempts.size, 1)
    assert.equal(attempt.dispatches, 1)
  } finally {
    f.gate.close()
  }
})
test('expiry cannot restart the waiting period or accept late confirmation', async () => {
  const f = setup({ holdMs: 15 })
  try {
    const attempt = f.observe()
    assert.equal(await attempt.wake.promise, false)
    assert.equal(attempt.state, 'EXPIRED')
    assert.throws(() => f.confirm(attempt), /CONFIRMATION_REPLAYED_OR_TERMINAL/)
    assert.throws(() => f.observe(), /ORIGINAL_ATTEMPT_ONLY/)
    assert.equal(attempt.dispatches, 0)
  } finally {
    f.gate.close()
  }
})
test('logout between confirmation and dispatch closes the original slot', () => {
  const f = setup()
  try {
    const attempt = f.observe()
    f.confirm(attempt)
    f.context.current = false
    assert.throws(() => f.gate.claim(attempt.id), /DISPATCH_NOT_AUTHORIZED/)
    assert.equal(attempt.state, 'REJECTED')
    assert.equal(attempt.dispatches, 0)
  } finally {
    f.gate.close()
  }
})
test('UNKNOWN keeps the consumed dispatch slot closed', () => {
  const f = setup()
  try {
    const attempt = f.observe()
    f.confirm(attempt)
    f.gate.claim(attempt.id)
    f.gate.finish(attempt.id, 'UNKNOWN')
    assert.throws(() => f.observe(), /ORIGINAL_ATTEMPT_ONLY/)
    assert.equal(attempt.dispatches, 1)
  } finally {
    f.gate.close()
  }
})
test('a distinct tool continuation is held as a separate attempt', () => {
  const f = setup()
  try {
    const first = f.observe()
    f.confirm(first)
    f.gate.claim(first.id)
    f.gate.finish(first.id, 'DONE')
    const second = f.observe({
      ...f.body,
      input: [
        ...f.body.input,
        { type: 'function_call_output', call_id: 'fixture', output: 'synthetic' }
      ]
    })
    assert.notEqual(first.id, second.id)
    assert.equal(second.state, 'HELD')
    assert.equal(second.dispatches, 0)
  } finally {
    f.gate.close()
  }
})

test('every current scope field is rechecked after a valid confirmation', () => {
  for (const field of [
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
    'sessionRef',
    'threadId',
    'token'
  ]) {
    const f = setup()
    try {
      const attempt = f.observe()
      f.confirm(attempt)
      f.context[field] = 'changed'
      assert.throws(() => f.gate.claim(attempt.id), /DISPATCH_NOT_AUTHORIZED/, field)
      assert.equal(attempt.dispatches, 0, field)
    } finally {
      f.gate.close()
    }
  }
})

test('authentication failure closes pending calls and new bodies even after Key rotation', () => {
  const f = setup()
  try {
    const first = f.observe()
    const next = f.observe({ ...f.body, input: [] })
    f.confirm(next)
    f.gate.failAuthentication(first.id)
    assert.equal(first.state, 'REJECTED')
    assert.equal(next.state, 'REJECTED')
    f.context.token = `sk-${randomUUID()}`
    assert.throws(
      () => f.observe({ ...f.body, input: [{ type: 'message', content: 'different' }] }),
      /AUTHENTICATION_TERMINATED/
    )
    assert.throws(() => f.gate.claim(next.id), /DISPATCH_NOT_AUTHORIZED/)
    assert.equal(next.dispatches, 0)
  } finally {
    f.gate.close()
  }
})

test('authentication failure after sending keeps UNKNOWN and closes the generation', () => {
  const f = setup()
  try {
    const first = f.observe()
    f.confirm(first)
    f.gate.claim(first.id)
    f.gate.failAuthentication(first.id)
    assert.equal(first.state, 'UNKNOWN')
    assert.equal(first.dispatches, 1)
    assert.throws(() => f.observe(), /AUTHENTICATION_TERMINATED/)
    assert.throws(() => f.gate.claim(first.id), /DISPATCH_NOT_AUTHORIZED/)
  } finally {
    f.gate.close()
  }
})

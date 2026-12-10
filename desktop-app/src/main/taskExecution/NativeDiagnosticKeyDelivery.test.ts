import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NativeDiagnosticKeyDelivery } from './NativeDiagnosticKeyDelivery'
import { NativeDiagnosticCaseJournal } from './NativeDiagnosticCaseJournal'
import type { ExecutionIdentity } from './ExecutionIdentity'
import type { NativeDiagnosticBootstrapConfig } from './NativeDiagnosticBootstrap'
import type { NativeDiagnosticKeyClaimIntent } from './NativeDiagnosticKeyClaim'

let root: string
const secrets = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'gnome_libsecret',
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (value: Buffer) => value.toString()
}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'daswork-diagnostic-key-'))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

function fixture(): {
  config: NativeDiagnosticBootstrapConfig
  intent: NativeDiagnosticKeyClaimIntent
  identity: Pick<ExecutionIdentity, 'claimNativeDiagnosticKey' | 'readNativeDiagnosticKeyDelivery'>
} {
  const operationId = randomUUID(),
    checkId = randomUUID(),
    sessionRef = randomUUID(),
    executionInstanceId = randomUUID()
  const now = Date.now(),
    nativeExpiresAt = new Date(now + 120_000).toISOString()
  const intent: NativeDiagnosticKeyClaimIntent = {
    delivery: {
      schemaVersion: 1,
      profile: 'NATIVE_DIAGNOSTIC_KEY_DELIVERY_V1',
      operationId,
      checkId,
      fingerprint: 'a'.repeat(64),
      expiresAt: new Date(now + 25_000).toISOString(),
      nativeExpiresAt,
      state: 'AVAILABLE'
    },
    sessionRef,
    executionInstanceId,
    claimNonce: randomUUID()
  }
  const receipt = { ...intent.delivery, state: 'CLAIMED' as const }
  return {
    intent,
    config: {
      schemaVersion: 1,
      profile: 'NATIVE_DIAGNOSTIC_BOOTSTRAP_CONFIG_V1',
      operationId,
      checkId,
      route: 'dw-model-100-r1-p1',
      suiteId: 'main-client-appserver',
      suiteVersion: '1',
      maxCalls: 7,
      enterpriseId: randomUUID(),
      subjectId: '42',
      sessionRef,
      executionInstanceId,
      proofKeyFingerprint: 'b'.repeat(64),
      authenticatedKeyFingerprint: intent.delivery.fingerprint,
      serviceId: 'service',
      gatewayId: 'gateway',
      inferenceBaseUrl: 'https://gateway.example.test/v1',
      providerId: 'daswork_enterprise',
      wireApi: 'responses',
      issuedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 60_000).toISOString(),
      runtimeQualified: false,
      executionAuthorized: false
    },
    identity: {
      claimNativeDiagnosticKey: vi.fn(async (_config, persistence) => {
        await persistence.beforePost(intent)
        return { delivery: 'UNCONFIRMED' as const, receipt }
      }),
      readNativeDiagnosticKeyDelivery: vi.fn(async () => receipt)
    }
  }
}

describe('durable Main diagnostic key delivery', () => {
  it('restarts with readback only after the original claim intent was committed', async () => {
    const f = fixture(),
      context = { requireCurrent: () => undefined },
      consume = vi.fn()
    const delivery = new NativeDiagnosticKeyDelivery(
      f.identity,
      new NativeDiagnosticCaseJournal(root, secrets)
    )
    expect((await delivery.claim(f.config, context, consume)).delivery).toBe('UNCONFIRMED')
    const restarted = new NativeDiagnosticKeyDelivery(
      f.identity,
      new NativeDiagnosticCaseJournal(root, secrets)
    )
    expect((await restarted.claim(f.config, context, consume)).receipt.state).toBe('CLAIMED')
    expect(f.identity.claimNativeDiagnosticKey).toHaveBeenCalledTimes(1)
    expect(f.identity.readNativeDiagnosticKeyDelivery).toHaveBeenCalledTimes(1)
    expect(consume).not.toHaveBeenCalled()
  })

  it('rejects changed original metadata during recovery without another claim', async () => {
    const f = fixture(),
      context = { requireCurrent: () => undefined }
    const journal = new NativeDiagnosticCaseJournal(root, secrets)
    await journal.reserveKeyClaim(f.intent)
    vi.mocked(f.identity.readNativeDiagnosticKeyDelivery).mockResolvedValue({
      ...f.intent.delivery,
      checkId: randomUUID(),
      state: 'CLAIMED'
    })
    const delivery = new NativeDiagnosticKeyDelivery(f.identity, journal)
    await expect(delivery.recover(f.config.operationId, context)).rejects.toThrow(
      'differs from retained claim'
    )
    expect(f.identity.claimNativeDiagnosticKey).not.toHaveBeenCalled()
  })

  it('never calls identity when the diagnostic was cancelled', async () => {
    const f = fixture(),
      controller = new AbortController()
    controller.abort()
    const delivery = new NativeDiagnosticKeyDelivery(
      f.identity,
      new NativeDiagnosticCaseJournal(root, secrets)
    )
    await expect(
      delivery.claim(
        f.config,
        { signal: controller.signal, requireCurrent: () => undefined },
        vi.fn()
      )
    ).rejects.toThrow('cancelled')
    expect(f.identity.claimNativeDiagnosticKey).not.toHaveBeenCalled()
  })
})

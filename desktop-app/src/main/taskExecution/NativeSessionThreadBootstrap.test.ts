import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  localNativeSessionThreadBootstrapSchema,
  nativeSessionThreadBootstrapConfigPath,
  nativeSessionThreadBootstrapConfigSchema,
  nativeThreadBootstrapConfigSchema,
  type NativeSessionThreadBootstrapConfig
} from './NativeThreadBootstrap'

function source(): {
  intent: Record<string, unknown>
  receipt: NativeSessionThreadBootstrapConfig
} {
  const now = Date.now()
  const owner = {
    schemaVersion: 3 as const,
    creationOperationId: randomUUID(),
    clientTaskId: randomUUID(),
    enterpriseId: randomUUID(),
    subjectId: '42',
    sessionRef: randomUUID(),
    sessionExpiresAt: new Date(now + 86_400_000).toISOString()
  }
  return {
    intent: { ...owner, profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V3' },
    receipt: {
      ...owner,
      profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V3',
      credentialContract: 'LITELLM_SESSION_V1',
      requestAdmissionProfile: 'LITELLM_SESSION_ADMISSION_V1',
      authVersion: '3',
      serviceId: 'session-service',
      gatewayId: 'session-gateway',
      inferenceBaseUrl: 'https://gateway.fixture.invalid/v1',
      providerId: 'daswork_enterprise',
      wireApi: 'responses',
      requiresOpenaiAuth: false,
      supportsWebsockets: false,
      requestMaxRetries: 0,
      streamMaxRetries: 0,
      requiresExplicitModelAtTurnStart: true,
      issuedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 60_000).toISOString(),
      runtimeQualified: false,
      executionAuthorized: false
    }
  }
}

describe('session native bootstrap contract', () => {
  it('retains a 24-hour session and a short read observation with no proof, Key or sending permission', () => {
    const value = source()
    expect(localNativeSessionThreadBootstrapSchema.parse(value)).toEqual(value)
    expect(
      localNativeSessionThreadBootstrapSchema.parse({ ...value, receipt: null }).receipt
    ).toBeNull()
    expect(nativeThreadBootstrapConfigSchema.safeParse(value.receipt).success).toBe(false)
    const query = {
      schemaVersion: 3 as const,
      creationOperationId: value.receipt.creationOperationId,
      clientTaskId: value.receipt.clientTaskId
    }
    expect(nativeSessionThreadBootstrapConfigPath(query)).toBe(
      '/desktop/ai/native-bootstrap-config?' +
        new URLSearchParams({
          schemaVersion: '3',
          creationOperationId: query.creationOperationId,
          clientTaskId: query.clientTaskId
        }).toString()
    )
    expect(() =>
      nativeSessionThreadBootstrapConfigPath({
        ...query,
        executionInstanceId: randomUUID()
      } as never)
    ).toThrow()
  })

  it.each(['executionInstanceId', 'proofKeyFingerprint', 'key', 'modelId', 'maySend'])(
    'rejects a receipt containing legacy or caller authority field %s',
    (field) => {
      const value = source()
      expect(
        nativeSessionThreadBootstrapConfigSchema.safeParse({ ...value.receipt, [field]: 'caller' })
          .success
      ).toBe(false)
    }
  )

  it.each([
    'enterpriseId',
    'subjectId',
    'sessionRef',
    'creationOperationId',
    'clientTaskId',
    'sessionExpiresAt'
  ])('cannot attach a receipt to a different retained %s', (field) => {
    const value = source()
    const changed =
      field === 'subjectId'
        ? '43'
        : field === 'sessionExpiresAt'
          ? new Date(Date.parse(value.receipt.sessionExpiresAt) + 1_000).toISOString()
          : randomUUID()
    expect(
      localNativeSessionThreadBootstrapSchema.safeParse({
        ...value,
        receipt: { ...value.receipt, [field]: changed }
      }).success
    ).toBe(false)
  })

  it.each([
    { schemaVersion: 2 },
    { profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V2' },
    { requestAdmissionProfile: 'NATIVE_REQUEST_ATOMIC_ADMISSION_V2' },
    { credentialContract: 'ENTERPRISE_CREDENTIAL_V1' },
    { runtimeQualified: true },
    { executionAuthorized: true },
    { requestMaxRetries: 1 },
    { streamMaxRetries: 1 }
  ])('does not reinterpret a legacy receipt, execution grant or retry policy: %j', (changed) => {
    expect(
      nativeSessionThreadBootstrapConfigSchema.safeParse({ ...source().receipt, ...changed })
        .success
    ).toBe(false)
  })

  it.each(['zero', 'reversed', 'over-60s', 'after-session'])(
    'rejects an invalid observation lifetime: %s',
    (kind) => {
      const value = source().receipt
      if (kind === 'zero') value.expiresAt = value.issuedAt
      if (kind === 'reversed')
        value.expiresAt = new Date(Date.parse(value.issuedAt) - 1).toISOString()
      if (kind === 'over-60s')
        value.expiresAt = new Date(Date.parse(value.issuedAt) + 60_001).toISOString()
      if (kind === 'after-session')
        value.sessionExpiresAt = new Date(Date.parse(value.expiresAt) - 1).toISOString()
      expect(nativeSessionThreadBootstrapConfigSchema.safeParse(value).success).toBe(false)
    }
  )

  it.each([
    'http://gateway.fixture.invalid/v1',
    'https://key@gateway.fixture.invalid/v1',
    'https://gateway.fixture.invalid/v1?key=caller',
    'https://gateway.fixture.invalid/v1#caller',
    'https://gateway.fixture.invalid/v1/',
    'https://gateway.fixture.invalid/%76%31'
  ])('keeps the existing trusted inference URL boundary: %s', (inferenceBaseUrl) => {
    expect(
      nativeSessionThreadBootstrapConfigSchema.safeParse({ ...source().receipt, inferenceBaseUrl })
        .success
    ).toBe(false)
  })
})

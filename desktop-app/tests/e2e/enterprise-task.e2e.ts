import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { EnterpriseExecutionIdentity } from '../../src/main/enterprise/EnterpriseExecutionIdentity'
import { privateSessionSchema } from '../../src/main/enterprise/EnterpriseSessionStore'
import { EnterpriseBackend } from './support/enterpriseBackend'
import {
  desktopCredentialBodyHash,
  type DesktopCredentialIntent
} from '../../src/main/enterprise/EnterpriseDesktopCredentialProof'
import {
  desktopCredentialCleanupBodyHash,
  type DesktopCredentialCleanupIntent
} from '../../src/main/enterprise/EnterpriseDesktopCredentialCleanupProof'

/** Production Main class in Node against real Java/PG/Redis. Thread IDs are fixture observations, not native execution proof. */
test('real Main task signature preserves owner, resolves lost acknowledgement and discards late account results', async () => {
  test.setTimeout(240_000)
  const backend = new EnterpriseBackend(),
    paths: string[] = []
  const password = `隔离 任务 9Q!${randomBytes(16).toString('hex')}`
  let loseAcknowledgement = true,
    holdAcknowledgement = false,
    loseCredentialAcknowledgement = false,
    loseCleanupAcknowledgement = false,
    holdCredentialAcknowledgement = false,
    holdClaimAcknowledgement = false,
    claimArrived!: () => void,
    credentialArrived!: () => void,
    credentialRelease!: () => void,
    arrived!: () => void,
    release!: () => void
  const arrival = new Promise<void>((resolveArrival) => {
    arrived = resolveArrival
  })
  const held = new Promise<void>((resolveHold) => {
    release = resolveHold
  })
  const credentialArrival = new Promise<void>((resolve) => {
    credentialArrived = resolve
  })
  const credentialHeld = new Promise<void>((resolve) => {
    credentialRelease = resolve
  })
  const claimArrival = new Promise<void>((resolve) => {
    claimArrived = resolve
  })
  const identity = new EnterpriseExecutionIdentity({
    allowLoopback: true,
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname
      paths.push(path)
      const response = await fetch(url, init)
      if (path.endsWith('/credentials:revoke') && loseCleanupAcknowledgement) {
        loseCleanupAcknowledgement = false
        await response.body?.cancel()
        throw new Error('Actual committed cleanup refusal acknowledgement intentionally lost')
      }
      if (path.endsWith('/credentials:issue') || path.endsWith('/credentials:claim')) {
        if (path.endsWith('/credentials:claim') && holdClaimAcknowledgement) {
          claimArrived()
          await credentialHeld
        }
        if (holdCredentialAcknowledgement) {
          credentialArrived()
          await credentialHeld
        }
        if (loseCredentialAcknowledgement) {
          loseCredentialAcknowledgement = false
          await response.body?.cancel()
          throw new Error('Actual committed credential refusal acknowledgement intentionally lost')
        }
      }
      if (path === '/desktop/ai/tasks' && response.ok) {
        if (holdAcknowledgement) {
          arrived()
          await held
        }
        if (loseAcknowledgement) {
          loseAcknowledgement = false
          await response.body?.cancel()
          throw new Error('Actual committed task response intentionally lost')
        }
      }
      return response
    }
  })
  const evidence: Record<string, unknown> = {
    project: backend.project,
    paidCalls: 0,
    costCny: '0.00',
    runtimeQualified: false,
    realNativeThreadQualified: false,
    executionPermitGranted: false
  }
  try {
    await backend.start()
    await backend.api('/enterprise/setup', {
      enterpriseName: '任务隔离企业',
      login: 'task.admin',
      name: '隔离管理员',
      password,
      confirmPassword: password,
      commandId: randomUUID()
    })
    const original = privateSessionSchema.parse({
      ...(await backend.api('/desktop/auth/login', { login: 'task.admin', password })),
      baseUrl: backend.baseUrl
    })
    identity.updateSession(original)
    const input = {
      operationId: randomUUID(),
      clientTaskId: randomUUID(),
      nativeThreadId: `fixture-control-${randomUUID()}`
    }
    const receipt = await identity.createTask(input)
    expect(receipt).toMatchObject({
      ...input,
      enterpriseId: original.enterpriseId,
      createdSessionRef: original.sessionRef,
      runtimeQualified: false,
      version: '1'
    })
    expect(paths.filter((path) => path === '/desktop/ai/tasks')).toHaveLength(1)
    expect(paths.at(-1)).toBe(`/desktop/ai/operations/${input.operationId}`)
    expect(await backend.sql('select count(*) from enterprise_ai_desktop_task_owner')).toBe('1')
    evidence.productionMainSignatureAcceptedByRealJava = true
    evidence.committedLostAcknowledgementResolvedWithoutReplay = true
    const credentialInput = {
      operationId: randomUUID(),
      taskId: receipt.taskId,
      expectedVersion: '1',
      preparationOperationId: randomUUID(),
      action: 'ISSUE' as const
    }
    let originalCredential!: DesktopCredentialIntent
    const credentialRefusal = await identity.issueCredential(credentialInput, async (intent) => {
      expect(paths.filter((path) => path.includes('credential'))).toHaveLength(0)
      originalCredential = intent
    })
    expect(credentialRefusal).toMatchObject({
      state: 'REJECTED',
      action: 'ISSUE',
      errorCode: 'RUNTIME_NOT_QUALIFIED',
      bodyHash: desktopCredentialBodyHash(originalCredential),
      executionAuthorized: false
    })
    expect(await identity.readCredentialOperation(originalCredential)).toEqual(credentialRefusal)
    const issuePath = `/desktop/ai/tasks/${receipt.taskId}/credentials:issue`
    expect(paths.filter((path) => path === issuePath)).toHaveLength(1)
    loseCredentialAcknowledgement = true
    const lostCredential = await identity.issueCredential(
      { ...credentialInput, operationId: randomUUID() },
      async () => undefined
    )
    expect(lostCredential).toMatchObject({ state: 'REJECTED', errorCode: 'RUNTIME_NOT_QUALIFIED' })
    expect(paths.filter((path) => path === issuePath)).toHaveLength(2)
    expect(await backend.sql('select count(*) from enterprise_ai_credential_control_receipt')).toBe(
      '2'
    )
    expect(
      await backend.sql(
        'select count(*) from enterprise_ai_credential_challenge where consumed_at is not null'
      )
    ).toBe('2')
    evidence.productionMainCredentialSignatureAndCanonicalVectorAcceptedByRealJava = true
    evidence.signedIssueDeniedByIndependentQualificationWithoutCreatingKey = true
    evidence.lostCredentialRefusalAcknowledgementRecoveredWithoutSignedReplay = true
    const claimPath = `/desktop/ai/tasks/${receipt.taskId}/credentials:claim`
    const claimInput = { ...credentialInput, operationId: randomUUID(), action: 'CLAIM' as const }
    const sourceExpiresAt = new Date(Date.now() + 120_000).toISOString()
    let originalClaim!: DesktopCredentialIntent,
      materialCallbacks = 0
    const receive = async (): Promise<void> => {
      materialCallbacks++
    }
    const claimRefusal = await identity.claimCredential(
      claimInput,
      sourceExpiresAt,
      async (intent) => {
        originalClaim = intent
        expect(paths.filter((path) => path === claimPath)).toHaveLength(0)
      },
      receive
    )
    expect(claimRefusal).toMatchObject({
      delivery: 'UNCONFIRMED',
      receipt: {
        state: 'REJECTED',
        action: 'CLAIM',
        errorCode: 'RUNTIME_NOT_QUALIFIED',
        bodyHash: desktopCredentialBodyHash(originalClaim),
        executionAuthorized: false
      }
    })
    expect(await identity.readCredentialOperation(originalClaim)).toEqual(claimRefusal.receipt)
    loseCredentialAcknowledgement = true
    const lostClaim = await identity.claimCredential(
      { ...claimInput, operationId: randomUUID() },
      sourceExpiresAt,
      async () => undefined,
      receive
    )
    expect(lostClaim).toMatchObject({
      delivery: 'UNCONFIRMED',
      receipt: { state: 'REJECTED', action: 'CLAIM', errorCode: 'RUNTIME_NOT_QUALIFIED' }
    })
    expect(paths.filter((path) => path === claimPath)).toHaveLength(2)
    expect(
      await backend.sql(
        "select count(*) from enterprise_ai_credential_control_receipt where action='CLAIM'"
      )
    ).toBe('2')
    expect(
      await backend.sql(
        "select count(*) from enterprise_ai_credential_challenge where action='CLAIM' and consumed_at is not null"
      )
    ).toBe('2')
    expect(materialCallbacks).toBe(0)
    evidence.productionMainOriginalClaimSignatureAcceptedByRealJava = true
    evidence.claimDeniedByIndependentQualificationWithNoMaterialCallback = true
    evidence.lostClaimRefusalAcknowledgementUsesMetadataGetOnly = true
    const cleanupInput = {
      operationId: randomUUID(),
      taskId: receipt.taskId,
      credentialOperationId: credentialInput.operationId
    }
    let originalCleanup!: DesktopCredentialCleanupIntent
    const cleanupRefusal = await identity.cleanupCredential(cleanupInput, async (intent) => {
      originalCleanup = intent
    })
    expect(cleanupRefusal).toMatchObject({
      ...cleanupInput,
      state: 'REJECTED',
      errorCode: 'CREDENTIAL_SOURCE_UNAVAILABLE',
      bodyHash: desktopCredentialCleanupBodyHash(originalCleanup),
      executionAuthorized: false
    })
    expect(await identity.readCredentialCleanup(originalCleanup)).toEqual(cleanupRefusal)
    loseCleanupAcknowledgement = true
    const lostCleanup = await identity.cleanupCredential(
      { ...cleanupInput, operationId: randomUUID() },
      async () => undefined
    )
    expect(lostCleanup).toMatchObject({
      state: 'REJECTED',
      errorCode: 'CREDENTIAL_SOURCE_UNAVAILABLE',
      executionAuthorized: false
    })
    const cleanupPath = `/desktop/ai/tasks/${receipt.taskId}/credentials:revoke`
    expect(paths.filter((path) => path === cleanupPath)).toHaveLength(2)
    expect(await backend.sql('select count(*) from enterprise_ai_credential_cleanup_receipt')).toBe(
      '2'
    )
    expect(
      await backend.sql(
        'select count(*) from enterprise_ai_credential_cleanup_challenge where consumed_at is not null'
      )
    ).toBe('2')
    evidence.productionMainCleanupSignatureAcceptedByRealJava = true
    evidence.originalRejectedIssueCannotBecomeCleanupTargetOrCreateMaterial = true
    evidence.lostCleanupRefusalAcknowledgementReadsOnlyOriginalMetadata = true
    holdAcknowledgement = true
    const late = identity.createTask({
      operationId: randomUUID(),
      clientTaskId: randomUUID(),
      nativeThreadId: `fixture-late-${randomUUID()}`
    })
    const rejected = expect(late).rejects.toThrow('Execution identity changed')
    await arrival
    holdCredentialAcknowledgement = true
    const lateCredentialInput = { ...credentialInput, operationId: randomUUID() }
    const lateCredential = identity.issueCredential(lateCredentialInput, async () => undefined)
    const credentialRejected = expect(lateCredential).rejects.toThrow('Execution identity changed')
    await credentialArrival
    holdClaimAcknowledgement = true
    const lateClaimInput = { ...claimInput, operationId: randomUUID() }
    const lateClaim = identity.claimCredential(
      lateClaimInput,
      sourceExpiresAt,
      async () => undefined,
      receive
    )
    const claimRejected = expect(lateClaim).rejects.toThrow('Execution identity changed')
    await claimArrival
    identity.updateSession(null)
    release()
    credentialRelease()
    await rejected
    await credentialRejected
    await claimRejected
    expect(await backend.sql('select count(*) from enterprise_ai_task')).toBe('2')
    expect(identity.currentProof).toBeUndefined()
    evidence.committedLateTaskReceiptDiscardedAfterLocalLogout = true
    evidence.committedLateCredentialRefusalDiscardedAfterLocalLogout = true
    expect(await backend.sql('select count(*) from enterprise_ai_credential_control_receipt')).toBe(
      '6'
    )
    expect(paths.filter((path) => path === issuePath)).toHaveLength(3)
    expect(paths.filter((path) => path === claimPath)).toHaveLength(3)
    expect(materialCallbacks).toBe(0)
    evidence.committedLateClaimRefusalDiscardedWithoutMaterialOrReplay = true
    await backend.api('/desktop/auth/logout', {}, original.token)
    const fresh = privateSessionSchema.parse({
      ...(await backend.api('/desktop/auth/login', { login: 'task.admin', password })),
      baseUrl: backend.baseUrl
    })
    expect(
      await backend.api(`/desktop/ai/tasks/${receipt.taskId}`, undefined, fresh.token, 'GET')
    ).toEqual(receipt)
    expect(
      await backend.api(
        `/desktop/ai/operations/${input.operationId}`,
        undefined,
        fresh.token,
        'GET'
      )
    ).toEqual(receipt)
    evidence.freshNormalSessionReadsSamePermanentOwnerMetadata = true
    const originalCredentialMetadata = await backend.api(
      `/desktop/ai/credential-operations/${lateCredentialInput.operationId}`,
      undefined,
      fresh.token,
      'GET'
    )
    expect(originalCredentialMetadata).toMatchObject({
      state: 'REJECTED',
      sessionRef: original.sessionRef,
      errorCode: 'RUNTIME_NOT_QUALIFIED',
      executionAuthorized: false
    })
    expect(Object.hasOwn(originalCredentialMetadata, 'key')).toBe(false)
    const originalClaimMetadata = await backend.api(
      `/desktop/ai/credential-operations/${lateClaimInput.operationId}`,
      undefined,
      fresh.token,
      'GET'
    )
    expect(originalClaimMetadata).toMatchObject({
      state: 'REJECTED',
      action: 'CLAIM',
      sessionRef: original.sessionRef,
      errorCode: 'RUNTIME_NOT_QUALIFIED',
      executionAuthorized: false
    })
    expect(Object.hasOwn(originalClaimMetadata, 'key')).toBe(false)
    expect(paths.filter((path) => path === claimPath)).toHaveLength(3)
    expect(materialCallbacks).toBe(0)
    evidence.newOwnerSessionReadsOriginalCredentialMetadataWithoutMaterialOrClaim = true
    identity.updateSession(fresh)
    expect(await identity.readCredentialCleanup(originalCleanup)).toEqual(cleanupRefusal)
    expect(paths.filter((path) => path === cleanupPath)).toHaveLength(2)
    evidence.freshMainOwnerSessionReadsSameOriginalCleanupWithoutCommandReplay = true
    for (const table of [
      'enterprise_ai_generation',
      'enterprise_ai_binding',
      'enterprise_ai_binding_lease',
      'enterprise_ai_native_credential'
    ])
      expect(await backend.sql(`select count(*) from ${table}`)).toBe('0')
    evidence.noGenerationBindingLeaseOrCredentialCreated = true
  } finally {
    release()
    credentialRelease()
    await identity.shutdown()
    await backend.stop()
    evidence.cleanupConfirmed = backend.cleanupConfirmed
    const directory = process.env.DASWORK_E2E_EVIDENCE_DIR
    if (directory) {
      await mkdir(directory, { recursive: true })
      await writeFile(
        join(directory, 'task-main-http-acceptance.json'),
        `${JSON.stringify(evidence, null, 2)}\n`
      )
    }
  }
})

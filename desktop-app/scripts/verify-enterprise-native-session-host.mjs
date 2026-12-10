import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { binaryPath, bounded, filesBelow } from './verify-native-provider-key-refresh.mjs'
import protocolManifest from '../vendors/codex-app-server-client/protocol-manifest.json' with { type: 'json' }

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Executable local production-host probe. */
const here = fileURLToPath(import.meta.url),
  desktopRoot = resolve(dirname(here), '..')
const sha = (value) => createHash('sha256').update(value).digest('hex')

/** Actual production bootstrap reader, creation/host and fixed app-server. No model turns or user login. */
export async function verifyEnterpriseNativeSessionHost() {
  const scratch = mkdtempSync(join(tmpdir(), 'daswork-native-session-host-'))
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    scope:
      'production-session-bootstrap-reader-owner-journal-native-host-fixed-app-server-no-model-turn',
    checks: [],
    failures: [],
    observedNativeMethods: [],
    actualThreadIds: [],
    productionSessionReaderUsed: true,
    productionNativeCreationUsed: true,
    productionNativeHostUsed: true,
    productionOwnerJournalUsed: true,
    secretStorageFixture: 'EPHEMERAL_AES_256_GCM_NOT_OS_KEYCHAIN',
    productionTaskServiceUsed: false,
    javaServiceUsed: false,
    liteLlmUsed: false,
    credentialProfile: 'LITELLM_SESSION_V1',
    nativeTurnStarts: 0,
    paidProviderCalls: 0,
    paidProviderCost: '0.00',
    currency: 'CNY',
    runtimeQualified: false,
    executionAuthorized: false,
    scratchRemoved: false,
    limitations: [
      'Java control HTTP/login authority and Key are local fixtures. Production owner journal uses an ephemeral AES fixture codec, not OS keychain or actual user storage.',
      'Real production NativeCreation and NativeThreadHost use the fixed app-server through the AI-free client; no model turn, actual LiteLLM authorization/budget, Goal, Renderer or full TaskService acceptance.',
      'Private login and logout use the original native process. Secret exclusion is checked on private configuration/history files; independent process attestation and installed package provenance are not qualified.'
    ]
  }
  const managers = []
  let restore
  try {
    const native = binaryPath()
    report.binarySha256 = sha(readFileSync(native))
    report.runtimeVersion = execFileSync(native, ['--version'], {
      encoding: 'utf8',
      timeout: 10_000
    }).trim()
    assert.equal(report.runtimeVersion, `codex-cli ${protocolManifest.schemaGenerator.version}`)
    report.verifierSha256 = sha(readFileSync(here))
    const bundle = join(scratch, 'host.cjs')
    await build({
      stdin: {
        contents: [
          "export { NativeThreadHost } from './src/main/taskExecution/NativeThreadHost'",
          "export { HostCodexConnection } from './src/main/codexRun/HostCodexConnection'",
          "export { ThreadOwnerStore } from './src/main/taskExecution/ThreadOwnerStore'",
          "export { readNativeSessionBootstrap } from './src/main/taskExecution/NativeSessionBootstrapReader'"
        ].join('\n'),
        resolveDir: desktopRoot,
        loader: 'ts'
      },
      outfile: bundle,
      platform: 'node',
      format: 'cjs',
      bundle: true,
      logLevel: 'silent'
    })
    const { NativeThreadHost, HostCodexConnection, ThreadOwnerStore, readNativeSessionBootstrap } =
      createRequire(import.meta.url)(bundle)
    const acquire = HostCodexConnection.prototype.acquireLease
    HostCodexConnection.prototype.acquireLease = async function (...args) {
      const lease = await acquire.apply(this, args)
      const request = lease.client.request.bind(lease.client)
      lease.client.request = async (method, ...rest) => {
        report.observedNativeMethods.push(method)
        if (method === 'turn/start') report.nativeTurnStarts++
        return request(method, ...rest)
      }
      return lease
    }
    restore = () => {
      HostCodexConnection.prototype.acquireLease = acquire
    }
    const session = {
      baseUrl: 'https://enterprise.fixture.invalid',
      token: `private-${randomUUID()}`,
      enterpriseId: randomUUID(),
      sessionRef: randomUUID(),
      purpose: 'NORMAL',
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      user: {
        id: '42',
        login: 'fixture',
        name: 'Fixture',
        role: 'EMPLOYEE',
        state: 'ACTIVE',
        version: 1
      },
      modelCredential: {
        contract: 'LITELLM_SESSION_V1',
        state: 'READY',
        key: `sk-${randomUUID()}`,
        expiresAt: new Date(Date.now() + 86_401_000).toISOString()
      }
    }
    const controller = new AbortController()
    // Isolated probe codec only. The production journal still owns page validation and atomic commits.
    const encryptionKey = randomBytes(32)
    const secrets = {
      isEncryptionAvailable: () => true,
      getSelectedStorageBackend: () => 'gnome_libsecret',
      encryptString: (value) => {
        const iv = randomBytes(12),
          cipher = createCipheriv('aes-256-gcm', encryptionKey, iv)
        const bytes = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
        return Buffer.concat([iv, cipher.getAuthTag(), bytes])
      },
      decryptString: (bytes) => {
        const decipher = createDecipheriv('aes-256-gcm', encryptionKey, bytes.subarray(0, 12))
        decipher.setAuthTag(bytes.subarray(12, 28))
        return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString(
          'utf8'
        )
      }
    }
    const store = new ThreadOwnerStore(scratch, secrets)
    let controlReads = 0
    const owners = []
    for (let index = 0; index < 2; index++) {
      const input = { creationOperationId: randomUUID(), clientTaskId: randomUUID() }
      const owner = {
        schemaVersion: 3,
        source: 'MAIN_NATIVE_SESSION_THREAD_V2',
        enterpriseId: session.enterpriseId,
        subjectId: session.user.id,
        operationId: input.creationOperationId,
        clientTaskId: input.clientTaskId,
        nativeThreadId: null,
        workflow: {
          schemaVersion: 3,
          profile: 'MAIN_NATIVE_SESSION_WORKFLOW_V2',
          intent: {
            requestId: input.creationOperationId,
            sessionRef: session.sessionRef,
            sessionExpiresAt: session.expiresAt,
            textHash: sha('isolated startup fixture'),
            executionMode: 'TURN',
            predecessor: null,
            selection: {
              modelId: '1',
              revision: '1',
              priceRevision: '1',
              policyEpoch: '1',
              catalogVersion: '1',
              capabilityDigest: sha('fixture-model')
            }
          }
        }
      }
      await store.addSession(owner)
      let intent
      const receipt = await readNativeSessionBootstrap(input, {
        session,
        signal: controller.signal,
        requireCurrent: () => assert(!controller.signal.aborted),
        persistIntent: async (value) => {
          intent = value
          owner.workflow.bootstrap = { intent, receipt: null }
          await store.updateSession(owner)
        },
        allowLoopback: false,
        fetch: async (url, options) => {
          assert(intent)
          const durable = await new ThreadOwnerStore(scratch, secrets).readSessionOriginal(
            owner.operationId
          )
          assert.deepEqual(durable.workflow.bootstrap, { intent, receipt: null })
          assert.equal(options.method, 'GET')
          assert.equal(options.redirect, 'error')
          assert.equal(options.headers.Authorization, `Bearer ${session.token}`)
          assert.equal(new URL(url).searchParams.get('schemaVersion'), '3')
          controlReads++
          return new Response(
            JSON.stringify({
              code: 200,
              msg: 'OK',
              data: {
                ...intent,
                profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V3',
                authVersion: '1',
                credentialContract: 'LITELLM_SESSION_V1',
                requestAdmissionProfile: 'LITELLM_SESSION_ADMISSION_V1',
                serviceId: 'fixture',
                gatewayId: 'fixture',
                inferenceBaseUrl: 'https://127.0.0.1:9/v1',
                providerId: 'daswork_enterprise',
                wireApi: 'responses',
                requiresOpenaiAuth: false,
                supportsWebsockets: false,
                requestMaxRetries: 0,
                streamMaxRetries: 0,
                requiresExplicitModelAtTurnStart: true,
                issuedAt: new Date().toISOString(),
                expiresAt: new Date(Date.now() + 59_000).toISOString(),
                runtimeQualified: false,
                executionAuthorized: false
              }
            })
          )
        }
      })
      owner.workflow.bootstrap = { intent, receipt }
      owner.layout = owner.workflow.bootstrap
      await store.updateSession(owner)
      owners.push(owner)
    }
    const env = {
      PATH: `${dirname(native)}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH ?? ''}`
    }
    const manager = new NativeThreadHost(scratch, env, {
      helperPath: join(desktopRoot, 'resources/enterprise-native/credential-helper.mjs'),
      nodeExecutable: process.execPath
    })
    managers.push(manager)
    for (const owner of owners) {
      const source = owner.workflow.bootstrap
      owner.workflow.creation = { attemptedAt: new Date().toISOString(), nativeThreadId: null }
      await store.updateSession(owner)
      const resource = await bounded(
        manager.prepare({
          bootstrap: source,
          authorityExpiresAt: session.expiresAt,
          signal: controller.signal,
          requireCurrent: () => assert(!controller.signal.aborted)
        }),
        'REAL_NATIVE_PREPARATION',
        30_000
      )
      const connection = resource.connection('enterprise-unqualified')
      const started = await bounded(
        connection.client.request(connection.thread.method, connection.thread.params),
        'REAL_NATIVE_START',
        30_000
      )
      const thread = started.thread.id
      connection.bindThread(thread)
      report.actualThreadIds.push(thread)
      owner.nativeThreadId = thread
      owner.workflow.creation.nativeThreadId = thread
      await store.updateSession(owner)
      await manager.consumeSession(thread, source, session, controller.signal)
      owner.workflow.credentialInstalledAt = new Date().toISOString()
      await store.updateSession(owner)
      assert.deepEqual(
        await new ThreadOwnerStore(scratch, secrets).readSessionOriginal(owner.operationId),
        owner
      )
    }
    assert.equal(new Set(report.actualThreadIds).size, 2)
    assert.equal(controlReads, 2)
    report.checks.push(
      'two_real_native_threads_same_private_login_installed_without_proof_or_claim'
    )
    report.checks.push(
      'durable_intent_before_get_and_attempt_before_actual_native_start_cold_reopen_matches'
    )
    owners[0].workflow.stop = {
      requestId: randomUUID(),
      requestedAt: new Date().toISOString(),
      localCacheState: 'UNCONFIRMED'
    }
    await store.updateSession(owners[0])
    await manager.abortCreation(owners[0].workflow.bootstrap)
    owners[0].workflow.stop.localCacheState = 'CLEARED'
    await store.updateSession(owners[0])
    await assert.rejects(
      manager.consumeSession(
        report.actualThreadIds[0],
        owners[0].workflow.bootstrap,
        session,
        controller.signal
      )
    )
    report.checks.push('stopped_creation_cannot_accept_shared_key_again')
    await manager.read(owners[1].nativeThreadId, owners[1].workflow.bootstrap)
    report.checks.push('other_connection_original_metadata_still_readable_after_local_stop')
    const durableOwners = await new ThreadOwnerStore(scratch, secrets).readSessions()
    assert.equal(durableOwners.length, owners.length)
    for (const owner of owners)
      assert.deepEqual(
        durableOwners.find((value) => value.operationId === owner.operationId),
        owner
      )
    for (const value of [session.token, session.modelCredential.key])
      assert(!JSON.stringify(durableOwners).includes(value), 'PRIVATE_MATERIAL_IN_JOURNAL')
    report.coldJournalHeads = durableOwners.length
    report.durableStopCacheState = durableOwners.find(
      (owner) => owner.operationId === owners[0].operationId
    ).workflow.stop.localCacheState
    controller.abort()
    await manager.shutdown()
    assert.equal(report.nativeTurnStarts, 0)
    assert.deepEqual(report.observedNativeMethods, [
      'thread/start',
      'account/login/start',
      'thread/start',
      'account/login/start',
      'account/logout',
      'thread/read',
      'account/logout'
    ])
    const files = filesBelow(scratch).filter((path) => path !== bundle)
    for (const file of files) {
      const bytes = readFileSync(file)
      for (const value of [session.token, session.modelCredential.key])
        assert(!bytes.includes(Buffer.from(value)), 'PRIVATE_MATERIAL_PERSISTED')
    }
    report.scannedPrivateFiles = files.length
    report.checks.push('private_configuration_and_history_exclude_login_and_model_keys')
    report.checks.push('zero_turn_start_no_task_control_registration_rotation_or_model_call')
  } catch (error) {
    report.failures.push(
      error?.code && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'SESSION_HOST_PROBE_FAILED'
    )
  } finally {
    const shutdowns = await Promise.allSettled(managers.map((manager) => manager.shutdown()))
    report.shutdownAwaited = true
    if (shutdowns.some((result) => result.status === 'rejected'))
      report.failures.push('NATIVE_SHUTDOWN_FAILED')
    restore?.()
    try {
      rmSync(scratch, { recursive: true, force: true })
    } catch {
      report.failures.push('SCRATCH_CLEANUP_FAILED')
    }
    report.scratchRemoved = !existsSync(scratch)
  }
  report.ok = report.failures.length === 0 && report.scratchRemoved
  return report
}
if (process.argv[1] && resolve(process.argv[1]) === here) {
  assert.equal(process.argv.length, 2, 'This probe takes no credentials or endpoints')
  const report = await verifyEnterpriseNativeSessionHost()
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  if (!report.ok) process.exitCode = 1
}

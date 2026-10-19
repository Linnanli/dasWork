import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Isolated integration fixture; all business requests use production Java controllers. */
const quote = (text) => "'" + text.replaceAll("'", "'\\''") + "'"
export async function createEnterpriseNativeJavaFixture({
  production: p,
  root,
  nativeBinary,
  helperPath,
  codec,
  config
}) {
  mkdirSync(join(root, 'profile'), { recursive: true, mode: 0o700 })
  const pidFile = join(root, 'owned-native-pids'),
    wrapper = join(root, 'native-app-server')
  writeFileSync(pidFile, '', { mode: 0o600 })
  writeFileSync(
    wrapper,
    [
      '#!/bin/sh',
      'if [ "$1" = "--version" ]; then exec ' + quote(nativeBinary) + ' --version; fi',
      'printf \'%s\\n\' "$$" >> ' + quote(pidFile),
      'SSL_CERT_FILE=' + quote(config.caFile) + ' exec ' + quote(nativeBinary) + ' app-server "$@"',
      ''
    ].join('\n'),
    { mode: 0o700 }
  )
  const store = new p.EnterpriseThreadOwnerStore(join(root, 'profile'), codec)
  const identity = new p.EnterpriseExecutionIdentity({ allowLoopback: true })
  const catalog = new p.EnterpriseCatalogService({
    allowLoopback: true,
    verifySession: async () => true
  })
  const native = new p.EnterpriseNativeThreadHost(
    join(root, 'profile'),
    { PATH: process.env.PATH, TMPDIR: root, CODEX_APP_SERVER_BIN: wrapper },
    { helperPath }
  )
  const service = new p.EnterpriseTaskService(store, native, identity, async () => true, catalog)
  const { session } = config
  for (const target of [identity, catalog, service]) target.updateSession(session)
  let closed = false
  return {
    service,
    catalog,
    authState: {
      mode: 'enterprise',
      status: 'authenticated',
      user: session.user,
      expiresAt: session.expiresAt,
      errorCode: null
    },
    async observe() {
      const owners = await store.read(),
        owner = owners[0]
      const snapshots = await service.listNativeChats()
      assert(owners.length <= 1)
      return {
        ownerCount: owners.length,
        snapshots,
        nativePids: readFileSync(pidFile, 'utf8').trim().split('\n').filter(Boolean).map(Number),
        nativeThreadId: owner?.nativeThreadId ?? null,
        serverTaskId: owner?.receipt?.taskId ?? null,
        preparation: owner?.generationOperations?.[0]?.receipt ?? null,
        credentials: (owner?.credentialOperations ?? []).map((op) => ({
          intent: op.intent,
          receipt: op.receipt,
          materialState: op.materialState ?? null
        })),
        chatStop: owner?.chatStop ?? null,
        lifecycles: owner?.generationLifecycles ?? [],
        credentialCleanups: owner?.credentialCleanups ?? [],
        nativeTurns: (owner?.nativeTurns ?? []).map((turn) => ({
          state: turn.state,
          nativeTurnId: turn.nativeTurnId
        })),
        proof: identity.currentProof,
        runtimeQualified: false
      }
    },
    async shutdown() {
      if (closed) return
      closed = true
      await service.shutdown()
      await catalog.shutdown()
      await identity.shutdown()
    }
  }
}

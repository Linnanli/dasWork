/** Production-path I02 adapter: HTTP API, isolated PostgreSQL, Redis, and actual XLSX bytes. */
import assert from 'node:assert/strict'
import {readFile, stat, writeFile, chmod} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {
  MANAGEMENT, BASE, compose, api, data, assertIsolated, resetIsolated, initialize, preview, commit,
  createPerson, activate, login, person, mutation, scalar, dbEvidence, auditEvidence, businessSnapshot,
  checkNoSecrets, apiEvidence, writeEvidence, quote, command, errorReport,
} from './i02-support.mjs'

let context
let artifactStamp
let runtimeStamp
const composeDeployment = process.env.ENTERPRISE_VERIFICATION_DEPLOYMENT === 'compose'
const evidencePrefix = process.env.ENTERPRISE_VERIFICATION_EVIDENCE_PREFIX || 'template-parity-i02'
assert.match(evidencePrefix, /^[a-z0-9-]+$/, 'Evidence prefix must be a plain filename prefix')
function docker(args) {
  const result = spawnSync('docker', args, {cwd: MANAGEMENT, encoding: 'utf8', timeout: 120000, maxBuffer: 32 * 1024 * 1024})
  assert.equal(result.status, 0, 'Runtime identity command must succeed')
  return result.stdout.trim()
}
function composeRuntime() {
  const id = compose(['ps', '-q', 'backend'])
  assert.ok(id && !id.includes('\n'), 'Exactly one actual Compose backend is required')
  const details = JSON.parse(docker(['inspect', id]))[0]
  assert.equal(details.Config.Labels['com.docker.compose.project'], 'dascowork-menu-test')
  assert.equal(details.State.Running, true)
  assert.deepEqual(details.Config.Entrypoint, ['java', '-jar', '/app/app.jar'])
  const jarSha256 = docker(['exec', id, 'sha256sum', '/app/app.jar']).split(/\s+/)[0]
  assert.match(jarSha256, /^[a-f0-9]{64}$/)
  const processArguments = docker(['exec', id, 'sh', '-c', 'tr "\\000" " " < /proc/1/cmdline'])
  assert.ok(processArguments.includes('java') && processArguments.includes('/app/app.jar'), 'The actual container PID 1 executes the observed JAR')
  return {containerId: details.Id, imageId: details.Image, imageReference: details.Config.Image,
    startedAt: details.State.StartedAt, jarPath: '/app/app.jar', jarSha256, pid1ExecutesObservedJar: true,
    source: 'docker-inspect-and-container-filesystem-and-proc-1'}
}
export async function describe() {
  const environment = await assertIsolated()
  const jarPath = resolve(MANAGEMENT, 'backend/ruoyi-admin/target/ruoyi-admin.jar')
  const jar = await readFile(jarPath)
  const metadata = await stat(jarPath)
  const contract = await readFile(resolve(MANAGEMENT, 'enterprise-contract.md'))
  artifactStamp = createHash('sha256').update(jar).digest('hex')
  const listener = spawnSync('lsof', ['-nP', '-iTCP:18083', '-sTCP:LISTEN', '-t'], {encoding: 'utf8'})
  const pids = (listener.stdout || '').trim().split('\n').filter(value => /^[0-9]+$/.test(value))
  const runtime = pids.map(pid => {
    const result = spawnSync('ps', ['-p', pid, '-o', 'command='], {encoding: 'utf8'})
    return {listenerPid: Number(pid), candidateJarPathInProcessArguments: (result.stdout || '').includes(jarPath)}
  })
  if (composeDeployment) {
    assert.equal(BASE, 'http://127.0.0.1:8003/api/enterprise', 'Compose acceptance must use the real frontend proxy')
    runtimeStamp = composeRuntime()
  }
  return {
    isolated: true,
    synthetic: false,
    build: {artifactCandidate: {path: jarPath, sha256: artifactStamp, modifiedAt: metadata.mtime.toISOString()},
      listeningProcesses: composeDeployment ? undefined : runtime, runtimeContainer: runtimeStamp,
      contractSha256: createHash('sha256').update(contract).digest('hex'),
      note: composeDeployment ? 'Actual running container image, JAR bytes and PID 1 arguments are observed; source-built JAR may differ from the separate host candidate artifact'
        : 'Candidate artifact fingerprint and listener arguments are observed; JVM-loaded class bytes are not introspected'},
    platform: process.platform + '/' + process.arch,
    environmentId: environment.project + '/' + environment.database,
    protocolVersion: 'NOT_USED_W02',
    agtVersion: 'NOT_USED_W02',
    decisionVersion: 'W02-enterprise-row-import-v2',
  }
}
export async function setup(caseId, fixturesUrl) {
  assert.equal(caseId, 'I02', 'This adapter implements I02 only; W03/W04 cases are not claimed')
  await assertIsolated()
  const fixtures = fileURLToPath(fixturesUrl)
  const importCases = JSON.parse(await readFile(resolve(fixtures, 'import-cases.json'), 'utf8'))
  assert.equal(importCases.productFormat, 'xlsx')
  context = {caseId, fixtures, importCases, fixtureHashes: [], actions: [], invalidRowsWritten: 0, dbDataLeaked: false, lastAdminRemoval: undefined, values: {}}
  for (const item of importCases.cases) {
    const bytes = await readFile(resolve(fixtures, item.file))
    context.fixtureHashes.push({file: item.file, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, expectedError: item.expectedError})
  }
  assert.equal(context.fixtureHashes.length, 5, 'All five genuine product XLSX fixtures must be present')
}
async function invalidFixture(filename, kind, expectedError) {
  const before = businessSnapshot()
  const batch = await preview(filename, kind, 'ADD', context.admin.token)
  assert.equal(batch.state, 'INVALID', filename + ' must expose full-file row errors')
  assert.ok(batch.counts.errors > 0, filename + ' requires error count')
  assert.ok(batch.rows.some(row => row.errors.some(error => error.code === expectedError)), filename + ' must return ' + expectedError)
  const csv = await errorReport(batch.batchId, context.admin.token)
  assert.ok(csv.includes(expectedError), 'The actual error CSV contains the row validation code')
  const result = await commit(batch, context.admin.token)
  const expectedSaved = filename === 'people-duplicate.xlsx' ? 1 : 0
  assert.equal(result.counts.added + result.counts.updated, expectedSaved, 'Valid rows persist independently')
  assert.equal(result.rows.filter(row => row.state === 'FAILED').length, batch.rows.length - expectedSaved)
  const after = businessSnapshot()
  assert.equal(after.people.length - before.people.length, expectedSaved)
  for (const existing of before.people) assert.deepEqual(after.people.find(row => row.id === existing.id), existing, 'Failed rows must not modify existing personnel')
  assert.deepEqual(after.departments, before.departments, 'Failed department rows do not alter existing departments')
  if (expectedSaved) context.values.partialUsersCreated = expectedSaved
  context.actions.push({file: filename, batchId: batch.batchId, counts: result.counts, rowStates: result.rows.map(row => row.state), businessRowsWritten: expectedSaved, before, after})
}
export async function act(caseId, action) {
  assert.equal(caseId, context.caseId)
  switch (action) {
    case 'reset': {
      await resetIsolated()
      context.admin = await initialize()
      const departments = await preview('departments-valid.xlsx', 'DEPARTMENTS', 'ADD', context.admin.token)
      assert.equal(departments.counts.errors, 0)
      const imported = await commit(departments, context.admin.token)
      assert.equal(imported.items.length, 2)
      context.departments = (await data('GET', '/departments', {token: context.admin.token})).items
      assert.equal(context.departments.find(d => d.code === 'DA1').parentCode, 'DA')
      context.actions.push({action, isolatedDatabaseReset: true, departmentBatchId: departments.batchId, departmentsCreated: context.departments.length})
      break
    }
    case 'import-duplicate':
      await invalidFixture('people-duplicate.xlsx', 'PEOPLE', 'DUPLICATE_LOGIN'); break
    case 'import-missing-department':
      await invalidFixture('people-missing-department.xlsx', 'PEOPLE', 'UNKNOWN_DEPARTMENT'); break
    case 'import-department-cycle':
      await invalidFixture('departments-cycle.xlsx', 'DEPARTMENTS', 'DEPARTMENT_CYCLE'); break
    case 'import-valid-twice': {
      const batch = await preview('people-valid.xlsx', 'PEOPLE', 'ADD', context.admin.token)
      assert.equal(batch.counts.errors, 0); assert.equal(batch.counts.added, 1)
      const commandId = command()
      const before = scalar('select count(*) from enterprise_delivery')
      const auditsBefore = scalar("select count(*) from enterprise_audit where action='IMPORT_COMMIT' and object_id=" + quote(batch.batchId))
      const responses = await Promise.all([commit(batch, context.admin.token, {commandId}), commit(batch, context.admin.token, {commandId})])
      assert.deepEqual(responses[0], responses[1], 'Concurrent same-command submits return the original result')
      const newCommand = await commit(batch, context.admin.token)
      assert.deepEqual(newCommand, responses[0], 'Same batch with another command returns the original result')
      const query = await data('GET', '/commands/' + commandId, {token: context.admin.token})
      assert.deepEqual(query.result, responses[0], 'Lost-response recovery reads the existing command')
      const deliveryRowsCreated = scalar('select count(*) from enterprise_delivery') - before
      const importAuditsCreated = scalar("select count(*) from enterprise_audit where action='IMPORT_COMMIT' and object_id=" + quote(batch.batchId)) - auditsBefore
      assert.equal(deliveryRowsCreated, 1, 'Retries must not regenerate credentials')
      assert.equal(importAuditsCreated, 1)
      const reused = await preview('people-duplicate.xlsx', 'PEOPLE', 'UPSERT', context.admin.token)
      const beforeReuse = businessSnapshot()
      await api('POST', '/imports/' + reused.batchId + '/commit', {
        token: context.admin.token, body: mutation({commandId, expectedVersion: reused.version}), expect: 409, errorCode: 'COMMAND_CONFLICT',
      })
      assert.deepEqual(businessSnapshot(), beforeReuse, 'Reused command ID must reject another batch before processing any row')
      assert.equal(scalar('select count(*) from enterprise_import_row where batch_id=' + quote(reused.batchId)), 0)
      const target = dbEvidence().people.filter(p => p.login === '0001')
      assert.equal(target.length, 1)
      assert.equal(target[0].job_number, '00123')
      context.importedPerson = target[0]
      context.values.validUsersCreated = target.length
      context.values.account = target[0].login
      context.values.employeeNumber = target[0].job_number
      const existing = await preview('people-valid.xlsx', 'PEOPLE', 'ADD', context.admin.token)
      assert.equal(existing.state, 'INVALID')
      assert.ok(existing.rows.some(r => r.errors.some(e => e.code === 'OBJECT_EXISTS')))
      context.actions.push({action, batchId: batch.batchId, concurrentResultsEqual: true, newCommandResultEqual: true, crossBatchCommandReuseRejectedBeforeRowWrites: true, targetRows: target.length, deliveryRowsCreated, importAuditsCreated})
      break
    }
    case 'read-db-as-dept01': {
      const child = context.departments.find(d => d.code === 'DA1')
      const created = await createPerson('dept01', '隔离验收部门管理员', child.id, context.admin.token)
      const active = await activate(created, context.admin.token)
      const current = await person(created.id, context.admin.token)
      const scoped = await data('PUT', '/people/' + current.id + '/role', {
        token: context.admin.token,
        body: mutation({expectedVersion: current.version, role: 'DEPARTMENT_ADMIN', managementScopes: [{departmentId: child.id, includeChildren: true}]}),
      })
      const session = await login('dept01', active.password)
      context.scopedToken = session.token
      const listed = await data('GET', '/people?pageSize=100', {token: session.token})
      const departments = await data('GET', '/departments', {token: session.token})
      assert.ok(listed.items.some(p => p.login === 'dept01'), 'The authorized person must actually be readable')
      assert.ok(departments.items.some(d => d.code === 'DA1'), 'The authorized department must actually be readable')
      assert.equal(listed.total, listed.items.length, 'The small fixture should fit one page without hidden counts')
      assert.ok(listed.items.every(p => p.departmentId === child.id))
      assert.ok(departments.items.every(d => d.id === child.id))
      assert.ok(!listed.items.some(p => p.login === '0001'))
      const denied = await api('GET', '/people/' + context.importedPerson.id, {token: session.token, expect: [403, 404], errorCode: ['FORBIDDEN', 'NOT_FOUND']})
      assert.equal(denied.data, undefined, 'Denied direct-object response carries no object body')
      await api('GET', '/people?departmentId=' + context.departments.find(d => d.code === 'DA').id, {token: session.token, expect: [403, 404]})
      await api('GET', '/people/' + current.id + '/history', {token: session.token, expect: 403})
      assert.equal(scoped.managementScopes[0].departmentId, child.id)
      context.dbDataLeaked = listed.items.some(p => p.departmentId !== child.id)
        || departments.items.some(d => d.id !== child.id) || denied.data !== undefined
      assert.equal(context.dbDataLeaked, false)
      context.actions.push({action, scopeDepartmentCode: 'DA1', visibleLogins: listed.items.map(p => p.login), directForeignObject: 'denied', foreignFilter: 'denied', privateHistory: 'denied'})
      break
    }
    case 'remove-last-admin': {
      const current = await person(context.admin.user.id, context.admin.token)
      const count = () => scalar("select count(*) from sys_user u join sys_user_role ur using(user_id) join sys_role r using(role_id) where r.role_key='ENTERPRISE_ADMIN' and u.account_status='ACTIVE' and u.credential_kind is null")
      assert.equal(count(), 1)
      const before = scalar('select count(*) from enterprise_audit')
      const disabled = await api('POST', '/people/' + current.id + '/status', {
        token: context.admin.token,
        body: mutation({state: 'DISABLED', confirmationLogin: current.login, expectedVersion: current.version}), expect: 409, errorCode: 'LAST_ADMIN_PROTECTED',
      })
      await api('PUT', '/people/' + current.id + '/role', {
        token: context.admin.token,
        body: mutation({role: 'EMPLOYEE', managementScopes: [], expectedVersion: current.version}), expect: 409, errorCode: 'LAST_ADMIN_PROTECTED',
      })
      const usableAdminsRemaining = count()
      const failedMutationAuditRows = scalar('select count(*) from enterprise_audit') - before
      assert.equal(usableAdminsRemaining, 1); assert.equal(failedMutationAuditRows, 0)
      assert.equal((await person(current.id, context.admin.token)).version, current.version)
      context.lastAdminRemoval = 'denied'
      context.actions.push({action, errorCode: disabled.errorCode, usableAdminsRemaining, failedMutationAuditRows})
      break
    }
    default: throw Error('Unimplemented I02 action: ' + action)
  }
}
export async function observe(caseId) {
  assert.equal(caseId, context.caseId)
  const secrets = checkNoSecrets()
  const currentArtifact = createHash('sha256').update(await readFile(resolve(MANAGEMENT, 'backend/ruoyi-admin/target/ruoyi-admin.jar'))).digest('hex')
  assert.equal(currentArtifact, artifactStamp, 'Candidate artifact must remain unchanged during the integration run')
  if (composeDeployment) assert.deepEqual(composeRuntime(), runtimeStamp, 'Actual container and its executable JAR must remain unchanged during the integration run')
  const database = dbEvidence()
  const invalidLogins = scalar("select count(*) from sys_user where user_name in ('ABC001','0002')")
  assert.equal(invalidLogins, 0)
  context.values = {...context.values, invalidRowsWritten: invalidLogins, dbDataLeaked: context.dbDataLeaked, lastAdminRemoval: context.lastAdminRemoval, secretsInLogs: false}
  const backend = resolve(MANAGEMENT, 'verification/' + evidencePrefix + '-backend-evidence.json')
  const audit = resolve(MANAGEMENT, 'verification/' + evidencePrefix + '-audit-evidence.json')
  await writeEvidence(evidencePrefix + '-backend-evidence.json', {
    scope: 'I02-real-isolated-HTTP-PostgreSQL-Redis', observedAt: new Date().toISOString(), environment: await assertIsolated(),
    runtimeContainer: runtimeStamp, proxyApi: composeDeployment,
    fixtures: context.fixtureHashes, actions: context.actions, values: context.values, secretChecks: secrets, database, requests: apiEvidence(),
  })
  await writeEvidence(evidencePrefix + '-audit-evidence.json', {scope: 'I02-real-postgresql-audit', observedAt: new Date().toISOString(), rows: auditEvidence()})
  return {values: context.values, evidence: {backend, audit}}
}
export async function teardown(caseId) {
  assert.equal(caseId, context.caseId)
  // Keep evidence-related rows for inspection. Revoke test sessions; the next explicit test owns the next reset.
  for (const token of [context.scopedToken, context.admin?.token].filter(Boolean)) {
    await api('POST', '/auth/logout', {token, body: {}, expect: [200, 401]})
  }
  if (context.admin?.password) {
    // Parent-owned CLI/browser acceptance reads this private handoff; credentials never enter repo evidence or stdout.
    const handoff = '/private/tmp/dascowork-row-import-verification-login.json'
    await writeFile(handoff, JSON.stringify({project: 'dascowork-menu-test', database: 'dascowork_menu_test',
      login: context.admin.user.login, password: context.admin.password, userId: context.admin.user.id}) + '\n', {mode: 0o600})
    await chmod(handoff, 0o600)
  }
  assert.equal(scalar("select count(*) from pg_trigger where tgname='enterprise_verification_audit_fault'"), 0)
}

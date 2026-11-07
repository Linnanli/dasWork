#!/usr/bin/env node
/** PRD I02 evidence protocol compatibility helpers; daily tests run under JUnit and Playwright. */
import assert from 'node:assert/strict'
import {readFile, writeFile} from 'node:fs/promises'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {randomBytes, randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve, dirname} from 'node:path'

export const MANAGEMENT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const BASE = process.env.ENTERPRISE_VERIFICATION_BASE_URL || 'http://127.0.0.1:8003/api/enterprise'
assert.ok(['http://127.0.0.1:18083/enterprise', 'http://127.0.0.1:8003/api/enterprise'].includes(BASE), 'Verification refuses a non-isolated API origin')
const COMPOSE = ['compose', '--project-name', 'daswork-menu-test', '--env-file', '/private/tmp/daswork-menu-test.env', '--project-directory', resolve(MANAGEMENT, '../deployments/daswork'), '-f', '../deployments/daswork/compose.yaml']
export const fixtureDirectory = resolve(MANAGEMENT, '../docs/product/v1.0/validation/fixtures')
export const command = () => randomUUID()
export const reason = '隔离验收：真实 API 行为验证'
export const quote = value => "'" + String(value).replaceAll("'", "''") + "'"
const secrets = new Set()
const traces = []
const responseLeaks = []
let isolatedVerified = false
const secretKeys = new Set(['token', 'credential', 'password', 'confirmPassword', 'credential_hash', 'credentialHash', 'hash', 'secret', 'resetCode'])
export function secret(value) { if (typeof value === 'string' && value.length >= 8) secrets.add(value); return value }
export const personalPassword = () => secret('验收 安全 ' + randomBytes(24).toString('base64url') + ' !')
const safeError = error => {
  let text = String(error?.message || error)
  for (const value of secrets) text = text.replaceAll(value, '[REDACTED]')
  return text
}
export function redact(value) {
  if (Array.isArray(value)) return value.map(redact)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, secretKeys.has(key) ? '[REDACTED]' : redact(item)]))
  if (typeof value === 'string') { for (const item of secrets) value = value.replaceAll(item, '[REDACTED]') }
  return value
}
function containsSecretField(value) {
  if (!value || typeof value !== 'object') return false
  return Object.entries(value).some(([key, item]) => secretKeys.has(key) || containsSecretField(item))
}
function run(args, input, maxBuffer = 64 * 1024 * 1024) {
  const result = spawnSync('docker', args, {cwd: MANAGEMENT, env: {...process.env, DASWORK_SOURCE_ROOT: resolve(MANAGEMENT, '..')}, input, encoding: 'utf8', maxBuffer, timeout: 120000})
  if (result.error || result.status !== 0) throw Error('Isolated Docker operation failed: ' + safeError(result.error || result.stderr))
  return result.stdout.trim()
}
export function compose(args, input) { return run([...COMPOSE, ...args], input) }
export function sql(statement) {
  if (/\b(truncate|drop|alter|create|update|insert|delete|grant|revoke)\b/i.test(statement) && !isolatedVerified) {
    throw Error('Database mutation refused before isolated environment identity is verified')
  }
  return compose(['exec', '-T', 'postgres', 'sh', '-c', 'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At'], statement + '\n')
}
export function sqlJSON(statement) { return JSON.parse(sql(statement)) }
export function scalar(statement) { return Number(sql(statement)) }
export function redis(args, input, service = 'redis') {
  if (args.some(arg => ['FLUSHDB', 'SET', 'HSET', 'DEL', 'EXPIRE'].includes(arg.toUpperCase())) && !isolatedVerified) {
    throw Error('Redis mutation refused before isolated environment identity is verified')
  }
  return compose(['exec', '-T', service, 'sh', '-c', 'REDISCLI_AUTH="$REDIS_PASSWORD" exec redis-cli --raw "$@"', 'sh', ...args], input)
}
export async function assertIsolated() {
  isolatedVerified = false
  const id = compose(['ps', '-q', 'postgres'])
  assert.ok(id && !id.includes('\n'), 'Exactly one dedicated PostgreSQL container must run')
  const details = JSON.parse(run(['inspect', id]))[0]
  assert.equal(details.Config.Labels['com.docker.compose.project'], 'daswork-menu-test', 'Reset/fault refused: wrong Compose project')
  assert.equal(sql('select current_database()'), 'daswork_menu_test', 'Reset/fault refused: wrong database')
  assert.ok(details.Mounts.some(m => m.Type === 'volume' && m.Name.includes('enterprise-postgres-data')), 'Dedicated enterprise data volume required')
  for (const service of ['redis', 'delivery-redis']) {
    const container = compose(['ps', '-q', service])
    const item = JSON.parse(run(['inspect', container]))[0]
    assert.equal(item.Config.Labels['com.docker.compose.project'], 'daswork-menu-test')
  }
  isolatedVerified = true
  return {project: 'daswork-menu-test', database: 'daswork_menu_test', baseUrl: BASE}
}
export async function resetIsolated() {
  await assertIsolated()
  sql(`drop trigger if exists enterprise_verification_audit_fault on enterprise_audit;
    drop function if exists enterprise_verification_audit_fault();
    truncate enterprise_management_scope,enterprise_delivery,enterprise_command,enterprise_command_claim,enterprise_audit,enterprise_import_batch,
      sys_user_role,sys_user_post,sys_user,sys_post,sys_dept restart identity cascade;
    update enterprise_instance set state='NOT_INITIALIZED',first_admin_id=null,root_dept_id=null,organization_version=1,version=1,initialized_at=null where id=1;`)
  assert.equal(scalar('select count(*) from enterprise_instance where id=1'), 1)
  redis(['FLUSHDB'])
  redis(['FLUSHDB'], undefined, 'delivery-redis')
  traces.length = 0
  responseLeaks.length = 0
}
export async function api(method, path, {body, token, file, kind, mode, expect = 200, errorCode, timeout = 30000, requestHeaders = {}} = {}) {
  const headers = {'Accept': 'application/json', ...requestHeaders}
  if (token) headers.Authorization = 'Bearer ' + token
  let data
  if (file) {
    data = new FormData()
    data.append('file', new Blob([await readFile(file)], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}), file.split('/').at(-1))
    data.append('kind', kind)
    data.append('mode', mode)
  } else if (body !== undefined) { headers['Content-Type'] = 'application/json'; data = JSON.stringify(body) }
  const response = await fetch(BASE + path, {method, headers, ...(data === undefined ? {} : {body: data}), signal: AbortSignal.timeout(timeout)})
  const text = await response.text()
  let result
  try { result = JSON.parse(text) } catch { throw Error(method + ' ' + path + ' returned non-JSON HTTP ' + response.status) }
  const sensitive = path === '/auth/login' || path === '/auth/reset-login' || path === '/auth/change-password' || path.endsWith('/claim')
  if (result.data?.token) secret(result.data.token)
  if (path.endsWith('/claim')) for (const item of result.data?.items || []) secret(item.credential)
  if (!sensitive) {
    if (containsSecretField(result)) responseLeaks.push({method, path, reason: 'credential-field'})
    for (const value of secrets) if (text.includes(value)) responseLeaks.push({method, path, reason: 'known-secret-value'})
  }
  traces.push({at: new Date().toISOString(), method, path, httpStatus: response.status, correlationId: response.headers.get('x-correlation-id'), response: redact(result)})
  const statuses = Array.isArray(expect) ? expect : [expect]
  assert.ok(statuses.includes(response.status), method + ' ' + path + ': expected HTTP ' + statuses.join('/') + ', received ' + response.status + ' (' + (result.errorCode || result.code) + ')')
  if (response.status === 200) assert.equal(result.code, 200, method + ' ' + path + ' must report business success')
  else {
    assert.ok(result.correlationId, method + ' ' + path + ' errors require correlationId')
    assert.equal(result.correlationId, response.headers.get('x-correlation-id'), method + ' ' + path + ' correlation header and body must identify the same request')
    if (errorCode) assert.ok((Array.isArray(errorCode) ? errorCode : [errorCode]).includes(result.errorCode), method + ' ' + path + ': unexpected errorCode ' + result.errorCode)
  }
  return {status: response.status, ...result}
}
export const data = async (...args) => (await api(...args)).data
export const mutation = (fields = {}) => ({commandId: command(), reason, ...fields})
export async function initialize() {
  const password = personalPassword()
  await api('POST', '/setup', {body: {enterpriseName: '验收企业', login: 'verifyadmin', name: '验收管理员', password, confirmPassword: password, commandId: command()}})
  const session = await data('POST', '/auth/login', {body: {enterpriseName: '验收企业', login: 'verifyadmin', password}})
  return {...session, password}
}
export async function login(login, password) { return data('POST', '/auth/login', {body: {login, password}}) }
export async function person(id, token) { return data('GET', '/people/' + id, {token}) }
export async function createDepartment(code, name, token, parentId) {
  return data('POST', '/departments', {token, body: mutation({code, name, ...(parentId ? {parentId} : {})})})
}
export async function createPerson(login, name, departmentId, token, fields = {}) {
  return data('POST', '/people', {token, body: mutation({login, name, departmentId, ...fields})})
}
export async function claim(deliveryId, token) { return (await data('POST', '/deliveries/' + deliveryId + '/claim', {token, body: {}})).items }
export async function activate(created, adminToken) {
  const items = await claim(created.deliveryId, adminToken)
  const initial = items.find(item => item.userId === created.id || item.login === created.login)
  assert.ok(initial, 'New person has an independently claimable credential')
  const restricted = await login(created.login, initial.credential)
  assert.equal(restricted.purpose, 'PASSWORD_CHANGE')
  const password = personalPassword()
  const session = await data('POST', '/auth/change-password', {token: restricted.token, body: {password, confirmPassword: password, commandId: command()}})
  assert.equal(session.purpose, 'NORMAL')
  return {...session, password, initial: initial.credential, initialToken: restricted.token}
}
export async function preview(filename, kind, mode, token) {
  return data('POST', '/imports/preview', {token, file: resolve(fixtureDirectory, filename), kind, mode})
}
export async function commit(batch, token, fields = {}) {
  const payload = mutation({expectedVersion: batch.version, ...fields})
  try { return await data('POST', '/imports/' + batch.batchId + '/commit', {token, body: payload}) }
  catch (error) {
    if (error?.name !== 'TimeoutError') throw error
    // A transport timeout is uncertain, never a reason to issue a fresh command or credential.
    const result = await data('GET', '/commands/' + payload.commandId, {token})
    return result.result
  }
}
export function dbEvidence() {
  return sqlJSON(`select json_build_object(
    'instance',(select json_build_object('id',i.id,'state',i.state,'first_admin_id',i.first_admin_id::text,
      'organization_version',i.organization_version,'version',i.version,'initialized_at',i.initialized_at) from enterprise_instance i where id=1),
    'people',(select coalesce(json_agg(x),'[]') from (select u.user_id::text id,u.user_name login,u.nick_name name,u.dept_id::text department_id,
      d.dept_code department_code,u.job_number,u.account_status state,u.version,u.auth_version,
      r.role_key role,u.credential_generation,u.credential_expires_at from sys_user u left join sys_dept d on d.dept_id=u.dept_id
      left join sys_user_role ur on ur.user_id=u.user_id left join sys_role r on r.role_id=ur.role_id order by u.user_name) x),
    'departments',(select coalesce(json_agg(x),'[]') from (select dept_id::text id,dept_code code,dept_name name,parent_id::text parent_id,status,version from sys_dept order by dept_code) x),
    'commands',(select count(*) from enterprise_command),'audits',(select count(*) from enterprise_audit),
    'batches',(select coalesce(json_agg(x),'[]') from (select id,kind,mode,state,result from enterprise_import_batch order by created_at) x)
  )`)
}
export function auditEvidence() {
  return sqlJSON("select coalesce(json_agg(x),'[]') from (select id,actor_login,action,object_type,object_id,before_value,after_value,reason,result,created_at from enterprise_audit order by id) x")
}
export function businessSnapshot() {
  const evidence = dbEvidence()
  delete evidence.batches // Validation may legitimately persist a preview, but cannot mutate business state.
  return {...evidence,
    identities: sqlJSON("select coalesce(json_agg(x),'[]') from (select user_id::text id,md5(coalesce(password,'')) password_fingerprint,md5(coalesce(credential_hash,'')) credential_fingerprint,status,del_flag,disabled_previous_status from sys_user order by user_id) x"),
    assignments: sqlJSON("select coalesce(json_agg(x),'[]') from (select user_id::text user_id,role_id::text role_id from sys_user_role order by user_id,role_id) x"),
    scopes: sqlJSON("select coalesce(json_agg(x),'[]') from (select user_id::text user_id,dept_id::text dept_id,include_children from enterprise_management_scope order by user_id,dept_id) x"),
    deliveries: sqlJSON("select coalesce(json_agg(x),'[]') from (select id,user_id::text user_id,generation,kind,expires_at,claimed_at,invalidated_at,created_by::text created_by from enterprise_delivery order by id) x"),
  }
}
export function checkNoSecrets() {
  // Scan deployment credentials in memory; their values never enter reports or command output.
  const deploymentSecretKeys = new Set(['ENTERPRISE_POSTGRES_PASSWORD', 'ENTERPRISE_REDIS_PASSWORD',
    'ENTERPRISE_DELIVERY_REDIS_PASSWORD', 'ENTERPRISE_JWT_SECRET', 'ENTERPRISE_DELIVERY_KEY'])
  let deploymentSecretsChecked = 0
  for (const line of readFileSync('/private/tmp/daswork-menu-test.env', 'utf8').split(/\r?\n/)) {
    const assignment = line.match(/^([A-Z_]+)=(.*)$/)
    if (!assignment || !deploymentSecretKeys.has(assignment[1])) continue
    const raw = assignment[2]
    const value = raw.length >= 2 && ['"', "'"].includes(raw[0]) && raw.at(-1) === raw[0] ? raw.slice(1, -1) : raw
    secret(value); deploymentSecretsChecked++
  }
  assert.equal(deploymentSecretsChecked, deploymentSecretKeys.size, 'All five isolated deployment secrets are scanned without printing them')
  assert.equal(responseLeaks.length, 0, 'Ordinary API responses must not expose known credentials')
  const container = compose(['ps', '-q', 'backend'])
  const logs = container ? compose(['logs', '--no-color', 'backend']) : readFileSync(process.env.ENTERPRISE_VERIFICATION_LOG || '/private/tmp/daswork-enterprise-host-final.log', 'utf8')
  assert.ok(logs.length > 0, 'Actual backend logs are required for leak verification')
  const persistent = sql("select coalesce(string_agg(result::text,' '),'') from enterprise_command")
    + sql("select coalesce(string_agg(before_value::text || after_value::text,' '),'') from enterprise_audit")
    + sql("select coalesce(string_agg(preview::text || coalesce(result::text,''),' '),'') from enterprise_import_batch")
  const hashPattern = /\$(?:argon2(?:id|i|d)\$|2[aby]\$[0-9]{2}\$)/
  assert.ok(!hashPattern.test(logs), 'Password hashes must not appear in backend logs')
  assert.ok(!hashPattern.test(persistent), 'Password hashes must not appear in command/audit/import JSON')
  const ordinaryEvidence = JSON.stringify(traces)
  for (const value of secrets) {
    assert.ok(!logs.includes(value), 'Known credential/token found in backend logs')
    assert.ok(!persistent.includes(value), 'Known credential/token found in command/audit persistence')
    assert.ok(!ordinaryEvidence.includes(value), 'Known deployment credential found in retained ordinary response evidence')
  }
  return {knownSecretsChecked: secrets.size, ordinaryResponsesChecked: traces.length, ordinaryResponseLeaks: responseLeaks.length,
    deploymentSecretsChecked, backendLogsChecked: true, commandAuditImportPersistenceChecked: true, passwordHashPatternsAbsent: true}
}
export async function errorReport(batchId, token) {
  const path = '/imports/' + batchId + '/errors'
  const response = await fetch(BASE + path, {headers: {Authorization: 'Bearer ' + token}, signal: AbortSignal.timeout(30000)})
  assert.equal(response.status, 200, 'Real error report must be available')
  const text = await response.text()
  for (const value of secrets) assert.ok(!text.includes(value), 'Error CSV must not include any known secret')
  assert.ok(!/\$(?:argon2(?:id|i|d)\$|2[aby]\$[0-9]{2}\$)/.test(text), 'Error CSV must not contain password hashes')
  assert.ok(!/^.*(?:password|credential|resetCode).*$/im.test(text.split(/\r?\n/)[0]), 'Error CSV contains no credential columns')
  traces.push({at: new Date().toISOString(), method: 'GET', path, httpStatus: response.status, response: {contentType: response.headers.get('content-type'), csv: text}})
  return text
}
export const apiEvidence = () => traces.map(redact)
export async function writeEvidence(filename, value) {
  await writeFile(resolve(MANAGEMENT, 'verification', filename), JSON.stringify(redact(value), null, 2) + '\n')
}

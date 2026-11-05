import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { createServer } from 'node:https'
import { createServer as createTcpServer } from 'node:net'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AppServerClient, StdioTransport } from '../../../../../desktop-app/vendors/codex-app-server-client/dist/index.js'
import { binaryPath, bounded, listen, close, reply } from '../../../../../desktop-app/scripts/verify-native-provider-key-refresh.mjs'
import { createPrimaryRuntimeLocalTls } from '../../../../../desktop-app/scripts/lib/primary-runtime-local-tls.mjs'
import manifest from '../../../../../desktop-app/vendors/codex-app-server-client/protocol-manifest.json' with { type: 'json' }

const round = process.argv[2]
assert.match(round, /^[2-9][0-9]*$/)
const output = fileURLToPath(new URL('../probe-round' + round + '.json', import.meta.url))
const repository = fileURLToPath(new URL('../../../../../', import.meta.url))
const observer = join(repository, 'management/frontend/tests/fixtures/native-app-server-observer.mjs')
const helper = join(repository, 'desktop-app/resources/enterprise-native/credential-helper.mjs')
const requireDesktop = createRequire(join(repository, 'desktop-app/package.json'))
const electron = requireDesktop('electron')
assert.equal(typeof electron, 'string')
const scratch = await mkdtemp(join(tmpdir(), 'daswork-native-auth-diagnostics-'))
const report = { generatedAt: new Date().toISOString(), scope: 'test-only-native-auth-stderr-observation',
  originalIncidentRootCauseProven: false, mainOrJavaUsed: false, paidProviderCalls: 0, strictTls: true, cases: [] }
const sockets = new Set()
let server, peer, current
try {
  const native = binaryPath()
  report.binarySha256 = createHash('sha256').update(await readFile(native)).digest('hex')
  report.nativeVersion = execFileSync(native, ['--version'], {encoding:'utf8', timeout:10000}).trim()
  assert.equal(report.nativeVersion, 'codex-cli ' + manifest.schemaGenerator.version)
  report.helperSha256 = createHash('sha256').update(await readFile(helper)).digest('hex')
  assert.equal(report.helperSha256, '2208f32eb23c789ae958b324f25b338f0ae22c9246e403a7d4dc0a4c0ef8955a')
  const tls = await createPrimaryRuntimeLocalTls(scratch)
  server = createServer({key: await readFile(tls.keyPath), cert: await readFile(tls.certPath)}, (request, response) => {
    request.resume()
    const authorizationPresent = Boolean(request.headers.authorization)
    current.exchanges.push({status: authorizationPresent ? 200 : 400, authorizationPresent,
      bearerPresent: request.headers.authorization?.startsWith('Bearer ') === true})
    if (!authorizationPresent) response.writeHead(400, {'content-type':'application/json'})
      .end(JSON.stringify({error:{message:'No api key passed in.'}}))
    else reply(response, 'response-auth-control', {type:'message', role:'assistant', id:'message-auth-control',
      content:[{type:'output_text',text:'controlled local success'}]})
  })
  const port = await listen(server)
  peer = createTcpServer(socket => {
    sockets.add(socket)
    current.channelConnections++
    socket.on('error', () => undefined)
    socket.on('close', () => sockets.delete(socket))
    // Deliberately send no HELLO: exercise the packaged helper's own 2000ms deadline.
  })
  const peerPort = await listen(peer)
  const cases = [
    ['valid', null],
    ['packaged-helper-missing-channel', 'COMMAND_EXITED'],
    ['packaged-helper-no-hello', 'COMMAND_EXITED'],
    ['command-timeout', 'COMMAND_TIMEOUT'],
    ['command-start-failure', 'COMMAND_START_FAILED']
  ]
  for (const [mode, expectedClassification] of cases) {
    const started = performance.now()
    current = {mode, expectedClassification, exchanges:[], channelConnections:0, nativeClosed:false}
    report.cases.push(current)
    const root = join(scratch, 'daswork-native-session-desktop-' + mode), home = join(root, 'home')
    await mkdir(home, {recursive:true})
    await writeFile(join(home, 'config.toml'), '[features]\nrespect_system_proxy=false\n[analytics]\nenabled=false\n[feedback]\nenabled=false\n')
    const synthetic = join(root, 'helper.mjs')
    await writeFile(synthetic, mode === 'command-timeout' ? 'setTimeout(()=>{},10000)' : "process.stdout.write('sk-controlled-local-fixture')", {mode:0o600})
    const packaged = mode.startsWith('packaged-helper-')
    const command = packaged ? electron : mode === 'command-start-failure' ? join(root, 'absent-command') : process.execPath
    const args = packaged ? [helper, '--get'] : [synthetic]
    const env = {PATH:process.env.PATH, HOME:root, USERPROFILE:root, CODEX_HOME:home, TMPDIR:root,
      MANAGEMENT_NATIVE_SESSION:'true', CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG:'1', SSL_CERT_FILE:tls.caPath,
      NO_PROXY:'127.0.0.1,localhost', no_proxy:'127.0.0.1,localhost', RUST_LOG:'error', ELECTRON_RUN_AS_NODE:'1'}
    if (mode === 'packaged-helper-no-hello') Object.assign(env, {
      DASWORK_NATIVE_CREDENTIAL_CHANNEL:JSON.stringify({v:1,host:'127.0.0.1',port:peerPort,c:randomUUID()}),
      DASWORK_NATIVE_CREDENTIAL_KEY:randomBytes(32).toString('hex')
    })
    const transport = new StdioTransport({command:process.execPath,args:[observer,root,native,'--listen','stdio://'],cwd:root,env})
    let closed
    const closeEvent = new Promise(resolve => {closed=resolve})
    transport.on('close',()=>{current.nativeClosed=true;closed()})
    const client = new AppServerClient(transport,{requestTimeoutMs:30000})
    let terminal
    const completed = new Promise(resolve=>{terminal=resolve})
    client.onNotification('turn/completed', terminal)
    try {
      await client.connect()
      await client.request('initialize',{clientInfo:manifest.initialize.clientInfo,capabilities:manifest.initialize.capabilities})
      await client.notification('initialized')
      const config={model_provider:'local_control',model_providers:{local_control:{name:'local_control',
        base_url:`https://127.0.0.1:${port}/v1`,wire_api:'responses',requires_openai_auth:false,supports_websockets:false,
        request_max_retries:0,stream_max_retries:0,auth:{command,args,cwd:root,timeout_ms:3000,refresh_interval_ms:1000}}}}
      const {thread}=await client.request('thread/start',{model:'local-control',modelProvider:'local_control',cwd:root,
        ephemeral:true,approvalPolicy:'never',sandbox:'read-only',config})
      await client.request('turn/start',{threadId:thread.id,input:[{type:'text',text:'Local protocol control only.',text_elements:[]}]})
      const result = await bounded(completed,'CONTROL_TERMINAL_TIMEOUT',30000)
      current.terminalStatus=result.turn.status
      current.errorInfo=result.turn.error?.codexErrorInfo ?? null
      assert.equal(current.exchanges.length,1)
      assert.equal(current.exchanges[0].authorizationPresent,mode==='valid')
      assert.equal(current.terminalStatus,mode==='valid'?'completed':'failed')
    } finally {
      await client.disconnect()
      await bounded(closeEvent,'CONTROL_NATIVE_CLOSE_TIMEOUT',10000)
      current.observations = (await readFile(join(root,'native-auth-observations.jsonl'),'utf8')).trim().split('\n').map(JSON.parse)
      current.elapsedMs = Math.round(performance.now()-started)
      const pids = (await readFile(join(root,'native-pids'),'utf8')).trim().split(/\s+/).map(Number)
      current.nativeChildrenExited = pids.every(pid => {
        try { process.kill(pid,0); return false } catch(error) { if(error.code==='ESRCH') return true; throw error }
      })
      assert.equal(current.nativeChildrenExited,true)
    }
    const failures = current.observations.filter(row=>row.kind==='AUTH_FAILURE')
    assert.equal(current.observations.at(-1).kind,'OBSERVER_CLOSED')
    assert.equal(current.observations.at(-1).discardedLines,0)
    if(expectedClassification) assert.ok(failures.some(row=>row.classification===expectedClassification))
    else assert.equal(failures.length,0)
    if(mode==='packaged-helper-no-hello') assert.ok(current.channelConnections>0)
  }
  report.status='PASSED'
} finally {
  for (const socket of sockets) socket.destroy()
  try {
    if(peer) await new Promise((resolve,reject)=>peer.close(error=>error?reject(error):resolve()))
    if(server) await close(server)
  } finally {
    await rm(scratch,{recursive:true,force:true})
    report.scratchRemoved=true
    await writeFile(output,JSON.stringify(report,null,2)+'\n')
  }
}
console.log(JSON.stringify({status:report.status,cases:report.cases.map(({mode,observations,elapsedMs})=>({mode,observations,elapsedMs}))}))

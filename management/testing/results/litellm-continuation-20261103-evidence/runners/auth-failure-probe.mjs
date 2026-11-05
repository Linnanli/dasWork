import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AppServerClient, StdioTransport } from '../../../../../desktop-app/vendors/codex-app-server-client/dist/index.js'
import { binaryPath, bounded, listen, close, reply } from '../../../../../desktop-app/scripts/verify-native-provider-key-refresh.mjs'
import { createPrimaryRuntimeLocalTls } from '../../../../../desktop-app/scripts/lib/primary-runtime-local-tls.mjs'
import manifest from '../../../../../desktop-app/vendors/codex-app-server-client/protocol-manifest.json' with { type: 'json' }

const output = fileURLToPath(new URL('../auth-failure-probe.json', import.meta.url))
const scratch = await mkdtemp(join(tmpdir(), 'daswork-auth-failure-'))
const report = { generatedAt: new Date().toISOString(), scope: 'pinned-native-command-auth-controlled-failure-only',
  originalIncidentRootCauseProven: false, mainOrJavaUsed: false, paidProviderCalls: 0, strictTls: true, cases: [] }
let server
try {
  const native = binaryPath()
  report.binarySha256 = createHash('sha256').update(await readFile(native)).digest('hex')
  report.nativeVersion = execFileSync(native, ['--version'], {encoding:'utf8', timeout:10000}).trim()
  assert.equal(report.nativeVersion, 'codex-cli ' + manifest.schemaGenerator.version)
  const tls = await createPrimaryRuntimeLocalTls(scratch)
  let current
  server = createServer({key: await readFile(tls.keyPath), cert: await readFile(tls.certPath)}, (request, response) => {
    request.resume()
    const authorizationPresent = Boolean(request.headers.authorization)
    current.exchanges.push({authorizationPresent, bearerPresent: request.headers.authorization?.startsWith('Bearer ') === true})
    if (!authorizationPresent) {
      response.writeHead(400, {'content-type':'application/json'}).end(JSON.stringify({error:{message:'No api key passed in.'}}))
    } else {
      reply(response, 'response-auth-control', {type:'message', role:'assistant', id:'message-auth-control',
        content:[{type:'output_text',text:'controlled local success'}]})
    }
  })
  const port = await listen(server)
  for (const mode of ['valid', 'exit-failure', 'timeout']) {
    current = {mode, exchanges:[], helperStarted:false, nativeClosed:false}
    report.cases.push(current)
    const root = join(scratch, mode), home = join(root, 'home'), helper = join(root, 'helper.mjs'), started = join(root, 'started')
    await mkdir(home, {recursive:true})
    await writeFile(join(home, 'config.toml'), '[features]\nrespect_system_proxy=false\n[analytics]\nenabled=false\n[feedback]\nenabled=false\n')
    const source = "import {writeFileSync} from 'node:fs';writeFileSync(" + JSON.stringify(started) + ",'started');" +
      (mode === 'valid' ? "process.stdout.write('sk-controlled-local-fixture');" : mode === 'exit-failure' ? 'process.exitCode=1;' : 'setTimeout(()=>{},10000);')
    await writeFile(helper, source, {mode:0o600})
    const transport = new StdioTransport({command:native,args:['app-server','--listen','stdio://'],cwd:root,
      env:{PATH:process.env.PATH, HOME:root,USERPROFILE:root,CODEX_HOME:home,TMPDIR:root,
        CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG:'1',SSL_CERT_FILE:tls.caPath,NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost',RUST_LOG:'error'}})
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
      const config={model_provider:'local_control',model_providers:{local_control:{name:'local_control',base_url:`https://127.0.0.1:${port}/v1`,wire_api:'responses',requires_openai_auth:false,supports_websockets:false,request_max_retries:0,stream_max_retries:0,
        auth:{command:process.execPath,args:[helper],cwd:root,timeout_ms:3000,refresh_interval_ms:1000}}}}
      const {thread}=await client.request('thread/start',{model:'local-control',modelProvider:'local_control',cwd:root,ephemeral:true,approvalPolicy:'never',sandbox:'read-only',config})
      await client.request('turn/start',{threadId:thread.id,input:[{type:'text',text:'Local protocol control only.',text_elements:[]}]})
      const result = await bounded(completed,'CONTROL_TERMINAL_TIMEOUT',30000)
      current.terminalStatus=result.turn.status
      current.errorInfo=result.turn.error?.codexErrorInfo ?? null
      current.errorClass = result.turn.error?.message?.includes('400') ? 'HTTP_400' : null
      current.helperStarted=await readFile(started,'utf8').then(x=>x==='started')
      assert.equal(current.exchanges.length,1)
      assert.equal(current.exchanges[0].authorizationPresent,mode==='valid')
      assert.equal(current.terminalStatus,mode==='valid'?'completed':'failed')
    } finally {
      await client.disconnect()
      await bounded(closeEvent,'CONTROL_NATIVE_CLOSE_TIMEOUT',10000)
    }
  }
  report.status='PASSED_CONTROLLED_REPRODUCTION'
} finally {
  if (server) await close(server)
  await rm(scratch,{recursive:true,force:true})
  report.scratchRemoved=true
  await writeFile(output,JSON.stringify(report,null,2)+'\n')
}
console.log(JSON.stringify({status:report.status,cases:report.cases.map(({mode,exchanges,terminalStatus})=>({mode,exchanges,terminalStatus}))}))

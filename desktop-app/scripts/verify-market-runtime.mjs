/* eslint-disable @typescript-eslint/explicit-function-return-type -- JavaScript CLI integration fixture. */
import { openApprovalFixture } from './fixtures/market-approval.mjs'
import { mkdir, mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { strict as assert } from 'node:assert'
// Runs the pinned CLI against a loopback SSE fixture. A pending command is always declined.
import { fileURLToPath } from 'node:url'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { AppServerClient, StdioTransport } = await import(
  join(root, 'vendors/codex-app-server-client/dist/index.js')
)
const temp = await mkdtemp(join(tmpdir(), 'dw-hub-probe-')),
  home = join(temp, 'codex'),
  cwd = join(temp, 'work'),
  managed = join(temp, 'managed'),
  extra = join(managed, '.agents/skills')

const write = async (p, content) => {
  await mkdir(dirname(p), { recursive: true })
  await writeFile(p, content)
}
const index = join(temp, 'market', '.agents/plugins/marketplace.json'),
  plugin = join(temp, 'market/plugin')
const skill = join(extra, 'solo/SKILL.md')
const id = 'gateprobe@daswork-hub'
await mkdir(cwd)
await write(
  index,
  JSON.stringify({
    name: 'daswork-hub',
    plugins: [{ name: 'gateprobe', source: { source: 'local', path: './plugin' } }]
  })
)
await write(
  join(plugin, '.codex-plugin/plugin.json'),
  JSON.stringify({
    name: 'gateprobe',
    description: 'probe plugin protected test',
    version: '1.0.0',
    skills: './skills/'
  })
)
await write(
  join(plugin, 'skills/nested/SKILL.md'),
  '---\nname: nested\ndescription: gateprobe plugin inside skill for just this fixture.\n---\ninternal fixture'
)
await write(
  skill,
  '---\nname: solo\ndescription: gateprobe independent skill tests only.\n---\nindependent fixture'
)
const tool = join(temp, 'server.cjs')
await write(
  tool,
  `const rl=require('node:readline').createInterface({input:process.stdin})
rl.on('line',line=>{
 const {id,params,method}=JSON.parse(line)
 if (id==null)return
 const result=method==='initialize'?{protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'hubtest',version:'1.0.0'}}:
 method==='tools/list'?{tools:[{name:'probe',description:'probe real availability',inputSchema:{type:'object',properties:{}}}]}:
 method==='tools/call'?{content:[{type:'text',text:'MCP test succeeded'}]}:{}
 console.log(JSON.stringify({jsonrpc:'2.0',id,result}))
})`
)
await write(
  join(plugin, '.mcp.json'),
  JSON.stringify({ mcpServers: { gateproof: { command: process.execPath, args: [tool] } } })
)
await write(
  join(plugin, 'hooks/hooks.json'),
  JSON.stringify({
    hooks: {
      UserPromptSubmit: [
        {
          hooks: [
            {
              type: 'command',
              command: 'echo invoked >> ' + JSON.stringify(join(temp, 'invocations'))
            }
          ]
        }
      ]
    }
  })
)
const turns = [],
  ends = []
let client,
  approve,
  waiting = false
const approval = new Promise((done) => (approve = done))
const { config, requests, release, close } = await openApprovalFixture()
const bounded = async (predicate, label) => {
  for (let i = 0; i < 440; i++) {
    if (predicate()) return
    await wait(100)
  }
  throw Error('timeout: ' + label)
}
try {
  await write(join(home, 'config.toml'), config)
  async function connect() {
    const transport = new StdioTransport({
      command: join(root, 'node_modules/.bin/codex'),
      args: ['app-server', '--listen', 'stdio://'],
      cwd,
      env: {
        RUST_LOG: 'warn',
        NO_PROXY: '127.0.0.1,localhost',
        PATH: process.env.PATH,
        HOME: temp,
        CODEX_HOME: home,
        TMPDIR: temp
      }
    })

    client = new AppServerClient(transport, { requestTimeoutMs: 20000 })
    client.onAnyNotification((method, data) => {
      if (method === 'turn/started') turns.push(data.turn.id)
      if (method === 'turn/completed') ends.push(data.turn.status)
      if (/turn\/(started|completed)|thread\/goal|^error$/.test(method))
        console.log(method, data.turn?.status || data.goal?.status || data.error?.message)
    })
    client.onRequest('item/commandExecution/requestApproval', async () => {
      waiting = true
      console.log('approval pending')
      await approval
      return { decision: 'decline' }
    })
    await client.connect()
    await client.request('initialize', {
      clientInfo: { name: 'daswork_desktop', version: '1.0.0', title: 'DasWork' },
      capabilities: { experimentalApi: true }
    })
    await client.notification('initialized')
    const read = await client.request('skills/list', { cwds: [managed], forceReload: true })
    assert.ok(
      read.data[0].skills.some((s) => s.name === 'solo' && s.path.endsWith('solo/SKILL.md'))
    )
    await client.request('skills/extraRoots/set', { extraRoots: turns.length ? [] : [extra] })
  }
  await connect()
  console.log(
    'install',
    await client.request('plugin/install', { marketplacePath: index, pluginName: 'gateprobe' })
  )

  const hooks = (await client.request('hooks/list', { cwds: [cwd] })).data
    .flatMap((x) => x.hooks)
    .filter((x) => x.pluginId === id)
  assert.equal(hooks.length, 1)
  const state = Object.fromEntries(
    hooks.map((h) => [h.key, { enabled: true, trusted_hash: h.currentHash }])
  )
  const params = (enabled) => ({
    cwd,
    approvalPolicy: 'on-request',
    sandbox: 'read-only',
    config: {
      features: { goals: true, plugins: true },
      hooks: { state },
      plugins: { [id]: { enabled } },
      skills: { config: [{ path: skill, enabled }] }
    }
  })
  const threadId = (await client.request('thread/start', params(true))).thread.id
  const start = async () =>
    client.request('turn/start', {
      threadId,
      input: [{ type: 'text', text: 'test', text_elements: [] }]
    })
  const checkMcp = async (enabled) => {
    const list = await client.request('mcpServerStatus/list', { threadId })
    assert.equal(
      list.data.some((i) => i.name === 'gateproof'),
      enabled
    )
    const call = client.request('mcpServer/tool/call', {
      threadId,
      server: 'gateproof',
      tool: 'probe',
      arguments: {}
    })
    if (enabled) assert.equal((await call).content[0].text, 'MCP test succeeded')
    else await assert.rejects(call, /unknown MCP server/)
  }
  await checkMcp(true)
  await start()
  await bounded(() => requests.length, 'provider')
  assert.equal(
    (
      await client.request('thread/goal/set', {
        threadId,
        objective: 'Test goal continuation',
        status: 'active'
      })
    ).goal.status,
    'active'
  )
  release()
  await bounded(() => waiting, 'waiting for approval')
  assert.equal(
    (await client.request('thread/goal/set', { threadId, status: 'paused' })).goal.status,
    'paused'
  )
  approve()
  await bounded(() => ends.length, 'turn 1')
  await wait(1700)
  assert.equal(turns.length, 1)
  assert.deepEqual(ends, ['completed'])
  await client.disconnect()
  await connect()
  await client.request('thread/resume', { threadId, ...params(false) })
  await checkMcp(false)
  await start()
  await bounded(() => ends.length === 2, 'turn 2')
  assert.equal((await readFile(join(temp, 'invocations'), 'utf8')).trim(), 'invoked')
  assert.equal(turns.length, 2)
  assert.deepEqual(ends, ['completed', 'completed'])
  const enabled = { plugin: true, solo: true, mcp: true }
  const seen = requests.map(({ instructions, tools }) => ({
    plugin: instructions.includes('plugin inside skill'),
    solo: instructions.includes('independent skill'),
    mcp: tools.includes('mcp__gateproof')
  }))
  assert.deepEqual(seen, [enabled, enabled, { plugin: false, solo: false, mcp: false }])
  console.log(
    'Paused during approval. Current turn completed. No auto-continue. Resume excluded plugin, both skills, MCP and hook.'
  )
} finally {
  release()
  approve()
  await client?.disconnect()
  close()
  await rm(temp, { recursive: true, force: true, maxRetries: 3 })
}

// Real pinned app-server, isolated home, synthetic loopback Provider. No real model or customer data.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AppServerClient, StdioTransport } from '../../../../desktop-app/vendors/codex-app-server-client/dist/index.js'

const root = resolve(fileURLToPath(new URL('../../../..', import.meta.url)))
const home = await mkdtemp(join(tmpdir(), 'dascowork-prd-probe-'))
const observed = { requests: [], events: [], toolCalls: [], checks: [] }
const streams = new Set()
let scenario = 'hold'
let toolSent = false
const sse = (res, event) => res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
const server = createServer(async (req, res) => {
  let text = ''
  for await (const chunk of req) text += chunk
  if (!req.url?.endsWith('/responses')) { res.writeHead(404).end(); return }
  const body = JSON.parse(text)
  observed.requests.push({ scenario, model: body.model, tools: (body.tools ?? []).map(x => x.name), metadata: body.client_metadata })
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  const id = `resp_${observed.requests.length}`
  sse(res, { type: 'response.created', response: { id } })
  if (scenario === 'hold') { streams.add(res); res.on('close', () => streams.delete(res)); return }
  if (scenario === 'tool' && !toolSent) {
    toolSent = true
    const item = { type: 'function_call', id: 'fc_probe', call_id: 'call_probe', name: 'prd_probe', arguments: '{"value":"synthetic"}' }
    sse(res, { type: 'response.output_item.added', output_index: 0, item: { ...item, arguments: '' } })
    sse(res, { type: 'response.function_call_arguments.delta', item_id: item.id, output_index: 0, delta: item.arguments })
    sse(res, { type: 'response.output_item.done', output_index: 0, item })
  } else {
    const item = { type: 'message', id: 'msg_probe', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'Synthetic probe completed.', annotations: [] }] }
    sse(res, { type: 'response.output_item.added', output_index: 0, item: { ...item, content: [] } })
    sse(res, { type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: item.content[0].text })
    sse(res, { type: 'response.output_item.done', output_index: 0, item })
  }
  sse(res, { type: 'response.completed', response: { id, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } })
  res.end()
})
await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok) }).catch(async error => {
  await rm(home, { recursive: true, force: true })
  throw error
})
const client = new AppServerClient(new StdioTransport({
  command: resolve(root, 'desktop-app/node_modules/.bin/codex'),
  args: ['app-server', '--listen', 'stdio://'], cwd: home,
  env: { PATH: process.env.PATH, HOME: home, CODEX_HOME: home, TMPDIR: tmpdir(), NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost', HTTP_PROXY: '', HTTPS_PROXY: '', ALL_PROXY: '', http_proxy: '', https_proxy: '', all_proxy: '' }
}), { requestTimeoutMs: 15000 })
const until = async (predicate, label) => {
  const deadline = Date.now() + 15000
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${label}`)
    await new Promise(ok => setTimeout(ok, 25))
  }
}
const check = (id, actual) => { assert.ok(actual, id); observed.checks.push({ id, passed: true }) }
let error
try {
  await client.connect()
  await client.request('initialize', { clientInfo: { name: 'dascowork_prd_probe', version: '1' }, capabilities: { experimentalApi: true } })
  await client.notification('initialized')
  for (const method of ['turn/started', 'turn/completed', 'error']) client.onNotification(method, p => observed.events.push({ method, params: p }))
  client.onRequest('item/tool/call', async p => {
    observed.toolCalls.push({ tool: p.tool, threadId: p.threadId, turnId: p.turnId })
    return { success: true, contentItems: [{ type: 'inputText', text: 'Synthetic host result' }] }
  })
  const start = await client.request('thread/start', {
    cwd: home, model: 'gpt-5.4', modelProvider: 'prd_probe', approvalPolicy: 'never', sandbox: 'read-only',
    config: { model_provider: 'prd_probe', model_providers: { prd_probe: { name: 'prd_probe', base_url: `http://127.0.0.1:${server.address().port}/v1`, wire_api: 'responses', requires_openai_auth: false, supports_websockets: false, request_max_retries: 0, stream_max_retries: 0 } } },
    dynamicTools: [{ type: 'function', name: 'prd_probe', description: 'Return synthetic data only', inputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'], additionalProperties: false } }]
  })
  const threadId = start.thread.id
  const t1 = await client.request('turn/start', { threadId, input: [{ type: 'text', text: 'Hold for a protocol probe', text_elements: [] }], responsesapiClientMetadata: { enterprise_probe: 'synthetic-task' } })
  const turnId = t1.turn.id
  await until(() => observed.requests.length === 1, 'first Provider request')
  check('N01 real turn started', Boolean(turnId))
  const steered = await client.request('turn/steer', { threadId, expectedTurnId: turnId, input: [{ type: 'text', text: 'Synthetic steer', text_elements: [] }] })
  check('N02 steer keeps turn ID', steered.turnId === turnId)
  const resumed = await client.request('thread/resume', { threadId })
  check('N03 resume returns same active turn', resumed.thread.turns.some(t => t.id === turnId && t.status === 'inProgress'))
  check('N04 resume does not call Provider again', observed.requests.length === 1)
  await client.request('turn/interrupt', { threadId, turnId })
  await until(() => observed.events.some(e => e.method === 'turn/completed' && e.params.turn.id === turnId), 'canonical interrupt completion')
  const terminal = observed.events.find(e => e.method === 'turn/completed' && e.params.turn.id === turnId)
  check('N05 canonical interrupted outcome', terminal.params.turn.status === 'interrupted')
  scenario = 'tool'
  const t2 = await client.request('turn/start', { threadId, input: [{ type: 'text', text: 'Call synthetic host tool', text_elements: [] }] })
  await until(() => observed.events.some(e => e.method === 'turn/completed' && e.params.turn.id === t2.turn.id), 'second turn completion')
  check('N06 terminal continuation creates a new turn', t2.turn.id !== turnId)
  check('N07 native dynamic tool dispatches once', observed.toolCalls.length === 1 && observed.toolCalls[0].tool === 'prd_probe')
  check('N08 metadata reaches loopback gateway', JSON.stringify(observed.requests[0].metadata).includes('synthetic-task'))
} catch (e) { error = e; observed.error = String(e) }
finally {
  await client.disconnect().catch(() => {})
  for (const s of streams) s.destroy()
  await new Promise(ok => server.close(ok))
  await rm(home, { recursive: true, force: true })
}
const report = { schemaVersion: 1, checkedAt: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, node: process.version, scope: 'real-app-server-with-synthetic-loopback-provider', notProven: ['real-model-quality', 'enterprise-authorization', 'OS-child-process-stop', 'AGT-enforcement', 'other-platforms'], ...observed }
await writeFile(new URL('./evidence/native-protocol.json', import.meta.url), JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify({ passed: !error, checks: observed.checks, error: observed.error }))
if (error) process.exitCode = 1

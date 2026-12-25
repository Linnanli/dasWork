/* eslint-disable @typescript-eslint/explicit-function-return-type -- Shared local CLI and integration test fixture. */
import { createServer } from 'node:http'

// Only loopback traffic from the pinned CLI in a disposable home. The client
// always declines the test command after the caller has checked the pause.
export async function openApprovalFixture() {
  const requests = []
  let release
  const barrier = new Promise((done) => (release = done))
  const event = (type, o) => 'event: ' + type + '\ndata: ' + JSON.stringify({ type, ...o }) + '\n\n'
  const server = createServer(async (req, res) => {
    try {
      let raw = ''
      for await (const chunk of req) raw += chunk
      if (!req.url.endsWith('responses')) return res.writeHead(404).end()
      const body = JSON.parse(raw)
      const n = requests.length + 1
      const current = JSON.stringify(
        body.input.findLast(
          (i) =>
            i.role === 'developer' && JSON.stringify(i.content).includes('<skills_instructions>')
        )
      )
      requests.push({ instructions: current ?? '', tools: body.tools.map((tool) => tool.name) })
      if (n === 1) await barrier
      const id = 'resp-' + n
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const item =
        n === 1
          ? {
              id: 'exec1',
              type: 'function_call',
              name: 'exec_command',
              call_id: 'call1',
              arguments: JSON.stringify({
                cmd: 'echo verify-pending',
                sandbox_permissions: 'require_escalated',
                justification: 'Test local approval'
              })
            }
          : {
              type: 'message',
              role: 'assistant',
              id: 'message-' + n,
              content: [{ type: 'output_text', text: 'Fixture response ' + n }]
            }
      res.end(
        event('response.created', { response: { id } }) +
          event('response.output_item.done', { item }) +
          event('response.completed', {
            response: { id, usage: { input_tokens: 20, output_tokens: 5, total_tokens: 25 } }
          })
      )
    } catch (e) {
      console.error(e)
      res.writeHead(500).end()
    }
  })
  await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done))
  const config = [
    'model="gpt-5.4"',
    'model_provider="fake"',
    '[features]',
    'goals=true',
    'plugins=true',
    '[model_providers.fake]',
    'name="fixture"',
    'base_url="http://127.0.0.1:' + server.address().port + '/v1"',
    'wire_api="responses"',
    'requires_openai_auth=false',
    ''
  ].join('\n')
  return {
    config,
    requests,
    release,
    close() {
      release()
      server.closeAllConnections()
      server.close()
    }
  }
}

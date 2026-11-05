import { appendFileSync, existsSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';

// An owned, read-only MCP protocol fixture. It executes no commands and reads no credentials.
const root = process.argv[2];
if (!root || !isAbsolute(root) || !basename(root).startsWith('daswork-native-session-desktop-') ||
  !existsSync(join(root, 'mcp-owned-mode'))) throw new Error('Owned native MCP fixture required');
const record = (event) => appendFileSync(join(root, 'mcp-events.jsonl'), JSON.stringify({ pid: process.pid, ...event }) + '\n');
record({ kind: 'STARTED' });
if (existsSync(join(root, 'mcp-unavailable'))) {
  record({ kind: 'UNAVAILABLE' });
  process.exit(23);
}
const tools = ['echo_marker', 'fail_marker'].map(name => ({
  name, description: 'Owned read-only native MCP verification',
  inputSchema: { type: 'object', properties: { marker: { type: 'string', pattern: '^[a-f0-9]{32}$' } },
    required: ['marker'], additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
}));
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on('line', line => {
  let request;
  try { request = JSON.parse(line); } catch { return; }
  if (request.id === undefined) return;
  const send = result => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) + '\n');
  if (request.method === 'initialize' && typeof request.params?.protocolVersion === 'string') {
    record({ kind: 'INITIALIZED' });
    send({ protocolVersion: request.params.protocolVersion, capabilities: { tools: {} },
      serverInfo: { name: 'owned-native-mcp', version: '1.0.0' } });
  } else if (request.method === 'tools/list') {
    record({ kind: 'LISTED' });
    send({ tools });
  } else if (request.method === 'ping') {
    send({});
  } else if (request.method === 'tools/call' && tools.some(tool => tool.name === request.params?.name) &&
    /^[a-f0-9]{32}$/.test(request.params?.arguments?.marker ?? '') &&
    Object.keys(request.params.arguments).join(',') === 'marker') {
    const { name, arguments: args } = request.params;
    record({ kind: 'CALLED', tool: name, marker: args.marker });
    send({ content: [{ type: 'text', text: (name === 'echo_marker' ? 'STDIO_MCP_MARKER_' : 'MCP_CONTROLLED_TOOL_ERROR_') + args.marker }],
      isError: name === 'fail_marker' });
  } else {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id,
      error: { code: -32602, message: 'Invalid owned MCP fixture request' } }) + '\n');
  }
});
input.on('close', () => { record({ kind: 'CLOSED' }); process.exit(0); });

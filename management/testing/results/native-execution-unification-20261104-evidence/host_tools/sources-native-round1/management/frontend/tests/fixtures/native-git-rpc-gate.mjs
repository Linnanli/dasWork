// Owned test transport barrier. Every forwarded packet comes unchanged from Main or the real app-server.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';
import { observeNativeAuthCorrelation } from './native-auth-correlation.mjs';
import { observeNativeAuth } from './native-auth-diagnostics.mjs';

const [rootArgument, binary, ...args] = process.argv.slice(2);
const root = realpathSync(rootArgument);
if (process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO !== 'GIT_RACES' ||
    process.env.MANAGEMENT_NATIVE_SESSION !== 'true' ||
    !basename(root).startsWith('daswork-native-session-desktop-'))
  throw new Error('OWNED_GIT_RPC_FIXTURE_REQUIRED');
const directory = join(root, 'rpc-gates');
const child = spawn(binary, ['app-server', ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
if (!Number.isSafeInteger(child.pid) || child.pid <= 1) throw new Error('OWNED_NATIVE_CHILD_UNAVAILABLE');
appendFileSync(join(root, 'native-pids'), child.pid + '\n');
const correlation = process.env.MANAGEMENT_NATIVE_AUTH_CORRELATION === 'true'
  ? observeNativeAuthCorrelation(process.stdin, child.stdout, root, child.pid)
  : undefined;
observeNativeAuth(child.stderr, root, child.pid, correlation?.authFailure);
child.stderr.pipe(process.stderr);
let held;
let closing = false;
const write = (id, suffix, value) => writeFileSync(join(directory, id + suffix), JSON.stringify(value), { mode: 0o600 });
function settle(reason) {
  if (!held) return;
  write(held.id, '.settled', { mode: held.mode, reason });
  held = undefined;
}
function stop() {
  if (closing) return;
  closing = true;
  clearInterval(timer);
  settle('TRANSPORT_CLOSED_WITHOUT_FORWARDING');
  child.stdin.end();
  child.kill('SIGTERM');
  const force = setTimeout(() => { if (child.exitCode === null) child.kill('SIGKILL'); }, 3000);
  force.unref();
}
function route(direction, line) {
  if (closing) return;
  if (line.length > 2 * 1024 * 1024) throw new Error('OWNED_RPC_PACKET_TOO_LARGE');
  const packet = JSON.parse(line);
  const marker = join(directory, 'arm.json');
  if (!held && existsSync(marker)) {
    const intent = JSON.parse(readFileSync(marker, 'utf8'));
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(intent.id) ||
        !['before-turn', 'terminal'].includes(intent.mode)) throw new Error('OWNED_RPC_GATE_INVALID');
    const matches = intent.mode === 'before-turn'
      ? direction === 'in' && packet.method === 'turn/start'
      : direction === 'out' && packet.method === 'turn/completed';
    if (matches) {
      try { unlinkSync(marker); } catch (error) { if (error.code !== 'ENOENT') throw error; return forward(direction, line); }
      held = { ...intent, direction, line, started: Date.now() };
      // Public status only. Never retain protocol bodies, prompts, model configuration or credentials.
      write(intent.id, '.arrived', { mode: intent.mode, proxyPid: process.pid, nativePid: child.pid,
        method: packet.method, terminalStatus: direction === 'out' ? packet.params?.turn?.status : null });
      return;
    }
  }
  forward(direction, line);
}
function forward(direction, line) {
  (direction === 'in' ? child.stdin : process.stdout).write(line + '\n');
}
const incoming = createInterface({ input: process.stdin });
const outgoing = createInterface({ input: child.stdout });
for (const [reader, direction] of [[incoming, 'in'], [outgoing, 'out']]) {
  reader.on('line', line => {
    try { route(direction, line); } catch {
      process.stderr.write('OWNED_GIT_RPC_GATE_FAILURE\n');
      process.exitCode = 1;
      stop();
    }
  });
}
const timer = setInterval(() => {
  if (!held) return;
  if (existsSync(join(directory, held.id + '.release'))) {
    forward(held.direction, held.line);
    settle('RELEASED_ORIGINAL_PACKET');
  } else if (Date.now() - held.started > 110_000) {
    process.stderr.write('OWNED_GIT_RPC_GATE_TIMEOUT\n');
    process.exitCode = 1;
    stop();
  }
}, 20);
incoming.on('close', stop);
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
child.on('error', () => { process.exitCode = 1; stop(); });
child.on('close', () => {
  settle('NATIVE_EXIT_WITHOUT_FORWARDING');
  clearInterval(timer);
  incoming.close();
  outgoing.close();
  correlation?.close();
  process.exit(process.exitCode || 0);
});

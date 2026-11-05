// Owned test launcher; protocol bytes and native command arguments pass through unchanged.
import { spawn } from 'node:child_process';
import { appendFileSync, realpathSync } from 'node:fs';
import { basename, join } from 'node:path';
import { observeNativeAuthCorrelation } from './native-auth-correlation.mjs';
import { observeNativeAuth } from './native-auth-diagnostics.mjs';

const [rootArgument, binary, ...args] = process.argv.slice(2);
const root = realpathSync(rootArgument);
if (process.env.MANAGEMENT_NATIVE_SESSION !== 'true' || !basename(root).startsWith('daswork-native-session-desktop-'))
  throw new Error('OWNED_NATIVE_AUTH_OBSERVER_REQUIRED');
const child = spawn(binary, ['app-server', ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
if (!Number.isSafeInteger(child.pid) || child.pid <= 1) throw new Error('OWNED_NATIVE_CHILD_UNAVAILABLE');
appendFileSync(join(root, 'native-pids'), child.pid + '\n', { mode: 0o600 });
const correlation =
  process.env.MANAGEMENT_NATIVE_AUTH_CORRELATION === 'true'
    ? observeNativeAuthCorrelation(process.stdin, child.stdout, root, child.pid)
    : undefined;
observeNativeAuth(child.stderr, root, child.pid, correlation?.authFailure);
process.stdin.pipe(child.stdin);
child.stdout.pipe(process.stdout);
child.stderr.pipe(process.stderr);
let closing = false;
function stop() {
  if (closing) return;
  closing = true;
  child.stdin.end();
  child.kill('SIGTERM');
  const force = setTimeout(() => {
    if (child.exitCode === null) child.kill('SIGKILL');
  }, 3000);
  force.unref();
}
process.stdin.on('end', stop);
process.stdin.on('error', stop);
child.stdin.on('error', stop);
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
child.on('error', () => {
  process.exitCode = 1;
  stop();
});
child.on('close', (code, signal) => {
  correlation?.close();
  process.exit(process.exitCode || code || (signal ? 1 : 0));
});

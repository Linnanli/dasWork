import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir, loadavg, cpus } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const out = fileURLToPath(new URL('../helper-mode-round1.json', import.meta.url));
await assert.rejects(readFile(out), { code: 'ENOENT' });
const desktopRequire = createRequire(join(root, 'desktop-app/package.json'));
const electron = desktopRequire('electron');
const helper = join(root, 'desktop-app/resources/enterprise-native/credential-helper.mjs');
const scratch = await mkdtemp(join(tmpdir(), 'daswork-helper-mode-'));
const report = { scope: 'original-electron-helper-without-credential-channel', paidSupplierCalls: 0,
  helperSha256: createHash('sha256').update(await readFile(helper)).digest('hex'),
  cpuCount: cpus().length, loadBefore: loadavg(), cases: [] };
const env = { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, HOME: scratch,
  USERPROFILE: scratch, LANG: 'en_US.UTF-8' };
async function run(nodeMode) {
  const started = performance.now();
  const child = spawn(electron, [helper, '--get'], { cwd: scratch,
    env: { ...env, ...(nodeMode ? { ELECTRON_RUN_AS_NODE: '1' } : {}) }, stdio: ['ignore', 'pipe', 'pipe'] });
  const record = { nodeMode, credentialChannelPresent: false, pid: child.pid,
    stdoutBytes: 0, stderrBytes: 0, timedOut: false, descendantPids: [] };
  child.stdout.on('data', bytes => { record.stdoutBytes += bytes.length; });
  child.stderr.on('data', bytes => { record.stderrBytes += bytes.length; });
  const timer = setTimeout(() => {
    record.timedOut = true;
    const rows = execFileSync('ps', ['-e', '-o', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n').map(line => line.trim().split(/\s+/).map(Number));
    const owned = new Set([child.pid]);
    for (let depth = 0; depth < 10; depth++) for (const [pid, ppid] of rows) if (owned.has(ppid)) owned.add(pid);
    record.descendantPids = [...owned].filter(pid => pid !== child.pid);
    for (const pid of [...owned].reverse()) try { process.kill(pid, 'SIGKILL'); } catch {}
  }, 3000);
  await new Promise(resolve => {
    child.once('error', error => { record.spawnErrorCode = error.code; clearTimeout(timer); resolve(); });
    child.once('close', (code, signal) => { clearTimeout(timer); record.exitCode = code; record.signal = signal; resolve(); });
  });
  record.elapsedMs = Math.round(performance.now() - started);
  report.cases.push(record);
}
try {
  await run(false);
  await run(true);
  report.status = report.cases[0].timedOut && !report.cases[1].timedOut && report.cases[1].exitCode === 1 ? 'MODE_DIFFERENCE_REPRODUCED' : 'MODE_DIFFERENCE_NOT_REPRODUCED';
} finally {
  report.loadAfter = loadavg();
  await writeFile(out, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  await rm(scratch, { recursive: true, force: true });
}
console.log(JSON.stringify(report));

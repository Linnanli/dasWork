import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Deployment } from './enterprise.js';

/** A real PG session holds a deterministic barrier; no production fault switch or secret material is involved. */
export async function holdDatabaseLock(deployment: Deployment, key: number) {
  if (!Number.isSafeInteger(key) || key < 1 || key > 2_147_483_647) throw new Error('Invalid test lock');
  const child = spawn(
    'docker',
    [
      'compose',
      '--env-file',
      '/dev/null',
      '--project-name',
      deployment.project,
      '-f',
      'testing/compose.yml',
      'exec',
      '-T',
      'postgres',
      'psql',
      '-X',
      '-q',
      '-At',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'enterprise_test',
      '-d',
      'enterprise_test'
    ],
    { cwd: fileURLToPath(new URL('../../..', import.meta.url)), env: deployment.env, stdio: ['pipe', 'pipe', 'pipe'] }
  );
  const closed = new Promise<number | null>(resolve => child.once('close', resolve));
  child.stderr.resume();
  try {
    await new Promise<void>((resolve, reject) => {
      let text = '';
      const timer = setTimeout(() => reject(new Error('Isolated PG barrier timed out')), 15_000);
      child.once('error', () => {
        clearTimeout(timer);
        reject(new Error('Isolated PG barrier unavailable'));
      });
      child.once('close', () => {
        clearTimeout(timer);
        reject(new Error('Isolated PG barrier closed early'));
      });
      child.stdout.on('data', chunk => {
        text += chunk.toString();
        if (text.includes('T06_BARRIER_READY')) {
          clearTimeout(timer);
          resolve();
        }
        if (text.length > 4096) {
          clearTimeout(timer);
          reject(new Error('Bounded PG barrier exceeded'));
        }
      });
      child.stdin.write(`select pg_advisory_lock(${key});\n\\echo T06_BARRIER_READY\n`);
    });
  } catch (failure) {
    child.stdin.end();
    child.kill('SIGTERM');
    throw failure;
  }
  let released = false;
  return async () => {
    if (released) return;
    released = true;
    child.stdin.end(`select pg_advisory_unlock(${key});\n\\q\n`);
    const timeout = setTimeout(() => child.kill('SIGTERM'), 10_000);
    try {
      if ((await closed) !== 0) throw new Error('Isolated PG barrier release failed');
    } finally {
      clearTimeout(timeout);
    }
  };
}

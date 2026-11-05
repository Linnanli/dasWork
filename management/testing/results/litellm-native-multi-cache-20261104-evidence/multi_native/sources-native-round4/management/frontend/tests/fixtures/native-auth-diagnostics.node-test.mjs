import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { finished } from 'node:stream/promises';
import test from 'node:test';
import { classifyNativeAuthFailure, observeNativeAuth } from './native-auth-diagnostics.mjs';

test('classifies only native auth failures and preserves the primary exit reason', () => {
  const prefix = 'ERROR Failed to resolve external auth: provider auth command `/private/helper` ';
  for (const [reason, classification, commandExitCode] of [
    ['timed out after 3000 ms', 'COMMAND_TIMEOUT', null],
    ['failed to start: secret details', 'COMMAND_START_FAILED', null],
    ['exited with status exit status: 1: Native credential unavailable; timed out after 999 ms', 'COMMAND_EXITED', 1],
    ['produced an empty token', 'COMMAND_EMPTY_TOKEN', null],
    ['wrote non-UTF-8 data to stdout', 'COMMAND_OUTPUT_INVALID', null],
    ['an unfamiliar failure', 'COMMAND_FAILURE_UNCLASSIFIED', null]
  ])
    assert.deepEqual(classifyNativeAuthFailure(prefix + reason), { classification, commandExitCode });
  assert.equal(classifyNativeAuthFailure('unrelated stderr with sk-sensitive-test-key'), null);
});

async function capture(write) {
  const root = await mkdtemp(join(tmpdir(), 'daswork-native-session-desktop-auth-observer-'));
  const previous = process.env.MANAGEMENT_NATIVE_SESSION;
  process.env.MANAGEMENT_NATIVE_SESSION = 'true';
  try {
    const stream = new PassThrough();
    observeNativeAuth(stream, root, process.pid);
    write(stream);
    stream.end();
    await finished(stream);
    const path = join(root, 'native-auth-observations.jsonl');
    const raw = await readFile(path, 'utf8');
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    return {
      raw,
      rows: raw
        .trim()
        .split('\n')
        .map(line => JSON.parse(line))
    };
  } finally {
    if (previous === undefined) delete process.env.MANAGEMENT_NATIVE_SESSION;
    else process.env.MANAGEMENT_NATIVE_SESSION = previous;
    await rm(root, { recursive: true, force: true });
  }
}

test('writes fixed metadata only across chunk boundaries and an unterminated final line', async () => {
  const { raw, rows } = await capture(stream => {
    stream.write('secret sk-sensitive-test-key\nFailed to resolve external ');
    stream.write(
      'auth: provider auth command `/private/secret` exited with status exit status: 1: sk-sensitive-test-key'
    );
  });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].classification, 'COMMAND_EXITED');
  assert.equal(rows[0].commandExitCode, 1);
  assert.equal(rows[1].kind, 'OBSERVER_CLOSED');
  assert.equal(rows[1].observedFailures, 1);
  assert.equal(rows[1].discardedLines, 0);
  assert.doesNotMatch(raw, /secret|sk-sensitive|private|provider auth command/);
});

test('bounds long lines and retained failures without retaining stderr', async () => {
  const { raw, rows } = await capture(stream => {
    stream.write('x'.repeat(20000));
    stream.write('\n');
    for (let i = 0; i < 66; i++) stream.write('Failed to resolve external auth: unknown secret\n');
  });
  assert.equal(rows.length, 65);
  assert.equal(rows.at(-1).observedFailures, 66);
  assert.equal(rows.at(-1).retainedFailures, 64);
  assert.equal(rows.at(-1).discardedLines, 1);
  assert.doesNotMatch(raw, /unknown secret|xxxxx/);
});

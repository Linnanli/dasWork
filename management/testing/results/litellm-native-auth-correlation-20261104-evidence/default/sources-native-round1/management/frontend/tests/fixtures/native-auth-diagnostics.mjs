// Test-only stderr observation. Never retain native stderr, command paths or credential output.
import { appendFileSync, realpathSync } from 'node:fs';
import { basename, join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';

export function classifyNativeAuthFailure(line) {
  // Exact log prefix of the pinned 0.158.0-alpha.2.1 binary; repository Rust sources can differ.
  const message = line.split('Failed to resolve external auth: ')[1];
  if (message === undefined) return null;
  const reason = /^provider auth command `[^`\r\n]*` (.*)/.exec(message)?.[1] ?? '';
  const classification = reason.startsWith('timed out after ')
    ? 'COMMAND_TIMEOUT'
    : reason.startsWith('failed to start:')
      ? 'COMMAND_START_FAILED'
      : reason.startsWith('exited with status ')
        ? 'COMMAND_EXITED'
        : reason.startsWith('produced an empty token')
          ? 'COMMAND_EMPTY_TOKEN'
          : reason.startsWith('wrote non-UTF-8 data to stdout')
            ? 'COMMAND_OUTPUT_INVALID'
            : 'COMMAND_FAILURE_UNCLASSIFIED';
  const exitCode =
    classification === 'COMMAND_EXITED'
      ? /^exited with status exit status: ([0-9]{1,3})(?:\D|$)/.exec(reason)?.[1]
      : undefined;
  return { classification, commandExitCode: exitCode === undefined ? null : Number(exitCode) };
}

export function observeNativeAuth(stream, rootArgument, nativePid, onFailure) {
  const root = realpathSync(rootArgument);
  if (
    process.env.MANAGEMENT_NATIVE_SESSION !== 'true' ||
    !basename(root).startsWith('daswork-native-session-desktop-') ||
    !Number.isSafeInteger(nativePid) ||
    nativePid <= 1
  )
    throw new Error('OWNED_NATIVE_AUTH_OBSERVER_REQUIRED');
  const path = join(root, 'native-auth-observations.jsonl');
  const started = performance.now();
  const decoder = new StringDecoder('utf8');
  let buffered = '',
    dropping = false,
    discardedLines = 0,
    observedFailures = 0,
    ended = false;
  const write = fields =>
    appendFileSync(
      path,
      JSON.stringify({
        schemaVersion: 1,
        nativePid,
        observedAt: new Date().toISOString(),
        elapsedMs: Math.round(performance.now() - started),
        ...fields
      }) + '\n',
      { mode: 0o600 }
    );
  const accept = line => {
    const failure = classifyNativeAuthFailure(line);
    if (failure && observedFailures++ < 64) {
      write({ kind: 'AUTH_FAILURE', ...failure });
      onFailure?.(failure);
    }
  };
  const consume = text => {
    for (const part of text.split(/(?<=\n)/)) {
      const complete = part.endsWith('\n');
      if (!dropping && buffered.length + part.length <= 16384) buffered += part;
      else {
        buffered = '';
        dropping = true;
      }
      if (complete) {
        if (dropping) discardedLines++;
        else accept(buffered);
        buffered = '';
        dropping = false;
      }
    }
  };
  const finish = () => {
    if (ended) return;
    ended = true;
    consume(decoder.end());
    if (dropping) discardedLines++;
    else if (buffered) accept(buffered);
    write({
      kind: 'OBSERVER_CLOSED',
      observedFailures,
      retainedFailures: Math.min(observedFailures, 64),
      discardedLines
    });
    buffered = '';
  };
  stream.on('data', chunk => consume(typeof chunk === 'string' ? chunk : decoder.write(chunk)));
  stream.once('end', finish);
  stream.once('close', finish);
}

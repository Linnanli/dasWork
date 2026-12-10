import type { ElectronApplication } from '@playwright/test';
export { _electron } from '@playwright/test';
export type { ElectronApplication } from '@playwright/test';

// Test-only Main observation. Never inspect credentials, headers, response bodies or arbitrary URLs.
export async function observeLogin(app: ElectronApplication, client: number, retain: (row: Record<string, unknown>) => void) {
  const marker = 'DASWORK_MIN_LOGIN_HTTP ';
  app.process().stdout?.on('data', (() => {
    let buffered = '';
    return (chunk: Buffer) => {
      buffered += chunk.toString('utf8');
      let boundary: number;
      while ((boundary = buffered.indexOf('\n')) >= 0) {
        const line = buffered.slice(0, boundary);
        buffered = buffered.slice(boundary + 1);
        if (!line.startsWith(marker)) continue;
        retain({ client, ...JSON.parse(line.slice(marker.length)) });
      }
    };
  })());
  await app.evaluate(() => {
    const original = globalThis.fetch.bind(globalThis);
    let sequence = 0;
    globalThis.fetch = async (...args) => {
      const target = args[0];
      const url = new URL(typeof target === 'string' ? target : target instanceof URL ? target.href : target.url);
      const path = url.pathname;
      if (!['/desktop/auth/login', '/desktop/auth/me', '/desktop/auth/logout', '/desktop/ai/session-key:deliver'].includes(path))
        return original(...args);
      const id = ++sequence;
      const started = Date.now();
      const emit = (phase: string, details: Record<string, unknown> = {}) => console.log('DASWORK_MIN_LOGIN_HTTP ' + JSON.stringify({
        id, path, phase, utc: new Date().toISOString(), elapsedMs: Date.now() - started, ...details
      }));
      emit('START');
      const signal = args[1]?.signal ?? (target instanceof Request ? target.signal : undefined);
      signal?.addEventListener('abort', () => emit('ABORT', {
        reasonName: signal.reason instanceof Error ? signal.reason.name : typeof signal.reason
      }), { once: true });
      try {
        const response = await original(...args);
        emit('HEADERS', { status: response.status });
        return response;
      } catch (error) {
        const value = error as Error & { code?: unknown; cause?: { name?: unknown; code?: unknown } };
        emit('FETCH_ERROR', {
          name: typeof value.name === 'string' ? value.name : null,
          causeName: typeof value.cause?.name === 'string' ? value.cause.name : null,
          causeCode: typeof value.cause?.code === 'string' ? value.cause.code : null
        });
        throw error;
      }
    };
  });
}

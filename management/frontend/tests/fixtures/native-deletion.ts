import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test as base } from './enterprise.js';
import { NativeManagementDeployment } from './native-management.js';

export class NativeDeletionDeployment extends NativeManagementDeployment {
  override compose(args: string[], input?: string, timeout?: number) {
    return super.compose(['-f', 'testing/compose.native-deletion.yml', ...args], input, timeout);
  }
  protected override async beforeBackendStart() {
    if (
      process.env.MANAGEMENT_NATIVE_DELETION !== 'true' ||
      process.env.MANAGEMENT_NATIVE_HEALTH !== 'true' ||
      process.env.MANAGEMENT_NATIVE_SESSION === 'true'
    )
      throw new Error('Independent owned native deletion fixture required');
    await mkdir(this.faultRoot(), { mode: 0o700 });
  }
  private faultRoot() {
    if (!this.tlsRoot || process.env.MANAGEMENT_NATIVE_DELETION !== 'true')
      throw new Error('Owned deletion fixture unavailable');
    return join(this.tlsRoot, 'deletion-faults');
  }
  async arm(kind: 'MODEL' | 'CREDENTIAL', mode: 'HOLD' | 'MASK_ACK') {
    const id = randomUUID();
    await writeFile(join(this.faultRoot(), kind.toLowerCase() + '-plan.json'), JSON.stringify({ id, mode }), {
      mode: 0o600
    });
    return id;
  }
  async release(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Owned deletion barrier identity required');
    await writeFile(join(this.faultRoot(), id + '-release'), '', { mode: 0o600 });
  }
  async events(): Promise<Record<string, any>[]> {
    return readFile(join(this.faultRoot(), 'events.jsonl'), 'utf8')
      .then(value =>
        value
          .trim()
          .split('\n')
          .filter(Boolean)
          .map(line => JSON.parse(line))
      )
      .catch(error => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
  }
  nativeSql(sql: string) {
    return this.compose(
      [
        'exec',
        '-T',
        'litellm-postgres',
        'psql',
        '-X',
        '-v',
        'ON_ERROR_STOP=1',
        '-U',
        'native_keys',
        '-d',
        'native_keys',
        '-At'
      ],
      sql
    );
  }
}

export const test = base.extend<{}, { deployment: NativeDeletionDeployment }>({
  deployment: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const deployment = new NativeDeletionDeployment();
      try {
        await deployment.start();
        await use(deployment);
      } finally {
        await deployment.stop();
      }
    },
    { scope: 'worker', timeout: 480_000 }
  ]
});
export { expect } from './enterprise.js';

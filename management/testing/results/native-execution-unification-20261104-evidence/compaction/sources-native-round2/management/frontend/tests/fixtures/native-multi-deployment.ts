import { randomUUID } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from './enterprise.js';
import { NativeSessionDeployment } from './native-session.js';

/** Independent EB03 test topology: two real Native workers, shared native PG/Redis, unchanged Java/Main path. */
export class NativeMultiDeployment extends NativeSessionDeployment {
  override compose(args: string[], input?: string, timeout?: number) {
    return super.compose(['-f', 'testing/compose.native-multi.yml', ...args], input, timeout);
  }
  private file(name: string) {
    if (!this.tlsRoot || process.env.MANAGEMENT_NATIVE_MULTI !== 'true')
      throw new Error('Explicit owned multi-Native fixture required');
    return join(this.tlsRoot, 'session-faults', name);
  }
  protected override async beforeBackendStart() {
    if (process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO !== 'MULTI_NATIVE')
      throw new Error('Independent multi-Native scenario required');
    const path = join(this.tlsRoot!, 'config.yaml');
    const config = await readFile(path, 'utf8');
    expect(config.split('  telemetry: false\n')).toHaveLength(2);
    await writeFile(
      path,
      config.replace('  telemetry: false\n', '  telemetry: false\n  enable_redis_auth_cache: true\n'),
      { mode: 0o600 }
    );
    await super.beforeBackendStart();
    await this.route('primary');
    await this.compose(['up', '--detach', '--wait', 'native-peer', 'native-multi-gateway'], undefined, 240_000);
    const env = this.env as NodeJS.ProcessEnv;
    const management = JSON.parse(env.TEST_NATIVE_MANAGEMENT_JSON!);
    const port = (await this.compose(['port', 'native-multi-gateway', '4000'])).split(':').at(-1);
    if (!port || !/^[0-9]+$/.test(port)) throw new Error('Owned multi-Native inference port required');
    management.enterprise.ai['native-credential']['inference-base-url'] = 'https://localhost:' + port + '/v1';
    env.TEST_NATIVE_MANAGEMENT_JSON = JSON.stringify(management);
  }
  async route(node: 'primary' | 'peer') {
    const plan = { id: randomUUID(), node };
    const temporary = this.file('native-multi-route.tmp');
    await writeFile(temporary, JSON.stringify(plan), { mode: 0o600 });
    await rename(temporary, this.file('native-multi-route.json'));
    return plan.id;
  }
  async events(name: 'gateway' | 'primary' | 'peer'): Promise<Record<string, any>[]> {
    const path = name === 'gateway' ? 'native-multi-gateway-events.jsonl' : name + '-cache-events.jsonl';
    const raw = await readFile(this.file(path), 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
    return raw.trim()
      ? raw
          .trim()
          .split('\n')
          .map(line => JSON.parse(line))
      : [];
  }
  async cacheState(node: 'primary' | 'peer') {
    return JSON.parse(await readFile(this.file(node + '-cache-state.json'), 'utf8'));
  }
  async topology() {
    const result: Record<string, unknown> = {};
    for (const service of ['native-management', 'native-peer', 'native-redis', 'native-multi-gateway']) {
      const id = await this.compose(['ps', '-q', service]);
      expect(id).toMatch(/^[a-f0-9]{64}$/);
      expect(await this.docker(['inspect', '--format', '{{index .Config.Labels "com.daswork.test-run"}}', id])).toBe(
        process.env.MANAGEMENT_TEST_RUN_ID
      );
      result[service] = JSON.parse(
        await this.docker([
          'inspect',
          '--format',
          '{"id":"{{.Id}}","image":"{{.Image}}","pid":{{.State.Pid}},"running":{{.State.Running}}}',
          id
        ])
      );
    }
    return result;
  }
  async redisFacts() {
    const raw = await this.compose([
      'exec',
      '-T',
      'native-redis',
      'sh',
      '-c',
      'export REDISCLI_AUTH="$REDIS_PASSWORD"; redis-cli INFO stats; redis-cli INFO clients; redis-cli INFO commandstats; redis-cli DBSIZE'
    ]);
    const lines = raw.trim().split(/\r?\n/);
    return {
      commandsProcessed: Number(lines.find(line => line.startsWith('total_commands_processed:'))?.split(':')[1]),
      connectedClients: Number(lines.find(line => line.startsWith('connected_clients:'))?.split(':')[1]),
      databaseSize: Number(lines.at(-1)),
      commandNames: lines.filter(line => line.startsWith('cmdstat_')).map(line => line.split(':')[0])
    };
  }
}

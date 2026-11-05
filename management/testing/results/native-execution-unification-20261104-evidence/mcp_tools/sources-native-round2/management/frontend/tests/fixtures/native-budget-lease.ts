import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test as base, expect } from './enterprise.js';
import { NativeSessionDeployment } from './native-session.js';

type JavaService = 'backend' | 'backend-peer';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export class NativeBudgetLeaseDeployment extends NativeSessionDeployment {
  override compose(args: string[], input?: string, timeout?: number) {
    return super.compose(['-f', 'testing/compose.native-budget-lease.yml', ...args], input, timeout);
  }
  private leaseFile(name: string) {
    if (
      !this.tlsRoot ||
      process.env.MANAGEMENT_NATIVE_BUDGET_LEASE !== 'true' ||
      process.env.MANAGEMENT_NATIVE_BUDGET_RECOVERY !== 'true'
    )
      throw new Error('Explicit owned budget worker lease fixture required');
    return join(this.tlsRoot, 'session-faults', name);
  }
  async armLease(nativeId: string, phase: 'BEFORE_COMMIT' | 'AFTER_COMMIT') {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(nativeId)) throw new Error('Invalid owned native budget subject');
    const id = randomUUID();
    await writeFile(this.leaseFile('budget-lease-plan.json'), JSON.stringify({ id, nativeId, phase }), { mode: 0o600 });
    return id;
  }
  async releaseLease(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid owned lease barrier');
    await writeFile(this.leaseFile(id + '-release'), '', { mode: 0o600 });
  }
  async leaseEvents(): Promise<Record<string, any>[]> {
    const raw = await readFile(this.leaseFile('budget-lease-events.jsonl'), 'utf8').catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return '';
        throw error;
      }
    );
    return raw.trim()
      ? raw
          .trim()
          .split('\n')
          .map(line => JSON.parse(line))
      : [];
  }
  async javaContainer(service: JavaService) {
    const id = await this.compose(['ps', '-a', '-q', service]);
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Exact owned Java container required');
    expect(await this.docker(['inspect', '--format', '{{index .Config.Labels "com.daswork.test-run"}}', id])).toBe(
      process.env.MANAGEMENT_TEST_RUN_ID
    );
    expect(
      await this.docker(['inspect', '--format', '{{index .Config.Labels "com.docker.compose.service"}}', id])
    ).toBe(service);
    return id;
  }
  async javaState(service: JavaService) {
    const id = await this.javaContainer(service);
    const value = JSON.parse(await this.docker(['inspect', '--format', '{{json .State}}', id]));
    return {
      containerId: id,
      running: value.Running as boolean,
      paused: value.Paused as boolean,
      pid: value.Pid as number,
      startedAt: value.StartedAt as string
    };
  }
  async pauseJava(service: JavaService) {
    const before = await this.javaState(service);
    expect(before.running && !before.paused).toBe(true);
    await this.docker(['pause', before.containerId]);
    expect((await this.javaState(service)).paused).toBe(true);
    return before;
  }
  async resumeJava(service: JavaService) {
    const before = await this.javaState(service);
    expect(before.paused).toBe(true);
    await this.docker(['unpause', before.containerId]);
    expect((await this.javaState(service)).paused).toBe(false);
  }
  async killOriginal() {
    const before = await this.javaState('backend');
    expect(before.running && !before.paused).toBe(true);
    await this.docker(['kill', '--signal', 'SIGKILL', before.containerId]);
    expect((await this.javaState('backend')).running).toBe(false);
    return before;
  }
  private async waitJava(url: string) {
    await expect
      .poll(
        async () => {
          try {
            return (await fetch(url + '/enterprise/setup/status', { signal: AbortSignal.timeout(3000) })).status;
          } catch {
            return 0;
          }
        },
        { timeout: 120_000 }
      )
      .toBe(200);
  }
  async startOriginal() {
    const before = await this.javaState('backend');
    expect(before.running).toBe(false);
    const loopbackPortBefore = new URL(this.backendURL).port;
    await this.docker(['start', before.containerId]);
    this.backendURL = 'http://' + (await this.compose(['port', 'backend', '8080']));
    await this.waitJava(this.backendURL);
    return {
      ...(await this.javaState('backend')),
      loopbackPortBefore,
      loopbackPortAfter: new URL(this.backendURL).port
    };
  }
  async startPeer() {
    await this.compose(['up', '--detach', '--build', '--no-deps', 'backend-peer'], undefined, 240_000);
    const peerURL = 'http://' + (await this.compose(['port', 'backend-peer', '8080']));
    await this.waitJava(peerURL);
    const original = await this.javaContainer('backend');
    const peer = await this.javaContainer('backend-peer');
    expect(peer).not.toBe(original);
    const jar = async (id: string) => (await this.docker(['exec', id, 'sha256sum', '/app/app.jar'])).split(/\s/)[0];
    const envHash = async (id: string) =>
      digest(
        JSON.stringify(
          (JSON.parse(await this.docker(['inspect', '--format', '{{json .Config.Env}}', id])) as string[]).sort()
        )
      );
    const jarSha256 = await jar(original);
    expect(await jar(peer)).toBe(jarSha256);
    const environmentSha256 = await envHash(original);
    expect(await envHash(peer)).toBe(environmentSha256);
    return {
      original: await this.javaState('backend'),
      peer: await this.javaState('backend-peer'),
      jarSha256,
      environmentSha256
    };
  }
  async routeTo(service: JavaService) {
    await this.javaContainer(service);
    const config = await readFile(new URL('../../nginx.conf', import.meta.url), 'utf8');
    expect(config.split('proxy_pass http://backend:8080/;')).toHaveLength(2);
    await this.compose(
      ['exec', '-T', 'frontend', 'sh', '-c', 'cat > /etc/nginx/conf.d/default.conf'],
      config.replace('proxy_pass http://backend:8080/;', 'proxy_pass http://' + service + ':8080/;')
    );
    await this.compose(['exec', '-T', 'frontend', 'nginx', '-t']);
    await this.compose(['exec', '-T', 'frontend', 'nginx', '-s', 'reload']);
    await this.waitReady();
  }
  override async stop() {
    if (!this.baseURL) return super.stop();
    try {
      for (const service of ['backend', 'backend-peer'] as const) {
        const id = await this.compose(['ps', '-a', '-q', service]);
        if (id && JSON.parse(await this.docker(['inspect', '--format', '{{json .State.Paused}}', id])))
          await this.resumeJava(service);
      }
    } finally {
      await super.stop();
    }
  }
}

export const test = base.extend<{}, { deployment: NativeBudgetLeaseDeployment }>({
  deployment: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const deployment = new NativeBudgetLeaseDeployment();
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
export { expect };

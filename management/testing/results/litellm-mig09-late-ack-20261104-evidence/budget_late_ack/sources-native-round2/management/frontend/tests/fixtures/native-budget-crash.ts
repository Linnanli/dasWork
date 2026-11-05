import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test as base, expect } from './enterprise.js';
import { NativeSessionDeployment } from './native-session.js';

export class NativeBudgetCrashDeployment extends NativeSessionDeployment {
  override compose(args: string[], input?: string, timeout?: number) {
    return super.compose(['-f', 'testing/compose.native-budget-crash.yml', ...args], input, timeout);
  }
  private crashFile(name: string) {
    if (
      !this.tlsRoot ||
      process.env.MANAGEMENT_NATIVE_BUDGET_CRASH !== 'true' ||
      process.env.MANAGEMENT_NATIVE_BUDGET_RECOVERY !== 'true'
    )
      throw new Error('Explicit owned native budget crash fixture required');
    return join(this.tlsRoot, 'session-faults', name);
  }
  async armBudgetCrash(nativeId: string, phase: 'BEFORE_NATIVE' | 'AFTER_NATIVE') {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(nativeId)) throw new Error('Invalid owned native budget subject');
    const id = randomUUID();
    await writeFile(this.crashFile('budget-crash-plan.json'), JSON.stringify({ id, nativeId, phase }), { mode: 0o600 });
    return id;
  }
  async budgetCrashEvents(): Promise<Record<string, any>[]> {
    const raw = await readFile(this.crashFile('budget-crash-events.jsonl'), 'utf8').catch(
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
  async nativeContainer() {
    const id = await this.compose(['ps', '-a', '-q', 'native-management']);
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Exact owned native container required');
    expect(await this.docker(['inspect', '--format', '{{index .Config.Labels "com.daswork.test-run"}}', id])).toBe(
      process.env.MANAGEMENT_TEST_RUN_ID
    );
    return id;
  }
  async nativeProcess() {
    const id = await this.nativeContainer();
    const state = JSON.parse(await this.docker(['inspect', '--format', '{{json .State}}', id]));
    return {
      containerId: id,
      running: state.Running as boolean,
      pid: state.Pid as number,
      startedAt: state.StartedAt as string,
      health: state.Health?.Status as string | undefined
    };
  }
  async killOwnedNative() {
    const before = await this.nativeProcess();
    expect(before.running).toBe(true);
    await this.compose(['kill', '-s', 'SIGKILL', 'native-management']);
    await expect.poll(async () => (await this.nativeProcess()).running).toBe(false);
    return before;
  }
  async restartOwnedNative() {
    await this.compose(['up', '--detach', 'native-management'], undefined, 240_000);
    await expect
      .poll(async () => (await this.nativeProcess()).health, { timeout: 180_000, intervals: [1000, 2000] })
      .toBe('healthy');
    return this.nativeProcess();
  }
}

export const test = base.extend<{}, { deployment: NativeBudgetCrashDeployment }>({
  deployment: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const deployment = new NativeBudgetCrashDeployment();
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

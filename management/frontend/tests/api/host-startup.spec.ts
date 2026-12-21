import { test, expect } from '@playwright/test';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Enterprise, password } from '../fixtures/enterprise.js';
import { NativeManagementDeployment } from '../fixtures/native-management.js';

const run = promisify(execFile);
const launcher = fileURLToPath(new URL('../../../verification/run-enterprise-host.py', import.meta.url));
async function unusedPort() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing isolated host port');
  await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
  return String(address.port);
}

test('真实宿主启动器加载独立命令密钥，连接隔离 PG/Redis 并保留原回执', async () => {
  test.setTimeout(600_000);
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'daswork-host-test-')));
  const override = join(directory, 'ports.yml');
  class HostDeployment extends NativeManagementDeployment {
    override compose(args: string[], input?: string, timeout?: number) {
      return super.compose(['-f', override, ...args], input, timeout);
    }
  }
  const deployment = new HostDeployment();
  const envFile = join(directory, 'private.env');
  const logFile = join(directory, 'backend.log');
  let pid: number | undefined;
  try {
    await writeFile(
      override,
      `services:
  postgres:
    ports: ['127.0.0.1::5432']
  redis:
    ports: ['127.0.0.1::6379']
  delivery-redis:
    ports: ['127.0.0.1::6379']
networks:
  enterprise-data:
    internal: false
`,
      { mode: 0o600 }
    );
    await deployment.start();
    await deployment.reset();
    const admin = await new Enterprise(deployment).initialize();
    const commandId = randomUUID();
    const input = { commandId, reason: '宿主接线验收', name: '宿主部门', code: 'HOST_ACCEPTANCE' };
    const department = await admin.post('/enterprise/departments', input);
    await deployment.compose(['stop', 'frontend', 'backend']);
    const servicePort = async (service: string, internal: string) =>
      (await deployment.compose(['port', service, internal])).split(':').at(-1)!;
    const values = {
      ENTERPRISE_POSTGRES_PORT: await servicePort('postgres', '5432'),
      ENTERPRISE_REDIS_PORT: await servicePort('redis', '6379'),
      ENTERPRISE_DELIVERY_REDIS_PORT: await servicePort('delivery-redis', '6379'),
      ENTERPRISE_BACKEND_PORT: await unusedPort(),
      ENTERPRISE_POSTGRES_DB: 'enterprise_test',
      ENTERPRISE_POSTGRES_USER: 'enterprise_test',
      ENTERPRISE_POSTGRES_PASSWORD: deployment.env.TEST_SERVICE_PASSWORD,
      ENTERPRISE_REDIS_PASSWORD: deployment.env.TEST_SERVICE_PASSWORD,
      ENTERPRISE_DELIVERY_REDIS_PASSWORD: deployment.env.TEST_SERVICE_PASSWORD,
      ENTERPRISE_DELIVERY_KEY: deployment.env.TEST_DELIVERY_KEY,
      ENTERPRISE_JWT_SECRET: deployment.env.TEST_JWT_SECRET,
      ENTERPRISE_COMMAND_KEY_ID: deployment.env.TEST_COMMAND_KEY_ID,
      ENTERPRISE_COMMAND_KEYS: deployment.env.TEST_COMMAND_KEYS,
      ENTERPRISE_AI_SETTLEMENT_CURRENCY: 'USD'
    };
    await writeFile(
      envFile,
      Object.entries(values)
        .map(([key, value]) => `${key}=${value}`)
        .join('\n') + '\n',
      { mode: 0o600 }
    );
    const launchArguments = [launcher, '--env-file', envFile, '--log-file', logFile, '--acceptance'];
    const checked = JSON.parse((await run('python3', [...launchArguments, '--check'])).stdout);
    expect(checked.checked).toBe(true);
    expect(checked.profiles).toBe('management,enterprise');
    const started = JSON.parse((await run('python3', [...launchArguments, '--detach'])).stdout);
    expect(Number.isInteger(started.pid) && started.pid > 1).toBe(true);
    pid = started.pid;
    const origin = `http://127.0.0.1:${values.ENTERPRISE_BACKEND_PORT}`;
    await expect
      .poll(
        async () => {
          try {
            return (await fetch(origin + '/enterprise/setup/status', { signal: AbortSignal.timeout(3000) })).status;
          } catch {
            return 0;
          }
        },
        { timeout: 120_000 }
      )
      .toBe(200);
    let token = '';
    const api = async (method: string, path: string, body?: object, status = 200, code = 200) => {
      const response = await fetch(origin + '/enterprise' + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          clientid: 'enterprise-web',
          ...(token ? { Authorization: 'Bearer ' + token } : {})
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30_000)
      });
      const result = await response.json();
      expect(response.status, `${method} ${path}: ${result.errorCode ?? result.code}`).toBe(status);
      expect(result.code).toBe(code);
      return result.data;
    };
    token = (await api('POST', '/auth/login', { login: 'test.admin', password })).token;
    // The disconnected host can replay a completed command but cannot accept new departments.
    await api('POST', '/departments', { ...input, commandId: randomUUID(), code: 'HOST_OFFLINE' }, 503, 503);
    expect(await deployment.sql("select count(*) from sys_dept where dept_code='HOST_OFFLINE'")).toBe('0');
    expect(await api('POST', '/departments', input)).toEqual(department);
    expect((await api('GET', '/commands/' + commandId)).result).toEqual(department);
    expect(await deployment.sql("select count(*) from sys_dept where dept_code='HOST_ACCEPTANCE'")).toBe('1');
    const stamp = await deployment.sql(
      `select command_hash_key_id from enterprise_command where command_id='${commandId}'`
    );
    expect(stamp).toBe(deployment.env.TEST_COMMAND_KEY_ID);
    expect((await api('GET', '/ai/capabilities')).readiness.credentialReady).toBe(false);
    await api('POST', '/ai/providers', {}, 404, 404);
    const log = await readFile(logFile, 'utf8');
    expect(
      [
        password,
        ...Object.values(values).filter(
          value => value === deployment.env.TEST_SERVICE_PASSWORD || value.includes(deployment.env.TEST_JWT_SECRET)
        )
      ].some(value => log.includes(value))
    ).toBe(false);
    expect(await deployment.sql('select count(*) from enterprise_ai_native_provider_credential')).toBe('0');
  } finally {
    if (pid) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        /* Only the process started by this test is addressed. */
      }
      await expect
        .poll(
          () => {
            try {
              process.kill(pid!, 0);
              return true;
            } catch {
              return false;
            }
          },
          { timeout: 30_000 }
        )
        .toBe(false);
    }
    await deployment.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

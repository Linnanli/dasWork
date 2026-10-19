import { test, expect } from '@playwright/test';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Deployment, password } from '../fixtures/enterprise.js';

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

test('真实宿主启动器加载独立命令和凭据密钥，连接隔离 PG/Redis 并保留原回执', async () => {
  test.setTimeout(300_000);
  const deployment = new Deployment();
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'daswork-host-test-')));
  const override = join(directory, 'ports.yml');
  const envFile = join(directory, 'private.env');
  const logFile = join(directory, 'backend.log');
  const secretRoot = join(directory, 'provider-secrets');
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
`,
      { mode: 0o600 }
    );
    await deployment.compose(['-f', override, 'up', '--detach', '--wait', 'postgres', 'redis', 'delivery-redis']);
    const servicePort = async (service: string, internal: string) =>
      (await deployment.compose(['-f', override, 'port', service, internal])).split(':').at(-1)!;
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
      ENTERPRISE_AI_ALLOWED_PROVIDER_HOSTS: 'api.provider.test',
      ENTERPRISE_AI_SETTLEMENT_CURRENCY: 'USD',
      ENTERPRISE_AI_SECRET_ROOT: secretRoot,
      ENTERPRISE_AI_SECRET_ENCRYPTION_KEY_ID: 'test-secret-encryption-v1',
      ENTERPRISE_AI_SECRET_ENCRYPTION_KEYS: deployment.env.TEST_SECRET_ENCRYPTION_KEYS,
      ENTERPRISE_AI_SECRET_FINGERPRINT_KEY_ID: deployment.env.TEST_SECRET_FINGERPRINT_KEY_ID,
      ENTERPRISE_AI_SECRET_FINGERPRINT_KEYS: deployment.env.TEST_SECRET_FINGERPRINT_KEYS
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
    const api = async (method: string, path: string, body?: object, status = 200) => {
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
      return result.data;
    };
    await api('POST', '/setup', {
      enterpriseName: '宿主验收企业',
      login: 'host.admin',
      name: '宿主管理员',
      password,
      confirmPassword: password,
      commandId: randomUUID()
    });
    token = (await api('POST', '/auth/login', { login: 'host.admin', password })).token;
    expect((await api('GET', '/ai/capabilities')).readiness.credentialReady).toBe(true);
    const commandId = randomUUID();
    const input = {
      commandId,
      reason: '宿主接线验收',
      name: '宿主 Provider',
      protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
      endpoint: 'https://api.provider.test/v1'
    };
    const provider = await api('POST', '/ai/providers', input);
    expect(await api('POST', '/ai/providers', input)).toEqual(provider);
    expect((await api('GET', '/commands/' + commandId)).result).toEqual(provider);
    const stamp = await deployment.sql(
      `select command_hash_key_id from enterprise_command where command_id='${commandId}'`
    );
    expect(stamp).toBe(deployment.env.TEST_COMMAND_KEY_ID);
    const secret = '  宿主凭据 ' + randomUUID() + '  ';
    const preview = await api('POST', '/ai/impacts:preview', {
      targetId: provider.id,
      expectedVersion: provider.version,
      action: 'CREDENTIAL_REPLACE',
      proposed: { fields: [{ name: 'apiKey', action: 'REPLACE' }] }
    });
    const accepted = await api(
      'POST',
      `/ai/providers/${provider.id}/credentials:replace`,
      {
        commandId: randomUUID(),
        expectedVersion: provider.version,
        reason: '验证独立卷接线',
        previewId: preview.previewId,
        fields: [{ field: 'apiKey', action: 'REPLACE', value: secret }]
      },
      202
    );
    await expect
      .poll(async () => (await api('GET', '/ai/operations/' + accepted.operationId)).state, { timeout: 30_000 })
      .toBe('SUCCEEDED');
    const log = await readFile(logFile, 'utf8');
    expect(
      [
        secret,
        password,
        ...Object.values(values).filter(
          value => value === deployment.env.TEST_SERVICE_PASSWORD || value.includes(deployment.env.TEST_JWT_SECRET)
        )
      ].some(value => log.includes(value))
    ).toBe(false);
    expect(await deployment.sql('select count(*) from enterprise_ai_secret_volume')).toBe('1');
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

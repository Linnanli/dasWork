import { execFile } from 'node:child_process';
import { X509Certificate, createHash } from 'node:crypto';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { test as base, execute, expect } from './enterprise.js';
import { NativeManagementDeployment } from './native-management.js';

const run = promisify(execFile);

/** Reuses native TLS/source verification and owned cleanup. No admission, permission or budget adapter is mocked. */
export class NativeSessionDeployment extends NativeManagementDeployment {
  override compose(args: string[], input?: string, timeout?: number) {
    return execute(
      [
        'compose',
        '--env-file',
        '/dev/null',
        '--project-name',
        this.project,
        '-f',
        'testing/compose.yml',
        '-f',
        'testing/compose.native-management.yml',
        '-f',
        'testing/compose.native-health.yml',
        '-f',
        'testing/compose.native-session.yml',
        ...args
      ],
      this.env,
      input,
      timeout
    );
  }
  override async start() {
    if (process.env.MANAGEMENT_NATIVE_SESSION !== 'true' || process.env.MANAGEMENT_NATIVE_HEALTH !== 'true')
      throw new Error('Explicit native session and health fixture opt-in required');
    await super.start();
  }
  protected override async beforeBackendStart() {
    if (!this.tlsRoot) throw new Error('Native TLS fixture unavailable');
    const env = this.env as NodeJS.ProcessEnv;
    const config = JSON.parse(env.TEST_NATIVE_MANAGEMENT_JSON!);
    const tlsPassword = env.TEST_NATIVE_TLS_PASSWORD!;
    await run(
      'openssl',
      [
        'pkcs12',
        '-export',
        '-in',
        'server.crt',
        '-inkey',
        'server.key',
        '-out',
        'server.p12',
        '-name',
        'gateway',
        '-passout',
        'env:TEST_NATIVE_TLS_PASSWORD'
      ],
      { cwd: this.tlsRoot, env, timeout: 30_000 }
    );
    await chmod(join(this.tlsRoot, 'server.p12'), 0o600);
    const certificate = new X509Certificate(await readFile(join(this.tlsRoot, 'worker.crt')));
    const clientPin = certificate.fingerprint256.replaceAll(':', '').toLowerCase();
    await this.compose(['up', '--detach', 'native-management'], undefined, 240_000);
    const port = (await this.compose(['port', 'native-management', '4000'])).split(':').at(-1);
    if (!port || !/^[0-9]+$/.test(port)) throw new Error('Owned native inference port unavailable');
    config.enterprise.ai.gateway = {
      enabled: true,
      'service-identities': 'session-chain:session-gateway:' + clientPin,
      tls: {
        host: '0.0.0.0',
        port: 9443,
        'key-store': '/test-native/server.p12',
        'key-store-password': tlsPassword,
        'trust-store': '/test-native/trust.p12',
        'trust-store-password': tlsPassword
      }
    };
    config.enterprise.ai['native-credential'] = {
      ...config.enterprise.ai['native-management'],
      enabled: true,
      'gateway-service-id': 'session-chain',
      'request-admission-profile': 'LITELLM_SESSION_ADMISSION_V1',
      'inference-base-url': 'https://localhost:' + port + '/v1',
      delivery: {
        'redis-address': 'redis://delivery-redis:6379',
        'redis-password': env.TEST_SERVICE_PASSWORD,
        'redis-database': 1,
        'encryption-key': env.TEST_DELIVERY_KEY
      }
    };
    env.TEST_NATIVE_MANAGEMENT_JSON = JSON.stringify(config);
  }
  /** Deployment review fixture only. It is never presented as real supplier currency or fee evidence. */
  async pinSyntheticCurrentPrice(entry: Record<string, unknown>) {
    if (!this.tlsRoot) throw new Error('Owned TLS fixture unavailable');
    const enterpriseId = await this.sql(
      'select public_id::text from enterprise_ai_desktop_identity where instance_id=1'
    );
    const raw = JSON.stringify({
      schemaVersion: 2,
      kind: 'DASWORK_NATIVE_CNY_PRICE_SOURCE_V2',
      enterpriseId,
      revision: 'explicit-synthetic-session-chain',
      issuedAt: new Date(Date.now() - 60_000).toISOString(),
      validUntil: new Date(Date.now() + 3_600_000).toISOString(),
      prices: [],
      currentPrices: [entry]
    });
    await writeFile(join(this.tlsRoot, 'cny-review.json'), raw, { mode: 0o600 });
    const env = this.env as NodeJS.ProcessEnv;
    const config = JSON.parse(env.TEST_NATIVE_MANAGEMENT_JSON!);
    config.enterprise.ai['native-cny-price'] = {
      'source-path': '/test-native/cny-review.json',
      'source-sha256': createHash('sha256').update(raw).digest('hex')
    };
    env.TEST_NATIVE_MANAGEMENT_JSON = JSON.stringify(config);
    await this.restartBackend();
    await this.waitReady();
  }
  nativeSql(statement: string) {
    return this.compose(
      [
        'exec',
        '-T',
        'native-postgres',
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
      statement
    );
  }
}

export const test = base.extend<{}, { deployment: NativeSessionDeployment }>({
  deployment: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const deployment = new NativeSessionDeployment();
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

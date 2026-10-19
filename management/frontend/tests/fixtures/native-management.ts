import { execFile } from 'node:child_process';
import { X509Certificate, randomBytes } from 'node:crypto';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { test as base, Deployment, execute, expect } from './enterprise.js';

const run = promisify(execFile);

/** One isolated positive browser chain, real pinned TLS/runtime and separate native DB; no transport fixtures. */
class NativeManagementDeployment extends Deployment {
  private tlsRoot?: string;
  private configured = false;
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
        ...args
      ],
      this.env,
      input,
      timeout
    );
  }
  private async certificateCommand(command: string, args: string[]) {
    try {
      await run(command, args, { cwd: this.tlsRoot, env: this.env, timeout: 30_000, maxBuffer: 1024 * 1024 });
    } catch {
      throw new Error('Cannot create isolated native browser TLS certificates; OpenSSL and Java keytool are required');
    }
  }
  override async start() {
    const imageId = process.env.MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID;
    if (!imageId || !/^sha256:[a-f0-9]{64}$/.test(imageId))
      throw new Error('Explicit immutable native runtime image identity is required');
    this.tlsRoot = await mkdtemp(join(tmpdir(), 'daswork-native-browser-'));
    await chmod(this.tlsRoot, 0o700);
    const tlsPassword = randomBytes(32).toString('hex'),
      master = 'sk-' + randomBytes(32).toString('hex');
    const nativeImage = process.env.MANAGEMENT_NATIVE_IMAGE ?? 'daswork/litellm-native-runtime:246c0e12-cost-replay-v1';
    Object.assign(this.env, {
      TEST_NATIVE_TLS_ROOT: this.tlsRoot,
      TEST_NATIVE_TLS_PASSWORD: tlsPassword,
      TEST_NATIVE_MASTER_KEY: master,
      TEST_NATIVE_SALT_KEY: randomBytes(32).toString('hex'),
      TEST_NATIVE_IMAGE: nativeImage
    });
    expect(await this.docker(['image', 'inspect', '--format', '{{.Id}}', nativeImage])).toBe(imageId);
    await this.certificateCommand('openssl', [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      'ca.key',
      '-out',
      'ca.crt',
      '-subj',
      '/CN=Native Browser Test CA',
      '-days',
      '2',
      '-addext',
      'basicConstraints=critical,CA:TRUE',
      '-addext',
      'keyUsage=critical,keyCertSign,cRLSign'
    ]);
    await this.certificateCommand('openssl', [
      'req',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      'server.key',
      '-out',
      'server.csr',
      '-subj',
      '/CN=native-management'
    ]);
    await writeFile(
      join(this.tlsRoot, 'server.ext'),
      'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,DNS:native-management\n',
      { mode: 0o600 }
    );
    await this.certificateCommand('openssl', [
      'x509',
      '-req',
      '-in',
      'server.csr',
      '-CA',
      'ca.crt',
      '-CAkey',
      'ca.key',
      '-CAcreateserial',
      '-out',
      'server.crt',
      '-days',
      '1',
      '-extfile',
      'server.ext'
    ]);
    await this.certificateCommand('keytool', [
      '-importcert',
      '-noprompt',
      '-alias',
      'ca',
      '-file',
      'ca.crt',
      '-keystore',
      'trust.p12',
      '-storetype',
      'PKCS12',
      '-storepass:env',
      'TEST_NATIVE_TLS_PASSWORD'
    ]);
    await chmod(join(this.tlsRoot, 'server.key'), 0o600);
    await chmod(join(this.tlsRoot, 'ca.key'), 0o600);
    await chmod(join(this.tlsRoot, 'trust.p12'), 0o600);
    const pin = new X509Certificate(await readFile(join(this.tlsRoot, 'server.crt'))).fingerprint256
      .replaceAll(':', '')
      .toLowerCase();
    Object.assign(this.env, {
      TEST_NATIVE_MANAGEMENT_JSON: JSON.stringify({
        enterprise: {
          ai: {
            'native-management': {
              enabled: true,
              'admin-origin': 'https://native-management:4000',
              'admin-certificate-sha256': pin,
              'admin-trust-store': '/test-native/trust.p12',
              'admin-trust-store-password': tlsPassword,
              'admin-master-key': master
            }
          },
          'native-secret-content': {
            'current-key-id': 'browser-native-content',
            keys: 'browser-native-content:' + randomBytes(32).toString('base64')
          }
        }
      })
    });
    await writeFile(
      join(this.tlsRoot, 'config.yaml'),
      `model_list: []
general_settings:
  master_key: os.environ/LITELLM_MASTER_KEY
  background_health_checks: false
  apply_user_budget_to_team_keys: true
  fail_closed_budget_enforcement: true
  disable_budget_reservation: false
  disable_reset_budget: false
litellm_settings:
  num_retries: 0
  telemetry: false
  timezone: Asia/Shanghai
  budget_reset_time: "00:00"
`,
      { mode: 0o600 }
    );
    this.configured = true;
    await super.start();
    const id = await this.compose(['ps', '-q', 'native-management']);
    expect(await this.docker(['container', 'inspect', '--format', '{{.Image}}', id])).toBe(imageId);
    const verified = JSON.parse(
      await this.compose(['exec', '-T', 'native-management', 'python', '/app/daswork/verify-runtime.py'])
    );
    expect(verified.status).toBe('PASS');
    expect(verified.installedDistributionCount).toBe(200);
    expect(verified.sourceCommit).toBe('246c0e126b6ef09654af058a9f0cb966ad78c18d');
    expect(verified.packages.litellm).toBe('1.106.0');
    expect(verified.packages['litellm-enterprise']).toBe('0.1.76');
  }
  override async reset() {
    await super.reset();
    // A fresh native DB is required; never silently reuse a previous test's credentials or mappings.
    expect(
      await this.compose(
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
        'select count(*) from "LiteLLM_CredentialsTable"; select count(*) from "LiteLLM_ProxyModelTable";'
      )
    ).toBe('0\n0');
  }
  override async stop() {
    try {
      if (this.configured) await super.stop();
    } finally {
      if (this.tlsRoot) await rm(this.tlsRoot, { recursive: true, force: true });
    }
  }
}

export const test = base.extend({
  deployment: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const deployment = new NativeManagementDeployment();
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

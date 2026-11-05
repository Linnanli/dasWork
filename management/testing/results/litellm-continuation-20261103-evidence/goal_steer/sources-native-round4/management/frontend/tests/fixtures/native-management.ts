import { execFile } from 'node:child_process';
import { X509Certificate, createHash, randomBytes } from 'node:crypto';
import { chmod, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { test as base, Deployment, execute, expect } from './enterprise.js';
import { calendarEnabled } from './native-calendar-clock.js';

const run = promisify(execFile);

/** One isolated positive browser chain, real pinned TLS/runtime and separate native DB; no transport fixtures. */
export class NativeManagementDeployment extends Deployment {
  protected tlsRoot?: string;
  protected openssl =
    process.env.DASWORK_TEST_OPENSSL_BIN?.trim() || process.env.MANAGEMENT_TEST_OPENSSL_BIN?.trim() || 'openssl';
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
        ...(process.env.MANAGEMENT_NATIVE_HEALTH === 'true' ? ['-f', 'testing/compose.native-health.yml'] : []),
        ...args
      ],
      this.env,
      input,
      timeout
    );
  }
  private async certificateCommand(command: string, args: string[]) {
    try {
      await run(command === 'openssl' ? this.openssl : command, args, {
        cwd: this.tlsRoot,
        env: this.env,
        timeout: 30_000,
        maxBuffer: 1024 * 1024
      });
    } catch {
      throw new Error('Cannot create isolated native browser TLS certificates; OpenSSL and Java keytool are required');
    }
  }
  override async start() {
    const imageId = process.env.MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID;
    if (!imageId || !/^sha256:[a-f0-9]{64}$/.test(imageId))
      throw new Error('Explicit immutable native runtime image identity is required');
    const { stdout: opensslVersion } = await run(this.openssl, ['version'], {
      env: this.env,
      timeout: 10_000
    });
    if (!opensslVersion.startsWith('OpenSSL 3.'))
      throw new Error('Isolated native TLS requires OpenSSL 3; set DASWORK_TEST_OPENSSL_BIN to its executable');
    console.log(
      'NATIVE_TEST_TLS ' +
        JSON.stringify({
          opensslVersion: opensslVersion.trim(),
          strictVerification: true
        })
    );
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
      calendarEnabled() ? '90' : '2',
      '-addext',
      'basicConstraints=critical,CA:TRUE',
      '-addext',
      'keyUsage=critical,keyCertSign,cRLSign',
      '-addext',
      'subjectKeyIdentifier=hash'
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
      'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid:always\nsubjectAltName=DNS:localhost,DNS:native-management,DNS:backend,DNS:api.provider.test\n',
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
      calendarEnabled() ? '90' : '1',
      '-extfile',
      'server.ext'
    ]);
    await this.certificateCommand('openssl', [
      'verify',
      '-x509_strict',
      '-CAfile',
      'ca.crt',
      '-purpose',
      'sslserver',
      '-verify_hostname',
      'localhost',
      'server.crt'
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
    if (process.env.MANAGEMENT_NATIVE_HEALTH === 'true') {
      Object.assign(this.env, { TEST_NATIVE_CERTIFICATE_SHA256: pin });
      await writeFile(
        join(this.tlsRoot, 'content-proof.json'),
        JSON.stringify({
          schemaVersion: 1,
          kind: 'DASWORK_NATIVE_CONTENT_PROOF_KEYS_V1',
          keys: { fixture: randomBytes(32).toString('base64') }
        }),
        { mode: 0o600 }
      );
      await this.certificateCommand('openssl', [
        'req',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        'worker.key',
        '-out',
        'worker.csr',
        '-subj',
        '/CN=native-health-browser'
      ]);
      await writeFile(
        join(this.tlsRoot, 'worker.ext'),
        'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=clientAuth\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid:always\n',
        { mode: 0o600 }
      );
      await this.certificateCommand('openssl', [
        'x509',
        '-req',
        '-in',
        'worker.csr',
        '-CA',
        'ca.crt',
        '-CAkey',
        'ca.key',
        '-CAcreateserial',
        '-out',
        'worker.crt',
        '-days',
        calendarEnabled() ? '90' : '1',
        '-extfile',
        'worker.ext'
      ]);
      await this.certificateCommand('openssl', [
        'verify',
        '-x509_strict',
        '-CAfile',
        'ca.crt',
        '-purpose',
        'sslclient',
        'worker.crt'
      ]);
      await chmod(join(this.tlsRoot, 'worker.key'), 0o600);
    }
    const requiresDiagnosticIsolation =
      process.env.MANAGEMENT_NATIVE_TAG_USAGE === 'true' ||
      (process.env.MANAGEMENT_NATIVE_CALENDAR === 'true' &&
        process.env.MANAGEMENT_NATIVE_CALENDAR_SCENARIO === 'DAILY_WRITER');
    let diagnosticSubject: { path: string; sha256: string } | undefined;
    if (requiresDiagnosticIsolation) {
      // Explicit isolated diagnostic mapping; this fixture performs no diagnostic/model request.
      const raw = JSON.stringify({
        schemaVersion: 1,
        kind: 'DASWORK_LITELLM_DIAGNOSTIC_SUBJECT_V1',
        departmentId: 1,
        organizationId: 'dw-diagnostic-tag-browser',
        userId: 'dw-diagnostic-user-tag-browser',
        teamId: 'dw-diagnostic-team-tag-browser',
        maxCheckBudgetCny: 1
      });
      await writeFile(join(this.tlsRoot, 'diagnostic-subject.json'), raw, {
        mode: 0o600
      });
      diagnosticSubject = {
        path: '/test-native/diagnostic-subject.json',
        sha256: createHash('sha256').update(raw).digest('hex')
      };
    }
    Object.assign(this.env, {
      TEST_NATIVE_MANAGEMENT_JSON: JSON.stringify({
        enterprise: {
          ai: {
            ...(diagnosticSubject ? { 'native-diagnostic-subject': diagnosticSubject } : {}),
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
    await this.beforeBackendStart();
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
    if (process.env.MANAGEMENT_NATIVE_HEALTH === 'true') {
      const installed = JSON.parse(
        await this.compose([
          'exec',
          '-T',
          'native-management',
          'python',
          '-c',
          "import hashlib,json,pathlib; print(json.dumps({p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in pathlib.Path('/opt/daswork-policy/daswork_native_policy').glob('*.py')}))"
        ])
      );
      const source = new URL('../../../litellm-runtime/native-policy-v1/daswork_native_policy/', import.meta.url);
      const expected: Record<string, string> = {};
      for (const name of (await readdir(source)).filter(name => name.endsWith('.py')))
        expected[name] = createHash('sha256')
          .update(await readFile(new URL(name, source)))
          .digest('hex');
      expect(installed).toEqual(expected);
    }
  }
  /** Specialized owned fixtures may configure the same backend before its first launch. */
  protected beforeBackendStart(): Promise<void> {
    return Promise.resolve();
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

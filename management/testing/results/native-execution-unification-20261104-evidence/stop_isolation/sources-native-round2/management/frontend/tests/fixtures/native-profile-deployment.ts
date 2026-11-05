import { X509Certificate, createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { copyFile, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { execute, expect } from './enterprise.js';
import { NativeSessionDeployment } from './native-session.js';

/** Real production Compose/profile assembly with owned test artifacts and an explicit synthetic native server. */
export class NativeProfileDeployment extends NativeSessionDeployment {
  private profileReady = false;
  profileEvidence: Record<string, unknown> = {};
  constructor() {
    super();
    Object.assign(this.env, {
      ENTERPRISE_POSTGRES_DB: 'enterprise_test', ENTERPRISE_POSTGRES_USER: 'enterprise_test',
      ENTERPRISE_POSTGRES_PASSWORD: this.env.TEST_SERVICE_PASSWORD,
      ENTERPRISE_REDIS_PASSWORD: this.env.TEST_SERVICE_PASSWORD,
      ENTERPRISE_DELIVERY_REDIS_PASSWORD: this.env.TEST_SERVICE_PASSWORD,
      ENTERPRISE_JWT_SECRET: this.env.TEST_JWT_SECRET,
      ENTERPRISE_DELIVERY_KEY: this.env.TEST_DELIVERY_KEY,
      ENTERPRISE_COMMAND_KEY_ID: this.env.TEST_COMMAND_KEY_ID,
      ENTERPRISE_COMMAND_KEYS: this.env.TEST_COMMAND_KEYS,
      ENTERPRISE_POSTGRES_VOLUME: this.project + '-pg', ENTERPRISE_REDIS_VOLUME: this.project + '-redis',
      ENTERPRISE_AI_ALLOWED_PROVIDER_HOSTS: 'api.provider.test', ENTERPRISE_AI_SETTLEMENT_CURRENCY: 'CNY',
      ENTERPRISE_IMPORT_VALIDATED: 'true', ENTERPRISE_NATIVE_CONTROL_PORT: '0',
      TEST_NATIVE_RESOURCES_ROOT: fileURLToPath(new URL('../../../backend/ruoyi-admin/src/test/resources/enterprise/', import.meta.url))
    });
    for (const name of ['POSTGRES', 'REDIS', 'DELIVERY_REDIS', 'BACKEND', 'WEB'])
      Object.assign(this.env, { ['ENTERPRISE_' + name + '_PORT']: '0' });
  }
  override compose(args: string[], input?: string, timeout?: number) {
    return execute(['compose', '--env-file', '/dev/null', '--project-name', this.project,
      '-f', 'compose.enterprise.yml', '-f', 'testing/compose.native-management.yml',
      '-f', 'testing/compose.native-health.yml', '-f', 'testing/compose.native-session.yml',
      ...(this.profileReady ? ['-f', 'compose.enterprise-native.yml'] : []),
      '-f', 'testing/compose.native-profile-session.yml', ...args], this.env, input, timeout);
  }
  protected override async beforeBackendStart() {
    if (process.env.MANAGEMENT_NATIVE_PROFILE !== 'true' ||
      process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO !== 'NATIVE_PROFILE')
      throw new Error('Independent owned production-profile scenario required');
    await super.beforeBackendStart();
    const env = this.env as NodeJS.ProcessEnv;
    const config = JSON.parse(env.TEST_NATIVE_MANAGEMENT_JSON!);
    const gateway = config.enterprise.ai.gateway;
    const credential = config.enterprise.ai['native-credential'];
    const management = config.enterprise.ai['native-management'];
    credential['inference-base-url'] = credential['inference-base-url'].replace('https://localhost:', 'https://127.0.0.1:');
    if (!this.tlsRoot) throw new Error('Owned profile TLS bundle required');
    for (const [source, target] of [['server.p12', 'control-server.p12'], ['trust.p12', 'control-trust.p12'], ['trust.p12', 'admin-trust.p12']])
      await copyFile(join(this.tlsRoot, source), join(this.tlsRoot, target));
    await this.compose(['up', '--detach', '--wait', 'postgres'], undefined, 180_000);
    // PostgreSQL health can become ready during the bootstrap server, before migrations finish.
    // That temporary server has no TCP listener; only the final server accepts this probe.
    await expect.poll(() => this.compose(['exec', '-T', 'postgres', 'sh', '-c',
      'status=0; pg_isready -h 127.0.0.1 -U enterprise_test -d enterprise_test >/dev/null 2>&1 || status=$?; case "$status" in 0) echo READY;; 1|2) echo WAITING;; *) exit "$status";; esac']),
      { timeout: 60_000 }).toBe('READY');
    await expect.poll(() => this.sql("select coalesce(to_regclass('enterprise_schema_history')::text,'')"),
      { timeout: 60_000 }).toBe('enterprise_schema_history');
    const migrations = (await readdir(new URL('../../../database/enterprise/migrations/', import.meta.url)))
      .filter(name => /^V\d+__.*\.sql$/.test(name)).map(name => name.split('__')[0]).sort();
    await expect.poll(() => this.sql("select string_agg(version, ',' order by version) from enterprise_schema_history"),
      { timeout: 60_000 }).toBe(migrations.join(','));
    const enterpriseId = await this.sql('select public_id::text from enterprise_ai_desktop_identity where instance_id=1');
    expect(enterpriseId).toMatch(/^[a-f0-9-]{36}$/);
    const containerId = await this.compose(['ps', '-q', 'native-management']);
    expect(containerId).toMatch(/^[a-f0-9]{64}$/);
    expect(await this.docker(['inspect', '--format', '{{index .Config.Labels "com.daswork.test-run"}}', containerId]))
      .toBe(process.env.MANAGEMENT_TEST_RUN_ID);
    const image = await this.docker(['inspect', '--format', '{{.Image}}', containerId]);
    expect(image).toBe(env.MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID);
    const hostId = randomUUID();
    const now = Date.now();
    const issuedAt = new Date(now - 60_000).toISOString();
    const validUntil = new Date(now + 3_600_000).toISOString();
    const document = async (name: string, value: unknown) => {
      const raw = JSON.stringify(value);
      await writeFile(join(this.tlsRoot!, name), raw, { mode: 0o600 });
      return createHash('sha256').update(raw).digest('hex');
    };
    const manifestSha = await document('fleet-manifest.json', {
      schemaVersion: 1, enterpriseId, environment: 'isolated-profile-session', revision: '1', issuedAt, validUntil,
      nativeVersion: { core: '1.106.0', enterprise: '0.1.76', referenceCommit: '246c0e126b6ef09654af058a9f0cb966ad78c18d' },
      hosts: [{ hostId, dockerContext: await this.docker(['context', 'show']), dockerEngineId: await this.docker(['info', '--format', '{{.ID}}']),
        composeProject: this.project, services: [{ serviceName: 'native-management', releaseId: 'profile-session',
          imageDigest: image, expectedReplicas: 1 }] }]
    });
    const { publicKey } = generateKeyPairSync('ed25519');
    const trustSha = await document('fleet-trust.json', {
      schemaVersion: 1, kind: 'DASWORK_LITELLM_FLEET_TRUST_V1', enterpriseId,
      environment: 'isolated-profile-session', fleetRevision: '1', fleetSha256: manifestSha, issuedAt, validUntil,
      collectors: [{ id: 'owned-profile-collector', publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), hostIds: [hostId] }]
    });
    const routeSha = await document('direct-route.json', {
      schemaVersion: 1, kind: 'DASWORK_LITELLM_DIRECT_ROUTE_V1', profile: 'DOCKER_PUBLISHED_SINGLE_WORKER_V1',
      enterpriseId, environment: 'isolated-profile-session', manifestSha256: manifestSha, hostId,
      origin: new URL(credential['inference-base-url']).origin
    });
    const channelsSha = await document('worker-channels.json', {
      schemaVersion: 1, kind: 'DASWORK_LITELLM_WORKER_CHANNELS_V1', manifestSha256: manifestSha,
      channels: [{ hostId, containerId, origin: management['admin-origin'], certificateSha256: management['admin-certificate-sha256'] }]
    });
    Object.assign(env, {
      ENTERPRISE_NATIVE_DEPLOYMENT_ROOT: this.tlsRoot,
      ENTERPRISE_NATIVE_ADMIN_ORIGIN: management['admin-origin'],
      ENTERPRISE_NATIVE_ADMIN_CERTIFICATE_SHA256: management['admin-certificate-sha256'],
      ENTERPRISE_NATIVE_ADMIN_TRUST_STORE_PASSWORD: management['admin-trust-store-password'],
      ENTERPRISE_NATIVE_ADMIN_MASTER_KEY: management['admin-master-key'],
      ENTERPRISE_NATIVE_INFERENCE_BASE_URL: credential['inference-base-url'],
      ENTERPRISE_NATIVE_CONTROL_KEY_STORE_PASSWORD: gateway.tls['key-store-password'],
      ENTERPRISE_NATIVE_CONTROL_TRUST_STORE_PASSWORD: gateway.tls['trust-store-password'],
      ENTERPRISE_NATIVE_SERVICE_IDENTITIES: gateway['service-identities'],
      ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID: credential['gateway-service-id'],
      ENTERPRISE_NATIVE_FLEET_MANIFEST_SHA256: manifestSha, ENTERPRISE_NATIVE_FLEET_TRUST_SHA256: trustSha,
      ENTERPRISE_NATIVE_DIRECT_ROUTE_SHA256: routeSha, ENTERPRISE_NATIVE_WORKER_CHANNELS_SHA256: channelsSha
    });
    // All native/gateway/fleet properties must come from the real deployment profile.
    delete config.enterprise.ai;
    env.TEST_NATIVE_MANAGEMENT_JSON = JSON.stringify(config);
    this.profileReady = true;
    const resolved = JSON.parse(await this.compose(['config', '--format', 'json']));
    const backend = resolved.services.backend;
    expect(resolved.name).toBe(this.project);
    expect(backend.environment.SPRING_PROFILES_ACTIVE).toBe('management,enterprise,enterprise-native');
    expect(backend.environment.ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID).toBe(credential['gateway-service-id']);
    expect(JSON.parse(backend.environment.SPRING_APPLICATION_JSON).enterprise.ai).toBeUndefined();
    expect(Object.values(resolved.volumes).every((volume: any) => volume.name.startsWith(this.project))).toBe(true);
    const source = (await readFile(new URL('../../../backend/ruoyi-admin/src/main/resources/application-enterprise-native.yml', import.meta.url)));
    const certificate = new X509Certificate(await readFile(join(this.tlsRoot, 'server.crt')));
    expect(certificate.fingerprint256.replaceAll(':', '').toLowerCase()).toBe(management['admin-certificate-sha256']);
    this.profileEvidence = { actualProductionComposeUsed: true, actualProductionNativeOverlayUsed: true,
      springProfiles: backend.environment.SPRING_PROFILES_ACTIVE, nativeConfigInSpringApplicationJson: false,
      productionProfileSha256: createHash('sha256').update(source).digest('hex'),
      realCurrentNativeContainerAndImageBound: true, deploymentFilesAreOwnedTestInputs: true,
      signedProcessCensusImported: false, productionDockerfilesBuilt: false,
      nativeLicenceAndProviderSynthetic: true, strictTls: true, paidSupplierCalls: 0, formalAcceptance: false };
  }
  override async pinSyntheticCurrentPrice(entries: Record<string, unknown>[]) {
    const env = this.env as NodeJS.ProcessEnv;
    const config = JSON.parse(env.TEST_NATIVE_MANAGEMENT_JSON!);
    config.enterprise.ai ??= {};
    env.TEST_NATIVE_MANAGEMENT_JSON = JSON.stringify(config);
    await super.pinSyntheticCurrentPrice(entries);
    expect(Object.keys(JSON.parse(env.TEST_NATIVE_MANAGEMENT_JSON!).enterprise.ai)).toEqual(['native-cny-price']);
  }
}

export async function verifyNativeProfileSession({ page, deployment, checkpoint, proof }: {
  page: Page; deployment: NativeProfileDeployment; checkpoint(name: string): void; proof: Record<string, any>;
}) {
  expect(deployment.profileEvidence.actualProductionComposeUsed).toBe(true);
  Object.assign(proof, deployment.profileEvidence);
  const backendId = await deployment.compose(['ps', '-q', 'backend']);
  const actualProfiles = await deployment.docker(['inspect', '--format',
    '{{range .Config.Env}}{{if eq (index (split . "=") 0) "SPRING_PROFILES_ACTIVE"}}{{.}}{{end}}{{end}}', backendId]);
  expect(actualProfiles).toBe('SPRING_PROFILES_ACTIVE=management,enterprise,enterprise-native');
  const calls = async () => ((await deployment.compose(['logs', '--no-color', 'native-management']))
    .match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  const baseline = await calls();
  checkpoint('actual-production-compose-profile-normal-login-key-and-desktop-chat');
  await page.getByRole('button', { name: '账户', exact: true }).click();
  await page.getByRole('button', { name: '退出登录', exact: true }).click();
  await expect(page.getByLabel('账号', { exact: true })).toBeVisible();
  await expect.poll(() => deployment.sql('select cleanup_state from enterprise_ai_session_key'), { timeout: 45_000 })
    .toBe('CONFIRMED');
  expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_desktop_session where revoked_at is not null')).toBe('1');
  expect(await calls()).toBe(baseline);
  proof.logoutOriginalKeyCleanupConfirmed = true;
  proof.logoutAddedModelCalls = 0;
  proof.accepted = true;
  checkpoint('actual-production-profile-desktop-logout-revokes-original-key-without-inference');
}

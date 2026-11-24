import { X509Certificate, createHash } from 'node:crypto';
import { copyFile, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { execute, expect } from './enterprise.js';
import { startNativeBudgetIngress } from './native-budget-ingress.js';
import { scheduledCalendar } from './native-calendar-clock.js';
import { NativeSessionDeployment } from './native-session.js';

/** Real production Compose/profile assembly with owned test artifacts and a synthetic provider. */
export class NativeProfileDeployment extends NativeSessionDeployment {
  private profileReady = false;
  private readonly cleanRoom = process.env.MANAGEMENT_NATIVE_CLEAN_ROOM === 'true';
  private readonly productSource = process.env.MANAGEMENT_NATIVE_PRODUCT_SOURCE;
  private cleanRoomSource?: { commit: string; tree: string };
  private budgetIngress?: Awaited<ReturnType<typeof startNativeBudgetIngress>>;
  private logoutGateConfig?: string;
  private readonly nativeResourcesRoot = fileURLToPath(new URL('../../../backend/ruoyi-admin/src/test/resources/enterprise/', import.meta.url));
  private readonly productionImages?: { backend: string; frontend: string };
  private readonly keyCutover = process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO === 'KEY_DELIVERY_CUTOVER';
  private readonly keyDeliveryDebugger = this.keyCutover || ['KEY_DELIVERY_CRASH', 'KEY_DELIVERY_RACE']
    .includes(process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO ?? '');
  private readonly hookLoad = process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO === 'HOOK_LOAD';
  private readonly useProductBudgetConfig = this.cleanRoom || this.keyCutover || ['BUDGET_ATTRIBUTION', 'BUDGET_RECOVERY', 'BUDGET_CONCURRENCY', 'BUDGET_CANCELLATION', 'BUDGET_SCHEDULE']
    .includes(process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO ?? '');
  profileEvidence: Record<string, unknown> = {};
  constructor() {
    super();
    if (process.env.MANAGEMENT_NATIVE_PRODUCTION_IMAGES === 'true') {
      const backend = process.env.MANAGEMENT_PRODUCTION_BACKEND_IMAGE_ID ?? '';
      const frontend = process.env.MANAGEMENT_PRODUCTION_FRONTEND_IMAGE_ID ?? '';
      if (process.env.MANAGEMENT_NATIVE_PROFILE !== 'true' ||
        process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO !== 'NATIVE_PROFILE' ||
        ![backend, frontend].every(id => /^sha256:[a-f0-9]{64}$/.test(id)))
        throw new Error('Independent native profile and two immutable local production image IDs required');
      this.productionImages = { backend, frontend };
    }
    if (this.cleanRoom && (!this.productionImages || !process.env.MANAGEMENT_NATIVE_IMAGE ||
      ![process.env.MANAGEMENT_NATIVE_EXPECTED_SOURCE_COMMIT, process.env.MANAGEMENT_NATIVE_EXPECTED_SOURCE_TREE]
        .every(value => /^[a-f0-9]{40}$/.test(value ?? ''))))
      throw new Error('Clean-room validation requires the selected image, Git source identity and immutable Java/Web images');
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
      TEST_NATIVE_REDIS_APPENDONLY: this.useProductBudgetConfig ? 'yes' : 'no',
      TEST_NATIVE_RESOURCES_ROOT: this.nativeResourcesRoot,
      TEST_NATIVE_PRODUCT_SOURCE: this.productSource
    });
    for (const name of ['POSTGRES', 'REDIS', 'DELIVERY_REDIS', 'BACKEND', 'WEB'])
      Object.assign(this.env, { ['ENTERPRISE_' + name + '_PORT']: '0' });
  }
  protected override requiresLocalAppArtifacts(): boolean { return !this.productionImages; }
  override compose(args: string[], input?: string, timeout?: number) {
    const operation = [...args];
    if (this.cleanRoom && operation[0] === 'logs' && operation.includes('litellm')) operation.push('synthetic-provider');
    if (this.productionImages) {
      if (operation[0] === 'up') {
        const build = operation.indexOf('--build');
        if (build >= 0) operation.splice(build, 1);
        operation.splice(1, 0, '--no-build', '--pull', 'never');
      }
      // Preserve the externally built validation images when removing this owned project.
      const removeImages = operation[0] === 'down' ? operation.indexOf('--rmi') : -1;
      if (removeImages >= 0) operation.splice(removeImages, 2);
    }
    return execute(['compose', '--env-file', '/dev/null', '--project-name', this.project,
      '-f', 'testing/compose.yml', '-f', 'testing/compose.native-management.yml',
      ...(this.cleanRoom ? ['-f', 'testing/compose.native-clean-room.yml'] :
        ['-f', 'testing/compose.native-health.yml', '-f', 'testing/compose.native-session.yml']),
      ...(this.cleanRoom && this.productSource ? ['-f', 'testing/compose.native-clean-room-source.yml'] : []),
      ...(this.logoutGateConfig ? ['-f', this.logoutGateConfig] : []),
      ...(this.profileReady ? ['-f', this.tlsRoot + '/profile.yaml'] : []),
      ...(!this.cleanRoom ? ['-f', 'testing/compose.native-profile-session.yml'] : []),
      ...(this.productionImages ? ['-f', 'testing/compose.native-production-images.yml'] : []),
      ...(this.keyCutover ? ['-f', 'testing/compose.native-key-cutover.yml'] : []),
      ...(this.hookLoad ? ['-f', 'testing/compose.native-hook-load.yml'] : []),
      ...(scheduledCalendar() && (this.env as NodeJS.ProcessEnv).TEST_CALENDAR_CLOCK_ROOT
        ? ['-f', 'testing/compose.native-calendar.yml']
        : []),
      ...operation], this.env, input, timeout);
  }
  protected override async startNativeService() {
    if (!this.cleanRoom) return super.startNativeService();
    if (['LOGOUT_REJECTION', 'SECURITY_REVOCATION', 'WRITER_TREE_HISTORY'].includes(process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO ?? '')) {
      const root = this.tlsRoot!;
      const configPath = join(root, 'config.yaml');
      const config = await readFile(configPath, 'utf8');
      expect(config).toContain('\nlitellm_settings:\n');
      const retrySettings = this.retryRevocationEnabled ? '\nrouter_settings:\n  num_retries: 1\n  disable_cooldowns: true\n' : '';
      if (retrySettings) expect(config).not.toContain('\nrouter_settings:');
      const cacheSettings = this.cacheRevocationEnabled
        ? '  cache: true\n  cache_params:\n    type: redis\n    host: redis\n    port: 6379\n' +
          '    password: os.environ/DASWORK_NATIVE_REDIS_PASSWORD\n    db: 4\n    ttl: 300\n' +
          '    supported_call_types: [aresponses, responses]\n'
        : '';
      await writeFile(configPath, config.replace('\nlitellm_settings:\n',
        '\nlitellm_settings:\n  callbacks: [daswork_test_logout_gate.instance]\n' + cacheSettings) + retrySettings);
      this.logoutGateConfig = join(root, 'logout-gate.yaml');
      await writeFile(this.logoutGateConfig, JSON.stringify({ services: {
        litellm: {
          ...(this.countCredentialRevocationEnabled ? {
            environment: { GCE_METADATA_HOST: 'api.provider.test:8080', GCE_METADATA_TIMEOUT: '45' }
          } : {}),
          volumes: [
            { type: 'bind', source: join(root, 'session-faults'), target: '/test-native-faults' },
            { type: 'bind', source: join(this.nativeResourcesRoot, 'litellm-session-logout-gate.py'),
              target: '/test-native/daswork_test_logout_gate.py', read_only: true }
          ]
        },
        ...(this.countCredentialRevocationEnabled ? {
          'synthetic-provider': { environment: { DASWORK_NATIVE_COUNT_CREDENTIAL_TEST: 'true' } }
        } : this.cacheRevocationEnabled ? {
          'synthetic-provider': { environment: { DASWORK_NATIVE_CACHE_REVOCATION_TEST: 'true' } }
        } : {})
      } }));
    }
    const config = JSON.parse(await this.compose(['config', '--format', 'json']));
    const service = config.services.litellm;
    if (this.productSource) expect(service.entrypoint).toEqual(['/bin/sh', '/product/daswork_enterprise/develop.sh']);
    else expect(service.entrypoint).toBeFalsy();
    expect(service.image).toBe(process.env.MANAGEMENT_NATIVE_IMAGE);
    expect(service.environment.LITELLM_LICENSE).toBe('');
    expect(service.environment.DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE).toBe('LITELLM_SESSION_ADMISSION_V1');
    expect(service.environment.DASWORK_NATIVE_CONTROL_ORIGIN).toBe('https://backend:9444');
    expect(Object.keys(service.environment)).not.toContain('DASWORK_NATIVE_CONTRACT_MOCK_LICENSE');
    expect(Object.keys(service.environment)).not.toContain('DASWORK_NATIVE_SESSION_CHAIN_TEST');
    expect(service.environment.DASWORK_NATIVE_SYNTHETIC_PROVIDER_TEST).toBeUndefined();
    const image = process.env.MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID!;
    const labels = JSON.parse(await this.docker(['image', 'inspect', '--format', '{{json .Config.Labels}}', image]));
    expect(labels['org.daswork.litellm-runtime']).toBe('clean-room');
    const commit = labels['org.daswork.source-commit'], tree = labels['org.daswork.source-tree'];
    if (this.productSource) {
      const source = await realpath(this.productSource);
      const git = (...args: string[]) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8' }).trim();
      git('diff', '--quiet');
      expect(git('ls-files', '--exclude-standard', '--others')).toBe('');
      const mountedTree = git('write-tree');
      const manifest = await readFile(join(source, '.git', 'daswork-export'), 'utf8');
      const mainCommit = /^main_commit=([a-f0-9]{40})$/m.exec(manifest)?.[1];
      expect(mainCommit).toBe(process.env.MANAGEMENT_NATIVE_EXPECTED_SOURCE_COMMIT);
      expect(mountedTree).toBe(process.env.MANAGEMENT_NATIVE_EXPECTED_SOURCE_TREE);
      expect(manifest).toContain(`product_tree=${mountedTree}\n`);
      this.cleanRoomSource = { commit: mainCommit!, tree: mountedTree };
    } else {
      expect(commit).toBe(process.env.MANAGEMENT_NATIVE_EXPECTED_SOURCE_COMMIT);
      expect(tree).toBe(process.env.MANAGEMENT_NATIVE_EXPECTED_SOURCE_TREE);
      this.cleanRoomSource = { commit, tree };
    }
    await this.compose(['up', '--detach', '--wait', 'litellm-postgres', 'redis']);
    const initializedDatabase = await this.compose(['ps', '-q', 'litellm-postgres']);
    await this.compose(['run', '--rm', '--no-deps', '--pull', 'never', '-T', '--entrypoint', 'python', 'litellm',
      '-m', 'daswork_enterprise', '--initialize-schema']).catch(async error => {
      const tables = await this.nativeSql("select count(*) from information_schema.tables where table_schema=current_schema()");
      throw new Error(`Owned native schema initialization failed with ${tables} existing tables`, { cause: error });
    });
    await this.compose(['up', '--detach', '--wait', 'litellm']);
    this.initializedDatabase = initializedDatabase;
  }
  private initializedDatabase?: string;
  protected override async verifyNativeRuntime(containerId: string) {
    if (!this.cleanRoom) return super.verifyNativeRuntime(containerId);
    const image = process.env.MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID!;
    expect(await this.docker(['inspect', '--format', '{{.Image}}', containerId])).toBe(image);
    if (this.productSource) {
      const mounts = JSON.parse(await this.docker(['inspect', '--format', '{{json .Mounts}}', containerId]));
      expect(mounts).toContainEqual(expect.objectContaining({
        Source: this.productSource, Destination: '/product', Type: 'bind', RW: false
      }));
    } else {
      expect(await this.docker(['image', 'inspect', '--format', '{{json .Config.Entrypoint}}', image]))
        .toBe(JSON.stringify(['python', '-m', 'uvicorn', 'litellm.proxy.proxy_server:app']));
    }
    const runtime = JSON.parse(await this.compose(['exec', '-T', 'litellm', 'python', '-c', `
import importlib.util, json, os, ssl, sys
from pathlib import Path
from urllib.request import Request, urlopen

args = Path('/proc/1/cmdline').read_bytes().rstrip(b'\\0').decode().split('\\0')
worker_paths = next((part[11:].decode().split(':') for part in Path('/proc/1/environ').read_bytes().split(b'\\0')
                     if part.startswith(b'PYTHONPATH=')), [])
sys.path[:0] = worker_paths
modules = {name: str(Path(importlib.util.find_spec(name).origin).resolve()) for name in (
  'litellm.proxy.proxy_server', 'litellm.proxy.response_api_endpoints.endpoints', 'daswork_enterprise.native')}
context = ssl.create_default_context(cafile='/test-native/ca.crt')
def read(path):
    headers = {'Authorization': 'Bearer ' + os.environ['LITELLM_MASTER_KEY']}
    with urlopen(Request('https://localhost:4000' + path, headers=headers), context=context, timeout=10) as response:
        return response.status, json.load(response)

route = [item['endpoint'] for item in read('/routes')[1]['routes']
         if item['path'] == '/v1/responses' and 'POST' in (item['methods'] or [])]
license = read('/health/license')[1]
print(json.dumps({'args': args, 'modules': modules, 'responses': route, 'readiness': read('/health/readiness')[0],
                  'license': license['license_type'], 'hasLicense': license['has_license']}))
`]));
    expect(runtime.args.slice(1, 4)).toEqual(['-m', 'uvicorn', 'litellm.proxy.proxy_server:app']);
    expect(runtime.responses).toEqual(['responses_api']);
    expect(runtime).toMatchObject({ readiness: 200, license: 'community', hasLicense: false });
    for (const [module, file] of Object.entries(runtime.modules)) {
      const suffix = `/${module.replaceAll('.', '/')}.py`;
      if (this.productSource) expect(file).toBe(`/product${suffix}`);
      else expect(String(file).endsWith(`/site-packages${suffix}`)).toBe(true);
    }
    await this.compose(['exec', '-T', 'litellm', 'python', '-m', 'daswork_enterprise', '--check-schema']).catch(async error => {
      const database = await this.compose(['ps', '-q', 'litellm-postgres']);
      const tables = await this.nativeSql('select count(*) from information_schema.tables where table_schema=current_schema()');
      throw new Error(`Owned live native schema check failed (database changed: ${database !== this.initializedDatabase}, tables: ${tables})`, { cause: error });
    });
    const packages = JSON.parse(await this.compose(['exec', '-T', 'litellm', 'python', '-c',
      'import importlib.metadata as m, importlib.util as u, json, os; print(json.dumps({' +
      '"core":m.version("litellm"),"enterprise":u.find_spec("litellm_enterprise") is not None,' +
      '"license":bool(os.environ.get("LITELLM_LICENSE"))}))']));
    expect(packages).toEqual({ core: '1.109.1', enterprise: false, license: false });
    this.profileEvidence.cleanRoom = { image, source: this.cleanRoomSource, packages, runtime,
      productionEntrypoint: !this.productSource };
  }
  async preserveKeyCutoverPorts() {
    if (!this.keyCutover || !this.productionImages || !this.profileReady)
      throw new Error('Owned native Key cutover profile required');
    for (const [service, target, name] of [
      ['backend', '8080', 'BACKEND'], ['frontend', '80', 'FRONTEND'], ['litellm', '4000', 'NATIVE']
    ]) {
      const address = await this.compose(['port', service, target]);
      expect(address).toMatch(/^127\.0\.0\.1:\d+$/);
      Object.assign(this.env, { ['TEST_KEY_CUTOVER_' + name + '_PORT']: address.split(':')[1] });
    }
  }
  override async start() {
    if (this.productionImages)
      for (const id of Object.values(this.productionImages))
        expect(await this.docker(['image', 'inspect', '--format', '{{.Id}}', id])).toBe(id);
    await super.start();
    if (this.productionImages) {
      const actual: Record<string, string> = {};
      for (const [service, image] of Object.entries(this.productionImages)) {
        const container = await this.compose(['ps', '-q', service]);
        expect(await this.docker(['inspect', '--format', '{{index .Config.Labels "com.daswork.test-run"}}', container]))
          .toBe(process.env.MANAGEMENT_TEST_RUN_ID);
        actual[service] = await this.docker(['inspect', '--format', '{{.Image}}', container]);
        expect(actual[service]).toBe(image);
      }
      this.profileEvidence.productionImagesUsed = true;
      this.profileEvidence.productionImagesBuiltInThisRun = false;
      this.profileEvidence.actualProductionImageIds = actual;
    }
    if (this.useProductBudgetConfig) {
      const container = await this.compose(['ps', '-q', 'litellm']);
      const address = await this.docker(['inspect', '--format',
        `{{(index .NetworkSettings.Networks "${this.project}_litellm-data").IPAddress}}`, container]);
      expect(address).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
      await expect.poll(async () => {
        const clients = await this.compose(['exec', '-T', 'redis', 'sh', '-c',
          'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli CLIENT LIST']);
        return clients.split('\n').some(line => line.includes(` addr=${address}:`) && line.includes(' db=2 '));
      }).toBe(true);
      this.profileEvidence.nativeCoordinationRedisDatabase = 2;
    }
  }
  protected override async beforeBackendStart() {
    if (process.env.MANAGEMENT_NATIVE_PROFILE !== 'true' ||
      process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO !== 'NATIVE_PROFILE')
      throw new Error('Independent owned production-profile scenario required');
    if (!this.tlsRoot) throw new Error('Owned profile TLS bundle required');
    if (this.useProductBudgetConfig)
      await copyFile(fileURLToPath(new URL('../../../../deployments/daswork/native.yaml', import.meta.url)),
        join(this.tlsRoot, 'config.yaml'));
    await super.beforeBackendStart();
    const env = this.env as NodeJS.ProcessEnv;
    const config = JSON.parse(env.TEST_NATIVE_MANAGEMENT_JSON!);
    const gateway = config.enterprise.ai.gateway;
    const credential = config.enterprise.ai['native-credential'];
    const management = config.enterprise.ai['native-management'];
    credential['inference-base-url'] = credential['inference-base-url'].replace('https://localhost:', 'https://127.0.0.1:');
    const budgetScenario = process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO;
    if (this.cleanRoom && (this.logoutGateConfig || ['BUDGET_RECOVERY', 'BUDGET_CANCELLATION', 'COMMAND_TOOLS'].includes(budgetScenario ?? ''))) {
      this.budgetIngress = await startNativeBudgetIngress(new URL(credential['inference-base-url']), this.tlsRoot,
        budgetScenario === 'BUDGET_CANCELLATION' || budgetScenario === 'WRITER_TREE_HISTORY' || this.cacheRevocationEnabled);
      credential['inference-base-url'] = this.budgetIngress.url;
    }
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
    const containerId = await this.compose(['ps', '-q', 'litellm']);
    expect(containerId).toMatch(/^[a-f0-9]{64}$/);
    expect(await this.docker(['inspect', '--format', '{{index .Config.Labels "com.daswork.test-run"}}', containerId]))
      .toBe(process.env.MANAGEMENT_TEST_RUN_ID);
    const image = await this.docker(['inspect', '--format', '{{.Image}}', containerId]);
    expect(image).toBe(env.MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID);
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
      ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID: credential['gateway-service-id']
    });
    // All native/gateway properties must come from the real deployment profile.
    delete config.enterprise.ai;
    env.TEST_NATIVE_MANAGEMENT_JSON = JSON.stringify(config);
    const debug = this.keyDeliveryDebugger ? {
      JAVA_TOOL_OPTIONS: '-agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=*:5005'
    } : {};
    if (this.keyDeliveryDebugger && !this.productionImages) throw new Error('Key delivery debugger requires an owned production image');
    await writeFile(join(this.tlsRoot, 'profile.yaml'), JSON.stringify({ services: { backend: {
      environment: { SPRING_PROFILES_ACTIVE: 'management,enterprise,enterprise-native',
        ...Object.fromEntries(Object.entries(env).filter(([key]) => key.startsWith('ENTERPRISE_NATIVE_'))), ...debug },
      ...(this.keyDeliveryDebugger ? { ports: ['127.0.0.1::5005'] } : {}),
      volumes: [{ type: 'bind', source: this.tlsRoot, target: '/run/daswork-native', read_only: true }]
    } } }));
    this.profileReady = true;
    const resolved = JSON.parse(await this.compose(['config', '--format', 'json']));
    const backend = resolved.services.backend;
    expect(resolved.name).toBe(this.project);
    expect(backend.environment.SPRING_PROFILES_ACTIVE).toBe('management,enterprise,enterprise-native');
    expect(backend.environment.ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID).toBe(credential['gateway-service-id']);
    if (this.productionImages)
      for (const [service, image] of Object.entries(this.productionImages)) {
        expect(resolved.services[service].image).toBe(image);
        expect(resolved.services[service].build).toBeUndefined();
      }
    expect(JSON.parse(backend.environment.SPRING_APPLICATION_JSON).enterprise.ai).toBeUndefined();
    expect(Object.values(resolved.volumes).every((volume: any) => volume.name.startsWith(this.project))).toBe(true);
    const source = (await readFile(new URL('../../../backend/ruoyi-admin/src/main/resources/application-enterprise-native.yml', import.meta.url)));
    const certificate = new X509Certificate(await readFile(join(this.tlsRoot, 'server.crt')));
    expect(certificate.fingerprint256.replaceAll(':', '').toLowerCase()).toBe(management['admin-certificate-sha256']);
    this.profileEvidence = { actualProductionComposeUsed: true, actualProductionNativeOverlayUsed: false, unifiedProductionComposeUsed: true,
      springProfiles: backend.environment.SPRING_PROFILES_ACTIVE, nativeConfigInSpringApplicationJson: false,
      productionProfileSha256: createHash('sha256').update(source).digest('hex'),
      realCurrentNativeContainerAndImageBound: true, deploymentFilesAreOwnedTestInputs: true,
      ...(!this.productionImages ? { productionDockerfilesBuilt: false } : {}),
      nativeLicenceAndProviderSynthetic: !this.cleanRoom, syntheticProvider: true,
      strictTls: true, paidSupplierCalls: 0, formalAcceptance: false };
  }
  override async pinSyntheticCurrentPrice(entries: Record<string, unknown>[]) {
    const env = this.env as NodeJS.ProcessEnv;
    const config = JSON.parse(env.TEST_NATIVE_MANAGEMENT_JSON!);
    config.enterprise.ai ??= {};
    env.TEST_NATIVE_MANAGEMENT_JSON = JSON.stringify(config);
    await super.pinSyntheticCurrentPrice(entries);
    expect(Object.keys(JSON.parse(env.TEST_NATIVE_MANAGEMENT_JSON!).enterprise.ai)).toEqual(['native-cny-price']);
  }
  budgetInferenceObservations() {
    return this.budgetIngress?.observations();
  }
  override async armInferenceGate() {
    const gate = await super.armInferenceGate();
    if (this.logoutGateConfig) this.budgetIngress!.retainNextResponseAcrossDisconnect(gate);
    return gate;
  }
  retainedInferenceObservation(gate: string) {
    return this.budgetIngress?.retainedObservation(gate);
  }
  override async setDeleteUnavailable(unavailable: boolean) {
    if (!this.cleanRoom) return super.setDeleteUnavailable(unavailable);
    if (!['LOGOUT_RECOVERY', 'LOGOUT_REJECTION', 'SECURITY_REVOCATION']
      .includes(process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO ?? ''))
      throw new Error('Explicit owned Key deletion fault scenario required');
    if (unavailable) {
      await this.nativeSql(`BEGIN;
        CREATE FUNCTION daswork_test_reject_key_audit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'DASWORK_TEST_SESSION_DELETE_UNAVAILABLE'; END;
        $$;
        CREATE TRIGGER daswork_test_reject_key_audit BEFORE INSERT ON "LiteLLM_DeletedVerificationToken"
        FOR EACH ROW EXECUTE FUNCTION daswork_test_reject_key_audit();
        COMMIT;`);
    } else {
      await this.nativeSql(`BEGIN;
        DROP TRIGGER IF EXISTS daswork_test_reject_key_audit ON "LiteLLM_DeletedVerificationToken";
        DROP FUNCTION IF EXISTS daswork_test_reject_key_audit();
        COMMIT;`);
    }
  }
  async verifyRejectedSessionSpend(callId: string | null, fingerprint: string) {
    if (!callId || !/^[a-f0-9-]{36}$/.test(callId) || !/^[a-f0-9]{64}$/.test(fingerprint))
      throw new Error('Owned rejected Native call ID and Key fingerprint required');
    const logs = await this.compose(['logs', '--no-color', 'litellm']);
    expect(logs).toContain(`checkpoint=session_admission call=${callId} category=ValueError`);
    const fee = async () => JSON.parse(await this.nativeSql(`select json_build_object('rows',count(*),
      'spend',coalesce(sum(spend),0),'input',coalesce(sum(prompt_tokens),0),'output',coalesce(sum(completion_tokens),0),
      'status',min(status),'attributedToOriginalKey',coalesce(bool_and(api_key='${fingerprint}'),false))
      from "LiteLLM_SpendLogs" where litellm_call_id='${callId}'`));
    await expect.poll(fee, { timeout: 15_000 }).toEqual({
      rows: 1, spend: 0, input: 0, output: 0, status: 'failure', attributedToOriginalKey: true
    });
    return fee();
  }
  async probeOriginalDesktopBudget(model: string, maxOutputTokens: number) {
    if (!this.cleanRoom || process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO !== 'BUDGET_CANCELLATION' || !this.budgetIngress)
      throw new Error('Owned clean-room cancellation scenario required');
    const { status, errorType } = await this.budgetIngress.probeResponses(model, 'Owned reservation-release probe', maxOutputTokens);
    return { status, budgetExceeded: errorType === 'budget_exceeded' };
  }
  get retryRevocationEnabled() {
    return this.cleanRoom && process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO === 'WRITER_TREE_HISTORY'
      && process.env.MANAGEMENT_NATIVE_RETRY_REVOCATION === 'true';
  }
  get countCredentialRevocationEnabled() {
    return this.cleanRoom && process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO === 'WRITER_TREE_HISTORY'
      && process.env.MANAGEMENT_NATIVE_COUNT_CREDENTIAL_REVOCATION === 'true';
  }
  get cacheRevocationEnabled() {
    return this.cleanRoom && process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO === 'LOGOUT_REJECTION'
      && process.env.MANAGEMENT_NATIVE_CACHE_REVOCATION === 'true';
  }
  async probeOriginalDesktopCache(path: '/responses' | '/v1/responses', model: string, input: string, stream: boolean) {
    if (!this.cacheRevocationEnabled || !this.budgetIngress)
      throw new Error('Owned clean-room cache revocation scenario required');
    return this.budgetIngress.probeCache(path, model, input, stream);
  }
  async useNativeResponsesForCacheProbe(model: string) {
    if (!this.cacheRevocationEnabled || !/^dw-model-[1-9][0-9]*$/.test(model))
      throw new Error('Owned clean-room cache revocation model required');
    const id = await this.nativeSql(`select model_id from "LiteLLM_ProxyModelTable" where model_name='${model}'`);
    await this.setOwnedProviderRoute(id, true);
    return id;
  }
  async setOwnedRetryProviderRoute(deploymentId: string, direct: boolean) {
    if (!this.retryRevocationEnabled)
      throw new Error('Owned clean-room retry deployment required');
    await this.setOwnedProviderRoute(deploymentId, direct);
  }
  private async setOwnedProviderRoute(deploymentId: string, direct: boolean) {
    await this.patchOwnedDeployment(deploymentId, {
      litellm_params: { use_chat_completions_api: !direct },
      model_info: { supported_endpoints: direct ? ['/v1/responses'] : [] }
    });
  }
  private async patchOwnedDeployment(deploymentId: string, patch: object) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(deploymentId)) throw new Error('Owned clean-room deployment required');
    await this.compose(['exec', '-T', 'litellm', 'python', '-c', `
import os, ssl, urllib.request
deployment_id, payload = ${JSON.stringify([deploymentId, JSON.stringify(patch)])}
request = urllib.request.Request(
    'https://localhost:4000/model/' + deployment_id + '/update',
    data=payload.encode(),
    headers={'Authorization': 'Bearer ' + os.environ['LITELLM_MASTER_KEY'], 'Content-Type': 'application/json'},
    method='PATCH',
)
with urllib.request.urlopen(request, context=ssl.create_default_context(cafile='/test-native/ca.crt'), timeout=15) as result:
    assert result.status == 200
`]);
  }
  async setOwnedCountCredential(deploymentId: string, enabled: boolean) {
    if (!this.countCredentialRevocationEnabled) throw new Error('Owned clean-room count credential scenario required');
    await this.patchOwnedDeployment(deploymentId, enabled
      ? { litellm_params: { api_key: 'oidc/google/daswork-count-fixture' } }
      : { litellm_params_to_remove: ['api_key'] });
  }
  async probeOriginalDesktopCount(model: string, path: '/responses/input_tokens' | '/v1/responses/input_tokens',
    id: string, whileCredentialHeld: () => Promise<void>) {
    if (!this.countCredentialRevocationEnabled || !this.budgetIngress || !this.tlsRoot || !/^[a-f0-9-]{36}$/.test(id))
      throw new Error('Owned clean-room count credential scenario required');
    const root = join(this.tlsRoot, 'session-faults');
    await writeFile(join(root, 'count-credential-arm'), id, { flag: 'wx' });
    const [reply, barrier] = await Promise.allSettled([
      this.budgetIngress.probeCount(path, model, id),
      (async () => {
        try {
          await expect.poll(() => readFile(join(root, id + '.credential-arrived'), 'utf8').catch(() => ''),
            { timeout: 15_000 }).toBe(id);
          await whileCredentialHeld();
        } finally {
          await writeFile(join(root, id + '.credential-release'), '');
        }
      })()
    ]);
    if (barrier.status === 'rejected') throw barrier.reason;
    if (reply.status === 'rejected') throw reply.reason;
    const sends = await readFile(join(root, id + '.count-sends'), 'utf8').catch(error => {
      if (error?.code === 'ENOENT') return '';
      throw error;
    });
    return { ...reply.value, actualSends: sends.trim().split('\n').filter(Boolean).length };
  }
  async probeOriginalDesktopRetry(model: string) {
    if (!this.retryRevocationEnabled || !this.budgetIngress || !this.tlsRoot)
      throw new Error('Owned clean-room retry revocation scenario required');
    await writeFile(join(this.tlsRoot, 'session-faults', 'retry-revocation-once'), '', { flag: 'wx' });
    return this.budgetIngress.probeResponses(model, 'Owned retry revocation probe', 16, true);
  }
  async probeOriginalDesktopPolicy(model: string) {
    if (!this.cleanRoom || process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO !== 'WRITER_TREE_HISTORY' || !this.budgetIngress)
      throw new Error('Owned clean-room access update scenario required');
    const { status, errorType } = await this.budgetIngress.probeResponses(model, 'Owned post-revocation probe', 16);
    return { status, errorType };
  }
  override async stop() {
    try {
      await this.budgetIngress?.close();
    } finally {
      await super.stop();
    }
  }
}

export async function verifyNativeProfileSession({ page, deployment, checkpoint, proof, afterLogout, additionalPages = [] }: {
  page: Page; deployment: NativeProfileDeployment; checkpoint(name: string): void; proof: Record<string, any>;
  afterLogout?(): Promise<void>;
  additionalPages?: Page[];
}) {
  expect(deployment.profileEvidence.actualProductionComposeUsed).toBe(true);
  Object.assign(proof, deployment.profileEvidence);
  const backendId = await deployment.compose(['ps', '-q', 'backend']);
  const actualProfiles = await deployment.docker(['inspect', '--format',
    '{{range .Config.Env}}{{if eq (index (split . "=") 0) "SPRING_PROFILES_ACTIVE"}}{{.}}{{end}}{{end}}', backendId]);
  expect(actualProfiles).toBe('SPRING_PROFILES_ACTIVE=management,enterprise,enterprise-native');
  const calls = async () => ((await deployment.compose(['logs', '--no-color', 'litellm']))
    .match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  const baseline = await calls();
  checkpoint('actual-production-compose-profile-normal-login-key-and-desktop-chat');
  const pages = [page, ...additionalPages];
  for (const desktop of pages) {
    await desktop.getByRole('button', { name: '账户', exact: true }).click();
    await desktop.getByRole('button', { name: '退出登录', exact: true }).click();
    await expect(desktop.getByLabel('账号', { exact: true })).toBeVisible();
  }
  await afterLogout?.();
  await expect.poll(() => deployment.sql(
    "select count(*) = " + pages.length + " and bool_and(cleanup_state='CONFIRMED') from enterprise_ai_session_key"
  ), { timeout: 45_000 }).toBe('t');
  expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_desktop_session where revoked_at is not null'))
    .toBe(String(pages.length));
  expect(await calls()).toBe(baseline);
  proof.logoutOriginalKeyCleanupConfirmed = true;
  proof.logoutAddedModelCalls = 0;
  proof.accepted = true;
  checkpoint('actual-production-profile-desktop-logout-revokes-original-key-without-inference');
}

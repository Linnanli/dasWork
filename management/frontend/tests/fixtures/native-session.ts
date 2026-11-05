import { execFile } from 'node:child_process';
import { X509Certificate, createHash, randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { test as base, execute, expect, password } from './enterprise.js';
import { calendarEnabled, NativeCalendarClock } from './native-calendar-clock.js';
import { NativeManagementDeployment } from './native-management.js';

const run = promisify(execFile);

/** Reuses native TLS/source verification and owned cleanup. No admission, permission or budget adapter is mocked. */
export class NativeSessionDeployment extends NativeManagementDeployment {
  calendar?: NativeCalendarClock;
  calendarDependency?: Record<string, unknown>;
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
        ...(calendarEnabled() && (this.env as NodeJS.ProcessEnv).TEST_CALENDAR_CLOCK_ROOT
          ? ['-f', 'testing/compose.native-calendar.yml']
          : []),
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
  override async reset() {
    const gitScenario = (process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO ?? '').startsWith('GIT_');
    if (!calendarEnabled() && !gitScenario) { await super.reset(); return; }
    // Only this isolated fixture is reset. Stop startup workers before truncating its business seed data.
    const marker = calendarEnabled() ? 'NATIVE_CALENDAR_SETUP' : 'NATIVE_GIT_SETUP';
    console.log(marker + ' stop-backend-before-owned-reset');
    await this.compose(['stop', 'backend']);
    await super.reset();
    console.log(marker + ' owned-reset-complete');
    await this.compose(['start', 'backend']);
    await this.waitReady();
    console.log(marker + ' backend-ready-after-owned-reset');
  }
  protected override async beforeBackendStart() {
    if (!this.tlsRoot) throw new Error('Native TLS fixture unavailable');
    const env = this.env as NodeJS.ProcessEnv;
    if (calendarEnabled()) {
      this.calendar = new NativeCalendarClock(this.tlsRoot);
      const prepared = await this.calendar.prepare();
      expect(await this.docker(['image', 'inspect', '--format', '{{.Architecture}}', env.TEST_NATIVE_IMAGE!])).toBe(
        prepared.dependency.architecture
      );
      env.TEST_CALENDAR_CLOCK_ROOT = prepared.root;
      this.calendarDependency = prepared.dependency;
    }
    const config = JSON.parse(env.TEST_NATIVE_MANAGEMENT_JSON!);
    await mkdir(join(this.tlsRoot, 'session-faults'), { mode: 0o700 });
    if (process.env.MANAGEMENT_NATIVE_SESSION_FAULTS === 'true')
      config.enterprise['desktop-session-duration-seconds'] = 90;
    const tlsPassword = env.TEST_NATIVE_TLS_PASSWORD!;
    await run(
      this.openssl,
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
  async pinSyntheticCurrentPrice(entries: Record<string, unknown>[]) {
    if (!this.tlsRoot) throw new Error('Owned TLS fixture unavailable');
    const enterpriseId = await this.sql(
      'select public_id::text from enterprise_ai_desktop_identity where instance_id=1'
    );
    const observedAt = this.calendar
      ? Date.parse(
          await this.sql('select to_char(clock_timestamp() at time zone \'UTC\',\'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\')')
        )
      : Date.now();
    const raw = JSON.stringify({
      schemaVersion: 2,
      kind: 'DASWORK_NATIVE_CNY_PRICE_SOURCE_V2',
      enterpriseId,
      revision: 'explicit-synthetic-session-chain',
      issuedAt: new Date(observedAt - 60_000).toISOString(),
      validUntil: new Date(observedAt + 3_600_000).toISOString(),
      prices: [],
      currentPrices: entries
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
  private budgetRecoveryFile(name: string) {
    if (process.env.MANAGEMENT_NATIVE_BUDGET_RECOVERY !== 'true' || !this.tlsRoot)
      throw new Error('Explicit owned budget recovery fixture required');
    return join(this.tlsRoot, 'session-faults', name);
  }
  async setBudgetRecoveryFault(fault: { nativeId: string; mode: 'READ_AFTER_WRITE' | 'MASK_ACK' } | null) {
    const path = this.budgetRecoveryFile('budget-recovery-fault.json');
    if (fault) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(fault.nativeId)) throw new Error('Invalid owned budget subject');
      await writeFile(path, JSON.stringify(fault), { mode: 0o600 });
    } else await rm(path, { force: true });
  }
  async budgetRecoveryObservations(): Promise<
    {
      nativeId: string;
      action: 'WRITE' | 'READ';
      nativeStatus: number | null;
      deliveredStatus: number;
      injected: boolean;
    }[]
  > {
    const raw = await readFile(this.budgetRecoveryFile('budget-recovery-observations.jsonl'), 'utf8').catch(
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
  private faultPath(name: string) {
    if (
      !this.tlsRoot ||
      (process.env.MANAGEMENT_NATIVE_SESSION_FAULTS !== 'true' &&
        process.env.MANAGEMENT_NATIVE_SESSION_ACCESS !== 'true' &&
        process.env.MANAGEMENT_NATIVE_BUDGET_CYCLE !== 'true' &&
        !['SECURITY_REVOCATION', 'PROVIDER_RECOVERY', 'GIT_FAULTS', 'LONG_QUEUE', 'GOAL_STEER', 'COMMAND_TOOLS', 'HOST_TOOLS', 'COMPACTION'].includes(process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO ?? ''))
    )
      throw new Error('Explicit owned session fault fixture required');
    return join(this.tlsRoot, 'session-faults', name);
  }
  async armInferenceGate() {
    const id = randomUUID();
    await writeFile(this.faultPath('arm.json'), JSON.stringify({ id }), { mode: 0o600 });
    return id;
  }
  async maskProviderCredentialAcknowledgement() {
    if (process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO !== 'PROVIDER_RECOVERY')
      throw new Error('Explicit owned provider recovery fixture required');
    await writeFile(this.faultPath('provider-credential-mask-ack'), '', { mode: 0o600 });
  }
  async providerRecoveryObservations(name: 'upstream-auth' | 'credential-writes') {
    if (process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO !== 'PROVIDER_RECOVERY')
      throw new Error('Explicit owned provider recovery fixture required');
    const raw = await readFile(this.faultPath('provider-' + name + '.jsonl'), 'utf8').catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
      throw error;
    });
    return raw.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  }
  async gateArrived(id: string) {
    return readFile(this.faultPath(id + '.arrived')).then(
      () => true,
      () => false
    );
  }
  async releaseInferenceGate(id: string) {
    await writeFile(this.faultPath(id + '.release'), '', { mode: 0o600 });
  }
  async armGitStreamGate() {
    if (process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO !== 'GIT_FAULTS')
      throw new Error('Explicit owned Git stream fixture required');
    const id = randomUUID();
    await writeFile(this.faultPath('git-stream-arm.json'), JSON.stringify({ id }), { mode: 0o600 });
    return id;
  }
  async gitPartialStreamArrived(id: string) {
    return readFile(this.faultPath(id + '.git-partial')).then(() => true, () => false);
  }
  async releaseGitStreamGate(id: string) {
    await writeFile(this.faultPath(id + '.git-release'), '', { mode: 0o600 });
  }
  async armLongQueueStreamGate() {
    if (process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO !== 'LONG_QUEUE')
      throw new Error('Explicit owned long queue stream fixture required');
    const id = randomUUID();
    await writeFile(this.faultPath('long-queue-arm.json'), JSON.stringify({ id }), { mode: 0o600 });
    return id;
  }
  async armGoalStreamGate() {
    if (process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO !== 'GOAL_STEER')
      throw new Error('Explicit owned Goal and steer stream fixture required');
    const id = randomUUID();
    await writeFile(this.faultPath('goal-stream-arm.json'), JSON.stringify({ id }), { mode: 0o600 });
    return id;
  }
  async armNativeCommandTool(mode: 'allow' | 'deny', workspace: string) {
    if (process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO !== 'COMMAND_TOOLS')
      throw new Error('Explicit owned native command scenario required');
    const id = randomUUID();
    await writeFile(this.faultPath('native-command-arm.json'), JSON.stringify({ id, mode, workspace }), { mode: 0o600 });
    return id;
  }
  async nativeCommandObservation(id: string, stage: 'selected' | 'result') {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid owned native command identity');
    try {
      const value = JSON.parse(await readFile(this.faultPath(id + '.native-command-' + stage + '.json'), 'utf8'));
      if (stage === 'result') return value;
      const { id: identity, mode, callId, toolName, phase } = value;
      return { id: identity, mode, callId, toolName, phase };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }
  async armNativeCompaction() {
    if (process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO !== 'COMPACTION')
      throw new Error('Explicit owned native compaction scenario required');
    const id = randomUUID();
    await writeFile(this.faultPath('native-compaction-arm.json'), JSON.stringify({ id }), { mode: 0o600 });
    return id;
  }
  async nativeCompactionObservation(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid owned native compaction identity');
    try {
      return JSON.parse(await readFile(this.faultPath(id + '.native-compaction-state.json'), 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }
  async armNativeHostTool(mode: 'attached' | 'detached', input: { workspace: string; sessionId: string; marker: string }) {
    if (process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO !== 'HOST_TOOLS')
      throw new Error('Explicit owned native host scenario required');
    const id = randomUUID();
    await writeFile(this.faultPath('native-host-arm.json'), JSON.stringify({ id, mode, ...input }), { mode: 0o600 });
    return id;
  }
  async nativeHostObservation(id: string, stage: 'selected' | 'result') {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid owned native host identity');
    try {
      const value = JSON.parse(await readFile(this.faultPath(id + '.native-host-' + stage + '.json'), 'utf8'));
      if (stage === 'result') return value;
      const { id: identity, mode, callId, toolName, phase } = value;
      return { id: identity, mode, callId, toolName, phase };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }
  async goalStreamArrived(id: string) {
    try { await readFile(this.faultPath(id + '.goal-partial')); return true; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }
  async releaseGoalStreamGate(id: string) {
    await writeFile(this.faultPath(id + '.goal-release'), '', { mode: 0o600 });
  }
  async longQueueStreamState(id: string, stage: 'arrived' | 'settled') {
    try { return JSON.parse(await readFile(this.faultPath(id + '.long-' + stage), 'utf8')); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError) return null;
      throw error;
    }
  }
  async releaseLongQueueStreamGate(id: string) {
    await writeFile(this.faultPath(id + '.long-release'), '', { mode: 0o600 });
  }
  async armBudgetResponseGate() {
    if (
      process.env.MANAGEMENT_NATIVE_SESSION_BUDGET !== 'true' &&
      process.env.MANAGEMENT_NATIVE_BUDGET_CYCLE !== 'true'
    )
      throw new Error('Explicit owned budget attribution fixture required');
    const id = randomUUID();
    await writeFile(this.faultPath('budget-response-arm.json'), JSON.stringify({ id }), { mode: 0o600 });
    return id;
  }
  async budgetUpstreamArrived(id: string) {
    return readFile(this.faultPath(id + '.upstream-arrived')).then(
      () => true,
      () => false
    );
  }
  async releaseBudgetResponseGate(id: string) {
    await writeFile(this.faultPath(id + '.upstream-release'), '', { mode: 0o600 });
  }
  async budgetCycleTick(phase: 'BEFORE' | 'AFTER', boundary: string) {
    if (process.env.MANAGEMENT_NATIVE_BUDGET_CYCLE !== 'true')
      throw new Error('Explicit owned budget cycle fixture required');
    const id = randomUUID();
    const marker = this.faultPath('budget-cycle-tick.json');
    const pending = marker + '.' + id + '.tmp';
    await writeFile(pending, JSON.stringify({ id, phase, boundary }), { mode: 0o600 });
    await rename(pending, marker);
    let result: Record<string, any> | undefined;
    await expect
      .poll(
        async () => {
          result = await readFile(this.faultPath(id + '.budget-cycle-done'), 'utf8').then(
            raw => JSON.parse(raw),
            (error: NodeJS.ErrnoException) => {
              if (error.code === 'ENOENT') return undefined;
              throw error;
            }
          );
          return result?.state;
        },
        { timeout: 45_000, message: 'Actual registered reset job completes under the owned reset-only clock' }
      )
      .not.toBeUndefined();
    expect(result?.state, JSON.stringify(result)).toBe('FINISHED');
    return result!;
  }
  async gateResult(id: string): Promise<{
    status: number;
    sessionCheckRejected: boolean;
    nativeAuthenticationRejected: boolean;
    nativeModelAuthorizationRejected: boolean;
    nativeBudgetRejected?: boolean;
  } | null> {
    return readFile(this.faultPath(id + '.done'), 'utf8').then(
      value => JSON.parse(value),
      () => null
    );
  }
  async setDeleteUnavailable(blocked: boolean) {
    if (blocked) await writeFile(this.faultPath('delete-unavailable'), '', { mode: 0o600 });
    else await rm(this.faultPath('delete-unavailable'), { force: true });
  }
  async restrictTeamModels(teamId: string, organizationId: string, routes: string[]) {
    if (process.env.MANAGEMENT_NATIVE_SESSION_ACCESS !== 'true')
      throw new Error('Explicit owned authorization fixture required');
    const result = await this.compose(
      [
        'exec',
        '-T',
        'native-management',
        '/app/.venv/bin/python',
        '-c',
        `
import json,os,ssl,sys,urllib.request
from uuid import uuid4
if (os.environ.get('DASWORK_NATIVE_SESSION_CHAIN_TEST') != '1'
        or os.environ.get('DASWORK_NATIVE_SESSION_ACCESS_TEST') != 'true'
        or os.environ.get('DASWORK_NATIVE_CONTRACT_MOCK_LICENSE') != '1'):
    raise RuntimeError('Owned Team setup requires explicit isolated access fixture')
context = ssl.create_default_context(cafile='/test-native/ca.crt')
target = json.load(sys.stdin)
def call(action, body):
    request = urllib.request.Request('https://localhost:4000/daswork/native-team-permission' + action,
        data=json.dumps(body).encode(), headers={'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + os.environ['LITELLM_MASTER_KEY']}, method='POST')
    with urllib.request.urlopen(request, context=context, timeout=30) as response:
        return json.load(response)
ready = call(':ready', {'schemaVersion':1, 'requestId':str(uuid4())})
if ready['state'] != 'READY':
    raise RuntimeError('Owned Team writer not ready')
result = call(':write', {'schemaVersion':1, 'requestId':str(uuid4()),
    'expectedProcessId':ready['processId'], 'intentId':str(uuid4()), 'sendToken':str(uuid4()), 'scope':target})
if result['state'] != 'SUCCEEDED' or result['nativeStatus'] != 200:
    raise RuntimeError('Owned Team setup not confirmed: ' + result['state'])
print(json.dumps({name:result[name] for name in ('processId','intentId','state','nativeStatus')}))
      `
      ],
      JSON.stringify({ teamId, organizationId, routes })
    );
    return JSON.parse(result);
  }
  async setKeyUpdateRejection(sessionRef: string | null, step: 'ALL' | 'RESTRICT' | 'FINAL' = 'ALL') {
    if (process.env.MANAGEMENT_NATIVE_SESSION_ACCESS !== 'true')
      throw new Error('Explicit owned authorization fixture required');
    if (sessionRef === null) await rm(this.faultPath('key-update-reject.json'), { force: true });
    else {
      if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(sessionRef))
        throw new Error('Invalid owned session reference');
      await writeFile(this.faultPath('key-update-reject.json'), JSON.stringify({ sessionRef, step }), { mode: 0o600 });
    }
  }
  async keyUpdateObservations(): Promise<
    { sessionRef: string; status: number | null; injected: boolean; step?: 'RESTRICT' }[]
  > {
    const raw = await readFile(this.faultPath('key-update-observations.jsonl'), 'utf8').catch(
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
  async setKeyResultUnavailable(sessionRef: string | null) {
    if (process.env.MANAGEMENT_NATIVE_SESSION_ACCESS !== 'true')
      throw new Error('Explicit owned authorization fixture required');
    if (sessionRef === null) await rm(this.faultPath('key-result-unavailable.json'), { force: true });
    else {
      if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(sessionRef))
        throw new Error('Invalid owned session reference');
      await writeFile(this.faultPath('key-result-unavailable.json'), JSON.stringify({ sessionRef }), { mode: 0o600 });
    }
  }
  async keyResultObservations(): Promise<
    {
      sessionRef: string;
      intentId: string;
      processId: string;
      action: ':write' | ':observe';
      originalState: string;
      nativeStatus: number | null;
      deliveredStatus: number;
    }[]
  > {
    const raw = await readFile(this.faultPath('key-result-observations.jsonl'), 'utf8').catch(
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
  /** Explicit native-management expiry fault; never a Java production update or renewal path. */
  async shortenNativeKeyForFault(sessionRef: string) {
    if (!/^[a-f0-9-]{36}$/.test(sessionRef)) throw new Error('Invalid owned session reference');
    const fingerprint = await this.sql(
      "select native_fingerprint from enterprise_ai_session_key where session_ref='" + sessionRef + "'"
    );
    const script = [
      'import json,os,re,ssl,sys,urllib.request',
      'key=json.load(sys.stdin)["fingerprint"]',
      'assert re.fullmatch("[a-f0-9]{64}",key)',
      'context=ssl.create_default_context(cafile="/test-native/ca.crt")',
      'request=urllib.request.Request("https://localhost:4000/key/update",data=json.dumps({"key":key,"duration":"1s"}).encode(),headers={"Content-Type":"application/json","Authorization":"Bearer "+os.environ["LITELLM_MASTER_KEY"]})',
      'with urllib.request.urlopen(request,context=context,timeout=10) as response: print(json.dumps({"status":response.status}))'
    ].join('\n');
    return JSON.parse(
      await this.compose(['exec', '-T', 'native-management', 'python', '-c', script], JSON.stringify({ fingerprint }))
    );
  }
  async nativeKeyFacts(sessionRef: string) {
    if (!/^[a-f0-9-]{36}$/.test(sessionRef)) throw new Error('Invalid owned session reference');
    const fingerprint = await this.sql(
      "select native_fingerprint from enterprise_ai_session_key where session_ref='" + sessionRef + "'"
    );
    if (!/^[a-f0-9]{64}$/.test(fingerprint)) throw new Error('Owned native Key not observed');
    return JSON.parse(
      await this.nativeSql(
        'select row_to_json(x) from (select count(*) as count,max(extract(epoch from (expires-clock_timestamp()))) as remaining from "LiteLLM_VerificationToken" where token=\'' +
          fingerprint +
          "') x"
      )
    );
  }
}

export const test = base.extend<{}, { deployment: NativeSessionDeployment }>({
  deployment: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use, workerInfo) => {
      const deployment = process.env.MANAGEMENT_NATIVE_MULTI === 'true'
        ? new (await import('./native-multi-deployment.js')).NativeMultiDeployment()
        : process.env.MANAGEMENT_NATIVE_PROFILE === 'true'
          ? new (await import('./native-profile-deployment.js')).NativeProfileDeployment()
          : new NativeSessionDeployment();
      let ready = false;
      try {
        await deployment.start();
        ready = true;
        await use(deployment);
      } catch (failure) {
        const gitScenario = !ready && (process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO ?? '').startsWith('GIT_');
        const multiScenario = process.env.MANAGEMENT_NATIVE_MULTI === 'true';
        if (calendarEnabled() || gitScenario || multiScenario) {
          let logs = await deployment
            .compose(['logs', '--no-color', '--tail', '250', 'backend', 'redis', 'delivery-redis', ...(gitScenario ? ['native-management'] : []), ...(multiScenario ? ['native-management', 'native-peer', 'native-redis', 'native-multi-gateway'] : [])])
            .catch(() => 'Owned startup logs unavailable');
          if (gitScenario) {
            const id = await deployment.compose(['ps', '-q', 'native-management']).catch(() => '');
            if (/^[a-f0-9]{64}$/.test(id))
              logs += '\nOwned native health: ' + await deployment.docker(['inspect', '--format', '{{json .State.Health}}', id]).catch(() => 'unavailable');
          }
          for (const secret of [
            password,
            ...Object.entries(deployment.env)
              .filter(([key]) => /PASSWORD|SECRET|KEY|JSON/.test(key))
              .map(([, value]) => value)
          ]) {
            if (secret && secret.length >= 8) logs = logs.replaceAll(secret, '[REDACTED]');
          }
          await mkdir(workerInfo.project.outputDir, { recursive: true });
          if (multiScenario) logs = logs.replace(/sk-[A-Za-z0-9_-]+/g, '<redacted>').replace(/Bearer\s+[^\s"']+/gi, 'Bearer <redacted>');
          await writeFile(join(workerInfo.project.outputDir, multiScenario ? 'owned-multi-native-failure-logs.txt' : gitScenario ? 'owned-git-startup-failure-logs.txt' : 'owned-calendar-failure-logs.txt'), logs);
        }
        throw failure;
      } finally {
        await deployment.stop();
      }
    },
    { scope: 'worker', timeout: 480_000 }
  ]
});
export { expect };

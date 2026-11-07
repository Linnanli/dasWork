import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { loginPage, password } from '../fixtures/enterprise.js';
import { verifyNativeBudgetCycle } from '../fixtures/native-budget-cycle.js';
import { verifyNativeDailyWriter } from '../fixtures/native-daily-writer.js';
import { verifyNativeGitRaces } from '../fixtures/native-git-races.js';
import { verifyNativeGitFaults } from '../fixtures/native-git-faults.js';
import { verifyNativeGoalSteer } from '../fixtures/native-goal-steer.js';
import { verifyNativeCommandTools } from '../fixtures/native-command-tools.js';
import { verifyNativeHostTools } from '../fixtures/native-host-tools.js';
import { prepareNativeMcpTools, verifyNativeMcpTools, collectNativeMcpCleanup } from '../fixtures/native-mcp-tools.js';
import { verifyNativeCompaction } from '../fixtures/native-compaction.js';
import { verifyNativeColdHistory } from '../fixtures/native-cold-history.js';
import { verifyNativeProfileSession, type NativeProfileDeployment } from '../fixtures/native-profile-deployment.js';
import { verifyNativeProfileBudget } from '../fixtures/native-profile-budget.js';
import { verifyNativeProfileSessionRecovery } from '../fixtures/native-profile-session-recovery.js';
import { verifyNativeProfileLogoutRecovery } from '../fixtures/native-profile-logout-recovery.js';
import { verifyNativeProfileLogoutRejection } from '../fixtures/native-profile-logout-rejection.js';
import { verifyNativeWriterTreeHistory } from '../fixtures/native-writer-tree-history.js';
import { verifyNativeProviderRecovery } from '../fixtures/native-provider-recovery.js';
import { verifyNativeModelControls } from '../fixtures/native-model-controls.js';
import { prepareNativeGitRepository, verifyNativeGitSession } from '../fixtures/native-git-session.js';
import { verifyNativeLogWriter } from '../fixtures/native-log-writer.js';
import { verifyNativeLongQueue } from '../fixtures/native-long-queue.js';
import { verifyNativeStopIsolation } from '../fixtures/native-stop-isolation.js';
import { verifyNativeSecurityRevocation } from '../fixtures/native-security-revocation.js';
import { test, expect } from '../fixtures/native-session.js';

test.skip(process.env.MANAGEMENT_NATIVE_SESSION !== 'true', 'Explicit owned native desktop chain only');

const faults = process.env.MANAGEMENT_NATIVE_SESSION_FAULTS === 'true';
const access = process.env.MANAGEMENT_NATIVE_SESSION_ACCESS === 'true';
const budget = process.env.MANAGEMENT_NATIVE_SESSION_BUDGET === 'true';
const logWriter = process.env.MANAGEMENT_NATIVE_LOG_WRITER === 'true';
const budgetCycle = process.env.MANAGEMENT_NATIVE_BUDGET_CYCLE === 'true';
const calendar = process.env.MANAGEMENT_NATIVE_CALENDAR === 'true';
const calendarScenario = process.env.MANAGEMENT_NATIVE_CALENDAR_SCENARIO ?? 'BUDGET_CYCLE';
const sessionScenario = process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO ?? 'DEFAULT';
if (!['DEFAULT', 'SECURITY_REVOCATION', 'GIT_COMMIT_MESSAGE', 'GIT_FAULTS', 'GIT_RACES', 'LONG_QUEUE', 'GOAL_STEER', 'COMMAND_TOOLS', 'HOST_TOOLS', 'COMPACTION', 'PROVIDER_RECOVERY', 'MODEL_CONTROLS', 'COLD_HISTORY', 'NATIVE_PROFILE', 'MCP_TOOLS', 'STOP_ISOLATION'].includes(sessionScenario)) throw new Error('Unknown native session scenario');
const securityRevocation = sessionScenario === 'SECURITY_REVOCATION';
const gitCommitMessage = sessionScenario === 'GIT_COMMIT_MESSAGE';
const gitFaults = sessionScenario === 'GIT_FAULTS';
const gitRaces = sessionScenario === 'GIT_RACES';
const longQueue = sessionScenario === 'LONG_QUEUE';
const goalSteer = sessionScenario === 'GOAL_STEER';
const commandTools = sessionScenario === 'COMMAND_TOOLS';
const hostTools = sessionScenario === 'HOST_TOOLS';
const compaction = sessionScenario === 'COMPACTION';
const providerRecovery = sessionScenario === 'PROVIDER_RECOVERY';
const modelControls = sessionScenario === 'MODEL_CONTROLS';
const coldHistory = sessionScenario === 'COLD_HISTORY';
const nativeProfile = sessionScenario === 'NATIVE_PROFILE';
const nativeProfileScenario = process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO ?? 'NORMAL';
if (!['NORMAL', 'BUDGET_RECOVERY', 'SESSION_CHECK_RECOVERY', 'WRITER_TREE_HISTORY', 'LOGOUT_RECOVERY', 'LOGOUT_REJECTION'].includes(nativeProfileScenario)
  || (process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO && !nativeProfile))
  throw new Error('Select an explicit supported native profile scenario');
const nativeProfileBudget = nativeProfile && nativeProfileScenario === 'BUDGET_RECOVERY';
const nativeProfileSessionRecovery = nativeProfile && nativeProfileScenario === 'SESSION_CHECK_RECOVERY';
const nativeWriterTreeHistory = nativeProfile && nativeProfileScenario === 'WRITER_TREE_HISTORY';
const nativeProfileLogoutRecovery = nativeProfile && nativeProfileScenario === 'LOGOUT_RECOVERY';
const nativeProfileLogoutRejection = nativeProfile && nativeProfileScenario === 'LOGOUT_REJECTION';
if ((nativeProfileBudget || nativeProfileSessionRecovery || nativeWriterTreeHistory || nativeProfileLogoutRecovery || nativeProfileLogoutRejection) && process.env.MANAGEMENT_NATIVE_PRODUCTION_IMAGES !== 'true')
  throw new Error('Production recovery scenarios require immutable production images');
const mcpTools = sessionScenario === 'MCP_TOOLS';
const stopIsolation = sessionScenario === 'STOP_ISOLATION';
if (stopIsolation && (process.env.MANAGEMENT_NATIVE_PROFILE === 'true' || faults || access || budget || logWriter || budgetCycle || calendar))
  throw new Error('Stop isolation requires an independent owned normal-duration session scenario');
if (mcpTools && (process.env.MANAGEMENT_NATIVE_PROFILE === 'true' || faults || access || budget || logWriter || budgetCycle || calendar))
  throw new Error('MCP tools require an independent owned normal-duration session scenario');
if (nativeProfile && (process.env.MANAGEMENT_NATIVE_PROFILE !== 'true' || faults || access || budget || logWriter || budgetCycle || calendar))
  throw new Error('Run the production native profile independently');
if (coldHistory && (faults || access || budget || logWriter || budgetCycle || calendar))
  throw new Error('Run the native cold history scenario independently');
if (modelControls && (faults || access || budget || logWriter || budgetCycle || calendar))
  throw new Error('Run the native model controls scenario independently');
if (providerRecovery && (faults || access || budget || logWriter || budgetCycle || calendar))
  throw new Error('Run the native provider recovery scenario independently');
const gitScenario = gitCommitMessage || gitFaults || gitRaces;
if (gitScenario && (faults || access || budget || logWriter || budgetCycle || calendar))
  throw new Error('Run the default-duration Git session scenario independently');
if (longQueue && (faults || access || budget || logWriter || budgetCycle || calendar))
  throw new Error('Run the default-duration long queue scenario independently');
if (compaction && (faults || access || budget || logWriter || budgetCycle || calendar))
  throw new Error('Run the default-duration native compaction scenario independently');
if (hostTools && (faults || access || budget || logWriter || budgetCycle || calendar))
  throw new Error('Run the default-duration native host tool scenario independently');
if (commandTools && (faults || access || budget || logWriter || budgetCycle || calendar))
  throw new Error('Run the default-duration native command scenario independently');
if (goalSteer && (faults || access || budget || logWriter || budgetCycle || calendar))
  throw new Error('Run the default-duration Goal and steer scenario independently');
if (securityRevocation && (faults || access || budget || logWriter || budgetCycle || calendar))
  throw new Error('Run the default-duration security revocation scenario independently');
if (!['BUDGET_CYCLE', 'DAILY_WRITER'].includes(calendarScenario) || (!calendar && calendarScenario !== 'BUDGET_CYCLE'))
  throw new Error('Unknown or non-calendar native calendar scenario');
if (calendar && !budgetCycle) throw new Error('Calendar fixture requires the owned budget cycle mode');
if (
  budgetCycle &&
  (faults || access || budget || logWriter || process.env.MANAGEMENT_NATIVE_BUDGET_RECOVERY === 'true')
)
  throw new Error('Run the reset-only native cycle clock independently of other modes');
if (logWriter && (faults || access || budget))
  throw new Error('Run the native log writer check with the default positive session only');
if (faults && access) throw new Error('Run session expiry faults and authorization updates independently');
if (budget && (!access || faults))
  throw new Error('Budget attribution requires the owned default-duration access mode');
// Apply the existing scenario budget before per-test enterprise setup starts.
test.describe.configure({ timeout: securityRevocation || budget || access || longQueue || goalSteer || commandTools || hostTools || mcpTools || stopIsolation || compaction || providerRecovery || modelControls || nativeWriterTreeHistory ? 900_000 : faults || budgetCycle || gitScenario ? 600_000 : 420_000 });
test(
  stopIsolation
    ? 'actual native Stop interrupts only the selected conversation while a background turn keeps the original session Key'
    : mcpTools
    ? 'actual manual MCP tools and optional outage keep the original Desktop session and ordinary chat'
    : nativeProfile
    ? nativeProfileBudget
      ? 'actual production images reject zero budget and recover the original Desktop Key and thread before logout cleanup'
      : nativeProfileSessionRecovery
      ? 'actual production images reject session-check outage and recover the original Desktop Key and thread before logout cleanup'
      : nativeWriterTreeHistory
      ? 'actual production writer preserves recorded ancestor Tags across a department tree move and current history grant revocation'
      : nativeProfileLogoutRecovery
      ? 'actual production logout revokes the session while native delete fails and retries cleanup of the original Key without inference'
      : nativeProfileLogoutRejection
      ? 'actual production session Hook rejects a received app-server request after logout while original native Key cleanup is pending'
      : 'actual production Compose native profile supports original Desktop session inference and logout cleanup'
    : coldHistory
    ? 'actual cold Main history, Goal and enterprise catalog reads keep the original session and resume without replay'
    : modelControls
    ? 'actual default and current model enable races preserve grants and original session Key'
    : providerRecovery
    ? 'actual credential update and explicit Provider recovery preserve selected model and session boundaries'
    : compaction
    ? 'actual native auto-compaction and history retain original session Key across restart'
    : hostTools
    ? 'actual native host tools read owned terminal output and retain original session Key across restart'
    : commandTools
    ? 'actual native command approval, refusal and history retain the original session Key without replay'
    : goalSteer
    ? 'actual Desktop Goal continuation and running-turn steer preserve the original native session Key'
    : longQueue
    ? 'actual Desktop active stream exceeds 300 seconds and queued continuation keeps the original session Key'
    : gitRaces
    ? 'actual Desktop Git before-send and completed-native cancellation never commit or replay'
    : gitFaults
    ? 'actual Desktop one-shot Git cancellation, lifecycle, timeout and app-server crash never commit or replay'
    : gitCommitMessage
    ? 'actual Desktop one-shot Git generation shares the native session Key and never recovers after restart'
    : securityRevocation
    ? 'actual Desktop logout, disable and password reset revoke original session Keys without affecting independent sessions'
    : budgetCycle
    ? calendar
      ? calendarScenario === 'DAILY_WRITER'
        ? 'actual Desktop daily writer and Java distinguish native date labels from Shanghai log dates'
        : 'actual Desktop writer and Java budget form cross the same isolated container calendar month'
      : 'actual Desktop request settles after the registered native budget job crosses a controlled month boundary'
    : logWriter
      ? 'actual Desktop native log writer reaches private Java read and fixed-employee personnel page'
      : budget
        ? 'actual Desktop original Keys retain historical costs and enforce enterprise, user and three department budget levels'
        : access
          ? 'actual Desktop multi-client original Keys survive partial department update and administrator retry'
          : faults
            ? 'actual Desktop short-session expiry, native expiry, Hook outage and logout cleanup faults'
            : 'employee login delivers one native 24-hour Key and actual Desktop chat uses native authentication and session Hook',
  async ({ admin, deployment, page: managementPage }, testInfo) => {
    const scenarioStartedAt = Date.now();
    const proof: Record<string, any> = {
      scope:
        'actual Java/native/Hook/Electron/Main/preload/Renderer/pinned app-server; explicit mock enterprise licence and synthetic provider',
      formalAcceptance: false,
      paidSupplierCalls: 0,
      costCny: '0.00',
      checkpoints: [],
      positiveInferenceAccepted: false,
      faultMatrixAccepted: false,
      accessUpdatesAccepted: false,
      budgetAttributionAccepted: false,
      budgetMatrixAccepted: false,
      configuredDurationSeconds: faults ? 90 : 86400
    };
    const checkpoint = (value: string) => {
      proof.checkpoints.push(value);
      const elapsedMs = Date.now() - scenarioStartedAt;
      (proof.checkpointTimings ??= []).push({ checkpoint: value, elapsedMs });
      console.log('NATIVE_SESSION_TIMING ' + JSON.stringify({ checkpoint: value, elapsedMs }));
      console.log('NATIVE_SESSION_CHECKPOINT ' + value);
    };
    const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
    const native = async (method: string, path: string, body?: object, expected = 200) => {
      const response = await fetch(deployment.baseURL + '/api/enterprise/ai' + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1',
          Authorization: 'Bearer ' + admin.token
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(60_000)
      });
      const value = await response.json();
      expect(response.status, method + ' ' + path + ': ' + (value.errorCode ?? value.code)).toBe(expected);
      return value.data;
    };
    let app: ElectronApplication | undefined;
    const clients: ElectronApplication[] = [];
    let backendPaused = false;
    let activeGate: string | undefined;
    let activeBudgetGate: string | undefined;
    const root = await mkdtemp(join(tmpdir(), 'daswork-native-session-desktop-'));
    try {
      const historyParents = nativeWriterTreeHistory
        ? { original: await admin.department('HISTORY-OLD'), destination: await admin.department('HISTORY-NEW') } : null;
      const budgetParent = budget ? await admin.department('SESSION-PARENT') : historyParents?.original ?? null;
      const department = await admin.department('SESSION', budgetParent ? { parentId: budgetParent.id } : {});
      const employee = await admin.person('native.employee', department.id);
      await admin.activate(employee);
      checkpoint('real-business-employee-active');
      const rootDepartment = await deployment.sql('select root_dept_id::text from enterprise_instance where id=1');
      const provision = async (subject: string, subjectId: string) => {
        const mapping = await native(
          'POST',
          '/native-subjects',
          {
            ...contract,
            commandId: randomUUID(),
            reason: '显式隔离会话整链主体',
            subject,
            subjectId,
            initialBudgetAction: subject === 'USER' ? 'REMOVE' : 'LIMIT',
            initialLimit: subject === 'USER' ? null : '1'
          },
          201
        );
        await native(
          'POST',
          '/native-subjects/' + mapping.id + ':provision',
          { ...contract, commandId: randomUUID(), reason: '显式隔离原生主体初始化', expectedVersion: mapping.version },
          202
        );
        const observed = await native('GET', '/native-subjects/' + mapping.id);
        if (gitCommitMessage || gitFaults || gitRaces) {
          (proof.subjectProvisionObservations ??= []).push({
            subject, state: observed.subject.state,
            steps: observed.steps.map((step: { action: string; state: string }) => ({ action: step.action, state: step.state }))
          });
        }
        expect(observed.subject.state, 'native subject ' + subject).toBe('VERIFIED');
      };
      await provision('ORGANIZATION', '1');
      await provision('DEPARTMENT', rootDepartment);
      if (budgetParent) await provision('DEPARTMENT', budgetParent.id);
      if (historyParents) await provision('DEPARTMENT', historyParents.destination.id);
      await provision('DEPARTMENT', department.id);
      await provision('USER', employee.id);
      const destination = access
        ? await admin.department('SESSION-DEST', budgetParent ? { parentId: budgetParent.id } : {})
        : null;
      if (destination) await provision('DEPARTMENT', destination.id);
      checkpoint('actual-native-budget-subjects-verified');

      const provider = await admin.post('/enterprise/ai/providers', {
        commandId: randomUUID(),
        reason: '显式本地合成来源',
        name: '会话整链本地来源',
        protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
        endpoint: 'https://api.provider.test/v1'
      });
      await native('PUT', '/providers/' + provider.id + '/credentials', {
        ...contract,
        reason: '本地合成凭据',
        apiKey: 'native-price-fixture'
      });
      const configureModel = async (displayName: string) => {
        const model = await admin.post('/enterprise/ai/models', {
          commandId: randomUUID(),
          reason: '显式本地会话整链',
          alias: 'session-' + randomUUID().slice(0, 8),
          displayName
        });
        const path = '/models/' + model.id + '/configuration';
        const priceSource = '显式本地合成价格，不证明真实供应商人民币费用';
        const saved = await native('PUT', path, {
          ...contract,
          commandId: randomUUID(),
          reason: '隔离会话模型配置',
          expectedVersion: model.version,
          mapping: {
            providerId: provider.id,
            providerConfigVersion: '1',
            upstreamModel: 'session-synthetic',
            upstreamVersionOrAlias: 'session-synthetic-v1',
            inputTypes: ['TEXT'],
            contextTokens: 128000,
            maxOutputTokens: 4096,
            requiredCapabilities: []
          },
          pricing: {
            currency: 'CNY',
            changes: {
              input_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '1.01' },
              output_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '2.02' }
            }
          },
          priceSource
        });
        expect(saved.state).toBe('SAVED');
        const sample = await native('GET', path + '/effective-cost');
        expect(sample.state).toBe('AVAILABLE');
        expect(sample.pricing).toEqual({ input_cost_per_token: '0.00000101', output_cost_per_token: '0.00000202' });
        const schema = JSON.parse(
          await readFile(
            new URL(
              '../../../backend/ruoyi-admin/src/main/resources/native/litellm-pricing-schema-v1.json',
              import.meta.url
            ),
            'utf8'
          )
        );
        const pricingDigest = createHash('sha256')
          .update(
            'LITELLM_NATIVE_OBSERVED_PRICING_V1\n' +
              schema.catalogSha256 +
              '\n{"input_cost_per_token":0.00000101,"output_cost_per_token":0.00000202}\n'
          )
          .digest('hex');
        const priceEntry = {
          modelId: model.id,
          providerId: provider.id,
          providerConfigVersion: '1',
          upstreamModel: 'openai/session-synthetic',
          priceSource,
          pricingDigest,
          sourceDigests: [createHash('sha256').update(priceSource).digest('hex')],
          currency: 'CNY',
          coverage: 'ALL_APPLICABLE_NATIVE_COST_FIELDS'
        };
        return { model, path, saved, priceEntry };
      };
      const primary = await configureModel('本地会话整链模型');
      const secondary = access || providerRecovery || modelControls ? await configureModel('本地会话保留模型') : null;
      const configurations = secondary ? [primary, secondary] : [primary];
      const { model } = primary;
      await deployment.pinSyntheticCurrentPrice(configurations.map(value => value.priceEntry));
      for (const { path, saved } of configurations) {
        const health = await native('POST', path + '/health', {
          ...contract,
          commandId: randomUUID(),
          reason: '明确当前基础检查',
          expectedVersion: saved.modelVersion,
          configurationCommandId: saved.commandId
        });
        expect(health.state).toBe('PASSED');
      }
      await loginPage(managementPage, 'test.admin');
      await managementPage.goto('/admin/models?tab=providers&providerId=' + provider.id);
      await managementPage.getByRole('button', { name: '启用 Provider', exact: true }).click();
      const enableDialog = managementPage.getByRole('dialog', { name: '启用 Provider', exact: true });
      await enableDialog.getByLabel('核对模型', { exact: true }).click();
      await managementPage.getByText('本地会话整链模型', { exact: true }).last().click();
      await enableDialog.getByLabel('启用原因', { exact: true }).fill('明确本地 Provider 启用，不隐式启用模型');
      const providerResponse = managementPage.waitForResponse(
        response =>
          new URL(response.url()).pathname.endsWith('/providers/' + provider.id + '/enable') &&
          response.request().method() === 'POST'
      );
      await enableDialog.getByRole('button', { name: '确认启用 Provider', exact: true }).click();
      const providerResult = await providerResponse;
      const providerPayload = await providerResult.json();
      proof.providerEnable = {
        status: providerResult.status(),
        code: providerPayload.errorCode ?? providerPayload.code,
        message: providerPayload.msg ?? providerPayload.message,
        blockedReasons: providerPayload.details?.blockedReasons
      };
      expect(providerResult.status(), JSON.stringify(proof.providerEnable)).toBe(200);
      expect(providerPayload.data?.state, JSON.stringify(proof.providerEnable)).toBe('ENABLED');
      await expect(enableDialog).toBeHidden({ timeout: 30_000 });
      expect((await admin.get('/enterprise/ai/providers/' + provider.id)).state).toBe('ENABLED');
      expect((await admin.get('/enterprise/ai/models/' + model.id)).enabled).toBe(false);
      checkpoint('actual-management-provider-enable-without-model-activation');
      for (const { path, saved } of configurations) {
        const qualification = await native('GET', path + '/qualification');
        proof.qualification = qualification;
        expect(qualification.state, qualification.blockedReasons.join(',')).toBe('CONFIGURATION_READY');
        const enabled = await native('POST', path + '/enable', {
          ...contract,
          commandId: randomUUID(),
          reason: '明确本地模型启用',
          expectedVersion: qualification.modelVersion,
          configurationCommandId: saved.commandId
        });
        expect(enabled.state).toBe('CONFIRMED');
      }
      const grant = await admin.get('/enterprise/ai/grants/ENTERPRISE/1');
      const selection = {
        expectedVersion: grant.version,
        allowMode: 'EXPLICIT',
        allowModelIds: configurations.map(value => value.model.id),
        denyModelIds: []
      };
      const preview = await admin.post('/enterprise/ai/grants:preview', {
        subjectType: 'ENTERPRISE',
        subjectId: '1',
        ...selection
      });
      await native('PUT', '/grants/ENTERPRISE/1', {
        ...selection,
        commandId: randomUUID(),
        reason: '明确授予会话模型',
        previewId: preview.previewId
      });
      checkpoint('current-model-qualified-enabled-and-granted');

      const desktop = fileURLToPath(new URL('../../../../desktop-app/', import.meta.url));
      const requireDesktop = createRequire(join(desktop, 'package.json'));
      const executablePath: unknown = requireDesktop('electron');
      if (typeof executablePath !== 'string') throw new Error('Real Electron unavailable');
      const version = await promisify(execFile)(join(desktop, 'node_modules/.bin/codex'), ['--version']);
      const manifest = JSON.parse(
        await readFile(join(desktop, 'vendors/codex-app-server-client/protocol-manifest.json'), 'utf8')
      );
      expect(version.stdout.trim()).toBe('codex-cli ' + manifest.schemaGenerator.version);
      proof.appServerVersion = version.stdout.trim();
      const nativeRequire = createRequire(join(desktop, 'node_modules/@openai/codex/bin/codex.js'));
      const triples: Record<string, [string, string]> = {
        'darwin-arm64': ['darwin-arm64', 'aarch64-apple-darwin'],
        'darwin-x64': ['darwin-x64', 'x86_64-apple-darwin'],
        'linux-arm64': ['linux-arm64', 'aarch64-unknown-linux-musl'],
        'linux-x64': ['linux-x64', 'x86_64-unknown-linux-musl']
      };
      const target = triples[process.platform + '-' + process.arch];
      if (!target) throw new Error('Owned POSIX native fixture platform unavailable');
      const nativeBinary = await realpath(
        join(
          dirname(nativeRequire.resolve('@openai/codex-' + target[0] + '/package.json')),
          'vendor',
          target[1],
          'bin/codex'
        )
      );
      proof.appServerBinarySha256 = createHash('sha256')
        .update(await readFile(nativeBinary))
        .digest('hex');
      const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
      const launcher = join(root, 'native-app-server');
      const rpcGateScript = fileURLToPath(new URL('../fixtures/native-git-rpc-gate.mjs', import.meta.url));
      const observerScript = fileURLToPath(new URL('../fixtures/native-app-server-observer.mjs', import.meta.url));
      proof.nativeAuthObserverSha256 = createHash('sha256').update(await readFile(observerScript)).digest('hex');
      proof.nativeAuthClassifierSha256 = createHash('sha256').update(await readFile(
        fileURLToPath(new URL('../fixtures/native-auth-diagnostics.mjs', import.meta.url)))).digest('hex');
      if (process.env.MANAGEMENT_NATIVE_AUTH_CORRELATION === 'true')
        proof.nativeAuthCorrelationSha256 = createHash('sha256').update(await readFile(
          fileURLToPath(new URL('../fixtures/native-auth-correlation.mjs', import.meta.url)))).digest('hex');
      if (gitRaces) {
        await mkdir(join(root, 'rpc-gates'), { mode: 0o700 });
        proof.gitRpcGateScriptSha256 = createHash('sha256').update(await readFile(rpcGateScript)).digest('hex');
      }
      const ca = join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'ca.crt');
      await writeFile(
        launcher,
        '#!/bin/sh\nif [ "$1" = "--version" ]; then exec ' +
          quote(nativeBinary) +
          ' --version; fi\nprintf \'%s\\n\' "$$" >> ' +
          quote(join(root, 'native-pids')) +
          '\nSSL_CERT_FILE=' +
          quote(ca) +
          ' MANAGEMENT_NATIVE_SESSION=true' +
          (process.env.MANAGEMENT_NATIVE_AUTH_CORRELATION === 'true' ? ' MANAGEMENT_NATIVE_AUTH_CORRELATION=true' : '') +
          (gitRaces ? ' MANAGEMENT_NATIVE_SESSION_SCENARIO=GIT_RACES' : '') +
          ' exec ' +
          [process.execPath, gitRaces ? rpcGateScript : observerScript, root, nativeBinary].map(quote).join(' ') +
          (compaction ? ' -c model_auto_compact_token_limit=100000' : '') +
          ' "$@"\n',
        { mode: 0o700 }
      );
      await chmod(launcher, 0o700);
      await Promise.all(['profile', 'codex', 'documents', 'workspace'].map(name => mkdir(join(root, name))));
      if (gitScenario) await prepareNativeGitRepository(join(root, 'workspace'));
      const env = Object.fromEntries(
        Object.entries({
          ...process.env,
          CODEX_APP_SERVER_BIN: launcher,
          PATH: join(desktop, 'node_modules/.bin') + delimiter + process.env.PATH,
          CODEX_HOME: join(root, 'codex'),
          CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
          DASWORK_ENTERPRISE_API_BASE_URL: deployment.backendURL,
          DASWORK_E2E_USER_DATA_DIR: join(root, 'profile'),
          DASWORK_E2E_DOCUMENTS_DIR: join(root, 'documents'),
          ...(access || securityRevocation || gitFaults || gitRaces || longQueue || goalSteer || commandTools || hostTools || compaction || coldHistory || nativeProfile || mcpTools || stopIsolation ? { CODEX_ASP_DEBUG_PACKETS: '1' } : {}),
          SSL_CERT_FILE: join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'ca.crt')
        }).filter((entry): entry is [string, string] =>
          typeof entry[1] === 'string' && !(gitScenario && entry[0].startsWith('GIT_')))
      );
      const launchClient = async (suffix: string) => {
        if (suffix)
          await Promise.all(
            ['profile', 'codex', 'documents', 'workspace'].map(name => mkdir(join(root, name + suffix)))
          );
        const client = await _electron.launch({
          executablePath,
          args: ['.'],
          cwd: desktop,
          env: {
            ...env,
            CODEX_HOME: join(root, 'codex' + suffix),
            DASWORK_E2E_USER_DATA_DIR: join(root, 'profile' + suffix),
            DASWORK_E2E_DOCUMENTS_DIR: join(root, 'documents' + suffix)
          }
        });
        clients.push(client);
        if (modelControls) await client.evaluate(() => {
          const observed: { status: number; code?: string | number; modelIds?: string[]; defaultModelId?: string | null }[] = [];
          (globalThis as any).nativeModelControlsCatalogObservations = observed;
          const original = globalThis.fetch.bind(globalThis);
          globalThis.fetch = async (...args) => {
            const response = await original(...args);
            if (new URL(response.url).pathname.endsWith('/desktop/ai/models')) {
              const payload = await response.clone().json().catch(() => ({}));
              observed.push({ status: response.status, code: payload.errorCode ?? payload.code,
                modelIds: payload.data?.models?.map((model: { id: string }) => model.id),
                defaultModelId: payload.data?.defaultModelId });
            }
            return response;
          };
        });
        if (providerRecovery) await client.evaluate(() => {
          const observed: { status: number; code?: string | number; modelIds?: string[] }[] = [];
          (globalThis as any).providerRecoveryCatalogObservations = observed;
          const original = globalThis.fetch.bind(globalThis);
          globalThis.fetch = async (...args) => {
            const response = await original(...args);
            if (new URL(response.url).pathname.endsWith('/desktop/ai/models')) {
              const payload = await response.clone().json().catch(() => ({}));
              observed.push({ status: response.status, code: payload.errorCode ?? payload.code,
                modelIds: payload.data?.models?.map((model: { id: string }) => model.id) });
            }
            return response;
          };
        });
        if (access || securityRevocation || gitFaults || gitRaces || longQueue || goalSteer || commandTools || hostTools || compaction || coldHistory || nativeProfile || mcpTools || stopIsolation) {
          // Reuse Main's existing redacted packet logger. Keep public metadata only.
          const diagnostics = {
            client: clients.length,
            terminalEvents: [] as Record<string, unknown>[],
            protocolEvents: [] as Record<string, unknown>[],
            commandEvents: [] as Record<string, unknown>[],
            hostToolEvents: [] as Record<string, unknown>[],
            hostThreadEvents: [] as Record<string, unknown>[],
            hostApprovalRequests: 0,
            mcpToolEvents: [] as { method: string; server: string | null; tool: string | null; status: string | null }[],
            mcpManagementEvents: [] as Record<string, string | number | boolean | null>[],
            compactionEvents: [] as Record<string, unknown>[],
            agentDeltaCount: 0,
            workflowFailures: [] as Record<string, string>[],
            nativeStartupFailures: [] as { checkpoint: string; observedAt: string }[],
            helperProbes: [] as Record<string, string | number | boolean | null>[],
            droppedLongLines: 0,
            malformedPacketLines: 0
          };
          (proof.nativeDesktopDiagnostics ??= []).push(diagnostics);
          const mcpManagementRequests = new Map<string | number, string>();
          for (const stream of [client.process().stdout, client.process().stderr]) {
            let buffered = '';
            let warning = '';
            let mcpWarning = '';
            stream?.on('data', (chunk: Buffer) => {
              buffered += chunk.toString('utf8');
              let boundary: number;
              while ((boundary = buffered.indexOf('\n')) >= 0) {
                // oxlint-disable-next-line no-control-regex -- Strip ANSI colors from owned diagnostic output.
                const line = buffered.slice(0, boundary).replace(/\u001b\[[0-9;]*m/g, '');
                buffered = buffered.slice(boundary + 1);
                if (line.length > 65536) {
                  diagnostics.droppedLongLines++;
                  continue;
                }
                const probeMarker = 'DASWORK_TEST_HELPER_PROBE ';
                const mcpMarker = 'DASWORK_TEST_MCP_CONFIG ';
                if (mcpTools && line.startsWith(mcpMarker)) {
                  try {
                    diagnostics.mcpManagementEvents.push(JSON.parse(line.slice(mcpMarker.length)));
                    diagnostics.mcpManagementEvents = diagnostics.mcpManagementEvents.slice(-100);
                  } catch {
                    diagnostics.malformedPacketLines++;
                  }
                  continue;
                }
                if (line.startsWith(probeMarker)) {
                  try {
                    diagnostics.helperProbes.push(JSON.parse(line.slice(probeMarker.length)));
                    diagnostics.helperProbes = diagnostics.helperProbes.slice(-100);
                  } catch {
                    diagnostics.malformedPacketLines++;
                  }
                  continue;
                }
                const marker = line.indexOf('[codex packet]');
                if (marker >= 0) {
                  try {
                    const packet = JSON.parse(line.slice(marker + '[codex packet]'.length).trim());
                    const message = packet.message;
                    if (mcpTools) {
                      if (packet.direction === 'outbound' && ['initialize', 'config/read', 'config/batchWrite',
                        'config/mcpServer/reload', 'mcpServerStatus/list'].includes(message?.method)) {
                        mcpManagementRequests.set(message.id, message.method);
                        diagnostics.mcpManagementEvents.push({ method: message.method, stage: 'REQUEST' });
                      } else if (packet.direction === 'inbound' && mcpManagementRequests.has(message?.id)) {
                        const method = mcpManagementRequests.get(message.id)!;
                        mcpManagementRequests.delete(message.id);
                        const errorText = typeof message.error?.message === 'string' ? message.error.message : '';
                        const classes = Object.entries({ ALREADY_INITIALIZED: /already initialized/i,
                          NOT_INITIALIZED: /not initialized/i, TIMEOUT: /timed? out|timeout/i,
                          INVALID_CONFIGURATION: /invalid config|toml|parse.*config/i,
                          VERSION_CONFLICT: /version.*(?:conflict|mismatch)/i,
                          MISSING_PATH: /no such file|does not exist/i })
                          .filter(([, pattern]) => pattern.test(errorText)).map(([name]) => name);
                        diagnostics.mcpManagementEvents.push({ method, stage: message.error ? 'ERROR' : 'RESULT',
                          code: typeof message.error?.code === 'number' ? message.error.code : null,
                          classification: message.error ? classes.join(',') || 'OTHER_PROTOCOL_ERROR' : null });
                      }
                      diagnostics.mcpManagementEvents = diagnostics.mcpManagementEvents.slice(-100);
                    }
                    if (hostTools && packet.direction === 'outbound' && ['thread/start', 'thread/resume'].includes(message?.method)) {
                      const tools = message.params?.dynamicTools;
                      diagnostics.hostThreadEvents.push({
                        method: message.method,
                        hasDynamicTools: Object.hasOwn(message.params ?? {}, 'dynamicTools'),
                        nativeHostToolNames: Array.isArray(tools) ? tools.flatMap((tool: any) =>
                          tool?.type === 'namespace' && tool.name === 'daswork_app' && Array.isArray(tool.tools)
                            ? tool.tools.map((entry: any) => entry?.name).filter((name: unknown) =>
                              ['read_thread_terminal', 'load_workspace_dependencies'].includes(name as string)) : []) : []
                      });
                      diagnostics.hostThreadEvents = diagnostics.hostThreadEvents.slice(-100);
                    }
                    if (compaction && packet.direction === 'inbound' &&
                      ['item/started', 'item/completed'].includes(message?.method) && message.params?.item?.type === 'contextCompaction') {
                      diagnostics.compactionEvents.push({
                        method: message.method,
                        threadId: typeof message.params?.threadId === 'string' && /^[a-f0-9-]{36}$/.test(message.params.threadId)
                          ? message.params.threadId : null,
                        itemId: typeof message.params?.item?.id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(message.params.item.id)
                          ? message.params.item.id : null
                      });
                      diagnostics.compactionEvents = diagnostics.compactionEvents.slice(-100);
                    }
                    if (hostTools && packet.direction === 'inbound') {
                      if (typeof message?.method === 'string' && message.method.endsWith('/requestApproval'))
                        diagnostics.hostApprovalRequests++;
                      const item = message.params?.item;
                      if (message?.method === 'item/tool/call' ||
                        (['item/started', 'item/completed'].includes(message?.method) && item?.type === 'dynamicToolCall')) {
                        const value = message.method === 'item/tool/call' ? message.params : item;
                        diagnostics.hostToolEvents.push({
                          method: message.method,
                          threadId: typeof message.params?.threadId === 'string' && /^[a-f0-9-]{36}$/.test(message.params.threadId)
                            ? message.params.threadId : null,
                          namespace: value?.namespace === 'daswork_app' ? value.namespace : null,
                          tool: value?.tool === 'read_thread_terminal' ? value.tool : null,
                          success: typeof value?.success === 'boolean' ? value.success : null
                        });
                        diagnostics.hostToolEvents = diagnostics.hostToolEvents.slice(-100);
                      }
                    }
                    if ((goalSteer || commandTools || hostTools || compaction || coldHistory || nativeProfile || mcpTools || stopIsolation || securityRevocation) && ['inbound', 'outbound'].includes(packet.direction) && [
                      'initialize', 'thread/start', 'thread/resume', 'turn/start', 'turn/steer', 'turn/started', 'turn/completed',
                      ...(stopIsolation || securityRevocation || nativeProfileLogoutRejection ? ['turn/interrupt'] : []),
                      'thread/goal/set', 'thread/goal/clear', 'thread/goal/updated', 'thread/goal/cleared'
                    ].includes(message?.method)) {
                      const publicId = (value: unknown) => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value) ? value : null;
                      diagnostics.protocolEvents.push({
                        ...(securityRevocation || nativeProfileLogoutRejection ? { observedAt: Date.now() } : {}),
                        direction: packet.direction, method: message.method,
                        threadId: publicId(message.params?.threadId ?? message.params?.goal?.threadId),
                        turnId: publicId(message.params?.turn?.id ?? message.params?.expectedTurnId ?? (stopIsolation || securityRevocation || nativeProfileLogoutRejection ? message.params?.turnId : null))
                      });
                      diagnostics.protocolEvents = diagnostics.protocolEvents.slice(-200);
                    }
                    if (commandTools && packet.direction === 'inbound' && [
                      'item/started', 'item/completed', 'item/commandExecution/requestApproval'
                    ].includes(message?.method)) {
                      const item = message.params?.item;
                      if (message.method.endsWith('requestApproval') || item?.type === 'commandExecution') {
                        diagnostics.commandEvents.push({
                          method: message.method,
                          kind: item?.type === 'commandExecution' ? item.type : 'approval',
                          status: ['inProgress', 'completed', 'failed', 'declined'].includes(item?.status) ? item.status : null,
                          exitCode: Number.isInteger(item?.exitCode) ? item.exitCode : null
                        });
                        diagnostics.commandEvents = diagnostics.commandEvents.slice(-100);
                      }
                    }
                    if (mcpTools && packet.direction === 'inbound' &&
                      ['item/started', 'item/completed'].includes(message?.method) && message.params?.item?.type === 'mcpToolCall') {
                      const item = message.params.item;
                      diagnostics.mcpToolEvents.push({ method: message.method,
                        server: item.server === 'owned_mcp' ? item.server : null,
                        tool: ['echo_marker', 'fail_marker'].includes(item.tool) ? item.tool : null,
                        status: ['inProgress', 'completed', 'failed'].includes(item.status) ? item.status : null });
                      diagnostics.mcpToolEvents = diagnostics.mcpToolEvents.slice(-100);
                    }
                    if (message?.method === 'item/agentMessage/delta') diagnostics.agentDeltaCount++;
                    if (message?.method === 'turn/completed') {
                      const turn = message.params?.turn;
                      const info = turn?.error?.codexErrorInfo;
                      diagnostics.terminalEvents.push({
                        method: message.method,
                        ...(stopIsolation || nativeProfileBudget || nativeProfileSessionRecovery || nativeWriterTreeHistory || nativeProfileLogoutRecovery || nativeProfileLogoutRejection ? {
                          threadId: typeof message.params?.threadId === 'string' && /^[a-f0-9-]{36}$/.test(message.params.threadId)
                            ? message.params.threadId : null,
                          turnId: typeof turn?.id === 'string' && /^[a-f0-9-]{36}$/.test(turn.id) ? turn.id : null
                        } : {}),
                        status: ['completed', 'failed', 'interrupted'].includes(turn?.status) ? turn.status : 'UNKNOWN',
                        errorInfo:
                          typeof info === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(info)
                            ? info
                            : info && typeof info === 'object'
                              ? Object.keys(info).filter(key => /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(key)).slice(0, 8)
                              : null,
                        ...(goalSteer || commandTools || hostTools || compaction ? {
                          errorClassifications: [
                            'NATIVE_SESSION_CHECK_UNAVAILABLE', 'NATIVE_AUTHENTICATION_TERMINATED',
                            'NATIVE_BACKGROUND_NOT_SUPPORTED', 'NATIVE_REQUEST_HOLD_AUTHORITY_UNAVAILABLE',
                            'model_not_found', 'invalid_request_error'
                          ].filter(code => [turn?.error?.message, turn?.error?.additionalDetails]
                            .some(value => typeof value === 'string' && value.includes(code)))
                        } : {})
                      });
                      diagnostics.terminalEvents = diagnostics.terminalEvents.slice(-200);
                      console.log('NATIVE_SESSION_TERMINAL_METADATA ' + JSON.stringify({ client: diagnostics.client, ...diagnostics.terminalEvents.at(-1) }));
                    }
                  } catch {
                    diagnostics.malformedPacketLines++;
                  }
                }
                const startupFailure = line.match(/\[workbench-native\] (SOURCE_VALIDATION|HELPER_VERIFICATION|PRIVATE_LAYOUT|CREDENTIAL_CHANNEL|HELPER_PROBE|NATIVE_CONNECTION|SKILL_ROOTS|THREAD_RESUME|RESUME_SETTINGS|CLOSED_POSITION|THREAD_START)_FAILED\b/);
                if (startupFailure) {
                  diagnostics.nativeStartupFailures.push({ checkpoint: startupFailure[1], observedAt: new Date().toISOString() });
                  diagnostics.nativeStartupFailures = diagnostics.nativeStartupFailures.slice(-100);
                }
                if (mcpTools && line.includes('[plugin-center] IPC operation failed')) mcpWarning = line;
                else if (mcpWarning) mcpWarning += '\n' + line;
                if (mcpWarning && mcpWarning.includes('}')) {
                  const errorName = mcpWarning.match(/errorName: ['"](Error|TypeError|ZodError|JsonRpcError|CodexAppServerVersionUnsupportedError)['"]/)?.[1];
                  diagnostics.mcpManagementEvents.push({ method: 'plugin-center', stage: 'MAIN_ERROR',
                    errorName: errorName ?? 'OTHER_ERROR' });
                  diagnostics.mcpManagementEvents = diagnostics.mcpManagementEvents.slice(-100);
                  mcpWarning = '';
                }
                if (mcpWarning.length > 4096) mcpWarning = '';
                if (line.includes('[workbench-session]')) warning = line;
                else if (warning) warning += '\n' + line;
                if (warning && line.trim() === '}') {
                  const fields: Record<string, string> = {};
                  for (const key of ['checkpoint', 'category', 'bootstrapCheckpoint']) {
                    const value = warning.match(new RegExp(key + ": ['\"]([A-Z][A-Z0-9_]{0,100})['\"]"))?.[1];
                    if (value) fields[key] = value;
                  }
                  if (fields.category) diagnostics.workflowFailures.push(fields);
                  diagnostics.workflowFailures = diagnostics.workflowFailures.slice(-100);
                  warning = '';
                }
                if (warning.length > 4096) warning = '';
              }
              if (buffered.length > 65536) {
                buffered = '';
                diagnostics.droppedLongLines++;
              }
            });
          }
          // Observe the existing helper call without changing its environment, deadline,
          // arguments or result. No path, channel descriptor, output or Key is retained.
          await client.evaluate(() => {
            const { syncBuiltinESMExports } = process.getBuiltinModule('node:module')!;
            const childProcess = process.getBuiltinModule('node:child_process')!;
            const original = childProcess.execFile;
            const observed = function (this: unknown, ...args: any[]) {
              const parameters = args[1];
              const callbackIndex = args.length - 1;
              if (Array.isArray(parameters) && parameters.length === 2 &&
                /(?:^|[/\\])credential-helper\.mjs$/.test(parameters[0]) && parameters[1] === '--probe' &&
                typeof args[callbackIndex] === 'function') {
                const callback = args[callbackIndex];
                const started = performance.now();
                args[callbackIndex] = (error: any, stdout: unknown, stderr: unknown) => {
                  console.info('DASWORK_TEST_HELPER_PROBE ' + JSON.stringify({
                    elapsedMs: Math.round(performance.now() - started),
                    success: !error && stdout === 'READY\n' && stderr === '',
                    errorCode: typeof error?.code === 'number' ? error.code :
                      typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{0,50}$/.test(error.code) ? error.code : null,
                    signal: ['SIGTERM', 'SIGKILL'].includes(error?.signal) ? error.signal : null,
                    killed: error?.killed === true,
                    readyOutput: stdout === 'READY\n',
                    stderrEmpty: stderr === ''
                  }));
                  return callback(error, stdout, stderr);
                };
              }
              return Reflect.apply(original, this, args);
            };
            for (const symbol of Object.getOwnPropertySymbols(original))
              Object.defineProperty(observed, symbol, Object.getOwnPropertyDescriptor(original, symbol)!);
            childProcess.execFile = observed as typeof original;
            syncBuiltinESMExports();
          });
          if (mcpTools) await client.evaluate((_, packageFile) => {
            const { createRequire } = process.getBuiltinModule('node:module')!;
            const { AppServerClient } = createRequire(packageFile)('@daswork/codex-app-server-client');
            const original = AppServerClient.prototype.request;
            AppServerClient.prototype.request = async function (this: unknown, ...args: any[]) {
              const method = args[0];
              if (!['config/read', 'config/batchWrite', 'config/mcpServer/reload'].includes(method))
                return Reflect.apply(original, this, args);
              try {
                const result = await Reflect.apply(original, this, args);
                console.info('DASWORK_TEST_MCP_CONFIG ' + JSON.stringify({ method, stage: 'RESULT' }));
                return result;
              } catch (error: any) {
                const text = typeof error?.message === 'string' ? error.message : '';
                const classes = Object.entries({
                  VERSION_CONFLICT: /version.*(?:conflict|mismatch|changed)|expected.*version/i,
                  INVALID_CONFIGURATION: /invalid config|toml|parse.*config/i,
                  MISSING_PATH: /no such file|does not exist/i,
                  PERMISSION_DENIED: /permission denied|read.only/i,
                  TIMEOUT: /timed? out|timeout/i
                }).filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
                console.info('DASWORK_TEST_MCP_CONFIG ' + JSON.stringify({ method, stage: 'ERROR',
                  code: typeof error?.code === 'number' ? error.code : null,
                  classification: classes.join(',') || 'OTHER_PROTOCOL_ERROR' }));
                throw error;
              }
            };
          }, join(desktop, 'package.json'));
        }
        return client;
      };
      app = await launchClient('');
      if (calendar) {
        await app.evaluate((_, offset) => {
          const realNow = Date.now.bind(Date);
          (globalThis as any).dasworkCalendarRealNow = realNow;
          Date.now = () => realNow() + offset;
        }, deployment.calendar!.offsetMs);
        proof.desktopClockScope = 'MAIN_DATE_NOW_ONLY_TEST_INPUT';
      }
      const page = await app.firstWindow();
      await page.getByLabel('账号', { exact: true }).fill('native.employee');
      await page.getByLabel('密码', { exact: true }).fill(password);
      await page.getByRole('button', { name: '登录', exact: true }).click();
      await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
      await expect
        .poll(
          async () => {
            const state = (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state
              .modelCredential;
            proof.credential = { state: state?.state, reasonCode: state?.reasonCode };
            return state?.state;
          },
          { timeout: 30_000 }
        )
        .toBe('READY');
      const issued = JSON.parse(
        await deployment.sql(
          "select row_to_json(x) from (select count(*) as count,min((specification->>'durationSeconds')::bigint) as duration from enterprise_ai_session_key) x"
        )
      );
      expect(issued).toEqual({ count: 1, duration: faults ? 90 : 86400 });
      proof.sessionKey = issued;
      const nativeLifetime = Number(
        await deployment.nativeSql('select max(extract(epoch from (expires-now()))) from "LiteLLM_VerificationToken"')
      );
      expect(nativeLifetime).toBeGreaterThan(faults ? 80 : 86100);
      expect(nativeLifetime).toBeLessThanOrEqual(faults ? 90 : 86400);
      proof.nativeKeyRemainingSeconds = nativeLifetime;
      checkpoint('actual-desktop-login-native-key-ready');
      if (mcpTools) {
        proof.mcpTools = { accepted: false, ...await prepareNativeMcpTools(page, root) };
        checkpoint('manual-mcp-configured-through-existing-preload-main-api-before-thread-creation');
      }
      const beforeKeys = await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"');
      await page.evaluate(
        async sourceRoot => {
          await (window as any).desktopApp.projects.createLocalProject({
            name: '原生会话验收',
            sourceRoots: [sourceRoot]
          });
        },
        join(root, 'workspace')
      );
      await page.locator('[data-slot="model-selector-trigger"]').click();
      await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
      await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
      await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
      await page.getByRole('button', { name: '发送消息', exact: true }).click();
      await expect(page.getByText('session-chain-ok', { exact: true }).last()).toBeVisible({ timeout: 90_000 });
      expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe(beforeKeys);
      const logs = await deployment.compose(['logs', '--no-color', 'native-management']);
      proof.syntheticCalls = (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
      expect(proof.syntheticCalls).toBeGreaterThanOrEqual(2); // explicit health and actual chat
      for (const table of [
        'enterprise_ai_execution_instance',
        'enterprise_ai_task',
        'enterprise_ai_generation',
        'enterprise_ai_binding',
        'enterprise_ai_binding_lease',
        'enterprise_ai_native_credential'
      ])
        expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
      proof.positiveInferenceAccepted = true;
      checkpoint('actual-renderer-native-response-and-zero-legacy-writes');
      if (stopIsolation) {
        proof.stopIsolation = { accepted: false };
        await verifyNativeStopIsolation({ page, deployment, checkpoint, proof: proof.stopIsolation,
          diagnostics: () => proof.nativeDesktopDiagnostics ?? [],
          restart: async () => {
            await app!.close();
            clients.splice(clients.indexOf(app!), 1);
            app = await launchClient('');
            return app.firstWindow();
          } });
      }
      if (mcpTools) {
        await verifyNativeMcpTools({ page, root, deployment, checkpoint, proof: proof.mcpTools,
          diagnostics: () => proof.nativeDesktopDiagnostics ?? [],
          restart: async () => {
            await app!.close();
            clients.splice(clients.indexOf(app!), 1);
            app = await launchClient('');
            return app.firstWindow();
          } });
      }
      if (nativeProfile) {
        proof.nativeProfile = { accepted: false };
        if (nativeWriterTreeHistory) {
          proof.nativeProfile.writerTreeHistory = { accepted: false };
          await verifyNativeWriterTreeHistory({ page, managementPage, testInfo, deployment: deployment as NativeProfileDeployment,
            admin, employeeId: employee.id, departmentId: department.id, modelId: model.id,
            originalParentId: historyParents!.original.id, destinationParentId: historyParents!.destination.id,
            diagnostics: () => proof.nativeDesktopDiagnostics ?? [], checkpoint,
            proof: proof.nativeProfile.writerTreeHistory });
        }
        if (nativeProfileBudget) {
          proof.nativeProfile.budgetRecovery = { accepted: false };
          await verifyNativeProfileBudget({ page, deployment: deployment as NativeProfileDeployment, native,
            departmentId: department.id, diagnostics: () => proof.nativeDesktopDiagnostics ?? [],
            checkpoint, proof: proof.nativeProfile.budgetRecovery });
        }
        if (nativeProfileSessionRecovery) {
          proof.nativeProfile.sessionRecovery = { accepted: false };
          await verifyNativeProfileSessionRecovery({ page, deployment: deployment as NativeProfileDeployment,
            diagnostics: () => proof.nativeDesktopDiagnostics ?? [], onGate: id => { activeGate = id; },
            onBackendPaused: paused => { backendPaused = paused; }, checkpoint,
            proof: proof.nativeProfile.sessionRecovery });
        }
        if (nativeProfileLogoutRejection)
          await verifyNativeProfileLogoutRejection({ page, deployment: deployment as NativeProfileDeployment,
            diagnostics: () => proof.nativeDesktopDiagnostics ?? [], onGate: id => { activeGate = id; },
            checkpoint, proof: proof.nativeProfile });
        else if (nativeProfileLogoutRecovery)
          await verifyNativeProfileLogoutRecovery({ page, deployment: deployment as NativeProfileDeployment,
            checkpoint, proof: proof.nativeProfile });
        else
          await verifyNativeProfileSession({ page, deployment: deployment as NativeProfileDeployment,
            checkpoint, proof: proof.nativeProfile });
      }
      if (coldHistory) {
        proof.coldHistory = { accepted: false };
        await verifyNativeColdHistory({ page, deployment, checkpoint, proof: proof.coldHistory,
          restart: async () => {
            await app!.close();
            clients.splice(clients.indexOf(app!), 1);
            app = await launchClient('');
            return app.firstWindow();
          }
        });
      }
      if (modelControls) {
        proof.modelControls = { accepted: false };
        await verifyNativeModelControls({
          page, managementPage, deployment, admin, native, primary, secondary: secondary!, checkpoint,
          proof: proof.modelControls,
          catalog: async () => {
            await page.evaluate(() => (window as any).desktopApp.codex.listModels());
            return app!.evaluate(() => (globalThis as any).nativeModelControlsCatalogObservations.at(-1));
          }
        });
      }
      if (providerRecovery) {
        proof.providerRecovery = { accepted: false };
        await verifyNativeProviderRecovery({
          page, managementPage, deployment, admin, native, providerId: provider.id,
          primary, secondary: secondary!, checkpoint, proof: proof.providerRecovery,
          onGate: id => { activeGate = id; }
        });
      }
      if (compaction) {
        proof.compaction = { accepted: false, testOnlyAutoCompactTokenLimit: 100000 };
        await verifyNativeCompaction({
          page, deployment, checkpoint, proof: proof.compaction,
          diagnostics: () => proof.nativeDesktopDiagnostics,
          restart: async () => {
            await app!.close();
            clients.splice(clients.indexOf(app!), 1);
            app = await launchClient('');
            return app.firstWindow();
          }
        });
      }
      if (hostTools) {
        proof.hostTools = { accepted: false };
        await verifyNativeHostTools({
          page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.hostTools,
          diagnostics: () => proof.nativeDesktopDiagnostics,
          restart: async () => {
            await app!.close();
            clients.splice(clients.indexOf(app!), 1);
            app = await launchClient('');
            return app.firstWindow();
          }
        });
      }
      if (commandTools) {
        proof.commandTools = { accepted: false };
        await verifyNativeCommandTools({
          page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.commandTools,
          diagnostics: () => proof.nativeDesktopDiagnostics,
          restart: async () => {
            await app!.close();
            clients.splice(clients.indexOf(app!), 1);
            app = await launchClient('');
            return app.firstWindow();
          }
        });
      }
      if (goalSteer) {
        proof.goalSteer = { accepted: false };
        await verifyNativeGoalSteer({
          page, deployment, checkpoint, proof: proof.goalSteer,
          diagnostics: () => proof.nativeDesktopDiagnostics,
          restart: async () => {
            await app!.close();
            clients.splice(clients.indexOf(app!), 1);
            app = await launchClient('');
            return app.firstWindow();
          }
        });
      }
      if (longQueue) {
        proof.longQueue = { accepted: false };
        await verifyNativeLongQueue({
          page, deployment, checkpoint, proof: proof.longQueue,
          restart: async () => {
            await app!.close();
            clients.splice(clients.indexOf(app!), 1);
            app = await launchClient('');
            return app.firstWindow();
          }
        });
      }
      if (gitCommitMessage) {
        proof.gitSession = { accepted: false };
        await verifyNativeGitSession({
          page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.gitSession,
          restart: async () => {
            await app!.close();
            clients.splice(clients.indexOf(app!), 1);
            app = await launchClient('');
            return app.firstWindow();
          }
        });
      }
      if (gitFaults) {
        proof.gitFaults = { accepted: false };
        await verifyNativeGitFaults({
          page, workspace: join(root, 'workspace'), deployment, checkpoint, proof: proof.gitFaults,
          agentDeltaCount: () => (proof.nativeDesktopDiagnostics ?? []).reduce(
            (total: number, entry: { agentDeltaCount: number }) => total + entry.agentDeltaCount, 0),
          interruptAppServer: async () => {
            // The private launcher records only this fixture's app-server children. Never select by global process name.
            const owned = (await readFile(join(root, 'native-pids'), 'utf8')).trim().split(/\s+/).map(Number);
            const pid = owned.at(-1)!;
            expect(Number.isSafeInteger(pid) && pid > 1).toBe(true);
            const state = (await promisify(execFile)('ps', ['-p', String(pid), '-o', 'command='])).stdout.trim();
            expect(state.startsWith(nativeBinary + ' app-server')).toBe(true);
            process.kill(pid, 'SIGKILL');
            proof.gitFaults.ownedAppServerInterrupted = true;
          },
          restart: async () => {
            await app!.close();
            clients.splice(clients.indexOf(app!), 1);
            app = await launchClient('');
            return app.firstWindow();
          }
        });
      }
      if (gitRaces) {
        proof.gitRaces = { accepted: false };
        await verifyNativeGitRaces({
          page, workspace: join(root, 'workspace'), gateRoot: join(root, 'rpc-gates'), deployment,
          checkpoint, proof: proof.gitRaces,
          restart: async () => {
            await app!.close();
            clients.splice(clients.indexOf(app!), 1);
            app = await launchClient('');
            return app.firstWindow();
          }
        });
      }
      if (securityRevocation) {
        proof.securityRevocation = { accepted: false };
        await verifyNativeSecurityRevocation({
          deployment, admin, managementPage, primaryPage: page,
          employeeId: employee.id, departmentId: department.id, modelName: model.displayName,
          workspaceRoot: join(root, 'workspace'), launchClient,
          provisionUser: id => provision('USER', id),
          onGate: id => { activeGate = id; }, checkpoint, proof: proof.securityRevocation
        });
      }
      if (logWriter) {
        proof.logWriter = await verifyNativeLogWriter({
          deployment,
          admin,
          page: managementPage,
          employeeId: employee.id,
          departmentId: department.id,
          modelId: model.id,
          testInfo
        });
        checkpoint('actual-native-writer-to-personnel-log-read-and-browser');
      }
      if (budgetCycle) {
        proof.budgetCycle = await verifyNativeBudgetCycle({
          deployment,
          page,
          employeeId: employee.id,
          modelName: model.displayName,
          calendar: calendar
            ? {
                departmentId: department.id,
                managementPage,
                api: native,
                setDesktopTime: (offset: number) =>
                  app!.evaluate((_, value) => {
                    const realNow = (globalThis as any).dasworkCalendarRealNow;
                    Date.now = () => realNow() + value;
                  }, offset)
              }
            : undefined,
          testInfo
        });
        checkpoint(
          calendar
            ? 'actual-java-calendar-budget-form-and-late-app-server-writer'
            : 'actual-native-reset-job-and-late-app-server-response-under-reset-only-month-clock'
        );
        if (calendarScenario === 'DAILY_WRITER') {
          proof.dailyWriter = await verifyNativeDailyWriter({
            deployment,
            admin,
            desktopPage: page,
            managementPage,
            employeeId: employee.id,
            departmentId: department.id,
            modelId: model.id,
            modelName: model.displayName,
            cycleProof: proof.budgetCycle,
            testInfo
          });
          checkpoint('actual-daily-writer-native-labels-and-Shanghai-log-dates-remain-separate');
        }
      }
      if (access) {
        const before = JSON.parse(
          await deployment.nativeSql(
            'select row_to_json(x) from (select token,key_alias,expires,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken") x'
          )
        );
        expect(before.token).toMatch(/^[a-f0-9]{64}$/);
        expect(before.models).toHaveLength(2);
        const secondClient = await launchClient('-second');
        const secondPage = await secondClient.firstWindow();
        await secondPage.getByLabel('账号', { exact: true }).fill('native.employee');
        await secondPage.getByLabel('密码', { exact: true }).fill(password);
        await secondPage.getByRole('button', { name: '登录', exact: true }).click();
        await expect
          .poll(
            async () =>
              (await secondPage.evaluate(() => (window as any).desktopApp.enterprise.getState())).state.modelCredential
                ?.state,
            { timeout: 30_000 }
          )
          .toBe('READY');
        await secondPage.evaluate(
          async sourceRoot => {
            await (window as any).desktopApp.projects.createLocalProject({
              name: '第二客户端原生会话验收',
              sourceRoots: [sourceRoot]
            });
          },
          join(root, 'workspace-second')
        );
        const snapshots = async (): Promise<Record<string, any>[]> =>
          JSON.parse(
            await deployment.nativeSql(
              'select coalesce(json_agg(x order by x.token),\'[]\'::json) from (select token,key_alias,expires,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken") x'
            )
          );
        const originals = await snapshots();
        expect(originals).toHaveLength(2);
        const originalOldMembers = JSON.parse(
          await deployment.nativeSql(
            'select members_with_roles from "LiteLLM_TeamTable" where team_id=\'' + before.team_id + "'"
          )
        );
        const secondKey = originals.find(key => key.token !== before.token)!;
        expect(secondKey.token).toMatch(/^[a-f0-9]{64}$/);
        expect(secondKey.metadata.dw_session_ref).not.toBe(before.metadata.dw_session_ref);
        const javaSessions = async () =>
          JSON.parse(
            await deployment.sql(
              'select json_agg(x order by x.ref) from (select ref,auth_version,issued_at,expires_at,revoked_at from enterprise_ai_desktop_session where actor_id=' +
                employee.id +
                ') x'
            )
          );
        const originalJavaSessions = await javaSessions();
        expect(originalJavaSessions).toHaveLength(2);
        const primaryRoute = 'dw-model-' + model.id;
        const secondaryRoute = 'dw-model-' + secondary!.model.id;
        expect(before.models).toEqual([primaryRoute, secondaryRoute].sort());
        const snapshot = async () =>
          JSON.parse(
            await deployment.nativeSql(
              'select row_to_json(x) from (select token,key_alias,expires,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken" where token=\'' +
                before.token +
                "') x"
            )
          );
        const unchanged = async () => {
          const current = await snapshot();
          const all = await snapshots();
          expect(all).toHaveLength(2);
          for (const original of originals) {
            const same = all.find(key => key.token === original.token);
            expect(same).toBeDefined();
            for (const field of ['token', 'key_alias', 'expires', 'user_id', 'organization_id'])
              expect(same![field], field).toEqual(original[field]);
          }
          expect(await javaSessions()).toEqual(originalJavaSessions);
          expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('2');
          expect(
            await deployment.sql(
              'select bool_and(revoked_at is null and expires_at>clock_timestamp()) from enterprise_ai_desktop_session where actor_id=' +
                employee.id
            )
          ).toBe('t');
          for (const clientPage of [page, secondPage])
            expect(
              (await clientPage.evaluate(() => (window as any).desktopApp.enterprise.getState())).state.status
            ).toBe('authenticated');
          return current;
        };
        const calls = async () =>
          (
            (await deployment.compose(['logs', '--no-color', 'native-management'])).match(
              /DASWORK_SESSION_SYNTHETIC_CALL /g
            ) ?? []
          ).length;
        const conversation = async (name: string, reselect: boolean, clientPage: Page, initialName = name) => {
          await expect(clientPage.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, {
            timeout: 30_000
          });
          await clientPage
            .locator('[data-slot="codex-sidebar"]')
            .getByRole('button', { name: '新对话', exact: true })
            .click();
          await clientPage.locator('[data-slot="model-selector-trigger"]').click();
          await clientPage.getByRole('option', { name: initialName, exact: true }).click();
          const changed = clientPage.getByText(/模型授权或配置已变化，请刷新模型目录后重新选择。/).last();
          if (reselect) {
            await expect(changed).toBeVisible();
            await clientPage.locator('[data-slot="model-selector-trigger"]').click();
            await clientPage.getByRole('option', { name, exact: true }).click();
          }
          await expect(clientPage.locator('[data-slot="model-selector-trigger"]')).toContainText(name);
          await expect(changed).toHaveCount(0);
        };
        const send = async (clientPage = page) => {
          await clientPage
            .locator('.aui-lexical-input[contenteditable="true"]')
            .last()
            .fill('Reply with session-chain-ok.');
          await expect(clientPage.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
          await clientPage.getByRole('button', { name: '发送消息', exact: true }).click();
        };
        const success = async (name: string, reselect = false, clientPage = page, initialName = name) => {
          await conversation(name, reselect, clientPage, initialName);
          const previous = await calls();
          await send(clientPage);
          await expect(clientPage.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
          expect(await calls()).toBeGreaterThan(previous);
          await unchanged();
        };
        if (budget) {
          const nativeState = async () => {
            const state = JSON.parse(
              await deployment.nativeSql(`select json_build_object(
                'tags',(select json_agg(x order by x.tag_name) from
                  (select t.tag_name,t.spend,t.budget_id,b.max_budget,b.budget_duration,b.budget_reset_at
                   from "LiteLLM_TagTable" t join "LiteLLM_BudgetTable" b using(budget_id)) x),
                'organizations',(select json_agg(x order by x.organization_id) from
                  (select o.organization_id,o.spend,o.budget_id,b.max_budget,b.budget_duration,b.budget_reset_at
                   from "LiteLLM_OrganizationTable" o join "LiteLLM_BudgetTable" b using(budget_id)) x),
                'users',(select json_agg(x order by x.user_id) from
                  (select user_id,spend,max_budget,budget_duration,budget_reset_at from "LiteLLM_UserTable") x),
                'teams',(select json_agg(x order by x.team_id) from
                  (select team_id,spend,max_budget from "LiteLLM_TeamTable") x),
                'keys',(select json_agg(x order by x.token) from (select token,spend from "LiteLLM_VerificationToken") x),
                'logs',(select coalesce(json_agg(x order by x.request_id),'[]'::json) from
                  (select request_id,api_key,spend,prompt_tokens,completion_tokens,team_id,organization_id,"user",request_tags
                   from "LiteLLM_SpendLogs" where spend>0 and api_key in
                     (select token from "LiteLLM_VerificationToken")) x))`)
            );
            for (const row of state.logs) {
              if (typeof row.request_tags === 'string') row.request_tags = JSON.parse(row.request_tags);
              expect(Array.isArray(row.request_tags)).toBe(true);
            }
            proof.budgetObservedState = state;
            return state;
          };
          const tag = (state: any, name: string) => state.tags.find((row: any) => row.tag_name === name);
          const departmentTags = (row: any) =>
            row.request_tags.filter((name: string) => name.startsWith('dw-department-'));
          const oldTag = before.metadata.tags.at(-1);
          expect(oldTag).toBeTruthy();
          const expected = JSON.parse(
            await deployment.sql(
              "select row_to_json(x) from (select native_id,team_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" +
                destination!.id +
                ') x'
            )
          );
          const newTags = [...before.metadata.tags.slice(0, -1), expected.native_id];
          const accounted = async (count: number) => {
            await expect
              .poll(
                async () => {
                  const state = await nativeState();
                  if (state.logs.length !== count) return false;
                  for (const row of state.tags) {
                    const sum = state.logs
                      .filter((log: any) => log.request_tags.includes(row.tag_name))
                      .reduce((value: number, log: any) => value + log.spend, 0);
                    if (Math.abs(row.spend - sum) > 1e-12) return false;
                  }
                  for (const [rows, identity, logIdentity] of [
                    [state.organizations, 'organization_id', 'organization_id'],
                    [state.users.filter((row: any) => row.user_id === before.user_id), 'user_id', 'user'],
                    [state.teams, 'team_id', 'team_id'],
                    [state.keys, 'token', 'api_key']
                  ]) {
                    for (const row of rows) {
                      const sum = state.logs
                        .filter((log: any) => log[logIdentity] === row[identity])
                        .reduce((value: number, log: any) => value + log.spend, 0);
                      if (Math.abs(row.spend - sum) > 1e-12) return false;
                    }
                  }
                  return true;
                },
                { timeout: 45_000, intervals: [500, 1000, 2000] }
              )
              .toBe(true);
            return nativeState();
          };
          const initial = await accounted(1);
          expect(tag(initial, oldTag).spend).toBeGreaterThan(0);
          expect(tag(initial, expected.native_id).spend).toBe(0);
          proof.budgetInitial = initial;
          await conversation(primary.model.displayName, false, page);
          const sentBefore = await calls();
          activeBudgetGate = await deployment.armBudgetResponseGate();
          await send();
          await expect.poll(() => deployment.budgetUpstreamArrived(activeBudgetGate!), { timeout: 30_000 }).toBe(true);
          expect(await calls()).toBe(sentBefore + 1);
          expect((await nativeState()).logs).toEqual(initial.logs);
          checkpoint('original-request-admitted-and-sent-before-transfer-usage-held-at-synthetic-upstream');
          const person = await admin.get('/enterprise/people/' + employee.id);
          await admin.api('PUT', '/enterprise/people/' + employee.id, {
            commandId: randomUUID(),
            reason: '实际在途费用与原会话 Key 调岗验证',
            expectedVersion: person.version,
            name: person.name,
            departmentId: destination!.id
          });
          await expect
            .poll(
              async () =>
                (await snapshots()).map(key => ({ team: key.team_id, tags: key.metadata.tags, blocked: key.blocked })),
              { timeout: 45_000 }
            )
            .toEqual(originals.map(() => ({ team: expected.team_id, tags: newTags, blocked: false })));
          await unchanged();
          const held = await nativeState();
          expect(held.logs).toEqual(initial.logs);
          expect(held.tags).toEqual(initial.tags);
          proof.budgetTransferWhileResponseHeld = { keysMoved: 2, sameSessionsAndKeys: true, oldSpendUnchanged: true };
          await deployment.releaseBudgetResponseGate(activeBudgetGate);
          activeBudgetGate = undefined;
          await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
          const late = await accounted(2);
          const originalLate = late.logs.filter(
            (row: any) => !initial.logs.some((old: any) => old.request_id === row.request_id)
          );
          expect(originalLate).toHaveLength(1);
          expect(originalLate[0].team_id).toBe(before.team_id);
          expect(departmentTags(originalLate[0])).toEqual(before.metadata.tags);
          expect(originalLate[0].api_key).toBe(before.token);
          expect(originalLate[0].organization_id).toBe(before.organization_id);
          expect(originalLate[0].user).toBe(before.user_id);
          expect(tag(late, expected.native_id).spend).toBe(0);
          expect(tag(late, oldTag).spend - tag(initial, oldTag).spend).toBeCloseTo(originalLate[0].spend, 12);
          proof.budgetLateOriginalRequest = { log: originalLate[0], state: late };
          checkpoint('native-late-cost-after-original-key-transfer-retains-original-team-and-ancestor-tags');
          await success(primary.model.displayName, true, secondPage);
          const moved = await accounted(3);
          const newLog = moved.logs.filter(
            (row: any) => !late.logs.some((old: any) => old.request_id === row.request_id)
          );
          expect(newLog).toHaveLength(1);
          expect(newLog[0].team_id).toBe(expected.team_id);
          expect(departmentTags(newLog[0])).toEqual(newTags);
          expect(newLog[0].api_key).toBe(secondKey.token);
          expect(tag(moved, oldTag).spend).toBe(tag(late, oldTag).spend);
          expect(tag(moved, expected.native_id).spend).toBeCloseTo(newLog[0].spend, 12);
          for (const shared of before.metadata.tags.slice(0, -1))
            expect(tag(moved, shared).spend - tag(late, shared).spend).toBeCloseTo(newLog[0].spend, 12);
          proof.budgetNewPathRequest = { log: newLog[0], state: moved };
          type BudgetTarget = {
            subjectType: 'ENTERPRISE' | 'DEPARTMENT' | 'USER';
            subjectId: string;
            nativeId: string;
          };
          const budgetRow = (state: any, target: BudgetTarget) =>
            target.subjectType === 'DEPARTMENT'
              ? tag(state, target.nativeId)
              : target.subjectType === 'ENTERPRISE'
                ? state.organizations.find((row: any) => row.organization_id === target.nativeId)
                : state.users.find((row: any) => row.user_id === target.nativeId);
          const adjust = async (target: BudgetTarget, amount: string | null) => {
            const priorState = await nativeState();
            const prior = budgetRow(priorState, target);
            expect(prior).toBeTruthy();
            const path = '/budgets/' + target.subjectType + '/' + target.subjectId;
            const control = await native('GET', path + '/control');
            const proposal = {
              ...contract,
              expectedVersion: control.version,
              action: amount === null ? 'REMOVE' : 'LIMIT',
              maxBudget: amount
            };
            const preview = await native('POST', path + ':preview', proposal);
            (proof.budgetPreviews ??= []).push({ ...target, amount, control, preview });
            expect(preview.blockedReasons).toEqual([]);
            const accepted = await native(
              'POST',
              path + ':adjust',
              {
                ...proposal,
                commandId: randomUUID(),
                reason: '实际预算归属验证，不重置消费和周期',
                previewId: preview.previewId
              },
              202
            );
            await expect
              .poll(
                async () => {
                  const observed = await native('GET', path + '/control');
                  return observed.operationId === accepted.operationId && observed.writeState === 'VERIFIED';
                },
                { timeout: 45_000 }
              )
              .toBe(true);
            let completed: any;
            await expect
              .poll(
                async () => {
                  completed = await native('GET', '/operations/' + accepted.operationId);
                  return completed.state;
                },
                { timeout: 45_000 }
              )
              .toBe('SUCCEEDED');
            expect(completed.error ?? null).toBeNull();
            expect(completed.allowedActions).toEqual([]);
            const observed = await nativeState();
            const same = budgetRow(observed, target);
            const expectedState = structuredClone(priorState);
            budgetRow(expectedState, target).max_budget = amount === null ? null : Number(amount);
            expect(observed).toEqual(expectedState);
            (proof.budgetAdjustments ??= []).push({
              ...target,
              amount,
              operationId: accepted.operationId,
              completed,
              control: await native('GET', path + '/control'),
              observed: same
            });
            await unchanged();
          };
          const belowRecordedSpend = '0.000000001';
          const oldDepartmentTarget: BudgetTarget = {
            subjectType: 'DEPARTMENT',
            subjectId: department.id,
            nativeId: oldTag
          };
          const leafTarget: BudgetTarget = {
            subjectType: 'DEPARTMENT',
            subjectId: destination!.id,
            nativeId: expected.native_id
          };
          await adjust(oldDepartmentTarget, belowRecordedSpend);
          await success(primary.model.displayName, true, page);
          const oldLimited = await accounted(4);
          expect(tag(oldLimited, oldTag).spend).toBe(tag(late, oldTag).spend);
          checkpoint('new-department-request-allowed-while-old-department-budget-is-exceeded');
          const reject = async (target: BudgetTarget, amount: string, count: number) => {
            const prior = await accounted(count);
            await conversation(primary.model.displayName, false, page);
            const beforeRejected = await calls();
            activeGate = await deployment.armInferenceGate();
            await send();
            await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
            await deployment.releaseInferenceGate(activeGate);
            await expect.poll(() => deployment.gateResult(activeGate!), { timeout: 20_000 }).not.toBeNull();
            const rejected = (await deployment.gateResult(activeGate))!;
            proof.budgetRejection = rejected;
            expect(rejected.nativeBudgetRejected).toBe(true);
            expect(rejected.status).toBeGreaterThanOrEqual(400);
            expect(await calls()).toBe(beforeRejected);
            await unchanged();
            activeGate = undefined;
            const rejectedState = await accounted(count);
            expect(rejectedState).toEqual(prior);
            (proof.budgetRejections ??= []).push({
              ...target,
              amount,
              result: rejected,
              upstreamBefore: beforeRejected,
              upstreamAfter: await calls(),
              costedLogs: count
            });
          };
          await adjust(leafTarget, belowRecordedSpend);
          await reject(leafTarget, belowRecordedSpend, 4);
          await adjust(leafTarget, String(tag(initial, expected.native_id).max_budget));
          await success(primary.model.displayName, false, page);
          const restored = await accounted(5);
          expect(tag(restored, oldTag).spend).toBe(tag(late, oldTag).spend);
          for (const historical of late.logs)
            expect(restored.logs.find((row: any) => row.request_id === historical.request_id)).toEqual(historical);
          expect(restored.logs.filter((row: any) => row.team_id === expected.team_id)).toHaveLength(3);
          expect(restored.logs.filter((row: any) => row.team_id === before.team_id)).toHaveLength(2);
          proof.budgetAttributionAccepted = true;
          checkpoint('new-native-tag-budget-rejects-zero-upstream-and-explicit-increase-retains-spend-and-cycle');

          expect(newTags).toHaveLength(3);
          const rootTarget: BudgetTarget = {
            subjectType: 'DEPARTMENT',
            subjectId: rootDepartment,
            nativeId: newTags[0]
          };
          const targets: BudgetTarget[] = [
            { subjectType: 'ENTERPRISE', subjectId: '1', nativeId: before.organization_id },
            rootTarget,
            { subjectType: 'DEPARTMENT', subjectId: budgetParent!.id, nativeId: newTags[1] },
            { subjectType: 'USER', subjectId: employee.id, nativeId: before.user_id }
          ];
          proof.budgetHierarchy = { tags: newTags, targets: [...targets, leafTarget] };
          expect(new Set(restored.tags.map((row: any) => row.budget_id)).size).toBe(restored.tags.length);
          let acceptedRequests = 5;
          const recover = async (target: BudgetTarget, amount: string | null) => {
            await adjust(target, amount);
            const prior = await accounted(acceptedRequests);
            await success(primary.model.displayName, false, secondPage);
            const next = await accounted(++acceptedRequests);
            for (const historical of prior.logs)
              expect(next.logs.find((row: any) => row.request_id === historical.request_id)).toEqual(historical);
            const logs = next.logs.filter(
              (row: any) => !prior.logs.some((old: any) => old.request_id === row.request_id)
            );
            expect(logs).toHaveLength(1);
            expect(logs[0].team_id).toBe(expected.team_id);
            expect(logs[0].api_key).toBe(secondKey.token);
            expect(departmentTags(logs[0])).toEqual(newTags);
            (proof.budgetRecoveries ??= []).push({ ...target, amount, log: logs[0] });
          };
          for (const target of targets) {
            expect(budgetRow(restored, target).spend).toBeGreaterThan(0);
            const limit = budgetRow(restored, target).max_budget;
            await adjust(target, belowRecordedSpend);
            await reject(target, belowRecordedSpend, acceptedRequests);
            await adjust(target, '0');
            await reject(target, '0', acceptedRequests);
            await recover(target, limit === null ? null : String(limit));
            checkpoint(
              'independent-' + target.subjectType.toLowerCase() + '-' + target.subjectId + '-limit-zero-and-recovery'
            );
          }
          await adjust(leafTarget, '0');
          await reject(leafTarget, '0', acceptedRequests);
          await recover(leafTarget, null);
          checkpoint('remove-leaf-budget-allows-original-key-with-other-applicable-limits-retained');
          await adjust(rootTarget, belowRecordedSpend);
          await reject(rootTarget, belowRecordedSpend, acceptedRequests);
          await recover(rootTarget, String(tag(initial, newTags[0]).max_budget));
          await recover(leafTarget, String(tag(initial, expected.native_id).max_budget));
          const final = await accounted(acceptedRequests);
          expect(tag(final, oldTag).spend).toBe(tag(late, oldTag).spend);
          expect(final.logs.filter((row: any) => row.team_id === before.team_id)).toHaveLength(2);
          expect(proof.budgetRejections).toHaveLength(11);
          expect(proof.budgetAdjustments).toHaveLength(20);
          expect(proof.budgetRecoveries).toHaveLength(7);
          expect(acceptedRequests).toBe(12);
          proof.budgetFinal = final;
          proof.budgetMatrixAccepted = true;
          checkpoint('enterprise-user-three-department-levels-limit-zero-remove-and-recovery-actual-desktop-matrix');
          return;
        }
        const changeGrants = async (ids: string[], subjectType = 'ENTERPRISE', subjectId = '1') => {
          const current = await admin.get('/enterprise/ai/grants/' + subjectType + '/' + subjectId);
          const selection = {
            expectedVersion: current.version,
            allowMode: 'EXPLICIT',
            allowModelIds: ids,
            denyModelIds: []
          };
          const preview = await admin.post('/enterprise/ai/grants:preview', {
            subjectType,
            subjectId,
            ...selection
          });
          await native('PUT', '/grants/' + subjectType + '/' + subjectId, {
            ...selection,
            commandId: randomUUID(),
            reason: '实际原 Key 授权更新验证',
            previewId: preview.previewId
          });
        };
        const rejectedAfterChange = async (name: string, ids: string[], targetRoutes: string[]) => {
          await conversation(name, false, page);
          const previous = await calls();
          activeGate = await deployment.armInferenceGate();
          await send();
          await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
          await changeGrants(ids);
          await expect
            .poll(async () => (await snapshots()).map(key => key.models), { timeout: 30_000 })
            .toEqual([targetRoutes, targetRoutes]);
          const current = await unchanged();
          expect(current.blocked).toBe(targetRoutes.length === 0);
          await deployment.releaseInferenceGate(activeGate);
          await expect.poll(() => deployment.gateResult(activeGate!), { timeout: 20_000 }).not.toBeNull();
          const result = (await deployment.gateResult(activeGate))!;
          (proof.accessGateResults ??= []).push(result);
          expect(result.status).toBeGreaterThanOrEqual(400);
          if (targetRoutes.length) expect(result.nativeModelAuthorizationRejected).toBe(true);
          else expect(result.nativeAuthenticationRejected).toBe(true);
          expect(result.sessionCheckRejected).toBe(false);
          expect(await calls()).toBe(previous);
          activeGate = undefined;
          await unchanged();
          return result;
        };
        await success('本地会话保留模型');
        await success('本地会话保留模型', false, secondPage);
        proof.realDesktopClients = 2;
        proof.sameKeyTwoModels = true;
        checkpoint('original-key-two-models-through-actual-app-server');
        await expect.poll(() => proof.nativeDesktopDiagnostics[0].terminalEvents.length, { timeout: 5000 }).toBeGreaterThan(0);
        proof.revokedModel = await rejectedAfterChange('本地会话整链模型', [secondary!.model.id], [secondaryRoute]);
        await success('本地会话保留模型', true);
        await success('本地会话保留模型', true, secondPage);
        proof.retainedModelAfterRevocation = true;
        checkpoint('same-key-model-revocation-zero-upstream-and-retained-model-success');

        await deployment.setKeyUpdateRejection(secondKey.metadata.dw_session_ref);
        const person = await admin.get('/enterprise/people/' + employee.id);
        await admin.api('PUT', '/enterprise/people/' + employee.id, {
          commandId: randomUUID(),
          reason: '实际原 Key 部门更新验证',
          expectedVersion: person.version,
          name: person.name,
          departmentId: destination!.id
        });
        const expected = JSON.parse(
          await deployment.sql(
            "select row_to_json(x) from (select native_id,team_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" +
              destination!.id +
              ') x'
          )
        );
        const syncPath = '/api/enterprise/ai/grants/USER/' + employee.id + '/session-sync';
        const syncState = async () => {
          const response = await fetch(deployment.baseURL + syncPath, {
            headers: { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1' },
            signal: AbortSignal.timeout(30_000)
          });
          const payload = await response.json();
          const observed = { status: response.status, code: payload.errorCode ?? payload.code };
          if (
            !(proof.syncReadiness ??= []).some(
              (item: any) => item.status === observed.status && item.code === observed.code
            )
          )
            proof.syncReadiness.push(observed);
          if (response.status === 409 && observed.code === 'SESSION_ACCESS_SOURCE_UNAVAILABLE') return null;
          expect(response.status, JSON.stringify(observed)).toBe(200);
          return payload.data;
        };
        await expect
          .poll(
            async () => {
              const state = await syncState();
              return state && [state.sessions, state.nativeReadbackMatched, state.retryRequired, state.writeUnknown];
            },
            { timeout: 45_000 }
          )
          .toEqual([2, 1, 1, 0]);
        const partial = await syncState();
        expect(partial.failureCodes).toContain('NATIVE_KEY_UPDATE_REJECTED');
        const partiallyMoved = await snapshots();
        expect(partiallyMoved.find(key => key.token === before.token)!.team_id).toBe(expected.team_id);
        expect(partiallyMoved.find(key => key.token === secondKey.token)!.team_id).toBe(secondKey.team_id);
        await unchanged();
        const attemptsAtPartial = await deployment.keyUpdateObservations();
        expect(attemptsAtPartial.filter(event => event.injected)).toEqual([
          { sessionRef: secondKey.metadata.dw_session_ref, status: 403, injected: true, step: 'RESTRICT' }
        ]);
        await managementPage.goto('/admin/models?tab=grants&subjectType=USER&subjectId=' + employee.id);
        const syncPanel = managementPage
          .locator('.ant-card')
          .filter({
            has: managementPage.getByText('会话 Key 授权同步', { exact: true })
          })
          .last();
        const currentGrantOnPage = async () => {
          const current = await admin.get('/enterprise/ai/grants/USER/' + employee.id);
          const row = (label: string) =>
            managementPage.getByRole('row').filter({
              has: managementPage.getByText(label, { exact: true })
            });
          await expect(row('有效模型集合')).toContainText(current.effectiveModelIds.join('、') || '空集');
          await expect(row('policyEpoch')).toContainText(current.policyEpoch);
          await expect(row('组织版本')).toContainText(current.organizationVersion);
          return {
            effectiveModelIds: current.effectiveModelIds,
            policyEpoch: current.policyEpoch,
            organizationVersion: current.organizationVersion
          };
        };
        const reconcileOnPage = async () => {
          const observed = managementPage.waitForResponse(
            response => response.request().method() === 'POST' && response.url().endsWith(syncPath + ':reconcile')
          );
          await syncPanel.getByRole('button', { name: '核对并重试会话授权', exact: true }).click();
          const response = await observed;
          expect(response.status()).toBe(200);
          return (await response.json()).data;
        };
        await expect(syncPanel.getByText('撤销未完成，请重试', { exact: true })).toBeVisible();
        await syncPanel.getByRole('button', { name: '刷新会话同步状态', exact: true }).click();
        // More than three production 2-second calculation/observation intervals:
        // refreshing and waiting must never repeat the known-rejected native write.
        const observeUntil = Date.now() + 6500;
        await expect
          .poll(
            async () => {
              expect(await deployment.keyUpdateObservations()).toEqual(attemptsAtPartial);
              return Date.now() >= observeUntil;
            },
            { timeout: 12_000, intervals: [500, 1000] }
          )
          .toBe(true);
        await unchanged();
        // A later business change supersedes the failed transfer target. A manual
        // retry must calculate this latest grant, rather than replay the old list.
        await changeGrants([model.id, secondary!.model.id]);
        await expect
          .poll(
            async () => {
              const state = await syncState();
              return (
                state &&
                state.batchId !== partial.batchId &&
                state.sessions === 2 &&
                state.nativeReadbackMatched === 1 &&
                state.retryRequired === 1 &&
                state.writeUnknown === 0
              );
            },
            { timeout: 45_000 }
          )
          .toBe(true);
        const latest = await syncState();
        const latestRoutes = [primaryRoute, secondaryRoute].sort();
        const beforeRetry = await snapshots();
        expect(beforeRetry.find(key => key.token === before.token)!.models).toEqual(latestRoutes);
        expect(beforeRetry.find(key => key.token === secondKey.token)!.models).toEqual([secondaryRoute]);
        const attemptsBeforeRetry = await deployment.keyUpdateObservations();
        expect(attemptsBeforeRetry.filter(event => event.injected)).toEqual([
          { sessionRef: secondKey.metadata.dw_session_ref, status: 403, injected: true, step: 'RESTRICT' },
          { sessionRef: secondKey.metadata.dw_session_ref, status: 403, injected: true, step: 'RESTRICT' }
        ]);
        await unchanged();
        await syncPanel.getByRole('button', { name: '刷新会话同步状态', exact: true }).click();
        await deployment.setKeyUpdateRejection(null);
        const completed = await reconcileOnPage();
        expect([
          completed.sessions,
          completed.nativeReadbackMatched,
          completed.retryRequired,
          completed.writeUnknown
        ]).toEqual([2, 2, 0, 0]);
        await expect(syncPanel.getByText('原生配置回读匹配；网关执行生效尚未验证', { exact: true })).toBeVisible();
        const attemptsAfterRetry = await deployment.keyUpdateObservations();
        expect(attemptsAfterRetry).toEqual([
          ...attemptsBeforeRetry,
          { sessionRef: secondKey.metadata.dw_session_ref, status: 200, injected: false, step: 'RESTRICT' },
          { sessionRef: secondKey.metadata.dw_session_ref, status: 200, injected: false }
        ]);
        proof.partialDepartmentUpdate = {
          sessions: partial.sessions,
          matched: partial.nativeReadbackMatched,
          retryRequired: partial.retryRequired,
          failureCodes: partial.failureCodes,
          injectedTransportStatus: 403,
          bothSessionsAndKeysPreserved: true,
          refreshAndWaitingDidNotResend: true,
          administratorRetriedThroughActualPage: true,
          completedKeysNotRewritten: true,
          originalFailedBatchSuperseded: latest.batchId !== partial.batchId,
          latestAuthorizationModelCount: latestRoutes.length,
          afterRetry: {
            sessions: completed.sessions,
            matched: completed.nativeReadbackMatched,
            retryRequired: completed.retryRequired
          }
        };
        checkpoint('two-client-partial-transfer-keeps-sessions-and-only-manual-page-retries-failed-key');
        await expect
          .poll(async () => (await snapshots()).map(key => key.team_id), { timeout: 30_000 })
          .toEqual([expected.team_id, expected.team_id]);
        const moved = await unchanged();
        for (const key of await snapshots()) {
          expect(key.metadata.tags).toEqual([...before.metadata.tags.slice(0, -1), expected.native_id]);
          expect(key.models).toEqual(latestRoutes);
        }
        expect(await javaSessions()).toEqual(originalJavaSessions);
        const members = JSON.parse(
          await deployment.nativeSql(
            'select members_with_roles from "LiteLLM_TeamTable" where team_id=\'' + expected.team_id + "'"
          )
        );
        expect(members).toEqual(
          expect.arrayContaining([expect.objectContaining({ user_id: moved.user_id, role: 'user' })])
        );
        const oldMembers = JSON.parse(
          await deployment.nativeSql(
            'select members_with_roles from "LiteLLM_TeamTable" where team_id=\'' + before.team_id + "'"
          )
        );
        expect(oldMembers).toEqual(originalOldMembers);
        expect(moved.models).toEqual(latestRoutes);
        await success('本地会话保留模型', true);
        await success('本地会话保留模型', true, secondPage);
        proof.departmentUpdate = {
          sameKey: true,
          originalExpiry: true,
          teamChanged: moved.team_id !== before.team_id,
          completeAncestorTags: true,
          newTeamMembershipConfirmed: true,
          javaSessionAndExpiryPreserved: true,
          clients: 2,
          oldTeamMembershipRetained: true,
          actualChatAccepted: true
        };
        expect(proof.departmentUpdate.teamChanged).toBe(true);
        checkpoint('original-key-team-tags-updated-actual-session-hook-and-chat-pass');

        const imported = await admin.commit(
          await admin.preview([['native.employee', '导入调岗员工', department.code]], 'PEOPLE', 'UPDATE')
        );
        expect(imported.counts).toEqual({ added: 0, updated: 1, moved: 1, errors: 0 });
        await expect
          .poll(async () => (await snapshots()).map(key => key.team_id), { timeout: 45_000 })
          .toEqual([before.team_id, before.team_id]);
        for (const key of await snapshots()) {
          expect(key.metadata.tags).toEqual(before.metadata.tags);
          expect(key.models).toEqual(latestRoutes);
        }
        await unchanged();
        await success('本地会话保留模型', true);
        await success('本地会话保留模型', true, secondPage);
        proof.importDepartmentUpdate = {
          counts: imported.counts,
          clients: 2,
          originalSessionsKeysAndExpiriesPreserved: true,
          originalTeamAndCompleteTagsRestored: true,
          bothActualAppServersAccepted: true
        };
        checkpoint('actual-import-transfer-updates-both-original-keys-and-app-server-chats');

        const unknownSession = secondKey.metadata.dw_session_ref;
        const sessionWrites = async (): Promise<Record<string, any>[]> =>
          JSON.parse(
            await deployment.sql(
              "select coalesce(json_agg(x order by x.created_at,x.id),'[]'::json) from (select id,session_ref,batch_id,state,read_state,sender_process_id,native_status,created_at from enterprise_ai_session_key_access_write where session_ref='" +
                unknownSession +
                "'::uuid) x"
            )
          );
        await deployment.setKeyResultUnavailable(unknownSession);
        const updatesBeforeLoss = await deployment.keyUpdateObservations();
        await changeGrants([secondary!.model.id]);
        await expect
          .poll(
            async () => {
              const state = await syncState();
              return state && [state.sessions, state.nativeReadbackMatched, state.retryRequired, state.writeUnknown];
            },
            { timeout: 45_000 }
          )
          .toEqual([2, 1, 0, 1]);
        // The native transaction succeeded. Only its management receipt was
        // replaced by the owned transport boundary, leaving Java uncertain.
        expect((await snapshots()).map(key => key.models)).toEqual([[secondaryRoute], [secondaryRoute]]);
        const originalsUnknown = (await sessionWrites()).filter(row => row.state === 'SEND_CLAIMED');
        expect(originalsUnknown).toHaveLength(1);
        const originalUnknown = originalsUnknown[0];
        const lostReceipt = (await deployment.keyResultObservations()).filter(
          event => event.intentId === originalUnknown.id
        );
        expect(lostReceipt).toEqual([
          {
            sessionRef: unknownSession,
            intentId: originalUnknown.id,
            processId: originalUnknown.sender_process_id,
            action: ':write',
            originalState: 'SUCCEEDED',
            nativeStatus: 200,
            deliveredStatus: 503
          }
        ]);
        const updatesAfterLoss = await deployment.keyUpdateObservations();
        expect(updatesAfterLoss).toHaveLength(updatesBeforeLoss.length + 2);
        expect(
          updatesAfterLoss
            .slice(-2)
            .map(event => event.sessionRef)
            .sort()
        ).toEqual(originals.map(key => key.metadata.dw_session_ref).sort());
        await unchanged();
        await changeGrants([model.id, secondary!.model.id]);
        await expect
          .poll(
            async () => {
              const state = await syncState();
              return (
                state &&
                state.batchId !== originalUnknown.batch_id &&
                state.sessions === 2 &&
                state.nativeReadbackMatched === 1 &&
                state.writeUnknown === 1
              );
            },
            { timeout: 45_000 }
          )
          .toBe(true);
        const latestWhileUnknown = await syncState();
        const updatesWithNewSource = await deployment.keyUpdateObservations();
        expect(updatesWithNewSource).toEqual([
          ...updatesAfterLoss,
          { sessionRef: before.metadata.dw_session_ref, status: 200, injected: false }
        ]);
        const unknownStableUntil = Date.now() + 6500;
        await expect
          .poll(
            async () => {
              expect(await deployment.keyUpdateObservations()).toEqual(updatesWithNewSource);
              return Date.now() >= unknownStableUntil;
            },
            { timeout: 12_000, intervals: [500, 1000] }
          )
          .toBe(true);
        await syncPanel.getByRole('button', { name: '刷新会话同步状态', exact: true }).click();
        await expect(syncPanel.getByText('撤销未完成，请重试', { exact: true })).toBeVisible();
        const unavailable = await reconcileOnPage();
        expect([unavailable.sessions, unavailable.nativeReadbackMatched, unavailable.writeUnknown]).toEqual([2, 1, 1]);
        expect(await deployment.keyUpdateObservations()).toEqual(updatesWithNewSource);
        expect((await sessionWrites()).filter(row => row.state === 'SEND_CLAIMED').map(row => row.id)).toEqual([
          originalUnknown.id
        ]);
        await unchanged();
        await deployment.setKeyResultUnavailable(null);
        const observedOriginal = await reconcileOnPage();
        expect([
          observedOriginal.sessions,
          observedOriginal.nativeReadbackMatched,
          observedOriginal.writeUnknown,
          observedOriginal.pending
        ]).toEqual([2, 1, 0, 1]);
        expect(await deployment.keyUpdateObservations()).toEqual(updatesWithNewSource);
        const originalConfirmed = (await sessionWrites()).find(row => row.id === originalUnknown.id)!;
        expect(originalConfirmed).toEqual({
          ...originalUnknown,
          state: 'SUCCEEDED',
          read_state: 'MATCHED',
          native_status: 200
        });
        const originalReads = (await deployment.keyResultObservations()).filter(
          event => event.intentId === originalUnknown.id
        );
        expect(originalReads.map(event => [event.action, event.deliveredStatus])).toEqual([
          [':write', 503],
          [':observe', 503],
          [':observe', 200]
        ]);
        for (const event of originalReads) {
          expect(event.processId).toBe(originalUnknown.sender_process_id);
          expect(event.originalState).toBe('SUCCEEDED');
          expect(event.nativeStatus).toBe(200);
        }
        // A further explicit action now plans the latest source. It cannot
        // reinterpret the old successful receipt as current authorization.
        const appliedLatest = await reconcileOnPage();
        expect([
          appliedLatest.sessions,
          appliedLatest.nativeReadbackMatched,
          appliedLatest.writeUnknown,
          appliedLatest.pending
        ]).toEqual([2, 2, 0, 0]);
        expect(appliedLatest.batchId).toBe(latestWhileUnknown.batchId);
        expect(await deployment.keyUpdateObservations()).toEqual([
          ...updatesWithNewSource,
          { sessionRef: unknownSession, status: 200, injected: false }
        ]);
        const latestWrite = (await sessionWrites()).at(-1)!;
        expect(latestWrite.id).not.toBe(originalUnknown.id);
        expect(latestWrite.batch_id).toBe(latestWhileUnknown.batchId);
        expect(latestWrite.state).toBe('SUCCEEDED');
        expect((await snapshots()).map(key => key.models)).toEqual([latestRoutes, latestRoutes]);
        await success('本地会话整链模型', true);
        await success('本地会话整链模型', true, secondPage);
        proof.unknownResultReconciliation = {
          nativeWriteCommittedBeforeReceiptLoss: true,
          originalIntentId: originalUnknown.id,
          originalProcessId: originalUnknown.sender_process_id,
          originalBatchId: originalUnknown.batch_id,
          latestBatchId: latestWhileUnknown.batchId,
          originalReceiptQuerySequence: originalReads,
          noAutomaticWriteWhileUnknown: true,
          manualUnavailableQueryDidNotWrite: true,
          oldSuccessNotReportedAsLatestMatch: true,
          furtherExplicitActionAppliedLatestOnly: true,
          alreadyMatchedKeyNotRewritten: true,
          originalSessionsKeysAndExpiriesPreserved: true,
          clients: 2,
          bothActualAppServersAccepted: true
        };
        checkpoint('unknown-original-result-observed-before-explicit-latest-source-write-without-replay');

        proof.zeroAuthorization = await rejectedAfterChange('本地会话保留模型', [], []);
        await changeGrants([secondary!.model.id]);
        await expect
          .poll(async () => (await snapshots()).map(key => key.models), { timeout: 30_000 })
          .toEqual([[secondaryRoute], [secondaryRoute]]);
        await success('本地会话保留模型', true);
        await success('本地会话保留模型', true, secondPage);
        const final = await unchanged();
        proof.authorizationRestoredSameKey = final.blocked === false;
        expect(proof.authorizationRestoredSameKey).toBe(true);
        await changeGrants([secondary!.model.id], 'DEPARTMENT', department.id);
        await changeGrants([model.id, secondary!.model.id]);
        await changeGrants([model.id], 'DEPARTMENT', destination!.id);
        const destinationModels = async () =>
          JSON.parse(
            await deployment.nativeSql(
              'select to_json(models) from "LiteLLM_TeamTable" where team_id=\'' + expected.team_id + "'"
            )
          );
        const teamRestriction = await deployment.restrictTeamModels(expected.team_id, before.organization_id, [
          primaryRoute
        ]);
        await expect.poll(destinationModels, { timeout: 45_000 }).toEqual([primaryRoute]);
        await expect
          .poll(async () => (await snapshots()).map(key => key.models), { timeout: 45_000 })
          .toEqual([[secondaryRoute], [secondaryRoute]]);
        await expect.poll(async () => (await syncState())?.nativeReadbackMatched, { timeout: 45_000 }).toBe(2);
        await unchanged();
        checkpoint('starting-disjoint-model-transfer');
        proof.disjointDepartmentUpdate = {
          originalKeyModels: (await snapshots()).map(key => key.models),
          targetTeamModels: await destinationModels(),
          nativeTeamRestrictionReceipt: teamRestriction,
          passed: false
        };
        const disjointBatch = (await syncState()).batchId;
        await conversation('本地会话保留模型', true, page);
        const disjointCalls = await calls();
        activeGate = await deployment.armInferenceGate();
        await send();
        await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
        const disjointPerson = await admin.get('/enterprise/people/' + employee.id);
        await admin.api('PUT', '/enterprise/people/' + employee.id, {
          commandId: randomUUID(),
          reason: '模型集合不相交的原 Key 调岗验证',
          expectedVersion: disjointPerson.version,
          name: disjointPerson.name,
          departmentId: destination!.id
        });
        await expect
          .poll(
            async () => {
              const state = await syncState();
              if (!state || state.batchId === disjointBatch) return false;
              proof.disjointDepartmentUpdate.sync = state;
              return state.nativeReadbackMatched + state.retryRequired + state.writeUnknown === 2;
            },
            { timeout: 45_000 }
          )
          .toBe(true);
        await expect
          .poll(async () => (await snapshots()).map(key => [key.team_id, key.models]), { timeout: 45_000 })
          .toEqual([
            [expected.team_id, [primaryRoute]],
            [expected.team_id, [primaryRoute]]
          ]);
        await unchanged();
        await deployment.releaseInferenceGate(activeGate);
        await expect.poll(() => deployment.gateResult(activeGate!), { timeout: 20_000 }).not.toBeNull();
        const disjointRevoked = (await deployment.gateResult(activeGate))!;
        expect(disjointRevoked.nativeModelAuthorizationRejected).toBe(true);
        expect(disjointRevoked.sessionCheckRejected).toBe(false);
        expect(await calls()).toBe(disjointCalls);
        activeGate = undefined;
        expect(await destinationModels()).toEqual([primaryRoute]);
        for (const key of await snapshots())
          expect(key.metadata.tags).toEqual([...before.metadata.tags.slice(0, -1), expected.native_id]);
        proof.disjointDepartmentUpdate.revokedModel = disjointRevoked;
        // The cached catalog contains only the old department's model. Its
        // rejected selection refreshes choices before the explicit new choice.
        await success('本地会话整链模型', true, page, '本地会话保留模型');
        await success('本地会话整链模型', true, secondPage, '本地会话保留模型');
        proof.disjointDepartmentUpdate.passed = true;
        proof.disjointDepartmentUpdate.originalSessionsKeysAndExpiriesPreserved = true;
        proof.disjointDepartmentUpdate.bothActualAppServersAccepted = true;
        checkpoint('disjoint-team-model-transfer-keeps-original-keys-and-both-app-server-chats');

        // A final-write rejection can follow a successful restriction. The
        // original Key stays blocked until an administrator applies the latest source.
        checkpoint('starting-final-write-rejection-and-grant-refresh');
        const membersOfBothTeams = async () =>
          JSON.parse(
            await deployment.nativeSql(`select json_agg(x order by x.team_id) from
            (select team_id,members_with_roles from "LiteLLM_TeamTable"
             where team_id in ('${before.team_id}','${expected.team_id}')) x`)
          );
        const retainedMembers = await membersOfBothTeams();
        expect(retainedMembers).toHaveLength(2);
        for (const team of retainedMembers)
          expect(team.members_with_roles).toEqual(
            expect.arrayContaining([expect.objectContaining({ user_id: before.user_id, role: 'user' })])
          );
        await deployment.restrictTeamModels(before.team_id, before.organization_id, [secondaryRoute]);
        const transferTo = async (departmentId: string, reason: string) => {
          const current = await admin.get('/enterprise/people/' + employee.id);
          await admin.api('PUT', '/enterprise/people/' + employee.id, {
            commandId: randomUUID(),
            reason,
            expectedVersion: current.version,
            name: current.name,
            departmentId
          });
        };
        const failedSession = secondKey.metadata.dw_session_ref;
        const updatesBeforeFinalFailure = await deployment.keyUpdateObservations();
        await deployment.setKeyUpdateRejection(failedSession, 'FINAL');
        await conversation('本地会话整链模型', false, secondPage);
        const callsBeforeBlockedRequest = await calls();
        activeGate = await deployment.armInferenceGate();
        await send(secondPage);
        await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
        await transferTo(department.id, '原 Key 收窄成功后的最终迁移失败验证');
        await expect
          .poll(
            async () => {
              const state = await syncState();
              return state && [state.sessions, state.nativeReadbackMatched, state.retryRequired, state.writeUnknown];
            },
            { timeout: 45_000 }
          )
          .toEqual([2, 1, 1, 0]);
        const restrictedFailure = await syncState();
        expect(restrictedFailure.failureCodes).toContain('NATIVE_KEY_UPDATE_REJECTED');
        const failedKeys = await snapshots();
        expect(failedKeys.find(key => key.token === before.token)).toMatchObject({
          team_id: before.team_id,
          models: [secondaryRoute],
          blocked: false
        });
        expect(failedKeys.find(key => key.token === secondKey.token)).toMatchObject({
          team_id: expected.team_id,
          models: [],
          blocked: true
        });
        const failedUpdates = await deployment.keyUpdateObservations();
        expect(
          failedUpdates.slice(updatesBeforeFinalFailure.length).filter(event => event.sessionRef === failedSession)
        ).toEqual([
          { sessionRef: failedSession, status: 200, injected: false, step: 'RESTRICT' },
          { sessionRef: failedSession, status: 403, injected: true }
        ]);
        const rejectedFinalWrite = (await sessionWrites()).at(-1)!;
        expect(rejectedFinalWrite).toMatchObject({
          batch_id: restrictedFailure.batchId,
          state: 'REJECTED',
          native_status: 403
        });
        await unchanged();
        expect(await membersOfBothTeams()).toEqual(retainedMembers);
        await deployment.releaseInferenceGate(activeGate);
        await expect.poll(() => deployment.gateResult(activeGate!), { timeout: 20_000 }).not.toBeNull();
        const blockedResult = (await deployment.gateResult(activeGate))!;
        expect(blockedResult.nativeAuthenticationRejected).toBe(true);
        expect(blockedResult.sessionCheckRejected).toBe(false);
        expect(await calls()).toBe(callsBeforeBlockedRequest);
        activeGate = undefined;
        await unchanged();
        await managementPage.goto('/admin/models?tab=grants&subjectType=USER&subjectId=' + employee.id);
        await expect(syncPanel.getByText('撤销未完成，请重试', { exact: true })).toBeVisible();
        const grantBeforeLatestTransfer = await currentGrantOnPage();
        checkpoint('grant-refresh-before-latest-transfer');
        expect(grantBeforeLatestTransfer.effectiveModelIds).toEqual([secondaryRoute.replace('dw-model-', '')]);
        await syncPanel.getByRole('button', { name: '刷新会话同步状态', exact: true }).click();
        const restrictedStableUntil = Date.now() + 6500;
        await expect
          .poll(
            async () => {
              expect(await deployment.keyUpdateObservations()).toEqual(failedUpdates);
              return Date.now() >= restrictedStableUntil;
            },
            { timeout: 12_000, intervals: [500, 1000] }
          )
          .toBe(true);
        await managementPage.screenshot({
          path: testInfo.outputPath('restricted-final-failure.png'),
          fullPage: true
        });

        // A newer transfer changes the desired Team and model. The old rejected
        // final target must remain historical even when the original Key is blocked.
        await transferTo(destination!.id, '最终迁移失败后按最新部门授权核对恢复');
        await expect
          .poll(
            async () => {
              const state = await syncState();
              return (
                state &&
                state.batchId !== restrictedFailure.batchId && [
                  state.sessions,
                  state.nativeReadbackMatched,
                  state.retryRequired,
                  state.writeUnknown
                ]
              );
            },
            { timeout: 45_000 }
          )
          .toEqual([2, 1, 1, 0]);
        const newestSource = await syncState();
        const beforeFinalRetry = await deployment.keyUpdateObservations();
        expect(
          beforeFinalRetry.slice(failedUpdates.length).filter(event => event.sessionRef === failedSession)
        ).toEqual([{ sessionRef: failedSession, status: 403, injected: true }]);
        expect((await sessionWrites()).find(row => row.id === rejectedFinalWrite.id)).toEqual(rejectedFinalWrite);
        await unchanged();
        await managementPage.getByRole('button', { name: '重新读取', exact: true }).click();
        const grantAfterPageRefresh = await currentGrantOnPage();
        checkpoint('grant-refresh-after-page-refresh');
        expect(grantAfterPageRefresh.effectiveModelIds).toEqual([primaryRoute.replace('dw-model-', '')]);
        await syncPanel.getByRole('button', { name: '刷新会话同步状态', exact: true }).click();
        await expect(syncPanel.getByText('撤销未完成，请重试', { exact: true })).toBeVisible();
        const grantAfterSyncRefresh = await currentGrantOnPage();
        checkpoint('grant-refresh-after-sync-refresh');
        await deployment.setKeyUpdateRejection(null);
        const restoredLatest = await reconcileOnPage();
        expect(restoredLatest.batchId).toBe(newestSource.batchId);
        expect([
          restoredLatest.sessions,
          restoredLatest.nativeReadbackMatched,
          restoredLatest.retryRequired,
          restoredLatest.writeUnknown
        ]).toEqual([2, 2, 0, 0]);
        expect(await deployment.keyUpdateObservations()).toEqual([
          ...beforeFinalRetry,
          { sessionRef: failedSession, status: 200, injected: false }
        ]);
        const restoredFinalWrite = (await sessionWrites()).at(-1)!;
        expect(restoredFinalWrite).toMatchObject({
          batch_id: newestSource.batchId,
          state: 'SUCCEEDED',
          read_state: 'MATCHED',
          native_status: 200
        });
        expect(restoredFinalWrite.id).not.toBe(rejectedFinalWrite.id);
        expect((await sessionWrites()).find(row => row.id === rejectedFinalWrite.id)).toEqual(rejectedFinalWrite);
        for (const key of await snapshots())
          expect(key).toMatchObject({
            team_id: expected.team_id,
            models: [primaryRoute],
            blocked: false,
            metadata: { tags: [...before.metadata.tags.slice(0, -1), expected.native_id] }
          });
        expect(await membersOfBothTeams()).toEqual(retainedMembers);
        const grantAfterManualRecovery = await currentGrantOnPage();
        checkpoint('grant-refresh-after-manual-recovery');
        await success('本地会话整链模型', true);
        await success('本地会话整链模型', true, secondPage);
        await managementPage.screenshot({
          path: testInfo.outputPath('restricted-final-recovered.png'),
          fullPage: true
        });
        proof.restrictedFinalFailure = {
          currentGrantRefresh: {
            beforeLatestTransfer: grantBeforeLatestTransfer,
            afterPageRefresh: grantAfterPageRefresh,
            afterSyncRefresh: grantAfterSyncRefresh,
            afterManualRecovery: grantAfterManualRecovery,
            accepted: true
          },
          restrictionSucceededBeforeFinalRejection: true,
          failedSession,
          originalRejectedWrite: rejectedFinalWrite,
          latestSuccessfulWrite: restoredFinalWrite,
          failedBatch: restrictedFailure,
          latestSource: newestSource,
          afterManualRetry: restoredLatest,
          blockedRequest: blockedResult,
          blockedRequestUpstreamCalls: 0,
          bothOriginalSessionsKeysSecretsAndExpiriesPreserved: true,
          oldTeamMembersRetained: true,
          refreshAndWaitingDidNotResend: true,
          administratorAppliedLatestThroughActualPage: true,
          alreadyMatchedKeyNotRewritten: true,
          bothActualAppServersAccepted: true,
          accepted: true
        };
        checkpoint('restricted-original-key-final-failure-retained-login-and-manual-latest-source-recovery');
        proof.originalIdentityAndExpiryPreserved = true;
        for (const table of [
          'enterprise_ai_execution_instance',
          'enterprise_ai_task',
          'enterprise_ai_generation',
          'enterprise_ai_binding',
          'enterprise_ai_binding_lease',
          'enterprise_ai_native_credential'
        ])
          expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
        proof.zeroLegacyWritesAfterAccessUpdates = true;
        proof.accessUpdatesAccepted = true;
        checkpoint('zero-authorization-native-rejection-and-restoration-original-key');
      }
      if (faults) {
        const send = async (text: string) => {
          await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
          await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill(text);
          await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
          await page.getByRole('button', { name: '发送消息', exact: true }).click();
        };
        const session = async () =>
          JSON.parse(
            await deployment.sql(
              'select row_to_json(x) from (select s.ref::text,s.expires_at,k.native_expires_at,k.cleanup_state,k.cleanup_failure_code,extract(epoch from(k.native_expires_at-s.expires_at)) as expiry_gap from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref where s.actor_id=' +
                employee.id +
                ' order by s.issued_at desc limit 1) x'
            )
          );
        const calls = async () =>
          (
            (await deployment.compose(['logs', '--no-color', 'native-management'])).match(
              /DASWORK_SESSION_SYNTHETIC_CALL /g
            ) ?? []
          ).length;
        const gate = async (text: string) => {
          activeGate = await deployment.armInferenceGate();
          await send(text);
          await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
          return activeGate;
        };
        const rejected = async (id: string, kind: 'sessionCheckRejected' | 'nativeAuthenticationRejected') => {
          await deployment.releaseInferenceGate(id);
          await expect.poll(() => deployment.gateResult(id), { timeout: 20_000 }).not.toBeNull();
          const result = (await deployment.gateResult(id))!;
          (proof.gateResults ??= []).push(result);
          expect(result[kind]).toBe(true);
          expect(result.status).toBeGreaterThanOrEqual(400);
          activeGate = undefined;
          return result;
        };
        const logout = async () => {
          await page.getByRole('button', { name: '账户', exact: true }).click();
          await page.getByRole('button', { name: '退出登录', exact: true }).click();
        };
        const loginAgain = async () => {
          if (await page.getByRole('button', { name: '账户', exact: true }).isVisible()) await logout();
          else if (await page.getByRole('button', { name: '重新核验', exact: true }).isVisible())
            await page.getByRole('button', { name: '重新核验', exact: true }).click();
          await expect(page.getByLabel('账号', { exact: true })).toBeVisible();
          await page.getByLabel('账号', { exact: true }).fill('native.employee');
          await page.getByLabel('密码', { exact: true }).fill(password);
          await page.getByRole('button', { name: '登录', exact: true }).click();
          await expect
            .poll(
              async () =>
                (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state.modelCredential
                  ?.state,
              { timeout: 30_000 }
            )
            .toBe('READY');
          // An explicit new login starts an independent scenario; it is never replacement of an existing session Key.
          await page.evaluate(
            async sourceRoot => {
              await (window as any).desktopApp.projects.createLocalProject({
                name: '独立到期场景 ' + Date.now(),
                sourceRoots: [sourceRoot]
              });
            },
            join(root, 'workspace')
          );
          await page
            .locator('[data-slot="codex-sidebar"]')
            .getByRole('button', { name: '新对话', exact: true })
            .click();
          await page.locator('[data-slot="model-selector-trigger"]').click();
          await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
        };
        const first = await session();
        expect(Number(first.expiry_gap)).toBeGreaterThan(6);
        proof.independentNativeExpiryGapSeconds = Number(first.expiry_gap);
        const beforeFaultCalls = await calls();
        const outage = await gate('Hook outage must refuse without any upstream call.');
        await deployment.compose(['pause', 'backend']);
        backendPaused = true;
        try {
          proof.hookUnavailable = await rejected(outage, 'sessionCheckRejected');
          expect(await calls()).toBe(beforeFaultCalls);
        } finally {
          await deployment.compose(['unpause', 'backend']);
          backendPaused = false;
        }
        proof.javaLiveAfterHookRecovery = await deployment.sql(
          "select revoked_at is null and expires_at>clock_timestamp() from enterprise_ai_desktop_session where ref='" +
            first.ref +
            "'"
        );
        expect(proof.javaLiveAfterHookRecovery).toBe('t');
        await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
        await send('Explicit retry after Hook recovery: reply with session-chain-ok.');
        await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, {
          timeout: 20_000
        });
        expect((await session()).ref).toBe(first.ref);
        expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('1');
        proof.hookRecoverySameKey = true;
        checkpoint('hook-outage-zero-upstream-and-explicit-recovery-same-key');

        const beforeExpiryCalls = await calls();
        const nativeExpiry = await gate('Native Key expires before Java: no upstream request.');
        expect(await deployment.shortenNativeKeyForFault(first.ref)).toEqual({ status: 200 });
        await expect
          .poll(async () => (await deployment.nativeKeyFacts(first.ref)).remaining, { timeout: 5000 })
          .toBeLessThanOrEqual(0);
        expect(
          await deployment.sql(
            "select revoked_at is null and expires_at>clock_timestamp() from enterprise_ai_desktop_session where ref='" +
              first.ref +
              "'"
          )
        ).toBe('t');
        proof.nativeRemainingWhenNativeExpired = (await deployment.nativeKeyFacts(first.ref)).remaining;
        expect(proof.nativeRemainingWhenNativeExpired).toBeLessThanOrEqual(0);
        proof.nativeExpiresFirst = await rejected(nativeExpiry, 'nativeAuthenticationRejected');
        expect(proof.nativeExpiresFirst.sessionCheckRejected).toBe(false);
        expect(await calls()).toBe(beforeExpiryCalls);
        expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('1');
        checkpoint('native-key-expired-live-java-session-zero-upstream');

        await loginAgain();
        const second = await session();
        expect(second.ref).not.toBe(first.ref);
        await deployment.setDeleteUnavailable(true);
        const beforeJavaExpiryCalls = await calls();
        const javaExpiry = await gate('Java session expires first: Hook must refuse a still-valid native Key.');
        await expect
          .poll(
            () =>
              deployment.sql(
                "select expires_at<=clock_timestamp() from enterprise_ai_desktop_session where ref='" + second.ref + "'"
              ),
            { timeout: 100_000 }
          )
          .toBe('t');
        const stillNative = await deployment.nativeKeyFacts(second.ref);
        expect(stillNative.count).toBe(1);
        expect(stillNative.remaining).toBeGreaterThan(0);
        proof.nativeRemainingWhenJavaExpired = stillNative.remaining;
        proof.javaExpiresFirst = await rejected(javaExpiry, 'sessionCheckRejected');
        expect(proof.javaExpiresFirst.nativeAuthenticationRejected).toBe(false);
        expect(await calls()).toBe(beforeJavaExpiryCalls);
        await deployment.setDeleteUnavailable(false);
        checkpoint('actual-java-expiry-still-valid-native-key-hook-zero-upstream');

        await loginAgain();
        const third = await session();
        await deployment.setDeleteUnavailable(true);
        const beforeLogoutCalls = await calls();
        await logout();
        await expect(page.getByLabel('账号', { exact: true })).toBeVisible();
        await expect.poll(async () => (await session()).cleanup_state, { timeout: 15_000 }).toBe('PENDING');
        await expect
          .poll(async () => (await session()).cleanup_failure_code, { timeout: 10_000 })
          .toMatch(/^[A-Z][A-Z0-9_]+$/);
        const pending = await session();
        expect(pending.cleanup_failure_code).toMatch(/^[A-Z][A-Z0-9_]+$/);
        expect((await deployment.nativeKeyFacts(third.ref)).remaining).toBeGreaterThan(0);
        proof.logoutFailedCleanup = { state: pending.cleanup_state, code: pending.cleanup_failure_code };
        await deployment.setDeleteUnavailable(false);
        await expect.poll(async () => (await session()).cleanup_state, { timeout: 45_000 }).toBe('CONFIRMED');
        expect((await deployment.nativeKeyFacts(third.ref)).count).toBe(0);
        expect(await calls()).toBe(beforeLogoutCalls);
        expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('3');
        for (const table of [
          'enterprise_ai_execution_instance',
          'enterprise_ai_task',
          'enterprise_ai_generation',
          'enterprise_ai_binding',
          'enterprise_ai_binding_lease',
          'enterprise_ai_native_credential'
        ])
          expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
        proof.zeroLegacyWritesAfterFaults = true;
        proof.logoutRetryCleanupConfirmed = true;
        proof.logoutThroughActualDesktopUi = true;
        proof.explicitNormalLogins = 3;
        proof.faultMatrixAccepted = true;
        checkpoint('logout-native-delete-failure-retried-original-key-without-new-inference');
      }
    } catch (error) {
      // Preserve the scenario failure before teardown can fail or time out.
      proof.primaryFailure = {
        name: error instanceof Error ? error.name : 'UnknownFailure',
        sourceFrames: error instanceof Error
          ? (error.stack ?? '').split('\n').filter(line => /\bat\b.*\/tests\/(?:e2e|fixtures)\/.*:\d+:\d+/.test(line)).slice(0, 8)
          : []
      };
      if (modelControls) {
        (proof.modelControls ??= { accepted: false }).catalogObservations = await app?.evaluate(() =>
          (globalThis as any).nativeModelControlsCatalogObservations).catch(() => null);
      }
      if (providerRecovery) {
        proof.providerRecovery.catalogObservations = await app?.evaluate(() =>
          (globalThis as any).providerRecoveryCatalogObservations).catch(() => null);
        proof.providerRecovery.permissionHead = await deployment.sql(`select row_to_json(x) from
          (select c.version as current_version,c.policy_epoch as current_policy_epoch,
          b.control_version as calculated_version,b.policy_epoch as calculated_policy_epoch
          from enterprise_ai_control_state c join enterprise_ai_native_permission_head h on h.instance_id=c.instance_id
          join enterprise_ai_native_permission_batch b on b.id=h.batch_id where c.instance_id=1) x`)
          .then(value => JSON.parse(value)).catch(() => null);
        proof.providerRecovery.sessionSync = await fetch(deployment.baseURL + '/api/enterprise/ai/grants/USER/'
          + (await deployment.sql('select actor_id::text from enterprise_ai_desktop_session limit 1')) + '/session-sync', {
          headers: { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1' },
          signal: AbortSignal.timeout(30_000)
        }).then(response => response.json()).then(value => value.data).catch(() => null);
        const log = await deployment.compose(['logs', '--no-color', 'backend']).catch(() => '');
        proof.providerRecovery.permissionFailures = [...log.matchAll(
          /(?:Native permission|Session access) checkpoint=([A-Z_]+)[^\n]* code=([A-Z_]+)/g
        )].map(match => ({ checkpoint: match[1], code: match[2] }));
      }
      console.log('NATIVE_SESSION_PRIMARY_FAILURE ' + JSON.stringify(proof.primaryFailure));
      await writeFile(testInfo.outputPath('native-session-chain-proof.json'), JSON.stringify(proof, null, 2) + '\n');
      throw error;
    } finally {
      proof.cleanupCheckpoint = 'STARTED';
      await writeFile(testInfo.outputPath('native-session-chain-proof.json'), JSON.stringify(proof, null, 2) + '\n');
      if (backendPaused) await deployment.compose(['unpause', 'backend']).catch(() => undefined);
      if (activeGate) await deployment.releaseInferenceGate(activeGate).catch(() => undefined);
      if (activeBudgetGate) await deployment.releaseBudgetResponseGate(activeBudgetGate).catch(() => undefined);
      if (faults) await deployment.setDeleteUnavailable(false).catch(() => undefined);
      if (securityRevocation) await deployment.setDeleteUnavailable(false).catch(() => undefined);
      if (access) await deployment.setKeyUpdateRejection(null).catch(() => undefined);
      if (access) await deployment.setKeyResultUnavailable(null).catch(() => undefined);
      if (
        !proof.positiveInferenceAccepted ||
        (coldHistory && !proof.coldHistory?.accepted) ||
        (nativeProfile && !proof.nativeProfile?.accepted) ||
        (mcpTools && !proof.mcpTools?.accepted) ||
        (stopIsolation && !proof.stopIsolation?.accepted) ||
        (gitCommitMessage && !proof.gitSession?.accepted) ||
        (gitFaults && !proof.gitFaults?.accepted) ||
        (gitRaces && !proof.gitRaces?.accepted) ||
        (longQueue && !proof.longQueue?.accepted) ||
        (goalSteer && !proof.goalSteer?.accepted) ||
        (hostTools && !proof.hostTools?.accepted) ||
        (compaction && !proof.compaction?.accepted) ||
        (providerRecovery && !proof.providerRecovery?.accepted) ||
        (modelControls && !proof.modelControls?.accepted) ||
        (commandTools && !proof.commandTools?.accepted) ||
        (securityRevocation && !proof.securityRevocation?.accepted) ||
        (budgetCycle && !proof.budgetCycle?.accepted) ||
        (faults && !proof.faultMatrixAccepted) ||
        (access && !(budget ? proof.budgetMatrixAccepted : proof.accessUpdatesAccepted))
      ) {
        if (app)
          proof.desktopFailureText = await app
            .windows()[0]
            ?.locator('body')
            .innerText()
            .then(value => value.slice(-12000))
            .catch(() => 'Desktop already closed');
        proof.desktopFailureTexts = await Promise.all(
          clients.map(async (client, index) => ({
            client: index + 1,
            text: await client
              .windows()[0]
              ?.locator('body')
              .innerText()
              .then(value => value.slice(-12000))
              .catch(() => 'Desktop already closed')
          }))
        );
        const backendLog = await deployment.compose(['logs', '--no-color', 'backend']).catch(() => '');
        // Exception classes and Java stack locations only; no messages, request bodies or server configuration.
        proof.backendFailureFrames = [
          ...backendLog.matchAll(/(?:at\s+[\w.$<>]+\([^)]*\.java:\d+\)|[\w.]+(?:Exception|Error)(?=:|\s*$))/gm)
        ]
          .map(match => match[0])
          .slice(-120);
        const nativeLog = await deployment.compose(['logs', '--no-color', 'native-management']).catch(() => '');
        proof.nativeHttpStatuses = [
          ...nativeLog.matchAll(/"POST \/(?:v1\/)?(?:responses|chat\/completions)[^"]*" \d{3}/g)
        ].map(match => match[0]);
        if (gitCommitMessage || gitFaults || gitRaces) {
          proof.nativeSubjectHttpStatuses = [...nativeLog.matchAll(
            /"(GET|POST) \/(budget|organization|tag|team|user)\/(new|info)[^"]*" (\d{3})/g
          )].map(match => ({ method: match[1], path: '/' + match[2] + '/' + match[3], status: Number(match[4]) }));
        }
        proof.nativeFailureClasses = [
          ...new Set([...nativeLog.matchAll(/[\w.]+(?:Exception|Error)(?=:)/g)].map(match => match[0]))
        ];
        if (goalSteer || commandTools || hostTools || compaction || gitCommitMessage || gitFaults || gitRaces) {
          // Fixed public codes and package-relative frames only. Never persist raw messages or bodies.
          proof.nativeFailureCodes = [
            'NATIVE_SESSION_CHECK_UNAVAILABLE', 'NATIVE_AUTHENTICATION_TERMINATED',
            'NATIVE_BACKGROUND_NOT_SUPPORTED', 'NATIVE_REQUEST_HOLD_AUTHORITY_UNAVAILABLE',
            'model_not_found', 'invalid_request_error'
          ].filter(code => nativeLog.includes(code));
          proof.nativeFailureFrames = [...nativeLog.matchAll(
            /File "[^"\n]*\/(litellm|daswork_native_policy)\/([\w/.-]+\.py)", line (\d+), in (\w+)/g
          )].map(match => ({ package: match[1], file: match[2], line: Number(match[3]), function: match[4] })).slice(-80);
        }
      }
      if (access)
        proof.accessWrites = await deployment
          .sql(
            "select coalesce(json_agg(x),'[]'::json) from (select state,read_state,native_status,failure_code from enterprise_ai_session_key_access_write order by created_at,id) x"
          )
          .then(value => JSON.parse(value))
          .catch(() => null);
      if (access) {
        proof.keyUpdateObservations = await deployment.keyUpdateObservations().catch(() => null);
        proof.keyResultObservations = await deployment.keyResultObservations().catch(() => null);
      }
      if (providerRecovery) proof.providerRecovery.catalogObservations = await app?.evaluate(() =>
        (globalThis as any).providerRecoveryCatalogObservations).catch(() => null);
      proof.cleanupCheckpoint = 'DIAGNOSTICS_CAPTURED';
      const inferenceLog = await deployment.compose(['logs', '--no-color', 'native-management']).catch(() => '');
      proof.inferenceAuthObservations = [...inferenceLog.matchAll(/DASWORK_SESSION_INFERENCE_AUTH (\{[^\n]+\})/g)]
        .map(match => JSON.parse(match[1]));
      if (securityRevocation)
        proof.sessionGateObservations = [...inferenceLog.matchAll(/DASWORK_TEST_SESSION_GATE (\{[^\n]+\})/g)]
          .map(match => JSON.parse(match[1]));
      await writeFile(testInfo.outputPath('native-session-chain-proof.json'), JSON.stringify(proof, null, 2) + '\n');
      const closed = await Promise.allSettled(clients.map(client => client.close()));
      proof.desktopClientsClosed = closed.every(result => result.status === 'fulfilled');
      proof.cleanupCheckpoint = 'DESKTOP_CLOSE_SETTLED';
      await writeFile(testInfo.outputPath('native-session-chain-proof.json'), JSON.stringify(proof, null, 2) + '\n');
      expect.soft(proof.desktopClientsClosed).toBe(true);
      const pids = (await readFile(join(root, 'native-pids'), 'utf8').catch(() => ''))
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map(Number);
      const living = () =>
        pids.filter(pid => {
          try {
            process.kill(pid, 0);
            return true;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
            throw error;
          }
        });
      let exitFailure: unknown;
      try {
        if (pids.length) await expect.poll(() => living().length, { timeout: 10_000 }).toBe(0);
      } catch (error) {
        exitFailure = error;
      }
      proof.appServerProcessesExited = pids.length ? !exitFailure : null;
      proof.appServerProcessesRemaining = living();
      if (proof.appServerProcessesRemaining.length) {
        const processState = await promisify(execFile)('ps', [
          '-p', proof.appServerProcessesRemaining.join(','), '-o', 'pid=,ppid=,stat='
        ]).catch(() => ({ stdout: '' }));
        proof.appServerProcessStates = processState.stdout.trim().split('\n').filter(Boolean).map(line => {
          const [pid, parentPid, state] = line.trim().split(/\s+/);
          return { pid: Number(pid), parentPid: Number(parentPid), state };
        });
      }
      proof.cleanupCheckpoint = 'PROCESS_EXIT_OBSERVED';
      proof.nativeAuthObservations = await readFile(join(root, 'native-auth-observations.jsonl'), 'utf8')
        .then(value => value.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)))
        .catch(error => {
          if (error.code === 'ENOENT') return [];
          proof.nativeAuthObservationReadFailure = 'OBSERVATION_READ_FAILED';
          return null;
        });
      if (coldHistory) {
        const helperTimeouts = proof.nativeAuthObservations?.filter((entry: any) =>
          entry.kind === 'AUTH_FAILURE' && entry.classification === 'COMMAND_TIMEOUT') ?? [];
        (proof.coldHistory ??= { accepted: false }).authCommandTimeouts = helperTimeouts.length;
        expect.soft(helperTimeouts).toHaveLength(0);
        for (const entry of proof.nativeAuthObservations ?? [])
          if (entry.kind === 'OBSERVER_CLOSED') expect.soft(entry.discardedLines).toBe(0);
      }
      if (process.env.MANAGEMENT_NATIVE_AUTH_CORRELATION === 'true') {
        proof.nativeAuthCorrelation = await readFile(join(root, 'native-auth-correlation.jsonl'), 'utf8')
          .then(value => value.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)))
          .catch(() => null);
        expect.soft(proof.nativeAuthCorrelation).not.toBeNull();
        expect.soft(proof.nativeAuthCorrelation?.some((entry: any) => entry.kind === 'CORRELATION_CLOSED')).toBe(true);
      }
      if (mcpTools) proof.mcpProcessCleanup = await collectNativeMcpCleanup(root);
      await writeFile(testInfo.outputPath('native-session-chain-proof.json'), JSON.stringify(proof, null, 2) + '\n');
      if (!exitFailure && (!mcpTools || proof.mcpProcessCleanup.processesRemaining.length === 0)) await rm(root, { recursive: true, force: true });
      // A teardown failure must not replace the already recorded business failure.
      expect.soft(proof.appServerProcessesExited).not.toBe(false);
      expect.soft(proof.nativeAuthObservations).not.toBeNull();
      if (pids.length && !exitFailure)
        expect.soft(proof.nativeAuthObservations?.some((entry: any) => entry.kind === 'OBSERVER_CLOSED')).toBe(true);
    }
  }
);

import { _electron, type ElectronApplication } from '@playwright/test';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { loginPage, password } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-session.js';

test.skip(process.env.MANAGEMENT_NATIVE_SESSION !== 'true', 'Explicit owned native desktop chain only');

test('employee login delivers one native 24-hour Key and actual Desktop chat uses native authentication and session Hook', async ({
  admin,
  deployment,
  page: managementPage
}, testInfo) => {
  test.setTimeout(420_000);
  const proof: Record<string, any> = {
    scope:
      'actual Java/native/Hook/Electron/Main/preload/Renderer/pinned app-server; explicit mock enterprise licence and synthetic provider',
    formalAcceptance: false,
    paidSupplierCalls: 0,
    costCny: '0.00',
    checkpoints: [],
    positiveInferenceAccepted: false
  };
  const checkpoint = (value: string) => {
    proof.checkpoints.push(value);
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
  const root = await mkdtemp(join(tmpdir(), 'daswork-native-session-desktop-'));
  try {
    const department = await admin.department('SESSION');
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
      expect(observed.subject.state, 'native subject ' + subject).toBe('VERIFIED');
    };
    await provision('ORGANIZATION', '1');
    await provision('DEPARTMENT', rootDepartment);
    await provision('DEPARTMENT', department.id);
    await provision('USER', employee.id);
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
    const model = await admin.post('/enterprise/ai/models', {
      commandId: randomUUID(),
      reason: '显式本地会话整链',
      alias: 'session-' + randomUUID().slice(0, 8),
      displayName: '本地会话整链模型'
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
    await deployment.pinSyntheticCurrentPrice({
      modelId: model.id,
      providerId: provider.id,
      providerConfigVersion: '1',
      upstreamModel: 'openai/session-synthetic',
      priceSource,
      pricingDigest,
      sourceDigests: [createHash('sha256').update(priceSource).digest('hex')],
      currency: 'CNY',
      coverage: 'ALL_APPLICABLE_NATIVE_COST_FIELDS'
    });
    const health = await native('POST', path + '/health', {
      ...contract,
      commandId: randomUUID(),
      reason: '明确当前基础检查',
      expectedVersion: saved.modelVersion,
      configurationCommandId: saved.commandId
    });
    expect(health.state).toBe('PASSED');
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
    const grant = await admin.get('/enterprise/ai/grants/ENTERPRISE/1');
    const selection = {
      expectedVersion: grant.version,
      allowMode: 'EXPLICIT',
      allowModelIds: [model.id],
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
    const ca = join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'ca.crt');
    await writeFile(
      launcher,
      '#!/bin/sh\nif [ "$1" = "--version" ]; then exec ' +
        quote(nativeBinary) +
        ' --version; fi\nprintf \'%s\\n\' "$$" >> ' +
        quote(join(root, 'native-pids')) +
        '\nSSL_CERT_FILE=' +
        quote(ca) +
        ' exec ' +
        quote(nativeBinary) +
        ' app-server "$@"\n',
      { mode: 0o700 }
    );
    await chmod(launcher, 0o700);
    await Promise.all(['profile', 'codex', 'documents', 'workspace'].map(name => mkdir(join(root, name))));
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
        SSL_CERT_FILE: join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'ca.crt')
      }).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    );
    app = await _electron.launch({ executablePath, args: ['.'], cwd: desktop, env });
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
    expect(issued).toEqual({ count: 1, duration: 86400 });
    proof.sessionKey = issued;
    const nativeLifetime = Number(
      await deployment.nativeSql('select max(extract(epoch from (expires-now()))) from "LiteLLM_VerificationToken"')
    );
    expect(nativeLifetime).toBeGreaterThan(86100);
    expect(nativeLifetime).toBeLessThanOrEqual(86400);
    proof.nativeKeyRemainingSeconds = nativeLifetime;
    checkpoint('actual-desktop-login-native-key-ready');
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
  } finally {
    if (!proof.positiveInferenceAccepted) {
      if (app)
        proof.desktopFailureText = await app
          .windows()[0]
          ?.locator('body')
          .innerText()
          .then(value => value.slice(-12000))
          .catch(() => 'Desktop already closed');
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
      proof.nativeFailureClasses = [
        ...new Set([...nativeLog.matchAll(/[\w.]+(?:Exception|Error)(?=:)/g)].map(match => match[0]))
      ];
    }
    if (app) await app.close();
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
    if (pids.length) await expect.poll(() => living().length, { timeout: 10_000 }).toBe(0);
    proof.appServerProcessesExited = pids.length ? true : null;
    await writeFile(testInfo.outputPath('native-session-chain-proof.json'), JSON.stringify(proof, null, 2) + '\n');
    await rm(root, { recursive: true, force: true });
  }
});

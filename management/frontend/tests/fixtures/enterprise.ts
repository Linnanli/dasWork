import { test as base, expect, type Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { access, readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

type Data = Record<string, any>;
const root = fileURLToPath(new URL('../../../', import.meta.url));
export const password = '测试 密码 ' + randomBytes(12).toString('hex') + ' !';
export const command = (fields: Data = {}) => ({
  commandId: randomUUID(),
  expectedVersion: 0,
  reason: '自动化测试',
  ...fields
});

export async function execute(args: string[], env: NodeJS.ProcessEnv, input?: string, timeout = 180_000) {
  if (args[0] === 'compose') {
    args = [...args];
    const firstFile = args.indexOf('-f');
    if (firstFile >= 0 && args[firstFile + 1] === 'testing/compose.yml')
      args.splice(firstFile, 0, '--project-directory', root + '/testing', '-f', root + '/../deployments/daswork/compose.yaml');
    env = { ...env, DASWORK_SOURCE_ROOT: root + '/..' };
  }
  return new Promise<string>((resolve, reject) => {
    const child = spawn('docker', args, { cwd: root, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '',
      errors = '';
    child.stdout.on('data', chunk => {
      output += chunk.toString();
    });
    child.stderr.on('data', chunk => {
      errors += chunk.toString();
    });
    const safeError = () => {
      for (const secret of [
        env.TEST_SERVICE_PASSWORD,
        env.TEST_JWT_SECRET,
        env.TEST_DELIVERY_KEY,
        env.TEST_COMMAND_KEY,
        env.TEST_COMMAND_KEYS,
        env.TEST_NATIVE_MASTER_KEY,
        env.TEST_NATIVE_SALT_KEY,
        env.TEST_NATIVE_TLS_PASSWORD,
        env.TEST_NATIVE_MANAGEMENT_JSON,
        password
      ]) {
        if (secret) errors = errors.replaceAll(secret, '[REDACTED]');
      }
      return errors.slice(-4000);
    };
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Isolated Docker operation timed out'));
    }, timeout);
    child.on('error', () => {
      clearTimeout(timer);
      reject(new Error('Docker is required for management acceptance tests'));
    });
    child.on('close', code => {
      clearTimeout(timer);
      code === 0
        ? resolve(output.trim())
        : reject(new Error(`Isolated Docker ${args[0]} failed (${code}): ${safeError()}`));
    });
    child.stdin.end(input);
  });
}

export class Deployment {
  readonly project = `daswork-test-${randomUUID().slice(0, 8)}`;
  readonly env = {
    ...process.env,
    TEST_SERVICE_PASSWORD: randomBytes(32).toString('hex'),
    TEST_JWT_SECRET: randomBytes(48).toString('hex'),
    TEST_DELIVERY_KEY: randomBytes(32).toString('base64'),
    TEST_COMMAND_KEY: randomBytes(32).toString('base64'),
    TEST_COMMAND_KEY_ID: 'test-command-v1',
    TEST_COMMAND_KEYS: ''
  };
  constructor() {
    this.env.TEST_COMMAND_KEYS = `test-command-v1:${this.env.TEST_COMMAND_KEY}`;
    Object.assign(this.env, {
      ENTERPRISE_POSTGRES_PASSWORD: this.env.TEST_SERVICE_PASSWORD,
      ENTERPRISE_REDIS_PASSWORD: this.env.TEST_SERVICE_PASSWORD,
      ENTERPRISE_DELIVERY_REDIS_PASSWORD: this.env.TEST_SERVICE_PASSWORD,
      ENTERPRISE_JWT_SECRET: this.env.TEST_JWT_SECRET,
      ENTERPRISE_DELIVERY_KEY: this.env.TEST_DELIVERY_KEY
    });
  }
  baseURL = '';
  backendURL = '';
  compose(args: string[], input?: string, timeout?: number) {
    return execute(
      ['compose', '--env-file', '/dev/null', '--project-name', this.project, '-f', 'testing/compose.yml', ...args],
      this.env,
      input,
      timeout
    );
  }
  docker(args: string[], input?: string) {
    return execute(args, this.env, input);
  }
  protected requiresLocalAppArtifacts(): boolean { return true; }
  async start() {
    if (this.requiresLocalAppArtifacts()) {
      await access(root + '/backend/ruoyi-admin/target/ruoyi-admin.jar');
      await access(root + '/frontend/dist/index.html');
    }
    await this.compose(['up', '--detach', '--build'], undefined, 300_000);
    this.baseURL = 'http://' + (await this.compose(['port', 'frontend', '80']));
    this.backendURL = 'http://' + (await this.compose(['port', 'backend', '8080']));
    await this.waitReady();
    const migrations = (await readdir(root + '/database/enterprise/migrations'))
      .filter(name => /^V\d+__.*\.sql$/.test(name))
      .map(name => name.split('__')[0])
      .sort();
    expect(migrations.length).toBeGreaterThan(0);
    expect(await this.sql("select string_agg(version, ',' order by version) from enterprise_schema_history")).toBe(migrations.join(','));
  }
  async restartBackend() {
    await this.compose(['up', '--detach', '--no-deps', '--force-recreate', 'backend']);
    // Reload the upstream address without reallocating Docker's ephemeral browser port.
    await this.compose(['exec', '-T', 'frontend', 'nginx', '-s', 'reload']);
    this.backendURL = 'http://' + (await this.compose(['port', 'backend', '8080']));
    this.baseURL = 'http://' + (await this.compose(['port', 'frontend', '80']));
    await this.waitReady();
  }
  async waitReady() {
    await expect
      .poll(
        async () => {
          try {
            return (await fetch(this.baseURL + '/api/enterprise/setup/status', { signal: AbortSignal.timeout(3000) }))
              .status;
          } catch {
            return 0;
          }
        },
        { timeout: 120_000, message: 'Isolated enterprise backend becomes ready' }
      )
      .toBe(200);
  }
  async stop() {
    await this.compose(['down', '--volumes', '--remove-orphans', '--rmi', 'local']);
  }
  sql(statement: string) {
    return this.compose(
      [
        'exec',
        '-T',
        'postgres',
        'psql',
        '-X',
        '-v',
        'ON_ERROR_STOP=1',
        '-U',
        'enterprise_test',
        '-d',
        'enterprise_test',
        '-At'
      ],
      statement
    );
  }
  async reset() {
    await this
      .sql(`begin;
      select id from enterprise_instance where id=1 for update;
      truncate enterprise_ai_native_subject,enterprise_ai_native_permission_batch,enterprise_ai_control_outbox,enterprise_ai_model_grant_item,enterprise_ai_model_grant,enterprise_ai_integration_outbox,enterprise_ai_operation,enterprise_ai_impact_item,enterprise_ai_impact_preview,enterprise_ai_origin_session,enterprise_ai_session_revocation,
      enterprise_ai_price_source_ref,enterprise_ai_price_revision,enterprise_ai_price_source,
      enterprise_ai_model_revision,enterprise_ai_model,enterprise_ai_provider_config_revision,enterprise_ai_provider,enterprise_ai_task,
      enterprise_management_scope,enterprise_delivery,
      enterprise_command,enterprise_command_claim,enterprise_audit,enterprise_import_batch,
      sys_user_role,sys_user_post,sys_user,sys_post,sys_dept,sys_oper_log,sys_login_info restart identity cascade;
      update enterprise_instance set state='NOT_INITIALIZED',setup_password_hash=null,first_admin_id=null,root_dept_id=null,organization_version=1,version=1,initialized_at=null where id=1;
      insert into enterprise_ai_model_default(instance_id) values (1) on conflict(instance_id) do update set model_id=null,version=1;
      update enterprise_ai_control_state set version=1,policy_epoch=1,catalog_version=1,organization_version=1 where instance_id=1;
      commit;`);
    for (const service of ['redis', 'delivery-redis']) {
      await this.compose(['exec', '-T', service, 'sh', '-c', 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli FLUSHDB']);
    }
  }
}

export class Enterprise {
  constructor(
    readonly deployment: Deployment,
    readonly token = ''
  ) {}
  async api(method: string, path: string, body?: Data, expected = 200): Promise<Data> {
    const response = await fetch(this.deployment.baseURL + '/api' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        clientid: 'enterprise-web',
        ...(this.token ? { Authorization: 'Bearer ' + this.token } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000)
    });
    const payload = (await response.json()) as Data;
    // Avoid assertion diffs containing submitted credentials or successful auth responses.
    expect(response.status, `${method} ${path}: ${payload.errorCode ?? payload.code}`).toBe(expected);
    expect(payload.code, `${method} ${path}`).toBe(expected === 202 ? 200 : expected);
    if (expected >= 400) {
      expect(typeof payload.correlationId).toBe('string');
      expect(payload.correlationId).toBe(response.headers.get('x-correlation-id'));
      return payload;
    }
    return payload.data ?? payload;
  }
  get(path: string, expected = 200) {
    return this.api('GET', path, undefined, expected);
  }
  post(path: string, body: Data, expected = 200) {
    return this.api('POST', path, body, expected);
  }
  async login(login: string, secret = password) {
    const result = await new Enterprise(this.deployment).post('/enterprise/auth/login', { login, password: secret });
    return new Enterprise(this.deployment, result.token);
  }
  async initialize() {
    await this.post('/enterprise/setup', {
      enterpriseName: '测试企业',
      login: 'test.admin',
      name: '测试管理员',
      password,
      confirmPassword: password,
      commandId: randomUUID()
    });
    return this.login('test.admin');
  }
  department(code: string, fields: Data = {}) {
    return this.post('/enterprise/departments', command({ code, name: code, ...fields }));
  }
  person(login: string, departmentId: string, fields: Data = {}) {
    return this.post('/enterprise/people', command({ login, name: login, departmentId, ...fields }));
  }
  async activate(person: Data) {
    const delivery = await this.post(`/enterprise/deliveries/${person.deliveryId}/claim`, {});
    const limited = await this.login(person.login, delivery.items[0].credential);
    const result = await limited.post('/enterprise/auth/change-password', {
      password,
      confirmPassword: password,
      commandId: randomUUID()
    });
    return new Enterprise(this.deployment, result.token);
  }
  async preview(rows: unknown[][], kind = 'PEOPLE', mode = 'ADD') {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(kind.toLowerCase());
    sheet.addRow(
      kind === 'PEOPLE'
        ? ['login', 'name', 'departmentCode', 'jobNumber', 'email', 'phoneNumber', 'gender', 'remark']
        : ['code', 'name', 'parentCode']
    );
    rows.forEach(row => sheet.addRow(row));
    const content = await workbook.xlsx.writeBuffer();
    return this.upload(new Uint8Array(content), kind, mode);
  }
  async previewFile(filename: string, kind = 'PEOPLE', mode = 'ADD') {
    if (!/^[a-z-]+\.xlsx$/.test(filename)) throw new Error('Invalid fixture filename');
    const bytes = await readFile(new URL(`../../../testing/fixtures/import/${filename}`, import.meta.url));
    return this.upload(new Uint8Array(bytes), kind, mode);
  }
  private async upload(content: Uint8Array<ArrayBuffer>, kind: string, mode: string) {
    const form = new FormData();
    form.set('kind', kind);
    form.set('mode', mode);
    form.set(
      'file',
      new Blob([content], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      'import.xlsx'
    );
    const response = await fetch(this.deployment.baseURL + '/api/enterprise/imports/preview', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + this.token },
      body: form,
      signal: AbortSignal.timeout(60_000)
    });
    expect(response.status, 'Import preview succeeds').toBe(200);
    const result = (await response.json()) as Data;
    expect(result.code).toBe(200);
    return result.data as Data;
  }
  commit(batch: Data, fields: Data = {}) {
    return this.post(
      `/enterprise/imports/${batch.batchId}/commit`,
      command({ expectedVersion: batch.version, ...fields })
    );
  }
  async workbook(path: string) {
    const response = await fetch(this.deployment.baseURL + '/api' + path, {
      headers: { Authorization: 'Bearer ' + this.token }
    });
    expect(response.status, path).toBe(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await response.arrayBuffer());
    return workbook;
  }
}

type Fixtures = { enterprise: Enterprise; admin: Enterprise };
type Workers = { deployment: Deployment };
export const test = base.extend<Fixtures, Workers>({
  // Playwright inspects destructured fixture names, including an empty dependency list.
  deployment: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      // Import after fixture registration, as native-management also extends this test.
      const { NativeManagementDeployment } = await import('./native-management.js');
      const deployment = new NativeManagementDeployment();
      try {
        await deployment.start();
        await use(deployment);
      } finally {
        await deployment.stop();
      }
    },
    { scope: 'worker', timeout: 480_000 }
  ],
  enterprise: async ({ deployment }, use) => {
    await deployment.reset();
    await use(new Enterprise(deployment));
  },
  admin: async ({ enterprise }, use) => {
    await use(await enterprise.initialize());
  },
  baseURL: async ({ deployment }, use) => {
    await use(deployment.baseURL);
  }
});
export { expect };

export async function loginPage(page: Page, login: string, secret = password) {
  await page.goto('/admin/login');
  await page.getByLabel('登录账号', { exact: true }).fill(login);
  await page.getByLabel('密码', { exact: true }).fill(secret);
  await page.getByRole('button', { name: /^登\s*录$/ }).click();
  await expect(page).toHaveURL(/\/system\/user$/);
  await expect(page.getByText('用户列表', { exact: true })).toBeVisible();
}

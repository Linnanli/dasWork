# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop daily writer and Java distinguish native date labels from Shanghai log dates
- Location: tests/e2e/desktop-native-session.spec.ts:40:1

# Error details

```
Error: Isolated Docker operation timed out
```

# Test source

```ts
  1   | import { test as base, expect, type Page } from '@playwright/test';
  2   | import ExcelJS from 'exceljs';
  3   | import { spawn } from 'node:child_process';
  4   | import { randomBytes, randomUUID } from 'node:crypto';
  5   | import { access, readFile, readdir } from 'node:fs/promises';
  6   | import { fileURLToPath } from 'node:url';
  7   | 
  8   | type Data = Record<string, any>;
  9   | const root = fileURLToPath(new URL('../../../', import.meta.url));
  10  | export const password = '测试 密码 ' + randomBytes(12).toString('hex') + ' !';
  11  | export const command = (fields: Data = {}) => ({
  12  |   commandId: randomUUID(),
  13  |   expectedVersion: 0,
  14  |   reason: '自动化测试',
  15  |   ...fields
  16  | });
  17  | 
  18  | export async function execute(args: string[], env: NodeJS.ProcessEnv, input?: string, timeout = 180_000) {
  19  |   return new Promise<string>((resolve, reject) => {
  20  |     const child = spawn('docker', args, { cwd: root, env, stdio: ['pipe', 'pipe', 'pipe'] });
  21  |     let output = '',
  22  |       errors = '';
  23  |     child.stdout.on('data', chunk => {
  24  |       output += chunk.toString();
  25  |     });
  26  |     child.stderr.on('data', chunk => {
  27  |       errors += chunk.toString();
  28  |     });
  29  |     const safeError = () => {
  30  |       for (const secret of [
  31  |         env.TEST_SERVICE_PASSWORD,
  32  |         env.TEST_JWT_SECRET,
  33  |         env.TEST_DELIVERY_KEY,
  34  |         env.TEST_COMMAND_KEY,
  35  |         env.TEST_COMMAND_KEYS,
  36  |         env.TEST_NATIVE_MASTER_KEY,
  37  |         env.TEST_NATIVE_SALT_KEY,
  38  |         env.TEST_NATIVE_TLS_PASSWORD,
  39  |         env.TEST_NATIVE_MANAGEMENT_JSON,
  40  |         password
  41  |       ]) {
  42  |         if (secret) errors = errors.replaceAll(secret, '[REDACTED]');
  43  |       }
  44  |       return errors.slice(-4000);
  45  |     };
  46  |     const timer = setTimeout(() => {
  47  |       child.kill('SIGTERM');
> 48  |       reject(new Error('Isolated Docker operation timed out'));
      |              ^ Error: Isolated Docker operation timed out
  49  |     }, timeout);
  50  |     child.on('error', () => {
  51  |       clearTimeout(timer);
  52  |       reject(new Error('Docker is required for management acceptance tests'));
  53  |     });
  54  |     child.on('close', code => {
  55  |       clearTimeout(timer);
  56  |       code === 0
  57  |         ? resolve(output.trim())
  58  |         : reject(new Error(`Isolated Docker ${args[0]} failed (${code}): ${safeError()}`));
  59  |     });
  60  |     child.stdin.end(input);
  61  |   });
  62  | }
  63  | 
  64  | export class Deployment {
  65  |   readonly project = `daswork-test-${randomUUID().slice(0, 8)}`;
  66  |   readonly env = {
  67  |     ...process.env,
  68  |     TEST_SERVICE_PASSWORD: randomBytes(32).toString('hex'),
  69  |     TEST_JWT_SECRET: randomBytes(48).toString('hex'),
  70  |     TEST_DELIVERY_KEY: randomBytes(32).toString('base64'),
  71  |     TEST_COMMAND_KEY: randomBytes(32).toString('base64'),
  72  |     TEST_COMMAND_KEY_ID: 'test-command-v1',
  73  |     TEST_COMMAND_KEYS: ''
  74  |   };
  75  |   constructor() {
  76  |     this.env.TEST_COMMAND_KEYS = `test-command-v1:${this.env.TEST_COMMAND_KEY}`;
  77  |   }
  78  |   baseURL = '';
  79  |   backendURL = '';
  80  |   compose(args: string[], input?: string, timeout?: number) {
  81  |     return execute(
  82  |       ['compose', '--env-file', '/dev/null', '--project-name', this.project, '-f', 'testing/compose.yml', ...args],
  83  |       this.env,
  84  |       input,
  85  |       timeout
  86  |     );
  87  |   }
  88  |   docker(args: string[], input?: string) {
  89  |     return execute(args, this.env, input);
  90  |   }
  91  |   async start() {
  92  |     await access(root + '/backend/ruoyi-admin/target/ruoyi-admin.jar');
  93  |     await access(root + '/frontend/dist/index.html');
  94  |     await this.compose(['up', '--detach', '--build'], undefined, 300_000);
  95  |     this.baseURL = 'http://' + (await this.compose(['port', 'frontend', '80']));
  96  |     this.backendURL = 'http://' + (await this.compose(['port', 'backend', '8080']));
  97  |     await this.waitReady();
  98  |     const migrations = (await readdir(root + '/database/enterprise/migrations'))
  99  |       .filter(name => /^V\d+__.*\.sql$/.test(name))
  100 |       .map(name => name.split('__')[0])
  101 |       .sort();
  102 |     expect(migrations.length).toBeGreaterThan(0);
  103 |     expect(await this.sql("select string_agg(version, ',' order by version) from enterprise_schema_history")).toBe(migrations.join(','));
  104 |   }
  105 |   async restartBackend() {
  106 |     await this.compose(['up', '--detach', '--no-deps', '--force-recreate', 'backend']);
  107 |     // Reload the upstream address without reallocating Docker's ephemeral browser port.
  108 |     await this.compose(['exec', '-T', 'frontend', 'nginx', '-s', 'reload']);
  109 |     this.backendURL = 'http://' + (await this.compose(['port', 'backend', '8080']));
  110 |     this.baseURL = 'http://' + (await this.compose(['port', 'frontend', '80']));
  111 |     await this.waitReady();
  112 |   }
  113 |   async waitReady() {
  114 |     await expect
  115 |       .poll(
  116 |         async () => {
  117 |           try {
  118 |             return (await fetch(this.baseURL + '/api/enterprise/setup/status', { signal: AbortSignal.timeout(3000) }))
  119 |               .status;
  120 |           } catch {
  121 |             return 0;
  122 |           }
  123 |         },
  124 |         { timeout: 120_000, message: 'Isolated enterprise backend becomes ready' }
  125 |       )
  126 |       .toBe(200);
  127 |   }
  128 |   async stop() {
  129 |     await this.compose(['down', '--volumes', '--remove-orphans', '--rmi', 'local']);
  130 |   }
  131 |   sql(statement: string) {
  132 |     return this.compose(
  133 |       [
  134 |         'exec',
  135 |         '-T',
  136 |         'postgres',
  137 |         'psql',
  138 |         '-X',
  139 |         '-v',
  140 |         'ON_ERROR_STOP=1',
  141 |         '-U',
  142 |         'enterprise_test',
  143 |         '-d',
  144 |         'enterprise_test',
  145 |         '-At'
  146 |       ],
  147 |       statement
  148 |     );
```
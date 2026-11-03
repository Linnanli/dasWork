# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop one-shot Git generation shares the native session Key and never recovers after restart
- Location: tests/e2e/desktop-native-session.spec.ts:75:1

# Error details

```
Error: Isolated Docker compose failed (3): _native_request_registration"
NOTICE:  truncate cascades to table "enterprise_ai_session_key_access_write"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_configuration"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_health"
NOTICE:  truncate cascades to table "enterprise_ai_native_current_activation"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_deletion"
NOTICE:  truncate cascades to table "enterprise_ai_native_credential_deletion"
NOTICE:  truncate cascades to table "enterprise_ai_binding"
NOTICE:  truncate cascades to table "enterprise_ai_binding_lease"
NOTICE:  truncate cascades to table "enterprise_ai_credential_cleanup_receipt"
NOTICE:  truncate cascades to table "enterprise_ai_credential_control_receipt"
NOTICE:  truncate cascades to table "enterprise_ai_execution_challenge"
NOTICE:  truncate cascades to table "enterprise_ai_execution_instance"
NOTICE:  truncate cascades to table "enterprise_ai_generation_closure_receipt"
NOTICE:  truncate cascades to table "enterprise_ai_generation_control_receipt"
NOTICE:  truncate cascades to table "enterprise_ai_generation_lifecycle_receipt"
NOTICE:  truncate cascades to table "enterprise_ai_generation_preparation"
NOTICE:  truncate cascades to table "enterprise_ai_native_authentication_failure"
NOTICE:  truncate cascades to table "enterprise_ai_native_credential_authentication_failure"
NOTICE:  truncate cascades to table "enterprise_ai_native_credential_event"
NOTICE:  truncate cascades to table "enterprise_ai_native_credential_gateway"
NOTICE:  truncate cascades to table "enterprise_ai_native_credential_reference_fence"
NOTICE:  truncate cascades to table "enterprise_ai_native_delivery"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_check_call_claim"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_check_case_confirmation"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_check_key_ack"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_check_key_delivery"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_check_key_observation"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_check_request_hold"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_cost_sample"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_credential"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_delete_ack"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_delete_observation"
NOTICE:  truncate cascades to table "enterprise_ai_native_request_hold"
NOTICE:  truncate cascades to table "enterprise_ai_native_turn_activation"
NOTICE:  truncate cascades to table "enterprise_ai_task_generation_clock"
NOTICE:  truncate cascades to table "enterprise_ai_task_create_receipt"
NOTICE:  truncate cascades to table "enterprise_ai_task_execution_pointer"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_check_result"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_check_fee_observation"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_check_cost_source"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_check_fleet_source"
NOTICE:  truncate cascades to table "enterprise_ai_native_model_rollback_intent"
NOTICE:  truncate cascades to table "enterprise_ai_native_credential_replacement"
NOTICE:  truncate cascades to table "enterprise_ai_credential_replacement_receipt"
NOTICE:  truncate cascades to table "enterprise_ai_replacement_key_receipt"
NOTICE:  truncate cascades to table "enterprise_ai_native_authenticated_request"
NOTICE:  truncate cascades to table "enterprise_ai_native_credential_cleanup_retry"
ERROR:  deadlock detected
DETAIL:  Process 1337 waits for AccessExclusiveLock on relation 20214 of database 16384; blocked by process 1172.
Process 1172 waits for AccessShareLock on relation 20142 of database 16384; blocked by process 1337.
HINT:  See server log for query details.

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
  48  |       reject(new Error('Isolated Docker operation timed out'));
  49  |     }, timeout);
  50  |     child.on('error', () => {
  51  |       clearTimeout(timer);
  52  |       reject(new Error('Docker is required for management acceptance tests'));
  53  |     });
  54  |     child.on('close', code => {
  55  |       clearTimeout(timer);
  56  |       code === 0
  57  |         ? resolve(output.trim())
> 58  |         : reject(new Error(`Isolated Docker ${args[0]} failed (${code}): ${safeError()}`));
      |                  ^ Error: Isolated Docker compose failed (3): _native_request_registration"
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
  149 |   }
  150 |   async reset() {
  151 |     await this
  152 |       .sql(`begin;
  153 |       select id from enterprise_instance where id=1 for update;
  154 |       truncate enterprise_ai_native_permission_batch,enterprise_ai_control_outbox,enterprise_ai_model_grant_item,enterprise_ai_model_grant,enterprise_ai_integration_outbox,enterprise_ai_operation,enterprise_ai_impact_item,enterprise_ai_impact_preview,enterprise_ai_origin_session,enterprise_ai_session_revocation,
  155 |       enterprise_ai_price_source_ref,enterprise_ai_price_revision,enterprise_ai_price_source,
  156 |       enterprise_ai_model_revision,enterprise_ai_model,enterprise_ai_provider_config_revision,enterprise_ai_provider,enterprise_ai_task,
  157 |       enterprise_management_scope,enterprise_delivery,
  158 |       enterprise_command,enterprise_command_claim,enterprise_audit,enterprise_import_batch,
```
# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop one-shot Git cancellation, lifecycle, timeout and app-server crash never commit or replay
- Location: tests/e2e/desktop-native-session.spec.ts:75:1

# Error details

```
Error: Isolated enterprise backend becomes ready

Isolated enterprise backend becomes ready

expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 0

Call Log:
- Timeout 120000ms exceeded while waiting on the predicate
```

# Test source

```ts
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
> 126 |       .toBe(200);
      |        ^ Error: Isolated enterprise backend becomes ready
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
  159 |       sys_user_role,sys_user_post,sys_user,sys_post,sys_dept,sys_oper_log,sys_login_info restart identity cascade;
  160 |       update enterprise_instance set state='NOT_INITIALIZED',first_admin_id=null,root_dept_id=null,organization_version=1,version=1,initialized_at=null where id=1;
  161 |       insert into enterprise_ai_model_default(instance_id) values (1) on conflict(instance_id) do update set model_id=null,version=1;
  162 |       update enterprise_ai_control_state set version=1,policy_epoch=1,catalog_version=1,organization_version=1 where instance_id=1;
  163 |       commit;`);
  164 |     for (const service of ['redis', 'delivery-redis']) {
  165 |       await this.compose(['exec', '-T', service, 'sh', '-c', 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli FLUSHDB']);
  166 |     }
  167 |   }
  168 | }
  169 | 
  170 | export class Enterprise {
  171 |   constructor(
  172 |     readonly deployment: Deployment,
  173 |     readonly token = ''
  174 |   ) {}
  175 |   async api(method: string, path: string, body?: Data, expected = 200): Promise<Data> {
  176 |     const response = await fetch(this.deployment.baseURL + '/api' + path, {
  177 |       method,
  178 |       headers: {
  179 |         'Content-Type': 'application/json',
  180 |         clientid: 'enterprise-web',
  181 |         ...(this.token ? { Authorization: 'Bearer ' + this.token } : {})
  182 |       },
  183 |       body: body === undefined ? undefined : JSON.stringify(body),
  184 |       signal: AbortSignal.timeout(60_000)
  185 |     });
  186 |     const payload = (await response.json()) as Data;
  187 |     // Avoid assertion diffs containing submitted credentials or successful auth responses.
  188 |     expect(response.status, `${method} ${path}: ${payload.errorCode ?? payload.code}`).toBe(expected);
  189 |     expect(payload.code, `${method} ${path}`).toBe(expected === 202 ? 200 : expected);
  190 |     if (expected >= 400) {
  191 |       expect(typeof payload.correlationId).toBe('string');
  192 |       expect(payload.correlationId).toBe(response.headers.get('x-correlation-id'));
  193 |       return payload;
  194 |     }
  195 |     return payload.data ?? payload;
  196 |   }
  197 |   get(path: string, expected = 200) {
  198 |     return this.api('GET', path, undefined, expected);
  199 |   }
  200 |   post(path: string, body: Data, expected = 200) {
  201 |     return this.api('POST', path, body, expected);
  202 |   }
  203 |   async login(login: string, secret = password) {
  204 |     const result = await new Enterprise(this.deployment).post('/enterprise/auth/login', { login, password: secret });
  205 |     return new Enterprise(this.deployment, result.token);
  206 |   }
  207 |   async initialize() {
  208 |     await this.post('/enterprise/setup', {
  209 |       enterpriseName: '测试企业',
  210 |       login: 'test.admin',
  211 |       name: '测试管理员',
  212 |       password,
  213 |       confirmPassword: password,
  214 |       commandId: randomUUID()
  215 |     });
  216 |     return this.login('test.admin');
  217 |   }
  218 |   department(code: string, fields: Data = {}) {
  219 |     return this.post('/enterprise/departments', command({ code, name: code, ...fields }));
  220 |   }
  221 |   person(login: string, departmentId: string, fields: Data = {}) {
  222 |     return this.post('/enterprise/people', command({ login, name: login, departmentId, ...fields }));
  223 |   }
  224 |   async activate(person: Data) {
  225 |     const delivery = await this.post(`/enterprise/deliveries/${person.deliveryId}/claim`, {});
  226 |     const limited = await this.login(person.login, delivery.items[0].credential);
```
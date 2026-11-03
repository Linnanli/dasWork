# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop one-shot Git generation shares the native session Key and never recovers after restart
- Location: tests/e2e/desktop-native-session.spec.ts:75:1

# Error details

```
Error: Isolated Docker compose failed (3): ERROR:  Desktop session origin and original expiry are immutable
CONTEXT:  PL/pgSQL function enterprise_ai_desktop_session_guard() line 6 at RAISE

```

# Page snapshot

```yaml
- generic [ref=f1e4]:
  - complementary [ref=f1e6]:
    - generic [ref=f1e7]:
      - menu [ref=f1e9]:
        - menuitem [ref=f1e10] [cursor=pointer]:
          - button "首页" [ref=f1e12]
        - menuitem [ref=f1e17] [cursor=pointer]:
          - button "appstore 当前预算" [ref=f1e19]:
            - generic [ref=f1e20]:
              - img "appstore" [ref=f1e22]
              - generic [ref=f1e25]: 当前预算
        - menuitem [ref=f1e26] [cursor=pointer]:
          - button "历史日志" [ref=f1e28]
        - menuitem [ref=f1e33] [cursor=pointer]:
          - button "appstore 模型与 Provider" [ref=f1e35]:
            - generic [ref=f1e36]:
              - img "appstore" [ref=f1e38]
              - generic [ref=f1e41]: 模型与 Provider
        - menuitem [ref=f1e42] [cursor=pointer]:
          - button "原生主体初始化" [ref=f1e44]
        - menuitem [ref=f1e49] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f1e51]
        - menuitem "系统管理" [ref=f1e56] [cursor=pointer]
        - menuitem "系统监控" [ref=f1e62] [cursor=pointer]
        - menuitem "系统工具" [ref=f1e68] [cursor=pointer]
        - menuitem "测试菜单" [ref=f1e74] [cursor=pointer]
        - menuitem [ref=f1e80] [cursor=pointer]:
          - button "AI会话" [ref=f1e82]
        - menuitem [ref=f1e87] [cursor=pointer]:
          - button "PLUS官网" [ref=f1e89]
      - generic [ref=f1e94] [cursor=pointer]
  - generic [ref=f1e97]:
    - banner [ref=f1e98]
    - banner [ref=f1e99]:
      - generic [ref=f1e100]:
        - generic [ref=f1e102]:
          - img "logo" [ref=f1e103]
          - generic [ref=f1e104]: DasWork
        - generic [ref=f1e108]:
          - button "搜索菜单" [ref=f1e110] [cursor=pointer]:
            - img "search" [ref=f1e112]
          - button [ref=f1e117] [cursor=pointer]:
            - img "bell" [ref=f1e119]
          - button "查询操作" [ref=f1e123] [cursor=pointer]
          - button "Gitee" [ref=f1e126] [cursor=pointer]:
            - img "github" [ref=f1e128]
          - button "文档" [ref=f1e132] [cursor=pointer]:
            - img "question-circle" [ref=f1e134]
          - button "全屏" [ref=f1e139] [cursor=pointer]:
            - img "fullscreen" [ref=f1e141]
          - button "语言" [ref=f1e145] [cursor=pointer]:
            - img "global" [ref=f1e147]
          - button "布局大小" [ref=f1e151] [cursor=pointer]:
            - img "column-height" [ref=f1e153]
          - button "布局设置" [ref=f1e157] [cursor=pointer]:
            - img "setting" [ref=f1e159]
          - generic [ref=f1e162] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f1e167]:
      - generic [ref=f1e168]:
        - generic [ref=f1e169]:
          - button "首页" [ref=f1e170] [cursor=pointer]
          - button "appstore 模型与 Provider close" [ref=f1e174] [cursor=pointer]:
            - img "appstore" [ref=f1e176]
            - generic [ref=f1e179]: 模型与 Provider
            - img "close" [ref=f1e180]
        - button [ref=f1e183] [cursor=pointer]:
          - img "down" [ref=f1e185]
        - button "reload 刷新" [ref=f1e188] [cursor=pointer]:
          - img "reload" [ref=f1e190]
          - generic [ref=f1e193]: 刷新
      - main [ref=f1e195]:
        - generic [ref=f1e196]:
          - generic [ref=f1e198]:
            - generic [ref=f1e199]: 模型与 Provider
            - button "重新读取" [ref=f1e201] [cursor=pointer]
          - generic [ref=f1e203]:
            - generic [ref=f1e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-03T12:56:28.729618902Z
            - alert [ref=f1e205]:
              - generic [ref=f1e206]:
                - generic [ref=f1e207]: 当前可管理配置草稿和持久凭据
                - generic [ref=f1e208]: 在线资格尚未接入
            - generic [ref=f1e209]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f1e210]:
          - generic [ref=f1e212]:
            - generic [ref=f1e213]: Provider 详情
            - button "返回列表" [ref=f1e215] [cursor=pointer]
          - generic [ref=f1e217]:
            - table [ref=f1e220]:
              - rowgroup [ref=f1e221]:
                - row [ref=f1e222]:
                  - rowheader "名称" [ref=f1e223]
                  - cell "会话整链本地来源" [ref=f1e224]
                  - rowheader "ID" [ref=f1e225]
                  - cell "2117601327123234816" [ref=f1e226]
                - row [ref=f1e227]:
                  - rowheader "状态" [ref=f1e228]
                  - cell "已启用" [ref=f1e229]
                  - rowheader "当前版本" [ref=f1e230]
                  - cell "2" [ref=f1e231]
                - row [ref=f1e232]:
                  - rowheader "协议" [ref=f1e233]
                  - cell "OpenAI Chat Completions 草稿" [ref=f1e234]
                  - rowheader "当前配置版本" [ref=f1e235]
                  - cell "1" [ref=f1e236]
                - row [ref=f1e237]:
                  - rowheader "服务地址" [ref=f1e238]
                  - cell "https://api.provider.test/v1" [ref=f1e239]
                  - rowheader "凭据状态" [ref=f1e240]
                  - cell "曾收到原生保存回执；当前值及模型可用性待检查" [ref=f1e241]
                - row [ref=f1e242]:
                  - rowheader "凭据更新时间" [ref=f1e243]
                  - cell "2026-11-03T12:54:34.725674Z" [ref=f1e244]
                  - rowheader "已配置字段" [ref=f1e245]
                  - cell "apiKey" [ref=f1e246]
            - generic [ref=f1e247]: 更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
            - generic [ref=f1e248]:
              - button "编辑配置" [ref=f1e250] [cursor=pointer]
              - button "启用 Provider" [disabled] [ref=f1e253]
              - button "停用 Provider" [ref=f1e255] [cursor=pointer]
              - button "删除 Provider（保留历史）" [ref=f1e258] [cursor=pointer]
            - generic [ref=f1e260]:
              - tablist [ref=f1e261]:
                - generic [ref=f1e263]:
                  - tab "配置版本" [selected] [ref=f1e265] [cursor=pointer]
                  - tab "LiteLLM 凭据" [ref=f1e267] [cursor=pointer]
                  - tab "关联模型及固定绑定" [ref=f1e269] [cursor=pointer]
                  - tab "操作记录" [ref=f1e271] [cursor=pointer]
              - tabpanel "配置版本" [ref=f1e274]:
                - table [ref=f1e281]:
                  - rowgroup [ref=f1e282]:
                    - row [ref=f1e283]:
                      - columnheader "配置版本" [ref=f1e284]
                      - columnheader "协议" [ref=f1e285]
                      - columnheader "服务地址" [ref=f1e286]
                      - columnheader "创建时间" [ref=f1e287]
                  - rowgroup [ref=f1e288]:
                    - row [ref=f1e289]:
                      - cell "1" [ref=f1e290]
                      - cell "OPENAI_CHAT_COMPLETIONS_V1" [ref=f1e291]
                      - cell "https://api.provider.test/v1" [ref=f1e292]
                      - cell "2026-11-03T12:54:34.168683Z" [ref=f1e293]
                - generic [ref=f1e294]:
                  - list [ref=f1e296]:
                    - listitem [ref=f1e297]: 共 1 条
                    - listitem "上一页" [ref=f1e298]:
                      - button [disabled] [ref=f1e299]:
                        - img "left" [ref=f1e300]
                    - listitem "1" [ref=f1e303] [cursor=pointer]
                    - listitem "下一页" [ref=f1e305]:
                      - button [disabled] [ref=f1e306]:
                        - img "right" [ref=f1e307]
                    - listitem [ref=f1e310]:
                      - generic [ref=f1e311]:
                        - generic "20 条/页" [ref=f1e312]:
                          - text: 20 条/页
                          - combobox "页码" [ref=f1e313]
                        - img "down" [ref=f1e315]
                  - generic [ref=f1e318]: 截至 2026-11-03T12:56:28.827011751Z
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
      |                  ^ Error: Isolated Docker compose failed (3): ERROR:  Desktop session origin and original expiry are immutable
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
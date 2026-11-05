# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual default and current model enable races preserve grants and original session Key
- Location: tests/e2e/desktop-native-session.spec.ts:83:1

# Error details

```
Error: PUT /grants/ENTERPRISE/1: VALIDATION_ERROR

expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 400
```

# Page snapshot

```yaml
- generic [ref=f2e4]:
  - complementary [ref=f2e6]:
    - generic [ref=f2e7]:
      - menu [ref=f2e9]:
        - menuitem [ref=f2e10] [cursor=pointer]:
          - button "首页" [ref=f2e12]
        - menuitem [ref=f2e17] [cursor=pointer]:
          - button "appstore 当前预算" [ref=f2e19]:
            - generic [ref=f2e20]:
              - img "appstore" [ref=f2e22]
              - generic [ref=f2e25]: 当前预算
        - menuitem [ref=f2e26] [cursor=pointer]:
          - button "历史日志" [ref=f2e28]
        - menuitem [ref=f2e33] [cursor=pointer]:
          - button "appstore 模型与 Provider" [ref=f2e35]:
            - generic [ref=f2e36]:
              - img "appstore" [ref=f2e38]
              - generic [ref=f2e41]: 模型与 Provider
        - menuitem [ref=f2e42] [cursor=pointer]:
          - button "原生主体初始化" [ref=f2e44]
        - menuitem [ref=f2e49] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f2e51]
        - menuitem "系统管理" [ref=f2e56] [cursor=pointer]
        - menuitem "系统监控" [ref=f2e62] [cursor=pointer]
        - menuitem "系统工具" [ref=f2e68] [cursor=pointer]
        - menuitem "测试菜单" [ref=f2e74] [cursor=pointer]
        - menuitem [ref=f2e80] [cursor=pointer]:
          - button "AI会话" [ref=f2e82]
        - menuitem [ref=f2e87] [cursor=pointer]:
          - button "PLUS官网" [ref=f2e89]
      - generic [ref=f2e94] [cursor=pointer]
  - generic [ref=f2e97]:
    - banner [ref=f2e98]
    - banner [ref=f2e99]:
      - generic [ref=f2e100]:
        - generic [ref=f2e102]:
          - img "logo" [ref=f2e103]
          - generic [ref=f2e104]: DasWork
        - generic [ref=f2e108]:
          - button "搜索菜单" [ref=f2e110] [cursor=pointer]:
            - img "search" [ref=f2e112]
          - button [ref=f2e117] [cursor=pointer]:
            - img "bell" [ref=f2e119]
          - button "查询操作" [ref=f2e123] [cursor=pointer]
          - button "Gitee" [ref=f2e126] [cursor=pointer]:
            - img "github" [ref=f2e128]
          - button "文档" [ref=f2e132] [cursor=pointer]:
            - img "question-circle" [ref=f2e134]
          - button "全屏" [ref=f2e139] [cursor=pointer]:
            - img "fullscreen" [ref=f2e141]
          - button "语言" [ref=f2e145] [cursor=pointer]:
            - img "global" [ref=f2e147]
          - button "布局大小" [ref=f2e151] [cursor=pointer]:
            - img "column-height" [ref=f2e153]
          - button "布局设置" [ref=f2e157] [cursor=pointer]:
            - img "setting" [ref=f2e159]
          - generic [ref=f2e162] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f2e167]:
      - generic [ref=f2e168]:
        - generic [ref=f2e169]:
          - button "首页" [ref=f2e170] [cursor=pointer]
          - button "appstore 模型与 Provider close" [ref=f2e174] [cursor=pointer]:
            - img "appstore" [ref=f2e176]
            - generic [ref=f2e179]: 模型与 Provider
            - img "close" [ref=f2e180]
        - button [ref=f2e183] [cursor=pointer]:
          - img "down" [ref=f2e185]
        - button "reload 刷新" [ref=f2e188] [cursor=pointer]:
          - img "reload" [ref=f2e190]
          - generic [ref=f2e193]: 刷新
      - main [ref=f2e195]:
        - generic [ref=f2e196]:
          - generic [ref=f2e198]:
            - generic [ref=f2e199]: 模型与 Provider
            - button "重新读取" [ref=f2e201] [cursor=pointer]
          - generic [ref=f2e203]:
            - generic [ref=f2e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-03T18:37:40.260048455Z
            - alert [ref=f2e205]:
              - generic [ref=f2e206]:
                - generic [ref=f2e207]: 当前可管理配置草稿和持久凭据
                - generic [ref=f2e208]: 在线资格尚未接入
            - generic [ref=f2e209]: 企业默认：2117687318198075392 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f2e211]:
          - generic [ref=f2e212]:
            - tablist [ref=f2e213]:
              - generic [ref=f2e215]:
                - tab "模型目录" [selected] [ref=f2e217] [cursor=pointer]
                - tab "Provider" [ref=f2e219] [cursor=pointer]
                - tab "授权" [ref=f2e221] [cursor=pointer]
                - tab "实例盘点" [ref=f2e223] [cursor=pointer]
            - generic:
              - generic:
                - tabpanel "模型目录"
          - generic [ref=f2e224]:
            - generic [ref=f2e226]:
              - generic "名称 / ID" [ref=f2e228]: "名称 / ID :"
              - textbox "名称 / ID :" [ref=f2e232]:
                - /placeholder: 输入后按 Enter 或查询
            - button "查 询" [ref=f2e238] [cursor=pointer]
            - button "重置筛选" [ref=f2e240] [cursor=pointer]
          - generic [ref=f2e242]:
            - generic [ref=f2e244]:
              - generic [ref=f2e245]:
                - generic: 全部 Provider
                - combobox "模型 Provider 筛选" [ref=f2e246]
              - img "down" [ref=f2e248]
            - generic [ref=f2e252] [cursor=pointer]:
              - generic [ref=f2e253]:
                - generic: 全部启停
                - combobox "模型启停筛选" [ref=f2e254]
              - img "down" [ref=f2e256]
            - generic [ref=f2e260] [cursor=pointer]:
              - generic [ref=f2e261]:
                - generic: 全部检查状态
                - combobox "候选检查状态筛选" [ref=f2e262]
              - img "down" [ref=f2e264]
            - button "新增模型" [ref=f2e268] [cursor=pointer]
            - button "设置企业默认" [ref=f2e271] [cursor=pointer]
          - table [ref=f2e279]:
            - rowgroup [ref=f2e280]:
              - row [ref=f2e281]:
                - columnheader "模型名称" [ref=f2e282]
                - columnheader "ID / 别名" [ref=f2e283]
                - columnheader "Provider ID" [ref=f2e284]
                - columnheader "活动绑定" [ref=f2e285]
                - columnheader "候选版本 / 检查" [ref=f2e286]
                - columnheader "企业默认" [ref=f2e287]
                - columnheader "启停" [ref=f2e288]
            - rowgroup [ref=f2e289]:
              - row [ref=f2e290]:
                - cell [ref=f2e291]:
                  - button "本地会话保留模型" [ref=f2e292] [cursor=pointer]
                - cell "2117687318198075392 / session-75bc04c8" [ref=f2e294]
                - cell "2117687311864676352" [ref=f2e295]
                - cell "当前配置 · 映射 1" [ref=f2e296]
                - cell "无" [ref=f2e297]
                - cell "是" [ref=f2e298]
                - cell "已启用" [ref=f2e299]
              - row [ref=f2e300]:
                - cell [ref=f2e301]:
                  - button "本地会话整链模型" [ref=f2e302] [cursor=pointer]
                - cell "2117687313949245440 / session-92f85bdb" [ref=f2e304]
                - cell "2117687311864676352" [ref=f2e305]
                - cell "当前配置 · 映射 1" [ref=f2e306]
                - cell "无" [ref=f2e307]
                - cell "否" [ref=f2e308]
                - cell "已启用" [ref=f2e309]
          - generic [ref=f2e310]:
            - list [ref=f2e312]:
              - listitem [ref=f2e313]: 共 2 条
              - listitem "上一页" [ref=f2e314]:
                - button [disabled] [ref=f2e315]:
                  - img "left" [ref=f2e316]
              - listitem "1" [ref=f2e319] [cursor=pointer]
              - listitem "下一页" [ref=f2e321]:
                - button [disabled] [ref=f2e322]:
                  - img "right" [ref=f2e323]
              - listitem [ref=f2e326]:
                - generic [ref=f2e327]:
                  - generic "20 条/页" [ref=f2e328]:
                    - text: 20 条/页
                    - combobox "页码" [ref=f2e329]
                  - img "down" [ref=f2e331]
            - generic [ref=f2e334]: 截至 2026-11-03T18:37:40.215272661Z
```

# Test source

```ts
  57  |   throw new Error('Run the default-duration long queue scenario independently');
  58  | if (compaction && (faults || access || budget || logWriter || budgetCycle || calendar))
  59  |   throw new Error('Run the default-duration native compaction scenario independently');
  60  | if (hostTools && (faults || access || budget || logWriter || budgetCycle || calendar))
  61  |   throw new Error('Run the default-duration native host tool scenario independently');
  62  | if (commandTools && (faults || access || budget || logWriter || budgetCycle || calendar))
  63  |   throw new Error('Run the default-duration native command scenario independently');
  64  | if (goalSteer && (faults || access || budget || logWriter || budgetCycle || calendar))
  65  |   throw new Error('Run the default-duration Goal and steer scenario independently');
  66  | if (securityRevocation && (faults || access || budget || logWriter || budgetCycle || calendar))
  67  |   throw new Error('Run the default-duration security revocation scenario independently');
  68  | if (!['BUDGET_CYCLE', 'DAILY_WRITER'].includes(calendarScenario) || (!calendar && calendarScenario !== 'BUDGET_CYCLE'))
  69  |   throw new Error('Unknown or non-calendar native calendar scenario');
  70  | if (calendar && !budgetCycle) throw new Error('Calendar fixture requires the owned budget cycle mode');
  71  | if (
  72  |   budgetCycle &&
  73  |   (faults || access || budget || logWriter || process.env.MANAGEMENT_NATIVE_BUDGET_RECOVERY === 'true')
  74  | )
  75  |   throw new Error('Run the reset-only native cycle clock independently of other modes');
  76  | if (logWriter && (faults || access || budget))
  77  |   throw new Error('Run the native log writer check with the default positive session only');
  78  | if (faults && access) throw new Error('Run session expiry faults and authorization updates independently');
  79  | if (budget && (!access || faults))
  80  |   throw new Error('Budget attribution requires the owned default-duration access mode');
  81  | // Apply the existing scenario budget before per-test enterprise setup starts.
  82  | test.describe.configure({ timeout: securityRevocation || budget || access || longQueue || goalSteer || commandTools || hostTools || compaction || providerRecovery || modelControls ? 900_000 : faults || budgetCycle || gitScenario ? 600_000 : 420_000 });
  83  | test(
  84  |   modelControls
  85  |     ? 'actual default and current model enable races preserve grants and original session Key'
  86  |     : providerRecovery
  87  |     ? 'actual credential update and explicit Provider recovery preserve selected model and session boundaries'
  88  |     : compaction
  89  |     ? 'actual native auto-compaction and history retain original session Key across restart'
  90  |     : hostTools
  91  |     ? 'actual native host tools read owned terminal output and retain original session Key across restart'
  92  |     : commandTools
  93  |     ? 'actual native command approval, refusal and history retain the original session Key without replay'
  94  |     : goalSteer
  95  |     ? 'actual Desktop Goal continuation and running-turn steer preserve the original native session Key'
  96  |     : longQueue
  97  |     ? 'actual Desktop active stream exceeds 300 seconds and queued continuation keeps the original session Key'
  98  |     : gitRaces
  99  |     ? 'actual Desktop Git before-send and completed-native cancellation never commit or replay'
  100 |     : gitFaults
  101 |     ? 'actual Desktop one-shot Git cancellation, lifecycle, timeout and app-server crash never commit or replay'
  102 |     : gitCommitMessage
  103 |     ? 'actual Desktop one-shot Git generation shares the native session Key and never recovers after restart'
  104 |     : securityRevocation
  105 |     ? 'actual Desktop logout, disable and password reset revoke original session Keys without affecting independent sessions'
  106 |     : budgetCycle
  107 |     ? calendar
  108 |       ? calendarScenario === 'DAILY_WRITER'
  109 |         ? 'actual Desktop daily writer and Java distinguish native date labels from Shanghai log dates'
  110 |         : 'actual Desktop writer and Java budget form cross the same isolated container calendar month'
  111 |       : 'actual Desktop request settles after the registered native budget job crosses a controlled month boundary'
  112 |     : logWriter
  113 |       ? 'actual Desktop native log writer reaches private Java read and fixed-employee personnel page'
  114 |       : budget
  115 |         ? 'actual Desktop original Keys retain historical costs and enforce enterprise, user and three department budget levels'
  116 |         : access
  117 |           ? 'actual Desktop multi-client original Keys survive partial department update and administrator retry'
  118 |           : faults
  119 |             ? 'actual Desktop short-session expiry, native expiry, Hook outage and logout cleanup faults'
  120 |             : 'employee login delivers one native 24-hour Key and actual Desktop chat uses native authentication and session Hook',
  121 |   async ({ admin, deployment, page: managementPage }, testInfo) => {
  122 |     const scenarioStartedAt = Date.now();
  123 |     const proof: Record<string, any> = {
  124 |       scope:
  125 |         'actual Java/native/Hook/Electron/Main/preload/Renderer/pinned app-server; explicit mock enterprise licence and synthetic provider',
  126 |       formalAcceptance: false,
  127 |       paidSupplierCalls: 0,
  128 |       costCny: '0.00',
  129 |       checkpoints: [],
  130 |       positiveInferenceAccepted: false,
  131 |       faultMatrixAccepted: false,
  132 |       accessUpdatesAccepted: false,
  133 |       budgetAttributionAccepted: false,
  134 |       budgetMatrixAccepted: false,
  135 |       configuredDurationSeconds: faults ? 90 : 86400
  136 |     };
  137 |     const checkpoint = (value: string) => {
  138 |       proof.checkpoints.push(value);
  139 |       const elapsedMs = Date.now() - scenarioStartedAt;
  140 |       (proof.checkpointTimings ??= []).push({ checkpoint: value, elapsedMs });
  141 |       console.log('NATIVE_SESSION_TIMING ' + JSON.stringify({ checkpoint: value, elapsedMs }));
  142 |       console.log('NATIVE_SESSION_CHECKPOINT ' + value);
  143 |     };
  144 |     const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
  145 |     const native = async (method: string, path: string, body?: object, expected = 200) => {
  146 |       const response = await fetch(deployment.baseURL + '/api/enterprise/ai' + path, {
  147 |         method,
  148 |         headers: {
  149 |           'Content-Type': 'application/json',
  150 |           'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1',
  151 |           Authorization: 'Bearer ' + admin.token
  152 |         },
  153 |         body: body === undefined ? undefined : JSON.stringify(body),
  154 |         signal: AbortSignal.timeout(60_000)
  155 |       });
  156 |       const value = await response.json();
> 157 |       expect(response.status, method + ' ' + path + ': ' + (value.errorCode ?? value.code)).toBe(expected);
      |                                                                                             ^ Error: PUT /grants/ENTERPRISE/1: VALIDATION_ERROR
  158 |       return value.data;
  159 |     };
  160 |     let app: ElectronApplication | undefined;
  161 |     const clients: ElectronApplication[] = [];
  162 |     let backendPaused = false;
  163 |     let activeGate: string | undefined;
  164 |     let activeBudgetGate: string | undefined;
  165 |     const root = await mkdtemp(join(tmpdir(), 'daswork-native-session-desktop-'));
  166 |     try {
  167 |       const budgetParent = budget ? await admin.department('SESSION-PARENT') : null;
  168 |       const department = await admin.department('SESSION', budgetParent ? { parentId: budgetParent.id } : {});
  169 |       const employee = await admin.person('native.employee', department.id);
  170 |       await admin.activate(employee);
  171 |       checkpoint('real-business-employee-active');
  172 |       const rootDepartment = await deployment.sql('select root_dept_id::text from enterprise_instance where id=1');
  173 |       const provision = async (subject: string, subjectId: string) => {
  174 |         const mapping = await native(
  175 |           'POST',
  176 |           '/native-subjects',
  177 |           {
  178 |             ...contract,
  179 |             commandId: randomUUID(),
  180 |             reason: '显式隔离会话整链主体',
  181 |             subject,
  182 |             subjectId,
  183 |             initialBudgetAction: subject === 'USER' ? 'REMOVE' : 'LIMIT',
  184 |             initialLimit: subject === 'USER' ? null : '1'
  185 |           },
  186 |           201
  187 |         );
  188 |         await native(
  189 |           'POST',
  190 |           '/native-subjects/' + mapping.id + ':provision',
  191 |           { ...contract, commandId: randomUUID(), reason: '显式隔离原生主体初始化', expectedVersion: mapping.version },
  192 |           202
  193 |         );
  194 |         const observed = await native('GET', '/native-subjects/' + mapping.id);
  195 |         if (gitCommitMessage || gitFaults || gitRaces) {
  196 |           (proof.subjectProvisionObservations ??= []).push({
  197 |             subject, state: observed.subject.state,
  198 |             steps: observed.steps.map((step: { action: string; state: string }) => ({ action: step.action, state: step.state }))
  199 |           });
  200 |         }
  201 |         expect(observed.subject.state, 'native subject ' + subject).toBe('VERIFIED');
  202 |       };
  203 |       await provision('ORGANIZATION', '1');
  204 |       await provision('DEPARTMENT', rootDepartment);
  205 |       if (budgetParent) await provision('DEPARTMENT', budgetParent.id);
  206 |       await provision('DEPARTMENT', department.id);
  207 |       await provision('USER', employee.id);
  208 |       const destination = access
  209 |         ? await admin.department('SESSION-DEST', budgetParent ? { parentId: budgetParent.id } : {})
  210 |         : null;
  211 |       if (destination) await provision('DEPARTMENT', destination.id);
  212 |       checkpoint('actual-native-budget-subjects-verified');
  213 | 
  214 |       const provider = await admin.post('/enterprise/ai/providers', {
  215 |         commandId: randomUUID(),
  216 |         reason: '显式本地合成来源',
  217 |         name: '会话整链本地来源',
  218 |         protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
  219 |         endpoint: 'https://api.provider.test/v1'
  220 |       });
  221 |       await native('PUT', '/providers/' + provider.id + '/credentials', {
  222 |         ...contract,
  223 |         reason: '本地合成凭据',
  224 |         apiKey: 'native-price-fixture'
  225 |       });
  226 |       const configureModel = async (displayName: string) => {
  227 |         const model = await admin.post('/enterprise/ai/models', {
  228 |           commandId: randomUUID(),
  229 |           reason: '显式本地会话整链',
  230 |           alias: 'session-' + randomUUID().slice(0, 8),
  231 |           displayName
  232 |         });
  233 |         const path = '/models/' + model.id + '/configuration';
  234 |         const priceSource = '显式本地合成价格，不证明真实供应商人民币费用';
  235 |         const saved = await native('PUT', path, {
  236 |           ...contract,
  237 |           commandId: randomUUID(),
  238 |           reason: '隔离会话模型配置',
  239 |           expectedVersion: model.version,
  240 |           mapping: {
  241 |             providerId: provider.id,
  242 |             providerConfigVersion: '1',
  243 |             upstreamModel: 'session-synthetic',
  244 |             upstreamVersionOrAlias: 'session-synthetic-v1',
  245 |             inputTypes: ['TEXT'],
  246 |             contextTokens: 128000,
  247 |             maxOutputTokens: 4096,
  248 |             requiredCapabilities: []
  249 |           },
  250 |           pricing: {
  251 |             currency: 'CNY',
  252 |             changes: {
  253 |               input_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '1.01' },
  254 |               output_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '2.02' }
  255 |             }
  256 |           },
  257 |           priceSource
```
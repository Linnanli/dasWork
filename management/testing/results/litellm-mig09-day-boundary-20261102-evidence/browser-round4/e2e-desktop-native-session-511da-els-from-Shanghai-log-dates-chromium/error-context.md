# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop daily writer and Java distinguish native date labels from Shanghai log dates
- Location: tests/e2e/desktop-native-session.spec.ts:40:1

# Error details

```
Error: {"id":"4d1c09c5-8b0e-4d64-803e-746afc4b4a3e","phase":"AFTER","boundary":"2026-11-30T16:00:00.000Z","clockScope":"CONTAINER_REALTIME","realCalendarRollover":false,"state":"FAILED","failureClass":"RuntimeError","failureCheckpoint":"WALL_CLOCK_PHASE","clockObservation":{"observedAt":"2026-11-30T15:33:20.493198+00:00","boundary":"2026-11-30T16:00:00+00:00","distanceSeconds":-1599.506802}}

expect(received).toBe(expected) // Object.is equality

Expected: "FINISHED"
Received: "FAILED"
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
          - button "appstore 模型与 Provider" [ref=f1e28]:
            - generic [ref=f1e29]:
              - img "appstore" [ref=f1e31]
              - generic [ref=f1e34]: 模型与 Provider
        - menuitem [ref=f1e35] [cursor=pointer]:
          - button "原生主体初始化" [ref=f1e37]
        - menuitem [ref=f1e42] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f1e44]
        - menuitem "系统管理" [ref=f1e49] [cursor=pointer]
        - menuitem "系统监控" [ref=f1e55] [cursor=pointer]
        - menuitem "系统工具" [ref=f1e61] [cursor=pointer]
        - menuitem "测试菜单" [ref=f1e67] [cursor=pointer]
        - menuitem [ref=f1e73] [cursor=pointer]:
          - button "AI会话" [ref=f1e75]
        - menuitem [ref=f1e80] [cursor=pointer]:
          - button "PLUS官网" [ref=f1e82]
      - generic [ref=f1e87] [cursor=pointer]
  - generic [ref=f1e90]:
    - banner [ref=f1e91]
    - banner [ref=f1e92]:
      - generic [ref=f1e93]:
        - generic [ref=f1e95]:
          - img "logo" [ref=f1e96]
          - generic [ref=f1e97]: DasWork
        - generic [ref=f1e101]:
          - button "搜索菜单" [ref=f1e103] [cursor=pointer]:
            - img "search" [ref=f1e105]
          - button [ref=f1e110] [cursor=pointer]:
            - img "bell" [ref=f1e112]
          - button "查询操作" [ref=f1e116] [cursor=pointer]
          - button "Gitee" [ref=f1e119] [cursor=pointer]:
            - img "github" [ref=f1e121]
          - button "文档" [ref=f1e125] [cursor=pointer]:
            - img "question-circle" [ref=f1e127]
          - button "全屏" [ref=f1e132] [cursor=pointer]:
            - img "fullscreen" [ref=f1e134]
          - button "语言" [ref=f1e138] [cursor=pointer]:
            - img "global" [ref=f1e140]
          - button "布局大小" [ref=f1e144] [cursor=pointer]:
            - img "column-height" [ref=f1e146]
          - button "布局设置" [ref=f1e150] [cursor=pointer]:
            - img "setting" [ref=f1e152]
          - generic [ref=f1e155] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f1e160]:
      - generic [ref=f1e161]:
        - generic [ref=f1e162]:
          - button "首页" [ref=f1e163] [cursor=pointer]
          - button "appstore 模型与 Provider close" [ref=f1e167] [cursor=pointer]:
            - img "appstore" [ref=f1e169]
            - generic [ref=f1e172]: 模型与 Provider
            - img "close" [ref=f1e173]
        - button [ref=f1e176] [cursor=pointer]:
          - img "down" [ref=f1e178]
        - button "reload 刷新" [ref=f1e181] [cursor=pointer]:
          - img "reload" [ref=f1e183]
          - generic [ref=f1e186]: 刷新
      - main [ref=f1e188]:
        - generic [ref=f1e189]:
          - generic [ref=f1e191]:
            - generic [ref=f1e192]: 模型与 Provider
            - button "重新读取" [ref=f1e194] [cursor=pointer]
          - generic [ref=f1e196]:
            - generic [ref=f1e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-30T15:32:35.614923391Z
            - alert [ref=f1e198]:
              - generic [ref=f1e199]:
                - generic [ref=f1e200]: 当前可管理配置草稿和持久凭据
                - generic [ref=f1e201]: 在线资格尚未接入
            - generic [ref=f1e202]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f1e203]:
          - generic [ref=f1e205]:
            - generic [ref=f1e206]: Provider 详情
            - button "返回列表" [ref=f1e208] [cursor=pointer]
          - generic [ref=f1e210]:
            - table [ref=f1e213]:
              - rowgroup [ref=f1e214]:
                - row [ref=f1e215]:
                  - rowheader "名称" [ref=f1e216]
                  - cell "会话整链本地来源" [ref=f1e217]
                  - rowheader "ID" [ref=f1e218]
                  - cell "2127425367663710208" [ref=f1e219]
                - row [ref=f1e220]:
                  - rowheader "状态" [ref=f1e221]
                  - cell "已启用" [ref=f1e222]
                  - rowheader "当前版本" [ref=f1e223]
                  - cell "2" [ref=f1e224]
                - row [ref=f1e225]:
                  - rowheader "协议" [ref=f1e226]
                  - cell "OpenAI Chat Completions 草稿" [ref=f1e227]
                  - rowheader "当前配置版本" [ref=f1e228]
                  - cell "1" [ref=f1e229]
                - row [ref=f1e230]:
                  - rowheader "服务地址" [ref=f1e231]
                  - cell "https://api.provider.test/v1" [ref=f1e232]
                  - rowheader "凭据状态" [ref=f1e233]
                  - cell "曾收到原生保存回执；当前值及模型可用性待检查" [ref=f1e234]
                - row [ref=f1e235]:
                  - rowheader "凭据更新时间" [ref=f1e236]
                  - cell "2026-11-30T15:31:48.318373Z" [ref=f1e237]
                  - rowheader "已配置字段" [ref=f1e238]
                  - cell "apiKey" [ref=f1e239]
            - generic [ref=f1e240]: 更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
            - generic [ref=f1e241]:
              - button "编辑配置" [ref=f1e243] [cursor=pointer]
              - button "启用 Provider" [disabled] [ref=f1e246]
              - button "停用 Provider" [ref=f1e248] [cursor=pointer]
              - button "删除 Provider（保留历史）" [ref=f1e251] [cursor=pointer]
            - generic [ref=f1e253]:
              - tablist [ref=f1e254]:
                - generic [ref=f1e256]:
                  - tab "配置版本" [selected] [ref=f1e258] [cursor=pointer]
                  - tab "LiteLLM 凭据" [ref=f1e260] [cursor=pointer]
                  - tab "关联模型及固定绑定" [ref=f1e262] [cursor=pointer]
                  - tab "操作记录" [ref=f1e264] [cursor=pointer]
              - tabpanel "配置版本" [ref=f1e267]:
                - table [ref=f1e274]:
                  - rowgroup [ref=f1e275]:
                    - row [ref=f1e276]:
                      - columnheader "配置版本" [ref=f1e277]
                      - columnheader "协议" [ref=f1e278]
                      - columnheader "服务地址" [ref=f1e279]
                      - columnheader "创建时间" [ref=f1e280]
                  - rowgroup [ref=f1e281]:
                    - row [ref=f1e282]:
                      - cell "1" [ref=f1e283]
                      - cell "OPENAI_CHAT_COMPLETIONS_V1" [ref=f1e284]
                      - cell "https://api.provider.test/v1" [ref=f1e285]
                      - cell "2026-11-30T15:31:47.953386Z" [ref=f1e286]
                - generic [ref=f1e287]:
                  - list [ref=f1e289]:
                    - listitem [ref=f1e290]: 共 1 条
                    - listitem "上一页" [ref=f1e291]:
                      - button [disabled] [ref=f1e292]:
                        - img "left" [ref=f1e293]
                    - listitem "1" [ref=f1e296] [cursor=pointer]
                    - listitem "下一页" [ref=f1e298]:
                      - button [disabled] [ref=f1e299]:
                        - img "right" [ref=f1e300]
                    - listitem [ref=f1e303]:
                      - generic [ref=f1e304]:
                        - generic "20 条/页" [ref=f1e305]:
                          - text: 20 条/页
                          - combobox "页码" [ref=f1e306]
                        - img "down" [ref=f1e308]
                  - generic [ref=f1e311]: 截至 2026-11-30T15:32:35.824506825Z
```

# Test source

```ts
  167 |   > {
  168 |     const raw = await readFile(this.budgetRecoveryFile('budget-recovery-observations.jsonl'), 'utf8').catch(
  169 |       (error: NodeJS.ErrnoException) => {
  170 |         if (error.code === 'ENOENT') return '';
  171 |         throw error;
  172 |       }
  173 |     );
  174 |     return raw.trim()
  175 |       ? raw
  176 |           .trim()
  177 |           .split('\n')
  178 |           .map(line => JSON.parse(line))
  179 |       : [];
  180 |   }
  181 |   nativeSql(statement: string) {
  182 |     return this.compose(
  183 |       [
  184 |         'exec',
  185 |         '-T',
  186 |         'native-postgres',
  187 |         'psql',
  188 |         '-X',
  189 |         '-v',
  190 |         'ON_ERROR_STOP=1',
  191 |         '-U',
  192 |         'native_keys',
  193 |         '-d',
  194 |         'native_keys',
  195 |         '-At'
  196 |       ],
  197 |       statement
  198 |     );
  199 |   }
  200 |   private faultPath(name: string) {
  201 |     if (
  202 |       !this.tlsRoot ||
  203 |       (process.env.MANAGEMENT_NATIVE_SESSION_FAULTS !== 'true' &&
  204 |         process.env.MANAGEMENT_NATIVE_SESSION_ACCESS !== 'true' &&
  205 |         process.env.MANAGEMENT_NATIVE_BUDGET_CYCLE !== 'true')
  206 |     )
  207 |       throw new Error('Explicit owned session fault fixture required');
  208 |     return join(this.tlsRoot, 'session-faults', name);
  209 |   }
  210 |   async armInferenceGate() {
  211 |     const id = randomUUID();
  212 |     await writeFile(this.faultPath('arm.json'), JSON.stringify({ id }), { mode: 0o600 });
  213 |     return id;
  214 |   }
  215 |   async gateArrived(id: string) {
  216 |     return readFile(this.faultPath(id + '.arrived')).then(
  217 |       () => true,
  218 |       () => false
  219 |     );
  220 |   }
  221 |   async releaseInferenceGate(id: string) {
  222 |     await writeFile(this.faultPath(id + '.release'), '', { mode: 0o600 });
  223 |   }
  224 |   async armBudgetResponseGate() {
  225 |     if (
  226 |       process.env.MANAGEMENT_NATIVE_SESSION_BUDGET !== 'true' &&
  227 |       process.env.MANAGEMENT_NATIVE_BUDGET_CYCLE !== 'true'
  228 |     )
  229 |       throw new Error('Explicit owned budget attribution fixture required');
  230 |     const id = randomUUID();
  231 |     await writeFile(this.faultPath('budget-response-arm.json'), JSON.stringify({ id }), { mode: 0o600 });
  232 |     return id;
  233 |   }
  234 |   async budgetUpstreamArrived(id: string) {
  235 |     return readFile(this.faultPath(id + '.upstream-arrived')).then(
  236 |       () => true,
  237 |       () => false
  238 |     );
  239 |   }
  240 |   async releaseBudgetResponseGate(id: string) {
  241 |     await writeFile(this.faultPath(id + '.upstream-release'), '', { mode: 0o600 });
  242 |   }
  243 |   async budgetCycleTick(phase: 'BEFORE' | 'AFTER', boundary: string) {
  244 |     if (process.env.MANAGEMENT_NATIVE_BUDGET_CYCLE !== 'true')
  245 |       throw new Error('Explicit owned budget cycle fixture required');
  246 |     const id = randomUUID();
  247 |     const marker = this.faultPath('budget-cycle-tick.json');
  248 |     const pending = marker + '.' + id + '.tmp';
  249 |     await writeFile(pending, JSON.stringify({ id, phase, boundary }), { mode: 0o600 });
  250 |     await rename(pending, marker);
  251 |     let result: Record<string, any> | undefined;
  252 |     await expect
  253 |       .poll(
  254 |         async () => {
  255 |           result = await readFile(this.faultPath(id + '.budget-cycle-done'), 'utf8').then(
  256 |             raw => JSON.parse(raw),
  257 |             (error: NodeJS.ErrnoException) => {
  258 |               if (error.code === 'ENOENT') return undefined;
  259 |               throw error;
  260 |             }
  261 |           );
  262 |           return result?.state;
  263 |         },
  264 |         { timeout: 45_000, message: 'Actual registered reset job completes under the owned reset-only clock' }
  265 |       )
  266 |       .not.toBeUndefined();
> 267 |     expect(result?.state, JSON.stringify(result)).toBe('FINISHED');
      |                                                   ^ Error: {"id":"4d1c09c5-8b0e-4d64-803e-746afc4b4a3e","phase":"AFTER","boundary":"2026-11-30T16:00:00.000Z","clockScope":"CONTAINER_REALTIME","realCalendarRollover":false,"state":"FAILED","failureClass":"RuntimeError","failureCheckpoint":"WALL_CLOCK_PHASE","clockObservation":{"observedAt":"2026-11-30T15:33:20.493198+00:00","boundary":"2026-11-30T16:00:00+00:00","distanceSeconds":-1599.506802}}
  268 |     return result!;
  269 |   }
  270 |   async gateResult(id: string): Promise<{
  271 |     status: number;
  272 |     sessionCheckRejected: boolean;
  273 |     nativeAuthenticationRejected: boolean;
  274 |     nativeModelAuthorizationRejected: boolean;
  275 |     nativeBudgetRejected?: boolean;
  276 |   } | null> {
  277 |     return readFile(this.faultPath(id + '.done'), 'utf8').then(
  278 |       value => JSON.parse(value),
  279 |       () => null
  280 |     );
  281 |   }
  282 |   async setDeleteUnavailable(blocked: boolean) {
  283 |     if (blocked) await writeFile(this.faultPath('delete-unavailable'), '', { mode: 0o600 });
  284 |     else await rm(this.faultPath('delete-unavailable'), { force: true });
  285 |   }
  286 |   async restrictTeamModels(teamId: string, organizationId: string, routes: string[]) {
  287 |     if (process.env.MANAGEMENT_NATIVE_SESSION_ACCESS !== 'true')
  288 |       throw new Error('Explicit owned authorization fixture required');
  289 |     const result = await this.compose(
  290 |       [
  291 |         'exec',
  292 |         '-T',
  293 |         'native-management',
  294 |         '/app/.venv/bin/python',
  295 |         '-c',
  296 |         `
  297 | import json,os,ssl,sys,urllib.request
  298 | from uuid import uuid4
  299 | if (os.environ.get('DASWORK_NATIVE_SESSION_CHAIN_TEST') != '1'
  300 |         or os.environ.get('DASWORK_NATIVE_SESSION_ACCESS_TEST') != 'true'
  301 |         or os.environ.get('DASWORK_NATIVE_CONTRACT_MOCK_LICENSE') != '1'):
  302 |     raise RuntimeError('Owned Team setup requires explicit isolated access fixture')
  303 | context = ssl.create_default_context(cafile='/test-native/ca.crt')
  304 | target = json.load(sys.stdin)
  305 | def call(action, body):
  306 |     request = urllib.request.Request('https://localhost:4000/daswork/native-team-permission' + action,
  307 |         data=json.dumps(body).encode(), headers={'Content-Type': 'application/json',
  308 |         'Authorization': 'Bearer ' + os.environ['LITELLM_MASTER_KEY']}, method='POST')
  309 |     with urllib.request.urlopen(request, context=context, timeout=30) as response:
  310 |         return json.load(response)
  311 | ready = call(':ready', {'schemaVersion':1, 'requestId':str(uuid4())})
  312 | if ready['state'] != 'READY':
  313 |     raise RuntimeError('Owned Team writer not ready')
  314 | result = call(':write', {'schemaVersion':1, 'requestId':str(uuid4()),
  315 |     'expectedProcessId':ready['processId'], 'intentId':str(uuid4()), 'sendToken':str(uuid4()), 'scope':target})
  316 | if result['state'] != 'SUCCEEDED' or result['nativeStatus'] != 200:
  317 |     raise RuntimeError('Owned Team setup not confirmed: ' + result['state'])
  318 | print(json.dumps({name:result[name] for name in ('processId','intentId','state','nativeStatus')}))
  319 |       `
  320 |       ],
  321 |       JSON.stringify({ teamId, organizationId, routes })
  322 |     );
  323 |     return JSON.parse(result);
  324 |   }
  325 |   async setKeyUpdateRejection(sessionRef: string | null) {
  326 |     if (process.env.MANAGEMENT_NATIVE_SESSION_ACCESS !== 'true')
  327 |       throw new Error('Explicit owned authorization fixture required');
  328 |     if (sessionRef === null) await rm(this.faultPath('key-update-reject.json'), { force: true });
  329 |     else {
  330 |       if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(sessionRef))
  331 |         throw new Error('Invalid owned session reference');
  332 |       await writeFile(this.faultPath('key-update-reject.json'), JSON.stringify({ sessionRef }), { mode: 0o600 });
  333 |     }
  334 |   }
  335 |   async keyUpdateObservations(): Promise<
  336 |     { sessionRef: string; status: number | null; injected: boolean; step?: 'RESTRICT' }[]
  337 |   > {
  338 |     const raw = await readFile(this.faultPath('key-update-observations.jsonl'), 'utf8').catch(
  339 |       (error: NodeJS.ErrnoException) => {
  340 |         if (error.code === 'ENOENT') return '';
  341 |         throw error;
  342 |       }
  343 |     );
  344 |     return raw.trim()
  345 |       ? raw
  346 |           .trim()
  347 |           .split('\n')
  348 |           .map(line => JSON.parse(line))
  349 |       : [];
  350 |   }
  351 |   async setKeyResultUnavailable(sessionRef: string | null) {
  352 |     if (process.env.MANAGEMENT_NATIVE_SESSION_ACCESS !== 'true')
  353 |       throw new Error('Explicit owned authorization fixture required');
  354 |     if (sessionRef === null) await rm(this.faultPath('key-result-unavailable.json'), { force: true });
  355 |     else {
  356 |       if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(sessionRef))
  357 |         throw new Error('Invalid owned session reference');
  358 |       await writeFile(this.faultPath('key-result-unavailable.json'), JSON.stringify({ sessionRef }), { mode: 0o600 });
  359 |     }
  360 |   }
  361 |   async keyResultObservations(): Promise<
  362 |     {
  363 |       sessionRef: string;
  364 |       intentId: string;
  365 |       processId: string;
  366 |       action: ':write' | ':observe';
  367 |       originalState: string;
```
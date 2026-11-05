# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual credential update and explicit Provider recovery preserve selected model and session boundaries
- Location: tests/e2e/desktop-native-session.spec.ts:79:1

# Error details

```
TimeoutError: locator.click: Timeout 30000ms exceeded.
Call log:
  - waiting for getByRole('option', { name: '本地会话整链模型', exact: true })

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
            - generic [ref=f2e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-03T17:27:23.372990513Z
            - alert [ref=f2e205]:
              - generic [ref=f2e206]:
                - generic [ref=f2e207]: 当前可管理配置草稿和持久凭据
                - generic [ref=f2e208]: 在线资格尚未接入
            - generic [ref=f2e209]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f2e210]:
          - generic [ref=f2e212]:
            - generic [ref=f2e213]: Provider 详情
            - button "返回列表" [ref=f2e215] [cursor=pointer]
          - generic [ref=f2e217]:
            - table [ref=f2e220]:
              - rowgroup [ref=f2e221]:
                - row [ref=f2e222]:
                  - rowheader "名称" [ref=f2e223]
                  - cell "会话整链本地来源" [ref=f2e224]
                  - rowheader "ID" [ref=f2e225]
                  - cell "2117669574383366144" [ref=f2e226]
                - row [ref=f2e227]:
                  - rowheader "状态" [ref=f2e228]
                  - cell "已启用" [ref=f2e229]
                  - rowheader "当前版本" [ref=f2e230]
                  - cell "2" [ref=f2e231]
                - row [ref=f2e232]:
                  - rowheader "协议" [ref=f2e233]
                  - cell "OpenAI Chat Completions 草稿" [ref=f2e234]
                  - rowheader "当前配置版本" [ref=f2e235]
                  - cell "1" [ref=f2e236]
                - row [ref=f2e237]:
                  - rowheader "服务地址" [ref=f2e238]
                  - cell "https://api.provider.test/v1" [ref=f2e239]
                  - rowheader "凭据状态" [ref=f2e240]
                  - cell "曾收到原生保存回执；当前值及模型可用性待检查" [ref=f2e241]
                - row [ref=f2e242]:
                  - rowheader "凭据更新时间" [ref=f2e243]
                  - cell "2026-11-03T17:27:25.206552Z" [ref=f2e244]
                  - rowheader "已配置字段" [ref=f2e245]
                  - cell "apiKey" [ref=f2e246]
            - generic [ref=f2e247]: 更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
            - generic [ref=f2e248]:
              - button "编辑配置" [ref=f2e250] [cursor=pointer]
              - button "启用 Provider" [disabled] [ref=f2e253]
              - button "停用 Provider" [ref=f2e255] [cursor=pointer]
              - button "删除 Provider（保留历史）" [ref=f2e258] [cursor=pointer]
            - generic [ref=f2e260]:
              - tablist [ref=f2e261]:
                - generic [ref=f2e263]:
                  - tab "配置版本" [ref=f2e265] [cursor=pointer]
                  - tab "LiteLLM 凭据" [selected] [ref=f2e267] [cursor=pointer]
                  - tab "关联模型及固定绑定" [ref=f2e269] [cursor=pointer]
                  - tab "操作记录" [ref=f2e271] [cursor=pointer]
              - tabpanel "LiteLLM 凭据" [ref=f2e274]:
                - generic [ref=f2e275]:
                  - alert [ref=f2e277]:
                    - generic [ref=f2e278]:
                      - generic [ref=f2e279]: 原生凭据直接保存，历史版本记录保留查询
                      - generic [ref=f2e280]: 保存允许覆盖同一凭据。查询仅反映当前服务进程，不能证明本次输入值或模型采用情况。
                  - button "保存凭据" [ref=f2e282] [cursor=pointer]
                  - button "刷新凭据记录" [ref=f2e285] [cursor=pointer]
                  - generic [ref=f2e288]:
                    - generic [ref=f2e289]: 删除供应商凭据
                    - generic [ref=f2e292]:
                      - generic [ref=f2e293]: 当前所有模型绑定（含停用模型）必须解除。仅改映射未确认保存时，旧部署的凭据仍受保护。删除不会注销供应商平台的 API Key。
                      - generic [ref=f2e294]: 当前状态：尚未提交删除
                      - button "核对当前删除状态" [ref=f2e295] [cursor=pointer]
                      - generic [ref=f2e297]:
                        - generic [ref=f2e299]:
                          - generic "删除原因" [ref=f2e301]: "* 删除原因"
                          - textbox "* 删除原因" [ref=f2e305]
                        - generic [ref=f2e311] [cursor=pointer]:
                          - checkbox "我确认删除供应商凭据，保留历史记录" [ref=f2e313]
                          - generic [ref=f2e314]: 我确认删除供应商凭据，保留历史记录
                        - button "确认删除供应商凭据" [disabled] [ref=f2e315]
                      - alert [ref=f2e316]:
                        - generic [ref=f2e317]:
                          - generic [ref=f2e318]: 尚未提交删除
                          - generic [ref=f2e319]:
                            - generic [ref=f2e320]: 原生确认：尚未取得 · 最近查询：尚无观察
                            - generic [ref=f2e321]: 查询仅反映所达服务进程；未取得原发送确认时，查无对象仍不能认定删除成功。
                      - generic [ref=f2e322]:
                        - generic [ref=f2e324]:
                          - generic "原删除命令编号" [ref=f2e326]: "* 原删除命令编号"
                          - textbox "* 原删除命令编号" [ref=f2e330]
                        - generic [ref=f2e331]:
                          - button "查询原删除结果" [ref=f2e333] [cursor=pointer]
                          - generic [ref=f2e335]: 刷新页面后可用原编号查回，查询不会重发删除。
                  - generic [ref=f2e336]:
                    - table [ref=f2e343]:
                      - rowgroup [ref=f2e344]:
                        - row [ref=f2e345]:
                          - columnheader "凭据版本" [ref=f2e346]
                          - columnheader "所属配置版本" [ref=f2e347]
                          - columnheader "字段" [ref=f2e348]
                          - columnheader "状态" [ref=f2e349]
                          - columnheader "写入回执" [ref=f2e350]
                          - columnheader "最近查询" [ref=f2e351]
                          - columnheader "引用核查" [ref=f2e352]
                          - columnheader "原操作" [ref=f2e353]
                          - columnheader "更新时间" [ref=f2e354]
                      - rowgroup [ref=f2e355]:
                        - row [ref=f2e356]:
                          - cell "暂无记录" [ref=f2e357]
                    - generic [ref=f2e359]:
                      - list [ref=f2e361]:
                        - listitem [ref=f2e362]: 共 0 条
                        - listitem "上一页" [ref=f2e363]:
                          - button [disabled] [ref=f2e364]:
                            - img "left" [ref=f2e365]
                        - listitem "1" [ref=f2e368] [cursor=pointer]
                        - listitem "下一页" [ref=f2e370]:
                          - button [disabled] [ref=f2e371]:
                            - img "right" [ref=f2e372]
                        - listitem [ref=f2e375]:
                          - generic [ref=f2e376]:
                            - generic "20 条/页" [ref=f2e377]:
                              - text: 20 条/页
                              - combobox "页码" [ref=f2e378]
                            - img "down" [ref=f2e380]
                      - generic [ref=f2e383]: 截至 2026-11-03T17:27:25.294273Z
```

# Test source

```ts
  1   | import { expect, type Page } from '@playwright/test';
  2   | import { randomUUID } from 'node:crypto';
  3   | import type { Enterprise } from './enterprise.js';
  4   | import type { NativeSessionDeployment } from './native-session.js';
  5   | 
  6   | type Configuration = { model: Record<string, any>; path: string; saved: { commandId: string } };
  7   | 
  8   | /** Public management HTTP/forms and actual Desktop turns; only the owned supplier and lost ACK are synthetic. */
  9   | export async function verifyNativeProviderRecovery({
  10  |   page,
  11  |   managementPage,
  12  |   deployment,
  13  |   admin,
  14  |   native,
  15  |   providerId,
  16  |   primary,
  17  |   secondary,
  18  |   checkpoint,
  19  |   proof,
  20  |   onGate
  21  | }: {
  22  |   page: Page;
  23  |   managementPage: Page;
  24  |   deployment: NativeSessionDeployment;
  25  |   admin: Enterprise;
  26  |   native: (method: string, path: string, body?: object, expected?: number) => Promise<any>;
  27  |   providerId: string;
  28  |   primary: Configuration;
  29  |   secondary: Configuration;
  30  |   checkpoint: (name: string) => void;
  31  |   proof: Record<string, any>;
  32  |   onGate: (id: string | undefined) => void;
  33  | }) {
  34  |   const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
  35  |   for (const id of [providerId, primary.model.id, secondary.model.id]) expect(id).toMatch(/^[1-9][0-9]*$/);
  36  |   const session = async () =>
  37  |     JSON.parse(
  38  |       await deployment.sql(`select row_to_json(x) from
  39  |     (select s.ref::text,s.expires_at::text as "javaExpires",k.native_expires_at::text as "nativeExpires",
  40  |     k.native_fingerprint as fingerprint from enterprise_ai_desktop_session s
  41  |     join enterprise_ai_session_key k on k.session_ref=s.ref) x`)
  42  |     );
  43  |   const originalSession = await session();
  44  |   const provider = () => admin.get('/enterprise/ai/providers/' + providerId);
  45  |   const providerFacts = async () =>
  46  |     JSON.parse(
  47  |       await deployment.sql(`select row_to_json(x) from
  48  |     (select state,disable_epoch::text as "disableEpoch",native_credential_generation::text as generation,
  49  |     native_credential_saved_at::text as "savedAt" from enterprise_ai_provider where id=${providerId}) x`)
  50  |     );
  51  |   const model = (configuration: Configuration) => admin.get('/enterprise/ai/models/' + configuration.model.id);
  52  |   const observations = () => deployment.providerRecoveryObservations('upstream-auth');
  53  |   const calls = async () => (await observations()).length;
  54  |   const writes = () => deployment.providerRecoveryObservations('credential-writes');
  55  |   const newConversation = async () => {
  56  |     await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  57  |     await page.locator('[data-slot="model-selector-trigger"]').click();
  58  |     const refresh = page.getByRole('button', { name: '刷新模型目录', exact: true });
  59  |     await expect(refresh).toBeEnabled({ timeout: 30_000 });
  60  |     await refresh.click();
  61  |     await expect(refresh).toBeEnabled({ timeout: 30_000 });
> 62  |     await page.getByRole('option', { name: primary.model.displayName, exact: true }).click();
      |                                                                                      ^ TimeoutError: locator.click: Timeout 30000ms exceeded.
  63  |   };
  64  |   const send = async () => {
  65  |     await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  66  |     await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  67  |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  68  |   };
  69  |   const actualSuccess = async (label: string) => {
  70  |     await newConversation();
  71  |     const before = await calls();
  72  |     await send();
  73  |     await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 60_000 });
  74  |     const added = (await observations()).slice(before);
  75  |     expect(added).toEqual([{ credentialLabel: label, accepted: true }]);
  76  |     await expect.poll(session).toEqual(originalSession);
  77  |     expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('1');
  78  |     return added;
  79  |   };
  80  |   const disable = async (kind: 'MODEL' | 'PROVIDER', id: string, expectedVersion: string) => {
  81  |     const preview = await admin.post('/enterprise/ai/impacts:preview', {
  82  |       action: kind + '_DISABLE',
  83  |       targetId: id,
  84  |       expectedVersion,
  85  |       proposed: {}
  86  |     });
  87  |     return admin.post('/enterprise/ai/' + (kind === 'MODEL' ? 'models/' : 'providers/') + id + '/disable', {
  88  |       commandId: randomUUID(),
  89  |       reason: 'L16 明确本地停用',
  90  |       expectedVersion,
  91  |       previewId: preview.previewId
  92  |     });
  93  |   };
  94  |   const healthAndEnable = async (configuration: Configuration) => {
  95  |     const current = await model(configuration);
  96  |     const health = await native('POST', configuration.path + '/health', {
  97  |       ...contract,
  98  |       commandId: randomUUID(),
  99  |       reason: 'L16 当前凭据实际基础检查',
  100 |       expectedVersion: current.version,
  101 |       configurationCommandId: configuration.saved.commandId
  102 |     });
  103 |     expect(health.state).toBe('PASSED');
  104 |     const qualification = await native('GET', configuration.path + '/qualification');
  105 |     expect(qualification.state, qualification.blockedReasons.join(',')).toBe('CONFIGURATION_READY');
  106 |     const enabled = await native('POST', configuration.path + '/enable', {
  107 |       ...contract,
  108 |       commandId: randomUUID(),
  109 |       reason: 'L16 只恢复明确所选模型',
  110 |       expectedVersion: qualification.modelVersion,
  111 |       configurationCommandId: configuration.saved.commandId
  112 |     });
  113 |     expect(enabled.state).toBe('CONFIRMED');
  114 |   };
  115 |   const credentialDialog = async () => {
  116 |     await managementPage.goto('/admin/models?tab=providers&providerId=' + providerId);
  117 |     await managementPage.getByRole('tab', { name: 'LiteLLM 凭据', exact: true }).click();
  118 |     await managementPage.getByRole('button', { name: '保存凭据', exact: true }).click();
  119 |     return managementPage.getByRole('dialog', { name: '保存 LiteLLM 凭据', exact: true });
  120 |   };
  121 |   const save = async (apiKey: string, uncertain: boolean) => {
  122 |     const dialog = await credentialDialog();
  123 |     await dialog.getByLabel('新 API Key', { exact: true }).fill(apiKey);
  124 |     await dialog.getByLabel('原因', { exact: true }).fill('L16 显式本地合成凭据覆盖');
  125 |     const [response] = await Promise.all([
  126 |       managementPage.waitForResponse(
  127 |         value =>
  128 |           value.request().method() === 'PUT' &&
  129 |           new URL(value.url()).pathname.endsWith('/providers/' + providerId + '/credentials')
  130 |       ),
  131 |       dialog.getByRole('button', { name: '保存凭据', exact: true }).click()
  132 |     ]);
  133 |     const body = await response.json();
  134 |     expect(response.status()).toBe(uncertain ? 503 : 200);
  135 |     await expect(dialog.getByLabel('新 API Key', { exact: true })).toHaveValue('');
  136 |     if (uncertain) {
  137 |       expect(body.errorCode ?? body.code).toBe('NATIVE_CREDENTIAL_SAVE_UNCONFIRMED');
  138 |       await expect(dialog.getByText('保存结果待确认', { exact: true })).toBeVisible();
  139 |       await expect(dialog.getByText('凭据已保存', { exact: true })).toHaveCount(0);
  140 |       const before = (await writes()).length;
  141 |       await dialog.getByRole('button', { name: '查询当前凭据', exact: true }).click();
  142 |       await expect(dialog.getByText('当前进程发现凭据', { exact: true })).toBeVisible();
  143 |       await expect(dialog.getByText('保存结果待确认', { exact: true })).toBeVisible();
  144 |       await expect(dialog.getByText('凭据已保存', { exact: true })).toHaveCount(0);
  145 |       expect((await writes()).length).toBe(before);
  146 |     } else {
  147 |       expect(body.data.state).toBe('SAVED');
  148 |       await expect(dialog.getByText('凭据已保存', { exact: true })).toBeVisible();
  149 |     }
  150 |     await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  151 |     await expect(dialog).toBeHidden();
  152 |     return { status: response.status(), state: body.data?.state, code: body.errorCode ?? body.code };
  153 |   };
  154 | 
  155 |   expect((await observations()).every(row => row.credentialLabel === 'INITIAL' && row.accepted)).toBe(true);
  156 |   await disable('MODEL', secondary.model.id, (await model(secondary)).version);
  157 |   expect((await model(secondary)).enabled).toBe(false);
  158 |   checkpoint('l16-shared-provider-secondary-model-explicitly-disabled');
  159 |   const initial = await providerFacts();
  160 |   proof.normalUpdate = await save('native-price-updated-fixture', false);
  161 |   const updated = await providerFacts();
  162 |   expect(updated.state).toBe('ENABLED');
```
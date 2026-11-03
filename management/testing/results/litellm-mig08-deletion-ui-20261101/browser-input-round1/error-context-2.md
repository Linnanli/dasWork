# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-native-deletion-input.spec.ts >> model 删除确认：只发一次，未知只查原结果，刷新后可查回历史
- Location: tests/e2e/ai-native-deletion-input.spec.ts:124:3

# Error details

```
Error: expect(locator).toBeDisabled() failed

Locator: getByTestId('native-delete-model').getByRole('button', { name: '确认删除模型配置', exact: true })
Expected: disabled
Timeout: 15000ms
Error: element(s) not found

Call log:
  - Expect "toBeDisabled" getByTestId('native-delete-model').getByRole('button', { name: '确认删除模型配置', exact: true }) with timeout 15000ms
  - waiting for getByTestId('native-delete-model').getByRole('button', { name: '确认删除模型配置', exact: true })

```

```yaml
- complementary:
  - menu:
    - menuitem "首页":
      - button "首页"
    - menuitem "appstore 当前预算":
      - button "appstore 当前预算":
        - img "appstore"
        - text: 当前预算
    - menuitem "appstore 模型与 Provider":
      - button "appstore 模型与 Provider":
        - img "appstore"
        - text: 模型与 Provider
    - menuitem "原生主体初始化":
      - button "原生主体初始化"
    - menuitem "任务追踪与凭据":
      - button "任务追踪与凭据"
    - menuitem "系统管理"
    - menuitem "系统监控"
    - menuitem "系统工具"
    - menuitem "测试菜单"
    - menuitem "AI会话":
      - button "AI会话"
    - menuitem "PLUS官网":
      - button "PLUS官网"
- banner
- banner:
  - img "logo"
  - text: DasWork
  - button "搜索菜单":
    - img "search"
  - button "bell":
    - img "bell"
  - button "查询操作"
  - button "Gitee":
    - img "github"
  - button "文档":
    - img "question-circle"
  - button "全屏":
    - img "fullscreen"
  - button "语言":
    - img "global"
  - button "布局大小":
    - img "column-height"
  - button "布局设置":
    - img "setting"
  - img
  - text: 测试管理员 · 企业管理员
- main:
  - button "首页"
  - button "appstore 模型与 Provider close":
    - img "appstore"
    - text: 模型与 Provider
    - img "close"
  - button "down":
    - img "down"
  - button "reload 刷新":
    - img "reload"
    - text: 刷新
  - main:
    - text: 模型与 Provider
    - button "重新读取"
    - text: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-10-31T20:33:04.545889769Z
    - alert: 当前可管理配置草稿和持久凭据 在线资格尚未接入
    - text: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。 模型详情
    - button "返回列表"
    - heading "待删除模型 · 2116629525689372672" [level=4]
    - text: 别名 delete-54ca5e0f · 当前版本 2 ·
    - button "编辑展示信息"
    - button "停用模型"
    - button "选择价格并检查"
    - button "启用或切换映射"
    - button "设为默认" [disabled]
    - text: 配置状态
    - table:
      - rowgroup:
        - 'row "业务状态 : 草稿 接单开关 : 未启用"':
          - 'cell "业务状态 : 草稿"'
          - 'cell "接单开关 : 未启用"'
        - 'row "活动绑定 : 无活动绑定 候选映射 / 检查 : 无候选"':
          - 'cell "活动绑定 : 无活动绑定"'
          - 'cell "候选映射 / 检查 : 无候选"'
        - 'row "发布同步状态 : 未知 企业默认 : 否"':
          - 'cell "发布同步状态 : 未知"'
          - 'cell "企业默认 : 否"'
    - text: 检查执行器尚未就绪；在线资格尚未接入；MAPPING_MISSING；PRICE_MISSING 服务可用性 未知 / 样本已过期 · 观测时间 尚无观测 在线资格尚未接入 有效授权 主体 ENTERPRISE/1 · policyEpoch 2 · 拒绝 模型未启用；ACTIVE_BINDING_MISSING；NOT_IN_ALLOW_SET · 截至 2026-10-31T20:32:58.676486152Z 删除模型配置 先停用模型，再手动删除 LiteLLM 模型配置。共享凭据与业务历史保留。 当前状态：删除已受理，结果待核对
    - button "loading 核对当前删除状态":
      - img "loading"
      - text: 核对当前删除状态
    - text: "* 删除原因"
    - textbox "* 删除原因" [disabled]: 管理员明确删除
    - checkbox "我确认删除模型配置，保留历史记录" [disabled]
    - text: 我确认删除模型配置，保留历史记录
    - button "loading 确认删除模型配置" [disabled]:
      - img "loading"
      - text: 确认删除模型配置
    - alert: 删除已受理，结果待核对 原删除命令：1f99407d-effd-4a03-afbe-46f3be2fe255 原生确认：尚未取得 · 最近查询：尚无观察 查询仅反映所达服务进程；未取得原发送确认时，查无对象仍不能认定删除成功。
    - text: "* 原删除命令编号"
    - textbox "* 原删除命令编号": 1f99407d-effd-4a03-afbe-46f3be2fe255
    - button "查询原删除结果"
    - text: 刷新页面后可用原编号查回，查询不会重发删除。
    - tablist:
      - tab "LiteLLM 映射" [selected]
      - tab "LiteLLM 价格"
      - tab "LiteLLM 原始检查记录"
      - tab "操作记录"
    - tabpanel "LiteLLM 映射":
      - alert: LiteLLM 映射记录 业务关联和历史记录不代表原生配置已生效或模型已启用。
      - text: 当前原生配置与价格 保存结果：NOT_SAVED · 当前关联：是 · 本次读回：NOT_CHECKED 核对时间：尚未核对 · 价格来源：未填写
      - table:
        - rowgroup:
          - 'row "输入（人民币/百万 token，声明覆盖值） : 未设置（回退待核验）"':
            - 'cell "输入（人民币/百万 token，声明覆盖值） : 未设置（回退待核验）"'
          - 'row "输出（人民币/百万 token，声明覆盖值） : 未设置（回退待核验）"':
            - 'cell "输出（人民币/百万 token，声明覆盖值） : 未设置（回退待核验）"'
          - 'row "缓存读取（人民币/百万 token，声明覆盖值） : 未设置（回退待核验）"':
            - 'cell "缓存读取（人民币/百万 token，声明覆盖值） : 未设置（回退待核验）"'
          - 'row "缓存写入（人民币/百万 token，声明覆盖值） : 未设置（回退待核验）"':
            - 'cell "缓存写入（人民币/百万 token，声明覆盖值） : 未设置（回退待核验）"'
          - 'row "按秒输入（人民币/秒，声明覆盖值） : 未设置（回退待核验）"':
            - 'cell "按秒输入（人民币/秒，声明覆盖值） : 未设置（回退待核验）"'
          - 'row "按秒输出（人民币/秒，声明覆盖值） : 未设置（回退待核验）"':
            - 'cell "按秒输出（人民币/秒，声明覆盖值） : 未设置（回退待核验）"'
      - text: "原生覆盖值（原生单位，十进制字符串）： {}"
      - alert: 保存和进程局部读回不代表基础检查、启用或真实人民币费用已通过。未设置或已清空的覆盖值不能按零价处理。
      - button "查询当前原生配置"
      - text: 当前业务映射 尚未保存当前业务映射；历史记录不作为当前关联。 当前有效费用采样
      - alert: 币种未核验 以下为原生单位和采样时的值。人工覆盖声明人民币；原生回退的币种仍需核对，不能直接作为人民币结算价。未提供的费项不能按零价处理。
      - text: 采样只反映本次管理通道读取结果，不能确认全部执行实例、实际计费、基础检查或启用状态；高级价格块中未列出的适用费项仍需核对。 尚未保存原生配置 · 采样时间：尚无采样
      - button "重新读取当前费用"
      - text: 当前端点基础检查 提交检查会通过 LiteLLM 调用当前供应商，可能产生费用。查询结果和刷新页面不会重复调用。检查只说明本次端点可用性，费用、授权、预算及启用状态分别核对。 尚未检查 检查时间：尚无确认结果
      - alert: 请先保存并确认当前原生配置，再提交基础检查。
      - text: "* 检查原因"
      - textbox "* 检查原因"
      - button "检查当前端点" [disabled]
      - button "查询基础检查结果"
      - text: 当前配置资格 核对当前保存配置、基础检查和人民币价格依据。查询不会发起模型调用或自动启用。启用不设置默认模型，也不授予员工权限；原生授权和预算仍分别生效。 当前配置条件尚未满足 人民币价格依据：尚未核验 费率核对时间：尚无确认结果
      - alert: 待处理条件 NATIVE_CONFIGURATION_UNCONFIRMED
      - button "查询当前配置资格":
        - img "loading"
        - text: 查询当前配置资格
      - text: "* 启用原因"
      - textbox "* 启用原因"
      - button "启用当前配置" [disabled]
      - text: "* 原启用命令编号"
      - textbox "* 原启用命令编号"
      - button "查询原启用结果"
      - text: 刷新页面后可用原编号查回，不会重发。
      - button "新增 LiteLLM 配置与价格"
      - button "刷新原生映射"
      - table:
        - rowgroup:
          - row "映射版本 Provider ID 配置版本 凭据关联 上游模型 凭据来源核查":
            - columnheader "映射版本"
            - columnheader "Provider ID"
            - columnheader "配置版本"
            - columnheader "凭据关联"
            - columnheader "上游模型"
            - columnheader "凭据来源核查"
        - rowgroup:
          - row "暂无记录":
            - cell "暂无记录"
      - list:
        - listitem: 共 0 条
        - listitem "上一页":
          - button "left" [disabled]:
            - img "left"
        - listitem "1"
        - listitem "下一页":
          - button "right" [disabled]:
            - img "right"
        - listitem:
          - text: 20 条/页
          - combobox "页码"
          - img "down"
      - text: 截至 2026-10-31T20:33:04.863486301Z
```

# Test source

```ts
  31  |     currentTarget: true,
  32  |     original: undefined as Record<string, any> | undefined,
  33  |     writes: [] as Record<string, any>[],
  34  |     reads: [] as (string | null)[],
  35  |     genericReads: 0
  36  |   };
  37  |   const value = () => ({
  38  |     contractVersion: 'LITELLM_NATIVE_V1',
  39  |     executionBackend: 'LITELLM_DB_API',
  40  |     ...(kind === 'model'
  41  |       ? { modelId: object.id, modelVersion: h.version, scope: 'PROCESS_LOCAL' }
  42  |       : {
  43  |           providerId: object.id,
  44  |           providerVersion: h.version,
  45  |           scope: 'WORKER_LOCAL',
  46  |           credentialGeneration: h.generation,
  47  |           nativeCredentialName: 'dw-provider-' + object.id + '-managed',
  48  |           currentTarget: h.currentTarget
  49  |         }),
  50  |     commandId: h.original?.commandId ?? null,
  51  |     state: h.state,
  52  |     acknowledgedAt: h.state === 'DELETED' ? '2026-11-01T00:00:00Z' : null,
  53  |     observedAt: h.state === 'DELETED' ? '2026-11-01T00:00:01Z' : null,
  54  |     errorCode: null,
  55  |     visibility: h.state === 'DELETED' ? (kind === 'model' ? 'NOT_VISIBLE' : 'ABSENT') : 'NOT_CHECKED'
  56  |   });
  57  |   await page.route(new RegExp(path + '(?:\\?.*)?$'), route =>
  58  |     route.fulfill({ json: { code: 200, data: { ...object, version: h.version, enabled: h.enabled } } })
  59  |   );
  60  |   await page.route('**' + deletionPath + '*', async route => {
  61  |     const req = route.request();
  62  |     expect(req.headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
  63  |     if (req.method() === 'DELETE') {
  64  |       const input = req.postDataJSON();
  65  |       h.writes.push(input);
  66  |       expect(input.confirmed).toBe(true);
  67  |       expect(Object.keys(input).sort()).toEqual(
  68  |         [
  69  |           'commandId',
  70  |           'confirmed',
  71  |           'contractVersion',
  72  |           'executionBackend',
  73  |           'expectedVersion',
  74  |           ...(kind === 'credential' ? ['expectedCredentialGeneration'] : []),
  75  |           'reason'
  76  |         ].sort()
  77  |       );
  78  |       h.version = String(BigInt(h.version) + 1n);
  79  |       h.generation = String(BigInt(h.generation) + 1n);
  80  |       if (h.post === 'CONFLICT') return route.fulfill({ status: 409, json: { code: 409, msg: '合成删除冲突' } });
  81  |       h.original = input;
  82  |       h.state = 'SENDING';
  83  |       if (h.post === 'LOST') return route.fulfill({ status: 503, json: { code: 503, msg: '合成删除回执丢失' } });
  84  |     } else {
  85  |       expect(req.method()).toBe('GET');
  86  |       const selected = new URL(req.url()).searchParams.get('commandId');
  87  |       h.reads.push(selected);
  88  |       if (h.read === 'FAILURE') return route.fulfill({ status: 503, json: { code: 503, msg: '合成删除读取失败' } });
  89  |       if (selected && h.read === 'ABSENT')
  90  |         return route.fulfill({ status: 404, json: { code: 404, msg: '合成未查到原命令' } });
  91  |       if (selected && h.read === 'FORBIDDEN')
  92  |         return route.fulfill({ status: 403, json: { code: 403, msg: '合成撤权' } });
  93  |       if (selected && h.read === 'WRONG')
  94  |         return route.fulfill({ json: { code: 200, data: { ...value(), commandId: randomUUID() } } });
  95  |     }
  96  |     return route.fulfill({ json: { code: 200, data: value() } });
  97  |   });
  98  |   await page.route('**/api/enterprise/commands/*', route => {
  99  |     h.genericReads++;
  100 |     return route.abort();
  101 |   });
  102 |   await loginPage(page, 'test.admin');
  103 |   const open = async () => {
  104 |     await page.goto(
  105 |       kind === 'model' ? '/admin/models?modelId=' + object.id : '/admin/models?tab=providers&providerId=' + object.id
  106 |     );
  107 |     if (kind === 'credential') await page.getByRole('tab', { name: 'LiteLLM 凭据', exact: true }).click();
  108 |   };
  109 |   await open();
  110 |   const card = page.getByTestId('native-delete-' + kind);
  111 |   await expect(card.getByText('当前状态：尚未提交删除', { exact: true })).toBeVisible();
  112 |   const submit = card.getByRole('button', {
  113 |     name: kind === 'model' ? '确认删除模型配置' : '确认删除供应商凭据',
  114 |     exact: true
  115 |   });
  116 |   const confirm = async () => {
  117 |     await card.getByLabel('删除原因', { exact: true }).fill('  管理员明确删除  ');
  118 |     await card.getByRole('checkbox').check();
  119 |   };
  120 |   return { h, card, submit, confirm, open };
  121 | }
  122 | 
  123 | for (const kind of ['model', 'credential'] as const) {
  124 |   test(`${kind} 删除确认：只发一次，未知只查原结果，刷新后可查回历史`, async ({ page, admin }) => {
  125 |     const { h, card, submit, confirm, open } = await fixture(page, admin, kind);
  126 |     await expect(submit).toBeDisabled();
  127 |     await confirm();
  128 |     await expect(submit).toBeEnabled();
  129 |     await submit.click();
  130 |     await expect(card.getByText('删除已受理，结果待核对', { exact: true })).toBeVisible();
> 131 |     await expect(submit).toBeDisabled();
      |                          ^ Error: expect(locator).toBeDisabled() failed
  132 |     expect(h.writes).toHaveLength(1);
  133 |     expect(h.writes[0].reason).toBe('管理员明确删除');
  134 |     const original = h.original!.commandId;
  135 |     h.state = 'DELETED';
  136 |     await card.getByRole('button', { name: '查询原删除结果', exact: true }).click();
  137 |     await expect(card.getByText('原删除已确认，历史记录保留', { exact: true })).toBeVisible();
  138 |     await open();
  139 |     await card.getByLabel('原删除命令编号', { exact: true }).fill(original);
  140 |     await card.getByRole('button', { name: '查询原删除结果', exact: true }).click();
  141 |     await expect(card.getByText('原删除已确认，历史记录保留', { exact: true })).toBeVisible();
  142 |     h.read = 'FAILURE';
  143 |     await card.getByRole('button', { name: '查询原删除结果', exact: true }).click();
  144 |     await expect(card.getByText('原删除查询失败，旧结果已隐藏；请保留原编号继续查询。', { exact: true })).toBeVisible();
  145 |     await expect(card.getByText('原删除已确认，历史记录保留', { exact: true })).toHaveCount(0);
  146 |     await expect(submit).toBeDisabled();
  147 |     expect(h.writes).toHaveLength(1);
  148 |     expect(h.genericReads).toBe(0);
  149 |   });
  150 |   test(`${kind} 丢响应：原 GET 404 或错命令均不能重发`, async ({ page, admin }) => {
  151 |     const { h, card, submit, confirm } = await fixture(page, admin, kind);
  152 |     h.post = 'LOST';
  153 |     h.read = 'ABSENT';
  154 |     await confirm();
  155 |     await submit.click();
  156 |     await expect(card.getByText('合成删除回执丢失', { exact: true })).toBeVisible();
  157 |     const query = card.getByRole('button', { name: '查询原操作结果', exact: true });
  158 |     await query.click();
  159 |     await expect(card.getByText('未查到原操作结果，请保留编号继续查询；不会重发命令。', { exact: true })).toBeVisible();
  160 |     h.read = 'WRONG';
  161 |     await query.click();
  162 |     await expect(card.getByText('删除结果与目标或原命令不符，请保留编号查询原结果', { exact: true })).toBeVisible();
  163 |     await expect(submit).toBeDisabled();
  164 |     expect(h.writes).toHaveLength(1);
  165 |     h.read = 'SUCCESS';
  166 |     h.state = 'UNKNOWN';
  167 |     await query.click();
  168 |     await expect(card.getByText('删除结果未知，请查询原结果', { exact: true })).toBeVisible();
  169 |     await expect(submit).toBeDisabled();
  170 |     expect(h.genericReads).toBe(0);
  171 |     expect(h.writes).toHaveLength(1);
  172 |   });
  173 |   test(`${kind} 冲突后须重新核对及勾选，新命令使用新版本/代次`, async ({ page, admin }) => {
  174 |     const { h, card, submit, confirm } = await fixture(page, admin, kind);
  175 |     h.post = 'CONFLICT';
  176 |     await confirm();
  177 |     await submit.click();
  178 |     await expect(
  179 |       card.getByText('目标、版本或绑定条件已变化，请核对当前删除状态并重新确认。', { exact: true })
  180 |     ).toBeVisible();
  181 |     await expect(submit).toBeDisabled();
  182 |     await card.getByRole('button', { name: '核对当前删除状态', exact: true }).click();
  183 |     await expect(card.getByRole('checkbox')).not.toBeChecked();
  184 |     await expect(submit).toBeDisabled();
  185 |     h.post = 'SUCCESS';
  186 |     await confirm();
  187 |     await expect(submit).toBeEnabled();
  188 |     await submit.click();
  189 |     await expect(card.getByText('删除已受理，结果待核对', { exact: true })).toBeVisible();
  190 |     expect(h.writes).toHaveLength(2);
  191 |     expect(h.writes[1].commandId).not.toBe(h.writes[0].commandId);
  192 |     expect(h.writes[1].expectedVersion).toBe(String(BigInt(h.writes[0].expectedVersion) + 1n));
  193 |     if (kind === 'credential') expect(h.writes[1].expectedCredentialGeneration).toBe('2');
  194 |   });
  195 | }
  196 | test('启用模型不能确认删除；删除卡不发送停用或自动退役', async ({ page, admin }) => {
  197 |   const { card, submit, h } = await fixture(page, admin, 'model', true);
  198 |   await expect(card.getByText('请先停用模型，再核对删除状态', { exact: true })).toBeVisible();
  199 |   await expect(card.getByRole('checkbox')).toBeDisabled();
  200 |   await expect(submit).toBeDisabled();
  201 |   expect(h.writes).toHaveLength(0);
  202 | });
  203 | test('凭据重新保存后，原删除终态保留，确认新代次才可提交新删除', async ({ page, admin }) => {
  204 |   const { card, submit, h, confirm } = await fixture(page, admin, 'credential');
  205 |   await confirm();
  206 |   await submit.click();
  207 |   await expect(card.getByText('删除已受理，结果待核对', { exact: true })).toBeVisible();
  208 |   h.state = 'DELETED';
  209 |   h.currentTarget = false;
  210 |   h.generation = '3';
  211 |   h.version = String(BigInt(h.version) + 1n);
  212 |   await card.getByRole('button', { name: '核对当前删除状态', exact: true }).click();
  213 |   await expect(card.getByText('当前状态：当前凭据已变化，原删除记录仅作历史', { exact: true })).toBeVisible();
  214 |   await expect(card.getByRole('checkbox')).not.toBeChecked();
  215 |   await expect(submit).toBeDisabled();
  216 |   await confirm();
  217 |   await expect(submit).toBeEnabled();
  218 |   await submit.click();
  219 |   expect(h.writes).toHaveLength(2);
  220 |   expect(h.writes[1].expectedCredentialGeneration).toBe('3');
  221 |   expect(h.writes[1].commandId).not.toBe(h.writes[0].commandId);
  222 | });
  223 | test('原删除查询撤权后清除管理员页面和旧回执', async ({ page, admin }) => {
  224 |   const { card, h, confirm, submit } = await fixture(page, admin, 'model');
  225 |   await confirm();
  226 |   await submit.click();
  227 |   await expect(card.getByText('删除已受理，结果待核对', { exact: true })).toBeVisible();
  228 |   h.read = 'FORBIDDEN';
  229 |   await card.getByRole('button', { name: '查询原删除结果', exact: true }).click();
  230 |   await expect(page.getByText('模型管理权限或会话已失效', { exact: true })).toBeVisible();
  231 |   await expect(card).toHaveCount(0);
```
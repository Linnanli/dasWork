# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-native-current-enable-input.spec.ts >> 当前启用：专用 GET 确认终态，刷新后按原编号查回，查询失败隐藏旧结果
- Location: tests/e2e/ai-native-current-enable-input.spec.ts:139:1

# Error details

```
Test timeout of 90000ms exceeded.
```

```
Error: locator.click: Test timeout of 90000ms exceeded.
Call log:
  - waiting for getByTestId('native-current-qualification').getByRole('button', { name: '查询原启用结果', exact: true })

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
            - generic [ref=f1e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-10-31T17:59:41.581708672Z
            - alert [ref=f1e198]:
              - generic [ref=f1e199]:
                - generic [ref=f1e200]: 当前可管理配置草稿和持久凭据
                - generic [ref=f1e201]: 在线资格尚未接入
            - generic [ref=f1e202]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f1e203]:
          - generic [ref=f1e205]:
            - generic [ref=f1e206]: 模型详情
            - button "返回列表" [ref=f1e208] [cursor=pointer]
          - generic [ref=f1e210]:
            - heading "当前启用模型 · 2116590677859672064" [level=4] [ref=f1e211]
            - generic [ref=f1e212]: 别名 current-enable-8353ea3e · 当前版本 2 ·
            - generic [ref=f1e213]:
              - button "编辑展示信息" [ref=f1e215] [cursor=pointer]
              - button "停用模型" [ref=f1e218] [cursor=pointer]
              - button "选择价格并检查" [ref=f1e221] [cursor=pointer]
              - button "启用或切换映射" [ref=f1e224] [cursor=pointer]
              - button "设为默认" [disabled] [ref=f1e227]
            - generic [ref=f1e228]:
              - generic [ref=f1e229]: 配置状态
              - generic [ref=f1e232]:
                - table [ref=f1e235]:
                  - rowgroup [ref=f1e236]:
                    - row [ref=f1e237]:
                      - 'cell "业务状态 : 草稿" [ref=f1e238]':
                        - generic [ref=f1e239]:
                          - generic [ref=f1e240]: "业务状态 :"
                          - generic [ref=f1e241]: 草稿
                      - 'cell "接单开关 : 未启用" [ref=f1e242]':
                        - generic [ref=f1e243]:
                          - generic [ref=f1e244]: "接单开关 :"
                          - generic [ref=f1e245]: 未启用
                    - row [ref=f1e246]:
                      - 'cell "活动绑定 : 无活动绑定" [ref=f1e247]':
                        - generic [ref=f1e248]:
                          - generic [ref=f1e249]: "活动绑定 :"
                          - generic [ref=f1e250]: 无活动绑定
                      - 'cell "候选映射 / 检查 : 无候选" [ref=f1e251]':
                        - generic [ref=f1e252]:
                          - generic [ref=f1e253]: "候选映射 / 检查 :"
                          - generic [ref=f1e254]: 无候选
                    - row [ref=f1e255]:
                      - 'cell "发布同步状态 : 未知" [ref=f1e256]':
                        - generic [ref=f1e257]:
                          - generic [ref=f1e258]: "发布同步状态 :"
                          - generic [ref=f1e259]: 未知
                      - 'cell "企业默认 : 否" [ref=f1e260]':
                        - generic [ref=f1e261]:
                          - generic [ref=f1e262]: "企业默认 :"
                          - generic [ref=f1e263]: 否
                - generic [ref=f1e264]: 检查执行器尚未就绪；在线资格尚未接入；MAPPING_MISSING；PRICE_MISSING
            - generic [ref=f1e265]:
              - generic [ref=f1e266]: 服务可用性
              - generic [ref=f1e269]:
                - generic [ref=f1e270]: 未知 / 样本已过期 · 观测时间 尚无观测
                - generic [ref=f1e271]: 在线资格尚未接入
            - generic [ref=f1e272]:
              - generic [ref=f1e273]: 有效授权
              - generic [ref=f1e276]:
                - generic [ref=f1e277]: 主体 ENTERPRISE/1 · policyEpoch 2 · 拒绝
                - generic [ref=f1e278]: 模型未启用；ACTIVE_BINDING_MISSING；NOT_IN_ALLOW_SET · 截至 2026-10-31T17:58:36.628663427Z
            - generic [ref=f1e279]:
              - tablist [ref=f1e280]:
                - generic [ref=f1e282]:
                  - tab "LiteLLM 映射" [selected] [ref=f1e284] [cursor=pointer]
                  - tab "LiteLLM 价格" [ref=f1e286] [cursor=pointer]
                  - tab "LiteLLM 原始检查记录" [ref=f1e288] [cursor=pointer]
                  - tab "操作记录" [ref=f1e290] [cursor=pointer]
              - tabpanel "LiteLLM 映射" [ref=f1e293]:
                - generic [ref=f1e294]:
                  - alert [ref=f1e296]:
                    - generic [ref=f1e297]:
                      - generic [ref=f1e298]: LiteLLM 映射记录
                      - generic [ref=f1e299]: 业务关联和历史记录不代表原生配置已生效或模型已启用。
                  - generic [ref=f1e301]:
                    - generic [ref=f1e302]: 当前原生配置与价格
                    - generic [ref=f1e305]:
                      - generic [ref=f1e306]: 保存结果：SAVED · 当前关联：是 · 本次读回：MATCHED
                      - generic [ref=f1e307]: 核对时间：2026-11-01T00:00:00Z · 价格来源：交互夹具
                      - table [ref=f1e310]:
                        - rowgroup [ref=f1e311]:
                          - row [ref=f1e312]:
                            - 'cell "输入（人民币/百万 token，声明覆盖值） : 未设置（回退待核验）" [ref=f1e313]':
                              - generic [ref=f1e314]:
                                - generic [ref=f1e315]: "输入（人民币/百万 token，声明覆盖值） :"
                                - generic [ref=f1e316]: 未设置（回退待核验）
                          - row [ref=f1e317]:
                            - 'cell "输出（人民币/百万 token，声明覆盖值） : 未设置（回退待核验）" [ref=f1e318]':
                              - generic [ref=f1e319]:
                                - generic [ref=f1e320]: "输出（人民币/百万 token，声明覆盖值） :"
                                - generic [ref=f1e321]: 未设置（回退待核验）
                          - row [ref=f1e322]:
                            - 'cell "缓存读取（人民币/百万 token，声明覆盖值） : 未设置（回退待核验）" [ref=f1e323]':
                              - generic [ref=f1e324]:
                                - generic [ref=f1e325]: "缓存读取（人民币/百万 token，声明覆盖值） :"
                                - generic [ref=f1e326]: 未设置（回退待核验）
                          - row [ref=f1e327]:
                            - 'cell "缓存写入（人民币/百万 token，声明覆盖值） : 未设置（回退待核验）" [ref=f1e328]':
                              - generic [ref=f1e329]:
                                - generic [ref=f1e330]: "缓存写入（人民币/百万 token，声明覆盖值） :"
                                - generic [ref=f1e331]: 未设置（回退待核验）
                          - row [ref=f1e332]:
                            - 'cell "按秒输入（人民币/秒，声明覆盖值） : 未设置（回退待核验）" [ref=f1e333]':
                              - generic [ref=f1e334]:
                                - generic [ref=f1e335]: "按秒输入（人民币/秒，声明覆盖值） :"
                                - generic [ref=f1e336]: 未设置（回退待核验）
                          - row [ref=f1e337]:
                            - 'cell "按秒输出（人民币/秒，声明覆盖值） : 未设置（回退待核验）" [ref=f1e338]':
                              - generic [ref=f1e339]:
                                - generic [ref=f1e340]: "按秒输出（人民币/秒，声明覆盖值） :"
                                - generic [ref=f1e341]: 未设置（回退待核验）
                      - generic [ref=f1e342]: 原生覆盖值（原生单位，十进制字符串）：
                      - generic [ref=f1e343]: "{}"
                      - alert [ref=f1e344]:
                        - generic [ref=f1e345]: 保存和进程局部读回不代表基础检查、启用或真实人民币费用已通过。未设置或已清空的覆盖值不能按零价处理。
                      - button "查询当前原生配置" [ref=f1e347] [cursor=pointer]
                  - generic [ref=f1e350]:
                    - generic [ref=f1e351]: 当前业务映射
                    - generic [ref=f1e354]: 尚未保存当前业务映射；历史记录不作为当前关联。
                  - generic [ref=f1e357]:
                    - generic [ref=f1e358]: 当前有效费用采样
                    - generic [ref=f1e361]:
                      - alert [ref=f1e362]:
                        - generic [ref=f1e363]:
                          - generic [ref=f1e364]: 币种未核验
                          - generic [ref=f1e365]: 以下为原生单位和采样时的值。人工覆盖声明人民币；原生回退的币种仍需核对，不能直接作为人民币结算价。未提供的费项不能按零价处理。
                      - generic [ref=f1e366]: 采样只反映本次管理通道读取结果，不能确认全部执行实例、实际计费、基础检查或启用状态；高级价格块中未列出的适用费项仍需核对。
                      - generic [ref=f1e367]: 尚未保存原生配置 · 采样时间：尚无采样
                      - button "重新读取当前费用" [ref=f1e368] [cursor=pointer]
                  - generic [ref=f1e371]:
                    - generic [ref=f1e372]: 当前端点基础检查
                    - generic [ref=f1e375]:
                      - generic [ref=f1e376]: 提交检查会通过 LiteLLM 调用当前供应商，可能产生费用。查询结果和刷新页面不会重复调用。检查只说明本次端点可用性，费用、授权、预算及启用状态分别核对。
                      - generic [ref=f1e377]: 尚未检查
                      - generic [ref=f1e378]: 检查时间：尚无确认结果
                      - generic [ref=f1e379]:
                        - generic [ref=f1e381]:
                          - generic "检查原因" [ref=f1e383]: "* 检查原因"
                          - textbox "* 检查原因" [ref=f1e387]
                        - generic [ref=f1e388]:
                          - button "检查当前端点" [ref=f1e390] [cursor=pointer]
                          - button "查询基础检查结果" [ref=f1e393] [cursor=pointer]
                  - generic [ref=f1e396]:
                    - generic [ref=f1e397]: 当前配置资格
                    - generic [ref=f1e400]:
                      - generic [ref=f1e401]: 核对当前保存配置、基础检查和人民币价格依据。查询不会发起模型调用或自动启用。启用不设置默认模型，也不授予员工权限；原生授权和预算仍分别生效。
                      - generic [ref=f1e402]: 当前配置条件已满足
                      - generic [ref=f1e403]: 人民币价格依据：当前费率匹配独立审核依据
                      - generic [ref=f1e404]: 费率核对时间：2026-11-01T00:00:00Z
                      - button "查询当前配置资格" [ref=f1e405] [cursor=pointer]
                      - generic [ref=f1e407]:
                        - generic [ref=f1e409]:
                          - generic "启用原因" [ref=f1e411]: "* 启用原因"
                          - textbox "* 启用原因" [ref=f1e415]: 明确启用当前配置
                        - button "启用当前配置" [ref=f1e416] [cursor=pointer]
                      - alert [ref=f1e418]:
                        - generic [ref=f1e419]:
                          - generic [ref=f1e420]: 原启用已确认，仍为当前绑定
                          - generic [ref=f1e421]: 原命令 41db165b-574b-424d-8e93-7ba8374e5b81 · 配置 774aca00-83e9-4260-99ad-d703a25edddd。此回执不代替实时资格、员工授权或预算。
                      - generic [ref=f1e422]:
                        - generic [ref=f1e424]:
                          - generic "原启用命令编号" [ref=f1e426]: "* 原启用命令编号"
                          - textbox "* 原启用命令编号" [ref=f1e430]: 41db165b-574b-424d-8e93-7ba8374e5b81
                        - generic [ref=f1e431]:
                          - button "loading 查询原启用结果" [ref=f1e433] [cursor=pointer]:
                            - generic:
                              - img "loading"
                            - generic [ref=f1e434]: 查询原启用结果
                          - generic [ref=f1e435]: 刷新页面后可用原编号查回，不会重发。
                  - button "新增 LiteLLM 配置与价格" [ref=f1e437] [cursor=pointer]
                  - button "刷新原生映射" [ref=f1e440] [cursor=pointer]
                  - generic [ref=f1e442]:
                    - table [ref=f1e449]:
                      - rowgroup [ref=f1e450]:
                        - row [ref=f1e451]:
                          - columnheader "映射版本" [ref=f1e452]
                          - columnheader "Provider ID" [ref=f1e453]
                          - columnheader "配置版本" [ref=f1e454]
                          - columnheader "凭据关联" [ref=f1e455]
                          - columnheader "上游模型" [ref=f1e456]
                          - columnheader "凭据来源核查" [ref=f1e457]
                      - rowgroup [ref=f1e458]:
                        - row [ref=f1e459]:
                          - cell "暂无记录" [ref=f1e460]
                    - generic [ref=f1e462]:
                      - list [ref=f1e464]:
                        - listitem [ref=f1e465]: 共 0 条
                        - listitem "上一页" [ref=f1e466]:
                          - button [disabled] [ref=f1e467]:
                            - img "left" [ref=f1e468]
                        - listitem "1" [ref=f1e471] [cursor=pointer]
                        - listitem "下一页" [ref=f1e473]:
                          - button [disabled] [ref=f1e474]:
                            - img "right" [ref=f1e475]
                        - listitem [ref=f1e478]:
                          - generic [ref=f1e479]:
                            - generic "20 条/页" [ref=f1e480]:
                              - text: 20 条/页
                              - combobox "页码" [ref=f1e481]
                            - img "down" [ref=f1e483]
                      - generic [ref=f1e486]: 截至 2026-10-31T17:59:41.859679516Z
```

# Test source

```ts
  54  |       }
  55  |     })
  56  |   );
  57  |   await page.route('**' + path + '/configuration/qualification', route =>
  58  |     h.qualification === 'HTTP_FAILURE'
  59  |       ? route.fulfill({ status: 503, json: { code: 503, msg: '合成资格读取失败' } })
  60  |       : route.fulfill({
  61  |           json: {
  62  |             code: 200,
  63  |             data: {
  64  |               ...contract,
  65  |               modelId: model.id,
  66  |               modelVersion: h.version,
  67  |               configurationCommandId: h.configuration,
  68  |               mappingRevision: '1',
  69  |               healthCommandId: randomUUID(),
  70  |               healthState: 'PASSED',
  71  |               healthObservedAt: '2026-11-01T00:00:00Z',
  72  |               state: h.qualification,
  73  |               blockedReasons: h.qualification === 'CONFIGURATION_READY' ? [] : ['NATIVE_CNY_SOURCE_UNVERIFIED'],
  74  |               priceEvidence: h.qualification === 'CONFIGURATION_READY' ? 'REVIEWED_CNY' : 'UNVERIFIED',
  75  |               observedAt: '2026-11-01T00:00:00Z',
  76  |               scope: 'MANAGEMENT_CHANNEL_CONFIGURATION'
  77  |             }
  78  |           }
  79  |         })
  80  |   );
  81  |   await page.route('**' + path + '/configuration/enable*', async route => {
  82  |     const request = route.request();
  83  |     expect(request.headers()['x-daswork-ai-contract']).toBe(contract.contractVersion);
  84  |     if (request.method() === 'POST') {
  85  |       h.original = request.postDataJSON();
  86  |       h.posts.push(h.original!);
  87  |       expect(Object.keys(h.original!).sort()).toEqual([
  88  |         'commandId',
  89  |         'configurationCommandId',
  90  |         'contractVersion',
  91  |         'executionBackend',
  92  |         'expectedVersion',
  93  |         'reason'
  94  |       ]);
  95  |       expect(h.original!.contractVersion).toBe(contract.contractVersion);
  96  |       expect(h.original!.executionBackend).toBe(contract.executionBackend);
  97  |       h.version = String(BigInt(h.version) + 1n);
  98  |       if (h.post === 'CONFLICT') {
  99  |         h.configuration = randomUUID();
  100 |         return route.fulfill({ status: 409, json: { code: 409, msg: '合成版本冲突' } });
  101 |       }
  102 |       if (h.post === 'LOST') return route.fulfill({ status: 503, json: { code: 503, msg: '合成启用回执丢失' } });
  103 |     } else {
  104 |       expect(request.method()).toBe('GET');
  105 |       const id = new URL(request.url()).searchParams.get('commandId');
  106 |       expect(id).toBe(h.original?.commandId);
  107 |       h.reads.push(id!);
  108 |       if (h.read === 'ABSENT') return route.fulfill({ status: 404, json: { code: 404, msg: '未查到原结果' } });
  109 |       if (h.read === 'FAILURE') return route.fulfill({ status: 503, json: { code: 503, msg: '合成启用查询失败' } });
  110 |       if (h.read === 'FORBIDDEN') return route.fulfill({ status: 403, json: { code: 403, msg: '管理员已撤权' } });
  111 |     }
  112 |     const value: NativeCurrentModelActivationView = {
  113 |       ...contract,
  114 |       modelId: model.id,
  115 |       commandId: h.read === 'WRONG' ? randomUUID() : h.original!.commandId,
  116 |       configurationCommandId: h.original!.configurationCommandId,
  117 |       modelVersion: h.version,
  118 |       state: request.method() === 'POST' ? 'VERIFYING' : (h.read as NativeCurrentModelActivationView['state']),
  119 |       current: h.current,
  120 |       errorCode: h.read === 'UNVERIFIED' ? 'NATIVE_CURRENT_ENABLE_UNCONFIRMED' : null
  121 |     };
  122 |     return route.fulfill({ json: { code: 200, data: value } });
  123 |   });
  124 |   await page.route('**/api/enterprise/commands/*', route => {
  125 |     h.genericReads++;
  126 |     return route.abort();
  127 |   });
  128 |   page.on('request', request => {
  129 |     if (request.method() !== 'GET' && /\/(activate|rollback|checks|prices)$/.test(new URL(request.url()).pathname))
  130 |       h.legacyWrites++;
  131 |   });
  132 |   await loginPage(page, 'test.admin');
  133 |   await page.goto('/admin/models?modelId=' + model.id);
  134 |   const card = page.getByTestId('native-current-qualification');
  135 |   await expect(card.getByText('当前配置条件已满足', { exact: true })).toBeVisible();
  136 |   return { h, card, submit: card.getByRole('button', { name: '启用当前配置', exact: true }) };
  137 | }
  138 | 
  139 | test('当前启用：专用 GET 确认终态，刷新后按原编号查回，查询失败隐藏旧结果', async ({ page, admin }) => {
  140 |   const { h, card, submit } = await fixture(page, admin);
  141 |   h.read = 'VERIFYING';
  142 |   await expect(submit).toBeEnabled();
  143 |   expect(h.posts).toHaveLength(0);
  144 |   await card.getByLabel('启用原因', { exact: true }).fill('  明确启用当前配置  ');
  145 |   await submit.click();
  146 |   await expect(card.getByText('原启用仍待核对', { exact: true })).toBeVisible();
  147 |   await expect(submit).toBeDisabled();
  148 |   expect(h.posts[0].reason).toBe('明确启用当前配置');
  149 |   expect(h.posts[0].configurationCommandId).toBe(h.configuration);
  150 |   expect(h.posts[0].expectedVersion).toBe(h.model.version);
  151 |   expect(h.genericReads).toBe(0);
  152 |   const query = card.getByRole('button', { name: '查询原启用结果', exact: true });
  153 |   h.read = 'CONFIRMED';
> 154 |   await query.click();
      |               ^ Error: locator.click: Test timeout of 90000ms exceeded.
  155 |   await expect(card.getByText('原启用已确认，仍为当前绑定', { exact: true })).toBeVisible();
  156 |   h.read = 'FAILURE';
  157 |   await query.click();
  158 |   await expect(card.getByText('原结果查询失败，旧启用回执已隐藏。请保留编号继续查询。', { exact: true })).toBeVisible();
  159 |   await expect(card.getByText('原启用已确认，仍为当前绑定', { exact: true })).toHaveCount(0);
  160 |   await expect(submit).toBeDisabled();
  161 |   h.read = 'CONFIRMED';
  162 |   h.current = false;
  163 |   await page.reload();
  164 |   await card.getByLabel('原启用命令编号', { exact: true }).fill(h.original!.commandId);
  165 |   await query.click();
  166 |   await expect(card.getByText('原启用已确认，当前绑定已变化', { exact: true })).toBeVisible();
  167 |   expect(h.posts).toHaveLength(1);
  168 |   expect(h.genericReads).toBe(0);
  169 |   expect(h.legacyWrites).toBe(0);
  170 | });
  171 | 
  172 | test('当前启用丢响应：404 与错误命令回执均不能重发，未确认后须明确新命令重核', async ({ page, admin }) => {
  173 |   const { h, card, submit } = await fixture(page, admin);
  174 |   h.post = 'LOST';
  175 |   h.read = 'ABSENT';
  176 |   await card.getByLabel('启用原因', { exact: true }).fill('丢响应交互');
  177 |   await submit.click();
  178 |   await expect(card.getByText('合成启用回执丢失', { exact: true })).toBeVisible();
  179 |   const query = card.getByRole('button', { name: '查询原操作结果', exact: true });
  180 |   for (let i = 0; i < 2; i++) {
  181 |     await query.click();
  182 |     await expect(card.getByText('未查到原操作结果，请保留编号继续查询；不会重发命令。', { exact: true })).toBeVisible();
  183 |     await expect(submit).toBeDisabled();
  184 |     await expect(card.getByRole('button', { name: '重试原操作（相同编号）', exact: true })).toHaveCount(0);
  185 |   }
  186 |   h.read = 'WRONG';
  187 |   await query.click();
  188 |   await expect(card.getByText('启用回执与原命令不符，请查询原结果', { exact: true })).toBeVisible();
  189 |   await expect(submit).toBeDisabled();
  190 |   h.read = 'VERIFYING';
  191 |   await query.click();
  192 |   await expect(card.getByText('原启用仍待核对', { exact: true })).toBeVisible();
  193 |   h.read = 'UNVERIFIED';
  194 |   await card.getByRole('button', { name: '查询原启用结果', exact: true }).click();
  195 |   await expect(card.getByText('原启用未确认', { exact: true })).toBeVisible();
  196 |   await card.getByRole('button', { name: '查询当前配置资格', exact: true }).click();
  197 |   await expect(submit).toBeEnabled();
  198 |   expect(h.posts).toHaveLength(1);
  199 |   h.post = 'SUCCESS';
  200 |   h.read = 'CONFIRMED';
  201 |   await submit.click();
  202 |   await expect(card.getByText('原启用已确认，仍为当前绑定', { exact: true })).toBeVisible();
  203 |   expect(h.posts).toHaveLength(2);
  204 |   expect(h.posts[1].commandId).not.toBe(h.posts[0].commandId);
  205 |   expect(h.posts[1].expectedVersion).toBe(String(BigInt(h.model.version) + 1n));
  206 |   expect(h.genericReads).toBe(0);
  207 |   expect(h.legacyWrites).toBe(0);
  208 | });
  209 | 
  210 | test('当前启用冲突：须重查当前版本和配置再明确提交，不回退旧激活入口', async ({ page, admin }) => {
  211 |   const { h, card, submit } = await fixture(page, admin);
  212 |   const before = h.configuration;
  213 |   h.post = 'CONFLICT';
  214 |   await card.getByLabel('启用原因', { exact: true }).fill('版本冲突交互');
  215 |   await submit.click();
  216 |   await expect(
  217 |     card.getByText('配置或版本已变化，请查询当前配置资格并重新确认后再提交。', { exact: true })
  218 |   ).toBeVisible();
  219 |   await expect(submit).toBeDisabled();
  220 |   await card.getByRole('button', { name: '查询当前配置资格', exact: true }).click();
  221 |   await expect(submit).toBeEnabled();
  222 |   expect(h.configuration).not.toBe(before);
  223 |   expect(h.posts).toHaveLength(1);
  224 |   h.post = 'SUCCESS';
  225 |   await submit.click();
  226 |   await expect(card.getByText('原启用已确认，仍为当前绑定', { exact: true })).toBeVisible();
  227 |   expect(h.posts[1].configurationCommandId).toBe(h.configuration);
  228 |   expect(h.posts[1].expectedVersion).toBe(String(BigInt(h.model.version) + 1n));
  229 |   expect(h.posts[1].commandId).not.toBe(h.posts[0].commandId);
  230 |   expect(h.legacyWrites).toBe(0);
  231 | });
  232 | 
  233 | test('当前启用：资格失败隐藏旧通过并禁止提交，原结果查询撤权后清除表单', async ({ page, admin }) => {
  234 |   const { h, card, submit } = await fixture(page, admin);
  235 |   const refresh = card.getByRole('button', { name: '查询当前配置资格', exact: true });
  236 |   for (const state of ['BLOCKED', 'HTTP_FAILURE']) {
  237 |     h.qualification = state;
  238 |     await refresh.click();
  239 |     await expect(submit).toBeDisabled();
  240 |     await expect(card.getByText('当前配置条件已满足', { exact: true })).toHaveCount(0);
  241 |   }
  242 |   h.qualification = 'CONFIGURATION_READY';
  243 |   await refresh.click();
  244 |   await expect(submit).toBeEnabled();
  245 |   await card.getByLabel('启用原因', { exact: true }).fill('撤权交互');
  246 |   await submit.click();
  247 |   await expect(card.getByText('原启用已确认，仍为当前绑定', { exact: true })).toBeVisible();
  248 |   h.read = 'FORBIDDEN';
  249 |   await card.getByRole('button', { name: '查询原启用结果', exact: true }).click();
  250 |   await expect(page.getByText('模型管理权限或会话已失效', { exact: true })).toBeVisible();
  251 |   await expect(card).toHaveCount(0);
  252 |   expect(h.posts).toHaveLength(1);
  253 | });
  254 | 
```
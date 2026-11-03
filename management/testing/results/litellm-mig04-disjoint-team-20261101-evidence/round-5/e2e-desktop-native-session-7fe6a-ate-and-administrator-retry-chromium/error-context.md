# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop multi-client original Keys survive partial department update and administrator retry
- Location: tests/e2e/desktop-native-session.spec.ts:18:1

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
          - button "appstore 模型与 Provider" [ref=f2e28]:
            - generic [ref=f2e29]:
              - img "appstore" [ref=f2e31]
              - generic [ref=f2e34]: 模型与 Provider
        - menuitem [ref=f2e35] [cursor=pointer]:
          - button "原生主体初始化" [ref=f2e37]
        - menuitem [ref=f2e42] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f2e44]
        - menuitem "系统管理" [ref=f2e49] [cursor=pointer]
        - menuitem "系统监控" [ref=f2e55] [cursor=pointer]
        - menuitem "系统工具" [ref=f2e61] [cursor=pointer]
        - menuitem "测试菜单" [ref=f2e67] [cursor=pointer]
        - menuitem [ref=f2e73] [cursor=pointer]:
          - button "AI会话" [ref=f2e75]
        - menuitem [ref=f2e80] [cursor=pointer]:
          - button "PLUS官网" [ref=f2e82]
      - generic [ref=f2e87] [cursor=pointer]
  - generic [ref=f2e90]:
    - banner [ref=f2e91]
    - banner [ref=f2e92]:
      - generic [ref=f2e93]:
        - generic [ref=f2e95]:
          - img "logo" [ref=f2e96]
          - generic [ref=f2e97]: DasWork
        - generic [ref=f2e101]:
          - button "搜索菜单" [ref=f2e103] [cursor=pointer]:
            - img "search" [ref=f2e105]
          - button [ref=f2e110] [cursor=pointer]:
            - img "bell" [ref=f2e112]
          - button "查询操作" [ref=f2e116] [cursor=pointer]
          - button "Gitee" [ref=f2e119] [cursor=pointer]:
            - img "github" [ref=f2e121]
          - button "文档" [ref=f2e125] [cursor=pointer]:
            - img "question-circle" [ref=f2e127]
          - button "全屏" [ref=f2e132] [cursor=pointer]:
            - img "fullscreen" [ref=f2e134]
          - button "语言" [ref=f2e138] [cursor=pointer]:
            - img "global" [ref=f2e140]
          - button "布局大小" [ref=f2e144] [cursor=pointer]:
            - img "column-height" [ref=f2e146]
          - button "布局设置" [ref=f2e150] [cursor=pointer]:
            - img "setting" [ref=f2e152]
          - generic [ref=f2e155] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f2e160]:
      - generic [ref=f2e161]:
        - generic [ref=f2e162]:
          - button "首页" [ref=f2e163] [cursor=pointer]
          - button "appstore 模型与 Provider close" [ref=f2e167] [cursor=pointer]:
            - img "appstore" [ref=f2e169]
            - generic [ref=f2e172]: 模型与 Provider
            - img "close" [ref=f2e173]
        - button [ref=f2e176] [cursor=pointer]:
          - img "down" [ref=f2e178]
        - button "reload 刷新" [ref=f2e181] [cursor=pointer]:
          - img "reload" [ref=f2e183]
          - generic [ref=f2e186]: 刷新
      - main [ref=f2e188]:
        - generic [ref=f2e189]:
          - generic [ref=f2e191]:
            - generic [ref=f2e192]: 模型与 Provider
            - button "重新读取" [ref=f2e194] [cursor=pointer]
          - generic [ref=f2e196]:
            - generic [ref=f2e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-01T09:35:20.389125361Z
            - alert [ref=f2e198]:
              - generic [ref=f2e199]:
                - generic [ref=f2e200]: 当前可管理配置草稿和持久凭据
                - generic [ref=f2e201]: 在线资格尚未接入
            - generic [ref=f2e202]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f2e204]:
          - generic [ref=f2e205]:
            - tablist [ref=f2e206]:
              - generic [ref=f2e208]:
                - tab "模型目录" [ref=f2e210] [cursor=pointer]
                - tab "Provider" [ref=f2e212] [cursor=pointer]
                - tab "授权" [selected] [ref=f2e214] [cursor=pointer]
                - tab "实例盘点" [ref=f2e216] [cursor=pointer]
            - generic:
              - generic:
                - tabpanel "授权"
          - generic [ref=f2e217]:
            - generic [ref=f2e218]: 模型授权
            - generic [ref=f2e221]:
              - generic [ref=f2e222]:
                - generic [ref=f2e224] [cursor=pointer]:
                  - generic "用户" [ref=f2e225]:
                    - text: 用户
                    - combobox "授权主体类型" [ref=f2e226]
                  - img "down" [ref=f2e228]
                - generic [ref=f2e232]:
                  - generic "导入调岗员工 · native.employee · SESSION-DEST" [ref=f2e233]:
                    - text: 导入调岗员工 · native.employee · SESSION-DEST
                    - combobox "授权用户" [ref=f2e234]
                  - img "down" [ref=f2e236]
                - button "人员上一页" [disabled] [ref=f2e240]
                - button "人员下一页" [disabled] [ref=f2e242]
              - table [ref=f2e245]:
                - rowgroup [ref=f2e246]:
                  - row [ref=f2e247]:
                    - rowheader "主体" [ref=f2e248]
                    - cell "导入调岗员工 · 2116825068101890048" [ref=f2e249]
                    - rowheader "授权版本" [ref=f2e250]
                    - cell "0" [ref=f2e251]
                  - row [ref=f2e252]:
                    - rowheader "允许方式" [ref=f2e253]
                    - cell "继承上层" [ref=f2e254]
                    - rowheader "有效模型数量" [ref=f2e255]
                    - cell "1" [ref=f2e256]
                  - row [ref=f2e257]:
                    - rowheader "policyEpoch" [ref=f2e258]
                    - cell "24" [ref=f2e259]
                    - rowheader "组织版本" [ref=f2e260]
                    - cell "9" [ref=f2e261]
                  - row [ref=f2e262]:
                    - rowheader "显式允许集合" [ref=f2e263]
                    - cell "空集" [ref=f2e264]
                    - rowheader "显式拒绝集合" [ref=f2e265]
                    - cell "空集" [ref=f2e266]
                  - row [ref=f2e267]:
                    - rowheader "有效模型集合" [ref=f2e268]
                    - cell "2116825099215237120" [ref=f2e269]
                    - rowheader "上层限制及版本" [ref=f2e270]
                    - cell "ENTERPRISE/1 v8；DEPARTMENT/2116825054587842561 v0；DEPARTMENT/2116825094186266624 v1" [ref=f2e271]
              - button "编辑授权" [ref=f2e272] [cursor=pointer]
              - generic [ref=f2e274]:
                - generic [ref=f2e276]:
                  - generic [ref=f2e277]: 会话 Key 授权同步
                  - generic [ref=f2e279]:
                    - button "刷新会话同步状态" [ref=f2e281] [cursor=pointer]
                    - button "核对并重试会话授权" [ref=f2e284] [cursor=pointer]
                - generic [ref=f2e286]:
                  - alert [ref=f2e287]:
                    - generic [ref=f2e288]:
                      - generic [ref=f2e289]: 原生配置回读匹配；网关执行生效尚未验证
                      - generic [ref=f2e290]: 每次手动核对最多处理 8 把会话 Key，已完成项不重复写入。结果未知时只查询原结果；授权同步失败不会让员工退出。
                  - table [ref=f2e293]:
                    - rowgroup [ref=f2e294]:
                      - row [ref=f2e295]:
                        - 'cell "本范围有效会话 : 2" [ref=f2e296]':
                          - generic [ref=f2e297]:
                            - generic [ref=f2e298]: "本范围有效会话 :"
                            - generic [ref=f2e299]: "2"
                        - 'cell "当前授权回读匹配 : 2" [ref=f2e300]':
                          - generic [ref=f2e301]:
                            - generic [ref=f2e302]: "当前授权回读匹配 :"
                            - generic [ref=f2e303]: "2"
                        - 'cell "原 Key 身份待核对 : 0" [ref=f2e304]':
                          - generic [ref=f2e305]:
                            - generic [ref=f2e306]: "原 Key 身份待核对 :"
                            - generic [ref=f2e307]: "0"
                      - row [ref=f2e308]:
                        - 'cell "原写入结果未知 : 0" [ref=f2e309]':
                          - generic [ref=f2e310]:
                            - generic [ref=f2e311]: "原写入结果未知 :"
                            - generic [ref=f2e312]: "0"
                        - 'cell "需核对重试 : 0" [ref=f2e313]':
                          - generic [ref=f2e314]:
                            - generic [ref=f2e315]: "需核对重试 :"
                            - generic [ref=f2e316]: "0"
                        - 'cell "等待手动处理 : 0" [ref=f2e317]':
                          - generic [ref=f2e318]:
                            - generic [ref=f2e319]: "等待手动处理 :"
                            - generic [ref=f2e320]: "0"
                      - row [ref=f2e321]:
                        - 'cell "查询时间 : 2026-11-01T09:35:20.029297626Z" [ref=f2e322]':
                          - generic [ref=f2e323]:
                            - generic [ref=f2e324]: "查询时间 :"
                            - generic [ref=f2e325]: 2026-11-01T09:35:20.029297626Z
              - generic [ref=f2e326]:
                - generic [ref=f2e328]:
                  - generic [ref=f2e329]: 旧 Team / 任务 Key 同步记录（原范围）
                  - button "刷新同步状态" [ref=f2e331] [cursor=pointer]
                - generic [ref=f2e333]:
                  - generic [ref=f2e334]: 以下记录保留旧链路的原范围，不表示会话 Key 授权已同步或新链路已验收。
                  - alert [ref=f2e335]:
                    - generic [ref=f2e336]:
                      - generic [ref=f2e337]: 网关生效尚未确认
                      - generic [ref=f2e338]: 授权保存、原生写入回执和读回匹配分别展示；完整网关范围及认证缓存的生效核对仍待完成。
                  - generic [ref=f2e339]:
                    - generic [ref=f2e340]: 当前主体权限计算
                    - table [ref=f2e343]:
                      - rowgroup [ref=f2e344]:
                        - row [ref=f2e345]:
                          - 'cell "计算状态 : 权限计算来源版本一致" [ref=f2e346]':
                            - generic [ref=f2e347]:
                              - generic [ref=f2e348]: "计算状态 :"
                              - generic [ref=f2e349]: 权限计算来源版本一致
                          - 'cell "上次计算模型数 : 1" [ref=f2e350]':
                            - generic [ref=f2e351]:
                              - generic [ref=f2e352]: "上次计算模型数 :"
                              - generic [ref=f2e353]: "1"
                        - row [ref=f2e354]:
                          - 'cell "业务期望版本 : 配置 31 / 权限 24 / 组织 9" [ref=f2e355]':
                            - generic [ref=f2e356]:
                              - generic [ref=f2e357]: "业务期望版本 :"
                              - generic [ref=f2e358]: 配置 31 / 权限 24 / 组织 9
                          - 'cell "计算采用版本 : 配置 31 / 权限 24 / 组织 9" [ref=f2e359]':
                            - generic [ref=f2e360]:
                              - generic [ref=f2e361]: "计算采用版本 :"
                              - generic [ref=f2e362]: 配置 31 / 权限 24 / 组织 9
                        - row [ref=f2e363]:
                          - 'cell "计算时间 : 2026-11-01T09:35:04.542969Z" [ref=f2e364]':
                            - generic [ref=f2e365]:
                              - generic [ref=f2e366]: "计算时间 :"
                              - generic [ref=f2e367]: 2026-11-01T09:35:04.542969Z
                          - 'cell "网关确认生效版本 : 尚未确认" [ref=f2e368]':
                            - generic [ref=f2e369]:
                              - generic [ref=f2e370]: "网关确认生效版本 :"
                              - generic [ref=f2e371]: 尚未确认
                        - row [ref=f2e372]:
                          - 'cell "当前模型资格 : 本查询尚未核验" [ref=f2e373]':
                            - generic [ref=f2e374]:
                              - generic [ref=f2e375]: "当前模型资格 :"
                              - generic [ref=f2e376]: 本查询尚未核验
                          - 'cell "状态查询时间 : 2026-11-01T09:35:20.041290720Z" [ref=f2e377]':
                            - generic [ref=f2e378]:
                              - generic [ref=f2e379]: "状态查询时间 :"
                              - generic [ref=f2e380]: 2026-11-01T09:35:20.041290720Z
                  - generic [ref=f2e381]:
                    - generic [ref=f2e382]: 全企业部门同步进度
                    - table [ref=f2e385]:
                      - rowgroup [ref=f2e386]:
                        - row [ref=f2e387]:
                          - 'cell "本批次部门数 : 3" [ref=f2e388]':
                            - generic [ref=f2e389]:
                              - generic [ref=f2e390]: "本批次部门数 :"
                              - generic [ref=f2e391]: "3"
                          - 'cell "尚未计划 : 3" [ref=f2e392]':
                            - generic [ref=f2e393]:
                              - generic [ref=f2e394]: "尚未计划 :"
                              - generic [ref=f2e395]: "3"
                          - 'cell "等待写入 : 0" [ref=f2e396]':
                            - generic [ref=f2e397]:
                              - generic [ref=f2e398]: "等待写入 :"
                              - generic [ref=f2e399]: "0"
                        - row [ref=f2e400]:
                          - 'cell "等待原写入回执 : 0" [ref=f2e401]':
                            - generic [ref=f2e402]:
                              - generic [ref=f2e403]: "等待原写入回执 :"
                              - generic [ref=f2e404]: "0"
                          - 'cell "本批次写入回执未确认 : 0" [ref=f2e405]':
                            - generic [ref=f2e406]:
                              - generic [ref=f2e407]: "本批次写入回执未确认 :"
                              - generic [ref=f2e408]: "0"
                          - 'cell "历史写入回执未确认 : 0" [ref=f2e409]':
                            - generic [ref=f2e410]:
                              - generic [ref=f2e411]: "历史写入回执未确认 :"
                              - generic [ref=f2e412]: "0"
                        - row [ref=f2e413]:
                          - 'cell "已收到写入回执 : 0" [ref=f2e414]':
                            - generic [ref=f2e415]:
                              - generic [ref=f2e416]: "已收到写入回执 :"
                              - generic [ref=f2e417]: "0"
                          - 'cell "仅核对已有配置 : 0" [ref=f2e418]':
                            - generic [ref=f2e419]:
                              - generic [ref=f2e420]: "仅核对已有配置 :"
                              - generic [ref=f2e421]: "0"
                          - 'cell "读回匹配 : 0" [ref=f2e422]':
                            - generic [ref=f2e423]:
                              - generic [ref=f2e424]: "读回匹配 :"
                              - generic [ref=f2e425]: "0"
                        - row [ref=f2e426]:
                          - 'cell "读回不一致 : 0" [ref=f2e427]':
                            - generic [ref=f2e428]:
                              - generic [ref=f2e429]: "读回不一致 :"
                              - generic [ref=f2e430]: "0"
                          - 'cell "读回未知 : 0" [ref=f2e431]':
                            - generic [ref=f2e432]:
                              - generic [ref=f2e433]: "读回未知 :"
                              - generic [ref=f2e434]: "0"
                          - 'cell "尚未读回 : 0" [ref=f2e435]':
                            - generic [ref=f2e436]:
                              - generic [ref=f2e437]: "尚未读回 :"
                              - generic [ref=f2e438]: "0"
                        - row [ref=f2e439]:
                          - 'cell "最近原生读回时间 : 尚未读回" [ref=f2e440]':
                            - generic [ref=f2e441]:
                              - generic [ref=f2e442]: "最近原生读回时间 :"
                              - generic [ref=f2e443]: 尚未读回
                  - generic [ref=f2e444]: 写入回执与读回是两个观察维度，数量可以重叠；上述为全企业进度。
                  - generic [ref=f2e445]:
                    - generic [ref=f2e446]: 全企业旧 Key 清理进度（含历史批次）
                    - table [ref=f2e449]:
                      - rowgroup [ref=f2e450]:
                        - row [ref=f2e451]:
                          - 'cell "累计清理目标 : 0" [ref=f2e452]':
                            - generic [ref=f2e453]:
                              - generic [ref=f2e454]: "累计清理目标 :"
                              - generic [ref=f2e455]: "0"
                          - 'cell "等待清理确认 : 0" [ref=f2e456]':
                            - generic [ref=f2e457]:
                              - generic [ref=f2e458]: "等待清理确认 :"
                              - generic [ref=f2e459]: "0"
                          - 'cell "发送前已终止 : 0" [ref=f2e460]':
                            - generic [ref=f2e461]:
                              - generic [ref=f2e462]: "发送前已终止 :"
                              - generic [ref=f2e463]: "0"
                        - row [ref=f2e464]:
                          - 'cell "原生删除已确认 : 0" [ref=f2e465]':
                            - generic [ref=f2e466]:
                              - generic [ref=f2e467]: "原生删除已确认 :"
                              - generic [ref=f2e468]: "0"
                          - 'cell "其他待核对状态 : 0" [ref=f2e469]':
                            - generic [ref=f2e470]:
                              - generic [ref=f2e471]: "其他待核对状态 :"
                              - generic [ref=f2e472]: "0"
                  - generic [ref=f2e473]: 待完成事项：部分部门尚未建立同步计划；完整网关范围生效尚未确认
                  - region "全企业认证观察失败记录" [ref=f2e474]:
                    - heading "全企业认证观察失败记录" [level=5] [ref=f2e475]
                    - generic [ref=f2e476]: 按原尝试保留历史失败；后续成功不会删除记录。原生观察时间与本地尝试时间分别展示，本列表不代表当前网关生效状态。历史未记录的失败阶段不会自动补齐。
                    - button "刷新认证观察失败" [ref=f2e477] [cursor=pointer]
                    - table [ref=f2e485]:
                      - rowgroup [ref=f2e486]:
                        - row [ref=f2e487]:
                          - columnheader "部门" [ref=f2e488]
                          - columnheader "失败阶段" [ref=f2e489]
                          - columnheader "原尝试序号" [ref=f2e490]
                          - columnheader "尝试开始时间" [ref=f2e491]
                          - columnheader "尝试结束时间" [ref=f2e492]
                          - columnheader "原生观察时间" [ref=f2e493]
                          - columnheader "失败记录时间" [ref=f2e494]
                          - columnheader "所属批次" [ref=f2e495]
                          - columnheader "后续尝试" [ref=f2e496]
                      - rowgroup [ref=f2e497]:
                        - row [ref=f2e498]:
                          - cell "尚无已记录的认证观察失败；不代表网关已生效" [ref=f2e499]
              - heading "逐模型拒绝及来源" [level=5] [ref=f2e501]
              - generic [ref=f2e502]: 模型 2116825103355015168：NOT_IN_ALLOW_SET · 来源 DEPARTMENT/2116825094186266624
```

# Test source

```ts
  402 |         expect(before.token).toMatch(/^[a-f0-9]{64}$/);
  403 |         expect(before.models).toHaveLength(2);
  404 |         const secondClient = await launchClient('-second');
  405 |         const secondPage = await secondClient.firstWindow();
  406 |         await secondPage.getByLabel('账号', { exact: true }).fill('native.employee');
  407 |         await secondPage.getByLabel('密码', { exact: true }).fill(password);
  408 |         await secondPage.getByRole('button', { name: '登录', exact: true }).click();
  409 |         await expect
  410 |           .poll(
  411 |             async () =>
  412 |               (await secondPage.evaluate(() => (window as any).desktopApp.enterprise.getState())).state.modelCredential
  413 |                 ?.state,
  414 |             { timeout: 30_000 }
  415 |           )
  416 |           .toBe('READY');
  417 |         await secondPage.evaluate(
  418 |           async sourceRoot => {
  419 |             await (window as any).desktopApp.projects.createLocalProject({
  420 |               name: '第二客户端原生会话验收',
  421 |               sourceRoots: [sourceRoot]
  422 |             });
  423 |           },
  424 |           join(root, 'workspace-second')
  425 |         );
  426 |         const snapshots = async (): Promise<Record<string, any>[]> =>
  427 |           JSON.parse(
  428 |             await deployment.nativeSql(
  429 |               'select coalesce(json_agg(x order by x.token),\'[]\'::json) from (select token,key_alias,expires,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken") x'
  430 |             )
  431 |           );
  432 |         const originals = await snapshots();
  433 |         expect(originals).toHaveLength(2);
  434 |         const originalOldMembers = JSON.parse(
  435 |           await deployment.nativeSql(
  436 |             'select members_with_roles from "LiteLLM_TeamTable" where team_id=\'' + before.team_id + "'"
  437 |           )
  438 |         );
  439 |         const secondKey = originals.find(key => key.token !== before.token)!;
  440 |         expect(secondKey.token).toMatch(/^[a-f0-9]{64}$/);
  441 |         expect(secondKey.metadata.dw_session_ref).not.toBe(before.metadata.dw_session_ref);
  442 |         const javaSessions = async () =>
  443 |           JSON.parse(
  444 |             await deployment.sql(
  445 |               'select json_agg(x order by x.ref) from (select ref,auth_version,issued_at,expires_at,revoked_at from enterprise_ai_desktop_session where actor_id=' +
  446 |                 employee.id +
  447 |                 ') x'
  448 |             )
  449 |           );
  450 |         const originalJavaSessions = await javaSessions();
  451 |         expect(originalJavaSessions).toHaveLength(2);
  452 |         const primaryRoute = 'dw-model-' + model.id;
  453 |         const secondaryRoute = 'dw-model-' + secondary!.model.id;
  454 |         expect(before.models).toEqual([primaryRoute, secondaryRoute].sort());
  455 |         const snapshot = async () =>
  456 |           JSON.parse(
  457 |             await deployment.nativeSql(
  458 |               'select row_to_json(x) from (select token,key_alias,expires,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken" where token=\'' +
  459 |                 before.token +
  460 |                 "') x"
  461 |             )
  462 |           );
  463 |         const unchanged = async () => {
  464 |           const current = await snapshot();
  465 |           const all = await snapshots();
  466 |           expect(all).toHaveLength(2);
  467 |           for (const original of originals) {
  468 |             const same = all.find(key => key.token === original.token);
  469 |             expect(same).toBeDefined();
  470 |             for (const field of ['token', 'key_alias', 'expires', 'user_id', 'organization_id'])
  471 |               expect(same![field], field).toEqual(original[field]);
  472 |           }
  473 |           expect(await javaSessions()).toEqual(originalJavaSessions);
  474 |           expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('2');
  475 |           expect(
  476 |             await deployment.sql(
  477 |               'select bool_and(revoked_at is null and expires_at>clock_timestamp()) from enterprise_ai_desktop_session where actor_id=' +
  478 |                 employee.id
  479 |             )
  480 |           ).toBe('t');
  481 |           for (const clientPage of [page, secondPage])
  482 |             expect(
  483 |               (await clientPage.evaluate(() => (window as any).desktopApp.enterprise.getState())).state.status
  484 |             ).toBe('authenticated');
  485 |           return current;
  486 |         };
  487 |         const calls = async () =>
  488 |           (
  489 |             (await deployment.compose(['logs', '--no-color', 'native-management'])).match(
  490 |               /DASWORK_SESSION_SYNTHETIC_CALL /g
  491 |             ) ?? []
  492 |           ).length;
  493 |         const conversation = async (name: string, reselect: boolean, clientPage: Page) => {
  494 |           await expect(clientPage.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, {
  495 |             timeout: 30_000
  496 |           });
  497 |           await clientPage
  498 |             .locator('[data-slot="codex-sidebar"]')
  499 |             .getByRole('button', { name: '新对话', exact: true })
  500 |             .click();
  501 |           await clientPage.locator('[data-slot="model-selector-trigger"]').click();
> 502 |           await clientPage.getByRole('option', { name, exact: true }).click();
      |                                                                       ^ TimeoutError: locator.click: Timeout 30000ms exceeded.
  503 |           const changed = clientPage.getByText(/模型授权或配置已变化，请刷新模型目录后重新选择。/).last();
  504 |           if (reselect) {
  505 |             await expect(changed).toBeVisible();
  506 |             await clientPage.locator('[data-slot="model-selector-trigger"]').click();
  507 |             await clientPage.getByRole('option', { name, exact: true }).click();
  508 |           }
  509 |           await expect(clientPage.locator('[data-slot="model-selector-trigger"]')).toContainText(name);
  510 |           await expect(changed).toHaveCount(0);
  511 |         };
  512 |         const send = async (clientPage = page) => {
  513 |           await clientPage
  514 |             .locator('.aui-lexical-input[contenteditable="true"]')
  515 |             .last()
  516 |             .fill('Reply with session-chain-ok.');
  517 |           await expect(clientPage.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  518 |           await clientPage.getByRole('button', { name: '发送消息', exact: true }).click();
  519 |         };
  520 |         const success = async (name: string, reselect = false, clientPage = page) => {
  521 |           await conversation(name, reselect, clientPage);
  522 |           const previous = await calls();
  523 |           await send(clientPage);
  524 |           await expect(clientPage.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  525 |           expect(await calls()).toBeGreaterThan(previous);
  526 |           await unchanged();
  527 |         };
  528 |         const changeGrants = async (ids: string[], subjectType = 'ENTERPRISE', subjectId = '1') => {
  529 |           const current = await admin.get('/enterprise/ai/grants/' + subjectType + '/' + subjectId);
  530 |           const selection = {
  531 |             expectedVersion: current.version,
  532 |             allowMode: 'EXPLICIT',
  533 |             allowModelIds: ids,
  534 |             denyModelIds: []
  535 |           };
  536 |           const preview = await admin.post('/enterprise/ai/grants:preview', {
  537 |             subjectType,
  538 |             subjectId,
  539 |             ...selection
  540 |           });
  541 |           await native('PUT', '/grants/' + subjectType + '/' + subjectId, {
  542 |             ...selection,
  543 |             commandId: randomUUID(),
  544 |             reason: '实际原 Key 授权更新验证',
  545 |             previewId: preview.previewId
  546 |           });
  547 |         };
  548 |         const rejectedAfterChange = async (name: string, ids: string[], targetRoutes: string[]) => {
  549 |           await conversation(name, false, page);
  550 |           const previous = await calls();
  551 |           activeGate = await deployment.armInferenceGate();
  552 |           await send();
  553 |           await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
  554 |           await changeGrants(ids);
  555 |           await expect
  556 |             .poll(async () => (await snapshots()).map(key => key.models), { timeout: 30_000 })
  557 |             .toEqual([targetRoutes, targetRoutes]);
  558 |           const current = await unchanged();
  559 |           expect(current.blocked).toBe(targetRoutes.length === 0);
  560 |           await deployment.releaseInferenceGate(activeGate);
  561 |           await expect.poll(() => deployment.gateResult(activeGate!), { timeout: 20_000 }).not.toBeNull();
  562 |           const result = (await deployment.gateResult(activeGate))!;
  563 |           (proof.accessGateResults ??= []).push(result);
  564 |           expect(result.status).toBeGreaterThanOrEqual(400);
  565 |           if (targetRoutes.length) expect(result.nativeModelAuthorizationRejected).toBe(true);
  566 |           else expect(result.nativeAuthenticationRejected).toBe(true);
  567 |           expect(result.sessionCheckRejected).toBe(false);
  568 |           expect(await calls()).toBe(previous);
  569 |           activeGate = undefined;
  570 |           await unchanged();
  571 |           return result;
  572 |         };
  573 |         await success('本地会话保留模型');
  574 |         await success('本地会话保留模型', false, secondPage);
  575 |         proof.realDesktopClients = 2;
  576 |         proof.sameKeyTwoModels = true;
  577 |         checkpoint('original-key-two-models-through-actual-app-server');
  578 |         proof.revokedModel = await rejectedAfterChange('本地会话整链模型', [secondary!.model.id], [secondaryRoute]);
  579 |         await success('本地会话保留模型', true);
  580 |         await success('本地会话保留模型', true, secondPage);
  581 |         proof.retainedModelAfterRevocation = true;
  582 |         checkpoint('same-key-model-revocation-zero-upstream-and-retained-model-success');
  583 | 
  584 |         await deployment.setKeyUpdateRejection(secondKey.metadata.dw_session_ref);
  585 |         const person = await admin.get('/enterprise/people/' + employee.id);
  586 |         await admin.api('PUT', '/enterprise/people/' + employee.id, {
  587 |           commandId: randomUUID(),
  588 |           reason: '实际原 Key 部门更新验证',
  589 |           expectedVersion: person.version,
  590 |           name: person.name,
  591 |           departmentId: destination!.id
  592 |         });
  593 |         const expected = JSON.parse(
  594 |           await deployment.sql(
  595 |             "select row_to_json(x) from (select native_id,team_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" +
  596 |               destination!.id +
  597 |               ') x'
  598 |           )
  599 |         );
  600 |         const syncPath = '/api/enterprise/ai/grants/USER/' + employee.id + '/session-sync';
  601 |         const syncState = async () => {
  602 |           const response = await fetch(deployment.baseURL + syncPath, {
```
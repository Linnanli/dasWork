# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop multi-client original Keys survive partial department update and administrator retry
- Location: tests/e2e/desktop-native-session.spec.ts:40:1

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  getByText('session-chain-ok', { exact: true })
Expected: 1
Received: 0
Timeout:  30000ms

Call log:
  - Expect "toHaveCount" getByText('session-chain-ok', { exact: true }) with timeout 30000ms
  - waiting for getByText('session-chain-ok', { exact: true })
    63 × locator resolved to 0 elements
       - unexpected value "0"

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
            - generic [ref=f2e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-02T11:43:34.500744643Z
            - alert [ref=f2e205]:
              - generic [ref=f2e206]:
                - generic [ref=f2e207]: 当前可管理配置草稿和持久凭据
                - generic [ref=f2e208]: 在线资格尚未接入
            - generic [ref=f2e209]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f2e211]:
          - generic [ref=f2e212]:
            - tablist [ref=f2e213]:
              - generic [ref=f2e215]:
                - tab "模型目录" [ref=f2e217] [cursor=pointer]
                - tab "Provider" [ref=f2e219] [cursor=pointer]
                - tab "授权" [selected] [ref=f2e221] [cursor=pointer]
                - tab "实例盘点" [ref=f2e223] [cursor=pointer]
            - generic:
              - generic:
                - tabpanel "授权"
          - generic [ref=f2e224]:
            - generic [ref=f2e225]: 模型授权
            - generic [ref=f2e228]:
              - generic [ref=f2e229]:
                - generic [ref=f2e231] [cursor=pointer]:
                  - generic "用户" [ref=f2e232]:
                    - text: 用户
                    - combobox "授权主体类型" [ref=f2e233]
                  - img "down" [ref=f2e235]
                - generic [ref=f2e239]:
                  - generic "导入调岗员工 · native.employee · SESSION-DEST" [ref=f2e240]:
                    - text: 导入调岗员工 · native.employee · SESSION-DEST
                    - combobox "授权用户" [ref=f2e241]
                  - img "down" [ref=f2e243]
                - button "人员上一页" [disabled] [ref=f2e247]
                - button "人员下一页" [disabled] [ref=f2e249]
              - table [ref=f2e252]:
                - rowgroup [ref=f2e253]:
                  - row [ref=f2e254]:
                    - rowheader "主体" [ref=f2e255]
                    - cell "导入调岗员工 · 2117218230770827264" [ref=f2e256]
                    - rowheader "授权版本" [ref=f2e257]
                    - cell "0" [ref=f2e258]
                  - row [ref=f2e259]:
                    - rowheader "允许方式" [ref=f2e260]
                    - cell "继承上层" [ref=f2e261]
                    - rowheader "有效模型数量" [ref=f2e262]
                    - cell "1" [ref=f2e263]
                  - row [ref=f2e264]:
                    - rowheader "policyEpoch" [ref=f2e265]
                    - cell "24" [ref=f2e266]
                    - rowheader "组织版本" [ref=f2e267]
                    - cell "9" [ref=f2e268]
                  - row [ref=f2e269]:
                    - rowheader "显式允许集合" [ref=f2e270]
                    - cell "空集" [ref=f2e271]
                    - rowheader "显式拒绝集合" [ref=f2e272]
                    - cell "空集" [ref=f2e273]
                  - row [ref=f2e274]:
                    - rowheader "有效模型集合" [ref=f2e275]
                    - cell "2117218281127641088" [ref=f2e276]
                    - rowheader "上层限制及版本" [ref=f2e277]
                    - cell "ENTERPRISE/1 v8；DEPARTMENT/2117218210080325633 v0；DEPARTMENT/2117218273510785024 v1" [ref=f2e278]
              - button "编辑授权" [ref=f2e279] [cursor=pointer]
              - generic [ref=f2e281]:
                - generic [ref=f2e283]:
                  - generic [ref=f2e284]: 会话 Key 授权同步
                  - generic [ref=f2e286]:
                    - button "刷新会话同步状态" [ref=f2e288] [cursor=pointer]
                    - button "核对并重试会话授权" [ref=f2e291] [cursor=pointer]
                - generic [ref=f2e293]:
                  - alert [ref=f2e294]:
                    - generic [ref=f2e295]:
                      - generic [ref=f2e296]: 原生配置回读匹配；网关执行生效尚未验证
                      - generic [ref=f2e297]: 每次手动核对最多处理 8 把会话 Key，已完成项不重复写入。结果未知时只查询原结果；授权同步失败不会让员工退出。
                  - table [ref=f2e300]:
                    - rowgroup [ref=f2e301]:
                      - row [ref=f2e302]:
                        - 'cell "本范围有效会话 : 2" [ref=f2e303]':
                          - generic [ref=f2e304]:
                            - generic [ref=f2e305]: "本范围有效会话 :"
                            - generic [ref=f2e306]: "2"
                        - 'cell "当前授权回读匹配 : 2" [ref=f2e307]':
                          - generic [ref=f2e308]:
                            - generic [ref=f2e309]: "当前授权回读匹配 :"
                            - generic [ref=f2e310]: "2"
                        - 'cell "原 Key 身份待核对 : 0" [ref=f2e311]':
                          - generic [ref=f2e312]:
                            - generic [ref=f2e313]: "原 Key 身份待核对 :"
                            - generic [ref=f2e314]: "0"
                      - row [ref=f2e315]:
                        - 'cell "原写入结果未知 : 0" [ref=f2e316]':
                          - generic [ref=f2e317]:
                            - generic [ref=f2e318]: "原写入结果未知 :"
                            - generic [ref=f2e319]: "0"
                        - 'cell "需核对重试 : 0" [ref=f2e320]':
                          - generic [ref=f2e321]:
                            - generic [ref=f2e322]: "需核对重试 :"
                            - generic [ref=f2e323]: "0"
                        - 'cell "等待手动处理 : 0" [ref=f2e324]':
                          - generic [ref=f2e325]:
                            - generic [ref=f2e326]: "等待手动处理 :"
                            - generic [ref=f2e327]: "0"
                      - row [ref=f2e328]:
                        - 'cell "查询时间 : 2026-11-02T11:42:51.386572604Z" [ref=f2e329]':
                          - generic [ref=f2e330]:
                            - generic [ref=f2e331]: "查询时间 :"
                            - generic [ref=f2e332]: 2026-11-02T11:42:51.386572604Z
              - generic [ref=f2e333]:
                - generic [ref=f2e335]:
                  - generic [ref=f2e336]: 旧 Team / 任务 Key 同步记录（原范围）
                  - button "刷新同步状态" [ref=f2e338] [cursor=pointer]
                - generic [ref=f2e340]:
                  - generic [ref=f2e341]: 以下记录保留旧链路的原范围，不表示会话 Key 授权已同步或新链路已验收。
                  - alert [ref=f2e342]:
                    - generic [ref=f2e343]:
                      - generic [ref=f2e344]: 网关生效尚未确认
                      - generic [ref=f2e345]: 授权保存、原生写入回执和读回匹配分别展示；完整网关范围及认证缓存的生效核对仍待完成。
                  - generic [ref=f2e346]:
                    - generic [ref=f2e347]: 当前主体权限计算
                    - table [ref=f2e350]:
                      - rowgroup [ref=f2e351]:
                        - row [ref=f2e352]:
                          - 'cell "计算状态 : 权限计算来源版本一致" [ref=f2e353]':
                            - generic [ref=f2e354]:
                              - generic [ref=f2e355]: "计算状态 :"
                              - generic [ref=f2e356]: 权限计算来源版本一致
                          - 'cell "上次计算模型数 : 1" [ref=f2e357]':
                            - generic [ref=f2e358]:
                              - generic [ref=f2e359]: "上次计算模型数 :"
                              - generic [ref=f2e360]: "1"
                        - row [ref=f2e361]:
                          - 'cell "业务期望版本 : 配置 31 / 权限 24 / 组织 9" [ref=f2e362]':
                            - generic [ref=f2e363]:
                              - generic [ref=f2e364]: "业务期望版本 :"
                              - generic [ref=f2e365]: 配置 31 / 权限 24 / 组织 9
                          - 'cell "计算采用版本 : 配置 31 / 权限 24 / 组织 9" [ref=f2e366]':
                            - generic [ref=f2e367]:
                              - generic [ref=f2e368]: "计算采用版本 :"
                              - generic [ref=f2e369]: 配置 31 / 权限 24 / 组织 9
                        - row [ref=f2e370]:
                          - 'cell "计算时间 : 2026-11-02T11:42:22.307849Z" [ref=f2e371]':
                            - generic [ref=f2e372]:
                              - generic [ref=f2e373]: "计算时间 :"
                              - generic [ref=f2e374]: 2026-11-02T11:42:22.307849Z
                          - 'cell "网关确认生效版本 : 尚未确认" [ref=f2e375]':
                            - generic [ref=f2e376]:
                              - generic [ref=f2e377]: "网关确认生效版本 :"
                              - generic [ref=f2e378]: 尚未确认
                        - row [ref=f2e379]:
                          - 'cell "当前模型资格 : 本查询尚未核验" [ref=f2e380]':
                            - generic [ref=f2e381]:
                              - generic [ref=f2e382]: "当前模型资格 :"
                              - generic [ref=f2e383]: 本查询尚未核验
                          - 'cell "状态查询时间 : 2026-11-02T11:42:51.772409871Z" [ref=f2e384]':
                            - generic [ref=f2e385]:
                              - generic [ref=f2e386]: "状态查询时间 :"
                              - generic [ref=f2e387]: 2026-11-02T11:42:51.772409871Z
                  - generic [ref=f2e388]:
                    - generic [ref=f2e389]: 全企业部门同步进度
                    - table [ref=f2e392]:
                      - rowgroup [ref=f2e393]:
                        - row [ref=f2e394]:
                          - 'cell "本批次部门数 : 3" [ref=f2e395]':
                            - generic [ref=f2e396]:
                              - generic [ref=f2e397]: "本批次部门数 :"
                              - generic [ref=f2e398]: "3"
                          - 'cell "尚未计划 : 3" [ref=f2e399]':
                            - generic [ref=f2e400]:
                              - generic [ref=f2e401]: "尚未计划 :"
                              - generic [ref=f2e402]: "3"
                          - 'cell "等待写入 : 0" [ref=f2e403]':
                            - generic [ref=f2e404]:
                              - generic [ref=f2e405]: "等待写入 :"
                              - generic [ref=f2e406]: "0"
                        - row [ref=f2e407]:
                          - 'cell "等待原写入回执 : 0" [ref=f2e408]':
                            - generic [ref=f2e409]:
                              - generic [ref=f2e410]: "等待原写入回执 :"
                              - generic [ref=f2e411]: "0"
                          - 'cell "本批次写入回执未确认 : 0" [ref=f2e412]':
                            - generic [ref=f2e413]:
                              - generic [ref=f2e414]: "本批次写入回执未确认 :"
                              - generic [ref=f2e415]: "0"
                          - 'cell "历史写入回执未确认 : 0" [ref=f2e416]':
                            - generic [ref=f2e417]:
                              - generic [ref=f2e418]: "历史写入回执未确认 :"
                              - generic [ref=f2e419]: "0"
                        - row [ref=f2e420]:
                          - 'cell "已收到写入回执 : 0" [ref=f2e421]':
                            - generic [ref=f2e422]:
                              - generic [ref=f2e423]: "已收到写入回执 :"
                              - generic [ref=f2e424]: "0"
                          - 'cell "仅核对已有配置 : 0" [ref=f2e425]':
                            - generic [ref=f2e426]:
                              - generic [ref=f2e427]: "仅核对已有配置 :"
                              - generic [ref=f2e428]: "0"
                          - 'cell "读回匹配 : 0" [ref=f2e429]':
                            - generic [ref=f2e430]:
                              - generic [ref=f2e431]: "读回匹配 :"
                              - generic [ref=f2e432]: "0"
                        - row [ref=f2e433]:
                          - 'cell "读回不一致 : 0" [ref=f2e434]':
                            - generic [ref=f2e435]:
                              - generic [ref=f2e436]: "读回不一致 :"
                              - generic [ref=f2e437]: "0"
                          - 'cell "读回未知 : 0" [ref=f2e438]':
                            - generic [ref=f2e439]:
                              - generic [ref=f2e440]: "读回未知 :"
                              - generic [ref=f2e441]: "0"
                          - 'cell "尚未读回 : 0" [ref=f2e442]':
                            - generic [ref=f2e443]:
                              - generic [ref=f2e444]: "尚未读回 :"
                              - generic [ref=f2e445]: "0"
                        - row [ref=f2e446]:
                          - 'cell "最近原生读回时间 : 尚未读回" [ref=f2e447]':
                            - generic [ref=f2e448]:
                              - generic [ref=f2e449]: "最近原生读回时间 :"
                              - generic [ref=f2e450]: 尚未读回
                  - generic [ref=f2e451]: 写入回执与读回是两个观察维度，数量可以重叠；上述为全企业进度。
                  - generic [ref=f2e452]:
                    - generic [ref=f2e453]: 全企业旧 Key 清理进度（含历史批次）
                    - table [ref=f2e456]:
                      - rowgroup [ref=f2e457]:
                        - row [ref=f2e458]:
                          - 'cell "累计清理目标 : 0" [ref=f2e459]':
                            - generic [ref=f2e460]:
                              - generic [ref=f2e461]: "累计清理目标 :"
                              - generic [ref=f2e462]: "0"
                          - 'cell "等待清理确认 : 0" [ref=f2e463]':
                            - generic [ref=f2e464]:
                              - generic [ref=f2e465]: "等待清理确认 :"
                              - generic [ref=f2e466]: "0"
                          - 'cell "发送前已终止 : 0" [ref=f2e467]':
                            - generic [ref=f2e468]:
                              - generic [ref=f2e469]: "发送前已终止 :"
                              - generic [ref=f2e470]: "0"
                        - row [ref=f2e471]:
                          - 'cell "原生删除已确认 : 0" [ref=f2e472]':
                            - generic [ref=f2e473]:
                              - generic [ref=f2e474]: "原生删除已确认 :"
                              - generic [ref=f2e475]: "0"
                          - 'cell "其他待核对状态 : 0" [ref=f2e476]':
                            - generic [ref=f2e477]:
                              - generic [ref=f2e478]: "其他待核对状态 :"
                              - generic [ref=f2e479]: "0"
                  - generic [ref=f2e480]: 待完成事项：部分部门尚未建立同步计划；完整网关范围生效尚未确认
                  - region "全企业认证观察失败记录" [ref=f2e481]:
                    - heading "全企业认证观察失败记录" [level=5] [ref=f2e482]
                    - generic [ref=f2e483]: 按原尝试保留历史失败；后续成功不会删除记录。原生观察时间与本地尝试时间分别展示，本列表不代表当前网关生效状态。历史未记录的失败阶段不会自动补齐。
                    - button "刷新认证观察失败" [ref=f2e484] [cursor=pointer]
                    - table [ref=f2e492]:
                      - rowgroup [ref=f2e493]:
                        - row [ref=f2e494]:
                          - columnheader "部门" [ref=f2e495]
                          - columnheader "失败阶段" [ref=f2e496]
                          - columnheader "原尝试序号" [ref=f2e497]
                          - columnheader "尝试开始时间" [ref=f2e498]
                          - columnheader "尝试结束时间" [ref=f2e499]
                          - columnheader "原生观察时间" [ref=f2e500]
                          - columnheader "失败记录时间" [ref=f2e501]
                          - columnheader "所属批次" [ref=f2e502]
                          - columnheader "后续尝试" [ref=f2e503]
                      - rowgroup [ref=f2e504]:
                        - row [ref=f2e505]:
                          - cell "尚无已记录的认证观察失败；不代表网关已生效" [ref=f2e506]
              - heading "逐模型拒绝及来源" [level=5] [ref=f2e508]
              - generic [ref=f2e509]: 模型 2117218286366326784：NOT_IN_ALLOW_SET · 来源 DEPARTMENT/2117218273510785024
```

# Test source

```ts
  527 |           join(root, 'workspace-second')
  528 |         );
  529 |         const snapshots = async (): Promise<Record<string, any>[]> =>
  530 |           JSON.parse(
  531 |             await deployment.nativeSql(
  532 |               'select coalesce(json_agg(x order by x.token),\'[]\'::json) from (select token,key_alias,expires,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken") x'
  533 |             )
  534 |           );
  535 |         const originals = await snapshots();
  536 |         expect(originals).toHaveLength(2);
  537 |         const originalOldMembers = JSON.parse(
  538 |           await deployment.nativeSql(
  539 |             'select members_with_roles from "LiteLLM_TeamTable" where team_id=\'' + before.team_id + "'"
  540 |           )
  541 |         );
  542 |         const secondKey = originals.find(key => key.token !== before.token)!;
  543 |         expect(secondKey.token).toMatch(/^[a-f0-9]{64}$/);
  544 |         expect(secondKey.metadata.dw_session_ref).not.toBe(before.metadata.dw_session_ref);
  545 |         const javaSessions = async () =>
  546 |           JSON.parse(
  547 |             await deployment.sql(
  548 |               'select json_agg(x order by x.ref) from (select ref,auth_version,issued_at,expires_at,revoked_at from enterprise_ai_desktop_session where actor_id=' +
  549 |                 employee.id +
  550 |                 ') x'
  551 |             )
  552 |           );
  553 |         const originalJavaSessions = await javaSessions();
  554 |         expect(originalJavaSessions).toHaveLength(2);
  555 |         const primaryRoute = 'dw-model-' + model.id;
  556 |         const secondaryRoute = 'dw-model-' + secondary!.model.id;
  557 |         expect(before.models).toEqual([primaryRoute, secondaryRoute].sort());
  558 |         const snapshot = async () =>
  559 |           JSON.parse(
  560 |             await deployment.nativeSql(
  561 |               'select row_to_json(x) from (select token,key_alias,expires,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken" where token=\'' +
  562 |                 before.token +
  563 |                 "') x"
  564 |             )
  565 |           );
  566 |         const unchanged = async () => {
  567 |           const current = await snapshot();
  568 |           const all = await snapshots();
  569 |           expect(all).toHaveLength(2);
  570 |           for (const original of originals) {
  571 |             const same = all.find(key => key.token === original.token);
  572 |             expect(same).toBeDefined();
  573 |             for (const field of ['token', 'key_alias', 'expires', 'user_id', 'organization_id'])
  574 |               expect(same![field], field).toEqual(original[field]);
  575 |           }
  576 |           expect(await javaSessions()).toEqual(originalJavaSessions);
  577 |           expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('2');
  578 |           expect(
  579 |             await deployment.sql(
  580 |               'select bool_and(revoked_at is null and expires_at>clock_timestamp()) from enterprise_ai_desktop_session where actor_id=' +
  581 |                 employee.id
  582 |             )
  583 |           ).toBe('t');
  584 |           for (const clientPage of [page, secondPage])
  585 |             expect(
  586 |               (await clientPage.evaluate(() => (window as any).desktopApp.enterprise.getState())).state.status
  587 |             ).toBe('authenticated');
  588 |           return current;
  589 |         };
  590 |         const calls = async () =>
  591 |           (
  592 |             (await deployment.compose(['logs', '--no-color', 'native-management'])).match(
  593 |               /DASWORK_SESSION_SYNTHETIC_CALL /g
  594 |             ) ?? []
  595 |           ).length;
  596 |         const conversation = async (name: string, reselect: boolean, clientPage: Page, initialName = name) => {
  597 |           await expect(clientPage.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, {
  598 |             timeout: 30_000
  599 |           });
  600 |           await clientPage
  601 |             .locator('[data-slot="codex-sidebar"]')
  602 |             .getByRole('button', { name: '新对话', exact: true })
  603 |             .click();
  604 |           await clientPage.locator('[data-slot="model-selector-trigger"]').click();
  605 |           await clientPage.getByRole('option', { name: initialName, exact: true }).click();
  606 |           const changed = clientPage.getByText(/模型授权或配置已变化，请刷新模型目录后重新选择。/).last();
  607 |           if (reselect) {
  608 |             await expect(changed).toBeVisible();
  609 |             await clientPage.locator('[data-slot="model-selector-trigger"]').click();
  610 |             await clientPage.getByRole('option', { name, exact: true }).click();
  611 |           }
  612 |           await expect(clientPage.locator('[data-slot="model-selector-trigger"]')).toContainText(name);
  613 |           await expect(changed).toHaveCount(0);
  614 |         };
  615 |         const send = async (clientPage = page) => {
  616 |           await clientPage
  617 |             .locator('.aui-lexical-input[contenteditable="true"]')
  618 |             .last()
  619 |             .fill('Reply with session-chain-ok.');
  620 |           await expect(clientPage.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  621 |           await clientPage.getByRole('button', { name: '发送消息', exact: true }).click();
  622 |         };
  623 |         const success = async (name: string, reselect = false, clientPage = page, initialName = name) => {
  624 |           await conversation(name, reselect, clientPage, initialName);
  625 |           const previous = await calls();
  626 |           await send(clientPage);
> 627 |           await expect(clientPage.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
      |                                                                                   ^ Error: expect(locator).toHaveCount(expected) failed
  628 |           expect(await calls()).toBeGreaterThan(previous);
  629 |           await unchanged();
  630 |         };
  631 |         if (budget) {
  632 |           const nativeState = async () => {
  633 |             const state = JSON.parse(
  634 |               await deployment.nativeSql(`select json_build_object(
  635 |                 'tags',(select json_agg(x order by x.tag_name) from
  636 |                   (select t.tag_name,t.spend,t.budget_id,b.max_budget,b.budget_duration,b.budget_reset_at
  637 |                    from "LiteLLM_TagTable" t join "LiteLLM_BudgetTable" b using(budget_id)) x),
  638 |                 'organizations',(select json_agg(x order by x.organization_id) from
  639 |                   (select o.organization_id,o.spend,o.budget_id,b.max_budget,b.budget_duration,b.budget_reset_at
  640 |                    from "LiteLLM_OrganizationTable" o join "LiteLLM_BudgetTable" b using(budget_id)) x),
  641 |                 'users',(select json_agg(x order by x.user_id) from
  642 |                   (select user_id,spend,max_budget,budget_duration,budget_reset_at from "LiteLLM_UserTable") x),
  643 |                 'teams',(select json_agg(x order by x.team_id) from
  644 |                   (select team_id,spend,max_budget from "LiteLLM_TeamTable") x),
  645 |                 'keys',(select json_agg(x order by x.token) from (select token,spend from "LiteLLM_VerificationToken") x),
  646 |                 'logs',(select coalesce(json_agg(x order by x.request_id),'[]'::json) from
  647 |                   (select request_id,api_key,spend,prompt_tokens,completion_tokens,team_id,organization_id,"user",request_tags
  648 |                    from "LiteLLM_SpendLogs" where spend>0 and api_key in
  649 |                      (select token from "LiteLLM_VerificationToken")) x))`)
  650 |             );
  651 |             for (const row of state.logs) {
  652 |               if (typeof row.request_tags === 'string') row.request_tags = JSON.parse(row.request_tags);
  653 |               expect(Array.isArray(row.request_tags)).toBe(true);
  654 |             }
  655 |             proof.budgetObservedState = state;
  656 |             return state;
  657 |           };
  658 |           const tag = (state: any, name: string) => state.tags.find((row: any) => row.tag_name === name);
  659 |           const departmentTags = (row: any) =>
  660 |             row.request_tags.filter((name: string) => name.startsWith('dw-department-'));
  661 |           const oldTag = before.metadata.tags.at(-1);
  662 |           expect(oldTag).toBeTruthy();
  663 |           const expected = JSON.parse(
  664 |             await deployment.sql(
  665 |               "select row_to_json(x) from (select native_id,team_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" +
  666 |                 destination!.id +
  667 |                 ') x'
  668 |             )
  669 |           );
  670 |           const newTags = [...before.metadata.tags.slice(0, -1), expected.native_id];
  671 |           const accounted = async (count: number) => {
  672 |             await expect
  673 |               .poll(
  674 |                 async () => {
  675 |                   const state = await nativeState();
  676 |                   if (state.logs.length !== count) return false;
  677 |                   for (const row of state.tags) {
  678 |                     const sum = state.logs
  679 |                       .filter((log: any) => log.request_tags.includes(row.tag_name))
  680 |                       .reduce((value: number, log: any) => value + log.spend, 0);
  681 |                     if (Math.abs(row.spend - sum) > 1e-12) return false;
  682 |                   }
  683 |                   for (const [rows, identity, logIdentity] of [
  684 |                     [state.organizations, 'organization_id', 'organization_id'],
  685 |                     [state.users.filter((row: any) => row.user_id === before.user_id), 'user_id', 'user'],
  686 |                     [state.teams, 'team_id', 'team_id'],
  687 |                     [state.keys, 'token', 'api_key']
  688 |                   ]) {
  689 |                     for (const row of rows) {
  690 |                       const sum = state.logs
  691 |                         .filter((log: any) => log[logIdentity] === row[identity])
  692 |                         .reduce((value: number, log: any) => value + log.spend, 0);
  693 |                       if (Math.abs(row.spend - sum) > 1e-12) return false;
  694 |                     }
  695 |                   }
  696 |                   return true;
  697 |                 },
  698 |                 { timeout: 45_000, intervals: [500, 1000, 2000] }
  699 |               )
  700 |               .toBe(true);
  701 |             return nativeState();
  702 |           };
  703 |           const initial = await accounted(1);
  704 |           expect(tag(initial, oldTag).spend).toBeGreaterThan(0);
  705 |           expect(tag(initial, expected.native_id).spend).toBe(0);
  706 |           proof.budgetInitial = initial;
  707 |           await conversation(primary.model.displayName, false, page);
  708 |           const sentBefore = await calls();
  709 |           activeBudgetGate = await deployment.armBudgetResponseGate();
  710 |           await send();
  711 |           await expect.poll(() => deployment.budgetUpstreamArrived(activeBudgetGate!), { timeout: 30_000 }).toBe(true);
  712 |           expect(await calls()).toBe(sentBefore + 1);
  713 |           expect((await nativeState()).logs).toEqual(initial.logs);
  714 |           checkpoint('original-request-admitted-and-sent-before-transfer-usage-held-at-synthetic-upstream');
  715 |           const person = await admin.get('/enterprise/people/' + employee.id);
  716 |           await admin.api('PUT', '/enterprise/people/' + employee.id, {
  717 |             commandId: randomUUID(),
  718 |             reason: '实际在途费用与原会话 Key 调岗验证',
  719 |             expectedVersion: person.version,
  720 |             name: person.name,
  721 |             departmentId: destination!.id
  722 |           });
  723 |           await expect
  724 |             .poll(
  725 |               async () =>
  726 |                 (await snapshots()).map(key => ({ team: key.team_id, tags: key.metadata.tags, blocked: key.blocked })),
  727 |               { timeout: 45_000 }
```
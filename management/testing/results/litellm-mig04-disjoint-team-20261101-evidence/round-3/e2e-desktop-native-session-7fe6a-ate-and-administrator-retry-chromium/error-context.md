# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop multi-client original Keys survive partial department update and administrator retry
- Location: tests/e2e/desktop-native-session.spec.ts:18:1

# Error details

```
Error: expect(received).toEqual(expected) // deep equality

- Expected  - 3
+ Received  + 1

- Array [
-   "dw-model-2116821076544589824",
- ]
+ Array []

Call Log:
- Timeout 45000ms exceeded while waiting on the predicate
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
            - generic [ref=f2e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-01T09:20:09.140794989Z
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
                  - generic "导入调岗员工 · native.employee · SESSION" [ref=f2e233]:
                    - text: 导入调岗员工 · native.employee · SESSION
                    - combobox "授权用户" [ref=f2e234]
                  - img "down" [ref=f2e236]
                - button "人员上一页" [disabled] [ref=f2e240]
                - button "人员下一页" [disabled] [ref=f2e242]
              - table [ref=f2e245]:
                - rowgroup [ref=f2e246]:
                  - row [ref=f2e247]:
                    - rowheader "主体" [ref=f2e248]
                    - cell "导入调岗员工 · 2116821040058339328" [ref=f2e249]
                    - rowheader "授权版本" [ref=f2e250]
                    - cell "0" [ref=f2e251]
                  - row [ref=f2e252]:
                    - rowheader "允许方式" [ref=f2e253]
                    - cell "继承上层" [ref=f2e254]
                    - rowheader "有效模型数量" [ref=f2e255]
                    - cell "1" [ref=f2e256]
                  - row [ref=f2e257]:
                    - rowheader "policyEpoch" [ref=f2e258]
                    - cell "23" [ref=f2e259]
                    - rowheader "组织版本" [ref=f2e260]
                    - cell "8" [ref=f2e261]
                  - row [ref=f2e262]:
                    - rowheader "显式允许集合" [ref=f2e263]
                    - cell "空集" [ref=f2e264]
                    - rowheader "显式拒绝集合" [ref=f2e265]
                    - cell "空集" [ref=f2e266]
                  - row [ref=f2e267]:
                    - rowheader "有效模型集合" [ref=f2e268]
                    - cell "2116821082068488192" [ref=f2e269]
                    - rowheader "上层限制及版本" [ref=f2e270]
                    - cell "ENTERPRISE/1 v8；DEPARTMENT/2116821023415341057 v0；DEPARTMENT/2116821039613743104 v1" [ref=f2e271]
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
                        - 'cell "查询时间 : 2026-11-01T09:20:08.699072715Z" [ref=f2e322]':
                          - generic [ref=f2e323]:
                            - generic [ref=f2e324]: "查询时间 :"
                            - generic [ref=f2e325]: 2026-11-01T09:20:08.699072715Z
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
                          - 'cell "业务期望版本 : 配置 30 / 权限 23 / 组织 8" [ref=f2e355]':
                            - generic [ref=f2e356]:
                              - generic [ref=f2e357]: "业务期望版本 :"
                              - generic [ref=f2e358]: 配置 30 / 权限 23 / 组织 8
                          - 'cell "计算采用版本 : 配置 30 / 权限 23 / 组织 8" [ref=f2e359]':
                            - generic [ref=f2e360]:
                              - generic [ref=f2e361]: "计算采用版本 :"
                              - generic [ref=f2e362]: 配置 30 / 权限 23 / 组织 8
                        - row [ref=f2e363]:
                          - 'cell "计算时间 : 2026-11-01T09:19:53.350047Z" [ref=f2e364]':
                            - generic [ref=f2e365]:
                              - generic [ref=f2e366]: "计算时间 :"
                              - generic [ref=f2e367]: 2026-11-01T09:19:53.350047Z
                          - 'cell "网关确认生效版本 : 尚未确认" [ref=f2e368]':
                            - generic [ref=f2e369]:
                              - generic [ref=f2e370]: "网关确认生效版本 :"
                              - generic [ref=f2e371]: 尚未确认
                        - row [ref=f2e372]:
                          - 'cell "当前模型资格 : 本查询尚未核验" [ref=f2e373]':
                            - generic [ref=f2e374]:
                              - generic [ref=f2e375]: "当前模型资格 :"
                              - generic [ref=f2e376]: 本查询尚未核验
                          - 'cell "状态查询时间 : 2026-11-01T09:20:08.691690777Z" [ref=f2e377]':
                            - generic [ref=f2e378]:
                              - generic [ref=f2e379]: "状态查询时间 :"
                              - generic [ref=f2e380]: 2026-11-01T09:20:08.691690777Z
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
              - generic [ref=f2e502]: 模型 2116821076544589824：NOT_IN_ALLOW_SET · 来源 DEPARTMENT/2116821039613743104
```

# Test source

```ts
  874  |             },
  875  |             { timeout: 12_000, intervals: [500, 1000] }
  876  |           )
  877  |           .toBe(true);
  878  |         await syncPanel.getByRole('button', { name: '刷新会话同步状态', exact: true }).click();
  879  |         await expect(syncPanel.getByText('撤销未完成，请重试', { exact: true })).toBeVisible();
  880  |         const unavailable = await reconcileOnPage();
  881  |         expect([unavailable.sessions, unavailable.nativeReadbackMatched, unavailable.writeUnknown]).toEqual([2, 1, 1]);
  882  |         expect(await deployment.keyUpdateObservations()).toEqual(updatesWithNewSource);
  883  |         expect((await sessionWrites()).filter(row => row.state === 'SEND_CLAIMED').map(row => row.id)).toEqual([
  884  |           originalUnknown.id
  885  |         ]);
  886  |         await unchanged();
  887  |         await deployment.setKeyResultUnavailable(null);
  888  |         const observedOriginal = await reconcileOnPage();
  889  |         expect([
  890  |           observedOriginal.sessions,
  891  |           observedOriginal.nativeReadbackMatched,
  892  |           observedOriginal.writeUnknown,
  893  |           observedOriginal.pending
  894  |         ]).toEqual([2, 1, 0, 1]);
  895  |         expect(await deployment.keyUpdateObservations()).toEqual(updatesWithNewSource);
  896  |         const originalConfirmed = (await sessionWrites()).find(row => row.id === originalUnknown.id)!;
  897  |         expect(originalConfirmed).toEqual({
  898  |           ...originalUnknown,
  899  |           state: 'SUCCEEDED',
  900  |           read_state: 'MATCHED',
  901  |           native_status: 200
  902  |         });
  903  |         const originalReads = (await deployment.keyResultObservations()).filter(
  904  |           event => event.intentId === originalUnknown.id
  905  |         );
  906  |         expect(originalReads.map(event => [event.action, event.deliveredStatus])).toEqual([
  907  |           [':write', 503],
  908  |           [':observe', 503],
  909  |           [':observe', 200]
  910  |         ]);
  911  |         for (const event of originalReads) {
  912  |           expect(event.processId).toBe(originalUnknown.sender_process_id);
  913  |           expect(event.originalState).toBe('SUCCEEDED');
  914  |           expect(event.nativeStatus).toBe(200);
  915  |         }
  916  |         // A further explicit action now plans the latest source. It cannot
  917  |         // reinterpret the old successful receipt as current authorization.
  918  |         const appliedLatest = await reconcileOnPage();
  919  |         expect([
  920  |           appliedLatest.sessions,
  921  |           appliedLatest.nativeReadbackMatched,
  922  |           appliedLatest.writeUnknown,
  923  |           appliedLatest.pending
  924  |         ]).toEqual([2, 2, 0, 0]);
  925  |         expect(appliedLatest.batchId).toBe(latestWhileUnknown.batchId);
  926  |         expect(await deployment.keyUpdateObservations()).toEqual([
  927  |           ...updatesWithNewSource,
  928  |           { sessionRef: unknownSession, status: 200, injected: false }
  929  |         ]);
  930  |         const latestWrite = (await sessionWrites()).at(-1)!;
  931  |         expect(latestWrite.id).not.toBe(originalUnknown.id);
  932  |         expect(latestWrite.batch_id).toBe(latestWhileUnknown.batchId);
  933  |         expect(latestWrite.state).toBe('SUCCEEDED');
  934  |         expect((await snapshots()).map(key => key.models)).toEqual([latestRoutes, latestRoutes]);
  935  |         await success('本地会话整链模型', true);
  936  |         await success('本地会话整链模型', true, secondPage);
  937  |         proof.unknownResultReconciliation = {
  938  |           nativeWriteCommittedBeforeReceiptLoss: true,
  939  |           originalIntentId: originalUnknown.id,
  940  |           originalProcessId: originalUnknown.sender_process_id,
  941  |           originalBatchId: originalUnknown.batch_id,
  942  |           latestBatchId: latestWhileUnknown.batchId,
  943  |           originalReceiptQuerySequence: originalReads,
  944  |           noAutomaticWriteWhileUnknown: true,
  945  |           manualUnavailableQueryDidNotWrite: true,
  946  |           oldSuccessNotReportedAsLatestMatch: true,
  947  |           furtherExplicitActionAppliedLatestOnly: true,
  948  |           alreadyMatchedKeyNotRewritten: true,
  949  |           originalSessionsKeysAndExpiriesPreserved: true,
  950  |           clients: 2,
  951  |           bothActualAppServersAccepted: true
  952  |         };
  953  |         checkpoint('unknown-original-result-observed-before-explicit-latest-source-write-without-replay');
  954  | 
  955  |         proof.zeroAuthorization = await rejectedAfterChange('本地会话保留模型', [], []);
  956  |         await changeGrants([secondary!.model.id]);
  957  |         await expect
  958  |           .poll(async () => (await snapshots()).map(key => key.models), { timeout: 30_000 })
  959  |           .toEqual([[secondaryRoute], [secondaryRoute]]);
  960  |         await success('本地会话保留模型', true);
  961  |         await success('本地会话保留模型', true, secondPage);
  962  |         const final = await unchanged();
  963  |         proof.authorizationRestoredSameKey = final.blocked === false;
  964  |         expect(proof.authorizationRestoredSameKey).toBe(true);
  965  |         await changeGrants([secondary!.model.id], 'DEPARTMENT', department.id);
  966  |         await changeGrants([model.id, secondary!.model.id]);
  967  |         await changeGrants([model.id], 'DEPARTMENT', destination!.id);
  968  |         const destinationModels = async () =>
  969  |           JSON.parse(
  970  |             await deployment.nativeSql(
  971  |               'select to_json(models) from "LiteLLM_TeamTable" where team_id=\'' + expected.team_id + "'"
  972  |             )
  973  |           );
> 974  |         await expect.poll(destinationModels, { timeout: 45_000 }).toEqual([primaryRoute]);
       |                                                                   ^ Error: expect(received).toEqual(expected) // deep equality
  975  |         await expect
  976  |           .poll(async () => (await snapshots()).map(key => key.models), { timeout: 45_000 })
  977  |           .toEqual([[secondaryRoute], [secondaryRoute]]);
  978  |         await expect.poll(async () => (await syncState())?.nativeReadbackMatched, { timeout: 45_000 }).toBe(2);
  979  |         await unchanged();
  980  |         proof.disjointDepartmentUpdate = {
  981  |           originalKeyModels: (await snapshots()).map(key => key.models),
  982  |           targetTeamModels: await destinationModels(),
  983  |           passed: false
  984  |         };
  985  |         const disjointBatch = (await syncState()).batchId;
  986  |         const disjointCalls = await calls();
  987  |         activeGate = await deployment.armInferenceGate();
  988  |         await send();
  989  |         await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
  990  |         const disjointPerson = await admin.get('/enterprise/people/' + employee.id);
  991  |         await admin.api('PUT', '/enterprise/people/' + employee.id, {
  992  |           commandId: randomUUID(),
  993  |           reason: '模型集合不相交的原 Key 调岗验证',
  994  |           expectedVersion: disjointPerson.version,
  995  |           name: disjointPerson.name,
  996  |           departmentId: destination!.id
  997  |         });
  998  |         await expect
  999  |           .poll(
  1000 |             async () => {
  1001 |               const state = await syncState();
  1002 |               if (!state || state.batchId === disjointBatch) return false;
  1003 |               proof.disjointDepartmentUpdate.sync = state;
  1004 |               return state.nativeReadbackMatched + state.retryRequired + state.writeUnknown === 2;
  1005 |             },
  1006 |             { timeout: 45_000 }
  1007 |           )
  1008 |           .toBe(true);
  1009 |         await expect
  1010 |           .poll(async () => (await snapshots()).map(key => [key.team_id, key.models]), { timeout: 45_000 })
  1011 |           .toEqual([
  1012 |             [expected.team_id, [primaryRoute]],
  1013 |             [expected.team_id, [primaryRoute]]
  1014 |           ]);
  1015 |         await unchanged();
  1016 |         await deployment.releaseInferenceGate(activeGate);
  1017 |         await expect.poll(() => deployment.gateResult(activeGate!), { timeout: 20_000 }).not.toBeNull();
  1018 |         const disjointRevoked = (await deployment.gateResult(activeGate))!;
  1019 |         expect(disjointRevoked.nativeModelAuthorizationRejected).toBe(true);
  1020 |         expect(disjointRevoked.sessionCheckRejected).toBe(false);
  1021 |         expect(await calls()).toBe(disjointCalls);
  1022 |         activeGate = undefined;
  1023 |         expect(await destinationModels()).toEqual([primaryRoute]);
  1024 |         for (const key of await snapshots())
  1025 |           expect(key.metadata.tags).toEqual([...before.metadata.tags.slice(0, -1), expected.native_id]);
  1026 |         proof.disjointDepartmentUpdate.revokedModel = disjointRevoked;
  1027 |         await success('本地会话整链模型', true);
  1028 |         await success('本地会话整链模型', true, secondPage);
  1029 |         proof.disjointDepartmentUpdate.passed = true;
  1030 |         proof.disjointDepartmentUpdate.originalSessionsKeysAndExpiriesPreserved = true;
  1031 |         proof.disjointDepartmentUpdate.bothActualAppServersAccepted = true;
  1032 |         checkpoint('disjoint-team-model-transfer-keeps-original-keys-and-both-app-server-chats');
  1033 |         proof.originalIdentityAndExpiryPreserved = true;
  1034 |         for (const table of [
  1035 |           'enterprise_ai_execution_instance',
  1036 |           'enterprise_ai_task',
  1037 |           'enterprise_ai_generation',
  1038 |           'enterprise_ai_binding',
  1039 |           'enterprise_ai_binding_lease',
  1040 |           'enterprise_ai_native_credential'
  1041 |         ])
  1042 |           expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  1043 |         proof.zeroLegacyWritesAfterAccessUpdates = true;
  1044 |         proof.accessUpdatesAccepted = true;
  1045 |         checkpoint('zero-authorization-native-rejection-and-restoration-original-key');
  1046 |       }
  1047 |       if (faults) {
  1048 |         const send = async (text: string) => {
  1049 |           await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  1050 |           await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill(text);
  1051 |           await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  1052 |           await page.getByRole('button', { name: '发送消息', exact: true }).click();
  1053 |         };
  1054 |         const session = async () =>
  1055 |           JSON.parse(
  1056 |             await deployment.sql(
  1057 |               'select row_to_json(x) from (select s.ref::text,s.expires_at,k.native_expires_at,k.cleanup_state,k.cleanup_failure_code,extract(epoch from(k.native_expires_at-s.expires_at)) as expiry_gap from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref where s.actor_id=' +
  1058 |                 employee.id +
  1059 |                 ' order by s.issued_at desc limit 1) x'
  1060 |             )
  1061 |           );
  1062 |         const calls = async () =>
  1063 |           (
  1064 |             (await deployment.compose(['logs', '--no-color', 'native-management'])).match(
  1065 |               /DASWORK_SESSION_SYNTHETIC_CALL /g
  1066 |             ) ?? []
  1067 |           ).length;
  1068 |         const gate = async (text: string) => {
  1069 |           activeGate = await deployment.armInferenceGate();
  1070 |           await send(text);
  1071 |           await expect.poll(() => deployment.gateArrived(activeGate!), { timeout: 20_000 }).toBe(true);
  1072 |           return activeGate;
  1073 |         };
  1074 |         const rejected = async (id: string, kind: 'sessionCheckRejected' | 'nativeAuthenticationRejected') => {
```
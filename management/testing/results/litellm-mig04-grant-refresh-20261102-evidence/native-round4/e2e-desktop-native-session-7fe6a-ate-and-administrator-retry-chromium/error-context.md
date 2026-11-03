# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop multi-client original Keys survive partial department update and administrator retry
- Location: tests/e2e/desktop-native-session.spec.ts:40:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 0
Received: 11

Call Log:
- Timeout 10000ms exceeded while waiting on the predicate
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
            - generic [ref=f2e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-02T12:05:16.477129209Z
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
                  - generic "导入调岗员工 · native.employee · SESSION" [ref=f2e240]:
                    - text: 导入调岗员工 · native.employee · SESSION
                    - combobox "授权用户" [ref=f2e241]
                  - img "down" [ref=f2e243]
                - button "人员上一页" [disabled] [ref=f2e247]
                - button "人员下一页" [disabled] [ref=f2e249]
              - table [ref=f2e252]:
                - rowgroup [ref=f2e253]:
                  - row [ref=f2e254]:
                    - rowheader "主体" [ref=f2e255]
                    - cell "导入调岗员工 · 2117224812293730304" [ref=f2e256]
                    - rowheader "授权版本" [ref=f2e257]
                    - cell "0" [ref=f2e258]
                  - row [ref=f2e259]:
                    - rowheader "允许方式" [ref=f2e260]
                    - cell "继承上层" [ref=f2e261]
                    - rowheader "有效模型数量" [ref=f2e262]
                    - cell "2" [ref=f2e263]
                  - row [ref=f2e264]:
                    - rowheader "policyEpoch" [ref=f2e265]
                    - cell "18" [ref=f2e266]
                    - rowheader "组织版本" [ref=f2e267]
                    - cell "8" [ref=f2e268]
                  - row [ref=f2e269]:
                    - rowheader "显式允许集合" [ref=f2e270]
                    - cell "空集" [ref=f2e271]
                    - rowheader "显式拒绝集合" [ref=f2e272]
                    - cell "空集" [ref=f2e273]
                  - row [ref=f2e274]:
                    - rowheader "有效模型集合" [ref=f2e275]
                    - cell "2117224864416346112、2117224873186635776" [ref=f2e276]
                    - rowheader "上层限制及版本" [ref=f2e277]
                    - cell "ENTERPRISE/1 v5；DEPARTMENT/2117224782203793409 v0；DEPARTMENT/2117224811614253056 v0" [ref=f2e278]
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
                      - generic [ref=f2e296]: 撤销未完成，请重试
                      - generic [ref=f2e297]: 每次手动核对最多处理 8 把会话 Key，已完成项不重复写入。结果未知时只查询原结果；授权同步失败不会让员工退出。
                  - table [ref=f2e300]:
                    - rowgroup [ref=f2e301]:
                      - row [ref=f2e302]:
                        - 'cell "本范围有效会话 : 2" [ref=f2e303]':
                          - generic [ref=f2e304]:
                            - generic [ref=f2e305]: "本范围有效会话 :"
                            - generic [ref=f2e306]: "2"
                        - 'cell "当前授权回读匹配 : 1" [ref=f2e307]':
                          - generic [ref=f2e308]:
                            - generic [ref=f2e309]: "当前授权回读匹配 :"
                            - generic [ref=f2e310]: "1"
                        - 'cell "原 Key 身份待核对 : 0" [ref=f2e311]':
                          - generic [ref=f2e312]:
                            - generic [ref=f2e313]: "原 Key 身份待核对 :"
                            - generic [ref=f2e314]: "0"
                      - row [ref=f2e315]:
                        - 'cell "原写入结果未知 : 1" [ref=f2e316]':
                          - generic [ref=f2e317]:
                            - generic [ref=f2e318]: "原写入结果未知 :"
                            - generic [ref=f2e319]: "1"
                        - 'cell "需核对重试 : 0" [ref=f2e320]':
                          - generic [ref=f2e321]:
                            - generic [ref=f2e322]: "需核对重试 :"
                            - generic [ref=f2e323]: "0"
                        - 'cell "等待手动处理 : 0" [ref=f2e324]':
                          - generic [ref=f2e325]:
                            - generic [ref=f2e326]: "等待手动处理 :"
                            - generic [ref=f2e327]: "0"
                      - row [ref=f2e328]:
                        - 'cell "查询时间 : 2026-11-02T12:05:34.626266348Z" [ref=f2e329]':
                          - generic [ref=f2e330]:
                            - generic [ref=f2e331]: "查询时间 :"
                            - generic [ref=f2e332]: 2026-11-02T12:05:34.626266348Z
                  - generic [ref=f2e333]: 原生结果尚未确认（NATIVE_RESULT_UNKNOWN）
              - generic [ref=f2e334]:
                - generic [ref=f2e336]:
                  - generic [ref=f2e337]: 旧 Team / 任务 Key 同步记录（原范围）
                  - button "刷新同步状态" [ref=f2e339] [cursor=pointer]
                - generic [ref=f2e341]:
                  - generic [ref=f2e342]: 以下记录保留旧链路的原范围，不表示会话 Key 授权已同步或新链路已验收。
                  - alert [ref=f2e343]:
                    - generic [ref=f2e344]:
                      - generic [ref=f2e345]: 网关生效尚未确认
                      - generic [ref=f2e346]: 授权保存、原生写入回执和读回匹配分别展示；完整网关范围及认证缓存的生效核对仍待完成。
                  - generic [ref=f2e347]:
                    - generic [ref=f2e348]: 当前主体权限计算
                    - table [ref=f2e351]:
                      - rowgroup [ref=f2e352]:
                        - row [ref=f2e353]:
                          - 'cell "计算状态 : 权限计算来源版本一致" [ref=f2e354]':
                            - generic [ref=f2e355]:
                              - generic [ref=f2e356]: "计算状态 :"
                              - generic [ref=f2e357]: 权限计算来源版本一致
                          - 'cell "上次计算模型数 : 2" [ref=f2e358]':
                            - generic [ref=f2e359]:
                              - generic [ref=f2e360]: "上次计算模型数 :"
                              - generic [ref=f2e361]: "2"
                        - row [ref=f2e362]:
                          - 'cell "业务期望版本 : 配置 25 / 权限 18 / 组织 8" [ref=f2e363]':
                            - generic [ref=f2e364]:
                              - generic [ref=f2e365]: "业务期望版本 :"
                              - generic [ref=f2e366]: 配置 25 / 权限 18 / 组织 8
                          - 'cell "计算采用版本 : 配置 25 / 权限 18 / 组织 8" [ref=f2e367]':
                            - generic [ref=f2e368]:
                              - generic [ref=f2e369]: "计算采用版本 :"
                              - generic [ref=f2e370]: 配置 25 / 权限 18 / 组织 8
                        - row [ref=f2e371]:
                          - 'cell "计算时间 : 2026-11-02T12:05:18.671356Z" [ref=f2e372]':
                            - generic [ref=f2e373]:
                              - generic [ref=f2e374]: "计算时间 :"
                              - generic [ref=f2e375]: 2026-11-02T12:05:18.671356Z
                          - 'cell "网关确认生效版本 : 尚未确认" [ref=f2e376]':
                            - generic [ref=f2e377]:
                              - generic [ref=f2e378]: "网关确认生效版本 :"
                              - generic [ref=f2e379]: 尚未确认
                        - row [ref=f2e380]:
                          - 'cell "当前模型资格 : 本查询尚未核验" [ref=f2e381]':
                            - generic [ref=f2e382]:
                              - generic [ref=f2e383]: "当前模型资格 :"
                              - generic [ref=f2e384]: 本查询尚未核验
                          - 'cell "状态查询时间 : 2026-11-02T12:05:34.719052256Z" [ref=f2e385]':
                            - generic [ref=f2e386]:
                              - generic [ref=f2e387]: "状态查询时间 :"
                              - generic [ref=f2e388]: 2026-11-02T12:05:34.719052256Z
                  - generic [ref=f2e389]:
                    - generic [ref=f2e390]: 全企业部门同步进度
                    - table [ref=f2e393]:
                      - rowgroup [ref=f2e394]:
                        - row [ref=f2e395]:
                          - 'cell "本批次部门数 : 3" [ref=f2e396]':
                            - generic [ref=f2e397]:
                              - generic [ref=f2e398]: "本批次部门数 :"
                              - generic [ref=f2e399]: "3"
                          - 'cell "尚未计划 : 3" [ref=f2e400]':
                            - generic [ref=f2e401]:
                              - generic [ref=f2e402]: "尚未计划 :"
                              - generic [ref=f2e403]: "3"
                          - 'cell "等待写入 : 0" [ref=f2e404]':
                            - generic [ref=f2e405]:
                              - generic [ref=f2e406]: "等待写入 :"
                              - generic [ref=f2e407]: "0"
                        - row [ref=f2e408]:
                          - 'cell "等待原写入回执 : 0" [ref=f2e409]':
                            - generic [ref=f2e410]:
                              - generic [ref=f2e411]: "等待原写入回执 :"
                              - generic [ref=f2e412]: "0"
                          - 'cell "本批次写入回执未确认 : 0" [ref=f2e413]':
                            - generic [ref=f2e414]:
                              - generic [ref=f2e415]: "本批次写入回执未确认 :"
                              - generic [ref=f2e416]: "0"
                          - 'cell "历史写入回执未确认 : 0" [ref=f2e417]':
                            - generic [ref=f2e418]:
                              - generic [ref=f2e419]: "历史写入回执未确认 :"
                              - generic [ref=f2e420]: "0"
                        - row [ref=f2e421]:
                          - 'cell "已收到写入回执 : 0" [ref=f2e422]':
                            - generic [ref=f2e423]:
                              - generic [ref=f2e424]: "已收到写入回执 :"
                              - generic [ref=f2e425]: "0"
                          - 'cell "仅核对已有配置 : 0" [ref=f2e426]':
                            - generic [ref=f2e427]:
                              - generic [ref=f2e428]: "仅核对已有配置 :"
                              - generic [ref=f2e429]: "0"
                          - 'cell "读回匹配 : 0" [ref=f2e430]':
                            - generic [ref=f2e431]:
                              - generic [ref=f2e432]: "读回匹配 :"
                              - generic [ref=f2e433]: "0"
                        - row [ref=f2e434]:
                          - 'cell "读回不一致 : 0" [ref=f2e435]':
                            - generic [ref=f2e436]:
                              - generic [ref=f2e437]: "读回不一致 :"
                              - generic [ref=f2e438]: "0"
                          - 'cell "读回未知 : 0" [ref=f2e439]':
                            - generic [ref=f2e440]:
                              - generic [ref=f2e441]: "读回未知 :"
                              - generic [ref=f2e442]: "0"
                          - 'cell "尚未读回 : 0" [ref=f2e443]':
                            - generic [ref=f2e444]:
                              - generic [ref=f2e445]: "尚未读回 :"
                              - generic [ref=f2e446]: "0"
                        - row [ref=f2e447]:
                          - 'cell "最近原生读回时间 : 尚未读回" [ref=f2e448]':
                            - generic [ref=f2e449]:
                              - generic [ref=f2e450]: "最近原生读回时间 :"
                              - generic [ref=f2e451]: 尚未读回
                  - generic [ref=f2e452]: 写入回执与读回是两个观察维度，数量可以重叠；上述为全企业进度。
                  - generic [ref=f2e453]:
                    - generic [ref=f2e454]: 全企业旧 Key 清理进度（含历史批次）
                    - table [ref=f2e457]:
                      - rowgroup [ref=f2e458]:
                        - row [ref=f2e459]:
                          - 'cell "累计清理目标 : 0" [ref=f2e460]':
                            - generic [ref=f2e461]:
                              - generic [ref=f2e462]: "累计清理目标 :"
                              - generic [ref=f2e463]: "0"
                          - 'cell "等待清理确认 : 0" [ref=f2e464]':
                            - generic [ref=f2e465]:
                              - generic [ref=f2e466]: "等待清理确认 :"
                              - generic [ref=f2e467]: "0"
                          - 'cell "发送前已终止 : 0" [ref=f2e468]':
                            - generic [ref=f2e469]:
                              - generic [ref=f2e470]: "发送前已终止 :"
                              - generic [ref=f2e471]: "0"
                        - row [ref=f2e472]:
                          - 'cell "原生删除已确认 : 0" [ref=f2e473]':
                            - generic [ref=f2e474]:
                              - generic [ref=f2e475]: "原生删除已确认 :"
                              - generic [ref=f2e476]: "0"
                          - 'cell "其他待核对状态 : 0" [ref=f2e477]':
                            - generic [ref=f2e478]:
                              - generic [ref=f2e479]: "其他待核对状态 :"
                              - generic [ref=f2e480]: "0"
                  - generic [ref=f2e481]: 待完成事项：部分部门尚未建立同步计划；完整网关范围生效尚未确认
                  - region "全企业认证观察失败记录" [ref=f2e482]:
                    - heading "全企业认证观察失败记录" [level=5] [ref=f2e483]
                    - generic [ref=f2e484]: 按原尝试保留历史失败；后续成功不会删除记录。原生观察时间与本地尝试时间分别展示，本列表不代表当前网关生效状态。历史未记录的失败阶段不会自动补齐。
                    - button "刷新认证观察失败" [ref=f2e485] [cursor=pointer]
                    - table [ref=f2e493]:
                      - rowgroup [ref=f2e494]:
                        - row [ref=f2e495]:
                          - columnheader "部门" [ref=f2e496]
                          - columnheader "失败阶段" [ref=f2e497]
                          - columnheader "原尝试序号" [ref=f2e498]
                          - columnheader "尝试开始时间" [ref=f2e499]
                          - columnheader "尝试结束时间" [ref=f2e500]
                          - columnheader "原生观察时间" [ref=f2e501]
                          - columnheader "失败记录时间" [ref=f2e502]
                          - columnheader "所属批次" [ref=f2e503]
                          - columnheader "后续尝试" [ref=f2e504]
                      - rowgroup [ref=f2e505]:
                        - row [ref=f2e506]:
                          - cell "尚无已记录的认证观察失败；不代表网关已生效" [ref=f2e507]
              - heading "逐模型拒绝及来源" [level=5] [ref=f2e509]
```

# Test source

```ts
  1932 |         const pending = await session();
  1933 |         expect(pending.cleanup_failure_code).toMatch(/^[A-Z][A-Z0-9_]+$/);
  1934 |         expect((await deployment.nativeKeyFacts(third.ref)).remaining).toBeGreaterThan(0);
  1935 |         proof.logoutFailedCleanup = { state: pending.cleanup_state, code: pending.cleanup_failure_code };
  1936 |         await deployment.setDeleteUnavailable(false);
  1937 |         await expect.poll(async () => (await session()).cleanup_state, { timeout: 45_000 }).toBe('CONFIRMED');
  1938 |         expect((await deployment.nativeKeyFacts(third.ref)).count).toBe(0);
  1939 |         expect(await calls()).toBe(beforeLogoutCalls);
  1940 |         expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('3');
  1941 |         for (const table of [
  1942 |           'enterprise_ai_execution_instance',
  1943 |           'enterprise_ai_task',
  1944 |           'enterprise_ai_generation',
  1945 |           'enterprise_ai_binding',
  1946 |           'enterprise_ai_binding_lease',
  1947 |           'enterprise_ai_native_credential'
  1948 |         ])
  1949 |           expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  1950 |         proof.zeroLegacyWritesAfterFaults = true;
  1951 |         proof.logoutRetryCleanupConfirmed = true;
  1952 |         proof.logoutThroughActualDesktopUi = true;
  1953 |         proof.explicitNormalLogins = 3;
  1954 |         proof.faultMatrixAccepted = true;
  1955 |         checkpoint('logout-native-delete-failure-retried-original-key-without-new-inference');
  1956 |       }
  1957 |     } finally {
  1958 |       if (backendPaused) await deployment.compose(['unpause', 'backend']).catch(() => undefined);
  1959 |       if (activeGate) await deployment.releaseInferenceGate(activeGate).catch(() => undefined);
  1960 |       if (activeBudgetGate) await deployment.releaseBudgetResponseGate(activeBudgetGate).catch(() => undefined);
  1961 |       if (faults) await deployment.setDeleteUnavailable(false).catch(() => undefined);
  1962 |       if (access) await deployment.setKeyUpdateRejection(null).catch(() => undefined);
  1963 |       if (access) await deployment.setKeyResultUnavailable(null).catch(() => undefined);
  1964 |       if (
  1965 |         !proof.positiveInferenceAccepted ||
  1966 |         (budgetCycle && !proof.budgetCycle?.accepted) ||
  1967 |         (faults && !proof.faultMatrixAccepted) ||
  1968 |         (access && !(budget ? proof.budgetMatrixAccepted : proof.accessUpdatesAccepted))
  1969 |       ) {
  1970 |         if (app)
  1971 |           proof.desktopFailureText = await app
  1972 |             .windows()[0]
  1973 |             ?.locator('body')
  1974 |             .innerText()
  1975 |             .then(value => value.slice(-12000))
  1976 |             .catch(() => 'Desktop already closed');
  1977 |         proof.desktopFailureTexts = await Promise.all(
  1978 |           clients.map(async (client, index) => ({
  1979 |             client: index + 1,
  1980 |             text: await client
  1981 |               .windows()[0]
  1982 |               ?.locator('body')
  1983 |               .innerText()
  1984 |               .then(value => value.slice(-12000))
  1985 |               .catch(() => 'Desktop already closed')
  1986 |           }))
  1987 |         );
  1988 |         const backendLog = await deployment.compose(['logs', '--no-color', 'backend']).catch(() => '');
  1989 |         // Exception classes and Java stack locations only; no messages, request bodies or server configuration.
  1990 |         proof.backendFailureFrames = [
  1991 |           ...backendLog.matchAll(/(?:at\s+[\w.$<>]+\([^)]*\.java:\d+\)|[\w.]+(?:Exception|Error)(?=:|\s*$))/gm)
  1992 |         ]
  1993 |           .map(match => match[0])
  1994 |           .slice(-120);
  1995 |         const nativeLog = await deployment.compose(['logs', '--no-color', 'native-management']).catch(() => '');
  1996 |         proof.nativeHttpStatuses = [
  1997 |           ...nativeLog.matchAll(/"POST \/(?:v1\/)?(?:responses|chat\/completions)[^"]*" \d{3}/g)
  1998 |         ].map(match => match[0]);
  1999 |         proof.nativeFailureClasses = [
  2000 |           ...new Set([...nativeLog.matchAll(/[\w.]+(?:Exception|Error)(?=:)/g)].map(match => match[0]))
  2001 |         ];
  2002 |       }
  2003 |       if (access)
  2004 |         proof.accessWrites = await deployment
  2005 |           .sql(
  2006 |             "select coalesce(json_agg(x),'[]'::json) from (select state,read_state,native_status,failure_code from enterprise_ai_session_key_access_write order by created_at,id) x"
  2007 |           )
  2008 |           .then(value => JSON.parse(value))
  2009 |           .catch(() => null);
  2010 |       if (access) {
  2011 |         proof.keyUpdateObservations = await deployment.keyUpdateObservations().catch(() => null);
  2012 |         proof.keyResultObservations = await deployment.keyResultObservations().catch(() => null);
  2013 |       }
  2014 |       const closed = await Promise.allSettled(clients.map(client => client.close()));
  2015 |       proof.desktopClientsClosed = closed.every(result => result.status === 'fulfilled');
  2016 |       expect(proof.desktopClientsClosed).toBe(true);
  2017 |       const pids = (await readFile(join(root, 'native-pids'), 'utf8').catch(() => ''))
  2018 |         .trim()
  2019 |         .split(/\s+/)
  2020 |         .filter(Boolean)
  2021 |         .map(Number);
  2022 |       const living = () =>
  2023 |         pids.filter(pid => {
  2024 |           try {
  2025 |             process.kill(pid, 0);
  2026 |             return true;
  2027 |           } catch (error) {
  2028 |             if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
  2029 |             throw error;
  2030 |           }
  2031 |         });
> 2032 |       if (pids.length) await expect.poll(() => living().length, { timeout: 10_000 }).toBe(0);
       |                                                                                      ^ Error: expect(received).toBe(expected) // Object.is equality
  2033 |       proof.appServerProcessesExited = pids.length ? true : null;
  2034 |       await writeFile(testInfo.outputPath('native-session-chain-proof.json'), JSON.stringify(proof, null, 2) + '\n');
  2035 |       await rm(root, { recursive: true, force: true });
  2036 |     }
  2037 |   }
  2038 | );
  2039 | 
```
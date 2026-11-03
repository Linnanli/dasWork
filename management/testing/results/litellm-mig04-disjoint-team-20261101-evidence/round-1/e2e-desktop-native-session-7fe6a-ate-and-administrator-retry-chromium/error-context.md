# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop multi-client original Keys survive partial department update and administrator retry
- Location: tests/e2e/desktop-native-session.spec.ts:18:1

# Error details

```
Error: POST /enterprise/ai/grants:preview: GRANT_OUTSIDE_PARENT

expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 422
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
            - generic [ref=f2e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-01T09:01:35.696337083Z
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
                    - cell "导入调岗员工 · 2116816796482351104" [ref=f2e249]
                    - rowheader "授权版本" [ref=f2e250]
                    - cell "0" [ref=f2e251]
                  - row [ref=f2e252]:
                    - rowheader "允许方式" [ref=f2e253]
                    - cell "继承上层" [ref=f2e254]
                    - rowheader "有效模型数量" [ref=f2e255]
                    - cell "0" [ref=f2e256]
                  - row [ref=f2e257]:
                    - rowheader "policyEpoch" [ref=f2e258]
                    - cell "19" [ref=f2e259]
                    - rowheader "组织版本" [ref=f2e260]
                    - cell "8" [ref=f2e261]
                  - row [ref=f2e262]:
                    - rowheader "显式允许集合" [ref=f2e263]
                    - cell "空集" [ref=f2e264]
                    - rowheader "显式拒绝集合" [ref=f2e265]
                    - cell "空集" [ref=f2e266]
                  - row [ref=f2e267]:
                    - rowheader "有效模型集合" [ref=f2e268]
                    - cell "空集" [ref=f2e269]
                    - rowheader "上层限制及版本" [ref=f2e270]
                    - cell "ENTERPRISE/1 v6；DEPARTMENT/2116816784692162561 v0；DEPARTMENT/2116816796146806784 v0" [ref=f2e271]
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
                        - 'cell "查询时间 : 2026-11-01T09:01:35.774252310Z" [ref=f2e322]':
                          - generic [ref=f2e323]:
                            - generic [ref=f2e324]: "查询时间 :"
                            - generic [ref=f2e325]: 2026-11-01T09:01:35.774252310Z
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
                          - 'cell "上次计算模型数 : 0" [ref=f2e350]':
                            - generic [ref=f2e351]:
                              - generic [ref=f2e352]: "上次计算模型数 :"
                              - generic [ref=f2e353]: "0"
                        - row [ref=f2e354]:
                          - 'cell "业务期望版本 : 配置 26 / 权限 19 / 组织 8" [ref=f2e355]':
                            - generic [ref=f2e356]:
                              - generic [ref=f2e357]: "业务期望版本 :"
                              - generic [ref=f2e358]: 配置 26 / 权限 19 / 组织 8
                          - 'cell "计算采用版本 : 配置 26 / 权限 19 / 组织 8" [ref=f2e359]':
                            - generic [ref=f2e360]:
                              - generic [ref=f2e361]: "计算采用版本 :"
                              - generic [ref=f2e362]: 配置 26 / 权限 19 / 组织 8
                        - row [ref=f2e363]:
                          - 'cell "计算时间 : 2026-11-01T09:01:28.880604Z" [ref=f2e364]':
                            - generic [ref=f2e365]:
                              - generic [ref=f2e366]: "计算时间 :"
                              - generic [ref=f2e367]: 2026-11-01T09:01:28.880604Z
                          - 'cell "网关确认生效版本 : 尚未确认" [ref=f2e368]':
                            - generic [ref=f2e369]:
                              - generic [ref=f2e370]: "网关确认生效版本 :"
                              - generic [ref=f2e371]: 尚未确认
                        - row [ref=f2e372]:
                          - 'cell "当前模型资格 : 本查询尚未核验" [ref=f2e373]':
                            - generic [ref=f2e374]:
                              - generic [ref=f2e375]: "当前模型资格 :"
                              - generic [ref=f2e376]: 本查询尚未核验
                          - 'cell "状态查询时间 : 2026-11-01T09:01:35.865819352Z" [ref=f2e377]':
                            - generic [ref=f2e378]:
                              - generic [ref=f2e379]: "状态查询时间 :"
                              - generic [ref=f2e380]: 2026-11-01T09:01:35.865819352Z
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
              - generic [ref=f2e502]: 模型 2116816826282881024：NOT_IN_ALLOW_SET · 来源 ENTERPRISE/1
              - generic [ref=f2e503]: 模型 2116816830514933760：NOT_IN_ALLOW_SET · 来源 ENTERPRISE/1
```

# Test source

```ts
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
  159 |       sys_user_role,sys_user_post,sys_user,sys_post,sys_dept,sys_oper_log,sys_login_info restart identity cascade;
  160 |       update enterprise_instance set state='NOT_INITIALIZED',first_admin_id=null,root_dept_id=null,organization_version=1,version=1,initialized_at=null where id=1;
  161 |       insert into enterprise_ai_model_default(instance_id) values (1) on conflict(instance_id) do update set model_id=null,version=1;
  162 |       update enterprise_ai_control_state set version=1,policy_epoch=1,catalog_version=1,organization_version=1 where instance_id=1;
  163 |       commit;`);
  164 |     for (const service of ['redis', 'delivery-redis']) {
  165 |       await this.compose(['exec', '-T', service, 'sh', '-c', 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli FLUSHDB']);
  166 |     }
  167 |   }
  168 | }
  169 | 
  170 | export class Enterprise {
  171 |   constructor(
  172 |     readonly deployment: Deployment,
  173 |     readonly token = ''
  174 |   ) {}
  175 |   async api(method: string, path: string, body?: Data, expected = 200): Promise<Data> {
  176 |     const response = await fetch(this.deployment.baseURL + '/api' + path, {
  177 |       method,
  178 |       headers: {
  179 |         'Content-Type': 'application/json',
  180 |         clientid: 'enterprise-web',
  181 |         ...(this.token ? { Authorization: 'Bearer ' + this.token } : {})
  182 |       },
  183 |       body: body === undefined ? undefined : JSON.stringify(body),
  184 |       signal: AbortSignal.timeout(60_000)
  185 |     });
  186 |     const payload = (await response.json()) as Data;
  187 |     // Avoid assertion diffs containing submitted credentials or successful auth responses.
> 188 |     expect(response.status, `${method} ${path}: ${payload.errorCode ?? payload.code}`).toBe(expected);
      |                                                                                        ^ Error: POST /enterprise/ai/grants:preview: GRANT_OUTSIDE_PARENT
  189 |     expect(payload.code, `${method} ${path}`).toBe(expected === 202 ? 200 : expected);
  190 |     if (expected >= 400) {
  191 |       expect(typeof payload.correlationId).toBe('string');
  192 |       expect(payload.correlationId).toBe(response.headers.get('x-correlation-id'));
  193 |       return payload;
  194 |     }
  195 |     return payload.data ?? payload;
  196 |   }
  197 |   get(path: string, expected = 200) {
  198 |     return this.api('GET', path, undefined, expected);
  199 |   }
  200 |   post(path: string, body: Data, expected = 200) {
  201 |     return this.api('POST', path, body, expected);
  202 |   }
  203 |   async login(login: string, secret = password) {
  204 |     const result = await new Enterprise(this.deployment).post('/enterprise/auth/login', { login, password: secret });
  205 |     return new Enterprise(this.deployment, result.token);
  206 |   }
  207 |   async initialize() {
  208 |     await this.post('/enterprise/setup', {
  209 |       enterpriseName: '测试企业',
  210 |       login: 'test.admin',
  211 |       name: '测试管理员',
  212 |       password,
  213 |       confirmPassword: password,
  214 |       commandId: randomUUID()
  215 |     });
  216 |     return this.login('test.admin');
  217 |   }
  218 |   department(code: string, fields: Data = {}) {
  219 |     return this.post('/enterprise/departments', command({ code, name: code, ...fields }));
  220 |   }
  221 |   person(login: string, departmentId: string, fields: Data = {}) {
  222 |     return this.post('/enterprise/people', command({ login, name: login, departmentId, ...fields }));
  223 |   }
  224 |   async activate(person: Data) {
  225 |     const delivery = await this.post(`/enterprise/deliveries/${person.deliveryId}/claim`, {});
  226 |     const limited = await this.login(person.login, delivery.items[0].credential);
  227 |     const result = await limited.post('/enterprise/auth/change-password', {
  228 |       password,
  229 |       confirmPassword: password,
  230 |       commandId: randomUUID()
  231 |     });
  232 |     return new Enterprise(this.deployment, result.token);
  233 |   }
  234 |   async preview(rows: unknown[][], kind = 'PEOPLE', mode = 'ADD') {
  235 |     const workbook = new ExcelJS.Workbook();
  236 |     const sheet = workbook.addWorksheet(kind.toLowerCase());
  237 |     sheet.addRow(
  238 |       kind === 'PEOPLE'
  239 |         ? ['login', 'name', 'departmentCode', 'jobNumber', 'email', 'phoneNumber', 'gender', 'remark']
  240 |         : ['code', 'name', 'parentCode']
  241 |     );
  242 |     rows.forEach(row => sheet.addRow(row));
  243 |     const content = await workbook.xlsx.writeBuffer();
  244 |     return this.upload(new Uint8Array(content), kind, mode);
  245 |   }
  246 |   async previewFile(filename: string, kind = 'PEOPLE', mode = 'ADD') {
  247 |     if (!/^[a-z-]+\.xlsx$/.test(filename)) throw new Error('Invalid fixture filename');
  248 |     const bytes = await readFile(root + '/../docs/product/v1.0/validation/fixtures/' + filename);
  249 |     return this.upload(new Uint8Array(bytes), kind, mode);
  250 |   }
  251 |   private async upload(content: Uint8Array<ArrayBuffer>, kind: string, mode: string) {
  252 |     const form = new FormData();
  253 |     form.set('kind', kind);
  254 |     form.set('mode', mode);
  255 |     form.set(
  256 |       'file',
  257 |       new Blob([content], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  258 |       'import.xlsx'
  259 |     );
  260 |     const response = await fetch(this.deployment.baseURL + '/api/enterprise/imports/preview', {
  261 |       method: 'POST',
  262 |       headers: { Authorization: 'Bearer ' + this.token },
  263 |       body: form,
  264 |       signal: AbortSignal.timeout(60_000)
  265 |     });
  266 |     expect(response.status, 'Import preview succeeds').toBe(200);
  267 |     const result = (await response.json()) as Data;
  268 |     expect(result.code).toBe(200);
  269 |     return result.data as Data;
  270 |   }
  271 |   commit(batch: Data, fields: Data = {}) {
  272 |     return this.post(
  273 |       `/enterprise/imports/${batch.batchId}/commit`,
  274 |       command({ expectedVersion: batch.version, ...fields })
  275 |     );
  276 |   }
  277 |   async workbook(path: string) {
  278 |     const response = await fetch(this.deployment.baseURL + '/api' + path, {
  279 |       headers: { Authorization: 'Bearer ' + this.token }
  280 |     });
  281 |     expect(response.status, path).toBe(200);
  282 |     const workbook = new ExcelJS.Workbook();
  283 |     await workbook.xlsx.load(await response.arrayBuffer());
  284 |     return workbook;
  285 |   }
  286 | }
  287 | 
  288 | type Fixtures = { enterprise: Enterprise; admin: Enterprise };
```
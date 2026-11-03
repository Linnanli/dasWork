# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/person-native-logs.spec.ts >> 人员日志固定员工，翻页保留范围，改日期及串人丢弃旧响应，失败和失权清除
- Location: tests/e2e/person-native-logs.spec.ts:4:1

# Error details

```
Test timeout of 90000ms exceeded.
```

```
Error: locator.click: Test timeout of 90000ms exceeded.
Call log:
  - waiting for getByRole('region', { name: '人员历史日志', exact: true }).getByRole('button', { name: '查询原生日志', exact: true })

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
        - menuitem "系统管理" [expanded] [ref=f1e49] [cursor=pointer]
        - menu [ref=f1e55]:
          - menuitem [ref=f1e56] [cursor=pointer]:
            - button "用户管理" [ref=f1e58]
          - menuitem [ref=f1e63] [cursor=pointer]:
            - button "角色管理" [ref=f1e65]
          - menuitem [ref=f1e70] [cursor=pointer]:
            - button "菜单管理" [ref=f1e72]
          - menuitem [ref=f1e77] [cursor=pointer]:
            - button "部门管理" [ref=f1e79]
          - menuitem [ref=f1e84] [cursor=pointer]:
            - button "岗位管理" [ref=f1e86]
          - menuitem [ref=f1e91] [cursor=pointer]:
            - button "字典管理" [ref=f1e93]
          - menuitem [ref=f1e98] [cursor=pointer]:
            - button "参数设置" [ref=f1e100]
          - menuitem [ref=f1e105] [cursor=pointer]:
            - button "通知公告" [ref=f1e107]
          - menuitem "日志管理" [ref=f1e112] [cursor=pointer]
          - menuitem [ref=f1e118] [cursor=pointer]:
            - button "文件管理" [ref=f1e120]
          - menuitem [ref=f1e125] [cursor=pointer]:
            - button "客户端管理" [ref=f1e127]
        - menuitem "系统监控" [ref=f1e132] [cursor=pointer]
        - menuitem "系统工具" [ref=f1e138] [cursor=pointer]
        - menuitem "测试菜单" [ref=f1e144] [cursor=pointer]
        - menuitem [ref=f1e150] [cursor=pointer]:
          - button "AI会话" [ref=f1e152]
        - menuitem [ref=f1e157] [cursor=pointer]:
          - button "PLUS官网" [ref=f1e159]
      - generic [ref=f1e164] [cursor=pointer]
  - generic [ref=f1e167]:
    - banner [ref=f1e168]
    - banner [ref=f1e169]:
      - generic [ref=f1e170]:
        - generic [ref=f1e172]:
          - img "logo" [ref=f1e173]
          - generic [ref=f1e174]: DasWork
        - generic [ref=f1e178]:
          - button "搜索菜单" [ref=f1e180] [cursor=pointer]:
            - img "search" [ref=f1e182]
          - button [ref=f1e187] [cursor=pointer]:
            - img "bell" [ref=f1e189]
          - button "查询操作" [ref=f1e193] [cursor=pointer]
          - button "Gitee" [ref=f1e196] [cursor=pointer]:
            - img "github" [ref=f1e198]
          - button "文档" [ref=f1e202] [cursor=pointer]:
            - img "question-circle" [ref=f1e204]
          - button "全屏" [ref=f1e209] [cursor=pointer]:
            - img "fullscreen" [ref=f1e211]
          - button "语言" [ref=f1e215] [cursor=pointer]:
            - img "global" [ref=f1e217]
          - button "布局大小" [ref=f1e221] [cursor=pointer]:
            - img "column-height" [ref=f1e223]
          - button "布局设置" [ref=f1e227] [cursor=pointer]:
            - img "setting" [ref=f1e229]
          - generic [ref=f1e232] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f1e237]:
      - generic [ref=f1e238]:
        - generic [ref=f1e239]:
          - button "首页" [ref=f1e240] [cursor=pointer]
          - button "用户详情 close" [ref=f1e244] [cursor=pointer]:
            - generic [ref=f1e247]: 用户详情
            - img "close" [ref=f1e248]
          - button "用户管理 close" [ref=f1e251] [cursor=pointer]:
            - generic [ref=f1e254]: 用户管理
            - img "close" [ref=f1e255]
          - button "用户详情 close" [ref=f1e258] [cursor=pointer]:
            - generic [ref=f1e261]: 用户详情
            - img "close" [ref=f1e262]
        - button [ref=f1e265] [cursor=pointer]:
          - img "down" [ref=f1e267]
        - button "reload 刷新" [ref=f1e270] [cursor=pointer]:
          - img "reload" [ref=f1e272]
          - generic [ref=f1e275]: 刷新
      - generic [ref=f1e277]:
        - generic [ref=f1e278]:
          - navigation [ref=f1e279]:
            - list [ref=f1e280]:
              - listitem [ref=f1e281]: 系统管理
              - listitem [aria-hidden] [ref=f1e282]: /
              - listitem [ref=f1e283]: 用户管理
          - generic [ref=f1e284]:
            - generic [ref=f1e285]:
              - generic "person.logs.second · person.logs.second" [ref=f1e286]
              - generic [ref=f1e287]: 待设置密码
            - generic [ref=f1e292]:
              - generic [ref=f1e293]: 版本 2
              - button "arrow-left 返回列表" [ref=f1e296] [cursor=pointer]:
                - img "arrow-left" [ref=f1e298]
                - generic [ref=f1e301]: 返回列表
              - button "reload 刷新" [ref=f1e303] [cursor=pointer]:
                - img "reload" [ref=f1e305]
                - generic [ref=f1e308]: 刷新
        - generic [ref=f1e314]:
          - tablist [ref=f1e315]:
            - generic [ref=f1e317]:
              - tab "基础资料" [ref=f1e319] [cursor=pointer]
              - tab "角色与管理范围" [ref=f1e321] [cursor=pointer]
              - tab "有效模型与预算" [ref=f1e323] [cursor=pointer]
              - tab "模型使用统计" [selected] [ref=f1e325] [cursor=pointer]
              - tab "管理操作历史" [ref=f1e327] [cursor=pointer]
          - tabpanel "模型使用统计" [ref=f1e330]:
            - region "人员历史日志" [ref=f1e331]:
              - generic [ref=f1e332]: 查询此员工的原生日志参考，可按历史部门、模型及状态筛选。日志条数不是完整调用次数，不与当前预算或企业日聚合相加。
              - generic [ref=f1e333]:
                - generic [ref=f1e335]:
                  - generic "人员日志起始日期" [ref=f1e337]: "人员日志起始日期 :"
                  - textbox "人员日志起始日期" [ref=f1e341]: 2026-10-27
                - generic [ref=f1e343]:
                  - generic "人员日志结束日期" [ref=f1e345]: "人员日志结束日期 :"
                  - textbox "人员日志结束日期" [ref=f1e349]: 2026-11-02
              - region "独立原生日志" [ref=f1e350]:
                - generic [ref=f1e351]: 按上方日期范围查询，日期采用上海时间。记录为空不能证明未执行或零费用；原生成功不代表业务完成，金额币种与记录完整性尚未核验。
                - generic [ref=f1e352]: 当前员工编号：2117074191306502144。历史部门按日志发生时归属筛选，不随当前主部门搬移。
                - generic [ref=f1e353]:
                  - generic [ref=f1e355]:
                    - generic "员工编号" [ref=f1e357]: "员工编号 :"
                    - textbox "日志员工编号" [disabled] [ref=f1e361]: "2117074191306502144"
                  - generic [ref=f1e363]:
                    - generic "部门编号" [ref=f1e365]: "部门编号 :"
                    - textbox "日志部门编号" [ref=f1e369]
                  - generic [ref=f1e371]:
                    - generic "模型编号" [ref=f1e373]: "模型编号 :"
                    - textbox "日志模型编号" [ref=f1e377]
                  - generic [ref=f1e379]:
                    - generic "请求或调用号" [ref=f1e381]: "请求或调用号 :"
                    - textbox "日志请求或调用号" [ref=f1e385]
                  - generic [ref=f1e387]:
                    - generic "原生状态" [ref=f1e389]: "原生状态 :"
                    - generic [ref=f1e393] [cursor=pointer]:
                      - combobox "日志原生状态" [ref=f1e395]
                      - img "down" [ref=f1e397]
                  - button "loading 查询原生日志" [active] [ref=f1e400] [cursor=pointer]:
                    - generic:
                      - img "loading"
                    - generic [ref=f1e401]: 查询原生日志
                - generic [ref=f1e402]: 匹配的已核验日志 21 条；核对时间 2026-11-02T00:00:00Z。分页查询期间数据仍可能变化。
                - table [ref=f1e409]:
                  - rowgroup [ref=f1e410]:
                    - row [ref=f1e411]:
                      - columnheader "请求号" [ref=f1e412]
                      - columnheader "调用号" [ref=f1e413]
                      - columnheader "模型" [ref=f1e414]
                      - columnheader "原生部署编号" [ref=f1e415]
                      - columnheader "原生状态" [ref=f1e416]
                      - columnheader "错误分类" [ref=f1e417]
                      - columnheader "开始时间" [ref=f1e418]
                      - columnheader "结束时间" [ref=f1e419]
                      - columnheader "网关耗时(ms)" [ref=f1e420]
                      - columnheader "输入 token" [ref=f1e421]
                      - columnheader "输出 token" [ref=f1e422]
                      - columnheader "总 token" [ref=f1e423]
                      - columnheader "原始金额（币种未核验）" [ref=f1e424]
                  - rowgroup [ref=f1e425]:
                    - row [ref=f1e426]:
                      - cell "fixture-2117074191306502144-0" [ref=f1e427]
                      - cell "未知" [ref=f1e428]
                      - cell "fixture-model" [ref=f1e429]
                      - cell "未知" [ref=f1e430]
                      - cell "success" [ref=f1e431]
                      - cell "未知" [ref=f1e432]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e433]
                      - cell "未知" [ref=f1e434]
                      - cell "未知" [ref=f1e435]
                      - cell "3" [ref=f1e436]
                      - cell "2" [ref=f1e437]
                      - cell "5" [ref=f1e438]
                      - cell "未知" [ref=f1e439]
                    - row [ref=f1e440]:
                      - cell "fixture-2117074191306502144-1" [ref=f1e441]
                      - cell "未知" [ref=f1e442]
                      - cell "fixture-model" [ref=f1e443]
                      - cell "未知" [ref=f1e444]
                      - cell "success" [ref=f1e445]
                      - cell "未知" [ref=f1e446]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e447]
                      - cell "未知" [ref=f1e448]
                      - cell "未知" [ref=f1e449]
                      - cell "3" [ref=f1e450]
                      - cell "2" [ref=f1e451]
                      - cell "5" [ref=f1e452]
                      - cell "未知" [ref=f1e453]
                    - row [ref=f1e454]:
                      - cell "fixture-2117074191306502144-2" [ref=f1e455]
                      - cell "未知" [ref=f1e456]
                      - cell "fixture-model" [ref=f1e457]
                      - cell "未知" [ref=f1e458]
                      - cell "success" [ref=f1e459]
                      - cell "未知" [ref=f1e460]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e461]
                      - cell "未知" [ref=f1e462]
                      - cell "未知" [ref=f1e463]
                      - cell "3" [ref=f1e464]
                      - cell "2" [ref=f1e465]
                      - cell "5" [ref=f1e466]
                      - cell "未知" [ref=f1e467]
                    - row [ref=f1e468]:
                      - cell "fixture-2117074191306502144-3" [ref=f1e469]
                      - cell "未知" [ref=f1e470]
                      - cell "fixture-model" [ref=f1e471]
                      - cell "未知" [ref=f1e472]
                      - cell "success" [ref=f1e473]
                      - cell "未知" [ref=f1e474]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e475]
                      - cell "未知" [ref=f1e476]
                      - cell "未知" [ref=f1e477]
                      - cell "3" [ref=f1e478]
                      - cell "2" [ref=f1e479]
                      - cell "5" [ref=f1e480]
                      - cell "未知" [ref=f1e481]
                    - row [ref=f1e482]:
                      - cell "fixture-2117074191306502144-4" [ref=f1e483]
                      - cell "未知" [ref=f1e484]
                      - cell "fixture-model" [ref=f1e485]
                      - cell "未知" [ref=f1e486]
                      - cell "success" [ref=f1e487]
                      - cell "未知" [ref=f1e488]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e489]
                      - cell "未知" [ref=f1e490]
                      - cell "未知" [ref=f1e491]
                      - cell "3" [ref=f1e492]
                      - cell "2" [ref=f1e493]
                      - cell "5" [ref=f1e494]
                      - cell "未知" [ref=f1e495]
                    - row [ref=f1e496]:
                      - cell "fixture-2117074191306502144-5" [ref=f1e497]
                      - cell "未知" [ref=f1e498]
                      - cell "fixture-model" [ref=f1e499]
                      - cell "未知" [ref=f1e500]
                      - cell "success" [ref=f1e501]
                      - cell "未知" [ref=f1e502]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e503]
                      - cell "未知" [ref=f1e504]
                      - cell "未知" [ref=f1e505]
                      - cell "3" [ref=f1e506]
                      - cell "2" [ref=f1e507]
                      - cell "5" [ref=f1e508]
                      - cell "未知" [ref=f1e509]
                    - row [ref=f1e510]:
                      - cell "fixture-2117074191306502144-6" [ref=f1e511]
                      - cell "未知" [ref=f1e512]
                      - cell "fixture-model" [ref=f1e513]
                      - cell "未知" [ref=f1e514]
                      - cell "success" [ref=f1e515]
                      - cell "未知" [ref=f1e516]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e517]
                      - cell "未知" [ref=f1e518]
                      - cell "未知" [ref=f1e519]
                      - cell "3" [ref=f1e520]
                      - cell "2" [ref=f1e521]
                      - cell "5" [ref=f1e522]
                      - cell "未知" [ref=f1e523]
                    - row [ref=f1e524]:
                      - cell "fixture-2117074191306502144-7" [ref=f1e525]
                      - cell "未知" [ref=f1e526]
                      - cell "fixture-model" [ref=f1e527]
                      - cell "未知" [ref=f1e528]
                      - cell "success" [ref=f1e529]
                      - cell "未知" [ref=f1e530]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e531]
                      - cell "未知" [ref=f1e532]
                      - cell "未知" [ref=f1e533]
                      - cell "3" [ref=f1e534]
                      - cell "2" [ref=f1e535]
                      - cell "5" [ref=f1e536]
                      - cell "未知" [ref=f1e537]
                    - row [ref=f1e538]:
                      - cell "fixture-2117074191306502144-8" [ref=f1e539]
                      - cell "未知" [ref=f1e540]
                      - cell "fixture-model" [ref=f1e541]
                      - cell "未知" [ref=f1e542]
                      - cell "success" [ref=f1e543]
                      - cell "未知" [ref=f1e544]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e545]
                      - cell "未知" [ref=f1e546]
                      - cell "未知" [ref=f1e547]
                      - cell "3" [ref=f1e548]
                      - cell "2" [ref=f1e549]
                      - cell "5" [ref=f1e550]
                      - cell "未知" [ref=f1e551]
                    - row [ref=f1e552]:
                      - cell "fixture-2117074191306502144-9" [ref=f1e553]
                      - cell "未知" [ref=f1e554]
                      - cell "fixture-model" [ref=f1e555]
                      - cell "未知" [ref=f1e556]
                      - cell "success" [ref=f1e557]
                      - cell "未知" [ref=f1e558]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e559]
                      - cell "未知" [ref=f1e560]
                      - cell "未知" [ref=f1e561]
                      - cell "3" [ref=f1e562]
                      - cell "2" [ref=f1e563]
                      - cell "5" [ref=f1e564]
                      - cell "未知" [ref=f1e565]
                    - row [ref=f1e566]:
                      - cell "fixture-2117074191306502144-10" [ref=f1e567]
                      - cell "未知" [ref=f1e568]
                      - cell "fixture-model" [ref=f1e569]
                      - cell "未知" [ref=f1e570]
                      - cell "success" [ref=f1e571]
                      - cell "未知" [ref=f1e572]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e573]
                      - cell "未知" [ref=f1e574]
                      - cell "未知" [ref=f1e575]
                      - cell "3" [ref=f1e576]
                      - cell "2" [ref=f1e577]
                      - cell "5" [ref=f1e578]
                      - cell "未知" [ref=f1e579]
                    - row [ref=f1e580]:
                      - cell "fixture-2117074191306502144-11" [ref=f1e581]
                      - cell "未知" [ref=f1e582]
                      - cell "fixture-model" [ref=f1e583]
                      - cell "未知" [ref=f1e584]
                      - cell "success" [ref=f1e585]
                      - cell "未知" [ref=f1e586]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e587]
                      - cell "未知" [ref=f1e588]
                      - cell "未知" [ref=f1e589]
                      - cell "3" [ref=f1e590]
                      - cell "2" [ref=f1e591]
                      - cell "5" [ref=f1e592]
                      - cell "未知" [ref=f1e593]
                    - row [ref=f1e594]:
                      - cell "fixture-2117074191306502144-12" [ref=f1e595]
                      - cell "未知" [ref=f1e596]
                      - cell "fixture-model" [ref=f1e597]
                      - cell "未知" [ref=f1e598]
                      - cell "success" [ref=f1e599]
                      - cell "未知" [ref=f1e600]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e601]
                      - cell "未知" [ref=f1e602]
                      - cell "未知" [ref=f1e603]
                      - cell "3" [ref=f1e604]
                      - cell "2" [ref=f1e605]
                      - cell "5" [ref=f1e606]
                      - cell "未知" [ref=f1e607]
                    - row [ref=f1e608]:
                      - cell "fixture-2117074191306502144-13" [ref=f1e609]
                      - cell "未知" [ref=f1e610]
                      - cell "fixture-model" [ref=f1e611]
                      - cell "未知" [ref=f1e612]
                      - cell "success" [ref=f1e613]
                      - cell "未知" [ref=f1e614]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e615]
                      - cell "未知" [ref=f1e616]
                      - cell "未知" [ref=f1e617]
                      - cell "3" [ref=f1e618]
                      - cell "2" [ref=f1e619]
                      - cell "5" [ref=f1e620]
                      - cell "未知" [ref=f1e621]
                    - row [ref=f1e622]:
                      - cell "fixture-2117074191306502144-14" [ref=f1e623]
                      - cell "未知" [ref=f1e624]
                      - cell "fixture-model" [ref=f1e625]
                      - cell "未知" [ref=f1e626]
                      - cell "success" [ref=f1e627]
                      - cell "未知" [ref=f1e628]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e629]
                      - cell "未知" [ref=f1e630]
                      - cell "未知" [ref=f1e631]
                      - cell "3" [ref=f1e632]
                      - cell "2" [ref=f1e633]
                      - cell "5" [ref=f1e634]
                      - cell "未知" [ref=f1e635]
                    - row [ref=f1e636]:
                      - cell "fixture-2117074191306502144-15" [ref=f1e637]
                      - cell "未知" [ref=f1e638]
                      - cell "fixture-model" [ref=f1e639]
                      - cell "未知" [ref=f1e640]
                      - cell "success" [ref=f1e641]
                      - cell "未知" [ref=f1e642]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e643]
                      - cell "未知" [ref=f1e644]
                      - cell "未知" [ref=f1e645]
                      - cell "3" [ref=f1e646]
                      - cell "2" [ref=f1e647]
                      - cell "5" [ref=f1e648]
                      - cell "未知" [ref=f1e649]
                    - row [ref=f1e650]:
                      - cell "fixture-2117074191306502144-16" [ref=f1e651]
                      - cell "未知" [ref=f1e652]
                      - cell "fixture-model" [ref=f1e653]
                      - cell "未知" [ref=f1e654]
                      - cell "success" [ref=f1e655]
                      - cell "未知" [ref=f1e656]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e657]
                      - cell "未知" [ref=f1e658]
                      - cell "未知" [ref=f1e659]
                      - cell "3" [ref=f1e660]
                      - cell "2" [ref=f1e661]
                      - cell "5" [ref=f1e662]
                      - cell "未知" [ref=f1e663]
                    - row [ref=f1e664]:
                      - cell "fixture-2117074191306502144-17" [ref=f1e665]
                      - cell "未知" [ref=f1e666]
                      - cell "fixture-model" [ref=f1e667]
                      - cell "未知" [ref=f1e668]
                      - cell "success" [ref=f1e669]
                      - cell "未知" [ref=f1e670]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e671]
                      - cell "未知" [ref=f1e672]
                      - cell "未知" [ref=f1e673]
                      - cell "3" [ref=f1e674]
                      - cell "2" [ref=f1e675]
                      - cell "5" [ref=f1e676]
                      - cell "未知" [ref=f1e677]
                    - row [ref=f1e678]:
                      - cell "fixture-2117074191306502144-18" [ref=f1e679]
                      - cell "未知" [ref=f1e680]
                      - cell "fixture-model" [ref=f1e681]
                      - cell "未知" [ref=f1e682]
                      - cell "success" [ref=f1e683]
                      - cell "未知" [ref=f1e684]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e685]
                      - cell "未知" [ref=f1e686]
                      - cell "未知" [ref=f1e687]
                      - cell "3" [ref=f1e688]
                      - cell "2" [ref=f1e689]
                      - cell "5" [ref=f1e690]
                      - cell "未知" [ref=f1e691]
                    - row [ref=f1e692]:
                      - cell "fixture-2117074191306502144-19" [ref=f1e693]
                      - cell "未知" [ref=f1e694]
                      - cell "fixture-model" [ref=f1e695]
                      - cell "未知" [ref=f1e696]
                      - cell "success" [ref=f1e697]
                      - cell "未知" [ref=f1e698]
                      - cell "2026-10-27T01:00:00Z" [ref=f1e699]
                      - cell "未知" [ref=f1e700]
                      - cell "未知" [ref=f1e701]
                      - cell "3" [ref=f1e702]
                      - cell "2" [ref=f1e703]
                      - cell "5" [ref=f1e704]
                      - cell "未知" [ref=f1e705]
                - generic [ref=f1e706]:
                  - button "上一页日志" [disabled] [ref=f1e708]
                  - generic [ref=f1e709]: 第 1 页 / 2 页
                  - button "下一页日志" [ref=f1e711] [cursor=pointer]
                - generic [ref=f1e713]: 首 token 耗时未知：尚未核验流式来源。部门筛选使用记录时的部门及祖先归属。
                - region "日志部署分组" [ref=f1e714]:
                  - heading "部署分组：当前日志筛选结果" [level=4] [ref=f1e715]
                  - generic [ref=f1e716]: 按记录中的原生部署编号分组，统计全部匹配日志，包含日志其他页；日明细按开始时间转换为上海日期。这里的日志条数不等同于完整调用次数或上方日聚合统计，空结果不能证明零使用。
                  - alert [ref=f1e717]:
                    - generic [ref=f1e718]: 部署分组暂不可核验，日志分页仍可查看
```

# Test source

```ts
  1  | import { test, expect, loginPage } from '../fixtures/enterprise.js';
  2  | 
  3  | // Public-response fixtures cover UI lifetime and exact employee binding, not the native writer.
  4  | test('人员日志固定员工，翻页保留范围，改日期及串人丢弃旧响应，失败和失权清除', async ({ page, admin }) => {
  5  |   const department = await admin.department('PERSON-LOGS');
  6  |   const first = await admin.person('person.logs.first', department.id);
  7  |   const second = await admin.person('person.logs.second', department.id);
  8  |   let mode: 'OK' | 'ERROR' | 'DELAY' | 'MISMATCH' | 'FORBIDDEN' = 'OK';
  9  |   let release!: () => void, signal!: () => void;
  10 |   const started = new Promise<void>(resolve => { signal = resolve; });
  11 |   const requests: URLSearchParams[] = [];
  12 |   await page.route('**/api/enterprise/ai/native-logs?**', async route => {
  13 |     const params = new URL(route.request().url()).searchParams;requests.push(params);
  14 |     if (mode === 'DELAY') { signal();await new Promise<void>(resolve => { release = resolve; }); }
  15 |     if (mode === 'ERROR' || mode === 'FORBIDDEN') {
  16 |       const status = mode === 'ERROR' ? 503 : 403;
  17 |       await route.fulfill({ status, json: { code: status, errorCode: 'PERSON_LOG_FIXTURE', message: '人员日志读取夹具' } });return;
  18 |     }
  19 |     const employeeId = params.get('employeeId'), pageNumber = Number(params.get('page'));
  20 |     const start = (pageNumber - 1) * 20, count = Math.min(20, 21 - start);
  21 |     await route.fulfill({ json: { code: 200, data: {
  22 |       contractVersion: 'LITELLM_NATIVE_LOGS_V1',
  23 |       query: { startDate: params.get('startDate'), endDate: params.get('endDate'), employeeId: mode === 'MISMATCH' ? first.id : employeeId,
  24 |         departmentId: params.get('departmentId'), modelId: params.get('modelId'), status: params.get('status'), requestId: params.get('requestId'), page: pageNumber, pageSize: 20 },
  25 |       rows: Array.from({ length: count }, (_, index) => ({ nativeRequestId: `fixture-${employeeId}-${start + index}`, nativeCallId: null, model: 'fixture-model',
  26 |         deploymentId: null, status: 'success', errorCategory: null, startedAt: params.get('startDate') + 'T01:00:00Z', endedAt: null,
  27 |         durationMs: null, inputTokens: '3', outputTokens: '2', totalTokens: '5', rawAmount: null, currencyEvidence: 'UNVERIFIED', ttftState: 'STREAMING_MODE_UNVERIFIED' })),
  28 |       total: 21, totalPages: 2, source: 'LITELLM_SPEND_LOGS_V2', timezone: 'Asia/Shanghai', completeness: 'UNCONFIRMED', currencyEvidence: 'UNVERIFIED',
  29 |       observedAt: '2026-11-02T00:00:00Z', reasonCodes: []
  30 |     } } }).catch(failure => { if (!route.request().failure()) throw failure; });
  31 |   });
  32 |   await loginPage(page, 'test.admin');await page.goto(`/system/user/${first.id}?tab=usage`);
  33 |   const panel = page.getByRole('region', { name: '人员历史日志', exact: true });
  34 |   await expect(panel.getByLabel('日志员工编号', { exact: true })).toHaveValue(first.id);
  35 |   await expect(panel.getByLabel('日志员工编号', { exact: true })).toBeDisabled();
  36 |   expect(requests).toHaveLength(0);
  37 |   await panel.getByLabel('人员日志起始日期', { exact: true }).fill('2026-10-22');
  38 |   await panel.getByLabel('人员日志结束日期', { exact: true }).fill('2026-10-22');
  39 |   await panel.getByLabel('日志部门编号', { exact: true }).fill(department.id);
  40 |   await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  41 |   await expect(panel).toContainText(`fixture-${first.id}-0`);
  42 |   await panel.getByRole('button', { name: '下一页日志', exact: true }).click();
  43 |   await expect(panel).toContainText(`fixture-${first.id}-20`);
  44 |   expect(requests.map(query => query.get('employeeId'))).toEqual([first.id, first.id]);
  45 |   expect(requests.map(query => query.get('departmentId'))).toEqual([department.id, department.id]);
  46 |   await panel.getByLabel('人员日志结束日期', { exact: true }).fill('2026-10-23');
  47 |   await expect(panel).not.toContainText(`fixture-${first.id}`);expect(requests).toHaveLength(2);
  48 |   mode = 'DELAY';const response = page.waitForResponse(r => r.url().includes('/enterprise/ai/native-logs?'));
  49 |   await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();await started;
  50 |   await page.locator('#enterprise-person-back').click();
  51 |   await page.getByRole('button', { name: 'person.logs.second', exact: true }).click();
  52 |   await page.getByRole('tab', { name: '模型使用统计', exact: true }).click();
  53 |   release();await (await response).finished();
  54 |   await expect(panel.getByLabel('日志员工编号', { exact: true })).toHaveValue(second.id);
  55 |   await expect(panel).not.toContainText(`fixture-${first.id}`);
  56 |   mode = 'OK';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  57 |   await expect(panel).toContainText(`fixture-${second.id}-0`);
> 58 |   mode = 'ERROR';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
     |                                                                                   ^ Error: locator.click: Test timeout of 90000ms exceeded.
  59 |   await expect(panel).toContainText('日志读取失败，旧结果已隐藏');await expect(panel).not.toContainText(`fixture-${second.id}`);
  60 |   mode = 'OK';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();await expect(panel).toContainText(`fixture-${second.id}-0`);
  61 |   mode = 'MISMATCH';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  62 |   await expect(panel).toContainText('日志响应与当前范围不符，已隐藏');await expect(panel).not.toContainText(`fixture-${second.id}`);
  63 |   mode = 'FORBIDDEN';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  64 |   await expect(panel).toHaveCount(0);await expect(page.getByText('没有权限查看此人员', { exact: true })).toBeVisible();
  65 |   expect(requests.every(query => ['20'].includes(query.get('pageSize') ?? ''))).toBe(true);
  66 | });
  67 | 
```
# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-native-budget-crash.spec.ts >> 原生预算进程在发送前后崩溃，重启及页面核对保留原 claim 和 UNKNOWN 且不重发
- Location: tests/e2e/ai-native-budget-crash.spec.ts:9:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: "MATCHED"
Received: "UNKNOWN"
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
          - button "appstore 当前预算 close" [ref=f2e174] [cursor=pointer]:
            - img "appstore" [ref=f2e176]
            - generic [ref=f2e179]: 当前预算
            - img "close" [ref=f2e180]
        - button [ref=f2e183] [cursor=pointer]:
          - img "down" [ref=f2e185]
        - button "reload 刷新" [ref=f2e188] [cursor=pointer]:
          - img "reload" [ref=f2e190]
          - generic [ref=f2e193]: 刷新
      - main [ref=f2e195]:
        - heading "当前预算" [level=3] [ref=f2e196]
        - generic [ref=f2e197]: 查看当前业务对象适用的企业、全部祖先部门、直接部门及员工限制。仅显示当前原生来源。
        - generic [ref=f2e199]:
          - generic [ref=f2e200]:
            - generic [ref=f2e202]:
              - generic "业务对象类型" [ref=f2e204]
              - radiogroup [ref=f2e208]:
                - generic [ref=f2e209] [cursor=pointer]:
                  - radio "企业" [ref=f2e211]
                  - generic [ref=f2e212]: 企业
                - generic [ref=f2e213] [cursor=pointer]:
                  - radio "部门" [checked] [ref=f2e215]
                  - generic [ref=f2e216]: 部门
                - generic [ref=f2e217] [cursor=pointer]:
                  - radio "员工" [ref=f2e219]
                  - generic [ref=f2e220]: 员工
            - generic [ref=f2e222]:
              - generic "可见部门" [ref=f2e224]
              - generic [ref=f2e228]:
                - generic "CRASH-AFTER · CRASH-AFTER" [ref=f2e229]:
                  - text: CRASH-AFTER · CRASH-AFTER
                  - combobox "可见部门" [ref=f2e230]
                - img "down" [ref=f2e232]
                - button "Clear" [ref=f2e235] [cursor=pointer]:
                  - img "close-circle" [ref=f2e236]
          - generic [ref=f2e239]:
            - button "刷新来源" [ref=f2e241] [cursor=pointer]
            - generic [ref=f2e243]: 前台每 60 秒读取，页面隐藏时暂停。
        - generic [ref=f2e244]:
          - generic [ref=f2e246]:
            - generic [ref=f2e247]: 当前对象调额
            - button "刷新调额状态" [ref=f2e249] [cursor=pointer]
          - generic [ref=f2e251]:
            - table [ref=f2e254]:
              - rowgroup [ref=f2e255]:
                - row [ref=f2e256]:
                  - 'cell "调额写入核验 : 未知" [ref=f2e257]':
                    - generic [ref=f2e258]:
                      - generic [ref=f2e259]: "调额写入核验 :"
                      - generic [ref=f2e260]: 未知
                  - 'cell "调额核验时间 : 2026-11-03T19:27:05.756122Z" [ref=f2e261]':
                    - generic [ref=f2e262]:
                      - generic [ref=f2e263]: "调额核验时间 :"
                      - generic [ref=f2e264]: 2026-11-03T19:27:05.756122Z
            - generic [ref=f2e265]:
              - button "调整额度" [ref=f2e267] [cursor=pointer]
              - button "查看原调额进度" [ref=f2e270] [cursor=pointer]
        - generic [ref=f2e272]:
          - generic [ref=f2e274]:
            - generic [ref=f2e275]: 原调额操作进度
            - generic [ref=f2e277]:
              - button "刷新原调额进度" [active] [ref=f2e279] [cursor=pointer]
              - button "停止查看进度" [ref=f2e282] [cursor=pointer]
          - generic [ref=f2e284]:
            - alert [ref=f2e285]:
              - generic [ref=f2e286]:
                - generic [ref=f2e287]: 进度查询不会提交调额
                - generic [ref=f2e288]: 结果不明时只核对原结果，不重发调额。
            - table [ref=f2e291]:
              - rowgroup [ref=f2e292]:
                - row [ref=f2e293]:
                  - 'cell "原调额操作 : b67faadb-8b0f-4f22-8f4f-76c7229b9695 复制" [ref=f2e294]':
                    - generic [ref=f2e295]:
                      - generic [ref=f2e296]: "原调额操作 :"
                      - generic [ref=f2e298]:
                        - text: b67faadb-8b0f-4f22-8f4f-76c7229b9695
                        - button "复制" [ref=f2e300] [cursor=pointer]:
                          - img "copy" [ref=f2e301]
                  - 'cell "原提交编号 : 0972b35d-b61a-44dd-97b0-0b32198063c0 复制" [ref=f2e304]':
                    - generic [ref=f2e305]:
                      - generic [ref=f2e306]: "原提交编号 :"
                      - generic [ref=f2e308]:
                        - text: 0972b35d-b61a-44dd-97b0-0b32198063c0
                        - button "复制" [ref=f2e310] [cursor=pointer]:
                          - img "copy" [ref=f2e311]
                - row [ref=f2e314]:
                  - 'cell "操作状态 : 结果不明" [ref=f2e315]':
                    - generic [ref=f2e316]:
                      - generic [ref=f2e317]: "操作状态 :"
                      - generic [ref=f2e318]: 结果不明
                  - 'cell "当前步骤 : VERIFYING_NATIVE" [ref=f2e319]':
                    - generic [ref=f2e320]:
                      - generic [ref=f2e321]: "当前步骤 :"
                      - generic [ref=f2e322]: VERIFYING_NATIVE
                - row [ref=f2e323]:
                  - 'cell "操作版本 : 4" [ref=f2e324]':
                    - generic [ref=f2e325]:
                      - generic [ref=f2e326]: "操作版本 :"
                      - generic [ref=f2e327]: "4"
                  - 'cell "读取记录时间 : 2026-11-03T19:27:44.963742Z" [ref=f2e328]':
                    - generic [ref=f2e329]:
                      - generic [ref=f2e330]: "读取记录时间 :"
                      - generic [ref=f2e331]: 2026-11-03T19:27:44.963742Z
            - alert [ref=f2e332]:
              - generic [ref=f2e333]:
                - generic [ref=f2e334]: 操作需要核对，请查看恢复动作和接入状态
                - generic [ref=f2e335]: NATIVE_BUDGET_WRITE_UNCONFIRMED
            - button "只核对原调额结果" [ref=f2e338] [cursor=pointer]
        - region "逐层预算" [ref=f2e340]:
          - generic [ref=f2e341]:
            - generic [ref=f2e342]: 当前预算来源
            - generic [ref=f2e345]:
              - table [ref=f2e348]:
                - rowgroup [ref=f2e349]:
                  - row [ref=f2e350]:
                    - 'cell "来源 : LiteLLM 原生管理接口" [ref=f2e351]':
                      - generic [ref=f2e352]:
                        - generic [ref=f2e353]: "来源 :"
                        - generic [ref=f2e354]: LiteLLM 原生管理接口
                    - 'cell "读取时间 : 2026-11-03T19:27:45.409979870Z" [ref=f2e355]':
                      - generic [ref=f2e356]:
                        - generic [ref=f2e357]: "读取时间 :"
                        - generic [ref=f2e358]: 2026-11-03T19:27:45.409979870Z
                  - row [ref=f2e359]:
                    - 'cell "数据状态 : 部分来源已读取" [ref=f2e360]':
                      - generic [ref=f2e361]:
                        - generic [ref=f2e362]: "数据状态 :"
                        - generic [ref=f2e363]: 部分来源已读取
                    - 'cell "采集水位 : 未知" [ref=f2e364]':
                      - generic [ref=f2e365]:
                        - generic [ref=f2e366]: "采集水位 :"
                        - generic [ref=f2e367]: 未知
                  - row [ref=f2e368]:
                    - 'cell "数据完整性 : 未确认" [ref=f2e369]':
                      - generic [ref=f2e370]:
                        - generic [ref=f2e371]: "数据完整性 :"
                        - generic [ref=f2e372]: 未确认
                    - 'cell "已读取原生来源的层数 : 3 / 3" [ref=f2e373]':
                      - generic [ref=f2e374]:
                        - generic [ref=f2e375]: "已读取原生来源的层数 :"
                        - generic [ref=f2e376]: 3 / 3
                  - row [ref=f2e377]:
                    - 'cell "阻断来源 : 未接入，无法确认" [ref=f2e378]':
                      - generic [ref=f2e379]:
                        - generic [ref=f2e380]: "阻断来源 :"
                        - generic [ref=f2e381]: 未接入，无法确认
                    - 'cell "在途占用 : 未知" [ref=f2e382]':
                      - generic [ref=f2e383]:
                        - generic [ref=f2e384]: "在途占用 :"
                        - generic [ref=f2e385]: 未知
                  - row [ref=f2e386]:
                    - 'cell "精确可用余额 : 未知" [ref=f2e387]':
                      - generic [ref=f2e388]:
                        - generic [ref=f2e389]: "精确可用余额 :"
                        - generic [ref=f2e390]: 未知
              - generic [ref=f2e391]: 逐层限制共同适用；各层金额不能相加，也不能据此推算精确可用余额。当前展示只读来源，不代表执行 Key 已获准使用。
          - generic [ref=f2e392]:
            - generic [ref=f2e396]:
              - generic [ref=f2e397]: 测试企业
              - generic [ref=f2e398]: 企业
            - generic [ref=f2e400]:
              - table [ref=f2e403]:
                - rowgroup [ref=f2e404]:
                  - row [ref=f2e405]:
                    - 'cell "上限 : 已设置上限，币种未核验" [ref=f2e406]':
                      - generic [ref=f2e407]:
                        - generic [ref=f2e408]: "上限 :"
                        - generic [ref=f2e409]: 已设置上限，币种未核验
                    - 'cell "原生绑定 : 已读取原生来源" [ref=f2e410]':
                      - generic [ref=f2e411]:
                        - generic [ref=f2e412]: "原生绑定 :"
                        - generic [ref=f2e413]: 已读取原生来源
                  - row [ref=f2e414]:
                    - 'cell "已用金额 : 未知" [ref=f2e415]':
                      - generic [ref=f2e416]:
                        - generic [ref=f2e417]: "已用金额 :"
                        - generic [ref=f2e418]: 未知
                    - 'cell "消费来源 : 企业原生计数器" [ref=f2e419]':
                      - generic [ref=f2e420]:
                        - generic [ref=f2e421]: "消费来源 :"
                        - generic [ref=f2e422]: 企业原生计数器
                  - row [ref=f2e423]:
                    - 'cell "来源核验 : 部分来源已读取" [ref=f2e424]':
                      - generic [ref=f2e425]:
                        - generic [ref=f2e426]: "来源核验 :"
                        - generic [ref=f2e427]: 部分来源已读取
                    - 'cell "本层读取时间 : 2026-11-03T19:27:45.177471099Z" [ref=f2e428]':
                      - generic [ref=f2e429]:
                        - generic [ref=f2e430]: "本层读取时间 :"
                        - generic [ref=f2e431]: 2026-11-03T19:27:45.177471099Z
                  - row [ref=f2e432]:
                    - 'cell "周期开始 : 未知" [ref=f2e433]':
                      - generic [ref=f2e434]:
                        - generic [ref=f2e435]: "周期开始 :"
                        - generic [ref=f2e436]: 未知
                    - 'cell "原生重置时间 : 2026-11-30T16:00:00Z" [ref=f2e437]':
                      - generic [ref=f2e438]:
                        - generic [ref=f2e439]: "原生重置时间 :"
                        - generic [ref=f2e440]: 2026-11-30T16:00:00Z
                  - row [ref=f2e441]:
                    - 'cell "周期时区 : Asia/Shanghai" [ref=f2e442]':
                      - generic [ref=f2e443]:
                        - generic [ref=f2e444]: "周期时区 :"
                        - generic [ref=f2e445]: Asia/Shanghai
                    - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f2e446]':
                      - generic [ref=f2e447]:
                        - generic [ref=f2e448]: "周期核验 :"
                        - generic [ref=f2e449]: 仅重置边界匹配，完整周期未核验
                  - row [ref=f2e450]:
                    - 'cell "写入同步 : 未核验" [ref=f2e451]':
                      - generic [ref=f2e452]:
                        - generic [ref=f2e453]: "写入同步 :"
                        - generic [ref=f2e454]: 未核验
                    - 'cell "在途占用 : 未知" [ref=f2e455]':
                      - generic [ref=f2e456]:
                        - generic [ref=f2e457]: "在途占用 :"
                        - generic [ref=f2e458]: 未知
                  - row [ref=f2e459]:
                    - 'cell "精确可用余额 : 未知" [ref=f2e460]':
                      - generic [ref=f2e461]:
                        - generic [ref=f2e462]: "精确可用余额 :"
                        - generic [ref=f2e463]: 未知
              - generic "未核验原生数值" [ref=f2e464]:
                - strong [ref=f2e466]: 原生数值，币种未核验
                - table [ref=f2e469]:
                  - rowgroup [ref=f2e470]:
                    - row [ref=f2e471]:
                      - 'cell "原生上限数值 : 100.0" [ref=f2e472]':
                        - generic [ref=f2e473]:
                          - generic [ref=f2e474]: "原生上限数值 :"
                          - generic [ref=f2e475]: "100.0"
                    - row [ref=f2e476]:
                      - 'cell "原生已用数值 : 0.0" [ref=f2e477]':
                        - generic [ref=f2e478]:
                          - generic [ref=f2e479]: "原生已用数值 :"
                          - generic [ref=f2e480]: "0.0"
              - group [ref=f2e481]:
                - generic "缺失来源与原因" [ref=f2e482]
          - generic [ref=f2e483]:
            - generic [ref=f2e487]:
              - generic [ref=f2e488]: 测试企业
              - generic [ref=f2e489]: 祖先部门
            - generic [ref=f2e491]:
              - table [ref=f2e494]:
                - rowgroup [ref=f2e495]:
                  - row [ref=f2e496]:
                    - 'cell "上限 : 已设置上限，币种未核验" [ref=f2e497]':
                      - generic [ref=f2e498]:
                        - generic [ref=f2e499]: "上限 :"
                        - generic [ref=f2e500]: 已设置上限，币种未核验
                    - 'cell "原生绑定 : 已读取原生来源" [ref=f2e501]':
                      - generic [ref=f2e502]:
                        - generic [ref=f2e503]: "原生绑定 :"
                        - generic [ref=f2e504]: 已读取原生来源
                  - row [ref=f2e505]:
                    - 'cell "已用金额 : 未知" [ref=f2e506]':
                      - generic [ref=f2e507]:
                        - generic [ref=f2e508]: "已用金额 :"
                        - generic [ref=f2e509]: 未知
                    - 'cell "消费来源 : 来源未提供" [ref=f2e510]':
                      - generic [ref=f2e511]:
                        - generic [ref=f2e512]: "消费来源 :"
                        - generic [ref=f2e513]: 来源未提供
                  - row [ref=f2e514]:
                    - 'cell "来源核验 : 部分来源已读取" [ref=f2e515]':
                      - generic [ref=f2e516]:
                        - generic [ref=f2e517]: "来源核验 :"
                        - generic [ref=f2e518]: 部分来源已读取
                    - 'cell "本层读取时间 : 2026-11-03T19:27:45.245542513Z" [ref=f2e519]':
                      - generic [ref=f2e520]:
                        - generic [ref=f2e521]: "本层读取时间 :"
                        - generic [ref=f2e522]: 2026-11-03T19:27:45.245542513Z
                  - row [ref=f2e523]:
                    - 'cell "周期开始 : 未知" [ref=f2e524]':
                      - generic [ref=f2e525]:
                        - generic [ref=f2e526]: "周期开始 :"
                        - generic [ref=f2e527]: 未知
                    - 'cell "原生重置时间 : 2026-11-30T16:00:00Z" [ref=f2e528]':
                      - generic [ref=f2e529]:
                        - generic [ref=f2e530]: "原生重置时间 :"
                        - generic [ref=f2e531]: 2026-11-30T16:00:00Z
                  - row [ref=f2e532]:
                    - 'cell "周期时区 : Asia/Shanghai" [ref=f2e533]':
                      - generic [ref=f2e534]:
                        - generic [ref=f2e535]: "周期时区 :"
                        - generic [ref=f2e536]: Asia/Shanghai
                    - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f2e537]':
                      - generic [ref=f2e538]:
                        - generic [ref=f2e539]: "周期核验 :"
                        - generic [ref=f2e540]: 仅重置边界匹配，完整周期未核验
                  - row [ref=f2e541]:
                    - 'cell "写入同步 : 未核验" [ref=f2e542]':
                      - generic [ref=f2e543]:
                        - generic [ref=f2e544]: "写入同步 :"
                        - generic [ref=f2e545]: 未核验
                    - 'cell "在途占用 : 未知" [ref=f2e546]':
                      - generic [ref=f2e547]:
                        - generic [ref=f2e548]: "在途占用 :"
                        - generic [ref=f2e549]: 未知
                  - row [ref=f2e550]:
                    - 'cell "精确可用余额 : 未知" [ref=f2e551]':
                      - generic [ref=f2e552]:
                        - generic [ref=f2e553]: "精确可用余额 :"
                        - generic [ref=f2e554]: 未知
              - generic "未核验原生数值" [ref=f2e555]:
                - strong [ref=f2e557]: 原生数值，币种未核验
                - table [ref=f2e560]:
                  - rowgroup [ref=f2e561]:
                    - row [ref=f2e562]:
                      - 'cell "原生上限数值 : 100.0" [ref=f2e563]':
                        - generic [ref=f2e564]:
                          - generic [ref=f2e565]: "原生上限数值 :"
                          - generic [ref=f2e566]: "100.0"
                    - row [ref=f2e567]:
                      - 'cell "原生已用数值 : 来源未提供" [ref=f2e568]':
                        - generic [ref=f2e569]:
                          - generic [ref=f2e570]: "原生已用数值 :"
                          - generic [ref=f2e571]: 来源未提供
              - group [ref=f2e572]:
                - generic "缺失来源与原因" [ref=f2e573]
          - generic [ref=f2e574]:
            - generic [ref=f2e578]:
              - generic [ref=f2e579]: CRASH-AFTER
              - generic [ref=f2e580]: 直接部门
            - generic [ref=f2e582]:
              - table [ref=f2e585]:
                - rowgroup [ref=f2e586]:
                  - row [ref=f2e587]:
                    - 'cell "上限 : 已设置上限，币种未核验" [ref=f2e588]':
                      - generic [ref=f2e589]:
                        - generic [ref=f2e590]: "上限 :"
                        - generic [ref=f2e591]: 已设置上限，币种未核验
                    - 'cell "原生绑定 : 已读取原生来源" [ref=f2e592]':
                      - generic [ref=f2e593]:
                        - generic [ref=f2e594]: "原生绑定 :"
                        - generic [ref=f2e595]: 已读取原生来源
                  - row [ref=f2e596]:
                    - 'cell "已用金额 : 未知" [ref=f2e597]':
                      - generic [ref=f2e598]:
                        - generic [ref=f2e599]: "已用金额 :"
                        - generic [ref=f2e600]: 未知
                    - 'cell "消费来源 : 来源未提供" [ref=f2e601]':
                      - generic [ref=f2e602]:
                        - generic [ref=f2e603]: "消费来源 :"
                        - generic [ref=f2e604]: 来源未提供
                  - row [ref=f2e605]:
                    - 'cell "来源核验 : 部分来源已读取" [ref=f2e606]':
                      - generic [ref=f2e607]:
                        - generic [ref=f2e608]: "来源核验 :"
                        - generic [ref=f2e609]: 部分来源已读取
                    - 'cell "本层读取时间 : 2026-11-03T19:27:45.308173113Z" [ref=f2e610]':
                      - generic [ref=f2e611]:
                        - generic [ref=f2e612]: "本层读取时间 :"
                        - generic [ref=f2e613]: 2026-11-03T19:27:45.308173113Z
                  - row [ref=f2e614]:
                    - 'cell "周期开始 : 未知" [ref=f2e615]':
                      - generic [ref=f2e616]:
                        - generic [ref=f2e617]: "周期开始 :"
                        - generic [ref=f2e618]: 未知
                    - 'cell "原生重置时间 : 2026-11-30T16:00:00Z" [ref=f2e619]':
                      - generic [ref=f2e620]:
                        - generic [ref=f2e621]: "原生重置时间 :"
                        - generic [ref=f2e622]: 2026-11-30T16:00:00Z
                  - row [ref=f2e623]:
                    - 'cell "周期时区 : Asia/Shanghai" [ref=f2e624]':
                      - generic [ref=f2e625]:
                        - generic [ref=f2e626]: "周期时区 :"
                        - generic [ref=f2e627]: Asia/Shanghai
                    - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f2e628]':
                      - generic [ref=f2e629]:
                        - generic [ref=f2e630]: "周期核验 :"
                        - generic [ref=f2e631]: 仅重置边界匹配，完整周期未核验
                  - row [ref=f2e632]:
                    - 'cell "写入同步 : 未知" [ref=f2e633]':
                      - generic [ref=f2e634]:
                        - generic [ref=f2e635]: "写入同步 :"
                        - generic [ref=f2e636]: 未知
                    - 'cell "在途占用 : 未知" [ref=f2e637]':
                      - generic [ref=f2e638]:
                        - generic [ref=f2e639]: "在途占用 :"
                        - generic [ref=f2e640]: 未知
                  - row [ref=f2e641]:
                    - 'cell "精确可用余额 : 未知" [ref=f2e642]':
                      - generic [ref=f2e643]:
                        - generic [ref=f2e644]: "精确可用余额 :"
                        - generic [ref=f2e645]: 未知
              - generic "未核验原生数值" [ref=f2e646]:
                - strong [ref=f2e648]: 原生数值，币种未核验
                - table [ref=f2e651]:
                  - rowgroup [ref=f2e652]:
                    - row [ref=f2e653]:
                      - 'cell "原生上限数值 : 30.0" [ref=f2e654]':
                        - generic [ref=f2e655]:
                          - generic [ref=f2e656]: "原生上限数值 :"
                          - generic [ref=f2e657]: "30.0"
                    - row [ref=f2e658]:
                      - 'cell "原生已用数值 : 来源未提供" [ref=f2e659]':
                        - generic [ref=f2e660]:
                          - generic [ref=f2e661]: "原生已用数值 :"
                          - generic [ref=f2e662]: 来源未提供
              - group [ref=f2e663]:
                - generic "缺失来源与原因" [ref=f2e664]
        - generic "部门日期统计" [ref=f2e665]:
          - generic [ref=f2e669]:
            - generic [ref=f2e670]: 读取所选部门的单个原生 Tag，包含下级记录，不再相加祖先或子部门。日期采用原生标签，上海日界、币种和上报完整性尚未核验；金额仅供参考，不是当前预算消费、人民币费用或余额。
            - generic [ref=f2e671]:
              - generic [ref=f2e673]:
                - generic "部门统计起始日期" [ref=f2e675]: "部门统计起始日期 :"
                - textbox "部门统计起始日期" [ref=f2e679]: 2026-10-29
              - generic [ref=f2e681]:
                - generic "部门统计结束日期" [ref=f2e683]: "部门统计结束日期 :"
                - textbox "部门统计结束日期" [ref=f2e687]: 2026-11-04
              - button "查询部门日期" [ref=f2e688] [cursor=pointer]
            - generic [ref=f2e690]:
              - button "刷新部门统计" [ref=f2e692] [cursor=pointer]
              - generic [ref=f2e694]: 每 60 秒刷新，页面隐藏时暂停。修改统计日期不改变预算周期。
            - alert [ref=f2e695]:
              - generic [ref=f2e696]:
                - generic [ref=f2e697]: 部门原生统计来源未知
                - generic [ref=f2e698]: 统计范围尚未完成隔离核验，请联系企业管理员。
```

# Test source

```ts
  127 |     expect(denied.errorCode).toBe('IMPACT_BLOCKED');
  128 |   };
  129 |   const reconcileInBrowser = async (id: string, operationId: string) => {
  130 |     await page.goto('/admin/budgets?subjectType=DEPARTMENT&subjectId=' + id + '&operationId=' + operationId);
  131 |     await page.getByRole('button', { name: '只核对原调额结果', exact: true }).click();
  132 |     const dialog = page.getByRole('dialog', { name: '只核对原调额结果', exact: true });
  133 |     await dialog.getByLabel('操作原因', { exact: true }).fill('原生崩溃后明确只读核对，禁止重发');
  134 |     const pending = page.waitForResponse(
  135 |       r =>
  136 |         new URL(r.url()).pathname.endsWith('/operations/' + operationId + '/recover') && r.request().method() === 'POST'
  137 |     );
  138 |     await dialog.getByRole('button', { name: '确认本次动作', exact: true }).click();
  139 |     const response = await pending;
  140 |     expect(response.status()).toBe(202);
  141 |     expect(response.request().postDataJSON().mode).toBe('RECONCILE');
  142 |     await expect(dialog).toHaveCount(0);
  143 |     await unknown(operationId);
  144 |     await page.getByRole('button', { name: '刷新原调额进度', exact: true }).click();
  145 |     await expect(page.getByText('结果不明', { exact: true })).toBeVisible();
  146 |     await expect(page.getByText('额度已更新', { exact: true })).toHaveCount(0);
  147 |     await expect(page.getByRole('button', { name: /重发调额|重试调额|取消尚未发送/ })).toHaveCount(0);
  148 |   };
  149 |   try {
  150 |     for (const flag of [
  151 |       'MANAGEMENT_NATIVE_SESSION_FAULTS',
  152 |       'MANAGEMENT_NATIVE_SESSION_ACCESS',
  153 |       'MANAGEMENT_NATIVE_SESSION_BUDGET',
  154 |       'MANAGEMENT_NATIVE_BUDGET_CYCLE',
  155 |       'MANAGEMENT_NATIVE_CALENDAR'
  156 |     ])
  157 |       expect(process.env[flag]).not.toBe('true');
  158 |     const targets = [await admin.department('CRASH-BEFORE'), await admin.department('CRASH-AFTER')];
  159 |     await provision('ORGANIZATION', '1');
  160 |     await provision(
  161 |       'DEPARTMENT',
  162 |       await deployment.sql('select root_dept_id::text from enterprise_instance where id=1')
  163 |     );
  164 |     for (const target of targets) await provision('DEPARTMENT', target.id);
  165 |     await loginPage(page, 'test.admin');
  166 |     const backendId = await deployment.compose(['ps', '-q', 'backend']);
  167 |     const pgId = await deployment.compose(['ps', '-q', 'native-postgres']);
  168 |     for (const [index, phase] of (['BEFORE_NATIVE', 'AFTER_NATIVE'] as const).entries()) {
  169 |       const target = targets[index];
  170 |       proof.stage = phase;
  171 |       const nativeId = await deployment.sql(
  172 |         "select native_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" + target.id
  173 |       );
  174 |       const before = await facts(nativeId);
  175 |       const preview = await api('POST', path(target.id) + ':preview', {
  176 |         ...contract,
  177 |         expectedVersion: (await control(target.id)).version,
  178 |         action: 'LIMIT',
  179 |         maxBudget: '30'
  180 |       });
  181 |       expect(preview.blockedReasons).toEqual([]);
  182 |       const holdId = await deployment.armBudgetCrash(nativeId, phase);
  183 |       const payload = {
  184 |         ...contract,
  185 |         commandId: randomUUID(),
  186 |         expectedVersion: (await control(target.id)).version,
  187 |         action: 'LIMIT',
  188 |         maxBudget: '30',
  189 |         previewId: preview.previewId,
  190 |         reason: '明确原生进程崩溃预算联验'
  191 |       };
  192 |       const receipt = await api('POST', path(target.id) + ':adjust', payload, 202);
  193 |       const scenario: Record<string, any> = { phase, holdId, receipt, before };
  194 |       proof.scenarios.push(scenario);
  195 |       await expect
  196 |         .poll(async () => (await deployment.budgetCrashEvents()).some(e => e.id === holdId && e.stage === 'HELD'), {
  197 |           timeout: 15_000,
  198 |           intervals: [50, 100, 200]
  199 |         })
  200 |         .toBe(true);
  201 |       const claimed = await intent(receipt.operationId);
  202 |       scenario.claimed = claimed;
  203 |       expect(claimed.sendState).toBe('SEND_CLAIMED');
  204 |       expect(claimed.writeAckPresent).toBe(false);
  205 |       await assertBlocked(target.id);
  206 |       expect(await api('POST', path(target.id) + ':adjust', payload, 202)).toEqual(receipt);
  207 |       scenario.oldProcess = await deployment.killOwnedNative();
  208 |       scenario.operationAfterCrash = (await unknown(receipt.operationId)).state;
  209 |       const whileDown = await facts(nativeId);
  210 |       scenario.whileNativeDown = whileDown;
  211 |       assertCycle(before, whileDown);
  212 |       expect(Number(whileDown.maxBudget)).toBe(phase === 'BEFORE_NATIVE' ? 100 : 30);
  213 |       scenario.newProcess = await deployment.restartOwnedNative();
  214 |       expect(scenario.newProcess.containerId).toBe(scenario.oldProcess.containerId);
  215 |       expect(scenario.newProcess.startedAt).not.toBe(scenario.oldProcess.startedAt);
  216 |       expect(await deployment.compose(['ps', '-q', 'backend'])).toBe(backendId);
  217 |       expect(await deployment.compose(['ps', '-q', 'native-postgres'])).toBe(pgId);
  218 |       await unknown(receipt.operationId);
  219 |       await assertBlocked(target.id);
  220 |       await reconcileInBrowser(target.id, receipt.operationId);
  221 |       const after = await intent(receipt.operationId);
  222 |       scenario.afterReconcile = after;
  223 |       expect(after.sendClaim).toBe(claimed.sendClaim);
  224 |       expect(after.baseline).toEqual(claimed.baseline);
  225 |       expect(after.sendState).toBe('SEND_CLAIMED');
  226 |       expect(after.writeAckPresent).toBe(false);
> 227 |       expect(after.lastCheck).toBe(phase === 'BEFORE_NATIVE' ? 'UNKNOWN' : 'MATCHED');
      |                               ^ Error: expect(received).toBe(expected) // Object.is equality
  228 |       expect((await control(target.id)).writeState).toBe(
  229 |         phase === 'BEFORE_NATIVE' ? 'UNKNOWN' : 'OBSERVED_WITHOUT_ACK'
  230 |       );
  231 |       await assertBlocked(target.id);
  232 |       expect(await api('POST', path(target.id) + ':adjust', payload, 202)).toEqual(receipt);
  233 |       expect(await facts(nativeId)).toEqual(whileDown);
  234 |       const events = await deployment.budgetCrashEvents();
  235 |       expect(events.filter(e => e.nativeId === nativeId && e.stage === 'WRITE_ENTERED')).toHaveLength(1);
  236 |       expect(events.filter(e => e.id === holdId && e.stage === 'NATIVE_COMPLETED')).toHaveLength(
  237 |         phase === 'AFTER_NATIVE' ? 1 : 0
  238 |       );
  239 |       expect(
  240 |         events.some(
  241 |           e => e.stage === 'HOLD_EXPIRED' || e.stage === 'RELEASED_WITHOUT_ACK' || e.stage === 'INFERENCE_ENTERED'
  242 |         )
  243 |       ).toBe(false);
  244 |       scenario.passed = true;
  245 |       console.log('NATIVE_BUDGET_CRASH ' + phase + ' original-claim-unknown-zero-resend');
  246 |     }
  247 |     proof.stage = 'FINAL_READBACK';
  248 |     expect(
  249 |       await deployment.sql(
  250 |         'select count(*) from enterprise_ai_native_budget_intent; select count(*) from enterprise_ai_native_budget_intent where write_ack_at is not null;'
  251 |       )
  252 |     ).toBe('2\n0');
  253 |     expect(
  254 |       await deployment.nativeSql(
  255 |         'select count(*) from "LiteLLM_VerificationToken"; select count(*) from "LiteLLM_SpendLogs";'
  256 |       )
  257 |     ).toBe('0\n0');
  258 |     const legacy = [
  259 |       'enterprise_ai_execution_instance',
  260 |       'enterprise_ai_task',
  261 |       'enterprise_ai_generation',
  262 |       'enterprise_ai_binding',
  263 |       'enterprise_ai_binding_lease',
  264 |       'enterprise_ai_native_credential'
  265 |     ];
  266 |     expect(await deployment.sql(legacy.map(name => 'select count(*) from ' + name + ';').join('\n'))).toBe(
  267 |       '0\n0\n0\n0\n0\n0'
  268 |     );
  269 |     proof.accepted = true;
  270 |     proof.stage = 'PASSED';
  271 |   } finally {
  272 |     proof.nativeEvents = await deployment.budgetCrashEvents();
  273 |     const path = testInfo.outputPath('native-budget-crash-proof.json');
  274 |     await writeFile(path, JSON.stringify(proof, null, 2));
  275 |     await testInfo.attach('native-budget-crash-proof.json', { path, contentType: 'application/json' });
  276 |   }
  277 | });
  278 | 
```
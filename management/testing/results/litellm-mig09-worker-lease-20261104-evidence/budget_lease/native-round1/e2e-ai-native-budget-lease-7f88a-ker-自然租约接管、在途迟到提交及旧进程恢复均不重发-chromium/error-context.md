# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-native-budget-lease.spec.ts >> 两个实际 Java worker 自然租约接管、在途迟到提交及旧进程恢复均不重发
- Location: tests/e2e/ai-native-budget-lease.spec.ts:9:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 0

Call Log:
- Timeout 120000ms exceeded while waiting on the predicate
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
          - button "历史日志" [ref=f1e28]
        - menuitem [ref=f1e33] [cursor=pointer]:
          - button "appstore 模型与 Provider" [ref=f1e35]:
            - generic [ref=f1e36]:
              - img "appstore" [ref=f1e38]
              - generic [ref=f1e41]: 模型与 Provider
        - menuitem [ref=f1e42] [cursor=pointer]:
          - button "原生主体初始化" [ref=f1e44]
        - menuitem [ref=f1e49] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f1e51]
        - menuitem "系统管理" [ref=f1e56] [cursor=pointer]
        - menuitem "系统监控" [ref=f1e62] [cursor=pointer]
        - menuitem "系统工具" [ref=f1e68] [cursor=pointer]
        - menuitem "测试菜单" [ref=f1e74] [cursor=pointer]
        - menuitem [ref=f1e80] [cursor=pointer]:
          - button "AI会话" [ref=f1e82]
        - menuitem [ref=f1e87] [cursor=pointer]:
          - button "PLUS官网" [ref=f1e89]
      - generic [ref=f1e94] [cursor=pointer]
  - generic [ref=f1e97]:
    - banner [ref=f1e98]
    - banner [ref=f1e99]:
      - generic [ref=f1e100]:
        - generic [ref=f1e102]:
          - img "logo" [ref=f1e103]
          - generic [ref=f1e104]: DasWork
        - generic [ref=f1e108]:
          - button "搜索菜单" [ref=f1e110] [cursor=pointer]:
            - img "search" [ref=f1e112]
          - button [ref=f1e117] [cursor=pointer]:
            - img "bell" [ref=f1e119]
          - button "查询操作" [ref=f1e123] [cursor=pointer]
          - button "Gitee" [ref=f1e126] [cursor=pointer]:
            - img "github" [ref=f1e128]
          - button "文档" [ref=f1e132] [cursor=pointer]:
            - img "question-circle" [ref=f1e134]
          - button "全屏" [ref=f1e139] [cursor=pointer]:
            - img "fullscreen" [ref=f1e141]
          - button "语言" [ref=f1e145] [cursor=pointer]:
            - img "global" [ref=f1e147]
          - button "布局大小" [ref=f1e151] [cursor=pointer]:
            - img "column-height" [ref=f1e153]
          - button "布局设置" [ref=f1e157] [cursor=pointer]:
            - img "setting" [ref=f1e159]
          - generic [ref=f1e162] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f1e167]:
      - generic [ref=f1e168]:
        - generic [ref=f1e169]:
          - button "首页" [ref=f1e170] [cursor=pointer]
          - button "appstore 当前预算 close" [ref=f1e174] [cursor=pointer]:
            - img "appstore" [ref=f1e176]
            - generic [ref=f1e179]: 当前预算
            - img "close" [ref=f1e180]
        - button [ref=f1e183] [cursor=pointer]:
          - img "down" [ref=f1e185]
        - button "reload 刷新" [ref=f1e188] [cursor=pointer]:
          - img "reload" [ref=f1e190]
          - generic [ref=f1e193]: 刷新
      - main [ref=f1e195]:
        - heading "当前预算" [level=3] [ref=f1e196]
        - generic [ref=f1e197]: 查看当前业务对象适用的企业、全部祖先部门、直接部门及员工限制。仅显示当前原生来源。
        - generic [ref=f1e199]:
          - generic [ref=f1e200]:
            - generic [ref=f1e202]:
              - generic "业务对象类型" [ref=f1e204]
              - radiogroup [ref=f1e208]:
                - generic [ref=f1e209] [cursor=pointer]:
                  - radio "企业" [ref=f1e211]
                  - generic [ref=f1e212]: 企业
                - generic [ref=f1e213] [cursor=pointer]:
                  - radio "部门" [checked] [ref=f1e215]
                  - generic [ref=f1e216]: 部门
                - generic [ref=f1e217] [cursor=pointer]:
                  - radio "员工" [ref=f1e219]
                  - generic [ref=f1e220]: 员工
            - generic [ref=f1e222]:
              - generic "可见部门" [ref=f1e224]
              - generic [ref=f1e228]:
                - generic "LEASE-BEFORE · LEASE-BEFORE" [ref=f1e229]:
                  - text: LEASE-BEFORE · LEASE-BEFORE
                  - combobox "可见部门" [ref=f1e230]
                - img "down" [ref=f1e232]
                - button "Clear" [ref=f1e235] [cursor=pointer]:
                  - img "close-circle" [ref=f1e236]
          - generic [ref=f1e239]:
            - button "刷新来源" [ref=f1e241] [cursor=pointer]
            - generic [ref=f1e243]: 前台每 60 秒读取，页面隐藏时暂停。
        - generic [ref=f1e244]:
          - generic [ref=f1e246]:
            - generic [ref=f1e247]: 当前对象调额
            - button "刷新调额状态" [ref=f1e249] [cursor=pointer]
          - generic [ref=f1e251]:
            - table [ref=f1e254]:
              - rowgroup [ref=f1e255]:
                - row [ref=f1e256]:
                  - 'cell "调额写入核验 : 本地回读匹配，原写入回执缺失" [ref=f1e257]':
                    - generic [ref=f1e258]:
                      - generic [ref=f1e259]: "调额写入核验 :"
                      - generic [ref=f1e260]: 本地回读匹配，原写入回执缺失
                  - 'cell "调额核验时间 : 2026-11-03T19:49:17.109356Z" [ref=f1e261]':
                    - generic [ref=f1e262]:
                      - generic [ref=f1e263]: "调额核验时间 :"
                      - generic [ref=f1e264]: 2026-11-03T19:49:17.109356Z
            - generic [ref=f1e265]:
              - button "调整额度" [ref=f1e267] [cursor=pointer]
              - button "查看原调额进度" [ref=f1e270] [cursor=pointer]
        - generic [ref=f1e272]:
          - generic [ref=f1e274]:
            - generic [ref=f1e275]: 原调额操作进度
            - generic [ref=f1e277]:
              - button "刷新原调额进度" [active] [ref=f1e279] [cursor=pointer]
              - button "停止查看进度" [ref=f1e282] [cursor=pointer]
          - generic [ref=f1e284]:
            - alert [ref=f1e285]:
              - generic [ref=f1e286]:
                - generic [ref=f1e287]: 进度查询不会提交调额
                - generic [ref=f1e288]: 结果不明时只核对原结果，不重发调额。
            - table [ref=f1e291]:
              - rowgroup [ref=f1e292]:
                - row [ref=f1e293]:
                  - 'cell "原调额操作 : 29579aa9-2ad1-442d-85b7-4de2686765b6 复制" [ref=f1e294]':
                    - generic [ref=f1e295]:
                      - generic [ref=f1e296]: "原调额操作 :"
                      - generic [ref=f1e298]:
                        - text: 29579aa9-2ad1-442d-85b7-4de2686765b6
                        - button "复制" [ref=f1e300] [cursor=pointer]:
                          - img "copy" [ref=f1e301]
                  - 'cell "原提交编号 : 45109ab5-b6c7-4903-a320-a5ebfd18c935 复制" [ref=f1e304]':
                    - generic [ref=f1e305]:
                      - generic [ref=f1e306]: "原提交编号 :"
                      - generic [ref=f1e308]:
                        - text: 45109ab5-b6c7-4903-a320-a5ebfd18c935
                        - button "复制" [ref=f1e310] [cursor=pointer]:
                          - img "copy" [ref=f1e311]
                - row [ref=f1e314]:
                  - 'cell "操作状态 : 结果不明" [ref=f1e315]':
                    - generic [ref=f1e316]:
                      - generic [ref=f1e317]: "操作状态 :"
                      - generic [ref=f1e318]: 结果不明
                  - 'cell "当前步骤 : VERIFYING_NATIVE" [ref=f1e319]':
                    - generic [ref=f1e320]:
                      - generic [ref=f1e321]: "当前步骤 :"
                      - generic [ref=f1e322]: VERIFYING_NATIVE
                - row [ref=f1e323]:
                  - 'cell "操作版本 : 7" [ref=f1e324]':
                    - generic [ref=f1e325]:
                      - generic [ref=f1e326]: "操作版本 :"
                      - generic [ref=f1e327]: "7"
                  - 'cell "读取记录时间 : 2026-11-03T19:49:17.673236Z" [ref=f1e328]':
                    - generic [ref=f1e329]:
                      - generic [ref=f1e330]: "读取记录时间 :"
                      - generic [ref=f1e331]: 2026-11-03T19:49:17.673236Z
            - alert [ref=f1e332]:
              - generic [ref=f1e333]:
                - generic [ref=f1e334]: 操作需要核对，请查看恢复动作和接入状态
                - generic [ref=f1e335]: NATIVE_BUDGET_WRITE_UNCONFIRMED
            - button "只核对原调额结果" [ref=f1e338] [cursor=pointer]
        - region "逐层预算" [ref=f1e340]:
          - generic [ref=f1e341]:
            - generic [ref=f1e342]: 当前预算来源
            - generic [ref=f1e345]:
              - table [ref=f1e348]:
                - rowgroup [ref=f1e349]:
                  - row [ref=f1e350]:
                    - 'cell "来源 : LiteLLM 原生管理接口" [ref=f1e351]':
                      - generic [ref=f1e352]:
                        - generic [ref=f1e353]: "来源 :"
                        - generic [ref=f1e354]: LiteLLM 原生管理接口
                    - 'cell "读取时间 : 2026-11-03T19:51:20.285903374Z" [ref=f1e355]':
                      - generic [ref=f1e356]:
                        - generic [ref=f1e357]: "读取时间 :"
                        - generic [ref=f1e358]: 2026-11-03T19:51:20.285903374Z
                  - row [ref=f1e359]:
                    - 'cell "数据状态 : 部分来源已读取" [ref=f1e360]':
                      - generic [ref=f1e361]:
                        - generic [ref=f1e362]: "数据状态 :"
                        - generic [ref=f1e363]: 部分来源已读取
                    - 'cell "采集水位 : 未知" [ref=f1e364]':
                      - generic [ref=f1e365]:
                        - generic [ref=f1e366]: "采集水位 :"
                        - generic [ref=f1e367]: 未知
                  - row [ref=f1e368]:
                    - 'cell "数据完整性 : 未确认" [ref=f1e369]':
                      - generic [ref=f1e370]:
                        - generic [ref=f1e371]: "数据完整性 :"
                        - generic [ref=f1e372]: 未确认
                    - 'cell "已读取原生来源的层数 : 3 / 3" [ref=f1e373]':
                      - generic [ref=f1e374]:
                        - generic [ref=f1e375]: "已读取原生来源的层数 :"
                        - generic [ref=f1e376]: 3 / 3
                  - row [ref=f1e377]:
                    - 'cell "阻断来源 : 未接入，无法确认" [ref=f1e378]':
                      - generic [ref=f1e379]:
                        - generic [ref=f1e380]: "阻断来源 :"
                        - generic [ref=f1e381]: 未接入，无法确认
                    - 'cell "在途占用 : 未知" [ref=f1e382]':
                      - generic [ref=f1e383]:
                        - generic [ref=f1e384]: "在途占用 :"
                        - generic [ref=f1e385]: 未知
                  - row [ref=f1e386]:
                    - 'cell "精确可用余额 : 未知" [ref=f1e387]':
                      - generic [ref=f1e388]:
                        - generic [ref=f1e389]: "精确可用余额 :"
                        - generic [ref=f1e390]: 未知
              - generic [ref=f1e391]: 逐层限制共同适用；各层金额不能相加，也不能据此推算精确可用余额。当前展示只读来源，不代表执行 Key 已获准使用。
          - generic [ref=f1e392]:
            - generic [ref=f1e396]:
              - generic [ref=f1e397]: 测试企业
              - generic [ref=f1e398]: 企业
            - generic [ref=f1e400]:
              - table [ref=f1e403]:
                - rowgroup [ref=f1e404]:
                  - row [ref=f1e405]:
                    - 'cell "上限 : 已设置上限，币种未核验" [ref=f1e406]':
                      - generic [ref=f1e407]:
                        - generic [ref=f1e408]: "上限 :"
                        - generic [ref=f1e409]: 已设置上限，币种未核验
                    - 'cell "原生绑定 : 已读取原生来源" [ref=f1e410]':
                      - generic [ref=f1e411]:
                        - generic [ref=f1e412]: "原生绑定 :"
                        - generic [ref=f1e413]: 已读取原生来源
                  - row [ref=f1e414]:
                    - 'cell "已用金额 : 未知" [ref=f1e415]':
                      - generic [ref=f1e416]:
                        - generic [ref=f1e417]: "已用金额 :"
                        - generic [ref=f1e418]: 未知
                    - 'cell "消费来源 : 企业原生计数器" [ref=f1e419]':
                      - generic [ref=f1e420]:
                        - generic [ref=f1e421]: "消费来源 :"
                        - generic [ref=f1e422]: 企业原生计数器
                  - row [ref=f1e423]:
                    - 'cell "来源核验 : 部分来源已读取" [ref=f1e424]':
                      - generic [ref=f1e425]:
                        - generic [ref=f1e426]: "来源核验 :"
                        - generic [ref=f1e427]: 部分来源已读取
                    - 'cell "本层读取时间 : 2026-11-03T19:51:20.061593611Z" [ref=f1e428]':
                      - generic [ref=f1e429]:
                        - generic [ref=f1e430]: "本层读取时间 :"
                        - generic [ref=f1e431]: 2026-11-03T19:51:20.061593611Z
                  - row [ref=f1e432]:
                    - 'cell "周期开始 : 未知" [ref=f1e433]':
                      - generic [ref=f1e434]:
                        - generic [ref=f1e435]: "周期开始 :"
                        - generic [ref=f1e436]: 未知
                    - 'cell "原生重置时间 : 2026-11-30T16:00:00Z" [ref=f1e437]':
                      - generic [ref=f1e438]:
                        - generic [ref=f1e439]: "原生重置时间 :"
                        - generic [ref=f1e440]: 2026-11-30T16:00:00Z
                  - row [ref=f1e441]:
                    - 'cell "周期时区 : Asia/Shanghai" [ref=f1e442]':
                      - generic [ref=f1e443]:
                        - generic [ref=f1e444]: "周期时区 :"
                        - generic [ref=f1e445]: Asia/Shanghai
                    - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f1e446]':
                      - generic [ref=f1e447]:
                        - generic [ref=f1e448]: "周期核验 :"
                        - generic [ref=f1e449]: 仅重置边界匹配，完整周期未核验
                  - row [ref=f1e450]:
                    - 'cell "写入同步 : 未核验" [ref=f1e451]':
                      - generic [ref=f1e452]:
                        - generic [ref=f1e453]: "写入同步 :"
                        - generic [ref=f1e454]: 未核验
                    - 'cell "在途占用 : 未知" [ref=f1e455]':
                      - generic [ref=f1e456]:
                        - generic [ref=f1e457]: "在途占用 :"
                        - generic [ref=f1e458]: 未知
                  - row [ref=f1e459]:
                    - 'cell "精确可用余额 : 未知" [ref=f1e460]':
                      - generic [ref=f1e461]:
                        - generic [ref=f1e462]: "精确可用余额 :"
                        - generic [ref=f1e463]: 未知
              - generic "未核验原生数值" [ref=f1e464]:
                - strong [ref=f1e466]: 原生数值，币种未核验
                - table [ref=f1e469]:
                  - rowgroup [ref=f1e470]:
                    - row [ref=f1e471]:
                      - 'cell "原生上限数值 : 100.0" [ref=f1e472]':
                        - generic [ref=f1e473]:
                          - generic [ref=f1e474]: "原生上限数值 :"
                          - generic [ref=f1e475]: "100.0"
                    - row [ref=f1e476]:
                      - 'cell "原生已用数值 : 0.0" [ref=f1e477]':
                        - generic [ref=f1e478]:
                          - generic [ref=f1e479]: "原生已用数值 :"
                          - generic [ref=f1e480]: "0.0"
              - group [ref=f1e481]:
                - generic "缺失来源与原因" [ref=f1e482]
          - generic [ref=f1e483]:
            - generic [ref=f1e487]:
              - generic [ref=f1e488]: 测试企业
              - generic [ref=f1e489]: 祖先部门
            - generic [ref=f1e491]:
              - table [ref=f1e494]:
                - rowgroup [ref=f1e495]:
                  - row [ref=f1e496]:
                    - 'cell "上限 : 已设置上限，币种未核验" [ref=f1e497]':
                      - generic [ref=f1e498]:
                        - generic [ref=f1e499]: "上限 :"
                        - generic [ref=f1e500]: 已设置上限，币种未核验
                    - 'cell "原生绑定 : 已读取原生来源" [ref=f1e501]':
                      - generic [ref=f1e502]:
                        - generic [ref=f1e503]: "原生绑定 :"
                        - generic [ref=f1e504]: 已读取原生来源
                  - row [ref=f1e505]:
                    - 'cell "已用金额 : 未知" [ref=f1e506]':
                      - generic [ref=f1e507]:
                        - generic [ref=f1e508]: "已用金额 :"
                        - generic [ref=f1e509]: 未知
                    - 'cell "消费来源 : 来源未提供" [ref=f1e510]':
                      - generic [ref=f1e511]:
                        - generic [ref=f1e512]: "消费来源 :"
                        - generic [ref=f1e513]: 来源未提供
                  - row [ref=f1e514]:
                    - 'cell "来源核验 : 部分来源已读取" [ref=f1e515]':
                      - generic [ref=f1e516]:
                        - generic [ref=f1e517]: "来源核验 :"
                        - generic [ref=f1e518]: 部分来源已读取
                    - 'cell "本层读取时间 : 2026-11-03T19:51:20.125448224Z" [ref=f1e519]':
                      - generic [ref=f1e520]:
                        - generic [ref=f1e521]: "本层读取时间 :"
                        - generic [ref=f1e522]: 2026-11-03T19:51:20.125448224Z
                  - row [ref=f1e523]:
                    - 'cell "周期开始 : 未知" [ref=f1e524]':
                      - generic [ref=f1e525]:
                        - generic [ref=f1e526]: "周期开始 :"
                        - generic [ref=f1e527]: 未知
                    - 'cell "原生重置时间 : 2026-11-30T16:00:00Z" [ref=f1e528]':
                      - generic [ref=f1e529]:
                        - generic [ref=f1e530]: "原生重置时间 :"
                        - generic [ref=f1e531]: 2026-11-30T16:00:00Z
                  - row [ref=f1e532]:
                    - 'cell "周期时区 : Asia/Shanghai" [ref=f1e533]':
                      - generic [ref=f1e534]:
                        - generic [ref=f1e535]: "周期时区 :"
                        - generic [ref=f1e536]: Asia/Shanghai
                    - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f1e537]':
                      - generic [ref=f1e538]:
                        - generic [ref=f1e539]: "周期核验 :"
                        - generic [ref=f1e540]: 仅重置边界匹配，完整周期未核验
                  - row [ref=f1e541]:
                    - 'cell "写入同步 : 未核验" [ref=f1e542]':
                      - generic [ref=f1e543]:
                        - generic [ref=f1e544]: "写入同步 :"
                        - generic [ref=f1e545]: 未核验
                    - 'cell "在途占用 : 未知" [ref=f1e546]':
                      - generic [ref=f1e547]:
                        - generic [ref=f1e548]: "在途占用 :"
                        - generic [ref=f1e549]: 未知
                  - row [ref=f1e550]:
                    - 'cell "精确可用余额 : 未知" [ref=f1e551]':
                      - generic [ref=f1e552]:
                        - generic [ref=f1e553]: "精确可用余额 :"
                        - generic [ref=f1e554]: 未知
              - generic "未核验原生数值" [ref=f1e555]:
                - strong [ref=f1e557]: 原生数值，币种未核验
                - table [ref=f1e560]:
                  - rowgroup [ref=f1e561]:
                    - row [ref=f1e562]:
                      - 'cell "原生上限数值 : 100.0" [ref=f1e563]':
                        - generic [ref=f1e564]:
                          - generic [ref=f1e565]: "原生上限数值 :"
                          - generic [ref=f1e566]: "100.0"
                    - row [ref=f1e567]:
                      - 'cell "原生已用数值 : 来源未提供" [ref=f1e568]':
                        - generic [ref=f1e569]:
                          - generic [ref=f1e570]: "原生已用数值 :"
                          - generic [ref=f1e571]: 来源未提供
              - group [ref=f1e572]:
                - generic "缺失来源与原因" [ref=f1e573]
          - generic [ref=f1e574]:
            - generic [ref=f1e578]:
              - generic [ref=f1e579]: LEASE-BEFORE
              - generic [ref=f1e580]: 直接部门
            - generic [ref=f1e582]:
              - table [ref=f1e585]:
                - rowgroup [ref=f1e586]:
                  - row [ref=f1e587]:
                    - 'cell "上限 : 已设置上限，币种未核验" [ref=f1e588]':
                      - generic [ref=f1e589]:
                        - generic [ref=f1e590]: "上限 :"
                        - generic [ref=f1e591]: 已设置上限，币种未核验
                    - 'cell "原生绑定 : 已读取原生来源" [ref=f1e592]':
                      - generic [ref=f1e593]:
                        - generic [ref=f1e594]: "原生绑定 :"
                        - generic [ref=f1e595]: 已读取原生来源
                  - row [ref=f1e596]:
                    - 'cell "已用金额 : 未知" [ref=f1e597]':
                      - generic [ref=f1e598]:
                        - generic [ref=f1e599]: "已用金额 :"
                        - generic [ref=f1e600]: 未知
                    - 'cell "消费来源 : 来源未提供" [ref=f1e601]':
                      - generic [ref=f1e602]:
                        - generic [ref=f1e603]: "消费来源 :"
                        - generic [ref=f1e604]: 来源未提供
                  - row [ref=f1e605]:
                    - 'cell "来源核验 : 部分来源已读取" [ref=f1e606]':
                      - generic [ref=f1e607]:
                        - generic [ref=f1e608]: "来源核验 :"
                        - generic [ref=f1e609]: 部分来源已读取
                    - 'cell "本层读取时间 : 2026-11-03T19:51:20.191268989Z" [ref=f1e610]':
                      - generic [ref=f1e611]:
                        - generic [ref=f1e612]: "本层读取时间 :"
                        - generic [ref=f1e613]: 2026-11-03T19:51:20.191268989Z
                  - row [ref=f1e614]:
                    - 'cell "周期开始 : 未知" [ref=f1e615]':
                      - generic [ref=f1e616]:
                        - generic [ref=f1e617]: "周期开始 :"
                        - generic [ref=f1e618]: 未知
                    - 'cell "原生重置时间 : 2026-11-30T16:00:00Z" [ref=f1e619]':
                      - generic [ref=f1e620]:
                        - generic [ref=f1e621]: "原生重置时间 :"
                        - generic [ref=f1e622]: 2026-11-30T16:00:00Z
                  - row [ref=f1e623]:
                    - 'cell "周期时区 : Asia/Shanghai" [ref=f1e624]':
                      - generic [ref=f1e625]:
                        - generic [ref=f1e626]: "周期时区 :"
                        - generic [ref=f1e627]: Asia/Shanghai
                    - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f1e628]':
                      - generic [ref=f1e629]:
                        - generic [ref=f1e630]: "周期核验 :"
                        - generic [ref=f1e631]: 仅重置边界匹配，完整周期未核验
                  - row [ref=f1e632]:
                    - 'cell "写入同步 : 本地回读匹配，原写入回执缺失" [ref=f1e633]':
                      - generic [ref=f1e634]:
                        - generic [ref=f1e635]: "写入同步 :"
                        - generic [ref=f1e636]: 本地回读匹配，原写入回执缺失
                    - 'cell "在途占用 : 未知" [ref=f1e637]':
                      - generic [ref=f1e638]:
                        - generic [ref=f1e639]: "在途占用 :"
                        - generic [ref=f1e640]: 未知
                  - row [ref=f1e641]:
                    - 'cell "精确可用余额 : 未知" [ref=f1e642]':
                      - generic [ref=f1e643]:
                        - generic [ref=f1e644]: "精确可用余额 :"
                        - generic [ref=f1e645]: 未知
              - generic "未核验原生数值" [ref=f1e646]:
                - strong [ref=f1e648]: 原生数值，币种未核验
                - table [ref=f1e651]:
                  - rowgroup [ref=f1e652]:
                    - row [ref=f1e653]:
                      - 'cell "原生上限数值 : 30.0" [ref=f1e654]':
                        - generic [ref=f1e655]:
                          - generic [ref=f1e656]: "原生上限数值 :"
                          - generic [ref=f1e657]: "30.0"
                    - row [ref=f1e658]:
                      - 'cell "原生已用数值 : 来源未提供" [ref=f1e659]':
                        - generic [ref=f1e660]:
                          - generic [ref=f1e661]: "原生已用数值 :"
                          - generic [ref=f1e662]: 来源未提供
              - group [ref=f1e663]:
                - generic "缺失来源与原因" [ref=f1e664]
        - generic "部门日期统计" [ref=f1e665]:
          - generic [ref=f1e669]:
            - generic [ref=f1e670]: 读取所选部门的单个原生 Tag，包含下级记录，不再相加祖先或子部门。日期采用原生标签，上海日界、币种和上报完整性尚未核验；金额仅供参考，不是当前预算消费、人民币费用或余额。
            - generic [ref=f1e671]:
              - generic [ref=f1e673]:
                - generic "部门统计起始日期" [ref=f1e675]: "部门统计起始日期 :"
                - textbox "部门统计起始日期" [ref=f1e679]: 2026-10-29
              - generic [ref=f1e681]:
                - generic "部门统计结束日期" [ref=f1e683]: "部门统计结束日期 :"
                - textbox "部门统计结束日期" [ref=f1e687]: 2026-11-04
              - button "查询部门日期" [ref=f1e688] [cursor=pointer]
            - generic [ref=f1e690]:
              - button "刷新部门统计" [ref=f1e692] [cursor=pointer]
              - generic [ref=f1e694]: 每 60 秒刷新，页面隐藏时暂停。修改统计日期不改变预算周期。
            - alert [ref=f1e695]:
              - generic [ref=f1e696]:
                - generic [ref=f1e697]: 部门原生统计来源未知
                - generic [ref=f1e698]: 统计范围尚未完成隔离核验，请联系企业管理员。
```

# Test source

```ts
  1   | import { createHash, randomUUID } from 'node:crypto';
  2   | import { readFile, writeFile } from 'node:fs/promises';
  3   | import { join } from 'node:path';
  4   | import { test as base, expect } from './enterprise.js';
  5   | import { NativeSessionDeployment } from './native-session.js';
  6   | 
  7   | type JavaService = 'backend' | 'backend-peer';
  8   | const digest = (value: string) => createHash('sha256').update(value).digest('hex');
  9   | 
  10  | export class NativeBudgetLeaseDeployment extends NativeSessionDeployment {
  11  |   override compose(args: string[], input?: string, timeout?: number) {
  12  |     return super.compose(['-f', 'testing/compose.native-budget-lease.yml', ...args], input, timeout);
  13  |   }
  14  |   private leaseFile(name: string) {
  15  |     if (
  16  |       !this.tlsRoot ||
  17  |       process.env.MANAGEMENT_NATIVE_BUDGET_LEASE !== 'true' ||
  18  |       process.env.MANAGEMENT_NATIVE_BUDGET_RECOVERY !== 'true'
  19  |     )
  20  |       throw new Error('Explicit owned budget worker lease fixture required');
  21  |     return join(this.tlsRoot, 'session-faults', name);
  22  |   }
  23  |   async armLease(nativeId: string, phase: 'BEFORE_COMMIT' | 'AFTER_COMMIT') {
  24  |     if (!/^[A-Za-z0-9_-]{1,128}$/.test(nativeId)) throw new Error('Invalid owned native budget subject');
  25  |     const id = randomUUID();
  26  |     await writeFile(this.leaseFile('budget-lease-plan.json'), JSON.stringify({ id, nativeId, phase }), { mode: 0o600 });
  27  |     return id;
  28  |   }
  29  |   async releaseLease(id: string) {
  30  |     if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid owned lease barrier');
  31  |     await writeFile(this.leaseFile(id + '-release'), '', { mode: 0o600 });
  32  |   }
  33  |   async leaseEvents(): Promise<Record<string, any>[]> {
  34  |     const raw = await readFile(this.leaseFile('budget-lease-events.jsonl'), 'utf8').catch(
  35  |       (error: NodeJS.ErrnoException) => {
  36  |         if (error.code === 'ENOENT') return '';
  37  |         throw error;
  38  |       }
  39  |     );
  40  |     return raw.trim()
  41  |       ? raw
  42  |           .trim()
  43  |           .split('\n')
  44  |           .map(line => JSON.parse(line))
  45  |       : [];
  46  |   }
  47  |   async javaContainer(service: JavaService) {
  48  |     const id = await this.compose(['ps', '-a', '-q', service]);
  49  |     if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Exact owned Java container required');
  50  |     expect(await this.docker(['inspect', '--format', '{{index .Config.Labels "com.daswork.test-run"}}', id])).toBe(
  51  |       process.env.MANAGEMENT_TEST_RUN_ID
  52  |     );
  53  |     expect(
  54  |       await this.docker(['inspect', '--format', '{{index .Config.Labels "com.docker.compose.service"}}', id])
  55  |     ).toBe(service);
  56  |     return id;
  57  |   }
  58  |   async javaState(service: JavaService) {
  59  |     const id = await this.javaContainer(service);
  60  |     const value = JSON.parse(await this.docker(['inspect', '--format', '{{json .State}}', id]));
  61  |     return {
  62  |       containerId: id,
  63  |       running: value.Running as boolean,
  64  |       paused: value.Paused as boolean,
  65  |       pid: value.Pid as number,
  66  |       startedAt: value.StartedAt as string
  67  |     };
  68  |   }
  69  |   async pauseJava(service: JavaService) {
  70  |     const before = await this.javaState(service);
  71  |     expect(before.running && !before.paused).toBe(true);
  72  |     await this.docker(['pause', before.containerId]);
  73  |     expect((await this.javaState(service)).paused).toBe(true);
  74  |     return before;
  75  |   }
  76  |   async resumeJava(service: JavaService) {
  77  |     const before = await this.javaState(service);
  78  |     expect(before.paused).toBe(true);
  79  |     await this.docker(['unpause', before.containerId]);
  80  |     expect((await this.javaState(service)).paused).toBe(false);
  81  |   }
  82  |   async killOriginal() {
  83  |     const before = await this.javaState('backend');
  84  |     expect(before.running && !before.paused).toBe(true);
  85  |     await this.docker(['kill', '--signal', 'SIGKILL', before.containerId]);
  86  |     expect((await this.javaState('backend')).running).toBe(false);
  87  |     return before;
  88  |   }
  89  |   private async waitJava(url: string) {
  90  |     await expect
  91  |       .poll(
  92  |         async () => {
  93  |           try {
  94  |             return (await fetch(url + '/enterprise/setup/status', { signal: AbortSignal.timeout(3000) })).status;
  95  |           } catch {
  96  |             return 0;
  97  |           }
  98  |         },
  99  |         { timeout: 120_000 }
  100 |       )
> 101 |       .toBe(200);
      |        ^ Error: expect(received).toBe(expected) // Object.is equality
  102 |   }
  103 |   async startOriginal() {
  104 |     const before = await this.javaState('backend');
  105 |     expect(before.running).toBe(false);
  106 |     await this.docker(['start', before.containerId]);
  107 |     await this.waitJava(this.backendURL);
  108 |     return this.javaState('backend');
  109 |   }
  110 |   async startPeer() {
  111 |     await this.compose(['up', '--detach', '--build', '--no-deps', 'backend-peer'], undefined, 240_000);
  112 |     const peerURL = 'http://' + (await this.compose(['port', 'backend-peer', '8080']));
  113 |     await this.waitJava(peerURL);
  114 |     const original = await this.javaContainer('backend');
  115 |     const peer = await this.javaContainer('backend-peer');
  116 |     expect(peer).not.toBe(original);
  117 |     const jar = async (id: string) => (await this.docker(['exec', id, 'sha256sum', '/app/app.jar'])).split(/\s/)[0];
  118 |     const envHash = async (id: string) =>
  119 |       digest(
  120 |         JSON.stringify(
  121 |           (JSON.parse(await this.docker(['inspect', '--format', '{{json .Config.Env}}', id])) as string[]).sort()
  122 |         )
  123 |       );
  124 |     const jarSha256 = await jar(original);
  125 |     expect(await jar(peer)).toBe(jarSha256);
  126 |     const environmentSha256 = await envHash(original);
  127 |     expect(await envHash(peer)).toBe(environmentSha256);
  128 |     return {
  129 |       original: await this.javaState('backend'),
  130 |       peer: await this.javaState('backend-peer'),
  131 |       jarSha256,
  132 |       environmentSha256
  133 |     };
  134 |   }
  135 |   async routeTo(service: JavaService) {
  136 |     await this.javaContainer(service);
  137 |     const config = await readFile(new URL('../../nginx.conf', import.meta.url), 'utf8');
  138 |     expect(config.split('proxy_pass http://backend:8080/;')).toHaveLength(2);
  139 |     await this.compose(
  140 |       ['exec', '-T', 'frontend', 'sh', '-c', 'cat > /etc/nginx/conf.d/default.conf'],
  141 |       config.replace('proxy_pass http://backend:8080/;', 'proxy_pass http://' + service + ':8080/;')
  142 |     );
  143 |     await this.compose(['exec', '-T', 'frontend', 'nginx', '-t']);
  144 |     await this.compose(['exec', '-T', 'frontend', 'nginx', '-s', 'reload']);
  145 |     await this.waitReady();
  146 |   }
  147 |   override async stop() {
  148 |     if (!this.baseURL) return super.stop();
  149 |     try {
  150 |       for (const service of ['backend', 'backend-peer'] as const) {
  151 |         const id = await this.compose(['ps', '-a', '-q', service]);
  152 |         if (id && JSON.parse(await this.docker(['inspect', '--format', '{{json .State.Paused}}', id])))
  153 |           await this.resumeJava(service);
  154 |       }
  155 |     } finally {
  156 |       await super.stop();
  157 |     }
  158 |   }
  159 | }
  160 | 
  161 | export const test = base.extend<{}, { deployment: NativeBudgetLeaseDeployment }>({
  162 |   deployment: [
  163 |     // oxlint-disable-next-line no-empty-pattern
  164 |     async ({}, use) => {
  165 |       const deployment = new NativeBudgetLeaseDeployment();
  166 |       try {
  167 |         await deployment.start();
  168 |         await use(deployment);
  169 |       } finally {
  170 |         await deployment.stop();
  171 |       }
  172 |     },
  173 |     { scope: 'worker', timeout: 480_000 }
  174 |   ]
  175 | });
  176 | export { expect };
  177 | 
```
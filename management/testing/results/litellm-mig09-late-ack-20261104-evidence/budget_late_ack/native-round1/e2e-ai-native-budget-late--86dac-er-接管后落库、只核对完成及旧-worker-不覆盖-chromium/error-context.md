# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-native-budget-late-ack.spec.ts >> 真实成功回执在双 Java worker 接管后落库、只核对完成及旧 worker 不覆盖
- Location: tests/e2e/ai-native-budget-late-ack.spec.ts:10:1

# Error details

```
Error: Timeout 45000ms exceeded while waiting on the predicate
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
                - generic "LATE-ACK · LATE-ACK" [ref=f1e229]:
                  - text: LATE-ACK · LATE-ACK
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
                  - 'cell "调额核验时间 : 2026-11-03T20:19:08.269949Z" [ref=f1e261]':
                    - generic [ref=f1e262]:
                      - generic [ref=f1e263]: "调额核验时间 :"
                      - generic [ref=f1e264]: 2026-11-03T20:19:08.269949Z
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
            - alert [ref=f1e289]:
              - generic [ref=f1e290]:
                - generic [ref=f1e291]: 原操作读取失败，当前进度未确认
                - generic [ref=f1e292]: 响应超时，操作结果待确认
            - table [ref=f1e295]:
              - rowgroup [ref=f1e296]:
                - row [ref=f1e297]:
                  - 'cell "原调额操作 : d2a0c0d2-739f-46d5-bbbe-6bf4d1abf62c 复制" [ref=f1e298]':
                    - generic [ref=f1e299]:
                      - generic [ref=f1e300]: "原调额操作 :"
                      - generic [ref=f1e302]:
                        - text: d2a0c0d2-739f-46d5-bbbe-6bf4d1abf62c
                        - button "复制" [ref=f1e304] [cursor=pointer]:
                          - img "copy" [ref=f1e305]
                  - 'cell "原提交编号 : 8a205f8e-d370-4db7-bae4-878c523d68ea 复制" [ref=f1e308]':
                    - generic [ref=f1e309]:
                      - generic [ref=f1e310]: "原提交编号 :"
                      - generic [ref=f1e312]:
                        - text: 8a205f8e-d370-4db7-bae4-878c523d68ea
                        - button "复制" [ref=f1e314] [cursor=pointer]:
                          - img "copy" [ref=f1e315]
                - row [ref=f1e318]:
                  - 'cell "操作状态 : 结果不明" [ref=f1e319]':
                    - generic [ref=f1e320]:
                      - generic [ref=f1e321]: "操作状态 :"
                      - generic [ref=f1e322]: 结果不明
                  - 'cell "当前步骤 : VERIFYING_NATIVE" [ref=f1e323]':
                    - generic [ref=f1e324]:
                      - generic [ref=f1e325]: "当前步骤 :"
                      - generic [ref=f1e326]: VERIFYING_NATIVE
                - row [ref=f1e327]:
                  - 'cell "操作版本 : 7" [ref=f1e328]':
                    - generic [ref=f1e329]:
                      - generic [ref=f1e330]: "操作版本 :"
                      - generic [ref=f1e331]: "7"
                  - 'cell "读取记录时间 : 2026-11-03T20:19:08.275518Z" [ref=f1e332]':
                    - generic [ref=f1e333]:
                      - generic [ref=f1e334]: "读取记录时间 :"
                      - generic [ref=f1e335]: 2026-11-03T20:19:08.275518Z
            - alert [ref=f1e336]:
              - generic [ref=f1e337]:
                - generic [ref=f1e338]: 操作需要核对，请查看恢复动作和接入状态
                - generic [ref=f1e339]: NATIVE_BUDGET_WRITE_UNCONFIRMED
            - button "只核对原调额结果" [disabled] [ref=f1e342]
        - region "逐层预算" [ref=f1e343]:
          - generic [ref=f1e344]:
            - generic [ref=f1e345]: 当前预算来源
            - generic [ref=f1e348]:
              - table [ref=f1e351]:
                - rowgroup [ref=f1e352]:
                  - row [ref=f1e353]:
                    - 'cell "来源 : LiteLLM 原生管理接口" [ref=f1e354]':
                      - generic [ref=f1e355]:
                        - generic [ref=f1e356]: "来源 :"
                        - generic [ref=f1e357]: LiteLLM 原生管理接口
                    - 'cell "读取时间 : 2026-11-03T20:19:09.882310478Z" [ref=f1e358]':
                      - generic [ref=f1e359]:
                        - generic [ref=f1e360]: "读取时间 :"
                        - generic [ref=f1e361]: 2026-11-03T20:19:09.882310478Z
                  - row [ref=f1e362]:
                    - 'cell "数据状态 : 部分来源已读取" [ref=f1e363]':
                      - generic [ref=f1e364]:
                        - generic [ref=f1e365]: "数据状态 :"
                        - generic [ref=f1e366]: 部分来源已读取
                    - 'cell "采集水位 : 未知" [ref=f1e367]':
                      - generic [ref=f1e368]:
                        - generic [ref=f1e369]: "采集水位 :"
                        - generic [ref=f1e370]: 未知
                  - row [ref=f1e371]:
                    - 'cell "数据完整性 : 未确认" [ref=f1e372]':
                      - generic [ref=f1e373]:
                        - generic [ref=f1e374]: "数据完整性 :"
                        - generic [ref=f1e375]: 未确认
                    - 'cell "已读取原生来源的层数 : 3 / 3" [ref=f1e376]':
                      - generic [ref=f1e377]:
                        - generic [ref=f1e378]: "已读取原生来源的层数 :"
                        - generic [ref=f1e379]: 3 / 3
                  - row [ref=f1e380]:
                    - 'cell "阻断来源 : 未接入，无法确认" [ref=f1e381]':
                      - generic [ref=f1e382]:
                        - generic [ref=f1e383]: "阻断来源 :"
                        - generic [ref=f1e384]: 未接入，无法确认
                    - 'cell "在途占用 : 未知" [ref=f1e385]':
                      - generic [ref=f1e386]:
                        - generic [ref=f1e387]: "在途占用 :"
                        - generic [ref=f1e388]: 未知
                  - row [ref=f1e389]:
                    - 'cell "精确可用余额 : 未知" [ref=f1e390]':
                      - generic [ref=f1e391]:
                        - generic [ref=f1e392]: "精确可用余额 :"
                        - generic [ref=f1e393]: 未知
              - generic [ref=f1e394]: 逐层限制共同适用；各层金额不能相加，也不能据此推算精确可用余额。当前展示只读来源，不代表执行 Key 已获准使用。
          - generic [ref=f1e395]:
            - generic [ref=f1e399]:
              - generic [ref=f1e400]: 测试企业
              - generic [ref=f1e401]: 企业
            - generic [ref=f1e403]:
              - table [ref=f1e406]:
                - rowgroup [ref=f1e407]:
                  - row [ref=f1e408]:
                    - 'cell "上限 : 已设置上限，币种未核验" [ref=f1e409]':
                      - generic [ref=f1e410]:
                        - generic [ref=f1e411]: "上限 :"
                        - generic [ref=f1e412]: 已设置上限，币种未核验
                    - 'cell "原生绑定 : 已读取原生来源" [ref=f1e413]':
                      - generic [ref=f1e414]:
                        - generic [ref=f1e415]: "原生绑定 :"
                        - generic [ref=f1e416]: 已读取原生来源
                  - row [ref=f1e417]:
                    - 'cell "已用金额 : 未知" [ref=f1e418]':
                      - generic [ref=f1e419]:
                        - generic [ref=f1e420]: "已用金额 :"
                        - generic [ref=f1e421]: 未知
                    - 'cell "消费来源 : 企业原生计数器" [ref=f1e422]':
                      - generic [ref=f1e423]:
                        - generic [ref=f1e424]: "消费来源 :"
                        - generic [ref=f1e425]: 企业原生计数器
                  - row [ref=f1e426]:
                    - 'cell "来源核验 : 部分来源已读取" [ref=f1e427]':
                      - generic [ref=f1e428]:
                        - generic [ref=f1e429]: "来源核验 :"
                        - generic [ref=f1e430]: 部分来源已读取
                    - 'cell "本层读取时间 : 2026-11-03T20:19:09.603669025Z" [ref=f1e431]':
                      - generic [ref=f1e432]:
                        - generic [ref=f1e433]: "本层读取时间 :"
                        - generic [ref=f1e434]: 2026-11-03T20:19:09.603669025Z
                  - row [ref=f1e435]:
                    - 'cell "周期开始 : 未知" [ref=f1e436]':
                      - generic [ref=f1e437]:
                        - generic [ref=f1e438]: "周期开始 :"
                        - generic [ref=f1e439]: 未知
                    - 'cell "原生重置时间 : 2026-11-30T16:00:00Z" [ref=f1e440]':
                      - generic [ref=f1e441]:
                        - generic [ref=f1e442]: "原生重置时间 :"
                        - generic [ref=f1e443]: 2026-11-30T16:00:00Z
                  - row [ref=f1e444]:
                    - 'cell "周期时区 : Asia/Shanghai" [ref=f1e445]':
                      - generic [ref=f1e446]:
                        - generic [ref=f1e447]: "周期时区 :"
                        - generic [ref=f1e448]: Asia/Shanghai
                    - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f1e449]':
                      - generic [ref=f1e450]:
                        - generic [ref=f1e451]: "周期核验 :"
                        - generic [ref=f1e452]: 仅重置边界匹配，完整周期未核验
                  - row [ref=f1e453]:
                    - 'cell "写入同步 : 未核验" [ref=f1e454]':
                      - generic [ref=f1e455]:
                        - generic [ref=f1e456]: "写入同步 :"
                        - generic [ref=f1e457]: 未核验
                    - 'cell "在途占用 : 未知" [ref=f1e458]':
                      - generic [ref=f1e459]:
                        - generic [ref=f1e460]: "在途占用 :"
                        - generic [ref=f1e461]: 未知
                  - row [ref=f1e462]:
                    - 'cell "精确可用余额 : 未知" [ref=f1e463]':
                      - generic [ref=f1e464]:
                        - generic [ref=f1e465]: "精确可用余额 :"
                        - generic [ref=f1e466]: 未知
              - generic "未核验原生数值" [ref=f1e467]:
                - strong [ref=f1e469]: 原生数值，币种未核验
                - table [ref=f1e472]:
                  - rowgroup [ref=f1e473]:
                    - row [ref=f1e474]:
                      - 'cell "原生上限数值 : 100.0" [ref=f1e475]':
                        - generic [ref=f1e476]:
                          - generic [ref=f1e477]: "原生上限数值 :"
                          - generic [ref=f1e478]: "100.0"
                    - row [ref=f1e479]:
                      - 'cell "原生已用数值 : 0.0" [ref=f1e480]':
                        - generic [ref=f1e481]:
                          - generic [ref=f1e482]: "原生已用数值 :"
                          - generic [ref=f1e483]: "0.0"
              - group [ref=f1e484]:
                - generic "缺失来源与原因" [ref=f1e485]
          - generic [ref=f1e486]:
            - generic [ref=f1e490]:
              - generic [ref=f1e491]: 测试企业
              - generic [ref=f1e492]: 祖先部门
            - generic [ref=f1e494]:
              - table [ref=f1e497]:
                - rowgroup [ref=f1e498]:
                  - row [ref=f1e499]:
                    - 'cell "上限 : 已设置上限，币种未核验" [ref=f1e500]':
                      - generic [ref=f1e501]:
                        - generic [ref=f1e502]: "上限 :"
                        - generic [ref=f1e503]: 已设置上限，币种未核验
                    - 'cell "原生绑定 : 已读取原生来源" [ref=f1e504]':
                      - generic [ref=f1e505]:
                        - generic [ref=f1e506]: "原生绑定 :"
                        - generic [ref=f1e507]: 已读取原生来源
                  - row [ref=f1e508]:
                    - 'cell "已用金额 : 未知" [ref=f1e509]':
                      - generic [ref=f1e510]:
                        - generic [ref=f1e511]: "已用金额 :"
                        - generic [ref=f1e512]: 未知
                    - 'cell "消费来源 : 来源未提供" [ref=f1e513]':
                      - generic [ref=f1e514]:
                        - generic [ref=f1e515]: "消费来源 :"
                        - generic [ref=f1e516]: 来源未提供
                  - row [ref=f1e517]:
                    - 'cell "来源核验 : 部分来源已读取" [ref=f1e518]':
                      - generic [ref=f1e519]:
                        - generic [ref=f1e520]: "来源核验 :"
                        - generic [ref=f1e521]: 部分来源已读取
                    - 'cell "本层读取时间 : 2026-11-03T20:19:09.676849544Z" [ref=f1e522]':
                      - generic [ref=f1e523]:
                        - generic [ref=f1e524]: "本层读取时间 :"
                        - generic [ref=f1e525]: 2026-11-03T20:19:09.676849544Z
                  - row [ref=f1e526]:
                    - 'cell "周期开始 : 未知" [ref=f1e527]':
                      - generic [ref=f1e528]:
                        - generic [ref=f1e529]: "周期开始 :"
                        - generic [ref=f1e530]: 未知
                    - 'cell "原生重置时间 : 2026-11-30T16:00:00Z" [ref=f1e531]':
                      - generic [ref=f1e532]:
                        - generic [ref=f1e533]: "原生重置时间 :"
                        - generic [ref=f1e534]: 2026-11-30T16:00:00Z
                  - row [ref=f1e535]:
                    - 'cell "周期时区 : Asia/Shanghai" [ref=f1e536]':
                      - generic [ref=f1e537]:
                        - generic [ref=f1e538]: "周期时区 :"
                        - generic [ref=f1e539]: Asia/Shanghai
                    - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f1e540]':
                      - generic [ref=f1e541]:
                        - generic [ref=f1e542]: "周期核验 :"
                        - generic [ref=f1e543]: 仅重置边界匹配，完整周期未核验
                  - row [ref=f1e544]:
                    - 'cell "写入同步 : 未核验" [ref=f1e545]':
                      - generic [ref=f1e546]:
                        - generic [ref=f1e547]: "写入同步 :"
                        - generic [ref=f1e548]: 未核验
                    - 'cell "在途占用 : 未知" [ref=f1e549]':
                      - generic [ref=f1e550]:
                        - generic [ref=f1e551]: "在途占用 :"
                        - generic [ref=f1e552]: 未知
                  - row [ref=f1e553]:
                    - 'cell "精确可用余额 : 未知" [ref=f1e554]':
                      - generic [ref=f1e555]:
                        - generic [ref=f1e556]: "精确可用余额 :"
                        - generic [ref=f1e557]: 未知
              - generic "未核验原生数值" [ref=f1e558]:
                - strong [ref=f1e560]: 原生数值，币种未核验
                - table [ref=f1e563]:
                  - rowgroup [ref=f1e564]:
                    - row [ref=f1e565]:
                      - 'cell "原生上限数值 : 100.0" [ref=f1e566]':
                        - generic [ref=f1e567]:
                          - generic [ref=f1e568]: "原生上限数值 :"
                          - generic [ref=f1e569]: "100.0"
                    - row [ref=f1e570]:
                      - 'cell "原生已用数值 : 来源未提供" [ref=f1e571]':
                        - generic [ref=f1e572]:
                          - generic [ref=f1e573]: "原生已用数值 :"
                          - generic [ref=f1e574]: 来源未提供
              - group [ref=f1e575]:
                - generic "缺失来源与原因" [ref=f1e576]
          - generic [ref=f1e577]:
            - generic [ref=f1e581]:
              - generic [ref=f1e582]: LATE-ACK
              - generic [ref=f1e583]: 直接部门
            - generic [ref=f1e585]:
              - table [ref=f1e588]:
                - rowgroup [ref=f1e589]:
                  - row [ref=f1e590]:
                    - 'cell "上限 : 已设置上限，币种未核验" [ref=f1e591]':
                      - generic [ref=f1e592]:
                        - generic [ref=f1e593]: "上限 :"
                        - generic [ref=f1e594]: 已设置上限，币种未核验
                    - 'cell "原生绑定 : 已读取原生来源" [ref=f1e595]':
                      - generic [ref=f1e596]:
                        - generic [ref=f1e597]: "原生绑定 :"
                        - generic [ref=f1e598]: 已读取原生来源
                  - row [ref=f1e599]:
                    - 'cell "已用金额 : 未知" [ref=f1e600]':
                      - generic [ref=f1e601]:
                        - generic [ref=f1e602]: "已用金额 :"
                        - generic [ref=f1e603]: 未知
                    - 'cell "消费来源 : 来源未提供" [ref=f1e604]':
                      - generic [ref=f1e605]:
                        - generic [ref=f1e606]: "消费来源 :"
                        - generic [ref=f1e607]: 来源未提供
                  - row [ref=f1e608]:
                    - 'cell "来源核验 : 部分来源已读取" [ref=f1e609]':
                      - generic [ref=f1e610]:
                        - generic [ref=f1e611]: "来源核验 :"
                        - generic [ref=f1e612]: 部分来源已读取
                    - 'cell "本层读取时间 : 2026-11-03T20:19:09.746837604Z" [ref=f1e613]':
                      - generic [ref=f1e614]:
                        - generic [ref=f1e615]: "本层读取时间 :"
                        - generic [ref=f1e616]: 2026-11-03T20:19:09.746837604Z
                  - row [ref=f1e617]:
                    - 'cell "周期开始 : 未知" [ref=f1e618]':
                      - generic [ref=f1e619]:
                        - generic [ref=f1e620]: "周期开始 :"
                        - generic [ref=f1e621]: 未知
                    - 'cell "原生重置时间 : 2026-11-30T16:00:00Z" [ref=f1e622]':
                      - generic [ref=f1e623]:
                        - generic [ref=f1e624]: "原生重置时间 :"
                        - generic [ref=f1e625]: 2026-11-30T16:00:00Z
                  - row [ref=f1e626]:
                    - 'cell "周期时区 : Asia/Shanghai" [ref=f1e627]':
                      - generic [ref=f1e628]:
                        - generic [ref=f1e629]: "周期时区 :"
                        - generic [ref=f1e630]: Asia/Shanghai
                    - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f1e631]':
                      - generic [ref=f1e632]:
                        - generic [ref=f1e633]: "周期核验 :"
                        - generic [ref=f1e634]: 仅重置边界匹配，完整周期未核验
                  - row [ref=f1e635]:
                    - 'cell "写入同步 : 本地回读匹配，原写入回执缺失" [ref=f1e636]':
                      - generic [ref=f1e637]:
                        - generic [ref=f1e638]: "写入同步 :"
                        - generic [ref=f1e639]: 本地回读匹配，原写入回执缺失
                    - 'cell "在途占用 : 未知" [ref=f1e640]':
                      - generic [ref=f1e641]:
                        - generic [ref=f1e642]: "在途占用 :"
                        - generic [ref=f1e643]: 未知
                  - row [ref=f1e644]:
                    - 'cell "精确可用余额 : 未知" [ref=f1e645]':
                      - generic [ref=f1e646]:
                        - generic [ref=f1e647]: "精确可用余额 :"
                        - generic [ref=f1e648]: 未知
              - generic "未核验原生数值" [ref=f1e649]:
                - strong [ref=f1e651]: 原生数值，币种未核验
                - table [ref=f1e654]:
                  - rowgroup [ref=f1e655]:
                    - row [ref=f1e656]:
                      - 'cell "原生上限数值 : 30.0" [ref=f1e657]':
                        - generic [ref=f1e658]:
                          - generic [ref=f1e659]: "原生上限数值 :"
                          - generic [ref=f1e660]: "30.0"
                    - row [ref=f1e661]:
                      - 'cell "原生已用数值 : 来源未提供" [ref=f1e662]':
                        - generic [ref=f1e663]:
                          - generic [ref=f1e664]: "原生已用数值 :"
                          - generic [ref=f1e665]: 来源未提供
              - group [ref=f1e666]:
                - generic "缺失来源与原因" [ref=f1e667]
        - generic "部门日期统计" [ref=f1e668]:
          - generic [ref=f1e672]:
            - generic [ref=f1e673]: 读取所选部门的单个原生 Tag，包含下级记录，不再相加祖先或子部门。日期采用原生标签，上海日界、币种和上报完整性尚未核验；金额仅供参考，不是当前预算消费、人民币费用或余额。
            - generic [ref=f1e674]:
              - generic [ref=f1e676]:
                - generic "部门统计起始日期" [ref=f1e678]: "部门统计起始日期 :"
                - textbox "部门统计起始日期" [ref=f1e682]: 2026-10-29
              - generic [ref=f1e684]:
                - generic "部门统计结束日期" [ref=f1e686]: "部门统计结束日期 :"
                - textbox "部门统计结束日期" [ref=f1e690]: 2026-11-04
              - button "查询部门日期" [ref=f1e691] [cursor=pointer]
            - generic [ref=f1e693]:
              - button "刷新部门统计" [ref=f1e695] [cursor=pointer]
              - generic [ref=f1e697]: 每 60 秒刷新，页面隐藏时暂停。修改统计日期不改变预算周期。
            - alert [ref=f1e698]:
              - generic [ref=f1e699]:
                - generic [ref=f1e700]: 部门原生统计来源未知
                - generic [ref=f1e701]: 统计范围尚未完成隔离核验，请联系企业管理员。
```

# Test source

```ts
  244 |       )
  245 |     );
  246 |   };
  247 |   const claimIdentity = (before: any, after: any) => {
  248 |     for (const key of ['sendClaim', 'senderEvent', 'senderWorker', 'senderFence', 'baseline', 'sendState'])
  249 |       expect(after[key]).toEqual(before[key]);
  250 |   };
  251 |   try {
  252 |     for (const flag of [
  253 |       'MANAGEMENT_NATIVE_SESSION_FAULTS',
  254 |       'MANAGEMENT_NATIVE_SESSION_ACCESS',
  255 |       'MANAGEMENT_NATIVE_SESSION_BUDGET',
  256 |       'MANAGEMENT_NATIVE_BUDGET_CYCLE',
  257 |       'MANAGEMENT_NATIVE_CALENDAR',
  258 |       'MANAGEMENT_NATIVE_BUDGET_CRASH'
  259 |     ])
  260 |       expect(process.env[flag]).not.toBe('true');
  261 |     const target = await admin.department('LATE-ACK');
  262 |     const witnessTarget = await admin.department('LATE-ACK-WITNESS');
  263 |     await provision('ORGANIZATION', '1');
  264 |     await provision(
  265 |       'DEPARTMENT',
  266 |       await deployment.sql('select root_dept_id::text from enterprise_instance where id=1')
  267 |     );
  268 |     for (const item of [target, witnessTarget]) await provision('DEPARTMENT', item.id);
  269 |     await loginPage(page, 'test.admin');
  270 |     const immutableContainers = await Promise.all(
  271 |       ['native-management', 'postgres', 'native-postgres'].map(service => deployment.compose(['ps', '-q', service]))
  272 |     );
  273 |     proof.processes = await deployment.startPeer();
  274 |     await deployment.pauseJava('backend-peer');
  275 |     debuggerDriver = await deployment.debugger();
  276 |     const source = await readFile(
  277 |       new URL(
  278 |         '../../../backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBudgetAdjustmentHandler.java',
  279 |         import.meta.url
  280 |       ),
  281 |       'utf8'
  282 |     );
  283 |     const lines = source
  284 |       .split('\n')
  285 |       .flatMap((line, index) =>
  286 |         line.includes('lease.requireCurrent();plan=budgets.get(work.operation().id())') ? [index + 1] : []
  287 |       );
  288 |     expect(lines).toHaveLength(1);
  289 |     const beforeAck = await debuggerDriver.breakpoint('NativeBudgetIntentRepository', 'acknowledge');
  290 |     const afterAck = await debuggerDriver.breakpoint('NativeBudgetAdjustmentHandler', 'perform', lines[0]);
  291 |     const nativeId = await nativeIdFor(target.id);
  292 |     const before = await facts(nativeId);
  293 |     const holdId = await deployment.armLease(nativeId, 'BEFORE_COMMIT');
  294 |     proof.stage = 'REAL_NATIVE_HTTP';
  295 |     const command = await submit(target.id, '30');
  296 |     proof.original = { nativeId, before, holdId, payload: command.payload, receipt: command.receipt };
  297 |     await held(holdId);
  298 |     // Release well within the unchanged 10s transport deadline. The VM stops only after that real response.
  299 |     await deployment.releaseLease(holdId);
  300 |     proof.beforeAckStop = await debuggerDriver.waitStopped(beforeAck);
  301 |     proof.stage = 'BEFORE_ACK_VM_SUSPENDED';
  302 |     proof.original.claimed = await intent(command.receipt.operationId);
  303 |     proof.original.outboxBefore = await outbox(command.receipt.operationId);
  304 |     expect(proof.original.outboxBefore.state).toBe('CLAIMED');
  305 |     expect(proof.original.outboxBefore.attempts).toBe(1);
  306 |     expect(proof.original.outboxBefore.worker).toBe(proof.original.claimed.senderWorker);
  307 |     expect(proof.original.claimed.writeAckPresent).toBe(false);
  308 |     const nativeCompleted = (await deployment.leaseEvents()).filter(
  309 |       e => e.id === holdId && e.stage === 'NATIVE_COMPLETED'
  310 |     );
  311 |     expect(nativeCompleted.map(e => e.nativeStatus)).toEqual([200]);
  312 |     proof.original.nativeCompleted = nativeCompleted[0];
  313 |     const atStop = await facts(nativeId);
  314 |     assertCycle(before, atStop);
  315 |     expect(Number(atStop.maxBudget)).toBe(30);
  316 |     await deployment.resumeJava('backend-peer');
  317 |     await deployment.routeTo('backend-peer');
  318 |     proof.original.handoff = await handoff(command.receipt.operationId, proof.original.claimed);
  319 |     proof.original.afterHandoff = await intent(command.receipt.operationId);
  320 |     assertClaim(proof.original.claimed, proof.original.afterHandoff);
  321 |     expect(proof.original.afterHandoff.lastCheck).toBe('MATCHED');
  322 |     await assertBlocked(target.id);
  323 |     expect(await api('POST', path(target.id) + ':adjust', command.payload, 202)).toEqual(command.receipt);
  324 |     proof.original.browserBeforeAck = await reconcileInBrowser(target.id, command.receipt.operationId);
  325 |     proof.original.eventsBeforeAck = await allEvents(command.receipt.operationId);
  326 |     const operationBeforeAck = await operation(command.receipt.operationId);
  327 |     proof.stage = 'ACK_AFTER_LEASE_LOSS';
  328 |     await debuggerDriver.clear(beforeAck);
  329 |     await debuggerDriver.resume();
  330 |     proof.afterAckStop = await debuggerDriver.waitStopped(afterAck);
  331 |     // The original VM stops again before its obsolete lease check; only the peer can finish wakeLateSender's event.
  332 |     proof.original.withAck = await intent(command.receipt.operationId);
  333 |     claimIdentity(proof.original.claimed, proof.original.withAck);
  334 |     expect(proof.original.withAck.writeAckPresent).toBe(true);
  335 |     const timing = JSON.parse(
  336 |       await deployment.sql(
  337 |         `select json_build_object('ackAt',write_ack_at::text,'ackAfterLease',write_ack_at > '${proof.original.outboxBefore.leaseUntil}'::timestamptz) from enterprise_ai_native_budget_intent where operation_id='${command.receipt.operationId}'`
  338 |       )
  339 |     );
  340 |     expect(timing.ackAfterLease).toBe(true);
  341 |     proof.original.ackTiming = timing;
  342 |     await expect
  343 |       .poll(async () => (await operation(command.receipt.operationId)).state, { timeout: 45_000 })
> 344 |       .toBe('SUCCEEDED');
      |        ^ Error: Timeout 45000ms exceeded while waiting on the predicate
  345 |     const finished = await operation(command.receipt.operationId);
  346 |     expect(BigInt(finished.version)).toBeGreaterThan(BigInt(operationBeforeAck.version));
  347 |     expect(finished.allowedActions).toEqual([]);
  348 |     const finishedIntent = await intent(command.receipt.operationId);
  349 |     claimIdentity(proof.original.claimed, finishedIntent);
  350 |     expect(finishedIntent.writeAckPresent).toBe(true);
  351 |     expect(finishedIntent.lastCheck).toBe('MATCHED');
  352 |     const eventsAfterAck = await allEvents(command.receipt.operationId);
  353 |     const previousIds = new Set(proof.original.eventsBeforeAck.map((e: any) => e.id));
  354 |     const wake = eventsAfterAck.filter((e: any) => !previousIds.has(e.id));
  355 |     expect(wake).toHaveLength(1);
  356 |     expect(wake[0]).toMatchObject({
  357 |       worker: proof.original.handoff.worker,
  358 |       eventType: 'RECONCILE',
  359 |       state: 'DONE',
  360 |       attempts: 1
  361 |     });
  362 |     proof.original.finished = finished;
  363 |     proof.original.finishedIntent = finishedIntent;
  364 |     proof.original.wakeEvent = wake[0];
  365 |     expect((await control(target.id)).writeState).toBe('VERIFIED');
  366 |     await page.reload();
  367 |     await expect(page.getByText('额度已更新', { exact: true })).toBeVisible();
  368 |     await expect(page.getByRole('button', { name: '只核对原调额结果', exact: true })).toHaveCount(0);
  369 |     const originalOutbox = await outbox(command.receipt.operationId);
  370 |     await debuggerDriver.clear(afterAck);
  371 |     await deployment.pauseJava('backend-peer');
  372 |     await debuggerDriver.resume();
  373 |     await deployment.routeTo('backend');
  374 |     proof.stage = 'STALE_SENDER_EXIT_WITNESS';
  375 |     const witness = await submit(witnessTarget.id, '25');
  376 |     await expect
  377 |       .poll(async () => (await operation(witness.receipt.operationId)).state, { timeout: 45_000 })
  378 |       .toBe('SUCCEEDED');
  379 |     const witnessIntent = await intent(witness.receipt.operationId);
  380 |     expect(witnessIntent.senderWorker).toBe(proof.original.claimed.senderWorker);
  381 |     expect(witnessIntent.writeAckPresent).toBe(true);
  382 |     expect(await operation(command.receipt.operationId)).toEqual(finished);
  383 |     expect(await intent(command.receipt.operationId)).toEqual(finishedIntent);
  384 |     expect(await outbox(command.receipt.operationId)).toEqual(originalOutbox);
  385 |     expect(await allEvents(command.receipt.operationId)).toEqual(eventsAfterAck);
  386 |     proof.witness = {
  387 |       receipt: witness.receipt,
  388 |       intent: witnessIntent,
  389 |       nativeId: await nativeIdFor(witnessTarget.id),
  390 |       originalUnchanged: true
  391 |     };
  392 |     await debuggerDriver.close();
  393 |     debuggerDriver = undefined;
  394 |     await deployment.resumeJava('backend-peer');
  395 |     await deployment.pauseJava('backend');
  396 |     await deployment.routeTo('backend-peer');
  397 |     proof.stage = 'RELEASED_OCCUPANCY_NEW_COMMAND';
  398 |     const followup = await submit(target.id, '70');
  399 |     await expect
  400 |       .poll(async () => (await operation(followup.receipt.operationId)).state, { timeout: 45_000 })
  401 |       .toBe('SUCCEEDED');
  402 |     const followupIntent = await intent(followup.receipt.operationId);
  403 |     expect(followupIntent.senderWorker).toBe(proof.original.handoff.worker);
  404 |     expect(followupIntent.writeAckPresent).toBe(true);
  405 |     expect(followupIntent.lastCheck).toBe('MATCHED');
  406 |     expect(await api('POST', path(target.id) + ':adjust', command.payload, 202)).toEqual(command.receipt);
  407 |     expect(await operation(command.receipt.operationId)).toEqual(finished);
  408 |     expect(await intent(command.receipt.operationId)).toEqual(finishedIntent);
  409 |     const finalControl = await control(target.id);
  410 |     expect(finalControl.operationId).toBe(followup.receipt.operationId);
  411 |     const finalFacts = await facts(nativeId);
  412 |     assertCycle(before, finalFacts);
  413 |     expect(Number(finalFacts.maxBudget)).toBe(70);
  414 |     proof.followup = {
  415 |       receipt: followup.receipt,
  416 |       intent: followupIntent,
  417 |       control: finalControl,
  418 |       facts: finalFacts,
  419 |       oldCommandReplayReadOnly: true
  420 |     };
  421 |     await deployment.resumeJava('backend');
  422 |     const events = await deployment.leaseEvents();
  423 |     expect(events.filter(e => e.stage === 'WRITE_ENTERED')).toHaveLength(3);
  424 |     expect(events.filter(e => e.stage === 'WRITE_ENTERED' && e.nativeId === nativeId)).toHaveLength(2);
  425 |     expect(events.some(e => ['INFERENCE_ENTERED', 'HOLD_EXPIRED', 'ACK_MASKED'].includes(String(e.stage)))).toBe(false);
  426 |     expect(
  427 |       await deployment.sql(
  428 |         'select count(*) from enterprise_ai_native_budget_intent; select count(*) from enterprise_ai_native_budget_intent where write_ack_at is not null;'
  429 |       )
  430 |     ).toBe('3\n3');
  431 |     expect(
  432 |       await deployment.nativeSql(
  433 |         'select count(*) from "LiteLLM_VerificationToken"; select count(*) from "LiteLLM_SpendLogs";'
  434 |       )
  435 |     ).toBe('0\n0');
  436 |     const legacy = [
  437 |       'enterprise_ai_execution_instance',
  438 |       'enterprise_ai_task',
  439 |       'enterprise_ai_generation',
  440 |       'enterprise_ai_binding',
  441 |       'enterprise_ai_binding_lease',
  442 |       'enterprise_ai_native_credential'
  443 |     ];
  444 |     expect(await deployment.sql(legacy.map(name => 'select count(*) from ' + name + ';').join('\n'))).toBe(
```
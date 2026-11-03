# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop daily writer and Java distinguish native date labels from Shanghai log dates
- Location: tests/e2e/desktop-native-session.spec.ts:40:1

# Error details

```
Error: /overview

expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 401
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
          - button "appstore 当前预算 close" [ref=f2e167] [cursor=pointer]:
            - img "appstore" [ref=f2e169]
            - generic [ref=f2e172]: 当前预算
            - img "close" [ref=f2e173]
        - button [ref=f2e176] [cursor=pointer]:
          - img "down" [ref=f2e178]
        - button "reload 刷新" [ref=f2e181] [cursor=pointer]:
          - img "reload" [ref=f2e183]
          - generic [ref=f2e186]: 刷新
      - main [ref=f2e188]:
        - heading "当前预算" [level=3] [ref=f2e189]
        - generic [ref=f2e190]: 查看当前业务对象适用的企业、全部祖先部门、直接部门及员工限制。仅显示当前原生来源。
        - generic [ref=f2e192]:
          - generic [ref=f2e193]:
            - generic [ref=f2e195]:
              - generic "业务对象类型" [ref=f2e197]
              - radiogroup [ref=f2e201]:
                - generic [ref=f2e202] [cursor=pointer]:
                  - radio "企业" [ref=f2e204]
                  - generic [ref=f2e205]: 企业
                - generic [ref=f2e206] [cursor=pointer]:
                  - radio "部门" [checked] [ref=f2e208]
                  - generic [ref=f2e209]: 部门
                - generic [ref=f2e210] [cursor=pointer]:
                  - radio "员工" [ref=f2e212]
                  - generic [ref=f2e213]: 员工
            - generic [ref=f2e215]:
              - generic "可见部门" [ref=f2e217]
              - generic [ref=f2e221]:
                - generic "SESSION · SESSION" [ref=f2e222]:
                  - text: SESSION · SESSION
                  - combobox "可见部门" [ref=f2e223]
                - img "down" [ref=f2e225]
                - button "Clear" [ref=f2e228] [cursor=pointer]:
                  - img "close-circle" [ref=f2e229]
          - generic [ref=f2e232]:
            - button "刷新来源" [ref=f2e234] [cursor=pointer]
            - generic [ref=f2e236]: 前台每 60 秒读取，页面隐藏时暂停。
        - generic [ref=f2e237]:
          - generic [ref=f2e239]:
            - generic [ref=f2e240]: 当前对象调额
            - button "刷新调额状态" [ref=f2e242] [cursor=pointer]
          - generic [ref=f2e244]:
            - table [ref=f2e247]:
              - rowgroup [ref=f2e248]:
                - row [ref=f2e249]:
                  - 'cell "调额写入核验 : 原生写入回执与本地回读匹配" [ref=f2e250]':
                    - generic [ref=f2e251]:
                      - generic [ref=f2e252]: "调额写入核验 :"
                      - generic [ref=f2e253]: 原生写入回执与本地回读匹配
                  - 'cell "调额核验时间 : 2026-11-30T16:00:39.217995Z" [ref=f2e254]':
                    - generic [ref=f2e255]:
                      - generic [ref=f2e256]: "调额核验时间 :"
                      - generic [ref=f2e257]: 2026-11-30T16:00:39.217995Z
            - generic [ref=f2e258]:
              - button "调整额度" [ref=f2e260] [cursor=pointer]
              - button "查看原调额进度" [active] [ref=f2e263] [cursor=pointer]
        - generic [ref=f2e265]:
          - generic [ref=f2e267]:
            - generic [ref=f2e268]: 原调额操作进度
            - generic [ref=f2e270]:
              - button "刷新原调额进度" [ref=f2e272] [cursor=pointer]
              - button "停止查看进度" [ref=f2e275] [cursor=pointer]
          - generic [ref=f2e277]:
            - alert [ref=f2e278]:
              - generic [ref=f2e279]:
                - generic [ref=f2e280]: 进度查询不会提交调额
                - generic [ref=f2e281]: 结果不明时只核对原结果，不重发调额。
            - table [ref=f2e284]:
              - rowgroup [ref=f2e285]:
                - row [ref=f2e286]:
                  - 'cell "原调额操作 : 2826e033-651f-495c-a378-ec93b3bc2218 复制" [ref=f2e287]':
                    - generic [ref=f2e288]:
                      - generic [ref=f2e289]: "原调额操作 :"
                      - generic [ref=f2e291]:
                        - text: 2826e033-651f-495c-a378-ec93b3bc2218
                        - button "复制" [ref=f2e293] [cursor=pointer]:
                          - img "copy" [ref=f2e294]
                  - 'cell "原提交编号 : 356f711b-0d53-41f0-b044-6d6e96c2fb3e 复制" [ref=f2e297]':
                    - generic [ref=f2e298]:
                      - generic [ref=f2e299]: "原提交编号 :"
                      - generic [ref=f2e301]:
                        - text: 356f711b-0d53-41f0-b044-6d6e96c2fb3e
                        - button "复制" [ref=f2e303] [cursor=pointer]:
                          - img "copy" [ref=f2e304]
                - row [ref=f2e307]:
                  - 'cell "操作状态 : 额度已更新" [ref=f2e308]':
                    - generic [ref=f2e309]:
                      - generic [ref=f2e310]: "操作状态 :"
                      - generic [ref=f2e311]: 额度已更新
                  - 'cell "当前步骤 : VERIFYING_NATIVE" [ref=f2e312]':
                    - generic [ref=f2e313]:
                      - generic [ref=f2e314]: "当前步骤 :"
                      - generic [ref=f2e315]: VERIFYING_NATIVE
                - row [ref=f2e316]:
                  - 'cell "操作版本 : 3" [ref=f2e317]':
                    - generic [ref=f2e318]:
                      - generic [ref=f2e319]: "操作版本 :"
                      - generic [ref=f2e320]: "3"
                  - 'cell "读取记录时间 : 2026-11-30T16:00:39.234591Z" [ref=f2e321]':
                    - generic [ref=f2e322]:
                      - generic [ref=f2e323]: "读取记录时间 :"
                      - generic [ref=f2e324]: 2026-11-30T16:00:39.234591Z
        - region "逐层预算" [ref=f2e325]:
          - generic [ref=f2e326]:
            - generic [ref=f2e327]: 当前预算来源
            - generic [ref=f2e330]:
              - table [ref=f2e333]:
                - rowgroup [ref=f2e334]:
                  - row [ref=f2e335]:
                    - 'cell "来源 : LiteLLM 原生管理接口" [ref=f2e336]':
                      - generic [ref=f2e337]:
                        - generic [ref=f2e338]: "来源 :"
                        - generic [ref=f2e339]: LiteLLM 原生管理接口
                    - 'cell "读取时间 : 2026-11-30T16:00:43.361535266Z" [ref=f2e340]':
                      - generic [ref=f2e341]:
                        - generic [ref=f2e342]: "读取时间 :"
                        - generic [ref=f2e343]: 2026-11-30T16:00:43.361535266Z
                  - row [ref=f2e344]:
                    - 'cell "数据状态 : 部分来源已读取" [ref=f2e345]':
                      - generic [ref=f2e346]:
                        - generic [ref=f2e347]: "数据状态 :"
                        - generic [ref=f2e348]: 部分来源已读取
                    - 'cell "采集水位 : 未知" [ref=f2e349]':
                      - generic [ref=f2e350]:
                        - generic [ref=f2e351]: "采集水位 :"
                        - generic [ref=f2e352]: 未知
                  - row [ref=f2e353]:
                    - 'cell "数据完整性 : 未确认" [ref=f2e354]':
                      - generic [ref=f2e355]:
                        - generic [ref=f2e356]: "数据完整性 :"
                        - generic [ref=f2e357]: 未确认
                    - 'cell "已读取原生来源的层数 : 3 / 3" [ref=f2e358]':
                      - generic [ref=f2e359]:
                        - generic [ref=f2e360]: "已读取原生来源的层数 :"
                        - generic [ref=f2e361]: 3 / 3
                  - row [ref=f2e362]:
                    - 'cell "阻断来源 : 未接入，无法确认" [ref=f2e363]':
                      - generic [ref=f2e364]:
                        - generic [ref=f2e365]: "阻断来源 :"
                        - generic [ref=f2e366]: 未接入，无法确认
                    - 'cell "在途占用 : 未知" [ref=f2e367]':
                      - generic [ref=f2e368]:
                        - generic [ref=f2e369]: "在途占用 :"
                        - generic [ref=f2e370]: 未知
                  - row [ref=f2e371]:
                    - 'cell "精确可用余额 : 未知" [ref=f2e372]':
                      - generic [ref=f2e373]:
                        - generic [ref=f2e374]: "精确可用余额 :"
                        - generic [ref=f2e375]: 未知
              - generic [ref=f2e376]: 逐层限制共同适用；各层金额不能相加，也不能据此推算精确可用余额。当前展示只读来源，不代表执行 Key 已获准使用。
          - generic [ref=f2e377]:
            - generic [ref=f2e381]:
              - generic [ref=f2e382]: 测试企业
              - generic [ref=f2e383]: 企业
            - generic [ref=f2e385]:
              - table [ref=f2e388]:
                - rowgroup [ref=f2e389]:
                  - row [ref=f2e390]:
                    - 'cell "上限 : 已设置上限，币种未核验" [ref=f2e391]':
                      - generic [ref=f2e392]:
                        - generic [ref=f2e393]: "上限 :"
                        - generic [ref=f2e394]: 已设置上限，币种未核验
                    - 'cell "原生绑定 : 已读取原生来源" [ref=f2e395]':
                      - generic [ref=f2e396]:
                        - generic [ref=f2e397]: "原生绑定 :"
                        - generic [ref=f2e398]: 已读取原生来源
                  - row [ref=f2e399]:
                    - 'cell "已用金额 : 未知" [ref=f2e400]':
                      - generic [ref=f2e401]:
                        - generic [ref=f2e402]: "已用金额 :"
                        - generic [ref=f2e403]: 未知
                    - 'cell "消费来源 : 企业原生计数器" [ref=f2e404]':
                      - generic [ref=f2e405]:
                        - generic [ref=f2e406]: "消费来源 :"
                        - generic [ref=f2e407]: 企业原生计数器
                  - row [ref=f2e408]:
                    - 'cell "来源核验 : 部分来源已读取" [ref=f2e409]':
                      - generic [ref=f2e410]:
                        - generic [ref=f2e411]: "来源核验 :"
                        - generic [ref=f2e412]: 部分来源已读取
                    - 'cell "本层读取时间 : 2026-11-30T16:00:43.044444011Z" [ref=f2e413]':
                      - generic [ref=f2e414]:
                        - generic [ref=f2e415]: "本层读取时间 :"
                        - generic [ref=f2e416]: 2026-11-30T16:00:43.044444011Z
                  - row [ref=f2e417]:
                    - 'cell "周期开始 : 未知" [ref=f2e418]':
                      - generic [ref=f2e419]:
                        - generic [ref=f2e420]: "周期开始 :"
                        - generic [ref=f2e421]: 未知
                    - 'cell "原生重置时间 : 2026-12-31T16:00:00Z" [ref=f2e422]':
                      - generic [ref=f2e423]:
                        - generic [ref=f2e424]: "原生重置时间 :"
                        - generic [ref=f2e425]: 2026-12-31T16:00:00Z
                  - row [ref=f2e426]:
                    - 'cell "周期时区 : Asia/Shanghai" [ref=f2e427]':
                      - generic [ref=f2e428]:
                        - generic [ref=f2e429]: "周期时区 :"
                        - generic [ref=f2e430]: Asia/Shanghai
                    - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f2e431]':
                      - generic [ref=f2e432]:
                        - generic [ref=f2e433]: "周期核验 :"
                        - generic [ref=f2e434]: 仅重置边界匹配，完整周期未核验
                  - row [ref=f2e435]:
                    - 'cell "写入同步 : 未核验" [ref=f2e436]':
                      - generic [ref=f2e437]:
                        - generic [ref=f2e438]: "写入同步 :"
                        - generic [ref=f2e439]: 未核验
                    - 'cell "在途占用 : 未知" [ref=f2e440]':
                      - generic [ref=f2e441]:
                        - generic [ref=f2e442]: "在途占用 :"
                        - generic [ref=f2e443]: 未知
                  - row [ref=f2e444]:
                    - 'cell "精确可用余额 : 未知" [ref=f2e445]':
                      - generic [ref=f2e446]:
                        - generic [ref=f2e447]: "精确可用余额 :"
                        - generic [ref=f2e448]: 未知
              - generic "未核验原生数值" [ref=f2e449]:
                - strong [ref=f2e451]: 原生数值，币种未核验
                - table [ref=f2e454]:
                  - rowgroup [ref=f2e455]:
                    - row [ref=f2e456]:
                      - 'cell "原生上限数值 : 1.0" [ref=f2e457]':
                        - generic [ref=f2e458]:
                          - generic [ref=f2e459]: "原生上限数值 :"
                          - generic [ref=f2e460]: "1.0"
                    - row [ref=f2e461]:
                      - 'cell "原生已用数值 : 0.0000202" [ref=f2e462]':
                        - generic [ref=f2e463]:
                          - generic [ref=f2e464]: "原生已用数值 :"
                          - generic [ref=f2e465]: "0.0000202"
              - group [ref=f2e466]:
                - generic "缺失来源与原因" [ref=f2e467]
          - generic [ref=f2e468]:
            - generic [ref=f2e472]:
              - generic [ref=f2e473]: 测试企业
              - generic [ref=f2e474]: 祖先部门
            - generic [ref=f2e476]:
              - table [ref=f2e479]:
                - rowgroup [ref=f2e480]:
                  - row [ref=f2e481]:
                    - 'cell "上限 : 已设置上限，币种未核验" [ref=f2e482]':
                      - generic [ref=f2e483]:
                        - generic [ref=f2e484]: "上限 :"
                        - generic [ref=f2e485]: 已设置上限，币种未核验
                    - 'cell "原生绑定 : 已读取原生来源" [ref=f2e486]':
                      - generic [ref=f2e487]:
                        - generic [ref=f2e488]: "原生绑定 :"
                        - generic [ref=f2e489]: 已读取原生来源
                  - row [ref=f2e490]:
                    - 'cell "已用金额 : 未知" [ref=f2e491]':
                      - generic [ref=f2e492]:
                        - generic [ref=f2e493]: "已用金额 :"
                        - generic [ref=f2e494]: 未知
                    - 'cell "消费来源 : 来源未提供" [ref=f2e495]':
                      - generic [ref=f2e496]:
                        - generic [ref=f2e497]: "消费来源 :"
                        - generic [ref=f2e498]: 来源未提供
                  - row [ref=f2e499]:
                    - 'cell "来源核验 : 部分来源已读取" [ref=f2e500]':
                      - generic [ref=f2e501]:
                        - generic [ref=f2e502]: "来源核验 :"
                        - generic [ref=f2e503]: 部分来源已读取
                    - 'cell "本层读取时间 : 2026-11-30T16:00:43.135458309Z" [ref=f2e504]':
                      - generic [ref=f2e505]:
                        - generic [ref=f2e506]: "本层读取时间 :"
                        - generic [ref=f2e507]: 2026-11-30T16:00:43.135458309Z
                  - row [ref=f2e508]:
                    - 'cell "周期开始 : 未知" [ref=f2e509]':
                      - generic [ref=f2e510]:
                        - generic [ref=f2e511]: "周期开始 :"
                        - generic [ref=f2e512]: 未知
                    - 'cell "原生重置时间 : 2026-12-31T16:00:00Z" [ref=f2e513]':
                      - generic [ref=f2e514]:
                        - generic [ref=f2e515]: "原生重置时间 :"
                        - generic [ref=f2e516]: 2026-12-31T16:00:00Z
                  - row [ref=f2e517]:
                    - 'cell "周期时区 : Asia/Shanghai" [ref=f2e518]':
                      - generic [ref=f2e519]:
                        - generic [ref=f2e520]: "周期时区 :"
                        - generic [ref=f2e521]: Asia/Shanghai
                    - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f2e522]':
                      - generic [ref=f2e523]:
                        - generic [ref=f2e524]: "周期核验 :"
                        - generic [ref=f2e525]: 仅重置边界匹配，完整周期未核验
                  - row [ref=f2e526]:
                    - 'cell "写入同步 : 未核验" [ref=f2e527]':
                      - generic [ref=f2e528]:
                        - generic [ref=f2e529]: "写入同步 :"
                        - generic [ref=f2e530]: 未核验
                    - 'cell "在途占用 : 未知" [ref=f2e531]':
                      - generic [ref=f2e532]:
                        - generic [ref=f2e533]: "在途占用 :"
                        - generic [ref=f2e534]: 未知
                  - row [ref=f2e535]:
                    - 'cell "精确可用余额 : 未知" [ref=f2e536]':
                      - generic [ref=f2e537]:
                        - generic [ref=f2e538]: "精确可用余额 :"
                        - generic [ref=f2e539]: 未知
              - generic "未核验原生数值" [ref=f2e540]:
                - strong [ref=f2e542]: 原生数值，币种未核验
                - table [ref=f2e545]:
                  - rowgroup [ref=f2e546]:
                    - row [ref=f2e547]:
                      - 'cell "原生上限数值 : 1.0" [ref=f2e548]':
                        - generic [ref=f2e549]:
                          - generic [ref=f2e550]: "原生上限数值 :"
                          - generic [ref=f2e551]: "1.0"
                    - row [ref=f2e552]:
                      - 'cell "原生已用数值 : 来源未提供" [ref=f2e553]':
                        - generic [ref=f2e554]:
                          - generic [ref=f2e555]: "原生已用数值 :"
                          - generic [ref=f2e556]: 来源未提供
              - group [ref=f2e557]:
                - generic "缺失来源与原因" [ref=f2e558]
          - generic [ref=f2e559]:
            - generic [ref=f2e563]:
              - generic [ref=f2e564]: SESSION
              - generic [ref=f2e565]: 直接部门
            - generic [ref=f2e567]:
              - table [ref=f2e570]:
                - rowgroup [ref=f2e571]:
                  - row [ref=f2e572]:
                    - 'cell "上限 : 已设置上限，币种未核验" [ref=f2e573]':
                      - generic [ref=f2e574]:
                        - generic [ref=f2e575]: "上限 :"
                        - generic [ref=f2e576]: 已设置上限，币种未核验
                    - 'cell "原生绑定 : 已读取原生来源" [ref=f2e577]':
                      - generic [ref=f2e578]:
                        - generic [ref=f2e579]: "原生绑定 :"
                        - generic [ref=f2e580]: 已读取原生来源
                  - row [ref=f2e581]:
                    - 'cell "已用金额 : 未知" [ref=f2e582]':
                      - generic [ref=f2e583]:
                        - generic [ref=f2e584]: "已用金额 :"
                        - generic [ref=f2e585]: 未知
                    - 'cell "消费来源 : 来源未提供" [ref=f2e586]':
                      - generic [ref=f2e587]:
                        - generic [ref=f2e588]: "消费来源 :"
                        - generic [ref=f2e589]: 来源未提供
                  - row [ref=f2e590]:
                    - 'cell "来源核验 : 部分来源已读取" [ref=f2e591]':
                      - generic [ref=f2e592]:
                        - generic [ref=f2e593]: "来源核验 :"
                        - generic [ref=f2e594]: 部分来源已读取
                    - 'cell "本层读取时间 : 2026-11-30T16:00:43.215309852Z" [ref=f2e595]':
                      - generic [ref=f2e596]:
                        - generic [ref=f2e597]: "本层读取时间 :"
                        - generic [ref=f2e598]: 2026-11-30T16:00:43.215309852Z
                  - row [ref=f2e599]:
                    - 'cell "周期开始 : 未知" [ref=f2e600]':
                      - generic [ref=f2e601]:
                        - generic [ref=f2e602]: "周期开始 :"
                        - generic [ref=f2e603]: 未知
                    - 'cell "原生重置时间 : 2026-12-31T16:00:00Z" [ref=f2e604]':
                      - generic [ref=f2e605]:
                        - generic [ref=f2e606]: "原生重置时间 :"
                        - generic [ref=f2e607]: 2026-12-31T16:00:00Z
                  - row [ref=f2e608]:
                    - 'cell "周期时区 : Asia/Shanghai" [ref=f2e609]':
                      - generic [ref=f2e610]:
                        - generic [ref=f2e611]: "周期时区 :"
                        - generic [ref=f2e612]: Asia/Shanghai
                    - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f2e613]':
                      - generic [ref=f2e614]:
                        - generic [ref=f2e615]: "周期核验 :"
                        - generic [ref=f2e616]: 仅重置边界匹配，完整周期未核验
                  - row [ref=f2e617]:
                    - 'cell "写入同步 : 原生写入回执与本地回读匹配" [ref=f2e618]':
                      - generic [ref=f2e619]:
                        - generic [ref=f2e620]: "写入同步 :"
                        - generic [ref=f2e621]: 原生写入回执与本地回读匹配
                    - 'cell "在途占用 : 未知" [ref=f2e622]':
                      - generic [ref=f2e623]:
                        - generic [ref=f2e624]: "在途占用 :"
                        - generic [ref=f2e625]: 未知
                  - row [ref=f2e626]:
                    - 'cell "精确可用余额 : 未知" [ref=f2e627]':
                      - generic [ref=f2e628]:
                        - generic [ref=f2e629]: "精确可用余额 :"
                        - generic [ref=f2e630]: 未知
              - generic "未核验原生数值" [ref=f2e631]:
                - strong [ref=f2e633]: 原生数值，币种未核验
                - table [ref=f2e636]:
                  - rowgroup [ref=f2e637]:
                    - row [ref=f2e638]:
                      - 'cell "原生上限数值 : 2.0" [ref=f2e639]':
                        - generic [ref=f2e640]:
                          - generic [ref=f2e641]: "原生上限数值 :"
                          - generic [ref=f2e642]: "2.0"
                    - row [ref=f2e643]:
                      - 'cell "原生已用数值 : 来源未提供" [ref=f2e644]':
                        - generic [ref=f2e645]:
                          - generic [ref=f2e646]: "原生已用数值 :"
                          - generic [ref=f2e647]: 来源未提供
              - group [ref=f2e648]:
                - generic "缺失来源与原因" [ref=f2e649]
        - generic "部门日期统计" [ref=f2e650]:
          - generic [ref=f2e654]:
            - generic [ref=f2e655]: 读取所选部门的单个原生 Tag，包含下级记录，不再相加祖先或子部门。日期采用原生标签，上海日界、币种和上报完整性尚未核验；金额仅供参考，不是当前预算消费、人民币费用或余额。
            - generic [ref=f2e656]:
              - generic [ref=f2e658]:
                - generic "部门统计起始日期" [ref=f2e660]: "部门统计起始日期 :"
                - textbox "部门统计起始日期" [ref=f2e664]: 2026-10-27
              - generic [ref=f2e666]:
                - generic "部门统计结束日期" [ref=f2e668]: "部门统计结束日期 :"
                - textbox "部门统计结束日期" [ref=f2e672]: 2026-11-02
              - button "查询部门日期" [ref=f2e673] [cursor=pointer]
            - generic [ref=f2e675]:
              - button "刷新部门统计" [ref=f2e677] [cursor=pointer]
              - generic [ref=f2e679]: 每 60 秒刷新，页面隐藏时暂停。修改统计日期不改变预算周期。
            - table [ref=f2e682]:
              - rowgroup [ref=f2e683]:
                - row [ref=f2e684]:
                  - 'cell "部门原生记录次数 : 0" [ref=f2e685]':
                    - generic [ref=f2e686]:
                      - generic [ref=f2e687]: "部门原生记录次数 :"
                      - generic [ref=f2e688]: "0"
                  - 'cell "部门原生调用成功率 : 不适用（记录次数为零）" [ref=f2e689]':
                    - generic [ref=f2e690]:
                      - generic [ref=f2e691]: "部门原生调用成功率 :"
                      - generic [ref=f2e692]: 不适用（记录次数为零）
                  - 'cell "部门输入 token : 0" [ref=f2e693]':
                    - generic [ref=f2e694]:
                      - generic [ref=f2e695]: "部门输入 token :"
                      - generic [ref=f2e696]: "0"
                - row [ref=f2e697]:
                  - 'cell "部门输出 token : 0" [ref=f2e698]':
                    - generic [ref=f2e699]:
                      - generic [ref=f2e700]: "部门输出 token :"
                      - generic [ref=f2e701]: "0"
                  - 'cell "部门缓存读取输入 token : 0" [ref=f2e702]':
                    - generic [ref=f2e703]:
                      - generic [ref=f2e704]: "部门缓存读取输入 token :"
                      - generic [ref=f2e705]: "0"
                  - 'cell "部门缓存创建输入 token : 0" [ref=f2e706]':
                    - generic [ref=f2e707]:
                      - generic [ref=f2e708]: "部门缓存创建输入 token :"
                      - generic [ref=f2e709]: "0"
                - row [ref=f2e710]:
                  - 'cell "部门原始金额（币种未核验） : 0" [ref=f2e711]':
                    - generic [ref=f2e712]:
                      - generic [ref=f2e713]: "部门原始金额（币种未核验） :"
                      - generic [ref=f2e714]: "0"
                  - 'cell "部门平均原始金额（币种未核验） : 不适用（记录次数为零）" [ref=f2e715]':
                    - generic [ref=f2e716]:
                      - generic [ref=f2e717]: "部门平均原始金额（币种未核验） :"
                      - generic [ref=f2e718]: 不适用（记录次数为零）
            - table [ref=f2e725]:
              - rowgroup [ref=f2e726]:
                - row [ref=f2e727]:
                  - columnheader "原生日期标签" [ref=f2e728]
                  - columnheader "原生次数" [ref=f2e729]
                  - columnheader "原生成功" [ref=f2e730]
                  - columnheader "原生失败" [ref=f2e731]
                  - columnheader "输入 token" [ref=f2e732]
                  - columnheader "输出 token" [ref=f2e733]
                  - columnheader "总 token" [ref=f2e734]
                  - columnheader "缓存读取输入 token" [ref=f2e735]
                  - columnheader "缓存创建输入 token" [ref=f2e736]
                  - columnheader "原始金额（币种未核验）" [ref=f2e737]
              - rowgroup [ref=f2e738]:
                - row [ref=f2e739]:
                  - cell "原生未返回日记录，不能据此认定零使用" [ref=f2e740]
            - generic [ref=f2e742]: 已读取 1 页；分页无原子快照，迟到数据和完整性未知。来源读取时间：2026-11-30T16:01:32.532687150Z
```

# Test source

```ts
  109 |               )
  110 |             );
  111 |           },
  112 |           { timeout: 45_000, message: 'Actual organization, Tag and User daily writer settle without SQL inserts' }
  113 |         )
  114 |         .toBe(true);
  115 |       for (const kind of ['organization', 'department', 'employee']) {
  116 |         expect(current[kind][0]).toMatchObject({
  117 |           successful: String(count),
  118 |           failed: '0',
  119 |           input_tokens: String(count * 10),
  120 |           output_tokens: String(count * 5)
  121 |         });
  122 |         expect(
  123 |           Math.abs(
  124 |             Number(current[kind][0].amount) -
  125 |               current.logs.reduce((sum: number, row: any) => sum + Number(row.amount), 0)
  126 |           )
  127 |         ).toBeLessThan(1e-12);
  128 |       }
  129 |       expect(current.keys).toEqual(cycleProof.initial.keys);
  130 |       return current;
  131 |     };
  132 |     proof.beforeNewRequest = await accounted(2);
  133 |     checkpoint('actual-pre-boundary-and-late-response-daily-writes-reach-original-start-date');
  134 | 
  135 |     await expect(desktopPage.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, {
  136 |       timeout: 30_000
  137 |     });
  138 |     await desktopPage
  139 |       .locator('[data-slot="codex-sidebar"]')
  140 |       .getByRole('button', { name: '新对话', exact: true })
  141 |       .click();
  142 |     await desktopPage.locator('[data-slot="model-selector-trigger"]').click();
  143 |     await desktopPage.getByRole('option', { name: modelName, exact: true }).click();
  144 |     await desktopPage.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  145 |     await desktopPage.getByRole('button', { name: '发送消息', exact: true }).click();
  146 |     await expect(desktopPage.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 60_000 });
  147 |     const settled = await accounted(3);
  148 |     const old = new Set(proof.beforeNewRequest.logs.map((row: any) => row.request_id));
  149 |     const fresh = settled.logs.filter((row: any) => !old.has(row.request_id));
  150 |     expect(fresh).toHaveLength(1);
  151 |     expect(shanghaiDay(fresh[0].start_time)).toBe(afterDay);
  152 |     expect(instant(fresh[0].start_time).toISOString().slice(0, 10)).toBe(nativeDay);
  153 |     expect(shanghaiDay(fresh[0].end_time)).toBe(afterDay);
  154 |     proof.afterNewRequest = settled;
  155 |     checkpoint('actual-post-Shanghai-midnight-request-still-belongs-to-original-native-date-label');
  156 | 
  157 |     // Read the actual native API before Java adaptation; never retain keys or per-key metadata.
  158 |     proof.nativeApi = JSON.parse(await deployment.compose([
  159 |       'exec', '-T', 'native-management', '/app/.venv/bin/python', '-c', `
  160 | import json,os,ssl,sys,urllib.request,urllib.parse,urllib.error
  161 | from decimal import Decimal
  162 | if os.environ.get('DASWORK_NATIVE_SESSION_CHAIN_TEST') != '1':
  163 |     raise RuntimeError('Owned native session fixture required')
  164 | target=json.load(sys.stdin)
  165 | diagnostic=json.load(open('/test-native/diagnostic-subject.json'))['organizationId']
  166 | context=ssl.create_default_context(cafile='/test-native/ca.crt')
  167 | fields=('api_requests','successful_requests','failed_requests','prompt_tokens','completion_tokens','total_tokens','spend')
  168 | def metrics(row,prefix=''):
  169 |     result={}
  170 |     for field in fields:
  171 |         name=field if field=='total_tokens' else prefix+field
  172 |         value=row.get(name)
  173 |         result[name]=value
  174 |         if field=='spend' and isinstance(value,(float,int)):
  175 |             result[name+'_decimal_scale']=max(0,-Decimal(str(value)).as_tuple().exponent)
  176 |     return result
  177 | def read(path,params,entity):
  178 |     request=urllib.request.Request('https://localhost:4000'+path+'?'+urllib.parse.urlencode(params),
  179 |         headers={'Authorization':'Bearer '+os.environ['LITELLM_MASTER_KEY']})
  180 |     try:
  181 |         response=urllib.request.urlopen(request,context=context,timeout=30)
  182 |     except urllib.error.HTTPError as error:
  183 |         body=json.load(error)
  184 |         return {'status':error.code,'defaultRouteNotFound':body=={'detail':'Not Found'},
  185 |             'hasErrorEnvelope':isinstance(body,dict) and isinstance(body.get('error'),dict)}
  186 |     with response:
  187 |         body=json.load(response)
  188 |         meta=body.get('metadata',{})
  189 |         return {'status':response.status,'metadata':{**metrics(meta,'total_'),
  190 |             **{k:meta.get(k) for k in ('page','total_pages','has_more','api_key_limit')}},
  191 |             'results':[{'date':r.get('date'),'metrics':metrics(r.get('metrics',{})),
  192 |                 'onlyExpectedEntity':set(r.get('breakdown',{}).get('entities',{}))=={entity}}
  193 |                 for r in body.get('results',[])]}
  194 | params={'start_date':target['startDate'],'end_date':target['endDate']}
  195 | print(json.dumps({'organization':read('/organization/daily/activity/aggregated',
  196 |     dict(params,organization_ids=target['organization'],exclude_organization_ids=diagnostic,api_key_limit=1),target['organization']),
  197 |     'department':read('/tag/daily/activity',dict(params,tags=target['department'],page=1,page_size=50),target['department'])}))
  198 | `
  199 |     ], JSON.stringify({ ...range, organization: owner.organization, department: owner.department })));
  200 | 
  201 |     const read = async (path: string, contract: string, params: Record<string, string>) => {
  202 |       const response = await fetch(
  203 |         deployment.baseURL + '/api/enterprise/ai' + path + '?' + new URLSearchParams(params),
  204 |         {
  205 |           headers: { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': contract },
  206 |           signal: AbortSignal.timeout(30_000)
  207 |         }
  208 |       );
> 209 |       expect(response.status, path).toBe(200);
      |                                     ^ Error: /overview
  210 |       return (await response.json()).data;
  211 |     };
  212 |     proof.overview = await read('/overview', 'LITELLM_NATIVE_V1', range);
  213 |     expect(proof.overview.nativeReference).toMatchObject({
  214 |       state: 'OBSERVED',
  215 |       dayBoundary: 'UNVERIFIED',
  216 |       currencyEvidence: 'UNVERIFIED',
  217 |       totals: { nativeCalls: '3', inputTokens: '30', outputTokens: '15', totalTokens: '45' }
  218 |     });
  219 |     expect(proof.overview.nativeReference.days).toHaveLength(1);
  220 |     expect(proof.overview.nativeReference.days[0]).toMatchObject({
  221 |       nativeDate: nativeDay,
  222 |       counters: { nativeCalls: '3' }
  223 |     });
  224 |     expect(proof.overview.shanghaiTrendState).toBe('UNAVAILABLE');
  225 |     expect(proof.overview.nativeCnyCost).toBeNull();
  226 |     proof.department = await read('/usage/departments/' + departmentId, 'LITELLM_NATIVE_DEPARTMENT_USAGE_V1', range);
  227 |     expect(proof.department).toMatchObject({
  228 |       state: 'OBSERVED',
  229 |       dayBoundary: 'UNVERIFIED',
  230 |       currencyEvidence: 'UNVERIFIED',
  231 |       nativeReference: { totals: { nativeCalls: '3', totalTokens: '45' } }
  232 |     });
  233 |     expect(proof.department.nativeReference.days).toHaveLength(1);
  234 |     expect(proof.department.nativeReference.days[0]).toMatchObject({
  235 |       nativeDate: nativeDay,
  236 |       counters: { nativeCalls: '3' }
  237 |     });
  238 |     const logs = async (startDate: string, endDate: string) =>
  239 |       read('/native-logs', 'LITELLM_NATIVE_LOGS_V1', {
  240 |         startDate,
  241 |         endDate,
  242 |         employeeId,
  243 |         departmentId,
  244 |         modelId,
  245 |         page: '1',
  246 |         pageSize: '20'
  247 |       }) as Promise<NativeLogView>;
  248 |     proof.logs = {
  249 |       before: await logs(nativeDay, nativeDay),
  250 |       after: await logs(afterDay, afterDay),
  251 |       all: await logs(nativeDay, afterDay)
  252 |     };
  253 |     expect(proof.logs.before.total).toBe(2);
  254 |     expect(proof.logs.after.total).toBe(1);
  255 |     expect(proof.logs.after.rows[0].nativeRequestId).toBe(fresh[0].request_id);
  256 |     const groups = proof.logs.all.deployments;
  257 |     expect(groups).toMatchObject({ state: 'OBSERVED', dateBasis: 'LOG_START_TIME_ASIA_SHANGHAI' });
  258 |     expect(groups.groups).toHaveLength(1);
  259 |     expect(groups.groups[0].deploymentId).toBe(owner.deployment);
  260 |     expect(groups.groups[0].days.map((day: any) => [day.shanghaiDate, day.metrics.logRows])).toEqual([
  261 |       [nativeDay, '2'],
  262 |       [afterDay, '1']
  263 |     ]);
  264 |     checkpoint('actual-private-Java-organization-Tag-native-dates-and-Shanghai-log-filters-do-not-mix');
  265 | 
  266 |     await managementPage.goto('/admin/home');
  267 |     await managementPage.getByLabel('原生记录起始日期', { exact: true }).fill(range.startDate);
  268 |     await managementPage.getByLabel('原生记录结束日期', { exact: true }).fill(range.endDate);
  269 |     await managementPage.getByRole('button', { name: '查询日期', exact: true }).click();
  270 |     await expect(managementPage.getByText('日期采用原生记录的日期标签，日界未核验。', { exact: false })).toBeVisible();
  271 |     await expect(
  272 |       managementPage.getByRole('img', {
  273 |         name: `原生请求次数趋势图，${range.startDate} 至 ${range.endDate}`,
  274 |         exact: true
  275 |       })
  276 |     ).toBeVisible();
  277 |     const nativeTable = managementPage.getByRole('table').filter({
  278 |       has: managementPage.getByRole('columnheader', { name: '原生日期标签', exact: true })
  279 |     });
  280 |     const nativeRow = nativeTable.getByRole('row').filter({
  281 |       has: managementPage.getByRole('cell', { name: nativeDay, exact: true })
  282 |     });
  283 |     await expect(nativeRow.getByRole('cell').nth(1)).toHaveText('3');
  284 |     await expect(nativeTable.getByRole('cell', { name: afterDay, exact: true })).toHaveCount(0);
  285 |     const response = managementPage.waitForResponse(
  286 |       r => new URL(r.url()).pathname.endsWith('/native-logs') && r.request().method() === 'GET'
  287 |     );
  288 |     await managementPage.getByRole('button', { name: /查询原生日志/ }).click();
  289 |     expect((await response).status()).toBe(200);
  290 |     const group = managementPage.getByRole('region', { name: '日志部署分组', exact: true });
  291 |     await expect(group).toContainText(owner.deployment);
  292 |     await group.getByRole('button', { name: '展开行', exact: true }).click();
  293 |     const detail = group.getByRole('region', { name: owner.deployment + '上海日期明细', exact: true });
  294 |     const dateRow = (date: string) =>
  295 |       detail.getByRole('row').filter({
  296 |         has: detail.getByRole('cell', { name: date, exact: true })
  297 |       });
  298 |     await expect(dateRow(nativeDay).getByRole('cell').nth(1)).toHaveText('2');
  299 |     await expect(dateRow(afterDay).getByRole('cell').nth(1)).toHaveText('1');
  300 |     await managementPage.screenshot({
  301 |       path: testInfo.outputPath('actual-native-daily-and-Shanghai-log-dates.png'),
  302 |       fullPage: true
  303 |     });
  304 |     checkpoint('actual-management-browser-keeps-native-trend-and-Shanghai-log-details-separate');
  305 | 
  306 |     const files = [
  307 |       'proxy/db/db_spend_update_writer.py',
  308 |       'proxy/management_endpoints/common_daily_activity.py',
  309 |       'repositories/daily_activity_sql.py',
```
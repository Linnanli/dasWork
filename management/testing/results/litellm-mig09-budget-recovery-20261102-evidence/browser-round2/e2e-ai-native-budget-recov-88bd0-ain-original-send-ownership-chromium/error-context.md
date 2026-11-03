# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-native-budget-recovery.spec.ts >> actual native budget ACK/read faults, restart and concurrent commands retain original send ownership
- Location: tests/e2e/ai-native-budget-recovery.spec.ts:8:1

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  getByRole('dialog', { name: '调整当前预算上限', exact: true })
Expected: 0
Received: 1
Timeout:  15000ms

Call log:
  - Expect "toHaveCount" getByRole('dialog', { name: '调整当前预算上限', exact: true }) with timeout 15000ms
  - waiting for getByRole('dialog', { name: '调整当前预算上限', exact: true })
    34 × locator resolved to 1 element
       - unexpected value "1"

```

# Page snapshot

```yaml
- generic [active] [ref=f1e1]:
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
          - menuitem "系统管理" [ref=f1e49] [cursor=pointer]
          - menuitem "系统监控" [ref=f1e55] [cursor=pointer]
          - menuitem "系统工具" [ref=f1e61] [cursor=pointer]
          - menuitem "测试菜单" [ref=f1e67] [cursor=pointer]
          - menuitem [ref=f1e73] [cursor=pointer]:
            - button "AI会话" [ref=f1e75]
          - menuitem [ref=f1e80] [cursor=pointer]:
            - button "PLUS官网" [ref=f1e82]
        - generic [ref=f1e87] [cursor=pointer]
    - generic [ref=f1e90]:
      - banner [ref=f1e91]
      - banner [ref=f1e92]:
        - generic [ref=f1e93]:
          - generic [ref=f1e95]:
            - img "logo" [ref=f1e96]
            - generic [ref=f1e97]: DasWork
          - generic [ref=f1e101]:
            - button "搜索菜单" [ref=f1e103] [cursor=pointer]:
              - img "search" [ref=f1e105]
            - button [ref=f1e110] [cursor=pointer]:
              - img "bell" [ref=f1e112]
            - button "查询操作" [ref=f1e116] [cursor=pointer]
            - button "Gitee" [ref=f1e119] [cursor=pointer]:
              - img "github" [ref=f1e121]
            - button "文档" [ref=f1e125] [cursor=pointer]:
              - img "question-circle" [ref=f1e127]
            - button "全屏" [ref=f1e132] [cursor=pointer]:
              - img "fullscreen" [ref=f1e134]
            - button "语言" [ref=f1e138] [cursor=pointer]:
              - img "global" [ref=f1e140]
            - button "布局大小" [ref=f1e144] [cursor=pointer]:
              - img "column-height" [ref=f1e146]
            - button "布局设置" [ref=f1e150] [cursor=pointer]:
              - img "setting" [ref=f1e152]
            - generic [ref=f1e155] [cursor=pointer]: 测试管理员 · 企业管理员
      - main [ref=f1e160]:
        - generic [ref=f1e161]:
          - generic [ref=f1e162]:
            - button "首页" [ref=f1e163] [cursor=pointer]
            - button "appstore 当前预算 close" [ref=f1e167] [cursor=pointer]:
              - img "appstore" [ref=f1e169]
              - generic [ref=f1e172]: 当前预算
              - img "close" [ref=f1e173]
          - button [ref=f1e176] [cursor=pointer]:
            - img "down" [ref=f1e178]
          - button "reload 刷新" [ref=f1e181] [cursor=pointer]:
            - img "reload" [ref=f1e183]
            - generic [ref=f1e186]: 刷新
        - main [ref=f1e188]:
          - heading "当前预算" [level=3] [ref=f1e189]
          - generic [ref=f1e190]: 查看当前业务对象适用的企业、全部祖先部门、直接部门及员工限制。仅显示当前原生来源。
          - generic [ref=f1e192]:
            - generic [ref=f1e193]:
              - generic [ref=f1e195]:
                - generic "业务对象类型" [ref=f1e197]
                - radiogroup [ref=f1e201]:
                  - generic [ref=f1e202] [cursor=pointer]:
                    - radio "企业" [ref=f1e204]
                    - generic [ref=f1e205]: 企业
                  - generic [ref=f1e206] [cursor=pointer]:
                    - radio "部门" [checked] [ref=f1e208]
                    - generic [ref=f1e209]: 部门
                  - generic [ref=f1e210] [cursor=pointer]:
                    - radio "员工" [ref=f1e212]
                    - generic [ref=f1e213]: 员工
              - generic [ref=f1e215]:
                - generic "可见部门" [ref=f1e217]
                - generic [ref=f1e221]:
                  - generic "RECOVERY-ACK · RECOVERY-ACK" [ref=f1e222]:
                    - text: RECOVERY-ACK · RECOVERY-ACK
                    - combobox "可见部门" [ref=f1e223]
                  - img "down" [ref=f1e225]
                  - button "Clear" [ref=f1e228] [cursor=pointer]:
                    - img "close-circle" [ref=f1e229]
            - generic [ref=f1e232]:
              - button "刷新来源" [ref=f1e234] [cursor=pointer]
              - generic [ref=f1e236]: 前台每 60 秒读取，页面隐藏时暂停。
          - generic [ref=f1e237]:
            - generic [ref=f1e239]:
              - generic [ref=f1e240]: 当前对象调额
              - button "刷新调额状态" [ref=f1e242] [cursor=pointer]
            - generic [ref=f1e244]:
              - table [ref=f1e247]:
                - rowgroup [ref=f1e248]:
                  - row [ref=f1e249]:
                    - 'cell "调额写入核验 : 未核验" [ref=f1e250]':
                      - generic [ref=f1e251]:
                        - generic [ref=f1e252]: "调额写入核验 :"
                        - generic [ref=f1e253]: 未核验
                    - 'cell "调额核验时间 : 未知" [ref=f1e254]':
                      - generic [ref=f1e255]:
                        - generic [ref=f1e256]: "调额核验时间 :"
                        - generic [ref=f1e257]: 未知
              - button "调整额度" [ref=f1e260] [cursor=pointer]
          - region "逐层预算" [ref=f1e262]:
            - generic [ref=f1e263]:
              - generic [ref=f1e264]: 当前预算来源
              - generic [ref=f1e267]:
                - table [ref=f1e270]:
                  - rowgroup [ref=f1e271]:
                    - row [ref=f1e272]:
                      - 'cell "来源 : LiteLLM 原生管理接口" [ref=f1e273]':
                        - generic [ref=f1e274]:
                          - generic [ref=f1e275]: "来源 :"
                          - generic [ref=f1e276]: LiteLLM 原生管理接口
                      - 'cell "读取时间 : 2026-11-02T02:47:32.980089758Z" [ref=f1e277]':
                        - generic [ref=f1e278]:
                          - generic [ref=f1e279]: "读取时间 :"
                          - generic [ref=f1e280]: 2026-11-02T02:47:32.980089758Z
                    - row [ref=f1e281]:
                      - 'cell "数据状态 : 部分来源已读取" [ref=f1e282]':
                        - generic [ref=f1e283]:
                          - generic [ref=f1e284]: "数据状态 :"
                          - generic [ref=f1e285]: 部分来源已读取
                      - 'cell "采集水位 : 未知" [ref=f1e286]':
                        - generic [ref=f1e287]:
                          - generic [ref=f1e288]: "采集水位 :"
                          - generic [ref=f1e289]: 未知
                    - row [ref=f1e290]:
                      - 'cell "数据完整性 : 未确认" [ref=f1e291]':
                        - generic [ref=f1e292]:
                          - generic [ref=f1e293]: "数据完整性 :"
                          - generic [ref=f1e294]: 未确认
                      - 'cell "已读取原生来源的层数 : 3 / 3" [ref=f1e295]':
                        - generic [ref=f1e296]:
                          - generic [ref=f1e297]: "已读取原生来源的层数 :"
                          - generic [ref=f1e298]: 3 / 3
                    - row [ref=f1e299]:
                      - 'cell "阻断来源 : 未接入，无法确认" [ref=f1e300]':
                        - generic [ref=f1e301]:
                          - generic [ref=f1e302]: "阻断来源 :"
                          - generic [ref=f1e303]: 未接入，无法确认
                      - 'cell "在途占用 : 未知" [ref=f1e304]':
                        - generic [ref=f1e305]:
                          - generic [ref=f1e306]: "在途占用 :"
                          - generic [ref=f1e307]: 未知
                    - row [ref=f1e308]:
                      - 'cell "精确可用余额 : 未知" [ref=f1e309]':
                        - generic [ref=f1e310]:
                          - generic [ref=f1e311]: "精确可用余额 :"
                          - generic [ref=f1e312]: 未知
                - generic [ref=f1e313]: 逐层限制共同适用；各层金额不能相加，也不能据此推算精确可用余额。当前展示只读来源，不代表执行 Key 已获准使用。
            - generic [ref=f1e314]:
              - generic [ref=f1e318]:
                - generic [ref=f1e319]: 测试企业
                - generic [ref=f1e320]: 企业
              - generic [ref=f1e322]:
                - table [ref=f1e325]:
                  - rowgroup [ref=f1e326]:
                    - row [ref=f1e327]:
                      - 'cell "上限 : 已设置上限，币种未核验" [ref=f1e328]':
                        - generic [ref=f1e329]:
                          - generic [ref=f1e330]: "上限 :"
                          - generic [ref=f1e331]: 已设置上限，币种未核验
                      - 'cell "原生绑定 : 已读取原生来源" [ref=f1e332]':
                        - generic [ref=f1e333]:
                          - generic [ref=f1e334]: "原生绑定 :"
                          - generic [ref=f1e335]: 已读取原生来源
                    - row [ref=f1e336]:
                      - 'cell "已用金额 : 未知" [ref=f1e337]':
                        - generic [ref=f1e338]:
                          - generic [ref=f1e339]: "已用金额 :"
                          - generic [ref=f1e340]: 未知
                      - 'cell "消费来源 : 企业原生计数器" [ref=f1e341]':
                        - generic [ref=f1e342]:
                          - generic [ref=f1e343]: "消费来源 :"
                          - generic [ref=f1e344]: 企业原生计数器
                    - row [ref=f1e345]:
                      - 'cell "来源核验 : 部分来源已读取" [ref=f1e346]':
                        - generic [ref=f1e347]:
                          - generic [ref=f1e348]: "来源核验 :"
                          - generic [ref=f1e349]: 部分来源已读取
                      - 'cell "本层读取时间 : 2026-11-02T02:47:32.599044227Z" [ref=f1e350]':
                        - generic [ref=f1e351]:
                          - generic [ref=f1e352]: "本层读取时间 :"
                          - generic [ref=f1e353]: 2026-11-02T02:47:32.599044227Z
                    - row [ref=f1e354]:
                      - 'cell "周期开始 : 未知" [ref=f1e355]':
                        - generic [ref=f1e356]:
                          - generic [ref=f1e357]: "周期开始 :"
                          - generic [ref=f1e358]: 未知
                      - 'cell "原生重置时间 : 2026-11-30T16:00:00Z" [ref=f1e359]':
                        - generic [ref=f1e360]:
                          - generic [ref=f1e361]: "原生重置时间 :"
                          - generic [ref=f1e362]: 2026-11-30T16:00:00Z
                    - row [ref=f1e363]:
                      - 'cell "周期时区 : Asia/Shanghai" [ref=f1e364]':
                        - generic [ref=f1e365]:
                          - generic [ref=f1e366]: "周期时区 :"
                          - generic [ref=f1e367]: Asia/Shanghai
                      - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f1e368]':
                        - generic [ref=f1e369]:
                          - generic [ref=f1e370]: "周期核验 :"
                          - generic [ref=f1e371]: 仅重置边界匹配，完整周期未核验
                    - row [ref=f1e372]:
                      - 'cell "写入同步 : 未核验" [ref=f1e373]':
                        - generic [ref=f1e374]:
                          - generic [ref=f1e375]: "写入同步 :"
                          - generic [ref=f1e376]: 未核验
                      - 'cell "在途占用 : 未知" [ref=f1e377]':
                        - generic [ref=f1e378]:
                          - generic [ref=f1e379]: "在途占用 :"
                          - generic [ref=f1e380]: 未知
                    - row [ref=f1e381]:
                      - 'cell "精确可用余额 : 未知" [ref=f1e382]':
                        - generic [ref=f1e383]:
                          - generic [ref=f1e384]: "精确可用余额 :"
                          - generic [ref=f1e385]: 未知
                - generic "未核验原生数值" [ref=f1e386]:
                  - strong [ref=f1e388]: 原生数值，币种未核验
                  - table [ref=f1e391]:
                    - rowgroup [ref=f1e392]:
                      - row [ref=f1e393]:
                        - 'cell "原生上限数值 : 100.0" [ref=f1e394]':
                          - generic [ref=f1e395]:
                            - generic [ref=f1e396]: "原生上限数值 :"
                            - generic [ref=f1e397]: "100.0"
                      - row [ref=f1e398]:
                        - 'cell "原生已用数值 : 0.0" [ref=f1e399]':
                          - generic [ref=f1e400]:
                            - generic [ref=f1e401]: "原生已用数值 :"
                            - generic [ref=f1e402]: "0.0"
                - group [ref=f1e403]:
                  - generic "缺失来源与原因" [ref=f1e404]
            - generic [ref=f1e405]:
              - generic [ref=f1e409]:
                - generic [ref=f1e410]: 测试企业
                - generic [ref=f1e411]: 祖先部门
              - generic [ref=f1e413]:
                - table [ref=f1e416]:
                  - rowgroup [ref=f1e417]:
                    - row [ref=f1e418]:
                      - 'cell "上限 : 已设置上限，币种未核验" [ref=f1e419]':
                        - generic [ref=f1e420]:
                          - generic [ref=f1e421]: "上限 :"
                          - generic [ref=f1e422]: 已设置上限，币种未核验
                      - 'cell "原生绑定 : 已读取原生来源" [ref=f1e423]':
                        - generic [ref=f1e424]:
                          - generic [ref=f1e425]: "原生绑定 :"
                          - generic [ref=f1e426]: 已读取原生来源
                    - row [ref=f1e427]:
                      - 'cell "已用金额 : 未知" [ref=f1e428]':
                        - generic [ref=f1e429]:
                          - generic [ref=f1e430]: "已用金额 :"
                          - generic [ref=f1e431]: 未知
                      - 'cell "消费来源 : 来源未提供" [ref=f1e432]':
                        - generic [ref=f1e433]:
                          - generic [ref=f1e434]: "消费来源 :"
                          - generic [ref=f1e435]: 来源未提供
                    - row [ref=f1e436]:
                      - 'cell "来源核验 : 部分来源已读取" [ref=f1e437]':
                        - generic [ref=f1e438]:
                          - generic [ref=f1e439]: "来源核验 :"
                          - generic [ref=f1e440]: 部分来源已读取
                      - 'cell "本层读取时间 : 2026-11-02T02:47:32.672154616Z" [ref=f1e441]':
                        - generic [ref=f1e442]:
                          - generic [ref=f1e443]: "本层读取时间 :"
                          - generic [ref=f1e444]: 2026-11-02T02:47:32.672154616Z
                    - row [ref=f1e445]:
                      - 'cell "周期开始 : 未知" [ref=f1e446]':
                        - generic [ref=f1e447]:
                          - generic [ref=f1e448]: "周期开始 :"
                          - generic [ref=f1e449]: 未知
                      - 'cell "原生重置时间 : 2026-11-30T16:00:00Z" [ref=f1e450]':
                        - generic [ref=f1e451]:
                          - generic [ref=f1e452]: "原生重置时间 :"
                          - generic [ref=f1e453]: 2026-11-30T16:00:00Z
                    - row [ref=f1e454]:
                      - 'cell "周期时区 : Asia/Shanghai" [ref=f1e455]':
                        - generic [ref=f1e456]:
                          - generic [ref=f1e457]: "周期时区 :"
                          - generic [ref=f1e458]: Asia/Shanghai
                      - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f1e459]':
                        - generic [ref=f1e460]:
                          - generic [ref=f1e461]: "周期核验 :"
                          - generic [ref=f1e462]: 仅重置边界匹配，完整周期未核验
                    - row [ref=f1e463]:
                      - 'cell "写入同步 : 未核验" [ref=f1e464]':
                        - generic [ref=f1e465]:
                          - generic [ref=f1e466]: "写入同步 :"
                          - generic [ref=f1e467]: 未核验
                      - 'cell "在途占用 : 未知" [ref=f1e468]':
                        - generic [ref=f1e469]:
                          - generic [ref=f1e470]: "在途占用 :"
                          - generic [ref=f1e471]: 未知
                    - row [ref=f1e472]:
                      - 'cell "精确可用余额 : 未知" [ref=f1e473]':
                        - generic [ref=f1e474]:
                          - generic [ref=f1e475]: "精确可用余额 :"
                          - generic [ref=f1e476]: 未知
                - generic "未核验原生数值" [ref=f1e477]:
                  - strong [ref=f1e479]: 原生数值，币种未核验
                  - table [ref=f1e482]:
                    - rowgroup [ref=f1e483]:
                      - row [ref=f1e484]:
                        - 'cell "原生上限数值 : 100.0" [ref=f1e485]':
                          - generic [ref=f1e486]:
                            - generic [ref=f1e487]: "原生上限数值 :"
                            - generic [ref=f1e488]: "100.0"
                      - row [ref=f1e489]:
                        - 'cell "原生已用数值 : 来源未提供" [ref=f1e490]':
                          - generic [ref=f1e491]:
                            - generic [ref=f1e492]: "原生已用数值 :"
                            - generic [ref=f1e493]: 来源未提供
                - group [ref=f1e494]:
                  - generic "缺失来源与原因" [ref=f1e495]
            - generic [ref=f1e496]:
              - generic [ref=f1e500]:
                - generic [ref=f1e501]: RECOVERY-ACK
                - generic [ref=f1e502]: 直接部门
              - generic [ref=f1e504]:
                - table [ref=f1e507]:
                  - rowgroup [ref=f1e508]:
                    - row [ref=f1e509]:
                      - 'cell "上限 : 已设置上限，币种未核验" [ref=f1e510]':
                        - generic [ref=f1e511]:
                          - generic [ref=f1e512]: "上限 :"
                          - generic [ref=f1e513]: 已设置上限，币种未核验
                      - 'cell "原生绑定 : 已读取原生来源" [ref=f1e514]':
                        - generic [ref=f1e515]:
                          - generic [ref=f1e516]: "原生绑定 :"
                          - generic [ref=f1e517]: 已读取原生来源
                    - row [ref=f1e518]:
                      - 'cell "已用金额 : 未知" [ref=f1e519]':
                        - generic [ref=f1e520]:
                          - generic [ref=f1e521]: "已用金额 :"
                          - generic [ref=f1e522]: 未知
                      - 'cell "消费来源 : 来源未提供" [ref=f1e523]':
                        - generic [ref=f1e524]:
                          - generic [ref=f1e525]: "消费来源 :"
                          - generic [ref=f1e526]: 来源未提供
                    - row [ref=f1e527]:
                      - 'cell "来源核验 : 部分来源已读取" [ref=f1e528]':
                        - generic [ref=f1e529]:
                          - generic [ref=f1e530]: "来源核验 :"
                          - generic [ref=f1e531]: 部分来源已读取
                      - 'cell "本层读取时间 : 2026-11-02T02:47:32.746248282Z" [ref=f1e532]':
                        - generic [ref=f1e533]:
                          - generic [ref=f1e534]: "本层读取时间 :"
                          - generic [ref=f1e535]: 2026-11-02T02:47:32.746248282Z
                    - row [ref=f1e536]:
                      - 'cell "周期开始 : 未知" [ref=f1e537]':
                        - generic [ref=f1e538]:
                          - generic [ref=f1e539]: "周期开始 :"
                          - generic [ref=f1e540]: 未知
                      - 'cell "原生重置时间 : 2026-11-30T16:00:00Z" [ref=f1e541]':
                        - generic [ref=f1e542]:
                          - generic [ref=f1e543]: "原生重置时间 :"
                          - generic [ref=f1e544]: 2026-11-30T16:00:00Z
                    - row [ref=f1e545]:
                      - 'cell "周期时区 : Asia/Shanghai" [ref=f1e546]':
                        - generic [ref=f1e547]:
                          - generic [ref=f1e548]: "周期时区 :"
                          - generic [ref=f1e549]: Asia/Shanghai
                      - 'cell "周期核验 : 仅重置边界匹配，完整周期未核验" [ref=f1e550]':
                        - generic [ref=f1e551]:
                          - generic [ref=f1e552]: "周期核验 :"
                          - generic [ref=f1e553]: 仅重置边界匹配，完整周期未核验
                    - row [ref=f1e554]:
                      - 'cell "写入同步 : 未核验" [ref=f1e555]':
                        - generic [ref=f1e556]:
                          - generic [ref=f1e557]: "写入同步 :"
                          - generic [ref=f1e558]: 未核验
                      - 'cell "在途占用 : 未知" [ref=f1e559]':
                        - generic [ref=f1e560]:
                          - generic [ref=f1e561]: "在途占用 :"
                          - generic [ref=f1e562]: 未知
                    - row [ref=f1e563]:
                      - 'cell "精确可用余额 : 未知" [ref=f1e564]':
                        - generic [ref=f1e565]:
                          - generic [ref=f1e566]: "精确可用余额 :"
                          - generic [ref=f1e567]: 未知
                - generic "未核验原生数值" [ref=f1e568]:
                  - strong [ref=f1e570]: 原生数值，币种未核验
                  - table [ref=f1e573]:
                    - rowgroup [ref=f1e574]:
                      - row [ref=f1e575]:
                        - 'cell "原生上限数值 : 100.0" [ref=f1e576]':
                          - generic [ref=f1e577]:
                            - generic [ref=f1e578]: "原生上限数值 :"
                            - generic [ref=f1e579]: "100.0"
                      - row [ref=f1e580]:
                        - 'cell "原生已用数值 : 来源未提供" [ref=f1e581]':
                          - generic [ref=f1e582]:
                            - generic [ref=f1e583]: "原生已用数值 :"
                            - generic [ref=f1e584]: 来源未提供
                - group [ref=f1e585]:
                  - generic "缺失来源与原因" [ref=f1e586]
          - generic "部门日期统计" [ref=f1e587]:
            - generic [ref=f1e591]:
              - generic [ref=f1e592]: 读取所选部门的单个原生 Tag，包含下级记录，不再相加祖先或子部门。日期采用原生标签，上海日界、币种和上报完整性尚未核验；金额仅供参考，不是当前预算消费、人民币费用或余额。
              - generic [ref=f1e593]:
                - generic [ref=f1e595]:
                  - generic "部门统计起始日期" [ref=f1e597]: "部门统计起始日期 :"
                  - textbox "部门统计起始日期" [ref=f1e601]: 2026-10-27
                - generic [ref=f1e603]:
                  - generic "部门统计结束日期" [ref=f1e605]: "部门统计结束日期 :"
                  - textbox "部门统计结束日期" [ref=f1e609]: 2026-11-02
                - button "查询部门日期" [ref=f1e610] [cursor=pointer]
              - generic [ref=f1e612]:
                - button "刷新部门统计" [ref=f1e614] [cursor=pointer]
                - generic [ref=f1e616]: 每 60 秒刷新，页面隐藏时暂停。修改统计日期不改变预算周期。
              - alert [ref=f1e617]:
                - generic [ref=f1e618]:
                  - generic [ref=f1e619]: 部门原生统计来源未知
                  - generic [ref=f1e620]: 统计范围尚未完成隔离核验，请联系企业管理员。
  - generic [ref=f1e621]:
    - dialog "调整当前预算上限":
      - generic [ref=f1e622]:
        - button "关闭" [ref=f1e623] [cursor=pointer]:
          - generic "关闭" [ref=f1e624]:
            - img "close" [ref=f1e625]
        - generic [ref=f1e628]: 调整当前预算上限
        - generic [ref=f1e631]:
          - alert [ref=f1e632]:
            - generic [ref=f1e633]:
              - generic [ref=f1e634]: 原生数值，币种未核验
              - generic [ref=f1e635]: 目标结算币种为 CNY，当前原生费用币种尚未核验。本操作只改变上限，不重置已用数值或周期。
          - table [ref=f1e638]:
            - rowgroup [ref=f1e639]:
              - row [ref=f1e640]:
                - 'cell "业务对象 : DEPARTMENT · 2117086120416706560 · RECOVERY-ACK" [ref=f1e641]':
                  - generic [ref=f1e642]:
                    - generic [ref=f1e643]: "业务对象 :"
                    - generic [ref=f1e644]: DEPARTMENT · 2117086120416706560 · RECOVERY-ACK
              - row [ref=f1e645]:
                - 'cell "原生上限数值 : 100.0" [ref=f1e646]':
                  - generic [ref=f1e647]:
                    - generic [ref=f1e648]: "原生上限数值 :"
                    - generic [ref=f1e649]: "100.0"
              - row [ref=f1e650]:
                - 'cell "原生已用数值 : 未知" [ref=f1e651]':
                  - generic [ref=f1e652]:
                    - generic [ref=f1e653]: "原生已用数值 :"
                    - generic [ref=f1e654]: 未知
              - row [ref=f1e655]:
                - 'cell "原生重置时间 : 2026-11-30T16:00:00Z" [ref=f1e656]':
                  - generic [ref=f1e657]:
                    - generic [ref=f1e658]: "原生重置时间 :"
                    - generic [ref=f1e659]: 2026-11-30T16:00:00Z
              - row [ref=f1e660]:
                - 'cell "当前版本 : 1" [ref=f1e661]':
                  - generic [ref=f1e662]:
                    - generic [ref=f1e663]: "当前版本 :"
                    - generic [ref=f1e664]: "1"
          - alert [ref=f1e665]:
            - generic [ref=f1e666]: 回执与原意图不符，请继续查询原编号。
          - alert [ref=f1e668]:
            - generic [ref=f1e669]:
              - generic [ref=f1e670]: 提交结果待确认，只查询原编号
              - generic [ref=f1e671]:
                - generic [ref=f1e672]:
                  - text: 12f19f74-22a0-4895-a6f6-e136c86accd7
                  - button "复制" [ref=f1e674] [cursor=pointer]:
                    - img "copy" [ref=f1e675]
                - button "查询原操作结果" [ref=f1e678] [cursor=pointer]
          - generic [ref=f1e680]:
            - generic [ref=f1e682]:
              - generic "上限动作" [ref=f1e684]: "* 上限动作"
              - radiogroup [ref=f1e688]:
                - generic [ref=f1e689]:
                  - generic:
                    - radio "设置上限（含零预算）" [checked] [disabled]
                  - generic [ref=f1e690]: 设置上限（含零预算）
                - generic [ref=f1e691]:
                  - generic:
                    - radio "移除此层上限" [disabled]
                  - generic [ref=f1e692]: 移除此层上限
            - generic [ref=f1e694]:
              - generic "新上限（原生数值）" [ref=f1e696]: "* 新上限（原生数值）"
              - generic [ref=f1e697]:
                - textbox "* 新上限（原生数值）" [disabled] [ref=f1e700]: "20"
                - generic [ref=f1e701]: 0 表示零预算；移除此层上限需明确选择移除，其他层仍会约束。零预算的请求限制遵循原生行为。
            - generic [ref=f1e704]:
              - generic "操作原因" [ref=f1e706]: "* 操作原因"
              - textbox "* 操作原因" [disabled] [ref=f1e710]: 明确实际原生预算恢复联验
          - region "调额影响预览" [ref=f1e711]:
            - generic [ref=f1e712]: 预览到期：2026-11-02T02:52:34.687919912Z。新意图：20。
            - alert [ref=f1e713]:
              - generic [ref=f1e714]:
                - generic [ref=f1e715]: 降低上限可能立即阻断后续请求
                - generic [ref=f1e716]: 允许将上限调至低于当前已用数值。预览不能推算精确余额；已阻断任务不会自动恢复。
            - generic [ref=f1e717]:
              - generic:
                - checkbox "我已核对业务对象、上限动作及当前来源限制" [checked] [disabled]
              - generic [ref=f1e718]: 我已核对业务对象、上限动作及当前来源限制
        - generic [ref=f1e720]:
          - button "关 闭" [ref=f1e722] [cursor=pointer]
          - generic [ref=f1e725]:
            - button "预览影响" [disabled] [ref=f1e727]
            - button "确认提交调额" [disabled] [ref=f1e729]
```

# Test source

```ts
  38  |       headers: {
  39  |         'Content-Type': 'application/json',
  40  |         'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1',
  41  |         Authorization: 'Bearer ' + admin.token
  42  |       },
  43  |       body: body === undefined ? undefined : JSON.stringify(body),
  44  |       signal: AbortSignal.timeout(60_000)
  45  |     });
  46  |     const value = await response.json();
  47  |     expect(response.status, method + ' ' + path + ': ' + (value.errorCode ?? value.code)).toBe(expected);
  48  |     return expected >= 400 ? value : value.data;
  49  |   };
  50  |   const operation = (id: string) => api<OperationView>('GET', '/ai/operations/' + id);
  51  |   const waitState = async (id: string, state: string) => {
  52  |     await expect.poll(async () => (await operation(id)).state, { timeout: 45_000 }).toBe(state);
  53  |     return operation(id);
  54  |   };
  55  |   const path = (id: string) => '/ai/budgets/DEPARTMENT/' + id;
  56  |   const control = (id: string) =>
  57  |     api<{ version: string; writeState: string; cacheState: string; operationId: string | null }>(
  58  |       'GET',
  59  |       path(id) + '/control'
  60  |     );
  61  |   const provision = async (subject: string, id: string) => {
  62  |     const created = await api<any>(
  63  |       'POST',
  64  |       '/ai/native-subjects',
  65  |       {
  66  |         ...contract,
  67  |         commandId: randomUUID(),
  68  |         reason: '明确隔离预算恢复主体',
  69  |         subject,
  70  |         subjectId: id,
  71  |         initialBudgetAction: 'LIMIT',
  72  |         initialLimit: '100'
  73  |       },
  74  |       201
  75  |     );
  76  |     await api(
  77  |       'POST',
  78  |       '/ai/native-subjects/' + created.id + ':provision',
  79  |       { ...contract, commandId: randomUUID(), expectedVersion: created.version, reason: '明确原生预算初始化' },
  80  |       202
  81  |     );
  82  |     await expect
  83  |       .poll(async () => (await api<any>('GET', '/ai/native-subjects/' + created.id)).subject.state, { timeout: 45_000 })
  84  |       .toBe('VERIFIED');
  85  |     return created.id as string;
  86  |   };
  87  |   const mapping = async (id: string) => {
  88  |     expect(id).toMatch(/^[1-9][0-9]*$/);
  89  |     const nativeId = await deployment.sql(
  90  |       "select native_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" + id
  91  |     );
  92  |     expect(nativeId).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  93  |     return nativeId;
  94  |   };
  95  |   const intent = async (id: string) => {
  96  |     expect(id).toMatch(/^[a-f0-9-]{36}$/);
  97  |     return JSON.parse(
  98  |       await deployment.sql(`select json_build_object('operationId',operation_id,'sendState',send_state,
  99  |       'sendClaim',send_claim,'writeAckPresent',write_ack_at is not null,'lastCheck',last_check_state,'baseline',baseline)
  100 |       from enterprise_ai_native_budget_intent where operation_id='${id}'`)
  101 |     );
  102 |   };
  103 |   const nativeFacts = async (id: string) =>
  104 |     JSON.parse(
  105 |       await deployment.nativeSql(`select json_build_object(
  106 |     'nativeId',t.tag_name,'budgetId',t.budget_id,'duration',b.budget_duration,'resetAt',b.budget_reset_at::text,
  107 |     'maxBudget',b.max_budget::numeric(38,18)::text) from "LiteLLM_TagTable" t join "LiteLLM_BudgetTable" b using(budget_id)
  108 |     where t.tag_name='${id}'`)
  109 |     );
  110 |   const writes = async (nativeId: string) =>
  111 |     (await deployment.budgetRecoveryObservations()).filter(row => row.nativeId === nativeId && row.action === 'WRITE');
  112 |   const unchangedCycle = (before: any, after: any) => {
  113 |     expect(after.budgetId).toBe(before.budgetId);
  114 |     expect(after.duration).toBe(before.duration);
  115 |     expect(after.resetAt).toBe(before.resetAt);
  116 |   };
  117 |   const open = (id: string, operationId?: string) =>
  118 |     page.goto(
  119 |       '/admin/budgets?subjectType=DEPARTMENT&subjectId=' + id + (operationId ? '&operationId=' + operationId : '')
  120 |     );
  121 |   const submit = async (id: string, amount: string) => {
  122 |     await open(id);
  123 |     await page.getByRole('button', { name: '调整额度', exact: true }).click();
  124 |     const dialog = page.getByRole('dialog', { name: '调整当前预算上限', exact: true });
  125 |     await dialog.getByLabel('新上限（原生数值）', { exact: true }).fill(amount);
  126 |     await dialog.getByLabel('操作原因', { exact: true }).fill('明确实际原生预算恢复联验');
  127 |     await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  128 |     await dialog.getByRole('checkbox').check();
  129 |     const result = page.waitForResponse(
  130 |       r => new URL(r.url()).pathname.endsWith(path(id) + ':adjust') && r.request().method() === 'POST'
  131 |     );
  132 |     await dialog.getByRole('button', { name: '确认提交调额', exact: true }).click();
  133 |     const response = await result;
  134 |     expect(response.status()).toBe(202);
  135 |     const payload = response.request().postDataJSON();
  136 |     const receipt = (await response.json()).data as AiAccepted;
  137 |     expect(receipt.commandId).toBe(payload.commandId);
> 138 |     await expect(dialog).toHaveCount(0);
      |                          ^ Error: expect(locator).toHaveCount(expected) failed
  139 |     return { payload, receipt };
  140 |   };
  141 |   const recover = async (id: string, operationId: string) => {
  142 |     await open(id, operationId);
  143 |     await page.getByRole('button', { name: '只核对原调额结果', exact: true }).click();
  144 |     const dialog = page.getByRole('dialog', { name: '只核对原调额结果', exact: true });
  145 |     await dialog.getByLabel('操作原因', { exact: true }).fill('明确核对原编号，禁止重发');
  146 |     const result = page.waitForResponse(
  147 |       r =>
  148 |         new URL(r.url()).pathname.endsWith('/operations/' + operationId + '/recover') && r.request().method() === 'POST'
  149 |     );
  150 |     await dialog.getByRole('button', { name: '确认本次动作', exact: true }).click();
  151 |     const response = await result;
  152 |     expect(response.status()).toBe(202);
  153 |     expect(response.request().postDataJSON().mode).toBe('RECONCILE');
  154 |     await expect(dialog).toHaveCount(0);
  155 |   };
  156 |   const blocked = async (id: string) => {
  157 |     const current = await control(id);
  158 |     const preview = await api<any>('POST', path(id) + ':preview', {
  159 |       ...contract,
  160 |       expectedVersion: current.version,
  161 |       action: 'LIMIT',
  162 |       maxBudget: '90'
  163 |     });
  164 |     expect(preview.blockedReasons).toContain('BUDGET_OPERATION_IN_PROGRESS');
  165 |     const denial = await api<any>(
  166 |       'POST',
  167 |       path(id) + ':adjust',
  168 |       {
  169 |         ...contract,
  170 |         commandId: randomUUID(),
  171 |         expectedVersion: current.version,
  172 |         action: 'LIMIT',
  173 |         maxBudget: '90',
  174 |         previewId: preview.previewId,
  175 |         reason: '核对新命令不能越过未知原操作'
  176 |       },
  177 |       422
  178 |     );
  179 |     expect(denial.errorCode).toBe('IMPACT_BLOCKED');
  180 |   };
  181 |   try {
  182 |     const ack = await admin.department('RECOVERY-ACK');
  183 |     const unknown = await admin.department('RECOVERY-UNKNOWN');
  184 |     const concurrent = await admin.department('RECOVERY-CONCURRENT');
  185 |     await provision('ORGANIZATION', '1');
  186 |     const rootId = await deployment.sql('select root_dept_id::text from enterprise_instance where id=1');
  187 |     await provision('DEPARTMENT', rootId);
  188 |     for (const target of [ack, unknown, concurrent]) await provision('DEPARTMENT', target.id);
  189 |     await loginPage(page, 'test.admin');
  190 |     checkpoint('real-native-budget-subjects-and-browser-ready');
  191 | 
  192 |     const ackNative = await mapping(ack.id);
  193 |     const ackBefore = await nativeFacts(ackNative);
  194 |     await deployment.setBudgetRecoveryFault({ nativeId: ackNative, mode: 'READ_AFTER_WRITE' });
  195 |     const first = await submit(ack.id, '20');
  196 |     await waitState(first.receipt.operationId, 'UNKNOWN');
  197 |     const firstIntent = await intent(first.receipt.operationId);
  198 |     expect(firstIntent).toMatchObject({ sendState: 'SEND_CLAIMED', writeAckPresent: true, lastCheck: 'UNKNOWN' });
  199 |     expect((await control(ack.id)).writeState).toBe('ACKNOWLEDGED');
  200 |     expect(await writes(ackNative)).toEqual([
  201 |       { nativeId: ackNative, action: 'WRITE', nativeStatus: 200, deliveredStatus: 200, injected: false }
  202 |     ]);
  203 |     await blocked(ack.id);
  204 |     const ackAfterWrite = await nativeFacts(ackNative);
  205 |     expect(Number(ackAfterWrite.maxBudget)).toBe(20);
  206 |     unchangedCycle(ackBefore, ackAfterWrite);
  207 |     await deployment.restartBackend();
  208 |     await deployment.waitReady();
  209 |     expect(await intent(first.receipt.operationId)).toEqual(firstIntent);
  210 |     await deployment.setBudgetRecoveryFault(null);
  211 |     await recover(ack.id, first.receipt.operationId);
  212 |     await waitState(first.receipt.operationId, 'SUCCEEDED');
  213 |     await page.getByRole('button', { name: '刷新原调额进度', exact: true }).click();
  214 |     await expect(page.getByText('额度已更新', { exact: true })).toBeVisible();
  215 |     expect(await writes(ackNative)).toHaveLength(1);
  216 |     const recoveredIntent = await intent(first.receipt.operationId);
  217 |     expect(recoveredIntent.sendClaim).toBe(firstIntent.sendClaim);
  218 |     expect(recoveredIntent.baseline).toEqual(firstIntent.baseline);
  219 |     const second = await submit(ack.id, '30');
  220 |     await waitState(second.receipt.operationId, 'SUCCEEDED');
  221 |     expect((await control(ack.id)).cacheState).toBe('UNKNOWN');
  222 |     expect((await control(ack.id)).operationId).toBe(second.receipt.operationId);
  223 |     expect(await api('POST', path(ack.id) + ':adjust', first.payload, 202)).toEqual(first.receipt);
  224 |     const old = await operation(first.receipt.operationId);
  225 |     expect(old.allowedActions).toEqual([]);
  226 |     const oldDenial = await api<any>(
  227 |       'POST',
  228 |       '/ai/operations/' + old.id + '/recover',
  229 |       { commandId: randomUUID(), reason: '旧成功不能重新取得发送权', expectedVersion: old.version, mode: 'RECONCILE' },
  230 |       409
  231 |     );
  232 |     expect(oldDenial.errorCode).toBe('RECOVERY_ACTION_NOT_ALLOWED');
  233 |     expect((await control(ack.id)).operationId).toBe(second.receipt.operationId);
  234 |     const ackFinal = await nativeFacts(ackNative);
  235 |     expect(Number(ackFinal.maxBudget)).toBe(30);
  236 |     unchangedCycle(ackBefore, ackFinal);
  237 |     expect(await writes(ackNative)).toHaveLength(2);
  238 |     proof.ackReadRecovery = {
```
# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop daily writer and Java distinguish native date labels from Shanghai log dates
- Location: tests/e2e/desktop-native-session.spec.ts:40:1

# Error details

```
Error: Isolated Docker compose failed (1): Traceback (most recent call last):
  File "<string>", line 31, in <module>
    print(json.dumps({'organization':read('/organization/daily/activity/aggregated',
                                     ~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
        dict(params,organization_ids=target['organization'],exclude_organization_ids=diagnostic,api_key_limit=1),target['organization']),
        ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "<string>", line 22, in read
    with urllib.request.urlopen(request,context=context,timeout=30) as response:
         ~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "/usr/lib/python3.13/urllib/request.py", line 189, in urlopen
    return opener.open(url, data, timeout)
           ~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^
  File "/usr/lib/python3.13/urllib/request.py", line 495, in open
    response = meth(req, response)
  File "/usr/lib/python3.13/urllib/request.py", line 604, in http_response
    response = self.parent.error(
        'http', request, response, code, msg, hdrs)
  File "/usr/lib/python3.13/urllib/request.py", line 533, in error
    return self._call_chain(*args)
           ~~~~~~~~~~~~~~~~^^^^^^^
  File "/usr/lib/python3.13/urllib/request.py", line 466, in _call_chain
    result = func(*args)
  File "/usr/lib/python3.13/urllib/request.py", line 613, in http_error_default
    raise HTTPError(req.full_url, code, msg, hdrs, fp)
urllib.error.HTTPError: HTTP Error 404: Not Found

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
                  - 'cell "调额写入核验 : 尚未发送" [ref=f2e250]':
                    - generic [ref=f2e251]:
                      - generic [ref=f2e252]: "调额写入核验 :"
                      - generic [ref=f2e253]: 尚未发送
                  - 'cell "调额核验时间 : 未知" [ref=f2e254]':
                    - generic [ref=f2e255]:
                      - generic [ref=f2e256]: "调额核验时间 :"
                      - generic [ref=f2e257]: 未知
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
                  - 'cell "原调额操作 : 9fc12c3e-4145-40d2-8f54-73a615cb87dd 复制" [ref=f2e287]':
                    - generic [ref=f2e288]:
                      - generic [ref=f2e289]: "原调额操作 :"
                      - generic [ref=f2e291]:
                        - text: 9fc12c3e-4145-40d2-8f54-73a615cb87dd
                        - button "复制" [ref=f2e293] [cursor=pointer]:
                          - img "copy" [ref=f2e294]
                  - 'cell "原提交编号 : a55cead7-f563-43ca-885e-36e076d03d13 复制" [ref=f2e297]':
                    - generic [ref=f2e298]:
                      - generic [ref=f2e299]: "原提交编号 :"
                      - generic [ref=f2e301]:
                        - text: a55cead7-f563-43ca-885e-36e076d03d13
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
                  - 'cell "读取记录时间 : 2026-11-30T16:00:22.802558Z" [ref=f2e321]':
                    - generic [ref=f2e322]:
                      - generic [ref=f2e323]: "读取记录时间 :"
                      - generic [ref=f2e324]: 2026-11-30T16:00:22.802558Z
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
                    - 'cell "读取时间 : 2026-11-30T16:00:22.547359971Z" [ref=f2e340]':
                      - generic [ref=f2e341]:
                        - generic [ref=f2e342]: "读取时间 :"
                        - generic [ref=f2e343]: 2026-11-30T16:00:22.547359971Z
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
                    - 'cell "本层读取时间 : 2026-11-30T16:00:22.320228862Z" [ref=f2e413]':
                      - generic [ref=f2e414]:
                        - generic [ref=f2e415]: "本层读取时间 :"
                        - generic [ref=f2e416]: 2026-11-30T16:00:22.320228862Z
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
                    - 'cell "本层读取时间 : 2026-11-30T16:00:22.381079772Z" [ref=f2e504]':
                      - generic [ref=f2e505]:
                        - generic [ref=f2e506]: "本层读取时间 :"
                        - generic [ref=f2e507]: 2026-11-30T16:00:22.381079772Z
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
                    - 'cell "本层读取时间 : 2026-11-30T16:00:22.442162106Z" [ref=f2e595]':
                      - generic [ref=f2e596]:
                        - generic [ref=f2e597]: "本层读取时间 :"
                        - generic [ref=f2e598]: 2026-11-30T16:00:22.442162106Z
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
                    - 'cell "写入同步 : 尚未发送" [ref=f2e618]':
                      - generic [ref=f2e619]:
                        - generic [ref=f2e620]: "写入同步 :"
                        - generic [ref=f2e621]: 尚未发送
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
                      - 'cell "原生上限数值 : 1.0" [ref=f2e639]':
                        - generic [ref=f2e640]:
                          - generic [ref=f2e641]: "原生上限数值 :"
                          - generic [ref=f2e642]: "1.0"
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
            - alert [ref=f2e680]:
              - generic [ref=f2e681]:
                - generic [ref=f2e682]: 部门原生统计来源未知
                - generic [ref=f2e683]: 原生统计服务暂时不可用，请稍后重试。
```

# Test source

```ts
  1   | import { test as base, expect, type Page } from '@playwright/test';
  2   | import ExcelJS from 'exceljs';
  3   | import { spawn } from 'node:child_process';
  4   | import { randomBytes, randomUUID } from 'node:crypto';
  5   | import { access, readFile, readdir } from 'node:fs/promises';
  6   | import { fileURLToPath } from 'node:url';
  7   | 
  8   | type Data = Record<string, any>;
  9   | const root = fileURLToPath(new URL('../../../', import.meta.url));
  10  | export const password = '测试 密码 ' + randomBytes(12).toString('hex') + ' !';
  11  | export const command = (fields: Data = {}) => ({
  12  |   commandId: randomUUID(),
  13  |   expectedVersion: 0,
  14  |   reason: '自动化测试',
  15  |   ...fields
  16  | });
  17  | 
  18  | export async function execute(args: string[], env: NodeJS.ProcessEnv, input?: string, timeout = 180_000) {
  19  |   return new Promise<string>((resolve, reject) => {
  20  |     const child = spawn('docker', args, { cwd: root, env, stdio: ['pipe', 'pipe', 'pipe'] });
  21  |     let output = '',
  22  |       errors = '';
  23  |     child.stdout.on('data', chunk => {
  24  |       output += chunk.toString();
  25  |     });
  26  |     child.stderr.on('data', chunk => {
  27  |       errors += chunk.toString();
  28  |     });
  29  |     const safeError = () => {
  30  |       for (const secret of [
  31  |         env.TEST_SERVICE_PASSWORD,
  32  |         env.TEST_JWT_SECRET,
  33  |         env.TEST_DELIVERY_KEY,
  34  |         env.TEST_COMMAND_KEY,
  35  |         env.TEST_COMMAND_KEYS,
  36  |         env.TEST_NATIVE_MASTER_KEY,
  37  |         env.TEST_NATIVE_SALT_KEY,
  38  |         env.TEST_NATIVE_TLS_PASSWORD,
  39  |         env.TEST_NATIVE_MANAGEMENT_JSON,
  40  |         password
  41  |       ]) {
  42  |         if (secret) errors = errors.replaceAll(secret, '[REDACTED]');
  43  |       }
  44  |       return errors.slice(-4000);
  45  |     };
  46  |     const timer = setTimeout(() => {
  47  |       child.kill('SIGTERM');
  48  |       reject(new Error('Isolated Docker operation timed out'));
  49  |     }, timeout);
  50  |     child.on('error', () => {
  51  |       clearTimeout(timer);
  52  |       reject(new Error('Docker is required for management acceptance tests'));
  53  |     });
  54  |     child.on('close', code => {
  55  |       clearTimeout(timer);
  56  |       code === 0
  57  |         ? resolve(output.trim())
> 58  |         : reject(new Error(`Isolated Docker ${args[0]} failed (${code}): ${safeError()}`));
      |                  ^ Error: Isolated Docker compose failed (1): Traceback (most recent call last):
  59  |     });
  60  |     child.stdin.end(input);
  61  |   });
  62  | }
  63  | 
  64  | export class Deployment {
  65  |   readonly project = `daswork-test-${randomUUID().slice(0, 8)}`;
  66  |   readonly env = {
  67  |     ...process.env,
  68  |     TEST_SERVICE_PASSWORD: randomBytes(32).toString('hex'),
  69  |     TEST_JWT_SECRET: randomBytes(48).toString('hex'),
  70  |     TEST_DELIVERY_KEY: randomBytes(32).toString('base64'),
  71  |     TEST_COMMAND_KEY: randomBytes(32).toString('base64'),
  72  |     TEST_COMMAND_KEY_ID: 'test-command-v1',
  73  |     TEST_COMMAND_KEYS: ''
  74  |   };
  75  |   constructor() {
  76  |     this.env.TEST_COMMAND_KEYS = `test-command-v1:${this.env.TEST_COMMAND_KEY}`;
  77  |   }
  78  |   baseURL = '';
  79  |   backendURL = '';
  80  |   compose(args: string[], input?: string, timeout?: number) {
  81  |     return execute(
  82  |       ['compose', '--env-file', '/dev/null', '--project-name', this.project, '-f', 'testing/compose.yml', ...args],
  83  |       this.env,
  84  |       input,
  85  |       timeout
  86  |     );
  87  |   }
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
```